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

// Treat an attributed line of dialogue or a caption as content. A quoted
// instruction on its own is still a request. Keep the surrounding words.
const quoted=/"[^"]*"|“[^“”]*”|「[^「」]*」|(?<!\w)'[^']*'(?!\w)/g;
export function instructions(words){
  return words.replace(quoted,(part,index)=>{
    const before=words.slice(Math.max(0,index-24),index),after=words.slice(index+part.length,index+part.length+24);
    return /(?:대사|자막|문구|가사|제목|간판|caption|lyrics|dialogue|title|\bsign (?:reading|saying|that (?:reads|says)))(?:은|는|로|에|으로)?\s*[:=]?\s*$/i.test(before)||
      /^\s*(?:이?(?:라는|란)\s*(?:글자|문구|대사|자막|제목|간판|가사|글씨)|이?라고\s*(?:쓴|적|말하는|말해|쓰|읽|붙))/.test(after)?' ':part;
  });
}

// A subject can have particles, a time qualifier and a noun describing
// the preference. Consume those parts, but stop at an unrelated object.
// For instance, "내 취향은 반영하고 불은 꺼 줘" is not a memory veto.
// "세로 사진은 선호하지 않아요" is feedback about the picture.
const reference=/개인화|메모리|레미니크|기억|취향|선호(?!\s*(?:하[지진]|안\s*[해했하]))(?:도|하는)?|(?:내|제|나의|저의)\s*스타일|이전|기존|최근|과거|예전|지난|평소|그동안|기록|이력|흐름|아무\s*것도|어떤\s*것도|(?:전에|아까|늘)\s*(?:하던|고른|선택한|쓴|쓰던)/g;
const attribute=/^(?:작업|창작|프로젝트|작품|요청|설정|옵션|기능|스타일|방식|패턴|정보|데이터|내용|기본값|값|결과|선택|기반|추천|거|것|건(?!너)|걸|하던|쓰던|쓰는|쓴|사용하던|고른|선택한|골랐던|만든|만들던|배운|학습한)/;
const qualifier=/^(?:이번|오늘|자주|지금|잠시|잠깐|아예|전혀|절대|전부|모두|다시|다|좀|따로|일단|그냥|더 이상|자동으로|신경|따라)/;
const particle=/^(?:이라고|라고|에서는|에선|에서|에는|엔|으로|처럼|대로|같이|와 같이|까지|[은는을를이가의에도로만:])/;
const operation=/^(?:기억|참고|참조|반영|사용|활용|전달|적용|학습|저장|기록|수집|분석|공유|추천|개인화|고려|추가|생각|판단|추적)/;
const decline=/^(?:무시|말고|빼|배제|제외|없이|잊|꺼(?!내)|끄|끈\s*(?:채|상태)|비활성|차단|중지|중단|해제|건너\s*뛰|금지|상관없|관계없|생략|패스|스킵|필요\s*없|off\b)/i;
const keep=/^(?:(?:무시|제외|차단|비활성화|해제|배제|생략)\s*하|끄|빼|잊|건너뛰|꺼\s*두)(?:지|진)/;
const negated=/^(?:안\s*(?:쓰|써|썼|하|해|했|넣|보|봤|남|배|따르|따라)|(?:쓰|넣|남기|보|담|따르|따라가|보내|불러오|배우|꺼내|건드리|하)(?:지[는도]?|진)\s*(?:마|말|않))/;
function refusesReference(words){
  for(const hit of words.matchAll(reference)){
    const start=hit.index+hit[0].length;
    let rest=words.slice(start,start+72).trimStart();
    while(rest){
      if(negated.test(rest)||(!keep.test(rest)&&decline.test(rest)))return true;
      const token=attribute.exec(rest)||qualifier.exec(rest)||particle.exec(rest)||operation.exec(rest);
      if(!token)break;
      rest=rest.slice(token[0].length).trimStart();
    }
  }
  return false;
}

