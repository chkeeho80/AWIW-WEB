import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { EventEmitter } from 'node:events';
import { mkdtemp, mkdir, writeFile, readFile, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { createComfyTerminal } from '../backend/comfy-terminal.mjs';
import { MCP_SCOPE_FLAGS } from '../mcp/scopes.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';

const entry = fileURLToPath(new URL('../mcp/stdio.mjs', import.meta.url)), cwd = fileURLToPath(new URL('../', import.meta.url));
const environmentId = 'console-environment', sessionId = 'recorded-session', commandId = 'saved-command';
const privateValue = 'console-protocol-private-credential', stamp = '2026-10-02T00:00:00.000Z';
const contentSecrets = /console-protocol-private-credential|output-secret|history-secret|saved-secret|provider-private-value/;
const publicOnly = value => assert.doesNotMatch(JSON.stringify(value), contentSecrets);
const assertError = (reply, status) => { assert.equal(reply.isError, true); if (status !== undefined) assert.equal(reply.structuredContent.error.status, status); publicOnly(reply); };

async function fixture(t) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'awiw-console-protocol-'))), root = join(base, 'ComfyUI'), dir = join(base, 'data');
  await mkdir(root); await mkdir(dir); await writeFile(join(root, 'main.py'), 'raise RuntimeError("never execute ComfyUI")\n');
  const file = join(dir, 'terminal.json'), requests = [], shells = [], writes = [];
  const environments = [{ id: environmentId, root, python: process.execPath, token: privateValue, name: 'Fixture environment', url: 'http://127.0.0.1:8188/' },
    { id: 'other-environment', root, python: process.execPath, token: privateValue, name: 'Other environment', url: 'http://127.0.0.1:8189/' }];
  const rawOutput = `🌿A token=output-secret\n${privateValue}\nC:/private/diagnostic.log\nfinished`;
  await writeFile(file, JSON.stringify({ sessions: [
    { id: sessionId, environmentId, title: `Finished ${privateValue} C:/private/ComfyUI`, status: 'ended', createdAt: stamp, endedAt: stamp,
      root, python: process.execPath, output: rawOutput, history: ['echo --token "history-secret"', `echo ${privateValue}`], error: 'provider-private-value' },
    { id: 'long-session', environmentId, title: 'Truncated transcript', status: 'ended', createdAt: stamp, endedAt: stamp,
      output: 'x'.repeat(140000), outputTruncated: true, history: [] },
    { id: 'removed-session', environmentId, title: 'Removed transcript', status: 'ended', createdAt: stamp, endedAt: stamp,
      removedAt: stamp, output: 'retained removed output', history: [] },
    { id: 'long-history-session', environmentId, title: 'Long Unicode command history', status: 'ended', createdAt: stamp, endedAt: stamp,
      removedAt: stamp, output: 'retained history', history: Array.from({ length: 100 }, () => '한'.repeat(8192)) },
    { id: 'other-session', environmentId: 'other-environment', title: 'Other private session', status: 'ended', createdAt: stamp,
      endedAt: stamp, output: 'other private output', history: [] },
  ], savedCommands: [
    { id: commandId, environmentId, name: `Saved ${privateValue} C:/private/command`, command: 'echo --token saved-secret' },
    { id: 'other-command', environmentId: 'other-environment', name: 'Other command', command: 'echo other-private-output' },
  ] }));
  let service, dropped = null;
  const spawnShell = ({ cwd: shellCwd, env }) => {
    const child = new EventEmitter(); child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); child.stdin = new EventEmitter();
    child.stdin.destroyed = false; child.exitCode = null; child.signalCode = null; child.killed = false; child.pid = -1;
    let screen = '';
    child.stdin.write = value => {
      writes.push(String(value));
      assert.match(String(value), /^exit\r?\n$/i, 'Only a cooperative mock-shell exit may be written.');
      child.exitCode = 0; queueMicrotask(() => child.emit('close', 0, null));
    };
    child.notice = text => { screen += String(text); child.emit('snapshot', screen, false); };
    child.interrupt = () => assert.fail('MCP record tools must not interrupt a shell.');
    shells.push(child);
    setImmediate(() => process.platform === 'win32' ? child.emit('prompt', shellCwd)
      : child.stdout.emit('data', Buffer.from(env.PS1.replace('$(pwd)', shellCwd))));
    return child;
  };
  const open = async () => service = await createComfyTerminal({ dir, getEnv: id => {
    const environment = environments.find(row => row.id === id);
    if (!environment) throw Object.assign(new Error('provider-private-value'), { statusCode: 404 }); return environment;
  }, spawnShell });
  await open();
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1'); let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : {};
    requests.push({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), body });
    const send = (value, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json',
      ...(status >= 400 ? { Connection: 'close' } : {}) }); res.end(JSON.stringify(value)); };
    try {
      const reply = await service.handle({ method: req.method, path: url.pathname, query: url.searchParams, body });
      if (!reply) return send({ error: 'provider-private-value' }, 404);
      if (dropped && url.pathname.endsWith(dropped)) { dropped = null; res.destroy(); return; }
      send({ ...reply.data, path: base, token: privateValue, pid: 1234, raw: 'provider-private-value' });
    } catch (error) { send({ error: { message: 'provider-private-value', path: base, token: privateValue } }, error.statusCode ?? 500); }
  });
  await listenForFetch(server);
  t.after(async () => {
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await service.close();
    const child = relative(await realpath(tmpdir()), await realpath(base));
    assert.ok(child && !child.startsWith('..') && !isAbsolute(child)); await rm(base, { recursive: true, force: true });
  });
  return { base, requests, shells, writes, file, rawOutput, url: `http://127.0.0.1:${server.address().port}`,
    service: () => service, dropNext(suffix) { dropped = suffix; }, changeEnvironment() { environments[0].name = 'Changed environment'; },
    async restart() { await service.close(); await open(); }, async stored() { return JSON.parse(await readFile(file, 'utf8')); } };
}

