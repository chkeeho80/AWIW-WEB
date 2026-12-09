import { mkdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { createAtomicStateStore } from './atomic-state-store.mjs';

// What the user writes down about a model of their own: a free memo and the strength they use it at.
// Kept in a file of its own, by model ID; nothing of the model, its metadata or its file is rewritten.
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const MEMO = 2000, MAX = 20000, BYTES = 8 * 1024 * 1024;
const validId = id => typeof id === 'string' && id.length > 0 && id.length <= 256;
const validMemo = value => typeof value === 'string' && value.length <= MEMO;
const validStrength = value => value === null || (typeof value === 'number' && Number.isFinite(value) && value >= -10 && value <= 10);
const validItem = item => object(item) && validId(item.id) && validMemo(item.memo) && validStrength(item.strength)
  && typeof item.updatedAt === 'string' && Number.isFinite(Date.parse(item.updatedAt));

export async function createModelNotes({ dataDir } = {}) {
  await mkdir(dataDir, { recursive: true });
  const file = path.join(dataDir, 'model-notes.json');
  let state = { version: 1, items: [] };
  try {
    if ((await stat(file)).size > BYTES) throw fail(500, 'Saved model notes exceed the local limit.');
    state = JSON.parse(await readFile(file, 'utf8'));
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (!object(state) || state.version !== 1 || !Array.isArray(state.items) || state.items.length > MAX || !state.items.every(validItem)
    || new Set(state.items.map(item => item.id)).size !== state.items.length) throw fail(500, 'Saved model notes could not be read.');
  let byId = new Map(state.items.map(item => [item.id, item]));
  const store = createAtomicStateStore({ path: file, initialState: state });
  let tail = Promise.resolve(), closed = false, closePromise;
  const view = (id, item) => ({ id, memo: item?.memo || '', strength: item?.strength ?? null, updatedAt: item?.updatedAt || null });

  function get(id) { if (!validId(id)) throw fail(400, 'Invalid model ID.'); return view(id, byId.get(id)); }
  // Only the fields sent are changed. An empty memo with no strength leaves no record behind.
  function set(id, input = {}) {
    if (closed) return Promise.reject(fail(503, 'Model notes are stopping.'));
    if (!validId(id)) return Promise.reject(fail(400, 'Invalid model ID.'));
    if (!object(input) || !Object.keys(input).length || Object.keys(input).some(key => !['memo', 'strength'].includes(key))
      || input.memo !== undefined && !validMemo(input.memo) || input.strength !== undefined && !validStrength(input.strength))
      return Promise.reject(fail(400, `Send a memo of up to ${MEMO} characters, a strength between -10 and 10, or null to clear the strength.`));
    const result = tail.then(async () => {
      const draft = structuredClone(state), index = draft.items.findIndex(item => item.id === id), before = index >= 0 ? draft.items[index] : null;
      const next = { id, memo: input.memo !== undefined ? input.memo.trim() : before?.memo || '', strength: input.strength !== undefined ? input.strength : before?.strength ?? null, updatedAt: new Date().toISOString() };
      const empty = !next.memo && next.strength === null;
      if (empty) { if (index >= 0) draft.items.splice(index, 1); }
      else if (index >= 0) draft.items[index] = next; else draft.items.push(next);
      if (draft.items.length > MAX || Buffer.byteLength(JSON.stringify(draft)) > BYTES) throw fail(413, 'The local model note limit has been reached.');
      await store.save(draft); state = draft; byId = new Map(state.items.map(item => [item.id, item]));
      return view(id, empty ? null : next);
    });
    tail = result.then(() => {}, () => {}); return result;
  }
  function close() { if (!closePromise) { closed = true; closePromise = tail.then(() => store.flush()); } return closePromise; }
  return { get, set, close };
}
