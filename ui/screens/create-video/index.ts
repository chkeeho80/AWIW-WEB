import {createCreationSession,mountCreationScreen} from '../../../shared/creation-session.js';
import {LitElement,html,nothing} from 'lit';
import {live} from 'lit/directives/live.js';
import {styleMap} from 'lit/directives/style-map.js';
import {keyed} from 'lit/directives/keyed.js';
import {getLocale,koEn as k,t} from '../../../shared/i18n.js';
import {preparingWords,sentWords} from '../../parts/create/sent-words.ts';
import '../../../shared/locales/composer-video-model-notice.js';
import {describeSavedWork} from '../../../shared/composer-work-summary.js';
import {safeVideoMediaUrl} from '../../../shared/video-media.js';
import {base} from '../../parts/base.ts';
import {controls} from '../../parts/controls.ts';
import {createStyles,stageIcon,tiltStage} from '../../parts/create/stage.ts';
import {Recent,railResult,railStyles} from '../../parts/create/recent.ts';
import {ComposerRest,restStyles} from '../../parts/create/composer-rest.ts';
import {resultActionStyles} from '../../parts/create/result-actions.ts';
import {WorkMenu,workStyles} from '../../parts/create/work-menu.ts';
import {workText} from '../../../shared/creation-text.js';
import {SettingsDeck,stageText as st} from '../../parts/create/settings-deck.ts';
import {boxStyles,followLight} from '../../parts/create/composer-box.ts';
import {sentenceStyles} from '../../parts/create/sentence.ts';
import {settingsRowStyles} from '../../parts/create/settings-rows.ts';
import {fitDials,wordDialStyles} from '../../parts/create/word-dial.ts';
import '../../parts/create/comfy-off.ts';
import {engineDown} from '../../../shared/comfy-engine.js';
import {VideoIdeas} from '../../data/video-ideas.ts';
import {VideoSession,authoredVideo,videoText as tr,type Clip,type Incoming,type Take,type VideoContext,type VideoWork} from '../../data/create-video.ts';
import {generationProgress,jobLabel} from '../../parts/create/generation-progress.ts';
import {VideoSettings} from './settings.ts';
import {VideoMedia} from './media.ts';
import {VideoWords} from './words.ts';
import {carryPicture} from '../../parts/carried-picture.ts';
import {trayStyles} from '../../parts/create/tray.ts';
import {videoStyles} from './styles.ts';

