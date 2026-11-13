// Film: a screenplay-shaped work (scenes and shots) produced through the
// ordinary Video project lifecycle. This service owns the film work, its
// spoken lines and its sound bed. Queueing, takes, media validation, FFmpeg
// assembly and asset indexing stay with the existing Video project owner.
import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, writeFile, rename, unlink, lstat, realpath, stat, open, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { startupStateMatches, withStartupState } from './saved-work-startup.mjs';
import { filmLayoutShot, compileFilmKeyframePrompt, filmCoverageCrop, compileFilmRedrawPrompt, FILM_LIMITS, FILM_LINE_LEAD_SECONDS, FILM_LINE_TAIL_SECONDS, FILM_FRAMINGS, FILM_MOVEMENTS, FILM_DIALOGUE_MODES, FILM_SHOT_SOUNDS, FILM_NARRATOR,
  normalizeFilmStory, normalizeFilmSound, normalizeFilmCast, normalizeFilmLocations, normalizeFilmScenes, filmShotSound, filmVoiceFor, filmShots, filmDuration,
  filmShotFrames, packFilmReels, filmShotReferences, compileFilmShotPrompt, filmDigest, filmOutline, filmStateShot } from './film-plan.mjs';
import { judgeFilmTake, FILM_REVIEW, FILM_REVIEW_TEXT } from './film-review.mjs';
import { filmBeats, filmBeatSettings, lintFilmBeats, judgeFilmBeat, filmBeatLead, filmCastingSettings, filmCastingText, FILM_BEAT, FILM_BEAT_MASTERS } from './film-beats.mjs';
import { findCuts, trimSpeechArgs, speechTooLong, speechMatch, speechMatches, FILM_SPEECH_MATCH, wavDuration, runFfmpeg, padSpeechArgs, mixBedArgs, measureMeanVolume, measurePeakVolume, ambienceGain, nativeSpeechGain } from './film-audio.mjs';

const PREFIX = '/api/film';
const ID = /^[A-Za-z0-9_-]{1,128}$/;
const FILE = /^[a-f0-9-]{36}\.json$/;
const LIVE = new Set(['running', 'stopping']);
const PENDING_OPERATION = new Set(['preparing', 'speaking', 'generating', 'assembling', 'stopping']);
const MAX_BYTES = 8 * 1024 * 1024;
const GUIDE_MIN_SECONDS = 2, GUIDE_MAX_SECONDS = 15;
const DEFAULT_SPEECH_MODEL = 'qwen3-tts-custom-voice', CLONE_SPEECH_MODEL = 'cosyvoice3-0.5b', SPEECH_ATTEMPTS = 3, SPEECH_CHECK = 3, SPEECH_TRIM = 2;
const clone = value => structuredClone(value);
const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const fail = (statusCode, message, code) => Object.assign(new Error(message), { statusCode, ...(code ? { code } : {}) });
const stamp = () => new Date().toISOString();
const identifier = (value, name) => { if (typeof value !== 'string' || !ID.test(value)) throw fail(400, `Choose a valid ${name}.`); return value; };
const revision = body => { if (!plain(body) || !Number.isSafeInteger(body.revision) || body.revision < 1) throw fail(400, 'Include the current film revision.'); return body.revision; };
const check = signal => { if (signal?.aborted) throw Object.assign(fail(499, 'Film production stopped.'), { name: 'AbortError' }); };
const active = project => LIVE.has(project?.run?.status) || project?.exports?.some(item => item.status === 'exporting');
const selectedTake = scene => scene?.candidates?.find(item => item.promptId === scene.selectedCandidateId);
const outputIndex = take => take?.status === 'complete' && take.outputsFinalized !== false
  ? take.files?.findIndex(file => /\.(mp4|webm|mov)$/i.test(file.filename || '') && (!file.mimeType || file.mimeType.startsWith('video/'))) ?? -1 : -1;

// The film keeps the model and picture format; each shot supplies its own
// prompt, length, pictures and sound.
const BASE_SETTINGS = ['recipeId', 'width', 'height', 'fps', 'seed', 'steps', 'cfg', 'memoryMode', 'models', 'loras', 'refImageSize', 'samplingProfileId', 'decodingProfileId', 'contextWindows', 'output', 'negativePrompt'];
function baseSettings(value = {}) {
  if (!plain(value) || JSON.stringify(value).length > 96000) throw fail(400, 'Provide ordinary video model settings, without a graph.');
  const result = Object.fromEntries(BASE_SETTINGS.filter(key => value[key] !== undefined).map(key => [key, clone(value[key])]));
  if (typeof result.recipeId !== 'string' || !ID.test(result.recipeId)) throw fail(400, 'Choose a video model for this film.');
  result.output = { ...(plain(result.output) ? result.output : {}), format: 'mp4' };
  return result;
}
// A take records what the sequence added when it rendered: the previous
// frame as a guide or as one more picture with its note. Those belong to the
// run, not to the written shot.
function takeSettings(take) {
  const result = clone(take?.settings || {}), dependency = take?.continuation, added = dependency?.boundarySourceId;
  if (!dependency?.target || !added) return result;
  if (dependency.target === 'guide' && result.guideSourceId === added) delete result.guideSourceId;
  if (Array.isArray(result.referenceSourceIds) && result.referenceSourceIds.at(-1) === added) result.referenceSourceIds = result.referenceSourceIds.slice(0, -1);
  if (dependency.target === 'reference' && typeof result.prompt === 'string') { const at = result.prompt.lastIndexOf('\nDisplayed previous state:'); if (at >= 0) result.prompt = result.prompt.slice(0, at); }
  return result;
}
const comparable = value => { const result = clone(value || {}); delete result.seed;
  if (result.generateAudio !== true && result.models) delete result.models.audioVae;
  for (const key of ['sourceId', 'lastSourceId', 'guideSourceId']) if (result[key] === '' || result[key] === undefined) delete result[key];
  return filmDigest(result); };

