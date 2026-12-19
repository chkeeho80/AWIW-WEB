import { isResting } from '../shared/reminique-recall-order.js';
import { verifiedEpisodeRecord } from './reminique-episodes.mjs';
import { purposeKey } from './reminique-work-context.mjs';
import { recallOf } from './reminique-recall.mjs';

// Compare a verified intention as it stood at the time of the episode.
// Never walk back from a withdrawn, unavailable or newly changed purpose.
function purpose(record,owner,visible,now){
  if(record?.kind!=='plan')return;
  const goal=verifiedEpisodeRecord(record,visible,now);
  if(goal?.workKey===owner&&goal.decision.subject==='purpose')return purposeKey(goal.decision.text);
}

function captionSize(point){
  if(point?.kind!=='edit'||point.basis!=='saved'||!point.subtitles||!point.caption||!point.frame||
     !point.source||!Number.isSafeInteger(point.revision)||!Number.isSafeInteger(point.width)||
     !Number.isSafeInteger(point.height)||!Number.isFinite(point.fontSize)||point.fontSize<8||point.fontSize>256)return;
  return point.fontSize;
}

// Size is evidence only for subtitle legibility, on comparable saved frames.
// Fingerprints are scoped to one work and must never be compared across works.
function sizeMatch(current,stop,fix,local){
  const a=JSON.parse(stop.content).situation,b=JSON.parse(fix.content).situation;
  const size=captionSize(a);
  if(!size||size!==captionSize(b)||a.source!==b.source||a.revision>b.revision||
     a.width!==b.width||a.height!==b.height||a.width!==current.width||a.height!==current.height||
     (local&&(b.source!==current.source||current.revision<b.revision)))return;
  return current.fontSize===size;
}

export function createRemedySelection({topic,key,now,visible,goalAt,current}){
  const goal=purpose(goalAt?.(key,Number.MAX_SAFE_INTEGER),key,visible,now);
  const size=topic==='caption'&&captionSize(current);
  const maximum=Number(!!goal)+Number(!!size);
  // Only the best comparable experience per work counts. The indexed
  // stream is newest first within a work. Do not count echoes as votes.
  const sources=new Map();
  let best=-1;
  const complete=owner=>sources.get(owner)?.score===maximum;
  function consider(label,owner,stop,fix){
    const local=owner===key;
    if(complete(owner))return;
    let matches=0,conflict=false;
    if(goal){
      const atFix=goalAt(owner,fix.at);
      const then=atFix&&atFix.at<=stop.at&&purpose(atFix,owner,visible,now);
      if(then===goal)matches++;
      else if(then)conflict=true;
    }
    if(size){
      const same=sizeMatch(current,stop,fix,local);
      if(same)matches++;
      else if(same===false)conflict=true;
    }
    // Conflicting clues confer no advantage. Missing evidence alone
    // must not demote the old default of current work, then recency.
    const score=conflict?0:matches;
    if(score<best||sources.get(owner)?.score>=score)return;
    best=score;
    sources.set(owner,{score,label,at:fix.at,rowid:fix.rowid});
  }
  function choice(){
    const own=sources.get(key);
    if(own?.score===best)return own.label;
    const votes=new Map();
    let winner;
    const later=(a,b)=>a.at>b.at||a.at===b.at&&a.rowid>b.rowid;
    for(const source of sources.values()){
      const {score,label,at}=source;
      if(score!==best)continue;
      // A pin keeps evidence available. It does not turn an old success
      // into a fresh independent confirmation.
      const fresh=!isResting({recall:recallOf({kind:'solution',at},undefined,'auto',now)});
      const vote=votes.get(label)??{label,count:0,last:source};
      if(fresh)vote.count++;
      if(later(source,vote.last))vote.last=source;
      votes.set(label,vote);
    }
    for(const vote of votes.values()){
      if(!winner||vote.count>winner.count||vote.count===winner.count&&later(vote.last,winner.last))winner=vote;
    }
    return winner?.label;
  }
  return {consider,choice,complete};
}
