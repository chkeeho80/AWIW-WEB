import {appRequest} from '../../shared/app-request.js';
import {koEn} from '../../shared/i18n.js';
import { resolveComposerLoraAsset, verifiedLora, presentationFromAsset, findModelAsset, loraSearch } from '../../shared/composer-lora-assets.js';
type LoraAsset={id:string;fileRevision:string;file:string;base?:string};

export function createLoraSource(owner:()=>object, environment:()=>string, models:()=>string[],signal:AbortSignal,fetcher:typeof fetch=(...args)=>fetch(...args)){
  function request(url:string,body?:unknown){
    const current=owner();
    return appRequest(url,{body,signal,fetcher,isCurrent:()=>!signal.aborted&&current===owner()});
  }
  return {signal,environment,
  async resolve(name:string){
    const current=owner(),env=environment();
    const result=await resolveComposerLoraAsset({name,environmentId:env,fetcher,signal});
    return owner()===current&&environment()===env&&!signal.aborted?result:null;
  },
  async baseModel(){
    const names=models();
    const asset=await findModelAsset(names,(url:string)=>request(url));
    // The library's own family name, which the LoRA list is asked by; Civitai writes the same family differently.
    return asset?{...presentationFromAsset(asset),base:asset.base as string}:undefined;
  },
  async loraPage(word:string,base:string,offset:number,signal:AbortSignal){
    const work=owner();
    const data=await appRequest(loraSearch(word,base,offset,120),{signal,fetcher,isCurrent:()=>work===owner()&&!signal.aborted});
    const items:LoraAsset[]=data.items.filter((a:LoraAsset)=>a.id&&a.fileRevision);
    return {total:Number(data.total)||0,items:items.map(asset=>({asset,...presentationFromAsset(asset)})),next:offset+data.items.length<Number(data.total)&&data.items.length?offset+data.items.length:0};
  },
  async transferLora(asset:LoraAsset){
    const env=environment();
    const mapping=await request('/api/comfy/environments/'+encodeURIComponent(env)+'/lora-transfer',{modelId:asset.id,fileRevision:asset.fileRevision});
    if(environment()!==env||!verifiedLora(mapping,asset,env))throw new Error(koEn('ComfyUI에서 동일한 로컬 LoRA 파일을 확인하지 못했어요. 환경을 새로고침하고 다시 시도하세요.','ComfyUI could not verify this exact local LoRA. Refresh the environment and try again.'));
    return {name:String(mapping.lora.name),details:presentationFromAsset(asset,{trainedWords:mapping.lora.trainedWords})};
  },
  };
}

/** The same source asked for a model whose name and family are known already. */
export const forModel=(source:ReturnType<typeof createLoraSource>,model?:{name:string;family?:string}|null)=>model?.family?
  {...source,baseModel:async()=>({modelId:'',previewUrl:'',version:'',triggerWords:[] as string[],displayName:model.name,base:model.family!})}:source;
