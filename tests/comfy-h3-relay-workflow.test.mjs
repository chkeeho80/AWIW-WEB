import assert from 'node:assert/strict';
import test from 'node:test';
import { compileH3RelayWorkflow, h3RelayFrameReceipt, h3RelayDeliveryReceipt, inspectH3RelaySupport, inspectH3RelayDirectorSupport, H3_RELAY_REVISION } from '../backend/comfy-h3-relay-workflow.mjs';
import { normalizeWorkflow } from '../backend/comfy-workflows.mjs';
import { h3RefFixtureSchemas, h3RefFixtureSettings, refTurboFile } from './helpers/comfy-video-h3-ref-fixture.mjs';

const node = (required, output, optional = {}) => ({ input: { required, optional }, output });
const string = (forceInput = false) => ['STRING', { default: '', ...(forceInput ? { forceInput: true } : {}) }];
const integer = (min, max) => ['INT', { min, max, default: min }];
const extraRefs = ['COMFY_AUTOGROW_V3', { template: { input: { required: { reference_image: ['IMAGE', {}] } },
  names: Array.from({ length: 6 }, (_, index) => `reference_image_${index + 4}`), min: 0 } }];

// Mirrors the pinned external node contracts plus AWIW's filename bridge.
function schemas() {
  return { ...h3RefFixtureSchemas(),
    H3RelayInternalModelBundlePack: node({ kind: string(true), model: ['MODEL'], cache_tag: string(true) }, ['H3_RELAY_MODEL'],
      { vae: ['VAE'], upscale_model: ['LATENT_UPSCALE_MODEL'], clip: ['CLIP'], h3_profile: string(true) }),
    H3RelaySequenceStart: node({ run_name: string(), global_prompt: string(), width: integer(32, 2048), height: integer(32, 2048),
      h3_overlap_frames: [[18, 35, 52, 69], { default: 18 }], sampler: [['euler', 'res_multistep'], { default: 'euler' }],
      scheduler: [['simple', 'beta57'], { default: 'beta57' }], spectrum_enabled: ['BOOLEAN', { default: true }] }, ['H3_RELAY_SEQUENCE', 'STRING']),
    H3RelayInternalRestoreRawSequence: node({ run_name: string(true), shot_index: integer(1, 128) }, ['H3_RELAY_SEQUENCE']),
    AWIWH3RelaySequenceConfigure: node({ sequence: ['H3_RELAY_SEQUENCE'], run_name: string(), clip_name: [['H3/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors'], {}],
      vae_name: [['minimax_h3_video_vae_int8_convrot.safetensors'], {}], audio_vae_name: [['minimax_h3_audio_vae_fp32.safetensors'], {}],
      clip_device: [['default', 'cpu'], { default: 'default' }], width: integer(32, 2048), height: integer(32, 2048) }, ['H3_RELAY_SEQUENCE']),
    H3RelayGenerateShot: { ...node({ h3_model: ['H3_RELAY_MODEL'], sequence: ['H3_RELAY_SEQUENCE'], prompt: string(true), seed: integer(0, Number.MAX_SAFE_INTEGER),
      duration_seconds: ['FLOAT', { min: 1, max: 15, default: 5 }], h3_steps: integer(1, 100), output_crf: integer(0, 51), ref_image_size: [['match', 'max'], { default: 'match' }] },
    ['H3_RELAY_SEQUENCE', 'VIDEO', 'STRING', 'STRING'], { shot_id: string(), first_frame: ['IMAGE'], last_frame: ['IMAGE'],
      reference_image_1: ['IMAGE'], reference_image_2: ['IMAGE'], reference_image_3: ['IMAGE'], additional_reference_images: structuredClone(extraRefs),
      reference_video: ['IMAGE'], reference_video_audio: ['AUDIO'], reference_audio: ['AUDIO'] }), output_node: true },
    GetVideoComponents: node({ video: ['VIDEO'] }, ['IMAGE', 'AUDIO', 'FLOAT']),
  };
}
const references = ['awiw_video_inputs/person.png', 'awiw_video_inputs/room.png'];
const settings = overrides => h3RefFixtureSettings({ samplingProfileId: 'lightx2v-ref2va-4step', generateAudio: true, frames: 243, ...overrides });
const build = (options = {}) => compileH3RelayWorkflow({ schemas: schemas(), settings: settings(), referenceImages: references,
  runName: 'awiw_first_attempt', now: new Date('2026-10-11T12:00:00Z'), ...options });
