import { differentSubject, refersTo } from './reminique-remedy-methods.mjs';
import { keyOf, receiptKey } from './reminique-keys.mjs';
import { firstRecalled, isResting } from '../shared/reminique-recall-order.js';
import { situationSummary, editResultId, permitsSituation } from './reminique-situation.mjs';
import { calibratedForecast } from './reminique-forecast-calibration.mjs';
import { createForecastReview, temperForecast } from './reminique-forecast-review.mjs';
import { axis, reuseReason } from '../shared/reminique-forecast.js';
import { outcomeRequest, captionForecast, forecastSetting, settingTrial } from './reminique-forecast.mjs';
import { retryReport, retryRecord, reviewReceipt, sameTrial } from './reminique-retries.mjs';
import { compareSituation } from './reminique-comparison.mjs';
import { delivered, reactionHint, remedyReaction, reviewSuggestion } from './reminique-remedy-feedback.mjs';
import { experienceRequest, experienceHint, remedyFor, verifiedRemedy, omittedMethod } from './reminique-remedies.mjs';
import { episodeQuestion, historicalCorrection, reportReference } from '../shared/reminique-episodes.js';
import { allowsWorkSignal } from './reminique-signals.mjs';
import { createRemedySelection } from './reminique-remedy-selection.mjs';
import { episodeFacts, episodeWindow, verifiedEpisodeRecord, interpretEpisode, solutionParent, appendSelections } from './reminique-episodes.mjs';
import { orderSource, orderUses, projectOrders, repeatsAfterPlan, reviseOrder, sameOrder } from './reminique-work-sequence.mjs';
import { randomUUID } from 'node:crypto';
import { isObjection } from './reminique-reasons.mjs';
import { audio, mentionedTopics } from './reminique-context.mjs';
import { isWorkspaceRequest } from './reminique-assist.mjs';
import { validWork } from './reminique-works.mjs';
import { createPersonality } from './reminique-personality.mjs';
import { rememberReport, reviseReport } from './reminique-report-revisions.mjs';
import { canRecordWork, reportCorrection, followUp, groupAdjustment, musicSubject, originalGroup, reviseGroup, personalDecision, progressHistory, progressOf, safeLine, skip, supersedes, workDecisions } from './reminique-work-decisions.mjs';
export { personalDecision } from './reminique-work-decisions.mjs';
import { completionSubject, decisionSubject, stepSubject, subjectOf } from '../shared/reminique-decisions.js';
import { earliestRecall, recallOf, reinforced, reportDays } from './reminique-recall.mjs';

const day=86400000;
const journalOnly=row=>row.kind==='trial'||row.kind==='solution'||row.kind==='remedy';
const fingerprint=({message,reply})=>receiptKey([message,reply.trim()]);
const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
const invalid=()=>fail(400,'Invalid memory request.');
const stale=()=>fail(409,'Memory settings have changed.');
const areas=new Set(['home','assets','composer','character','director','edit','synavique','reminique','comfy','settings','civitai','other']);
const labels={
  direction:{portrait:'vertical video',landscape:'horizontal video'},imageShape:{portrait:'vertical images',landscape:'horizontal images'},
  duration:{short:'short clips',long:'long clips'},tempo:{fast:'fast music',slow:'slow music'},sound:{silent:'silent video'},
};

// Page by subject, so the latest decision and every previous version stay
// together even if the search only matched an older wording.
function journalPage(memories,{index,query,focus}){
  const size=30,groups=new Map(),term=query.trim().toLowerCase();
  for(const row of memories){
    const key=row.subject?JSON.stringify([row.workKey,row.subject]):row.retryOf??row.id;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(row);
  }
  const results=[...groups.values()].filter(group=>!term||group.some(row=>row.text?.toLowerCase().includes(term)));
  const count=Math.ceil(results.length/size);
  if(focus)index=Math.floor(results.findIndex(group=>group.some(row=>row.id===focus))/size);
  index=Math.max(0,Math.min(index,count-1));
  return {rows:results.slice(index*size,(index+1)*size).flat(),info:{index,count,total:memories.length}};
}

