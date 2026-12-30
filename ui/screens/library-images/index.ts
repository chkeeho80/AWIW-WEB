import type {FolderContext} from '../../parts/library/folders.ts';
import {libraryScreen} from '../../parts/library/screen.ts';
import { ImageLibrary } from './table.ts';

type Reference={assetId:string; name:string};
export interface ImageContext extends FolderContext {
  door?:{want?:string;open?:(id:string)=>void;close?:()=>void;closed?:()=>void};
  openStudio?:(value:{imageIds:string[];source:'gallery';positive?:string;negative?:string})=>unknown;
  openMotion?:(value:Reference&{mediaType:'image';asset:unknown})=>unknown;
  imageGenerationSettings:(record:unknown)=>unknown;
  openImageSettings?:(value:Reference&{generation:{kind:'image';version:1;settings:unknown}})=>unknown;
  openWorkflow?:(value:{name:string;workflow:unknown;format:'comfy-ui'|'comfy-api';source:{type:'gallery';id:string}})=>unknown;
  openMetadataWorkflow?:(value:unknown)=>unknown;
  openModel?:(id:string)=>void;
  previewUrl:(url:unknown)=>string;
  openImage?:(value:Reference)=>unknown;
  openFix?:(value:Reference)=>unknown;
  openPromptReference?:(value:Reference)=>unknown;
  openVideo?:(value:Reference)=>unknown;
  openCreate(): void;
  openReminique(request:{id?:string;signal:AbortSignal}):void;
  memoryIcon?():unknown;
}

export type ImageActions=ImageContext&{remember:()=>void;show:(id:string)=>void};

const {mount,unmount}=libraryScreen(ImageLibrary);
export {mount,unmount};
