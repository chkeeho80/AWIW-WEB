import { fitsCreationRole, subjects } from '../shared/reminique-creation-role.js';
import { effectPattern, effectSource, knownEffectSource } from './reminique-sfx.mjs';
import { cardAnchor, keyOf } from './reminique-keys.mjs';
import { preferenceScene } from './reminique-scene.mjs';
import { requestWords } from './reminique-intent.mjs';

// A Director board is one project, even with hundreds of shots. Keep the
// second digest for card-level removal. Ordinary work keys stay compatible.
export const projectKey=(surface,id)=>surface==='canvas'?'work:canvas:'+keyOf(surface,id):'work:'+keyOf(surface,id);
export const legacyCardKey=(board,item)=>'work:canvas:'+cardAnchor(board,item);
export const canvasWorkKey=(boardKey,anchor)=>'work:canvas:'+boardKey+':'+anchor;
export const cardKey=(board,item)=>canvasWorkKey(keyOf('canvas',board.id),cardAnchor(board,item));
export function projectOf(asset){
  if(!asset.startsWith('work:'))return asset; // One Home output.
  if(asset.startsWith('work:canvas:')){
    // Older card digests carry no recoverable board identity.
    return /^(work:canvas:[a-f0-9]{64}):[a-f0-9]{64}:/.exec(asset)?.[1];
  }
  return /^(work:[a-f0-9]{64}):/.exec(asset)?.[1];
}

export const genres=[
  ['jazz',subjects.jazz],['lo-fi',/로우?파이|\blo[- ]?fi\b/i],
  ['hip hop',/힙합|\bhip[- ]?hop\b/i],['ballad',/발라드|\bballad\b/i],
  ['rock',subjects.rock],
  ['classical',subjects.classical],['ambient',/앰비언트|\bambient\b/i],
  ['electronic',/전자\s*음악|\belectronic\b/i],['pop',/(?<![가-힣])팝(?:송|음악)?|\bpop\b/i],
];
const visual=[
  ['horror',/공포\s*(?:영화|물|장르|스타일|분위기|연출|영상)|호러|\bhorror\b/i],
  ['thriller',/스릴러|\bthriller\b/i],['romance',/로맨스|멜로\s*(?:물|영화)|\bromance\b/i],
  ['comedy',/코미디|코메디|\bcomedy\b/i],['fantasy',/판타지|\bfantasy\b/i],
  ['sciFi',/공상\s*과학|(?:^|[^a-z])sf(?![a-z])|\bsci[- ]?fi\b|\bscience fiction\b/i],
  ['documentary',/다큐멘터리|다큐\s*(?:영화|장르|스타일|영상)|\bdocumentary\b/i]
];
function matches(list,text){
  return list.filter(([,pattern])=>{
    const hit=text.match(pattern);
    return hit && !/\b(?:not|avoid|without|no|instead of)\s+$/i.test(text.slice(0,hit.index)) &&
      !/^\s*(?:은|는|를|을)?\s*(?:말고|제외|대신|아닌|없이|빼고)/.test(text.slice(hit.index+hit[0].length));
  });
}
export const musicGenres=text=>matches(genres,text);
const catalog=kind=>kind==='music'?genres:['image','video'].includes(kind)?visual:[];
export const splitContext=context=>context.split(':');
export const contextOf=(scene,genre)=>genre?scene+':'+genre:scene;
// Keep the existing scene:category key for ordinary work. Purpose is part
// of the same exact-match key at recording, retrieval and confirmation.
const purposes=[
  ['poster',['image'],/포스터|\bposters?\b/i],
  ['thumbnail',['image'],/썸네일|섬네일|\bthumbnails?\b/i],
  ['opening',['video','music'],/오프닝|인트로|\b(?:opening (?:credits|sequence|theme)|intro)\b/i],
  ['ending',['video','music'],/엔딩|아웃트로|\b(?:ending (?:credits|sequence|theme)|outro)\b/i],
  ['trailer',['video','music'],/예고편|트레일러|\btrailer\b/i],
  ['loop',['video','music','sfx'],/루프(?!탑)|반복\s*재생|\bloop(?:s|ing)?\b/i],
  ['single',['sfx'],/단발|원샷|한\s*번만|\bone[- ]shot\b/i],
];
const purposeCatalog=new Map();
for(const [key,kinds,pattern] of purposes){
  for(const kind of kinds){
    if(!purposeCatalog.has(kind))purposeCatalog.set(kind,[]);
    purposeCatalog.get(kind).push([key,pattern]);
  }
}
const purposesFor=kind=>purposeCatalog.get(kind)||[];
export function knownGenre(kind,context){
  const [,tag,...extra]=splitContext(context);
  if(tag===undefined)return true;
  const [category,purpose,...rest]=tag.split('+');
  if(extra.length||rest.length||!tag)return false;
  if(purpose!==undefined&&!purposesFor(kind).some(([key])=>key===purpose))return false;
  if(kind==='sfx')return knownEffectSource(category);
  return category?catalog(kind).some(([key])=>key===category):!!purpose;
}

// Only closed codes may enter memory. Unknown or layered effects never
// fall back to undifferentiated legacy durations.
export function preferenceContext(kind,idea){
  const scene=preferenceScene(kind,idea);
  if(!scene)return;
  const list=catalog(kind),uses=purposesFor(kind);
  if(!uses.length&&!list.length)return scene;
  const text=requestWords(idea.replace(/"[^"]*"|“[^”]*”|‘[^’]*’|(?<!\w)'[^']*'(?!\w)|「[^」]*」|『[^』]*』/g,' '));
  const hits=matches(list,text),intent=matches(uses,text);
  if(hits.length>1||intent.length>1)return;
  if(!hits.length&&list.some(([,pattern])=>pattern.test(text)))return;
  if(!intent.length&&uses.some(([,pattern])=>pattern.test(text)))return;
  const category=kind==='sfx'?effectSource(idea):hits[0]?.[0];
  if(kind==='sfx'&&!category)return;
  const key=kind==='image'?scene:kind==='video'?intent[0]?.[0]:category;
  const anchor=kind==='sfx'?effectPattern(category):kind==='music'?hits[0]?.[1]:intent[0]?.[1];
  if(!fitsCreationRole(kind,key,text,anchor))return;
  return contextOf(scene,intent.length?(category||'')+'+'+intent[0][0]:category);
}
