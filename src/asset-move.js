import {getLocale} from './i18n.js';
import {assetOperationRequest,normalizeOperationItems,assetOperationResults} from './asset-operations.js';

export function createAssetMove({escapeHtml,toast=()=>{},onApplied=()=>{}}={}){
  const esc=escapeHtml||((v)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));
  const tr=(en,ko)=>getLocale()==='ko'?ko:en;
  let dialog=null,items=[],sources=[],folders=[],sourceId='',relativePath='',busy=false,error='',review=null,result=null,opener=null,generation=0;
  const button=(label,action,value='',extra='')=>`<button type="button" class="button" data-move-action="${action}" data-value="${esc(value)}" ${busy?'disabled':''} ${extra}>${label}</button>`;
  const currentPath=()=>{const source=sources.find(item=>item.id===sourceId);return source?(source.path+(relativePath?(/[\\/]$/.test(source.path)?'':source.path.includes('\\')?'\\':'/')+relativePath:'')):'';};
  function render(){
    if(!dialog)return;
    dialog.innerHTML=`<header><h2 id="asset-move-title">${result?tr('Move results','이동 결과'):review?tr('Move these files?','이 파일들을 이동할까요?'):tr('Move to folder','폴더로 이동')}</h2>${button(tr('Cancel','취소'),'close')}</header>
      <div class="asset-operation-body"><p class="asset-operation-count">${items.length} ${tr('selected files','개 파일 선택됨')}</p>
      ${error?`<p class="asset-delete-error" role="alert">${esc(error)}</p>`:''}
      ${result?`<ul class="asset-operation-results">${(result.items||[]).map(item=>`<li><strong>${esc(item.name||item.assetId)}</strong><span>${esc(item.error||item.status)}</span></li>`).join('')}</ul><p>${tr('Results are saved in Activity. Files that could not be moved remain selected.','결과는 활동 기록에 저장됩니다. 이동하지 못한 파일은 선택을 유지합니다.')}</p>`:review?`
        <div class="asset-move-destination"><small>${tr('Destination','대상 폴더')}</small><strong>${esc(currentPath())}</strong></div>
        <ul class="asset-operation-targets">${(review.items||items).map(item=>`<li><strong>${esc(item.name||item.file||item.assetId)}</strong>${(item.files||[]).map(file=>`<small>${esc(file.from||file.path||'')} → ${esc(file.to||file.destination||'')}</small>`).join('')}</li>`).join('')}</ul>
        <p class="asset-delete-pending">${tr('Metadata, favorites and library links are preserved. Existing files will never be overwritten.','메타데이터·즐겨찾기·자산 연결을 유지합니다. 같은 이름의 기존 파일은 덮어쓰지 않습니다.')}</p>
        ${(review.warnings||[]).map(w=>`<p class="asset-delete-note">${esc(w)}</p>`).join('')}`:`
        <label class="asset-move-source">${tr('Registered folder','등록된 폴더')}<select data-move-source ${busy?'disabled':''}><option value="">${tr('Choose a folder','폴더 선택')}</option>${sources.map(source=>`<option value="${esc(source.id)}" ${source.id===sourceId?'selected':''}>${esc(source.name&&source.name!==source.path?source.name+' · '+source.path:source.path)}</option>`).join('')}</select></label>
        ${sourceId?`<div class="asset-move-location">${relativePath?button('↑ '+tr('Parent folder','상위 폴더'),'parent'):''}<code>${esc(currentPath())}</code></div><div class="asset-move-folders" aria-label="${tr('Subfolders','하위 폴더')}">${folders.length?folders.map(folder=>button('▸ '+esc(folder.name),'folder',folder.relativePath)).join(''):`<p class="muted">${busy?tr('Loading folders…','폴더 불러오는 중…'):tr('No subfolders. You can use this folder.','하위 폴더가 없습니다. 현재 폴더를 선택할 수 있습니다.')}</p>`}</div>`:`<p class="muted">${busy?tr('Loading folders…','폴더 불러오는 중…'):tr('Choose a registered folder, then open a subfolder if needed.','등록된 폴더를 선택한 뒤 필요한 하위 폴더로 들어가세요.')}</p>`}
        <p class="asset-delete-note">${tr('Files keep their names. Name conflicts are checked before moving.','파일명은 유지합니다. 이동 전에 같은 이름의 파일이 있는지 확인합니다.')}</p>`}</div>
      <footer>${result?button(tr('Close','닫기'),'close'):review?button(tr('Change folder','폴더 변경'),'back')+button(busy?tr('Moving…','이동 중…'):tr('Move files','파일 이동'),'apply'):button(busy?tr('Checking…','확인 중…'):tr('Review move','이동 확인'),'review','',sourceId?'':'disabled')}</footer>`;
  }
  async function browse(nextSource='',nextPath=''){
    const token=generation;busy=true;error='';sourceId=nextSource;relativePath=nextPath;folders=[];render();
    try{const query=new URLSearchParams({kind:items[0].kind,...(sourceId?{sourceId,relativePath}:{})});const data=await assetOperationRequest('moves','destinations?'+query);
      if(token!==generation)return;sources=data.sources||sources;folders=data.folders||[];sourceId=data.sourceId||nextSource;relativePath=data.relativePath??nextPath;
    }catch(e){if(token===generation)error=e.message;}
    finally{if(token===generation){busy=false;render();}}
  }
  async function act(action,value=''){
    if(busy)return;if(action==='close'){close();return;}if(action==='back'){review=null;error='';render();return;}
    if(action==='folder')return browse(sourceId,value);
    if(action==='parent'){const parts=relativePath.split(/[\\/]/);parts.pop();return browse(sourceId,parts.join('/'));}
    if(!['review','apply'].includes(action)||action==='review'&&!sourceId||action==='apply'&&!review)return;
    const token=generation;busy=true;error='';render();
    try{
      if(action==='review'){const data=await assetOperationRequest('moves','review',{items:items.map(({kind,assetId})=>({kind,assetId})),destination:{sourceId,relativePath}});if(token!==generation)return;review=data.review;}
      else{const data=await assetOperationRequest('moves','apply',{reviewId:review.id,nonce:review.nonce});if(token!==generation)return;result=data.operation;await onApplied(assetOperationResults(data),result);if(token!==generation)return;if(result.status==='completed'){toast(tr('Files moved.','파일을 이동했습니다.'));close();}else error=result.error||tr('Some files could not be moved.','일부 파일을 이동하지 못했습니다.');}
    }catch(e){if(token===generation)error=e.message;}
    finally{if(token===generation){busy=false;render();dialog?.querySelector('[data-move-action="close"]')?.focus();}}
  }
  async function open(assets,destination){
    close();opener=document.activeElement;items=normalizeOperationItems(assets);if(!items.length)return;
    sources=[];folders=[];sourceId='';relativePath='';busy=false;error='';review=null;result=null;
    dialog=document.createElement('dialog');dialog.className='asset-delete-dialog asset-move-dialog';dialog.setAttribute('aria-labelledby','asset-move-title');document.body.append(dialog);
    dialog.addEventListener('cancel',event=>{event.preventDefault();if(!busy)close();});
    dialog.addEventListener('click',event=>{const button=event.target.closest('[data-move-action]');if(button)void act(button.dataset.moveAction,button.dataset.value);});
    dialog.addEventListener('change',event=>{if(event.target.matches('[data-move-source]'))void browse(event.target.value);});
    render();dialog.showModal();dialog.querySelector('[data-move-action="close"]')?.focus();
    const token=generation;await browse(destination?.sourceId||'',destination?.relativePath||'');if(token===generation&&destination&&!error)await act('review');
  }
  function close(){generation++;if(dialog){dialog.close();dialog.remove();dialog=null;}opener?.isConnected&&opener.focus?.({preventScroll:true});opener=null;}
  return {open,close};
}
