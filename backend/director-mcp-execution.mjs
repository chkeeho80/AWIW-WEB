import * as z from 'zod/v4';
import { randomUUID } from 'node:crypto';
import { sanitizeMcpActor } from '../mcp/actor.mjs';
import { waitForDirectorOperation, directorOperationWaitMs, directorOperationPollAfterMs } from './director-operation-wait.mjs';
import { directorStoryFingerprint } from './director-story.mjs';
import { directorPlanFingerprint } from './director-review.mjs';
import { directorMcpVideoSettingsSchema, isExternalDirector, parseDirectorMcp } from './director-mcp-authoring.mjs';
import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';
import { directorDerivedReferenceSnapshotCurrent, assertDirectorDerivedReferenceSnapshotCurrent, directorDerivedReferenceReviewsCurrent } from './director-mcp-derived-references.mjs';
import { assertDirectorMcpGenerationGuidance } from './director-mcp-guidance.mjs';
import { directorMcpFilmRepairsSchema } from './director-mcp-film-repair.mjs';
import { directorSoundPlanFingerprint, directorH3SoundPromptGuidance } from './director-mcp-sound-plan.mjs';
import { directorProductionShotBasis } from './director-mcp-production.mjs';
import { isDirectorExternalInputRejection } from './director-mcp-video-compiler.mjs';

const identity = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/);
const requestId = z.string().regex(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/);
const text = maximum => z.string().min(1).max(maximum).regex(/^[^\x00-\x08\x0b\x0c\x0e-\x1f]*$/);
const revision = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
const mutation = { requestId, expectedRevision: revision };
export const directorMcpExecutionSettingsSchema = z.strictObject({ ...mutation,
  maxNewCandidates: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable().optional(),
  environmentId: identity.optional().describe('Bind a registered environment to an initially unbound work. An already bound environment cannot be replaced; the same value is allowed.'),
  recipeId: identity.optional(),
  videoSettings: directorMcpVideoSettingsSchema.optional()
    .describe('Replace the work video settings, even when the recipe is unchanged. Changing recipeId without settings resets them to an empty configuration; old recipe model choices are never merged.'),
}).refine(value => value.maxNewCandidates !== undefined || value.environmentId !== undefined || value.recipeId !== undefined || value.videoSettings !== undefined,
  'Supply a candidate limit, an initial environment, a recipe, or replacement video settings.');
export const directorMcpTodosSchema = z.strictObject({ ...mutation, items: z.array(z.strictObject({
  id: identity, shotId: identity, purpose: text(1600), nextAction: z.string().max(2000),
  state: z.enum(['planned', 'blocked', 'awaiting-ai', 'done']),
})).min(1).max(256) }).refine(value => new Set(value.items.map(item => item.id)).size === value.items.length, 'Use distinct todo IDs.');
export const directorMcpGenerateShotSchema = z.strictObject({ ...mutation, shotId: identity, candidateId: identity,
  purpose: text(1600), todoId: identity, expectedPolicyVersion: revision,
  repairs: directorMcpFilmRepairsSchema.optional(),
  executionInput: z.strictObject({ prompt: text(24000).describe('The complete current-shot model-ready prompt. For H3 native audio use the mode-specific sections from recipe-rules/shot_prompt_preview: English descriptive soundscape, exact planned speech/lyrics in language-tagged d blocks. Saved planning directions are context and are not appended or translated by the app.'), settings: directorMcpVideoSettingsSchema.optional(),
    continuity: z.strictObject({ context: z.record(z.string(), z.unknown()), fingerprint: z.string().regex(/^[a-f0-9]{64}$/) }).optional() }),
});
export const directorMcpOperationCancelSchema = z.strictObject(mutation);
const promptPreviewTarget = { expectedRevision: revision, shotId: identity };
export const directorMcpPromptPreviewSchema = z.union([
  z.strictObject({ ...promptPreviewTarget, guidanceOnly: z.literal(false).optional(),
    executionInput: directorMcpGenerateShotSchema.shape.executionInput }),
  z.strictObject({ ...promptPreviewTarget, guidanceOnly: z.literal(true)
    .describe('Read only the current work-bound format and sound intent before authoring a prompt; no compilation or model execution.'),
  executionInput: directorMcpGenerateShotSchema.shape.executionInput.optional() }),
]);

const ACTIVE = new Set(['queued', 'running', 'canceling', 'unknown']);
const TERMINAL = new Set(['succeeded', 'failed', 'canceled']);
const copy = value => structuredClone(value);
const stamp = () => new Date().toISOString();
const failure = (statusCode, message, code, extra = {}) => Object.assign(new Error(message), { statusCode, code, ...extra });
const invalid = () => failure(400, 'Use the exact external Film execution schema.', 'director_external_execution_input_invalid');
const errorView = error => ({ code: typeof error?.code === 'string' && /^[A-Za-z0-9_-]{1,120}$/.test(error.code)
  ? error.code : 'director_external_operation_unknown', message: 'The owned execution requires inspection. Read its operation and recovery action.' });
const bounded = (value, maximum, message) => {
  let bytes;
  try { bytes = Buffer.byteLength(JSON.stringify(value)); } catch { throw invalid(); }
  if (bytes > maximum) throw failure(413, message, 'director_external_execution_too_large');
  return value;
};

