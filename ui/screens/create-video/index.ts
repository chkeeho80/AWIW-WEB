import {modelButtonStyles} from '../../parts/create/model-picker.ts';
import {createCreationSession,mountCreationScreen} from '../../../shared/creation-session.js';
import {LitElement,html,nothing} from 'lit';
import {live} from 'lit/directives/live.js';
import {styleMap} from 'lit/directives/style-map.js';
import {keyed} from 'lit/directives/keyed.js';
import {getLocale,koEn as k,t} from '../../../shared/i18n.js';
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
import {SettingsDeck,deckStyles,stageText as st} from '../../parts/create/settings-deck.ts';
import '../../parts/create/comfy-off.ts';
import {engineDown} from '../../../shared/comfy-engine.js';
import {VideoIdeas} from '../../data/video-ideas.ts';
import {VideoSession,authoredVideo,videoText as tr,type Clip,type Incoming,type Take,type VideoContext,type VideoWork} from '../../data/create-video.ts';
import {openLocalAi,localAiLabel} from '../../parts/local-ai/window.ts';
import {generationProgress,jobLabel} from '../../parts/create/generation-progress.ts';
import {VideoSettings} from './settings.ts';
import {VideoMedia} from './media.ts';
import {carryPicture} from '../../parts/carried-picture.ts';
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
const writerKey='awiw.composer.video.moves.writer.v1';
class CreateVideo extends LitElement {
  static styles=[base,controls,...modelButtonStyles,createStyles,workStyles,deckStyles,railStyles,resultActionStyles,videoStyles,restStyles];
  private recentRail=new Recent(()=>this.requestUpdate());
  private rest=new ComposerRest(()=>this.requestUpdate());
  private menu=new WorkMenu(()=>this.requestUpdate(),row=>describeSavedWork('video',row));
  private settings=new VideoSettings(()=>this.requestUpdate());
  private deck!:SettingsDeck;
  private view!:VideoMedia;
  private ideas!:VideoIdeas;
  s!:VideoSession;
  private session!:ReturnType<typeof createCreationSession>;
  private lifetime=new AbortController();
  private started=false;
  private seen?:object;
  private observer?:ResizeObserver;
  private writers:{id:string;name:string}[]=[];
  private brain='local';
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
    this.deck=new SettingsDeck(this.root,async()=>{update();await this.updateComplete});
    this.view=new VideoMedia(s,update,this.root);this.ideas=new VideoIdeas(s,update);
    const {signal}=this.lifetime;
    this.root.addEventListener('keydown',e=>{
      if((e as KeyboardEvent).key==='Escape'&&(this.view.closeReferences()||this.view.closePictures())){e.stopPropagation();return}
      if((e as KeyboardEvent).key==='Escape'&&this.deck.open&&!this.root.querySelector('dialog[open],:popover-open')){
        this.deck.close();e.stopPropagation();
      }
    },{signal});
    if(globalThis.ResizeObserver){
      this.observer=new ResizeObserver(()=>{this.style.setProperty('--stage-height',this.clientHeight-(this.root.querySelector<HTMLElement>('.dock')?.offsetHeight||0)+'px')});
      this.observer.observe(this);
    }
    void s.writers().then(result=>{
      this.writers=result.paid||[];
      const saved=ctx.storage?.getItem(writerKey);
      this.brain=saved==='local'||this.writers.some(w=>w.id===saved)?saved!:this.writers[0]?.id||'local';update();
    }).catch(()=>{this.writers=[]});
    await mountCreationScreen(this.session,this.root,restoreCurrent,signal);
    if(!this.isConnected)return;
    this.started=true;
    ctx.watch?.(()=>{if(!s.locked)void s.refresh()},signal);
    await s.refresh();
    void this.ideas.resume();
    await this.updateComplete;
  }
  disconnectedCallback(){
    this.observer?.disconnect();this.settings.clear();this.ideas?.stop();this.view?.stop();
    this.lifetime.abort();this.session?.unmount();this.started=false;this.s?.dispose();super.disconnectedCallback();
  }
  protected willUpdate(){
    if(this.seen!==this.s?.work){
      this.seen=this.s.work;this.recentRail.fold();this.rest.settle(this.root);
      this.ideas.clear();this.view.stop();this.settings.clear();this.deck.open=false;
    }
  }
  protected updated(){
    const s=this.s,d=this.root.querySelector<HTMLDialogElement>('[data-notice]')!;
    if(this.root.querySelector('.pile'))void this.view.peek();
    if(this.deck.open&&!s.loading&&!s.approvalNeeded())this.settings.picker.hydrate(s.loraSource,s.draft.loras);
    const preset=this.root.querySelector<HTMLDialogElement>('[data-preset]');
    if(preset&&!preset.open)preset.showModal();
    if(s.notice&&!d.open)d.showModal();if(!s.notice&&d.open)d.close();
    const dock=this.root.querySelector('.dock');if(dock)this.observer?.observe(dock);
  }
  openPrompt(value:{text?:string;negativePrompt?:string}){
    const s=this.s;
    if(!value?.text?.trim()||!s.canEdit())return false;
    s.draft.prompt=value.text.slice(0,16000);
    if(typeof value.negativePrompt==='string')s.draft.negativePrompt=value.negativePrompt.slice(0,16000);
    this.rest.wake();s.changed();return true;
  }
  private startMode(picture:boolean){
    const s=this.s,keys=picture?['reference','image']:['text'];
    for(const mode of keys){
      const rows=s.recipes.filter(r=>r.modes?.includes(mode));
      const r=rows.find(r=>r===s.recipe)||rows.find(r=>r.id===(picture?'fasth3-omni':'minimax-h3'))||rows[0];
      if(r){void s.changeModel(r.id,undefined,mode).catch(s.fail);return}
    }
    s.ctx.toast?.(tr('unavailable'));
  }
  private stage(){
    const s=this.s,d=s.draft,url=safeVideoMediaUrl(s.file?.url),picture=s.sources.get(s.pictureId||'');
    // A work with results says nothing until they are read. It is not an empty one.
    const waiting=!url&&s.loading&&(s.work.jobIds.length>0||!!s.work.clip);
    const progress=s.progress,frame=picture&&safeVideoMediaUrl(picture.url);
    const title=!progress.active?'':progress.state==='disconnected'||progress.state==='canceling'?tr('execution_'+progress.state):
      progress.stage==='submitting'?tr('submitting'):tr('stage_'+progress.stage);
    const focus=Math.min(1,d.prompt.trim().length/90);
    return html`<section class="studio" ?inert=${this.deck.open} @pointermove=${tiltStage} @pointerleave=${tiltStage} @click=${(e:Event)=>{
      if((e.target as Element).closest('button,a,input,dialog'))return;
      this.view.closeReferences();this.rest.settle(this.root)}}>
      <div class="modes">
        <button ?disabled=${s.locked} aria-pressed=${d.mode!=='text'} @click=${()=>this.startMode(true)}>${k('그림에서 시작','Start from a picture')} <small>${k('추천','Recommended')}</small></button>
        <button ?disabled=${s.locked} aria-pressed=${d.mode==='text'} @click=${()=>this.startMode(false)}>${k('글로 시작','Start with text')}</button>
      </div>
      ${url?html`${keyed(s.selected?.id+url,this.view.preview(url,this.actions()))}${this.finish()}`:waiting?nothing:html`
        ${frame?html`<img class="start-image" src=${frame} alt=${picture?.name||''}>`:html`
        <div class="film" data-lean ?data-rolling=${progress.active} ?data-focused=${focus===1&&!progress.active}
          style=${styleMap({'--ratio':String(d.width/d.height),'--focus':String(progress.active?1:focus)})}>
          <div class="lights"><i></i><i></i><i></i></div>
          <i class="corner"></i><i class="corner"></i><i class="corner"></i><i class="corner"></i><i class="sheen"></i>
          <div class="copy"><h2>${st(progress.active?'filmRolling':'filmTitle')}</h2><span>${st(progress.active?'filmRollingHelp':'filmHelp')}</span>
          </div>
          <div class="meta"><span class="rec" ?data-ready=${this.settings.ready(s)}>${this.settings.modelName(s)}</span><span>${d.width} × ${d.height} · ${(d.frames/d.fps).toFixed(2)} S · ${d.fps} FPS</span></div>
        </div>`}
        ${frame||progress.active?nothing:html`<div class="ideas">${[1,2,3,4].map(n=>html`<button ?disabled=${!s.canEdit()||!!d.prompt.trim()} @click=${()=>{
          this.openPrompt({text:st('filmIdea'+n+'Text')});this.root.querySelector<HTMLTextAreaElement>('.prompt')?.focus();
        }}>${st('filmIdea'+n)}</button>`)}</div>`}`}
      ${progress.active?generationProgress(title,progress,progress.detail):!url&&s.job?.error?html`<p role="alert">${s.job.error}</p>`:nothing}
      ${!url&&!waiting&&!frame&&d.mode!=='text'&&!progress.active?this.view.pictureStrip():nothing}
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
          <p>${j.settings.prompt}</p></dialog>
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
  // What is in the picture is asked for only when nobody has said it yet. Afterwards it stands beside the picture in the references.
  private motion(){
    const s=this.s,p=s.plan,line=s.moves?.line||'',closed=s.working||!s.canEdit();
    return html`${s.pictureId&&!s.moves?.pictureText?html`<div class="motion-source">${this.view.description(k('그림 설명 · 비우면 동작을 풀 때 분석해요','Describe the image or analyze when planning'))}</div>`:nothing}
    ${p?.moves?.length?html`<div class="motion">
      ${s.pictureId?nothing:html`<input maxlength="4000" aria-label=${k('장면 설명','Scene description')} placeholder=${k('장면에 있는 것','What is in the scene')}
        ?disabled=${closed} .value=${live(s.moves?.given||'')} @change=${(e:Event)=>s.setDescription((e.target as HTMLInputElement).value)}>`}
      ${p.moves.map((m,i)=>html`<input aria-label=${m.en} title=${m.en} .value=${live(m.ko||m.en)} ?disabled=${closed}
        @keydown=${(e:KeyboardEvent)=>{if(e.isComposing)return;const field=e.target as HTMLInputElement;
          if(e.key==='Escape'){field.value=m.ko||m.en;e.stopPropagation()}else if(e.key==='Enter')field.blur()}}
        @change=${(e:Event)=>void s.motion((e.target as HTMLInputElement).value,this.brain,i).catch(s.fail)}>`)}
      ${s.cameras.length?html`<select aria-label=${k('카메라','Camera')} ?disabled=${closed}
        @change=${(e:Event)=>void s.motion(line,this.brain,undefined,(e.target as HTMLSelectElement).value).catch(s.fail)}>
        ${s.cameras.map(c=>html`<option value=${c.id} ?selected=${c.id===p.camera}>${k(c.ko,c.en)||c.id}</option>`)}
      </select>`:nothing}
      <button @click=${()=>{s.resetMoves();s.changed()}} ?disabled=${closed}>${k('원래 문장','Original sentence')}</button>
    </div>`:nothing}`;
  }
  private generate(){
    const s=this.s;
    const invalid=this.root.querySelector<HTMLInputElement>('.settings-pane input:invalid');
    if(invalid){void this.deck.show().then(()=>{invalid.closest('details')?.setAttribute('open','');invalid.reportValidity()});return}
    this.view.closeReferences();this.rest.settle(this.root);
    void s.run().catch(s.fail);
  }
  private assistant(){
    const ai=this.ideas,s=this.s;
    return html`<dialog data-media data-ideas aria-label=${k('영상 아이디어','Video ideas')}>
      <h3>${k('영상 아이디어','Video ideas')}</h3>
      <span>${s.recipe?.name} · ${(s.draft.frames/s.draft.fps).toFixed(2)} s</span>
      <select aria-label="AI" ?disabled=${ai.busy} @change=${(e:Event)=>ai.select((e.target as HTMLSelectElement).value)}>
        ${ai.options.map(m=>html`<option value=${m.id} ?selected=${m.id===ai.selected} ?disabled=${!ai.compatible(m)}>${m.name||m.id}</option>`)}
      </select>
      <textarea maxlength="2000" rows="3" placeholder=${k('영상 아이디어','Idea')} .value=${live(ai.row?.idea||'')}
        ?disabled=${ai.busy} @input=${(e:Event)=>ai.edit((e.target as HTMLTextAreaElement).value,!!ai.row?.usePrompt)}></textarea>
      ${s.draft.mode==='text'?nothing:html`<label><input type="checkbox" ?disabled=${ai.busy} .checked=${!!ai.row?.usePrompt}
        @change=${(e:Event)=>ai.edit(ai.row?.idea||'',(e.target as HTMLInputElement).checked)}>${k('장면 글도 제안에 사용','Include my scene text in ideas')}</label>`}
      ${ai.foreign?k('다른 작업에서 AI를 사용 중이에요','AI is in use by another project'):ai.busy?html`<button @click=${()=>ai.cancel()}>${tr('cancel')}</button>`:html`
        ${ai.needsSetup?html`<button @click=${async()=>{
          const {signal}=s;
          try{await openLocalAi(signal);if(!signal.aborted)await ai.refresh()}catch(error){s.fail(error)}
        }}>${localAiLabel()}</button>`:!ai.ready?k('사용할 AI와 참조를 확인해 주세요','Check available AI models and references'):nothing}
        <button ?disabled=${!ai.ready} @click=${()=>ai.generate('ideas',ai.row?.idea||'')}>${k('세 가지 제안','Three ideas')}</button>
        <button ?disabled=${!ai.ready} @click=${()=>ai.generate('prompt',ai.row?.idea||'')}>${k('프롬프트 쓰기','Write prompt')}</button>
        ${ai.recovered?html`<article>${ai.recovered}<button @click=${()=>ai.useRecovered()}>${k('이전 제안 적용','Use recovered suggestion')}</button></article>`:nothing}
        ${ai.ideas.map(row=>keyed(row,html`<article><strong>${row.title}</strong> <small>${ai.credit(row)}</small>
          ${row.beats?.length?html`<details><summary>${row.summary}</summary>${row.beats.map(b=>html`<p>${b.description}</p>`)}</details>`:nothing}
          <p>${row.prompt}</p>
          <button @click=${()=>{if(!ai.changed(row)||confirm(k('요청 뒤 내용이 바뀌었어요. 지금 글을 바꿀까요?','Replace the text changed since this request?')))ai.apply(row,true)}}>${k('적용','Apply')}</button>
          ${ai.revisable(row)?html`<input maxlength="2000" aria-label=${k('수정할 점','Change')} placeholder=${k('수정할 점','Change')}>
          <button ?disabled=${!ai.ready||ai.changed(row)} @click=${(e:Event)=>ai.generate('revision',((e.currentTarget as Element).previousElementSibling as HTMLInputElement).value.trim(),row)}>${k('수정 요청','Revise')}</button>`:nothing}</article>`))}
        ${ai.canUndo?html`<button @click=${()=>ai.apply()}>${k('되돌리기','Undo')}</button>`:nothing}`}
      <p role="status">${ai.error||s.error}</p>
      <button @click=${()=>void ai.refresh().catch(s.fail)}>${tr('refresh')}</button>
      <button @click=${()=>this.root.querySelector<HTMLDialogElement>('[data-ideas]')?.close()}>${k('닫기','Close')}</button>
    </dialog>`;
  }
  private dock(){
    const s=this.s,d=s.draft;
    const quiet=!s.asked||engineDown(s.execution),prep=!quiet&&!s.environments.length?s.ctx.preparation?.(s.builtin):null;
    const why=s.error||(s.storageError?tr('storageError'):'')||[prep?.title,prep?.detail].filter(Boolean).join(' · ')||(quiet?'':s.reason);
    const resting=this.rest.resting(!!s.selected||s.progress.active||s.work.jobIds.length>0);
    return html`<section class="dock" ?data-expanded=${this.deck.open} ?data-resting=${resting}>
      ${this.deck.controls(this.settings.chips(s),keyed(s.work,this.settings.view(s,s.canEdit()?()=>{this.deck.close();this.root.querySelector<HTMLDialogElement>('[data-ideas]')?.showModal();void this.ideas.refresh().catch(s.fail)}:undefined)))}
      ${this.view.references()}${resting?nothing:this.motion()}
      <div class="line">${this.view.materials(()=>{this.deck.open=false})}
      <textarea data-work-writing rows="1" class="prompt" @focus=${this.rest.wake} data-cv-field="prompt" aria-label=${k('장면과 움직임','Scene and motion')} maxlength="16000" ?readonly=${!s.canEdit()}
        placeholder=${k('무슨 일이 일어나나요? 한 줄이면 돼요','What happens? One line is enough')}
        .value=${live(d.prompt)} @input=${(e:Event)=>{d.prompt=(e.target as HTMLTextAreaElement).value;s.changed()}}></textarea></div>
      <footer class="actions">
        <button class="unfold" ?disabled=${!s.canEdit()} @click=${()=>s.working?s.cancel():void s.motion(s.plan&&s.moves?.line||d.prompt,this.brain).catch(s.fail)}>${s.working?tr('cancel'):k('동작으로 풀기','Break into moves')}</button>
        <label>${k('푸는 AI','Writer')} · <select @change=${(e:Event)=>{this.brain=(e.target as HTMLSelectElement).value;try{s.ctx.storage?.setItem(writerKey,this.brain)}catch{s.storageError=true}}}>
          <option value="local" ?selected=${this.brain==='local'}>${k('이 PC의 AI','Local AI')}</option>
          ${this.writers.map(w=>html`<option value=${w.id} ?selected=${this.brain===w.id}>${w.name||w.id}</option>`)}
        </select></label>
        <span class="hint" role="status" title=${why}>${why}</span>
        ${s.approvalNeeded()?html`<button @click=${()=>void s.exclusive(()=>s.review()).catch(s.fail)}>${note('review')}</button>`:nothing}
        ${s.uncertain?html`<button data-cv-action="recover" @click=${()=>void s.reconnect().catch(s.fail)}>${tr('reconnect')}</button>`:nothing}
        <button class="save" title=${tr('saveProject')} aria-label=${tr('saveProject')} ?disabled=${!s.canEdit()} @click=${()=>void this.session.save().catch(s.fail)}>
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 2h11l4 4v12H3zM6 2v6h8V2M6 18v-6h9v6"/></svg></button>
        ${s.online||quiet?nothing:html`<button class="launcher" @click=${s.ctx.launcher}>${k('런처 열기','Open launcher')}</button>`}
        ${s.progress.active?html`<button class="run" @click=${()=>void s.stop().catch(s.fail)}>${tr('cancel')}</button>`:
          html`<button class="run" title=${why} ?disabled=${!!s.reason||s.working||this.ideas.busy} @click=${()=>this.generate()}>${k('영상 생성','Generate video')}</button>`}
      </footer>
    </section>`;
  }
  render(){
    const s=this.s;if(!s)return nothing;
    return html`<main>${this.menu.view(this.session,true,false,'video')}${this.stage()}${this.dock()}
      <awiw-comfy-off .engine=${s.execution} .launcher=${s.ctx.launcher}></awiw-comfy-off>
      ${this.view.dialogs()}${this.settings.presetDialog(s)}${keyed(s.work,this.assistant())}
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
