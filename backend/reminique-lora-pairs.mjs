import { pairRecipeId } from './reminique-pair-draft.mjs';
import { receiptKey } from './reminique-keys.mjs';
import { sceneImageModels } from './reminique-image-knowledge.mjs';
import { independentEvents } from './reminique-choice-origin.mjs';
import { pictureReferences } from './reminique-references.mjs';
import { creationGraph } from './reminique-creation.mjs';
import { revisionKey, verifiedTests } from './reminique-evidence.mjs';
import { GALLERY_RELATIONS_REVISION } from './gallery-relations-index.mjs';
import { galleryMetadataRevisionSql } from './gallery-metadata.mjs';
import { libraryPictures, pairingSignalIds } from './reminique-library-scope.mjs';
export { pairingSignalIds };

const key=(room,message,asset)=>JSON.stringify([room,message,asset]);

// A saved reference and picking one of several alternatives are different
// observations. Keep only live memberships, without opening conversation text.
export async function pictureSignals({db,creations,conversations,dataDir,signal,signalIds,imageGroups,editMemory,excluded,onImageWork,selectEdits,libraryOrigin,now=Date.now()}) {
  const graph=creationGraph({onImageWork,videoInputs:libraryOrigin && 'image'}), picks=new Map(), uses=new Map();
  const recent=db.prepare(`SELECT owner,anchor,asset,was FROM memory_events
    WHERE action='picked' AND at>=? AND at<=?${independentEvents(db)} ORDER BY seq DESC LIMIT 2001`)
    .all(new Date(now-90*86400000).toISOString(),new Date(now).toISOString());
  const [saved,talks]=await Promise.allSettled([
    creations?.(graph),recent.length ? conversations?.() : null,
  ]);
  signal?.throwIfAborted();
  let partial=recent.length>2000 || saved.status==='rejected'||saved.value?.some?.(entry=>entry.status==='rejected')||talks.status==='rejected';
  if (libraryOrigin && saved.status==='fulfilled') {
    try { await graph.resolveOrigins(libraryOrigin,signal); }
    catch { signal?.throwIfAborted(); partial=true; }
  }
  const referenced=pictureReferences(saved.status==='fulfilled'?graph.catalog:null,onImageWork?uses:null);
  if (talks.value && recent.length) {
    const visible=new Set(talks.value.reminiqueReferences().filter(row=>row.kind==='preview')
      .map(row=>key('t:'+row.owner,row.anchor,row.asset)));
    for (const row of recent.slice(0,2000)) {
      if (!visible.has(key(row.owner,row.anchor,row.asset))) continue;
      if (!picks.has(row.asset)) picks.set(row.asset,new Set());
      picks.get(row.asset).add(row.was);
    }
  }
  const tests=dataDir?await verifiedTests(dataDir):new Set();
  if(referenced.size || picks.size || uses.size){
    const ids=[...new Set([...referenced,...picks.keys(),...uses.keys()])].filter(id=>!excluded?.has(id));
    const allowed=signalIds ? signalIds(ids,tests) : pairingSignalIds(db,ids,tests);
    for(const id of referenced)if(!allowed.has(id))referenced.delete(id);
    for(const id of uses.keys())if(!allowed.has(id))uses.delete(id);
    for(const id of picks.keys())if(!allowed.has(id))picks.delete(id);
  }
  const snapshot=await imageGroups?.({excluded,tests,signal,
    ...(selectEdits&&{selectEdits:read=>selectEdits(referenced,read)})});
  const memory=editMemory?.resolve(snapshot,picks,referenced,partial);
  const decisions=()=>snapshot?.() ? memory : undefined;
  return {referenced,picks,uses,partial:!!partial,tests,decisions,get groups(){return snapshot?.();}};
}

const testOutput=(row,experience)=>experience.tests?.size&&experience.tests.has(revisionKey(row.id,row.signature));

