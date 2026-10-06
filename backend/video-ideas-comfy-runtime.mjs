import { createHash } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import { graphFor } from './comfy-composer-graph.mjs';
import { validateLocalAiOutput } from './local-ai-runtime.mjs';

export const VIDEO_IDEAS_COMFY_RECIPE_ID = 'video-ai-text-encoder';
export const VIDEO_IDEAS_COMFY_OUTPUT_ID = '4';
export const IMAGE_REMIX_COMFY_RECIPE_ID = 'awiw-image-remix-ai-v1';
export const IMAGE_REMIX_COMFY_OUTPUT_ID = '4';
const purposes = {
  'video-ideas': { label: 'video planning', name: 'Video · AI planning', metadata: 'videoIdeas', recipeId: VIDEO_IDEAS_COMFY_RECIPE_ID, outputNodeId: VIDEO_IDEAS_COMFY_OUTPUT_ID },
  'image-remix': { label: 'image remix', name: 'Image · AI remix', metadata: 'imageRemix', recipeId: IMAGE_REMIX_COMFY_RECIPE_ID, outputNodeId: IMAGE_REMIX_COMFY_OUTPUT_ID },
};
const fail = (code, message, statusCode = 400) => Object.assign(new Error(message), { code, statusCode });
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const fields = node => ({ ...node?.input?.required, ...node?.input?.optional });
const choices = spec => Array.isArray(spec?.[0]) ? spec[0] : spec?.[1]?.options;
const nativeModules = { PrimitiveStringMultiline: 'comfy_extras.nodes_primitive', CLIPLoader: 'nodes', ClipLoaderGGUF: 'custom_nodes.gguf',
  LoadImage: 'nodes', TextGenerate: 'comfy_extras.nodes_textgen', PreviewAny: 'comfy_extras.nodes_preview_any', ImageBatch: 'nodes' };
const acceptedInputs = { PrimitiveStringMultiline: ['value'], CLIPLoader: ['clip_name', 'type', 'device'], ClipLoaderGGUF: ['clip_name', 'type', 'device'],
  LoadImage: ['image'], TextGenerate: ['clip', 'prompt', 'max_length', 'sampling_mode'], PreviewAny: ['source'], ImageBatch: ['image1', 'image2'] };
// File identities come from the selected environment's loader registry. Do not
// infer generative or vision compatibility from an architecture or filename.
const loaderFilename = value => typeof value === 'string' && value.length > 0 && value.length <= 1024
  && !/[\x00-\x1f:]|(?:^|[\\/])\.{1,2}(?:[\\/]|$)/.test(value) && !/^[\\/]|[\\/]$/.test(value);

function compatible(type, node) {
  const input = fields(node);
  if (!node?.input || !Array.isArray(node.output) || node.python_module && node.python_module !== nativeModules[type]
    || Object.keys(node.input.required || {}).some(name => !acceptedInputs[type].includes(name))) return false;
  if (['CLIPLoader', 'ClipLoaderGGUF'].includes(type)) return node.output[0] === 'CLIP' && Array.isArray(choices(input.clip_name))
    && choices(input.type)?.includes('ltxv') && (!input.device || choices(input.device)?.includes('default'));
  if (type === 'PrimitiveStringMultiline') return node.output[0] === 'STRING' && input.value?.[0] === 'STRING' && !input.value?.[1]?.forceInput;
  if (type === 'PreviewAny') return node.output_node === true && node.output[0] === 'STRING' && ['*', 'STRING'].includes(input.source?.[0]);
  if (type === 'LoadImage') return node.output[0] === 'IMAGE' && Array.isArray(choices(input.image));
  if (type === 'ImageBatch') return node.output[0] === 'IMAGE' && input.image1?.[0] === 'IMAGE' && input.image2?.[0] === 'IMAGE';
  const sampling = input.sampling_mode?.[1]?.options?.find(option => option.key === 'on'), nested = { ...sampling?.inputs?.required, ...sampling?.inputs?.optional };
  const expected = { temperature: 'FLOAT', top_k: 'INT', top_p: 'FLOAT', min_p: 'FLOAT', repetition_penalty: 'FLOAT', seed: 'INT' };
  return node.output[0] === 'STRING' && input.clip?.[0] === 'CLIP' && input.prompt?.[0] === 'STRING'
    && input.system_prompt?.[0] === 'STRING' && input.use_default_template?.[0] === 'BOOLEAN'
    && input.max_length?.[0] === 'INT' && input.sampling_mode?.[0] === 'COMFY_DYNAMICCOMBO_V3' && sampling
    && Object.entries(expected).every(([name, type]) => nested[name]?.[0] === type)
    && Object.keys(sampling.inputs?.required || {}).every(name => Object.hasOwn(expected, name));
}

