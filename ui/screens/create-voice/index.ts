import {chooseAudio} from '../../data/audio-assets.ts';
import {workGestures} from '../../data/creation-context.ts';
import {html,nothing} from 'lit';
import {AudioCreationScreen} from '../../parts/create/audio-screen.ts';
import {live} from 'lit/directives/live.js';
import {keyed} from 'lit/directives/keyed.js';
import {base} from '../../parts/base.ts';
import {controls} from '../../parts/controls.ts';
import {createStyles} from '../../parts/create/stage.ts';
import {boxStyles,followLight} from '../../parts/create/composer-box.ts';
import {sentenceStyles} from '../../parts/create/sentence.ts';
import {trayStyles} from '../../parts/create/tray.ts';
import {settingsRowStyles} from '../../parts/create/settings-rows.ts';
import {railResult,railStyles} from '../../parts/create/recent.ts';
import {fitDials,wordDialStyles} from '../../parts/create/word-dial.ts';
import {ComposerRest,restStyles} from '../../parts/create/composer-rest.ts';
import {WorkMenu,workStyles} from '../../parts/create/work-menu.ts';
import {createCreationSession,mountCreationScreen} from '../../../shared/creation-session.js';
import {describeSavedWork} from '../../../shared/composer-work-summary.js';
import {workText} from '../../../shared/creation-text.js';
import {voiceMeter} from '../../../shared/voice-wave.js';
import {koEn as k} from '../../../shared/i18n.js';
import {tr,vs,voiceAsset,phase,STORAGE,WRITING_LIMIT,freshVoice,textSourceKey,exampleLine,active,
  whenLabel,clock} from '../../../shared/voice-authoring.js';
import {VOICE_STARTS} from '../../../shared/voice-direction.js';
import {VoiceSession,type VoiceRun,type VoiceContext,type VoiceWork,type Purpose} from '../../data/create-voice.ts';
import {chips,chooseAudio as takeFile,voiceSettings} from './settings.ts';
import {casting} from './casting.ts';
import {Hearing} from './hearing.ts';
import {ListenStage} from './listening.ts';
import {VoiceStage,voiceName} from './stage.ts';
import {Sounds} from './strand.ts';
import {VoiceWords} from './words.ts';
import {voiceStyles} from './styles.ts';

// The side an empty work was left on. Nothing is saved for a work with nothing in it, so this lasts as long as the page.
let left:VoiceWork['mode']|undefined;

