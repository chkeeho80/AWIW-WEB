import { copyTokens } from './storage-cleanup.mjs';
import { isObject as object } from './plain-values.mjs';
import { promises as fs, constants } from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { createAtomicStateStore } from './atomic-state-store.mjs';
import { createWorksStore } from './works-store.mjs';
import { isDeepStrictEqual } from 'node:util';
import { createVideoEditMedia, readVideoEditFontInfo } from './edit-video-media.mjs';
import { VIDEO_EDIT_DEFAULTS, VIDEO_EDIT_LIMITS, normalizeVideoEditSettings, videoEditRange } from './edit-video-settings.mjs';
import { LOOK_FONT_FILES, songCaptions } from './edit-video-captions.mjs';
import { CAPTION_LOOKS } from '../shared/caption-looks.js';
import { fittingGain } from './director-canvas-join.mjs';
import { mediaToolPath } from './media-tools.mjs';
import {validateVideoEditUpscaleGeometry,videoEditUpscaleSelection} from './edit-video-upscale.mjs';
import {createVideoEditWaveforms,normalizeVideoEditWaveformQuery} from './edit-video-waveform.mjs';
import { fileSignature as signature, caseKey as key } from './file-paths.mjs';
import { fail } from './app-error.mjs';
import { clearAway } from './clear-away.mjs';
import { troubleText } from './file-trouble.mjs';
import { AUDIO_MIME, IMAGE_MIME, VIDEO_MIME } from './media-types.mjs';
import { hashFile } from './file-digest.mjs';

