import { createHash } from 'node:crypto';
import { creationGraph, receiptKey } from './reminique-creation.mjs';
import { revisionKey, verifiedTests } from './reminique-evidence.mjs';
import { GALLERY_RELATIONS_REVISION } from './gallery-relations-index.mjs';
import { galleryMetadataRevisionSql } from './gallery-metadata.mjs';
import { galleryMediaTypeSql } from './gallery-media-types.mjs';
import { galleryLibraryScope } from './gallery-library-scope.mjs';

const inputRoles=new Set(['original','reference','input']);
const key=(room,message,asset)=>JSON.stringify([room,message,asset]);

// A saved reference and picking one of several alternatives are different
// observations. Keep only live memberships, without opening conversation text.
export async function pictureSignals({db,creations,conversations,dataDir,signal,signalIds,excluded,now=Date.now()}) {
  const graph=creationGraph(), referenced=new Set(), picks=new Map();
  const recent=db.prepare(`SELECT owner,anchor,asset,was FROM memory_events
    WHERE action='picked' AND at>=? AND at<=? ORDER BY seq DESC LIMIT 2001`)
    .all(new Date(now-90*86400000).toISOString(),new Date(now).toISOString());
  const [saved,talks]=await Promise.allSettled([
    creations?.(graph),recent.length ? conversations?.() : null,
  ]);
  signal?.throwIfAborted();
  const partial=recent.length>2000 || saved.status==='rejected'||saved.value?.some?.(entry=>entry.status==='rejected')||talks.status==='rejected';
  if (saved.status==='fulfilled') for (const work of graph.catalog.values()) {
    for (const [id,roles] of work.members) {
      if ([...roles].some(role=>inputRoles.has(role))) referenced.add(id);
    }
  }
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
  if(referenced.size || picks.size){
    const ids=[...new Set([...referenced,...picks.keys()])].filter(id=>!excluded?.has(id));
    const allowed=signalIds ? signalIds(ids,tests) : pairingSignalIds(db,ids,tests);
    for(const id of referenced)if(!allowed.has(id))referenced.delete(id);
    for(const id of picks.keys())if(!allowed.has(id))picks.delete(id);
  }
  return {referenced,picks,partial:!!partial,tests};
}

const testOutput=(row,experience)=>experience.tests?.size&&experience.tests.has(revisionKey(row.id,row.signature));

// Use the general library, including its managed output path. Unlike a
// listing, a pairing must be reproducible. As with reminiquePicture and
// the visual index, wait for a completed scan and skip paused sources.
function libraryPictures(media='image') {
  if(media!=='image'&&media!=='video')throw new TypeError('Expected a visual medium');
  const scope=galleryLibraryScope({},'i.');
  return {sql:`i.availability='available' AND s.status='ready' AND ${galleryMediaTypeSql('i.')}='${media}'
    AND ${scope.sql}`,args:scope.args};
}

// Picks live in the memory store. Check their IDs on the Gallery connection
// that owns both the live character projection and the production links.
export function pairingSignalIds(db,ids,tests,media) {
  const scope=libraryPictures(media), allowed=new Set();
  const rows=db.prepare(`SELECT i.id,i.signature FROM images i JOIN sources s ON s.id=i.source_id
    WHERE i.id IN (SELECT value FROM json_each(?)) AND ${scope.sql}`).iterate(JSON.stringify(ids),...scope.args);
  for(const row of rows)if(!testOutput(row,{tests}))allowed.add(row.id);
  return allowed;
}

