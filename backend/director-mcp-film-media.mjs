import { createHash } from 'node:crypto';
import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';
import { DIRECTOR_EVIDENCE_TIME_PRECISION, normalizeDirectorEvidenceRange } from './director-mcp-evidence.mjs';
import { normalizeDirectorFilmAudio } from './director-mcp-film-audio.mjs';
import { audioCuesMixPlan } from './comfy-video-audio-cues.mjs';
import { compareDirectorFilmVisualFiles, DIRECTOR_FILM_VISUAL_IDENTITY_LIMITS, DIRECTOR_FILM_VISUAL_IDENTITY_METHOD } from './director-mcp-film-visual-identity.mjs';
import { directorTimingRun, directorTimingLinks } from './director-timing.mjs';
import { directorFilmNativeDeliveryDelta, DIRECTOR_NATIVE_DELIVERY_SCOPE } from './director-mcp-film-progressive-visual-reuse.mjs';
import { normalizeVideoColorTransform } from './comfy-video-color-transform.mjs';

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/;
const SHA = /^[a-f0-9]{64}$/;
const copy = value => structuredClone(value);
const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const fail = (statusCode, message, code = 'director_film_media_invalid') => Object.assign(Error(message), { statusCode, code });
const exact = (value, allowed) => plain(value) && Object.keys(value).every(key => allowed.includes(key));
const finite = value => typeof value === 'number' && Number.isFinite(value);
const identity = value => typeof value === 'string' && ID.test(value);
const hash = value => typeof value === 'string' && SHA.test(value);
const supportedFormats = new Set(['mp4', 'webm', 'avi']);
const sharedAudio = value => value === undefined ? undefined : { schemaVersion: 1, original: copy(value.original),
  cues: value.cues.map(cue => Object.fromEntries(['cueId', 'source', 'sourceRevision', 'sourceIn', 'sourceOut', 'timelineStart', 'gainDb', 'fadeIn', 'fadeOut'].map(key => [key, copy(cue[key])]))) };

function source(value, environmentId) {
  if (exact(value, ['kind', 'assetId']) && value.kind === 'asset' && identity(value.assetId)) return copy(value);
  if (!exact(value, ['kind', 'environmentId', 'promptId', 'fileIndex']) || value.kind !== 'job' || !identity(value.promptId)
    || !Number.isSafeInteger(value.fileIndex) || value.fileIndex < 0 || value.fileIndex > 4096
    || value.environmentId !== undefined && value.environmentId !== environmentId)
    throw fail(400, 'Choose an exact owned native video or saved video asset; paths and URLs are not accepted.');
  return { ...copy(value), environmentId };
}
function snapshotInput(value) {
  if (!exact(value, ['schemaVersion', 'projectId', 'environmentId', 'renderPlanFingerprint', 'reviewCriteriaFingerprint', 'clips', 'options', 'audioMix'])
    || value.schemaVersion !== 1 || !identity(value.projectId) || !identity(value.environmentId) || !hash(value.renderPlanFingerprint)
    || value.reviewCriteriaFingerprint !== undefined && !hash(value.reviewCriteriaFingerprint)
    || !Array.isArray(value.clips) || value.clips.length < 1 || value.clips.length > 96
    || !exact(value.options, ['format', 'width', 'height', 'fps']) || !supportedFormats.has(value.options.format))
    throw fail(400, 'Use the exact external Film render snapshot with 1–96 sequential cut placements.');
  const ids = new Set();
  for (const clip of value.clips) {
    if (!exact(clip, ['placementId', 'shotId', 'candidateOperationId', 'source', 'sourceRevision', 'sourceIn', 'sourceOut', 'timelineStart', 'colorTransform'])
      || !identity(clip.placementId) || ids.has(clip.placementId) || !identity(clip.shotId) || !UUID.test(clip.candidateOperationId || '')
      || !hash(clip.sourceRevision) || !finite(clip.sourceIn) || !finite(clip.sourceOut) || clip.sourceIn < 0 || clip.sourceOut <= clip.sourceIn
      || clip.timelineStart !== undefined && (!finite(clip.timelineStart) || clip.timelineStart < 0))
      throw fail(400, 'Pin each distinct Film placement to its exact candidate, source revision and nonempty source range.');
    source(clip.source, value.environmentId); normalizeVideoColorTransform(clip.colorTransform); ids.add(clip.placementId);
  }
  const audioMix = normalizeDirectorFilmAudio(value.audioMix);
  return { ...copy(value), ...(audioMix === undefined ? {} : { audioMix }) };
}
function mediaMeasurement(value) {
  if (!plain(value) || !hash(value.revision) || !finite(value.duration) || value.duration <= 0 || value.duration > 14400
    || !Number.isSafeInteger(value.width) || !Number.isSafeInteger(value.height) || value.width < 1 || value.height < 1
    || value.width * value.height > 16777216 || !finite(value.fps) || value.fps <= 0 || value.fps > 240 || typeof value.hasAudio !== 'boolean')
    throw fail(502, 'The shared media owner did not return an exact measured video revision.');
  return Object.fromEntries(['revision', 'width', 'height', 'fps', 'duration', 'hasAudio'].map(key => [key, value[key]]));
}
function compiledInput(snapshot, value) {
  if (!exact(value, ['schemaVersion', 'snapshotFingerprint', 'assemblyKey', 'clips', 'timeMap', 'outputOptions', 'measurement', 'audioMix', 'audioTimeMap', 'compiledFingerprint'])
    || value.schemaVersion !== 1 || value.snapshotFingerprint !== digest(snapshot) || !hash(value.assemblyKey) || !hash(value.compiledFingerprint))
    throw fail(409, 'The retained Film render compilation does not match this snapshot.', 'director_film_render_changed');
  const { compiledFingerprint, ...body } = value;
  if (compiledFingerprint !== digest(body)) throw fail(409, 'The retained Film render compilation changed.', 'director_film_render_changed');
  return copy(value);
}

