// Only pass eligible comparisons of the same kind, oldest first. Never
// change the journal: exclusions or another day of evidence can change
// which observations qualify on the next request.
const day=86400000;
export const quietGap=30*day;
export const localDay=at=>new Date(at).toDateString();
export const dayBatches=rows=>[...Map.groupBy(rows,r=>localDay(r.at)).values()];

// A change has two sides: a consistent earlier choice and an independent
// run in a different direction. A day counts once, regardless of clicks.
// Keep the original journal intact so that withdrawals take effect immediately.
export function changedPreference(days,winner){
  if(days.length<5)return;
  const current=winner(days.at(-1));
  if(current==null)return;
  let from=days.length-1;
  while(from>0&&winner(days[from-1])===current)from--;
  if(from<4)return;
  const before=days.slice(from-4,from),after=days.slice(from);
  const previous=winner(before[0]);
  if(previous==null||!before.every(batch=>winner(batch)===previous))return;
  // Repeatedly pressing a fixed button cannot establish a reversal.
  const varied=batches=>batches.some(batch=>batch.some(r=>r.pick!==batches[0][0].pick));
  if(after.length<4||!varied(after))return {blocked:true};
  if(!varied(before))return;
  return {from,current,previous,priorStart:before[0][0].seq};
}

export function choiceWindow(rows,now,winner,lastActivity=rows.at(-1)?.at){
  const days=dayBatches(rows);
  const last=days.at(-1);
  if(!last)return {daily:false,batches:[]};
  const latest=last.at(-1).at;
  // A burst may help with today's work. Until three different dates
  // corroborate a habit, never borrow clicks or trust from another day.
  if(days.length<3){
    const active=localDay(latest)===localDay(now)?last:[];
    return {daily:false,batches:active.map(r=>[r])};
  }

  // Hold a fresh conflict. After two quiet days, let an independently
  // supported preference speak again if just the last day diverged.
  // A second contrary day prevents this, as does an ambiguous prior run.
  // A gap in alignment alone does not prove the person stopped comparing.
  if(days.length>=5&&now-lastActivity>=2*day){
    const recent=days.slice(-5).map(winner);
    const exception=recent.pop();
    if(exception!=null&&recent[0]!=null&&exception!==recent[0]&&recent.every(v=>v===recent[0])){
      // An apparent exception may be the first step back to a proven
      // preference. Keep it for the normal change checks after a pause.
      const change=changedPreference(days.slice(0,-1),winner);
      if(change?.previous===exception)return {daily:true,batches:days};
      days.pop();
      if(now-days.at(-1).at(-1).at>=quietGap)return {daily:true,batches:[]};
      return {daily:true,batches:days,restored:recent[0]};
    }
  }
  return {daily:true,batches:days};
}