// History, visual examples and shared counts must all use the same current
// relationship documents. Bind the library parameters before the exclusions.
export function pairingScope(excluded,options) {
  const scope=libraryPictures('image',options);
  return {sql:`${scope.sql}
    AND i.metadata_signature=i.signature AND i.metadata_revision=${galleryMetadataRevisionSql('i.')}
    AND d.revision=${GALLERY_RELATIONS_REVISION} AND d.signature=i.signature AND d.metadata_revision=i.metadata_revision
    AND NOT EXISTS(SELECT 1 FROM gallery_relation_queue q WHERE q.image_id=i.id)
    AND i.id NOT IN (SELECT value FROM json_each(?))`,args:[...scope.args,JSON.stringify([...excluded])]};
}
const relationSource=join=>`FROM gallery_model_relations l
    ${join} images i ON i.id=l.image_id JOIN sources s ON s.id=i.source_id
    JOIN gallery_relation_documents d ON d.image_id=i.id`;
const from=relationSource('JOIN');
// SQLite otherwise scans full image records in availability order for a
// library-wide grouping. Start with the much smaller confirmed relation set.
const sceneSource=relationSource('CROSS JOIN');
const historyLimit=16000;

const chosen=(row,experience,confirmed)=>confirmed?.has(row.id) || !!row.favorite || !!experience.picks.get(row.id)?.has(receiptKey(row.signature));

function preferences(experience) {
  const memory=experience.decisions?.();
  if (!memory) return {};
  const confirmed=new Set(),preferred=new Map();
  for (const work of memory.works.values()) {
    if (work.final) confirmed.add(work.final);
    if (work.chosen) preferred.set(work.root,work.chosen);
  }
  return {confirmed,preferred};
}

// Keep the best visual example (otherwise the original) intact. Never
// manufacture a stack from two files. A direct choice on a matching edit
// still counts, at most once for that work.
function distinctWorks(rows,groups,preferred) {
  if (!groups?.size) return rows;
  const works=new Map();
  for (const row of rows) {
    const root=groups.get(row.id)??row.id,prior=works.get(root);
    if (!prior) { works.set(root,row); continue; }
    const best=(row.match && (!prior.match || row.match.index<prior.match.index)) ||
      (!row.match && !prior.match && row.score===undefined && row.id===(preferred?.get(root)??root)) ? row : prior;
    if (row.models.length===prior.models.length && row.models.every(id=>prior.models.includes(id))) {
      best.selected=row.selected||prior.selected;
      best.reference=row.reference||prior.reference;
    }
    works.set(root,best);
  }
  return [...works.values()];
}

// Read only relationships that the Gallery has confirmed on the same picture.
// Group before limiting so an ambiguous second base is never cut off.
export function intentHistory({db,excluded,experience,matches,models,localFilenameAnswersFor}) {
  const scope=pairingScope(excluded);
  const groups=experience.groups;
  const {confirmed,preferred}=preferences(experience);
  const limit=historyLimit+(groups?.size||0);
  const relevant=new Map(matches.map((row,index)=>[row.id,{...row,index}]));
  const accept=models && sceneImageModels({db,models,localFilenameAnswersFor});
  const history=`SELECT i.id,i.signature,i.favorite,json_group_array(DISTINCT l.model_id) AS models ${sceneSource}
    WHERE l.confidence IN ('exact','resource') AND ${scope.sql}
    GROUP BY i.id
    ORDER BY i.id IN (SELECT value FROM json_each(?)) DESC,COUNT(DISTINCT l.model_id)>1 DESC,i.modified DESC,i.id LIMIT ?`;
  // Read the relation payload only after grouping and limiting compact IDs.
  const sql=accept ? `SELECT h.*,d.relations FROM (${history}) h
    CROSS JOIN gallery_relation_documents d ON d.image_id=h.id` : history;
  const rows=[];
  let count=0;
  for (const row of db.prepare(sql).iterate(...scope.args,JSON.stringify([...relevant.keys()]),limit+1)) {
    if (++count>limit) break;
    if (testOutput(row,experience)) continue;
    const ids=JSON.parse(row.models);
    if (accept && !accept(row.relations,ids)) continue;
    const match=relevant.get(row.id);
    rows.push({id:row.id,revision:row.signature,models:ids,selected:chosen(row,experience,confirmed),
      reference:experience.referenced.has(row.id),match:match?.revision===row.signature ? match : undefined});
  }
  const works=distinctWorks(rows,groups,preferred);
  return {rows:works.slice(0,historyLimit),partial:count>limit || works.length>historyLimit || !!experience.partial};
}

