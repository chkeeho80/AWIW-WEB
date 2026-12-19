import { solutionReference } from '../shared/reminique-episodes.js';
import { methodRequest, differentSubject } from './reminique-remedy-methods.mjs';
import { createRemedySelection } from './reminique-remedy-selection.mjs';
import { forecastHint } from '../shared/reminique-forecast.js';
import { failedAttempt } from './reminique-remedy-feedback.mjs';
import { requestIntent, requestWords } from './reminique-intent.mjs';
import { canRecordWork, progressOf } from './reminique-work-decisions.mjs';
import { solutionAdjustment } from './reminique-work-context.mjs';
import { verifiedEpisodeRecord } from './reminique-episodes.mjs';

// Match a difficulty, not a shared noun. In particular, the masking sound
// and the obscured speech must not trade places.
const music=/음악|반주|배경음|브금|BGM/i;
const effects=/효과음|문이 ?닫히는 ?소리|발소리|천둥소리/;
const speech=/대사|첫마디|말소리|목소리|무슨 ?말/;
const obscured=/묻히|묻혀|가려|가리|덮어/;
const unreadable=/안 ?보|안 ?읽|구[분별]이? ?안|읽기 ?어려|분간이? ?안/;
const inaudible=/안 ?들|알아듣기 ?힘|무슨 ?말.{0,8}모르/;
function caption(s){
  if(!/자막|글[자씨]/.test(s)||/(?:배경|바탕)(?:이|은|을) .{0,10}(?:묻|안 ?보|가려)/.test(s))return false;
  return (unreadable.test(s)||obscured.test(s))&&/배경|바탕|화면|밝|어두|색|대비|묻히|묻혀/.test(s);
}
const defects=[
  ['caption',/자막/,caption],
  ['light',/조명/,s=>/(?:얼굴|인물|주인공).{0,16}(?:어두|어둡|어둬|실루엣만|그늘)|어두운 얼굴/.test(s)&&!/표정|미소|어두운 배경|너무 밝|날아가/.test(s)],
  ['speech',/음성|목소리|내레이션|나레이션|녹음/,s=>/음성|목소리|내레이션|나레이션|녹음/.test(s)&&
    /발음.{0,14}(?:어색|부자연|이상|꼬|뭉개)|혀가? ?꼬/.test(s)],
  ['face',/장면|컷|표정|인물|주인공|캐릭터/,s=>/(?:표정|미소|웃음).{0,15}(?:어색|부자연|이상|딱딱)/.test(s)],
  ['music',music,s=>masking(s,music)&&!effects.test(s)],
  ['effect',effects,s=>masking(s,effects)&&!music.test(s)],
];
function masking(s,source){
  if(!source.test(s)||!speech.test(s)||(!obscured.test(s)&&!inaudible.test(s)))return false;
  return s.search(source)<s.search(speech)
    ? !/(?:음악|반주|효과음)(?:이|은|을) ?(?:대사|목소리)(?:에| 때문에|가)/.test(s)
    : /(?:대사|첫마디|목소리|말소리)(?:가|는|도) .{0,12}(?:음악|반주|효과음)(?:에| 때문에)/.test(s);
}
function difficulty(text){
  const matches=defects.filter(([, ,test])=>test(text));
  return matches.length===1?matches[0]:undefined;
}

// Apply scope, opt-outs and indirect-speech checks to the entire message
// before separating an instruction from the symptom it qualifies.
function presentProblem(message,reference){
  if(typeof message!=='string'||message.length>180||/[\r\n]/.test(message))return;
  const words=requestWords(message);
  const intent=requestIntent(words);
  if(intent!=='standard'&&!(reference&&intent==='continue'))return;
  const problem=words.replace(/[.!?。？~ㅋㅎ ]+$/,'')
    .replace(/[. ,]*(?:어떻게 (?:하면 좋을까|고칠까|해결할까|하지|할까)|(?:해결 )?방법을? (?:추천해|알려) ?줘)$/,'').trim();
  // A wish to avoid a method limits this suggestion. It is not a decision to save.
  if(!problem||!canRecordWork(problem.replace(/피하고 싶어(?:요)?(?=$|[.,!。])/g,'피해')))return;
  const refusal=/기억|참고|예전|과거|이전|거절|다르게|그만|필요 ?없/;
  const resolved=/아니|아냐|안 ?(?:묻|어색|어두|어둡|어둬|가려|꼬)|좋아|좋네|괜찮|해결(?!해(?: ?(?:줘|주|줄|볼|봐)|$))|고쳤|잘 ?(?:보여|들려)|의도|일부러|좋겠|놔둬|내버려|그게 ?목표/;
  const narration=/취소|보류|멈췄|중단|했었|했는데|했어|됐네|됐어|았어|었어|였다|예시|설명|비교|인용|문구|계획|코드|디버그|번역|영어로|실험|[<>]/;
  // Remove only the pointer itself, never a condition elsewhere in the brief.
  const rest=reference?problem.replace(reference,'').replace(/^(?:을|를|으로|로)? *그대로 /,' '):problem;
  if(failedAttempt(rest)||refusal.test(rest)||resolved.test(rest)||narration.test(rest))return;
  return rest;
}

