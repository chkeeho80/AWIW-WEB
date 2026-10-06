import { randomUUID } from 'node:crypto';

export const PREVIEW_MAX_BYTES = 4 * 1024 * 1024;
export const BASE_PREVIEW_MAX_BYTES = 16 * 1024 * 1024;
const MAX_METADATA_BYTES = 16 * 1024;
const mimeByType = new Map([[1, 'image/jpeg'], [2, 'image/png']]);
const active = job => job?.status === 'running' && Boolean(job.prompt);
const baseActive = job => job?.origin === 'composer-image' && Boolean(job.prompt) && (job.status === 'running'
  || job.status === 'complete' && !job.files?.some(file => file.type === 'output' && file.kind === 'images'));
const id = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,255}$/.test(value);

function temporaryImage(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || value.type !== 'temp'
    || typeof value.filename !== 'string' || !value.filename || value.filename.length > 255
    || /[\\/\u0000-\u001f\u007f:<>|?*"]/.test(value.filename) || ['.', '..'].includes(value.filename)
    || !/\.(png|jpe?g)$/i.test(value.filename) || value.subfolder != null && typeof value.subfolder !== 'string') return null;
  const subfolder = value.subfolder || '';
  if (subfolder.length > 1024 || /^[\\/]/.test(subfolder) || /[\\\u0000-\u001f\u007f:<>|?*"]/.test(subfolder)
    || subfolder.split('/').some(part => part === '.' || part === '..')) return null;
  return { filename: value.filename, subfolder, type: 'temp' };
}

export function validComfyPreviewImage(buffer, mime, maxBytes = PREVIEW_MAX_BYTES) {
  if (!Buffer.isBuffer(buffer) || buffer.length > maxBytes) return false;
  return mime === 'image/png'
    ? buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    : mime === 'image/jpeg' && buffer.length >= 4 && buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255;
}

// ComfyUI protocol.py/server.py: event 1 carries an image-type uint32;
// event 4 carries a JSON-length uint32 and explicit prompt/node attribution.
// Events 2 (internal unencoded image) and 3 (text) are never image bytes.
export function parseComfyPreview(packet) {
  let buffer;
  if (Buffer.isBuffer(packet)) buffer = packet;
  else if (packet instanceof ArrayBuffer) buffer = Buffer.from(packet);
  else if (ArrayBuffer.isView(packet)) buffer = Buffer.from(packet.buffer, packet.byteOffset, packet.byteLength);
  else return null;
  if (buffer.length < 12 || buffer.length > PREVIEW_MAX_BYTES + MAX_METADATA_BYTES + 8) return null;
  const event = buffer.readUInt32BE(0);
  let mime, metadata = null, offset = 8;
  if (event === 1) mime = mimeByType.get(buffer.readUInt32BE(4));
  else if (event === 4) {
    const size = buffer.readUInt32BE(4);
    if (size < 2 || size > MAX_METADATA_BYTES || size > buffer.length - 12) return null;
    try { metadata = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(8, 8 + size))); } catch { return null; }
    if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)
      || !id(metadata.prompt_id) || !id(metadata.node_id)) return null;
    mime = metadata.image_type; offset += size;
  } else return null;
  if (!['image/jpeg', 'image/png'].includes(mime) || buffer.length - offset > PREVIEW_MAX_BYTES) return null;
  const bytes = buffer.subarray(offset);
  if (!validComfyPreviewImage(bytes, mime)) return null;
  return { buffer: bytes, mime, metadata };
}

