import { directive, distances, expressionAllowed } from './reminique-expression.mjs';
import { knownSettings } from './reminique-combinations.mjs';

// Closed vocabulary only. Never persist the prompt, dialogue or free-form tags.
const purposes={
  image:{film:/영화\s*(?:홍보|광고)|\bmovie promotion\b/i,travel:/여행사|관광\s*홍보|\btravel agency\b/i},
  video:{lesson:/강의|강좌|\blecture\b/i,horror:/공포\s*체험|\bhorror experience\b/i},
  music:{study:/공부|학습용|\bstudy(?:ing)?\b/i,exercise:/달리기|운동용|\bworkout\b/i},
  voice:{story:/동화|오디오북|\baudiobook\b/i,counsel:/상담|\bcounsel(?:l)?ing\b/i},
  sfx:{sleep:/수면용|숙면|\bsleep\b/i,chase:/추격|\bchase\b/i}
};
const daylight={day:/(?<![가-힣])낮(?:에|의|시간|풍경)?(?![가-힣])|\bdaytime\b/i,
  night:/(?<![가-힣])밤(?:에|의|시간|풍경)?(?![가-힣])|야경|\bnight(?:time)?\b/i};
const codes=(group,text)=>Object.keys(group).filter(k=>group[k].test(text));

export function useContext(kind,idea,blocked,fixed){
  const text=directive(kind,idea);
  const tags=codes(purposes[kind]||{},text);
  const light=kind==='image'||kind==='video'?codes(daylight,text):[];
  const distance=kind==='sfx'?distances(text):[];
  const {seconds,generateAudio}=knownSettings(kind,text,fixed);
  const sound=generateAudio??(/대사\s*(?:가\s*)?있는/.test(text)?true:undefined);
  const result={};
  if(tags.length)result.purpose=tags[0];
  if(light.length)result.light=light[0];
  if(distance.length)result.distance=distance[0];
  if(kind==='music'&&Number.isFinite(seconds))result.seconds=seconds;
  if(kind==='video'&&typeof sound==='boolean')result.generateAudio=sound;
  if(tags.length>1||light.length>1||distance.length>1||
     Object.keys(result).length&&/(?:말고|아닌|제외|\b(?:not|except|instead)\b)/i.test(text)||
     distance.length&&!expressionAllowed(kind,'distance',blocked)||
     result.seconds!=null&&(blocked.has('musicLength')||blocked.has('legacySeconds'))||
     result.generateAudio!=null&&blocked.has('sound'))return '!';
  return JSON.stringify(result);
}

// A missing legacy condition can only be verified by another checked field
// from the very same output. Never infer it from neighbouring works.
export function contextMatches(row,requested,sibling){
  if(row.scene==='general'&&['shape','seconds','generateAudio','bpm'].includes(row.field))return false;
  if(requested==='!'||row.conditions==='!')return false;
  const stored=JSON.parse(row.conditions||'{}'),wanted=JSON.parse(requested);
  for(const key of new Set([...Object.keys(stored),...Object.keys(wanted)])){
    if(key===row.field)continue;
    if(stored[key]===wanted[key])continue;
    if(stored[key]!==undefined||!['seconds','generateAudio','distance'].includes(key)||
       sibling(key)!==wanted[key])return false;
  }
  return true;
}
