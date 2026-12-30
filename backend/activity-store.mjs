import { ACTIVITY_SCOPES } from './activity-scopes.mjs';
export { ACTIVITY_SCOPES } from './activity-scopes.mjs';
import { DatabaseSync } from 'node:sqlite';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { redactSensitiveText } from './sensitive-text.mjs';
import { scanStatusSummary } from './activity-scan-summary.mjs';
import { sanitizeMcpActor } from '../mcp/actor.mjs';
import { activityPresentation, ACTIVITY_RESULT_SQL } from './activity-presentation.mjs';
import { taskAttentionPolicy, taskLifecycleFollowupSql, TASK_ATTENTION_DAYS, TASK_ATTENTION_REASON_SQL } from './activity-task-policy.mjs';
import { createCatalogReadWorker } from './catalog-read-worker.mjs';
import { fail } from './app-error.mjs';

const ACTIVE = ['queued', 'running', 'paused'];
const ATTENTION = ['failed', 'partial', 'interrupted'];
const TERMINAL = ['complete', 'canceled', ...ATTENTION];
const WARNING_SQL = "status IN ('failed','partial','interrupted')";
const CANONICAL_SQL = "json_type(summary,'$.canonicalActivityId') IS NULL";
const SCAN_WARNING_SQL = `domain='assets' AND action='scan' AND ${WARNING_SQL} AND dismissed_at IS NULL AND json_type(detail,'$.sourceId')='text' AND length(json_extract(detail,'$.sourceId'))>0 AND json_extract(detail,'$.sourceKind') IN ('gallery','models')`;
// This is a Tasks projection, not a resolution of the retained warning. A
// later successful scan does not erase an earlier, unverified failure.
const LATEST_SCAN_WARNING_SQL = `NOT (${SCAN_WARNING_SQL} AND EXISTS (SELECT 1 FROM activity AS newer WHERE newer.domain='assets' AND newer.action='scan' AND newer.status IN ('failed','partial','interrupted') AND newer.dismissed_at IS NULL AND json_extract(newer.detail,'$.sourceId')=json_extract(activity.detail,'$.sourceId') AND json_extract(newer.detail,'$.sourceKind')=json_extract(activity.detail,'$.sourceKind') AND (newer.created_at>activity.created_at OR (newer.created_at=activity.created_at AND newer.rowid>activity.rowid))))`;
export const activityId = value => createHash('sha256').update(String(value)).digest('hex').slice(0, 32);
export function activityText(value, limit = 1000) {
  return redactSensitiveText(value).slice(0, limit);
}
const iso = (value, fallback) => Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : fallback;
const scrub=value=>typeof value==='string'?activityText(value,60000):Array.isArray(value)?value.map(scrub):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).map(([k,v])=>[k,/token|password|authorization|api.?key|secret/i.test(k)?'[redacted]':scrub(v)])):value;

