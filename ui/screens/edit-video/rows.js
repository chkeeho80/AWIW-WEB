import {html,nothing} from 'lit';
import {koEn as tr,t} from '../../../shared/i18n.js';
import {RATIOS,RATIO_NAMES,ratioOf,COLORS,changeVideoEditCaption,videoEditCaptionCues,videoEditCutSize,videoEditWindow,
 videoEditFingerprint as fingerprint,videoEditOutputSize} from '../../../shared/edit-video-state.js';
import {CAPTION_LOOK_NAMES,CAPTION_LOOKS,captionLook,captionLookOwn,firstCaptions,withCaptionLook} from '../../../shared/caption-looks.js';
import {readVideoCaptions,VIDEO_EDIT_LIMITS} from '../../../shared/edit-video-captions.js';
import {videoEditUpscaleWithDefaults as upscale,videoEditUpscaleStatus} from '../../../shared/edit-video-upscale.js';
import {signaturePlacement,signatureDefaults} from '../../../shared/signature-shape.js';
import {INTRO} from '../../../shared/video-intro.js';
import {modelHubTarget} from '../../../shared/model-hub-address.js';
import {colourWell,dragWord,gap,signatureWords,signed,toneWord,word} from '../../parts/edit/words.ts';

export const toolNames=()=>({source:tr('자르기','Trim'),frame:tr('구도','Frame'),captions:tr('자막','Captions'),audio:tr('소리','Sound'),color:tr('색','Colour'),text:tr('서명','Signature'),intro:tr('인트로','Intro'),upscale:tr('확대','Upscale')});
export const colourNames=()=>({brightness:tr('밝기','Brightness'),contrast:tr('대비','Contrast'),saturation:tr('채도','Saturation')});
export const clock=time=>{const tenths=Math.round(Math.max(0,time)*10);return tenths<600?(tenths/10).toFixed(1):Math.floor(tenths/600)+':'+(tenths%600/10).toFixed(1).padStart(4,'0')};
const fine=text=>html`<span class="fine">${text}</span>`;
const act=(label,run,disabled=false)=>html`<button type="button" ?disabled=${disabled} @click=${run}>${label}</button>`;

export function changedTool(w,key){
  const d=w.draft,changed=k=>fingerprint(d[k])!==fingerprint(w.capabilities.defaults[k]);
  return {source:changed('trim'),frame:!!d.canvas.width||changed('crop'),captions:d.subtitles.enabled&&!!d.subtitles.srt,
    color:changed('color'),audio:changed('audio')||!!d.sound,text:d.watermark.enabled,intro:!!d.intro,upscale:d.upscale.enabled}[key];
}
export function outputSize(w,draft){
  const {shape}=videoEditUpscaleStatus(Object.assign(Object.create(w),{draft}));
  return draft.upscale.enabled?shape.width+' × '+shape.height:shape.inputWidth+' × '+shape.inputHeight;
}

// ---------- signature ----------
export function stampState(w){
  const m=w.draft.watermark,s=m.signature;
  return m.enabled&&m.type==='signature'&&s?{...signatureDefaults(),...s,id:s.signatureId,anchor:s.anchor??null,
    size:Math.round(s.width*100),opacity:Math.round(s.opacity*100)}:null;
}
export function putStamp(w,value){
  const m=w.draft.watermark,placement=signaturePlacement(value);
  if(placement||m.type==='signature')w.set('watermark',{...m,enabled:!!placement,type:'signature',signature:placement},'signature');
}

