import { requestWords, instructions, memoryDirective, skipsMemory } from '../shared/reminique-reference.js';
export { requestWords, instructions, skipsMemory } from '../shared/reminique-reference.js';
import { openStyleTopics } from './reminique-style.mjs';

export const tempoBand=bpm=>bpm<90?'slow':bpm<130?'moderate':'fast';
export const durationBand=seconds=>seconds<=6?'short':seconds<=10?'mediumLength':'long';

// Normalize only numbers attached to a unit. Never rewrite the prompt, a
// quoted script or the stored source.
const ones=['','한','두','세','네','다섯','여섯','일곱','여덟','아홉'];
const tens=['','열','스물','서른','마흔','쉰','예순','일흔','여든','아흔'];
const digits='영일이삼사오육칠팔구';
function number(word){
  if(/^\d+$/.test(word))return Number(word);
  for(const [i,prefix] of tens.entries()){
    if(word.startsWith(prefix)){
      const unit=ones.indexOf(word.slice(prefix.length));
      if(unit>=0)return i*10+unit;
    }
  }
  const m=/^(?:([일이삼]?)백)?(?:([일이삼사오육칠팔구]?)십)?([일이삼사오육칠팔구]?)$/.exec(word);
  if(m)return (m[1]===undefined?0:digits.indexOf(m[1]||'일')*100)+
    (m[2]===undefined?0:digits.indexOf(m[2]||'일')*10)+digits.indexOf(m[3]);
}
export function quantities(text){
  return text.replace(/분당\s*([가-힣\d]{1,6}?)\s*박(?!물|수)/g,(raw,n)=>{
    const bpm=number(n);
    return bpm==null?raw:bpm+' BPM';
  }).replace(/(?<![가-힣\d.])([가-힣\d]{1,6}?)\s*초(?=$|[^가-힣]|로|간|만|씩|짜리|동안|마다|정도|이상|이하|이내|미만|반|부터|까지|에|의|를|는|후|뒤|전|인)(\s*반)?/g,(raw,n,half)=>{
    const seconds=number(n);
    return seconds==null?raw:(seconds+(half?0.5:0))+'초';
  });
}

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

