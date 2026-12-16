import { reviewAdjustment } from './reminique-choice-review.mjs';
import { choiceFeedback } from './reminique-choice-hypotheses.mjs';
import { choiceOf, contrastGroup, forecastChoice } from './reminique-choice-judgment.mjs';
import { localDay } from './reminique-choice-days.mjs';
import { direction, minAlignment, project, selectPreference } from './reminique-choice-preference.mjs';

// A check frozen before the choice, never the winner selected by the user.
export function previewCheck(trial) {
  return trial.decision==='learning'&&trial.learned===trial.similar?trial.learned:choiceOf(trial);
}

// A silent second estimate is different from an opposing one. Only
// consider an exception if the same pick fits the observed choices on
// BOTH measurement scales, across distinct days and screen positions.
function corroboration({rows,now,list,disputed,base,values,reference,checks,preview}){
  if(checks.some(t=>!t||t.validDay!==undefined||t.confidence==='review'||
      (choiceOf(t)!==null&&choiceOf(t)!==base)))return;
  const other=preview&&preview.validDay===undefined?previewCheck(preview):null;
  if(other!=null&&other!==base)return;
  const a=direction(values[base],values[1-base]);
  const b=direction(reference[base],reference[1-base]);
  if(!a||!b)return;
  const days=new Set(),positions=new Set(),seen=new Set(list.map(c=>c.id).filter(Boolean));
  for(const row of rows){
    if(!disputed.has(row.seq))continue;
    if(!row.reference||!row.semantic||row.candidates.some(c=>seen.has(c.id)))return;
    const {pick,at}=row;
    if(at>=now||localDay(at)===localDay(now))return;
    const original=direction(row.semantic[pick],row.semantic[1-pick]);
    const indexed=direction(row.reference[pick],row.reference[1-pick]);
    if(!original||!indexed||project(a,original)<minAlignment||project(b,indexed)<minAlignment)return;
    for(const c of row.candidates)if(c.id)seen.add(c.id);
    days.add(localDay(at));positions.add(pick);
  }
  if(days.size<3||positions.size<2)return;
  if(checks.some(t=>choiceOf(t)===base))return 'confirmed';
  // A preview still learning may corroborate, but needs a fourth date.
  if(other===base)return days.size>=4?'confirmed':'observe';
}

// Suggestions and model/LoRA comparisons use the same reversible adjustment.
// Keep both predictors intact: a hold is still a blind calibration trial.
export function choicePredictor(rows,now,content=false,evidence=rows,profile){
  const rules=choiceFeedback(evidence,content,now,profile);
  return (list,vectors,preview,reference)=>{
    const fit=(history,input=vectors)=>content?selectPreference(input,history,now,list):forecastChoice(list,history,now,profile);
    const trial=fit(rows);
    if(!trial||!rules.length||trial.confidence==='review')return trial;
    const base=choiceOf(trial);
    const group=content?'content':contrastGroup(list,profile);
    const values=content?vectors:list.map(c=>c.values);
    // For larger sets a mismatch can veto a winner, but a lesson about
    // one pair cannot promote a different candidate over all its rivals.
    if(base===null&&list.length!==2)return trial;
    const first=base??0;
    let refit,measurement,sparse,requireOriginal=false;
    const axes=values.map((v,i)=>i===first?undefined:direction(values[first],v));
    const compare=(rule,proposal,recheck)=>reviewAdjustment(evidence,now,rule,list,values,trial,proposal,recheck,profile);
    const hold=(rule,recheck)=>base===null?trial:compare(rule,{...trial,confidence:'review',trendSeq:0},recheck);
    const disputed=new Set();
    for(const rule of rules){
      if(rule.size!==list.length||rule.group!==group)continue;
      for(let i=0;i<list.length;i++){
        if(i===first)continue;
        const axis=axes[i];
        const side=axis&&rule.match(axis);
        if(!side)continue;
        if(rule.cause==='analysis'){
          if(rule.method!==trial.decision&&base!==null)continue;
          if(rule.disputed){
            if(base===null||list.length!==2||!reference)return hold(rule);
            const other=direction(reference[first],reference[i]);
            if(!other||Math.abs(project(axis,other))<.5)return hold(rule);
            if(project(axis,other)<0)requireOriginal=true;
            measurement??={...rule,support:new Set()};
            for(const seq of rule.support)measurement.support.add(seq);
            for(const seq of rule.disputed)disputed.add(seq);
          }else{
            const check=content?(preview&&previewCheck(preview)):trial.decision==='similar'?trial.learned:trial.similar;
            if(base===null||check!==base||(content&&preview.validDay!==undefined))return hold(rule);
            requireOriginal=true;
          }
        }else if(rule.cause==='sparse'){
          if(base===null)return trial;
          if(rule.method===trial.decision&&trial.confidence==='limited')sparse??=rule;
        }else{
          if(base!==null&&side<0)return hold(rule);
          if(base!==null)requireOriginal=true;
          else{
            const expected=side>0?first:i;
            if(refit&&refit.expected!==expected)return trial;
            refit??={...rule,expected};
          }
        }
      }
    }
    if(sparse)return hold(sparse,disputed.size?undefined:'observe');
    if(disputed.size){
      measurement.support=[...measurement.support];
      // A disagreement does not tell us which measurement was better.
      // Compare omitting disputed observations with using the asset index
      // for their exact revisions. Agreement can correct the forecast;
      // an abstention can at most allow the original pick at limited trust.
      const clean=fit(rows.filter(r=>!disputed.has(r.seq)),reference);
      const checked=fit(rows.map(r=>disputed.has(r.seq)?{...r,semantic:r.reference}:r),reference);
      if(!checked||!clean||choiceOf(checked)===null||choiceOf(checked)!==choiceOf(clean)||
         (requireOriginal&&choiceOf(checked)!==base)||
         checked.validDay!==undefined||clean.validDay!==undefined){
        return hold(measurement,corroboration({rows:evidence,now,list,disputed,base,values,reference,
          checks:[clean,checked],preview}));
      }
      return compare(measurement,{...checked,confidence:'limited',trendSeq:0});
    }
    // Try one narrower fit only when the ordinary estimate was inconclusive.
    // It must independently pass the existing checks and agree with later
    // choices. Never bypass a pause, reversal in progress or confidence hold.
    if(!refit||!['uncertain','weak','close'].includes(trial.decision))return trial;
    const subset=rows.filter(r=>refit.cause==='brief'?r.seq!==refit.seq:r.seq>=refit.seq);
    const revised=fit(subset);
    if(!revised||choiceOf(revised)!==refit.expected||revised.validDay!==undefined)return trial;
    // An apparent content shift can also be a measurement error. Require a
    // second, independent signal before reviving a previously withheld pick.
    if(content&&refit.cause==='change'&&(!preview||preview.validDay!==undefined||choiceOf(preview)!==refit.expected))return trial;
    return compare(refit,{...revised,confidence:'limited',trendSeq:0});
  };
}
