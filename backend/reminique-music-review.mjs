import { audioExcerpt, probeRegisteredMedia } from './reminique-media.mjs';

// Estimate a repeated pulse only when there are clear, regularly spaced
// attacks. No target BPM enters the estimate. A subdivision need not be a beat.
export function regularPulse(pcm) {
  const levels=[];
  for(let i=0;i+160<=pcm.length;i+=160){
    let energy=0;
    for(let k=i;k<i+160;k+=2)energy+=(pcm.readInt16LE(k)/32768)**2;
    levels.push(Math.sqrt(energy/80));
  }
  const peak=Math.max(0,...levels);
  if(peak<.005)return;
  const attacks=[];
  for(let i=2;i<levels.length-1;i++){
    const rise=levels[i]-Math.min(levels[i-1],levels[i-2]);
    if(rise<peak*.22 || levels[i]<peak*.32 || levels[i]<levels[i+1])continue;
    if(attacks.length && i-attacks.at(-1)<14)continue;
    attacks.push(i);
  }
  if(attacks.length<6 || attacks.at(-1)-attacks[0]<levels.length*.65)return;
  const gaps=attacks.slice(1).map((v,i)=>v-attacks[i]).sort((a,b)=>a-b);
  const median=gaps[Math.floor(gaps.length/2)];
  const close=gaps.filter(gap=>Math.abs(gap-median)<=Math.max(2,median*.055));
  if(close.length<gaps.length*.9)return;
  const pulse=Math.round(6000*close.length/close.reduce((a,b)=>a+b,0));
  if(pulse>=40 && pulse<=240)return pulse;
}
function comparePulse(values,bpm) {
  if(values.length<2 || values.some(value=>!value) || Math.max(...values)-Math.min(...values)>3)return {};
  const actual=Math.round(values.reduce((a,b)=>a+b,0)/values.length);
  const near=target=>Math.abs(actual-target)<=Math.max(2,target*.03);
  if(near(bpm))return {actual,state:'match'};
  if(near(bpm/2) || near(bpm*2))return {actual,state:'uncertain'};
  return {actual,state:'different'};
}

export async function reviewMusic(resolveAudio,assetId,request,signal) {
  const {seconds,bpm,model}=request;
  const upper=model==='yue2';
  const length={topic:upper?'musicLimit':'musicLength',target:seconds,actual:null,state:'uncertain'};
  const pulse={topic:'tempo',target:bpm,actual:null,state:'uncertain'};
  const checks=bpm?[length,pulse]:[length];
  const review={kind:'music',checks};
  try {
    const source=await resolveAudio(assetId);
    const info=await probeRegisteredMedia(source,'audio',signal);
    const track=info.streams.find(item=>item.codec_type==='audio');
    const duration=Number(track?.duration||info.format?.duration);
    if(!track || !Number.isFinite(duration) || duration<=0 || duration>14400)throw new Error('Unknown song duration');
    length.actual=duration;
    length.state=(upper?duration<=seconds+.5:Math.abs(duration-seconds)<=.5)?'match':'different';
    if(bpm && duration>=9){
      const span=Math.min(12,duration/2);
      const starts=duration>=36?[0,(duration-span)/2,duration-span]:[0,duration-span];
      const estimates=[];
      for(const at of starts)estimates.push(regularPulse(await audioExcerpt(source,at,span,signal)));
      Object.assign(pulse,comparePulse(estimates,bpm));
    }
    await source.assertCurrent();
  } catch {
    review.unavailable=true;
    for(const item of checks)Object.assign(item,{actual:null,state:'uncertain'});
  }
  return review;
}
