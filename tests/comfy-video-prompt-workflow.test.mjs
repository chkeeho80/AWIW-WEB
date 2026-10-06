import test from 'node:test';
import assert from 'node:assert/strict';
import { compileVideoPromptWorkflow, inspectVideoPromptCatalog, extractKnownPreview, VIDEO_PROMPT_OUTPUT_NODE_ID, VIDEO_PROMPT_SYSTEM_PROMPT } from '../backend/comfy-video-prompt-workflow.mjs';
import { normalizeWorkflow } from '../backend/comfy-workflows.mjs';
import { videoPromptFixtureSchemas, videoPromptFixtureSettings } from './helpers/comfy-video-prompt-fixture.mjs';

const build = (settings = {}, schemas = videoPromptFixtureSchemas(), sourceImage = 'awiw_video_inputs/registered.png') =>
  compileVideoPromptWorkflow({ settings: videoPromptFixtureSettings(settings), schemas, sourceImage });

test('native I2V graph connects motion policy through the supported STRING input and preserves authored Korean instructions', () => {
  const schemas = videoPromptFixtureSchemas(), before = structuredClone(schemas), result = build({}, schemas);
  assert.deepEqual(normalizeWorkflow(result.graph, schemas).prompt, result.prompt);
  assert.deepEqual(schemas, before, 'fresh uploaded image inventory must not mutate shared schemas');
  assert.equal(result.graph.nodes.length, 5); assert.equal(result.graph.links.length, 4);
  assert.equal(result.prompt['1'].class_type, 'CLIPLoader'); assert.equal(result.prompt['1'].inputs.type, 'ltxv');
  const generator = result.prompt['3'];
  assert.deepEqual(generator.inputs.image, ['2', 0]); assert.deepEqual(generator.inputs.clip, ['1', 0]);
  assert.ok(generator.inputs.prompt.includes(videoPromptFixtureSettings().intent));
  assert.ok(generator.inputs.prompt.includes(videoPromptFixtureSettings().prompt));
  assert.equal(generator.inputs.use_default_template, true); assert.deepEqual(generator.inputs.system_prompt, ['0', 0]);
  assert.equal(result.prompt['0'].class_type, 'PrimitiveStringMultiline'); assert.equal(result.prompt['0'].inputs.value, VIDEO_PROMPT_SYSTEM_PROMPT);
  assert.equal(result.graph.nodes.find(node => node.id === 0).widgets_values_named.value, VIDEO_PROMPT_SYSTEM_PROMPT);
  assert.equal(generator.inputs.thinking, false); assert.equal(generator.inputs.mtp, 'off');
  assert.equal(generator.inputs['sampling_mode.seed'], 123); assert.equal(generator.inputs.max_length, 512);
  assert.equal(result.outputNodeId, VIDEO_PROMPT_OUTPUT_NODE_ID);
  assert.deepEqual(result.prompt[result.outputNodeId].inputs.source, ['3', 0]);
  assert.equal(result.graph.nodes.at(-1).inputs[0].type, '*');
  assert.ok(result.graph.nodes.every(node => !['UNETLoader', 'VAELoader', 'SaveText', 'SaveVideo'].includes(node.type)));
});

test('an empty request explicitly proposes grounded motion while authored guidance stays exact and secondary', () => {
  const imageOnly = build({ intent: '', prompt: '' }), request = imageOnly.prompt['3'].inputs.prompt;
  assert.match(request, /No motion was specified/); assert.match(request, /physically plausible action/); assert.match(request, /Clip duration: 6 seconds/);
  assert.equal(request.includes('Optional current scene guidance'), false);
  const instruction = '천천히 미소를 지어줘.';
  const intent = build({ intent: instruction, prompt: '' }).prompt['3'].inputs.prompt;
  assert.ok(intent.endsWith(instruction)); assert.equal(intent.includes('No motion was specified'), false);
  const guidance = build({ intent: '', prompt: instruction }).prompt['3'].inputs.prompt;
  assert.ok(guidance.endsWith(instruction)); assert.match(guidance, /secondary to the image and motion request/);
  assert.equal(build({ model: 'gemma4_e4b_it_fp8_scaled.safetensors' }).prompt['1'].inputs.clip_name, 'gemma4_e4b_it_fp8_scaled.safetensors');
});

