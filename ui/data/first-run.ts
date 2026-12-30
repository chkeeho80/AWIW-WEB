import {appRequest} from '../../shared/app-request.js';
import {readEnvironments} from './comfy-environments.ts';

type Folder={path:string;count:number;loras?:number;partial?:boolean;registered?:boolean};
export type FoundFolder={app:string;root:string;models?:Folder;images?:Folder};
export type BringProgress={sourceId:string;kind:'models'|'gallery';status:string;phase?:string;indexed?:number;total?:number;discovered?:number;
  civitaiSync?:{enabled?:boolean;total?:number;quickChecked?:number;completed?:number}};
export type Engine={status:string;progress?:{mode?:string;receivedBytes?:number;totalBytes?:number}};
export type LocalAi={ready?:boolean;status?:string;preparation?:{status?:string;downloadedBytes?:number;totalBytes?:number}};
type Brain={kind?:string;connected?:string[];local?:{supported?:boolean;ready?:boolean;preparing?:boolean;missingBytes?:number}};
export type Step='assets'|'engine'|'civitai'|'ai';

const post=(url:string,body:object={})=>appRequest(url,{body,cache:'no-store'});
/** What the built-in ComfyUI's preparation is doing. */
export const isPreparing=(status='')=>status==='queued'||status==='running';
export const hasStopped=(status='')=>['failed','canceled','interrupted'].includes(status);

/** The welcome is shown once; without an answer Home opens as usual. */
export const firstRun=async():Promise<{firstRun:boolean;step?:Step|null}>=>{
  try{return await appRequest('/api/onboarding',{cache:'no-store'})}catch{return {firstRun:false}}
};
export const finishStep=(step:Step)=>post('/api/onboarding/progress',{step});
export const finishFirstRun=(outcome:'finished'|'skipped')=>post('/api/onboarding/complete',{outcome});

/** Everything the welcome asks the app. Reads stop when it is left; what the person started goes on. */
export const welcomeData=(signal:AbortSignal)=>{
  const read=(url:string)=>appRequest(url,{signal,cache:'no-store'});
  return {
    usualPlaces:async():Promise<FoundFolder[]>=>(await read('/api/asset-folders/discover')).items||[],
    inspectFolder:(path:string):Promise<FoundFolder>=>read('/api/asset-folders/inspect?'+new URLSearchParams({path})),
    /** Registers the folders and gives back the ids of the new sources. */
    async bring(models:string[],images:string[]):Promise<string[]>{
      // Kept first: with folders of the person's own the welcome only comes back for a step that is written down.
      await finishStep('assets').catch(()=>{});
      const replies=await Promise.all([models.length&&post('/api/model-sources/batch',{paths:models,autoSync:true}),images.length&&post('/api/gallery/sources/batch',{paths:images})]);
      // The built-in ComfyUI may be installed already, and it draws only with folders it was told about.
      if(models.length)await post('/api/comfy/setup/managed/link-models');
      return replies.flatMap(reply=>reply?reply.items||[]:[]).flatMap((row:{source?:{id?:string}})=>row.source?.id||[]);
    },
    bringing:async():Promise<BringProgress[]>=>(await read('/api/assets/progress')).items||[],
    engine:async():Promise<Engine|null>=>(await readEnvironments(signal)).builtin as Engine|null,
    engineSpace:async():Promise<number>=>(await read('/api/comfy/setup/managed')).requirements?.minimumFreeBytes||0,
    civitaiKey:():Promise<{configured?:boolean;source?:string}>=>read('/api/civitai/settings'),
    saveKey:(apiKey:string)=>post('/api/civitai/settings',{apiKey}),
    checkKey:():Promise<{username?:string}>=>post('/api/civitai/check'),
    brain:(refresh=false):Promise<Brain>=>read('/api/ai/brain'+(refresh?'?refresh=1':'')),
    localAi:async():Promise<LocalAi|null>=>(await read('/api/prompts/ai/status')).runtime||null,
    prepareLocalAi:()=>post('/api/prompts/ai/runtime/prepare'),
  };
};
export type WelcomeData=ReturnType<typeof welcomeData>;
