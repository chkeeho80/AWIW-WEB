import {html,nothing} from 'lit';
import {koEn as tr,t} from '../../../shared/i18n.js';
import '../../../shared/locales/edit-video-stage.js';
import {RATIOS,RATIO_NAMES,ratioOf,COLORS,changeVideoEditCaption,videoEditCaptionCues,
 videoEditSeconds as f,videoEditFingerprint as fingerprint} from '../../../shared/edit-video-state.js';
import {readVideoCaptions,VIDEO_EDIT_LIMITS} from '../../../shared/edit-video-captions.js';
import {videoEditUpscaleWithDefaults as upscale,videoEditUpscaleStatus} from '../../../shared/edit-video-upscale.js';
import {signaturePlacement,signatureDefaults} from '../../../shared/signature-shape.js';
import {signaturePanel} from '../../parts/edit/signature.js';
import {modelHubTarget} from '../../../shared/model-hub-address.js';
import {environmentForNewWork} from '../../../shared/composer-execution-environment.js';

export const say=(key,values)=>t('editVideoStage.'+key,values);
const word=(title,click,held=false,value='',disabled=false)=>html`<button .disabled=${disabled} aria-pressed=${held} @click=${click}>${title} <em>${value}</em></button>`;
const number=(label,value,min,max,input,step=1)=>html`<label>${label}
  <input type="number" min=${min} max=${max} step=${step} .value=${String(value)}
    @input=${e=>{if(e.target.value&&e.target.validity.valid)input(e.target.valueAsNumber)}}
    @change=${e=>{e.target.value=String(value)}}></label>`;
