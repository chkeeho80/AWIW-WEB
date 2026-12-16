import { keyOf } from './reminique-creation.mjs';

// A use and a deliverable must occur together. Do not use the chosen
// candidate, aesthetic similarity, an AI answer or a gap in time as a cue.
const uses=[
  /동화책|그림책|아동도서|\b(?:storybook|picture book|children's book)\b/i,
  /공연|콘서트|연주회|축제|\b(?:concert|recital|festival)\b/i,
  /브이로그|\bvlogs?\b/i,
  /다큐(?:멘터리)?|\bdocumentar(?:y|ies)\b/i,
  /강의|학습용|수업용|\b(?:lesson|lecture|tutorial)\b/i,
  /오디오북|낭독회|\baudiobooks?\b/i,
  /제품\s*(?:광고|홍보|소개)|상품\s*(?:광고|홍보|소개)|\b(?:product ad|commercial)\b/i,
  /게임(?:용|의|에서|에|을|\s|$)|\b(?:game|gaming)\b/i,
  /팟캐스트|\bpodcasts?\b/i,
  /결혼식|웨딩|\b(?:wedding|bridal)\b/i,
];
const deliverable=/표지|삽화|포스터|티켓|썸네일|배너|일러스트|키\s*비주얼|홍보\s*영상|영상|예고편|인트로|오프닝|엔딩|트레일러|배경\s*음악|음악|사운드트랙|나레이션|내레이션|음성|더빙|효과음|발소리|환경음|\b(?:covers?|illustrations?|posters?|tickets?|thumbnails?|banners?|videos?|trailers?|intros?|music|soundtracks?|bgm|narration|voice[ -]?over|sound effects?|sfx)\b/i;
const indirect=/[?？]|처럼|같은|참고|비교|예시|방법|설명|번역|가정|라고\s*(?:쓰|적|말)|(?:을|를)\s*(?:보는|바라보|들고|붙이|보며|읽는|듣는)|라는\s*(?:말|문구|대사|글자)|말고|아니|대신|지[는도]?\s*(?:마|말|않)|(?:^|\s)(?:안|못)\s*(?:해|하|만들)|\b(?:not|don't|like|instead|study|example|compare|reference|explain|translate|without|if)\b/i;

export function useCue(words){
  if(!deliverable.test(words)||indirect.test(words))return;
  const hits=uses.flatMap((pattern,i)=>pattern.test(words)?[i]:[]);
  if(hits.length)return hits.length===1?hits[0]:undefined;

  // Open-ended destination phrases, e.g. "미술관용 안내 음성". Keep only
  // a digest, never an inferred title or the text of a request.
  const destinations=new Set();
  for(const match of words.matchAll(/(?:^|\s)([가-힣]{2,24}|[a-z0-9_-]{1,24})(?:용|에\s*(?:쓸|사용할|들어갈))\s+/gi)){
    if(/^(?:참고|연습|테스트|확인|임시|비교)$/.test(match[1]))return;
    destinations.add(match[1].toLowerCase());
  }
  if(destinations.size===1)return keyOf('choice-use',destinations.values().next().value);
}

// A direction change needs comparable evidence. Replacing part of a
// reference set, switching medium, or changing only style is inconclusive.
function compare(a,b){
  if(a.use!==undefined&&b.use!==undefined)return a.use===b.use?'same':'different';
  if(!a.refs||!b.refs)return;
  if(a.refs.length===b.refs.length&&a.refs.every(ref=>b.refs.includes(ref)))return 'same';
  if(a.refs.every(ref=>!b.refs.includes(ref)))return 'different';
}

export function moveTo(state,destination){
  if(state.current!==destination){
    state.previous=state.current;
    state.current=destination;
  }
}

// Each completed user turn runs once, irrespective of preview count. Only
// use identifiers, anonymous reference receipts and message sequences are
// retained in the bounded room cache. Nothing gets appended to the prompt.
export function inferPurpose(state,seq,cue){
  const {current,known,pending}=state;
  state.pending=undefined;
  if(cue.use===undefined&&!cue.refs)return current;
  const active=known.get(current);
  const match=active&&compare(active,cue);
  if(!active||(!active.confirmed&&match==='different')){
    if(known.size>=12&&!active)known.delete(known.keys().next().value);
    known.set(current,cue);
    return current;
  }
  if(match==='same'){
    known.set(current,{...active,confirmed:true});
    return current;
  }
  if(match!=='different')return current;

  const prior=[...known].filter(([,item])=>item.confirmed&&compare(item,cue)==='same');
  if(prior.length===1){
    moveTo(state,prior[0][0]);
    return state.current;
  }
  // A possible detour gets its own numeric slot immediately. Only a
  // second consecutive matching request changes the default for later
  // unmarked turns. Ambiguous returns cannot select a past project.
  if(pending&&compare(pending,cue)==='same'){
    if(known.size>=12)known.delete(known.keys().next().value);
    known.set(pending.seq,{...pending,confirmed:true});
    moveTo(state,pending.seq);
    return state.current;
  }
  state.pending={seq,...cue};
  return seq;
}