// A visual match supplies an example, never the unknown recipe of the target.
// Keep the two model IDs paired on the same live, unambiguous source image.
export function visualPairing({db,asset,excluded,experience,lookup,baseId,family,verify}) {
  const matches=experience.nearby?.();
  if (!matches) return;
  if (matches.status!=='ranked') return {status:matches.status};
  const groups=experience.groups,target=groups?.get(asset)??asset;
  const nearby=new Map(matches.rows.filter(row=>(groups?.get(row.id)??row.id)!==target && !excluded.has(row.id) &&
    Number.isFinite(row.score) && row.score>0).map(row=>[row.id,row]));
  if (!nearby.size) return {status:'none'};
  // The vector reader already chose one example per work. A sibling can
  // corroborate a direct choice on the same stack, never a visual score.
  const ids=new Set(nearby.keys());
  if (groups?.size) {
    const roots=new Set([...ids].map(id=>groups.get(id)??id));
    for (const root of roots) ids.add(root);
    for (const [child,root] of groups) if (roots.has(root)) ids.add(child);
  }
  const {confirmed}=preferences(experience);
  const sources=new Map(),scope=pairingScope(excluded);
  const records=db.prepare(`SELECT i.id,i.signature,i.favorite,l.model_id ${from}
    WHERE l.image_id IN (SELECT value FROM json_each(?)) AND l.confidence IN ('exact','resource')
      AND ${scope.sql}`).iterate(JSON.stringify([...ids]),...scope.args);
  for (const row of records) {
    const match=nearby.get(row.id);
    if ((match && row.signature!==match.revision) || testOutput(row,experience)) continue;
    if (!sources.has(row.id)) {
      const selected=chosen(row,experience,confirmed),reference=experience.referenced.has(row.id);
      if (!match && !selected && !reference) continue;
      sources.set(row.id,{models:[],id:row.id,revision:row.signature,score:match?.score??0,selected,reference});
    }
    sources.get(row.id).models.push(row.model_id);
  }
  const pairs=new Map();
  // Restrict the comparison to the closest examples before consulting history.
  // A favorite outside this group cannot turn an unrelated picture into a match.
  // These are conservative cosine cutoffs for the current WeMM index, not
  // confidence percentages. Small indexes can have no useful neighbor at all.
  const ranked=[...sources.values()].sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id));
  let bestScore,accepted=0;
  for (const source of distinctWorks(ranked,groups)) {
    if (accepted===5 || source.score<0.55 || (bestScore!==undefined && source.score<bestScore-0.08)) break;
    const models=source.models.map(lookup);
    if (models.some(m=>!m)) continue;
    const bases=models.filter(m=>m.group==='checkpoints'||m.group==='diffusion');
    if (bases.length!==1) continue;
    const [base]=bases;
    if (!base.family || (baseId && base.id!==baseId) || (family && base.family!==family)) continue;
    const loras=models.filter(m=>m.group==='loras' && m.family===base.family);
    if (!pairRecipeId(base) || !loras.length || (verify && !verify(source))) continue;
    bestScore??=source.score;
    accepted++;
    for (const lora of loras) {
      const key=JSON.stringify([base.id,lora.id]);
      if (!pairs.has(key)) pairs.set(key,{base:base.file,file:lora.file,family:base.family,loraId:lora.id,baseId:base.id,
        examples:[],selected:0,references:0,score:source.score,key});
      const pair=pairs.get(key);
      pair.examples.push(source.id);
      if (source.selected) pair.selected++;
      if (source.reference) pair.references++;
    }
  }
  const [best]=[...pairs.values()].sort((a,b)=>b.selected-a.selected || b.references-a.references ||
    b.examples.length-a.examples.length || b.score-a.score || a.key.localeCompare(b.key));
  if (!best) return {status:'none'};
  const {base,file,family:group,examples,selected,references}=best;
  return {status:'found',base,file,family:group,examples,selected,references,loraId:best.loraId,baseId:best.baseId};
}

