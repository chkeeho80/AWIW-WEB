import {original,thumbnail} from '../../data/library-media.ts';
import type {HomeJob,SkyEntry} from '../../data/home.ts';
import {getTrack} from '../../data/library-tracks.ts';
import {isSound,type Lights} from './light.ts';
import type {Heard} from './player.ts';
import {imagePoints,type Point} from './points.ts';
import {bodyOf,loudnessOf} from './sounds.ts';

/** Where a finished result comes to rest, and the dots the galaxy falls into there. */
export type Landing={job:HomeJob;points:Point[];top:number;height:number;src:string;
  /** A sound: its player's part, the time its dots are drawn for, and what the sky says of it. */
  heard?:Heard;at?:number;sound?:Pick<SkyEntry,'says'|'by'|'seconds'>};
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
  const {assetId,url,lyrics}=job.result!;
  if(isSound(job.kind)){
    const line=job.kind==='voice'&&job.prompt||'',track=await getTrack(assetId,signal).catch(()=>undefined),voice=track?.metadata?.voice?.settings;
    const sound={says:line,by:[voice?.voice,voice?.direction,voice?.instruction].join(' '),seconds:track?.duration||job.seconds};
    const loudness=await loudnessOf({assetId,kind:job.kind,...sound},signal),body=bodyOf({assetId,kind:job.kind,...sound},loudness,lights);
    // The dots gather in the shape the player goes on drawing.
    const at=performance.now()/1000;
    return {job,src:'',height:0,top:0,at,sound,heard:{body,loudness,line,lyrics},points:body.points(body.place(sky.width,sky.height,true),at)};
  }
  if(job.kind==='video'){
    const src=url||original(assetId),video=await firstFrame(src),box=fit(sky,video.videoWidth||16,video.videoHeight||9);
    return {job,src,top:box.y,height:box.h,points:video.videoWidth?imagePoints(video,box):[]};
  }
  const image=new Image();
  image.src=url||thumbnail(assetId);
  await image.decode();
  const box=fit(sky,image.naturalWidth,image.naturalHeight);
  return {job,src:image.src,top:box.y,height:box.h,points:imagePoints(image,box)};
}