class CreateVoice extends AudioCreationScreen<VoiceSession> {
  protected readonly storageKey=STORAGE;
  static styles=[base,controls,createStyles,settingsRowStyles,workStyles,railStyles,restStyles,boxStyles,wordDialStyles,sentenceStyles,trayStyles,voiceStyles];
  private rest=new ComposerRest(()=>this.requestUpdate());
  private menu=new WorkMenu(()=>this.requestUpdate(),row=>describeSavedWork('voice',row));
  private opening=false;
  private meter=voiceMeter();
  private repaint=()=>this.requestUpdate();
  private find=()=>this.root;
  private hearing=new Hearing(this.find,this.repaint,()=>this.s.fail(Error(this.s.tts?tr('playbackError'):vs('listenMissing'))));
  private sounds=new Sounds(this.repaint);
  private speech=new VoiceStage({find:this.find,repaint:this.repaint,write:over=>this.write(over),sounds:this.sounds,hearing:this.hearing});
  private ear=new ListenStage({find:this.find,repaint:this.repaint,sounds:this.sounds,hearing:this.hearing,files:()=>this.files('source'),assets:()=>void this.pick('source'),
    read:()=>void this.read(),copy:()=>void this.copy(),show:job=>void this.show(job)});
  private words=new VoiceWords({find:this.find,repaint:this.repaint,opened:()=>{this.deck.open=false;this.rest.wake()},wake:this.rest.wake,sounds:this.sounds,hearing:this.hearing,ear:this.ear,
    files:purpose=>this.files(purpose),assets:purpose=>void this.pick(purpose)});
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
      this.pause(event.target as HTMLMediaElement);
    },{capture:true,signal});
    this.root.addEventListener('keydown',event=>{
      const e=event as KeyboardEvent;
      if(e.isComposing||this.root.querySelector('dialog[open],:popover-open'))return;
      if(e.key==='Escape'){
        if(this.words.close())return;
        if(this.deck.open)this.deck.close();
        else if(this.s.peek){this.hearing.stop();this.s.toPlan()}
      }else if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&(e.target as Element).matches('.prompt,.own')){
        e.preventDefault();void this.submit();
      }else if(this.speaking&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!(e.target as Element).matches('input,textarea,select')&&this.speech.key(e.key))e.preventDefault();
    },{signal});
    window.addEventListener('resize',paint,{signal}); // The turned words are measured, so they are measured again.
    await mountCreationScreen(this.session,this.root,restoreCurrent,this.lifetime.signal);
    if(!this.isConnected)return;
    this.started=true;ctx.watch?.(()=>{if(!this.s.busy)void this.s.refresh()},signal);
    await this.s.start();await this.updateComplete;
  }
  /** The page where a line is written and said (not the character's audition, not transcribing). */
  private get speaking(){return this.s.tts&&!this.s.character}
  private files(purpose:Purpose){this.root.querySelector<HTMLInputElement>(purpose==='source'?'[data-voice-file]':'[data-voice-reference-file]')?.click()}
  private write(over=exampleLine(this.s.draft)){
    const field=this.field;this.rest.wake();field?.focus();
    if(over)field?.select();
  }
  private pause(except?:HTMLMediaElement){
    for(const el of this.root.querySelectorAll<HTMLMediaElement>('audio,video'))if(el!==except)el.pause();
    if(!except?.matches('[data-voice-audio]'))this.hearing.stop();
  }
  disconnectedCallback(){
    if(this.started)left=this.session.isTransient()?this.s.work.mode:undefined;
    super.disconnectedCallback();
  }
  protected clear(){
    this.pause();this.words.clear();this.speech.clear();this.ear.clear();this.meter.quiet();
  }
  protected willUpdate(){
    // The settings and the lists unfold in the same place: what was opened last stays.
    if(this.deck?.open&&this.words.open)this.words.close();
  }
  protected updated(){
    const s=this.s;if(!this.started||s.signal.aborted)return;
    fitDials(this.root);
    const main=this.root.querySelector<HTMLElement>('main');
    if(this.speaking)this.speech.updated(s,main);
    else{main?.style.removeProperty('--voice-tint');main?.style.removeProperty('--voice-glow');if(!s.tts)this.ear.updated(s)}
    this.meter.follow(s.mic.getStream(),window,(level:number)=>{this.ear.level=level});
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
    return html`<aside class="rail" aria-label=${tr(s.tts?'takes':'history')}>${own.length?html`<p class="rail-title">${tr(s.tts?'takes':'history')}</p>${own.map(set=>railResult(entry(set,()=>s.select(set[0]))))}`:nothing}
      ${this.recentRail.view(others.map(set=>entry(set,()=>{s.peek=set[0];this.rest.settle(this.root);s.paint()})))}</aside>`;
  }
  private submit=async()=>{
    if(this.session.transitioning()||this.opening||this.s.busy||this.s.reason||this.s.peek)return;
    const invalid=this.root.querySelector<HTMLInputElement>('.settings-pane input:invalid');
    if(invalid){await this.deck.show();invalid.reportValidity();return}
    this.pause();this.words.settle(this.s);this.words.close();this.deck.open=false;this.rest.settle(this.root);await this.s.generate();
  };
  private teach=(language:'ko'|'en')=>{
    const s=this.s,at=s.draft.start;this.hearing.stop();this.speech.examples=language;
    if(!s.draft.text.trim()||exampleLine(s.draft))s.begin(at>=0&&(language==='ko'||VOICE_STARTS[at].textEn)?at:10,language);
  };
  /** What stands in the way, said under the words. What the stage already says is not said again. */
  private notice(resting:boolean){
    const s=this.s,source=s.work.textSource,person=s.character,wrong=s.error||s.historyError||(person&&s.cast.state.error)||(s.storageError?tr('storageError'):'');
    const missing=!person&&s.asked&&!s.loading&&!s.model?.ready,quiet=s.busy||s.loading||!s.asked||!!s.peek||(s.tts?!s.draft.text.trim()&&!missing:!s.work.source&&!missing);
    const say=wrong||(s.installing&&(s.setupState?.message||tr('installing')))||(s.asking&&!missing?k('적은 말을 영어로 바꾸는 중','Putting your words into English'):'')||
      (person?s.cast.who()&&s.draft.text.trim()&&!s.busy?s.reason:'':quiet?'':s.reason)||(source&&s.tts&&!resting?tr(source.type==='prompt'?'fromPrompt':'fromTranscript',{name:source.title}):'');
    return say?html`<div class="notice" role="status"><span title=${say} ?data-error=${!!wrong}>${say}</span>
      ${missing&&!s.installing?html`<button type="button" class="prepare" @click=${(e:Event)=>this.deck.show('model',e.currentTarget as HTMLElement)}>${k('준비하기','Set up')}</button>`:nothing}</div>`:nothing;
  }
  private dock(){
    const s=this.s,d=s.draft,person=s.character&&s.cast.who(),making=!!s.running||s.cast.auditioning();
    const resting=!this.words.open&&!this.deck.open&&this.rest.resting(this.speaking?s.lanes.length>0||s.submitting:!s.tts&&(making||s.submitting||!!s.work.transcript));
    const keep=html`<button type="button" class="keep" data-save-work ?disabled=${this.session.blocked()} @click=${()=>this.session.action('save','')}>${workText('save')}</button>`;
    const hint=s.character?vs(person?'castLinePlaceholder':'castLinePlaceholderNone',{name:person?.name}):k('무슨 말을 할까요?','What shall they say?');
    return html`<section class="dock" data-sf-composer @pointermove=${followLight} ?data-resting=${resting}>
      ${s.character?nothing:this.deck.fold(voiceSettings(s,this.speech.examples,this.teach))}${this.words.pane(s)}
      <div class="ask">${s.tts?html`<textarea data-work-writing data-voice-field="text" class="prompt" rows="1" @focus=${this.rest.wake} aria-label=${tr('writing')}
          .value=${live(d.text)} maxlength=${WRITING_LIMIT} placeholder=${hint} ?disabled=${s.casting}
          @input=${(e:Event)=>{d.voiceOffer='';d.text=(e.currentTarget as HTMLTextAreaElement).value;this.hearing.stop();s.change()}}></textarea>`:this.words.heading(s)}
        ${making?html`<button type="button" class="stop" data-voice-action="cancel" ?disabled=${s.cancelling||s.cast.state.cancelling} @click=${()=>s.cancel()}>${k('멈추기','Stop')}</button>`:
          html`<button type="button" class="run" data-voice-action="generate" title=${s.reason} ?disabled=${!!s.peek||!!s.reason||s.busy||this.opening||this.session.transitioning()}
            @click=${this.submit}>${s.character?s.cast.buttonLabel():s.tts?s.lanes.length?k('다시 만들기','Make again'):k('만들기','Make it'):s.work.transcript?k('다시 받아쓰기','Transcribe again'):tr('transcribe')}</button>`}</div>
      ${this.words.sentence(s)}
      ${this.notice(resting)}
      ${s.character?html`<div class="how">${keep}</div>`:this.deck.line(chips(s),keep)}
      <input type="file" accept="audio/*" hidden data-voice-reference-file @change=${(e:Event)=>takeFile(s,e,'reference')}>
      <input type="file" accept="audio/*" hidden data-voice-file @change=${(e:Event)=>takeFile(s,e,'source')}>
    </section>`;
  }
  private fold=(e:Event)=>{
    if((e.target as Element).closest('button,a,input,textarea,video,audio,.spoken,.script'))return;
    if(this.deck.open)this.deck.close();this.words.close();this.rest.settle(this.root);
  };
  private studio(){
    const s=this.s;
    return html`<section class="studio" @click=${this.fold}
      @dragover=${(e:DragEvent)=>{if(!s.character)e.preventDefault()}}
      @drop=${(e:DragEvent)=>{
        e.preventDefault();const item=e.dataTransfer?.files[0];
        if(!s.character&&item&&!s.busy&&!this.deck.open)void s.upload(item,s.tts?'reference':'source');
      }}>
      ${this.speaking?this.speech.view(s,one=>{this.pause();void s.goOn(one,voiceName(s,one)).then(()=>this.write(true))},one=>void this.show(one)):s.character?casting(s):this.ear.view(s)}
      <nav class="sides" aria-label=${tr('title')}>${(['tts','stt'] as const).map(id=>html`<button type="button" data-voice-action="mode"
        data-value=${id} aria-pressed=${s.work.mode===id} ?disabled=${s.busy}
        @click=${()=>{if(s.work.mode===id)return;this.pause();this.words.close();this.deck.open=false;s.mode(id)}}>${tr(id)}</button>`)}</nav>
      ${this.history()}
      <audio data-voice-audio preload="auto" .muted=${live(false)} @ended=${this.hearing.stop} @error=${this.hearing.broke}></audio>
    </section>`;
  }
  protected render(){
    const s=this.s;
    if(!s||!this.session)return nothing;
    if(!this.started)return html`<p role="status">${k('음성 작업을 불러오는 중…','Loading voice work…')}</p>`;
    return html`<main data-color=${s.character?'character':s.tts?'':'listen'}>
      ${this.menu.view(this.session,true,false,'voice')}
      ${keyed(s,this.studio())}${this.dock()}
    </main>`;
  }
}
customElements.define('awiw-create-voice',CreateVoice);
export function mount(host:HTMLElement,context:VoiceContext,options:{restoreCurrent?:boolean}={}){
  const screen=new CreateVoice();host.replaceChildren(screen);
  const ready=screen.start(context,options.restoreCurrent);
  return {ready,unmount:()=>screen.remove(),openAsset:async(value:Record<string,unknown>)=>{await ready;return screen.openAsset(value)}};
}
