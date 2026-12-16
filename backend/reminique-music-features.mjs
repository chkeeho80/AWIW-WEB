import { musicExcerpt, probeRegisteredMedia } from './reminique-media.mjs';
import { regularPulse } from './reminique-music-review.mjs';

const bound=n=>Math.round(Math.max(0,Math.min(100,n)));
const db=x=>20*Math.log10(Math.max(x,1e-6));
const mean=list=>list.reduce((a,b)=>a+b,0)/list.length;
const median=list=>list.slice().sort((a,b)=>a-b)[Math.floor(list.length/2)];

// In a mix, weaker onsets between the main accents can defeat the strict
// attack counter. Check how strongly the rise pattern repeats across at
// least five periods. Use the shortest near-best lag, not a slower multiple.
function recurringPulse(levels,rms){
  const rises=levels.slice(1).map((v,i)=>Math.max(0,v-levels[i]-.04*rms));
  const average=mean(rises);
  if(average<.025*rms)return;
  const x=rises.map(v=>v-average);
  let best=0;
  const scores=[];
  for(let lag=13;lag<=75&&lag*5<=x.length;lag++){
    let xy=0,xx=0,yy=0;
    for(let i=lag;i<x.length;i++){
      xy+=x[i]*x[i-lag];xx+=x[i]**2;yy+=x[i-lag]**2;
    }
    if(!xx||!yy)continue;
    const score=xy/Math.sqrt(xx*yy);
    best=Math.max(best,score);
    scores.push({lag,score});
  }
  if(best<.32)return;
  const {lag}=scores.find(s=>s.score>=best*.92);
  return Math.round(3000/lag);
}

// Short mono excerpts at 8 kHz. Ratios describe the signal, not an instrument,
// artist, mood or genre. Global gain alone must not decide a comparison.
function segment(pcm){
  const levels=[];
  let energy=0,change=0,previous=0;
  for(let i=0;i+320<=pcm.length;i+=320){
    let power=0;
    for(let k=i;k<i+320;k+=2){
      const x=pcm.readInt16LE(k)/32768;
      power+=x*x;
      if(k)change+=(x-previous)**2;
      previous=x;
    }
    energy+=power;
    levels.push(Math.sqrt(power/160));
  }
  if(levels.length<80)return;
  const rms=Math.sqrt(energy/(levels.length*160));
  if(rms<.0005)return;
  const sorted=levels.slice().sort((a,b)=>a-b);
  const high=sorted[Math.floor(sorted.length*.9)],low=sorted[Math.floor(sorted.length*.1)];
  let rise=0;
  for(let i=1;i<levels.length;i++)rise+=Math.max(0,levels[i]-levels[i-1]);
  // Normalized first-difference power tracks the balance of higher frequencies.
  return {level:db(rms),brightness:bound(65*Math.sqrt(change/energy)),
    dynamics:bound((db(high)-db(low))*100/36),
    attacks:bound(450*rise/(rms*levels.length)),pulse:regularPulse(pcm)??recurringPulse(levels,rms)};
}

export async function musicChoiceFeatures(source,signal){
  const info=await probeRegisteredMedia(source,'audio',signal);
  const tracks=info.streams.filter(s=>s.codec_type==='audio');
  const seconds=Number(tracks[0]?.duration||info.format?.duration);
  if(tracks.length!==1||!(seconds>=6&&seconds<=3600))return;
  const span=Math.min(10,seconds/3),parts=[];
  for(const pos of [0,.5,1]){
    signal.throwIfAborted();
    const pcm=await musicExcerpt(source,(seconds-span)*pos,span,signal);
    if(pcm.length<span*16000*.85)return;
    const part=segment(pcm);
    if(!part)return;
    parts.push(part);
  }
  signal.throwIfAborted();
  const pulses=parts.map(p=>p.pulse).filter(Number.isFinite);
  const regular=pulses.length>=2&&Math.max(...pulses)-Math.min(...pulses)<=Math.max(3,mean(pulses)*.04);
  // The pulse is a measured attack rate. Never fill in the requested BPM.
  return [regular?bound((mean(pulses)-40)/2):null,
    median(parts.map(p=>p.attacks)),median(parts.map(p=>p.brightness)),
    median(parts.map(p=>p.dynamics)),bound(50+(parts[2].level-parts[0].level)*2.5),
    bound(50+(parts[1].level-(parts[0].level+parts[2].level)/2)*2.5),
    bound(Math.log(seconds/6)/Math.log(600)*100)];
}

// A missing pulse is neither zero BPM nor evidence of a slow track. Omit
// that axis for the entire comparison if any one clip lacks a reliable pulse.
export function comparableMusic(candidates){
  if(candidates.some(c=>c.values[0]===null)){
    for(const c of candidates)c.values[0]=50;
  }
}
