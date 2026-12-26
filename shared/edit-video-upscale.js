import {videoEditUpscaleDefaults} from './edit-video-defaults.js';
import {t} from './i18n.js';
import {composerHint} from './composer-hints.js';
import {videoUpscaleOutputSize} from './video-upscale-size.js';
import './locales/edit-video.js';

const tr=(key,values)=>t('editVideo.'+key,values);
const names=value=>Array.isArray(value)?value.filter(name=>typeof name==='string'&&name.length<=1400):[];
export {videoEditUpscaleDefaults};
export function videoEditUpscaleWithDefaults(value,catalog){
  const selection={...videoEditUpscaleDefaults,...value},engine=catalog?.engines?.find(item=>item.id===selection.engine);
  if(selection.engine==='seedvr2')selection.target='2x';
  if(!selection.model&&selection.engine==='seedvr2')selection.model=engine?.defaults?.model||'';
  if(!selection.vae&&selection.engine==='seedvr2')selection.vae=engine?.defaults?.vae||'';
  return selection;
}
export function videoEditUpscaleStatus(state){
  const selected=state?.draft?.upscale,source=state?.work?.source;
  const selection=!selected?.enabled&&state?.environment?
    videoEditUpscaleWithDefaults({...selected,environmentId:selected?.environmentId||state.environment},state.upscaleCatalog):
    {...videoEditUpscaleDefaults,...selected};
  const catalog=state?.upscaleCatalog,engine=catalog?.engines?.find(item=>item.id===selection.engine);
  const width=state?.draft?.canvas?.width||Math.floor((source?.width||0)/2)*2,height=state?.draft?.canvas?.height||Math.floor((source?.height||0)/2)*2;
  const rtx=selection.engine==='rtx-vsr',streams=selection.engine!=='seedvr2',fourK=selection.target==='4k';
  const shape={...videoUpscaleOutputSize({width,height},selection.target),inputWidth:width,inputHeight:height};
  const factor=Math.min(shape.width/width,shape.height/height);
  let reason='';
  if(!source?.id)reason=tr('chooseSource');
  else if(!selection.environmentId)reason=tr('upscaleEnvironment');
  else if(Array.isArray(state.upscaleEnvironments)&&!state.upscaleEnvironments.some(item=>item.id===selection.environmentId))reason=tr('upscaleEnvironment');
  else if(state.upscaleLoading)reason=tr('upscaleChecking');
  else if(state.upscaleError)reason=state.upscaleError;
  else if(state.upscaleEnvironmentId!==selection.environmentId||!engine?.ready)reason=composerHint(engine)||tr('upscaleUnavailable');
  else if(selection.engine==='seedvr2'&&(!names(engine.models).includes(selection.model)||!names(engine.vaes).includes(selection.vae)))reason=tr('upscaleModels');
  else if(selection.engine==='rtx-vsr'&&(!names(engine.qualities).includes(selection.quality)||!Number.isFinite(selection.strength)||selection.strength<0||selection.strength>1))reason=tr('upscaleUnavailable');
  else if([selection.strength,selection.detail].some(value=>!Number.isFinite(value)||value<0||value>1))reason=tr('upscaleUnavailable');
  const fps=state?.draft?.output?.fps||source?.fps,limits=engine?.limits||{},targetModes=limits.targetModes||engine?.targetModes||['2x'];
  if(!reason&&(!targetModes.includes(selection.target)||fourK&&!streams))reason=tr('upscaleTargetUnavailable');
  if(!reason&&fourK&&(factor<1||factor>4))reason=tr('upscale4kScale');
  // Only the 4× model of RelayVSR enlarges more than twice.
  const needsFour=!reason&&selection.engine==='relayvsr'&&factor>limits.maxScale;
  if(needsFour)reason=composerHint({reasonCode:'videoUpscaleRelayFour'});
  if(!reason&&width*height>4194304)reason=tr('upscaleInputLimit');
  if(!reason&&(!width||!height||!limits.scales?.includes(2)||shape.width>limits.maxSide||shape.height>limits.maxSide||shape.width*shape.height>limits.maxPixels||!Number.isFinite(fps)||fps<=0||fps>limits.maxFps))reason=tr('upscaleLimit');
  if(!reason&&rtx&&!fourK&&(shape.width%8||shape.height%8))reason=tr('upscaleAlign');
  const trim=state?.draft?.trim||{},range=Math.max(0,Math.min(trim.end??source?.duration??0,source?.duration??0)-(trim.start||0));
  const seconds=Math.min(state?.previewDuration??5,30,Math.max(0,range-Math.max(0,Math.min(state?.previewStart||0,range-.01))));
  const checkRange=duration=>{
    const frames=Math.max(1,Math.round(duration*fps)),perFrame=3*4*(width*height+4*shape.width*shape.height);
    // SeedVR2 runs long ranges in overlapping windows (4n+1 frames) that each fit the budget.
    const fit=Number.isFinite(limits.maxWorkingBytes)?Math.floor(limits.maxWorkingBytes/perFrame):frames,span=limits.windowOverlap?(fit>=5?Math.floor((fit-1)/4)*4+1:0):frames;
    const held=streams?1:limits.windowOverlap?Math.min(frames,span):frames,workingBytes=held*perFrame,tooSmall=!streams&&limits.windowOverlap&&span<frames&&span<(limits.minWindowFrames||17);
    return reason||!Number.isFinite(duration)||duration<=0||Number.isFinite(limits.maxDuration)&&duration>limits.maxDuration
      ||Number.isFinite(limits.maxFrames)&&frames>limits.maxFrames||tooSmall||Number.isFinite(limits.maxWorkingBytes)&&workingBytes>limits.maxWorkingBytes?reason||tr('upscaleLimit'):'';
  };
  const previewIssue=checkRange(seconds),exportIssue=checkRange(range),fullIssue=checkRange(source?.duration);
  const engineReady=Boolean(source?.id&&selection.environmentId&&state.upscaleEnvironmentId===selection.environmentId&&!state.upscaleLoading&&!state.upscaleError&&engine?.ready);
  return {selection,engine,shape,factor,needsFour,ready:!reason,engineReady,reason,previewReady:!previewIssue,previewReason:previewIssue,exportReady:!exportIssue,exportReason:exportIssue,fullExportReady:!fullIssue,fullExportReason:fullIssue,range};
}


