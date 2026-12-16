import { graphFor } from './comfy-composer-graph.mjs';
import { fail as appFail } from './app-error.mjs';

export const VIDEO_PROMPT_OUTPUT_NODE_ID = '4';
export const VIDEO_PROMPT_RECIPE_ID = 'ltx-prompt-assist';
export const VIDEO_PROMPT_SYSTEM_PROMPT = `Write a practical English image-to-video prompt for the supplied first frame. The purpose is to direct what happens over time, not to caption a still image.

Ground the opening in the visible image: begin with its subjects, identity, objects, setting, lighting, style and composition. Preserve any environment and appearance details that the user did not ask to change. A requested change of pose, position, viewpoint or lighting must unfold from that starting state; do not freeze the requested action by preserving its initial pose or spatial position throughout. Mention only enough existing detail to identify the moving subject. Do not spend sentences listing appearance, colors, clothing or background objects already established by the image. Do not add people, props, scenery or transformations just to make the shot eventful.

The user's motion request is authoritative, including requests for stillness, a static camera, specific dialogue or a different pace. Retain those directions and any supplied dialogue literally; translate the surrounding prompt to English. An optional current scene prompt must not replace the visible subject or override a separate motion request. When there is no separate motion request, preserve any action, sequence, stillness, camera direction or timing already authored in that included scene prompt; those directions take priority over an automatic proposal. Adapt any incompatible appearance details to the actual starting image while keeping applicable authored action. Propose new action only when neither included text supplies action or temporal direction, such as a scene prompt that only describes appearance.

Physical grounding comes before proposing motion. An inanimate object resting on a table, shelf, floor or other dry support remains in its exact position and keeps its shape unless the user requests movement or a visible physical cause supports it. Do not make it slide, drift, float, sail, spin, levitate or move by itself. Never invent an unseen breeze, water, a pushing hand, a motor, a collision or a new obstacle to justify object movement. For example, a paper boat resting on a tabletop stays on that same spot: change the camera view, not the boat's position. The fact that an object could move in a different setting is not evidence that it can move in this image.

Only when no action is supplied in either included text, choose one clear development that is physically supported by the visible subject and setting. For a clearly visible person or animal, the main event must be one observable subject action with progression and a visible settling point or return: the subject changes its head direction, gaze, posture or another physically plausible part of its pose, then completes or eases out of that action. A living subject staying perfectly still while the camera moves is not an automatic action proposal. Breathing, blinking or fur/hair flutter alone is also insufficient when a meaningful action was requested; choose a small coherent subject action instead. Keep the change feasible for the visible pose and duration, with no unnecessary travel or props. Only when the focal subject is a stationary inanimate object without a visible cause for movement, use camera-only motion: a modest push-in or lateral camera move reveals its existing shape while the object and other objects remain fixed. Do not substitute subject movement for camera movement or create a collision as an ending. Follow any camera direction the user gave; otherwise choose a simple treatment that supports, rather than replaces, the subject action.

Keep backgrounds and supporting objects unchanged unless the user requests their movement or the image clearly shows a natural physical basis for it. Painted, printed, illustrated or decorative background shapes remain static artwork: a depicted splash, brushstroke, cloud or motion line is not a real moving substance. Do not invent swirling paint, moving patterns, floating particles, wind or background animation as decoration or as a substitute for the focal subject's action. A request for a fixed camera must remain a fixed camera; do not compensate by animating a static backdrop.

Keep the action feasible within the supplied clip duration. Describe its natural progression in chronological present-tense prose, with clear direction, speed and a visible outcome. Use one continuous take beginning at the supplied frame unless the user explicitly requests a transition. Avoid invented timestamps, numbered stages, cut lists or a large chain of actions. Explicitly requested stillness must remain still; do not add motion to satisfy this guidance.

Follow the supplied audio setting. When audio is disabled, add no sound, ambience or music descriptions. Keep an explicitly provided line of dialogue exact without inventing extra speech. When audio is enabled, add only brief sounds relevant to the action or setting; never invent dialogue, lyrics or music unless requested.

Return only one concise flowing paragraph, usually three to five sentences and about 45–90 words. Prioritize the central action and its progression, then the camera treatment and any enabled relevant audio. No title, analysis, image inventory, Markdown or explanation. Every sentence must help direct the video.`;
const documentation = 'https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_extras/nodes_textgen.py';
const fail = (code, message) => appFail(400, message, code);
const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const fields = schema => ({ ...schema?.input?.required, ...schema?.input?.optional });
const choices = spec => Array.isArray(spec?.[0]) ? spec[0] : spec?.[1]?.options;
const basename = name => name.split(/[\\/]/).pop().toLowerCase();
const installedGemma = name => typeof name === 'string' && /^(?:gemma[-_]?3[-_]12b[-_]it|gemma[-_]?4(?:[-_]|\d)).*\.safetensors$/i.test(basename(name));
const nativeModules = { PrimitiveStringMultiline: 'comfy_extras.nodes_primitive', CLIPLoader: 'nodes', LoadImage: 'nodes', TextGenerateLTX2Prompt: 'comfy_extras.nodes_textgen', PreviewAny: 'comfy_extras.nodes_preview_any' };
const requiredInputs = { PrimitiveStringMultiline: ['value'], CLIPLoader: ['clip_name', 'type'], LoadImage: ['image'], TextGenerateLTX2Prompt: ['clip', 'prompt', 'max_length', 'sampling_mode'], PreviewAny: ['source'] };

