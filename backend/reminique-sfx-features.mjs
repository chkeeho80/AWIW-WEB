import { setImmediate as yieldToIO } from 'node:timers/promises';
import { effectPcm, probeRegisteredMedia } from './reminique-media.mjs';

const rate=16000,block=rate/100;
const score=n=>Math.round(100*Math.min(1,Math.max(0,n)));

// Measure both channels over the whole effect. One short sound may lie
// anywhere in the file, and summing opposite channels can erase it.
async function envelope(pcm,signal){
  const levels=[];
  let energy=0,side=0,change=0,peak=0,lastL=0,lastR=0;
  for(let start=0;start<pcm.length;start+=block*8){
    if(levels.length%400===0)await yieldToIO(undefined,{signal});
    const end=Math.min(start+block*8,pcm.length);
    let power=0;
    for(let i=start;i<end;i+=8){
      const l=pcm.readFloatLE(i),r=pcm.readFloatLE(i+4);
      if(!Number.isFinite(l)||!Number.isFinite(r))return;
      power+=l*l+r*r;
      side+=(l-r)**2;
      if(i)change+=(l-lastL)**2+(r-lastR)**2;
      lastL=l;lastR=r;
    }
    energy+=power;
    const level=Math.sqrt(power/(2*block));
    levels.push(level);
    peak=Math.max(peak,level);
  }
  signal.throwIfAborted();
  if(peak<.0001)return;
  // Drop padding below -40 dB relative to the strongest 10 ms. Keep
  // internal gaps and measure the rise to the first strong block.
  const audible=v=>v>=peak*.01;
  const first=levels.findIndex(audible),last=levels.findLastIndex(audible);
  const span=last-first+1,attack=levels.findIndex(v=>v>=peak*.8)-first;
  let active=0,moment=0,power=0;
  for(let i=first;i<=last;i++){
    if(!audible(levels[i]))continue;
    active++;
    const e=levels[i]**2;
    power+=e;
    moment+=e*(i-first+.5);
  }
  // All differences are relative. Global gain is not a preference signal.
  return [
    score(Math.sqrt(change/energy)*.72),
    score(Math.sqrt(side/(2*energy))),
    score(Math.log1p(attack)/Math.log(12001)),
    score(moment/(span*power)),
    score(10*Math.log10(peak*peak*active/power)/24),
    score(1-active/span),
    score(Math.log(span)/Math.log(12000)),
  ];
}

export async function sfxChoiceFeatures(source,signal){
  const info=await probeRegisteredMedia(source,'audio',signal);
  const tracks=info.streams.filter(s=>s.codec_type==='audio');
  const seconds=Number(tracks[0]?.duration||info.format?.duration);
  if(tracks.length!==1||!(seconds>=1&&seconds<=120.1))return;
  const pcm=await effectPcm(source,signal,{rate,seconds:seconds+.15});
  if(Math.abs(pcm.length/(8*rate)-seconds)>.1)return;
  return envelope(pcm,signal);
}
