import { predictChoice, predictBatches } from './reminique-choice-model.mjs';

// Classify the differences between the options, never the winner. These are
// properties of the comparison, not explanations of the person's intent.
function contrastGroup(candidates) {
  // Stored features are RGB, brightness, saturation, contrast and width share.
  const spread=read=>{
    const values=candidates.map(c=>read(c.values));
    return Math.max(...values)-Math.min(...values);
  };
  // Channel differences remove a shared brightness shift. Match the 0–100
  // scale of the palette, brightness and aspect measurements.
  const chroma=Math.max(spread(([r,g])=>(r-g)/2),spread(([,g,b])=>(g-b)/2),
    spread(([r,,b])=>(r-b)/2),spread(v=>v[4]));
  const light=Math.max(spread(v=>v[3]),spread(v=>v[5]*100/128));
  const ranges=[['color',chroma],['light',light],['aspect',spread(v=>v[6])]]
    .sort((a,b)=>b[1]-a[1]);
  // Small differences in rounded preview measurements should not break ties.
  return ranges[0][1]-ranges[1][1]<4?'mixed':ranges[0][0];
}

const features=x=>x.values.map(v=>v/100);
const localDay=at=>new Date(at).toDateString();
const dayBatches=rows=>[...Map.groupBy(rows,r=>localDay(r.at)).values()];
const quietGap=30*86400000;

// Fit only from still-eligible, independent picks. A long pause starts a new
// series for prediction without deleting history or rewriting earlier scores.
export function forecastChoice(candidates,rows,now) {
  const group=contrastGroup(candidates),history=[];
  let next=now;
  for(let i=rows.length-1;i>=0;i--){
    const row=rows[i];
    if(row.candidates.length!==candidates.length||contrastGroup(row.candidates)!==group)continue;
    if(next-row.at>=quietGap){
      if(!history.length)return {candidates,learned:null,similar:null,decision:'paused'};
      break;
    }
    history.push(row);
    next=row.at;
  }
  history.reverse();
  const examples=history.map(r=>({seq:r.seq,at:r.at,pick:r.pick,options:r.candidates.map(features)}));
  const options=candidates.map(features);
  // Keep the within-session predictor while there are too few days to
  // evaluate four comparable, prior predictions.
  const batches=dayBatches(examples);
  const daily=batches.length>=5;
  const forecast=daily?predictBatches(options,batches,true):predictChoice(options,examples);
  let decision=judgeChoice(candidates,forecast,history,daily);
  if(daily&&forecast.learned!==null){
    const last=examples.slice(-2).map(e=>predictChoice(options,[e]).learned);
    if(last[0]!==null&&last[0]===last[1]&&last[0]!==forecast.learned)decision='shifting';
  }
  const trial={candidates,...forecast,decision};
  const pick=choiceOf(trial);
  if(daily&&pick!==null&&batches.slice(-3).every(batch=>predictChoice(options,batch).learned===pick)){
    trial.trendSeq=batches.at(-3)[0].seq;
  }
  return trial;
}

const byContent=row=>row.decision==='preference'||row.decision==='uncertain';

function situation({learned,similar}) {
  if(learned===null)return similar===null?'none':'similar';
  if(similar===null)return 'learned';
  return learned===similar?'agree':'split';
}

// Both predictors can be good when they agree and poor when they disagree.
// Compare them on exactly the same past trials, including misses by both.
// The current selection is deliberately not an argument to this function.
export function judgeChoice(candidates,{learned,similar},history,daily=false) {
  const kind=situation({learned,similar});
  if(kind==='none')return 'none';
  const group=contrastGroup(candidates),n=candidates.length;
  const decay=2**(-1/8); // halve the influence of a result after eight comparable choices
  const comparable=history.filter(row=>!byContent(row)&&row.candidates.length===n&&kind===situation(row)&&group===contrastGroup(row.candidates));
  if(comparable.length<4)return 'learning';
  // A long session should not decide which predictor to trust, either.
  const batches=daily?dayBatches(comparable):comparable.map(r=>[r]);
  let weight=1,total=0,first=0,model=0,nearest=0;
  for(const batch of batches.reverse()){
    total+=weight;
    for(const row of batch){
      const share=weight/batch.length;
      if(row.pick===0)first+=share;
      if(row.pick===row.learned)model+=share;
      if(row.pick===row.similar)nearest+=share;
    }
    weight*=decay;
  }
  // Require more than a single weighted hit over both simple baselines.
  // A split also needs that margin over the competing prediction.
  if(Math.max(model,nearest)<=Math.max(first,total/n)+1)return 'weak';
  if(kind==='agree')return 'agree';
  if(kind==='split'&&Math.abs(model-nearest)<=1)return 'close';
  return model>nearest?'learned':'similar';
}

export const choiceOf=row=>{
  if(row.decision==='agree'||row.decision==='learned'||row.decision==='preference')return row.learned;
  if(row.decision==='similar')return row.similar;
  return null;
};

export function choiceScore(rows,prediction) {
  let attempts=0,hits=0,first=0;
  for(const row of rows){
    const guess=prediction(row);
    if(guess==null)continue;
    attempts++;
    if(guess===row.pick)hits++;
    if(row.pick===0)first++;
  }
  return {attempts,hits,first};
}

// Legacy rows inform future decisions, but cannot earn retrospective credit.
export function judgmentReport(rows) {
  const recorded=rows.filter(row=>row.decision!=null);
  const score=choiceScore(recorded,choiceOf);
  const groups=new Map();
  for(const row of recorded){
    const group=byContent(row)?'content':contrastGroup(row.candidates),size=row.candidates.length;
    const key=group+size;
    if(!groups.has(key))groups.set(key,{group,size,items:[]});
    groups.get(key).items.push(row);
  }
  const contexts=Array.from(groups.values(),({group,size,items})=>{
    const last=items.at(-1),guess=choiceOf(last),result=choiceScore(items,choiceOf);
    const dates=new Set(items.filter(r=>Number.isFinite(r.at)).map(r=>localDay(r.at)));
    return {group,size,...(dates.size?{days:dates.size}:{}),...result,held:items.length-result.attempts,decision:last.decision,
      correct:guess===null?null:guess===last.pick};
  });
  return {...score,held:recorded.length-score.attempts,contexts};
}
