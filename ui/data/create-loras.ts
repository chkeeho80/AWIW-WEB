import {appRequest} from '../../shared/app-request.js';
import { resolveComposerLoraAsset, verifiedLora, presentationFromAsset, findModelAsset, loraSearch } from '../../shared/composer-lora-assets.js';
type LoraAsset={id:string;fileRevision:string;file:string;base?:string};

export function createLoraSource(owner:()=>object, environment:()=>string, models:()=>string[],fetcher:typeof fetch,signal:AbortSignal, unavailable:string){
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
    return asset?presentationFromAsset(asset):undefined;
  },
  async loraPage(word:string,base:string,offset:number,signal:AbortSignal){
    const work=owner();
    const data=await appRequest(loraSearch(word,base,offset,36),{signal,fetcher,isCurrent:()=>work===owner()&&!signal.aborted});
    const items:LoraAsset[]=data.items.filter((a:LoraAsset)=>a.id&&a.fileRevision);
    return {items:items.map(asset=>({asset,...presentationFromAsset(asset)})),next:offset+data.items.length<Number(data.total)&&data.items.length?offset+data.items.length:0};
  },
  async transferLora(asset:LoraAsset){
    const env=environment();
    const mapping=await request('/api/comfy/environments/'+encodeURIComponent(env)+'/lora-transfer',{modelId:asset.id,fileRevision:asset.fileRevision});
    if(environment()!==env||!verifiedLora(mapping,asset,env))throw new Error(unavailable);
    return {name:String(mapping.lora.name),details:presentationFromAsset(asset,{trainedWords:mapping.lora.trainedWords})};
  },
  };
}
