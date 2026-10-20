import test from 'node:test';
import assert from 'node:assert/strict';
import { createComfyVideoService } from '../backend/comfy-video-service.mjs';
import { H3_RELAY_REVISION } from '../backend/comfy-h3-relay-workflow.mjs';
import { h3RefFixtureSchemas, h3RefFixtureSettings } from './helpers/comfy-video-h3-ref-fixture.mjs';

const node = (required, output, optional = {}) => ({ input: { required, optional }, output });
const string = () => ['STRING', { default: '' }];
const integer = (min, max) => ['INT', { min, max, default: min }];
function schemas() {
  return { ...h3RefFixtureSchemas(),
    H3RelayInternalModelBundlePack: node({ kind: string(), model: ['MODEL'], cache_tag: string() }, ['H3_RELAY_MODEL']),
    H3RelaySequenceStart: node({ run_name: string(), global_prompt: string(), width: integer(32, 2048), height: integer(32, 2048),
      h3_overlap_frames: [[18, 35, 52, 69], {}], sampler: [['euler', 'res_multistep'], {}], scheduler: [['simple', 'beta57'], {}],
      spectrum_enabled: ['BOOLEAN'] }, ['H3_RELAY_SEQUENCE', 'STRING']),
    H3RelayInternalRestoreRawSequence: node({ run_name: string(), shot_index: integer(1, 128) }, ['H3_RELAY_SEQUENCE']),
    AWIWH3RelaySequenceConfigure: node({ sequence: ['H3_RELAY_SEQUENCE'], run_name: string(),
      clip_name: [['H3/qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors'], {}],
      vae_name: [['minimax_h3_video_vae_int8_convrot.safetensors'], {}], audio_vae_name: [['minimax_h3_audio_vae_fp32.safetensors'], {}],
      clip_device: [['default', 'cpu'], {}], width: integer(32, 2048), height: integer(32, 2048) }, ['H3_RELAY_SEQUENCE']),
    H3RelayGenerateShot: { ...node({ h3_model: ['H3_RELAY_MODEL'], sequence: ['H3_RELAY_SEQUENCE'], prompt: string(), seed: integer(0, Number.MAX_SAFE_INTEGER),
      duration_seconds: ['FLOAT', { min: 1, max: 15, default: 5 }], h3_steps: integer(1, 100), output_crf: integer(0, 51),
      ref_image_size: [['match', 'max'], {}] }, ['H3_RELAY_SEQUENCE', 'VIDEO', 'STRING', 'STRING'], {
      shot_id: string(), first_frame: ['IMAGE'], reference_image_1: ['IMAGE'], reference_image_2: ['IMAGE'], reference_image_3: ['IMAGE'],
      additional_reference_images: ['COMFY_AUTOGROW_V3', { template: { input: { required: { reference_image: ['IMAGE', {}] } },
        names: Array.from({ length: 6 }, (_, i) => `reference_image_${i + 4}`), min: 0 } }],
    }), output_node: true },
    GetVideoComponents: node({ video: ['VIDEO'] }, ['IMAGE', 'AUDIO', 'FLOAT']),
  };
}
function directorSchemas() {
  return { ...schemas(),
    LoadVideo: node({ file: [['awiw_video_inputs/accepted.mp4'], {}] }, ['VIDEO']),
    AWIWH3RelayAcceptedVideoContext: node({ sequence: ['H3_RELAY_SEQUENCE'], video: ['VIDEO'], end_frame: integer(18, 3600),
      prompt: string(), seed: integer(0, Number.MAX_SAFE_INTEGER), raw_frames: integer(124, 362), h3_steps: integer(1, 100) }, ['H3_CHAIN_STATE']),
    AWIWH3RelayExactDelivery: node({ images: ['IMAGE'], frame_count: integer(1, 362) }, ['IMAGE', 'AUDIO'], { audio: ['AUDIO'] }),
    H3RelayInternalChainContext: node({ state: ['H3_CHAIN_STATE'], conditioning: ['CONDITIONING'], vae: ['VAE'], latent: ['LATENT'] },
      ['CONDITIONING', 'INT', 'BOOLEAN', 'LATENT'], { audio_vae: ['VAE'] }),
    H3RelayInternalLoopTrim: node({ images: ['IMAGE'], trim_frames: integer(0, 100), fps: ['FLOAT'], match_tail: ['BOOLEAN'],
      retain_overlap_frames: integer(0, 100) }, ['IMAGE', 'AUDIO', 'IMAGE', 'INT'], { audio: ['AUDIO'] }),
  };
}
const settings = overrides => h3RefFixtureSettings({ samplingProfileId: 'lightx2v-ref2va-4step', generateAudio: true, frames: 243, ...overrides });
function fixture(t, { connectedSchemas = schemas(), onGet, onUpload, onSubmit, bindingFailureAt, submitError } = {}) {
  const calls = []; let bindingChecks = 0;
  const service = createComfyVideoService({ getEnvironment: id => ({ id }), check: async () => ({ connection: 'connected' }), request: async () => connectedSchemas,
    assertModelNoticeAcknowledged: async key => calls.push(['notice', key]),
    validateExecutionBinding: async (id, binding) => {
      calls.push(['binding', id, binding]);
      if (++bindingChecks === bindingFailureAt) throw Object.assign(Error('Installation replaced.'), { statusCode: 409 });
      return { environmentId: id, identity: 'registered-installation' };
    },
    sources: { get: async (id, sourceId) => { calls.push(['get', sourceId]); await onGet?.(sourceId); },
      upload: async (id, sourceId, { beforeMutation }) => {
        await beforeMutation(); calls.push(['upload', sourceId]); await onUpload?.(sourceId); return `awiw_video_inputs/${sourceId}.png`;
      }, handle: async () => null, close: async () => {} },
    submit: async (environment, body) => {
      await onSubmit?.(body); await body.assertExecutionAdmission?.();
      calls.push(['submit', body]);
      if (submitError) throw submitError;
      return { job: { promptId: 'owned-relay-take', status: 'queued', progress: { value: 0, max: 4 }, videoMetadata: structuredClone(body.video) } };
    },
  });
  t.after(() => service.close()); return { service, calls };
}
const options = extra => ({ renderer: { engine: 'h3-relay', runName: 'awiw_director_take', ...extra } });
const type = (result, classType) => Object.values(result.graph?.nodes || []).filter(item => item.type === classType);

