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

function situation({learned,similar}) {
  if(learned===null)return similar===null?'none':'similar';
  if(similar===null)return 'learned';
  return learned===similar?'agree':'split';
}

// Both predictors can be good when they agree and poor when they disagree.
// Compare them on exactly the same past trials, including misses by both.
// The current selection is deliberately not an argument to this function.
export function judgeChoice(candidates,{learned,similar},history) {
  const kind=situation({learned,similar});
  if(kind==='none')return 'none';
  const group=contrastGroup(candidates),n=candidates.length;
  const decay=2**(-1/8); // halve the influence of a result after eight comparable choices
  let trials=0,weight=1,total=0,first=0,model=0,nearest=0;
  for(let i=history.length-1;i>=0;i--){
    const row=history[i];
    if(row.candidates.length!==n||kind!==situation(row)||group!==contrastGroup(row.candidates))continue;
    trials++;
    total+=weight;
    if(row.pick===0)first+=weight;
    if(row.pick===row.learned)model+=weight;
    if(row.pick===row.similar)nearest+=weight;
    weight*=decay;
  }
  if(trials<4)return 'learning';
  // Require more than a single weighted hit over both simple baselines.
  // A split also needs that margin over the competing prediction.
  if(Math.max(model,nearest)<=Math.max(first,total/n)+1)return 'weak';
  if(kind==='agree')return 'agree';
  if(kind==='split'&&Math.abs(model-nearest)<=1)return 'close';
  return model>nearest?'learned':'similar';
}

export const choiceOf=row=>{
  if(row.decision==='agree'||row.decision==='learned')return row.learned;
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
    const group=contrastGroup(row.candidates),size=row.candidates.length;
    const key=group+size;
    if(!groups.has(key))groups.set(key,{group,size,items:[]});
    groups.get(key).items.push(row);
  }
  const contexts=Array.from(groups.values(),({group,size,items})=>{
    const last=items.at(-1),guess=choiceOf(last),result=choiceScore(items,choiceOf);
    return {group,size,...result,held:items.length-result.attempts,decision:last.decision,
      correct:guess===null?null:guess===last.pick};
  });
  return {...score,held:recorded.length-score.attempts,contexts};
}