function catalog(environmentId, schemas) {
  const missing = ['PrimitiveStringMultiline', 'TextGenerate', 'PreviewAny', 'LoadImage'].filter(type => !compatible(type, schemas[type]));
  const vision = compatible('LoadImage', schemas.LoadImage) && fields(schemas.TextGenerate).image?.[0] === 'IMAGE';
  if (!vision && !missing.includes('TextGenerate') && fields(schemas.TextGenerate).image?.[0] !== 'IMAGE') missing.push('TextGenerate.image');
  const supportsEndingFrame = Boolean(vision && compatible('ImageBatch', schemas.ImageBatch));
  const files = new Map();
  for (const loader of ['CLIPLoader', 'ClipLoaderGGUF']) {
    const names = choices(fields(schemas[loader]).clip_name);
    for (const filename of (Array.isArray(names) ? names : []).filter(loaderFilename)) if (!files.has(filename)) files.set(filename, loader);
  }
  const models = [...files].map(([filename, loader]) => ({
    id: 'comfy-te-' + createHash('sha256').update(JSON.stringify([environmentId, filename])).digest('hex').slice(0, 32),
    environmentId, name: filename, filename, loader, provider: 'comfy', compatibility: 'unverified', installed: true,
    available: missing.length === 0 && compatible(loader, schemas[loader]),
    // These fields describe the input nodes, not a claim that the model can see.
    vision: { installed: true, available: missing.length === 0 && vision }, supportsEndingFrame,
  }));
  return { ready: models.some(model => model.available), models, reason: missing.length
    ? `The selected ComfyUI needs compatible native nodes: ${missing.join(', ')}.`
    : !models.length ? 'No text encoders are registered in the selected ComfyUI model loaders.'
    : !models.some(model => model.available) ? 'The selected ComfyUI needs a compatible text encoder loader.' : '' };
}

function validateSchema(schema) {
  const invalid = () => { throw fail('invalid-schema', 'Provide a valid JSON object output schema.'); };
  let serialized; try { serialized = JSON.stringify(schema); } catch { invalid(); }
  if (!object(schema) || schema.type !== 'object' || serialized.length > 65536) invalid();
  let count = 0;
  function visit(value, depth = 0) {
    if (!object(value) || depth > 32 || ++count > 4096) invalid();
    const types = Array.isArray(value.type) ? value.type : [value.type];
    if (types.some(type => type !== undefined && !['object', 'array', 'string', 'number', 'integer', 'boolean', 'null'].includes(type))) invalid();
    if (value.required !== undefined && (!Array.isArray(value.required) || value.required.some(name => typeof name !== 'string'))) invalid();
    if (value.properties !== undefined) { if (!object(value.properties)) invalid(); for (const child of Object.values(value.properties)) visit(child, depth + 1); }
    if (value.items !== undefined) visit(value.items, depth + 1);
    if (value.enum !== undefined && (!Array.isArray(value.enum) || !value.enum.length)) invalid();
    for (const key of ['minimum', 'maximum', 'minLength', 'maxLength', 'minItems', 'maxItems']) {
      if (value[key] !== undefined && (!Number.isFinite(value[key]) || !['minimum', 'maximum'].includes(key) && (!Number.isSafeInteger(value[key]) || value[key] < 0))) invalid();
    }
    for (const [min, max] of [['minimum', 'maximum'], ['minLength', 'maxLength'], ['minItems', 'maxItems']]) if (value[min] > value[max]) invalid();
  }
  visit(schema); return serialized;
}

function planningText(messages, schema, hasSource, label) {
  if (!Array.isArray(messages) || !messages.length || messages.length > 64) throw fail('invalid-messages', `Provide ${label} messages.`);
  const system = [], conversation = []; let length = 0, images = 0;
  for (const message of messages) {
    if (!object(message) || !['system', 'user', 'assistant'].includes(message.role)) throw fail('invalid-messages', 'Use system, user or assistant planning messages.');
    const parts = typeof message.content === 'string' ? [{ type: 'text', text: message.content }] : message.content;
    if (!Array.isArray(parts)) throw fail('invalid-messages', 'Use text and registered image references in planning messages.');
    const texts = [];
    for (const part of parts) {
      if (part?.type === 'image_url') { images++; continue; }
      if (part?.type !== 'text' || typeof part.text !== 'string' || part.text.includes('\0')) throw fail('invalid-messages', 'Use text and registered image references in planning messages.');
      length += part.text.length; texts.push(part.text);
    }
    const text = texts.join('\n');
    if (message.role === 'system') system.push(text); else if (text) conversation.push({ role: message.role, text });
  }
  if (length > 256000 || !conversation.length) throw fail('invalid-messages', 'Provide planning text within 256000 characters.');
  if (images && !hasSource) throw fail('invalid-source', 'Choose a registered source image for image planning.');
  const prompt = conversation.length === 1 && conversation[0].role === 'user' ? conversation[0].text
    : conversation.map(message => `[${message.role}]\n${message.text}`).join('\n\n');
  return { prompt, system: system.join('\n\n') + '\n\nReturn exactly one JSON object matching this JSON Schema, without commentary:\n' + schema };
}

