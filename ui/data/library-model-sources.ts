import {appRequest} from '../../shared/app-request.js';
import {environmentList} from './comfy-environments.ts';
import type {ModelSource} from './settings-types.ts';
import {readModelSources} from './download-settings.ts';

export type Source=ModelSource&{
  excluded?:string[];totalCount?:number;modelCount?:number;userPaused?:boolean;
  error?:string;watchError?:string;watching?:boolean;progress?:{status:string;total?:number;indexed?:number};
  civitaiAutoSync?:boolean;civitaiSync?:{enabled?:boolean;status?:string;completed?:number;total?:number;error?:string};
};
export type Inside={path:string;name:string;count:number;excluded:boolean};
export type Found={environmentId:string;path:string;label?:string;kind?:string;exists:boolean;registered:boolean};
const path=(id:string)=>'/api/model-sources/'+encodeURIComponent(id);
const write=<T>(url:string,body:object,method='POST'):Promise<T>=>appRequest(url,{body,method,cache:'no-store'});
export async function sources(signal:AbortSignal){
  const list:Source[]=await readModelSources(signal);
  return list.sort((a,b)=>(b.totalCount||0)-(a.totalCount||0)||a.name.localeCompare(b.name));
}
export const inside=(id:string,under:string,signal:AbortSignal):Promise<{folders?:Inside[]}> =>
  appRequest(path(id)+'/folders?'+new URLSearchParams({under}),{signal});
export const exclude=(id:string,folders:string[])=>write<Source>(path(id)+'/excluded',{folders},'PUT');
export function sourceAction(id:string,act:string){
  if(act==='remove-yes')return write(path(id),{},'DELETE');
  if(act==='auto-on'||act==='auto-off')return write('/api/civitai/source-sync/'+encodeURIComponent(id),{action:act==='auto-on'?'enable':'disable'});
  if(!['scan','pause','resume'].includes(act))throw new Error('Invalid source action');
  return write(path(id)+'/'+act,{});
}
export const registerSource=(folder:string)=>write<{items?:{status:string;error?:string|{message:string}}[]}>('/api/model-sources/batch',{paths:[folder],autoSync:true});
export const registerFound=(f:Found)=>write('/api/components/sources',{folders:[{path:f.path,...(f.kind?{kind:f.kind}:{})}],environmentId:f.environmentId});
async function connected(signal:AbortSignal){
  signal.throwIfAborted();
  return new Promise<string[]>((resolve,reject)=>{
    const cancel=()=>{off();reject(signal.reason);};
    const off=environmentList.subscribe(value=>{
      off();signal.removeEventListener('abort',cancel);
      if(value.error)reject(new Error(value.error.message));
      else resolve(value.items.map(e=>e.id));
    });
    signal.addEventListener('abort',cancel,{once:true});environmentList.refresh();
  });
}
export async function discover(signal:AbortSignal){
  const ids=await connected(signal),found=new Map<string,Found>();
  for(const environmentId of ids){
    signal.throwIfAborted();
    const data=await appRequest('/api/components/discovery?'+new URLSearchParams({environmentId}),{signal}).catch(()=>null);
    for(const f of (data?.folders||[]) as Found[]){
      const k=f.path.toLowerCase();
      if(f.exists&&!f.registered&&!found.has(k))found.set(k,{...f,environmentId});
    }
  }
  return {connected:!!ids.length,folders:[...found.values()]};
}
