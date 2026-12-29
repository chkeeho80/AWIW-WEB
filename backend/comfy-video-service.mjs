import { randomInt } from 'node:crypto';
import { isObject as plain } from './plain-values.mjs';
import { normalizeVideoReferenceIds } from './comfy-video-reference-contract.mjs';
import { inspectVideoCatalog, compileVideoWorkflow, videoOutputPrefix } from './comfy-video-workflow.mjs';
import { imageOutputLocation } from './comfy-image-service.mjs';
import { preflightVideoOutput } from './comfy-video-output.mjs';
import { outputPrefixForThisWork } from './canvas-output-folder.mjs';
import { inspectLtxAudioModels } from './comfy-video-audio-models.mjs';
import { captureComfyExecutionBinding, withComfyExecutionBinding } from './comfy-execution-binding.mjs';
import { assertCurrentVideoSettings } from './comfy-video-retired.mjs';
import { videoDurationGuidance, videoResourceSnapshot } from './comfy-video-duration-guidance.mjs';
import { requireEngine } from './comfy-engine-state.mjs';
import { createPromptEnglish, sendInEnglish } from './prompt-english.mjs';
import { fail } from './app-error.mjs';

const modelRoles = { primary: 'diffusion_models', secondary: 'diffusion_models', textEncoder: 'text_encoders', projection: 'text_encoders', vae: 'vae', audioVae: 'vae', videoDecoder: 'vae' };
const selectedModels = settings => Object.entries(modelRoles).flatMap(([key, role]) => settings?.models?.[key] && (key !== 'audioVae' || settings.generateAudio || settings.referenceVideoSourceIds?.length || settings.referenceAudioSourceIds?.length || settings.guideAudioSourceId)
  && (key !== 'videoDecoder' || settings.decodingProfileId === 'lightvae-lite-int8') ? [{ role, name: settings.models[key] }] : []);
// Internal execution options, separate from user settings: HTTP callers cannot supply them.
function checkOptions(options) {
  if (options === undefined) return;
  if (!plain(options) || Object.keys(options).some(key => !['signal', 'jobReservation', 'assertExecutionAdmission'].includes(key))
    || options.signal !== undefined && !(options.signal instanceof AbortSignal)
    || options.jobReservation !== undefined && !plain(options.jobReservation)
    || options.assertExecutionAdmission !== undefined && typeof options.assertExecutionAdmission !== 'function') throw fail(400, 'Provide trusted video execution options.');
}
function assertActive(options) {
  if (options?.signal?.aborted) throw options.signal.reason ?? Object.assign(Error('Video preparation canceled.'), { name: 'AbortError' });
}
function installedModels(catalog) {
  const result = { diffusion_models: new Set(), text_encoders: new Set(), vae: new Set(), loras: new Set(catalog.options.loras || []) };
  for (const recipe of catalog.recipes) for (const [key, role] of Object.entries(modelRoles)) {
    const option = { textEncoder: 'textEncoders', projection: 'projections', vae: 'vaes', audioVae: 'audioVaes', videoDecoder: 'videoDecoders' }[key] || key;
    for (const name of recipe.models[option] || []) result[role].add(name);
  }
  return result;
}

