import test from 'node:test';
import assert from 'node:assert/strict';
import { setLocale } from '../src/i18n.js';
import { composerHint,modelHubTarget,readModelHubTarget,modelHubBundleId } from '../src/composer-hints.js';
import { composerHintMessages } from '../src/locales/composer-hints.js';
import { compileImageWorkflow, listImageRecipes } from '../backend/comfy-image-workflow.mjs';
import { compileVideoWorkflow, inspectVideoCatalog } from '../backend/comfy-video-workflow.mjs';
import { compileVideoUpscaleWorkflow, inspectVideoUpscaleCatalog } from '../backend/comfy-video-upscale-workflow.mjs';
import { compileMusicWorkflow, inspectMusicCatalog } from '../backend/comfy-music-workflow.mjs';
import { compileAceMusicWorkflow, inspectAceMusicCatalog } from '../backend/comfy-ace-music-workflow.mjs';
import { compileRadioWorkflow, inspectRadioCatalog } from '../backend/comfy-radio-workflow.mjs';
import { videoModelChoices } from '../src/composer-video-models.js';
import { createComfyImageService } from '../backend/comfy-image-service.mjs';
import { createComfyVideoService } from '../backend/comfy-video-service.mjs';
import { createComfyMusicService } from '../backend/comfy-music-service.mjs';
import { createComfyRadioService } from '../backend/comfy-radio-service.mjs';
import { createComfyVideoUpscaleService } from '../backend/comfy-video-upscale-service.mjs';
import { imageFixtureSnapshot, imageFixtureSchemas } from './helpers/comfy-image-fixture.mjs';
import { videoFixtureSchemas } from './helpers/comfy-video-fixture.mjs';
import { musicFixtureSchemas } from './helpers/comfy-music-fixture.mjs';
import { aceMusicFixtureSchemas } from './helpers/comfy-ace-music-fixture.mjs';

test('Model Hub handoff keeps the actual environment, exact supported bundle and a bounded return route',()=>{
 for(const [recipe,bundle]of [['krea2-turbo','krea2'],['sd15-checkpoint','sd15'],['sdxl-checkpoint','sdxl'],['seedvr2','seedvr2-core'],['minimax-h3-ref2va','minimax-h3-ref2va'],['minimax-h3-fl2va-turbo','minimax-h3-fl2va-turbo'],['ace-step-1.5','ace-step-1.5']]){
  const route=modelHubTarget({environmentId:'running-env',bundleId:recipe,returnTo:'composer/video'});
  assert.deepEqual(readModelHubTarget('#comfy/'+route),{environmentId:'running-env',bundleId:bundle,returnTo:'composer/video'});
 }
 assert.deepEqual(readModelHubTarget('?environmentId=bad%2Fpath&bundle=bad%3Cscript%3E&returnTo=https%3A%2F%2Fevil.test'),{environmentId:'',bundleId:'',returnTo:''});
 assert.equal(modelHubBundleId('unknown-native-model'),'unknown-native-model','Unknown targets are shown honestly, not remapped to an unrelated bundle.');
 assert.equal(modelHubTarget({returnTo:'//evil.test'}),'model-hub');
 for (const returnTo of ['assets/models', 'director/music-video', 'composer/music-video', 'director/radio', 'composer/radio']) {
  assert.equal(readModelHubTarget(modelHubTarget({bundleId:'ltx23',returnTo})).returnTo,returnTo,'Both the moved workspace and existing Model Hub tabs must retain their return link.');
 }
 const accelerated=modelHubTarget({environmentId:'running-env',bundleId:'minimax-h3-ref2va',returnTo:'composer/video',componentIds:['turbo','turbo','../bad']});
 assert.deepEqual(readModelHubTarget(accelerated),{environmentId:'running-env',bundleId:'minimax-h3-ref2va',returnTo:'composer/video',componentIds:['turbo']});
 assert.deepEqual(readModelHubTarget(modelHubTarget({bundleId:'ltx23',componentIds:[]})),{environmentId:'',bundleId:'ltx23',returnTo:'',componentIds:[]},'An explicitly empty target must remain distinguishable from a normal full-bundle entry.');
});

test('every supported hint has both languages with matching interpolation fields', () => {
  assert.deepEqual(Object.keys(composerHintMessages.ko).sort(), Object.keys(composerHintMessages.en).sort());
  for (const [code, en] of Object.entries(composerHintMessages.en)) {
    const placeholders = text => [...text.matchAll(/\{(\w+)\}/g)].map(([, name]) => name).sort();
    assert.deepEqual(placeholders(composerHintMessages.ko[code]), placeholders(en), code);
  }
});

