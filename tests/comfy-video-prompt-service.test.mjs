import test from 'node:test';
import assert from 'node:assert/strict';
import { createComfyVideoPromptService } from '../backend/comfy-video-prompt-service.mjs';
import { videoPromptFixtureSchemas, videoPromptFixtureSettings } from './helpers/comfy-video-prompt-fixture.mjs';

function fixture(t, options = {}) {
  const schemas = options.schemas || videoPromptFixtureSchemas(), posted = [], events = [];
  const environment = { id: 'studio', url: 'http://127.0.0.1:8188' }, connection = { connection: 'connected' };
  const service = createComfyVideoPromptService({
    getEnvironment(id) { if (id !== 'studio') throw Object.assign(new Error('Unknown environment'), { statusCode: 404 }); return environment; },
    check: async () => connection,
    request: async (_, path) => { events.push(['request', path]); await options.beforeCatalog?.(); return structuredClone(schemas); },
    sources: {
      async get(id, sourceId) { events.push(['source', id, sourceId]); if (sourceId !== 'source-1') throw Object.assign(new Error('Foreign source'), { statusCode: 404 }); },
      async upload(id, sourceId) { events.push(['upload', id, sourceId]); return 'awiw_video_inputs/uploaded.png'; },
      close() { events.push(['shared-source-close']); },
    },
    submit: async (_, body) => { posted.push(structuredClone(body)); return { prompt_id: 'suggestion-1', job: { promptId: 'suggestion-1', status: 'queued' } }; },
    getJob: async (id, promptId) => { events.push(['get', id, promptId]); return { promptId, status: 'complete', suggestion: 'The hair moves in a soft breeze.' }; },
    cancelJob: async (id, promptId) => { events.push(['cancel', id, promptId]); return { requested: true, job: { promptId, status: 'canceled' } }; },
  });
  t.after(() => service.close());
  const call = (action, method = 'GET', body) => service.handle({ method, path: `/api/comfy/environments/studio/video/prompt-assist/${action}`, body });
  return { service, schemas, posted, events, connection, call };
}

test('catalog is read-only and separate prepare/generate keep owned image and immutable suggestion provenance', async t => {
  const f = fixture(t), settings = videoPromptFixtureSettings();
  assert.equal((await f.call('catalog')).data.ready, true);
  assert.deepEqual(f.events, [['request', 'object_info']]);
  const prepared = (await f.call('prepare', 'POST', { settings })).data;
  assert.equal(prepared.prompt['2'].inputs.image, 'awiw_video_inputs/uploaded.png'); assert.equal(f.posted.length, 0);
  const generated = await f.call('generate', 'POST', { settings });
  assert.equal(generated.status, 202); assert.equal(generated.data.outputNodeId, '4'); assert.equal(f.posted.length, 1);
  assert.deepEqual(f.posted[0].promptAssist, { settings, recipeId: 'ltx-prompt-assist', outputNodeId: '4' });
  assert.deepEqual(Object.keys(f.posted[0]).sort(), ['graph', 'name', 'prompt', 'promptAssist']);
  settings.intent = 'Changed after acceptance'; settings.durationSeconds = 20; settings.includeAudio = true; assert.notEqual(f.posted[0].promptAssist.settings.intent, settings.intent); assert.equal(f.posted[0].promptAssist.settings.durationSeconds, 6); assert.equal(f.posted[0].promptAssist.settings.includeAudio, false);
  delete f.schemas.TextGenerateLTX2Prompt;
  await assert.rejects(f.service.generate('studio', { settings }), error => error.code === 'video_prompt_setup_required');
  assert.equal(f.posted.length, 1, 'the next request must compile from fresh live schemas');
});