async function connect(t, url, mode = 'legacy', flags = ['--allow-console-records']) {
  const client = new Client({ name: 'awiw-console-protocol-test', version: '1' }, { versionNegotiation: { mode } });
  const transport = new StdioClientTransport({ command: process.execPath, args: [entry, '--url', url, ...flags], cwd, stderr: 'pipe' });
  let stderr = ''; transport.stderr.on('data', chunk => { stderr += String(chunk); });
  t.after(async () => { await client.close(); assert.equal(stderr, ''); }); await client.connect(transport);
  const call = (suffix, args = { environmentId }) => client.callTool({ name: 'awiw_comfy_console_' + suffix, arguments: args });
  const data = async (suffix, args) => { const reply = await call(suffix, args); assert.notEqual(reply.isError, true, JSON.stringify(reply));
    publicOnly(reply); return reply.structuredContent.data; };
  return { client, call, data };
}

for (const [era, mode] of [['legacy', 'legacy'], ['modern', { pin: '2026-07-28' }]])
  test(`official ${era} SDK reads genuine console records and persists revision-bound remove/restore without a shell`, async t => {
    const f = await fixture(t), { client, call, data } = await connect(t, f.url, mode);
    assert.equal(client.getProtocolEra(), era); assert.equal(client.getServerVersion().version, '0.23.0');
    assert.equal((await client.listTools()).tools.length, 84); assert.equal(f.requests.length, 0);
    const sessions = await data('sessions_list'); assert.equal(sessions.total, 2); assert.equal(sessions.includeRemoved, false);
    const metadata = await data('session_get', { environmentId, sessionId });
    assert.equal(metadata.hasError, true); assert.match(metadata.title, /\[redacted\]/); assert.match(metadata.title, /\[path\]/);
    assert.equal(Object.hasOwn(metadata, 'output'), false); assert.equal(Object.hasOwn(metadata, 'history'), false);
    const first = await data('output_read', { environmentId, sessionId, limit: 3 });
    assert.equal(first.text, '🌿A'); assert.equal(first.hasMore, true); assert.equal(first.complete, true);
    let transcript = first.text, page = first;
    while (page.hasMore) {
      page = await data('output_read', { environmentId, sessionId, offset: page.nextOffset, revision: first.revision, limit: 7 }); transcript += page.text;
    }
    assert.match(transcript, /token=\[redacted\]/); assert.match(transcript, /C:\/private\/diagnostic\.log/);
    assert.match(transcript, /finished$/); assertError(await call('output_read', { environmentId, sessionId, offset: 1, revision: first.revision }), 400);
    assertError(await call('output_read', { environmentId, sessionId, limit: 1 }), 400);
    const history = await data('history_read', { environmentId, sessionId, limit: 1 });
    assert.equal(history.hasMore, true); assert.match(history.entries[0].text, /\[redacted\]/);
    const continuedHistory = await data('history_read', { environmentId, sessionId, offset: 1, revision: history.revision, limit: 1 });
    assert.match(continuedHistory.entries[0].text, /\[redacted\]/);
    const commands = await data('saved_commands_list'); assert.equal(commands.total, 1); assert.equal(Object.hasOwn(commands.commands[0], 'command'), false);
    const command = await data('saved_command_get', { environmentId, commandId }); assert.match(command.command, /--token \[redacted\]/);
    assertError(await call('session_get', { environmentId: 'other-environment', sessionId }), 404);
    assertError(await call('saved_command_get', { environmentId: 'other-environment', commandId }), 404);
    const removed = await data('session_remove', { environmentId, sessionId, expectedRevision: metadata.revision }); assert.equal(removed.removed, true);
    assert.equal((await data('sessions_list')).total, 1); assert.equal((await data('sessions_list', { environmentId, includeRemoved: true })).total, 4);
    assertError(await call('session_remove', { environmentId, sessionId, expectedRevision: metadata.revision }), 409);
    await f.restart(); const persisted = await data('session_get', { environmentId, sessionId }); assert.equal(persisted.removed, true);
    const restored = await data('session_restore', { environmentId, sessionId, expectedRevision: persisted.revision }); assert.equal(restored.removed, false);
    await f.restart(); assert.equal((await data('session_get', { environmentId, sessionId })).removed, false);
    const stored = await f.stored(); assert.equal(stored.sessions.find(row => row.id === sessionId).output, f.rawOutput);
    assert.deepEqual(stored.sessions.find(row => row.id === sessionId).history, ['echo --token "history-secret"', `echo ${privateValue}`]);
    await data('saved_command_remove', { environmentId, commandId, expectedRevision: command.revision });
    assertError(await call('saved_command_get', { environmentId, commandId }), 404);
    await f.restart(); assert.equal((await data('saved_commands_list')).total, 0);
    assert.equal((await f.stored()).savedCommands.length, 1); assert.equal(f.shells.length, 0); assert.equal(f.writes.length, 0);
  });

