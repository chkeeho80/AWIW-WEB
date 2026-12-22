import {imagePostprocessingOutputDimensions} from './image-output-size.js';
const finite=Number.isFinite,positive=value=>finite(value)&&value>0;
const maxPixels=40_000_000;
const dimensions=value=>value&&positive(value.width)&&positive(value.height)?{width:value.width,height:value.height}:null;
const same=(left,right)=>Boolean(left&&right&&left.width===right.width&&left.height===right.height);
const sized=(width,height)=>({width:Math.max(1,Math.round(width)),height:Math.max(1,Math.round(height))});
const scaled=(value,factor)=>sized(value.width*factor,value.height*factor);
export const validImageSize=value=>Boolean(value&&Number.isSafeInteger(value.width)&&Number.isSafeInteger(value.height)&&value.width>0&&value.height>0&&value.width*value.height<=maxPixels);
const gcd=(left,right)=>right?gcd(right,left%right):left;
export const presetLabels={original:['Original size','원본 크기'],half:['50%','50%'],long1080:['Long edge 1080','긴 변 1080'],long2048:['Long edge 2048','긴 변 2048'],double:['200%','200%'],custom:['Custom','직접 입력']};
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
  return {natural,output,linked,selectedPreset,presetSizes,percent,enlarged:Boolean(natural&&output&&(output.width>natural.width||output.height>natural.height)),changed:Boolean(natural&&output&&!same(natural,output)),ratio:ratioSize?`${ratioSize.width/ratio}:${ratioSize.height/ratio}`:'',valid:validImageSize(output),maxPixels,diagram:{natural:rectangle(natural),output:rectangle(output)}};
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

export function dimensionPatch(resize,view,axis,value){
  const size={...view.output,[axis]:Math.round(value)};
  if(view.linked){
    const other=axis==='width'?'height':'width';
    size[other]=Math.max(1,Math.round(size[axis]*view.output[other]/view.output[axis]));
  }
  return {...resize,...size,ratioUnlocked:!view.linked};
}