function compatible(type, schema) {
  const inputs = fields(schema);
  if (!schema?.input || !Array.isArray(schema.output) || schema.python_module && schema.python_module !== nativeModules[type]
    || Object.keys(schema.input.required || {}).some(name => !requiredInputs[type].includes(name))) return false;
  if (type === 'CLIPLoader') return schema.output[0] === 'CLIP' && Array.isArray(choices(inputs.clip_name))
    && choices(inputs.type)?.includes('ltxv') && (!inputs.device || choices(inputs.device)?.includes('default'));
  if (type === 'LoadImage') return schema.output[0] === 'IMAGE' && Array.isArray(choices(inputs.image));
  if (type === 'PrimitiveStringMultiline') return schema.output[0] === 'STRING' && inputs.value?.[0] === 'STRING' && !inputs.value?.[1]?.forceInput;
  if (type === 'PreviewAny') return schema.output_node === true && schema.output[0] === 'STRING' && ['*', 'STRING'].includes(inputs.source?.[0]);
  const mode = inputs.sampling_mode, sampling = mode?.[1]?.options?.find(option => option.key === 'on');
  const nested = { ...sampling?.inputs?.required, ...sampling?.inputs?.optional };
  const expected = { temperature: 'FLOAT', top_k: 'INT', top_p: 'FLOAT', min_p: 'FLOAT', repetition_penalty: 'FLOAT', seed: 'INT' };
  return schema.output[0] === 'STRING' && inputs.clip?.[0] === 'CLIP' && inputs.prompt?.[0] === 'STRING'
    && inputs.image?.[0] === 'IMAGE' && inputs.max_length?.[0] === 'INT' && inputs.system_prompt?.[0] === 'STRING'
    && inputs.use_default_template?.[0] === 'BOOLEAN' && mode?.[0] === 'COMFY_DYNAMICCOMBO_V3'
    && sampling && Object.entries(expected).every(([name, kind]) => nested[name]?.[0] === kind)
    && Object.keys(sampling.inputs?.required || {}).every(name => Object.hasOwn(expected, name));
}

export function inspectVideoPromptCatalog({ schemas = {} } = {}) {
  const missingNodes = Object.keys(nativeModules).filter(type => !compatible(type, schemas[type]));
  const motionInstructionsMissing = fields(schemas.TextGenerateLTX2Prompt).system_prompt?.[0] !== 'STRING';
  const models = (choices(fields(schemas.CLIPLoader).clip_name) || []).filter(installedGemma);
  const model = ['gemma_3_12b_it_fp8_scaled.safetensors', 'gemma_3_12b_it.safetensors', 'gemma4_e4b_it_fp8_scaled.safetensors']
    .map(name => models.find(value => basename(value) === name)).find(Boolean) || models[0] || '';
  const nativeLimit = fields(schemas.TextGenerateLTX2Prompt).max_length?.[1] || {};
  const min = Math.max(64, Number.isSafeInteger(nativeLimit.min) ? nativeLimit.min : 64);
  const max = Math.min(2048, Number.isSafeInteger(nativeLimit.max) ? nativeLimit.max : 2048);
  if (min > max && !missingNodes.includes('TextGenerateLTX2Prompt')) missingNodes.push('TextGenerateLTX2Prompt');
  return { ready: missingNodes.length === 0 && models.length > 0, missingNodes, models,
    reason: missingNodes.length ? `Update ComfyUI for its native prompt nodes: ${missingNodes.join(', ')}.${motionInstructionsMissing ? ' The motion assistant requires the native STRING system_prompt input.' : ''}`
      : !models.length ? 'Install a Gemma 3 12B or Gemma 4 text encoder in ComfyUI to suggest motion prompts.' : '',
    defaults: { model, intent: '', prompt: '', sourceId: '', seed: 0, maxLength: Math.max(min, Math.min(512, max)), durationSeconds: null, includeAudio: false },
    limits: { maxLength: { min, max }, seed: { min: 0, max: Number.MAX_SAFE_INTEGER }, durationSeconds: { min: 0, minExclusive: true, max: 120 } },
    imageRequired: true, outputLanguage: 'en', promptStyle: 'motion-first', documentation };
}

