import { paletteSample } from './reminique-palette.mjs';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';
import { createRegisteredGalleryMediaResolver,createComfyVideoAssetResolver } from './comfy-video-asset-resolver.mjs';

const execute=promisify(execFile);
const require=createRequire(import.meta.url);
const round=n=>Math.round(n*1000)/1000;
async function decode(binary,args,signal,maxBuffer) {
  signal.throwIfAborted();
  const {stdout}=await execute(binary,args,{signal,windowsHide:true,encoding:'buffer',maxBuffer,timeout:18000,killSignal:'SIGKILL'});
  signal.throwIfAborted();
  return stdout;
}
async function picture(bytes) {
  const {default:sharp}=await import('sharp');
  const image=sharp(bytes,{limitInputPixels:64000000,failOn:'error',animated:false}).rotate()
    .resize({width:672,height:672,fit:'inside',withoutEnlargement:true}).flatten({background:'#151a26'});
  const jpeg=await image.jpeg({quality:85}).toBuffer();
  const pixels=await sharp(jpeg).resize(24,24,{fit:'fill'}).removeAlpha().toColourspace('srgb').raw().toBuffer();
  const rgb=[0,0,0];for(let i=0;i<pixels.length;i++)rgb[i%3]+=pixels[i];
  const color='#'+rgb.map(n=>Math.round(n/576).toString(16).padStart(2,'0')).join('');
  return {url:'data:image/jpeg;base64,'+jpeg.toString('base64'),color};
}
function envelope(pcm) {
  const values=[],samples=pcm.length/2;
  for(let band=0;band<64;band++){
    const a=Math.floor(band*samples/64),b=Math.floor((band+1)*samples/64);
    let sum=0;
    for(let i=a;i<b;i++)sum+=(pcm.readInt16LE(i*2)/32768)**2;
    values.push(Math.sqrt(sum/Math.max(1,b-a)));
  }
  const peak=Math.max(.0001,...values);
  // Strong, regular amplitude patterns only. Never use this as a BPM or genre.
  const levels=[];
  for(let pos=0;pos+320<=pcm.length;pos+=320){
    let sum=0;
    for(let i=pos;i<pos+320;i+=2)sum+=(pcm.readInt16LE(i)/32768)**2;
    levels.push(Math.sqrt(sum/160));
  }
  const mean=levels.reduce((s,v)=>s+v,0)/levels.length;
  let pulse=0;
  for(let lag=15;lag<=100 && 5*lag<levels.length;lag++){
    let xx=0,yy=0,xy=0;
    for(let i=lag;i<levels.length;i++){
      const x=levels[i]-mean,y=levels[i-lag]-mean;
      xx+=x*x;yy+=y*y;xy+=x*y;
    }
    if(xx>levels.length*mean*mean*.08 && xy/Math.sqrt(xx*yy)>.9){pulse=lag/100;break;}
  }
  return {wave:values.map(v=>Math.round(100*Math.sqrt(v/peak))),silent:peak<.0004,...(pulse?{pulse}:{})};
}
// Read only registered originals. Temporary media lives in memory, never in
// the journal, a transcript service or the gallery. Seeks are approximate.
const mediaOptions=kind=>['-v','error','-max_alloc','268435456','-protocol_whitelist','file,pipe','-format_whitelist',
  kind==='audio'?'wav,mp3,flac,ogg,mov,aac':'mov,matroska,webm,avi'];