test('duration, audio and explicit stillness produce one grounded request without replacing user intent', () => {
  const instruction = '카메라는 고정하고 고양이가 가만히 앉아 있게 해줘. 대사는 "안녕" 그대로 유지해줘.', silent = build({ intent: instruction, prompt: '', durationSeconds: 49 / 24, includeAudio: false });
  assert.equal(silent.settings.durationSeconds, 49 / 24); assert.equal(silent.settings.includeAudio, false); assert.match(silent.prompt['3'].inputs.prompt, /Clip duration: 2\.042 seconds/); assert.match(silent.prompt['3'].inputs.prompt, /Audio generation: disabled/); assert.ok(silent.prompt['3'].inputs.prompt.endsWith(instruction));
  assert.match(silent.prompt['0'].inputs.value, /Explicitly requested stillness must remain still/);
  const audible = build({ durationSeconds: 8, includeAudio: true }); assert.match(audible.prompt['3'].inputs.prompt, /Audio generation: enabled/); assert.match(audible.prompt['3'].inputs.prompt, /do not invent speech or music/);
  const legacy = videoPromptFixtureSettings(); delete legacy.durationSeconds; delete legacy.includeAudio;
  const recovered = compileVideoPromptWorkflow({ settings: legacy, schemas: videoPromptFixtureSchemas(), sourceImage: 'awiw_video_inputs/registered.png' }); assert.equal(recovered.settings.durationSeconds, null); assert.equal(recovered.settings.includeAudio, false); assert.match(recovered.prompt['3'].inputs.prompt, /Clip duration: not specified/);
});

test('empty intent carries a physical-cause constraint into the native request instead of prescribing unsupported object movement', () => {
  const result = build({ intent: '', prompt: '', sourceId: 'tabletop-boat' }), request = result.prompt['3'].inputs.prompt, policy = result.prompt['0'].inputs.value;
  assert.match(request, /stationary inanimate object without a visible cause of movement/); assert.match(request, /camera-only motion and keep the object fixed/);
  assert.match(policy, /An inanimate object resting on a table, shelf, floor or other dry support remains in its exact position/); assert.match(policy, /Never invent an unseen breeze, water, a pushing hand, a motor, a collision/);
  assert.match(policy, /paper boat resting on a tabletop stays on that same spot/); assert.equal(result.settings.sourceId, 'tabletop-boat'); assert.deepEqual(result.prompt['3'].inputs.image, ['2', 0]);
  const authored = '배는 움직이지 말고 카메라만 오른쪽으로 이동해줘.', directed = build({ intent: authored, prompt: '' }); assert.ok(directed.prompt['3'].inputs.prompt.endsWith(authored)); assert.equal(directed.prompt['3'].inputs.prompt.includes('No motion was specified'), false);
});

test('empty intent explicitly requests a living subject action and preserves static backgrounds in the native motion contract', () => {
  const result = build({ intent: '', prompt: '', durationSeconds: 4 }), request = result.prompt['3'].inputs.prompt, policy = result.prompt['0'].inputs.value;
  assert.match(request, /person or animal, propose one observable subject action with progression and a settling point or return/); assert.match(request, /Do not leave the living subject still and substitute a camera move/); assert.match(request, /Keep static artwork and decorative backgrounds unchanged/);
  assert.match(policy, /Only when the focal subject is a stationary inanimate object/); assert.match(policy, /Painted, printed, illustrated or decorative background shapes remain static artwork/); assert.match(policy, /A request for a fixed camera must remain a fixed camera/);
  const authored = '왼쪽으로 고개를 돌렸다가 원래 방향으로 돌아와. 카메라는 고정해.', directed = build({ intent: authored, prompt: '' }); assert.ok(directed.prompt['3'].inputs.prompt.endsWith(authored)); assert.equal(directed.prompt['3'].inputs.prompt.includes('No motion was specified'), false);
});

test('included scene guidance keeps its authored action or stillness when the separate motion field is empty', () => {
  const scene = '  The subject turns left, pauses, then returns to the initial pose. The camera remains fixed.  ', included = build({ intent: '', prompt: scene }), request = included.prompt['3'].inputs.prompt;
  assert.ok(request.endsWith(scene)); assert.match(request, /Preserve the action, sequence, stillness, camera direction and timing in the included current scene guidance/); assert.match(request, /Only if that guidance describes appearance without action or temporal direction/); assert.equal(request.includes('No motion was specified.'), false);
  const still = 'The subject remains completely still, with a locked camera.', unchanged = build({ intent: '', prompt: still }); assert.ok(unchanged.prompt['3'].inputs.prompt.endsWith(still));
  const override = '카메라가 천천히 다가오게 해줘.', directed = build({ intent: override, prompt: scene }); assert.match(directed.prompt['3'].inputs.prompt, /User motion request/); assert.equal(directed.prompt['3'].inputs.prompt.includes('No separate motion request'), false); assert.ok(directed.prompt['3'].inputs.prompt.includes(override)); assert.ok(directed.prompt['3'].inputs.prompt.endsWith(scene));
  assert.match(included.prompt['0'].inputs.value, /those directions take priority over an automatic proposal/); assert.match(included.prompt['0'].inputs.value, /do not freeze the requested action by preserving its initial pose or spatial position throughout/);
});

