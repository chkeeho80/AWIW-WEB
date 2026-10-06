const copy=value=>JSON.parse(JSON.stringify(value));
const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
const equal=(left,right)=>JSON.stringify(canonical(left))===JSON.stringify(canonical(right));
const sameContent=(left,right)=>!!left&&!!right&&left.title===right.title&&equal(left.snapshot,right.snapshot);
const metadata=value=>({saveKind:value.saveKind||'auto',savedAt:value.savedAt||'',deletedAt:value.deletedAt||'',restoredAt:value.restoredAt||''});
export const sameComposerWork=(left,right)=>sameContent(left,right)&&equal(metadata(left),metadata(right));
export const sameComposerWorkState=(left,right)=>equal(left,right);
export const composerWorkIsDeleted=value=>Boolean(value?.deletedAt);
const stamp=value=>Date.parse(value)||0;
function lifecycle(left,right){
  const leftAt=Math.max(stamp(left.deletedAt),stamp(left.restoredAt)),rightAt=Math.max(stamp(right.deletedAt),stamp(right.restoredAt));
  return leftAt>rightAt?left:rightAt>leftAt?right:left.deletedAt?left:right;
}
function withLifecycle(content,owner){const value=copy(content);for(const key of ['deletedAt','restoredAt']){if(owner[key])value[key]=owner[key];else delete value[key];}return value;}

// Closing a tab never deletes a work. Merge authoring by stable identity, and
// retain both versions when their shared committed ancestor cannot choose one.
export function mergeComposerWorks({baseline,local,remote,createId=()=>globalThis.crypto.randomUUID(),recoveredTitle=title=>title+' — recovered',preferLocal=false,preferRemote=false,protectActive=false}) {
  const ancestors=new Map((baseline?.items||[]).map(item=>[item.id,item]));
  const locals=new Map(local.items.map(item=>[item.id,item]));
  const items=[],mapped=new Map(),recoveredIds=[];
  const identifiers=new Set([...local.items,...remote.items].map(item=>item.id));
  for(const saved of remote.items){
    const draft=locals.get(saved.id),ancestor=ancestors.get(saved.id);
    if(!draft){items.push(copy(saved));continue;}
    locals.delete(saved.id);
    const owner=lifecycle(draft,saved);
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
    items.push(recovered);if(recovery===draft)mapped.set(draft.id,recovered.id);recoveredIds.push(recovered.id);
  }
  for(const draft of locals.values())items.push(copy(draft));
  if(items.length>512||items.filter(item=>!composerWorkIsDeleted(item)).length>128)throw Object.assign(new Error('The merged collection exceeds the saved-work limit.'),{code:'WORK_MERGE_LIMIT'});
  const localActive=mapped.get(local.activeId)||local.activeId;
  const localChanged=!baseline||local.items.some(item=>!sameComposerWork(item,ancestors.get(item.id)));
  const tabsChanged=baseline&&!equal({openIds:local.openIds,activeId:local.activeId},{openIds:baseline.openIds,activeId:baseline.activeId});
  const keepLocal=!preferRemote&&(preferLocal||protectActive||localChanged||tabsChanged||mapped.has(local.activeId));
  let activeId=keepLocal?localActive:remote.activeId;
  const localOpen=local.openIds.map(key=>mapped.get(key)||key),remoteOpen=remote.openIds;
  let openIds=[...new Set(keepLocal?(localOpen.length?[...localOpen,...remoteOpen]:[]):remoteOpen)].filter(key=>items.some(item=>item.id===key&&!composerWorkIsDeleted(item)));
  if(activeId&&items.some(item=>item.id===activeId&&!composerWorkIsDeleted(item))&&!openIds.includes(activeId))openIds.unshift(activeId);
  if(!items.some(item=>item.id===activeId&&!composerWorkIsDeleted(item)))activeId=openIds[0]||'';
  if(openIds.length>16){openIds=openIds.slice(0,16);if(!openIds.includes(activeId))openIds[15]=activeId;}
  return {state:{items,openIds,activeId},recoveredIds};
}
