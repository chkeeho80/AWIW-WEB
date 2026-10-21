import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';
import { directorFilmBasis } from './director-mcp-film-policy.mjs';
import { sanitizeMcpActor } from '../mcp/actor.mjs';

const copy = value => structuredClone(value);
const fail = (message, code = 'director_film_reference_invalid') => Object.assign(Error(message), { statusCode: 409, code });
const identity = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const sha = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

// This is one Film owner's reference action and cache-attempt receipt, not a
// general store. Actual pixels remain in the existing Video source cache.
export function createDirectorMcpFilmReferences({ db, schema, parsed, project, current, mutation, resolveTarget, media }) {
  db.exec('CREATE TABLE IF NOT EXISTS director_external_reference_attempts(id TEXT PRIMARY KEY,project_id TEXT NOT NULL,payload TEXT NOT NULL);');
  const find = db.prepare('SELECT project_id,payload FROM director_external_reference_attempts WHERE id=?');
  const put = value => db.prepare('INSERT INTO director_external_reference_attempts(id,project_id,payload) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET payload=excluded.payload')
    .run(value.id, value.projectId, JSON.stringify(value));
  async function prepare(id, body, actor) {
    if (typeof media?.deriveFrameSource !== 'function') throw fail('The exact existing source-cache derivative adapter is unavailable.');
    const { input, original, reused } = parsed(schema, id, body, 'reference');
    if (reused) return reused;
    const value = current(id, input.expectedRevision), placement = value.authoring.film?.placements?.find(item => item.id === input.placementId);
    const targetIndex = value.plan?.shots?.findIndex(shot => shot.id === input.targetShotId) ?? -1;
    const sourceIndex = value.plan?.shots?.findIndex(shot => shot.id === placement?.shotId) ?? -1;
    if (!placement || sourceIndex < 0 || targetIndex <= sourceIndex) throw fail('Choose a reviewed placement from an earlier authored shot.');
    if ((value.references || []).length >= 9 || value.references.some(item => item.id === input.referenceId)) throw fail('Keep at most nine distinct work references and use a new reference ID.');
    const target = { kind: 'placement', placementId: placement.id }, resolved = await resolveTarget(value, target);
    const fingerprint = directorFilmBasis(value, resolved);
    const reviews = db.prepare('SELECT payload FROM director_external_reviews WHERE project_id=? ORDER BY rowid DESC').all(id).map(row => JSON.parse(row.payload));
    const review = reviews.find(item => item.basisFingerprint === fingerprint && digest(item.target) === digest(target));
    const required = ['visual-integrity', 'intended-action', ...(resolved.shot.characterIds?.length ? ['identity-and-cast'] : [])];
    if (!review || required.some(key => review.items.find(item => item.id === key)?.result !== 'pass')) throw fail('Review this exact displayed visual source before deriving a generation reference.', 'director_film_reference_review_required');
    const intent = digest({ projectId: id, input: JSON.parse(original) }), prior = find.get(input.requestId);
    if (prior && (prior.project_id !== id || JSON.parse(prior.payload).intent !== intent)) throw fail('This reference attempt ID already belongs to another exact request.', 'director_external_request_conflict');
    let attempt = prior ? JSON.parse(prior.payload) : { id: input.requestId, requestId: input.requestId, projectId: id, intent, status: 'preparing', createdAt: new Date().toISOString() };
    if (attempt.status === 'cache-outcome-unknown' && !attempt.cacheReceipt && media.derivedReferenceIdempotent !== true)
      throw fail('The earlier cache outcome is unknown. Inspect this exact reference attempt before creating another source.', 'director_film_reference_unknown');
    put(attempt);
    let cached = attempt.cacheReceipt;
    try {
      if (!cached) cached = await media.deriveFrameSource(value.environmentId, { source: resolved.source, sourceRevision: resolved.sourceRevision,
        sourceIn: placement.sourceIn, sourceOut: placement.sourceOut, edge: input.edge });
      const sourceId = cached.sourceId || cached.id;
      if (!identity(sourceId) || !sha(cached.revision) || !Number.isSafeInteger(cached.width) || cached.width < 1 || !Number.isSafeInteger(cached.height) || cached.height < 1
        || !Number.isSafeInteger(cached.frameIndex) || cached.frameIndex < 0 || !Number.isFinite(cached.time)
        || cached.originalRevision !== resolved.sourceRevision || cached.environmentId && cached.environmentId !== value.environmentId)
        throw fail('The exact cached frame receipt did not match the inspected video source.');
      attempt = { ...attempt, status: 'cache-ready', cacheReceipt: copy(cached), sourceId }; put(attempt);
      const latest = project(id), reference = { id: input.referenceId, sourceId, label: 'Reviewed ' + input.edge + ' · ' + placement.id, role: 'auto', description: input.purpose };
      const dependency = { referenceId: input.referenceId, sourceId, environmentId: value.environmentId, targetShotId: input.targetShotId,
        placementId: placement.id, operationId: placement.operationId, sourceRevision: resolved.sourceRevision,
        sourceIn: placement.sourceIn, sourceOut: placement.sourceOut, frameIndex: cached.frameIndex, time: cached.time, edge: input.edge,
        revision: cached.revision, purpose: input.purpose, dependencyPurpose: 'generation-visual-reference', reviewIds: [review.id], basisFingerprint: fingerprint };
      latest.references = [...latest.references, reference];
      latest.authoring.referenceReceipts = [...(latest.authoring.referenceReceipts || []), { referenceId: reference.id, sourceId,
        environmentId: value.environmentId, revision: cached.revision, width: cached.width, height: cached.height, origin: 'cached-source' }];
      latest.authoring.derivedReferences = [...(latest.authoring.derivedReferences || []), dependency];
      const shot = latest.plan.shots.find(item => item.id === input.targetShotId);
      shot.referenceIds = [...new Set([...(shot.referenceIds || []), reference.id])];
      const response = mutation(latest, input, 'reference', original, () => put({ ...attempt, status: 'adopted', actor: sanitizeMcpActor(actor) || null }), actor);
      return response.reused ? response : { ...response, reference, dependency, cacheReceipt: cached };
    } catch (error) {
      const retained = JSON.parse(find.get(input.requestId).payload);
      if (retained.status !== 'adopted') put({ ...retained, status: retained.cacheReceipt ? 'orphan-cache-preserved' : 'cache-outcome-unknown', errorCode: 'director_film_reference_not_committed' });
      throw error;
    }
  }
  function get(id, requestId) { project(id, { includeDeleted: true }); const row = find.get(requestId); if (!row) throw fail('This exact reference attempt was not found.');
    if (row.project_id !== id) throw Object.assign(fail('This reference attempt belongs to another work.'), { statusCode: 403 }); return JSON.parse(row.payload); }
  return { prepare, get };
}
