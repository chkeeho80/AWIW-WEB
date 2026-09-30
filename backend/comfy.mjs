import { mkdir, readFile, writeFile, rename, open, realpath, stat, readdir, unlink } from 'node:fs/promises';
import { resolve, join, extname } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { lookup } from 'node:dns/promises';
import { normalizeWorkflow, resultFiles, RESULT_FILES_VERSION } from './comfy-workflows.mjs';
import { createComfyManagement } from './comfy-management.mjs';
import { createComfyRuntime } from './comfy-runtime.mjs';
import { createComfyTerminal } from './comfy-terminal.mjs';
import { inspectComfyInstallation } from './comfy-inspection.mjs';
import { inspectComfySystem } from './comfy-system.mjs';
import { createComfyResourceMonitor } from './comfy-resources.mjs';
import { prepareComfyLoraTransfer } from './comfy-lora-transfer.mjs';
import { createComfyNodePack } from './comfy-node-pack.mjs';
import { createComfyNodePackService } from './comfy-node-pack-service.mjs';
import { createComfyImageService, imageOutputLocation } from './comfy-image-service.mjs';
import { createComfyImageEditService } from './comfy-image-edit-service.mjs';
import { createComfyVideoService } from './comfy-video-service.mjs';
import { createComfyMusicService } from './comfy-music-service.mjs';
import { createComfyRadioService } from './comfy-radio-service.mjs';
import { createComfyVideoSources } from './comfy-video-sources.mjs';
import { createComfyVideoProjects } from './comfy-video-projects.mjs';
import { createComfyVideoProjectMedia } from './comfy-video-project-media.mjs';
import { createComfyVideoOutputCache } from './comfy-video-output-cache.mjs';
import { createComfyVideoDelivery } from './comfy-video-delivery.mjs';
import { createComfyVideoMemory } from './comfy-video-memory.mjs';
import { createVideoStorageInspector } from './comfy-video-storage.mjs';
import { videoJobStage } from './comfy-video-stage.mjs';
import { musicJobStage } from './comfy-music-stage.mjs';
import { EDIT_MAX_BYTES } from './comfy-image-edit-assets.mjs';
import { createExecutionState } from '../resources/awiw-comfy-nodes/web/ExecutionProgress/execution_state.js';

