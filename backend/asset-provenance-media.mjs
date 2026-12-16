import {promises as fs,constants} from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {archiveThumbnailURL} from './civarchive-public.mjs';
import {verifyMedia} from './civitai-media.mjs';
import { fail as appFail } from './app-error.mjs';

const fail = (code,message) => appFail(code, message);
const MAX_BYTES=8*1024*1024;
const mediaId=url=>createHash('sha256').update('archive-thumbnail:'+url).digest('hex').slice(0,40);
export async function createProvenanceMedia({dataDir,fetchImpl=fetch,isEnabled=()=>true}={}){
 const directory=path.resolve(dataDir,'provenance-media');await fs.mkdir(directory,{recursive:true});
 async function safeDirectory(){const stat=await fs.lstat(directory);if(!stat.isDirectory()||stat.isSymbolicLink()||path.relative(directory,await fs.realpath(directory)))throw fail(403,'The provenance thumbnail cache must be a regular local directory.');}
 await safeDirectory();const registered=new Map(),pending=new Map(),queue=[],controllers=new Set();let closed=false,running=0;
 function unregister(sourceId){for(const [id,row] of registered){row.sources.delete(sourceId);if(!row.sources.size)registered.delete(id);}}
 function register(sourceId,images){unregister(sourceId);for(const image of images||[]){const url=archiveThumbnailURL(image.url);if(!url)continue;const id=mediaId(url),row=registered.get(id)||{url,sources:new Set()};row.sources.add(sourceId);registered.set(id,row);}}
 function url(value){const safe=archiveThumbnailURL(value);if(!safe||!registered.has(mediaId(safe)))return null;return'/api/asset-provenance/media/'+mediaId(safe);}
 function check(id){if(closed)throw fail(503,'Thumbnail service is stopping.');if(!isEnabled())throw fail(403,'Online previews are disabled.');const row=registered.get(id);if(!row)throw fail(404,'This verified source thumbnail is not registered.');return row;}
 async function cached(id){
  await safeDirectory();const file=path.join(directory,id+'.webp'),stat=await fs.lstat(file).catch(error=>{if(error.code==='ENOENT')return null;throw error;});if(!stat)return null;
  if(!stat.isFile()||stat.isSymbolicLink()||stat.size>MAX_BYTES)throw fail(409,'The cached source thumbnail is not a regular image file.');
  const handle=await fs.open(file,constants.O_RDONLY|(constants.O_NOFOLLOW||0));
  try{
   const before=await handle.stat();if(!before.isFile()||before.size!==stat.size||before.size>MAX_BYTES)throw fail(409,'The cached source thumbnail changed while opening.');
   const bytes=Buffer.alloc(before.size);let offset=0;
   // The same handle is streamed by the HTTP server afterwards. Positional reads
   // validate bytes without advancing its cursor to EOF, unlike readFile().
   while(offset<bytes.length){const {bytesRead}=await handle.read(bytes,offset,bytes.length-offset,offset);if(!bytesRead)throw fail(409,'The cached source thumbnail changed while reading.');offset+=bytesRead;}
   const after=await handle.stat();if(after.size!==before.size||after.mtimeMs!==before.mtimeMs)throw fail(409,'The cached source thumbnail changed while reading.');
   verifyMedia(bytes,'image','image/webp');return{handle,mime:'image/webp',cacheKey:id};
  }catch(error){await handle.close();throw error;}
 }
 async function fetchThumbnail(id){
  const row=check(id),controller=new AbortController();controllers.add(controller);const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(20000)]);let temp;
  try{
   let response;try{response=await fetchImpl(row.url,{method:'GET',headers:{Accept:'image/webp,image/png,image/jpeg'},redirect:'error',signal});}catch{throw fail(502,'The archived source thumbnail could not be reached.');}
   if(!response.ok||response.redirected||(response.url&&response.url!==row.url)){await response.body?.cancel?.().catch(()=>{});throw fail(502,'The archived source did not return its registered thumbnail.');}
   if(Number(response.headers.get('content-length'))>MAX_BYTES){await response.body?.cancel?.().catch(()=>{});throw fail(502,'The archived source thumbnail is too large.');}
   const reader=response.body?.getReader();if(!reader)throw fail(502,'The archived source thumbnail was empty.');let size=0;const chunks=[];
   try{for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_BYTES)throw fail(502,'The archived source thumbnail is too large.');chunks.push(value);}}catch(error){await reader.cancel().catch(()=>{});throw error;}finally{reader.releaseLock();}
   const bytes=Buffer.concat(chunks);verifyMedia(bytes,'image',response.headers.get('content-type')||'');let normalized;
   try{normalized=await sharp(bytes,{limitInputPixels:16_000_000,animated:false}).rotate().resize({width:1200,height:1200,fit:'inside',withoutEnlargement:true}).webp({quality:82}).toBuffer();}catch{throw fail(502,'The archived source thumbnail could not be decoded safely.');}
   if(normalized.length>MAX_BYTES)throw fail(502,'The normalized source thumbnail is too large.');check(id);signal.throwIfAborted();await safeDirectory();
   temp=path.join(directory,id+'-'+randomUUID()+'.tmp');const handle=await fs.open(temp,'wx');try{await handle.writeFile(normalized);await handle.sync();}finally{await handle.close();}
   check(id);await safeDirectory();await fs.link(temp,path.join(directory,id+'.webp')).catch(error=>{if(error.code!=='EEXIST')throw error;});
  }finally{controllers.delete(controller);if(temp)await fs.unlink(temp).catch(()=>{});}
 }
 function drain(){while(running<3&&queue.length){const task=queue.shift();if(closed){task.reject(fail(503,'Thumbnail service is stopping.'));continue;}running++;fetchThumbnail(task.id).then(task.resolve,task.reject).finally(()=>{running--;drain();});}}
 function prepare(id){if(pending.has(id))return pending.get(id);if(queue.length>=128)throw fail(503,'Thumbnail preparation is busy. Try again shortly.');const promise=new Promise((resolve,reject)=>{queue.push({id,resolve,reject});drain();}).finally(()=>pending.delete(id));pending.set(id,promise);return promise;}
 async function open(id){check(id);const existing=await cached(id);if(existing){try{check(id);return existing;}catch(error){await existing.handle.close();throw error;}}await prepare(id);check(id);const file=await cached(id);if(!file)throw fail(502,'The source thumbnail was not cached.');return file;}
 return{register,unregister,url,open,async close(){closed=true;for(const controller of controllers)controller.abort();drain();await Promise.allSettled([...pending.values()]);}};
}
