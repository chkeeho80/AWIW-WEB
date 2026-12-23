const STORAGE_KEY='awiw.reduce-motion';

// The shell owns the app preference. Mounted canvases also need live changes.
export function observeMotion(sync,signal){
  const observer=new MutationObserver(sync);
  observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-motion']});
  signal?.addEventListener('abort',()=>observer.disconnect(),{once:true});
}

function apply(reduced,doc){
  doc?.documentElement?.setAttribute?.('data-motion',reduced?'reduced':'full');
  doc?.body?.classList.toggle('reduce-motion',reduced);
}

// AWIW's checkbox is an explicit preference. System motion settings must not
// silently turn an unchecked checkbox back on through another code path.
export function initializeMotionPreference({doc=globalThis.document,storage}={}){
  let reduced=false;
  try{reduced=(storage===undefined?globalThis.localStorage:storage)?.getItem(STORAGE_KEY)==='true';}catch{}
  apply(reduced,doc);
  return reduced;
}

export function setMotionReduced(reduced,{doc=globalThis.document,storage}={}){
  const value=reduced===true;
  apply(value,doc);
  try{
    const target=storage===undefined?globalThis.localStorage:storage;
    if(!target?.setItem)return false;
    target.setItem(STORAGE_KEY,String(value));return true;
  }catch{return false;}
}

export function isMotionReduced(doc=globalThis.document){
  const setting=doc?.documentElement?.dataset?.motion;
  if(setting==='full'||setting==='reduced')return setting==='reduced';
  return !!doc?.body?.classList.contains('reduce-motion');
}
