// A subject must name one choice, not just mention a medium. The same
// vocabulary is used by local recall and by the saved-work journal.
const subjects=[
  ['endingMusic',/^(?:엔딩|결말|마지막\s*장면|마지막\s*컷|(?:맨\s*)?마지막에\s*나오는)(?:의)?\s*(?:배경\s*)?(?:음악|음|곡|노래|bgm)$|^(?:ending|closing|final scene|end credits) (?:background )?(?:music|song|theme|bgm)$/i],
  ['openingMusic',/^(?:인트로|오프닝|첫\s*장면|첫\s*컷)(?:의)?\s*(?:배경\s*)?(?:음악|음|곡|bgm)$|^(?:opening|intro|first scene) (?:background )?(?:music|song|theme|bgm)$/i],
  ['score',/^(?:배경\s*음악|배경음|bgm|background music|soundtrack)$/i],
  ['theme',/^(?:주제곡|테마곡|theme song)$/i],
  ['voice',/^(?:(?:내레이션|나레이션)(?:의?\s*(?:목소리|음성))?|narration voice|narrator(?:'s)? voice)$/i],
  ['leadVoice',/^(?:주인공(?:의)?\s*(?:목소리|음성)|(?:lead character|protagonist)(?:'s)? voice)$/i],
  ['aspect',/^(?:(?:영상|화면|영화)(?:의)?\s*(?:화면\s*)?비율|aspect ratio|video aspect ratio)$/i],
  ['ending',/^(?:엔딩|결말|ending)$/i],
  ['grade',/^(?:(?:전체|영상|그림|작품|영화)(?:의)?\s*색감|color palette|colour palette)$/i],
  ['openingLight',/^(?:(?:첫\s*장면|오프닝|인트로)(?:의)?\s*조명|opening lighting|first scene lighting)$/i],
  ['endingLight',/^(?:(?:마지막\s*장면|엔딩)(?:의)?\s*조명|ending lighting|final scene lighting)$/i],
];
export const subjectOf=value=>subjects.find(([,pattern])=>pattern.test(value.trim()))?.[0];
const intro=/^(?:(?:우리(?:는)?|나는|난|내가|이번(?:에는|엔)?|이\s*작품(?:에서)?(?:는)?|다음(?:에는|엔|에)|이제(?:는)?|결국|다시|최종적으로)\s*){0,3}/;
const qualifiers=/테스트|가령|예를|만약|거나|라면|[겠했]지만|싶|추천|아니|않|봐서|말하|다고|라는|였는데|했다가|[.“”"!?;:/。]|\b(?:if|example|instead|maybe|and|or|not|except|but)\b/i;
const attributes=/볼륨|속도|길이|크기|타이밍|음량|템포|음질|박자|시작\s*점|부분|중간|초반|후반|음색|[0-9]초|\b(?:volume|timing|length|tempo|pitch)\b/i;
const pending=/^(?:일단 |다시 |아직 )?(?:안 정했어|안 골랐어|정하지 않았어|못 정했어|보류(?:야|하자|했어)|나중에 (?:정하자|결정하자|고르자))$/;
const direct=/^(?:빼|넣|없애|쓰|유지하|삭제하|생략하|바꾸)(?:자|기로 (?:했어(?:요)?|정했어|결정했어))$/;
const choice=/^[가-힣a-z0-9+ -]{1,22}?(?:으?로)\s*(?:가자|하자|결정했어|정했어|바꿨어|변경했어|(?:가|하|바꾸)기로 (?:했어(?:요)?|정했어|결정했어))$/i;
const use=/^[가-힣a-z0-9+ -]{1,18}?(?:을|를)\s*(?:쓰|사용하|넣)기로 (?:했어|정했어)$/i;
function isChoice(value){
  const corrected=value.replace(/^[가-힣a-z0-9+ -]{1,16} (?:대신|말고) +/i,'');
  const tail=corrected.replace(/^(?:(?:최종적으로|이번엔|다시|그냥|아예|결국)\s*){0,3}/,'');
  // A separate attribute or another clause is not a replacement.
  if(/말고|대신|과 |와 |하고 |고 |[은는] |장면|조명|배경|목소리|음악|영상|색감|대사|카메라/.test(tail))return false;
  return direct.test(tail)||choice.test(tail)||use.test(tail);
}

const openQuestion=/^(?:we |i )?(?:haven't decided on|haven't chosen|let's decide later on) (?:the )?(.+)$/i;
const actions=[
  /^(?:(?:i|we) (?:decided to|chose to)|next time,? let's) (?:cut|remove|skip|drop|keep|add|use|include) (?:the )?(.+)$/i,
  /^(?:i|we) (?:decided to use|chose|settled on) .{1,32} for (?:the )?(.+)$/i,
  /^(?:i|we) (?:decided to|chose to) (?:set|change) (?:the )?(.+) to .{1,32}$/i,
];
// Only a concrete task stated by the creator counts as progress. Never
// interpret an assistant's proposal or a question as an accomplished step.
const stepTask='(?:(?:첫|마지막|[0-9]{1,3}번째|제? ?[0-9]{1,3}) ?)?(?:[0-9]{1,3}번? ?)?(?:장면|컷|오프닝|인트로|엔딩|배경|주인공|캐릭터|영상|음악|대사|자막|보컬|색감|조명|음성|내레이션|효과음|콘티|스토리보드|편집|이미지|녹음|믹싱)(?: ?(?:[0-9]{1,3}|장면|컷|편집|음악|작업|녹음|믹싱|디자인|색보정|조명|촬영|생성|자막|대사|수정)){0,2}';
const completedStep=new RegExp('^(?:우리 |내가 |이번에 )?('+stepTask+')(?:까지|은|는|을|를)? *(?:완료(?:했어(?:요)?)?|끝냈어|마쳤어|완성했어|다 했어)$');
const nextStep=new RegExp('^다음(?:에는|엔|에|은|으로는|으로) +('+stepTask+')(?:을|를|부터|으로|로)? *(?:하자|진행하자|만들자|다듬자|수정하자|작업하자|넘어가자|해 보자|해보자|하기로 했어)$');
export function workStep(text){
  if(typeof text!=='string'||text.length>100)return;
  const line=text.trim().replace(/[.!~ㅋㅎ ]+$/,'').replace(/\s+/g,' ');
  const done=completedStep.exec(line);
  if(done)return {type:'completed',task:done[1]};
  const next=nextStep.exec(line);
  if(next)return {type:'next',task:next[1]};
  const en=/^(I finished|we completed|next,? let's (?:edit|make|work on|finish)) (?:the )?((?:opening|ending|scene|shot|clip|music|lighting|voiceover|subtitles|storyboard|dialogue|mix|color grade)(?: [0-9]{1,3}| music| edit)?)$/i.exec(line);
  if(en)return {type:/^next/i.test(en[1])?'next':'completed',task:en[2]};
}

export function decisionSubject(text,kind){
  if(!['plan','pending'].includes(kind)||!text||text.length>180)return;
  if(kind==='plan'){
    const step=workStep(text);
    if(step)return step.type;
  }
  const line=text.trim().replace(/[.!~ㅋㅎ ]+$/,'').replace(/\s+/g,' ')
    .replace(/^(?:아니다|아니|다시 생각해 보니|생각이 바뀌었어)[, ]+/,'');
  if(qualifiers.test(line)||attributes.test(line))return;
  const statement=line.replace(intro,'');
  const parts=/^(.{1,25}?)(?:은|는|을|를)\s*(.+)$/.exec(statement)||
    /^(.{1,25}?)\s+((?:(?:다시|일단|그냥) )?(?:보류하자|빼자|넣자))$/.exec(statement);
  if(parts){
    if(kind==='pending'?pending.test(parts[2]):isChoice(parts[2]))return subjectOf(parts[1]);
    return;
  }
  for(const pattern of kind==='pending'?[openQuestion]:actions){
    const match=pattern.exec(line);
    const subject=match&&subjectOf(match[1]);
    if(subject)return subject;
  }
}

export function decisionQuestion(line){
  if(line.length>110)return;
  const text=line.replace(/[?？!~ㅋㅎ ]+$/,'');
  const query=text.replace(/^(?:(?:우리|결국|지난번에|최종적으로|그래서|이 작품에서)\s*){0,3}/,'');
  const specific=/^(.{1,25}?)(?:은|는|을|를|이|가)?\s*(?:결국\s*|최종적으로\s*)?(?:(?:뭐|뭘|무엇|어떻게)(?:로|으로)?\s*(?:하기로\s*했|결정했|정했|했)|어떻게\s*(?:바뀌었|변했|됐)|뭘로\s*바꿨)(?:지|더라|어|었지|었더라|니|나|나요|어요)$/.exec(query);
  const en=/^what did we (?:finally |ultimately )?decide (?:about|on|for) (?:the )?(.+)$/i.exec(text)||
    /^how did (?:the )?(.+) change$/i.exec(text);
  const why=/^(.{1,25}?)(?:은|는|을|를|이|가)?\s*(?:왜\s*(?:그렇게\s*)?(?:하기로 했|정했|결정했|바꿨|변경했|했)(?:지|더라|었지|었더라|어|나요|어요)|(?:정한|바꾼|변경한) 이유(?:가|는)?(?: 뭐(?:였지|야|더라)| 알려 ?줘)?)$/.exec(query)||
    /^why did we (?:change|choose|decide on) (?:the )?(.+)$/i.exec(text);
  const raw=specific?.[1]||en?.[1]||why?.[1];
  const subject=raw&&subjectOf(raw);
  if(!subject&&!/^(?:(?:뭐|뭘|무엇|어떻게)(?:로|으로)?\s*(?:하기로\s*했|결정했|정했)(?:지|더라|어|었지|었더라|니|나|나요|어요)|what did we (?:finally |ultimately )?decide|show (?:our |my )?decisions|결정\s*(?:과정|이력|변화)\s*보여\s*줘|지금\s*결정한\s*거\s*보여\s*줘)$/i.test(query))return;
  return {action:'decisions',subject,...(why?{why:true}:{}),expanded:/바뀌|바꿨|변했|과정|이력|변화|change/i.test(text)};
}

// An attribute can be changed without changing the underlying choice.
export const sameDecisionTopic=(value,subject)=>value===subject||value===subject+'.volume';
