import {t} from '../../shared/i18n.js';
import '../../shared/locales/library-canvas.js';
import {appRequest} from '../../shared/app-request.js';
import {thumbnail,original} from './library-media.ts';

export const tr=(key:string,values?:Record<string,unknown>)=>t('libraryFilm.'+key,values);
export type FilmItem={
  media:string; title?:string; name?:string; kind?:string; role?:string; seconds?:number;
  assetId?:string; fileId?:string; nodeId?:string; promptId?:string; index?:number;
  /** One of several things of the same card: a body beside the face, a try the card does not show. */
  part?:string;
  alsoIn?:{name?:string}[];
};
export type Board={
  id:string;name:string;createdAt:string;updatedAt:string;ratio?:string;cover?:FilmItem;
  kinds?:Record<string,number>;used:number;discarded:number;
};
export type Work={environmentId?:string;items?:FilmItem[];screening?:{
  ratio?:string;film?:{nodeId:string;parts?:string[]};made?:Record<string,FilmItem[]>
}};
export type Take='used'|'discarded';
type OriginFile={id:string;mediaType?:string;name?:string;file?:string;duration?:number};

async function api<T>(path:string,signal:AbortSignal):Promise<T>{
  const body=await appRequest(path,{signal,fallback:tr('failed')});
  return body.data??body;
}
export async function boards(signal:AbortSignal){
  const [list,origins]=await Promise.all([
    api<{canvases?:Board[]}>('/api/canvas/library',signal),
    api<{sections?:Record<string,number>}>('/api/gallery/origins?mediaType=all',signal).catch(()=>null)
  ]);
  return {list:list.canvases??[],sections:origins?.sections??{}};
}
export function production(id:string,state:Take,signal:AbortSignal){
  return api<Work>('/api/canvas/library/'+encodeURIComponent(id)+'?state='+state,signal);
}
export async function section(origin:string,offset:number,signal:AbortSignal){
  const args=new URLSearchParams({mediaType:'all',origin,sort:'recent',offset:String(offset),limit:'60'});
  const data=await api<{items?:OriginFile[];total?:number}>('/api/gallery/images?'+args,signal);
  const items=(data.items??[]).map(item=>({assetId:item.id,media:item.mediaType||'image',title:item.name||item.file||'',seconds:item.duration}));
  return {items,total:data.total??0};
}
export const source=(item:FilmItem,board:string,environmentId='')=>item.assetId
  ? {thumb:thumbnail(item.assetId),file:original(item.assetId)}
    : item?.fileId ? { thumb: `/api/canvas/boards/${encodeURIComponent(board)}/files/${encodeURIComponent(item.fileId)}/thumbnail`, file: `/api/canvas/boards/${encodeURIComponent(board)}/files/${encodeURIComponent(item.fileId)}` }
    : item?.promptId ? { thumb: `/api/canvas/boards/${encodeURIComponent(board)}/outputs/${encodeURIComponent(item.promptId)}/${encodeURIComponent(String(item.index))}/thumbnail`, file: `/api/comfy/environments/${encodeURIComponent(environmentId)}/output?promptId=${encodeURIComponent(item.promptId)}&index=${encodeURIComponent(String(item.index))}` } : { thumb: '', file: '' };