function normalize(settings, catalog) {
  if (!plain(settings) || Object.keys(settings).some(key => !['model', 'intent', 'prompt', 'sourceId', 'seed', 'maxLength', 'durationSeconds', 'includeAudio'].includes(key))) {
    throw fail('invalid_video_prompt_settings', 'Use supported motion prompt settings.');
  }
  if (!catalog.ready) throw fail('video_prompt_setup_required', catalog.reason);
  const model = settings.model ?? catalog.defaults.model;
  if (typeof model !== 'string' || !catalog.models.includes(model)) throw fail('video_prompt_model_required', 'Choose an installed Gemma text encoder.');
  const sourceId = settings.sourceId;
  if (typeof sourceId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(sourceId)) {
    throw fail('invalid_video_prompt_source', 'Choose a starting image before suggesting motion.');
  }
  const intent = settings.intent ?? '', prompt = settings.prompt ?? '';
  if (typeof intent !== 'string' || intent.length > 4000 || intent.includes('\0')
    || typeof prompt !== 'string' || prompt.length > 16000 || prompt.includes('\0')) {
    throw fail('invalid_video_prompt_settings', 'Keep motion instructions within 4000 and the current prompt within 16000 characters.');
  }
  const seed = settings.seed ?? 0, maxLength = settings.maxLength ?? catalog.defaults.maxLength;
  if (!Number.isSafeInteger(seed) || seed < 0 || !Number.isSafeInteger(maxLength)
    || maxLength < catalog.limits.maxLength.min || maxLength > catalog.limits.maxLength.max) {
    throw fail('invalid_video_prompt_settings', 'Choose a valid seed and output token limit.');
  }
  const durationSeconds = settings.durationSeconds ?? null, includeAudio = settings.includeAudio === undefined ? false : settings.includeAudio;
  if (durationSeconds !== null && (typeof durationSeconds !== 'number' || !Number.isFinite(durationSeconds) || durationSeconds <= 0 || durationSeconds > 120)
    || typeof includeAudio !== 'boolean') {
    throw fail('invalid_video_prompt_settings', 'Use a clip duration above 0 and up to 120 seconds, and a boolean audio setting.');
  }
  return { model, intent, prompt, sourceId, seed, maxLength, durationSeconds, includeAudio };
}

function rawPrompt(settings) {
  // Keep authored text exact, separate from the application-owned motion policy.
  // The native node still owns image tokens and the Gemma-specific chat template.
  const duration = settings.durationSeconds === null ? 'Clip duration: not specified. Keep the proposed action brief and achievable.'
    : `Clip duration: ${Number(settings.durationSeconds.toPrecision(4))} seconds. Fit the action and its visible progression within this time.`;
  const audio = settings.includeAudio ? 'Audio generation: enabled. Include only relevant sound cues; do not invent speech or music.'
    : 'Audio generation: disabled. Do not add sound, ambience or music descriptions.';
  const automatic = 'Choose a physically plausible action from the actual visible subject: for a stationary inanimate object without a visible cause of movement, use camera-only motion and keep the object fixed; do not invent a force or setting that moves it. For a clearly visible person or animal, propose one observable subject action with progression and a settling point or return within the clip duration. Do not leave the living subject still and substitute a camera move or tiny incidental motions. Keep static artwork and decorative backgrounds unchanged; animate only the supported focal action.';
  const motion = settings.intent.trim() ? `User motion request (preserve the requested action and constraints):\n${settings.intent}`
    : settings.prompt.trim() ? `No separate motion request was supplied. Preserve the action, sequence, stillness, camera direction and timing in the included current scene guidance. Adapt incompatible appearance details to the actual starting image, without replacing applicable authored action. Only if that guidance describes appearance without action or temporal direction, use this fallback: ${automatic}`
      : `No motion was specified. ${automatic}`;
  return [duration, audio, motion, ...(settings.prompt.trim() ? [`Optional current scene guidance (secondary to the image and motion request):\n${settings.prompt}`] : [])].join('\n\n');
}

