import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { createImageEditPromptAssistService, imageEditTranslationSchema } from '../backend/image-edit-prompt-assist.mjs';
import { compileEditWorkflow } from '../backend/comfy-image-edit-workflow.mjs';
import { imageEditFixture } from './helpers/comfy-image-edit-fixture.mjs';

const GIB = 1024 ** 3;
const crop = { x: 16, y: 8, width: 64, height: 48 };
const base = { sourceId: 'source', maskId: 'mask', engine: 'native-inpaint', operation: 'modify',
  replacementPrompt: '그릇을 파란색으로 바꿔줘', scenePrompt: '' };
async function fixture(t, { result, vision = true } = {}) {
  const source = await sharp({ create: { width: 96, height: 64, channels: 3, background: '#aabbcc' } }).png().toBuffer();
  const mask = await sharp({ create: { width: 96, height: 64, channels: 3, background: '#ffffff' } }).png().toBuffer();
  const calls = [];
  const runtime = {
    status: async () => ({ status: 'ready', runtime: { installed: true }, selectedModelIds: ['writer'], models: [
      { id: 'writer', installed: true, bytes: GIB },
      ...(vision ? [{ id: 'vision', installed: true, bytes: GIB, vision: { installed: true, bytes: GIB } }] : []),
    ] }),
    generate: async request => { calls.push(request); await request.beforeLoad?.({ modelBytes: GIB, signal: request.signal }); return structuredClone(result); },
  };
  const service = createImageEditPromptAssistService({ runtime, getEnvironment: () => {},
    readMemory: () => ({ freeBytes: 16 * GIB, totalBytes: 32 * GIB }),
    readPromptContext: async (env, body) => ({ source: { id: body.sourceId, buffer: source, width: 96, height: 64 },
      mask: { buffer: mask }, fullMaskBuffer: mask, crop, selectionBounds: { x: 18, y: 10, width: 20, height: 24 }, controls: {} }),
  });
  t.after(() => service.close());
  return { service, calls };
}
function compile(body, resolved) {
  return compileEditWorkflow({ ...imageEditFixture({ nativeInpaint: true }), ...body, ...resolved,
    sourceFile: 'test/source.png', cropFile: 'test/crop.png', maskFile: 'test/mask.png', crop,
    seed: 7, filenamePrefix: 'Tests/UnionTargetCrop' });
}
const encodedText = graph => Object.values(graph.prompt).find(node => node.class_type === 'TextEncodeQwenImage21').inputs.prompt;

for (const operation of ['modify', 'add']) test(`Union ${operation} prepares a completed whole-crop target and carries it unchanged into the real encoder`, async t => {
  const target = 'A blue ceramic bowl on a wood-grain table, with the red cup retained to its left and the same window light and contact shadows.';
  const f = await fixture(t, { result: { replacementPrompt: target, scenePrompt: '' } });
  const body = { ...base, operation }, preview = await f.service.prepare('env', body);
  const call = f.calls[0], system = call.messages[0].content;
  assert.match(system, /entire completed target crop/);
  assert.match(system, /does not execute an edit command/);
  assert.match(system, /retained visible subjects, objects, surfaces, framing and spatial relationships/);
  assert.doesNotMatch(system, /scenePrompt is optional immediate crop context/);
  assert.equal(call.schema.properties.replacementPrompt.minLength, 1);
  assert.equal(call.schema.properties.scenePrompt.minLength, undefined);
  assert.equal(call.cpuOnly, true); assert.equal(call.maxTokens, 1000); assert.equal(call.samplingProfile, 'grounded');
  assert.deepEqual(JSON.parse(call.messages[1].content[0].text).editingCropSize, { width: 64, height: 48 });
  for (const image of call.messages[1].content.filter(item => item.type === 'image_url')) {
    const size = await sharp(Buffer.from(image.image_url.url.split(',')[1], 'base64')).metadata();
    assert.equal(size.width, crop.width); assert.equal(size.height, crop.height);
  }
  assert.match(system, /do not describe or request reconstruction of the whole source scene, off-crop/);
  const resolved = await f.service.resolve('env', { ...body, preparedId: preview.preparedId });
  const graph = compile(body, resolved);
  assert.ok(encodedText(graph).startsWith(target));
  assert.deepEqual(graph.settings.promptPreparation.original, { replacementPrompt: body.replacementPrompt, scenePrompt: '' });
  assert.equal(graph.settings.promptPreparation.prepared.replacementPrompt, target);
  assert.equal(f.calls.length, 1, 'compiling the prepared result adds no review or retry inference');
});