export function experienceRequest(message){
  const reference=solutionReference(message);
  const problem=presentProblem(message,reference);
  if(!problem)return;
  const request=methodRequest(problem);
  if(!request||/않|말자|말아|원해|원하/.test(request.problem))return reference?{pointed:()=>false}:undefined;
  const topic=difficulty(request.problem)?.[0];
  if(reference)return {pointed:method=>
    (topic?topic===method.topic:!differentSubject(method.topic,request.problem))&&
    (!request.accepts||request.accepts(method.label))};
  if(topic)return {topic,accepts:request.accepts};
}

// A caller that can only consume a topic must never drop its constraints.
export function experienceTopic(message){
  const request=experienceRequest(message);
  if(!request?.accepts)return request?.topic;
}

const add=/^(?:넣|추가)/,alter=/^(?:바|조정|맞)/,lower=/^(?:낮|줄)/;
const colors=new Map([['노란색으로','노란색'],['흰색으로','흰색'],['검은색으로','검은색']]);
const borders=new Map([['검은','검은'],['검은색','검은'],['검정','검은'],['검정색','검은'],['흰색','흰'],['하얀','흰'],['얇은','얇은'],['굵은','굵은']]);
// Emit only fixed labels without work identifiers. No piece of a title, journal sentence,
// scene number, private reason or user-supplied instruction is interpolated.
function method(topic,{description,attribute,manner,verb}){
  switch(topic){
    case 'caption':
      if(/^(?:테두리|외곽선)$/.test(attribute)&&add.test(verb)){
        if(!description)return '자막 테두리 추가';
        if(borders.has(description))return '자막에 '+borders.get(description)+' 테두리 추가';
      }
      if(/^(?:색상|글자|글씨)$/.test(attribute)&&/^바/.test(verb)&&colors.has(manner))return '자막 글씨를 '+colors.get(manner)+'으로 변경';
      if(attribute==='그림자'&&add.test(verb))return '자막에 그림자 추가';
      if(attribute==='배경'&&description==='반투명'&&add.test(verb))return '자막에 반투명 배경 추가';
      break;
    case 'light':
      if(attribute==='밝기'&&/^높/.test(verb))return '조명 밝기 높이기';
      if(attribute==='각도'&&alter.test(verb))return '조명 각도 조정';
      break;
    case 'speech':
      if(attribute==='속도'&&lower.test(verb))return '음성 속도 줄이기';
      if(attribute==='호흡'&&alter.test(verb))return '음성 호흡 조정';
      break;
    case 'face':
      if(attribute==='표정'&&alter.test(verb))return '인물 표정 변경';
      if(attribute==='구도'&&alter.test(verb))return '장면 구도 변경';
      break;
    case 'music':
    case 'effect': {
      const source=topic==='music'?'음악':'효과음';
      if(/^(?:볼륨|음량)$/.test(attribute)&&lower.test(verb))return source+' 음량 낮추기';
      if(attribute==='타이밍'&&alter.test(verb))return source+' 타이밍 조정';
      if(attribute==='길이'&&lower.test(verb))return source+' 길이 줄이기';
    }
  }
}

export function remedyFor(stop,fix){
  const task=progressOf(stop),adjustment=solutionAdjustment(fix.text);
  if(!adjustment||task?.type!=='stopped'||task.key!==adjustment.step.key)return;
  const match=difficulty(stop.text);
  if(!match||!match[1].test(task.task))return;
  const topic=match[0],label=method(topic,adjustment);
  if(label)return {topic,label};
}