/** Director owns durable admission. Native media and jobs remain with Video. */
export function createDirectorMcpExecution({ db, persist, stored, assertOpen, driver, getEnvironment, onActivity = () => {}, pollMs = 1500 }) {
  const available = ['compile', 'start', 'inspect', 'cancel'].every(name => typeof driver?.[name] === 'function');
  const requestColumns = db.prepare('PRAGMA table_info(director_authoring_requests)').all();
  if (!requestColumns.some(column => column.name === 'operation_id')) db.exec('ALTER TABLE director_authoring_requests ADD COLUMN operation_id TEXT');
  db.exec(`CREATE TABLE IF NOT EXISTS director_external_operations (
    id TEXT PRIMARY KEY,project_id TEXT NOT NULL,shot_id TEXT NOT NULL,candidate_id TEXT NOT NULL,
    status TEXT NOT NULL,status_version INTEGER NOT NULL,payload TEXT NOT NULL,updated_at TEXT NOT NULL,
    UNIQUE(project_id,candidate_id));
    CREATE TABLE IF NOT EXISTS director_external_active_targets (
      project_id TEXT NOT NULL,shot_id TEXT NOT NULL,operation_id TEXT NOT NULL UNIQUE,PRIMARY KEY(project_id,shot_id));
    CREATE TABLE IF NOT EXISTS director_external_policies (
      project_id TEXT PRIMARY KEY,version INTEGER NOT NULL,max_new_candidates INTEGER,spent INTEGER NOT NULL,reserved INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS director_external_todos (
      project_id TEXT NOT NULL,id TEXT NOT NULL,shot_id TEXT NOT NULL,payload TEXT NOT NULL,operation_id TEXT,PRIMARY KEY(project_id,id));
    CREATE TABLE IF NOT EXISTS director_external_todo_operations (
      project_id TEXT NOT NULL,todo_id TEXT NOT NULL,operation_id TEXT NOT NULL UNIQUE,PRIMARY KEY(project_id,todo_id,operation_id));
    CREATE INDEX IF NOT EXISTS director_external_operation_project ON director_external_operations(project_id,updated_at);`);
  const statements = {
    request: db.prepare('SELECT * FROM director_authoring_requests WHERE request_id=?'),
    insertRequest: db.prepare('INSERT INTO director_authoring_requests(request_id,project_id,kind,intent_digest,applied_revision,created_at,input_json,operation_id) VALUES(?,?,?,?,?,?,?,?)'),
    operation: db.prepare('SELECT payload FROM director_external_operations WHERE id=?'),
    operations: db.prepare('SELECT payload FROM director_external_operations WHERE project_id=? ORDER BY rowid DESC LIMIT ? OFFSET ?'),
    operationCount: db.prepare('SELECT count(*) AS count FROM director_external_operations WHERE project_id=?'),
    shotAttemptCounts: db.prepare("SELECT json_extract(payload,'$.shotId') AS shotId,count(*) AS count FROM director_external_operations WHERE project_id=? GROUP BY json_extract(payload,'$.shotId')"),
    active: db.prepare('SELECT operation_id FROM director_external_active_targets WHERE project_id=? AND shot_id=?'),
    activeProject: db.prepare('SELECT operation_id FROM director_external_active_targets WHERE project_id=?'),
    candidate: db.prepare('SELECT id FROM director_external_operations WHERE project_id=? AND candidate_id=?'),
    insertOperation: db.prepare('INSERT INTO director_external_operations(id,project_id,shot_id,candidate_id,status,status_version,payload,updated_at) VALUES(?,?,?,?,?,?,?,?)'),
    updateOperation: db.prepare('UPDATE director_external_operations SET status=?,status_version=?,payload=?,updated_at=? WHERE id=?'),
    insertActive: db.prepare('INSERT INTO director_external_active_targets(project_id,shot_id,operation_id) VALUES(?,?,?)'),
    deleteActive: db.prepare('DELETE FROM director_external_active_targets WHERE operation_id=?'),
    policy: db.prepare('SELECT * FROM director_external_policies WHERE project_id=?'),
    insertPolicy: db.prepare('INSERT OR IGNORE INTO director_external_policies(project_id,version,max_new_candidates,spent,reserved) VALUES(?,1,NULL,0,0)'),
    changePolicy: db.prepare('UPDATE director_external_policies SET version=version+1,max_new_candidates=? WHERE project_id=?'),
    reserve: db.prepare('UPDATE director_external_policies SET reserved=reserved+1 WHERE project_id=?'),
    spend: db.prepare('UPDATE director_external_policies SET reserved=reserved-1,spent=spent+1 WHERE project_id=? AND reserved>0'),
    release: db.prepare('UPDATE director_external_policies SET reserved=reserved-1 WHERE project_id=? AND reserved>0'),
    todo: db.prepare('SELECT * FROM director_external_todos WHERE project_id=? AND id=?'),
    todos: db.prepare('SELECT * FROM director_external_todos WHERE project_id=? ORDER BY rowid LIMIT ? OFFSET ?'),
    todoCount: db.prepare('SELECT count(*) AS count FROM director_external_todos WHERE project_id=?'),
    saveTodo: db.prepare('INSERT INTO director_external_todos(project_id,id,shot_id,payload) VALUES(?,?,?,?) ON CONFLICT(project_id,id) DO UPDATE SET payload=excluded.payload'),
    linkTodo: db.prepare('UPDATE director_external_todos SET operation_id=? WHERE project_id=? AND id=?'),
    insertTodoOperation: db.prepare('INSERT INTO director_external_todo_operations(project_id,todo_id,operation_id) VALUES(?,?,?)'),
    unsettled: db.prepare("SELECT payload FROM director_external_operations WHERE status IN ('queued','running','canceling','unknown')"),
    terminal: db.prepare("SELECT payload FROM director_external_operations WHERE status IN ('succeeded','failed','canceled')"),
  };
  let closing = false, filmRepairGate = async () => {}, productionGate = async () => ({ enabled: false });
  const timers = new Map(), workers = new Map(), admissions = new Set(), settling = new Map();
  const inputRejections = new WeakMap(), inputCalls = new WeakMap();
  const trackAdmission = promise => { admissions.add(promise); promise.then(() => admissions.delete(promise), () => admissions.delete(promise)); return promise; };
  const assertAccepting = () => { assertOpen(); if (closing) throw failure(503, 'Director execution is stopping.', 'director_external_execution_stopping'); };
  const assertAvailable = () => { assertAccepting();
    if (!available) throw failure(503, 'The owned Video execution adapter is not available.', 'director_external_execution_unavailable'); };
  function external(id, options) {
    assertOpen(); const project = stored(id, options);
    if (!isExternalDirector(project) || project.authoring.genre !== 'film') throw failure(409, 'Use a saved external Film work.', 'director_external_owner_required');
    return project;
  }
  const operation = id => {
    if (!requestId.safeParse(id).success) throw invalid();
    const row = statements.operation.get(id); if (!row) throw failure(404, 'This retained Director operation was not found.', 'director_external_operation_not_found');
    return JSON.parse(row.payload);
  };
  const policy = id => {
    const row = statements.policy.get(id);
    return { version: row?.version || 1, maxNewCandidates: row?.max_new_candidates ?? null, spent: row?.spent || 0, reserved: row?.reserved || 0,
      countingBasis: 'durably prepared native submission attempts, not completed files or measured GPU time', gpuSeconds: null };
  };
  const receipt = row => ({ requestId: row.request_id, projectId: row.project_id, kind: row.kind,
    appliedRevision: row.applied_revision, createdAt: row.created_at, ...(row.operation_id ? { operationId: row.operation_id } : {}) });
  function replay(id, intent) {
    const row = statements.request.get(id); if (!row) return null;
    if (row.intent_digest !== intent) throw failure(409, 'This request ID is bound to another Director change.', 'director_external_request_conflict', row.operation_id ? { operationId: row.operation_id } : {});
    const project = external(row.project_id, { includeDeleted: true });
    return { project: { id: project.id, revision: project.revision, deletedAt: project.deletedAt }, receipt: receipt(row), reused: true,
      ...(row.operation_id ? { operation: view(operation(row.operation_id)) } : { execution: summary(project.id, { includeItems: false }) }) };
  }
  function current(id, expected) {
    const project = external(id);
    if (project.revision !== expected) throw failure(409, 'Read the current Director revision before applying this change.', 'director_revision_conflict', { currentRevision: project.revision });
    return project;
  }
  function ownedInputSources(project, input) {
    const known = new Set((project.references || []).map(reference => reference.sourceId));
    const shot = project.plan?.shots?.find(row => row.id === input.shotId);
    return [project.videoSettings, shot, input.executionInput?.settings].filter(Boolean).every(settings => {
      const sources = ['sourceId', 'lastSourceId', 'guideSourceId'].map(key => settings[key]);
      // Media references use the shared Video source owner and separate compiled
      // byte receipts; they must never masquerade as approved image references.
      sources.push(...(settings.referenceSourceIds || []));
      return sources.filter(Boolean).every(sourceId => known.has(sourceId));
    });
  }
  function retainInputRejection(id, input, intent, phase, error, compilationContext, body, call) {
    if (error && typeof error === 'object') inputRejections.delete(error);
    const productionInput = phase === 'production' && ['director_sound_plan_incomplete', 'director_production_planning_required',
      'director_production_continuity_required'].includes(error?.code);
    const repairInput = phase === 'repair' && error?.code === 'director_film_repair_plan_required'
      && error.repairIssue?.executionKind === 'generation' && ['missing-required-observations', 'defect-decisions-mismatch',
        'insufficient-alternatives', 'current-guidance-required'].includes(error.repairIssue.reason);
    if (![400, 409].includes(error?.statusCode) || !(productionInput || repairInput || phase === 'compile' && isDirectorExternalInputRejection(error, compilationContext))) return;
    try {
      assertAvailable(); const latest = current(id, input.expectedRevision); checkTarget(latest, input);
      if (latest.id !== id || latest.authoring.production?.stopped || statements.request.get(input.requestId)
        || !ownedInputSources(latest, input) || input.repairs?.some(repair => repair.decisions.some(decision => decision.chosenAction === 'stop'))) return;
      // Private original-error identity is the evidence. A serialized field,
      // another owner or a later request cannot supply this authority.
      inputRejections.set(error, { projectId: id, requestId: input.requestId, revision: input.expectedRevision, intent, body, call });
    } catch { /* Changing ownership, source scope or lifecycle is never an input correction. */ }
  }
  function isCorrectablePreAdmissionRejection(id, request, error) {
    const proof = error && typeof error === 'object' ? inputRejections.get(error) : null;
    if (!proof || proof.projectId !== id || request?.method !== 'POST'
      || request.path !== '/api/director/mcp/projects/' + id + '/generate-shot'
      || request.body !== proof.body || inputCalls.get(request.body) !== proof.call
      || request.body?.requestId !== proof.requestId || request.body.expectedRevision !== proof.revision) return false;
    try {
      assertAvailable(); const project = current(id, proof.revision);
      if (project.authoring.production?.stopped || statements.request.get(proof.requestId) || !ownedInputSources(project, request.body)) return false;
      checkTarget(project, request.body);
      return digest({ kind: 'generate-shot', projectId: id, input: request.body }) === proof.intent;
    } catch { return false; }
  }
  function commit(project, input, kind, intent, original, callback, operationId = null, beforeWrite = () => {}) {
    const row = { request_id: input.requestId, project_id: project.id, kind, intent_digest: intent,
      applied_revision: project.revision + 1, created_at: stamp(), operation_id: operationId };
    try {
      persist(project, { beforeWrite: () => {
        const previous = statements.request.get(input.requestId);
        if (previous) {
          if (previous.intent_digest !== intent) throw failure(409, 'This request ID is bound to another Director change.', 'director_external_request_conflict');
          throw failure(409, 'The original request already committed.', 'director_external_request_replayed');
        }
        current(project.id, input.expectedRevision); beforeWrite();
      }, afterWrite: () => {
        statements.insertRequest.run(row.request_id, row.project_id, row.kind, row.intent_digest, row.applied_revision, row.created_at, original, operationId);
        callback();
      } });
    } catch (error) {
      if (error.code === 'director_external_request_replayed') return replay(input.requestId, intent);
      throw error;
    }
    return { project: { id: project.id, revision: project.revision }, receipt: receipt(row), reused: false };
  }
  function transaction(callback) {
    db.exec('BEGIN IMMEDIATE');
    try { const result = callback(); db.exec('COMMIT'); return result; } catch (error) { db.exec('ROLLBACK'); throw error; }
  }
  function emit(op) {
    try { onActivity({ kind: 'director-operation', data: { id: op.id, projectId: op.projectId, shotId: op.shotId,
      status: op.status, phase: op.phase, title: op.title, createdAt: op.createdAt, updatedAt: op.updatedAt,
      finishedAt: op.finishedAt || '', cancelRequested: op.cancelRequested, operationId: op.id, error: op.error?.message || '' } }); } catch { /* Saved owner state is authoritative. */ }
  }
  function writeOperation(op) {
    bounded(op, 440000, 'This owned operation exceeds its retained document limit.');
    statements.updateOperation.run(op.status, op.statusVersion, JSON.stringify(op), op.updatedAt, op.id);
  }
  function update(id, mutate) {
    if (closing) return operation(id);
    const result = transaction(() => {
      const op = operation(id), before = digest(op); mutate(op);
      if (digest(op) === before) return { op, changed: false };
      op.statusVersion++; op.updatedAt = stamp();
      if (TERMINAL.has(op.status)) { op.finishedAt ||= op.updatedAt; statements.deleteActive.run(op.id); }
      writeOperation(op); return { op, changed: true };
    });
    if (result.changed) emit(result.op);
    if (TERMINAL.has(result.op.status)) settleNative(result.op);
    return result.op;
  }
  function settleNative(op) {
    if (closing || !TERMINAL.has(op.status) || op.nativeSettled === true || typeof driver?.settle !== 'function' || settling.has(op.id)) return;
    const task = Promise.resolve().then(async () => {
      try {
        await driver.settle(copy(op));
        if (!closing) update(op.id, latest => { latest.nativeSettled = true; });
      } catch { /* Keep the native pin and retry only after a terminal owner read/startup. */ }
    });
    settling.set(op.id, task); task.finally(() => settling.delete(op.id));
  }
  function charge(op) {
    if (op.accounting !== 'reserved') return;
    if (statements.spend.run(op.projectId).changes !== 1) throw failure(500, 'The retained execution reservation is invalid.', 'director_external_quota_invalid');
    op.accounting = 'spent';
  }
  function release(op) {
    if (op.accounting !== 'reserved') return;
    if (statements.release.run(op.projectId).changes !== 1) throw failure(500, 'The retained execution reservation is invalid.', 'director_external_quota_invalid');
    op.accounting = 'released';
  }
  const requirementsCurrent = (project, snapshot) => snapshot.requirementsFingerprint
    ? snapshot.requirementsFingerprint === digest(project.authoring.requirements || []) : !(project.authoring.requirementsVersion > 0);
  const guidanceCurrent = (project, snapshot) => snapshot.appliedGuidanceFingerprint !== undefined
    ? snapshot.appliedGuidanceFingerprint === digest(snapshot.appliedGuidance ?? null)
      && snapshot.appliedGuidanceFingerprint === digest(project.authoring.appliedGuidance ?? null)
    : snapshot.appliedGuidance == null && !project.authoring.appliedGuidance;
  const derivedReviewsCurrent = (project, snapshot) => directorDerivedReferenceReviewsCurrent(project, snapshot, ({ projectId, placementId, basisFingerprint }) => {
    const row = db.prepare("SELECT payload FROM director_external_reviews WHERE project_id=? AND json_extract(payload,'$.basisFingerprint')=? AND json_extract(payload,'$.target')=? ORDER BY rowid DESC LIMIT 1")
      .get(projectId, basisFingerprint, JSON.stringify({ kind: 'placement', placementId }));
    return row && JSON.parse(row.payload);
  });
  function stale(op) {
    const project = external(op.projectId, { includeDeleted: true }), shot = project.plan?.shots?.find(item => item.id === op.shotId);
    const scoped = op.snapshot.productionContractVersion === 2 && /^[a-f0-9]{64}$/.test(op.snapshot.productionShotBasis || '');
    return project.deletedAt !== null || !shot || project.authoring.planStale === true
      || !directorDerivedReferenceSnapshotCurrent(project, op.snapshot)
      || !derivedReviewsCurrent(project, op.snapshot)
      || !requirementsCurrent(project, op.snapshot)
      || !guidanceCurrent(project, op.snapshot)
      || !scoped && (op.snapshot.soundPlanFingerprint ?? null) !== directorSoundPlanFingerprint(project)
      || (op.snapshot.workSettingsFingerprint ? digest({ recipeId: project.recipeId, videoSettings: project.videoSettings || {} }) !== op.snapshot.workSettingsFingerprint
        : project.recipeId !== op.snapshot.recipeId)
      || (scoped ? directorProductionShotBasis(project, op.shotId) !== op.snapshot.productionShotBasis
        : directorStoryFingerprint(project.story) !== op.snapshot.storyFingerprint
          || directorPlanFingerprint(project.plan) !== op.snapshot.planFingerprint || digest(shot) !== op.snapshot.shotFingerprint);
  }
  function view(op) {
    return bounded({ ...copy(op), stale: stale(op), reviewStatus: 'not-evaluated', filmStatus: 'awaiting-ai',
      completed: false, recoveryAction: op.status === 'unknown' ? 'inspect_exact_owned_operation_without_resubmitting'
        : ACTIVE.has(op.status) ? 'read_operation_after_recommended_interval' : 'inspect_unreviewed_candidate', recommendedPollMs: directorOperationPollAfterMs(op.status, pollMs),
      readReference: operationReadReference(op) },
    460000, 'Read this operation through a smaller retained result view.');
  }
  function operationReadReference(op) {
    const waitMs = directorOperationWaitMs(op.status);
    return { toolName: 'awiw_app_director_operation_get', arguments: { operationId: op.id, ...(waitMs ? { waitMs } : {}) } };
  }
  function operationReference(op) {
    return { id: op.id, requestId: op.requestId, shotId: op.shotId, candidateId: op.candidateId,
      todoId: op.todoId, purpose: op.purpose, status: op.status, statusVersion: op.statusVersion, phase: op.phase,
      snapshotFingerprint: op.snapshotFingerprint, receipt: copy(op.receipt), stale: stale(op), createdAt: op.createdAt, updatedAt: op.updatedAt,
      reviewStatus: 'not-evaluated', filmStatus: 'awaiting-ai', operationReadId: op.id,
      recommendedPollMs: directorOperationPollAfterMs(op.status, pollMs), readReference: operationReadReference(op) };
  }
  function summary(id, { offset = 0, limit = 30, includeItems = true } = {}) {
    if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) throw invalid();
    const items = includeItems ? statements.operations.all(id, limit, offset).map(row => operationReference(JSON.parse(row.payload))) : [];
    const tasks = includeItems ? statements.todos.all(id, limit, offset).map(row => ({ ...JSON.parse(row.payload), operationId: row.operation_id,
      operationStatus: row.operation_id ? operation(row.operation_id).status : null,
      completionVerified: false })) : [];
    // Authoring also asks for this projection while size-checking a not-yet-
    // persisted creation. Keep that existing no-project summary contract.
    let project;
    try { project = stored(id, { includeDeleted: true }); } catch (error) { if (error.statusCode !== 404) throw error; }
    const counts = new Map(statements.shotAttemptCounts.all(id).map(row => [row.shotId, row.count]));
    const attemptsByShot = isExternalDirector(project) && project.authoring.genre === 'film' ? { projectId: id, projectRevision: project.revision,
      countingBasis: 'All retained native operations for the saved shot ID, regardless of status or spent/reserved accounting; registered-asset adoptions are excluded.',
      items: (project.plan?.shots || []).map(shot => ({ shotId: shot.id, count: counts.get(shot.id) || 0 })), complete: true } : null;
    return bounded({ available, scope: 'native-shot-generation', completionAuthority: 'film-state',
      filmStateReadReference: { projectId: id, path: '/api/director/mcp/projects/' + id + '/film', toolName: 'awiw_app_director_film_get' },
      generation: available ? 'scoped' : false, supportedConnections: ['cut'], policy: policy(id), ...(attemptsByShot ? { attemptsByShot } : {}), operations: items,
      operationPage: { offset, limit, total: statements.operationCount.get(id).count }, todos: tasks,
      todoPage: { offset, limit, total: statements.todoCount.get(id).count }, itemsIncluded: includeItems,
      readReference: { projectId: id, path: '/api/director/mcp/projects/' + id + '/operations', offset, limit },
      activeOperationIds: statements.activeProject.all(id).map(row => row.operation_id) },
    450000, 'This exact execution page exceeds one response. Read the same retained records with a smaller page limit.');
  }
  function checkInitialEnvironment(project, environmentId) {
    if (environmentId === undefined || environmentId === project.environmentId) return;
    const retained = table => db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table)
      && db.prepare(`SELECT 1 FROM ${table} WHERE project_id=? LIMIT 1`).get(project.id);
    if (project.environmentId || project.references?.length || project.authoring.referenceReceipts?.length || project.authoring.derivedReferences?.length
      || project.execution || project.production || statements.operationCount.get(project.id).count
      || retained('director_external_film_candidates') || retained('director_external_film_operations'))
      throw failure(409, 'Keep this work and its media in the original environment. Only a work with no prior media binding can receive its initial environment.', 'director_external_environment_changed');
    if (typeof getEnvironment !== 'function') throw failure(503, 'The registered environment reader is unavailable.', 'director_external_environment_unavailable');
    let environment;
    try { environment = getEnvironment(environmentId); }
    catch (error) { if (error?.statusCode === 404) throw failure(404, 'Choose an existing registered ComfyUI environment.', 'director_external_environment_not_found'); throw error; }
    if (!environment || environment.id !== environmentId) throw failure(404, 'Choose an existing registered ComfyUI environment.', 'director_external_environment_not_found');
  }
  function settingsSave(id, body) {
    assertAccepting(); const input = parseDirectorMcp(directorMcpExecutionSettingsSchema, body), original = JSON.stringify(body);
    const intent = digest({ kind: 'execution-settings', projectId: id, input: JSON.parse(original) }), reused = replay(input.requestId, intent); if (reused) return reused;
    const project = current(id, input.expectedRevision), previous = policy(id);
    checkInitialEnvironment(project, input.environmentId);
    if (input.environmentId !== undefined) project.environmentId = input.environmentId;
    const changesQuota = input.maxNewCandidates !== undefined;
    if (changesQuota && input.maxNewCandidates !== null && input.maxNewCandidates < previous.spent + previous.reserved)
      throw failure(409, 'The limit cannot be lower than retained usage and reservations.', 'director_external_limit_below_usage');
    const nextRecipe = input.recipeId ?? project.recipeId;
    if (input.videoSettings?.recipeId && input.videoSettings.recipeId !== nextRecipe)
      throw failure(400, 'Replacement video settings must use the same selected work recipe.', 'director_external_settings_recipe_invalid');
    if (input.videoSettings !== undefined || nextRecipe !== project.recipeId) project.videoSettings = copy(input.videoSettings || {});
    project.recipeId = nextRecipe;
    const knownSources = new Set(project.references.map(reference => reference.sourceId));
    const selectedSources = [...['sourceId', 'lastSourceId', 'guideSourceId'].map(key => project.videoSettings?.[key]),
      ...(project.videoSettings?.referenceSourceIds || [])].filter(Boolean);
    if (selectedSources.some(sourceId => !knownSources.has(sourceId)))
      throw failure(400, 'Replacement generation images must use this work’s verified cached references.', 'director_external_settings_source_invalid');
    const result = commit(project, input, 'execution-settings', intent, original, () => {
      if (changesQuota) { statements.insertPolicy.run(id); statements.changePolicy.run(input.maxNewCandidates, id); }
    }, null, () => {
      checkInitialEnvironment(current(id, input.expectedRevision), input.environmentId);
      const latest = policy(id);
      if (changesQuota && input.maxNewCandidates !== null && input.maxNewCandidates < latest.spent + latest.reserved)
        throw failure(409, 'The limit cannot be lower than retained usage and reservations.', 'director_external_limit_below_usage');
    });
    return { ...result, execution: summary(id, { includeItems: false }) };
  }
  function todosSave(id, body) {
    assertAccepting(); const input = parseDirectorMcp(directorMcpTodosSchema, body), original = JSON.stringify(body);
    const intent = digest({ kind: 'todos-save', projectId: id, input: JSON.parse(original) }), reused = replay(input.requestId, intent); if (reused) return reused;
    const project = current(id, input.expectedRevision), known = new Set(project.plan?.shots?.map(shot => shot.id) || []);
    for (const item of input.items) {
      if (!known.has(item.shotId)) throw failure(400, 'Each todo must reference a current authored shot.', 'director_external_todo_target_invalid');
      const old = statements.todo.get(id, item.id);
      if (old && (old.shot_id !== item.shotId || old.operation_id && JSON.parse(old.payload).purpose !== item.purpose))
        throw failure(409, 'A retained todo identity cannot be moved to another execution target or purpose.', 'director_external_todo_conflict');
    }
    const result = commit(project, input, 'todos-save', intent, original, () => {
      for (const item of input.items) statements.saveTodo.run(id, item.id, item.shotId, JSON.stringify(item));
    });
    return { ...result, execution: summary(id, { includeItems: false }) };
  }
  function checkTarget(project, input) {
    const shot = project.plan?.shots?.find(item => item.id === input.shotId);
    if (!project.story || !shot || project.authoring.planStale || project.plan.storyFingerprint !== directorStoryFingerprint(project.story))
      throw failure(409, 'Save a current story-bound plan before generating this shot.', 'director_external_plan_invalid');
    if (shot.connection !== 'cut') throw failure(409, 'This execution slice supports independent cut shots only.', 'director_external_connection_unsupported');
    const active = statements.active.get(project.id, input.shotId);
    if (active) throw failure(409, 'This stable shot already has an active or unknown owned operation.', 'director_external_target_active', { operationId: active.operation_id });
    const candidate = statements.candidate.get(project.id, input.candidateId);
    if (candidate) throw failure(409, 'This logical candidate ID already belongs to a retained operation.', 'director_external_candidate_conflict', { operationId: candidate.id });
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='director_external_film_candidates'").get()) {
      const adopted = db.prepare('SELECT id FROM director_external_film_candidates WHERE project_id=? AND candidate_id=?').get(project.id, input.candidateId);
      if (adopted) throw failure(409, 'This logical candidate ID already belongs to an adopted Film candidate.', 'director_external_candidate_conflict', { operationId: adopted.id });
    }
    const task = statements.todo.get(project.id, input.todoId), authored = task && JSON.parse(task.payload);
    if (!authored || task.shot_id !== input.shotId || authored.state !== 'planned' || authored.purpose !== input.purpose)
      throw failure(409, 'Choose a planned todo for this exact shot and purpose.', 'director_external_todo_invalid');
    if (task.operation_id && ACTIVE.has(operation(task.operation_id).status)) throw failure(409, 'This todo already has an active owned operation.', 'director_external_todo_active', { operationId: task.operation_id });
    const currentPolicy = policy(project.id);
    if (currentPolicy.version !== input.expectedPolicyVersion) throw failure(409, 'Read the current execution policy version.', 'director_external_policy_conflict');
    if (currentPolicy.maxNewCandidates !== null && currentPolicy.spent + currentPolicy.reserved >= currentPolicy.maxNewCandidates)
      throw failure(409, 'The saved execution limit has been reached.', 'director_external_limit_reached');
    return shot;
  }
  function checkSnapshot(project, input, snapshot) {
    assertDirectorMcpGenerationGuidance(snapshot?.appliedGuidance, { recipe: snapshot?.recipe });
    const shot = project.plan.shots.find(item => item.id === input.shotId), { snapshotFingerprint, ...content } = snapshot || {};
    if (!/^[a-f0-9]{64}$/.test(snapshotFingerprint || '') || digest(content) !== snapshotFingerprint
      || snapshot.projectId !== project.id || snapshot.authoringRevision !== project.revision || snapshot.shotId !== input.shotId
      || snapshot.originalShotIndex !== project.plan.shots.findIndex(item => item.id === input.shotId)
      || snapshot.environmentId !== project.environmentId || snapshot.recipeId !== project.recipeId
      || snapshot.workSettingsFingerprint !== digest({ recipeId: project.recipeId, videoSettings: project.videoSettings || {} })
      || !requirementsCurrent(project, snapshot)
      || !guidanceCurrent(project, snapshot)
      || (snapshot.soundPlanFingerprint ?? null) !== directorSoundPlanFingerprint(project)
      || digest(snapshot.recipeRules ?? null) !== digest(snapshot.appliedGuidance.recipeRules)
      || !derivedReviewsCurrent(project, snapshot)
      || snapshot.storyFingerprint !== directorStoryFingerprint(project.story) || snapshot.planFingerprint !== directorPlanFingerprint(project.plan)
      || snapshot.shotFingerprint !== digest(shot)) throw failure(409, 'The compiled snapshot does not match this exact authored shot.', 'director_external_snapshot_invalid');
    bounded(snapshot, 240000, 'The exact execution snapshot exceeds its retained limit.');
  }
  function assertCorrectiveInputChanged(project, input, snapshot) {
    if (!input.repairs?.length || !db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='director_external_reviews'").get()) return;
    const effective = value => digest({ environmentId: value.environmentId, recipeId: value.recipeId, recipeVersion: value.recipeVersion,
      settings: value.scene.settings, sourceReceipts: value.sourceReceipts || [], mediaSourceReceipts: value.mediaSourceReceipts || [] });
    for (const repair of input.repairs) {
      const row = db.prepare('SELECT payload FROM director_external_reviews WHERE project_id=? AND id=?').get(project.id, repair.judgmentId);
      if (!row) continue; // The repair owner rejects missing/foreign judgments.
      const review = JSON.parse(row.payload);
      const priorRow = review.target.kind === 'candidate'
        ? db.prepare('SELECT payload FROM director_external_operations WHERE project_id=? AND shot_id=? AND id=?').get(project.id, input.shotId, review.target.operationId)
        : review.source?.kind === 'job' ? db.prepare("SELECT payload FROM director_external_operations WHERE project_id=? AND shot_id=? AND json_extract(payload,'$.result.promptId')=? AND json_extract(payload,'$.result.fileIndex')=? LIMIT 1")
          .get(project.id, input.shotId, review.source.promptId, review.source.fileIndex) : null;
      const prior = priorRow && JSON.parse(priorRow.payload);
      if (prior?.snapshot?.scene?.settings && effective(prior.snapshot) === effective(snapshot))
        throw failure(409, 'A corrective generation must change the effective model prompt, seed, supported settings, reference bytes or recipe. Changing only IDs, observations or repair prose does not repair the known result.',
          'director_corrective_input_unchanged', { correctiveIssue: { field: 'executionInput', reason: 'effective-model-input-unchanged',
            nextAction: 'compare-defect-and-change-supported-input-or-select-edit-reuse-stop' } });
    }
  }
  async function promptPreview(id, body) {
    assertAvailable(); const input=parseDirectorMcp(directorMcpPromptPreviewSchema,body),project=current(id,input.expectedRevision);
    if (input.guidanceOnly === true) {
      const shot = project.plan?.shots?.find(row => row.id === input.shotId);
      if (!project.story || !project.plan || project.authoring.planStale || project.plan.storyId !== project.story.id
        || project.plan.storyFingerprint !== directorStoryFingerprint(project.story))
        throw failure(409, 'Save a plan bound to the current authored story.', 'director_external_plan_stale');
      if (!shot) throw failure(404, 'Choose a current saved shot.', 'director_external_plan_invalid');
      if (typeof driver.readGuidanceRecipe !== 'function')
        throw failure(503, 'The current work recipe reader is unavailable.', 'director_external_execution_unavailable');
      const recipe = await driver.readGuidanceRecipe(copy(project));
      current(id,input.expectedRevision); assertAvailable();
      if (!recipe || recipe.id !== project.recipeId)
        throw failure(409, 'Read the current work and its selected video recipe.', 'director_external_settings_recipe_invalid');
      const soundPromptGuidance = directorH3SoundPromptGuidance(project,input.shotId,recipe,input.executionInput || {});
      return bounded({projectId:id,projectRevision:project.revision,shotId:input.shotId,previewOnly:true,guidanceOnly:true,
        compiled:false,promptValidated:false,reserved:false,dispatched:false,modelExecuted:false,
        recipeId:recipe.id,recipeVersion:recipe.version ?? null,soundPromptGuidance:copy(soundPromptGuidance),
        scope:'Current-work prompt format and saved sound intent only; no prompt compilation, source validation, generation readiness or media quality is established.',
        nextAction:'author-complete-input-then-ordinary-prompt-preview-before-shot-generate'},240000,'Read a smaller exact sound-intent context.');
    }
    const snapshot=await driver.compile(copy(project),{shotId:input.shotId,executionInput:copy(input.executionInput)});
    current(id,input.expectedRevision); assertAvailable();
    const soundPromptGuidance=directorH3SoundPromptGuidance(project,input.shotId,snapshot.recipe||{id:project.recipeId},
      {...input.executionInput,settings:{...input.executionInput.settings,mode:snapshot.scene.settings.mode}});
    // The prompt audit already carries exact sound intent. Do not duplicate
    // potentially large authored elements in this bounded read-only response.
    const {currentIntent,...soundPromptFormat}=soundPromptGuidance;
    const soundGuidance=soundPromptGuidance.applicable?{...soundPromptFormat,currentIntentReadReference:{
      shotId:input.shotId,soundPlanFingerprint:currentIntent.soundPlanFingerprint,
      ...(snapshot.promptAudit?.soundIntent?{scope:'this-response',field:'promptAudit.soundIntent',shotSoundField:'promptAudit.currentShotIntent.sound'}
        :{toolName:'awiw_app_director_project_get',arguments:{projectId:id},projectRevision:project.revision})}}:null;
    return bounded({projectId:id,projectRevision:project.revision,shotId:input.shotId,previewOnly:true,
      reserved:false,dispatched:false,modelExecuted:false,compilerVersion:snapshot.compilerVersion,
      finalSettings:copy(snapshot.scene.settings),sourceReceipts:copy(snapshot.sourceReceipts),
      ...(snapshot.mediaSourceReceipts?.length?{mediaSourceReceipts:copy(snapshot.mediaSourceReceipts)}:{}),promptAudit:copy(snapshot.promptAudit||null),
      ...(soundGuidance?{soundPromptGuidance:soundGuidance}:{}),
      scope:'Read-only compilation of the current proposed input; random seed is not reserved. The admitted operation snapshot remains authoritative.',
      nextAction:'inspect-advisories-and-rewrite-supported-input-if-needed-before-shot-generate'},240000,'Read a smaller exact prompt preview.');
  }
  async function generate(id, body, actor) {
    const call = {};
    if (body && typeof body === 'object') inputCalls.set(body, call);
    assertAvailable(); const input = parseDirectorMcp(directorMcpGenerateShotSchema, body), original = JSON.stringify(body);
    const intent = digest({ kind: 'generate-shot', projectId: id, input: JSON.parse(original) }), reused = replay(input.requestId, intent); if (reused) return reused;
    const project = current(id, input.expectedRevision); checkTarget(project, input);
    const compilationContext = {};
    let production, snapshot, latest, validationPhase = 'production';
    try {
    production = await productionGate(project, input, sanitizeMcpActor(actor));
    validationPhase = 'repair'; await filmRepairGate(project, input);
    const executionInput = copy(input.executionInput);
    // The Director turns accepted observations into this shot's authored visual
    // direction. Keep its complete prior-scene context in the bound snapshot,
    // rather than feeding historical locations, IDs or rationale to the model
    // as if every mentioned object belonged in the current frame.
    validationPhase = 'compile'; snapshot = copy(await driver.compile(copy(project), { shotId: input.shotId, executionInput }, compilationContext));
    if (production.enabled) {
      const { snapshotFingerprint: _fingerprint, ...content } = snapshot;
      content.productionBasis = copy(production);
      content.clientAuthoredPrompt = input.executionInput.prompt;
      content.productionContextDelivery = 'retained-basis-not-appended-to-model-prompt';
      Object.assign(snapshot, content, { snapshotFingerprint: digest(content) });
    }
    validationPhase = ''; assertAvailable(); const concurrent = replay(input.requestId, intent); if (concurrent) return concurrent;
    validationPhase = 'production';
    const productionAfter = await productionGate(current(id, input.expectedRevision), input, sanitizeMcpActor(actor));
    validationPhase = '';
    const replayAfterGate = replay(input.requestId, intent); if (replayAfterGate) return replayAfterGate;
    if (digest(productionAfter) !== digest(production)) throw failure(409, 'The selected prior scene changed while preparing generation.', 'director_production_selection_stale');
    latest = current(id, input.expectedRevision); checkTarget(latest, input); checkSnapshot(latest, input, snapshot);
    assertCorrectiveInputChanged(latest, input, snapshot);
    } catch (error) {
      retainInputRejection(id, input, intent, validationPhase, error, compilationContext, body, call); throw error;
    }
    // Never issue input-correction evidence once commit is entered, including
    // a lost reply, rollback error or any later native reservation/dispatch.
    const now = stamp(), op = { id: randomUUID(), projectId: id, requestId: input.requestId, shotId: input.shotId,
      candidateId: input.candidateId, todoId: input.todoId, purpose: input.purpose, title: latest.name,
      snapshot, snapshotFingerprint: snapshot.snapshotFingerprint, actor: sanitizeMcpActor(actor) || null, status: 'queued', phase: 'accepted', statusVersion: 1,
      accounting: 'reserved', policyVersion: input.expectedPolicyVersion, dispatchPrepared: false, cancelRequested: false,
      receipt: null, result: null, error: null, createdAt: now, updatedAt: now, finishedAt: null,
      ...(input.repairs ? { repairs: copy(input.repairs) } : {}) };
    const result = commit(latest, input, 'generate-shot', intent, original, () => {
      statements.insertOperation.run(op.id, id, op.shotId, op.candidateId, op.status, op.statusVersion, JSON.stringify(op), now);
      statements.insertActive.run(id, op.shotId, op.id); statements.insertPolicy.run(id); statements.reserve.run(id);
      statements.linkTodo.run(op.id, id, op.todoId); statements.insertTodoOperation.run(id, op.todoId, op.id);
    }, op.id, () => { const latest = current(id, input.expectedRevision); checkTarget(latest, input); checkSnapshot(latest, input, snapshot); });
    if (result.reused) return result;
    emit(op); schedule(op.id, true);
    return { ...result, operation: view(op), execution: summary(id, { includeItems: false }) };
  }
  function mergeReceipt(op, value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw failure(500, 'The owned execution receipt is invalid.', 'director_external_receipt_invalid');
    bounded(value, 12000, 'The owned execution receipt exceeds its retained limit.');
    if (value.environmentId !== undefined && value.environmentId !== op.snapshot.environmentId) throw failure(403, 'The receipt belongs to another execution environment.', 'director_external_receipt_invalid');
    for (const field of ['videoProjectId', 'runId', 'promptId']) {
      if (value[field] !== undefined && (typeof value[field] !== 'string' || !value[field] || value[field].length > 200)) throw failure(500, 'The owned execution identity is invalid.', 'director_external_receipt_invalid');
      if (op.receipt?.[field] && value[field] && op.receipt[field] !== value[field]) throw failure(409, 'The owned execution receipt changed identity.', 'director_external_receipt_conflict');
    }
    op.receipt = { ...(op.receipt || {}), ...copy(value) };
    if (op.receipt.promptId) charge(op);
  }
  function observe(id, observation) {
    return update(id, op => {
      if (TERMINAL.has(op.status)) return;
      if (!observation || ![...ACTIVE, ...TERMINAL].includes(observation.status)) throw failure(500, 'The owned operation observation is invalid.', 'director_external_observation_invalid');
      if (observation.receipt) mergeReceipt(op, observation.receipt);
      if (observation.result !== undefined && observation.result !== null) op.result = copy(bounded(observation.result, 120000, 'The exact native result exceeds its retained result limit.'));
      if (TERMINAL.has(observation.status)) {
        if (op.accounting === 'reserved') {
          if (observation.definitelyNotSubmitted === true && !op.dispatchPrepared && !op.receipt?.promptId) release(op);
          else if (op.dispatchPrepared || op.receipt?.promptId) charge(op);
          else { op.status = 'unknown'; op.phase = 'submission-outcome-unknown'; op.error = errorView(observation.error); return; }
        }
        if (observation.status === 'succeeded' && (!op.result || !op.receipt?.promptId)) {
          op.status = 'unknown'; op.phase = 'result-ownership-incomplete'; return;
        }
      }
      op.status = op.cancelRequested && ACTIVE.has(observation.status) && observation.status !== 'unknown' ? 'canceling' : observation.status;
      op.phase = observation.phase || op.status; op.error = observation.error ? errorView(observation.error) : null;
    });
  }
  function schedule(id, dispatch = false) {
    if (closing || timers.has(id) || workers.has(id)) return;
    const timer = setTimeout(() => { timers.delete(id); void run(id, dispatch); }, dispatch ? 0 : Math.max(10, pollMs));
    timer.unref?.(); timers.set(id, timer);
  }
  async function run(id, dispatch) {
    if (closing || workers.has(id)) return;
    const task = (async () => {
      let op = operation(id); if (!ACTIVE.has(op.status)) return;
      try {
        if (dispatch && op.phase === 'accepted' && !op.cancelRequested) {
          op = update(id, next => { next.phase = 'dispatching'; });
          const received = await driver.start(copy(op), {
            onPrepared: async () => { assertAvailable();
              const repairProject = external(op.projectId);
              const currentProduction = await productionGate(repairProject, { shotId: op.shotId, operationId: op.id, executionInput: { prompt: op.snapshot.clientAuthoredPrompt || op.snapshot.authoredPrompt || '',
                ...(op.snapshot.productionBasis?.continuityContext ? { continuity: { context: op.snapshot.productionBasis.continuityContext, fingerprint: op.snapshot.productionBasis.fingerprint } } : {}) } }, op.actor);
              if (op.snapshot.productionBasis && digest(currentProduction) !== digest(op.snapshot.productionBasis))
                throw failure(409, 'The selected scene or source changed before native dispatch.', 'director_production_selection_stale');
              await filmRepairGate(repairProject, { shotId: op.shotId, repairs: op.repairs });
              return update(id, next => {
              const currentProject = external(next.projectId);
              if (currentProject.revision !== repairProject.revision) throw failure(409, 'The work changed while checking its retained defect repair plans.', 'director_external_snapshot_changed');
              if (!requirementsCurrent(currentProject, next.snapshot)) throw failure(409, 'The saved requirements changed before native dispatch. Preserve this exact operation and snapshot.', 'director_external_snapshot_changed');
              if (!guidanceCurrent(currentProject, next.snapshot)) throw failure(409, 'The applied guidance changed before native dispatch. Preserve this exact operation and snapshot.', 'director_external_snapshot_changed');
              if ((next.snapshot.soundPlanFingerprint ?? null) !== directorSoundPlanFingerprint(currentProject)) throw failure(409, 'The sound direction changed before native dispatch.', 'director_sound_plan_conflict');
              assertDirectorMcpGenerationGuidance(next.snapshot.appliedGuidance, { recipe: next.snapshot.recipe });
              assertDirectorDerivedReferenceSnapshotCurrent(currentProject, next.snapshot);
              if (!derivedReviewsCurrent(currentProject, next.snapshot)) throw failure(409, 'A used source no longer has current required visual pass judgments. Preserve its cache and prior judgments.', 'director_external_derived_reference_stale');
              if (TERMINAL.has(next.status) || next.cancelRequested) throw failure(409, 'This exact operation was canceled before dispatch.', 'director_external_operation_canceled');
              next.dispatchPrepared = true; charge(next); next.status = next.cancelRequested ? 'canceling' : 'running'; next.phase = 'native-dispatch-prepared';
            }); },
            onReceipt: async value => { assertAvailable(); return update(id, next => { mergeReceipt(next, value); }); },
          });
          if (closing) return;
          if (received) update(id, next => { mergeReceipt(next, received); });
          op = operation(id);
        }
        if (closing) return;
        const observation = op.cancelRequested ? await driver.cancel(copy(op)) : await driver.inspect(copy(op));
        if (!closing) observe(id, observation);
      } catch (error) {
        if (!closing) update(id, next => {
          if (TERMINAL.has(next.status)) return;
          if (error?.definitelyNotSubmitted === true && !next.dispatchPrepared && !next.receipt?.promptId) {
            release(next); next.status = next.cancelRequested ? 'canceled' : 'failed'; next.phase = 'not-submitted';
          } else { next.status = 'unknown'; next.phase = 'owned-state-needs-reconciliation'; }
          next.error = errorView(error);
        });
      }
    })();
    workers.set(id, task);
    try { await task; } finally { workers.delete(id); if (!closing && ACTIVE.has(operation(id).status)) schedule(id); }
  }
  function operationGet(id) { assertOpen(); const op = operation(id); external(op.projectId, { includeDeleted: true }); settleNative(op); return { operation: view(op), policy: policy(op.projectId) }; }
  function cancel(id, operationId, body) {
    assertAccepting(); const input = parseDirectorMcp(directorMcpOperationCancelSchema, body), original = JSON.stringify(body);
    const intent = digest({ kind: 'operation-cancel', projectId: id, operationId, input: JSON.parse(original) }), reused = replay(input.requestId, intent); if (reused) return reused;
    const project = current(id, input.expectedRevision); let op = operation(operationId);
    if (op.projectId !== id) throw failure(403, 'This operation belongs to another Director work.', 'director_external_operation_owner');
    const result = commit(project, input, 'operation-cancel', intent, original, () => {
      // A native observer uses its own status version, not the authored project
      // revision. Re-read under the same write transaction before cancellation.
      op = operation(operationId);
      if (!ACTIVE.has(op.status) || op.cancelRequested) return;
      op.cancelRequested = true; op.statusVersion++; op.updatedAt = stamp();
      if (op.phase === 'accepted' && !op.dispatchPrepared && !op.receipt) { release(op); op.status = 'canceled'; op.phase = 'canceled-before-dispatch'; op.finishedAt = op.updatedAt; statements.deleteActive.run(op.id); }
      else if (op.status !== 'unknown') { op.status = 'canceling'; op.phase = 'cancel-requested'; }
      writeOperation(op);
    }, op.id);
    emit(op); if (TERMINAL.has(op.status)) settleNative(op); schedule(op.id); return { ...result, operation: view(operation(op.id)), execution: summary(id, { includeItems: false }) };
  }
  const pathPrefix = '/api/director/mcp';
  async function handle({ method, path: route, body = {}, query, actor, signal }) {
    const values = query?.entries ? Object.fromEntries(query.entries()) : query || {};
    const checkQuery = allowed => { if (Object.keys(values).some(key => !allowed.includes(key))) throw invalid(); };
    const exact = /^\/api\/director\/mcp\/operations\/([^/]+)$/.exec(route);
    if (exact) { checkQuery(['waitMs']); if (method !== 'GET') throw failure(405, 'Use GET for an exact Director operation.', 'director_external_method_invalid');
      signal?.throwIfAborted();
      return { data: values.waitMs === undefined ? operationGet(exact[1])
        : await waitForDirectorOperation({ read: () => operationGet(exact[1]), waitMs: Number(values.waitMs), closing: () => closing, signal }) }; }
    const match = /^\/api\/director\/mcp\/projects\/([A-Za-z0-9_-]{1,200})\/(execution-settings|todos|generate-shot|generation-preview|operations)(?:\/([^/]+)\/cancel)?$/.exec(route);
    if (!match) return null;
    const [id, action, operationId] = match.slice(1);
    if (method === 'GET' && action === 'operations' && !operationId) {
      external(id); checkQuery(['offset', 'limit']);
      return { data: summary(id, { offset: values.offset === undefined ? 0 : Number(values.offset), limit: values.limit === undefined ? 30 : Number(values.limit) }) };
    }
    checkQuery([]);
    if (method !== 'POST') throw failure(405, 'Use POST for this exact Director execution change.', 'director_external_method_invalid');
    if (action === 'execution-settings' && !operationId) return { data: settingsSave(id, body) };
    if (action === 'todos' && !operationId) return { data: todosSave(id, body) };
    if (action === 'generate-shot' && !operationId) return { status: 202, data: await generate(id, body, actor) };
    if (action === 'generation-preview' && !operationId) return { data: await promptPreview(id, body) };
    if (action === 'operations' && operationId) return { data: cancel(id, operationId, body) };
    throw failure(404, 'This exact Director execution action is not supported.', 'director_external_action_unsupported');
  }
  for (const row of statements.unsettled.all()) {
    const op = JSON.parse(row.payload);
    if (available) schedule(op.id, op.phase === 'accepted' && !op.cancelRequested);
  }
  for (const row of statements.terminal.all()) settleNative(JSON.parse(row.payload));
  return { available, settingsSave, todosSave, promptPreview: (id,body)=>trackAdmission(promptPreview(id,body)), generate: (id, body, actor) => trackAdmission(generate(id, body, actor)), operationGet, cancel,
    isCorrectablePreAdmissionRejection,
    operationOwner: id => { assertOpen(); return operation(id).projectId; },
    setFilmRepairGate: gate => { filmRepairGate = gate; },
    setProductionGate: gate => { productionGate = gate; },
    summary, hasActive: id => statements.activeProject.all(id).length > 0,
    requestOperation: id => { const row = statements.request.get(id); return row?.operation_id ? operationReference(operation(row.operation_id)) : undefined; },
    activityJobs: () => statements.unsettled.all().map(row => { const op = JSON.parse(row.payload); return { id: op.id, projectId: op.projectId, shotId: op.shotId, status: op.status, phase: op.phase, title: op.title,
      createdAt: op.createdAt, updatedAt: op.updatedAt, cancelRequested: op.cancelRequested, operationId: op.id }; }),
    handle: input => trackAdmission(handle(input)),
    async close() { closing = true; for (const timer of timers.values()) clearTimeout(timer); timers.clear(); await Promise.allSettled([...admissions]); },
    drain: () => Promise.allSettled([...admissions]),
    pathPrefix };
}
