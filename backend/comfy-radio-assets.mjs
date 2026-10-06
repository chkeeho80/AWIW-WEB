import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { AUDIO_MIME } from './gallery-audio.mjs';

const fail = (statusCode,message) => Object.assign(new Error(message),{statusCode});
const key = value => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
const signature = info => [info.dev,info.ino,info.size,info.mtimeNs,info.ctimeNs].map(String).join(':');
const within = (root,child) => {const relative=path.relative(key(root),key(child));return relative && relative!=='..' && !relative.startsWith('..'+path.sep) && !path.isAbsolute(relative);};
const LIMIT = 128 * 1024 * 1024;

async function plainDirectory(directory) {
  let current = path.parse(directory).root;
  for (const part of path.relative(current,directory).split(path.sep).filter(Boolean)) {
    current=path.join(current,part); const info=await fs.lstat(current);
    if (!info.isDirectory() || info.isSymbolicLink()) throw fail(403,'The Radio input folder cannot use linked paths.');
  }
  if (key(await fs.realpath(directory))!==key(directory)) throw fail(403,'The Radio input folder was redirected.');
}

// Only registered audio assets are accepted; client paths and URLs never enter
// the native workflow. Copies are fixed to a private local Comfy input folder.
export function createRadioAudioAssets({gallery} = {}) {
  async function resolve(assetId) {
    if (typeof assetId!=='string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(assetId)) throw fail(400,'Choose a registered audio asset.');
    const asset = await gallery.getDeletionAsset(assetId), extension=path.extname(asset?.path ?? '').toLowerCase();
    if (asset?.id!==assetId || asset.availability!=='available' || !path.isAbsolute(asset.path ?? '') || !path.isAbsolute(asset.root ?? '') || !within(asset.root,asset.path) || !AUDIO_MIME[extension]) throw fail(409,'The selected background audio is missing or is not a registered audio file. Refresh its folder.');
    const detail=await gallery.handle({method:'GET',path:`/api/gallery/images/${encodeURIComponent(assetId)}`});
    const audio=detail?.data?.metadata?.audio;
    if(!audio || !Number.isFinite(audio.duration) || audio.duration<=0 || audio.duration>600 || !Number.isFinite(audio.sampleRate) || audio.sampleRate<1 || !Number.isSafeInteger(audio.channels) || audio.channels<1 || audio.duration*audio.sampleRate*audio.channels*4>256*1024*1024) throw fail(413,'Choose readable background audio up to 10 minutes and 256 MiB when decoded.');
    const revision=createHash('sha256').update(JSON.stringify([asset.id,key(asset.path),asset.signature])).digest('hex');
    async function openCurrent() {
      const current=await gallery.getDeletionAsset(assetId);
      if (current.availability!=='available' || current.signature!==asset.signature || key(current.path)!==key(asset.path) || current.rootIdentity!==asset.rootIdentity) throw fail(409,'The background audio moved or changed. Select its current version.');
      const info=await fs.lstat(asset.path,{bigint:true});
      if (info.isSymbolicLink() || !info.isFile() || key(await fs.realpath(asset.path))!==key(asset.path) || signature(info)!==asset.signature) throw fail(409,'The background audio changed before it could be read.');
      if (info.size<1n || info.size>BigInt(LIMIT)) throw fail(413,'Use background audio smaller than 128 MiB.');
      const result=await gallery.handle({method:'GET',path:`/api/gallery/images/${encodeURIComponent(assetId)}/file`});
      const file=result?.file;
      if (!file?.handle) throw fail(409,'The background audio could not be opened.');
      if (file.mime!==AUDIO_MIME[extension] || signature(await file.handle.stat({bigint:true}))!==asset.signature) {await file.handle.close();throw fail(409,'The background audio changed while opening.');}
      return file.handle;
    }
    return {revision,filename:path.basename(asset.name||asset.path),extension,openCurrent};
  }
  async function stage(assetId,environment,connection,{beforeMutation}={}) {
    const host=new URL(environment.url).hostname.replace(/^\[|\]$/g,'');
    if (!['localhost','::1'].includes(host) && !/^127\./.test(host) || !path.isAbsolute(environment.root ?? '') || connection?.system?.system?.os!==process.platform) throw fail(409,'Background audio currently requires a registered local ComfyUI environment.');
    const root=path.resolve(environment.root); await plainDirectory(root);
    const argv=connection.system.system.argv;
    if (!Array.isArray(argv) || typeof argv[0]!=='string' || key(path.dirname(argv[0]))!==key(root)) throw fail(409,'Verify the registered ComfyUI folder before adding background audio.');
    let input=path.join(root,'input');
    for (let index=1;index<argv.length;index++) {
      if (argv[index]==='--input-directory') input=argv[index+1];
      else if (argv[index].startsWith('--input-directory=')) input=argv[index].slice(18);
      else if (argv[index]==='--base-directory' || argv[index].startsWith('--base-directory=')) throw fail(409,'A custom Comfy base directory needs its registered input path configured before background import.');
    }
    if (!path.isAbsolute(input ?? '')) throw fail(409,'The live ComfyUI input folder is unavailable.');
    input=path.resolve(input); await plainDirectory(input);
    const directory=path.join(input,'awiw_radio');
    await beforeMutation?.();
    await fs.mkdir(directory,{recursive:false}).catch(error=>{if(error.code!=='EEXIST')throw error;}); await plainDirectory(directory);
    const asset=await resolve(assetId),destination=path.join(directory,asset.revision+asset.extension),temporary=path.join(directory,'.copy-'+randomUUID());
    const source=await asset.openCurrent();let target;
    try {
      const info=await source.stat({bigint:true}),buffer=Buffer.alloc(1024*1024);let offset=0;
      await beforeMutation?.();
      target=await fs.open(temporary,'wx',0o600);
      while(offset<Number(info.size)) {
        const {bytesRead}=await source.read(buffer,0,Math.min(buffer.length,Number(info.size)-offset),offset);
        if (!bytesRead) throw fail(409,'The background audio changed while copying.');
        let written=0;while(written<bytesRead){const result=await target.write(buffer,written,bytesRead-written,offset+written);if(!result.bytesWritten)throw fail(500,'Background copying did not complete.');written+=result.bytesWritten;}offset+=bytesRead;
      }
      await target.close();target=null;
      if (signature(await source.stat({bigint:true}))!==signature(info)) throw fail(409,'The background audio changed while copying.');
      const recheck=await asset.openCurrent();await recheck.close();await plainDirectory(directory);
      // Cached names are derived from the indexed revision, never a client path.
      const existing=await fs.lstat(destination).catch(error=>{if(error.code!=='ENOENT')throw error;return null;});
      if(existing?.isSymbolicLink() || existing && !existing.isFile()) throw fail(403,'The background cache path is not a regular file.');
      await beforeMutation?.();
      await fs.rename(temporary,destination);
      return {file:`awiw_radio/${asset.revision}${asset.extension}`,revision:asset.revision,filename:asset.filename};
    } finally {await target?.close();await source.close();await fs.unlink(temporary).catch(error=>{if(error.code!=='ENOENT')throw error;});}
  }
  return {stage};
}
