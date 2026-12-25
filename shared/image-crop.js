import {imagePostprocessingCropSnapshot,rebaseImagePostprocessingCrop} from './image-viewport.js';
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
/** A straightened picture stands tilted inside a larger box; this is the share of that box, about its middle, that the picture fills to every corner. */
export function levelShare(values) {
  if(!values?.straighten||values.ellipse)return null;
  const angle=Math.abs(values.straighten)*Math.PI/180,cosine=Math.cos(angle),sine=Math.sin(angle);
  const {width,height}=values.quarter%180?{width:values.rect.height,height:values.rect.width}:values.rect;
  const wide=width*cosine+height*sine,tall=width*sine+height*cosine,scale=Math.min(width/wide,height/tall);
  return {width:width*scale/wide,height:height*scale/tall};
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
export { positive, clamp, close, number, rounded, normalizedRotation, frame, rotationParts, nativeRect };

export function cropPreset(current,source,preset){
  const values=imagePostprocessingCropValues(current,source),ratio=ratioFor(preset.ratio,values.source),rect={...values.rect};
  if(ratio){const width=Math.min(rect.width,rect.height*ratio),height=width/ratio;rect.x+=(rect.width-width)/2;rect.y+=(rect.height-height)/2;rect.width=width;rect.height=height;}
  return nativeRect(current,source,rect,{ratio:preset.ratio,ratioTitleKey:preset.ratio==='custom'?'custom':preset.ratio==='Crop'?'original':preset.id,ratioGroupKey:undefined,ratioFolderKey:undefined});
}

export function cropNode(state) {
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