const ofType = (result, type) => Object.entries(result.prompt).filter(([, value]) => value.class_type === type);

function directorSchemas() {
  return { ...schemas(),
    LoadVideo: node({ file: ['COMBO', { options: [], video_upload: true }] }, ['VIDEO']),
    AWIWH3RelayAcceptedVideoContext: node({ sequence: ['H3_RELAY_SEQUENCE'], video: ['VIDEO'], end_frame: integer(18, 3600),
      prompt: string(), seed: integer(0, Number.MAX_SAFE_INTEGER), raw_frames: integer(124, 362), h3_steps: integer(1, 100) }, ['H3_CHAIN_STATE']),
    AWIWH3RelayExactDelivery: node({ images: ['IMAGE'], frame_count: integer(1, 362) }, ['IMAGE', 'AUDIO'], { audio: ['AUDIO'] }),
    H3RelayInternalChainContext: node({ state: ['H3_CHAIN_STATE'], conditioning: ['CONDITIONING'], vae: ['VAE'], latent: ['LATENT'] },
      ['CONDITIONING', 'INT', 'BOOLEAN', 'LATENT'], { audio_vae: ['VAE'] }),
    H3RelayInternalLoopTrim: node({ images: ['IMAGE'], trim_frames: integer(0, 4096) }, ['IMAGE', 'AUDIO', 'IMAGE', 'INT'],
      { audio: ['AUDIO'], fps: ['FLOAT'], match_tail: ['BOOLEAN'], retain_overlap_frames: integer(0, 4096) }),
  };
}

test('first Relay shot preserves selected files, exact four-step adapter, semantic references and first-frame guide', () => {
  const original = settings({ guideSourceId: 'opening-guide' }), copy = structuredClone(original);
  const connected = schemas(), schemaCopy = structuredClone(connected);
  const result = build({ settings: original, schemas: connected, guideImage: 'awiw_video_inputs/opening.png' });
  assert.equal(inspectH3RelaySupport(connected).available, true);
  assert.equal(ofType(result, 'H3RelayInternalRestoreRawSequence').length, 0);
  const [startId, start] = ofType(result, 'H3RelaySequenceStart')[0];
  assert.deepEqual(start.inputs, { run_name: 'awiw_first_attempt', global_prompt: '', width: 1344, height: 768,
    h3_overlap_frames: 18, sampler: 'euler', scheduler: 'simple', spectrum_enabled: false });
  const [configureId, configure] = ofType(result, 'AWIWH3RelaySequenceConfigure')[0];
  assert.deepEqual(configure.inputs.sequence, [startId, 0]);
  assert.equal(configure.inputs.clip_name, result.settings.models.textEncoder);
  assert.equal(configure.inputs.vae_name, result.settings.models.vae);
  assert.equal(configure.inputs.audio_vae_name, result.settings.models.audioVae);
  assert.equal(configure.inputs.clip_device, 'default');
  assert.equal(configure.inputs.width, result.settings.width); assert.equal(configure.inputs.height, result.settings.height);
  const [modelId, model] = ofType(result, 'UNETLoader')[0], [loraId, lora] = ofType(result, 'LoraLoaderModelOnly')[0];
  assert.equal(model.inputs.unet_name, result.settings.models.primary);
  assert.deepEqual(lora.inputs, { model: [modelId, 0], lora_name: refTurboFile, strength_model: 1 });
  assert.deepEqual(ofType(result, 'H3RelayInternalModelBundlePack')[0][1].inputs.model, [loraId, 0]);
  const [shotId, shot] = ofType(result, 'H3RelayGenerateShot')[0];
  assert.deepEqual(shot.inputs.sequence, [configureId, 0]);
  assert.equal(shot.inputs.h3_steps, 4); assert.equal(shot.inputs.ref_image_size, 'match');
  assert.equal(shot.inputs.prompt, original.prompt); assert.equal(shot.inputs.shot_id, 'shot-1');
  const imageById = new Map(ofType(result, 'LoadImage'));
  for (const [index, filename] of references.entries()) assert.equal(imageById.get(shot.inputs[`reference_image_${index + 1}`][0]).inputs.image, filename);
  assert.equal(imageById.get(shot.inputs.first_frame[0]).inputs.image, 'awiw_video_inputs/opening.png');
  assert.deepEqual(ofType(result, 'SaveVideo')[0][1].inputs.video, [shotId, 1]);
  assert.equal(ofType(result, 'MiniMaxH3SigmaShift').length, 0, 'Relay applies its verified internal 12/3 shifts, not a second native shift');
  assert.equal(result.relay.revision, H3_RELAY_REVISION); assert.equal(result.relay.completedShots, 1);
  assert.equal(result.relay.rawFrames, 243); assert.equal(result.relay.historyFrames, 0); assert.equal(result.relay.expectedDeliveredFrames, 243);
  assert.deepEqual(normalizeWorkflow(result.graph, connected).prompt, result.prompt);
  assert.deepEqual(original, copy); assert.deepEqual(connected, schemaCopy);
});

