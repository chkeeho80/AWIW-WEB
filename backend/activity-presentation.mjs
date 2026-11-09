import { ACTIVITY_SCOPES } from './activity-scopes.mjs';
import { sanitizeMcpActor } from '../mcp/actor.mjs';

// These are retained observations, not proof of the background job's outcome.
export const ACTIVITY_RESULT_SQL = `CASE
  WHEN json_extract(summary,'$.observationStatus')='disconnected' THEN 'unconfirmed'
  WHEN domain='mcp' AND EXISTS (SELECT 1 FROM json_each(detail,'$.facts') AS fact
    WHERE CASE WHEN fact.type='object' THEN json_extract(fact.value,'$.labelEn') END='Response code'
    AND CAST(CASE WHEN fact.type='object' THEN json_extract(fact.value,'$.value') END AS INTEGER) IN (401,403)) THEN 'denied'
  ELSE status END`;

// Aggregate in SQLite before pagination. Never load full logs/workflows just to
// draw a count or a bar, and never change/dismiss a retained record here.
export function activityPresentation({ db, groups, clock, folderScope, decorate, projectedColumns, scrub }) {
  const query = (exclude = []) => {
    const parts = Object.entries(groups).filter(([name]) => !exclude.includes(name)).flatMap(([, rows]) => rows);
    return { sql: ' WHERE ' + parts.map(row => '(' + row.sql + ')').join(' AND '), params: parts.flatMap(row => row.params) };
  };
  const categoryBase = query(['scope']);
  const categoryRows = db.prepare('SELECT domain,action,status,COUNT(*) AS count FROM activity' + categoryBase.sql + ' GROUP BY domain,action,status').all(...categoryBase.params);
  const sum = rows => rows.reduce((count, row) => count + row.count, 0);
  const categories = [{ id: '', count: sum(categoryRows) }];
  for (const id of ['assets', 'prompts', 'comfy', 'civitai', 'mcp']) categories.push({ id, count: sum(categoryRows.filter(row => row.domain === id)) });
  for (const [id, scope] of Object.entries(ACTIVITY_SCOPES)) {
    categories.push({ id, count: sum(categoryRows.filter(row => row.domain === scope.domain && scope.actions.includes(row.action) && (!scope.statuses || scope.statuses.includes(row.status)))) });
  }

  const actorBase = query(['actor']), actorsByKey = new Map();
  for (const row of db.prepare("SELECT json_extract(detail,'$.actor') AS actor,COUNT(*) AS n,MAX(updated_at) AS updated FROM activity" + actorBase.sql + ' GROUP BY actor').all(...actorBase.params)) {
    const actor = sanitizeMcpActor(JSON.parse(row.actor || 'null'));
    const kind = actor?.kind || 'unrecorded', provider = actor?.provider || '';
    const key = kind === 'oauth' ? 'oauth:' + actor.clientId : kind + ':' + provider;
    const previous = actorsByKey.get(key);
    const current = { key, kind, provider, ...(actor ? { actor } : {}), ...(actor?.clientId ? { clientId: actor.clientId } : {}), count: (previous?.count || 0) + row.n, updatedAt: row.updated };
    actorsByKey.set(key, previous && previous.updatedAt > row.updated ? { ...previous, count: current.count } : current);
  }
  const actors = [...actorsByKey.values()].sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
  const statusBase = query(['status']);
  const statuses = db.prepare(`SELECT ${ACTIVITY_RESULT_SQL} AS status,COUNT(*) AS count FROM activity` + statusBase.sql + ' GROUP BY 1').all(...statusBase.params);

  const matched = query(), now = new Date(clock()), start = new Date(now.getFullYear(), now.getMonth(), now.getDate()), end = new Date(start);
  end.setDate(end.getDate() + 1);
  const todayWhere = matched.sql + ' AND created_at>=? AND created_at<?', todayParams = [...matched.params, start.toISOString(), end.toISOString()];
  const hours = Array(24).fill(0);
  for (const row of db.prepare("SELECT CAST(strftime('%H',created_at,'localtime') AS INTEGER) AS hour,COUNT(*) AS count FROM activity" + todayWhere + ' GROUP BY 1').all(...todayParams)) if (Number.isInteger(row.hour) && row.hour >= 0 && row.hour < 24) hours[row.hour] = row.count;
  const todayStatuses = db.prepare(`SELECT ${ACTIVITY_RESULT_SQL} AS status,COUNT(*) AS count FROM activity` + todayWhere + ' GROUP BY 1').all(...todayParams);
  const today = { date: [start.getFullYear(), String(start.getMonth() + 1).padStart(2, '0'), String(start.getDate()).padStart(2, '0')].join('-'), total: hours.reduce((a, b) => a + b, 0), statuses: todayStatuses, hours, filtered: true };

  const folders = [];
  if (folderScope) {
    const sources = db.prepare("SELECT json_extract(detail,'$.sourceId') AS sourceId,json_extract(detail,'$.sourceKind') AS sourceKind,MAX(created_at) AS latest FROM activity" + matched.sql + " AND json_type(detail,'$.sourceId')='text' AND length(json_extract(detail,'$.sourceId'))>0 AND json_extract(detail,'$.sourceKind') IN ('gallery','models') GROUP BY sourceId,sourceKind ORDER BY latest DESC LIMIT 200").all(...matched.params);
    const sourceQuery = " WHERE domain='assets' AND action='scan' AND json_type(summary,'$.canonicalActivityId') IS NULL AND json_extract(detail,'$.sourceId')=? AND json_extract(detail,'$.sourceKind')=?";
    for (const source of sources) {
      const rows = db.prepare('SELECT ' + projectedColumns + ',detail FROM activity' + sourceQuery + ' ORDER BY created_at DESC,rowid DESC LIMIT 10').all(source.sourceId, source.sourceKind);
      const latest = rows[0]; if (!latest) continue;
      const record = decorate(latest, { includeScanHistory: false }), info = JSON.parse(latest.detail);
      const recordedFailure = (Array.isArray(info.facts) ? info.facts : []).some(fact => /\([1-9]\d* failed\)/.test(String(fact?.value || '')));
      const resolved = record.status === 'complete' && !(Array.isArray(info.errors) && info.errors.length) && !recordedFailure;
      if (resolved && Date.parse(record.finishedAt || record.updatedAt) < clock() - 7 * 86400000) continue;
      const facts = Array.isArray(info.facts) ? info.facts : [];
      const folderPath = facts.find(fact => fact?.labelEn === 'Folder')?.value || record.target || '';
      const issues = Array.isArray(info.errors) ? info.errors.slice(0, 50) : [];
      folders.push({ sourceId: source.sourceId, sourceKind: source.sourceKind, path: folderPath, latestActivityId: record.id, status: record.status, resolved, record,
        issueCount: issues.length, issues, facts,
        attempts: rows.map(row => { const saved = decorate(row, { includeScanHistory: false }); return { id: saved.id, status: saved.status, createdAt: saved.createdAt, updatedAt: saved.updatedAt, finishedAt: saved.finishedAt }; }) });
    }
  }
  return scrub({ categories, actors, statuses, today, ...(folderScope ? { folders, folderLimit: 200 } : {}) });
}