// A request for a new approach or a specific earlier work should not
// inherit general habits. Resolving that work is a separate responsibility.
const fresh=[
  /(?:평소|기존|이전|늘\s*하던|여태|지금까지|내\s*스타일|지난번).{0,22}(?:다르게|다른|달리|반대|탈피|벗어나|벗어난|전혀\s*안)/,
  /색다르게|색다른|새롭게만|완전(?:히)?\s*새로|아예\s*새로|처음부터\s*새로|새롭게\s*처음부터|새로운\s*(?:방식|시도|접근|스타일)/,
  /\b(?:start fresh|from scratch|fresh (?:start|approach)|something (?:new|different)|(?:different (?:from|than)|unlike|opposite (?:of|to)) .{0,18}(?:usual|normal|before|last time))\b/i,
];
const experiment=/테스트용(?:으로)?|실험적|실험\s*(?:삼아|해\s*보|해\s*볼|으로|용으로)|(?:모험|도전)적(?:으로|인)|\b(?:for testing only|experiment(?:al|ally|ing)?|try something unusual)\b/i;
const resume=[
  /(?:지난번|저번|이전|어제|아까|방금|하던|작업\s*중인|앞서|이\s*작품).{0,36}(?:처럼|같이|같은|대로|떠올려|참고해|참고해서|이어받아|이어\s*(?:가|서|줘)|계속|마저)/,
  /(?:이어서|마저)\s*(?:해|하|만들|진행|작업)|(?:이전|지난|같은)\s*(?:작품|프로젝트|작업).{0,16}이어/,
  /\b(?:pick up where|continue (?:from|the previous|my last|our last)|like (?:last time|before|the previous)|same as (?:last time|before))\b/i,
];
// Limit assistance for this request without changing recording or stored
// preferences. Bind the refusal to the recommendation, not another object.
const declineSuggestion=/(?:추천|제안)[은을이도]?\s*(?:(?:좀|따로|이번엔|지금은|아예)\s*)?(?:하(?:지[는도]?|진)\s*[마말]|안\s*해(?:도\s*(?:돼|되|괜찮)|줘도\s*(?:돼|되))|필요\s*없|필요하지\s*않|됐어|없이(?!는)|그만|빼(?!지)|꺼(?!내)|끄고|금지|생략|제외)(?!\s*(?:하지|하진|지)\s*(?:마|말))/;
const declineEnglish=/\b(?:(?:do not|don't|never)\s+(?:recommend|suggest)\b|stop (?:recommending|suggesting)\b|(?:no|without|skip|disable|turn off) (?:(?:any|more|your|setting|automatic) )*(?:suggestions?|recommendations?)\b)/i;
const suggestOnly=/(?:추천|제안)만\s*(?:해|하|받|부탁)|자동(?:으로)?\s*적용(?:은|을)?\s*(?:하지\s*(?:마|말)|없이|금지)|\b(?:(?:suggest(?:ions?)?|recommend(?:ations?)?) only|only (?:suggest|recommend)|(?:do not|don't|never) (?:automatically apply|apply automatically)|no auto[- ]?apply)\b/i;
export function recommendationMode(text){
  const words=instructions(requestWords(text));
  if(declineSuggestion.test(words)||declineEnglish.test(words))return 'off';
  if(suggestOnly.test(words))return 'suggest';
}

export function skipsSuggestions(text){
  return skipsMemory(text)||recommendationMode(text)==='off';
}

export function requestIntent(words){
  words=instructions(words);
  const directive=memoryDirective(words);
  if(directive)return directive;
  if(fresh.some(pattern=>pattern.test(words)))return 'fresh';
  if(experiment.test(words))return 'experiment';
  if(resume.some(pattern=>pattern.test(words)))return 'continue';
  return 'standard';
}

// Short time codes reserve duration, never an unrelated aspect ratio.
const timing=/(?:(?:재생\s*시간|영상\s*(?:길이|시간)|러닝\s*타임|총\s*길이|duration|runtime)\s*(?:은|는|이|가|을|를|[:=])?\s*\d{1,2}|(?<![\d:])00):[0-5]\d(?:\.[0-9]+)?(?!\d)/gi;
const writtenTime=/(?:화면에|시계에?|자막에?)\s*\d\d?:[0-5]\d(?:이?라는\s*(?:시각|시간|글자|문구)|\s*(?:표시|출력))/g;
export const shape=/(?:화면|프레임|구도|캔버스|사진|이미지|영상)(?:은|는|을|를|이|가|의|비|비율)?\s*(?:(?:옆|위아래)으로\s*(?:긴|길|넓)|(?:너비|폭|넓이|높이).{0,9}(?:너비|폭|넓이|높이))|(?:(?:옆|위아래|좌우)(?:으?로)\s*(?:긴|길쭉한|넓은)|(?:너비|높이|폭)보다\s*(?:너비|높이|폭)가?\s*긴)\s*(?:직사각형|화면|구도|프레임|포스터|(?:휴대폰\s*)?배경화면|(?:극장\s*)?스크린)|가로(?!등|수)|세로|정사각|와이드|수직형|수평형|스마트폰용|휴대폰용|모바일용|\b(?:landscape|portrait|square|horizontal|vertical|widescreen|phone format|wide format)\b|\d+\s*(?:[:x×]|대|by)\s*\d+/i;
export const duration=/\d+(?:\.\d+)?\s*(?:초|분|[- ]?seconds?\b|minutes?\b|secs?\b|s\b)|(?:^|\s)(?:한|두|세|네|다섯|여섯|일곱|여덟|아홉|열(?:한|두|세|네|다섯)?|십[일이삼사오육칠팔구]?)\s*(?:초|분)|짧|(?<!(?:옆|위아래)으로 |(?:너비|높이|폭|넓이|세로|가로)보다 )(?:긴 |길게)|\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen)[- ](?:sec(?:ond)?s?|minutes?)\b|\b(?:short|long|brief)\b/i;
export const audio=/무음|소리|오디오|음성|대사|더빙|효과음|유성\s*영상|나레이션|내레이션|묵음|사운드|배경\s*음|음악|음향\s*(?:을|은|도|이)?\s*(?:넣|켠|켜|끈|끄|빼|추가|없이|있는|있게|없게|살려|들리)|\b(?:audio|silent|sound|muted?|dialogue|voiceover|speech|music|soundtrack|bgm|sfx)\b/i;
export const tempo=/분당.{0,12}박(?!물|수)|초\s*마다.{0,10}박|메트로놈(?:은|을|이|에|\s*속도)?\s*[:=]?\s*\d{1,3}|\bbpm\b|\d+\s*bpm|템포|박자|빠르|빠른|느리|느린|속도|\b(?:tempo|slow|fast|upbeat|uptempo|downtempo|allegro|adagio)\b/i;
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
  const directions=words.replace(writtenTime,' ');
  const dimensions=directions.replace(timing,' ');
  if(dimensions!==directions)specified.push('duration');
  const noMusic=/(?:음악|배경\s*음악?|bgm)\s*(?:을|은|도)?\s*(?:없이|빼|제외)|\b(?:without|no) (?:background )?music\b/i.test(words);
  if(noMusic)specified.push('sound','tempo');
  const measured=quantities(dimensions);
  for(const [key,pattern] of Object.entries({framing:shape,duration,sound:audio,tempo,hair})){
    if(pattern.test(measured))specified.push(key);
  }
  const result=openTopics(topics,intent,specified);
  if(includeStyle && intent==='standard'){
    const domains=noMusic?[...topics].filter(key=>key!=='tempo'):[...topics];
    for(const topic of openStyleTopics(domains,instructions(words))) result.add(topic);
  }
  return result;
}
