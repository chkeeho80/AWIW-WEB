export const ARCHIVED_PROMPT_WORK_LIMIT = 2000;
const validId=value=>typeof value==='string'&&value.length>0&&value.length<=160&&!value.includes('\0');
const date=value=>{
  if(value==null)return null;
  if(typeof value!=='string'||!Number.isFinite(Date.parse(value))||new Date(value).toISOString()!==value)throw new Error('Invalid prompt work date.');
  return value;
};
export function normalizePromptWorkMetadata(value){
  if(value==null)return {currentId:null,rows:[]};
  if(typeof value!=='object'||Array.isArray(value)||value.currentId!=null&&!validId(value.currentId)||!Array.isArray(value.rows)||value.rows.length>4128)throw new Error('Invalid prompt work metadata.');
  const keys=new Set(),rows=value.rows.map(row=>{
    if(!row||typeof row!=='object'||!['draft','saved'].includes(row.type)||!validId(row.id)||!['auto','manual'].includes(row.saveKind??'auto'))throw new Error('Invalid prompt work record.');
    const key=row.type+':'+row.id;if(keys.has(key))throw new Error('Duplicate prompt work record.');keys.add(key);
    return {type:row.type,id:row.id,saveKind:row.saveKind??'auto',updated_at:date(row.updated_at),deleted_at:date(row.deleted_at),restored_at:date(row.restored_at)};
  });
  return {currentId:value.currentId??null,rows};
}
export function promptWorkRecord(state,type,id){
  return state.workMetadata?.rows?.find(row=>row.type===type&&row.id===id)||{type,id,saveKind:'auto',updated_at:null,deleted_at:null,restored_at:null};
}
export function promptWorkDeleted(state,type,id){return Boolean(promptWorkRecord(state,type,id).deleted_at);}
export function updatePromptWorkRecord(state,type,id,changes){
  state.workMetadata=normalizePromptWorkMetadata(state.workMetadata);
  const rows=state.workMetadata.rows,index=rows.findIndex(row=>row.type===type&&row.id===id),record={...promptWorkRecord(state,type,id),...changes};
  if(index<0)rows.push(record);else rows[index]=record;
  return record;
}
export function promptWorkTimestamp(state){
  const latest=Math.max(0,...(state.workMetadata?.rows||[]).flatMap(row=>[row.updated_at,row.deleted_at,row.restored_at].map(value=>Date.parse(value||'')||0)));
  return new Date(Math.max(Date.now(),latest+1)).toISOString();
}
// PUT and recovery imports may come from an older browser that omitted bookkeeping.
// A deletion remains authoritative until a newer explicit restoration is recorded.
export function mergePromptWorkMetadata(previous,incoming){
  const before=normalizePromptWorkMetadata(previous),next=normalizePromptWorkMetadata(incoming),rows=new Map(before.rows.map(row=>[row.type+':'+row.id,row]));
  for(const row of next.rows){
    const key=row.type+':'+row.id,old=rows.get(key);
    if(old?.restored_at&&row.deleted_at&&row.deleted_at<=old.restored_at){rows.set(key,{...row,deleted_at:old.deleted_at,restored_at:old.restored_at});continue;}
    if(old?.deleted_at&&!row.deleted_at&&(!row.restored_at||row.restored_at<=old.deleted_at)){rows.set(key,{...row,deleted_at:old.deleted_at,restored_at:old.restored_at});continue;}
    if(old?.deleted_at&&row.deleted_at&&old.deleted_at>row.deleted_at){rows.set(key,old);continue;}
    rows.set(key,old?.restored_at&&(!row.restored_at||old.restored_at>row.restored_at)?{...row,restored_at:old.restored_at}:row);
  }
  return {currentId:incoming===undefined?before.currentId:next.currentId,rows:[...rows.values()]};
}
