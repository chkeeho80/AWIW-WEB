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
import {ComposerRest,restStyles} from '../../parts/create/composer-rest.ts';
import {WorkMenu,workStyles} from '../../parts/create/work-menu.ts';
import {audioWaveform,waveStyles} from '../../parts/create/waveform.ts';
import {createCreationSession,mountCreationScreen} from '../../../shared/creation-session.js';
import {describeSavedWork} from '../../../shared/composer-work-summary.js';
import {mountVoiceLightLine} from '../../../shared/voice-light-line.js';
import {voiceMeter} from '../../../shared/voice-wave.js';
import {koEn as k} from '../../../shared/i18n.js';
import {tr,vs,voiceAsset,voiceSentences,voiceSentenceAt,phase,STORAGE,WRITING_LIMIT,freshVoice,textSourceKey,
  takeIdentity,whenLabel,clock} from '../../../shared/voice-authoring.js';
import {VoiceSession,type VoiceRun,type VoiceContext,type VoiceWork,type Purpose} from '../../data/create-voice.ts';
import {VoiceSettings} from './settings.ts';
import {casting,listen,playback,resultTools,welcome} from './stage.ts';
import {voiceStyles} from './styles.ts';

// The side an empty work was left on. Nothing is saved for a work with nothing in it, so this lasts as long as the page.
let left:VoiceWork['mode']|undefined;

