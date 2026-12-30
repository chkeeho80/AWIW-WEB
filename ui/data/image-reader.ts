import {appRequest} from '../../shared/app-request.js';
import {koEn} from '../../shared/i18n.js';

export type Run={id:string;status:string;phase?:string;error?:string;analysis?:{prompt?:string};candidates?:{id:string;title:string;positivePrompt:string}[]};
type State={models?:{id:string;available?:boolean;canAnalyze?:boolean}[];analysisModelId?:string;brain?:{kind:string;name:string}|null};
export function imageReader(fetcher:typeof fetch,signal:AbortSignal,remember:(id:string)=>void){
  const request=(url:string,body?:object)=>appRequest(url,{body,signal,fetcher,isCurrent:()=>!signal.aborted});
  const finish=async(reply:{run:Run}|Run,follow?:(run:Run)=>void)=>{
    let run='run' in reply?reply.run:reply;
    remember(run.id);
    while(['running','queued','canceling'].includes(run.status)){
      await new Promise(resolve=>setTimeout(resolve,900));
      signal.throwIfAborted();
      const row=await request('/api/image/remix/runs/'+encodeURIComponent(run.id));
      const next=row.run||row;
      if(next.id!==run.id)throw Error(koEn('다른 작업의 응답이에요','Unexpected image analysis'));
      run=next;follow?.(run);
    }
    remember('');
    if(run.status!=='complete')throw new Error(run.error||koEn('그림을 다 읽지 못했어요. 다시 해 주세요.','The picture was not read. Please try again.'));
    return run;
  };

  const status=(env:string):Promise<State>=>request('/api/image/remix/status?environmentId='+encodeURIComponent(env));
  function analysisModel({models,analysisModelId}:State){
    const model=models?.find(row=>row.id===analysisModelId&&row.available&&row.canAnalyze);
    if(!model)throw Error(koEn('이미지 분석 모델을 확인하세요','Check the image model'));
    return model.id;
  }
  async function analyze(environmentId:string,sourceId:string,locale:string,modelId:string){
    const result=await finish(await request('/api/image/remix/analyze',{environmentId,sourceId,modelId,locale}));
    signal.throwIfAborted();
    return result;
  }
  return {request,finish,status,analysisModel,analyze};
}
export function stopReading(fetcher:typeof fetch,id:string){
  if(id)void appRequest('/api/image/remix/runs/'+encodeURIComponent(id)+'/cancel',{body:{},fetcher}).catch(()=>{});
}
