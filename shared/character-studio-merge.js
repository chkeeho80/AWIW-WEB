import { enKo } from './i18n.js';
import { normalizeCharacterCollection, characterIsDeleted, characterIsPurged } from './character-studio-state.js';

const clone=value=>value===undefined?undefined:structuredClone(value);
const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const canonical=value=>Array.isArray(value)?value.map(canonical):plain(value)?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
export const sameCharacterState=(left,right)=>JSON.stringify(canonical(left))===JSON.stringify(canonical(right));
const conflict=path=>Object.assign(new Error(enKo('Characters changed in the same field in another window. Your local draft was preserved.','다른 창에서 같은 칸을 바꿨어요. 여기서 쓴 것은 그대로 두었어요.')),{code:'CHARACTER_CONFLICT',status:409,path});
const metadata=new Set(['updatedAt','saveKind','savedAt']);
const content=row=>Object.fromEntries(Object.entries(row||{}).filter(([key])=>!metadata.has(key)));
const lifecycleVersion=row=>row?.lifecycleVersion||0;
const authoringContent=row=>Object.fromEntries(Object.entries(content(row)).filter(([key])=>!['lifecycleVersion','deletedAt','purgedAt'].includes(key)));
const stamp=row=>Date.parse(row?.savedAt||row?.updatedAt)||0;
const progress=['pending','submitting','queued','running','saving'],terminal=new Set(['complete','failed','canceled']);
const preSubmitCanceled=row=>row?.status==='canceled'&&row.preSubmitCanceled===true&&!row.nativeId&&!row.promptId&&!row.assetId;

function job(baseline,local,remote,path){
  if(!local)return clone(remote);if(!remote)return clone(local);
  for(const key of ['requestId','environmentId','kind','role','canonicalId','sourceAssetId','owner']){
    if(baseline?.[key]!==undefined&&[local,remote].some(row=>row[key]!==baseline[key]))throw conflict(path+'.'+key);
  }
  // A stop before owner admission remains a stopped local plan, but does not
  // fence off an explicit resume of the same never-submitted request ID.
  if(!terminal.has(baseline?.status)){
    if(preSubmitCanceled(local)&&sameCharacterState(remote,baseline))return clone(local);
    if(preSubmitCanceled(remote)&&sameCharacterState(local,baseline))return clone(remote);
  }
  const statuses=[baseline,local,remote].filter(row=>row&&!preSubmitCanceled(row)).map(row=>row.status).filter(Boolean),outcomes=[...new Set(statuses.filter(value=>terminal.has(value)))];
  if(outcomes.length>1)throw conflict(path+'.status');
  const withoutStatus=row=>row?Object.fromEntries(Object.entries(row).filter(([key])=>key!=='status')):undefined;
  const merged=mergeValue(withoutStatus(baseline),withoutStatus(local),withoutStatus(remote),path);
  merged.status=outcomes[0]||(!statuses.length||preSubmitCanceled(local)&&preSubmitCanceled(remote)?'canceled':statuses.every(value=>progress.includes(value))?progress[Math.max(...statuses.map(value=>progress.indexOf(value)))]:mergeValue(baseline?.status,local.status,remote.status,path+'.status'));
  return merged;
}

