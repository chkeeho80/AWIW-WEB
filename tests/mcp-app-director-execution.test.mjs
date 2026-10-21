import test from 'node:test';
import assert from 'node:assert/strict';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createAppDirectorTools } from '../mcp/app-director-tools.mjs';
import { createAwiwMcpServer } from '../mcp/server.mjs';

const requestId = '11111111-2222-4333-8444-55555555555a';
const operationId = '11111111-2222-4333-8444-55555555555b';
const projectId = 'director_external_fixture', prefix = '/api/director/mcp';
const mutation = { projectId, requestId, expectedRevision: 4 };
const todo = { id: 'todo_one', shotId: 'shot_one', purpose: 'A quiet window', nextAction: 'Inspect actual video before reviewing', state: 'planned' };
const generated = { ...mutation, shotId: todo.shotId, candidateId: 'candidate_one', todoId: todo.id, purpose: todo.purpose,
  expectedPolicyVersion: 1, executionInput: { prompt: '  Original prompt\nwith preserved spaces.  ', settings: { width: 640, height: 384, seed: 42 } } };
const stripProject = value => { const { projectId: _id, ...body } = value; return body; };
function fixture() {
  const calls = [], http = { async request(value, options) { calls.push({ value, signal: options?.signal }); return { operation: { id: operationId, status: 'queued', completed: false } }; } };
  return { calls, http, tools: new Map(createAppDirectorTools(http).map(tool => [tool.name.replace('awiw_app_director_', ''), tool])) };
}
const cases = [
  ['execution_settings_save', { ...mutation, maxNewCandidates: null }, 'POST', `/projects/${projectId}/execution-settings`],
  ['execution_settings_save', { ...mutation, maxNewCandidates: 0 }, 'POST', `/projects/${projectId}/execution-settings`],
  ['execution_settings_save', { ...mutation, environmentId: 'registered-environment' }, 'POST', `/projects/${projectId}/execution-settings`],
  ['execution_settings_save', { ...mutation, recipeId: 'ltx-fixture', videoSettings: { width: 640, height: 384, models: { primary: 'fixture.safetensors' } } }, 'POST', `/projects/${projectId}/execution-settings`],
  ['todos_save', { ...mutation, items: [todo] }, 'POST', `/projects/${projectId}/todos`],
  ['shot_generate', generated, 'POST', `/projects/${projectId}/generate-shot`],
  ['operations_list', { projectId }, 'GET', `/projects/${projectId}/operations`, { offset: 0, limit: 30 }],
  ['operations_list', { projectId, offset: 30, limit: 10 }, 'GET', `/projects/${projectId}/operations`, { offset: 30, limit: 10 }],
  ['operation_get', { operationId }, 'GET', `/operations/${operationId}`],
  ['operation_cancel', { ...mutation, operationId }, 'POST', `/projects/${projectId}/operations/${operationId}/cancel`],
];
for (const [name, input, method, path, query] of cases) test(`external Film ${name} preserves its exact owner request and caller wait signal`, async () => {
  const f = fixture(), controller = new AbortController();
  const result = await f.tools.get(name).execute(input, { signal: controller.signal });
  const body = stripProject(input); if (name === 'operation_cancel') delete body.operationId;
  assert.deepEqual(f.calls, [{ value: { ...(method === 'POST' ? { method, body } : {}), path: prefix + path, ...(query ? { query } : {}) }, signal: controller.signal }]);
  assert.equal(result.operation.status, 'queued'); assert.equal(result.operation.completed, false);
});

