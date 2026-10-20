import test from 'node:test';
import assert from 'node:assert/strict';
import { createImageEditPromptAssistService } from '../backend/image-edit-prompt-assist.mjs';

const input = { engine: 'flux3-reference-edit', operation: 'modify', generationMode: 'masked',
  replacementPrompt: '창가 나무 탁자 위 청록색 주전자와 빨간 컵', scenePrompt: '' };

function fixture(translated = { replacementPrompt: 'A turquoise teapot and a red cup on a wooden table by a window.', scenePrompt: '' }) {
  const calls = [];
  const runtime = {
    status: async () => ({ status: 'ready', selectedModelIds: ['writer'], models: [{ id: 'writer', installed: true, bytes: 1024 }], runtime: { installed: true } }),
    generate: async request => { calls.push(request); return translated; },
  };
  return { calls, service: createImageEditPromptAssistService({ runtime, getEnvironment: () => {},
    readMemory: () => ({ freeBytes: 16 * 1024 ** 3, totalBytes: 32 * 1024 ** 3 }) }) };
}

test('FLUX.3 translates a short edit instruction without demanding a complete caption or inventing an unseen scene', async t => {
  const { service, calls } = fixture({ replacementPrompt: 'Make the teapot turquoise.', scenePrompt: '' }); t.after(() => service.close());
  const body = { ...input, replacementPrompt: '주전자를 청록색으로 바꿔줘' };
  const preview = await service.prepare('local', body);
  assert.equal(preview.engine, 'flux3-reference-edit'); assert.equal(preview.generationMode, 'masked');
  assert.equal(preview.prepared.replacementPrompt, 'Make the teapot turquoise.');
  assert.match(calls[0].messages[0].content, /grounded editing instruction/);
  assert.match(calls[0].messages[0].content, /A short instruction may stay short/);
  assert.match(calls[0].messages[0].content, /Do not require or invent a full scene caption from an unseen image/);
  assert.match(calls[0].messages[0].content, /not a hard spatial mask/);
  assert.doesNotMatch(calls[0].messages[0].content, /full caption of the completed edited image or crop|text-to-image masked Union model/);
  assert.equal(calls[0].cpuOnly, true); assert.equal(calls[0].unloadAfter, true);
  const ready = { ...body, preparedId: preview.preparedId };
  assert.equal(service.resolve('local', ready).replacementPrompt, preview.prepared.replacementPrompt);
  assert.throws(() => service.resolve('local', { ...ready, engine: 'reference-edit' }), { code: 'edit_prompt_stale' });
});

test('FLUX.3 English captions and exact quoted lettering pass through without model embellishment', async t => {
  const { service, calls } = fixture(); t.after(() => service.close());
  const replacementPrompt = 'A turquoise teapot labeled "한걸음", beside a red cup on a wooden table.';
  const body = { ...input, replacementPrompt, scenePrompt: 'An open window behind the table.' };
  const preview = await service.prepare('local', body);
  assert.equal(preview.method, 'passthrough'); assert.deepEqual(preview.prepared, { replacementPrompt, scenePrompt: body.scenePrompt });
  assert.equal(calls.length, 0);
});

test('FLUX.3 removal preserves optional legacy scene text without requiring a completed-scene caption', async t => {
  const { service, calls } = fixture({ replacementPrompt: '', scenePrompt: 'A red cup on a bare wooden table by an open window.' });
  t.after(() => service.close());
  const body = { ...input, operation: 'remove', scenePrompt: '열린 창가 나무 탁자 위 빨간 컵' };
  const preview = await service.prepare('local', body);
  assert.equal(preview.prepared.replacementPrompt, '');
  assert.equal(JSON.parse(calls[0].messages[1].content).replacementPrompt, '');
  assert.equal(service.resolve('local', { ...body, preparedId: preview.preparedId }).scenePrompt, preview.prepared.scenePrompt);
  const blank = await service.prepare('local', { ...body, replacementPrompt: '', scenePrompt: '' });
  assert.equal(blank.method, 'passthrough'); assert.deepEqual(blank.prepared, { replacementPrompt: '', scenePrompt: '' });
  assert.equal(calls.length, 1, 'empty legacy translation fields do not trigger invented scene text or another AI call');
  const sourceRemoval = { ...body, sourceId: 'source1', replacementPrompt: 'Remove the selected teapot and continue the tabletop.', scenePrompt: '' };
  assert.equal(service.resolve('local', sourceRemoval).replacementPrompt, sourceRemoval.replacementPrompt);
});

test('FLUX.3 short Korean translation preserves exact quoted Korean lettering', async t => {
  const { service, calls } = fixture({ replacementPrompt: 'Make the teapot turquoise and preserve [[AWIW_LITERAL_0]].', scenePrompt: '' });
  t.after(() => service.close());
  const preview = await service.prepare('local', { ...input, replacementPrompt: '주전자를 청록색으로 바꾸고 "한걸음" 글씨는 유지해줘' });
  assert.equal(preview.prepared.replacementPrompt, 'Make the teapot turquoise and preserve "한걸음".');
  assert.match(JSON.parse(calls[0].messages[1].content).replacementPrompt, /\[\[AWIW_LITERAL_0\]\]/);
  assert.equal(calls.length, 1);
});

test('FLUX.3 cannot consume a Fun Union guided-mode preview or silently accept an unknown engine', async t => {
  const { service } = fixture(); t.after(() => service.close());
  await assert.rejects(service.prepare('local', { ...input, generationMode: 'guided' }), { code: 'invalid_edit_prompt' });
  await assert.rejects(service.prepare('local', { ...input, engine: 'flux3-unknown' }), { code: 'invalid_engine' });
});
