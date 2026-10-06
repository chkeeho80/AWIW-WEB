import { createHash } from 'node:crypto';
import { fail } from './civitai-client.mjs';

export const UPDATE_BODY_LIMIT = 131072;
const unsupported = () => { throw fail(502, 'The cached Updates body metadata is invalid.'); };
const boolean = value => { if (typeof value !== 'boolean') unsupported(); return value; };
function date(value, nullable = true) {
  if (nullable && (value === '' || value === null || value === undefined)) return null;
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString() !== value) unsupported();
  return value;
}

// Compute identity from the owned cached body before returning a detached
// metadata DTO. List callers do not need to clone all stored article text.
export function updateBodySnapshot(item) {
  if (!item || typeof item.source !== 'string' || !Number.isInteger(item.id) || item.id < 1 || item.id > 2147483647
    || typeof item.body !== 'string' || item.body.length > UPDATE_BODY_LIMIT) unsupported();
  const bodyCached = boolean(item.bodyCached), bodyTruncated = boolean(item.bodyTruncated);
  const updatedAt = date(item.updatedAt, false), bodyUpdatedAt = date(item.bodyUpdatedAt), bodyFetchedAt = date(item.bodyFetchedAt);
  if (!bodyCached && item.body.length) unsupported();
  const revision = bodyCached ? createHash('sha256').update(JSON.stringify([
    item.source, item.id, item.body, bodyCached, updatedAt, bodyUpdatedAt, bodyFetchedAt, bodyTruncated,
  ])).digest('hex') : null;
  return { bodyCached, bodyTruncated, bodyStale: bodyCached && bodyUpdatedAt !== updatedAt,
    bodyLength: item.body.length, revision, bodyUpdatedAt, bodyFetchedAt };
}
