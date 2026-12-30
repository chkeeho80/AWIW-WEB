import {appRequest} from '../../shared/app-request.js';

export type Source={
  id:string;name:string;path:string;status?:string;count:number;paused?:boolean;watchEnabled?:boolean;
  watchError?:string;error?:string;progress?:unknown;sharedProgress?:unknown;
};
export type Scan={
  status:string;phase?:string;error?:string;discovered:number;indexed:number;total?:number|null;
  thumbnails?:{total:number;completed:number;failed:number;skipped:number};
};
export type Issue={sourceId:string;file?:string;stage:string;reasonCode:string};
export type Missing={id:string;file:string;path?:string;relativePath?:string;folder?:string;availability?:string};
export type FolderTask='pause'|'scan'|'resume'|'watch'|'remove-yes';

const sources='/api/gallery/sources';
/** All of them, a page at a time: the window removes what it lists. */
async function everyMissing(query:string,read:<T>(path:string)=>Promise<T>){
  const items:Missing[]=[];
  for(;;){
    const page=await read<{items:Missing[];total:number}>('/api/gallery/images?'+query+'&availability=missing&limit=120&offset='+items.length);
    items.push(...page.items);
    if(!page.items.length||!(items.length<page.total))return {items,total:page.total};
  }
}
export async function readSources(media:'image'|'audio'|'video',signal:AbortSignal,lost:boolean,issues:boolean){
  const read=<T>(path:string):Promise<T>=>appRequest(path,{signal,cache:'no-store'});
  const query='mediaType='+media;
  const [group,total,missing,failed]=await Promise.all([
    read<{items:Source[]}>(sources+'?'+query),
    read<{items:Source[]}>(sources).catch(()=>null),
    lost?everyMissing(query,read).catch(()=>null):null,
    issues?read<{items:Issue[]}>('/api/gallery/preparation/issues?'+query+'&offset=0&limit=200').catch(()=>null):null
  ]);
  return {group:group.items||[],total:total?.items,missing,failed:failed?.items};
}

/** Folders of pictures that cannot be reached now (a drive that is off): their pictures are left out until they are back. */
export async function lostFolders(signal:AbortSignal):Promise<string[]>{
  const {items}:{items?:Source[]}=await appRequest(sources+'?mediaType=image',{signal,cache:'no-store'});
  return (items||[]).filter(s=>s.status==='error').map(s=>s.name||s.path);
}

export async function registerFolder(path:string){
  const answer=await appRequest(sources+'/batch',{body:{paths:[path]},cache:'no-store'});
  const item=answer.items?.[0];
  if(!item||item.status==='error')throw new Error(item?.error?.message||item?.error||'Folder registration failed');
  return item.scanStarted!==false;
}

export function changeSource(source:Source,task:FolderTask){
  const path=sources+'/'+encodeURIComponent(source.id);
  if(task==='remove-yes')return appRequest(path,{method:'DELETE',body:{},cache:'no-store'});
  return appRequest(path+'/'+task,{body:task==='watch'?{enabled:!source.watchEnabled}:{},cache:'no-store'});
}
