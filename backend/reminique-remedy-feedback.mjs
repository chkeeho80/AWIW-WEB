import { requestIntent, requestWords } from './reminique-intent.mjs';
import { reportedFailure } from './reminique-remedy-reasons.mjs';
import { canRecordWork } from './reminique-work-decisions.mjs';

// A delivery receipt lasts one turn. Never infer a negative preference from
// silence, a model response, or a complaint about a different adjustment.
const subjects=[
  ['caption',/자막|글씨|글자|테두리|외곽선/],['light',/조명|역광/],
  ['speech',/음성|발음|호흡|내레이션/],['face',/표정|구도|미소/],
  ['music',/음악|반주|브금|배경음|BGM/i],['effect',/효과음|발소리/],
];
const attributes=[
  /테두리|외곽선/,/그림자/,/반투명/,/밝기/,/각도/,/속도/,/호흡/,/표정/,/구도/,
  /음량|볼륨/,/타이밍/,/길이/,
];
const shades=[/검[은정]|까만|검게/,/노란|노랑|노랗/,/흰|하얀|하얗/,/굵은|두꺼운/,/얇은|가는 ?(?:테두리|외곽선)/];
function refersTo({topic,label},text){
  if(subjects.some(([other,pattern])=>topic!==other&&pattern.test(text)))return false;
  for(const group of topic==='caption'?[attributes,shades]:[attributes]){
    if(group.some(re=>re.test(text)&&!re.test(label)))return false;
  }
  if(/낮추기|줄이기/.test(label)&&/높이|높였|올리|올렸|늘리|늘렸/.test(text))return false;
  if(/높이기/.test(label)&&/낮추|낮췄|줄이|줄였/.test(text))return false;
  const attribute=attributes.find(re=>re.test(label));
  const shade=shades.find(re=>re.test(label));
  return (!attribute||attribute.test(text))&&(!shade||shade.test(text));
}

export function delivered(offer,reply){
  if(!offer?.label||typeof reply!=='string'||!reply.trim())return;
  const words=requestWords(reply);
  if(/말고|대신|제외|생략|금지|않|쓰지|추천하지|피하|빼고|실패|안 ?맞|없이|빼자|피해|금물|어땠|했었|적용했|했나요|있나요/.test(words))return;
  if(!refersTo(offer,words))return;
  if(!words.includes(offer.label)&&!/추가|넣|바꾸|바꿔|높여|올려|줄여|낮춰|조정|변경|적용|해 ?보|해 ?볼|시도|추천|어때/.test(words))return;
  return {...offer,until:Date.now()+300000};
}

// Check the companion's final suggestion, including a verbatim echo from
// the short chat history. Do not rewrite a provider's Synavique transcript.
export function reviewSuggestion(reply,language,offer,reaction){
  const blocked=reaction?[reaction.label]:offer?.blocked;
  if(!blocked?.length)return reply;
  const topic=reaction?.topic??offer.topic;
  const repeats=reply.split(/[.!?。？\n]/).some(line=>blocked.some(label=>delivered({topic,label},line)));
  if(!repeats)return reply;
  if(reaction)return language==='en'?'Understood. I’ll leave that option out.':'알겠어. 그 방법은 뺄게.';
  if(offer.label)return language==='en'?'Another option that helped before is “'+offer.label+'”. Would you like to try it?':
    '전에 효과가 있었던 다른 방법은 “'+offer.label+'”이야. 이번에 시도해 볼까?';
  return language==='en'?'I’ve set that method aside. What should stay the same as we look for another approach?':
    '전에 안 맞았던 방법은 뺐어. 다른 방법을 찾을 때 꼭 유지하고 싶은 부분이 있어?';
}

