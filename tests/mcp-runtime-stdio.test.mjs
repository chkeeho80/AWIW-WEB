import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { createComfyRuntime } from '../backend/comfy-runtime.mjs';
import { parseMcpArgs } from '../mcp/cli.mjs';

const entry = fileURLToPath(new URL('../mcp/stdio.mjs', import.meta.url));
const cwd = fileURLToPath(new URL('../', import.meta.url));
const runtimeTools = ['awiw_runtime_start', 'awiw_runtime_stop', 'awiw_runtime_restart'];
const privateValue = 'runtime-fixture-secret';
const stamp = '2026-10-01T00:00:00.000Z';
const defer = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };

// Use the actual Launcher owner, store and HTTP adapter. Its injected child has
// no PID: no process is spawned and no Windows taskkill can be invoked. A close
// event stands in for the child's confirmed exit after an accepted Stop.
async function fixture(t) {
  const temp = await mkdtemp(join(tmpdir(), 'awiw-mcp-runtime-'));
  const root = join(temp, 'ComfyUI'), dir = join(temp, 'state'), output = join(temp, 'private-output');
  await mkdir(join(root, 'comfy'), { recursive: true }); await mkdir(join(dir, 'runtime-logs'), { recursive: true }); await mkdir(output);
  await writeFile(join(root, 'main.py'), '# This fixture is never executed.');
  await writeFile(join(root, 'comfy', 'cli_args.py'), ['--cpu', '--highvram', '--preview-method', '--output-directory'].map(flag => `parser.add_argument("${flag}")`).join('\n'));
  const portReservation = http.createServer(); await listenForFetch(portReservation);
  const port = portReservation.address().port; await new Promise(resolve => portReservation.close(resolve));
  const env = { id: 'env', name: 'Isolated fixture', root, python: process.execPath, url: `http://127.0.0.1:${port}/` };
  const other = { ...env, id: 'other', name: 'Other fixture' };
  const config = { memory: 'cpu', outputDirectory: output, advancedArguments: '--preview-method auto' };
  const runs = [
    { id: 'old-run', environmentId: env.id, name: env.name, state: 'stopped', config, startedAt: stamp, finishedAt: stamp, logSequence: 4 },
    { id: 'other-run', environmentId: other.id, name: other.name, state: 'stopped', config, logSequence: 1 },
  ];
  await writeFile(join(dir, 'runtime.json'), JSON.stringify({ environments: { env: {
    selectedPresetId: 'default', defaultPresetId: 'cpu-preset',
    presets: [{ id: 'cpu-preset', name: 'CPU work', config, updatedAt: stamp }],
  } }, runs }));
  const entries = [
    { seq: 1, at: stamp, stream: 'stdout', text: '한글 로그 🚀 첫 줄\n' },
    { seq: 2, at: stamp, stream: 'stderr', text: `token=${privateValue} authorization: Bearer ${privateValue}\n` },
    { seq: 3, at: stamp, stream: 'stdout', text: '계속되는 로그 🎵\n'.repeat(3000) },
    { seq: 4, at: stamp, stream: 'stdout', text: '마지막 로그 ✅\n' },
  ];
  for (const run of runs) {
    const rows = run.id === 'old-run' ? entries : [{ seq: 1, at: stamp, stream: 'stdout', text: 'Other environment output' }];
    await writeFile(join(dir, 'runtime-logs', `${run.id}.jsonl`), rows.map(row => JSON.stringify(row)).join('\n') + '\n');
    await writeFile(join(dir, 'runtime-logs', `${run.id}.log`), rows.map(row => row.text).join(''));
  }
  const children = [], spawns = [], requests = [], responses = [], executed = [], accepted = defer(), disconnected = defer();
  const behavior = { holdNextMutation: false, failNextReply: false, holdNextStopCheckpoint: false };
  const stopCheckpointEntered = defer(), releaseStopCheckpoint = defer(), closingChildren = new WeakSet();
  const closeChild = child => {
    if (!child || child.exitCode !== null) return;
    child.stdout.end(); child.stderr.end(); child.exitCode = 0; child.emit('close', 0, '');
  };
  const service = await createComfyRuntime({ dir, getEnv: id => id === env.id ? env : id === other.id ? other : null,
    probeIntervalMs: 3600000, startupTimeoutMs: 3600000,
    stateStoreFs: { async writeFile(...args) {
      if (behavior.holdNextStopCheckpoint && JSON.parse(String(args[1])).runs.some(run => run.environmentId === env.id && run.state === 'stopping' && run.stopRequested)) {
        behavior.holdNextStopCheckpoint = false; stopCheckpointEntered.resolve(); await releaseStopCheckpoint.promise;
      }
      return writeFile(...args);
    } },
    onActivity(event) {
      // A fake close acknowledges the owner's committed Stop intent. Scheduling
      // it at HTTP arrival could exit during Restart validation on a slow disk.
      if (event.kind !== 'comfy-runtime' || event.data.environmentId !== env.id || event.data.state !== 'stopping' || event.data.stopRequested !== true) return;
      const child = children.at(-1);
      if (!child || child.exitCode !== null || closingChildren.has(child)) return;
      closingChildren.add(child); setImmediate(() => closeChild(child));
    },
    spawnProcess(...args) {
      const child = new EventEmitter(); child.stdout = new PassThrough(); child.stderr = new PassThrough();
      child.pid = undefined; child.exitCode = null; child.signalCode = null;
      children.push(child); spawns.push(args); return child;
    },
  });
  const server = http.createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    const url = new URL(req.url, 'http://127.0.0.1'), body = raw ? JSON.parse(raw) : undefined;
    requests.push({ path: url.pathname, query: Object.fromEntries(url.searchParams), body, method: req.method,
      marker: req.headers['x-awiw-request'], contentType: req.headers['content-type'] });
    const controller = new AbortController();
    res.once('close', () => { if (!res.writableEnded) { controller.abort(); disconnected.resolve(); } });
    const json = (value, status = 200) => {
      responses.push({ path: url.pathname, status });
      // The client cancels private error bodies. Keep consecutive rejection
      // cases independent of a pooled socket whose body was just cancelled.
      res.writeHead(status, { 'content-type': 'application/json', ...(status >= 400 ? { connection: 'close' } : {}) });
      res.end(JSON.stringify(value));
    };
    try {
      const result = await service.handle({ method: req.method, path: url.pathname, query: url.searchParams, body, signal: controller.signal });
      if (!result) return json({ error: privateValue }, 404);
      if (req.method === 'POST' && /\/runtime\/(?:start|stop|restart)$/.test(url.pathname)) {
        executed.push({ path: url.pathname, data: result.data });
        if (behavior.holdNextMutation) { behavior.holdNextMutation = false; accepted.resolve(); return; }
        if (behavior.failNextReply) { behavior.failNextReply = false; return json({ error: privateValue }, 502); }
      }
      json(result.data, result.status ?? 200);
    } catch (error) { json({ error: { message: error.message, secret: privateValue } }, error.statusCode ?? 500); }
  });
  await listenForFetch(server);
  t.after(async () => {
    releaseStopCheckpoint.resolve();
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    const closing = service.close(); setImmediate(() => children.forEach(closeChild)); await closing;
    const child = relative(tmpdir(), temp); assert.ok(child && !child.startsWith('..') && !isAbsolute(child));
    await rm(temp, { recursive: true, force: true });
  });
  return { url: `http://127.0.0.1:${server.address().port}`, service, requests, responses, children, spawns, executed, behavior, accepted, disconnected,
    stopCheckpointEntered, releaseStopCheckpoint, config, root, output };
}

