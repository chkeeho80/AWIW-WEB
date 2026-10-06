import test from 'node:test';
import assert from 'node:assert/strict';
import { createImageEditPromptAssistService, needsImageEditTranslation } from '../backend/image-edit-prompt-assist.mjs';

const GIB = 1024 ** 3;
const input = { operation: 'modify', engine: 'native-inpaint', replacementPrompt: '주전자를 청록색으로 바꿔줘', scenePrompt: '' };
function fixture(options = {}) {
  const calls = [];
  const runtime = { status: async () => ({ status: 'ready', selectedModelIds: ['writer'],
    models: [{ id: 'writer', installed: true, bytes: 2 * GIB }], runtime: { installed: true }, ...options.state }),
  generate: async request => { calls.push(request); await request.beforeLoad?.({ modelId: request.modelId, modelBytes: 2 * GIB, signal: request.signal }); if (options.generate) return options.generate(request);
    return { replacementPrompt: 'A turquoise teapot.', scenePrompt: '' }; } };
  const service = createImageEditPromptAssistService({ runtime, getEnvironment: id => { if (!['local', 'other'].includes(id)) throw new Error('Missing environment'); },
    readMemory: () => ({ freeBytes: 16 * GIB, totalBytes: 32 * GIB }), ...options });
  return { service, calls };
}

test('Korean intent requires preparation; exact quoted lettering remains valid scene text', () => {
  assert.equal(needsImageEditTranslation('주전자를 청록색으로'), true);
  assert.equal(needsImageEditTranslation('A sign reading "안녕하세요".'), false);
  assert.equal(needsImageEditTranslation('A sign reading “안녕하세요”.'), false);
  assert.equal(needsImageEditTranslation("A sign reading '안녕하세요'."), false);
  assert.equal(needsImageEditTranslation('안녕하세요라고 쓰인 간판'), true);
});

test('prepare returns a CPU-only English preview; generate resolves server-owned original and prepared provenance', async t => {
  const { service, calls } = fixture(); t.after(() => service.close());
  assert.throws(() => service.resolve('local', input), { code: 'edit_translation_required' });
  const preview = await service.prepare('local', input);
  assert.equal(preview.method, 'local-ai'); assert.equal(preview.modelId, 'writer');
  assert.deepEqual(preview.original, { replacementPrompt: input.replacementPrompt, scenePrompt: '' });
  assert.equal(preview.prepared.replacementPrompt, 'A turquoise teapot.');
  assert.equal(calls[0].cpuOnly, true); assert.equal(calls[0].unloadAfter, true);
  assert.match(calls[0].messages[0].content, /completed target scene in plain descriptive prose/);
  const resolved = service.resolve('local', { ...input, preparedId: preview.preparedId });
  assert.equal(resolved.replacementPrompt, preview.prepared.replacementPrompt);
  assert.equal(resolved.promptPreparation.original.replacementPrompt, input.replacementPrompt);
});

test('native masked preparation preserves supplied whole-scene relationships without inventing missing context', async t => {
  const scenePrompt = 'A blue chair beside a stone wall.';
  const fullScene = 'A turquoise teapot on a round table, with a red cup to its left beneath an open window.';
  const { service, calls } = fixture({ generate: async () => ({ replacementPrompt: fullScene, scenePrompt: 'Unrequested additions.' }) });
  t.after(() => service.close());
  const preview = await service.prepare('local', { ...input, replacementPrompt: '열린 창 아래 둥근 탁자 위 청록색 주전자, 왼쪽에 빨간 컵', scenePrompt });
  assert.equal(preview.prepared.replacementPrompt, fullScene);
  assert.equal(preview.prepared.scenePrompt, scenePrompt, 'already English scene context cannot be replaced by model embellishment');
  const system = calls[0].messages[0].content;
  assert.match(system, /Retain every supplied subject, background, style and spatial relationship/);
  assert.match(system, /mask supplies the edit location separately/);
  assert.match(system, /do not invent missing scene context from an unseen source image/);
  assert.match(system, /do not describe the removed object as present or erase other retained subjects/);
});

