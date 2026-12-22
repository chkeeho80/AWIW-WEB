import {appRequest} from '../../shared/app-request.js';
import {readEnvironments} from './comfy-environments.ts';
import type {HomeModel,Plan} from './home.ts';

type Folder={path:string;count:number;loras?:number;partial?:boolean;registered?:boolean};
export type FoundFolder={app:string;root:string;models?:Folder;images?:Folder};
export type BringProgress={sourceId:string;kind:'models'|'gallery';status:string;phase?:string;indexed?:number;total?:number;discovered?:number;
  civitaiSync?:{enabled?:boolean;total?:number;quickChecked?:number;completed?:number}};
export type Engine={status:string;progress?:{mode?:string;receivedBytes?:number;totalBytes?:number}};
export type LocalAi={ready?:boolean;status?:string;preparation?:{status?:string;downloadedBytes?:number;totalBytes?:number}};
type Brain={kind?:string;connected?:string[];local?:{supported?:boolean;ready?:boolean;preparing?:boolean;missingBytes?:number}};
export type PictureJob={id:string;model:string;status:string;error?:string;download?:{completedBytes?:number;totalBytes?:number};progress?:{percent?:number};
  image?:{url?:string;assetId?:string;assetUrl?:string};review?:object;intent?:unknown};
export type PictureState={environment?:object|null;items?:HomeModel[];job?:PictureJob|null};
export type PicturePlan=Omit<Plan,'kind'>&{items?:HomeModel[];reason?:string};
export type Step='assets'|'engine'|'civitai'|'ai'|'picture';

const post=(url:string,body:object={})=>appRequest(url,{body,cache:'no-store'});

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
    /** Opens the folder window of this PC; nothing when it was closed without a choice. */
    async pickFolder():Promise<FoundFolder|null>{
      const {path}=await appRequest('/api/directories/pick',{body:{},signal})||{};
      return path?read('/api/asset-folders/inspect?'+new URLSearchParams({path})):null;
    },
    /** Registers the folders and gives back the ids of the new sources. */
    async bring(models:string[],images:string[]):Promise<string[]>{
      const replies=await Promise.all([models.length&&post('/api/model-sources/batch',{paths:models,autoSync:true}),images.length&&post('/api/gallery/sources/batch',{paths:images})]);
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
    picture:():Promise<PictureState>=>read('/api/first-picture'),
    pictureJob:async():Promise<PictureJob|null>=>(await read('/api/first-picture/job')).job,
    suggestPicture:(body:object):Promise<PicturePlan>=>appRequest('/api/first-picture/suggest',{body,signal,cache:'no-store'}),
    createPicture:(body:object):Promise<PictureJob>=>post('/api/first-picture/create',body),
  };
};
export type WelcomeData=ReturnType<typeof welcomeData>;
