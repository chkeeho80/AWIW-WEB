import {appRequest} from '../../shared/app-request.js';
import {collections,imagePath,type ImageDetail} from './library-media.ts';
export type Medium='video'|'audio';
type Settings={lyrics?:string;text?:string;lines?:{speaker?:string;text?:string}[];style?:string;instruction?:string;direction?:string;voice?:string;language?:string;seed?:number;model?:string;modelId?:string};
type Generation={settings?:Settings;referenceSource?:unknown;source?:unknown};
export type Timing={status:string;ready?:boolean;duration?:number;limit?:number;note?:string;lines?:{text:string;start:number;end:number}[]};
export type Track=Pick<ImageDetail,'id'|'name'|'file'|'favorite'|'availability'|'annotation'|'path'> & {
  title?:string;audioKind?:string;format?:string;size?:number;
  audio?:{duration?:number;title?:string;codec?:string;sampleRate?:number;channels?:number};
  audioCreation?:{model?:string;hook?:string;description?:string};
  width:number;height:number;modified:string;duration:number;sourceName?:string;folder?:string;
  relativePath?:string;thumbnailUrl?:string;videoUrl?:string;audioUrl?:string;hasAudio?:boolean;
};
export type TrackInfo=Track & ImageDetail & {
  /** The file is cut short or broken: only the record can be shown. */
  damaged?:boolean;
  metadata?:{music?:Generation;voice?:Generation;radio?:Generation;audio?:{title?:string}};
  videoGeneration?:{kind:string;settings?:{prompt?:string};environmentId?:string;promptId?:string;fileIndex?:number};
};
export const pickAll=()=>({view:'all',sourceId:'',folder:'',collectionId:'',label:'',sort:'recent',format:''});
export type PickState=ReturnType<typeof pickAll>;
const pickQuery = (p:PickState):Record<string,string> => ({ ...(p.view === 'favorite' ? { favorite: 'true' } : {}), ...(p.view === 'missing' ? { availability: 'missing' } : {}), ...(p.view === 'folder' ? { sourceId: p.sourceId, ...(p.folder ? { folder: p.folder } : {}) } : {}), ...(p.view === 'collection' ? { collectionId: p.collectionId } : {}), ...(p.sort !== 'recent' ? { sort: p.sort } : {}), ...(p.format ? { format: p.format } : {}) });
type Page={items:Track[];total:number};
type Folder={sourceId:string;folder:string;name:string;source:string;count:number};
const read=<T>(query:string,signal:AbortSignal):Promise<T>=>appRequest('/api/gallery/images?'+query,{signal,cache:'no-store'});
export const getTrack=async(id:string,signal:AbortSignal):Promise<TrackInfo>=>{
  const record=await appRequest(imagePath(id),{signal,cache:'no-store'});
  if(record.id!==id)throw new Error('Invalid media record');
  return record;
};
export const dropCollection=(id:string)=>appRequest('/api/gallery/collections/'+encodeURIComponent(id),{method:'DELETE',body:{}});
export async function filterInfo(media:Medium,signal:AbortSignal){
  const count=(extra='')=>read<Page&{folders?:Folder[]}>('mediaType='+media+'&limit=1'+extra,signal);
  const [all,fav,gone,shelves,sources]=await Promise.all([count(),count('&favorite=true'),count('&availability=missing'),collections(media,signal),
    appRequest('/api/gallery/sources?mediaType='+media,{signal})]);
  const names=new Map<string,string>(sources.items?.map((s:{id:string;name:string})=>[s.id,s.name]));
  const tops=new Map<string,Folder>();
  for(const f of all.folders||[]){
    const top=f.folder?.split(/[\\/]/)[0]||'',source=names.get(f.sourceId)||'';
    const key=f.sourceId+'|'+top;
    const row=tops.get(key)??{sourceId:f.sourceId,folder:top,name:top||source,source,count:0};
    row.count+=Number(f.count||0);tops.set(key,row);
  }
  return {total:all.total,favorite:fav.total,missing:gone.total,collections:shelves as Array<{name:string;id:string;count:number}>,
    folders:[...tops.values()].sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name))};
}

