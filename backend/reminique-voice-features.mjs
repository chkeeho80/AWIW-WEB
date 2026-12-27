import { setImmediate as yieldToIO } from 'node:timers/promises';
import { audioExcerpt, probeRegisteredMedia } from './reminique-media.mjs';

function quantile(values,q=.5){
  const sorted=values.slice().sort((a,b)=>a-b);
  return sorted[Math.floor((sorted.length-1)*q)];
}

// A 40 ms window of 8 kHz mono audio. Prefer the first strong periodic
// peak over an equally good multiple. Unvoiced frames do not vote on pitch.
function pitch(samples,start){
  const peaks=new Float64Array(117);
  let best=0;
  for(let lag=17;lag<peaks.length;lag++){
    let power=0,cross=0;
    for(let i=start;i<start+320-lag;i++){
      const x=samples[i],y=samples[i+lag];
      power+=x*x+y*y;
      cross+=x*y;
    }
    peaks[lag]=power?2*cross/power:0;
    best=Math.max(best,peaks[lag]);
  }
  const threshold=Math.max(.66,best*.92);
  for(let lag=18;lag<peaks.length-1;lag++){
    const a=peaks[lag-1],b=peaks[lag],c=peaks[lag+1];
    if(b>=threshold&&b>a&&b>=c)return 8000/(lag+.5*(a-c)/(a-2*b+c));
  }
}

// Trim padding, then measure how long the voice speaks and how voiced it is.
// No speaker identity, speech recognition, emotion or age is inferred.
async function delivery(pcm,signal){
  const samples=new Float32Array(pcm.length/2),levels=[];
  for(let start=0;start+160<=samples.length;start+=160){
    let mean=0,energy=0;
    for(let i=start;i<start+160;i++)mean+=samples[i]=pcm.readInt16LE(i*2)/32768;
    mean/=160;
    for(let i=start;i<start+160;i++){
      const x=samples[i]-=mean;
      energy+=x*x;
    }
    levels.push(Math.sqrt(energy/160));
  }
  const floor=Math.max(.0005,quantile(levels,.95)*.055);
  const first=levels.findIndex(v=>v>floor),last=levels.findLastIndex(v=>v>floor);
  if(first<0||last-first<19)return;
  let sound=0,pitched=0,windows=0;
  for(let i=first;i<=last;i++){
    if(i%200===0)await yieldToIO(undefined,{signal});
    if(levels[i]<=floor)continue;
    sound++;
    if(i%2===0&&i+1<levels.length){
      windows++;
      if(pitch(samples,i*160))pitched++;
    }
  }
  signal.throwIfAborted();
  if(sound<18||!windows)return;
  return {seconds:(last-first+1)*.02,periodic:pitched/windows};
}

export async function voiceDelivery(source,signal){
  const info=await probeRegisteredMedia(source,'audio',signal);
  const tracks=info.streams.filter(s=>s.codec_type==='audio');
  const seconds=Number(tracks[0]?.duration||info.format?.duration);
  if(tracks.length!==1||!(seconds>=1&&seconds<=60))return;
  const pcm=await audioExcerpt(source,0,seconds,signal);
  if(pcm.length%2||pcm.length<seconds*16000*.95)return;
  return delivery(pcm,signal);
}
