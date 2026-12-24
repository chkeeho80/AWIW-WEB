import { reconcileDraft } from './reminique-draft-meaning.mjs';
import { exactLength, requestWords } from './reminique-intent.mjs';
import { probeRegisteredMedia, effectSignal } from './reminique-media.mjs';

const words=idea=>requestWords(idea.replace(/"[^"]*"|“[^”]*”|‘[^’]*’|(?<!\w)'[^']*'(?!\w)|「[^」]*」|『[^』]*』/g,' '));
const noSoundtrack=/(?:배경\s*)?(?:음악|노래|브금|BGM|사람\s*목소리|목소리|음성|말소리|대사|나레이션|내레이션)(?:\s*(?:이나|나|와|과|도|,)\s*(?:배경\s*)?(?:음악|노래|사람\s*목소리|음성|말소리|목소리|대사))?\s*(?:은|는|도|을|를|이|가)?\s*(?:없이|없는|말고|빼고|제외)|\b(?:no|without|exclude|avoid)\s+(?:(?:any|background|human)\s+)*(?:music|songs?|speech|voices?|vocals?|dialogue|narration)(?:\s+(?:or|and)\s+(?:music|songs?|speech|voices?|vocals?|dialogue|narration))?\b/gi;
const soundtrack=/음악|노래|브금|목소리|음성|말소리|내레이션|나레이션|대사|\b(?:bgm|music|song|singing|vocals?|speech|voices?|dialogue|narration|voiceover|melody|soundtrack)\b/i;
const sources=[
  ['rain',/빗\s*소리|빗방울|비(?:가)?\s*(?:내리|오는)|장대비|소나기|폭우|이슬비|\b(?:rain(?:fall|ing|drops?)?|drizzle|downpour)\b/i],
  ['explosion',/폭발|폭파|\b(?:explosions?|blasts?)\b/i],
  ['thunder',/천둥|\bthunder(?:claps?|ing)?\b/i],
  ['wind',/바람|\b(?:winds?|gusts?|breeze)\b/i],
  ['ocean waves',/파도|\b(?:waves?|surf)\b/i],
  ['footsteps',/발(?:걸음|소리|자국\s*소리)|\b(?:footsteps?|footfalls?)\b/i],
  ['door',/(?<!창)문(?:이|을)?\s*(?:열|닫|여|두드|소리|삐걱)|\bdoors?\b/i],
  ['birds chirping',/새소리|새가\s*(?:우|지저귀)|\b(?:birds?|birdsong|chirping)\b/i],
  ['bell',/종소리|종이\s*울리|\bbells?\b/i],
  ['train',/기차|열차|\btrains?\b/i],
  ['keyboard typing',/키보드|타자\s*소리|\b(?:keyboard|typing)\b/i],
  ['click',/클릭|\bclick(?:s|ing)?\b/i],
  ['notification chime',/알림음|알림\s*소리|\b(?:chime|notification|alert)s?\b/i],
];
const distance=[['distant',/멀리|먼\s*곳|멀찍이|\b(?:distant|far(?:away)?|in the distance)\b/i],
  ['close up',/가까이|가까운|귓가|바로\s*옆|\b(?:close[- ](?:up|by)|nearby|up close)\b/i]];
const intensity=[['soft',/잔잔|작게|부드럽|부드러운|은은|살짝|조용|약하게|\b(?:soft(?:ly)?|gentl[ey]|quiet(?:ly)?|subtle|faint)\b/i],
  ['loud',/크게|강하게|강한|우렁|요란|\b(?:loud(?:ly)?|powerful|deafening)\b/i]];
function cues(text,patterns){
  const found=[];
  for(const [name,pattern] of patterns){
    const hit=pattern.exec(text);
    if(!hit)continue;
    if(/\b(?:no|not|without|avoid|exclude|instead of|never|not too)\s+(?:(?:any|a|the|too)\s+)?$/i.test(text.slice(0,hit.index)) ||
      /^\s*(?:하게|한|소리)?\s*(?:은|는|도|을|를|이|가)?\s*(?:말고|대신|아니|아닌|빼|없이|없고|없는|제외|하지\s*마|지\s*마)/.test(text.slice(hit.index+hit[0].length)))continue;
    found.push(name);
  }
  return found;
}
// A mixed soundscape cannot teach the length of one of its layers.
export const effectSources=idea=>cues(words(idea).replace(noSoundtrack,' '),sources);
export function effectSource(idea){
  const hits=effectSources(idea);
  if(hits.length===1)return hits[0];
}
export const knownEffectSource=value=>sources.some(([name])=>name===value);

export function namesSfx(idea) {
  const text=words(idea).replace(noSoundtrack,' ');
  if(soundtrack.test(text) || /영상|비디오|그림|이미지|사진|낭독|읽어|말해\s*줘|효과음\s*(?:말고|대신|없이)|\b(?:read|say|speak|tts|video|clip|photo|picture|image|without sound effects?)\b/i.test(text))return false;
  return /효과음|환경음|배경음(?!악)|폴리\s*사운드|알림음|\b(?:sfx|sound effects?|foley|ambience|ambient sounds?|soundscape)\b/i.test(text) ||
    (cues(text,sources).length>0 && /소리|\bsounds?\b/i.test(text));
}

function targets(text){
  const clean=text.replace(noSoundtrack,' ');
  const source=cues(clean,sources),goals={};
  const seconds=exactLength(text);
  if(seconds!=null)goals.sfxLength=seconds;
  if(source.length)goals.sfxSource=source;
  // Relative cues can belong to different events in a layered scene.
  if(source.length<=1){
    for(const [topic,patterns] of [['sfxDistance',distance],['sfxIntensity',intensity]]){
      const values=cues(clean,patterns);
      if(values.length===1)goals[topic]=values[0];
    }
  }
  if(clean!==text && !soundtrack.test(clean))goals.sfxIsolation='sound only, no music or speech';
  return goals;
}
function assess(draft,goals){
  const text=words(draft.prompt).replace(noSoundtrack,' ');
  return Object.entries(goals).map(([topic,target])=>{
    let state;
    if(topic==='sfxLength')state=draft.seconds==null?'missing':draft.seconds===target?'match':'different';
    else if(topic==='sfxIsolation')state=soundtrack.test(text)?'different':'match';
    else{
      const values=cues(text,topic==='sfxSource'?sources:topic==='sfxDistance'?distance:intensity);
      const expected=[target].flat();
      state=!values.length?'missing':expected.every(x=>values.includes(x)) && (topic==='sfxSource'||values.length===1)?'match':'different';
    }
    return {topic,state};
  });
}

// Retain the writer's details when they are compatible. Never paste a
// contradictory soundtrack or an unrelated replacement into the effect.
function description(draft,goals){
  // Duration goes to EmptyLatentAudio. Keep offsets and intervals in the description.
  const parts=draft.prompt.split(/[,;\n]+|(?<!\d)\.\s+/).map(x=>x.trim()).filter(Boolean);
  const kept=parts.filter(part=>{
    if(/^(?:(?:duration|length)\s*[:=]?\s*|for\s+)?\d+(?:\.\d+)?\s*(?:s|sec(?:ond)?s?|초)(?:\s+long)?\.?$/i.test(part))return false;
    const clean=part.replace(noSoundtrack,' ');
    if(soundtrack.test(clean))return false;
    const found=cues(clean,sources);
    if(goals.sfxSource && found.length && !found.some(v=>goals.sfxSource.includes(v)))return false;
    return true;
  }).map(part=>{
    for(const [topic,patterns] of [['sfxDistance',distance],['sfxIntensity',intensity]]){
      if(!goals[topic])continue;
      for(const [name,re] of patterns)if(name!==goals[topic])part=part.replace(new RegExp(re,'gi'),' ');
    }
    return part.replace(/\s+/g,' ').trim();
  }).filter(Boolean);
  const body=kept.join(', '),found=cues(body,sources);
  const missing=(goals.sfxSource||[]).filter(name=>!found.includes(name));
  if(!body && !missing.length)return '';
  const existing=cues(body,[...distance,...intensity]);
  const prefix=[goals.sfxDistance,goals.sfxIntensity].filter(value=>value && !existing.includes(value));
  return [...prefix,...missing,body].filter(Boolean).join(', ');
}

export function sfxTask(idea,receipt,language='ko'){
  const goals=targets(words(idea));
  if(goals.sfxLength!=null && !(goals.sfxLength>=1 && goals.sfxLength<=30)){
    throw Object.assign(new Error(language==='en'?'Home makes sound effects from 1 to 30 seconds.':'홈에서는 1~30초 길이의 효과음을 만들 수 있어요.'),{statusCode:400,code:'sfx-duration'});
  }
  const task={task:'home-sfx',text:idea,defaults:{}};
  if(receipt?.focus){
    task.writerTopics=()=>Object.keys(goals);
    task.prepareDraft=(brain,system,schema)=>{
      const focus=receipt.focus(brain);
      const notes=Object.entries(goals).filter(([topic])=>focus.has(topic)).map(([topic,value])=>
        topic==='sfxLength'?'seconds = '+value:[value].flat().join(', '));
      if(notes.length)return {schema,system:system+'\n\nDouble-check this sound effect: '+notes.join(', ')+'.'};
    };
  }
  task.check=(draft,brain,intent)=>{
    const proposed=draft.seconds??exactLength(words(draft.prompt));
    const seconds=goals.sfxLength??(Number.isFinite(proposed) && proposed>=1 && proposed<=30?proposed:6);
    const original=brain.kind==='none'||brain.writerReason==='original';
    const prompt=original?draft.prompt:description(draft,goals);
    if(!prompt)throw Object.assign(new Error(language==='en'?'Describe the sound effect without music or dialogue.':'음악이나 대사 없이 효과음으로 만들 소리를 알려 주세요.'),{statusCode:422,code:'sfx-prompt'});
    const result={...draft,prompt,seconds};
    reconcileDraft('sfx',idea,intent,draft,result,brain);
    return {...result,...receipt?.(result,brain,assess(draft,goals),assess(result,goals))};
  };
  return task;
}

export async function reviewSfx(resolveAudio,assetId,request,signal){
  const length={topic:'sfxLength',target:request.seconds,actual:null,state:'uncertain'};
  const audio={topic:'sfxSignal',actual:null,state:'uncertain'};
  const review={kind:'sfx',checks:[length,audio]};
  try{
    const source=await resolveAudio(assetId);
    const info=await probeRegisteredMedia(source,'audio',signal);
    const track=info.streams?.find(item=>item.codec_type==='audio');
    const duration=Number(track?.duration||info.format?.duration);
    if(!track || !Number.isFinite(duration) || duration<=0)throw new Error('Unknown effect duration');
    // A longer file is already outside Home's range. Never grade a partial decode.
    const measurement=duration<=31?await effectSignal(source,signal):null;
    await source.assertCurrent();
    signal.throwIfAborted();
    length.actual=duration;
    length.state=Math.abs(duration-request.seconds)<=.1000001?'match':'different';
    if(measurement && Math.abs(measurement.duration-duration)<=.1)Object.assign(audio,measurement.signal);
  }catch{review.unavailable=true;}
  return review;
}
