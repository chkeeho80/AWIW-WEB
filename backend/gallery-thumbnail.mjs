import {promises as fs} from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {THUMBNAIL_BUFFER_LIMIT,THUMBNAIL_INPUT_LIMIT,THUMBNAIL_OUTPUT_LIMIT,THUMBNAIL_PIXEL_LIMIT} from './gallery-preparation-issues.mjs';

const failure=(statusCode,message,extra={})=>Object.assign(new Error(message),{statusCode,...extra});
const LARGE_PIXELS=32000000;
const COPY_CHUNK=1024*1024;

// Keep normal thumbnails inexpensive; large compressed files are copied from
// the already validated, read-only handle to a private temporary cache file.
// sharp's stream input still buffers the entire compressed file, so use its
// filename input instead. Never reopen the untrusted original by pathname.
export function createGalleryThumbnailRenderer({scratchDir,validateScratch=async()=>{},loadSharp=()=>import('sharp').then(module=>module.default)}={}){
  let sharpPromise=null,largeTail=Promise.resolve();
  async function oneLargeAtATime(work){
    const previous=largeTail;let release;largeTail=new Promise(resolve=>{release=resolve;});
    await previous;try{return await work();}finally{release();}
  }
  return async function render({handle,size,width=0,height=0,assertCurrent=async()=>{},edge=384,quality=78}){
    if(size>THUMBNAIL_INPUT_LIMIT)throw failure(413,'This image exceeds the 512 MiB thumbnail input limit.',{reasonCode:'thumbnail-input-limit',limitBytes:THUMBNAIL_INPUT_LIMIT});
    if(width*height>THUMBNAIL_PIXEL_LIMIT)throw failure(413,'Input image exceeds pixel limit.',{reasonCode:'thumbnail-pixel-limit'});
    sharpPromise??=loadSharp();const sharp=await sharpPromise;
    const options={limitInputPixels:THUMBNAIL_PIXEL_LIMIT,animated:false,failOn:'error',sequentialRead:true};
    async function resize(input){
      const output=await sharp(input,options).rotate().resize({width:edge,height:edge,fit:'inside',withoutEnlargement:true}).webp({quality,effort:2}).toBuffer();
      if(output.length>THUMBNAIL_OUTPUT_LIMIT)throw failure(413,'The thumbnail exceeds its cache limit.',{reasonCode:'thumbnail-output-limit'});
      await assertCurrent();return output;
    }
    if(size>THUMBNAIL_BUFFER_LIMIT)return oneLargeAtATime(async()=>{
      await assertCurrent();await validateScratch();
      const temporary=path.join(scratchDir,'.thumbnail-input-'+randomUUID()+'.tmp');let target=null;
      try{
        target=await fs.open(temporary,'wx',0o600);
        const chunk=Buffer.allocUnsafe(Math.min(COPY_CHUNK,size));let position=0;
        while(position<size){
          const {bytesRead}=await handle.read(chunk,0,Math.min(chunk.length,size-position),position);
          if(!bytesRead)throw failure(409,'The image changed while creating its thumbnail.');
          let written=0;while(written<bytesRead){const result=await target.write(chunk,written,bytesRead-written,position+written);if(!result.bytesWritten)throw failure(500,'The thumbnail input cache could not be written.');written+=result.bytesWritten;}
          position+=bytesRead;
        }
        await target.close();target=null;await assertCurrent();await validateScratch();
        return await resize(temporary);
      }finally{await target?.close();await fs.unlink(temporary).catch(()=>{});}
    });
    async function buffered(){
      await assertCurrent();const input=Buffer.allocUnsafe(size);let position=0;
      while(position<size){const {bytesRead}=await handle.read(input,position,size-position,position);if(!bytesRead)throw failure(409,'The image changed while creating its thumbnail.');position+=bytesRead;}
      await assertCurrent();
      if(!width||!height){const metadata=await sharp(input,options).metadata();if(metadata.width*metadata.height>LARGE_PIXELS)return oneLargeAtATime(()=>resize(input));}
      return resize(input);
    }
    return width*height>LARGE_PIXELS?oneLargeAtATime(buffered):buffered();
  };
}