async function connect(t, url, flags = [], mode = 'legacy') {
  const client = new Client({ name: 'awiw-runtime-protocol-fixture', version: '1' }, { versionNegotiation: { mode } });
  const errors = []; client.onerror = error => errors.push(error);
  const transport = new StdioClientTransport({ command: process.execPath,
    args: [entry, '--url', url, '--timeout-ms', '10000', ...flags], cwd, stderr: 'pipe' });
  let stderr = ''; transport.stderr.on('data', chunk => { stderr += chunk; });
  t.after(async () => client.close()); await client.connect(transport);
  const call = (name, args = {}, options) => client.callTool({ name: 'awiw_' + name, arguments: args }, options);
  const data = async (name, args) => { const result = await call(name, args); assert.notEqual(result.isError, true, JSON.stringify(result)); return result.structuredContent.data; };
  return { client, call, data, errors, stderr: () => stderr };
}

test('runtime control CLI scope is explicit and rejects duplicate, valued or help-combined flags', () => {
  assert.deepEqual(parseMcpArgs(['--allow-runtime-control']), { allowRuntimeControl: true });
  assert.deepEqual(parseMcpArgs(['--allow-task-control', '--allow-runtime-control']), { allowTaskControl: true, allowRuntimeControl: true });
  for (const args of [['--allow-runtime-control', 'false'], ['--allow-runtime-control=true'],
    ['--allow-runtime-control', '--allow-runtime-control'], ['--help', '--allow-runtime-control']]) assert.throws(() => parseMcpArgs(args));
});

