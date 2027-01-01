import { keepChoice } from '../../shared/app-choices.js';
import {requestRefused} from './creation-jobs.ts';
import {appRequest} from '../../shared/app-request.js';
import {inputTooLong,isActive,source,hasDraftBrief,ideaBundle,candidateReady,hasLyrics} from '../../shared/music-writing-rules.js';
import {restoreMaterials,musicText as tr} from '../../shared/music-authoring.js';
import {koEn} from '../../shared/i18n.js';
import {mergeMusicSoundStyle} from '../../shared/music-writing-materials.js';
import type {MusicSession} from './create-music.ts';

type WritingRecord={direction:string;runIds:string[]|null;selectedRunId:string;uncertain:boolean;requestSource:string;clientRequestId?:string};
type Candidate={id:string;status:string;title?:string;summary?:string;style:string;lyrics?:string;materials?:Record<string,string>;approachId?:string;error?:string};
type Run={id:string;title?:string;modelId?:string;provider?:string;createdAt?:string;completedStages?:number;totalStages?:number;clientRequestId?:string;status:string;input?:{lyrics?:string;modelId?:string};kind:string;candidates?:Candidate[];error?:string|{message:string}};
type Kind='ideas'|'draft'|'refine';
const writerKey='awiw.composer.music.writer.v1';
const valid=(id:string)=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(id);
export function writingRecord(value?:Partial<WritingRecord>):WritingRecord{
  const ids=Array.isArray(value?.runIds)?value.runIds.filter(valid):value?.runIds===null?null:[];
  return {runIds:ids,selectedRunId:ids?.includes(value?.selectedRunId||'')?value!.selectedRunId!:'',
    direction:typeof value?.direction==='string'?value.direction.slice(0,2000):'',
    uncertain:value?.uncertain===true,clientRequestId:value?.clientRequestId&&valid(value.clientRequestId)?value.clientRequestId:undefined,
    requestSource:typeof value?.requestSource==='string'?value.requestSource.slice(0,100000):''};
}

