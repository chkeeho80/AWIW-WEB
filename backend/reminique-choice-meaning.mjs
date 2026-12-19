import { localDay } from '../shared/local-day.js';
import { quietGap } from './reminique-choice-days.mjs';

// Resolve the transient anchors back to the same independent measurements
// used by the lexical check. No new history query or durable text index.
export function meaningPlan(query,groups,local,links,now){
  const bySeq=new Map(local.map(r=>[r.seq,r]));
  const byAnchor=new Map();
  for(const {seq,anchor} of links){
    const row=bySeq.get(seq);
    if(!row||row.at>now||now-row.at>=quietGap)continue;
    if(!byAnchor.has(anchor))byAnchor.set(anchor,[]);
    byAnchor.get(anchor).push(row);
  }
  const options=[];
  for(const [phrase,{turns,disjoint}] of groups){
    if(turns.size<2)continue;
    const rows=[];
    for(const [anchor,requestTurn] of turns){
      for(const row of byAnchor.get(anchor)??[])rows.push({...row,requestTurn});
    }
    if(new Set(rows.map(r=>r.requestTurn)).size<2||new Set(rows.map(r=>localDay(r.at))).size<2)continue;
    options.push({phrase,rows,disjoint});
    if(options.length>5)return; // Never silently omit a competing interpretation.
  }
  if(options.some(x=>x.disjoint))return {query,options};
}

// The similarity score only determines how much review is warranted.
// A weak match or two close interpretations never justify sending text.
export function meaningRoute(scores,guards){
  if(!Array.isArray(scores)||!scores.length||scores.length!==guards.length||
     !Array.from(scores).every(x=>Number.isFinite(x)&&Math.abs(x)<=1))return;
  const best=Math.max(...scores),index=scores.indexOf(best);
  if(best<0.60||!guards[index]||scores.some((x,i)=>i!==index&&best-x<0.10))return;
  return {index,action:best>=0.80?'hold':'review'};
}

// Cosine similarity is not a probability. Require both a strong match
// and clear separation from the next repeated description. Even then,
// a match can only pause this one suggestion.
export async function checkMeaning(plan,engine,trial,now,provider,signal,offer,accept){
  if(!plan||!provider?.compareRequests||!provider.current()||signal.aborted)return;
  const {query,options}=plan;
  const guards=options.map(x=>x.disjoint&&engine.requestGuard(trial,x.rows,now()));
  if(!guards.some(Boolean))return;
  const scores=await provider.compareRequests([query,...options.map(x=>x.phrase)],signal);
  if(signal.aborted||!provider.current()||engine.expired(trial,now()))return;
  const route=meaningRoute(scores,guards);
  if(!route)return;
  const hold=guards[route.index];
  if(route.action==='hold'&&!accept)return hold();
  // This callback may prepare a one-time offer, never an outbound request.
  // Only the winning description is needed. Do not retain all the options.
  const item=options[route.index];
  const {support}=hold;
  if(route.action==='hold')return accept({hold,support});
  offer?.({prior:item.phrase,current:query,hold,support});
}
