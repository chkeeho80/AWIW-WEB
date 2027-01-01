import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { lstat, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fileSignature } from './file-paths.mjs';

import { createWemmSession } from './reminique-wemm-session.mjs';

// Optional Windows CPU build of Tencent WeMM-Embedding 000e56b4, llama.cpp
// 88aaf325. Pin the tested binary as well as both parts of the 3B model.
// Neither the HTTP caller nor a Gallery folder can choose an executable.
const root = fileURLToPath(new URL('../runtimes/reminique-assets', import.meta.url));
const files = [
  ['wemm-native-embed.exe', '5c3c8f11173b1d841665e7ff1b697d875e2a1b5bc4db305aef6f0c120f517279'],
  ['language-Q4_K_M.gguf', '6509baf0c1db5f413e7f845d1aeae5def7cbdba0139f23640e13c616c7fea724'],
  ['mmproj.gguf', '7257fb3e00ecdec4ac598bc7080c009b94aad74b4f10e923048871fb4f52f49a'],
];
const sessionFile = ['wemm-native-session.exe', 'be4702d5185f75d278d18973f9feb0ceec55790a5b5a6b13266e241a8abbae15'];
const dimension=512;
const verified = new Map();

async function identity(path) {
  const info = await lstat(path, { bigint:true });
  if (!info.isFile() || (await realpath(path)).toLowerCase() !== path.toLowerCase()) throw Error('Invalid component');
  return fileSignature(info);
}

async function verify(directory,[name,digest],signal) {
  signal.throwIfAborted();
  const path=join(directory,name);
  try {
    const stamp=await identity(path);
    if(verified.get(path)!==stamp){
      const hash=createHash('sha256');
      for await(const chunk of createReadStream(path,{signal,highWaterMark:1024*1024})) hash.update(chunk);
      if(hash.digest('hex')!==digest||stamp!==await identity(path))return;
      verified.set(path,stamp);
    }
    return stamp;
  } catch {
    signal.throwIfAborted();
  }
}

function environment() {
  const {SystemRoot}=process.env;
  return {SystemRoot,WINDIR:SystemRoot,PATH:join(SystemRoot,'System32')};
}

function run(directory,cwd,signal) {
  signal.throwIfAborted();
  return new Promise((resolve,reject) => {
    const [worker,language,vision]=files.map(([name])=>join(directory,name));
    const child = spawn(worker,['--model',language,'--mmproj',vision,'--input','input.json','--output','output.json'],{
      cwd,windowsHide:true,stdio:'ignore',timeout:120000,
      env:{...environment(),TMP:cwd,TEMP:cwd},
    });
    const cancel = () => child.kill();
    signal.addEventListener('abort',cancel,{once:true});
    let failed = false;
    child.on('error',() => { failed=true; });
    child.once('close',code => {
      signal.removeEventListener('abort',cancel);
      if (failed || code !== 0 || signal.aborted) reject(Error('Embedding interrupted'));
      else resolve();
    });
  });
}

// Compatibility with an installation that only has the pinned CLI.
async function single(directory,dataDir,cases,signal) {
  const cwd = await mkdtemp(join(dataDir,'reminique-embed-'));
  try {
    const input = {embedding_token_id:248077,image_token_id:248056,audio_token_id:248076,video_token_id:248057,
      contiguous_embeddings:true,threads:8,batch:512,context:2048,gpu_layers:0,image_max_tokens:256,mrl_dimensions:[dimension],cases};
    await writeFile(join(cwd,'input.json'),JSON.stringify(input),{signal});
    await run(directory,cwd,signal);
    const data = JSON.parse(await readFile(join(cwd,'output.json'),{encoding:'utf8',signal}));
    return cases.map(({name})=>data[name]?.vectors?.[dimension]);
  } finally {
    await rm(cwd,{recursive:true,force:true,maxRetries:3});
  }
}

// One owner per asset service. Only host code chooses its directory, never
// a gallery path or request field. No executable runs before verification.
export function createWemm({directory=root,busy}={}) {
  const session=createWemmSession({
    busy,dimension,
    start:()=>spawn(join(directory,sessionFile[0]),[],{
      cwd:directory,windowsHide:true,stdio:['pipe','pipe','ignore'],env:environment(),
    }),
  });
  async function resolve(signal) {
    if(process.platform!=='win32'||process.arch!=='x64')return;
    const executable=await verify(directory,sessionFile,signal);
    if(!executable){
      await session.release();
      if(!await verify(directory,files[0],signal))return;
    }
    const language=await verify(directory,files[1],signal);
    const vision=language&&await verify(directory,files[2],signal);
    if(!vision){await session.release();return;}
    return {version:executable&&[executable,language,vision].join('/')};
  }
  async function embed({dataDir,text,signal}) {
    if(!text)throw Error('Nothing to compare');
    const engine=await resolve(signal),cases=[{name:'query',prompt:'<|im_start|>user\n'+text+'<|im_end|><embedding>'}];
    if(!engine)throw Error('WeMM unavailable');
    return engine.version?session.run(engine.version,cases.map(({prompt})=>({prompt,bytes:0})),[],signal):single(directory,dataDir,cases,signal);
  }
  // `key` names what was read with exactly these files: with other files it has to be another.
  const there=[files[1],files[2]].every(([name])=>existsSync(join(directory,name)));
  /** Whether it is on this PC at all; `check` also makes sure that it is the tested one. */
  return {key:'wemm-3b-q4km-512-v1',dimension,installed:()=>there,check:async signal=>!!await resolve(signal),embed,activity:session.activity,release:session.release};
}