function keyedRows(baseline,local,remote,key,path){
  const index=rows=>{const mapped=new Map();for(const row of rows){if(!plain(row)||typeof row[key]!=='string'||!row[key]||mapped.has(row[key]))throw conflict(path);mapped.set(row[key],row);}return mapped;};
  const before=index(baseline||[]),left=index(local),right=index(remote),ids=[...new Set([...right.keys(),...left.keys(),...before.keys()])];
  // Image and request receipts are retained by identity, never merged by position
  // or dropped merely because a stale window did not know about them.
  return ids.map(id=>{const ancestor=before.get(id),a=left.get(id)||ancestor,b=right.get(id)||ancestor;return key==='requestId'?job(ancestor,a,b,path+'.'+id):mergeValue(ancestor,a,b,path+'.'+id);});
}
function mergeValue(baseline,local,remote,path){
  if(sameCharacterState(local,remote))return clone(local);
  if(sameCharacterState(local,baseline))return clone(remote);
  if(sameCharacterState(remote,baseline))return clone(local);
  if(Array.isArray(local)&&Array.isArray(remote)){
    const key=path.endsWith('.candidates')?'assetId':path.endsWith('.jobs')?'requestId':path.includes('.referenceHistory.')?'assetId':null;
    if(key)return keyedRows(Array.isArray(baseline)?baseline:[],local,remote,key,path);
    throw conflict(path);
  }
  if(plain(local)&&plain(remote)&&(baseline===undefined||plain(baseline))){
    // Approval for one image must never be transferred to a different image.
    if(local.assetId&&remote.assetId&&local.assetId!==remote.assetId)throw conflict(path);
    const result={};
    for(const key of new Set([...Object.keys(baseline||{}),...Object.keys(local),...Object.keys(remote)])){
      const value=mergeValue(baseline?.[key],local[key],remote[key],path+'.'+key);if(value!==undefined)result[key]=value;
    }
    return result;
  }
  throw conflict(path);
}
function character(baseline,local,remote){
  // A purge keeps its identity fence even when a stale client has all the old
  // images. Only the explicit lifecycle operation can advance a normal row.
  const purged=[baseline,local,remote].filter(characterIsPurged).sort((a,b)=>lifecycleVersion(b)-lifecycleVersion(a))[0];
  if(purged)return clone(purged);
  if(!local)return clone(remote||baseline);
  if(!remote)return clone(local||baseline);
  if(lifecycleVersion(baseline)>Math.max(lifecycleVersion(local),lifecycleVersion(remote)))return clone(baseline);
  if(lifecycleVersion(local)!==lifecycleVersion(remote)){
    const authority=lifecycleVersion(local)>lifecycleVersion(remote)?local:remote,stale=authority===local?remote:local;
    if(baseline&&lifecycleVersion(stale)===lifecycleVersion(baseline)&&!sameCharacterState(authoringContent(stale),authoringContent(baseline)))throw conflict(local.id+'.lifecycleVersion');
    return clone(authority);
  }
  if(characterIsDeleted(remote)){
    if(baseline&&!characterIsDeleted(baseline)&&!characterIsDeleted(local)&&!sameCharacterState(content(local),content(baseline)))throw conflict(local.id+'.deletedAt');
    return clone(remote);
  }
  if(characterIsDeleted(baseline))return clone(baseline);
  if(characterIsDeleted(local)){
    if(baseline&&!sameCharacterState(content(remote),content(baseline)))throw conflict(local.id+'.deletedAt');
    return clone(local);
  }
  const fields=row=>row?Object.fromEntries(Object.entries(content(row)).filter(([key])=>key!=='jobs')):undefined;
  const merged=mergeValue(fields(baseline),fields(local),fields(remote),local.id);
  // Polling the same retained request from two windows is not an authoring
  // conflict. Keep confirmed progress/terminal receipts even after a late poll.
  merged.jobs=keyedRows(baseline?.jobs||[],local.jobs,remote.jobs,'requestId',local.id+'.jobs');
  const localContent=sameCharacterState(merged,content(local)),remoteContent=sameCharacterState(merged,content(remote));
  const owner=localContent&&remoteContent?(stamp(local)>stamp(remote)?local:remote):localContent?local:remoteContent?remote:null;
  merged.updatedAt=[local.updatedAt,remote.updatedAt].sort((a,b)=>Date.parse(b)-Date.parse(a))[0];
  merged.saveKind=owner?.saveKind||'auto';if(owner?.savedAt&&merged.saveKind==='manual')merged.savedAt=owner.savedAt;
  return merged;
}

/** Three-way authoring merge. The viewing window owns its open/active tabs. */
export function mergeCharacterCollections({baseline,local,remote}){
  const normalize=value=>normalizeCharacterCollection(value,{strict:true});
  const before=baseline?normalize(baseline):null,left=normalize(local),right=normalize(remote);
  const ancestors=new Map((before?.items||[]).map(row=>[row.id,row])),locals=new Map(left.items.map(row=>[row.id,row])),remotes=new Map(right.items.map(row=>[row.id,row]));
  const ids=[...new Set([...remotes.keys(),...locals.keys(),...ancestors.keys()])];
  const items=ids.map(id=>character(ancestors.get(id),locals.get(id),remotes.get(id)));
  const live=new Set(items.filter(row=>!characterIsDeleted(row)).map(row=>row.id)),openIds=left.openIds.filter(id=>live.has(id));
  const activeId=openIds.includes(left.activeId)?left.activeId:openIds[0]||'';
  try{return normalize({items,openIds,activeId});}catch(error){throw Object.assign(conflict('collection'),{cause:error});}
}

export function withCharacterView(state,view){
  const live=new Set(state.items.filter(row=>!characterIsDeleted(row)).map(row=>row.id)),openIds=(view?.openIds||state.openIds).filter(id=>live.has(id));
  return normalizeCharacterCollection({...clone(state),openIds,activeId:openIds.includes(view?.activeId)?view.activeId:openIds[0]||''},{strict:true});
}
