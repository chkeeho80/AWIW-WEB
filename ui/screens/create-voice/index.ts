import {chooseAudio} from '../../data/audio-assets.ts';
import {workGestures} from '../../data/creation-context.ts';
import {html,nothing} from 'lit';
import {AudioCreationScreen} from '../../parts/create/audio-screen.ts';
import {live} from 'lit/directives/live.js';
import {keyed} from 'lit/directives/keyed.js';
import {base,motionReduced} from '../../parts/base.ts';
import {controls} from '../../parts/controls.ts';
import {createStyles} from '../../parts/create/stage.ts';
import {deckStyles} from '../../parts/create/settings-deck.ts';
import {railResult,railStyles} from '../../parts/create/recent.ts';
import {wordDialStyles} from '../../parts/create/word-dial.ts';
import {ComposerRest,restStyles} from '../../parts/create/composer-rest.ts';
import {WorkMenu,workStyles} from '../../parts/create/work-menu.ts';
import {audioWaveform,waveStyles} from '../../parts/create/waveform.ts';
import {createCreationSession,mountCreationScreen} from '../../../shared/creation-session.js';
import {describeSavedWork} from '../../../shared/composer-work-summary.js';
import {mountVoiceLightLine} from '../../../shared/voice-light-line.js';
import {voiceMeter} from '../../../shared/voice-wave.js';
import {koEn as k} from '../../../shared/i18n.js';
import {tr,vs,voiceAsset,phase,STORAGE,WRITING_LIMIT,freshVoice,textSourceKey,exampleLine,voiceDirection,active,
  whenLabel,clock} from '../../../shared/voice-authoring.js';
import {VOICE_STARTS} from '../../../shared/voice-direction.js';
import {VoiceSession,type VoiceRun,type VoiceContext,type VoiceWork,type Purpose} from '../../data/create-voice.ts';
import {chooseAudio as takeFile,voiceSettings} from './settings.ts';
import {casting,listen,transcriptTools} from './pages.ts';
import {VoiceStage,voiceName} from './stage.ts';
import {voiceStyles} from './styles.ts';

// The side an empty work was left on. Nothing is saved for a work with nothing in it, so this lasts as long as the page.
let left:VoiceWork['mode']|undefined;