// Filename matches can rule out novelty but never prove use.
function history({db,asset,base,excluded,experience,candidates,baseIds}) {
  const scope=pairingScope(excluded), pool=JSON.stringify(candidates.map(row=>row.id));
  // Novelty is a file-level existence check. Visit only ranked discovery
  // candidates and stop at the first visible, non-test use of each.
  const uses=db.prepare(`SELECT i.id,i.signature ${sceneSource}
    WHERE l.model_id=? AND ${scope.sql}`);
  function seen(model) {
    for (const row of uses.iterate(model,...scope.args)) if (!testOutput(row,experience)) return true;
    return false;
  }
  const query=db.prepare(`SELECT i.id,i.signature,i.favorite,l.model_id ${from}
    JOIN gallery_model_relations b ON b.image_id=i.id AND b.model_id=?
    WHERE i.id<>? AND b.confidence IN ('exact','resource') AND l.confidence IN ('exact','resource')
      AND l.model_id IN (SELECT value FROM json_each(?)) AND ${scope.sql}
      AND NOT EXISTS(SELECT 1 FROM gallery_model_relations second
        WHERE second.image_id=i.id AND second.model_id<>b.model_id
          AND second.confidence IN ('exact','resource') AND second.model_id IN (SELECT value FROM json_each(?)))`);
  const groups=experience.groups,target=groups?.get(asset)??asset;
  const {confirmed}=preferences(experience);
  const counts=new Map(),works=new Map();
  // Each confirmed (model, work) pair contributes at most once.
  for (const row of query.iterate(base.id,asset,pool,...scope.args,JSON.stringify(baseIds))) {
    if (testOutput(row,experience)) continue;
    const root=groups?.get(row.id)??row.id;
    if (root===target) continue;
    if (!works.has(row.model_id)) works.set(row.model_id,new Map());
    const byWork=works.get(row.model_id);
    const vote=byWork.get(root)||{};
    vote.selected||=chosen(row,experience,confirmed);
    vote.reference||=experience.referenced.has(row.id);
    byWork.set(root,vote);
  }
  for (const [model,byWork] of works) {
    const count={pictures:byWork.size,selected:0,references:0};
    for (const vote of byWork.values()) {
      if (vote.selected) count.selected++;
      if (vote.reference) count.references++;
    }
    counts.set(model,count);
  }
  return {seen,counts};
}

const creativeRoles=new Set(['light','scene','detail','style','pose','outfit']);
const order=(asset,id)=>receiptKey([asset,id]);
const info=({file,role,present})=>({file,role,present});
export function recommendCombinations(input) {
  const {db,asset,base,candidates,experience,limited}=input;
  const head={base:base.file,family:base.family,partial:experience.partial,limited};
  if (!candidates.length) return {...head,status:'empty'};
  // An absent relationship is not evidence of novelty during re-indexing.
  const scope=libraryPictures();
  const updating=!!db.prepare(`SELECT 1 FROM gallery_relation_queue q JOIN images i ON i.id=q.image_id
    JOIN sources s ON s.id=i.source_id WHERE q.state='pending' AND ${scope.sql}
    AND i.id NOT IN (SELECT value FROM json_each(?)) LIMIT 1`).get(...scope.args,JSON.stringify([...input.excluded]));
  const {seen,counts}=history(input);
  const familiar=candidates.filter(row=>{
    const count=counts.get(row.id);
    return count && (count.pictures>=2 || count.selected || count.references);
  }).sort((a,b)=>{
    const x=counts.get(a.id), y=counts.get(b.id);
    return y.selected-x.selected || y.references-x.references || y.pictures-x.pictures ||
      Number(a.present)-Number(b.present) || a.id.localeCompare(b.id);
  })[0];
  const roles=new Set(candidates.filter(row=>row.present).map(row=>row.role));
  if (familiar) roles.add(familiar.role);
  // Stable for a picture. Avoid proposing a new identity or changing sampler
  // requirements just because a model happens to have the right family.
  const fresh=!updating && candidates.filter(row=>!row.present && !row.duplicate && creativeRoles.has(row.role))
    .map(row=>({row,similar:roles.has(row.role),order:order(asset,row.id)}))
    .sort((a,b)=>Number(b.similar)-Number(a.similar)||a.order.localeCompare(b.order))
    .find(({row})=>!seen(row.id));
  if (familiar && familiar.id!==input.nearbyId) input.capture?.('familiar',base.id,familiar.id);
  if (fresh) input.capture?.('discovery',base.id,fresh.row.id);
  return {...head,status:'ready',updating,
    ...(familiar && familiar.id===input.nearbyId ? {samePair:true} : {}),
    familiar:familiar ? {...info(familiar),...counts.get(familiar.id)} : null,
    discovery:fresh ? {...info(fresh.row),similar:fresh.similar} : null};
}
