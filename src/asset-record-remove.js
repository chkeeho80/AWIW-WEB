import {getLocale} from './i18n.js';

// Record-only cleanup. Physical files always use the separate deletion flow.
export function createAssetRecordRemoval({request,recordPath=id=>'/api/gallery/images/'+encodeURIComponent(id)+'/record',escapeHtml,onApplied=()=>{},toast=()=>{}}={}){
 const esc=escapeHtml||((value)=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char])));
 const tr=(en,ko)=>getLocale()==='ko'?ko:en;
 let dialog=null,items=[],busy=false,results=[],generation=0,opener=null,chosen=new Set();
 // With several records the person chooses which go: all are chosen at first, one row or a whole folder toggles.
 const folderOf=item=>{const path=String(item.path||'');const cut=Math.max(path.lastIndexOf('\\'),path.lastIndexOf('/'));return cut>0?path.slice(0,cut):'';};
 const cssText=value=>String(value).replace(/["\\]/g,'\\$&');
 const tick='<i class="rr-tick" aria-hidden="true"><svg viewBox="0 0 16 16"><path d="m4 8.4 2.6 2.6L12 5.4"/></svg></i>';
 function listHtml(){
  if(items.length<2)return `<ul class="asset-operation-targets">${items.map(item=>`<li><strong>${esc(item.file||item.name||item.id)}</strong><small>${esc(item.path||'')}</small></li>`).join('')}</ul>`;
  const groups=new Map();for(const item of items){const key=folderOf(item);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(item);}
  const row=item=>`<button type="button" class="rr-row${chosen.has(item.id)?' is-on':''}" role="checkbox" aria-checked="${chosen.has(item.id)}" data-record-pick="${esc(item.id)}" ${busy?'disabled':''}>${tick}<span>${esc(item.file||item.name||item.id)}</span></button>`;
  return `<div class="rr-list" data-record-list>${[...groups].map(([folder,list])=>{const on=list.filter(item=>chosen.has(item.id)).length;
   return `<section class="rr-group"><button type="button" class="rr-folder${on===list.length?' is-on':on?' is-some':''}" role="checkbox" aria-checked="${on===list.length?'true':on?'mixed':'false'}" data-record-folder="${esc(folder)}" ${busy?'disabled':''}>${tick}<span>${esc(folder||tr('Other','기타'))}</span><em>${on} / ${list.length}</em></button>${list.map(row).join('')}</section>`;}).join('')}</div>`;
 }
 const button=(label,action,cls='')=>`<button type="button" class="button ${cls}" data-record-action="${action}" ${busy?'disabled':''}>${label}</button>`;
 function render(){
  if(!dialog)return;
  const scroll=dialog.querySelector('[data-record-list]')?.scrollTop||0;
  dialog.innerHTML=`<header><div><span class="asset-delete-step">${tr('MISSING FILE RECORDS','없는 파일의 기록')}</span><h2 id="asset-record-title">${tr('Remove these library records?','이 자산 기록을 삭제할까요?')}</h2></div>${button(tr('Cancel','취소'),'close')}</header>
   <div class="asset-operation-body"><p>${tr('Only the listed missing-file records and their saved library data are removed. No files are deleted. This record removal cannot be undone.','아래 없는 파일의 자산 기록과 연결된 저장 정보만 삭제합니다. 실제 파일은 삭제하지 않습니다. 삭제한 기록은 복원할 수 없습니다.')}</p>
   ${items.length<2?`<p class="asset-operation-count">${items.length} ${tr(items.length===1?'record':'records','개 기록')}</p>`:`<div class="rr-head"><p class="asset-operation-count">${tr(`${chosen.size} of ${items.length} chosen`,`${items.length}개 중 ${chosen.size}개 고름`)}</p><button type="button" class="rr-all" data-record-all ${busy?'disabled':''}>${chosen.size===items.length?tr('Unchoose all','전부 풀기'):tr('Choose all','전부 고르기')}</button></div>`}${listHtml()}
   <p class="asset-delete-note">${tr('If a file returns later, a folder scan will index it as a new entry.','나중에 파일이 다시 생기면 폴더 스캔 시 새 항목으로 등록됩니다.')}</p>
   ${results.length?`<div role="alert"><p>${tr('Some records could not be removed. They remain selected.','일부 기록을 삭제하지 못했습니다. 실패한 항목은 선택을 유지합니다.')}</p><ul class="asset-operation-results">${results.map(result=>`<li><strong>${esc(result.item.file||result.item.name||result.item.id)}</strong><span>${esc(result.error)}</span></li>`).join('')}</ul></div>`:''}</div>
   <footer>${button(tr('Cancel','취소'),'close')}<button type="button" class="button asset-delete-danger" data-record-action="confirm" ${busy||!chosen.size?'disabled':''}>${busy?tr('Removing records…','기록 삭제 중…'):items.length<2?tr('Remove records','기록 삭제'):tr(`Remove ${chosen.size} records`,`기록 ${chosen.size}개 삭제`)}</button></footer>`;
  const list=dialog.querySelector('[data-record-list]');if(list)list.scrollTop=scroll;
 }
 async function confirm(){
  if(busy||!dialog)return;
  const token=generation,removed=[];busy=true;results=[];render();
  try{
   for(const item of items.filter(item=>chosen.has(item.id))){
    if(token!==generation)return;
    try{
     const result=await request(recordPath(item.id),'DELETE',{});
     if(token!==generation)return;
     if(result?.removed!==true||result.id!==item.id)throw new Error(tr('The server did not confirm record removal.','서버가 기록 삭제를 확인하지 못했습니다.'));
     removed.push(item);
    }catch(error){if(token!==generation)return;results.push({item,error:error.message});}
   }
   // Do not offer successful entries for deletion again after a partial failure; the ones left unchosen stay on offer.
   const gone=new Set(removed.map(item=>item.id));items=items.filter(item=>!gone.has(item.id));chosen=new Set(results.map(result=>result.item.id));
   if(removed.length){try{await onApplied(removed);}catch(error){if(token===generation)toast(error.message,{kind:'error'});}}
   if(token!==generation)return;
   if(!results.length){toast(tr('Library records removed.','자산 기록을 삭제했습니다.'),{kind:'success'});close();}
  }finally{if(token===generation){busy=false;render();dialog?.querySelector('[data-record-action="close"]')?.focus();}}
 }
 function open(assets){
  if(busy)return;
  const selected=Array.isArray(assets)?assets:[assets];
  if(!selected.length||selected.some(item=>!item?.id||item.availability!=='missing'))return;
  close();items=[...new Map(selected.map(item=>[item.id,{id:item.id,file:item.file,name:item.name,path:item.path}])).values()];chosen=new Set(items.map(item=>item.id));
  opener=document.activeElement;results=[];busy=false;
  dialog=document.createElement('dialog');dialog.className='asset-delete-dialog';dialog.setAttribute('aria-labelledby','asset-record-title');document.body.append(dialog);
  dialog.addEventListener('cancel',event=>{event.preventDefault();if(!busy)close();});
  dialog.addEventListener('click',event=>{
   const action=event.target.closest('[data-record-action]')?.dataset.recordAction;if(action==='close'&&!busy)return close();if(action==='confirm')return void confirm();
   if(busy)return;
   const pick=event.target.closest('[data-record-pick]'),folder=event.target.closest('[data-record-folder]');
   if(pick){const id=pick.dataset.recordPick;if(chosen.has(id))chosen.delete(id);else chosen.add(id);}
   else if(folder){const list=items.filter(item=>folderOf(item)===folder.dataset.recordFolder),all=list.every(item=>chosen.has(item.id));for(const item of list)if(all)chosen.delete(item.id);else chosen.add(item.id);}
   else if(event.target.closest('[data-record-all]')){chosen=chosen.size===items.length?new Set():new Set(items.map(item=>item.id));}
   else return;
   const focus=event.target.closest('button');const key=focus?.dataset.recordPick?'[data-record-pick="'+cssText(focus.dataset.recordPick)+'"]':focus?.dataset.recordFolder!==undefined?'[data-record-folder="'+cssText(focus.dataset.recordFolder)+'"]':'[data-record-all]';
   render();dialog.querySelector(key)?.focus({preventScroll:true});
  });
  render();dialog.showModal();dialog.querySelector('[data-record-action="close"]')?.focus();
 }
 function close(){generation++;if(dialog){dialog.close();dialog.remove();dialog=null;}busy=false;opener?.isConnected&&opener.focus?.({preventScroll:true});opener=null;}
 return{open,close};
}
