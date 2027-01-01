import { keepChoice } from '../../shared/app-choices.js';
import {appRequest} from '../../shared/app-request.js';

export type Item={kind:'image'|'model';assetId:string;name:string;file?:string;path?:string;thumbnailUrl?:string};
export type Destination={sourceId:string;relativePath:string};
// A place that loses the file when it is deleted.
export type Use={assetId:string;kind:'canvas'|'post'|'character'|'video'|'music';id:string;name:string};
export type Review={
  id:string;nonce:string;warnings?:string[];uses?:Use[];usesComplete?:boolean;
  items?:Array<{assetId:string;name?:string;file?:string;files?:Array<{from?:string;path?:string;to?:string;destination?:string}>}>;
};
type Report={assetId?:string;id?:string;name?:string;error?:string;status:string};
export type Outcome={status:string;error?:string;items?:Report[];results?:Report[]};
export type Action='move'|'recycle'|'permanent';
export function distinct(items:Item[]){
  const seen=new Set<string>();
  return items.filter(i=>{
    const key=i.kind+':'+i.assetId;
    if(!i.assetId||seen.has(key))return false;
    seen.add(key);return true;
  });
}
export async function destinations(kind:Item['kind'],place:Destination,signal:AbortSignal):Promise<Destination&{
  sources?:Array<{id:string;name?:string;path:string}>;folders?:Array<{name:string;relativePath:string}>;
}>{
  const params=new URLSearchParams({kind,...(place.sourceId?place:{})});
  return appRequest('/api/asset-moves/destinations?'+params,{signal,cache:'no-store'});
}
const operation=(action:Action)=>action==='move'?'/api/asset-moves/':'/api/asset-deletions/';
export async function reviewFiles(action:Action,values:Item[],destination:Destination,deleteMetadata:boolean):Promise<Review>{
  const items=values.map(({kind,assetId})=>({kind,assetId}));
  const body={items,...(action==='move'?{destination}:{deleteMetadata})};
  const {review}=await appRequest(operation(action)+'review',{body,cache:'no-store'});
  if(!review?.id||!review.nonce)throw new Error('Invalid review');
  return review;
}
export async function applyFiles(action:Action,review:Review):Promise<{outcome:Outcome;ids:string[]}>{
  const body={reviewId:review.id,nonce:review.nonce,...(action==='move'?{}:{mode:action})};
  const data=await appRequest(operation(action)+'apply',{body,cache:'no-store'});
  const ids=(data.assets||[data.asset]).filter(Boolean).map((a:Report)=>a.id||a.assetId).filter(Boolean);
  return {outcome:data.operation,ids};
}
const key='awiw.assetDelete.records';
export function deleteRecords(value?:boolean){
  try{
    if(value===undefined)return localStorage.getItem(key)!=='0';
    keepChoice(localStorage,key,value?'1':'0');
  }catch{ /* Storage may be disabled. */ }
  return value??true;
}
