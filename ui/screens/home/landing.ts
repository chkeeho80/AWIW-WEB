import {original,thumbnail} from '../../data/library-media.ts';
import type {HomeJob} from '../../data/home.ts';
import {isSound,type Lights} from './light.ts';
import {soundPeaks} from './player.ts';
import {imagePoints,soundPoints,type Point} from './points.ts';

/** Where a finished result comes to rest, and the dots the galaxy falls into there. */
export type Landing={job:HomeJob;points:Point[];top:number;height:number;src:string;peaks:number[]};
type Sky={width:number;height:number};

function fit({width,height}:Sky,w:number,h:number){
  const tall=Math.min(height*.56,600*height/1080),wide=Math.min(width*.7,tall*w/h),high=wide*h/w;
  return {x:Math.round(width/2-wide/2),y:Math.round(height*.54-high/2),w:Math.max(1,Math.round(wide)),h:Math.max(1,Math.round(high))};
}
/** The video with its first frame in sight; after eight seconds as it is. */
function firstFrame(src:string){
  const video=Object.assign(document.createElement('video'),{muted:true,preload:'auto',playsInline:true});
  return new Promise<HTMLVideoElement>((ready,failed)=>{
    video.onloadeddata=()=>{video.currentTime=Math.min(.05,video.duration||0)};
    video.onseeked=()=>ready(video);
    video.onerror=()=>failed(new Error('video'));
    setTimeout(()=>ready(video),8000);
    video.src=src;
  });
}
export async function landingOf(job:HomeJob,sky:Sky,lights:Lights,signal:AbortSignal):Promise<Landing>{
  const {assetId,url}=job.result!,unit=sky.height/1080;
  if(isSound(job.kind)){
    // The dots gather exactly where the player's waveform will be.
    const peaks=await soundPeaks(assetId,signal),wide=Math.min(sky.width*.5,760*unit),lead=80*unit;
    const box={x:Math.round(sky.width/2-wide/2+lead),y:Math.round(sky.height*.44-75*unit),w:Math.round(wide-lead),h:Math.round(150*unit)};
    return {job,peaks,src:'',height:0,top:box.y,points:soundPoints(peaks,box,`rgb(${lights.kind[job.kind].rgb})`)};
  }
  if(job.kind==='video'){
    const src=url||original(assetId),video=await firstFrame(src),box=fit(sky,video.videoWidth||16,video.videoHeight||9);
    return {job,src,peaks:[],top:box.y,height:box.h,points:video.videoWidth?imagePoints(video,box):[]};
  }
  const image=new Image();
  image.src=url||thumbnail(assetId);
  await image.decode();
  const box=fit(sky,image.naturalWidth,image.naturalHeight);
  return {job,src:image.src,peaks:[],top:box.y,height:box.h,points:imagePoints(image,box)};
}
