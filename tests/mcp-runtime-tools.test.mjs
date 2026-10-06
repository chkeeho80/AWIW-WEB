import test from 'node:test';
import assert from 'node:assert/strict';
import { createAwiwTools } from '../mcp/tools.mjs';
import { createAwiwMcpServer } from '../mcp/server.mjs';
import { parseMcpArgs, MCP_HELP } from '../mcp/cli.mjs';

const find = (tools, name) => tools.find(tool => tool.name === `awiw_${name}`);
const environmentId = 'env-fixture', runId = 'run-fixture', presetId = 'preset-fixture';
const runtimeNames = ['awiw_runtime_start', 'awiw_runtime_stop', 'awiw_runtime_restart'];

test('runtime scope is independent of all other mutation scopes and discovery does no HTTP work', () => {
  const http = { request() { throw new Error('Discovery must not call HTTP.'); } };
  for (const allowWorkflowWrite of [false, true]) for (const allowExecution of [false, true])
    for (const allowTaskControl of [false, true]) for (const allowRuntimeControl of [false, true]) {
      const tools = createAwiwTools(http, { allowWorkflowWrite, allowExecution, allowTaskControl, allowRuntimeControl });
      assert.equal(tools.length, 81 + Number(allowWorkflowWrite) + 2 * Number(allowExecution) + 3 * Number(allowTaskControl) + 3 * Number(allowRuntimeControl));
      assert.equal(new Set(tools.map(tool => tool.name)).size, tools.length);
      assert.ok(runtimeNames.every(name => tools.some(tool => tool.name === name) === allowRuntimeControl));
      assert.ok(find(tools, 'runtime_presets_list')); assert.ok(find(tools, 'runtime_log_read'));
    }
  for (const value of ['true', 1, null]) {
    assert.equal(createAwiwTools(http, { allowRuntimeControl: value }).length, 81);
    assert.throws(() => createAwiwMcpServer({ http, allowRuntimeControl: value }), /boolean/);
  }
  const tools = createAwiwTools(http, { allowRuntimeControl: true });
  for (const name of ['runtime_start', 'runtime_stop', 'runtime_restart']) {
    assert.equal(find(tools, name).annotations.readOnlyHint, false);
    assert.equal(find(tools, name).annotations.idempotentHint, false);
    assert.equal(find(tools, name).annotations.openWorldHint, false);
  }
  assert.equal(find(tools, 'runtime_start').annotations.destructiveHint, false);
  assert.equal(find(tools, 'runtime_stop').annotations.destructiveHint, true);
  assert.equal(find(tools, 'runtime_restart').annotations.destructiveHint, true);
});

test('runtime tools use fixed summary routes, minimal bodies and caller signals', async () => {
  const calls = [], signal = new AbortController().signal;
  const tools = createAwiwTools({ async request(request, options) { calls.push({ request, signal: options.signal }); return {}; } }, { allowRuntimeControl: true });
  await find(tools, 'runtime_read').execute({ environmentId, runId }, { signal });
  await find(tools, 'runtime_presets_list').execute({ environmentId }, { signal });
  await find(tools, 'runtime_log_read').execute({ environmentId }, { signal });
  await find(tools, 'runtime_log_read').execute({ environmentId, runId, after: 'opaque-page', limit: 1 }, { signal });
  await find(tools, 'runtime_start').execute({ environmentId, presetId }, { signal });
  await find(tools, 'runtime_stop').execute({ environmentId, runId }, { signal });
  await find(tools, 'runtime_restart').execute({ environmentId, runId }, { signal });
  const base = `/api/comfy/environments/${environmentId}`;
  assert.deepEqual(calls.map(item => item.request), [
    { path: `${base}/runtime`, query: { view: 'summary', runId } },
    { path: `${base}/launch-options`, query: { view: 'summary' } },
    { path: `${base}/runtime/logs`, query: { view: 'summary', limit: 8000 } },
    { path: `${base}/runtime/logs`, query: { view: 'summary', runId, after: 'opaque-page', limit: 1 } },
    { method: 'POST', path: `${base}/runtime/start`, query: { view: 'summary' }, body: { presetId } },
    { method: 'POST', path: `${base}/runtime/stop`, query: { view: 'summary' }, body: { runId } },
    { method: 'POST', path: `${base}/runtime/restart`, query: { view: 'summary' }, body: { runId } },
  ]);
  assert.ok(calls.every(item => item.signal === signal));
});

