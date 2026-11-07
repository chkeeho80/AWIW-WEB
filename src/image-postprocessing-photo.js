// The public Konva filter contract is a function(imageData), with the image
// node bound as `this`. The same filter runs in the editor and native export.
export const photoAdjustmentKeys=Object.freeze(['exposure','brightness','contrast','highlights','shadows','temperature','tint','saturation','vibrance','sharpness','vignette']);
export const photoAdjustmentAttribute='awiwPhotoAdjustments';
export const photoAdjustmentFilterName='AWIWPhotoAdjustments';

export function normalizePhotoAdjustments(value){
  const source=value&&typeof value==='object'&&!Array.isArray(value)?value:{};
  return Object.fromEntries(photoAdjustmentKeys.map(key=>[key,Number.isFinite(source[key])?Math.round(Math.max(-100,Math.min(100,source[key]))*1000)/1000:0]));
}

export function photoAdjustmentsFromState(state,fallback){
  const values=state?.finetunesProps?.[photoAdjustmentAttribute]||state?.[photoAdjustmentAttribute];
  return normalizePhotoAdjustments(values&&typeof values==='object'?values:fallback);
}

const linear=new Float64Array(256),encoded=new Uint8ClampedArray(65536);
for(let index=0;index<linear.length;index++){const value=index/255;linear[index]=value<=.04045?value/12.92:((value+.055)/1.055)**2.4;}
for(let index=0;index<encoded.length;index++){const value=index/65535;encoded[index]=255*(value<=.0031308?value*12.92:1.055*value**(1/2.4)-.055);}
const clamp=value=>Math.max(0,Math.min(1,value));
const srgb=value=>encoded[Math.round(clamp(value)*65535)]/255;
const smooth=value=>{const t=clamp(value);return t*t*(3-2*t);};

