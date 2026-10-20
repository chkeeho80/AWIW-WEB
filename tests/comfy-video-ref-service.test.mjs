import test from 'node:test';
import assert from 'node:assert/strict';
import { createComfyVideoService } from '../backend/comfy-video-service.mjs';
import { h3RefFixtureSchemas, h3RefFixtureSettings } from './helpers/comfy-video-h3-ref-fixture.mjs';

function fixture(t, { schemas = h3RefFixtureSchemas(), missing, denied = false, bindingFailureAt, deniedEnvironment } = {}) {
  let bindingChecks = 0;
  const calls = [], service = createComfyVideoService({
    getEnvironment: id => ({ id }), check: async () => ({ connection: 'connected' }),
    request: async () => schemas,
    assertModelNoticeAcknowledged: async key => { calls.push(['notice', key]); if (denied) throw Object.assign(Error('Read the H3 notice.'), { statusCode: 409 }); },
    ...(bindingFailureAt ? { validateExecutionBinding: async (environmentId, binding) => {
      calls.push(['binding', environmentId, binding]);
      if (++bindingChecks === bindingFailureAt) throw Object.assign(Error('Environment changed.'), { statusCode: 409 });
      return { environmentId, identity: 'original-installation' };
    } } : {}),
    sources: { get(env, id) { calls.push(['get', id]); if (id === missing || env === deniedEnvironment) throw Object.assign(Error('Reference unavailable in this environment.'), { statusCode: 404 }); },
      upload: async (env, id, { beforeMutation }) => { await beforeMutation(); calls.push(['upload', id]); return `awiw_video_inputs/${id}.png`; }, handle: async () => null, close() {} },
    submit: async (env, body) => { calls.push(['submit', body]); return { job: { promptId: 'ref-take' } }; },
  });
  t.after(() => service.close()); return { calls, service };
}

test('Ref2VA service resolves ordered native images and records the effective dedicated Turbo profile', async t => {
  const f = fixture(t), result = await f.service.generate('env', { settings: h3RefFixtureSettings({ samplingProfileId: 'lightx2v-ref2va-4step' }) });
  assert.deepEqual(f.calls.filter(([type]) => type === 'upload'), [['upload', 'character'], ['upload', 'room']]);
  assert.deepEqual(result.settings.referenceSourceIds, ['character', 'room']);
  assert.equal(result.settings.steps, 4);
  const body = f.calls.find(([type]) => type === 'submit')[1];
  assert.deepEqual(Object.values(body.prompt).filter(node => node.class_type === 'LoadImage').map(node => node.inputs.image),
    ['awiw_video_inputs/character.png', 'awiw_video_inputs/room.png']);
  const conditioning = Object.values(body.prompt).find(node => node.class_type === 'MiniMaxH3ReferenceToVideo');
  assert.equal(Object.keys(conditioning.inputs).filter(key => key.startsWith('ref_images.')).length, 2);
  assert.equal(f.calls[0][1], 'minimax-h3');
});

test('Ref2VA admission rejects missing references, the wrong Turbo family and notice denial before uploading or queuing', async t => {
  for (const options of [{ missing: 'room' }, { schemas: h3RefFixtureSchemas({ turboInstalled: false }) }, { denied: true }]) {
    const f = fixture(t, options);
    await assert.rejects(f.service.generate('env', { settings: h3RefFixtureSettings({ samplingProfileId: 'lightx2v-ref2va-4step' }) }));
    assert.equal(f.calls.some(([type]) => ['upload', 'submit'].includes(type)), false);
  }
  const f = fixture(t);
  for (const ids of [[], ['same', 'same'], Array.from({ length: 10 }, (_, i) => `ref${i}`)]) {
    await assert.rejects(f.service.prepare('env', { settings: h3RefFixtureSettings({ referenceSourceIds: ids }) }), { statusCode: 400 });
  }
  assert.equal(f.calls.some(([type]) => ['upload', 'submit'].includes(type)), false);
});

