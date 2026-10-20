import { createHash } from 'node:crypto';
import { graphFor, kind, scalar } from './comfy-composer-graph.mjs';
import { normalizeVideoSettings, videoOutputPrefix, videoSchemaInputs } from './comfy-video-workflow.mjs';
import { validatePrompt } from './comfy-workflows.mjs';

// External node API integration, verified against this upstream revision. The
// Relay implementation stays a separately installed runtime dependency.
export const H3_RELAY_REVISION = '924dfa94c280278abcd4bd62ebaae96fe4b10c7a';
const fail = (code, message) => Object.assign(new Error(message), { code, statusCode: 400 });
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const definitions = schema => ({ ...schema?.input?.required, ...schema?.input?.optional });
const choices = spec => Array.isArray(spec?.[0]) ? spec[0] : spec?.[1]?.options;
const safeRun = name => typeof name === 'string' && /^awiw_[A-Za-z0-9_-]{1,100}$/.test(name);
const safeInput = name => typeof name === 'string' && name.length > 0 && name.length <= 300
  && !/[\\\0:]/.test(name) && !name.startsWith('/') && !name.split('/').some(part => part === '.' || part === '..');

export function h3RelayFrameReceipt(frames, continuation = false) {
  if (!Number.isSafeInteger(frames) || frames < 124 || frames > 362 || (frames - 5) % 17) {
    throw fail('invalid_h3_relay_frames', 'Use a native H3 frame count between 124 and 362 on its 17k + 5 grid.');
  }
  // Relay's public duration stops at 15 seconds, which still rounds to 362
  // frames. Subtract a tiny epsilon so an IEEE float roundtrip cannot promote a
  // valid grid length (e.g. 209) to the next 17-frame window.
  const durationSeconds = Math.min(15, frames / 24) - 1e-7;
  const rawFrames = Math.min(362, 5 + 17 * Math.ceil((Math.ceil(durationSeconds * 24) - 5) / 17));
  const historyFrames = continuation ? 18 : 0;
  return { durationSeconds, rawFrames, historyFrames, expectedDeliveredFrames: rawFrames - historyFrames,
    expectedDurationSeconds: (rawFrames - historyFrames) / 24 };
}

// A Director shot is its delivered length, not the raw model window. Reserve
// history inside that window and trim only the surplus tail after sampling.
export function h3RelayDeliveryReceipt(deliveredFrames, continuation = false) {
  const historyFrames = continuation ? 18 : 0;
  const maximum = continuation ? 344 : 360;
  if (!Number.isSafeInteger(deliveredFrames) || deliveredFrames < 96 || deliveredFrames > maximum) {
    throw fail('invalid_h3_relay_delivery_frames', `Use 96–${maximum} delivered frames at 24 fps for this H3 shot.`);
  }
  const rawFrames = Math.max(124, 5 + 17 * Math.ceil((deliveredFrames + historyFrames - 5) / 17));
  const raw = h3RelayFrameReceipt(rawFrames, continuation);
  return { ...raw, expectedDeliveredFrames: deliveredFrames, expectedDurationSeconds: deliveredFrames / 24,
    availableDeliveredFrames: raw.expectedDeliveredFrames,
    surplusTailFrames: raw.expectedDeliveredFrames - deliveredFrames };
}