export function createContinuity({db,reference,controls,memoryHistory,conversations,works,choiceSource,selections}) {
  db.exec('CREATE TABLE IF NOT EXISTS companion_control(id INTEGER PRIMARY KEY CHECK(id=1),enabled INTEGER NOT NULL,revision INTEGER NOT NULL);'+
    'INSERT OR IGNORE INTO companion_control VALUES(1,1,0);'+
    'CREATE TABLE IF NOT EXISTS companion_memories(id TEXT PRIMARY KEY, at INTEGER NOT NULL, area TEXT NOT NULL, kind TEXT NOT NULL, content TEXT NOT NULL)');
  const prefs=db.prepare('SELECT enabled,revision FROM companion_control WHERE id=1');
  const readPace=()=>reference.readPace?.()??{pace:'manual',paceRevision:0};
  let pendingReaction;
  const bump=db.prepare('UPDATE companion_control SET revision=revision+1 WHERE id=1');
  const workField="json_extract(content,'$.workKey')";
  const reactionScope="(kind='remedy' OR (kind='solution' AND json_extract(content,'$.retryOf') IS NOT NULL))";
  const fixTopic="json_extract(content,'$.remedyTopic')";
  const extended="json_extract(content,'$.priority')='hold' OR json_extract(content,'$.uses[#-1]') IS NOT NULL";
  db.exec(`CREATE INDEX IF NOT EXISTS companion_work ON companion_memories(${workField},at);
    CREATE INDEX IF NOT EXISTS companion_time ON companion_memories(at);
    CREATE INDEX IF NOT EXISTS companion_kind ON companion_memories(kind,at);
    CREATE INDEX IF NOT EXISTS companion_purpose ON companion_memories(${workField},at) WHERE json_extract(content,'$.subject')='purpose';
    CREATE INDEX IF NOT EXISTS companion_reactions ON companion_memories(json_extract(content,'$.topic'),at) WHERE ${reactionScope};
    CREATE INDEX IF NOT EXISTS companion_fix_local ON companion_memories(${fixTopic},${workField},at) WHERE kind='solution';
    CREATE INDEX IF NOT EXISTS companion_fix_topic ON companion_memories(${fixTopic},at) WHERE kind='solution';
    CREATE INDEX IF NOT EXISTS companion_priority ON companion_memories(${workField},area,json_extract(content,'$.subject'))
      WHERE json_extract(content,'$.priority') IS NOT NULL;
    CREATE INDEX IF NOT EXISTS companion_extended ON companion_memories(at) WHERE ${extended};
    CREATE INDEX IF NOT EXISTS companion_note ON companion_memories(area,json_extract(content,'$.text')) WHERE kind='note';`);
  const select=(where,fields='*')=>db.prepare('SELECT '+fields+' FROM companion_memories '+where+' ORDER BY at DESC,rowid DESC');
  const list=select('');
  const byWork=select('WHERE '+workField+' IS ?');
  const decisions=select("WHERE "+workField+" IS ? AND kind IN ('plan','pending')");
  const hasPriority=db.prepare(`SELECT 1 FROM companion_memories WHERE ${workField}=? AND area=?
    AND json_extract(content,'$.subject')=? AND json_extract(content,'$.priority') IS NOT NULL LIMIT 1`);
  const goalAt=db.prepare("SELECT * FROM companion_memories WHERE "+workField+"=? AND at<=? "+
    "AND json_extract(content,'$.subject')='purpose' ORDER BY at DESC,rowid DESC LIMIT 1");
  const history=db.prepare(`SELECT rowid AS seq,* FROM companion_memories
    WHERE ${workField} IS ? AND at>=? AND (at,rowid)<(?,?) AND kind IN (SELECT value FROM json_each(?))
    ORDER BY at DESC,rowid DESC`);
  const following=db.prepare(`SELECT rowid AS seq,* FROM companion_memories
    WHERE ${workField} IS ? AND (at,rowid)>(?,?) AND kind IN ('plan','pending')
    ORDER BY at,rowid`);
  const remedies=select("WHERE "+workField+" IS ? AND kind='solution' AND json_extract(content,'$.solutionFor')=?", 'rowid AS seq,*');
  // Backfill only the search key of older journals. An empty key marks an
  // unclassified pair. Keep it on the source so forget/clear need no cleanup.
  // Bind NULL so SQLite seeks the topic index instead of scanning all fixes.
  const unindexedFixes=db.prepare(`SELECT rowid,at,content FROM companion_memories
    WHERE kind='solution' AND ${fixTopic} IS ? LIMIT 256`);
  const indexFix=db.prepare("UPDATE companion_memories SET content=json_set(content,'$.remedyTopic',?) WHERE rowid=?");
  function indexEarlierFixes(){
    if(!unindexedFixes.get(null))return;
    transaction(()=>{
      for(let batch=unindexedFixes.all(null);batch.length;batch=unindexedFixes.all(null)){
        for(const {rowid,at,content} of batch){
          const fix=JSON.parse(content);
          const parent=typeof fix.solutionFor==='string'&&one.get(fix.solutionFor);
          const stop=parent?.kind==='pending'&&parent.at<at&&{...JSON.parse(parent.content),kind:parent.kind};
          const remedy=stop&&typeof stop.subject==='string'&&stop.workKey===fix.workKey&&remedyFor(stop,fix);
          indexFix.run(remedy?.topic??'',rowid);
        }
      }
    });
  }
  // Stream this work first, then other works, newest first in each.
  // The index only routes candidates. Revalidate both sources at use time.
  const byProblem=`WHERE kind='solution' AND ${fixTopic}=? AND ${workField}`;
  const multipleCaptions=db.prepare(`SELECT 1 FROM companion_memories
    WHERE kind='solution' AND ${fixTopic}='caption' LIMIT 1 OFFSET 1`);
  const localFixes=select("WHERE "+workField+"=? AND kind='solution'");
  const workFixes=db.prepare(`SELECT rowid,* FROM companion_memories ${byProblem}=? ORDER BY at DESC,rowid DESC`);
  const otherOwners=db.prepare(`SELECT DISTINCT ${workField} AS owner FROM companion_memories ${byProblem}<>?`);
  function* fixesFor(topic,key,catalog,complete,local){
    indexEarlierFixes();
    // Seek each work separately. Once it has its strongest match, skip
    // all its older duplicates without reading and parsing their text.
    function* fromWork(owner){
      for(const row of workFixes.iterate(topic,owner)){
        yield row;
        if(complete(owner))break;
      }
    }
    yield* fromWork(key);
    if(local||complete(key))return;
    for(const {owner} of otherOwners.iterate(topic,key)){
      if(catalog.has(owner))yield* fromWork(owner);
    }
  }
  const settingsTrials=select("WHERE kind='trial' AND "+workField+"=? AND json_extract(content,'$.topic')=?");
  const reactions=select(`WHERE ${reactionScope} AND (${workField}=? OR ${workField} IS NULL) AND json_extract(content,'$.topic')=?`);
  const retireFailure=db.prepare("UPDATE companion_memories SET content=json_set(content,'$.retired',1) "+
    "WHERE kind='remedy' AND "+workField+"=? AND json_extract(content,'$.topic')=? "+
    "AND json_extract(content,'$.label')=? AND json_extract(content,'$.rejected')=0 AND at<?");
  const byNote=select("WHERE kind='note' AND area=? AND json_extract(content,'$.text')=?");
  const reasonsOnly=select("WHERE kind='reason'");
  const one=db.prepare('SELECT rowid AS seq,* FROM companion_memories WHERE id=?');
  const expire=db.prepare("DELETE FROM companion_memories WHERE kind='reason' AND at<=?");
  // Old pins and recently reused memories can still qualify. Include their
  // work's decisions so a newer, now faint correction always wins.
  const candidates=db.prepare(`WITH retained AS (
    SELECT id,${workField} AS scope FROM companion_memories
    WHERE at<:since AND (${extended})
      AND (json_extract(content,'$.priority')='hold' OR json_extract(content,'$.uses[#-1]')>=:since)
  ) SELECT * FROM companion_memories WHERE at>=:since OR id IN (SELECT id FROM retained)
    OR ${workField} IN (SELECT scope FROM retained WHERE scope IS NOT NULL)
    ORDER BY at DESC,rowid DESC`);
  const evidence=select('WHERE id IN (SELECT value FROM json_each(?))','rowid AS seq,*');
  const reviewForecasts=createForecastReview(db,(ids,state,catalog)=>{
    const live=new Map();
    for(const row of items(evidence,JSON.stringify(ids))){
      const point=situations.get(row);
      if(!point||row.past||row.outcomePast||isResting(row)||!permitsSituation(point.kind,state.omitted)||
        !allowed(row,state)||(catalog&&!catalog.has(row.workKey)))continue;
      live.set(row.id,row);
    }
    return live;
  },memoryHistory,settings,scheduleCheck);
  let lastDecisionAt=Math.max(reviewForecasts.last(),db.prepare('SELECT max(at) stamp FROM companion_memories').get().stamp||0);
  function settings() {
    const {enabled,revision}=prefs.get(),auto=reference.read(),state=memoryHistory.status();
    const omitted=new Set([...auto.excluded,...controls.hidden()]);
    const recording=state.recording && !state.incomplete;
    return {enabled:!!enabled,revision,recording,auto,omitted,active:!!enabled && recording && auto.enabled};
  }
  // Batch nearby input saves. A very fast reply or a restart can beat the
  // timer, so prepare the same evidence (cut off before the reply) on entry.
  let pendingCheck,closed=false;
  function scheduleCheck(){
    if(closed)return;
    clearTimeout(pendingCheck);
    pendingCheck=setTimeout(()=>forecastReview().catch(()=>{}),180);
    pendingCheck.unref?.();
  }
  function close(){
    closed=true;
    clearTimeout(pendingCheck);
    memoryHistory.onForecastCommit?.(undefined);
  }
  // Bind private evidence to this one validated capture, never to the reply.
  const adjustments=new WeakMap();
  async function forecastReview(signal,point,until=Infinity,explanation,preview=null){
    if(closed)throw stale();
    const initial=settings();
    if(!initial.active)throw stale();
    const version=memoryHistory.workVersion?.();
    const catalog=point?.catalog??await works.catalog();
    function validate(){
      signal?.throwIfAborted();
      if(closed||memoryHistory.workVersion?.()!==version||point&&!point.current()||
        explanation?.live&&!explanation.live())throw stale();
      const live=settings();
      if(!live.active||live.revision!==initial.revision||live.auto.revision!==initial.auto.revision||
        live.omitted.size!==initial.omitted.size||[...live.omitted].some(key=>!initial.omitted.has(key)))throw stale();
    }
    validate();
    const pending=new Set(),graded=new Map();
    const scores=reviewForecasts.scores(initial,preview,catalog,pending,graded,row=>{
      const situation=situations.get(row);
      return situation?.[situation.kind==='edit'?'fontSize':axis[situation.kind]?.field];
    });
    // An initial statement of intent after reuse is not evidence of a
    // change. Require two live, dated journal entries for the same work.
    function changedGoal(owner,observed,at){
      const [last]=items(goalAt,owner,at);
      if(!last||last.at<=observed||last.past||isResting(last)||!allowed(last,initial))return false;
      const [first]=items(goalAt,owner,observed);
      return !!first&&!first.past&&!isResting(first)&&allowed(first,initial)&&
        progressOf(first)?.type==='purpose'&&first.text!==last.text&&
        ['purpose','withdrawn'].includes(progressOf(last)?.type);
    }
    const context={pending,graded,point,until,validate,explanation,changedGoal,preview};
    let behavior=[];
    try { behavior=await reviewForecasts.assess(pending,initial,catalog,signal,context); }
    catch { /* Unavailable evidence must not block a direct report. */ }
    validate();
    if(preview&&context.adjustments?.length)adjustments.set(point,context.adjustments);
    return {scores,...(behavior.length?{behavior}:{}),...(context.learning?.length?{learning:context.learning}:{}),
      ...(context.verification?.length?{verification:context.verification}:{})};
  }
  async function explainReuse(key,message,signal,live){
    const reason=reuseReason(message);
    if(!reason||!key||!isWorkspaceRequest())return false;
    const explanation={key,reason,live,matches:new Set()};
    await forecastReview(signal,null,reserve(1),explanation);
    if(explanation.changed)bump.run();
    return !!explanation.recorded;
  }
  const personality=createPersonality(db,settings);
  const journal=async()=>(await conversations()).reasons.read();
  // Keep private comparison keys outside the objects used by recall,
  // handoff, dreams and provider context. Only the journal projects details.
  const situations=new WeakMap();
  function items(statement=list,...args) {
    expire.run(Date.now()-30*day);
    // Group before filtering. A paused or forgotten decision must never
    // put a superseded one back in force.
    const seen=new Set(),now=Date.now(),observe=progressHistory(),countDays=reportDays(now);
    const rows=statement.all(...args).map(row=>{
      // Database ordering and search keys stay local to the journal.
      const {id,at,area,kind}=row;
      const {retired,outsideReport,report,uses,priority,situation,...record}=JSON.parse(row.content);
      if(kind==='solution')delete record.remedyTopic;
      const item={id,at,area,kind,...record};
      // A corrected group member is history, never evidence of progress
      // or a reason to mask the state that preceded that report.
      if(outsideReport)return {...item,past:true};
      if(situation)situations.set(item,situation);
      if(retired&&journalOnly(row))item.past=true;
      const subject=!journalOnly(row)&&item.workKey&&(item.subject??decisionSubject(item.text,item.kind));
      let step;
      if(subject){
        const key=JSON.stringify([item.workKey,subject]);
        item.subject=subject;
        step=!item.starts&&observe(item);
        // Also compare a legacy milestone to newer boundaries, e.g. a
        // correction from “through scene 4” to “through scene 3”.
        const replaced=subject==='completed'&&step&&seen.has(JSON.stringify([item.workKey,stepSubject(step)]));
        if(retired||replaced||seen.has(key))item.past=true;
        seen.add(key);
      }
      const recall=recallOf(item,uses,priority,now);
      if(recall)item.recall=recall;
      if(!retired)countDays(item,step,uses,priority);
      return item;
    });
    return projectOrders(rows,progressOf);
  }
  const activeItems=()=>items(candidates,{since:earliestRecall(Date.now())});
  function related(id) {
    const row=one.get(id);
    if(!row)return [];
    const {workKey}=JSON.parse(row.content);
    return workKey&&['plan','pending'].includes(row.kind)?items(decisions,workKey):items(one,id);
  }
  const soundWork=text=>audio.test(text)||/음악|목소리|보컬|발음|반주|녹음/.test(text);
  function allowed(record,state,reasons) {
    if (!state.active) return false;
    if (record.kind==='reason') return record.cause!=='corrected' && reasons.enabled && !state.omitted.has(record.topic);
    if(record.kind==='trial')return permitsSituation(record.topic,state.omitted);
    if(record.kind==='remedy'&&record.topic==='music'&&state.omitted.has('tempo'))return false;
    const line=orderSource(record);
    const step=progressOf(record);
    if(state.omitted.has('sound')&&(step||record.subject==='next'||journalOnly(record))&&soundWork(line))return false;
    const topic=step?.task&&subjectOf(step.task)||record.subject?.split('.')[0];
    if(musicSubject.test(topic)&&
      (state.omitted.has('tempo')||state.omitted.has('sound')))return false;
    if(['voice','leadVoice'].includes(topic)&&state.omitted.has('sound'))return false;
    return ![...mentionedTopics(line)].some(topic=>state.omitted.has(topic));
  }
  // A compound message either reaches the journal together or not at all.
  function transaction(fn){
    if(db.isTransaction)return fn();
    db.exec('BEGIN IMMEDIATE');
    try{const result=fn();db.exec('COMMIT');return result;}
    catch(error){db.exec('ROLLBACK');throw error;}
  }
  function reserve(count){
    const start=Math.max(Date.now(),lastDecisionAt+1);
    lastDecisionAt=start+count-1;
    return start;
  }
  // Only consecutive saves of accepted statements in the *same* work can
  // finish out of order. A setting change, forget, clear or priority update
  // breaks the range. Never use this exception for preferences or edits.
  let workWrites;
  const experiential=row=>row.kind==='solution'||progressOf(row)?.type==='stopped';
  async function capture(key,rows,reaction,only,displayed,compare=false,reportedAt){
    if(!compare&&(reaction?reaction.rejected||!reaction.workKey:!rows.some(experiential)))return;
    const state=settings();
    if(!state.active)return;
    if(typeof compare==='string'){
      const attempts=feedbackFor(key,compare,state);
      const review=!attempts.some(row=>row.rejected)&&attempts.some(row=>situations.has(row));
      // Comparing alternative captions also needs the current frame even
      // before the user has reported a failure. Never observe a veto itself.
      const selecting=compare==='caption'&&!reaction&&!reportedAt&&permitsSituation('edit',state.omitted)&&
        (multipleCaptions.get()||unindexedFixes.get(null));
      if(!review&&!selecting)return;
    }
    // Only consult other live works when there are enough confirmed
    // predictions to affect confidence. Capture settings for this key alone.
    const checking=compare===true||compare?.kind&&!compare.outcome;
    const preparing=reportedAt&&reviewForecasts.hasInputs?.(key);
    const kind=compare===true||compare==='caption'?'edit':compare?.kind;
    const preview=!reportedAt&&kind&&reviewForecasts.hasChecks?.(kind)?kind:null;
    const full=preparing||preview||only&&checking&&reviewForecasts.canTemper(only.kind);
    let point;
    try{point=await works.capture?.(key,full?undefined:only,displayed,state.omitted,compare?.kind);}
    catch{ /* Use the normal work lookup without attaching a situation. */ }
    if((preparing||preview)&&point?.current?.()){
      try{await forecastReview(undefined,point,reportedAt??Date.now(),undefined,preview);}
      catch{ /* Optional interpretation checks cannot block the user's answer. */ }
    }
    return point;
  }
  function observed(row,key,state,observation){
    if(!observation||!state.active)return row;
    try{
      const situation=observation(key,state.omitted);
      if(situation)return {...row,situation};
    }catch{ /* Preserve explicit user statements if metadata is unavailable. */ }
    return row;
  }
  // Keep only a bounded report behind a server-issued reference. Each
  // accepted revision gets a fresh reference but inherits the first expiry.
  const batches=new WeakMap();
  function attachGroup(report,context){
    const batch={},revision=prefs.get().revision;
    batches.set(batch,{...context,revision});
    report.group={batch,workKey:context.workKey,revision};
  }
  function changeMember(member,include){
    const change=include?"json_remove(content,'$.retired','$.outsideReport')":
      "json_set(content,'$.retired',1,'$.outsideReport',1)";
    db.prepare('UPDATE companion_memories SET content='+change+' WHERE id=?').run(member.id);
    if(member.levels){
      const mix=include?"json_set(content,'$.retired',1)":"json_remove(content,'$.retired')";
      const update=db.prepare('UPDATE companion_memories SET content='+mix+' WHERE id=?');
      for(const id of member.levels)update.run(id);
    }
  }
  function saveWork(report,key,area,at,state,observation){
    const {rows,amend}=report;
    if(amend&&(amend.revision!==state.revision||key!==amend.workKey||area!==amend.area||
        amend.autoRevision!==state.auto.revision||amend.until<=Date.now()||
        !amend.original.every(row=>allowed(row,state))))return;
    if(report.unchanged){
      attachGroup(report,amend);
      return 'pending';
    }
    const accepted=rows.filter(row=>allowed(row,state));
    if(!accepted.length)return;
    const original=amend?.original??originalGroup(rows);
    const members=amend?new Map(amend.members):
      original&&accepted.length===rows.length&&original.every(row=>allowed(row,state))?new Map():undefined;
    const result=transaction(()=>{
      let saved;
      for(const [i,row] of accepted.entries()){
        const member=members?.get(row.subject);
        if(member){
          changeMember(member,amend.selected.has(row.subject));
          saved='pending';
          continue;
        }
        const item=experiential(row)?observed(row,key,state,observation):row;
        // A previously excluded member belongs to the report even if the
        // short correction window crosses midnight.
        saved=save({...item,workKey:key},area,amend?.reportedAt??at+i,state,undefined,members)??saved;
      }
      if(members&&(!amend||members.size!==amend.members.size))rememberReport(db,original,members);
      if(amend)bump.run();
      return saved;
    });
    if(result){
      const previous=workWrites?.key===key&&workWrites.to===state.revision;
      workWrites=amend?undefined:{key,from:previous?workWrites.from:state.revision,to:prefs.get().revision};
      if(members){
        const selected=amend?.selected??new Set(rows.map(row=>row.subject));
        if([...selected].every(subject=>members.has(subject)))
          attachGroup(report,{area,workKey:key,reportedAt:amend?.reportedAt??at,
            autoRevision:state.auto.revision,original,selected,members,
            until:amend?.until??Date.now()+300000});
      }
    }
    return result;
  }
  // Store the bounded reinforcement history with its source so forgetting
  // removes it too. Keep the original date and identity of dream evidence.
  function updateRecall(row,change) {
    const record=JSON.parse(db.prepare('SELECT content FROM companion_memories WHERE id=?').get(row.id).content);
    if(!change(record))return;
    transaction(()=>{
      db.prepare('UPDATE companion_memories SET content=? WHERE id=?').run(JSON.stringify(record),row.id);
      bump.run();
    });
  }
  function reuse(row,at){
    if(row.recall.mode==='rest')return;
    updateRecall(row,data=>{
      const days=reinforced(data.uses,row.at,at);
      if(days.at(-1)===row.recall.lastAt)return false;
      data.uses=days;
      return true;
    });
  }
  function save(record,area,at=Date.now(),state,point,members) {
    const step=progressOf(record);
    const occurrence=!!members||!!(record.workKey&&step?.key);
    const obsolete=musicSubject.test(record.subject)&&!record.scope?record.subject+'.volume':null;
    // Ordinary reports only append. Replay earlier decisions only when a
    // user priority or a dependent mix setting might need to carry over.
    const append=occurrence&&!obsolete&&!hasPriority.get(record.workKey,area,record.subject);
    const all=append?[]:record.kind==='reason'?items(reasonsOnly):record.kind==='note'?
      items(byNote,area,record.text):items(decisions,record.workKey??null);
    let replaced,recovered,trial;
    if(record.kind==='solution'){
      const parent=solutionParent(all,record,at);
      if(!parent||!allowed(parent,state))return;
      replaced=items(remedies,record.workKey,parent.id).find(row=>!row.past);
      if(replaced?.text===record.text||replaced?.at>=at)return 'skipped';
      recovered=remedyFor(parent,record);
      // A task name alone cannot identify a long-dormant problem. Require
      // a known problem/method pair and never reopen a dormant solution.
      if(parent.recall?.level==='faint'&&(!recovered||(replaced&&isResting(replaced))))return;
      record={...record,solutionFor:parent.id,remedyTopic:recovered?.topic??''};
      // One confirmed result can answer both a recorded interruption and
      // an earlier failed attempt. Retain a single, independently forgettable row.
      if(recovered?.topic==='caption'&&record.situation){
        const report=retryReport(record.text);
        if(report?.outcome==='worked'&&recovered.label===report.label){
          const rows=attemptsFor(record.workKey,report.topic,state);
          trial=retryRecord(report,rows,record.workKey,record.situation,situations,true);
          if(trial)record={...record,...recovered,outcome:report.outcome,retryOf:trial.record.retryOf};
        }
      }
    }
    if(record.edit){
      const current=all.find(row=>row.subject==='next'&&!row.past);
      if(current&&!allowed(current,state))return;
      const updated=reviseOrder(current,record.edit,at);
      if(!updated||!allowed(updated,state))return;
      record={...updated,workKey:record.workKey};
    }
    const exactReason=record.kind==='reason'&&all.find(item=>item.kind==='reason'&&item.topic===record.topic&&
      item.action===record.action&&item.value===record.value);
    const repeatedOrder=record.subject==='next'&&!record.retired&&!record.starts&&
      all.find(item=>item.subject==='next'&&!item.past&&item.sequence&&sameOrder(orderSource(item),record.text));
    const prior=exactReason||repeatedOrder||all.find(item=>record.kind==='reason'
      ? item.kind==='reason' && item.topic===record.topic && item.action===record.action
        && !isObjection(item)&&!isObjection(record)
      : !item.past && item.kind===record.kind && item.area===area && item.workKey===record.workKey && orderSource(item)===record.text);
    if(prior&&record.kind==='reason'&&prior.at>at)return 'skipped';
    // A new status report owns its timestamp and membership even if the
    // active wording matches. Notes, preferences and ordered task lists retain
    // their original identity. An explicit priority survives an exact repeat.
    const transition=step&&prior&&all.some(row=>!row.past&&row.at>prior.at&&row.at<=at&&(supersedes(step,progressOf(row))||repeatsAfterPlan(row,step)));
    if(prior?.recall&&!transition){
      if(!occurrence){
        reuse(prior,at);
        return record.kind;
      }
      if(prior.recall.mode!=='auto')record={...record,priority:prior.recall.mode};
    }
    const id=occurrence||transition?randomUUID():prior?.id??randomUUID();
    const member=members&&{id};
    if(member)members.set(record.subject,member);
    transaction(()=>{
      // A contextual result only updates that condition. Unscoped,
      // paired fixes keep the previous behavior. Refusals are independent.
      if(trial)retireOutcome(trial);
      else if(recovered)retireFailure.run(record.workKey,recovered.topic,recovered.label,at);
      // Forgetting a newer answer must not expose a superseded method.
      if(replaced)db.prepare("UPDATE companion_memories SET content=json_set(content,'$.retired',1) WHERE id=?").run(replaced.id);
      // A mix adjustment belongs to the selection in force at the time.
      // Do not carry it into a different track or a withdrawn decision.
      if(obsolete){
        const retire=db.prepare("UPDATE companion_memories SET content=json_set(content,'$.retired',1) WHERE id=? AND json_extract(content,'$.retired') IS NULL");
        for(const row of all)if(row.subject===obsolete&&row.at<=at){
          const changed=retire.run(row.id).changes;
          if(member&&changed)(member.levels??=[]).push(row.id);
        }
      }
      if(record.kind==='reason'&&record.cause==='personal'){
        db.prepare("UPDATE companion_memories SET content=json_set(content,'$.cause','corrected') "+
          "WHERE kind='reason' AND at<=? AND json_extract(content,'$.topic')=? AND json_extract(content,'$.cause')='personal'")
          .run(at,record.topic);
      }
      db.prepare('INSERT OR REPLACE INTO companion_memories VALUES(?,?,?,?,?)')
        .run(id,at,area,record.kind,JSON.stringify(record));
      reviewForecasts.observe(record,id,at,point);
      bump.run();
    });
    return record.kind;
  }
  function forget(id){
    const all=related(id),row=all.find(r=>r.id===id);
    if(!row)throw stale();
    db.exec('BEGIN IMMEDIATE');
    try{
      if(row.subject){
        const retire=db.prepare("UPDATE companion_memories SET content=json_set(content,'$.retired',1) WHERE id=?");
        for(const older of all){
          // Do not expose a previously closed step by erasing its evidence.
          if(orderUses(older,id))retire.run(older.id);
          if(!older.past||older.workKey!==row.workKey||older.at>row.at||older.id===id)continue;
          // Once the newer event is forgotten it can no longer mask the
          // superseded record on read. Persist that retirement first.
          if(older.subject===row.subject||supersedes(progressOf(row),progressOf(older)))retire.run(older.id);
        }
      }
      if(row.phase==='stopped'){
        db.prepare("DELETE FROM companion_memories WHERE kind='solution' AND json_extract(content,'$.solutionFor')=?").run(id);
      }
      // Forget only the selected observation. Independent reports retain
      // their own facts, never a dangling link to the forgotten condition.
      if(row.kind==='remedy'&&!row.retryOf)db.prepare("UPDATE companion_memories SET content=json_remove(content,'$.retryOf') "+
        "WHERE kind IN ('remedy','solution') AND "+workField+"=? AND json_extract(content,'$.retryOf')=?").run(row.workKey??null,id);
      db.prepare('DELETE FROM companion_memories WHERE id=?').run(id);
      bump.run();db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');throw error;}
  }
  function attemptsFor(key,topic,state){
    return items(reactions,key,topic).filter(row=>!row.past&&!row.outcomePast&&!isResting(row)&&allowed(row,state));
  }
  function feedbackFor(key,topic,state){
    // A follow-up is a local observation. It cannot grant permission,
    // introduce a new recommendation or count as a second independent veto.
    const rows=attemptsFor(key,topic,state);
    const ids=new Set(rows.map(row=>row.id));
    return rows.filter(row=>row.outcome!=='worked'&&!ids.has(row.retryOf));
  }
  function activeTrials(key,kind,state){
    return items(settingsTrials,key,kind).filter(r=>!r.past&&!isResting(r)&&allowed(r,state));
  }
  function recordTrial(request,key,point,revision,area,at=reserve(1)){
    const state=settings();
    if(!request.outcome||!state.active||state.auto.revision!==revision||!point?.current?.())return;
    const now=observed({},key,state,point.observation).situation;
    const record=settingTrial(request,now,key);
    if(!record||!allowed(record,state))return;
    const prior=activeTrials(key,request.kind,state).find(r=>{
      const prev=situations.get(r);
      return prev?.series===now.series&&prev[axis[request.kind].field]===request.value;
    });
    if(prior?.outcome===record.outcome)return;
    return transaction(()=>{
      if(prior)db.prepare("UPDATE companion_memories SET content=json_set(content,'$.retired',1) WHERE id=?").run(prior.id);
      return save(record,area,at,undefined,point);
    });
  }
  function assessed(estimate,state,point,key,now,value){
    const {kind}=now;
    if(!['likely','risk'].includes(estimate?.direction)||!reviewForecasts.canTemper(kind))return estimate;
    const usual=temperForecast(estimate,reviewForecasts.scores(state,kind,point.catalog)[0]);
    const setting=value??now[kind==='edit'?'fontSize':axis[kind].field];
    return calibratedForecast(usual,adjustments.get(point),key,now,setting,Date.now());
  }
  function forecast(request,key,point,revision,defer){
    const state=settings();
    if(!state.active||state.auto.revision!==revision||!point?.current?.())return;
    const now=observed({},key,state,point.observation).situation;
    if(!now||now.kind!==request.kind)return;
    let estimate,root,refs;
    const supporting=ids=>{refs=ids;};
    if(now.kind==='edit'){
      const visible=feedbackFor(key,'caption',state);
      if(visible.length!==1||visible[0].rejected)return;
      root=visible[0].id;
      const target=request.value?{...now,fontSize:request.value}:now;
      estimate=captionForecast(visible[0],key,target,attemptsFor(key,'caption',state),situations,supporting)
        ??{direction:'unsure',reason:'context'};
      if(refs)refs.push(root);
    }else estimate=forecastSetting(request,now,key,activeTrials(key,now.kind,state),situations,supporting);
    const answer=assessed(estimate,state,point,key,now,request.value);
    if(refs&&['likely','risk'].includes(answer?.direction)){
      const issue=()=>{
        const current=settings();
        if(current.revision!==state.revision||current.auto.revision!==revision||
          !observed({},key,current,point.observation).situation||!point.current())return;
        reviewForecasts.issue(key,now,request,root,answer,refs,reserve(1));
      };
      if(defer)defer(issue);
      else issue();
    }
    return answer;
  }
  function currentSituation(point,key,state){
    if(point?.current?.()&&state.active)return observed({},key,state,point.observation).situation;
  }
  function comparisonAt(point,key,state,now){
    if(!now)return;
    let outcomes,attempts,eligible;
    return row=>{
      const result=compareSituation(row,key,situations.get(row),now);
      if(!result||result.reason||row.topic!=='caption'||row.kind!=='remedy'&&!row.retryOf)return result;
      if(row.outcomePast)return;
      if(row.outcome)return {...result,state:sameTrial(situations.get(row),now)?row.outcome:'changed'};
      if(!outcomes){
        outcomes=new Map();
        attempts=attemptsFor(key,row.topic,state);
        eligible=feedbackFor(key,row.topic,state);
        for(const trial of attempts){
          if(trial.retryOf&&!outcomes.has(trial.retryOf)&&sameTrial(situations.get(trial),now))
            outcomes.set(trial.retryOf,trial.outcome);
        }
      }
      if(outcomes.has(row.id))return {...result,state:outcomes.get(row.id)};
      if(eligible.length===1&&eligible[0].id===row.id&&result.state==='review'){
        const estimate=captionForecast(row,key,now,attempts,situations);
        if(estimate)return {...result,forecast:assessed(estimate,state,point,key,now)};
      }
      return result;
    };
  }
  // Reuse the episode boundary that history displays. A later stop, a
  // withdrawn entry or a new plan must not lend this fix its completion.
  function outcomeWindow(pair,criteria,visible,now){
    const {prior,stop,key,record}=pair;
    const target=progressOf(stop.decision);
    if(target?.type!=='stopped')return;
    const window=episodeWindow(prior,target,r=>verifiedEpisodeRecord(r,visible,now),
      start=>following.iterate(key,start.at,start.seq),now);
    if(window.hidden||record.at>=window.end||
       criteria.completed&&(window.closed===undefined||window.cancelled)||
       criteria.cancelled!==undefined&&window.cancelled!==criteria.cancelled)return;
    return window;
  }
  async function adoptedMethods(candidates,state,signal){
    if(!selections||!allowsWorkSignal('image',state.omitted))return new Set();
    const links=new Map();
    // Read membership once for all matching works and check the active
    // gallery once for all linked versions, regardless of episode count.
    const reviews=await works.reviews(new Set(candidates.map(({pair})=>pair.key)));
    let until=0;
    for(const {pair,window} of candidates){
      signal.throwIfAborted();
      const {key,record}=pair;
      const assets=new Map();
      reviews.get(key).activity(state.omitted,{since:record.at,until:window.end,links:assets});
      const end=window.cancelled?window.end:window.until;
      for(const [id,link] of assets){
        if(!links.has(id))links.set(id,[]);
        links.get(id).push({at:link.at,until:end,solution:record.id});
        until=Math.max(until,end);
      }
    }
    return new Set(links.size?await selections({links,until,currentOnly:true},signal):[]);
  }
  // Explicit pointers narrow the search to one exact pair, even when a
  // different episode would qualify. Never pass an unrelated plan as context.
  async function requestedMethod(key,catalog,revision,before,channel,{pointed,criteria,topic,accepts},signal,point){
    const state=settings(),now=Date.now();
    if(!state.active||revision!==state.auto.revision||!catalog.has(key))return;
    const version=episodeVersion(state);
    const missing={prompt:'요청한 조건에 맞는 해결 방법을 특정할 수 없습니다. 다른 기록으로 대체하거나 추측하지 말고 어떤 방법인지 짧게 물어보세요.'};
    if(criteria?.invalid)return missing;
    const visible=row=>allowed(row,state);
    const verify=r=>verifiedRemedy(r,id=>one.get(id),visible,now,catalog);
    let specific;
    if(pointed){
      const position=positionFor(pages.get(before),key,channel,version);
      if(position&&!channel)pages.delete(before);
      const pair=position?.solutionId&&verify(one.get(position.solutionId));
      if(!pair||pair.key!==key||pair.prior.id!==position.stopId||!pointed(pair.remedy))return missing;
      topic=pair.remedy.topic;
      specific=pair;
    }else if(!topic){
      // A source alone cannot choose between unrelated problems.
      const topics=new Set();
      for(const record of localFixes.iterate(key)){
        const pair=verify(record);
        if(pair&&!omittedMethod(state.omitted,pair.remedy.topic))topics.add(pair.remedy.topic);
        if(topics.size>1)return missing;
      }
      [topic]=topics;
      if(topic&&differentSubject(topic,criteria.subject))return missing;
    }
    if(!topic||omittedMethod(state.omitted,topic))return missing;
    const blocked=new Set(feedbackFor(key,topic,state).map(row=>row.label));
    const selection=createRemedySelection({topic,key,now,visible,current:currentSituation(point,key,state),
      goalAt:(owner,at)=>goalAt.get(owner,at)});
    const consider=({remedy,key,prior,record})=>selection.consider(remedy.label,key,prior,record);
    const candidates=[];
    const records=specific?[specific.record]:fixesFor(topic,key,catalog,selection.complete,criteria.local);
    for(const record of records){
      const pair=specific??verify(record);
      if(!pair||pair.remedy.topic!==topic||blocked.has(pair.remedy.label)||accepts&&!accepts(pair.remedy.label))continue;
      const window=criteria&&outcomeWindow(pair,criteria,visible,now);
      if(criteria&&!window)continue;
      if(criteria?.adopted)candidates.push({pair,window});
      else consider(pair);
    }
    if(candidates.length){
      let chosen;
      try{chosen=await adoptedMethods(candidates,state,signal);}
      catch{signal.throwIfAborted();return missing;}
      const live=settings();
      if(closed||signal.aborted||!live.active||episodeVersion(live)!==version)return;
      for(const {pair} of candidates)if(chosen.has(pair.record.id))consider(pair);
    }
    const label=selection.choice();
    if(!label)return missing;
    const source=pointed?'방금 확인한 사건에서':'요청한 조건에 맞는 기록에서';
    return {topic,label,prompt:source+' 도움이 됐던 방법은 “'+label+'”입니다. 이 방법만 현재 요청 범위에서 참고하세요. 새 조건과 제약이 우선입니다. 이전 작업 상태를 이어받거나 실행 권한을 추측하지 마세요.'};
  }
  function experience(topic,key,catalog,revision,capture,point,{confirm,accepts}={}){
    const state=settings();
    if(!topic||!state.active||state.auto.revision!==revision)return;
    const now=Date.now();
    const feedback=feedbackFor(key,topic,state);
    const current=currentSituation(point,key,state);
    return experienceHint({topic,key,catalog,now,omitted:state.omitted,compare:comparisonAt(point,key,state,current),feedback,
      current,confirm,accepts,goalAt:(owner,at)=>goalAt.get(owner,at),
      offer:capture&&(offer=>{
        if(offer.comparison?.state==='review'&&feedback.length===1){
          const current=observed({},key,state,point.observation).situation;
          if(current)offer.check={id:feedback[0].id,revision:current.revision,result:current.result};
        }
        capture({...offer,revision,memory:state.revision});
      }),
      solutions:complete=>fixesFor(topic,key,catalog,complete),parent:id=>one.get(id),visible:row=>allowed(row,state)});
  }
  function rememberReaction(offer,message,key,catalog,revision,area,observation){
    if(!offer||offer.key!==key||offer.revision!==revision||offer.memory!==prefs.get().revision)return;
    const record=remedyReaction(offer,message);
    if(!record)return;
    // Feedback belongs to the delivered method. Recheck its live evidence
    // without ranking it again against a different (or missing) frame.
    if(!experience(offer.topic,key,catalog,revision,undefined,undefined,{confirm:offer.label}))return;
    const state=settings();
    if(!allowed(record,state))return;
    const trial=record.workKey===key&&!record.rejected;
    return save(trial?observed(record,key,state,observation):record,area,reserve(1));
  }
  function retireOutcome({replaced}){
    // Forgetting a correction cannot revive the older judgment. Keep
    // the original event available to the separate episode history.
    if(replaced)db.prepare("UPDATE companion_memories SET content=json_set(content,'$.outcomePast',1) WHERE id=?").run(replaced.id);
  }
  function rememberRetry(report,key,point,revision,area,at=reserve(1)){
    const state=settings(),receipt=report.receipt;
    if(!state.active||state.auto.revision!==revision||!point?.current?.())return;
    if(receipt&&(receipt.key!==key||receipt.memory!==state.revision||receipt.revision!==revision||receipt.until<=Date.now()))return;
    const now=observed({},key,state,point.observation).situation;
    const trial=retryRecord(report,attemptsFor(key,report.topic,state),key,now,situations);
    if(!trial||!allowed(trial.record,state))return;
    return transaction(()=>{
      retireOutcome(trial);
      if(save(trial.record,area,at,undefined,point)==='remedy')return 'outcome';
    });
  }
  function correctReport(key,text,state,now,before,channel){
    if(!key||!state.active||closed)return;
    const tail=before&&reportReference(text);
    let request;
    if(tail){
      const prior=positionFor(pages.get(before),key,channel,episodeVersion(state));
      const changes=groupAdjustment(tail);
      if(!prior?.reportDate||changes?.length!==1||!changes[0].restore)return;
      pages.delete(before);
      request={when:prior.reportDate,shown:prior.shown,change:changes[0]};
    }else request=reportCorrection(text);
    if(!request)return;
    return transaction(()=>{
      const saved=reviseReport(db,history,key,{...request,now},row=>allowed(row,state),changeMember);
      if(!saved)return;
      workWrites=undefined;
      bump.run();
      return saved;
    });
  }
  function workReport(workKey,text,state,focus,area){
    const rows=workDecisions(text);
    if(!focus||focus.workKey!==workKey||focus.revision!==state.revision)return {rows};
    if(focus.batch){
      const batch=batches.get(focus.batch);
      if(!batch||batch.area!==area||batch.revision!==state.revision||batch.autoRevision!==state.auto.revision||
          batch.workKey!==workKey||batch.until<=Date.now())return {rows};
      const adjustment=groupAdjustment(text);
      if(!adjustment)return {rows};
      const prior=batch.original.filter(row=>batch.selected.has(row.subject));
      const scope=reviseGroup(batch.original,prior,adjustment);
      if(!scope)return {rows};
      if(!batch.original.every(row=>allowed(row,state)))return {rows:[]};
      const current=new Map(items(decisions,workKey).map(r=>[r.id,r]));
      for(const [subject,member] of batch.members){
        const row=current.get(member.id);
        if(!row||isResting(row)||!allowed(row,state)||row.past&&batch.selected.has(subject))
          return {rows:[]};
      }
      const selected=new Set(scope.map(row=>row.subject));
      const changes=batch.original.filter(row=>selected.has(row.subject)!==batch.selected.has(row.subject));
      // Repeating a correction is a no-op, but still refers to this report.
      if(!changes.length)return {rows:batch.original,amend:batch,unchanged:true};
      return {rows:changes,amend:{...batch,selected}};
    }else if(!rows.length){
      const previous=items(decisions,workKey).find(r=>!r.past&&r.subject===focus.subject);
      if(previous&&!isResting(previous)&&allowed(previous,state)){
        const change=followUp(previous,text);
        if(change)rows.push(change);
      }
    }
    return {rows};
  }
  // A single decision can supply an omitted subject. A group always
  // requires explicit names, even in the immediately following turn.
  let lastOffer,lastReport,turn=0;
  // Only fixed creative labels can cross the provider boundary automatically.
  // Personal notes and plans are available for local recall, never included here.
  async function prepare({message,area,work,before,displayed,reused=[],started=false,previous},signal) {
    const last=lastOffer,completion=lastReport,sequence=++turn;
    lastOffer=lastReport=undefined;
    if (skip(message)) return;
    const initial=settings(),autoRevision=initial.auto.revision;
    if (!initial.active) return;
    const focus=work&&previous&&completion?.until>Date.now()&&completion.area===area&&
      completion.autoRevision===autoRevision&&completion.key===keyOf(work.kind,work.id)&&
      completion.digest===fingerprint(previous)?completion:undefined;
    const relative=before&&reportReference(message);
    const report=work&&!relative?workReport(focus?.workKey,message,initial,focus,area):{rows:[]};
    const {rows}=report;
    if(!rows.length&&(relative||historicalCorrection(message))){
      if(!work)return;
      const now=Date.now(),selected=await works.find(work);
      if(!selected||signal.aborted)return;
      return {finish(){
        const state=settings();
        if(signal.aborted||initial.revision!==state.revision||autoRevision!==state.auto.revision)return;
        return correctReport(selected.key,message,state,now,before);
      }};
    }
    if(rows.length&&!rows.every(row=>allowed(row,initial)))return;
    const single=rows.length?undefined:personalDecision(message);
    const local=single&&(!work||single.kind==='reason'||(canRecordWork(message)&&!/[.!。]\s*\S/.test(message)));
    const candidate=rows[0]??(local?single:undefined);
    const free=work&&!candidate&&!reused.length;
    const receipt=free&&last&&previous&&last.digest===fingerprint(previous)&&last.key===keyOf(work.kind,work.id)?last:undefined;
    const reaction=remedyReaction(receipt,message);
    const retry=work&&!reaction&&!reused.length&&(free||(rows.length===1&&rows[0].kind==='solution'))&&retryReport(message,receipt);
    const request=free&&!reaction&&!retry&&outcomeRequest(message);
    const method=free&&!reaction&&!retry&&!request&&experienceRequest(message);
    const {topic,accepts,pointed,criteria}=method||{};
    // Reserve the order before asynchronous work lookup and provider replies.
    const at=rows.length?reserve(rows.length):candidate?.kind==='reason'||retry||request?.outcome?reserve(1):undefined;
    const point=work&&await capture(keyOf(work.kind,work.id),rows,reaction,reaction?undefined:work,displayed,request||(!rows.length&&retry?.topic),at);
    const feedbackCatalog=reaction?(point?.catalog??await works.catalog()):undefined;
    let offer,comparisonPoint,referenced;
    // Exact repetitions count. Inside a longer message, require both the
    // user's explicit insertion and a complete, unchanged line.
    const inserted=new Set(reused),lines=new Set(message.split(/\r?\n/));
    const reusedHere=row=>row.recall&&row.area===area&&(
      (row.kind==='note'&&!candidate&&row.text===message)||
      (inserted.has(row.id)&&lines.has(row.text)));
    const matches=!candidate&&safeLine(message)?items(byNote,area,message).filter(reusedHere):[];
    for(const id of inserted){
      if(matches.some(row=>row.id===id))continue;
      const row=related(id).find(item=>item.id===id);
      if(row&&reusedHere(row))matches.push(row);
    }
    let workKey;
    if (work && (matches.length || (candidate && candidate.kind!=='reason'))) {
      const selected=point?point.catalog.get(keyOf(work.kind,work.id)):await works.find(work);
      if(!selected||focus&&selected.key!==focus.workKey)return;
      workKey=selected.key;
      if(candidate&&!rows.length)candidate.workKey=workKey;
    }
    const talks=await conversations();
    signal.throwIfAborted();
    const journal=talks.reasons.read();
    const included=![...mentionedTopics(message)].some(topic=>initial.omitted.has(topic));
    const persona=included && personality.prepare(journal,message);
    let finished=false;
    const current=()=>{
      const state=settings(),reasons=talks.reasons.read([],false);
      if (!state.active || initial.revision!==state.revision || autoRevision!==state.auto.revision) return;
      return {state,reasons};
    };
    return {
      voice:persona?.voice,
      verdict:request?.outcome||retry?()=>reviewForecasts.feedback(settings(),keyOf(work.kind,work.id),at):undefined,
      forecast:request&&!request.outcome?()=>current()&&forecast(request,keyOf(work.kind,work.id),point,autoRevision):undefined,
      readExperience:(topic||reaction||pointed||criteria)?async(revision,bound)=>{
        if(revision!==autoRevision||!current())return;
        if(reaction)return reactionHint;
        const key=keyOf(work.kind,work.id);
        if(!pointed&&topic)comparisonPoint=await capture(key,[],null,undefined,displayed,topic);
        const catalog=comparisonPoint?.catalog??await works.catalog();
        if(bound.aborted||!current())return;
        if(pointed||criteria){
          referenced=await requestedMethod(key,catalog,revision,before,undefined,method,bound,comparisonPoint);
          if(!bound.aborted&&current())return referenced?.prompt;
          return;
        }
        return experience(topic,key,catalog,revision,next=>{offer=next;},comparisonPoint,{accepts});
      }:undefined,
      comparison(){
        if(!offer?.comparison||!comparisonPoint?.current())return;
        const live=current();
        if(live&&permitsSituation(work.kind,live.state.omitted))return offer.comparison;
      },
      withheld:candidate&&isObjection(candidate)?{topic:candidate.topic,value:candidate.value}:undefined,
      preferences(topics,briefItems=[]) {
        const live=current();
        if (!live || !live.reasons.enabled || candidate) return '';
        const values=[];
        for (const row of items(reasonsOnly)) {
          if (row.kind!=='reason' || !topics.has(row.topic) || !allowed(row,live.state,live.reasons)) continue;
          // The shared brief already filters only the rejected value. Do
          // not remove the entire topic (or a later clarification) here.
          if(isObjection(row))continue;
          // A merged declaration already includes the companion. An older
          // local explanation must not filter it or undo a newer restriction.
          if (briefItems.some(item=>item.stated&&item.topic===row.topic) ||
              live.reasons.items.some(other=>other.topic===row.topic&&Date.parse(other.at)>=row.at&&
                (other.cause==='personal'||other.value===row.value))) continue;
          const label=labels[row.topic]?.[row.value];
          if (!label) continue;
          topics.delete(row.topic);
          if (row.topic==='direction') topics.delete('pickedVideo');
          if (row.topic==='imageShape') topics.delete('pickedImage');
          if (row.cause==='personal') values.push(label);
        }
        return values.length?'The user has explicitly preferred '+values.join(', ')+'. Use quietly for unspecified choices only. Follow the current request first.':'';
      },
      review(reply,language){
        if(referenced&&current())return reviewSuggestion(reply,language,referenced,undefined,
          text=>referenced.label&&refersTo(referenced,text));
        return (reaction||offer)&&current()?reviewSuggestion(reply,language,offer,reaction,accepts):reply;
      },
      finish(reply) {
        if(finished)return;
        finished=true;
        const live=current();
        if(live&&persona)persona.finish(reply,talks.reasons.read());
        if(started&&included&&live?.reasons.enabled&&journal.enabled&&journal.relationship?.enabled&&
           live.reasons.revision===journal.revision)
          talks.reasons.recordStar?.('started',journal.relationship.revision);
        if(offer&&live){
          const sent=reviewReceipt(offer,reply)??delivered(offer,reply);
          if(sent)lastOffer={...sent,digest:fingerprint({message,reply})};
        }
        if(request?.outcome&&live)return recordTrial(request,keyOf(work.kind,work.id),point,autoRevision,area,at);
        if(reaction&&live)return rememberReaction(last,message,last.key,feedbackCatalog,autoRevision,area,point?.observation);
        if(matches.length&&live){
          const eligible=matches.filter(row=>row.workKey===workKey&&allowed(row,live.state,live.reasons));
          for(const row of eligible)reuse(row,Date.now());
          if(eligible.some(row=>row.text===message))return;
        }
        if(retry&&live){
          // A paired solution already has an episode of its own.
          if(rows.length){
            const saved=saveWork(report,workKey,area,at,live.state,point?.observation);
            if(saved)return saved;
          }
          return rememberRetry(retry,keyOf(work.kind,work.id),point,autoRevision,area,at);
        }
        if (!candidate) return;
        if(rows.length){
          if(live){
            const saved=saveWork(report,workKey,area,at,live.state,point?.observation);
            if(saved&&sequence===turn&&reply?.trim()&&
               (report.group||!report.amend&&rows.length===1&&completionSubject(rows[0].subject))){
              lastReport={workKey,subject:rows[0].subject,batch:report.group?.batch,area,key:keyOf(work.kind,work.id),autoRevision,
                revision:prefs.get().revision,digest:fingerprint({message,reply}),until:Date.now()+300000};
            }
            return saved;
          }
          const now=settings();
          if(now.active&&workWrites?.key===workKey&&initial.revision>=workWrites.from&&now.revision===workWrites.to&&
              autoRevision===now.auto.revision&&rows.every(row=>!row.edit&&
                (row.subject==='next'||progressOf(row)?.key)))
            return saveWork(report,workKey,area,at,now,point?.observation);
          return;
        }
        if (live && allowed(candidate,live.state,live.reasons)) {
          const {clarified,...record}=candidate;
          const result=save(record,area,at);
          if(result==='reason'&&clarified&&!live.state.omitted.has(clarified.topic)){
            memoryHistory.clarifyCompanion?.(clarified,at);
            talks.reasons.clarify(clarified,new Date(at).toISOString());
          }
          return result;
        }
      },
    };
  }
  function paceInfo(state,{relationship,questions}) {
    const {checkIns}=relationship;
    return {...readPace(),autoRevision:state.auto.revision,relationshipRevision:relationship.revision,
      quietUntil:relationship.quietUntil,nextAt:Math.max(questions.nextAt,checkIns?.until||0),
      pattern:checkIns?.pattern||'usual',adaptive:relationship.enabled};
  }
  // Pages and follow-ups share one bounded store of positions, never raw
  // sentences, answers or asset IDs. Binding includes the work and link.
  const pages=new Map();
  const episodeVersion=state=>JSON.stringify([state.revision,state.auto.revision,memoryHistory.workVersion?.(),[...state.omitted].sort()]);
  function cursor(key,channel,version,position,paged=false){
    const now=Date.now(),token=randomUUID(),until=now+300000;
    for(const [id,page] of pages)if(page.until<=now||pages.size>=64)pages.delete(id);
    pages.set(token,{...position,key,channel,version,until});
    return paged?{next:token,until}:{anchor:token,until};
  }
  function positionFor(prior,key,channel,version){
    if(prior&&prior.key===key&&prior.channel===channel&&prior.version===version&&prior.until>Date.now())return prior;
  }
  function decisionCursor(key,channel,subject,rows){
    const state=settings();
    if(!state.active||!key||!subject)return;
    const current=rows.filter(r=>r.workKey===key&&r.subject===subject&&!r.past&&!r.paused&&
      (r.kind==='plan'||r.kind==='pending')&&!isResting(r)&&!progressOf(r));
    if(current.length===1)return cursor(key,channel,episodeVersion(state),{decisionId:current[0].id});
  }
  async function readEpisode(key,query,review,before,channel,signal,live){
    if(query.mode!=='meaning'){
      const {selection,...page}=episode(key,query,review,before,channel);
      if(!selection||!selections)return page;
      const version=episodeVersion(settings());
      let chosen;
      try{chosen=await selections(selection,signal);}
      catch{signal?.throwIfAborted();} // An unavailable gallery cannot establish an adoption.
      const state=settings();
      if(closed||signal?.aborted||live&&!live()||!state.active||episodeVersion(state)!==version)return {rows:[]};
      if(chosen?.length)appendSelections(page.rows,chosen);
      return page;
    }
    const empty={rows:[]},state=settings();
    if(!key||!state.active||!choiceSource||signal?.aborted||
       query.key&&state.omitted.has('sound')&&soundWork(query.phrase)||
       [...mentionedTopics(query.phrase)].some(topic=>state.omitted.has(topic)))return empty;
    const version=episodeVersion(state);
    const timeout=AbortSignal.timeout(7500);
    const bound=signal?AbortSignal.any([signal,timeout]):timeout;
    let source,resolved;
    try{
      source=choiceSource();
      resolved=await interpretEpisode(query,source,bound);
    }catch{
      signal?.throwIfAborted();
      return empty;
    }
    if(!resolved||closed||bound.aborted||live&&!live())return empty;
    // A cold model can take seconds. Revalidate the actual saved work
    // and its settings after the wait, before touching the journal.
    const latest=works.review?await works.review(key):review;
    if(closed||bound.aborted||!source.current()||live&&!live()||
       works.review&&latest?.work?.key!==key||episodeVersion(settings())!==version)return empty;
    return episode(key,resolved,latest,before,channel);
  }
  function episode(key,query,review,before,channel){
    const state=settings(),empty={rows:[]},now=Date.now();
    if(!key||!query||query.mode==='unclear'||query.mode==='meaning'||!state.active)return empty;
    const version=episodeVersion(state);
    const older=query.mode==='older';
    const position=pages.get(before);
    const repeat=query.repeatTask&&position?.task===query.key&&position.key===key&&position.channel===channel;
    let prior;
    if(older||query.relative||repeat){
      prior=positionFor(position,key,channel,version);
      if(!prior||older!==!!prior.query)return empty;
      // The star consumes a cursor once. Synavique can retry a provider
      // within the same accepted turn and binds the cursor to that turn.
      if(!older&&!channel)pages.delete(before);
      if(older)query=prior.query;
    }
    const {rows,next,anchor,selection}=episodeFacts(query,{
      prior,now,
      records:({since,until},kinds,cursor)=>history.iterate(key,since,cursor?.at??until,cursor?.seq??0,JSON.stringify(kinds)),
      visible:row=>row.workKey===key&&allowed(row,state),
      activity:range=>review?.activity(state.omitted,range),
      parents:ids=>evidence.all(JSON.stringify(ids)),
      following:stop=>following.iterate(key,stop.at,stop.seq),
      solutionsFor:id=>remedies.iterate(key,id)
    });
    if(!next&&!anchor)return {rows};
    const images=selection&&allowsWorkSignal('image',state.omitted)?{selection}:{};
    return {rows,...images,...cursor(key,channel,version,next?{...next,query}:anchor,!!next)};
  }
  async function handle({method,body,signal}) {
    if (!isWorkspaceRequest()) throw fail(403,'Open Reminique in the app.');
    if (method!=='POST') throw fail(405,'Unsupported method.');
    const action=body?.action;
    const scoped=Object.hasOwn(body||{},'work');
    const paged=Object.hasOwn(body||{},'journal');
    const comparing=Object.hasOwn(body||{},'compare');
    if(comparing){
      const target=body.compare;
      if(!paged||action!=='read'||!validWork(target?.work)||
         Object.keys(target).length!==1+Number(Object.hasOwn(target,'displayed'))||
         (Object.hasOwn(target,'displayed')&&(target.work.kind!=='edit'||!editResultId(target.displayed))))throw invalid();
    }
    if(paged){
      const page=body.journal;
      if(scoped||!['read','toggle','style','pace','pause','clear','forget'].includes(action)||
        !page||Object.keys(page).length!==3||!Number.isSafeInteger(page.index)||page.index<0||
        typeof page.focus!=='string'||page.focus.length>64||typeof page.query!=='string'||page.query.length>180)throw invalid();
    }
    if (scoped && (!['read','recent','keep','invite','forecast','forecastResult','reuseReason'].includes(action) || !validWork(body.work,body.area))) throw invalid();
    const exact=(...keys)=>body && Object.keys(body).length===keys.length+1+Number(scoped)+Number(paged)+Number(comparing) && keys.every(k=>Object.hasOwn(body,k));
    if(action==='reuseReason'){
      if(!scoped||!exact('message')||!reuseReason(body.message))throw invalid();
      return {data:{recorded:await explainReuse(keyOf(body.work.kind,body.work.id),body.message,signal)}};
    }
    if(action==='forecastReview'){
      if(scoped||!exact())throw invalid();
      return {data:await forecastReview(signal)};
    }
    if(action==='forecast'||action==='forecastResult'){
      const reporting=action==='forecastResult';
      const shown=Object.hasOwn(body,'displayed');
      if(!scoped||!exact('message',...(shown?['displayed']:[]))||typeof body.message!=='string'||
         (shown&&(body.work.kind!=='edit'||!editResultId(body.displayed))))throw invalid();
      const request=outcomeRequest(body.message);
      const retry=reporting&&body.work.kind==='edit'&&retryReport(body.message);
      if(reporting?(!retry&&(!request?.outcome||request.kind!==body.work.kind)):(!request||request.outcome))throw invalid();
      lastOffer=undefined;
      const initial=settings();
      if(!initial.active)throw stale();
      const key=keyOf(body.work.kind,body.work.id);
      const at=reporting?reserve(1):undefined;
      const point=await capture(key,[],null,body.work,body.displayed,retry?.topic||request,at);
      signal?.throwIfAborted();
      if(!point?.current?.()||prefs.get().revision!==initial.revision)throw stale();
      if(reporting){
        const recorded=retry?rememberRetry(retry,key,point,initial.auto.revision,'edit',at):
          recordTrial(request,key,point,initial.auto.revision,'composer',at);
        const verdict=recorded&&reviewForecasts.feedback(settings(),key,at);
        return {data:{recorded:!!recorded,...(verdict?{verdict}:{})}};
      }
      return {data:{forecast:forecast(request,key,point,initial.auto.revision)??{direction:'unsure',reason:'sparse'}}};
    }
    if (action==='invite') {
      if (!exact('kind') || typeof body.kind!=='string') throw invalid();
      const ready=early=>memoryHistory.signals?.ready(body.kind,settings().omitted,body.work,early);
      if (!ready(true)) return {data:{invite:false}};
      const turn=await dreamTurn();
      signal?.throwIfAborted();
      const hair=body.kind==='character'&&memoryHistory.signals.repeatedHair?.();
      const invitation=turn?.(true,ready);
      if(!invitation)return {data:{invite:false}};
      return {data:{invite:true,...invitation,...(hair?{hair:true}:{})}};
    }
    if (action==='react') {
      if(!exact('checkIn','reaction')||typeof body.checkIn!=='string'||!['opened','later'].includes(body.reaction))throw invalid();
      const {reasons}=await conversations();
      signal?.throwIfAborted();
      const pending=pendingReaction;
      if(!pending||pending.id!==body.checkIn)throw stale();
      pendingReaction=null;
      const state=settings(),journal=reasons.read();
      if(pending.expires<Date.now()||!state.active||!journal.enabled||!journal.questions.enabled||
        pending.paceRevision!==readPace().paceRevision||pending.autoRevision!==state.auto.revision||
        pending.memory!==state.revision||pending.reasons!==journal.revision||
        pending.question!==journal.questions.revision||!reasons.recordStar(body.reaction,pending.relationshipRevision))throw stale();
      return {data:{saved:true}};
    }
    if (!['read','recent','toggle','forget','clear','keep','style','pace','pause','priority'].includes(action)) throw invalid();
    const namedRead=scoped&&!paged&&action==='read'&&exact('subject')&&typeof body.subject==='string'&&body.subject.length<=80;
    const question=scoped&&action==='read'&&(exact('episode')||exact('episode','before'))&&episodeQuestion(body.episode);
    if(question&&Object.hasOwn(body,'before')&&(!question.relative&&!question.repeatTask&&question.mode!=='older'||typeof body.before!=='string'||body.before.length!==36))throw invalid();
    const review=scoped&&action==='read'&&(body.quick===true||question)?await works.review?.(null,body.work):null;
    const target=comparing?body.compare.work:scoped&&action==='read'&&!body.quick&&!question?body.work:null;
    const key=target&&keyOf(target.kind,target.id);
    const point=target&&await capture(key,[],null,target,body.compare?.displayed,true);
    const selected=review?review.work:scoped?(point?point.catalog.get(key):await works.find(body.work)):null;
    if (scoped && !selected && action==='keep') throw stale();
    const {reasons}=await conversations();
    signal?.throwIfAborted();
    const state=settings();
    const {revision,auto}=state;
    if (action==='recent') {
      if (!exact('area') || !areas.has(body.area)) throw invalid();
      const last=state.active && (!scoped||selected) && items(byWork,selected?.key??null).filter(row=>!journalOnly(row)&&!row.past && row.text && !isResting(row) &&
        row.area===body.area && row.workKey===selected?.key && allowed(row,state)).sort(firstRecalled)[0];
      return {data:{id:last?.id??null}};
    } else if (action==='read') {
      if(question){
        const {rows,next,anchor}=await readEpisode(selected?.key,question,review,body.before,undefined,signal);
        signal?.throwIfAborted();
        return {data:{enabled:state.enabled,automatic:state.auto.enabled,recording:state.recording,
          episode:rows,...(next?{next}:{}),...(anchor?{anchor}:{})}};
      }
      if (!namedRead && !exact() && !(exact('quick') && body.quick===true && !paged)) throw invalid();
    } else if (action==='pace') {
      if(!paged&&exact())return {data:paceInfo(state,reasons.read())};
      if(!exact('revision','mode','relationshipRevision')||!['active','manual'].includes(body.mode))throw invalid();
      if(readPace().paceRevision!==body.revision||reasons.read().relationship.revision!==body.relationshipRevision)throw stale();
      if(!reference.setPace(body.mode,body.revision))throw stale();
      // Asked to speak again, it does not go on resting for the day.
      if(body.mode==='active'&&reasons.read().relationship.quietUntil)reasons.updateRelationship({revision:body.relationshipRevision,quietToday:false});
      memoryHistory.signals?.reset();
      if(!paged)return {data:paceInfo(settings(),reasons.read())};
    } else if (action==='pause') {
      if (!exact('revision','quietToday') || typeof body.quietToday!=='boolean') throw invalid();
      reasons.updateRelationship({revision:body.revision,quietToday:body.quietToday});
      memoryHistory.signals?.reset();
    } else if (action==='style') {
      if (!exact('revision','style') || !['quiet','suggest'].includes(body.style)) throw invalid();
      if (auto.revision!==body.revision) throw stale();
      // Older clients exposed a single switch for both settings.
      db.exec('BEGIN IMMEDIATE');
      try{
        reference.save({...auto,style:body.style});
        reference.setPace(body.style==='quiet'?'manual':'active',readPace().paceRevision);
        db.exec('COMMIT');
      }catch(error){db.exec('ROLLBACK');throw error;}
      memoryHistory.signals?.reset();
    } else {
      if (body.revision!==revision) throw stale();
      if (action==='toggle' && exact('revision','enabled') && typeof body.enabled==='boolean') {
        db.prepare('UPDATE companion_control SET enabled=?,revision=revision+1 WHERE id=1').run(+body.enabled);
      } else if(action==='priority' && exact('revision','id','mode') && typeof body.id==='string' &&
        ['auto','hold','rest'].includes(body.mode)){
        const row=related(body.id).find(r=>r.id===body.id);
        if(!row?.recall||!allowed(row,state,reasons.read([],false)))throw stale();
        updateRecall(row,data=>{
          if(body.mode==='auto')delete data.priority;
          else data.priority=body.mode;
          return true;
        });
      } else if (action==='forget' && exact('revision','id') && typeof body.id==='string') {
        forget(body.id);
      } else if (action==='clear' && exact('revision')) {
        transaction(()=>{reviewForecasts.clear();db.exec('DELETE FROM companion_memories');bump.run();});personality.clearChat();
      } else if (action==='keep' && (exact('revision','text','area') || (body.quick===true&&exact('revision','text','area','quick'))) &&
        safeLine(body.text) && areas.has(body.area)) {
        const row={kind:'note',text:body.text,...(selected?{workKey:selected.key}:{})};
        if (!allowed(row,state,reasons.read([],false))) throw fail(409,'Memory unavailable.');
        save(row,body.area);
        if(body.quick)return {data:{saved:true}};
      } else throw invalid();
    }
    const latest=settings(),journal=reasons.read();
    const {questions}=journal;
    const quick=action==='read'&&body.quick;
    let memories=scoped?(selected?items(byWork,selected.key):[]):quick?activeItems():items();
    const visible=row=>allowed(row,latest,journal);
    if(quick)memories=memories.filter(row=>!journalOnly(row)&&!row.past&&!isResting(row)&&visible(row)).sort(firstRecalled).slice(0,5);
    const page=paged?journalPage(memories,body.journal):null;
    if(page){
      page.info.recall=memories.some(row=>row.recall&&visible(row));
      page.info.resting=memories.some(row=>isResting(row)&&visible(row));
    }
    const resting=quick&&!scoped&&latest.active&&!memories.length&&items().some(row=>isResting(row)&&visible(row));
    const compare=comparisonAt(point,key,latest,currentSituation(point,key,latest));
    const vetoes=new Map();
    function canCompare(row){
      if(!compare||row.workKey!==key||isResting(row)||row.past)return false;
      if(row.kind!=='remedy'&&!row.retryOf)return true;
      if(!vetoes.has(row.topic))vetoes.set(row.topic,
        new Set(feedbackFor(key,row.topic,latest).filter(x=>x.rejected).map(x=>x.label)));
      return !vetoes.get(row.topic).has(row.label);
    }
    memories=(page?.rows??memories).map(row=>{
      const paused=!visible(row);
      const situation=!paused&&!quick&&situationSummary(situations.get(row),latest.omitted);
      const comparison=situation&&canCompare(row)&&compare(row);
      return {...row,paused,...(situation?{situation}:{}),...(comparison?{comparison}:{})};
    });
    const anchor=namedRead&&decisionCursor(selected?.key,undefined,body.subject,memories)?.anchor;
    const activity=review&&latest.active&&review.activity(latest.omitted);
    return {data:{revision:latest.revision,enabled:latest.enabled,recording:latest.recording,automatic:latest.auto.enabled,
      style:latest.auto.style,questions:journal.enabled && questions.enabled,...paceInfo(latest,journal),memories,
      ...(anchor?{anchor}:{}),...(page?{journal:page.info}:{}),...(resting?{resting:true}:{}),
      ...(activity?.length?{activity}:{}),
      ...(scoped && latest.active?{work:selected||null}:{})}};
  }
  async function snapshot(includePast=false,checkHint=false,workKey) {
    const {reasons}=await conversations();
    const state=settings(),journal=reasons.read([],checkHint&&state.active&&state.auto.style==='suggest');
    return {active:state.active,omitted:state.omitted,revision:[state.revision,journal.revision,state.auto.revision].join('/'),
      mayHint:!!journal.relationship&&!journal.relationship.quietUntil&&readPace().pace!=='manual',
      rows:state.active?(workKey?items(byWork,workKey):includePast?items():activeItems()).filter(row=>!journalOnly(row)&&(includePast||(!row.past&&!isResting(row)))&&allowed(row,state,journal)):[]};
  }
  // The dream and edit greetings compete for the same quiet interval as Synavique.
  async function dreamTurn(writing=false) {
    const allowed=state=>state.active && (!writing||state.auto.style==='suggest') && readPace().pace!=='manual';
    if(!allowed(settings()))return;
    const {reasons}=await conversations();
    // Writing an idea can take time. Check eligibility first, and consume
    // the shared quiet interval only when a valid idea is ready to show.
    return (claim=true,ready)=>{
      const state=settings(),journal=reasons.read(),info=paceInfo(state,journal);
      const {enabled,questions,relationship}=journal;
      if(!allowed(state) || !enabled || !questions.enabled || info.nextAt>Date.now() ||
          ['skipped','told'].includes(relationship.mode))return false;
      const warm=relationship.mode==='answered'||info.pattern==='opened';
      if(ready&&!ready(true))return false;
      if(!claim)return true;
      if(!reasons.claim(questions.revision,day/2))return false;
      memoryHistory.signals?.reset();
      // Only the current invitation can be answered, once. No text, work
      // identifier or unanswered invitation is saved in the reaction log.
      pendingReaction=info.adaptive&&{...info,id:randomUUID(),expires:Date.now()+300000,
        question:questions.revision+1,memory:state.revision,reasons:journal.revision};
      return pendingReaction?{warm,checkIn:pendingReaction.id}:{warm};
    };
  }
  // Use the same journal, revocation rules and subject order as the companion.
  // Only accepted user messages can reach this internal, room-bound writer.
  function rememberDecision(workKey,text,revision){
    return rememberTurn(workKey,text,revision)?.kind;
  }
  function rememberTurn(workKey,text,revision,focus,observation,reportedAt,origin){
    const state=settings();
    if(!state.active||state.auto.revision!==revision)return;
    const report=workReport(workKey,text,state,focus,'synavique');
    const {rows}=report;
    if(!rows.length){
      const kind=correctReport(workKey,text,state,reportedAt??Date.now(),origin?.before,origin?.channel);
      if(kind)return {kind};
      return;
    }
    const kind=saveWork(report,workKey,'synavique',reportedAt??reserve(rows.length),state,observation);
    if(!kind)return;
    if(report.group)return {kind,group:report.group};
    if(report.amend)return {kind};
    return {kind,focus:rows.length===1&&rows[0].subject?{workKey,revision:prefs.get().revision,subject:rows[0].subject}:undefined};
  }
  function preferenceSignals(){
    const state=settings();
    if(!state.active)return [];
    return db.prepare("SELECT at,content FROM companion_memories WHERE kind='reason' AND at>? ORDER BY at DESC,rowid DESC")
      .all(Date.now()-30*day).flatMap(({at,content})=>{
        const {topic,value,cause}=JSON.parse(content);
        return topic&&!state.omitted.has(topic)&&cause!=='corrected'?[{topic,value,cause,at}]:[];
      });
  }
  return {prepare,handle,close,explainReuse,snapshot,episode,readEpisode,decisionCursor,experience,requestedMethod,capture,forecast,reportTime:()=>reserve(1),recordTrial,rememberReaction,rememberRetry,dreamTurn,rememberDecision,rememberTurn,preferenceSignals,enabled:()=>settings().active,
    character:(request,experiences)=>personality.handle(request,journal,experiences),
    localVoice:async events=>personality.local(await journal(),events)};
}