const noMemory=[
  /(?:기억|학습|기록|개인화|참고|참조|저장)\s*(?:에\s*넣|해\s*두|하)지(?:는|도)?\s*(?:마|말|않)|(?:학습|기록|기억|개인화|참고|참조)\s*(?:없이|금지)/,
  /(?:이건|이걸|이번엔)\s*배우지\s*[마말]|학습\s*데이터로\s*쓰지\s*[마말]/,
  /(?:기억|학습|기록|저장)\s*(?:안\s*(?:해|했|하)|하진\s*(?:마|말|않))/,
  /\b(?:ignore|skip|avoid using|without|exclude|disable|turn off|disregard|forget|(?:do not|don't|never) (?:use|take|share|apply|consider|remember|refer to|consult|reference|rely on|follow)|no)\b[^.,;!?]{0,36}\b(?:memor(?:y|ies)|preferences?|usual|patterns?|reminique|personali[sz]ation|(?:past|previous) (?:work|choices)|history)\b/i,
  /\b(?:(?:do not|don't|never) (?:record|remember|log|track|save|store|learn from|train on|personali[sz]e)|no (?:recording|tracking))\b/i,
  /\b(?:do not|don't) (?:use|reference|consult|consider) anything\b/i,
];
const temporary=/(?:오늘(?:\s*하루)?|이번(?:에|\s*한\s*번)?|딱\s*한\s*번|(?:이|이번)\s*(?:작업|작품|프로젝트|장면|요청)(?:에서|에))만(?!큼은?\s*아니)|일회성|\b(?:one[- ]off|just (?:this once|this time|for today)|for today only)\b/i;

function memoryDirective(words){
  if(noMemory.some(pattern=>pattern.test(words))||refusesReference(words))return 'ignore';
  if(temporary.test(words))return 'experiment';
}
export function skipsMemory(text){
  return !!memoryDirective(instructions(requestWords(text)));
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
export const shape=/(?:화면|프레임|구도|캔버스|사진|이미지|영상)(?:은|는|을|를|이|가|의|비|비율)?\s*(?:(?:옆|위아래)으로\s*(?:긴|길|넓)|(?:너비|폭|넓이|높이).{0,9}(?:너비|폭|넓이|높이))|(?:옆|위아래)으로\s*(?:긴|길쭉한)\s*(?:직사각형|화면|구도|프레임)|가로(?!등|수)|세로|정사각|와이드|수직형|수평형|스마트폰용|휴대폰용|모바일용|\b(?:landscape|portrait|square|horizontal|vertical|widescreen|phone format|wide format)\b|\d+\s*(?:[:x×]|대|by)\s*\d+/i;
export const duration=/\d+(?:\.\d+)?\s*(?:초|분|[- ]?seconds?\b|minutes?\b|secs?\b|s\b)|(?:^|\s)(?:한|두|세|네|다섯|여섯|일곱|여덟|아홉|열(?:한|두|세|네|다섯)?|십[일이삼사오육칠팔구]?)\s*(?:초|분)|짧|(?<!(?:옆|위아래)으로 |(?:너비|높이|폭|넓이|세로|가로)보다 )(?:긴 |길게)|\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen)[- ](?:sec(?:ond)?s?|minutes?)\b|\b(?:short|long|brief)\b/i;
export const audio=/무음|소리|오디오|음성|대사|더빙|효과음|유성\s*영상|나레이션|내레이션|묵음|사운드|배경\s*음|음악|음향\s*(?:을|은|도|이)?\s*(?:넣|켠|켜|끈|끄|빼|추가|없이|있는|있게|없게|살려|들리)|\b(?:audio|silent|sound|muted?|dialogue|voiceover|speech|music|soundtrack|bgm|sfx)\b/i;
export const tempo=/분당\s*\d{1,3}\s*박|메트로놈(?:은|을|이|에|\s*속도)?\s*[:=]?\s*\d{1,3}|\bbpm\b|\d+\s*bpm|템포|박자|빠르|빠른|느리|느린|속도|\b(?:tempo|slow|fast|upbeat|uptempo|downtempo|allegro|adagio)\b/i;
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
  for(const [key,pattern] of Object.entries({framing:shape,duration,sound:audio,tempo,hair})){
    if(pattern.test(dimensions))specified.push(key);
  }
  const result=openTopics(topics,intent,specified);
  if(includeStyle && intent==='standard'){
    const domains=noMusic?[...topics].filter(key=>key!=='tempo'):[...topics];
    for(const topic of openStyleTopics(domains,instructions(words))) result.add(topic);
  }
  return result;
}
