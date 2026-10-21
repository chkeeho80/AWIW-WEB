import { AsyncLocalStorage } from 'node:async_hooks';
import { sanitizeMcpActor } from '../mcp/actor.mjs';

const fields = ['name', 'story', 'plan', 'references', 'videoSettings', 'recipeId', 'deletedAt', 'authoring'];
const stableId = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const compactText = value => typeof value === 'string' ? value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').slice(0, 4000) : '';
const fail = message => Object.assign(new Error(message), { statusCode: 400, code: 'director_change_history_input_invalid' });

/** Same owner DB/transaction; no content archive, execution or authority API. */
export function createDirectorMcpChangeHistory({ db }) {
  const context = new AsyncLocalStorage();
  db.exec(`CREATE TABLE IF NOT EXISTS director_external_changes (
    project_id TEXT NOT NULL, revision INTEGER NOT NULL, payload TEXT NOT NULL,
    PRIMARY KEY(project_id,revision));`);
  const insert = db.prepare('INSERT INTO director_external_changes(project_id,revision,payload) VALUES(?,?,?)');
  const existing = db.prepare('SELECT payload FROM director_external_changes WHERE project_id=? AND revision=?');
  const journalExists = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='director_authoring_requests'");
  const rows = db.prepare('SELECT payload FROM director_external_changes WHERE project_id=? AND revision>? AND revision<=? ORDER BY revision LIMIT ? OFFSET ?');
  const stats = db.prepare('SELECT count(*) AS count,min(revision) AS first,max(revision) AS last FROM director_external_changes WHERE project_id=? AND revision>? AND revision<=?');

  function record({ project, previous }) {
    if (project.authoring?.mode !== 'external-mcp') return;
    if (!stableId(project.id) || !Number.isSafeInteger(project.revision) || project.revision < 1) throw fail('Use the committed Director revision.');
    if (existing.get(project.id, project.revision)) return;
    const journal = journalExists.get() && db.prepare('SELECT request_id,kind,input_json,operation_id FROM director_authoring_requests WHERE project_id=? AND applied_revision=? ORDER BY rowid DESC LIMIT 1').get(project.id, project.revision);
    let input = {};
    if (journal) { try { input = JSON.parse(journal.input_json); } catch { /* Older damaged input has no inferred details. */ } }
    const targetIds = new Set();
    for (const key of ['shotId', 'candidateId', 'assetId', 'placementId', 'referenceId', 'targetShotId', 'renderOperationId', 'deliveryId']) if (stableId(input[key])) targetIds.add(input[key]);
    if (input.target && typeof input.target === 'object') for (const value of Object.values(input.target)) if (stableId(value)) targetIds.add(value);
    for (const row of [...(Array.isArray(input.placements) ? input.placements : []), ...(Array.isArray(input.items) ? input.items : [])].slice(0, 256))
      for (const key of ['id', 'shotId', 'operationId']) if (stableId(row?.[key])) targetIds.add(row[key]);
    if (stableId(journal?.operation_id)) targetIds.add(journal.operation_id);
    const actor = context.getStore() || null;
    const value = { projectId: project.id, revision: project.revision, previousRevision: previous?.revision ?? null,
      kind: journal?.kind || 'owner-write', requestId: journal?.request_id || null, operationId: journal?.operation_id || null,
      changedFields: fields.filter(key => JSON.stringify(project[key]) !== JSON.stringify(previous?.[key])),
      targetIds: [...targetIds].slice(0, 512), reason: compactText(input.reason || input.purpose || input.text),
      actor, actorSource: actor ? 'authenticated-mcp-transport-assertion' : 'local-or-system-unidentified',
      at: project.updatedAt || new Date().toISOString() };
    insert.run(project.id, project.revision, JSON.stringify(value));
  }

  function since(projectId, currentRevision, { afterRevision = 0, offset = 0, limit = 30 } = {}) {
    if (!stableId(projectId) || ![currentRevision, afterRevision, offset, limit].every(Number.isSafeInteger)
      || currentRevision < 1 || afterRevision < 0 || afterRevision > currentRevision || offset < 0 || limit < 1 || limit > 100)
      throw fail('Choose an existing last-seen revision and a bounded change page.');
    const range = stats.get(projectId, afterRevision, currentRevision), total = range.count;
    const complete = total === currentRevision - afterRevision;
    return { projectId, afterRevision, currentRevision, offset, limit, total,
      items: rows.all(projectId, afterRevision, currentRevision, limit, offset).map(row => JSON.parse(row.payload)),
      historyComplete: complete, fullRefreshRequired: !complete,
      nextOffset: offset + limit < total ? offset + limit : null,
      note: complete ? 'All committed revisions in this interval have bounded provenance records. Actor names remain self-reported where marked.'
        : 'Earlier revisions lack complete provenance. Read the full current work; do not infer that missing history means no change.' };
  }
  return { run: (actor, task) => context.run(sanitizeMcpActor(actor) || null, task), record, since };
}