// Director owns candidate authorization and durable operations. This closure
// reuses one shared media owner; it never chooses takes or mutates Video children.
export function createDirectorMcpFilmMedia({ media, sources, compareVisualFiles = compareDirectorFilmVisualFiles }) {
  if (!['probe', 'frame', 'assemblyKey', 'export', 'get', 'saveFilm'].every(name => typeof media?.[name] === 'function'))
    throw new TypeError('External Film media needs the existing private media owner.');
  const active = new Map(), deriving = new Map(), derivations = new Map(); let closed = false, closing;
  const open = () => { if (closed) throw fail(503, 'External Film media is closing.'); };

  const probeCandidate = (environmentId, value) => directorTimingRun('media-probe', {}, () => probeCandidateInner(environmentId, value));
  async function probeCandidateInner(environmentId, value) {
    open();
    if (!identity(environmentId) || !exact(value, ['source', 'sourceRevision', 'signal'])
      || value.sourceRevision !== undefined && !hash(value.sourceRevision)) throw fail(400, 'Use the exact Film source and optional pinned revision.');
    const selected = source(value.source, environmentId);
    const measured = mediaMeasurement(await media.probe(environmentId, { source: selected,
      ...(value.sourceRevision ? { sourceRevision: value.sourceRevision } : {}), ...(value.signal ? { signal: value.signal } : {}) }));
    if (value.sourceRevision && measured.revision !== value.sourceRevision)
      throw fail(409, 'The Film source changed. Preserve the prior evidence and inspect its current revision.', 'director_film_source_changed');
    return { source: selected, ...measured, sourceRevision: measured.revision, method: 'shared-video-ffprobe-v1', completed: false, reviewStatus: 'not-evaluated' };
  }
  const probeAudio = (environmentId, value) => directorTimingRun('media-probe', {}, () => probeAudioInner(environmentId, value));
  async function probeAudioInner(environmentId, value) {
    open();
    if (!identity(environmentId) || !exact(value, ['source', 'sourceRevision', 'signal']) || value.sourceRevision !== undefined && !hash(value.sourceRevision)
      || !exact(value.source, ['kind', 'assetId']) || !['asset', 'video-audio'].includes(value.source.kind) || !identity(value.source.assetId))
      throw fail(400, 'Pin an exact registered audio asset revision. Paths and URLs are not accepted.');
    if (typeof media.probeAudio !== 'function') throw fail(503, 'Registered Film audio inspection is unavailable.', 'director_film_audio_unavailable');
    const measured = await media.probeAudio(environmentId, value);
    if (!plain(measured) || !hash(measured.revision) || value.sourceRevision !== undefined && measured.revision !== value.sourceRevision || !finite(measured.duration) || measured.duration <= 0 || measured.duration > 3600
      || !Number.isInteger(measured.sampleRate) || measured.sampleRate < 8000 || measured.sampleRate > 192000
      || !Number.isInteger(measured.channels) || measured.channels < 1 || measured.channels > 8)
      throw fail(409, 'The registered audio changed or could not be measured exactly.', 'director_film_source_changed');
    return { source: copy(value.source), sourceRevision: measured.revision, revision: measured.revision, duration: measured.duration,
      sampleRate: measured.sampleRate, channels: measured.channels, startTime: finite(measured.startTime) ? measured.startTime : null,
      sourceClock: 'decoded-audio-first-sample', method: 'shared-audio-ffprobe-v1', completed: false, reviewStatus: 'not-evaluated' };
  }
  const measureAudio = (environmentId, value) => directorTimingRun('media-measure', {}, () => measureAudioInner(environmentId, value));
  async function measureAudioInner(environmentId, value) {
    open();
    if (!exact(value, ['source', 'sourceRevision', 'range', 'signal']) || !hash(value.sourceRevision)) throw fail(400, 'Use exact pinned audio and an optional measured range.');
    await probeAudio(environmentId, { source: value.source, sourceRevision: value.sourceRevision, ...(value.signal ? { signal: value.signal } : {}) });
    if (typeof media.measureAudio !== 'function') throw fail(503, 'Film audio signal measurement is unavailable.', 'director_film_audio_unavailable');
    return { ...await media.measureAudio(environmentId, value), completed: false, reviewStatus: 'not-evaluated' };
  }
  const frameCandidate = (environmentId, value) => directorTimingRun('evidence-read', {}, () => frameCandidateInner(environmentId, value));
  async function frameCandidateInner(environmentId, value) {
    if (!exact(value, ['source', 'sourceRevision', 'time', 'signal']) || !hash(value.sourceRevision) || !finite(value.time) || value.time < 0)
      throw fail(400, 'Request an exact source revision and frame timestamp.');
    const measured = await probeCandidate(environmentId, value.source ? { source: value.source, sourceRevision: value.sourceRevision, signal: value.signal } : value);
    if (value.time > measured.duration) throw fail(400, 'The evidence frame lies outside the measured video.');
    const frame = await media.frame(environmentId, { source: measured.source, sourceRevision: value.sourceRevision, time: value.time,
      ...(value.signal ? { signal: value.signal } : {}) });
    if (!plain(frame) || typeof frame.dataUrl !== 'string' || !frame.dataUrl.startsWith('data:image/png;base64,') || frame.dataUrl.length > 24 * 1024 * 1024
      || !finite(frame.time) || frame.time < 0 || frame.time > measured.duration || !Number.isSafeInteger(frame.width) || frame.width < 1
      || !Number.isSafeInteger(frame.height) || frame.height < 1 || Math.max(frame.width, frame.height) > 2048)
      throw fail(502, 'The shared media owner did not return a bounded exact PNG frame.');
    const bytes = Buffer.from(frame.dataUrl.slice('data:image/png;base64,'.length), 'base64');
    if (bytes.length < 8 || !bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) throw fail(502, 'The shared frame is not PNG evidence.');
    return { source: measured.source, sourceRevision: measured.revision, requestedTime: value.time, time: frame.time,
      width: frame.width, height: frame.height, dataUrl: frame.dataUrl, imageSha256: createHash('sha256').update(bytes).digest('hex'),
      method: 'shared-video-frame-v1', mediaType: 'image', completed: false, reviewStatus: 'not-evaluated' };
  }
  const compileRender = (input, options) => directorTimingRun('render-compile', {}, () => compileRenderInner(input, options));
  async function compileRenderInner(input, { signal } = {}) {
    open(); const snapshot = snapshotInput(input), probes = [];
    directorTimingLinks({ projectId: snapshot.projectId });
    for (const clip of snapshot.clips) {
      const info = await probeCandidate(snapshot.environmentId, { source: clip.source, sourceRevision: clip.sourceRevision, ...(signal ? { signal } : {}) });
      if (clip.sourceOut > info.duration || clip.sourceOut - clip.sourceIn < 1 / 240)
        throw fail(400, 'The Film source range must stay strictly inside the measured original video.', 'director_film_trim_out_of_range');
      probes.push(info);
    }
    const first = probes[0], options = snapshot.options;
    const outputOptions = { format: options.format, width: options.width ?? Math.min(4096, Math.ceil(first.width / 2) * 2),
      height: options.height ?? Math.min(4096, Math.ceil(first.height / 2) * 2), fps: options.fps ?? Math.min(60, first.fps) };
    if (!['width', 'height'].every(name => Number.isSafeInteger(outputOptions[name]) && outputOptions[name] >= 64 && outputOptions[name] <= 4096 && outputOptions[name] % 2 === 0)
      || outputOptions.width * outputOptions.height > 8388608 || !finite(outputOptions.fps) || outputOptions.fps < 1 || outputOptions.fps > 60)
      throw fail(400, 'Use the shared Film export canvas limits and 1–60 FPS.');
    let frameStart = 0;
    const clips = [], timeMap = snapshot.clips.map((clip, index) => {
      const timelineStart = frameStart / outputOptions.fps;
      if (clip.timelineStart !== undefined && Math.abs(clip.timelineStart - timelineStart) > 1e-7)
        throw fail(400, 'The current Film renderer supports contiguous sequential cuts; gaps and overlaps need another explicit plan.', 'director_film_placement_unsupported');
      const frameCount = Math.max(1, Math.round((clip.sourceOut - clip.sourceIn) * outputOptions.fps));
      const sourceRef = probes[index].source;
      const colorTransform = normalizeVideoColorTransform(clip.colorTransform);
      clips.push({ source: sourceRef, sourceRevision: clip.sourceRevision, trimStart: clip.sourceIn, trimEnd: clip.sourceOut, sceneId: clip.shotId, timelineId: clip.placementId,
        ...(colorTransform ? { colorTransform } : {}) });
      const mapped = { placementId: clip.placementId, shotId: clip.shotId, candidateOperationId: clip.candidateOperationId,
        source: sourceRef, sourceRevision: clip.sourceRevision, sourceIn: clip.sourceIn, sourceOut: clip.sourceOut,
        frameStart, frameCount, timelineStart, timelineEnd: (frameStart + frameCount) / outputOptions.fps,
        ...(colorTransform ? { colorTransform } : {}) };
      frameStart += frameCount; return mapped;
    });
    if (frameStart / outputOptions.fps > 3600) throw fail(413, 'The shared Film export is limited to one hour.');
    let audioMix, audioTimeMap;
    if (snapshot.audioMix !== undefined) {
      audioMix = sharedAudio(snapshot.audioMix);
      const audioSources = [];
      for (const cue of audioMix.cues) audioSources.push(await probeAudio(snapshot.environmentId, { source: cue.source, sourceRevision: cue.sourceRevision, ...(signal ? { signal } : {}) }));
      audioTimeMap = audioCuesMixPlan(audioMix, { audioSources, videoDuration: frameStart / outputOptions.fps,
        originalHasAudio: probes.some(item => item.hasAudio) }).timeMap;
    }
    const assemblyKey = await media.assemblyKey(snapshot.environmentId, { clips, ...outputOptions, ...(audioMix ? { audioMix } : {}) });
    if (!hash(assemblyKey)) throw fail(502, 'The shared media owner did not confirm an exact assembly key.');
    const body = { schemaVersion: 1, snapshotFingerprint: digest(snapshot), assemblyKey, clips, timeMap, outputOptions,
      measurement: { duration: frameStart / outputOptions.fps, width: outputOptions.width, height: outputOptions.height, fps: outputOptions.fps },
      ...(audioMix ? { audioMix, audioTimeMap } : {}) };
    return { ...body, compiledFingerprint: digest(body) };
  }
  function owned(operation) {
    if (!plain(operation) || !UUID.test(operation.id || '')) throw fail(400, 'Use the exact retained Film render operation.');
    const snapshot = snapshotInput(operation.snapshot), compiled = compiledInput(snapshot, operation.compiled);
    if (operation.projectId !== undefined && operation.projectId !== snapshot.projectId
      || operation.snapshotFingerprint !== undefined && operation.snapshotFingerprint !== compiled.snapshotFingerprint)
      throw fail(409, 'This Film operation belongs to another render snapshot.', 'director_film_render_changed');
    const fingerprint = digest({ domain: 'director-external-film-render-v1', workId: snapshot.projectId, operationId: operation.id, compiledFingerprint: compiled.compiledFingerprint });
    const entry = active.get(operation.id);
    if (entry && entry.fingerprint !== fingerprint) throw fail(409, 'This render operation ID belongs to different input.', 'director_film_render_changed');
    const receipt = { workId: snapshot.projectId, operationId: operation.id, environmentId: snapshot.environmentId, exportId: operation.id,
      renderPlanFingerprint: snapshot.renderPlanFingerprint, assemblyKey: compiled.assemblyKey, compiledFingerprint: compiled.compiledFingerprint,
      timeMap: copy(compiled.timeMap), ...(compiled.audioMix ? { audioTimeMap: copy(compiled.audioTimeMap), audioMixFingerprint: digest(snapshot.audioMix) } : {}) };
    if (operation.receipt && ['workId', 'operationId', 'environmentId', 'exportId', 'renderPlanFingerprint', 'assemblyKey', 'compiledFingerprint']
      .some(name => operation.receipt[name] !== undefined && operation.receipt[name] !== receipt[name])) throw fail(409, 'The retained Film render receipt changed.', 'director_film_render_changed');
    return { snapshot, compiled, fingerprint, receipt, entry };
  }
  function verifyRecord(record, value) {
    const { snapshot, compiled, receipt } = value;
    if (!plain(record) || record.id !== receipt.exportId || record.projectId !== snapshot.projectId || record.environmentId !== snapshot.environmentId
      || record.assemblyKey !== compiled.assemblyKey || record.format !== compiled.outputOptions.format || digest(record.clips) !== digest(compiled.clips)
      || digest(record.audioMix ?? null) !== digest(compiled.audioMix ?? null)
      || digest(record.audioTimeMap ?? null) !== digest(compiled.audioTimeMap ?? null)
      || record.status !== 'complete' || !finite(record.duration) || record.duration <= 0 || typeof record.hasAudio !== 'boolean'
      || Math.abs(record.duration - compiled.measurement.duration) > 1 / compiled.outputOptions.fps + .001
      || record.width !== compiled.outputOptions.width || record.height !== compiled.outputOptions.height
      || !finite(record.fps) || Math.abs(record.fps - compiled.outputOptions.fps) > 1e-6)
      throw fail(409, 'The shared export does not match this exact Film render.', 'director_film_render_owner_mismatch');
    return record;
  }
  async function recorded(value) {
    try { return verifyRecord(await media.get(value.snapshot.environmentId, value.receipt.exportId), value); }
    catch (error) { if (error.statusCode === 404) return null; throw error; }
  }
  const result = (value, record) => ({ ...copy(value.receipt), timeMap: copy(value.compiled.timeMap),
    measurement: Object.fromEntries(['width', 'height', 'fps', 'duration', 'hasAudio'].map(name => [name, record[name]])),
    ...(value.compiled.audioMix ? { audioTimeMap: copy(value.compiled.audioTimeMap), audioMixFingerprint: digest(value.snapshot.audioMix), audioReviewStatus: 'not-evaluated' } : {}),
    ...Object.fromEntries(['url', 'previewUrl', 'previewMimeType', 'mimeType', 'filename', 'fileAvailable'].filter(name => record[name] !== undefined).map(name => [name, record[name]])),
    completed: false, reviewStatus: 'not-evaluated', filmStatus: 'awaiting-ai' });
  async function inspectRender(operation) {
    open(); const value = owned(operation), record = await recorded(value);
    if (record) return { status: record.fileAvailable === true && !record.deletedAt ? 'succeeded' : 'unknown', receipt: value.receipt, result: result(value, record) };
    if (value.entry?.error) return { status: value.entry.status, receipt: value.receipt, error: copy(value.entry.error) };
    if (value.entry?.status === 'succeeded') return { status: 'unknown', receipt: value.receipt,
      error: { code: 'director_film_render_unknown', message: 'The exact completed render journal is missing. Preserve this operation without resubmitting.' } };
    if (value.entry) return { status: value.entry.cancelRequested ? 'canceling' : 'running', receipt: value.receipt,
      ...(value.entry.progress ? { progress: copy(value.entry.progress) } : {}) };
    return { status: 'unknown', receipt: value.receipt, error: { code: 'director_film_render_unknown',
      message: 'No exact completed export or live render owner was found. Preserve this operation without resubmitting.' } };
  }
  async function startRender(operation, { onPrepared, onProgress } = {}) {
    open(); const value = owned(operation), record = await recorded(value);
    const timingLinks = { projectId: value.snapshot.projectId, operationId: operation.id, renderId: operation.id };
    directorTimingLinks(timingLinks);
    if (record) return inspectRender(operation);
    const existing = active.get(operation.id);
    if (existing) {
      if (existing.fingerprint !== value.fingerprint) throw fail(409, 'This render operation ID belongs to different input.', 'director_film_render_changed');
      await existing.admission; return inspectRender(operation);
    }
    if (operation.dispatchPrepared === true) return inspectRender(operation);
    if (typeof onPrepared !== 'function' || onProgress !== undefined && typeof onProgress !== 'function') throw fail(400, 'Use the trusted durable Film render admission callback.');
    const entry = { fingerprint: value.fingerprint, controller: new AbortController(), status: 'running', cancelRequested: false };
    active.set(operation.id, entry);
    entry.admission = (async () => {
      try {
        const current = await compileRender(value.snapshot, { signal: entry.controller.signal });
        if (current.compiledFingerprint !== value.compiled.compiledFingerprint) throw fail(409, 'The Film source or render compilation changed.', 'director_film_render_changed');
        if (entry.controller.signal.aborted || closed) throw fail(499, 'This exact Film render was canceled before submission.');
        await onPrepared();
        if (entry.controller.signal.aborted || closed) throw fail(499, 'This exact Film render was canceled before submission.');
        entry.dispatchInvoked = true;
        const worker = directorTimingRun('render-execute', timingLinks, () => media.export(value.snapshot.environmentId, { projectId: value.snapshot.projectId, exportId: operation.id,
          name: 'Director Film', clips: copy(value.compiled.clips), ...value.compiled.outputOptions, assemblyKey: value.compiled.assemblyKey,
          ...(value.compiled.audioMix ? { audioMix: copy(value.compiled.audioMix) } : {}),
          signal: entry.controller.signal, onProgress: progress => {
            entry.progress = Object.fromEntries(['stage', 'clipCount', 'clipIndex', 'completedFrames', 'frameCount', 'cueCount'].filter(name => progress?.[name] !== undefined).map(name => [name, progress[name]]));
            try { Promise.resolve(onProgress?.(copy(entry.progress))).catch(() => {}); } catch { /* Observation cannot cancel an admitted render. */ }
          } }));
        entry.worker = Promise.resolve(worker).then(record => { verifyRecord(record, value); entry.status = 'succeeded'; }, () => {
          entry.status = entry.controller.signal.aborted ? 'canceled' : 'failed';
          entry.error = { code: entry.status === 'canceled' ? 'director_film_render_canceled' : 'director_film_render_failed', message: 'The exact shared Film render did not finish. Preserve its receipt and originals.' };
        }).catch(() => { entry.status = 'unknown'; entry.error = { code: 'director_film_render_owner_mismatch', message: 'The completed export did not match the admitted Film render.' }; });
      } catch (error) {
        entry.status = entry.controller.signal.aborted ? 'canceled' : entry.dispatchInvoked ? 'unknown' : 'failed';
        entry.error = { code: entry.dispatchInvoked ? 'director_film_render_unknown' : error.code || 'director_film_render_not_submitted',
          message: entry.dispatchInvoked ? 'The render dispatch could not be confirmed. Inspect the exact operation without resubmitting.'
            : 'This exact Film render was not submitted; its recorded input is preserved.' }; throw error;
      }
    })();
    await entry.admission; return inspectRender(operation);
  }
  async function cancelRender(operation) {
    open(); const value = owned(operation), record = await recorded(value);
    if (record) return inspectRender(operation);
    if (!value.entry) return inspectRender(operation);
    value.entry.cancelRequested = true; value.entry.controller.abort(); return inspectRender(operation);
  }
  const saveRender = (operation, options) => directorTimingRun('save', {}, () => saveRenderInner(operation, options));
  async function saveRenderInner(operation, { folder } = {}) {
    open(); const value = owned(operation), before = await inspectRender(operation);
    directorTimingLinks({ projectId: value.snapshot.projectId, operationId: operation.id, renderId: operation.id });
    if (before.status !== 'succeeded') return before;
    const record = verifyRecord(await media.saveFilm(value.snapshot.environmentId, operation.id, folder === undefined ? {} : { folder }), value);
    if (record.saveStatus !== 'saved' || record.outputAvailable !== true || !identity(record.assetId))
      return { status: 'failed', receipt: value.receipt, result: result(value, record), error: { code: 'director_film_asset_save_failed',
        message: 'The render is retained, but its saved asset is not confirmed. Inspect the same export before retrying its save.' } };
    const measurement = await probeCandidate(value.snapshot.environmentId, { source: { kind: 'asset', assetId: record.assetId } });
    return { status: 'succeeded', receipt: value.receipt, result: { ...result(value, record), assetId: record.assetId,
      source: measurement.source, sourceRevision: measurement.revision, measurement, saveStatus: 'saved' } };
  }
  async function readRendered(operation, { assetId, sourceRevision, time, signal } = {}) {
    open(); const value = owned(operation), record = await recorded(value);
    const selected = assetId ?? operation.result?.assetId ?? record?.assetId;
    if (!record || !identity(selected) || !(record.assetId === selected || record.outputCopies?.some(item => item.assetId === selected)))
      throw fail(409, 'Save this exact render as an unreviewed local asset before requesting whole-Film evidence.', 'director_film_asset_not_saved');
    const expectedRevision = sourceRevision ?? (operation.result?.assetId === selected ? operation.result?.sourceRevision : undefined);
    const options = { source: { kind: 'asset', assetId: selected }, ...(expectedRevision ? { sourceRevision: expectedRevision } : {}), ...(signal ? { signal } : {}) };
    const measurement = await probeCandidate(value.snapshot.environmentId, options);
    if (time !== undefined) return { ...await frameCandidate(value.snapshot.environmentId, { ...options, sourceRevision: measurement.revision, time }),
      assetId: selected, receipt: value.receipt };
    return { ...measurement, sourceRevision: measurement.revision, measurement, assetId: selected, receipt: value.receipt, completed: false, reviewStatus: 'not-evaluated' };
  }
  // This private port proves only media equality. The Film owner must separately
  // verify unchanged visual criteria, exact prior review and client provenance.
  const compareVisualIdentity = (previousOperation, currentOperation, options) => directorTimingRun('media-measure', {}, () => compareVisualIdentityObserved(previousOperation, currentOperation, options));
  async function compareVisualIdentityObserved(previousOperation, currentOperation, options = {}) {
    open();
    if (!exact(options, ['previousSourceRevision', 'currentSourceRevision', 'signal', 'audioDeliveryScope'])
      || !hash(options.previousSourceRevision) || !hash(options.currentSourceRevision)
      || options.audioDeliveryScope !== undefined && options.audioDeliveryScope !== DIRECTOR_NATIVE_DELIVERY_SCOPE
      || options.signal !== undefined && !(options.signal instanceof globalThis.AbortSignal))
      throw fail(400, 'Pin both saved render revisions for exact visual comparison.');
    const controller = new AbortController(), abort = () => controller.abort(fail(499, 'Video comparison was canceled.', 'director_film_visual_identity_unavailable'));
    options.signal?.addEventListener('abort', abort, { once: true }); if (options.signal?.aborted) abort();
    const timer = setTimeout(() => controller.abort(fail(408, 'Video comparison exceeded its 30 second elapsed time limit.', 'director_film_visual_identity_unavailable')),
      DIRECTOR_FILM_VISUAL_IDENTITY_LIMITS.elapsedMs);
    const operation = compareVisualIdentityInner(previousOperation, currentOperation, options, controller.signal);
    derivations.set(operation, controller);
    try { return await operation; }
    finally { clearTimeout(timer); options.signal?.removeEventListener('abort', abort); derivations.delete(operation); }
  }
  async function compareVisualIdentityInner(previousOperation, currentOperation, options, signal) {
    const previous = owned(previousOperation), current = owned(currentOperation), startedAt = Date.now();
    const visual = value => ({ environmentId: value.snapshot.environmentId, projectId: value.snapshot.projectId,
      clips: value.snapshot.clips, compiledClips: value.compiled.clips, timeMap: value.compiled.timeMap,
      requestedOptions: value.snapshot.options, outputOptions: value.compiled.outputOptions, measurement: value.compiled.measurement });
    const noGain = value => value === undefined ? null : { ...value, cues: value.cues.map(({ gainDb, ...cue }) => { void gainDb; return cue; }) };
    const oldAudio = previous.snapshot.audioMix, newAudio = current.snapshot.audioMix;
    const deliveryDelta = options.audioDeliveryScope === DIRECTOR_NATIVE_DELIVERY_SCOPE
      ? directorFilmNativeDeliveryDelta(previousOperation, currentOperation) : null;
    if (previousOperation.id === currentOperation.id || digest(visual(previous)) !== digest(visual(current))
      || (deliveryDelta ? !deliveryDelta.eligible : !oldAudio || !newAudio || digest(noGain(oldAudio)) !== digest(noGain(newAudio))))
      throw fail(409, 'Visual reuse is limited to two exact renders with unchanged sources, cuts, output, audio attribution and cue placement.', 'director_film_visual_identity_ineligible');
    const gains = deliveryDelta ? [] : newAudio.cues.flatMap((cue, index) => cue.gainDb === oldAudio.cues[index].gainDb ? []
      : [{ cueId: cue.cueId, previousGainDb: oldAudio.cues[index].gainDb, currentGainDb: cue.gainDb }]);
    if (!deliveryDelta && !gains.length) throw fail(409, 'This comparison requires an actual cue-gain-only edit.', 'director_film_visual_identity_ineligible');
    if (typeof media.openSource !== 'function' || typeof media.temporalIndex !== 'function')
      throw fail(503, 'The existing private source handle or full decoded timeline port is unavailable.', 'director_film_visual_identity_unavailable');
    const handles = [];
    const checkSources = async () => {
      for (const clip of previous.snapshot.clips) await probeCandidate(previous.snapshot.environmentId, { source: clip.source, sourceRevision: clip.sourceRevision, signal });
    };
    try {
      await checkSources();
      const left = await readRendered(previousOperation, { sourceRevision: options.previousSourceRevision, signal });
      const right = await readRendered(currentOperation, { sourceRevision: options.currentSourceRevision, signal });
      const files = [left, right], indices = [];
      for (const file of files) {
        const index = await evidenceMethod('temporalIndex', previous.snapshot.environmentId, { source: file.source, sourceRevision: file.sourceRevision, signal });
        if (index.fullFrameCoverage !== true || !Array.isArray(index.frames) || !index.frames.length
          || index.frames.length > DIRECTOR_FILM_VISUAL_IDENTITY_LIMITS.packets || typeof index.timeBase !== 'string'
          || !Number.isSafeInteger(index.firstPts) || index.frames.some((frame, position) => frame.index !== position
            || !Number.isSafeInteger(frame.pts) || !finite(frame.time) || frame.time < 0 || !finite(frame.duration) || frame.duration <= 0
            || position && frame.pts <= index.frames[position - 1].pts))
          throw fail(422, 'The complete exact decoded video timeline cannot be proven.', 'director_film_visual_identity_unavailable');
        indices.push({ timeBase: index.timeBase, firstPts: index.firstPts, frames: index.frames.map(frame => ({ index: frame.index, pts: frame.pts, time: frame.time, duration: frame.duration })),
          measurement: Object.fromEntries(['width', 'height', 'fps', 'duration'].map(key => [key, index.measurement?.[key]])) });
      }
      if (digest(indices[0]) !== digest(indices[1])) return { schemaVersion: 1, methodVersion: DIRECTOR_FILM_VISUAL_IDENTITY_METHOD, identical: false,
        reason: 'full-decoded-frame-timeline-differs', previous: { renderOperationId: previousOperation.id, sourceRevision: left.sourceRevision },
        current: { renderOperationId: currentOperation.id, sourceRevision: right.sourceRevision }, actualAiPerception: false, audioVerified: false, approvalGranted: false };
      for (const file of files) handles.push(await media.openSource(previous.snapshot.environmentId, { source: file.source, sourceRevision: file.sourceRevision, signal }));
      const elapsedMs = DIRECTOR_FILM_VISUAL_IDENTITY_LIMITS.elapsedMs - (Date.now() - startedAt);
      if (elapsedMs < 1) throw fail(408, 'Video comparison exceeded its 30 second elapsed time limit.', 'director_film_visual_identity_unavailable');
      const proof = await compareVisualFiles({ previous: { ...handles[0], sourceRevision: left.sourceRevision },
        current: { ...handles[1], sourceRevision: right.sourceRevision }, signal, elapsedMs });
      if (!plain(proof) || proof.schemaVersion !== 1 || proof.methodVersion !== DIRECTOR_FILM_VISUAL_IDENTITY_METHOD || typeof proof.identical !== 'boolean'
        || proof.previous?.sourceRevision !== left.sourceRevision || proof.current?.sourceRevision !== right.sourceRevision
        || !hash(proof.previous?.sha256) || !hash(proof.current?.sha256) || !hash(proof.previous?.videoDigest) || !hash(proof.current?.videoDigest)
        || proof.identical !== (proof.previous.videoDigest === proof.current.videoDigest)
        || ![proof.previous.packetCount, proof.current.packetCount].every(value => Number.isSafeInteger(value) && value > 0 && value <= DIRECTOR_FILM_VISUAL_IDENTITY_LIMITS.packets)
        || proof.actualAiPerception !== false || proof.audioVerified !== false || proof.approvalGranted !== false)
        throw fail(502, 'The media comparator did not return an exact scoped video proof.', 'director_film_visual_identity_unavailable');
      await checkSources();
      await readRendered(previousOperation, { sourceRevision: left.sourceRevision, signal });
      await readRendered(currentOperation, { sourceRevision: right.sourceRevision, signal });
      if (signal.aborted) throw signal.reason;
      const value = { ...proof, previous: { ...proof.previous, renderOperationId: previousOperation.id, assetId: left.assetId,
        renderPlanFingerprint: previous.snapshot.renderPlanFingerprint, compiledFingerprint: previous.compiled.compiledFingerprint },
      current: { ...proof.current, renderOperationId: currentOperation.id, assetId: right.assetId,
        renderPlanFingerprint: current.snapshot.renderPlanFingerprint, compiledFingerprint: current.compiled.compiledFingerprint },
      visualCompilationDigest: digest(visual(previous)), frameTimelineDigest: digest(indices[0]), frameCount: indices[0].frames.length,
      gainChanges: gains, ...(deliveryDelta ? { audioDeliveryScope: DIRECTOR_NATIVE_DELIVERY_SCOPE, deliveryDelta: copy(deliveryDelta) } : {}),
      originalSources: copy(previous.snapshot.clips), outputOptions: copy(previous.compiled.outputOptions),
      resource: { ...proof.resource, adapterElapsedMs: Date.now() - startedAt },
      scope: 'Original source identities, owner revisions and cuts rechecked; output file SHA256 and complete first encoded video stream plus decoded timeline prove retained visual material. Historical raw-source byte stability under forged timestamps is not established. Visual criteria, review eligibility and AI perception are not established here.' };
      return { ...value, receiptDigest: digest(value) };
    } finally { await Promise.allSettled(handles.map(file => file.handle.close())); }
  }
  const evidenceMethod = (name, environmentId, value) => directorTimingRun('evidence-read', {}, () => evidenceMethodInner(name, environmentId, value));
  async function evidenceMethodInner(name, environmentId, value) {
    const fields = { temporalIndex: ['source', 'sourceRevision', 'signal'], frameSheet: ['source', 'sourceRevision', 'frameIndices', 'cellWidth', 'columns', 'signal'],
      audioSegment: ['source', 'sourceRevision', 'start', 'end', 'signal'] };
    if (!exact(value, fields[name]) || !hash(value.sourceRevision)) throw fail(400, 'Pin evidence extraction to the exact owned Film source revision.');
    if (typeof media[name] !== 'function') throw fail(503, 'This exact shared Film evidence extractor is unavailable.', 'director_film_evidence_unavailable');
    const measured = await probeCandidate(environmentId, { source: value.source, sourceRevision: value.sourceRevision, ...(value.signal ? { signal: value.signal } : {}) });
    if (name === 'audioSegment' && (!finite(value.start) || !finite(value.end) || value.start < 0 || value.end <= value.start || value.end > measured.duration))
      throw fail(400, 'The evidence audio range must stay inside the measured Film source.');
    if (name === 'audioSegment' && !measured.hasAudio) throw fail(422, 'This exact Film video has no audio stream.');
    const evidence = await media[name](environmentId, { ...value, source: measured.source });
    if (!plain(evidence) || evidence.sourceRevision !== undefined && evidence.sourceRevision !== measured.revision
      || evidence.source !== undefined && digest(source(evidence.source, environmentId)) !== digest(measured.source))
      throw fail(409, 'The extracted Film evidence does not belong to the pinned source revision.', 'director_film_source_changed');
    return { ...evidence, source: measured.source, sourceRevision: measured.revision, completed: false, reviewStatus: 'not-evaluated' };
  }
  async function deriveFrameSource(environmentId, value) {
    open(); const controller = new AbortController(), operation = deriveFrameSourceInner(environmentId, value, controller.signal);
    derivations.set(operation, controller);
    try { return await operation; } finally { derivations.delete(operation); }
  }
  async function deriveFrameSourceInner(environmentId, value, signal) {
    open();
    if (!exact(value, ['source', 'sourceRevision', 'sourceIn', 'sourceOut', 'edge']) || !hash(value.sourceRevision)
      || !finite(value.sourceIn) || !finite(value.sourceOut) || value.sourceIn < 0 || value.sourceOut <= value.sourceIn || !['start', 'end'].includes(value.edge))
      throw fail(400, 'Derive an exact reviewed source range and displayed edge.');
    if (typeof sources?.source !== 'function' || typeof sources?.read !== 'function') throw fail(503, 'The existing Video image-source cache is unavailable.');
    const measured = await probeCandidate(environmentId, { source: value.source, sourceRevision: value.sourceRevision, signal });
    if (value.sourceOut > measured.duration + DIRECTOR_EVIDENCE_TIME_PRECISION || value.sourceIn >= Math.min(value.sourceOut, measured.duration))
      throw fail(400, 'The derived frame range exceeds the actual source video.');
    const displayedRange = normalizeDirectorEvidenceRange({ start: value.sourceIn, end: value.sourceOut }, measured.duration);
    const index = await evidenceMethod('temporalIndex', environmentId, { source: measured.source, sourceRevision: measured.revision, signal });
    if (index.fullFrameCoverage !== true || !Array.isArray(index.frames) || !index.frames.length
      || index.frames.some((frame, position) => frame.index !== position || !finite(frame.time) || frame.time < 0 || !finite(frame.pts)
        || position && frame.time <= index.frames[position - 1].time)) throw fail(422, 'The exact displayed source frame cannot be established from this decoded index.');
    const displayed = index.frames.filter((frame, position) => frame.time < displayedRange.end
      && (index.frames[position + 1]?.time ?? measured.duration) > displayedRange.start);
    const selected = value.edge === 'start' ? displayed[0] : displayed.at(-1);
    if (!selected) throw fail(422, 'No decoded source frame intersects this displayed range.');
    const key = 'director-film-frame-' + digest({ environmentId, source: measured.source, sourceRevision: measured.revision,
      sourceIn: value.sourceIn, sourceOut: value.sourceOut, edge: value.edge, frameIndex: selected.index });
    if (!deriving.has(key)) {
      const operation = (async () => {
        const sheet = await evidenceMethod('frameSheet', environmentId, { source: measured.source, sourceRevision: measured.revision,
          frameIndices: [selected.index], columns: 1, cellWidth: Math.min(measured.width, 2048), signal });
        if (digest(sheet.frameIndices) !== digest([selected.index]) || sheet.columns !== 1 || sheet.rows !== 1
          || !Array.isArray(sheet.frames) || sheet.frames.length !== 1 || sheet.frames[0].index !== selected.index || sheet.frames[0].pts !== selected.pts
          || sheet.mimeType !== 'image/png' || typeof sheet.data !== 'string') throw fail(422, 'The derived image is not the exact single decoded source frame.');
        const pngBytes = Buffer.from(sheet.data, 'base64');
        if (pngBytes.length < 8 || pngBytes.length > 16 * 1024 * 1024 || pngBytes.toString('base64') !== sheet.data
          || !pngBytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) throw fail(422, 'The exact derived source frame is not a bounded PNG.');
        open();
        const cached = await sources.source(environmentId, { dataUrl: 'data:image/png;base64,' + sheet.data, name: 'Reviewed ' + value.edge + ' frame.png' }, { artifactKey: key });
        const image = await sources.read(environmentId, cached.id);
        if (!Buffer.isBuffer(image?.buffer) || image.kind !== 'source' || image.id !== cached.id || image.size !== image.buffer.length
          || !hash(image.digest) || createHash('sha256').update(image.buffer).digest('hex') !== image.digest || image.width !== sheet.width || image.height !== sheet.height)
          throw fail(409, 'The cached derived source bytes do not match their exact frame receipt.', 'director_film_source_changed');
        return { id: image.id, sourceId: image.id, environmentId, revision: image.digest, width: image.width, height: image.height,
          frameIndex: selected.index, pts: selected.pts, time: selected.time, originalRevision: measured.revision, edge: value.edge, artifactKey: key,
          ...(displayedRange.end !== value.sourceOut ? { requestedRange: { start: value.sourceIn, end: value.sourceOut }, displayedRange,
            rangeNormalization: { method: 'ffprobe-microsecond-duration-clamp', toleranceSeconds: DIRECTOR_EVIDENCE_TIME_PRECISION,
              clampedSeconds: value.sourceOut - displayedRange.end } } : {}) };
      })();
      deriving.set(key, operation); operation.catch(() => { if (deriving.get(key) === operation) deriving.delete(key); });
    }
    const cached = await deriving.get(key), image = await sources.read(environmentId, cached.sourceId);
    if (!Buffer.isBuffer(image?.buffer) || image.digest !== cached.revision || createHash('sha256').update(image.buffer).digest('hex') !== cached.revision)
      throw fail(409, 'The cached derived source changed after its receipt.', 'director_film_source_changed');
    return copy(cached);
  }
  function close() {
    if (closing) return closing; closed = true;
    for (const entry of active.values()) entry.controller.abort();
    for (const controller of derivations.values()) controller.abort();
    closing = Promise.allSettled([...active.values()].flatMap(entry => [entry.admission, entry.worker].filter(Boolean)).concat([...derivations.keys()])).then(() => undefined);
    return closing;
  }
  return Object.freeze({ probeCandidate, probeSource: probeCandidate, probeAudio, measureAudio, frameCandidate, compileRender, startRender, inspectRender, cancelRender, saveRender, readRendered, compareVisualIdentity, deriveFrameSource,
    derivedReferenceIdempotent: typeof sources?.source === 'function' && typeof sources?.read === 'function',
    temporalIndex: (env, value) => evidenceMethod('temporalIndex', env, value), frameSheet: (env, value) => evidenceMethod('frameSheet', env, value),
    audioSegment: (env, value) => evidenceMethod('audioSegment', env, value), close });
}
