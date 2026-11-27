import {t} from './i18n.js';
import {renderIcon} from './icons.js';
import {composerHint} from './composer-hints.js';
import {videoUpscaleOutputSize} from './video-upscale-size.js';
import './locales/edit-video.js';

const tr=(key,values)=>t('editVideo.'+key,values);
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const names=value=>Array.isArray(value)?value.filter(name=>typeof name==='string'&&name.length<=1400):[];
export const videoEditUpscaleDefaults=Object.freeze({enabled:false,environmentId:'',engine:'seedvr2',scale:2,target:'2x',model:'',vae:'',quality:'ULTRA',strength:1});
export function videoEditUpscaleWithDefaults(value,catalog){
  const selection={...videoEditUpscaleDefaults,...value},engine=catalog?.engines?.find(item=>item.id===selection.engine);
  if(selection.engine==='seedvr2')selection.target='2x';
  if(!selection.model&&selection.engine==='seedvr2')selection.model=engine?.defaults?.model||'';
  if(!selection.vae&&selection.engine==='seedvr2')selection.vae=engine?.defaults?.vae||'';
  return selection;
}
export function videoEditUpscaleStatus(state){
  const selection={...videoEditUpscaleDefaults,...state?.draft?.upscale},source=state?.work?.source;
  const catalog=state?.upscaleCatalog,engine=catalog?.engines?.find(item=>item.id===selection.engine);
  const width=state?.draft?.canvas?.width||Math.floor((source?.width||0)/2)*2,height=state?.draft?.canvas?.height||Math.floor((source?.height||0)/2)*2;
  const rtx=selection.engine==='rtx-vsr',fourK=selection.target==='4k';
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
  const fps=state?.draft?.output?.fps||source?.fps,limits=engine?.limits||{},targetModes=limits.targetModes||engine?.targetModes||['2x'];
  if(!reason&&(!targetModes.includes(selection.target)||fourK&&!rtx))reason=tr('upscaleTargetUnavailable');
  if(!reason&&fourK&&(factor<1||factor>4))reason=tr('upscale4kScale');
  if(!reason&&width*height>4194304)reason=tr('upscaleInputLimit');
  if(!reason&&(!width||!height||!limits.scales?.includes(2)||shape.width>limits.maxSide||shape.height>limits.maxSide||shape.width*shape.height>limits.maxPixels||!Number.isFinite(fps)||fps<=0||fps>limits.maxFps))reason=tr('upscaleLimit');
  if(!reason&&rtx&&!fourK&&(shape.width%8||shape.height%8))reason=tr('upscaleAlign');
  const trim=state?.draft?.trim||{},range=Math.max(0,Math.min(trim.end??source?.duration??0,source?.duration??0)-(trim.start||0));
  const seconds=Math.min(state?.previewDuration??5,30,Math.max(0,range-Math.max(0,Math.min(state?.previewStart||0,range-.01))));
  const checkRange=duration=>{
    const frames=Math.max(1,Math.round(duration*fps)),perFrame=3*4*(width*height+4*shape.width*shape.height);
    // SeedVR2 runs long ranges in overlapping windows (4n+1 frames) that each fit the budget.
    const fit=Number.isFinite(limits.maxWorkingBytes)?Math.floor(limits.maxWorkingBytes/perFrame):frames,span=limits.windowOverlap?(fit>=5?Math.floor((fit-1)/4)*4+1:0):frames;
    const held=rtx?1:limits.windowOverlap?Math.min(frames,span):frames,workingBytes=held*perFrame,tooSmall=!rtx&&limits.windowOverlap&&span<frames&&span<(limits.minWindowFrames||17);
    return reason||!Number.isFinite(duration)||duration<=0||Number.isFinite(limits.maxDuration)&&duration>limits.maxDuration
      ||Number.isFinite(limits.maxFrames)&&frames>limits.maxFrames||tooSmall||Number.isFinite(limits.maxWorkingBytes)&&workingBytes>limits.maxWorkingBytes?reason||tr('upscaleLimit'):'';
  };
  const previewIssue=checkRange(seconds),exportIssue=checkRange(range),fullIssue=checkRange(source?.duration);
  const engineReady=Boolean(source?.id&&selection.environmentId&&state.upscaleEnvironmentId===selection.environmentId&&!state.upscaleLoading&&!state.upscaleError&&engine?.ready);
  return {selection,engine,shape,ready:!reason,engineReady,reason,previewReady:!previewIssue,previewReason:previewIssue,exportReady:!exportIssue,exportReason:exportIssue,fullExportReady:!fullIssue,fullExportReason:fullIssue,range};
}
export function renderEditVideoUpscale(state){
  const {selection,engine,shape,engineReady,reason,previewReady,previewReason}=videoEditUpscaleStatus(state);
  const busy=state.loading||state.importing||state.saving||state.conflict||state.admitting||['queued','running','stopping'].includes(state.job?.status),disabled=busy?' disabled':'';
  const field=(name,label,value,options)=>`<label class="ev-upscale-field"><span>${esc(label)}</span><select data-ev-field="upscale.${name}"${disabled}>${options.map(option=>`<option value="${esc(option.value??option)}"${(option.value??option)===value?' selected':''}>${esc(option.label??option)}</option>`).join('')}</select></label>`;
  const engines=state.upscaleCatalog?.engines||[],seed=engines.find(item=>item.id==='seedvr2');
  const limits=engine?.limits||{},side=Number.isSafeInteger(limits.maxSide)&&limits.maxSide>0?limits.maxSide:0,pixels=Number.isSafeInteger(limits.maxPixels)&&limits.maxPixels>0?limits.maxPixels:0;
  const limitBadge=selection.engine==='seedvr2'&&side&&pixels?`<span class="ev-upscale-limit" title="${esc(tr('upscaleLimitHint',{side,pixels:pixels.toLocaleString()}))}">${esc(tr('upscaleLimitLabel',{side}))} · ${(pixels/1000000).toFixed(1)}MP</span>`:'';
  const environments=(state.upscaleEnvironments||[]).filter(item=>item&&typeof item.id==='string'&&typeof item.name==='string');
  const environmentOptions=[{value:'',label:tr('upscaleEnvironment')},...environments.map(item=>({value:item.id,label:item.name}))];
  if(selection.environmentId&&!environments.some(item=>item.id===selection.environmentId))environmentOptions.push({value:selection.environmentId,label:selection.environmentId+' · '+tr('upscaleUnavailable')});
  const environmentControl=field('environmentId',tr('upscaleEnvironmentLabel'),selection.environmentId,environmentOptions);
  const engineControl=`<div class="ev-upscale-engines" role="group" aria-label="${esc(tr('upscaleEngine'))}">${[['seedvr2','SeedVR2'],['rtx-vsr','RTX VSR']].map(([key,label])=>`<button class="button" type="button" data-ev-action="upscale-engine" data-ev-engine="${key}" aria-pressed="${selection.engine===key}"${disabled}>${label}</button>`).join('')}</div>`;
  const outputControl=`<select data-ev-field="upscale.target" aria-label="${esc(tr('upscaleScale'))}"${disabled}><option value="2x"${selection.target==='2x'?' selected':''}>2X</option>${selection.engine==='rtx-vsr'?`<option value="4k"${selection.target==='4k'?' selected':''}${!(engine?.limits?.targetModes||engine?.targetModes||[]).includes('4k')?' disabled':''}>4K</option>`:''}</select>`;
  const options=selection.engine==='seedvr2'
    ? field('model',tr('upscaleModel'),selection.model,[...new Set([selection.model,...names(seed?.models)])].filter(Boolean))+field('vae',tr('upscaleVae'),selection.vae,[...new Set([selection.vae,...names(seed?.vaes)])].filter(Boolean))
    : field('quality',tr('upscaleRtxQuality'),selection.quality,[...new Set([selection.quality,...names(engine?.qualities)])].filter(Boolean))+`<label class="ev-upscale-field"><span>${esc(tr('upscaleStrength'))} <output>${Math.round(selection.strength*100)}%</output></span><input type="range" min="0" max="1" step="0.05" data-ev-field="upscale.strength" value="${selection.strength}"${disabled}></label>`;
  return `<section class="ev-upscale-controls" data-ev-section="upscale"><header><h3>${esc(tr('upscale'))}</h3><label class="ev-toggle ev-switch"><input type="checkbox" data-ev-field="upscale.enabled"${selection.enabled?' checked':''} aria-label="${esc(tr('upscale'))}"${disabled}><span class="ev-switch-track" aria-hidden="true"></span></label></header><p class="ev-upscale-help">${esc(tr('upscaleHelp'))}</p>${environmentControl}${engineControl}<div class="ev-upscale-scale"><span>${esc(tr('upscaleScale'))}</span>${outputControl}${limitBadge}<button class="button composer-control-bare" type="button" data-ev-action="upscale-refresh" title="${esc(tr('refresh'))}" aria-label="${esc(tr('refresh'))}"${disabled}>${renderIcon('refresh-cw',{size:16})}</button></div><div class="ev-upscale-dimensions"><div><small>${shape.inputWidth||'—'} × ${shape.inputHeight||'—'} →</small><strong>${shape.width||'—'} × ${shape.height||'—'}</strong>${selection.target==='4k'?`<small>${esc(tr('upscale4kFit'))}</small>`:''}</div><span class="ev-upscale-readiness${engineReady?' is-ready':''}" role="status">${esc(engineReady?tr('upscaleReady'):state.upscaleLoading?tr('upscaleChecking'):tr('upscaleUnavailable'))}</span></div>${reason?`<p class="ev-upscale-issue" role="status">${esc(reason)}</p>`:''}<details class="ev-upscale-advanced"><summary>${esc(tr('upscaleAdvanced'))}</summary>${options}</details>${!engineReady?`<button class="button" type="button" data-ev-action="upscale-hub">${esc(tr('upscaleHub'))}</button>`:''}<button class="button ev-upscale-preview" type="button" data-ev-action="upscale-preview"${busy||!previewReady?' disabled':''}${previewReason?` title="${esc(previewReason)}"`:''}>${esc(tr('upscalePreview'))}</button></section>`;
}