export async function createFilm({ directory, videoProjects, videoCatalog, videoPreflight, videoSource, voice, readSpeech, readTake, readImage, faces, imageEdit, uploadAudio, resolveAudioFile, releaseMemory, videoGenerate, videoJob, videoCancel, readVoicePreset, ffmpegPath,
  onActivity = () => {}, pollMs = 1000, persistRename = rename, referenceMutation = task => task() } = {}) {
  if (!directory || !videoProjects || typeof videoCatalog !== 'function' || typeof videoPreflight !== 'function') throw new TypeError('Film needs the existing video services.');
  ffmpegPath ??= (await import('ffmpeg-static')).default;
  await mkdir(directory, { recursive: true });
  if ((await lstat(directory)).isSymbolicLink()) throw fail(403, 'Film storage must be private.');
  const root = await realpath(directory), speechRoot = join(root, 'speech'), works = new Map(), locks = new Map(), workers = new Map(), stopping = new Set(), pending = new Set();
  await mkdir(speechRoot, { recursive: true });
  const clipRoot = join(root, 'clips'), filmRoot = join(root, 'films');
  await mkdir(clipRoot, { recursive: true }); await mkdir(filmRoot, { recursive: true });
  let closed = false, closing;

  async function persist(work) {
    return referenceMutation(async () => {
      const filename = join(root, `${work.id}.json`), temporary = filename + '.' + randomUUID() + '.tmp',
        bytes = JSON.stringify(withStartupState('film', work, PENDING_OPERATION.has(work.operation?.status)));
      if (Buffer.byteLength(bytes) > MAX_BYTES) throw fail(413, 'This film contains too much saved data.');
      try {
        await writeFile(temporary, bytes, { flag: 'wx' });
        for (let attempt = 0; ; attempt++) { try { await persistRename(temporary, filename); break; }
          catch (error) { if (!['EPERM', 'EACCES', 'EBUSY'].includes(error.code) || attempt >= 5) throw error; await delay(10 * 2 ** attempt); } }
      } finally { await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
    });
  }
  for (const name of (await readdir(root)).filter(name => FILE.test(name))) {
    const filename = join(root, name), info = await lstat(filename);
    if (!info.isFile() || info.isSymbolicLink() || info.size > MAX_BYTES) throw fail(503, `The saved film ${name} is not a valid private file. It was preserved.`);
    let saved; try { saved = JSON.parse(await readFile(filename, 'utf8')); } catch { throw fail(503, `The saved film ${name} could not be read. It was preserved.`); }
    const { _awiwStartup, ...work } = saved || {};
    if (work?.schemaVersion !== 1 || work.id + '.json' !== name || !Number.isSafeInteger(work.revision) || !ID.test(work.environmentId || '') || !plain(work.settings) || !Array.isArray(work.scenes))
      throw fail(503, `The saved film ${name} is invalid. It was preserved.`);
    if (PENDING_OPERATION.has(work.operation?.status)) {
      work.operation = { ...work.operation, status: 'interrupted', error: 'AWIW restarted. Finished shots are kept; continue the remaining shots when ready.', finishedAt: stamp() };
      work.revision++; work.updatedAt = stamp(); await persist(work);
    } else if (!startupStateMatches(_awiwStartup, 'film')) await persist(work);
    works.set(work.id, work);
  }

  const owned = id => { identifier(id, 'film'); const work = works.get(id); if (!work) throw fail(404, 'Film not found.'); return work; };
  const run = fn => {
    if (closed) return Promise.reject(fail(503, 'Film production is shutting down.'));
    const promise = Promise.resolve().then(fn); pending.add(promise); promise.then(() => pending.delete(promise), () => pending.delete(promise)); return promise;
  };
  function lock(id, operation) { const prior = locks.get(id) || Promise.resolve(), promise = prior.catch(() => {}).then(operation); locks.set(id, promise);
    promise.finally(() => { if (locks.get(id) === promise) locks.delete(id); }).catch(() => {}); return promise; }
  async function update(id, operation, { expected, bump = true } = {}) {
    return lock(id, async () => { const current = owned(id);
      if (expected !== undefined && current.revision !== expected) throw fail(409, 'This film changed in another view. Reload it before applying your edits.', 'film_stale');
      const next = clone(current); if (await operation(next) === false) return clone(current);
      if (bump) next.revision++; next.updatedAt = stamp(); await persist(next); works.set(id, next); return clone(next); });
  }
  function notify(work) { try { Promise.resolve(onActivity({ kind: 'film', data: { id: work.id, environmentId: work.environmentId, name: work.name, ...clone(work.operation || {}) } })).catch(() => {}); } catch {} }
  const busyWork = id => workers.has(id) || stopping.has(id);

  // ---- reading -----------------------------------------------------------
  async function projectFor(work, reel) {
    if (!reel?.videoProjectId) return null;
    const project = await videoProjects.get(work.environmentId, reel.videoProjectId);
    if (project.environmentId !== work.environmentId || project.film?.workId !== work.id || project.film?.reelId !== reel.id) throw fail(403, 'This film does not own that video sequence.');
    return project;
  }
  async function projects(work) { const result = new Map(); for (const reel of work.reels) result.set(reel.id, await projectFor(work, reel).catch(() => null)); return result; }
  const reelOf = (work, sceneId) => work.reels.find(reel => reel.sceneIds.includes(sceneId));
  const reelRows = (work, reel) => filmShots(work).filter(row => reel.sceneIds.includes(row.scene.id));
  const speechFile = audio => audio?.file && /^[A-Za-z0-9_.-]{1,200}$/.test(audio.file) ? join(speechRoot, audio.file) : null;
  const speechKey = (work, shot) => filmDigest({ text: shot.line.text, direction: shot.line.direction, voice: filmVoiceFor(work, shot), language: work.story.language });
  // The spoken recording prepared for the shot's current line, if any.
  function currentSpeech(work, shot) { const audio = work.audio?.[shot.id]; return shot.line && audio?.key === speechKey(work, shot) ? audio : null; }

  function shotSettings(work, row, frames) {
    const { scene, shot } = row, sound = filmShotSound(work, shot), pictures = filmShotReferences(work, scene, shot), speech = sound === 'voice' ? currentSpeech(work, shot) : null;
    // A closer shot of a scene starts on a first frame derived from the scene's master.
    const keyframe = filmLayoutShot(scene, row.shotIndex) ? work.keyframes?.[shot.id] : null, layout = ID.test(keyframe?.sourceId || '');
    return { ...clone(work.settings), mode: 'reference', prompt: compileFilmShotPrompt(work, scene, shot, { pictures, sound, layout }), frames, ...(layout ? { guideSourceId: keyframe.sourceId } : {}),
      referenceSourceIds: pictures.map(picture => picture.sourceId), referenceVideoSourceIds: [], referenceAudioSourceIds: [],
      // A lip-synced shot is rendered silent: its clean recording is mixed in
      // when the film is assembled, so it is never heard twice.
      generateAudio: sound === 'native' || sound === 'ambience' || sound === 'narration' && work.sound.ambience,
      ...(speech?.guide?.frames === frames && ID.test(speech.guide.sourceId || '') ? { guideAudioSourceId: speech.guide.sourceId } : {}) };
  }
  function execution(work, projectMap, recipe) {
    const worker = workers.get(work.id);
    const shots = filmShots(work).map(row => {
      const reel = reelOf(work, row.scene.id), project = projectMap.get(reel?.id), videoScene = project?.scenes?.find(item => item.id === row.shot.id), take = selectedTake(videoScene), index = outputIndex(take);
      let stale = false;
      if (index >= 0 && recipe) try { stale = comparable(takeSettings(take)) !== comparable(shotSettings(work, row, filmShotFrames(row.shot.duration, work.settings.fps, recipe))); } catch { stale = true; }
      const queued = worker?.queue?.includes(row.shot.id), running = worker?.current === row.shot.id;
      const failure = work.operation?.failures?.find(item => item.shotId === row.shot.id);
      const speech = currentSpeech(work, row.shot);
      return { id: row.shot.id, sceneId: row.scene.id, reelId: reel?.id || null, number: row.label, start: Number(row.start.toFixed(3)), end: Number(row.end.toFixed(3)), sound: filmShotSound(work, row.shot),
        status: running ? 'running' : queued ? 'queued' : index >= 0 ? stale ? 'stale' : 'complete' : failure ? 'failed' : 'pending',
        selectedCandidateId: videoScene?.selectedCandidateId || null, url: index >= 0 ? take.files[index].url || '' : '',
        takes: (videoScene?.candidates || []).map(item => { const file = outputIndex(item);
          return { promptId: item.promptId, takeNumber: item.takeNumber, status: item.status, createdAt: item.createdAt, url: file >= 0 ? item.files[file].url || '' : '', ...(item.progress ? { progress: clone(item.progress) } : {}), ...(item.error ? { error: item.error } : {}) }; }),
        speech: row.shot.line && ['voice', 'narration'].includes(filmShotSound(work, row.shot)) ? speech ? { status: 'ready', duration: speech.duration, ...(speech.heard === undefined ? {} : { heard: speech.heard, ok: speech.ok !== false }), url: `${PREFIX}/works/${work.id}/speech/${row.shot.id}` } : { status: 'missing' } : null,
        review: work.review?.[row.shot.id]?.candidateId === (videoScene?.selectedCandidateId || '') ? { status: work.review[row.shot.id].status, issues: work.review[row.shot.id].issues.map(code => ({ code, text: FILM_REVIEW_TEXT[code] || code })), measures: work.review[row.shot.id].measures, takes: work.review[row.shot.id].takes } : null,
        error: failure?.error || null };
    });
    const complete = shots.filter(shot => shot.status === 'complete' || shot.status === 'stale').length;
    const exportsOf = reel => (projectMap.get(reel.id)?.exports || []).map(record => ({ id: record.id, reelId: reel.id, status: record.status, saveStatus: record.saveStatus || null, assetId: record.assetId || null,
      duration: record.duration ?? null, createdAt: record.createdAt, finishedAt: record.finishedAt || null, error: record.error || record.saveError || null, ...(record.progress ? { progress: clone(record.progress) } : {}) }));
    const master = work.master?.videoProjectId ? projectMap.get('master') : null;
    return { status: worker ? work.operation?.status || 'generating' : ['failed', 'canceled', 'interrupted'].includes(work.operation?.status) ? work.operation.status
      : shots.length && complete === shots.length ? 'complete' : complete ? 'partial' : shots.length ? 'ready' : 'draft',
      shots, progress: { completed: complete, total: shots.length, currentShotId: worker?.current || null, phase: work.operation?.phase || null },
      reels: work.reels.map((reel, index) => ({ id: reel.id, number: index + 1, sceneIds: reel.sceneIds, videoProjectId: reel.videoProjectId || null, exports: exportsOf(reel) })),
      films: (master ? (master.exports || []) : work.reels.length === 1 ? projectMap.get(work.reels[0].id)?.exports || [] : []).filter(record => record.status === 'complete' && record.saveStatus === 'saved' && !record.deletedAt)
        .map(record => ({ id: record.id, assetId: record.assetId || null, duration: record.duration ?? null, finishedAt: record.finishedAt || null, current: record.id === work.film?.exportId })),
      error: work.operation?.error || null };
  }
  async function recipeFor(work, { required = false } = {}) {
    try { const catalog = await videoCatalog(work.environmentId), recipe = catalog.recipes?.find(row => row.id === work.settings.recipeId);
      if (required && (!recipe || !recipe.available)) throw fail(409, recipe?.reason || 'Install and select a supported video model before generating.');
      return recipe || null; } catch (error) { if (required) throw error; return null; }
  }
  const maxShotSeconds = (work, recipe) => { const frames = recipe?.limits?.frames?.max, fps = work.settings.fps || recipe?.defaults?.fps || 24;
    return Number.isFinite(frames) ? Math.max(FILM_LIMITS.minShotSeconds, Math.min(FILM_LIMITS.maxShotSeconds, Math.floor(frames / fps * 10) / 10)) : FILM_LIMITS.maxShotSeconds; };
  async function dto(work) {
    const latest = owned(work.id), map = await projects(latest);
    if (latest.master?.videoProjectId) map.set('master', await videoProjects.get(latest.environmentId, latest.master.videoProjectId).catch(() => null));
    const recipe = await recipeFor(latest), { audio, ...record } = clone(latest);
    return { ...record, duration: Number(filmDuration(latest).toFixed(3)), limits: { ...FILM_LIMITS, maxShotSeconds: maxShotSeconds(latest, recipe) }, execution: execution(latest, map, recipe) };
  }
  const get = id => dto(owned(id));
  // The clips this film renders, each ready for the Video composer. Chosen
  // voices and scene layout pictures arrive with the request until casting
  // and the clip runner store them in the work.
  async function beats(id, body = {}) {
    const work = owned(id), recipe = await recipeFor(work, { required: true }), draft = body.draft === true;
    // The work's chosen voices and layout pictures, unless the request brings its own.
    const voices = { ...(work.voices || {}), ...(plain(body.voices) ? body.voices : {}) }, layouts = { ...(work.layouts?.[draft ? 'draft' : 'final'] || {}), ...(plain(body.layouts) ? body.layouts : {}) };
    for (const value of [...Object.values(voices), ...Object.values(layouts)]) identifier(value, 'reference');
    return { id: work.id, revision: work.revision, draft, issues: lintFilmBeats(work, { voices }),
      beats: filmBeats(work, { maxSeconds: maxShotSeconds(work, recipe) }).map(({ scene, sceneIndex, shots, ...beat }) => { let at = 0;
        return { ...beat, sceneIndex, sceneTitle: scene.title, lines: shots.filter(shot => shot.line).map(shot => ({ shotId: shot.id, speaker: shot.line.speaker, text: shot.line.text })),
          cuts: shots.slice(0, -1).map(shot => Math.round((at += shot.duration) * 1000) / 1000),
          settings: filmBeatSettings(work, scene, { ...beat, shots }, recipe, { draft, layoutSourceId: beat.index ? layouts[scene.id] : undefined, voiceSourceId: beat.speaker ? voices[beat.speaker] : undefined }) }; }) };
  }
  async function free(id) {
    const work = owned(id); if (typeof releaseMemory !== 'function') throw fail(503, 'The video runtime cannot be asked to release its memory.');
    await releaseMemory(work.environmentId); return { released: true };
  }

  // ── Clips: the film rendered as the model's own multi-shot clips. For every
  // clip the runtime is asked to release its memory, the clip is submitted and
  // watched, the finished take is checked (where it cut, what was said) and
  // made again when it fails, and the scene's layout picture is taken from it.
  const CLIP_TAKES = 3, CLIP_KEEP = 8, CAST_KEEP = 8, PASSES = ['draft', 'final'];
  const passOf = value => { if (!PASSES.includes(value)) throw fail(400, 'Choose the draft or the final pass.'); return value; };
  const videoIndex = job => job?.status === 'complete' ? (job.files || []).findIndex(file => /\.(mp4|webm|mov)$/i.test(file.filename || '')) : -1;
  // A rough render time, only to tell a stalled runtime from a busy one.
  const expectedSeconds = (settings, draft) => 60 + settings.frames / 362 * 8 * (draft ? 8 : 32);
  const clipPlan = (work, recipe) => filmBeats(work, recipe ? { maxSeconds: maxShotSeconds(work, recipe) } : undefined);
  const clipVoice = (work, beat) => beat.speaker ? work.voices?.[beat.speaker] : undefined;
  // The layout picture a clip is drawn from: the one made by the nearest earlier clip of its scene.
  // (Films rendered before clips were remembered per layout fall back to the scene's last layout.)
  const clipLayout = (work, row, recipe, pass) => { if (!row.index) return undefined;
    const made = work.layoutOf?.[pass] || {}, earlier = clipPlan(work, recipe).filter(item => item.sceneId === row.sceneId && item.index < row.index).reverse().find(item => made[item.id]);
    return earlier ? made[earlier.id] : clipPlan(work, recipe).some(item => item.sceneId === row.sceneId && made[item.id]) ? undefined : work.layouts?.[pass]?.[row.sceneId]; };
  // A later clip was drawn from the layout of an earlier one; when that one is rendered again the later clip is out of date too.
  const clipLaidOut = (work, row, recipe, pass, record) => !row.index || record.layout === undefined || record.layout === (clipLayout(work, row, recipe, pass) ?? null);
  const clipCurrent = (work, row, recipe, pass) => { const record = work.clips?.[pass]?.[row.id];
    return record?.status === 'complete' && record.fingerprint === clipFingerprint(work, row, recipe, pass) && clipLaidOut(work, row, recipe, pass, record); };
  // What decides a clip, apart from the layout picture it is drawn from.
  const clipFingerprint = (work, row, recipe, pass) => { const { scene, sceneIndex, ...beat } = row; return filmDigest(filmBeatSettings(work, scene, beat, recipe, { draft: pass === 'draft', voiceSourceId: clipVoice(work, beat) })); };
  const clipUrl = (work, take) => take?.promptId && Number.isSafeInteger(take.fileIndex) ? `/api/comfy/environments/${encodeURIComponent(work.environmentId)}/output?promptId=${encodeURIComponent(take.promptId)}&index=${take.fileIndex}` : null;
  async function clips(id) {
    const work = owned(id), recipe = await recipeFor(work), worker = workers.get(id);
    return { id: work.id, revision: work.revision, canvas: clone(work.canvas || { positions: {} }), operation: clone(work.operation || null), current: ['clips', 'casting'].includes(worker?.kind) ? clone(worker.current) : null, queue: ['clips', 'casting'].includes(worker?.kind) ? [...worker.queue] : [],
      voices: clone(work.voices || {}), issues: lintFilmBeats(work, { voices: work.voices || {} }),
      casting: Object.fromEntries(Object.entries(work.casting || {}).map(([speaker, record]) => [speaker, { text: record.text, chosen: record.chosen || null,
        candidates: (record.candidates || []).map(({ id: candidateId, fileIndex, seed, heard, ok }) => ({ id: candidateId, seed, heard: heard ?? null, ok: ok ?? null, url: clipUrl(work, { promptId: candidateId, fileIndex }) })) }])),
      films: Object.fromEntries(PASSES.filter(pass => work.films?.[pass]).map(pass => [pass, { ...clone(work.films[pass]), url: `${PREFIX}/works/${work.id}/film/${pass}` }])),
      // stale is null while the video engine cannot be reached: whether a clip is out of date cannot be told then
      beats: clipPlan(work, recipe).map(row => { const { scene, sceneIndex, shots, ...beat } = row;
        return { ...beat, sceneIndex, sceneTitle: scene.title, lines: shots.filter(shot => shot.line).map(shot => ({ shotId: shot.id, speaker: shot.line.speaker, text: shot.line.text })),
          ...Object.fromEntries(PASSES.map(pass => { const record = work.clips?.[pass]?.[beat.id];
            return [pass, record ? { ...clone(record), takes: (record.takes || []).map(take => ({ ...clone(take), url: clipUrl(work, take), stale: recipe ? (take.fingerprint ?? record.fingerprint) !== clipFingerprint(work, row, recipe, pass) : null })), stale: recipe ? record.fingerprint !== clipFingerprint(work, row, recipe, pass) || !clipLaidOut(work, row, recipe, pass, record) : null, url: clipUrl(work, record.takes?.find(take => take.promptId === record.selected)) } : null]; })) }; }) };
  }
  // The voice each speaker keeps for the whole film: a reference audio chosen at casting.
  async function setVoices(id, body) {
    if (!plain(body.voices)) throw fail(400, 'Provide the chosen voices.');
    const speakers = new Set([...owned(id).cast.map(row => row.id), FILM_NARRATOR]);
    for (const [speaker, value] of Object.entries(body.voices)) { if (!speakers.has(speaker)) throw fail(400, "Choose voices for this film's cast or its narrator."); if (value !== null) identifier(value, 'voice reference'); }
    await update(id, next => { next.voices = { ...(next.voices || {}) }; for (const [speaker, value] of Object.entries(body.voices)) { if (value === null) delete next.voices[speaker]; else next.voices[speaker] = value; } }, { expected: body.revision === undefined ? undefined : revision(body) });
    return clips(id);
  }
  async function reviewClip(work, beat, file, signal, lead = 0) {
    const cuts = await findCuts(ffmpegPath, file, { signal, threshold: FILM_BEAT.cutScore }); let heard = null;
    if (typeof voice?.putSource === 'function') { const wav = file + '.wav';
      try { await runFfmpeg(ffmpegPath, ['-y', '-i', file, '-vn', '-ac', '1', '-ar', '16000', wav], { signal }); heard = await hear(wav, work.story.language, signal); }
      catch (error) { if (signal?.aborted || error.name === 'AbortError') throw error; }
      finally { await rm(wav, { force: true }).catch(() => {}); } }
    // The wide lead-in ends at the first cut; the film uses the clip from there.
    return { cuts, heard, ...(lead ? { lead: Array.isArray(cuts) && cuts.length === beat.shots.length ? cuts[0] : lead } : {}), ...judgeFilmBeat({ beat, cuts, heard, lead }) };
  }
  // A late frame of the clip's wide shot becomes the scene's layout picture:
  // where everyone is and what they hold, for every later clip of the scene.
  async function layoutFrom(id, pass, beat, take, signal) {
    if (typeof videoSource !== 'function') return;
    const first = !take.lead && FILM_BEAT_MASTERS.has(beat.shots[0].framing), last = beat.shots.length > 1 && FILM_BEAT_MASTERS.has(beat.shots.at(-1).framing);
    if (!first && !last) { await update(id, next => { if (next.layoutOf?.[pass]?.[beat.id]) { next.layoutOf = { ...next.layoutOf, [pass]: { ...next.layoutOf[pass] } }; delete next.layoutOf[pass][beat.id]; } }, { bump: false }); return; }
    const found = Array.isArray(take.cuts) && take.cuts.length === beat.shots.length - 1 ? take.cuts[0] : beat.shots[0].duration;
    const at = Math.max(0.3, (last || beat.shots.length === 1 ? take.duration : found) - 0.5), png = take.file + '.png';
    try { await runFfmpeg(ffmpegPath, ['-y', '-ss', at.toFixed(2), '-i', take.file, '-frames:v', '1', png], { signal });
      const source = await videoSource(owned(id).environmentId, { dataUrl: 'data:image/png;base64,' + (await readFile(png)).toString('base64'), mediaType: 'image', name: `Film layout ${beat.sceneId.slice(0, 8)}.png` });
      if (ID.test(source?.id || '')) await update(id, next => { next.layouts = { ...(next.layouts || {}) }; next.layouts[pass] = { ...(next.layouts[pass] || {}), [beat.sceneId]: source.id };
        next.layoutOf = { ...(next.layoutOf || {}) }; next.layoutOf[pass] = { ...(next.layoutOf[pass] || {}), [beat.id]: source.id }; }, { bump: false });
    } catch (error) { if (signal?.aborted || error.name === 'AbortError') throw error; }
    finally { await rm(png, { force: true }).catch(() => {}); }
  }
  // The take the film uses, chosen by hand: its layout picture becomes the scene's again, so the clips after it know they are out of date.
  async function pickTake(id, body) {
    const pass = passOf(body.pass), work = owned(id), take = work.clips?.[pass]?.[body.beatId]?.takes?.find(row => row.promptId === body.promptId && Number.isSafeInteger(row.fileIndex));
    if (!take) throw fail(404, 'Choose one of the rendered takes of this clip.');
    if (busyWork(id)) throw fail(409, 'This film already has an active operation.', 'film_busy');
    const recipe = await recipeFor(work), beat = clipPlan(work, recipe).find(row => row.id === body.beatId);
    await update(id, next => { const record = next.clips[pass][body.beatId]; Object.assign(record, { selected: take.promptId, status: take.ok ? 'complete' : 'flagged', fingerprint: take.fingerprint ?? record.fingerprint, layout: take.layout ?? record.layout ?? null, updatedAt: stamp() }); },
      { expected: body.revision === undefined ? undefined : revision(body) });
    if (beat) { const file = await takeFile(work, { id: take.promptId, fileIndex: take.fileIndex }); try { await layoutFrom(id, pass, beat, { ...take, file }); } finally { await rm(file, { force: true }).catch(() => {}); } }
    return clips(id);
  }
  // Where the person left each card on the canvas. Presentation only: nothing is rendered from it.
  async function saveCanvas(id, body) {
    if (!plain(body.positions)) throw fail(400, 'Provide the card positions.');
    const entries = Object.entries(body.positions).filter(([key, value]) => key.length <= 240 && Array.isArray(value) && value.length === 2 && value.every(part => Number.isFinite(part) && Math.abs(part) < 1e6)).slice(0, 4000);
    owned(id); await update(id, next => { next.canvas = { positions: Object.fromEntries(entries.map(([key, [x, y]]) => [key, [Math.round(x), Math.round(y)]])) }; }, { bump: false });
    return { saved: entries.length };
  }
  async function renderClip(id, pass, beatId, signal, worker) {
    const draft = pass === 'draft', tried = []; let beat, fingerprint, layout = null;
    try {
      for (let attempt = 1; attempt <= CLIP_TAKES; attempt++) {
        check(signal);
        const work = owned(id), recipe = await recipeFor(work, { required: true }), row = clipPlan(work, recipe).find(item => item.id === beatId);
        if (!row) throw fail(409, 'The film changed while it was rendering.');
        const { scene, sceneIndex, ...current } = row; beat = current; fingerprint = clipFingerprint(work, row, recipe, pass);
        const layoutSourceId = clipLayout(work, row, recipe, pass), settings = filmBeatSettings(work, scene, beat, recipe, { draft, layoutSourceId, voiceSourceId: clipVoice(work, beat) });
        layout = layoutSourceId || null;
        settings.seed = (Number.isSafeInteger(settings.seed) ? settings.seed : 0) + (attempt - 1) * 101;
        if (typeof releaseMemory === 'function') await Promise.resolve(releaseMemory(work.environmentId)).catch(() => {});
        const started = Date.now(), submitted = await videoGenerate(work.environmentId, settings), promptId = submitted?.prompt_id || submitted?.job?.promptId;
        if (!ID.test(promptId || '')) throw fail(502, 'The clip could not be submitted.');
        worker.current = { beatId, pass, attempt, promptId, startedAt: stamp() };
        const stop = () => Promise.resolve(videoCancel?.(work.environmentId, promptId)).catch(() => {}), limit = (expectedSeconds(settings, draft) * 2.5 + 60) * 1000; let job;
        for (;;) {
          try { await delay(Math.max(250, pollMs * 2), undefined, { signal }); } catch (error) { await stop(); throw error; }
          job = await videoJob(work.environmentId, promptId);
          if (['complete', 'failed', 'canceled'].includes(job?.status)) break;
          if (Date.now() - started > limit) { await stop(); job = { status: 'stalled' }; break; }
        }
        const index = videoIndex(job), take = { promptId, seed: settings.seed, seconds: Math.round((Date.now() - started) / 1000), duration: Number((settings.frames / (settings.fps || 24)).toFixed(3)) };
        if (index < 0) { tried.push({ ...take, ok: false, issues: [{ code: 'render-' + (job?.status === 'complete' ? 'empty' : job?.status || 'unknown') }] }); continue; }
        const file = join(clipRoot, `${randomUUID()}.mp4`);
        await writeFile(file, await readTake(work.environmentId, promptId, index), { flag: 'wx', mode: 0o600 });
        tried.push({ ...take, fileIndex: index, file, ...await reviewClip(work, beat, file, signal, filmBeatLead(beat, { layoutSourceId })) });
        if (tried.at(-1).ok) break;
      }
      const serious = take => take.issues.filter(issue => !issue.advisory).length;
      const best = tried.filter(take => take.file).sort((a, b) => Number(b.ok) - Number(a.ok) || serious(a) - serious(b))[0] || null;
      if (best) await layoutFrom(id, pass, beat, best, signal);
      await update(id, next => { next.clips = { ...(next.clips || {}) };
        // Earlier takes stay beside the new ones: making a clip again is a branch, not a replacement.
        const before = next.clips[pass]?.[beatId], kept = (before?.takes || []).filter(old => Number.isSafeInteger(old.fileIndex) && !tried.some(take => take.promptId === old.promptId))
          .map(old => ({ fingerprint: before.fingerprint, layout: before.layout ?? null, ...old })).slice(-Math.max(1, CLIP_KEEP - tried.length));
        const record = best ? { status: best.ok ? 'complete' : 'flagged', selected: best.promptId, fingerprint, layout }
          : before?.selected ? { status: before.status, selected: before.selected, fingerprint: before.fingerprint, layout: before.layout ?? null } : { status: 'failed', selected: null, fingerprint, layout };
        next.clips[pass] = { ...(next.clips[pass] || {}), [beatId]: { ...record, takes: [...kept, ...tried.map(({ file, ...take }) => ({ ...take, fingerprint, layout }))], updatedAt: stamp() } }; }, { bump: false });
      return best;
    } finally { for (const take of tried) if (take.file) await rm(take.file, { force: true }).catch(() => {}); }
  }
  // The chosen takes joined in script order. Speaking clips are levelled to
  // one peak; every clip fades for a few frames so joins do not click.
  async function assembleClips(id, pass, signal) {
    const work = owned(id), recipe = await recipeFor(work, { required: true }), fps = work.settings.fps || 24, parts = [];
    for (const beat of clipPlan(work, recipe)) { const record = work.clips?.[pass]?.[beat.id], take = record?.takes?.find(item => item.promptId === record.selected);
      if (!take || !Number.isSafeInteger(take.fileIndex)) throw fail(409, 'Some clips are not rendered yet, so the film was not assembled.', 'film_incomplete');
      parts.push({ beat, take }); }
    if (!parts.length) throw fail(409, 'This film has no clips to assemble.');
    const directory = join(clipRoot, randomUUID()); await mkdir(directory, { recursive: true });
    try {
      const inputs = [], filters = [], labels = [];
      for (const [index, { beat, take }] of parts.entries()) { check(signal);
        const file = join(directory, `${index}.mp4`); await writeFile(file, await readTake(work.environmentId, take.promptId, take.fileIndex));
        const peak = beat.speaker ? await measurePeakVolume(ffmpegPath, file, { signal }) : null, gain = peak === null ? 0 : Math.max(-6, Math.min(6, -4 - peak));
        const lead = Number.isFinite(take.lead) && take.lead > 0 && take.lead < take.duration - 1 ? take.lead : 0, length = take.duration - lead;
        inputs.push('-i', file);
        filters.push(`[${index}:v]${lead ? `trim=start=${lead.toFixed(3)},setpts=PTS-STARTPTS,` : ''}fps=${fps},format=yuv420p,setsar=1[v${index}]`,
          `[${index}:a]${lead ? `atrim=start=${lead.toFixed(3)},asetpts=PTS-STARTPTS,` : ''}aresample=48000,aformat=channel_layouts=stereo,volume=${gain.toFixed(1)}dB,afade=t=in:d=0.03,afade=t=out:st=${Math.max(0, length - 0.03).toFixed(3)}:d=0.03[a${index}]`);
        labels.push(`[v${index}][a${index}]`); }
      const name = `${id}-${pass}.mp4`, temporary = join(directory, 'film.mp4');
      await runFfmpeg(ffmpegPath, ['-y', ...inputs, '-filter_complex', `${filters.join(';')};${labels.join('')}concat=n=${parts.length}:v=1:a=1[v][a]`, '-map', '[v]', '-map', '[a]',
        '-c:v', 'libx264', '-crf', '18', '-preset', 'veryfast', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', temporary], { signal });
      await rename(temporary, join(filmRoot, name));
      await update(id, next => { next.films = { ...(next.films || {}), [pass]: { file: name, clips: parts.length, duration: Number(parts.reduce((sum, part) => sum + part.take.duration - (part.take.lead > 0 && part.take.lead < part.take.duration - 1 ? part.take.lead : 0), 0).toFixed(3)), key: randomUUID(), createdAt: stamp() } }; }, { bump: false });
    } finally { await rm(directory, { recursive: true, force: true }).catch(() => {}); }
  }
  async function produceClips(id, body) {
    const expected = revision(body), pass = passOf(body.pass ?? 'draft');
    if (Object.keys(body).some(key => !['revision', 'pass', 'beatIds', 'retake', 'assemble'].includes(key))) throw fail(400, 'Choose the pass and, if needed, the clips to render.');
    if (body.beatIds !== undefined && (!Array.isArray(body.beatIds) || body.beatIds.some(value => typeof value !== 'string' || !ID.test(value)))) throw fail(400, 'Choose clips of this film.');
    if (typeof videoGenerate !== 'function' || typeof videoJob !== 'function' || typeof readTake !== 'function') throw fail(503, 'Clips need the existing Video composer.');
    if (busyWork(id)) throw fail(409, 'This film already has an active operation.', 'film_busy');
    const controller = new AbortController(), worker = { kind: 'clips', controller, promise: null, queue: [], current: null }; workers.set(id, worker);
    try {
      const admitted = await update(id, work => { work.operation = { id: randomUUID(), status: 'preparing', phase: 'preparing', pass, startedAt: stamp(), failures: [] }; }, { expected });
      const recipe = await admit(admitted), work = owned(id), plan = clipPlan(work, recipe), wanted = body.beatIds ? new Set(body.beatIds) : null;
      if (wanted && [...wanted].some(value => !plan.some(beat => beat.id === value))) throw fail(400, 'Choose clips of this film.');
      // Whether a clip is still current is asked when its turn comes: rendering a scene's opening clip again puts the scene's later clips out of date.
      const current = beatId => { const now = owned(id), row = clipPlan(now, recipe).find(item => item.id === beatId); return Boolean(row) && clipCurrent(now, row, recipe, pass); };
      const chosen = plan.filter(beat => !wanted || wanted.has(beat.id));
      worker.queue = chosen.filter(beat => body.retake === true || !current(beat.id)).map(beat => beat.id);
      worker.promise = (async () => {
        try {
          await update(id, next => { next.operation.status = 'generating'; next.operation.phase = draftPhase(pass); }, { bump: false }); notify(owned(id));
          for (const beat of chosen) {
            check(controller.signal); worker.queue = worker.queue.filter(value => value !== beat.id);
            if (body.retake !== true && current(beat.id)) continue;
            try { const best = await renderClip(id, pass, beat.id, controller.signal, worker);
              if (!best?.ok) await update(id, next => { next.operation.failures.push({ beatId: beat.id, message: best ? 'The clip did not pass its checks.' : 'The clip was not rendered.' }); }, { bump: false }); }
            catch (error) { if (controller.signal.aborted || error.name === 'AbortError') throw error;
              await update(id, next => { next.operation.failures.push({ beatId: beat.id, message: String(error.message || error).slice(0, 300) }); }, { bump: false }); }
            worker.current = null; notify(owned(id));
          }
          if (body.assemble !== false) { await update(id, next => { next.operation.status = 'assembling'; next.operation.phase = 'assembling-film'; }, { bump: false });
            try { await assembleClips(id, pass, controller.signal); }
            catch (error) { if (controller.signal.aborted || error.name === 'AbortError') throw error; await update(id, next => { next.operation.failures.push({ message: String(error.message || error).slice(0, 300) }); }, { bump: false }); } }
          await update(id, next => { next.operation = { ...next.operation, status: 'complete', finishedAt: stamp() }; }, { bump: false });
        } catch (error) { const stopped = controller.signal.aborted || error.name === 'AbortError';
          await update(id, next => { next.operation = { ...next.operation, status: stopped ? 'canceled' : 'failed', ...(stopped ? {} : { error: String(error.message || error).slice(0, 600) }), finishedAt: stamp() }; }, { bump: false }).catch(() => {});
        } finally { workers.delete(id); try { notify(owned(id)); } catch {} }
      })();
      return clips(id);
    } catch (error) { workers.delete(id);
      await update(id, next => { if (PENDING_OPERATION.has(next.operation?.status)) next.operation = { ...next.operation, status: 'failed', error: String(error.message || error).slice(0, 600), finishedAt: stamp() }; }, { bump: false }).catch(() => {});
      throw error; }
  }
  const draftPhase = pass => pass === 'draft' ? 'rendering-drafts' : 'rendering-clips';
  // ── Voice casting: candidates rendered by the video model itself, one per
  // timbre seed, each saying neutral words. The chosen candidate's soundtrack
  // becomes that speaker's reference voice in every clip.
  const CASTING_SEEDS = [{ kind: 'default' }, { kind: 'shift', semitones: -2 }, { kind: 'shift', semitones: -3.5 }, { kind: 'shift', semitones: 2 }];
  function castingSeed(value) {
    if (!plain(value) || !['default', 'shift', 'preset', 'source'].includes(value.kind)) throw fail(400, 'Choose a voice seed: default, shift, preset or source.');
    const semitones = value.semitones ?? 0;
    if (!Number.isFinite(semitones) || Math.abs(semitones) > 8 || value.kind === 'shift' && !semitones) throw fail(400, 'Shift a voice by up to eight semitones.');
    if (value.kind === 'preset' && !/^[a-z0-9][a-z0-9-]{0,79}$/.test(value.presetId || '')) throw fail(400, 'Choose a bundled recorded voice.');
    if (value.kind === 'source') identifier(value.sourceId, 'voice reference');
    return { kind: value.kind, ...(semitones ? { semitones } : {}), ...(value.kind === 'preset' ? { presetId: value.presetId } : {}), ...(value.kind === 'source' ? { sourceId: value.sourceId } : {}) };
  }
  // A recording as a reference voice: leading silence removed, at most 12
  // seconds, optionally raised or lowered (a different-sounding person).
  async function referenceVoice(work, input, name, semitones, signal) {
    const output = join(clipRoot, `${randomUUID()}.wav`), rate = Math.round(48000 * 2 ** ((semitones || 0) / 12));
    try {
      await runFfmpeg(ffmpegPath, ['-y', '-i', input, '-vn', '-ac', '1', '-af', `aresample=48000${semitones ? `,asetrate=${rate},aresample=48000` : ''},silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.1`, '-t', '12', output], { signal });
      const source = await videoSource(work.environmentId, { dataUrl: 'data:audio/wav;base64,' + (await readFile(output)).toString('base64'), mediaType: 'audio', name });
      if (!ID.test(source?.id || '')) throw fail(502, 'The reference voice could not be stored.');
      return source.id;
    } finally { await rm(output, { force: true }).catch(() => {}); }
  }
  async function takeFile(work, candidate) { const file = join(clipRoot, `${randomUUID()}.mp4`); await writeFile(file, await readTake(work.environmentId, candidate.id, candidate.fileIndex), { flag: 'wx', mode: 0o600 }); return file; }
  async function renderOnce(work, settings, draft, signal, worker, label) {
    if (typeof releaseMemory === 'function') await Promise.resolve(releaseMemory(work.environmentId)).catch(() => {});
    const started = Date.now(), submitted = await videoGenerate(work.environmentId, settings), promptId = submitted?.prompt_id || submitted?.job?.promptId;
    if (!ID.test(promptId || '')) throw fail(502, 'The clip could not be submitted.');
    worker.current = { ...label, promptId, startedAt: stamp() };
    const stop = () => Promise.resolve(videoCancel?.(work.environmentId, promptId)).catch(() => {}), limit = (expectedSeconds(settings, draft) * 2.5 + 60) * 1000;
    for (;;) {
      try { await delay(Math.max(250, pollMs * 2), undefined, { signal }); } catch (error) { await stop(); throw error; }
      const job = await videoJob(work.environmentId, promptId);
      if (['complete', 'failed', 'canceled'].includes(job?.status)) return { job, promptId, seconds: Math.round((Date.now() - started) / 1000) };
      if (Date.now() - started > limit) { await stop(); return { job: { status: 'stalled' }, promptId, seconds: Math.round((Date.now() - started) / 1000) }; }
    }
  }
  async function castVoices(id, body) {
    const expected = revision(body), speaker = body.speaker, first = owned(id);
    if (Object.keys(body).some(key => !['revision', 'speaker', 'seeds', 'text'].includes(key))) throw fail(400, 'Choose the speaker and, if needed, the voice seeds and the words.');
    if (speaker !== FILM_NARRATOR && !first.cast.some(row => row.id === speaker)) throw fail(400, "Choose one of this film's cast members or its narrator.");
    if (body.seeds !== undefined && (!Array.isArray(body.seeds) || !body.seeds.length || body.seeds.length > 8)) throw fail(400, 'Choose one to eight voice seeds.');
    const seeds = (body.seeds ?? CASTING_SEEDS).map(castingSeed), words = filmCastingText(first, typeof body.text === 'string' ? body.text.slice(0, 400) : '');
    if (typeof videoGenerate !== 'function' || typeof videoJob !== 'function' || typeof readTake !== 'function' || typeof videoSource !== 'function') throw fail(503, 'Voice casting needs the existing Video composer.');
    if (busyWork(id)) throw fail(409, 'This film already has an active operation.', 'film_busy');
    const controller = new AbortController(), signal = controller.signal, worker = { kind: 'casting', controller, promise: null, queue: seeds.map((seed, index) => index + 1), current: null }; workers.set(id, worker);
    try {
      const admitted = await update(id, work => { work.operation = { id: randomUUID(), status: 'preparing', phase: 'preparing', speaker, startedAt: stamp(), failures: [] };
        // Asking again adds voices to hear; the ones already there, and the choice, stay.
        const before = work.casting?.[speaker]; work.casting = { ...(work.casting || {}), [speaker]: { text: words, chosen: before?.chosen || null, candidates: (before?.candidates || []).slice(-CAST_KEEP) } }; }, { expected });
      const recipe = await admit(admitted);
      worker.promise = (async () => {
        try {
          await update(id, next => { next.operation.status = 'generating'; next.operation.phase = 'casting-voices'; }, { bump: false }); notify(owned(id));
          let base = null; // the model's own voice for this speaker: what shifted seeds are made from
          for (const [index, seed] of seeds.entries()) {
            check(signal); worker.queue = worker.queue.filter(value => value !== index + 1);
            try {
              const work = owned(id); let voiceSourceId;
              if (seed.kind === 'source') voiceSourceId = seed.sourceId;
              else if (seed.kind === 'preset') { if (typeof readVoicePreset !== 'function') throw fail(503, 'Bundled recorded voices are unavailable.');
                const file = join(clipRoot, `${randomUUID()}.wav`);
                try { await writeFile(file, await readVoicePreset(seed.presetId), { flag: 'wx', mode: 0o600 }); voiceSourceId = await referenceVoice(work, file, `Film voice seed ${seed.presetId}.wav`, seed.semitones, signal); }
                finally { await rm(file, { force: true }).catch(() => {}); } }
              else if (seed.kind === 'shift') { if (!base) throw fail(409, 'A shifted voice is made from the default voice; put the default seed before it.');
                const file = await takeFile(work, base);
                try { voiceSourceId = await referenceVoice(work, file, `Film voice seed ${seed.semitones > 0 ? '+' : ''}${seed.semitones}.wav`, seed.semitones, signal); } finally { await rm(file, { force: true }).catch(() => {}); } }
              const settings = filmCastingSettings(work, speaker, recipe, { text: words, voiceSourceId }); settings.seed = (Number.isSafeInteger(settings.seed) ? settings.seed : 0) + 7 + index;
              const { job, promptId, seconds } = await renderOnce(work, settings, true, signal, worker, { speaker, candidate: index + 1 }), fileIndex = videoIndex(job);
              if (fileIndex < 0) throw fail(409, 'The casting clip did not finish.');
              const candidate = { id: promptId, fileIndex, seed, ...(voiceSourceId ? { seedSourceId: voiceSourceId } : {}), seconds };
              if (typeof voice?.putSource === 'function') { const file = await takeFile(work, candidate), wav = file + '.wav';
                try { await runFfmpeg(ffmpegPath, ['-y', '-i', file, '-vn', '-ac', '1', '-ar', '16000', wav], { signal }); candidate.heard = await hear(wav, work.story.language, signal);
                  if (typeof candidate.heard === 'string') candidate.ok = speechMatches(words, candidate.heard); }
                catch (error) { if (signal.aborted || error.name === 'AbortError') throw error; }
                finally { await rm(wav, { force: true }).catch(() => {}); await rm(file, { force: true }).catch(() => {}); } }
              if (seed.kind === 'default') base = candidate;
              await update(id, next => { next.casting[speaker].candidates.push(candidate); }, { bump: false });
            } catch (error) { if (signal.aborted || error.name === 'AbortError') throw error;
              await update(id, next => { next.operation.failures.push({ candidate: index + 1, message: String(error.message || error).slice(0, 300) }); }, { bump: false }); }
            worker.current = null; notify(owned(id));
          }
          await update(id, next => { next.operation = { ...next.operation, status: 'complete', finishedAt: stamp() }; }, { bump: false });
        } catch (error) { const stopped = signal.aborted || error.name === 'AbortError';
          await update(id, next => { next.operation = { ...next.operation, status: stopped ? 'canceled' : 'failed', ...(stopped ? {} : { error: String(error.message || error).slice(0, 600) }), finishedAt: stamp() }; }, { bump: false }).catch(() => {});
        } finally { workers.delete(id); try { notify(owned(id)); } catch {} }
      })();
      return clips(id);
    } catch (error) { workers.delete(id);
      await update(id, next => { if (PENDING_OPERATION.has(next.operation?.status)) next.operation = { ...next.operation, status: 'failed', error: String(error.message || error).slice(0, 600), finishedAt: stamp() }; }, { bump: false }).catch(() => {});
      throw error; }
  }
  async function chooseVoice(id, body) {
    const work = owned(id), candidate = work.casting?.[body.speaker]?.candidates?.find(item => item.id === body.candidateId);
    if (!candidate) throw fail(404, 'Choose one of the rendered voice candidates.');
    if (busyWork(id)) throw fail(409, 'This film already has an active operation.', 'film_busy');
    const file = await takeFile(work, candidate); let sourceId;
    try { sourceId = await referenceVoice(work, file, `Film voice ${body.speaker}.wav`, 0); } finally { await rm(file, { force: true }).catch(() => {}); }
    await update(id, next => { next.voices = { ...(next.voices || {}), [body.speaker]: sourceId }; next.casting[body.speaker].chosen = candidate.id; }, { expected: body.revision === undefined ? undefined : revision(body) });
    return clips(id);
  }
  async function openFilm(id, pass) {
    const record = owned(id).films?.[passOf(pass)];
    if (!record || !/^[A-Za-z0-9_.-]{1,200}$/.test(record.file || '')) throw fail(404, 'This pass has not been assembled yet.');
    return { handle: await open(join(filmRoot, record.file), 'r'), mime: 'video/mp4', cacheKey: record.key };
  }
  async function list() {
    return { items: [...works.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(work => ({ id: work.id, name: work.name, revision: work.revision, environmentId: work.environmentId,
      logline: work.story.logline, duration: Number(filmDuration(work).toFixed(1)), scenes: work.scenes.length, shots: filmShots(work).length, createdAt: work.createdAt, updatedAt: work.updatedAt })) };
  }

  // ---- editing -----------------------------------------------------------
  async function create(body) {
    if (!plain(body) || Object.keys(body).some(key => !['name', 'environmentId', 'settings', 'executionBinding', 'story', 'sound', 'cast', 'locations', 'scenes'].includes(key))) throw fail(400, 'Choose a name, video environment and model settings for the film.');
    body = clone(body);
    const environmentId = identifier(body.environmentId, 'video environment'), name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 160) : 'Untitled film';
    if (body.executionBinding !== undefined && (!plain(body.executionBinding) || JSON.stringify(body.executionBinding).length > 8192)) throw fail(400, 'Provide the current execution binding.');
    const cast = normalizeFilmCast(body.cast), locations = normalizeFilmLocations(body.locations), scenes = normalizeFilmScenes(body.scenes, { cast, locations });
    const timestamp = stamp(), work = { schemaVersion: 1, id: randomUUID(), name, revision: 1, environmentId, ...(body.executionBinding ? { executionBinding: body.executionBinding } : {}),
      settings: baseSettings(body.settings), story: normalizeFilmStory(body.story), sound: normalizeFilmSound(body.sound), cast, locations, scenes,
      reels: packFilmReels(scenes), audio: {}, review: {}, operation: null, createdAt: timestamp, updatedAt: timestamp };
    return lock('collection', async () => { await persist(work); works.set(work.id, work); return dto(work); });
  }
  async function save(id, body) {
    const expected = revision(body);
    if (Object.keys(body).some(key => !['revision', 'name', 'settings', 'story', 'sound', 'cast', 'locations', 'scenes'].includes(key))) throw fail(400, 'Save the film name, settings, story, sound, cast, locations or scenes.');
    if (busyWork(id)) throw fail(409, 'Stop the current film operation before editing. Finished shots are kept.', 'film_busy');
    const recipe = await recipeFor(owned(id));
    const saved = await update(id, work => {
      if (body.name !== undefined) { if (typeof body.name !== 'string' || !body.name.trim() || body.name.length > 160) throw fail(400, 'Name the film in up to 160 characters.'); work.name = body.name.trim(); }
      if (body.settings !== undefined) work.settings = baseSettings(body.settings);
      if (body.story !== undefined) work.story = normalizeFilmStory({ ...work.story, ...body.story });
      if (body.sound !== undefined) work.sound = normalizeFilmSound({ ...work.sound, ...body.sound });
      if (body.cast !== undefined) work.cast = normalizeFilmCast(body.cast);
      if (body.locations !== undefined) work.locations = normalizeFilmLocations(body.locations);
      if (body.scenes !== undefined || body.cast !== undefined || body.locations !== undefined)
        work.scenes = normalizeFilmScenes(body.scenes ?? work.scenes, { cast: work.cast, locations: work.locations, maxShotSeconds: maxShotSeconds(work, recipe) });
      const previous = work.reels; work.reels = packFilmReels(work.scenes, previous).map(reel => ({ ...reel, ...(previous.find(row => row.id === reel.id)?.videoProjectId ? { videoProjectId: previous.find(row => row.id === reel.id).videoProjectId } : {}) }));
      const shotIds = new Set(filmShots(work).map(row => row.shot.id));
      work.audio = Object.fromEntries(Object.entries(work.audio || {}).filter(([shotId]) => shotIds.has(shotId)));
      work.review = Object.fromEntries(Object.entries(work.review || {}).filter(([shotId]) => shotIds.has(shotId)));
      work.keyframes = Object.fromEntries(Object.entries(work.keyframes || {}).filter(([shotId]) => shotIds.has(shotId)));
      if (['failed', 'canceled', 'interrupted', 'complete'].includes(work.operation?.status)) work.operation = null;
    }, { expected });
    return dto(saved);
  }

  // ---- speech ------------------------------------------------------------
  async function speak(work, shot, signal) {
    const request = filmVoiceFor(work, shot), speaker = shot.line.speaker === FILM_NARRATOR ? 'the narrator' : work.cast.find(row => row.id === shot.line.speaker)?.name || 'the speaker';
    if (!request) throw fail(409, `Choose a voice for ${speaker} before generating spoken shots.`, 'film_voice_missing');
    if (typeof voice?.submit !== 'function' || typeof readSpeech !== 'function') throw fail(503, 'The Voice composer is unavailable for film lines.');
    const base = { text: shot.line.text, language: request.language || work.story.language };
    let settings;
    if (request.presetId) {
      // A recorded voice is cloned: the Voice composer keeps one source per
      // film for it, with the exact words spoken in the recording.
      if (typeof voice.putSource !== 'function' || typeof voice.catalog !== 'function') throw fail(503, 'Recorded voices are unavailable for film lines.');
      const preset = ((await voice.catalog())?.voicePresets || []).find(item => item.id === request.presetId);
      if (!preset?.ready || !preset.referenceText) throw fail(409, `The recorded voice chosen for ${speaker} is not available. Choose another voice.`, 'film_voice_missing');
      let sourceId = work.voiceSources?.[request.presetId];
      if (!sourceId) { sourceId = (await voice.putSource({ presetId: request.presetId }))?.id; if (!ID.test(sourceId || '')) throw fail(502, 'The recorded voice could not be prepared.');
        await update(work.id, next => { next.voiceSources = { ...(next.voiceSources || {}), [request.presetId]: sourceId }; }, { bump: false }); }
      settings = { ...base, modelId: CLONE_SPEECH_MODEL, referenceSourceId: sourceId, referenceText: preset.referenceText };
    } else {
      const modelId = request.modelId || DEFAULT_SPEECH_MODEL, instruction = modelId === DEFAULT_SPEECH_MODEL ? [request.instruction, shot.line.direction].map(value => value.trim()).filter(Boolean).join(' ').slice(0, 500) : '';
      settings = { ...base, modelId, ...(request.voice ? { voice: request.voice } : {}), instruction };
    }
    const key = speechKey(work, shot), file = `${work.id}.${shot.id}.${key.slice(0, 12)}.wav`, target = join(speechRoot, file), raw = join(speechRoot, `raw-${randomUUID()}.wav`);
    let duration = 0, best = null;
    // Every reading is listened to: it is read again, with another seed, when
    // it runs far too long or the words heard are not the words written.
    for (let attempt = 0; attempt < SPEECH_ATTEMPTS; attempt++) {
      let job = await voice.submit({ kind: 'tts', settings: { ...settings, seed: (request.seed || 0) + attempt } });
      try {
        while (['queued', 'running'].includes(job.status)) { check(signal); await delay(Math.max(250, pollMs), undefined, { signal }); job = await voice.get(job.id); }
      } catch (error) { if (signal?.aborted) await Promise.resolve(voice.cancel?.(job.id)).catch(() => {}); throw error; }
      if (job.status !== 'complete') throw fail(409, `The line for ${speaker} could not be spoken. ${job.error?.message || job.error || ''}`.trim());
      try { await writeFile(raw, await readSpeech(job.id)); await runFfmpeg(ffmpegPath, trimSpeechArgs({ input: raw, output: target }), { signal }); }
      finally { await unlink(raw).catch(() => {}); }
      duration = wavDuration(await readFile(target));
      if (duration < 0.2) { if (attempt + 1 < SPEECH_ATTEMPTS) continue; if (!best) throw fail(409, `The line for ${speaker} came out silent. Choose another voice or wording.`); break; }
      const long = speechTooLong(shot.line.text, duration), heard = await hear(target, base.language, signal);
      const score = heard === null ? null : speechMatch(shot.line.text, heard), ok = !long && (score === null || speechMatches(shot.line.text, heard));
      const rank = (score ?? 0.5) - (long ? 0.5 : 0);
      if (!best || rank > best.rank) { best = { rank, duration, long, heard, score, ok, bytes: await readFile(target) }; }
      if (ok) break;
    }
    if (best.long && !(best.score >= FILM_SPEECH_MATCH)) throw fail(409, `The line for ${speaker} was read as ${best.duration.toFixed(1)} seconds, far longer than its words. Shorten its voice direction or choose another voice.`, 'film_speech_too_long');
    await writeFile(target, best.bytes);
    return { key, file, duration: Number(best.duration.toFixed(3)), lead: FILM_LINE_LEAD_SECONDS, check: SPEECH_CHECK, trim: SPEECH_TRIM,
      ...(best.score === null ? {} : { heard: String(best.heard).slice(0, 600), match: best.score, ok: best.ok }) };
  }
  // Writes down what a spoken line actually says. Returns null when no
  // transcription model is ready: lines are then used unchecked.
  async function hear(file, language, signal) {
    if (typeof voice?.putSource !== 'function') return null;
    try {
      const source = await voice.putSource({ name: 'film-line-check.wav', dataUrl: 'data:audio/wav;base64,' + (await readFile(file)).toString('base64') });
      let job = await voice.submit({ kind: 'stt', settings: { language }, sourceId: source.id });
      while (['queued', 'running'].includes(job.status)) { check(signal); await delay(Math.max(250, pollMs), undefined, { signal }); job = await voice.get(job.id); }
      return job.status === 'complete' && typeof job.result?.text === 'string' ? job.result.text : null;
    } catch (error) { if (signal?.aborted) throw error; return null; }
  }
  // The exact soundtrack a lip-synced shot is rendered against: silence, the
  // line, then silence to the end of the rendered clip.
  async function guideFor(work, shot, audio, frames, signal) {
    if (audio.guide?.frames === frames && ID.test(audio.guide.sourceId || '')) return audio.guide;
    if (typeof videoSource !== 'function') throw fail(503, 'Lip sync needs the existing audio reference owner.');
    const fps = work.settings.fps || 24, total = Math.max(GUIDE_MIN_SECONDS, Math.min(GUIDE_MAX_SECONDS, frames / fps));
    const output = join(speechRoot, `guide-${randomUUID()}.wav`);
    try {
      await runFfmpeg(ffmpegPath, padSpeechArgs({ input: speechFile(audio), output, lead: audio.lead, total }), { signal });
      const value = await videoSource(work.environmentId, { dataUrl: 'data:audio/wav;base64,' + (await readFile(output)).toString('base64'), mediaType: 'audio', name: `Film line ${shot.id.slice(0, 8)}.wav` });
      if (!ID.test(value?.id || '')) throw fail(502, 'The spoken line could not be prepared for lip sync.');
      return { frames, total: Number(total.toFixed(3)), sourceId: value.id };
    } finally { await unlink(output).catch(() => {}); }
  }
  // Speaks every missing line first, before any picture is rendered, so the
  // speech model and the video model never compete for memory. A shot grows
  // to fit its line; it is never cut short.
  async function prepareSpeech(id, rows, recipe, signal) {
    for (const row of rows) {
      check(signal); const work = owned(id), shot = filmShots(work).find(item => item.shot.id === row.shot.id)?.shot;
      if (!shot?.line) continue; const sound = filmShotSound(work, shot); if (!['voice', 'narration'].includes(sound)) continue;
      let audio = currentSpeech(work, shot);
      // A line cut with the earlier, harsher silence trim may have lost its first sound: it is read again.
      if (!audio || audio.trim !== SPEECH_TRIM || !(await stat(speechFile(audio)).catch(() => null))?.isFile()) audio = await speak(work, shot, signal);
      else if (audio.check !== SPEECH_CHECK) {
        // A line recorded before lines were listened to: check it now, and
        // read it again only when it does not say its words.
        const heard = await hear(speechFile(audio), filmVoiceFor(work, shot)?.language || work.story.language, signal);
        if (heard !== null) { const match = speechMatch(shot.line.text, heard);
          audio = speechMatches(shot.line.text, heard) && !speechTooLong(shot.line.text, audio.duration) ? { ...audio, heard: heard.slice(0, 600), match, ok: true, check: SPEECH_CHECK } : await speak(work, shot, signal); }
      }
      const needed = audio.lead + audio.duration + FILM_LINE_TAIL_SECONDS, limit = sound === 'voice' ? Math.min(GUIDE_MAX_SECONDS, maxShotSeconds(work, recipe)) : maxShotSeconds(work, recipe);
      if (needed > limit + 1e-6) throw fail(409, `Shot ${row.label}: the line takes ${audio.duration.toFixed(1)} seconds to say, longer than one shot can hold. Split it across two shots.`, 'film_line_too_long');
      const duration = Math.max(shot.duration, Math.ceil(needed * 10) / 10);
      if (sound === 'voice') audio = { ...audio, guide: await guideFor(work, shot, audio, filmShotFrames(duration, work.settings.fps, recipe), signal) };
      await update(id, next => { const target = filmShots(next).find(item => item.shot.id === shot.id)?.shot; if (!target) return false; target.duration = duration; next.audio[shot.id] = audio; }, { bump: false });
    }
    return owned(id);
  }

  // ---- coverage ----------------------------------------------------------
  // Makes the first frame of a closer shot out of the last frame of its
  // scene's master, with the image editor. The picture is looked at with the
  // face detector and made again (up to three times) when the person is not
  // alone in it or is not recognisably the cast member. Returns true when a
  // new first frame was stored. Without the image editor nothing happens and
  // the shot is generated the old way.
  // Finds where a cast member's face is in a frame, using only what the face
  // detector reports (how many faces a picture holds and whose face it is):
  // the frame is cut into overlapping vertical strips, then the person's
  // column into horizontal bands. Returns { x, y, height } in pixels, or null
  // when the person cannot be told apart with confidence.
  async function locateFace(work, frame, memberIds, subjectId, directory, signal) {
    const { width, height } = work.settings, anchors = [];
    for (const memberId of memberIds) { const member = work.cast.find(item => item.id === memberId), picture = member?.references.find(item => ['front', 'portrait'].includes(item.view)) || member?.references[0]; if (!picture) return null;
      const image = await readImage(picture.assetId); if (!Buffer.isBuffer(image?.buffer)) return null; const path = join(directory, `anchor-${anchors.length}.img`); await writeFile(path, image.buffer); anchors.push({ memberId, path }); }
    const cut = async (name, x, y, w, h) => { const path = join(directory, name); await runFfmpeg(ffmpegPath, ['-i', frame, '-vf', `crop=${w}:${h}:${x}:${y}`, '-frames:v', '1', '-y', path], { signal }); return path; };
    const sw = Math.round(width / 4), strips = [];
    for (let at = 0; at <= 12; at++) { const x = Math.round((width - sw) * at / 12); strips.push({ id: `v${at}`, center: x + sw / 2, path: await cut(`v${at}.png`, x, 0, sw, height) }); }
    const scores = new Map();
    for (const anchor of anchors) for (const item of (await faces.compare({ anchorPath: anchor.path, images: strips.map(({ id, path }) => ({ id, path })) })).items) {
      const row = scores.get(item.id) || { count: item.faceCount, by: {} }; row.by[anchor.memberId] = Number.isFinite(item.cosine) ? item.cosine : -1; scores.set(item.id, row); }
    const mine = strips.filter(strip => { const row = scores.get(strip.id); if (row?.count !== 1) return false; const own = row.by[subjectId], rest = Math.max(-1, ...Object.entries(row.by).filter(([key]) => key !== subjectId).map(([, value]) => value)); return memberIds.length === 1 || own - rest >= 0.04; });
    if (!mine.length) return null;
    const x = mine.reduce((sum, strip) => sum + strip.center, 0) / mine.length, left = Math.round(Math.min(width - sw, Math.max(0, x - sw / 2))), bh = Math.round(height / 3), bands = [];
    for (let at = 0; at <= 8; at++) { const y = Math.round((height - bh) * at / 8); bands.push({ id: `h${at}`, center: y + bh / 2, path: await cut(`h${at}.png`, left, y, sw, bh) }); }
    const seen = (await faces.compare({ anchorPath: anchors.find(anchor => anchor.memberId === subjectId).path, images: bands.map(({ id, path }) => ({ id, path })) })).items.filter(item => item.faceCount === 1 && Array.isArray(item.faceSize));
    if (!seen.length) return null;
    const y = seen.reduce((sum, item) => sum + bands.find(band => band.id === item.id).center, 0) / seen.length, sizes = seen.map(item => item.faceSize[1]).sort((a, b) => a - b);
    return { x, y, height: sizes[Math.floor(sizes.length / 2)] };
  }
  async function keyframeFor(id, row, project, signal) {
    const work = owned(id), master = filmLayoutShot(row.scene, row.shotIndex);
    if (!master || typeof imageEdit?.source !== 'function' || typeof imageEdit?.generate !== 'function' || typeof imageEdit?.getJob !== 'function' || typeof readTake !== 'function' || typeof videoSource !== 'function') return false;
    const take = selectedTake(project?.scenes.find(item => item.id === master.id)), index = outputIndex(take); if (index < 0) return false;
    const member = work.cast.find(item => item.id === row.shot.castIds[0]), anchor = member?.references.find(item => ['front', 'portrait'].includes(item.view)) || member?.references[0]; if (!anchor) return false;
    const told = compileFilmKeyframePrompt(work, row.scene, row.shot), redraw = compileFilmRedrawPrompt(work, row.scene, row.shot), key = filmDigest({ master: take.promptId, told, redraw, anchor: anchor.assetId, method: 2 });
    if (work.keyframes?.[row.shot.id]?.key === key) return false;
    const directory = join(speechRoot, `keyframe-${randomUUID()}`); await mkdir(directory);
    try {
      const video = join(directory, 'master.mp4'), frame = join(directory, 'master.png'), white = join(directory, 'mask.png');
      await writeFile(video, await readTake(take.environmentId || work.environmentId, take.promptId, index));
      await runFfmpeg(ffmpegPath, ['-sseof', '-0.15', '-i', video, '-frames:v', '1', '-vf', `scale=${work.settings.width}:${work.settings.height}`, '-y', frame], { signal });
      await runFfmpeg(ffmpegPath, ['-f', 'lavfi', '-i', `color=white:s=${work.settings.width}x${work.settings.height}`, '-frames:v', '1', '-y', white], { signal });
      const url = async file => 'data:image/png;base64,' + (await readFile(file)).toString('base64');
      // Preferred: enlarge the person's own part of the master and have it
      // redrawn sharp, so place and direction come from the picture itself.
      // When the person cannot be found, the editor is told in words instead.
      let canLocate = false; try { canLocate = typeof faces?.compare === 'function' && typeof readImage === 'function' && (await faces.status())?.ready === true; } catch {}
      const face = canLocate ? await locateFace(work, frame, master.castIds, row.shot.castIds[0], directory, signal).catch(error => { if (signal?.aborted) throw error; return null; }) : null;
      // From a very wide master the person is too small to enlarge and words alone go wrong: the shot is then made on its own.
      if (!face && master.framing === 'extreme-wide') { if (work.keyframes?.[row.shot.id]) { await update(id, next => { delete next.keyframes[row.shot.id]; }, { bump: false }); return true; } return false; }
      let start = frame, prompt = told, crop = null;
      if (face && face.height >= 14) { crop = filmCoverageCrop({ width: work.settings.width, height: work.settings.height, face, framing: row.shot.framing }); start = join(directory, 'crop.png'); prompt = redraw;
        await runFfmpeg(ffmpegPath, ['-i', frame, '-vf', `crop=${crop.width}:${crop.height}:${crop.x}:${crop.y},scale=${work.settings.width}:${work.settings.height}:flags=lanczos`, '-frames:v', '1', '-y', start], { signal }); }
      const source = await imageEdit.source(work.environmentId, { imageDataUrl: await url(start), name: `Film master ${master.id.slice(0, 8)}.png` });
      const reference = await imageEdit.source(work.environmentId, { assetId: anchor.assetId }), maskDataUrl = await url(white);
      let best = null; const anchorPath = join(directory, 'anchor.img'); let canLook = false;
      try { if (typeof faces?.compare === 'function' && (await faces.status())?.ready === true && typeof readImage === 'function') { const picture = await readImage(anchor.assetId); if (Buffer.isBuffer(picture?.buffer)) { await writeFile(anchorPath, picture.buffer); canLook = true; } } } catch {}
      for (let attempt = 0; attempt < 3; attempt++) {
        check(signal);
        let job = (await imageEdit.generate(work.environmentId, { sourceId: source.id, operation: 'modify', engine: 'flux3-reference-edit', maskDataUrl, referenceSourceId: reference.id, replacementPrompt: prompt }))?.job;
        if (!ID.test(job?.promptId || '')) throw fail(502, 'The first frame of a closer shot could not be started.');
        while (['queued', 'running', 'pending'].includes(job.status)) { check(signal); await delay(Math.max(250, pollMs), undefined, { signal }); job = await imageEdit.getJob(work.environmentId, job.promptId); }
        if (job.status !== 'complete' || !job.files?.length) throw fail(409, 'The first frame of a closer shot could not be made.');
        let rank = 0, look = null;
        if (canLook) { const path = join(directory, `key${attempt}.png`); await writeFile(path, await readTake(work.environmentId, job.promptId, 0));
          look = (await faces.compare({ anchorPath, images: [{ id: 'key', path }] })).items[0];
          rank = look.faceCount === 1 ? 1 + (Number.isFinite(look.cosine) ? look.cosine : 0) : look.faceCount > 1 ? 0.5 : 0; }
        if (!best || rank > best.rank) best = { rank, promptId: job.promptId, faces: look?.faceCount ?? null, identity: Number.isFinite(look?.cosine) ? Number(look.cosine.toFixed(3)) : null };
        if (!canLook || rank >= 1 + FILM_REVIEW.identity) break;
      }
      const value = await videoSource(work.environmentId, { promptId: best.promptId, fileIndex: 0 });
      if (!ID.test(value?.id || '')) throw fail(502, 'The first frame of a closer shot could not be prepared.');
      await update(id, next => { next.keyframes = { ...(next.keyframes || {}), [row.shot.id]: { key, sourceId: value.id, promptId: best.promptId, masterId: master.id, faces: best.faces, identity: best.identity, method: crop ? 'crop' : 'told', ...(crop ? { crop } : {}) } }; }, { bump: false });
      return true;
    } finally { await rm(directory, { recursive: true, force: true }).catch(() => {}); }
  }

  // ---- review ------------------------------------------------------------
  // Looks at three frames of a finished take with the face detector. Returns
  // null when the detector is not prepared: a film is never blocked by it.
  async function reviewTake(work, row, take, signal) {
    if (typeof faces?.compare !== 'function' || typeof readTake !== 'function' || typeof readImage !== 'function') return null;
    try { if ((await faces.status())?.ready !== true) return null; } catch { return null; }
    const member = work.cast.find(item => item.id === row.shot.castIds[0]) || work.cast[0];
    const anchor = member?.references.find(item => ['front', 'portrait'].includes(item.view)) || member?.references[0]; if (!anchor) return null;
    const directory = join(speechRoot, `review-${randomUUID()}`); await mkdir(directory);
    try {
      const video = join(directory, 'take.mp4'), anchorPath = join(directory, 'anchor.img'), images = [];
      await writeFile(video, await readTake(take.environmentId, take.promptId, take.fileIndex));
      const picture = await readImage(anchor.assetId); if (!Buffer.isBuffer(picture?.buffer)) return null; await writeFile(anchorPath, picture.buffer);
      for (const [index, fraction] of FILM_REVIEW.frames.entries()) { check(signal); const path = join(directory, `frame${index}.jpg`);
        await runFfmpeg(ffmpegPath, ['-ss', (row.shot.duration * fraction).toFixed(3), '-i', video, '-frames:v', '1', '-q:v', '3', '-y', path], { signal }); images.push({ id: `frame${index}`, path }); }
      const first = join(directory, 'opening.jpg'); await runFfmpeg(ffmpegPath, ['-ss', (row.shot.duration * FILM_REVIEW.opening).toFixed(3), '-i', video, '-frames:v', '1', '-q:v', '3', '-y', first], { signal }); images.push({ id: 'opening', path: first });
      const result = await faces.compare({ anchorPath, images }), cuts = await findCuts(ffmpegPath, video, { signal });
      return judgeFilmTake({ shot: row.shot, frames: result.items.filter(item => item.id !== 'opening'), opening: result.items.find(item => item.id === 'opening') || null, frameHeight: work.settings.height, cuts });
    } finally { await rm(directory, { recursive: true, force: true }).catch(() => {}); }
  }
  const chooseTake = (work, project, shotId, candidateId) => videoProjects.save(work.environmentId, project.id, { revision: project.revision, scenes: project.scenes.map(item => ({ id: item.id, name: item.name, settings: item.settings, random: item.random, trimStart: item.trimStart, trimEnd: item.trimEnd,
    ...(item.continuation ? { continuation: item.continuation } : {}), selectedCandidateId: item.id === shotId ? candidateId : item.selectedCandidateId })) });

  // ---- video sequence per reel ------------------------------------------
  async function syncReel(id, reelId, recipe, pendingIds = new Set()) {
    const work = owned(id), reel = work.reels.find(row => row.id === reelId), rows = reelRows(work, reel);
    let project = await projectFor(work, reel);
    if (project && active(project)) throw fail(409, 'This film reel already has an active generation or assembly.');
    // "continue" starts on the previous shot's last frame. Every other later
    // shot of a scene is shown the scene's last wide frame as the current
    // state, so people, positions and props carry across the cut. A state
    // frame is used only once its shot has a finished take.
    const ready = shotId => outputIndex(selectedTake(project?.scenes.find(item => item.id === shotId))) >= 0 || pendingIds.has(shotId);
    const continuity = (row, index) => { const before = index > 0 && rows[index - 1].scene.id === row.scene.id ? rows[index - 1].shot : null;
      if (row.shot.continuity === 'continue' && before) return { continuation: { sceneId: before.id, target: 'guide' } };
      // "return" reopens the scene's last wide setup on its exact final frame.
      if (row.shot.continuity === 'return') { const wide = filmStateShot(row.scene, row.shotIndex, { any: true }); return wide && ready(wide.id) ? { continuation: { sceneId: wide.id, target: 'guide' } } : {}; }
      if (filmLayoutShot(row.scene, row.shotIndex) && ID.test(work.keyframes?.[row.shot.id]?.sourceId || '')) return {};
      const state = filmStateShot(row.scene, row.shotIndex);
      return state && ready(state.id) && row.shot.castIds.length ? { continuation: { sceneId: state.id, target: 'reference' } } : {}; };
    const scenes = rows.map((row, index) => { const previous = project?.scenes.find(item => item.id === row.shot.id);
      return { id: row.shot.id, name: `${row.label} ${row.shot.title}`.trim().slice(0, 160), settings: shotSettings(work, row, filmShotFrames(row.shot.duration, work.settings.fps, recipe)), random: true, trimStart: 0, trimEnd: row.shot.duration,
        ...continuity(row, index),
        selectedCandidateId: previous?.selectedCandidateId || null }; });
    const name = work.reels.length > 1 ? `${work.name} · Reel ${work.reels.indexOf(reel) + 1}` : work.name;
    if (project) return videoProjects.save(work.environmentId, project.id, { revision: project.revision, scenes, name });
    if (typeof videoProjects.createFilmReel !== 'function') throw fail(503, 'Film sequence ownership is unavailable.');
    project = await videoProjects.createFilmReel(work.environmentId, { name, scenes, autoReleaseMemory: true, ...(work.executionBinding ? { executionBinding: work.executionBinding } : {}) }, { workId: work.id, reelId });
    await update(id, next => { const target = next.reels.find(row => row.id === reelId); if (target) target.videoProjectId = project.id; }, { bump: false });
    return project;
  }
  async function waitProject(read, predicate, signal) { for (;;) { check(signal); const project = await read(); if (predicate(project)) return project; await delay(pollMs, undefined, { signal }); } }
  async function admit(work) {
    const recipe = await recipeFor(work, { required: true });
    if (!recipe.supportsReferenceImages) throw fail(409, 'Film keeps its cast and locations consistent with reference pictures. Choose FastH3 Omni for this film.', 'film_model_unsupported');
    const prepared = await videoPreflight(work.environmentId, { settings: { ...work.settings, mode: 'reference', prompt: 'Film model and conditioning preparation.', frames: recipe.defaults?.frames, generateAudio: true }, ...(work.executionBinding ? { executionBinding: work.executionBinding } : {}) });
    const admitted = plain(prepared?.settings) ? baseSettings(prepared.settings) : work.settings;
    if (filmDigest(admitted) !== filmDigest(work.settings)) await update(work.id, next => { next.settings = admitted; }, { bump: false });
    return recipe;
  }
  function targets(work, body, projectMap, recipe) {
    const rows = filmShots(work), state = new Map(execution(work, projectMap, recipe).shots.map(shot => [shot.id, shot.status]));
    let chosen = rows;
    if (body.shotIds !== undefined) { if (!Array.isArray(body.shotIds) || !body.shotIds.length || new Set(body.shotIds).size !== body.shotIds.length || body.shotIds.some(shotId => !rows.some(row => row.shot.id === shotId))) throw fail(400, 'Choose different shots of this film.');
      chosen = rows.filter(row => body.shotIds.includes(row.shot.id)); }
    else if (body.sceneIds !== undefined) { if (!Array.isArray(body.sceneIds) || !body.sceneIds.length || body.sceneIds.some(sceneId => !work.scenes.some(scene => scene.id === sceneId))) throw fail(400, 'Choose scenes of this film.');
      chosen = rows.filter(row => body.sceneIds.includes(row.scene.id)); }
    // Named shots are made again on request; a whole scene or film only fills
    // in what is missing or out of date.
    if (!(body.shotIds !== undefined && body.retake === true)) chosen = chosen.filter(row => state.get(row.shot.id) !== 'complete');
    for (const row of chosen) {
      if (!row.shot.prompt.trim()) throw fail(400, `Describe shot ${row.label} before generating it.`);
      if (!filmShotReferences(work, row.scene, row.shot).length && row.shot.continuity !== 'continue') throw fail(400, `Shot ${row.label} has no reference picture. Add a cast member with pictures, or give its scene a location with a picture.`, 'film_reference_missing');
    }
    return chosen;
  }
  async function produce(id, body) {
    const expected = revision(body);
    if (Object.keys(body).some(key => !['revision', 'shotIds', 'sceneIds', 'retake', 'assemble', 'saveFolder'].includes(key))) throw fail(400, 'Choose shots or scenes to generate.');
    if (busyWork(id)) throw fail(409, 'This film already has an active operation.', 'film_busy');
    const controller = new AbortController(), worker = { kind: 'generate', controller, promise: null, queue: [], current: null }; workers.set(id, worker);
    let admitted;
    try {
      admitted = await update(id, work => { work.operation = { id: randomUUID(), status: 'preparing', phase: 'preparing', startedAt: stamp(), failures: [] }; }, { expected });
      const recipe = await admit(admitted), work = owned(id), chosen = targets(work, body, await projects(work), recipe);
      if (!chosen.length && body.assemble !== true) { await update(id, next => { next.operation = { ...next.operation, status: 'complete', phase: 'nothing-to-generate', finishedAt: stamp() }; }, { bump: false }); workers.delete(id); return get(id); }
      worker.queue = chosen.map(row => row.shot.id);
      worker.promise = (async () => {
        try {
          await update(id, next => { next.operation.status = 'speaking'; next.operation.phase = 'speaking-lines'; }, { bump: false });
          await prepareSpeech(id, chosen, recipe, controller.signal);
          await update(id, next => { next.operation.status = 'generating'; next.operation.phase = 'generating-shots'; }, { bump: false }); notify(owned(id));
          let consecutive = 0;
          for (const reel of owned(id).reels) {
            const mine = chosen.filter(row => reel.sceneIds.includes(row.scene.id)); if (!mine.length) continue;
            let project = await syncReel(id, reel.id, recipe, new Set(mine.map(row => row.shot.id)));
            for (const row of mine) {
              check(controller.signal); worker.current = row.shot.id; worker.queue = worker.queue.filter(shotId => shotId !== row.shot.id);
              try {
                // A closer shot first gets its opening frame from the scene's master.
                if (await keyframeFor(id, row, project, controller.signal)) project = await syncReel(id, reel.id, recipe, new Set(mine.map(item => item.shot.id)));
                const current = owned(id), tried = [];
                // A take that fails the automatic look is made again, up to
                // the limit; the take with the fewest problems is kept.
                for (let attempt = 1; ; attempt++) {
                  project = await videoProjects.generate(current.environmentId, project.id, { revision: project.revision, sceneIds: [row.shot.id], executionEnvironmentId: current.environmentId, ...(current.executionBinding ? { executionBinding: current.executionBinding } : {}) });
                  if (controller.signal.aborted && LIVE.has(project.run?.status)) await videoProjects.stop(current.environmentId, project.id);
                  project = await waitProject(() => videoProjects.get(current.environmentId, project.id), value => !LIVE.has(value.run?.status), controller.signal);
                  if (project.run?.status !== 'complete') throw fail(409, project.run?.error || 'The shot did not finish.');
                  const take = selectedTake(project.scenes.find(item => item.id === row.shot.id)), index = outputIndex(take);
                  const fresh = filmShots(owned(id)).find(item => item.shot.id === row.shot.id) || row;
                  let verdict = null;
                  if (index >= 0) try { verdict = await reviewTake(owned(id), fresh, { environmentId: take.environmentId || current.environmentId, promptId: take.promptId, fileIndex: index }, controller.signal); }
                    catch (error) { if (controller.signal.aborted || error.name === 'AbortError') throw error; }
                  tried.push({ candidateId: take?.promptId || '', ...(verdict || { status: 'unchecked', issues: [], measures: {} }) });
                  if (verdict?.status !== 'flagged' || attempt >= FILM_REVIEW.maxTakes) break;
                  await update(id, next => { next.operation.phase = 'retaking-shots'; }, { bump: false });
                }
                const best = tried.reduce((kept, item) => item.issues.length < kept.issues.length ? item : kept);
                if (best.candidateId && best.candidateId !== tried.at(-1).candidateId) project = await chooseTake(current, project, row.shot.id, best.candidateId);
                await update(id, next => { next.review = { ...(next.review || {}), [row.shot.id]: { ...best, takes: tried.length, checkedAt: stamp() } }; next.operation.phase = 'generating-shots'; }, { bump: false });
                consecutive = 0;
              } catch (error) {
                if (controller.signal.aborted || error.name === 'AbortError') throw error;
                await update(id, next => { next.operation.failures = [...(next.operation.failures || []).filter(item => item.shotId !== row.shot.id), { shotId: row.shot.id, label: row.label, error: String(error.message || error).slice(0, 500) }]; }, { bump: false });
                if (++consecutive >= 3) throw fail(409, `Three shots in a row failed; production paused. Last error: ${error.message}`);
                project = await videoProjects.get(owned(id).environmentId, project.id);
              } finally { worker.current = null; }
            }
          }
          const failures = owned(id).operation?.failures || [];
          // Shots the automatic look could not pass are left for a person or
          // the director AI to see before the film is assembled.
          const flagged = chosen.filter(row => owned(id).review?.[row.shot.id]?.status === 'flagged' || owned(id).audio?.[row.shot.id]?.ok === false).map(row => row.label);
          const assembled = body.assemble === true && !failures.length && !flagged.length;
          if (assembled) await assembleAll(id, body, controller.signal);
          const saved = await update(id, next => { next.operation = { ...next.operation, status: failures.length ? 'failed' : 'complete', phase: failures.length ? 'shots-failed' : assembled ? 'saved' : flagged.length ? 'shots-need-review' : 'shots-complete', ...(flagged.length ? { flagged } : {}),
            ...(failures.length ? { error: `${failures.length} shot${failures.length > 1 ? 's' : ''} did not finish: ${failures.map(item => item.label).join(', ')}.` } : {}), finishedAt: stamp() }; }); notify(saved);
        } catch (error) {
          const saved = await update(id, next => { next.operation = { ...next.operation, status: closed ? 'interrupted' : controller.signal.aborted ? 'canceled' : 'failed', error: String(error.message || error).slice(0, 800), finishedAt: stamp() }; }).catch(() => null); if (saved) notify(saved);
        } finally { if (workers.get(id) === worker) workers.delete(id); }
      })();
      notify(admitted); return get(id);
    } catch (error) {
      if (admitted) await update(id, next => { next.operation = { ...next.operation, status: 'failed', error: String(error.message || error).slice(0, 800), finishedAt: stamp() }; }).catch(() => {});
      if (workers.get(id) === worker) workers.delete(id); throw error;
    }
  }

  // ---- assembly ----------------------------------------------------------
  // One premixed track per reel: every clean spoken line at its place, and
  // each scene's music underneath, lowered while someone speaks.
  async function bedFor(work, reel, rows, takes, signal) {
    const origin = rows[0].start, duration = rows.at(-1).end - origin, speech = [], music = [], clips = [], temporary = [];
    // With the takes readable, the bed carries every sound of the reel and the
    // clips themselves are muted, so each shot's own sound can be leveled.
    if (typeof readTake === 'function') for (const row of rows) { const sound = filmShotSound(work, row.shot), take = takes.get(row.shot.id);
      if (!take || !(sound === 'native' || sound === 'ambience' || sound === 'narration' && work.sound.ambience)) continue;
      check(signal); const path = join(speechRoot, `take-${randomUUID()}.mp4`); temporary.push(path);
      await writeFile(path, await readTake(take.environmentId, take.promptId, take.fileIndex));
      const mean = await measureMeanVolume(ffmpegPath, path, { signal }); if (mean === null) continue;
      clips.push({ path, at: row.start - origin, duration: row.shot.duration, gainDb: sound === 'native' ? nativeSpeechGain(mean) : ambienceGain(mean) }); }
    try {
    for (const row of rows) { const sound = filmShotSound(work, row.shot), audio = currentSpeech(work, row.shot);
      if (!row.shot.line || !['voice', 'narration'].includes(sound)) continue;
      const file = speechFile(audio); if (!file || !(await stat(file).catch(() => null))?.isFile()) throw fail(409, `Shot ${row.label}: its spoken line is missing. Generate the shot again.`);
      speech.push({ path: file, at: row.start - origin + audio.lead, volumeDb: 0 }); }
    for (const scene of work.scenes.filter(item => reel.sceneIds.includes(item.id) && item.shots.length)) {
      const span = rows.filter(row => row.scene.id === scene.id), start = span[0].start - origin, end = span.at(-1).end - origin, last = music.at(-1);
      if (!scene.music) continue;
      // Neighboring scenes sharing one piece keep it playing across the cut.
      if (last && last.assetId === scene.music.assetId && Math.abs(last.end - start) < 0.01 && last.trim === scene.music.volumeDb) { last.end = end; continue; }
      if (typeof resolveAudioFile !== 'function') throw fail(503, 'Music assets are unavailable for the film.');
      const resolved = await resolveAudioFile(scene.music.assetId); await resolved.assertCurrent?.();
      music.push({ assetId: scene.music.assetId, path: resolved.path, start, end, trim: scene.music.volumeDb, volumeDb: work.sound.musicVolumeDb + scene.music.volumeDb });
    }
    if (!speech.length && !music.length && !clips.length) return null;
    if (typeof uploadAudio !== 'function') throw fail(503, 'Film sound upload is unavailable.');
    const output = join(speechRoot, `bed-${randomUUID()}.m4a`);
    try {
      await runFfmpeg(ffmpegPath, mixBedArgs({ duration, speech, music, clips, duckDb: work.sound.duckDb, output }), { signal });
      const bytes = await readFile(output);
      if (bytes.length > 30 * 1024 * 1024) throw fail(413, 'This reel is too long for one sound bed. Split the film into more scenes per reel.');
      const uploaded = await uploadAudio(work.environmentId, { name: `Film bed ${reel.id.slice(0, 8)}.m4a`, dataUrl: 'data:audio/mp4;base64,' + bytes.toString('base64') });
      if (!plain(uploaded?.source)) throw fail(502, 'The film sound bed could not be stored.');
      return { source: uploaded.source, ...(uploaded.revision ? { sourceInfo: { revision: uploaded.revision } } : {}), trimStart: 0, trimEnd: null, offset: 0, volumeDb: 0, fadeIn: 0, fadeOut: 0, ...(typeof readTake === 'function' ? { originalVolumeDb: -60, originalMuted: true } : { originalVolumeDb: 0 }) };
    } finally { await unlink(output).catch(() => {}); }
    } finally { for (const path of temporary) await unlink(path).catch(() => {}); }
  }
  async function exportAndWait(work, project, body, signal) {
    const exported = await videoProjects.exportProject(work.environmentId, project.id, { revision: project.revision, target: 'sequence', format: 'mp4', saveFilm: true,
      ...(body.saveFolder ? { saveFolder: body.saveFolder } : {}), fps: work.settings.fps, width: work.settings.width, height: work.settings.height });
    const started = exported.exports?.findLast(item => item.status === 'exporting');
    if (signal?.aborted && started) await videoProjects.cancelExport(work.environmentId, project.id, started.id);
    check(signal);
    const record = started ? (await waitProject(() => videoProjects.get(work.environmentId, project.id), value => value.exports.find(item => item.id === started.id)?.status !== 'exporting', signal)).exports.find(item => item.id === started.id)
      : exported.exports?.findLast(item => item.status === 'complete');
    if (record?.status !== 'complete') throw fail(409, record?.error || 'Film assembly did not complete.');
    if (record.saveStatus !== 'saved' || !ID.test(record.assetId || '')) throw fail(409, record.saveError || 'The film was assembled, but could not be saved to Library. Try Save again.');
    return record;
  }
  async function assembleReel(id, reel, body, signal) {
    const recipe = await recipeFor(owned(id), { required: true });
    let project = await syncReel(id, reel.id, recipe); const work = owned(id), rows = reelRows(work, reel);
    const clips = rows.map(row => { const scene = project.scenes.find(item => item.id === row.shot.id), take = selectedTake(scene), index = outputIndex(take);
      if (index < 0) throw fail(409, `Shot ${row.label} has no finished take yet. Generate it, or remove the shot, before saving the film.`, 'film_shot_missing');
      return { id: row.shot.id, name: `${row.label} ${row.shot.title}`.trim().slice(0, 160), source: { kind: 'job', environmentId: take.environmentId || work.environmentId, promptId: take.promptId, fileIndex: index }, trimStart: 0, trimEnd: row.shot.duration }; });
    const takes = new Map(clips.map(clip => [clip.id, clip.source]));
    const audioTrack = await bedFor(work, reel, rows, takes, signal); check(signal);
    project = await videoProjects.save(work.environmentId, project.id, { revision: project.revision, timeline: clips, audioTrack });
    return exportAndWait(work, project, body, signal);
  }
  async function assembleAll(id, body, signal) {
    await update(id, next => { next.operation.status = 'assembling'; next.operation.phase = 'assembling'; }, { bump: false });
    const records = [];
    for (const reel of owned(id).reels) { check(signal); records.push({ reelId: reel.id, record: await assembleReel(id, reel, body, signal) }); }
    if (!records.length) throw fail(409, 'Add a shot before saving the film.');
    let film = { exportId: records[0].record.id, assetId: records[0].record.assetId };
    if (records.length > 1) {
      // Several reels: the finished film is their saved reels in order.
      const work = owned(id), timeline = records.map((row, index) => ({ id: row.reelId, name: `Reel ${index + 1}`, source: { kind: 'asset', assetId: row.record.assetId }, trimStart: 0 }));
      let master = work.master?.videoProjectId ? await videoProjects.get(work.environmentId, work.master.videoProjectId).catch(() => null) : null;
      if (!master) { master = await videoProjects.createFilmReel(work.environmentId, { name: work.name, timeline, clips: timeline.map(({ trimStart, ...clip }) => clip), autoReleaseMemory: true }, { workId: work.id, reelId: 'master' });
        await update(id, next => { next.master = { videoProjectId: master.id }; }, { bump: false }); }
      master = await videoProjects.save(work.environmentId, master.id, { revision: master.revision, timeline, audioTrack: null, name: work.name });
      const record = await exportAndWait(work, master, body, signal); film = { exportId: record.id, assetId: record.assetId };
    }
    await update(id, next => { next.film = { ...film, savedAt: stamp() }; }, { bump: false });
    return film;
  }
  async function saveFilm(id, body) {
    const expected = revision(body);
    if (Object.keys(body).some(key => !['revision', 'saveFolder'].includes(key))) throw fail(400, 'Choose an optional output folder for the film.');
    if (busyWork(id)) throw fail(409, 'This film already has an active operation.', 'film_busy');
    const controller = new AbortController(), worker = { kind: 'save', controller, promise: null, queue: [], current: null }; workers.set(id, worker);
    try {
      const admitted = await update(id, work => { work.operation = { id: randomUUID(), status: 'assembling', phase: 'assembling', startedAt: stamp(), failures: [] }; }, { expected });
      worker.promise = (async () => {
        try { await assembleAll(id, body, controller.signal);
          const saved = await update(id, next => { next.operation = { ...next.operation, status: 'complete', phase: 'saved', finishedAt: stamp() }; }); notify(saved);
        } catch (error) {
          const saved = await update(id, next => { next.operation = { ...next.operation, status: closed ? 'interrupted' : controller.signal.aborted ? 'canceled' : 'failed', error: String(error.message || error).slice(0, 800), finishedAt: stamp() }; }).catch(() => null); if (saved) notify(saved);
        } finally { if (workers.get(id) === worker) workers.delete(id); }
      })();
      notify(admitted); return get(id);
    } catch (error) { if (workers.get(id) === worker) workers.delete(id); throw error; }
  }

  // ---- stop, takes -------------------------------------------------------
  async function stop(id) {
    const work = owned(id), worker = workers.get(id);
    if (!worker) { if (PENDING_OPERATION.has(work.operation?.status)) await update(id, next => { next.operation = { ...next.operation, status: 'canceled', finishedAt: stamp() }; }); return get(id); }
    if (stopping.has(id)) return get(id);
    stopping.add(id);
    try {
      worker.controller.abort();
      await update(id, next => { if (PENDING_OPERATION.has(next.operation?.status)) next.operation = { ...next.operation, status: 'stopping' }; }, { bump: false });
      for (const reel of work.reels) { const project = await projectFor(work, reel).catch(() => null); if (!project) continue;
        if (LIVE.has(project.run?.status)) await videoProjects.stop(work.environmentId, project.id);
        for (const record of project.exports || []) if (record.status === 'exporting') await videoProjects.cancelExport(work.environmentId, project.id, record.id); }
      await Promise.resolve(worker.promise).catch(() => {});
      return get(id);
    } finally { stopping.delete(id); }
  }
  async function selectTake(id, body) {
    const expected = revision(body);
    if (Object.keys(body).some(key => !['revision', 'shotId', 'candidateId'].includes(key))) throw fail(400, 'Choose a shot and one of its takes.');
    if (busyWork(id)) throw fail(409, 'Stop the current film operation before choosing takes.', 'film_busy');
    const work = owned(id); if (work.revision !== expected) throw fail(409, 'This film changed in another view. Reload it before choosing a take.', 'film_stale');
    const row = filmShots(work).find(item => item.shot.id === body.shotId); if (!row) throw fail(404, 'That shot is not part of this film.');
    const project = await projectFor(work, reelOf(work, row.scene.id)), scene = project?.scenes.find(item => item.id === row.shot.id), take = scene?.candidates.find(item => item.promptId === body.candidateId);
    if (outputIndex(take) < 0) throw fail(400, 'Choose a finished take of this shot.');
    await chooseTake(work, project, scene.id, take.promptId);
    return dto(await update(id, () => {}));
  }
  async function openSpeech(id, shotId) {
    const work = owned(id), row = filmShots(work).find(item => item.shot.id === shotId), audio = row && currentSpeech(work, row.shot), file = speechFile(audio);
    if (!file) throw fail(404, 'This shot has no spoken line yet.');
    return { handle: await open(file, 'r'), mime: 'audio/wav', cacheKey: audio.key };
  }
  const outline = id => { const work = owned(id); return { id: work.id, revision: work.revision, ...filmOutline(work) }; };
  const options = () => ({ framings: Object.keys(FILM_FRAMINGS).filter(Boolean), movements: Object.keys(FILM_MOVEMENTS).filter(Boolean), dialogueModes: FILM_DIALOGUE_MODES, shotSounds: FILM_SHOT_SOUNDS, narrator: FILM_NARRATOR, limits: FILM_LIMITS });

  async function handle({ method, path, body = {} }) {
    if (!path.startsWith(PREFIX + '/')) return null;
    if (path === PREFIX + '/options' && method === 'GET') return { data: options() };
    const speech = path.match(/^\/api\/film\/works\/([A-Za-z0-9_-]+)\/speech\/([A-Za-z0-9_-]+)$/);
    if (speech && ['GET', 'HEAD'].includes(method)) return { file: await run(() => openSpeech(speech[1], speech[2])) };
    const film = path.match(/^\/api\/film\/works\/([A-Za-z0-9_-]+)\/film\/(draft|final)$/);
    if (film && ['GET', 'HEAD'].includes(method)) return { file: await run(() => openFilm(film[1], film[2])) };
    const match = path.match(/^\/api\/film\/works(?:\/([A-Za-z0-9_-]+))?(?:\/(generate|stop|save|take|outline|beats|free|clips|produce|voices|casting|cast|pick|canvas))?$/); if (!match) return null;
    const [, id, action] = match;
    if (!id && !action && method === 'GET') return { data: await run(list) };
    if (!id && !action && method === 'POST') return { status: 201, data: await run(() => create(body)) };
    if (id && !action && method === 'GET') return { data: await run(() => get(id)) };
    if (id && !action && method === 'POST') return { data: await run(() => save(id, body)) };
    if (id && action === 'outline' && method === 'GET') return { data: await run(() => outline(id)) };
    if (id && action === 'clips' && method === 'GET') return { data: await run(() => clips(id)) };
    if (id && action && method === 'POST') return { ...(['generate', 'save', 'produce', 'casting'].includes(action) ? { status: 202 } : {}),
      data: await run(() => ({ generate: () => produce(id, body), stop: () => stop(id), save: () => saveFilm(id, body), take: () => selectTake(id, body), beats: () => beats(id, body), free: () => free(id), produce: () => produceClips(id, body), voices: () => setVoices(id, body), casting: () => castVoices(id, body), cast: () => chooseVoice(id, body), pick: () => pickTake(id, body), canvas: () => saveCanvas(id, body) }[action])()) };
    throw fail(405, 'This film action does not support that method.');
  }
  return { handle, list: () => run(list), create: body => run(() => create(body)), get: id => run(() => get(id)), save: (id, body) => run(() => save(id, body)), outline: id => run(() => outline(id)),
    generate: (id, body) => run(() => produce(id, body)), saveFilm: (id, body) => run(() => saveFilm(id, body)), stop: id => run(() => stop(id)), selectTake: (id, body) => run(() => selectTake(id, body)),
    busy: environmentId => [...new Set([...workers.keys(), ...stopping])].some(id => !environmentId || owned(id).environmentId === environmentId),
    referencedAssetIds: () => new Set([...works.values()].flatMap(work => [...work.cast.flatMap(row => row.references.map(item => item.assetId)), ...work.locations.flatMap(row => row.references.map(item => item.assetId)), ...work.scenes.map(scene => scene.music?.assetId).filter(Boolean)])),
    close() { if (closing) return closing; closed = true; for (const worker of workers.values()) worker.controller.abort();
      closing = Promise.allSettled([...pending]).then(() => Promise.allSettled([...workers.values()].map(worker => worker.promise))).then(() => Promise.allSettled([...locks.values()])); return closing; } };
}
