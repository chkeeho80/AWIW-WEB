import { parentPort, workerData, Worker } from 'node:worker_threads';
import { spawn } from 'node:child_process';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { once } from 'node:events';
import { join } from 'node:path';
import sharp from 'sharp';
import { buildTourScene, tourPose } from './location-tour-scene.mjs';
import { makeTourRenderer } from './location-tour-render.mjs';

export async function loadTourTextures(folder, keys) {
  return Object.fromEntries(await Promise.all(keys.map(async key=>{
    const {data,info}=await sharp(join(folder,key+'.jpg')).ensureAlpha().raw().toBuffer({resolveWithObject:true});
    return [key,{data,width:info.width,height:info.height}];
  })));
}
export function exportTour(options, onProgress, signal) {
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL(import.meta.url),{workerData:options});
    // Ask the worker to close its encoder too, rather than orphaning ffmpeg.
    const stop=()=>worker.postMessage('stop');
    signal.addEventListener('abort',stop,{once:true}); if(signal.aborted)stop();
    worker.on('message',m=>{ if(m.error)reject(new Error(m.error)); else onProgress(m.frame,m.total); });
    worker.once('error',reject);
    worker.once('exit',code=>{signal.removeEventListener('abort',stop);if(code||signal.aborted)reject(new Error('Tour export was interrupted.'));else resolve();});
  });
}
async function record({folder, keys, plan, mode, output, ffmpegPath, width=960,height=540,fps=24}) {
  const scene=buildTourScene(plan), painter=makeTourRenderer(scene,await loadTourTextures(folder,keys),width,height);
  const count=Math.ceil(scene.duration*fps);
  const proc=spawn(ffmpegPath,['-nostdin','-loglevel','error','-y','-f','rawvideo','-pixel_format','rgba','-video_size',width+'x'+height,'-framerate',String(fps),'-i','pipe:0','-an','-c:v','libx264','-preset','veryfast','-crf','18','-pix_fmt','yuv420p','-movflags','+faststart',output],{windowsHide:true,stdio:['pipe','ignore','pipe']});
  let error='',stopped=false;
  const closing=()=>{stopped=true;proc.kill();};
  parentPort.on('message',closing);proc.stderr.on('data',b=>{error=(error+b).slice(-1000);});
  const exit=once(proc,'close').then(([code])=>{if(code)throw new Error(error||'The video encoder stopped.');});
  async function* frames(){for(let i=0;i<count;i++){if(stopped)throw new Error('Stopped.');yield Buffer.from(painter.render(tourPose(scene,i/fps),mode));if(i%fps===0)parentPort.postMessage({frame:i,total:count});}}
  try{await Promise.all([exit,pipeline(Readable.from(frames()),proc.stdin)]);}
  finally{parentPort.off('message',closing); if(proc.exitCode===null)proc.kill();}
}
if(parentPort && workerData?.output) record(workerData).catch(error=>{parentPort.postMessage({error:error.message});process.exitCode=1;});
