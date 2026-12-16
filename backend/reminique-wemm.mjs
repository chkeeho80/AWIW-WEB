import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Optional Windows CPU build of Tencent WeMM-Embedding 000e56b4, llama.cpp
// 88aaf325. Pin the tested binary as well as both parts of the 3B model.
// Neither the HTTP caller nor a Gallery folder can choose an executable.
const root = fileURLToPath(new URL('../runtimes/reminique-assets', import.meta.url));
const files = [
  ['wemm-native-embed.exe', '5c3c8f11173b1d841665e7ff1b697d875e2a1b5bc4db305aef6f0c120f517279'],
  ['language-Q4_K_M.gguf', '6509baf0c1db5f413e7f845d1aeae5def7cbdba0139f23640e13c616c7fea724'],
  ['mmproj.gguf', '7257fb3e00ecdec4ac598bc7080c009b94aad74b4f10e923048871fb4f52f49a'],
];
const paths = files.map(([name]) => join(root, name));
const [worker, language, vision] = paths;
const verified = new Map();

async function identity(path) {
  const info = await lstat(path, { bigint:true });
  if (!info.isFile() || (await realpath(path)).toLowerCase() !== path.toLowerCase()) throw Error('Invalid component');
  return [info.dev,info.ino,info.size,info.mtimeNs,info.ctimeNs].join(':');
}

async function check(signal) {
  if (process.platform !== 'win32' || process.arch !== 'x64') return false;
  try {
    for (const [i,path] of paths.entries()) {
      const stamp = await identity(path);
      if (verified.get(path) === stamp) continue;
      const hash = createHash('sha256');
      for await (const chunk of createReadStream(path,{signal,highWaterMark:1024*1024})) hash.update(chunk);
      if (hash.digest('hex') !== files[i][1] || stamp !== await identity(path)) return false;
      verified.set(path,stamp);
    }
    return true;
  } catch {
    signal.throwIfAborted();
    return false;
  }
}

async function prepare(buffer) {
  const {default:sharp} = await import('sharp');
  const picture = sharp(buffer,{limitInputPixels:64_000_000,failOn:'error'});
  const meta = await picture.metadata();
  if (!['jpeg','png','webp','avif','heif'].includes(meta.format) || meta.pages > 1) throw Error('Unsupported image');
  return picture.rotate().flatten({background:'#808080'}).resize(512,512,{fit:'inside',withoutEnlargement:true})
    .toColourspace('srgb').jpeg({quality:92}).toBuffer();
}

function run(cwd, signal) {
  signal.throwIfAborted();
  return new Promise((resolve,reject) => {
    const { SystemRoot } = process.env;
    const child = spawn(worker,['--model',language,'--mmproj',vision,'--input','input.json','--output','output.json'],{
      cwd,windowsHide:true,stdio:'ignore',timeout:120000,
      env:{SystemRoot,WINDIR:SystemRoot,PATH:join(SystemRoot,'System32'),TMP:cwd,TEMP:cwd},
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

// Short-lived worker. Pass only a bounded query or decoded stills with no
// metadata, paths, or user filenames. Nothing is persisted in this directory.
async function embed({ dataDir, pictures = [], text, phrases, signal }) {
  if(phrases!==undefined&&(text!==undefined||pictures.length||!Array.isArray(phrases)||
     phrases.length<2||phrases.length>6||phrases.some(x=>typeof x!=='string'||x.length>120||
       !/^[\p{L} ]+$/u.test(x))))throw Error('Invalid phrase batch');
  if (!await check(signal)) throw Error('WeMM unavailable');
  const cwd = await mkdtemp(join(dataDir,'reminique-embed-'));
  try {
    const cases = [];
    for(const [i,value] of (phrases??(text?[text]:[])).entries()){
      cases.push({name:phrases?'q'+i:'query',prompt:'<|im_start|>user\n'+value+'<|im_end|><embedding>'});
    }
    for (const [i,buffer] of pictures.entries()) {
      const name = 'p'+i, image = name+'.jpg';
      await writeFile(join(cwd,image),buffer,{signal});
      cases.push({name,image,prompt:'<|im_start|>user<|vision_start|><__media__><|vision_end|><|im_end|><embedding>'});
    }
    const input = {embedding_token_id:248077,image_token_id:248056,audio_token_id:248076,video_token_id:248057,
      contiguous_embeddings:true,threads:8,batch:512,context:2048,gpu_layers:0,image_max_tokens:256,mrl_dimensions:[512],cases};
    await writeFile(join(cwd,'input.json'),JSON.stringify(input),{signal});
    await run(cwd,signal);
    const data = JSON.parse(await readFile(join(cwd,'output.json'),{encoding:'utf8',signal}));
    return cases.map(({name})=>data[name]?.vectors?.['512']);
  } finally {
    await rm(cwd,{recursive:true,force:true,maxRetries:3});
  }
}

export const wemm = { key:'wemm-3b-q4km-512-v1', check, prepare, embed };