test('invalid input, foreign source, missing native node and offline Comfy never upload or submit', async t => {
  const f = fixture(t);
  for (const settings of [{ model: 'missing.safetensors' }, { sourceId: '' }, { maxLength: 2049 }, { intent: '\0' }, { durationSeconds: 0 }, { durationSeconds: 121 }, { includeAudio: 'true' }]) {
    await assert.rejects(f.service.generate('studio', { settings: videoPromptFixtureSettings(settings) }), error => error.statusCode === 400);
  }
  await assert.rejects(f.service.generate('studio', { settings: videoPromptFixtureSettings({ sourceId: 'foreign-source' }) }), error => error.statusCode === 404);
  await assert.rejects(f.service.generate('studio', { settings: videoPromptFixtureSettings(), prompt: { inject: {} } }), error => error.statusCode === 400);
  assert.equal(f.events.filter(event => event[0] === 'upload').length, 0);
  f.connection.connection = 'offline';
  await assert.rejects(f.service.generate('studio', { settings: videoPromptFixtureSettings() }), error => error.statusCode === 409 && /Launcher/.test(error.message));
  assert.equal(f.posted.length, 0); assert.equal(f.service.isPreparing(), false);
});

test('a native node without a connected STRING system prompt cannot upload or silently fall back to still-image captioning', async t => {
  const schemas = videoPromptFixtureSchemas(); delete schemas.TextGenerateLTX2Prompt.input.optional.system_prompt; const f = fixture(t, { schemas });
  const catalog = (await f.call('catalog')).data; assert.equal(catalog.ready, false); assert.match(catalog.reason, /native STRING system_prompt/);
  await assert.rejects(f.service.generate('studio', { settings: videoPromptFixtureSettings() }), error => error.code === 'video_prompt_setup_required' && /system_prompt/.test(error.message));
  assert.equal(f.events.some(event => event[0] === 'source' || event[0] === 'upload'), false); assert.equal(f.posted.length, 0);
});

test('jobs and cancellation go through owner adapters without contacting foreign native history', async t => {
  const f = fixture(t); f.connection.connection = 'offline';
  assert.equal((await f.call('jobs/suggestion%2D1')).data.suggestion, 'The hair moves in a soft breeze.');
  assert.equal((await f.call('jobs/suggestion-1/cancel', 'POST')).data.requested, true);
  assert.deepEqual(f.events, [['get', 'studio', 'suggestion-1'], ['cancel', 'studio', 'suggestion-1']]);
  for (const [route, method] of [['jobs', 'GET'], ['jobs/suggestion-1', 'POST'], ['jobs/suggestion-1/cancel', 'GET'], ['catalog/suggestion-1', 'GET']]) {
    await assert.rejects(f.call(route, method), error => error.statusCode === 405);
  }
  await assert.rejects(f.call('jobs/%2E%2E'), error => error.statusCode === 400);
  await assert.rejects(f.call('jobs/%xx'), error => error.statusCode === 400);
  assert.equal(await f.service.handle({ method: 'GET', path: '/api/comfy/environments/studio/video/jobs/suggestion-1' }), null);
});

test('preparing covers concurrent schema/load operations; close drains them and leaves the shared image store owned by Video', async t => {
  let release; const gate = new Promise(resolve => { release = resolve; }), f = fixture(t, { beforeCatalog: () => gate });
  const first = f.service.generate('studio', { settings: videoPromptFixtureSettings() });
  const second = f.service.prepare('studio', { settings: videoPromptFixtureSettings() });
  assert.equal(f.service.isPreparing('studio'), true); assert.equal(f.service.isPreparing('other'), false);
  const closing = f.service.close(); assert.equal(f.service.close(), closing);
  let closed = false; closing.then(() => { closed = true; });
  await assert.rejects(f.service.catalog('studio'), error => error.statusCode === 503); assert.equal(closed, false);
  release(); await Promise.all([first, second, closing]);
  assert.equal(closed, true); assert.equal(f.service.isPreparing(), false); assert.equal(f.posted.length, 1);
  assert.equal(f.events.some(event => event[0] === 'shared-source-close'), false);
});
