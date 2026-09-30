import { randomUUID, randomInt } from 'node:crypto';
import { mkdir, readdir, rename, writeFile, unlink, lstat, realpath, open } from 'node:fs/promises';
import { join } from 'node:path';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const clone = value => structuredClone(value);
const now = () => new Date().toISOString();
const ACTIVE = new Set(['queued', 'running']);
const RUNNING = new Set(['running', 'stopping']);
const TERMINAL = new Set(['complete', 'failed', 'canceled', 'interrupted']);
const ID = /^[a-zA-Z0-9_-]{1,128}$/;
const PROJECT_FILE = /^[a-f0-9-]{36}\.json$/;
const MAX_SCENES = 96, MAX_CLIPS = 500, MAX_CLIP_NAMES = 1000, MAX_HIDDEN_JOBS = 2000, MAX_CANDIDATES = 40, MAX_PROJECTS = 300, MAX_BYTES = 32 * 1024 * 1024;
const SETTINGS = new Set(['recipeId', 'mode', 'prompt', 'negativePrompt', 'width', 'height', 'frames', 'fps', 'seed', 'steps', 'cfg', 'memoryMode', 'generateAudio', 'models', 'loras', 'sourceId', 'output']);
const FORMATS = new Set(['mp4', 'webm', 'avi', 'webp']);
function autoRelease(value = true) {
  if (typeof value !== 'boolean') throw fail(400, 'Choose whether to release memory after generation.');
  return value;
}

function identifier(value, label) {
  if (typeof value !== 'string' || !ID.test(value)) throw fail(400, `Choose a valid ${label}.`);
  return value;
}
function label(value, fallback, limit = 160) {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || value.length > limit || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value)) throw fail(400, 'The project or scene name is invalid.');
  return value.trim() || fallback;
}
function settings(value = {}) {
  if (!plain(value) || Object.keys(value).some(key => !SETTINGS.has(key))) throw fail(400, 'Provide scene generation settings, without a graph or job.');
  if (JSON.stringify(value).length > 96000) throw fail(413, 'The scene settings are too large.');
  for (const key of ['recipeId', 'mode', 'prompt', 'negativePrompt', 'memoryMode', 'sourceId']) {
    if (value[key] !== undefined && (typeof value[key] !== 'string' || value[key].length > (['prompt', 'negativePrompt'].includes(key) ? 24000 : 256))) throw fail(400, `The scene ${key} is invalid.`);
  }
  for (const key of ['width', 'height', 'frames', 'fps', 'seed', 'steps', 'cfg']) {
    if (value[key] !== undefined && (!Number.isFinite(value[key]) || value[key] < 0 || value[key] > Number.MAX_SAFE_INTEGER)) throw fail(400, `The scene ${key} is invalid.`);
  }
  for (const key of ['models', 'output']) if (value[key] !== undefined && !plain(value[key])) throw fail(400, `The scene ${key} must be an object.`);
  if (value.generateAudio !== undefined && typeof value.generateAudio !== 'boolean') throw fail(400, 'Choose whether to generate audio for this scene.');
  if (value.models && Object.entries(value.models).some(([key, item]) => !['primary', 'secondary', 'textEncoder', 'projection', 'vae', 'audioVae'].includes(key) || typeof item !== 'string' || item.length > 2048)) throw fail(400, 'The scene model choices are invalid.');
  if (value.output && Object.entries(value.output).some(([key, item]) => key === 'folder' ? typeof item !== 'string' || item.length > 2048 : key === 'embedWorkflow' ? typeof item !== 'boolean' : key === 'format' ? !FORMATS.has(item) : true)) throw fail(400, 'The scene output settings are invalid.');
  if (value.loras !== undefined && (!Array.isArray(value.loras) || value.loras.length > 16 || value.loras.some(row => !plain(row)
    || Object.keys(row).some(key => !['name', 'strengthModel', 'strengthClip', 'phase'].includes(key))
    || typeof row.name !== 'string' || !row.name || row.name.length > 2048
    || ['strengthModel', 'strengthClip'].some(key => row[key] !== undefined && (!Number.isFinite(row[key]) || Math.abs(row[key]) > 10))
    || row.phase !== undefined && !['both', 'high', 'low'].includes(row.phase)))) throw fail(400, 'The scene LoRA settings are invalid.');
  return clone(value);
}
function videoFile(candidate) {
  const index = candidate?.files?.findIndex(file => /\.(mp4|webm|mov)$/i.test(file?.filename || '') && (!file.mimeType || file.mimeType.startsWith('video/'))) ?? -1;
  if (index < 0) throw fail(409, 'A selected scene has no recorded video result.');
  return { fileIndex: index, file: candidate.files[index] };
}
function candidateFor(scene) {
  const candidate = scene.candidates.find(item => item.promptId === scene.selectedCandidateId);
  if (!candidate || candidate.status !== 'complete') throw fail(409, `Generate or select a completed video for ${scene.name}.`);
  return candidate;
}
function normalizeJob(job, environmentId) {
  const value = job?.job || job;
  if (!plain(value) || typeof value.promptId !== 'string' || (value.environmentId && value.environmentId !== environmentId) || (value.origin && value.origin !== 'composer-video')) throw fail(409, 'This video job does not belong to the project environment.');
  identifier(value.promptId, 'video job');
  return clone(value);
}
function timelineSource(value) {
  if (!plain(value)) throw fail(400, 'Choose a recorded clip source.');
  if (value.kind === 'job' && Object.keys(value).every(key => ['kind', 'promptId', 'fileIndex'].includes(key))) {
    const promptId = identifier(value.promptId, 'video job'), fileIndex = value.fileIndex;
    if (!Number.isSafeInteger(fileIndex) || fileIndex < 0 || fileIndex > 4096) throw fail(400, 'Choose a recorded video file.');
    return { kind: 'job', promptId, fileIndex };
  }
  if (value.kind === 'asset' && Object.keys(value).every(key => ['kind', 'assetId'].includes(key))) return { kind: 'asset', assetId: identifier(value.assetId, 'video asset') };
  throw fail(400, 'Choose a recorded video job or asset; paths and URLs are not accepted.');
}
const sourceKey = source => JSON.stringify(source);
function clipNames(value) {
  if (!Array.isArray(value) || value.length > MAX_CLIP_NAMES) throw fail(400, `A project can name up to ${MAX_CLIP_NAMES} clip sources.`);
  const seen = new Set();
  return value.map(row => {
    if (!plain(row) || Object.keys(row).some(key => !['source', 'name'].includes(key))) throw fail(400, 'Provide a clip source and its display name.');
    const source = timelineSource(row.source), key = sourceKey(source);
    if (seen.has(key)) throw fail(400, 'Each clip source can have only one display name.');
    seen.add(key);
    if (typeof row.name !== 'string' || row.name.length > 160 || !row.name.trim() || /[\x00-\x1f\x7f]/.test(row.name)) throw fail(400, 'Use a clip name between 1 and 160 characters without control characters.');
    return { source, name: row.name.trim() };
  });
}
function applyClipNames(project) {
  const names = new Map(project.clipNames.map(row => [sourceKey(row.source), row.name]));
  for (const item of [...project.clips, ...project.timeline]) {
    const name = names.get(sourceKey(item.source)); if (name !== undefined) item.name = name;
  }
}
function hiddenJobIds(value) {
  if (!Array.isArray(value) || value.length > MAX_HIDDEN_JOBS) throw fail(400, `A project can hide up to ${MAX_HIDDEN_JOBS} history clips.`);
  const seen = new Set();
  return value.map(value => {
    const id = identifier(value, 'hidden video job');
    if (seen.has(id)) throw fail(400, 'Hidden video job IDs must be unique.');
    seen.add(id); return id;
  });
}
function trimRange(row, duration) {
  const trimStart = row.trimStart ?? 0, trimEnd = row.trimEnd ?? null;
  if (!Number.isFinite(trimStart) || trimStart < 0 || trimStart > 86400 || (trimEnd !== null && (!Number.isFinite(trimEnd) || trimEnd <= trimStart || trimEnd > 86400))) throw fail(400, 'Choose a trim end after the trim start.');
  if (Number.isFinite(duration) && duration > 0 && (trimStart >= duration || trimEnd !== null && trimEnd > duration + .001)) throw fail(400, 'The trim range exceeds the source video duration.');
  return { trimStart, trimEnd };
}
function sourceInfo(value = {}) {
  return Object.fromEntries(['duration', 'width', 'height', 'fps', 'hasAudio', 'filename', 'mimeType', 'url', 'revision'].filter(key => value[key] !== undefined).map(key => [key, clone(value[key])]));
}
function legacyTimeline(project) {
  return project.scenes.flatMap(scene => {
    const candidate = scene.candidates.find(item => item.promptId === scene.selectedCandidateId && item.status === 'complete');
    if (!candidate) return [];
    let recorded; try { recorded = videoFile(candidate); } catch { return []; }
    return [{ id: randomUUID(), name: scene.name, source: { kind: 'job', promptId: candidate.promptId, fileIndex: recorded.fileIndex }, ...trimRange(scene), sourceInfo: sourceInfo(recorded.file) }];
  });
}
function checkTimelinePlans(project) {
  for (const scene of project.scenes) if (scene.continuation?.timelineId && !project.timeline.some(item => item.id === scene.continuation.timelineId)) throw fail(409, `The continuation for ${scene.name} needs its timeline clip. Choose another source or clear the continuation first.`);
}
function active(project) { return RUNNING.has(project.run?.status) || project.exports.some(item => item.status === 'exporting'); }
function numberTakes(scene) {
  const seen = new Set(); let next = 1;
  for (const candidate of scene.candidates) {
    if (!Number.isSafeInteger(candidate.takeNumber) || candidate.takeNumber < 1 || candidate.takeNumber >= Number.MAX_SAFE_INTEGER || seen.has(candidate.takeNumber)) candidate.takeNumber = next;
    seen.add(candidate.takeNumber); next = Math.max(next, candidate.takeNumber + 1);
  }
  scene.nextTakeNumber = Math.max(Number.isSafeInteger(scene.nextTakeNumber) && scene.nextTakeNumber > 0 ? scene.nextTakeNumber : 1, next);
  return scene;
}
function appendTake(scene, candidate) {
  numberTakes(scene);
  if (scene.nextTakeNumber >= Number.MAX_SAFE_INTEGER) throw fail(409, 'This scene has reached its take numbering limit.');
  candidate.takeNumber = scene.nextTakeNumber++; scene.candidates.push(candidate);
}