export async function tracks(media:Medium,pick:PickState,signal:AbortSignal,first:(page:Page)=>void,q=''){
  const options=pickQuery(pick),video=media==='video',limit=video?60:q?200:120;
  const page=(offset:number)=>read<Page>(new URLSearchParams(!video&&q?
    {mediaType:media,limit:String(limit),q,...options}:
    {mediaType:media,limit:String(limit),offset:String(offset),...options,...q?{q}:{}}).toString(),signal);
  const start=await page(0);
  signal.throwIfAborted();
  const items=start.items.slice();
  if(video&&!q)first(start);
  const end=Math.min(start.total,video?q?600:Infinity:q?200:6000),width=video&&!q?6:1;
  if(items.length)for(let i=limit;i<end;i+=limit*width){
    signal.throwIfAborted();
    const offsets=Array.from({length:width},(_,j)=>i+j*limit).filter(n=>n<end);
    const next=await Promise.all(offsets.map(page));
    signal.throwIfAborted();
    for(const result of next)items.push(...result.items);
    if(!video&&!next[0].items.length)break;
  }
  return {items,total:start.total};
}

// A filter change is a new baseline. Postpone a real update until playback or selection finishes.
export function watchTracks(media:Medium,signal:AbortSignal,current:()=>PickState,busy:()=>boolean,reload:()=>void){
  let last='',stamp='',pending=false,timer=0;
  async function tick(){
    if(signal.aborted)return;
    try{
      if(!document.hidden){
        const query=new URLSearchParams({mediaType:media,...pickQuery(current()),limit:'1',offset:'0'}).toString();
        const {items,total}=await read<Page>(query,signal);
        if(signal.aborted)return;
        const value=[total,items[0]?.id,items[0]?.modified].join('|');
        pending=query===last&&(pending||value!==stamp);last=query;stamp=value;
        if(pending&&!busy()){pending=false;reload();}
      }
    }catch{/* Transient offline state, try on next visible tick. */}
    if(!signal.aborted)timer=window.setTimeout(tick,5000);
  }
  timer=window.setTimeout(tick,0);
  signal.addEventListener('abort',()=>clearTimeout(timer),{once:true});
}
export const waveform=(id:string,signal:AbortSignal,bins=96):Promise<{peaks:number[];duration:number}>=>appRequest(imagePath(id)+'/waveform?bins='+bins,{signal,cache:'no-store'});
export const lyricTiming=(id:string,start:boolean,signal:AbortSignal):Promise<Timing>=>
  appRequest('/api/library/music/'+encodeURIComponent(id)+'/lyric-timing',{signal,method:start?'POST':'GET',cache:'no-store'});

// What a sound says: lyrics, the text read aloud, or the lines of a radio piece. Stage marks like [verse] are left out.
export function soundWords(detail:TrackInfo) {
  const m = detail?.metadata || {};
  return String(m.music?.settings?.lyrics || m.voice?.settings?.text || (m.radio?.settings?.lines || []).map(line => (line.speaker ? line.speaker + ' — ' : '') + (line.text || '')).join('\n') || '');
}
export const junk = /^(AWIW_)?[A-Za-z-]+(_[A-Za-z]+)?_?[0-9]+$/;
export const cap = (text:string) => text.replace(/\b[a-z]/g, m => m.toUpperCase());
// A sound is called by the title a person gave it, then a name that is not just a number, then the first line of its
// chorus or of what it says (the same name Create shows for a song), then the first words of its style.
export function soundLabel(item:Partial<Track>, said = '') {
  if (item.title) return item.title; if (item.audio?.title) return item.audio.title;
  const name = String(item.name || item.file || '').replace(/\s+-\s+[0-9a-f]{6,}.*$/i, '');
  if (!junk.test(name)) return name;
  const hook = String(item.audioCreation?.hook || '').trim(); if (hook) return hook.length > 48 ? hook.slice(0, 47) + '…' : hook;
  const head = String(item.audioCreation?.description || '').split(',')[0].trim();
  if (head) return cap(head); if (said) return said.length > 44 ? said.slice(0, 43) + '…' : said; return name;
}