for (const flags of [[], ['--allow-workflow-write', '--allow-execution', '--allow-task-control']]) {
  test(`runtime controls stay absent without their scope: ${flags.join(' ') || 'read-only'}`, { timeout: 20000 }, async t => {
    const f = await fixture(t), { client, call } = await connect(t, f.url, flags);
    const catalog = (await client.listTools()).tools, names = catalog.map(tool => tool.name);
    assert.equal(catalog.length, flags.length ? 87 : 81);
    assert.ok(names.includes('awiw_runtime_presets_list')); assert.ok(names.includes('awiw_runtime_log_read'));
    assert.equal(f.requests.length, 0, 'discovery does not inspect or launch an environment');
    for (const [name, args] of [['runtime_start', { environmentId: 'env', presetId: 'cpu-preset' }],
      ['runtime_stop', { environmentId: 'env', runId: 'old-run' }], ['runtime_restart', { environmentId: 'env', runId: 'old-run' }]]) {
      assert.equal(names.includes('awiw_' + name), false);
      await call(name, args).then(result => assert.equal(result.isError, true), error => assert.match(error.message, /tool|found|available/i));
    }
    assert.deepEqual(f.spawns, []); assert.equal(f.requests.length, 0, 'other scopes never grant runtime control');
  });
}

test('mock process close waits for the owner Stop checkpoint even when persistence is held', { timeout: 10000 }, async t => {
  const f = await fixture(t), started = await f.service.operations.startRuntime({ environmentId: 'env', presetId: 'cpu-preset', view: 'summary' });
  f.behavior.holdNextStopCheckpoint = true;
  const stopping = f.service.operations.stopRuntime({ environmentId: 'env', runId: started.runtime.id, view: 'summary' });
  await f.stopCheckpointEntered.promise;
  assert.equal(f.children[0].exitCode, null, 'A held checkpoint does not independently cause the fake child to exit.');
  assert.equal(f.children[0].listenerCount('close'), 1);
  f.releaseStopCheckpoint.resolve(); const stopped = await stopping;
  assert.equal(stopped.runtime.state, 'stopped'); assert.equal(stopped.runtime.owned, false);
  const logs = await f.service.operations.readRuntimeLogs({ environmentId: 'env', runId: started.runtime.id, view: 'summary' });
  assert.equal(logs.entries.some(row => row.text === 'ComfyUI stopped.'), true);
  assert.equal(logs.entries.some(row => row.text.includes('exited before it was stopped')), false);
});

