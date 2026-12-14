import { createHash, randomUUID } from 'node:crypto';
import { LOCAL_AI_CATALOG } from './local-ai-catalog.mjs';
import { BRAIN_ORDER } from './ai-brain.mjs';
import { FIRST_PICTURE_MODELS } from './first-picture.mjs';
import { isWorkspaceRequest } from './reminique-assist.mjs';
import { skipsMemory } from './reminique-intent.mjs';
import { referenceControls } from './reminique-context.mjs';
import { patternControls } from './reminique-patterns.mjs';

const grades = ['photoTemperature', 'photoContrast', 'photoSaturation'];
const names = { claude:'Claude', codex:'Codex', grok:'Grok', gemini:'Gemini' };
const writers = new Map([
  ...LOCAL_AI_CATALOG.models.map(({id,name}) => [id,name]),
  ...BRAIN_ORDER.map(id => [id,names[id]]),
]);
const painters = new Map(FIRST_PICTURE_MODELS.map(({id,name}) => [id,name]));
const fingerprint = ({prompt,shape}) => createHash('sha256').update(JSON.stringify([prompt.trim(),shape])).digest('hex');
const day = 86400000;
const optedOut = text => skipsMemory(text) || /\b(?:(?:do not|don't|never) (?:record|remember|log|track|save)|no (?:recording|tracking))\b/i.test(text);
const failure = statusCode => Object.assign(new Error('Invalid model history request.'),{statusCode});

export function setupModelExperience(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS memory_model_control(
      id INTEGER PRIMARY KEY CHECK(id=1), enabled INTEGER NOT NULL, epoch INTEGER NOT NULL, revision INTEGER NOT NULL);
    INSERT OR IGNORE INTO memory_model_control VALUES(1,1,0,0);
    CREATE TABLE IF NOT EXISTS memory_model_checks(
      asset TEXT NOT NULL, stage TEXT NOT NULL, actor TEXT NOT NULL, topic TEXT NOT NULL,
      outcome TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY(asset,stage,topic)) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS memory_model_age ON memory_model_checks(at);
    CREATE TRIGGER IF NOT EXISTS memory_model_pause AFTER UPDATE OF recording ON memory_control
      WHEN OLD.recording<>NEW.recording BEGIN
        UPDATE memory_model_control SET epoch=epoch+1;
      END;
    CREATE TRIGGER IF NOT EXISTS memory_model_exclude AFTER INSERT ON excluded BEGIN
      DELETE FROM memory_model_checks WHERE asset=NEW.asset;
    END;`);
}

// One busy afternoon must not establish a lasting pattern. Count all checks,
// but only compare like tasks over the last seven days with usable evidence.
function summarize(rows, blocked) {
  const groups = new Map();
  for (const {stage,actor,topic,outcome,at} of rows) {
    const name = (stage === 'draft' ? writers : painters).get(actor);
    if (!name || blocked.has(topic)) continue;
    const key = stage + '/' + actor + '/' + topic;
    if (!groups.has(key)) groups.set(key, {stage,actor,name,topic,match:0,different:0,missing:0,uncertain:0,days:new Map()});
    const row = groups.get(key);
    row[outcome]++;
    if (outcome === 'uncertain') continue;
    const date = new Date(at).toDateString();
    row.days.set(date, (row.days.get(date) || 0) + (outcome === 'match' ? 1 : -1));
  }
  return [...groups.values()].map(({days,...row}) => {
    const recent = [...days.values()].slice(0,7);
    const agrees = recent.filter(n => n > 0).length;
    const misses = recent.filter(n => n < 0).length;
    const trend = recent.length < 3 ? 'learning' : agrees >= recent.length * .75 ? 'consistent'
      : misses >= recent.length * .75 ? 'check' : 'mixed';
    return {...row,days:recent.length,trend};
  });
}

export function createModelExperience({open,status,now=Date.now}) {
  const pending = new Map();
  let reference, patterns;
  function settings() {
    const db = open();
    reference ??= referenceControls(db);
    patterns ??= patternControls(db);
    const prefs = reference.read();
    const {recording,incomplete} = status();
    const {enabled,epoch,revision} = db.prepare('SELECT * FROM memory_model_control').get();
    const blocked = new Set([...patterns.hidden(), ...prefs.excluded]);
    const active = !!enabled && recording && !incomplete && prefs.enabled;
    return {active,enabled:!!enabled,recording,revision,blocked,scope:active ? epoch + '/' + prefs.revision : null};
  }
  function prune(db) {
    db.prepare('DELETE FROM memory_model_checks WHERE at<=?').run(now()-90*day);
  }
  function report(body) {
    if (!isWorkspaceRequest()) throw failure(403);
    const db = open();
    if (body?.action !== 'read') {
      const clear = body?.action === 'clear';
      if ((!clear && !(body?.action === 'record' && typeof body.enabled === 'boolean')) ||
          !Number.isSafeInteger(body?.revision)) throw failure(400);
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = db.prepare('UPDATE memory_model_control SET enabled=coalesce(?,enabled),epoch=epoch+1,revision=revision+1 WHERE revision=?')
          .run(clear ? null : Number(body.enabled), body.revision);
        if (!result.changes) throw failure(409);
        if (clear) db.exec('DELETE FROM memory_model_checks');
        db.exec('COMMIT');
        pending.clear();
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    }
    prune(db);
    const {active,enabled,recording,revision,blocked} = settings();
    const rows = db.prepare('SELECT stage,actor,topic,outcome,at FROM memory_model_checks ORDER BY at DESC').all();
    return {active,enabled,recording,revision,hasRecords:!!rows.length,items:summarize(rows,blocked)};
  }

  // Only a server-issued, one-use receipt can join these two requests.
  // Nothing about an abandoned suggestion is persisted, even on shutdown.
  function begin(idea) {
    if (!isWorkspaceRequest() || optedOut(idea)) return;
    try {
      const {scope,blocked} = settings();
      if (!scope) return;
      return (proposal,brain,checks=[]) => {
        const writer = brain.kind === 'local' && !BRAIN_ORDER.includes(brain.modelId) ? brain.modelId :
          brain.kind === 'paid' && BRAIN_ORDER.includes(brain.provider) ? brain.provider : null;
        const pictureReceipt = randomUUID();
        for (const [key,item] of pending) if (item.until <= now()) pending.delete(key);
        if (pending.size >= 64) pending.delete(pending.keys().next().value);
        pending.set(pictureReceipt, {scope,blocked,writer,checks,hash:fingerprint(proposal),until:now()+30*60000});
        return {pictureReceipt};
      };
    } catch { return; }
  }

  function claim(receipt, final) {
    if (!isWorkspaceRequest()) return;
    const plan = pending.get(receipt);
    if (!plan) return;
    pending.delete(receipt);
    if (plan.until <= now() || optedOut(final.prompt) || !painters.has(final.model)) return;
    const unchanged = plan.hash === fingerprint(final);
    return (asset,review) => {
      try {
        const {scope,blocked} = settings();
        if (scope !== plan.scope || !asset) return;
        const records = [];
        function add(stage,actor,{topic,state}) {
          if (blocked.has(topic) || plan.blocked.has(topic)) return;
          records.push([asset,stage,actor,topic,state,now()]);
        }
        if (unchanged && writers.has(plan.writer)) {
          for (const check of plan.checks) add('draft',plan.writer,check);
        }
        // Canvas dimensions are set by AWIW. Only assess the original pixels,
        // never a corrected copy, a scene guess or a user's decision to delete.
        for (const check of review.checks) if (grades.includes(check.topic)) add('render',final.model,check);
        if (!records.length) return;
        const db = open();
        db.exec('BEGIN IMMEDIATE');
        try {
          prune(db);
          const insert = db.prepare(`INSERT OR IGNORE INTO memory_model_checks
            SELECT ?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM excluded WHERE asset=?)`);
          let added = 0;
          for (const values of records) added += insert.run(...values,asset).changes;
          if (added) db.exec('UPDATE memory_model_control SET revision=revision+1');
          db.exec('COMMIT');
        } catch (error) { db.exec('ROLLBACK'); throw error; }
      } catch { /* Experience is optional. Never invalidate the review or retry a render. */ }
    };
  }
  return {begin,claim,report};
}
