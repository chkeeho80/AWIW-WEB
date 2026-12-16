import { openStyleTopics } from './reminique-style.mjs';

// A single full clip length, not a timestamp, time range or repeated interval.
export function exactLength(text) {
  const hits=[...text.matchAll(/(?<![\d.:])(?:(\d+(?:\.\d+)?)\s*(?:분(?!위기)|-?min(?:ute)?s?\b)(?:\s*(\d+(?:\.\d+)?)\s*(?:초|-?sec(?:ond)?s?\b|s\b))?|(\d+(?:\.\d+)?)\s*(?:초(?!록|점|원|상|보)|-?sec(?:ond)?s?\b|s\b))/gi)];
  if(hits.length!==1)return;
  const [raw,min,sec,only]=hits[0];
  const index=hits[0].index;
  if(/(?:처음|마지막|최대|최소|인트로|전주|후렴|간주|도입부|뒤|첫|\d\s*[-~〜–]|\b(?:at|after|first|last|under|over|intro|outro|every))\s*$/i.test(text.slice(0,index)) ||
    /^\s*(?:후|뒤|간격|부터|마다|이내|이상|이하|말고|대신|에|인트로|전주|후렴|간주|도입부|[~–-]|\b(?:intro|outro|later|before|after|into)\b)/i.test(text.slice(index+raw.length)))return;
  return only?Number(only):Number(min)*60+Number(sec||0);
}

// One turn only. These constraints narrow what an existing reference
// setting allows. They never create a preference or change a saved setting.
export const requestWords=text=>text.normalize('NFKC').replace(/[’‘]/g,"'").replace(/\s+/g,' ').trim();

