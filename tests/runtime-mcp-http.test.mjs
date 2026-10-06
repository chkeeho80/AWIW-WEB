import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createServer } from 'node:net';
import { mkdtemp, mkdir, writeFile, readFile, rm, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createComfyRuntime } from '../backend/comfy-runtime.mjs';
import { comfyRuntimeLogPage } from '../backend/comfy-runtime-projections.mjs';

async function fixture(t, { rows, logSequence, runs, presets } = {}) {
  const temp = await mkdtemp(join(tmpdir(), 'awiw-runtime-mcp-')), root = join(temp, 'ComfyUI'), dir = join(temp, 'state');
  await mkdir(join(root, 'comfy'), { recursive: true });
  await mkdir(join(dir, 'runtime-logs'), { recursive: true });
  await writeFile(join(root, 'main.py'), '# Injected child only; never execute this fixture.');
  await writeFile(join(root, 'comfy', 'cli_args.py'), 'parser.add_argument("--cpu")');
  const socket = createServer(); await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
  const port = socket.address().port; await new Promise(resolve => socket.close(resolve));
  const environments = new Map(['first', 'second'].map(id => [id, { id, name: id, root, python: process.execPath, url: `http://127.0.0.1:${port}/` }]));
  const entries = rows || [{ seq: 1, at: '2026-10-01T00:00:00Z', stream: 'stdout', text: '한국어 준비 🚀\n' },
    { seq: 2, at: '2026-10-01T00:00:01Z', stream: 'stdout', text: 'token=private-fixture-value\n' },
    { seq: 3, at: '2026-10-01T00:00:02Z', stream: 'stderr', text: 'Complete.\n' }];
  const savedRuns = runs || [{ id: 'old-run', environmentId: 'first', name: 'First', state: 'stopped', logSequence: logSequence ?? entries.at(-1)?.seq ?? 0,
    config: { privateField: 'do not project', memory: 'cpu' }, command: ['private-command'], error: 'C:\\private\\path',
    presetId: 'saved-a', presetName: 'Saved A' }, { id: 'other-run', environmentId: 'second', name: 'Second', state: 'stopped', logSequence: 1 }];
  const savedPresets = presets || [{ id: 'saved-a', name: 'Saved A', config: { memory: 'automatic' }, updatedAt: '2026-10-01T00:00:00Z' }];
  await writeFile(join(dir, 'runtime.json'), JSON.stringify({ environments: {
    first: { selectedPresetId: 'saved-a', defaultPresetId: 'default', presets: savedPresets },
  }, runs: savedRuns }));
  await writeFile(join(dir, 'runtime-logs', 'old-run.jsonl'), entries.map(item => JSON.stringify(item)).join('\n') + '\n');
  await writeFile(join(dir, 'runtime-logs', 'old-run.log'), entries.map(item => item.text).join(''));
  const children = []; let service;
  service = await createComfyRuntime({ dir, getEnv: id => environments.get(id), probeIntervalMs: 100000, spawnProcess() {
    const child = new EventEmitter(); child.exitCode = child.signalCode = null;
    child.stdout = new EventEmitter(); child.stderr = new EventEmitter();
    child.stdout.setEncoding = child.stderr.setEncoding = () => {};
    // Undefined pid means terminate never invokes an OS process command.
    children.push(child); return child;
  } });
  const closeTimer = setInterval(() => {
    if (service.activity('first').state === 'stopping') {
      const child = children.at(-1); if (child && !child.fixtureClosed) { child.fixtureClosed = true; child.emit('close', 0, ''); }
    }
  }, 2);
  t.after(async () => { try { await service.close(); } finally { clearInterval(closeTimer); await rm(temp, { recursive: true, force: true }); } });
  const http = (action, { method = 'GET', body = {}, environmentId = 'first', query = {}, signal } = {}) => service.handle({
    method, path: `/api/comfy/environments/${environmentId}/${action}`, body,
    query: query instanceof URLSearchParams ? query : new URLSearchParams({ view: 'summary', ...query }), signal,
  });
  return { temp, root, dir, environments, service, children, http };
}

test('bounded runtime and preset reads omit raw configuration, paths and logs without changing browser responses', async t => {
  const f = await fixture(t);
  const summary = (await f.http('runtime')).data;
  assert.equal(summary.runtime.id, 'old-run'); assert.equal(summary.runtime.hasError, true);
  assert.equal(summary.history[0].id, 'old-run'); assert.equal(summary.history[0].owned, false);
  assert.ok(!('config' in summary.runtime)); assert.ok(!('command' in summary.runtime)); assert.ok(!('logs' in summary));
  assert.ok(!JSON.stringify(summary).includes('private'));
  const old = (await f.http('runtime', { query: new URLSearchParams() })).data;
  assert.equal(old.runtime.config.privateField, 'do not project'); assert.deepEqual(old.runtime.command, ['private-command']);
  assert.equal(old.logs.entries.length, 3);
  // Summary list must not inspect model paths or the option catalog.
  await unlink(join(f.root, 'comfy', 'cli_args.py'));
  const presets = (await f.http('launch-options')).data;
  assert.equal(presets.selectedPresetId, 'saved-a'); assert.equal(presets.defaultPresetId, 'default');
  assert.deepEqual(presets.presets.map(item => [item.id, item.selected, item.default, item.builtin]), [
    ['default', false, true, true], ['saved-a', true, false, false],
  ]);
  assert.ok(!JSON.stringify(presets).includes('config')); assert.ok(!('capabilities' in presets));
  presets.presets[1].name = 'mutated';
  assert.equal((await f.http('launch-options')).data.presets[1].name, 'Saved A');
});

