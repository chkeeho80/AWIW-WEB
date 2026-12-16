import { randomUUID } from 'node:crypto';
import { waitForJob } from './job-wait.mjs';
import { reviewVideo } from './reminique-video.mjs';
import { reviewMusic } from './reminique-music-review.mjs';
import { reviewVoice } from './reminique-voice.mjs';
import { reviewSfx } from './reminique-sfx.mjs';
import { VOICE_TTS_LANGUAGES } from './voice-runtime.mjs';
import { normalizeVoiceRequest } from './voice-request.mjs';

// Home's one-shot making for everything that is not a still picture: a video,
// a song, a sound effect or a spoken line. Each kind uses the app's existing
// engine (Comfy video and music, the Voice runtime); the job downloads what the
// chosen model is missing, makes the result in the background and saves it as
// an asset, so it is kept even when nobody watches Home when it lands.
// A song with lyrics then has its lyrics placed on the recording with the
// app's local lyric aligner (the one music videos use), so Home can light each
// word as it is sung; when that cannot be done the plain lyrics are kept.
export const HOME_MEDIA_MODELS = Object.freeze({
  video: Object.freeze([
    Object.freeze({ id: 'minimax-h3', bundleId: 'minimax-h3', name: 'MiniMax H3', strengths: 'The best looking video with sound: people, motion, camera moves, 5-15 seconds.' }),
    Object.freeze({ id: 'ltx23', bundleId: 'ltx23', name: 'LTX 2.3', strengths: 'Faster, smaller video with sound; simpler scenes.' }),
  ]),
  music: Object.freeze([
    Object.freeze({ id: 'yue2', bundleId: 'yue2', name: 'YuE2', strengths: 'Songs with sung lyrics, any language, full song structure.' }),
    Object.freeze({ id: 'ace-step-1.5', bundleId: 'ace-step-1.5', name: 'ACE-Step 1.5', strengths: 'Fast; instrumentals, background music and loops, or short songs.' }),
  ]),
  sfx: Object.freeze([
    Object.freeze({ id: 'stable-audio-3-sfx', bundleId: 'stable-audio-3-small-sfx', name: 'Stable Audio 3', strengths: 'Sound effects: foley, ambience, impacts, nature, machines, UI sounds.' }),
  ]),
  voice: Object.freeze([
    Object.freeze({ id: 'qwen3-tts-custom-voice', bundleId: 'qwen3-tts-custom-voice', name: 'Qwen3-TTS', strengths: 'Natural speech in Korean, English, Japanese, Chinese and more, with a chosen voice and delivery.' }),
  ]),
});
export const HOME_MEDIA_KINDS = Object.freeze(Object.keys(HOME_MEDIA_MODELS));
export const HOME_VOICES = Object.freeze([
  { id: 'sohee', gender: 'female', language: 'Korean' }, { id: 'ryan', gender: 'male', language: 'English' }, { id: 'aiden', gender: 'male', language: 'English' },
  { id: 'ono_anna', gender: 'female', language: 'Japanese' }, { id: 'vivian', gender: 'female', language: 'Chinese' }, { id: 'serena', gender: 'female', language: 'Chinese' },
  { id: 'eric', gender: 'male', language: 'Chinese' }, { id: 'dylan', gender: 'male', language: 'Chinese' }, { id: 'uncle_fu', gender: 'male', language: 'Chinese' },
]);
const ACTIVE = ['downloading', 'preparing', 'generating', 'saving', 'aligning'];
const DONE = ['complete', 'failed', 'canceled', 'cancelled', 'interrupted', 'error', 'unknown'];
const fail = (statusCode, message, code) => Object.assign(new Error(message), { statusCode, code });
const owned = status => status === 'verified' || status === 'present';
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const fileUrl = assetId => '/api/gallery/images/' + encodeURIComponent(assetId) + '/file';

