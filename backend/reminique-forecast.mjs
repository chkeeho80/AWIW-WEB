import { axis, parseOutcome } from '../shared/reminique-forecast.js';
import { requestIntent, requestWords } from './reminique-intent.mjs';
import { canRecordWork, safeLine, skip } from './reminique-work-decisions.mjs';
import { compareSituation } from './reminique-comparison.mjs';
import { sameTrial } from './reminique-retries.mjs';
import { estimateOutcome } from './reminique-outcomes.mjs';

const method='자막에 검은 테두리 추가';
export function outcomeRequest(message){
  if(!safeLine(message,140)||skip(message))return;
  const words=requestWords(message);
  if(requestIntent(words)!=='standard')return;
  const request=parseOutcome(words);
  if(request?.outcome&&!canRecordWork(message))return;
  return request;
}

// Compare with the original failure, never mix unrelated retries with
// the same label. A changed composition or a stale output cannot vote.
export function captionForecast(root,key,now,attempts,situations,supporting){
  if(!root||root.label!==method||root.outcome||root.workKey!==key||!now)return;
  const first=situations.get(root);
  const result=compareSituation(root,key,first,now);
  if(!result||result.reason)return;
  if(sameTrial(first,now))return {direction:'failed'};
  const samples=[];
  for(const r of attempts){
    if(r.retryOf!==root.id||r.label!==method||r.workKey!==key)continue;
    const before=situations.get(r);
    if(!before||before.revision>now.revision||!sameTrial(before,{...now,fontSize:before.fontSize}))continue;
    samples.push({id:r.id,value:before.fontSize,outcome:r.outcome,at:r.at});
  }
  // Exact reports can apply to a different background from the original
  // failure. Only the verified size-only review permits interpolation.
  if(result.state!=='review'){
    const exact=samples.find(r=>r.value===now.fontSize);
    return exact?{direction:exact.outcome}:{direction:'unsure',reason:'context'};
  }
  samples.push({id:root.id,value:first.fontSize,outcome:'failed',at:root.at});
  return estimateOutcome(now.fontSize,samples,supporting);
}

export function settingTrial(request,now,key){
  const spec=axis[request.kind];
  if(!spec||!now?.series||request.kind!==now.kind||request.value!==now[spec.field])return;
  return {kind:'trial',topic:request.kind,workKey:key,outcome:request.outcome,situation:now,
    text:spec.label+(request.outcome==='worked'?' · 결과가 좋았음':' · 결과가 아쉬웠음')};
}

export function forecastSetting(request,now,key,rows,situations,supporting){
  if(!now?.series||request.kind!==now.kind)return;
  const field=axis[request.kind].field;
  const samples=[];
  for(const r of rows){
    const s=situations.get(r);
    if(r.workKey!==key||s?.series!==now.series||s.kind!==now.kind)continue;
    samples.push({id:r.id,at:r.at,value:s[field],outcome:r.outcome});
  }
  return estimateOutcome(request.value,samples,supporting);
}
