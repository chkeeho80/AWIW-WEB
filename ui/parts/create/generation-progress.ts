import {html} from 'lit';
import {koEn} from '../../../shared/i18n.js';
import '../progress/progress.ts';

type Translate=(key:string)=>string;
type Measure={value?:number|null;max?:number|null;percent?:number|null;elapsedMs?:number|null};
type ImageJob={status:string;startedAt?:string;createdAt?:string;finishedAt?:string;stage?:{id?:string};
  progress?:{node?:Measure;status?:string}};
const imageStages:Record<string,string>={
  preparing:'stagePreparing',loading:'stageLoading',encoding:'stageEncoding','preparing-sampling':'stagePreparingSampling',
  sampling:'stageSampling',decoding:'stageDecoding',upscaling:'stageUpscalingGeneric',saving:'stageSaving',finishing:'stageFinishing'
};

export function jobLabel(status:string,tr:Translate){
  switch(status){
    case 'pending':return tr('queued');
    case 'preparing':return koEn('준비 중','Preparing');
    case 'stopping':case 'canceling':return koEn('중단 중','Stopping');
    case 'interrupted':case 'disconnected':return koEn('연결 확인 필요','Check connection');
    case 'exporting':return koEn('내보내는 중','Exporting');
    case 'queued':case 'running':case 'failed':case 'canceled':case 'complete':return tr(status);
    default:return koEn('상태 확인 중','Checking status');
  }
}

/** Minutes and seconds a job has taken; nothing when that is not known. */
export function timeSpent(ms?:number|null){
  if(typeof ms!=='number'||!Number.isFinite(ms)||ms<0)return '';
  const seconds=Math.floor(ms/1000);
  return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
}

export function generationProgress(heading:string,{value,max,percent,elapsedMs}:Measure,detail?:string){
  const steps=typeof value==='number'&&Number.isFinite(value)&&value>=0&&typeof max==='number'&&Number.isFinite(max)&&max>0
    ? {n:Math.min(value,max),total:max}:null;
  // A job without steps may still say how far it is as a whole.
  const share=!steps&&typeof percent==='number'&&Number.isFinite(percent)?Math.floor(Math.min(100,Math.max(0,percent))):null;
  const count=[timeSpent(elapsedMs),
    steps?steps.n+' / '+steps.total+' · '+Math.floor(100*steps.n/steps.total)+'%':share===null?'':share+'%',detail].filter(Boolean).join(' · ');
  return html`<awiw-progress .heading=${heading} .barLabel=${heading} .count=${count}
    .value=${steps?.n??share??0} .max=${steps?.total??(share===null?0:100)}></awiw-progress>`;
}

export function imageProgress(job:ImageJob,tr:Translate){
  const running=job.status==='running',offline=running&&job.progress?.status==='disconnected';
  const stage=running&&!offline?job.stage?.id:'';
  // The picture is made; its model file is read once for the name Civitai knows it by.
  const reading=stage==='saving'&&(job.progress?.node?.max??0)>1;
  const heading=reading?tr('stageReading'):stage&&Object.hasOwn(imageStages,stage)?tr(imageStages[stage]):jobLabel(offline?'disconnected':job.status,tr);
  const start=Date.parse(job.startedAt||job.createdAt||'');
  const end=['complete','canceled','failed','interrupted'].includes(job.status)?Date.parse(job.finishedAt||''):Date.now();
  const node=running&&!offline&&(!stage||stage==='sampling'||stage==='upscaling'||reading)?job.progress?.node:null;
  return generationProgress(heading,{...node,elapsedMs:end-start});
}
