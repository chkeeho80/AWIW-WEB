import {getLocale} from './i18n.js';
import {renderIcon} from './icons.js';
import {imagePostprocessingCropSnapshot,rebaseImagePostprocessingCrop} from './image-postprocessing-viewport.js';

const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const text=(en,ko)=>getLocale()==='ko'?ko:en;
const positive=value=>Number.isFinite(value)&&value>0;
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
const close=(a,b)=>Math.abs(a-b)<.000001;
const number=value=>typeof value==='string'&&!value.trim()?null:Number.isFinite(Number(value))?Number(value):null;
const rounded=value=>Math.round(value*1000)/1000;
const normalizedRotation=value=>((value+180)%360+360)%360-180;

export const imagePostprocessingCropRatios=Object.freeze([
  {id:'free',ratio:'custom',en:'Free',ko:'자유'},
  {id:'original',ratio:'Crop',en:'Original',ko:'원본'},
  {id:'1:1',ratio:1},{id:'4:5',ratio:4/5},{id:'3:4',ratio:3/4},
  {id:'2:3',ratio:2/3},{id:'9:16',ratio:9/16},{id:'16:9',ratio:16/9},
  {id:'ellipse',ratio:'ellipse',en:'Ellipse',ko:'타원'},
].map(value=>Object.freeze(value)));

function frame(state,source) {
  const original=positive(state?.originalImage?.width)&&positive(state?.originalImage?.height)?state.originalImage:source;
  const shown=state?.shownImageDimensions;
  return positive(original?.width)&&positive(original?.height)&&positive(shown?.width)&&positive(shown?.height)?{original,shown}:null;
}
function ratioFor(value,original) {
  return value==='Crop'?original.width/original.height:positive(value)?value:null;
}
function selectedRatio(value) {
  // The pinned native crop reducer rounds ratios to five decimal places.
  // Match that representation only for the selected card; source geometry
  // and the native authored ratio retain their original values.
  return imagePostprocessingCropRatios.find(item=>item.ratio===value||positive(item.ratio)&&positive(value)&&Math.round(item.ratio*100000)===Math.round(value*100000))?.id||'free';
}
function rotationParts(value) {
  let angle=normalizedRotation(Number.isFinite(value)?value:0),quarter=0;
  while(angle>45){angle-=90;quarter+=90;}
  while(angle< -45){angle+=90;quarter-=90;}
  return {straighten:rounded(angle),quarter};
}
function limits(state,original,shown) {
  const config=state?.config?.Crop||{};
  return {
    width:clamp(positive(config.minWidth)?config.minWidth/shown.width*original.width:1,1,original.width),
    height:clamp(positive(config.minHeight)?config.minHeight/shown.height*original.height:1,1,original.height),
  };
}
function boundedRect(requested,original,min,ratio,changedField) {
  let width=clamp(requested.width,min.width,original.width),height=clamp(requested.height,min.height,original.height);
  if(positive(ratio)){
    const maxWidth=Math.min(original.width,original.height*ratio),minWidth=Math.min(maxWidth,Math.max(min.width,min.height*ratio));
    const candidate=changedField==='height'?height*ratio:changedField==='width'?width:Math.min(width,height*ratio);
    width=clamp(candidate,minWidth,maxWidth);height=width/ratio;
  }
  return {x:clamp(requested.x,0,original.width-width),y:clamp(requested.y,0,original.height-height),width,height};
}

export function imagePostprocessingCropValues(state,source) {
  const measured=frame(state,source);if(!measured)return null;
  const {original,shown}=measured,crop=state.adjustments?.crop||{},active=!crop.noEffect&&positive(crop.width)&&positive(crop.height);
  const min=limits(state,original,shown);
  const rect=boundedRect(active?{x:(crop.x||0)/shown.width*original.width,y:(crop.y||0)/shown.height*original.height,width:crop.width/shown.width*original.width,height:crop.height/shown.height*original.height}:{x:0,y:0,width:original.width,height:original.height},original,{width:1,height:1},null);
  const rotation=normalizedRotation(Number.isFinite(state.adjustments?.rotation)?state.adjustments.rotation:0);
  return {rect,source:{width:original.width,height:original.height},min,ratio:selectedRatio(crop.ratio),ratioValue:ratioFor(crop.ratio,original),ellipse:crop.ratio==='ellipse',rotation,...rotationParts(rotation),view:state.toolId==='Crop'?'crop':'result',flipX:state.adjustments?.isFlippedX===true,flipY:state.adjustments?.isFlippedY===true,output:{width:Math.round(rect.width),height:Math.round(rect.height)},percent:rect.width*rect.height/(original.width*original.height)*100};
}

