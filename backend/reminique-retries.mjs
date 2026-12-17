import { requestIntent, requestWords } from './reminique-intent.mjs';
import { canRecordWork } from './reminique-work-decisions.mjs';
import { reportedReasons } from './reminique-remedy-reasons.mjs';
import { compareSituation } from './reminique-comparison.mjs';

// Only the caption-size review currently identifies both an intervention
// and a measurable change. Never infer a result from an edit or an AI reply.
const method={topic:'caption',label:'자막에 검은 테두리 추가'};
const action=/^(?:(?:이번엔|이번에는|지금은|방금) )?(?:(?:글자|글씨|자막)(?:를|을)? ?키우고 )?(?:자막에 ?)?(?:검은색?|검정색?|까만) ?(?:테두리|외곽선)(?:를|을)? ?(?:다시 ?)?(?:넣었|넣어 ?봤|넣으|넣어 ?보|추가했|추가해 ?봤|추가하|추가해 ?보)(?:더니|는데|니까|니|어[.。])요?[ ,]+(.+)$/;
const positive=/^(?:이제는?|이번엔|이번에는|지금은?)?(?:(?:자막|글씨|글자)[가이]?)?(?:더)?(?:잘(?:보여|보이네|읽혀|읽히네)|읽기편해졌어|선명해졌어|(?:문제가)?해결됐어)(?:요)?(?:[.。](?:이걸로)?해결(?:했어|됐어)요?)?$/;
const negative=/^(?:이번엔|이번에는|아직도?|지금도|여전히)?(?:(?:자막|글씨|글자)[가이]?)?(?:(?:잘|더)?안(?:보여|읽혀)|읽기어려워|묻혀|안맞아|효과가없어|실패했어)요?$/;
const question=/^(?:지금은?|이제는?|이번엔|이번에는|글자를키우니(?:까)?)?(?:글자|자막|글씨)(?:가|는|이|은)?(?:좀|더|조금더)?(?:잘보여|잘보이나요|잘읽혀|잘읽히나요|읽기편해졌어|읽기편해졌나요|읽기편해)[?？]$/;

export function reviewReceipt(offer,reply){
  if(!offer?.check||typeof reply!=='string'||!question.test(reply.trim().replaceAll(' ','')))return;
  return {check:offer.check,key:offer.key,memory:offer.memory,revision:offer.revision,until:Date.now()+300000};
}

export function retryReport(message,previous){
  if(!previous?.check&&!/테두리|외곽선/.test(message))return;
  if(!canRecordWork(message)||message.length>180||/[\r\n]/.test(message)||requestIntent(requestWords(message))!=='standard')return;
  const text=requestWords(message).replace(/[.!。~ㅋㅎ ]+$/,'');
  if(/추천|제안|권하지|기억|저장|기록/.test(text))return;
  const named=action.exec(text);
  // A short answer must address an actual, recent, single review question.
  // A proposed alternative, a generic acknowledgement or an old turn cannot bind it.
  if(!named&&(!previous?.check||previous.until<=Date.now()))return;
  const result=(named?named[1]:text.replace(/^(?:응|네)[, ]+/,'')).replace(/^(?:이번엔|이번에는|이제는) /,'');
  const words=result.replaceAll(' ','');
  const failure=reportedReasons(method.topic,result);
  const outcome=positive.test(words)?'worked':(failure||negative.test(words))?'failed':undefined;
  if(outcome)return {...method,outcome,failure,...(!named?{receipt:previous}:{})};
}

export function sameTrial(a,b){
  return a&&b&&a.kind==='edit'&&b.kind==='edit'&&a.source&&a.caption&&a.frame&&
    ['source','basis','mode','range','width','height','caption','frame','fontSize','outline'].every(k=>a[k]===b[k]);
}

export function retryRecord(report,rows,key,now,situations,paired=false){
  if(now?.kind!=='edit'||!now.frame||!now.caption||!(now.outline>0)||!now.fontSize)return;
  const {topic,label,outcome,failure,receipt}=report;
  const history=rows.filter(r=>r.label===label);
  if(history.some(r=>r.rejected))return;
  const root=history.find(r=>!r.outcome);
  if(!root||root.workKey!==key)return;
  const first=situations.get(root);
  const comparison=compareSituation(root,key,first,now);
  if(!comparison||comparison.reason)return;
  const latest=history.find(r=>r.retryOf===root.id);
  const previous=latest&&situations.get(latest);
  if(receipt){
    const check=receipt.check;
    if(check.id!==root.id||check.revision!==now.revision||check.result!==now.result||comparison.state!=='review')return;
  }
  if(latest){
    // After the first verified retry, the user may report another result
    // even when the composition changes (e.g. a darker background).
    if(!previous||now.revision<previous.revision||now.fontSize<=first.fontSize||
       now.caption!==first.caption||now.outline!==first.outline||now.width!==first.width||now.height!==first.height)return;
    if(!paired&&sameTrial(previous,now)&&latest.outcome===outcome&&
       (!failure||JSON.stringify(latest.failure)===JSON.stringify(failure)))return;
  }else if(comparison.state!=='review')return;
  const detail=failure?' · '+failure.reasons.map(r=>r.condition+' → '+r.outcome).join(' / '):'';
  const text=label+' · '+(outcome==='worked'?'이번에는 잘 보였음':'다시 시도했지만 잘 맞지 않았음')+detail;
  const record={kind:'remedy',workKey:key,topic,label,rejected:false,retryOf:root.id,outcome,text,situation:now,...(failure?{failure}:{})};
  const replaced=history.find(r=>r.retryOf===root.id&&sameTrial(situations.get(r),now));
  return {record,replaced};
}
