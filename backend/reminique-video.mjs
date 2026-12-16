import { rememberPalette } from './reminique-palette.mjs';
import { reconcileDraft } from './reminique-draft-meaning.mjs';
import { requestWords } from './reminique-intent.mjs';
import { alignShot, framing } from './reminique-picture.mjs';
import { probeRegisteredMedia, videoPalette } from './reminique-media.mjs';

const words = idea => requestWords(idea.replace(/"[^"]*"|“[^”]*”|‘[^’]*’|(?<!\w)'[^']*'(?!\w)|「[^」]*」/g,' '));
export function namesVideo(idea) {
  const text=words(idea);
  return /영상|비디오|숏폼|쇼츠|릴스|동영상|\b(?:video|clip|reel)s?\b/i.test(text) &&
    !/이미지|사진|그림|포스터|썸네일|일러스트|음성|효과음|나레이션|내레이션|작곡|영상미|(?:영상|비디오|쇼츠|릴스)\s*(?:용|말고|대신|에\s*쓸)|\b(?:image|photo|picture|poster|illustration|thumbnail|voiceover|sfx|for (?:a |the )?video|instead of|not a video)\b/i.test(text) &&
    !/(?:영상|비디오).*(?:음악|노래|배경음|사운드트랙)|\bvideo\b.*\b(?:song|soundtrack|music)\b/i.test(text);
}

const numbers=['','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve','thirteen','fourteen','fifteen'];
const korean=['','한','두','세','네','다섯','여섯','일곱','여덟','아홉','열','열한','열두','열세','열네','열다섯'];
const secondsPattern=new RegExp('(?<![\\d.:가-힣a-z])([0-9]+(?:\\.[0-9]+)?|'+[...numbers,...korean].filter(Boolean).join('|')+')\\s*(?:초(?!록|점|원|상|보)|-?(?:s|secs?|seconds?)\\b)','gi');
export function exactSeconds(text) {
  const hits=[...text.matchAll(secondsPattern)];
  if(hits.length!==1 || /\d\s*(?:분|[-~–〜]|에서|부터|내지|to\s+\d)\s*$|(?:처음|마지막|약|최대|최소|\b(?:at|after|first|last|within|under|over|not|every|minutes?))\s*$/i.test(text.slice(0,hits[0].index)))return;
  const [raw,value]=hits[0];
  if(/^\s*(?:후|뒤|전|간격|마다|부터|까지|동안만|지나|시점|이내|이상|이하|미만|말고|대신|에(?!\s*맞)|[~–-]|\b(?:later|before|after|into|mark)\b)/i.test(text.slice(hits[0].index+raw.length)))return;
  return Number.isFinite(+value)?Number(value):Math.max(numbers.indexOf(value.toLowerCase()),korean.indexOf(value));
}
export function requestedSound(text) {
  const off=/(?<![가-힣])(?:무음|묵음|(?:소리|오디오|사운드|음향)\s*[를을는은도]?\s*(?:없이|없게|빼|끄|꺼|제외|없음))|\b(?:silent|muted|mute|(?:no|without) (?:any )?(?:sound|audio))\b/i.test(text);
  const on=/(?:소리|오디오|사운드|음향)\s*[를을는은도와가]?\s*(?:넣|켜|켠|포함|추가|있게|있는|살려|들리|함께)|유성\s*영상|\b(?:with|include|add|enable) (?:the |some )?(?:audio|sound)\b/i.test(text);
  if(off===on || /무음\s*(?:은|으로|이)?\s*(?:말고|아니|아닌|대신|하지)|\b(?:not|never|avoid) (?:a )?(?:silent|muted|mute)\b/i.test(text))return;
  return on;
}
const fields={direction:'shape',duration:'seconds',sound:'generateAudio'};
const lengths={
  short:{min:3,max:6,fallback:6},
  mediumLength:{min:7,max:10,fallback:8},
  long:{min:11,max:15,fallback:11},
};
const fits=(topic,target,value)=>{
  if(topic!=='duration'||!Object.hasOwn(lengths,target))return target===value;
  const {min,max}=lengths[target];
  return value>=min&&value<=max;
};
const durationValue=target=>Object.hasOwn(lengths,target)?lengths[target].fallback:target;

export function videoTask(idea,receipt) {
  const text=words(idea);
  const seconds=exactSeconds(text), audio=requestedSound(text);
  const frameText=text.replace(/(가로|세로|정사각형?)(?=영상|비디오|쇼츠|릴스)/g,'$1 ')
    .replace(/\b(vertical|horizontal|portrait|landscape|square)[- ](?:video|clip|reel)s?\b/gi,'$1 format');
  const context={task:'home-video',text:idea,defaults:{},onDefaults:values=>{context.defaults=values;},
    onVideoSound:value=>{context.localSound=value;},seconds};
  function targets(defaults) {
    const duration=seconds??(Object.hasOwn(lengths,defaults.duration)?defaults.duration:undefined);
    const values={direction:framing(frameText,defaults.direction),duration,sound:audio};
    return Object.entries(values).filter(([,value])=>value!==undefined);
  }
  if(receipt?.focus){
    context.writerTopics=()=>targets(context.defaults).map(([topic])=>topic);
    context.prepareDraft=(brain,system,schema)=>{
      const focus=receipt.focus(brain);
      const cues=targets(context.defaults).filter(([topic])=>focus.has(topic));
      if(!cues.length)return;
      const hints=cues.map(([topic,value])=>fields[topic]+' = '+JSON.stringify(durationValue(value)));
      const required=brain.kind==='local'?[...new Set([...schema.required,...cues.map(([topic])=>fields[topic])])]:schema.required;
      return {system:system+'\n\nFor this video double-check the JSON fields: '+hints.join(', ')+'.',schema:{...schema,required}};
    };
  }
  context.check=(draft,brain,intent)=>{
    const original=brain.kind==='none';
    const entries=targets(original?{}:context.defaults);
    const assess=data=>entries.map(([topic,target])=>{
      const value=data[fields[topic]];
      return {topic,state:value==null?'missing':fits(topic,target,value)?'match':'different'};
    });
    const result={...draft,shape:draft.shape||'landscape',seconds:draft.seconds>=3 && draft.seconds<=15?draft.seconds:6,
      generateAudio:!original && context.localSound?context.localSound==='withAudio':draft.generateAudio!==false};
    for(const [topic,target] of entries){
      if(!fits(topic,target,draft[fields[topic]]))result[fields[topic]]=durationValue(target);
    }
    if(!original)result.prompt=alignShot(text,result.prompt,entries.find(([topic])=>topic==='direction')?.[1]);
    reconcileDraft('video',idea,intent,draft,result,brain);
    return {...result,...receipt?.(result,brain,assess(draft),assess(result))};
  };
  return context;
}

// Compare only what reached the final file. The requested duration and the
// model's permitted frame count are distinct, even for an unedited draft.
export async function reviewVideo(resolveVideo,assetId,request,settings,signal,inspectColors=false) {
  const {width,height,frames,fps,generateAudio}=settings;
  const orientation=(w,h)=>w===h?'square':w>h?'landscape':'portrait';
  const planned=frames/fps;
  const review={kind:'video',frames,fps,requested:request.seconds,checks:[]};
  let actual,seconds,sound;
  try {
    const source=await resolveVideo(assetId);
    const {streams}=await probeRegisteredMedia(source,'video',signal);
    const track=streams.find(item=>item.codec_type==='video' && !item.disposition?.attached_pic);
    if(!track)throw new Error('Video track unavailable');
    const rotate=track.side_data_list?.find(item=>Number.isFinite(item.rotation))?.rotation||0;
    if(track.width>0 && track.height>0){
      const swapped=Math.abs(rotate%180)===90;
      review.width=swapped?track.height:track.width;
      review.height=swapped?track.width:track.height;
      actual=orientation(review.width,review.height);
    }
    if(Number.isFinite(+track.duration) && +track.duration>0)seconds=+track.duration;
    sound=streams.some(item=>item.codec_type==='audio');
    if(inspectColors&&review.width*review.height<=36000000){
      try{rememberPalette(review,await videoPalette(source,seconds,signal));}
      catch{ /* A color sample is optional. */ }
    }
  } catch {review.unavailable=true;}
  function add(topic,target,value,match=target===value){
    review.checks.push({topic,target,actual:value??null,state:value==null?'uncertain':match?'match':'different'});
  }
  add('direction',orientation(width,height),actual);
  add('duration',planned,seconds,Math.abs(seconds-planned)<=1/fps+0.000001);
  add('sound',generateAudio,sound);
  return review;
}