for (const [era, mode] of [['legacy', 'legacy'], ['modern', { pin: '2026-07-28' }]]) {
  test(`runtime scope uses saved presets and current ownership through ${era} stdio SDK`, { timeout: 30000 }, async t => {
    const f = await fixture(t), { client, call, data, errors, stderr } = await connect(t, f.url, ['--allow-runtime-control'], mode);
    assert.equal(client.getProtocolEra(), era);
    const catalog = (await client.listTools()).tools, names = catalog.map(tool => tool.name);
    assert.equal(catalog.length, 84);
    for (const name of runtimeTools) {
      const tool = catalog.find(item => item.name === name); assert.ok(tool);
      assert.equal(tool.inputSchema.additionalProperties, false); assert.equal(tool.annotations.readOnlyHint, false);
      assert.equal(tool.annotations.idempotentHint, false);
    }
    for (const name of ['awiw_workflow_submit', 'awiw_saved_workflow_save', 'awiw_task_control']) assert.equal(names.includes(name), false);
    assert.equal(f.requests.length, 0);
    const presets = await data('runtime_presets_list', { environmentId: 'env' });
    assert.equal(presets.selectedPresetId, 'default'); assert.equal(presets.defaultPresetId, 'cpu-preset');
    assert.deepEqual(presets.presets.map(({ id, name, builtin, selected, default: isDefault }) => ({ id, name, builtin, selected, default: isDefault })), [
      { id: 'default', name: 'ComfyUI defaults', builtin: true, selected: true, default: false },
      { id: 'cpu-preset', name: 'CPU work', builtin: false, selected: false, default: true },
    ]);
    assert.doesNotMatch(JSON.stringify(presets), /config|command|capabilities|modelPaths|private-output|ComfyUI.*main\.py/);
    const started = await data('runtime_start', { environmentId: 'env', presetId: 'cpu-preset' });
    assert.equal(started.runtime.state, 'starting'); assert.equal(started.runtime.owned, true);
    assert.equal(started.runtime.presetId, 'cpu-preset'); assert.equal(started.runtime.presetName, 'CPU work');
    const firstId = started.runtime.id;
    assert.ok(firstId); assert.equal(f.spawns.length, 1); assert.ok(f.spawns[0][1].includes('--cpu'));
    assert.ok(f.spawns[0][1].includes(f.output), 'the owner applies the stored preset, not request-provided settings');
    f.children[0].stdout.write('실행 중 출력 🚀\n');
    f.children[0].stderr.write(`token=${privateValue}\n`);
    const current = await data('runtime_read', { environmentId: 'env' });
    assert.equal(current.runtime.id, firstId); assert.equal(current.runtime.owned, true);
    assert.doesNotMatch(JSON.stringify([started, current]), /"config"|"command"|"logs"|private-output|runtime-fixture-secret/);
    const activeLogs = await data('runtime_log_read', { environmentId: 'env', runId: firstId });
    assert.equal(activeLogs.runId, firstId);
    assert.ok(activeLogs.entries.some(row => row.text.includes('실행 중 출력 🚀')));
    assert.doesNotMatch(JSON.stringify(activeLogs), /runtime-fixture-secret/);
    const restarted = await data('runtime_restart', { environmentId: 'env', runId: firstId });
    assert.notEqual(restarted.runtime.id, firstId); assert.equal(restarted.runtime.owned, true);
    assert.equal(restarted.runtime.presetId, 'cpu-preset'); assert.equal(restarted.runtime.presetName, 'CPU work');
    assert.equal(f.spawns.length, 2); assert.deepEqual(f.spawns[1][1], f.spawns[0][1], 'restart keeps the active config and preset provenance');
    const secondId = restarted.runtime.id, before = f.spawns.length;
    const stale = await call('runtime_stop', { environmentId: 'env', runId: firstId });
    assert.equal(stale.isError, true); assert.equal(stale.structuredContent.error.status, 409);
    assert.equal((await data('runtime_read', { environmentId: 'env' })).runtime.id, secondId);
    assert.equal(f.spawns.length, before, 'stale control never affects the replacement process');
    const stopped = await data('runtime_stop', { environmentId: 'env', runId: secondId });
    assert.equal(stopped.runtime.id, secondId); assert.equal(stopped.runtime.owned, false); assert.equal(stopped.runtime.state, 'stopped');
    const repeated = await call('runtime_stop', { environmentId: 'env', runId: secondId });
    assert.equal(repeated.isError, true); assert.equal(repeated.structuredContent.error.status, 409);
    assert.equal((await data('runtime_log_read', { environmentId: 'env', runId: firstId })).entries.some(row => row.text.includes('ComfyUI stopped.')), true);
    const mutations = f.requests.filter(request => request.method === 'POST');
    assert.deepEqual(mutations.map(({ path, body }) => ({ path, body })), [
      { path: '/api/comfy/environments/env/runtime/start', body: { presetId: 'cpu-preset' } },
      { path: '/api/comfy/environments/env/runtime/restart', body: { runId: firstId } },
      { path: '/api/comfy/environments/env/runtime/stop', body: { runId: firstId } },
      { path: '/api/comfy/environments/env/runtime/stop', body: { runId: secondId } },
      { path: '/api/comfy/environments/env/runtime/stop', body: { runId: secondId } },
    ]);
    assert.ok(f.requests.every(request => request.marker === '1' && request.query.view === 'summary'));
    assert.ok(mutations.every(request => request.contentType === 'application/json'));
    assert.equal(f.requests.some(request => /presets$|preview$|model-paths$|import-script$|log-file$/.test(request.path)), false);
    assert.deepEqual(errors, []); assert.equal(stderr(), '');
  });
}

