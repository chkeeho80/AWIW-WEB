import test from 'node:test';
import assert from 'node:assert/strict';
import { compileVideoWorkflow, inspectVideoCatalog, normalizeVideoSettings } from '../backend/comfy-video-workflow.mjs';
import { normalizeWorkflow } from '../backend/comfy-workflows.mjs';
import { h3FixtureChoices, h3FixtureModels, h3FixtureSettings } from './helpers/comfy-video-h3-fixture.mjs';
import { h3RefFixtureSchemas, refTurboFile } from './helpers/comfy-video-h3-ref-fixture.mjs';

const id = 'lightx2v-fl2va-v1.2-4step';
const v12 = 'Accelerators/minimax_h3_fl2v_turbo_4step_v1.2_768p_comfyui_bf16.safetensors';
const v1 = 'Accelerators/minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors';
const style = { name: 'H3/scene-motion.safetensors', strengthModel: .5, strengthClip: .25, phase: 'both' };
const dedicated = name => ({ name, strengthModel: 1, strengthClip: 0, phase: 'both' });
const recipe = schemas => inspectVideoCatalog({ schemas }).recipes.find(r => r.id === 'minimax-h3');
const node = (result, type) => Object.entries(result.prompt).find(([, value]) => value.class_type === type);
function fixture({ installed = true, shift = true } = {}) {
  const schemas = h3RefFixtureSchemas();
  const misleading = v12.replace('v1.2', 'v1.1');
  for (const type of ['LoraLoader', 'LoraLoaderModelOnly']) {
    h3FixtureChoices(schemas, type, 'lora_name', [v1, refTurboFile, style.name, misleading, `${v12}.backup.safetensors`, ...(installed ? [v12] : [])]);
  }
  if (!shift) delete schemas.MiniMaxH3SigmaShift;
  return schemas;
}

test('v1.2 matches only its exact adapter and does not change Base or Ref2VA defaults', () => {
  const schemas = fixture(), r = recipe(schemas), profile = r.samplingProfiles.find(p => p.id === id);
  assert.equal(profile.available, true);
  assert.deepEqual(profile.matchingLoras, [v12]);
  assert.equal(profile.supportedModelBasename, h3FixtureModels.primary.split('/').at(-1));
  assert.equal(r.defaults.samplingProfileId, 'base');
  assert.equal(r.defaults.steps, 20);
  assert.deepEqual(r.defaults.loras, []);
  const ref = inspectVideoCatalog({ schemas }).recipes.find(p => p.id === 'minimax-h3-ref2va');
  assert.deepEqual(ref.samplingProfiles.map(p => p.id), ['base', 'lightx2v-ref2va-4step']);
});

test('v1.2 compiles the validated 4-step 6/3 graph for text/image and audio/silent paths', () => {
  const schemas = fixture();
  for (const mode of ['text', 'image']) for (const generateAudio of [true, false]) {
    const settings = h3FixtureSettings({ samplingProfileId: id, mode, generateAudio, steps: 20,
      width: 864, height: 480, frames: 362, fps: 24, seed: 816642744497744,
      ...(mode === 'image' ? { sourceId: 'first' } : {}) });
    const before = structuredClone(settings);
    const result = compileVideoWorkflow({ settings, schemas, ...(mode === 'image' ? { sourceImage: 'awiw_video_inputs/first.png' } : {}) });
    assert.deepEqual(settings, before);
    assert.equal(result.settings.steps, 4);
    assert.deepEqual(result.settings.loras, [dedicated(v12)]);
    const [loraId, lora] = node(result, 'LoraLoaderModelOnly'), [shiftId, shift] = node(result, 'MiniMaxH3SigmaShift');
    assert.equal(lora.inputs.lora_name, v12); assert.equal(lora.inputs.strength_model, 1);
    assert.deepEqual(shift.inputs, { model: [loraId, 0], shift_video: 6, shift_audio: 3 });
    assert.deepEqual(node(result, 'BasicGuider')[1].inputs.model, [shiftId, 0]);
    assert.deepEqual(node(result, 'BasicScheduler')[1].inputs, { model: [shiftId, 0], scheduler: 'simple', steps: 4, denoise: 1 });
    assert.equal(node(result, 'KSamplerSelect')[1].inputs.sampler_name, 'euler');
    const cond = node(result, 'MiniMaxH3ImageToVideo')[1].inputs;
    assert.equal(cond.length, 362); assert.equal(cond.width, 864); assert.equal(cond.height, 480);
    assert.equal(Boolean(cond.first_frame), mode === 'image');
    const decodedAudio = node(result, 'VAEDecodeAudio'), video = node(result, 'CreateVideo')[1];
    assert.equal(Boolean(decodedAudio), generateAudio);
    if (generateAudio) {
      assert.deepEqual(video.inputs.audio, [decodedAudio[0], 0]);
      assert.deepEqual(decodedAudio[1].inputs.samples, [node(result, 'SamplerCustomAdvanced')[0], 0]);
      const audioVae = result.prompt[decodedAudio[1].inputs.vae[0]];
      assert.equal(audioVae.inputs.vae_name, h3FixtureModels.audioVae);
    } else assert.equal(video.inputs.audio, undefined);
    assert.equal(node(result, 'SaveVideo')[1].inputs.format, 'mp4');
    assert.deepEqual(normalizeWorkflow(result.graph, schemas).prompt, result.prompt);
  }
});