// The public recipe keeps TextGenerate=3 and PreviewAny=4 even when image inputs
// need extra nodes. Build in dependency order, then restore those stable IDs.
function compile(schemas, model, text, maxTokens, images, outputNodeId) {
  const entries = [['0', { class_type: 'PrimitiveStringMultiline', inputs: { value: text.system } }],
    ['1', { class_type: model.loader, inputs: { clip_name: model.filename, type: 'ltxv', ...(fields(schemas[model.loader]).device ? { device: 'default' } : {}) } }]];
  if (images[0]) entries.push(['2', { class_type: 'LoadImage', inputs: { image: images[0] } }]);
  if (images[1]) entries.push(['5', { class_type: 'LoadImage', inputs: { image: images[1] } }], ['6', { class_type: 'ImageBatch', inputs: { image1: ['2', 0], image2: ['5', 0] } }]);
  const generator = { clip: ['1', 0], prompt: text.prompt, system_prompt: ['0', 0], use_default_template: true, max_length: maxTokens,
    sampling_mode: 'on', 'sampling_mode.temperature': .7, 'sampling_mode.top_k': 64, 'sampling_mode.top_p': .95,
    'sampling_mode.min_p': .05, 'sampling_mode.repetition_penalty': 1.05, 'sampling_mode.seed': 0,
    ...(images[0] ? { image: [images[1] ? '6' : '2', 0] } : {}) };
  const input = fields(schemas.TextGenerate), sampling = input.sampling_mode[1].options.find(option => option.key === 'on');
  if (sampling.inputs?.optional?.presence_penalty) generator['sampling_mode.presence_penalty'] = 0;
  for (const [name, value] of Object.entries({ thinking: false, mtp: 'off' })) if (input[name]) generator[name] = value;
  entries.push(['3', { class_type: 'TextGenerate', inputs: generator }], [outputNodeId, { class_type: 'PreviewAny', inputs: { source: ['3', 0] } }]);
  const forward = new Map(entries.map(([id], index) => [id, String(index)])), backward = new Map([...forward].map(([id, temporary]) => [temporary, id]));
  const remap = (inputs, ids) => Object.fromEntries(Object.entries(inputs).map(([name, value]) => [name, Array.isArray(value) ? [ids.get(value[0]), value[1]] : value]));
  const prompt = Object.fromEntries(entries.map(([id, entry]) => [forward.get(id), { ...entry, inputs: remap(entry.inputs, forward) }]));
  const graphSchemas = structuredClone(Object.fromEntries([...new Set(entries.map(([, entry]) => entry.class_type))].map(type => [type, schemas[type]])));
  if (images.length) {
    const spec = graphSchemas.LoadImage.input.required.image;
    if (Array.isArray(spec[0])) spec[0] = [...new Set([...spec[0], ...images])];
    else spec[1].options = [...new Set([...spec[1].options, ...images])];
  }
  const graph = graphFor(prompt, graphSchemas);
  for (const node of graph.nodes) node.id = Number(backward.get(String(node.id)));
  for (const link of graph.links) { link[1] = Number(backward.get(String(link[1]))); link[3] = Number(backward.get(String(link[3]))); }
  graph.last_node_id = Math.max(...graph.nodes.map(node => node.id));
  return { prompt: Object.fromEntries(Object.entries(prompt).map(([id, entry]) => [backward.get(id), { ...entry, inputs: remap(entry.inputs, backward) }])), graph };
}

function parseOutput(text, schema) {
  if (typeof text !== 'string' || text.length > 131072 || text.includes('\0')) throw fail('invalid-ai-output', 'The Comfy text encoder did not return valid structured output.', 422);
  let content = text.trim(); const fenced = /^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i.exec(content); if (fenced) content = fenced[1];
  let value; try { value = JSON.parse(content); } catch { throw fail('invalid-ai-output', 'The Comfy text encoder returned invalid JSON.', 422); }
  if (!object(value)) throw fail('invalid-ai-output', 'The Comfy text encoder must return one JSON object.', 422);
  return validateLocalAiOutput(value, schema);
}

