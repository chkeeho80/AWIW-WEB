import { setImmediate as yieldToIO } from 'node:timers/promises';
import { audioExcerpt, probeRegisteredMedia } from './reminique-media.mjs';

const score=n=>Math.round(Math.max(0,Math.min(100,n)));
const semitones=ratio=>12*Math.log2(ratio);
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

// The same written line can have different timing. Trim padding, count only
// internal pauses of at least 120 ms, and keep gain-independent summaries.
// No speaker identity, speech recognition, emotion or age is inferred.
async function delivery(pcm,signal){
  const samples=new Float32Array(pcm.length/2),levels=[],colors=[];
  for(let start=0;start+160<=samples.length;start+=160){
    let mean=0,energy=0,change=0;
    for(let i=start;i<start+160;i++)mean+=samples[i]=pcm.readInt16LE(i*2)/32768;
    mean/=160;
    for(let i=start;i<start+160;i++){
      const x=samples[i]-=mean;
      energy+=x*x;
      if(i>start)change+=(x-samples[i-1])**2;
    }
    levels.push(Math.sqrt(energy/160));
    colors.push(energy?Math.sqrt(change/energy):0);
  }
  const floor=Math.max(.0005,quantile(levels,.95)*.055);
  const first=levels.findIndex(v=>v>floor),last=levels.findLastIndex(v=>v>floor);
  if(first<0||last-first<19)return;
  const sound=[],brightness=[],pitches=[];
  let quiet=0,pauses=0,windows=0;
  for(let i=first;i<=last;i++){
    if(i%200===0)await yieldToIO(undefined,{signal});
    if(levels[i]<=floor){quiet++;continue;}
    if(quiet>=6)pauses+=quiet;
    quiet=0;
    sound.push(levels[i]);
    brightness.push(colors[i]);
    if(i%2===0&&i+1<levels.length){
      windows++;
      const hz=pitch(samples,i*160);
      if(hz)pitches.push(hz);
    }
  }
  signal.throwIfAborted();
  if(sound.length<18||!windows)return;
  const span=last-first+1,n=Math.ceil(pitches.length/4);
  const evidence={seconds:span*.02,periodic:pitches.length/windows};
  if(pitches.length<Math.max(8,sound.length*.08))return evidence;
  evidence.features=[
    score(semitones(quantile(pitches)/70)*3),
    score(semitones(quantile(pitches,.9)/quantile(pitches,.1))*5),
    score(50+semitones(quantile(pitches.slice(-n))/quantile(pitches.slice(0,n)))*4),
    score(100*pauses/span),
    score(100*quantile(brightness)),
    score(20*Math.log10(quantile(sound,.9)/quantile(sound,.1))*4),
    score(100*Math.log(span/20)/Math.log(3000/20)),
  ];
  return evidence;
}

export async function voiceChoiceFeatures(source,signal){
  return (await voiceDelivery(source,signal))?.features;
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