export const VIDEO_EDIT_STATE_MAX_BYTES = 64 * 1024 ** 2;
const RENDER_METADATA_RESERVE_BYTES = 8192, UPLOAD_METADATA_RESERVE_BYTES = 2048;
const strict = (body, keys) => { if (!object(body) || Object.keys(body).some(key => !keys.includes(key))) throw fail(400, 'Provide only the documented video editing fields.'); return body; };
const digest = value => createHash('sha256').update(value).digest('hex');
const id = (value, prefix) => typeof value === 'string' && new RegExp(`^${prefix}_[a-f0-9-]{36}$`).test(value);
const requestId = value => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
// What a source or an upload may be, with its files. A kept picture is always the PNG made from it.
const KINDS = { video: VIDEO_MIME, image: IMAGE_MIME, audio: AUDIO_MIME };
const UPLOAD_BYTES = { video: VIDEO_EDIT_LIMITS.uploadBytes, image: VIDEO_EDIT_LIMITS.imageBytes, audio: VIDEO_EDIT_LIMITS.soundBytes };
const active = job => ['queued', 'running'].includes(job.status);
const cleanName = (value, fallback = 'Video edit') => {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || value.length > 200 || /[\x00-\x1f]/.test(value)) throw fail(400, 'Choose a name up to 200 characters.');
  return value.replace(/[<>:"/\\|?*]/g, ' ').replace(/[. ]+$/g, '').trim().slice(0, 120) || fallback;
};
async function anchor(directory, create = true) {
  if (typeof directory !== 'string' || !path.isAbsolute(directory) || directory.length > 2048 || directory.includes('\0')) throw fail(400, 'Choose an absolute output folder.');
  const target = path.resolve(directory); let current = path.parse(target).root;
  for (const part of path.relative(current, target).split(path.sep).filter(Boolean)) {
    current = path.join(current, part); let stat;
    try { stat = await fs.lstat(current); } catch (error) { if (error.code !== 'ENOENT' || !create) throw error; await fs.mkdir(current); stat = await fs.lstat(current); }
    if (!stat.isDirectory() || stat.isSymbolicLink() || key(await fs.realpath(current)) !== key(current)) throw fail(403, 'Editing storage and output folders cannot contain redirected folders.');
  }
  const initial = await fs.lstat(target), root = await fs.realpath(target);
  return { root, owned(name) { if (typeof name !== 'string' || path.basename(name) !== name || name === '.' || name === '..') throw fail(403, 'Invalid editing file identifier.'); return path.join(root, name); }, async guard() {
    const stat = await fs.lstat(target); if (!stat.isDirectory() || stat.isSymbolicLink() || stat.dev !== initial.dev || stat.ino !== initial.ino || key(await fs.realpath(target)) !== key(root)) throw fail(409, 'The editing folder moved. Restore it before continuing.');
  } };
}

// This owner uses registered-original snapshots and private uploads. It never
// accepts an input path, URL, FFmpeg option or arbitrary filter from a caller.
export async function createVideoEditService({ directory, worksDirectory, memoryHistory, outputDirectory, resolveAssetFile, resolveAudioFile, readImageAsset, signatureLayer, indexVideoAsset, onActivity = () => {}, fontsDirectory,
  colorMatch, songLines, songHeard, songWords, upscale, waveformOptions={}, media: providedMedia, clock = () => Date.now(), stateBytesLimit = VIDEO_EDIT_STATE_MAX_BYTES, ...mediaOptions } = {}) {
  // The trusted factory may lower the ceiling for bounded installations/tests;
  // neither HTTP nor MCP can raise it beyond the durable reader's hard limit.
  if (!Number.isSafeInteger(stateBytesLimit) || stateBytesLimit < 4096 || stateBytesLimit > VIDEO_EDIT_STATE_MAX_BYTES) throw fail(500, 'Invalid video editing history size limit.');
  const storage = await anchor(directory), sources = await anchor(path.join(storage.root, 'sources'));
  const uploads = await anchor(path.join(storage.root, 'uploads')), jobs = await anchor(path.join(storage.root, 'jobs')), output = await anchor(outputDirectory);
  const stateFile = storage.owned('state.json'); let state = { version: 1, sources: [], uploads: [], works: [], jobs: [] };
  const interrupted = [];
  try {
    const stat = await fs.lstat(stateFile); if (!stat.isFile() || stat.isSymbolicLink() || stat.size > VIDEO_EDIT_STATE_MAX_BYTES) throw fail(409, 'Video editing history needs recovery.');
    const loaded = JSON.parse(await fs.readFile(stateFile, 'utf8'));
    if (loaded.version !== 1 || !['sources', 'uploads', 'works', 'jobs'].every(name => Array.isArray(loaded[name]))) throw fail(409, 'Video editing history has an unsupported format.');
    for (const source of loaded.sources) if (!id(source.id, 'evs') || !Object.hasOwn(KINDS, source.mediaType) || !/^[a-f0-9]{64}$/.test(source.revision || '') || !Object.hasOwn(source.mediaType === 'image' ? { '.png': 'image/png' } : KINDS[source.mediaType], source.extension)) throw fail(409, 'Video editing source history needs recovery.');
    for (const work of loaded.works) { if (!id(work.id, 'evw') || !Number.isInteger(work.revision)) throw fail(409, 'Video editing work history needs recovery.'); normalizeVideoEditSettings(work.settings); }
    for (const job of loaded.jobs) if (!id(job.id, 'evj') || !id(job.workId, 'evw') || !['mp4', 'webm'].includes(job.settings?.output?.format)) throw fail(409, 'Video editing result history needs recovery.');
    for (const item of loaded.uploads) if (!id(item.id, 'evu') || !Object.hasOwn(KINDS, item.mediaType) || !Object.hasOwn(KINDS[item.mediaType], item.extension)) throw fail(409, 'Video upload history needs recovery.');
    state = loaded;
    for (const job of state.jobs) if (active(job)) { interrupted.push(job); job.status = 'failed'; job.error = { code: 'edit_interrupted', message: 'The app stopped before this render finished. Its source and editing settings were preserved.' }; }
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  // The works themselves live in works.sqlite3 with the other saved works (2026-12-16); sources, uploads and render
  // records stay in state.json. Brought in once and compared; the old state.json is kept as state.json.moved-<time>.
  let works = null;
  if (worksDirectory) {
    works = createWorksStore({ dataDir: worksDirectory });
    if (works.has('edit-video')) {
      // Once moved, state.json keeps no works: the database is the only copy, so a failed read keeps it and stops here.
      try { state.works = works.read('edit-video').state.items; }
      catch (error) { works.close(); throw fail(503, 'The video editing works could not be read from works.sqlite3. They were kept unchanged; restart AWIW before editing videos. (' + error.message + ')'); }
    } else try {
      // Only the copy brought in just now is undone; state.json still holds these works.
      works.bringIn('edit-video', { revision: 0, state: { items: state.works } }, 'edit-video/state.json');
      if (!isDeepStrictEqual(works.read('edit-video').state.items, state.works)) throw new Error('The video editing works did not read back the same from the database.');
      try { await fs.copyFile(stateFile, stateFile + '.moved-' + new Date().toISOString().replace(/[:.]/g, '-')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    } catch (error) { console.error('AWIW video editing works stay in state.json:', error.message); try { works.forget('edit-video'); } catch {} works.close(); works = null; }
  }
  const fileState = () => works ? { ...state, works: [] } : state;
  const store = createAtomicStateStore({ path: stateFile, initialState: fileState() });
  const media = providedMedia || createVideoEditMedia(mediaOptions), pending = new Set(), controllers = new Map(), measuring = new Set(), fontCache = new Map(), jobQueue = [];
  const waveformScratch=await anchor(storage.owned('waveforms'));
  for(const name of await fs.readdir(waveformScratch.root))if(/^lyrics-[0-9a-f-]{36}$/.test(name))await fs.rm(path.join(waveformScratch.root,name),{recursive:true,force:true}).catch(()=>{});
  const waveforms=createVideoEditWaveforms({resolveSource,scratchDir:waveformScratch.root,validateScratch:waveformScratch.guard,waveformOptions});
  let closed = false, running = null, serial = Promise.resolve(), closing;
  const stamp = () => new Date(clock()).toISOString();
  const open = () => { if (closed) throw fail(503, 'Video editing is stopping.'); };
  const assertCapacity = (candidate = state, reserve = true) => {
    const bytes = Buffer.byteLength(JSON.stringify(candidate, null, 2));
    const reserved = reserve ? candidate.jobs.filter(active).length * RENDER_METADATA_RESERVE_BYTES + candidate.uploads.filter(item => !item.sourceId).length * UPLOAD_METADATA_RESERVE_BYTES : 0;
    if (bytes + reserved > stateBytesLimit) throw Object.assign(fail(413, 'Video editing history has reached its safe size limit. Existing works, render receipts and media are preserved; no new history can be added.', 'video_edit_history_capacity'), { limitBytes: stateBytesLimit });
  };
  const replaced = (collection, record) => ({ ...state, [collection]: state[collection].map(item => item.id === record.id ? record : item) });
  // The file first (sources a work may point at), then the works.
  const persist = async () => { assertCapacity(state, false); await storage.guard(); await store.save(fileState()); works?.save('edit-video', { revision: 0, state: { items: state.works } }); };
  function rememberEdit(previous,work,savedJob) {
    if (!memoryHistory) return;
    const jobs=state.jobs.filter(row=>row.workId===work.id);
    const view=(item,records)=>({works:item?[item]:[],sources:state.sources,jobs:records});
    memoryHistory.commit('edit',view(previous,jobs.filter(row=>row!==savedJob)),view(work,jobs));
  }
  const mutate = work => { const result = serial.catch(() => {}).then(() => { open(); return work(); }); serial = result; return result; };
  const track = work => { open(); const promise = Promise.resolve().then(work); pending.add(promise); promise.then(() => pending.delete(promise), () => pending.delete(promise)); return promise; };
  const observe = job => { try { onActivity({ kind: 'video-edit', data: publicJob(job) }); } catch { /* Editing is independent of history observers. */ } };
  const getSourceRecord = sourceId => { const found = id(sourceId, 'evs') && state.sources.find(item => item.id === sourceId); if (!found) throw fail(404, 'The editing source was not found.'); return found; };
  const getWorkRecord = workId => { const found = id(workId, 'evw') && state.works.find(item => item.id === workId); if (!found) throw fail(404, 'The video editing work was not found.'); return found; };
  const getJobRecord = jobId => { const found = id(jobId, 'evj') && state.jobs.find(item => item.id === jobId); if (!found) throw fail(404, 'The video editing result was not found.'); return found; };
  const publicSource = source => ({ id: source.id, mediaType: source.mediaType, name: source.name, revision: source.revision, assetId: source.assetId || null,
    originalRevision: source.originalRevision || null, width: source.width, height: source.height, duration: source.duration || 0, fps: source.fps || 0, hasAudio: source.hasAudio === true,
    ...Object.fromEntries(['codec','videoBitrate','audioCodec','audioSampleRate','audioChannels','audioChannelLayout'].filter(name=>source[name]!==undefined).map(name=>[name,source[name]])),
    url: `/api/edit-video/sources/${source.id}/file`, posterUrl: `/api/edit-video/sources/${source.id}/poster`, createdAt: source.createdAt, bytes: source.bytes });
  // What a running enlargement is doing: which stretch of how many, which step of it, and since when (not kept with the job).
  const steps = new Map();
  function stepOf(id, { stage, index = 0, windows = 1, part = stage === 'upscaling' ? 'loading' : stage }) {
    const now = steps.get(id);
    if (now?.part !== part || now.index !== index) steps.set(id, { part, index, windows, since: stamp() });
  }
  function publicJob(job) {
    return { id: job.id, workId: job.workId, workRevision: job.workRevision, requestId: job.requestId, sourceId: job.sourceId, sourceRevision: job.sourceRevision, settings: structuredClone(job.settings), mode: job.mode, status: job.status, progress: job.progress || 0, ...(steps.has(job.id) ? { step: steps.get(job.id) } : {}),
      start: job.start ?? 0, duration: job.duration ?? null, createdAt: job.createdAt, updatedAt: job.updatedAt, error: job.error || null,
      result: job.result ? { ...job.result, url: `/api/edit-video/jobs/${job.id}/file`, posterUrl: `/api/edit-video/jobs/${job.id}/poster`,...(job.beforeSignature?{beforeUrl:`/api/edit-video/jobs/${job.id}/before`}:{}) } : null,
      ...(job.saveAs ? { saveAs: structuredClone(job.saveAs) } : {}), saved: job.saved ? structuredClone(job.saved) : null };
  }
  function publicWork(work) {
    const source = work.sourceId ? state.sources.find(item => item.id === work.sourceId) : null;
    return { ...structuredClone(work), source: source ? publicSource(source) : null,
      exports: state.jobs.filter(job => job.workId === work.id && job.saved).map(job => ({ id: job.id, ...structuredClone(job.saved), ...job.result, url: `/api/edit-video/jobs/${job.id}/file`, posterUrl: `/api/edit-video/jobs/${job.id}/poster`, workRevision: job.workRevision, createdAt: job.createdAt })).reverse(),
      latestJob: publicJobOrNull(state.jobs.findLast(job => job.workId === work.id)), deletePreservesMedia: true };
  }
  const publicJobOrNull = value => value ? publicJob(value) : null;
  const sourcePath = source => sources.owned(source.id + source.extension);
  async function checkedFile(filename, expected) {
    const info = await fs.lstat(filename, { bigint: true }).catch(error => { if (error.code === 'ENOENT') throw fail(409, 'The retained editing file is missing. Import the original again.'); throw error; });
    if (!info.isFile() || info.isSymbolicLink() || key(await fs.realpath(filename)) !== key(filename) || expected && signature(info) !== expected) throw fail(409, 'The retained editing file changed. Its previous revision cannot be used.');
    return info;
  }
  async function resolveSource(sourceId) {
    open(); const item = getSourceRecord(sourceId); await sources.guard(); const filename = sourcePath(item); await checkedFile(filename, item.signature);
    return { ...structuredClone(item), path: filename, assertCurrent: async () => { await sources.guard(); await checkedFile(filename, item.signature); } };
  }
  async function fonts() {
    const folder = fontsDirectory || fileURLToPath(new URL('../resources/fonts/', import.meta.url));
    const candidates = [{ id: 'default', name: 'Noto Sans Korean', family: 'Noto Sans CJK KR', path: path.join(folder, 'NotoSansCJKkr-Regular.otf') },
      ...(process.platform === 'win32' ? [{ id: 'malgun', name: 'Malgun Gothic', family: 'Malgun Gothic', path: path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts', 'malgun.ttf') }] : []),
      { id: 'sans', name: 'DejaVu Sans', family: 'DejaVu Sans', path: '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf' }, { id: 'system', name: 'Arial', family: 'Arial', path: '/System/Library/Fonts/Supplemental/Arial.ttf' },
      // The letters of the caption looks (shared/caption-looks.js).
      { id: 'maruburi', name: 'MaruBuri', family: 'MaruBuriOTF SemiBold', path: path.join(folder, 'mv-subtitles', 'faces', LOOK_FONT_FILES.maruburi) },
      { id: 'kimjungchul', name: 'Kimjungchul Script', family: 'Kim jung chul Script Regular', path: path.join(folder, 'mv-subtitles', 'faces', LOOK_FONT_FILES.kimjungchul) }];
    const found = [];
    for (const item of candidates) try {
      const info = await fs.lstat(item.path);
      if (info.isFile() && !info.isSymbolicLink()) { const signature = `${info.size}:${info.mtimeMs}`; let cached = fontCache.get(item.path); if (cached?.signature !== signature) { cached = { signature, ...(await readVideoEditFontInfo(item.path)) }; fontCache.set(item.path, cached); } found.push({ ...item, ...(cached.family ? { family: cached.family } : {}), assScale: cached.assScale }); }
    } catch { /* Optional system font. */ }
    if (found.length && found[0].id !== 'default') found.unshift({ ...found[0], id: 'default' });
    return found;
  }
  // Only the shipped open-licensed fonts are given to the browser.
  const shipped = path.join(fontsDirectory || fileURLToPath(new URL('../resources/fonts/', import.meta.url)), path.sep), isShipped = filename => path.join(filename).startsWith(shipped);
  async function catalog() { open(); return { schemaVersion: 1, defaults: structuredClone(VIDEO_EDIT_DEFAULTS), limits: VIDEO_EDIT_LIMITS, outputDirectory: output.root,
    fonts: (await fonts()).map(({ id, name, family, assScale, path: filename }) => ({ id, name, family, assScale, ...(isShipped(filename) ? { url: `/api/edit-video/fonts/${id}/file` } : {}) })), captionLooks: CAPTION_LOOKS, features: { crop: true, letterbox: true, title: true, watermark: true, subtitles: true, srt: true, color: true, colorTransform: true, colorMatch: typeof colorMatch === 'function', automaticSubtitles: false, songCaptions: typeof songLines === 'function', audio: true, waveform:true, upscale:typeof upscale?.prepare==='function'&&typeof upscale?.process==='function', preview: true, export: true, originalPreserved: true } }; }
  async function copyAsset(resolved, destination, maxBytes) {
    await resolved.assertCurrent(); const handle = await fs.open(resolved.path, constants.O_RDONLY | (constants.O_NOFOLLOW || 0)); let target;
    try {
      const info = await handle.stat({ bigint: true }); if (!info.isFile() || info.size < 1n || info.size > BigInt(maxBytes)) throw fail(413, 'The source is empty or exceeds the import limit.');
      target = await fs.open(destination, 'wx', 0o600); const hash = createHash('sha256'), buffer = Buffer.allocUnsafe(VIDEO_EDIT_LIMITS.chunkBytes); let at = 0;
      while (at < Number(info.size)) { open(); const part = await handle.read(buffer, 0, Math.min(buffer.length, Number(info.size) - at), at); if (!part.bytesRead) throw fail(409, 'The registered source changed while importing.'); let done = 0; while (done < part.bytesRead) { const result = await target.write(buffer, done, part.bytesRead - done, at + done); if (!result.bytesWritten) throw fail(500, 'The private import could not be written.'); done += result.bytesWritten; } hash.update(buffer.subarray(0, part.bytesRead)); at += part.bytesRead; }
      if (signature(await handle.stat({ bigint: true })) !== signature(info)) throw fail(409, 'The registered source changed while importing.');
      await resolved.assertCurrent(); return { revision: hash.digest('hex'), bytes: at };
    } finally { await handle.close(); await target?.close(); }
  }
  async function registerVideo(filename, { sourceId, name, revision, bytes, assetId, originalRevision }) {
    const metadata = await media.probe(filename); if (metadata.duration > VIDEO_EDIT_LIMITS.duration) throw fail(413, 'Video editing currently imports up to one hour per source.');
    const image = await media.poster(filename); await fs.writeFile(sources.owned(sourceId + '.poster.png'), image, { flag: 'wx', mode: 0o600 });
    const item = { id: sourceId, mediaType: 'video', name, extension: path.extname(filename), revision, bytes, signature: signature(await fs.stat(filename, { bigint: true })), ...metadata, ...(assetId ? { assetId, originalRevision } : {}), createdAt: stamp() };
    assertCapacity({ ...state, sources: [...state.sources, item] }); state.sources.push(item); try { await persist(); } catch (error) { state.sources = state.sources.filter(value => value.id !== item.id); throw error; } return publicSource(item);
  }
  async function registerSound(filename, { sourceId, name, revision, bytes, assetId, originalRevision }) {
    const metadata = await media.probeSound(filename); if (metadata.duration > VIDEO_EDIT_LIMITS.duration) throw fail(413, 'Choose a sound of up to one hour.');
    const item = { id: sourceId, mediaType: 'audio', name, extension: path.extname(filename), revision, bytes, signature: signature(await fs.stat(filename, { bigint: true })), hasAudio: true, ...metadata, ...(assetId ? { assetId, originalRevision } : {}), createdAt: stamp() };
    assertCapacity({ ...state, sources: [...state.sources, item] }); state.sources.push(item); try { await persist(); } catch (error) { state.sources = state.sources.filter(value => value.id !== item.id); throw error; } return publicSource(item);
  }
  /** A film (`video`) or a sound to put into one (`audio`), copied once from its registered asset. */
  async function putSource(body, mediaType = 'video') {
    const sound = mediaType === 'audio', resolve = sound ? resolveAudioFile : resolveAssetFile, register = sound ? registerSound : registerVideo;
    strict(body, sound ? ['assetId', 'name'] : ['assetId']); if (typeof body.assetId !== 'string' || !/^[a-zA-Z0-9_-]{1,160}$/.test(body.assetId) || typeof resolve !== 'function') throw fail(400, `Choose a registered ${mediaType} asset.`);
    return track(() => mutate(async () => {
      const original = await resolve(body.assetId), previous = state.sources.find(item => item.assetId === body.assetId && item.originalRevision === original.revision && item.mediaType === mediaType);
      if (previous) { await resolveSource(previous.id); return { source: publicSource(previous) }; }
      const extension = path.extname(original.filename || original.path).toLowerCase(); if (!Object.hasOwn(KINDS[mediaType], extension)) throw fail(400, `Choose a supported ${mediaType} file.`);
      const sourceId = 'evs_' + randomUUID(), filename = sources.owned(sourceId + extension); await sources.guard();
      try { const copied = await copyAsset(original, filename, UPLOAD_BYTES[mediaType]);
        return { source: await register(filename, { sourceId, name: cleanName(body.name ?? original.filename, sound ? 'Sound' : 'Video'), assetId: body.assetId, originalRevision: original.revision, ...copied }) };
      } catch (error) { await sources.guard(); await fs.unlink(filename).catch(() => {}); await fs.unlink(sources.owned(sourceId + '.poster.png')).catch(() => {}); throw error; }
    }));
  }
  async function registerImage(buffer, { name, assetId }) {
    if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > VIDEO_EDIT_LIMITS.imageBytes) throw fail(413, 'Choose a watermark image up to 10 MiB.');
    let normalized;
    try { const image = sharp(buffer, { limitInputPixels: 40000000, animated: false, failOn: 'error' }); const meta = await image.metadata(); if ((meta.pages || 1) !== 1 || !['png', 'jpeg', 'webp', 'avif', 'heif'].includes(meta.format)) throw Error(); normalized = await image.rotate().toColourspace('srgb').png().toBuffer({ resolveWithObject: true }); }
    catch { throw fail(400, 'Choose a readable still PNG, JPEG, WebP or AVIF watermark.'); }
    const revision = digest(normalized.data), previous = state.sources.find(item => item.mediaType === 'image' && item.revision === revision && (item.assetId || '') === (assetId || ''));
    if (previous) return publicSource(previous);
    const sourceId = 'evs_' + randomUUID(), filename = sources.owned(sourceId + '.png'); await sources.guard(); await fs.writeFile(filename, normalized.data, { flag: 'wx', mode: 0o600 });
    const item = { id: sourceId, mediaType: 'image', name: cleanName(name, 'Watermark'), extension: '.png', revision, bytes: normalized.data.length, signature: signature(await fs.stat(filename, { bigint: true })), width: normalized.info.width, height: normalized.info.height, createdAt: stamp(), ...(assetId ? { assetId } : {}) };
    try { assertCapacity({ ...state, sources: [...state.sources, item] }); } catch (error) { await fs.unlink(filename).catch(() => {}); throw error; }
    state.sources.push(item); try { await persist(); } catch (error) { state.sources = state.sources.filter(value => value.id !== item.id); await fs.unlink(filename).catch(() => {}); throw error; } return publicSource(item);
  }
  async function putImage(body) {
    strict(body, ['assetId', 'name', 'dataUrl']);
    return track(() => mutate(async () => {
      if (body.assetId !== undefined) { if (typeof readImageAsset !== 'function' || body.dataUrl !== undefined || typeof body.assetId !== 'string') throw fail(400, 'Choose one registered watermark image.'); const source = await readImageAsset(body.assetId); return { source: await registerImage(source.buffer, { name: source.name, assetId: body.assetId }) }; }
      const match = typeof body.dataUrl === 'string' && /^data:image\/(png|jpeg|webp|avif);base64,([A-Za-z0-9+/]+={0,2})$/.exec(body.dataUrl);
      if (!match || match[2].length > Math.ceil(VIDEO_EDIT_LIMITS.imageBytes / 3) * 4) throw fail(413, 'Choose a watermark image up to 10 MiB.');
      const buffer = Buffer.from(match[2], 'base64'); if (buffer.toString('base64') !== match[2]) throw fail(400, 'The watermark encoding is invalid.');
      return { source: await registerImage(buffer, { name: body.name }) };
    }));
  }
  async function createUpload(body) {
    strict(body, ['name', 'size', 'mediaType']); const mediaType = body.mediaType || 'video', extension = typeof body.name === 'string' ? path.extname(body.name).toLowerCase() : '';
    if (!Object.hasOwn(KINDS, mediaType) || !Object.hasOwn(KINDS[mediaType], extension) || !Number.isSafeInteger(body.size) || body.size < 1 || body.size > UPLOAD_BYTES[mediaType]) throw fail(400, 'Choose a supported video, sound or watermark within its upload limit.');
    return mutate(async () => { if (state.uploads.filter(item => !item.sourceId).length >= 32) throw fail(429, 'Finish existing file imports before starting more.'); const item = { id: 'evu_' + randomUUID(), name: cleanName(body.name), size: body.size, offset: 0, extension, mediaType, createdAt: stamp() }; assertCapacity({ ...state, uploads: [...state.uploads, item] }); await uploads.guard(); await fs.writeFile(uploads.owned(item.id + extension), '', { flag: 'wx', mode: 0o600 }); state.uploads.push(item); await persist(); return { upload: structuredClone(item) }; });
  }
  async function uploadChunk(uploadId, body) {
    strict(body, ['offset', 'data']);
    if (!Number.isSafeInteger(body.offset) || body.offset < 0 || typeof body.data !== 'string' || body.data.length > Math.ceil(VIDEO_EDIT_LIMITS.chunkBytes / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(body.data)) throw fail(400, 'Provide one bounded base64 upload chunk.');
    const bytes = Buffer.from(body.data, 'base64'); if (!bytes.length || bytes.length > VIDEO_EDIT_LIMITS.chunkBytes || bytes.toString('base64') !== body.data) throw fail(400, 'The upload chunk encoding is invalid.');
    return mutate(async () => {
      const item = id(uploadId, 'evu') && state.uploads.find(value => value.id === uploadId); if (!item || item.sourceId) throw fail(404, 'The active upload was not found.');
      if (body.offset + bytes.length > item.size) throw fail(413, 'The chunk exceeds the declared file size.'); await uploads.guard(); const filename = uploads.owned(item.id + item.extension), stat = await checkedFile(filename);
      if (Number(stat.size) !== item.offset) throw fail(409, 'The upload changed. Import the file again.');
      const handle = await fs.open(filename, constants.O_RDWR | (constants.O_NOFOLLOW || 0));
      try {
        if (body.offset < item.offset && body.offset + bytes.length <= item.offset) { const old = Buffer.alloc(bytes.length); await handle.read(old, 0, old.length, body.offset); if (!old.equals(bytes)) throw fail(409, 'This upload chunk was already received with different bytes.'); return { upload: structuredClone(item) }; }
        if (body.offset !== item.offset) throw fail(409, 'Send upload chunks in order from the returned offset.');
        assertCapacity(replaced('uploads', { ...item, offset: item.offset + bytes.length }));
        let written = 0; while (written < bytes.length) { const result = await handle.write(bytes, written, bytes.length - written, item.offset + written); if (!result.bytesWritten) throw fail(500, 'The upload chunk could not be saved.'); written += result.bytesWritten; }
      } finally { await handle.close(); }
      item.offset += bytes.length; await persist(); return { upload: structuredClone(item) };
    });
  }
  async function completeUpload(uploadId) {
    return track(() => mutate(async () => {
      const item = id(uploadId, 'evu') && state.uploads.find(value => value.id === uploadId); if (!item) throw fail(404, 'The upload was not found.');
      if (item.sourceId) return { source: publicSource(getSourceRecord(item.sourceId)) };
      if (item.offset !== item.size) throw fail(409, 'Upload the complete file before preparing it.'); await uploads.guard(); const filename = uploads.owned(item.id + item.extension), info = await checkedFile(filename);
      if (Number(info.size) !== item.size) throw fail(409, 'The completed upload changed.');
      let source;
      if (item.mediaType === 'image') source = await registerImage(await fs.readFile(filename), { name: item.name });
      else { const sourceId = 'evs_' + randomUUID(), target = sources.owned(sourceId + item.extension); await sources.guard();
        try { await fs.copyFile(filename, target, constants.COPYFILE_EXCL); source = await (item.mediaType === 'audio' ? registerSound : registerVideo)(target, { sourceId, name: item.name, bytes: item.size, revision: await hashFile(target) }); }
        catch (error) { await sources.guard(); await fs.unlink(target).catch(() => {}); await fs.unlink(sources.owned(sourceId + '.poster.png')).catch(() => {}); throw error; }
      }
      item.sourceId = source.id; await persist(); await fs.unlink(filename).catch(() => {}); return { source };
    }));
  }
  async function cancelUpload(uploadId) {
    return mutate(async () => { const item = id(uploadId, 'evu') && state.uploads.find(value => value.id === uploadId); if (!item) throw fail(404, 'The upload was not found.');
      if (!item.sourceId) { await uploads.guard(); const filename = uploads.owned(item.id + item.extension); const info = await fs.lstat(filename).catch(() => null); if (info) { if (!info.isFile() || info.isSymbolicLink()) throw fail(409, 'The private upload changed.'); await fs.unlink(filename); } }
      state.uploads = state.uploads.filter(value => value.id !== uploadId); await persist(); return { canceled: true, uploadId, originalPreserved: true };
    });
  }
  async function listWorks({ trash = false } = {}) { open(); return { items: state.works.filter(item => Boolean(item.deletedAt) === Boolean(trash)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(publicWork) }; }
  async function getWork(workId) { open(); return { work: publicWork(getWorkRecord(workId)) }; }
  /** The settings of a work with this film: the film, its range, and the picture and sound they name must be there. */
  function settingsFor(sourceId, settings) {
    if (sourceId) { const source = getSourceRecord(sourceId); if (source.mediaType !== 'video') throw fail(400, 'Choose a video as the editing source.'); videoEditRange(settings, source); }
    if (settings.watermark.enabled && settings.watermark.type === 'image' && getSourceRecord(settings.watermark.imageSourceId).mediaType !== 'image') throw fail(400, 'Choose an imported watermark image.');
    if (settings.sound) { const sound = getSourceRecord(settings.sound.sourceId); if (sound.mediaType !== 'audio') throw fail(400, 'Choose an imported sound.'); if (settings.sound.start >= sound.duration) throw fail(400, 'The chosen part starts after the end of the sound.'); }
    return settings;
  }
  async function createWork(body = {}) {
    strict(body, ['name', 'sourceId', 'settings']);
    return mutate(async () => {
      const settings = settingsFor(body.sourceId, normalizeVideoEditSettings(body.settings || {}));
      const work = { id: 'evw_' + randomUUID(), name: cleanName(body.name), revision: 1, sourceId: body.sourceId || null, settings, createdAt: stamp(), updatedAt: stamp() };
      assertCapacity({ ...state, works: [...state.works, work] }); state.works.push(work); try { await persist(); } catch (error) { state.works = state.works.filter(value => value.id !== work.id); throw error; }
      rememberEdit(null,work);
      return { work: publicWork(work) };
    });
  }
  const expected = (work, body) => { if (!Number.isSafeInteger(body.expectedRevision) || body.expectedRevision !== work.revision) throw fail(409, 'This editing work changed in another window. Reload it before saving.', 'edit_work_revision_conflict'); };
  async function updateWork(workId, body) {
    strict(body, ['expectedRevision', 'name', 'sourceId', 'settings']);
    return mutate(async () => {
      const work = getWorkRecord(workId); expected(work, body); if (work.deletedAt) throw fail(409, 'Restore this editing work before changing it.');
      const next = { ...work };
      if (body.name !== undefined) next.name = cleanName(body.name);
      if (body.sourceId !== undefined) next.sourceId = getSourceRecord(body.sourceId).id;
      if (body.settings !== undefined) next.settings = normalizeVideoEditSettings(body.settings);
      settingsFor(next.sourceId, next.settings);
      next.revision++; next.updatedAt = stamp(); assertCapacity(replaced('works', next)); const previous = { ...work }; Object.assign(work, next); try { await persist(); } catch (error) { Object.assign(work, previous); throw error; }
      rememberEdit(previous,work);
      return { work: publicWork(work) };
    });
  }
  async function changeWork(workId, body, operation) {
    strict(body, ['expectedRevision']);
    return mutate(async () => {
      const work = getWorkRecord(workId); expected(work, body);
      if (state.jobs.some(job => job.workId === workId && active(job))) throw fail(409, 'Stop or finish this work’s render before removing it.');
      if (operation === 'purge') {
        if (!work.deletedAt) throw fail(409, 'Move the editing work to Trash before removing its record permanently.');
        // A work deleted for good takes its renders along (a render saved to a folder is a separate file and stays) and the
        // clips and pictures it brought in that no other work or render names.
        const works = state.works.filter(item => item.id !== workId), renders = state.jobs.filter(job => job.workId === workId), jobsLeft = state.jobs.filter(job => job.workId !== workId);
        const others = JSON.stringify([works, jobsLeft]), named = copyTokens(JSON.stringify([work, renders]));
        const gone = state.sources.filter(item => named.has(item.id) && !others.includes(item.id)), goneIds = new Set(gone.map(item => item.id));
        const next = { ...state, works, jobs: jobsLeft, sources: state.sources.filter(item => !goneIds.has(item.id)), uploads: state.uploads.filter(item => !goneIds.has(item.sourceId)) };
        const before = { ...state };
        assertCapacity(next); state.works = next.works; state.jobs = next.jobs; state.sources = next.sources; state.uploads = next.uploads;
        try { await persist(); } catch (error) { Object.assign(state, before); throw error; }
        for (const job of renders) { await jobs.guard(); await clearAway(jobs.owned(job.id)); }
        for (const item of gone) { await sources.guard(); for (const name of [item.id + item.extension, item.id + '.poster.png']) await clearAway(sources.owned(name)); }
        return { deleted: true, workId, preservedMedia: true, removedRenders: renders.length, removedSources: gone.length };
      }
      const previous = {...work};
      const next = { ...work, revision: work.revision + 1, updatedAt: stamp() };
      if (operation === 'trash') next.deletedAt = stamp(); else delete next.deletedAt;
      assertCapacity(replaced('works', next)); Object.assign(work, next); if (operation === 'restore') delete work.deletedAt;
      try { await persist(); } catch (error) { delete work.deletedAt; Object.assign(work, previous); throw error; }
      rememberEdit(previous,work);
      return { work: publicWork(work) };
    });
  }
  // Failed, stopped and interrupted outputs are not Assets. Only the exact files a render makes are removed; source
  // snapshots and saved exports are untouched.
  async function dropUnfinished(job) {
    try {
      const scratch = await anchor(jobs.owned(job.id), false);
      const drop = async (folder, name) => { const file = folder.owned(name), info = await fs.lstat(file).catch(() => null); if (info?.isFile() && !info.isSymbolicLink()) await fs.unlink(file); };
      for (const name of await fs.readdir(scratch.root)) if (/^(?:(?:result|edited)\.(?:mp4|webm)|poster\.png|subtitles\.(?:srt|ass)|text-\d+\.txt)$/.test(name)) await drop(scratch, name);
      await dropUpscaleStage(scratch);
    } catch { /* Retain inaccessible scratch files instead of guessing. */ }
  }
  // The common native owner uses this exact per-job temporary folder: only our two known staging files go.
  async function dropUpscaleStage(scratch) {
    try {
      await scratch.guard(); const clip = await anchor(scratch.owned('upscale-clip-0000'), false);
      for (const name of ['normalized.mkv', 'processed.mp4']) { const file = clip.owned(name), info = await fs.lstat(file).catch(() => null); if (info?.isFile() && !info.isSymbolicLink()) await fs.unlink(file); }
      await fs.rmdir(clip.root).catch(() => {});
    } catch { /* Never broaden cleanup after an inaccessible or moved scratch. */ }
  }
  async function runJob(job) {
    const controller = controllers.get(job.id); let scratch;
    try {
      if (controller.signal.aborted) throw fail(499, 'Video editing was canceled.'); job.status = 'running'; job.updatedAt = stamp(); await persist(); observe(job);
      const source = await resolveSource(job.sourceId), watermark = job.settings.watermark.enabled && job.settings.watermark.type === 'image' ? await resolveSource(job.settings.watermark.imageSourceId) : null, sound = job.settings.sound ? await resolveSource(job.settings.sound.sourceId) : null;
      scratch = await anchor(jobs.owned(job.id)); const filename = scratch.owned('result.' + job.settings.output.format),restoring=job.settings.upscale?.enabled===true;
      const editedFile=restoring?scratch.owned('edited.'+job.settings.output.format):filename;let last=0;
      const progress=value=>{job.progress=Math.max(job.progress||0,Math.min(value,.99));job.updatedAt=stamp();if(clock()-last>1500){last=clock();persist().catch(()=>{});observe(job);}};
      let result = await media.render({ source, settings: job.settings, outputFile: editedFile, scratchDirectory: scratch.root, fonts: await fonts(), watermark, sound, signatureLayer, mode: job.mode, start: job.start, duration: job.duration, signal: controller.signal, onProgress: value => progress(restoring?value*.05:value) });
      // Capture the mix before optional upscaling replaces the render metadata.
      const mixedSound = result.mixedSound;
      if(restoring){
        if(typeof upscale?.process!=='function'||typeof media.finishUpscale!=='function')throw fail(503,'The shared video upscale owner is unavailable.');
        const shape=validateVideoEditUpscaleGeometry(job.settings,source,{mode:job.mode,start:job.start,duration:job.duration});
        if(result.width!==shape.sourceWidth||result.height!==shape.sourceHeight)throw fail(409,'The edited dimensions changed before upscaling.');
        const originalResult=result,before=signature(await fs.stat(editedFile,{bigint:true}));
        const processed=await upscale.process({environmentId:job.settings.upscale.environmentId,executionBinding:job.upscaleExecutionBinding,
          settings:videoEditUpscaleSelection(job.settings.upscale),input:{...result,path:editedFile,assertCurrent:async()=>{await scratch.guard();await checkedFile(editedFile,before);await source.assertCurrent();}},
          width:shape.width,height:shape.height,fps:shape.fps,scratch:scratch.root,signal:controller.signal,
          onProgress:value=>{stepOf(job.id,value);progress(Number.isFinite(value.frames)&&value.frames>0 ? .05+.87*Math.min(1,Math.max(0,(value.completedFrames||0)/value.frames)) : .05)}});
        await source.assertCurrent();await checkedFile(editedFile,before);
        result={...await media.finishUpscale({processed,editedFile,outputFile:filename,settings:job.settings,signal:controller.signal,onProgress:value=>progress(.92+value*.07)}),
          sourceStart:originalResult.sourceStart,upscale:{...videoEditUpscaleSelection(job.settings.upscale),processing:processed.processing,inputWidth:originalResult.width,inputHeight:originalResult.height}};
        if(result.hasAudio!==originalResult.hasAudio)throw fail(422,'Video upscaling must preserve the edited audio stream.');
        job.beforeSignature=before;progress(.99);
      }
      await source.assertCurrent(); await watermark?.assertCurrent(); await sound?.assertCurrent(); if (controller.signal.aborted) throw fail(499, 'Video editing was canceled.');
      await fs.writeFile(scratch.owned('poster.png'), await media.poster(filename, controller.signal), { flag: 'wx', mode: 0o600 });
      job.result = { width: result.width, height: result.height, duration: result.duration, fps: result.fps, hasAudio: result.hasAudio, format: job.settings.output.format, mode: job.mode, sourceStart: result.sourceStart,...(result.upscale?{upscale:result.upscale}:{}) };
      // Only the source used by this render can identify a saved soundtrack.
      // The editable work can already have another sound by the time it is saved.
      if (job.mode === 'export' && mixedSound && result.hasAudio && job.settings.sound?.gainDb > -60 && sound?.assetId && sound.originalRevision) {
        job.audioTrack = { source: { kind: 'asset', assetId: sound.assetId }, sourceRevision: sound.originalRevision };
      }
      job.resultSignature = signature(await fs.stat(filename, { bigint: true })); job.status = 'succeeded'; job.progress = 1;
    } catch (error) {
      job.status = controller.signal.aborted || error.statusCode === 499 ? 'canceled' : 'failed'; job.error = { code: error.code || 'video_edit_failed', message: (troubleText(error) || 'The render failed.').slice(0, 2000) };
      if (scratch) await dropUnfinished(job);
    }
    finally {
      // The low-resolution comparison render stays (also on success).
      if (scratch && job.settings.upscale?.enabled) await dropUpscaleStage(scratch);
      job.updatedAt = stamp(); await persist().catch(() => {}); controllers.delete(job.id); steps.delete(job.id); observe(job);
    }
    // (A save that fails leaves the finished video where it is; the screen asks again and says why.)
    if (job.saveAs && job.status === 'succeeded') await saveJob(job.id, job.saveAs).catch(error => console.error('AWIW could not save a finished video edit to Assets:', error.message));
  }
  function pump() {
    if (running || closed || !jobQueue.length) return;
    const job = jobQueue.shift(); running = runJob(job).finally(() => { running = null; pump(); });
  }
  async function render(workId, body) {
    strict(body, ['expectedRevision', 'requestId', 'mode', 'start', 'duration', 'save']);
    if (!requestId(body.requestId) || !['preview', 'export'].includes(body.mode)) throw fail(400, 'Provide a unique request ID and preview or export mode.');
    if (body.start !== undefined && (typeof body.start !== 'number' || !Number.isFinite(body.start) || body.start < 0) || body.duration !== undefined && (typeof body.duration !== 'number' || !Number.isFinite(body.duration) || body.duration <= 0 || body.duration > 30)) throw fail(400, 'Choose a preview range up to 30 seconds.');
    // `save`: this export goes to Assets by itself once it is done, also when nobody is looking any more.
    if (body.save !== undefined) { strict(body.save, ['name', 'folder']); if (body.mode !== 'export' || Object.values(body.save).some(value => typeof value !== 'string')) throw fail(400, 'Only a full export can be saved to Assets when it is done.'); }
    return mutate(async () => {
      const work = getWorkRecord(workId), repeated = state.jobs.find(job => job.requestId === body.requestId);
      if (repeated) { if (repeated.workId !== workId || repeated.workRevision !== body.expectedRevision || repeated.mode !== body.mode || repeated.start !== body.start || repeated.duration !== body.duration) throw fail(409, 'This request ID belongs to another editing request.'); return { job: publicJob(repeated) }; }
      expected(work, body); if (work.deletedAt || !work.sourceId) throw fail(409, 'Open an active editing work and add its video first.');
      if (state.jobs.filter(active).length >= VIDEO_EDIT_LIMITS.pendingJobs) throw fail(429, 'Finish pending video editing jobs before starting another.');
      const source = getSourceRecord(work.sourceId); videoEditRange(work.settings, source);
      let upscaleExecutionBinding;
      if(work.settings.upscale?.enabled){
        const environmentId=work.settings.upscale.environmentId;
        if(!environmentId)throw fail(400,'Choose the saved ComfyUI environment before video upscaling.');
        if(typeof upscale?.prepare!=='function'||typeof upscale?.process!=='function')throw fail(503,'The shared video upscale owner is unavailable.');
        validateVideoEditUpscaleGeometry(work.settings,source,body);
        upscaleExecutionBinding=(await upscale.prepare(environmentId,videoEditUpscaleSelection(work.settings.upscale)))?.executionBinding;
      }
      const job = { id: 'evj_' + randomUUID(), requestId: body.requestId, workId, workRevision: work.revision, workName: work.name, sourceId: work.sourceId, sourceRevision: source.revision,
        ...(upscaleExecutionBinding?{upscaleExecutionBinding}:{}),
        settings: structuredClone(work.settings), mode: body.mode, ...(body.start === undefined ? {} : { start: body.start }), ...(body.duration === undefined ? {} : { duration: body.duration }), ...(body.save ? { saveAs: structuredClone(body.save) } : {}), status: 'queued', progress: 0, createdAt: stamp(), updatedAt: stamp() };
      assertCapacity({ ...state, jobs: [...state.jobs, job] }); state.jobs.push(job); controllers.set(job.id, new AbortController()); jobQueue.push(job);
      try { await persist(); } catch (error) { state.jobs = state.jobs.filter(value => value.id !== job.id); controllers.delete(job.id); const index = jobQueue.indexOf(job); if (index >= 0) jobQueue.splice(index, 1); throw error; }
      pump(); return { job: publicJob(job) };
    });
  }
  async function getJob(jobId) { open(); return { job: publicJob(getJobRecord(jobId)) }; }
  async function cancelJob(jobId) {
    return mutate(async () => { const job = getJobRecord(jobId); if (!active(job)) return { job: publicJob(job) }; controllers.get(jobId)?.abort(); const queued = jobQueue.indexOf(job); if (queued >= 0) { jobQueue.splice(queued, 1); controllers.delete(job.id); job.status = 'canceled'; job.updatedAt = stamp(); await persist(); } return { job: publicJob(job) }; });
  }
  async function saveJob(jobId, body = {}) {
    strict(body, ['name', 'folder']);
    return track(() => mutate(async () => {
      const job = getJobRecord(jobId); if (job.saved) { await savedFile(job); return { job: publicJob(job), asset: structuredClone(job.saved) }; }
      if (job.status !== 'succeeded' || job.mode !== 'export') throw fail(409, 'Finish a full export before saving it to Assets.');
      if (typeof indexVideoAsset !== 'function') throw fail(503, 'The video asset owner is unavailable.');
      const target = body.folder === undefined || body.folder === '' ? output : await anchor(body.folder, false); await target.guard();
      const scratch = await anchor(jobs.owned(job.id), false), original = scratch.owned('result.' + job.settings.output.format); await checkedFile(original, job.resultSignature);
      const name = cleanName(body.name, job.workName), filename = target.owned(`${name}-${job.id.slice(4, 12)}.${job.settings.output.format}`);
      // Reserve the complete bounded Gallery receipt before copying/indexing
      // an output. A capacity failure must never strand an unrecorded asset.
      assertCapacity(replaced('jobs', { ...job, saved: { assetId: 'x'.repeat(160), sourceId: 'x'.repeat(160), path: filename, name, savedAt: stamp() } }));
      try { await fs.copyFile(original, filename, constants.COPYFILE_EXCL); }
      catch (error) { if (error.code !== 'EEXIST') throw error; await checkedFile(filename); if (await hashFile(filename) !== await hashFile(original)) throw fail(409, 'The output name already belongs to different media. Choose another name.'); }
      await target.guard(); await checkedFile(original, job.resultSignature);
      const source = getSourceRecord(job.sourceId), provenance = { schemaVersion: 1, kind: 'video-edit', workId: job.workId, workRevision: job.workRevision, jobId: job.id,
        ...(job.audioTrack ? { audioTrack: job.audioTrack } : {}),
        source: { sourceId: source.id, revision: source.revision, ...(source.assetId ? { assetId: source.assetId, originalRevision: source.originalRevision } : {}) }, settings: structuredClone(job.settings), originalPreserved: true };
      const asset = await indexVideoAsset(filename, { videoGeneration: provenance, outputRoot: target.root, expectedSignature: signature(await fs.stat(filename, { bigint: true })) });
      if (typeof asset?.assetId !== 'string' || asset.assetId.length > 160 || typeof asset.sourceId !== 'string' || asset.sourceId.length > 160) throw fail(500, 'The Gallery returned an invalid edited-video receipt.');
      job.saved = { assetId: asset.assetId, sourceId: asset.sourceId, path: filename, savedAt: stamp(), name }; await persist(); await fs.unlink(original).catch(() => {});
      const linked=state.works.find(row=>row.id===job.workId);
      if (linked) rememberEdit(linked,linked,job);
      return { job: publicJob(job), asset: structuredClone(job.saved) };
    }));
  }
  async function openFile(filename, mime, revision) { const before = await checkedFile(filename), handle = await fs.open(filename, constants.O_RDONLY | (constants.O_NOFOLLOW || 0)); try { if (signature(await handle.stat({ bigint: true })) !== signature(before)) throw fail(409, 'The editing file changed before opening.'); return { handle, mime, size: Number(before.size), cacheKey: revision || signature(before) }; } catch (error) { await handle.close(); throw error; } }
  async function sourceFile(sourceId, poster = false) { const source = await resolveSource(sourceId); return openFile(poster && source.mediaType === 'video' ? sources.owned(source.id + '.poster.png') : source.path, poster || source.mediaType === 'image' ? 'image/png' : KINDS[source.mediaType][source.extension], source.revision); }
  // A saved export is kept once: the file in Assets, followed when it was moved there. The render itself is deleted after saving.
  async function savedFile(job) {
    const known = await checkedFile(job.saved.path).then(() => true, () => false); if (known) return job.saved.path;
    const moved = await Promise.resolve(resolveAssetFile?.(job.saved.assetId)).catch(() => null);
    if (!moved?.path) throw fail(409, 'The saved video is no longer in Assets. Export this work again to watch it here.');
    job.saved.path = moved.path; await persist(); return moved.path;
  }
  const renderFile = async job => (await anchor(jobs.owned(job.id), false)).owned('result.' + job.settings.output.format);
  /** Exports saved before 2026-12-28 left their render behind: it goes once the saved file is seen to hold the same bytes. */
  async function dropSavedRenders() {
    for (const job of state.jobs.filter(item => item.saved)) await mutate(async () => {
      const render = await renderFile(job); if (!await fs.lstat(render).catch(() => null)) return;
      if (state.jobs.includes(job) && await hashFile(render) === await hashFile(await savedFile(job))) await fs.unlink(render);
    }).catch(() => {}); // Without a saved file the render stays.
  }
  async function jobFile(jobId, poster = false) { const job = getJobRecord(jobId); if (job.status !== 'succeeded') throw fail(409, 'Wait for this video render to finish.'); await jobs.guard(); const render = await renderFile(job), kept = !poster && await fs.lstat(render).catch(() => null), filename = poster ? path.join(path.dirname(render), 'poster.png') : job.saved && !kept ? await savedFile(job) : render; if (kept || !poster && !job.saved) await checkedFile(filename, job.resultSignature); return openFile(filename, poster ? 'image/png' : job.settings.output.format === 'webm' ? 'video/webm' : 'video/mp4'); }
  async function beforeFile(jobId){const job=getJobRecord(jobId);if(job.status!=='succeeded'||!job.beforeSignature)throw fail(409,'This completed render has no retained pre-upscale comparison.');await jobs.guard();const scratch=await anchor(jobs.owned(job.id),false),filename=scratch.owned('edited.'+job.settings.output.format);await checkedFile(filename,job.beforeSignature);return openFile(filename,job.settings.output.format==='webm'?'video/webm':'video/mp4');}
  async function referenceUsage() {
    const referenced = new Set([...state.works, ...state.jobs.filter(active)].flatMap(item => [item.sourceId, item.settings.watermark.imageSourceId, item.settings.sound?.sourceId]).filter(Boolean));
    return { assetIds: new Set(state.sources.filter(source => referenced.has(source.id) && source.assetId).map(source => source.assetId)), complete: true };
  }
  /** Work done while the caller waits: it ends when the caller leaves or the app closes. */
  const stoppable = (signal, work) => track(async () => { const controller = new AbortController(); measuring.add(controller);
    try { return await work(signal ? AbortSignal.any([signal, controller.signal]) : controller.signal); } finally { measuring.delete(controller); } });
  async function lyricCaptions(source, body, signal) {
    strict(body, ['sung', 'shown']);
    for (const text of [body.sung, body.shown ?? '']) if (typeof text !== 'string' || text.length > 20000) throw fail(400, 'Write the words of the song, up to 20,000 characters.');
    if (typeof songLines !== 'function') throw fail(503, 'The lyric aligner is unavailable.');
    if (!source.hasAudio) throw fail(409, 'This video has no sound to find the words in.');
    const folder = path.join(waveformScratch.root, 'lyrics-' + randomUUID()); await waveformScratch.guard(); await fs.mkdir(folder);
    try { return await songCaptions({ ffmpegPath: mediaToolPath('ffmpeg'), input: source.path, folder, sung: body.sung, shown: body.shown, align: songLines, hearAll: songHeard, signal }); }
    finally { await fs.rm(folder, { recursive: true, force: true }).catch(() => {}); }
  }
  async function handle({ method = 'GET', path: pathname, body = {}, query = new URLSearchParams(), signal } = {}) {
    if (!pathname?.startsWith('/api/edit-video')) return null;
    const base = '/api/edit-video', tail = pathname.slice(base.length); let match;
    if (method === 'GET' && tail === '/capabilities') return { data: await catalog() };
    if (method === 'GET' && (match = /^\/fonts\/([^/]+)\/file$/.exec(tail))) {
      // System fonts keep their local family name; a caller cannot turn this into a font/path API.
      const face = (await fonts()).find(item => item.id === match[1] && isShipped(item.path));
      if (!face) throw fail(404, 'This preview font is not bundled with AWIW.');
      return { file: await openFile(face.path, face.path.endsWith('.ttf') ? 'font/ttf' : 'font/otf') };
    }
    if (tail === '/works' && method === 'GET') return { data: await listWorks({ trash: query.get('trash') === 'true' }) };
    if (tail === '/works' && method === 'POST') return { status: 201, data: await createWork(body) };
    if (tail === '/sources' && method === 'POST') return { status: 201, data: await putSource(body) };
    if (tail === '/sounds' && method === 'POST') return { status: 201, data: await putSource(body, 'audio') };
    if (tail === '/images' && method === 'POST') return { status: 201, data: await putImage(body) };
    if (tail === '/uploads' && method === 'POST') return { status: 201, data: await createUpload(body) };
    if ((match = /^\/uploads\/([^/]+)\/chunks$/.exec(tail)) && method === 'POST') return { data: await uploadChunk(match[1], body) };
    if ((match = /^\/uploads\/([^/]+)\/complete$/.exec(tail)) && method === 'POST') return { data: await completeUpload(match[1]) };
    if ((match = /^\/uploads\/([^/]+)\/cancel$/.exec(tail)) && method === 'POST') return { data: await cancelUpload(match[1]) };
    if ((match = /^\/works\/([^/]+)$/.exec(tail))) { if (method === 'GET') return { data: await getWork(match[1]) }; if (method === 'PUT') return { data: await updateWork(match[1], body) }; }
    if ((match = /^\/works\/([^/]+)\/(trash|restore|purge)$/.exec(tail)) && method === 'POST') return { data: await changeWork(match[1], body, match[2]) };
    if ((match = /^\/works\/([^/]+)\/render$/.exec(tail)) && method === 'POST') return { status: 202, data: await render(match[1], body) };
    if ((match = /^\/jobs\/([^/]+)$/.exec(tail)) && method === 'GET') return { data: await getJob(match[1]) };
    if ((match = /^\/jobs\/([^/]+)\/cancel$/.exec(tail)) && method === 'POST') return { data: await cancelJob(match[1]) };
    if ((match = /^\/jobs\/([^/]+)\/save$/.exec(tail)) && method === 'POST') return { data: await saveJob(match[1], body) };
    if ((match = /^\/sources\/([^/]+)$/.exec(tail)) && method === 'GET') { open(); return { data: { source: publicSource(getSourceRecord(match[1])) } }; }
    if ((match = /^\/sources\/([^/]+)\/(file|poster)$/.exec(tail)) && method === 'GET') return { file: await sourceFile(match[1], match[2] === 'poster') };
    if ((match = /^\/sources\/([^/]+)\/loudness$/.exec(tail)) && method === 'GET') { const source = await resolveSource(match[1]);
      if (!source.hasAudio) throw fail(409, 'This video has no sound.');
      return { data: await stoppable(signal, stop => fittingGain(mediaToolPath('ffmpeg'), source.path, { signal: stop })) || { loudness: null, peak: null, gainDb: null } }; }
    if ((match = /^\/sources\/([^/]+)\/waveform$/.exec(tail)) && method === 'GET') return {data:await track(()=>waveforms.read(match[1],{...normalizeVideoEditWaveformQuery(query),signal}))};
    if ((match = /^\/jobs\/([^/]+)\/(file|poster)$/.exec(tail)) && method === 'GET') return { file: await jobFile(match[1], match[2] === 'poster') };
    if ((match = /^\/jobs\/([^/]+)\/before$/.exec(tail)) && method === 'GET') return {file:await beforeFile(match[1])};
    if ((match = /^\/sources\/([^/]+)\/lyrics$/.exec(tail))) {
      const source = await resolveSource(match[1]);
      // The words a song from the library was made with, when they are known.
      if (method === 'GET') return { data: { sung: source.assetId && await Promise.resolve(songWords?.(source.assetId)).catch(() => '') || '' } };
      if (method === 'POST') return { data: await stoppable(signal, inner => lyricCaptions(source, body, inner)) };
    }
    if (tail === '/color-match' && method === 'POST') {
      if (typeof colorMatch !== 'function') throw fail(503, 'Colour matching is unavailable.');
      return { data: { match: await stoppable(signal, inner => colorMatch(body, { resolveSource, signal: inner })) } };
    }
    return null;
  }
  const busy = () => pending.size > 0 || state.jobs.some(active);
  async function close() { if (closing) return closing; closed = true; for (const controller of [...controllers.values(), ...measuring]) controller.abort(); for (const job of jobQueue.splice(0)) { job.status = 'canceled'; job.updatedAt = stamp(); } media.close(); closing = (async () => { await Promise.allSettled([waveforms.close(),...pending, serial, running].filter(Boolean)); await persist(); await store.flush(); works?.close(); })(); return closing; }
  // What the last run of the app left half made: a render it did not finish, and files it did not finish taking in.
  if (interrupted.length || state.uploads.some(item => !item.sourceId)) await mutate(async () => {
    for (const job of interrupted) await dropUnfinished(job);
    for (const item of state.uploads.filter(item => !item.sourceId)) await fs.unlink(uploads.owned(item.id + item.extension)).catch(() => {});
    state.uploads = state.uploads.filter(item => item.sourceId); await persist();
  });
  void dropSavedRenders();
  return { reminiqueWorks(collect) { open(); collect(state); },
    catalog, listWorks, createWork, getWork, updateWork, putSource, putImage, createUpload, uploadChunk, completeUpload, cancelUpload, render, getJob, cancelJob, saveJob,
    trashWork: (workId, body) => changeWork(workId, body, 'trash'), restoreWork: (workId, body) => changeWork(workId, body, 'restore'), purgeWork: (workId, body) => changeWork(workId, body, 'purge'),
    resolveSource, referenceUsage, handle, busy, activeCount: () => pending.size + state.jobs.filter(active).length, activityJobs: () => state.jobs.filter(active).map(publicJob), close };
}