// Normalized user controls all have a true neutral zero. Exposure is ±3 EV;
// highlights/shadows apply luminance-weighted stops, temperature/tint adjust
// linear-light channel balance, and sharpness is alpha-aware unsharp/soften.
export function applyPhotoAdjustments(imageData,requested){
  const {data,width,height}=imageData||{};
  if(!data||!Number.isInteger(width)||!Number.isInteger(height)||width<=0||height<=0||data.length<width*height*4)return imageData;
  const values=normalizePhotoAdjustments(requested);
  if(photoAdjustmentKeys.every(key=>values[key]===0))return imageData;
  const exposure=2**(values.exposure*.03),temperature=values.temperature/100,tint=values.tint/100;
  const redGain=exposure*2**(.35*temperature+.125*tint),greenGain=exposure*2**(-.25*tint),blueGain=exposure*2**(-.35*temperature+.125*tint);
  const high=values.highlights*.015,shadow=values.shadows*.015,brightness=values.brightness*.0025,contrast=2**(values.contrast*.02);
  const saturation=1+values.saturation/100,vibrance=values.vibrance*.0075;
  const toneNeeded=values.exposure||values.temperature||values.tint||values.highlights||values.shadows;
  for(let offset=0;offset<width*height*4;offset+=4){
    if(data[offset+3]===0)continue;
    let red=data[offset]/255,green=data[offset+1]/255,blue=data[offset+2]/255;
    if(toneNeeded){
      const luminance=.2126*red+.7152*green+.0722*blue;
      const gain=high||shadow?2**(high*luminance*luminance+shadow*(1-luminance)*(1-luminance)):1;
      red=srgb(linear[data[offset]]*redGain*gain);green=srgb(linear[data[offset+1]]*greenGain*gain);blue=srgb(linear[data[offset+2]]*blueGain*gain);
    }
    red=(red+brightness-.5)*contrast+.5;green=(green+brightness-.5)*contrast+.5;blue=(blue+brightness-.5)*contrast+.5;
    if(values.saturation||values.vibrance){
      const luminance=.2126*red+.7152*green+.0722*blue,maximum=Math.max(red,green,blue),minimum=Math.min(red,green,blue);
      const chroma=maximum>0?clamp((maximum-minimum)/maximum):0,factor=saturation*(1+vibrance*(1-chroma));
      red=luminance+(red-luminance)*factor;green=luminance+(green-luminance)*factor;blue=luminance+(blue-luminance)*factor;
    }
    data[offset]=255*clamp(red);data[offset+1]=255*clamp(green);data[offset+2]=255*clamp(blue);
  }
  const sharpness=values.sharpness/100,vignette=values.vignette/100;
  if(!sharpness&&!vignette)return imageData;
  const base=sharpness?new Uint8ClampedArray(data):data,weights=[1,2,1];
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const offset=(y*width+x)*4;if(base[offset+3]===0)continue;
    let vignetteGain=1;
    if(vignette){
      const dx=(x-(width-1)/2)/Math.max(1,(width-1)/2),dy=(y-(height-1)/2)/Math.max(1,(height-1)/2);
      vignetteGain=1-vignette*.65*smooth((Math.sqrt((dx*dx+dy*dy)/2)-.25)/.75);
    }
    let redSum=0,greenSum=0,blueSum=0,totalWeight=0;
    if(sharpness){
      for(let ky=-1;ky<=1;ky++)for(let kx=-1;kx<=1;kx++){
        const sx=Math.max(0,Math.min(width-1,x+kx)),sy=Math.max(0,Math.min(height-1,y+ky)),sample=(sy*width+sx)*4;
        const weight=weights[kx+1]*weights[ky+1]*base[sample+3]/255;totalWeight+=weight;
        redSum+=base[sample]*weight;greenSum+=base[sample+1]*weight;blueSum+=base[sample+2]*weight;
      }
    }
    const redBlur=totalWeight?redSum/totalWeight:base[offset],greenBlur=totalWeight?greenSum/totalWeight:base[offset+1],blueBlur=totalWeight?blueSum/totalWeight:base[offset+2];
    const amount=sharpness>=0?-sharpness*1.5:-sharpness;
    data[offset]=(base[offset]+(redBlur-base[offset])*amount)*vignetteGain;
    data[offset+1]=(base[offset+1]+(greenBlur-base[offset+1])*amount)*vignetteGain;
    data[offset+2]=(base[offset+2]+(blueBlur-base[offset+2])*amount)*vignetteGain;
  }
  return imageData;
}

export function awiwPhotoFilter(imageData){return applyPhotoAdjustments(imageData,this?.getAttr?.(photoAdjustmentAttribute));}
awiwPhotoFilter.finetuneName=photoAdjustmentFilterName;

function ownedFilter(filter){return(filter?.finetuneName||filter?.name||filter)===photoAdjustmentFilterName;}

export function photoAdjustmentStatePatch(current,values,{record=true}={}){
  const finetunes=(Array.isArray(current?.finetunes)?current.finetunes:[]).filter(filter=>!ownedFilter(filter));
  return {finetunes:[...finetunes,awiwPhotoFilter],finetunesProps:{...current?.finetunesProps,[photoAdjustmentAttribute]:normalizePhotoAdjustments(values)},isDesignState:record};
}

// Native serialized restoration recognizes only its built-in filter names.
// The owner saves photoAdjustments separately, restores the native state below,
// then reattaches the local function after the editor is ready.
export function preparePhotoDesignState(state){
  if(!state||typeof state!=='object')return state;
  const result={...state,finetunes:(Array.isArray(state.finetunes)?state.finetunes:[]).filter(filter=>!ownedFilter(filter)),finetunesProps:{...state.finetunesProps}};
  delete result.finetunesProps[photoAdjustmentAttribute];delete result[photoAdjustmentAttribute];return result;
}

export function migratePhotoAdjustments(state,sidecar){
  return {designState:preparePhotoDesignState(state),photoAdjustments:photoAdjustmentsFromState(state,sidecar)};
}
