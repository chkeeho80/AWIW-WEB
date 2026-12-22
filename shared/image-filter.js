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
export { wrappers, nativeIdentities, clean };

export function paintImageLutRamp(canvas,samples,strength=1){
  if(!canvas)return;
  const context=canvas.getContext?.('2d');if(!context)return;
  context.clearRect(0,0,canvas.width,canvas.height);
  if(!Array.isArray(samples)||samples.length<2||samples.some(row=>!Array.isArray(row)||row.length!==3||row.some(v=>!Number.isFinite(v)||v<0||v>255)))return;
  const image=context.createImageData(canvas.width,canvas.height),amount=Math.max(0,Math.min(1,strength));
  for(let x=0;x<canvas.width;x++){
    const t=x/Math.max(1,canvas.width-1),index=t*(samples.length-1),low=Math.floor(index),high=Math.min(samples.length-1,low+1),fraction=index-low;
    for(let y=0;y<canvas.height;y++)for(let channel=0;channel<4;channel++)image.data[(y*canvas.width+x)*4+channel]=channel===3?255:255*t*(1-amount)+(samples[low][channel]*(1-fraction)+samples[high][channel]*fraction)*amount;
  }
  context.putImageData(image,0,0);
}

export const imageLutName = item => (item?.name||item?.title||item?.id||'').replace(/\.cube$/i,'');

export function previewPixels(dimensions,state,editor){
  let captured;
  try{
      const scale=Math.min(1,160/Math.max(dimensions.width,dimensions.height)),size={width:Math.max(1,Math.round(dimensions.width*scale)),height:Math.max(1,Math.round(dimensions.height*scale))};
      captured=withStrengthFilterBypassed(state.filter,()=>editor.getCurrentImgData({name:'AWIW-filter-preview',extension:'png',size},true,true));
      const canvas=captured?.imageData?.imageCanvas,context=canvas?.getContext('2d');if(!context)throw new Error('The native image preview is unavailable.');
      const original=context.getImageData(0,0,canvas.width,canvas.height),props=state.finetunesProps||{},filterContext={getAttr:name=>props[name]};
    return {original,filterContext};
  }finally{captured?.hideLoadingSpinner?.()}
}
export function paintFilter(target,original,filterContext,row){
  const targetContext=target.getContext("2d");
  target.width=original.width;target.height=original.height;const pixels=targetContext.createImageData(original.width,original.height);pixels.data.set(original.data);if(row.filterFn)row.filterFn.call(filterContext,pixels);targetContext.putImageData(pixels,0,0);
}
