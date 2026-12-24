import {requestRefused} from './creation-jobs.ts';
import {appRequest} from '../../shared/app-request.js';
import {inputTooLong,isActive,source,hasDraftBrief,ideaBundle,candidateReady,hasLyrics} from '../../shared/music-writing-rules.js';
import {restoreMaterials,musicText as tr} from '../../shared/music-authoring.js';
import {mergeMusicSoundStyle} from '../../shared/music-writing-materials.js';
import type {MusicSession} from './create-music.ts';

type WritingRecord={direction:string;runIds:string[]|null;selectedRunId:string;uncertain:boolean;requestSource:string;clientRequestId?:string};
type Candidate={id:string;status:string;style:string;lyrics?:string;materials?:Record<string,string>;approachId?:string;error?:string};
type Run={id:string;title?:string;createdAt?:string;completedStages?:number;totalStages?:number;clientRequestId?:string;status:string;input?:object;kind:string;candidates?:Candidate[];error?:string|{message:string}};
type Kind='ideas'|'draft'|'refine';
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
  run?:Run;
  pending=false;
  ready=false;
  foreign=false;
  checking=false;
  error='';
  constructor(session:MusicSession){this.s=session;this.signal=session.signal}
  get record(){return this.s.work.writingAi}
  get active(){return this.runs.find(isActive)}
  get progress(){
    const run=this.active;
    return run?.totalStages?tr(run.kind==='ideas'?'aiWorkingIdeas':'aiWorking',{count:run.completedStages??0,total:run.totalStages}):tr('aiStatus_running');
  }
  get executing(){return this.pending||!!this.active}
  get busy(){return this.executing||this.record.uncertain||!!(this.checking&&this.record.selectedRunId)}
  get canStart(){return !(this.signal.aborted||this.busy||this.foreign||!this.ready||this.limit||this.s.executing)}
  get ideas(){return ideaBundle(this.run)}
  get canDraft(){return hasDraftBrief({...this.input(),direction:this.record.direction})}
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
  usable(c:Candidate){return !!candidateReady(c,this.run?.kind)}
  get changed(){
    const r=this.run;
    return !r||source(r.input)!==source(this.input())||this.guard.has(r.id)&&this.guard.get(r.id)!==this.fingerprint();
  }
  apply(c:Candidate,lyricsOnly=false,confirmed=false){
    if(this.signal.aborted||this.pending||!this.run?.candidates?.includes(c)||!this.usable(c)||!hasLyrics(c)||this.changed&&!confirmed)return false;
    const w=this.s.work,before=structuredClone(this.snapshot());
    w.draft.lyrics=c.lyrics!;
    if(!lyricsOnly){
      if(!w.styleLocked&&w.draft.style!==c.style){
        const next=mergeMusicSoundStyle(w.sound,c.style);w.sound=next.sound;w.draft.style=next.style;
      }
      if(this.ideas&&c.materials){
        const old=w.materials;
        const next=restoreMaterials({...old,...c.materials,locks:old.locks,themeIdea:''});
        for(const key of Object.keys(old.locks))if(old.locks[key])Object.assign(next,{[key]:Reflect.get(old,key)});
        w.materials=next;
      }
    }
    this.auto=undefined;this.s.change();this.undo={before,after:this.fingerprint()};return true;
  }
  private request(path:string,body?:object){
    return appRequest('/api/music/ai'+path,{body,signal:this.signal,fetcher:this.s.ctx.fetcher,
      isCurrent:()=>!this.signal.aborted,fallback:tr('aiConnectionError')});
  }
  private select(run:Run){
    this.run=run;this.record.selectedRunId=run.id;
    this.runs=[run,...this.runs.filter(r=>r.id!==run.id)];
    if(this.auto===run.id&&!isActive(run)){
      this.auto=undefined;
      const candidate=run.candidates?.find(c=>this.usable(c)&&hasLyrics(c));
      if(run.status==='complete'&&candidate&&!this.changed)this.apply(candidate);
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
      this.ready=status.runtime?.ready===true;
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
        if(row?.candidates?.length)this.select(row);
        else if(!this.run||isActive(this.run)||this.run.id!==r.selectedRunId){
          const data=await this.request('/runs/'+encodeURIComponent(r.selectedRunId)),job=data.run||data;
          if(!this.signal.aborted&&own===this.read&&job.id===r.selectedRunId)this.select(job);
        }
      }
      this.error='';
    }catch(e){if(!this.signal.aborted&&own===this.read)this.error=(e as Error).message}
    finally{if(own===this.read){this.checking=false;this.s.repaint()}}
  }
  async start(kind:Kind,idea?:Candidate){
    if(!this.canStart)return;
    if(kind==='draft'&&!idea&&!this.canDraft||kind==='refine'&&!this.s.draft.lyrics.trim())return;
    if(idea&&(!this.ideas||!this.run?.candidates?.includes(idea)||!this.usable(idea)))return;
    ++this.read;this.checking=false;this.pending=true;this.error='';
    const r=this.record,input=this.input(),baseline=this.fingerprint();
    r.clientRequestId=crypto.randomUUID();r.requestSource=source(input);
    r.uncertain=true;this.s.save();
    try{
      const sourceIdea=idea?{runId:this.run!.id,candidateId:idea.id}:undefined;
      const data=await this.request('/runs',{kind,...input,clientRequestId:r.clientRequestId,direction:r.direction,sourceIdea}),job=data.run||data;
      if(this.signal.aborted)return;
      if(!valid(job.id)||job.clientRequestId&&job.clientRequestId!==r.clientRequestId)throw Error(tr('aiConnectionError'));
      if(!r.runIds?.includes(job.id))(r.runIds??=[]).push(job.id);
      this.guard.set(job.id,baseline);this.auto=idea?job.id:undefined;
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