test('a continuation restores the accepted checkpoint count, forks configuration and uses history instead of reopening the guide', () => {
  const result = build({ runName: 'awiw_second_attempt', continuation: { runName: 'awiw_accepted_prefix', completedShots: 4 },
    settings: settings({ guideSourceId: 'previous-boundary' }), guideImage: 'awiw_video_inputs/boundary.png' });
  assert.equal(ofType(result, 'H3RelaySequenceStart').length, 0);
  const [restoreId, restore] = ofType(result, 'H3RelayInternalRestoreRawSequence')[0];
  assert.deepEqual(restore.inputs, { run_name: 'awiw_accepted_prefix', shot_index: 4 });
  const configure = ofType(result, 'AWIWH3RelaySequenceConfigure')[0][1];
  assert.deepEqual(configure.inputs.sequence, [restoreId, 0]); assert.equal(configure.inputs.run_name, 'awiw_second_attempt');
  assert.equal(configure.inputs.width, result.settings.width); assert.equal(configure.inputs.height, result.settings.height);
  const shot = ofType(result, 'H3RelayGenerateShot')[0][1];
  assert.equal(shot.inputs.first_frame, undefined); assert.equal(shot.inputs.shot_id, 'shot-5');
  assert.equal(ofType(result, 'LoadImage').length, references.length, 'The old boundary is not injected over the restored motion history');
  assert.equal(result.relay.sourceRunName, 'awiw_accepted_prefix'); assert.equal(result.relay.sourceCompletedShots, 4);
  assert.equal(result.relay.completedShots, 5); assert.equal(result.relay.contextFrames, 18);
  assert.equal(result.relay.rawFrames, 243); assert.equal(result.relay.historyFrames, 18);
  assert.equal(result.relay.expectedDeliveredFrames, 225); assert.equal(result.durationSeconds, 9.375);
  assert.deepEqual(normalizeWorkflow(result.graph, schemas()).prompt, result.prompt);
});

test('all nine ordered image references roundtrip the external TemplateNames autogrow sockets', () => {
  const referenceImages = Array.from({ length: 9 }, (_, index) => `awiw_video_inputs/image-${index}.png`);
  const result = build({ referenceImages, settings: settings({ referenceSourceIds: referenceImages.map((_, i) => `source-${i}`) }) });
  const shot = ofType(result, 'H3RelayGenerateShot')[0][1], imageById = new Map(ofType(result, 'LoadImage'));
  for (const [index, filename] of referenceImages.entries()) {
    const input = index < 3 ? `reference_image_${index + 1}` : `additional_reference_images.reference_image_${index + 1}`;
    assert.equal(imageById.get(shot.inputs[input][0]).inputs.image, filename);
  }
  assert.deepEqual(normalizeWorkflow(result.graph, schemas()).prompt, result.prompt);
  for (const [, from, outputSlot, to, inputSlot, type] of result.graph.links) {
    const source = result.graph.nodes.find(node => node.id === from), target = result.graph.nodes.find(node => node.id === to);
    assert.equal(source.outputs[outputSlot].type, type); assert.equal(target.inputs[inputSlot].type, type); assert.ok(source.order < target.order);
  }
});