test('Ref4 service validates and uploads an owned frame guide, deduplicating a guide that is also a reference', async t => {
  for (const guideSourceId of ['boundary', 'room']) {
    const f = fixture(t), result = await f.service.generate('env', { settings: h3RefFixtureSettings({ guideSourceId, samplingProfileId: 'lightx2v-ref2va-4step' }) });
    assert.deepEqual(f.calls.filter(([type]) => type === 'upload').map(([, id]) => id), ['character', 'room', ...(guideSourceId === 'boundary' ? ['boundary'] : [])]);
    const body = f.calls.find(([type]) => type === 'submit')[1], nodes = Object.values(body.prompt);
    const anchor = nodes.find(node => node.class_type === 'MiniMaxH3AddGuide');
    assert.equal(anchor.inputs.frame_idx, 0);
    assert.equal(body.prompt[anchor.inputs.image[0]].inputs.image, `awiw_video_inputs/${guideSourceId}.png`);
    assert.deepEqual(result.guideSource, { sourceId: guideSourceId, fileName: `awiw_video_inputs/${guideSourceId}.png`, frameIndex: 0 });
    assert.deepEqual(body.video.guideSource, result.guideSource); assert.equal(result.settings.guideSourceId, guideSourceId);
    assert.equal(result.settings.steps, 4); assert.equal(nodes.find(node => node.class_type === 'BasicScheduler').inputs.denoise, 1);
  }
});

test('Unavailable or foreign guides, native schema drift and installation replacement fail before any upload or submit', async t => {
  for (const options of [{ missing: 'boundary' }, { deniedEnvironment: 'env' }, { schemas: h3RefFixtureSchemas({ guideInstalled: false }) }, { bindingFailureAt: 2 }]) {
    const f = fixture(t, options);
    await assert.rejects(f.service.generate('env', { settings: h3RefFixtureSettings({ guideSourceId: 'boundary', samplingProfileId: 'lightx2v-ref2va-4step' }) }));
    assert.equal(f.calls.some(([type]) => ['upload', 'submit'].includes(type)), false);
  }
});

test('Internal video preflight checks actual files and Ref4 guide capabilities before materials exist, without source or output mutation', async t => {
  const f = fixture(t), settings = h3RefFixtureSettings({ referenceSourceIds: [], samplingProfileId: 'lightx2v-ref2va-4step', prompt: '' });
  const original = structuredClone(settings), result = await f.service.preflight('env', { settings, requireGuideImage: true });
  assert.equal(result.settings.steps, 4); assert.equal(result.settings.models.primary, 'H3/minimax_h3_ref2va_pruned_int8_convrot.safetensors');
  assert.deepEqual(result.settings.referenceSourceIds, []); assert.equal(result.settings.guideSourceId, undefined); assert.equal(result.settings.sourceId, undefined);
  assert.equal(result.settings.prompt, ''); assert.deepEqual(settings, original);
  assert.equal(f.calls.some(([type]) => ['get', 'upload', 'submit'].includes(type)), false);
  for (const options of [{ schemas: h3RefFixtureSchemas({ guideInstalled: false }) }, { schemas: h3RefFixtureSchemas({ turboInstalled: false }) }, { denied: true }, { bindingFailureAt: 2 }]) {
    const invalid = fixture(t, options);
    await assert.rejects(invalid.service.preflight('env', { settings, requireGuideImage: true }));
    assert.equal(invalid.calls.some(([type]) => ['get', 'upload', 'submit'].includes(type)), false);
  }
  const noModel = h3RefFixtureSchemas(); noModel.UNETLoader.input.required.unet_name[0] = [];
  const unavailable = fixture(t, { schemas: noModel });
  await assert.rejects(unavailable.service.preflight('env', { settings, requireGuideImage: true }), error => error.code === 'video_setup_required');
  await assert.rejects(f.service.preflight('env', { settings: { ...settings, referenceSourceIds: ['duplicate', 'duplicate'] }, requireGuideImage: true }), error => error.code === 'invalid_video_references');
  assert.equal(f.calls.some(([type]) => ['get', 'upload', 'submit'].includes(type)), false);
  assert.equal(await f.service.handle({ method: 'GET', path: '/api/comfy/environments/env/video/preflight' }), null, 'Synthetic-source preflight has no public HTTP route');
});
