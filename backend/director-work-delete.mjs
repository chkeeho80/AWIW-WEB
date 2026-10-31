import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';

const identifier = /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/;
const fail = (statusCode, message, code) => Object.assign(new Error(message), { statusCode, code });
const stable = value => Array.isArray(value) ? value.map(stable) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])])) : value;
const digest = value => createHash('sha256').update(JSON.stringify(stable(value))).digest('hex');
const text = (value, limit = 500) => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, limit) : '';
const terminal = new Set(['completed', 'partial', 'failed', 'interrupted', 'stale']);
const snapshotAsset = value => {
  if (!identifier.test(value?.assetId || '') || typeof value.signature !== 'string' || !value.signature || value.signature.length > 2000)
    throw fail(503, 'The current production deletion plan is unavailable.', 'director_work_delete_plan_invalid');
  return { assetId: value.assetId, signature: value.signature, name: text(value.name) || value.assetId, role: text(value.role, 100), ...(value.reason ? { reason: text(value.reason, 160) } : {}) };
};
const publicAsset = ({ assetId, name, role, reason }) => ({ assetId, name, role, ...(reason ? { reason } : {}) });
const sameAssets = (left, right) => digest(left) === digest(right);

// A small journal in the existing Director owner DB. It retains no story,
// prompts, paths or copies of projects. File deletion remains in its old owner.
export function createDirectorWorkDelete({ db, readProject, assertIdle, assertAllIdle = () => {}, services, clock = () => Date.now() } = {}) {
  db.exec(`CREATE TABLE IF NOT EXISTS director_work_deletions(id TEXT PRIMARY KEY,project_id TEXT NOT NULL,status TEXT NOT NULL,payload TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS director_work_deletion_project ON director_work_deletions(project_id,status);`);
  let closed = false;
  const pending = new Set(), active = new Map();
  const save = value => { value.updatedAt = new Date(clock()).toISOString(); db.prepare('INSERT INTO director_work_deletions VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET status=excluded.status,payload=excluded.payload').run(value.id, value.workId, value.status, JSON.stringify(value)); };
  const load = (id, workId) => {
    if (!identifier.test(id || '') || !identifier.test(workId || '')) throw fail(404, 'This work deletion review could not be found.', 'director_work_delete_not_found');
    const row = db.prepare('SELECT payload FROM director_work_deletions WHERE id=? AND project_id=?').get(id, workId);
    if (!row) throw fail(404, 'This work deletion review could not be found.', 'director_work_delete_not_found');
    return JSON.parse(row.payload);
  };
  for (const row of db.prepare("SELECT payload FROM director_work_deletions WHERE status='applying'").all()) {
    const value = JSON.parse(row.payload); value.status = 'interrupted'; value.workDeleted = false;
    value.errorCode = 'director_work_delete_interrupted'; save(value);
  }
  const assertOpen = () => { if (closed) throw fail(503, 'Work deletion is stopping.', 'director_work_delete_stopping'); };
  const dependencies = () => {
    if (typeof services?.plan !== 'function' || typeof services?.assetDeletions?.review !== 'function' || typeof services?.assetDeletions?.apply !== 'function')
      throw fail(503, 'Permanent work deletion is not available.', 'director_work_delete_unavailable');
    return services;
  };
  function assertWritable() {
    if (active.size) throw fail(409, 'Wait for permanent work deletion to finish before changing Director works.', 'director_work_delete_applying');
  }
  function current(workId, revision) {
    const project = readProject(workId);
    if (project.id !== workId || project.revision !== revision) throw fail(409, 'This work changed. Prepare a new deletion review.', 'director_revision_conflict');
    if (typeof project.deletedAt !== 'string' || !Number.isFinite(Date.parse(project.deletedAt)))
      throw fail(409, 'Move this work to Trash before permanently deleting it.', 'director_work_delete_requires_trash');
    assertIdle(project); return project;
  }
  const versions = () => db.prepare("SELECT id,json_extract(payload,'$.revision') AS revision,json_extract(payload,'$.deletedAt') AS deletedAt FROM director_projects ORDER BY id").all();
  function normalizePlan(value, workId, revision, deleteMaterials) {
    if (value?.work?.id !== workId || value.work.revision !== revision || !value.work.deletedAt
      || !Array.isArray(value.eligible) || !Array.isArray(value.preserved) || !Array.isArray(value.retainedLinks)
      || !Array.isArray(value.allLinks) || value.eligible.length + value.preserved.length > 10000 || typeof value.dependencyDigest !== 'string')
      throw fail(503, 'The current production deletion plan is unavailable.', 'director_work_delete_plan_invalid');
    const eligible = value.eligible.map(snapshotAsset).sort((a, b) => a.assetId.localeCompare(b.assetId));
    if (new Set(eligible.map(item => item.assetId)).size !== eligible.length || deleteMaterials && eligible.length > 1000)
      throw fail(409, 'Choose at most 1,000 exclusive intermediate assets in one work deletion.', 'director_work_delete_selection_limit');
    const preserved = value.preserved.map(item => ({ assetId: item.assetId, signature: item.signature || '', name: text(item.name) || item.assetId, role: text(item.role, 100), reason: text(item.reason, 160) || 'ownership-not-established' }));
    if (preserved.some(item => !identifier.test(item.assetId || ''))) throw fail(503, 'The current production deletion plan is unavailable.', 'director_work_delete_plan_invalid');
    const deleting = deleteMaterials ? eligible : [];
    if (!deleteMaterials) preserved.push(...eligible.map(item => ({ ...item, reason: 'materials-kept-by-choice' })));
    preserved.sort((a, b) => a.assetId.localeCompare(b.assetId) || a.role.localeCompare(b.role));
    const retainedLinks = (deleteMaterials ? value.retainedLinks : value.allLinks).map(row => {
      if (row.workId !== workId || !identifier.test(row.assetId || '') || typeof row.signature !== 'string' || !row.signature
        || typeof row.generated !== 'boolean' || typeof row.final !== 'boolean' || typeof row.proof !== 'string' || !row.proof
        || deleting.some(item => item.assetId === row.assetId)) throw fail(503, 'The retained production ownership plan is unavailable.', 'director_work_delete_plan_invalid');
      return { assetId: row.assetId, signature: row.signature, workId, role: text(row.role, 100), generated: row.generated, final: row.final, proof: text(row.proof, 1000) };
    });
    return { deleting, preserved, retainedLinks, dependencyDigest: value.dependencyDigest };
  }
  async function plan(workId, revision, deleteMaterials) {
    const value = await dependencies().plan(workId); current(workId, revision);
    return normalizePlan(value, workId, revision, deleteMaterials);
  }
  const planDigest = value => digest({ deleting: value.deleting, preserved: value.preserved, retainedLinks: value.retainedLinks, dependencyDigest: value.dependencyDigest });
  function exposed(value) {
    return { id: value.id, workId: value.workId, revision: value.revision, title: value.title, deleteMaterials: value.deleteMaterials,
      nonce: value.nonce, expiresAt: value.expiresAt, planDigest: value.planDigest, status: value.status,
      deleting: value.deleting.map(publicAsset), preserved: value.preserved.map(publicAsset) };
  }
  function result(value) {
    return { review: exposed(value), ...(value.status !== 'review' ? { operation: { id: value.id, workId: value.workId,
      status: value.status === 'stale' ? 'failed' : value.status, deletedAssets: (value.deletedAssets || []).map(publicAsset), preservedAssets: value.preserved.map(publicAsset),
      assetResults: value.assetResults || [],
      workDeleted: value.workDeleted === true, ...(value.errorCode ? { errorCode: value.errorCode } : {}),
      ...(value.status !== 'completed' ? { nextAction: 'refresh-state-and-prepare-new-review' } : {}) } } : {}) };
  }
  async function review(workId, body = {}) {
    assertOpen(); assertWritable();
    if (!body || Object.keys(body).some(key => !['revision', 'deleteMaterials'].includes(key)) || !Number.isSafeInteger(body.revision) || body.revision < 0
      || body.deleteMaterials !== undefined && typeof body.deleteMaterials !== 'boolean') throw fail(400, 'Use the saved revision and a material deletion choice.', 'director_work_delete_input_invalid');
    const project = current(workId, body.revision), deleteMaterials = body.deleteMaterials !== false, before = await plan(workId, body.revision, deleteMaterials);
    const value = { id: randomUUID(), workId, revision: body.revision, title: text(project.name, 180), deleteMaterials, nonce: randomBytes(32).toString('hex'),
      expiresAt: clock() + 10 * 60 * 1000, status: 'review', workDeleted: false, ...before };
    value.planDigest = planDigest(value);
    if (value.deleting.length) {
      const prepared = await dependencies().assetDeletions.review({ items: value.deleting.map(item => ({ kind: 'image', assetId: item.assetId })), deleteMetadata: true });
      value.assetReview = { id: prepared.review.id, nonce: prepared.review.nonce };
      value.expiresAt = Math.min(value.expiresAt, prepared.review.expiresAt);
      const after = await plan(workId, body.revision, deleteMaterials);
      if (value.planDigest !== planDigest(after)) throw fail(409, 'The material ownership or files changed. Prepare a new deletion review.', 'director_work_delete_plan_stale');
    }
    assertWritable(); current(workId, body.revision); save(value); return result(value);
  }
  function removeWork(value) {
    // Delete only owner-scoped canonical/history rows. Activity, native jobs,
    // asset deletion receipts and this minimal retained-ownership receipt stay.
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'director_%'").all().map(row => row.name).filter(name => name.startsWith('director_'));
    if (tables.includes('director_external_evidence_issued') && tables.includes('director_external_evidence'))
      db.prepare('DELETE FROM director_external_evidence_issued WHERE evidence_id IN(SELECT id FROM director_external_evidence WHERE project_id=?)').run(value.workId);
    for (const name of tables) {
      if (name === 'director_work_deletions' || name === 'director_projects') continue;
      const quoted = '"' + name.replaceAll('"', '""') + '"';
      if (db.prepare('PRAGMA table_info(' + quoted + ')').all().some(column => column.name === 'project_id')) db.prepare('DELETE FROM ' + quoted + ' WHERE project_id=?').run(value.workId);
    }
    db.prepare('DELETE FROM director_projects WHERE id=?').run(value.workId);
  }
  function assetOutcome(value, outcome) {
    if (outcome?.operation?.id !== value.assetReview?.id) return false;
    const rows = outcome.operation.items || [];
    value.assetResults = value.deleting.map(item => {
      const row = rows.find(row => row.assetId === item.assetId && row.kind === 'image');
      return { assetId: item.assetId, status: text(row?.status, 40) || 'unconfirmed',
        fileRemoval: ['completed', 'partial'].includes(row?.status) ? 'confirmed' : 'not-confirmed',
        metadataRemoved: row?.asset?.recordRemoved === true };
    });
    value.deletedAssets = value.deleting.filter(item => value.assetResults.some(row => row.assetId === item.assetId && row.fileRemoval === 'confirmed'));
    return outcome.operation.status === 'completed' && outcome.operation.deleteMetadata === true && outcome.operation.mode === 'permanent'
      && rows.length === value.deleting.length && value.assetResults.every(row => row.status === 'completed' && row.metadataRemoved);
  }
  async function perform(value) {
    let locked = false, releaseReferenceDeletion = null;
    try {
      current(value.workId, value.revision); assertAllIdle(); dependencies().assertExternalIdle?.();
      const fresh = await plan(value.workId, value.revision, value.deleteMaterials);
      if (planDigest(fresh) !== value.planDigest) throw fail(409, 'The material ownership or files changed. Prepare a new deletion review.', 'director_work_delete_plan_stale');
      assertAllIdle(); dependencies().assertExternalIdle?.();
      if (typeof dependencies().beginReferenceDeletion === 'function') {
        const release = dependencies().beginReferenceDeletion();
        if (typeof release !== 'function') throw fail(503, 'The asset-reference deletion guard is unavailable.', 'director_work_delete_reference_guard_unavailable');
        releaseReferenceDeletion = release;
        // Check synchronously before the next await: a previously admitted
        // external worker must never encounter our write gate while finishing.
        assertAllIdle(); dependencies().assertExternalIdle?.();
        const guarded = await plan(value.workId, value.revision, value.deleteMaterials);
        if (planDigest(guarded) !== value.planDigest) throw fail(409, 'Material use changed before deletion. Prepare a new review.', 'director_work_delete_plan_stale');
        assertAllIdle(); dependencies().assertExternalIdle?.();
      }
      if (active.size > 1) throw fail(409, 'Another work deletion is running.', 'director_work_delete_applying');
      locked = true; value.status = 'applying'; value.versions = versions(); save(value);
      const beforeRemove = async ({ kind, assetId }) => {
        if (kind !== 'image') throw fail(409, 'Only reviewed intermediate assets may be deleted.', 'director_work_delete_plan_stale');
        current(value.workId, value.revision); assertAllIdle(); dependencies().assertExternalIdle?.();
        if (!sameAssets(value.versions, versions())) throw fail(409, 'Director usage changed during deletion.', 'director_work_delete_plan_stale');
        const remaining = await plan(value.workId, value.revision, true), selected = value.deleting.find(item => item.assetId === assetId);
        if (!selected || !remaining.deleting.some(item => item.assetId === assetId && item.signature === selected.signature))
          throw fail(409, 'An intermediate asset is no longer exclusive to this work.', 'director_work_delete_plan_stale');
      };
      if (value.assetReview) {
        const removed = await dependencies().assetDeletions.apply({ reviewId: value.assetReview.id, nonce: value.assetReview.nonce, mode: 'permanent' }, { beforeRemove });
        if (!assetOutcome(value, removed)) {
          value.status = value.deletedAssets.length || removed.operation?.status === 'partial' ? 'partial' : 'failed';
          value.errorCode = 'director_work_delete_assets_incomplete'; save(value); return result(value);
        }
      } else value.deletedAssets = [];
      current(value.workId, value.revision); assertAllIdle(); dependencies().assertExternalIdle?.();
      if (!sameAssets(value.versions, versions())) throw fail(409, 'Director usage changed during deletion.', 'director_work_delete_plan_stale');
      db.exec('SAVEPOINT director_work_delete_commit');
      try {
        removeWork(value); value.status = 'completed'; value.workDeleted = true; delete value.versions; save(value);
        db.exec('RELEASE director_work_delete_commit');
      } catch (error) { db.exec('ROLLBACK TO director_work_delete_commit; RELEASE director_work_delete_commit'); throw error; }
      return result(value);
    } catch (error) {
      if (value.assetReview && dependencies().assetDeletions.readOperation) {
        try { assetOutcome(value, dependencies().assetDeletions.readOperation(value.assetReview.id)); } catch { /* The outcome remains explicitly unconfirmed. */ }
      }
      value.status = value.deletedAssets?.length ? 'partial' : locked ? 'failed' : 'stale'; value.workDeleted = false;
      value.errorCode = typeof error.code === 'string' && /^(?:director_|asset_reference_)[a-z0-9_]+$/.test(error.code) ? error.code : 'director_work_delete_failed';
      save(value); return result(value);
    } finally { releaseReferenceDeletion?.(); }
  }
  async function confirm(workId, body = {}) {
    assertOpen();
    if (!body || Object.keys(body).some(key => !['reviewId', 'nonce', 'planDigest'].includes(key)) || !/^[a-f0-9]{64}$/.test(body.nonce || '') || !/^[a-f0-9]{64}$/.test(body.planDigest || ''))
      throw fail(400, 'Use the exact saved deletion review and confirmation.', 'director_work_delete_input_invalid');
    const value = load(body.reviewId, workId);
    if (!timingSafeEqual(Buffer.from(value.nonce, 'hex'), Buffer.from(body.nonce, 'hex')) || value.planDigest !== body.planDigest)
      throw fail(403, 'This confirmation does not match its deletion review.', 'director_work_delete_confirmation_mismatch');
    if (active.has(value.id)) return active.get(value.id);
    if (terminal.has(value.status)) return result(value);
    assertWritable();
    if (clock() > value.expiresAt) throw fail(409, 'This work deletion review expired. Prepare a new review.', 'director_work_delete_review_expired');
    const task = perform(value); active.set(value.id, task);
    try { return await task; } finally { active.delete(value.id); }
  }
  const track = async task => { pending.add(task); try { return await task; } finally { pending.delete(task); } };
  return { assertWritable, review: (id, body) => track(review(id, body)), confirm: (id, body) => track(confirm(id, body)),
    get(id, reviewId) { assertOpen(); return result(load(reviewId, id)); },
    async handle({ method, path, body }) {
      const route = /^\/api\/director\/projects\/([A-Za-z0-9_-]{1,200})\/permanent-delete\/(review|confirm|reviews\/([A-Za-z0-9_-]{1,200}))$/.exec(path || '');
      if (!route) return null;
      assertOpen();
      if (route[2] === 'review' && method === 'POST') return { data: await track(review(route[1], body)) };
      if (route[2] === 'confirm' && method === 'POST') return { data: await track(confirm(route[1], body)) };
      if (route[3] && method === 'GET') return { data: result(load(route[3], route[1])) };
      throw fail(405, 'Choose a supported work deletion operation.', 'director_work_delete_method_invalid');
    },
    async close() { closed = true; await Promise.allSettled([...pending, ...active.values()]); },
  };
}