const fail = (statusCode, message, details) => Object.assign(new Error(message), { statusCode, details });
const qget = (query, key) => query?.get ? query.get(key) : query?.[key];
const cleanText = (value, max = 300) => String(value ?? '').trim().slice(0, max);
const composerJob = job => ['composer-image', 'composer-video', 'composer-music', 'composer-radio'].includes(job?.origin);
const loopback = host => host === 'localhost' || host === '::1' || /^127\./.test(host);
const forbidden = host => /^(169\.254\.|0\.|224\.|ff|fe[89ab]|::ffff:)/i.test(host) || ['169.254.169.254', 'metadata.google.internal', '0.0.0.0', '::'].includes(host);
export async function validateComfyUrl(value, { resolveDns = true } = {}) {
  let url; try { url = new URL(value); } catch { throw fail(400, 'Enter a valid ComfyUI HTTP or HTTPS address.'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw fail(400, 'Use an HTTP(S) address without embedded credentials, a query, or a fragment.');
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (forbidden(host)) throw fail(400, 'This network address cannot be used for a ComfyUI connection.');
  if (resolveDns && !loopback(host)) {
    const addresses = await lookup(host, { all: true }).catch(() => { throw fail(400, 'The ComfyUI host could not be resolved.'); });
    if (addresses.some(({ address }) => forbidden(address))) throw fail(400, 'This network address cannot be used for a ComfyUI connection.');
  }
  url.pathname = url.pathname.replace(/\/+$/, '') + '/'; return url;
}

export async function createComfyService({ dataDir, library, readGalleryImage, resolveGalleryVideo, radioAudioAssets, setupSystemInspector = inspectComfySystem, setupInstallationInspector = inspectComfyInstallation, resourceMonitor = createComfyResourceMonitor(), onActivity = () => {}, onEnvironmentRegistered = () => {}, externalEnvironmentBusy = () => false }) {
  const activityObserver=onActivity;onActivity=event=>{try{const environment=state.environments.find(e=>e.id===event.data?.environmentId);activityObserver({...event,data:{...event.data,environmentName:environment?.name||event.data?.environmentName||'Removed environment'}});}catch{ /* Logging cannot block the operation. */ }};
  const dir = join(resolve(dataDir), 'comfy'), statePath = join(dir, 'state.json');
  await mkdir(join(dir, 'results'), { recursive: true });
  let state;
  try { state = JSON.parse(await readFile(statePath, 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; state = { environments: [], workflows: [], jobs: [] }; }
  for(const job of state.jobs)if(['queued','running'].includes(job.status))job.activityUnverified=true;
  let saveChain = Promise.resolve();
  const save = () => { const serialized = JSON.stringify(state, null, 2); saveChain = saveChain.then(async () => { await writeFile(statePath + '.tmp', serialized, { mode: 0o600 }); await rename(statePath + '.tmp', statePath);for(const job of JSON.parse(serialized).jobs)onActivity({kind:'comfy-job',data:job}); }); return saveChain; };
  const live = new Map(), logs = [], executionStates = new Map(), pendingSubmissions = new Map();
  const historyMessages = new WeakMap();
  const log = (environmentId, type, message, details) => { logs.push({ id: randomUUID(), at: new Date().toISOString(), environmentId, type, message, ...(details ? { details } : {}) }); if (logs.length > 300) logs.shift(); };
  const env = id => { const item = state.environments.find(e => e.id === id); if (!item) throw fail(404, 'ComfyUI environment not found.'); return item; };
  const publicEnv = item => { const { token, clientId, ...safe } = item; const status = live.get(item.id); return { ...safe, hasToken: Boolean(token), connection: status?.connection || 'unchecked', checkedAt: status?.checkedAt || null, error: status?.error || null, system: status?.system || null, progress: status?.progress || null, websocket: status?.ws?.readyState === 1 }; };

  const requestControllers=new Set();
  const outputCachePending=new Map();
  async function request(item, path, { method = 'GET', body, binary = false, formData, maxBytes } = {}) {
    if (formData) {
      if (!(formData instanceof FormData) || path !== 'upload/image' || method !== 'POST' || body) throw fail(400, 'Only editing image uploads can use multipart requests.');
      let bytes = 0;
      for (const [key, value] of formData) { if (!['image', 'type', 'subfolder', 'overwrite'].includes(key)) throw fail(400, 'Unexpected editing upload field.'); bytes += typeof value === 'string' ? Buffer.byteLength(value) : value.size; }
      if (bytes > EDIT_MAX_BYTES + 1024 || !(formData.get('image') instanceof Blob)) throw fail(413, 'The editing image is too large to upload.');
    }
    const base = await validateComfyUrl(item.url);
    const url = new URL(path.replace(/^\//, ''), base);
    const controller = new AbortController();requestControllers.add(controller); const timer = setTimeout(() => controller.abort(), binary || formData ? 60_000 : 15_000);
    try {
      const response = await fetch(url, { method, redirect: 'manual', signal: controller.signal, headers: { ...(item.token ? { Authorization: `Bearer ${item.token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), 'Comfy-Usage-Source': 'AWIW-WEB' }, ...(formData ? { body: formData } : body ? { body: JSON.stringify(body) } : {}) });
      if (response.status >= 300 && response.status < 400) throw fail(502, 'ComfyUI redirected this request. Configure its final address directly.');
      const limit = binary ? Math.min(maxBytes || 256 * 1024 * 1024, 256 * 1024 * 1024) : 20 * 1024 * 1024;
      if (Number(response.headers.get('content-length')) > limit) throw fail(502, 'The ComfyUI response is too large.');
      const chunks = []; let total = 0;
      for await (const chunk of response.body || []) { total += chunk.length; if (total > limit) { controller.abort(); throw fail(502, 'The ComfyUI response is too large.'); } chunks.push(chunk); }
      const buffer = Buffer.concat(chunks);
      let payload; if (!binary || !response.ok) { try { payload = buffer.length ? JSON.parse(buffer.toString()) : {}; } catch { if (!binary && response.ok) throw fail(502, 'ComfyUI returned an invalid response.'); } }
      if (!response.ok) { const message = payload?.error?.message || payload?.error || `ComfyUI returned HTTP ${response.status}.`; const error = fail(response.status === 400 ? 400 : 502, typeof message === 'string' ? message : JSON.stringify(message), payload?.node_errors); error.upstreamStatus = response.status; log(item.id, 'error', error.message, payload?.node_errors); throw error; }
      return binary ? { buffer, type: response.headers.get('content-type') } : payload;
    } catch (error) { if (error.statusCode) throw error; throw fail(502, error.name === 'AbortError' ? 'The ComfyUI request timed out.' : 'ComfyUI could not be reached at its configured address.'); }
    finally { clearTimeout(timer);requestControllers.delete(controller); }
  }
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
    const schemas = await request(item, 'object_info');
    const normalized = normalizeWorkflow(body.prompt || body.workflow, schemas);
    const graph = body.graph && Array.isArray(body.graph.nodes) ? body.graph : normalized.graph;
    const missing = Object.entries(normalized.prompt).filter(([, node]) => !schemas[node.class_type]).map(([id, node]) => `${id}: ${node.class_type}`);
    if (missing.length) throw fail(400, `Required nodes are missing: ${missing.join(', ')}`);
    await check(item);
    if (live.get(item.id)?.connection !== 'connected') throw fail(502, 'ComfyUI must be connected before submitting a workflow.');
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
      result = await request(item, 'prompt', { method: 'POST', body: {
        prompt: normalized.prompt, client_id: item.clientId,
        ...(graph && body.video?.settings?.output?.embedWorkflow !== false ? { extra_data: { extra_pnginfo: { workflow: graph } } } : {}),
      } });
      if (!result.prompt_id) throw fail(502, 'ComfyUI did not confirm a prompt ID.');
    } catch (error) { release(null); throw error; }
    const job = { id: result.prompt_id, promptId: result.prompt_id, environmentId: item.id, kind: 'execution', status: 'queued', name: cleanText(body.name, 160) || 'Workflow', submittedAt: new Date().toISOString() };
    const composer = body.radio || body.music || body.video || body.image;
    if (composer) Object.assign(job, {
      origin: body.radio ? 'composer-radio' : body.music ? 'composer-music' : body.video ? 'composer-video' : 'composer-image', recipeId: composer.recipeId,
      ...(body.image?.purpose ? { purpose: body.image.purpose, edit: structuredClone(body.image.edit) } : {}),
      settings: JSON.parse(JSON.stringify(composer.settings)), prompt: structuredClone(normalized.prompt), graph: JSON.parse(JSON.stringify(graph)), files: [],
      outputNodeIds: Object.entries(normalized.prompt).filter(([, node]) => schemas[node.class_type]?.output_node).map(([id]) => id),
    });
    state.jobs.push(job);
    const projectJobs = videoProjects?.referencedPromptIds() || new Set();
    state.jobs = state.jobs.filter((value, index) => index >= state.jobs.length - 2000 || projectJobs.has(value.promptId));
    if (composer) executionTracker(job);
    release(result.prompt_id);
    await save(); log(item.id, 'execution', 'Workflow submitted.', { promptId: result.prompt_id });
    return { ...result, ...(composer ? { job: composerJobSnapshot(job) } : {}) };
  }
  function composerJobSnapshot(job, detail = false) {
    const { prompt, graph, outputNodeIds, ...safe } = job;
    const progress = executionStates.get(`${job.environmentId}:${job.promptId}`)?.snapshot() || job.progress || null;
    const stage = job.origin === 'composer-video' ? videoJobStage({ ...job, progress }) : job.origin === 'composer-music' ? musicJobStage({ ...job, progress }) : null;
    return structuredClone({ ...safe, progress, ...(stage ? { stage } : {}), createdAt: job.submittedAt, ...(detail ? { prompt, graph } : {}) });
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
    if (!job) throw fail(404, `This Composer ${origin === 'composer-radio' ? 'Radio' : origin === 'composer-music' ? 'Music' : origin === 'composer-video' ? 'Video' : 'Image'} job does not belong to the selected environment.`);
    const error = await refreshComposerJobs(item, [job]);
    return { ...composerJobSnapshot(job, true), ...(error ? { connectionError: error } : {}) };
  }
  const listImageJobs = environmentId => listComposerJobs(environmentId, 'composer-image');
  const getImageJob = (environmentId, promptId) => getComposerJob(environmentId, promptId, 'composer-image');
  const listRadioJobs = environmentId => listComposerJobs(environmentId, 'composer-radio');
  const getRadioJob = (environmentId, promptId) => getComposerJob(environmentId, promptId, 'composer-radio');
  const listMusicJobs = environmentId => listComposerJobs(environmentId, 'composer-music');
  const getMusicJob = (environmentId, promptId) => getComposerJob(environmentId, promptId, 'composer-music');
  let videoDelivery;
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
    const current = live.get(item.id); if (!current) return;
    const job = state.jobs.find(j => j.environmentId === item.id && j.promptId === (data.prompt_id || current.activePromptId));
    if (data.prompt_id && !job) {
      if (type === 'execution_start') current.activePromptId = null;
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
    if (job && ['execution_start', 'executing', 'progress', 'progress_state'].includes(type)) current.activePromptId = job.promptId;
    if (composerJob(job)) {
      const tracker = executionTracker(job);
      if (!(job.status === 'canceled' && type === 'execution_error')) tracker.event(type, { ...data, prompt_id: job.promptId });
      if (type === 'execution_start') job.startedAt = Number.isFinite(data.timestamp) ? new Date(data.timestamp).toISOString() : new Date().toISOString();
      if (['execution_success', 'execution_error', 'execution_interrupted'].includes(type)) job.progress = tracker.snapshot();
    }
    if (type === 'progress') current.progress = { value: data.value, max: data.max, node: data.node, promptId: data.prompt_id || job?.promptId };
    if (type === 'executing') current.progress = data.node ? { node: data.node, promptId: data.prompt_id || job?.promptId } : null;
    if (['execution_start', 'execution_success', 'execution_error', 'execution_interrupted'].includes(type)) {
      if (job) {
        delete job.activityUnverified;
        const nextStatus = { execution_start: 'running', execution_success: 'complete', execution_error: 'failed', execution_interrupted: 'canceled' }[type];
        if (!(job.status === 'canceled' && nextStatus === 'failed')) job.status = nextStatus;
        if (type !== 'execution_start') job.finishedAt = new Date().toISOString();
        if (data.exception_message && job.status !== 'canceled') job.error = data.exception_message;
        if (persist) void save();
      }
      log(item.id, type.includes('error') ? 'error' : 'execution', type, { promptId: data.prompt_id, node: data.node_id, message: data.exception_message });
      if (type !== 'execution_start' && current.activePromptId === job?.promptId) current.activePromptId = null;
    }
  }
  function attachEvents(item) {
    const current = live.get(item.id); if (!current || current.ws?.readyState === 1 || current.ws?.readyState === 0 || item.token) return;
    const url = new URL('ws', item.url); url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'; url.searchParams.set('clientId', item.clientId);
    const ws = new WebSocket(url); current.ws = ws;
    ws.addEventListener('message', event => {
      if (typeof event.data !== 'string' || event.data.length > 1_000_000) return;
      try { const { type, data = {} } = JSON.parse(event.data); receiveExecutionEvent(item, type, data); }
      catch { /* Non-JSON preview packets are not forwarded. */ }
    });
    ws.addEventListener('error', () => {});
  }
  async function check(item) {
    try {
      const system = await request(item, 'system_stats');
      if (!system?.system || !Array.isArray(system.devices)) throw fail(502, 'This address did not return a ComfyUI system response.');
      const previous = live.get(item.id) || {};
      Object.assign(previous, { connection: 'connected', error: null, system, checkedAt: new Date().toISOString() });
      live.set(item.id, previous); attachEvents(item);
      log(item.id, 'connection', 'Connected to ComfyUI.');
    } catch (error) { const old = live.get(item.id); old?.ws?.close(); live.set(item.id, { connection: 'disconnected', checkedAt: new Date().toISOString(), error: error.message }); log(item.id, 'error', error.message); }
    return publicEnv(item);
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
      if (composerJob(job)) {
        const files = resultFiles(record).map((file, index) => ({ ...file, index, url: `/api/comfy/environments/${item.id}/output?promptId=${encodeURIComponent(id)}&index=${index}` }));
        if (JSON.stringify(files) !== JSON.stringify(job.files)) { job.files = files; changed = true; }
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
          tracker.event({ complete: 'execution_success', failed: 'execution_error', canceled: 'execution_interrupted' }[status], { prompt_id: id, timestamp: Date.parse(job.finishedAt) });
          job.progress = tracker.snapshot();
          if (interrupted || record.status?.status_str === 'error' || record.status?.completed) {
            if (!job.outputsFinalized || job.outputParserVersion !== RESULT_FILES_VERSION) changed = true;
            job.outputsFinalized = true; job.outputParserVersion = RESULT_FILES_VERSION;
          }
        }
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
  let runtime, terminal, nodePackService, videoProjects;
  const nodePackBusy = id => Boolean(nodePackService?.busy(id));
  const management = await createComfyManagement({ dir, getEnv: env, saveEnvironments: save, log, onActivity,
    isEnvironmentBusy: id => Boolean(runtime?.isActive(id) || terminal?.isBusy(id) || nodePackBusy(id) || videoProjects?.busy(id)),
    getEnvironmentActivity: id => ({ runtime: runtime?.activity(id) || { state: 'stopped', owned: false, pid: null }, consoleBusy: Boolean(terminal?.isBusy(id)), maintenanceBusy: nodePackBusy(id) }) });
  const managementBusy = id => nodePackBusy(id) || management.hasActiveAction(id) || management.jobs().some(job => job.environmentId === id && ['queued', 'running'].includes(job.status));
  runtime = await createComfyRuntime({ dir, getEnv: env, log, onActivity, isEnvironmentBusy: id => managementBusy(id) || Boolean(terminal?.isBusy(id)) || Boolean(videoProjects?.busy(id)) });
  terminal = await createComfyTerminal({ dir, getEnv: env, log, isEnvironmentBusy: managementBusy });
  const environmentBusy = id => managementBusy(id) || runtime.isActive(id) || terminal.isActive(id) || externalEnvironmentBusy(id) || Boolean(videoProjects?.busy(id));
  nodePackService = createComfyNodePackService({
    pack: createComfyNodePack({bundleDir: fileURLToPath(new URL('../resources/awiw-comfy-nodes', import.meta.url))}),
    getEnvironment: env, getEnvironments:()=>state.environments, request, isBusy: environmentBusy, runtimeActive: id => runtime.isActive(id), onActivity,
  });
  const imageService = createComfyImageService({ getEnvironment: env, request, check, submit: submitWorkflow, listJobs: listImageJobs, getJob: getImageJob });
  const musicService = createComfyMusicService({ getEnvironment: env, request, check, submit: submitWorkflow, listJobs: listMusicJobs, getJob: getMusicJob });
  const radioService = createComfyRadioService({ getEnvironment: env, request, check, submit: submitWorkflow, listJobs: listRadioJobs, getJob: getRadioJob, audioAssets: radioAudioAssets });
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
  const imageEditService = await createComfyImageEditService({ directory: join(dir, 'image-edits'), getEnvironment: env,
    request, check, submit: submitWorkflow, getJob: getImageJob, readJobFile: readImageJobFile, readGalleryImage });
  const videoSources = await createComfyVideoSources({ directory: join(dir, 'video-sources'), getEnvironment: env,
    request, readGalleryImage, readJobFile: readImageJobFile });
  const videoStorage = createVideoStorageInspector({ getContext: id => ({ environment: publicEnv(env(id)),
    launchConfig: runtime.modelHubConfig(id), launchContext: runtime.modelHubContext(id) }) });
  const videoService = createComfyVideoService({ getEnvironment: env, request, check, submit: submitWorkflow,
    listJobs: listVideoJobs, getJob: getVideoJob, sources: videoSources, storageInspector: videoStorage });
  const videoOutputCache = await createComfyVideoOutputCache({ directory: join(dir, 'results'),
    getJob: getRawVideoJob, getEnvironment: env, validateUrl: validateComfyUrl });
  const videoProjectMedia = await createComfyVideoProjectMedia({ directory: join(dir, 'video-project-media'),
    resolveJobFile: videoOutputCache.resolve, resolveAssetFile: resolveGalleryVideo });
  videoDelivery = await createComfyVideoDelivery({ directory: join(dir, 'video-deliveries'), media: videoProjectMedia,
    getJob: getRawVideoJob, getOutputLocation: async id => imageOutputLocation(env(id), await check(env(id))) });
  const videoMemory = createComfyVideoMemory({ getEnvironment: env, request,
    isBusy: id => Boolean(videoProjects?.busy(id) || videoService.isPreparing?.(id) || musicService.isPreparing?.(id) || radioService.isPreparing?.(id) || pendingSubmissions.get(id)?.count) });
  videoProjects = await createComfyVideoProjects({ directory: join(dir, 'video-projects'), getEnvironment: env,
    generate: videoService.generate, getJob: getVideoJob, listJobs: listVideoJobs,
    cancelJob: (environmentId, promptId) => cancelOwnedJob(env(environmentId), promptId),
    sources: videoSources, media: videoProjectMedia, releaseMemory: videoMemory.release, onActivity });
  videoService.projects = videoProjects;
  async function cancelOwnedJob(item, promptId) {
    const job = state.jobs.find(j => j.environmentId === item.id && j.promptId === promptId);
    if (!job) throw fail(403, 'Only jobs submitted by AWIW can be canceled here.');
    const targeted = () => request(item, `api/jobs/${encodeURIComponent(promptId)}/cancel`, { method: 'POST', body: {} });
    const queueState = queue => queue.queue_running?.some(row => row[1] === promptId) ? 'running' : queue.queue_pending?.some(row => row[1] === promptId) ? 'queued' : null;
    let legacy = false, legacyDelete = false, result;
    try { result = await targeted(); }
    catch (error) { if (![404, 405].includes(error.upstreamStatus)) throw error; legacy = true; }
    let queue = await request(item, 'queue'), current = queueState(queue);
    if (legacy) {
      if (current === 'running') throw fail(409, 'This ComfyUI version does not support canceling a specific running job. AWIW will not interrupt unrelated jobs.');
      if (current === 'queued') {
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
    await history(item, promptId);
    const terminal = ['complete', 'failed', 'canceled'].includes(job.status);
    if (!terminal && current) {
      job.status = current; delete job.activityUnverified; await save();
      if (legacy || result?.cancelled === false) throw fail(409, current === 'running'
        ? 'The job started before it could be removed. It is still running; this request did not stop it.'
        : 'The job is still queued. Its cancellation was not confirmed; try again.');
    } else if (!terminal && !current && (legacyDelete || result?.cancelled === true)) {
      job.status = 'canceled'; job.finishedAt = new Date().toISOString(); delete job.activityUnverified;
      if (composerJob(job)) {
        job.outputsFinalized = true; executionTracker(job).event('execution_interrupted', { prompt_id: promptId, timestamp: Date.now() }); job.progress = executionTracker(job).snapshot();
      }
      await save();
    } else if (!terminal && !current) throw fail(409, 'The job is no longer queued, and ComfyUI did not confirm cancellation. Refresh its status.');
    const requested = legacy ? job.status === 'canceled' : result?.cancelled !== false;
    log(item.id, 'execution', requested ? 'Cancellation requested.' : 'Job already finished.', { promptId });
    return { requested, job: composerJob(job) ? composerJobSnapshot(job) : structuredClone(job) };
  }
  async function handle({ method, path, query, body = {} }) {
    if (!path.startsWith('/api/comfy')) return null;
    const memoryResult = await videoMemory.handle({ method, path, body }); if (memoryResult) return memoryResult;
    const projectResult = await videoProjects.handle({ method, path, body }); if (projectResult) return projectResult;
    const projectSource = /^\/api\/comfy\/environments\/([^/]+)\/video\/project-sources\//.exec(path);
    if (projectSource) env(decodeURIComponent(projectSource[1]));
    const projectMediaResult = await videoProjectMedia.handle({ method, path, query, body }); if (projectMediaResult) return projectMediaResult;
    const editResult = await imageEditService.handle({ method, path, body }); if (editResult) return editResult;
    const imageResult = await imageService.handle({ method, path, body }); if (imageResult) return imageResult;
    const radioResult = await radioService.handle({ method, path, body }); if (radioResult) return radioResult;
    const musicResult = await musicService.handle({ method, path, body }); if (musicResult) return musicResult;
    const videoResult = await videoService.handle({ method, path, body }); if (videoResult) return videoResult;
    const nodePackResult = await nodePackService.handle({method, path, body}); if (nodePackResult) return nodePackResult;
    if (path === '/api/comfy/system/resources') {
      if (method !== 'GET') throw fail(405, 'Resource snapshots are read-only.');
      return { data: await resourceMonitor.snapshot() };
    }
    if (path.startsWith('/api/comfy/setup/') && method === 'POST' && (!body || typeof body !== 'object' || Array.isArray(body))) throw fail(400, 'A setup request must be a JSON object.');
    if (method === 'POST' && path === '/api/comfy/setup/system') return { data: await setupSystemInspector({ path: body.path }) };
    if (method === 'POST' && path === '/api/comfy/setup/inspect') return { data: await setupInstallationInspector({ path: body.path, python: body.python }) };
    if (method === 'POST' && path === '/api/comfy/setup/register') {
      // Recheck the selected files at registration; a browser snapshot is not proof.
      const inspected = await setupInstallationInspector({ path: body.root || body.path, python: body.python });
      if (!inspected.python.exists || !inspected.python.path) throw fail(400, 'Choose the Python executable used by this ComfyUI installation, then analyze the folder again.');
      let address;
      if (body.url) {
        address = await validateComfyUrl(body.url, { resolveDns: false });
        if (!['127.0.0.1', 'localhost', '[::1]'].includes(address.hostname) || address.protocol !== 'http:' || address.pathname !== '/') throw fail(400, 'Registration uses a local ComfyUI port.');
      }
      const port = Number(body.port ?? (address ? address.port || 80 : 8188));
      if (!Number.isInteger(port) || port < 1 || port > 65535) throw fail(400, 'Choose a local port between 1 and 65535.');
      const canonical = value => process.platform === 'win32' ? value.toLowerCase() : value;
      for (const item of state.environments) {
        if (item.id === body.id || !item.root) continue;
        const root = await realpath(item.root).catch(() => item.root);
        if (canonical(root) === canonical(inspected.root)) throw fail(409, 'This ComfyUI folder is already registered. Select its environment to edit it.');
      }
      return handle({ method: 'POST', path: '/api/comfy/environments', body: {
        id: body.id, name: body.name, root: inspected.root, python: inspected.python.path,
        url: `http://127.0.0.1:${port}/`,
      } });
    }
    if (method === 'POST' && /\/review$/.test(path) && body.kind === 'install') {
      throw fail(410, 'Use the official installation guide in Launcher, then register the installed ComfyUI folder. AWIW no longer installs a new ComfyUI environment.');
    }
    const launched = await runtime.handle({ method, path, query, body }); if (launched) return launched;
    const consoleResult = await terminal.handle({ method, path, query, body }); if (consoleResult) return consoleResult;
    const managed = await management.handle({ method, path, query, body }); if (managed) return managed;
    if (path === '/api/comfy/environments') {
      if (method === 'GET') return { data: { items: state.environments.map(publicEnv) } };
      if (method === 'POST') {
        const url = await validateComfyUrl(body.url), id = cleanText(body.id, 100), existing = id ? env(id) : null;
        const effectiveToken = body.token === undefined ? existing?.token || '' : cleanText(body.token, 4000);
        if (effectiveToken && url.protocol !== 'https:' && !loopback(url.hostname.replace(/^\[|\]$/g, ''))) throw fail(400, 'A remote connection with a token requires HTTPS.');
        if (existing && environmentBusy(existing.id)) throw fail(409, 'Finish the environment action, stop its owned runtime and end open console sessions before editing this connection.');
        const item = { id: existing?.id || randomUUID(), clientId: existing?.clientId || randomUUID(), name: cleanText(body.name, 120) || 'ComfyUI', url: url.href, root: cleanText(body.root, 32000), python: cleanText(body.python, 32000), token: body.token === undefined ? existing?.token || '' : cleanText(body.token, 4000), createdAt: existing?.createdAt || new Date().toISOString() };
        if (existing) { const old = live.get(id); old?.ws?.close(); live.delete(id); state.environments[state.environments.indexOf(existing)] = item; } else state.environments.push(item);
        await save(); await onEnvironmentRegistered(publicEnv(item)); return { status: existing ? 200 : 201, data: publicEnv(item) };
      }
    }
    if (path === '/api/comfy/workflows') {
      if (method === 'GET') return { data: { items: state.workflows } };
      if (method === 'POST') {
        let normalized; if (Array.isArray(body.workflow?.nodes)) { const schemas = await request(env(body.environmentId), 'object_info'); normalized = normalizeWorkflow(body.workflow, schemas); } else normalized = normalizeWorkflow(body.workflow || body.prompt);
        const existing = body.id ? state.workflows.find(w => w.id === body.id) : null;
        if (body.id && !existing) throw fail(404, 'Saved workflow not found.');
        const item = { id: existing?.id || randomUUID(), name: cleanText(body.name, 160) || 'Untitled workflow', ...normalized, updatedAt: new Date().toISOString() };
        if (existing) state.workflows[state.workflows.indexOf(existing)] = item; else state.workflows.push(item);
        await save(); return { status: existing ? 200 : 201, data: item };
      }
    }
    const workflow = path.match(/^\/api\/comfy\/workflows\/([^/]+)$/);
    if (workflow && method === 'DELETE') { const index = state.workflows.findIndex(w => w.id === workflow[1]); if (index < 0) throw fail(404, 'Saved workflow not found.'); state.workflows.splice(index, 1); await save(); return { data: { removed: true } }; }
    if (path === '/api/comfy/events' && method === 'GET') {
      const activeIds=[...new Set(state.jobs.filter(j=>['queued','running'].includes(j.status)&&(!qget(query,'environmentId')||j.environmentId===qget(query,'environmentId'))).map(j=>j.environmentId))].slice(0,4);
      await Promise.allSettled(activeIds.map(id=>history(env(id))));
      return { data: { items: logs.filter(l => !qget(query, 'environmentId') || l.environmentId === qget(query, 'environmentId')), jobs: [...state.jobs.slice(-100), ...management.jobs()].filter(j => !qget(query, 'environmentId') || j.environmentId === qget(query, 'environmentId')) } };
    }
    const loraTransfer = path.match(/^\/api\/comfy\/environments\/([^/]+)\/lora-transfer$/);
    if (loraTransfer && method === 'POST') return { data: await prepareComfyLoraTransfer({ environment: env(loraTransfer[1]), library, request, body }) };
    const handoff = path.match(/^\/api\/comfy\/environments\/([^/]+)\/workspace-workflow$/);
    if (handoff && method === 'POST') {
      const item = env(handoff[1]), workflow = body.workflow;
      if (!workflow || typeof workflow !== 'object' || Array.isArray(workflow) || JSON.stringify(workflow).length > 3_500_000) throw fail(400, 'Provide a ComfyUI workflow up to 3.5 MB.');
      if (!Array.isArray(workflow.nodes)) normalizeWorkflow(workflow);
      const name = cleanText(body.name || 'Workflow', 80).replace(/[^\p{L}\p{N}._ -]/gu, '_');
      const destination = `workflows/AWIW/${name}-${randomUUID().slice(0,8)}.json`;
      await request(item, 'userdata/' + encodeURIComponent(destination) + '?overwrite=false', { method:'POST', body:workflow });
      return { status:201, data:{ path:destination } };
    }
    const match = path.match(/^\/api\/comfy\/environments\/([^/]+)(?:\/(check|schema|queue|history|submit|cancel|output|inventory))?$/);
    if (match) {
      const item = env(match[1]), action = match[2];
      if (!action && method === 'DELETE') { if (environmentBusy(item.id)) throw fail(409, 'Stop the owned runtime, end console sessions and wait for environment actions before removing this connection.'); live.get(item.id)?.ws?.close(); live.delete(item.id); state.environments = state.environments.filter(e => e.id !== item.id); await save(); return { data: { removed: true } }; }
      if (!action && method === 'GET') return { data: publicEnv(item) };
      if (action === 'check' && method === 'POST') return { data: await check(item) };
      if (action === 'schema' && method === 'GET') return { data: { nodes: await request(item, 'object_info') } };
      if (action === 'inventory' && method === 'GET') return { data: await inventory(item) };
      if (action === 'queue' && method === 'GET') {
        const queue = await request(item, 'queue'), rows = (values, status) => (values || []).map(row => ({ number: row[0], promptId: row[1], status, own: state.jobs.some(j => j.environmentId === item.id && j.promptId === row[1]) }));
        let changed = false; for (const [entries, status] of [[queue.queue_running, 'running'], [queue.queue_pending, 'queued']]) for (const row of entries || []) { const job = state.jobs.find(j => j.environmentId === item.id && j.promptId === row[1]); if (job && (job.status !== status || job.activityUnverified)) { delete job.activityUnverified; job.status = status; job.observedAt = new Date().toISOString(); changed = true; } } if (changed) await save();
        return { data: { items: [...rows(queue.queue_running, 'running'), ...rows(queue.queue_pending, 'pending')], connection: publicEnv(item) } };
      }
      if (action === 'history' && method === 'GET') return { data: { items: await history(item, qget(query, 'promptId')) } };
      if (action === 'submit' && method === 'POST') {
        return { status: 202, data: await submitWorkflow(item, { workflow: body.workflow || body.prompt, name: body.name }) };
      }
      if (action === 'cancel' && method === 'POST') {
        return { data: await cancelOwnedJob(item, body.promptId) };
      }
      if (action === 'output' && ['GET', 'HEAD'].includes(method)) {
        const promptId = qget(query, 'promptId'), index = Number(qget(query, 'index'));
        if (!promptId || !Number.isInteger(index) || index < 0) throw fail(400, 'Choose a recorded output.');
        const ownedComposerJob = state.jobs.find(job => job.environmentId === item.id && job.promptId === promptId && composerJob(job));
        const file = ownedComposerJob?.files?.[index] || (await history(item, promptId)).find(r => r.promptId === promptId)?.files[index];
        if (!file) throw fail(404, 'The requested result is not in ComfyUI history.');
        const mime = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif', '.mp4': 'video/mp4', '.webm': 'video/webm', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.flac': 'audio/flac', '.ogg': 'audio/ogg' }[extname(file.filename).toLowerCase()];
        if (!mime) throw fail(415, 'This output format cannot be previewed.');
        return openCachedOutput(item,promptId,file,mime);
      }
    }
    throw fail(404, 'Unknown ComfyUI action.');
  }
  let observing=false,stopping=false,observation=Promise.resolve();
  const observer=setInterval(async()=>{if(observing||stopping)return;const pending=state.jobs.filter(j=>['queued','running'].includes(j.status)||composerJob(j)&&!j.outputsFinalized&&['complete','failed','canceled'].includes(j.status));const ids=[...new Set(pending.map(j=>j.environmentId))].slice(0,4);if(!ids.length)return;observing=true;try{observation=Promise.allSettled(ids.map(async id=>{const item=env(id);await history(item);await refreshComposerJobs(item,pending.filter(j=>j.environmentId===id&&composerJob(j)));}));await observation;}finally{observing=false;}},5000);observer.unref?.();
  return { images:imageService, imageEdits:imageEditService, videos:videoService, music:musicService, radio:radioService, listEnvironments:()=>state.environments.map(publicEnv), getModelHubEnvironment:id=>({environment:publicEnv(env(id)),launchConfig:runtime.modelHubConfig(id),launchContext:runtime.modelHubContext(id)}), activityJobs:()=>[...state.jobs,...management.jobs()].map(j=>({...j,environmentName:state.environments.find(e=>e.id===j.environmentId)?.name||j.environmentName||'Removed environment'})),activityRuns:()=>runtime.activityRuns().map(j=>({...j,environmentName:state.environments.find(e=>e.id===j.environmentId)?.name||j.name||'Removed environment'})),handle, async close() { stopping=true;await nodePackService.close();clearInterval(observer);const projectsClosing=videoProjects.close(),deliveryClosing=videoDelivery.close();for(const controller of requestControllers)controller.abort();await Promise.allSettled([...outputCachePending.values()]);await videoOutputCache.close();await projectsClosing;await deliveryClosing;await videoProjectMedia.close();await videoStorage.close();await imageEditService.close();await musicService.close();await radioService.close();await videoService.close();await observation;for (const value of live.values()) value.ws?.close(); await resourceMonitor.close(); await runtime.close(); await terminal.close(); await management.close(); return saveChain; } };
}
