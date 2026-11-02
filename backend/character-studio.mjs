import { mkdir, readFile, lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { createAtomicStateStore } from './atomic-state-store.mjs';
import { normalizeCharacterCollection } from '../src/character-studio-state.js';

export const CHARACTER_COLLECTION_MAX_BYTES = 4 * 1024 * 1024;
const collectionPath = '/api/character-studio/collection';
const fail = (statusCode, code, message) => Object.assign(new Error(message), { statusCode, code });
const plain = value => value && typeof value === 'object' && !Array.isArray(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const clone = value => structuredClone(value);
function normalize(value) {
  try {
    if (Buffer.byteLength(JSON.stringify(value)) > CHARACTER_COLLECTION_MAX_BYTES) throw fail(413, 'CHARACTER_TOO_LARGE', 'Character data exceeds 4 MiB.');
    const state = normalizeCharacterCollection(value, { strict: true });
    if (Buffer.byteLength(JSON.stringify(state)) > CHARACTER_COLLECTION_MAX_BYTES) throw fail(413, 'CHARACTER_TOO_LARGE', 'Character data exceeds 4 MiB.');
    return state;
  } catch (error) {
    if (error.statusCode) throw error;
    throw fail(400, 'CHARACTER_INVALID', error.message || 'Invalid character collection.');
  }
}
function revision(value) {
  if (!Number.isSafeInteger(value) || value < 0) throw fail(400, 'CHARACTER_REVISION_INVALID', 'Read the current character revision before saving.');
  return value;
}
function input(body) {
  if (!plain(body) || Object.keys(body).some(key => !['revision', 'state'].includes(key))) throw fail(400, 'CHARACTER_INVALID', 'Use a revision and character state.');
  return { revision: revision(body.revision), state: normalize(body.state) };
}
function preserveOmitted(incoming, previous) {
  const included = new Set(incoming.items.map(row => row.id));
  const items = [...incoming.items, ...previous.items.filter(row => !included.has(row.id))];
  const activeId = incoming.activeId || previous.activeId || items[0]?.id || '';
  return normalize({ items, activeId });
}
const sameCharacter = (left, right) => isDeepStrictEqual({ ...left, id: '', updatedAt: '' }, { ...right, id: '', updatedAt: '' });

/** Browser-independent character metadata. Image bytes remain with their existing asset owners. */
export async function createCharacterStudioService({ dataDir, referenceMutation = task => task(), atomicStoreFactory = createAtomicStateStore } = {}) {
  if (typeof referenceMutation !== 'function') throw new TypeError('Use the shared reference mutation guard.');
  await mkdir(dataDir, { recursive: true });
  const path = join(dataDir, 'character-studio.json');
  let current = { revision: 0, state: { items: [], activeId: '' } }, closed = false, storageError = null, mutations = Promise.resolve();
  try {
    const info = await lstat(path);
    if (!info.isFile() || info.isSymbolicLink() || info.size > CHARACTER_COLLECTION_MAX_BYTES + 65536) throw fail(503, 'CHARACTER_STORAGE_INVALID', 'The stored character collection needs recovery; it was not replaced.');
    const saved = JSON.parse(await readFile(path, 'utf8'));
    if (!plain(saved) || saved.schemaVersion !== 1 || Object.keys(saved).some(key => !['schemaVersion', 'revision', 'state'].includes(key))) throw Error('Unsupported character storage version.');
    current = { revision: revision(saved.revision), state: normalize(saved.state) };
  } catch (error) {
    if (error.code !== 'ENOENT') storageError = fail(503, 'CHARACTER_STORAGE_INVALID', 'The stored character collection could not be read. Preserve it before recovery.');
  }
  const store = atomicStoreFactory({ path, initialState: { schemaVersion: 1, ...current } });
  const snapshot = () => clone(current);
  const open = () => { if (storageError) throw storageError; if (closed) throw fail(503, 'CHARACTER_CLOSED', 'Character storage is closing.'); };
  function enqueue(task) {
    open();
    const result = mutations.then(() => referenceMutation(task));
    mutations = result.catch(() => {});
    return result;
  }
  async function commit(state) {
    if (isDeepStrictEqual(state, current.state)) return snapshot();
    if (current.revision >= Number.MAX_SAFE_INTEGER) throw fail(409, 'CHARACTER_REVISION_LIMIT', 'Create a recovery export before editing this collection.');
    const next = { revision: current.revision + 1, state };
    if (Buffer.byteLength(JSON.stringify({ schemaVersion: 1, ...next }, null, 2)) > CHARACTER_COLLECTION_MAX_BYTES + 65536) throw fail(413, 'CHARACTER_TOO_LARGE', 'The serialized character collection exceeds its storage limit.');
    try { await store.save({ schemaVersion: 1, ...next }); await store.flush(); }
    catch { throw fail(503, 'CHARACTER_SAVE_FAILED', 'Characters were not saved to the application. Your previous saved collection is preserved.'); }
    current = next;
    return snapshot();
  }
  function expected(value) {
    if (value !== current.revision) throw fail(409, 'CHARACTER_CONFLICT', 'Characters changed in another window. Keep your local draft and reload or preserve it as a separate version.');
  }
  async function get() { open(); await mutations; return snapshot(); }
  async function save(body) {
    const incoming = input(body);
    return enqueue(async () => { expected(incoming.revision); return commit(preserveOmitted(incoming.state, current.state)); });
  }
  async function importCollection(body) {
    const incoming = input(body);
    return enqueue(async () => {
      expected(incoming.revision);
      const items = clone(current.state.items), idMappings = [];
      for (const row of incoming.state.items) {
        const existing = items.find(item => item.id === row.id);
        if (!existing) { items.push(clone(row)); idMappings.push({ from: row.id, to: row.id }); continue; }
        if (isDeepStrictEqual(existing, row)) { idMappings.push({ from: row.id, to: row.id }); continue; }
        const retained = items.find(item => sameCharacter(item, row));
        if (retained) { idMappings.push({ from: row.id, to: retained.id }); continue; }
        let id; do { id = randomUUID(); } while (items.some(item => item.id === id));
        items.push({ ...clone(row), id }); idMappings.push({ from: row.id, to: id });
      }
      const selected = idMappings.find(row => row.from === incoming.state.activeId)?.to;
      const state = normalize({ items, activeId: selected || current.state.activeId || items[0]?.id || '' });
      return { ...await commit(state), idMappings };
    });
  }
  async function referenceUsage() {
    // This may be called inside the shared reference guard. Never await a queued writer here.
    const state = clone(current.state), assetIds = new Set();
    for (const character of state.items) {
      if (character.canonicalId) assetIds.add(character.canonicalId);
      const rows = [...character.candidates, ...Object.values(character.references).filter(Boolean), ...Object.values(character.referenceHistory || {}).flat(), ...character.jobs];
      for (const row of rows) for (const key of ['assetId', 'sourceAssetId', 'canonicalId']) if (typeof row[key] === 'string' && row[key]) assetIds.add(row[key]);
    }
    return { assetIds, promptIds: new Set(), complete: !storageError };
  }
  return { get, save, importCollection, referenceUsage,
    async handle({ method, path: route, body = {} } = {}) {
      if (route !== collectionPath && route !== collectionPath + '/import') return null;
      if (route === collectionPath && ['GET', 'HEAD'].includes(method)) return { data: await get() };
      if (route === collectionPath && method === 'PUT') return { data: await save(body) };
      if (route === collectionPath + '/import' && method === 'POST') return { data: await importCollection(body) };
      throw fail(405, 'CHARACTER_METHOD_INVALID', 'Use GET, PUT or the explicit import action.');
    },
    async close() { closed = true; await mutations; await store.flush(); },
  };
}
