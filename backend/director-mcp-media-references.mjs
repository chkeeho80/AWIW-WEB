import { createHash } from 'node:crypto';
import { normalizeVideoReferenceIds, validateVideoReferenceMedia } from './comfy-video-reference-contract.mjs';
import { isVideoMediaReference } from './comfy-video-reference-sources.mjs';
import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';

const fields = [['referenceVideoSourceIds', 'video'], ['referenceAudioSourceIds', 'audio']];
const changed = () => Object.assign(new Error('The exact prepared Director media reference changed. Preserve this operation and inspect its source.'),
  { statusCode: 409, code: 'director_external_media_reference_changed' });
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

// Video's existing source owner alone resolves IDs to files. These records are
// conditioning receipts, never image approvals or a sound/continuity judgment.
export async function readDirectorMediaReferenceReceipts(environmentId, settings, readSource) {
  if (!fields.some(([field]) => Object.hasOwn(settings, field))) return [];
  const ids = normalizeVideoReferenceIds(settings, settings.mode === 'reference');
  const records = [];
  for (const [field, mediaType] of fields) for (const sourceId of ids[field]) {
    if (!isVideoMediaReference(sourceId) || typeof readSource !== 'function') throw changed();
    const value = await readSource(environmentId, sourceId);
    if (!value || value.id !== sourceId || value.environmentId !== environmentId || value.mediaType !== mediaType
      || !Buffer.isBuffer(value.buffer) || !value.buffer.length || value.size !== value.buffer.length
      || value.revision !== hash(value.buffer) || !/^[a-f0-9]{64}$/.test(value.originalRevision || '')
      || ![value.duration, value.originalDuration, value.trimStart, value.trimEnd].every(Number.isFinite)
      || value.trimStart < 0 || value.trimEnd <= value.trimStart || value.trimEnd > value.originalDuration + 1e-6
      || value.trimEnd - value.trimStart < 2 || value.trimEnd - value.trimStart > 15 + 1e-6
      || typeof value.hasAudio !== 'boolean' || mediaType === 'audio' && !value.hasAudio
      || mediaType === 'video' && (!Number.isSafeInteger(value.width) || value.width < 1
        || !Number.isSafeInteger(value.height) || value.height < 1 || value.fps !== 24)) throw changed();
    records.push({ field, sourceId, environmentId, mediaType, revision: value.revision, size: value.size,
      duration: value.duration, originalDuration: value.originalDuration, originalRevision: value.originalRevision,
      sourceRange: { start: value.trimStart, end: value.trimEnd }, range: { start: 0, end: value.duration },
      hasAudio: value.hasAudio, ...(mediaType === 'video' ? { width: value.width, height: value.height, fps: value.fps } : {}),
      ...(value.sourceInfo?.assetId ? { assetId: value.sourceInfo.assetId } : {}), origin: 'cached-media-source' });
  }
  validateVideoReferenceMedia(records.filter(row => row.mediaType === 'video'), records.filter(row => row.mediaType === 'audio'));
  return records;
}

export async function verifyDirectorMediaReferenceReceipts(snapshot, readSource) {
  const actual = await readDirectorMediaReferenceReceipts(snapshot.environmentId, snapshot.scene?.settings || {}, readSource);
  if (digest(actual) !== digest(snapshot.mediaSourceReceipts || [])) throw changed();
}
