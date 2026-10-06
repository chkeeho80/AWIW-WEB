import { parseGenerationJson } from './gallery-metadata.mjs';

const MARKER = '__awiwGalleryMetadata';
// This storage version is independent of gallery metadata reader revisions.
const GRAPH_RAW_KEYS = { workflow: 'workflow', promptGraph: 'prompt' };
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const validGraph = (key, value) => object(value) && (key !== 'workflow' || Array.isArray(value.nodes));

function rawGraphKeys(raw) {
  const keys = {};
  if (object(raw)) for (const key of Object.keys(raw)) {
    const folded = key.toLowerCase();
    if (folded === 'workflow' || folded === 'prompt') keys[folded] = key;
  }
  return keys;
}

// Keep fields used by SQLite's JSON queries in place. Only parsed graphs with
// an identical raw source can become references; raw data is never rewritten.
// The service persists this text and its metadata summary flags atomically.
export function encodeGalleryMetadata(metadata) {
  const plain = JSON.stringify(metadata) ?? 'null';
  if (!object(metadata)) return plain;

  if (Object.hasOwn(metadata, MARKER)) {
    // Normalized generation metadata does not emit this key, but escape a
    // collision losslessly. Its original position and value survive decoding.
    const serialized = JSON.parse(plain);
    if (!object(serialized) || !Object.hasOwn(serialized, MARKER)) return plain;
    serialized[MARKER] = { version: 1, graphs: {}, escaped: serialized[MARKER] };
    return JSON.stringify(serialized);
  }

  const rawKeys = rawGraphKeys(metadata.raw), graphs = {};
  for (const [key, rawType] of Object.entries(GRAPH_RAW_KEYS)) {
    if (!Object.hasOwn(metadata, key) || !validGraph(key, metadata[key])) continue;
    const rawKey = rawKeys[rawType];
    if (rawKey === undefined) continue;
    const parsed = parseGenerationJson(metadata.raw[rawKey]);
    if (validGraph(key, parsed) && JSON.stringify(parsed) === JSON.stringify(metadata[key])) graphs[key] = rawKey;
  }
  if (!Object.keys(graphs).length) return plain;

  const compact = { ...metadata };
  for (const key of Object.keys(graphs)) compact[key] = null;
  compact[MARKER] = { version: 1, graphs };
  const encoded = JSON.stringify(compact);
  return Buffer.byteLength(encoded, 'utf8') < Buffer.byteLength(plain, 'utf8') ? encoded : plain;
}

export function decodeGalleryMetadata(text, fallback = null) {
  let metadata;
  try { metadata = JSON.parse(text); } catch { return fallback; }
  if (!object(metadata) || !Object.hasOwn(metadata, MARKER)) return metadata;

  const marker = metadata[MARKER];
  if (!object(marker) || marker.version !== 1 || !object(marker.graphs)) return fallback;
  const references = Object.entries(marker.graphs);
  const escaped = Object.hasOwn(marker, 'escaped');
  const allowed = escaped ? ['version', 'graphs', 'escaped'] : ['version', 'graphs'];
  if (Object.keys(marker).some(key => !allowed.includes(key))) return fallback;
  if (escaped) {
    if (references.length) return fallback;
    return { ...metadata, [MARKER]: marker.escaped };
  }
  if (!references.length || references.length > 2 || !object(metadata.raw)) return fallback;

  const rawKeys = rawGraphKeys(metadata.raw), restored = {};
  for (const [key, rawKey] of references) {
    if (!Object.hasOwn(GRAPH_RAW_KEYS, key) || typeof rawKey !== 'string' || rawKeys[GRAPH_RAW_KEYS[key]] !== rawKey ||
        !Object.hasOwn(metadata, key) || metadata[key] !== null || !Object.hasOwn(metadata.raw, rawKey)) return fallback;
    const graph = parseGenerationJson(metadata.raw[rawKey]);
    if (!validGraph(key, graph)) return fallback;
    restored[key] = graph;
  }

  const result = { ...metadata };
  for (const [key, graph] of Object.entries(restored)) result[key] = graph;
  delete result[MARKER];
  return result;
}
