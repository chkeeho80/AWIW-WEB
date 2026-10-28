import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import { dirname } from 'node:path';
import { plainRecoveryPath } from './comfy-recovery-storage.mjs';

const KEY = '_awiwVideoStartup', PREFIX = '{"' + KEY + '":', MAX_HEADER = 64 * 1024, MAX_FILE = 32 * 1024 * 1024;
const ID = /^[a-zA-Z0-9_-]{1,128}$/;
const PROJECT = /^[a-f0-9-]{36}$/;
const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const hash = value => createHash('sha256').update(value).digest('hex');
const unavailable = () => Object.assign(new Error('Saved video startup references could not be checked. Their original files were preserved.'),
  { statusCode: 503, code: 'video_project_startup_unavailable' });

function valid(summary) {
  return plain(summary) && Object.keys(summary).length === 8 && summary.version === 1
    && typeof summary.hasPending === 'boolean' && typeof summary.savedWork === 'boolean'
    && typeof summary.projectId === 'string' && PROJECT.test(summary.projectId)
    && typeof summary.environmentId === 'string' && ID.test(summary.environmentId)
    && Array.isArray(summary.promptReferences) && summary.promptReferences.every(item => Array.isArray(item) && item.length === 2 && item.every(value => typeof value === 'string' && ID.test(value)))
    && Array.isArray(summary.assetIds) && summary.assetIds.every(value => typeof value === 'string' && ID.test(value))
    && typeof summary.bodySha256 === 'string' && /^[a-f0-9]{64}$/.test(summary.bodySha256);
}

// The original project remains the domain document. Its small startup header
// is committed in that same atomic replacement. The body digest binds cleanup
// references to the exact saved body, without parsing its completed history.
export function encodeVideoProjectStartup(project, state) {
  const { [KEY]: previous, ...body } = project;
  void previous;
  const payload = JSON.stringify(body), summary = { version: 1, ...state, bodySha256: hash(payload) };
  const header = JSON.stringify(summary);
  const encoded = PREFIX + header + ',' + payload.slice(1);
  if (!valid(summary) || Buffer.byteLength(PREFIX + header + ',') > MAX_HEADER || Buffer.byteLength(encoded) > MAX_FILE) return payload;
  return encoded;
}

export function stripVideoProjectStartup(project) {
  const { [KEY]: previous, ...body } = project;
  void previous;
  return body;
}

// Only the bounded header is parsed. Hashing streams the remaining bytes with
// bounded buffers; this deliberately preserves startup I/O for integrity, but
// does not retain or hydrate any completed project or Director QA payload.
export async function readVideoProjectStartup(filename) {
  await plainRecoveryPath(dirname(filename));
  let handle;
  try {
    const before = await lstat(filename);
    if (!before.isFile() || before.isSymbolicLink() || before.size > MAX_FILE) throw unavailable();
    handle = await open(filename, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    const info = await handle.stat();
    if (!info.isFile() || info.ino !== before.ino || info.dev !== before.dev || info.size !== before.size || info.mtimeMs !== before.mtimeMs) throw unavailable();
    const buffer = Buffer.alloc(Math.min(MAX_HEADER, info.size));
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    const prefix = buffer.subarray(0, bytesRead).toString('utf8');
    if (!prefix.startsWith(PREFIX)) return { legacy: true, summary: null };
    let end = -1, depth = 0, quoted = false, escaped = false;
    for (let index = PREFIX.length; index < prefix.length; index++) {
      const value = prefix[index];
      if (quoted) { if (escaped) escaped = false; else if (value === '\\') escaped = true; else if (value === '"') quoted = false; }
      else if (value === '"') quoted = true;
      else if (value === '{') depth++;
      else if (value === '}' && --depth === 0) { end = index + 1; break; }
    }
    if (end === -1 || prefix[end] !== ',') return { legacy: true, summary: null };
    let summary;
    try { summary = JSON.parse(prefix.slice(PREFIX.length, end)); } catch { return { legacy: true, summary: null }; }
    if (!valid(summary)) return { legacy: true, summary: null };
    const bodyOffset = Buffer.byteLength(prefix.slice(0, end + 1));
    const digest = createHash('sha256').update('{');
    for await (const chunk of handle.createReadStream({ autoClose: false, start: bodyOffset })) digest.update(chunk);
    const after = await lstat(filename);
    if (after.isSymbolicLink() || after.ino !== info.ino || after.dev !== info.dev || after.size !== info.size || after.mtimeMs !== info.mtimeMs) throw unavailable();
    // A stale optimization header is not domain authority. Never trust its
    // cleanup references: use the owner's complete validation/recovery path.
    if (digest.digest('hex') !== summary.bodySha256) return { legacy: true, summary: null };
    return { legacy: false, summary };
  } catch { throw unavailable(); }
  finally { await handle?.close(); }
}
