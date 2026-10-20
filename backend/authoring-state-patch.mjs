import { createHash } from 'node:crypto';
import { isDeepStrictEqual, types } from 'node:util';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const blocked = new Set(['__proto__', 'constructor', 'prototype']);
const plain = value => value && typeof value === 'object' && !Array.isArray(value) && !types.isProxy(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
function json(value, depth = 0, seen = new Set()) {
  if (depth > 48 || typeof value === 'string' && (!value.isWellFormed() || value.includes('\0'))) throw fail(400, 'Use bounded, valid authoring JSON values.');
  if (value === null || typeof value === 'string' || typeof value === 'boolean' || typeof value === 'number' && Number.isFinite(value)) return;
  if (!value || typeof value !== 'object' || types.isProxy(value) || seen.has(value) || !Array.isArray(value) && !plain(value)) throw fail(400, 'Use plain authoring JSON values.');
  const descriptors = Object.getOwnPropertyDescriptors(value);
  if (Reflect.ownKeys(descriptors).some(key => typeof key !== 'string' || blocked.has(key)) || Object.entries(descriptors).some(([key, field]) => field.get || field.set || !field.enumerable && !(Array.isArray(value) && key === 'length'))) throw fail(400, 'Authoring patches cannot contain prototype keys or accessors.');
  seen.add(value);
  if (Array.isArray(value) && (Object.keys(descriptors).length !== value.length + 1 || Object.keys(descriptors).some(key => key !== 'length' && !/^(?:0|[1-9]\d*)$/.test(key)))) throw fail(400, 'Use dense authoring arrays.');
  for (const [key, field] of Object.entries(descriptors)) if (!Array.isArray(value) || key !== 'length') json(field.value, depth + 1, seen);
  seen.delete(value);
}
function path(value, roots) {
  if (!Array.isArray(value) || !value.length || value.length > 48 || typeof value[0] !== 'string' || !roots.includes(value[0])
    || value.some(part => typeof part === 'number' ? !Number.isSafeInteger(part) || part < 0 : typeof part !== 'string' || !part.length || part.length > 160 || blocked.has(part) || !part.isWellFormed() || /[\0\r\n]/.test(part))) throw fail(400, 'Choose only supported authoring state paths.');
}
function parentOf(state, address) {
  let parent = state;
  for (const part of address.slice(0, -1)) {
    if (Array.isArray(parent) ? typeof part !== 'number' || part >= parent.length : !plain(parent) || typeof part !== 'string' || !Object.hasOwn(parent, part)) throw fail(400, 'An authoring patch ancestor does not exist.');
    parent = parent[part];
  }
  const key = address.at(-1);
  if (Array.isArray(parent) ? typeof key !== 'number' || key > parent.length : !plain(parent) || typeof key !== 'string') throw fail(400, 'Use a valid authoring object key or numeric array index.');
  return { parent, key };
}
function readAt(state, address) {
  const { parent, key } = parentOf(state, address);
  if (!Object.hasOwn(parent, key)) throw fail(400, 'The original authoring copy source does not exist.');
  return parent[key];
}

// Patches are an internal state-owner transport, never an MCP raw API tool.
// Copy sources always refer to the original revision snapshot (not a changing
// intermediate array), allowing large unchanged variants to remain server-local.
export function applyAuthoringStatePatches(before, patches, { roots }) {
  json(patches);
  if (!Array.isArray(patches) || patches.length > 20000) throw fail(400, 'Use a bounded authoring change set.');
  const state = structuredClone(before);
  for (const patch of patches) {
    if (!plain(patch) || Object.keys(patch).some(key => !['op', 'path', 'value', 'from'].includes(key)) || !['add', 'replace', 'remove', 'move'].includes(patch.op)) throw fail(400, 'Choose a supported authoring patch operation.');
    path(patch.path, roots);
    const hasValue = Object.hasOwn(patch, 'value'), hasFrom = Object.hasOwn(patch, 'from');
    if (patch.op === 'remove' ? hasValue || hasFrom : patch.op === 'move' ? hasValue || !hasFrom : hasValue === hasFrom) throw fail(400, 'Provide exactly the value or original copy source required by this authoring change.');
    if (hasFrom) path(patch.from, roots);
    const { parent, key } = parentOf(state, patch.path);
    if (patch.op === 'move') {
      if (!Array.isArray(parent) || JSON.stringify(patch.path.slice(0, -1)) !== JSON.stringify(patch.from.slice(0, -1))) throw fail(400, 'Reordering is limited to one existing authoring array.');
      const from = patch.from.at(-1);
      if (typeof from !== 'number' || from >= parent.length || key >= parent.length) throw fail(400, 'Choose existing authoring array positions.');
      const [value] = parent.splice(from, 1); parent.splice(key, 0, value); continue;
    }
    if (patch.op !== 'add' && !Object.hasOwn(parent, key)) throw fail(400, 'The selected authoring field or array item does not exist.');
    if (patch.op === 'remove') { if (Array.isArray(parent)) parent.splice(key, 1); else delete parent[key]; continue; }
    const value = structuredClone(hasFrom ? readAt(before, patch.from) : patch.value);
    if (patch.op === 'add' && Array.isArray(parent)) parent.splice(key, 0, value); else parent[key] = value;
  }
  return state;
}

export function assertKnownAuthoringShape(requested, normalized) {
  if (Array.isArray(requested)) { requested.forEach((value, index) => assertKnownAuthoringShape(value, normalized?.[index])); return; }
  if (!plain(requested)) return;
  for (const [key, value] of Object.entries(requested)) {
    if (!normalized || !Object.hasOwn(normalized, key)) throw fail(400, 'The authoring patch contains a field outside the native schema.');
    assertKnownAuthoringShape(value, normalized[key]);
  }
}

export function authoringDocumentChunk(value, query) {
  if (query instanceof URLSearchParams && new Set(query.keys()).size !== [...query.keys()].length) throw fail(400, 'Use each authoring document query once.');
  const fields = query instanceof URLSearchParams ? Object.fromEntries(query) : query;
  if (!plain(fields) || Object.keys(fields).some(key => !['view','offset','length','expectedDigest'].includes(key)) || fields.view !== 'mcp-chunk') throw fail(400, 'Use supported authoring document chunk fields.');
  const integer = (key, fallback, maximum) => {
    if (fields[key] === undefined) return fallback;
    if (!/^(?:0|[1-9]\d*)$/.test(String(fields[key])) || !Number.isSafeInteger(Number(fields[key])) || Number(fields[key]) > maximum) throw fail(400, 'Choose a valid authoring document offset/length.');
    return Number(fields[key]);
  };
  const offset = integer('offset', 0, 32 * 1024 * 1024), length = integer('length', 32768, 32768);
  if (!length || fields.expectedDigest !== undefined && !/^[a-f0-9]{64}$/.test(fields.expectedDigest) || offset && !fields.expectedDigest) throw fail(400, 'Bind subsequent nonempty authoring chunks to the original document digest.');
  const content = JSON.stringify(value), documentDigest = createHash('sha256').update(content).digest('hex');
  if (fields.expectedDigest !== undefined && fields.expectedDigest !== documentDigest) throw fail(409, 'The authoring run changed. Restart from offset zero.');
  if (offset > content.length) throw fail(400, 'The authoring document offset is beyond its end.');
  const end = Math.min(content.length, offset + length);
  return { documentDigest, offset, nextOffset: end < content.length ? end : null, totalCharacters: content.length, text: content.slice(offset, end) };
}

export function createAuthoringStatePatches(before, after) {
  const patches = [], copies = new Map();
  const serialized = value => JSON.stringify(value);
  const hash = value => createHash('sha256').update(serialized(value)).digest('hex');
  function index(value, address = []) {
    if (value && typeof value === 'object') for (const [key, child] of Object.entries(value)) index(child, [...address, Array.isArray(value) ? Number(key) : key]);
    const content = serialized(value);
    if (address.length && content?.length >= 16384) { const digest = hash(value); if (!copies.has(digest)) copies.set(digest, address); }
  }
  index(before);
  function set(op, address, value) {
    const from = serialized(value)?.length >= 16384 ? copies.get(hash(value)) : null;
    if (from && isDeepStrictEqual(readAt(before, from), value)) { patches.push({ op, path: address, from }); return true; }
    return false;
  }
  const keyOf = value => plain(value) && typeof value.id === 'string' ? `${value.type || ''}:${value.id}` : typeof value === 'string' ? value : null;
  function add(address, value) {
    if (set('add', address, value)) return;
    if (plain(value)) { patches.push({ op: 'add', path: address, value: {} }); for (const [key, item] of Object.entries(value)) add([...address, key], item); }
    else if (Array.isArray(value)) { patches.push({ op: 'add', path: address, value: [] }); value.forEach((item, index) => add([...address, index], item)); }
    else patches.push({ op: 'add', path: address, value });
  }
  function diff(old, next, address) {
    if (isDeepStrictEqual(old, next)) return;
    if (set('replace', address, next)) return;
    if (Array.isArray(old) && Array.isArray(next)) {
      const oldKeys = old.map(keyOf), nextKeys = next.map(keyOf), keyed = [...oldKeys, ...nextKeys].every(key => key !== null) && new Set(oldKeys).size === oldKeys.length && new Set(nextKeys).size === nextKeys.length;
      if (keyed) {
        const aligned = [...old], keys = [...oldKeys];
        for (let at = keys.length - 1; at >= 0; at--) if (!nextKeys.includes(keys[at])) { patches.push({ op: 'remove', path: [...address, at] }); keys.splice(at, 1); aligned.splice(at, 1); }
        next.forEach((item, at) => {
          let from = keys.indexOf(nextKeys[at]);
          if (from < 0) { add([...address, at], item); keys.splice(at, 0, nextKeys[at]); aligned.splice(at, 0, item); return; }
          if (from !== at) { patches.push({ op: 'move', path: [...address, at], from: [...address, from] }); const [key] = keys.splice(from, 1), [prior] = aligned.splice(from, 1); keys.splice(at, 0, key); aligned.splice(at, 0, prior); }
          diff(aligned[at], item, [...address, at]);
        });
      } else {
        for (let at = 0; at < Math.min(old.length, next.length); at++) diff(old[at], next[at], [...address, at]);
        for (let at = old.length - 1; at >= next.length; at--) patches.push({ op: 'remove', path: [...address, at] });
        for (let at = old.length; at < next.length; at++) add([...address, at], next[at]);
      }
    } else if (plain(old) && plain(next)) {
      for (const key of Object.keys(old)) if (!Object.hasOwn(next, key)) patches.push({ op: 'remove', path: [...address, key] });
      for (const [key, value] of Object.entries(next)) Object.hasOwn(old, key) ? diff(old[key], value, [...address, key]) : add([...address, key], value);
    } else patches.push({ op: 'replace', path: address, value: next });
  }
  diff(before, after, []);
  return patches;
}