test('Union removal sends only the completed retained crop while original Korean request and removed quoted lettering stay in provenance', async t => {
  const original = '"BLUE" 스티커만 지워줘', scene = '옆의 "KEEP" 글씨는 남겨줘';
  const f = await fixture(t, { result: {
    replacementPrompt: '',
    scenePrompt: 'A continuous wood-grain tabletop beside the retained cup, with the lettering [[AWIW_LITERAL_0]] intact in the same side light.',
  } });
  const body = { ...base, operation: 'remove', replacementPrompt: original, scenePrompt: scene };
  const preview = await f.service.prepare('env', body), call = f.calls[0];
  assert.equal(call.schema.properties.scenePrompt.minLength, 1);
  assert.equal(call.schema.properties.replacementPrompt.const, '', 'the unused field cannot copy the Korean removal request');
  assert.match(call.messages[0].content, /scenePrompt must describe the entire completed target crop after the requested removal/);
  assert.match(call.messages[0].content, /replacementPrompt must be the empty string/);
  assert.match(call.messages[0].content, /Use English prose for the completed scenePrompt/);
  assert.match(call.messages[0].content, /Preserve every \[\[AWIW_LITERAL_N\]\] marker supplied in scenePrompt exactly once in scenePrompt/);
  assert.match(call.messages[0].content, /Do not transfer markers from replacementPrompt into scenePrompt/);
  assert.doesNotMatch(call.messages[0].content, /every \[\[AWIW_LITERAL_N\]\] marker exactly once in its original field/);
  assert.match(call.messages[0].content, /retained visible subject, object and spatial relationship/);
  assert.equal(preview.prepared.replacementPrompt, '');
  assert.match(preview.prepared.scenePrompt, /lettering "KEEP" intact/);
  assert.deepEqual(preview.original, { replacementPrompt: original, scenePrompt: scene });
  const resolved = await f.service.resolve('env', { ...body, preparedId: preview.preparedId }), graph = compile(body, resolved);
  assert.ok(encodedText(graph).startsWith(preview.prepared.scenePrompt));
  assert.equal(encodedText(graph).includes('BLUE'), false, 'removed lettering is not repeated into the generated target caption');
  assert.equal(graph.settings.promptPreparation.prepared.replacementPrompt, '');
  assert.equal(graph.settings.promptPreparation.original.replacementPrompt, original);
  assert.deepEqual(graph.settings.promptPreparation.original, preview.original);
  assert.equal(f.calls.length, 1);
});

test('blank native removal still describes the completed crop without requiring a user caption', async t => {
  const caption = 'The wood-grain tabletop continues beneath the retained red cup, with an uninterrupted surface and the original soft side light.';
  const f = await fixture(t, { result: { replacementPrompt: '', scenePrompt: caption } });
  const body = { ...base, operation: 'remove', replacementPrompt: '' }, preview = await f.service.prepare('env', body);
  assert.equal(preview.prepared.scenePrompt, caption); assert.equal(preview.prepared.replacementPrompt, '');
  assert.equal(preview.method, 'local-ai-vision'); assert.equal(f.calls.length, 1);
  assert.ok(encodedText(compile(body, await f.service.resolve('env', { ...body, preparedId: preview.preparedId }))).startsWith(caption));
});

test('the observed native removal field omission cannot become a usable prepared record or trigger a retry', async t => {
  const f = await fixture(t, { result: { replacementPrompt: '', scenePrompt: '' } });
  const body = { ...base, operation: 'remove', replacementPrompt: '선택한 비디오테이프를 지워줘' };
  await assert.rejects(f.service.prepare('env', body), { code: 'invalid_edit_translation' });
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].schema.properties.scenePrompt.minLength, 1, 'the model grammar requires the actual encoder field on the first request');
  assert.throws(() => f.service.resolve('env', { ...body, preparedId: 'not-created' }), { code: 'edit_prompt_stale' });
});

test('a Korean or other nonempty unused native removal field is rejected once rather than silently filtered or retried', async t => {
  for (const replacementPrompt of ['선택한 비디오테이프 하나만 지워줘', 'Remove the selected tape.', ' ']) {
    const f = await fixture(t, { result: { replacementPrompt, scenePrompt: 'The bare tabletop continues beside the retained cup.' } });
    const body = { ...base, operation: 'remove', replacementPrompt: '선택한 비디오테이프 하나만 지워줘' };
    await assert.rejects(f.service.prepare('env', body), { code: 'invalid_edit_translation' });
    assert.equal(f.calls[0].schema.properties.replacementPrompt.const, '');
    assert.equal(f.calls.length, 1);
  }
});

test('native removal still protects retained scene literals and requires English in the consumed caption', async t => {
  for (const scenePrompt of ['The tabletop retains lettering "CHANGED".', '탁자에 [[AWIW_LITERAL_0]] 글자가 남아 있다.']) {
    const f = await fixture(t, { result: { replacementPrompt: '', scenePrompt } });
    const body = { ...base, operation: 'remove', replacementPrompt: '"BLUE" 스티커를 지워줘', scenePrompt: '"KEEP" 글씨는 유지해줘' };
    await assert.rejects(f.service.prepare('env', body), { code: scenePrompt.startsWith('The') ? 'edit_literal_changed' : 'invalid_edit_translation' });
    assert.equal(f.calls.length, 1);
  }
});