const note=(key:string)=>t('videoModelNotice.'+key);
/** A result of another work is named by the opening of its request. Requests with reference tags keep the model name. */
function said(c:Clip,job?:Take){
  const text=String(job?.settings?.prompt||'').replace(/\s+/g,' ').trim();
  return text&&!/<[^>]+>/.test(text)?text.split(/(?<=[.!?。])\s/)[0].slice(0,90):(c.name||'').replace(/^AWIW\s*·\s*/,'');
}
function made(job?:Take){
  const time=Date.parse(job?.finishedAt||job?.createdAt||'');if(!Number.isFinite(time))return '';
  const day=new Date().setHours(0,0,0,0),locale=getLocale()==='ko'?'ko-KR':'en-US';
  if(time>=day)return new Date(time).toLocaleTimeString(locale,{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  return time>=day-86400000?st('yesterday'):new Date(time).toLocaleDateString(locale,{month:'numeric',day:'numeric'});
}
class CreateVideo extends LitElement {
  static styles=[base,controls,createStyles,workStyles,settingsRowStyles,railStyles,resultActionStyles,restStyles,boxStyles,wordDialStyles,sentenceStyles,trayStyles,videoStyles];
  private recentRail=new Recent(()=>this.requestUpdate());
  private rest=new ComposerRest(()=>this.requestUpdate());
  private menu=new WorkMenu(()=>this.requestUpdate(),row=>describeSavedWork('video',row));
  private settings=new VideoSettings(()=>this.requestUpdate());
  private deck!:SettingsDeck;
  private view!:VideoMedia;
  private ideas!:VideoIdeas;
  private words!:VideoWords;
  s!:VideoSession;
  private session!:ReturnType<typeof createCreationSession>;
  private lifetime=new AbortController();
  private started=false;
  private seen?:object;
  private get root(){return this.shadowRoot!}
  private save=(edit=false)=>{
    if(!this.started||!this.isConnected||!this.session.hasCurrent())return;
    this.session.capture({userEdit:edit});this.s.remember();this.requestUpdate();
  };
  async start(ctx:VideoContext,restoreCurrent=false){
    const update=()=>{if(this.isConnected)this.requestUpdate()};
    const s=this.s=new VideoSession(ctx,{id:()=>this.session?.getActiveId()||'',title:()=>this.session.current()?.title||'',repaint:update,save:this.save,
      fill:apply=>this.session.fillDefaults(apply),open:(snapshot,title)=>this.session.createWork({snapshot,title})});
    let gestures:AbortController|undefined;
    const options={kind:'video',storage:ctx.storage,store:ctx.workStore,controls:ctx.workControls,toast:ctx.toast,paint:update,
      connect:(root:ShadowRoot,_alive:()=>boolean,current:()=>{work:string}|null)=>{
        gestures?.abort();gestures=new AbortController();
        const place=()=>{const on=s.canEdit()&&current();return on?{...on,scene:on.work}:null};
        ctx.workControls.mount(root,gestures.signal,place,()=>s.canEdit()&&!s.jobs.length?{draft:s.draft,recipe:s.recipe}:undefined,
          {show:this.menu.showOffer,prepare:(field,value)=>this.settings.prepareSetting(s,field,value)});
      },
      disconnect:()=>gestures?.abort(),
      hasLegacyWork:false,deferEmptyWork:true,saveSettingsOnlyDraft:false,hasAuthoredContent:authoredVideo,
      getSnapshot:()=>s.work,createSnapshot:()=>s.fresh(),duplicateSnapshot:(v:VideoWork)=>s.duplicate(v),
      applySnapshot:(v:VideoWork)=>{s.install(v);if(this.started)return s.refresh()},
      isBusy:()=>this.started&&this.session.hasCurrent()&&(s.busy||s.loading&&s.work.jobIds.length>0),
      onLastClose:()=>this.session.createWork({transient:true})};
    this.session=createCreationSession(options);
    this.deck=new SettingsDeck(this.root,async()=>{if(this.deck.open)this.words.close();update();await this.updateComplete});
    this.view=new VideoMedia(s,update,this.root);this.ideas=new VideoIdeas(s,update);
    this.words=new VideoWords({s,ideas:this.ideas,settings:this.settings,media:this.view,repaint:update,showSettings:()=>void this.deck.show('size'),opened:()=>{this.deck.open=false;this.rest.wake()}});
    const {signal}=this.lifetime;
    this.root.addEventListener('keydown',event=>{
      const e=event as KeyboardEvent;
      if(e.key!=='Escape'||e.isComposing||this.root.querySelector('dialog[open],:popover-open'))return;
      if(this.words.close()){e.stopPropagation();return}
      if(this.deck.open){this.deck.close();e.stopPropagation()}
    },{signal});
    this.addEventListener('dragover',e=>{if(e.dataTransfer?.types.includes('Files'))e.preventDefault()},{signal});
    this.addEventListener('drop',e=>{const file=e.dataTransfer?.files[0];if(file){e.preventDefault();if(s.canEdit())this.view.file(file)}},{signal});
    void s.readWriters(signal).catch(()=>{});
    await mountCreationScreen(this.session,this.root,restoreCurrent,signal);
    if(!this.isConnected)return;
    this.started=true;
    ctx.watch?.(()=>{if(!s.locked)void s.refresh()},signal);
    await s.refresh();
    void this.ideas.resume();
    await this.updateComplete;
  }
  disconnectedCallback(){
    this.settings.clear();this.ideas?.stop();this.view?.stop();
    this.lifetime.abort();this.session?.unmount();this.started=false;this.s?.dispose();super.disconnectedCallback();
  }
  protected willUpdate(){
    if(this.seen!==this.s?.work){
      this.seen=this.s.work;this.recentRail.fold();this.rest.settle(this.root);
      this.ideas.clear();this.view.stop();this.settings.clear();this.words.clear();this.deck.open=false;
    }
  }
  protected updated(){
    const s=this.s,d=this.root.querySelector<HTMLDialogElement>('[data-notice]')!;
    fitDials(this.root);
    if(this.deck.open&&!s.loading&&!s.approvalNeeded())this.settings.picker.hydrate(s.loraSource,s.draft.loras);
    const preset=this.root.querySelector<HTMLDialogElement>('[data-preset]');
    if(preset&&!preset.open)preset.showModal();
    if(s.notice&&!d.open)d.showModal();if(!s.notice&&d.open)d.close();
  }
  openPrompt(value:{text?:string;negativePrompt?:string}){
    const s=this.s;
    if(!value?.text?.trim()||!s.canEdit())return false;
    s.write(value.text.slice(0,16000));
    if(typeof value.negativePrompt==='string')s.draft.negativePrompt=value.negativePrompt.slice(0,16000);
    this.rest.wake();s.changed();return true;
  }
  private stage(){
    const s=this.s,d=s.draft,url=safeVideoMediaUrl(s.file?.url),picture=s.sources.get(s.pictureId||'');
    // A work with results says nothing until they are read. It is not an empty one.
    const waiting=!url&&s.loading&&(s.work.jobIds.length>0||!!s.work.clip);
    const progress=s.progress,frame=picture&&safeVideoMediaUrl(picture.url);
    const title=!progress.active?'':progress.state==='disconnected'||progress.state==='canceling'?tr('execution_'+progress.state):
      progress.stage==='submitting'?s.translating?preparingWords():tr('submitting'):tr('stage_'+progress.stage);
    const focus=Math.min(1,s.words.trim().length/90);
    return html`<section class="studio" @pointermove=${tiltStage} @pointerleave=${tiltStage} @click=${(e:Event)=>{
      if((e.target as Element).closest('button,a,input,dialog'))return;
      this.fold();this.rest.settle(this.root)}}>
      ${url?html`${keyed(s.selected?.id+url,this.view.preview(url,this.actions()))}${this.finish()}`:waiting?nothing:html`
        ${frame?html`<img class="start-image" src=${frame} alt=${picture?.name||''}>`:html`
        <div class="film" data-lean ?data-rolling=${progress.active} ?data-focused=${focus===1&&!progress.active}
          style=${styleMap({'--ratio':String(d.width/d.height),'--focus':String(progress.active?1:focus)})}>
          <div class="lights"><i></i><i></i><i></i></div>
          <i class="corner"></i><i class="corner"></i><i class="corner"></i><i class="corner"></i><i class="sheen"></i>
          <div class="copy"><h2>${st(progress.active?'filmRolling':'filmTitle')}</h2><span>${st(progress.active?'filmRollingHelp':'filmHelp')}</span>
          </div>
          <div class="meta"><span class="rec" ?data-ready=${this.settings.ready(s)}>${this.settings.modelName(s)}</span><span>${d.width} × ${d.height}</span></div>
        </div>`}
        ${frame||progress.active?nothing:html`<div class="ideas">${[1,2,3,4].map(n=>html`<button ?disabled=${!s.canEdit()||!!d.prompt.trim()} @click=${()=>{
          this.openPrompt({text:st('filmIdea'+n+'Text')});this.root.querySelector<HTMLTextAreaElement>('.prompt')?.focus();
        }}>${st('filmIdea'+n)}</button>`)}</div>`}`}
      ${progress.active?generationProgress(title,progress,progress.detail):!url&&s.job?.error?html`<p role="alert">${s.job.error}</p>`:nothing}
      ${this.results()}
    </section>`;
  }
  private rename(c:Clip){
    const s=this.s,name=prompt(tr('renameClip'),c.name)?.trim().slice(0,160);
    if(name)s.rename(c,name);
  }
  /** What can be done with the video on the stage. A result of another work is only looked at, so it is neither renamed nor removed here. */
  private actions(){
    const s=this.s,c=s.selected,j=s.job;
    if(!c)return nothing;
    const own=s.canEdit()&&s.candidates.some(row=>row.id===c.id);
    const button=(icon:string,label:string,act:()=>unknown)=>html`<button title=${label} aria-label=${label} @click=${act}>${stageIcon(icon)}</button>`;
    return html`<div class="result-actions">
      ${j?.settings?html`${button('circle-info',k('생성 정보','Generation details'),()=>this.root.querySelector<HTMLDialogElement>('.run-info')?.showModal())}
        <dialog class="run-info" aria-label=${k('생성 정보','Generation details')}>
          <button @click=${(e:Event)=>(e.target as Element).closest('dialog')?.close()}>${k('닫기','Close')}</button>
          <h3>${c.name}</h3>
          <p>${j.settings.models?.primary} · ${j.settings.width} × ${j.settings.height} · ${j.settings.fps} fps · ${tr('seed')} ${j.settings.seed}</p>
          <p>${j.settings.prompt}</p>${sentWords(j.settings,j.settings.prompt)}</dialog>
        ${s.canEdit()?button('rotate-ccw',k('재사용','Reuse'),()=>void s.handoff('settings',{name:c.name,settings:j.settings,environmentId:j.environmentId}).catch(s.fail)):nothing}`:nothing}
      ${(j?.files||(c.sourceInfo?[c.sourceInfo]:[])).filter(f=>safeVideoMediaUrl(f.url)).map(f=>{const label=tr('download')+' · '+(f.filename||c.name);
        return html`<a href=${f.url} download=${f.filename||c.name} title=${label} aria-label=${label}>${stageIcon('download')}</a>`})}
      ${button('library-big',k('라이브러리에서 보기','See it in the Library'),()=>void s.showInLibrary().catch(s.fail))}
      ${j?.graph||j?.prompt?button('workflow',k('워크플로 열기','Open the workflow'),()=>s.ctx.openWorkflow?.({name:j.name,environmentId:j.environmentId||s.owner,workflow:j.graph||j.prompt,format:j.graph?'comfy-ui':'comfy-api'})):nothing}
      ${own?html`${button('feather',tr('renameClip'),()=>this.rename(c))}
        ${button('x',tr('removeTake'),()=>{if(confirm(tr('removeTakeHelp')))s.remove(c)})}`:nothing}
    </div>`;
  }
  /** Cutting, sound, captions and a larger size are made in one place, Edit › Video. The picture on the stage goes along. */
  private finish(){
    const s=this.s;
    return html`<button class="finish" @click=${()=>void s.finish(()=>carryPicture(this.view.player)).catch(s.fail)}>${k('편집에서 마무리','Finish in Edit')} <b>→</b>
      <small>${k('자르기, 소리 넣기, 자막, 업스케일','Trim, add sound, captions, upscale')}</small></button>`;
  }
  private results(){
    const s=this.s,list=s.candidates,others=s.others,chosen=s.selected?.id;
    if(!list.length&&!others.length)return nothing;
    const film=(c:Clip)=>html`<video src=${safeVideoMediaUrl(c.sourceInfo?.url)+'#t=0.01'} muted playsinline preload="metadata" aria-hidden="true"></video>`;
    return html`<aside class="results">
      ${list.map(c=>{const j=s.jobFor(c);return railResult({id:c.id,title:j?.error||c.name,pressed:c.id===chosen,open:()=>this.view.select(c),
        ...safeVideoMediaUrl(c.sourceInfo?.url)?{art:film(c)}:{name:j?jobLabel(j.status,tr):c.name}})})}
      ${this.recentRail.view(others.map(c=>{const job=s.jobFor(c),name=said(c,job);return {id:c.id,title:name,name,detail:made(job),pressed:c.id===chosen,
        open:()=>this.view.select(c),art:film(c)}}))}
    </aside>`;
  }
  private fold(){if(this.deck.open)this.deck.close();this.words.close()}
  private generate(){
    const s=this.s;
    const invalid=this.root.querySelector<HTMLInputElement>('.settings-pane input:invalid');
    if(invalid){void this.deck.show().then(()=>{invalid.closest('details')?.setAttribute('open','');invalid.reportValidity()});return}
    this.words.close();this.deck.open=false;this.rest.settle(this.root);
    void s.run().catch(s.fail);
  }
  /** What stands in the way, said under the words. An empty box says nothing yet. */
  private notice(prep:{title:string;detail:string}|null|undefined,quiet:boolean){
    const s=this.s,wrong=s.error||(s.storageError?tr('storageError'):'')||[prep?.title,prep?.detail].filter(Boolean).join(' · ');
    const say=wrong||(quiet||s.loading||s.progress.active||!s.words.trim()&&!s.uncertain?'':s.reason);
    const review=s.approvalNeeded()&&s.asked,launcher=!s.online&&!quiet;
    return say||review||launcher?html`<div class="notice" role="status"><span title=${say}>${say}</span>
      ${review?html`<button @click=${()=>void s.exclusive(()=>s.review()).catch(s.fail)}>${note('review')}</button>`:nothing}
      ${s.uncertain?html`<button data-cv-action="recover" @click=${()=>void s.reconnect().catch(s.fail)}>${tr('reconnect')}</button>`:nothing}
      ${launcher?html`<button @click=${s.ctx.launcher}>${k('런처 열기','Open launcher')}</button>`:nothing}</div>`:nothing;
  }
  private dock(){
    const s=this.s,made=!!s.selected||s.work.jobIds.length>0;
    const quiet=!s.asked||engineDown(s.execution),prep=!quiet&&!s.environments.length?s.ctx.preparation?.(s.builtin):null;
    const resting=this.rest.resting(made||s.progress.active);
    return html`<section class="dock" data-sf-composer style=${styleMap({'--box-light':s.camera?'var(--create-word)':null})} @pointermove=${followLight} ?data-resting=${resting}>
      ${this.deck.fold(keyed(s.work,this.settings.view(s)))}${this.words.pane()}
      <div class="ask">${this.view.cards(this.words.open==='pictures',()=>this.words.toggle('pictures'))}
        <textarea data-work-writing rows="1" class="prompt" @focus=${this.rest.wake} data-cv-field="prompt" aria-label=${k('장면과 움직임','Scene and motion')} maxlength="16000" ?readonly=${!s.canEdit()}
          placeholder=${this.view.empty?k('무슨 일이 일어나나요?','What happens?'):k('이 그림에서 무슨 일이 일어나나요?','What happens in this picture?')}
          .value=${live(s.words)} @input=${(e:Event)=>s.write((e.target as HTMLTextAreaElement).value)}></textarea>
        ${s.progress.active?html`<button class="stop" @click=${()=>void s.stop().catch(s.fail)}>${k('멈추기','Stop')}</button>`:
          html`<button class="run" title=${quiet?'':s.reason} ?disabled=${!!s.reason||s.working||s.unfit||this.ideas.busy&&!this.ideas.foreign} @click=${()=>this.generate()}>${resting?k('한 번 더','One more'):k('만들기','Make it')}</button>`}</div>
      ${resting?nothing:this.words.moves()}${this.words.sentence()}
      ${this.notice(prep,quiet)}
      ${this.deck.line(this.settings.chips(s),html`<button type="button" class="keep" ?disabled=${!s.canEdit()} @click=${()=>void this.session.save().catch(s.fail)}>${workText('save')}</button>`)}
    </section>`;
  }
  render(){
    const s=this.s;if(!s)return nothing;
    return html`<main>${this.menu.view(this.session,true,false,'video')}${this.stage()}${this.dock()}
      <awiw-comfy-off .engine=${s.execution} .launcher=${s.ctx.launcher}></awiw-comfy-off>
      ${this.view.dialogs()}${this.settings.presetDialog(s)}
      <dialog data-notice @cancel=${()=>s.consent(false)}>
        ${s.notice?html`<h2>${note('title')}</h2>${['tool','responsibility','regions','receipt'].map(key=>html`<p>${note(key)}</p>`)}
        <a href=${s.notice.licenseUrl} rel="noopener" target="_blank">${note('license')}</a>
        <a href=${s.notice.requestUrl} rel="noopener" target="_blank">${note('application')}</a>
        <footer><button @click=${()=>s.consent(false)}>${note('cancel')}</button><button @click=${()=>s.consent(true)}>${note('confirm')}</button></footer>`:nothing}
      </dialog>
    </main>`;
  }
}
customElements.define('awiw-create-video',CreateVideo);
export function mount(host:HTMLElement,ctx:VideoContext,options:{restoreCurrent?:boolean}={}){
  const screen=new CreateVideo();host.replaceChildren(screen);
  const ready=screen.start(ctx,options.restoreCurrent);
  const send=async(kind:Parameters<VideoSession['handoff']>[0],v:Incoming)=>{
    await ready;try{return await screen.s.handoff(kind,v)}catch(e){screen.s.fail(e);return false}
  };
  return {ready,unmount:()=>screen.remove(),
    openPrompt:async(v:Parameters<CreateVideo['openPrompt']>[0])=>{await ready;return screen.openPrompt(v)},
    openSettings:(v:Incoming)=>send('settings',v),openImage:(v:Incoming)=>send('image',v),
    receiveVideo:(v:string|{id?:string;assetId?:string;name?:string})=>send('video',typeof v==='string'?{assetId:v}:{assetId:v?.assetId||v?.id,name:v?.name})};
}
