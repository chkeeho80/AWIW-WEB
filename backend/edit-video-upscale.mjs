import {VIDEO_UPSCALE_LIMITS,estimateVideoUpscaleWorkingBytes} from './comfy-video-upscale-workflow.mjs';

const fail=message=>Object.assign(new Error(message),{statusCode:400,code:'video_edit_upscale_invalid'});
export const VIDEO_EDIT_UPSCALE_DEFAULTS=Object.freeze({enabled:false,environmentId:'',engine:'seedvr2',scale:2,model:'',vae:'',quality:'ULTRA',strength:1});
export function normalizeVideoEditUpscale(value){
  if(value===undefined)return {...VIDEO_EDIT_UPSCALE_DEFAULTS};
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!Object.hasOwn(VIDEO_EDIT_UPSCALE_DEFAULTS,key)))throw fail('Choose supported video upscale settings.');
  const next={...VIDEO_EDIT_UPSCALE_DEFAULTS,...value};
  if(typeof next.enabled!=='boolean'||typeof next.environmentId!=='string'||next.environmentId&&!/^[A-Za-z0-9_-]{1,200}$/.test(next.environmentId)
    ||!['seedvr2','rtx-vsr'].includes(next.engine)||next.scale!==2||!['ULTRA','HIGHBITRATE_ULTRA'].includes(next.quality)
    ||typeof next.strength!=='number'||!Number.isFinite(next.strength)||next.strength<0||next.strength>1
    ||[next.model,next.vae].some(name=>typeof name!=='string'||name.length>1400||/[\x00-\x1f]/.test(name)))throw fail('Choose a supported 2× engine, environment and model selection.');
  return next;
}
export const videoEditUpscaleSelection=value=>value.engine==='rtx-vsr'
  ? {engine:value.engine,scale:2,quality:value.quality,strength:value.strength}
  : {engine:value.engine,scale:2,model:value.model,vae:value.vae};

// Exact edited-pixel dimensions, not the imported source size: contain/crop,
// titles, captions and audio are rendered before this restoration stage.
export function videoEditUpscaleGeometry(settings,source,{mode='export',start=0,duration=5}={}){
  const width=settings.canvas.width||Math.floor(source.width/2)*2,height=settings.canvas.height||Math.floor(source.height/2)*2;
  const range=Math.min(settings.trim.end??source.duration,source.duration)-settings.trim.start;
  const seconds=mode==='preview'?Math.min(duration,30,range-Math.max(0,Math.min(start,range-.01))):range;
  const fps=settings.output.fps||source.fps,frames=Math.max(1,Math.round(seconds*fps));
  return {sourceWidth:width,sourceHeight:height,width:width*2,height:height*2,fps,frames,duration:frames/fps,
    workingBytes:estimateVideoUpscaleWorkingBytes({sourceWidth:width,sourceHeight:height,width:width*2,height:height*2,frames})};
}
export function validateVideoEditUpscaleGeometry(settings,source,options){
  const result=videoEditUpscaleGeometry(settings,source,options),limits=VIDEO_UPSCALE_LIMITS;
  if(![result.sourceWidth,result.sourceHeight,result.width,result.height,result.frames].every(Number.isSafeInteger)||result.sourceWidth<2||result.sourceHeight<2
    ||result.width>limits.maxSide||result.height>limits.maxSide||result.width*result.height>limits.maxPixels
    ||!Number.isFinite(result.fps)||result.fps<=0||result.fps>limits.maxFps||result.frames>limits.maxFrames||!Number.isFinite(result.duration)||result.duration<=0||result.duration>limits.maxDuration
    ||!Number.isSafeInteger(result.workingBytes)||result.workingBytes>limits.maxWorkingBytes)throw fail('This edited size or range exceeds the shared video upscale limits. Choose a smaller frame or shorter preview; the video is not reduced silently.');
  if(settings.upscale.engine==='rtx-vsr'&&(result.width%8||result.height%8))throw fail('RTX VSR output dimensions must be divisible by 8. Choose compatible edited dimensions; they are not rounded silently.');
  return result;
}
