import {html,nothing} from 'lit';
import {live} from 'lit/directives/live.js';
import {koEn as k} from '../../../shared/i18n.js';
import {active,clock,hasSavedResult,phase,resultModel,tr,vs} from '../../../shared/voice-authoring.js';
import {microphoneProblem} from '../../../shared/voice-microphone.js';
import type {VoiceRun,VoiceSession} from '../../data/create-voice.ts';
import {motionReduced} from '../../parts/base.ts';
import {stageIcon} from '../../parts/create/stage.ts';
import type {MenuOption} from '../../parts/word-menu/word-menu.ts';
import '../../parts/word-menu/word-menu.ts';
import {letterTimes,plain,Strand,type Sounds} from './strand.ts';
import type {Hearing} from './hearing.ts';

type Host={find:()=>ShadowRoot;repaint:()=>void;sounds:Sounds;hearing:Hearing;files:()=>void;assets:()=>void;read:()=>void;copy:()=>void;show:(job:VoiceRun)=>void};
/** Words written out come in one after another, this many milliseconds apart, and are all there after LONGEST. */
const APART=45,LONGEST=2600,TONE=[.88,.19,125];
const mic=html`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M9 6a3 3 0 1 1 6 0v5a3 3 0 0 1-6 0zM5 11a7 7 0 0 0 14 0M12 18v3"/></svg>`;

