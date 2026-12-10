import { mkdir, open, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { createCharacterWalks } from './character-walk.mjs';
import { createCharacterWalkSetup } from './character-walk-setup.mjs';

const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
const ROUTE=/^\/api\/character-studio\/cutout\/([A-Za-z0-9_-]{1,120})$/;
const MAX_SIDE=2000;
// A character's walk (character-walk.mjs) shares this address: the list, one character's video, and making one.
// What a walk is cut out with (character-walk-setup.mjs): whether it is there, and installing it.
const SETUP='/api/character-studio/cutout/walk-setup';
const WALKS=/^\/api\/character-studio\/cutout\/walk(?:\/([A-Za-z0-9][A-Za-z0-9_-]{0,199}))?$/;

// A character's picture lifted off its backdrop, so the person can stand in the Character room. Made once per picture
// (by the app's ComfyUI) and kept beside the app's data; the picture itself is never changed.
export function createCharacterCutoutService({dataDir,readImage,cutout,environmentId,app,ffmpeg}={}){
  const directory=path.resolve(dataDir,'character-cutout'),making=new Map();
  const fileOf=id=>path.join(directory,id+'.webp');
  // The walk maker reads the character's cut-out picture for its skin colour; it is made first if it is not there yet.
  const still=async id=>{if(!await stat(fileOf(id)).catch(()=>null)){let job=making.get(id);if(!job){job=make(id).finally(()=>making.delete(id));making.set(id,job);}await job;}return readFile(fileOf(id));};
  const setup=createCharacterWalkSetup({app,cutout,environmentId});
  const walks=createCharacterWalks({dataDir,app,cutout,environmentId,ffmpeg,still});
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
      if(route===SETUP){if(method==='POST'&&walks.busy())throw fail(409,'Wait for the walk that is being made.');return setup.handle({method});}
      const walk=WALKS.exec(String(route||''));
      if(walk)return walks.handle({method,id:walk[1]||''});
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
