import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { createAtomicStateStore } from './atomic-state-store.mjs';

const kinds=['image','music','radio'];
const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
const object=value=>value && typeof value==='object' && !Array.isArray(value);
const MAX_BYTES=32*1024*1024;
const timestamp=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value)&&Number.isFinite(Date.parse(value));
export function normalizeComposerWorks(value) {
  if(!object(value)||!Array.isArray(value.items)||value.items.length>512||!Array.isArray(value.openIds)||value.openIds.length>16)throw fail(400,'Invalid composer work collection.');
  const identifiers=new Set();
  const items=value.items.map(item=>{
    if(!object(item)||typeof item.id!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(item.id)||identifiers.has(item.id))throw fail(400,'Invalid or duplicate work identifier.');
    identifiers.add(item.id);
    if(typeof item.title!=='string'||!item.title.trim()||item.title.length>160||/[\u0000-\u001f]/.test(item.title))throw fail(400,'Invalid work name.');
    if(!object(item.snapshot))throw fail(400,'Invalid work snapshot.');
    if(typeof item.updatedAt!=='string'||!Number.isFinite(Date.parse(item.updatedAt)))throw fail(400,'Invalid work date.');
    if(item.saveKind!==undefined&&!['auto','manual'].includes(item.saveKind))throw fail(400,'Invalid work save kind.');
    for(const key of ['savedAt','deletedAt','restoredAt'])if(item[key]!==undefined&&!timestamp(item[key]))throw fail(400,'Invalid work '+key+'.');
    if(item.deletedAt&&item.restoredAt&&Date.parse(item.deletedAt)<=Date.parse(item.restoredAt))throw fail(400,'Invalid work deletion date.');
    return {id:item.id,title:item.title.trim(),snapshot:structuredClone(item.snapshot),updatedAt:item.updatedAt,
      ...(item.saveKind?{saveKind:item.saveKind}:{}),...Object.fromEntries(['savedAt','deletedAt','restoredAt'].filter(key=>item[key]!==undefined).map(key=>[key,item[key]]))};
  });
  if(items.filter(item=>!item.deletedAt).length>128)throw fail(400,'Too many active composer works.');
  const openIds=[...new Set(value.openIds)];
  if(openIds.length!==value.openIds.length||openIds.some(id=>!identifiers.has(id)||items.find(item=>item.id===id).deletedAt)||typeof value.activeId!=='string'||(value.activeId&&!openIds.includes(value.activeId))||(!value.activeId&&openIds.length))throw fail(400,'Invalid open work tabs.');
  const result={items,openIds,activeId:value.activeId};
  if(Buffer.byteLength(JSON.stringify(result))>MAX_BYTES)throw fail(413,'Composer work collection exceeds 32 MiB.');
  return result;
}

// Full-collection writes from an older client must not erase a tombstone or
// mistake an omitted deletion field for an explicit restore.
function preserveWorkLifecycle(incoming,previous){
  const candidates=new Map(incoming.items.map(item=>[item.id,item]));
  for(const prior of previous.items){
    const next=candidates.get(prior.id);
    if(prior.deletedAt){
      const restored=next&&!next.deletedAt&&next.restoredAt&&Date.parse(next.restoredAt)>Date.parse(prior.deletedAt);
      if(!restored){
        const retained=structuredClone(prior);
        // A repeated deletion may advance its lifecycle marker, but changing
        // a tombstoned snapshot requires an explicit restoration first.
        if(next?.deletedAt&&Date.parse(next.deletedAt)>Date.parse(prior.deletedAt)){retained.deletedAt=next.deletedAt;retained.updatedAt=next.deletedAt;}
        candidates.set(prior.id,retained);
      }
    }else if(prior.restoredAt){
      if(!next)candidates.set(prior.id,structuredClone(prior));
      else if(next.deletedAt&&Date.parse(next.deletedAt)<=Date.parse(prior.restoredAt))candidates.set(prior.id,structuredClone(prior));
      else if(!next.deletedAt&&(!next.restoredAt||Date.parse(next.restoredAt)<Date.parse(prior.restoredAt)))next.restoredAt=prior.restoredAt;
    }
    const retained=candidates.get(prior.id);
    if(retained&&retained.saveKind===undefined&&isDeepStrictEqual(retained.snapshot,prior.snapshot)){
      if(prior.saveKind)retained.saveKind=prior.saveKind;
      if(prior.savedAt)retained.savedAt=prior.savedAt;
    }
  }
  const items=[...candidates.values()],openIds=incoming.openIds.filter(id=>!candidates.get(id)?.deletedAt);
  const activeId=openIds.includes(incoming.activeId)?incoming.activeId:openIds[0]||'';
  return normalizeComposerWorks({items,openIds,activeId});
}

export async function createComposerWorksService({dataDir}) {
  await mkdir(dataDir,{recursive:true});
  const file=path.join(dataDir,'composer-works.json');
  let collections={};
  try {
    const stored=JSON.parse(await readFile(file,'utf8'));
    if(stored.schemaVersion!==1)throw new Error('Unsupported composer work storage version.');
    for(const kind of kinds)if(stored.collections?.[kind]){
      const row=stored.collections[kind];
      if(!Number.isSafeInteger(row.revision)||row.revision<0)throw new Error('Invalid composer work storage revision.');
      collections[kind]={revision:row.revision,state:normalizeComposerWorks(row.state)};
    }
  }catch(error){if(error.code!=='ENOENT')throw error;}
  const store=createAtomicStateStore({path:file,initialState:{schemaVersion:1,collections}});
  let mutations=Promise.resolve();
  const get=kind=>structuredClone(collections[kind]||{revision:0,state:{items:[],openIds:[],activeId:''}});
  function save(kind,body) {
    const state=normalizeComposerWorks(body?.state), revision=body?.revision;
    if(!Number.isSafeInteger(revision)||revision<0)throw fail(400,'Invalid work revision.');
    const result=mutations.then(async()=>{
      if(get(kind).revision!==revision)throw fail(409,'This work collection was changed in another window. Your local changes have been preserved.');
      const safeState=preserveWorkLifecycle(state,get(kind).state);
      const next={...collections,[kind]:{revision:revision+1,state:safeState}};
      await store.save({schemaVersion:1,collections:next});
      collections=next;
      return get(kind);
    });
    mutations=result.catch(()=>{});
    return result;
  }
  return {
    async handle({method,path:route,body}) {
      const match=route.match(/^\/api\/composer\/works\/(image|music|radio)$/);
      if(!match)return null;
      if(method==='GET')return {status:200,data:get(match[1])};
      if(method==='PUT')return {status:200,data:await save(match[1],body)};
      throw fail(405,'Method not allowed.');
    },
    async close(){await mutations;await store.flush();},
  };
}
