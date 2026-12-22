const copy=value=>JSON.parse(JSON.stringify(value));
const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
const equal=(left,right)=>JSON.stringify(canonical(left))===JSON.stringify(canonical(right));
const sameContent=(left,right)=>!!left&&!!right&&left.title===right.title&&equal(left.snapshot,right.snapshot);
const metadata=value=>({saveKind:value.saveKind||'auto',savedAt:value.savedAt||'',deletedAt:value.deletedAt||'',restoredAt:value.restoredAt||''});
export const sameComposerWork=(left,right)=>sameContent(left,right)&&equal(metadata(left),metadata(right));
export const sameComposerWorkState=(left,right)=>equal(left,right);
export const composerWorkIsDeleted=value=>Boolean(value?.deletedAt);
// How many works of one kind (not in the trash) are kept: a person's own works are not refused at a small number (it was 128).
// The whole collection of a kind is still saved as one record of at most 32 MiB (composer-works.mjs), which bounds it first.
export const COMPOSER_WORK_LIMIT=1000;
const stamp=value=>Date.parse(value)||0;
function lifecycle(left,right){
  const leftAt=Math.max(stamp(left.deletedAt),stamp(left.restoredAt)),rightAt=Math.max(stamp(right.deletedAt),stamp(right.restoredAt));
  return leftAt>rightAt?left:rightAt>leftAt?right:left.deletedAt?left:right;
}
function withLifecycle(content,owner){const value=copy(content);for(const key of ['deletedAt','restoredAt']){if(owner[key])value[key]=owner[key];else delete value[key];}return value;}

