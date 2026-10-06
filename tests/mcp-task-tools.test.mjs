import test from 'node:test';
import assert from 'node:assert/strict';
import { createAwiwTools } from '../mcp/tools.mjs';
import { createAwiwMcpServer } from '../mcp/server.mjs';
import { parseMcpArgs, MCP_HELP } from '../mcp/cli.mjs';

const activityId = 'a'.repeat(32);
const find = (tools, name) => tools.find(tool => tool.name === `awiw_${name}`);
const taskNames = ['awiw_task_control', 'awiw_task_dismiss', 'awiw_tasks_dismiss_completed'];

test('task scope is independent of workflow scopes and absent from default discovery', () => {
  const http = { request() { throw new Error('Discovery must not call HTTP.'); } };
  for (const allowWorkflowWrite of [false, true]) for (const allowExecution of [false, true]) for (const allowTaskControl of [false, true]) {
    const tools = createAwiwTools(http, { allowWorkflowWrite, allowExecution, allowTaskControl });
    assert.equal(tools.length, 81 + Number(allowWorkflowWrite) + 2 * Number(allowExecution) + 3 * Number(allowTaskControl));
    assert.equal(new Set(tools.map(tool => tool.name)).size, tools.length);
    assert.ok(taskNames.every(name => tools.some(tool => tool.name === name) === allowTaskControl));
  }
  assert.equal(createAwiwTools(http, { allowTaskControl: 'true' }).length, 81);
  assert.equal(createAwiwTools(http, { allowTaskControl: 1 }).length, 81);
  for (const value of ['true', 1, null]) assert.throws(() => createAwiwMcpServer({ http, allowTaskControl: value }), /boolean/);
  const tools = createAwiwTools(http, { allowTaskControl: true });
  assert.deepEqual(find(tools, 'task_control').annotations,
    { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true });
  for (const name of ['task_dismiss', 'tasks_dismiss_completed']) assert.deepEqual(find(tools, name).annotations,
    { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false });
});

test('task mutations use fixed bounded receipt routes and forward caller signals', async () => {
  const calls = [], signal = new AbortController().signal;
  const tools = createAwiwTools({ async request(request, options) { calls.push({ request, signal: options.signal }); return { requested: false }; } }, { allowTaskControl: true });
  for (const action of ['pause', 'resume', 'cancel', 'retry']) {
    assert.deepEqual(await find(tools, 'task_control').execute({ activityId, action }, { signal }),
      { activityId, action, dispatched: true, requested: false });
  }
  await find(tools, 'task_dismiss').execute({ activityId }, { signal });
  await find(tools, 'tasks_dismiss_completed').execute({}, { signal });
  assert.deepEqual(calls.map(call => call.request), [
    ...['pause', 'resume', 'cancel', 'retry'].map(action => ({ method: 'POST', path: `/api/activity/${activityId}/control`, query: { view: 'summary' }, body: { action } })),
    { method: 'POST', path: `/api/activity/${activityId}/dismiss`, query: { view: 'summary' }, body: {} },
    { method: 'POST', path: '/api/activity/dismiss-completed', query: { view: 'summary' }, body: {} },
  ]);
  assert.ok(calls.every(call => call.signal === signal));
});

test('strict task schemas reject arbitrary routes, owner IDs, actions and scopes before HTTP', async () => {
  let calls = 0;
  const tools = createAwiwTools({ async request() { calls++; return {}; } }, { allowTaskControl: true });
  const control = find(tools, 'task_control'), dismiss = find(tools, 'task_dismiss'), bulk = find(tools, 'tasks_dismiss_completed');
  for (const badId of ['', 'owner-job', '../secret', 'a'.repeat(31), 'a'.repeat(33), 'A'.repeat(32)]) {
    await assert.rejects(control.execute({ activityId: badId, action: 'cancel' }));
    await assert.rejects(dismiss.execute({ activityId: badId }));
  }
  for (const input of [{ activityId, action: 'stop' }, { activityId, action: 'cancel', url: '/api/comfy/interrupt' },
    { activityId, action: 'retry', body: {} }, { activityId, action: 'resume', allowExecution: true }]) await assert.rejects(control.execute(input));
  await assert.rejects(dismiss.execute({ activityId, action: 'cancel' }));
  await assert.rejects(bulk.execute({ status: 'failed' }));
  assert.equal(calls, 0);
});

test('receipts omit owner payloads and never invent finished state after dispatch', async () => {
  let response = { requested: true, status: 'complete', detail: { apiKey: 'secret' }, graph: { workflow: 'secret' },
    root: 'C:/private', log: 'secret'.repeat(1_000_000) };
  const tools = createAwiwTools({ async request() { return response; } }, { allowTaskControl: true });
  const control = find(tools, 'task_control');
  assert.deepEqual(await control.execute({ activityId, action: 'retry' }), { activityId, action: 'retry', dispatched: true, requested: true });
  response = { requested: { secret: true } };
  assert.deepEqual(await control.execute({ activityId, action: 'cancel' }), { activityId, action: 'cancel', dispatched: true });
  response = { status: 'failed', dismissedAt: '2026-10-01T00:00:00Z', detail: { log: 'secret' }, controls: [{ url: '/api/private' }] };
  assert.deepEqual(await find(tools, 'task_dismiss').execute({ activityId }),
    { activityId, status: 'failed', dismissedAt: '2026-10-01T00:00:00Z', historyRetained: true });
  response = { status: { secret: true }, dismissedAt: { secret: true } };
  assert.deepEqual(await find(tools, 'task_dismiss').execute({ activityId }), { activityId, historyRetained: true });
  response = { dismissed: 4, detail: 'secret' };
  assert.deepEqual(await find(tools, 'tasks_dismiss_completed').execute({}), { dismissed: 4, historyRetained: true });
  for (const dismissed of [-1, 1.5, '4', { secret: true }]) {
    response = { dismissed };
    assert.deepEqual(await find(tools, 'tasks_dismiss_completed').execute({}), { historyRetained: true });
  }
});

test('CLI task-control scope is explicit, valueless and cannot be substituted by arbitrary input', () => {
  assert.deepEqual(parseMcpArgs(['--allow-task-control']), { allowTaskControl: true });
  assert.deepEqual(parseMcpArgs(['--allow-task-control', '--allow-execution', '--allow-workflow-write']),
    { allowTaskControl: true, allowExecution: true, allowWorkflowWrite: true });
  for (const args of [['--allow-task-control', 'true'], ['--allow-task-control', '--allow-task-control'],
    ['--allow-task-control=true'], ['--help', '--allow-task-control']]) assert.throws(() => parseMcpArgs(args));
  assert.match(MCP_HELP, /--allow-task-control/);
});