// Catalog reads never start installation, restart Comfy or run a generation.
// A source/work switch invalidates the caller's UI through root ownership; this
// helper additionally rejects late replies from a different environment.
export function createEditVideoUpscale({fetcher=(...args)=>fetch(...args),onStatus=()=>{}}={}){
  let epoch=0,controller=null,disposed=false;
  let state={catalog:null,loading:false,error:'',environmentId:''};
  const emit=()=>onStatus({...state});
  async function load(environmentId){
    if(disposed)return null;
    const own=++epoch;controller?.abort();controller=new AbortController();const signal=controller.signal;
    state={catalog:null,loading:Boolean(environmentId),error:'',environmentId:environmentId||''};emit();
    if(!environmentId)return null;
    try{
      const response=await fetcher(`/api/comfy/environments/${encodeURIComponent(environmentId)}/video/upscale/catalog`,{signal});const value=await response.json();
      if(disposed||own!==epoch||signal.aborted)return null;
      if(!response.ok)throw new Error(composerHint(value?.error,'message')||tr('upscaleUnavailable'));
      if(!value||!Array.isArray(value.engines)||value.engines.some(item=>!item||!['relayvsr','seedvr2','rtx-vsr'].includes(item.id)||typeof item.ready!=='boolean'))throw new Error(tr('upscaleUnavailable'));
      state={...state,catalog:value};return value;
    }catch(error){if(!disposed&&own===epoch&&!signal.aborted)state={...state,error:error.message||tr('upscaleUnavailable')};return null;}
    finally{if(!disposed&&own===epoch&&!signal.aborted){state={...state,loading:false};emit();}}
  }
  return {load,state:()=>({...state}),invalidate(){epoch++;controller?.abort();controller=null;state={catalog:null,loading:false,error:'',environmentId:''};emit();},destroy(){disposed=true;epoch++;controller?.abort();controller=null;}};
}
