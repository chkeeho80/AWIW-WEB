import { mkdir, readFile, writeFile, rename, open, realpath, stat, readdir, unlink } from 'node:fs/promises';
import { resolve, join, extname } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { normalizeWorkflow, resultFiles, RESULT_FILES_VERSION } from './comfy-workflows.mjs';
import { createComfyTransport, validateComfyUrl } from './comfy-transport.mjs';
import { createComfyCatalog } from './comfy-catalog.mjs';
import { comfyEnvironmentIdentity } from './comfy-environment-operations.mjs';
import { createComfyEnvironmentMcpHttpHandler } from './comfy-environment-mcp-http.mjs';
import { createComfyHttpHandler, createComfyResourceHttpHandler } from './comfy-http.mjs';
import { createComfyResourceOperations } from './comfy-resource-operations.mjs';
import { createComfyInspectionOperations } from './comfy-inspection-operations.mjs';
import { createComfyInspectionHttpHandler } from './comfy-inspection-http.mjs';
import { createComfyJobOperations } from './comfy-job-operations.mjs';
import { createComfyObservationWindow } from './comfy-observation-window.mjs';
import { createComfyPreviewStore, BASE_PREVIEW_MAX_BYTES, validComfyPreviewImage } from './comfy-preview.mjs';
import { createComfyManagement } from './comfy-management.mjs';
import { createComfyRuntime } from './comfy-runtime.mjs';
import { createComfyManagedSetup } from './comfy-managed-install.mjs';
import { discoverManagedComfyModelPaths } from './comfy-managed-model-paths.mjs';
import { createComfyTerminal } from './comfy-terminal.mjs';
import { inspectComfyInstallation } from './comfy-inspection.mjs';
import { inspectComfySystem } from './comfy-system.mjs';
import { createComfyResourceMonitor } from './comfy-resources.mjs';
import { createServiceLifecycle } from './service-lifecycle.mjs';
import { createAtomicStateStore } from './atomic-state-store.mjs';
import { createComfyStateCommit } from './comfy-state-commit.mjs';
import { prepareComfyLoraTransfer } from './comfy-lora-transfer.mjs';
import { createComfyNodePack } from './comfy-node-pack.mjs';
import { createComfyNodePackService } from './comfy-node-pack-service.mjs';
import { createComfyImageService, imageOutputLocation } from './comfy-image-service.mjs';
import { createComfyImageEditService } from './comfy-image-edit-service.mjs';
import { assessImageEditResources } from './comfy-image-edit-resources.mjs';
import { createComfyVideoService } from './comfy-video-service.mjs';
import { createComfyModelNotices } from './comfy-model-notices.mjs';
import { createComfyVideoPromptService } from './comfy-video-prompt-service.mjs';
import { createVideoIdeasComfyRuntime, VIDEO_IDEAS_COMFY_RECIPE_ID, VIDEO_IDEAS_COMFY_OUTPUT_ID, IMAGE_REMIX_COMFY_RECIPE_ID, IMAGE_REMIX_COMFY_OUTPUT_ID } from './video-ideas-comfy-runtime.mjs';
import { extractKnownPreview, VIDEO_PROMPT_OUTPUT_NODE_ID, VIDEO_PROMPT_RECIPE_ID } from './comfy-video-prompt-workflow.mjs';
import { createComfyMusicService } from './comfy-music-service.mjs';
import { createComfyRadioService } from './comfy-radio-service.mjs';
import { createComfyVideoSources } from './comfy-video-sources.mjs';
import { createVideoAudioSources } from './comfy-video-audio-sources.mjs';
import { createComfyVideoProjects } from './comfy-video-projects.mjs';
import { createComfyVideoProjectMedia } from './comfy-video-project-media.mjs';
import { createComfyVideoOutputCache } from './comfy-video-output-cache.mjs';
import { createComfyVideoDelivery } from './comfy-video-delivery.mjs';
import { createComfyVideoMemory } from './comfy-video-memory.mjs';
import { createComfyVideoUpscaleService } from './comfy-video-upscale-service.mjs';
import { createVideoUpscaleMedia } from './comfy-video-upscale-media.mjs';
import { createVideoStorageInspector } from './comfy-video-storage.mjs';
import { videoJobStage } from './comfy-video-stage.mjs';
import { musicJobStage } from './comfy-music-stage.mjs';
import { imageJobStage } from './comfy-image-stage.mjs';
import { EDIT_MAX_BYTES } from './comfy-image-edit-assets.mjs';
import { createExecutionState } from '../resources/awiw-comfy-nodes/web/ExecutionProgress/execution_state.js';

export { validateComfyUrl } from './comfy-transport.mjs';

const fail = (statusCode, message, details) => Object.assign(new Error(message), { statusCode, details });
const decodeVideoEnvironment = value => {
  try { return decodeURIComponent(value); }
  catch { throw fail(400, 'Choose a valid video environment identifier.'); }
};
const cleanText = (value, max = 300) => String(value ?? '').trim().slice(0, max);
const composerJob = job => ['composer-image', 'composer-image-remix', 'composer-video', 'composer-video-prompt', 'composer-video-ideas', 'composer-video-upscale', 'composer-music', 'composer-radio'].includes(job?.origin);
const trackedJob = job => Boolean(job?.prompt);
const nativeTextRecipes = {
  'composer-video-ideas': { recipeId: VIDEO_IDEAS_COMFY_RECIPE_ID, outputNodeId: VIDEO_IDEAS_COMFY_OUTPUT_ID },
  'composer-image-remix': { recipeId: IMAGE_REMIX_COMFY_RECIPE_ID, outputNodeId: IMAGE_REMIX_COMFY_OUTPUT_ID },
};

