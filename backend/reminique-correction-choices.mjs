import { isWorkspaceRequest } from './reminique-assist.mjs';

const day = 86400000;
const directions = {
  photoTemperature:['cooler','warmer'],
  photoContrast:['softerContrast','strongerContrast'],
  photoSaturation:['mutedColor','richerColor'],
};
const topics = Object.keys(directions);
const visible = (targets,blocked) => targets.every(target=>topics.some(topic=>
  !blocked.has(topic) && directions[topic].includes(target)));
const roles = {
  image:['original','reference'], motion:['input','reference'],
  character:['canonical','portrait','front','back','fullbody','fullbodyBack','bodyFront','bodyBack','reference'],
};

// One row per comparison, not per slider. A saved copy and an expressed
// preference are independent. Neither viewing a version nor leaving writes.
export function setupCorrectionChoices(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS memory_corrections(
      asset TEXT PRIMARY KEY, copy TEXT NOT NULL, actor TEXT NOT NULL, targets TEXT NOT NULL,
      matched INTEGER NOT NULL, pick TEXT NOT NULL CHECK(pick IN ('','original','adjusted')),
      pickedAt INTEGER NOT NULL, usedOriginal INTEGER NOT NULL DEFAULT 0, usedCopy INTEGER NOT NULL DEFAULT 0
    ) WITHOUT ROWID;
    CREATE UNIQUE INDEX IF NOT EXISTS memory_correction_copy ON memory_corrections(copy) WHERE copy<>'';
    CREATE TRIGGER IF NOT EXISTS forget_comparison AFTER DELETE ON memory_model_checks
      WHEN OLD.stage='render' BEGIN DELETE FROM memory_corrections WHERE asset=OLD.asset; END;
    CREATE TRIGGER IF NOT EXISTS forget_comparison_asset AFTER INSERT ON excluded BEGIN
      DELETE FROM memory_corrections WHERE asset=NEW.asset OR (copy<>'' AND copy=NEW.asset);
    END;`);
}

// Only direct choices affect the next comparison. Use the three latest
// distinct days of choices, never count a mixed day as a consensus.
function recent(rows,now) {
  const days = new Set();
  let pick = '';
  for (const row of rows) {
    if (!row.pick || row.pickedAt<=now-14*day) continue;
    const date = new Date(row.pickedAt).toDateString();
    if (!days.has(date) && days.size===3) break;
    if (pick && row.pick!==pick) return '';
    pick = row.pick;
    days.add(date);
  }
  return days.size===3 ? pick : '';
}

export function createCorrectionChoices({open,settings,now,painters,allowPictureSuggestion}) {
  function report(blocked) {
    const groups = new Map();
    for (const row of open().prepare('SELECT * FROM memory_corrections ORDER BY pickedAt DESC').iterate()) {
      const targets = row.targets.split(',');
      if (!painters.has(row.actor) || !visible(targets,blocked)) continue;
      const key = row.actor+'/'+row.targets;
      if (!groups.has(key)) groups.set(key,{
        name:painters.get(row.actor),targets,saved:0,original:0,adjusted:0,matchedOriginal:0,matchedAdjusted:0,
        usedOriginal:0,usedCopy:0,usedBoth:0,
      });
      const group = groups.get(key);
      if (row.copy) group.saved++;
      if (row.pick==='original') { group.original++; if (row.matched) group.matchedOriginal++; }
      if (row.pick==='adjusted') { group.adjusted++; if (row.matched) group.matchedAdjusted++; }
      if (row.usedOriginal && row.usedCopy) group.usedBoth++;
      else if (row.usedOriginal) group.usedOriginal++;
      else if (row.usedCopy) group.usedCopy++;
    }
    return [...groups.values()];
  }

  // Only called for newly committed, eligible project links. Never infer
  // intent from a download, a job output, a removal or a file being indexed.
  function reuse(kind,action,asset,was,added) {
    if (!isWorkspaceRequest() || !Object.hasOwn(roles,kind) || !['added','role'].includes(action)) return;
    const input = text=>text.split(',').some(role=>roles[kind].includes(role));
    if (!asset || input(was) || !input(added)) return;
    const db = open();
    const pair = db.prepare(`SELECT * FROM memory_corrections WHERE copy<>''
      AND (asset=? OR copy=?)`).get(asset,asset);
    if (!pair) return;
    const key = pair.asset===asset ? 'usedOriginal' : 'usedCopy';
    if (pair[key]) return;
    const {active,blocked} = settings();
    if (!active || !visible(pair.targets.split(','),blocked)) return;
    if (!db.prepare("SELECT 1 FROM memory_model_checks WHERE asset=? AND stage='render' AND at>?")
      .get(pair.asset,now()-90*day)) return;
    db.prepare('UPDATE memory_corrections SET '+key+'=1 WHERE asset=?').run(pair.asset);
    db.exec('UPDATE memory_model_control SET revision=revision+1');
  }

  // This capability lives only on the current, measured job. Never accept
  // actor, topics, measurements or a copy ID from a choice request.
  function bind(asset,actor,review,scope,measured) {
    const changed = topics.filter(topic=>review.checks.some(c=>c.topic===topic && c.state==='different'));
    if (!changed.length || changed.some(topic=>!measured.has(topic))) return;
    const targets = changed.map(topic=>review.checks.find(c=>c.topic===topic).target);
    if (!targets.every((target,i)=>directions[changed[i]].includes(target))) return;
    const key = targets.join(',');
    let revision = 0;
    function allowed(saving=false) {
      if (!isWorkspaceRequest()) return false;
      const current = settings();
      if (current.scope!==scope || !visible(targets,current.blocked)) return false;
      const db = open();
      if (review.copyId) {
        if (db.prepare('SELECT 1 FROM excluded WHERE asset=?').get(review.copyId)) return false;
        // A paused save or an excluded pair must not reappear on a later pick.
        if (!saving && read()?.copy!==review.copyId) return false;
      }
      const check = db.prepare(`SELECT 1 FROM memory_model_checks WHERE asset=? AND stage='render'
        AND actor=? AND topic=? AND outcome='different' AND at>?`);
      return changed.every(topic=>check.get(asset,actor,topic,now()-90*day));
    }
    function read() {
      return open().prepare('SELECT * FROM memory_corrections WHERE asset=?').get(asset);
    }
    function update(adjusted,pick,version) {
      const db = open();
      db.exec('BEGIN IMMEDIATE');
      try {
        if (!allowed(pick===undefined) || version!==revision) { db.exec('ROLLBACK'); return; }
        const before = read();
        const choice = pick ?? before?.pick ?? '';
        const copy = review.copyId || '';
        const matched = Number(changed.every(topic=>adjusted.checks.some(c=>c.topic===topic && c.state==='match')));
        const changedPick = choice!==(before?.pick || '');
        if (changedPick || copy!==(before?.copy || '')) {
          const pickedAt = changedPick ? now() : before?.pickedAt;
          if (!copy && !choice) db.prepare('DELETE FROM memory_corrections WHERE asset=?').run(asset);
          else db.prepare(`INSERT INTO memory_corrections(asset,copy,actor,targets,matched,pick,pickedAt)
            VALUES(?,?,?,?,?,?,?) ON CONFLICT(asset) DO UPDATE SET
            copy=excluded.copy,pick=excluded.pick,pickedAt=excluded.pickedAt`)
            .run(asset,copy,actor,key,matched,choice,choice ? pickedAt : 0);
          db.exec('UPDATE memory_model_control SET revision=revision+1');
        }
        db.exec('COMMIT');
        if (changedPick) revision++;
        return {choice,revision};
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    }
    async function preview() {
      if (!allowed()) return;
      let hint = '';
      let suggest = false;
      if (settings().style==='suggest' && allowPictureSuggestion) {
        try { suggest = await allowPictureSuggestion(); } catch { /* Leave the comparison neutral. */ }
        if (!allowed()) return;
      }
      if (suggest) {
        const rows = open().prepare(`SELECT pick,pickedAt FROM memory_corrections
          WHERE actor=? AND targets=? AND asset<>? AND pickedAt>? ORDER BY pickedAt DESC`)
          .iterate(actor,key,asset,now()-14*day);
        hint = recent(rows,now());
      }
      return {choice:read()?.pick || '',revision,hint};
    }
    return {preview,choose:update,saved:adjusted=>update(adjusted,undefined,revision)};
  }
  return {bind,report,reuse};
}
