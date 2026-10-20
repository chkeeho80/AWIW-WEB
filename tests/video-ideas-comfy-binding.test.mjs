import test from 'node:test';
import assert from 'node:assert/strict';
import { createVideoIdeasComfyRuntime } from '../backend/video-ideas-comfy-runtime.mjs';
import { videoPromptFixtureSchemas } from './helpers/comfy-video-prompt-fixture.mjs';

const schema = { type: 'object', properties: { plan: { type: 'string' } }, required: ['plan'], additionalProperties: false };
function fixture(t, { replaceAt = '', purpose = 'video-ideas' } = {}) {
  const schemas = videoPromptFixtureSchemas(); schemas.TextGenerate = schemas.TextGenerateLTX2Prompt; delete schemas.TextGenerateLTX2Prompt;
  schemas.ImageBatch = { python_module: 'nodes', input: { required: { image1: ['IMAGE'], image2: ['IMAGE'] } }, output: ['IMAGE'] };
  const current = { adapterId: 'comfy', environmentId: 'running', identity: 'original-installation' };
  const calls = { validations: [], catalog: [], upload: [], submit: [], poll: [], cancel: [] };
  const replace = () => { current.identity = 'replacement-installation'; };
  const runtime = createVideoIdeasComfyRuntime({ purpose,
    getEnvironment: id => { assert.equal(id, 'running'); return { id, url: 'http://127.0.0.1:8188/' }; },
    validateExecutionBinding: async (id, provided) => {
      calls.validations.push({ id, provided: structuredClone(provided) });
      if (provided && provided.identity !== current.identity)
        throw Object.assign(new Error('The admitted installation changed.'), { statusCode: 409, code: 'execution_binding_changed' });
      return structuredClone(current);
    },
    check: async () => ({ connection: 'connected' }),
    request: async (environment, path) => { calls.catalog.push({ id: environment.id, path });
      if (replaceAt === 'catalog') replace(); return schemas; },
    sources: { get: async () => ({ id: 'image-source' }),
      upload: async (id, sourceId, { beforeMutation } = {}) => {
        if (replaceAt === 'before-upload') replace();
        await beforeMutation?.(); calls.upload.push({ id, sourceId });
        if (replaceAt === 'after-upload') replace(); return `awiw_video_inputs/${sourceId}.png`;
      } },
    submit: async (environment, body) => { calls.submit.push({ id: environment.id, body });
      if (replaceAt === 'submit') replace(); return { prompt_id: 'owned-text' }; },
    getJob: async (id, promptId) => { calls.poll.push({ id, promptId });
      if (replaceAt === 'poll') replace(); return { promptId, environmentId: id, status: 'complete', text: '{"plan":"Captured output"}' }; },
    cancelJob: async (id, promptId) => { calls.cancel.push({ id, promptId }); },
  });
  t.after(() => runtime.close());
  return { runtime, calls, current, replace,
    async input(options = {}) {
      const modelId = (await runtime.status('running')).models[0]?.id;
      calls.catalog.length = 0; calls.validations.length = 0;
      return { environmentId: 'running', modelId, messages: [{ role: 'user', content: 'Authored idea' }], schema,
        maxTokens: 2048, ...options };
    } };
}

test('native text generation captures one immutable installation and forwards it through submission', async t => {
  for (const purpose of ['video-ideas', 'image-remix']) {
    const f = fixture(t, { purpose }), reviewed = await f.runtime.captureExecutionBinding('running');
    assert.equal(Object.isFrozen(reviewed), true);
    const input = await f.input({ executionBinding: structuredClone(reviewed), sourceId: 'start' });
    const pending = f.runtime.generate(input); input.executionBinding.identity = 'caller-draft-changed';
    assert.deepEqual(await pending, { plan: 'Captured output' });
    assert.deepEqual(f.calls.submit[0].body.executionBinding, reviewed);
    assert.ok(f.calls.validations.every(call => call.id === 'running' && call.provided.identity === 'original-installation'));
    assert.equal(f.calls.poll[0].id, 'running'); assert.deepEqual(f.calls.cancel, []);
  }
});

test('a reviewed native text binding cannot be rebound to a replacement before inspection', async t => {
  const f = fixture(t), reviewed = await f.runtime.captureExecutionBinding('running'), input = await f.input({ executionBinding: reviewed });
  f.replace();
  await assert.rejects(f.runtime.generate(input), error => error.code === 'execution_binding_changed');
  assert.deepEqual(f.calls.catalog, []); assert.deepEqual(f.calls.upload, []); assert.deepEqual(f.calls.submit, []);
  assert.equal(f.runtime.isPreparing(), false);
});

test('native catalog reads reject an installation replacement during inspection', async t => {
  const f = fixture(t, { replaceAt: 'catalog' });
  await assert.rejects(f.runtime.status('running'), error => error.code === 'execution_binding_changed');
  assert.deepEqual(f.calls.upload, []); assert.deepEqual(f.calls.submit, []);
});

test('native image uploads revalidate immediately before their provider mutation and before submission', async t => {
  const before = fixture(t, { replaceAt: 'before-upload' });
  await assert.rejects(before.runtime.generate(await before.input({ sourceId: 'start' })), error => error.code === 'execution_binding_changed');
  assert.deepEqual(before.calls.upload, []); assert.deepEqual(before.calls.submit, []);
  const after = fixture(t, { replaceAt: 'after-upload' });
  await assert.rejects(after.runtime.generate(await after.input({ sourceId: 'start' })), error => error.code === 'execution_binding_changed');
  assert.equal(after.calls.upload.length, 1); assert.deepEqual(after.calls.submit, []);
});

test('an accepted native text job cannot be polled or canceled through a replacement installation', async t => {
  const f = fixture(t, { replaceAt: 'submit' });
  await assert.rejects(f.runtime.generate(await f.input()), error => error.code === 'execution_binding_changed');
  assert.equal(f.calls.submit.length, 1); assert.deepEqual(f.calls.poll, []); assert.deepEqual(f.calls.cancel, []);
  assert.equal(f.runtime.isPreparing(), false);
});

test('a late native text result from an installation replaced during polling cannot publish successful output', async t => {
  const f = fixture(t, { replaceAt: 'poll' });
  await assert.rejects(f.runtime.generate(await f.input()), error => error.code === 'execution_binding_changed');
  assert.equal(f.calls.poll.length, 1); assert.deepEqual(f.calls.cancel, []);
  assert.equal(f.runtime.isPreparing(), false);
});
