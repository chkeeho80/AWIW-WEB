import {getLocale} from './i18n.js';
import {assetOperationRequest,normalizeOperationItems,assetOperationResults} from './asset-operations.js';

export function createAssetDelete({escapeHtml,toast=()=>{},onDeleted=()=>{},onApplied=()=>{}}={}) {
  const esc=escapeHtml||((v)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));
  const tr=(en,ko)=>getLocale()==='ko'?ko:en;
  let dialog=null,items=[],review=null,busy=false,error='',deleteMetadata=false,result=null,generation=0,opener=null;
  const button=(label,action,cls='')=>`<button type="button" class="button ${cls}" data-delete-action="${action}" ${busy?'disabled':''}>${label}</button>`;
  function render(){
    if(!dialog)return;
    const final=!!review,targets=review?.items||items;
    dialog.innerHTML=`<header><div><span class="asset-delete-step">${tr('DELETE ASSETS','자산 삭제')}</span><h2 id="asset-delete-title">${result?tr('Deletion results','삭제 결과'):final?tr('How should these files be deleted?','어떤 방법으로 삭제할까요?'):tr('Delete the selected files?','선택한 파일을 삭제할까요?')}</h2></div>${button(result?tr('Close','닫기'):tr('Cancel','취소'),'close')}</header>
      <div class="asset-operation-body"><p class="asset-operation-count">${targets.length} ${tr('selected files','개 파일 선택됨')}</p>
      <ul class="asset-operation-targets">${targets.map(item=>`<li><strong>${esc(item.name||item.file||item.id||item.assetId)}</strong><small>${esc(item.path||item.files?.[0]?.path||'')}</small></li>`).join('')}</ul>
      ${error?`<p class="asset-delete-error" role="alert">${esc(error)}</p>`:''}
      ${!result?`<p class="asset-delete-pending"><strong>${tr('Nothing has been deleted yet.','아직 파일과 기록은 삭제되지 않았습니다.')}</strong>${final?tr('Choose a method below to confirm deletion. Cancel keeps files and records unchanged.','아래에서 삭제 방법을 선택해야 파일과 선택한 기록을 함께 처리합니다. 취소하면 모두 그대로 유지합니다.'):tr('You will confirm once more and choose Recycle Bin or permanent deletion.','한 번 더 확인한 뒤 휴지통으로 보내기 또는 영구 삭제를 선택합니다.')}</p>`:''}
      ${result?`<p>${tr('Results are saved in Activity. Unprocessed files remain selected so you can review or retry them.','결과는 활동 기록에 저장됩니다. 처리하지 못한 파일은 선택을 유지하므로 확인 후 다시 시도할 수 있습니다.')}</p>${renderResults()}`:final?`
        <dl><div><dt>${tr('Asset records','자산 기록')}</dt><dd>${deleteMetadata?tr('Delete saved metadata, favorites and library links with the files.','파일 처리와 함께 저장된 메타데이터·즐겨찾기·자산 연결도 삭제'):tr('Keep saved metadata; mark files as missing.','저장된 메타데이터 유지 · 파일 없음으로 표시')}</dd></div></dl>
        ${deleteMetadata?`<p class="asset-delete-note">${tr('Asset records are not recoverable from the Recycle Bin.','자산 기록은 휴지통에서 복원할 수 없습니다.')}</p>`:''}
        <p class="asset-delete-note">${tr('Permanent deletion cannot be undone. Recycle Bin is the recoverable option.','영구 삭제는 되돌릴 수 없습니다. 복원하려면 휴지통으로 보내기를 선택하세요.')}</p>
        ${(review.warnings||[]).map(w=>`<p class="asset-delete-note">${esc(w)}</p>`).join('')}`:`
        <label class="asset-delete-check"><input type="checkbox" data-delete-metadata ${deleteMetadata?'checked':''} ${busy?'disabled':''}><span><strong>${tr('Also delete asset metadata records','자산관리의 메타데이터 기록도 함께 삭제')}</strong><small>${tr('Saved metadata, favorites and collection links are deleted only after your final confirmation. Leave unchecked to keep these records.','메타데이터·즐겨찾기·컬렉션 연결은 마지막 확인 후에만 삭제합니다. 체크하지 않으면 기록을 유지합니다.')}</small></span></label>
        <p class="asset-delete-note">${tr('Only selected original files are deleted. Other files and sidecars are kept.','선택한 원본 파일만 삭제합니다. 다른 파일과 별도 미리보기·메타데이터 파일은 유지합니다.')}</p>`}</div>
      <footer>${result?button(tr('Close','닫기'),'close'):final?button(tr('Back','이전'),'back')+button(busy?tr('Processing…','처리 중…'):tr('Move to Recycle Bin','휴지통으로 보내기'),'recycle','asset-delete-danger')+button(tr('Delete permanently','영구 삭제'),'permanent','asset-delete-danger asset-delete-permanent'):button(busy?tr('Checking files…','파일 확인 중…'):tr('Yes, continue','예, 계속'),'review','asset-delete-danger')}</footer>`;
  }
  function renderResults(){
    const entries=result?.items||result?.results||[];
    return entries.length?`<ul class="asset-operation-results">${entries.map(entry=>`<li><strong>${esc(entry.name||items.find(item=>item.assetId===(entry.assetId||entry.id))?.file||entry.assetId||entry.id)}</strong><span>${esc(entry.error||entry.status||'')}</span></li>`).join('')}</ul>`:'';
  }
  async function act(action){
    if(busy)return;if(action==='close'){close();return;}if(action==='back'){review=null;error='';render();return;}
    const applying=['recycle','permanent'].includes(action);
    if(action!=='review'&&!applying||applying&&!review)return;
    const token=generation;busy=true;error='';render();
    try{
      if(action==='review'){
        const data=await assetOperationRequest('deletions','review',{items:items.map(({kind,assetId})=>({kind,assetId})),deleteMetadata});
        if(token!==generation)return;review=data.review;
      }else{
        const data=await assetOperationRequest('deletions','apply',{reviewId:review.id,nonce:review.nonce,mode:action});
        if(token!==generation)return;result=data.operation;
        const assets=assetOperationResults(data);
        for(const asset of assets)await onDeleted(asset);
        await onApplied(assets,result);
        if(token!==generation)return;
        if(result.status==='completed'){toast(tr('Files deleted.','파일을 삭제했습니다.'));close();}
        else error=result.error||tr('Some files could not be deleted.','일부 파일을 삭제하지 못했습니다.');
      }
    }catch(e){if(token===generation)error=e.message;}
    finally{if(token===generation){busy=false;render();if(action==='review')dialog?.querySelector('[data-delete-action="close"]')?.focus();}}
  }
  function open(assets){
    close();opener=document.activeElement;items=normalizeOperationItems(assets);if(!items.length)return;
    deleteMetadata=false;busy=false;error='';review=null;result=null;
    dialog=document.createElement('dialog');dialog.className='asset-delete-dialog';dialog.setAttribute('aria-labelledby','asset-delete-title');document.body.append(dialog);
    dialog.addEventListener('cancel',e=>{e.preventDefault();if(!busy)close();});
    dialog.addEventListener('change',e=>{if(e.target.matches('[data-delete-metadata]'))deleteMetadata=e.target.checked;});
    dialog.addEventListener('click',e=>{const b=e.target.closest('[data-delete-action]');if(b)void act(b.dataset.deleteAction);});
    render();dialog.showModal();dialog.querySelector('[data-delete-action="close"]')?.focus();
  }
  function close(){generation++;if(dialog){dialog.close();dialog.remove();dialog=null;}opener?.isConnected&&opener.focus?.({preventScroll:true});opener=null;}
  // One asset, no window: review, then Recycle Bin, keeping the record (the window's own default path).
  // A review that carries warnings is shown in the window instead, and false is returned.
  async function quick(asset){
    const [item]=normalizeOperationItems(asset);if(!item)return false;
    const data=await assetOperationRequest('deletions','review',{items:[{kind:item.kind,assetId:item.assetId}],deleteMetadata:false});
    if((data.review?.warnings||[]).length){open(asset);return false;}
    const applied=await assetOperationRequest('deletions','apply',{reviewId:data.review.id,nonce:data.review.nonce,mode:'recycle'});
    const assets=assetOperationResults(applied);for(const done of assets)await onDeleted(done);await onApplied(assets,applied.operation);
    if(applied.operation?.status!=='completed')throw new Error(applied.operation?.error||tr('The file could not be deleted.','파일을 삭제하지 못했습니다.'));
    return true;
  }
  return {open,close,quick};
}
