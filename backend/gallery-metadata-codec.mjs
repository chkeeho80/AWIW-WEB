import { constants, zstdCompressSync, zstdDecompressSync } from 'node:zlib';
import { isObject as object } from './plain-values.mjs';
import { parseGenerationJson } from './gallery-metadata.mjs';

const MARKER = '__awiwGalleryMetadata';
// This storage version is independent of gallery metadata reader revisions.
const GRAPH_RAW_KEYS = { workflow: 'workflow', promptGraph: 'prompt' };
// The raw text (ComfyUI graphs, mostly) is nearly all of a record and SQLite never looks into it, so it is stored packed.
const RAW_MIN_LENGTH = 1024;
const PACKING = { params: { [constants.ZSTD_c_compressionLevel]: 9, [constants.ZSTD_c_checksumFlag]: 1 } };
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
  const compact = { ...metadata };
  for (const key of Object.keys(graphs)) compact[key] = null;
  const rawText = object(metadata.raw) ? JSON.stringify(metadata.raw) : '';
  if (rawText.length > RAW_MIN_LENGTH) {
    compact.raw = null;
    compact[MARKER] = { version: 2, graphs, raw: zstdCompressSync(rawText, PACKING).toString('base64') };
  } else if (Object.keys(graphs).length) compact[MARKER] = { version: 1, graphs };
  else return plain;
  const encoded = JSON.stringify(compact);
  return Buffer.byteLength(encoded, 'utf8') < Buffer.byteLength(plain, 'utf8') ? encoded : plain;
}

function unpackRaw(metadata, { graphs, raw, ...rest }) {
  if (Object.keys(rest).length !== 1 || !object(graphs) || typeof raw !== 'string' || metadata.raw !== null) return null;
  try { return JSON.parse(zstdDecompressSync(Buffer.from(raw, 'base64')).toString('utf8')); } catch { return null; }
}

export function decodeGalleryMetadata(text, fallback = null) {
  let metadata;
  try { metadata = JSON.parse(text); } catch { return fallback; }
  if (!object(metadata) || !Object.hasOwn(metadata, MARKER)) return metadata;

  let marker = metadata[MARKER];
  if (object(marker) && marker.version === 2) {
    const raw = unpackRaw(metadata, marker);
    if (!object(raw)) return fallback;
    metadata.raw = raw;
    if (!Object.keys(marker.graphs).length) { delete metadata[MARKER]; return metadata; }
    marker = { version: 1, graphs: marker.graphs };
  }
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
