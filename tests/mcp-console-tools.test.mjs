import test from 'node:test';
import assert from 'node:assert/strict';
import * as z from 'zod/v4';
import { createConsoleRecordTools } from '../mcp/console-tools.mjs';

const environmentId = 'fixture-environment', sessionId = 'fixture-session', commandId = 'fixture-command';
const revision = 'a'.repeat(64), nextRevision = 'b'.repeat(64), privateValue = 'console-private-token C:/private/ComfyUI';
const reads = ['sessions_list', 'session_get', 'output_read', 'history_read', 'saved_commands_list', 'saved_command_get'];
const writes = ['session_remove', 'session_restore', 'saved_command_remove'], names = [...reads, ...writes];
const prefix = `/api/comfy/environments/${environmentId}/terminal/mcp`;
const inputs = { sessions_list: { environmentId }, session_get: { environmentId, sessionId }, output_read: { environmentId, sessionId },
  history_read: { environmentId, sessionId }, saved_commands_list: { environmentId }, saved_command_get: { environmentId, commandId },
  session_remove: { environmentId, sessionId, expectedRevision: revision }, session_restore: { environmentId, sessionId, expectedRevision: revision },
  saved_command_remove: { environmentId, commandId, expectedRevision: revision } };
const session = patch => ({ environmentId, sessionId, revision, title: 'Recorded session', titleTruncated: false, status: 'ended',
  createdAt: '2026-10-02T00:00:00.000Z', endedAt: '2026-10-02T00:01:00.000Z', removedAt: null, removed: false,
  outputLength: 5, historyCount: 1, retainedTruncated: false, hasError: false, canRemove: true, canRestore: false, ...patch });
const command = patch => ({ environmentId, commandId, revision, name: 'Saved command', nameTruncated: false, commandLength: 10, ...patch });
const page = patch => ({ environmentId, revision, offset: 0, limit: 30, total: 1, hasMore: false, ...patch });
const sessionPage = patch => page({ includeRemoved: false, sessions: [session()], ...patch });
const commandPage = patch => page({ commands: [command()], ...patch });
const output = patch => ({ environmentId, sessionId, revision, offset: 0, nextOffset: 5, limit: 8000, totalLength: 5, text: 'hello',
  hasMore: false, retainedTruncated: false, complete: true, ...patch });
const history = patch => page({ sessionId, limit: 20, entries: [{ index: 0, text: 'echo hello', textTruncated: false }], ...patch });
const find = (tools, suffix) => { const tool = tools.find(tool => tool.name === 'awiw_comfy_console_' + suffix); assert.ok(tool, suffix); return tool; };
const poison = value => Array.isArray(value) ? value.map(poison) : value && typeof value === 'object'
  ? { ...Object.fromEntries(Object.entries(value).map(([key, value]) => [key, poison(value)])), path: privateValue, root: privateValue,
    python: privateValue, pid: 1234, token: privateValue, error: privateValue, raw: { secret: privateValue } } : value;
const publicOnly = value => assert.doesNotMatch(JSON.stringify(value), /console-private-token|"(?:path|root|python|pid|token|error|raw)":/);
const unsupported = error => error.statusCode === 502 && error.message === 'The Comfy console record summary is unsupported.';

test('console record writes require their own literal grant and discovery makes no HTTP requests', () => {
  const http = { request() { assert.fail('Discovery cannot read or mutate records.'); } };
  const defaults = reads.map(name => 'awiw_comfy_console_' + name);
  assert.deepEqual(createConsoleRecordTools(http).map(tool => tool.name), defaults);
  for (const allowConsoleRecords of [false, 'true', 1, null, {}, []])
    assert.deepEqual(createConsoleRecordTools(http, { allowConsoleRecords }).map(tool => tool.name), defaults);
  assert.deepEqual(createConsoleRecordTools(http, { allowExecution: true, allowRuntimeControl: true,
    allowComfyMaintenance: true, allowComfyNodePack: true, allowComfyEnvironments: true }).map(tool => tool.name), defaults);
  const tools = createConsoleRecordTools(http, { allowConsoleRecords: true });
  assert.deepEqual(tools.map(tool => tool.name), names.map(name => 'awiw_comfy_console_' + name));
  for (const suffix of names) assert.deepEqual(find(tools, suffix).annotations, { readOnlyHint: reads.includes(suffix),
    destructiveHint: ['session_remove', 'saved_command_remove'].includes(suffix), idempotentHint: reads.includes(suffix), openWorldHint: false });
  assert.match(find(tools, 'session_restore').description, /does not restart/);
  assert.match(find(tools, 'saved_command_remove').description, /no dedicated restore/);
  assert.match(find(tools, 'output_read').description, /active session can have hasMore=false and complete=false/);
  assert.match(find(tools, 'history_read').description, /Does not execute/);
});

