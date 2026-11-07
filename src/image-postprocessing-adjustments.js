import {getLocale} from './i18n.js';

const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const text=(en,ko)=>getLocale()==='ko'?ko:en;
const copy=value=>({...value});

// These are the actual ranges/defaults in the pinned Filerobot 4.9.1 controls,
// not the additional photographic adjustments illustrated by the mockup.
export const imageAdjustmentFields=Object.freeze([
  {key:'brightness',group:'light',tool:'Brightness',filter:'Brighten',min:-1,max:1,step:.05,label:['Brightness','밝기']},
  {key:'contrast',group:'light',tool:'Contrast',filter:'Contrast',min:-100,max:100,step:1,label:['Contrast','대비']},
  {key:'value',group:'light',tool:'HueSaturationValue',filter:'HSV',min:-2,max:2,step:.1,label:['Value','명도']},
  {key:'warmth',group:'color',tool:'Warmth',filter:'Warmth',min:0,max:200,step:1,label:['Warmth','색온도']},
  {key:'hue',group:'color',tool:'HueSaturationValue',filter:'HSV',min:0,max:259,step:1,label:['Hue','색조']},
  {key:'saturation',group:'color',tool:'HueSaturationValue',filter:'HSV',min:-2,max:10,step:.5,label:['Saturation','채도']},
  {key:'blurRadius',nativeKey:'blur',group:'texture',tool:'Blur',filter:'Blur',min:0,max:100,step:1,label:['Blur','흐림']},
].map(field=>Object.freeze(field)));

const fields=new Map(imageAdjustmentFields.map(field=>[field.key,field]));
const valueFor=(state,key)=>Number.isFinite(state?.finetunesProps?.[key])?state.finetunesProps[key]:0;
const finiteValue=(field,value)=>{
  if(typeof value==='string'&&!value.trim())return null;
  const number=typeof value==='number'?value:Number(value);
  if(!Number.isFinite(number))return null;
  const clamped=Math.max(field.min,Math.min(field.max,number));
  return Math.round(clamped*1000)/1000;
};
const display=value=>Number.isFinite(value)?String(Math.round(value*1000)/1000):'0';
const label=field=>field.label[getLocale()==='ko'?1:0];
const filterName=filter=>typeof filter==='string'?filter:filter?.finetuneName||filter?.name||'';

export function imageAdjustmentValues(state){return Object.fromEntries(imageAdjustmentFields.map(field=>[field.key,valueFor(state,field.key)]));}

export function createImagePostprocessingAdjustments({getRoot=()=>null,getEditor=()=>null,isReady=()=>Boolean(getEditor()),isBusy=()=>false,onChange=()=>{},onPending=()=>{},onError=()=>{}}={}){
  let host=null,events=null,state=null,sourceKey='',serial=0,queue=Promise.resolve(),disposed=false;
  const desired=new Map(),pendingItems=new Set(),pendingReads=new Set();
  const allowed=()=>!disposed&&host&&isReady()&&!isBusy();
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
      const replaced=Boolean(sourceKey&&next.imgSrc&&sourceKey!==next.imgSrc);
      if(next.imgSrc)sourceKey=next.imgSrc;state=next;if(replaced)invalidate();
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
    const reset=host.querySelector('[data-ipp-adjust-reset]');if(reset)reset.disabled=!enabled||imageAdjustmentFields.every(field=>valueFor(state,field.key)===0&&!desired.get(field.key));
  }
  function observe(next){if(next&&typeof next==='object')sync(next);}
  function readNative(own=serial){
    return new Promise(resolve=>{
      const editor=getEditor();if(!editor?.updateState){resolve(null);return;}
      let timer;const settle=value=>{clearTimeout(timer);pendingReads.delete(settle);resolve(value);};
      pendingReads.add(settle);timer=setTimeout(()=>settle(null),1000);
      editor.updateState(current=>{if(own!==serial||disposed){settle(null);return null;}observe(current);settle(current);return null;});
    });
  }
  function nextFrame(){return new Promise(resolve=>{
    const view=host?.ownerDocument?.defaultView;let frame;
    const done=()=>{clearTimeout(timer);if(frame)view?.cancelAnimationFrame?.(frame);resolve();};
    const timer=setTimeout(done,32);if(view?.requestAnimationFrame)frame=view.requestAnimationFrame(done);
  });}
  async function waitForNative(field,own){
    const selector='.FIE_'+(field.nativeKey||field.key)+'-option-wrapper input:not([type="range"]):not([type="hidden"])';
    for(let attempt=0;attempt<24&&own===serial&&!disposed;attempt++){
      const input=getRoot()?.querySelector(selector);if(input)return input;
      await nextFrame();
    }
    return null;
  }
  async function apply(field,value,own){
    if(!allowed()||own!==serial)return false;
    const editor=getEditor(),current=await readNative(own);if(!current||own!==serial)return false;
    if(valueFor(current,field.key)===value)return true;
    if(value===0||current.finetunes?.some(filter=>filterName(filter)===field.filter)){
      editor.updateState(latest=>({finetunesProps:{...latest.finetunesProps,[field.key]:value},isDesignState:true}));
    }else{
      // First activation must pass through the native control: it owns the
      // filter function, initialization and history. Later edits can use the
      // public updateState callback with that same function-bearing state.
      editor.updateState({tabId:'Finetune',toolId:field.tool});
      const input=await waitForNative(field,own);if(!input||own!==serial)return false;
      const view=input.ownerDocument.defaultView,setter=Object.getOwnPropertyDescriptor(view.HTMLInputElement.prototype,'value')?.set;
      if(!setter)return false;
      setter.call(input,String(value));
      input.dispatchEvent(new view.Event('input',{bubbles:true}));
      input.dispatchEvent(new view.Event('change',{bubbles:true}));
    }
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
      if(imageAdjustmentFields.every(field=>valueFor(current,field.key)===0))return null;
      const finetunesProps=copy(current.finetunesProps);for(const field of imageAdjustmentFields)finetunesProps[field.key]=0;
      return {finetunesProps,isDesignState:true};
    });return true;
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
  return {markup,mount,observe,sync,set,reset,dispose,pending:()=>pendingItems.size>0,values:()=>imageAdjustmentValues(state)};
}
