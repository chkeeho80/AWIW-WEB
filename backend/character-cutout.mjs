import { mkdir, open, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { createCharacterWalks } from './character-walk.mjs';
import { createCharacterWalkSetup } from './character-walk-setup.mjs';
import { createCharacterPictureRemoval } from './character-picture-removal.mjs';
import { fail } from './app-error.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';

const ROUTE=/^\/api\/character-studio\/cutout\/([A-Za-z0-9_-]{1,120})$/;
const MAX_SIDE=2000;
// A character's walk (character-walk.mjs) shares this address: the list, one character's video, and making one.
// What a walk is cut out with (character-walk-setup.mjs): whether it is there, and installing it.
const SETUP='/api/character-studio/cutout/walk-setup';
// Taking pictures off a character (character-picture-removal.mjs) is asked for at this address too.
const REMOVE='/api/character-studio/cutout/remove-pictures';
const WALKS=/^\/api\/character-studio\/cutout\/walk(?:\/([A-Za-z0-9][A-Za-z0-9_-]{0,199}))?$/;

// A character's picture lifted off its backdrop, so the person can stand in the Character room. Made once per picture
// (by the app's ComfyUI) and kept beside the app's data; the picture itself is never changed.
// There are two cut-outs of a picture: `<id>.ben3.webp`, cut by BEN3 (a cleaner edge, nothing light around hair; its
// edge comes out stepped, so it is smoothed by about a pixel), made when ComfyUI has BEN3, and `<id>.webp`, cut by
// the usual model, made when it has not. The BEN3 one is shown when it is there; the other is never removed.
export function createCharacterCutoutService({dataDir,readImage,cutout,environmentId,app,ffmpeg,characters,usedAssets,recycle}={}){
  const removal=createCharacterPictureRemoval({characters,usedAssets,recycle});
  const directory=path.resolve(dataDir,'character-cutout'),making=new Map();
  const fileOf=id=>path.join(directory,id+'.webp'),fineOf=id=>path.join(directory,id+'.ben3.webp');
  // (Whether ComfyUI has BEN3 is asked at most once a minute, and only for a picture that has no BEN3 cut-out yet.)
  let fine={at:0,value:false};
  const hasFine=async()=>{if(Date.now()-fine.at<60000)return fine.value;let value=false;try{const environment=await environmentId();value=Boolean(environment&&(await cutout().capabilities(environment))?.fine);}catch{}fine={at:Date.now(),value};return value;};
  const smooth=async png=>{const {data,info}=await sharp(png).ensureAlpha().raw().toBuffer({resolveWithObject:true}),alpha=await sharp(png).ensureAlpha().extractChannel(3).blur(1).raw().toBuffer();for(let p=0;p<info.width*info.height;p++)data[p*4+3]=alpha[p];return sharp(data,{raw:{width:info.width,height:info.height,channels:4}}).png().toBuffer();};
  // The cut-out to show for a picture, made first if need be.
  const ready=async id=>{
    if(await stat(fineOf(id)).catch(()=>null))return fineOf(id);
    const better=await hasFine(),target=better?fineOf(id):fileOf(id);
    if(better||!await stat(target).catch(()=>null)){let job=making.get(id);if(!job){job=make(id,better).finally(()=>making.delete(id));making.set(id,job);}
      try{await job;}catch(error){if(!better||!await stat(fileOf(id)).catch(()=>null))throw error;return fileOf(id);}}
    return await stat(fineOf(id)).catch(()=>null)?fineOf(id):fileOf(id);
  };
  // The walk maker reads the character's cut-out picture for its skin colour; it is made first if it is not there yet.
  const still=async id=>readFile(await ready(id));
  const setup=createCharacterWalkSetup({app,cutout,environmentId});
  const walks=createCharacterWalks({dataDir,app,cutout,environmentId,ffmpeg,still});
  async function make(id,better=false){
    const source=await readImage(id,{original:true});
    const png=await sharp(source.buffer).rotate().resize({width:MAX_SIDE,height:MAX_SIDE,fit:'inside',withoutEnlargement:true}).removeAlpha().png().toBuffer();
    const environment=await environmentId();if(!environment)throw fail(503,'Start ComfyUI to cut the picture out.');
    const result=await cutout().cut(environment,{buffer:png,key:id,fine:better}),byFine=better&&/ben3/i.test(String(result.model||''));
    const webp=await sharp(byFine?await smooth(result.buffer):result.buffer).webp({quality:92,alphaQuality:100}).toBuffer();
    await mkdir(directory,{recursive:true});
    const target=byFine?fineOf(id):fileOf(id),pending=target+'.'+process.pid+'.tmp';
    try{await writeFile(pending,webp);await replaceAtomicFile(pending,target);}catch(error){await rm(pending,{force:true}).catch(()=>{});throw error;}
  }
  return {
    async handle({method,path:route,body}={}){
      if(route===REMOVE){if(method!=='POST')throw fail(405,'Method not allowed.');return {data:await removal.remove(body||{})};}
      if(route===SETUP){if(method==='POST'&&walks.busy())throw fail(409,'Wait for the walk that is being made.');return setup.handle({method});}
      const walk=WALKS.exec(String(route||''));
      if(walk)return walks.handle({method,id:walk[1]||''});
      const match=ROUTE.exec(String(route||''));if(!match)return null;
      if(method!=='GET'&&method!=='HEAD')throw fail(405,'Method not allowed.');
      const id=match[1],target=await ready(id),info=await stat(target);
      return {file:{handle:await open(target,'r'),mime:'image/webp',cacheKey:id+(target===fineOf(id)?':ben3:':':')+Math.round(info.mtimeMs)}};
    },
    async close(){}
  };
}