test('guided English preparation preserves a whole-image scene and cannot be reused as masked editing', async t => {
  const { service, calls } = fixture({ generate: async () => ({ replacementPrompt: 'A porcelain teapot beneath an orange sky, rendered as a watercolor.', scenePrompt: '' }) });
  t.after(() => service.close());
  const body = { ...input, generationMode: 'guided', replacementPrompt: '주황색 하늘 아래 도자기 주전자, 수채화로 표현' };
  const preview = await service.prepare('local', body);
  assert.equal(preview.generationMode, 'guided');
  assert.match(calls[0].messages[0].content, /entire new image/);
  assert.match(calls[0].messages[0].content, /layout only, not source appearance or identity/);
  assert.doesNotMatch(calls[0].messages[0].content, /text-to-image masked Union model/);
  assert.equal(JSON.parse(calls[0].messages[1].content).generationMode, 'guided');
  const ready = { ...body, preparedId: preview.preparedId };
  assert.equal(service.resolve('local', ready).promptPreparation.generationMode, 'guided');
  assert.throws(() => service.resolve('local', { ...ready, generationMode: 'masked' }), { code: 'edit_prompt_stale' });
  const masked = await service.prepare('local', { ...body, generationMode: 'masked' });
  assert.throws(() => service.resolve('local', { ...body, preparedId: masked.preparedId }), { code: 'edit_prompt_stale' });
});

test('guided preparation rejects mixed masked context and legacy descriptions default to masked', async t => {
  const { service } = fixture({ runtime: null }); t.after(() => service.close());
  const body = { ...input, replacementPrompt: 'A ceramic teapot beneath an orange sky.', generationMode: 'guided' };
  for (const patch of [{ operation: 'add' }, { operation: 'remove' }, { engine: 'reference-edit' }, { scenePrompt: 'Local background.' }, { generationMode: 'unknown' }]) {
    await assert.rejects(service.prepare('local', { ...body, ...patch }), { code: 'invalid_edit_prompt' });
  }
  const plain = await service.prepare('local', { ...body, generationMode: undefined });
  assert.equal(plain.generationMode, 'masked');
  assert.equal(service.resolve('local', { ...body, generationMode: 'masked', preparedId: plain.preparedId }).promptPreparation.generationMode, 'masked');
  const manual = await service.prepare('local', { ...body, mode: 'manual', preparedReplacementPrompt: body.replacementPrompt });
  assert.equal(manual.generationMode, 'guided');
  await assert.rejects(service.prepare('local', { ...body, mode: 'manual', preparedReplacementPrompt: body.replacementPrompt, preparedScenePrompt: 'Extra scene.' }), { code: 'invalid_edit_prompt' });
});

test('reference editor uses imperative translation; already English context is preserved without model changes', async t => {
  const { service, calls } = fixture({ generate: async () => ({ replacementPrompt: 'Make the teapot turquoise.', scenePrompt: 'Unrequested model addition.' }) });
  t.after(() => service.close());
  const preview = await service.prepare('local', { ...input, engine: 'reference-edit', scenePrompt: 'An indoor table.' });
  assert.match(calls[0].messages[0].content, /direct editing instruction/);
  assert.equal(preview.prepared.scenePrompt, 'An indoor table.');
});

test('quoted Korean typography and product names survive translation byte-for-byte', async t => {
  const { service } = fixture({ generate: async () => ({ replacementPrompt: 'A teapot labeled [[AWIW_LITERAL_0]] in red, with [[AWIW_LITERAL_1]] lettering.', scenePrompt: '' }) });
  t.after(() => service.close());
  const preview = await service.prepare('local', { ...input, replacementPrompt: '“AWIW” 주전자에 "홍길동" 글씨를 빨간색으로 바꿔줘' });
  assert.equal(preview.prepared.replacementPrompt, 'A teapot labeled “AWIW” in red, with "홍길동" lettering.');
});

test('translation failures and changed protected lettering cannot produce a preview', async t => {
  for (const result of [{ replacementPrompt: '청록색 주전자', scenePrompt: '' }, { replacementPrompt: '', scenePrompt: '' },
    { replacementPrompt: 'A turquoise teapot.', scenePrompt: '', extra: 'invented' }]) {
    const { service } = fixture({ generate: async () => result }); t.after(() => service.close());
    await assert.rejects(service.prepare('local', input), { code: 'invalid_edit_translation' });
    assert.throws(() => service.resolve('local', input), { code: 'edit_translation_required' });
  }
  const { service } = fixture(); t.after(() => service.close());
  await assert.rejects(service.prepare('local', { ...input, replacementPrompt: '"홍길동" 글씨를 청록색으로' }), { code: 'edit_literal_changed' });
});

