import { replaceCharacterVoice } from './character-voice-file.mjs';
import { mkdir, readFile, writeFile, readdir, rm, open, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { nativeLines, speechRule, videoShotFrames } from './director-canvas-frames.mjs';
import { runFfmpeg } from './director-canvas-join.mjs';
import { environmentForNewWork } from '../shared/composer-execution-environment.js';
import { waitForJob, jobOver, jobListingFiles } from './job-wait.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';
import { troubleText } from './file-trouble.mjs';

// A character's own voice, found on the Voice page: the video model (FastH3) makes the character say one line in three different
// voices; the person listens and keeps one. Kept, it is the same voice file the Director canvas keeps (director-canvas/voices/<id>),
// so every later video of that character speaks with it.
const PREFIX = '/api/voice-character';
const RECIPE = 'fasth3-omni';
const SIZE = [992, 992];
const VIEWS = ['portrait', 'front', 'talking', 'smile'];
const ID = /^[A-Za-z0-9_-]{1,120}$/;
const LINE_LIMIT = 160;
const ACTIVE = new Set(['queued', 'running']);
const AUDIO_EXTS = ['wav', 'mp3', 'flac', 'ogg'];

const fail = (status, message, code) => Object.assign(new Error(message), { status, statusCode: status, ...(code ? { code } : {}) });
const clone = value => JSON.parse(JSON.stringify(value));
const now = () => new Date().toISOString();
const text = (value, max) => typeof value === 'string' ? value.replace(/[\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';

// When no local AI writer is ready, three voices that differ clearly in age, weight and pace.
export function defaultVoiceDirections(gender = '') {
  const male = gender === 'male', female = gender === 'female';
  return [
    { label: '밝고 가볍고 빠른 젊은 목소리', note: '경쾌하고 가볍게, 빠른 박자로', how: 'brightly and lightly, at a quick, lively pace', voice: `a bright, light, youthful ${male ? 'male ' : female ? 'female ' : ''}voice with a quick rhythm` },
    { label: '따뜻하고 편안한 중간 톤', note: '친한 친구에게 말하듯 따뜻하고 편하게', how: 'warmly and easily, as to a close friend', voice: `a warm, relaxed ${male ? 'male ' : female ? 'female ' : ''}voice in a natural middle register` },
    { label: '낮고 차분한, 살짝 허스키한 목소리', note: '천천히 차분하게, 숨이 살짝 섞이게', how: 'slowly and calmly, with a little breath in it', voice: `a low, calm, slightly husky ${male ? 'male ' : female ? 'female ' : ''}voice` },
  ];
}

export function normalizeVoiceDirections(value) {
  const rows = Array.isArray(value) ? value : Array.isArray(value?.directions) ? value.directions : [];
  // Labels and notes are read by the person in Korean: an answer with Chinese characters or another script in them is not used.
  const korean = value => /^[\uac00-\ud7a3\u3131-\u318e0-9\s.,·!?'"()~\-]+$/.test(value);
  // How and voice go into the video prompt: they must be English. Korean there is not taken as direction — the video model reads it aloud.
  const english = value => /^[\x20-\x7e]+$/.test(value) && /[A-Za-z]{3}/.test(value);
  const out = rows.map(row => ({ label: text(row?.label, 60), note: text(row?.note, 120), how: text(row?.how, 200).replace(/["“”:]/g, ''), voice: text(row?.voice, 200).replace(/["“”]/g, '') })).filter(row => row.label && row.how && row.voice && korean(row.label) && (!row.note || korean(row.note)) && english(row.how) && english(row.voice)).slice(0, 3);
  return out.length === 3 ? out.map(row => row.note ? row : (({ note, ...rest }) => rest)(row)) : null;
}

// What the video model is told: the character from their pictures, saying the line once, in the given way, to the camera.
// Everything but the line is English and the line is written the way the video model reads speech (as the Director canvas
// does: (S1) … <d>[Korean] line</d>); the character is "he"/"she", not their name, which in Hangul would be read aloud too.
export function voiceAuditionPrompt({ gender = '', pictures = 1, line, direction }) {
  const tags = Array.from({ length: pictures }, (_, index) => `<Image ${index + 1}>`).join(pictures > 1 ? ' and ' : '');
  const [one, he, his] = gender === 'male' ? ['one man', 'He', 'His'] : gender === 'female' ? ['one woman', 'She', 'Her'] : ['one person', 'They', 'Their'];
  const said = `A close-up of ${he.toLowerCase() === 'they' ? 'them' : he === 'He' ? 'him' : 'her'} against a plain, softly lit background. ${he} ${he === 'They' ? 'look' : 'looks'} into the camera. ${he} ${he === 'They' ? 'say' : 'says'} in Korean, ${direction.how}: "${line}".`;
  return [
    `${tags} ${pictures > 1 ? 'show' : 'shows'} ${one}: keep this face, hair, build and clothes.`,
    nativeLines(said, [1]),
    `${his} voice: ${direction.voice}.`,
    speechRule(said),
    'No captions, subtitles or text on screen.',
  ].join(' ');
}

// How long the clip runs: the line plus a breath either side, 4 to 8 seconds.
export function voiceAuditionSeconds(line) {
  const syllables = [...String(line || '')].filter(char => /[\p{L}\p{N}]/u.test(char)).length;
  return Math.max(4, Math.min(8, Math.ceil(syllables / 5.5) + 2));
}

// The writer is held to the script of each field: Hangul for what the person reads, English for what the video model is told
// (asked in words only, a small local model writes Korean there, and the video model reads Korean direction aloud).
const KO = '^[\uac00-\ud7a3][\uac00-\ud7a30-9 ,.·]{1,40}$', EN = '^[A-Za-z][A-Za-z ,.\'-]{5,160}$';
const DIRECTIONS_SCHEMA = { type: 'object', additionalProperties: false, required: ['directions'], properties: { directions: { type: 'array', minItems: 3, maxItems: 3, items: { type: 'object', additionalProperties: false, required: ['label', 'note', 'how', 'voice'], properties: { label: { type: 'string', pattern: KO }, note: { type: 'string', pattern: KO }, how: { type: 'string', pattern: EN }, voice: { type: 'string', pattern: EN } } } } } };

function directionMessages({ character, line, wish }) {
  const look = character.appearance || {};
  return [
    { role: 'system', content: [
      'You cast voices. A character will say one Korean line on camera, three times, each time in a clearly different voice, so the person can pick the voice that is truly theirs.',
      'Propose exactly three voices that all fit the character (their age, sex and look) yet differ clearly from each other in pitch, weight, pace and feeling.',
      'For each give: label — a short Korean name for the voice, in Hangul only (e.g. "밝고 가볍고 빠른 젊은 목소리"); note — one short Korean phrase, in Hangul only, saying how it is spoken (e.g. "경쾌하고 가볍게, 빠른 박자로"); how — in English only (no Korean: it would be read aloud), how the line is said (manner, pace, emotion), starting with an adverb; voice — in English only, the voice itself (pitch, texture, age).',
      'Answer with JSON only.',
    ].join('\n') },
    { role: 'user', content: JSON.stringify({ character: { name: character.name, sex: look.gender || '', age: look.age || '', build: look.bodyType || '' }, line, ...(wish ? { wish } : {}) }) },
  ];
}

export async function createVoiceCharacterService({ assertNotice = null, recycleVoice, dataDir, voiceRoot, environments, videoCatalog, videoGenerate, videoJob, videoCancel = null, videoSource, readOutput, releaseMemory = null, collection, characterAssets, runtime = null, ffmpegPath = null, pollMs = 1500, onActivity = () => {} } = {}) {
  const root = join(dataDir, 'voice-character'), runsRoot = join(root, 'auditions');
  await mkdir(runsRoot, { recursive: true });
  const ffmpeg = async () => ffmpegPath || (await import('ffmpeg-static')).default;
  let closed = false, active = null, writing = Promise.resolve();
  const queue = [];
  const runPath = id => join(runsRoot, id + '.json'), folder = id => join(root, 'files', id);
  async function save(run) {
    run.updatedAt = now(); const path = runPath(run.id), words = JSON.stringify(run), written = writing.then(async () => { await writeFile(path + '.tmp', words); await replaceAtomicFile(path + '.tmp', path); });
    writing = written.catch(() => {}); await written; onActivity({ kind: 'voice-character', id: run.id, status: run.status });
  }
  async function read(id) {
    if (!ID.test(id || '')) throw fail(404, 'This voice audition could not be found.');
    // One being made is the same record for everybody, so a voice kept meanwhile stays kept.
    if (active?.run?.id === id) return active.run;
    try { return JSON.parse(await readFile(runPath(id), 'utf8')); } catch { throw fail(404, 'This voice audition could not be found.'); }
  }
  // Candidates the person chose not to use: the record is marked first, so a file still open somewhere is retried at the next start.
  async function sweep(run) { try { await rm(folder(run.id), { recursive: true, force: true }); await rm(runPath(run.id), { force: true }); return true; } catch { return false; } }
  // Auditions left running when the app stopped are over: their videos were lost with the engine.
  for (const name of await readdir(runsRoot).catch(() => [])) {
    if (!name.endsWith('.json')) continue;
    const run = await read(name.slice(0, -5)).catch(() => null);
    if (run?.dismissed) { await sweep(run); continue; }
    if (run && ACTIVE.has(run.status)) { run.status = 'failed'; run.error = 'The app stopped while this was being made.'; for (const row of run.candidates) if (ACTIVE.has(row.status)) { row.status = 'failed'; row.error = run.error; } await save(run); }
  }

  async function characters() {
    const items = (await collection())?.state?.items || [];
    return items.filter(item => item && typeof item.id === 'string' && !item.deletedAt && item.name).map(item => {
      const pictures = VIEWS.map(view => item.references?.[view]).filter(row => row?.approved === true && typeof row.assetId === 'string').map(row => row.assetId);
      return { id: item.id, name: item.name, gender: item.appearance?.gender || '', age: item.appearance?.age || '', pictures: [...new Set(pictures)].slice(0, 2), ...(item.voice?.savedAt ? { ownVoice: { text: item.voice.text || '', savedAt: item.voice.savedAt } } : {}) };
    }).filter(item => item.pictures.length);
  }
  async function character(id) {
    const found = (await characters()).find(item => item.id === id);
    if (!found) throw fail(404, 'Choose a character with approved pictures.');
    return { ...found, appearance: { gender: found.gender, age: found.age } };
  }
  function environmentId() {
    const items = environments() || [];
    const id = environmentForNewWork(items)?.id;
    if (!id) throw fail(409, 'Connect ComfyUI before making a character voice.');
    return id;
  }

  // Three voices for the character: from the local AI writer when it is ready, otherwise three that differ by default.
  async function directions(body) {
    const who = await character(text(body?.characterId, 120)), line = text(body?.line, LINE_LIMIT), wish = text(body?.wish, 300);
    if (!line) throw fail(400, 'Write the line the character says.');
    const state = runtime ? await runtime.status().catch(() => null) : null, modelId = (state?.selectedModelIds || state?.defaultModelIds || [])[0], model = (state?.models || []).find(item => item.id === modelId);
    let why = 'not-ready';
    if (state?.ready === true && model?.installed === true) {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const output = await runtime.generate({ modelId, messages: directionMessages({ character: who, line, wish }), schema: DIRECTIONS_SCHEMA, maxTokens: 800, ...(attempt ? { samplingProfile: 'grounded' } : {}) }), answer = normalizeVoiceDirections(output);
          if (answer) return { by: 'ai', directions: answer };
          why = 'unusable';
        } catch { why = 'failed'; }
      }
    }
    return { by: 'default', why, directions: defaultVoiceDirections(who.gender) };
  }

  async function start(body) {
    if (closed) throw fail(503, 'Voice is stopping.');
    const who = await character(text(body?.characterId, 120)), line = text(body?.line, LINE_LIMIT), chosen = normalizeVoiceDirections(body?.directions);
    if (!line) throw fail(400, 'Write the line the character says.');
    if (!chosen) throw fail(400, 'Give three voices to try: label (and note) in Korean, how and voice in English only.');
    assertNotice?.();
    if (queue.length + (active ? 1 : 0) >= 3) throw fail(409, 'Three auditions are already waiting. Let one finish first.');
    const run = { id: 'voice_audition_' + randomUUID(), status: 'queued', createdAt: now(), updatedAt: now(), characterId: who.id, name: who.name, line, seconds: voiceAuditionSeconds(line), recipeId: RECIPE,
      candidates: chosen.map((direction, index) => ({ index, ...direction, status: 'queued' })), kept: null, error: '' };
    await save(run); queue.push(run.id); void drain(); return clone(run);
  }

  async function drain() {
    if (active || closed) return;
    const id = queue.shift(); if (!id) return;
    const controller = new AbortController(), making = active = { id, controller };
    try { making.run = await read(id); await make(making.run, controller.signal); } catch { /* recorded on the run */ } finally { active = null; void drain(); }
  }

  async function make(run, signal) {
    run.status = 'running'; await save(run);
    try {
      const env = environmentId(), who = await character(run.characterId), catalog = await videoCatalog(env), recipe = catalog?.recipes?.find(row => row.id === RECIPE);
      if (!recipe?.available) throw fail(409, recipe?.reason || 'The FastH3 video model is not ready.');
      const sources = [];
      for (const assetId of who.pictures) { const made = await videoSource(env, { assetId }); const sourceId = made?.source?.id || made?.id; if (!sourceId) throw fail(502, 'A picture of the character could not be prepared.'); sources.push(sourceId); }
      const fps = recipe.defaults?.fps || 24, frames = videoShotFrames(run.seconds, fps, recipe);
      if (typeof releaseMemory === 'function') await Promise.resolve(releaseMemory(env, 'room for the FastH3 model')).catch(() => {});
      for (const row of run.candidates) {
        if (signal.aborted) throw fail(499, 'Stopped.');
        row.status = 'running'; row.startedAt = now(); await save(run);
        try {
          const settings = { ...clone(recipe.defaults || {}), recipeId: RECIPE, width: SIZE[0], height: SIZE[1], frames, seed: Math.floor(Math.random() * 2147483647), mode: 'reference', referenceSourceIds: sources, referenceVideoSourceIds: [], referenceAudioSourceIds: [], generateAudio: true,
            prompt: voiceAuditionPrompt({ gender: who.appearance?.gender, pictures: sources.length, line: run.line, direction: row }) };
          row.prompt = settings.prompt;
          const started = await videoGenerate(env, { settings }), promptId = started?.prompt_id || started?.job?.promptId;
          if (!ID.test(promptId || '')) throw fail(502, 'The video could not be started.');
          Object.assign(row, { environmentId: env, promptId }); await save(run);
          const job = await waitForJob({ read: () => videoJob(env, promptId), signal, intervalMs: pollMs, timeoutMs: 30 * 60000, sleepFirst: true,
            done: jobOver, settling: jobListingFiles, settleReads: 30, cancel: () => videoCancel?.(env, promptId), stopped: () => fail(499, 'Stopped.') });
          if (job.status !== 'complete') throw fail(502, typeof job.error === 'string' ? job.error : job.error?.message || 'The video model did not finish.');
          const files = job.files || [], index = Math.max(files.findIndex(file => file.type === 'output' && /\.(mp4|webm|mov)$/i.test(file.filename || '')), files.findIndex(file => /\.(mp4|webm|mov)$/i.test(file.filename || '')));
          if (index < 0) throw fail(502, 'The video model made no video.');
          const bytes = await readOutput(env, promptId, index), place = folder(run.id); await mkdir(place, { recursive: true });
          const clip = join(place, `${row.index + 1}.mp4`), voice = join(place, `${row.index + 1}.wav`);
          await writeFile(clip, bytes);
          try { await runFfmpeg(await ffmpeg(), ['-i', clip, '-vn', '-ac', '1', '-ar', '24000', '-c:a', 'pcm_s16le', voice], { signal }); }
          catch { throw fail(422, 'This video came out without sound.'); }
          Object.assign(row, { status: 'complete', finishedAt: now(), took: Math.round((Date.now() - Date.parse(row.startedAt)) / 1000) });
        } catch (error) {
          if (signal.aborted) throw error;
          Object.assign(row, { status: 'failed', error: text(troubleText(error), 300) || 'This voice could not be made.' });
        }
        await save(run);
      }
      run.status = run.candidates.some(row => row.status === 'complete') ? 'complete' : 'failed';
      if (run.status === 'failed') run.error = run.candidates.find(row => row.error)?.error || 'No voice could be made.';
    } catch (error) {
      const stopped = signal.aborted;
      run.status = stopped ? 'canceled' : 'failed'; run.error = stopped ? '' : text(troubleText(error), 300) || 'The voices could not be made.';
      for (const row of run.candidates) if (ACTIVE.has(row.status)) Object.assign(row, { status: stopped ? 'canceled' : 'failed', ...(stopped ? {} : { error: run.error }) });
    }
    run.finishedAt = now(); await save(run);
  }

  async function cancel(id) {
    const run = await read(id);
    if (!ACTIVE.has(run.status)) return run;
    const waiting = queue.indexOf(id);
    if (waiting >= 0) { queue.splice(waiting, 1); run.status = 'canceled'; for (const row of run.candidates) row.status = 'canceled'; await save(run); return run; }
    if (active?.id === id) active.controller.abort();
    return { ...run, cancelRequested: true };
  }

  // The kept voice is written where the Director canvas keeps it, and the character remembers the line it was heard saying.
  async function keep(id, body) {
    const run = await read(id), index = Number(body?.index), row = run.candidates[index];
    if (!row || row.status !== 'complete') throw fail(400, 'Choose a finished voice to keep.');
    const bytes = await readFile(join(folder(run.id), `${index + 1}.wav`)).catch(() => null);
    if (!bytes || bytes.length < 1000 || bytes.length > 16 * 1024 ** 2) throw fail(409, 'This voice can no longer be used.');
    await replaceCharacterVoice({ voiceRoot, characterId: run.characterId, bytes, ext: 'wav', recycle: recycleVoice, keepWords: () => characterAssets(run.characterId, { voice: { text: run.line } }) });
    run.kept = { index, at: now() }; await save(run);
    return clone(run);
  }

  // The character goes back to having no voice of their own: the kept file and the note of its line. Auditions are untouched.
  async function removeOwn(characterId) {
    let gone = 0;
    for (const kind of AUDIO_EXTS) { const path = join(voiceRoot, `${characterId}.${kind}`); if ((await stat(path).catch(() => null))?.isFile()) { await rm(path, { force: true }); gone += 1; } }
    const saved = await characterAssets(characterId, { voice: null });
    return { characterId, name: saved?.name || '', removed: true, filesRemoved: gone };
  }

  async function dismiss(id) {
    const run = await read(id);
    if (ACTIVE.has(run.status)) throw fail(409, 'Stop this audition before setting its candidates aside.');
    run.dismissed = now(); await save(run);
    const gone = await sweep(run);
    return { id: run.id, characterId: run.characterId, dismissed: true, filesRemoved: gone };
  }

  async function list(query) {
    const characterId = typeof query?.get === 'function' ? query.get('characterId') : query?.characterId;
    const rows = [];
    for (const name of await readdir(runsRoot).catch(() => [])) { if (!name.endsWith('.json')) continue; const run = await read(name.slice(0, -5)).catch(() => null); if (run && !run.dismissed && (!characterId || run.characterId === characterId)) rows.push(run); }
    return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 20);
  }

  async function file(id, index, kind) {
    const run = await read(id), row = run.candidates[index];
    if (!row || row.status !== 'complete') throw fail(404, 'This voice is not ready.');
    const path = join(folder(run.id), `${index + 1}.${kind === 'video' ? 'mp4' : 'wav'}`);
    if (!(await stat(path).catch(() => null))?.isFile()) throw fail(404, 'This voice is no longer available.');
    return { handle: await open(path, 'r'), mime: kind === 'video' ? 'video/mp4' : 'audio/wav' };
  }

  async function ownVoice(characterId) {
    for (const kind of AUDIO_EXTS) { const path = join(voiceRoot, `${characterId}.${kind}`); if ((await stat(path).catch(() => null))?.isFile()) return { handle: await open(path, 'r'), mime: kind === 'mp3' ? 'audio/mpeg' : `audio/${kind}` }; }
    throw fail(404, 'This character has no voice of their own yet.');
  }

  return {
    characters, directions, start, cancel, keep, dismiss, removeOwn, list, read,
    busy: () => Boolean(active) || queue.length > 0,
    activityJobs: () => [],
    async close() { closed = true; queue.length = 0; active?.controller.abort(); },
    async handle({ method, path, query, body = {} }) {
      if (path !== PREFIX && !path.startsWith(PREFIX + '/')) return null;
      if (path === PREFIX + '/characters' && method === 'GET') return { data: { items: await characters() } };
      if (path === PREFIX + '/directions' && method === 'POST') return { data: await directions(body) };
      if (path === PREFIX + '/auditions' && method === 'GET') return { data: { items: await list(query) } };
      if (path === PREFIX + '/auditions' && method === 'POST') return { status: 202, data: await start(body) };
      let match = path.match(/^\/api\/voice-character\/characters\/([A-Za-z0-9_-]{1,120})\/voice$/);
      if (match && method === 'GET') return { file: await ownVoice(match[1]) };
      if (match && method === 'DELETE') return { data: await removeOwn(match[1]) };
      match = path.match(/^\/api\/voice-character\/auditions\/([A-Za-z0-9_-]{1,120})(?:\/(cancel|keep|dismiss)|\/candidates\/([0-2])\/(video|voice))?$/);
      if (!match) return null;
      if (!match[2] && !match[3] && method === 'GET') return { data: await read(match[1]) };
      if (match[2] === 'cancel' && method === 'POST') return { data: await cancel(match[1]) };
      if (match[2] === 'keep' && method === 'POST') return { data: await keep(match[1], body) };
      if (match[2] === 'dismiss' && method === 'POST') return { data: await dismiss(match[1]) };
      if (match[3] && method === 'GET') return { file: await file(match[1], Number(match[3]), match[4]) };
      return null;
    },
  };
}