// Closing a tab never deletes a work. Merge authoring by stable identity, and
// retain both versions when their shared committed ancestor cannot choose one.
export function mergeComposerWorks({baseline,local,remote,createId=()=>globalThis.crypto.randomUUID(),recoveredTitle=title=>title+' — recovered',preferLocal=false,preferRemote=false,protectActive=false,preserveOpenTabs=false}) {
  const ancestors=new Map((baseline?.items||[]).map(item=>[item.id,item]));
  const locals=new Map(local.items.map(item=>[item.id,item]));
  const remoteItems=[...remote.items],remoteIds=new Set(remote.items.map(row=>row.id)),remoteDeletions=new Map((remote.tombstones||[]).map(row=>[row.id,row]));
  for(const item of remote.items)if(item.deletedAt)remoteDeletions.set(item.id,{id:item.id,deletedAt:item.deletedAt});
  // A compact marker carries lifecycle authority, never invented authoring.
  // Use the committed ancestor only for three-way edit comparison; uncommitted
  // deletion snapshots stay local until the server has archived them.
  for(const marker of remote.tombstones||[])if(!remoteIds.has(marker.id)){
    const ancestor=ancestors.get(marker.id);
    remoteItems.push({...copy(ancestor||{id:marker.id,title:locals.get(marker.id)?.title||'',snapshot:{}}),deletedAt:marker.deletedAt,updatedAt:marker.deletedAt});
  }
  for(const marker of local.tombstones||[])if(!locals.has(marker.id)){
    const ancestor=ancestors.get(marker.id)||remote.items.find(item=>item.id===marker.id);
    locals.set(marker.id,{...copy(ancestor||{id:marker.id,title:'',snapshot:{}}),deletedAt:marker.deletedAt,updatedAt:marker.deletedAt});
  }
  const items=[],mapped=new Map(),recoveredIds=[];
  const identifiers=new Set([...locals.values(),...remoteItems].map(item=>item.id));
  for(const saved of remoteItems){
    const draft=locals.get(saved.id),ancestor=ancestors.get(saved.id);
    if(!draft){items.push(copy(saved));continue;}
    locals.delete(saved.id);
    const owner=lifecycle(draft,saved);
    if(draft.deletedAt&&saved.deletedAt){items.push(withLifecycle(saved,owner));continue;}
    if(sameContent(draft,saved)){
      const newest=stamp(draft.savedAt||draft.updatedAt)>stamp(saved.savedAt||saved.updatedAt)?draft:saved;
      items.push(withLifecycle(newest,owner));continue;
    }
    const deletedConflict=owner.deletedAt&&((saved.deletedAt&&!draft.deletedAt&&(!ancestor||!sameContent(draft,ancestor)))||(draft.deletedAt&&!saved.deletedAt&&(!ancestor||!sameContent(saved,ancestor))));
    if(!deletedConflict&&ancestor&&sameContent(draft,ancestor)&&!(protectActive&&draft.id===local.activeId)){
      items.push(withLifecycle(saved,owner));continue;
    }
    if(!deletedConflict&&ancestor&&sameContent(saved,ancestor)){items.push(withLifecycle(draft,owner));continue;}
    const retained=deletedConflict&&draft.deletedAt?draft:saved,recovery=retained===saved?draft:saved;
    items.push(withLifecycle(retained,owner));
    let recoveredId;do{recoveredId=createId();}while(identifiers.has(recoveredId));identifiers.add(recoveredId);
    const recovered={...withLifecycle(recovery,owner),id:recoveredId,title:recoveredTitle(recovery.title).slice(0,160),saveKind:'auto'};delete recovered.savedAt;
    if(deletedConflict){delete recovered.deletedAt;delete recovered.restoredAt;}
    items.push(recovered);if(recovery===draft)mapped.set(draft.id,recovered.id);recoveredIds.push(recovered.id);
  }
  for(const draft of locals.values())items.push(copy(draft));
  const tombstones=new Map();
  const liveItems=items.filter(item=>{
    const acknowledged=remoteDeletions.get(item.id);
    if(item.deletedAt&&acknowledged&&stamp(acknowledged.deletedAt)>=stamp(item.deletedAt)){
      tombstones.set(item.id,{id:item.id,deletedAt:item.deletedAt});return false;
    }
    return true;
  });
  if(liveItems.filter(item=>!composerWorkIsDeleted(item)).length>COMPOSER_WORK_LIMIT)throw Object.assign(new Error('The merged collection exceeds the saved-work limit.'),{code:'WORK_MERGE_LIMIT'});
  const localActive=mapped.get(local.activeId)||local.activeId;
  const localChanged=!baseline||local.items.some(item=>!sameComposerWork(item,ancestors.get(item.id)));
  const tabsChanged=baseline&&!equal({openIds:local.openIds,activeId:local.activeId},{openIds:baseline.openIds,activeId:baseline.activeId});
  const keepLocal=!preferRemote&&(preferLocal||protectActive||localChanged||tabsChanged||mapped.has(local.activeId));
  let activeId=keepLocal?localActive:remote.activeId;
  const localOpen=local.openIds.map(key=>mapped.get(key)||key),remoteOpen=remote.openIds;
  // A tab removed since the shared baseline was closed locally. An older
  // server tab list must not reopen it when another local work arrives during
  // recovery; genuinely new remote tabs can still join the workspace.
  const closedLocally=new Set((baseline?.openIds||[]).filter(key=>!local.openIds.includes(key)));
  // A newly created work may already be saved remotely when its response is
  // lost. It has no ancestor yet, but its local closed state is still known.
  for(const item of local.items)if(!ancestors.has(item.id)&&!local.openIds.includes(item.id))closedLocally.add(item.id);
  const incomingOpen=preserveOpenTabs?[]:remoteOpen.filter(key=>!closedLocally.has(key));
  let openIds=[...new Set(keepLocal?(localOpen.length?[...localOpen,...incomingOpen]:[]):remoteOpen)].filter(key=>liveItems.some(item=>item.id===key&&!composerWorkIsDeleted(item)));
  if(activeId&&liveItems.some(item=>item.id===activeId&&!composerWorkIsDeleted(item))&&!openIds.includes(activeId))openIds.unshift(activeId);
  if(!liveItems.some(item=>item.id===activeId&&!composerWorkIsDeleted(item)))activeId=openIds[0]||'';
  if(openIds.length>16){openIds=openIds.slice(0,16);if(!openIds.includes(activeId))openIds[15]=activeId;}
  return {state:{items:liveItems,openIds,activeId,...(tombstones.size?{tombstones:[...tombstones.values()]}:{})},recoveredIds};
}
