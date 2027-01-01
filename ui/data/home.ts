import {appRequest} from '../../shared/app-request.js';
import {imagePath} from './library-media.ts';

export type HomeKind='image'|'video'|'music'|'sfx'|'voice';
export type LyricLine={text:string;section?:string;start:number;end:number;words?:{text:string;start:number;end:number}[]};
export type Lyrics={timed?:boolean;lines:LyricLine[]};
/** One result in Home's sky: made on Home, or an asset from the library. */
export type SkyEntry={assetId:string;kind:HomeKind|'audio';idea:string;model:string;at:string;fromHome:boolean;name:string;lyrics?:Lyrics|null;
  /** A sound: what it says (its title, the line of a song people remember, or its first words), who speaks and how, and its length. */
  says?:string;by?:string;seconds?:number};
export type Writer={kind?:string;name?:string;writerReason?:string};
/** Who shall write this draft: asked when they want to be asked, or when the one they chose cannot. */
export type WriterOffer={token:string;medium?:string;reason?:'choose'|'unavailable';options:{id:string;kind:'local'|'paid'|'original'}[]};
export type Shape='landscape'|'portrait'|'square';
export type HomeModel={id:string;name?:string;owned?:boolean;missingBytes?:number;license?:string};
export type EditField='shape'|'seconds'|'generateAudio'|'bpm'|'instruction';
export type EditValue=string|number|boolean|undefined;
/** What the server drafted from one sentence. Everything here goes back with the request to make it. */
export type Plan=Partial<Record<EditField,EditValue>>&{
  kind:HomeKind;model:string;prompt:string;instruction?:string;lyrics?:string;environment?:object|null;
  brain?:Writer;models?:HomeModel[];writerOffer?:WriterOffer;
};
export type HomeJob={
  id:string;kind:HomeKind;status:string;idea?:string;model?:string;prompt?:string;shape?:string;seconds?:number;error?:string;
  download?:{completedBytes:number;totalBytes:number}|null;progress?:{percent?:number|null;stage?:string|null;node?:{percent?:number|null}|null}|null;
  result?:{assetId:string;kind?:HomeKind;url?:string;lyrics?:Lyrics|null};
  /** Where the result is not what was asked for. */
  differs?:{size?:{asked:[number,number];made:[number,number]};seconds?:{asked:number;made:number}}|null;
};
type Row={title?:string;audioKind?:string;audioCreation?:{model?:string;hook?:string;description?:string};duration?:number;id:string;kind?:string;mediaType?:string;name?:string;file?:string;modified:string;availability?:string};

const home=(path:string,body?:object,signal?:AbortSignal)=>appRequest('/api/home/'+path,{body,signal,cache:'no-store'});
const images=(params:Record<string,string|number>,signal?:AbortSignal):Promise<{items?:Row[];total?:number}>=>
  appRequest(imagePath('').slice(0,-1)+'?'+new URLSearchParams(Object.entries(params).map(([k,v])=>[k,String(v)])),{signal,cache:'no-store'});

export const suggest=(body:object,signal:AbortSignal):Promise<Plan>=>home('suggest',body,signal);
export const create=(body:object):Promise<HomeJob>=>home('create',body);
export type WriterMode='auto'|'device'|'ask';
/** Who writes Home's drafts. */
export const readWriter=(signal?:AbortSignal):Promise<{mode:WriterMode}>=>home('writer',undefined,signal);
export const saveWriter=(mode:WriterMode):Promise<{mode:WriterMode}>=>home('writer',{mode});
export const stopMaking=()=>home('stop',{});
export const currentJob=async(signal:AbortSignal):Promise<HomeJob|null>=>(await home('job',undefined,signal)).job;

const SOUNDS:Record<string,SkyEntry['kind']>={music:'music',voice:'voice',radio:'voice'};
const mediaKind=(row:{kind?:string;mediaType?:string;audioKind?:string}):SkyEntry['kind']=>
  (row.kind==='image'?'image':SOUNDS[row.audioKind||'']||row.mediaType||row.kind||'image') as SkyEntry['kind'];
/** What the library knows of a sound; nothing for a picture. */
const soundOf=(row?:Row):Pick<SkyEntry,'says'|'by'|'seconds'>|undefined=>row?.audioCreation&&
  {says:row.title||row.audioCreation.hook?.replace(/[,،、]$/,''),by:[row.name,row.audioCreation.description].join(' '),seconds:row.duration};
const fromLibrary=(row:Row):SkyEntry=>({assetId:row.id,kind:mediaKind(row),idea:'',model:row.audioCreation?.model||'',at:row.modified,fromHome:false,name:row.name||row.file||'',...soundOf(row)});

/** What Home remembers of a result it made: the sentence, the model and the lyrics. */
type Made=Pick<SkyEntry,'assetId'|'idea'|'model'|'lyrics'>;
/** The results of the sky, newest first, a page of the library at a time from anywhere in it. `place` counts from the newest. */
export function skyPages(signal:AbortSignal){
  const made=new Map<string,Made>();
  let remembered:Promise<void>|undefined;
  return {
    size:48,
    async read(page:number):Promise<{entries:(SkyEntry&{place:number})[];total:number}>{
      remembered??=home('sky',undefined,signal).then(({items=[]}:{items?:Made[]})=>{for(const item of items)if(!made.has(item.assetId))made.set(item.assetId,item);}).catch(()=>{});
      const offset=page*this.size,[{items=[],total=0}]=await Promise.all([images({limit:this.size,offset,availability:'available'},signal),remembered]);
      return {total,entries:items.map((row,i)=>{
        const entry=fromLibrary(row),mine=made.get(row.id);
        return {...entry,...mine&&{idea:mine.idea||'',model:mine.model||entry.model,lyrics:mine.lyrics,fromHome:true},place:offset+i};
      })};
    },
    /** A result that just joined the sky, so that it is known again when its page is read later. */
    joined(entry:Made){made.set(entry.assetId,entry);},
  };
}
/** Every day with results and how many it has, newest first. */
export const skyDays=async(signal:AbortSignal):Promise<[day:string,count:number][]>=>(await appRequest('/api/gallery/days',{signal,cache:'no-store'})).days;

/** What was being written on Home and the kind chosen for it: there again after leaving the page, for as long as the window is open. */
const WRITING='awiw.home.writing';
export function writing():{idea:string;kind:string}{
  try{const {idea,kind}=JSON.parse(sessionStorage.getItem(WRITING)||'{}');return {idea:typeof idea==='string'?idea.slice(0,600):'',kind:typeof kind==='string'?kind:'auto'};}catch{return {idea:'',kind:'auto'};}
}
export function keepWriting(idea:string,kind:string){try{sessionStorage.setItem(WRITING,JSON.stringify({idea,kind}));}catch{ /* This browser keeps nothing. */ }}
// The year the galaxy of every work last rose by itself.
const RISEN='awiw.home.risen';
export const risenIn=()=>{try{return Number(localStorage.getItem(RISEN));}catch{return 0;}};
export const rose=(year:number)=>{try{localStorage.setItem(RISEN,String(year));}catch{/* It may rise again on the next visit. */}};

/** A picture from the older part of the library, at random; nothing when there is hardly any library. */
export async function forgottenPicture(signal:AbortSignal):Promise<SkyEntry|undefined>{
  const total=Number((await images({limit:1,mediaType:'image'},signal)).total)||0;
  if(total<2)return;
  const from=Math.min(60,total-1),offset=from+Math.floor(Math.random()*(total-from));
  const row=(await images({limit:1,mediaType:'image',offset},signal)).items?.[0];
  return row&&fromLibrary(row);
}