export class MusicWriting{
  private s:MusicSession;
  private readonly signal:AbortSignal;
  private guard=new Map<string,string>();
  private auto?:string;
  private read=0;
  private undo?:{before:ReturnType<MusicWriting['snapshot']>;after:string};
  runs:Run[]=[];
  /** The lyrics being chosen among, and the stories an AI thought up. */
  run?:Run;
  stories?:Run;
  /** The signed-in AIs; the writer is one of them or 'local', the model on this computer. */
  writers:{id:string;name:string}[]=[];
  writer='local';
  private onPc=false;
  pending=false;
  asked=false;
  foreign=false;
  checking=false;
  error='';
  constructor(session:MusicSession){this.s=session;this.signal=session.signal}
  get record(){return this.s.work.writingAi}
  get ready(){return this.asked&&(this.writer!=='local'||this.onPc)}
  get writerName(){return this.writers.find(x=>x.id===this.writer)?.name||koEn('이 PC의 AI','Local AI')}
  chooseWriter(id:string){
    this.writer=id;
    try{keepChoice(this.s.ctx.storage,writerKey,id)}catch{this.s.storageError=true}
    this.s.repaint();
  }
  /** Who wrote a request that came back. */
  credit(run?:Run){return run?.provider==='paid'?this.writers.find(x=>x.id===run.modelId)?.name||run.modelId:koEn('이 PC의 AI','Local AI')}
  get active(){return this.runs.find(isActive)}
  get progress(){
    const run=this.active;
    return run?.totalStages?tr(run.kind==='ideas'?'aiWorkingIdeas':'aiWorking',{count:run.completedStages??0,total:run.totalStages}):tr('aiStatus_running');
  }
  get executing(){return this.pending||!!this.active}
  get busy(){return this.executing||this.record.uncertain||!!(this.checking&&this.record.selectedRunId)}
  get canStart(){return !(this.signal.aborted||this.busy||this.foreign||!this.ready||this.limit||this.s.executing)}
  get canDraft(){return hasDraftBrief({...this.input(),direction:''})}
  get limit(){return inputTooLong(this.input())?tr('aiInputLimit'):''}
  private input(){
    const {draft,materials,styleLocked}=this.s.work;
    return {style:draft.style,lyrics:draft.lyrics,materials,styleLocked};
  }
  private snapshot(){return {...this.input(),sound:this.s.work.sound}}
  private fingerprint(){return JSON.stringify(this.snapshot())}
  get canUndo(){return !!this.undo&&this.undo.after===this.fingerprint()}
  revert(){
    if(!this.undo||!this.canUndo)return;
    const {lyrics,style,materials,sound,styleLocked}=this.undo.before;
    Object.assign(this.s.draft,{lyrics,style});Object.assign(this.s.work,{materials,sound,styleLocked});
    this.undo=undefined;this.s.change();
  }
  private owner(c:Candidate){return [this.run,this.stories].find(r=>r?.candidates?.includes(c))}
  usable(c:Candidate){return !!candidateReady(c,this.owner(c)?.kind)}
  /** Taking a candidate now would lose lyrics that neither the request nor its candidates hold. */
  get touched(){
    const now=this.s.draft.lyrics.trim();
    return !!now&&![this.run,this.stories].some(r=>r?.input?.lyrics?.trim()===now||r?.candidates?.some(c=>c.lyrics?.trim()===now));
  }
  get changed(){
    const r=this.run;
    return !r||source(r.input)!==source(this.input())||this.guard.has(r.id)&&this.guard.get(r.id)!==this.fingerprint();
  }
  apply(c:Candidate,confirmed=false){
    const run=this.owner(c);
    if(this.signal.aborted||this.pending||!run||!this.usable(c)||!hasLyrics(c)||this.touched&&!confirmed)return false;
    const w=this.s.work,story=ideaBundle(run),before=structuredClone(this.snapshot());
    w.draft.lyrics=c.lyrics!;
    // Lyrics keep the genre that was there. A story brings its own, and so do lyrics for a song without one.
    if(!w.styleLocked&&(story||w.sound.preset==='custom')&&w.draft.style!==c.style){
      const next=mergeMusicSoundStyle(w.sound,c.style);w.sound=next.sound;w.draft.style=next.style;
    }
    if(story&&c.materials){
      const old=w.materials;
      const next=restoreMaterials({...old,...c.materials,locks:old.locks,themeIdea:''});
      for(const key of Object.keys(old.locks))if(old.locks[key])Object.assign(next,{[key]:Reflect.get(old,key)});
      w.materials=next;
    }
    this.auto=undefined;this.s.change();this.undo={before,after:this.fingerprint()};return true;
  }
  private request(path:string,body?:object){
    return appRequest('/api/music/ai'+path,{body,signal:this.signal,fetcher:this.s.ctx.fetcher,
      isCurrent:()=>!this.signal.aborted,fallback:tr('aiConnectionError')});
  }
  private select(run:Run){
    if(run.kind==='ideas')this.stories=run;else this.run=run;
    this.record.selectedRunId=run.id;
    this.runs=[run,...this.runs.filter(r=>r.id!==run.id)];
    if(this.auto===run.id){
      const candidate=run.candidates?.find(c=>this.usable(c)&&hasLyrics(c));
      if(candidate||!isActive(run))this.auto=undefined;
      if(candidate&&!this.changed)this.apply(candidate);
    }
    this.s.save();
  }
  async history(id:string){
    if(this.signal.aborted||!this.record.runIds?.includes(id)||this.pending)return;
    this.auto=undefined;
    const own=++this.read;
    this.checking=false;
    const data=await this.request('/runs/'+encodeURIComponent(id)),run=data.run||data;
    if(!this.signal.aborted&&own===this.read&&run.id===id)this.select(run);
  }
  async refresh(manual=false){
    if(this.signal.aborted||this.pending||this.checking)return;
    const own=++this.read,r=this.record;
    this.checking=true;
    try{
      const status=await this.request('/status');
      if(own!==this.read||this.signal.aborted)return;
      if(!Array.isArray(status.runs))throw Error(tr('aiConnectionError'));
      const rows:Run[]=status.runs;
      const active=status.activeRun;
      this.onPc=status.runtime?.ready===true;this.writers=status.paid||[];this.asked=true;
      const saved=this.s.ctx.storage?.getItem(writerKey);
      this.writer=saved==='local'||this.writers.some(w=>w.id===saved)?saved!:this.writers[0]?.id||'local';
      if(active&&valid(active.id)&&!rows.some(x=>x.id===active.id))rows.unshift(active);
      // Only pre-workspace records with a null list inherit the old shared history once.
      const legacy=r.runIds===null;
      const ids=r.runIds??=rows.map(x=>x.id).filter(valid);
      if(r.uncertain){
        const possible=rows.filter(x=>valid(x.id)&&!ids.includes(x.id)&&(r.clientRequestId
          ?x.clientRequestId===r.clientRequestId
          :x.input&&source(x.input)===r.requestSource));
        if(possible.length===1){ids.push(possible[0].id);r.selectedRunId=possible[0].id}
        // A status read can overtake the original POST. Only manual recheck may release an unmatched request.
        if(possible.length===1||manual&&!active&&!possible.length){
          r.uncertain=false;r.requestSource='';r.clientRequestId=undefined;this.s.save();
        }
      }
      else if(legacy)this.s.save();
      this.foreign=!!active&&isActive(active)&&!ids.includes(active.id);
      this.runs=rows.filter(x=>ids.includes(x.id));
      if(r.selectedRunId){
        const row=this.runs.find(x=>x.id===r.selectedRunId);
        const known=[this.run,this.stories].find(x=>x?.id===r.selectedRunId);
        if(row?.candidates?.length)this.select(row);
        else if(!known||isActive(known)){
          const data=await this.request('/runs/'+encodeURIComponent(r.selectedRunId)),job=data.run||data;
          if(!this.signal.aborted&&own===this.read&&job.id===r.selectedRunId)this.select(job);
        }
      }
      // The last stories and the last lyrics stay at hand, whichever was asked for later.
      for(const key of ['stories','run'] as const){
        const last=this[key]?undefined:this.runs.find(x=>(x.kind==='ideas')===(key==='stories')&&!isActive(x));
        if(!last)continue;
        const data=await this.request('/runs/'+encodeURIComponent(last.id));
        if(own!==this.read||this.signal.aborted)return;
        this[key]=data.run||data;
      }
      this.error='';
    }catch(e){if(!this.signal.aborted&&own===this.read)this.error=(e as Error).message}
    finally{if(own===this.read){this.checking=false;this.s.repaint()}}
  }
  async start(kind:Kind,idea?:Candidate,direction=''){
    if(!this.canStart)return;
    if(kind==='draft'&&!idea&&!this.canDraft&&!direction||kind==='refine'&&!this.s.draft.lyrics.trim())return;
    if(idea&&(!this.stories?.candidates?.includes(idea)||!this.usable(idea)))return;
    ++this.read;this.checking=false;this.pending=true;this.error='';
    const r=this.record,input=this.input(),baseline=this.fingerprint();
    // Lyrics nobody has touched by hand are replaced as soon as the new ones are there.
    const fresh=!input.lyrics.trim()||[this.run,this.stories].some(x=>x?.candidates?.some(c=>c.lyrics?.trim()===input.lyrics.trim()));
    r.clientRequestId=crypto.randomUUID();r.requestSource=source(input);
    r.uncertain=true;this.s.save();
    try{
      const sourceIdea=idea?{runId:this.stories!.id,candidateId:idea.id}:undefined;
      const data=await this.request('/runs',{kind,...input,clientRequestId:r.clientRequestId,brain:this.writer,direction,sourceIdea}),job=data.run||data;
      if(this.signal.aborted)return;
      if(!valid(job.id)||job.clientRequestId&&job.clientRequestId!==r.clientRequestId)throw Error(tr('aiConnectionError'));
      if(!r.runIds?.includes(job.id))(r.runIds??=[]).push(job.id);
      this.guard.set(job.id,baseline);this.auto=kind==='draft'&&(idea||fresh)?job.id:undefined;
      r.uncertain=false;r.clientRequestId=undefined;r.requestSource='';this.pending=false;this.select(job);
    }catch(e){
      if(this.signal.aborted)return;
      if(requestRefused(e)){r.uncertain=false;r.clientRequestId=undefined;r.requestSource=''}
      this.error=(e as Error).message;
    }finally{this.pending=false;if(!this.signal.aborted)this.s.save()}
  }
  async cancel(){
    const id=this.active?.id;if(this.signal.aborted||!id||this.pending||!this.record.runIds?.includes(id))return;
    this.pending=true;this.auto=undefined;this.s.repaint();
    try{await this.request('/runs/'+encodeURIComponent(id)+'/cancel',{})}
    finally{this.pending=false;await this.refresh()}
  }
}