test('v1.2 rejects wrong accelerators, altered weights, duplicate adapters and accelerated base checkpoints', () => {
  const schemas = fixture();
  const normalize = overrides => normalizeVideoSettings(h3FixtureSettings({ samplingProfileId: id, ...overrides }), schemas);
  for (const name of [v1, refTurboFile]) {
    assert.throws(() => normalize({ loras: [dedicated(name)] }), { code: 'video_lora_incompatible' });
  }
  for (const row of [{ strengthModel: .5, strengthClip: 0 }, { strengthModel: 1, strengthClip: 1 }]) {
    assert.throws(() => normalize({ loras: [{ name: v12, ...row }] }), { code: 'invalid_video_sampling_lora' });
  }
  assert.throws(() => normalize({ loras: [dedicated(v12), dedicated(v12)] }), { code: 'invalid_video_sampling_lora' });
  assert.throws(() => normalizeVideoSettings(h3FixtureSettings({ loras: [dedicated(v12)] }), schemas), { code: 'video_lora_incompatible' });
  assert.equal(normalizeVideoSettings(h3FixtureSettings({ samplingProfileId: 'lightx2v-fl2va-v1-4step', loras: [dedicated(v12)] }), schemas).samplingProfileId, id);
  const hybrid = 'H3/dasiwa_minimax_h3_hybrid_turbo.safetensors';
  h3FixtureChoices(schemas, 'UNETLoader', 'unet_name', [h3FixtureModels.primary, hybrid]);
  assert.throws(() => normalize({ models: { primary: hybrid } }), { code: 'video_sampling_model_incompatible' });
});

test('retired v1.0 execution uses v1.2 without mutating saved input and Base remains unchanged', () => {
  const schemas = fixture();
  for (const steps of [4, 8]) {
    const settings = h3FixtureSettings({ samplingProfileId: `lightx2v-fl2va-v1-${steps}step`, steps, loras: [dedicated(v1)] });
    const original = structuredClone(settings), result = compileVideoWorkflow({ settings, schemas });
    assert.deepEqual(settings, original); assert.equal(result.settings.steps, 4);
    assert.equal(result.settings.samplingProfileId, id);
    assert.equal(node(result, 'LoraLoaderModelOnly')[1].inputs.lora_name, v12);
    assert.equal(node(result, 'MiniMaxH3SigmaShift')[1].inputs.shift_video, 6);
  }
  const base = compileVideoWorkflow({ settings: h3FixtureSettings({ steps: 20 }), schemas });
  assert.equal(base.settings.samplingProfileId, 'base'); assert.equal(base.settings.steps, 20);
  assert.equal(node(base, 'LoraLoaderModelOnly'), undefined); assert.equal(node(base, 'MiniMaxH3SigmaShift'), undefined);
});

for (const missing of [{ installed: false }, { shift: false }]) test(`v1.2 missing dependency stays unavailable without breaking Base: ${JSON.stringify(missing)}`, () => {
  const schemas = fixture(missing), r = recipe(schemas), profile = r.samplingProfiles.find(p => p.id === id);
  assert.equal(profile.available, false); assert.equal(r.available, true); assert.equal(r.samplingProfiles[0].available, true);
  assert.throws(() => normalizeVideoSettings(h3FixtureSettings({ samplingProfileId: id }), schemas), error => ['video_setup_required', 'video_sampling_lora_missing'].includes(error.code));
  const result = compileVideoWorkflow({ settings: h3FixtureSettings(), schemas });
  assert.equal(result.settings.samplingProfileId, 'base'); assert.deepEqual(result.settings.loras, []);
});