test('image catalog exposes localizable native/refiner/upscale guidance while preserving failure codes and diagnostics', t => {
  t.after(() => setLocale('en')); setLocale('ko');
  const schemas = imageFixtureSchemas(), snapshot = imageFixtureSnapshot();
  delete schemas.Anythingwhatiwant_ImageRefiner;
  delete schemas.VAEEncode;
  delete schemas.ModelSamplingAuraFlow;
  const recipes = listImageRecipes(snapshot, schemas);
  const shifted = recipes.find(recipe => recipe.missingNodes.includes('ModelSamplingAuraFlow'));
  assert.equal(shifted.reasonCode, 'missing_nodes');
  assert.equal(shifted.reasonTextCode, 'imageNativeNodes');
  assert.deepEqual(shifted.reasonValues.nodes, ['ModelSamplingAuraFlow']);
  assert.match(composerHint(shifted), /ModelSamplingAuraFlow.*ComfyUI.*업데이트/);
  assert.match(shifted.reason, /Update ComfyUI/);
  const processing = recipes[0].processing;
  assert.equal(processing.refiner.reasonCode, 'imageRefiner');
  assert.match(composerHint(processing.refiner), /AWIW Image Refiner.*설치/);
  assert.equal(processing.upscale.vaeModes.auto.reasonCode, 'imageVaeAuto');
  assert.match(composerHint(processing.upscale.vaeModes.auto), /VAEEncode.*업데이트/);
  const noAwiw = listImageRecipes(snapshot, {})[0];
  assert.equal(noAwiw.reasonCode, 'missing_nodes');
  assert.match(composerHint(noAwiw), /AWIW 노드를 설치/);
  assert.match(composerHint(noAwiw.processing.upscale), /SeedVR2.*설치/);
});

test('video catalog localizes model/audio/LoRA reasons and the computer recommendation without changing readiness', t => {
  t.after(() => setLocale('en')); setLocale('ko');
  const schemas = videoFixtureSchemas();
  delete schemas.LTXVAudioVAEDecode;
  delete schemas.LoraLoader; delete schemas.LoraLoaderModelOnly;
  schemas.UNETLoader.input.required.unet_name[0] = [];
  const catalog = inspectVideoCatalog({ schemas });
  const ltx = catalog.recipes.find(recipe => recipe.id === 'ltx23');
  assert.equal(ltx.available, false);
  assert.equal(ltx.reasonCode, 'videoFiles');
  assert.match(composerHint(ltx), /확산 모델/);
  assert.equal(ltx.audioSupport.reasonCode, 'videoAudioNodes');
  assert.match(composerHint(ltx.audioSupport), /LTXVAudioVAEDecode/);
  assert.match(composerHint(ltx.loraSupport), /LoRA 로더.*업데이트/);
  assert.match(composerHint(catalog.recommendation, 'message'), /640 × 384.*메모리/);
  const choice = videoModelChoices(ltx, ltx.defaults).current;
  assert.equal(choice.ready, false);
  assert.match(choice.reason, /LTXVAudioVAEDecode/);
  const wan = catalog.recipes.find(recipe => recipe.id === 'wan22-i2v');
  assert.match(composerHint(wan.audioSupport), /오디오 생성을 지원하지/);
  const upscale = inspectVideoUpscaleCatalog();
  assert.equal(upscale.reasonCode, 'videoUpscaleNodes');
  assert.match(composerHint(upscale), /SeedVR2Preprocess/);
});

test('Music, ACE-Step and Radio expose bilingual setup reasons with exact node and model identities', t => {
  t.after(() => setLocale('en')); setLocale('ko');
  const schemas = musicFixtureSchemas(); delete schemas.YuE2GenerateMusic;
  const music = inspectMusicCatalog({ schemas });
  assert.equal(music.reasonCode, 'musicNodes');
  assert.match(composerHint(music), /YuE2GenerateMusic/);
  const emptyAce = aceMusicFixtureSchemas(); emptyAce.CheckpointLoaderSimple.input.required.ckpt_name[0] = [];
  const ace = inspectAceMusicCatalog({ schemas: emptyAce });
  assert.equal(ace.reasonCode, 'aceCheckpoint');
  assert.match(composerHint(ace), /ace_step_1\.5_turbo_aio\.safetensors.*추가/);
  const radio = inspectRadioCatalog();
  assert.equal(radio.reasonCode, 'radioSpeech');
  assert.match(composerHint(radio), /AWIW Radio 음성 노드를 설치/);
  const offline = inspectRadioCatalog({ connection: { connection: 'offline' } });
  assert.equal(offline.reasonCode, 'startEnvironment');
  assert.match(composerHint(offline), /런처.*시작/);
  setLocale('en');
  assert.equal(composerHint(ace), ace.reason);
  assert.equal(composerHint(music), music.reason);
});

