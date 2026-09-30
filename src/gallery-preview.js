// Keep the already-cached thumbnail on screen until the full image is decoded.
// Jobs belong to the visible image revision, not to the lifetime of a DOM node:
// metadata hydration can replace that node while the original is still loading.
export function createGalleryPreviewLoader({getRoot,createImage=()=>typeof Image==='function'?new Image():null,maxReadyImages=2,maxReadyPixels=32_000_000}){
 const pending=new Map(),ready=new Map();let epoch=0;
 const images=node=>[...node?.querySelectorAll?.('[data-g-preview-original]')||[]];
 const key=image=>JSON.stringify([image.dataset.gPreviewAsset,image.dataset.gPreviewThumbnail,image.dataset.gPreviewOriginal,image.dataset.gPreviewRevision||'']);
 function cancel(job){job.cancelled=true;job.image.onload=null;job.image.onerror=null;job.image.removeAttribute?.('src');job.finish?.(false);}
 function retainImage(image){
  if(!image.dataset.gPreviewOriginal||image.dataset.gPreviewReady!==image.dataset.gPreviewOriginal)return;
  const pixels=Number(image.naturalWidth)*Number(image.naturalHeight),id=key(image);
  if(!Number.isFinite(pixels)||pixels<=0||pixels>maxReadyPixels||maxReadyImages<1)return;
  for(const [saved,entry]of ready)if(saved===id||entry.assetId===image.dataset.gPreviewAsset)ready.delete(saved);
  ready.set(id,{image,pixels,assetId:image.dataset.gPreviewAsset});
  let total=[...ready.values()].reduce((sum,entry)=>sum+entry.pixels,0);
  while(ready.size>maxReadyImages||total>maxReadyPixels){const oldest=ready.keys().next().value;total-=ready.get(oldest).pixels;ready.delete(oldest);}
 }
 function retain(){for(const image of images(getRoot()))retainImage(image);}
 function promote(current,decoded,original){
  const attributes=new Set(current.getAttributeNames());
  for(const name of decoded.getAttributeNames())if(name!=='src'&&!attributes.has(name))decoded.removeAttribute(name);
  for(const name of attributes)if(name!=='src')decoded.setAttribute(name,current.getAttribute(name));
  decoded.dataset.gPreviewReady=original;decoded.hidden=false;
  const error=current.parentElement?.querySelector('.gallery-image-error');if(error)error.hidden=true;
  current.replaceWith(decoded);retainImage(decoded);
 }
 function preserve(previous,next){
  const available=images(previous);
  for(const image of images(next)){
   const index=available.findIndex(candidate=>key(candidate)===key(image));
   if(index<0)continue;
   const previousImage=available[index];
   previousImage.toggleAttribute?.('data-asset-image',image.hasAttribute?.('data-asset-image')||false);
   previousImage.alt=image.alt;
   image.replaceWith(previousImage);available.splice(index,1);
  }
 }
 function sync(){
  const visible=images(getRoot()),wanted=new Set(visible.map(key)),used=new Set(visible);
  for(const image of visible)retainImage(image);
  // A retained node must not keep an entire discarded workspace alive.
  for(const entry of ready.values())if(!used.has(entry.image))entry.image.remove?.();
  for(const [id,job]of pending)if(!wanted.has(id)){cancel(job);pending.delete(id);}
  for(const image of visible){
   const original=image.dataset.gPreviewOriginal,id=key(image);
   if(!original||image.dataset.gPreviewReady===original||image.getAttribute('src')===original||pending.has(id))continue;
   const cached=ready.get(id);
   if(cached&&!used.has(cached.image)){
    used.add(cached.image);promote(image,cached.image,original);continue;
   }
   const probe=createImage();if(!probe)continue;
   const job={image:probe,assetId:image.dataset.gPreviewAsset,cancelled:false,finish:null},token=epoch;pending.set(id,job);probe.decoding='async';
   void(async()=>{
    let promoted=false;
    try{
     const loaded=await new Promise(resolve=>{job.finish=resolve;probe.onload=()=>resolve(true);probe.onerror=()=>resolve(false);probe.src=original;});
     if(!loaded||job.cancelled||token!==epoch)return;
     if(typeof probe.decode==='function')await probe.decode();
     if(job.cancelled||token!==epoch)return;
     const current=images(getRoot()).find(candidate=>key(candidate)===id&&candidate.dataset.gPreviewReady!==original);
     if(current){
      // /file is deliberately not browser-cached. Move the decoded element
      // itself; assigning its URL to the thumbnail would download it again.
      promote(current,probe,original);promoted=true;
     }
    }catch{/* A failed original must not remove a working cached thumbnail. */}
    finally{probe.onload=null;probe.onerror=null;if(pending.get(id)===job)pending.delete(id);if(promoted)sync();}
   })();
  }
 }
 function invalidate(assetId){
  for(const [id,entry]of ready)if(entry.assetId===assetId)ready.delete(id);
  for(const image of images(getRoot()))if(image.dataset.gPreviewAsset===assetId)image.removeAttribute('data-g-preview-ready');
  for(const [id,job]of pending)if(job.assetId===assetId){cancel(job);pending.delete(id);}
 }
 function dispose({retainReady=false}={}){
  if(retainReady)retain();epoch++;for(const job of pending.values())cancel(job);pending.clear();
  if(retainReady){for(const entry of ready.values())entry.image.remove?.();}else ready.clear();
 }
 return{sync,preserve,retain,invalidate,dispose};
}
