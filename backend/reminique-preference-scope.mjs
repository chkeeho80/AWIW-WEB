import { createHash } from 'node:crypto';
import { preferenceScene } from './reminique-scene.mjs';
import { requestWords } from './reminique-intent.mjs';

// A Director board is one project, even with hundreds of shots. Keep the
// second digest for card-level removal. Ordinary work keys stay compatible.
const digest=(surface,id)=>createHash('sha256').update(JSON.stringify([surface,id])).digest('hex');
export const projectKey=(surface,id)=>surface==='canvas'?'work:canvas:'+digest(surface,id):'work:'+digest(surface,id);
export const legacyCardKey=(board,item)=>'work:canvas:'+digest('canvas',[board.id,item.id]);
export const cardKey=(board,item)=>projectKey('canvas',board.id)+':'+digest('canvas',[board.id,item.id]);
export function projectOf(asset){
  if(!asset.startsWith('work:'))return asset; // One Home output.
  if(asset.startsWith('work:canvas:')){
    // Older card digests carry no recoverable board identity.
    return /^(work:canvas:[a-f0-9]{64}):[a-f0-9]{64}:/.exec(asset)?.[1];
  }
  return /^(work:[a-f0-9]{64}):/.exec(asset)?.[1];
}

export const genres=[
  ['jazz',/재즈|재즈풍|재즈곡|\bjazz\b/i],['lo-fi',/로우?파이|\blo[- ]?fi\b/i],
  ['hip hop',/힙합|\bhip[- ]?hop\b/i],['ballad',/발라드|\bballad\b/i],
  ['rock',/록\s*(?:음악|밴드|스타일|곡)|락\s*(?:음악|밴드|스타일|곡)|\brock\b/i],
  ['classical',/클래식|\bclassical\b/i],['ambient',/앰비언트|\bambient\b/i],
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
export function knownGenre(kind,context){
  const [,genre,...extra]=splitContext(context);
  return genre===undefined||(!extra.length&&catalog(kind).some(([key])=>key===genre));
}

// Keep the existing scene code for ordinary projects. Persist only a closed
// genre code, never a title, lyrics, dialogue, or the text used to infer it.
export function preferenceContext(kind,idea){
  const scene=preferenceScene(kind,idea);
  if(!scene)return;
  const list=catalog(kind);
  if(!list.length)return scene;
  const text=requestWords(idea.replace(/"[^"]*"|“[^”]*”|‘[^’]*’|(?<!\w)'[^']*'(?!\w)|「[^」]*」/g,' '));
  const hits=matches(list,text);
  if(hits.length>1)return;
  if(!hits.length&&list.some(([,pattern])=>pattern.test(text)))return;
  return contextOf(scene,hits[0]?.[0]);
}