test('trusted Director generation uses Relay with owned ordered inputs, normal job submission and persisted output receipt', async t => {
  const f = fixture(t), result = await f.service.generate('env', { settings: settings({ guideSourceId: 'opening' }) }, options());
  assert.deepEqual(f.calls.filter(([kind]) => kind === 'upload').map(([, id]) => id), ['character', 'room', 'opening']);
  const body = f.calls.find(([kind]) => kind === 'submit')[1];
  assert.equal(type(result, 'H3RelayGenerateShot').length, 1);
  assert.equal(type(result, 'H3RelaySequenceStart').length, 1);
  assert.equal(type(result, 'MiniMaxH3ReferenceToVideo').length, 0);
  assert.equal(body.video.relay.revision, H3_RELAY_REVISION); assert.equal(body.video.relay.runName, 'awiw_director_take');
  assert.deepEqual(result.relay, body.video.relay); assert.equal(body.video.outputNodeId, result.outputNodeId);
  assert.equal(body.prompt[result.outputNodeId].class_type, 'SaveVideo');
  assert.equal(body.video.durationSeconds, result.durationSeconds); assert.equal(result.durationSeconds, 10.125);
  assert.equal(result.job.status, 'queued'); assert.deepEqual(result.job.progress, { value: 0, max: 4 });
  assert.deepEqual(body.executionBinding, { environmentId: 'env', identity: 'registered-installation' });
  assert.deepEqual(body.video.guideSource, { sourceId: 'opening', fileName: 'awiw_video_inputs/opening.png', frameIndex: 0 });
  assert.ok(body.video.preparationTimings.totalMs >= 0);
});

