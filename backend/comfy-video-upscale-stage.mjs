import {copyFile,lstat,mkdir,realpath,unlink} from 'node:fs/promises';
import {constants} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {isAbsolute,join,parse,resolve} from 'node:path';
import { fail as appFail } from './app-error.mjs';

const fail = (statusCode,message) => appFail(statusCode, message, 'video_upscale_stage_invalid');
const key=value=>process.platform==='win32'?resolve(value).toLowerCase():resolve(value);
const directoryIdentity=stat=>[stat.dev,stat.ino,stat.birthtimeNs].join(':');
const fileIdentity=stat=>[stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].join(':');
const canceled=signal=>{if(signal?.aborted)throw fail(499,'Video upscale staging was canceled.');};

function managed(environment){
  if(environment?.setup?.managed!==true||environment.setup.origin!=='awiw')return false;
  let url;try{url=new URL(environment.url);}catch{return false;}
  return url.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(url.hostname)
    &&url.pathname==='/'&&!url.username&&!url.password&&!url.search&&!url.hash&&!environment.token;
}

// Used only for the registered built-in, execution-bound Comfy installation.
// Remote/external environments retain the ordinary HTTP upload owner. Never
// infer local filesystem access from a remote server's advertised capabilities.
export function createComfyVideoUpscaleStage({maxBytes=2*1024**3,createId=randomUUID}={}){
  if(!Number.isSafeInteger(maxBytes)||maxBytes<1||typeof createId!=='function')throw new TypeError('Provide bounded video staging options.');
  return async function stage({environment,inputPath,assertSourceCurrent,signal}={}){
    if(!managed(environment))return null;
    canceled(signal);
    const configured=environment.root;
    if(typeof configured!=='string'||!isAbsolute(configured)||/^[\\/]{2}/.test(configured)||/[\x00-\x1f]/.test(configured)
      ||key(configured)===key(parse(configured).root))throw fail(403,'The managed ComfyUI installation needs a verified local folder.');
    if(typeof inputPath!=='string'||!isAbsolute(inputPath)||/[\x00-\x1f]/.test(inputPath)||!/\.mp4$/i.test(inputPath)
      ||typeof assertSourceCurrent!=='function')throw fail(400,'Choose the owned, revision-checked MP4 staging input.');
    const root=resolve(configured),input=join(root,'input'),folder=join(input,'awiw_video_upscale_inputs'),proofs=new Map();
    async function inspectDirectory(directory){
      const stat=await lstat(directory,{bigint:true});
      if(!stat.isDirectory()||stat.isSymbolicLink()||key(await realpath(directory))!==key(directory))throw fail(403,'The managed video staging folder is linked or has moved.');
      return directoryIdentity(stat);
    }
    async function guard(){
      for(const [directory,identity] of proofs)if(await inspectDirectory(directory)!==identity)throw fail(409,'The managed video staging folder changed.');
    }
    async function child(directory){
      await guard();canceled(signal);
      try{await lstat(directory,{bigint:true});}
      catch(error){if(error.code!=='ENOENT')throw error;try{await mkdir(directory,{mode:0o700});}catch(problem){if(problem.code!=='EEXIST')throw problem;}}
      await guard();proofs.set(directory,await inspectDirectory(directory));
    }
    proofs.set(root,await inspectDirectory(root));
    const main=join(root,'main.py'),mainStat=await lstat(main,{bigint:true});
    if(!mainStat.isFile()||mainStat.isSymbolicLink()||key(await realpath(main))!==key(main))throw fail(403,'The managed ComfyUI installation cannot be verified.');
    await child(input);await child(folder);await guard();
    const source=resolve(inputPath);
    async function sourceFile(){
      const info=await lstat(source,{bigint:true});
      if(!info.isFile()||info.isSymbolicLink()||info.size<1n||info.size>BigInt(maxBytes)||key(await realpath(source))!==key(source))
        throw fail(413,'The private upscale input is unavailable, linked or exceeds its staging limit.');
      return fileIdentity(info);
    }
    await assertSourceCurrent();canceled(signal);const sourceProof=await sourceFile();
    const id=createId();
    if(typeof id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))throw fail(500,'The private staging identifier is invalid.');
    const filename=id+'.mp4',destination=join(folder,filename);let owned=null,disposal=null;
    const dispose=()=>disposal||=Promise.resolve().then(async()=>{
      if(!owned)return;
      await guard();let info;
      try{info=await lstat(destination,{bigint:true});}catch(error){if(error.code==='ENOENT')return;throw error;}
      if(!info.isFile()||info.isSymbolicLink()||fileIdentity(info)!==owned||key(await realpath(destination))!==key(destination))
        throw fail(409,'The staged video changed; its replacement was preserved.');
      await guard();await unlink(destination);
    });
    try{
      await guard();await assertSourceCurrent();canceled(signal);
      if(await sourceFile()!==sourceProof)throw fail(409,'The private upscale input changed before staging.');
      // EXCL never overwrites a prior file, including a colliding name or link.
      // Node removes a partial destination when copyFile itself fails. We do
      // not guess ownership of any unexpected file left by an OS-level failure.
      await copyFile(source,destination,constants.COPYFILE_EXCL);
      await guard();const staged=await lstat(destination,{bigint:true});
      if(!staged.isFile()||staged.isSymbolicLink()||key(await realpath(destination))!==key(destination))throw fail(409,'The staged video could not be verified.');
      owned=fileIdentity(staged);
      await assertSourceCurrent();canceled(signal);await guard();
      if(await sourceFile()!==sourceProof||staged.size!==(await lstat(source,{bigint:true})).size)throw fail(409,'The private upscale input changed during staging.');
      if(fileIdentity(await lstat(destination,{bigint:true}))!==owned)throw fail(409,'The staged video changed during verification.');
      return {filename:'awiw_video_upscale_inputs/'+filename,dispose};
    }catch(error){await dispose().catch(()=>{});throw error;}
  };
}