export function compileVideoPromptWorkflow({ settings = {}, schemas = {}, sourceImage } = {}) {
  const catalog = inspectVideoPromptCatalog({ schemas }), value = normalize(settings, catalog);
  if (typeof sourceImage !== 'string' || !/^awiw_video_inputs\/[A-Za-z0-9_-]+\.png$/.test(sourceImage)) {
    throw fail('invalid_video_prompt_source', 'Use the registered starting image from the selected environment.');
  }
  const generator = { clip: ['1', 0], image: ['2', 0], prompt: rawPrompt(value), system_prompt: ['0', 0], use_default_template: true, max_length: value.maxLength,
    sampling_mode: 'on', 'sampling_mode.temperature': .7, 'sampling_mode.top_k': 64,
    'sampling_mode.top_p': .95, 'sampling_mode.min_p': .05, 'sampling_mode.repetition_penalty': 1.05,
    'sampling_mode.seed': value.seed };
  const optional = fields(schemas.TextGenerateLTX2Prompt);
  if (optional['sampling_mode']?.[1]?.options?.find(option => option.key === 'on')?.inputs?.optional?.presence_penalty) generator['sampling_mode.presence_penalty'] = 0;
  for (const [name, option] of Object.entries({ thinking: false, mtp: 'off' })) if (optional[name]) generator[name] = option;
  const loader = { clip_name: value.model, type: 'ltxv' };
  if (fields(schemas.CLIPLoader).device) loader.device = 'default';
  const prompt = {
    '0': { class_type: 'PrimitiveStringMultiline', inputs: { value: VIDEO_PROMPT_SYSTEM_PROMPT }, _meta: { title: 'Image-grounded video motion instructions' } },
    '1': { class_type: 'CLIPLoader', inputs: loader, _meta: { title: 'Load Gemma for motion suggestions' } },
    '2': { class_type: 'LoadImage', inputs: { image: sourceImage }, _meta: { title: 'Starting image' } },
    '3': { class_type: 'TextGenerateLTX2Prompt', inputs: generator, _meta: { title: 'Suggest an LTX motion prompt' } },
    [VIDEO_PROMPT_OUTPUT_NODE_ID]: { class_type: 'PreviewAny', inputs: { source: ['3', 0] }, _meta: { title: 'Suggested motion prompt' } },
  };
  // The uploaded image is newer than this object_info snapshot's image menu.
  const graphSchemas = structuredClone(Object.fromEntries(Object.keys(nativeModules).map(type => [type, schemas[type]])));
  graphSchemas.LoadImage.input.required.image[0] = [...new Set([...choices(graphSchemas.LoadImage.input.required.image), sourceImage])];
  const graph = graphFor(prompt, graphSchemas);
  return { settings: value, prompt, graph, outputNodeId: VIDEO_PROMPT_OUTPUT_NODE_ID,
    recipeId: VIDEO_PROMPT_RECIPE_ID, name: 'Video · LTX motion prompt suggestion' };
}

// Call only after the environment, owned prompt ID, origin and stored graph have
// been checked by the job owner. Never search other nodes or files for text.
export function extractKnownPreview(record, outputNodeId = VIDEO_PROMPT_OUTPUT_NODE_ID) {
  if (outputNodeId !== VIDEO_PROMPT_OUTPUT_NODE_ID || !plain(record?.outputs) || !Object.hasOwn(record.outputs, outputNodeId)) return null;
  const text = record.outputs[outputNodeId]?.text;
  if (!Array.isArray(text) || text.length !== 1 || typeof text[0] !== 'string' || !text[0].trim()
    || text[0].length > 16000 || text[0].includes('\0')) return null;
  return text[0].trim();
}
