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
const reference=/개인화|메모리|레미니크|기억|취향|선호(?!\s*(?:하[지진]|안\s*[해했하]))(?:도|하는)?|(?:내|제|나의|저의)\s*스타일|이전|기존|최근|과거|예전|지난|평소|그동안|기록|이력|작업\s*(?:일지|내역|과정)|흐름|아무\s*것도|어떤\s*것도|(?:전에|아까|늘)\s*(?:하던|고른|선택한|쓴|쓰던)/g;
const attribute=/^(?:작업|창작|프로젝트|작품|요청|설정|옵션|기능|스타일|방식|패턴|정보|데이터|내용|기본값|값|결과|선택|기반|추천|거|것|건(?!너)|걸|하던|쓰던|쓰는|쓴|사용하던|고른|선택한|골랐던|만든|만들던|배운|학습한)/;
const qualifier=/^(?:이번|오늘|자주|지금|잠시|잠깐|아예|전혀|절대|굳이|전부|모두|다시|다|좀|따로|일단|그냥|더 이상|자동으로|신경|따라)/;
const particle=/^(?:이라고|라고|에서는|에선|에서|에는|엔|으로|처럼|대로|같이|와 같이|까지|[은는을를이가의에도로만:])/;
const operation=/^(?:기억|참고|참조|반영|사용|활용|전달|적용|학습|저장|기록|수집|분석|공유|추천|개인화|고려|추가|생각|판단|추적|검색|조회|열람|확인)/;
// A speaker may reserve the lookup for themselves. Stop at a new object
// so “기록은 내가 볼게. 음악은 가져오지 마” still permits the record.
const selfRead=/^(?:(?:내가|제가)\s*)?(?:직접|스스로|알아서)?\s*(?:볼|찾을|확인할|찾아볼|읽을)\s*(?:테니(?:까)?|게요?|거니까)[.,!。 ]*/;
const decline=/^(?:무시|말고|빼|배제|제외|없이|잊|꺼(?!내)|끄|끈\s*(?:채|상태)|비활성|차단|중지|중단|해제|건너\s*뛰|금지|상관없|관계없|생략|패스|스킵|(?:알려\s*줄|보여\s*줄|볼|불러올|할)?\s*필요\s*없|off\b)/i;
const keep=/^(?:(?:무시|제외|차단|비활성화|해제|배제|생략)\s*하|끄|빼|잊|건너뛰|꺼\s*두)(?:지|진)/;
const negated=/^(?:안\s*(?:쓰|써|썼|하|해|했|넣|보|봐|봤|남|배|따르|따라)|(?:쓰|넣|남기|보|담|따르|따라가|보내|불러\s*오|가져\s*오|보여(?:\s*주)?|알려(?:\s*주)?|열어\s*보|찾아\s*보|돌아\s*보|읽|배우|꺼내|건드리|하)(?:지[는도]?|진)\s*(?:마|말|않))/;
function refusesReference(words){
  for(const hit of words.matchAll(reference)){
    const start=hit.index+hit[0].length;
    let rest=words.slice(start,start+72).trimStart();
    while(rest){
      if(negated.test(rest)||(!keep.test(rest)&&decline.test(rest)))return true;
      const token=selfRead.exec(rest)||attribute.exec(rest)||qualifier.exec(rest)||particle.exec(rest)||operation.exec(rest);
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
  /\b(?:ignore|skip|avoid using|without|exclude|disable|turn off|disregard|forget|(?:do not|don't|never) (?:use|take|share|apply|consider|remember|retrieve|load|fetch|look up|show|refer to|consult|reference|rely on|follow)|no)\b[^.,;!?]{0,36}\b(?:memor(?:y|ies)|preferences?|usual|patterns?|reminique|personali[sz]ation|(?:past|previous) (?:work|choices)|history)\b/i,
  /\b(?:(?:do not|don't|never) (?:record|remember|log|track|save|store|learn from|train on|personali[sz]e)|no (?:recording|tracking))\b/i,
  /\b(?:do not|don't) (?:use|reference|consult|consider) anything\b/i,
];
const temporary=/(?:오늘(?:\s*하루)?|이번(?:에|\s*한\s*번)?|딱\s*한\s*번|(?:이|이번)\s*(?:작업|작품|프로젝트|장면|요청)(?:에서|에))만(?!큼은?\s*아니)|일회성|\b(?:one[- ]off|just (?:this once|this time|for today)|for today only)\b/i;

export function memoryDirective(words){
  if(noMemory.some(pattern=>pattern.test(words))||refusesReference(words))return 'ignore';
  if(temporary.test(words))return 'experiment';
}
export function skipsMemory(text){
  return !!memoryDirective(instructions(requestWords(text)));
}
