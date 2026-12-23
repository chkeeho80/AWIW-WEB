import { isDeepStrictEqual } from 'node:util';
import { cardAnchor } from './reminique-keys.mjs';
import { cardKinds, cardEdit } from '../shared/reminique-work-activity.js';

// Compare committed values in memory. Only a board-scoped key and codes cross
// the journal boundary, including when a failed batch has to be retried.
const sections={
  title:['title'], layout:['x','y','w'], text:['text'], prompt:['prompt'], intent:['intent'],
  model:['recipeId','modelName','videoModel','models'], lora:['loras'], ratio:['ratio'], size:['size'],
  cast:['casting','characterId','brief','about','spread'], wear:['wear'],
  source:['assetId','fileId','pictures','vocalsFileId'], view:['view','inherit','facing','sides','lookFrom','heads'],
  retouch:['editEngine','redraw','touch','touchAt','cut','close','carry','worn','prop'],
  mode:['mode','via','engine','pace','sing','ambience','hand'], duration:['seconds'],
  timing:['cuts','at','start','hold','ends','begin','skip','keep','tight'], camera:['move'],
  caption:['titled','subtitled','captionAt'], sound:['sound','mute'], voice:['voiceId'], lyrics:['lyrics'],
};
const tracked=new Map(Object.entries(sections).flatMap(([code,keys])=>keys.map(key=>[key,code])));

function cards(board){
  const byId=new Map();
  for(const node of board.nodes||[]){
    if(node.id&&Object.hasOwn(cardKinds,node.kind))byId.set(node.id,{node,groups:[],inputs:[]});
  }
  for(const group of board.groups||[]){
    for(const id of group.nodeIds||[])byId.get(id)?.groups.push(group.id);
  }
  // Input order matters (first/last frames and joined clips). Wire IDs and
  // the order in which unrelated destinations were saved do not.
  for(const {from,to} of board.wires||[])byId.get(to)?.inputs.push(from);
  return byId;
}

export function canvasEdits(before,after,owner,events){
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
    if(!isDeepStrictEqual(prior.inputs,inputs))add(node,'wires');
    // Include fields that were cleared. Ignore measured height (mh), the
    // rendering queue, inferred face sizes and the order of the board array.
    const changed=new Set();
    for(const key of new Set([...Object.keys(prior.node),...Object.keys(node)])){
      const code=tracked.get(key);
      if(code&&!changed.has(code)&&!isDeepStrictEqual(prior.node[key],node[key]))changed.add(code);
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
export function cardReader(db){
  const boards=new Map();
  return ({owner,anchor,now})=>{
    let numbers=boards.get(owner);
    if(!numbers){
      numbers=new Map();
      const rows=db.prepare(`SELECT anchor FROM memory_events WHERE owner=? AND action='edited' AND anchor<>''
        GROUP BY anchor ORDER BY min(seq)`).iterate(owner);
      for(const row of rows)numbers.set(row.anchor,numbers.size+1);
      boards.set(owner,numbers);
    }
    return cardEdit(now,numbers.get(anchor));
  };
}
