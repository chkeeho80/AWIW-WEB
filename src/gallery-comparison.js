// Both images retain the same full canvas. Only the upper layer is clipped.
// Updating a divider must never redraw the dialog or reload either image.
export function createGalleryComparison({getRoot,onChange=()=>{},valueText=value=>`${value}%`,createResizeObserver=callback=>typeof ResizeObserver==='function'?new ResizeObserver(callback):null}={}){
 let stage=null,input=null,viewport=null,observer=null,pointer=null;
 const listeners=[];
 function listen(type,handler){input.addEventListener(type,handler);listeners.push([type,handler]);}
 function set(value){
  const numeric=Number(value),position=Math.max(0,Math.min(100,Number.isFinite(numeric)?numeric:50));
  stage.style.setProperty('--compare-position',`${position}%`);input.value=String(position);
  input.setAttribute('aria-valuetext',valueText(position));onChange(position);
 }
 function fit(){
  if(!stage||!viewport)return;
  // The stage is sized in the page's own pixels, so it reads the viewport's page size, not its zoomed box.
  const bounds={width:viewport.clientWidth,height:viewport.clientHeight},ratio=Number(stage.dataset.gCompareRatio)||1;
  if(!(bounds.width>0&&bounds.height>0))return;
  const width=Math.min(bounds.width,bounds.height*ratio);
  stage.style.width=`${width}px`;stage.style.height=`${width/ratio}px`;
 }
 function move(event){const bounds=stage.getBoundingClientRect();if(bounds.width>0)set(Math.round(100*(event.clientX-bounds.left)/bounds.width));}
 function finish(event){
  if(event.pointerId!==pointer)return;
  const id=pointer;pointer=null;
  if(input.hasPointerCapture?.(id))input.releasePointerCapture(id);
 }
 function dispose(){
  observer?.disconnect();observer=null;
  for(const [type,handler]of listeners)input?.removeEventListener(type,handler);listeners.length=0;
  if(pointer!==null&&input?.hasPointerCapture?.(pointer))input.releasePointerCapture(pointer);
  pointer=null;stage=null;input=null;viewport=null;
 }
 function sync(){
  const next=getRoot()?.querySelector('[data-g-compare-stage]');
  if(next===stage){fit();return;}
  dispose();if(!next)return;
  stage=next;input=stage.querySelector('[data-g-compare-position]');viewport=stage.parentElement;
  if(!input){dispose();return;}
  set(input.value);fit();observer=createResizeObserver(fit);observer?.observe(viewport);
  listen('input',()=>set(input.value));
  listen('pointerdown',event=>{
   if(pointer!==null||event.isPrimary===false||event.button!==0)return;
   event.preventDefault();pointer=event.pointerId;input.focus({preventScroll:true});input.setPointerCapture(pointer);move(event);
  });
  listen('pointermove',event=>{if(event.pointerId===pointer)move(event);});
  listen('pointerup',event=>{if(event.pointerId===pointer){move(event);finish(event);}});
  listen('pointercancel',finish);listen('lostpointercapture',finish);
 }
 return{sync,dispose};
}
