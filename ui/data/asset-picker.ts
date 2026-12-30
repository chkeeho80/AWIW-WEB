import {appRequest} from '../../shared/app-request.js';
import {characterStandsInLibrary} from '../../shared/character-studio-state.js';
import {batch,imagePath} from './library-media.ts';

export type Media='image'|'video'|'audio';
export type Asset={
  id:string; mediaType:Media; availability:string; file?:string; name?:string; format?:string;
  thumbnailUrl?:string; previewUrl?:string; width?:number; height?:number; favorite?:boolean;
  title?:string; audio?:{title?:string}; audioCreation?:{hook?:string;description?:string};
  sourceName?:string; folder?:string; modified?:string; hasWorkflow?:boolean; hasPromptGraph?:boolean;
  summary?:{baseModel?:string;modelName?:string;hasWorkflow?:boolean;hasPromptGraph?:boolean};
  metadata?:{workflow?:unknown;promptGraph?:unknown};
  duration?:number; audioKind?:string;
  /** A thing of a Director film: the library's own when it has an asset, else a file only that film keeps. */
  film?:{id:string;fileId?:string;assetId?:string;title:string;mode?:string;kind:string;also:string[]};
};
export type Scope={kind:'all'|'favorite'|'recent'|'character'|'model'|'folder'|'sound'|'film';label?:string;sourceId?:string;folder?:string;family?:string;characterId?:string;value?:string};
type Source={id:string;name?:string;path:string;count:number};
type Folder={sourceId:string;folder:string;count:number};
export type Branch={sourceId:string;name:string;path:string;count:number;children:Branch[]};
type Family={label:string;value:string;count:number};
type Photo={assetId?:string}|null;
type Person={id:string;name?:string;canonicalId?:string;canvasId?:string;deletedAt?:string;covers?:Photo[];references?:Record<string,Photo>;referenceHistory?:Record<string,Photo[]>;candidates?:Photo[]};
export type Rail={sources?:Source[];folders?:Folder[];characters?:{id:string;name:string;ids:string[]}[];families?:Family[];total?:number;favorites?:number;
  sounds?:{value:string;count:number}[];films?:{id:string;name:string;used:number}[]};
export type Fetcher=typeof fetch;
type FilmPage={total:number;canvases?:Rail['films'];items?:{canvasId:string;title?:string;kind:string;fileId?:string;assetId?:string;size?:[number,number];seconds?:number;mode?:string;alsoIn?:{id:string;name:string}[]}[]};
type Page={items:Asset[];total:number;favorites?:number;folders?:Folder[]};

const MAX_BYTES = 10 * 1024 * 1024;
const formats = new Set(['png', 'jpg', 'jpeg', 'webp', 'avif']);
const mediaTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/avif']);
export const safeThumb = (value?:string) => typeof value === 'string' && /^\/api\/(?:gallery\/images\/[\w-]+|canvas\/boards\/[\w-]+\/files\/[\w-]+)\/thumbnail(?:\?v=[\w-]+)?$/.test(value) ? value : '';
const assetFormats = { image:formats, video:new Set(['mp4','webm','mov','m4v','mkv','avi']), audio:new Set(['wav','mp3','flac','ogg','oga','opus','m4a','aac']) };
export const supportedAsset = (item:Asset|undefined, kind:Media):item is Asset => !!item && (!!item.film || typeof item.id === 'string' && /^[\w-]+$/.test(item.id) && item.mediaType === kind && item.availability === 'available'
  && assetFormats[kind]?.has(String(item.format || item.file?.split('.').at(-1) || '').toLowerCase().replace(/^\./, '')));
function checkFile(file:File,tr:(key:string)=>string){
  const type=file.type.toLowerCase(),ext=file.name.split('.').at(-1)?.toLowerCase()||'';
  if(type?!mediaTypes.has(type):!formats.has(ext))throw new Error(tr('fileType'));
  if(!Number.isSafeInteger(file.size)||file.size>MAX_BYTES)throw new Error(tr('fileSize'));
  if(file.size<=0)throw new Error(tr('fileEmpty'));
  return type||'image/'+(ext==='jpg'?'jpeg':ext);
}
export async function readFile(file:File,reader:FileReader,tr:(key:string)=>string){
  const type=checkFile(file,tr);
  const data=await new Promise<string|ArrayBuffer|null>((resolve,reject)=>{
    reader.onload=()=>resolve(reader.result);
    reader.onerror=()=>reject(new Error(tr('fileRead')));
    reader.onabort=()=>reject(new DOMException('Read cancelled','AbortError'));
    reader.readAsDataURL(file);
  });
      const match = typeof data === 'string' && data.match(/^data:([^;,]*);base64,([A-Za-z0-9+/]+={0,2})$/);
      if (!match || match[2].length % 4 !== 0 || match[2].length > Math.ceil(MAX_BYTES / 3) * 4 || (match[1] && match[1] !== 'application/octet-stream' && match[1] !== type)) throw new Error(tr('fileRead'));
  if(atob(match[2]).length!==file.size)throw new Error(tr('fileRead'));
  return {imageDataUrl:'data:'+type+';base64,'+match[2],name:file.name||'Image.png'};
}

