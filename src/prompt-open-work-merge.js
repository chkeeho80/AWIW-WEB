const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
export const samePromptCollection=(left,right)=>JSON.stringify(canonical(left))===JSON.stringify(canonical(right));
const copy=value=>structuredClone(value);
const conflict=()=>{throw Object.assign(new Error('The same prompt content changed in another browser.'),{code:'PROMPT_OPEN_CONFLICT'});};
function valueMerge(before,local,remote){
  if(samePromptCollection(local,remote)||samePromptCollection(remote,before))return copy(local);
  if(samePromptCollection(local,before))return copy(remote);
  return conflict();
}
function rowsMerge(before=[],local=[],remote=[],key=row=>row.id){
  const ancestors=new Map(before.map(row=>[key(row),row])),locals=new Map(local.map(row=>[key(row),row])),remotes=new Map(remote.map(row=>[key(row),row]));
  return [...new Set([...remotes.keys(),...locals.keys(),...ancestors.keys()])].map(id=>valueMerge(ancestors.get(id),locals.get(id),remotes.get(id))).filter(Boolean);
}
const works=(state,fallback)=>[...(state.retainedDrafts||[]),...(state.workMetadata?.currentId||fallback?[{id:state.workMetadata?.currentId||fallback,draft:state.draft}]:[])];

// Prompt work still uses its existing single revisioned collection. Reconcile
// IDs against its committed ancestor before advancing that collection revision.
export function mergePromptOpenWork({baseline,local,remote,activeId,hasCurrentWork}){
  if(!baseline)return conflict();
  const next=copy(remote),beforeWorks=works(baseline,activeId),localWorks=works(local,hasCurrentWork?activeId:null),remoteWorks=works(remote,baseline.workMetadata?.currentId?null:activeId);
  const mergedWorks=rowsMerge(beforeWorks,localWorks,remoteWorks);
  for(const name of ['saved','library','boards','archivedDrafts'])next[name]=rowsMerge(baseline[name],local[name],remote[name]);
  for(const name of ['favorites','randomizer'])next[name]=valueMerge(baseline[name],local[name],remote[name]);
  const metadataRows=rowsMerge(baseline.workMetadata?.rows,local.workMetadata?.rows,remote.workMetadata?.rows,row=>row.type+':'+row.id);
  const active=hasCurrentWork?mergedWorks.find(row=>row.id===activeId):null;
  if(hasCurrentWork&&(!active||!samePromptCollection(active.draft,local.draft)||metadataRows.some(row=>row.type==='draft'&&row.id===activeId&&row.deleted_at)))return conflict();
  next.draft=copy(local.draft);
  next.retainedDrafts=mergedWorks.filter(row=>row.id!==active?.id);
  next.workMetadata={currentId:active?.id||null,rows:metadataRows};
  if(next.retainedDrafts.length>127||next.saved.length>2000||next.library.length>2000||next.boards.length>100||next.archivedDrafts.length>2000)return conflict();
  return next;
}
