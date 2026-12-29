import {appRequest} from '../../shared/app-request.js';
import {imagePath} from './library-media.ts';

export type HomeKind='image'|'video'|'music'|'sfx'|'voice';
export type LyricLine={text:string;section?:string;start:number;end:number;words?:{text:string;start:number;end:number}[]};
export type Lyrics={timed?:boolean;lines:LyricLine[]};
/** One result in Home's sky: made on Home, or an asset from the library. */
export type SkyEntry={assetId:string;kind:HomeKind|'audio';idea:string;model:string;at:string;fromHome:boolean;name:string;lyrics?:Lyrics|null;
  /** A sound: what it says (its title, the line of a song people remember, or its first words), who speaks and how, and its length. */
  says?:string;by?:string;seconds?:number};
export type Writer={kind?:string;name?:string};
export type WriterOffer={token:string;medium?:string;reason?:string;recommended?:string;options:{id:string;kind:string;name?:string}[]};
export type HomeModel={id:string;name?:string;owned?:boolean;missingBytes?:number;license?:string};
export type EditField='shape'|'seconds'|'generateAudio'|'bpm'|'instruction';
export type EditValue=string|number|boolean|undefined;
export type Expression={field:string;value:string;alternative?:string;varied?:boolean};
/** What the server drafted from one sentence. Everything here goes back with the request to make it. */
export type Plan=Partial<Record<EditField,EditValue>>&{
  kind:HomeKind;model:string;prompt:string;instruction?:string;lyrics?:string;environment?:object|null;
  brain?:Writer;models?:HomeModel[];writerOffer?:WriterOffer;editedFields?:string[];editDefaults?:string[];
  editSuggestions?:Partial<Record<EditField,EditValue>>;expressionSuggestions?:Expression[];
  [receipt:`${string}Receipt`]:unknown;
};
export type HomeJob={
  id:string;kind:HomeKind;status:string;idea?:string;model?:string;prompt?:string;shape?:string;seconds?:number;error?:string;
  download?:{completedBytes:number;totalBytes:number}|null;progress?:{percent?:number|null}|null;
  result?:{assetId:string;kind?:HomeKind;url?:string;lyrics?:Lyrics|null};
  review?:{checks?:{topic:string;actual?:number}[]}|null;intent?:unknown;
};
type Row={title?:string;audioKind?:string;audioCreation?:{model?:string;hook?:string;description?:string};duration?:number;id:string;kind?:string;mediaType?:string;name?:string;file?:string;modified:string;availability?:string};

const home=(path:string,body?:object,signal?:AbortSignal)=>appRequest('/api/home/'+path,{body,signal,cache:'no-store'});
const images=(params:Record<string,string|number>,signal?:AbortSignal):Promise<{items?:Row[];total?:number}>=>
  appRequest(imagePath('').slice(0,-1)+'?'+new URLSearchParams(Object.entries(params).map(([k,v])=>[k,String(v)])),{signal,cache:'no-store'});

export const suggest=(body:object,signal:AbortSignal):Promise<Plan>=>home('suggest',body,signal);
export const create=(body:object):Promise<HomeJob>=>home('create',body);
export const stopMaking=()=>home('stop',{});
export const currentJob=async(signal:AbortSignal):Promise<HomeJob|null>=>(await home('job',undefined,signal)).job;

const present=(row?:Row)=>!row?.availability||row.availability==='available';
const SOUNDS:Record<string,SkyEntry['kind']>={music:'music',voice:'voice',radio:'voice'};
const mediaKind=(row:{kind?:string;mediaType?:string;audioKind?:string}):SkyEntry['kind']=>
  (row.kind==='image'?'image':SOUNDS[row.audioKind||'']||row.mediaType||row.kind||'image') as SkyEntry['kind'];
/** What the library knows of a sound; nothing for a picture. */
const soundOf=(row?:Row):Pick<SkyEntry,'says'|'by'|'seconds'>|undefined=>row?.audioCreation&&
  {says:row.title||row.audioCreation.hook?.replace(/[,،、]$/,''),by:[row.name,row.audioCreation.description].join(' '),seconds:row.duration};
const fromLibrary=(row:Row):SkyEntry=>({assetId:row.id,kind:mediaKind(row),idea:'',model:row.audioCreation?.model||'',at:row.modified,fromHome:false,name:row.name||row.file||'',...soundOf(row)});

/** The results of the sky, newest first: the library a page at a time until it runs out, with what Home made at its own date among them. */
export function skyPages(signal:AbortSignal){
  const PAGE=48,seen=new Set<string>();
  let offset=0,ended=false,reading=false,waiting:SkyEntry[]=[];
  const fresh=(id:string)=>!seen.has(id)&&!!seen.add(id);
  async function page(){
    const rows=(await images({limit:PAGE,offset},signal)).items||[];
    offset+=rows.length;ended=rows.length<PAGE;
    return rows;
  }
  /** A page of the library with what Home made in that time; what is older waits for its page. */
  function inOrder(rows:Row[]){
    const oldest=ended?-Infinity:Date.parse(rows[rows.length-1].modified),due=waiting.filter(entry=>Date.parse(entry.at)>=oldest);
    waiting=waiting.filter(entry=>!due.includes(entry));
    return [...due,...rows.filter(row=>present(row)&&fresh(row.id)).map(fromLibrary)].sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
  }
  return {
    async first(){
      const [made,rows]=await Promise.all([home('sky',undefined,signal).catch(()=>({})),page().catch(():Row[]=>{ended=true;return []})]);
      signal.throwIfAborted();
      const known=new Map(rows.map(row=>[row.id,row]));
      const mine=((made.items||[]) as (Omit<SkyEntry,'at'>&{createdAt:string})[]).filter(row=>fresh(row.assetId)&&present(known.get(row.assetId)));
      waiting=mine.map((row):SkyEntry=>({assetId:row.assetId,kind:mediaKind(row),idea:row.idea||'',model:row.model||'',at:row.createdAt,
          fromHome:true,name:known.get(row.assetId)?.name||'',lyrics:row.lyrics,...soundOf(known.get(row.assetId))}));
      return inOrder(rows);
    },
    async older(){
      if(ended||reading)return [];
      reading=true;
      try{return inOrder(await page())}
      catch{ended=true;return inOrder([])}
      finally{reading=false}
    },
    /** A result that just joined the sky: the library must not bring it in a second time. */
    joined:(id:string)=>fresh(id),
  };
}

/** A picture from the older part of the library, at random; nothing when there is hardly any library. */
export async function forgottenPicture(signal:AbortSignal):Promise<SkyEntry|undefined>{
  const total=Number((await images({limit:1,mediaType:'image'},signal)).total)||0;
  if(total<2)return;
  const from=Math.min(60,total-1),offset=from+Math.floor(Math.random()*(total-from));
  const row=(await images({limit:1,mediaType:'image',offset},signal)).items?.[0];
  return row&&fromLibrary(row);
}
