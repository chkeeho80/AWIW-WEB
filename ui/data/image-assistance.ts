import {readMedia} from '../../shared/read-media.js';
import { appRequest } from '../../shared/app-request.js';
import { memoryData } from './reminique.js';
import { getLocale, koEn } from '../../shared/i18n.js';
import { newComposerEnvironment } from '../../shared/composer-execution-environment.js';
import { watchSuggestions, pairText, pairEnabled, setPairEnabled, pairVisible } from '../../shared/image-pair.js';
import { CATEGORIES, DEFAULTS, remixModel, ENGINES, imageRemixInstruction, remixDirections, useReference } from '../../shared/image-remix.js';
import type { Draft, ImageSession } from './create-image.ts';
import {readEnvironments} from './comfy-environments.ts';

export type Recommendation = {
  settings:Draft;environment:{environmentId:string;executionBinding?:object};title?:string;
  promptAtClick?:string;signal?:AbortSignal;approval?:unknown;
};
/** One earlier work: a picture that came of like words, and what it was made with. `count` pictures came of the same text and models. */
export type Earlier={id:string;at:number;count:number;base:string;loras:string[];steps?:string;cfg?:string;sampler?:string;ready:boolean;byName:boolean;missing:string[]};
/** What an earlier picture was made with, for the draft: everything but the words, the size and the seed. */
export type UsedSettings=Pick<Draft,'recipeId'|'modelName'|'clipName1'|'clipName2'|'vaeName'|'loras'>&{generation:Omit<Draft['generation'],'seed'>};
import {imageReader,stopReading,type Candidate,type Run} from './image-reader.ts';

/** Whether a recommended pair can still be made with the ComfyUI it was prepared for. */
export async function pairMatches(pair:Recommendation,signal:AbortSignal){
  const {items}=await readEnvironments(signal);
  return items.some((env)=>env.id===pair.environment.environmentId&&env.runtimeState==='ready') &&
    JSON.stringify(newComposerEnvironment(items))===JSON.stringify(pair.environment);
}

/** The writing they are looked up for: its words now, whether it is still the one on the screen and free, and the canvas it stands on, if one. */
export type Writing={prompt:()=>string;here:()=>boolean;busy:()=>boolean;environmentId:string;canvas?:string};

/** Pictures made before from words like the ones being written. Looked up when the writing pauses. */
export class EarlierWorks {
  private storage:Storage|null;
  private fetcher:typeof fetch;
  private request?:AbortController;
  private timer?:number;
  private warmed=0;
  private update:()=>void;
  items:Earlier[]=[];
  enabled:boolean;
  constructor(storage:Storage|null,fetcher:typeof fetch,update:()=>void,signal:AbortSignal){
    this.storage=storage;this.fetcher=fetcher;this.update=update;this.enabled=pairEnabled(storage);
    watchSuggestions(window,signal,()=>{this.enabled=pairEnabled(storage);this.clear();this.update()},true);
  }
  set(value:boolean){this.enabled=value;this.clear();this.update();setPairEnabled(this.storage,value)}
  clear(){clearTimeout(this.timer);this.request?.abort();this.items=[]}
  schedule(writing:Writing){
    clearTimeout(this.timer);this.request?.abort();
    const prompt=writing.prompt(),text=pairText(prompt),{canvas}=writing;
    if(!this.enabled||document.hidden||!pairVisible(this.storage)){this.clear();return}
    // The first letters start the model that compares, so that it is ready at the pause.
    if(Date.now()-this.warmed>30_000){this.warmed=Date.now();void memoryData.earlierWorks({soon:true},undefined,this.fetcher).catch(()=>{})}
    if(!text){this.clear();return}
    const {signal}=this.request=new AbortController();
    const current=()=>!signal.aborted&&!document.hidden&&this.enabled&&pairVisible(this.storage)&&writing.here()&&writing.prompt()===prompt&&!writing.busy();
    let asked=0;
    const ask=async()=>{
      if(!current())return;
      try{
        const result=await memoryData.earlierWorks({text,canvas},signal,this.fetcher);
        // It could not look just now. Ask a few more times while the words stand.
        if(result.status==='busy'&&current()&&++asked<7)this.timer=window.setTimeout(ask,asked*1000);
        if(result.status!=='ready'||!current())return;
        // The pictures stay while the writing goes on, and change only when others are nearer.
        const names=(items:Earlier[])=>items.map(item=>item.id).join();
        if(names(result.items)!==names(this.items)){this.items=result.items;this.update()}
      }catch{/* Remembering is optional. A failure is not asked again. */}
    };
    // A Korean syllable still being composed is read as it stands: it stays open until the next key.
    this.timer=window.setTimeout(ask,800);
  }
  /** Its settings for this work's ComfyUI, or nothing when they cannot be used here now. */
  async settings({here,environmentId,canvas}:Writing,item:Earlier,signal:AbortSignal):Promise<{settings:UsedSettings;absent:string[]}|undefined>{
    const result=await memoryData.earlierWorks({asset:item.id,canvas},signal,this.fetcher);
    return result.status==='ready'&&!signal.aborted&&here()&&result.environment.environmentId===environmentId?result:undefined;
  }
}