test('strict runtime schemas reject process injection and invalid paging before HTTP', async () => {
  let calls = 0;
  const tools = createAwiwTools({ async request() { calls++; return {}; } }, { allowRuntimeControl: true });
  for (const badId of ['', '../private', 'env/other', 'x'.repeat(201)]) {
    await assert.rejects(find(tools, 'runtime_start').execute({ environmentId: badId, presetId }));
    await assert.rejects(find(tools, 'runtime_stop').execute({ environmentId, runId: badId }));
  }
  for (const extra of [{ config: {} }, { command: 'private' }, { executable: 'private' }, { path: 'private' }, { runId }])
    await assert.rejects(find(tools, 'runtime_start').execute({ environmentId, presetId, ...extra }));
  for (const name of ['runtime_stop', 'runtime_restart']) {
    await assert.rejects(find(tools, name).execute({ environmentId }));
    for (const extra of [{ presetId }, { pid: 1 }, { config: {} }, { force: true }])
      await assert.rejects(find(tools, name).execute({ environmentId, runId, ...extra }));
  }
  for (const extra of [{ limit: 0 }, { limit: 16001 }, { limit: 1.5 }, { after: 'x'.repeat(513) }, { path: '/private' }])
    await assert.rejects(find(tools, 'runtime_log_read').execute({ environmentId, ...extra }));
  assert.equal(calls, 0);
});

test('runtime projections retain bounded scalar metadata without raw configuration or log envelopes', async () => {
  let response;
  const tools = createAwiwTools({ async request() { return response; } }, { allowRuntimeControl: true });
  const raw = { id: runId, environmentId, name: 'n'.repeat(250), state: 'running', owned: true,
    pid: 12, startedAt: '2026-10-01T00:00:00Z', error: 'private-error', config: { password: 'private' }, command: 'private' };
  response = { runtime: raw, history: Array.from({ length: 70 }, () => raw), logs: { text: 'private' } };
  const status = await find(tools, 'runtime_read').execute({ environmentId });
  assert.equal(status.history.length, 50); assert.equal(status.runtime.name.length, 200);
  assert.equal(status.runtime.hasError, true); assert.equal(status.hasError, true);
  assert.doesNotMatch(JSON.stringify(status), /private|config|command|logs/);
  response = { selectedPresetId: presetId, defaultPresetId: 'default', presets: Array.from({ length: 70 }, () => ({
    id: presetId, name: 'n'.repeat(250), builtin: false, selected: true, config: { password: 'private' } })), capabilities: 'private' };
  const presets = await find(tools, 'runtime_presets_list').execute({ environmentId });
  assert.equal(presets.presets.length, 41); assert.equal(presets.presets[0].name.length, 200);
  assert.doesNotMatch(JSON.stringify(presets), /private|capabilities|config/);
  response = { environmentId, runId, hasMore: false, complete: false, retainedTruncated: true, nextCursor: 'x'.repeat(600),
    entries: [{ seq: 1, at: '2026-10-01T00:00:00Z', stream: 'stdout', text: '🎵'.repeat(16010), rawPath: 'private' },
      { seq: -1, stream: 'private', text: {} }], path: 'private', logFile: 'private' };
  const logs = await find(tools, 'runtime_log_read').execute({ environmentId });
  assert.equal(Array.from(logs.entries[0].text).length, 16000); assert.equal(logs.nextCursor.length, 512);
  assert.deepEqual(logs.entries[1], {}); assert.doesNotMatch(JSON.stringify(logs), /private|logFile|rawPath/);
});

test('runtime CLI scope is explicit and valueless', () => {
  assert.deepEqual(parseMcpArgs(['--allow-runtime-control']), { allowRuntimeControl: true });
  assert.deepEqual(parseMcpArgs(['--allow-task-control', '--allow-runtime-control']), { allowTaskControl: true, allowRuntimeControl: true });
  for (const args of [['--allow-runtime-control', 'true'], ['--allow-runtime-control', '--allow-runtime-control'],
    ['--allow-runtime-control=true'], ['--help', '--allow-runtime-control']]) assert.throws(() => parseMcpArgs(args));
  assert.match(MCP_HELP, /--allow-runtime-control/);
});