test('execution tool schemas reject forged authority, path selectors and invalid stable identities before HTTP', async () => {
  const f = fixture();
  for (const [name, input] of [
    ['shot_generate', { ...generated, requestId: requestId.toUpperCase() }],
    ['shot_generate', { ...generated, expectedPolicyVersion: 0 }],
    ['shot_generate', { ...generated, executionInput: { ...generated.executionInput, settings: { graph: {} } } }],
    ['shot_generate', { ...generated, operationId }],
    ['shot_generate', { ...generated, snapshot: { passed: true } }],
    ['operation_get', { operationId: '../other' }],
    ['operation_get', { operationId, refresh: true }],
    ['operation_cancel', { ...mutation, operationId, cancelEnvironment: true }],
    ['execution_settings_save', { ...mutation, maxNewCandidates: -1 }],
    ['execution_settings_save', { ...mutation, environmentId: '../environment' }],
    ['execution_settings_save', { ...mutation, maxNewCandidates: null, spent: 0 }],
    ['todos_save', { ...mutation, items: [todo, todo] }],
    ['todos_save', { ...mutation, items: [{ ...todo, completionVerified: true }] }],
    ['operations_list', { projectId, limit: 101 }],
  ]) await assert.rejects(f.tools.get(name).execute(input), undefined, name);
  assert.equal(f.calls.length, 0);
});

test('the unchanged App gateway discovers scoped execution and keeps generation separate from read', async t => {
  const f = fixture(), server = createAwiwMcpServer({ http: f.http, profile: 'partner', capabilities: ['app-use'], toolPresentation: 'gateway' });
  const client = new Client({ name: 'film-operation-fixture', version: '1' }, { versionNegotiation: { mode: 'legacy' } });
  const [a, b] = InMemoryTransport.createLinkedPair(); await server.connect(b); await client.connect(a);
  t.after(async () => { await client.close(); await server.close(); });
  const invoke = (gateway, name, input) => client.callTool({ name: gateway, arguments: { toolName: 'awiw_app_director_' + name, argumentsJson: JSON.stringify(input) } });
  const denied = await invoke('awiw_app_read', 'shot_generate', generated);
  assert.equal(denied.isError, true); assert.equal(denied.structuredContent.error.status, 403); assert.equal(f.calls.length, 0);
  const accepted = await invoke('awiw_app_action', 'shot_generate', generated);
  assert.notEqual(accepted.isError, true); assert.equal(accepted.structuredContent.data.operation.id, operationId);
  assert.equal(f.calls.length, 1); assert.deepEqual(f.calls[0].value.body, stripProject(generated));
  const recovered = await invoke('awiw_app_read', 'operation_get', { operationId });
  assert.notEqual(recovered.isError, true); assert.equal(f.calls.length, 2);
});

for (const toolPresentation of ['direct', 'gateway']) test(`${toolPresentation} operations list retains native scope and the Film completion authority reference`, async t => {
  const summary = { available: true, scope: 'native-shot-generation', completionAuthority: 'film-state',
    filmStateReadReference: { projectId, path: `${prefix}/projects/${projectId}/film`, toolName: 'awiw_app_director_film_get' },
    generation: 'scoped', supportedConnections: ['cut'], operations: [{ id: operationId, reviewStatus: 'not-evaluated' }],
    todos: [{ ...todo, completionVerified: false }], policy: { version: 1, maxNewCandidates: null, spent: 1, reserved: 0 } };
  const calls = [], http = { async request(request) { calls.push(request); return structuredClone(summary); } };
  const tool = createAppDirectorTools(http).find(value => value.name === 'awiw_app_director_operations_list');
  assert.match(tool.description, /native-shot-generation.*does not report Film editing\/review\/delivery availability or Film completion/);
  assert.match(tool.description, /filmStateReadReference or film_get/);
  const server = createAwiwMcpServer({ http, profile: 'partner', capabilities: ['app-use'], toolPresentation });
  const client = new Client({ name: 'native-scope-fixture', version: '1' }), [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b); await client.connect(a);
  t.after(async () => { await client.close(); await server.close(); });
  const result = await client.callTool(toolPresentation === 'direct' ? { name: tool.name, arguments: { projectId } }
    : { name: 'awiw_app_read', arguments: { toolName: tool.name, argumentsJson: JSON.stringify({ projectId }) } });
  assert.notEqual(result.isError, true); assert.deepEqual(result.structuredContent.data, summary);
  assert.deepEqual(calls, [{ path: `${prefix}/projects/${projectId}/operations`, query: { offset: 0, limit: 30 } }]);
  for (const key of ['reviewSave', 'selection', 'assembly', 'delivery', 'completed']) assert.equal(Object.hasOwn(result.structuredContent.data, key), false);
});