test('a restored scene-only Union removal registers without another inference and reaches resolve and compile with its original quoted request', async t => {
  const body = { ...base, operation: 'remove', replacementPrompt: '"BLUE" 스티커만 지워줘', scenePrompt: '옆의 "KEEP" 글씨는 남겨줘' };
  const initial = await fixture(t, { result: { replacementPrompt: '', scenePrompt: 'A continuous wooden tabletop beside the cup, with lettering [[AWIW_LITERAL_0]] intact.' } });
  const auto = await initial.service.prepare('env', body);
  const fresh = await fixture(t);
  const manual = await fresh.service.prepare('env', { ...body, mode: 'manual', preparedReplacementPrompt: auto.prepared.replacementPrompt,
    preparedScenePrompt: auto.prepared.scenePrompt });
  assert.equal(manual.method, 'manual'); assert.deepEqual(manual.prepared, auto.prepared);
  assert.deepEqual(manual.original, auto.original); assert.ok(manual.original.replacementPrompt.includes('"BLUE"'));
  assert.equal(manual.context.sourceDigest, auto.context.sourceDigest); assert.equal(manual.context.maskDigest, auto.context.maskDigest);
  assert.equal(manual.context.effectiveMaskDigest, auto.context.effectiveMaskDigest); assert.deepEqual(manual.context.crop, auto.context.crop);
  const ready = { ...body, preparedId: manual.preparedId }, resolved = await fresh.service.resolve('env', ready), graph = compile(body, resolved);
  assert.ok(encodedText(graph).startsWith(auto.prepared.scenePrompt)); assert.equal(encodedText(graph).includes('BLUE'), false);
  assert.deepEqual(graph.settings.promptPreparation.original, auto.original);
  assert.deepEqual(graph.settings.promptPreparation.prepared, auto.prepared);
  assert.equal(initial.calls.length, 1); assert.equal(fresh.calls.length, 0, 'rehydration and resolve never reload a model');
  await assert.rejects(fresh.service.resolve('env', { ...ready, sourceId: 'different-source' }), { code: 'edit_prompt_stale' });
  assert.throws(() => fresh.service.resolve('env', { ...ready, replacementPrompt: '다른 내용을 지워줘' }), { code: 'edit_prompt_stale' });
});

test('scene-only Union rehydration still rejects an empty caption, Korean prose, or changed retained lettering', async t => {
  const f = await fixture(t), body = { ...base, operation: 'remove', replacementPrompt: '"BLUE" 스티커만 지워줘', scenePrompt: '"KEEP" 글씨는 남겨줘',
    mode: 'manual', preparedReplacementPrompt: '' };
  for (const [preparedScenePrompt, code] of [['', 'invalid_edit_prompt'], ['  ', 'invalid_edit_prompt'],
    ['탁자에 "KEEP" 글씨가 남아 있다.', 'edit_translation_required'], ['A bare tabletop with "CHANGED" lettering.', 'edit_literal_changed']]) {
    await assert.rejects(f.service.prepare('env', { ...body, preparedScenePrompt }), { code });
  }
  assert.equal(f.calls.length, 0);
});

test('other engines, native manual English, text-only preparation and independent guidance keep their existing contracts', async t => {
  for (const engine of ['reference-edit', 'flux3-reference-edit']) {
    const result = { replacementPrompt: 'Change the selected bowl to blue.', scenePrompt: '' }, f = await fixture(t, { result });
    const preview = await f.service.prepare('env', { ...base, engine });
    assert.deepEqual(f.calls[0].schema, imageEditTranslationSchema);
    assert.match(f.calls[0].messages[0].content, /direct, concrete editing instruction/);
    assert.doesNotMatch(f.calls[0].messages[0].content, /does not execute an edit command/);
    assert.deepEqual(preview.prepared, result);
  }
  const f = await fixture(t), manual = await f.service.prepare('env', { ...base, operation: 'remove',
    mode: 'manual', preparedReplacementPrompt: 'Remove only the selected tape.', preparedScenePrompt: 'A bare wooden tabletop.' });
  assert.equal(manual.method, 'manual'); assert.equal(manual.prepared.replacementPrompt, 'Remove only the selected tape.');
  assert.equal(manual.prepared.scenePrompt, 'A bare wooden tabletop.'); assert.equal(f.calls.length, 0);
  const text = await fixture(t, { vision: false, result: { replacementPrompt: 'A blue bowl.', scenePrompt: '' } });
  const translated = await text.service.prepare('env', base);
  assert.equal(translated.method, 'local-ai'); assert.deepEqual(text.calls[0].schema, imageEditTranslationSchema);
  assert.equal(typeof text.calls[0].messages[1].content, 'string');
  const guided = await fixture(t, { result: { replacementPrompt: 'A blue bowl on a white plinth.', scenePrompt: '' } });
  const independent = await guided.service.prepare('env', { ...base, generationMode: 'guided' });
  assert.equal(independent.context, undefined); assert.deepEqual(guided.calls[0].schema, imageEditTranslationSchema);
  assert.equal(typeof guided.calls[0].messages[1].content, 'string');
});