test('runtime log pages preserve Unicode, scrub credentials and bind cursors to their retained session', { timeout: 30000 }, async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url);
  const input = { environmentId: 'env', runId: 'old-run', limit: 25 };
  const first = await data('runtime_log_read', input), repeated = await data('runtime_log_read', input);
  assert.deepEqual(repeated, first, 'reading a log does not consume the cursor');
  assert.equal(first.environmentId, 'env'); assert.equal(first.runId, 'old-run'); assert.equal(first.hasMore, true);
  assert.equal(first.complete, false); assert.equal(first.retainedTruncated, false);
  assert.ok(first.nextCursor && first.nextCursor.length <= 512);
  let page = first, text = first.entries.map(row => row.text).join(''), pages = 1;
  while (page.hasMore) {
    const previous = page.nextCursor;
    page = await data('runtime_log_read', { environmentId: 'env', runId: 'old-run', after: previous, limit: 16000 });
    assert.deepEqual(await data('runtime_log_read', { environmentId: 'env', runId: 'old-run', after: previous, limit: 16000 }), page);
    const part = page.entries.map(row => row.text).join(''); assert.ok(Array.from(part).length <= 16000);
    assert.doesNotMatch(part, /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/);
    text += part; assert.ok(++pages < 10, 'oversized entries advance rather than repeating or dropping their remainder');
  }
  assert.equal(page.complete, true); assert.match(text, /한글 로그 🚀 첫 줄/); assert.match(text, /마지막 로그 ✅/);
  assert.equal((text.match(/계속되는 로그 🎵/g) ?? []).length, 3000);
  assert.doesNotMatch(text, /runtime-fixture-secret|\ufffd/);
  const wrongSession = await call('runtime_log_read', { environmentId: 'other', runId: 'other-run', after: first.nextCursor });
  assert.equal(wrongSession.isError, true); assert.equal(wrongSession.structuredContent.error.status, 409);
  const foreign = await call('runtime_log_read', { environmentId: 'env', runId: 'other-run' });
  assert.equal(foreign.isError, true); assert.equal(foreign.structuredContent.error.status, 404);
  assert.equal(f.spawns.length, 0); assert.ok(f.requests.every(request => request.method === 'GET' && request.query.view === 'summary'));
});