test('continuation restores the trusted prior prefix and propagates its shorter actual delivery receipt', async t => {
  const f = fixture(t), result = await f.service.generate('env', { settings: settings() }, options({ continuation: { runName: 'awiw_accepted_take', completedShots: 3 } }));
  const body = f.calls.find(([kind]) => kind === 'submit')[1];
  const restore = Object.values(body.prompt).find(node => node.class_type === 'H3RelayInternalRestoreRawSequence');
  assert.deepEqual(restore.inputs, { run_name: 'awiw_accepted_take', shot_index: 3 });
  assert.equal(body.video.relay.completedShots, 4); assert.equal(body.video.relay.sourceCompletedShots, 3);
  assert.equal(body.video.relay.sourceRunName, 'awiw_accepted_take'); assert.equal(result.durationSeconds, 9.375);
  assert.equal(body.video.relay.expectedDeliveredFrames, 225);
});

test('public Composer calls never activate a body-supplied Relay renderer or checkpoint', async t => {
  const f = fixture(t), body = { settings: settings(), renderer: options().renderer, continuation: { runName: 'awiw_untrusted', completedShots: 3 } };
  const response = await f.service.handle({ method: 'POST', path: '/api/comfy/environments/env/video/generate', body });
  assert.equal(response.status, 202); assert.equal(type(response.data, 'H3RelayGenerateShot').length, 0);
  assert.equal(type(response.data, 'MiniMaxH3ReferenceToVideo').length, 1); assert.equal(response.data.relay, undefined);
  assert.equal(f.calls.find(([kind]) => kind === 'submit')[1].video.relay, undefined);
});

test('Relay preflight uses synthetic inputs and returns capability admission without uploading or creating a job', async t => {
  const f = fixture(t), input = settings({ prompt: '', referenceSourceIds: [] }), before = structuredClone(input);
  const result = await f.service.preflight('env', { settings: input, requireGuideImage: true }, options());
  assert.equal(result.relay.engine, 'h3-relay'); assert.equal(result.settings.prompt, ''); assert.deepEqual(result.settings.referenceSourceIds, []);
  assert.equal(result.settings.guideSourceId, undefined); assert.deepEqual(input, before);
  assert.equal(f.calls.some(([kind]) => ['get', 'upload', 'submit'].includes(kind)), false);
});

test('unsupported internal renderers, checkpoint drift and missing Relay setup fail before native mutation', async t => {
  for (const internal of [{ renderer: { engine: 'other' } }, options({ runName: '../foreign' }),
    options({ continuation: { runName: 'awiw_other', completedShots: 0 } }), { renderer: options().renderer, graph: {} }]) {
    const f = fixture(t); await assert.rejects(f.service.generate('env', { settings: settings() }, internal));
    assert.equal(f.calls.some(([kind]) => ['upload', 'submit'].includes(kind)), false);
  }
  const noRelay = schemas(); delete noRelay.H3RelayGenerateShot;
  const f = fixture(t, { connectedSchemas: noRelay });
  await assert.rejects(f.service.generate('env', { settings: settings() }, options()), error => error.code === 'h3_relay_setup_required');
  assert.equal(f.calls.some(([kind]) => ['upload', 'submit'].includes(kind)), false);
});

test('canceling Director source preparation or final admission cannot queue a Relay job', async t => {
  for (const stage of ['get', 'upload', 'dispatch']) {
    const controller = new AbortController(), cancel = () => controller.abort(Object.assign(Error('Director canceled.'), { name: 'AbortError' }));
    const f = fixture(t, { ...(stage === 'get' ? { onGet: cancel } : stage === 'upload' ? { onUpload: cancel } : { onSubmit: cancel }) });
    await assert.rejects(f.service.generate('env', { settings: settings() }, { ...options(), signal: controller.signal }), { name: 'AbortError' });
    assert.equal(f.calls.some(([kind]) => kind === 'submit'), false);
    assert.equal(f.service.isPreparing('env'), false);
  }
});

test('installation replacement and native queue errors propagate through owned Relay preparation', async t => {
  const replaced = fixture(t, { bindingFailureAt: 2 });
  await assert.rejects(replaced.service.generate('env', { settings: settings() }, options()), { statusCode: 409 });
  assert.equal(replaced.calls.some(([kind]) => ['upload', 'submit'].includes(kind)), false);
  const error = Object.assign(Error('Native queue rejected this prompt.'), { statusCode: 502 }), rejected = fixture(t, { submitError: error });
  await assert.rejects(rejected.service.generate('env', { settings: settings() }, options()), error);
  assert.equal(rejected.service.isPreparing(), false);
});