class CreateVoice extends AudioCreationScreen<VoiceSession> {
  protected readonly storageKey=STORAGE;
  static styles=[base,controls,createStyles,deckStyles,workStyles,waveStyles,railStyles,voiceStyles,restStyles];
  private settings=new VoiceSettings();
  private rest=new ComposerRest(()=>this.requestUpdate());
  private menu=new WorkMenu(()=>this.requestUpdate(),row=>describeSavedWork('voice',row));
  private opening=false;
  private line?:ReturnType<typeof mountVoiceLightLine>;
  private meter=voiceMeter();
  private waveform?:ReturnType<typeof audioWaveform>;
  private currentAudio?:HTMLAudioElement;
  private caption=0;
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
      hasAuthoredContent:(v:VoiceWork)=>!!(v.draft?.text?.trim()||v.source||v.reference&&!v.reference.presetId||
        v.transcript?.trim()||v.jobIds?.length||v.draft?.character?.auditionId),
      getSnapshot:()=>this.s.work,createSnapshot:()=>freshVoice(this.s.work,this.s.work.mode),
      duplicateSnapshot:(v:VoiceWork)=>({...v,referenceAsr:null,jobIds:[],selectedJobId:'',transcripts:{},transcriptEdited:!!v.transcript}),
      applySnapshot:(v:VoiceWork)=>{
        this.clear();this.s.dispose();this.recentRail.fold();this.rest.settle(this.root);this.deck.open=false;this.settings=new VoiceSettings();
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
      }else if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&e.target===this.field){
        e.preventDefault();this.submit();
      }
    },{signal});
    await mountCreationScreen(this.session,this.root,restoreCurrent,this.lifetime.signal);
    if(!this.isConnected)return;
    this.started=true;ctx.watch?.(()=>{if(!this.s.busy)void this.s.refresh()},signal);
    await this.s.start();await this.updateComplete;
  }
  private pause(except?:HTMLMediaElement){
    for(const el of this.root.querySelectorAll<HTMLMediaElement>('audio,video'))if(el!==except)el.pause();
  }
  disconnectedCallback(){
    if(this.started)left=this.session.isTransient()?this.s.work.mode:undefined;
    super.disconnectedCallback();
  }
  protected clear(){
    this.pause();this.meter.quiet();this.line?.dispose();this.line=undefined;
    this.currentAudio?.removeEventListener('timeupdate',this.updateCaption);
    this.waveform?.dispose();this.waveform=undefined;this.currentAudio=undefined;this.caption=0;
  }
  private updateCaption=()=>{
    const audio=this.currentAudio;if(!audio?.duration||!audio.hasAttribute('data-take'))return;
    const next=voiceSentenceAt(voiceSentences(this.s.playingJob?.settings?.text),audio.currentTime/audio.duration);
    if(next!==this.caption){this.caption=next;this.requestUpdate()}
  };
  protected updated(){
    const s=this.s,canvas=this.root.querySelector<HTMLCanvasElement>('canvas[data-voice-line]');
    if(!this.started||!canvas||s.signal.aborted)return;
    if(!this.deck.open){
      for(const el of this.root.querySelectorAll<HTMLAudioElement>('.settings-pane audio'))if(!el.paused)el.pause();
      if(s.previewId)s.clearPreview();
    }
    if(canvas.hidden||this.deck.open){
      this.line?.dispose();this.line=undefined;
    }else{
      this.line??=mountVoiceLightLine(canvas,{isMotionReduced:motionReduced});
      const color=getComputedStyle(canvas).getPropertyValue('--voice-tint').trim();
      const playing=Array.from(this.root.querySelectorAll<HTMLMediaElement>('audio,video')).some(x=>!x.paused);
      this.line.set({level:playing ? .85 : s.busy ? .45 : this.field?.value?.trim() ? .22 : .1,color});
    }
    this.meter.follow(s.mic.getStream(),window,(level:number)=>this.line?.set({level}));
    const audio=this.root.querySelector<HTMLAudioElement>('[data-take],[data-source]')||undefined;
    if(this.currentAudio!==audio){
      this.currentAudio?.pause();this.currentAudio?.removeEventListener('timeupdate',this.updateCaption);
      this.currentAudio=audio;this.caption=0;this.requestUpdate();this.waveform?.dispose();this.waveform=undefined;
      audio?.addEventListener('timeupdate',this.updateCaption);
    }
    if(!audio)return;
    const src=s.work.source,job=s.playingJob;
    if(s.tts&&job){
      this.waveform??=audioWaveform(this.root,'voice',s.request,tr,undefined,
        id=>'/api/voice/runs/'+encodeURIComponent(id)+'/waveform?bins=192');
      this.waveform.update({assetId:job.id,revision:audio.src,sourceDuration:job.result?.duration,audio});
    }else if(src){
      this.waveform??=audioWaveform(this.root,'source',async url=>{
        const shape=await s.peaks(url);return {peaks:shape?.values,duration:shape?.duration};
      },tr,undefined,()=>src.url);
      this.waveform.update({assetId:src.id,revision:src.revision||src.url,audio});
    }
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
        {...snapshot,reference:source,referenceChoice:source.presetId||'custom'};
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
      const id=await chooseAudio(s,{assetsTitle:tr('pickerTitle'),search:tr('pickerSearch'),choose:tr(purpose==='reference'?'useReference':'useAudio'),empty:tr('pickerEmpty'),loading:tr('pickerLoading')});
      if(id&&s===this.s)await s.upload({assetId:id},purpose);
    }catch(e){s.fail(e)}
  };
  private history(){
    const s=this.s,own=s.tts?s.takes:s.jobs,others=s.tts?s.others:[];
    if(s.character||!own.length&&!others.length)return nothing;
    const list=(rows:VoiceRun[],other=false)=>rows.map((row,i)=>{
        const voice=takeIdentity(row),take=tr('takeTitle',{number:rows.length-i});
        const text=row.kind==='stt'?row.source?.name||tr('stt'):other?row.settings?.text?.trim()||voice.name:take+' · '+voice.name;
        const sub=row.status==='complete'?[other?voice.name:'',row.result?.duration?clock(row.result.duration):'',whenLabel(Date.parse(row.createdAt||''))].filter(Boolean).join(' · '):phase(row);
        return {id:row.id,title:row.settings?.text||row.source?.name||row.createdAt||'',name:text,detail:sub,pressed:s.playingJob?.id===row.id,disabled:s.busy,
          open:()=>{this.pause();if(other){s.peek=row;s.paint()}else s.select(row)}};
      });
    return html`<aside class="history">${own.length?html`<p class="rail-title">${tr(s.tts?'takes':'history')}</p>${list(own).map(railResult)}`:nothing}
      ${this.recentRail.view(list(others,true))}</aside>`;
  }
  private submit=()=>{
    if(this.session.transitioning()||this.opening||this.s.busy||this.s.reason)return;
    this.pause();this.rest.settle(this.root);this.s.clearPreview();void this.s.generate();
  };
  private dock(){
    const s=this.s,d=s.draft,person=s.character&&s.cast.who(),source=s.work.textSource;
    const hint=s.character?vs(person?'castLinePlaceholder':'castLinePlaceholderNone',{name:person?.name}):tr('textPlaceholder');
    const error=s.error||s.historyError||(s.character&&s.cast.state.error)||(s.storageError&&tr('storageError'));
    const status=error||(s.installing&&s.setupState?.message)||s.reason||(source&&s.tts?tr(source.type==='prompt'?'fromPrompt':'fromTranscript',{name:source.title}):'');
    return html`<div class="dock" ?data-expanded=${this.deck.open} ?data-resting=${this.rest.resting(!!(s.playingJob||s.running||s.work.jobIds?.length))}>
      ${this.settings.view(s,this.deck,this.pick)}
      ${s.tts?html`<textarea data-work-writing data-voice-field="text" class="prompt" rows="1" @focus=${this.rest.wake} aria-label=${tr('writing')}
        .value=${live(d.text)} maxlength=${WRITING_LIMIT} placeholder=${hint} ?disabled=${s.casting}
        @input=${(e:Event)=>{d.text=(e.currentTarget as HTMLTextAreaElement).value;s.change();this.line?.pulse(.13)}}></textarea>`:
        html`<div class="hint"><span>${vs(s.work.source?'listenReadyHint':'listenLineHint')}</span>
          <button ?disabled=${s.busy||!s.micState.supported||!s.model?.ready} @click=${()=>s.record()}>${vs('listenLineRecord')}</button>
          <button ?disabled=${s.busy} @click=${()=>this.root.querySelector<HTMLInputElement>('[data-voice-file]')?.click()}>${vs('listenLineFile')}</button>
          <button ?disabled=${s.busy} @click=${()=>this.pick('source')}>${vs('listenLineAsset')}</button></div>`}
      <footer>${s.installing&&typeof s.setupState?.progress==='number'?html`<progress max="1" value=${s.setupState.progress} aria-label=${tr('installing')}></progress>`:nothing}
        <span role="status" class="status" title=${status} ?data-error=${!!error}>${status}</span>
        <button class="save" data-save-work title=${k('작업 저장','Save work')} aria-label=${k('작업 저장','Save work')}
          ?disabled=${this.session.blocked()} @click=${()=>this.session.action('save','')}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linejoin="round"><path d="M4 3h12l5 5v13H4zM8 3v6h8V3M8 21v-8h9v8"/></svg>
        </button>
        ${s.running||s.cast.auditioning()?html`<button class="run" data-voice-action="cancel" ?disabled=${s.cancelling||s.cast.state.cancelling}
            @click=${()=>s.cancel()}>${tr('cancel')}</button>`:
          html`<button class="run" data-voice-action="generate" title=${s.reason}
            ?disabled=${!!s.peek||!!s.reason||s.busy||this.opening||this.session.transitioning()}
            @click=${this.submit}>${s.character?s.cast.buttonLabel():tr(s.tts?'generate':'transcribe')}</button>`}
      </footer>
    </div>`;
  }
  private stage(){
    const s=this.s,job=s.playingJob;
    const file=()=>this.root.querySelector<HTMLInputElement>('[data-voice-file]')?.click();
    return html`<section class="studio"
      @dragover=${(e:DragEvent)=>{if(!s.tts)e.preventDefault()}}
      @drop=${(e:DragEvent)=>{
        e.preventDefault();const item=e.dataTransfer?.files[0];
        if(!s.tts&&item&&!s.busy&&!this.deck.open)void s.upload(item,'source');
      }}>
      <nav class="modes" aria-label=${tr('title')}>${(['tts','stt'] as const).map(id=>html`<button data-voice-action="mode"
        data-value=${id} aria-pressed=${s.work.mode===id} ?disabled=${s.busy}
        @click=${()=>{this.pause();this.deck.open=false;s.mode(id)}}>${tr(id)}</button>`)}</nav>
      <div class="scroll" ?inert=${this.deck.open}><div class="scene">
        <canvas data-voice-line ?hidden=${s.character?!!s.cast.who():s.tts?!!job&&job!==s.running:!!(job||s.work.source)} aria-hidden="true"></canvas>
        ${s.character?casting(s):!s.tts?keyed(s.work.source?.id,listen(s,file,()=>this.pick('source'),this.read,this.copy)):
          job?keyed(job.id,playback(s,job,this.caption,this.currentAudio)):welcome(s,()=>this.field?.focus())}
        ${!s.character&&job?resultTools(s,job,()=>this.show(job)):nothing}
      </div></div>
      ${this.history()}
    </section>`;
  }
  protected render(){
    const s=this.s;
    if(!s||!this.session)return nothing;
    if(!this.started)return html`<p role="status">${k('음성 작업을 불러오는 중…','Loading voice work…')}</p>`;
    const tint=s.character?'character':!s.tts?'listen':s.playingJob?(takeIdentity(s.playingJob).id||'clone'):s.cosy?'clone':s.draft.speaker;
    return html`<main data-color=${tint}>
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