test('previews are bound to exact source, scene, engine, operation, environment and expiry', async t => {
  let now = Date.now(); const { service } = fixture({ clock: () => now, ttlMs: 100 }); t.after(() => service.close());
  const preview = await service.prepare('local', input), ready = { ...input, preparedId: preview.preparedId };
  for (const changed of [{ replacementPrompt: '주전자를 빨간색으로' }, { scenePrompt: 'A table.' }, { engine: 'reference-edit' }, { operation: 'add' }, { preparedId: 'forged' }]) {
    assert.throws(() => service.resolve('local', { ...ready, ...changed }), { code: 'edit_prompt_stale' });
  }
  assert.throws(() => service.resolve('other', ready), { code: 'edit_prompt_stale' });
  now += 101; assert.throws(() => service.resolve('local', ready), { code: 'edit_prompt_stale' });
});

test('English generation keeps existing behavior and does not need an AI runtime', async t => {
  const { service, calls } = fixture({ runtime: null }); t.after(() => service.close());
  const resolved = service.resolve('local', { ...input, replacementPrompt: 'A turquoise teapot labeled "한글".' });
  assert.equal(resolved.promptPreparation.method, 'passthrough'); assert.equal(calls.length, 0);
  const preview = await service.prepare('local', { ...input, replacementPrompt: 'A turquoise teapot.' });
  assert.equal(preview.method, 'passthrough');
});

test('manual English escape works without installation and retains original Korean intent', async t => {
  const { service, calls } = fixture({ runtime: null }); t.after(() => service.close());
  const status = await service.status('local'); assert.equal(status.available, false); assert.equal(status.manualAvailable, true);
  const preview = await service.prepare('local', { ...input, mode: 'manual', preparedReplacementPrompt: 'A turquoise teapot.', preparedScenePrompt: '' });
  assert.equal(preview.method, 'manual'); assert.equal(preview.original.replacementPrompt, input.replacementPrompt);
  assert.equal(service.resolve('local', { ...input, preparedId: preview.preparedId }).replacementPrompt, 'A turquoise teapot.');
  assert.equal(calls.length, 0);
});

test('manual English cannot silently drop Korean scene context or exact quoted names', async t => {
  const { service } = fixture({ runtime: null }); t.after(() => service.close());
  await assert.rejects(service.prepare('local', { ...input, mode: 'manual', preparedReplacementPrompt: '청록색 주전자' }), { code: 'edit_translation_required' });
  await assert.rejects(service.prepare('local', { ...input, scenePrompt: '탁자 위', mode: 'manual', preparedReplacementPrompt: 'A turquoise teapot.' }), { code: 'invalid_edit_prompt' });
  await assert.rejects(service.prepare('local', { ...input, replacementPrompt: '"홍길동"이라고 쓴 주전자', mode: 'manual', preparedReplacementPrompt: 'A teapot labeled "John".' }), { code: 'edit_literal_changed' });
});

test('remove translates Korean scene while ignoring inactive replacement input', async t => {
  const { service, calls } = fixture({ generate: async () => ({ replacementPrompt: '', scenePrompt: 'An empty wooden tabletop.' }) });
  t.after(() => service.close());
  const body = { ...input, operation: 'remove', scenePrompt: '비어 있는 나무 탁자 표면' };
  const preview = await service.prepare('local', body);
  assert.equal(JSON.parse(calls[0].messages[1].content).replacementPrompt, '');
  assert.equal(preview.prepared.replacementPrompt, '');
  assert.equal(service.resolve('local', { ...body, preparedId: preview.preparedId }).scenePrompt, 'An empty wooden tabletop.');
});

test('low system memory, local AI preparation and active Comfy generation block local translation before inference', async t => {
  for (const options of [{ readMemory: () => ({ freeBytes: GIB, totalBytes: 32 * GIB }), code: 'prompt_assist_memory_low' },
    { state: { status: 'running' }, code: 'prompt_assist_busy' }, { isComfyBusy: async () => true, code: 'prompt_assist_comfy_busy' }]) {
    const { service, calls } = fixture(options); t.after(() => service.close());
    await assert.rejects(service.prepare('local', input), { code: options.code });
    assert.equal(calls.length, 0);
  }
});