export async function createActivityStore({ dataDir, clock = () => Date.now(), readOnly=false, ownerStartedAt:initialStartedAt } ) {
  const ownerStartedAt=initialStartedAt||new Date(clock()).toISOString(),lifecycleFollowup=taskLifecycleFollowupSql(ownerStartedAt);
  if(!readOnly)await mkdir(dataDir, { recursive: true });
  const filename=join(dataDir, 'activity.sqlite3'),db = new DatabaseSync(filename,{readOnly});
  if(!readOnly)try{db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS activity(id TEXT PRIMARY KEY, domain TEXT NOT NULL, action TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, finished_at TEXT, dismissed_at TEXT, search TEXT NOT NULL, summary TEXT NOT NULL, detail TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS activity_timeline ON activity(created_at DESC,id DESC);
    CREATE INDEX IF NOT EXISTS activity_domain_status ON activity(domain,status,created_at DESC);
    CREATE INDEX IF NOT EXISTS activity_domain_action ON activity(domain,action,created_at DESC,id DESC);
    CREATE INDEX IF NOT EXISTS activity_working ON activity(status) WHERE status IN ('queued','running');
    CREATE INDEX IF NOT EXISTS activity_canonical_timeline ON activity(created_at DESC,id DESC) WHERE json_type(summary,'$.canonicalActivityId') IS NULL;
    CREATE INDEX IF NOT EXISTS activity_canonical_domain ON activity(domain,status,created_at DESC,id DESC) WHERE json_type(summary,'$.canonicalActivityId') IS NULL;
    -- Owner observations also read running/restart scans and dismissed history;
    -- the narrower warning index cannot serve those exact-source lookups.
    CREATE INDEX IF NOT EXISTS activity_source_owner ON activity(json_extract(detail,'$.sourceId'),json_extract(detail,'$.sourceKind'),created_at DESC,id);
    CREATE INDEX IF NOT EXISTS activity_scan_attention ON activity(json_extract(detail,'$.sourceKind'),json_extract(detail,'$.sourceId'),created_at DESC) WHERE domain='assets' AND action='scan' AND status IN ('failed','partial','interrupted') AND dismissed_at IS NULL;
    CREATE TABLE IF NOT EXISTS activity_state(key TEXT PRIMARY KEY,value TEXT NOT NULL);`);}catch(error){db.close();throw error;}
  let closed = false, transactionDepth = 0; const fingerprints=new Map();
  const reader=readOnly?null:createCatalogReadWorker({kind:'activity',filename,ownerStartedAt});
  const listAsync=(query={},options={})=>reader?reader.read({query:query instanceof URLSearchParams?Object.fromEntries(query):query,now:clock()},options):Promise.resolve(list(query));
  const aggregateCache=new Map();
  function aggregate(key,compute){
    const revision=db.prepare('SELECT total_changes() AS n').get().n+':'+db.prepare('PRAGMA data_version').get().data_version;
    const cached=aggregateCache.get(key);
    if(cached&&cached.revision===revision&&cached.at===clock())return cached.value;
    const value=compute();if(aggregateCache.size>=16)aggregateCache.delete(aggregateCache.keys().next().value);
    aggregateCache.set(key,{revision,at:clock(),value});return value;
  }
  const stamp = () => new Date(clock()).toISOString();
  function transaction(run) {
    if (closed) throw fail(503,'Activity storage is closed.');
    if (transactionDepth) return run();
    const previousFingerprints = new Map(fingerprints);
    db.exec('BEGIN IMMEDIATE');transactionDepth++;
    try {
      const result = run();
      if (result && typeof result.then === 'function') throw fail(500,'Activity storage transactions must be synchronous.');
      db.exec('COMMIT');return result;
    } catch (error) {
      try { db.exec('ROLLBACK'); } catch {}
      fingerprints.clear();for(const [id,fingerprint]of previousFingerprints)fingerprints.set(id,fingerprint);
      throw error;
    } finally { transactionDepth--; }
  }
  function remember(id, fingerprint) {
    fingerprints.set(id,fingerprint);if(fingerprints.size>1024)fingerprints.delete(fingerprints.keys().next().value);
  }
  function record(input) {
    if (closed || !input?.id) return;
    if (!['assets','comfy','civitai','prompts','mcp'].includes(input.domain) || ![...ACTIVE,...TERMINAL].includes(input.status)) throw fail(400,'Invalid activity record.');
    const fingerprint=activityId(JSON.stringify(input));if(fingerprints.get(input.id)===fingerprint)return;
    const previous = db.prepare('SELECT summary,detail,dismissed_at FROM activity WHERE id=?').get(input.id);
    const old = previous ? JSON.parse(previous.summary) : null;
    if(old?.canonicalActivityId&&!input.canonicalActivityId)return read(old.canonicalActivityId);
    const createdAt = old?.createdAt || iso(input.createdAt, stamp());
    const finishedAt = TERMINAL.includes(input.status) ? iso(input.finishedAt, old?.status===input.status?old.finishedAt||iso(input.updatedAt,createdAt):iso(input.updatedAt,createdAt)) : null;
    const summary = { id: input.id, domain: input.domain, action: activityText(input.action,100), titleEn: activityText(input.titleEn,200), titleKo: activityText(input.titleKo,200), target: activityText(input.target,1000), status: input.status, createdAt, startedAt: iso(input.startedAt,createdAt), updatedAt: iso(input.updatedAt,finishedAt||createdAt), finishedAt, progress: scrub(input.progress || null), route: /^#[a-z][a-z0-9/?=&_.%-]*$/i.test(input.route||'') ? input.route : '', controls: scrub((input.controls || []).filter(c=>c.method==='POST'&&/^\/api\/[a-zA-Z0-9_/?=&.%-]+$/.test(c.url||''))), dismissedAt: previous?.dismissed_at || null };
    if (typeof input.phase === 'string' && input.phase) summary.phase = activityText(input.phase,100);
    if (input.observationStatus === 'disconnected') summary.observationStatus = 'disconnected';
    if (/^[a-f0-9]{32}$/.test(input.canonicalActivityId||'') && input.canonicalActivityId!==input.id) summary.canonicalActivityId=input.canonicalActivityId;
    if(input.domain==='assets'&&input.action==='scan')Object.assign(summary,scanStatusSummary({progress:input.progress,facts:input.detail?.facts}));
    if(['builtin','aria2'].includes(input.transfer?.engine)){summary.transfer={engine:input.transfer.engine,resumed:input.transfer.resumed===true};summary.resumeAvailable=input.resumeAvailable===true;}
    // Preserve an explicit dismissal only while the same operation stays terminal.
    if (ACTIVE.includes(summary.status) || old && old.status !== summary.status) summary.dismissedAt = null;
    const detail = scrub(input.detail || { facts: [], errors: [] });
    if(typeof input.detail?.log==='string'&&activityText(input.detail.log,Infinity).length>60000)detail.logTruncated=true;
    const details = JSON.stringify(detail);
    if(old && details!==previous.detail && summary.updatedAt<=old.updatedAt)summary.updatedAt=stamp();
    const serialized = JSON.stringify(summary);
    if (previous?.summary === serialized && previous?.detail === details) { remember(input.id,fingerprint);return summary; }
    const search = [summary.titleEn,summary.titleKo,summary.target,summary.action,detail.message,...(detail.errors||[]).map(e=>e.message)].filter(Boolean).join(' ').toLocaleLowerCase();
    db.prepare(`INSERT INTO activity VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET domain=excluded.domain,action=excluded.action,status=excluded.status,updated_at=excluded.updated_at,finished_at=excluded.finished_at,dismissed_at=excluded.dismissed_at,search=excluded.search,summary=excluded.summary,detail=excluded.detail`).run(summary.id,summary.domain,summary.action,summary.status,createdAt,summary.updatedAt,finishedAt,summary.dismissedAt,search,serialized,details);
    // Cache only committed SQL writes. A failed INSERT must remain retryable.
    remember(input.id,fingerprint);
    return summary;
  }
  const getState = (key, fallback = null) => { const row = db.prepare('SELECT value FROM activity_state WHERE key=?').get(key); return row ? JSON.parse(row.value) : fallback; };
  const setState = (key,value) => db.prepare('INSERT INTO activity_state VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE activity_state.value<>excluded.value').run(key,JSON.stringify(value));
  function decorate(row,{includeScanHistory=true}={}) {
    const item={...JSON.parse(row.summary),dismissedAt:row.dismissed_at};
    if(row.task_attention_reason)item.taskAttentionReason=row.task_attention_reason;
    if(row.lifecycle_followup){item.taskFollowUp='later-start-observed';item.taskFollowUpAt=ownerStartedAt;}
    const actor=sanitizeMcpActor(JSON.parse(row.record_actor||'null'));
    if(actor)item.actor=actor;
    if(item.domain==='mcp'){
      const facts=JSON.parse(row.scan_facts||'[]'),code=Number(Array.isArray(facts)?facts.find(fact=>fact?.labelEn==='Response code')?.value:undefined);
      if(Number.isInteger(code)&&code>=100&&code<=599)item.responseStatusCode=code;
      const confirmation=Array.isArray(facts)?facts.find(fact=>fact?.labelEn==='Execution confirmation')?.value:undefined;
      if(['none','required'].includes(confirmation))item.executionConfirmation=confirmation;
      const tool=Array.isArray(facts)?facts.find(fact=>['Function','Tool'].includes(fact?.labelEn))?.value:undefined;
      if(typeof tool==='string'&&/^awiw_[a-z0-9_]{1,120}$/.test(tool))item.toolName=tool;
    }
    if(item.domain==='assets'&&item.action==='scan'){
      Object.assign(item,scanStatusSummary({progress:item.progress,facts:JSON.parse(row.scan_facts||'[]')}));
      const sourceId=row.scan_source_id,sourceKind=row.scan_source_kind;
      if(TERMINAL.includes(item.status)&&typeof sourceId==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(sourceId)&&['gallery','models'].includes(sourceKind)&&getState('source:'+sourceKind+':'+sourceId)?.removed!==true){
        // Derive this display affordance from the retained exact source. The
        // strict task dispatcher rechecks the live owner before any new scan.
        item.controls=[...(item.controls||[]).filter(control=>control.action!=='retry'),{action:'retry',labelEn:'Rescan folder',labelKo:'이 폴더 다시 스캔',method:'POST',url:(sourceKind==='models'?'/api/model-sources/':'/api/gallery/sources/')+encodeURIComponent(sourceId)+'/scan',body:{}}];
      }
      if(includeScanHistory&&typeof row.scan_source_id==='string'&&row.scan_source_id&&['gallery','models'].includes(row.scan_source_kind)&&ATTENTION.includes(item.status)&&!row.dismissed_at){
        const earlierWarningCount=db.prepare(`SELECT COUNT(*) AS n FROM activity WHERE ${SCAN_WARNING_SQL} AND json_extract(detail,'$.sourceId')=? AND json_extract(detail,'$.sourceKind')=? AND (created_at<? OR (created_at=? AND rowid<?))`).get(row.scan_source_id,row.scan_source_kind,item.createdAt,item.createdAt,row.rowid).n;
        item.scanHistory={sourceId:row.scan_source_id,sourceKind:row.scan_source_kind,earlierWarningCount};
      }
    }
    return scrub(item);
  }
  const projectedColumns="rowid,summary,dismissed_at,json_extract(detail,'$.facts') AS scan_facts,json_extract(detail,'$.sourceId') AS scan_source_id,json_extract(detail,'$.sourceKind') AS scan_source_kind,CASE WHEN json_type(detail,'$.actor')='object' THEN json_extract(detail,'$.actor') END AS record_actor,"+"CASE WHEN NOT COALESCE(("+lifecycleFollowup+"),0) THEN "+TASK_ATTENTION_REASON_SQL+" END AS task_attention_reason,("+lifecycleFollowup+") AS lifecycle_followup";
  function resolveId(id) {
    const seen=new Set();let current=id;
    while(!seen.has(current)){
      seen.add(current);
      const row=db.prepare('SELECT summary FROM activity WHERE id=?').get(current);
      if(!row)throw fail(404,'Activity not found.');
      const canonical=JSON.parse(row.summary).canonicalActivityId;
      if(!canonical)return current;
      current=canonical;
    }
    throw fail(409,'Activity identity could not be resolved.');
  }
  function read(id,options) { const row=db.prepare(`SELECT ${projectedColumns},detail FROM activity WHERE id=?`).get(resolveId(id));if(!row)throw fail(404,'Activity not found.');return {...decorate(row,options),detail:scrub(JSON.parse(row.detail))}; }
  function linkIdentity(aliasId,canonicalId) {
    if(aliasId===canonicalId)return;
    const row=db.prepare(`SELECT ${projectedColumns},detail FROM activity WHERE id=?`).get(aliasId);
    if(!row||JSON.parse(row.summary).canonicalActivityId===canonicalId)return;
    const canonical=read(canonicalId),alias={...decorate(row),detail:scrub(JSON.parse(row.detail))};
    if(canonical.domain!=='comfy'||alias.domain!=='comfy')throw fail(409,'Only a confirmed Comfy admission can change execution identity.');
    if(alias.detail.environmentId!==canonical.detail.environmentId)return;
    // Retain the provisional receipt with its original observed state. It is
    // the same admitted operation, not completed or dismissed work. Lists use
    // the canonical receipt and old links still resolve to that same task.
    record({...alias,canonicalActivityId:canonical.id,controls:[]});
  }
  function linkComfyReservation(canonicalId,job) {
    // The execution owner must have confirmed native admission. These fields
    // come from its persisted request, not from a name-only UI search.
    if(job?.kind!=='execution'||typeof job.requestId!=='string'||!job.requestId||
      !/^[a-f0-9]{64}$/.test(job.requestFingerprint||'')||!job.promptId||job.id!==job.promptId||
      canonicalId!==activityId('comfy-job:'+job.promptId)||typeof job.environmentId!=='string'||
      typeof job.name!=='string'||!job.name||!Number.isFinite(Date.parse(job.submittedAt)))return;
    const canonical=read(canonicalId),createdAt=new Date(job.submittedAt).toISOString();
    if(canonical.domain!=='comfy'||canonical.action!=='execution'||canonical.detail.environmentId!==job.environmentId||
      canonical.createdAt!==createdAt||canonical.titleEn!==activityText(job.name,200))return;
    const admission=canonical.detail.executionAdmission;
    if(admission?.requestId!==job.requestId||admission?.requestFingerprint!==job.requestFingerprint||admission?.promptId!==job.promptId)return;
    if(typeof job.activityReservationId==='string'&&job.activityReservationId){
      linkIdentity(activityId('comfy-job:'+job.activityReservationId),canonicalId);
      return;
    }
    // Older generic jobs did not retain their random reservation ID. Recover
    // only a unique retained pre-admission receipt with the same environment,
    // exact millisecond submission time and full owner name. Ambiguous or
    // unconfirmed observations stay untouched; no task is declared complete.
    const sameOwner="domain='comfy' AND action='execution' AND created_at=? AND json_extract(detail,'$.environmentId')=? AND json_extract(summary,'$.titleEn')=? AND "+CANONICAL_SQL;
    const owners=db.prepare('SELECT id FROM activity WHERE '+sameOwner+" AND COALESCE(json_extract(summary,'$.phase'),'')<>'submitting'").all(createdAt,job.environmentId,canonical.titleEn);
    if(owners.length!==1||owners[0].id!==canonicalId)return;
    const reservations=db.prepare('SELECT id,detail FROM activity WHERE '+sameOwner+" AND status IN ('queued','running','interrupted') AND json_extract(summary,'$.phase')='submitting'").all(createdAt,job.environmentId,canonical.titleEn);
    if(reservations.length!==1)return;
    const previous=JSON.parse(reservations[0].detail).executionAdmission;
    if(previous&&(previous.requestId!==job.requestId||previous.requestFingerprint!==job.requestFingerprint||previous.promptId))return;
    linkIdentity(reservations[0].id,canonicalId);
  }
  function list(query = {}) {
    if(readOnly&&!db.isTransaction){
      db.exec('BEGIN');
      try{const value=list(query);db.exec('COMMIT');return value;}
      catch(cause){db.exec('ROLLBACK');throw cause;}
    }
    const q=query instanceof URLSearchParams?Object.fromEntries(query):query;
    if(q.presentation!==undefined&&!['full','none'].includes(q.presentation))throw fail(400,'Choose full or no Activity presentation.');
    const view=q.view||'tasks';if(!['tasks','history'].includes(view))throw fail(400,'Choose Tasks or Activity.');
    const taskPeriod=q.taskPeriod||'current';
    if(!['current','recent','earlier','all'].includes(taskPeriod)||q.taskPeriod!==undefined&&view!=='tasks')throw fail(400,'Choose a Tasks section: current, recent, earlier or all.');
    const limit=Number(q.limit||50);if(!Number.isInteger(limit)||limit<1||limit>500)throw fail(400,'Choose a page size between 1 and 500.');
    const recent=new Date(clock()-10*60*1000).toISOString();
    const policy=taskAttentionPolicy(clock,{startedAt:ownerStartedAt});
    const selectedPeriod=q.id?'all':taskPeriod;
    const warningPeriod=q.id?'1':selectedPeriod==='earlier'?policy.archived:selectedPeriod==='recent'?policy.recent:selectedPeriod==='all'?policy.unresolved:policy.current;
    const failuresOnly=['recent','earlier'].includes(selectedPeriod);
    const taskSql=`dismissed_at IS NULL AND (${failuresOnly?'':"status IN ('queued','running','paused') OR "}(${WARNING_SQL} AND (${warningPeriod}))${failuresOnly?'':" OR (status IN ('complete','canceled') AND finished_at>=?)"}) AND ${q.id?'1':LATEST_SCAN_WARNING_SQL}`;
    const where=[],params=[],scopeWhere=[CANONICAL_SQL],scopeParams=[];
    const presentationGroups={canonical:[{sql:CANONICAL_SQL,params:[]}],scope:[],actor:[],source:[],id:[],tasks:[],status:[],search:[],date:[]};
    const scopePart=(group,sql,values=[])=>{scopeWhere.push(sql);scopeParams.push(...values);presentationGroups[group].push({sql,params:values});};
    const listPart=(group,sql,values=[])=>{where.push(sql);params.push(...values);presentationGroups[group].push({sql,params:values});};
    const scope=q.scope?Object.hasOwn(ACTIVITY_SCOPES,q.scope)?ACTIVITY_SCOPES[q.scope]:null:null;
    if(q.scope&&!scope)throw fail(400,'Unknown activity scope.');
    if(scope&&q.domain&&q.domain!=='all'&&q.domain!==scope.domain)throw fail(400,'The activity category does not match this scope.');
    const selectedDomain=scope?.domain||q.domain;
    if(selectedDomain&&selectedDomain!=='all'){if(!['assets','comfy','civitai','prompts','mcp'].includes(selectedDomain))throw fail(400,'Unknown activity category.');scopePart('scope','domain=?',[selectedDomain]);}
    if(scope)scopePart('scope','action IN ('+scope.actions.map(()=>'?').join(',')+')',scope.actions);
    if(scope?.statuses)scopePart('scope','status IN ('+scope.statuses.map(()=>'?').join(',')+')',scope.statuses);
    if(q.clientId){
      if(typeof q.clientId!=='string'||!/^[A-Za-z0-9._~-]{1,512}$/.test(q.clientId))throw fail(400,'Use an exact connected client ID.');
      scopePart('actor',"json_extract(detail,'$.actor.clientId')=?",[q.clientId]);
    }
    if(q.actorKind){
      if(!['oauth','managed-tunnel','native-subscription','unrecorded'].includes(q.actorKind))throw fail(400,'Choose a recorded execution origin.');
      if(q.actorKind==='unrecorded')scopePart('actor',"json_type(detail,'$.actor.kind') IS NULL");
      else scopePart('actor',"json_extract(detail,'$.actor.kind')=?",[q.actorKind]);
    }
    if(q.sourceId!==undefined||q.sourceKind!==undefined){
      if(typeof q.sourceId!=='string'||!q.sourceId.length||q.sourceId.length>200||/[\u0000-\u001f\u007f]/.test(q.sourceId)||!['gallery','models'].includes(q.sourceKind))throw fail(400,'Choose a Gallery or model folder for its activity history.');
      scopePart('source',"json_extract(detail,'$.sourceId')=? AND json_extract(detail,'$.sourceKind')=?",[q.sourceId,q.sourceKind]);
    }
    where.push(...scopeWhere);params.push(...scopeParams);
    let resolvedActivityId;
    if(q.id){if(!/^[a-f0-9]{32}$/.test(q.id))throw fail(400,'Invalid activity record ID.');const resolved=db.prepare('SELECT id FROM activity WHERE id=?').get(q.id)?resolveId(q.id):q.id;if(resolved!==q.id)resolvedActivityId=resolved;listPart('id','id=?',[resolved]);}
    if(view==='tasks')listPart('tasks','('+taskSql+')',failuresOnly?[]:[recent]);
    if(q.status&&q.status!=='all'){
      const groups={active:ACTIVE,attention:ATTENTION,recent:['complete','canceled']};
      const statuses=groups[q.status]||([...ACTIVE,...TERMINAL].includes(q.status)?[q.status]:null);
      if(['unconfirmed','denied'].includes(q.status)||q.scope==='mcp-calls'&&[...ACTIVE,...TERMINAL].includes(q.status))listPart('status','('+ACTIVITY_RESULT_SQL+')=?',[q.status]);
      else{if(!statuses)throw fail(400,'Unknown activity status.');listPart('status','status IN ('+statuses.map(()=>'?').join(',')+')',statuses);}
      if(q.status==='recent')listPart('status','finished_at>=?',[recent]);
    }
    if(q.q){const search=String(q.q).slice(0,500).toLocaleLowerCase().replace(/[\\%_]/g,'\\$&');listPart('search',"search LIKE ? ESCAPE '\\'",['%'+search+'%']);}
    for(const [keys,op,end]of [[['from','since'],'>=',false],[['to','until'],'<=',true]]){const raw=keys.map(k=>q[k]).find(Boolean);if(raw){const val=/^\d{4}-\d{2}-\d{2}$/.test(raw)?raw+(end?'T23:59:59.999':'T00:00:00.000'):raw;if(!Number.isFinite(Date.parse(val)))throw fail(400,'Enter a valid activity date.');listPart('date','created_at'+op+'?',[new Date(val).toISOString()]);}}
    const base=where.length?' WHERE '+where.join(' AND '):'';
    const total=db.prepare('SELECT COUNT(*) AS n FROM activity'+base).get(...params).n;
    if(q.before){let cursor;try{cursor=JSON.parse(Buffer.from(q.before,'base64url').toString());}catch{}if(!Array.isArray(cursor)||cursor.length!==2||!Number.isFinite(Date.parse(cursor[0]))||typeof cursor[1]!=='string')throw fail(400,'Invalid activity cursor.');where.push('(created_at<? OR (created_at=? AND id<?))');params.push(cursor[0],cursor[0],cursor[1]);}
    const rows=db.prepare(`SELECT ${projectedColumns} FROM activity`+(where.length?' WHERE '+where.join(' AND '):'')+' ORDER BY created_at DESC,id DESC LIMIT ?').all(...params,limit+1);
    const items=rows.slice(0,limit).map(row=>decorate(row,{includeScanHistory:view==='tasks'}));
    const last=items.at(-1),nextCursor=rows.length>limit?Buffer.from(JSON.stringify([last.createdAt,last.id])).toString('base64url'):null;
    // Evaluate warning policies once for each warning, rather than scanning the
    // entire retained catalog separately for every badge. History stays intact.
    const counts=aggregate('counts:'+JSON.stringify([scopeWhere,scopeParams]),()=>{
      const bucket=`CASE WHEN dismissed_at IS NULL AND ${WARNING_SQL} AND ${LATEST_SCAN_WARNING_SQL} THEN CASE WHEN NOT (${policy.unresolved}) THEN 'resolved' WHEN ${policy.current} THEN 'current' WHEN ${policy.recent} THEN 'recent' ELSE 'earlier' END END`;
      const sum=sql=>`COALESCE(SUM(${sql}),0)`;
      const row=db.prepare(`WITH counted AS MATERIALIZED(SELECT status,dismissed_at,finished_at,${bucket} AS warning_bucket FROM activity WHERE ${scopeWhere.join(' AND ')}) SELECT
        ${sum("dismissed_at IS NULL AND status IN ('queued','running','paused')")} AS active,
        ${sum("warning_bucket='current'")} AS actionRequired,${sum("warning_bucket='recent'")} AS recentFailures,
        ${sum("warning_bucket='earlier'")} AS earlier,${sum("warning_bucket='resolved'")} AS resolved,
        ${sum(`dismissed_at IS NULL AND ${WARNING_SQL}`)} AS attentionRaw,
        ${sum("dismissed_at IS NULL AND status IN ('complete','canceled') AND finished_at>=?")} AS recent,COUNT(*) AS history FROM counted`).get(...scopeParams,recent);
      return {...row,attention:row.actionRequired};
    });
    const presentation=q.presentation==='none'?undefined:aggregate('presentation:'+JSON.stringify(presentationGroups),()=>activityPresentation({db,groups:presentationGroups,clock,folderScope:q.scope==='folder-sync-failures',decorate,projectedColumns,scrub}));
    return {items,total,counts,nextCursor,...(presentation?{presentation}:{}),...(view==='tasks'?{taskPolicy:{period:selectedPeriod,days:TASK_ATTENTION_DAYS,attentionMeaning:'action-required',failureHistorySeparated:true,historyRetained:true}}:{}),...(resolvedActivityId?{resolvedActivityId}:{})};
  }
  function dismissSelected(ids){
    if(!Array.isArray(ids)||!ids.length||ids.length>100||ids.some(id=>typeof id!=='string'||!id.length)||new Set(ids).size!==ids.length)throw fail(400,'Choose one to one hundred distinct finished tasks.');
    return transaction(()=>{
      const selected=ids.map(id=>{const row=db.prepare('SELECT rowid,id,domain,action,status,created_at,updated_at,dismissed_at,detail FROM activity WHERE id=?').get(resolveId(id));if(!row)throw fail(404,'Activity not found.');if(!TERMINAL.includes(row.status))throw fail(409,'Only finished tasks can be dismissed.');return row;});
      const selectedIds=new Set(selected.map(row=>row.id)),targets=new Set(selectedIds);
      for(const row of selected){
        const detail=JSON.parse(row.detail);
        if(row.domain!=='assets'||row.action!=='scan'||!ATTENTION.includes(row.status)||typeof detail.sourceId!=='string'||!detail.sourceId||!['gallery','models'].includes(detail.sourceKind))continue;
        // Time and insertion cutoffs matter: a late-delivered old timestamp must not let a
        // newly inserted warning disappear after the user selected this card.
        const earlier=db.prepare(`SELECT id FROM activity WHERE ${SCAN_WARNING_SQL} AND json_extract(detail,'$.sourceId')=? AND json_extract(detail,'$.sourceKind')=? AND created_at<=? AND updated_at<=? AND rowid<=?`).all(detail.sourceId,detail.sourceKind,row.created_at,row.updated_at,row.rowid);
        for(const item of earlier)targets.add(item.id);
      }
      const dismissedIds=[],at=stamp(),update=db.prepare('UPDATE activity SET dismissed_at=? WHERE id=? AND dismissed_at IS NULL');
      for(const id of targets)if(update.run(at,id).changes)dismissedIds.push(id);
      return{dismissed:dismissedIds.length,selectedCount:ids.length,groupedCount:[...targets].filter(id=>!selectedIds.has(id)).length,dismissedIds,historyRetained:true};
    });
  }
  function dismiss(id){dismissSelected([id]);return read(id);}
  function dismissCompleted(){const result=db.prepare("UPDATE activity SET dismissed_at=? WHERE "+CANONICAL_SQL+" AND dismissed_at IS NULL AND status IN ('complete','canceled')").run(stamp());return {dismissed:Number(result.changes)};}
  function listActiveWork({limit=8}={}) {
    const size=Number(limit);
    if(!Number.isSafeInteger(size)||size<1||size>20)throw fail(400,'Choose an active work size between 1 and 20.');
    // A ready engine session is not an executing task. Paused tasks stay in
    // Tasks, but must not keep the global working indicator visible forever.
    const where=CANONICAL_SQL+" AND dismissed_at IS NULL AND status IN ('queued','running') AND NOT (domain='comfy' AND action='launch' AND COALESCE(json_extract(summary,'$.phase'),'running') NOT IN ('starting','starting-slow','stopping'))";
    const total=db.prepare('SELECT COUNT(*) AS n FROM activity WHERE '+where).get().n;
    const rows=db.prepare('SELECT summary FROM activity WHERE '+where+" ORDER BY CASE status WHEN 'running' THEN 0 ELSE 1 END,created_at DESC,id DESC LIMIT ?").all(size);
    const items=rows.map(row=>{
      const item=JSON.parse(row.summary);
      return scrub(Object.fromEntries(['id','domain','action','titleEn','titleKo','target','status','phase','observationStatus','startedAt','updatedAt','progress','route'].filter(key=>item[key]!==undefined).map(key=>[key,item[key]])));
    });
    return {items,total,remaining:Math.max(0,total-items.length)};
  }
  // Storage cleanup drops finished entries older than its keeping time; an entry still running stays whatever its age.
  const pruneBefore=iso=>{if(readOnly)throw new Error('The activity list is open read-only.');return Number(db.prepare('DELETE FROM activity WHERE created_at<? AND (finished_at IS NOT NULL OR json_type(summary,\'$.canonicalActivityId\') IS NOT NULL)').run(String(iso)).changes);};
  return {record,read,list,listAsync,pruneBefore,listActiveWork,linkIdentity,linkComfyReservation,getState,setState,dismiss,dismissSelected,dismissCompleted,transaction,has:id=>!!db.prepare('SELECT 1 FROM activity WHERE id=?').get(id),unsettledSourceScans:(id,kind)=>db.prepare("SELECT id FROM activity WHERE domain='assets' AND action='scan' AND (status IN ('queued','running','paused') OR (status='interrupted' AND json_extract(detail,'$.scanInterruption.reason')='app-restart')) AND json_extract(detail,'$.sourceId')=? AND json_extract(detail,'$.sourceKind')=? ORDER BY CASE status WHEN 'interrupted' THEN 1 ELSE 0 END,created_at DESC LIMIT 100").all(id,kind).map(r=>read(r.id,{includeScanHistory:false})),sourceRecords:(id,kind)=>db.prepare("SELECT id FROM activity WHERE json_extract(detail,'$.sourceId')=? AND json_extract(detail,'$.sourceKind')=?").all(id,kind).map(r=>read(r.id,{includeScanHistory:false})),interruptActive(){return transaction(()=>{for(const row of db.prepare("SELECT id FROM activity WHERE "+CANONICAL_SQL+" AND status IN ('queued','running')").all()){const item=read(row.id),recoverableScan=item.domain==='assets'&&item.action==='scan'&&['gallery','models'].includes(item.detail.sourceKind)&&!item.detail.errors?.length&&!(item.detail.facts||[]).some(f=>/\([1-9]\d* failed\)/.test(f.value));record({...item,status:'interrupted',controls:[],updatedAt:stamp(),detail:{...item.detail,...(recoverableScan?{scanInterruption:{reason:'app-restart',previousStatus:item.status,at:stamp()}}:{}),message:'AWIW restarted before this operation was confirmed complete.'}});}});},close(){if(!closed){closed=true;db.close();return reader?.close();}}};
}
