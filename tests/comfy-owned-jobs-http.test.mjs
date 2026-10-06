import test from 'node:test';
import assert from 'node:assert/strict';
import { createComfyHttpHandler } from '../backend/comfy-http.mjs';

function fixture() {
  const calls = [], jobs = Object.fromEntries(['list', 'get', 'outputs', 'submit', 'cancel']
    .map(name => [name, async (...args) => { calls.push([name, ...args]); return { operation: name }; }]));
  return { calls, handle: createComfyHttpHandler({ jobs }) };
}
const base = '/api/comfy/environments/env/workflow-jobs';

test('owned-job HTTP routes map strict filters and carry one caller signal to common operations', async () => {
  const { calls, handle } = fixture(), signal = new AbortController().signal;
  assert.deepEqual(await handle({ method: 'GET', path: base, query: new URLSearchParams('status=unknown&query=test&offset=2&limit=4'), signal }), { data: { operation: 'list' } });
  await handle({ method: 'GET', path: base + '/prompt-one', signal });
  await handle({ method: 'GET', path: base + '/prompt-one/outputs', query: { limit: 3 }, signal });
  const body = { requestId: 'request-one', savedWorkflowId: 'workflow-one' };
  assert.deepEqual(await handle({ method: 'POST', path: base + '/submit', body, signal }), { status: 202, data: { operation: 'submit' } });
  await handle({ method: 'POST', path: base + '/prompt-one/cancel', body: {}, signal });
  assert.deepEqual(calls, [
    ['list', 'env', { status: 'unknown', query: 'test', offset: 2, limit: 4 }, { signal }],
    ['get', 'env', 'prompt-one', { signal }],
    ['outputs', 'env', 'prompt-one', { limit: 3 }, { signal }],
    ['submit', 'env', body, { signal }],
    ['cancel', 'env', 'prompt-one', { signal }],
  ]);
});

test('duplicate/unknown filters and cancel-body overrides never reach job operations', async () => {
  const { calls, handle } = fixture(), invalid = error => error.statusCode === 400;
  for (const request of [
    { method: 'GET', path: base, query: new URLSearchParams('limit=2&limit=3') },
    { method: 'GET', path: base, query: { url: 'http://other' } },
    { method: 'GET', path: base + '/one', query: { promptId: 'another' } },
    { method: 'GET', path: base + '/one/outputs', query: { file: 'C:/private' } },
    { method: 'POST', path: base + '/submit', query: { environmentId: 'other' }, body: {} },
    { method: 'POST', path: base + '/one/cancel', body: { promptId: 'foreign' } },
    { method: 'POST', path: base + '/one/cancel', body: [] },
  ]) await assert.rejects(handle(request), invalid);
  const query = {}; Object.defineProperty(query, 'limit', { get() { throw new Error('Getter ran'); }, enumerable: true });
  await assert.rejects(handle({ method: 'GET', path: base, query }), invalid);
  assert.equal(calls.length, 0);
});

test('owned-job HTTP routes reject unsupported methods and unavailable owner; unrelated paths pass through', async () => {
  const { calls, handle } = fixture();
  await assert.rejects(handle({ method: 'DELETE', path: base + '/one' }), error => error.statusCode === 405);
  assert.equal(calls.length, 0);
  const offline = createComfyHttpHandler({});
  await assert.rejects(offline({ method: 'GET', path: base }), error => error.statusCode === 503);
  assert.equal(await offline({ method: 'GET', path: '/api/unrelated' }), null);
});
