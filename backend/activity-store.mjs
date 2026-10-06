import { DatabaseSync } from 'node:sqlite';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { redactSensitiveText } from './sensitive-text.mjs';

const ACTIVE = ['queued', 'running', 'paused'];
const ATTENTION = ['failed', 'partial', 'interrupted'];
const TERMINAL = ['complete', 'canceled', ...ATTENTION];
export const ACTIVITY_SCOPES = {
  'model-files': { domain:'assets', actions:['rename','move','quarantine','restore','model-delete'] },
  'comfy-updates': { domain:'comfy', actions:['core-update','nodes-update','git-update'] },
  'comfy-nodes': { domain:'comfy', actions:['node-git-install','node-local-install','node-registry-install','node-dependencies','node-enable','node-disable','node-remove','node-restore'] },
  'comfy-runtime': { domain:'comfy', actions:['launch'] },
  'comfy-model-downloads': { domain:'comfy', actions:['model-download'] },
  'prompt-ai': { domain:'prompts', actions:['ai'] },
  'music-ai': { domain:'prompts', actions:['music-ai'] },
  'radio-ai': { domain:'prompts', actions:['radio-ai'] },
  'civitai-downloads': { domain:'civitai', actions:['download'] },
};
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
export const activityId = value => createHash('sha256').update(String(value)).digest('hex').slice(0, 32);
export function activityText(value, limit = 1000) {
  return redactSensitiveText(value).slice(0, limit);
}
const iso = (value, fallback) => Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : fallback;
const scrub=value=>typeof value==='string'?activityText(value,60000):Array.isArray(value)?value.map(scrub):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).map(([k,v])=>[k,/token|password|authorization|api.?key|secret/i.test(k)?'[redacted]':scrub(v)])):value;

