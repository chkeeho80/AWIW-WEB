import {getLocale} from './i18n.js';
import {relatedPreviewUrl} from './related-assets.js';

const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const text=(en,ko)=>getLocale()==='ko'?ko:en;
export const referenceSearchQuery=reference=>String(reference?.name||'').split(/[\\/]/).pop().replace(/\.(?:safetensors|ckpt|pt|pth|bin|gguf)$/i,'').replace(/_+/g,' ').replace(/\s+/g,' ').trim().slice(0,1024);
export const hasLookupIdentity=reference=>!!(reference?.air||reference?.url||reference?.versionId||reference?.modelId||reference?.hash||reference?.hashes?.length);

// The dialog owns its DOM independently of Gallery's background list refreshes.
export function createGalleryModelSearch({request,getDetail,onLinked,openModel}={}){
 let dialog=null,session=0,read=0,state=null,origin=null;
 const button=(label,action,value='',extra='')=>`<button type="button" class="button" data-link-action="${action}" data-value="${esc(value)}" ${extra}>${esc(label)}</button>`;
 function close(){session++;read++;state=null;dialog?.close();dialog?.remove();dialog=null;origin?.isConnected&&origin.focus?.({preventScroll:true});origin=null;}
 function render(){
  if(!dialog||!state)return;
  const focused=dialog.querySelector('[data-link-query]'),hadFocus=typeof document!=='undefined'&&document.activeElement===focused,start=focused?.selectionStart,end=focused?.selectionEnd;
  const scroll=dialog.querySelector('.gallery-model-search-results')?.scrollTop||0;
  const chosen=state.items.find(v=>v.id===state.versionId);
  dialog.innerHTML=`<header class="gallery-dialog-header"><div><h2>${text('Find the referenced model','참조 모델 찾기')}</h2><p>${esc(state.reference.name)}</p></div>${button(text('Close','닫기'),'close')}</header>
   <p class="gallery-model-search-help">${text('Search Civitai, check the version and link your selection. A name match alone does not verify the original model file.','Civitai에서 모델과 버전을 확인한 뒤 연결하세요. 이름이 일치해도 원본 모델 파일이 같다는 뜻은 아닙니다.')}</p>
   <form data-link-search class="gallery-model-search-form"><label><span>${text('Model name, AIR or Civitai URL','모델명, AIR 또는 Civitai URL')}</span><input data-link-query aria-label="${text('Search Civitai','Civitai 검색')}" maxlength="1024" value="${esc(state.query)}" ${state.saving?'disabled':''}></label><button class="button primary" ${state.loading||state.saving?'disabled':''}>${text('Search','검색')}</button></form>
   ${state.error?`<p class="notice warning" role="alert">${esc(state.error)}</p>`:''}
   <div role="status" class="gallery-model-search-status">${state.loading?text('Searching Civitai…','Civitai 검색 중…'):state.searched?text(`${state.items.length} candidate versions`,`${state.items.length}개 버전 후보`):''}</div>
   <div class="gallery-model-search-results">${state.items.map(v=>{const preview=relatedPreviewUrl(v.images?.find(i=>i.type==='image')?.previewUrl);return `<button type="button" class="gallery-model-search-result" data-link-action="select" data-value="${v.id}" aria-pressed="${state.versionId===v.id}" ${state.saving?'disabled':''}>${preview?`<img src="${esc(preview)}" alt="" loading="lazy">`:'<span class="gallery-model-search-placeholder">—</span>'}<span><strong>${esc(v.modelName||v.name)}</strong><small>${esc(v.name)}</small><small>${esc([v.type,v.baseModel,v.creator].filter(Boolean).join(' · '))}</small></span></button>`;}).join('')}${state.searched&&!state.loading&&!state.items.length&&!state.error?`<p>${text('No results. Try a shorter model name or paste its Civitai URL. Deleted or private models may not be available.','검색 결과가 없습니다. 모델명을 줄이거나 Civitai 주소를 입력하세요. 삭제되거나 비공개인 모델은 찾지 못할 수 있습니다.')}</p>`:''}${state.cursor?button(text('Load more','더 보기'),'more','',state.loading||state.saving?'disabled':''):''}</div>
   <footer class="gallery-model-search-footer">${chosen?`<div><strong>${esc(chosen.modelName||chosen.name)} · ${esc(chosen.name)}</strong><label>${text('File (optional)','파일 (선택 사항)')}<select data-link-file ${state.saving?'disabled':''}><option value="">${text('Link this version · choose a file when downloading','이 버전 연결 · 다운로드할 때 파일 선택')}</option>${(chosen.files||[]).map(f=>`<option value="${f.id}" ${state.fileId===f.id?'selected':''}>${esc(f.name)}${f.format?' · '+esc(f.format):''}</option>`).join('')}</select></label></div>`:`<p>${text('Select the version you used. Your original image will remain unchanged.','사용했던 버전을 선택하세요. 원본 이미지는 변경하지 않습니다.')}</p>`}<div class="gallery-actions">${chosen&&openModel?button(text('View model details','모델 상세정보'),'details',String(chosen.id),state.saving?'disabled':''):''}${button(text('Cancel','취소'),'close')}${button(state.saving?text('Saving…','저장 중…'):text('Link selected version','선택 버전 연결'),'link','',!chosen||state.loading||state.saving?'disabled':'')}</div></footer>`;
  const results=dialog.querySelector('.gallery-model-search-results');if(results)results.scrollTop=scroll;
  if(hadFocus){const input=dialog.querySelector('[data-link-query]');input?.focus({preventScroll:true});if(typeof start==='number')try{input?.setSelectionRange(start,end);}catch{}}
 }
 async function search(more=false){
  if(!state||state.saving||more&&state.loading)return;
  const current=state,epoch=session,token=++read,query=(more?current.searchedQuery:current.query).trim();
  if(!query){current.error=text('Enter a model name or Civitai URL.','모델명이나 Civitai 주소를 입력하세요.');render();return;}
  current.loading=true;current.error='';if(!more){current.items=[];current.versionId=null;current.fileId=null;current.cursor=null;current.searchedQuery=query;}render();
  try{
   const result=await request('/api/civitai/search?'+new URLSearchParams({q:query,...(more&&current.cursor?{cursor:current.cursor}:{})}));
   if(epoch!==session||token!==read)return;
   const versions=result.versions||result.items?.flatMap(item=>item.versions||[])||[];
   current.items=[...new Map([...(more?current.items:[]),...versions].filter(v=>Number.isSafeInteger(v?.id)&&v.id>0).map(v=>[v.id,v])).values()];current.cursor=result.nextCursor||null;current.searched=true;
  }catch(error){if(epoch===session&&token===read&&error.name!=='AbortError'){current.error=error.message;current.searched=true;}}
  finally{if(epoch===session&&token===read){current.loading=false;render();}}
 }
 async function save(){
  if(!state||state.saving||state.loading||!state.items.some(v=>v.id===state.versionId))return;
  const current=state,epoch=session;
  if(getDetail()?.id!==current.imageId){close();return;}
  current.saving=true;current.error='';render();
  try{
   const detail=await request('/api/gallery/images/'+encodeURIComponent(current.imageId)+'/model-links','POST',{referenceKey:current.referenceKey,modelLinksRevision:current.revision,versionId:current.versionId,...(current.fileId?{fileId:current.fileId}:{})});
   if(epoch!==session)return;
   close();onLinked?.(detail);
  }catch(error){if(epoch===session&&error.name!=='AbortError')current.error=error.message;}
  finally{if(epoch===session){current.saving=false;render();}}
 }
 function open(referenceKey){
  const detail=getDetail(),relation=detail?.relations?.find(r=>r.referenceKey===referenceKey);
  if(!relation?.canLink||!detail.modelLinksRevision)return;
  close();origin=document.activeElement;
  state={imageId:detail.id,referenceKey,reference:relation.reference,revision:detail.modelLinksRevision,query:referenceSearchQuery(relation.reference),searchedQuery:'',items:[],versionId:null,fileId:null,cursor:null,loading:false,saving:false,searched:false,error:''};
  dialog=document.createElement('dialog');dialog.className='gallery-model-search-dialog';dialog.setAttribute('aria-label',text('Find the referenced model','참조 모델 찾기'));document.body.append(dialog);
  dialog.oncancel=event=>{event.preventDefault();close();};
  dialog.oninput=event=>{if(event.target.hasAttribute('data-link-query'))state.query=event.target.value;};
  dialog.onchange=event=>{if(event.target.hasAttribute('data-link-file')&&!state.saving)state.fileId=Number(event.target.value)||null;};
  dialog.onsubmit=event=>{event.preventDefault();if(event.target.hasAttribute('data-link-search'))search();};
  dialog.onclick=event=>{const target=event.target.closest('[data-link-action]');if(!target||target.disabled)return;const{linkAction:action,value}=target.dataset;if(action==='close'){close();return;}if(!state||state.saving)return;if(action==='select'){state.versionId=Number(value);state.fileId=null;render();}if(action==='more')search(true);if(action==='link')save();if(action==='details'){close();openModel?.('civitai:'+value,{fromDetail:true});}};
  render();dialog.showModal();search();
 }
 return{open,close};
}
