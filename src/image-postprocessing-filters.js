import {getLocale} from './i18n.js';
import {imagePostprocessingOutputDimensions} from './image-postprocessing-summary.js';

const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const text=(en,ko)=>getLocale()==='ko'?ko:en;
const wrappers=new WeakMap(),nativeIdentities=new WeakMap();
const clean=value=>typeof value==='string'?value.trim().slice(0,128):'';

export function normalizeFilterStrength(value){
  return typeof value==='number'&&Number.isFinite(value)?Math.round(Math.max(0,Math.min(1,value))*10000)/10000:1;
}
export function filterIdFromState(state){
  const value=state?.filter;
  const id=typeof value==='string'?clean(value):clean(value?.awiwFilterId)||clean(value?.filterName)||(typeof value==='function'?nativeIdentities.get(value):'')||clean(value?.name);
  return ['original','none','nofilter','identity','noop'].includes(id.toLowerCase().replace(/[\s_-]/g,''))?'':id;
}
export function filterStrengthFromState(state,fallback=1){
  return normalizeFilterStrength(typeof state?.filter==='function'&&Number.isFinite(state.filter.awiwFilterStrength)?state.filter.awiwFilterStrength:fallback);
}

// An immutable function per selected strength is also the native Undo value.
// The underlying preset is never edited, approximated or invoked during sync.
export function createStrengthFilter(base,strength=1,id=''){
  if(typeof base!=='function')return null;
  const previous=wrappers.get(base);
  if(previous)base=previous.base;
  strength=normalizeFilterStrength(strength);id=clean(id)||previous?.id||clean(base.filterName)||nativeIdentities.get(base)||clean(base.name);
  if(!id)throw new Error('A native filter identity is required.');
  nativeIdentities.set(base,id);
  const entry={base,strength,id,bypass:0};
  function blended(imageData){
    if(entry.bypass||strength===0)return;
    if(strength===1){base.call(this,imageData);return;}
    const original=new Uint8ClampedArray(imageData.data);
    base.call(this,imageData);
    for(let index=0;index<original.length;index++)imageData.data[index]=original[index]+(imageData.data[index]-original[index])*strength;
  }
  Object.defineProperties(blended,{filterName:{value:id},awiwFilterId:{value:id},awiwFilterStrength:{value:strength},awiwBaseFilter:{value:base}});
  wrappers.set(blended,entry);return blended;
}

// getCurrentImgData clones the native design layer synchronously. Bypassing
// only that clone's preset gives real crop + photo pixels for thumbnail input;
// no authored state/history or original preset function is changed.
export function withStrengthFilterBypassed(filter,callback){
  const entry=typeof filter==='function'?wrappers.get(filter):null;
  if(!entry)return callback();
  entry.bypass++;
  try{return callback();}finally{entry.bypass--;}
}
export function prepareFilterDesignState(state){
  if(!state||typeof state!=='object')return state;
  const result={...state};
  if(typeof result.filter==='function')result.filter=filterIdFromState(state)||null;
  delete result.filterStrength;return result;
}

function normalizeCatalog(input){
  const rows=[{id:'',label:text('None','없음'),filterFn:null}],seen=new Set(['']);
  for(const row of Array.isArray(input)?input:[]){
    if(typeof row?.filterFn!=='function')continue;
    const id=clean(row.id)||clean(row.filterFn.filterName)||clean(row.filterFn.name);
    if(!id||seen.has(id))continue;
    seen.add(id);nativeIdentities.set(row.filterFn,id);rows.push({id,label:clean(row.label)||id,filterFn:row.filterFn});
  }
  return rows;
}

