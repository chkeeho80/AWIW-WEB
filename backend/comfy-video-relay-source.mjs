import { createHash } from 'node:crypto';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode, code: 'director_relay_source_invalid' });
const check = signal => { if (signal?.aborted) throw signal.reason ?? Object.assign(Error('Relay history preparation canceled.'), { name: 'AbortError' }); };
const stamp = info => [info.dev, info.ino, info.size, info.mtimeMs, info.ctimeMs].join(':');

// Resolve only an owned recorded take through the same media reader as QA and
// film assembly. No path, URL or arbitrary Comfy input is accepted from a client.
export function createComfyVideoRelaySource({ media, getEnvironment, request, maxBytes = 512 * 1024 ** 2 }) {
  return async function prepareRelayHistory(executionEnvironmentId, ownerEnvironmentId, value, { endSeconds, startSeconds = 0, signal } = {}) {
    check(signal);
    if (!Number.isFinite(endSeconds) || !Number.isFinite(startSeconds) || startSeconds < 0 || endSeconds <= startSeconds) throw fail(400, 'Choose the preceding displayed video interval.');
    const input = { ...value, signal }, info = await media.probe(ownerEnvironmentId, input);
    check(signal);
    if (!Number.isFinite(info.fps) || !Number.isFinite(info.duration) || Math.abs(info.fps - 24) > 1e-6 || endSeconds > info.duration + 1e-6) throw fail(409, 'Relay history needs the selected 24fps take within its actual saved length.');
    // Displayed QA includes frame starts strictly before trimEnd. Its last
    // visible index is ceil(trimEnd * fps - 1e-7) - 1, so Relay uses the same
    // exclusive end even when a trim ends partway through that final frame.
    const availableFrames = Math.floor((info.duration - 1 / 24) * 24 + 1e-7) + 1;
    const endFrame = Math.min(Math.ceil(endSeconds * 24 - 1e-7), availableFrames), startFrame = Math.ceil(startSeconds * 24 - 1e-7);
    if (endFrame - startFrame < 18) throw fail(409, 'The displayed preceding take needs at least 18 frames of history.');
    const opened = await media.openSource(ownerEnvironmentId, { ...input, sourceRevision: info.revision });
    let bytes;
    try {
      const before = await opened.handle.stat();
      if (!before.isFile() || before.size < 1 || before.size > maxBytes) throw fail(413, 'The selected Relay history video exceeds the upload limit.');
      bytes = await opened.handle.readFile();
      check(signal);
      if (bytes.length !== before.size || stamp(before) !== stamp(await opened.handle.stat())) throw fail(409, 'The accepted video changed while preparing its history.');
    } finally { await opened.handle.close(); }
    const current = await media.probe(ownerEnvironmentId, { ...input, sourceRevision: info.revision });
    check(signal);
    if (current.revision !== info.revision) throw fail(409, 'The selected take changed before its history was uploaded.');
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const extension = /\.(mp4|webm|mov)$/i.exec(opened.filename || '')?.[1]?.toLowerCase();
    if (!extension) throw fail(409, 'Choose a saved MP4, WebM or MOV take for Relay history.');
    const formData = new FormData();
    formData.set('image', new Blob([bytes], { type: opened.mimeType || opened.mime || 'video/mp4' }), `accepted_${sha256}.${extension}`);
    formData.set('type', 'input'); formData.set('subfolder', 'awiw_relay_history'); formData.set('overwrite', 'true');
    const uploaded = await request(getEnvironment(executionEnvironmentId), 'upload/image', { method: 'POST', formData, uploadKind: 'relay-video', signal });
    check(signal);
    if (uploaded?.subfolder !== 'awiw_relay_history' || uploaded.type !== 'input' || !/^[a-zA-Z0-9_-]{1,128}\.(mp4|webm|mov)$/.test(uploaded.name || '')) throw fail(502, 'ComfyUI did not confirm the accepted history video upload.');
    const source = value.source || { kind: 'job', promptId: value.promptId, fileIndex: value.fileIndex };
    return { video: `${uploaded.subfolder}/${uploaded.name}`, endFrame, sha256,
      sourceId: source.kind === 'job' ? `job:${source.environmentId || ownerEnvironmentId}:${source.promptId}:${source.fileIndex}` : `asset:${source.assetId}` };
  };
}
