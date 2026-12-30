import {appRequest} from '../../shared/app-request.js';
import {composerExecutionRequest} from '../../shared/composer-execution-environment.js';
import {reportEngine,reportEngineError} from '../../shared/comfy-engine.js';
import {SPOKEN_PLACE_NAMES} from '../../shared/spoken-edit.js';
import {koEn} from '../../shared/i18n.js';
import {composerJobEnvironment} from '../../shared/composer-job-environments.js';
import {imageFileTarget,imageOutputFiles} from '../../shared/image-draft.js';
import type {ImageSession} from './create-image.ts';

// Changing a picture by saying what should be different: the picture as the server keeps it, the parts found in it, and
// the request that is sent. Which picture came from which is kept with the work (`Fix`).
type Mask={id:string;url:string;width:number;height:number};
export type Place={name:string;mask:Mask};
export type Source={id:string;url:string;width:number;height:number;name?:string;environmentId:string};
type Root=Source&{assetId?:string};
/** `from` is the job the change was made to, '' for the picture that was opened. */
export type Step={from:string;words:string;place:string};
/** `said`: a change that was being sent; it is written again when the screen was left before the answer came. */
export type Fix={said?:Step;root?:Root;steps:Record<string,Step>;tip:string;whole?:boolean;writing?:boolean;engine?:string};
export type Origin={assetId:string}|{promptId:string;fileIndex:number;sourceEnvironmentId?:string}|{imageDataUrl:string;name?:string};
type Found={places?:Place[];mask?:Mask;promptId?:string;prompt_id?:string;job?:Found;status?:string;outputsFinalized?:boolean;error?:unknown;result?:Source};
type Capabilities={environment?:{engineState?:string};selection?:{available?:boolean;places?:boolean};editing?:{spokenEngines?:string[];keepRest?:boolean;referenceEdit?:{available?:boolean};flux3ReferenceEdit?:{available?:boolean}}};
type Engine={environmentId:string;executionBinding:object|null};

export const ENGINE_NAMES:Record<string,string>={'ideogram-reference-edit':'Ideogram 4.6','reference-edit':'Qwen Image 2.1','flux3-reference-edit':'FLUX.3'};
const known=(id:unknown):id is string=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(id);

/** @param jobs the ids the work holds; a step of another work is dropped. */
export function restoreFix(value:unknown,jobs:string[]):Fix{
  const saved=(value&&typeof value==='object'?value:{}) as Partial<Fix>,steps:Fix['steps']={};
  const read=(step?:Step)=>typeof step?.words==='string'&&(step.from===''||jobs.includes(step.from))?
    {from:step.from,words:step.words.slice(0,8000),place:[...SPOKEN_PLACE_NAMES,'mark','paint'].includes(step.place)?step.place:''}:null;
  for(const [id,step] of Object.entries(saved.steps||{})){const kept=jobs.includes(id)&&read(step);if(kept)steps[id]=kept}
  const said=read(saved.said);
  const root=saved.root,held=root&&known(root.id)&&known(root.environmentId)&&typeof root.url==='string'&&root.url.startsWith('/api/comfy/')&&root.width>0&&root.height>0;
  return {...(said?{said}:{}),steps,tip:typeof saved.tip==='string'&&saved.tip in steps?saved.tip:'',...(held?{root}:{}),...(saved.whole===true?{whole:true}:{}),...(saved.writing===true?{writing:true}:{}),
    ...(typeof saved.engine==='string'&&saved.engine in ENGINE_NAMES?{engine:saved.engine}:{})};
}
/** The pictures on the way to one, the first of them included: '' is the opened picture. */
function trailTo(fix:Fix,id:string){
  const trail=[id];
  while(fix.steps[trail[0]]&&trail.length<200)trail.unshift(fix.steps[trail[0]].from);
  return trail;
}
/** The order of changes the picture on the stage belongs to, with what came after it. */
export function trailOf(fix:Fix,id:string){
  const latest=trailTo(fix,fix.tip);
  return latest.includes(id)?latest:trailTo(fix,id);
}

