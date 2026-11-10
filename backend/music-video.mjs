import { randomUUID, createHash } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile, rename, unlink, lstat, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { normalizeMusicVideoPresentation, compileMusicVideoScenePrompt } from './music-video-plan.mjs';
import { startupStateMatches, withStartupState } from './saved-work-startup.mjs';
import { alignRecordedLyricsToWords, lyricLanguage, musicVideoAlignmentQuality, MUSIC_VIDEO_ALIGNMENT_MODELS, MUSIC_VIDEO_ALIGNMENT_MODEL, MUSIC_VIDEO_ALIGNMENT_VERSION, MUSIC_VIDEO_ALIGNMENT_LIMITS } from './music-video-lyrics.mjs';
import { parseMusicVideoMcpProjection, projectMusicVideoMcpResponse } from './music-video-mcp-projections.mjs';
import { normalizeMusicVideoSubtitleSettings, normalizeMusicVideoSceneSubtitleSettings, buildMusicVideoSubtitlePlan, musicVideoSubtitleCues, musicVideoSubtitleAt, serializeMusicVideoSubtitles, MUSIC_VIDEO_SUBTITLE_LIMITS } from '../src/music-video-subtitles.js';
import { musicVideoSubtitleFonts, resolveMusicVideoSubtitleFont } from './music-video-subtitle-fonts.mjs';
import { createMusicVideoSubtitleEffectMask, MUSIC_VIDEO_SUBTITLE_EFFECT_RENDERER_VERSION } from './music-video-subtitle-effects.mjs';
import { MUSIC_VIDEO_SUBTITLE_EFFECTS, MUSIC_VIDEO_SUBTITLE_EFFECT_LIMITS, MUSIC_VIDEO_SUBTITLE_MATERIALS, musicVideoSubtitleNeedsRaster } from '../src/music-video-subtitle-effects.js';
import { open } from 'node:fs/promises';

const PREFIX = '/api/music-video';
const ID = /^[A-Za-z0-9_-]{1,128}$/;
const REQUEST_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const FILE = /^[a-f0-9-]{36}\.json$/;
const LIVE = new Set(['running', 'stopping']);
const PENDING_OPERATION = new Set(['planning', 'generating', 'assembling', 'stopping', 'transcribing']);
const MAX_SCENES = 96;
const MAX_BYTES = 4 * 1024 * 1024;
const clone = value => structuredClone(value);
const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const stamp = () => new Date().toISOString();
const canonical = value => Array.isArray(value) ? value.map(canonical) : plain(value)
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const digest = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const text = (value, name, maximum, fallback = '') => {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || value.length > maximum || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value)) throw fail(400, `Provide a valid ${name}.`);
  return value;
};
const identifier = (value, name) => { if (typeof value !== 'string' || !ID.test(value)) throw fail(400, `Choose a valid ${name}.`); return value; };
const revision = body => { if (!plain(body) || !Number.isSafeInteger(body.revision) || body.revision < 1) throw fail(400, 'Include the current music video revision.'); return body.revision; };
const check = signal => { if (signal?.aborted) throw Object.assign(fail(499, 'Music video production stopped.'), { name: 'AbortError' }); };
const active = project => LIVE.has(project?.run?.status) || project?.exports?.some(item => item.status === 'exporting');
const selectedTake = scene => scene?.candidates?.find(item => item.promptId === scene.selectedCandidateId);
const outputIndex = take => take?.status === 'complete' && take.outputsFinalized !== false
  ? take.files?.findIndex(file => /\.(mp4|webm|mov)$/i.test(file.filename || '') && (!file.mimeType || file.mimeType.startsWith('video/'))) ?? -1 : -1;

export function musicVideoRecentPreview(work,project){
  if(!work||!project||project.id!==work.videoProjectId||project.environmentId!==work.environmentId||project.musicVideo?.workId!==work.id||project.directorVerification?.required)return null;
  const saved=(project.exports||[]).findLast(row=>row.status==='complete'&&row.saveStatus==='saved'&&!row.deletedAt&&row.fileAvailable!==false&&typeof row.assetId==='string'&&ID.test(row.assetId));
  if(saved)return {type:'video',src:'/api/gallery/images/'+encodeURIComponent(saved.assetId)+'/file',assetId:saved.assetId};
  for(const scene of [...(project.scenes||[])].reverse()){
    const take=selectedTake(scene),index=outputIndex(take),environmentId=take?.environmentId||work.environmentId;
    if(index<0||take.deletedAt||take.fileAvailable===false||!ID.test(environmentId||'')||!ID.test(take.promptId||''))continue;
    return {type:'video',src:'/api/comfy/environments/'+encodeURIComponent(environmentId)+'/output?'+new URLSearchParams({promptId:take.promptId,index:String(index)})};
  }
  return null;
}
// Mirrors the ordinary video settings. Preflight returns the admitted native
// settings (for example decodingProfileId), which must stay saveable.
const SETTINGS = new Set(['recipeId', 'mode', 'prompt', 'negativePrompt', 'width', 'height', 'frames', 'fps', 'seed', 'steps', 'cfg', 'memoryMode', 'models', 'loras', 'sourceId', 'lastSourceId', 'referenceSourceIds', 'referenceVideoSourceIds', 'referenceAudioSourceIds', 'guideSourceId', 'guideAudioSourceId', 'refImageSize', 'samplingProfileId', 'decodingProfileId', 'contextWindows', 'output', 'generateAudio']);

function settings(value = {}) {
  if (!plain(value) || Object.keys(value).some(key => !SETTINGS.has(key)) || JSON.stringify(value).length > 96000) throw fail(400, 'Provide ordinary video model and generation settings, without a graph.');
  const result = clone(value);
  if (result.output !== undefined && !plain(result.output)) throw fail(400, 'Provide video output settings.');
  // One immutable song is mixed after all visuals. Independent clip audio must
  // not replace, restart or compete with that recording at each edit.
  result.generateAudio = false;
  result.output = { ...(result.output || {}), format: 'mp4' };
  return result;
}

function musicSource(value, assetId) {
  if (!plain(value) || value.assetId !== assetId || !Number.isFinite(value.duration) || value.duration <= 0 || value.duration > 3600
    || typeof value.revision !== 'string' || !/^[a-f0-9]{64}$/i.test(value.revision)) throw fail(409, 'Choose a readable, registered music recording up to one hour long.');
  return { assetId, name: text(value.name, 'music name', 512, 'Music recording'), duration: value.duration,
    revision: value.revision, url: text(value.url, 'music preview', 4096),
    lyrics: text(value.lyrics, 'recorded lyrics', 64000), style: text(value.style, 'recorded music style', 4000),
    ...(plain(value.settings) ? { settings: clone(value.settings) } : {}),
    ...(value.environmentId ? { environmentId: identifier(value.environmentId, 'music environment') } : {}),
    ...(value.promptId ? { promptId: identifier(value.promptId, 'music result') } : {}) };
}

// Only timing is mechanical: the writer supplies visual scenes, never revised
// song length or invented beat/word alignment. Native generation may be longer
// than its displayed trim to satisfy the selected model's frame lattice.
function nativeLattice(input, recipe) {
  const fps = input.fps ?? recipe.defaults?.fps, bounds = recipe.limits?.frames;
  if (!Number.isFinite(fps) || fps <= 0 || !bounds || !Number.isFinite(bounds.min) || !Number.isFinite(bounds.max)
    || !Number.isFinite(bounds.step) || bounds.step <= 0) throw fail(409, 'The selected video model does not expose usable native frame limits.');
  const offset = bounds.offset ?? 1, native = frames => Math.max(bounds.min, offset + Math.ceil((frames - offset) / bounds.step - 1e-9) * bounds.step);
  return { fps, bounds, native };
}

export const MIN_MUSIC_VIDEO_SCENE_SECONDS = 1;

// A person may move the cuts between already issued scenes. The song length,
// scene identities, order and authored directions stay fixed; each new length
// is snapped to a whole frame and generated on the model's native lattice,
// then trimmed back to its displayed length exactly as automatic timing is.
export function retimeMusicVideoScenes({ scenes, timing, duration, settings: input, recipe, retained = null }) {
  const { fps, bounds, native } = nativeLattice(input, recipe);
  if (!Array.isArray(timing) || timing.length !== scenes.length || timing.some((row, index) => !plain(row) || row.id !== scenes[index].id
    || Object.keys(row).some(key => !['id', 'end'].includes(key)) || !Number.isFinite(row.end))) throw fail(400, 'Provide one end time for every scene, in the existing scene order.');
  let start = 0;
  return scenes.map((scene, index) => {
    const last = index === scenes.length - 1, end = last ? duration : Math.round(timing[index].end * fps) / fps;
    if (last && Math.abs(timing[index].end - duration) > 0.5 / fps) throw fail(400, 'The last scene must end with the song.');
    const length = end - start;
    if (!(length >= MIN_MUSIC_VIDEO_SCENE_SECONDS - 1e-6)) throw fail(400, `Each scene needs at least ${MIN_MUSIC_VIDEO_SCENE_SECONDS} second, and cuts must stay in order inside the song.`);
    // A shorter cut with a finished take keeps that longer native length, so
    // the take is trimmed instead of rendered again. Scenes without a take, or
    // cuts longer than their take, get the shortest native length that fits.
    const needed = Math.ceil(length * fps - 1e-7), keep = !retained || retained.has(scene.id);
    const frames = keep && scene.frames >= needed && scene.frames <= bounds.max && native(scene.frames) === scene.frames ? scene.frames : native(needed);
    if (frames > bounds.max) throw fail(400, `Scene ${index + 1} is longer than the selected model can generate (${Math.floor(bounds.max / fps * 10) / 10} seconds). Shorten it or move the cut.`);
    const next = { ...scene, start, end, duration: length, frames }; start = end; return next;
  });
}

// Splitting keeps the left scene's identity, direction and any finished take
// (trimmed shorter); the new right scene starts from the same direction.
// Merging keeps the earlier scene and needs a new take for the longer cut.
export function splitMusicVideoScene({ scenes, id, at, settings: input, recipe, retained = null }) {
  const { fps } = nativeLattice(input, recipe), index = scenes.findIndex(scene => scene.id === id), scene = scenes[index];
  if (!scene || !Number.isFinite(at)) throw fail(400, 'Choose a scene and a split time inside it.');
  if (scenes.length >= MAX_SCENES) throw fail(413, `A music video can have at most ${MAX_SCENES} scenes.`);
  const cut = Math.round(at * fps) / fps;
  if (cut - scene.start < MIN_MUSIC_VIDEO_SCENE_SECONDS - 1e-6 || scene.end - cut < MIN_MUSIC_VIDEO_SCENE_SECONDS - 1e-6) throw fail(400, `Both parts need at least ${MIN_MUSIC_VIDEO_SCENE_SECONDS} second.`);
  const right = { ...clone(scene), id: randomUUID(), title: `${scene.title} · 2`.slice(0, 160) };
  const next = [...scenes.slice(0, index), { ...scene }, right, ...scenes.slice(index + 1)].map((row, order) => ({ ...row, index: order }));
  return retimeMusicVideoScenes({ scenes: next, timing: next.map(row => ({ id: row.id, end: row.id === scene.id ? cut : row.end })), duration: scenes.at(-1).end, settings: input, recipe, retained });
}

export function mergeMusicVideoScenes({ scenes, id, settings: input, recipe, retained = null }) {
  const index = scenes.findIndex(scene => scene.id === id);
  if (index < 0 || index === scenes.length - 1) throw fail(400, 'Choose a scene that has a following scene to merge with.');
  const next = scenes.filter((_, order) => order !== index + 1).map((row, order) => ({ ...row, index: order }));
  return retimeMusicVideoScenes({ scenes: next, timing: next.map((row, order) => ({ id: row.id, end: order === index ? scenes[index + 1].end : row.end })), duration: scenes.at(-1).end, settings: input, recipe, retained });
}

