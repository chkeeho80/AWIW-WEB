import { mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
const ROUTE=/^\/api\/character-studio\/cutout\/([A-Za-z0-9_-]{1,120})$/;
const MAX_SIDE=2000;
// A character's walk: a short see-through video of the person walking out of the dark, kept beside the cut-outs with a note of where the
// person stands in its last frame (so the room can put their feet on the floor).
const WALKS=/^\/api\/character-studio\/cutout\/walk(?:\/([A-Za-z0-9][A-Za-z0-9_-]{0,199}))?$/;

// A character's picture lifted off its backdrop, so the person can stand in the Character room. Made once per picture
// (by the app's ComfyUI) and kept beside the app's data; the picture itself is never changed.
export function createCharacterCutoutService({dataDir,readImage,cutout,environmentId}={}){
  const directory=path.resolve(dataDir,'character-cutout'),making=new Map();
  const fileOf=id=>path.join(directory,id+'.webp');
  const walks=path.resolve(dataDir,'character-walk');
  async function walkList(){
    const items=[];
    for(const name of await readdir(walks).catch(()=>[])){
      if(!/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}\.json$/.test(name))continue;
      const id=name.slice(0,-5),info=await stat(path.join(walks,id+'.webm')).catch(()=>null);if(!info?.isFile())continue;
      try{const note=JSON.parse(await readFile(path.join(walks,name),'utf8')),n=key=>Number.isFinite(note[key])&&note[key]>=0?note[key]:null;
        if([n('width'),n('height'),n('top'),n('bottom'),n('centre')].some(value=>value===null)||note.bottom<=note.top)continue;
        items.push({characterId:id,width:note.width,height:note.height,top:note.top,bottom:note.bottom,centre:note.centre,version:Math.round(info.mtimeMs)});}catch{}
    }
    return {items};
  }
  async function make(id){
    const source=await readImage(id,{original:true});
    const png=await sharp(source.buffer).rotate().resize({width:MAX_SIDE,height:MAX_SIDE,fit:'inside',withoutEnlargement:true}).removeAlpha().png().toBuffer();
    const environment=await environmentId();if(!environment)throw fail(503,'Start ComfyUI to cut the picture out.');
    const result=await cutout().cut(environment,{buffer:png,key:id});
    const webp=await sharp(result.buffer).webp({quality:92,alphaQuality:100}).toBuffer();
    await mkdir(directory,{recursive:true});
    const target=fileOf(id),pending=target+'.'+process.pid+'.tmp';
    try{await writeFile(pending,webp);await rename(pending,target);}catch(error){await rm(pending,{force:true}).catch(()=>{});throw error;}
  }
  return {
    async handle({method,path:route}={}){
      const walk=WALKS.exec(String(route||''));
      if(walk){
        if(method!=='GET'&&method!=='HEAD')throw fail(405,'Method not allowed.');
        if(!walk[1])return {data:await walkList()};
        const target=path.join(walks,walk[1]+'.webm'),info=await stat(target).catch(()=>null);if(!info?.isFile())throw fail(404,'This character has no walk yet.');
        return {file:{handle:await open(target,'r'),mime:'video/webm',cacheKey:'walk-'+walk[1]+':'+Math.round(info.mtimeMs)}};
      }
      const match=ROUTE.exec(String(route||''));if(!match)return null;
      if(method!=='GET'&&method!=='HEAD')throw fail(405,'Method not allowed.');
      const id=match[1],target=fileOf(id);
      let info=await stat(target).catch(()=>null);
      if(!info){
        let job=making.get(id);
        if(!job){job=make(id).finally(()=>making.delete(id));making.set(id,job);}
        await job;info=await stat(target);
      }
      return {file:{handle:await open(target,'r'),mime:'image/webp',cacheKey:id+':'+Math.round(info.mtimeMs)}};
    },
    async close(){}
  };
}