test('strict schemas expose IDs, bounded pagination and CAS revisions without a shell capability', () => {
  const tools = createConsoleRecordTools({}, { allowConsoleRecords: true });
  for (const suffix of names) {
    const schema = z.toJSONSchema(find(tools, suffix).inputSchema);
    assert.equal(schema.type, 'object'); assert.equal(schema.additionalProperties, false);
    assert.doesNotMatch(JSON.stringify(schema), /"(?:path|url|token|command|text|action|shell|root|method|headers|scope)":/);
    if (writes.includes(suffix)) assert.ok(schema.required.includes('expectedRevision'));
  }
  assert.equal(z.toJSONSchema(find(tools, 'output_read').inputSchema).properties.limit.maximum, 16000);
  assert.equal(z.toJSONSchema(find(tools, 'history_read').inputSchema).properties.limit.maximum, 20);
});

test('named operations select fixed safe routes and forward only parsed paging or revision fields', async () => {
  const calls = [], signal = new AbortController().signal;
  const tools = createConsoleRecordTools({ async request(request, options) {
    calls.push({ request, signal: options.signal });
    if (request.path.endsWith('/output')) return output();
    if (request.path.endsWith('/history')) return history();
    if (request.path.endsWith('/sessions')) return sessionPage();
    if (request.path.endsWith('/saved-commands')) return commandPage();
    if (request.path.endsWith('/saved-commands/' + commandId)) return command({ command: 'echo hello', textTruncated: false });
    if (request.path.endsWith('/saved-commands/' + commandId + '/remove')) return { environmentId, commandId, revision: nextRevision, removed: true };
    if (request.path.endsWith('/remove')) return session({ revision: nextRevision, removed: true,
      removedAt: '2026-10-02T00:02:00.000Z', canRemove: false, canRestore: true });
    if (request.path.endsWith('/restore')) return session({ revision: nextRevision });
    return session();
  } }, { allowConsoleRecords: true });
  for (const suffix of names) publicOnly(await find(tools, suffix).execute(inputs[suffix], { signal }));
  assert.deepEqual(calls.map(call => call.request), [
    { path: prefix + '/sessions', query: { offset: 0, limit: 30, includeRemoved: false } }, { path: prefix + '/sessions/' + sessionId },
    { path: prefix + '/sessions/' + sessionId + '/output', query: { offset: 0, limit: 8000 } },
    { path: prefix + '/sessions/' + sessionId + '/history', query: { offset: 0, limit: 20 } },
    { path: prefix + '/saved-commands', query: { offset: 0, limit: 30 } }, { path: prefix + '/saved-commands/' + commandId },
    { method: 'POST', path: prefix + '/sessions/' + sessionId + '/remove', body: { expectedRevision: revision } },
    { method: 'POST', path: prefix + '/sessions/' + sessionId + '/restore', body: { expectedRevision: revision } },
    { method: 'POST', path: prefix + '/saved-commands/' + commandId + '/remove', body: { expectedRevision: revision } },
  ]);
  assert.ok(calls.every(call => call.signal === signal));
});