test('runtime summary retains only fifty scalar history rows and rejects foreign historical session IDs', async t => {
  const runs = Array.from({ length: 70 }, (_, index) => ({ id: 'run-' + index, environmentId: 'first', name: 'History', state: 'stopped', config: { index }, command: ['command'], logSequence: 0 }));
  runs.push({ id: 'foreign', environmentId: 'second', state: 'stopped' });
  const f = await fixture(t, { runs });
  const result = (await f.http('runtime')).data;
  assert.equal(result.history.length, 50); assert.equal(result.history[0].id, 'run-69'); assert.equal(result.history.at(-1).id, 'run-20');
  await assert.rejects(f.http('runtime', { query: { runId: 'foreign' } }), { statusCode: 404 });
  await assert.rejects(f.http('runtime/logs', { query: { runId: 'foreign' } }), { statusCode: 404 });
});

test('log cursor pages redact before slicing, preserve Unicode and omit file paths', async t => {
  const original = '한국어 🚀 한글🙂'.repeat(2000);
  const rows = [{ seq: 1, at: 'now', stream: 'stdout', text: 'token=' },
    { seq: 2, at: 'now', stream: 'stderr', text: 'interleaved error\n' },
    { seq: 3, at: 'now', stream: 'stdout', text: 'private-fixture-secret\n' },
    { seq: 4, at: 'now', stream: 'stdout', text: original }];
  const f = await fixture(t, { rows });
  let after, reconstructed = '', count = 0;
  do {
    const page = (await f.http('runtime/logs', { query: { runId: 'old-run', limit: '16000', ...(after ? { after } : {}) } })).data;
    assert.equal(page.environmentId, 'first'); assert.equal(page.runId, 'old-run'); assert.ok(!('path' in page));
    assert.ok(page.entries.length <= 100);
    assert.ok(page.entries.flatMap(item => [...item.text]).length <= 16000);
    assert.ok(!page.entries.some(item => /(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(item.text)));
    reconstructed += page.entries.map(item => item.text).join('');
    assert.ok(!JSON.stringify(page).includes('private-fixture-secret'));
    if (count++ === 0) {
      assert.deepEqual((await f.http('runtime/logs', { query: { runId: 'old-run', after: page.nextCursor, limit: '16000' } })).data,
        (await f.http('runtime/logs', { query: { runId: 'old-run', after: page.nextCursor, limit: '16000' } })).data);
    }
    if (!page.hasMore) { assert.equal(page.complete, true); break; }
    after = page.nextCursor;
  } while (count < 10);
  assert.ok(reconstructed.endsWith(original)); assert.ok(reconstructed.includes('[redacted]')); assert.ok(count > 1);
});

test('limit one counts Unicode code points and stale or wrong-session log cursors return conflict', async t => {
  const rows = [{ seq: 20, stream: 'stdout', text: '🚀🙂' }], f = await fixture(t, { rows });
  const first = (await f.http('runtime/logs', { query: { runId: 'old-run', limit: '1' } })).data;
  assert.equal(first.entries[0].text, '🚀'); assert.equal(first.hasMore, true); assert.equal(first.retainedTruncated, true);
  const second = (await f.http('runtime/logs', { query: { runId: 'old-run', after: first.nextCursor, limit: '1' } })).data;
  assert.equal(second.entries[0].text, '🙂'); assert.equal(second.hasMore, false);
  assert.ok(first.nextCursor.length <= 512);
  await assert.rejects(f.http('runtime/logs', { environmentId: 'second', query: { runId: 'other-run', after: first.nextCursor } }), { statusCode: 409 });
  await assert.rejects(f.http('runtime/logs', { query: { runId: 'old-run', after: 'not-valid-cursor' } }), { statusCode: 409 });
  assert.throws(() => comfyRuntimeLogPage({ environmentId: 'first', run: { id: 'old-run', state: 'stopped' },
    entries: [{ seq: 21, stream: 'stdout', text: 'new tail' }], after: first.nextCursor }), { statusCode: 409 });
  assert.throws(() => comfyRuntimeLogPage({ environmentId: 'first', run: { id: 'old-run', state: 'stopped' },
    entries: [{ seq: 20, stream: 'stdout', text: 'changed' }], after: first.nextCursor }), { statusCode: 409 });
});

test('summary mutations share ownership guards and reject unknown presets and all configuration overrides', async t => {
  const f = await fixture(t);
  await assert.rejects(f.http('runtime/start', { method: 'POST', body: {} }), { statusCode: 400 });
  await assert.rejects(f.http('runtime/start', { method: 'POST', body: { presetId: 'missing' } }), { statusCode: 404 });
  await assert.rejects(f.http('runtime/start', { method: 'POST', body: { presetId: 'saved-a', config: {} } }), { statusCode: 400 });
  await assert.rejects(f.http('runtime/start', { method: 'POST', body: { presetId: 'saved-a', environmentId: 'second' } }), { statusCode: 400 });
  assert.equal(f.children.length, 0);
  await assert.rejects(f.http('runtime/stop', { method: 'POST', body: {} }), { statusCode: 400 });
  await assert.rejects(f.http('runtime/restart', { method: 'POST', body: { runId: 'old-run', config: {} } }), { statusCode: 400 });
  const started = (await f.http('runtime/start', { method: 'POST', body: { presetId: 'saved-a' } })).data;
  assert.equal(started.runtime.owned, true); assert.equal(started.runtime.presetId, 'saved-a'); assert.ok(!('history' in started));
  assert.ok(!('command' in started.runtime)); assert.ok(!('logs' in started));
  await assert.rejects(f.http('runtime/stop', { method: 'POST', body: { runId: 'old-run' } }), { statusCode: 409 });
  await assert.rejects(f.http('runtime/restart', { method: 'POST', body: { runId: 'old-run' } }), { statusCode: 409 });
  assert.equal(f.service.activity('first').owned, true); assert.equal(f.children.length, 1);
  const stopped = (await f.http('runtime/stop', { method: 'POST', body: { runId: started.runtime.id } })).data;
  assert.equal(stopped.runtime.state, 'stopped'); assert.equal(stopped.runtime.owned, false);
});

test('restart preserves active configuration and preset provenance and stale requests never stop a newer run', async t => {
  const f = await fixture(t);
  // Browser one-time config and selected-preset edits must survive a bounded restart.
  const first = (await f.http('runtime/start', { method: 'POST', body: { presetId: 'saved-a', config: { memory: 'cpu' } }, query: new URLSearchParams() })).data;
  await f.service.operations.updateLaunchPreset({ environmentId: 'first', action: 'select', id: 'default' });
  const restarted = (await f.http('runtime/restart', { method: 'POST', body: { runId: first.runtime.id } })).data;
  assert.notEqual(restarted.runtime.id, first.runtime.id); assert.equal(restarted.runtime.presetId, 'saved-a');
  assert.equal(restarted.runtime.presetName, 'Saved A'); assert.equal(f.service.modelHubConfig('first').memory, 'cpu');
  for (const action of ['runtime/stop', 'runtime/restart']) await assert.rejects(f.http(action, {
    method: 'POST', body: { runId: first.runtime.id }, query: new URLSearchParams(),
  }), { statusCode: 409 });
  assert.equal(f.children.length, 2); assert.equal(f.service.activity('first').owned, true);
  await f.service.operations.updateLaunchPreset({ environmentId: 'first', action: 'delete', id: 'saved-a' });
  await assert.rejects(f.http('runtime/restart', { method: 'POST', body: { runId: restarted.runtime.id } }), { statusCode: 409 });
  assert.equal(f.service.activity('first').owned, true); assert.equal(f.children.length, 2);
  const state = JSON.parse(await readFile(join(f.dir, 'runtime.json'), 'utf8'));
  assert.equal(state.runs.at(-1).state, 'starting');
});

test('summary read and control contracts reject unknown, duplicate and malformed inputs before owner work', async t => {
  const f = await fixture(t);
  for (const query of [new URLSearchParams('view=summary&view=summary'), new URLSearchParams('view=summary&limit=0'),
    new URLSearchParams('view=summary&limit=16001'), new URLSearchParams('view=summary&limit=1.5'),
    new URLSearchParams('view=summary&after='), new URLSearchParams('view=summary&arbitrary=value'), new URLSearchParams('view=full')])
    await assert.rejects(f.http('runtime/logs', { query }), { statusCode: 400 });
  await assert.rejects(f.http('runtime', { body: { runId: 'old-run' } }), { statusCode: 400 });
  await assert.rejects(f.http('runtime/logs', { method: 'POST' }), { statusCode: 405 });
  await assert.rejects(f.http('launch-options/presets', { method: 'POST', body: { action: 'delete', id: 'saved-a' } }), { statusCode: 405 });
  await assert.rejects(f.service.operations.readRuntimeLogs({ environmentId: 'first', view: 'summary', limit: 16001 }), { statusCode: 400 });
  await assert.rejects(f.service.operations.startRuntime({ environmentId: 'first', view: 'summary', presetId: 'saved-a', config: {} }), { statusCode: 400 });
  const controller = new AbortController(); controller.abort();
  await assert.rejects(f.http('runtime/start', { method: 'POST', body: { presetId: 'saved-a' }, signal: controller.signal }), { statusCode: 499 });
  assert.equal(f.children.length, 0);
});