function nativeRect(state,source,requested,metadata={},changedField) {
  const measured=frame(state,source),values=imagePostprocessingCropValues(state,source);if(!measured||!values)return null;
  const {original,shown}=measured,old=state.adjustments?.crop||{},ratio=Object.hasOwn(metadata,'ratio')?metadata.ratio:old.ratio;
  const rect=boundedRect(requested,original,values.min,ratioFor(ratio,original),changedField);
  const crop={...old,...metadata,...rect,noEffect:false};
  const snapshot=imagePostprocessingCropSnapshot({shownImageDimensions:original,adjustments:{crop}});
  return rebaseImagePostprocessingCrop(snapshot,shown,crop)||crop;
}

function cropNode(state) {
  try {
    const layer=state?.designLayer?.getStage?.()?.findOne?.('#FIE_transformers-layer');
    return [...(layer?.find?.('Rect, Ellipse')||[])].find(node=>node.getAttr?.('globalCompositeOperation')==='destination-out')||null;
  }catch{return null;}
}

export function imagePostprocessingCropGuide(state,source,node=cropNode(state)) {
  const values=imagePostprocessingCropValues(state,source),measured=frame(state,source);
  if(!values||!measured||state.toolId!=='Crop'||state.adjustments?.crop?.noEffect)return null;
  try {
    const rect=node?.getClientRect?.({skipShadow:true,skipStroke:true});
    if(rect&&[rect.x,rect.y,rect.width,rect.height].every(Number.isFinite)&&positive(rect.width)&&positive(rect.height)){
      const width=typeof node.width==='function'&&typeof node.scaleX==='function'?node.width()*Math.abs(node.scaleX())/measured.shown.width*measured.original.width:values.rect.width;
      const height=typeof node.height==='function'&&typeof node.scaleY==='function'?node.height()*Math.abs(node.scaleY())/measured.shown.height*measured.original.height:values.rect.height;
      return {...rect,output:{width:Math.round(width),height:Math.round(height)},ellipse:values.ellipse};
    }
  }catch{/* A native node can be replaced between React renders. */}
  const {shown,original}=measured,canvasScale=positive(state.canvasScale)?state.canvasScale:1,zoom=positive(state.zoom?.factor)?state.zoom.factor:1,scale=canvasScale*zoom;
  if(!positive(state.canvasWidth)||!positive(state.canvasHeight))return null;
  const abstractX=Number.isFinite(shown.abstractX)?shown.abstractX:state.canvasWidth/(2*canvasScale)-shown.width/2;
  const abstractY=Number.isFinite(shown.abstractY)?shown.abstractY:state.canvasHeight/(2*canvasScale)-shown.height/2;
  return {x:(abstractX+values.rect.x/original.width*shown.width)*scale+(state.zoom?.x||0),y:(abstractY+values.rect.y/original.height*shown.height)*scale+(state.zoom?.y||0),width:values.rect.width/original.width*shown.width*scale,height:values.rect.height/original.height*shown.height*scale,output:values.output,ellipse:values.ellipse};
}

