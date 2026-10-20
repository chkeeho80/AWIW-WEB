import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createAppManagementTools, createAppManagementExtraTools } from '../mcp/app-management-tools.mjs';
import { createComfyRuntime } from '../backend/comfy-runtime.mjs';
import { createExecutionEnvironmentManager } from '../backend/execution-environments.mjs';
import { createActivityStore } from '../backend/activity-store.mjs';
import { createActivityOperations } from '../backend/activity-operations.mjs';
import { createActivityHttpHandler } from '../backend/activity-http.mjs';
import { createMcpOperations } from '../backend/mcp-operations.mjs';
import { createComfyHttpHandler } from '../backend/comfy-http.mjs';
import { createAwiwHttpClient } from '../mcp/awiw-http-client.mjs';
import { ensureDevelopmentDirectory } from '../tools/development-paths.mjs';

const toolsFor = http => new Map(createAppManagementExtraTools(http).map(item => [item.name.replace('awiw_', ''), item]));
const invoke = (tools, name, input = {}) => tools.get(name).execute(input);
const requestId = '11111111-1111-4111-8111-111111111111';
const environmentId = 'fixture-env';
async function directory(name) { const parent = await ensureDevelopmentDirectory(process.cwd(), 'mcp-composer-management-2026-10-19', 'fixtures'); return mkdtemp(join(parent, name + '-')); }
async function launcher(t) {
  const temp = await directory('launcher'), root = join(temp, 'ComfyUI'), dir = join(temp, 'state'), output = join(temp, 'output'), models = join(temp, 'models');
  for (const folder of [root, join(root, 'comfy'), dir, output, models]) await mkdir(folder, { recursive: true });
  await writeFile(join(root, 'main.py'), '# inert fixture, never executed');
  await writeFile(join(root, 'comfy', 'cli_args.py'), ['--cpu', '--normalvram', '--highvram', '--disable-dynamic-vram', '--lowvram', '--novram', '--gpu-only', '--disable-smart-memory', '--output-directory', '--models-directory', '--extra-model-paths-config', '--preview-method', '--disable-all-custom-nodes'].map(flag => `parser.add_argument(${JSON.stringify(flag)})`).join('\n'));
  const yaml = join(temp, 'model-paths.yaml'); await writeFile(yaml, 'fixture:\n  checkpoints: models\n');
  const env = { id: environmentId, name: 'Inert Launcher fixture', root, python: process.execPath, url: 'http://127.0.0.1:1/', token: 'private-fixture-connection-token', clientId: 'private-client' };
  const owner = await createComfyRuntime({ dir, getEnv: () => env, spawnProcess() { assert.fail('Launcher settings must not spawn a process.'); } });
  const http = { async request(request, options = {}) { const result = await owner.handle({ ...request, method: request.method || 'GET', signal: options.signal }); if (!result) throw new Error('Unmatched Launcher fixture route.'); return result.data; } };
  t.after(() => owner.close());
  return { temp, root, dir, output, models, yaml, env, owner, http, tools: toolsFor(http) };
}

test('remaining management factory has ten explicit tools without changing the original 31-tool factory', () => {
  const http = {}, original = createAppManagementTools(http), extra = createAppManagementExtraTools(http);
  assert.equal(original.length, 31); assert.equal(extra.length, 10);
  const names = new Set(original.map(item => item.name));
  for (const tool of extra) { assert.equal(names.has(tool.name), false); assert.ok(tool.appEffect); assert.ok(tool.inputSchema); }
  for (const name of ['runtime_launch_configuration_save', 'execution_operation_cancel']) { const tool = toolsFor(http).get(name); assert.equal(tool.appEffect.confirmation, 'required'); assert.equal(typeof tool.prepareApproval, 'function'); }
  assert.equal(extra.some(tool => /oauth|permissions|credential|director/.test(tool.name)), false);
});

