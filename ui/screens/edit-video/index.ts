import {LitElement,html,nothing} from 'lit';
import {base} from '../../parts/base.ts';
import {controls} from '../../parts/controls.ts';
import {dockStyles} from '../../parts/edit/dock.ts';
import {signatureStyles,signaturePanel} from '../../parts/edit/signature.js';
import {createStyles} from '../../parts/create/stage.ts';
import {timeSpent} from '../../parts/create/generation-progress.ts';
import {boxStyles,followLight} from '../../parts/create/composer-box.ts';
import {workStyles,WorkMenu} from '../../parts/create/work-menu.ts';
import {createImageEditSourcePicker} from '../../parts/asset-picker/index.ts';
import '../../parts/question/question.ts';
import {type ChooseAsset,type CreationContext,selectedAsset} from '../../data/creation-context.ts';
import {imageInput,pictureChoice} from '../../data/edit-image.js';
import {koEn as tr,t} from '../../../shared/i18n.js';
import {TOOLS,previousVideoOptions,retireHiddenVideoEditSettings,running,videoEditIdentifier,videoEditSeconds} from '../../../shared/edit-video-state.js';
import {videoEditUpscaleStatus} from '../../../shared/edit-video-upscale.js';
import {environmentForNewWork} from '../../../shared/composer-execution-environment.js';
import {rows,toolNames,outputSize,setSrt,changedTool,stampState,putStamp} from './rows.js';
import {Stage} from './stage.js';
import {AddedSound} from './sound.js';
import {LyricsWindow} from './lyrics.js';
import {VideoWork} from './work.js';
import {style} from './style.ts';

