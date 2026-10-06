import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import sharp from 'sharp';
import { createComfyImageEditService } from '../backend/comfy-image-edit-service.mjs';
import { createImageEditPromptAssistService } from '../backend/image-edit-prompt-assist.mjs';
import { imageEditFixture } from './helpers/comfy-image-edit-fixture.mjs';

async function fixture(t, { assistant = true } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-edit-preflight-'));
  const { schemas, snapshot } = imageEditFixture({ nativeInpaint: true });
  const environment = { id: 'local', url: 'http://127.0.0.1:8188' }, uploads = [], submitted = [], assessed = [];
  const getEnvironment = id => { assert.equal(id, 'local'); return environment; };
  let current = { canGenerate: true, status: 'ready', issues: [], hardware: {} }, now = Date.now();
  const assist = assistant ? createImageEditPromptAssistService({ getEnvironment, clock: () => now }) : null;
  const service = await createComfyImageEditService({ directory, getEnvironment,
    check: async () => ({ id: 'local', connection: 'connected', checkedAt: new Date().toISOString() }),
    request: async (_, path, options) => {
      if (path === 'object_info') return schemas;
      if (path === 'anythingwhatiwant/model-studio') return snapshot;
      if (path === 'upload/image') {
        uploads.push(options.formData);
        return { name: options.formData.get('image').name, subfolder: 'awiw_edits', type: 'input' };
      }
      throw new Error('Unexpected request ' + path);
    },
    submit: async (_, body) => { submitted.push(body); return { prompt_id: 'owned-edit' }; },
    promptAssist: () => assist,
    readResourceAssessment: async (id, engine, connection) => { assessed.push({ id, engine, connection }); return structuredClone(current); },
  });
  t.after(async () => { await service.close(); await assist?.close(); await rm(directory, { recursive: true, force: true }); });
  const image = await sharp({ create: { width: 128, height: 128, channels: 3, background: '#998877' } }).png().toBuffer();
  const source = await service.source('local', { imageDataUrl: 'data:image/png;base64,' + image.toString('base64') });
  const pixels = Buffer.alloc(128 * 128); for (let y = 45; y < 80; y++) for (let x = 40; x < 85; x++) pixels[y * 128 + x] = 255;
  const mask = await sharp(pixels, { raw: { width: 128, height: 128, channels: 1 } }).png().toBuffer();
  const base = { sourceId: source.id, maskDataUrl: 'data:image/png;base64,' + mask.toString('base64'),
    engine: 'native-inpaint', operation: 'modify', replacementPrompt: 'a turquoise teapot', scenePrompt: '', seed: 12, steps: 40 };
  return { service, assist, base, uploads, submitted, assessed, pressure(value) { current = value; }, expire() { now += 31 * 60 * 1000; } };
}

test('generation checks current memory before uploading or submitting; high VRAM caution remains usable', async t => {
  const f = await fixture(t);
  f.pressure({ canGenerate: false, status: 'blocked', issues: [{ code: 'ram_critical', severity: 'error', message: 'Free system memory before generating.' }] });
  await assert.rejects(f.service.generate('local', f.base), { code: 'image_edit_memory_blocked', statusCode: 409 });
  assert.equal(f.uploads.length, 0); assert.equal(f.submitted.length, 0);
  f.pressure({ canGenerate: true, status: 'caution', issues: [{ code: 'vram_pressure', severity: 'warning', message: 'Models may be reused or offloaded.' }] });
  const result = await f.service.generate('local', f.base);
  assert.equal(result.promptId, 'owned-edit'); assert.equal(f.uploads.length, 3);
  assert.equal(f.submitted[0].image.edit.resourceAssessment.status, 'caution');
  assert.equal(f.assessed[1].connection.connection, 'connected');
});

