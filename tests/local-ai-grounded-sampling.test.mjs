import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';
import { createLocalAiRuntime } from '../backend/local-ai-runtime.mjs';
import { ensureDevelopmentDirectory, workspaceRoot } from '../tools/development-paths.mjs';

const schema = { type: 'object', additionalProperties: false, required: ['text'],
  properties: { text: { type: 'string', minLength: 1, maxLength: 200 } } };
const input = { modelId: 'writer', schema, maxTokens: 700,
  messages: [{ role: 'system', content: 'Interpret this complete unchanged source.' },
    { role: 'user', content: 'A person waits at the window. 원문 전체 Ω 🌌' }] };
const nativeValues = { temperature: 0.1, top_p: 1, top_k: 0, min_p: 0, presence_penalty: 0 };
const catalogValues = { temperature: 0.7, top_p: 0.8, top_k: 20, min_p: 0.05, presence_penalty: 1,
  repeat_penalty: 1.12, seed: 777, chat_template_kwargs: { enable_thinking: false, style: 'catalog-style' } };
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const complete = value => new Response('data: ' + JSON.stringify({ choices: [{ delta: { content: JSON.stringify(value) }, finish_reason: 'stop' }] })
  + '\n\n', { headers: { 'Content-Type': 'text/event-stream' } });

async function fixture(t, { generation = catalogValues, tokenCount = () => 3, respond = () => complete({ text: 'Exact structured answer Ω' }) } = {}) {
  const parent = await ensureDevelopmentDirectory(workspaceRoot, 'runs'), root = await fs.mkdtemp(path.join(parent, 'awiw-grounded-sampling-'));
  const packages = new Map([['engine', Buffer.from('inert engine package')], ['writer', Buffer.from('inert writer model')],
    ['other', Buffer.from('inert second model')]]);
  const spec = id => ({ id, name: id, url: 'https://fixtures.example.test/' + id, bytes: packages.get(id).length, sha256: sha(packages.get(id)) });
  const catalog = { defaultModelIds: ['writer', 'other'], runtimes: { 'win32-x64': { ...spec('engine'), executable: 'llama-server.exe', acceleration: 'cpu' } },
    models: ['writer', 'other'].map(id => ({ ...spec(id), family: id, context: 8192,
      ...(generation === null ? {} : { generation: structuredClone(generation) }) })) };
  const beforeCatalog = structuredClone(catalog), calls = [], children = [];
  const runtime = await createLocalAiRuntime({ dataDir: path.join(root, 'data'), runtimeRoot: path.join(root, 'runtime'), catalog,
    platform: 'win32', arch: 'x64', startupTimeoutMs: 200, generationTimeoutMs: 2000, idleMs: 60000, allocatePort: async () => 42446,
    extractArchive: async (_archive, destination) => fs.writeFile(path.join(destination, 'llama-server.exe'), 'inert fixture executable'),
    spawnProcess: () => {
      const child = new EventEmitter(); child.stdout = new PassThrough(); child.stderr = new PassThrough(); child.kills = [];
      child.kill = signal => { child.kills.push(signal); queueMicrotask(() => child.emit('close', 0)); return true; };
      children.push(child); return child;
    },
    fetchImpl: async (url, options = {}) => {
      calls.push({ url, ...(options.body ? { body: JSON.parse(options.body) } : {}) });
      if (url.endsWith('/health')) return Response.json({ status: 'ok' });
      if (url.endsWith('/apply-template')) return Response.json({ prompt: JSON.parse(options.body).chat_template_kwargs.enable_thinking ? 'enabled' : 'disabled' });
      if (url.endsWith('/tokenize')) return Response.json({ tokens: Array(tokenCount(JSON.parse(options.body).content)).fill(42) });
      if (url.endsWith('/v1/chat/completions')) return respond(JSON.parse(options.body));
      const bytes = packages.get(url.split('/').at(-1)); assert.ok(bytes, 'Only inert fixture packages are available.');
      return new Response(bytes, { headers: { 'Content-Length': String(bytes.length) } });
    },
  });
  t.after(async () => {
    await runtime.close(); const relative = path.relative(parent, root);
    assert.ok(relative.startsWith('awiw-grounded-sampling-') && !relative.includes(path.sep) && !path.isAbsolute(relative));
    await fs.rm(root, { recursive: true, force: true });
  });
  await runtime.prepare();
  for (let count = 0; count < 200; count++) {
    const status = await runtime.status();
    if (status.preparation.status !== 'running') { assert.equal(status.preparation.status, 'complete', status.preparation.error); break; }
    await sleep(2);
  }
  assert.equal((await runtime.status()).ready, true);
  return { runtime, calls, children, catalog, beforeCatalog,
    native: () => calls.filter(call => call.url.endsWith('/v1/chat/completions')).map(call => call.body) };
}

