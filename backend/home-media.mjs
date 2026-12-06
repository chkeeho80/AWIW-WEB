import { randomUUID } from 'node:crypto';

// Home's one-shot making for everything that is not a still picture: a video,
// a song, a sound effect or a spoken line. Each kind uses the app's existing
// engine (Comfy video and music, the Voice runtime); the job downloads what the
// chosen model is missing, makes the result in the background and saves it as
// an asset, so it is kept even when nobody watches Home when it lands.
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
const ACTIVE = ['downloading', 'preparing', 'generating', 'saving'];
const DONE = ['complete', 'failed', 'canceled', 'cancelled', 'interrupted', 'error', 'unknown'];
const fail = (statusCode, message, code) => Object.assign(new Error(message), { statusCode, code });
const owned = status => status === 'verified' || status === 'present';
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const fileUrl = assetId => '/api/gallery/images/' + encodeURIComponent(assetId) + '/file';

// Video sizes per shape that each recipe accepts (multiples of 32, within the
// recipe's pixel limit), and frame counts on each recipe's legal grid.
const VIDEO_SIZE = { 'minimax-h3': { landscape: [1344, 768], portrait: [768, 1344], square: [992, 992] }, ltx23: { landscape: [640, 384], portrait: [384, 640], square: [512, 512] } };
function videoFrames(recipe, seconds, fps) {
  const frames = recipe?.limits?.frames || {}, step = frames.step || 1, offset = frames.offset || 0;
  const wanted = Math.round(seconds * fps), n = Math.max(0, Math.round((wanted - offset) / step));
  return clamp(n * step + offset, frames.min || 1, frames.max || wanted);
}

