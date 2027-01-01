import { reconcileDraft } from './home-draft-meaning.mjs';
import { requestWords } from './request-words.mjs';
import { alignShot, framing } from './home-picture.mjs';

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
function exactSeconds(text) {
  const hits=[...text.matchAll(secondsPattern)];
  if(hits.length!==1 || /\d\s*(?:분|[-~–〜]|에서|부터|내지|to\s+\d)\s*$|(?:처음|마지막|약|최대|최소|\b(?:at|after|first|last|within|under|over|not|every|minutes?))\s*$/i.test(text.slice(0,hits[0].index)))return;
  const [raw,value]=hits[0];
  if(/^\s*(?:후|뒤|전|간격|마다|부터|까지|동안만|지나|시점|이내|이상|이하|미만|말고|대신|에(?!\s*맞)|[~–-]|\b(?:later|before|after|into|mark)\b)/i.test(text.slice(hits[0].index+raw.length)))return;
  return Number.isFinite(+value)?Number(value):Math.max(numbers.indexOf(value.toLowerCase()),korean.indexOf(value));
}
function requestedSound(text) {
  const off=/(?<![가-힣])(?:무음|묵음|(?:소리|오디오|사운드|음향)\s*[를을는은도]?\s*(?:없이|없게|빼|끄|꺼|제외|없음))|\b(?:silent|muted|mute|(?:no|without) (?:any )?(?:sound|audio))\b/i.test(text);
  const on=/(?:소리|오디오|사운드|음향)\s*[를을는은도와가]?\s*(?:넣|켜|켠|포함|추가|있게|있는|살려|들리|함께)|유성\s*영상|\b(?:with|include|add|enable) (?:the |some )?(?:audio|sound)\b/i.test(text);
  if(off===on || /무음\s*(?:은|으로|이)?\s*(?:말고|아니|아닌|대신|하지)|\b(?:not|never|avoid) (?:a )?(?:silent|muted|mute)\b/i.test(text))return;
  return on;
}
export function videoTask(idea) {
  const text=words(idea);
  const seconds=exactSeconds(text), audio=requestedSound(text);
  const shape=framing(text.replace(/(가로|세로|정사각형?)(?=영상|비디오|쇼츠|릴스)/g,'$1 ')
    .replace(/\b(vertical|horizontal|portrait|landscape|square)[- ](?:video|clip|reel)s?\b/gi,'$1 format'));
  return {seconds,check(draft,brain,intent){
    const result={...draft,shape:shape||draft.shape||'landscape',
      seconds:seconds??(draft.seconds>=3 && draft.seconds<=15?draft.seconds:6),generateAudio:audio??draft.generateAudio!==false};
    if(brain.kind==='none')return result;
    result.prompt=alignShot(text,result.prompt,shape);
    reconcileDraft('video',idea,intent,result,brain);
    return result;
  }};
}