test('Director catalog admits only the complete displayed-end and exact-delivery renderer contract', async t => {
  for (const connectedSchemas of [schemas(), directorSchemas()]) {
    const f = fixture(t, { connectedSchemas }), result = await f.service.catalog('env');
    const recipe = result.recipes.find(item => item.id === 'minimax-h3-ref2va');
    assert.equal(recipe.h3Relay.available, Boolean(connectedSchemas.AWIWH3RelayAcceptedVideoContext));
    assert.equal(recipe.h3Relay.version, 1); assert.equal(recipe.h3Relay.revision, H3_RELAY_REVISION);
    assert.equal(typeof recipe.h3Relay.reason, 'string');
    if (!recipe.h3Relay.available) assert.match(recipe.h3Relay.reason, /displayed-end bridge/);
    assert.equal(result.recipes.filter(item => item.id !== 'minimax-h3-ref2va').some(item => item.h3Relay !== undefined), false);
  }
});

test('trusted accepted displayed VIDEO and authored frames survive owned preparation and native submission unchanged', async t => {
  const f = fixture(t, { connectedSchemas: directorSchemas() });
  const acceptedVideo = { video: 'awiw_video_inputs/uploaded-approved-take.mp4', endFrame: 240, sourceId: 'previous-approved-take', sha256: 'a'.repeat(64) };
  const internal = options({ acceptedVideo, deliveredFrames: 240 });
  const result = await f.service.generate('env', { settings: settings({ guideSourceId: 'unused-first-frame' }) }, internal);
  const body = f.calls.find(([kind]) => kind === 'submit')[1], nodes = Object.values(body.prompt);
  assert.equal(result.durationSeconds, 10); assert.equal(body.video.durationSeconds, 10);
  assert.equal(body.video.relay.exactDelivery, true); assert.equal(body.video.relay.rawFrames, 260);
  assert.equal(body.video.relay.historyFrames, 18); assert.equal(body.video.relay.expectedDeliveredFrames, 240);
  assert.deepEqual(body.video.relay.acceptedVideo, acceptedVideo); assert.deepEqual(internal.renderer.acceptedVideo, acceptedVideo);
  assert.equal(body.video.relay.continuationMode, 'accepted-video-endpoint');
  assert.equal(nodes.find(item => item.class_type === 'LoadVideo').inputs.file, acceptedVideo.video);
  const context = nodes.find(item => item.class_type === 'AWIWH3RelayAcceptedVideoContext');
  assert.equal(context.inputs.end_frame, 240); assert.equal(context.inputs.raw_frames, 260);
  assert.equal(nodes.find(item => item.class_type === 'AWIWH3RelayExactDelivery').inputs.frame_count, 240);
  assert.equal(nodes.some(item => item.class_type === 'H3RelayInternalRestoreRawSequence'), false);
  assert.equal(nodes.some(item => item.class_type === 'MiniMaxH3AddGuide'), false);
  assert.deepEqual(f.calls.filter(([kind]) => kind === 'get').map(([, id]) => id), ['character', 'room']);
  assert.deepEqual(f.calls.filter(([kind]) => kind === 'upload').map(([, id]) => id), ['character', 'room']);
  assert.equal(body.video.guideSource, undefined);
});

test('a requested exact first shot cannot be admitted on old checkpoint-only nodes', async t => {
  const unavailable = fixture(t), admitted = fixture(t, { connectedSchemas: directorSchemas() });
  await assert.rejects(unavailable.service.generate('env', { settings: settings() }, options({ deliveredFrames: 240 })),
    error => error.code === 'h3_relay_setup_required');
  assert.equal(unavailable.calls.some(([kind]) => ['upload', 'submit'].includes(kind)), false);
  const result = await admitted.service.preflight('env', { settings: settings({ prompt: '', referenceSourceIds: [] }), requireGuideImage: true }, options({ deliveredFrames: 240 }));
  assert.equal(result.durationSeconds, 10); assert.equal(result.relay.exactDelivery, true); assert.equal(result.relay.expectedDeliveredFrames, 240);
});