// What is shown follows the hand (stage.draft); what is changed is the work's own draft.
// ---------- frame ----------
/** One of the shapes. */
export function pickShape(w,key){
  const d=w.draft,[,width,height]=RATIOS.find(row=>row[0]===key);
  w.crop=false;
  w.put({canvas:{...d.canvas,width,height,fit:d.canvas.width?d.canvas.fit:'cover'},crop:structuredClone(w.capabilities.defaults.crop)},'canvas');
}
function frame({stage},w){
  const d=stage.draft,{source}=w.work,{defaults}=w.capabilities,ratio=ratioOf(d.canvas),cut=fingerprint(d.crop)!==fingerprint(defaults.crop);
  const padded=d.canvas.width&&d.canvas.fit==='contain',shaped=ratio!=='original'&&ratio!=='custom',free=w.crop||cut&&!shaped;
  const shape=([key])=>html`<button type="button" data-ev-action="canvas-preset" data-ev-value=${key} ?data-near=${stage.over===key} ?disabled=${!!w.locked}
    aria-pressed=${ratio===key&&!free} @pointerenter=${()=>stage.reach(key==='original'||w.crop||padded?'':key)} @pointerleave=${()=>stage.reach('')}
    @click=${()=>{stage.reach('');pickShape(w,key)}}>${RATIO_NAMES[key]||tr('원본 그대로','As it is')}</button>`;
  const byHand=()=>{
    w.crop=!w.crop;
    // From a shape: what it kept is where the hand begins.
    if(w.crop&&shaped&&!padded){const crop=videoEditWindow(source,d);w.put({crop,canvas:{...d.canvas,...videoEditCutSize(source,crop)}},'canvas')}
    w.paint();
  };
  const fit=way=>{
    // The edges show the whole picture again; a part cut by hand stays cut.
    const kept=videoEditWindow(source,d),same=Math.abs(kept.width*source.width/(kept.height*source.height)-d.canvas.width/d.canvas.height)<.02;
    w.put({canvas:{...d.canvas,fit:way},...(way==='contain'&&same?{crop:structuredClone(defaults.crop)}:{})},'canvas.fit');
  };
  return html`${RATIOS.map(shape)}${word(tr('직접 자르기','Cut by hand'),free,byHand)}
    ${ratio==='custom'&&!free?fine(tr('직접 정한 크기','Custom size')+' '+d.canvas.width+' × '+d.canvas.height):nothing}
    ${d.canvas.width&&!(free&&!padded)?html`${gap}${word(tr('채우기','Fill'),!padded,()=>fit('cover'))}${word(tr('여백 두기','Keep whole'),!!padded,()=>fit('contain'))}
      ${padded?colourWell(tr('여백 색','Edges'),d.canvas.background,c=>w.patch('canvas','background',c.toUpperCase())):nothing}`:nothing}
    ${free&&cut?html`${gap}${act(tr('자른 것 되돌리기','Undo the cut'),()=>w.put({crop:structuredClone(defaults.crop),...(padded?{}:{canvas:{...d.canvas,width:null,height:null}})},'crop'))}`:nothing}`;
}

// ---------- trim ----------
function trim(v,w){
  const {trim}=v.stage.draft,{duration}=w.work.source,end=trim.end??duration,now=()=>Math.round(v.time*1000)/1000;
  return html`${word(tr('여기부터','From here'),false,()=>{const start=now();if(start<end-.1)w.set('trim',{...trim,start})},clock(trim.start))}
    ${word(tr('여기까지','To here'),false,()=>{const at=now();if(at>trim.start+.1)w.set('trim',{...trim,end:at>=duration-.06?null:at})},clock(end))}
    ${gap}${fine(html`${tr('쓰는 길이','Kept')} <b>${clock(end-trim.start)}${tr('초',' s')}</b>`)}
    ${changedTool(w,'source')?act(tr('전체 쓰기','Use all of it'),()=>w.set('trim',structuredClone(w.capabilities.defaults.trim))):nothing}`;
}

