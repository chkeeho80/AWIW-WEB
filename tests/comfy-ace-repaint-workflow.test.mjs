import test from 'node:test';
import assert from 'node:assert/strict';
import { compileMusicWorkflow } from '../backend/comfy-music-workflow.mjs';
import { inspectAceMusicCatalog, ACE_REPAINT_RUNTIME_PROFILE } from '../backend/comfy-ace-music-workflow.mjs';
import { musicSettingsFromGraph, normalizeCachedMusicSettings } from '../backend/gallery-audio.mjs';
import { aceRepaintFixtureSchemas, aceRepaintFixtureSettings, aceRepaintFixtureSource } from './helpers/comfy-ace-repaint-fixture.mjs';
import { aceMusicFixtureSettings } from './helpers/comfy-ace-music-fixture.mjs';

const compile = (settings = aceRepaintFixtureSettings(), schemas = aceRepaintFixtureSchemas(), sourceAudio = aceRepaintFixtureSource()) => compileMusicWorkflow({ settings, schemas, sourceAudio });
const node = (result, type) => Object.entries(result.prompt).find(([, row]) => row.class_type === type);

test('Repaint readiness requires exact versioned runtime while old text-to-music generation stays available', () => {
  const schemas = aceRepaintFixtureSchemas(); assert.equal(inspectAceMusicCatalog({ schemas }).repaint.ready, true);
  delete schemas.AWIWACEStep15EditBridge; const catalog = inspectAceMusicCatalog({ schemas });
  assert.equal(catalog.ready, true); assert.equal(catalog.repaint.ready, false); assert.ok(catalog.repaint.missingNodes.includes('AWIWACEStep15EditBridge'));
  assert.ok(node(compile(aceMusicFixtureSettings(), schemas), 'EmptyAceStep1.5LatentAudio'));
  assert.throws(() => compile(undefined, schemas), { code: 'music_repaint_unavailable' });
  const old = aceRepaintFixtureSchemas(); old.AWIWACEStep15SpliceAudio.description = 'different runtime'; assert.equal(inspectAceMusicCatalog({ schemas: old }).repaint.ready, false);
});

test('Repaint uses original waveform context, selected edit guider and official outside restoration rather than a longer text-only rerun', () => {
  const result = compile(), [originalId] = node(result, 'LoadAudio'), [sourceId, source] = node(result, 'VAEEncodeAudio');
  const [textId, text] = node(result, 'AWIWACEStep15RepaintTextEncode'), [guiderId, guider] = node(result, 'AWIWACEStep15EditBridge');
  const [sampleId, sample] = node(result, 'SamplerCustomAdvanced'), [decodedId] = node(result, 'VAEDecodeAudio'), [spliceId, splice] = node(result, 'AWIWACEStep15SpliceAudio');
  assert.deepEqual(source.inputs.audio, [originalId, 0]); assert.deepEqual(guider.inputs.source_latents, [sourceId, 0]);
  assert.deepEqual(guider.inputs.positive, [textId, 0]); assert.equal(guider.inputs.extend_right_seconds, 8);
  assert.equal(guider.inputs.repaint_start_seconds, 37); assert.equal(guider.inputs.repaint_end_seconds, 48);
  assert.deepEqual(sample.inputs.guider, [guiderId, 0]); assert.deepEqual(sample.inputs.latent_image, [guiderId, 1]);
  assert.deepEqual(node(result, 'VAEDecodeAudio')[1].inputs.samples, [sampleId, 1]);
  assert.deepEqual(splice.inputs.original_audio, [originalId, 0]); assert.deepEqual(splice.inputs.processed_audio, [decodedId, 0]);
  assert.equal(splice.inputs.target_seconds, 48); assert.equal(splice.inputs.crossfade_seconds, 0);
  assert.deepEqual(Object.values(result.prompt).at(-1).inputs.audio, [spliceId, 0]);
  assert.equal(Object.hasOwn(text.inputs, 'generate_audio_codes'), false); assert.equal(node(result, 'EmptyAceStep1.5LatentAudio'), undefined);
  assert.equal(result.graph.extra.awiw_composer.runtimeProfile, ACE_REPAINT_RUNTIME_PROFILE);
  assert.equal(result.settings.sourceRevision, aceRepaintFixtureSource().revision);
});

test('Repaint refuses absent/stale/untrusted audio, invalid time ranges and silent extra-duration gaps', () => {
  const settings = aceRepaintFixtureSettings();
  const withoutDuration = { ...settings }; delete withoutDuration.maxDuration;
  assert.throws(() => compile(withoutDuration), { code: 'invalid_music_settings' });
  for (const update of [{ taskType: 'cover' }, { repaintingStart: -1 }, { repaintingEnd: 36 }, { repaintingEnd: 100 }, { repaintingStart: 47 }, { sourceAssetId: '/tmp/song.flac' }]) assert.throws(() => compile({ ...settings, ...update }));
  assert.throws(() => compile(settings, undefined, {}), { code: 'music_source_required' });
  assert.throws(() => compile(settings, undefined, { ...aceRepaintFixtureSource(), revision: 'changed' }), { code: 'music_source_required' });
  assert.throws(() => compile(settings, undefined, { ...aceRepaintFixtureSource(), file: '../../song.flac' }), { code: 'music_source_required' });
  assert.throws(() => compile({ ...settings, maxDuration: 52 }), { code: 'invalid_music_settings' });
  assert.throws(() => compile({ ...settings, maxDuration: 39, repaintingStart: 32, repaintingEnd: 39 }), { code: 'invalid_music_settings' });
  assert.throws(() => compile({ ...settings, taskType: 'text2music' }), { code: 'invalid_music_settings' });
});

test('Music asset metadata and cached reuse retain pinned source identity and Repaint interval', () => {
  const result = compile(), restored = musicSettingsFromGraph(result.prompt, result.graph);
  for (const key of ['taskType', 'sourceAssetId', 'sourceRevision', 'repaintingStart', 'repaintingEnd', 'maxDuration']) assert.equal(restored[key], result.settings[key]);
  const normalized = normalizeCachedMusicSettings({ promptGraph: result.prompt, workflow: result.graph, music: { settings: { style: 'older metadata' } } });
  assert.equal(normalized.music.settings.sourceAssetId, 'image_original'); assert.equal(normalized.music.settings.taskType, 'repaint');
});

test('Repaint preserves measured fractional source and requested total durations', () => {
  const settings = { ...aceRepaintFixtureSettings(), maxDuration: 40.032, repaintingStart: 37, repaintingEnd: 40.032 };
  const result = compile(settings, undefined, { ...aceRepaintFixtureSource(), duration: 40.032 });
  assert.equal(node(result, 'AWIWACEStep15EditBridge')[1].inputs.extend_right_seconds, 0);
  assert.equal(node(result, 'AWIWACEStep15SpliceAudio')[1].inputs.target_seconds, 40.032);
  assert.equal(result.graph.extra.awiw_composer.source.duration, 40.032);
});