const colour=(key,value,input)=>html`<label>${say(key)} <input type="color" .value=${value} @input=${e=>input(e.target.value.toUpperCase())}></label>`;
const note=key=>html`<p>${say(key)}</p>`;
export function changedTool(w,key){
  const d=w.draft,changed=k=>fingerprint(d[k])!==fingerprint(w.capabilities.defaults[k]);
  return {source:changed('trim'),frame:changed('canvas')||changed('crop'),captions:d.subtitles.enabled&&!!d.subtitles.srt,
    color:changed('color'),audio:changed('audio')||!!d.sound,text:d.watermark.enabled,upscale:d.upscale.enabled}[key];
}
export function stampState(w){
  const m=w.draft.watermark,s=m.signature;
  return m.enabled&&m.type==='signature'&&s?{...signatureDefaults(),...s,id:s.signatureId,anchor:s.anchor??null,
    size:Math.round(s.width*100),opacity:Math.round(s.opacity*100)}:null;
}
export function putStamp(w,value){
  const m=w.draft.watermark,placement=signaturePlacement(value);
  if(placement||m.type==='signature')w.set('watermark',{...m,enabled:!!placement,type:'signature',signature:placement},'signature');
}
export function outputSize(shape,enabled){
  return enabled?shape.width+' × '+shape.height:shape.inputWidth+' × '+shape.inputHeight;
}
export function summary({w,stage,sound}){
  // While something is dragged the big number follows the hand.
  const d=stage.draft,s=w.work.source,u=videoEditUpscaleStatus(w).shape,ratio=ratioOf(d.canvas);
  const big=(a,b,c='')=>html`<strong class=${/^[\d\s+.,:%—-]+$/.test(String(a))?'digits':'word'}>${a}</strong>${b}<small>${c}</small>`;
  const a=d.trim.start,b=d.trim.end??s.duration;
  switch(w.panel){
    case 'source':return big(f(b-a),say('lead_trim'),say('lead_trimOf',{a:f(a),b:f(b),d:f(s.duration)}));
    case 'frame':return big(RATIO_NAMES[ratio]||say('ratio_'+ratio),say('lead_frame'),u.inputWidth+' × '+u.inputHeight);
    case 'captions':return big(videoEditCaptionCues(d.subtitles.srt).length,say('lead_captions'));
    case 'audio':
      if(sound.rec)return big(f(sound.rec.at===null?stage.time:Math.max(0,sound.rec.at)),say('soundFrom'),say('recording'));
      if(d.sound&&stage.drag?.axis==='y')return big(d.sound.gainDb,'dB',sound.name());
      if(d.sound&&stage.drag?.field==='sound'&&d.sound.end!==w.draft.sound?.end)return big(f(sound.end()),say('soundTo'),sound.name());
      if(d.sound&&stage.drag?.field!=='audio')return big(f(d.sound.at),say('soundFrom'),sound.name());
      return !s.hasAudio||d.audio.muted?big(say(s.hasAudio?'muted':'none'),say('lead_audioOff')):big(d.audio.gainDb,'dB');
    case 'color':return big(Math.round(COLORS[w.color].show(d.color[w.color])),say(w.color));
    case 'text':return big(stampState(w)?stampState(w).opacity+'%':say('none'),say('lead_mark'));
    case 'upscale':return big(say(d.upscale.enabled?d.upscale.target==='4k'?'k4':'x2':'asIs'),say('lead_up'),outputSize(u,d.upscale.enabled));
  }
}
export function setSrt(w,srt,index=-1,group='srt'){
  const cues=readVideoCaptions(srt,()=>Error(tr('SRT 자막의 시작·끝 시간, 순서와 내용을 확인해 주세요.','Check the SRT cue times, order and text.')));
  if(/[\x00-\x08\x0b\x0c\x0e-\x1f]/u.test(srt))throw Error(t('editVideo.srtLimit'));
  if(srt.length>VIDEO_EDIT_LIMITS.srtCharacters||!cues.length&&group==='srt')throw Error(t('editVideo.srtLimit'));
  w.selected=index;
  w.set('subtitles',{...w.draft.subtitles,srt,enabled:!!cues.length},group);
}
function captions(v,w){
  const s=w.draft.subtitles,list=videoEditCaptionCues(s.srt);
  const change=(i,next,key)=>w.run(()=>{
    const result=changeVideoEditCaption(s.srt,i,next);
    if(result===null)throw Error(tr('자막 내용과 시작·끝 시간을 확인해 주세요.','Check cue text and times.'));
    const index=next?videoEditCaptionCues(result).findIndex(c=>Math.abs(c.start-next.start)<.00051&&c.text===next.text.trim()):-1;
    setSrt(w,result,index,'cue-'+key+'-'+i);
  });
  const add=()=>{
    const start=Math.max(0,Math.min(Math.round(v.time*10)/10,w.work.source.duration-.2));
    change(-1,{start,end:Math.min(w.work.source.duration,start+2),text:say('capPlaceholder')},'new');
    void v.updateComplete.then(()=>v.root.querySelector('.panel textarea')?.select());
  };
  return html`${note('capHelp')}
    ${list.map((cue,i)=>html`${word(f(cue.start)+' – '+f(cue.end)+'  '+cue.text,()=>v.selectCue(i),w.selected===i)}
      ${w.selected===i?html`<textarea rows="3" maxlength="1000" .value=${cue.text}
        @input=${e=>{if(e.target.value.trim())change(i,{...cue,text:e.target.value},'text')}}
        @blur=${e=>{e.target.value=videoEditCaptionCues(w.draft.subtitles.srt)[i]?.text||''}}></textarea>
        ${number(say('capStart'),cue.start,0,3600,start=>change(i,{...cue,start},'start'),.001)}
        ${number(say('capEnd'),cue.end,0,3600,end=>change(i,{...cue,end},'end'),.001)}
        ${word(say('capDelete'),()=>change(i,null,'remove'))}`:nothing}`)}
    ${word(say('capNew'),add)}
    ${list.length?html`${number(say('capSize'),s.fontSize,8,256,n=>w.patch('subtitles','fontSize',n))}
      ${colour('capColor',s.color,c=>w.patch('subtitles','color',c))}
      ${number(tr('외곽선','Outline'),s.outline,0,8,n=>w.patch('subtitles','outline',n))}
      ${s.position?word(say('capCenter'),()=>w.patch('subtitles','position',null)):nothing}`:nothing}
    ${word(say('capSrt'),()=>v.file('srt'))}`;
}
/** Fetching NVIDIA's own parts for RTX VSR: about 440 MB under their terms, so it is asked for by name. */
function rtxSetup(w,engine,environmentId){
  if(!engine||engine.hardware?.status==='unsupported'||engine.reasonCode==='videoUpscaleRtxHardware')return nothing;
  const state=w.rtx?.environmentId===environmentId?w.rtx:null,info=state?.info,running=info?.status==='running';
  if(!info)return word(say('rtxSetup'),()=>w.run(()=>w.rtxSetup()),false,'',!!state?.reading);
  const error=typeof info.error==='string'?info.error:info.error?.message;
  return html`<small role="status">${error||(running?say('rtxRunning'):info.installed?say(info.requiresRestart?'rtxRestart':'rtxInstalled'):info.message)}</small>
    ${info.canPrepare&&!info.installed&&!running?html`<p>${say('rtxReview',{mb:Math.ceil(Number(info.downloadBytes)/1e6)||436})}
      <a href="https://pypi.org/project/nvidia-vfx/0.2.0.0/#description" target="_blank" rel="noopener noreferrer">${say('rtxTerms')}</a></p>
      ${word(say('rtxPrepare'),()=>w.run(()=>w.rtxSetup(true)),false,'',!!state.reading)}`:nothing}
    ${info.requiresRestart?word(say('rtxLauncher'),()=>w.ctx.launcher?.()):nothing}`;
}
function scale(v,w){
  const status=videoEditUpscaleStatus(w),{engine,selection:u,shape}=status;
  const engines=w.upscaleCatalog?.engines||[],rtx=engines.find(e=>e.id==='rtx-vsr');
  const can4k=(rtx?.limits?.targetModes||rtx?.targetModes||[]).includes('4k');
  const choose=patch=>{
    const next=upscale({...u,environmentId:u.environmentId||w.environment,...patch},w.upscaleCatalog);
    w.set('upscale',next,'upscale-'+Object.keys(patch)[0]);
    if(next.environmentId!==w.upscaleEnvironmentId)void w.catalog();
  };
  const select=(label,key,list)=>html`<label>${say(label)}
    <select @change=${e=>choose({[key]:e.target.value})}>
      ${(list||[]).map(a=>html`<option .selected=${(a.id||a)===(u[key]||w.environment)} value=${a.id||a}>${a.name||a}</option>`)}
    </select></label>`;
  const hub=()=>{
    const environmentId=u.environmentId||w.environment||'',returnTo='edit/video';
    w.ctx.navigate?.('comfy',u.engine==='seedvr2'?modelHubTarget({environmentId,bundleId:'seedvr2',returnTo}):
      'workspace?'+new URLSearchParams({setup:'nodes',environmentId,returnTo}));
  };
  return html`${note('upHelp')}
    <div class="line">${word(say('asIs'),()=>choose({enabled:false}),!u.enabled)}
    ${word('2×',()=>choose({target:'2x',enabled:true}),u.enabled&&u.target==='2x')}
    ${word('4K',()=>choose({target:'4k',enabled:true,engine:'rtx-vsr'}),u.enabled&&u.target==='4k','',!can4k)}</div>
    <div class="line">${['seedvr2','rtx-vsr'].map(engine=>word(engine==='seedvr2'?'SeedVR2':'RTX VSR',()=>choose({engine}),u.engine===engine))}</div>
    <small>${outputSize(shape,false)}${u.enabled?' → '+outputSize(shape,true):''}</small>
    ${note('k4Only')}
    ${note(u.engine==='seedvr2'?'upSlow':'upFast')}
    <small>${status.reason||status.exportReason}</small>
    ${!status.engineReady&&!w.upscaleLoading?html`${word(say(u.engine==='seedvr2'?'upHub':'upNodes'),hub)}${u.engine==='rtx-vsr'?rtxSetup(w,engine,u.environmentId||w.environment):nothing}`:nothing}
    ${word(tr('다시 확인','Refresh'),()=>{w.envPromise=null;void w.catalog()})}
    ${word(say('upPreview',{n:v.seconds}),()=>{choose({enabled:true});v.renderJob('preview')},false,'',!status.previewReady||w.output.busy)}
    ${word(say(w.more?'upLess':'upMore'),()=>{w.more=!w.more;w.paint()})}
    ${w.more?html`${select('upEnv','environmentId',w.upscaleEnvironments)}
      ${u.engine==='seedvr2'?html`${select('upModel','model',engine?.models)}${select('upVae','vae',engine?.vaes)}`:
      html`${select('upQuality','quality',engine?.qualities)}
        ${number(say('upStrength')+' %',Math.round(u.strength*100),0,100,n=>choose({strength:n/100}),5)}`}`:nothing}`;
}
function audio(v,w){
  const {sound}=v,s=w.work.source,d=w.draft,added=d.sound,rec=sound.rec;
  const head=(key,tone)=>html`<h3 data-tone=${tone||nothing}>${say(key)}</h3>`;
  const patch=(key,value)=>w.patch('sound',key,value);
  if(rec)return html`${head('recording','rose')}${note(rec.at===null?'recordOpening':'recordHelp')}
    ${rec.at===null?nothing:word(say('recordStop'),()=>sound.finish())}`;
  const ways=html`${word(say('soundLibrary'),()=>w.run(()=>sound.choose()))}
    ${word(say('fromFile'),()=>v.file('sound'))}
    ${word(say('record'),()=>sound.record())}`;
  const own=html`${head('soundOwn')}${s.hasAudio?html`${note('audioHelp')}
      ${number(say('volume')+' dB',d.audio.gainDb,-60,24,n=>w.patch('audio','gainDb',n),.5)}
      ${word(say('mute'),()=>w.patch('audio','muted',!d.audio.muted),d.audio.muted,d.audio.muted?'✓':'')}
      ${['fadeIn','fadeOut'].map(k=>number(say(k),d.audio[k],0,30,n=>w.patch('audio',k,n),.1))}`:note('audioNone')}`;
  // The sound that was added comes first: it is what is being worked on.
  return added?html`${head('soundAdded','mint')}<strong class="name">${sound.name(added)}</strong>${sound.swapping?ways:html`${note('soundHelp')}
      ${number(say('volume')+' dB',added.gainDb,-60,24,n=>patch('gainDb',n),.5)}
      ${['fadeIn','fadeOut'].map(k=>number(say(k),added[k],0,30,n=>patch(k,n),.1))}`}
      ${word(say(sound.swapping?'soundKeep':'soundSwap'),()=>{sound.swapping=!sound.swapping;w.paint()})}
      ${sound.swapping?nothing:word(say('soundRemove'),()=>w.set('sound',null))}
    ${own}`:html`${own}
    ${head('soundAdd')}${note('soundAddHelp')}${ways}`;
}
export function panel(v){
  const w=v.w,d=w.draft,s=w.work.source,defaults=w.capabilities.defaults;
  const reset=key=>w.set(key,structuredClone(defaults[key]));
  switch(w.panel){
    case 'source':return html`${note('trimHelp')}
      ${word(say('startHere'),()=>v.trim('start',v.time),false,f(d.trim.start)+say('sec'))}
      ${word(say('endHere'),()=>v.trim('end',v.time),false,f(d.trim.end??s.duration)+say('sec'))}
      ${changedTool(w,'source')?word(say('useAll'),()=>reset('trim')):nothing}`;
    case 'frame':return html`${note('frameHelp')}
      ${RATIOS.map(([key,width,height])=>html`<button data-ev-action="canvas-preset" data-ev-value=${key}
        aria-pressed=${ratioOf(d.canvas)===key} ?disabled=${!!w.locked}
        @click=${e=>{
          if(ratioOf(d.canvas)!==key)w.ctx.workControls.select(e,'shape',key);
          w.set('canvas',{...d.canvas,width,height});
        }}>${RATIO_NAMES[key]||say('ratio_original')}</button>`)}
      ${ratioOf(d.canvas)==='custom'?html`<strong>${say('ratio_custom')} · ${d.canvas.width} × ${d.canvas.height}</strong>`:nothing}
      ${d.canvas.width?html`<div class="line">${['contain','cover'].map(fit=>word(say(fit==='cover'?'fitFill':'fitPad'),()=>w.patch('canvas','fit',fit),d.canvas.fit===fit))}</div>
        ${d.canvas.fit==='contain'?colour('padColor',d.canvas.background,c=>w.patch('canvas','background',c)):nothing}`:nothing}
      ${word(say(w.crop?'cropDone':'cropStart'),()=>{w.crop=!w.crop;w.paint()},w.crop)}
      ${fingerprint(d.crop)!==fingerprint(defaults.crop)?word(say('cropReset'),()=>reset('crop')):nothing}`;
    case 'captions':return captions(v,w);
    case 'audio':return audio(v,w);
    case 'color':return html`${note('colorHelp')}
      ${Object.entries(COLORS).map(([k,rule])=>word(say(k),()=>{w.color=k;w.paint()},w.color===k,Math.round(rule.show(d.color[k]))||''))}
      <input type="range" aria-label=${say(w.color)} min=${COLORS[w.color].min} max=${COLORS[w.color].max}
        .value=${String(COLORS[w.color].show(d.color[w.color]))} @input=${e=>w.patch('color',w.color,COLORS[w.color].keep(e.target.valueAsNumber))}>
      ${changedTool(w,'color')?word(say('colorReset'),()=>w.set('color',{...defaults.color,gamma:d.color.gamma})):nothing}`;
    case 'text':return signaturePanel(v,w.images,stampState(w),s=>putStamp(w,s),
      async()=>environmentForNewWork(await (w.envPromise??=w.images.environments()))?.id);
    case 'upscale':return scale(v,w);
  }
}