test('official SDK scope discovery separates console records from every process and execution grant', async t => {
  const f = await fixture(t), defaults = await connect(t, f.url, 'legacy', []);
  const names = (await defaults.client.listTools()).tools.map(tool => tool.name);
  assert.equal(names.length, 81); assert.ok(names.includes('awiw_comfy_console_output_read')); assert.equal(names.includes('awiw_comfy_console_session_remove'), false);
  const other = await connect(t, f.url, 'legacy', Object.keys(MCP_SCOPE_FLAGS).filter(flag => flag !== '--allow-console-records'));
  const otherNames = (await other.client.listTools()).tools.map(tool => tool.name);
  assert.equal(otherNames.length, 152); assert.equal(otherNames.includes('awiw_comfy_console_saved_command_remove'), false);
  const all = await connect(t, f.url, 'legacy', Object.keys(MCP_SCOPE_FLAGS)); assert.equal((await all.client.listTools()).tools.length, 155);
  assert.equal(f.requests.length, 0); assert.equal(f.shells.length, 0); assert.equal(f.writes.length, 0);
});

test('official SDK rejects arbitrary execution, invalid identities, revisions and unpinned continuation before HTTP', async t => {
  const f = await fixture(t), { call } = await connect(t, f.url), revision = 'a'.repeat(64);
  for (const [suffix, input] of [['sessions_list', { environmentId, command: 'echo no' }], ['session_get', { environmentId, sessionId: '../record' }],
    ['output_read', { environmentId, sessionId, offset: 1 }], ['history_read', { environmentId, sessionId, limit: 101 }],
    ['saved_commands_list', { environmentId, path: f.base }], ['saved_command_get', { environmentId, commandId, action: 'run' }],
    ['session_remove', { environmentId, sessionId, expectedRevision: revision.toUpperCase() }],
    ['session_restore', { environmentId, sessionId, expectedRevision: revision, command: 'echo no' }],
    ['saved_command_remove', { environmentId, commandId, expectedRevision: revision + '\n' }]]) assertError(await call(suffix, input));
  assert.equal(f.requests.length, 0); assert.equal(f.shells.length, 0); assert.equal(f.writes.length, 0);
});