/** A picture of the work as it can be changed or grown: a finished job's, or '' for the one that was opened. */
export type Shown={key:string;url:string;name:string;origin:Origin|null;job:string;source?:Root};
export function pictureOf({work,jobs}:ImageSession,id:string):Shown|null{
  if(!id){const {root}=work.fix;return root?{key:'root',url:root.url,name:root.name||'',origin:null,job:'',source:root}:null}
  const job=jobs.find(row=>row.promptId===id),files=imageOutputFiles(job),file=files[id===work.selectedId?work.file:0]||files[0];
  if(!job||!file)return null;
  const {environmentId:sourceEnvironmentId,promptId,fileIndex}=imageFileTarget(composerJobEnvironment(work,id),job,file);
  return {key:promptId+':'+fileIndex,url:file.url,name:file.filename,origin:{promptId,fileIndex,...(sourceEnvironmentId===work.environmentId?{}:{sourceEnvironmentId})},job:id};
}

const pause=(ms:number,signal:AbortSignal)=>new Promise<void>((done,stop)=>{
  const timer=window.setTimeout(done,ms);signal.addEventListener('abort',()=>{clearTimeout(timer);stop(signal.reason)},{once:true});
});
export class FixTools{
  readonly signal:AbortSignal;
  private engine:Engine;
  private fetcher:typeof fetch;
  constructor(engine:Engine,fetcher:typeof fetch,signal:AbortSignal){this.engine=engine;this.fetcher=fetcher;this.signal=signal}
  private request(path:string,body?:object){
    const {signal}=this,bound=body&&!path.startsWith('/sources');
    return appRequest('/api/comfy/environments/'+encodeURIComponent(this.engine.environmentId)+'/image/edit'+path,
      {body:bound?composerExecutionRequest(this.engine,body):body,signal,fetcher:this.fetcher,isCurrent:()=>!signal.aborted});
  }
  /** What this ComfyUI can do; null while it is off. */
  async catalog():Promise<Capabilities|null>{
    try{
      const can=await this.request('/catalog'),state=can.environment?.engineState;
      if(!state||state==='ready')return can;
      reportEngine(this.engine.environmentId,state);return null;
    }catch(e){if(reportEngineError(this.engine.environmentId,e))return null;throw e}
  }
  async source(origin:Origin):Promise<Source>{
    const reply=await this.request('/sources',origin),row=reply.source||reply;
    if(!known(row?.id)||!(row.width>0&&row.height>0))throw new Error(koEn('그림을 열지 못했어요','The picture could not be opened'));
    return {id:row.id,url:row.url,width:row.width,height:row.height,name:row.name,environmentId:this.engine.environmentId};
  }
  /** A picture of the work as a source of its ComfyUI. */
  async sourceOf({source,origin}:Shown):Promise<Source>{
    if(source?.environmentId===this.engine.environmentId)return source;
    return this.source(origin||{sourceId:source!.id,sourceEnvironmentId:source!.environmentId} as never);
  }
  private async answer(reply:Found):Promise<Found>{
    const id=reply.promptId||reply.prompt_id||reply.job?.promptId;
    if(reply.places||!id)return reply;
    for(;;){
      await pause(350,this.signal);
      const read:Found=await this.request('/jobs/'+encodeURIComponent(id)),row=read.job||read;
      if(['pending','queued','running'].includes(row.status||'')||row.status==='complete'&&row.outputsFinalized===false)continue;
      if(row.status!=='complete')throw new Error(typeof row.error==='string'?row.error:koEn('그 자리를 찾지 못했어요','That spot could not be found'));
      return row;
    }
  }
  async places(source:Source){return (await this.answer(await this.request('/places',{sourceId:source.id}))).places||[]}
  /** The thing under one press. */
  async pick(source:Source,x:number,y:number){return (await this.answer(await this.request('/segment',{sourceId:source.id,points:[{x,y,label:1}]}))).mask}
  /** The finished picture of an edit, as a source of its own. */
  async made(promptId:string){const read:Found=await this.request('/jobs/'+encodeURIComponent(promptId));return (read.job||read).result}
}

type Wish={engine:string;words:string;place:string;whole:boolean;source:Source;mask?:{maskId:string}|{maskDataUrl:string};borrowed?:Source;characterContext?:object|null};
export function fixRequest({engine,words,place,whole,source,mask,borrowed,characterContext}:Wish){
  return {sourceId:source.id,operation:'modify',engine,...(words?{replacementPrompt:words}:{}),...(borrowed?{referenceSourceId:borrowed.id}:{}),...(characterContext?{characterContext}:{}),
    // A spot of the person's own goes with a little of what is around it; anything else is said about the whole picture.
    ...(mask?{...mask,maskExpansion:12,feather:6}:{generationMode:'whole-image',keepRest:!whole,...(place?{place}:{})})};
}
