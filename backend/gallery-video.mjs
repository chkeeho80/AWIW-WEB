import {promises as fs} from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
import {normalizeGeneration} from './gallery-metadata.mjs';
import {musicSettingsFromGraph,radioSettingsFromGraph} from './gallery-audio.mjs';

const require=createRequire(import.meta.url);
const failure=(statusCode,message,extra={})=>Object.assign(new Error(message),{statusCode,...extra});
const VIDEO_INPUT_LIMIT=32*1024*1024*1024;
const PIXEL_LIMIT=100000000;
const CHUNK_BYTES=1024*1024;
const TEXT_LIMIT=1024*1024;
const PROBE_LIMIT=12*TEXT_LIMIT;
const POSTER_LIMIT=2*TEXT_LIMIT;
const object=value=>value&&typeof value==='object'&&!Array.isArray(value);
const fingerprint=stat=>[stat.dev,stat.ino,stat.size,stat.mtimeMs,stat.ctimeMs].join(':');
const clean=value=>String(value||'').replaceAll('\0','').slice(0,256);
const fraction=value=>{const parts=String(value||'').split('/').map(Number),number=parts.length===2?parts[0]/parts[1]:parts[0];return Number.isFinite(number)&&number>0?number:0;};

function defaultTool(name){
  if(process.env['AWIW_'+name.toUpperCase()+'_PATH'])return process.env['AWIW_'+name.toUpperCase()+'_PATH'];
  try{const bundled=require(name==='ffprobe'?'@ffprobe-installer/ffprobe':'ffmpeg-static');return typeof bundled==='string'?bundled:bundled.path||name;}catch{return name;}
}

// VideoHelperSuite uses a JSON comment, while newer Comfy video savers write
// prompt/workflow tags directly. Other container tags are technical facts, not
// generation prompts. In particular a title or encoder is never a prompt.
export function videoGenerationTags(probe){
  const result=Object.create(null);let used=0;
  const allowed=/^(prompt|workflow|parameters|negative|negative prompt|anythingwhatiwant_generation_archive|resources|civitai.*)$/i;
  const put=(key,value)=>{
    if(!allowed.test(key)||value===null||value===undefined)return;
    const text=typeof value==='string'?value:JSON.stringify(value),bytes=Buffer.byteLength(text);
    if(bytes>TEXT_LIMIT||used+bytes>8*TEXT_LIMIT)throw failure(413,'Embedded video metadata exceeds the text limit.',{reasonCode:'video-metadata-limit'});
    if(!Object.hasOwn(result,key.toLowerCase())){used+=bytes;result[key.toLowerCase()]=text;}
  };
  const sets=[probe?.format?.tags,...(probe?.streams||[]).map(stream=>stream.tags)].filter(object);
  for(const tags of sets)for(const[key,value]of Object.entries(tags))put(key,value);
  for(const tags of sets)for(const[key,value]of Object.entries(tags)){
    if(!/^(comment|description)$/i.test(key)||typeof value!=='string')continue;
    if(Buffer.byteLength(value)>8*TEXT_LIMIT)throw failure(413,'Embedded video metadata exceeds the text limit.',{reasonCode:'video-metadata-limit'});
    let parsed;try{parsed=JSON.parse(value);}catch{}
    if(object(parsed))for(const[name,payload]of Object.entries(parsed))put(name,payload);
    // Preserve an explicit parameter-text comment without treating every
    // arbitrary video comment as evidence of generation metadata.
    else if(/(?:^|\n)Steps:\s*\d/i.test(value))put('parameters',value);
  }
  return result;
}