// Video sizes per shape that each recipe accepts (multiples of 32, within the
// recipe's pixel limit), and frame counts on each recipe's legal grid.
const VIDEO_SIZE = { 'minimax-h3': { landscape: [1344, 768], portrait: [768, 1344], square: [992, 992] }, ltx23: { landscape: [640, 384], portrait: [384, 640], square: [512, 512] } };
function videoTiming(recipe, seconds, audio) {
  const limits=recipe.limits || {};
  const rate=(audio && limits.fpsWithAudio) || limits.fps || {};
  const fps=clamp(recipe.defaults?.fps || 24,rate.min || 1,rate.max || 60);
  const grid=(audio && limits.framesWithAudio) || limits.frames || {};
  const step=grid.step || 1, offset=grid.offset || 0;
  const wanted=seconds*fps;
  const nearest=Math.round((wanted-offset)/step)*step+offset;
  const frames=clamp(nearest,grid.min || 1,grid.max || Infinity);
  if (Math.abs(frames-wanted)>Math.max(1,step/2))
    throw fail(400,'This model cannot make a clip of that length. Choose another length or video model.','video-duration');
  return {frames,fps};
}

// YuE2 sings about one lyric line every 9 seconds after an intro of 15-20
// seconds (measured on a 120 s Home song that cut off mid-chorus because its
// lyrics needed more time). Lyric alignment works up to 180 seconds.
export const SUNG_SECONDS = Object.freeze({ intro: 20, perLine: 9, max: 180 });
export const sungSeconds = lines => SUNG_SECONDS.intro + SUNG_SECONDS.perLine * lines;
export const musicBpmPattern=/(?<![\d.])(\d+(?:\.\d+)?)\s*bpm\b|\bbpm\s*[:=]?\s*(\d+(?:\.\d+)?)(?![\d.])/gi;
function musicStyle(prompt,bpm) {
  if (!bpm) return prompt;
  const hits=[...prompt.matchAll(musicBpmPattern)];
  if (!hits.length) return bpm+' BPM, '+prompt;
  // An edited numeric control also updates YuE2's text-only tempo cue.
  return prompt.replace(musicBpmPattern,(raw,left,right)=>Number(left||right)===bpm?raw:bpm+' BPM');
}
// The lyrics without their last sections, for a song that ended before them.
function lyricsWithoutLastSections(text, drop) {
  const blocks = []; let current = null;
  for (const raw of String(text).split(/\r?\n/u)) {
    const value = raw.trim(); if (!value) continue;
    if (/^\[[^\]]{1,40}\]$/u.test(value) || !current) { current = []; blocks.push(current); }
    current.push(value);
  }
  return blocks.length - drop < 1 ? '' : blocks.slice(0, blocks.length - drop).map(block => block.join('\n')).join('\n\n');
}
// Lyric lines with the section each one is sung in ([Verse], [Chorus] ...).
export function plainLyricLines(text = '') {
  const lines = []; let section = '';
  for (const raw of String(text).split(/\r?\n/u)) {
    const value = raw.trim(); if (!value) continue;
    const tag = /^\[([^\]]{1,40})\]$/u.exec(value);
    if (tag) { section = tag[1].trim().toUpperCase(); continue; }
    lines.push({ text: value, section });
  }
  return lines;
}

