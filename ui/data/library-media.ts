import {koEn as L} from '../../shared/i18n.js';
import {readImage} from './comfy-workflow.ts';
import {memoryData} from './reminique.js';
import { appRequest } from '../../shared/app-request.js';
import { createLive, failureOf, isAbort, unread, type Reading } from './live.ts';

export const imagePath = (id: string) => '/api/gallery/images/' + encodeURIComponent(id);
/** Whether a library file is a picture, a video or a sound. */
export const mediaKind = async (id: string) => { const { mediaType } = await appRequest(imagePath(id)); return ['video', 'audio'].includes(mediaType) ? mediaType as 'video' | 'audio' : 'image'; };
export const thumbnail = (id: string) => imagePath(id) + '/thumbnail';
/** A still picture small enough for a screen, made as it is asked for: where it is shown large, but not opened. */
export const onScreen = (id: string) => imagePath(id) + '/screen';
export const original = (id: string) => imagePath(id) + '/file';

export type Collection = { id: string; name: string };
export async function collections(media: 'image' | 'video' | 'audio', signal: AbortSignal): Promise<Collection[]> {
  return (await appRequest('/api/gallery/collections?mediaType=' + media, { signal })).items ?? [];
}

export async function findImages(q: string, signal: AbortSignal): Promise<Set<string>> {
  const params = new URLSearchParams();
  if (q.startsWith('@')) {
    const list = await collections('image', signal);
    const name = q.slice(1).trim().toLocaleLowerCase();
    const found = list.find(c => c.name.toLocaleLowerCase() === name)
      ?? list.find(c => c.name.toLocaleLowerCase().includes(name));
    if (!found) return new Set();
    params.set('collectionId', found.id);
  } else if (q.startsWith('#')) params.set('tag', q.slice(1).trim());
  else params.set('q', q);
  const { ids } = await appRequest('/api/gallery/images?mediaType=image&only=ids&' + params, { signal });
  return new Set(ids);
}
/** Pictures made from words like these, or nothing when that can not be told now. */
export async function findByLikeWords(q: string, signal: AbortSignal): Promise<Set<string> | undefined> {
  for (let tries = 1; tries < 6 && !signal.aborted; tries += 1) {
    const { status, items } = await memoryData.find({ text: q }, signal);
    if (status === 'ready') return new Set<string>(items);
    await new Promise(done => setTimeout(done, tries * 700));
  }
  return undefined;
}
export type FoundMedia = { id: string; mediaType: 'image' | 'video' | 'audio'; file: string; name?: string; format?: string; width?: number; height?: number };
/** The first few pictures, videos and sounds that fit the words. */
export async function findAnyMedia(q: string, signal: AbortSignal): Promise<FoundMedia[]> {
  return (await appRequest('/api/gallery/images?' + new URLSearchParams({ mediaType: 'all', limit: '8', q }), { signal })).items;
}
export async function readBitmap(id:string, full:boolean, signal:AbortSignal) {
  const response = await fetch(thumbnail(id), { signal });
  if (!response.ok) throw new Error(String(response.status));
  const blob = await response.blob();
  return createImageBitmap(blob,full?undefined:{resizeHeight:168,resizeQuality:'medium'});
}

interface Metadata {
  workflow?:{extra?:{awiw_composer?:unknown}}; promptGraph?:unknown;
  references?:Reference[];
  /** `gathered`: the wording is the pieces found in its workflow, not word for word what was used. */
  positive?:string; gathered?:boolean; negative?:string; tags?:string[];
  parameters?:Array<{label:string;value:string|number}>;
}
export interface ImageDetail {
  id:string; file:string; name:string; path?:string; size?:number; format?:string;
  favorite?:boolean; availability?:string; previewUrl?:string; hasWorkflow?:boolean;
  generationReferences?:Reference[]; relations?:Relation[]; modelLinksRevision?:string|number;
  summary?:{hasWorkflow?:boolean};
  metadata?:Metadata; originalMetadata?:Metadata; blend?:{name:string;share:number}[];
  annotation?:Metadata & {notes?:string};
  collections?:Array<string|Collection>;
}

export async function pictureRecord(id:string):Promise<ImageDetail> {
  const result=await readImage(id);
  if(result.id!==id)throw new Error('Invalid image record');
  return result as unknown as ImageDetail;
}

export const changePicture=(id:string,action:'favorite'|'annotation'|'collections',body:object)=>
  appRequest(imagePath(id)+'/'+action,{body});

/** The whole list to write for what this window put in and took out (before → after): another window or an AI may have
 * changed the picture's tags or collections since this window read them. */
export async function listNow(id:string,list:'tags'|'collections',before:string[],after:string[]){
  const now:ImageDetail=await appRequest(imagePath(id),{cache:'no-store'});
  const there=list==='tags'?now.annotation?.tags||[]:(now.collections||[]).map(c=>typeof c==='string'?c:c.id);
  if(there.join('\n')===before.join('\n'))return after;
  return [...new Set([...there.filter(x=>after.includes(x)||!before.includes(x)),...after.filter(x=>!before.includes(x))])];
}

export async function createShelf(name:string) {
  const made=await appRequest('/api/gallery/collections',{body:{name}});
  return made.id || made.collection?.id;
}

