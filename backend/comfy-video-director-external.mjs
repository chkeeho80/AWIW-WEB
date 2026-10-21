import { createHash } from 'node:crypto';

const ID = /^[A-Za-z0-9_-]{1,128}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const SHA = /^[a-f0-9]{64}$/;
const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const copy = value => structuredClone(value);
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode, code: 'video_external_director_owner' });
const canonical = value => Array.isArray(value) ? value.map(canonical) : plain(value)
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const hash = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');

export function externalDirectorVideoKey(value) {
  if (!plain(value) || Object.keys(value).sort().join(',') !== 'fingerprint,operationId,workId'
    || !ID.test(value.workId || '') || !UUID.test(value.operationId || '') || !SHA.test(value.fingerprint || ''))
    throw fail(400, 'Use the exact trusted Director work, operation and input fingerprint.');
  return copy(value);
}
export function externalDirectorVideoIntent(value) {
  if (!plain(value) || Object.keys(value).some(key => !['workId', 'operationId', 'fingerprint', 'scene', 'executionBinding', 'name', 'autoReleaseMemory'].includes(key)))
    throw fail(400, 'Use the trusted external Director scene admission.');
  const key = externalDirectorVideoKey(Object.fromEntries(['workId', 'operationId', 'fingerprint'].map(name => [name, value[name]])));
  const scene = value.scene;
  if (!plain(scene) || !ID.test(scene.id || '') || scene.random !== false || scene.continuation !== null
    || Object.keys(scene).some(name => !['id', 'name', 'settings', 'random', 'trimStart', 'trimEnd', 'continuation'].includes(name))
    || !plain(scene.settings) || ['sourceId', 'lastSourceId', 'guideSourceId'].some(name => scene.settings[name] !== undefined && !ID.test(scene.settings[name])))
    throw fail(400, 'External Director admission currently needs one fixed-seed independent cut scene.');
  const intent = { ...key, scene: copy(scene), ...(value.executionBinding === undefined ? {} : { executionBinding: copy(value.executionBinding) }),
    name: value.name ?? 'External Director shot', autoReleaseMemory: value.autoReleaseMemory ?? true };
  return { intent, metadata: { version: 1, ...key, intentDigest: hash(intent) } };
}
export function validateExternalDirectorVideoMetadata(value) {
  if (!plain(value) || Object.keys(value).sort().join(',') !== 'fingerprint,intentDigest,operationId,sceneDigest,version,workId'
    || value.version !== 1 || !SHA.test(value.intentDigest || '') || !SHA.test(value.sceneDigest || '')) throw fail(503, 'The stored external Director video ownership is invalid and has been preserved.');
  try { externalDirectorVideoKey(Object.fromEntries(['workId', 'operationId', 'fingerprint'].map(name => [name, value[name]]))); }
  catch { throw fail(503, 'The stored external Director video ownership is invalid and has been preserved.'); }
}
export const externalDirectorVideoSceneDigest = scene => hash(Object.fromEntries(['id', 'name', 'settings', 'random', 'trimStart', 'trimEnd', 'continuation'].map(name => [name, scene[name]])));
export function assertExternalDirectorVideoOwner(project, key) {
  externalDirectorVideoKey(key);
  const owner = project?.externalDirector;
  if (!owner || project.workspace !== 'director-external' || owner.workId !== key.workId || owner.operationId !== key.operationId || owner.fingerprint !== key.fingerprint)
    throw fail(409, 'This video child is bound to another Director operation or input.');
  if (project.scenes.length !== 1 || owner.sceneDigest !== externalDirectorVideoSceneDigest(project.scenes[0]))
    throw fail(409, 'This immutable Director child scene changed. Preserve its recorded operation and inspect the original input.');
}
export function assertOrdinaryVideoMutation(project) {
  if (project?.externalDirector) throw fail(403, 'This immutable video child belongs to external Director. Use the exact Director operation to inspect or cancel it.');
}
export function assertExternalDirectorVideoReservation(environmentId, key, reservation, { optional = false } = {}) {
  if (reservation === undefined && optional) return;
  if (!plain(reservation) || reservation.mcpComposerRequest !== true || reservation.mcpComposerKind !== 'video'
    || reservation.environmentId !== environmentId || reservation.requestId !== key.operationId || reservation.requestFingerprint !== key.fingerprint)
    throw fail(409, 'The exact native Director video reservation does not match this operation.');
}