// The latest frame and one brief previous revision per owned running prompt.
// Frames never enter job persistence, Activity, or the disk cache. The same
// byte/entry limits include the prior revision and bound unsolicited data.
export function createComfyPreviewStore({ getJob, clock = Date.now, minIntervalMs = 500,
  maxEntries = 8, maxBytes = 16 * 1024 * 1024, ttlMs = 120_000, previousTtlMs = 5000, baseTtlMs = 30 * 60_000 } = {}) {
  const frames = new Map(), bases = new Map();
  let canceled = new WeakSet();
  let bytes = 0, closed = false;
  const key = (environmentId, promptId) => JSON.stringify([environmentId, promptId]);
  function drop(selected) { const previous = frames.get(selected); if (previous) bytes -= previous.buffer.length + (previous.previous?.buffer.length || 0); frames.delete(selected); }
  function dropPrevious(frame) { bytes -= frame.previous?.buffer.length || 0; delete frame.previous; }
  function prune() {
    for (const [selected, frame] of frames) {
      if (clock() - frame.receivedAt > ttlMs || !active(getJob(frame.environmentId, frame.promptId)) || canceled.has(getJob(frame.environmentId, frame.promptId))) drop(selected);
      else if (frame.previous && clock() - frame.previous.receivedAt > previousTtlMs) dropPrevious(frame);
    }
    while ([...frames.values()].reduce((count, frame) => count + 1 + Boolean(frame.previous), 0) > maxEntries || bytes > maxBytes) {
      const oldest = [...frames.values()].filter(frame => frame.previous).sort((a, b) => a.previous.receivedAt - b.previous.receivedAt)[0];
      if (oldest) dropPrevious(oldest); else drop(frames.keys().next().value);
    }
    for (const [selected, base] of bases) if (clock() - base.receivedAt > baseTtlMs
      || !baseActive(getJob(base.environmentId, base.promptId)) || canceled.has(getJob(base.environmentId, base.promptId))) bases.delete(selected);
    while (bases.size > maxEntries) bases.delete(bases.keys().next().value);
  }
  function receive({ environmentId, identity, activePromptId, nodeId, packet }) {
    if (closed || !activePromptId) return false;
    const parsed = parseComfyPreview(packet); if (!parsed) return false;
    const promptId = parsed.metadata?.prompt_id || activePromptId;
    if (promptId !== activePromptId) return false;
    const job = getJob(environmentId, promptId); if (!active(job) || canceled.has(job)) return false;
    const candidates = parsed.metadata ? [parsed.metadata.node_id, parsed.metadata.display_node_id, parsed.metadata.real_node_id] : [nodeId];
    const ownedNode = candidates.find(value => typeof value === 'string' && Object.hasOwn(job.prompt, value));
    if (!ownedNode) return false;
    prune();
    const selected = key(environmentId, promptId), previous = frames.get(selected), receivedAt = clock();
    if (previous?.identity === identity && receivedAt - previous.receivedAt < minIntervalMs) return false;
    const retained = previous?.identity === identity && receivedAt - previous.receivedAt <= previousTtlMs
      ? { ...previous, previous: undefined } : null;
    drop(selected);
    // Copy only the image, releasing the full WebSocket envelope immediately.
    const frame = { environmentId, promptId, identity, nodeId: ownedNode,
      revision: randomUUID(), receivedAt, mime: parsed.mime, buffer: Buffer.from(parsed.buffer), ...(retained ? { previous: retained } : {}) };
    frames.set(selected, frame); bytes += frame.buffer.length + (retained?.buffer.length || 0); prune();
    return frames.has(selected);
  }
  function frame(environmentId, promptId, identity) {
    prune();
    const found = frames.get(key(environmentId, promptId));
    if (closed || !found || found.identity !== identity) return null;
    return found;
  }
  function descriptor(environmentId, promptId, identity) {
    const found = frame(environmentId, promptId, identity); if (!found) return null;
    return { environmentId, promptId, nodeId: found.nodeId, kind: 'sampling', revision: found.revision,
      receivedAt: new Date(found.receivedAt).toISOString(),
      url: `/api/comfy/environments/${encodeURIComponent(environmentId)}/preview?${new URLSearchParams({ promptId, revision: found.revision })}` };
  }
  function read(environmentId, promptId, identity, revision) {
    const found = frame(environmentId, promptId, identity);
    const selected = found?.revision === revision ? found : found?.previous?.revision === revision ? found.previous : null;
    return selected ? { buffer: selected.buffer, mime: selected.mime } : null;
  }
  function receiveBase({ environmentId, identity, activePromptId, nodeId, output }) {
    if (closed || !activePromptId) return false;
    const job = getJob(environmentId, activePromptId);
    if (!active(job) || !baseActive(job) || canceled.has(job)
      || job.prompt?.[nodeId]?.class_type !== 'Anythingwhatiwant_ImagePreview') return false;
    const images = output?.image_preview_images;
    if (!Array.isArray(images) || !images.length || images.length > 64) return false;
    const file = images.map(temporaryImage).find(Boolean); if (!file) return false;
    prune();
    const selected = key(environmentId, activePromptId), previous = bases.get(selected);
    if (previous?.identity === identity && previous.nodeId === nodeId && JSON.stringify(previous.file) === JSON.stringify(file)) return false;
    bases.delete(selected);
    // Retain only an owned native temp descriptor. Reading it never archives
    // the base image, changes job.files, or creates a second gallery asset.
    bases.set(selected, { environmentId, promptId: activePromptId, identity, nodeId, file,
      revision: randomUUID(), receivedAt: clock() });
    prune(); return bases.has(selected);
  }
  function base(environmentId, promptId, identity) {
    prune();
    const found = bases.get(key(environmentId, promptId));
    return !closed && found?.identity === identity ? found : null;
  }
  function baseDescriptor(environmentId, promptId, identity) {
    const found = base(environmentId, promptId, identity); if (!found) return null;
    return { environmentId, promptId, nodeId: found.nodeId, kind: 'base', revision: found.revision,
      receivedAt: new Date(found.receivedAt).toISOString(),
      url: `/api/comfy/environments/${encodeURIComponent(environmentId)}/preview?${new URLSearchParams({ promptId, revision: found.revision })}` };
  }
  function readBase(environmentId, promptId, identity, revision) {
    const found = base(environmentId, promptId, identity);
    return found?.revision === revision ? { ...found.file } : null;
  }
  return { receive, descriptor, read, receiveBase, baseDescriptor, readBase,
    cancel(environmentId, promptId) { const job = getJob(environmentId, promptId); if (job) canceled.add(job); drop(key(environmentId, promptId)); bases.delete(key(environmentId, promptId)); },
    clear(environmentId, promptId, { keepBase = false } = {}) {
      for (const [selected, value] of frames) if (value.environmentId === environmentId && (!promptId || value.promptId === promptId)) drop(selected);
      if (!keepBase) for (const [selected, value] of bases) if (value.environmentId === environmentId && (!promptId || value.promptId === promptId)) bases.delete(selected);
    },
    close() { closed = true; frames.clear(); bases.clear(); canceled = new WeakSet(); bytes = 0; } };
}
