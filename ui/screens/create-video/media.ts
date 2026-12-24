import {selectedAsset} from '../../data/creation-context.ts';
import {readMedia} from '../../../shared/read-media.js';
import {stageIcon} from '../../parts/create/stage.ts';
import {html,nothing} from 'lit';
import {live} from 'lit/directives/live.js';
import {koEn as k} from '../../../shared/i18n.js';
import {VIDEO_REFERENCE_FIELDS,canAddVideoReference,moveVideoReference} from '../../../shared/video-references.js';
import {videoText as tr,type Clip,type VideoSession} from '../../data/create-video.ts';

type Kind='image'|'video'|'audio';
const kinds:Kind[]=['image','video','audio'];
type Role=Parameters<VideoSession['attach']>[0];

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
export class VideoMedia {
  private s:VideoSession;
  private update:()=>void;
  private root:ShadowRoot;
  private fileUrl='';
  private range?:{role:'video'|'audio';body:object;maximum:number};
  private loop=false;
  private pictures?:Awaited<ReturnType<VideoSession['pictures']>>;
  private recent?:Awaited<ReturnType<VideoSession['pictures']>>;
  private reading=false;
  private favorite=false;
  private token=0;
  constructor(s:VideoSession,update:()=>void,root:ShadowRoot){this.s=s;this.update=update;this.root=root}
  get player(){return this.root.querySelector('video[data-player]') as HTMLVideoElement|null}
  private release(){
    if(this.fileUrl)URL.revokeObjectURL(this.fileUrl);
    this.fileUrl='';this.range=undefined;
  }
  select(c:Clip){
    this.player?.pause();this.s.choose(c);
  }
  stop(){
    this.looking=false;this.pictures=undefined;this.token++;this.loop=false;this.player?.pause();this.release();
    for(const d of this.root.querySelectorAll<HTMLDialogElement>('dialog[data-media][open]'))d.close();
  }
  private async pick(role:Role,file?:File){
    const s=this.s,d=s.draft,token=++this.token;
    const kind=role==='video'||role==='audio'?role:'image';
    const maximum=kind==='image'?16:kind==='video'?64:32;
    if(file&&(file.size>maximum*1024**2||!(kind==='image'?/\.(png|jpe?g|webp|avif)$/i:kind==='audio'?/\.(wav|mp3|flac|ogg|oga|opus|m4a|aac)$/i:/\.(mp4|webm|mov|m4v|mkv|avi)$/i).test(file.name)))throw Error(tr(file.size>maximum*1024**2?'referenceMediaFileSize':'referenceMediaFileType',{max:maximum}));
    const choice=file?null:await s.ctx.chooseAsset?.({mediaType:kind,words:pickerWords(kind,role)});
    if(!file&&(!choice||token!==this.token||s.draft!==d||!s.canEdit()))return;
    const asset=choice?selectedAsset(choice,kind):null;
    if(choice&&!asset)throw Error(tr('referenceMissing'));
    const body=file?{dataUrl:await readMedia(file),name:file.name}:{assetId:asset!.id};
    if(token!==this.token||s.draft!==d||!s.canEdit())return;
    if(role==='audio'||role==='video'){
      const maximum=Math.min(s.remaining(role),asset?.duration||15);
      if(maximum<2)throw Error(tr('referenceMultimodalLimit'));
      this.release();this.range={role,body,maximum};
      if(file)this.fileUrl=URL.createObjectURL(file);
      this.update();await Promise.resolve();this.root.querySelector<HTMLDialogElement>('[data-range]')?.showModal();
    }else await s.attach(role,body);
  }
  private source(role:Role,label:string){
    const s=this.s;
    const pick=(file?:File)=>this.pick(role,file).catch(s.fail);
    return html`<div class="source" @dragover=${(e:DragEvent)=>e.preventDefault()} @drop=${(e:DragEvent)=>{e.preventDefault();const file=e.dataTransfer?.files[0];if(file)void pick(file)}}>
      <button type="button" @click=${(e:Event)=>((e.currentTarget as HTMLElement).nextElementSibling as HTMLInputElement).click()}>${label} ＋</button>
      <input type="file" hidden data-source=${role} accept=${role==='video'?'video/*':role==='audio'?'audio/*':'image/*'}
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
    const play=()=>{
      const video=this.player;
      if(video?.paused)void video.play().catch(s.fail);
      else video?.pause();
    };
    return html`<div class="screening"><div class="result-frame"><video data-player playsinline ?loop=${this.loop} @click=${play} src=${url} @loadedmetadata=${(e:Event)=>{
      const v=e.target as HTMLVideoElement;if(v!==this.player||clip?.id!==s.selected?.id)return;
      this.paintTime(v);
    }} @timeupdate=${(e:Event)=>this.paintTime(e.target as HTMLVideoElement)} @pause=${()=>this.update()} @play=${()=>this.update()}></video>${actions}</div>
      <div class="transport">
        <button aria-label=${this.player?.paused===false?k('일시 정지','Pause'):k('재생','Play')} @click=${play}>${stageIcon(this.player?.paused===false?'pause':'play')}</button>
        <input data-seek type="range" step="0.01" min="0" max="0" value="0" aria-label=${k('재생 위치','Seek')}
          @input=${(e:Event)=>{if(this.player)this.player.currentTime=(e.target as HTMLInputElement).valueAsNumber}}>
        <output>0:00 / 0:00</output>
        <button aria-label=${k('음소거','Mute')} aria-pressed=${!!this.player?.muted}
          @click=${()=>{if(this.player){this.player.muted=!this.player.muted;this.update()}}}>${stageIcon(this.player?.muted?'volume-x':'volume-2')}</button>
        <input type="range" min="0" max="1" step="0.01" value="1" aria-label=${k('음량','Volume')}
          @input=${(e:Event)=>{if(this.player)this.player.volume=(e.target as HTMLInputElement).valueAsNumber}}>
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
  dialogs(){
    const s=this.s,range=this.range;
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
    </dialog>`;
  }
}