export async function createComfyService({ dataDir, appRoot = fileURLToPath(new URL('..', import.meta.url)), library, readGalleryImage, resolveGalleryVideo, resolveGalleryAudio, radioAudioAssets, promptAssist = () => null, imageEditGuidance = () => null, imageRemix = () => null, setupSystemInspector = inspectComfySystem, setupInstallationInspector = inspectComfyInstallation, resourceMonitor = createComfyResourceMonitor(), onActivity = () => {}, onEnvironmentRegistered = () => {}, externalEnvironmentBusy = () => false, serviceFactories = {} }) {
  const lifecycle = createServiceLifecycle({ order: [
    'managed-setup', 'jobs', 'connections', 'catalog', 'connection-checks', 'consumers-stop', 'node-pack', 'video-upscale-media', 'video-upscale', 'video-upscale-cache', 'output-downloads', 'video-output-cache',
    'video-projects', 'video-delivery', 'video-project-media', 'video-audio-sources', 'video-storage', 'image-edits',
    'music', 'radio', 'image-remix-runtime', 'video-ideas-runtime', 'video-prompt', 'video', 'video-sources', 'observation', 'resources', 'runtime', 'terminal',
    'management', 'model-notices', 'state',
  ] });
  const factories = { management: createComfyManagement, runtime: createComfyRuntime, managedSetup: createComfyManagedSetup, terminal: createComfyTerminal,
    nodePack: createComfyNodePackService, image: createComfyImageService, imageEdits: createComfyImageEditService,
    music: createComfyMusicService, radio: createComfyRadioService, video: createComfyVideoService, videoPrompt: createComfyVideoPromptService,
    videoIdeasRuntime: createVideoIdeasComfyRuntime, imageRemixRuntime: createVideoIdeasComfyRuntime,
    videoSources: createComfyVideoSources, videoAudioSources: createVideoAudioSources, videoStorage: createVideoStorageInspector,
    videoOutputCache: createComfyVideoOutputCache, videoProjectMedia: createComfyVideoProjectMedia,
    videoUpscale: createComfyVideoUpscaleService, videoUpscaleMedia: createVideoUpscaleMedia, videoUpscaleOutputCache: createComfyVideoOutputCache,
    videoDelivery: createComfyVideoDelivery, videoProjects: createComfyVideoProjects, modelNotices: createComfyModelNotices, ...serviceFactories };
  let executionManager, excludedExecutionOperations=()=>[];
  const sharedMutationBusy=id=>Boolean(executionManager?.busy({adapterId:'comfy',environmentId:id},{kind:'environment-mutation',excludeOperationIds:excludedExecutionOperations()}));
  let stopping = false, observer, previews, observation = Promise.resolve(), stopConnections = () => {},
    videoProjects, videoDelivery, videoUpscale, projectsClosing, deliveryClosing;
  const resources = createComfyResourceOperations({ readSnapshot: () => resourceMonitor.snapshot(),
    isClosing: () => stopping || lifecycle.closing });
  const resourceHttp = createComfyResourceHttpHandler({ operations: resources });
  function stop() {
    if (stopping) return;
    stopping = true; clearInterval(observer); previews?.close(); stopConnections();
  }
  lifecycle.register('connections', stop);
  // Signal both consumers before awaiting their shared output/cache producers.
  lifecycle.register('consumers-stop', () => {
    if (videoProjects) { projectsClosing = Promise.resolve().then(() => videoProjects.close()); projectsClosing.catch(() => {}); }
    if (videoDelivery) { deliveryClosing = Promise.resolve().then(() => videoDelivery.close()); deliveryClosing.catch(() => {}); }
  });
  lifecycle.register('resources', () => resourceMonitor.close());
  lifecycle.register('observation', () => observation);
  try {
  const activityObserver=onActivity;onActivity=event=>{try{const environment=state.environments.find(e=>e.id===event.data?.environmentId);activityObserver({...event,data:{...event.data,environmentName:environment?.name||event.data?.environmentName||'Removed environment'}});}catch{ /* Logging cannot block the operation. */ }};
  const dir = join(resolve(dataDir), 'comfy'), statePath = join(dir, 'state.json');
  await mkdir(join(dir, 'results'), { recursive: true });
  let state;
  try { state = JSON.parse(await readFile(statePath, 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; state = { environments: [], workflows: [], jobs: [] }; }
  const initialCommitted = structuredClone(state);
  for(const job of state.jobs)if(['queued','running'].includes(job.status))job.activityUnverified=true;
  const stateStore = createAtomicStateStore({ path: statePath, initialState: state,
    records: value => value.jobs, recordKey: job => `${job.environmentId}:${job.promptId || job.id}`,
    // Pre-accept reservations have no native identity yet. Publish their final
    // accepted/unknown state so one submission cannot leave two Activity rows.
    onRecordCommitted: job => { if (job.status !== 'submitting') onActivity({ kind: 'comfy-job', data: job });
      if (job.promptId && ['complete','completed','failed','canceled','cancelled','interrupted'].includes(job.status))
        void executionManager?.observeOwner({adapterId:'comfy',environmentId:job.environmentId,owner:{kind:'prompt',id:job.promptId},status:job.status==='completed'?'complete':job.status==='cancelled'?'canceled':job.status}).catch(()=>{});
    } });
  const stateCommit = createComfyStateCommit({ getState: () => state, saveSnapshot: value => stateStore.save(value), initialCommitted });
  const save = stateCommit.save;
  lifecycle.register('state', async () => { await stateCommit.flush(); await stateStore.flush(); });
  const modelNotices = await lifecycle.start('model-notices', () => factories.modelNotices({ directory: dir }));
  const assertWorkflowAllowed = workflow => {
    // Mirror the API prompt wrapper accepted by workflow normalization before
    // owned jobs reserve an identity or write any state.
    const prompt = workflow?.prompt && typeof workflow.prompt === 'object' && !Array.isArray(workflow.prompt) ? workflow.prompt : workflow;
    const nodes = Array.isArray(workflow?.nodes) ? workflow.nodes : Object.values(prompt || {});
    if (nodes.some(node => /^(?:Empty)?MiniMaxH3/.test(node?.class_type || node?.type || ''))) modelNotices.assertAcknowledged('minimax-h3');
  };
  const interruptedSubmissions = state.jobs.filter(job => job.status === 'submitting' && !job.promptId);
  for (const job of interruptedSubmissions) Object.assign(job, { status: 'unknown', activityUnverified: true,
    observedAt: new Date().toISOString(), error: 'AWIW restarted before this submission was confirmed.' });
  if (interruptedSubmissions.length) await save();
  const live = new Map(), logs = [], executionStates = new Map(), pendingSubmissions = new Map();
  previews = createComfyPreviewStore({ getJob: (environmentId, promptId) => state.jobs.find(job => job.environmentId === environmentId && job.promptId === promptId) });
  const pendingChecks = new Set(), latestChecks = new Map();
  const historyMessages = new WeakMap();
  const log = (environmentId, type, message, details) => { logs.push({ id: randomUUID(), at: new Date().toISOString(), environmentId, type, message, ...(details ? { details } : {}) }); if (logs.length > 300) logs.shift(); };
  const env = id => { const item = state.environments.find(e => e.id === id); if (!item) throw fail(404, 'ComfyUI environment not found.'); return item; };
  const connectionIdentity = comfyEnvironmentIdentity;
  const currentConnection = (item, identity) => !stopping && !lifecycle.closing
    && state.environments.some(value => value.id === item.id && connectionIdentity(value) === identity);
  function publicExecutionBinding(environmentId) {
    try { return executionManager?.bindingForEnvironment({ adapterId:'comfy', environmentId }) ?? null; }
    catch { return null; }
  }
  async function validateExecutionBinding(environmentId, supplied) {
    if (!executionManager) return supplied;
    await executionManager.refresh();
    const binding = supplied === undefined ? executionManager.bindingForEnvironment({ adapterId:'comfy', environmentId })
      : executionManager.assertBinding(supplied);
    if (binding.adapterId !== 'comfy' || binding.environmentId !== environmentId)
      throw Object.assign(fail(409, 'This work belongs to another execution environment. Reconnect it explicitly.'), { code:'execution_binding_mismatch' });
    return structuredClone(binding);
  }
  const publicEnv = item => { const { token, clientId, ...safe } = item; const status = live.get(item.id); return { ...safe, defaultForNewWork: executionManager?.selection().environment?.adapterId==='comfy' && executionManager.selection().environment.environmentId===item.id, executionBinding: publicExecutionBinding(item.id), ownership:item.setup?.managed && item.setup?.origin==='awiw'?'internal':'external', hasToken: Boolean(token), connection: status?.connection || 'unchecked', checkedAt: status?.checkedAt || null, error: status?.error || null, system: status?.system || null, progress: status?.progress || null, websocket: status?.ws?.readyState === 1 }; };

  const transport = createComfyTransport({ isClosing: () => stopping || lifecycle.closing, log });
  const healthTransport = createComfyTransport({ isClosing: () => stopping || lifecycle.closing, requestTimeoutMs: 2500 });
  const healthChecks = new Map();
  const request = transport.request;
  const outputCachePending=new Map(), basePreviewPending = new Map();
  stopConnections = () => {
    transport.close();
    healthTransport.close();
    const errors = [];
    for (const value of live.values()) try { value.ws?.close(); } catch (error) { errors.push(error); }
    if (errors.length) throw new AggregateError(errors, 'ComfyUI connections could not all be closed.');
  };
  lifecycle.register('output-downloads', () => Promise.allSettled([...outputCachePending.values(), ...basePreviewPending.values()]));
  lifecycle.register('connection-checks', () => Promise.allSettled([...pendingChecks]));
  async function openCachedOutput(item, promptId, file, mime) {
    const key=createHash('sha256').update(JSON.stringify([item.id,promptId,file])).digest('hex'),cached=join(dir,'results',key);
    if(!outputCachePending.has(key)){
      const operation=(async()=>{
        try{await stat(cached);return;}catch(error){if(error.code!=='ENOENT')throw error;}
        const temporary=join(dir,'results',`.output-download-${randomUUID()}`);
        try{
          const parameters=new URLSearchParams({filename:file.filename,subfolder:file.subfolder,type:file.type});
          const result=await request(item,`view?${parameters}`,{binary:true});
          // Audio metadata/range requests can arrive together. Only publish a
          // completed file so every reader sees the same complete byte stream.
          await writeFile(temporary,result.buffer,{flag:'wx',mode:0o600});
          await rename(temporary,cached);
        }finally{await unlink(temporary).catch(error=>{if(error.code!=='ENOENT')throw error;});}
      })();
      outputCachePending.set(key,operation);
      operation.then(()=>outputCachePending.delete(key),()=>outputCachePending.delete(key));
    }
    await outputCachePending.get(key);
    return {file:{handle:await open(cached,'r'),mime}};
  }
  function executionTracker(job) {
    const key = `${job.environmentId}:${job.promptId}`;
    let tracker = executionStates.get(key);
    if (!tracker) {
      tracker = createExecutionState();
      tracker.setGraph(job.promptId, job.prompt, job.outputNodeIds || []);
      executionStates.set(key, tracker);
      while (executionStates.size > 100) executionStates.delete(executionStates.keys().next().value);
    }
    return tracker;
  }
  async function submitWorkflow(item, body = {}) {
    if (!executionManager) return nativeSubmitWorkflow(item, body);
    const lease=await executionManager.acquire({adapterId:'comfy',environmentId:item.id,consumer:body.image?'composer-image':body.video?'composer-video':body.music?'composer-music':body.radio?'composer-radio':'comfy',kind:'generation',...(body.executionBinding!==undefined?{binding:body.executionBinding}:{})});
    let dispatched=false;
    try {
      const result=await nativeSubmitWorkflow(item,{...body,
        async assertExecutionAdmission(){await validateExecutionBinding(item.id,lease.binding);},
        onNativeDispatch(){dispatched=true;body.onNativeDispatch?.();}});
      await lease.attachOwner({kind:'prompt',id:result.prompt_id});
      const job=state.jobs.find(row=>row.promptId===result.prompt_id&&row.environmentId===item.id);
      if(job){job.executionBinding=lease.binding;job.executionAdmissionId=lease.id;await save();
        if(['complete','failed','canceled','interrupted'].includes(job.status))await lease.release({status:job.status});}
      return {...result,...(result.job?{job:{...result.job,executionBinding:lease.binding}}:{})};
    }catch(error){
      // A lost native acknowledgement may still own a live GPU job. Retain the
      // durable reservation until its owner can be reconciled; never resubmit.
      if(!dispatched)await lease.release({status:'failed'});
      throw error;
    }
  }
  async function nativeSubmitWorkflow(item, body = {}) {
    assertWorkflowAllowed(body.prompt || body.workflow);
    if (videoUpscale?.busy(item.id) && !body.videoUpscale) throw fail(409, 'Wait for AI video upscaling to finish before starting another generation in this environment.');
    const requirePromptAssistantIdle = () => {
      if (promptAssist()?.busy?.(item.id)) throw Object.assign(fail(409, 'Wait for the English edit description to finish preparing before submitting generation.'), { code: 'prompt_assist_busy' });
      if (imageEditGuidance()?.busy?.()) throw Object.assign(fail(409, 'Finish or cancel editing-image analysis before submitting generation.'), { code: 'edit_guidance_busy' });
    };
    requirePromptAssistantIdle();
    const schemas = await request(item, 'object_info');
    const normalized = normalizeWorkflow(body.prompt || body.workflow, schemas);
    assertWorkflowAllowed(normalized.prompt);
    const graph = body.graph && Array.isArray(body.graph.nodes) ? body.graph : normalized.graph;
    const missing = Object.entries(normalized.prompt).filter(([, node]) => !schemas[node.class_type]).map(([id, node]) => `${id}: ${node.class_type}`);
    if (missing.length) throw fail(400, `Required nodes are missing: ${missing.join(', ')}`);
    await check(item);
    if (live.get(item.id)?.connection !== 'connected') throw fail(502, 'ComfyUI must be connected before submitting a workflow.');
    requirePromptAssistantIdle();
    const pending = pendingSubmissions.get(item.id) || { count: 0, events: [], bytes: 0 };
    pending.count++; pendingSubmissions.set(item.id, pending);
    const release = promptId => {
      const events = pending.events.filter(event => event.data.prompt_id === promptId);
      pending.events = pending.events.filter(event => event.data.prompt_id !== promptId);
      pending.bytes = pending.events.reduce((size, event) => size + event.bytes, 0);
      if (--pending.count === 0) pendingSubmissions.delete(item.id);
      for (const event of events) receiveExecutionEvent(item, event.type, event.data, false);
    };
    let result;
    try {
      // Schema inspection and health checks await the engine. Recheck the
      // recorded installation after those awaits before sending any prompt.
      await body.assertExecutionAdmission?.();
      body.onNativeDispatch?.();
      result = await request(item, 'prompt', { method: 'POST', body: {
        prompt: normalized.prompt, client_id: item.clientId,
        ...(graph && body.video?.settings?.output?.embedWorkflow !== false ? { extra_data: { extra_pnginfo: { workflow: graph } } } : {}),
      } });
      if (typeof result.prompt_id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(result.prompt_id)) throw fail(502, 'ComfyUI did not confirm a valid prompt ID.');
    } catch (error) { release(null); throw error; }
    const job = body.jobReservation || {};
    Object.assign(job, { id: result.prompt_id, promptId: result.prompt_id, environmentId: item.id, kind: 'execution', status: 'queued',
      name: cleanText(body.name, 160) || 'Workflow', submittedAt: job.submittedAt || new Date().toISOString(),
      prompt: structuredClone(normalized.prompt), graph: JSON.parse(JSON.stringify(graph)), files: [],
      outputNodeIds: Object.entries(normalized.prompt).filter(([, node]) => schemas[node.class_type]?.output_node).map(([id]) => id) });
    const composer = body.videoUpscale || body.videoIdeas || body.imageRemix || body.promptAssist || body.radio || body.music || body.video || body.image;
    if (composer) Object.assign(job, {
      origin: body.videoUpscale ? 'composer-video-upscale' : body.videoIdeas ? 'composer-video-ideas' : body.imageRemix ? 'composer-image-remix' : body.promptAssist ? 'composer-video-prompt' : body.radio ? 'composer-radio' : body.music ? 'composer-music' : body.video ? 'composer-video' : 'composer-image', recipeId: composer.recipeId,
      ...(body.promptAssist || body.videoUpscale || body.videoIdeas || body.imageRemix ? { outputNodeId: composer.outputNodeId } : {}),
      ...(body.image?.purpose ? { purpose: body.image.purpose, edit: structuredClone(body.image.edit) } : {}),
      settings: JSON.parse(JSON.stringify(composer.settings)),
    });
    if (!body.jobReservation) state.jobs.push(job);
    const projectJobs = videoProjects?.referencedPromptIds() || new Set();
    state.jobs = state.jobs.filter((value, index) => index >= state.jobs.length - 2000 || projectJobs.has(value.promptId));
    executionTracker(job);
    release(result.prompt_id);
    await save(); log(item.id, 'execution', 'Workflow submitted.', { promptId: result.prompt_id });
    return { ...result, ...(composer ? { job: composerJobSnapshot(job) } : {}) };
  }
  function composerJobSnapshot(job, detail = false) {
    const { prompt, graph, outputNodeIds, ...safe } = job;
    const progress = executionStates.get(`${job.environmentId}:${job.promptId}`)?.snapshot() || job.progress || null;
    const stage = job.origin === 'composer-video' ? videoJobStage({ ...job, progress }) : job.origin === 'composer-music' ? musicJobStage({ ...job, progress }) : job.origin === 'composer-image' ? imageJobStage({ ...job, progress }) : null;
    const environment = state.environments.find(item => item.id === job.environmentId);
    const preview = environment ? previews.descriptor(job.environmentId, job.promptId, connectionIdentity(environment)) : null;
    const basePreview = environment ? previews.baseDescriptor(job.environmentId, job.promptId, connectionIdentity(environment)) : null;
    return structuredClone({ ...safe, progress, ...(stage ? { stage } : {}), ...(preview ? { preview } : {}), ...(basePreview ? { basePreview } : {}), createdAt: job.submittedAt, ...(detail ? { prompt, graph } : {}) });
  }
  async function refreshComposerJobs(item, jobs) {
    const active = jobs.filter(job => ['queued', 'running'].includes(job.status));
    const recover = jobs.filter(job => job.status === 'complete' && job.outputsFinalized && !job.files?.length && (job.outputParserVersion || 0) < RESULT_FILES_VERSION);
    const records = jobs.filter(job => active.includes(job) || recover.includes(job) || !job.outputsFinalized && ['complete', 'failed', 'canceled'].includes(job.status));
    if (!records.length) return null;
    try {
      await Promise.all(records.map(async job => {
        await history(item, job.promptId);
        // Repair only this saved job once per parser revision. An evicted
        // history entry still counts as checked, so an empty result cannot
        // create endless polling or trigger a scan of unrelated history.
        if (recover.includes(job) && (job.outputParserVersion || 0) < RESULT_FILES_VERSION) {
          job.outputParserVersion = RESULT_FILES_VERSION;
          await save();
        }
      }));
      const remaining = active.filter(job => ['queued', 'running'].includes(job.status));
      if (remaining.length) {
        const queue = await request(item, 'queue'); let changed = false;
        for (const [entries, status] of [[queue.queue_running, 'running'], [queue.queue_pending, 'queued']]) for (const [position, row] of (entries || []).entries()) {
          const job = remaining.find(job => job.promptId === row[1]); if (!job || !['queued', 'running'].includes(job.status)) continue;
          if (job.status !== status || job.activityUnverified) { job.status = status; delete job.activityUnverified; job.observedAt = new Date().toISOString(); changed = true; }
          job.queuePosition = status === 'queued' ? position + 1 : 0;
          if (status === 'running') executionTracker(job).event('recover', { prompt_id: job.promptId, ...(job.startedAt ? { timestamp: Date.parse(job.startedAt) } : {}) });
        }
        if (changed) await save();
        if (live.get(item.id)?.connection !== 'connected') await check(item);
        else attachEvents(item);
      }
      return null;
    } catch (error) { return error.message; }
  }
  async function listComposerJobs(environmentId, origin) {
    const item = env(environmentId), jobs = state.jobs.filter(job => job.environmentId === environmentId && job.origin === origin && !job.purpose).slice(-40).reverse();
    const error = await refreshComposerJobs(item, jobs);
    return { items: jobs.map(job => composerJobSnapshot(job)), connection: publicEnv(item), ...(error ? { error } : {}) };
  }
  async function getComposerJob(environmentId, promptId, origin) {
    const item = env(environmentId), job = state.jobs.find(job => job.environmentId === environmentId && job.promptId === promptId && job.origin === origin);
    if (!job) throw fail(404, `This Composer ${origin === 'composer-video-prompt' ? 'Video prompt' : origin === 'composer-radio' ? 'Radio' : origin === 'composer-music' ? 'Music' : origin === 'composer-video' ? 'Video' : 'Image'} job does not belong to the selected environment.`);
    const error = await refreshComposerJobs(item, [job]);
    return { ...composerJobSnapshot(job, true), ...(error ? { connectionError: error } : {}) };
  }
  const listImageJobs = environmentId => listComposerJobs(environmentId, 'composer-image');
  const getImageJob = (environmentId, promptId) => getComposerJob(environmentId, promptId, 'composer-image');
  const listRadioJobs = environmentId => listComposerJobs(environmentId, 'composer-radio');
  const getRadioJob = (environmentId, promptId) => getComposerJob(environmentId, promptId, 'composer-radio');
  const listMusicJobs = environmentId => listComposerJobs(environmentId, 'composer-music');
  const getMusicJob = (environmentId, promptId) => getComposerJob(environmentId, promptId, 'composer-music');
  const getVideoPromptJob = async (environmentId, promptId) => {
    const job = await getComposerJob(environmentId, promptId, 'composer-video-prompt');
    return { ...job, suggestionPending: job.status === 'complete' && !job.outputsFinalized,
      ...(job.suggestionError ? { error: job.error || job.suggestionError } : {}) };
  };
  const getRawVideoJob = (environmentId, promptId) => getComposerJob(environmentId, promptId, 'composer-video');
  const listVideoJobs = async environmentId => {
    const result = await listComposerJobs(environmentId, 'composer-video');
    return { ...result, items: await Promise.all(result.items.map(job => videoDelivery ? videoDelivery.apply(job) : job)) };
  };
  const getVideoJob = async (environmentId, promptId) => {
    const job = await getRawVideoJob(environmentId, promptId);
    return videoDelivery ? videoDelivery.apply(job) : job;
  };
  function receiveExecutionEvent(item, type, data = {}, persist = true) {
    if (stopping || lifecycle.closing) return;
    if (!state.environments.some(value => value.id === item.id && connectionIdentity(value) === connectionIdentity(item))) return;
    const current = live.get(item.id); if (!current) return;
    const job = state.jobs.find(j => j.environmentId === item.id && j.promptId === (data.prompt_id || current.activePromptId));
    if (data.prompt_id && !job) {
      if (['execution_start', 'executing', 'progress', 'progress_state'].includes(type)) { current.activePromptId = null; previews.clear(item.id); }
      // Comfy can finish a cached run before POST /prompt returns its ID. Keep
      // only a small submission-window buffer; claim events after that ID is
      // confirmed, never because an unrelated websocket broadcast arrived.
      const pending = pendingSubmissions.get(item.id);
      if (pending && typeof data.prompt_id === 'string' && data.prompt_id.length <= 256) {
        const bytes = JSON.stringify(data).length;
        pending.events.push({ type, data, bytes }); pending.bytes += bytes;
        while (pending.events.length > 256 || pending.bytes > 2_000_000) pending.bytes -= pending.events.shift().bytes;
      }
      return;
    }
    if (job && ['execution_start', 'executing', 'progress', 'progress_state'].includes(type)) {
      if (type === 'execution_start') previews.clear(item.id);
      current.activePromptId = job.promptId;
    }
    if (trackedJob(job)) {
      const tracker = executionTracker(job);
      if (!(job.status === 'canceled' && type === 'execution_error')) tracker.event(type, { ...data, prompt_id: job.promptId });
      if (type === 'execution_start') job.startedAt = Number.isFinite(data.timestamp) ? new Date(data.timestamp).toISOString() : new Date().toISOString();
      if (['execution_success', 'execution_error', 'execution_interrupted'].includes(type)) job.progress = tracker.snapshot();
    }
    if (type === 'progress') current.progress = { value: data.value, max: data.max, node: data.node, promptId: data.prompt_id || job?.promptId };
    if (type === 'executing') current.progress = data.node ? { node: data.node, promptId: data.prompt_id || job?.promptId } : null;
    if (type === 'executed' && job?.promptId === current.activePromptId) {
      const nodeId = [data.node, data.display_node, data.real_node].find(value => typeof value === 'string'
        && job.prompt?.[value]?.class_type === 'Anythingwhatiwant_ImagePreview');
      if (nodeId) previews.receiveBase({ environmentId: item.id, identity: connectionIdentity(item),
        activePromptId: job.promptId, nodeId, output: data.output });
    }
    if (['execution_start', 'execution_success', 'execution_error', 'execution_interrupted'].includes(type)) {
      if (job) {
        delete job.activityUnverified;
        const nextStatus = { execution_start: 'running', execution_success: 'complete', execution_error: 'failed', execution_interrupted: 'canceled' }[type];
        if (!(job.status === 'canceled' && nextStatus === 'failed')) job.status = nextStatus;
        if (type !== 'execution_start') job.finishedAt = new Date().toISOString();
        if (data.exception_message && job.status !== 'canceled') job.error = data.exception_message;
        if (persist) void save().catch(error => log(item.id, 'error', 'ComfyUI execution state could not be saved.', { message: error.message }));
      }
      log(item.id, type.includes('error') ? 'error' : 'execution', type, { promptId: data.prompt_id, node: data.node_id, message: data.exception_message });
      if (type !== 'execution_start') {
        if (job) previews.clear(item.id, job.promptId, { keepBase: type === 'execution_success' });
        if (current.activePromptId === job?.promptId) current.activePromptId = null;
      }
    }
  }
  function attachEvents(item) {
    if (stopping || lifecycle.closing) return;
    const current = live.get(item.id); if (!current || current.ws?.readyState === 1 || current.ws?.readyState === 0 || item.token) return;
    const url = new URL('ws', item.url); url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'; url.searchParams.set('clientId', item.clientId);
    previews.clear(item.id); current.activePromptId = null; current.progress = null;
    const ws = new WebSocket(url); ws.binaryType = 'arraybuffer'; current.ws = ws;
    ws.addEventListener('open', () => {
      if (live.get(item.id)?.ws !== ws || !currentConnection(item, connectionIdentity(item))) return;
      // Newer Comfy attaches prompt/node IDs to every frame; older versions
      // ignore this first-message capability negotiation and keep event 1.
      try { ws.send(JSON.stringify({ type: 'feature_flags', data: { supports_preview_metadata: true } })); } catch { /* A reconnect will renegotiate. */ }
    });
    ws.addEventListener('message', event => {
      if (live.get(item.id)?.ws !== ws || !currentConnection(item, connectionIdentity(item))) return;
      if (typeof event.data !== 'string') {
        previews.receive({ environmentId: item.id, identity: connectionIdentity(item), activePromptId: current.activePromptId,
          nodeId: current.progress?.node, packet: event.data });
        return;
      }
      if (event.data.length > 1_000_000) return;
      try { const { type, data = {} } = JSON.parse(event.data); receiveExecutionEvent(item, type, data); }
      catch { /* Ignore malformed provider events. */ }
    });
    const disconnected = () => { if (live.get(item.id)?.ws === ws) { current.activePromptId = null; previews.clear(item.id); } };
    ws.addEventListener('error', disconnected); ws.addEventListener('close', disconnected);
  }
  function check(item) {
    if (stopping || lifecycle.closing) return Promise.reject(fail(503, 'ComfyUI services are shutting down.'));
    const selected = structuredClone(item), identity = connectionIdentity(selected);
    const existing = latestChecks.get(selected.id);
    if (existing?.identity === identity) return existing.pending;
    const ticket = { identity };
    latestChecks.set(selected.id, ticket);
    const assertCurrent = () => {
      if (!currentConnection(selected, identity) || latestChecks.get(selected.id) !== ticket)
        throw fail(409, 'The environment changed or a newer connection check started. Read its current state.');
    };
    const pending = (async () => {
      assertCurrent();
      let system, failure;
      try {
        system = await request(selected, 'system_stats', { reportErrors: false });
        if (!system?.system || !Array.isArray(system.devices)) throw fail(502, 'This address did not return a ComfyUI system response.');
      } catch (error) { failure = error; }
      // Neither an old success nor an old failure may replace a new connection.
      assertCurrent();
      const previous = live.get(selected.id) || {};
      if (failure) {
        previous.ws?.close();
        live.set(selected.id, { connection: 'disconnected', checkedAt: new Date().toISOString(), error: failure.message });
        log(selected.id, 'error', failure.message);
      } else {
        Object.assign(previous, { connection: 'connected', error: null, system, checkedAt: new Date().toISOString() });
        live.set(selected.id, previous); attachEvents(selected);
        log(selected.id, 'connection', 'Connected to ComfyUI.');
      }
      return publicEnv(env(selected.id));
    })();
    ticket.pending = pending;
    pendingChecks.add(pending);
    const finished = () => {
      pendingChecks.delete(pending);
      if (latestChecks.get(selected.id) === ticket) latestChecks.delete(selected.id);
    };
    pending.then(finished, finished);
    return pending;
  }
  function readHealth(id) {
    assertReady();
    const selected = structuredClone(env(id)), identity = connectionIdentity(selected);
    const existing = healthChecks.get(id);
    if (existing?.identity === identity) return existing.pending;
    const ticket = { identity };
    const pending = (async () => {
      let online = false;
      try {
        const system = await healthTransport.request(selected, 'system_stats', { reportErrors: false });
        online = Boolean(system?.system && typeof system.system === 'object' && !Array.isArray(system.system) && Array.isArray(system.devices));
      } catch { /* A failed read is an offline observation, without connection logs or a websocket. */ }
      assertReady();
      if (!currentConnection(selected, identity)) throw fail(409, 'The environment changed while its health was being read.');
      return { environmentId: id, status: online ? 'online' : 'offline', checkedAt: new Date().toISOString() };
    })();
    ticket.pending = pending; healthChecks.set(id, ticket); pendingChecks.add(pending);
    const finished = () => { pendingChecks.delete(pending); if (healthChecks.get(id) === ticket) healthChecks.delete(id); };
    pending.then(finished, finished);
    return pending;
  }
  async function history(item, promptId) {
    const value = await request(item, promptId ? `history/${encodeURIComponent(promptId)}` : 'history?max_items=40');
    let changed = false;
    for (const [id, record] of Object.entries(value)) {
      const job = state.jobs.find(j => j.environmentId === item.id && j.promptId === id); if (!job) continue;
      const messages = Array.isArray(record.status?.messages) ? record.status.messages : [];
      const interrupted = messages.some(row => row[0] === 'execution_interrupted');
      const started = messages.find(row => row[0] === 'execution_start')?.[1];
      const status = interrupted || job.status === 'canceled' ? 'canceled' : record.status?.status_str === 'error' ? 'failed' : record.status?.completed ? 'complete' : started && !['complete', 'failed'].includes(job.status) ? 'running' : job.status;
      if (status && (status !== job.status || job.activityUnverified)) {
        job.status = status; delete job.activityUnverified;
        if (['complete', 'failed', 'canceled'].includes(status)) job.finishedAt ||= new Date().toISOString();
        else job.observedAt = new Date().toISOString();
        const error = messages.find(row => row[0] === 'execution_error')?.[1]; if (error && status !== 'canceled') job.error = error.exception_message;
        changed = true;
      }
      if (!job.startedAt && Number.isFinite(started?.timestamp)) { job.startedAt = new Date(started.timestamp).toISOString(); changed = true; }
      const files = resultFiles(record).map((file, index) => ({ ...file, index, url: `/api/comfy/environments/${item.id}/output?promptId=${encodeURIComponent(id)}&index=${index}` }));
      if (JSON.stringify(files) !== JSON.stringify(job.files)) { job.files = files; changed = true; }
      if (job.origin === 'composer-video-prompt' && status === 'complete' && record.status?.completed) {
        // Only the saved helper graph's designated text output is a suggestion.
        // Arbitrary history nodes and the model's thinking output are not used.
        const output = job.prompt?.[VIDEO_PROMPT_OUTPUT_NODE_ID];
        const known = job.recipeId === VIDEO_PROMPT_RECIPE_ID && job.outputNodeId === VIDEO_PROMPT_OUTPUT_NODE_ID
          && output?.class_type === 'PreviewAny' && JSON.stringify(output.inputs?.source) === JSON.stringify(['3', 0])
          && job.prompt?.['3']?.class_type === 'TextGenerateLTX2Prompt';
        const suggestion = known ? extractKnownPreview(record) : null;
        const suggestionError = suggestion ? null : 'The prompt assistant did not return one usable video description. Try another suggestion.';
        if (job.suggestion !== suggestion || (job.suggestionError || null) !== suggestionError) {
          job.suggestion = suggestion;
          if (suggestionError) job.suggestionError = suggestionError; else delete job.suggestionError;
          changed = true;
        }
      }
      const nativeText = Object.hasOwn(nativeTextRecipes, job.origin) ? nativeTextRecipes[job.origin] : null;
      if (nativeText && status === 'complete' && record.status?.completed) {
        const known = job.recipeId === nativeText.recipeId && job.outputNodeId === nativeText.outputNodeId
          && job.prompt?.[nativeText.outputNodeId]?.class_type === 'PreviewAny'
          && JSON.stringify(job.prompt[nativeText.outputNodeId].inputs?.source) === JSON.stringify(['3', 0])
          && job.prompt?.['3']?.class_type === 'TextGenerate';
        const values = known ? record.outputs?.[nativeText.outputNodeId]?.text : null;
        const text = Array.isArray(values) && values.length === 1 && typeof values[0] === 'string'
          && values[0].trim() && values[0].length <= 131072 && !values[0].includes('\0') ? values[0] : null;
        if (job.text !== text) { job.text = text; changed = true; }
      }
      if (trackedJob(job)) {
        const tracker = executionTracker(job), seen = historyMessages.get(tracker) || new Set();
        historyMessages.set(tracker, seen);
        for (const [type, details] of messages) {
          const signature = JSON.stringify([type, details]); if (seen.has(signature)) continue;
          seen.add(signature);
          // History repeatedly includes execution_start. Recover fills a missing
          // start time without resetting the node progress already seen on WS.
          if (type === 'execution_start') tracker.event('recover', { ...details, prompt_id: id });
          else if (!['execution_success', 'execution_error', 'execution_interrupted'].includes(type)) tracker.event(type, { ...details, prompt_id: id });
        }
        if (['complete', 'failed', 'canceled'].includes(status)) {
          previews.clear(item.id, id, { keepBase: status === 'complete' && !job.files?.some(file => file.type === 'output' && file.kind === 'images') });
          tracker.event({ complete: 'execution_success', failed: 'execution_error', canceled: 'execution_interrupted' }[status], { prompt_id: id, timestamp: Date.parse(job.finishedAt) });
          job.progress = tracker.snapshot();
        }
      }
      if (interrupted || record.status?.status_str === 'error' || record.status?.completed) {
        if (!job.outputsFinalized || job.outputParserVersion !== RESULT_FILES_VERSION) changed = true;
        job.outputsFinalized = true; job.outputParserVersion = RESULT_FILES_VERSION;
      }
    }
    if (changed) await save();
    return Object.entries(value).map(([id, record]) => ({ promptId: id, status: record.status || {}, own: state.jobs.some(j => j.environmentId === item.id && j.promptId === id), files: resultFiles(record).map((file, index) => ({ ...file, index, url: `/api/comfy/environments/${item.id}/output?promptId=${encodeURIComponent(id)}&index=${index}` })), workflow: record.prompt?.[2] || null, messages: record.status?.messages || [] })).reverse();
  }
  async function inventory(item) {
    if (!item.root) return { root: '', nodes: [], available: false };
    const root = await realpath(item.root).catch(() => { throw fail(404, 'The configured ComfyUI folder is unavailable.'); });
    const main = await stat(join(root, 'main.py')).catch(() => null); if (!main?.isFile()) throw fail(400, 'The folder does not contain a ComfyUI main.py.');
    const entries = await readdir(join(root, 'custom_nodes'), { withFileTypes: true }).catch(() => []);
    const nodes = await Promise.all(entries.filter(e => !e.name.startsWith('.') && e.name !== '__pycache__').map(async e => ({ name: e.name, directory: e.isDirectory(), disabled: e.name.endsWith('.disabled'), hasRequirements: await stat(join(root, 'custom_nodes', e.name, 'requirements.txt')).then(s => s.isFile()).catch(() => false), hasInstallScript: await stat(join(root, 'custom_nodes', e.name, 'install.py')).then(s => s.isFile()).catch(() => false) })));
    return { root, nodes, available: true, version: await readFile(join(root, 'comfyui_version.py'), 'utf8').then(text => text.match(/__version__\s*=\s*["']([^"']+)/)?.[1] || '').catch(() => '') };
  }
  let runtime, terminal, nodePackService, catalog, managedSetup;
  const nodePackBusy = id => Boolean(nodePackService?.busy(id));
  const management = await lifecycle.start('management', () => factories.management({ dir, recoveryDir:join(resolve(dataDir),'recovery','comfy'), getEnv: env, saveEnvironments: save, log, onActivity,
    isEnvironmentBusy: id => Boolean(sharedMutationBusy(id) || catalog?.environmentBusy(id) || runtime?.isActive(id) || terminal?.isBusy(id) || nodePackBusy(id) || videoProjects?.busy(id)),
    getEnvironmentActivity: id => ({ runtime: runtime?.activity(id) || { state: 'stopped', owned: false, pid: null }, consoleBusy: Boolean(terminal?.isBusy(id)), maintenanceBusy: nodePackBusy(id) }) }));
  const maintenanceBusy = id => nodePackBusy(id) || management.hasActiveAction(id) || management.jobs().some(job => job.environmentId === id && ['queued', 'running'].includes(job.status));
  const managementBusy = id => Boolean(catalog?.environmentBusy(id)) || maintenanceBusy(id) || sharedMutationBusy(id);
  runtime = await lifecycle.start('runtime', () => factories.runtime({ dir, appRoot, getEnv: env, log, onActivity,
    isClosing: () => stopping || lifecycle.closing,
    isEnvironmentBusy: id => managementBusy(id) || Boolean(terminal?.isBusy(id)) || Boolean(videoProjects?.busy(id)) }));
  terminal = await lifecycle.start('terminal', () => factories.terminal({ dir, getEnv: env, log, isEnvironmentBusy: managementBusy }));
  const catalogExternalBusy = id => maintenanceBusy(id) || sharedMutationBusy(id) || runtime.isActive(id) || terminal.isActive(id) || externalEnvironmentBusy(id)
    || Boolean(videoProjects?.busy(id) || managedSetup?.isEnvironmentBusy?.(id));
  const environmentBusy = id => Boolean(catalog?.environmentBusy(id)) || catalogExternalBusy(id);
  // Node-pack guards run again after acquiring their own root reservation.
  // Observe other owners here without treating that reservation as a conflict.
  const nodePackExternalBusy = id => Boolean(catalog?.environmentBusy(id) || management.hasActiveAction(id)
    || management.jobs().some(job => job.environmentId === id && ['queued', 'running'].includes(job.status))
    || sharedMutationBusy(id) || runtime.isActive(id) || terminal.isActive(id) || externalEnvironmentBusy(id) || videoProjects?.busy(id));
  nodePackService = await lifecycle.start('node-pack', () => factories.nodePack({
    pack: createComfyNodePack({bundleDir: fileURLToPath(new URL('../resources/awiw-comfy-nodes', import.meta.url)),recoveryDir:join(resolve(dataDir),'recovery','awiw-nodes')}),
    getEnvironment: env, getEnvironments:()=>state.environments, request, isBusy: nodePackExternalBusy, runtimeActive: id => runtime.isActive(id), onActivity,
  }));
  const imageService = factories.image({ getEnvironment: env, request, check, validateExecutionBinding, submit: submitWorkflow, listJobs: listImageJobs, getJob: getImageJob,
    resolveRemixProvenance: (environmentId, proof, prompt) => {
      const service = imageRemix();
      if (typeof service?.resolveProvenance !== 'function') throw fail(409, 'Image remix provenance is unavailable.');
      return service.resolveProvenance(environmentId, proof, prompt);
    } });
  const musicService = await lifecycle.start('music', () => factories.music({ getEnvironment: env, request, check, validateExecutionBinding, submit: submitWorkflow, listJobs: listMusicJobs, getJob: getMusicJob }));
  const radioService = await lifecycle.start('radio', () => factories.radio({ getEnvironment: env, request, check, validateExecutionBinding, submit: submitWorkflow, listJobs: listRadioJobs, getJob: getRadioJob, audioAssets: radioAudioAssets }));
  async function readImageJobFile(environmentId, promptId, index) {
    if (!Number.isSafeInteger(index) || index < 0) throw fail(400, 'Choose a recorded generated image.');
    const job = await getImageJob(environmentId, promptId), file = job.files?.[index];
    if (!file || !/\.(png|jpe?g|webp|avif)$/i.test(file.filename)) throw fail(404, 'This job does not contain the selected still image.');
    const key = createHash('sha256').update(JSON.stringify([environmentId, promptId, file])).digest('hex'), cached = join(dir, 'results', key);
    try {
      const handle = await open(cached, 'r');
      try { if ((await handle.stat()).size > EDIT_MAX_BYTES) throw fail(413, 'Use an image smaller than 64 MiB.'); return { buffer: await handle.readFile(), name: file.filename }; }
      finally { await handle.close(); }
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    const parameters = new URLSearchParams({ filename: file.filename, subfolder: file.subfolder, type: file.type });
    const result = await request(env(environmentId), `view?${parameters}`, { binary: true, maxBytes: EDIT_MAX_BYTES });
    await writeFile(cached, result.buffer, { flag: 'wx' }).catch(error => { if (error.code !== 'EEXIST') throw error; });
    return { buffer: result.buffer, name: file.filename };
  }
  const imageEditService = await lifecycle.start('image-edits', () => factories.imageEdits({ directory: join(dir, 'image-edits'), getEnvironment: env, validateExecutionBinding,
    request, check, submit: submitWorkflow, getJob: getImageJob, readJobFile: readImageJobFile, readGalleryImage, promptAssist,
    readResourceAssessment: async (id, engine) => {
      const [host, fresh] = await Promise.all([resourceMonitor.snapshot(), check(env(id))]);
      return assessImageEditResources({ engine, connection: fresh, host, launchConfig: runtime.modelHubConfig(id), launchContext: runtime.modelHubContext(id) });
    } }));
  const videoSources = await lifecycle.start('video-sources', () => factories.videoSources({ directory: join(dir, 'video-sources'), getEnvironment: env,
    request, readGalleryImage, readJobFile: readImageJobFile }));
  const videoStorage = await lifecycle.start('video-storage', () => factories.videoStorage({ getContext: id => ({ environment: publicEnv(env(id)),
    launchConfig: runtime.modelHubConfig(id), launchContext: runtime.modelHubContext(id) }) }));
  const videoService = await lifecycle.start('video', () => factories.video({ getEnvironment: env, request, check, validateExecutionBinding, submit: submitWorkflow,
    listJobs: listVideoJobs, getJob: getVideoJob, sources: videoSources, storageInspector: videoStorage, assertModelNoticeAcknowledged: modelNotices.assertAcknowledged }));
  const videoPromptService = await lifecycle.start('video-prompt', () => factories.videoPrompt({ getEnvironment: env, request, check,
    submit: submitWorkflow, getJob: getVideoPromptJob, sources: videoSources,
    cancelJob: async (environmentId, promptId) => {
      const job = await getVideoPromptJob(environmentId, promptId);
      if (['complete', 'failed', 'canceled'].includes(job.status)) return { promptId, requested: false, status: job.status };
      return cancelOwnedJob(env(environmentId), promptId);
    } }));
  const videoIdeasRuntime = await lifecycle.start('video-ideas-runtime', () => factories.videoIdeasRuntime({ getEnvironment: env, request, check,
    submit: submitWorkflow, sources: videoSources,
    getJob: async (environmentId, promptId) => {
      const job = await getComposerJob(environmentId, promptId, 'composer-video-ideas');
      return job.status === 'complete' && !job.outputsFinalized ? { ...job, status: 'running' } : job;
    },
    cancelJob: async (environmentId, promptId) => {
      await getComposerJob(environmentId, promptId, 'composer-video-ideas');
      return cancelOwnedJob(env(environmentId), promptId);
    } }));
  const imageRemixRuntime = await lifecycle.start('image-remix-runtime', () => factories.imageRemixRuntime({ getEnvironment: env, request, check,
    purpose: 'image-remix', submit: submitWorkflow, sources: videoSources,
    getJob: async (environmentId, promptId) => {
      const job = await getComposerJob(environmentId, promptId, 'composer-image-remix');
      return job.status === 'complete' && !job.outputsFinalized ? { ...job, status: 'running' } : job;
    },
    cancelJob: async (environmentId, promptId) => {
      await getComposerJob(environmentId, promptId, 'composer-image-remix');
      return cancelOwnedJob(env(environmentId), promptId);
    } }));
  const videoOutputCache = await lifecycle.start('video-output-cache', () => factories.videoOutputCache({ directory: join(dir, 'results'),
    getJob: getRawVideoJob, getEnvironment: env, validateUrl: validateComfyUrl }));
  const getUpscaleJob = (id, promptId) => getComposerJob(id, promptId, 'composer-video-upscale');
  const upscaleCache = await lifecycle.start('video-upscale-cache', () => factories.videoUpscaleOutputCache({ directory: join(dir, 'video-upscale-results'),
    getJob: getUpscaleJob, getEnvironment: env, validateUrl: validateComfyUrl, ephemeral: true, maxBytes: 64 * 1024 * 1024, timeoutMs: 60000 }));
  videoUpscale = await lifecycle.start('video-upscale', () => factories.videoUpscale({ getEnvironment: env, request, check, submit: submitWorkflow,
    getJob: getUpscaleJob, resolveOutput: upscaleCache.resolve, cancelJob: (id, promptId) => cancelOwnedJob(env(id), promptId) }));
  const upscaleMedia = await lifecycle.start('video-upscale-media', () => factories.videoUpscaleMedia({ processWindow: videoUpscale.processWindow }));
  const videoAudioSources = await lifecycle.start('video-audio-sources', () => factories.videoAudioSources({ directory: join(dir, 'video-audio-sources') }));
  const videoProjectMedia = await lifecycle.start('video-project-media', () => factories.videoProjectMedia({ directory: join(dir, 'video-project-media'),
    resolveJobFile: videoOutputCache.resolve, resolveAssetFile: resolveGalleryVideo,
    resolveAudioFile: async (environmentId, source) => {
      env(environmentId);
      if (source?.kind === 'upload') return videoAudioSources.resolve(environmentId, source.uploadId);
      if (source?.kind === 'asset' && typeof resolveGalleryAudio === 'function') return resolveGalleryAudio(source.assetId);
      throw fail(400, 'Choose a registered or uploaded audio source.');
    },
    upscale: { validate: videoUpscale.validate, run: videoUpscale.run, processClip: upscaleMedia.processClip } }));
  videoDelivery = await factories.videoDelivery({ directory: join(dir, 'video-deliveries'), media: videoProjectMedia,
    getJob: getRawVideoJob, getOutputLocation: async id => imageOutputLocation(env(id), await check(env(id))) });
  lifecycle.register('video-delivery', () => deliveryClosing || videoDelivery.close());
  const videoMemory = createComfyVideoMemory({ getEnvironment: env, request,
    isBusy: id => Boolean(videoProjects?.busy(id) || videoUpscale?.busy(id) || videoService.isPreparing?.(id) || videoPromptService.isPreparing?.(id) || videoIdeasRuntime.isPreparing?.(id) || imageRemixRuntime.isPreparing?.(id) || musicService.isPreparing?.(id) || radioService.isPreparing?.(id) || pendingSubmissions.get(id)?.count) });
  videoProjects = await factories.videoProjects({ directory: join(dir, 'video-projects'), getEnvironment: env, validateExecutionBinding,
    generate: videoService.generate, getJob: getVideoJob, listJobs: listVideoJobs,
    cancelJob: (environmentId, promptId) => cancelOwnedJob(env(environmentId), promptId),
    sources: videoSources, media: videoProjectMedia, validateUpscale: videoUpscale.validate, releaseMemory: videoMemory.release, onActivity, assertModelNoticeAcknowledged: modelNotices.assertAcknowledged });
  lifecycle.register('video-projects', () => projectsClosing || videoProjects.close());
  videoService.projects = videoProjects;
  videoService.upscale = Object.freeze({ catalog: videoUpscale.catalog, validate: videoUpscale.validate });
  async function cancelOwnedJob(item, promptId) {
    const job = state.jobs.find(j => j.environmentId === item.id && j.promptId === promptId);
    if (!job) throw fail(403, 'Only jobs submitted by AWIW can be canceled here.');
    if (executionManager && !job.executionBinding) throw Object.assign(fail(409,
      'The originating installation for this job was not recorded. Cancellation cannot be sent to the current installation.'), { code:'execution_owner_unverified' });
    const beforeMutation = () => job.executionBinding ? validateExecutionBinding(item.id, job.executionBinding) : Promise.resolve();
    await beforeMutation();
    const targeted = async () => {
      await beforeMutation();
      return request(item, `api/jobs/${encodeURIComponent(promptId)}/cancel`, { method: 'POST', body: {} });
    };
    const queueState = queue => queue.queue_running?.some(row => row[1] === promptId) ? 'running' : queue.queue_pending?.some(row => row[1] === promptId) ? 'queued' : null;
    let legacy = false, legacyDelete = false, result;
    try { result = await targeted(); }
    catch (error) { if (![404, 405].includes(error.upstreamStatus)) throw error; legacy = true; }
    let queue = await request(item, 'queue'), current = queueState(queue);
    if (legacy) {
      if (current === 'running') throw fail(409, 'This ComfyUI version does not support canceling a specific running job. AWIW will not interrupt unrelated jobs.');
      if (current === 'queued') {
        await beforeMutation();
        await request(item, 'queue', { method: 'POST', body: { delete: [promptId] } });
        legacyDelete = true;
        // Older /queue responds 200 even when the entry already started. Never
        // finalize cancellation from that acknowledgment alone.
        queue = await request(item, 'queue'); current = queueState(queue);
      }
    } else if (result?.cancelled === false && current) {
      // A pending entry can start during Comfy's own cancellation snapshot.
      // Retry its exact ID once; never use a global interruption fallback.
      result = await targeted(); queue = await request(item, 'queue'); current = queueState(queue);
    }
    await beforeMutation();
    await history(item, promptId);
    const terminal = ['complete', 'failed', 'canceled'].includes(job.status);
    if (!terminal && current) {
      job.status = current; delete job.activityUnverified; await save();
      if (legacy || result?.cancelled === false) throw fail(409, current === 'running'
        ? 'The job started before it could be removed. It is still running; this request did not stop it.'
        : 'The job is still queued. Its cancellation was not confirmed; try again.');
    } else if (!terminal && !current && (legacyDelete || result?.cancelled === true)) {
      job.status = 'canceled'; job.finishedAt = new Date().toISOString(); delete job.activityUnverified;
      if (trackedJob(job)) {
        job.outputsFinalized = true; executionTracker(job).event('execution_interrupted', { prompt_id: promptId, timestamp: Date.now() }); job.progress = executionTracker(job).snapshot();
      }
      await save();
    } else if (!terminal && !current) throw fail(409, 'The job is no longer queued, and ComfyUI did not confirm cancellation. Refresh its status.');
    const requested = legacy ? job.status === 'canceled' : result?.cancelled !== false;
    if (requested) previews.cancel(item.id, promptId);
    else if (terminal) previews.clear(item.id, promptId);
    log(item.id, 'execution', requested ? 'Cancellation requested.' : 'Job already finished.', { promptId });
    return { requested, job: composerJob(job) ? composerJobSnapshot(job) : structuredClone(job) };
  }
  function assertReady() {
    if (stopping || lifecycle.closing) throw fail(503, 'ComfyUI services are shutting down.');
  }
  function operationInput(body) {
    assertReady();
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw fail(400, 'A ComfyUI request must be a JSON object.');
    return structuredClone(body);
  }
  async function readQueue(environmentId) {
    assertReady();
    const item = env(environmentId), queue = await request(item, 'queue');
    if(!Array.isArray(queue?.queue_running)||!Array.isArray(queue?.queue_pending))throw fail(502,'ComfyUI did not confirm its generation queue.');
    const rows = (values, status) => (values || []).map(row => ({ number: row[0], promptId: row[1], status,
      own: state.jobs.some(job => job.environmentId === item.id && job.promptId === row[1]) }));
    let changed = false;
    for (const [entries, status] of [[queue.queue_running, 'running'], [queue.queue_pending, 'queued']]) {
      for (const row of entries || []) {
        const job = state.jobs.find(job => job.environmentId === item.id && job.promptId === row[1]);
        if (job && (job.status !== status || job.activityUnverified)) {
          delete job.activityUnverified; job.status = status; job.observedAt = new Date().toISOString(); changed = true;
        }
      }
    }
    if (changed) await save();
    return { items: [...rows(queue.queue_running, 'running'), ...rows(queue.queue_pending, 'pending')],
      connection: structuredClone(publicEnv(item)) };
  }
  async function readEvents({ environmentId } = {}) {
    assertReady();
    const activeIds = [...new Set(state.jobs.filter(job => ['queued', 'running'].includes(job.status) &&
      (!environmentId || job.environmentId === environmentId)).map(job => job.environmentId))].slice(0, 4);
    await Promise.allSettled(activeIds.map(id => history(env(id))));
    return structuredClone({ items: logs.filter(row => !environmentId || row.environmentId === environmentId),
      jobs: [...state.jobs.slice(-100), ...management.jobs()].filter(job => !environmentId || job.environmentId === environmentId) });
  }
  async function readOutput(environmentId, { promptId, index } = {}) {
    assertReady();
    const item = env(environmentId);
    if (!promptId || !Number.isInteger(index) || index < 0) throw fail(400, 'Choose a recorded output.');
    const job = state.jobs.find(job => job.environmentId === item.id && job.promptId === promptId);
    const file = job?.files?.[index] || (await history(item, promptId)).find(record => record.promptId === promptId)?.files[index];
    if (!file) throw fail(404, 'The requested result is not in ComfyUI history.');
    const mime = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp',
      '.gif': 'image/gif', '.avif': 'image/avif', '.mp4': 'video/mp4', '.webm': 'video/webm',
      '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.flac': 'audio/flac', '.ogg': 'audio/ogg' }[extname(file.filename).toLowerCase()];
    if (!mime) throw fail(415, 'This output format cannot be previewed.');
    return openCachedOutput(item, promptId, file, mime);
  }
  catalog = createComfyCatalog({ getState: () => state, save, commitEnvironments: stateCommit.commitEnvironments, getEnvironment: env,
    publicEnvironment: publicEnv, live, isEnvironmentBusy: catalogExternalBusy, request, onEnvironmentRegistered,
    setupSystemInspector, setupInstallationInspector, checkEnvironment: check, isClosing: () => stopping || lifecycle.closing });
  const { environments, workflows } = catalog;
  lifecycle.register('catalog', () => catalog.close());
  managedSetup = await lifecycle.start('managed-setup', () => factories.managedSetup({
    dir, appRoot, systemInspector: setupSystemInspector,
    pack: createComfyNodePack({ bundleDir: fileURLToPath(new URL('../resources/awiw-comfy-nodes', import.meta.url)) }),
    getEnvironments: () => environments.list(),
    getManagedModelPaths: async () => discoverManagedComfyModelPaths({
      sources: typeof library?.listSources === 'function' ? [
        ...await library.listSources({ scope: 'models' }), ...await library.listSources({ scope: 'components' }),
      ] : [],
      componentRoots: typeof library?.listComponentRoots === 'function' ? await library.listComponentRoots() : [],
    }),
      registerLocal: body => environments.registerLocal(body, {setup:body.setup}),
    startRuntime: async (id, profile) => {
      const config = { ...runtime.modelHubConfig(id), memory: profile === 'cpu' ? 'cpu' : 'automatic' };
      const options = await runtime.operations.readLaunchOptions({ environmentId: id });
      const name = 'AWIW managed runtime', existing = options.presets.find(item => !item.builtin && item.name === name);
      const saved = await runtime.operations.updateLaunchPreset({ environmentId: id, action: 'save', name, config,
        ...(existing ? { id: existing.id } : {}) });
      await runtime.operations.updateLaunchPreset({ environmentId: id, action: 'default', id: saved.selectedPresetId });
      return runtime.operations.startRuntime({ environmentId: id, presetId: saved.selectedPresetId });
    },
    stopRuntime: id => runtime.activity(id).owned ? runtime.operations.stopRuntime({ environmentId: id }) : Promise.resolve(),
    onActivity,
  }));
  const environmentMcpHttp = createComfyEnvironmentMcpHttpHandler({ operations: environments });
  const environmentOperation = operation => async (id, ...args) => {
    assertReady();
    return structuredClone(await operation(env(id), ...args));
  };
  const execution = {
    check: environmentOperation(check), schema: environmentOperation(item => request(item, 'object_info')),
    inventory: environmentOperation(inventory), history: environmentOperation(history), queue: readQueue,
    submit: async (id, value = {}) => {
      const body = operationInput(value);
      return structuredClone(await submitWorkflow(env(id), { workflow: body.workflow || body.prompt, name: body.name }));
    },
    cancel: async (id, value = {}) => {
      const body = operationInput(value);
      return structuredClone(await cancelOwnedJob(env(id), body.promptId));
    },
    prepareLoraTransfer: async (id, value = {}) => {
      const body = operationInput(value);
      return prepareComfyLoraTransfer({ environment: env(id), library, request, body });
    },
    events: readEvents, output: readOutput,
  };
  const inspection = createComfyInspectionOperations({ getEnvironment: env, request, isClosing: () => stopping || lifecycle.closing });
  const inspectionHttp = createComfyInspectionHttpHandler({ operations: inspection });
  async function observeOwnedJobs(item, selected) {
    const observations = new Map();
    await Promise.all(selected.map(async job => {
      const checkedAt = new Date().toISOString();
      try {
        const found = (await history(item, job.promptId)).some(record => record.promptId === job.promptId);
        observations.set(job.promptId, { state: found ? 'history' : 'missing', checkedAt });
      } catch { observations.set(job.promptId, { state: 'unavailable', checkedAt }); }
    }));
    const waiting = selected.filter(job => ['queued', 'running'].includes(job.status) && observations.get(job.promptId)?.state === 'missing');
    if (waiting.length) {
      try {
        const queue = await readQueue(item.id);
        for (const job of waiting) {
          const row = queue.items.find(row => row.promptId === job.promptId);
          if (row) observations.set(job.promptId, { state: row.status === 'pending' ? 'queued' : 'running', checkedAt: new Date().toISOString() });
        }
      } catch { for (const job of waiting) observations.set(job.promptId, { state: 'unavailable', checkedAt: new Date().toISOString() }); }
    }
    return observations;
  }
  const jobs = createComfyJobOperations({ getState: () => state, getEnvironment: env, save, submitWorkflow, cancelOwnedJob, assertWorkflowAllowed,
    observeJobs: observeOwnedJobs, getProgress: job => executionStates.get(`${job.environmentId}:${job.promptId}`)?.snapshot() || job.progress,
    isClosing: () => stopping || lifecycle.closing });
  lifecycle.register('jobs', () => jobs.close());
  const coreHttp = createComfyHttpHandler({ environments, workflows, execution, jobs });
  async function handle({ method, path, query, body = {}, signal }) {
    if(method==='GET' && path==='/api/comfy/environments')await executionManager?.refresh();
    const healthRoute = /^\/api\/comfy\/environments\/([^/]+)\/health$/.exec(path);
    if (healthRoute) {
      if (method !== 'GET') throw fail(405, 'ComfyUI health is read-only.');
      let id; try { id = decodeURIComponent(healthRoute[1]); } catch { throw fail(400, 'Choose a valid ComfyUI environment identifier.'); }
      return { data: await readHealth(id) };
    }
    const previewRoute = /^\/api\/comfy\/environments\/([^/]+)\/preview$/.exec(path);
    if (previewRoute) {
      assertReady();
      if (!['GET', 'HEAD'].includes(method)) throw fail(405, 'Generation previews are read-only.');
      const item = env(previewRoute[1]);
      const values = query instanceof URLSearchParams ? Object.fromEntries(query) : query || {};
      if (query instanceof URLSearchParams && [...query.keys()].length !== new Set(query.keys()).size
        || !values || typeof values !== 'object' || Array.isArray(values) || ![Object.prototype, null].includes(Object.getPrototypeOf(values))
        || Reflect.ownKeys(values).some(key => typeof key !== 'string' || !['promptId', 'revision'].includes(key)
          || !Object.getOwnPropertyDescriptor(values, key).enumerable || !Object.hasOwn(Object.getOwnPropertyDescriptor(values, key), 'value'))
        || typeof values.promptId !== 'string' || values.promptId.length > 200 || typeof values.revision !== 'string' || values.revision.length > 40) throw fail(400, 'Choose one owned prompt and preview revision.');
      const frame = previews.read(item.id, values.promptId, connectionIdentity(item), values.revision);
      if (frame) return frame;
      const identity = connectionIdentity(item), file = previews.readBase(item.id, values.promptId, identity, values.revision);
      if (!file) throw fail(404, 'No current preview is available for this generation.');
      const selected = JSON.stringify([item.id, values.promptId, identity, values.revision]);
      if (!basePreviewPending.has(selected)) {
        if (basePreviewPending.size >= 8) throw fail(429, 'Base image preview delivery is busy. Try again.');
        const operation = (async () => {
          const parameters = new URLSearchParams(file);
          const result = await request(item, `view?${parameters}`, { binary: true, maxBytes: BASE_PREVIEW_MAX_BYTES, reportErrors: false });
          const mime = result.type?.split(';')[0].trim().toLowerCase();
          if (!validComfyPreviewImage(result.buffer, mime, BASE_PREVIEW_MAX_BYTES)) throw fail(502, 'ComfyUI did not return a valid base image preview.');
          return { buffer: result.buffer, mime, kind: 'base' };
        })();
        basePreviewPending.set(selected, operation);
        operation.then(() => basePreviewPending.delete(selected), () => basePreviewPending.delete(selected));
      }
      const result = await basePreviewPending.get(selected);
      if (!currentConnection(item, identity) || !previews.readBase(item.id, values.promptId, identity, values.revision))
        throw fail(404, 'This base image preview is no longer current.');
      return result;
    }
    if (lifecycle.closing && path.startsWith('/api/comfy')) throw fail(503, 'ComfyUI services are shutting down.');
    if (!path.startsWith('/api/comfy')) return null;
    const setupResult = await managedSetup.handle({ method, path, query, body, signal }); if (setupResult) return setupResult;
    const noticeResult = await modelNotices.handle({ method, path, body }); if (noticeResult) return noticeResult;
    const environmentResult = await environmentMcpHttp({ method, path, query, body, signal }); if (environmentResult) return environmentResult;
    const inspected = await inspectionHttp({ method, path, query, body, signal }); if (inspected) return inspected;
    const memoryResult = await videoMemory.handle({ method, path, body }); if (memoryResult) return memoryResult;
    const audioRoute = /^\/api\/comfy\/environments\/([^/]+)\/video\/audio\/(sources|probe)$/.exec(path);
    if (audioRoute) {
      const environmentId = decodeVideoEnvironment(audioRoute[1]); env(environmentId);
      if (method !== 'POST') throw fail(405, 'This audio input action requires POST.');
      if (audioRoute[2] === 'probe') return { data: await videoProjectMedia.probeAudio(environmentId, { ...body, signal }) };
      const uploaded = await videoAudioSources.put(environmentId, body);
      try { return { status: 201, data: { ...uploaded, ...await videoProjectMedia.probeAudio(environmentId, { source: uploaded.source, signal }) } }; }
      catch (error) { await videoAudioSources.discard(environmentId, uploaded.source.uploadId).catch(() => {}); throw error; }
    }
    const projectResult = await videoProjects.handle({ method, path, query, body }); if (projectResult) return projectResult;
    const upscaleResult = await videoUpscale.handle({ method, path, body }); if (upscaleResult) return upscaleResult;
    const projectSource = /^\/api\/comfy\/environments\/([^/]+)\/video\/project-(?:audio-)?sources\//.exec(path);
    if (projectSource) env(decodeVideoEnvironment(projectSource[1]));
    const projectMediaResult = await videoProjectMedia.handle({ method, path, query, body }); if (projectMediaResult) return projectMediaResult;
    const editResult = await imageEditService.handle({ method, path, body }); if (editResult) return editResult;
    const imageResult = await imageService.handle({ method, path, body }); if (imageResult) return imageResult;
    const radioResult = await radioService.handle({ method, path, body }); if (radioResult) return radioResult;
    const musicResult = await musicService.handle({ method, path, body }); if (musicResult) return musicResult;
    const videoPromptResult = await videoPromptService.handle({ method, path, body }); if (videoPromptResult) return videoPromptResult;
    const videoResult = await videoService.handle({ method, path, body }); if (videoResult) return videoResult;
    const nodePackResult = await nodePackService.handle({method, path, body, query}); if (nodePackResult) return nodePackResult;
    const resourceResult = await resourceHttp({ method, path, signal }); if (resourceResult) return resourceResult;
    if (method === 'POST' && /\/review$/.test(path) && body.kind === 'install') {
      throw fail(410, 'This legacy installation command is unavailable. Use Install with AWIW in Launcher or register an existing ComfyUI installation.');
    }
    const launched = await runtime.handle({ method, path, query, body, signal }); if (launched) return launched;
    const consoleResult = await terminal.handle({ method, path, query, body, signal }); if (consoleResult) return consoleResult;
    const managed = await management.handle({ method, path, query, body, signal }); if (managed) return managed;
    const coreResult = await coreHttp({ method, path, query, body, signal }); if (coreResult) return coreResult;
    throw fail(404, 'Unknown ComfyUI action.');
  }
  const observationWindow = createComfyObservationWindow();
  let observing = false;
  observer = setInterval(async () => {
    if (observing || stopping) return;
    const pending = state.jobs.filter(job => ['queued', 'running'].includes(job.status)
      || trackedJob(job) && !job.outputsFinalized && ['complete', 'failed', 'canceled'].includes(job.status));
    const ids = [...new Set(pending.map(job => job.environmentId))].slice(0, 4);
    if (!ids.length) return;
    observing = true;
    try {
      observation = Promise.allSettled(ids.map(async id => {
        const item = env(id); await history(item);
        const remaining = pending.filter(job => job.environmentId === id && trackedJob(job)
          && (['queued', 'running'].includes(job.status) || !job.outputsFinalized));
        await refreshComposerJobs(item, observationWindow.select(id, remaining));
      }));
      await observation;
    } finally { observing = false; }
  }, 5000);
  observer.unref?.();
  return {
    attachExecutionManager: (manager,{excludedOperations=()=>[]}={}) => { executionManager=manager;excludedExecutionOperations=excludedOperations; },
    prepareDefault: () => managedSetup.prepareDefault(),
    managedSetupInfo: () => managedSetup.info(),
    executionAdmissionBusy: (id, kind='environment-mutation') => kind==='generation' ? maintenanceBusy(id) : environmentBusy(id),
    environments, workflows, execution, inspection, jobs, runtime: runtime.operations, resources,
    management: management.operations, terminal: terminal.operations,
    images: imageService, imageEdits: imageEditService, videos: videoService, videoPrompts: videoPromptService, videoIdeasRuntime, imageRemixRuntime, music: musicService, radio: radioService,
    async isImageEditPromptBusy(id) {
      const queue = await request(env(id), 'queue');
      if (!Array.isArray(queue.queue_running) || !Array.isArray(queue.queue_pending)) throw fail(502, 'ComfyUI did not confirm an idle generation queue.');
      return Boolean(queue.queue_running.length || queue.queue_pending.length || pendingSubmissions.get(id)?.count
        || videoProjects?.busy(id) || videoService.isPreparing?.(id) || videoPromptService.isPreparing?.(id) || videoIdeasRuntime.isPreparing?.(id) || imageRemixRuntime.isPreparing?.(id)
        || musicService.isPreparing?.(id) || radioService.isPreparing?.(id));
    },
    async isImageEditGuidanceBusy(id) {
      // Managed image understanding also works while Comfy is offline. When a
      // reachable environment is generating, protect its shared host memory.
      env(id);
      for (const item of state.environments) {
        if (pendingSubmissions.get(item.id)?.count || videoProjects?.busy(item.id) || videoUpscale?.busy(item.id)
          || videoService.isPreparing?.(item.id) || videoPromptService.isPreparing?.(item.id) || videoIdeasRuntime.isPreparing?.(item.id)
          || imageRemixRuntime.isPreparing?.(item.id) || musicService.isPreparing?.(item.id) || radioService.isPreparing?.(item.id)) return true;
        if (live.get(item.id)?.connection !== 'connected') continue;
        const queue = await request(item, 'queue');
        if (!Array.isArray(queue.queue_running) || !Array.isArray(queue.queue_pending)) throw fail(502, 'ComfyUI did not confirm an idle generation queue.');
        if (queue.queue_running.length || queue.queue_pending.length) return true;
      }
      return false;
    },
    listEnvironments: environments.list,
    getModelHubEnvironment: id => ({ environment: environments.get(id), launchConfig: runtime.modelHubConfig(id), launchContext: runtime.modelHubContext(id) }),
    activityJobs: () => [...state.jobs, ...management.jobs(), ...(managedSetup?.activityJobs?.() || [])].map(job => ({ ...job,
      environmentName: state.environments.find(item => item.id === job.environmentId)?.name || job.environmentName || 'Removed environment' })),
    activityRuns: () => runtime.activityRuns().map(job => ({ ...job,
      environmentName: state.environments.find(item => item.id === job.environmentId)?.name || job.name || 'Removed environment' })),
    handle, stop, close: () => lifecycle.close(),
  };
  } catch (error) { return lifecycle.rollback(error); }
}