test('silent delivery suppresses output sound without dropping the checkpoint audio VAE; conservative mode routes its selected clip device', () => {
  const result = build({ settings: settings({ generateAudio: false, memoryMode: 'conservative' }) });
  assert.equal(result.settings.generateAudio, false); assert.equal(result.settings.models.audioVae, '');
  const configure = ofType(result, 'AWIWH3RelaySequenceConfigure')[0][1];
  assert.equal(configure.inputs.clip_device, 'cpu'); assert.equal(configure.inputs.audio_vae_name, result.relay.modelFiles.audioVae);
  assert.ok(configure.inputs.audio_vae_name);
  const [shotId] = ofType(result, 'H3RelayGenerateShot')[0], [readId, read] = ofType(result, 'GetVideoComponents')[0];
  assert.deepEqual(read.inputs.video, [shotId, 1]);
  const [silentId, silent] = ofType(result, 'CreateVideo')[0];
  assert.deepEqual(silent.inputs.images, [readId, 0]); assert.equal(silent.inputs.audio, undefined);
  assert.deepEqual(ofType(result, 'SaveVideo')[0][1].inputs.video, [silentId, 0]);
  assert.deepEqual(normalizeWorkflow(result.graph, schemas()).prompt, result.prompt);
});

test('checkpoint cache identity changes for a different model adapter, file selection or memory device', () => {
  const original = build().relay.cacheTag;
  assert.equal(build({ runName: 'awiw_another-output-branch' }).relay.cacheTag, original);
  for (const overrides of [{ loras: [{ name: 'H3/scene-motion.safetensors', strengthModel: .2, strengthClip: 0 }] },
    { memoryMode: 'conservative' }]) assert.notEqual(build({ settings: settings(overrides) }).relay.cacheTag, original);
});

test('missing or changed Relay node contracts are explicit setup failures instead of falling back to frame-only generation', () => {
  for (const mutate of [s => { delete s.H3RelayGenerateShot; }, s => { delete s.AWIWH3RelaySequenceConfigure; },
    s => { s.H3RelayInternalRestoreRawSequence.output[0] = 'IMAGE'; },
    s => { s.H3RelayGenerateShot.input.required.unsupported = ['MODEL']; },
    s => { delete s.AWIWH3RelaySequenceConfigure.input.required.width; },
    s => { s.H3RelaySequenceStart.input.required.h3_overlap_frames[0] = [35]; },
    s => { s.H3RelayGenerateShot.input.optional.additional_reference_images[1].template.names.pop(); }]) {
    const connected = schemas(); mutate(connected);
    assert.equal(inspectH3RelaySupport(connected).available, false);
    assert.throws(() => build({ schemas: connected }), error => error.code === 'h3_relay_setup_required');
  }
});

test('unsafe run names, invalid accepted-prefix receipts and unowned uploaded inputs are rejected', () => {
  for (const runName of ['', '../other', 'C:\\other', '/other', 'a/b', 'other-app-run', `awiw_${'a'.repeat(101)}`, null]) {
    assert.throws(() => build({ runName }), error => error.code === 'invalid_h3_relay_run');
  }
  for (const continuation of [{ runName: '../other', completedShots: 1 }, { runName: 'awiw_accepted', completedShots: 0 },
    { runName: 'awiw_accepted', completedShots: 1.5 }, { runName: 'awiw_accepted', completedShots: 1, extra: true },
    { runName: 'awiw_first_attempt', completedShots: 1 }, null]) {
    assert.throws(() => build({ continuation }), error => error.code === 'invalid_h3_relay_continuation');
  }
  for (const referenceImages of [[], references.slice(0, 1), ['../private.png', references[1]], ['C:/private.png', references[1]],
    ['folder/./private.png', references[1]]]) assert.throws(() => build({ referenceImages }), error => error.code === 'video_references_required');
  assert.throws(() => build({ guideImage: 'inputs/guide.png' }), error => error.code === 'invalid_video_guide');
});

test('initial experiment rejects different sampling modes and text LoRA weights rather than silently changing requested generation', () => {
  assert.throws(() => build({ settings: h3RefFixtureSettings() }), error => error.code === 'unsupported_h3_relay_profile');
  assert.throws(() => build({ settings: settings({ loras: [{ name: 'H3/scene-motion.safetensors', strengthModel: .5, strengthClip: .25 }] }) }),
    error => error.code === 'unsupported_h3_relay_text_lora');
});