class CreateVoice extends AudioCreationScreen<VoiceSession> {
  protected readonly storageKey=STORAGE;
  static styles=[base,controls,createStyles,deckStyles,workStyles,waveStyles,railStyles,wordDialStyles,voiceStyles,restStyles];
  private rest=new ComposerRest(()=>this.requestUpdate());
  private menu=new WorkMenu(()=>this.requestUpdate(),row=>describeSavedWork('voice',row));
  private opening=false;
  private line?:ReturnType<typeof mountVoiceLightLine>;
  private meter=voiceMeter();
  private waveform?:ReturnType<typeof audioWaveform>;
  private currentAudio?:HTMLAudioElement;
  private stageView=new VoiceStage(()=>this.root,()=>this.requestUpdate(),()=>this.write());
  /** What stands in the direction box while the person is in it; the turned words are never put back under their hands. */
  private typed?:string;
  private waiting?:number;
  private get field(){return this.root.querySelector<HTMLTextAreaElement>('.prompt')}
  async start(ctx:VoiceContext,restoreCurrent=false){
    const initial:Partial<VoiceWork>=this.startAudio(ctx.storage);
    if(restoreCurrent&&left)initial.mode=left;
    const paint=()=>this.requestUpdate(),signal=this.lifetime.signal;
    this.s=new VoiceSession(ctx,initial,paint,this.save);
    const opts={kind:'voice',storage:ctx.storage,store:ctx.workStore,controls:ctx.workControls,toast:ctx.toast,paint,
      ...workGestures(ctx,()=>this.s.work,{show:this.menu.showOffer,prepare:(field,value)=>this.s.prepareSetting(field,value)}),
      hasLegacyWork:!!initial.draft,
      deferEmptyWork:true,saveSettingsOnlyDraft:false,
      hasAuthoredContent:(v:VoiceWork)=>!!(v.draft?.text?.trim()&&!exampleLine(v.draft)||v.draft?.direction?.trim()||v.source||v.reference||
        v.transcript?.trim()||v.jobIds?.length||v.draft?.character?.auditionId),
      getSnapshot:()=>this.s.work,createSnapshot:()=>freshVoice(this.s.work,this.s.work.mode),
      duplicateSnapshot:(v:VoiceWork)=>({...v,referenceAsr:null,jobIds:[],selectedJobId:'',transcripts:{},transcriptEdited:!!v.transcript}),
      applySnapshot:(v:VoiceWork)=>{
        this.clear();this.s.dispose();this.recentRail.fold();this.rest.settle(this.root);this.deck.open=false;
        this.s=new VoiceSession(ctx,v,paint,this.save);this.s.importing=this.opening;
        if(this.started)return this.s.start();
      },
      isBusy:()=>this.started&&this.session.hasCurrent()&&(this.s.busy||this.s.loading&&this.s.work.jobIds.length>0),
      onLastClose:()=>this.session.createWork({snapshot:freshVoice(this.s.work,'tts'),transient:true})};
    this.session=createCreationSession(opts);
    this.root.addEventListener('play',event=>{
      this.pause(event.target as HTMLMediaElement);this.line?.set({level:.85});this.requestUpdate();
    },{capture:true,signal});
    this.root.addEventListener('volumechange',()=>this.requestUpdate(),{capture:true,signal});
    this.root.addEventListener('pause',()=>this.requestUpdate(),{capture:true,signal});
    this.root.addEventListener('keydown',event=>{
      const e=event as KeyboardEvent;
      if(e.isComposing||this.root.querySelector('dialog[open],:popover-open'))return;
      if(e.key==='Escape'){
        if(this.deck.open)this.deck.close();
        else if(this.s.peek){this.s.peek=undefined;paint()}
      }else if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&(e.target as Element).matches('.prompt,.how')){
        e.preventDefault();void this.submit();
      }else if(this.speaking&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!(e.target as Element).matches('input,textarea,select')&&this.stageView.key(this.s,e.key))e.preventDefault();
    },{signal});
    window.addEventListener('resize',paint,{signal}); // The turned words are measured, so they are measured again.
    await mountCreationScreen(this.session,this.root,restoreCurrent,this.lifetime.signal);
    if(!this.isConnected)return;
    this.started=true;ctx.watch?.(()=>{if(!this.s.busy)void this.s.refresh()},signal);
    await this.s.start();await this.updateComplete;
  }
  /** The page where a line is written and said (not the character's audition, not transcribing). */
  private get speaking(){return this.s.tts&&!this.s.character}
  private write(over=exampleLine(this.s.draft)){
    const field=this.field;this.rest.wake();field?.focus();
    if(over)field?.select();
  }
  private pause(except?:HTMLMediaElement){
    for(const el of this.root.querySelectorAll<HTMLMediaElement>('audio,video'))if(el!==except)el.pause();
    if(!except?.matches('[data-take]'))this.stageView.stop();
  }
  disconnectedCallback(){
    if(this.started)left=this.session.isTransient()?this.s.work.mode:undefined;
    super.disconnectedCallback();
  }
  protected clear(){
    clearTimeout(this.waiting);this.typed=undefined;
    this.pause();this.stageView.clear();this.meter.quiet();this.line?.dispose();this.line=undefined;
    this.waveform?.dispose();this.waveform=undefined;this.currentAudio=undefined;
  }
  protected updated(){
    const s=this.s;if(!this.started||s.signal.aborted)return;
    const main=this.root.querySelector<HTMLElement>('main');
    if(this.speaking)this.stageView.updated(s,main);else main?.style.removeProperty('--voice-tint');
    const canvas=this.root.querySelector<HTMLCanvasElement>('canvas[data-voice-line]');
    if(!canvas||this.deck.open){this.line?.dispose();this.line=undefined}
    else{
      this.line??=mountVoiceLightLine(canvas,{isMotionReduced:motionReduced});
      const playing=Array.from(this.root.querySelectorAll<HTMLMediaElement>('audio,video')).some(x=>!x.paused);
      this.line.set({level:playing ? .85 : s.busy ? .45 : .1,color:getComputedStyle(canvas).getPropertyValue('--voice-tint').trim()});
    }
    this.meter.follow(s.mic.getStream(),window,(level:number)=>this.line?.set({level}));
    const audio=this.root.querySelector<HTMLAudioElement>('[data-source]')||undefined,src=s.work.source;
    if(this.currentAudio!==audio){this.currentAudio?.pause();this.currentAudio=audio;this.waveform?.dispose();this.waveform=undefined}
    if(!audio||!src)return;
    this.waveform??=audioWaveform(this.root,'source',async url=>{
      const shape=await s.peaks(url);return {peaks:shape?.values,duration:shape?.duration};
    },tr,undefined,()=>src.url);
    this.waveform.update({assetId:src.id,revision:src.revision||src.url,audio});
  }
  async openAsset(value:Record<string,unknown>){
    if(!this.started||!this.isConnected||this.opening||!value||typeof value!=='object')return false;
    if(this.session.blocked()){this.s.ctx.toast(k('진행 중인 작업이 끝난 뒤 다시 열어 주세요.','Wait for the current task to finish.'));return false}
    const incoming=voiceAsset(value,this.s.work),key=textSourceKey(incoming.snapshot.textSource);
    const matches=key?this.session.list('').filter((item:{snapshot:VoiceWork})=>textSourceKey(item.snapshot.textSource)===key):[];
    const existing=matches.find((x:{id:string})=>x.id===this.session.getActiveId())||matches.at(-1);
    this.opening=true;
    try{
      const {snapshot,sourceAssetId,referenceAssetId}=incoming;
      const owner=this.s,assetId=sourceAssetId||referenceAssetId;
      const source=!existing&&assetId?await owner.importSource(assetId):null;
      if(owner.signal.aborted||this.s!==owner||!this.isConnected)return false;
      const prepared=!source?snapshot:sourceAssetId?{...snapshot,source}:
        {...snapshot,reference:source};
      const ok=existing?await this.session.openWork(existing.id):
        await this.session.createWork({snapshot:prepared,...(incoming.title?{title:incoming.title}:{})});
      if(!ok||this.s.signal.aborted)return false;
      if(!existing&&referenceAssetId&&!this.s.draft.referenceText.trim())void this.s.refs.startReferenceAsr();
      return true;
    }catch(e){this.s.fail(e);return false}
    finally{this.opening=false;this.s.importing=false;if(this.isConnected){this.s.refs.resume();this.requestUpdate()}}
  }
  private read=()=>{
    const w=this.s.work,title=w.source?.name||tr('transcript');
    return this.openAsset({kind:'tts',text:w.transcript,title,textSource:{type:'transcript',
      id:this.s.playingJob?.id||this.session.getActiveId(),view:'transcript',title}});
  };
  private copy=async()=>{
    const s=this.s;
    try{await navigator.clipboard.writeText(s.work.transcript);if(!s.signal.aborted)s.ctx.toast(tr('copied'))}
    catch{if(!s.signal.aborted){this.root.querySelector<HTMLTextAreaElement>('[data-voice-transcript]')?.select();s.ctx.toast(tr('copyFailed'))}}
  };
  private async show(job:VoiceRun){
    const s=this.s,r=job.saved;
    if(r?.assetId){
      if(job.kind==='stt')return s.ctx.toast(tr('legacyTranscript'));
      const route=r.route?.replace(/^#assets\//,'').replace(/^assets\//,'');
      s.ctx.navigate?.('assets',route?.startsWith('music?asset=')?route:'music?asset='+encodeURIComponent(r.assetId));
    }
    if(r?.workId){
      this.save();await this.session.recover();
      if(!s.signal.aborted&&!await this.session.openWork(r.workId))s.ctx.toast(tr('error'));
    }
  }
  private pick=async(purpose:Purpose)=>{
    const s=this.s;
    try{
      const sound=await chooseAudio(s,{assetsTitle:tr('pickerTitle'),search:tr('pickerSearch'),choose:tr(purpose==='reference'?'useReference':'useAudio'),empty:tr('pickerEmpty'),loading:tr('pickerLoading')});
      if(sound&&s===this.s)await s.upload({assetId:sound.id},purpose);
    }catch(e){s.fail(e)}
  };
  // Speech stands in the rail as it was made: the takes of one press are one entry.
  private history(){
    const s=this.s;
    const entry=(set:VoiceRun[],open:()=>void)=>{
      const row=set[0],text=row.kind==='stt'?row.source?.name||tr('stt'):row.settings?.text?.trim()||row.id,done=set.filter(one=>one.status==='complete').length;
      const detail=set.some(active)?phase(set.find(active)!):!done?phase(row):
        [set.length>1?k(`${done}개`,`${done} takes`):row.result?.duration?clock(row.result.duration):'',whenLabel(Date.parse(row.createdAt||''))].filter(Boolean).join(' · ');
      return {id:row.id,title:text,name:text,detail,pressed:set.some(one=>one.id===s.playingJob?.id),disabled:s.busy,open:()=>{this.pause();open()}};
    };
    const own=s.tts?s.batches:s.jobs.filter(job=>job.kind==='stt').map(job=>[job]),others=s.tts?s.otherBatches:[];
    if(s.character||!own.length&&!others.length)return nothing;
    return html`<aside class="history">${own.length?html`<p class="rail-title">${tr(s.tts?'takes':'history')}</p>${own.map(set=>railResult(entry(set,()=>s.select(set[0]))))}`:nothing}
      ${this.recentRail.view(others.map(set=>entry(set,()=>{s.peek=set[0];s.paint()})))}</aside>`;
  }
  private submit=async()=>{
    if(this.session.transitioning()||this.opening||this.s.busy||this.s.reason||this.s.peek)return;
    this.pause();this.settleDirection();this.rest.settle(this.root);await this.s.generate();
  };
  // ---- the direction, in the person's own words or the turned ones
  private directing=(e:Event)=>{
    const s=this.s;this.typed=(e.currentTarget as HTMLTextAreaElement).value;s.direct(this.typed,e.isTrusted);s.ctx.workControls.invalidate();
    clearTimeout(this.waiting);this.waiting=window.setTimeout(()=>void s.translate(),1400);
  };
  private settleDirection=()=>{
    clearTimeout(this.waiting);if(this.typed===undefined)return;
    this.typed=undefined;this.requestUpdate();
    if(this.s.draft.direction.trim())void this.s.translate();
  };
  private boxes(){
    const s=this.s,d=s.draft,own=d.direction,{words}=voiceDirection(s.work),person=s.character&&s.cast.who();
    const hint=s.character?vs(person?'castLinePlaceholder':'castLinePlaceholderNone',{name:person?.name}):k('무슨 말을 할까요?','What shall they say?');
    return html`<label class="write"><span>${k('대사','Line')}</span><textarea data-work-writing data-voice-field="text" class="prompt" rows="1" @focus=${this.rest.wake} aria-label=${tr('writing')}
        .value=${live(d.text)} maxlength=${WRITING_LIMIT} placeholder=${hint} ?disabled=${s.casting}
        @input=${(e:Event)=>{d.voiceOffer='';d.text=(e.currentTarget as HTMLTextAreaElement).value;this.stageView.stop();s.change();this.line?.pulse(.13)}}></textarea></label>
      ${s.character?nothing:html`<label class="write directing"><span>${k('디렉션','Direction')}</span><textarea class="how" data-voice-field="direction" rows="1" maxlength="1000"
        ?data-own=${!!own.trim()} aria-label=${k('누가 어떻게 말하는지','Who speaks and how')} ?disabled=${s.submitting}
        placeholder=${s.work.reference?k('비워 두면 처음 말투 그대로예요','Left empty, it speaks just as recorded'):k('어떤 사람이 어떤 마음으로 말하나요?','Who is speaking, and in what mood?')}
        .value=${live(this.typed??(own.trim()?own:words))} @focus=${(e:Event)=>{this.rest.wake();this.typed=(e.currentTarget as HTMLTextAreaElement).value}}
        @input=${this.directing} @blur=${this.settleDirection}></textarea></label>`}`;
  }
  /** What goes to the model besides the line, word for word. */
  private sent(){
    const s=this.s,{english}=voiceDirection(s.work);
    const text=english===null?s.asking?k('영어로 바꾸는 중','Putting it into English'):k('적은 디렉션을 영어로 바꿔서 보내요','Your direction is put into English first'):
      english||k('없음. 고른 목소리의 녹음을 그대로 따라 해요','None. The recording is followed just as it is');
    return html`<div class="sent" title=${english||''}><b>${k('보내는 디렉션','Direction sent')}</b> ${text}</div>`;
  }
  private dock(){
    const s=this.s,source=s.work.textSource;
    const error=s.error||s.historyError||(s.character&&s.cast.state.error)||(s.storageError&&tr('storageError'));
    const status=error||(s.installing&&s.setupState?.message)||(s.tts&&(s.asked||!this.speaking)?s.reason:'')||(source&&s.tts?tr(source.type==='prompt'?'fromPrompt':'fromTranscript',{name:source.title}):'');
    const example=!this.speaking||s.work.reference?nothing:html`<button type="button" ?disabled=${s.submitting} @click=${()=>{
      const v=this.stageView;v.examples=v.examples==='ko'?'en':'ko';this.pause();
      s.begin(s.draft.start>=0&&(v.examples==='ko'||VOICE_STARTS[s.draft.start].textEn)?s.draft.start:10,v.examples);this.requestUpdate();
    }}>${this.stageView.examples==='ko'?k('영어 예시','English examples'):k('한국어 예시','Korean examples')}</button>`;
    return html`<div class="dock" ?data-expanded=${this.deck.open} ?data-resting=${this.rest.resting(s.tts&&!!(s.playingJob||s.running||s.work.jobIds?.length))}>
      ${s.tts?this.boxes():html`<div class="hint"><span role="status">${s.work.source||s.busy?s.reason||vs('listenReadyHint'):vs('listenLineHint')}</span>
          <button ?disabled=${s.busy||!s.micState.supported||!s.model?.ready} @click=${()=>s.record()}>${vs('listenLineRecord')}</button>
          <button ?disabled=${s.busy} @click=${()=>this.root.querySelector<HTMLInputElement>('[data-voice-file]')?.click()}>${vs('listenLineFile')}</button>
          <button ?disabled=${s.busy} @click=${()=>this.pick('source')}>${vs('listenLineAsset')}</button></div>`}
      <input type="file" accept="audio/*" hidden data-voice-reference-file @change=${(e:Event)=>takeFile(s,e,'reference')}>
      <footer>${voiceSettings(s,this.deck,()=>this.root.querySelector<HTMLInputElement>('[data-voice-reference-file]')?.click(),this.pick,example)}
        ${s.installing&&typeof s.setupState?.progress==='number'?html`<progress max="1" value=${s.setupState.progress} aria-label=${tr('installing')}></progress>`:nothing}
        ${status||!this.speaking?html`<span role="status" class="status" title=${status} ?data-error=${!!error}>${status}</span>`:this.sent()}
        ${s.asked&&this.speaking&&!s.model?.ready&&!s.busy?html`<button type="button" class="prepare" @click=${(e:Event)=>this.deck.show('',e.currentTarget as HTMLElement)}>${k('준비하기','Set up')}</button>`:nothing}
        <button class="save" data-save-work title=${k('작업 저장','Save work')} aria-label=${k('작업 저장','Save work')}
          ?disabled=${this.session.blocked()} @click=${()=>this.session.action('save','')}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linejoin="round"><path d="M4 3h12l5 5v13H4zM8 3v6h8V3M8 21v-8h9v8"/></svg>
        </button>
        ${s.running||s.cast.auditioning()?html`<button class="run" data-voice-action="cancel" ?disabled=${s.cancelling||s.cast.state.cancelling}
            @click=${()=>s.cancel()}>${tr('cancel')}</button>`:
          html`<button class="run" data-voice-action="generate" title=${s.reason}
            ?disabled=${!!s.peek||!!s.reason||s.busy||this.opening||this.session.transitioning()}
            @click=${this.submit}>${s.character?s.cast.buttonLabel():s.tts?s.lanes.length?k('다시 만들기','Make again'):k('만들기','Make'):tr('transcribe')}</button>`}
      </footer>
    </div>`;
  }
  private stage(){
    const s=this.s,job=s.playingJob;
    const file=()=>this.root.querySelector<HTMLInputElement>('[data-voice-file]')?.click();
    return html`<section class="studio" @click=${(e:Event)=>{if(!(e.target as Element).closest('button,.line,.own,a,input,textarea'))this.rest.settle(this.root)}}
      @dragover=${(e:DragEvent)=>{if(!s.character)e.preventDefault()}}
      @drop=${(e:DragEvent)=>{
        e.preventDefault();const item=e.dataTransfer?.files[0];
        if(!s.character&&item&&!s.busy&&!this.deck.open)void s.upload(item,s.tts?'reference':'source');
      }}>
      <nav class="modes" aria-label=${tr('title')}>${(['tts','stt'] as const).map(id=>html`<button data-voice-action="mode"
        data-value=${id} aria-pressed=${s.work.mode===id} ?disabled=${s.busy}
        @click=${()=>{this.pause();this.deck.open=false;s.mode(id)}}>${tr(id)}</button>`)}</nav>
      <div class="scroll" ?inert=${this.deck.open}>${this.speaking?this.stageView.view(s,one=>{this.pause();void s.goOn(one,voiceName(s,one)).then(()=>this.write(true))},one=>void this.show(one)):html`<div class="scene">
        ${(s.character?s.cast.who():job||s.work.source)?nothing:html`<canvas data-voice-line aria-hidden="true"></canvas>`}
        ${s.character?casting(s):keyed(s.work.source?.id,listen(s,file,()=>this.pick('source'),this.read,this.copy))}
        ${!s.tts&&job?transcriptTools(s,job,()=>this.show(job)):nothing}
      </div>`}</div>
      ${this.history()}
    </section>`;
  }
  protected render(){
    const s=this.s;
    if(!s||!this.session)return nothing;
    if(!this.started)return html`<p role="status">${k('음성 작업을 불러오는 중…','Loading voice work…')}</p>`;
    return html`<main data-color=${s.character?'character':s.tts?'':'listen'}>
      ${this.menu.view(this.session,true,false,'voice')}
      ${keyed(s,this.stage())}${this.dock()}
    </main>`;
  }
}
customElements.define('awiw-create-voice',CreateVoice);
export function mount(host:HTMLElement,context:VoiceContext,options:{restoreCurrent?:boolean}={}){
  const screen=new CreateVoice();host.replaceChildren(screen);
  const ready=screen.start(context,options.restoreCurrent);
  return {ready,unmount:()=>screen.remove(),openAsset:async(value:Record<string,unknown>)=>{await ready;return screen.openAsset(value)}};
}