test('full Launcher adapter uses real revision/lock/path/CLI validation and leaves existing narrow view unchanged', async t => {
  const f = await launcher(t), read = await invoke(f.tools, 'runtime_launch_configuration_read', { environmentId, presetId: 'default' });
  assert.equal(read.execution.python, process.execPath); assert.equal(read.execution.root, f.root); assert.equal(read.execution.shell, false); assert.doesNotMatch(JSON.stringify(read), /private-fixture|private-client/);
  const settings = { memory: 'cpu', outputDirectory: f.output, modelsDirectory: f.models, extraModelPathsConfigs: [f.yaml], advancedArguments: '--disable-all-custom-nodes' };
  const preview = await invoke(f.tools, 'runtime_launch_configuration_preview', { environmentId, presetId: 'default', expectedRevision: read.revision, settings });
  assert.equal(preview.valid, true); assert.equal(preview.configuration.outputDirectory, f.output); assert.equal(preview.configuration.advancedArguments, settings.advancedArguments);
  const save = { environmentId, mode: 'create', basePresetId: 'default', expectedRevision: read.revision, requestId, name: 'Exact full preset', settings };
  const review = await f.tools.get('runtime_launch_configuration_save').prepareApproval(save); assert.equal(review.startsProcess, false); assert.equal(review.planned.execution.root, f.root); assert.equal(review.planned.configuration.modelsDirectory, f.models);
  const saved = await invoke(f.tools, 'runtime_launch_configuration_save', save); assert.equal(saved.presetId, requestId); assert.equal(saved.selected, true); assert.equal(saved.default, false);
  const oldView = await f.owner.operations.readLaunchPreset({ environmentId, presetId: requestId }); assert.equal(oldView.configuration, undefined); assert.equal(oldView.execution, undefined); assert.equal(oldView.retained.outputDirectory, true); assert.equal(oldView.retained.advancedArguments, true);
  await assert.rejects(f.owner.operations.previewLaunchPreset({ environmentId, presetId: requestId, expectedRevision: saved.revision, settings: { outputDirectory: f.output } }), { statusCode: 400 });
  await assert.rejects(invoke(f.tools, 'runtime_launch_configuration_preview', { environmentId, presetId: requestId, expectedRevision: saved.revision, settings: { advancedArguments: '--listen 0.0.0.0' } }), { statusCode: 400 });
  await assert.rejects(invoke(f.tools, 'runtime_launch_configuration_save', save), { statusCode: 409 });
  const stored = JSON.parse(await readFile(join(f.dir, 'runtime.json'), 'utf8')); assert.equal(stored.environments[environmentId].presets.length, 1); assert.equal(stored.runs.length, 0);
});

test('changed Launcher target cannot be saved through a pending owner approval', async t => {
  const f = await launcher(t), read = await invoke(f.tools, 'runtime_launch_configuration_read', { environmentId, presetId: 'default' });
  const input = { environmentId, mode: 'create', basePresetId: 'default', expectedRevision: read.revision, requestId, name: 'Must not commit', settings: { outputDirectory: f.output } };
  const queue = await createMcpOperations({ directory: join(f.temp, 'approvals'), getTools: () => [...f.tools.values()] }); t.after(() => queue.close());
  const pending = await queue.handle({ method: 'POST', path: '/api/mcp/operations/request', body: { operationId: requestId, toolName: 'awiw_runtime_launch_configuration_save', input, connectionLabel: 'Isolated fixture' } });
  const details = await queue.handle({ method: 'GET', path: '/api/mcp/operations/' + requestId }); assert.match(JSON.stringify(details.data), /Must not commit/); assert.match(JSON.stringify(details.data), /Inert Launcher fixture|ComfyUI/);
  f.env.name = 'Installation identity changed';
  await queue.handle({ method: 'POST', path: '/api/mcp/operations/' + requestId + '/approve', body: { digest: pending.data.digest } });
  let receipt;
  for (let i = 0; i < 50; i++) { receipt = (await queue.handle({ method: 'GET', path: '/api/mcp/operations/' + requestId })).data; if (receipt.status !== 'running') break; await new Promise(resolve => setTimeout(resolve, 5)); }
  assert.equal(receipt.status, 'failed'); assert.equal(receipt.error.statusCode, 409);
  assert.equal((await f.owner.operations.readLaunchOptions({ environmentId })).presets.length, 1); // Built-in default only.
});

test('actual execution owner cancels only the immutable recorded operation and cannot retarget its environment/PID', async t => {
  const temp = await directory('execution'), calls = [], environment = { id: 'one', name: 'Fixture engine', root: 'C:/fixture-only', python: 'C:/fixture-only/python.exe', url: 'http://127.0.0.1:1/', ownership: 'external' };
  const manager = await createExecutionEnvironmentManager({ dataDir: temp, adapters: { comfy: { listEnvironments: () => [environment], listOperations: () => [], readOperation: () => ({ status: 'running' }), cancelOperation: operation => { calls.push(structuredClone(operation)); return { status: 'canceled' }; } } } });
  await manager.refresh(); t.after(() => manager.close());
  const lease = await manager.acquire({ adapterId: 'comfy', environmentId: 'one', consumer: 'image', kind: 'generation' }); await lease.attachOwner({ kind: 'native-prompt', id: 'exact-owned-prompt', adapterId: 'comfy' });
  const http = { async request(request) { const response = await manager.handle({ ...request, method: request.method || 'GET' }); return response.data; } }, tools = toolsFor(http);
  const review = await tools.get('execution_operation_cancel').prepareApproval({ operationId: lease.id }); assert.equal(review.owner.id, 'exact-owned-prompt'); assert.equal(review.environmentId, 'one');
  await assert.rejects(invoke(tools, 'execution_operation_cancel', { operationId: lease.id, environmentId: 'other', pid: 123 })); assert.equal(calls.length, 0);
  const canceled = await invoke(tools, 'execution_operation_cancel', { operationId: lease.id }); assert.equal(canceled.phase, 'released'); assert.equal(canceled.outcome.status, 'canceled'); assert.equal(calls.length, 1); assert.equal(calls[0].owner.id, 'exact-owned-prompt');
  const reconciled = await invoke(tools, 'execution_operation_reconcile', { operationId: lease.id }); assert.equal(reconciled.items[0].id, lease.id); assert.equal(calls.length, 1);
  await assert.rejects(invoke(tools, 'execution_operation_reconcile', { operationId: 'missing' }), { statusCode: 404 });
});

