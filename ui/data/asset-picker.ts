import {appRequest} from '../../shared/app-request.js';
import {batch,imagePath} from './library-media.ts';

export type Media='image'|'video'|'audio';
export type Asset={
  id:string; mediaType:Media; availability:string; file?:string; name?:string; format?:string;
  thumbnailUrl?:string; previewUrl?:string; width?:number; height?:number; favorite?:boolean;
  title?:string; audio?:{title?:string}; audioCreation?:{hook?:string;description?:string};
  sourceName?:string; folder?:string; modified?:string; hasWorkflow?:boolean; hasPromptGraph?:boolean;
  summary?:{baseModel?:string;modelName?:string;hasWorkflow?:boolean;hasPromptGraph?:boolean};
  metadata?:{workflow?:unknown;promptGraph?:unknown};
};
export type Scope={kind:'all'|'favorite'|'recent'|'character'|'model'|'folder';label?:string;sourceId?:string;folder?:string;family?:string;characterId?:string};
type Source={id:string;name?:string;path:string;count:number};
type Folder={sourceId:string;folder:string;count:number};
export type Branch={sourceId:string;name:string;path:string;count:number;children:Branch[]};
type Family={label:string;value:string;count:number};
type Photo={assetId?:string}|null;
type Person={id:string;name?:string;canonicalId?:string;deletedAt?:string;covers?:Photo[];references?:Record<string,Photo>;referenceHistory?:Record<string,Photo[]>;candidates?:Photo[]};
export type Rail={sources?:Source[];folders?:Folder[];characters?:{id:string;name:string;ids:string[]}[];families?:Family[];total?:number;favorites?:number};
export type Fetcher=typeof fetch;
type Page={items:Asset[];total:number;favorites?:number;folders?:Folder[]};

const MAX_BYTES = 10 * 1024 * 1024;
const formats = new Set(['png', 'jpg', 'jpeg', 'webp', 'avif']);
const mediaTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/avif']);
export const safeThumb = (value?:string) => typeof value === 'string' && /^\/api\/gallery\/images\/[\w-]+\/thumbnail(?:\?v=[\w-]+)?$/.test(value) ? value : '';
const assetFormats = { image:formats, video:new Set(['mp4','webm','mov','m4v','mkv','avi']), audio:new Set(['wav','mp3','flac','ogg','oga','opus','m4a','aac']) };
export const supportedAsset = (item:Asset|undefined, kind:Media):item is Asset => !!item && typeof item.id === 'string' && /^[\w-]+$/.test(item.id) && item.mediaType === kind && item.availability === 'available'
  && assetFormats[kind]?.has(String(item.format || item.file?.split('.').at(-1) || '').toLowerCase().replace(/^\./, ''));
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
  const ids=new Set(chosen.map(r=>r.id));
  const list=[...chosen.slice().reverse(),...recent(media).filter(r=>!ids.has(r.id))];
  try{localStorage.setItem(recentKey(media),JSON.stringify(list.slice(0,40)));}catch{/* Storage is optional. */}
}
export function catalogue(media:Media,fetcher?:Fetcher){
  const get=<T>(url:string,signal:AbortSignal,fallback?:string):Promise<T>=>appRequest(url,{fetcher,signal,fallback});
  const optional=<T>(url:string,signal:AbortSignal)=>get<T>(url,signal).catch(()=>null);
  async function rail(signal:AbortSignal,unnamed:string):Promise<Rail>{
    const [sources,facets,people,counts]=await Promise.all([
      optional<{items:Source[]}>('/api/gallery/sources',signal),
      optional<{families:Family[]}>('/api/gallery/facets?mediaType='+media,signal),
      media==='image'?optional<{state:{items:Person[]}}>('/api/character-studio/collection',signal):null,
      optional<Page>('/api/gallery/images?mediaType='+media+'&limit=1&offset=0&characterScope=all',signal)
    ]);
    const characters=(people?.state?.items||[]).filter(p=>p&&!p.deletedAt&&p.canonicalId).map(p=>{
      const photos=[...p.covers||[],...Object.values(p.references||{}),...Object.values(p.referenceHistory||{}).flat(),...p.candidates||[]];
      const ids=photos.map(i=>i?.assetId).filter((id):id is string=>typeof id==='string'&&/^[\w-]+$/.test(id));
      return {id:p.id,name:p.name||unnamed,ids:[...new Set(ids)]};
    }).filter(p=>p.ids.length);
    return {characters,sources:sources?.items?.filter(s=>s.count>0)||[],families:facets?.families||[],
      ...(counts&&Number.isSafeInteger(counts.total)?{total:counts.total,favorites:counts.favorites}:{}),
      ...(Array.isArray(counts?.folders)?{folders:counts.folders}:{})};
  }
  async function page(scope:Scope,query:string,flow:string,sort:string,offset:number,nav:Rail,signal:AbortSignal,failure:string){
    const q=query.trim();
    if(scope.kind==='recent'||scope.kind==='character'){
      const ids=nav.characters?.find(p=>p.id===scope.characterId)?.ids||[];
      const rows=scope.kind==='recent'?recent(media):(await Promise.all(ids.map(id=>optional<Asset>(imagePath(id),signal))))
        .filter((i):i is Asset=>!!i&&supportedAsset(i,media)).sort((a,b)=>sort==='name'?String(a.file).localeCompare(String(b.file)):
          (sort==='oldest'?1:-1)*String(a.modified).localeCompare(String(b.modified)));
      const items=rows.filter(i=>{
        const has=!!(i.hasWorkflow??i.summary?.hasWorkflow??i.metadata?.workflow)||!!(i.hasPromptGraph??i.summary?.hasPromptGraph??i.metadata?.promptGraph);
        return (!q||(i.file||i.name||'').toLowerCase().includes(q.toLowerCase()))&&(flow==='all'||has===(flow==='present'));
      });
      return {items,total:items.length,next:0,counts:{} as Rail};
    }
    const params=new URLSearchParams({mediaType:media,limit:'24',offset:String(offset),sort,q,characterScope:'all'});
    if(scope.kind==='favorite')params.set('favorite','true');
    if(scope.kind==='folder'){
      params.set('sourceId',scope.sourceId||'');
      if(scope.folder)params.set('folder',scope.folder);
    }
    if(scope.kind==='model')params.set('modelFamily',scope.family||'');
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