export function folderTree(rail:Rail,locale:string){
  const roots=new Map<string,Branch>(),paths=new Map<Branch,string>(),branches=new Map<Branch,Map<string,Branch>>();
  for(const s of rail.sources||[]){
    const root={sourceId:s.id,name:s.name||s.path,path:'',count:s.count,children:[]};
    roots.set(s.id,root);
    paths.set(root,s.path||'');
  }
  for(const f of rail.folders||[]){
    const root=roots.get(f.sourceId);
    if(!root||!f.folder)continue;
    let node:Branch=root;
    const base=paths.get(node)||'',sep=/^(?:[A-Za-z]:[\\/]|\\\\)/.test(base)?'\\':'/';
    for(const name of f.folder.split(sep)){
      let byName=branches.get(node);
      if(!byName)branches.set(node,byName=new Map());
      let child:Branch|undefined=byName.get(name);
      if(!child){
        const path=node.path?node.path+sep+name:name;
        child={sourceId:f.sourceId,path,name,count:0,children:[]};
        node.children.push(child);
        paths.set(child,base+(base.endsWith(sep)?'':sep)+path);
        byName.set(name,child);
      }
      child.count+=Math.max(0,Number(f.count)||0);
      node=child;
    }
  }
  const {compare}=new Intl.Collator(locale||'en',{numeric:true,sensitivity:'base'});
  function sort(a:Branch,b:Branch){
    const x=paths.get(a)||a.sourceId,y=paths.get(b)||b.sourceId;
    return compare(a.name,b.name)||compare(x,y)||x.localeCompare(y,'en',{sensitivity:'variant'});
  }
  for(const b of branches.keys())b.children.sort(sort);
  return [...roots.values()].sort(sort);
}

