// Making a picture larger with the engine (backend/image-enlarge.mjs), for Library and Edit alike.
import {appRequest} from '../../shared/app-request.js';
import {DEFAULT_WAY} from '../../shared/image-enlarge.js';
import {t,koEn as L} from '../../shared/i18n.js';

export type Way={id:string;name:string;available:boolean;reason?:string};
type EnlargeJob={id:string;status:'working'|'saving'|'complete'|'failed'|'stopped';target:'2x'|'4k';way:string;assetId?:string;
  result?:{assetId:string;width:number;height:number};error?:{code:string|null;message:string}};
const route='/api/image-postprocessing/enlarge';
export const enlargeWays=async(signal:AbortSignal,environmentId=''):Promise<Way[]>=>
  (await appRequest(route+(environmentId?'?environmentId='+encodeURIComponent(environmentId):''),{signal})).items;
/** The choices of a word menu; the first is the one the app takes by itself. */
export const wayOptions=(ways:Way[])=>ways.map(({id,name,available,reason})=>({id,label:name,disabled:!available,detail:available?'':reason,
  note:id===DEFAULT_WAY?L('기본','Default') as string:''}));

export async function startEnlarge(body:object):Promise<EnlargeJob>{return (await appRequest(route,{body,fallback:t('imagePostprocessing.error')})).job}
export const stopEnlarge=(id:string)=>appRequest(route+'/'+id+'/stop',{body:{}});
/** Follows one to its end, wherever the person goes on this page meanwhile; it throws what went wrong. Stopped: null. */
export async function finishEnlarge(job:EnlargeJob,signal?:AbortSignal){
  while(job.status==='working'||job.status==='saving'){
    await new Promise(done=>setTimeout(done,600));
    signal?.throwIfAborted();
    job=(await appRequest(route+'/'+job.id,{signal,cache:'no-store'})).job;
  }
  if(job.status==='failed')throw Object.assign(new Error(job.error?.message),{code:job.error?.code});
  return job.status==='complete'?job.result!:null;
}