test('runtime tool inputs cannot inject configuration, launch scripts, force or a different control target', { timeout: 30000 }, async t => {
  const f = await fixture(t), { client, call } = await connect(t, f.url, ['--allow-runtime-control', '--allow-workflow-write', '--allow-execution', '--allow-task-control']);
  assert.equal((await client.listTools()).tools.length, 90);
  for (const [name, args] of [
    ['runtime_start', { environmentId: 'env' }],
    ['runtime_start', { environmentId: 'env', presetId: 'cpu-preset', config: { memory: 'high_vram' } }],
    ['runtime_start', { environmentId: 'env', presetId: 'cpu-preset', command: 'other.exe' }],
    ['runtime_start', { environmentId: 'env', presetId: 'cpu-preset', script: 'run.cmd' }],
    ['runtime_stop', { environmentId: 'env' }],
    ['runtime_stop', { environmentId: 'env', runId: 'old-run', force: true }],
    ['runtime_restart', { environmentId: 'env', runId: 'old-run', presetId: 'cpu-preset' }],
    ['runtime_restart', { environmentId: 'env', runId: 'old-run', config: {} }],
    ['runtime_log_read', { environmentId: 'env', limit: 16001 }],
    ['runtime_log_read', { environmentId: 'env', limit: 0 }],
    ['runtime_log_read', { environmentId: 'env', limit: 1.5 }],
    ['runtime_log_read', { environmentId: 'env', path: f.root }],
    ['runtime_log_read', { environmentId: 'env', after: 'x'.repeat(513) }],
    ['runtime_presets_list', { environmentId: 'env', config: true }],
  ]) {
    const before = f.requests.length;
    await call(name, args).then(result => assert.equal(result.isError, true), error => assert.match(error.message, /argument|validation|input|schema/i));
    assert.equal(f.requests.length, before, 'invalid arguments fail before HTTP');
  }
  for (const [name, args, status] of [
    ['runtime_start', { environmentId: 'env', presetId: 'missing-preset' }, 404],
    ['runtime_stop', { environmentId: 'env', runId: 'old-run' }, 409],
    ['runtime_restart', { environmentId: 'env', runId: 'old-run' }, 409],
    ['runtime_start', { environmentId: 'missing', presetId: 'cpu-preset' }, 404],
  ]) {
    const result = await call(name, args); assert.equal(result.isError, true); assert.equal(result.structuredContent.error.status, status,
      `${name} for ${args.environmentId}: fixture replies ${JSON.stringify(f.responses)}, received requests ${f.requests.length}`);
    assert.doesNotMatch(JSON.stringify(result), /runtime-fixture-secret|private-output/);
  }
  assert.equal(f.requests.length, 4); assert.deepEqual(f.responses.map(row => row.status), [404, 409, 409, 404]);
  assert.deepEqual(f.spawns, []); assert.deepEqual(f.executed, []);
});

test('an uncertain runtime reply recovers through a status read without automatically repeating a launch', { timeout: 20000 }, async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url, ['--allow-runtime-control']);
  f.behavior.failNextReply = true;
  const result = await call('runtime_start', { environmentId: 'env', presetId: 'cpu-preset' });
  assert.equal(result.isError, true); assert.equal(result.structuredContent.error.status, 502);
  assert.match(result.structuredContent.error.message, /runtime_read/); assert.match(result.structuredContent.error.message, /unknown|repeat/i);
  assert.doesNotMatch(JSON.stringify(result), /runtime-fixture-secret/);
  const current = await data('runtime_read', { environmentId: 'env' });
  assert.equal(current.runtime.owned, true); assert.equal(current.runtime.id, f.executed[0].data.runtime.id);
  assert.equal(f.spawns.length, 1); assert.equal(f.requests.filter(request => request.path.endsWith('/runtime/start')).length, 1);
  await data('runtime_stop', { environmentId: 'env', runId: current.runtime.id });
});

test('canceling a runtime MCP wait leaves the admitted launch owned and recoverable', { timeout: 20000 }, async t => {
  const f = await fixture(t), { call, data, errors } = await connect(t, f.url, ['--allow-runtime-control']);
  f.behavior.holdNextMutation = true;
  const controller = new AbortController();
  const pending = call('runtime_start', { environmentId: 'env', presetId: 'cpu-preset' }, { signal: controller.signal });
  const rejection = assert.rejects(pending, /stop waiting/);
  await f.accepted.promise; controller.abort('stop waiting'); await rejection; await f.disconnected.promise;
  const current = await data('runtime_read', { environmentId: 'env' });
  assert.equal(current.runtime.owned, true); assert.equal(f.spawns.length, 1);
  assert.equal(f.requests.some(request => /runtime\/(?:stop|restart)$/.test(request.path)), false, 'transport cancellation never kills the admitted process');
  await data('runtime_stop', { environmentId: 'env', runId: current.runtime.id }); assert.deepEqual(errors, []);
});