export async function probeRegisteredMedia(source,kind,signal) {
  const entries='stream=codec_type,width,height,duration:stream_disposition=attached_pic:stream_side_data=rotation:format=duration';
  const info=JSON.parse(await decode(require('@ffprobe-installer/ffprobe').path,
    [...mediaOptions(kind),'-show_entries',entries,'-of','json',source.path],signal,131072));
  await source.assertCurrent();
  return info;
}
export async function audioExcerpt(source,at,span,signal){
  if(!(span>0&&span<=60))throw new RangeError('Invalid audio window');
  await source.assertCurrent();
  const pcm=await decode(require('ffmpeg-static'),[...mediaOptions('audio'),'-nostdin','-threads','2',
    '-ss',String(round(at)),'-i',source.path,'-t',String(span),'-map','0:a:0','-vn','-sn','-dn',
    '-ac','1','-ar','8000','-c:a','pcm_s16le','-f','s16le','pipe:1'],signal,Math.max(260000,Math.ceil(span*16000)+4096));
  await source.assertCurrent();
  return pcm;
}
// A mono mix can cancel stereo effects. Check the entire short clip so a
// single transient between excerpts isn't mistaken for silence.
export async function effectPcm(source,signal,{rate=48000,seconds=31.2}={}){
  // Limit stereo buffers to the Home check or the longest Composer effect.
  const limit=rate===48000?31.2:rate===16000?120.3:0;
  if(!Number.isFinite(seconds)||seconds<=0||seconds>limit)
    throw new RangeError('Invalid sound effect window');
  await source.assertCurrent();
  const pcm=await decode(require('ffmpeg-static'),[...mediaOptions('audio'),'-nostdin','-threads','2','-xerror',
    '-i',source.path,'-t',String(seconds),'-map','0:a:0','-vn','-sn','-dn','-ac','2','-ar',String(rate),
    '-c:a','pcm_f32le','-f','f32le','pipe:1'],signal,Math.ceil(seconds*rate)*8+4096);
  await source.assertCurrent();
  if(!pcm.length || pcm.length%8)throw new Error('Incomplete sound effect');
  return pcm;
}
export async function effectSignal(source,signal){
  const pcm=await effectPcm(source,signal);
  let peak=0;
  for(let offset=0;offset<pcm.length;offset+=4)peak=Math.max(peak,Math.abs(pcm.readFloatLE(offset)));
  if(!Number.isFinite(peak))throw new Error('Invalid sound effect');
  return {duration:pcm.length/(48000*8),signal:{
    actual:peak===0?'silent':peak<.0001?'faint':'present',
    state:peak===0?'different':peak<.0001?'uncertain':'match',
  }};
}
export async function sampleMedia(gallery,id,kind,signal){
  const frames=[],segments=[];
  let pcm,duration,hasAudio=false,verify=async()=>{};
  if(kind==='image'){
    const source=await gallery.readImageForEdit(id);
    signal.throwIfAborted();
    frames.push(await picture(source.buffer));
  }else{
    const resolver=kind==='audio'?createRegisteredGalleryMediaResolver({gallery,mediaTypes:(await import('./media-types.mjs')).AUDIO_MIME,mediaLabel:'audio',maxBytes:128*1024*1024}):createComfyVideoAssetResolver({gallery});
    const source=await resolver.resolve(id);
    verify=source.assertCurrent;
    const options=mediaOptions(kind);
    const info=await probeRegisteredMedia(source,kind,signal);
    const streams=info.streams||[];
    const stream=streams.find(s=>s.codec_type===kind);
    duration=Number(stream?.duration||info.format?.duration);
    if(!stream || !Number.isFinite(duration) || duration<.1 || duration>14400 || (kind==='video' && stream.width*stream.height>36000000))
      throw new Error('Unsupported registered media');
    hasAudio=streams.some(s=>s.codec_type==='audio');
    const excerpt=async(time,args,max=2400000)=>{
      await verify();
      return decode(require('ffmpeg-static'),[...options,'-nostdin','-threads','2','-ss',String(round(time)),'-i',source.path,...args,'pipe:1'],signal,max);
    };
    if(kind==='video'){
      const points=duration<.8?[0]:[.06,.35,.65,.92];
      for(const portion of points){
        const at=Math.max(0,Math.min(duration-.16,portion*duration));
        const bytes=await excerpt(at,['-map','0:v:0','-frames:v','1','-an','-sn','-dn','-vf','scale=672:672:force_original_aspect_ratio=decrease','-f','image2pipe','-vcodec','mjpeg']);
        if(bytes.length)frames.push({at:round(at),...await picture(bytes)});
      }
      if(!frames.length)throw new Error('No decodable frames');
    }
    if(hasAudio){
      const length=Math.min(12,duration);
      const ranges=duration<=12?[[0,length]]:[[0,4],[duration/2-2,4],[duration-4,4]];
      const parts=[];
      for(const [at,span] of ranges){
        const bytes=await excerpt(at,['-t',String(span),'-map','0:a:0','-vn','-sn','-dn','-ac','1','-ar','16000','-c:a','pcm_s16le','-f','s16le'],400000);
        const chunk=bytes.subarray(0,Math.min(bytes.length,Math.round(span*16000)*2));
        if(chunk.length>=3200){
          segments.push({at:round(at),length:round(chunk.length/32000)});parts.push(chunk);
        }
      }
      pcm=Buffer.concat(parts);
      if(!pcm.length)throw new Error('No decodable audio');
    }
    await verify();
  }
  signal.throwIfAborted();
  const stats=pcm?envelope(pcm):{};
  const sample={frames:frames.map(({at,color})=>({at,color})),segments,...stats,...(duration?{duration:round(duration)}:{})};
  return {sample,images:frames.map(f=>f.url),pcm,verify};
}

// Only short, registered clips. A cut between different palettes, a timeout
// or an unavailable frame leaves color unknown without losing metadata.
export async function videoPalette(source,seconds,signal){
  if(!(seconds>=.8&&seconds<=30))return;
  const budget=AbortSignal.any([signal,AbortSignal.timeout(2500)]);
  let previous;
  for(const fraction of [.12,.5,.86]){
    await source.assertCurrent();
    const bytes=await decode(require('ffmpeg-static'),[...mediaOptions('video'),'-nostdin','-threads','1',
      '-ss',String(round(seconds*fraction)),'-i',source.path,'-map','0:V:0','-frames:v','1','-an','-sn','-dn',
      '-vf','scale=32:32:flags=area','-pix_fmt','rgb24','-f','rawvideo','pipe:1'],budget,8192);
    if(bytes.length!==3072)return;
    const value=paletteSample(bytes,32,32,3);
    if(!value||previous&&previous!==value)return;
    previous=value;
  }
  await source.assertCurrent();
  budget.throwIfAborted();
  return previous;
}