const CONTRACTS = {
  H3RelayInternalModelBundlePack: { inputs: { kind: 'STRING', model: 'MODEL', cache_tag: 'STRING' }, outputs: ['H3_RELAY_MODEL'] },
  H3RelaySequenceStart: { inputs: { run_name: 'STRING', global_prompt: 'STRING', width: 'INT', height: 'INT', h3_overlap_frames: 'COMBO',
    sampler: 'COMBO', scheduler: 'COMBO', spectrum_enabled: 'BOOLEAN' }, outputs: ['H3_RELAY_SEQUENCE', 'STRING'] },
  H3RelayInternalRestoreRawSequence: { inputs: { run_name: 'STRING', shot_index: 'INT' }, outputs: ['H3_RELAY_SEQUENCE'] },
  AWIWH3RelaySequenceConfigure: { inputs: { sequence: 'H3_RELAY_SEQUENCE', run_name: 'STRING', clip_name: 'COMBO', vae_name: 'COMBO',
    audio_vae_name: 'COMBO', clip_device: 'COMBO', width: 'INT', height: 'INT' }, outputs: ['H3_RELAY_SEQUENCE'] },
  H3RelayGenerateShot: { inputs: { h3_model: 'H3_RELAY_MODEL', sequence: 'H3_RELAY_SEQUENCE', prompt: 'STRING', seed: 'INT',
    duration_seconds: 'FLOAT', h3_steps: 'INT', output_crf: 'INT', ref_image_size: 'COMBO', shot_id: 'STRING',
    first_frame: 'IMAGE', reference_image_1: 'IMAGE', reference_image_2: 'IMAGE', reference_image_3: 'IMAGE' },
    outputs: ['H3_RELAY_SEQUENCE', 'VIDEO', 'STRING', 'STRING'] },
};

export function inspectH3RelaySupport(schemas = {}) {
  const missingNodes = [];
  for (const [name, expected] of Object.entries(CONTRACTS)) {
    const schema = schemas[name], inputs = definitions(schema);
    if (!schema?.input || expected.outputs.some((type, index) => schema.output?.[index] !== type)
      || Object.entries(expected.inputs).some(([input, type]) => type === 'COMBO'
        ? !Array.isArray(choices(inputs[input])) : inputs[input]?.[0] !== type)
      || Object.keys(schema.input.required ?? {}).some(input => !Object.hasOwn(expected.inputs, input))) missingNodes.push(name);
  }
  const supports = (type, input, value) => choices(definitions(schemas[type])[input])?.includes(value);
  if (!supports('H3RelaySequenceStart', 'h3_overlap_frames', 18)) missingNodes.push('H3RelaySequenceStart.18');
  for (const [type, input, values] of [
    ['H3RelaySequenceStart', 'sampler', ['euler']], ['H3RelaySequenceStart', 'scheduler', ['simple']],
    ['AWIWH3RelaySequenceConfigure', 'clip_device', ['default', 'cpu']], ['H3RelayGenerateShot', 'ref_image_size', ['match', 'max']],
  ]) for (const value of values) if (!supports(type, input, value)) missingNodes.push(`${type}.${input}.${value}`);
  try {
    const spec = definitions(schemas.H3RelayGenerateShot).additional_reference_images;
    const expanded = videoSchemaInputs({ input: { optional: { additional_reference_images: spec } } }, {
      'additional_reference_images.reference_image_4': ['1', 0], 'additional_reference_images.reference_image_9': ['1', 0],
    });
    if (expanded.length !== 2 || expanded.some(([, value]) => value?.[0] !== 'IMAGE')) missingNodes.push('H3RelayGenerateShot.additional_reference_images');
  } catch { missingNodes.push('H3RelayGenerateShot.additional_reference_images'); }
  return { available: missingNodes.length === 0, missingNodes: [...new Set(missingNodes)],
    revision: H3_RELAY_REVISION, contextFrames: 18,
    reason: missingNodes.length ? `Install the verified H3 Relay runtime and AWIW sequence bridge: ${[...new Set(missingNodes)].join(', ')}.` : '' };
}