// ---------- captions ----------
export function setSrt(w,srt,index=-1,group='srt'){
  const cues=readVideoCaptions(srt,()=>Error(tr('SRT 자막의 시작·끝 시간, 순서와 내용을 확인해 주세요.','Check the SRT cue times, order and text.')));
  if(/[\x00-\x08\x0b\x0c\x0e-\x1f]/u.test(srt))throw Error(t('editVideo.srtLimit'));
  if(srt.length>VIDEO_EDIT_LIMITS.srtCharacters||!cues.length&&group==='srt')throw Error(t('editVideo.srtLimit'));
  w.selected=index;
  const {subtitles:subs}=w.draft;
  w.set('subtitles',{...(subs.srt?subs:firstCaptions(subs,videoEditOutputSize(w.work.source,w.draft))),srt,enabled:!!cues.length},group);
}
const cuesOf=w=>videoEditCaptionCues(w.draft.subtitles.srt);
/** Adds (index -1) or changes one caption; it stays the chosen one wherever it now stands in the order. */
export const writeCue=(w,index,patch)=>w.run(()=>{
  const next={...cuesOf(w)[index],...patch},result=changeVideoEditCaption(w.draft.subtitles.srt,index,next);
  if(result===null)throw Error(tr('자막 내용과 시작·끝 시간을 확인해 주세요.','Check cue text and times.'));
  setSrt(w,result,videoEditCaptionCues(result).findIndex(c=>Math.abs(c.start-next.start)<.00051&&c.text===next.text.trim()),'cue-'+Object.keys(patch).join()+'-'+index);
});
export const removeCue=(w,index)=>w.run(()=>{const result=changeVideoEditCaption(w.draft.subtitles.srt,index,null);if(result!==null)setSrt(w,result,-1,'cue-remove')});
const lookNames=()=>Object.fromEntries(Object.entries(CAPTION_LOOK_NAMES).map(([look,[ko,en]])=>[look,tr(ko,en)]));
/** The looks, each name in its own letters: the hand on one writes the caption in the picture that way, a press keeps it. */
function looks({stage},w){
  const names=lookNames(),now=captionLook(w.draft.subtitles);
  return Object.keys(CAPTION_LOOKS).map(look=>html`<button type="button" class="look" data-look=${look} aria-pressed=${now===look} style=${'font-family:'+(stage.font(CAPTION_LOOKS[look].font)||'inherit')}
    @pointerenter=${()=>{if(look!==captionLook(w.draft.subtitles))stage.tryLook(look)}} @pointerleave=${()=>stage.tryLook('')}
    @click=${()=>{if(look!==now)w.set('subtitles',withCaptionLook(w.draft.subtitles,look,stage.output),'look');stage.tryLook(stage.media?.paused?look:'')}}>${names[look]}</button>`);
}
function captions(v,w){
  const {stage}=v,s=stage.draft.subtitles,list=stage.cues,look=captionLook(s),own=captionLookOwn(look,stage.output);
  const here=async()=>{
    const time=stage.time,{duration}=w.work.source,standing=list.findIndex(cue=>time>=cue.start&&time<cue.end);
    if(standing>=0)return stage.write(standing);
    const start=Math.max(0,Math.min(Math.round(time*1000)/1000,duration-.3)),next=list.find(cue=>cue.start>start)?.start??duration;
    await writeCue(w,-1,{start,end:Math.max(start+.2,Math.min(next,start+2)),text:tr('새 자막','Caption')});
    await v.updateComplete;stage.write(w.selected);
  };
  return html`${looks(v,w)}<i class="break"></i>${act(tr('여기에 자막 쓰기','Write a caption here'),here)}
    ${w.capabilities.features.songCaptions&&v.lyrics.sounds.length?act(tr('노래 가사로 넣기','From the lyrics'),()=>v.lyrics.show()):nothing}${act(tr('SRT 불러오기','Bring in an SRT file'),()=>v.file('srt'))}
    ${list.length?html`${gap}${dragWord({label:tr('크기','Size'),value:s.fontSize,min:8,max:256,rest:own.fontSize,change:n=>w.patch('subtitles','fontSize',n)})}
      ${look==='plain'?dragWord({label:tr('외곽선','Outline'),value:s.outline,min:0,max:8,rest:w.capabilities.defaults.subtitles.outline,change:n=>w.patch('subtitles','outline',n)}):nothing}
      ${colourWell(tr('글자색','Colour'),s.color,c=>w.patch('subtitles','color',c.toUpperCase()))}
      ${JSON.stringify(s.position)!==JSON.stringify(own.position)?act(own.position?tr('가운데 위로','Back to top centre'):tr('가운데 아래로','Back to bottom centre'),()=>w.patch('subtitles','position',own.position)):nothing}`:nothing}
    ${list[w.selected]?html`${gap}${act(tr('이 자막 지우기','Remove this caption'),()=>removeCue(w,w.selected))}`:nothing}`;
}

