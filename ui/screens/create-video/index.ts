import {bindCreationWork} from '../../../shared/active-creation.js';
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
import {createStyles,tiltStage} from '../../parts/create/stage.ts';
import {WorkMenu,workStyles} from '../../parts/create/work-menu.ts';
import {SettingsDeck,deckStyles,stageText as st} from '../../parts/create/settings-deck.ts';
import {pickerStyles} from '../../parts/create/lora-picker.ts';
import '../../parts/create/comfy-off.ts';
import {engineDown} from '../../../shared/comfy-engine.js';
import {VideoIdeas} from '../../data/video-ideas.ts';
import {VideoSession} from '../../data/create-video.ts';
import {videoText as tr,type Clip,type Take,type VideoContext} from '../../data/video-projects.ts';
import {openLocalAi,localAiLabel} from '../../data/local-ai-setup.ts';
import {generationProgress,jobLabel} from '../../parts/create/generation-progress.ts';
import {VideoSettings} from './settings.ts';
import {VideoMedia} from './media.ts';
import {videoStyles} from './styles.ts';

type Incoming=Parameters<VideoSession['handoff']>[1];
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
  static styles=[base,controls,createStyles,workStyles,deckStyles,pickerStyles,videoStyles];
  private menu=new WorkMenu(()=>this.requestUpdate(),row=>describeSavedWork('video',row));
  private settings=new VideoSettings(()=>this.requestUpdate());
  private deck!:SettingsDeck;
  private view!:VideoMedia;
  private ideas!:VideoIdeas;
  session!:VideoSession;
  private seen?:object;
  private observer?:ResizeObserver;
  private writers:{id:string;name:string}[]=[];
  private brain='local';
  private get root(){return this.shadowRoot!}
  async start(ctx:VideoContext){
    const update=()=>{if(this.isConnected)this.requestUpdate()};
    const s=this.session=new VideoSession(ctx,update);
    bindCreationWork(this.ownerDocument,'video',s.signal,()=>s.loading||s.transient?'':s.getActiveId());
    this.deck=new SettingsDeck(this.root,async()=>{update();await this.updateComplete});
    this.view=new VideoMedia(s,update,this.root);this.ideas=new VideoIdeas(s,update);
    this.root.addEventListener('keydown',e=>{
      if((e as KeyboardEvent).key==='Escape'&&this.view.closePictures()){e.stopPropagation();return}
      if((e as KeyboardEvent).key==='Escape'&&this.deck.open&&!this.root.querySelector('dialog[open],:popover-open')){
        this.deck.close();e.stopPropagation();
      }
    },{signal:s.signal});
    ctx.workControls?.mount(this.root,s.signal,()=>s.canEdit()?{work:s.transient?'new':s.project.id,scene:s.scene.id}:null,
      ()=>s.canEdit()&&!s.scene.candidates?.length?{draft:s.draft,recipe:s.recipe,initialSave:s.initialSave}:undefined,
      {show:this.menu.showOffer,prepare:(field,value)=>this.settings.prepareSetting(s,field,value)});
    if(globalThis.ResizeObserver){
      this.observer=new ResizeObserver(()=>{this.style.setProperty('--stage-height',this.clientHeight-(this.root.querySelector<HTMLElement>('.dock')?.offsetHeight||0)+'px')});
      this.observer.observe(this);
    }
    void s.writers().then(result=>{
      this.writers=result.paid||[];
      const saved=ctx.storage?.getItem(writerKey);
      this.brain=saved==='local'||this.writers.some(w=>w.id===saved)?saved!:this.writers[0]?.id||'local';update();
    }).catch(()=>{this.writers=[]});
    await s.start(new URLSearchParams(location.hash.split('?')[1]||''));
    void this.ideas.resume();
    await this.updateComplete;
  }
  disconnectedCallback(){
    this.observer?.disconnect();this.settings.clear();this.ideas?.stop();this.view?.stop();this.session?.stop();super.disconnectedCallback();
  }
  protected willUpdate(){
    if(this.seen!==this.session.project){
      this.seen=this.session.project;this.expanded=false;
      this.ideas.clear();this.view.stop();this.settings.clear();this.deck.open=false;
    }
  }
  protected updated(){
    const s=this.session,d=this.root.querySelector<HTMLDialogElement>('[data-notice]')!;
    if(this.root.querySelector('.pile'))void this.view.peek();
    if(this.deck.open&&!s.loading&&!s.readOnly&&!s.approvalNeeded())this.settings.picker.hydrate(s.loraSource,s.draft.loras);
    const preset=this.root.querySelector<HTMLDialogElement>('[data-preset]');
    if(preset&&!preset.open)preset.showModal();
    if(s.notice&&!d.open)d.showModal();if(!s.notice&&d.open)d.close();
    const dock=this.root.querySelector('.dock');if(dock)this.observer?.observe(dock);
  }
  openPrompt(value:{text?:string;negativePrompt?:string}){
    const s=this.session;
    if(!value?.text?.trim()||!s.canEdit())return false;
    s.draft.prompt=value.text.slice(0,16000);
    if(typeof value.negativePrompt==='string')s.draft.negativePrompt=value.negativePrompt.slice(0,16000);
    s.changed();return true;
  }
  private expanded=false;
  private startMode(picture:boolean){
    const s=this.session,keys=picture?['reference','image']:['text'];
    for(const mode of keys){
      const rows=s.recipes.filter(r=>r.modes?.includes(mode));
      const r=rows.find(r=>r===s.recipe)||rows.find(r=>r.id===(picture?'fasth3-omni':'minimax-h3'))||rows[0];
      if(r){void s.changeModel(r.id,undefined,mode).catch(s.fail);return}
    }
    s.ctx.toast?.(tr('unavailable'));
  }
  private stage(){
    const s=this.session,d=s.draft,url=safeVideoMediaUrl(s.file?.url),picture=s.sources.get(s.pictureId||'');
    const progress=s.progress,frame=picture&&safeVideoMediaUrl(picture.url);
    const title=!progress.active?'':progress.state==='disconnected'||progress.state==='canceling'?tr('execution_'+progress.state):
      progress.stage==='submitting'?tr('submitting'):tr('stage_'+progress.stage);
    return html`<section class="studio" ?inert=${this.deck.open}>
      ${!s.readOnly?html`<div class="modes">
        <button ?disabled=${s.locked} aria-pressed=${d.mode!=='text'} @click=${()=>this.startMode(true)}>${k('그림에서 시작','Start from a picture')} <small>${k('추천','Recommended')}</small></button>
        <button ?disabled=${s.locked} aria-pressed=${d.mode==='text'} @click=${()=>this.startMode(false)}>${k('글로 시작','Start with text')}</button>
      </div>`:html`<p>${tr('legacyReadOnlyHelp')}</p>`}
      ${url?html`${keyed(s.selected?.id+url,this.view.preview(url))}${this.view.tools()}`:html`
        ${frame?html`<img class="start-image" src=${frame} alt=${picture?.name||''}>`:html`
        <div class="film" @pointermove=${tiltStage} @pointerleave=${tiltStage} style=${styleMap({'--ratio':String(d.width/d.height)})}>
          <i class="glow"></i>
          <i class="corner"></i><i class="corner"></i><i class="corner"></i><i class="corner"></i>
          <div class="copy"><h2>${st(progress.active?'filmRolling':'filmTitle')}</h2><span>${st(progress.active?'filmRollingHelp':'filmHelp')}</span>
          </div>
          <div class="meta"><span>● ${this.settings.modelName(s)}</span><span>${d.width} × ${d.height} · ${(d.frames/d.fps).toFixed(2)} S · ${d.fps} FPS</span></div>
        </div>`}
        ${frame||progress.active||s.readOnly?nothing:html`<div class="ideas">${[1,2,3,4].map(n=>html`<button ?disabled=${!s.canEdit()||!!d.prompt.trim()} @click=${()=>{
          this.openPrompt({text:st('filmIdea'+n+'Text')});this.root.querySelector<HTMLTextAreaElement>('.prompt')?.focus();
        }}>${st('filmIdea'+n)}</button>`)}</div>`}`}
      ${progress.active?generationProgress(title,progress,progress.detail):nothing}
      ${!url&&!frame&&d.mode!=='text'&&!progress.active&&!s.readOnly?this.view.pictureStrip():nothing}
      ${this.results()}
    </section>`;
  }
  private rename(c:Clip){
    const s=this.session,name=prompt(tr('renameClip'),c.name)?.trim().slice(0,160);
    if(!name||!s.canEdit())return;
    const key=s.sourceKey(c.source);
    s.project.clipNames=[...s.project.clipNames.filter(x=>s.sourceKey(x.source)!==key),{name,source:c.source}];
    for(const clip of s.items)if(s.sourceKey(clip.source)===key)clip.name=name;
    s.changed();
  }
  private results(){
    const s=this.session,list=s.readOnly?s.items:s.candidates;
    const others=s.readOnly?[]:s.others;
    if(!list.length&&!others.length&&!s.project.exports.length)return nothing;
    return html`<aside class="results">
      ${list.map(c=>{
        const preview=safeVideoMediaUrl(c.sourceInfo?.url);
        const j=s.jobFor(c),active=s.selected&&(s.readOnly?c.id===s.selected.id:s.sourceKey(c.source)===s.sourceKey(s.selected.source));
        return html`<div><button aria-pressed=${!!active} @click=${()=>this.view.select(c)}>${preview?html`<video src=${preview+'#t=0.01'} loading="lazy" muted playsinline preload="metadata" aria-hidden="true"></video>`:nothing}${c.name}</button>
          ${s.readOnly?nothing:html`<small>${j?jobLabel(j.status,tr):''} ${j?.error||''}</small>
            ${active&&j?.settings?html`<details><summary>${k('생성 정보','Generation details')}</summary>
              <p>${j.settings.models?.primary} · ${j.settings.width} × ${j.settings.height} · ${j.settings.fps} fps · ${tr('seed')} ${j.settings.seed}</p>
              <p>${j.settings.prompt}</p></details>`:nothing}
            ${active&&s.canEdit()?html`<button @click=${()=>this.rename(c)}>${tr('renameClip')}</button>
            ${j?.settings?html`<button data-cv-action="reuse" @click=${()=>void s.handoff('settings',{name:c.name,settings:j.settings,environmentId:j.environmentId}).catch(s.fail)}>${k('재사용','Reuse')}</button>`:nothing}
            ${j?.files?.filter(f=>safeVideoMediaUrl(f.url)).map(f=>html`<a href=${f.url} download>${f.filename}</a>`)}
            <button @click=${()=>{if(confirm(tr('removeTakeHelp')))void s.remove(c).catch(s.fail)}}>${tr('removeTake')}</button>`:nothing}`}
        </div>`;
      })}
      ${others.length?html`<p>${st('otherWorks')}</p>
        ${(this.expanded?others:others.slice(0,4)).map(c=>{const job=s.jobFor(c),name=said(c,job);return html`<button class="other" aria-pressed=${s.selected?.id===c.id}
          title=${name} @click=${()=>this.view.select(c)}><video src=${safeVideoMediaUrl(c.sourceInfo?.url)+'#t=0.01'} muted playsinline preload="metadata" aria-hidden="true"></video><span>${name}<small>${made(job)}</small></span></button>`})}
        ${others.length>4?html`<button aria-expanded=${this.expanded} @click=${()=>{this.expanded=!this.expanded;this.requestUpdate()}}>${st(this.expanded?'railLess':'railMore',{count:others.length})}</button>`:nothing}`:nothing}
      ${s.project.exports.map(x=>html`<div>${jobLabel(x.status,tr)} · ${x.format}
        ${safeVideoMediaUrl(x.url)?html`<a href=${x.url} download>${tr('downloadSequence')}</a>`:nothing}
        ${x.status==='complete'&&x.saveStatus==='failed'&&x.outputAvailable!==false?html`<button @click=${()=>void s.command('resave',x.id).catch(s.fail)}>${tr('retrySave')}</button>`:nothing}
        ${x.status==='complete'&&x.saveStatus==='saved'&&x.outputAvailable!==false?this.view.editButton(x.assetId):nothing}
        ${['exporting','queued','running'].includes(x.status)?html`<button @click=${()=>void s.command('cancel',x.id).catch(s.fail)}>${tr('cancel')}</button>`:nothing}
      </div>`)}
    </aside>`;
  }
  private motion(){
    const s=this.session,p=s.plan,line=s.moves?.line||'';
    return html`${s.pictureId||p?html`<div class="motion-source">
      <input maxlength="4000" aria-label=${k('장면 설명','Scene description')}
        placeholder=${s.pictureId?k('그림 설명 · 비우면 동작을 풀 때 분석해요','Describe the image or analyze when planning'):k('장면에 있는 것','What is in the scene')}
        ?disabled=${s.working||!s.canEdit()} .value=${live((s.pictureId?s.moves?.pictureText:s.moves?.given)||'')}
        @input=${(e:Event)=>s.setDescription((e.target as HTMLInputElement).value)}>
      ${p?html`<button @click=${()=>{s.resetMoves();s.changed()}} ?disabled=${!s.canEdit()||s.working}>${k('원래 문장','Original sentence')}</button>`:nothing}
    </div>`:nothing}
    ${p?.moves?.length?html`<div class="motion">
      ${p.moves.map((m,i)=>html`<input aria-label=${m.en} title=${m.en} .value=${live(m.ko||m.en)} ?disabled=${s.working||!s.canEdit()}
        @keydown=${(e:KeyboardEvent)=>{if(e.isComposing)return;const field=e.target as HTMLInputElement;
          if(e.key==='Escape'){field.value=m.ko||m.en;e.stopPropagation()}else if(e.key==='Enter')field.blur()}}
        @change=${(e:Event)=>void s.motion((e.target as HTMLInputElement).value,this.brain,i).catch(s.fail)}>`)}
      ${s.cameras.length?html`<select aria-label=${k('카메라','Camera')} ?disabled=${!s.canEdit()||s.working}
        @change=${(e:Event)=>void s.motion(line,this.brain,undefined,(e.target as HTMLSelectElement).value).catch(s.fail)}>
        ${s.cameras.map(c=>html`<option value=${c.id} ?selected=${c.id===p.camera}>${k(c.ko,c.en)||c.id}</option>`)}
      </select>`:nothing}
    </div>`:nothing}`;
  }
  private generate(){
    const s=this.session;
    const invalid=this.root.querySelector<HTMLInputElement>('.settings-pane input:invalid');
    if(invalid){void this.deck.show().then(()=>{invalid.closest('details')?.setAttribute('open','');invalid.reportValidity()});return}
    void s.run().catch(s.fail);
  }
  private assistant(){
    const ai=this.ideas,s=this.session;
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
          const project=s.project;
          try{await openLocalAi(s.signal);if(!s.signal.aborted&&project===s.project)await ai.refresh()}catch(error){s.fail(error)}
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
    const s=this.session,d=s.draft;
    if(s.readOnly)return html`<footer class="archive">${tr('legacyReadOnlyTitle')} ${s.error}</footer>`;
    const quiet=!s.asked||engineDown(s.execution),prep=!quiet&&!s.environments.length?s.ctx.preparation?.(s.builtin):null;
    const why=s.error||[prep?.title,prep?.detail].filter(Boolean).join(' · ')||(quiet?'':s.reason);
    return html`<section class="dock" ?data-expanded=${this.deck.open}>
      ${this.deck.controls(this.settings.chips(s),keyed(s.project,this.settings.view(s,s.canEdit()?()=>{this.deck.close();this.root.querySelector<HTMLDialogElement>('[data-ideas]')?.showModal();void this.ideas.refresh().catch(s.fail)}:undefined)))}
      ${this.view.references()}${this.motion()}
      <textarea rows="1" class="prompt" data-work-writing data-cv-field="prompt" aria-label=${k('장면과 움직임','Scene and motion')} maxlength="16000" ?readonly=${!s.canEdit()}
        placeholder=${k('무슨 일이 일어나나요? 한 줄이면 돼요','What happens? One line is enough')}
        .value=${live(d.prompt)} @input=${(e:Event)=>{d.prompt=(e.target as HTMLTextAreaElement).value;s.changed()}}></textarea>
      <footer class="actions">
        <button class="unfold" ?disabled=${!s.canEdit()} @click=${()=>s.working?s.cancel():void s.motion(s.plan&&s.moves?.line||d.prompt,this.brain).catch(s.fail)}>${s.working?tr('cancel'):k('동작으로 풀기','Break into moves')}</button>
        <label>${k('푸는 AI','Writer')} · <select @change=${(e:Event)=>{this.brain=(e.target as HTMLSelectElement).value;try{s.ctx.storage?.setItem(writerKey,this.brain)}catch{s.storageError=true}}}>
          <option value="local" ?selected=${this.brain==='local'}>${k('이 PC의 AI','Local AI')}</option>
          ${this.writers.map(w=>html`<option value=${w.id} ?selected=${this.brain===w.id}>${w.name||w.id}</option>`)}
        </select></label>
        <span class="hint" role="status" title=${why}>${why}</span>
        ${s.approvalNeeded()?html`<button @click=${()=>void s.exclusive(()=>s.review()).catch(s.fail)}>${note('review')}</button>`:nothing}
        ${s.uncertain?html`<button data-cv-action="recover" @click=${()=>void s.reconnect().catch(s.fail)}>${tr('reconnect')}</button>`:nothing}
        ${s.conflict?html`<button @click=${()=>{if(confirm(tr('saveConflict')))void s.action('reload').catch(s.fail)}}>${k('다시 읽기','Reload')}</button>`:nothing}
        <button class="save" title=${tr('saveProject')} aria-label=${tr('saveProject')} ?disabled=${!s.canEdit()||!s.owner} @click=${()=>void s.flush(true).catch(s.fail)}>
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M3 2h11l4 4v12H3zM6 2v6h8V2M6 18v-6h9v6"/></svg></button>
        ${s.online||quiet?nothing:html`<button class="launcher" @click=${s.ctx.launcher}>${k('런처 열기','Open launcher')}</button>`}
        ${s.progress.active?html`<button class="run" @click=${()=>void s.command('stop').catch(s.fail)}>${tr('cancel')}</button>`:
          html`<button class="run" title=${why} ?disabled=${!!s.reason||s.working||this.ideas.busy} @click=${()=>this.generate()}>${k('영상 생성','Generate video')}</button>`}
      </footer>
    </section>`;
  }
  render(){
    const s=this.session;if(!s)return nothing;
    return html`<main>${this.menu.view(s,!s.readOnly,s.readOnly,'video')}${this.stage()}${this.dock()}
      <awiw-comfy-off .engine=${s.execution} .launcher=${s.ctx.launcher}></awiw-comfy-off>
      ${this.view.dialogs()}${this.settings.presetDialog(s)}${keyed(s.project,this.assistant())}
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
  const ready=screen.start({...ctx,...options});
  const send=async(kind:Parameters<VideoSession['handoff']>[0],v:Incoming)=>{
    await ready;try{return await screen.session.handoff(kind,v)}catch(e){screen.session.fail(e);return false}
  };
  return {ready,unmount:()=>screen.remove(),
    openPrompt:async(v:Parameters<CreateVideo['openPrompt']>[0])=>{await ready;return screen.openPrompt(v)},
    openSettings:(v:Incoming)=>send('settings',v),openImage:(v:Incoming)=>send('image',v),
    receiveVideo:(v:string|{id?:string;assetId?:string;name?:string})=>send('video',typeof v==='string'?{assetId:v}:{assetId:v?.assetId||v?.id,name:v?.name})};
}