test('the Relay experiment rejects other delivery formats rather than silently saving MP4', () => {
  for (const format of ['webm', 'avi', 'webp']) {
    assert.throws(() => build({ settings: settings({ output: { format } }) }),
      error => error.code === 'unsupported_h3_relay_output');
  }
  assert.equal(build({ settings: settings({ output: { format: 'mp4' } }) }).settings.output.format, 'mp4');
});

test('each native frame-grid duration retains its raw grid and exposes the shorter delivered continuation separately', () => {
  for (let frames = 124; frames <= 362; frames += 17) for (const continuation of [false, true]) {
    const receipt = h3RelayFrameReceipt(frames, continuation);
    assert.equal(receipt.rawFrames, frames); assert.ok(receipt.durationSeconds <= 15);
    assert.equal(receipt.expectedDeliveredFrames, frames - (continuation ? 18 : 0));
  }
  assert.equal(h3RelayFrameReceipt(209).rawFrames, 209, 'Floating-point multiplication cannot promote 209 to 226 frames');
  assert.equal(build({ settings: settings({ frames: 362 }) }).relay.rawFrames, 362);
  for (const frames of [22, 123, 125, 363, 243.1]) assert.throws(() => h3RelayFrameReceipt(frames), error => error.code === 'invalid_h3_relay_frames');
});

test('Director reserves history before grid rounding and delivers every authored frame without clamping', () => {
  for (const continued of [false, true]) for (let frames = 96; frames <= (continued ? 344 : 360); frames++) {
    const receipt = h3RelayDeliveryReceipt(frames, continued);
    assert.equal(receipt.expectedDeliveredFrames, frames);
    assert.equal(receipt.expectedDurationSeconds, frames / 24);
    assert.ok(receipt.availableDeliveredFrames >= frames);
    assert.ok(receipt.surplusTailFrames >= 0 && receipt.surplusTailFrames <= 28);
    assert.equal(receipt.historyFrames, continued ? 18 : 0);
    assert.equal((receipt.rawFrames - 5) % 17, 0);
    assert.ok(receipt.rawFrames <= 362);
  }
  assert.deepEqual(h3RelayDeliveryReceipt(240, true), { durationSeconds: 260 / 24 - 1e-7, rawFrames: 260,
    historyFrames: 18, expectedDeliveredFrames: 240, expectedDurationSeconds: 10, availableDeliveredFrames: 242, surplusTailFrames: 2 });
  for (const frames of [95, 345, 360, 363, 240.5]) {
    assert.throws(() => h3RelayDeliveryReceipt(frames, true), error => error.code === 'invalid_h3_relay_delivery_frames');
  }
});

test('Director first shot saves its exact authored duration instead of its padded Relay checkpoint duration', () => {
  const connected = directorSchemas(), result = build({ schemas: connected, deliveredFrames: 240 });
  assert.equal(inspectH3RelayDirectorSupport(connected).available, true);
  const [shotId, shot] = ofType(result, 'H3RelayGenerateShot')[0], [componentsId, components] = ofType(result, 'GetVideoComponents')[0];
  const [deliveryId, delivery] = ofType(result, 'AWIWH3RelayExactDelivery')[0];
  assert.deepEqual(components.inputs.video, [shotId, 1]);
  assert.deepEqual(delivery.inputs, { images: [componentsId, 0], frame_count: 240, audio: [componentsId, 1] });
  assert.equal(result.relay.rawFrames, 243); assert.equal(result.relay.surplusTailFrames, 3);
  assert.equal(result.relay.expectedDeliveredFrames, 240); assert.equal(result.durationSeconds, 10);
  assert.equal(result.relay.continuationMode, 'first-shot'); assert.equal(result.relay.exactDelivery, true);
  const assembled = ofType(result, 'CreateVideo')[0][1].inputs;
  assert.deepEqual(assembled.images, [deliveryId, 0]); assert.deepEqual(assembled.audio, [deliveryId, 1]); assert.equal(assembled.fps, 24);
  assert.deepEqual(normalizeWorkflow(result.graph, connected).prompt, result.prompt);
});