export function createGalleryVideoProcessor({scratchDir,validateScratch=async()=>{},ffmpegPath=defaultTool('ffmpeg'),ffprobePath=defaultTool('ffprobe'),spawnProcess=spawn,maxPending=32,inputLimit=VIDEO_INPUT_LIMIT,pixelLimit=PIXEL_LIMIT,processTimeoutMs=120000,copyTimeoutMs=600000}={}){
  let closed=false,running=null,closing=null;
  const queue=[],processes=new Set();
  const stopped=()=>failure(503,'Gallery video preparation was stopped.',{reasonCode:'video-stopped'});
  function assertOpen(){if(closed)throw stopped();}
  function pump(){
    if(closed||running||!queue.length)return;
    const job=queue.shift();running=Promise.resolve().then(job.work).then(job.resolve,job.reject).finally(()=>{running=null;pump();});
  }
  function enqueue(work){
    if(closed)return Promise.reject(stopped());
    if(queue.length+(running?1:0)>=maxPending)return Promise.reject(failure(429,'Video preparation is busy. Try again shortly.'));
    return new Promise((resolve,reject)=>{queue.push({work,resolve,reject});pump();});
  }
  function execute(tool,args,outputLimit){
    assertOpen();
    return new Promise((resolve,reject)=>{
      let child,settled=false,abortError=null,bytes=0,errorBytes=0;const output=[],errors=[];
      const finish=(error,value)=>{if(settled)return;settled=true;clearTimeout(timer);processes.delete(cancel);error?reject(error):resolve(value);};
      const cancel=error=>{if(abortError)return;abortError=error;child?.kill('SIGKILL');};
      const timer=setTimeout(()=>cancel(failure(408,'Video preparation exceeded its time limit. The original file is unchanged.',{reasonCode:'video-process-timeout'})),processTimeoutMs);
      try{child=spawnProcess(tool,args,{stdio:['ignore','pipe','pipe'],shell:false,windowsHide:true});}
      catch(error){finish(error);return;}
      processes.add(cancel);
      child.stdout.on('data',chunk=>{bytes+=chunk.length;if(bytes>outputLimit)cancel(failure(413,'Video preparation output exceeds its cache limit.',{reasonCode:'video-output-limit'}));else output.push(chunk);});
      child.stderr.on('data',chunk=>{if(errorBytes>=8192)return;const part=chunk.subarray(0,8192-errorBytes);errors.push(part);errorBytes+=part.length;});
      child.on('error',error=>finish(error.code==='ENOENT'?failure(503,'The video decoder is unavailable. Reinstall AWIW dependencies or configure FFmpeg and FFprobe.',{reasonCode:'video-tool-unavailable'}):error));
      child.on('close',code=>{
        if(abortError){finish(abortError);return;}
        if(code!==0){const detail=Buffer.concat(errors).toString('utf8').trim().slice(-1600);finish(failure(422,'The video could not be decoded.'+(detail?' '+detail:''),{reasonCode:'video-decode-failed'}));return;}
        finish(null,Buffer.concat(output));
      });
    });
  }
  async function staged({handle,size,assertCurrent=async()=>{}},work){
    assertOpen();
    if(!Number.isSafeInteger(size)||size<1)throw failure(422,'The video is empty or has an invalid size.',{reasonCode:'video-decode-failed'});
    if(size>inputLimit)throw failure(413,'This video exceeds the temporary preparation size limit. Its original remains available.',{reasonCode:'video-input-limit',limitBytes:inputLimit});
    const before=await handle.stat();
    if(before.size!==size)throw failure(409,'The video changed before preparation.');
    const check=async()=>{assertOpen();await assertCurrent();if(fingerprint(await handle.stat())!==fingerprint(before))throw failure(409,'The video changed during preparation.');};
    await check();await validateScratch();
    if(!scratchDir)throw failure(500,'A private video preparation directory is required.');
    const scratchInfo=await fs.lstat(scratchDir);
    if(!scratchInfo.isDirectory()||scratchInfo.isSymbolicLink())throw failure(403,'The video preparation cache is not a private directory.');
    const scratchReal=await fs.realpath(scratchDir),temporary=path.join(scratchReal,'.video-input-'+randomUUID()+'.tmp');
    let target;
    try{
      target=await fs.open(temporary,'wx',0o600);
      const chunk=Buffer.allocUnsafe(Math.min(CHUNK_BYTES,size)),started=Date.now();let position=0;
      while(position<size){
        assertOpen();if(Date.now()-started>copyTimeoutMs)throw failure(408,'Copying the video for preparation exceeded its time limit.',{reasonCode:'video-process-timeout'});
        const {bytesRead}=await handle.read(chunk,0,Math.min(chunk.length,size-position),position);
        if(!bytesRead)throw failure(409,'The video changed while preparing its preview.');
        let written=0;while(written<bytesRead){const next=await target.write(chunk,written,bytesRead-written,position+written);if(!next.bytesWritten)throw failure(500,'The video preparation cache could not be written.');written+=next.bytesWritten;}
        position+=bytesRead;
      }
      await target.close();target=null;await check();await validateScratch();
      if(await fs.realpath(scratchDir)!==scratchReal||(await fs.lstat(scratchDir)).isSymbolicLink())throw failure(403,'The video preparation cache moved.');
      const result=await work(temporary);await check();return result;
    }finally{await target?.close();await fs.unlink(temporary).catch(()=>{});}
  }
  async function read(handle,size,options={}){
    return enqueue(()=>staged({handle,size,assertCurrent:options.assertCurrent},async input=>{
      const buffer=await execute(ffprobePath,['-v','error','-max_alloc','268435456','-protocol_whitelist','file,pipe','-format_whitelist','mov,matroska,webm,avi','-show_entries','stream=codec_type,codec_name,width,height,avg_frame_rate,duration:stream_tags:stream_side_data_list:format=duration,format_name:format_tags','-of','json',input],PROBE_LIMIT);
      let probe;try{probe=JSON.parse(buffer.toString('utf8'));}catch{throw failure(422,'The video metadata could not be read.',{reasonCode:'video-decode-failed'});}
      const stream=probe.streams?.find(stream=>stream.codec_type==='video');
      if(!stream)throw failure(422,'This file does not contain a video stream.',{reasonCode:'video-decode-failed'});
      let width=Number(stream.width)||0,height=Number(stream.height)||0;
      const rotation=Number(stream.side_data_list?.find(item=>item.rotation!==undefined)?.rotation||0);
      if(Math.abs(rotation)%180===90)[width,height]=[height,width];
      const duration=Number(probe.format?.duration||stream.duration)||0;
      const extension=path.extname(options.filename||'').slice(1).toUpperCase();
      return {...normalizeGeneration(videoGenerationTags(probe),options),width,height,format:extension||clean(probe.format?.format_name).split(',')[0].toUpperCase(),mediaType:'video',video:{duration:Math.max(0,duration),codec:clean(stream.codec_name),frameRate:fraction(stream.avg_frame_rate),hasAudio:probe.streams.some(item=>item.codec_type==='audio')}};
    }));
  }
  async function readAudio(handle,size,options={}){
    return enqueue(()=>staged({handle,size,assertCurrent:options.assertCurrent},async input=>{
      const buffer=await execute(ffprobePath,['-v','error','-max_alloc','268435456','-protocol_whitelist','file,pipe','-format_whitelist','flac,mp3,wav,ogg,mov,aac','-show_entries','stream=codec_type,codec_name,sample_rate,channels,duration:stream_tags:format=duration,format_name:format_tags','-of','json',input],PROBE_LIMIT);
      let probe;try{probe=JSON.parse(buffer.toString('utf8'));}catch{throw failure(422,'The audio metadata could not be read.');}
      const stream=probe.streams?.find(stream=>stream.codec_type==='audio');
      if(!stream)throw failure(422,'This file does not contain an audio stream.');
      const normalized=normalizeGeneration(videoGenerationTags(probe),options),settings=musicSettingsFromGraph(normalized.promptGraph,normalized.workflow),radio=radioSettingsFromGraph(normalized.promptGraph,normalized.workflow);
      const tags=probe.format?.tags||{},tag=name=>clean(Object.entries(tags).find(([key])=>key.toLowerCase()===name)?.[1]);
      const archivedTitle=radio?normalized.workflow?.extra?.awiw_composer?.title:null;
      const radioTitle=typeof archivedTitle==='string'&&!archivedTitle.includes('\0')&&archivedTitle.trim().length<=160?archivedTitle.trim():'';
      return {...normalized,width:0,height:0,format:path.extname(options.filename||'').slice(1).toUpperCase(),mediaType:'audio',
        audio:{duration:Math.max(0,Number(probe.format?.duration||stream.duration)||0),codec:clean(stream.codec_name),sampleRate:Number(stream.sample_rate)||0,channels:Number(stream.channels)||0,title:tag('title')||radioTitle,artist:tag('artist'),album:tag('album')},
        ...(settings?{music:{settings:{format:path.extname(options.filename||'').slice(1).toLowerCase(),...settings}}}:{}),
        ...(radio?{radio:{settings:radio}}:{})};
    }));
  }
  async function thumbnail(options){
    return enqueue(()=>{
      if(options.width*options.height>pixelLimit)throw failure(413,'The video frame exceeds the preview pixel limit.',{reasonCode:'video-pixel-limit'});
      return staged(options,async input=>{
        const output=await execute(ffmpegPath,['-v','error','-nostdin','-max_alloc','268435456','-threads','1','-protocol_whitelist','file,pipe','-format_whitelist','mov,matroska,webm,avi','-i',input,'-map','0:v:0','-frames:v','1','-an','-sn','-dn','-vf',"scale=w='min(384,iw)':h='min(384,ih)':force_original_aspect_ratio=decrease",'-c:v','libwebp','-quality','78','-compression_level','2','-threads','1','-f','image2pipe','pipe:1'],POSTER_LIMIT);
        if(output.length<12||output.toString('ascii',0,4)!=='RIFF'||output.toString('ascii',8,12)!=='WEBP')throw failure(422,'The video preview could not be decoded.',{reasonCode:'video-decode-failed'});
        return output;
      });
    });
  }
  function close(){
    if(closing)return closing;closed=true;
    for(const job of queue.splice(0))job.reject(stopped());
    for(const cancel of processes)cancel(stopped());
    closing=(async()=>{await running;})();return closing;
  }
  return{read,readAudio,thumbnail,close};
}