export class PhotoRemix {
  private control?:AbortController;
  private runId='';
  private fetcher:typeof fetch;
  private update:()=>void;
  private source?:{id:string;environmentId:string;binding:string;analysis:Run;brain:string;writer:string};
  private undo?:Pick<ImageSession['work'],'remix'> & {prompt:string};
  categories:string[]=CATEGORIES;
  changes=new Set<string>();
  candidates:Candidate[]=[];
  idea='';
  busy=false;
  setupMessage='';
  get traits(){return this.source?.analysis.analysis?.traits}
  get canUndo(){return !!this.undo}
  constructor(fetcher:typeof fetch,update:()=>void){this.fetcher=fetcher;this.update=update;this.reset()}
  reset(){
    this.cancel();this.setupMessage='';this.source=undefined;this.parent='';this.engine=undefined;this.invalidate();this.undo=undefined;this.idea='';
    this.changes=new Set(CATEGORIES.filter(key=>DEFAULTS[key as keyof typeof DEFAULTS]==='change'));
  }
  cancel(){
    const id=this.runId;
    this.control?.abort();this.busy=false;this.runId='';
    stopReading(this.fetcher,id);
  }
  // Closing setup rechecks availability only. Uploads and analysis require a photo action.
  async prepare(s:ImageSession,file?:File){
    if(this.busy||s.busy||!s.work.environmentId)return;
    this.control?.abort();this.busy=true;this.setupMessage='';if(file)this.invalidate();this.update();
    const {signal}=this.control=new AbortController();
    const environmentId=s.work.environmentId,locale=getLocale()==='ko'?'ko':'en';
    const reader=imageReader(this.fetcher,signal,id=>this.runId=id);
    const {request,finish}=reader;
    try{
      const binding=JSON.stringify(s.work.executionBinding);
      if(!file||!this.source||this.source.environmentId!==environmentId||this.source.binding!==binding){
        const status=await reader.status(environmentId);
        const modelId=reader.analysisModel(status);
        const writer=remixModel(status,'remix',()=>koEn('리믹스 모델을 확인하세요','Check the remix models'));
        if(!file)return;
        const value=await request('/api/comfy/environments/'+encodeURIComponent(environmentId)+'/video/sources',
          {dataUrl:await readMedia(file,signal),name:file.name.slice(0,120)});
        const sourceId=(value.source||value).id;
        const analysis=await reader.analyze(environmentId,sourceId,locale,modelId);
        signal.throwIfAborted();
        const editing=await request('/api/comfy/environments/'+encodeURIComponent(environmentId)+'/image/edit/catalog').catch(()=>null);
        signal.throwIfAborted();
        this.engine=ENGINES.find(row=>editing?.editing?.[row[1]]?.available);
        this.source={environmentId,binding,id:sourceId,analysis,writer,brain:status.brain?.kind==='paid'?'paid':'local'};
      }else{
        const {id,analysis,brain,writer}=this.source;
        const keep=CATEGORIES.filter(key=>!this.changes.has(key));
        const change=[...this.changes],idea=this.idea.trim();
        const catalog=brain==='local'?(s.choices||await s.materials()):null;
        signal.throwIfAborted();
        const {picks,directions}=remixDirections(catalog,change,structuredClone(s.work.remixStage));
        const avoid=s.work.remixStage.titles.slice(-40);
        const run=await finish(await request('/api/image/remix/runs',{environmentId,sourceId:id,analysisId:analysis.id,
          modelId:writer,keep,change,idea,locale,brain,directions,...(avoid.length?{avoid}:{})}));
        signal.throwIfAborted();
        this.candidates=(run.candidates||[]).filter(row=>row.positivePrompt?.trim()).slice(0,3);
        if(!this.candidates.length)throw new Error(koEn('후보가 없어요','No candidates'));
        this.resultId=run.id;
        this.plan={keep,change,idea,picks,directions,engine:this.reference?this.engine:undefined};
      }
    }catch(error){
      if(signal.aborted)return;
      if(!(error as {needsAi?:boolean})?.needsAi)throw error;
      this.setupMessage=(error as Error).message;
    }finally{if(!signal.aborted){this.busy=false;this.update()}}
  }
  private plan?:{engine?:string[];change:string[];keep:string[];idea:string;picks:object[];directions?:object[]};
  private engine?:string[];
  get reference(){return this.engine&&useReference(this.engine[0],this.categories.filter(key=>!this.changes.has(key)))?this.engine[2]:''}
  invalidate(){this.candidates=[];this.plan=undefined}
  async generate(s:ImageSession,file:File,parent:string,valid:()=>boolean){
    const {source,control,plan,candidates}=this;
    if(!plan||!control||!source||this.busy||s.busy||candidates.length!==3||!valid())return;
    const {signal}=control;
    const current=()=>!signal.aborted&&source===this.source&&source.environmentId===s.work.environmentId&&
      source.binding===JSON.stringify(s.work.executionBinding)&&parent===this.parent;
    if(!current())throw new Error(koEn('실행 환경을 다시 확인하세요','Check the execution environment'));
    this.busy=true;this.update();
    try{
      const {keep,change,idea,picks,directions}=plan;
      let reference;
      if(plan.engine){
        const url='/api/comfy/environments/'+encodeURIComponent(source.environmentId)+'/image/edit/sources';
        const data=await appRequest(url,{body:{imageDataUrl:await readMedia(file,signal),name:file.name.slice(0,120)},signal,fetcher:this.fetcher});
        const row=data.source||data;
        if(!current())return;
        if(!row.id||![row.width,row.height].every(n=>Number.isInteger(n)&&n>0)||row.width*row.height>67108864)
          throw new Error(koEn('참조 사진을 확인하세요','Check the reference picture'));
        reference={engine:plan.engine[0],sourceId:row.id,width:row.width,height:row.height,
          instructions:candidates.map((candidate,i)=>imageRemixInstruction({keep,change,direction:directions?.[i],idea,prompt:candidate.positivePrompt}))};
      }
      const work=s.work,previous=work.selectedId;
      await s.generate(()=>current()&&valid(),undefined,{parent,reference,runId:this.resultId,candidates,picks});
      if(work.selectedId!==previous||work.imageUncertain){this.invalidate();return true}
    }finally{if(!signal.aborted){this.busy=false;this.update()}}
  }
  parent='';
  private resultId='';
  apply(s:ImageSession,value:Candidate){
    if(!this.candidates.includes(value)||this.source?.environmentId!==s.work.environmentId||s.busy)return;
    this.undo??={prompt:s.draft.prompt,remix:s.work.remix};
    s.draft.prompt=value.positivePrompt.slice(0,262144);
    s.work.remix={appliedProof:{runId:this.resultId,candidateId:value.id}};
  }
  revert(s:ImageSession){
    if(!this.undo||s.busy)return;
    s.draft.prompt=this.undo.prompt;s.work.remix=this.undo.remix;this.undo=undefined;
  }
}
