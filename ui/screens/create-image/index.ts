import { LitElement, html, nothing } from 'lit';
import {keyed} from 'lit/directives/keyed.js';
import {describeSavedWork} from '../../../shared/composer-work-summary.js';
import { live } from 'lit/directives/live.js';
import { styleMap } from 'lit/directives/style-map.js';
import {openLocalAi,localAiLabel} from '../../parts/local-ai/window.ts';
import {imageProgress,jobLabel} from '../../parts/create/generation-progress.ts';
import { base,motionReduced } from '../../parts/base.ts';
import { controls } from '../../parts/controls.ts';
import {workForResult} from '../../data/creation-jobs.ts';
import { WorkMenu, workStyles } from '../../parts/create/work-menu.ts';
import { SettingsDeck, stageText as st } from '../../parts/create/settings-deck.ts';
import { ImageSession, imageActive, imageText as tr, type Draft } from '../../data/create-image.ts';
import { ImageSettings, settingsStyles } from './settings.ts';
import {ImageSuggestions, PhotoRemix, type Recommendation} from '../../data/image-assistance.ts';
import {Recent,railResult,railStyles} from '../../parts/create/recent.ts';
import {ComposerRest,restStyles} from '../../parts/create/composer-rest.ts';
import {boxStyles,followLight} from '../../parts/create/composer-box.ts';
import {wordDialStyles} from '../../parts/create/word-dial.ts';
import {ImageWords,wordStyles} from './words.ts';
import {ImageBlend,blendStyles} from './blend.ts';
import {ImageFix,fixStyles} from './fix.ts';
import {EditImages,imageInput} from '../../data/edit-image.js';
import {FixTools,type Origin} from '../../data/image-fix.ts';
import {resultActionStyles} from '../../parts/create/result-actions.ts';
import {stageIcon,tiltStage} from '../../parts/create/stage.ts';
import {suggestionView,suggestionStyles} from './suggestions.ts';
import { stageStyles } from './stage.ts';
import { createCreationSession, mountCreationScreen } from '../../../shared/creation-session.js';
import { workText } from '../../../shared/creation-text.js';
import { imageWorkSupportsWorkspace } from '../../../shared/image-workspace-kind.js';
import { imageGenerationSettings } from '../../../shared/image-generation-settings.js';
import {restoreProof} from '../../../shared/image-remix.js';
import { imageFileTarget, imageJobPreview, imageJobBasePreview, imageOutputFiles, authoredCreation, hasLegacyImage, restoreImageDraft, starterIdeas } from '../../../shared/image-draft.js';
import { composerJobEnvironment } from '../../../shared/composer-job-environments.js';
import {direction,outputSubfolder,workGestures,type ChooseAsset,type CreationContext} from '../../data/creation-context.ts';
import '../../parts/create/comfy-off.ts';
import {engineDown} from '../../../shared/comfy-engine.js';
import { koEn } from '../../../shared/i18n.js';
import { preparingWords, sentWords } from '../../parts/create/sent-words.ts';

type Snapshot=ImageSession['work'];
type Target={environmentId:string;promptId:string;fileIndex:number;name?:string}|{sourceId:string;environmentId:string;name?:string}|{assetId:string;name?:string};
type Context=CreationContext<Snapshot>&{
  preparation:(value:unknown)=>{actionLabel:string;detail:string};
  launcher:()=>void; hub:(environmentId:string)=>void; chooseAsset?:ChooseAsset; character?:Record<string,Function>; receiveEditedAsset?:(input:unknown)=>Promise<unknown>; openImage:(value:Target)=>void;openVideo:(value:Target)=>void;
  workflow?:(value:{name:string;environmentId:string;workflow:object;format:string})=>void;
  gallery?:()=>void;
  chooseOnePicture?:Parameters<ImageSuggestions['approve']>[1];
  review?:(args:{header:HTMLElement;job:ImageSession['selected'];environmentId:string;file:unknown;storage:Storage|null;
    fetcher:typeof fetch;signal:AbortSignal;ko:boolean})=>void;
  takeOnePicture?:(value:Recommendation)=>null|{
    current:()=>boolean;recheck:(fetcher:typeof fetch,signal:AbortSignal,storage:Storage|null)=>Promise<boolean>;reviewTicket?:unknown;
  };
  recordReview?:(storage:Storage|null,environment:string,job:string,review:unknown)=>void;
};

const ratio=(w:number,h:number)=>{
  let a=w,b=h;while(b)[a,b]=[b,a%b];
  return (w/a)+' : '+(h/a);
};
const errorText=(e:unknown)=>e instanceof Error?e.message:String(e);

