import { memoryData } from './reminique.js';
import { newComposerEnvironment } from '../../shared/composer-execution-environment.js';
import { watchSuggestions, pairText, pairEnabled, setPairEnabled, pairVisible } from '../../shared/image-pair.js';
import type { Draft } from './create-image.ts';
import {readEnvironments} from './comfy-environments.ts';

export type Recommendation = {
  settings:Draft;environment:{environmentId:string;executionBinding?:object};title?:string;
  promptAtClick?:string;signal?:AbortSignal;approval?:unknown;
};
/** One earlier work: a picture that came of like words, and what it was made with. `count` pictures came of the same text and models. */
export type Earlier={id:string;at:number;count:number;base:string;loras:string[];steps?:string;cfg?:string;sampler?:string;ready:boolean;byName:boolean;missing:string[]};
/** What an earlier picture was made with, for the draft: everything but the words, the size and the seed. */
export type UsedSettings=Pick<Draft,'recipeId'|'modelName'|'clipName1'|'clipName2'|'vaeName'|'loras'>&{generation:Omit<Draft['generation'],'seed'>};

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