export function renderEditVideoUpscaleActions(state){
  const {exportReady,exportReason,fullExportReady,fullExportReason,range}=videoEditUpscaleStatus(state);
  const busy=state.loading||state.importing||state.saving||state.conflict||state.admitting||['queued','running','stopping'].includes(state.job?.status);
  const partial=(state.draft?.trim?.start||0)>0||(state.draft?.trim?.end??state.work?.source?.duration)<state.work?.source?.duration;
  const outputAction=(action,label,seconds,ready,issue,primary=false)=>`<button class="button${primary?' primary':''}" type="button" data-ev-action="${action}"${busy||!ready?' disabled':''}${issue?` title="${esc(issue)}"`:''}>${esc(label)}<small>${Number.isFinite(seconds)?esc(tr('upscaleSeconds',{seconds:Math.round(seconds*100)/100})):''}</small></button>`;
  return (partial?outputAction('upscale-selection',tr('upscaleSelection'),range,exportReady,exportReason):'')+outputAction('upscale-full',tr('upscaleFull'),state.work?.source?.duration,fullExportReady,fullExportReason,true);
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
      if(!value||!Array.isArray(value.engines)||value.engines.some(item=>!item||!['seedvr2','rtx-vsr'].includes(item.id)||typeof item.ready!=='boolean'))throw new Error(tr('upscaleUnavailable'));
      state={...state,catalog:value};return value;
    }catch(error){if(!disposed&&own===epoch&&!signal.aborted)state={...state,error:error.message||tr('upscaleUnavailable')};return null;}
    finally{if(!disposed&&own===epoch&&!signal.aborted){state={...state,loading:false};emit();}}
  }
  return {load,state:()=>({...state}),invalidate(){epoch++;controller?.abort();controller=null;state={catalog:null,loading:false,error:'',environmentId:''};emit();},destroy(){disposed=true;epoch++;controller?.abort();controller=null;}};
}