test('grounded sampling overrides catalog creative values for this native request only', async t => {
  const f = await fixture(t), before = structuredClone(input);
  await f.runtime.generate({ ...input, samplingProfile: 'grounded' });
  await f.runtime.generate(input);
  await f.runtime.generate({ ...input, samplingProfile: 'default' });
  const [grounded, omitted, explicitDefault] = f.native();
  for (const [key, value] of Object.entries(nativeValues)) assert.equal(grounded[key], value);
  for (const [key, value] of Object.entries(catalogValues)) {
    if (key !== 'chat_template_kwargs') assert.equal(omitted[key], value);
  }
  assert.deepEqual(omitted, explicitDefault, 'Explicit default and omitted option retain the exact same native request.');
  for (const request of [grounded, omitted, explicitDefault]) {
    assert.equal(request.model, 'writer'); assert.equal(request.max_tokens, 700);
    assert.equal(request.repeat_penalty, catalogValues.repeat_penalty); assert.equal(request.seed, catalogValues.seed);
    assert.equal(request.reasoning_budget_tokens, 0); assert.equal(request.chat_template_kwargs.enable_thinking, false);
    assert.equal(request.chat_template_kwargs.style, 'catalog-style');
    assert.deepEqual(request.messages, before.messages); assert.deepEqual(request.response_format.json_schema.schema, before.schema);
    assert.equal(Object.hasOwn(request, 'samplingProfile'), false, 'The wrapper option is not an unsupported native parameter.');
  }
  assert.equal(f.children.length, 1, 'Sampling is per request and does not restart or substitute the loaded model.');
  assert.deepEqual(f.catalog, f.beforeCatalog); assert.deepEqual(input, before);
});

test('the omitted profile preserves existing fallback temperature when catalog sampling is absent', async t => {
  const f = await fixture(t, { generation: null });
  await f.runtime.generate(input);
  const request = f.native()[0];
  assert.equal(request.temperature, 0.7);
  for (const key of ['top_p', 'top_k', 'min_p', 'presence_penalty']) assert.equal(Object.hasOwn(request, key), false);
});

test('unknown sampling profiles fail validation before queue, load or native request', async t => {
  const f = await fixture(t), callCount = f.calls.length;
  for (const samplingProfile of ['creative', 'Grounded', '', null, false, 1, {}, []]) {
    await assert.rejects(f.runtime.generate({ ...input, samplingProfile }), { code: 'invalid-ai-execution', statusCode: 400 });
  }
  assert.equal(f.calls.length, callCount); assert.equal(f.children.length, 0); assert.equal(f.native().length, 0);
  assert.equal((await f.runtime.status()).queued, 0); assert.deepEqual(f.catalog, f.beforeCatalog);
});

test('grounded sampling survives bounded reasoning and exact context fallback without changing source or reservations', async t => {
  let counts = { enabled: 7300, disabled: 7300 };
  const f = await fixture(t, { tokenCount: mode => counts[mode] }), before = structuredClone(input);
  for (const [enabled, nextCounts] of [[true, counts], [false, { enabled: 7301, disabled: 7460 }]]) {
    counts = nextCounts; const start = f.calls.length;
    await f.runtime.generate({ ...input, samplingProfile: 'grounded', reasoningTokens: 128, unloadAfter: true });
    const request = f.native().at(-1);
    assert.equal(request.max_tokens, enabled ? 860 : 700);
    assert.equal(request.reasoning_budget_tokens, enabled ? 128 : 0);
    assert.equal(request.chat_template_kwargs.enable_thinking, enabled);
    for (const body of f.calls.slice(start).filter(call => call.url.endsWith('/apply-template') || call.url.endsWith('/v1/chat/completions')).map(call => call.body)) {
      for (const [key, value] of Object.entries(nativeValues)) assert.equal(body[key], value);
      assert.deepEqual(body.messages, before.messages); assert.deepEqual(body.response_format.json_schema.schema, before.schema);
    }
  }
  counts = { enabled: 7461, disabled: 7461 }; const requests = f.native().length;
  await assert.rejects(f.runtime.generate({ ...input, samplingProfile: 'grounded', reasoningTokens: 128 }), { code: 'ai-context-too-large' });
  assert.equal(f.native().length, requests, 'Sampling never admits an oversized request by clipping source or output.');
  assert.deepEqual(input, before); assert.deepEqual(f.catalog, f.beforeCatalog);
});