test('a selected vision-capable text model can translate without installing or loading its projector', async t => {
  const { service, calls } = fixture({ state: { models: [{ id: 'writer', installed: true, bytes: 2 * GIB, vision: { installed: false } }] } });
  t.after(() => service.close());
  assert.equal((await service.status('local')).available, true);
  assert.equal((await service.prepare('local', input)).modelId, 'writer');
  assert.ok(calls[0].messages.every(message => typeof message.content === 'string'));
});

test('concurrent preview requests cannot race availability or enqueue a second local AI task', async t => {
  const entered = Promise.withResolvers(), finish = Promise.withResolvers();
  const { service, calls } = fixture({ generate: async () => { entered.resolve(); return finish.promise; } });
  t.after(() => service.close());
  const preparing = service.prepare('local', input); await entered.promise;
  assert.equal((await service.status('local')).code, 'prompt_assist_busy');
  await assert.rejects(service.prepare('local', input), { code: 'prompt_assist_busy' });
  assert.equal(calls.length, 1); finish.resolve({ replacementPrompt: 'A turquoise teapot.', scenePrompt: '' });
  await preparing; assert.equal((await service.status('local')).available, true);
});

test('translation rechecks free RAM and Comfy queue at actual model load and releases its reservation on rejection', async t => {
  let memoryReads = 0;
  const memory = fixture({ readMemory: () => ({ freeBytes: ++memoryReads === 1 ? 16 * GIB : GIB, totalBytes: 32 * GIB }) });
  t.after(() => memory.service.close());
  await assert.rejects(memory.service.prepare('local', input), { code: 'prompt_assist_memory_low' });
  assert.equal(memory.calls.length, 1); assert.equal(memory.service.busy('local'), false);
  let queueReads = 0;
  const queue = fixture({ isComfyBusy: async () => ++queueReads > 1 }); t.after(() => queue.service.close());
  await assert.rejects(queue.service.prepare('local', input), { code: 'prompt_assist_comfy_busy' });
  assert.equal(queue.calls.length, 1); assert.equal(queue.service.busy('local'), false);
});

test('environment reservation lasts until runtime inference and scoped unload finish; manual English does not reserve GPU admission', async t => {
  const entered = Promise.withResolvers(), unload = Promise.withResolvers();
  const { service } = fixture({ generate: async () => { entered.resolve(); await unload.promise; return { replacementPrompt: 'A turquoise teapot.', scenePrompt: '' }; } });
  t.after(() => service.close());
  const preparing = service.prepare('local', input); assert.equal(service.busy('local'), true);
  await entered.promise; assert.equal(service.busy('local'), true); assert.equal(service.busy('other'), false);
  unload.resolve(); await preparing; assert.equal(service.busy('local'), false);
  const manual = service.prepare('local', { ...input, mode: 'manual', preparedReplacementPrompt: 'A turquoise teapot.' });
  assert.equal(service.busy('local'), false); await manual;
});

test('HTTP handler routes only the explicit status/prepare endpoints and propagates cancellation', async t => {
  const { service } = fixture(); t.after(() => service.close());
  const path = '/api/comfy/environments/local/image/edit/prompt-assist/';
  assert.equal(await service.handle({ method: 'GET', path: '/other' }), null);
  assert.equal((await service.handle({ method: 'GET', path: path + 'status' })).data.execution, 'cpu');
  assert.equal((await service.handle({ method: 'POST', path: path + 'prepare', body: input })).data.method, 'local-ai');
  await assert.rejects(service.handle({ method: 'POST', path: path + 'status' }), { statusCode: 405 });
  const controller = new AbortController(); controller.abort();
  await assert.rejects(service.prepare('local', input, { signal: controller.signal }), { name: 'AbortError' });
});

test('shutdown aborts preparation and does not close the shared local runtime', async () => {
  let entered; const started = new Promise(resolve => { entered = resolve; });
  const { service } = fixture({ generate: async request => { entered(); return new Promise((resolve, reject) => request.signal.addEventListener('abort', () => reject(request.signal.reason), { once: true })); } });
  const preparing = service.prepare('local', input), rejected = assert.rejects(preparing, { name: 'AbortError' });
  await started; await service.close(); await rejected;
  await assert.rejects(service.status('local'), { code: 'prompt_assist_stopped' });
});