// ---------- sound ----------
const loud=(label,value,off,change)=>dragWord({label,value,min:-60,max:24,show:n=>off?tr('꺼짐','off'):signed(n)+' dB',change});
/** Measures a sound and makes it as loud as films usually are. */
const fitLoudness=(w,sourceId,put)=>w.run(async()=>{
  const {owner}=w,{gainDb}=await w.api.loudness(sourceId);
  if(!w.owns(owner))return;
  if(gainDb===null)throw Error(tr('들리는 소리가 없어서 맞출 수 없어요.','Nothing is heard in it, so there is nothing to fit.'));
  put(gainDb);
});
function audio(v,w){
  const {sound}=v,d=v.stage.draft,added=d.sound,rec=sound.rec,part=(name,kind)=>html`<span class="part" data-kind=${kind}>${name}</span>`;
  if(rec)return html`${part(tr('녹음 중','Recording'),'rec')}
    ${fine(rec.at===null?tr('브라우저에서 마이크 사용을 허용해 주세요.','Allow the microphone in the browser.'):tr('영상을 보면서 말하세요. 말한 자리에 그대로 들어갑니다.','Speak while you watch. It lands where you said it.'))}
    ${rec.at===null?nothing:act(tr('녹음 끝내기','Finish recording'),()=>sound.finish())}`;
  const ways=html`${act(tr('자산에서 소리 넣기','Add a sound'),()=>w.run(()=>sound.choose()))}${act(tr('소리 파일','Sound file'),()=>v.file('sound'))}${act(tr('녹음하기','Record a voice'),()=>sound.record())}`;
  return html`${w.work.source.hasAudio?html`${part(tr('영상 소리','The video'),'own')}
      ${loud(tr('음량','Volume'),d.audio.gainDb,d.audio.muted,gainDb=>w.set('audio',{...d.audio,muted:false,gainDb},'audio.gainDb'))}
      ${act(tr('알맞은 크기로','Fit the volume'),()=>fitLoudness(w,w.work.sourceId,gainDb=>w.set('audio',{...w.draft.audio,muted:false,gainDb},'audio.fit')))}
      ${act(d.audio.muted?tr('켜기','Turn on'):tr('끄기','Turn off'),()=>w.patch('audio','muted',!d.audio.muted))}`:fine(tr('이 영상에는 소리가 없습니다.','This video has no sound.'))}
    ${gap}${added?html`${part(sound.name(added)||tr('넣은 소리','Added sound'),'added')}
      ${sound.swapping?html`${ways}${act(tr('그대로 두기','Keep this one'),()=>{sound.swapping=false;w.paint()})}`:html`
        ${loud(tr('음량','Volume'),added.gainDb,false,gainDb=>w.patch('sound','gainDb',gainDb))}
        ${act(tr('알맞은 크기로','Fit the volume'),()=>fitLoudness(w,added.sourceId,gainDb=>w.draft.sound?.sourceId===added.sourceId&&w.patch('sound','gainDb',gainDb)))}
        ${act(tr('지금 자리로','Move here'),()=>w.set('sound',sound.dragged(added,'move',v.time-added.at)))}
        ${act(tr('바꾸기','Swap'),()=>{sound.swapping=true;w.paint()})}${act(tr('빼기','Take out'),()=>w.set('sound',null))}`}`:ways}`;
}

// ---------- colour ----------
function color(v,w){
  const names=colourNames(),{color}=v.stage.draft,put=(key,value)=>w.patch('color',key,Math.round(COLORS[key].keep(Math.max(COLORS[key].min,Math.min(COLORS[key].max,value)))*1000)/1000);
  return html`${Object.entries(COLORS).map(([key,rule])=>toneWord({key,label:names[key],value:Math.round(rule.show(color[key])),on:w.color===key,pick:()=>{w.color=key;w.paint()},change:value=>put(key,value)}))}
    ${changedTool(w,'color')?html`${gap}${act(tr('색 처음으로','Undo colour'),()=>w.set('color',{...w.capabilities.defaults.color,gamma:color.gamma}))}`:nothing}`;
}

// ---------- the intro ----------
function intro({stage},w){
  const {trim,intro:on}=w.draft,short=(trim.end??w.work.source.duration)-trim.start<INTRO.least;
  const put=value=>{if(value!==!!on)w.set('intro',value);if(value)void stage.again()};
  return html`${word(tr('없이','None'),!on,()=>put(false))}<button type="button" aria-pressed=${!!on} ?disabled=${short&&!on} @click=${()=>put(true)}>awiw</button>
    ${on&&!short?html`${gap}${act(tr('다시 보기','Play it again'),()=>stage.again())}`:nothing}
    ${short?html`${gap}${fine(tr(INTRO.least+'초가 넘는 영상에 넣을 수 있어요','It needs a video of at least '+INTRO.least+' seconds'))}`:nothing}`;
}

