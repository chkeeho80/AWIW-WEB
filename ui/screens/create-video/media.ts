import {selectedAsset} from '../../data/creation-context.ts';
import {readMedia} from '../../../shared/read-media.js';
import {stageIcon} from '../../parts/create/stage.ts';
import {html,nothing} from 'lit';
import {live} from 'lit/directives/live.js';
import {choices} from '../../parts/choices.ts';
import {wheelSideways} from '../../parts/wheel-sideways.ts';
import {koEn as k} from '../../../shared/i18n.js';
import {VIDEO_REFERENCE_FIELDS,canAddVideoReference,moveVideoReference} from '../../../shared/video-references.js';
import {videoText as tr,type Clip,type VideoSession} from '../../data/create-video.ts';

type Kind='image'|'video'|'audio';
const kinds:Kind[]=['image','video','audio'];
const files:Record<Kind,RegExp>={image:/\.(png|jpe?g|webp|avif)$/i,video:/\.(mp4|webm|mov|m4v|mkv|avi)$/i,audio:/\.(wav|mp3|flac|ogg|oga|opus|m4a|aac)$/i};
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
export class VideoMedia {
  private s:VideoSession;
  private update:()=>void;
  private root:ShadowRoot;
  private fileUrl='';
  private range?:{role:'video'|'audio';body:object;maximum:number};
  private loop=false;
  /** The newest pictures of the Library, beside the places they can be put in. */
  private recent:Awaited<ReturnType<VideoSession['pictures']>>=[];
  /** The place the next picture goes to, when it is not the usual one. */
  private aim:''|'lastSourceId'|'guideSourceId'='';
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
    this.aim='';this.token++;this.loop=false;this.player?.pause();this.release();
    for(const d of this.root.querySelectorAll<HTMLDialogElement>('dialog[data-media][open]'))d.close();
  }
  private async pick(role:Role,file?:File){
    const s=this.s,d=s.draft,token=++this.token;
    const kind=role==='video'||role==='audio'?role:'image';
    const maximum=kind==='image'?16:kind==='video'?64:32;
    if(file&&(file.size>maximum*1024**2||!files[kind].test(file.name)))throw Error(tr(file.size>maximum*1024**2?'referenceMediaFileSize':'referenceMediaFileType',{max:maximum}));
    const choice=file?null:await s.ctx.chooseAsset?.({mediaType:kind,words:pickerWords(kind,role)});
    if(!file&&(!choice||token!==this.token||s.draft!==d||!s.canEdit()))return;
    const asset=choice?selectedAsset(choice,kind):null;
    if(choice&&!asset)throw Error(tr('referenceMissing'));
    const body=file?{dataUrl:await readMedia(file),name:file.name}:{assetId:asset!.id};
    if(token!==this.token||s.draft!==d||!s.canEdit())return;
    if(role==='audio'||role==='video'){
      const maximum=Math.min(s.remaining(role),asset?.duration||15);
      if((role==='audio'?s.remaining(role):maximum)<2)throw Error(tr('referenceMultimodalLimit'));
      this.release();this.range={role,body,maximum};
      if(file)this.fileUrl=URL.createObjectURL(file);
      this.update();await Promise.resolve();this.root.querySelector<HTMLDialogElement>('[data-range]')?.showModal();
    }else await s.attach(role,body);
  }
  async open(){
    this.aim='';
    try{this.recent=await this.s.pictures();this.update()}catch(e){this.s.fail(e)}
  }
  private get place():Role{
    const {mode}=this.s.draft;
    return mode==='reference'?this.aim==='guideSourceId'?this.aim:'image':this.aim==='lastSourceId'&&this.s.recipe?.supportsLastFrame?this.aim:'sourceId';
  }
  /** A file goes where its kind belongs. */
  file=(file:File)=>{
    const kind=kinds.find(kind=>files[kind].test(file.name))||'image';
    void this.pick(this.s.draft.mode==='reference'&&kind!=='image'?kind:this.place,file).then(()=>{this.aim='';this.update()}).catch(this.s.fail);
  };
  private async use(way:string){
    const s=this.s,before=s.recipe,refs=way==='reference';
    this.aim='';
    if(await s.start(refs?way:s.pictureId?'image':'text')&&s.recipe!==before)
      s.ctx.toast?.((refs?k('참고 그림을 받는 모델로 바꿨어요','Switched to a model that takes references'):k('첫 장면에서 시작하는 모델로 바꿨어요','Switched to a model that starts from a picture'))+' · '+s.recipe?.name.split(' · ')[0]);
  }
  private thumb(kind:Kind,id:string){
    const url=this.s.sources.get(id)?.url;
    return kind==='audio'||!url?html`<i>${stageIcon(kind==='audio'?'music':kind)}</i>`:
      kind==='video'?html`<video src=${url+'#t=0.01'} muted playsinline preload="metadata" aria-hidden="true"></video>`:html`<img src=${url} alt="">`;
  }
  private get used(){
    const d=this.s.draft;
    return (d.mode==='text'?[]:d.mode==='image'?[['image',d.sourceId],['image',d.lastSourceId]]:
      [...kinds.flatMap(kind=>((d[VIDEO_REFERENCE_FIELDS[kind]]||[]) as string[]).map(id=>[kind,id])),['image',d.guideSourceId]]).filter(row=>row[1]) as [Kind,string][];
  }
  get empty(){return !this.used.length}
  /** What the video starts from or looks at: a small hand of cards at the left of the words. */
  cards(open:boolean,press:()=>void){
    const rows=this.used,label=k('그림 넣기','Add pictures');
    return html`<button class="cards" title=${label} aria-label=${label+(rows.length?' · '+rows.length:'')} aria-expanded=${open} @click=${press}>
      ${rows.length?rows.slice(0,3).reverse().map(row=>html`<span>${this.thumb(...row)}</span>`):html`<span></span><span><svg viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"><path d="M5 1v8M1 5h8"/></svg></span>`}
      ${rows.length>3?html`<b>${rows.length}</b>`:nothing}</button>`;
  }
  /** Unfolded in the composer: the places, and the newest pictures to put in them. */
  tray(close:()=>void){
    const s=this.s,d=s.draft,refs=d.mode==='reference',words=s.pictureId?s.moves?.pictureText:s.moves?.given;
    const off=(act:()=>void)=>html`<button class="off" title=${k('빼기','Remove')} aria-label=${k('빼기','Remove')} @click=${act}>×</button>`;
    const single=(key:'sourceId'|'lastSourceId'|'guideSourceId',label:string)=>html`<div class="slot" data-slot=${key} ?data-aim=${this.place===key}>
      <button @click=${()=>{this.aim=key==='sourceId'||this.aim===key?'':key;this.update()}}>${d[key]?this.thumb('image',d[key]!):html`<i>＋</i>`}${label}</button>${d[key]?off(()=>s.detach(key)):nothing}</div>`;
    const several=(kind:Kind,label:string)=>{
      const key=VIDEO_REFERENCE_FIELDS[kind],ids=(d[key]||[]) as string[];
      const turn=(i:number,n:-1|1)=>{if(kind==='image'&&Math.min(i,i+n)===0)s.resetMoves();d[key]=moveVideoReference(ids,i,n);s.changed()};
      return html`${ids.map((id,i)=>html`<div class="slot" title=${s.sources.get(id)?.name||id}><div>${this.thumb(kind,id)}</div>${label} ${i+1}
          ${ids.length>1?html`<span class="turn">${([-1,1] as const).map(n=>html`<button aria-label=${n<0?k('앞으로','Earlier'):k('뒤로','Later')} ?disabled=${!ids[i+n]} @click=${()=>turn(i,n)}>${n<0?'←':'→'}</button>`)}</span>`:nothing}
          ${off(()=>{if(kind==='image'&&i===0)s.resetMoves();ids.splice(i,1);s.changed()})}</div>`)}
        ${kind==='image'?ids.length?nothing:html`<div class="slot" ?data-aim=${this.place==='image'}><button @click=${()=>{this.aim='';this.update()}}><i>＋</i>${label}</button></div>`:
          canAddVideoReference(d,kind)&&s.ctx.chooseAsset?html`<div class="slot"><button @click=${()=>void this.pick(kind).catch(s.fail)}><i>＋</i>${label}</button></div>`:nothing}`;
    };
    const accept=refs?kinds.filter(kind=>canAddVideoReference(d,kind)).map(kind=>kind+'/*').join():'image/*';
    return html`<section class="tray"><header>
        ${choices({label:k('그림을 어떻게 쓸까요','How to use the pictures'),value:refs?'reference':'image',disabled:!s.canEdit(),options:[{id:'image',label:k('첫 장면으로','As the first frame')},{id:'reference',label:k('참고로','As references')}],
          onPick:way=>void this.use(way).catch(s.fail)})}
        <span>${refs?k('얼굴, 옷, 장소를 닮게 만들어요','Keeps the face, the clothes and the place'):k('이 그림에서 영상이 시작돼요','The video starts from this picture')}</span><i></i>
        ${s.ctx.chooseAsset?html`<button ?disabled=${!s.canEdit()} @click=${()=>void this.pick(this.place).then(()=>{this.aim='';this.update()}).catch(s.fail)}>${k('라이브러리 전체','Whole Library')}</button>`:nothing}
        <button ?disabled=${!s.canEdit()} @click=${(e:Event)=>((e.currentTarget as Element).nextElementSibling as HTMLInputElement).click()}>${k('파일에서','From a file')}</button>
        <input type="file" hidden accept=${accept} @change=${(e:Event)=>{const input=e.target as HTMLInputElement,file=input.files?.[0];if(file)this.file(file);input.value=''}}>
        <button class="shut" aria-label=${k('닫기','Close')} @click=${close}>×</button></header>
      <fieldset class="put" ?disabled=${!s.canEdit()}>
        <div class="slots" @wheel=${wheelSideways}>${refs?html`${several('image',k('그림','Picture'))}${several('video',k('영상','Video'))}${several('audio',k('소리','Sound'))}${single('guideSourceId',k('첫 장면','First frame'))}`:
          html`${single('sourceId',k('첫 장면','First frame'))}${s.recipe?.supportsLastFrame?single('lastSourceId',k('마지막 장면','Last frame')):nothing}`}</div>
        ${this.recent.length?html`<div class="near" @wheel=${wheelSideways}>${this.recent.map(row=>html`<button title=${row.name||''} aria-label=${k('이 그림 쓰기','Use this picture')+(row.name?' · '+row.name:'')}
          @click=${()=>{const place=this.place;this.aim='';void s.attach(place,{assetId:row.id}).catch(s.fail)}}><img loading="lazy" alt="" src=${'/api/gallery/images/'+encodeURIComponent(row.id)+'/thumbnail'}></button>`)}</div>`:nothing}
      </fieldset>
      ${s.pictureId||s.plan?html`<input class="say" maxlength="4000" aria-label=${s.pictureId?k('그림 설명','Picture description'):k('장면 설명','Scene description')} ?disabled=${s.working||!s.canEdit()}
        placeholder=${s.pictureId?k('그림에 무엇이 있나요? 비워 두면 동작을 풀 때 읽어요','What is in the picture? Left empty, it is read when the line is split'):k('장면에 무엇이 있나요?','What is in the scene?')}
        .value=${live(words||'')} @change=${(e:Event)=>s.setDescription((e.target as HTMLInputElement).value)}>`:nothing}</section>`;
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
        <label>${tr('trimEnd')}<input name="end" type="number" required min=${range.role==='audio'?'.01':'2'} step=".01" value=${range.maximum}></label>
        ${close}<button ?disabled=${s.locked}>${tr('referenceUseRange')}</button></form>`:nothing}
    </dialog>`;
  }
}
