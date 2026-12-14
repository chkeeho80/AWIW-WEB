import { createHash } from 'node:crypto';
import { creationGraph, receiptKey } from './reminique-creation.mjs';
import { GALLERY_RELATIONS_REVISION } from './gallery-relations-index.mjs';
import { galleryMetadataRevisionSql } from './gallery-metadata.mjs';
import { galleryMediaTypeSql } from './gallery-media-types.mjs';
import { galleryProductionScope } from './gallery-production-links.mjs';
import { galleryCharacterScope } from './gallery-character-links.mjs';

const inputRoles=new Set(['original','reference','input']);
const key=(room,message,asset)=>JSON.stringify([room,message,asset]);

// A saved reference and picking one of several alternatives are different
// observations. Keep only live memberships, without opening conversation text.
export async function pictureSignals({db,creations,conversations,signal,now=Date.now()}) {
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
  return {referenced,picks,partial:!!partial};
}

// Both the positive counts and the search for a less familiar LoRA use the
// same library scope. Filename matches can rule out novelty but never prove use.
function history({db,asset,base,excluded,experience,candidates,baseIds}) {
  const visible=`i.availability='available' AND s.status='ready' AND ${galleryMediaTypeSql('i.')}='image'
    AND i.metadata_signature=i.signature AND i.metadata_revision=${galleryMetadataRevisionSql('i.')}
    AND d.revision=${GALLERY_RELATIONS_REVISION} AND d.signature=i.signature AND d.metadata_revision=i.metadata_revision
    AND NOT EXISTS(SELECT 1 FROM gallery_relation_queue q WHERE q.image_id=i.id)
    AND ${galleryProductionScope().sql} AND ${galleryCharacterScope().sql}
    AND i.id NOT IN (SELECT value FROM json_each(?))`;
  const from=`FROM gallery_model_relations l
    JOIN images i ON i.id=l.image_id JOIN sources s ON s.id=i.source_id
    JOIN gallery_relation_documents d ON d.image_id=i.id`;
  const omit=JSON.stringify([...excluded]), pool=JSON.stringify(candidates.map(row=>row.id));
  const seen=new Set(db.prepare(`SELECT DISTINCT l.model_id ${from}
    WHERE l.model_id IN (SELECT value FROM json_each(?)) AND ${visible}`).all(pool,omit).map(row=>row.model_id));
  const query=db.prepare(`SELECT i.id,i.signature,i.favorite,l.model_id ${from}
    JOIN gallery_model_relations b ON b.image_id=i.id AND b.model_id=?
    WHERE i.id<>? AND b.confidence IN ('exact','resource') AND l.confidence IN ('exact','resource')
      AND l.model_id IN (SELECT value FROM json_each(?)) AND ${visible}
      AND NOT EXISTS(SELECT 1 FROM gallery_model_relations second
        WHERE second.image_id=i.id AND second.model_id<>b.model_id
          AND second.confidence IN ('exact','resource') AND second.model_id IN (SELECT value FROM json_each(?)))`);
  const counts=new Map();
  // gallery_model_relations has a primary key on (image_id,model_id).
  // Count an image once even when it is both a favorite and a verified pick.
  for (const row of query.iterate(base.id,asset,pool,omit,JSON.stringify(baseIds))) {
    const count=counts.get(row.model_id) || {pictures:0,selected:0,references:0};
    count.pictures++;
    if (row.favorite || experience.picks.get(row.id)?.has(receiptKey(row.signature))) count.selected++;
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
  const updating=!!db.prepare(`SELECT 1 FROM gallery_relation_queue q JOIN images i ON i.id=q.image_id
    WHERE i.availability='available' AND ${galleryMediaTypeSql('i.')}='image' AND q.state='pending' LIMIT 1`).get();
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
  return {...head,status:'ready',updating,
    familiar:familiar ? {...info(familiar),...counts.get(familiar.id)} : null,
    discovery:fresh ? {...info(fresh.row),similar:fresh.similar} : null};
}