const recentKey=(media:Media)=>'awiw.assetPicker.recent.'+media;
export function recent(media:Media):Asset[]{
  try{
    const rows=JSON.parse(localStorage.getItem(recentKey(media))||'[]');
    return Array.isArray(rows)?rows.filter(r=>supportedAsset(r,media)).slice(0,40):[];
  }catch{return [];}
}
export function remember(media:Media,chosen:Asset[]){
  const own=chosen.filter(r=>!r.film),ids=new Set(own.map(r=>r.id));
  const list=[...own.reverse(),...recent(media).filter(r=>!ids.has(r.id))];
  try{localStorage.setItem(recentKey(media),JSON.stringify(list.slice(0,40)));}catch{/* Storage is optional. */}
}
/** `films`: Director's films are offered too, and work kept in sections of its own. */
export function catalogue(media:Media,fetcher?:Fetcher,films=false){
  const get=<T>(url:string,signal:AbortSignal,fallback?:string):Promise<T>=>appRequest(url,{fetcher,signal,fallback});
  const optional=<T>(url:string,signal:AbortSignal)=>get<T>(url,signal).catch(()=>null);
  const filmUrl=(query:Record<string,string>)=>'/api/canvas/library/find?'+new URLSearchParams({media,...query});
  /** What the films use now, not their earlier takes: each with its card's name, its kind and the other films that use it too. */
  async function filmPage(id:string,q:string,offset:number,signal:AbortSignal,failure:string){
    const data=await get<FilmPage>(filmUrl({q,offset:String(offset),limit:'24',...(id?{canvas:id}:{})}),signal,failure),rows=data.items||[],next=offset+rows.length;
    const items=rows.map(({canvasId,title='',kind,fileId,assetId,size,seconds,mode,alsoIn=[]}):Asset=>({
      id:assetId||canvasId+'/'+fileId,mediaType:media,availability:'available',duration:seconds,width:size?.[0],height:size?.[1],
      thumbnailUrl:media==='audio'?'':fileId?`/api/canvas/boards/${canvasId}/files/${fileId}/thumbnail`:`/api/gallery/images/${assetId}/thumbnail`,
      film:{id:canvasId,fileId,assetId,title,mode,kind,also:alsoIn.map(row=>row.name)}}));
    return {items,total:data.total||0,next:rows.length&&next<data.total?next:0,counts:data.canvases?{films:data.canvases}:{} as Rail};
  }
  async function rail(signal:AbortSignal,unnamed:string):Promise<Rail>{
    const [sources,facets,people,counts,made]=await Promise.all([
      optional<{items:Source[]}>('/api/gallery/sources?mediaType='+media,signal),
      optional<{families:Family[];audioKinds?:Rail['sounds']}>('/api/gallery/facets?mediaType='+media,signal),
      media==='image'?optional<{state:{items:Person[]}}>('/api/character-studio/collection',signal):null,
      optional<Page>('/api/gallery/images?mediaType='+media+'&limit=1&offset=0&characterScope=all',signal),
      films?optional<FilmPage>(filmUrl({limit:'0'}),signal):null
    ]);
    const characters=(people?.state?.items||[]).filter(p=>p&&!p.deletedAt&&characterStandsInLibrary(p)).map(p=>{
      const photos=[...p.covers||[],...Object.values(p.references||{}),...Object.values(p.referenceHistory||{}).flat(),...p.candidates||[]];
      const ids=photos.map(i=>i?.assetId).filter((id):id is string=>typeof id==='string'&&/^[\w-]+$/.test(id));
      return {id:p.id,name:p.name||unnamed,ids:[...new Set(ids)]};
    }).filter(p=>p.ids.length);
    return {characters,sources:sources?.items?.filter(s=>s.count>0)||[],families:facets?.families||[],sounds:media==='audio'?facets?.audioKinds:undefined,films:made?.canvases,
      ...(counts&&Number.isSafeInteger(counts.total)?{total:counts.total,favorites:counts.favorites}:{}),
      ...(Array.isArray(counts?.folders)?{folders:counts.folders}:{})};
  }
  /** Those deleted since they were chosen are left out. */
  const stillThere=async(rows:Asset[],signal:AbortSignal)=>(await Promise.all(rows.map(row=>get<Asset>(imagePath(row.id),signal).then(now=>now.availability==='missing'?null:row,
    error=>(error as {status?:number}).status===404?null:row)))).filter((row):row is Asset=>!!row);
  async function page(scope:Scope,query:string,flow:string,sort:string,offset:number,nav:Rail,signal:AbortSignal,failure:string){
    const q=query.trim();
    if(scope.kind==='recent'||scope.kind==='character'){
      const ids=nav.characters?.find(p=>p.id===scope.characterId)?.ids||[];
      const rows=scope.kind==='recent'?await stillThere(recent(media),signal):(await Promise.all(ids.map(id=>optional<Asset>(imagePath(id),signal))))
        .filter((i):i is Asset=>!!i&&supportedAsset(i,media)).sort((a,b)=>sort==='name'?String(a.file).localeCompare(String(b.file)):
          (sort==='oldest'?1:-1)*String(a.modified).localeCompare(String(b.modified)));
      const items=rows.filter(i=>{
        const has=!!(i.hasWorkflow??i.summary?.hasWorkflow??i.metadata?.workflow)||!!(i.hasPromptGraph??i.summary?.hasPromptGraph??i.metadata?.promptGraph);
        return (!q||(i.file||i.name||'').toLowerCase().includes(q.toLowerCase()))&&(flow==='all'||has===(flow==='present'));
      });
      return {items,total:items.length,next:0,counts:{} as Rail};
    }
    if(scope.kind==='film')return filmPage(scope.value||'',q,offset,signal,failure);
    const params=new URLSearchParams({mediaType:media,limit:'24',offset:String(offset),sort,q,characterScope:'all'});
    if(scope.kind==='favorite')params.set('favorite','true');
    if(scope.kind==='folder'){
      params.set('sourceId',scope.sourceId||'');
      if(scope.folder)params.set('folder',scope.folder);
    }
    if(scope.kind==='model')params.set('modelFamily',scope.family||'');
    if(scope.kind==='sound')params.set('audioKind',scope.value||'');
    if(flow!=='all')params.set('workflow',flow==='present'?'any':flow);
    const data=await get<Page>('/api/gallery/images?'+params,signal,failure);
    if(!Array.isArray(data?.items)||!Number.isSafeInteger(data.total)||data.total<0)throw new Error(failure);
    const counts:Rail={};
    if(scope.kind==='all'&&!q){
      if(flow==='all'){counts.total=data.total;counts.favorites=data.favorites;}
      if(Array.isArray(data.folders)&&!nav.folders)counts.folders=data.folders;
    }
    const next=offset+data.items.length;
    return {items:data.items.filter(i=>supportedAsset(i,media)),total:data.total,next:next>offset&&next<data.total?next:0,counts};
  }
  return {page,rail,favorite:(id:string,favorite:boolean)=>batch({ids:[id],action:'favorite',favorite},fetcher)};
}