test('explicit 1024 reasoning admits the exact native budget without changing the following default request', async t => {
  let counts = { enabled: 5056, disabled: 5056 };
  const f = await fixture(t, { tokenCount: mode => counts[mode] }), before = structuredClone(input);
  const scoped = { ...input, maxTokens: 2048, reasoningTokens: 1024, samplingProfile: 'grounded' };
  await f.runtime.generate(scoped);
  const request = f.native()[0];
  assert.equal(request.reasoning_budget_tokens, 1024);
  assert.equal(request.max_tokens, 2048 + 1024 + 32);
  assert.equal(request.reasoning_effort, 'low'); assert.equal(request.chat_template_kwargs.enable_thinking, true);
  assert.equal(counts.enabled + request.max_tokens + 32, 8192, 'The full JSON, reasoning and both native margins fit exactly.');
  assert.deepEqual(request.messages, before.messages); assert.deepEqual(request.response_format.json_schema.schema, before.schema);
  for (const [key, value] of Object.entries(nativeValues)) assert.equal(request[key], value);
  const rendered = f.calls.filter(call => call.url.endsWith('/apply-template')).at(-1).body;
  assert.equal(rendered.reasoning_budget_tokens, 1024); assert.equal(rendered.max_tokens, request.max_tokens);

  counts = { enabled: 5057, disabled: 6112 };
  await f.runtime.generate(scoped);
  const fallback = f.native().at(-1);
  assert.equal(fallback.reasoning_budget_tokens, 0); assert.equal(fallback.max_tokens, 2048);
  assert.deepEqual(fallback.messages, before.messages); assert.deepEqual(fallback.response_format.json_schema.schema, before.schema);
  assert.equal(counts.disabled + fallback.max_tokens + 32, 8192, 'Existing fallback still measures the complete unchanged output.');

  counts = { enabled: 6113, disabled: 6113 }; const submissions = f.native().length;
  await assert.rejects(f.runtime.generate(scoped), { code: 'ai-context-too-large' });
  assert.equal(f.native().length, submissions, 'Neither source nor output is reduced to fit.');
  counts = { enabled: 3, disabled: 3 };
  await f.runtime.generate(input);
  const next = f.native().at(-1);
  assert.equal(next.max_tokens, 700); assert.equal(next.reasoning_budget_tokens, 0);
  assert.equal(next.reasoning_effort, 'none'); assert.equal(next.chat_template_kwargs.enable_thinking, false);
  assert.equal(next.temperature, catalogValues.temperature); assert.equal(next.presence_penalty, catalogValues.presence_penalty);
  assert.deepEqual(f.catalog, f.beforeCatalog); assert.deepEqual(input, before);
});

test('the explicit reasoning ceiling rejects unsupported budgets before load or native submission', async t => {
  const f = await fixture(t), callCount = f.calls.length;
  for (const reasoningTokens of [-1, 1025, 1.5, NaN, Infinity, '1024', null]) {
    await assert.rejects(f.runtime.generate({ ...input, reasoningTokens }), { code: 'invalid-ai-execution', statusCode: 400 });
  }
  assert.equal(f.calls.length, callCount); assert.equal(f.children.length, 0); assert.equal(f.native().length, 0);
  assert.equal((await f.runtime.status()).queued, 0); assert.deepEqual(f.catalog, f.beforeCatalog);
});

test('grounded sampling cannot bypass output validation or cancel an immutable source requirement', async t => {
  const f = await fixture(t, { respond: () => complete({ unexpected: 'Invalid output Ω' }) });
  await assert.rejects(f.runtime.generate({ ...input, samplingProfile: 'grounded' }), error => error.code === 'invalid-ai-output'
    && error.rejectedValue.unexpected === 'Invalid output Ω' && error.rejectedOutput === '{"unexpected":"Invalid output Ω"}');
  const count = f.native().length, controller = new AbortController(); controller.abort();
  await assert.rejects(f.runtime.generate({ ...input, samplingProfile: 'grounded', signal: controller.signal }), { code: 'generation-cancelled' });
  assert.equal(f.native().length, count);
});