export function allocateMusicVideoScenes({ duration, settings: input, recipe, maxScenes = MAX_SCENES }) {
  const { fps, bounds, native } = nativeLattice(input, recipe);
  const requested = input.frames ?? recipe.defaults?.frames;
  if (!Number.isSafeInteger(requested) || requested < bounds.min || requested > bounds.max) throw fail(400, 'Choose a scene length inside the selected model’s native range.');
  if (native(requested) !== requested) throw fail(400, 'Choose a scene frame count aligned to the selected model.');
  const totalFrames = Math.ceil(duration * fps - 1e-7), count = Math.max(1, Math.ceil(totalFrames / requested));
  if (count > maxScenes) throw fail(413, `This music video needs ${count} scenes. Choose longer supported scenes to fit the current ${maxScenes}-scene limit.`);
  const base = Math.floor(totalFrames / count), extra = totalFrames % count;
  let cursor = 0;
  return Array.from({ length: count }, (_, index) => {
    const displayFrames = base + (index < extra ? 1 : 0), frames = native(displayFrames), start = cursor / fps;
    if (frames > bounds.max) throw fail(400, 'The selected scene length exceeds the model’s native frame range.');
    cursor += displayFrames;
    const end = index === count - 1 ? duration : cursor / fps;
    return { id: randomUUID(), index, start, end, duration: end - start, frames, title: `Scene ${index + 1}` };
  });
}

const planSettingsKey = work => {
  const presentation = normalizeMusicVideoPresentation(work.presentation), defaults = normalizeMusicVideoPresentation();
  // Existing automatic works keep their issued plan and completed takes. An
  // explicit presentation change becomes part of the same ordinary plan key.
  return digest({ settings: work.settings, concept: work.concept, source: { assetId: work.source.assetId, revision: work.source.revision },
    ...(digest(presentation) === digest(defaults) ? {} : { presentation }) });
};
const currentPromptPrefix = (work, scene) => compileMusicVideoScenePrompt('', work.presentation, scene.index,
  { kind: scene.kind, visualInput: work.settings.mode || 'text', referenceImageCount: work.settings.recipeId === 'fasth3-omni' ? work.settings.referenceSourceIds?.length || 0 : 0 });
const baseSceneSettings = (work, scene) => ({ ...clone(work.settings), prompt: scene.prompt, frames: scene.frames, generateAudio: false,
  output: { ...clone(work.settings.output || {}), format: 'mp4' } });
const comparableSettings = value => {
  const result = clone(value || {}); delete result.seed;
  // Music video clips are silent; the audio VAE only encodes a fixed
  // soundtrack and the native admission fills an empty saved slot with the
  // installed default. That filled name is not a different scene request.
  if (result.generateAudio !== true && result.models) delete result.models.audioVae;
  // Ordinary project drafts can keep an empty optional image slot while the
  // native compiler omits it. Both describe the same conditioning. Preserve
  // every nonempty source identity so real reference changes still go stale.
  for (const key of ['sourceId', 'lastSourceId', 'guideSourceId']) if (result[key] === '') delete result[key];
  return digest(result);
};
function scenePromptPrefix(work, scene, project) {
  if (Object.hasOwn(scene, 'nativePromptPrefix')) {
    if (typeof scene.nativePromptPrefix !== 'string' || scene.nativePromptPrefix.length > 16000 || scene.nativePromptPrefix.includes('\0')) throw fail(503, 'The saved scene direction snapshot is invalid. The work was preserved.');
    return scene.nativePromptPrefix;
  }
  // Older works have no issued prefix snapshot. Recover it only from the
  // completed native take, its unchanged scene settings and the matching
  // authored body captured with that sequence. No saved records are migrated.
  const recorded = project?.scenes?.find(row => row.id === scene.id), take = selectedTake(recorded);
  const authored = project?.musicVideo?.scenes?.find(row => row.id === scene.id);
  if (work.plan?.settingsFingerprint === planSettingsKey(work) && authored?.prompt === scene.prompt && outputIndex(take) >= 0
    && typeof recorded?.settings?.prompt === 'string' && recorded.settings.prompt.endsWith(scene.prompt)
    && comparableSettings(take.settings) === comparableSettings(recorded.settings)
    && comparableSettings({ ...recorded.settings, prompt: scene.prompt }) === comparableSettings(baseSceneSettings(work, scene))) {
    const prefix = recorded.settings.prompt.slice(0, -scene.prompt.length);
    if (!prefix || prefix.endsWith('\n\n')) return prefix;
  }
  // Automatic legacy work predates presentation compilation and used its
  // authored prompt directly, including ordinary starting-image generation.
  return digest(normalizeMusicVideoPresentation(work.presentation)) === digest(normalizeMusicVideoPresentation()) ? '' : currentPromptPrefix(work, scene);
}
// Lip sync fixes this scene's slice of the original song as the generated
// soundtrack (H3 audio guide from frame 0), so mouths follow the real vocal.
const LIP_SYNC_MAX_SECONDS = 15, LIP_SYNC_MIN_SECONDS = 2;
export function lipSyncSegment(work, scene) {
  const fps = work.settings.fps || 24, start = scene.start, end = Math.min(work.source.duration, start + scene.frames / fps, start + LIP_SYNC_MAX_SECONDS);
  return end - start >= LIP_SYNC_MIN_SECONDS ? { start: Number(start.toFixed(4)), end: Number(end.toFixed(4)) } : null;
}
const lipSyncSource = (work, scene) => { const segment = scene.lipSync === true ? lipSyncSegment(work, scene) : null;
  return segment && scene.guideAudio?.start === segment.start && scene.guideAudio?.end === segment.end && ID.test(scene.guideAudio.sourceId || '') ? scene.guideAudio.sourceId : null; };
const sceneSettings = (work, scene, project) => { const guideAudioSourceId = lipSyncSource(work, scene);
  return { ...baseSceneSettings(work, scene), prompt: scenePromptPrefix(work, scene, project) + scene.prompt, ...(guideAudioSourceId ? { guideAudioSourceId } : {}) }; };

// Lyric lines estimated for the current recording. A scene's lyrics are the
// lines that start inside it, plus a line still being sung when it begins.
const currentLyrics = work => work.lyrics?.sourceRevision === work.source.revision && Array.isArray(work.lyrics.lines) ? work.lyrics : null;
export function musicVideoSceneLyrics(work, scene) {
  const lyrics = currentLyrics(work); if (!lyrics) return null;
  return lyrics.lines.filter(line => line.start >= scene.start - 0.3 && line.start < scene.end - 0.3 || line.start < scene.start - 0.3 && line.end > scene.start + 1).map(line => line.text).join('\n');
}
// A cast is the Character Studio identity whose approved pictures became the
// video references. It is display and reuse metadata; settings stay the truth.
function normalizeCast(value) {
  if (value === null) return null;
  if (!plain(value) || Object.keys(value).some(key => !['characterId', 'name', 'references'].includes(key)) || !Array.isArray(value.references) || value.references.length > 9) throw fail(400, 'Choose a character and up to nine of its pictures.');
  return { characterId: identifier(value.characterId, 'character'), name: text(value.name, 'character name', 160).trim() || 'Character',
    references: value.references.map(row => { if (!plain(row) || Object.keys(row).some(key => !['view', 'assetId', 'sourceId'].includes(key))) throw fail(400, 'Choose valid character pictures.');
      return { view: text(row.view, 'picture view', 40), assetId: identifier(row.assetId, 'character picture'), sourceId: identifier(row.sourceId, 'video reference') }; }) };
}

