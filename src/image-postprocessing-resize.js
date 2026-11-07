// Output sizing is authored through the native public state API. Crop ROI,
// photographic filters, annotations and the view zoom remain native-owned.
import {getLocale} from './i18n.js';
import {renderIcon} from './icons.js';
import {imagePostprocessingOutputDimensions} from './image-postprocessing-summary.js';

const finite=Number.isFinite,positive=value=>finite(value)&&value>0;
const maxPixels=40_000_000;
const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const dimensions=value=>value&&positive(value.width)&&positive(value.height)?{width:value.width,height:value.height}:null;
const same=(left,right)=>Boolean(left&&right&&left.width===right.width&&left.height===right.height);
const sized=(width,height)=>({width:Math.max(1,Math.round(width)),height:Math.max(1,Math.round(height))});
const scaled=(value,factor)=>sized(value.width*factor,value.height*factor);
const valid=value=>Boolean(value&&Number.isSafeInteger(value.width)&&Number.isSafeInteger(value.height)&&value.width>0&&value.height>0&&value.width*value.height<=maxPixels);
const gcd=(left,right)=>right?gcd(right,left%right):left;
const presetLabels={original:['Original size','원본 크기'],half:['50%','50%'],long1080:['Long edge 1080','긴 변 1080'],long2048:['Long edge 2048','긴 변 2048'],double:['200%','200%'],custom:['Custom','직접 입력']};
export const imagePostprocessingResizePresets=Object.freeze(Object.keys(presetLabels));

export function imagePostprocessingResizeView(state,source){
  const original=dimensions(source)||dimensions(state?.originalImage);
  const natural=original?imagePostprocessingOutputDimensions({source:original,designState:{...state,resize:{}}}):null;
  const output=natural?imagePostprocessingOutputDimensions({source:original,designState:state}):null;
  const presetSizes=natural?{original:natural,half:scaled(natural,.5),long1080:scaled(natural,1080/Math.max(natural.width,natural.height)),long2048:scaled(natural,2048/Math.max(natural.width,natural.height)),double:scaled(natural,2)}:{};
  const selectedPreset=Object.keys(presetSizes).find(key=>same(output,presetSizes[key]))||'custom';
  const linked=state?.resize?.ratioUnlocked!==true;
  // Integer pixel rounding can turn 4:5 into 819:1024. Keep the natural ratio
  // label when it still explains both output dimensions within one pixel.
  const ratioSize=linked&&natural&&output&&Math.abs(output.width-output.height*natural.width/natural.height)<=1&&Math.abs(output.height-output.width*natural.height/natural.width)<=1?natural:output;
  const ratio=ratioSize?gcd(ratioSize.width,ratioSize.height):1;
  const percent=natural&&output?Math.round(Math.max(output.width/natural.width,output.height/natural.height)*100):100;
  const extent=natural&&output?Math.max(natural.width,natural.height,output.width,output.height):1;
  const rectangle=value=>value?{width:value.width/extent*100,height:value.height/extent*100}:null;
  return {natural,output,linked,selectedPreset,presetSizes,percent,enlarged:Boolean(natural&&output&&(output.width>natural.width||output.height>natural.height)),changed:Boolean(natural&&output&&!same(natural,output)),ratio:ratioSize?`${ratioSize.width/ratio}:${ratioSize.height/ratio}`:'',valid:valid(output),maxPixels,diagram:{natural:rectangle(natural),output:rectangle(output)}};
}

// Filerobot's design layer clips in preview coordinates before its native
// rotation/resize transform. Map the actual clip corners, not the uncropped
// image node or stage boundary, through the measured absolute transform.
export function imagePostprocessingResizeFrame(state){
  if(!state||state.isLoadingGlobally||state.toolId==='Crop')return null;
  const layer=state.designLayer;
  try{
    const attr=name=>layer?.getAttr?.(name)??layer?.attrs?.[name];
    const x=attr('clipX'),y=attr('clipY'),width=attr('clipWidth'),height=attr('clipHeight');
    const transform=layer?.getAbsoluteTransform?.();
    if(![x,y,width,height].every(finite)||!positive(width)||!positive(height)||typeof transform?.point!=='function')return null;
    const corners=[[x,y],[x+width,y],[x,y+height],[x+width,y+height]].map(([x,y])=>transform.point({x,y}));
    if(!corners.every(point=>finite(point?.x)&&finite(point?.y)))return null;
    const left=Math.min(...corners.map(point=>point.x)),top=Math.min(...corners.map(point=>point.y));
    const right=Math.max(...corners.map(point=>point.x)),bottom=Math.max(...corners.map(point=>point.y));
    return positive(right-left)&&positive(bottom-top)?{x:left,y:top,width:right-left,height:bottom-top}:null;
  }catch{return null;}
}