export function createHomeMedia({ environment, modelHub, comfyRequest, voiceRequest, resolveVideo, resolveAudio, lyrics = null, audioDuration = null, sleep = ms => new Promise(done => setTimeout(done, ms)) }) {
  let job = null;
  const model = (kind, id) => (HOME_MEDIA_MODELS[kind] || []).find(item => item.id === id) || null;
  const seed = () => Math.floor(Math.random() * 2 ** 31);

  async function voiceCatalog() { return voiceRequest('GET', '/api/voice/catalog'); }
  // Which models this PC already has, per kind.
  async function models() {
    const env = environment();
    const voices = await voiceCatalog().catch(() => null);
    const out = {};
    for (const [kind, list] of Object.entries(HOME_MEDIA_MODELS)) {
      out[kind] = await Promise.all(list.map(async item => {
        const card = { id: item.id, name: item.name, strengths: item.strengths };
        if (kind === 'voice') { const tts = voices?.ttsModels?.find(row => row.id === item.id || row.modelId === item.id); return { ...card, owned: tts ? Boolean(tts.ready) : null }; }
        if (!env) return { ...card, owned: null };
        try {
          const bundle = await modelHub.getBundle({ environmentId: env.id, bundleId: item.bundleId });
          return { ...card, owned: !(bundle.components || []).some(component => component.required !== false && !owned(component.availabilityStatus)) };
        } catch { return { ...card, owned: null }; }
      }));
    }
    return out;
  }

  function view() {
    if (!job) return null;
    const { controller, ...visible } = job;
    return structuredClone(visible);
  }
  const stopped = current => { if (current.controller.signal.aborted) throw fail(409, 'Home stopped making it.', 'stopped'); };

  async function downloadBundle(current, environmentId, bundleId) {
    const bundle = await modelHub.getBundle({ environmentId, bundleId });
    const files = (bundle.components || []).filter(component => component.required !== false && !owned(component.availabilityStatus))
      .map(component => ({ componentId: component.id, variantId: component.defaultVariantId }));
    if (!files.length) return;
    current.status = 'downloading';
    const review = await modelHub.reviewDownload({ environmentId, bundleId: bundle.id, files });
    const started = await modelHub.startDownload({ reviewId: review.reviewId });
    current.download = { jobId: started.id, completedBytes: 0, totalBytes: Number(review.downloadSize || 0) };
    for (;;) {
      stopped(current);
      const hub = (modelHub.listJobs({ environmentId }) || []).find(item => item.id === started.id);
      if (hub) current.download = { jobId: hub.id, completedBytes: Number(hub.completedBytes || 0), totalBytes: Number(hub.totalBytes || current.download.totalBytes), currentFile: hub.currentFile || null };
      if (hub?.status === 'complete') return;
      if (!hub || ['failed', 'canceled', 'interrupted'].includes(hub.status)) throw fail(502, typeof hub?.error === 'string' ? hub.error : hub?.error?.message || 'The model download did not finish.', 'download-failed');
      await sleep(1500);
    }
  }

  // The speech runtime needs its model files and its own Python runtime.
  async function readyVoice(current) {
    let tts = (await voiceCatalog()).ttsModels?.find(row => row.id === current.model);
    if (!tts) throw fail(409, 'The speech model is not offered on this PC.', 'no-model');
    if (tts.ready) return;
    if (!tts.modelReady && tts.environmentId) await downloadBundle(current, tts.environmentId, model('voice', current.model).bundleId);
    tts = (await voiceCatalog()).ttsModels?.find(row => row.id === current.model);
    if (tts?.ready) return;
    if (!tts?.runtimeReady) {
      current.status = 'preparing';
      await voiceRequest('POST', '/api/voice/setup', { kind: 'tts', modelId: current.model });
      for (;;) {
        stopped(current);
        const setup = (await voiceRequest('GET', '/api/voice/setup')).setup;
        if (!setup || ['complete', 'ready', 'idle'].includes(setup.status)) break;
        if (['failed', 'error'].includes(setup.status)) throw fail(502, setup.error?.message || setup.message || 'The speech runtime was not prepared.', 'setup-failed');
        await sleep(2000);
      }
    }
    tts = (await voiceCatalog()).ttsModels?.find(row => row.id === current.model);
    if (!tts?.ready) throw fail(409, tts?.reason || 'The speech model is not ready yet.', 'not-ready');
  }

  // Comfy video and music share the job shape: start, poll until the outputs
  // are final, then register the first output as an asset.
  async function makeComfy(current, area, settings) {
    const env = current.environmentId, base = `/api/comfy/environments/${encodeURIComponent(env)}/${area}`;
    current.status = 'generating';
    const started = await comfyRequest('POST', `${base}/generate`, { settings });
    const promptId = started?.prompt_id || started?.job?.promptId;
    if (!promptId) throw fail(502, 'The engine did not accept the request.', 'generate-failed');
    current.promptId = promptId;
    const state = await waitForJob({ signal: current.controller.signal, intervalMs: 1500, sleep: ms => sleep(ms),
      done: job => job.status === 'complete' ? job.outputsFinalized !== false : DONE.includes(job.status),
      stopped: () => fail(409, 'Home stopped making it.', 'stopped'),
      cancel: () => comfyRequest('POST', `/api/comfy/environments/${encodeURIComponent(env)}/cancel`, { promptId }),
      read: async () => {
        const job = await comfyRequest('GET', `${base}/jobs/${encodeURIComponent(promptId)}`);
        if (job.progress) current.progress = { percent: job.progress.percent ?? null, stage: job.stage?.id || null };
        return job;
      } });
    if (state.status !== 'complete') throw fail(502, state.error?.message || 'The engine did not finish.', 'generate-failed');
    const file = (state.files || []).find(item => item?.type === 'output') || state.files?.[0];
    if (!file) throw fail(502, 'The engine finished without a file.', 'generate-failed');
    current.status = 'saving';
    const receipt = state.assetRegistrations?.[file.index];
    const saved = receipt?.status === 'complete' && receipt.assetId ? receipt
      : await comfyRequest('POST', `${base}/jobs/${encodeURIComponent(promptId)}/asset`, { fileIndex: file.index });
    if (!saved?.assetId) throw fail(502, 'The result was made but not saved to Assets.', 'save-failed');
    return { assetId: saved.assetId, url: fileUrl(saved.assetId), previewUrl: file.url || null };
  }

  async function makeVoice(current,record) {
    current.status = 'generating';
    const settings = { modelId: current.model, text: current.prompt, language: current.language || 'Auto', voice: current.voice || 'sohee', seed: seed(),
      ...(current.instruction ? { instruction: current.instruction } : {}) };
    let run = (await voiceRequest('POST', '/api/voice/runs', { kind: 'tts', settings })).run;
    current.runId = run.id;
    const runId = run.id;
    run = await waitForJob({ signal: current.controller.signal, intervalMs: 1000, sleep: ms => sleep(ms), done: job => DONE.includes(job.status),
      stopped: () => fail(409, 'Home stopped making it.', 'stopped'), cancel: () => voiceRequest('POST', `/api/voice/runs/${runId}/cancel`),
      read: async () => {
        const job = (await voiceRequest('GET', `/api/voice/runs/${runId}`)).run;
        if (typeof job.progress === 'number') current.progress = { percent: Math.round(job.progress * 100), stage: job.phase || null };
        return job;
      } });
    if (run.status !== 'complete') throw fail(502, run.error?.message || run.error || 'The voice did not finish.', 'generate-failed');
    current.status = 'saving';
    const saved = await voiceRequest('POST', `/api/voice/runs/${run.id}/save`, { name: current.name });
    const assetId = saved?.asset?.assetId;
    if (!assetId) throw fail(502, 'The voice was made but not saved to Assets.', 'save-failed');
    if (resolveAudio) {
      current.review=await reviewVoice(resolveAudio,assetId,current,run);
      if (!current.controller.signal.aborted) record?.(assetId,current.review);
    }
    return { assetId, url: fileUrl(assetId) };
  }

  async function makeVideo(current,record) {
    const catalog = await comfyRequest('GET', `/api/comfy/environments/${encodeURIComponent(current.environmentId)}/video/catalog`);
    const recipe = catalog.recipes?.find(item => item.id === current.model);
    if (!recipe) throw fail(409, 'This video model is not offered on this PC.', 'no-model');
    const {generateAudio}=current;
    if (generateAudio && (recipe.audioSupport?.available===false || recipe.audio===false))
      throw fail(409,'Audio output is unavailable for this video model.','video-audio');
    const [width,height]=VIDEO_SIZE[current.model][current.shape];
    const settings={ ...recipe.defaults, recipeId:recipe.id, mode:'text', prompt:current.prompt, width,height,
      ...videoTiming(recipe,current.seconds,generateAudio),seed:seed(),generateAudio,output:{...(recipe.defaults?.output || {}),format:'mp4'} };
    const result=await makeComfy(current,'video',settings);
    if (resolveVideo) {
      current.review=await reviewVideo(resolveVideo,result.assetId,current,settings,AbortSignal.timeout(5000),record?.palette?.());
      if (!current.controller.signal.aborted) record?.(result.assetId,current.review);
    }
    return result;
  }
  async function makeMusic(current) {
    const {model,bpm,prompt,seconds}=current;
    const style=musicStyle(prompt,bpm);
    return makeComfy(current,'music',{recipeId:model,style,lyrics:current.lyrics,
      ...(model==='ace-step-1.5' && bpm?{bpm}:{}),maxDuration:seconds,seed:seed()});
  }
  // Each sung line gets its time, and each word in it the time it is sung.
  // When the song ended before its last sections were sung, the aligner
  // cannot place those lines; it is tried again without the last section,
  // then up to three, so the lines that were sung still get their times.
  async function timeLyrics(current, assetId) {
    const text = current.lyrics.trim(), plain = plainLyricLines(text);
    if (!lyrics || !audioDuration) return { text, lines: plain, timed: false };
    current.status = 'aligning';
    let note = '';
    try {
      const duration = await audioDuration(assetId);
      for (let drop = 0; drop <= 3; drop++) {
        const sung = drop ? lyricsWithoutLastSections(text, drop) : text;
        if (!sung) break;
        stopped(current);
        try {
          const aligned = await lyrics.align({ assetId, duration, text: sung, signal: current.controller.signal });
          const lines = aligned.lines.map(line => ({ text: line.text, section: aligned.sections?.[line.section]?.label || '', start: line.start, end: line.end, words: [] }));
          for (const word of aligned.words || []) {
            const middle = (word.start + word.end) / 2;
            const line = lines.find(row => middle >= row.start - .05 && middle <= row.end + .05) || lines.findLast(row => row.start <= middle) || lines[0];
            line?.words.push({ text: word.text, start: word.start, end: word.end });
          }
          return { text, lines, timed: true, duration, ...(drop ? { unsung: plain.slice(lines.length) } : {}) };
        } catch (error) {
          note = String(error?.message || '').slice(0, 300);
          if (error?.code === 'music-video-alignment-not-ready' || current.controller.signal.aborted) break;
        }
      }
    } catch (error) { note = String(error?.message || '').slice(0, 300); }
    return { text, lines: plain, timed: false, note };
  }
  const makeSfx = current => makeComfy(current, 'music', { recipeId: current.model, style: current.prompt, maxDuration: current.seconds, seed: seed() });

  async function create({ kind, model: id, prompt, lyrics = '', shape = 'landscape', seconds, bpm, generateAudio=true, voice, language, instruction, name = 'Home' } = {}, claimMedia) {
    if (!HOME_MEDIA_KINDS.includes(kind)) throw fail(400, 'Choose video, music, sfx or voice.', 'invalid-kind');
    const chosen = model(kind, id) || HOME_MEDIA_MODELS[kind][0];
    if(kind==='sfx'){
      if (id!==undefined && id!==chosen.id) throw fail(400,'Choose an available sound effect model.','sfx-model');
      if (seconds!=null && !(Number.isFinite(seconds) && seconds>=1 && seconds<=30))
        throw fail(400,'Choose 1–30 seconds for sound effects.','sfx-duration');
      if (typeof prompt==='string' && prompt.includes('\0')) throw fail(400,'Check the sound description.','invalid-prompt');
    }
    if(kind==='voice'){
      if (voice!==undefined && !HOME_VOICES.some(item=>item.id===voice)) throw fail(400,'Choose a Home speaker.','invalid-voice');
      if (language!==undefined && !VOICE_TTS_LANGUAGES.includes(language)) throw fail(400,'Choose a supported speech language.','invalid-language');
      // Validate final user edits before any setup or download can start.
      normalizeVoiceRequest({kind:'tts',settings:{modelId:chosen.id,text:prompt,voice,language,instruction}});
    }
    if (kind==='music') {
      if (bpm!==undefined && (!Number.isInteger(bpm) || bpm<10 || bpm>300))
        throw fail(400,'Choose a tempo from 10 to 300 BPM.','music-tempo');
      if (seconds!=null && !(Number(seconds)>=10 && Number(seconds)<=240))
        throw fail(400,'Choose 10 to 240 seconds for music.','music-duration');
      if (typeof lyrics!=='string' || lyrics.length>8000) throw fail(400,'Check the song lyrics.','music-lyrics');
    }
    if (kind==='video') {
      if (typeof generateAudio!=='boolean') throw fail(400,'Choose whether to include audio.','video-audio');
      if (seconds!=null && !(Number(seconds)>=(chosen.id==='minimax-h3'?5:3) && Number(seconds)<=15))
        throw fail(400,'Choose 5–15 seconds for MiniMax H3 or 3–15 seconds for LTX 2.3.','video-duration');
    }
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > (kind === 'voice' ? 3000 : 4000)) throw fail(400, 'Describe what to make.', 'invalid-prompt');
    if (job && ACTIVE.includes(job.status)) throw fail(409, 'Home is already making something.', 'busy');
    const env = environment();
    if (kind !== 'voice' && !env) throw fail(409, 'The engine is not ready yet.', 'no-engine');
    const range = { video: [3, 15, 6], music: [10, 240, kind === 'music' && chosen.id === 'yue2' ? 150 : 90], sfx: [1, 30, 6], voice: [1, 60, 0] }[kind];
    // Budget the default for the lyrics, preserving a length already confirmed in Home.
    const sungLines = kind === 'music' && chosen.id === 'yue2' ? plainLyricLines(lyrics).length : 0;
    if (sungLines && seconds==null) seconds = Math.min(SUNG_SECONDS.max, Math.max(range[2], sungSeconds(sungLines)));
    const current = job = { id: randomUUID(), kind, model: chosen.id, environmentId: env?.id || null, prompt: prompt.trim(), lyrics: String(lyrics || '').slice(0, 8000),
      ...(kind==='video'?{generateAudio}:{}),
      ...(kind==='music'?{bpm}:{}),
      shape: ['landscape', 'portrait', 'square'].includes(shape) ? shape : 'landscape', seconds: clamp(Number(seconds) || range[2], range[0], range[1]),
      voice: HOME_VOICES.some(item => item.id === voice) ? voice : 'sohee', language: typeof language === 'string' ? language.slice(0, 40) : 'Auto',
      instruction: typeof instruction === 'string' ? instruction.trim().slice(0, 500) : '', name: String(name).slice(0, 80) || 'Home',
      status: 'downloading', startedAt: new Date().toISOString(), controller: new AbortController() };
    const record=claimMedia?.(current);
    (async () => {
      try {
        if (kind === 'voice') await readyVoice(current); else await downloadBundle(current, current.environmentId, chosen.bundleId);
        stopped(current);
        current.result = { kind, ...(await ({ video: makeVideo, music: makeMusic, sfx: makeSfx, voice: makeVoice })[kind](current,record)) };
        if (kind === 'music' && current.lyrics.trim()) current.result.lyrics = await timeLyrics(current, current.result.assetId);
        if ((kind==='music'||kind==='sfx') && resolveAudio) {
          current.status='saving';
          const review=kind==='sfx'?reviewSfx:reviewMusic;
          current.review=await review(resolveAudio,current.result.assetId,current,AbortSignal.timeout(8000));
          if (!current.controller.signal.aborted) record?.(current.result.assetId,current.review);
        }
        current.status = 'complete';
      } catch (error) { current.status = error.code === 'stopped' ? 'stopped' : 'failed'; current.error = error.message; }
      finally { current.finishedAt = new Date().toISOString(); }
    })();
    return view();
  }
  function stop() { if (job && ACTIVE.includes(job.status)) job.controller.abort(); return view(); }
  return { models, create, stop, job: view };
}