// A sound taken down as words: the sound crosses the stage as one ribbon, light runs along it while it is listened to,
// and the words come out under it. Heard again, the words light up as they are said.
export class ListenStage{
  /** How loud the microphone is just now, from 0 to 1. */
  level=0;
  private host:Host;
  private strand=new Strand();
  private frame=0;
  private waiting='';
  private arrived=0;
  private lit=-1;
  constructor(host:Host){this.host=host}
  clear(){cancelAnimationFrame(this.frame);this.frame=0;this.waiting='';this.arrived=0;this.lit=-1}
  /** Where a sound comes from: on the empty stage, and in the list of the composer. */
  ways(s:VoiceSession,big=false){
    const {files,assets}=this.host,m=s.micState;
    const one=(id:string,icon:unknown,press:()=>void,off=false,why='')=>html`<button type="button" data-listen=${id} title=${why||nothing} ?disabled=${s.busy||off} @click=${press}>
      <b>${icon}${vs('listenWay_'+id)}</b>${big?html`<span>${vs('listenWay_'+id+'_help')}</span>`:nothing}</button>`;
    return html`${one('mic',mic,()=>void s.record(),!s.model?.ready||!m.supported,m.supported?'':microphoneProblem({code:'UNSUPPORTED'}))}
      ${one('file',stageIcon('upload'),files)}${one('asset',stageIcon('folder-open'),assets)}`;
  }
  private state(s:VoiceSession){
    const w=s.work;
    if(s.recording||s.uploading)return 'recording';
    if(!w.source&&!w.transcript&&!s.playingJob)return 'empty';
    if(active(s.playingJob)||s.submitting)return 'listening';
    return w.transcript||w.transcriptEdited||s.playingJob?.status==='complete'?'done':'ready';
  }
  view(s:VoiceSession){
    const {hearing}=this.host,w=s.work,src=w.source,job=s.playingJob,state=this.state(s),m=s.micState,on=hearing.playing==='source';
    if(state==='listening')this.waiting=job?.id||this.waiting;
    else if(this.waiting){if(this.waiting===job?.id&&job.status==='complete'&&!motionReduced())this.arrive(w.transcript);this.waiting=''}
    if(on&&!src)queueMicrotask(hearing.stop);
    const recording=m.status==='recording';
    if(state==='recording')return this.stage(state,html`<div class="ear"><h2>${vs(s.uploading?'listenUploading':recording?'listenRecording':m.status==='requesting'?'listenOpening':'listenPreparing')}</h2>
        ${s.uploading?nothing:html`<p>${clock(m.elapsedSeconds)} / 2:00</p>`}</div>
      <div class="from">${recording?html`<button type="button" class="go" data-stop @click=${()=>s.finishRecording()}><b>${vs('listenStop')}</b></button>`:nothing}
        ${s.uploading?nothing:html`<button type="button" data-discard @click=${()=>s.abortRecording()}><b>${vs('listenCancel')}</b></button>`}</div>`);
    if(state==='empty')return this.stage(state,html`<div class="ear"><h2>${vs('listenTitle')}</h2><p>${vs('listenHelp')}</p></div><div class="from">${this.ways(s,true)}</div>`);
    const url=src?.url||'',error=typeof job?.error==='string'?job.error:job?.error?.message;
    return this.stage(state,html`${url?html`<button type="button" class="strip" aria-label=${on?k('멈추기','Pause'):k('들어 보기','Listen')} aria-pressed=${on}
        @click=${(e:MouseEvent)=>{const box=(e.currentTarget as HTMLElement).getBoundingClientRect();hearing.press('source',url,'',e.detail?(e.clientX-box.left)/box.width:-1)}}
        @keydown=${(e:KeyboardEvent)=>hearing.step(e,'source')}></button>`:nothing}
      <div class="tell">${url?html`<button type="button" data-hear-source @click=${()=>hearing.toggle('source',url)}>${on?k('멈추기','Stop'):k('듣기','Listen')}</button><span data-clock></span>`:nothing}
        <span class="name">${src?.name||tr('sourceMissing')}</span></div>
      ${state==='listening'?this.working(job):state==='done'?this.script(s,job,on):job?html`<p class="failed" role="alert">${error||phase(job)}</p>`:nothing}`);
  }
  private stage(state:string,content:unknown){return html`<div class="stage" data-state="ear" data-ear=${state}><canvas aria-hidden="true"></canvas>${content}</div>`}
  private working(job?:VoiceRun){
    const measure=typeof job?.progress==='number'?{value:job.progress,max:1}:job?.progress;
    return html`<p class="working" role="status">${job?phase(job):tr('submitting')}${measure&&measure.max>0&&Number.isFinite(measure.value)?' · '+Math.round(measure.value/measure.max*100)+'%':''}</p>`;
  }
  private arrive(text:string){
    const count=text.split(/\s+/).length;
    this.arrived=Math.min(APART,LONGEST/count);
    window.setTimeout(()=>{this.arrived=0;this.host.repaint()},this.arrived*count+700);
  }
  private script(s:VoiceSession,job:VoiceRun|undefined,on:boolean){
    const w=s.work,{read,copy,show,hearing}=this.host;
    const words=on||this.arrived?w.transcript.split(/(?<=\s)/):[];
    const saved=!!job&&hasSavedResult(job);
    return html`${words.length?html`<div class="script" ?data-playing=${on} ?data-new=${!!this.arrived} @click=${hearing.stop}>${words.map((word,i)=>html`<i style=${this.arrived?`--wait:${Math.round(i*this.arrived)}ms`:nothing}>${word}</i>`)}</div>`:
      html`<textarea class="script" maxlength="64000" spellcheck="false" data-voice-transcript aria-label=${tr('transcript')} placeholder=${tr('transcriptPlaceholder')} title=${tr('transcriptHelp')}
        .value=${live(w.transcript)} @input=${(e:Event)=>s.editTranscript((e.currentTarget as HTMLTextAreaElement).value)}></textarea>`}
      <div class="then"><button type="button" class="go" data-read ?disabled=${s.busy||!w.transcript.trim()} @click=${read}>${k('이 글로 말하기','Say these words')}</button>
        <button type="button" data-copy ?disabled=${!w.transcript} @click=${copy}>${tr('copy')}</button>
        ${job?.status==='complete'?saved?html`<button type="button" data-show ?disabled=${s.busy} @click=${()=>show(job)}>${tr('saved')}</button>`:
          html`<button type="button" data-result-save ?disabled=${s.busy||!w.transcript.trim()} @click=${()=>s.saveResult(job)}>${tr(s.saving?'saving':'saveText')}</button>`:nothing}
        ${w.transcriptEdited&&job?.result?.text!=null?html`<button type="button" data-original @click=${()=>s.editTranscript(job.result!.text!,false)}>${tr('originalTranscript')}</button>`:nothing}
        ${job?this.more(s,job):nothing}</div>`;
  }
  private more(s:VoiceSession,job:VoiceRun){
    const options:MenuOption[]=[{id:'again',label:tr('reuse'),disabled:s.busy}],v=job.settings||{};
    return html`<awiw-word-menu quiet label="⋯" value="" title=${k('더 보기','More')} .options=${options} @awiw-pick=${()=>{this.host.hearing.stop();s.reuse(job)}}>
      <div slot="help"><p>${resultModel(job)}</p>${v.language?html`<p>${tr('language')} · ${v.language}</p>`:nothing}</div></awiw-word-menu>`;
  }
  updated(s:VoiceSession){if(!this.frame)this.frame=requestAnimationFrame(now=>this.tick(s,now))}
  private tick(s:VoiceSession,now:number){
    this.frame=0;
    const root=this.host.find(),canvas=root.querySelector<HTMLCanvasElement>('.stage>canvas'),still=motionReduced();
    if(!canvas||s.signal.aborted)return;
    const {hearing,sounds}=this.host,state=this.state(s),on=hearing.playing==='source',at=on?hearing.at:0,url=s.work.source?.url||'';
    const u=Math.min(canvas.offsetWidth/1560,canvas.offsetHeight/780),sound=state==='empty'||state==='recording'?undefined:sounds.get(s,url);
    const middle=state==='empty'||state==='recording'?430:state==='ready'?390:170;
    const growing=this.strand.draw(canvas,{sound,tone:TONE,fixed:true,middle:middle*u,wide:1060*u,thick:30*u,live:on,
      level:state==='recording'?s.recording?Math.max(.06,this.level):.06:undefined,sweep:state==='listening'},[],now,at,still);
    const label=root.querySelector('[data-clock]'),all=hearing.audio?.duration||sound?.duration||0;
    if(label&&all)label.textContent=on?clock(at*all)+' / '+clock(all):clock(all);
    if(on)this.light(root,sound,at);else this.lit=-1;
    if(!still||on||growing||state==='recording'||state==='listening')this.updated(s);
  }
  /** The words said so far are lit; the one being said is kept in sight. */
  private light(root:ShadowRoot,sound:Parameters<typeof letterTimes>[0]|undefined,at:number){
    const words=[...root.querySelectorAll<HTMLElement>('.script[data-playing]>i')];if(!words.length)return;
    const text=words.map(word=>word.textContent).join(''),marks=sound&&letterTimes(sound,text),count=plain(text);
    let letters=0,said=-1;
    words.forEach((word,i)=>{
      const from=marks?marks[Math.min(marks.length-1,letters)]/sound!.points.length:letters/count;
      if(from<=at)said=i;letters+=plain(word.textContent||'');word.toggleAttribute('data-said',from<=at);
    });
    if(said!==this.lit){this.lit=said;words[said]?.scrollIntoView({block:'nearest'})}
  }
}
