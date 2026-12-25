import {LitElement,html,nothing} from 'lit';
import {base} from '../../parts/base.ts';
import {controls} from '../../parts/controls.ts';
import {signatureStyles} from '../../parts/edit/signature.js';
import {workStyles,WorkMenu} from '../../parts/create/work-menu.ts';
import {createImageEditSourcePicker} from '../../parts/asset-picker/index.ts';
import '../../parts/question/question.ts';
import {type ChooseAsset,type CreationContext,selectedAsset} from '../../data/creation-context.ts';
import {imageInput,pictureChoice} from '../../data/edit-image.js';
import {koEn as tr,t} from '../../../shared/i18n.js';
import {TOOLS,previousVideoOptions,retireHiddenVideoEditSettings,running,videoEditCaptionCues,videoEditIdentifier,videoEditSeconds} from '../../../shared/edit-video-state.js';
import {videoEditUpscaleStatus} from '../../../shared/edit-video-upscale.js';
import {panel,say,summary,outputSize,setSrt,changedTool} from './panels.js';
import {toolLight} from '../../parts/edit/tool-light.js';
import {Stage} from './stage.js';
import {AddedSound} from './sound.js';
import {VideoWork} from './work.js';
import {style} from './style.ts';

type Context=Pick<CreationContext<unknown>,'fetcher'|'storage'|'toast'|'workControls'|'pollMs'|'navigate'|'chooseFolder'>&{iconPath?:(name:string)=>string;chooseAsset:ChooseAsset;launcher?:()=>void};
class EditVideo extends LitElement {
  static styles=[base,controls,workStyles,signatureStyles,toolLight,style];
  w!:VideoWork;
  stage=new Stage(this);
  sound=new AddedSound(this);
  private menu=new WorkMenu(()=>this.requestUpdate(),r=>({metadata:'',summary:'summary' in r?String(r.summary):''}));
  private picker?:ReturnType<typeof createImageEditSourcePicker>;
  private purpose='';
  get root(){return this.shadowRoot!}
  get maker():Record<string,unknown>{return this.w.maker}
  set maker(value:Record<string,unknown>){this.w.maker=value}
  get time(){return this.stage.time}
  get seconds(){
    const w=this.w,end=w.draft.trim.end??w.work.source.duration;
    return Math.max(.01,Math.round(Math.min(4,end-Math.max(w.draft.trim.start,this.time))*100)/100);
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
    this.picker?.unmount();this.w?.close();this.stage.stop();super.disconnectedCallback();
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
    w.compare='edit';w.panel=panel;w.crop=false;w.paint();
    if(panel==='text')void w.run(()=>w.signatures());
    if(panel==='upscale')void w.catalog();
    const pane=this.root.querySelector('.panel');if(pane)pane.scrollTop=0;
  }
  selectCue(i:number){
    this.choose('captions');this.w.selected=i;
    const position=videoEditCaptionCues(this.w.draft.subtitles.srt)[i].start,owner=this.w.owner;
    void this.updateComplete.then(()=>{if(this.w.owns(owner))this.stage.seek(position)});
  }
  trim(key:string,n:number){this.stage.trim(key,n)}
  renderJob(mode:string){
    const w=this.w;
    w.previewStart=Math.max(0,this.time-w.draft.trim.start);
    void w.run(()=>w.output.start(mode));
  }
  sides(){
    const w=this.w;
    if(w.compare==='after')return nothing;
    return html`<aside class="lead">${summary(this)}</aside>
      <fieldset class="panel" ?disabled=${w.locked&&!this.sound.recording}><h2>${say('tool_'+w.panel)}</h2>${panel(this)}</fieldset>`;
  }
  private async folder(){
    const w=this.w,owner=w.owner;
    const next=await w.ctx.chooseFolder?.(w.folder||w.capabilities.outputDirectory||'');
    if(w.owns(owner)&&next!=null){w.folder=next;w.store();w.paint()}
  }
  private footer(){
    const w=this.w,d=w.draft,up=videoEditUpscaleStatus(w),out=w.output,after=w.compare==='after',result=out.result;
    const busy=out.busy||w.importing,asset=w.job?.saved?.assetId;
    const size=outputSize(up.shape,d.upscale.enabled);
    const quality=d.output.quality==='high'?'high':'balanced';
    const disabled=!!w.locked||busy||out.disconnected;
    const progress=Math.round((w.importing?w.progress:w.job?.progress||0)*100);
    return html`<footer>
      <div class="history">
      ${after?html`<button @click=${()=>this.choose(w.panel)}>${say('backToEdit')}</button>
        <a href=${result?.url} download>${say('download')}</a>`:
        html`<span>${say('holdOriginal')}</span>
        ${(['undo','redo'] as const).map(k=>html`<button ?disabled=${w.locked||!(k==='undo'?w.history.canUndo:w.history.canRedo)} @click=${()=>w.undo(k)}>${say(k)}</button>`)}
        ${result?.url?html`<button @click=${()=>{w.compare='after';w.paint()}}>${say('seeResult')}</button>`:nothing}`}
      ${result?.stale?html`<span>${say('stale')}</span>`:nothing}
      ${asset&&videoEditIdentifier(asset)?html`<button @click=${()=>w.ctx.navigate?.('assets','videos?asset='+encodeURIComponent(asset))}>${say('inLibrary')}</button>`:
        result&&w.job?.mode==='export'?html`<button ?disabled=${out.registering} @click=${()=>out.register()}>${tr('자산에 저장','Save to library')}</button>`:nothing}
      </div>
      <nav data-light>${TOOLS.map(key=>html`<button data-tool=${key} data-changed=${!!changedTool(w,key)}
        aria-pressed=${!after&&w.panel===key} @click=${()=>this.choose(key)}>${say('tool_'+key)}</button>`)}</nav>
      <div class="output">
        <div><small>${busy?say('working',{n:progress}):w.job?.status==='canceled'?say('stopped'):say(w.pending?'saving':w.dirty||w.work.transient?'unsaved':'saved')}</small>
        <div><button title=${say('format')} ?disabled=${w.locked} @click=${()=>w.patch('output','format',d.output.format==='webm'?'mp4':'webm')}>${d.output.format==='webm'?'WebM':'MP4'}</button> · <button ?disabled=${w.locked} @click=${()=>w.patch('output','quality',quality==='high'?'balanced':'high')}>${say('quality_'+quality)}</button> · ${size}</div>
        <div><button ?disabled=${disabled||d.upscale.enabled&&!up.previewReady} @click=${()=>this.renderJob('preview')}>${say('preview',{n:this.seconds})}</button> ·
          <button title=${w.folder||w.capabilities.outputDirectory||''} @click=${()=>w.run(()=>this.folder())}>${say('folder')}</button>
          ${w.folder?html`<button @click=${()=>{w.folder='';w.store();w.paint()}}>${say('folderAuto')}</button>`:nothing}</div>
        <small>${say('goes')}</small></div>
        ${busy?html`<button class="go progress" style=${'--progress:'+progress+'%'} ?disabled=${!running(w.job)||out.stopping||w.job?.status==='stopping'}
          @click=${()=>out.observe(false,true)}>${say('stop')}</button>`:
          html`<button class="go" ?disabled=${disabled||d.upscale.enabled&&!up.exportReady}
          title=${d.upscale.enabled?up.exportReason:''} @click=${()=>this.renderJob('export')}>${say('export')}</button>`}
      </div>
    </footer>`;
  }
  private notices(){
    const w=this.w,previous=w.draft?previousVideoOptions(w.draft):[],out=w.output;
    const reload=()=>w.run(()=>w.action('reload',w.work.id));
    return html`<section class="alerts" role="status">
      ${w.error?html`<div>${w.error}
        ${!w.work?html`<button @click=${()=>w.start()}>${tr('다시 시도','Retry')}</button>`:
        w.conflict?html`<button @click=${reload}>${tr('서버 버전 다시 읽기','Reload saved version')}</button>`:
        w.dirty?html`<button @click=${()=>w.flush()}>${tr('저장 재시도','Retry save')}</button>`:nothing}</div>`:nothing}
      ${out.disconnected?html`<div><button @click=${()=>out.ticket.request?out.submit():out.observe()}>${tr('요청 다시 확인','Check request')}</button></div>`:nothing}
      ${w.recovery?html`<div>${tr('기기에 다른 버전의 초안이 있어요.','A local draft has a different revision.')}
        <button @click=${()=>{w.draft={...w.recovery.settings,upscale:{...w.capabilities.defaults.upscale,...w.recovery.settings.upscale}};w.recovery=null;w.changed('recover')}}>${tr('초안 복구','Recover draft')}</button>
        <button @click=${reload}>${tr('서버 버전 사용','Use server version')}</button></div>`:nothing}
      ${previous.length?html`<div>${say('hiddenOn',{list:previous.map((key:string)=>say(key)).join(' · ')})}
        <button @click=${async()=>{if(await this.ask(say('hiddenOff'))&&retireHiddenVideoEditSettings(w.draft))w.changed('retire')}}>${say('hiddenOff')}</button></div>`:nothing}
      ${w.importing?html`<div>${say('importing',{n:Math.round(w.progress*100)})} <button @click=${()=>w.importing?.abort()}>${say('stop')}</button></div>`:nothing}
    </section>`;
  }
  private landing(){
    const w=this.w;
    return html`<section class="empty">
      <div class="plate"><svg viewBox="0 0 32 32" width="32" height="32" fill="none" stroke="currentColor" stroke-width="2">
        <rect x="2" y="7" width="18" height="18" rx="4"/><path d="M20 14L30 9V23L20 18Z"/></svg></div>
      <h1>${say('emptyTitle')}</h1><p>${say('emptyHelp')}</p>
      <div class="line"><button @click=${()=>this.pick()}>${say('fromAssets')}</button><button @click=${()=>this.file()}>${say('fromFile')}</button></div>
      ${w.recent.length?html`<div class="recent"><h2>${say('recent')}</h2><div class="strip">
        ${w.recent.map((r:{id:string;name:string;duration?:number})=>html`<button title=${r.name} @click=${()=>w.import(r.id)}>
          <img src=${'/api/gallery/images/'+r.id+'/thumbnail'} alt=${r.name} loading="lazy" draggable="false">
          ${Number.isFinite(r.duration)?html`<small>${videoEditSeconds(r.duration!)}${say('sec')}</small>`:nothing}</button>`)}</div></div>`:nothing}
    </section>`;
  }
  render(){
    const w=this.w;
    if(!w)return nothing;
    return html`<main ?data-lane=${!!w.work?.sourceId&&w.compare!=='after'&&this.sound.shown} @dragover=${(e:DragEvent)=>e.preventDefault()} @drop=${async(e:DragEvent)=>{
      e.preventDefault();const file=e.dataTransfer?.files[0];
      if(file?.type.startsWith('audio/')&&w.work?.sourceId){this.choose('audio');await this.sound.take(file);return}
      if(file&&w.work&&await this.allowReplace())await w.import(file)}}>
      ${w.work?html`${this.menu.view(w,true,false,'edit-video')}
        ${w.work.sourceId?html`${this.stage.picture()}${this.stage.film()}${this.footer()}`:this.landing()}`:w.loading?say('loading'):nothing}
      ${this.notices()}
      <div class="assets"></div>
      <dialog class="confirm work-dialog" @cancel=${(event:Event)=>{
        event.preventDefault();
        (event.currentTarget as Element).dispatchEvent(new Event('awiw-close',{bubbles:true,composed:true}));
      }}><awiw-question></awiw-question></dialog>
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