export function createImagePostprocessingCrop({getEditor=()=>null,isReady=()=>Boolean(getEditor()),isBusy=()=>false,onChange=()=>{},onPending=()=>{},onError=()=>{}}={}) {
  let host=null,events=null,state=null,source=null,disposed=true,serial=0,canvasHost=null,guides=null,subscribedNode=null,guideFrame=null,queue=Promise.resolve();
  const pendingItems=new Set(),pendingReads=new Set(),desired=new Map();
  const allowed=()=>!disposed&&host&&isReady()&&!isBusy()&&Boolean(imagePostprocessingCropValues(state,source));
  const identity=value=>value?.originalImage?.src||value?.imgSrc||'';
  const sameSource=(current,expected)=>!expected||identity(current)===expected;
  function markup(){
    const ratioButton=item=>{const name=item.en?text(item.en,item.ko):item.id,ratio=positive(item.ratio)?item.ratio:item.id==='original'?2/3:1,width=ratio>1?22:22*ratio,height=ratio>1?22/ratio:22;return `<button type="button" class="ipp-crop-ratio${item.id==='ellipse'?' ipp-crop-ellipse':''}" data-ipp-crop-ratio="${item.id}" aria-pressed="false"><span class="ipp-crop-ratio-shape" style="width:${rounded(width)}px;height:${rounded(height)}px" data-shape="${item.id==='free'?'free':item.id==='ellipse'?'ellipse':'rect'}" aria-hidden="true"></span><span>${esc(name)}</span></button>`;};
    const flipIcon=axis=>renderIcon(axis==='x'?'flip-horizontal':'flip-vertical',{size:16});
    return `<section class="ipp-crop-controls" aria-label="${esc(text('Crop and rotation','크롭·회전'))}"><header class="ipp-crop-heading"><h3>${esc(text('Crop & rotate','크롭·회전'))}</h3><button type="button" class="button" data-ipp-crop-reset>${esc(text('Reset crop','크롭 초기화'))}</button></header><div class="ipp-crop-view-modes" role="group" aria-label="${esc(text('Crop preview','크롭 미리보기'))}"><button type="button" class="button" data-ipp-crop-preview-mode="crop" aria-pressed="true">${esc(text('Crop area','크롭 영역'))}</button><button type="button" class="button" data-ipp-crop-preview-mode="result" aria-pressed="false">${esc(text('Rotation result','회전 결과'))}</button></div><div class="ipp-crop-group"><h4>${esc(text('Aspect ratio','비율'))}</h4><div class="ipp-crop-ratios">${imagePostprocessingCropRatios.slice(0,8).map(ratioButton).join('')}</div>${ratioButton(imagePostprocessingCropRatios[8])}</div><div class="ipp-crop-group"><h4>${esc(text('Straighten','기울기'))}</h4><label class="ipp-crop-straighten"><span>${esc(text('Straighten','수평 보정'))}</span><input type="range" data-ipp-crop-straighten min="-45" max="45" step="0.1" value="0" aria-label="${esc(text('Straighten angle','수평 보정 각도'))}"><input type="number" data-ipp-crop-straighten-number min="-45" max="45" step="0.1" value="0" aria-label="${esc(text('Straighten degrees','수평 보정 도'))}"></label><p class="ipp-crop-hint">−45° ~ +45° · ${esc(text('Double-click for 0°','두 번 누르면 0°'))}</p></div><div class="ipp-crop-group"><h4>${esc(text('Rotate & flip','회전·반전'))}</h4><div class="ipp-crop-actions"><button type="button" class="button" data-ipp-crop-rotate="-90">${renderIcon('undo-2',{size:16})}${esc(text('Left 90°','왼쪽 90°'))}</button><button type="button" class="button" data-ipp-crop-rotate="90">${renderIcon('redo-2',{size:16})}${esc(text('Right 90°','오른쪽 90°'))}</button><button type="button" class="button" data-ipp-crop-flip="x" aria-pressed="false">${flipIcon('x')}${esc(text('Flip horizontal','좌우 반전'))}</button><button type="button" class="button" data-ipp-crop-flip="y" aria-pressed="false">${flipIcon('y')}${esc(text('Flip vertical','상하 반전'))}</button></div></div><div class="ipp-crop-group"><h4>${esc(text('Crop area · source pixels','크롭 영역 · 원본 픽셀'))}</h4><div class="ipp-crop-fields">${[['x','X'],['y','Y'],['width',text('Width','너비')],['height',text('Height','높이')]].map(([key,name])=>`<label><span>${esc(name)}</span><input type="number" data-ipp-crop-field="${key}" min="${key==='x'||key==='y'?0:1}" step="1" aria-label="${esc(text('Crop ','크롭 ')+name)}"></label>`).join('')}</div></div><div class="ipp-crop-result"><span>${esc(text('Crop result','크롭 결과'))}</span><strong data-ipp-crop-output>—</strong><span data-ipp-crop-percent></span></div></section>`;
  }
  function beginPending(token){const before=pendingItems.size;pendingItems.add(token);if(!before)onPending(true);}
  function endPending(token){if(pendingItems.delete(token)&&!pendingItems.size)onPending(false);}
  function invalidate(){
    serial++;desired.clear();queue=Promise.resolve();for(const settle of [...pendingReads])settle(null);
    const wasPending=pendingItems.size>0;pendingItems.clear();if(wasPending)onPending(false);
  }
  const currentOwner=(own,owner,expected)=>!disposed&&own===serial&&owner===getEditor()&&isReady()&&!isBusy()&&sameSource(state,expected);
  function readNative(own,owner,expected){
    return new Promise(resolve=>{
      let timer,done=false;const settle=value=>{if(done)return;done=true;clearTimeout(timer);pendingReads.delete(settle);resolve(value);};
      if(!currentOwner(own,owner,expected)){settle(null);return;}
      pendingReads.add(settle);timer=setTimeout(()=>settle(null),1000);
      try {owner.updateState(current=>{if(currentOwner(own,owner,expected)&&sameSource(current,expected)){sync(current,source);settle(current);}else settle(null);return null;});}
      catch(error){settle(null);throw error;}
    });
  }
  function nextFrame(){return new Promise(resolve=>{const win=host?.ownerDocument?.defaultView;let frame;const done=()=>{clearTimeout(timer);if(frame)win?.cancelAnimationFrame?.(frame);resolve();};const timer=setTimeout(done,32);if(win?.requestAnimationFrame)frame=win.requestAnimationFrame(done);});}
  function matches(actual,expected){
    if(!actual||!expected)return false;
    for(const key of ['rotation','isFlippedX','isFlippedY']){const a=actual[key]??(key==='rotation'?0:false),b=expected[key]??(key==='rotation'?0:false);if(typeof b==='number'?!Number.isFinite(a)||Math.abs(a-b)>.0001:a!==b)return false;}
    for(const key of ['x','y','width','height','ratio','noEffect']){const a=actual.crop?.[key],b=expected.crop?.[key];if(typeof b==='number'?!Number.isFinite(a)||Math.abs(a-b)>.0001:(a??false)!==(b??false))return false;}
    return true;
  }
  function mutate(recipe,key='',toolId='Crop'){
    if(!allowed())return Promise.resolve(false);const owner=getEditor(),own=serial,expected=identity(state),token={};
    if(!owner?.updateState)return Promise.resolve(false);if(key)desired.set(key,token);beginPending(token);
    let executed=false;
    const run=queue.then(async()=>{
      if(!currentOwner(own,owner,expected)||key&&desired.get(key)!==token)return false;
      const before=await readNative(own,owner,expected);if(!before)return false;
      let wanted=null,authored=false,viewChanged=false;executed=true;
      owner.updateState(current=>{
        if(!currentOwner(own,owner,expected)||!sameSource(current,expected)||!frame(current,source))return null;
        wanted=recipe(current);if(!wanted)return null;viewChanged=current.toolId!==toolId||current.tabId!=='Adjust';
        if(JSON.stringify(wanted)===JSON.stringify(current.adjustments||{}))return viewChanged?{tabId:'Adjust',toolId}:null;authored=true;
        return {adjustments:wanted,isDesignState:true,tabId:'Adjust',toolId};
      });
      for(let attempt=0;attempt<24&&currentOwner(own,owner,expected);attempt++){
        await nextFrame();const actual=await readNative(own,owner,expected);
        if(actual&&wanted&&actual.toolId===toolId&&actual.tabId==='Adjust'&&matches(actual.adjustments,wanted)){if(authored||viewChanged)onChange(actual);return true;}
      }
      return false;
    });
    queue=run.catch(()=>false);
    return run.then(result=>{if(!result&&executed&&currentOwner(own,owner,expected))onError();return result;},error=>{if(currentOwner(own,owner,expected))onError(error);return false;}).finally(()=>{if(key&&desired.get(key)===token)desired.delete(key);endPending(token);sync();});
  }
  function setRatio(id){
    const preset=imagePostprocessingCropRatios.find(item=>item.id===id);if(!preset)return false;
    return mutate(current=>{
      const values=imagePostprocessingCropValues(current,source),ratio=ratioFor(preset.ratio,values.source),rect={...values.rect};
      if(ratio){const width=Math.min(rect.width,rect.height*ratio),height=width/ratio;rect.x+=(rect.width-width)/2;rect.y+=(rect.height-height)/2;rect.width=width;rect.height=height;}
      const crop=nativeRect(current,source,rect,{ratio:preset.ratio,ratioTitleKey:preset.ratio==='custom'?'custom':preset.ratio==='Crop'?'original':preset.id,ratioGroupKey:undefined,ratioFolderKey:undefined});
      return crop?{...current.adjustments,crop}:null;
    });
  }
  function setRect(requested,changedField){
    if(!requested||typeof requested!=='object'||Object.keys(requested).some(key=>!['x','y','width','height'].includes(key)))return false;
    const parsed={};for(const [key,value]of Object.entries(requested)){const parsedValue=number(value);if(parsedValue===null)return false;parsed[key]=parsedValue;}
    return mutate(current=>{const values=imagePostprocessingCropValues(current,source),axis=changedField||(Object.hasOwn(parsed,'width')?'width':Object.hasOwn(parsed,'height')?'height':undefined),crop=nativeRect(current,source,{...values.rect,...parsed},{},axis);return crop?{...current.adjustments,crop}:null;},'rect-'+(changedField||Object.keys(parsed).join('-')));
  }
  function setStraighten(requested){const value=number(requested);if(value===null)return false;return mutate(current=>({...current.adjustments,rotation:normalizedRotation(rotationParts(current.adjustments?.rotation).quarter+clamp(value,-45,45))}),'straighten','Rotate');}
  function rotate(value){if(value!==-90&&value!==90)return false;return mutate(current=>({...current.adjustments,rotation:normalizedRotation((current.adjustments?.rotation||0)+value)}),'','Rotate');}
  function flip(axis){if(!['x','y'].includes(axis))return false;return mutate(current=>({...current.adjustments,[axis==='x'?'isFlippedX':'isFlippedY']:!current.adjustments?.[axis==='x'?'isFlippedX':'isFlippedY']}),'','Rotate');}
  function setView(value){if(!['crop','result'].includes(value))return Promise.resolve(false);return mutate(current=>current.adjustments||{},'view',value==='crop'?'Crop':'Rotate');}
  function reset(){return mutate(current=>{const values=imagePostprocessingCropValues(current,source);if(values.ratio==='free'&&!values.rotation&&!values.flipX&&!values.flipY&&close(values.rect.x,0)&&close(values.rect.y,0)&&close(values.rect.width,values.source.width)&&close(values.rect.height,values.source.height))return current.adjustments;const crop=nativeRect(current,source,{x:0,y:0,...values.source},{ratio:'custom',ratioTitleKey:'custom',ratioGroupKey:undefined,ratioFolderKey:undefined});return {...current.adjustments,crop,rotation:0,isFlippedX:false,isFlippedY:false};});}
  function updateGuides(){
    if(!guides)return;const node=cropNode(state);
    if(node!==subscribedNode){subscribedNode?.off?.('.awiwCropGuide');subscribedNode=node;node?.on?.('dragmove.awiwCropGuide transform.awiwCropGuide dragend.awiwCropGuide transformend.awiwCropGuide',queueGuides);}
    const guide=imagePostprocessingCropGuide(state,source,node),hidden=!guide;if(guides.hidden!==hidden)guides.hidden=hidden;if(!guide)return;
    const box=guides.querySelector('.ipp-crop-guide-box');for(const [key,value]of Object.entries({left:guide.x,top:guide.y,width:guide.width,height:guide.height})){const pixels=value+'px';if(box.style[key]!==pixels)box.style[key]=pixels;}
    const ellipse=String(guide.ellipse);if(guides.dataset.ellipse!==ellipse)guides.dataset.ellipse=ellipse;
    const label=guides.querySelector('[data-ipp-crop-guide-size]'),size=guide.output.width+' × '+guide.output.height;if(label.textContent!==size)label.textContent=size;
  }
  function queueGuides(){if(guideFrame!==null)return;const win=canvasHost?.ownerDocument?.defaultView,raf=win?.requestAnimationFrame?.bind(win)||((callback)=>setTimeout(callback,16));guideFrame=raf(()=>{guideFrame=null;updateGuides();});}
  function mountCanvas(element){
    if(canvasHost===element&&guides?.parentElement===element){updateGuides();return;}
    clearCanvas();canvasHost=element;if(!element)return;guides=element.ownerDocument.createElement('div');guides.className='ipp-crop-guides';guides.innerHTML='<div class="ipp-crop-guide-box"><i class="ipp-crop-third ipp-crop-third-x" style="left:33.333333%"></i><i class="ipp-crop-third ipp-crop-third-x" style="left:66.666667%"></i><i class="ipp-crop-third ipp-crop-third-y" style="top:33.333333%"></i><i class="ipp-crop-third ipp-crop-third-y" style="top:66.666667%"></i><span data-ipp-crop-guide-size></span></div>';guides.style.pointerEvents='none';element.append(guides);updateGuides();
  }
  function clearCanvas(){if(guideFrame!==null){const win=canvasHost?.ownerDocument?.defaultView;(win?.cancelAnimationFrame?.bind(win)||clearTimeout)(guideFrame);guideFrame=null;}subscribedNode?.off?.('.awiwCropGuide');subscribedNode=null;guides?.remove();guides=null;canvasHost=null;}
  function sync(next,nextSource){
    if(next&&typeof next==='object'){if(identity(state)&&identity(next)&&identity(state)!==identity(next))invalidate();state=next;}if(nextSource!==undefined)source=nextSource;
    const values=imagePostprocessingCropValues(state,source);if(!host)return values;const enabled=Boolean(allowed());
    for(const button of host.querySelectorAll('button'))button.disabled=!enabled;
    for(const button of host.querySelectorAll('[data-ipp-crop-ratio]'))button.setAttribute('aria-pressed',String(button.dataset.ippCropRatio===values?.ratio));
    for(const button of host.querySelectorAll('[data-ipp-crop-preview-mode]'))button.setAttribute('aria-pressed',String(button.dataset.ippCropPreviewMode===values?.view));
    for(const button of host.querySelectorAll('[data-ipp-crop-flip]'))button.setAttribute('aria-pressed',String(Boolean(values?.[button.dataset.ippCropFlip==='x'?'flipX':'flipY'])));
    for(const input of host.querySelectorAll('input')){input.disabled=!enabled;if(!values)continue;const key=input.dataset.ippCropField;if(key){input.min=key==='width'?Math.ceil(values.min.width):key==='height'?Math.ceil(values.min.height):0;input.max=key==='x'?Math.max(0,Math.floor(values.source.width-values.rect.width)):key==='y'?Math.max(0,Math.floor(values.source.height-values.rect.height)):values.source[key];if(input!==host.ownerDocument.activeElement)input.value=String(Math.round(values.rect[key]));}else if(input!==host.ownerDocument.activeElement||input.type==='range')input.value=String(values.straighten);}
    const range=host.querySelector('[data-ipp-crop-straighten]');if(range)range.style.setProperty('--ipp-crop-angle',((values?.straighten||0)+45)/90*100+'%');
    host.querySelector('[data-ipp-crop-output]').textContent=values?values.output.width+' × '+values.output.height:'—';host.querySelector('[data-ipp-crop-percent]').textContent=values?text(' · '+Math.round(values.percent)+'% of original',' · 원본의 '+Math.round(values.percent)+'%'):'';updateGuides();return values;
  }
  function mount(element){dispose();disposed=false;host=element;if(!host)return;const Controller=host.ownerDocument.defaultView?.AbortController||AbortController;events=new Controller();host.innerHTML=markup();
    host.addEventListener('click',event=>{const ratio=event.target.closest('[data-ipp-crop-ratio]'),turn=event.target.closest('[data-ipp-crop-rotate]'),flipped=event.target.closest('[data-ipp-crop-flip]'),view=event.target.closest('[data-ipp-crop-preview-mode]');if(ratio)setRatio(ratio.dataset.ippCropRatio);else if(turn)rotate(Number(turn.dataset.ippCropRotate));else if(flipped)flip(flipped.dataset.ippCropFlip);else if(view)void setView(view.dataset.ippCropPreviewMode);else if(event.target.closest('[data-ipp-crop-reset]'))reset();},{signal:events.signal});
    host.addEventListener('input',event=>{if(event.target.matches('[data-ipp-crop-straighten]'))setStraighten(event.target.value);},{signal:events.signal});
    host.addEventListener('change',event=>{const key=event.target.dataset?.ippCropField;if(key)setRect({[key]:event.target.value},key);else if(event.target.matches('[data-ipp-crop-straighten-number]'))setStraighten(event.target.value);},{signal:events.signal});
    host.addEventListener('dblclick',event=>{if(event.target.matches('[data-ipp-crop-straighten],[data-ipp-crop-straighten-number]'))setStraighten(0);},{signal:events.signal});sync();
  }
  function dispose(){disposed=true;invalidate();events?.abort();events=null;clearCanvas();host=null;state=null;source=null;}
  return {markup,mount,mountCanvas,sync,dispose,setRatio,setStraighten,rotate,flip,setView,setRect,reset,pending:()=>pendingItems.size>0,values:()=>imagePostprocessingCropValues(state,source)};
}