export async function createActivityStore({ dataDir, clock = () => Date.now() }) {
  await mkdir(dataDir, { recursive: true });
  const db = new DatabaseSync(join(dataDir, 'activity.sqlite3'));
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS activity(id TEXT PRIMARY KEY, domain TEXT NOT NULL, action TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, finished_at TEXT, dismissed_at TEXT, search TEXT NOT NULL, summary TEXT NOT NULL, detail TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS activity_timeline ON activity(created_at DESC,id DESC);
    CREATE INDEX IF NOT EXISTS activity_domain_status ON activity(domain,status,created_at DESC);
    CREATE INDEX IF NOT EXISTS activity_domain_action ON activity(domain,action,created_at DESC,id DESC);
    CREATE TABLE IF NOT EXISTS activity_state(key TEXT PRIMARY KEY,value TEXT NOT NULL);`);
  let closed = false, transactionDepth = 0; const fingerprints=new Map();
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
    if (!['assets','comfy','civitai','prompts'].includes(input.domain) || ![...ACTIVE,...TERMINAL].includes(input.status)) throw fail(400,'Invalid activity record.');
    const fingerprint=activityId(JSON.stringify(input));if(fingerprints.get(input.id)===fingerprint)return;
    const previous = db.prepare('SELECT summary,detail,dismissed_at FROM activity WHERE id=?').get(input.id);
    const old = previous ? JSON.parse(previous.summary) : null;
    const createdAt = old?.createdAt || iso(input.createdAt, stamp());
    const finishedAt = TERMINAL.includes(input.status) ? iso(input.finishedAt, old?.status===input.status?old.finishedAt||iso(input.updatedAt,createdAt):iso(input.updatedAt,createdAt)) : null;
    const summary = { id: input.id, domain: input.domain, action: activityText(input.action,100), titleEn: activityText(input.titleEn,200), titleKo: activityText(input.titleKo,200), target: activityText(input.target,1000), status: input.status, createdAt, startedAt: iso(input.startedAt,createdAt), updatedAt: iso(input.updatedAt,finishedAt||createdAt), finishedAt, progress: scrub(input.progress || null), route: /^#[a-z][a-z0-9/?=&_.%-]*$/i.test(input.route||'') ? input.route : '', controls: scrub((input.controls || []).filter(c=>c.method==='POST'&&/^\/api\/[a-zA-Z0-9_/?=&.%-]+$/.test(c.url||''))), dismissedAt: previous?.dismissed_at || null };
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
  function read(id) { const row=db.prepare('SELECT summary,detail,dismissed_at FROM activity WHERE id=?').get(id);if(!row)throw fail(404,'Activity not found.');return scrub({...JSON.parse(row.summary),dismissedAt:row.dismissed_at,detail:JSON.parse(row.detail)}); }
  function list(query = {}) {
    const q=query instanceof URLSearchParams?Object.fromEntries(query):query;
    const view=q.view||'tasks';if(!['tasks','history'].includes(view))throw fail(400,'Choose Tasks or Activity.');
    const limit=Number(q.limit||50);if(!Number.isInteger(limit)||limit<1||limit>500)throw fail(400,'Choose a page size between 1 and 500.');
    const recent=new Date(clock()-10*60*1000).toISOString();
    const taskSql="dismissed_at IS NULL AND (status IN ('queued','running','paused','failed','partial','interrupted') OR (status IN ('complete','canceled') AND finished_at>=?))";
    const where=[],params=[],scopeWhere=[],scopeParams=[];
    const scope=q.scope?Object.hasOwn(ACTIVITY_SCOPES,q.scope)?ACTIVITY_SCOPES[q.scope]:null:null;
    if(q.scope&&!scope)throw fail(400,'Unknown activity scope.');
    if(scope&&q.domain&&q.domain!=='all'&&q.domain!==scope.domain)throw fail(400,'The activity category does not match this scope.');
    const selectedDomain=scope?.domain||q.domain;
    if(selectedDomain&&selectedDomain!=='all'){if(!['assets','comfy','civitai','prompts'].includes(selectedDomain))throw fail(400,'Unknown activity category.');scopeWhere.push('domain=?');scopeParams.push(selectedDomain);}
    if(scope){scopeWhere.push('action IN ('+scope.actions.map(()=>'?').join(',')+')');scopeParams.push(...scope.actions);}
    where.push(...scopeWhere);params.push(...scopeParams);
    if(q.id){if(!/^[a-f0-9]{32}$/.test(q.id))throw fail(400,'Invalid activity record ID.');where.push('id=?');params.push(q.id);}
    if(view==='tasks'){where.push('('+taskSql+')');params.push(recent);}
    if(q.status&&q.status!=='all'){
      const groups={active:ACTIVE,attention:ATTENTION,recent:['complete','canceled']};
      const statuses=groups[q.status]||([...ACTIVE,...TERMINAL].includes(q.status)?[q.status]:null);if(!statuses)throw fail(400,'Unknown activity status.');
      where.push('status IN ('+statuses.map(()=>'?').join(',')+')');params.push(...statuses);
      if(q.status==='recent'){where.push('finished_at>=?');params.push(recent);}
    }
    if(q.q){const search=String(q.q).slice(0,500).toLocaleLowerCase().replace(/[\\%_]/g,'\\$&');where.push("search LIKE ? ESCAPE '\\'");params.push('%'+search+'%');}
    for(const [keys,op,end]of [[['from','since'],'>=',false],[['to','until'],'<=',true]]){const raw=keys.map(k=>q[k]).find(Boolean);if(raw){const val=/^\d{4}-\d{2}-\d{2}$/.test(raw)?raw+(end?'T23:59:59.999Z':'T00:00:00.000Z'):raw;if(!Number.isFinite(Date.parse(val)))throw fail(400,'Enter a valid activity date.');where.push('created_at'+op+'?');params.push(new Date(val).toISOString());}}
    const base=where.length?' WHERE '+where.join(' AND '):'';
    const total=db.prepare('SELECT COUNT(*) AS n FROM activity'+base).get(...params).n;
    if(q.before){let cursor;try{cursor=JSON.parse(Buffer.from(q.before,'base64url').toString());}catch{}if(!Array.isArray(cursor)||cursor.length!==2||!Number.isFinite(Date.parse(cursor[0]))||typeof cursor[1]!=='string')throw fail(400,'Invalid activity cursor.');where.push('(created_at<? OR (created_at=? AND id<?))');params.push(cursor[0],cursor[0],cursor[1]);}
    const rows=db.prepare('SELECT summary,dismissed_at FROM activity'+(where.length?' WHERE '+where.join(' AND '):'')+' ORDER BY created_at DESC,id DESC LIMIT ?').all(...params,limit+1);
    const items=rows.slice(0,limit).map(r=>scrub({...JSON.parse(r.summary),dismissedAt:r.dismissed_at}));
    const last=items.at(-1),nextCursor=rows.length>limit?Buffer.from(JSON.stringify([last.createdAt,last.id])).toString('base64url'):null;
    const countRows=(extra='',values=[])=>db.prepare('SELECT COUNT(*) AS n FROM activity'+([...scopeWhere,...(extra?[extra]:[])].length?' WHERE '+[...scopeWhere,...(extra?[extra]:[])].join(' AND '):'')).get(...scopeParams,...values).n;
    const counts={active:countRows("dismissed_at IS NULL AND status IN ('queued','running','paused')"),attention:countRows("dismissed_at IS NULL AND status IN ('failed','partial','interrupted')"),recent:countRows("dismissed_at IS NULL AND status IN ('complete','canceled') AND finished_at>=?",[recent]),history:countRows()};
    return {items,total,counts,nextCursor};
  }
  function dismiss(id){const item=read(id);if(!TERMINAL.includes(item.status))throw fail(409,'Only finished tasks can be dismissed.');db.prepare('UPDATE activity SET dismissed_at=? WHERE id=?').run(stamp(),id);return read(id);}
  function dismissCompleted(){const result=db.prepare("UPDATE activity SET dismissed_at=? WHERE dismissed_at IS NULL AND status IN ('complete','canceled')").run(stamp());return {dismissed:Number(result.changes)};}
  return {record,read,list,getState,setState,dismiss,dismissCompleted,transaction,has:id=>!!db.prepare('SELECT 1 FROM activity WHERE id=?').get(id),sourceRecords:(id,kind)=>db.prepare("SELECT id FROM activity WHERE json_extract(detail,'$.sourceId')=? AND json_extract(detail,'$.sourceKind')=?").all(id,kind).map(r=>read(r.id)),interruptActive(){return transaction(()=>{for(const row of db.prepare("SELECT id FROM activity WHERE status IN ('queued','running')").all()){const item=read(row.id);record({...item,status:'interrupted',controls:[],updatedAt:stamp(),detail:{...item.detail,message:'AWIW restarted before this operation was confirmed complete.'}});}});},close(){if(!closed){closed=true;db.close();}}};
}