test('reviewed English reaches actual conditioning while original Korean stays in generation provenance', async t => {
  const f = await fixture(t), body = { ...f.base, replacementPrompt: '주전자를 청록색으로 바꿔줘', scenePrompt: '나무 탁자' };
  const prepared = await f.assist.prepare('local', { ...body, mode: 'manual', preparedReplacementPrompt: 'a turquoise teapot', preparedScenePrompt: 'a wooden table' });
  const generated = await f.service.generate('local', { ...body, preparedId: prepared.preparedId });
  const record = f.submitted[0], encoder = Object.values(record.prompt).find(node => node.class_type === 'TextEncodeQwenImage21');
  assert.match(encoder.inputs.prompt, /turquoise teapot/); assert.doesNotMatch(encoder.inputs.prompt, /주전자/);
  assert.equal(generated.settings.scenePrompt, 'a wooden table');
  assert.equal(record.image.settings.promptPreparation.original.replacementPrompt, body.replacementPrompt);
  assert.equal(record.graph.extra.awiw_composer.settings.promptPreparation.original.scenePrompt, body.scenePrompt);
  prepared.original.scenePrompt = 'mutated client copy';
  assert.equal(record.graph.extra.awiw_composer.settings.promptPreparation.original.scenePrompt, '나무 탁자');
});

test('unreviewed, forged, changed or expired Korean preparation cannot leak a source upload', async t => {
  const f = await fixture(t), body = { ...f.base, replacementPrompt: '주전자를 청록색으로 바꿔줘' };
  await assert.rejects(f.service.generate('local', body), { code: 'edit_translation_required' });
  await assert.rejects(f.service.generate('local', { ...body, preparedId: 'edit_prompt_forged' }), { code: 'edit_prompt_stale' });
  const prepared = await f.assist.prepare('local', { ...body, mode: 'manual', preparedReplacementPrompt: 'a turquoise teapot' });
  for (const change of [{ replacementPrompt: '주전자를 빨갛게' }, { engine: 'reference-edit' }, { operation: 'add' }]) {
    await assert.rejects(f.service.generate('local', { ...body, ...change, preparedId: prepared.preparedId }), { code: 'edit_prompt_stale' });
  }
  f.expire(); await assert.rejects(f.service.generate('local', { ...body, preparedId: prepared.preparedId }), { code: 'edit_prompt_stale' });
  assert.equal(f.uploads.length, 0); assert.equal(f.submitted.length, 0);
});

test('Remove translates scene context too, keeping the unused replacement field out of the graph', async t => {
  const f = await fixture(t), body = { ...f.base, operation: 'remove', replacementPrompt: '', scenePrompt: '빈 나무 탁자' };
  await assert.rejects(f.service.generate('local', body), { code: 'edit_translation_required' });
  const prepared = await f.assist.prepare('local', { ...body, mode: 'manual', preparedScenePrompt: 'an empty wooden tabletop' });
  const generated = await f.service.generate('local', { ...body, preparedId: prepared.preparedId });
  assert.equal(generated.settings.replacementPrompt, ''); assert.equal(generated.settings.scenePrompt, 'an empty wooden tabletop');
  assert.equal(generated.settings.promptPreparation.original.scenePrompt, body.scenePrompt);
});

test('resource HTTP request validates engine, uses a fresh assessment, and catalog exposes current guidance', async t => {
  const f = await fixture(t), path = '/api/comfy/environments/local/image/edit/resources';
  for (const engine of [null, false, 0, [], {}, 'unknown']) await assert.rejects(f.service.handle({ method: 'POST', path, body: { engine } }), { statusCode: 400 });
  const result = await f.service.handle({ method: 'POST', path, body: { engine: 'native-inpaint' } });
  assert.equal(result.data.status, 'ready'); assert.equal(f.assessed.at(-1).connection, undefined);
  assert.equal((await f.service.catalog('local')).resourceAssessment.canGenerate, true);
  await assert.rejects(f.service.handle({ method: 'GET', path }), { statusCode: 405 });
});

test('standalone embedding also refuses untranslated Korean but permits exact quoted Korean lettering', async t => {
  const f = await fixture(t, { assistant: false });
  await assert.rejects(f.service.generate('local', { ...f.base, replacementPrompt: '빨간 간판' }), { code: 'prompt_assist_required' });
  assert.equal(f.uploads.length, 0);
  await f.service.generate('local', { ...f.base, replacementPrompt: 'a red sign reading "안녕하세요"' });
  assert.equal(f.submitted.length, 1);
});