const optOut=[
  /평소(?:처럼|대로|같이|와\s*같이)\s*말고/,
  /(?:기억|레미니크|취향|기존|평소(?!처럼|대로|같이|와\s*같이)|이전|흐름|과거|지난\s*기록).{0,24}(?:무시|쓰지|말고|빼|배제|끄|꺼|제외|없이|잊고|보내지|(?:반영|사용|활용|전달|참고)\s*하지|상관없|관계없)/,
  /(?:아무\s*것도|어떤\s*(?:것|기록)도|아무런?\s*기록도).{0,10}(?:참고|반영|사용|활용)\s*하지\s*[마말]/,
  /(?:기억|개인화|기록|참고)\s*하지\s*[마말]|(?:개인화|참고)\s*없이|(?:기억|기록|취향|개인화)\s*(?:사용|참고|반영)?\s*금지/,
  /\b(?:ignore|without|exclude|disregard|forget|(?:do not|don't) (?:use|share|apply|consider|remember|refer to)|no)\b.{0,30}\b(?:memor(?:y|ies)|preferences?|usual|patterns?|reminique|personalization|past work|history)\b/i,
  /\b(?:do not|don't) (?:use|reference|consult|consider) anything\b/i,
];
export function skipsMemory(text){
  const words=requestWords(text);
  return optOut.some(pattern=>pattern.test(words));
}

// A request for a new approach or a specific earlier work should not
// inherit general habits. Resolving that work is a separate responsibility.
const fresh=[
  /(?:평소|기존|이전|늘\s*하던|여태|지금까지|내\s*스타일|지난번).{0,22}(?:다르게|다른|달리|반대|탈피|벗어나|벗어난|전혀\s*안)/,
  /색다르게|색다른|새롭게만|완전(?:히)?\s*새로|아예\s*새로|처음부터\s*새로|새롭게\s*처음부터|새로운\s*(?:방식|시도|접근|스타일)/,
  /\b(?:start fresh|from scratch|fresh (?:start|approach)|something (?:new|different)|(?:different (?:from|than)|unlike|opposite (?:of|to)) .{0,18}(?:usual|normal|before|last time))\b/i,
];
const experiment=/이번(?:에|\s*한\s*번)?만(?:큼은)?|일회성|테스트용(?:으로)?|\b(?:one[- ]off|just (?:this once|this time|for today)|for testing only)\b|실험적|실험\s*(?:삼아|해\s*보|해\s*볼|으로|용으로)|(?:모험|도전)적(?:으로|인)|\b(?:experiment(?:al|ally|ing)?|try something unusual)\b/i;
const resume=[
  /(?:지난번|저번|이전|어제|아까|방금|하던|작업\s*중인|앞서|이\s*작품).{0,36}(?:처럼|같이|같은|대로|떠올려|참고해|참고해서|이어받아|이어\s*(?:가|서|줘)|계속|마저)/,
  /(?:이어서|마저)\s*(?:해|하|만들|진행|작업)|(?:이전|지난|같은)\s*(?:작품|프로젝트|작업).{0,16}이어/,
  /\b(?:pick up where|continue (?:from|the previous|my last|our last)|like (?:last time|before|the previous)|same as (?:last time|before))\b/i,
];
export function requestIntent(words){
  if(optOut.some(pattern=>pattern.test(words)))return 'ignore';
  if(fresh.some(pattern=>pattern.test(words)))return 'fresh';
  if(experiment.test(words))return 'experiment';
  if(resume.some(pattern=>pattern.test(words)))return 'continue';
  return 'standard';
}

export const shape=/가로(?!등|수)|세로|정사각|와이드|수직형|수평형|스마트폰용|휴대폰용|모바일용|\b(?:landscape|portrait|square|horizontal|vertical|widescreen|phone format|wide format)\b|\d+\s*(?:[:x×]|대|by)\s*\d+/i;
export const duration=/\d+(?:\.\d+)?\s*(?:초|분|[- ]?seconds?\b|minutes?\b|secs?\b|s\b)|(?:^|\s)(?:한|두|세|네|다섯|여섯|일곱|여덟|아홉|열(?:한|두|세|네|다섯)?|십[일이삼사오육칠팔구]?)\s*(?:초|분)|짧|긴 |길게|\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen)[- ](?:sec(?:ond)?s?|minutes?)\b|\b(?:short|long|brief)\b/i;
export const audio=/무음|소리|오디오|음성|대사|더빙|효과음|유성\s*영상|나레이션|내레이션|묵음|사운드|배경\s*음|음악|음향\s*(?:을|은|도|이)?\s*(?:넣|켠|켜|끈|끄|빼|추가|없이|있는|있게|없게|살려|들리)|\b(?:audio|silent|sound|muted?|dialogue|voiceover|speech|music|soundtrack|bgm|sfx)\b/i;
export const tempo=/\bbpm\b|\d+\s*bpm|템포|박자|빠르|빠른|느리|느린|속도|\b(?:tempo|slow|fast|upbeat|uptempo|downtempo|allegro|adagio)\b/i;
const hair=/머리색|머리\s*색|헤어\s*컬러|염색|[금흑백갈적은]발|(?:검|검정|검은|갈색|금색|붉은|빨간|은색|색)\s*(?:머리|헤어)|\b(?:hair|blonde?|brunette|redhead|bald|haired)\b/i;

// A framing constraint applies to both generated and explicitly picked
// examples. Neither can stand in for the other when the field is fixed.
const fields={direction:'framing',pickedVideo:'framing',imageShape:'framing',pickedImage:'framing',
  tempo:'tempo',duration:'duration',sound:'sound',hair:'hair',medium:'medium'};
export function openTopics(topics,intent,specified){
  if(intent!=='standard')return new Set();
  return new Set([...topics].filter(topic=>Object.hasOwn(fields,topic)&&!specified.includes(fields[topic])));
}
export function automaticTopics(topics,text,includeStyle=false){
  const words=requestWords(text),intent=requestIntent(words);
  const specified=[];
  const noMusic=/(?:음악|배경\s*음악?|bgm)\s*(?:을|은|도)?\s*(?:없이|빼|제외)|\b(?:without|no) (?:background )?music\b/i.test(words);
  if(noMusic)specified.push('sound','tempo');
  for(const [key,pattern] of Object.entries({framing:shape,duration,sound:audio,tempo,hair})){
    if(pattern.test(words))specified.push(key);
  }
  const result=openTopics(topics,intent,specified);
  if(includeStyle && intent==='standard'){
    const domains=noMusic?[...topics].filter(key=>key!=='tempo'):[...topics];
    for(const topic of openStyleTopics(domains,words)) result.add(topic);
  }
  return result;
}