// Automatic suggestions and a named episode both require the original
// verified pair. A stored label or a provider's reply is never evidence.
export function verifiedRemedy(record,parent,visible,now,catalog){
  if(record?.kind!=='solution')return;
  const fix=verifiedEpisodeRecord(record,visible,now);
  if(!fix||!catalog.has(fix.workKey)||typeof fix.solutionFor!=='string')return;
  const prior=parent(fix.solutionFor);
  if(!prior||prior.kind!=='pending'||prior.at>=fix.at)return;
  const stop=verifiedEpisodeRecord(prior,visible,now);
  if(!stop||stop.workKey!==fix.workKey)return;
  const remedy=remedyFor(stop.decision,fix.decision);
  if(remedy)return {remedy,prior,key:fix.workKey};
}

export const omittedMethod=(omitted,topic)=>omitted.has('sound')&&['music','effect','speech'].includes(topic)||
  topic==='music'&&omitted.has('tempo');

export function experienceHint({topic,key,catalog,solutions,parent,visible,omitted,now,feedback=[],offer,compare,goalAt,current,confirm,accepts}){
  if(!catalog.has(key)||omittedMethod(omitted,topic))return;
  // A restriction applies only on this turn, even if the same method
  // also has feedback. Do not repeat its name in the historical guard.
  const excluded=new Set(feedback.map(row=>row.label).filter(label=>!accepts||accepts(label))),blocked=new Set();
  let restricted=false;
  const selection=!confirm&&createRemedySelection({topic,key,now,visible,goalAt,current});
  const complete=owner=>!confirm&&blocked.size===excluded.size&&selection.complete(owner);
  // Reject the method across duplicate successes, not just one source row.
  // Re-derive even a blocked label from visible evidence. No stored text is sent.
  for(const record of solutions(complete)){
    const pair=verifiedRemedy(record,parent,visible,now,catalog);
    if(!pair||pair.remedy.topic!==topic)continue;
    const {remedy,prior}=pair;
    if(accepts&&!accepts(remedy.label))restricted=true;
    else if(excluded.has(remedy.label))blocked.add(remedy.label);
    else if(confirm){
      if(remedy.label===confirm)return true;
    }else selection.consider(remedy.label,pair.key,prior,record);
  }
  if(confirm)return false;
  const label=selection.choice();
  const priority=accepts&&(restricted||label||blocked.size)?'이번 요청의 목표와 제약을 지키세요. 이전 대화에 나온 방법도 지금 허용한 범위에서만 검토하세요. ':'';
  const guard=blocked.size?'이 작품에서 보류 중인 방법은 “'+[...blocked].join('”, “')+'”입니다. 이번 제안에서는 해당 방법을 제외하세요. 이전 대화에 나와도 다시 권하거나 변형해서 제안하지 마세요. ':'';
  // Compare only active, verified failures for this work. A second
  // unresolved failure or an explicit refusal prevents reconsideration.
  const trials=!accepts&&compare&&feedback.filter(row=>blocked.has(row.label));
  const results=trials?.length&&!trials.some(row=>row.rejected)?trials.map(compare):[];
  const comparison=results.find(Boolean);
  const review=comparison&&results.every(r=>r?.state==='review');
  const localComparison=comparison?.state==='review'&&!review?undefined:comparison;
  if(label||guard||priority)offer?.({topic,key,label,blocked:[...blocked],...(localComparison?{comparison:localComparison}:{})});
  // A fixed instruction only. No measurements, reason, or comparison
  // fields are sent to a provider. The exclusion remains in force.
  const signal=review?comparison.forecast:
    (results.length===1&&['worked','failed'].includes(comparison?.state)?{direction:comparison.state}:undefined);
  const check=review?forecastHint(signal)+'이전 불편이 여전히 남는지 짧게 확인하세요. 문제가 해결됐다고 단정하거나 이전 방법을 다시 권하지 마세요. ':'';

  if(priority&&!label)return priority+guard+'과거 해결법을 제안하지 말고 현재 요청에만 답하세요.';
  if(!label)return guard?guard+(check||forecastHint(signal)+'현재 요청을 우선하고 다른 방법 한 가지만 제안하세요. 화면이나 작업 상태를 추측하지 마세요.'):undefined;
  if(review)return guard+check+'비슷한 문제를 해결할 때 도움이 됐던 방법은 “'+label+'”입니다. 불편이 남아 있을 때만 이 대안을 검토하세요. 한 번에 한 가지 질문만 하세요.';
  return priority+guard+forecastHint(signal)+'비슷한 문제를 해결할 때 도움이 됐던 방법은 “'+label+'”입니다. 현재 조건에 맞으면 이 방법을 다시 시도해 볼지 짧게 물어보세요. 방법을 바꾸거나 다른 조언을 덧붙이지 마세요. 지금 요청이 우선입니다. 작품이나 취향을 추측하거나 실행하지 마세요.';
}
