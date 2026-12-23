import {selectedAsset} from '../../data/creation-context.ts';
import {readMedia} from '../../../shared/read-media.js';
import {createVoiceMicrophone} from '../../../shared/voice-microphone.js';
import {stageIcon} from '../../parts/create/stage.ts';
import {html,nothing} from 'lit';
import {live} from 'lit/directives/live.js';
import {koEn as k,t} from '../../../shared/i18n.js';
import {videoAudioAtTime,safeVideoAudioUrl,videoAudioTimingIssue,videoEditorAssetLeaf} from '../../../shared/video-media.js';
import {videoAudioTrackFields} from '../../../shared/composer-video-audio-record.js';
import {VIDEO_REFERENCE_FIELDS,canAddVideoReference,moveVideoReference} from '../../../shared/video-references.js';
import {videoUpscaleOutputSize,videoUpscaleIssue} from '../../../shared/video-upscale-size.js';
import {videoText as tr,type Clip,type VideoSession} from '../../data/create-video.ts';

import '../../../shared/locales/composer-video-audio.js';
import '../../../shared/locales/composer-video-upscale.js';

const upscaleText=(key:string,values?:Record<string,unknown>)=>t('videoUpscale.'+key,values);
type Kind='image'|'video'|'audio';
const kinds:Kind[]=['image','video','audio'];
type Role=Parameters<VideoSession['attach']>[0]|'sound';