type Context=Pick<CreationContext<unknown>,'fetcher'|'storage'|'toast'|'workControls'|'pollMs'|'navigate'|'chooseFolder'>&{iconPath?:(name:string)=>string;chooseAsset:ChooseAsset;launcher?:()=>void};
/** What a running enlargement is doing, and for how long: a step that takes a while does not look stopped. */
function stepWords({part,index,windows,since}:{part:string;index:number;windows:number;since:string}){
  const words:Record<string,string>={normalizing:tr('준비하는 중','Getting ready'),loading:tr('모델 불러오는 중','Loading the model'),reading:tr('영상 읽는 중','Reading the video'),
    drawing:tr('또렷하게 그리는 중','Drawing it sharper'),finishing:tr('영상으로 펼치는 중','Turning it into video'),joining:tr('구간을 잇는 중','Joining the stretches')};
  return [windows>1?tr(`${index+1}/${windows} 구간`,`Stretch ${index+1} of ${windows}`):'',words[part]||'',timeSpent(Date.now()-Date.parse(since))].filter(Boolean).join(' · ');
}
class EditVideo extends LitElement {
  static styles=[base,controls,createStyles,workStyles,boxStyles,dockStyles,signatureStyles,style];
  w!:VideoWork;
  stage=new Stage(this);
  sound=new AddedSound(this);
  lyrics=new LyricsWindow(this);
  private menu=new WorkMenu(()=>this.requestUpdate(),{sentence:row=>row.title,known:row=>this.w!.known(row.id)});
  private picker?:ReturnType<typeof createImageEditSourcePicker>;
  private purpose='';
  get root(){return this.shadowRoot!}
  get maker():Record<string,unknown>{return this.w.maker}
  set maker(value:Record<string,unknown>){this.w.maker=value}
  get time(){return this.stage.time}
  get seconds(){
    const w=this.w,end=w.draft.trim.end??w.work.source.duration;
    const left=Math.min(4,end-Math.max(w.draft.trim.start,this.time));
    return left<.1?Math.max(.01,Math.round(left*100)/100):Math.floor(left*10)/10;
  }
  async start(ctx:Context,restore=false){
    await this.updateComplete;
    if(!this.isConnected)return;
    const w=this.w=new VideoWork(this,ctx);
    document.addEventListener('keydown',e=>{
      if(this.root.querySelector('dialog[open],:popover-open')||this.root.querySelector('awiw-asset-browser')?.shadowRoot?.querySelector('dialog[open]')||e.composedPath().some(el=>el instanceof HTMLElement&&el.matches('input,textarea,button,select,[contenteditable],dialog')))return;
      if(!w.work?.sourceId||w.locked)return;
      if(e.key===' '){e.preventDefault();this.stage.toggle()}
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();w.undo(e.shiftKey?'redo':'undo')}
    },{signal:w.scope.signal});
    await w.start(restore);await this.updateComplete;this.stage.arrive();
    await this.updateComplete;
  }
  disconnectedCallback(){
    this.picker?.unmount();this.menu.leave();this.w?.close();this.stage.stop();super.disconnectedCallback();
  }
  updated(){if(this.w)this.stage.sync()}
  async ask(text:string,label=tr('확인','Confirm'),danger=false){
    const dialog=this.root.querySelector<HTMLDialogElement>('.confirm')!;
    if(!this.isConnected||dialog.open)return false;
    const question=dialog.querySelector('awiw-question')!;
    question.text=text;question.yesLabel=label;question.noLabel=tr('취소','Cancel');question.danger=danger;
    dialog.showModal();
    try{return await question.ask(danger?'no':'yes')}finally{dialog.close()}
  }
  async pick(key='video'){
    const w=this.w,video=key==='video',owner=w.owner;
    if(video&&!await this.allowReplace())return;
    this.picker?.unmount();
    this.picker=createImageEditSourcePicker({assetsOnly:true,assetMediaType:video?'video':'image',
      iconPath:w.ctx.iconPath,fetcher:w.ctx.fetcher,
      getMessage:video?(key:string)=>{
        const message=({assetsTitle:'assets',assetsDescription:'videoAssetsHelp',choose:'chooseSource',search:'searchVideos',
          loading:'loadingVideos',choosing:'openingVideo',reading:'openingVideo',empty:'noVideos',noMatches:'noMatchingVideos',
          pageEmpty:'noAvailableVideos',loadFailed:'videoLoadFailed',openFailed:'videoOpenFailed'} as Record<string,string>)[key];
        return message?t('editVideo.'+message):undefined;
      }:undefined,
      onChoose:async(choice,current)=>{
        if(!w.owns(owner)||!current()||!('assetId' in choice))return false;
        if(video){
          const asset=selectedAsset(choice,'video');
          return asset? w.import(asset.id):false;
        }
        const logo=await w.images.logo(pictureChoice(choice));
        if(!w.owns(owner)||!current())return false;
        this.logo(key,logo);return true;
      },onError:message=>{if(message)w.fail(Error(message))}});
    this.picker.mount(this.root.querySelector('.assets'));this.picker.openAssets();
  }
  private allowReplace(){
    return !this.w.work?.sourceId||this.ask(tr('현재 작업을 두고 다른 영상을 열까요?','Open another video in a new work?'));
  }
  private logo(key:string,item:unknown){
    if(key==='logo')delete this.maker.bright;
    this.maker[key]=item;this.requestUpdate();
  }
  async file(key='video'){
    if(key==='video'&&!await this.allowReplace())return;
    this.purpose=key;
    const el=this.root.querySelector<HTMLInputElement>('input[type=file]')!;
    el.accept=key==='video'?'video/*':key==='srt'?'.srt':key==='sound'?'audio/*':'image/png,image/jpeg,image/webp';
    el.value='';el.click();
  }
  private receive(file?:File){
    if(!file)return;
    const key=this.purpose,w=this.w,owner=w.owner;
    return w.run(async()=>{
      if(key==='video')return w.import(file);
      if(key==='sound')return this.sound.take(file);
      if(key==='srt'){
        if(file.size>256*1024)throw Error(t('editVideo.srtLimit'));
        const bytes=await file.arrayBuffer();
        let srt;
        try{srt=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}catch{throw Error(t('editVideo.srtLimit'))}
        if(w.owns(owner))setSrt(w,srt);
      }else{
        const item=await imageInput(file);
        if(w.owns(owner))this.logo(key,item);
      }
    });
  }
  choose(panel:string){
    const w=this.w;
    if(this.sound.recording)return;
    this.stage.writing?.blur();
    if(panel!=='captions')w.selected=-1;
    this.stage.trying=null;
    w.compare='edit';w.panel=panel;w.crop=false;this.stage.over='';w.paint();
    if(panel==='text')void w.run(()=>w.signatures());
    if(panel==='upscale')void w.catalog();
  }
  renderJob(mode:string){
    const w=this.w;
    w.previewStart=Math.max(0,this.time-w.draft.trim.start);
    void w.run(()=>w.output.start(mode));
  }
  openSignatures(){this.root.querySelector<HTMLDialogElement>('#signatures')!.showModal()}
  closeSignatures(){this.root.querySelector<HTMLDialogElement>('#signatures')!.close()}
  private async folder(){
    const w=this.w,owner=w.owner;
    const next=await w.ctx.chooseFolder?.(w.folder||w.capabilities.outputDirectory||'');
    if(w.owns(owner)&&next!=null){w.folder=next;w.store();w.paint()}
  }
  private hold={
    pointerdown:(e:PointerEvent)=>{if(e.button===0){(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);this.look(true)}},
    key:(e:KeyboardEvent)=>{if([' ','Enter'].includes(e.key)){e.preventDefault();this.look(e.type==='keydown')}},
    rest:()=>this.look(false),
  };
  /** The picture as it came, for as long as it is held. */
  private look(on:boolean){if(this.stage.original!==on){this.stage.original=on;this.w.paint()}}
  private box(){
    const w=this.w,d=w.draft,up=videoEditUpscaleStatus(w),out=w.output,after=w.compare==='after',{result}=out;
    const busy=out.busy||w.importing,disabled=!!w.locked||busy||out.disconnected,high=d.output.quality==='high',folder=w.folder||w.capabilities.outputDirectory||'';
    const progress=Math.round((w.importing?w.progress:w.job?.progress||0)*100);
    const preview=html`<button type="button" ?disabled=${disabled} @click=${()=>this.renderJob('preview')}>${tr(this.seconds+'초만 먼저 보기','Try '+this.seconds+' s first')}</button>`;
    return html`<div class="foot"><div class="dock" @pointermove=${followLight}>
      <fieldset class="row" data-row=${after?'after':w.panel} ?disabled=${!!w.locked&&!this.sound.recording}>${rows(this)}</fieldset>
      <div class="ask"><nav class="kinds">${TOOLS.map(key=>html`<button type="button" data-tool=${key} data-changed=${!!changedTool(w,key)}
          aria-current=${!after&&w.panel===key?'true':nothing} @click=${()=>this.choose(key)}>${(toolNames() as Record<string,unknown>)[key]}</button>`)}</nav>
        ${busy?html`<button type="button" class="run" data-stop style=${'--progress:'+progress/100} ?disabled=${!running(w.job)||out.stopping||w.job?.status==='stopping'}
            @click=${()=>out.observe(false,true)}>${running(w.job)?tr('멈추기','Stop')+' '+progress+'%':tr('준비하는 중','Getting ready')}</button>`:
          html`<button type="button" class="run" ?disabled=${disabled||d.upscale.enabled&&!up.exportReady}
            title=${d.upscale.enabled&&up.exportReason||tr('내보내면 자산에 바로 들어갑니다.','Exports go straight into the Library.')} @click=${()=>this.renderJob('export')}>${tr('내보내기','Export')}</button>`}</div>
      <div class="how"><nav class="chips">
        ${after?nothing:html`<button type="button" class="hold" aria-pressed=${this.stage.original} @pointerdown=${this.hold.pointerdown} @pointerup=${this.hold.rest} @pointercancel=${this.hold.rest} @lostpointercapture=${this.hold.rest}
            @keydown=${this.hold.key} @keyup=${this.hold.key}>${tr('누르고 있으면 원본','Hold for the original')}</button>
          <button type="button" ?disabled=${w.locked||!w.history.canUndo} @click=${()=>w.undo('undo')}>${tr('실행 취소','Undo')}</button>
          <button type="button" ?disabled=${w.locked||!w.history.canRedo} @click=${()=>w.undo('redo')}>${tr('다시 실행','Redo')}</button>`}
        <button type="button" title=${tr('파일 형식 바꾸기','Change the file type')} ?disabled=${w.locked} @click=${()=>w.patch('output','format',d.output.format==='webm'?'mp4':'webm')}>${d.output.format==='webm'?'WebM':'MP4'}</button>
        <button type="button" title=${tr('화질 바꾸기','Change the quality')} ?disabled=${w.locked} @click=${()=>w.patch('output','quality',high?'balanced':'high')}>${high?tr('고화질','High quality'):tr('보통 화질','Balanced')}</button>
        <span class="digits">${outputSize(w,this.stage.draft)}</span>
        ${d.upscale.enabled&&w.panel==='upscale'&&!after?nothing:d.upscale.enabled&&!up.previewReady?nothing:preview}
        <button type="button" title=${folder} @click=${()=>w.run(()=>this.folder())}>${tr('저장할 폴더','Save folder')}</button>
        ${w.folder?html`<button type="button" title=${folder} @click=${()=>{w.folder='';w.store();w.paint()}}>${tr('원래 폴더로','Usual folder')}</button>`:nothing}
        ${running(w.job)&&w.job?.step?html`<span class="digits">${stepWords(w.job.step)}</span>`:nothing}
        ${w.job?.status==='canceled'?html`<span>${tr('멈췄어요','Stopped')}</span>`:nothing}
        ${!after&&result?.url?html`<button type="button" class="kept" @click=${()=>{w.compare='after';w.paint()}}>${tr('만든 영상 보기 →','See the result →')}</button>`:nothing}
      </nav></div></div></div>`;
  }
  private notices(){
    const w=this.w,previous=w.draft?previousVideoOptions(w.draft):[],out=w.output,said=[];
    const reload=()=>w.run(()=>w.action('reload',w.work.id)),say=(text:unknown,actions:unknown,error=false)=>html`<div class="message" ?data-error=${error}>${text}${actions}</div>`;
    const act=(label:unknown,run:()=>unknown)=>html`<button type="button" @click=${run}>${label}</button>`;
    const old:Record<string,unknown>={old_title:tr('제목','title'),old_mark:tr('예전 워터마크(글자·그림)','an earlier watermark (words or picture)'),old_bars:tr('위아래 띠','top and bottom bars'),old_color:tr('색 맞추기','colour match'),old_fps:tr('프레임 수','frame rate')};
    if(w.error)said.push(say(w.error,!w.work?act(tr('다시 시도','Retry'),()=>w.start()):w.conflict?act(tr('서버 버전 다시 읽기','Reload saved version'),reload):
      w.dirty?act(tr('저장 재시도','Retry save'),()=>w.flush()):act('×',()=>{w.error='';w.paint()}),true));
    if(out.disconnected)said.push(say(tr('요청이 닿았는지 모릅니다.','It is not known whether the request arrived.'),act(tr('요청 다시 확인','Check request'),()=>out.ticket.request?out.submit():out.observe())));
    if(w.recovery)said.push(say(tr('기기에 다른 버전의 초안이 있어요.','A local draft has a different revision.'),html`
      ${act(tr('초안 복구','Recover draft'),()=>{w.draft={...w.recovery.settings,upscale:{...w.capabilities.defaults.upscale,...w.recovery.settings.upscale}};w.recovery=null;w.changed('recover')})}
      ${act(tr('서버 버전 사용','Use server version'),reload)}`));
    if(previous.length){
      const list=previous.map((key:string)=>old[key]).join(' · '),off=tr('끄기','Turn them off');
      said.push(say(tr('이 화면에 없는 예전 설정이 켜져 있습니다: ','Earlier settings this screen no longer has are still on: ')+list,act(off,async()=>{if(await this.ask(off)&&retireHiddenVideoEditSettings(w.draft))w.changed('retire')})));
    }
    if(w.importing)said.push(say(tr('가져오는 중','Bringing in')+' '+Math.round(w.progress*100)+'%',act(tr('멈추기','Stop'),()=>w.importing?.abort())));
    return html`<section class="alerts" role="status">${said}</section>`;
  }
  private landing(){
    const w=this.w;
    return html`<section class="landing"><h1>${tr('다듬을 영상을 골라 주세요','Choose a video to finish')}</h1>
      <div class="pick"><button type="button" @click=${()=>this.pick()}>${tr('자산에서 선택','Choose from assets')}</button><button type="button" @click=${()=>this.file()}>${tr('파일 불러오기','Open file')}</button></div>
      <div class="recent" aria-label=${tr('최근 만든 영상','Made lately')}>${w.recent.map((r:{id:string;name:string;duration?:number})=>html`<button type="button" title=${r.name} @click=${()=>w.import(r.id)}>
        <img src=${'/api/gallery/images/'+r.id+'/thumbnail'} alt=${r.name} loading="lazy" draggable="false">
        ${Number.isFinite(r.duration)?html`<small>${videoEditSeconds(r.duration!)}${tr('초',' s')}</small>`:nothing}</button>`)}</div></section>`;
  }
  render(){
    const w=this.w;
    if(!w)return nothing;
    return html`<main @dragover=${(e:DragEvent)=>e.preventDefault()} @drop=${async(e:DragEvent)=>{
      e.preventDefault();const file=e.dataTransfer?.files[0];
      if(file?.type.startsWith('audio/')&&w.work?.sourceId){this.choose('audio');await this.sound.take(file);return}
      if(file&&w.work&&await this.allowReplace())await w.import(file)}}>
      ${w.work?html`${this.menu.view(w)}
        ${w.work.sourceId?html`${this.stage.picture()}${this.box()}`:this.landing()}`:w.loading?html`<div class="message" role="status">${tr('불러오는 중','Loading')}</div>`:nothing}
      ${this.notices()}${w.work?.sourceId?this.lyrics.view():nothing}
      <div class="assets"></div>
      <dialog class="confirm" @cancel=${(event:Event)=>{
        event.preventDefault();
        (event.currentTarget as Element).dispatchEvent(new Event('awiw-close',{bubbles:true,composed:true}));
      }}><awiw-question></awiw-question></dialog>
      <dialog id="signatures" @click=${(e:MouseEvent)=>{if(e.target===e.currentTarget)(e.currentTarget as HTMLDialogElement).close()}}><div class="panel">
        ${w.panel==='text'&&w.work?.sourceId?signaturePanel(this,w.images,stampState(w),(state:object|null)=>putStamp(w,state),
          async()=>environmentForNewWork(await (w.envPromise??=w.images.environments()))?.id):nothing}
        <form method="dialog"><button>${tr('닫기','Close')}</button></form></div></dialog>
      <input type="file" hidden @change=${(e:Event)=>this.receive((e.target as HTMLInputElement).files?.[0])}>
    </main>`;
  }
}
customElements.define('awiw-edit-video',EditVideo);

export function mount(host:HTMLElement,ctx:Context,options:{restoreCurrent?:boolean}={}){
  const view=new EditVideo();host.replaceChildren(view);
  const ready=view.start(ctx,options.restoreCurrent);
  return {ready,unmount:()=>view.remove(),openAsset:async(value:string|{assetId:string})=>{
    await ready;
    const id=typeof value==='string'?value:value?.assetId;
    return view.isConnected&&!!view.w.work&&videoEditIdentifier(id)&&view.w.import(id);
  }};
}