class CreateImage extends LitElement {
  static styles=[base,controls,workStyles,settingsStyles,suggestionStyles,railStyles,resultActionStyles,stageStyles,restStyles,boxStyles,wordDialStyles,wordStyles,blendStyles,fixStyles];
  private context!:Context;
  private s!:ImageSession;
  private session!:ReturnType<typeof createCreationSession>;
  private recentRail=new Recent(()=>this.requestUpdate());
  private rest=new ComposerRest(()=>this.requestUpdate());
  private menu=new WorkMenu(()=>this.requestUpdate(),row=>describeSavedWork('image',row));
  private checkingPair=false;
  private suggestions!:ImageSuggestions;
  private remix!:PhotoRemix;
  private settings=new ImageSettings(()=>this.requestUpdate(),()=>this.context.workControls);
  private deck!:SettingsDeck;
  private observer?:ResizeObserver;
  private mounted=false;
  private starting=true;
  private refreshTimer?:number;
  private installing?:Promise<boolean>;
  private automatic=false;
  private lifetime=new AbortController();
  private words=new ImageWords({session:()=>this.s,save:()=>this.save(),repaint:()=>this.requestUpdate(),report:e=>this.report(e),opened:()=>{this.deck.open=false;this.rest.wake()}});
  private blend=new ImageBlend({session:()=>this.s,root:()=>this.root,save:()=>this.save(),repaint:()=>this.requestUpdate(),report:e=>this.report(e),validate:()=>this.validate(),
    opened:()=>{this.releasePhoto();this.words.close();this.deck.open=false;this.rest.wake()},names:files=>this.settings.fileLabels(files),list:()=>this.settings.modelList});
  private fix=new ImageFix({session:()=>this.s,root:()=>this.root,save:()=>this.save(),repaint:()=>this.requestUpdate(),report:e=>this.report(e),usable:()=>this.usable(),
    elsewhere:()=>!!this.photo||this.blend.open||!!this.s.peek||this.automatic,canRepeat:()=>this.s.ready&&!!this.s.draft.prompt.trim(),finish:()=>this.characterReady?{label:koEn('캐릭터에 쓰기','Use for the character'),run:()=>this.toCharacter()}:null,again:()=>this.make(),leave:()=>{this.fix.write(true);this.rest.wake()},
    hub:id=>this.context.hub(id),chooseAsset:request=>this.context.chooseAsset!(request),character:()=>this.context.character?.characterEditOutputContext(this.s.work.characterEdit)??null});
  private photoRequest=0;
  private photo?:{file:File;url:string};
  private stageHeight=0;
  private get root(){return this.shadowRoot!}
  private save=()=>{this.session.capture();this.requestUpdate()};
  private report=(reason:unknown)=>{
    if(this.mounted && (reason as Error)?.name!=='AbortError'){this.s.error=errorText(reason);this.requestUpdate()}
  };
  private resetView(){
    this.releasePhoto();this.suggestions.clear();this.settings.clear();this.recentRail.fold();this.words.clear();this.blend.clear();this.fix.clear();this.rest.settle(this.root);
    this.deck.open=false;
    for(const details of this.root.querySelectorAll('details'))details.open=false;
  }
  async start(ctx:Context,restoreCurrent=false){
    this.context=ctx;
    let initial:Partial<Snapshot>={};
    try{initial=JSON.parse(ctx.storage?.getItem('awiw.composer.image.v1')||'{}')||{}}catch{initial={}}
    if(!imageWorkSupportsWorkspace(initial,'create'))initial={};
    this.deck=new SettingsDeck(this.root,()=>{this.words.close();this.requestUpdate();return this.updateComplete});
    this.s=new ImageSession(initial,ctx.fetcher,persist=>persist?this.save():this.requestUpdate(),apply=>this.session.fillDefaults(apply));
    this.suggestions=new ImageSuggestions(ctx.storage,ctx.fetcher,()=>this.requestUpdate(),this.lifetime.signal);
    this.remix=new PhotoRemix(ctx.fetcher,()=>this.requestUpdate());
    const s=this.s;
    const options={
      kind:'image',storage:ctx.storage,store:ctx.workStore,controls:ctx.workControls,toast:ctx.toast,
      ...workGestures(ctx,()=>s.work,{
        show:this.menu.showOffer,
        prepare:(field,value)=>{
          if(s.busy||this.automatic||this.session.waiting||typeof value!=='string')return;
          if(field==='shape'&&direction(s.draft)!==value&&['portrait','landscape','square'].includes(value))return ()=>this.settings.shape(s,value,this.save);
          if(field==='prompt'&&value.length<=262144)return ()=>{s.draft.prompt=value;this.save();return true};
        }
      }),
      deferEmptyWork:true,saveSettingsOnlyDraft:false,hasLegacyWork:hasLegacyImage(initial),
      acceptsWork:(work:unknown)=>imageWorkSupportsWorkspace(work,'create'),hasAuthoredContent:authoredCreation,
      createSnapshot:()=>s.fresh(),getSnapshot:()=>s.work,duplicateSnapshot:(value:Snapshot)=>s.duplicate(value),
      applySnapshot:(snapshot:Snapshot)=>{
        this.resetView();s.install(snapshot);
        if(this.mounted && !this.starting)this.installing=s.refresh();
      },
      isTitleBusy:()=>s.submissionBlocked||this.remix.busy||this.automatic,
      isBusy:()=>!this.starting && this.session.hasCurrent() && (s.busy||this.remix.busy||this.automatic),paint:()=>this.requestUpdate(),onLastClose:()=>this.session.createWork()
    };
    this.session=createCreationSession(options);
    this.mounted=true;
    this.root.addEventListener('keydown',event=>{
      const e=event as KeyboardEvent;
      if(e.key!=='Escape'||e.isComposing||this.root.querySelector('dialog[open],:popover-open'))return;
      if(this.words.open)this.words.close();
      else if(this.deck.open)this.deck.close();
      else if(this.photo)this.releasePhoto();
      else if(!this.blend.release()&&!this.fix.release())return;
      e.preventDefault();e.stopPropagation();this.requestUpdate();
    },{signal:this.lifetime.signal});
    this.addEventListener('dragover',e=>{if(e.dataTransfer?.types.includes('Files'))e.preventDefault()},{signal:this.lifetime.signal});
    this.addEventListener('drop',e=>{
      const file=e.dataTransfer?.files[0];if(file){e.preventDefault();this.startPhoto(file)}
    },{signal:this.lifetime.signal});
    await mountCreationScreen(this.session,this.root,restoreCurrent,this.lifetime.signal);
    if(!this.mounted)return;
    this.starting=false;
    if(this.mounted)void s.refresh();
    if(!this.mounted)return;
    this.requestUpdate();await this.updateComplete;
    this.observer=new ResizeObserver(()=>{
      const height=this.clientHeight-this.root.querySelector<HTMLElement>('.dock')!.offsetHeight;
      if(height!==this.stageHeight){this.stageHeight=height;this.requestUpdate()}
    });
    ctx.watch?.(()=>{if(!s.busy&&!s.loading)void s.refresh()},this.lifetime.signal);
    this.refreshTimer=window.setInterval(()=>{
      if(!document.hidden&&!s.busy&&!s.loading&&!this.automatic&&!this.remix.busy&&!s.catalog&&this.session.hasCurrent())void s.refresh();
    },8000);
    this.observer.observe(this);this.observer.observe(this.root.querySelector('.dock')!);
  }
  disconnectedCallback(){
    this.mounted=false;clearInterval(this.refreshTimer);this.observer?.disconnect();this.lifetime.abort();
    this.settings.clear();if(this.s)this.blend.stop();this.session?.unmount();this.s?.dispose();this.suggestions?.clear();this.releasePhoto();
    super.disconnectedCallback();
  }
  private usable(){return this.mounted && this.session.hasCurrent() && !this.session.blocked()}
  openPrompt(value:{text:string;negativePrompt?:string}){
    if(!this.usable()||!value?.text?.trim())return false;
    const work=this.s.work;
    this.resetView();
    this.s.peek=undefined;work.draft.prompt=value.text.slice(0,262144);
    if(typeof value.negativePrompt==='string')work.draft.negativePrompt=value.negativePrompt.slice(0,262144);
    work.remix={appliedProof:null};
    this.rest.wake();this.save();return true;
  }
  async openSettings(value:{generation:unknown;name?:string}){
    const settings=imageGenerationSettings(value?.generation);
    if(!settings||!this.usable())return false;
    const snapshot={...this.s.fresh(),draft:restoreImageDraft(settings),random:false,preserveModelSelection:true};
    const name=(value.name||tr('title')).replace(/\.[^./\\]+$/,'').slice(0,130);
    return this.session.createWork({snapshot,title:tr('reusedImageName',{name})});
  }
  async openPhoto(value:{assetId:string;name?:string}){
    if(!this.usable())return false;
    return this.loadPhoto(this.s.photo(value.assetId,value.name||'picture.png'));
  }
  /** A picture from elsewhere, to be changed by saying it. A Character's own picture goes back to that Character. */
  async openFix({name,characterEdit,...origin}:Origin&{name?:string;characterEdit?:unknown}){
    if(!this.usable())return false;
    try{
      // Handed over as the screen opens, before it knows its ComfyUI.
      if(!this.s.work.environmentId)await this.s.refresh();
      if(!this.usable())return false;
      const {environmentId}=this.s.work;
      if(!environmentId)throw new Error(tr('unavailable'));
      const root=await new FixTools(this.s.work,this.context.fetcher,this.s.signal).source('imageDataUrl' in origin?{...origin,name}:origin);
      if(!this.usable())return false;
      const snapshot={...this.s.fresh(),fix:{root:{...root,...('assetId' in origin?{assetId:origin.assetId}:{})},steps:{},tip:''},...(characterEdit?{characterEdit}:{})};
      return this.session.createWork({snapshot,title:(name||root.name||tr('title')).replace(/\.[^./\\]+$/,'').slice(0,130)});
    }catch(e){this.report(e);return false}
  }
  private get characterReady(){const {work,selected}=this.s;return !!this.context.character?.characterEditOutputContext(work.characterEdit)&&!!selected&&selected.promptId in work.fix.steps&&imageOutputFiles(selected).length>0}
  /** The changed picture is kept as one of the character's own and goes back to where it came from. */
  private async toCharacter(){
    const {s,session}=this,{work,signal,selected}=s,rules=this.context.character!,id=session.getActiveId(),{context,...binding}={...rules.characterEditSaveBinding(work.characterEdit,id),context:rules.characterEditOutputContext(work.characterEdit)};
    const current=()=>!signal.aborted&&session.getActiveId()===id;
    const made=await new FixTools(work,this.context.fetcher,signal).made(selected!.promptId);
    if(!made||!current())return;
    const saved=await new EditImages(this.context.fetcher,signal).keepForCharacter({sourceId:made.id,environmentId:composerJobEnvironment(work,selected!.promptId)},context);
    const next=current()&&rules.recordCharacterEditSaved(work.characterEdit,saved,binding,id);
    if(!next)return;
    work.characterEdit=next;this.save();await session.flush();
    const applied=await rules.applyCharacterEditSaved(next,{receiveEditedAsset:this.context.receiveEditedAsset,isCurrent:current});
    if(current()){work.characterEdit=applied;this.save();await session.flush()}
  }
  private async loadPhoto(pending:Promise<File>,parent=''){
    const request=++this.photoRequest;
    try{
      const file=await pending;
      if(request!==this.photoRequest||(parent&&this.s.work.selectedId!==parent)||!this.startPhoto(file))return false;
      this.remix.parent=parent;
      return true;
    }catch(e){if(request===this.photoRequest)this.report(e);return false}
  }
  private releasePhoto(){this.photoRequest++;this.remix?.reset();if(this.photo)URL.revokeObjectURL(this.photo.url);this.photo=undefined}
  private startPhoto(file:File){
    if(!this.usable())return false;
    if(!['image/png','image/jpeg','image/webp'].includes(file.type)){this.report(st('photoKind'));return false}
    if(file.size>30*1024*1024){this.report(st('photoLarge'));return false}
    this.releasePhoto();this.blend.aside();this.s.peek=undefined;this.photo={file,url:URL.createObjectURL(file)};this.requestUpdate();return true;
  }
  private async folder(){
    const {signal}=this.s,root=this.s.catalog?.options?.output?.root,env=this.s.work.environmentId;
    if(!root)return;
    const selected=await this.context.chooseFolder?.(root);
    if(signal.aborted||!selected||!this.usable()||this.s.work.environmentId!==env||this.s.catalog?.options?.output?.root!==root)return;
    const folder=outputSubfolder('image',root,selected);
    if(folder===null){this.report(tr('outsideOutput'));return}
    this.s.draft.output.subfolder=folder;this.save();
  }
  private validate(requireText=true){
    if(requireText&&!this.s.draft.prompt.trim()){
      const field=this.root.querySelector<HTMLTextAreaElement>('.prompt');
      field?.focus();field?.reportValidity();return false;
    }
    const bad=this.root.querySelector<HTMLInputElement>('.settings-pane input:invalid,.settings-pane textarea:invalid,.settings-pane select:invalid');
    if(!bad)return true;
    const details=bad.closest('details');if(details)details.open=true;
    void this.deck.show().then(()=>{bad.focus();bad.reportValidity()});
    return false;
  }
  private mood?:number;
  private sheet(){
    const {draft:d,catalog}=this.s;
    const w=Math.max(1,d.width),h=Math.max(1,d.height);
    return html`<div class="paper-wrap">
      <div class="paper" data-lean data-mood=${this.mood??nothing} style=${styleMap({'--aspect':String(w/h)})}>
        <div class="lights"><i></i><i></i><i></i></div><i class="sheen"></i>
        <div class="copy"><h3>${st('startTitle')}</h3><p>${st('sheetHelp')}</p></div>
        <footer><button @click=${()=>this.deck.show('model')}>${catalog?this.settings.modelLabel(this.s):nothing}</button>
          <span>${w} × ${h} · ${st('sheetSteps',{steps:d.generation.steps})}</span></footer><i class="flash"></i>
      </div><small>${ratio(w,h)}</small></div>
      <div class="ideas">${starterIdeas.map(([key,value],n)=>html`<button ?disabled=${!!d.prompt.trim()}
        @pointerenter=${()=>{this.mood=n;this.requestUpdate()}} @pointerleave=${()=>{this.mood=undefined;this.requestUpdate()}} @click=${()=>{
        if(!motionReduced())this.root.querySelector('.flash')?.animate({opacity:[0,.32,0],offset:[0,.18,1]},900);
        d.prompt=value;this.save();this.root.querySelector<HTMLTextAreaElement>('.prompt')?.focus();
      }}>${st(key)}</button>`)}
        <button @click=${()=>this.root.querySelector<HTMLInputElement>('[type=file]')?.click()}>
          <svg width="15" height="15" viewBox="0 0 16 16" stroke="currentColor" fill="none"><rect x="2" y="2" width="12" height="12" rx="1"/><circle cx="6" cy="6" r="1.4"/><path d="m3 13 6-6 5 5"/></svg>${st('startPhoto')}</button>
        <input type="file" hidden accept="image/png,image/webp,image/jpeg" @change=${(e:Event)=>{
          const input=e.target as HTMLInputElement,file=input.files?.[0];if(file)this.startPhoto(file);input.value='';
        }}>
      </div>`;
  }
  private reuse(settings:Draft,id:string){
    if(!this.usable())return;
    const work=this.s.work,run=work.materialRuns[id];
    this.context.workControls.fresh();
    work.draft=restoreImageDraft(settings);
    work.materials=run?.materials||[];
    if(run)work.draft.prompt=run.prompt;
    work.random=false;work.preserveModelSelection=true;work.remix={appliedProof:restoreProof(settings.remix)};
    this.settings.clear();this.suggestions.clear();this.save();
  }
  /** What a model with its own prompt form was really sent, and a way to go on from that text. */
  private sentText(settings:Draft,id:string){
    const sent=JSON.parse(settings.modelPrompt!.text),{background='',elements=[]}=sent.compositional_deconstruction||{};
    const text=JSON.stringify(sent,null,2).replace(/\[\s+([\d,\s]+?)\s+\]/g,(_,places:string)=>'['+places.replace(/\s+/g,' ')+']');
    return html`<details><summary>${koEn('모델에 보낸 글','Text sent to the model')}</summary>
      <button ?disabled=${!this.usable()} @click=${(e:Event)=>{(e.target as Element).closest('dialog')?.close();this.reuse(settings,id);this.s.work.materials=[];this.s.draft.prompt=text;this.fix.write(true)}}>${koEn('이 글을 고쳐 쓰기','Edit this text')}</button>
      <p>${sent.high_level_description}</p><p>${koEn('배경','Background')} · ${background}</p>
      ${elements.map((one:{text?:string;desc:string})=>html`<p>${one.text?`“${one.text}” · `:''}${one.desc}</p>`)}</details>`;
  }
  private photoView(file:File,url:string){
    const s=this.s,rx=this.remix;
    const names:Record<string,string>={subject:'주제',composition:'구도',style:'스타일',background:'배경',lighting:'조명',color:'색',mood:'분위기'};
    return html`<div class="photo-view">
      <img src=${url} alt=${file.name}>
      <section>
        <h3>${koEn('사진에서 시작','From a picture')}</h3>
        ${rx.traits?html`<p>${koEn('바꿀 요소를 선택하세요. 다른 요소는 유지해요.','Choose what to change. The rest stays.')}</p>
          ${rx.categories.map(key=>html`<button ?disabled=${rx.busy} aria-pressed=${rx.changes.has(key)}
            @click=${()=>{if(rx.changes.has(key))rx.changes.delete(key);else rx.changes.add(key);rx.invalidate();this.requestUpdate()}}>
            ${koEn(names[key],key)} · ${rx.traits?.[key]}</button>`)}
          <input aria-label=${koEn('추가 요청','Idea')} placeholder=${koEn('추가 요청','Idea')} .value=${live(rx.idea)}
            ?disabled=${rx.busy} @input=${(e:Event)=>{rx.idea=(e.target as HTMLInputElement).value;rx.invalidate();this.requestUpdate()}}>`:nothing}
        ${rx.candidates.map(row=>html`<button title=${row.positivePrompt} @click=${()=>{
          this.suggestions.clear();rx.apply(s,row);this.save();
        }}>${row.title||row.positivePrompt}</button>`)}
        ${rx.candidates.length===3?html`<p>${rx.reference?koEn('원본 참조','Reference')+' · '+rx.reference:koEn('글을 바탕으로 생성','Generate from text')}</p>
          <button class="make-three" ?disabled=${rx.busy||s.busy||s.loading||(!rx.reference&&!s.ready)} @click=${async()=>{
            try{
              if(await rx.generate(s,file,rx.parent,()=>this.validate(false))){this.releasePhoto();this.requestUpdate()}
            }catch(error){this.report(error)}
          }}>${koEn('세 장 만들기','Create three pictures')}</button>`:nothing}
        ${rx.canUndo?html`<button @click=${()=>{rx.revert(s);this.save()}}>${koEn('되돌리기','Undo')}</button>`:nothing}
        ${rx.setupMessage?html`<span role="status">${rx.setupMessage}</span>
          <button @click=${async()=>{
            const {signal}=s;
            try{await openLocalAi(signal);if(!signal.aborted&&this.photo?.file===file)await rx.prepare(s)}
            catch(error){this.report(error)}
          }}>${localAiLabel()}</button>`:nothing}
        ${rx.busy?html`<button @click=${()=>{rx.cancel();this.requestUpdate()}}>${tr('stop')}</button>`:
          html`${rx.traits?nothing:html`<button ?disabled=${s.busy||!s.work.environmentId} @click=${async()=>{try{await this.openFix(await imageInput(file))}catch(error){this.report(error)}}}>${koEn('이 사진을 말로 고치기','Change this photo by words')}</button>`}
          <button class="primary" ?disabled=${s.busy||!s.work.environmentId||!rx.changes.size}
            @click=${()=>rx.prepare(s,file).catch(this.report)}>${rx.traits?koEn('리믹스 제안','Suggest remixes'):koEn('사진 분석','Analyze photo')}</button>`}
        <button ?disabled=${s.dispatching} @click=${()=>{this.releasePhoto();this.requestUpdate()}}>${tr('close')}</button>
      </section>
    </div>`;
  }
  async openRecommendedPair(value:Recommendation){
    const {signal,work}=this.s;
    const current=()=>!value?.signal?.aborted && !signal.aborted && this.usable() && work===this.s.work &&
      (value.promptAtClick===undefined||value.promptAtClick===work.draft.prompt);
    // The automatic one-image admission lives with its owner and its in-memory consent.
    if(!current()||!value?.settings?.modelName||!value.settings.loras?.length||!value.environment?.environmentId)return false;
    const grant=value.approval?this.context.takeOnePicture?.(value):null;
    if(value.approval&&!grant)return false;
    if(!await this.suggestions.matches(value,signal)||!current())return false;
    const snapshot={...this.s.fresh(),...value.environment,draft:restoreImageDraft(value.settings),preserveModelSelection:true};
    const previous=this.session.getActiveId();
    const opened=await this.session.createWork({snapshot,title:value.title||tr('title')});
    if(!opened||!grant)return opened;
    const active=this.session.getActiveId(),s=this.s,owner=s.work;
    const match=()=>!!active && active!==previous && this.mounted && !document.hidden && !value.signal?.aborted &&
      this.session.getActiveId()===active && !s.signal.aborted && grant.current() && s.work===owner &&
      !owner.selectedId && !owner.jobIds.length && !owner.materials.length && owner.random &&
      owner.environmentId===snapshot.environmentId && JSON.stringify(owner.executionBinding)===JSON.stringify(snapshot.executionBinding) &&
      JSON.stringify(owner.draft)===JSON.stringify(snapshot.draft);
    this.automatic=true;this.requestUpdate();
    try{
      if(!await this.installing||!match()||!await this.session.flush()||!match())return true;
      const id=await s.generate(()=>match()&&this.validate(),async()=>match() &&
        await grant.recheck(this.context.fetcher,s.signal,this.context.storage) && match());
      if(id&&grant.reviewTicket)this.context.recordReview?.(this.context.storage,owner.environmentId,id,grant.reviewTicket);
    }finally{
      this.automatic=false;this.requestUpdate();
      if(this.mounted&&s.work===owner&&!owner.selectedId&&!owner.imageUncertain)this.context.toast(koEn('생성 조건을 확인할 수 없어 초안만 열었어요.','Could not verify the approved settings. Only the draft was opened.'));
    }
    return true;
  }
  private proposals(){
    const pairs=this.suggestions,{items}=pairs,confirm=this.context.chooseOnePicture;
    if(!items.length||this.s.draft.blend||this.s.selected?.settings?.blend||this.blend.open||this.deck.open||this.words.open||this.s.busy||this.photo)return nothing;
    const open=async(item?:typeof items[number])=>{
      if(this.checkingPair)return;
      this.checkingPair=true;this.requestUpdate();
      try{
        const value=item?await pairs.choose(this.s,item):confirm&&await pairs.approve(this.s,confirm);
        if(items!==pairs.items)return;
        if(!value){
          if(item)this.context.toast(koEn('추천 조합을 다시 확인해 주세요.','Check the suggested pair again.'));
        }else if(!await this.openRecommendedPair(value))this.context.toast(tr('reuseBusy'));
      }catch(error){this.report(error)}
      finally{this.checkingPair=false;this.requestUpdate()}
    };
    return keyed(items,suggestionView(items,this.s.draft.modelName,this.settings.modelLabel(this.s),this.checkingPair,
      open,confirm&&this.context.takeOnePicture?()=>open():undefined,
      ()=>{pairs.clear();this.requestUpdate();this.root.querySelector<HTMLTextAreaElement>('.prompt')?.focus()}));
  }
  private async recent(id:string){
    if(!this.usable())return;
    const owner=workForResult(this.session.list(''),id,this.s.work.environmentId);
    if(!owner){await this.s.inspect(id);return}
    if(!await this.session.openWork(owner.id)||this.session.getActiveId()!==owner.id||!this.mounted)return;
    this.s.work.selectedId=id;this.s.work.file=0;this.save();await this.s.poll();
  }
  protected willUpdate(){if(this.mounted&&!this.starting)this.blend.before()}
  protected updated(){
    if(!this.mounted||this.starting)return;
    this.words.updated(this.root);this.blend.updated();this.fix.updated();
    if(this.deck.open)this.settings.hydrate(this.s);
    const header=this.root.querySelector<HTMLElement>('.review');
    const {work,selected:job,signal}=this.s;
    if(header&&job)this.context.review?.({header,job,environmentId:composerJobEnvironment(work,job.promptId),
      file:imageOutputFiles(job)[work.file],signal,storage:this.context.storage,fetcher:this.context.fetcher,ko:koEn(true,false)});
  }
  private async transfer(target:Extract<Target,{promptId:string}>,open:(value:Target)=>void){
    const {work}=this.s;
    if(target.fileIndex<0||!this.usable())return;
    this.save();
    if(!await this.session.flush()||!this.usable()||this.s.work!==work||work.selectedId!==target.promptId)return;
    const job=this.s.selected,file=imageOutputFiles(job)[work.file];
    if(file&&imageFileTarget(composerJobEnvironment(work,target.promptId),job,file).fileIndex===target.fileIndex)open({...target,name:this.session.current()?.title});
  }
  private result(){
    const s=this.s,w=s.work,job=s.selected;
    if(this.photo)return this.photoView(this.photo.file,this.photo.url);
    if(this.blend.open)return this.blend.view(imageOutputFiles(job)[w.file]?.url,job?.settings?.blend);
    if(s.peek){
      const other=s.peek;
      return html`<img class="result" src=${imageOutputFiles(other)[0].url} alt=${tr('result')}>
        <div class="ideas"><span>${st('otherRecent')}</span>
          ${other.settings&&!other.purpose?html`<button @click=${()=>{s.peek=undefined;this.reuse(other.settings!,other.promptId)}}>${tr('reuse')}</button>`:nothing}
          <button @click=${()=>{s.peek=undefined;this.requestUpdate()}}>${tr('close')}</button></div>`;
    }
    const {making}=this.fix;
    if(making?.picture)return html`<img class="wash" src=${making.picture.url} alt=""><div class="result-frame">
      ${keyed(making.picture.url,html`<img class="result" src=${making.picture.url} alt=${tr('generationPreview')}>`)}${this.fix.over()}</div>`;
    if(!job&&!w.selectedId&&w.fix.root)return this.opened(w.fix.root);
    if(!job)return w.selectedId?html`<p>${s.loading?tr('resultLoading'):tr('noFiles')}</p>`:this.sheet();
    const env=composerJobEnvironment(w,job.promptId);
    const ahead=job.status==='queued'?s.running:undefined;
    const files=imageOutputFiles(job),file=files[w.file];
    const preview=imageJobPreview(job,env)||imageJobBasePreview(job,env);
    const target=file&&imageFileTarget(env,job,file);
    const workflow=job.graph||job.prompt,size=job.settings,before=file&&this.fix.before;
    return html`${file||preview?html`<img class="wash" src=${file?.url||preview.url} alt="">`:nothing}
      <div class="result-frame" ?data-before=${!!before} style=${styleMap({'--before':before?`url("${before}")`:null})}>
      ${file||preview?keyed(file?.url,html`<img class="result" src=${file?.url||preview.url} alt=${file?.filename||tr('generationPreview')} @error=${()=>this.report(tr('noFiles'))}>`):imageActive(job)&&size?.width&&size.height?
        html`<div class="paper" style=${styleMap({'--aspect':String(size.width/size.height)})}><div class="lights"><i></i><i></i><i></i></div></div>`:nothing}
      ${ahead?.status==='running'?imageProgress(ahead,tr):nothing}
      ${job.error||imageProgress(job,tr)}
      ${file?this.fix.over():nothing}
      ${file?html`<span class="review"></span>`:nothing}
      ${file&&job.settings?.blend?this.blend.label(job.settings.blend,()=>this.remixAgain(job)):nothing}
      <div class="result-actions">
        ${file?html`<button @click=${()=>this.transfer(target,this.context.openImage).catch(this.report)} title=${koEn('다듬기','Touch up')} aria-label=${koEn('다듬기','Touch up')}>${stageIcon('sliders-horizontal')}</button>`:nothing}
        ${files.length>1?files.map((_:unknown,n:number)=>html`<button aria-pressed=${n===w.file} @click=${()=>{w.file=n;this.save()}}>${n+1}</button>`):nothing}
        ${job.settings?html`<button @click=${()=>this.root.querySelector<HTMLDialogElement>('.run-info')?.showModal()} title=${tr('details')} aria-label=${tr('details')}>${stageIcon('circle-info')}</button>
          <dialog class="run-info" aria-label=${tr('details')}>
            <button @click=${(e:Event)=>(e.target as Element).closest('dialog')?.close()}>${tr('close')}</button>
            <h3>${job.name||job.settings.modelName||tr('result')}</h3>
            <p>${job.settings.recipeId||job.settings.engine} · ${job.settings.modelName}</p>
            <p>${job.settings.replacementPrompt||job.settings.prompt}</p>
            ${job.settings.modelPrompt?.text.startsWith('{')?this.sentText(job.settings,job.promptId):sentWords(job.settings,job.settings.replacementPrompt?'':job.settings.prompt)}
            ${job.settings.negativePrompt?html`<p>${tr('negative')} · ${job.settings.negativePrompt}</p>`:nothing}
            ${job.purpose?nothing:html`<p>${job.settings.width} × ${job.settings.height} · ${tr('usedSeed')} ${job.settings.generation?.seed} · ${job.settings.generation?.sampler} · ${job.settings.generation?.scheduler} · ${job.settings.generation?.steps} · CFG ${job.settings.generation?.cfg}</p>`}
            ${job.settings.blend?html`<p>${this.blend.text(job.settings.blend)}</p>`:nothing}
            ${job.settings.loras?.map(row=>html`<p>${row.name} · ${row.strengthModel} / ${row.strengthClip}</p>`)}
          </dialog>`:nothing}
        ${job.settings&&!job.purpose?html`<button @click=${()=>this.reuse(job.settings!,job.promptId)} title=${tr('reuse')} aria-label=${tr('reuse')}>${stageIcon('rotate-ccw')}</button>`:nothing}
        ${file?html`<a href=${file.url} download=${file.filename} title=${tr('download')} aria-label=${tr('download')}>${stageIcon('download')}</a>
          <button class="remix" @click=${()=>this.loadPhoto(s.picture(file.url,file.filename),job.promptId)} ?disabled=${!this.usable()} title=${koEn('리믹스','Remix')} aria-label=${koEn('리믹스','Remix')}>${stageIcon('shuffle')}</button>
          <button @click=${()=>this.transfer(target,this.context.openVideo).catch(this.report)} title=${tr('createVideo')} aria-label=${tr('createVideo')}>${stageIcon('video')}</button>
          ${this.large(file.url,file.filename)}`:nothing}
        ${workflow&&this.context.workflow?html`<button @click=${()=>this.context.workflow?.({name:job.name||'Image',environmentId:env,workflow,format:job.graph?'comfy-ui':'comfy-api'})} title=${tr('workspace')} aria-label=${tr('workspace')}>${stageIcon('workflow')}</button>`:nothing}
        ${this.context.gallery?html`<button @click=${this.context.gallery} title=${tr('gallery')} aria-label=${tr('gallery')}>${stageIcon('grid-2x2')}</button>`:nothing}
      </div></div>`;
  }
  private large(url:string,name:string){
    return html`<button @click=${()=>this.root.querySelector<HTMLDialogElement>('.large')?.showModal()} title=${tr('enlarge')} aria-label=${tr('enlarge')}>${stageIcon('scan')}</button>
      <dialog class="large" @click=${(event:Event)=>(event.currentTarget as HTMLDialogElement).close()}><img src=${url} alt=${name}></dialog>`;
  }
  /** A picture brought here to be changed, before any change. */
  private opened(root:NonNullable<Snapshot['fix']['root']>){
    const {url,name='',id:sourceId,environmentId,assetId}=root,polish=koEn('다듬기','Touch up');
    return html`<img class="wash" src=${url} alt=""><div class="result-frame">${keyed(url,html`<img class="result" src=${url} alt=${name} @error=${()=>this.report(tr('noFiles'))}>`)}${this.fix.over()}
      <div class="result-actions">
        <button @click=${()=>this.context.openImage(assetId?{assetId,name}:{sourceId,environmentId,name})} title=${polish} aria-label=${polish}>${stageIcon('sliders-horizontal')}</button>
        ${assetId?html`<button @click=${()=>this.context.openVideo({assetId,name})} title=${tr('createVideo')} aria-label=${tr('createVideo')}>${stageIcon('video')}</button>`:nothing}
        ${this.large(url,name)}
      </div></div>`;
  }
  /** From the blend under a result back to its cells, with what it was made with when the draft has moved on to another way. */
  private remixAgain(job:NonNullable<ImageSession['selected']>){
    if(!this.usable()||this.s.submissionBlocked)return;
    const made=job.settings!;
    if(made.recipeId!==this.s.draft.recipeId)this.reuse(made,job.promptId);
    this.blend.again(made.blend!);
  }
  private get resting(){const {s}=this;return !this.blend.open&&!this.fix.on&&!this.fix.waiting&&this.rest.resting(!!(s.work.selectedId||s.peek||s.busy))}
  private make(){
    const {s}=this;
    if(!this.blend.run())void s.generate(()=>{const ok=this.validate();if(ok){this.words.close();this.deck.open=false;this.rest.settle(this.root)}return ok},undefined,undefined,this.blend.drawn).then(id=>{if(id){this.blend.shut();this.releasePhoto();this.requestUpdate()}});
  }
  private runControls(){
    const s=this.s;
    return html`${s.stoppable?html`<button class="stop" ?disabled=${s.canceling||s.dispatching} @click=${()=>s.stop().catch(this.report)}>${tr('stop')}</button>`:nothing}
    <button class="run" ?disabled=${!s.ready||s.loading||s.submissionBlocked||!!s.peek||this.remix.busy||this.automatic||!this.session.hasCurrent()||!this.blend.runnable} @click=${()=>this.make()}>
        ${s.layingOut?preparingWords():s.dispatching?tr('submitting'):this.blend.runLabel||(this.resting&&imageOutputFiles(s.selected).length?st('oneMore'):tr('generate'))}</button>`;
  }
  render(){
    if(!this.mounted||this.starting)return nothing;
    const s=this.s,w=s.work;
    const fixing=this.fix.on,keep=html`<button type="button" class="keep" @click=${()=>this.session.save().catch(this.report)}>${workText('save')}</button>`;
    const hint=!fixing&&s.asked&&!s.catalog&&!engineDown(w.environmentId)?this.context.preparation(s.builtin):null;
    return html`<main style=${styleMap({'--stage-height':this.stageHeight+'px'})}>
      ${this.menu.view(this.session)}
      <section class="stage" ?data-blend=${this.blend.open} @pointermove=${tiltStage} @pointerleave=${tiltStage} @click=${(e:Event)=>{if((e.target as Element).closest("button,a"))return;if(this.blend.open){this.blend.release();return}this.rest.settle(this.root);if(this.deck.open)this.deck.close();if(this.words.open){this.words.close();this.requestUpdate()}}}>
        <aside class="history" ?hidden=${this.blend.open}>${s.jobs.map(job=>{const file=imageOutputFiles(job)[0];return railResult({id:job.promptId,title:tr('result'),pressed:!s.peek&&job===s.selected,open:()=>{
          if(s.dispatching||this.remix.busy)return;
          s.peek=undefined;this.releasePhoto();w.selectedId=job.promptId;w.file=0;this.save();void s.poll();
        },...file?{art:html`<img src=${file.url} loading="lazy" alt="">`}:{name:jobLabel(job.status,tr)}})})}
          ${this.recentRail.view(s.others.map(job=>({id:job.promptId,title:job.settings?.prompt||st('otherRecent'),pressed:s.peek?.promptId===job.promptId,
            disabled:!this.usable(),open:()=>this.recent(job.promptId).catch(this.report),art:html`<img src=${imageOutputFiles(job)[0].url} loading="lazy" alt="">`})))}
        </aside>
        ${this.result()}
      </section>
      <canvas class="blend-cells"></canvas>
      <section class="dock" data-sf-composer style=${styleMap({'--box-light':this.words.light||null})} @pointermove=${followLight} ?data-resting=${this.resting} ?data-fix=${fixing}>
        ${fixing?this.fix.trail():nothing}
        ${fixing?this.fix.box():html`${this.deck.fold(keyed(w,this.settings.view(s,this.save,this.suggestions,this.context.chooseFolder&&s.catalog?.options?.output?.browseable?()=>this.folder().catch(this.report):undefined)))}
        ${this.words.pane(s.submissionBlocked)}${this.proposals()}
        <div class="ask"><textarea data-work-writing class="prompt" required aria-label=${tr('positive')} data-ci-field="prompt" maxlength="262144" rows="1" @focus=${this.rest.wake} placeholder=${tr('positivePlaceholder')}
          .value=${live(s.draft.prompt)} ?readonly=${s.dispatching||this.automatic||this.session.waiting} @input=${(e:Event)=>{s.draft.prompt=(e.target as HTMLTextAreaElement).value;this.suggestions.schedule(s,e as InputEvent);this.save()}}></textarea>
        ${hint?html`<button class="launcher" @click=${this.context.launcher}>${hint.actionLabel}</button>`:nothing}${this.runControls()}</div>
        ${this.blend.open?this.blend.sentence(s.submissionBlocked):this.words.sentence(s.submissionBlocked)}`}
        ${w.imageUncertain&&!s.dispatching?html`<div class="notice" role="alert">${tr('networkHelp')} <button ?disabled=${s.loading} @click=${()=>s.recover()}>${tr('checkJob')}</button></div>`:
          s.error?html`<div class="notice" role="alert">${s.error} <button @click=${()=>s.refresh()}>${tr('retry')}</button></div>`:
          hint?html`<div class="notice">${hint.detail}</div>`:nothing}
        ${fixing?this.fix.line(keep):this.deck.line(this.blend.chips(this.settings.chips(s,this.save)),html`${this.fix.waiting?html`<button type="button" class="to-fix" @click=${()=>{this.deck.open=false;this.words.close();this.fix.write(false)}}>${koEn('이 그림을 말로 고치기','Change this picture by words')}</button>`:nothing}${keep}`)}
      </section>
      <awiw-comfy-off .engine=${w.environmentId} .launcher=${this.context.launcher}></awiw-comfy-off>
    </main>`;
  }
}
customElements.define('awiw-create-image',CreateImage);

export function mount(host:HTMLElement,context:Context,options:{restoreCurrent?:boolean}={}){
  const screen=new CreateImage();
  host.replaceChildren(screen);
  const ready=screen.start(context,options.restoreCurrent);
  return {
    ready,unmount:()=>screen.remove(),
    openPrompt:async (value:Parameters<CreateImage['openPrompt']>[0])=>{await ready;return screen.openPrompt(value)},
    openSettings:async (value:Parameters<CreateImage['openSettings']>[0])=>{await ready;return screen.openSettings(value)},
    openRecommendedPair:async (value:Recommendation)=>{await ready;return screen.openRecommendedPair(value)},
    openFix:async (value:Parameters<CreateImage['openFix']>[0])=>{await ready;return screen.openFix(value)},
    openPhoto:async (value:Parameters<CreateImage['openPhoto']>[0])=>{await ready;return screen.openPhoto(value)}
  };
}