test('only structured codes translate; unstructured, unknown and incomplete diagnostics remain inspectable', t => {
  t.after(() => setLocale('en')); setLocale('ko');
  const known = { message: 'Update ComfyUI for compatible native Music nodes: YuE2GenerateMusic, SaveAudio.', messageCode: 'musicNodes', messageValues: { nodes: ['YuE2GenerateMusic', 'SaveAudio'] } };
  assert.match(composerHint(known, 'message'), /음악 노드.*YuE2GenerateMusic, SaveAudio/);
  assert.match(composerHint({ reasonCode: 'videoFiles', reasonValues: { fields: ['primary', 'textEncoders', 'vaes'] } }), /확산 모델, 텍스트 인코더, VAE/);
  assert.equal(composerHint(known.message), known.message, 'English diagnostic text never acts as an inferred translation key.');
  const unknown = 'CustomNode: failed to open C:\\Models\\특수 모델.safetensors (device 3).';
  assert.equal(composerHint(unknown), unknown);
  assert.equal(composerHint({ reasonCode: 'futureCode', reason: unknown }), unknown);
  assert.equal(composerHint({ reasonCode: 'videoAudioNodes', reason: unknown, reasonValues: {} }), unknown);
  assert.equal(composerHint({ reasonCode: 'musicNodes', reasonValues: { nodes: ['노드/ExactNode'] } }), '호환되는 기본 음악 노드를 사용할 수 있도록 ComfyUI를 업데이트하세요: 노드/ExactNode.');
});

test('prepare failures carry localizable metadata with original English messages and classification intact', t => {
  t.after(() => setLocale('en')); setLocale('ko');
  const image = imageFixtureSchemas(); delete image.ModelSamplingAuraFlow;
  const cases = [
    [() => compileImageWorkflow({ settings: { recipeId: 'qwen-image', prompt: 'Preserve my prompt' }, schemas: image, snapshot: imageFixtureSnapshot() }), 'imageNativeNodes', 'missing_nodes', /ModelSamplingAuraFlow/],
    [() => compileMusicWorkflow({ settings: {}, schemas: {} }), 'musicNodes', 'music_setup_required', /YuE2GenerateMusic/],
    [() => compileAceMusicWorkflow({ settings: {}, schemas: {} }), 'aceNodes', 'music_setup_required', /TextEncodeAceStepAudio1.5/],
    [() => compileRadioWorkflow({ settings: {}, schemas: {} }), 'radioSpeech', undefined, /음성 노드/],
    [() => compileVideoWorkflow({ settings: { recipeId: 'ltx23' }, schemas: {} }), 'updateNodes', 'video_setup_required', /UNETLoader/],
    [() => compileVideoUpscaleWorkflow({ schemas: {}, sourceVideo: 'source.mp4' }), 'videoUpscaleNodes', 'video_upscale_setup_required', /SeedVR2Preprocess/],
  ];
  for (const [run, messageCode, code, rendered] of cases) assert.throws(run, error => {
    assert.equal(error.messageCode, messageCode); assert.equal(error.code, code); assert.equal(error.statusCode, 400);
    assert.match(error.message, /Install|Update/);
    assert.match(composerHint(error, 'message'), rendered);
    assert.notEqual(composerHint(error, 'message'), error.message);
    return true;
  });
});

test('current service connection errors supply explicit localization codes before any execution', async t => {
  t.after(() => setLocale('en')); setLocale('ko');
  const dependencies = { getEnvironment: id => ({ id }), check: async () => ({ connection: 'offline' }),
    request: () => assert.fail('An offline service must not request node data.'), submit: () => assert.fail('No job may be submitted.') };
  for (const [create, code] of [[createComfyImageService, 'environmentOffline'], [createComfyVideoService, 'environmentOffline'],
    [createComfyMusicService, 'environmentOffline'], [createComfyRadioService, 'startEnvironment'], [createComfyVideoUpscaleService, 'videoUpscaleEnvironment']]) {
    const service = create(dependencies);
    await assert.rejects(service.catalog('env'), error => {
      assert.equal(error.statusCode, 409); assert.equal(error.messageCode, code);
      assert.match(error.message, /ComfyUI/);
      assert.match(composerHint(error, 'message'), /시작/);
      return true;
    });
  }
});