function pickerWords(kind:Kind,role:Role){
  const video=kind==='video',last=role==='lastSourceId',first=role==='sourceId';
  const labels:Record<string,string>=kind==='image'?{
    assetsDescription:first?'imageAssetsHelp':last?'endingImageAssetsHelp':'referenceAssetsHelp',
    useThis:first?'useStartingImage':last?'useEndingImage':'useReferenceImage',choosing:'uploading',
    openFailed:'imageOpenFailed',pageEmpty:'imageAssetsPageEmpty',
  }:{
    assetsTitle:video?'referenceVideos':'referenceAudios',assetsDescription:video?'referenceVideosHelp':'referenceAudiosHelp',
    search:video?'referenceVideoSearch':'referenceAudioSearch',loading:'referenceMediaLoading',empty:'referenceMediaEmpty',
    noMatches:'referenceMediaNoMatches',loadFailed:'referenceMediaLoadFailed',choose:'referenceUseRange',
    choosing:'referencePreparing',openFailed:'referenceMediaOpenFailed',pageEmpty:'referenceMediaPageEmpty',
  };
  return (key:string,values?:Record<string,unknown>)=>labels[key]?tr(labels[key],values):undefined;
}
const value=(e:Event)=>(e.target as HTMLInputElement).value;
type Setup={canPrepare?:boolean;downloadBytes?:number;status?:string;message?:string;installed?:boolean;requiresRestart?:boolean;error?:string|{message:string}};
type Engine={id:string;hardware?:{status?:string};reasonCode?:string;ready:boolean;qualities?:string[];targetModes?:string[];defaults?:{quality?:string};models?:string[];vaes?:string[];limits?:{maxSide?:number;maxPixels?:number;maxFps?:number;targetModes?:string[]};reason?:string};
export class VideoMedia {
  private s:VideoSession;
  private update:()=>void;
  private root:ShadowRoot;
  private fileUrl='';
  private range?:{role:'video'|'audio';body:object;maximum:number};
  private mic=createVoiceMicrophone({onState:()=>this.update()});
  private sound?:HTMLAudioElement;
  private volume?:number;
  private loop=false;
  private pictures?:Awaited<ReturnType<VideoSession['pictures']>>;
  private recent?:Awaited<ReturnType<VideoSession['pictures']>>;
  private reading=false;
  private favorite=false;
  private sourceStamp(c?:Clip){return JSON.stringify([c?.id,c?.sourceInfo?.revision,c?.trimStart,c?.trimEnd])}
  private review?:{clip:Clip;stamp:string;engines?:Engine[];env:string};
  private engine='';private target='2x';
  private setup?:Setup;
  private confirming=false;
  private checking=false;
  private timer?:number;
  private token=0;
  private resetSetup(){
    window.clearTimeout(this.timer);this.setup=undefined;this.confirming=this.checking=false;
  }
  private get canPrepare(){
    const engine=this.review?.engines?.find(x=>x.id===this.engine);
    return this.engine==='rtx-vsr'&&engine&&!engine.ready&&engine.hardware?.status!=='unsupported'
      &&engine.reasonCode!=='videoUpscaleRtxHardware'&&this.setup?.canPrepare&&!this.setup.installed
      &&this.setup.status!=='running'&&!this.s.locked&&!this.checking;
  }
  private async checkSetup(prepare=false){
    const s=this.s,review=this.review;
    if(!review||this.checking||this.engine!=='rtx-vsr'||prepare&&(!this.confirming||!this.canPrepare))return;
    if(review.env!==s.execution||this.sourceStamp(s.selected)!==review.stamp)throw Error(tr('upscaleSourceChanged'));
    window.clearTimeout(this.timer);this.checking=true;this.confirming=false;this.update();
    try{
      const info:Setup=await s.upscale(prepare);
      if(this.review!==review||s.execution!==review.env)return;
      this.setup=info;
      if(info.status==='running')this.timer=window.setTimeout(()=>void this.checkSetup().catch(s.fail),1800);
      else if(info.installed||info.status==='complete')review.engines=(await s.upscale()).engines||[];
    }finally{
      if(this.review===review){this.checking=false;this.update()}
    }
  }
  constructor(s:VideoSession,update:()=>void,root:ShadowRoot){this.s=s;this.update=update;this.root=root}
  private get player(){return this.root.querySelector('video[data-player]') as HTMLVideoElement|null}
  private release(){
    if(this.fileUrl)URL.revokeObjectURL(this.fileUrl);
    this.fileUrl='';this.range=undefined;
  }
  select(c:Clip){
    this.player?.pause();this.resetAudio();this.s.choose(c);
  }
  private resetAudio(){
    this.sound?.pause();this.sound=undefined;
    if(this.volume!==undefined&&this.player)this.player.volume=this.volume;
    this.volume=undefined;
  }
  stop(){
    this.looking=false;this.pictures=undefined;this.token++;this.loop=false;this.player?.pause();this.resetAudio();this.release();this.resetSetup();this.review=undefined;
    this.mic.dispose();
    for(const d of this.root.querySelectorAll<HTMLDialogElement>('dialog[data-media][open]'))d.close();
  }
  private async pick(role:Role,file?:File){
    const s=this.s,d=s.draft,token=++this.token;
    const kind=role==='video'||role==='audio'?role:role==='sound'?'audio':'image';
    const maximum=kind==='image'?16:kind==='video'?64:32;
    if(file&&(file.size>maximum*1024**2||!(kind==='image'?/\.(png|jpe?g|webp|avif)$/i:kind==='audio'?/\.(wav|mp3|flac|ogg|oga|opus|m4a|aac)$/i:/\.(mp4|webm|mov|m4v|mkv|avi)$/i).test(file.name)))throw Error(tr(file.size>maximum*1024**2?'referenceMediaFileSize':'referenceMediaFileType',{max:maximum}));
    const choice=file?null:await s.ctx.chooseAsset?.({mediaType:kind,words:pickerWords(kind,role)});
    if(!file&&(!choice||token!==this.token||s.draft!==d||!s.canEdit()))return;
    const asset=choice?selectedAsset(choice,kind):null;
    if(choice&&!asset)throw Error(tr('referenceMissing'));
    const body=file?{dataUrl:await readMedia(file),name:file.name}:{assetId:asset!.id};
    if(token!==this.token||s.draft!==d||!s.canEdit())return;
    if(role==='sound'){
      await s.exclusive(async()=>{
        if(asset)await s.audio({kind:'asset',assetId:asset.id});else await s.uploadAudio(body);
        this.resetAudio();s.changed();
      });
    }else if(role==='audio'||role==='video'){
      const maximum=Math.min(s.remaining(role),asset?.duration||15);
      if(maximum<2)throw Error(tr('referenceMultimodalLimit'));
      this.release();this.range={role,body,maximum};
      if(file)this.fileUrl=URL.createObjectURL(file);
      this.update();await Promise.resolve();this.root.querySelector<HTMLDialogElement>('[data-range]')?.showModal();
    }else await s.attach(role,body);
  }
  private async record(){
    const token=this.token;
    if(this.mic.getState().status==='recording'){
      const result=await this.mic.stop();
      if(result&&token===this.token)await this.pick('sound',result.file);
    }else await this.mic.start();
  }
  private source(role:Role,label:string){
    const s=this.s;
    const pick=(file?:File)=>this.pick(role,file).catch(s.fail);
    return html`<div class="source" @dragover=${(e:DragEvent)=>e.preventDefault()} @drop=${(e:DragEvent)=>{e.preventDefault();const file=e.dataTransfer?.files[0];if(file)void pick(file)}}>
      <button type="button" @click=${(e:Event)=>((e.currentTarget as HTMLElement).nextElementSibling as HTMLInputElement).click()}>${label} ＋</button>
      <input type="file" hidden data-source=${role} accept=${role==='video'?'video/*':role==='audio'||role==='sound'?'audio/*':'image/*'}
        @change=${(e:Event)=>{const el=e.target as HTMLInputElement;if(el.files?.[0])void pick(el.files[0]);el.value=''}}>
      ${s.ctx.chooseAsset?html`<button @click=${()=>pick()}>${k('자산','Assets')}</button>`:nothing}</div>`;
  }
  closePictures(){
    if(!this.pictures)return false;
    this.token++;this.pictures=undefined;this.update();return true;
  }
  private async browse(favorite=false){
    const token=++this.token;
    this.favorite=favorite;this.pictures=[];this.reading=true;this.update();
    try{
      const rows=await this.s.pictures(favorite);
      if(token===this.token)this.pictures=rows;
    }catch(e){if(token===this.token)this.s.fail(e)}
    finally{if(token===this.token){this.reading=false;this.update()}}
  }
  /** The three newest pictures for the folded pile, read once per visit. */
  async peek(){
    if(this.recent)return;
    this.recent=[];
    try{this.recent=(await this.s.pictures(false)).slice(0,3);this.update()}catch{/* The words alone still open the strip. */}
  }
  pictureStrip(){
    const s=this.s,role=s.draft.mode==='reference'?'image':'sourceId';
    const shot=(id:string)=>'/api/gallery/images/'+encodeURIComponent(id)+'/thumbnail';
    const file=(label:string)=>html`<button @click=${(e:Event)=>((e.currentTarget as Element).nextElementSibling as HTMLInputElement).click()}>${label}</button>
      <input type="file" hidden accept="image/*" @change=${(e:Event)=>{
        const input=e.target as HTMLInputElement,file=input.files?.[0];input.value='';
        if(file){this.closePictures();void this.pick(role,file).catch(s.fail)}
      }}>`;
    if(!this.pictures)return html`<fieldset class="pile" ?disabled=${!s.canEdit()}>
      <button @click=${()=>this.browse()}><span>${this.recent?.map(row=>html`<img alt="" src=${shot(row.id)}>`)}</span>
        <b>${k('라이브러리에서 그림 고르기','Choose a picture from the Library')}</b></button>
      ${file(k('또는 파일에서','or from a file'))}</fieldset>`;
    return html`<fieldset class="picture-strip" ?disabled=${!s.canEdit()}>
      <nav><button aria-pressed=${!this.favorite} @click=${()=>this.browse()}>${k('최근','Recent')}</button>
      <button aria-pressed=${this.favorite} @click=${()=>this.browse(true)}>${k('즐겨찾기','Favorites')}</button><i></i>
      ${s.ctx.chooseAsset?html`<button @click=${()=>{this.closePictures();void this.pick(role).catch(s.fail)}}>${k('라이브러리 전체 보기 →','Whole Library →')}</button>`:nothing}
      ${file(k('파일에서','From a file'))}
      <button @click=${()=>this.closePictures()}>${k('접기','Fold')}</button></nav>
      ${this.pictures.length?html`<div>${this.pictures.map(row=>html`<button @click=${()=>{this.closePictures();void s.attach(role,{assetId:row.id}).catch(s.fail)}}>
        <img loading="lazy" alt=${row.name||row.id} src=${shot(row.id)}></button>`)}</div>`:
        html`<p role="status">${this.reading?'':this.favorite?k('즐겨찾기한 그림이 아직 없어요.','No favorite pictures yet.'):k('라이브러리에 그림이 아직 없어요.','The Library has no pictures yet.')}</p>`}
    </fieldset>`;
  }
  /** Pictures, videos and sounds the next video starts from: small at the left of the words, all of them in their own sheet. */
  private looking=false;
  closeReferences(){
    if(!this.looking)return false;
    this.looking=false;this.update();return true;
  }
  private thumb(kind:Kind,id:string){
    const url=this.s.sources.get(id)?.url;
    return kind==='audio'||!url?html`<i>${stageIcon(kind==='audio'?'music':kind)}</i>`:
      kind==='video'?html`<video src=${url+'#t=0.01'} muted playsinline preload="metadata" aria-hidden="true"></video>`:html`<img src=${url} alt="">`;
  }
  materials(before:()=>void){
    const d=this.s.draft;
    if(d.mode==='text')return nothing;
    const rows=(d.mode==='image'?[['image',d.sourceId],['image',d.lastSourceId]]:
      [...kinds.flatMap(kind=>((d[VIDEO_REFERENCE_FIELDS[kind]]||[]) as string[]).map(id=>[kind,id])),['image',d.guideSourceId]]).filter(row=>row[1]) as [Kind,string][];
    const label=d.mode==='image'?k('시작 그림','Starting picture'):k('레퍼런스','References');
    return html`<button class="materials" title=${label} aria-label=${label+(rows.length?' · '+rows.length:'')} aria-expanded=${this.looking}
      @click=${()=>{before();this.looking=!this.looking;this.update()}}>
      ${rows.length?rows.slice(0,3).reverse().map(row=>html`<span>${this.thumb(...row)}</span>`):html`<span></span><span><svg viewBox="0 0 10 10" fill="none" stroke="currentColor"><path d="M5 1v8M1 5h8"/></svg></span>`}
      ${rows.length>3?html`<b>${rows.length}</b>`:nothing}</button>`;
  }
  description(placeholder:string){
    const s=this.s;
    return html`<input maxlength="4000" aria-label=${k('그림 설명','Picture description')} placeholder=${placeholder} ?disabled=${s.working||!s.canEdit()}
      .value=${live(s.moves?.pictureText||'')} @change=${(e:Event)=>s.setDescription(value(e))}>`;
  }
  references(){
    const s=this.s,d=s.draft;
    if(!this.looking||d.mode==='text')return nothing;
    const tile=(kind:Kind,id:string,remove:()=>void,move:unknown=nothing)=>html`<figure>${this.thumb(kind,id)}
      <figcaption title=${s.sources.get(id)?.name||id}>${s.sources.get(id)?.name||id}</figcaption>
      <nav>${move}<button title=${k('빼기','Remove')} aria-label=${k('빼기','Remove')} @click=${remove}>×</button></nav></figure>`;
    const group=(title:string,count:string,tiles:unknown,add:unknown)=>html`<section><header><h4>${title} <small>${count}</small></h4>${add}</header><div>${tiles}</div></section>`;
    const single=(key:'sourceId'|'lastSourceId'|'guideSourceId',title:string)=>group(title,'',
      d[key]?tile('image',d[key]!,()=>{if(key==='sourceId')s.resetMoves();d[key]='';s.changed()}):nothing,this.source(key,d[key]?k('바꾸기','Replace'):k('파일에서','From a file')));
    return html`<section class="settings-pane references" role="region" aria-label=${k('레퍼런스','References')}>
      <header><strong>${d.mode==='image'?k('시작 그림','Starting picture'):k('레퍼런스','References')}</strong>
        <button aria-label=${k('닫기','Close')} @click=${()=>this.closeReferences()}>×</button></header>
      <fieldset ?disabled=${!s.canEdit()}>
      ${d.mode==='image'?html`${single('sourceId',k('시작 이미지','First image'))}${s.recipe?.supportsLastFrame?single('lastSourceId',k('마지막 이미지','Last image')):nothing}`:
        html`${kinds.map(kind=>{
          const key=VIDEO_REFERENCE_FIELDS[kind],ids=(d[key]||[]) as string[],open=canAddVideoReference(d,kind);
          return ids.length||open?group(tr(kind==='image'?'referenceImages':kind==='video'?'referenceVideos':'referenceAudios'),
            tr('referenceCount',{count:ids.length,max:kind==='image'?9:3}),
            ids.map((id,i)=>tile(kind,id,()=>{if(kind==='image'&&i===0)s.resetMoves();ids.splice(i,1);s.changed()},
              ([-1,1] as const).map(n=>html`<button title=${n<0?k('앞으로','Earlier'):k('뒤로','Later')} aria-label=${n<0?k('앞으로','Earlier'):k('뒤로','Later')} ?disabled=${!ids[i+n]}
                @click=${()=>{if(kind==='image'&&Math.min(i,i+n)===0)s.resetMoves();d[key]=moveVideoReference(ids,i,n);s.changed()}}>${n<0?'←':'→'}</button>`))),
            open?this.source(kind,k('파일에서','From a file')):nothing):nothing;
        })}${single('guideSourceId',k('가이드','Guide'))}
        <label>${k('이미지 크기','Image size')} <select @change=${(e:Event)=>{d.refImageSize=value(e);s.changed()}}><option value="match">Match</option><option value="max" ?selected=${d.refImageSize==='max'}>Max</option></select></label>`}
      ${s.pictureId?html`<label class="words">${k('첫 그림 설명','About picture 1')} ${this.description(k('그림에 무엇이 있는지','What is in the picture'))}</label>`:nothing}
      </fieldset></section>`;
  }
  private length(c:Clip){
    return Math.max(0,(c.trimEnd??c.sourceInfo?.duration??(c.id===this.s.selected?.id?this.player?.duration:0)??0)-(c.trimStart||0));
  }
  private editAudio(key:string,field:HTMLInputElement){
    const s=this.s,track=s.work.audioTrack;
    if(!s.canEdit()||!track)return;
    const next={...track,[key]:field.valueAsNumber};
    const issue=!field.validity.valid?'invalidTiming':videoAudioTimingIssue(next,track.sourceInfo?.duration);
    const length=s.selected&&this.length(s.selected);
    const error=issue||(length&&Number(next.offset)>=length?'noOverlap':'');
    if(error){
      field.value=String(track[key]??(key==='trimEnd'?track.sourceInfo?.duration:key==='volumeDb'?-12:0));
      field.setCustomValidity(t('videoAudio.'+error));field.reportValidity();field.setCustomValidity('');return;
    }
    s.work.audioTrack=next;s.changed();this.sync();
  }
  sync(end=false){
    const v=this.player,s=this.s,c=s.selected;
    if(!v||!c)return;
    if(end||c.trimEnd&&v.currentTime>=c.trimEnd){
      v.pause();this.sound?.pause();
      v.currentTime=c.trimStart;if(this.loop)void v.play().catch(s.fail);
      return;
    }
    if(v.currentTime<c.trimStart)v.currentTime=c.trimStart;
    const track=s.work.audioTrack,url=safeVideoAudioUrl(track?.sourceInfo?.url);
    if(!track||!url){this.resetAudio();return}
    if(!this.sound){this.volume=v.volume;this.sound=new Audio(url)}
    const a=this.sound,point=videoAudioAtTime(track,v.currentTime-c.trimStart,this.length(c));
    v.volume=this.volume!*Math.min(1,10**(Number(track.originalVolumeDb||0)/20));a.muted=v.muted;
    if(!point.active||v.paused){a.pause();return}
    a.volume=point.gain*this.volume!;
    if(Math.abs(a.currentTime-point.time)>.16)a.currentTime=point.time;
    if(a.paused)void a.play().catch(e=>{if(a===this.sound&&!v.paused)s.fail(e)});
  }
  private paintTime(v:HTMLVideoElement){
    if(v!==this.player)return;
    const box=v.closest('.screening')!,range=box.querySelector<HTMLInputElement>('[data-seek]')!;
    const time=(n:number)=>Math.floor(n/60)+':'+String(Math.floor(n%60)).padStart(2,'0');
    range.max=String(Number.isFinite(v.duration)?v.duration:0);
    range.value=String(v.currentTime);
    box.querySelector('output')!.textContent=time(v.currentTime)+' / '+time(Number(range.max));
  }
  preview(url:string,actions:unknown){
    const s=this.s,clip=s.selected;
    const sync=(e:Event,end=false)=>{
      if(e.currentTarget===this.player&&clip?.id===s.selected?.id)this.sync(end);
    };
    const play=()=>{
      const video=this.player;
      if(video?.paused)void video.play().catch(s.fail);
      else video?.pause();
    };
    return html`<div class="screening"><div class="result-frame"><video data-player playsinline @click=${play} src=${url} @loadedmetadata=${(e:Event)=>{
      const v=e.target as HTMLVideoElement;if(v!==this.player||clip?.id!==s.selected?.id)return;
      v.currentTime=clip?.trimStart||0;this.paintTime(v);
    }} @ended=${(e:Event)=>sync(e,true)} @timeupdate=${(e:Event)=>{sync(e);this.paintTime(e.target as HTMLVideoElement)}}
      @pause=${(e:Event)=>{if(e.currentTarget===this.player){this.sound?.pause();this.update()}}}
      @play=${(e:Event)=>{sync(e);this.update()}} @seeked=${(e:Event)=>sync(e)}></video>${actions}</div>
      <div class="transport">
        <button aria-label=${this.player?.paused===false?k('일시 정지','Pause'):k('재생','Play')} @click=${play}>${stageIcon(this.player?.paused===false?'pause':'play')}</button>
        <input data-seek type="range" step="0.01" min="0" max="0" value="0" aria-label=${k('재생 위치','Seek')}
          @input=${(e:Event)=>{if(this.player)this.player.currentTime=(e.target as HTMLInputElement).valueAsNumber}}>
        <output>0:00 / 0:00</output>
        <button aria-label=${k('음소거','Mute')} aria-pressed=${!!this.player?.muted}
          @click=${()=>{if(this.player){this.player.muted=!this.player.muted;this.sync();this.update()}}}>${stageIcon(this.player?.muted?'volume-x':'volume-2')}</button>
        <input type="range" min="0" max="1" step="0.01" value="1" aria-label=${k('음량','Volume')}
          @input=${(e:Event)=>{const v=this.player;if(!v)return;const n=(e.target as HTMLInputElement).valueAsNumber;
            if(this.sound)this.volume=n;else v.volume=n;this.sync()} }>
        <button aria-label=${k('반복','Loop')} title=${k('반복','Loop')} aria-pressed=${this.loop} @click=${()=>{this.loop=!this.loop;this.update()}}>↻</button>
        <button aria-label=${k('전체 화면','Fullscreen')} @click=${()=>void (document.fullscreenElement?document.exitFullscreen():this.player!.closest('.screening')!.requestFullscreen()).catch(s.fail)}>${stageIcon('scan')}</button>
      </div></div>`;
  }
  private probeRange(e:Event){
    const el=e.target as HTMLMediaElement,range=this.range;
    if(!range||el.src!==this.fileUrl||!Number.isFinite(el.duration))return;
    const end=el.closest('form')?.querySelector<HTMLInputElement>('[name=end]');
    const max=Math.floor(el.duration*100)/100;
    if(end){end.max=String(max);end.value=String(Math.min(end.valueAsNumber,max))}
  }
  private async open(c:Clip,upscale:boolean){
    const s=this.s,env=s.execution,stamp=this.sourceStamp(c);
    const engines:Engine[]|undefined=upscale?(await s.upscale()).engines||[]:undefined;
    if(s.selected?.id!==c.id||env!==s.execution||s.signal.aborted)return;
    if(stamp!==this.sourceStamp(s.selected))throw Error(tr('upscaleSourceChanged'));
    this.review={clip:c,stamp,engines,env};this.engine=engines?.find(x=>x.ready)?.id||engines?.[0]?.id||'';this.target='2x';this.resetSetup();
    this.update();await Promise.resolve();this.root.querySelector<HTMLDialogElement>('[data-export]')?.showModal();
  }
  editButton(assetId?:string){
    const leaf=videoEditorAssetLeaf(assetId);
    return leaf?html`<button @click=${()=>this.s.ctx.navigate?.('edit',leaf)}>${k('편집','Edit')}</button>`:nothing;
  }
  tools(){
    const s=this.s,c=s.selected,track=s.work.audioTrack;
    if(!c)return nothing;
    const edit=(e:Event)=>{const el=e.target as HTMLInputElement;if(!s.canEdit())return;
      const start=el.name==='start'?el.valueAsNumber:c.trimStart||0,end=el.name==='end'?el.value?el.valueAsNumber:null:c.trimEnd;
      const duration=s.file?.duration||this.player?.duration;
      if(!el.validity.valid||!Number.isFinite(start)||(end!=null&&end<=start)||(duration&&(start>=duration||Number(end)>duration+.01))){
        el.value=String(el.name==='start'?c.trimStart||0:c.trimEnd??'');s.fail(Error(k('구간을 확인해 주세요','Check the range')));return
      }
      s.trim(start,end)};
    return html`<div class="film-tools">
      <label>${tr('trimStart')} <input name="start" type="number" min="0" required ?disabled=${!s.canEdit()} step=".01" .value=${String(c.trimStart||0)} @change=${edit}></label>
        <label>${tr('trimEnd')} <input name="end" type="number" min=".01" ?disabled=${!s.canEdit()} step=".01" .value=${String(c.trimEnd??'')} @change=${edit}></label>
        <button ?disabled=${!s.canEdit()} @click=${()=>this.root.querySelector<HTMLDialogElement>('[data-audio]')?.showModal()}>${k('소리','Sound')}${track?' ●':''}</button>
        <button @click=${()=>void this.open(c,true).catch(s.fail)}>${k('확대','Upscale')}</button>
      <button @click=${()=>void this.open(c,false).catch(s.fail)}>${k('내보내기','Export')}</button>
      <button @click=${()=>void s.asset().catch(s.fail)}>${k('자산','Assets')}</button>
      ${this.editButton(s.selectedAssetId)}
      ${s.job?.graph||s.job?.prompt?html`<button @click=${()=>s.ctx.openWorkflow?.({name:s.job?.name,environmentId:s.job?.environmentId||s.owner,workflow:s.job?.graph||s.job?.prompt,format:s.job?.graph?'comfy-ui':'comfy-api'})}>Workflow</button>`:nothing}
    </div>`;
  }
  dialogs(){
    const s=this.s,range=this.range,track=s.work.audioTrack,review=this.review,info=s.file||{};
    const rtx=this.engine==='rtx-vsr',engine=review?.engines?.find(x=>x.id===this.engine),limits=engine?.limits,setup=this.setup;
    const width=info.width||s.job?.settings?.width||s.draft.width,height=info.height||s.job?.settings?.height||s.draft.height;
    const out=videoUpscaleOutputSize({width,height},this.target);
    const modes=limits?.targetModes||engine?.targetModes||['2x'];
    const qualities=engine?.qualities?.filter(q=>q==='ULTRA'||q==='HIGHBITRATE_ULTRA')||[];
    const issue=engine?videoUpscaleIssue(engine,[{sourceInfo:{...info,width,height},name:review?.clip.name}],this.target,upscaleText):'';
    const blocked=this.checking||setup?.status==='running'||this.confirming;
    const invalid=!!review?.engines&&(blocked||!engine?.ready||issue||rtx&&!qualities.length||!rtx&&(!engine.models?.length||!engine.vaes?.length));
    const close=html`<button type="button" @click=${(e:Event)=>(e.target as HTMLElement).closest('dialog')?.close()}>${tr('cancel')}</button>`;
    return html`<dialog data-media data-range @close=${()=>this.release()}>
      ${range?html`<form @submit=${async(e:SubmitEvent)=>{
        e.preventDefault();const form=e.currentTarget as HTMLFormElement,data=new FormData(form);
        try{await s.attach(range.role,{...range.body,trimStart:Number(data.get('start')),trimEnd:Number(data.get('end'))});form.closest('dialog')?.close()}catch(e){s.fail(e)}
      }}><h3>${tr('referenceChooseRange')}</h3>
        ${!this.fileUrl?nothing:range.role==='audio'?html`<audio controls @loadedmetadata=${(e:Event)=>this.probeRange(e)} src=${this.fileUrl}></audio>`:
          html`<video controls @loadedmetadata=${(e:Event)=>this.probeRange(e)} src=${this.fileUrl}></video>`}
        <label>${tr('trimStart')}<input name="start" type="number" required min="0" step=".01" value="0"></label>
        <label>${tr('trimEnd')}<input name="end" type="number" required min="2" step=".01" value=${range.maximum}></label>
        ${close}<button ?disabled=${s.locked}>${tr('referenceUseRange')}</button></form>`:nothing}
    </dialog>
    <dialog data-media data-audio @close=${()=>this.mic.cancel()}>
      <h3>${k('영상에 소리 넣기','Soundtrack')}</h3>
      ${this.source('sound',k('음원','Audio'))}
      <button @click=${()=>void this.record().catch(s.fail)}>${this.mic.getState().status==='recording'?k('녹음 종료','Stop recording'):k('녹음','Record')}</button>
      ${track?html`<p>${track.sourceInfo?.filename}</p>
        ${videoAudioTrackFields.map(key=>html`<label>${t('videoAudio.'+key)}
          <input type="number" data-audio-field=${key} required min=${key.endsWith('Db')?'-60':'0'}
            max=${key.endsWith('Db')?0:key==='offset'?3600:track.sourceInfo?.duration} step="any"
            .value=${String(track[key]??(key==='trimEnd'?track.sourceInfo?.duration:key==='volumeDb'?-12:0))}
            @change=${(e:Event)=>this.editAudio(key,e.target as HTMLInputElement)}></label>`)}
        <button @click=${()=>{this.resetAudio();s.work.audioTrack=null;s.changed()}}>${k('제거','Remove')}</button>`:nothing}
      ${close}
    </dialog>
    <dialog data-media data-export @close=${()=>{this.resetSetup();this.review=undefined;this.update()}}>
      ${review?html`<form @submit=${async(e:SubmitEvent)=>{
        e.preventDefault();const form=e.currentTarget as HTMLFormElement,f=new FormData(form);
        if(invalid)return;
        if(review.env!==s.execution||review.stamp!==this.sourceStamp(s.selected)){s.fail(Error(tr('upscaleSourceChanged')));form.closest('dialog')?.close();return}
        try{await s.exportVideo(review.clip,{format:f.get('format'),width:Number(f.get('width')),height:Number(f.get('height')),fps:Number(f.get('fps'))},
          review.engines?rtx?{engine:this.engine,scale:2,quality:f.get('quality'),strength:Number(f.get('strength')),...(this.target==='4k'?{target:'4k'}:{})}:
            {engine:this.engine,model:f.get('model'),vae:f.get('vae'),scale:2}:undefined);form.closest('dialog')?.close()}catch(e){s.fail(e)}
      }}><h3>${review.clip.name}</h3>
      ${review.engines?html`<select ?disabled=${blocked} @change=${(e:Event)=>{this.resetSetup();this.engine=value(e);this.target='2x';this.update()}}>${review.engines.map(x=>html`<option ?selected=${x.id===this.engine}>${x.id}</option>`)}</select>
        ${rtx?html`<select name="quality">${qualities.map(q=>html`<option ?selected=${q===engine?.defaults?.quality}>${q}</option>`)}</select>
          <input name="strength" type="number" min="0" max="1" step=".05" value="1">
          <select @change=${(e:Event)=>{this.target=value(e);this.update()}}>${['2x','4k'].map(q=>html`<option ?disabled=${!modes.includes(q)} ?selected=${q===this.target}>${q}</option>`)}</select>
          ${!engine?.ready?html`<section>
            <p role="status">${this.checking?upscaleText('rtxSetupChecking'):setup?.message||setup?.status||upscaleText('rtxSetupHelp')}</p>
            ${setup?.error?html`<p role="alert">${typeof setup.error==='string'?setup.error:setup.error.message}</p>`:nothing}
            ${setup?.requiresRestart?html`<p>${upscaleText('rtxRestartRequired')}</p>
              ${s.ctx.launcher?html`<button type="button" @click=${s.ctx.launcher}>${upscaleText('rtxLauncher')}</button>`:nothing}`:nothing}
            ${this.confirming?html`<p>${upscaleText('rtxReviewDownload',{mb:Math.ceil(Number(setup?.downloadBytes)/1000000)||436})}</p>
              <p>${upscaleText('rtxReviewRestart')}</p><p>${upscaleText('rtxReviewScope')}</p>
              <a href="https://pypi.org/project/nvidia-vfx/0.2.0.0/#description" target="_blank" rel="noopener noreferrer">${upscaleText('rtxRuntimeTerms')}</a>
              <button type="button" data-rtx="prepare" ?disabled=${!this.canPrepare} @click=${()=>void this.checkSetup(true).catch(s.fail)}>${upscaleText('rtxPrepare')}</button>`:
              html`<button type="button" data-rtx="status" ?disabled=${blocked} @click=${()=>void this.checkSetup().catch(s.fail)}>${k('준비 상태','Setup status')}</button>
                ${this.canPrepare?html`<button type="button" data-rtx="review" @click=${()=>{this.confirming=true;this.update()}}>${upscaleText('rtxSetup')}</button>`:nothing}`}
          </section>`:nothing}`:
          html`<select name="model">${engine?.models?.map(x=>html`<option>${x}</option>`)}</select><select name="vae">${engine?.vaes?.map(x=>html`<option>${x}</option>`)}</select>`}
          <p>${out.width} × ${out.height} · MP4 ${invalid?issue||engine?.reason||tr('unavailable'):''}</p>`:
        html`<select name="format"><option>mp4</option><option>webm</option><option>avi</option><option>webp</option></select>
        ${Object.entries({width,height,fps:info.fps||s.draft.fps}).map(([name,n])=>html`<label>${name}<input name=${name} type="number" required min="1" value=${n}></label>`)}`}
        ${close}<button ?disabled=${s.locked||invalid}>${k('내보내기','Export')}</button>
      </form>`:nothing}
    </dialog>`;
  }
}