// ---------- upscale ----------
/** Fetching NVIDIA's own parts for RTX VSR: about 440 MB under their terms, so it is asked for by name. */
function rtxSetup(w,engine,environmentId){
  if(!engine||engine.hardware?.status==='unsupported'||engine.reasonCode==='videoUpscaleRtxHardware')return nothing;
  const state=w.rtx?.environmentId===environmentId?w.rtx:null,info=state?.info,busy=info?.status==='running';
  if(!info)return act(tr('RTX VSR 준비하기','Prepare RTX VSR'),()=>w.run(()=>w.rtxSetup()),!!state?.reading);
  const error=typeof info.error==='string'?info.error:info.error?.message,mb=Math.ceil(Number(info.downloadBytes)/1e6)||436;
  return html`<span class="fine" role="status">${error||(busy?tr('RTX VSR을 준비하고 있습니다. 다른 화면에 있어도 계속됩니다.','Preparing RTX VSR. You can leave this page; it goes on.'):
      info.installed?info.requiresRestart?tr('RTX 구성 요소가 설치됐습니다. 런처에서 ComfyUI를 켠 뒤 다시 확인해 주세요.','The RTX parts are installed. Start ComfyUI in the Launcher, then refresh.'):tr('RTX 구성 요소가 설치되어 있습니다.','The RTX parts are installed.'):info.message)}</span>
    ${info.canPrepare&&!info.installed&&!busy?html`<p class="fine">${tr(`NVIDIA 구성 요소 약 ${mb}MB를 NVIDIA의 별도 이용 조건으로 내려받습니다. 일이 없는 AWIW의 ComfyUI를 한 번 다시 켭니다. 작품과 설정은 그대로입니다.`,
        `About ${mb} MB of NVIDIA parts are downloaded under NVIDIA’s own terms. AWIW’s ComfyUI restarts once if it is idle; works and settings stay as they are.`)}
      <a href="https://pypi.org/project/nvidia-vfx/0.2.0.0/#description" target="_blank" rel="noopener noreferrer">${tr('이용 조건 보기','Read the terms')}</a></p>
      ${act(tr('내려받고 ComfyUI 다시 켜기','Download and restart ComfyUI'),()=>w.run(()=>w.rtxSetup(true)),!!state.reading)}`:nothing}
    ${info.requiresRestart?act(tr('런처 열기','Open the Launcher'),()=>w.ctx.launcher?.()):nothing}`;
}
function scale(v,w){
  const status=videoEditUpscaleStatus(w),{engine,selection:u}=status,environmentId=u.environmentId||w.environment||'';
  const choose=patch=>{
    const next=upscale({...u,environmentId,...patch},w.upscaleCatalog);
    w.set('upscale',next,'upscale-'+Object.keys(patch)[0]);
    if(next.environmentId!==w.upscaleEnvironmentId)void w.catalog();
  };
  const select=(label,key,list)=>html`<label class="size">${label}<select @change=${e=>choose({[key]:e.target.value})}>
      ${(list||[]).map(a=>html`<option .selected=${(a.id||a)===(u[key]||w.environment)} value=${a.id||a}>${a.name||a}</option>`)}</select></label>`;
  const models=u.engine==='seedvr2'?'seedvr2':u.engine!=='relayvsr'||engine?.missingNodes?.length?'':status.factor>2?'relayvsr-x4':'relayvsr-x2';
  const hub=()=>w.ctx.navigate?.('comfy',models?modelHubTarget({environmentId,bundleId:models,returnTo:'edit/video'}):
    'workspace?'+new URLSearchParams({setup:'nodes',environmentId,returnTo:'edit/video'}));
  const size=(label,target)=>html`<button type="button" aria-pressed=${u.enabled&&u.target===target} title=${target==='4k'&&u.engine==='seedvr2'?tr('SeedVR2는 두 배까지라 4K는 RelayVSR로 만듭니다.','SeedVR2 stops at 2×, so 4K runs on RelayVSR.'):target==='4k'?tr('16:9에 가까운 영상은 가장자리를 조금(4% 이하) 잘라 화면을 꽉 채웁니다.','A video close to 16:9 loses a narrow strip at its edges (4% at most) to fill the frame.'):nothing}
    @click=${()=>choose({target,enabled:true,...(target==='4k'&&u.engine==='seedvr2'?{engine:'relayvsr'}:{})})}>${label}</button>`;
  const why=status.reason||status.exportReason;
  return html`${word(tr('그대로','As it is'),!u.enabled,()=>choose({enabled:false}))}${size('2×','2x')}${size('4K','4k')}
    ${u.enabled?html`${gap}${word(tr('RelayVSR · 선명하게','RelayVSR · sharp'),u.engine==='relayvsr',()=>choose({engine:'relayvsr'}))}
      ${word(tr('RTX VSR · 빠르게','RTX VSR · fast'),u.engine==='rtx-vsr',()=>choose({engine:'rtx-vsr'}))}
      ${word(tr('SeedVR2 · 느리게, 2×만','SeedVR2 · slow, 2× only'),u.engine==='seedvr2',()=>choose({engine:'seedvr2'}))}${gap}
      ${act(tr(v.seconds+'초만 먼저 보기','Try '+v.seconds+' s first'),()=>v.renderJob('preview'),!status.previewReady||w.output.busy)}
      ${word(tr('자세히','More'),!!w.more,()=>{w.more=!w.more;w.paint()})}`:nothing}
    ${u.enabled&&why?html`<i class="break"></i>${fine(why)}
      ${(!status.engineReady||status.needsFour)&&!w.upscaleLoading?html`${act(models?tr('모델 허브 열기','Open Model Hub'):tr('노드 준비하기','Prepare nodes'),hub)}${u.engine==='rtx-vsr'?rtxSetup(w,engine,environmentId):nothing}`:nothing}
      ${act(tr('다시 확인','Refresh'),()=>{w.envPromise=null;void w.catalog()})}`:nothing}
    ${u.enabled&&w.more?html`<i class="break"></i>${select(tr('실행 환경','Runs on'),'environmentId',w.upscaleEnvironments)}
      ${u.engine==='seedvr2'?html`${select(tr('모델','Model'),'model',engine?.models)}${select('VAE','vae',engine?.vaes)}`:u.engine==='relayvsr'?
      dragWord({label:tr('세밀함','Detail'),value:Math.round(u.detail*100),min:0,max:100,step:5,rest:60,show:n=>n+'%',change:n=>choose({detail:n/100})}):
      html`${select(tr('품질','Quality'),'quality',engine?.qualities)}
        ${dragWord({label:tr('세기','Strength'),value:Math.round(u.strength*100),min:0,max:100,step:5,rest:100,show:n=>n+'%',change:n=>choose({strength:n/100})})}`}`:nothing}`;
}