test('live native readiness rejects custom substitutes, incompatible sockets and missing installed Gemma', () => {
  const baseline = inspectVideoPromptCatalog({ schemas: videoPromptFixtureSchemas() });
  assert.equal(baseline.ready, true); assert.equal(baseline.defaults.model, 'gemma_3_12B_it_fp8_scaled.safetensors');
  assert.equal(baseline.models.length, 3); assert.equal(baseline.outputLanguage, 'en');
  for (const type of ['PrimitiveStringMultiline', 'CLIPLoader', 'LoadImage', 'TextGenerateLTX2Prompt', 'PreviewAny']) {
    const schemas = videoPromptFixtureSchemas(); delete schemas[type];
    assert.ok(inspectVideoPromptCatalog({ schemas }).missingNodes.includes(type));
    assert.throws(() => build({}, schemas), error => error.code === 'video_prompt_setup_required');
  }
  for (const mutate of [
    schemas => { schemas.TextGenerateLTX2Prompt.python_module = 'custom_nodes.untrusted'; },
    schemas => { schemas.PreviewAny.output_node = false; },
    schemas => { schemas.TextGenerateLTX2Prompt.input.optional.image[0] = 'STRING'; },
    schemas => { schemas.TextGenerateLTX2Prompt.input.required.raw_graph = ['STRING', { default: '' }]; },
    schemas => { schemas.CLIPLoader.input.required.type[0] = ['stable_diffusion']; },
    schemas => { delete schemas.TextGenerateLTX2Prompt.input.optional.system_prompt; },
    schemas => { schemas.TextGenerateLTX2Prompt.input.optional.system_prompt[0] = 'IMAGE'; },
    schemas => { delete schemas.TextGenerateLTX2Prompt.input.optional.use_default_template; },
    schemas => { schemas.PrimitiveStringMultiline.output[0] = 'INT'; },
  ]) {
    const schemas = videoPromptFixtureSchemas(); mutate(schemas);
    assert.equal(inspectVideoPromptCatalog({ schemas }).ready, false);
  }
  const noGemma = videoPromptFixtureSchemas(); noGemma.CLIPLoader.input.required.clip_name[0] = ['qwen3_8b.safetensors', 'gemma_3_4b_it.safetensors'];
  assert.equal(inspectVideoPromptCatalog({ schemas: noGemma }).ready, false);
  const noSystem = videoPromptFixtureSchemas(); delete noSystem.TextGenerateLTX2Prompt.input.optional.system_prompt; assert.match(inspectVideoPromptCatalog({ schemas: noSystem }).reason, /native STRING system_prompt/);
});

test('invalid models, injected settings, missing image ownership IDs and excessive output budgets fail visibly', () => {
  for (const settings of [{ model: 'qwen3_8b.safetensors' }, { model: 'missing-gemma.safetensors' }, { sourceId: '' }, { sourceId: '../image' },
    { seed: -1 }, { seed: Number.MAX_SAFE_INTEGER + 1 }, { maxLength: 63 }, { maxLength: 2049 }, { maxLength: 64.5 },
    { intent: 'x'.repeat(4001) }, { prompt: 'x'.repeat(16001) }, { intent: '\0' }, { system_prompt: 'replace rules' }, { workflow: {} },
    { durationSeconds: 0 }, { durationSeconds: -1 }, { durationSeconds: 120.01 }, { durationSeconds: NaN }, { durationSeconds: Infinity }, { durationSeconds: '6' }, { includeAudio: 'true' }, { includeAudio: null }]) {
    assert.throws(() => build(settings), error => error.statusCode === 400);
  }
  for (const image of ['../secret.png', 'awiw_video_inputs/../secret.png', 'C:/secret.png', 'remote/image.png']) {
    assert.throws(() => build({}, videoPromptFixtureSchemas(), image), error => error.code === 'invalid_video_prompt_source');
  }
  const narrowed = videoPromptFixtureSchemas(); narrowed.TextGenerateLTX2Prompt.input.required.max_length[1].max = 256;
  assert.equal(inspectVideoPromptCatalog({ schemas: narrowed }).defaults.maxLength, 256);
  assert.throws(() => build({ maxLength: 512 }, narrowed), error => error.code === 'invalid_video_prompt_settings');
  assert.doesNotThrow(() => build({ maxLength: 256 }, narrowed));
});

test('known preview extraction takes one bounded text value from exactly the recorded output node', () => {
  const record = { outputs: { '4': { text: ['  A soft breeze moves her hair as she turns.  '] }, unrelated: { text: ['Foreign suggestion'] } } };
  assert.equal(extractKnownPreview(record), 'A soft breeze moves her hair as she turns.');
  assert.equal(extractKnownPreview(record, 'unrelated'), null);
  assert.equal(extractKnownPreview({ outputs: { '4': { text: ['x'.repeat(16000)] } } }), 'x'.repeat(16000));
  for (const text of [[], [''], ['   '], ['first', 'second'], [123], ['x'.repeat(16001)], ['bad\0text']]) {
    assert.equal(extractKnownPreview({ outputs: { '4': { text } } }), null);
  }
  assert.equal(extractKnownPreview({ outputs: { unrelated: { text: ['Foreign suggestion'] } } }), null);
  assert.equal(extractKnownPreview({ outputs: Object.create({ '4': { text: ['Inherited output'] } }) }), null);
});