export function createExternalDirectorNativePins({ find, save, assertEnvironment }) {
  let tail = Promise.resolve();
  const change = (input, retain) => {
    const pending = tail.then(async () => {
      const allowed = ['kind', 'environmentId', 'requestId', 'fingerprint', 'workId', 'operationId', ...(!retain ? ['provenNotSubmitted', 'outcome'] : [])];
      if (!plain(input) || Object.keys(input).some(name => !allowed.includes(name)) || input.kind !== 'video'
        || input.requestId !== input.operationId || typeof input.environmentId !== 'string') throw fail(400, 'Use the exact private Director video reservation identity.');
      const key = externalDirectorVideoKey(Object.fromEntries(['workId', 'operationId', 'fingerprint'].map(name => [name, input[name]])));
      if (!retain && (input.provenNotSubmitted !== undefined && input.provenNotSubmitted !== true
        || input.provenNotSubmitted === true && !['failed', 'canceled'].includes(input.outcome)
        || input.provenNotSubmitted !== true && input.outcome !== undefined)) throw fail(400, 'Use an explicit terminal outcome only for a proven unsubmitted operation.');
      assertEnvironment(input.environmentId);
      const row = find(input);
      if (!row) throw fail(404, 'The native Director reservation is missing. Do not create or resubmit it while inspecting ownership.');
      assertExternalDirectorVideoReservation(input.environmentId, key, row);
      if (row.directorOwner && JSON.stringify(canonical(row.directorOwner)) !== JSON.stringify(canonical(key)))
        throw fail(409, 'The native reservation belongs to another Director owner.');
      if (!retain && !row.directorOwner) throw fail(409, 'This native reservation has no trusted Director pin to release.');
      if (input.provenNotSubmitted === true && (row.promptId || row.mcpComposerDispatchPrepared === true || !['submitting', 'unknown', input.outcome].includes(row.status)))
        throw fail(409, 'An acknowledged or dispatched native operation cannot be marked unsubmitted.');
      const previous = { directorOwner: row.directorOwner, retainUntilDirectorSettled: row.retainUntilDirectorSettled,
        status: row.status, directorProvenNotSubmitted: row.directorProvenNotSubmitted };
      row.directorOwner = key; row.retainUntilDirectorSettled = retain;
      if (input.provenNotSubmitted === true) { row.status = input.outcome; row.directorProvenNotSubmitted = true; }
      try { await save(); }
      catch (error) {
        // Never leave a failed unpin eligible for the bounded history window.
        if (!retain) for (const [name, value] of Object.entries(previous)) { if (value === undefined) delete row[name]; else row[name] = value; }
        throw error;
      }
      return row;
    });
    tail = pending.catch(() => {});
    return pending;
  };
  return Object.freeze({ pinDirector: input => change(input, true), unpinDirector: input => change(input, false) });
}

// All ports are private shared-owner closures. No public HTTP/MCP body can
// supply these ports, callbacks, reservation records or internal ownership.
export function createExternalDirectorVideoBridge({ ensure, start, get, stop }) {
  return Object.freeze({
    ensure: (environmentId, value) => { const parsed = externalDirectorVideoIntent(value); return ensure(environmentId, parsed.intent, parsed.metadata); },
    start: (environmentId, value, options) => { const key = externalDirectorVideoKey(value); assertExternalDirectorVideoReservation(environmentId, key, options?.jobReservation);
      if (!plain(options) || Object.keys(options).some(name => !['jobReservation', 'assertExecutionAdmission'].includes(name)) || typeof options.assertExecutionAdmission !== 'function')
        throw fail(400, 'Use the trusted native Director admission callback.');
      return start(environmentId, key, options); },
    get: (environmentId, value, options = {}) => { const key = externalDirectorVideoKey(value); assertExternalDirectorVideoReservation(environmentId, key, options?.jobReservation, { optional: true });
      if (!plain(options) || Object.keys(options).some(name => name !== 'jobReservation')) throw fail(400, 'Use the exact optional native Director reservation.');
      return get(environmentId, key, options); },
    stop: (environmentId, value, options = {}) => { const key = externalDirectorVideoKey(value); assertExternalDirectorVideoReservation(environmentId, key, options?.jobReservation, { optional: true });
      if (!plain(options) || Object.keys(options).some(name => name !== 'jobReservation')) throw fail(400, 'Use the exact optional native Director reservation.');
      return stop(environmentId, key, options); },
  });
}