export function inspectH3RelayDirectorSupport(schemas = {}) {
  const support = inspectH3RelaySupport(schemas);
  const required = {
    LoadVideo: { inputs: { file: 'COMBO' }, outputs: ['VIDEO'] },
    AWIWH3RelayAcceptedVideoContext: { inputs: { sequence: 'H3_RELAY_SEQUENCE', video: 'VIDEO', end_frame: 'INT',
      prompt: 'STRING', seed: 'INT', raw_frames: 'INT', h3_steps: 'INT' }, outputs: ['H3_CHAIN_STATE'] },
    AWIWH3RelayExactDelivery: { inputs: { images: 'IMAGE', frame_count: 'INT', audio: 'AUDIO' }, outputs: ['IMAGE', 'AUDIO'] },
    H3RelayInternalChainContext: { inputs: { state: 'H3_CHAIN_STATE', conditioning: 'CONDITIONING', vae: 'VAE',
      latent: 'LATENT', audio_vae: 'VAE' }, outputs: ['CONDITIONING', 'INT', 'BOOLEAN', 'LATENT'] },
    H3RelayInternalLoopTrim: { inputs: { images: 'IMAGE', audio: 'AUDIO', trim_frames: 'INT', fps: 'FLOAT',
      match_tail: 'BOOLEAN', retain_overlap_frames: 'INT' }, outputs: ['IMAGE', 'AUDIO', 'IMAGE', 'INT'] },
    GetVideoComponents: { inputs: { video: 'VIDEO' }, outputs: ['IMAGE', 'AUDIO', 'FLOAT'] },
  };
  const missingNodes = [...support.missingNodes];
  for (const [name, expected] of Object.entries(required)) {
    const schema = schemas[name], inputs = definitions(schema);
    if (!schema?.input || expected.outputs.some((type, index) => schema.output?.[index] !== type)
      || Object.entries(expected.inputs).some(([input, type]) => type === 'COMBO'
        ? !Array.isArray(choices(inputs[input])) : inputs[input]?.[0] !== type)
      || Object.keys(schema.input.required ?? {}).some(input => !Object.hasOwn(expected.inputs, input))) missingNodes.push(name);
  }
  return { ...support, available: missingNodes.length === 0, missingNodes: [...new Set(missingNodes)],
    displayedEndpoint: true, exactDelivery: true, maxInitialDeliveredFrames: 360, maxContinuationDeliveredFrames: 344,
    reason: missingNodes.length ? `Install the verified AWIW H3 Relay displayed-end bridge: ${[...new Set(missingNodes)].join(', ')}.` : '' };
}

function relayGraph(prompt, schemas) {
  // The shared serializer operates on flat sockets. Expand native V3 reference
  // inputs first, retaining their original names for a reversible UI workflow.
  const flat = {};
  const uploadedImages = Object.values(prompt).filter(node => node.class_type === 'LoadImage').map(node => node.inputs.image).filter(safeInput);
  for (const node of Object.values(prompt)) {
    const schema = schemas[node.class_type];
    if (!schema?.input) throw fail('h3_relay_setup_required', `${node.class_type} is unavailable.`);
    const entries = videoSchemaInputs(schema, node.inputs), input = { required: {}, optional: {} };
    for (const [name, spec, group] of entries) {
      const copy = structuredClone(spec);
      // Fresh uploads can be absent from a cached object_info menu. The input
      // filename has already been validated; runtime LoadImage checks existence.
      if (node.class_type === 'LoadImage' && name === 'image' && safeInput(node.inputs[name])) {
        const menu = choices(copy);
        if (Array.isArray(menu)) for (const filename of uploadedImages) if (!menu.includes(filename)) menu.push(filename);
      }
      if (node.class_type === 'LoadVideo' && name === 'file' && safeInput(node.inputs[name])) {
        const menu = choices(copy);
        if (Array.isArray(menu) && !menu.includes(node.inputs[name])) menu.push(node.inputs[name]);
      }
      // forceInput describes the visual socket; Comfy's API also accepts scalar
      // literals. Preserve these as visible widgets when exporting an API job.
      if (scalar.has(kind(copy)) && !Array.isArray(node.inputs[name]) && node.inputs[name] !== undefined) delete (copy[1] ?? {}).forceInput;
      input[group][name] = copy;
    }
    flat[node.class_type] = { ...schema, input, input_order: { required: Object.keys(input.required), optional: Object.keys(input.optional) } };
  }
  try { return graphFor(prompt, flat); }
  catch (error) { throw fail('incompatible_h3_relay_node', error.message); }
}