export function createVideoIdeasComfyRuntime({ getEnvironment, request, check, submit, getJob, cancelJob, sources, purpose = 'video-ideas', pollMs = 1000, timeoutMs = 600000 }) {
  if (![getEnvironment, request, check, submit, getJob, cancelJob].every(value => typeof value === 'function')
    || !Number.isFinite(pollMs) || pollMs < 0 || !Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new TypeError('Provide the owned Comfy execution callbacks and valid polling limits.');
  if (!Object.hasOwn(purposes, purpose)) throw new TypeError('Choose a supported native text generation purpose.');
  const { label, name, metadata, recipeId, outputNodeId } = purposes[purpose];
  const title = label[0].toUpperCase() + label.slice(1);
  let closed = false, closing; const active = new Set();
  const cancelled = signal => signal.reason?.code === 'generation-timeout' ? signal.reason : fail('generation-cancelled', `${title} was cancelled.`, 499);
  const assertActive = signal => { if (signal.aborted) throw cancelled(signal); };
  function environment(id) {
    if (!identifier(id)) throw fail('invalid-environment', 'Choose a registered ComfyUI environment.');
    const value = getEnvironment(id); if (!value || value.id !== id) throw fail('environment-not-found', 'This ComfyUI environment was not found.', 404);
    return value;
  }
  async function inspect(id, signal) {
    const selected = environment(id), connection = await check(selected); assertActive(signal);
    if (connection?.connection !== 'connected') return { environment: selected, catalog: { ready: false, reason: 'Start the selected ComfyUI environment before using its text encoders.', models: [] } };
    const raw = await request(selected, 'object_info', { signal }); assertActive(signal);
    if (!object(raw)) throw fail('invalid-comfy-catalog', 'ComfyUI returned an invalid node catalog.', 502);
    const schemas = structuredClone(Object.fromEntries(Object.keys(nativeModules).filter(type => raw[type]).map(type => [type, raw[type]])));
    return { environment: selected, schemas, catalog: catalog(id, schemas) };
  }
  function run(id, externalSignal, generating, action) {
    if (closed) return Promise.reject(fail('runtime-closed', `Comfy ${label} is shutting down.`, 503));
    if (externalSignal !== undefined && !(externalSignal instanceof AbortSignal)) return Promise.reject(fail('invalid-signal', 'Provide a valid cancellation signal.'));
    const controller = new AbortController(), signal = externalSignal ? AbortSignal.any([controller.signal, externalSignal]) : controller.signal;
    const record = { id, generating, controller, promptId: null, terminal: false, cancellation: null, promise: null };
    const cancel = () => {
      if (record.promptId && !record.terminal && !record.cancellation) record.cancellation = Promise.resolve().then(() => cancelJob(id, record.promptId));
      record.cancellation?.catch(() => {}); return record.cancellation;
    };
    const onAbort = () => { cancel(); }; signal.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => controller.abort(fail('generation-timeout', `Comfy ${label} timed out.`, 504)), timeoutMs);
    record.promise = Promise.resolve().then(async () => {
      assertActive(signal); const result = await action(signal, record); assertActive(signal); return structuredClone(result);
    }).catch(error => { cancel(); if (signal.aborted) throw cancelled(signal); throw error; }).finally(async () => {
      clearTimeout(timer); signal.removeEventListener('abort', onAbort);
      try { if (signal.aborted) cancel(); await record.cancellation?.catch(() => {}); } finally { active.delete(record); }
    });
    active.add(record); return record.promise;
  }
  function status(id) { return run(id, undefined, false, async signal => (await inspect(id, signal)).catalog); }
  function generate(value) {
    let input, signal;
    try {
      if (!object(value)) throw new Error();
      ({ signal } = value); input = structuredClone(Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'signal')));
    } catch { return Promise.reject(fail('invalid-generation', `Provide ${label} settings.`)); }
    return run(input.environmentId, signal, true, async (signal, record) => {
      const allowed = ['environmentId', 'modelId', 'sourceId', 'messages', 'schema', 'maxTokens', ...(purpose === 'video-ideas' ? ['lastSourceId'] : [])];
      if (Object.keys(input).some(key => !allowed.includes(key))) throw fail('invalid-generation', `Use registered model and image IDs for ${label}.`);
      if (['sourceId', 'lastSourceId'].some(key => input[key] !== undefined && typeof input[key] !== 'string')) throw fail('invalid-source', 'Choose registered starting and ending image IDs.');
      const schemaText = validateSchema(input.schema), sourceId = input.sourceId || '', lastSourceId = input.lastSourceId || '';
      if (sourceId && !identifier(sourceId) || lastSourceId && (!sourceId || !identifier(lastSourceId))) throw fail('invalid-source', 'Choose registered starting and ending images.');
      const text = planningText(input.messages, schemaText, Boolean(sourceId), label);
      const inspected = await inspect(input.environmentId, signal), selected = inspected.catalog.models.find(model => model.id === input.modelId);
      if (!inspected.catalog.ready) throw fail('comfy-ai-unavailable', inspected.catalog.reason, 409);
      if (!selected) throw fail('comfy-ai-model-unavailable', 'Choose a text encoder registered in this ComfyUI environment.', 409);
      if (!selected.available) throw fail('comfy-ai-unavailable', `The loader for "${selected.filename}" is unavailable in this ComfyUI environment.`, 409);
      if (sourceId && !selected.vision.available || lastSourceId && !selected.supportsEndingFrame) throw fail('comfy-ai-vision-unavailable', 'The selected ComfyUI does not provide the native nodes for these reference images.', 409);
      const maxTokens = input.maxTokens ?? 4096, limits = fields(inspected.schemas.TextGenerate).max_length[1] || {};
      if (!Number.isSafeInteger(maxTokens) || maxTokens < Math.max(1, limits.min ?? 1) || maxTokens > Math.min(32768, limits.max ?? 32768)) throw fail('invalid-max-tokens', 'Choose an output token limit supported by the native text encoder.');
      const sourceIds = [sourceId, lastSourceId].filter(Boolean);
      if (sourceIds.length && (typeof sources?.get !== 'function' || typeof sources?.upload !== 'function')) throw fail('comfy-ai-source-unavailable', 'Registered image access is unavailable.', 409);
      for (const id of sourceIds) { await sources.get(input.environmentId, id); assertActive(signal); }
      // Compile first to reject incompatible optional widgets before any upload.
      compile(inspected.schemas, selected, text, maxTokens, sourceIds.map((_, index) => `awiw_video_inputs/verified-${index}.png`), outputNodeId);
      const images = [];
      for (const id of sourceIds) {
        const uploaded = await sources.upload(input.environmentId, id); assertActive(signal);
        if (typeof uploaded !== 'string' || !/^awiw_video_inputs\/[A-Za-z0-9_-]+\.png$/.test(uploaded)) throw fail('invalid-source-upload', 'ComfyUI did not confirm an owned image upload.', 502);
        images.push(uploaded);
      }
      const prepared = compile(inspected.schemas, selected, text, maxTokens, images, outputNodeId); assertActive(signal);
      const result = await submit(inspected.environment, { ...prepared, name, [metadata]: {
        settings: { modelId: selected.id, model: selected.filename, sourceId, ...(purpose === 'video-ideas' ? { lastSourceId } : {}) }, recipeId, outputNodeId } });
      const ids = [result?.prompt_id, result?.promptId, result?.job?.promptId].filter(id => id !== undefined);
      if (!ids.length || ids.some(id => !identifier(id) || id !== ids[0])) throw fail('invalid-comfy-receipt', 'ComfyUI did not confirm an owned prompt ID.', 502);
      record.promptId = ids[0]; assertActive(signal);
      while (true) {
        const job = await getJob(input.environmentId, record.promptId); assertActive(signal);
        if (!job || job.promptId && job.promptId !== record.promptId || job.environmentId && job.environmentId !== input.environmentId) throw fail('invalid-comfy-job', `The ${label} job did not match this request.`, 502);
        if (['complete', 'failed', 'canceled', 'cancelled', 'interrupted'].includes(job.status)) record.terminal = true;
        if (job.status === 'complete') return parseOutput(job.text, input.schema);
        if (['canceled', 'cancelled', 'interrupted'].includes(job.status)) throw fail('generation-cancelled', `${title} was cancelled.`, 499);
        if (job.status === 'failed') {
          throw fail('comfy-ai-generation-failed', `"${selected.filename}" could not complete ${label}. This model may not support text generation or the provided image input. Check the Comfy execution log.`, 502);
        }
        if (!['queued', 'running'].includes(job.status)) throw fail('invalid-comfy-job', `ComfyUI returned an unknown ${label} state.`, 502);
        await pause(pollMs, undefined, { signal }); assertActive(signal);
      }
    });
  }
  return Object.freeze({ status, generate, isPreparing: id => [...active].some(record => record.generating && (id == null || record.id === id)),
    close() { if (!closing) { closed = true; for (const record of active) record.controller.abort(); closing = Promise.allSettled([...active].map(record => record.promise)).then(() => {}); } return closing; } });
}