// Recipe operations are independent of HTTP and share Comfy's owned execution
// lifecycle. Callers provide settings and opaque source IDs, never a raw graph.
export function createComfyVideoService({ videoModelName = async () => '', getEnvironment, request, readTogether = request, check, submit, listJobs, listDurationJobs, getJob, sources, storageInspector, assertModelNoticeAcknowledged, validateExecutionBinding, filterModelInputs, askAi = null }) {
  const pending = new Set(), preparing = new Map(); let closed = false, closing;
  function run(operation, preparingId = null) {
    if (closed) return Promise.reject(fail(503, 'Video generation is shutting down.'));
    if (preparingId !== null) preparing.set(preparingId, (preparing.get(preparingId) || 0) + 1);
    const promise = Promise.resolve().then(operation); pending.add(promise);
    const finish = () => {
      pending.delete(promise);
      if (preparingId !== null) {
        const remaining = preparing.get(preparingId) - 1;
        if (remaining > 0) preparing.set(preparingId, remaining); else preparing.delete(preparingId);
      }
    };
    promise.then(finish, finish); return promise;
  }
  async function inspect(environmentId, read = request) {
    const environment = getEnvironment(environmentId), connection = await check(environment);
    requireEngine(connection);
    let schemas = await read(environment, 'object_info');
    if (filterModelInputs) ({ schemas } = await filterModelInputs(environmentId, { schemas, purpose: 'video' }));
    return { environment, connection, schemas };
  }
  async function catalog(environmentId) {
    const { environment, connection, schemas } = await inspect(environmentId, readTogether);
    const value = inspectVideoCatalog({ schemas, connection });
    // Check the small initial selection, not every installed file. The storage
    // operation below resolves custom selections when a scene changes.
    const storage = await inspectStorage(environmentId, value.recipes.flatMap(recipe => selectedModels(recipe.defaults)));
    const durationGuidance=await guidance(environmentId,connection);
    return { ...value, storage, environment: connection, durationGuidance,options: { ...value.options, output: imageOutputLocation(environment, connection) } };
  }
  async function guidance(environmentId, inspectedConnection) {
    const environment=getEnvironment(environmentId),connection=inspectedConnection??await check(environment);
    let jobs=[];if(typeof listDurationJobs==='function'){try{jobs=await listDurationJobs(environmentId);}catch{/* A history read must not block installed model choices. */}}
    return videoDurationGuidance({environmentId,connection,jobs});
  }
  async function inspectStorage(environmentId, models) {
    const unique = [...new Map(models.map(item => [item.role + ':' + item.name, item])).values()];
    let issues = [];
    if (storageInspector) {
      try { return await storageInspector.inspect(environmentId, unique); }
      catch { issues = ['Storage information could not be checked. Model loading speed is unknown.']; }
    }
    return { models: unique.map(item => ({ ...item, path: null, mediaType: 'unknown', drive: null })), issues, checkedAt: new Date().toISOString() };
  }
  async function storage(environmentId, body) {
    if (!plain(body) || Object.keys(body).some(key => key !== 'models') || !Array.isArray(body.models) || body.models.length > 32) throw fail(400, 'Choose up to 32 installed model files to inspect.');
    const inspected = await inspect(environmentId), installed = installedModels(inspectVideoCatalog(inspected));
    const models = body.models.map(item => {
      if (!plain(item) || Object.keys(item).some(key => !['role', 'name'].includes(key)) || !Object.hasOwn(installed, item.role) || !installed[item.role].has(item.name)) throw fail(400, 'Storage can only be inspected for installed video model files.');
      return { role: item.role, name: item.name };
    });
    return inspectStorage(environmentId, models);
  }
  async function validatePreparedAudio(environmentId, prepared) {
    if (prepared.recipeId !== 'ltx23' || !prepared.settings.generateAudio) return;
    const models = await inspectStorage(environmentId, [{ role: 'diffusion_models', name: prepared.settings.models.primary }, { role: 'vae', name: prepared.settings.models.audioVae }]);
    return inspectLtxAudioModels({
      primaryPath: models.models.find(item => item.role === 'diffusion_models' && item.name === prepared.settings.models.primary)?.path,
      audioVaePath: models.models.find(item => item.role === 'vae' && item.name === prepared.settings.models.audioVae)?.path,
    });
  }
  async function sourceInfo(environmentId, id, mediaType = 'image') {
    const info = await sources.get(environmentId, id);
    if ((info?.mediaType ?? 'image') !== mediaType) throw fail(400, `Choose a saved ${mediaType} source for this reference slot.`);
    return info ?? {};
  }
  async function mediaReferences(environmentId, settings) {
    const result = {};
    for (const [field, key, mediaType, extension] of [['referenceVideoSourceIds', 'referenceVideos', 'video', 'mp4'], ['referenceAudioSourceIds', 'referenceAudios', 'audio', 'wav']]) {
      result[key] = [];
      for (const [index, id] of (settings[field] ?? []).entries()) {
        const info = await sourceInfo(environmentId, id, mediaType);
        result[key].push({ file: `awiw_video_inputs/preflight-${mediaType}-${index}.${extension}`, duration: info.duration, hasAudio: info.hasAudio === true });
      }
    }
    return result;
  }
  // Internal admission check for automatic film materials. Placeholder inputs
  // validate the real native graph, never read/upload sources or create output.
  async function preflight(environmentId, body = {}, options) {
    checkOptions(options); assertActive(options);
    if (!plain(body) || !plain(body.settings ?? body)) throw fail(400, 'Provide Video generation settings.');
    if (body.requireGuideImage !== undefined && typeof body.requireGuideImage !== 'boolean') throw fail(400, 'Choose whether this video pipeline needs a guide image.');
    const binding = await captureComfyExecutionBinding(validateExecutionBinding, environmentId, body.executionBinding);
    const settings = structuredClone(body.settings ?? body);
    assertCurrentVideoSettings(settings);
    if (['minimax-h3', 'fasth3-omni'].includes(settings.recipeId) && assertModelNoticeAcknowledged) await assertModelNoticeAcknowledged('minimax-h3');
    const inspected = await inspect(environmentId);
    const mode = settings.mode ?? inspectVideoCatalog(inspected).recipes.find(recipe => recipe.id === settings.recipeId)?.defaults?.mode;
    const original = structuredClone(settings);
    if (settings.prompt === undefined || typeof settings.prompt === 'string' && !settings.prompt.trim()) settings.prompt = 'Video model and native conditioning preflight.';
    if (mode === 'reference' && (!settings.referenceSourceIds?.length && !settings.referenceVideoSourceIds?.length && !settings.referenceAudioSourceIds?.length)) settings.referenceSourceIds = ['awiw_preflight_reference'];
    if (mode === 'image' && !settings.sourceId) settings.sourceId = 'awiw_preflight_start';
    if (body.requireGuideImage === true && settings.guideSourceId === undefined) settings.guideSourceId = 'awiw_preflight_guide';
    assertActive(options);
    if (mode === 'reference') Object.assign(settings, normalizeVideoReferenceIds(settings, true));
    const references = mode === 'reference' ? await mediaReferences(environmentId, settings) : {};
    const prepared = compileVideoWorkflow({ settings, schemas: inspected.schemas, ...references,
      ...(mode === 'image' ? { sourceImage: 'awiw_video_inputs/preflight-start.png' } : {}),
      ...(settings.lastSourceId ? { lastSourceImage: 'awiw_video_inputs/preflight-ending.png' } : {}),
      ...(Array.isArray(settings.referenceSourceIds) ? { referenceImages: settings.referenceSourceIds.map((_, index) => `awiw_video_inputs/preflight-reference-${index}.png`) } : {}),
      ...(settings.guideSourceId !== undefined ? { guideImage: 'awiw_video_inputs/preflight-guide.png' } : {}),
      ...(settings.guideAudioSourceId !== undefined ? { guideAudio: 'awiw_video_inputs/preflight-guide-audio.wav' } : {}),
    });
    const audioValidation = await validatePreparedAudio(environmentId, prepared);
    await captureComfyExecutionBinding(validateExecutionBinding, environmentId, binding);
    assertActive(options);
    const admitted = { ...prepared.settings, prompt: original.prompt ?? '' };
    if (mode === 'reference') for (const field of ['referenceSourceIds', ...(settings.recipeId === 'fasth3-omni' ? ['referenceVideoSourceIds', 'referenceAudioSourceIds'] : [])]) admitted[field] = [...(original[field] ?? [])];
    for (const key of ['sourceId', 'guideSourceId', 'guideAudioSourceId']) {
      if (Object.hasOwn(original, key)) admitted[key] = original[key];
      else delete admitted[key];
    }
    return withComfyExecutionBinding({ recipeId: prepared.recipeId, settings: admitted, durationSeconds: prepared.durationSeconds,
      ...(audioValidation ? { audioValidation } : {}) }, binding);
  }
  async function prepare(environmentId, body = {}, options) {
    checkOptions(options); assertActive(options);
    const started = performance.now();
    if (!plain(body) || !plain(body.settings ?? body)) throw fail(400, 'Provide Video generation settings.');
    const binding = await captureComfyExecutionBinding(validateExecutionBinding, environmentId, body.executionBinding);
    const now = new Date(), settings = structuredClone(body.settings ?? body);
    assertCurrentVideoSettings(settings);
    if (['minimax-h3', 'fasth3-omni'].includes(settings.recipeId) && assertModelNoticeAcknowledged) await assertModelNoticeAcknowledged('minimax-h3');
    const inspected = await inspect(environmentId);
    const catalogMs = performance.now() - started;
    let sourceImage, lastSourceImage, referenceImages, guideImage, guideAudio, referenceVideos = [], referenceAudios = [];
    const mode = settings.mode ?? inspectVideoCatalog(inspected).recipes.find(recipe => recipe.id === settings.recipeId)?.defaults?.mode;
    if (mode === 'reference') normalizeVideoReferenceIds(settings, true);
    if (mode === 'image') {
      if (typeof settings.sourceId !== 'string' || !settings.sourceId) throw fail(400, 'Choose a starting image before generating video.');
      await sourceInfo(environmentId, settings.sourceId);
      // Validate everything before creating an input in the connected ComfyUI.
      sourceImage = 'awiw_video_inputs/source.png';
      if (settings.lastSourceId) {
        if (typeof settings.lastSourceId !== 'string') throw fail(400, 'Choose a saved ending image.');
        await sourceInfo(environmentId, settings.lastSourceId);
        lastSourceImage = 'awiw_video_inputs/ending.png';
      }
    }
    if (mode === 'reference') {
      const ids = normalizeVideoReferenceIds(settings, true);
      Object.assign(settings, ids);
      ({ referenceVideos, referenceAudios } = await mediaReferences(environmentId, settings));
      referenceImages = [];
      for (const [index, id] of settings.referenceSourceIds.entries()) {
        await sourceInfo(environmentId, id);
        referenceImages.push(`awiw_video_inputs/reference-${index + 1}.png`);
      }
    }
    if (settings.guideSourceId !== undefined) {
      if (mode !== 'reference' || typeof settings.guideSourceId !== 'string' || !settings.guideSourceId.trim() || settings.guideSourceId.length > 200) throw fail(400, 'Choose a saved guide image for FastH3 Omni.');
      await sourceInfo(environmentId, settings.guideSourceId);
      guideImage = 'awiw_video_inputs/guide.png';
    }
    if (settings.guideAudioSourceId !== undefined) {
      if (typeof settings.guideAudioSourceId !== 'string' || !settings.guideAudioSourceId.trim() || settings.guideAudioSourceId.length > 200) throw fail(400, 'Choose a saved audio source for the fixed soundtrack.');
      await sourceInfo(environmentId, settings.guideAudioSourceId, 'audio');
      guideAudio = 'awiw_video_inputs/guide-audio.wav';
    }
    const input = { settings, schemas: inspected.schemas, connection: inspected.connection, sourceImage, lastSourceImage, referenceImages, referenceVideos, referenceAudios, guideImage, guideAudio, now };
    assertActive(options);
    let prepared = compileVideoWorkflow(input);
    const audioValidation = await validatePreparedAudio(environmentId, prepared);
    const beforeMutation = async () => {
      assertActive(options);
      await captureComfyExecutionBinding(validateExecutionBinding, environmentId, binding);
      assertActive(options);
    };
    await beforeMutation();
    await preflightVideoOutput({ prefix: outputPrefixForThisWork(videoOutputPrefix(prepared.settings, now)), location: imageOutputLocation(inspected.environment, inspected.connection), beforeMutation });
    const inputsStarted = performance.now();
    if (sourceImage || referenceImages || guideImage || guideAudio || referenceVideos.length || referenceAudios.length) {
      const uploaded = new Map();
      const upload = async id => {
        if (!uploaded.has(id)) {
          await beforeMutation();
          uploaded.set(id, await sources.upload(environmentId, id, { beforeMutation }));
        }
        return uploaded.get(id);
      };
      if (sourceImage) input.sourceImage = await upload(settings.sourceId);
      if (lastSourceImage) {
        input.lastSourceImage = await upload(settings.lastSourceId);
      }
      if (referenceImages) {
        input.referenceImages = [];
        for (const id of settings.referenceSourceIds) input.referenceImages.push(await upload(id));
      }
      for (const [field, key] of [['referenceVideoSourceIds', 'referenceVideos'], ['referenceAudioSourceIds', 'referenceAudios']]) {
        input[key] = [];
        for (const [index, id] of (settings[field] ?? []).entries()) input[key].push({ ...({ referenceVideos, referenceAudios })[key][index], file: await upload(id) });
      }
      if (guideImage) input.guideImage = await upload(settings.guideSourceId);
      if (guideAudio) input.guideAudio = await upload(settings.guideAudioSourceId);
      prepared = compileVideoWorkflow(input);
    }
    assertActive(options);
    const preparationTimings = { totalMs: Math.round(performance.now() - started), catalogMs: Math.round(catalogMs), inputMs: Math.round(performance.now() - inputsStarted) };
    const resourceSnapshot=videoResourceSnapshot({environmentId,connection:inspected.connection,executionBinding:binding});
    return withComfyExecutionBinding({ ...prepared, preparationTimings, resourceSnapshot, ...(audioValidation ? { audioValidation } : {}),
      ...(guideImage ? { guideSource: { sourceId: settings.guideSourceId, fileName: input.guideImage, frameIndex: 0 } } : {}) }, binding);
  }
  // Create > Video sends its draft as it stands: pictures, clips and sounds kept with another ComfyUI are copied here first,
  // and a random seed is drawn at the moment of making.
  async function ownInputs(environmentId, { sourceEnvironmentId, random, ...body }) {
    if (!plain(body.settings) || !random && (!sourceEnvironmentId || sourceEnvironmentId === environmentId)) return body;
    const settings = structuredClone(body.settings), copies = new Map();
    const copy = id => { if (!copies.has(id)) copies.set(id, sources.clone(sourceEnvironmentId, id, environmentId).then(value => value.id)); return copies.get(id); };
    if (sourceEnvironmentId && sourceEnvironmentId !== environmentId) {
      for (const field of ['sourceId', 'lastSourceId', 'guideSourceId', 'guideAudioSourceId']) if (settings[field]) settings[field] = await copy(settings[field]);
      for (const field of ['referenceSourceIds', 'referenceVideoSourceIds', 'referenceAudioSourceIds']) if (settings[field]) settings[field] = await Promise.all(settings[field].map(copy));
    }
    if (random) settings.seed = randomInt(0, 2 ** 32);
    return { ...body, settings };
  }
  const english = createPromptEnglish({ ask: askAi });
  async function generate(environmentId, body = {}, options) {
    body = await ownInputs(environmentId, body);
    const sent = plain(body?.settings) ? await sendInEnglish(english, body.settings, 'prompt') : null;
    const prepared = await prepare(environmentId, sent ? { ...body, settings: sent.settings } : body, options); assertActive(options);
    sent?.keep(prepared);
    // One of the person's own video models (Create → Video → My models) names the job by its own name, not the way it runs in
    // ("AWIW · H3 Eros Max · Reference to video", not "AWIW · FastH3 Omni · …"): the activity bar then says the model really used.
    const ownName = await Promise.resolve(videoModelName(prepared.settings)).catch(() => ''), parts = String(prepared.name || '').split(' · ');
    const jobName = ownName && parts.length >= 3 ? [parts[0], ownName, ...parts.slice(2)].join(' · ') : ownName ? `AWIW · ${ownName}` : prepared.name;
    const result = await submit(getEnvironment(environmentId), {
      prompt: prepared.prompt, graph: prepared.graph, name: jobName || 'Composer Video',
      video: { settings: prepared.settings, recipeId: prepared.recipeId, preparationTimings: prepared.preparationTimings, resourceSnapshot:prepared.resourceSnapshot, ...(prepared.guideSource ? { guideSource: prepared.guideSource } : {}) },
      ...(prepared.executionBinding === undefined ? {} : { executionBinding: prepared.executionBinding }),
      // Internal MCP admission is never read from a public request body.
      ...(options?.jobReservation ? { jobReservation: options.jobReservation } : {}),
      ...(options ? { assertExecutionAdmission: async () => {
        assertActive(options);
        await captureComfyExecutionBinding(validateExecutionBinding, environmentId, prepared.executionBinding);
        assertActive(options);
        await options.assertExecutionAdmission?.();
      } } : {}),
    });
    return { ...result, settings: prepared.settings, graph: prepared.graph, ...(prepared.guideSource ? { guideSource: prepared.guideSource } : {}) };
  }
  async function handle({ method, path, query, body = {} }) {
    if (!/^\/api\/comfy\/environments\/[^/]+\/video\//.test(path)) return null;
    const sourceResult = await sources.handle({ method, path, body });
    if (sourceResult) return sourceResult;
    const route = path.match(/^\/api\/comfy\/environments\/([^/]+)\/video\/(catalog|guidance|storage|prepare|generate|jobs)(?:\/([^/]+))?$/);
    if (!route) return null;
    const [, environmentId, action, promptId] = route;
    getEnvironment(environmentId);
    if (action === 'catalog' && method === 'GET' && !promptId) return { data: await run(() => catalog(environmentId)) };
    if (action === 'guidance' && method === 'GET' && !promptId) return { data: await run(() => guidance(environmentId)) };
    if (action === 'storage' && method === 'POST' && !promptId) return { data: await run(() => storage(environmentId, body)) };
    if (action === 'prepare' && method === 'POST' && !promptId) return { data: await run(() => prepare(environmentId, body), environmentId) };
    if (action === 'generate' && method === 'POST' && !promptId) return { status: 202, data: await run(() => generate(environmentId, body), environmentId) };
    if (action === 'jobs' && method === 'GET') return { data: await run(() => promptId ? getJob(environmentId, decodeURIComponent(promptId)) : listJobs(environmentId, query)) };
    throw fail(405, 'This Video action does not support that method.');
  }
  return {
    readSourceImage: (id, sourceId) => run(() => sources.read(id, sourceId)),
    catalog: id => run(() => catalog(id)), guidance:id=>run(()=>guidance(id)),storage: (id, body) => run(() => storage(id, body)), prepare: (id, body, options) => run(() => prepare(id, body, options), id),
    preflight: (id, body, options) => run(() => preflight(id, body, options)),
    generate: (id, body, options) => run(() => generate(id, body, options), id), isPreparing: id => id == null ? preparing.size > 0 : preparing.has(id), listJobs, getJob, handle,
    close() { if (closing) return closing; closed = true; closing = Promise.allSettled([...pending]).then(() => sources.close()); return closing; },
  };
}