export function createHomeMedia({ environment, modelHub, comfyRequest, voiceRequest, sleep = ms => new Promise(done => setTimeout(done, ms)) }) {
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
    let state = started.job || {};
    for (;;) {
      if (current.controller.signal.aborted) {
        await comfyRequest('POST', `/api/comfy/environments/${encodeURIComponent(env)}/cancel`, { promptId }).catch(() => {});
        throw fail(409, 'Home stopped making it.', 'stopped');
      }
      state = await comfyRequest('GET', `${base}/jobs/${encodeURIComponent(promptId)}`);
      if (state.progress) current.progress = { percent: state.progress.percent ?? null, stage: state.stage?.id || null };
      if (state.status === 'complete' && state.outputsFinalized !== false) break;
      if (DONE.includes(state.status) && state.status !== 'complete') throw fail(502, state.error?.message || 'The engine did not finish.', 'generate-failed');
      await sleep(1500);
    }
    const file = (state.files || []).find(item => item?.type === 'output') || state.files?.[0];
    if (!file) throw fail(502, 'The engine finished without a file.', 'generate-failed');
    current.status = 'saving';
    const receipt = state.assetRegistrations?.[file.index];
    const saved = receipt?.status === 'complete' && receipt.assetId ? receipt
      : await comfyRequest('POST', `${base}/jobs/${encodeURIComponent(promptId)}/asset`, { fileIndex: file.index });
    if (!saved?.assetId) throw fail(502, 'The result was made but not saved to Assets.', 'save-failed');
    return { assetId: saved.assetId, url: fileUrl(saved.assetId), previewUrl: file.url || null };
  }

  async function makeVoice(current) {
    current.status = 'generating';
    const settings = { modelId: current.model, text: current.prompt, language: current.language || 'Auto', voice: current.voice || 'sohee', seed: seed(),
      ...(current.instruction ? { instruction: current.instruction } : {}) };
    let run = (await voiceRequest('POST', '/api/voice/runs', { kind: 'tts', settings })).run;
    current.runId = run.id;
    for (;;) {
      if (current.controller.signal.aborted) { await voiceRequest('POST', `/api/voice/runs/${run.id}/cancel`).catch(() => {}); throw fail(409, 'Home stopped making it.', 'stopped'); }
      run = (await voiceRequest('GET', `/api/voice/runs/${run.id}`)).run;
      if (typeof run.progress === 'number') current.progress = { percent: Math.round(run.progress * 100), stage: run.phase || null };
      if (run.status === 'complete') break;
      if (DONE.includes(run.status)) throw fail(502, run.error?.message || run.error || 'The voice did not finish.', 'generate-failed');
      await sleep(1000);
    }
    current.status = 'saving';
    const saved = await voiceRequest('POST', `/api/voice/runs/${run.id}/save`, { name: current.name });
    const assetId = saved?.asset?.assetId;
    if (!assetId) throw fail(502, 'The voice was made but not saved to Assets.', 'save-failed');
    return { assetId, url: fileUrl(assetId) };
  }

  async function makeVideo(current) {
    const catalog = await comfyRequest('GET', `/api/comfy/environments/${encodeURIComponent(current.environmentId)}/video/catalog`);
    const recipe = catalog.recipes?.find(item => item.id === current.model);
    if (!recipe) throw fail(409, 'This video model is not offered on this PC.', 'no-model');
    const fps = recipe.defaults?.fps || 24, [width, height] = VIDEO_SIZE[current.model][current.shape] || VIDEO_SIZE[current.model].landscape;
    return makeComfy(current, 'video', { ...recipe.defaults, recipeId: recipe.id, mode: 'text', prompt: current.prompt, width, height, fps,
      frames: videoFrames(recipe, current.seconds, fps), seed: seed(), generateAudio: true, output: { ...(recipe.defaults?.output || {}), format: 'mp4' } });
  }
  const makeMusic = current => makeComfy(current, 'music', { recipeId: current.model, style: current.prompt, lyrics: current.lyrics || '',
    maxDuration: current.seconds, seed: seed() });
  const makeSfx = current => makeComfy(current, 'music', { recipeId: 'stable-audio-3-sfx', style: current.prompt, maxDuration: current.seconds, seed: seed() });

  async function create({ kind, model: id, prompt, lyrics = '', shape = 'landscape', seconds, voice, language, instruction, name = 'Home' } = {}) {
    if (!HOME_MEDIA_KINDS.includes(kind)) throw fail(400, 'Choose video, music, sfx or voice.', 'invalid-kind');
    const chosen = model(kind, id) || HOME_MEDIA_MODELS[kind][0];
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > (kind === 'voice' ? 3000 : 4000)) throw fail(400, 'Describe what to make.', 'invalid-prompt');
    if (job && ACTIVE.includes(job.status)) throw fail(409, 'Home is already making something.', 'busy');
    const env = environment();
    if (kind !== 'voice' && !env) throw fail(409, 'The engine is not ready yet.', 'no-engine');
    const range = { video: [3, 15, 6], music: [10, 240, kind === 'music' && chosen.id === 'yue2' ? 150 : 90], sfx: [1, 30, 6], voice: [1, 60, 0] }[kind];
    const current = job = { id: randomUUID(), kind, model: chosen.id, environmentId: env?.id || null, prompt: prompt.trim(), lyrics: String(lyrics || '').slice(0, 8000),
      shape: ['landscape', 'portrait', 'square'].includes(shape) ? shape : 'landscape', seconds: clamp(Number(seconds) || range[2], range[0], range[1]),
      voice: HOME_VOICES.some(item => item.id === voice) ? voice : 'sohee', language: typeof language === 'string' ? language.slice(0, 40) : 'Auto',
      instruction: typeof instruction === 'string' ? instruction.trim().slice(0, 500) : '', name: String(name).slice(0, 80) || 'Home',
      status: 'downloading', startedAt: new Date().toISOString(), controller: new AbortController() };
    (async () => {
      try {
        if (kind === 'voice') await readyVoice(current); else await downloadBundle(current, current.environmentId, chosen.bundleId);
        stopped(current);
        current.result = { kind, ...(await ({ video: makeVideo, music: makeMusic, sfx: makeSfx, voice: makeVoice })[kind](current)) };
        current.status = 'complete';
      } catch (error) { current.status = error.code === 'stopped' ? 'stopped' : 'failed'; current.error = error.message; }
      finally { current.finishedAt = new Date().toISOString(); }
    })();
    return view();
  }
  function stop() { if (job && ACTIVE.includes(job.status)) job.controller.abort(); return view(); }
  return { models, create, stop, job: view };
}