test('actual Activity owner supports exact linked record and source/category/time filters without mixing another source', async t => {
  const temp = await directory('activity'), store = await createActivityStore({ dataDir: temp });
  const boundary = createActivityOperations({ store }), handle = createActivityHttpHandler({ operations: boundary.operations });
  t.after(async () => { boundary.stop(); await boundary.drain(); store.close(); });
  const recordId = 'a'.repeat(32), otherId = 'b'.repeat(32), stamp = new Date().toISOString();
  for (const [id, sourceId, kind] of [[recordId, 'selected-source', 'models'], [otherId, 'other-source', 'gallery']]) store.record({ id, domain: 'assets', action: 'scan', titleEn: 'Fixture scan', status: 'complete', createdAt: stamp, updatedAt: stamp, finishedAt: stamp, detail: { sourceId, sourceKind: kind, facts: [], errors: [] } });
  const tools = toolsFor({ async request(request) { return (await handle({ ...request, method: request.method || 'GET' })).data; } });
  const selected = await invoke(tools, 'activity_query', { sourceId: 'selected-source', sourceKind: 'models', domain: 'assets', from: '2026-01-01T00:00:00.000Z', view: 'history' });
  assert.equal(selected.items.length, 1); assert.equal(selected.items[0].id, recordId);
  const exact = await invoke(tools, 'activity_query', { activityId: otherId }); assert.equal(exact.items.length, 1); assert.equal(exact.items[0].id, otherId);
  await assert.rejects(invoke(tools, 'activity_query', { sourceId: 'selected-source' }));
});

test('native Comfy owner pages large history before HTTP/MCP limits, binds document digest and preserves original UI view', async t => {
  const calls = [], authored = '정확한 원문 유지. '.repeat(50000);
  const item = { promptId: 'native_other', own: false, status: { completed: true, status_str: 'success', messages: ['private-in-status'] }, files: [{ filename: 'fixture.png', index: 0 }], workflow: { '1': { inputs: { prompt: authored, apiKey: 'never-forward-key' }, class_type: 'Fixture' } }, messages: [['execution_start', { timestamp: 1 }]] };
  const handler = createComfyHttpHandler({ execution: { history: async (environment, promptId) => { calls.push({ environment, promptId }); return [item]; }, queue: async () => ({ items: [{ number: 4, promptId: 'native_other', status: 'running', own: false, workflow: 'not-returned' }] }) } });
  const sizes = [], client = createAwiwHttpClient({ fetchImpl: async (url, init) => {
    try { const address = new URL(url), result = await handler({ method: init.method || 'GET', path: address.pathname, query: address.searchParams }); const body = JSON.stringify(result.data); sizes.push(Buffer.byteLength(body)); return new Response(body, { headers: { 'content-type': 'application/json' } }); }
    catch (error) { return new Response(JSON.stringify({ error: error.message }), { status: error.statusCode || 500, headers: { 'content-type': 'application/json' } }); }
  } }); t.after(() => client.close());
  const tools = toolsFor(client);
  const queue = await invoke(tools, 'comfy_native_queue_read', { environmentId }); assert.equal(queue.items[0].promptId, 'native_other'); assert.equal(queue.items[0].own, false); assert.equal(queue.items[0].workflow, undefined);
  const hidden = await invoke(tools, 'comfy_native_history_read', { environmentId }); assert.equal(hidden.latestWindow, 40); assert.equal(hidden.items[0].workflow, undefined); assert.equal(hidden.items[0].messages, undefined); assert.equal(hidden.items[0].workflowAvailable, true);
  let content = '', first, offset = 0;
  do { const part = await invoke(tools, 'comfy_native_history_document_read', { environmentId, promptId: 'native_other', offset, ...(first ? { expectedDigest: first.documentDigest } : {}) }); first ||= part; assert.ok(Buffer.byteLength(JSON.stringify({ data: part })) < 512000); content += part.text; offset = part.nextOffset; } while (offset !== null);
  const details = JSON.parse(content); assert.equal(details.workflow['1'].inputs.prompt, authored); assert.doesNotMatch(content, /never-forward-key|private-in-status/); assert.equal(details.messages[0][0], 'execution_start'); assert.ok(sizes.every(size => size < 1_000_000)); assert.equal(calls.at(-1).promptId, 'native_other');
  item.workflow['1'].inputs.prompt = 'Changed after chunk zero';
  await assert.rejects(invoke(tools, 'comfy_native_history_document_read', { environmentId, promptId: 'native_other', offset: 10, expectedDigest: first.documentDigest }), { statusCode: 409 });
  const original = await handler({ method: 'GET', path: '/api/comfy/environments/fixture-env/history', query: {} }); assert.equal(original.data.items[0].workflow, item.workflow); assert.equal(original.data.items[0].status.messages[0], 'private-in-status');
  await assert.rejects(handler({ method: 'GET', path: '/api/comfy/environments/fixture-env/history', query: { view: 'mcp-chunk', promptId: 'native_other', offset: 10 } }), { statusCode: 400 });
});
