import {getLocale} from './i18n.js';
import {assetOperationRequest,normalizeOperationItems,assetOperationResults} from './asset-operations.js';

// The one delete window for pictures, videos, sounds and models. One step: you see what goes, choose whether its
// library record goes too, and send it to the Recycle Bin (or, pressed twice, delete it for good). The server's
// review runs right before the delete; when it has warnings they are shown and a second press goes ahead.
const RECORDS_KEY='awiw.assetDelete.records';
const remembered=()=>{try{return localStorage.getItem(RECORDS_KEY)!=='0';}catch{return true;}};
const remember=on=>{try{localStorage.setItem(RECORDS_KEY,on?'1':'0');}catch{/* private mode */}};

export function createAssetDelete({escapeHtml,toast=()=>{},onDeleted=()=>{},onApplied=()=>{}}={}) {
  const esc=escapeHtml||((v)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));
  const tr=(en,ko)=>String(getLocale()||'').startsWith('ko')?ko:en;
  let dialog=null,items=[],review=null,busy='',error='',deleteMetadata=true,result=null,generation=0,opener=null,sure=false,sureTimer=0,warned=false;
  const label=item=>item.name||item.file||item.id||item.assetId;
  const ext=item=>(String(item.file||item.name||'').match(/\.([a-z0-9]{1,5})$/i)?.[1]||(item.kind==='model'?'model':'')).toUpperCase();
  const thumb=item=>item.kind!=='image'?'':item.thumbnailUrl||item.thumbUrl||'/api/gallery/images/'+encodeURIComponent(item.assetId)+'/thumbnail';
  function stack(){
    const shown=items.slice(0,4);
    return `<div class="ad-stack" data-n="${shown.length}" aria-hidden="true">${shown.map((item,i)=>{const src=thumb(item);return `<figure style="--i:${i}">${src?`<img src="${esc(src)}" alt="" loading="lazy" decoding="async">`:''}<span>${esc(ext(item))}</span></figure>`;}).join('')}</div>`;
  }
  function render(){
    if(!dialog)return;
    const one=items.length===1,disabled=busy?' disabled':'';
    const title=result?tr('Some files were not deleted','일부 파일을 지우지 못했어요'):one?tr(`Delete ‘${label(items[0])}’?`,`‘${label(items[0])}’ 지울까요?`):tr(`Delete ${items.length} files?`,`${items.length}개를 지울까요?`);
    const what=one?`<p class="ad-path">${esc(items[0].path||items[0].relativePath||items[0].files?.[0]?.path||'')}</p>`
      :`<ul class="asset-operation-targets">${items.map(item=>`<li><strong>${esc(label(item))}</strong><small>${esc(item.path||item.relativePath||'')}</small></li>`).join('')}</ul>`;
    const records=`<button type="button" class="ad-switch${deleteMetadata?' is-on':''}" role="switch" aria-checked="${deleteMetadata}" data-delete-action="records"${disabled}><i aria-hidden="true"></i><span><b>${tr('Delete the library record too','기록도 함께 지우기')}</b><small>${deleteMetadata
      ?tr('Metadata, favourite and collection links go too. Records cannot be restored from the Recycle Bin.','메타데이터·즐겨찾기·컬렉션 연결까지 지워요. 기록은 휴지통에서 되살릴 수 없어요.')
      :tr('A ‘file missing’ record stays in the library; it can be removed later.','라이브러리에 ‘파일 없음’ 기록이 남아요. 나중에 따로 지울 수 있어요.')}</small></span></button>`;
    const warnings=(review?.warnings||[]).length&&!result?`<div class="ad-warn" role="alert">${review.warnings.map(w=>`<p>${esc(w)}</p>`).join('')}</div>`:'';
    const results=result?`<ul class="asset-operation-results">${(result.items||result.results||[]).map(entry=>`<li><strong>${esc(entry.name||items.find(item=>item.assetId===(entry.assetId||entry.id))?.file||entry.assetId||entry.id)}</strong><span>${esc(entry.error||entry.status||'')}</span></li>`).join('')}</ul><p class="asset-delete-note">${tr('Files that were not deleted stay where they were.','지우지 못한 파일은 그대로 있어요.')}</p>`:'';
    const recycleLabel=busy==='recycle'?tr('Sending…','보내는 중…'):warned?tr('Send anyway','그래도 휴지통으로'):tr('Move to Recycle Bin','휴지통으로 보내기');
    const permanentLabel=busy==='permanent'?tr('Deleting…','지우는 중…'):sure?tr('Press again to delete for good','한 번 더 누르면 영구 삭제'):tr('Delete permanently','영구 삭제');
    dialog.innerHTML=`<header><div><span class="asset-delete-step">${tr('Delete','삭제')}</span><h2 id="asset-delete-title">${esc(title)}</h2></div></header>
      <div class="asset-operation-body">${result?results:`${stack()}${what}${records}${warnings}`}${error?`<p class="asset-delete-error" role="alert">${esc(error)}</p>`:''}</div>
      <footer>${result?`<button type="button" class="button" data-delete-action="close">${tr('Close','닫기')}</button>`
        :`<button type="button" class="button ad-permanent${sure?' is-sure':''}" data-delete-action="permanent"${disabled}>${permanentLabel}</button><span class="ad-gap"></span><button type="button" class="button" data-delete-action="close"${disabled}>${tr('Cancel','취소')}</button><button type="button" class="button ad-recycle" data-delete-action="recycle"${disabled}>${recycleLabel}</button>`}</footer>`;
  }
  async function act(action){
    if(busy)return;
    if(action==='close'){close();return;}
    if(action==='records'){deleteMetadata=!deleteMetadata;remember(deleteMetadata);review=null;warned=false;error='';render();dialog?.querySelector('[data-delete-action="records"]')?.focus();return;}
    if(action==='permanent'&&!sure){sure=true;clearTimeout(sureTimer);sureTimer=setTimeout(()=>{sure=false;render();},4000);render();dialog?.querySelector('[data-delete-action="permanent"]')?.focus();return;}
    if(!['recycle','permanent'].includes(action))return;
    clearTimeout(sureTimer);const token=generation;busy=action;error='';render();
    try{
      if(!review){
        const data=await assetOperationRequest('deletions','review',{items:items.map(({kind,assetId})=>({kind,assetId})),deleteMetadata});
        if(token!==generation)return;review=data.review;
        if((review.warnings||[]).length&&!warned){warned=true;return;}
      }
      const data=await assetOperationRequest('deletions','apply',{reviewId:review.id,nonce:review.nonce,mode:action});
      if(token!==generation)return;
      const operation=data.operation,assets=assetOperationResults(data);
      for(const asset of assets)await onDeleted(asset);
      await onApplied(assets,operation);
      if(token!==generation)return;
      if(operation?.status==='completed'){
        dialog?.classList.add('is-leaving');const still=globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
        if(still&&!still.matches){await new Promise(r=>setTimeout(r,260));if(token!==generation)return;}
        toast(action==='permanent'?tr('Deleted for good.','영구 삭제했어요.'):deleteMetadata?tr('Sent to the Recycle Bin with its record.','기록과 함께 휴지통으로 보냈어요.'):tr('Sent to the Recycle Bin.','휴지통으로 보냈어요.'));close();return;
      }
      result=operation;error=operation?.error||'';
    }catch(e){if(token===generation){error=e.message;review=null;warned=false;}}
    finally{if(token===generation){busy='';sure=false;render();}}
  }
  function open(assets){
    close();opener=document.activeElement;items=normalizeOperationItems(assets);if(!items.length)return;
    deleteMetadata=remembered();busy='';error='';review=null;result=null;sure=false;warned=false;
    dialog=document.createElement('dialog');dialog.className='asset-delete-dialog ad-sheet';dialog.setAttribute('aria-labelledby','asset-delete-title');document.body.append(dialog);
    dialog.addEventListener('cancel',e=>{e.preventDefault();if(!busy)close();});
    dialog.addEventListener('click',e=>{const b=e.target.closest('[data-delete-action]');if(b){void act(b.dataset.deleteAction);return;}if(e.target===dialog&&!busy)close();});
    // A file without a thumbnail shows its kind on a plain tile instead.
    dialog.addEventListener('error',e=>{if(e.target.tagName==='IMG')e.target.remove();},true);
    render();dialog.showModal();dialog.querySelector('[data-delete-action="recycle"]')?.focus();
  }
  function close(){generation++;clearTimeout(sureTimer);if(dialog){dialog.close();dialog.remove();dialog=null;}opener?.isConnected&&opener.focus?.({preventScroll:true});opener=null;}
  return {open,close};
}
