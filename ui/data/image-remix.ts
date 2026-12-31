import {getLocale} from '../../shared/i18n.js';
import type {ImageSession} from './create-image.ts';
import {EditImages} from './edit-image.js';
import {finishEnlarge,startEnlarge} from './image-enlarge.ts';
import {FixTools,pictureOf} from './image-fix.ts';
import {imageReader,stopReading,type Run} from './image-reader.ts';

// Six pictures grown from one. The picture is read on this PC, six ways to take it are thought of, and each is painted from
// the picture itself. Which picture came from which is kept with the work (`Branch`).
/** `from` is the job it grew from, '' for the picture that was opened. One turn is six pictures; `spot` is its place among them. */
export type Way={from:string;name:string;turn:number;spot:number};
export type Branch={ways:Record<string,Way>;on?:true};
export const WAYS=6;
const whole=(value:unknown,least:number)=>Number.isInteger(value)&&(value as number)>=least;

/** @param jobs the ids the work holds. @param old how works before 2026-12-31 kept it: three at a time, without names. */
export function restoreBranch(value:unknown,jobs:string[],old?:unknown):Branch{
  const saved=(value&&typeof value==='object'?value:{}) as Partial<Branch>,ways:Branch['ways']={};
  for(const [id,way] of Object.entries(saved.ways||{}))if(jobs.includes(id)&&whole(way?.turn,1)&&whole(way.spot,0)&&way.spot<WAYS&&(way.from===''||jobs.includes(way.from)))
    ways[id]={from:way.from,name:String(way.name||'').slice(0,80),turn:way.turn,spot:way.spot};
  const {refs,parents}=(old||{}) as {refs?:string[];parents?:Record<string,string>},counts:Record<string,number>={};
  if(!value&&Array.isArray(refs))for(const id of refs)if(jobs.includes(id)){
    const from=jobs.includes(parents?.[id]||'')?parents![id]:'',n=counts[from]=(counts[from]??-1)+1;
    ways[id]={from,name:'',turn:Math.floor(n/3)+1,spot:[1,3,5][n%3]};
  }
  return {ways,...(saved.on===true?{on:true}:{})};
}
/** Six that grew from a picture: the last, or those of `turn` while some of them are there. `turns`: every time there is something of. */
export function grownFrom({ways}:Branch,from:string,turn=0){
  const rows=Object.entries(ways).filter(([,way])=>way.from===from),turns=[...new Set(rows.map(([,way])=>way.turn))].sort((a,b)=>a-b),at=turns.includes(turn)?turn:turns.at(-1)||0;
  return {turn:at,turns,rows:rows.filter(([,way])=>way.turn===at)};
}

// What paints them, best first: compared on 2026-12-29 and 30 by the same pictures and words.
const ENGINES=[['flux3-reference-edit','flux3ReferenceEdit'],['reference-edit','referenceEdit']] as const;
/** The whole picture is painted anew: the edit takes it as a selection of everything. */
function everything(width:number,height:number){
  const canvas=Object.assign(document.createElement('canvas'),{width,height}),pen=canvas.getContext('2d')!;
  pen.fillStyle='white';pen.fillRect(0,0,width,height);
  return canvas.toDataURL('image/png');
}

export class Spread{
  stage:''|'reading'|'thinking'|'sending'='';
  /** The picture six are being made from, and which six. */
  from='';turn=0;
  /** The connected AI that thinks of the ways, by name. */
  by='';
  needs:''|'reader'|'engine'='';
  private control?:AbortController;
  private runId='';
  private session:()=>ImageSession;
  private update:()=>void;
  constructor(session:()=>ImageSession,update:()=>void){this.session=session;this.update=update}
  get busy(){return !!this.stage}
  /** Stops thinking. What has been handed to the engine is stopped by the session. */
  stop(){const {runId}=this;this.control?.abort();this.stage=this.runId=this.by='';if(runId)stopReading(this.session().fetcher,runId)}
  private set(stage:Spread['stage']){if(stage!==this.stage){this.stage=stage;this.update()}}
  async start(from:string,idea:string){
    const s=this.session();
    if(s.submissionBlocked)return;
    this.stop();this.needs='';s.error='';
    const {work}=s,control=this.control=new AbortController(),signal=AbortSignal.any([control.signal,s.signal]);
    this.from=from;this.turn=grownFrom(work.branch,from).turn+1;this.set('reading');
    try{
      if(!work.environmentId)await s.refresh();
      signal.throwIfAborted();
      const shown=pictureOf(s,from),{environmentId}=work;
      if(!shown||!environmentId)return;
      const tools=new FixTools(work,s.fetcher,signal),reader=imageReader(s.fetcher,signal,id=>this.runId=id);
      const [state,can,source]=await Promise.all([reader.status(environmentId),tools.catalog(),tools.sourceOf(shown)]);
      signal.throwIfAborted();
      if(!can)return;
      const engine=ENGINES.find(([,name])=>can.editing?.[name]?.available)?.[0];
      if(!engine){this.needs='engine';return}
      let modelId:string;
      try{modelId=reader.analysisModel(state)}catch{this.needs='reader';return}
      this.by=state.brain?.kind==='paid'?state.brain.name:'';
      const avoid=[...new Set(Object.values(work.branch.ways).map(way=>way.name).filter(Boolean))].slice(-60);
      const follow=(run:Run)=>{if(!signal.aborted&&run.phase==='composing')this.set('thinking')};
      const run=await reader.finish(await reader.request('/api/image/remix/runs',{environmentId,sourceId:source.id,modelId,locale:getLocale()==='ko'?'ko':'en',avoid,...(idea?{idea}:{})}),follow);
      signal.throwIfAborted();
      this.set('sending');
      const maskDataUrl=everything(source.width,source.height);
      const made=await s.grow((run.candidates||[]).slice(0,WAYS).map(({title,positivePrompt},spot)=>({
        body:{sourceId:source.id,operation:'modify',engine,maskDataUrl,replacementPrompt:positivePrompt},way:{from,name:title,turn:this.turn,spot}})),()=>!signal.aborted);
      // Stopped between two of them: those already handed over are not wanted either.
      if(control.signal.aborted&&!s.signal.aborted&&made.length)await s.stop(made);
    }catch(e){if(!signal.aborted)s.error=e instanceof Error?e.message:String(e)}
    finally{if(this.control===control&&!control.signal.aborted){this.stage=this.runId='';this.update()}}
  }
}

/** A 4K copy of any picture on this screen, kept in Library. Stopped: null. */
export async function makeLarge(fetcher:typeof fetch,signal:AbortSignal,{url,name,assetId}:{url:string;name:string;assetId?:string},begun:(id:string)=>void){
  const images=new EditImages(fetcher,signal);
  const body=assetId?{assetId}:{sourceId:(await images.original(await images.pixels({url,name}),undefined)).source!.id};
  const job=await startEnlarge(body);begun(job.id);
  return finishEnlarge(job,signal);
}
/** Whether the picture is that large already is the server's to say. */
export const tooLarge=(e:unknown)=>(e as {code?:string})?.code==='large-enough';