export function createImagePostprocessingFilters({getEditor=()=>null,getCatalog=()=>getEditor()?.constructor?.AWIW_FILTERS,getSource=()=>null,isReady=()=>Boolean(getEditor()),isBusy=()=>false,isVisible=()=>true,onChange=()=>{},onPending=()=>{},onError=()=>{}}={}){
  let host=null,events=null,state=null,sourceKey='',serial=0,disposed=false,queue=Promise.resolve(),desired=null,catalog=[],catalogKey='',thumbnailTimer=null,thumbnailRevision=0,thumbnailKey='',thumbnailRunning=false;
  const pendingItems=new Set(),pendingReads=new Set();
  const allowed=()=>Boolean(!disposed&&host&&isReady()&&!isBusy());
  function sourceIdentity(value){const raw=typeof value==='string'?value:typeof value?.src==='string'?value.src:'';if(!raw)return '';try{return new URL(raw,host?.ownerDocument?.baseURI).href;}catch{return raw;}}
  function beginPending(token){const before=pendingItems.size>0;pendingItems.add(token);if(!before)onPending(true);}
  function endPending(token){if(pendingItems.delete(token)&&!pendingItems.size)onPending(false);}
  function invalidate(){
    serial++;desired=null;queue=Promise.resolve();thumbnailRevision++;thumbnailKey='';clearTimeout(thumbnailTimer);thumbnailTimer=null;
    for(const settle of [...pendingReads])settle(null);
    const before=pendingItems.size>0;pendingItems.clear();if(before)onPending(false);
  }
  function markup(){
    return `<section class="ipp-filters" aria-label="${escape(text('Filters','필터'))}"><div class="ipp-filters-heading"><h3>${escape(text('Filters','필터'))}</h3><button type="button" class="button ipp-filters-reset" data-ipp-filter-reset>${escape(text('Remove filter','필터 해제'))}</button></div><p class="ipp-filters-note">${escape(text('Preview with the current crop and color adjustments.','현재 크롭과 색보정이 반영된 미리보기.'))}</p><div class="ipp-filter-grid" data-ipp-filter-grid></div><div class="ipp-filter-strength" data-ipp-filter-strength-panel hidden><div><strong data-ipp-filter-name></strong><small>${escape(text('Applied after color adjustments','색보정 다음에 적용'))}</small></div><label><span>${escape(text('Strength','강도'))}</span><input type="range" min="0" max="100" step="1" value="100" data-ipp-filter-strength aria-label="${escape(text('Filter strength','필터 강도'))}"><input type="number" min="0" max="100" step="1" value="100" data-ipp-filter-strength-number aria-label="${escape(text('Filter strength percent','필터 강도 백분율'))}"><span>%</span></label></div><p class="ipp-filter-preview-status" data-ipp-filter-preview-status role="status"></p></section>`;
  }
  function updateCatalog(){
    const next=normalizeCatalog(getCatalog()),key=next.map(row=>row.id+'\0'+row.label).join('\n');catalog=next;
    if(host&&!isReady()){
      const grid=host.querySelector('[data-ipp-filter-grid]');if(grid?.children.length)grid.replaceChildren();
      const status=host.querySelector('[data-ipp-filter-preview-status]');if(status?.textContent)status.textContent='';
      catalogKey='';thumbnailKey='';return;
    }
    if(!host||key===catalogKey)return;
    catalogKey=key;thumbnailKey='';
    const grid=host.querySelector('[data-ipp-filter-grid]');
    if(grid)grid.innerHTML=catalog.map(row=>`<button type="button" class="ipp-filter-card" data-ipp-filter="${escape(row.id)}" aria-pressed="false"><span class="ipp-filter-preview"><canvas width="1" height="1" data-ipp-filter-canvas aria-hidden="true" hidden></canvas><span data-ipp-filter-placeholder>${escape(text('Loading preview…','미리보기 준비 중…'))}</span></span><span class="ipp-filter-label">${escape(row.label)}</span></button>`).join('');
  }
  function sync(next){
    if(next&&typeof next==='object'){
      const nextSource=sourceIdentity(next.imgSrc),replaced=Boolean(sourceKey&&nextSource&&sourceKey!==nextSource);
      if(nextSource)sourceKey=nextSource;state=next;if(replaced)invalidate();
    }
    if(!host)return;
    updateCatalog();const enabled=allowed(),id=desired?.id??filterIdFromState(state),strength=desired?.strength??filterStrengthFromState(state),row=catalog.find(item=>item.id===id);
    for(const card of host.querySelectorAll('[data-ipp-filter]')){const selected=card.dataset.ippFilter===id;card.disabled=!enabled;card.dataset.selected=String(selected);card.setAttribute('aria-pressed',String(selected));}
    const panel=host.querySelector('[data-ipp-filter-strength-panel]');if(panel){panel.hidden=!id;panel.style.setProperty('--ipp-filter-strength',strength*100+'%');}
    const name=host.querySelector('[data-ipp-filter-name]');if(name)name.textContent=row?.label||id;
    for(const input of host.querySelectorAll('[data-ipp-filter-strength],[data-ipp-filter-strength-number]')){input.disabled=!enabled||!id;if(input!==host.ownerDocument.activeElement||input.type==='range')input.value=String(Math.round(strength*100));}
    const reset=host.querySelector('[data-ipp-filter-reset]');if(reset)reset.disabled=!enabled||!id;
    scheduleThumbnails();
  }
  function observe(next){sync(next);}
  function readNative(own=serial,establishSource=false){
    return new Promise(resolve=>{
      const editor=getEditor();if(!editor?.updateState){resolve(null);return;}
      let timer;const settle=value=>{clearTimeout(timer);pendingReads.delete(settle);resolve(value);};pendingReads.add(settle);timer=setTimeout(()=>settle(null),1000);
      editor.updateState(current=>{if(own!==serial||disposed){settle(null);return null;}if(establishSource)sourceKey='';observe(current);settle(current);return null;});
    });
  }
  function nextFrame(){return new Promise(resolve=>{const view=host?.ownerDocument?.defaultView;let frame;const done=()=>{clearTimeout(timer);if(frame)view?.cancelAnimationFrame?.(frame);resolve();};const timer=setTimeout(done,32);if(view?.requestAnimationFrame)frame=view.requestAnimationFrame(done);});}
  function preset(id,current){
    const found=catalog.find(row=>row.id===id);if(found)return found;
    if(id&&filterIdFromState(current)===id&&typeof current.filter==='function')return {id,label:id,filterFn:current.filter.awiwBaseFilter||current.filter};
    return null;
  }
  function patch(current,selection,record){const row=preset(selection.id,current);if(!row)return null;return {filter:row.filterFn?createStrengthFilter(row.filterFn,selection.strength,row.id):null,isDesignState:record};}
  function matches(current,selection){return filterIdFromState(current)===selection.id&&(!selection.id||Math.abs(filterStrengthFromState(current)-selection.strength)<.00001);}
  async function apply(selection,own,{record=true,restoring=false}={}){
    if((!restoring&&!allowed())||own!==serial)return false;
    const current=await readNative(own,restoring);if(!current||own!==serial)return false;
    if(matches(current,selection)&&(!selection.id||wrappers.has(current.filter)))return true;
    const update=patch(current,selection,record);if(!update)return false;
    getEditor().updateState(latest=>patch(latest,selection,record));
    for(let attempt=0;attempt<24&&own===serial&&!disposed;attempt++){await nextFrame();const actual=await readNative(own);if(actual&&matches(actual,selection)&&(!selection.id||wrappers.has(actual.filter))){if(!restoring)onChange(actual);return true;}}
    return false;
  }
  function request(selection){
    if(!allowed()||!preset(selection.id,state))return Promise.resolve(false);
    desired=selection;sync();const own=serial,token={};let executed=false;beginPending(token);
    const run=queue.then(()=>{if(own!==serial||desired!==selection)return false;executed=true;return apply(selection,own);});queue=run.catch(()=>false);
    return run.then(result=>{if(!result&&executed&&own===serial&&!disposed)onError();return result;},error=>{if(own===serial&&!disposed)onError(error);return false;}).finally(()=>{if(own===serial&&desired===selection)desired=null;endPending(token);sync();});
  }
  function set(id){id=clean(id);const previous=desired||{id:filterIdFromState(state),strength:filterStrengthFromState(state)};return request({id,strength:id&&previous.id?previous.strength:1});}
  function setStrength(value){if(typeof value==='string'&&!value.trim())return Promise.resolve(false);const number=Number(value),id=desired?.id??filterIdFromState(state);return Number.isFinite(number)&&id?request({id,strength:normalizeFilterStrength(number)}):Promise.resolve(false);}
  async function restore(strength=1){
    if(disposed||!host||!getEditor()?.updateState)return false;
    invalidate();sourceKey='';const own=serial,token={};beginPending(token);
    try{const current=await readNative(own,true);if(!current||own!==serial)return false;updateCatalog();const selection={id:filterIdFromState(current),strength:normalizeFilterStrength(strength)};const result=await apply(selection,own,{record:false,restoring:true});if(!result&&own===serial&&!disposed)onError();return result;}
    catch(error){if(own===serial&&!disposed)onError(error);return false;}
    finally{endPending(token);sync();}
  }
  function thumbnailSignature(){return JSON.stringify({source:sourceIdentity(state?.imgSrc),adjustments:state?.adjustments,resize:state?.resize,props:state?.finetunesProps,finetunes:state?.finetunes?.map(value=>typeof value==='string'?value:value?.finetuneName||value?.name||''),catalog:catalogKey});}
  function scheduleThumbnails(){
    if(!allowed()||!isVisible()||pendingItems.size||thumbnailRunning||thumbnailTimer||!state)return;
    if(thumbnailSignature()===thumbnailKey)return;
    thumbnailTimer=setTimeout(()=>{thumbnailTimer=null;void refreshThumbnails();},120);
  }
  async function refreshThumbnails(){
    if(!allowed()||!isVisible()||pendingItems.size||thumbnailRunning||!state)return false;
    if(filterIdFromState(state)&&!wrappers.has(state.filter))return false;
    clearTimeout(thumbnailTimer);thumbnailTimer=null;const own=serial,revision=++thumbnailRevision,key=thumbnailSignature();thumbnailRunning=true;
    let captured;const status=host.querySelector('[data-ipp-filter-preview-status]');if(status)status.textContent='';
    try{
      const candidate=getSource(),source=Number.isFinite(candidate?.width)&&Number.isFinite(candidate?.height)?candidate:state.originalImage,dimensions=imagePostprocessingOutputDimensions({source,designState:state});
      if(!dimensions)throw new Error('The current image dimensions are unavailable.');
      const scale=Math.min(1,160/Math.max(dimensions.width,dimensions.height)),size={width:Math.max(1,Math.round(dimensions.width*scale)),height:Math.max(1,Math.round(dimensions.height*scale))};
      captured=withStrengthFilterBypassed(state.filter,()=>getEditor().getCurrentImgData({name:'AWIW-filter-preview',extension:'png',size},true,true));
      const canvas=captured?.imageData?.imageCanvas,context=canvas?.getContext('2d');if(!context)throw new Error('The native image preview is unavailable.');
      const original=context.getImageData(0,0,canvas.width,canvas.height),props=state.finetunesProps||{},filterContext={getAttr:name=>props[name]};
      for(let index=0;index<catalog.length;index++){
        if(disposed||own!==serial||revision!==thumbnailRevision||key!==thumbnailSignature())return false;
        const row=catalog[index],card=[...host.querySelectorAll('[data-ipp-filter]')].find(item=>item.dataset.ippFilter===row.id),target=card?.querySelector('[data-ipp-filter-canvas]'),targetContext=target?.getContext('2d');
        if(target&&targetContext){target.width=original.width;target.height=original.height;const pixels=targetContext.createImageData(original.width,original.height);pixels.data.set(original.data);if(row.filterFn)row.filterFn.call(filterContext,pixels);targetContext.putImageData(pixels,0,0);target.hidden=false;const placeholder=card.querySelector('[data-ipp-filter-placeholder]');if(placeholder)placeholder.hidden=true;}
        if(index%6===5)await nextFrame();
      }
      thumbnailKey=key;return true;
    }catch{if(!disposed&&own===serial&&status)status.textContent=text('Preview unavailable. You can still apply filters.','미리보기를 읽을 수 없습니다. 필터 적용은 가능합니다.');return false;}
    finally{captured?.hideLoadingSpinner?.();thumbnailRunning=false;if(!disposed&&key!==thumbnailSignature())scheduleThumbnails();}
  }
  function mount(element){
    dispose();disposed=false;host=element;events=new AbortController();if(!host)return;host.innerHTML=markup();catalogKey='';
    host.addEventListener('click',event=>{const card=event.target.closest('[data-ipp-filter]');if(card)void set(card.dataset.ippFilter);else if(event.target.closest('[data-ipp-filter-reset]'))void set('');},{signal:events.signal});
    const strengthInput=event=>{if(!event.target.matches('[data-ipp-filter-strength],[data-ipp-filter-strength-number]')||!event.target.value.trim())return;void setStrength(Number(event.target.value)/100);};
    host.addEventListener('input',strengthInput,{signal:events.signal});host.addEventListener('change',strengthInput,{signal:events.signal});sync();
  }
  function dispose(){disposed=true;invalidate();events?.abort();events=null;host=null;state=null;sourceKey='';catalog=[];catalogKey='';}
  return {markup,mount,observe,sync,set,select:set,setStrength,reset:()=>set(''),restore,dispose,pending:()=>pendingItems.size>0,exportStrength:snapshot=>filterStrengthFromState(snapshot||state,!snapshot||filterIdFromState(snapshot)===filterIdFromState(state)?filterStrengthFromState(state):1),getState:()=>({id:desired?.id??filterIdFromState(state),strength:desired?.strength??filterStrengthFromState(state),label:catalog.find(row=>row.id===(desired?.id??filterIdFromState(state)))?.label||filterIdFromState(state)}),refreshThumbnails};
}