test('invalid identifiers, unknown fields, unpinned pages and malformed revisions fail before HTTP', async () => {
  let calls = 0;
  const tools = createConsoleRecordTools({ async request() { calls++; return {}; } }, { allowConsoleRecords: true });
  for (const suffix of names) {
    for (const field of Object.keys(inputs[suffix]).filter(key => key.endsWith('Id'))) for (const value of ['', '../record', 'a/b', 'a%2fb',
      'a\\b', 'a\n', 'a\u200b', '\ud800', 'a'.repeat(201), null, 1, undefined])
      await assert.rejects(find(tools, suffix).execute({ ...inputs[suffix], [field]: value }));
    for (const extra of [{ command: 'echo no' }, { text: 'no' }, { action: 'end' }, { path: privateValue }, { token: privateValue },
      { url: 'https://other.example' }, { method: 'POST' }, { headers: {} }, { scope: true }])
      await assert.rejects(find(tools, suffix).execute({ ...inputs[suffix], ...extra }));
  }
  for (const suffix of ['sessions_list', 'output_read', 'history_read', 'saved_commands_list']) {
    await assert.rejects(find(tools, suffix).execute({ ...inputs[suffix], offset: 1 }));
    for (const value of ['', 'A'.repeat(64), 'a'.repeat(63), revision + '\n', null])
      await assert.rejects(find(tools, suffix).execute({ ...inputs[suffix], revision: value }));
    for (const value of [-1, 0.5, '0', null]) await assert.rejects(find(tools, suffix).execute({ ...inputs[suffix], offset: value }));
    for (const value of [0, 1.5, '30', null]) await assert.rejects(find(tools, suffix).execute({ ...inputs[suffix], limit: value }));
  }
  for (const suffix of writes) for (const value of ['', 'A'.repeat(64), revision + '\n', null, undefined])
    await assert.rejects(find(tools, suffix).execute({ ...inputs[suffix], expectedRevision: value }));
  await assert.rejects(find(tools, 'sessions_list').execute({ environmentId, includeRemoved: 'true' }));
  await assert.rejects(find(tools, 'output_read').execute({ environmentId, sessionId, offset: 131073, revision }));
  await assert.rejects(find(tools, 'output_read').execute({ environmentId, sessionId, limit: 16001 }));
  await assert.rejects(find(tools, 'history_read').execute({ environmentId, sessionId, offset: 101, revision }));
  assert.equal(calls, 0);
});

test('whitelisted metadata excludes transcript, histories, commands, raw paths and process errors', async () => {
  let response;
  const tools = createConsoleRecordTools({ async request() { return poison(response); } }, { allowConsoleRecords: true });
  response = sessionPage({ sessions: [{ ...session(), output: privateValue, history: [privateValue] }] });
  assert.deepEqual(await find(tools, 'sessions_list').execute(inputs.sessions_list), sessionPage());
  response = { ...session(), output: privateValue, history: [privateValue], currentCommand: privateValue };
  assert.deepEqual(await find(tools, 'session_get').execute(inputs.session_get), session());
  response = commandPage({ commands: [{ ...command(), command: privateValue }] });
  assert.deepEqual(await find(tools, 'saved_commands_list').execute(inputs.saved_commands_list), commandPage());
  response = output(); assert.deepEqual(await find(tools, 'output_read').execute(inputs.output_read), output());
  response = history(); assert.deepEqual(await find(tools, 'history_read').execute(inputs.history_read), history());
  response = command({ command: 'echo hello', textTruncated: false });
  assert.deepEqual(await find(tools, 'saved_command_get').execute(inputs.saved_command_get), response);
});

test('session identities, labels, lifecycle flags and bounded metadata cannot be broadened', async () => {
  let response;
  const tools = createConsoleRecordTools({ async request() { return response; } }, { allowConsoleRecords: true });
  for (const patch of [{ environmentId: 'other' }, { sessionId: 'other' }, { revision: 'A'.repeat(64) }, { title: 'a'.repeat(101) },
    { title: privateValue }, { title: 'line\n' }, { title: '\ud800' }, { titleTruncated: null }, { status: 'failed' },
    { createdAt: '2026-02-30T00:00:00.000Z' }, { removed: true }, { outputLength: 131073 }, { historyCount: 101 },
    { hasError: privateValue }, { canRestore: true }, { status: 'running', endedAt: null }, { retainedTruncated: 1 }]) {
    response = session(patch); await assert.rejects(find(tools, 'session_get').execute(inputs.session_get), unsupported);
  }
  response = session({ status: 'ready', endedAt: null, canRemove: false });
  assert.deepEqual(await find(tools, 'session_get').execute(inputs.session_get), response);
});

