import { mkdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createAtomicStateStore } from './atomic-state-store.mjs';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const modes = new Set(['auto', 'creative', 'auxiliary', 'unknown']);
const purposeOrder = ['image', 'video', 'music', 'voice', 'local-ai'];
const validPurposes = value => Array.isArray(value) && value.length <= purposeOrder.length && new Set(value).size === value.length && value.every(item => purposeOrder.includes(item));
const orderedPurposes = value => purposeOrder.filter(item => value.includes(item));
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const bounded = (value, limit) => typeof value === 'string' && value.length <= limit ? value : '';
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const sha256 = value => typeof value === 'string' && /^[a-f\d]{64}$/i.test(value) ? value.toLowerCase() : '';
const maxEntries = 10000, maxFileBytes = 5 * 1024 * 1024;

// Identity is separate from model metadata/classification. A changed file must
// not inherit the previous file's user preference merely by reusing its ID.
function binding(item) {
  if (!item || item.entryType === 'package' || !bounded(item.id, 256)) throw fail(409, 'Only individual model files can have a manual classification.');
  const fileRevision = sha256(item.fileRevision);
  const hash = item.hashStatus === 'ready' ? sha256(item.hash) : '';
  const file = bounded(item.path, 32768), modifiedAt = bounded(item.modifiedAt, 100);
  const size = Number.isSafeInteger(item.sizeBytes) && item.sizeBytes >= 0 ? item.sizeBytes : null;
  if (!fileRevision && !hash && (!file || size === null || !Number.isFinite(Date.parse(modifiedAt)))) throw fail(409, 'This model does not have a stable file identity yet. Refresh its registered folder first.');
  return { fileRevision, hash, fallback: digest([item.id, file, size, modifiedAt]) };
}
function matches(saved, current) {
  if (saved.hash && current.hash) return saved.hash === current.hash;
  if (saved.fileRevision && current.fileRevision) return saved.fileRevision === current.fileRevision;
  return saved.fallback === current.fallback;
}
function validBinding(value) {
  return object(value) && ['fileRevision', 'hash', 'fallback'].every(key => typeof value[key] === 'string')
    && (!value.fileRevision || sha256(value.fileRevision) === value.fileRevision) && (!value.hash || sha256(value.hash) === value.hash)
    && sha256(value.fallback) === value.fallback && Object.keys(value).length === 3;
}
const editRevision = value => digest(value.fileRevision ? ['file', value.fileRevision] : value.hash ? ['hash', value.hash] : ['fallback', value.fallback]);

// Local classification preferences own a new file; no model, settings or
// credential record is rewritten. Publish committed snapshots atomically.
export async function createModelRoleOverrides({ dataDir } = {}) {
  await mkdir(dataDir, { recursive: true });
  const file = path.join(dataDir, 'model-role-overrides.json');
  let state = { version: 1, items: [] };
  try {
    if ((await stat(file)).size > maxFileBytes) throw fail(500, 'Saved model classifications exceed the local preference limit.');
    state = JSON.parse(await readFile(file, 'utf8'));
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const seen = new Set();
  if (!object(state) || state.version !== 1 || !Array.isArray(state.items) || state.items.length > maxEntries) throw fail(500, 'Saved model classifications could not be read.');
  for (const item of state.items) {
    if (!object(item) || !bounded(item.id, 256) || seen.has(item.id) || !modes.has(item.mode) || item.mode === 'auto'
      || item.purposes !== undefined && !validPurposes(item.purposes)
      || !validBinding(item.binding) || typeof item.updatedAt !== 'string' || !Number.isFinite(Date.parse(item.updatedAt))) throw fail(500, 'Saved model classifications could not be read.');
    seen.add(item.id);
  }
  let byId = new Map(state.items.map(item => [item.id, item]));
  const store = createAtomicStateStore({ path: file, initialState: state });
  let tail = Promise.resolve(), closed = false, closePromise;
  const listeners = new Set();
  function get(item) {
    const current = binding(item), saved = byId.get(item.id);
    const preference = saved && matches(saved.binding, current) ? saved : null;
    return { mode: preference?.mode || 'auto', selectedPurposes: orderedPurposes(preference?.purposes || []), revision: editRevision(current) };
  }
  function set(item, input = {}, { signal } = {}) {
    if (closed) return Promise.reject(fail(503, 'Model classifications are stopping.'));
    if (!object(input) || Object.keys(input).some(key => !['mode', 'purposes', 'revision'].includes(key)) || !modes.has(input.mode)
      || input.purposes !== undefined && !validPurposes(input.purposes)
      || input.mode === 'auto' && input.purposes?.length
      || input.revision !== undefined && !sha256(input.revision)) return Promise.reject(fail(400, 'Choose automatic, creative, auxiliary or unknown classification.'));
    const current = binding(item), revision = editRevision(current), id = item.id, mode = input.mode;
    const requestedPurposes = input.purposes === undefined ? undefined : [...input.purposes];
    if (input.revision !== undefined && input.revision !== revision) return Promise.reject(fail(409, 'This model file changed. Read its classification again before saving.'));
    const result = tail.then(async () => {
      if (signal?.aborted) throw fail(499, 'The model classification save was cancelled.');
      const draft = structuredClone(state), index = draft.items.findIndex(record => record.id === id);
      const previous = index >= 0 && matches(draft.items[index].binding, current) ? draft.items[index] : null;
      const selectedPurposes = orderedPurposes(requestedPurposes === undefined ? previous?.purposes || [] : requestedPurposes);
      if (mode === 'creative' && !selectedPurposes.length) throw fail(400, 'Choose at least one generation purpose for this creative model.');
      if (mode === 'auto') { if (index >= 0) draft.items.splice(index, 1); }
      else {
        const value = { id, mode, purposes: selectedPurposes, binding: current, updatedAt: new Date().toISOString() };
        if (index >= 0) draft.items[index] = value; else draft.items.push(value);
      }
      if (draft.items.length > maxEntries || Buffer.byteLength(JSON.stringify(draft, null, 2)) > maxFileBytes) throw fail(413, 'The local classification preference limit has been reached.');
      // Once admitted, finish the atomic local save even if the HTTP caller
      // disconnects. A later read can then observe its committed result.
      await store.save(draft); state = draft; byId = new Map(state.items.map(item => [item.id, item]));
      for (const listener of listeners) { try { listener(id); } catch { /* Preference observers cannot undo a committed save. */ } }
      return { mode, selectedPurposes: mode === 'auto' ? [] : selectedPurposes, revision };
    });
    tail = result.then(() => {}, () => {}); return result;
  }
  function close() {
    if (!closePromise) { closed = true; closePromise = tail.then(() => store.flush()).finally(() => listeners.clear()); }
    return closePromise;
  }
  return { get, set, subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); }, close };
}