// History, visual examples and shared counts must all use the same current
// relationship documents. Bind the library parameters before the exclusions.
export function pairingScope(excluded) {
  const scope=libraryPictures();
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

const chosen=(row,experience)=>!!row.favorite || !!experience.picks.get(row.id)?.has(receiptKey(row.signature));

// Read only relationships that the Gallery has confirmed on the same picture.
// Group before limiting so an ambiguous second base is never cut off.
export function intentHistory({db,excluded,experience,matches}) {
  const scope=pairingScope(excluded);
  const relevant=new Map(matches.map((row,index)=>[row.id,{...row,index}]));
  const records=db.prepare(`SELECT i.id,i.signature,i.favorite,json_group_array(DISTINCT l.model_id) AS models ${sceneSource}
    WHERE l.confidence IN ('exact','resource') AND ${scope.sql}
    GROUP BY i.id
    ORDER BY i.id IN (SELECT value FROM json_each(?)) DESC,COUNT(DISTINCT l.model_id)>1 DESC,i.modified DESC,i.id LIMIT ?`)
    .all(...scope.args,JSON.stringify([...relevant.keys()]),historyLimit+1);
  const rows=records.slice(0,historyLimit).filter(row=>!testOutput(row,experience)).map(row=>{
    const match=relevant.get(row.id);
    return {id:row.id,revision:row.signature,models:JSON.parse(row.models),selected:chosen(row,experience),
      reference:experience.referenced.has(row.id),match:match?.revision===row.signature ? match : undefined};
  });
  return {rows,partial:records.length>historyLimit || !!experience.partial};
}

// A visual match supplies an example, never the unknown recipe of the target.
// Keep the two model IDs paired on the same live, unambiguous source image.
export function visualPairing({db,asset,excluded,experience,lookup,baseId,family}) {
  const matches=experience.nearby?.();
  if (!matches) return;
  if (matches.status!=='ranked') return {status:matches.status};
  const nearby=new Map(matches.rows.filter(row=>row.id!==asset && !excluded.has(row.id) &&
    Number.isFinite(row.score) && row.score>0).map(row=>[row.id,row]));
  if (!nearby.size) return {status:'none'};
  const sources=new Map(),scope=pairingScope(excluded);
  const records=db.prepare(`SELECT i.id,i.signature,i.favorite,l.model_id ${from}
    WHERE l.image_id IN (SELECT value FROM json_each(?)) AND l.confidence IN ('exact','resource')
      AND ${scope.sql}`).iterate(JSON.stringify([...nearby.keys()]),...scope.args);
  for (const row of records) {
    const match=nearby.get(row.id);
    if (row.signature!==match?.revision||testOutput(row,experience)) continue;
    if (!sources.has(row.id)) sources.set(row.id,{models:[],id:row.id,score:match.score,
      selected:chosen(row,experience),referenced:experience.referenced.has(row.id)});
    sources.get(row.id).models.push(row.model_id);
  }
  const pairs=new Map();
  // Restrict the comparison to the closest examples before consulting history.
  // A favorite outside this group cannot turn an unrelated picture into a match.
  // These are conservative cosine cutoffs for the current WeMM index, not
  // confidence percentages. Small indexes can have no useful neighbor at all.
  const ranked=[...sources.values()].sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id));
  const closest=ranked.slice(0,5).filter(row=>row.score>=0.55 && row.score>=ranked[0].score-0.08);
  for (const source of closest) {
    const models=source.models.map(lookup);
    if (models.some(m=>!m)) continue;
    const bases=models.filter(m=>m.group==='checkpoints'||m.group==='diffusion');
    if (bases.length!==1) continue;
    const [base]=bases;
    if (!base.family || (baseId && base.id!==baseId) || (family && base.family!==family)) continue;
    for (const lora of models) {
      if (lora.group!=='loras' || lora.family!==base.family) continue;
      const key=JSON.stringify([base.id,lora.id]);
      if (!pairs.has(key)) pairs.set(key,{base:base.file,file:lora.file,family:base.family,loraId:lora.id,baseId:base.id,
        examples:[],selected:0,references:0,score:source.score,key});
      const pair=pairs.get(key);
      pair.examples.push(source.id);
      if (source.selected) pair.selected++;
      if (source.referenced) pair.references++;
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
  const seen=new Set();
  for(const row of db.prepare(`SELECT l.model_id,i.id,i.signature ${from}
    WHERE l.model_id IN (SELECT value FROM json_each(?)) AND ${scope.sql}`).iterate(pool,...scope.args)){
    if(!seen.has(row.model_id)&&!testOutput(row,experience))seen.add(row.model_id);
  }
  const query=db.prepare(`SELECT i.id,i.signature,i.favorite,l.model_id ${from}
    JOIN gallery_model_relations b ON b.image_id=i.id AND b.model_id=?
    WHERE i.id<>? AND b.confidence IN ('exact','resource') AND l.confidence IN ('exact','resource')
      AND l.model_id IN (SELECT value FROM json_each(?)) AND ${scope.sql}
      AND NOT EXISTS(SELECT 1 FROM gallery_model_relations second
        WHERE second.image_id=i.id AND second.model_id<>b.model_id
          AND second.confidence IN ('exact','resource') AND second.model_id IN (SELECT value FROM json_each(?)))`);
  const counts=new Map();
  // gallery_model_relations has a primary key on (image_id,model_id).
  // Count an image once even when it is both a favorite and a verified pick.
  for (const row of query.iterate(base.id,asset,pool,...scope.args,JSON.stringify(baseIds))) {
    if(testOutput(row,experience))continue;
    const count=counts.get(row.model_id) || {pictures:0,selected:0,references:0};
    count.pictures++;
    if (chosen(row,experience)) count.selected++;
    if (experience.referenced.has(row.id)) count.references++;
    counts.set(row.model_id,count);
  }
  return {seen,counts};
}

const creativeRoles=new Set(['light','scene','detail','style','pose','outfit']);
const order=(asset,id)=>createHash('sha256').update(JSON.stringify([asset,id])).digest('hex');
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
  const fresh=!updating && candidates.filter(row=>!row.present && !row.duplicate && !seen.has(row.id) && creativeRoles.has(row.role))
    .map(row=>({row,similar:roles.has(row.role),order:order(asset,row.id)}))
    .sort((a,b)=>Number(b.similar)-Number(a.similar)||a.order.localeCompare(b.order))[0];
  if (familiar && familiar.id!==input.nearbyId) input.capture?.('familiar',base.id,familiar.id);
  if (fresh) input.capture?.('discovery',base.id,fresh.row.id);
  return {...head,status:'ready',updating,
    ...(familiar && familiar.id===input.nearbyId ? {samePair:true} : {}),
    familiar:familiar ? {...info(familiar),...counts.get(familiar.id)} : null,
    discovery:fresh ? {...info(fresh.row),similar:fresh.similar} : null};
}