test('revision drift invalidates pinned console pages and stale record edits while ended truncated output remains explicit', async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url);
  const first = await data('sessions_list', { environmentId, limit: 1 }), metadata = await data('session_get', { environmentId, sessionId });
  const output = await data('output_read', { environmentId, sessionId, limit: 3 });
  const truncated = await data('output_read', { environmentId, sessionId: 'long-session', limit: 16 });
  assert.equal(truncated.totalLength, 131072); assert.equal(truncated.retainedTruncated, true);
  assert.equal(truncated.hasMore, true); assert.equal(truncated.complete, true);
  f.changeEnvironment();
  assertError(await call('sessions_list', { environmentId, offset: 1, revision: first.revision, limit: 1 }), 409);
  assertError(await call('output_read', { environmentId, sessionId, offset: output.nextOffset, revision: output.revision }), 409);
  assertError(await call('session_remove', { environmentId, sessionId, expectedRevision: metadata.revision }), 409);
  const current = await data('session_get', { environmentId, sessionId }); assert.notEqual(current.revision, metadata.revision); assert.equal(current.removed, false);
  assert.equal(f.shells.length, 0);
});

test('an active mock shell has incomplete output and cannot be removed by record tools', async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url);
  const opened = await f.service().operations.createSession(environmentId, { title: 'Mock shell; no command execution' });
  const activeId = opened.session.id, metadata = await data('session_get', { environmentId, sessionId: activeId });
  assert.equal(metadata.status, 'ready'); assert.equal(metadata.canRemove, false);
  const output = await data('output_read', { environmentId, sessionId: activeId }); assert.equal(output.hasMore, false); assert.equal(output.complete, false);
  assertError(await call('session_remove', { environmentId, sessionId: activeId, expectedRevision: metadata.revision }), 409);
  assert.equal(f.shells.length, 1); assert.equal(f.writes.length, 0); assert.equal(f.service().isActive(environmentId), true);
});

test('a lost accepted removal reply recovers through exact metadata and persisted history without an automatic retry', async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url);
  const current = await data('session_get', { environmentId, sessionId });
  f.dropNext('/remove'); const lost = await call('session_remove', { environmentId, sessionId, expectedRevision: current.revision });
  assertError(lost); assert.match(lost.structuredContent.error.message, /session_get/);
  await f.restart(); const accepted = await data('session_get', { environmentId, sessionId }); assert.equal(accepted.removed, true);
  const retained = await data('output_read', { environmentId, sessionId }); assert.match(retained.text, /finished$/);
  assert.equal(f.requests.filter(row => row.path.endsWith('/remove')).length, 1); assert.equal(f.shells.length, 0);
});

test('long Unicode history uses twenty-entry pages within the MCP byte budget without losing retained commands', async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url);
  const input = { environmentId, sessionId: 'long-history-session' };
  const first = await call('history_read', input); assert.notEqual(first.isError, true, JSON.stringify(first));
  publicOnly(first); assert.ok(Buffer.byteLength(JSON.stringify(first.structuredContent)) <= 512000);
  const page = first.structuredContent.data; assert.equal(page.limit, 20); assert.equal(page.total, 100); assert.equal(page.entries.length, 20);
  assert.ok(page.entries.every(entry => entry.text === '한'.repeat(8192) && entry.textTruncated === false));
  const exact = await data('history_read', { ...input, limit: 20 });
  assert.ok(Buffer.byteLength(JSON.stringify({ data: exact })) <= 512000);
  const final = await data('history_read', { ...input, offset: 80, revision: page.revision, limit: 20 });
  assert.equal(final.entries.length, 20); assert.equal(final.entries[0].index, 80); assert.equal(final.hasMore, false);
  const before = f.requests.length; assertError(await call('history_read', { ...input, limit: 21 }));
  assert.equal(f.requests.length, before); assert.equal(f.shells.length, 0);
});