export function createImagePostprocessingResize({getEditor=()=>null,isReady=()=>Boolean(getEditor()),isBusy=()=>false,tr,onChange=()=>{},onPending=()=>{},onError=()=>{}}={}){
  let host=null,diagram=null,events=null,state=null,source=null,revision=0,queue=Promise.resolve(),disposed=true,error='',custom=false;
  let canvasHost=null,outputFrame=null,frameLayer=null,frameStage=null,frameRequest=null;
  const tasks=new Set(),latest=new Map(),reads=new Set();
  const text=(key,en,ko,values)=>{
    const translated=tr?.(key,values);
    return typeof translated==='string'&&translated&&translated!==key&&!translated.startsWith('imagePostprocessing.')?translated:getLocale()==='ko'?ko:en;
  };
  const sizeText=value=>value?`${value.width} × ${value.height}`:'—';
  const allowed=()=>Boolean(!disposed&&host&&source&&isReady()&&!isBusy()&&getEditor()?.updateState);
  const normalizeUrl=value=>{try{return new URL(value,host?.ownerDocument?.baseURI||'http://localhost').href;}catch{return value||'';}};
  const sourceId=value=>value?.id||value?.url||'';
  const currentSource=native=>!source?.url||normalizeUrl(native?.imgSrc||native?.originalImage?.src)===normalizeUrl(source.url);
  function pending(value){const before=tasks.size>0;if(value)tasks.add(value);else tasks.clear();if(before!==(tasks.size>0))onPending(tasks.size>0);}
  function end(token){const before=tasks.size>0;tasks.delete(token);if(before&&!tasks.size)onPending(false);}
  function invalidate(){revision++;latest.clear();queue=Promise.resolve();for(const settle of [...reads])settle(null);pending(null);}
  function markup(){
    return `<section class="ipp-resize-controls" aria-label="${escape(text('resize','Resize','크기'))}"><div class="ipp-resize-heading"><h3>${escape(text('resize','Resize','크기'))}</h3><button type="button" class="button" data-ipp-resize-reset>${escape(text('resizeResetOutput','Reset output size','저장 크기 초기화'))}</button></div><div class="ipp-resize-natural"><span>${escape(text('resizeAfterCrop','After crop','크롭 후 크기'))}</span><strong data-ipp-resize-natural>—</strong></div><h4>${escape(text('resizeQuickSelect','Quick select','빠른 선택'))}</h4><div class="ipp-resize-presets">${imagePostprocessingResizePresets.map(id=>`<button type="button" class="button" data-ipp-resize-preset="${id}" aria-pressed="false">${escape(text('resizePreset'+id[0].toUpperCase()+id.slice(1),...presetLabels[id]))}</button>`).join('')}</div><h4>${escape(text('resizeOutputPixels','Output size · pixels','저장 크기 · 픽셀'))}</h4><div class="ipp-resize-fields"><label><span>${escape(text('resizeWidth','Width','너비'))}</span><input type="number" min="1" max="40000000" step="1" inputmode="numeric" data-ipp-resize-dimension="width"></label><button type="button" class="button ipp-resize-link" data-ipp-resize-link aria-pressed="true" title="${escape(text('resizeLockRatio','Lock aspect ratio','비율 고정'))}" aria-label="${escape(text('resizeLockRatio','Lock aspect ratio','비율 고정'))}">${renderIcon('link',{size:17})}</button><label><span>${escape(text('resizeHeight','Height','높이'))}</span><input type="number" min="1" max="40000000" step="1" inputmode="numeric" data-ipp-resize-dimension="height"></label></div><p class="ipp-resize-ratio" data-ipp-resize-ratio></p><div class="ipp-resize-warning" data-ipp-resize-warning hidden role="status"><strong data-ipp-resize-warning-title></strong><p>${escape(text('resizeUpsizeHelp','This increases pixels, not detail. Use AI Upscale when you need detail restoration.','픽셀 수만 늘어나고 디테일은 늘지 않아요. 더 선명하게 키우려면 AI 업스케일을 사용하세요.'))}</p></div><p class="ipp-resize-error" data-ipp-resize-error hidden role="alert"></p><p class="ipp-resize-view-note">${escape(text('resizeViewNote','View zoom (Fit · 1:1) is independent of the saved size.','화면 보기 배율(맞춤 · 1:1)은 저장 크기와 상관없어요.'))}</p></section>`;
  }
  function diagramMarkup(){return `<section class="ipp-resize-diagram" aria-label="${escape(text('resizeComparison','Size comparison','크기 비교'))}"><h4>${escape(text('resizeComparison','Size comparison','크기 비교'))}</h4><div class="ipp-resize-comparison"><svg viewBox="0 0 100 100" aria-hidden="true"><rect class="ipp-resize-output-rect" data-ipp-resize-output-rect></rect><rect class="ipp-resize-natural-rect" data-ipp-resize-natural-rect></rect></svg><div class="ipp-resize-diagram-labels"><strong data-ipp-resize-output-label></strong><span data-ipp-resize-crop-label></span></div></div></section>`;}
  function getState(){return {...imagePostprocessingResizeView(state,source),selectedPreset:custom?'custom':imagePostprocessingResizeView(state,source).selectedPreset,pending:tasks.size>0,error,enabled:allowed()};}
  function queueFrame(){
    if(frameRequest!==null)return;
    const view=canvasHost?.ownerDocument?.defaultView;
    frameRequest=(view?.requestAnimationFrame?.bind(view)||((callback)=>setTimeout(callback,16)))(()=>{frameRequest=null;paintFrame();});
  }
  function paintFrame(){
    if(!outputFrame)return;
    const layer=state?.designLayer,stage=layer?.getStage?.();
    for(const [current,previous] of [[layer,frameLayer],[stage,frameStage]])if(current!==previous){previous?.off?.('.awiwResizeFrame');current?.on?.('xChange.awiwResizeFrame yChange.awiwResizeFrame scaleXChange.awiwResizeFrame scaleYChange.awiwResizeFrame rotationChange.awiwResizeFrame offsetXChange.awiwResizeFrame offsetYChange.awiwResizeFrame clipXChange.awiwResizeFrame clipYChange.awiwResizeFrame clipWidthChange.awiwResizeFrame clipHeightChange.awiwResizeFrame',queueFrame);}
    frameLayer=layer;frameStage=stage;
    const rect=isReady()?imagePostprocessingResizeFrame(state):null;outputFrame.hidden=!rect;
    if(rect)for(const [key,value] of Object.entries({left:rect.x,top:rect.y,width:rect.width,height:rect.height}))outputFrame.style[key]=value+'px';
  }
  function clearCanvas(){
    if(frameRequest!==null){const view=canvasHost?.ownerDocument?.defaultView;(view?.cancelAnimationFrame?.bind(view)||clearTimeout)(frameRequest);frameRequest=null;}
    frameLayer?.off?.('.awiwResizeFrame');frameStage?.off?.('.awiwResizeFrame');frameLayer=null;frameStage=null;outputFrame?.remove();outputFrame=null;canvasHost=null;
  }
  function mountCanvas(element){
    if(canvasHost===element&&outputFrame?.parentElement===element){paintFrame();return;}
    clearCanvas();canvasHost=element;if(!element||disposed)return;
    outputFrame=element.ownerDocument.createElement('div');outputFrame.className='ipp-resize-output-frame';outputFrame.setAttribute('aria-hidden','true');outputFrame.style.pointerEvents='none';element.append(outputFrame);paintFrame();
  }
  function paint(){
    if(!host)return;const view=getState(),enabled=view.enabled;
    const natural=host.querySelector('[data-ipp-resize-natural]');if(natural)natural.textContent=sizeText(view.natural);
    for(const button of host.querySelectorAll('[data-ipp-resize-preset]')){const id=button.dataset.ippResizePreset;button.setAttribute('aria-pressed',String(id===view.selectedPreset));button.disabled=!enabled||id!=='custom'&&!valid(view.presetSizes[id]);}
    for(const input of host.querySelectorAll('[data-ipp-resize-dimension]')){input.disabled=!enabled;if(host.ownerDocument.activeElement!==input)input.value=view.output?.[input.dataset.ippResizeDimension]??'';}
    const link=host.querySelector('[data-ipp-resize-link]');if(link){link.disabled=!enabled;link.setAttribute('aria-pressed',String(view.linked));}
    const ratio=host.querySelector('[data-ipp-resize-ratio]');if(ratio)ratio.textContent=view.output?`${view.linked?text('resizeRatioLocked','Aspect locked','비율 고정'):text('resizeRatioUnlocked','Aspect unlocked','비율 자유')} · ${view.ratio}`:'';
    const reset=host.querySelector('[data-ipp-resize-reset]');if(reset)reset.disabled=!enabled||!view.changed&&view.linked;
    const warning=host.querySelector('[data-ipp-resize-warning]');if(warning)warning.hidden=!view.enlarged;
    const warningTitle=host.querySelector('[data-ipp-resize-warning-title]');if(warningTitle)warningTitle.textContent=text('resizeUpsizeTitle',`Larger than cropped size · ${view.percent}%`,`크롭 후 크기보다 커짐 · ${view.percent}%`,{percent:view.percent});
    const errorNode=host.querySelector('[data-ipp-resize-error]');if(errorNode){errorNode.hidden=!error;errorNode.textContent=error;}
    if(diagram){
      diagram.hidden=!view.output;
      for(const [key,selector] of [['output','[data-ipp-resize-output-rect]'],['natural','[data-ipp-resize-natural-rect]']]){const rect=diagram.querySelector(selector),value=view.diagram[key];if(rect&&value){rect.setAttribute('x','0');rect.setAttribute('y',String(100-value.height));rect.setAttribute('width',String(value.width));rect.setAttribute('height',String(value.height));}}
      const outputLabel=diagram.querySelector('[data-ipp-resize-output-label]');if(outputLabel)outputLabel.textContent=text('resizeSavedSize','Save','저장')+' '+sizeText(view.output);
      const cropLabel=diagram.querySelector('[data-ipp-resize-crop-label]');if(cropLabel)cropLabel.textContent=text('resizeCroppedSize','Crop','크롭')+' '+sizeText(view.natural);
      diagram.dataset.enlarged=String(view.enlarged);diagram.dataset.changed=String(view.changed);
    }
    paintFrame();
  }
  function sync(next,nextSource=source){
    if(nextSource&&sourceId(nextSource)!==sourceId(source)){invalidate();custom=false;error='';}
    if(nextSource)source=nextSource;if(next&&typeof next==='object')state=next;
    paint();
  }
  function readNative(own){return new Promise(resolve=>{
    const editor=getEditor();if(!editor?.updateState||own!==revision||disposed){resolve(null);return;}
    let timer;const settle=value=>{clearTimeout(timer);reads.delete(settle);resolve(value);};reads.add(settle);timer=setTimeout(()=>settle(null),1000);
    editor.updateState(current=>{settle(own===revision&&!disposed&&currentSource(current)?current:null);return null;});
  });}
  function frame(){return new Promise(resolve=>setTimeout(resolve,16));}
  function request(operation,key){
    if(!allowed())return Promise.resolve(false);
    error='';const own=revision,token={};latest.set(key,token);pending(token);paint();
    const run=queue.then(async()=>{
      if(own!==revision||latest.get(key)!==token||!allowed())return false;
      const current=await readNative(own);if(!current||own!==revision)return false;
      let expected=null,invalid=false;
      getEditor().updateState(native=>{
        if(own!==revision||disposed||!currentSource(native))return null;
        const proposed=operation(native);
        if(!proposed)return null;
        if(!valid(imagePostprocessingResizeView({...native,resize:proposed},source).output)){invalid=true;return null;}
        expected=proposed;
        const existing=native.resize||{};
        if(['width','height','ratioUnlocked'].every(field=>(existing[field]??null)===(proposed[field]??null)))return null;
        return {resize:proposed,isDesignState:true};
      });
      for(let attempt=0;attempt<24&&own===revision&&!disposed;attempt++){
        await frame();const actual=await readNative(own);if(!actual)break;
        if(invalid){error=text('resizeLimit','Use a positive output size up to 40 megapixels.','저장 크기는 양수이며 최대 4천만 픽셀이어야 해요.');paint();return false;}
        if(expected&&['width','height','ratioUnlocked'].every(field=>(actual.resize?.[field]??null)===(expected[field]??null))){state=actual;paint();onChange(actual);return true;}
      }
      if(own===revision&&!disposed)onError();return false;
    });
    queue=run.catch(()=>false);
    return run.catch(problem=>{if(own===revision&&!disposed)onError(problem);return false;}).finally(()=>{if(latest.get(key)===token)latest.delete(key);end(token);paint();});
  }
  function setDimension(axis,requested){
    if(!['width','height'].includes(axis)||typeof requested==='string'&&!requested.trim())return Promise.resolve(false);
    const value=Number(requested);if(!positive(value)||!Number.isSafeInteger(Math.round(value)))return Promise.resolve(false);
    custom=true;return request(native=>{const view=imagePostprocessingResizeView(native,source);if(!view.output)return null;const size={...view.output,[axis]:Math.round(value)};if(view.linked){const other=axis==='width'?'height':'width';size[other]=Math.max(1,Math.round(size[axis]*view.output[other]/view.output[axis]));}return {...native.resize,...size,ratioUnlocked:!view.linked};},'dimension');
  }
  function setLinked(value){if(typeof value!=='boolean')return Promise.resolve(false);return request(native=>({...native.resize,ratioUnlocked:!value}),'link');}
  function setPreset(id){
    if(!imagePostprocessingResizePresets.includes(id)||!allowed())return Promise.resolve(false);
    if(id==='custom'){custom=true;paint();host.querySelector('[data-ipp-resize-dimension="width"]')?.focus();return Promise.resolve(true);}
    custom=false;if(id==='original')return reset();
    return request(native=>{const size=imagePostprocessingResizeView(native,source).presetSizes[id];return size?{...native.resize,...size,ratioUnlocked:false}:null;},'preset');
  }
  function reset(){custom=false;return request(native=>({...native.resize,width:null,height:null,ratioUnlocked:false,manualChangeDisabled:false}),'reset');}
  function mount(element,diagramElement=null){
    dispose();disposed=false;host=element;diagram=diagramElement;if(!host)return;
    const Controller=host.ownerDocument.defaultView?.AbortController||AbortController;events=new Controller();host.innerHTML=markup();if(diagram)diagram.innerHTML=diagramMarkup();
    host.addEventListener('change',event=>{const axis=event.target.dataset?.ippResizeDimension;if(axis)void setDimension(axis,event.target.value);},{signal:events.signal});
    host.addEventListener('keydown',event=>{const axis=event.target.dataset?.ippResizeDimension;if(axis&&event.key==='Enter'){event.preventDefault();void setDimension(axis,event.target.value);event.target.blur();}},{signal:events.signal});
    host.addEventListener('click',event=>{const preset=event.target.closest('[data-ipp-resize-preset]');if(preset)void setPreset(preset.dataset.ippResizePreset);else if(event.target.closest('[data-ipp-resize-link]'))void setLinked(!getState().linked);else if(event.target.closest('[data-ipp-resize-reset]'))void reset();},{signal:events.signal});paint();
  }
  function dispose(){disposed=true;invalidate();events?.abort();events=null;clearCanvas();host=null;diagram=null;state=null;source=null;error='';custom=false;}
  return {markup,diagramMarkup,mount,mountCanvas,sync,setDimension,setLinked,setPreset,reset,getState,dispose,pending:()=>tasks.size>0};
}
