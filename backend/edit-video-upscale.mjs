import {videoEditUpscaleDefaults as VIDEO_EDIT_UPSCALE_DEFAULTS} from '../shared/edit-video-defaults.js';
import {videoUpscaleGeometry} from './comfy-video-upscale-workflow.mjs';
import { fail as appFail } from './app-error.mjs';

const fail = message => appFail(400, message, 'video_edit_upscale_invalid');
export {VIDEO_EDIT_UPSCALE_DEFAULTS};
export function normalizeVideoEditUpscale(value){
  if(value===undefined)return {...VIDEO_EDIT_UPSCALE_DEFAULTS};
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!Object.hasOwn(VIDEO_EDIT_UPSCALE_DEFAULTS,key)))throw fail('Choose supported video upscale settings.');
  const next={...VIDEO_EDIT_UPSCALE_DEFAULTS,...value};
  if(typeof next.enabled!=='boolean'||typeof next.environmentId!=='string'||next.environmentId&&!/^[A-Za-z0-9_-]{1,200}$/.test(next.environmentId)
    ||!['relayvsr','seedvr2','rtx-vsr'].includes(next.engine)||next.scale!==2||!['2x','4k'].includes(next.target)||next.engine==='seedvr2'&&next.target!=='2x'||!['ULTRA','HIGHBITRATE_ULTRA'].includes(next.quality)
    ||[next.strength,next.detail].some(amount=>typeof amount!=='number'||!Number.isFinite(amount)||amount<0||amount>1)
    ||[next.model,next.vae].some(name=>typeof name!=='string'||name.length>1400||/[\x00-\x1f]/.test(name)))throw fail('Choose supported upscale output, engine, environment and model settings. SeedVR2 supports 2×; 4K requires RelayVSR or RTX VSR.');
  return next;
}
export const videoEditUpscaleSelection=value=>value.engine==='rtx-vsr'
  ? {engine:value.engine,scale:2,target:value.target||'2x',quality:value.quality,strength:value.strength}
  : value.engine==='relayvsr'?{engine:value.engine,scale:2,target:value.target||'2x',detail:value.detail}
  : {engine:value.engine,scale:2,target:'2x',model:value.model,vae:value.vae};

// Exact edited-pixel dimensions, not the imported source size: contain/crop,
// titles, captions and audio are rendered before this restoration stage.
export function videoEditUpscaleGeometry(settings,source,{mode='export',start=0,duration=5}={}){
  const width=settings.canvas.width||Math.floor(source.width/2)*2,height=settings.canvas.height||Math.floor(source.height/2)*2;
  const range=Math.min(settings.trim.end??source.duration,source.duration)-settings.trim.start;
  const seconds=mode==='preview'?Math.min(duration,30,range-Math.max(0,Math.min(start,range-.01))):range;
  const fps=settings.output.fps||source.fps,frames=Math.max(1,Math.round(seconds*fps));
  return videoUpscaleGeometry({sourceWidth:width,sourceHeight:height,fps,frames,engine:settings.upscale.engine,target:settings.upscale.target||'2x'});
}
export function validateVideoEditUpscaleGeometry(settings,source,options){
  return videoEditUpscaleGeometry(settings,source,options);
}
