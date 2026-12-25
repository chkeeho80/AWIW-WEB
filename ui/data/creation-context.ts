import {relativeOutputFolder} from '../../shared/composer-prompt-tools.js';

// The image writer accepts an explicit root. Voice represents it as the default folder.
export function outputSubfolder(kind:'image'|'music'|'voice'|'video',root:string,chosen:string){
  const folder=relativeOutputFolder(root,chosen);
  if(folder!=='.')return folder;
  return kind==='image'?'.':kind==='voice'?'':null;
}

type PictureRow={id:string;name:string;mediaType?:string;availability?:string;width:number;height:number};
export async function recentPictures(request:(url:string)=>Promise<{items?:PictureRow[]}>,favorite=false){
  const list=await request('/api/gallery/images?limit=40&mediaType=image'+(favorite?'&favorite=true':''));
  return (list.items||[]).filter(row=>/^[\w-]+$/.test(row.id)&&row.availability!=='missing'&&row.width>0&&row.height>0&&row.mediaType!=='video'&&row.mediaType!=='audio');
}

export type CreationAsset={id:string;name?:string;width?:number;height?:number;duration?:number;mediaType?:string};
type AssetChoice=CreationAsset|{assetId:string;name?:string;asset?:CreationAsset;mediaType?:string};

// One request shape for the app's picker. A use callback can decline a selection before it closes.
export type ChooseAsset=(request:{
  mediaType:'image'|'video'|'audio';
  words:(key:string,values?:Record<string,unknown>)=>string|undefined;
  use?:(item:{assetId:string;name?:string},isCurrent?:()=>boolean)=>Promise<boolean>;
})=>Promise<AssetChoice|null>;

// The library picker returns an identity for pictures and includes the row for media.
export function selectedAsset(choice:AssetChoice,kind:string):CreationAsset|null{
  const row='assetId' in choice?choice.asset:choice;
  const id='assetId' in choice?choice.assetId:choice.id;
  if(typeof id!=='string'||!id.trim()||row&&row.id!==id||
    choice.mediaType&&choice.mediaType!==kind||row?.mediaType&&row.mediaType!==kind)return null;
  return {...row,id,name:choice.name||row?.name,mediaType:kind};
}

export function direction({width,height}:{width:number;height:number}){
  return width===height?'square':width>height?'landscape':'portrait';
}

// A proposed setting must use the same edit as a direct change. Preparing it never writes.
type WorkEditor={
  show:(offer?:HTMLElement,review?:{idea:string;token:string})=>void;
  prepare:(field:string,value:unknown)=>(()=>boolean)|undefined;
};
export type WorkControls<Work=unknown>={
  mount:(root:ShadowRoot,signal:AbortSignal,current:()=>unknown,read:()=>Work,editor?:WorkEditor)=>void;
  select:(event:Event,field:string,value:unknown)=>void;
  invalidate:()=>void;fresh:(key?:string,seeded?:boolean)=>void;ready:()=>void;
  take:(id?:string)=>Record<string,string>|undefined;
  settleInitial:()=>Promise<void>;
};

export type CreationContext<Work>={
  fetcher:typeof fetch;storage:Storage|null;toast:(message:string,details?:{kind:string})=>void;
  workStore:{load:(kind:string)=>Promise<unknown>;save:(kind:string,body:unknown,headers:unknown)=>Promise<unknown>};
  workControls:WorkControls<Work>;
  watch?:(cb:()=>void,signal:AbortSignal)=>void;pollMs?:number;
  navigate?:(page:string,leaf:string)=>void;chooseFolder?:(root:string)=>Promise<string|null>;
};


export function workGestures<T>(ctx:CreationContext<T>,snapshot:()=>T,editor?:WorkEditor){
  let gestures:AbortController|undefined;
  return {
    connect(root:ShadowRoot,_alive:()=>boolean,current:()=>unknown){
      gestures?.abort();gestures=new AbortController();
      ctx.workControls.mount(root,gestures.signal,current,snapshot,editor);
    },
    disconnect(){gestures?.abort()}
  };
}
/** The browser's own way to ask the server; a test hands its own. */
export const fetcher:typeof fetch=(...request)=>fetch(...request);
