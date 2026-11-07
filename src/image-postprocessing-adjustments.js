import {getLocale} from './i18n.js';
import {normalizePhotoAdjustments,photoAdjustmentsFromState,photoAdjustmentStatePatch,photoAdjustmentAttribute} from './image-postprocessing-photo.js';

const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const text=(en,ko)=>getLocale()==='ko'?ko:en;
const legacyKeys=['brightness','contrast','hue','saturation','value','blurRadius','warmth'];

export const imageAdjustmentFields=Object.freeze([
  {key:'exposure',group:'light',label:['Exposure','노출']},
  {key:'brightness',group:'light',label:['Brightness','밝기']},
  {key:'contrast',group:'light',label:['Contrast','대비']},
  {key:'highlights',group:'light',label:['Highlights','하이라이트']},
  {key:'shadows',group:'light',label:['Shadows','그림자']},
  {key:'temperature',group:'color',label:['Temperature','색온도']},
  {key:'tint',group:'color',label:['Tint','틴트']},
  {key:'saturation',group:'color',label:['Saturation','채도']},
  {key:'vibrance',group:'color',label:['Vibrance','생동감']},
  {key:'sharpness',group:'texture',label:['Sharpness','선명도']},
  {key:'vignette',group:'texture',label:['Vignette','비네트']},
].map(field=>Object.freeze({...field,min:-100,max:100,step:1})));

const fields=new Map(imageAdjustmentFields.map(field=>[field.key,field]));
const valueFor=(state,key)=>photoAdjustmentsFromState(state)[key]||0;
const finiteValue=(field,value)=>{
  if(typeof value==='string'&&!value.trim())return null;
  const number=typeof value==='number'?value:Number(value);
  if(!Number.isFinite(number))return null;
  const clamped=Math.max(field.min,Math.min(field.max,number));
  return Math.round(clamped*1000)/1000;
};
const display=value=>Number.isFinite(value)?String(Math.round(value*1000)/1000):'0';
const label=field=>field.label[getLocale()==='ko'?1:0];
export function imageAdjustmentValues(state){return photoAdjustmentsFromState(state);}