export function compileH3RelayWorkflow({ settings, schemas = {}, referenceImages, guideImage, runName, continuation,
  acceptedVideo, deliveredFrames, now = new Date() } = {}) {
  if (!safeRun(runName)) throw fail('invalid_h3_relay_run', 'Use a safe, unique H3 Relay run name.');
  if (continuation !== undefined && (!plain(continuation) || Object.keys(continuation).some(key => !['runName', 'completedShots'].includes(key))
    || !safeRun(continuation.runName) || !Number.isSafeInteger(continuation.completedShots) || continuation.completedShots < 1 || continuation.completedShots > 128)) {
    throw fail('invalid_h3_relay_continuation', 'Restore an accepted H3 Relay checkpoint with its exact completed-shot count.');
  }
  if (continuation?.runName === runName) {
    throw fail('invalid_h3_relay_continuation', 'Use an independent run for this continuation so accepted history remains unchanged.');
  }
  if (acceptedVideo !== undefined && (!plain(acceptedVideo) || continuation !== undefined
    || Object.keys(acceptedVideo).some(key => !['video', 'endFrame', 'sourceId', 'sha256'].includes(key))
    || !safeInput(acceptedVideo.video) || !Number.isSafeInteger(acceptedVideo.endFrame) || acceptedVideo.endFrame < 18 || acceptedVideo.endFrame > 3600
    || (acceptedVideo.sourceId !== undefined && (typeof acceptedVideo.sourceId !== 'string' || !acceptedVideo.sourceId || acceptedVideo.sourceId.length > 300))
    || (acceptedVideo.sha256 !== undefined && !/^[a-f0-9]{64}$/i.test(acceptedVideo.sha256)))) {
    throw fail('invalid_h3_relay_accepted_video', 'Upload one accepted 24-fps take with its exact exclusive displayed end frame.');
  }
  if (acceptedVideo && deliveredFrames === undefined) throw fail('invalid_h3_relay_delivery_frames', 'Specify the authored delivered frame count for this continuation.');
  const exactDelivery = deliveredFrames !== undefined;
  const support = exactDelivery || acceptedVideo ? inspectH3RelayDirectorSupport(schemas) : inspectH3RelaySupport(schemas);
  if (!support.available) throw fail('h3_relay_setup_required', support.reason);
  const s = normalizeVideoSettings(settings, schemas);
  if (s.recipeId !== 'minimax-h3-ref2va' || s.samplingProfileId !== 'lightx2v-ref2va-4step') {
    throw fail('unsupported_h3_relay_profile', 'This H3 Relay experiment uses the LightX2V Ref2VA 4-step profile.');
  }
  if (s.output.format !== 'mp4') {
    throw fail('unsupported_h3_relay_output', 'This H3 Relay experiment supports MP4 delivery only.');
  }
  // History includes audio even for a silent delivery. Validate the selected
  // audio VAE before execution instead of letting Relay choose a hardcoded file.
  const av = normalizeVideoSettings({ ...settings, generateAudio: true }, schemas);
  if (s.loras.some(row => row.strengthClip !== 0)) throw fail('unsupported_h3_relay_text_lora', 'H3 Relay currently supports model LoRA weights only. Set the text weight to zero.');
  if (!Array.isArray(referenceImages) || referenceImages.length !== s.referenceSourceIds.length || referenceImages.some(name => !safeInput(name))) {
    throw fail('video_references_required', 'Upload every selected H3 reference image in its original order.');
  }
  if (!acceptedVideo && s.guideSourceId && !safeInput(guideImage)) throw fail('video_guide_required', 'Upload the selected first-frame guide inside ComfyUI input.');
  if (!acceptedVideo && !s.guideSourceId && guideImage !== undefined) throw fail('invalid_video_guide', 'Select a guide source before supplying its uploaded image.');

  const prompt = {};
  const add = (class_type, inputs, title) => {
    const id = String(Object.keys(prompt).length + 1);
    prompt[id] = { class_type, inputs, _meta: { title } }; return [id, 0];
  };
  let model = add('UNETLoader', { unet_name: s.models.primary, weight_dtype: 'default' }, 'Selected H3 Ref2VA model');
  for (const row of s.loras) {
    const modelOnly = schemas.LoraLoaderModelOnly?.input && choices(definitions(schemas.LoraLoaderModelOnly).lora_name)?.includes(row.name);
    if (!modelOnly) throw fail('h3_relay_setup_required', 'H3 Relay needs the native model-only LoRA loader for the selected adapters.');
    model = add('LoraLoaderModelOnly', { model, lora_name: row.name, strength_model: row.strengthModel }, 'Selected H3 model LoRA');
  }
  const modelFiles = { primary: s.models.primary, textEncoder: av.models.textEncoder, vae: av.models.vae, audioVae: av.models.audioVae };
  const cacheTag = `AWIW-H3-${createHash('sha256').update(JSON.stringify({ modelFiles, loras: s.loras, sampler: 'euler', scheduler: 'simple',
    shifts: [12, 3], clipDevice: s.memoryMode === 'conservative' ? 'cpu' : 'default' })).digest('hex')}`;
  const bundle = acceptedVideo ? null : add('H3RelayInternalModelBundlePack', { kind: 'h3', model, cache_tag: cacheTag,
    ...(definitions(schemas.H3RelayInternalModelBundlePack).h3_profile ? { h3_profile: 'standard' } : {}) }, 'H3 Relay model bundle');
  const prefixCount = continuation?.completedShots ?? 0;
  const sequence = continuation
    ? add('H3RelayInternalRestoreRawSequence', { run_name: continuation.runName, shot_index: prefixCount }, 'Restore accepted video and audio history')
    : add('H3RelaySequenceStart', { run_name: runName, global_prompt: '', width: s.width, height: s.height, h3_overlap_frames: 18,
      sampler: 'euler', scheduler: 'simple', spectrum_enabled: false }, 'Start H3 Relay sequence');
  const configured = add('AWIWH3RelaySequenceConfigure', { sequence, run_name: runName, clip_name: av.models.textEncoder, vae_name: av.models.vae,
    audio_vae_name: av.models.audioVae, clip_device: s.memoryMode === 'conservative' ? 'cpu' : 'default', width: s.width, height: s.height }, 'Use selected H3 components in this run');
  const refInputs = Object.fromEntries(referenceImages.map((filename, index) => [index < 3 ? `reference_image_${index + 1}`
    : `additional_reference_images.reference_image_${index + 1}`, add('LoadImage', { image: filename }, `Reference <Picture ${index + 1}>`)]));
  const shotId = `shot-${prefixCount + 1}`;
  const framing = exactDelivery ? h3RelayDeliveryReceipt(deliveredFrames, Boolean(continuation || acceptedVideo))
    : h3RelayFrameReceipt(s.frames, Boolean(continuation));
  let shot, video;
  if (acceptedVideo) {
    const loadedVideo = add('LoadVideo', { file: acceptedVideo.video }, 'Selected accepted take; exact displayed endpoint');
    const state = add('AWIWH3RelayAcceptedVideoContext', { sequence: configured, video: loadedVideo,
      end_frame: acceptedVideo.endFrame, prompt: s.prompt, seed: s.seed, raw_frames: framing.rawFrames, h3_steps: s.steps },
    'Read aligned 18-frame video and audio history');
    const clip = add('CLIPLoader', { clip_name: av.models.textEncoder, type: 'minimax',
      device: s.memoryMode === 'conservative' ? 'cpu' : 'default' }, 'Selected H3 text encoder');
    const vae = add('VAELoader', { vae_name: av.models.vae }, 'Selected H3 video VAE');
    const audioVae = add('VAELoader', { vae_name: av.models.audioVae }, 'Selected H3 audio VAE');
    const refs = Object.fromEntries(referenceImages.map((_, index) => [`ref_images.ref_image_${index}`,
      refInputs[index < 3 ? `reference_image_${index + 1}` : `additional_reference_images.reference_image_${index + 1}`]]));
    const cond = add('MiniMaxH3ReferenceToVideo', { clip, vae, audio_vae: audioVae, prompt: s.prompt,
      width: s.width, height: s.height, length: framing.rawFrames, ref_image_size: s.refImageSize, ...refs }, 'Fresh H3 shot conditioning');
    const context = add('H3RelayInternalChainContext', { state, conditioning: cond, vae, latent: [cond[0], 1], audio_vae: audioVae },
      'Encode accepted displayed history as H3 video and audio context');
    const shifted = add('MiniMaxH3SigmaShift', { model, shift_video: 12, shift_audio: 3 }, 'H3 Ref2VA 4-step shifts');
    const noise = add('RandomNoise', { noise_seed: s.seed }, 'Continuation seed');
    const guider = add('BasicGuider', { model: shifted, conditioning: context }, 'H3 history-aware guidance');
    const sampler = add('KSamplerSelect', { sampler_name: 'euler' }, 'H3 Euler sampler');
    const sigmas = add('BasicScheduler', { model: shifted, scheduler: 'simple', steps: s.steps, denoise: 1 }, 'H3 four-step schedule');
    shot = add('SamplerCustomAdvanced', { noise, guider, sampler, sigmas, latent_image: [context[0], 3] }, 'Generate continued H3 video and audio');
    const images = add('VAEDecode', { samples: shot, vae }, 'Decode continued video');
    const audio = add('VAEDecodeAudio', { samples: shot, vae: audioVae }, 'Decode continued audio');
    const trimmed = add('H3RelayInternalLoopTrim', { images, audio, trim_frames: [context[0], 1],
      fps: 24, match_tail: true, retain_overlap_frames: 0 }, 'Remove only the repeated boundary and align PCM');
    const delivered = add('AWIWH3RelayExactDelivery', { images: trimmed, audio: [trimmed[0], 1], frame_count: deliveredFrames }, 'Keep the complete authored shot length');
    video = add('CreateVideo', { images: delivered, fps: 24, ...(s.generateAudio ? { audio: [delivered[0], 1] } : {}) }, 'Assemble exact delivered shot');
  } else {
    shot = add('H3RelayGenerateShot', { h3_model: bundle, sequence: configured, prompt: s.prompt, seed: s.seed,
      duration_seconds: framing.durationSeconds, h3_steps: s.steps, output_crf: 18, ref_image_size: s.refImageSize, shot_id: shotId,
      ...refInputs, ...(!continuation && s.guideSourceId ? { first_frame: add('LoadImage', { image: guideImage }, 'First-shot frame guide') } : {}) },
    continuation ? 'Continue from accepted video and audio history' : 'Generate first shot and history checkpoint');
    video = [shot[0], 1];
  }
  if (!acceptedVideo && exactDelivery) {
    const components = add('GetVideoComponents', { video }, 'Read first-shot delivery components');
    const delivered = add('AWIWH3RelayExactDelivery', { images: components, frame_count: deliveredFrames,
      ...(s.generateAudio ? { audio: [components[0], 1] } : {}) }, 'Trim only first-shot sampling surplus');
    video = add('CreateVideo', { images: delivered, fps: 24, ...(s.generateAudio ? { audio: [delivered[0], 1] } : {}) }, 'Assemble exact first-shot delivery');
  } else if (!acceptedVideo && !s.generateAudio) {
    const components = add('GetVideoComponents', { video }, 'Read Relay video frames');
    video = add('CreateVideo', { images: components, fps: s.fps }, 'Silent delivery; retain audio in history');
  }
  const dynamic = definitions(schemas.SaveVideo).format?.[0] === 'COMFY_DYNAMICCOMBO_V3';
  const save = add('SaveVideo', { video, filename_prefix: videoOutputPrefix(s, now), format: 'mp4',
    ...(dynamic ? { 'format.codec': 'h264', 'format.codec.encoding': 'auto' } : { codec: 'h264' }) }, 'Save AWIW video asset');
  validatePrompt(prompt);
  const graph = relayGraph(prompt, schemas);
  return { prompt, graph, settings: s, recipeId: s.recipeId, name: 'AWIW · H3 Relay continuation experiment', durationSeconds: framing.expectedDurationSeconds,
    outputNodeId: save[0], relay: { engine: 'h3-relay', revision: H3_RELAY_REVISION, runName, shotId, completedShots: prefixCount + 1,
      sourceRunName: continuation?.runName ?? '', sourceCompletedShots: prefixCount, contextFrames: 18, modelFiles, cacheTag,
      continuationMode: acceptedVideo ? 'accepted-video-endpoint' : continuation ? 'raw-checkpoint' : 'first-shot',
      ...(acceptedVideo ? { acceptedVideo: structuredClone(acceptedVideo) } : {}), exactDelivery,
      shotNodeId: shot[0], outputNodeId: save[0], requestedFrames: s.frames, fps: s.fps, ...framing } };
}