// Scene plans and generated takes are separate records: changing a plan never
// rewrites the settings or input dependency of an existing generated result.
export async function createComfyVideoProjects({ directory, getEnvironment, generate, getJob, listJobs, cancelJob, media, sources, releaseMemory, onActivity, pollMs = 1500 }) {
  await mkdir(directory, { recursive: true });
  if ((await lstat(directory)).isSymbolicLink()) throw fail(403, 'Video project storage must be a private directory.');
  const root = await realpath(directory);
  const projects = new Map(), locks = new Map(), workers = new Map(), pending = new Set();
  let closed = false, closing;
  const runOperation = fn => {
    if (closed) return Promise.reject(fail(503, 'Video projects are shutting down.'));
    const result = Promise.resolve().then(fn); pending.add(result);
    result.then(() => pending.delete(result), () => pending.delete(result)); return result;
  };
  async function checkRoot() {
    const info = await lstat(directory);
    if (!info.isDirectory() || info.isSymbolicLink() || await realpath(directory) !== root) throw fail(403, 'Video project storage moved.');
  }
  async function write(project) {
    await checkRoot();
    const text = JSON.stringify(project);
    if (Buffer.byteLength(text) > MAX_BYTES) throw fail(413, 'This project contains too much recorded job data. Create another project.');
    const path = join(root, project.id + '.json'), temporary = path + '.' + randomUUID() + '.tmp';
    try {
      try { if ((await lstat(path)).isSymbolicLink()) throw fail(403, 'A saved video project must not be a symbolic link.'); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      await writeFile(temporary, text, { flag: 'wx' }); await checkRoot(); await rename(temporary, path);
    }
    finally { await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
  }
  for (const filename of (await readdir(root)).filter(name => PROJECT_FILE.test(name))) {
    if (projects.size >= MAX_PROJECTS) throw fail(503, 'Too many saved video projects.');
    const path = join(root, filename), info = await lstat(path);
    if (!info.isFile() || info.isSymbolicLink()) throw fail(403, 'A saved video project must be a regular private file.');
    if (info.size > MAX_BYTES) throw fail(503, 'A saved video project is too large to load safely.');
    let project;
    const handle = await open(path, 'r');
    try {
      const opened = await handle.stat();
      if (opened.ino !== info.ino || opened.dev !== info.dev || opened.size !== info.size || (await lstat(path)).isSymbolicLink()) throw fail(403, 'A saved video project changed while opening.');
      try { project = JSON.parse(await handle.readFile('utf8')); }
      catch { throw fail(503, `The saved video project ${filename} could not be read. Its file has been preserved.`); }
    } finally { await handle.close(); }
    if (![1, 2].includes(project?.schemaVersion) || project.id + '.json' !== filename || !Array.isArray(project.scenes) || !Array.isArray(project.exports) || !Number.isSafeInteger(project.revision)) throw fail(503, `The saved video project ${filename} is invalid. Its file has been preserved.`);
    project.runs ||= [];
    for (const scene of project.scenes) numberTakes(scene);
    project.autoReleaseMemory = autoRelease(project.autoReleaseMemory);
    let recovered = false;
    if (project.schemaVersion === 1) { project.timeline = legacyTimeline(project); project.schemaVersion = 2; recovered = true; }
    project.clips ||= [];
    try { project.clipNames = clipNames(project.clipNames === undefined ? [] : project.clipNames); }
    catch { throw fail(503, `The saved video project ${filename} has invalid clip names. Its file has been preserved.`); }
    try { project.hiddenJobIds = hiddenJobIds(project.hiddenJobIds === undefined ? [] : project.hiddenJobIds); }
    catch { throw fail(503, `The saved video project ${filename} has invalid hidden video jobs. Its file has been preserved.`); }
    if (!Array.isArray(project.clips) || project.clips.length > MAX_CLIPS) throw fail(503, `The saved video project ${filename} has an invalid clip bin. Its file has been preserved.`);
    if (!Array.isArray(project.timeline) || project.timeline.length > MAX_SCENES) throw fail(503, `The saved video project ${filename} has an invalid timeline. Its file has been preserved.`);
    const timelineIds = new Set();
    for (const clip of project.timeline) {
      identifier(clip.id, 'timeline clip'); if (timelineIds.has(clip.id)) throw fail(503, 'Saved timeline clip IDs must be unique.'); timelineIds.add(clip.id);
      clip.source = timelineSource(clip.source); trimRange(clip);
    }
    const binIds = new Set();
    for (const clip of project.clips) {
      identifier(clip.id, 'clip bin item'); if (binIds.has(clip.id)) throw fail(503, 'Saved clip bin IDs must be unique.'); binIds.add(clip.id);
      clip.source = timelineSource(clip.source);
    }
    applyClipNames(project);
    if (RUNNING.has(project.run?.status)) {
      project.run.status = 'interrupted'; project.run.error = 'AWIW restarted before this sequence finished. Completed scenes are preserved. Check the current job before generating again.'; project.run.finishedAt = now(); recovered = true;
    }
    for (const exported of project.exports) if (exported.status === 'exporting') {
      Object.assign(exported, { status: 'interrupted', error: 'AWIW restarted during export. Export again when ready.', finishedAt: now() }); recovered = true;
    }
    if (recovered) { project.revision++; project.updatedAt = now(); await write(project); }
    projects.set(project.id, project);
  }
  function owned(environmentId, projectId) {
    getEnvironment(environmentId); identifier(projectId, 'video project');
    const project = projects.get(projectId);
    if (!project || project.environmentId !== environmentId) throw fail(404, 'This video project does not belong to the selected environment.');
    return project;
  }
  function lock(id, fn) {
    const previous = locks.get(id) || Promise.resolve();
    const result = previous.catch(() => {}).then(fn); locks.set(id, result);
    result.finally(() => { if (locks.get(id) === result) locks.delete(id); }).catch(() => {});
    return result;
  }
  async function commit(environmentId, id, fn, { revision, bump = true } = {}) {
    return lock(id, async () => {
      const current = owned(environmentId, id);
      if (revision !== undefined && revision !== current.revision) throw fail(409, 'This project changed in another view. Reload the saved project before saving your changes.');
      const next = clone(current), changed = await fn(next);
      if (changed === false) return dto(current);
      if (bump) next.revision++;
      next.updatedAt = now(); await write(next); projects.set(id, next); return dto(next);
    });
  }
  function requireRevision(body) {
    if (!plain(body) || !Number.isSafeInteger(body.revision) || body.revision < 1) throw fail(400, 'Include the current project revision.');
    return body.revision;
  }
  function dto(project) {
    const result = clone(project); delete result.schemaVersion;
    for (const scene of result.scenes) {
      numberTakes(scene); delete scene.nextTakeNumber;
      const selected = scene.candidates.find(item => item.promptId === scene.selectedCandidateId);
      const dependency = selected?.continuation || scene.continuation;
      const source = dependency?.timelineId ? result.timeline.find(item => item.id === dependency.timelineId) : result.scenes.find(item => item.id === dependency?.sceneId);
      scene.staleContinuation = Boolean(dependency && (!source || (dependency.timelineId
        ? dependency.source && sourceKey(dependency.source) !== sourceKey(source.source) || dependency.sourceRevision !== undefined && dependency.sourceRevision !== source.sourceInfo?.revision || dependency.trimStart !== undefined && dependency.trimStart !== source.trimStart || dependency.trimEnd !== undefined && dependency.trimEnd !== source.trimEnd
        : dependency.candidateId !== source.selectedCandidateId || dependency.trimEnd !== undefined && dependency.trimEnd !== source.trimEnd)));
    }
    return result;
  }
  function activityEvent(kind, project, record) {
    const total = record.sceneIds?.length || record.clips?.length || project.scenes.length;
    const completed = record.status === 'complete' ? total : record.sceneIds?.filter(id => project.scenes.find(scene => scene.id === id)?.candidates.some(candidate => candidate.runId === record.id && candidate.status === 'complete')).length || 0;
    return { kind, data: { ...clone(record), projectId: project.id, environmentId: project.environmentId, name: project.name, total, completed, createdAt: record.createdAt || record.startedAt || project.createdAt } };
  }
  function notify(kind, project, record) {
    try { Promise.resolve(onActivity?.(activityEvent(kind, project, record))).catch(() => {}); } catch {}
  }
  async function list(environmentId) {
    getEnvironment(environmentId);
    return { items: [...projects.values()].filter(project => project.environmentId === environmentId).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(project => ({ id: project.id, environmentId, name: project.name, revision: project.revision, createdAt: project.createdAt, updatedAt: project.updatedAt, sceneCount: project.scenes.length, clipCount: project.clips.length, timelineCount: project.timeline.length, run: clone(project.run), exports: clone(project.exports) })) };
  }
  async function normalizeTimeline(environmentId, rows, previous = [], maximum = MAX_SCENES, ownRows = previous) {
    if (!Array.isArray(rows) || rows.length > maximum) throw fail(400, `This clip collection can contain up to ${maximum} clips.`);
    const ids = new Set(), fresh = new Map(), output = [];
    for (const [index, row] of rows.entries()) {
      if (!plain(row) || Object.keys(row).some(key => !['id', 'name', 'source', 'trimStart', 'trimEnd', 'sourceInfo', 'refreshSource'].includes(key)) || row.refreshSource !== undefined && typeof row.refreshSource !== 'boolean') throw fail(400, 'Provide a timeline clip source and trim range.');
      const id = identifier(row.id, 'timeline clip'); if (ids.has(id)) throw fail(400, 'Timeline clip IDs must be unique.'); ids.add(id);
      const source = timelineSource(row.source), key = sourceKey(source), prior = ownRows.find(item => item.id === id && sourceKey(item.source) === key);
      const requested = typeof row.sourceInfo?.revision === 'string' ? row.sourceInfo.revision : null;
      // An existing instance retains its own revision even when its bin source
      // has been refreshed. New imports inspect today's source; explicit copies
      // may select a revision already held by a trusted project record.
      let info = row.refreshSource ? null : prior?.sourceInfo || (requested ? previous.find(item => sourceKey(item.source) === key && item.sourceInfo?.revision === requested)?.sourceInfo : null);
      if (!info && requested && !row.refreshSource) throw fail(409, 'This clip version is no longer recorded in the project. Add its current source again.');
      if (!info) info = fresh.get(key);
      if (!info) {
        if (source.kind === 'job') {
          const job = normalizeJob(await getJob(environmentId, source.promptId), environmentId), file = job.files?.[source.fileIndex];
          if (job.status !== 'complete' || !file || !/\.(mp4|webm|mov)$/i.test(file.filename || '') || file.mimeType && !file.mimeType.startsWith('video/')) throw fail(409, 'Insert a completed video result into the timeline.');
          info = sourceInfo(file);
        } else if (!media.probe) throw fail(409, 'Video asset inspection is unavailable.');
        if (media.probe) info = sourceInfo(await media.probe(environmentId, { source }));
        fresh.set(key, info);
      }
      output.push({ id, name: label(row.name, `Clip ${index + 1}`), source, ...trimRange(row, info.duration), sourceInfo: clone(info) });
    }
    return output;
  }
  async function normalizeClips(environmentId, rows, previous = [], ownRows = previous) {
    if (!Array.isArray(rows) || rows.some(row => !plain(row) || Object.keys(row).some(key => !['id', 'name', 'source', 'sourceInfo', 'refreshSource', 'addedAt'].includes(key)))) throw fail(400, 'Provide clip bin items with recorded sources.');
    return (await normalizeTimeline(environmentId, rows.map(({ addedAt, ...row }) => row), previous, MAX_CLIPS, ownRows)).map(({ trimStart, trimEnd, ...clip }) => {
      const prior = ownRows.find(row => row.id === clip.id && sourceKey(row.source) === sourceKey(clip.source));
      return { ...clip, ...(prior ? prior.addedAt ? { addedAt: prior.addedAt } : {} : { addedAt: now() }) };
    });
  }
  async function normalizeClipNames(environmentId, rows, project, previous = project) {
    const names = clipNames(rows);
    const trustedSources = new Set([project, previous].flatMap(value => [...value.clips, ...value.timeline, ...(value.clipNames || [])].map(item => sourceKey(item.source))));
    const trustedJobs = new Set([project, previous].flatMap(value => value.scenes.flatMap(scene => scene.candidates.map(candidate => candidate.promptId))));
    const checkedJobs = new Set();
    for (const row of names) {
      const source = row.source;
      if (trustedSources.has(sourceKey(source))) continue;
      if (source.kind === 'job') {
        if (trustedJobs.has(source.promptId) || checkedJobs.has(source.promptId)) continue;
        const job = normalizeJob(await getJob(environmentId, source.promptId), environmentId);
        if (job.promptId !== source.promptId || job.environmentId !== environmentId || job.origin !== 'composer-video') throw fail(409, 'This video job does not belong to the project environment.');
        checkedJobs.add(source.promptId);
      } else {
        if (!media.probe) throw fail(409, 'Video asset inspection is unavailable.');
        await media.probe(environmentId, { source });
      }
    }
    return names;
  }
  async function normalizeHiddenJobs(environmentId, rows, project) {
    const ids = hiddenJobIds(rows), previous = new Set(project.hiddenJobIds);
    for (const id of ids) {
      // Previously hidden jobs may have been pruned from global history. Their
      // project-scoped presentation choice does not depend on live ComfyUI.
      if (previous.has(id)) continue;
      const job = normalizeJob(await getJob(environmentId, id), environmentId);
      if (job.promptId !== id || job.environmentId !== environmentId || job.origin !== 'composer-video') throw fail(409, 'This video job does not belong to the project environment.');
      if (!TERMINAL.has(job.status)) throw fail(409, 'Wait for this video job to finish before removing it from the clip bin.');
    }
    return ids;
  }
  async function normalizeScenes(environmentId, rows, prior = []) {
    if (!Array.isArray(rows) || rows.length < 1 || rows.length > MAX_SCENES) throw fail(400, `A video project needs 1 to ${MAX_SCENES} scenes.`);
    const ids = new Set(), output = [];
    for (const [index, row] of rows.entries()) {
      if (!plain(row)) throw fail(400, 'Each scene must be an object.');
      const id = identifier(row.id, 'scene ID'); if (ids.has(id)) throw fail(400, 'Scene IDs must be unique.'); ids.add(id);
      const previous = prior.find(scene => scene.id === id);
      const numbered = numberTakes({ candidates: clone(previous?.candidates || []), nextTakeNumber: previous?.nextTakeNumber });
      const candidates = numbered.candidates;
      let selectedCandidateId = row.selectedCandidateId || null;
      if (row.importPromptId) {
        const promptId = identifier(row.importPromptId, 'imported video job');
        if (!candidates.some(item => item.promptId === promptId)) {
          const job = normalizeJob(await getJob(environmentId, promptId), environmentId);
          if (job.status !== 'complete') throw fail(409, 'Only completed video results can be imported as a scene.');
          videoFile(job); appendTake(numbered, job);
        }
        selectedCandidateId = promptId;
      }
      if (selectedCandidateId && !candidates.some(item => item.promptId === selectedCandidateId)) throw fail(400, 'A scene can only select one of its recorded results.');
      if (row.candidates && (!Array.isArray(row.candidates) || row.candidates.some(candidate => !candidates.some(item => item.promptId === candidate?.promptId)))) throw fail(400, 'Generated scene results cannot be supplied by the client.');
      const trimStart = row.trimStart ?? 0, trimEnd = row.trimEnd ?? null;
      if (!Number.isFinite(trimStart) || trimStart < 0 || trimStart > 86400 || (trimEnd !== null && (!Number.isFinite(trimEnd) || trimEnd <= trimStart || trimEnd > 86400))) throw fail(400, 'Choose a trim end after the trim start.');
      let continuation = null;
      if (row.continuation) {
        if (!plain(row.continuation)) throw fail(400, 'The continuation source is invalid.');
        continuation = row.continuation.timelineId
          ? { timelineId: identifier(row.continuation.timelineId, 'continuation timeline clip') }
          : { sceneId: identifier(row.continuation.sceneId, 'continuation scene'), candidateId: row.continuation.candidateId ? identifier(row.continuation.candidateId, 'continuation result') : null };
      }
      if (candidates.length > MAX_CANDIDATES) throw fail(409, 'This scene has too many takes. Start a new scene for more variations.');
      output.push({ id, name: label(row.name, `Scene ${index + 1}`), settings: settings(row.settings ?? previous?.settings ?? {}), random: row.random !== false, continuation, selectedCandidateId, trimStart, trimEnd, candidates, nextTakeNumber: numbered.nextTakeNumber });
    }
    for (const [index, scene] of output.entries()) if (scene.continuation && !scene.continuation.timelineId) {
      const source = output.slice(0, index).find(item => item.id === scene.continuation.sceneId);
      if (!source) throw fail(400, 'A continuation must refer to an earlier scene in this timeline.');
      if (scene.continuation.candidateId && !source.candidates.some(candidate => candidate.promptId === scene.continuation.candidateId)) throw fail(400, 'The continuation result is not recorded in its source scene.');
    }
    return output;
  }
  async function create(environmentId, body = {}) {
    getEnvironment(environmentId);
    if (!plain(body)) throw fail(400, 'Provide a project name and starting scene.');
    return lock('collection', async () => {
      if (projects.size >= MAX_PROJECTS) throw fail(409, 'The saved video project limit has been reached.');
      const id = randomUUID(), timestamp = now();
      const rows = body.scenes || [{ id: randomUUID(), name: 'Scene 1', settings: body.draft || {}, random: body.random !== false }];
      const clips = await normalizeClips(environmentId, body.clips || []);
      const project = { schemaVersion: 2, id, environmentId, name: label(body.name, 'Untitled video'), autoReleaseMemory: autoRelease(body.autoReleaseMemory), revision: 1, createdAt: timestamp, updatedAt: timestamp, scenes: await normalizeScenes(environmentId, rows), clips, timeline: await normalizeTimeline(environmentId, body.timeline || [], clips, MAX_SCENES, []), clipNames: [], hiddenJobIds: [], run: null, runs: [], exports: [] };
      project.clipNames = await normalizeClipNames(environmentId, body.clipNames === undefined ? [] : body.clipNames, project);
      project.hiddenJobIds = await normalizeHiddenJobs(environmentId, body.hiddenJobIds === undefined ? [] : body.hiddenJobIds, project);
      applyClipNames(project);
      checkTimelinePlans(project);
      await write(project); projects.set(id, project); return dto(project);
    });
  }
  async function refresh(environmentId, projectId) {
    const snapshot = owned(environmentId, projectId);
    const pendingCandidates = snapshot.scenes.flatMap(scene => scene.candidates).filter(candidate => ACTIVE.has(candidate.status) || candidate.status === 'complete' && !candidate.files?.length);
    const ids = [...new Set(pendingCandidates.map(candidate => candidate.promptId))];
    if (!ids.length) return dto(snapshot);
    const fetched = await Promise.all(ids.map(async promptId => {
      try { return [promptId, normalizeJob(await getJob(environmentId, promptId), environmentId)]; }
      catch (error) { return [promptId, { connectionError: error.message }]; }
    }));
    return commit(environmentId, projectId, project => {
      let changed = false;
      for (const scene of project.scenes) for (const candidate of scene.candidates) {
        const value = fetched.find(([id]) => id === candidate.promptId)?.[1]; if (!value) continue;
        const next = value.promptId ? { ...value, takeNumber: candidate.takeNumber, settings: candidate.settings || value.settings, continuation: candidate.continuation || null, ...(candidate.runId ? { runId: candidate.runId } : {}) } : { ...candidate, ...value };
        if (JSON.stringify(next) !== JSON.stringify(candidate)) { Object.keys(candidate).forEach(key => delete candidate[key]); Object.assign(candidate, next); changed = true; }
      }
      return changed;
    }, { bump: false });
  }
  async function get(environmentId, projectId) { return refresh(environmentId, projectId); }
  async function save(environmentId, projectId, body) {
    const revision = requireRevision(body);
    return commit(environmentId, projectId, async project => {
      if (active(project)) throw fail(409, 'Wait for this project to finish or stop its sequence before editing scenes.');
      const trusted = { scenes: project.scenes, clips: project.clips, timeline: project.timeline, clipNames: project.clipNames };
      if (body.scenes !== undefined) project.scenes = await normalizeScenes(environmentId, body.scenes, project.scenes);
      if (body.clips !== undefined) project.clips = await normalizeClips(environmentId, body.clips, [...project.clips, ...project.timeline], project.clips);
      if (body.timeline !== undefined) project.timeline = await normalizeTimeline(environmentId, body.timeline, [...project.clips, ...project.timeline], MAX_SCENES, project.timeline);
      if (body.clipNames !== undefined) project.clipNames = await normalizeClipNames(environmentId, body.clipNames, project, trusted);
      if (body.hiddenJobIds !== undefined) project.hiddenJobIds = await normalizeHiddenJobs(environmentId, body.hiddenJobIds, project);
      applyClipNames(project);
      checkTimelinePlans(project);
      project.name = label(body.name, project.name);
      if (body.autoReleaseMemory !== undefined) project.autoReleaseMemory = autoRelease(body.autoReleaseMemory);
    }, { revision });
  }
  async function removeTake(environmentId, projectId, body) {
    const revision = requireRevision(body);
    if (Object.keys(body).some(key => !['revision', 'sceneId', 'promptId'].includes(key))) throw fail(400, 'Provide the project revision, scene and take to remove.');
    const sceneId = identifier(body.sceneId, 'scene ID'), promptId = identifier(body.promptId, 'video job');
    return commit(environmentId, projectId, project => {
      if (active(project)) throw fail(409, 'Wait for this project to finish or stop its sequence before removing a take.');
      const source = project.scenes.find(scene => scene.id === sceneId);
      if (!source) throw fail(404, 'This scene does not belong to the selected project.');
      numberTakes(source);
      const candidate = source.candidates.find(item => item.promptId === promptId);
      if (!candidate) throw fail(404, 'This take does not belong to the selected scene.');
      if (!TERMINAL.has(candidate.status)) throw fail(409, 'Wait for this take to finish before removing it.');
      if (project.timeline.some(item => item.source.kind === 'job' && item.source.promptId === promptId)) throw fail(409, 'This take is used in the timeline. Remove its timeline clips first.');
      for (const scene of project.scenes) {
        const planned = scene.continuation;
        // Continuations execute from the source scene's current selection. Its
        // recorded candidate ID also remains a reference when selection changes.
        if (planned?.sceneId === sceneId && (planned.candidateId === promptId || source.selectedCandidateId === promptId)) {
          throw fail(409, `This take is used by the continuation of ${scene.name}. Change or remove that continuation first.`);
        }
        if (scene.candidates.some(item => item.continuation?.sceneId === sceneId && item.continuation.candidateId === promptId || item.continuation?.source?.kind === 'job' && item.continuation.source.promptId === promptId)) {
          throw fail(409, `A generated take in ${scene.name} records this continuation source. Remove the dependent take first.`);
        }
      }
      if (!project.hiddenJobIds.includes(promptId)) {
        if (project.hiddenJobIds.length >= MAX_HIDDEN_JOBS) throw fail(409, 'This project has reached its hidden clip limit. Start another project to continue organizing clips.');
        project.hiddenJobIds.push(promptId);
      }
      source.candidates = source.candidates.filter(item => item.promptId !== promptId);
      if (source.selectedCandidateId === promptId) {
        const remaining = [...source.candidates].reverse();
        source.selectedCandidateId = (remaining.find(item => item.status === 'complete') || remaining.find(item => TERMINAL.has(item.status)))?.promptId || null;
        source.trimStart = 0; source.trimEnd = null;
      }
      // Remove clip-bin membership only. Jobs, exported sequences and actual
      // media keep their original provenance and remain available in history.
    }, { revision });
  }
  function launch(projectId, kind, operation) {
    const controller = new AbortController();
    const promise = Promise.resolve().then(() => operation(controller.signal));
    const workerId = randomUUID();
    workers.set(workerId, { controller, promise, kind, projectId });
    promise.catch(() => {}).finally(() => workers.delete(workerId));
  }
  function delay(signal) {
    if (signal.aborted) return Promise.reject(signal.reason || new Error('Stopped.'));
    return new Promise((resolve, reject) => {
      const cleanup = () => signal.removeEventListener('abort', abort);
      const timer = setTimeout(() => { cleanup(); resolve(); }, Math.max(1, pollMs)); timer.unref?.();
      const abort = () => { clearTimeout(timer); cleanup(); reject(signal.reason || new Error('Stopped.')); };
      signal.addEventListener('abort', abort, { once: true });
    });
  }
  async function finishRun(environmentId, projectId, runId, status, error) {
    let finished = false;
    const result = await commit(environmentId, projectId, project => {
      if (project.run?.id !== runId || !RUNNING.has(project.run.status)) return false;
      finished = true;
      Object.assign(project.run, { status, currentSceneId: null, finishedAt: now(), error: error || null });
      project.runs = [...(project.runs || []).filter(run => run.id !== runId), clone(project.run)].slice(-100);
      notify('video-project-run', project, project.run);
    });
    // Keep loaded weights across scenes; unload only after this entire run is
    // durably finished and only when the shared Comfy queue is idle.
    if (finished && !closed && status !== 'interrupted' && result.autoReleaseMemory && releaseMemory) {
      let released;
      try { released = await releaseMemory(environmentId); }
      catch (failure) { released = { requested: false, reason: 'error', error: failure.message }; }
      return commit(environmentId, projectId, project => {
        const record = project.runs.find(run => run.id === runId);
        if (record) record.memoryRelease = released;
        if (project.run?.id === runId) project.run.memoryRelease = released;
      }, { bump: false });
    }
    return result;
  }
  async function runSequence(environmentId, projectId, runId, signal) {
    try {
      const run = owned(environmentId, projectId).run;
      for (const sceneId of run.sceneIds) {
        if (signal.aborted || closed) throw new Error('AWIW is shutting down.');
        const current = owned(environmentId, projectId);
        if (current.run?.id !== runId) return;
        if (current.run.status === 'stopping') { await finishRun(environmentId, projectId, runId, 'canceled'); return; }
        const scene = clone(current.scenes.find(item => item.id === sceneId)), sceneSettings = clone(scene.settings);
        let dependency = null;
        await commit(environmentId, projectId, project => { project.run.currentSceneId = sceneId; project.run.currentPromptId = null; project.run.phase = 'preparing'; }, { bump: false });
        if (scene.continuation?.timelineId) {
          const clip = current.timeline.find(item => item.id === scene.continuation.timelineId);
          if (!clip) throw fail(409, 'The continuation timeline clip is no longer available.');
          const fps = clip.sourceInfo?.fps || 24;
          const time = clip.trimEnd === null ? undefined : Math.max(clip.trimStart, clip.trimEnd - 1 / fps);
          const frame = await media.frame(environmentId, { source: clone(clip.source), ...(clip.sourceInfo?.revision ? { sourceRevision: clip.sourceInfo.revision } : {}), ...(time !== undefined ? { time } : {}), signal });
          const image = await sources.source(environmentId, { dataUrl: frame.dataUrl, name: `Continue ${clip.name}.png` });
          Object.assign(sceneSettings, { mode: 'image', sourceId: image.id });
          dependency = { timelineId: clip.id, source: clone(clip.source), trimStart: clip.trimStart, trimEnd: clip.trimEnd, ...(clip.sourceInfo?.revision ? { sourceRevision: clip.sourceInfo.revision } : {}) };
        } else if (scene.continuation) {
          const source = current.scenes.find(item => item.id === scene.continuation.sceneId), candidate = candidateFor(source), { fileIndex } = videoFile(candidate);
          const fps = candidate.settings?.fps || 24;
          const time = source.trimEnd === null ? undefined : Math.max(source.trimStart, source.trimEnd - 1 / fps);
          const frame = await media.frame(environmentId, { promptId: candidate.promptId, fileIndex, ...(time !== undefined ? { time } : {}), signal });
          const image = await sources.source(environmentId, { dataUrl: frame.dataUrl, name: `Continue ${source.name}.png` });
          Object.assign(sceneSettings, { mode: 'image', sourceId: image.id });
          dependency = { sceneId: source.id, candidateId: candidate.promptId, trimEnd: source.trimEnd, fileIndex };
        }
        if (scene.random) sceneSettings.seed = randomInt(0, 2 ** 32);
        if (signal.aborted || closed) throw new Error('AWIW is shutting down.');
        if (owned(environmentId, projectId).run.status === 'stopping') { await finishRun(environmentId, projectId, runId, 'canceled'); return; }
        await commit(environmentId, projectId, project => { project.run.phase = 'submitting'; }, { bump: false });
        const submitted = await generate(environmentId, { settings: sceneSettings });
        const promptId = submitted.job?.promptId || submitted.prompt_id || submitted.promptId;
        if (!promptId) throw fail(502, 'ComfyUI did not return a job ID. Check recent results before trying this scene again.');
        let candidate = normalizeJob(submitted.job || { promptId, environmentId, status: 'queued', files: [] }, environmentId);
        candidate.settings = clone(submitted.settings || candidate.settings || sceneSettings);
        if (submitted.graph) candidate.graph = clone(submitted.graph);
        candidate.continuation = dependency;
        candidate.runId = runId;
        await commit(environmentId, projectId, project => {
          const target = project.scenes.find(item => item.id === sceneId);
          appendTake(target, candidate); target.selectedCandidateId = promptId; target.trimStart = 0; target.trimEnd = null;
          if (dependency) target.continuation = dependency.timelineId ? { timelineId: dependency.timelineId } : { sceneId: dependency.sceneId, candidateId: dependency.candidateId };
          project.run.currentPromptId = promptId; project.run.phase = 'generating';
        });
        if (owned(environmentId, projectId).run.status === 'stopping') await cancelCurrent(environmentId, projectId, promptId);
        let awaitingFiles = 0;
        while (true) {
          if (signal.aborted || closed) throw new Error('AWIW is shutting down.');
          await refresh(environmentId, projectId);
          candidate = owned(environmentId, projectId).scenes.find(item => item.id === sceneId).candidates.find(item => item.promptId === promptId);
          if (candidate.connectionError) throw fail(503, `The scene job may still be running. ${candidate.connectionError}`);
          if (TERMINAL.has(candidate.status)) {
            if (candidate.status !== 'complete' || candidate.files?.length) break;
            if (++awaitingFiles >= 20) throw fail(409, 'The scene completed, but its output files are not available yet. Refresh its results before generating again.');
          }
          await delay(signal);
        }
        if (candidate.status !== 'complete') throw fail(409, candidate.error || `The scene ended with status ${candidate.status}.`);
        videoFile(candidate);
      }
      await finishRun(environmentId, projectId, runId, 'complete');
    } catch (error) {
      const project = owned(environmentId, projectId);
      const status = closed || signal.aborted ? 'interrupted' : project.run?.status === 'stopping' ? 'canceled' : 'failed';
      await finishRun(environmentId, projectId, runId, status, error.message).catch(() => {});
    }
  }
  async function generateProject(environmentId, projectId, body) {
    const revision = requireRevision(body);
    if (!Array.isArray(body.sceneIds) || !body.sceneIds.length || body.sceneIds.length > MAX_SCENES || new Set(body.sceneIds).size !== body.sceneIds.length) throw fail(400, 'Choose one or more different scenes to generate.');
    await refresh(environmentId, projectId);
    const runId = randomUUID();
    const result = await commit(environmentId, projectId, project => {
      if (active(project)) throw fail(409, 'This project already has an active sequence or export.');
      if (project.scenes.some(scene => scene.candidates.some(candidate => ACTIVE.has(candidate.status)))) throw fail(409, 'A recorded scene job is still queued or running. Check it before starting another sequence.');
      if (body.sceneIds.some(id => !project.scenes.some(scene => scene.id === id))) throw fail(400, 'A selected scene is not part of this project.');
      const selected = project.scenes.filter(scene => body.sceneIds.includes(scene.id));
      if (selected.some(scene => scene.candidates.length >= MAX_CANDIDATES)) throw fail(409, 'A selected scene has too many takes. Start a new scene for more variations.');
      project.run = { id: runId, status: 'running', sceneIds: selected.map(scene => scene.id), currentSceneId: null, currentPromptId: null, phase: 'preparing', startedAt: now(), error: null };
      notify('video-project-run', project, project.run);
    }, { revision });
    launch(projectId, 'generation', signal => runSequence(environmentId, projectId, runId, signal)); return result;
  }
  async function cancelCurrent(environmentId, projectId, promptId) {
    try { await cancelJob(environmentId, promptId); await refresh(environmentId, projectId); }
    catch (error) { await commit(environmentId, projectId, next => { next.run.error = `The remaining scenes were stopped, but the current job could not be canceled: ${error.message}`; }, { bump: false }); }
  }
  async function stop(environmentId, projectId) {
    const project = owned(environmentId, projectId);
    if (!RUNNING.has(project.run?.status)) return dto(project);
    await commit(environmentId, projectId, next => { if (RUNNING.has(next.run?.status)) next.run.status = 'stopping'; });
    const current = owned(environmentId, projectId), promptId = current.run.currentPromptId;
    if (promptId) await cancelCurrent(environmentId, projectId, promptId);
    return dto(owned(environmentId, projectId));
  }
  async function exportProject(environmentId, projectId, body) {
    const revision = requireRevision(body), exportId = randomUUID(); let clips;
    const format = body.format ?? 'mp4';
    if (!FORMATS.has(format)) throw fail(400, 'Choose MP4, WebM, AVI or animated WebP.');
    for (const key of ['width', 'height', 'fps']) if (body[key] !== undefined && (!Number.isFinite(body[key]) || body[key] <= 0)) throw fail(400, `Choose a positive export ${key}.`);
    const result = await commit(environmentId, projectId, project => {
      if (active(project)) throw fail(409, 'Wait for the current sequence or export to finish.');
      if (project.exports.length >= 32) throw fail(409, 'This project already has 32 exports. Create another project for more exports.');
      if (!project.timeline.length) throw fail(409, 'Insert at least one clip into the timeline before exporting.');
      clips = project.timeline.map(clip => ({ timelineId: clip.id, source: clone(clip.source), trimStart: clip.trimStart, trimEnd: clip.trimEnd, ...(clip.sourceInfo?.revision ? { sourceRevision: clip.sourceInfo.revision } : {}) }));
      project.exports.push({ id: exportId, status: 'exporting', projectId, format, createdAt: now(), projectRevision: project.revision, clips: clone(clips) });
      notify('video-project-export', project, project.exports.at(-1));
    }, { revision });
    launch(projectId, 'export', async signal => {
      try {
        const exported = await media.export(environmentId, { projectId, exportId, name: result.name, clips, format, ...Object.fromEntries(['width', 'height', 'fps'].filter(key => body[key] !== undefined).map(key => [key, body[key]])), signal });
        await commit(environmentId, projectId, project => {
          const record = project.exports.find(item => item.id === exportId); Object.assign(record, exported, { id: exportId, status: 'complete', finishedAt: now() });
          notify('video-project-export', project, record);
        });
      } catch (error) {
        await commit(environmentId, projectId, project => {
          const record = project.exports.find(item => item.id === exportId);
          Object.assign(record, { status: signal.aborted || closed ? 'interrupted' : 'failed', error: error.message, finishedAt: now() });
          notify('video-project-export', project, record);
        }).catch(() => {});
      }
    }); return result;
  }
  async function handle({ method, path, body = {} }) {
    const match = path.match(/^\/api\/comfy\/environments\/([^/]+)\/video\/projects(?:\/([^/]+)(?:\/(save|generate|stop|export|takes\/remove))?)?$/);
    if (!match) return null;
    const [, environmentId, projectId, action] = match; getEnvironment(environmentId);
    if (!projectId && method === 'GET') return { data: await runOperation(() => list(environmentId)) };
    if (!projectId && method === 'POST') return { status: 201, data: await runOperation(() => create(environmentId, body)) };
    if (projectId && !action && method === 'GET') return { data: await runOperation(() => get(environmentId, projectId)) };
    const operations = { save, generate: generateProject, stop, export: exportProject, 'takes/remove': removeTake };
    if (projectId && action && method === 'POST') return { ...(action === 'generate' || action === 'export' ? { status: 202 } : {}), data: await runOperation(() => operations[action](environmentId, projectId, body)) };
    throw fail(405, 'This video project action does not support that method.');
  }
  return {
    list: env => runOperation(() => list(env)), create: (env, body) => runOperation(() => create(env, body)), get: (env, id) => runOperation(() => get(env, id)),
    save: (env, id, body) => runOperation(() => save(env, id, body)), generate: (env, id, body) => runOperation(() => generateProject(env, id, body)),
    removeTake: (env, id, body) => runOperation(() => removeTake(env, id, body)),
    stop: (env, id) => runOperation(() => stop(env, id)), exportProject: (env, id, body) => runOperation(() => exportProject(env, id, body)), handle,
    busy: env => [...projects.values()].some(project => (!env || project.environmentId === env) && active(project)),
    activityEvents: () => [...projects.values()].flatMap(project => [...(project.runs || []).filter(run => run.id !== project.run?.id), ...(project.run ? [project.run] : [])].map(run => activityEvent('video-project-run', project, run)).concat(project.exports.map(record => activityEvent('video-project-export', project, record)))),
    referencedPromptIds: env => new Set([...projects.values()].filter(project => !env || project.environmentId === env).flatMap(project => [
      ...project.scenes.flatMap(scene => scene.candidates.flatMap(candidate => [candidate.promptId, ...(candidate.continuation?.source?.kind === 'job' ? [candidate.continuation.source.promptId] : [])])),
      ...project.timeline.filter(clip => clip.source.kind === 'job').map(clip => clip.source.promptId),
      ...project.clips.filter(clip => clip.source.kind === 'job').map(clip => clip.source.promptId),
      ...project.clipNames.filter(clip => clip.source.kind === 'job').map(clip => clip.source.promptId),
      ...project.exports.flatMap(record => (record.clips || []).flatMap(clip => clip.source?.kind === 'job' ? [clip.source.promptId] : clip.promptId ? [clip.promptId] : [])),
      ...(project.run?.currentPromptId ? [project.run.currentPromptId] : []),
    ])),
    referencedAssetIds: () => new Set([...projects.values()].flatMap(project => [
      ...project.timeline.filter(clip => clip.source.kind === 'asset').map(clip => clip.source.assetId),
      ...project.clips.filter(clip => clip.source.kind === 'asset').map(clip => clip.source.assetId),
      ...project.scenes.flatMap(scene => scene.candidates.flatMap(candidate => candidate.continuation?.source?.kind === 'asset' ? [candidate.continuation.source.assetId] : [])),
      ...project.exports.flatMap(record => (record.clips || []).flatMap(clip => clip.source?.kind === 'asset' ? [clip.source.assetId] : [])),
    ])),
    close() {
      if (closing) return closing; closed = true;
      for (const worker of workers.values()) worker.controller.abort(new Error('AWIW is shutting down.'));
      closing = Promise.allSettled([...pending]).then(async () => {
        for (const worker of workers.values()) worker.controller.abort(new Error('AWIW is shutting down.'));
        await Promise.allSettled([...workers.values()].map(worker => worker.promise));
        await Promise.allSettled([...locks.values()]);
      }); return closing;
    },
  };
}