type Reference = {name:string;kind?:string;air?:string;url?:string;versionId?:number;modelId?:number;hash?:string;hashes?:unknown[]};
type Remote={modelId:number;versionId:number;name:string;version?:string;baseModel?:string;creator?:string|{username?:string};previewUrl?:string;basis?:string};
export type Relation={
  reference:Reference; referenceKey?:string;canLink?:boolean;userLink?:unknown;
  candidates?:Array<{id:string;name:string;confidence?:string;basis?:string;offer?:boolean}>;
  localAnswers?:Array<{choice:string;modelId:string}>;
  remote?:Remote;
  filenameLookup?:{status:string;proposal?:Remote;confirmed?:boolean};
};
export type ModelSummary={
  metadataSummary?:{title?:string;baseModel?:string;creator?:string};
  displayName?:string; base?:string; hasPreview?:boolean; previewRevision?:string; remotePreview?:string;
  civitai?:{version?:{name?:string;modelId?:number;id?:number}};
};
export const modelRecord=(id:string,signal:AbortSignal):Promise<ModelSummary> =>
  appRequest('/api/models/'+encodeURIComponent(id),{signal});
export const modelPreview=(id:string,revision:string|null='')=>'/api/models/'+encodeURIComponent(id)+'/preview'+(revision===null?'':'?v='+encodeURIComponent(revision));

export type LinkEdit = {action:'resolve'}|{action:'lookup'}|
  {action:'unlink';referenceKey:string}|{action:'link';referenceKey:string;versionId:number;fileId?:number}|
  {action:'answer';referenceKey:string;choice:'clear'|'refused'|'confirmed';modelId?:string};

export async function editModelLink(d:ImageDetail,edit:LinkEdit):Promise<ImageDetail>{
  const {action,...values}=edit;
  const suffix=action==='resolve'?'resolve':action==='link'||action==='unlink'?'model-links':'model-lookup';
  const body=action==='resolve'?{}:action==='lookup'?{force:false}:action==='answer'?values:
    {referenceKey:edit.referenceKey,modelLinksRevision:d.modelLinksRevision,
      ...action==='link'?{versionId:edit.versionId,fileId:edit.fileId}:{}};
  const result=await appRequest(imagePath(d.id)+'/'+suffix,{method:action==='unlink'?'DELETE':'POST',body,cache:'no-store'});
  if(result.id!==d.id)throw new Error('Invalid image record');
  return result;
}

export const batch=(body:{ids:string[]}&({action:'favorite';favorite:boolean}|{action:'collection';collectionId:string;mode:'add'|'remove'}),fetcher?:typeof fetch)=>
  appRequest('/api/gallery/batch',{body,fetcher,cache:'no-store'});

export class Shelves {
  private reading?:Promise<Collection[]>;
  private version=0;
  private signal:AbortSignal;
  private update:()=>void;
  items?:Collection[];
  constructor(signal:AbortSignal,update:()=>void){this.signal=signal;this.update=update;}
  read=async(refresh=false)=>{
    if(!refresh&&this.items)return this.items;
    if(!this.reading||refresh){
      const version=++this.version;
      this.reading=collections('image',this.signal).then(list=>{
        if(version===this.version&&!this.signal.aborted){this.items=list;this.update();}
        return list;
      }).finally(()=>{if(version===this.version)this.reading=undefined;});
    }
    return this.reading;
  };
  add=async(name:string):Promise<string>=>{
    const created=await createShelf(name),list=await this.read(true);
    const id=created||list.find(s=>s.name===name)?.id;
    if(!id)throw new Error(L('컬렉션을 찾지 못했어요','Collection not found'));
    return id;
  };
}

export async function removeMissing(id:string,kind:'model'|'image'='image'){
  const path=kind==='model'?'/api/models/'+encodeURIComponent(id):imagePath(id);
  const result=await appRequest(path+'/record',{method:'DELETE',body:{},cache:'no-store'});
  if(result?.removed!==true||result.id!==id)throw new Error(L('서버가 기록 삭제를 확인하지 못했습니다.','The server did not confirm record removal.'));
}
export type RecentMedia = { id: string; mediaType: 'image' | 'video'; name?: string; file?: string; width?: number; height?: number; duration?: number };
type RecentPage = { items: RecentMedia[]; next: number | null };
/** Pictures and videos of the library, newest first, from `offset` on; `next` is where to go on, null at the end. */
export async function recentMedia(offset: number, signal: AbortSignal): Promise<RecentPage> {
  const limit = 80, answer: { items: (RecentMedia & { mediaType: string; availability?: string })[]; total: number } = await appRequest('/api/gallery/images?' + new URLSearchParams({ mediaType: 'all', sort: 'recent', limit: String(limit), offset: String(offset) }), { signal });
  const items = answer.items.filter(item => (item.mediaType === 'image' || item.mediaType === 'video') && item.availability !== 'missing');
  return { items: items as RecentMedia[], next: answer.items.length < limit || offset + limit >= answer.total ? null : offset + limit };
}
/** The newest of them, asked again while a screen watches: what is made meanwhile (a picture made 4K, a job that ended) joins by itself. */
export const newestMedia = createLive<Reading<RecentPage>>({ initial: unread(), delay: () => 10000, pauseWhenHidden: true, read: async (current, signal) => {
  try { return { data: await recentMedia(0, signal), error: null }; }
  catch (error) { if (isAbort(error)) throw error; return { ...current, error: failureOf(error) }; }
} });
