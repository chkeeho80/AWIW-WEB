import test from 'node:test';
import assert from 'node:assert/strict';
import { compileVideoWorkflow, inspectVideoCatalog, normalizeVideoSettings } from '../backend/comfy-video-workflow.mjs';
import { normalizeWorkflow } from '../backend/comfy-workflows.mjs';
import { h3RefFixtureSchemas, refTurboFile, h3RefFixtureSettings } from './helpers/comfy-video-h3-ref-fixture.mjs';
import { h3FixtureChoices, h3FixtureSettings } from './helpers/comfy-video-h3-fixture.mjs';

const oldFile = 'EarlierInstall/minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors';
const replacement = 'Installed/Video/minimax_h3_fl2v_turbo_4step_v1.2_768p_comfyui_bf16.safetensors';
const activeId = 'lightx2v-fl2va-v1.2-4step';
const retiredIds = ['lightx2v-fl2va-v1-4step', 'lightx2v-fl2va-v1-8step'];
const style = { name: 'H3/scene-motion.safetensors', strengthModel: .5, strengthClip: .25, phase: 'both' };
const node = (result, type) => Object.entries(result.prompt).find(([, value]) => value.class_type === type);
function fixture({ installed = true, shift = true } = {}) {
  const schemas = h3RefFixtureSchemas();
  for (const type of ['LoraLoader', 'LoraLoaderModelOnly']) h3FixtureChoices(schemas, type, 'lora_name', [refTurboFile, style.name, ...(installed ? [replacement] : [])]);
  if (!shift) delete schemas.MiniMaxH3SigmaShift;
  return schemas;
}

test('retired FL profiles expose upgrade metadata without remaining executable menu choices', () => {
  const recipes = inspectVideoCatalog({ schemas: fixture() }).recipes;
  const fl = recipes.find(recipe => recipe.id === 'minimax-h3');
  assert.deepEqual(fl.samplingProfiles.map(profile => profile.id), ['base', activeId]);
  assert.deepEqual(fl.retiredSamplingProfiles.map(profile => [profile.id, profile.replacementId]), retiredIds.map(id => [id, activeId]));
  assert.ok(fl.retiredSamplingProfiles.every(profile => new RegExp(profile.loraPattern).test(oldFile.split('/').at(-1))));
  assert.ok(fl.retiredSamplingProfiles.every(profile => !('available' in profile) && !('steps' in profile)));
  const ref = recipes.find(recipe => recipe.id === 'minimax-h3-ref2va');
  assert.deepEqual(ref.samplingProfiles.map(profile => profile.id), ['base', 'lightx2v-ref2va-4step']);
  assert.deepEqual(ref.retiredSamplingProfiles, []);
});

for (const samplingProfileId of retiredIds) test(`new execution upgrades ${samplingProfileId} with exact adapter replacement and canonical sampling`, () => {
  const schemas = fixture();
  for (const mode of ['text', 'image']) for (const generateAudio of [true, false]) {
    const settings = h3FixtureSettings({ samplingProfileId, mode, generateAudio, steps: 8,
      loras: [style, { name: oldFile, strengthModel: .7, strengthClip: 1, phase: 'high' }],
      ...(mode === 'image' ? { sourceId: 'first' } : {}) });
    const before = structuredClone(settings);
    const result = compileVideoWorkflow({ settings, schemas, ...(mode === 'image' ? { sourceImage: 'awiw_video_inputs/first.png' } : {}) });
    assert.deepEqual(settings, before, 'A historical settings object must remain unchanged.');
    assert.equal(result.settings.samplingProfileId, activeId); assert.equal(result.settings.steps, 4);
    assert.deepEqual(result.settings.loras, [{ name: replacement, strengthModel: 1, strengthClip: 0, phase: 'both' }, style]);
    assert.ok(!Object.values(result.prompt).some(value => value.inputs.lora_name === oldFile));
    const [shiftId, shift] = node(result, 'MiniMaxH3SigmaShift');
    assert.equal(shift.inputs.shift_video, 6); assert.equal(shift.inputs.shift_audio, 3);
    assert.deepEqual(node(result, 'BasicGuider')[1].inputs.model, [shiftId, 0]);
    assert.deepEqual(node(result, 'BasicScheduler')[1].inputs, { model: [shiftId, 0], scheduler: 'simple', steps: 4, denoise: 1 });
    assert.equal(node(result, 'KSamplerSelect')[1].inputs.sampler_name, 'euler');
    assert.equal(Boolean(node(result, 'VAEDecodeAudio')), generateAudio);
    assert.deepEqual(normalizeWorkflow(result.graph, schemas).prompt, result.prompt);
  }
});

test('retired selection still inserts the real installed replacement when its original LoRA row was absent', () => {
  const schemas = fixture();
  const settings = normalizeVideoSettings(h3FixtureSettings({ samplingProfileId: retiredIds[1], loras: [style] }), schemas);
  assert.equal(settings.samplingProfileId, activeId);
  assert.deepEqual(settings.loras, [{ name: replacement, strengthModel: 1, strengthClip: 0, phase: 'both' }, style]);
});

for (const missing of [{ installed: false }, { shift: false }]) test(`retired selection cannot silently fall back to Base: ${JSON.stringify(missing)}`, () => {
  const schemas = fixture(missing);
  for (const samplingProfileId of retiredIds) assert.throws(() => normalizeVideoSettings(h3FixtureSettings({ samplingProfileId, loras: [{ name: oldFile }] }), schemas),
    error => ['video_sampling_lora_missing', 'video_setup_required'].includes(error.code) && (missing.installed === false ? error.message.includes('v1.2_768p') : true));
  assert.equal(compileVideoWorkflow({ settings: h3FixtureSettings(), schemas }).settings.samplingProfileId, 'base');
});

test('FL retirement never converts a Ref accelerator or makes FL retirement IDs valid for Ref2VA', () => {
  const schemas = fixture();
  assert.throws(() => normalizeVideoSettings(h3FixtureSettings({ samplingProfileId: retiredIds[0], loras: [{ name: refTurboFile }] }), schemas), { code: 'video_lora_incompatible' });
  assert.throws(() => normalizeVideoSettings(h3RefFixtureSettings({ samplingProfileId: retiredIds[0] }), schemas), { code: 'invalid_video_sampling_profile' });
  assert.throws(() => normalizeVideoSettings(h3FixtureSettings({ loras: [{ name: oldFile }] }), schemas), error => ['video_lora_missing', 'video_lora_incompatible'].includes(error.code));
});