export function createImagePostprocessingAdjustments({getEditor=()=>null,isReady=()=>Boolean(getEditor()),isBusy=()=>false,onChange=()=>{},onPending=()=>{},onError=()=>{}}={}){
  let host=null,events=null,state=null,sourceKey='',serial=0,queue=Promise.resolve(),disposed=false;
  const desired=new Map(),pendingItems=new Set(),pendingReads=new Set();
  const allowed=()=>!disposed&&host&&isReady()&&!isBusy();
  function sourceIdentity(value){
    const raw=typeof value==='string'?value:typeof value?.src==='string'?value.src:'';
    if(!raw)return '';
    try{return new URL(raw,host?.ownerDocument?.baseURI).href;}catch{return raw;}
  }
  function beginPending(token){const wasPending=pendingItems.size>0;pendingItems.add(token);if(!wasPending)onPending(true);}
  function endPending(token){if(pendingItems.delete(token)&&!pendingItems.size)onPending(false);}
  function invalidate(){
    serial++;desired.clear();queue=Promise.resolve();
    for(const settle of [...pendingReads])settle(null);
    const wasPending=pendingItems.size>0;pendingItems.clear();if(wasPending)onPending(false);
  }
  function markup(){
    const groupNames={light:text('Light','빛'),color:text('Color','색'),texture:text('Texture','질감')};
    return `<section class="ipp-adjustments" aria-label="${escape(text('Color adjustments','색보정'))}"><div class="ipp-adjustments-heading"><h3>${escape(text('Color','색보정'))}</h3><button type="button" class="button ipp-adjustments-reset" data-ipp-adjust-reset>${escape(text('Reset color','색보정 초기화'))}</button></div>${Object.entries(groupNames).map(([group,name])=>`<div class="ipp-adjustment-group"><h4>${escape(name)}</h4>${imageAdjustmentFields.filter(field=>field.group===group).map(field=>`<label class="ipp-adjustment-row" data-ipp-adjust-row="${field.key}"><span>${escape(label(field))}</span><input type="range" data-ipp-adjust="${field.key}" aria-label="${escape(label(field))}" min="${field.min}" max="${field.max}" step="${field.step}" value="0"><input type="number" data-ipp-adjust-number="${field.key}" aria-label="${escape(label(field)+' '+text('value','수치'))}" min="${field.min}" max="${field.max}" step="${field.step}" value="0" title="${escape(text('Double-click to reset','두 번 눌러 초기화'))}"></label>`).join('')}</div>`).join('')}</section>`;
  }
  function sync(next){
    if(next?.finetunesProps){
      const nextSource=sourceIdentity(next.imgSrc),replaced=Boolean(sourceKey&&nextSource&&sourceKey!==nextSource);
      if(nextSource)sourceKey=nextSource;state=next;if(replaced)invalidate();
    }
    if(!host)return;
    const enabled=Boolean(allowed());
    for(const field of imageAdjustmentFields){
      const value=desired.has(field.key)?desired.get(field.key):valueFor(state,field.key),ratio=(value-field.min)/(field.max-field.min)*100,zero=(0-field.min)/(field.max-field.min)*100;
      const row=host.querySelector('[data-ipp-adjust-row="'+field.key+'"]');
      if(row){row.dataset.changed=String(value!==0);row.style.setProperty('--ipp-adjust-position',ratio+'%');row.style.setProperty('--ipp-adjust-zero',zero+'%');row.style.setProperty('--ipp-adjust-start',Math.min(ratio,zero)+'%');row.style.setProperty('--ipp-adjust-width',Math.abs(ratio-zero)+'%');}
      for(const control of host.querySelectorAll('[data-ipp-adjust="'+field.key+'"],[data-ipp-adjust-number="'+field.key+'"]')){
        control.disabled=!enabled;
        if(control!==host.ownerDocument.activeElement||control.type==='range')control.value=display(value);
      }
    }
    const reset=host.querySelector('[data-ipp-adjust-reset]');if(reset)reset.disabled=!enabled||imageAdjustmentFields.every(field=>valueFor(state,field.key)===0&&!desired.get(field.key))&&legacyKeys.every(key=>!state?.finetunesProps?.[key]);
  }
  function observe(next){if(next&&typeof next==='object')sync(next);}
  function readNative(own=serial,establishSource=false){
    return new Promise(resolve=>{
      const editor=getEditor();if(!editor?.updateState){resolve(null);return;}
      let timer;const settle=value=>{clearTimeout(timer);pendingReads.delete(settle);resolve(value);};
      pendingReads.add(settle);timer=setTimeout(()=>settle(null),1000);
      editor.updateState(current=>{if(own!==serial||disposed){settle(null);return null;}if(establishSource)sourceKey='';observe(current);settle(current);return null;});
    });
  }
  function nextFrame(){return new Promise(resolve=>{
    const view=host?.ownerDocument?.defaultView;let frame;
    const done=()=>{clearTimeout(timer);if(frame)view?.cancelAnimationFrame?.(frame);resolve();};
    const timer=setTimeout(done,32);if(view?.requestAnimationFrame)frame=view.requestAnimationFrame(done);
  });}
  async function apply(field,value,own){
    if(!allowed()||own!==serial)return false;
    const editor=getEditor(),current=await readNative(own);if(!current||own!==serial)return false;
    if(valueFor(current,field.key)===value)return true;
    editor.updateState(latest=>photoAdjustmentStatePatch(latest,{...photoAdjustmentsFromState(latest),[field.key]:value}));
    for(let attempt=0;attempt<24&&own===serial&&!disposed;attempt++){
      await nextFrame();const actual=await readNative(own);if(actual&&Math.abs(valueFor(actual,field.key)-value)<.000001){onChange(actual);return true;}
    }
    return false;
  }
  function set(key,requested){
    const field=fields.get(key),value=field?finiteValue(field,requested):null;
    if(!field||value===null||!allowed())return Promise.resolve(false);
    desired.set(key,value);sync();const own=serial,token={};let executed=false;
    beginPending(token);
    const run=queue.then(()=>{if(own!==serial||desired.get(key)!==value)return false;executed=true;return apply(field,value,own);});
    queue=run.catch(()=>false);
    return run.then(result=>{if(!result&&executed&&own===serial&&!disposed)onError();return result;},error=>{if(own===serial&&!disposed)onError(error);return false;}).finally(()=>{if(own===serial&&desired.get(key)===value)desired.delete(key);endPending(token);sync();});
  }
  function reset(){
    if(!allowed())return false;
    invalidate();
    getEditor().updateState(current=>{
      if(imageAdjustmentFields.every(field=>valueFor(current,field.key)===0)&&legacyKeys.every(key=>!current.finetunesProps?.[key]))return null;
      const patch=photoAdjustmentStatePatch(current,{});for(const key of legacyKeys)patch.finetunesProps[key]=0;return patch;
    });return true;
  }
  async function restore(requested){
    if(disposed||!host||!getEditor()?.updateState)return false;
    invalidate();sourceKey='';const own=serial,token={},values=normalizePhotoAdjustments(requested);beginPending(token);
    try{
      const editor=getEditor(),current=await readNative(own,true);if(!current||own!==serial)return false;
      editor.updateState(latest=>photoAdjustmentStatePatch(latest,values,{record:false}));
      for(let attempt=0;attempt<24&&own===serial&&!disposed;attempt++){
        await nextFrame();const actual=await readNative(own);
        if(actual?.finetunesProps?.[photoAdjustmentAttribute]&&JSON.stringify(photoAdjustmentsFromState(actual))===JSON.stringify(values))return true;
      }
      if(own===serial&&!disposed)onError();return false;
    }catch(error){if(own===serial&&!disposed)onError(error);return false;}
    finally{endPending(token);sync();}
  }
  function mount(element){
    dispose();disposed=false;host=element;events=new AbortController();if(!host)return;
    host.innerHTML=markup();
    host.addEventListener('input',event=>{const key=event.target.dataset?.ippAdjust||event.target.dataset?.ippAdjustNumber;if(key)void set(key,event.target.value);},{signal:events.signal});
    host.addEventListener('change',event=>{const key=event.target.dataset?.ippAdjustNumber;if(key)void set(key,event.target.value);},{signal:events.signal});
    host.addEventListener('dblclick',event=>{const key=event.target.dataset?.ippAdjustNumber;if(key)void set(key,0);},{signal:events.signal});
    host.addEventListener('click',event=>{if(event.target.closest('[data-ipp-adjust-reset]'))reset();},{signal:events.signal});sync();
  }
  function dispose(){disposed=true;invalidate();events?.abort();events=null;host=null;state=null;sourceKey='';}
  return {markup,mount,observe,sync,set,reset,restore,dispose,pending:()=>pendingItems.size>0,values:()=>imageAdjustmentValues(state),exportValues:snapshot=>photoAdjustmentsFromState(snapshot||state)};
}
