import test from 'node:test';
import assert from 'node:assert/strict';
import { compileEditWorkflow } from '../backend/comfy-image-edit-workflow.mjs';
import { imageEditInstruction } from '../backend/comfy-image-edit-prompts.mjs';
import { imageEditFixture } from './helpers/comfy-image-edit-fixture.mjs';

const request = 'Remove only the selected sticker. Retain the visible writing beside it and continue the surface grain through the cleared area.';
const scene = 'The same close-up of the surrounding surface in soft side light.';
const crop = { x: 20, y: 30, width: 64, height: 64 };
const preparation = () => ({ version: 2, engine: 'reference-edit', operation: 'remove', generationMode: 'masked', method: 'local-ai-vision',
  context: { sourceId: 'edit-source', sourceDigest: 'a'.repeat(64), maskDigest: 'b'.repeat(64), effectiveMaskDigest: 'c'.repeat(64), cropDigest: 'd'.repeat(64), crop },
  original: { replacementPrompt: '선택한 스티커만 지우고 옆 글씨는 유지해줘', scenePrompt: '' },
  prepared: { replacementPrompt: request, scenePrompt: scene } });
const options = () => ({ ...imageEditFixture(), engine: 'reference-edit', operation: 'remove', replacementPrompt: request, scenePrompt: scene,
  sourceFile: 'awiw_edits/source.png', cropFile: 'awiw_edits/crop.png', maskFile: 'awiw_edits/mask.png', crop,
  seed: 17, filenamePrefix: 'AWIW/Edits/PreparedRemoval' });
const inputs = (result, type) => Object.values(result.prompt).find(node => node.class_type === type).inputs;

test('source-bound prepared Qwen removal reaches the actual encoder once and is retained in workflow metadata', () => {
  const promptPreparation = preparation(), result = compileEditWorkflow({ ...options(), promptPreparation });
  const prompt = inputs(result, 'TextEncodeQwenImage21').prompt;
  assert.match(prompt, /Remove the masked object and its shadow from <image1>/);
  assert.match(prompt, /<image2> marks what to remove/);
  assert.ok(prompt.includes('Prepared local removal instruction: ' + request));
  assert.equal(prompt.split(request).length - 1, 1);
  assert.ok(prompt.includes('Scene and background context: ' + scene));
  assert.equal(result.settings.replacementPrompt, request);
  assert.deepEqual(result.settings.promptPreparation, promptPreparation);
  assert.equal(result.graph.extra.awiw_composer.settings.replacementPrompt, request);
  assert.deepEqual(result.graph.extra.awiw_composer.settings.promptPreparation, promptPreparation);
});

test('legacy inactive Qwen replacement text stays ignored without matching source-bound removal preparation', () => {
  const result = compileEditWorkflow({ ...options(), replacementPrompt: 'UNUSED REPLACEMENT' });
  assert.equal(result.settings.replacementPrompt, '');
  assert.doesNotMatch(inputs(result, 'TextEncodeQwenImage21').prompt, /UNUSED REPLACEMENT|Prepared local removal instruction/);
  const old = { ...preparation(), context: undefined };
  const translatedOnly = compileEditWorkflow({ ...options(), promptPreparation: old });
  assert.equal(translatedOnly.settings.replacementPrompt, '');
  assert.equal(inputs(translatedOnly, 'TextEncodeQwenImage21').prompt.includes(request), false);
});

test('wrong operation, engine, mode, context or prepared wording cannot authorize a fresh Qwen removal instruction', () => {
  for (const patch of [{ engine: 'flux3-reference-edit' }, { operation: 'modify' }, { generationMode: 'guided' }, { context: null }, { context: [] }, { context: {} },
    { prepared: { replacementPrompt: 'Different prepared instruction.', scenePrompt: scene } }]) {
    const result = compileEditWorkflow({ ...options(), promptPreparation: { ...preparation(), ...patch } });
    assert.equal(result.settings.replacementPrompt, '', JSON.stringify(patch));
    const prompt = inputs(result, 'TextEncodeQwenImage21').prompt;
    assert.equal(prompt.includes(request), false); assert.doesNotMatch(prompt, /Different prepared instruction|Prepared local removal instruction/);
    assert.match(prompt, /Remove the masked object and its shadow/);
  }
});

test('the prompt helper independently rejects a mismatched preparation rather than trusting retained settings text', () => {
  const base = { engine: 'reference-edit', operation: 'remove', replacementPrompt: request, scenePrompt: scene };
  assert.ok(imageEditInstruction({ ...base, promptPreparation: preparation() }).includes(request));
  assert.equal(imageEditInstruction({ ...base, promptPreparation: { ...preparation(), engine: 'native-inpaint' } }).includes(request), false);
});

test('native Union removal retains its completed-scene contract and FLUX keeps its own direct instruction', () => {
  const native = compileEditWorkflow({ ...options(), ...imageEditFixture({ nativeInpaint: true }), engine: 'native-inpaint',
    promptPreparation: { ...preparation(), engine: 'native-inpaint' } });
  const nativeText = inputs(native, 'TextEncodeQwenImage21').prompt;
  assert.ok(nativeText.startsWith(scene)); assert.doesNotMatch(nativeText, /empty, unoccupied area|No replacement subject/);
  assert.equal(native.settings.replacementPrompt, ''); assert.equal(nativeText.includes(request), false);
  const flux = compileEditWorkflow({ ...options(), ...imageEditFixture({ flux3: true }), engine: 'flux3-reference-edit',
    promptPreparation: { ...preparation(), engine: 'flux3-reference-edit' } });
  assert.equal(inputs(flux, 'CLIPTextEncode').text, scene + '\n' + request); assert.equal(flux.settings.replacementPrompt, request);
});