test('Director continuation re-encodes the selected displayed VIDEO endpoint and its audio rather than padded checkpoint history', () => {
  const acceptedVideo = { video: 'awiw_video_inputs/accepted-take.mp4', endFrame: 240, sourceId: 'accepted-source', sha256: 'a'.repeat(64) };
  const connected = directorSchemas(), result = build({ schemas: connected, acceptedVideo, deliveredFrames: 240,
    settings: settings({ guideSourceId: 'stale-static-boundary' }) });
  assert.equal(ofType(result, 'H3RelayInternalRestoreRawSequence').length, 0);
  assert.equal(ofType(result, 'H3RelayGenerateShot').length, 0);
  assert.equal(ofType(result, 'MiniMaxH3AddGuide').length, 0);
  assert.equal(ofType(result, 'H3RelayInternalModelBundlePack').length, 0);
  const [videoId, video] = ofType(result, 'LoadVideo')[0], [stateId, state] = ofType(result, 'AWIWH3RelayAcceptedVideoContext')[0];
  assert.equal(video.inputs.file, acceptedVideo.video);
  assert.deepEqual(state.inputs.video, [videoId, 0]); assert.equal(state.inputs.end_frame, 240); assert.equal(state.inputs.raw_frames, 260);
  const [contextId, context] = ofType(result, 'H3RelayInternalChainContext')[0];
  assert.deepEqual(context.inputs.state, [stateId, 0]); assert.ok(context.inputs.audio_vae);
  assert.deepEqual(ofType(result, 'BasicGuider')[0][1].inputs.conditioning, [contextId, 0]);
  assert.deepEqual(ofType(result, 'SamplerCustomAdvanced')[0][1].inputs.latent_image, [contextId, 3]);
  const [trimId, trim] = ofType(result, 'H3RelayInternalLoopTrim')[0];
  assert.deepEqual(trim.inputs.trim_frames, [contextId, 1]); assert.equal(trim.inputs.match_tail, true); assert.equal(trim.inputs.fps, 24);
  assert.deepEqual(ofType(result, 'AWIWH3RelayExactDelivery')[0][1].inputs,
    { images: [trimId, 0], audio: [trimId, 1], frame_count: 240 });
  assert.deepEqual(ofType(result, 'MiniMaxH3SigmaShift')[0][1].inputs.shift_video, 12);
  assert.equal(result.relay.continuationMode, 'accepted-video-endpoint'); assert.deepEqual(result.relay.acceptedVideo, acceptedVideo);
  assert.equal(result.relay.historyFrames, 18); assert.equal(result.durationSeconds, 10);
  const referenceNode = ofType(result, 'MiniMaxH3ReferenceToVideo')[0][1];
  assert.equal(referenceNode.inputs.length, 260); assert.ok(referenceNode.inputs['ref_images.ref_image_0']);
  assert.deepEqual(normalizeWorkflow(result.graph, connected).prompt, result.prompt);
});

test('Director requires the exact endpoint bridge and rejects ambiguous or unowned predecessor contracts', () => {
  const valid = { video: 'awiw_video_inputs/accepted.mp4', endFrame: 240 };
  assert.equal(inspectH3RelaySupport(schemas()).available, true);
  assert.equal(inspectH3RelayDirectorSupport(schemas()).available, false);
  for (const acceptedVideo of [{ ...valid, video: '../private.mp4' }, { ...valid, endFrame: 0 }, { ...valid, endFrame: 239.5 },
    { ...valid, sha256: 'incorrect' }, { ...valid, sourceId: '' }, { ...valid, trimEnd: 10 }, null]) {
    assert.throws(() => build({ schemas: directorSchemas(), acceptedVideo, deliveredFrames: 240 }),
      error => error.code === 'invalid_h3_relay_accepted_video');
  }
  assert.throws(() => build({ schemas: directorSchemas(), acceptedVideo: valid }), error => error.code === 'invalid_h3_relay_delivery_frames');
  assert.throws(() => build({ schemas: directorSchemas(), acceptedVideo: valid, deliveredFrames: 240,
    continuation: { runName: 'awiw_old', completedShots: 1 } }), error => error.code === 'invalid_h3_relay_accepted_video');
});
