import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { createComfyVideoService } from '../backend/comfy-video-service.mjs';
import { createComfyMusicService } from '../backend/comfy-music-service.mjs';
import { createComfyImageEditService } from '../backend/comfy-image-edit-service.mjs';
import { createVoiceService } from '../backend/voice-service.mjs';
import { h3RefFixtureSchemas, h3RefFixtureSettings } from './helpers/comfy-video-h3-ref-fixture.mjs';
import { musicFixtureSchemas, musicFixtureSettings } from './helpers/comfy-music-fixture.mjs';
import { imageEditFixture } from './helpers/comfy-image-edit-fixture.mjs';
import { ensureDevelopmentDirectory } from '../tools/development-paths.mjs';

const requestId = '019a021b-65db-7000-8000-111111111111', fingerprint = 'a'.repeat(64);
async function directory(t) {
  const base = await ensureDevelopmentDirectory(process.cwd(), 'partner-mcp-2026-10-19', 'composer-fixtures');
  const target = await fs.mkdtemp(path.join(base, 'admission-')); assert.ok(path.resolve(target).startsWith(path.resolve(base) + path.sep));
  const owners = [];
  t.after(async () => { for (const owner of owners) await owner.close(); await fs.rm(target, { recursive: true }); });
  return { folder: target, own: owner => { owners.push(owner); return owner; } };
}
function submission() {
  const reservation = { requestId }, calls = [];
  const admission = { jobReservation: reservation, assertExecutionAdmission: async () => { calls.push('admitted'); } };
  const submit = async (environment, body) => { calls.push('submit'); assert.equal(body.jobReservation, reservation);
    await body.assertExecutionAdmission(); body.jobReservation.promptId = 'native_prompt'; return { prompt_id: 'native_prompt' }; };
  return { reservation, admission, calls, submit };
}
test('Video internal options reach native admission without changing the normal renderer', async t => {
  const x = submission(), service = createComfyVideoService({ getEnvironment: id => ({ id }), check: async () => ({ connection: 'connected' }),
    request: async () => h3RefFixtureSchemas(), submit: x.submit,
    sources: { get() {}, upload: async (environmentId, id) => 'awiw_video_inputs/' + id + '.png', close() {} } });
  t.after(() => service.close());
  await service.generate('fixture', { settings: h3RefFixtureSettings() }, x.admission);
  assert.equal(x.reservation.promptId, 'native_prompt'); assert.deepEqual(x.calls, ['submit', 'admitted']);
});
test('Music internal admission reaches native submit while public body cannot provide it', async t => {
  const x = submission(), service = createComfyMusicService({ getEnvironment: id => ({ id }), check: async () => ({ connection: 'connected' }),
    request: async () => musicFixtureSchemas(), submit: x.submit });
  t.after(() => service.close()); await service.generate('fixture', { settings: musicFixtureSettings() }, x.admission);
  assert.equal(x.reservation.promptId, 'native_prompt'); assert.deepEqual(x.calls, ['submit', 'admitted']);
});
test('Image editing keeps the existing exact mask pipeline and forwards only internal admission', async t => {
  const files = await directory(t), folder = files.folder, x = submission(), fixture = imageEditFixture({ flux3: true });
  const image = await sharp({ create: { width: 160, height: 120, channels: 3, background: '#777' } }).png().toBuffer();
  const mask = await sharp({ create: { width: 160, height: 120, channels: 3, background: '#000' } }).composite([{ input: await sharp({ create: { width: 20, height: 20, channels: 3, background: '#fff' } }).png().toBuffer(), left: 30, top: 40 }]).png().toBuffer();
  const service = await createComfyImageEditService({ directory: path.join(folder, 'editing'), getEnvironment: id => ({ id }),
    check: async () => ({ connection: 'connected' }), submit: x.submit,
    request: async (environment, route, options) => {
      if (route === 'object_info') return fixture.schemas;
      if (route === 'anythingwhatiwant/model-studio') return fixture.snapshot;
      if (route === 'upload/image') return { name: options.formData.get('image').name, subfolder: 'awiw_edits', type: 'input' };
      throw Error('Unexpected route: ' + route);
    }, readGalleryImage: async () => ({ buffer: image, name: 'fixture.png' }) });
  files.own(service); const source = await service.source('fixture', { assetId: 'image_fixture' });
  const edit = { sourceId: source.id, maskDataUrl: 'data:image/png;base64,' + mask.toString('base64'),
    operation: 'modify', engine: 'flux3-reference-edit', replacementPrompt: 'A blue ceramic cup.', steps: 16 };
  await assert.rejects(service.generate('fixture', { ...edit, contextPadding: 0 }, x.admission), { statusCode: 400 });
  await assert.rejects(service.generate('fixture', { ...edit, controlStrength: .7 }, x.admission), { statusCode: 409 });
  assert.equal(x.calls.length, 0, 'the real native editing service rejects unsupported controls before native dispatch');
  await service.generate('fixture', edit, x.admission);
  assert.equal(x.reservation.promptId, 'native_prompt'); assert.deepEqual(x.calls, ['submit', 'admitted']);
});
test('Voice internal admission is single, durable and protected from public request-body IDs', async t => {
  const files = await directory(t), folder = files.folder, wave = Buffer.alloc(48); wave.write('RIFF'); wave.writeUInt32LE(40, 4); wave.write('WAVE', 8);
  const options = { directory: path.join(folder, 'voice'), outputDirectory: path.join(folder, 'output'),
    runtime: { inspect: async () => ({ tts: { ready: true, modelId: 'qwen3-tts-custom-voice' } }),
      synthesize: async input => { await fs.writeFile(input.outputPath, wave); return { outputPath: input.outputPath, sampleRate: 24000, samples: 24000, duration: 1, modelId: input.modelId }; }, transcribe: async () => ({}) } };
  const service = files.own(await createVoiceService(options));
  const body = { kind: 'tts', settings: { text: '안녕하세요', language: 'Korean', voice: 'sohee' } };
  const results = await Promise.all([service.submit(body, { requestId, fingerprint }), service.submit(body, { requestId, fingerprint })]);
  assert.equal(results[0].id, requestId); assert.equal(results[1].id, requestId); assert.equal(service.list().items.length, 1);
  await assert.rejects(service.submit(body, { requestId, fingerprint: 'b'.repeat(64) }), { statusCode: 409 });
  await service.close(); const reopened = files.own(await createVoiceService(options));
  assert.equal(reopened.get(requestId).mcpRequestFingerprint, fingerprint);
  assert.equal((await reopened.submit(body, { requestId, fingerprint })).id, requestId);
  const publicRun = await reopened.handle({ method: 'POST', path: '/api/voice/runs', body: { ...body, requestId, admission: { requestId, fingerprint } } });
  assert.notEqual(publicRun.data.run.id, requestId);
});
test('Voice internal admission guard rejects shutdown before a run is queued', async t => {
  const files = await directory(t);
  const service = files.own(await createVoiceService({ directory: path.join(files.folder, 'voice'), outputDirectory: path.join(files.folder, 'output'),
    runtime: { inspect: async () => ({ tts: { ready: true } }), synthesize: async () => { throw Error('Must not execute'); }, transcribe: async () => ({}) } }));
  await assert.rejects(service.submit({ kind: 'tts', settings: { text: '안녕하세요' } }, { requestId, fingerprint,
    assertExecutionAdmission: async () => { throw Object.assign(Error('Closing'), { statusCode: 503 }); } }), { statusCode: 503 });
  assert.equal(service.list().items.length, 0);
});