test('paged receipts must bind requested revision, include-removed mode, offsets, lengths and row identities', async () => {
  let response;
  const tools = createConsoleRecordTools({ async request() { return response; } });
  for (const patch of [{ environmentId: 'other' }, { offset: 1 }, { limit: 29 }, { total: -1 }, { hasMore: true },
    { revision: 'A'.repeat(64) }, { includeRemoved: true }, { sessions: [] }, { total: 2, sessions: [session(), session()] },
    { sessions: [session({ environmentId: 'other' })] }]) {
    response = sessionPage(patch); await assert.rejects(find(tools, 'sessions_list').execute(inputs.sessions_list), unsupported);
  }
  response = sessionPage({ revision: nextRevision });
  await assert.rejects(find(tools, 'sessions_list').execute({ environmentId, revision }), unsupported);
  response = sessionPage({ offset: 10, total: 1, sessions: [] });
  await assert.rejects(find(tools, 'sessions_list').execute({ environmentId, offset: 10, revision }), unsupported);
  response = commandPage({ commands: [command({ environmentId: 'other' })] });
  await assert.rejects(find(tools, 'saved_commands_list').execute(inputs.saved_commands_list), unsupported);
  response = commandPage({ total: 101 }); await assert.rejects(find(tools, 'saved_commands_list').execute(inputs.saved_commands_list), unsupported);
});

test('explicit output and history preserve complete UTF16 characters and enforce bounded page receipts', async () => {
  let response;
  const tools = createConsoleRecordTools({ async request() { return response; } });
  for (const patch of [{ environmentId: 'other' }, { sessionId: 'other' }, { offset: 1 }, { limit: 7999 }, { text: '\ud800' },
    { text: 'control\x01' }, { nextOffset: 4 }, { totalLength: 131073 }, { hasMore: true }, { complete: null },
    { text: '', nextOffset: 0, hasMore: true }]) {
    response = output(patch); await assert.rejects(find(tools, 'output_read').execute(inputs.output_read), unsupported);
  }
  response = output({ text: '🌿', nextOffset: 2, totalLength: 2, limit: 2, complete: false });
  assert.deepEqual(await find(tools, 'output_read').execute({ environmentId, sessionId, limit: 2 }), response);
  response = output({ limit: 5, totalLength: 10, hasMore: true, complete: true });
  assert.deepEqual(await find(tools, 'output_read').execute({ environmentId, sessionId, limit: 5 }), response);
  response = output({ revision: nextRevision }); await assert.rejects(find(tools, 'output_read').execute({ environmentId, sessionId, revision }), unsupported);
  response = history({ entries: [{ index: 1, text: 'echo hello', textTruncated: false }] });
  await assert.rejects(find(tools, 'history_read').execute(inputs.history_read), unsupported);
  response = history({ entries: [{ index: 0, text: 'a'.repeat(8193), textTruncated: false }] });
  await assert.rejects(find(tools, 'history_read').execute(inputs.history_read), unsupported);
});

test('command detail and record mutation receipts reject mismatched identities and impossible transitions', async () => {
  let response;
  const tools = createConsoleRecordTools({ async request() { return response; } }, { allowConsoleRecords: true });
  for (const patch of [{ commandId: 'other' }, { environmentId: 'other' }, { commandLength: 8193 }, { name: privateValue },
    { command: 'a'.repeat(8193) }, { command: '\ud800' }, { textTruncated: 1 }]) {
    response = command({ command: 'echo hello', textTruncated: false, ...patch });
    await assert.rejects(find(tools, 'saved_command_get').execute(inputs.saved_command_get), unsupported);
  }
  response = session(); await assert.rejects(find(tools, 'session_remove').execute(inputs.session_remove), unsupported);
  response = session({ revision: nextRevision }); await assert.rejects(find(tools, 'session_remove').execute(inputs.session_remove), unsupported);
  response = session({ removed: true, removedAt: '2026-10-02T00:02:00.000Z', canRemove: false, canRestore: true });
  await assert.rejects(find(tools, 'session_restore').execute(inputs.session_restore), unsupported);
  response = { environmentId, commandId, revision: nextRevision, removed: false };
  await assert.rejects(find(tools, 'saved_command_remove').execute(inputs.saved_command_remove), unsupported);
});
