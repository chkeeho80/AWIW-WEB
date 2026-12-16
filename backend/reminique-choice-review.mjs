import { choiceOf, contrastGroup } from './reminique-choice-judgment.mjs';
import { direction, minAlignment, project } from './reminique-choice-preference.mjs';
import { dayBatches, localDay, quietGap } from './reminique-choice-days.mjs';

// These two positions were known BEFORE the pick. They are not extra
// judgments or training examples. No attempt to reconstruct older trials.
export function setupChoiceReview(db){
  db.exec(`CREATE TABLE IF NOT EXISTS memory_choice_reviews(
    seq INTEGER PRIMARY KEY, review TEXT NOT NULL);
    CREATE TRIGGER IF NOT EXISTS memory_choice_review_drop AFTER DELETE ON memory_image_choices BEGIN
      DELETE FROM memory_choice_reviews WHERE seq=OLD.seq OR EXISTS(
        SELECT 1 FROM json_each(review,'$.support') WHERE value=OLD.seq);
    END;`);
}

export function saveChoiceReview(db,seq,trial){
  const {review}=trial;
  if(!review||trial.decision==='followed'||trial.decision==='other')return;
  // The person can withdraw a supporting comparison while a preview is open.
  const json=JSON.stringify(review);
  db.prepare(`INSERT INTO memory_choice_reviews
    SELECT ?,? WHERE NOT EXISTS (SELECT 1 FROM json_each(?,'$.support')
      WHERE value NOT IN (SELECT seq FROM memory_image_choices))`).run(seq,json,json);
}

function* comparisons(rows){
  const independent=rows.filter(r=>r.decision!=='followed'&&r.decision!=='other');
  const past=new Map();
  for(const row of independent){
    const x=row.review;
    if(x){
      const origin=past.get(x.support[0]);
      const content=origin?.decision==='preference';
      // Use saved features of the active encoder only. An index backfill or
      // a different model cannot inherit another model's wins or losses.
      if(origin&&(!content||row.semantic)&&x.support.every(seq=>past.has(seq)&&(!content||past.get(seq).semantic))){
        yield {row,origin,content,x};
      }
    }
    past.set(row.seq,row);
  }
}

export function reviewSummary(rows){
  let total=0,corrected=0,lost=0,offered=0,missed=0,avoided=0,withheld=0;
  let reverted=0,recovered=0,prevented=0;
  for(const {row:{pick},x} of comparisons(rows)){
    total++;
    if(x.reverted){
      reverted++;
      if(x.original===pick)recovered++;
      else if(x.original===null&&x.adjusted!==pick)prevented++;
    }
    if(x.adjusted===null){
      if(x.original===pick)withheld++;else avoided++;
    }else if(x.original===null){
      if(x.adjusted===pick)offered++;else missed++;
    }else if(x.adjusted===pick)corrected++;
    else if(x.original===pick)lost++;
  }
  if(total)return {total,corrected,lost,offered,missed,avoided,withheld,reverted,recovered,prevented};
}

// Only compare like interventions. In particular, an abstention does not
// count as a hit. A protective hold is observed, never overruled here.
function preferOriginal(rows,now,rule,review,list,current){
  // A->B and B->A need not have the same record. Follow the proposed
  // picture rather than its screen position when comparing directions.
  const axis=direction(current[review.adjusted],current[1-review.adjusted]);
  if(!axis)return false;
  const content=rule.group==='content',samples=[];
  for(const {row,origin,x,content:visual} of comparisons(rows)){
    if(content!==visual||origin.decision!==rule.method||x.cause!==review.cause||
       x.adjusted===null||(x.original===null)!==(review.original===null)||
       row.candidates.length!==list.length||localDay(row.at)===localDay(now)||row.at>=now)continue;
    if(!content&&contrastGroup(row.candidates)!==rule.group)continue;
    const values=content?row.semantic:row.candidates.map(c=>c.values);
    const other=direction(values[x.adjusted],values[1-x.adjusted]);
    if(!other||project(axis,other)<(content?minAlignment:.8)||!rule.match(other))continue;
    samples.push(row);
  }
  // One date, one vote. Neither reusing a picture nor repeatedly clicking
  // the same position can establish a run. A long gap resets both ways.
  const seen=new Set(list.map(c=>c.id).filter(Boolean));
  const fresh=[];
  let last=now;
  for(const row of samples.reverse()){
    if(last-row.at>=quietGap)break;
    if(row.candidates.some(c=>seen.has(c.id)))continue;
    for(const c of row.candidates)if(c.id)seen.add(c.id);
    fresh.push(row);
    last=row.at;
  }
  let original=false,streak=0;
  const positions=new Set();
  for(const day of dayBatches(fresh.reverse())){
    const hits=day.filter(r=>r.review.adjusted===r.pick).length;
    const vote=hits===0?-1:hits===day.length?1:0;
    if(!vote||Math.sign(streak)!==vote){streak=0;positions.clear();}
    if(!vote)continue;
    streak+=vote;
    for(const row of day)positions.add(row.pick);
    if(Math.abs(streak)>=3&&positions.size>1)original=vote<0;
  }
  return original;
}

export function reviewAdjustment(rows,now,rule,list,values,base,proposal){
  const original=choiceOf(base),adjusted=choiceOf(proposal);
  if(original===adjusted)return proposal;
  const review={cause:rule.disputed?'measurement':rule.cause,support:rule.support,original,adjusted};
  // A refit can propose a new winner only for two pictures.
  // After rollback, keep the proposal blind so new evidence can redeem it.
  const reverted=adjusted!==null&&list.length===2&&preferOriginal(rows,now,rule,review,list,values);
  return {...(reverted?base:proposal),review:{...review,reverted}};
}
