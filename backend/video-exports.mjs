import { randomUUID } from 'node:crypto';
import { fail } from './app-error.mjs';
import { captureComfyExecutionBinding } from './comfy-execution-binding.mjs';
import { videoTrimRange } from './comfy-video-project-records.mjs';
import { normalizeAudioTrack } from './comfy-video-audio-track.mjs';
import { isObject as plain } from './plain-values.mjs';

const FORMATS = ['mp4', 'webm', 'avi', 'webp'];
const FIELDS = ['workId', 'name', 'source', 'sourceRevision', 'trimStart', 'trimEnd', 'audioTrack', 'format', 'width', 'height', 'fps', 'upscale', 'executionEnvironmentId', 'executionBinding'];
const COUNTS = ['clipIndex', 'clipCount', 'index', 'windowIndex', 'frames', 'completedFrames', 'frameCount', 'totalWindows', 'completedWindows', 'totalClips', 'completedClips', 'percent'];
const identifier = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value);

// The finished videos of a Create > Video work: cut, soundtrack and enlargement of one result, written to a file.
// A finished one is its file and receipt (comfy-video-project-media.mjs). One being made, or the last one that did not
// finish, is only kept here while the app runs: without a file there is nothing to keep.
export function createVideoExports({ media, getEnvironment, validateExecutionBinding, validateUpscale, onActivity = () => {} }) {
  const latest = new Map(); // the last attempt of each work
  let closed = false;
  const view = ({ controller, done, ...record }) => structuredClone(record);
  const report = record => { try { Promise.resolve(onActivity({ kind: 'video-export', data: { ...view(record), environmentId: record.executionEnvironmentId || record.environmentId } })).catch(() => {}); } catch { /* the task list never stops an export */ } };
  const running = record => record?.status === 'exporting';
  const work = id => { if (!identifier(id)) throw fail(400, 'Choose a saved video work.'); return id; };

  async function list(workId) {
    const finished = await media.listExports(work(workId)), last = latest.get(workId);
    return { items: [...finished, ...(last && last.status !== 'complete' ? [view(last)] : [])] };
  }
  async function start(environmentId, body) {
    getEnvironment(environmentId);
    if (closed) throw fail(503, 'AWIW is shutting down.');
    if (!plain(body) || Object.keys(body).some(key => !FIELDS.includes(key))) throw fail(400, 'Choose one video and its export settings.');
    const workId = work(body.workId), format = body.format ?? 'mp4', execution = body.executionEnvironmentId ?? environmentId;
    if (!FORMATS.includes(format)) throw fail(400, 'Choose MP4, WebM, AVI or animated WebP.');
    const size = Object.fromEntries(['width', 'height', 'fps'].filter(key => body[key] !== undefined).map(key => [key, body[key]]));
    for (const [key, value] of Object.entries(size)) if (!Number.isFinite(value) || value <= 0) throw fail(400, `Choose a positive export ${key}.`);
    let upscale, binding;
    const confirm = async provided => captureComfyExecutionBinding(validateExecutionBinding, execution, provided);
    if (body.upscale !== undefined) {
      getEnvironment(execution);
      if (format !== 'mp4' || Object.keys(size).length) throw fail(400, 'Native 2× upscaling preserves FPS and chooses its output size. Export it as MP4 without size or FPS overrides.');
      binding = await confirm(body.executionBinding);
      upscale = structuredClone(await validateUpscale(execution, structuredClone(body.upscale)));
      if (binding) await confirm(binding);
    }
    const info = await media.probe(environmentId, { source: body.source, ...(body.sourceRevision ? { sourceRevision: body.sourceRevision } : {}) });
    const clip = { source: body.source, ...videoTrimRange(body, info.duration), ...(info.revision ? { sourceRevision: info.revision } : {}) };
    let audioTrack;
    if (body.audioTrack) {
      if (format === 'webp') throw fail(400, 'Animated WebP cannot contain audio. Choose MP4, WebM or AVI for a sequence with a soundtrack.');
      const sound = await media.probeAudio(environmentId, { source: body.audioTrack.source, ...(body.audioTrack.sourceInfo?.revision ? { sourceRevision: body.audioTrack.sourceInfo.revision } : {}) });
      audioTrack = { ...normalizeAudioTrack(body.audioTrack, { duration: sound.duration }), sourceInfo: sound };
    }
    if (running(latest.get(workId))) throw fail(409, 'Wait for the current export of this work to finish.');
    const record = { id: randomUUID(), projectId: workId, environmentId, name: String(body.name || '').trim().slice(0, 160) || 'Video', format, status: 'exporting', createdAt: new Date().toISOString(),
      ...(upscale ? { executionEnvironmentId: execution, upscale, progress: { stage: 'preparing', completedFrames: 0 } } : {}), controller: new AbortController() };
    latest.set(workId, record); report(record);
    const settle = (status, error) => { Object.assign(record, { status, finishedAt: new Date().toISOString(), ...(error ? { error } : {}) }); report(record); };
    record.done = media.export(environmentId, { projectId: workId, exportId: record.id, name: record.name, clips: [clip], format, ...size, ...(audioTrack ? { audioTrack } : {}),
      ...(upscale ? { executionEnvironmentId: execution, ...(binding ? { executionBinding: binding } : {}), upscale, onProgress: value => { record.progress = progress(value); report(record); } } : {}), signal: record.controller.signal })
      .then(() => settle('complete'), error => settle(closed ? 'interrupted' : record.controller.signal.aborted || error.statusCode === 499 ? 'canceled' : 'failed', error.message));
    return view(record);
  }
  function progress(value) {
    const kept = {};
    for (const key of ['stage', 'phase', 'promptId']) if (typeof value[key] === 'string' && value[key].length <= 160) kept[key] = value[key];
    for (const key of COUNTS) if (Number.isFinite(value[key]) && value[key] >= 0) kept[key] = value[key];
    if (Number.isFinite(value.node?.value) && Number.isFinite(value.node?.max)) kept.node = { value: value.node.value, max: value.node.max };
    return kept;
  }
  async function cancel(environmentId, id) {
    const record = [...latest.values()].find(row => row.id === id && row.environmentId === environmentId);
    if (!running(record)) throw fail(409, 'This video export is no longer running. Refresh the work.');
    record.controller.abort(fail(499, 'Video export canceled.')); await record.done; return view(record);
  }
  async function save(environmentId, id, body) {
    return media.saveFilm(environmentId, id, plain(body) && body.saveFolder ? { folder: body.saveFolder } : {});
  }
  // A deleted work takes its finished videos along; copies saved to the Library are separate files and stay.
  async function forget(workId) {
    const last = latest.get(workId);
    if (running(last)) { last.controller.abort(); await last.done; }
    latest.delete(workId); await media.purgeExports(workId);
  }
  async function handle({ method, path, query, body }) {
    if (path === '/api/comfy/video/exports') {
      if (method !== 'GET') throw fail(405, 'The exports of a video work require GET.');
      return { data: await list(query?.get ? query.get('work') : query?.work) };
    }
    const match = /^\/api\/comfy\/environments\/([^/]+)\/video\/exports(?:\/([^/]+)\/(cancel|save))?$/.exec(path);
    if (!match) return null;
    if (method !== 'POST') throw fail(405, 'This video export action requires POST.');
    if (!match[2]) return { status: 202, data: await start(match[1], body) };
    return { data: await (match[3] === 'cancel' ? cancel : save)(match[1], match[2], body) };
  }
  return { list, start, cancel, save, forget, handle,
    busy: environmentId => [...latest.values()].some(record => running(record) && (!environmentId || (record.executionEnvironmentId || record.environmentId) === environmentId)),
    activityEvents: () => [...latest.values()].map(record => ({ kind: 'video-export', data: { ...view(record), environmentId: record.executionEnvironmentId || record.environmentId } })),
    async close() { closed = true; for (const record of latest.values()) if (running(record)) record.controller.abort(); await Promise.allSettled([...latest.values()].map(record => record.done)); } };
}