const refusal=/(?:추천|권|제안)(?:해 ?주|하)?지 ?(?:마|말자)|그만 ?쓰자|다시 ?쓰지 ?마|이 ?방법[은을]? ?빼 ?줘/;
const negative=/안 ?(?:맞|어울|통해|됐어|되네)|맞지 ?않|효과가? ?없|소용없|실패했|(?:더|너무|오히려|여전히|계속) ?(?:어색|지저분|부자연|묻|안 ?들|어두|안 ?보|읽기 ?어려)|(?:넣어|해|바꿔) ?(?:봐)?도.{0,22}(?:묻|안 ?보|안 ?읽|안 ?들)|여전히.{0,16}묻/;
// An intensifier alone ("너무 어두워") still describes a new problem.
export const failedAttempt=text=>refusal.test(text)||(negative.test(text)&&
  /테두리|외곽선|그림자|반투명|넣|높였|낮췄|줄였|조정|바꿔|바꿨|해 ?봐|해 ?보|했|방법|효과가? ?없|안 ?맞/.test(text));

export const reactionHint='사용자가 방금 제안한 방법을 거절했거나 시도한 결과가 좋지 않았습니다. 그 방법을 반복하거나 다시 권하지 마세요. 반응을 이해했다고 한 문장으로만 답하세요. 취향을 추측하거나 다른 제안을 덧붙이지 마세요.';

export function remedyReaction(offer,message){
  if(!offer?.label||offer.until<=Date.now()||typeof message!=='string'||message.length>240||/[\r\n]/.test(message))return;
  const words=requestWords(message).replace(/[.!。~ㅋㅎ ]+$/,'');
  // A reassurance about other works is not a request to edit them.
  const text=words.replace(/[. ,]+다른 (?:작품|프로젝트)에서는 괜찮아$/,'');
  if(!canRecordWork(text)||requestIntent(text)!=='standard')return;
  const {topic,label}=offer;
  const rejected=refusal.test(text);
  const report=reportedFailure(offer,text);
  // A bare "음악을 낮췄더니" can describe volume only, never a timing change.
  const volume=report&&label.endsWith('음량 낮추기')&&/^(?:음악|반주|브금|배경음|BGM|효과음)$/i.test(report.object);
  const evidence=report&&(volume||refersTo(offer,report.object))?report.failure:undefined;
  if(!rejected&&!negative.test(text)&&!evidence)return;
  // The only admitted uncertainty in a matched report is a specific
  // outcome such as being unable to tell two expressions apart.
  if(!evidence&&/모르/.test(text))return;
  if(/오류|에러|아직|보류|시험|나중에|못 ?(?:넣|하|해|쓰|써|바|했|적용|시도)|안 ?(?:했|해 ?봤|써 ?봤)|안 ?맞(?:는|았던) ?(?:게|건|것)|아니|않았|좋아|좋네|괜찮|성공|해결됐|잘 ?(?:보여|들려)|기억|저장|기록/.test(text))return;
  const direct=/^(?:(?:이번(?:에[는]?|엔)?|이 ?작품(?:에[는]?|엔)?|여기서는) *)?(?:(?:그|이) ?방법[은이을]? *)?(?:안 ?(?:맞아|어울려|통해|됐어)|효과가? ?없어|실패했어|(?:다시 ?)?(?:추천|권|제안)하지 ?마)$/;
  const everywhere=/^(?:앞으로 ?)?(?:어느 ?(?:작품|프로젝트)에서도|모든 ?(?:작품|프로젝트)에서|작품에 ?상관없이) /;
  if(!evidence&&!direct.test(text.replace(everywhere,''))&&!refersTo(offer,text))return;
  const global=rejected&&everywhere.test(text)&&
    !/이번|여기|이 ?작품|이 ?프로젝트/.test(text);
  // Keep explanations in the existing, local work journal. Never attach
  // one work's conditions to an all-work refusal.
  const failure=global?undefined:evidence;
  const detail=failure?' · 사용자 설명 · '+failure.reasons.map(r=>r.condition+' → '+r.outcome).join(' / '):'';
  return {kind:'remedy',topic,label,rejected,...(global?{}:{workKey:offer.key}),
    ...(rejected?{priority:'hold'}:{}),...(failure?{failure}:{}),
    text:(global?'모든 작품':'이 작품')+' · '+label+(rejected?' · 다시 권하지 않기':' · 잘 맞지 않았음')+detail};
}
