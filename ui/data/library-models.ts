import {appRequest} from '../../shared/app-request.js';
import type {CivitaiVersion,CivitaiMedia} from './civitai-types.ts';

export type Remote=CivitaiVersion&{images?:CivitaiMedia[];type?:string};
export type Model={
  id:string;name:string;file:string;path?:string;family:string;sizeBytes:number;kind?:string;
  entryType?:string;componentKind?:string;availability:string;browseGroup:string;
  capabilities?:{fileActions?:boolean};remoteOnly?:boolean;remoteMedia?:{posterUrl?:string};
  triggerWords?:string[];hasPreview?:boolean;hashStatus?:string;base?:string;
  civitai?:{version?:CivitaiVersion;status?:string};civitaiStrength?:{value:number;samples:number};
  metadataSummary?:{title?:string;version?:string;source?:string};
};
export type Note={memo:string;strength?:number|null};
export type Classification={mode:string;revision:string;purposes?:string[];selectedPurposes?:string[];browseGroup:string};
export type Pairs={models?:Pick<Model,'id'|'availability'>[];families?:string[]};
type Related={items?:{id:string}[];total?:number};
const asset=(id:string)=>'/api/model-assets/'+encodeURIComponent(id);
const model=(id:string)=>'/api/models/'+encodeURIComponent(id);
const request=<T>(path:string,signal?:AbortSignal,method='GET',body?:object,keepalive=false):Promise<T>=>
  appRequest(path,{signal,cache:'no-store',method,body,keepalive});

export async function catalog(signal:AbortSignal){
  const page=(offset:number)=>request<{items:Model[];total?:number;refreshing?:boolean}>('/api/model-assets?limit=120&offset='+offset,signal);
  const first=await page(0),items=first.items;
  if(items.length===120){
    let offset=120;
    const pending=[];
    for(;offset<(first.total||0);offset+=120)pending.push(page(offset));
    for(const answer of await Promise.all(pending))items.push(...answer.items);
    while(items.length>=offset){
      const next=await page(offset);
      items.push(...next.items);offset+=120;
      if(next.items.length<120)break;
    }
  }
  return {items,refreshing:first.refreshing===true};
}
export const related=(id:string,s:AbortSignal)=>request<Related>(model(id)+'/related-images?limit=60',s);
export const note=(id:string,s:AbortSignal)=>request<Note>(asset(id)+'/note',s);
export const saveNote=(id:string,body:Note)=>request(asset(id)+'/note',undefined,'PUT',body,true);
export const classification=(id:string,s:AbortSignal)=>request<Classification>(asset(id)+'/classification',s);
export const classify=(id:string,body:Pick<Classification,'mode'|'revision'|'purposes'>)=>request(asset(id)+'/classification',undefined,'PUT',body);
export const goesWith=(id:string,s:AbortSignal)=>request<Pairs>('/api/components/works-with?'+new URLSearchParams({id}),s);
export async function readModel(id:string,s:AbortSignal):Promise<Model>{
  const value=await request<Model|{item:Model}>(asset(id),s);
  return 'item' in value?value.item:value;
}
export async function refreshModel(m:Model,kind:'sync'|'hash',s:AbortSignal){
  const delay=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
  if(kind==='hash'){
    await request(model(m.id)+'/hash',s,'POST',{});
    for(let i=0;i<600&&!s.aborted;i++){
      await delay(2000);Object.assign(m,await readModel(m.id,s));
      if(['ready','error','failed'].includes(m.hashStatus||''))break;
    }
  }else{
    const job=await request<{id:string}>('/api/civitai/sync',s,'POST',{ids:[m.id]});
    for(let i=0;i<300&&!s.aborted;i++){
      await delay(1500);
      const {status}=await request<{status:string}>('/api/civitai/jobs/'+encodeURIComponent(job.id),s);
      if(!['queued','running'].includes(status))break;
    }
    Object.assign(m,await readModel(m.id,s));
  }
}