// This service owns only the music-video work and its handoff. Native queue,
// cancellation, completed takes, media validation, FFmpeg and asset indexing
// remain with the existing ordinary Video project lifecycle.
export async function createMusicVideo({ directory, videoProjects, videoCatalog, videoPreflight, inspectMusicAsset, planner, songSegment, lyricsOwner,
  onActivity = () => {}, pollMs = 1000, persistRename = rename, referenceMutation = task => task() } = {}) {
  if (typeof referenceMutation !== 'function') throw new TypeError('Use the shared reference mutation guard.');
  if (!directory || !videoProjects || typeof videoCatalog !== 'function' || typeof videoPreflight !== 'function'
    || typeof inspectMusicAsset !== 'function' || typeof planner?.plan !== 'function') throw new TypeError('Music video needs the existing video, music asset and local writer services.');
  if (!Number.isFinite(pollMs) || pollMs < 0) throw new TypeError('Choose a valid music video polling interval.');
  await mkdir(directory, { recursive: true });
  if ((await lstat(directory)).isSymbolicLink()) throw fail(403, 'Music video storage must be private.');
  const root = await realpath(directory), works = new Map(), locks = new Map(), workers = new Map(), stopping = new Set(), pending = new Set();
  let closed = false, closing;
  async function guard() { const value = await lstat(directory); if (!value.isDirectory() || value.isSymbolicLink() || await realpath(directory) !== root) throw fail(403, 'Music video storage moved.'); }
  async function persist(work) {
    return referenceMutation(async () => {
    await guard(); const filename = join(root, `${work.id}.json`), temporary = filename + '.' + randomUUID() + '.tmp',
      bytes = JSON.stringify(withStartupState('music-video', work, PENDING_OPERATION.has(work.operation?.status)));
    if (Buffer.byteLength(bytes) > MAX_BYTES) throw fail(413, 'This music video contains too much saved data.');
    const target = async () => { try { if ((await lstat(filename)).isSymbolicLink()) throw fail(403, 'Music video storage must be a regular file.'); } catch (error) { if (error.code !== 'ENOENT') throw error; } };
    try {
      await target(); await writeFile(temporary, bytes, { flag: 'wx' });
      for (let attempt = 0; ; attempt++) { await guard(); await target(); try { await persistRename(temporary, filename); break; }
        catch (error) { if (!['EPERM', 'EACCES', 'EBUSY'].includes(error.code) || attempt >= 5) throw error; await delay(10 * 2 ** attempt); } }
    } finally { await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
    });
  }
  for (const name of (await readdir(root)).filter(name => FILE.test(name))) {
    const filename = join(root, name), info = await lstat(filename);
    if (!info.isFile() || info.isSymbolicLink() || info.size > MAX_BYTES) throw fail(503, `The saved music video ${name} is not a valid private file. It was preserved.`);
    let saved; try { saved = JSON.parse(await readFile(filename, 'utf8')); } catch { throw fail(503, `The saved music video ${name} could not be read. It was preserved.`); }
    const { _awiwStartup, ...work } = saved || {};
    if (work?.schemaVersion !== 1 || work.id + '.json' !== name || !Number.isSafeInteger(work.revision) || !ID.test(work.environmentId || '') || !plain(work.settings)) throw fail(503, `The saved music video ${name} is invalid. It was preserved.`);
    if (work.creationRequest !== undefined && (!plain(work.creationRequest) || !REQUEST_ID.test(work.creationRequest.id || '') || !/^[a-f0-9]{64}$/.test(work.creationRequest.digest || '')
      || [...works.values()].some(row => row.creationRequest?.id === work.creationRequest.id))) throw fail(503, `The saved music video ${name} has an invalid creation receipt. It was preserved.`);
    musicSource(work.source, work.source?.assetId);
    const presentation = normalizeMusicVideoPresentation(work.presentation);
    if (PENDING_OPERATION.has(work.operation?.status)) {
      work.operation = { ...work.operation, status: 'interrupted', error: 'AWIW restarted. Completed scenes are preserved; resume the remaining scenes when ready.', finishedAt: stamp() };
      work.revision++; work.updatedAt = stamp(); await persist(work);
    } else if (!startupStateMatches(_awiwStartup, 'music-video')) await persist(work);
    work.presentation = presentation;
    works.set(work.id, work);
  }
  const owned = id => { identifier(id, 'music video'); const work = works.get(id); if (!work) throw fail(404, 'Music video not found.'); return work; };
  const run = fn => {
    if (closed) return Promise.reject(fail(503, 'Music video production is shutting down.'));
    const promise = Promise.resolve().then(fn); pending.add(promise); promise.then(() => pending.delete(promise), () => pending.delete(promise)); return promise;
  };
  function lock(id, operation) { const prior = locks.get(id) || Promise.resolve(), promise = prior.catch(() => {}).then(operation); locks.set(id, promise); promise.finally(() => { if (locks.get(id) === promise) locks.delete(id); }).catch(() => {}); return promise; }
  async function update(id, operation, { expected, bump = true } = {}) {
    return lock(id, () => referenceMutation(async () => { const current = owned(id); if (expected !== undefined && current.revision !== expected) throw fail(409, 'This music video changed in another view. Reload it before applying your edits.');
      const next = clone(current); if (await operation(next) === false) return clone(current);
      if (bump) next.revision++; next.updatedAt = stamp(); await persist(next); works.set(id, next); return clone(next); }));
  }
  function notify(work) { try { Promise.resolve(onActivity({ kind: 'music-video', data: { id: work.id, environmentId: work.environmentId, name: work.name, ...clone(work.operation || {}) } })).catch(() => {}); } catch {} }
  async function source(assetId) { identifier(assetId, 'music asset'); return musicSource(await inspectMusicAsset(assetId), assetId); }
  async function verifySource(work) { const current = await source(work.source.assetId); if (current.revision !== work.source.revision || Math.abs(current.duration - work.source.duration) > .001) throw fail(409, 'The original music recording changed. Create another music video from its current asset.'); }
  async function lyricsStatus() {
    let profiles = []; try { profiles = await lyricsOwner?.models?.() || []; } catch {}
    const profile = Array.isArray(profiles) ? profiles.find(row => row?.modelId === MUSIC_VIDEO_ALIGNMENT_MODEL) : null;
    const ready = typeof lyricsOwner?.align === 'function' && profile?.ready === true, maximum = profile?.maxDurationSeconds;
    return { modelId: MUSIC_VIDEO_ALIGNMENT_MODEL, ready, modelReady: profile?.modelReady === true || profile?.ready === true,
      runtimeReady: typeof lyricsOwner?.align === 'function' && (profile?.runtimeReady === true || profile?.ready === true), bundleId: MUSIC_VIDEO_ALIGNMENT_MODEL,
      reason: ready ? null : typeof profile?.reason === 'string' ? profile.reason.slice(0, 300) : 'Prepare the local lyric alignment model in Model Hub.',
      nextAction: ready ? null : { type: 'model-hub', bundleId: MUSIC_VIDEO_ALIGNMENT_MODEL },
      maxDurationSeconds: Number.isFinite(maximum) && maximum > 0 && maximum <= 3600 ? maximum : MUSIC_VIDEO_ALIGNMENT_LIMITS.duration };
  }
  async function projectFor(work) { if (!work.videoProjectId) return null; const project = await videoProjects.get(work.environmentId, work.videoProjectId);
    if (project.environmentId !== work.environmentId || project.id !== work.videoProjectId || project.directorVerification?.required) throw fail(403, 'This music video does not own that video sequence.');
    if (project.musicVideo?.workId !== work.id) throw fail(403, 'This music video does not own that video sequence.'); return project; }
  function subtitleStatus(work) {
    if (!work.lyrics?.lines?.length) return { available: false, reason: 'missing-timing', cueCount: 0 };
    if (work.lyrics.sourceRevision !== work.source.revision) return { available: false, reason: 'stale-timing', cueCount: 0 };
    try {
      const cues = musicVideoSubtitleCues({ lines: work.lyrics.lines, duration: work.source.duration });
      return { available: cues.length > 0, reason: cues.length ? null : 'missing-timing', cueCount: cues.length, sourceRevision: work.lyrics.sourceRevision };
    } catch { return { available: false, reason: 'invalid-timing', cueCount: 0 }; }
  }
  function subtitlePlan(work, sidecar = false) {
    const settings = normalizeMusicVideoSubtitleSettings(work.subtitles);
    const scenes = work.plan?.scenes || [], overrides = work.sceneSubtitles || {};
    const visible = scenes.length ? scenes.some(scene => (Object.hasOwn(overrides,scene.id) ? overrides[scene.id].mode ?? settings.mode : settings.mode) === 'burn') : settings.mode === 'burn';
    if (!sidecar && !visible) return null;
    if (!subtitleStatus(work).available) throw fail(409, 'Find current lyric timing before including subtitles. Existing videos are preserved.');
    const plan = buildMusicVideoSubtitlePlan({ settings, sceneSubtitles: work.sceneSubtitles, scenes: work.plan?.scenes,
      sourceRevision: work.source.revision, lines: work.lyrics.lines, duration: work.source.duration, sidecar });
    return plan.cues.length || sidecar ? plan : null;
  }
  function pruneSceneSubtitles(work) {
    if (!work.sceneSubtitles) return;
    const ids = new Set((work.plan?.scenes || []).map(scene => scene.id));
    work.sceneSubtitles = Object.fromEntries(Object.entries(work.sceneSubtitles).filter(([id]) => ids.has(id)));
    if (!Object.keys(work.sceneSubtitles).length) delete work.sceneSubtitles;
  }
  function legacySubtitlePlan(work) {
    const settings = normalizeMusicVideoSubtitleSettings(work.subtitles);
    return {version:1, settings:Object.fromEntries(['mode','fontId','preset','fontSize','position'].map(key => [key,settings[key]])),
      sourceRevision:work.source.revision, cues:musicVideoSubtitleCues({lines:work.lyrics.lines,duration:work.source.duration})};
  }
  function currentSubtitles(record, work) {
    // A broken optional font installation cannot hide an already saved film
    // or prevent switching captions off. New renders still fail closed.
    try {
      const plan = subtitlePlan(work);
      if (!plan) return record.subtitles?.mode !== 'burn';
      if (record.subtitles?.mode !== 'burn') return false;
      const registry = musicVideoSubtitleFonts();
      const fonts = [...new Set(plan.cues.map(cue => cue.settings.fontId))].sort().map(id => ({id, sha256: registry.find(row => row.id === id)?.sha256}));
      if (record.subtitles.planVersion === 2) return record.subtitles.planDigest === digest(plan) && digest(record.subtitles.fonts) === digest(fonts)
        && (!plan.cues.some(cue => musicVideoSubtitleNeedsRaster(cue.settings)) || record.subtitles.effectsRendererVersion === MUSIC_VIDEO_SUBTITLE_EFFECT_RENDERER_VERSION);
      // Existing V1 exports used only these five settings. New virtual defaults
      // must not make an unchanged saved film stale or trigger a duplicate export.
      const selected = plan.settings;
      if (Object.keys(work.sceneSubtitles || {}).length || selected.position === 'custom' || selected.fadeIn || selected.fadeOut || musicVideoSubtitleNeedsRaster(selected)) return false;
      const legacy = legacySubtitlePlan(work);
      return record.subtitles.planDigest === digest(legacy) && record.subtitles.fontSha256 === registry.find(row => row.id === selected.fontId)?.sha256;
    } catch { return false; }
  }
  function currentExport(record, work, project) {
    if (record.status !== 'complete' || record.deletedAt || work.plan?.settingsFingerprint !== planSettingsKey(work)
      || record.clips?.length !== work.plan?.scenes.length || !currentSubtitles(record, work)) return false;
    return work.plan.scenes.every((scene, index) => {
      const take = selectedTake(project.scenes.find(row => row.id === scene.id)), fileIndex = outputIndex(take), clip = record.clips[index];
      return fileIndex >= 0 && comparableSettings(take.settings) === comparableSettings(sceneSettings(work, scene, project))
        && clip.source?.kind === 'job' && clip.source.promptId === take.promptId && clip.source.fileIndex === fileIndex
        && (clip.source.environmentId || work.environmentId) === (take.environmentId || work.environmentId)
        && (clip.trimStart || 0) === 0 && Math.abs(clip.trimEnd - scene.duration) < 1e-6;
    });
  }
  function execution(work, project) {
    const scenes = (work.plan?.scenes || []).map(scene => {
      const videoScene = project?.scenes?.find(value => value.id === scene.id), selected = selectedTake(videoScene), index = outputIndex(selected);
      const stale = index >= 0 && comparableSettings(selected.settings) !== comparableSettings(sceneSettings(work, scene, project));
      const waiting = workers.get(work.id)?.pending?.includes(scene.id) && !(index >= 0 && comparableSettings(selected.settings) === comparableSettings(sceneSettings(work, scene, project)));
      const inRun = waiting || LIVE.has(project?.run?.status) && project.run.sceneIds?.includes(scene.id) && selected?.runId !== project.run.id;
      return { ...clone(scene), status: stale ? 'stale' : inRun ? project?.run?.currentSceneId === scene.id && LIVE.has(project.run.status) ? 'running' : 'queued'
        : index >= 0 ? 'complete' : selected?.status || 'pending',
        selectedCandidateId: videoScene?.selectedCandidateId || null, promptId: selected?.promptId || null,
        url: index >= 0 ? selected.files[index].url || '' : '', files: clone(selected?.files || []), takes: clone(videoScene?.candidates || []),
        ...(selected?.progress ? { progress: clone(selected.progress) } : {}), error: selected?.error || null };
    });
    const completed = scenes.filter(scene => scene.status === 'complete').length;
    const status = project?.exports?.some(value => value.status === 'exporting') ? 'assembling' : LIVE.has(project?.run?.status) ? project.run.status
      : workers.has(work.id) ? work.operation?.status || 'generating'
        : work.operation?.status === 'planning' ? 'planning'
          : ['failed', 'canceled', 'interrupted'].includes(work.operation?.status) ? work.operation.status
            : project?.exports?.some(value => currentExport(value, work, project) && value.saveStatus === 'saved') ? 'saved'
              : scenes.length && completed === scenes.length ? 'complete' : completed ? 'partial' : work.plan ? 'ready' : 'draft';
    return { status, scenes, progress: { completed, total: scenes.length, ...(work.operation?.progress || {}), phase: work.operation?.phase || project?.run?.phase || status,
      currentSceneId: project?.run?.currentSceneId || null }, run: clone(project?.run || null), exports: (project?.exports || []).map(record => ({ ...clone(record), current: currentExport(record, work, project) })), error: work.operation?.error || project?.run?.error || null };
  }
  async function dto(work) {
    // A native/project read yields while the production worker can commit its
    // final work revision. Never combine that newly completed project with an
    // older work revision: the UI may stop polling and submit a stale Save.
    let current = owned(work.id);
    for (;;) {
      const project = await projectFor(current), latest = owned(work.id);
      if (latest.videoProjectId !== current.videoProjectId) { current = latest; continue; }
      const {creationRequest, ...record} = clone(latest);
      return { ...record, subtitles: normalizeMusicVideoSubtitleSettings(latest.subtitles), subtitleStatus: subtitleStatus(latest), ...(creationRequest ? {creationRequestId:creationRequest.id}:{}), planStale: Boolean(latest.plan && latest.plan.settingsFingerprint !== planSettingsKey(latest)), execution: execution(latest, project) };
    }
  }
  async function get(id) { return dto(owned(id)); }
  async function list() {
    const ordered=[...works.values()].sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)),previews=new Map(),recent=ordered.slice(0,10);
    // Only the visible recent page reads existing owned results. A song input,
    // a pending take or another sequence is never promoted to a video result.
    for(let offset=0;offset<recent.length;offset+=2)await Promise.all(recent.slice(offset,offset+2).map(async work=>{
      try{const preview=musicVideoRecentPreview(work,await projectFor(work));previews.set(work.id,preview?{preview}:{previewStatus:'no-result'});}
      catch{previews.set(work.id,{previewStatus:'unavailable'});}
    }));
    return {items:ordered.map(work=>({id:work.id,name:work.name,revision:work.revision,environmentId:work.environmentId,...(work.creationRequest ? {creationRequestId:work.creationRequest.id}:{}),
      source:{assetId:work.source.assetId,name:work.source.name,duration:work.source.duration},createdAt:work.createdAt,updatedAt:work.updatedAt,
      ...(previews.get(work.id)||{})}))};
  }
  async function create(body) {
    if (!plain(body) || Object.keys(body).some(key => !['requestId', 'name', 'assetId', 'environmentId', 'settings', 'executionBinding', 'concept', 'presentation'].includes(key))) throw fail(400, 'Choose a song, video environment and settings.');
    body = clone(body);
    if (body.requestId !== undefined && (typeof body.requestId !== 'string' || !REQUEST_ID.test(body.requestId))) throw fail(400, 'Use one stable UUID for the music video creation request.');
    if (body.requestId !== undefined) body.requestId = body.requestId.toLowerCase();
    const creationRequest = body.requestId ? {id:body.requestId,digest:digest(body)} : null;
    const environmentId = identifier(body.environmentId, 'video environment');
    if (body.executionBinding !== undefined && (!plain(body.executionBinding) || JSON.stringify(body.executionBinding).length > 8192)) throw fail(400, 'Provide the current execution binding.');
    return lock('collection', async () => {
      const retained = creationRequest && [...works.values()].find(work => work.creationRequest?.id === creationRequest.id);
      if (retained) {
        if (retained.creationRequest.digest !== creationRequest.digest) throw Object.assign(fail(409, 'This creation request belongs to a different music video intent. Read the existing work before creating another request.'), {code:'music_video_request_conflict'});
        return dto(retained);
      }
      const captured = await source(body.assetId);
      return referenceMutation(async () => {
      if (works.size >= 300) throw fail(409, 'The saved music video limit has been reached.');
      const time = stamp(), work = { schemaVersion: 1, id: randomUUID(), revision: 1, name: text(body.name, 'music video name', 160, `${captured.name} · Music video`).trim() || 'Music video',
        environmentId, source: captured, concept: text(body.concept, 'visual direction', 4000), presentation: normalizeMusicVideoPresentation(body.presentation), settings: settings(body.settings),
        ...(creationRequest ? {creationRequest} : {}),
        ...(body.executionBinding ? { executionBinding: clone(body.executionBinding) } : {}), plan: null, previewPlan: null, videoProjectId: null, previousProjectIds: [], operation: null, createdAt: time, updatedAt: time };
      await persist(work); works.set(work.id, work); return dto(work);
      });
    });
  }
  function editPlan(value, issued) {
    if (!plain(value) || !issued || value.id !== issued.id || !Array.isArray(value.scenes) || value.scenes.length !== issued.scenes.length) throw fail(400, 'Apply the current generated scene plan.');
    return { ...clone(issued), scenes: issued.scenes.map((scene, index) => {
      const input = value.scenes[index]; if (!plain(input) || input.id !== scene.id || ['start', 'end', 'duration', 'frames', 'index'].some(key => input[key] !== undefined && input[key] !== scene[key])) throw fail(400, 'Keep the generated song timing and scene order. Edit each scene’s title or visual direction.');
      const prompt = text(input.prompt, 'scene prompt', 16000, scene.prompt).trim(); if (!prompt) throw fail(400, 'Each music video scene needs a visual direction.');
      return { ...scene, prompt, title: text(input.title, 'scene title', 160, scene.title).trim() || scene.title };
    }) };
  }
  async function save(id, body) {
    const expected = revision(body);
    if (body.settingsPatch !== undefined) {
      if (body.settings !== undefined || !plain(body.settingsPatch)) throw fail(400, 'Provide one settings patch.');
      const current = owned(id).settings, patch = body.settingsPatch, merged = { ...clone(current), ...clone(patch) };
      for (const key of ['models','output','contextWindows']) if (patch[key] !== undefined) {
        if (!plain(patch[key])) throw fail(400, 'Provide valid nested video settings.');
        merged[key] = { ...(current[key] || {}), ...clone(patch[key]) };
      }
      const fields = { ...body }; delete fields.settingsPatch;
      body = { ...fields, settings: merged };
    }
    if (Object.keys(body).some(key => !['revision', 'name', 'concept', 'settings', 'executionBinding', 'plan', 'scenes', 'presentation', 'timing', 'split', 'merge', 'cast', 'subtitles', 'sceneSubtitles'].includes(key))) throw fail(400, 'Provide editable music video settings.');
    const subtitles = body.subtitles === undefined ? undefined : normalizeMusicVideoSubtitleSettings(body.subtitles);
    let sceneSubtitles;
    if (body.sceneSubtitles !== undefined) {
      if (!plain(body.sceneSubtitles) || Object.keys(body.sceneSubtitles).length > 96) throw fail(400, 'Choose subtitle overrides for current scenes.');
      sceneSubtitles = Object.fromEntries(Object.entries(body.sceneSubtitles).map(([id,value]) => [identifier(id, 'scene'), value === null ? null : normalizeMusicVideoSceneSubtitleSettings(value)]));
    }
    const cast = body.cast === undefined ? undefined : normalizeCast(body.cast);
    if (workers.has(id) || stopping.has(id)) throw fail(409, 'Stop music video production before changing its inputs.');
    const currentProject = await projectFor(owned(id)); if (active(currentProject)) throw fail(409, 'Stop the current generation before changing this music video.');
    let timingRecipe = null;
    const retained = new Set((currentProject?.scenes || []).filter(scene => outputIndex(selectedTake(scene)) >= 0).map(scene => scene.id));
    const rebaseWanted = Boolean(owned(id).plan && (body.settings !== undefined || body.concept !== undefined || body.presentation !== undefined));
    if (body.timing !== undefined || body.split !== undefined || body.merge !== undefined || rebaseWanted) {
      const recipeId = body.settings?.recipeId ?? owned(id).settings.recipeId, onlyRebase = body.timing === undefined && body.split === undefined && body.merge === undefined;
      let catalog = null; try { catalog = await videoCatalog(owned(id).environmentId); } catch (error) { if (!onlyRebase) throw error; }
      timingRecipe = catalog?.recipes?.find(recipe => recipe.id === recipeId) || null;
      if (!timingRecipe && !rebaseWanted) throw fail(409, 'Select a supported video model before changing scene lengths.');
    }
    const saved = await update(id, work => {
      if (workers.has(id) || stopping.has(id)) throw fail(409, 'Stop music video production before changing its inputs.');
      if (body.name !== undefined) work.name = text(body.name, 'music video name', 160).trim() || work.name;
      if (body.concept !== undefined) work.concept = text(body.concept, 'visual direction', 4000);
      if (body.presentation !== undefined) work.presentation = normalizeMusicVideoPresentation(body.presentation);
      if (subtitles !== undefined) work.subtitles = subtitles;
      const priorRecipeId = work.settings.recipeId;
      if (body.settings !== undefined) work.settings = settings(body.settings);
      if (cast !== undefined) { if (cast) work.cast = cast; else delete work.cast; }
      if (body.executionBinding !== undefined) { if (!plain(body.executionBinding) || JSON.stringify(body.executionBinding).length > 8192) throw fail(400, 'Provide the current execution binding.'); work.executionBinding = clone(body.executionBinding); }
      if (body.plan !== undefined) {
        const issued = work.previewPlan?.id === body.plan.id ? work.previewPlan : work.plan;
        if (issued?.settingsFingerprint !== planSettingsKey(work)) throw fail(409, 'The song, visual direction or video settings changed. Create a new plan before applying it.');
        work.plan = editPlan(body.plan, issued); work.previewPlan = null; work.operation = null;
      }
      if (body.scenes !== undefined) {
        if (!work.plan || !Array.isArray(body.scenes)) throw fail(400, 'Choose existing music video scenes to edit.');
        const ids = new Set();
        for (const row of body.scenes) { if (!plain(row) || ids.has(row.id)) throw fail(400, 'Choose each scene once.'); ids.add(row.id); const scene = work.plan.scenes.find(scene => scene.id === row.id); if (!scene) throw fail(400, 'Choose a scene from this music video.');
          // A directly authored scene may stay empty until it is written;
          // generation refuses an empty scene instead.
          if (row.prompt !== undefined) { const prompt = text(row.prompt, 'scene prompt', 16000).trim(); if (prompt !== scene.prompt) work.plan.authored = true; scene.prompt = prompt; }
          if (row.title !== undefined) scene.title = text(row.title, 'scene title', 160).trim() || scene.title;
          if (row.lipSync !== undefined) { if (typeof row.lipSync !== 'boolean') throw fail(400, 'Choose whether this scene uses lip sync.'); if (row.lipSync !== (scene.lipSync === true)) work.plan.authored = true; scene.lipSync = row.lipSync; }
          if (row.kind !== undefined && row.kind !== (scene.kind || 'auto')) {
            if (!['auto', 'performance', 'imagery'].includes(row.kind)) throw fail(400, 'Choose performance, lyric imagery or automatic for this scene.');
            // A new scene kind is a new direction: its issued prefix is rewritten
            // so the scene's next take uses it and older takes become stale.
            if (row.kind === 'auto') delete scene.kind; else scene.kind = row.kind; work.plan.authored = true;
            scene.nativePromptPrefix = currentPromptPrefix(work, scene);
          }
          if (Object.keys(row).some(key => !['id', 'prompt', 'title', 'lipSync', 'kind'].includes(key))) throw fail(400, 'Edit the existing scene title, prompt, kind and lip sync.');
        }
        work.operation = null;
      }
      if (body.timing !== undefined) {
        if (!work.plan) throw fail(400, 'Apply scenes before changing their lengths.');
        if (timingRecipe.id !== work.settings.recipeId) throw fail(409, 'The video model changed. Reload the music video before changing scene lengths.');
        const scenes = retimeMusicVideoScenes({ scenes: work.plan.scenes, timing: body.timing, duration: work.source.duration, settings: work.settings, recipe: timingRecipe, retained });
        if (scenes.some((scene, index) => scene.end !== work.plan.scenes[index].end || scene.frames !== work.plan.scenes[index].frames)) {
          work.plan = { ...work.plan, scenes, timingBasis: 'user-adjusted' }; work.operation = null;
        }
      }
      if (body.split !== undefined || body.merge !== undefined) {
        if (!work.plan) throw fail(400, 'Apply scenes before splitting or merging them.');
        if (timingRecipe.id !== work.settings.recipeId) throw fail(409, 'The video model changed. Reload the music video before changing scenes.');
        if (body.split !== undefined && (!plain(body.split) || Object.keys(body.split).some(key => !['id', 'at'].includes(key)))) throw fail(400, 'Choose a scene and a split time.');
        if (body.merge !== undefined && (!plain(body.merge) || Object.keys(body.merge).some(key => key !== 'id'))) throw fail(400, 'Choose the scene to merge with the next one.');
        const options = { scenes: work.plan.scenes, settings: work.settings, recipe: timingRecipe, retained };
        let scenes = body.split !== undefined ? splitMusicVideoScene({ ...options, id: body.split.id, at: body.split.at }) : work.plan.scenes;
        if (body.split !== undefined && work.sceneSubtitles?.[body.split.id]) {
          const oldIds = new Set(work.plan.scenes.map(scene => scene.id));
          for (const scene of scenes) if (!oldIds.has(scene.id)) work.sceneSubtitles[scene.id] = clone(work.sceneSubtitles[body.split.id]);
        }
        if (body.merge !== undefined) scenes = mergeMusicVideoScenes({ ...options, scenes, id: body.merge.id });
        work.plan = { ...work.plan, scenes, timingBasis: 'user-adjusted' }; work.operation = null;
      }
      // Direction, cast or model settings changed under an existing plan. When
      // the same model can still render every cut, keep the scenes and their
      // prompts; only scenes whose generation settings changed need new takes.
      // A plan the person shaped (cuts, prompts, kinds) is kept; an untouched
      // AI plan is still rewritten by one-click production as before.
      const personal = work.plan && (work.plan.authored === true || ['user-layout', 'user-adjusted'].includes(work.plan.timingBasis));
      if (personal && work.plan.settingsFingerprint !== planSettingsKey(work) && timingRecipe && timingRecipe.id === work.settings.recipeId && priorRecipeId === work.settings.recipeId) {
        try {
          const scenes = retimeMusicVideoScenes({ scenes: work.plan.scenes, timing: work.plan.scenes.map(scene => ({ id: scene.id, end: scene.end })), duration: work.source.duration, settings: work.settings, recipe: timingRecipe, retained });
          work.plan = { ...work.plan, presentation: clone(work.presentation), settingsFingerprint: planSettingsKey(work), scenes: scenes.map(scene => ({ ...scene, nativePromptPrefix: currentPromptPrefix(work, scene) })) };
        } catch { /* The plan stays stale; scenes must be laid out again for these settings. */ }
      }
      pruneSceneSubtitles(work);
      if (sceneSubtitles !== undefined) {
        const ids = new Set((work.plan?.scenes || []).map(scene => scene.id));
        for (const [sceneId,value] of Object.entries(sceneSubtitles)) {
          if (!ids.has(sceneId)) throw fail(400, 'Choose a scene from this music video.');
          const retained = Object.entries(work.sceneSubtitles || {}).filter(([id]) => id !== sceneId);
          work.sceneSubtitles = Object.fromEntries(value && Object.keys(value).length ? [...retained,[sceneId,value]] : retained);
        }
        pruneSceneSubtitles(work);
      }
    }, { expected }); return dto(saved);
  }
  async function timings(work) {
    const catalog = await videoCatalog(work.environmentId), recipe = catalog.recipes?.find(recipe => recipe.id === work.settings.recipeId);
    if (!recipe || !recipe.available) throw fail(409, recipe?.reason || 'Install and select a supported video model before planning.');
    const scenes = allocateMusicVideoScenes({ duration: work.source.duration, settings: work.settings, recipe });
    let admitted;
    for (const frames of new Set(scenes.map(scene => scene.frames))) {
      const prepared = await videoPreflight(work.environmentId, { settings: { ...work.settings, prompt: 'Music video model and conditioning preparation.', frames, generateAudio: false }, ...(work.executionBinding ? { executionBinding: work.executionBinding } : {}) });
      admitted ||= prepared.settings;
    }
    if (plain(admitted)) work.settings = { ...clone(admitted), frames: work.settings.frames ?? recipe.defaults.frames, prompt: work.settings.prompt || '', generateAudio: false };
    return scenes;
  }
  async function writePlan(work, body, { signal, apply = false } = {}) {
    if (active(await projectFor(work))) throw fail(409, 'Stop the current generation before making another plan.');
    await verifySource(work); check(signal); const scenes = await timings(work); check(signal);
    const measured = Boolean(currentLyrics(work));
    const value = await planner.plan({ source: clone(work.source), scenes: clone(scenes).map(scene => measured ? { ...scene, lyricInspiration: musicVideoSceneLyrics(work, scene) } : scene), lyricsMeasured: measured, visualDirection: work.concept, presentation: clone(work.presentation),
      visualInput: work.settings.mode || 'text', referenceImageCount: work.settings.recipeId === 'fasth3-omni' ? work.settings.referenceSourceIds?.length || 0 : 0, ...(body.modelId ? { modelId: body.modelId } : {}) }, { signal,
      onProgress: progress => update(work.id, next => { next.operation.progress = clone(progress); }, { bump: false }) });
    check(signal);
    if (!Array.isArray(value?.scenes) || value.scenes.length !== scenes.length || value.scenes.some((row, index) => row.id !== scenes[index].id || typeof row.prompt !== 'string' || !row.prompt.trim())) throw fail(422, 'The local writer did not return all planned visual scenes.');
    const generated = { id: randomUUID(), settingsFingerprint: planSettingsKey(work), presentation: clone(work.presentation), audioDuration: work.source.duration, duration: scenes.at(-1).end,
      timingBasis: value.timingBasis || 'uniform-duration-not-lyric-alignment', modelId: value.modelId || body.modelId || '', modelName: value.modelName || '', createdAt: stamp(),
      scenes: scenes.map((scene, index) => ({ ...scene, nativePromptPrefix: currentPromptPrefix(work, scene), prompt: text(value.scenes[index].prompt, 'scene prompt', 16000).trim(), title: text(value.scenes[index].title, 'scene title', 160, scene.title),
        ...(typeof value.scenes[index].lyricInspiration === 'string' ? { lyricInspiration: text(value.scenes[index].lyricInspiration, 'lyric inspiration', 16000) } : {}) })) };
    return update(work.id, next => {
      check(signal); next.settings = clone(work.settings);
      if (apply) { next.plan = generated; pruneSceneSubtitles(next); next.previewPlan = null; next.operation = { ...next.operation, status: 'generating', phase: 'preparing', progress: {} }; }
      else { next.previewPlan = generated; next.operation = { ...next.operation, status: 'complete', phase: 'plan-preview', finishedAt: stamp() }; }
    });
  }
  async function plan(id, body, { signal } = {}) {
    const expected = revision(body); if (Object.keys(body).some(key => !['revision', 'preview', 'modelId'].includes(key))) throw fail(400, 'Choose the local writer for this scene plan.');
    if (body.preview !== undefined && body.preview !== true) throw fail(400, 'Preview the scene plan before applying it.');
    if (workers.has(id) || stopping.has(id)) throw fail(409, 'This music video already has an active operation.');
    const controller = new AbortController(), aborted = () => controller.abort(signal.reason); signal?.addEventListener('abort', aborted, { once: true }); if (signal?.aborted) aborted();
    const worker = { kind: 'plan', controller, promise: null }; workers.set(id, worker);
    const operation = (async () => {
      let admitted = false;
      try {
        const work = await update(id, next => { next.operation = { id: randomUUID(), status: 'planning', phase: 'writing-scenes', startedAt: stamp(), progress: {} }; }, { expected }); admitted = true; notify(work);
        const saved = await writePlan(work, body, { signal: controller.signal });
        return { revision: saved.revision, settings: clone(saved.settings), plan: clone(saved.previewPlan) };
      } catch (error) {
        if (admitted) await update(id, work => { work.operation = { ...work.operation, status: closed ? 'interrupted' : controller.signal.aborted ? 'canceled' : 'failed', error: error.message, finishedAt: stamp() }; }).catch(() => {});
        throw error;
      } finally { signal?.removeEventListener('abort', aborted); if (workers.get(id) === worker) workers.delete(id); }
    })(); worker.promise = operation; return operation;
  }
  // Direct authoring: the AI writes prompts for existing scenes without moving
  // a single cut. Only the chosen scenes change; others keep their prompts.
  function writerInput(work, targetIds, notes) {
    const measured = Boolean(currentLyrics(work));
    return { source: clone(work.source), lyricsMeasured: measured, visualDirection: work.concept, presentation: clone(work.presentation),
      visualInput: work.settings.mode || 'text', referenceImageCount: work.settings.recipeId === 'fasth3-omni' ? work.settings.referenceSourceIds?.length || 0 : 0,
      scenes: work.plan.scenes.map(scene => ({ id: scene.id, index: scene.index, start: scene.start, end: scene.end, duration: scene.duration, prompt: scene.prompt || '',
        ...(scene.kind ? { kind: scene.kind } : {}), lipSync: scene.lipSync === true, ...(measured ? { lyricInspiration: musicVideoSceneLyrics(work, scene) || '' } : {}) })),
      targetIds, ...(notes ? { notes } : {}) };
  }
  async function writeScenes(id, body, { signal } = {}) {
    const expected = revision(body);
    if (Object.keys(body).some(key => !['revision', 'sceneIds', 'onlyEmpty', 'modelId', 'note', 'apply'].includes(key))) throw fail(400, 'Choose the scenes for the local writer.');
    if (body.note !== undefined && (typeof body.note !== 'string' || body.note.length > 600)) throw fail(400, 'Keep the note to the writer under 600 characters.');
    if (workers.has(id) || stopping.has(id)) throw fail(409, 'This music video already has an active operation.');
    const work = owned(id); if (!work.plan) throw fail(409, 'Make scenes before writing them.');
    let targets = body.sceneIds === undefined ? work.plan.scenes.map(scene => scene.id) : body.sceneIds;
    if (!Array.isArray(targets) || targets.some(sceneId => !work.plan.scenes.some(scene => scene.id === sceneId)) || new Set(targets).size !== targets.length) throw fail(400, 'Choose scenes from this music video.');
    if (body.onlyEmpty === true) targets = targets.filter(sceneId => !work.plan.scenes.find(scene => scene.id === sceneId).prompt?.trim());
    if (!targets.length) return { written: [], work: await get(id) };
    const notes = body.note?.trim() ? Object.fromEntries(targets.map(sceneId => [sceneId, body.note.trim()])) : undefined;
    const controller = new AbortController(), aborted = () => controller.abort(signal.reason); signal?.addEventListener('abort', aborted, { once: true });
    const worker = { kind: 'write', controller, promise: null }; workers.set(id, worker);
    let admitted = false;
    try {
      await update(id, next => { next.operation = { id: randomUUID(), status: 'planning', phase: 'writing-scenes', startedAt: stamp(), progress: { completedScenes: 0, totalScenes: targets.length } }; }, { expected }); admitted = true;
      const value = await planner.plan({ ...writerInput(work, targets, notes), ...(body.modelId ? { modelId: body.modelId } : {}) }, { signal: controller.signal,
        onProgress: progress => update(id, next => { next.operation.progress = clone(progress); }, { bump: false }) });
      check(controller.signal);
      const written = new Map((value?.scenes || []).filter(row => targets.includes(row.id) && typeof row.prompt === 'string' && row.prompt.trim()).map(row => [row.id, row.prompt.trim()]));
      if (written.size !== targets.length) throw fail(422, 'The local writer did not return every requested scene.');
      if (body.apply === false) {
        await update(id, next => { next.operation = { ...next.operation, status: 'complete', phase: 'scenes-written', finishedAt: stamp() }; }, { bump: false });
        return { written: [...written].map(([sceneId, prompt]) => ({ sceneId, prompt })), work: await get(id) };
      }
      await update(id, next => { for (const scene of next.plan.scenes) if (written.has(scene.id)) scene.prompt = text(written.get(scene.id), 'scene prompt', 16000); next.plan.authored = true;
        next.operation = { ...next.operation, status: 'complete', phase: 'scenes-written', finishedAt: stamp() }; });
      return { written: [...written].map(([sceneId, prompt]) => ({ sceneId, prompt })), work: await get(id) };
    } catch (error) {
      if (admitted) await update(id, next => { next.operation = { ...next.operation, status: controller.signal.aborted ? 'canceled' : 'failed', error: error.message, finishedAt: stamp() }; }).catch(() => {});
      throw error;
    } finally { signal?.removeEventListener('abort', aborted); if (workers.get(id) === worker) workers.delete(id); }
  }
  // Scenes laid out directly from cut times (song sections and bars chosen in
  // the browser). Prompts start empty or keep the scene they replace.
  async function layout(id, body) {
    const expected = revision(body);
    if (Object.keys(body).some(key => !['revision', 'cuts', 'titles'].includes(key))) throw fail(400, 'Provide the scene cut times.');
    if (workers.has(id) || stopping.has(id)) throw fail(409, 'This music video already has an active operation.');
    const work = clone(owned(id)); if (active(await projectFor(work))) throw fail(409, 'Stop the current generation before laying out scenes again.');
    if (!Array.isArray(body.cuts) || body.cuts.length > MAX_SCENES - 1 || body.cuts.some(value => !Number.isFinite(value))) throw fail(400, 'Provide the scene cut times in seconds.');
    if (body.titles !== undefined && (!Array.isArray(body.titles) || body.titles.length !== body.cuts.length + 1)) throw fail(400, 'Provide one title for each scene.');
    await verifySource(work);
    const catalog = await videoCatalog(work.environmentId), recipe = catalog.recipes?.find(row => row.id === work.settings.recipeId);
    if (!recipe || !recipe.available) throw fail(409, recipe?.reason || 'Install and select a supported video model before laying out scenes.');
    const ends = [...body.cuts, work.source.duration], scenes = ends.map((end, index) => ({ id: randomUUID(), index, start: 0, end, duration: 0, frames: 1,
      title: text(body.titles?.[index], 'scene title', 160, `Scene ${index + 1}`).trim() || `Scene ${index + 1}`, prompt: '' }));
    const timed = retimeMusicVideoScenes({ scenes, timing: scenes.map(scene => ({ id: scene.id, end: scene.end })), duration: work.source.duration, settings: work.settings, recipe, retained: new Set() });
    let admitted;
    for (const frames of new Set(timed.map(scene => scene.frames))) {
      const prepared = await videoPreflight(work.environmentId, { settings: { ...work.settings, prompt: 'Music video model and conditioning preparation.', frames, generateAudio: false }, ...(work.executionBinding ? { executionBinding: work.executionBinding } : {}) });
      admitted ||= prepared.settings;
    }
    const saved = await update(id, next => {
      if (plain(admitted)) next.settings = { ...clone(admitted), frames: next.settings.frames ?? recipe.defaults.frames, prompt: next.settings.prompt || '', generateAudio: false };
      next.plan = { id: randomUUID(), settingsFingerprint: planSettingsKey(next), presentation: clone(next.presentation), audioDuration: next.source.duration, duration: next.source.duration,
        timingBasis: 'user-layout', modelId: '', modelName: '', createdAt: stamp(), scenes: timed.map(scene => ({ ...scene, nativePromptPrefix: currentPromptPrefix(next, scene) })) };
      pruneSceneSubtitles(next);
      next.previewPlan = null; next.operation = null;
    }, { expected });
    return dto(saved);
  }
  // A person chooses which finished take of a scene goes into the film. Only a
  // take made with the scene's current settings can be chosen.
  async function selectTake(id, body) {
    const expected = revision(body);
    if (Object.keys(body).some(key => !['revision', 'sceneId', 'promptId'].includes(key))) throw fail(400, 'Choose a scene and one of its takes.');
    if (workers.has(id) || stopping.has(id)) throw fail(409, 'This music video already has an active operation.');
    const work = owned(id); if (work.revision !== expected) throw fail(409, 'This music video changed in another view. Reload it before applying your edits.');
    const scene = work.plan?.scenes.find(row => row.id === body.sceneId); if (!scene) throw fail(400, 'Choose a scene from this music video.');
    const project = await projectFor(work); if (!project) throw fail(409, 'Generate this scene before choosing a take.'); if (active(project)) throw fail(409, 'Wait for the current generation to finish.');
    const row = project.scenes.find(item => item.id === scene.id), take = row?.candidates?.find(item => item.promptId === body.promptId);
    if (!take || outputIndex(take) < 0) throw fail(400, 'Choose a finished take of this scene.');
    if (comparableSettings(take.settings) !== comparableSettings(sceneSettings(work, scene, project))) throw fail(409, 'That take was made with an earlier prompt or settings. Generate the scene again to use the current direction.');
    await videoProjects.save(work.environmentId, project.id, { revision: project.revision, scenes: project.scenes.map(item => ({ id: item.id, name: item.name, settings: item.settings, random: item.random,
      ...(item.continuation ? { continuation: item.continuation } : {}), selectedCandidateId: item.id === scene.id ? take.promptId : item.selectedCandidateId, trimStart: item.trimStart, trimEnd: item.trimEnd })) });
    const saved = await update(id, next => { next.operation = null; }); return dto(saved);
  }
  // A manual correction remains available for an inspected existing line.
  // Automatic timing below uses actual known-text forced alignment only.
  async function adjustLyricTiming(id, body) {
    const expected = revision(body);
    if (Object.keys(body).some(key => !['revision', 'sourceRevision', 'lines'].includes(key))
      || typeof body.sourceRevision !== 'string' || !/^[a-f0-9]{64}$/i.test(body.sourceRevision)
      || !Array.isArray(body.lines) || !body.lines.length || body.lines.length > MUSIC_VIDEO_SUBTITLE_LIMITS.cues) throw fail(400, 'Provide the current recording revision and a bounded list of lyric line times.');
    const seen = new Set(), changes = body.lines.map(line => {
      if (!plain(line) || Object.keys(line).some(key => !['index', 'start', 'end'].includes(key)) || !Number.isSafeInteger(line.index) || line.index < 0
        || seen.has(line.index) || typeof line.start !== 'number' || !Number.isFinite(line.start) || typeof line.end !== 'number' || !Number.isFinite(line.end)) throw fail(400, 'Choose each existing lyric line index once, with finite start and end seconds.');
      seen.add(line.index);
      const start = Math.round(line.start * 1000) / 1000, end = Math.round(line.end * 1000) / 1000;
      if (line.start < 0 || line.end <= line.start || start < 0 || end <= start) throw fail(400, 'Each lyric line needs an end after its start.');
      return { index: line.index, start, end, requestedEnd: line.end };
    });
    const saved = await update(id, async work => {
      const blocked = () => workers.has(id) || stopping.has(id) || PENDING_OPERATION.has(work.operation?.status) || ['queued', 'running', 'saving', 'canceling'].includes(work.operation?.status);
      if (blocked()) throw fail(409, 'Stop the current music video operation before adjusting lyric timing.');
      if (body.sourceRevision !== work.source.revision || work.lyrics?.sourceRevision !== work.source.revision) throw fail(409, 'Lyric timing must belong to the current original recording. Refresh this work before applying changes.');
      if (!Array.isArray(work.lyrics.lines) || !work.lyrics.lines.length || work.lyrics.lines.length > MUSIC_VIDEO_SUBTITLE_LIMITS.cues) throw fail(409, 'Find lyric lines for this recording before adjusting their times.');
      await verifySource(work);
      const project = await projectFor(work);
      if (active(project) || ['queued', 'planning', 'generating', 'assembling', 'saving', 'canceling'].includes(project?.run?.status)
        || project?.exports?.some(item => ['queued', 'running', 'assembling', 'saving', 'canceling'].includes(item.status)) || blocked()) throw fail(409, 'Stop the current generation or export before adjusting lyric timing.');
      const lines = clone(work.lyrics.lines);
      for (const change of changes) {
        if (change.index >= lines.length) throw fail(400, 'Choose a lyric line from this recording.');
        if (change.end > work.source.duration || change.requestedEnd > work.source.duration) throw fail(400, 'Keep lyric line times inside the original recording.');
        lines[change.index] = { ...lines[change.index], start: change.start, end: change.end, estimated: false };
      }
      for (let index = 0; index < lines.length; index++) {
        const line = lines[index], previous = lines[index - 1];
        if (!line || !Number.isFinite(line.start) || !Number.isFinite(line.end) || line.start < 0 || line.end <= line.start || line.end > work.source.duration
          || previous && (line.start < previous.start || line.end < previous.end)) throw fail(400, 'Keep lyric line start and end times in their original order inside the recording.');
      }
      // This edits only the inspected lines. Window transcripts, section cuts,
      // scene directions, takes and prior exports remain the original records.
      const corrected = new Set((Array.isArray(work.lyrics.correctedLineIndices) ? work.lyrics.correctedLineIndices : []).filter(index => Number.isSafeInteger(index) && index >= 0 && index < lines.length));
      const changed = changes.some(({ index, start, end }) => work.lyrics.lines[index].start !== start || work.lyrics.lines[index].end !== end || work.lyrics.lines[index].estimated !== false || !corrected.has(index));
      if (!changed) return false;
      for (const { index } of changes) corrected.add(index);
      work.lyrics = { ...work.lyrics, lines, timingBasis: 'manual-line-correction', alignmentVersion: 'manual-line-correction-v1',
        correctedLineIndices: [...corrected].sort((a, b) => a - b), timingUpdatedAt: stamp() };
    }, { expected });
    return dto(saved);
  }
  async function findLyrics(id, body) {
    const expected = revision(body);
    if (Object.keys(body).some(key => !['revision', 'modelId'].includes(key))) throw fail(400, 'Choose the lyric alignment model.');
    const modelId = body.modelId ?? MUSIC_VIDEO_ALIGNMENT_MODEL; if (!MUSIC_VIDEO_ALIGNMENT_MODELS.includes(modelId)) throw fail(400, 'Choose the supported local forced alignment model.');
    if (workers.has(id) || stopping.has(id)) throw fail(409, 'This music video already has an active operation.');
    const work = owned(id); if (!work.source.lyrics?.trim()) throw fail(409, 'This song has no recorded lyrics to place.');
    if (work.revision !== expected) throw fail(409, 'This music video changed in another view. Reload it before finding lyric timing.');
    const profile = await lyricsStatus();
    if (!profile.ready) throw Object.assign(fail(409, 'The lyric alignment model is not ready. Prepare it in Model Hub first.'), { code: 'music-video-alignment-not-ready' });
    if (work.source.duration > profile.maxDurationSeconds) throw Object.assign(fail(413, `Lyric alignment currently supports recordings up to ${profile.maxDurationSeconds} seconds. Existing timing was preserved.`), { code: 'music-video-alignment-duration' });
    await verifySource(work);
    if (workers.has(id) || stopping.has(id)) throw fail(409, 'This music video already has an active operation.');
    const controller = new AbortController(), worker = { kind: 'lyrics', controller, promise: null }; workers.set(id, worker);
    try {
      const admitted = await update(id, async next => {
        const project = await projectFor(next);
        if (workers.get(id) !== worker || stopping.has(id) || PENDING_OPERATION.has(next.operation?.status) || ['queued', 'running', 'saving', 'canceling'].includes(next.operation?.status)
          || active(project) || ['queued', 'planning', 'generating', 'assembling', 'saving', 'canceling'].includes(project?.run?.status)
          || project?.exports?.some(item => ['queued', 'running', 'assembling', 'saving', 'canceling'].includes(item.status))) throw fail(409, 'Stop the current operation before aligning the original lyrics.');
        next.operation = { id: randomUUID(), status: 'transcribing', phase: 'lyrics-alignment', startedAt: stamp(), progress: { completed: 0, total: 1 } };
      }, { expected });
      const operationId = admitted.operation.id;
      worker.promise = (async () => {
        try {
          await verifySource(admitted);
          const language = lyricLanguage(admitted.source.lyrics);
          const result = await lyricsOwner.align({ assetId: admitted.source.assetId, duration: admitted.source.duration, text: admitted.source.lyrics, modelId, language, signal: controller.signal,
            // Runtime progress notifications may not await their callback.
            // Only the validated final update may commit new lyric timing.
            onProgress: progress => update(id, next => {
              check(controller.signal); if (next.operation?.id !== operationId) return false;
              const completed = Number.isFinite(progress?.completed) ? Math.max(0, Math.min(1000000, progress.completed)) : 0;
              const total = Number.isFinite(progress?.total) ? Math.max(1, Math.min(1000000, progress.total)) : 1;
              next.operation.progress = { completed, total, ...(typeof progress?.phase === 'string' ? { phase: progress.phase.slice(0, 80) } : {}) };
            }, { bump: false }).catch(() => {}) });
          check(controller.signal);
          if (result?.modelId !== modelId || result?.timingBasis !== 'forced-alignment' || result?.alignmentVersion !== MUSIC_VIDEO_ALIGNMENT_VERSION
            || !Number.isFinite(result.duration) || Math.abs(result.duration - admitted.source.duration) > .1) throw fail(422, 'The aligner returned an unsupported recording or timing contract. Existing timing was preserved.');
          const aligned = alignRecordedLyricsToWords(admitted.source.lyrics, result.words, admitted.source.duration), quality = musicVideoAlignmentQuality(result.quality, aligned.quality);
          await verifySource(admitted); check(controller.signal);
          await update(id, next => {
            check(controller.signal);
            if (next.operation?.id !== operationId || workers.get(id) !== worker || next.source.revision !== admitted.source.revision || next.source.lyrics !== admitted.source.lyrics) throw fail(409, 'This lyric alignment no longer owns the current recording. Existing timing was preserved.');
            next.lyrics = { sourceRevision: admitted.source.revision, modelId, language, timingBasis: 'forced-alignment', alignmentVersion: MUSIC_VIDEO_ALIGNMENT_VERSION,
              ...aligned, quality, createdAt: stamp() };
            next.operation = { ...next.operation, status: 'complete', phase: 'lyrics-found', finishedAt: stamp() }; });
        } catch (error) {
          await update(id, next => { if (next.operation?.id !== operationId) return false;
            next.operation = { ...next.operation, status: controller.signal.aborted ? 'canceled' : 'failed', error: error.message, finishedAt: stamp() }; }).catch(() => {});
        } finally { if (workers.get(id) === worker) workers.delete(id); }
      })();
      return get(id);
    } catch (error) { if (workers.get(id) === worker) workers.delete(id); throw error; }
  }
  async function syncProject(work) {
    let project = await projectFor(work);
    const scenes = work.plan.scenes.map(scene => { const previous = project?.scenes.find(row => row.id === scene.id), nextSettings = sceneSettings(work, scene, project);
      return { id: scene.id, name: scene.title, settings: nextSettings, random: true, trimStart: 0, trimEnd: scene.duration,
        selectedCandidateId: previous && comparableSettings(previous.settings) === comparableSettings(nextSettings) ? previous.selectedCandidateId : null };
    });
    const musicVideo = { workId: work.id, source: clone(work.source), visualDirection: work.concept, presentation: clone(work.presentation), scenes: clone(work.plan.scenes) };
    const audioTrack = { source: { kind: 'asset', assetId: work.source.assetId }, sourceInfo: { revision: work.source.revision }, trimStart: 0, trimEnd: work.source.duration, offset: 0, volumeDb: 0, fadeIn: 0, fadeOut: 0, originalVolumeDb: -60 };
    // The same plan, even after scenes were split or merged, keeps its sequence
    // and retained takes. A newly written plan (all new scene IDs) starts another.
    if (project && work.plan.scenes.some(scene => project.scenes.some(row => row.id === scene.id))) {
      if (active(project)) throw fail(409, 'This music video already has an active generation or assembly.');
      project = await videoProjects.save(work.environmentId, project.id, { revision: project.revision, scenes, audioTrack, name: work.name });
      if (typeof videoProjects.setMusicVideoMetadata === 'function') project = await videoProjects.setMusicVideoMetadata(work.environmentId, project.id, { revision: project.revision, musicVideo });
    } else {
      if (project && active(project)) throw fail(409, 'Wait for the preceding music video sequence to stop.');
      const create = videoProjects.createMusicVideo;
      if (typeof create !== 'function') throw fail(503, 'Music video sequence ownership is unavailable.');
      project = await create(work.environmentId, { name: work.name, scenes, audioTrack, autoReleaseMemory: true, ...(work.executionBinding ? { executionBinding: work.executionBinding } : {}) }, musicVideo);
      await update(work.id, next => { if (next.videoProjectId) next.previousProjectIds = [...new Set([...next.previousProjectIds, next.videoProjectId])].slice(-20); next.videoProjectId = project.id; }, { bump: false });
    }
    return project;
  }
  async function waitProject(work, predicate, signal) { for (;;) { check(signal); const project = await projectFor(owned(work.id)); if (predicate(project)) return project; await delay(pollMs, undefined, { signal }); } }
  async function assemble(work, project, { saveFolder, signal } = {}) {
    await verifySource(work); check(signal);
    let subtitles = subtitlePlan(work);
    // Reuse the exact former V1 cache identity when an unchanged captioned
    // film is already current. Native export still verifies its owned files.
    if (subtitles && project.exports.some(record => record.subtitles?.mode === 'burn' && !record.subtitles.planVersion && currentExport(record,work,project))) subtitles = legacySubtitlePlan(work);
    const clips = work.plan.scenes.map(scene => {
      const row = project.scenes.find(row => row.id === scene.id), take = selectedTake(row), index = outputIndex(take);
      if (index < 0 || comparableSettings(take.settings) !== comparableSettings(sceneSettings(work, scene, project))) throw fail(409, 'Generate or select a completed current take for every music video scene before saving.');
      return { id: scene.id, source: { kind: 'job', environmentId: take.environmentId || work.environmentId, promptId: take.promptId, fileIndex: index }, trimStart: 0, trimEnd: scene.duration };
    });
    project = await videoProjects.save(work.environmentId, project.id, { revision: project.revision, timeline: clips }); check(signal);
    const exported = await videoProjects.exportProject(work.environmentId, project.id, { revision: project.revision, target: 'sequence', format: 'mp4', saveFilm: true,
      ...(saveFolder ? { saveFolder } : {}), ...(subtitles ? { subtitles } : {}), fps: work.settings.fps, width: work.settings.width, height: work.settings.height });
    const pendingExport = exported.exports?.findLast(item => item.status === 'exporting');
    // Stop can precede the native project's asynchronous admission commit. Its
    // first read then has nothing to cancel; cancel our newly admitted export.
    if (signal?.aborted && pendingExport) await videoProjects.cancelExport(work.environmentId, project.id, pendingExport.id);
    check(signal);
    if (!pendingExport) return exported;
    await update(work.id, next => { next.operation.phase = 'assembling'; next.operation.exportId = pendingExport.id; }, { bump: false });
    const completed = await waitProject(work, value => value.exports.find(item => item.id === pendingExport.id)?.status !== 'exporting', signal);
    const result = completed.exports.find(item => item.id === pendingExport.id);
    if (result?.status !== 'complete') throw fail(409, result?.error || 'Music video assembly did not complete.');
    if (result.saveStatus !== 'saved') throw fail(409, result.saveError || 'The music video was assembled, but its output could not be saved to Assets. Try Save again.');
    return completed;
  }
  // Each scene is its own native run. The video project releases model memory
  // when a run finishes; one long run kept the text encoder and video model
  // staged together, which overflowed 32 GB with FastH3 and slowed a 100 s
  // scene to over ten minutes.
  async function submitScene(work, project, sceneId, signal) {
    project = await videoProjects.generate(work.environmentId, project.id, { revision: project.revision, sceneIds: [sceneId], executionEnvironmentId: work.environmentId,
      ...(work.executionBinding ? { executionBinding: work.executionBinding } : {}) });
    if (signal?.aborted && LIVE.has(project.run?.status)) await videoProjects.stop(work.environmentId, project.id);
    check(signal); return project;
  }
  // Each lip-synced scene needs its exact song slice as an owned audio source
  // before its settings are compiled; a retimed scene gets a fresh slice.
  async function prepareLipSync(work, signal) {
    const pending = (work.plan?.scenes || []).filter(scene => scene.lipSync === true && lipSyncSegment(work, scene) && !lipSyncSource(work, scene));
    if (!pending.length) return work;
    if (typeof songSegment !== 'function') throw fail(503, 'Lip sync needs the existing audio reference owner.');
    const recipe = (await videoCatalog(work.environmentId)).recipes?.find(row => row.id === work.settings.recipeId);
    if (!recipe?.supportsGuideAudio) throw fail(409, recipe?.guideAudioSupport?.reason || 'Lip sync needs MiniMax H3 or FastH3 Omni with a fixed-soundtrack guide.');
    const prepared = new Map();
    for (const scene of pending) {
      check(signal); const segment = lipSyncSegment(work, scene);
      const value = await songSegment(work.environmentId, { assetId: work.source.assetId, mediaType: 'audio', trimStart: segment.start, trimEnd: segment.end });
      if (!ID.test(value?.id || '')) throw fail(502, 'The song slice for lip sync could not be prepared.');
      prepared.set(scene.id, { ...segment, sourceId: value.id });
    }
    return update(work.id, next => { for (const scene of next.plan.scenes) if (prepared.has(scene.id)) scene.guideAudio = prepared.get(scene.id); }, { bump: false });
  }
  async function prepareProduction(work, body, { assembleOnly = false, signal, worker } = {}) {
    await verifySource(work); check(signal);
    if (!assembleOnly) work = await prepareLipSync(work, signal);
    const current = await projectFor(work); if (active(current)) throw fail(409, 'The music video already has an active generation or assembly.');
    if (assembleOnly && !current) throw fail(409, 'Generate the visual scenes before saving this music video.');
    let project = assembleOnly ? current : await syncProject(work); check(signal);
    if (!assembleOnly) {
      const missing = project.scenes.filter(scene => outputIndex(selectedTake(scene)) < 0 || comparableSettings(selectedTake(scene)?.settings) !== comparableSettings(scene.settings)).map(scene => scene.id);
      const sceneIds = [...(body.sceneIds || missing)];
      if (sceneIds.length) {
        if (worker) worker.pending = sceneIds.slice(1);
        project = await submitScene(work, project, sceneIds[0], signal);
      }
    }
    return project;
  }
  async function finishProduction(id, body, admitted, project, worker, { assembleOnly = false } = {}) {
    const { controller } = worker;
    while (!assembleOnly && LIVE.has(project.run?.status)) {
      project = await waitProject(admitted, value => !LIVE.has(value.run?.status), controller.signal);
      if (project.run?.status !== 'complete') throw fail(409, project.run?.error || 'Music video generation stopped before all selected scenes completed.');
      const next = worker.pending?.shift(); if (!next) break;
      check(controller.signal); project = await submitScene(admitted, project, next, controller.signal);
    }
    if (worker.pending) worker.pending = [];
    check(controller.signal);
    const latest = owned(id), complete = project.scenes.every(scene => outputIndex(selectedTake(scene)) >= 0 && comparableSettings(selectedTake(scene).settings) === comparableSettings(scene.settings));
    if (assembleOnly || body.autoSave !== false && complete) { await update(id, work => { work.operation.status = 'assembling'; work.operation.phase = 'assembling'; }, { bump: false }); project = await assemble(latest, project, { saveFolder: body.saveFolder, signal: controller.signal }); }
    const saved = await update(id, work => { check(controller.signal); work.operation.status = 'complete'; work.operation.phase = project.exports.some(item => currentExport(item, work, project) && item.saveStatus === 'saved') ? 'saved' : 'scenes-complete'; work.operation.finishedAt = stamp(); }); notify(saved);
  }
  async function productionError(id, worker, error) {
    const saved = await update(id, work => { work.operation.status = closed ? 'interrupted' : worker.controller.signal.aborted ? 'canceled' : 'failed'; work.operation.error = error.message; work.operation.finishedAt = stamp(); }).catch(() => null); if (saved) notify(saved);
  }
  async function produce(id, body, { assembleOnly = false } = {}) {
    const expected = revision(body);
    if (Object.keys(body).some(key => !['revision', 'sceneIds', 'autoSave', 'saveFolder'].includes(key))) throw fail(400, 'Choose scenes and whether to assemble the finished music video.');
    if (body.autoSave !== undefined && typeof body.autoSave !== 'boolean') throw fail(400, 'Choose whether to assemble and save after generation.');
    if (workers.has(id) || stopping.has(id)) throw fail(409, 'This music video already has an active operation.');
    const sourceWork = owned(id); if (!sourceWork.plan || sourceWork.plan.settingsFingerprint !== planSettingsKey(sourceWork)) throw fail(409, 'Apply a scene plan matching the current song and video settings before generating.');
    if (body.sceneIds !== undefined && (!Array.isArray(body.sceneIds) || !body.sceneIds.length || new Set(body.sceneIds).size !== body.sceneIds.length || body.sceneIds.some(sceneId => !sourceWork.plan.scenes.some(scene => scene.id === sceneId)))) throw fail(400, 'Choose different scenes from this music video.');
    if (!assembleOnly) { const empty = sourceWork.plan.scenes.findIndex(scene => (body.sceneIds ? body.sceneIds.includes(scene.id) : true) && !scene.prompt?.trim());
      if (empty >= 0) throw fail(400, `Write scene ${empty + 1} before generating it.`); }
    const controller = new AbortController(), worker = { kind: assembleOnly ? 'save' : 'generate', controller, promise: null }; workers.set(id, worker);
    let admitted;
    try {
      admitted = await update(id, work => { work.operation = { id: randomUUID(), status: assembleOnly ? 'assembling' : 'generating', phase: assembleOnly ? 'assembling' : 'preparing', startedAt: stamp() }; }, { expected });
      const project = await prepareProduction(admitted, body, { assembleOnly, signal: controller.signal, worker });
      const job = (async () => {
        try {
          await finishProduction(id, body, admitted, project, worker, { assembleOnly });
        } catch (error) {
          await productionError(id, worker, error);
        } finally { if (workers.get(id) === worker) workers.delete(id); }
      })(); worker.promise = job; notify(admitted); return get(id);
    } catch (error) {
      if (admitted) await update(id, work => { work.operation = { ...work.operation, status: controller.signal.aborted ? 'canceled' : 'failed', error: error.message, finishedAt: stamp() }; }).catch(() => {});
      if (workers.get(id) === worker) workers.delete(id); throw error;
    }
  }
  async function createFilm(id, body) {
    const expected = revision(body);
    if (Object.keys(body).some(key => !['revision', 'modelId', 'saveFolder'].includes(key))) throw fail(400, 'Choose the local writer and optional output folder for this music video.');
    if (workers.has(id) || stopping.has(id)) throw fail(409, 'This music video already has an active operation.');
    const controller = new AbortController(), worker = { kind: 'produce', controller, promise: null }; workers.set(id, worker);
    let admitted;
    try {
      admitted = await update(id, work => {
        const needsPlan = !work.plan || work.plan.settingsFingerprint !== planSettingsKey(work);
        work.operation = { id: randomUUID(), status: needsPlan ? 'planning' : 'generating', phase: needsPlan ? 'writing-scenes' : 'preparing', startedAt: stamp(), progress: {} };
      }, { expected });
      notify(admitted);
      worker.promise = (async () => {
        try {
          let work = admitted;
          // One authored scene plan and the existing native sequence are one
          // cancelable operation. No extra review, retry or director pipeline.
          if (!work.plan || work.plan.settingsFingerprint !== planSettingsKey(work)) {
            work = await writePlan(work, body, { signal: controller.signal, apply: true }); notify(work);
          }
          check(controller.signal);
          const project = await prepareProduction(work, body, { signal: controller.signal, worker });
          await finishProduction(id, { ...body, autoSave: true }, work, project, worker);
        } catch (error) { await productionError(id, worker, error); }
        finally { if (workers.get(id) === worker) workers.delete(id); }
      })();
      return get(id);
    } catch (error) {
      if (admitted) await productionError(id, worker, error);
      if (workers.get(id) === worker) workers.delete(id); throw error;
    }
  }
  async function stop(id, body = {}) {
    if (!plain(body) || Object.keys(body).some(key => !['revision','operationId'].includes(key))) throw fail(400, 'Stop only the selected music video operation.');
    const expected = body.revision === undefined ? undefined : revision(body);
    if (body.operationId !== undefined) identifier(body.operationId, 'music video operation');
    let worker, terminal = false, reserved = false;
    try {
    const work = await update(id, next => {
      if (body.operationId !== undefined && next.operation?.id !== body.operationId) throw fail(409, 'This music video operation changed. Read the current work before stopping it.');
      if (body.operationId !== undefined && !PENDING_OPERATION.has(next.operation?.status)) {terminal = true; return false;}
      if (stopping.has(id)) throw fail(409, 'This music video operation is already stopping.');
      // Keep admission blocked even if the aborted worker finishes while native
      // project cancellation is waiting on I/O. A late stop must never reach a
      // newly admitted run on the same project.
      stopping.add(id); reserved = true;
      worker = workers.get(id); worker?.controller.abort();
      if (PENDING_OPERATION.has(next.operation?.status)) next.operation = { ...next.operation, status: 'stopping' };
    }, { expected, bump: false });
    if (terminal) return get(id);
    const project = await projectFor(work);
    if (LIVE.has(project?.run?.status)) await videoProjects.stop(work.environmentId, project.id);
    for (const record of project?.exports || []) if (record.status === 'exporting') await videoProjects.cancelExport(work.environmentId, project.id, record.id);
    if (!worker) await update(id, next => { if (next.operation?.id !== work.operation?.id) return false; if (next.operation?.status === 'stopping') next.operation = { ...next.operation, status: 'canceled', finishedAt: stamp() }; });
    return get(id);
    } finally { if (reserved) stopping.delete(id); }
  }
  async function applyPreview(id, body) {
    const expected = revision(body);
    if (!plain(body) || Object.keys(body).some(key => !['revision','planId'].includes(key))) throw fail(400, 'Apply the selected issued preview plan.');
    identifier(body.planId, 'preview plan');
    const current = owned(id);
    if (current.revision !== expected || current.previewPlan?.id !== body.planId) throw fail(409, 'The preview plan changed. Read the current work before applying it.');
    return save(id, { revision: expected, plan: clone(current.previewPlan) });
  }
  async function getSubtitles(id, format = 'srt') {
    if (!['srt', 'vtt'].includes(format)) throw fail(400, 'Choose SRT or WebVTT subtitles.');
    const work = owned(id); await verifySource(work);
    if (!subtitleStatus(work).available) throw fail(409, 'Find current lyric timing before downloading subtitles.');
    const cues = subtitlePlan(work, true).cues;
    const filename = (work.name.replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').trim().slice(0, 120) || 'Music video') + '.' + format;
    const cueCount = cues.filter((cue,index) => !index || cue.text !== cues[index-1].text || cue.start !== cues[index-1].end).length;
    return { workId: id, revision: work.revision, sourceRevision: work.source.revision, format, filename, mimeType: format === 'vtt' ? 'text/vtt; charset=utf-8' : 'application/x-subrip; charset=utf-8', cueCount, content: serializeMusicVideoSubtitles(cues, format) };
  }
  const subtitleMasks = new Map();
  const pendingSubtitleMasks = new Map();
  let subtitleMaskBytes = 0;
  async function getSubtitleMask(id, query) {
    const allowed = ['revision','at','fontId','preset','fontSize','material','width','height'];
    if ([...query.keys()].some(key => !allowed.includes(key) || query.getAll(key).length !== 1)) throw fail(400,'Choose only registered subtitle preview options.');
    const work = owned(id), expected = Number(query.get('revision')), at = Number(query.get('at'));
    if (!query.has('revision') || !Number.isSafeInteger(expected) || expected !== work.revision) throw fail(409,'This music video changed. Reload its current subtitle preview.');
    await verifySource(work);
    if (!query.has('at') || !query.get('at').trim() || !Number.isFinite(at) || at < 0 || at >= work.source.duration) throw fail(400,'Choose a subtitle time inside the song.');
    if (!subtitleStatus(work).available) throw fail(409,'Find current lyric timing before previewing subtitle effects.');
    const cue = musicVideoSubtitleAt(musicVideoSubtitleCues({lines:work.lyrics.lines,duration:work.source.duration}),at);
    if (!cue) throw fail(404,'There are no timed lyrics at this song position.');
    const width = Number(query.get('width')), height = Number(query.get('height'));
    if (![width,height].every(value => Number.isInteger(value) && value >= 64 && value <= 4096 && value % 2 === 0)) throw fail(400,'Choose subtitle preview dimensions from 64 to 4096 even pixels.');
    const settings = normalizeMusicVideoSubtitleSettings({mode:'burn',fontId:query.get('fontId') || 'pretendard',preset:query.get('preset') || 'clean',fontSize:query.has('fontSize') ? Number(query.get('fontSize')) : 44,...(query.has('material')?{material:query.get('material')}:{})});
    const key = digest({text:cue.text,fontId:settings.fontId,preset:settings.preset,fontSize:settings.fontSize,...(settings.material?{material:settings.material}:{}),width,height});
    let result = subtitleMasks.get(key);
    if (result) { subtitleMasks.delete(key); subtitleMasks.set(key,result); }
    else {
      let promise = pendingSubtitleMasks.get(key);
      if (!promise) {
        if (pendingSubtitleMasks.size >= 4) throw fail(429,'Subtitle previews are busy. Try this preview again shortly.');
        promise = (async () => {
          const font = await resolveMusicVideoSubtitleFont(settings.fontId);
          const mask = await createMusicVideoSubtitleEffectMask({cue:{...cue,settings},width,height,font});
          const bytes = mask.data.byteLength;
          const value = {width:mask.width,height:mask.height,textBox:mask.textBox,signature:mask.signature,rgbaBase64:Buffer.from(mask.data.buffer,mask.data.byteOffset,bytes).toString('base64')};
          const size = Buffer.byteLength(value.rgbaBase64);
          if (size > 12 * 1024 * 1024) throw fail(413,'This subtitle is too large for effect preview. Reduce its font size or line length.');
          while (subtitleMasks.size && (subtitleMaskBytes + size > 32 * 1024 * 1024 || subtitleMasks.size >= 16)) { const oldest = subtitleMasks.keys().next().value; subtitleMaskBytes -= subtitleMasks.get(oldest).size; subtitleMasks.delete(oldest); }
          const entry = {value,size}; subtitleMasks.set(key,entry); subtitleMaskBytes += size; return entry;
        })();
        pendingSubtitleMasks.set(key,promise);
        promise.finally(() => { if (pendingSubtitleMasks.get(key) === promise) pendingSubtitleMasks.delete(key); }).catch(() => {});
      }
      result = await promise;
    }
    if (owned(id).revision !== expected) throw fail(409,'This music video changed while preparing its subtitle preview.');
    return {...result.value,revision:expected,canvas:{width,height},cue:{start:cue.start,end:cue.end}};
  }
  async function handleNative({ method, path, body = {}, query = new URLSearchParams(), signal }) {
    if (!(query instanceof URLSearchParams)) query = new URLSearchParams(query);
    if (path === PREFIX + '/subtitles/fonts' && method === 'GET') return { data: { fonts: musicVideoSubtitleFonts() } };
    if (path === PREFIX + '/subtitles/effects' && method === 'GET') return {data:{effects:MUSIC_VIDEO_SUBTITLE_EFFECTS,materials:MUSIC_VIDEO_SUBTITLE_MATERIALS,rendererVersion:MUSIC_VIDEO_SUBTITLE_EFFECT_RENDERER_VERSION,experimental:true,limits:MUSIC_VIDEO_SUBTITLE_EFFECT_LIMITS,durationSeconds:{min:0,max:2},supports:['entrance','exit','materials','common-and-scene-overrides'],output:'mp4-overlay'}};
    const fontMatch = path.match(/^\/api\/music-video\/subtitles\/fonts\/([a-z]+)$/);
    if (fontMatch && method === 'GET') {
      const font = await resolveMusicVideoSubtitleFont(fontMatch[1]), handle = await open(font.path, 'r');
      return { file: { handle, mime: font.path.toLowerCase().endsWith('.ttf') ? 'font/ttf' : 'font/otf', cacheKey: 'mv-font-' + font.sha256 } };
    }
    const maskMatch = path.match(/^\/api\/music-video\/works\/([A-Za-z0-9_-]+)\/subtitle-mask$/);
    if (maskMatch && method === 'GET') return {data:await run(() => getSubtitleMask(maskMatch[1],query)),headers:{'Cache-Control':'no-store'}};
    const subtitleMatch = path.match(/^\/api\/music-video\/(mcp\/)?works\/([A-Za-z0-9_-]+)\/subtitles$/);
    if (subtitleMatch && method === 'GET') {
      if ([...query.keys()].some(key => key !== 'format')) throw fail(400, 'Choose only the subtitle download format.');
      const value = await run(() => getSubtitles(subtitleMatch[2], query.get('format') || 'srt'));
      return subtitleMatch[1] ? { data: value } : { data: value.content, headers: { 'Content-Type': value.mimeType, 'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(value.filename), 'Cache-Control': 'no-store' } };
    }
    if (path === PREFIX + '/status' && method === 'GET') return { data: await run(async () => ({ ...(await planner.status?.() || { ready: false, models: [], reason: 'The local writer is unavailable.' }), lyrics: await lyricsStatus() })) };
    const sourceMatch = path.match(/^\/api\/music-video\/sources\/([A-Za-z0-9_-]+)$/);
    if (sourceMatch && method === 'GET') return { data: await run(() => source(sourceMatch[1])) };
    const match = path.match(/^\/api\/music-video\/works(?:\/([A-Za-z0-9_-]+))?(?:\/(plan|apply|generate|produce|stop|save|lyrics\/timing|lyrics|layout|write|take))?$/); if (!match) return null;
    const [, id, action] = match;
    if (!id && !action && method === 'GET') return { data: await run(list) };
    if (!id && !action && method === 'POST') return { status: 201, data: await run(() => create(body)) };
    if (id && !action && method === 'GET') return { data: await run(() => get(id)) };
    if (id && !action && method === 'POST') return { data: await run(() => save(id, body)) };
    if (id && action && method === 'POST') return { ...(['generate', 'produce', 'save', 'lyrics'].includes(action) ? { status: 202 } : {}), data: await run(() => ({ plan: () => plan(id, body, { signal }), apply: () => applyPreview(id, body), generate: () => produce(id, body), produce: () => createFilm(id, body), stop: () => stop(id, body), save: () => produce(id, body, { assembleOnly: true }),
      lyrics: () => findLyrics(id, body), 'lyrics/timing': () => adjustLyricTiming(id, body), layout: () => layout(id, body), write: () => writeScenes(id, body, { signal }), take: () => selectTake(id, body) }[action])()) };
    throw fail(405, 'This music video action does not support that method.');
  }
  async function handle(request) {
    if (!request.path.startsWith(PREFIX + '/')) return null;
    const selection = parseMusicVideoMcpProjection(request.query || new URLSearchParams());
    if (selection) {
      const match = request.path.match(/^\/api\/music-video\/works(?:\/([A-Za-z0-9_-]+))?(?:\/(plan|apply|generate|produce|stop|save|lyrics\/timing|lyrics|layout|write|take))?$/);
      const allowed = request.method === 'GET'
        ? /^\/api\/music-video\/sources\/[A-Za-z0-9_-]+$/.test(request.path) ? ['source'] : match ? match[1] ? ['work','scene','settings','lyrics'] : ['list'] : []
        : request.method === 'POST' && match ? match[2] === 'plan' ? ['plan'] : match[2] === 'write' ? ['written'] : ['work'] : [];
      if (!allowed.includes(selection.view)) throw fail(400, 'Choose the supported Music Video response view for this endpoint.');
    }
    const result = await handleNative(request);
    return result && selection ? { ...result, data: projectMusicVideoMcpResponse(selection.view, result.data, selection.params) } : result;
  }
  return { handle, list: () => run(list), source: id => run(() => source(id)), create: body => run(() => create(body)), get: id => run(() => get(id)), save: (id, body) => run(() => save(id, body)),
    subtitles: (id, format) => run(() => getSubtitles(id, format)),
    plan: (id, body, options) => run(() => plan(id, body, options)), produce: (id, body) => run(() => createFilm(id, body)), generate: (id, body) => run(() => produce(id, body)), saveFilm: (id, body) => run(() => produce(id, body, { assembleOnly: true })), stop: (id, body) => run(() => stop(id, body)),
    busy: environmentId => [...new Set([...workers.keys(), ...stopping])].some(id => !environmentId || owned(id).environmentId === environmentId),
    lyrics: (id, body) => run(() => findLyrics(id, body)), adjustLyricTiming: (id, body) => run(() => adjustLyricTiming(id, body)), layout: (id, body) => run(() => layout(id, body)), write: (id, body, options) => run(() => writeScenes(id, body, options)), selectTake: (id, body) => run(() => selectTake(id, body)),
    referencedAssetIds: () => new Set([...works.values()].flatMap(work => [work.source.assetId, ...(work.cast?.references || []).map(row => row.assetId)])),
    close() { if (closing) return closing; closed = true; for (const worker of workers.values()) worker.controller.abort();
      closing = Promise.allSettled([...pending]).then(() => Promise.allSettled([...workers.values()].map(worker => worker.promise))).then(() => Promise.allSettled([...locks.values()])); return closing; } };
}
