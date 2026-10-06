// Local classification is separate from generation metadata and original files.
export function parseGalleryTags(value) {
 const tags=[],seen=new Set();
 for(const line of String(value??'').split(/\r?\n|\r/)){
  if(/[\p{Cc}\p{Cs}\u2028\u2029]/u.test(line))throw new Error('tagLength');
  const tag=line.normalize('NFKC').trim();if(!tag)continue;
  if([...tag].length>80)throw new Error('tagLength');
  const key=tag.toLowerCase();if(seen.has(key))continue;
  seen.add(key);tags.push(tag);
 }
 if(tags.length>50)throw new Error('tagLimit');
 return tags;
}

export function createGalleryTags({request,getDetail,escapeHtml:esc,translate:tr,onChange,onSaved,isBlocked=()=>false}){
 const drafts=new Map(),pending=new Map();let epoch=0;
 const text=(key,values)=>esc(tr(key,values));
 const available=detail=>detail&&detail.mediaType!=='audio';
 const labels=values=>Array.isArray(values)?values.filter(value=>typeof value==='string'&&value.trim()).slice(0,50):[];
 const chips=values=>labels(values).map(tag=>`<button type="button" class="gallery-tag" data-g-action="filter-tag" data-value="${esc(tag)}" title="${text('findTag',{tag})}">${esc(tag)}</button>`).join('');
 function render(detail){
  if(!available(detail))return'';
  const local=labels(detail.annotation?.tags),embedded=labels((detail.originalMetadata||detail.metadata)?.tags),draft=drafts.get(detail.id),busy=pending.has(detail.id)||isBlocked(detail.id);
  return `<section class="gallery-tags" data-g-tags-section aria-label="${text('userTags')}"><div class="gallery-section-title"><h3>${text('userTags')}</h3>${draft?'':`<button type="button" class="button" data-g-action="edit-tags" ${busy?'disabled':''}>${text(local.length?'editTags':'addTags')}</button>`}</div>${draft?`<form data-g-tags-form data-g-tags-id="${esc(detail.id)}" aria-busy="${busy}"><label class="field" for="gallery-tags-input">${text('tagsLabel')}<textarea id="gallery-tags-input" name="tags" rows="2" maxlength="8192" aria-describedby="gallery-tags-help" ${busy?'disabled':''}>${esc(draft.value)}</textarea></label><p id="gallery-tags-help" class="gallery-section-note">${text('tagsHelp')}</p>${draft.error?`<p class="gallery-notice" role="alert">${esc(draft.error)}</p>`:''}<div class="gallery-actions"><button class="button" type="submit" ${busy?'disabled':''}>${text(busy?'savingTags':'saveTags')}</button><button type="button" class="button" data-g-action="cancel-tags" ${busy?'disabled':''}>${text('cancel')}</button></div></form>`:local.length?`<div class="gallery-tags-list">${chips(local)}</div>`:`<p class="gallery-section-note">${text('noUserTags')}</p>`}${embedded.length?`<div class="gallery-embedded-tags"><h4>${text('embeddedTags')}</h4><div class="gallery-tags-list">${chips(embedded)}</div></div>`:''}</section>`;
 }
 function action(name){
  if(!['edit-tags','cancel-tags'].includes(name))return false;
  const detail=getDetail();if(!available(detail)||pending.has(detail.id)||isBlocked(detail.id))return true;
  if(name==='cancel-tags')drafts.delete(detail.id);
  else{drafts.set(detail.id,{value:labels(detail.annotation?.tags).join('\n'),error:''});while(drafts.size>4)drafts.delete(drafts.keys().next().value);}
  onChange();return true;
 }
 function input(field){
  const form=field.closest?.('[data-g-tags-form]'),draft=form&&drafts.get(form.dataset.gTagsId);
  if(!draft||field.name!=='tags')return;
  draft.value=field.value;draft.error='';
 }
 async function submit(form){
  const id=form.dataset.gTagsId,detail=getDetail(),draft=drafts.get(id);
  if(!id||!draft||detail?.id!==id||pending.has(id)||isBlocked(id))return;
  draft.value=form.querySelector('[name="tags"]').value;
  let tags;try{tags=parseGalleryTags(draft.value);}catch(error){draft.error=tr(error.message==='tagLimit'?'tagLimit':'tagLength');onChange();return;}
  const token=epoch;pending.set(id,token);draft.error='';onChange();
  try{
   const result=await request('/api/gallery/images/'+encodeURIComponent(id)+'/annotation','POST',{tags});
   if(token!==epoch)return;
   drafts.delete(id);onSaved(result,id);
  }catch(error){if(token===epoch&&error.name!=='AbortError')draft.error=error.message;}
  finally{if(pending.get(id)===token)pending.delete(id);if(token===epoch&&getDetail()?.id===id)onChange();}
 }
 function dispose(){epoch++;pending.clear();}
 return{render,action,input,submit,dispose,isPending:id=>pending.has(id),reset:id=>drafts.delete(id)};
}