// ---------- the finished video ----------
function finished(v,w){
  const {result}=w.output,asset=w.job?.saved?.assetId;
  return html`${act(tr('편집으로 돌아가기','Back to editing'),()=>v.choose(w.panel))}${gap}
    ${asset?act(tr('자산에서 보기','See it in the Library'),()=>w.ctx.navigate?.('assets','videos?asset='+encodeURIComponent(asset))):
      w.job?.mode==='export'?act(tr('자산에 저장','Save to the Library'),()=>w.output.register(),!!w.output.registering):nothing}
    <a href=${result?.url} download>${tr('내려받기','Download')}</a>
    ${w.job?.result?.beforeUrl?html`${gap}${fine(tr('그림 위에 손을 올리면 키우기 전과 나란히 보여요','Rest on the picture to compare it with before'))}`:nothing}
    ${result?.stale?fine(tr('이 뒤에 설정이 바뀌었어요','Settings have changed since')):nothing}`;
}

/** The words of the tool in hand, over the names of the tools. */
export function rows(v){
  const {w}=v;
  if(w.compare==='after')return finished(v,w);
  return {source:trim,frame,captions,audio,color,intro,upscale:scale,
    text:()=>signatureWords(w.stamps,stampState(w),state=>putStamp(w,state),()=>v.openSignatures())}[w.panel](v,w);
}
