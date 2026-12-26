import { isDeepStrictEqual } from 'node:util';
import { canvasProduction } from './reminique-references.mjs';
import { cardChoices, cardValue } from '../shared/reminique-director-fields.js';
import { allowed } from './reminique-manual-edits.mjs';
import { cardAnchor } from './reminique-keys.mjs';
import { cardKinds, cardEdit } from '../shared/reminique-work-activity.js';

// Compare committed values in memory. Only a board-scoped key and codes cross
// the journal boundary, including when a failed batch has to be retried.
const sections={
  title:['title'], layout:['x','y','w'], text:['text'], prompt:['prompt'], intent:['intent','care','ownCare'],
  model:['recipeId','modelName','videoModel','models'], lora:['loras'], ratio:['ratio'], size:['size','width','height'],
  cast:['casting','characterId','brief','about','spread'], wear:['wear'],
  source:['assetId','fileId','pictures','vocalsFileId'], view:['view','inherit','facing','sides','lookFrom','heads'],
  retouch:['editEngine','redraw','touch','touchAt','cut','close','carry','worn','prop'],
  mode:['mode','via','engine','pace','sing','ambience','hand'], duration:['seconds'],
  timing:['cuts','at','start','hold','ends','begin','skip','keep','tight','use'], camera:['move'],
  caption:['titled','subtitled','captionAt'], sound:['sound','mute'], voice:['voiceId'], lyrics:['lyrics'],
};
const tracked=new Map(Object.entries(sections).flatMap(([code,keys])=>keys.map(key=>[key,code])));

function cards(board){
  const byId=new Map();
  for(const node of board.nodes||[]){
    if(node.id&&Object.hasOwn(cardKinds,node.kind))byId.set(node.id,{node,groups:[],inputs:[],approved:false});
  }
  for(const group of board.groups||[]){
    for(const id of group.nodeIds||[]){
      const card=byId.get(id);
      if(!card)continue;
      card.groups.push(group.id);
      if(group.approved&&!group.approved.changed)card.approved=true;
    }
  }
  // Input order matters (first/last frames and joined clips). Wire IDs and
  // the order in which unrelated destinations were saved do not.
  for(const {from,to} of board.wires||[])byId.get(to)?.inputs.push(from);
  return byId;
}

// Only a completed generation can start a take. Copies and imports may
// refer to the same media, but are not independent creation experiences.
function resultChanges(before,after,owner,events,resolve,madeFrom,prior,current){
  const {node,approved}=current;
  if(!resolve||!['image','video'].includes(node.kind)||after.results?.[node.id]?.status!=='done')return;
  const media=resolve(after,node);
  if(!media?.promptId)return;
  const made=madeFrom?.id===node.id&&madeFrom.kind===node.kind;
  const held=after.kept?.[media.key],wasHeld=before.kept?.[media.key];
  if(!made&&held===wasHeld&&approved===prior.approved)return;
  const output=canvasProduction(after,node,media)?.output;
  if(!output)return;
  const add=(state,asset='')=>events.push({owner,action:'canvasResult',anchor:cardAnchor(after,node),
    was:output,now:'card:'+node.kind+':'+state,asset});
  if(made){
    // Settings come from the request that ran, not later edits to the card.
    const seconds=cardValue(madeFrom,'seconds')||0,shape=cardValue(madeFrom,'shape')||'none';
    add('made~'+seconds+'~'+shape);
    return;
  }
  const old=resolve(before,prior.node);
  if(!old||canvasProduction(before,prior.node,old)?.output!==output)return;
  if(held!==wasHeld)add(held?'keep':'unkeep',held||wasHeld);
  if(approved!==prior.approved)add(approved?'approve':'endApproval');
}

export function canvasEdits(before,after,owner,events,resolve,madeFrom){
  const old=cards(before),next=cards(after);
  function add(node,fields){
    events.push({owner,action:'edited',anchor:cardAnchor(after,node),now:'card:'+node.kind+':'+fields});
  }
  for(const [id,{node}] of old){
    if(next.get(id)?.node.kind!==node.kind)add(node,'remove');
  }
  for(const [id,{node,groups,inputs}] of next){
    const prior=old.get(id);
    if(prior?.node.kind!==node.kind){
      add(node,'add');
      if(inputs.length)add(node,'wires');
      continue;
    }
    resultChanges(before,after,owner,events,resolve,madeFrom,prior,next.get(id));
    if(!isDeepStrictEqual(prior.inputs,inputs))add(node,'wires');
    // Include fields that were cleared. Ignore measured height (mh), the
    // rendering queue, inferred face sizes and the order of the board array.
    const changed=new Set();
    const was=cardChoices(prior.node),now=cardChoices(node);
    for(const key of new Set([...Object.keys(was),...Object.keys(now)])){
      const code=tracked.get(key);
      if(code&&!changed.has(code)&&!isDeepStrictEqual(was[key],now[key]))changed.add(code);
    }
    if(!isDeepStrictEqual(groups.sort(),prior.groups.sort()))changed.add('group');
    if(changed.size)add(node,[...changed].join(','));
  }
  // A dangling connection in an old layout has no card to attribute it to.
  const unbound=(board,index)=>(board.wires||[]).filter(wire=>!index.has(wire.to));
  if(!isDeepStrictEqual(unbound(before,old),unbound(after,next)))events.push({owner,action:'edited',now:'wires'});
}

// Number by first recorded appearance on this board, not by current position.
// Compute once per requested board and only when returning card activity.
// The same numbers survive removal, restarts and keyset pagination.
export function cardReader(db,omitted=new Set()){
  const boards=new Map();
  return ({owner,anchor,now,was,action})=>{
    if(!boards.has(owner)){
      const numbers=new Map(),takes=new Map();
      const rows=db.prepare(`SELECT anchor,was,now,seq FROM memory_events WHERE owner=? AND action='canvasResult' AND now GLOB 'card:*:made~*'
        UNION ALL SELECT anchor,'','',min(seq) FROM memory_events WHERE owner=? AND action='edited' AND anchor<>''
        GROUP BY anchor ORDER BY seq`).iterate(owner,owner);
      for(const row of rows){
        if(!numbers.has(row.anchor))numbers.set(row.anchor,{number:numbers.size+1,count:0});
        if(!row.was)continue;
        const original=numbers.get(row.anchor);
        const [prefix,seconds,shape]=row.now.split('~');
        takes.set(row.was,{card:original.number,number:++original.count,kind:prefix.split(':')[1],seconds,shape});
      }
      boards.set(owner,{numbers,takes});
    }
    const {numbers,takes}=boards.get(owner);
    let number=numbers.get(anchor)?.number;
    if(action==='canvasResult'){
      // A remake moves its previous output to a new card. Follow the
      // original production on this board, even after the move.
      const take=takes.get(was);
      if(!take)return;
      number=take.card;
      const seconds=allowed(take.kind,'seconds',omitted)?take.seconds:0;
      const shape=allowed(take.kind,'shape',omitted)?take.shape:'none';
      now=[now.split('~')[0],take.number,seconds,shape].join('~');
    }
    return cardEdit(now,number);
  };
}
