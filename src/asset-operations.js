export function normalizeOperationItems(value){
  const items=Array.isArray(value)?value:value?.items||[value],seen=new Set();
  return items.filter(Boolean).flatMap(item=>{const assetId=item.assetId||item.id,key=item.kind+':'+assetId;if(!assetId||!['image','model'].includes(item.kind)||seen.has(key))return[];seen.add(key);return[{...item,assetId}];});
}

export async function assetOperationRequest(operation,path,body){
  const response=await fetch(`/api/asset-${operation}/${path}`,{method:body===undefined?'GET':'POST',cache:'no-store',headers:body===undefined?{Accept:'application/json'}:{'Content-Type':'application/json','X-AWIW-Request':'1'},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const data=await response.json();if(!response.ok)throw new Error(data?.error?.message||`Request failed (${response.status})`);return data;
}

export function assetOperationResults(data){return (data.assets||[data.asset]).filter(Boolean);}

// Drag only assets from this mounted library. A browser file drop never moves
// files without first showing the same destination review used by the button.
export function bindAssetMoveDrag(root,{signal,cardSelector,idAttribute,getItems,getSelection,kind,openMove}){
  let dragged=[];
  const clear=()=>root.querySelectorAll('.asset-drop-target').forEach(el=>el.classList.remove('asset-drop-target'));
  root.addEventListener('dragstart',event=>{
    const card=event.target.closest?.(cardSelector);if(!card||event.target.closest?.('input,textarea,select'))return;
    const id=card.getAttribute(idAttribute),selected=getSelection(),ids=selected.has(id)?selected:new Set([id]);
    dragged=getItems().filter(item=>ids.has(item.id)).map(item=>({...item,kind}));
    if(dragged.length!==ids.size||dragged.some(item=>item.availability!=='available'||item.remoteOnly)){dragged=[];event.preventDefault();return;}
    event.dataTransfer?.setData('application/x-awiw-assets',JSON.stringify(dragged.map(item=>({kind,assetId:item.id}))));
    if(event.dataTransfer)event.dataTransfer.effectAllowed='move';
  },{signal});
  root.addEventListener('dragover',event=>{
    const target=event.target.closest?.('[data-asset-move-source]');if(!target||!dragged.length)return;
    event.preventDefault();clear();target.classList.add('asset-drop-target');if(event.dataTransfer)event.dataTransfer.dropEffect='move';
  },{signal});
  root.addEventListener('dragleave',event=>{const target=event.target.closest?.('[data-asset-move-source]');if(target&&!target.contains(event.relatedTarget))target.classList.remove('asset-drop-target');},{signal});
  root.addEventListener('drop',event=>{
    const target=event.target.closest?.('[data-asset-move-source]');clear();if(!target||!dragged.length)return;event.preventDefault();
    openMove(dragged,{sourceId:target.dataset.assetMoveSource,relativePath:target.dataset.assetMovePath||''});dragged=[];
  },{signal});
  root.addEventListener('dragend',()=>{dragged=[];clear();},{signal});
}
