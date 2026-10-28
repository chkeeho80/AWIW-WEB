import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import { dirname, isAbsolute, resolve } from 'node:path';

const MAX_PREFIX_BYTES = 1024;
const ownerName = value => typeof value === 'string' && /^[a-z][a-z0-9-]{0,47}$/.test(value);
const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const unavailable = () => Object.assign(new Error('Saved work startup state could not be checked. Its original files were preserved.'),
  { statusCode: 503, code: 'workspace_startup_state_unavailable' });

export function startupStateMatches(value, owner) {
  return plain(value) && value.version === 1 && value.owner === owner && typeof value.hasPending === 'boolean'
    && Object.keys(value).every(key => ['version', 'owner', 'hasPending'].includes(key));
}

// This header is published with the existing owner's atomic document, never in
// a separate status file. It is a startup hint, not evidence, authorization or
// a replacement for the owner's full validation when the work is opened.
export function withStartupState(owner, state, hasPending) {
  if (!ownerName(owner) || !plain(state) || typeof hasPending !== 'boolean') throw new TypeError('Provide an owner, saved state and pending flag.');
  const { _awiwStartup: previous, ...payload } = state;
  void previous;
  return { _awiwStartup: { version: 1, owner, hasPending }, ...payload };
}

// Unknown/legacy headers require the normal owner recovery once. A known idle
// header allows completed details to remain unread until first use. Reading a
// header does not certify the rest of a saved document or start any operation.
export async function readStartupState(filename, owner) {
  if (!isAbsolute(filename || '') || !ownerName(owner)) throw new TypeError('Provide an absolute saved state file and its owner.');
  let before;
  try {
    for (let parent = dirname(resolve(filename)); ; parent = dirname(parent)) {
      const directory = await lstat(parent);
      if (!directory.isDirectory() || directory.isSymbolicLink()) throw unavailable();
      if (dirname(parent) === parent) break;
    }
    before = await lstat(filename);
  }
  catch (error) { if (error.code === 'ENOENT') return { hasPending: false, legacy: false, missing: true }; throw unavailable(); }
  if (!before.isFile() || before.isSymbolicLink()) throw unavailable();
  let handle;
  try {
    handle = await open(resolve(filename), constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    const info = await handle.stat();
    if (!info.isFile() || info.dev !== before.dev || info.ino !== before.ino || info.size !== before.size || info.mtimeMs !== before.mtimeMs) throw unavailable();
    const buffer = Buffer.alloc(Math.min(MAX_PREFIX_BYTES, info.size));
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    const after = await lstat(filename);
    if (after.isSymbolicLink() || after.dev !== info.dev || after.ino !== info.ino || after.size !== info.size || after.mtimeMs !== info.mtimeMs) throw unavailable();
    const prefix = buffer.subarray(0, bytesRead).toString('utf8');
    const match = /^\s*\{\s*"_awiwStartup"\s*:\s*(\{[^{}]*\})\s*(?:,|\})/.exec(prefix);
    if (match) {
      let value;
      try { value = JSON.parse(match[1]); } catch { /* Unknown headers use owner recovery. */ }
      const fieldCount = (match[1].match(/"(?:version|owner|hasPending)"\s*:/g) || []).length;
      if (fieldCount === 3 && startupStateMatches(value, owner)) return { hasPending: value.hasPending, legacy: false, missing: false };
    }
    return { hasPending: true, legacy: true, missing: false };
  } catch { throw unavailable(); }
  finally { await handle?.close(); }
}
