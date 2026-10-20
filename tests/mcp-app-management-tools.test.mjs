import test from 'node:test';
import assert from 'node:assert/strict';
import { createAppManagementTools } from '../mcp/app-management-tools.mjs';
import { createAwiwHttpClient } from '../mcp/awiw-http-client.mjs';
import { createAppRuntime } from '../backend/app-runtime.mjs';
import { createComfyTerminalHttpHandler } from '../backend/comfy-terminal-http.mjs';
import { createComfyManagementHttpHandler } from '../backend/comfy-management-http.mjs';
import { createComfyManagement } from '../backend/comfy-management.mjs';
import { comfySourceReviewSummary, verifyComfySourceReview } from '../backend/comfy-source-review.mjs';
import { ensureDevelopmentDirectory } from '../tools/development-paths.mjs';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createComfyManagedSetup } from '../backend/comfy-managed-install.mjs';
import { createComfyEnvironmentMigration } from '../backend/comfy-environment-migration.mjs';

const environmentId = 'fixture-env';
const sessionId = '11111111-1111-4111-8111-111111111111';
const planId = '22222222-2222-4222-8222-222222222222';
const jobId = '33333333-3333-4333-8333-333333333333';
const localFolder = process.platform === 'win32' ? 'C:\\fixture\\models' : '/fixture/models';
const map = http => new Map(createAppManagementTools(http).map(tool => [tool.name, tool]));
const tool = (http, name) => map(http).get('awiw_' + name);
const fixture = response => {
  const calls = [];
  return { calls, async request(request, options) { calls.push({ request, options }); return typeof response === 'function' ? response(request, options) : response; } };
};
const metadata = { id: sessionId, environmentId, title: 'Fixture console', status: 'ready', canCommand: true, canInput: false, canEnd: true, canInterrupt: false };

test('31 new named tools expose explicit app-effect metadata without duplicating existing settings/runtime tools', () => {
  const definitions = createAppManagementTools(fixture({}));
  assert.equal(definitions.length, 31);
  assert.equal(new Set(definitions.map(item => item.name)).size, definitions.length);
  for (const item of definitions) {
    assert.match(item.name, /^awiw_[a-z][a-z0-9_]*$/);
    assert.equal(typeof item.execute, 'function');
    assert.ok(item.inputSchema);
    assert.deepEqual(Object.keys(item.appEffect).sort(), ['action', 'confirmation', 'domain', 'summary']);
    assert.ok(['required', 'none'].includes(item.appEffect.confirmation));
    assert.equal(Object.isFrozen(item.appEffect), true);
    assert.ok(item.appEffect.summary.length > 10);
  }
  assert.equal(definitions.some(item => item.name === 'awiw_settings_downloads_update'), false);
  assert.equal(definitions.some(item => item.name === 'awiw_runtime_start'), false);
  assert.equal(definitions.some(item => item.name.includes('oauth_approve')), false);
});

test('all shell, code/apply, installation, deletion and migration entry points require owner confirmation', () => {
  const definitions = map(fixture({}));
  for (const name of ['comfy_console_create', 'comfy_console_command', 'comfy_console_input', 'comfy_console_interrupt', 'comfy_console_end', 'comfy_console_save_command', 'comfy_source_install_apply', 'comfy_managed_setup_start', 'comfy_managed_setup_prepare_default', 'saved_workflow_remove', 'comfy_materials_apply', 'app_runtime_stop']) {
    assert.equal(definitions.get('awiw_' + name).appEffect.confirmation, 'required', name);
  }
  for (const name of ['app_runtime_read', 'ai_connections_read', 'execution_environments_list', 'execution_default_get', 'execution_default_set', 'comfy_source_install_review', 'comfy_managed_setup_review', 'comfy_materials_review']) assert.equal(definitions.get('awiw_' + name).appEffect.confirmation, 'none', name);
});

test('ChatGPT status preserves nonsecret connection configuration but never raw keys or config blobs', async () => {
  const raw = { local: { transport: 'stdio', profile: 'planning-readonly', toolCount: 7, baseUrl: 'http://127.0.0.1:4173', nodeExecutable: localFolder + '/node.exe', entryPoint: localFolder + '/stdio.mjs', config: { secret: 'not-pattern-secret' } }, openai: {
    supported: true, profile: 'partner', toolCount: 31, configuration: { tunnelId: 'tunnel_' + 'a'.repeat(32), autoStart: true, allowImageGeneration: true, apiKey: 'not-pattern-secret', credential: { storage: 'windows', saved: true, value: 'not-pattern-secret' } },
    runtime: { state: 'running', ready: true, health: true, apiKey: 'not-pattern-secret', pid: 123, lastError: null },
    toolPermissions: { configured: true, profile: 'partner', selected: ['app-use'], toolCount: 31, available: [{ id: 'app-use', label: 'Use AWIW', scope: 'awiw:app:use', toolCount: 31 }] }, client: { installed: true, executablePath: 'not-pattern-secret' } } };
  const result = await tool(fixture(raw), 'ai_connections_read').execute({ service: 'chatgpt' });
  assert.equal(result.configuration.tunnelId, raw.openai.configuration.tunnelId);
  assert.equal(result.configuration.autoStart, true);
  assert.deepEqual(result.toolPermissions.selected, ['app-use']);
  assert.equal(result.local.entryPoint, raw.local.entryPoint);
  assert.equal(result.local.baseUrl, 'http://127.0.0.1:4173/');
  assert.equal(result.credential.saved, true);
  assert.doesNotMatch(JSON.stringify(result), /not-pattern-secret|"apiKey"|"config"|"pid"|"executablePath"/);
});

test('Claude status preserves safe public URL and connection policy while excluding pending OAuth and credential-bearing links', async () => {
  const raw = { configuration: { provider: 'tailscale', publicUrl: 'https://fixture.ts.net/mcp', imageUrl: 'https://fixture.ts.net/mcp-image', autoStart: true, rememberApproval: true, toolCapabilities: ['app-use'], key: 'private-fixture' }, toolPermissions: { selected: ['app-use'], url: 'https://fixture.ts.net/mcp-image' }, runtime: { state: 'ready', url: 'https://fixture.ts.net/mcp', preparation: { stage: 'ready' } }, oauth: { approvedCount: 1, partnerApprovedCount: 1, pending: [{ code: 'private-fixture', requestId: 'private-fixture' }], storage: { saved: true, storage: 'windows', value: 'private-fixture' } } };
  const result = await tool(fixture(raw), 'ai_connections_read').execute({ service: 'claude' });
  assert.equal(result.configuration.publicUrl, raw.configuration.publicUrl);
  assert.equal(result.configuration.rememberApproval, true);
  assert.equal(result.oauth.pendingCount, 1);
  assert.doesNotMatch(JSON.stringify(result), /private-fixture|"pending":|"code":|"requestId":/);
  for (const link of ['https://user:password@fixture.ts.net/mcp', 'https://fixture.ts.net/mcp?token=private-fixture', 'file:///private/key']) {
    raw.configuration.publicUrl = link;
    assert.equal((await tool(fixture(raw), 'ai_connections_read').execute({ service: 'claude' })).configuration.publicUrl, null);
  }
});

test('runtime restart uses the real runtime owner route and reports accepted, never completed', async () => {
  let restarted = 0;
  const runtime = createAppRuntime({ instanceId: 'fixture-instance', managed: true, requestAction: () => { restarted++; } });
  const calls = [];
  const http = { async request(request) { calls.push(request); const reply = await runtime.handle({ method: request.method || 'GET', path: request.path, body: request.body || {} }); return reply.data; } };
  const result = await tool(http, 'app_runtime_restart').execute({ expectedInstanceId: 'fixture-instance' });
  assert.equal(result.accepted, true);
  assert.equal(result.completionConfirmed, false);
  assert.equal(result.state, 'restarting');
  assert.equal(restarted, 0, 'the test never dispatches the owner afterResponse callback');
  assert.deepEqual(calls.map(call => call.path), ['/api/app/runtime', '/api/app/runtime/restart']);
});

test('runtime stale identity rejects before any mutation and busy owner checks remain effective', async () => {
  const stale = fixture({ instanceId: 'new-instance' });
  await assert.rejects(tool(stale, 'app_runtime_stop').execute({ expectedInstanceId: 'old-instance' }), error => error.statusCode === 409);
  assert.equal(stale.calls.length, 1);
  const runtime = createAppRuntime({ instanceId: 'fixture-instance', managed: true, requestAction() {}, getActiveTasks: () => [{ id: 'running', action: 'image', status: 'running' }] });
  const http = { async request(request) { return (await runtime.handle({ method: request.method || 'GET', path: request.path, body: request.body || {} })).data; } };
  await assert.rejects(tool(http, 'app_runtime_restart').execute({ expectedInstanceId: 'fixture-instance' }), error => error.code === 'runtime_busy');
});

test('six Console actions dispatch to the existing typed owner without returning transcript, paths, commands or secrets', async () => {
  const dispatched = [];
  const operations = Object.fromEntries(['createSession', 'sendCommand', 'sendInput', 'interruptSession', 'endSession', 'saveCommand'].map(name => [name, async (id, body) => { dispatched.push({ name, id, body }); return { sessions: [metadata], session: { ...metadata, output: 'raw-private', history: ['raw-private'], root: 'raw-private', python: 'raw-private', currentCommand: 'raw-private', error: 'raw-private' }, savedCommands: [{ id: planId, environmentId, name: 'Diagnostic', command: 'raw-private', apiKey: 'raw-private' }] }; }]));
  const handler = createComfyTerminalHttpHandler({ operations, assertAvailable() {}, assertEnvironment() {} });
  const http = { async request(request) { return (await handler({ method: request.method || 'GET', path: request.path, body: request.body || {} })).data; } };
  const inputs = [
    ['create', { environmentId, title: 'Test session' }], ['command', { environmentId, sessionId, command: 'python --version' }],
    ['input', { environmentId, sessionId, text: 'yes', newline: false }], ['interrupt', { environmentId, sessionId }], ['end', { environmentId, sessionId }],
    ['save_command', { environmentId, name: 'Python version', command: 'python --version' }],
  ];
  for (const [suffix, input] of inputs) {
    const result = await tool(http, 'comfy_console_' + suffix).execute(input);
    assert.equal(result.session.id, sessionId);
    assert.doesNotMatch(JSON.stringify(result), /raw-private|"output":|"history":|"currentCommand":|"apiKey":|"root":|"python":/);
  }
  assert.deepEqual(dispatched.map(call => call.name), ['createSession', 'sendCommand', 'sendInput', 'interruptSession', 'endSession', 'saveCommand']);
  assert.deepEqual(dispatched[1].body, { action: 'command', sessionId, command: 'python --version' });
  assert.equal(dispatched[2].body.newline, false);
});

test('Console and fixed management inputs reject raw transport, multiline command, invalid session and network paths', async () => {
  const http = fixture({});
  for (const [name, input] of [
    ['app_runtime_read', { path: '/api/settings', method: 'DELETE' }],
    ['comfy_console_command', { environmentId, sessionId, command: 'echo first\necho second' }],
    ['comfy_console_input', { environmentId, sessionId, text: 'x\0x' }],
    ['comfy_console_end', { environmentId, sessionId: '../foreign' }],
    ['runtime_script_import', { environmentId, path: '\\\\server\\share\\start.cmd' }],
    ['runtime_model_paths_create', { environmentId, folder: 'relative/path' }],
    ['comfy_source_install_review', { environmentId, kind: 'git', repository: 'http://github.com/x/y' }],
    ['comfy_source_install_review', { environmentId, kind: 'git', repository: 'https://token@github.com/x/y' }],
    ['comfy_source_install_review', { environmentId, kind: 'git', repository: 'https://127.0.0.1/private' }],
    ['comfy_source_install_review', { environmentId, kind: 'git', repository: 'https://github.com/x/y?token=secret' }],
    ['comfy_source_install_review', { environmentId, kind: 'local', source: localFolder, name: '../escape' }],
    ['tasks_dismiss_selected', { activityIds: ['a'.repeat(32), 'a'.repeat(32)] }],
  ]) await assert.rejects(tool(http, name).execute(input), undefined, name);
  assert.equal(http.calls.length, 0);
});

test('source install review and apply work across different HTTP clients; only actual owner-retained plan IDs apply', async () => {
  const plans = new Map();
  const handler = createComfyManagementHttpHandler({ assertAvailable() {}, assertEnvironment() {}, operations: {
    async reviewSourceAction(id, body) { const plan = { id: planId, environmentId: id, kind: body.kind, expiresAt: Date.now() + 600000, name: body.name || 'Fixture', repository: body.repository, source: body.source, destination: localFolder, commit: 'a'.repeat(40), warnings: ['Source only; no pip/install.py.'], commands: ['private-fixture'], environmentSnapshot: 'private-fixture' }; plans.set(plan.id, plan); return comfySourceReviewSummary(plan, id); },
    async getSourceReview(id, body) { return comfySourceReviewSummary(plans.get(body.planId), id); },
    async applyAction(id, body) { const plan = plans.get(body.planId); verifyComfySourceReview(plan, id, body.expectedReviewDigest); return { id: jobId, environmentId: id, planId: plan.id, kind: plan.kind, status: 'queued', output: 'private-fixture', ownerToken: 'private-fixture' }; },
  } });
  const client = () => ({ async request(request) { return (await handler({ method: request.method || 'GET', path: request.path, body: request.body || {} })).data; } });
  const receipt = await tool(client(), 'comfy_source_install_review').execute({ environmentId, kind: 'git', repository: 'https://github.com/fixture/node' });
  assert.equal(receipt.planId, planId);
  assert.doesNotMatch(JSON.stringify(receipt), /private-fixture|"commands"|"environmentSnapshot"/);
  const input = { environmentId, planId, expectedReviewDigest: receipt.reviewDigest };
  const definition = tool(client(), 'comfy_source_install_apply');
  const approval = await definition.prepareApproval(input);
  assert.equal(approval.intent.destination, localFolder);
  assert.equal(approval.intent.dependencyInstallation, false);
  assert.equal(approval.intent.installScriptExecution, false);
  const result = await definition.execute(input);
  assert.equal(result.status, 'queued');
  assert.doesNotMatch(JSON.stringify(result), /private-fixture|"output"|"ownerToken"/);
  await assert.rejects(tool(client(), 'comfy_source_install_apply').execute({ ...input, environmentId: 'foreign-env' }), error => error.statusCode === 409);
  await assert.rejects(tool(client(), 'comfy_source_install_apply').execute({ ...input, planId: sessionId }), error => error.statusCode === 409);
  plans.get(planId).destination = localFolder + '/changed';
  await assert.rejects(definition.prepareApproval(input), error => error.statusCode === 409);
  await assert.rejects(definition.execute(input), error => error.statusCode === 409);
  plans.get(planId).expiresAt = Date.now() - 1;
  await assert.rejects(definition.execute(input), error => error.statusCode === 409);
});

test('actual Comfy owner binds displayed source intent to apply digest and preserves existing UI apply contracts', async t => {
  const directory = await ensureDevelopmentDirectory(process.cwd(), 'app-wide-mcp-2026-10-19', 'source-review-owner-tests', randomUUID());
  const root = join(directory, 'ComfyUI'), source = join(directory, 'source'), data = join(directory, 'data');
  await mkdir(join(root, 'custom_nodes'), { recursive: true }); await mkdir(source); await mkdir(data);
  await writeFile(join(root, 'main.py'), '# fixture; never execute\n');
  await writeFile(join(source, '__init__.py'), '# inert source fixture\n');
  await writeFile(join(directory, 'manifest.json'), JSON.stringify({ test: true, purpose: 'Isolated owner review/digest/copy integration; no production model, asset or registration.', source, destination: join(root, 'custom_nodes', 'fixture-source'), assetIds: [], sourceIds: [], preserveEvidence: true }, null, 2));
  let commandCalls = 0;
  const environment = { id: environmentId, root, python: process.execPath, url: 'http://127.0.0.1:1' };
  const manager = await createComfyManagement({ dir: data, getEnv(id) { if (id !== environmentId) throw Object.assign(new Error('Unknown fixture environment.'), { statusCode: 404 }); return environment; }, saveEnvironments() {}, log() {}, commandRunner() { commandCalls++; throw new Error('No external execution permitted in this test.'); } });
  t.after(() => manager.close());
  const client = () => ({ async request(request) { const response = await manager.handle({ method: request.method || 'GET', path: request.path, body: request.body || {} }); if (!response) throw new Error('Unexpected route.'); return response.data; } });
  const review = await tool(client(), 'comfy_source_install_review').execute({ environmentId, kind: 'local', source, name: 'fixture-source' });
  assert.equal(review.intent.kind, 'node-local-install');
  assert.equal(review.intent.fileCount, 1);
  assert.equal(review.intent.dependencyInstallation, false);
  const input = { environmentId, planId: review.planId, expectedReviewDigest: review.reviewDigest };
  const definition = tool(client(), 'comfy_source_install_apply');
  assert.deepEqual(await definition.prepareApproval(input), review);
  await assert.rejects(definition.execute({ ...input, expectedReviewDigest: '0'.repeat(64) }), error => error.statusCode === 409);
  await assert.rejects(manager.operations.applyAction(environmentId, { planId: review.planId, expectedReviewDigest: '0'.repeat(64) }), error => error.statusCode === 409, 'owner enforces digest even if adapter preflight is bypassed');
  const started = await definition.execute(input);
  assert.ok(started.id);
  for (let attempt = 0; attempt < 200 && manager.hasActiveAction(environmentId); attempt++) await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(manager.hasActiveAction(environmentId), false, 'isolated source copy must settle within one second');
  const legacy = await manager.operations.reviewAction(environmentId, { kind: 'node-local-install', source, name: 'fixture-legacy' });
  assert.ok((await manager.operations.applyAction(environmentId, { planId: legacy.id })).id, 'existing UI requests without a digest retain their owner contract');
  await manager.close();
  assert.equal(await readFile(join(root, 'custom_nodes', 'fixture-source', '__init__.py'), 'utf8'), '# inert source fixture\n');
  assert.equal(await readFile(join(root, 'custom_nodes', 'fixture-legacy', '__init__.py'), 'utf8'), '# inert source fixture\n');
  assert.equal(commandCalls, 0);
  assert.equal(await readFile(join(source, '__init__.py'), 'utf8'), '# inert source fixture\n');
});

test('managed installation projections omit logs/owner tokens and exact review ID survives a different executor client', async () => {
  const review = { reviewId: planId, expiresAt: Date.now() + 600000, target: localFolder, root: localFolder + '/ComfyUI', name: 'Fixture Comfy', profile: 'cpu', port: 8188, comfyVersion: '0.42.0', steps: [{ id: 'source', label: 'Source', raw: 'private-fixture' }], ownerToken: 'private-fixture', software: { apiKey: 'private-fixture' } };
  const proof = { reviewId: planId, reviewDigest: 'a'.repeat(64), expiresAt: review.expiresAt, intent: { ...review, downloadAndInstall: true, packageCodeExecution: true, modelsIncluded: false } };
  const reviewer = fixture(request => request.path.includes('/reviews/') ? proof : review);
  const receipt = await tool(reviewer, 'comfy_managed_setup_review').execute({ target: localFolder, name: 'Fixture Comfy', port: 8188, profile: 'cpu' });
  assert.equal(receipt.reviewId, planId);
  assert.doesNotMatch(JSON.stringify(receipt), /private-fixture|ownerToken|apiKey/);
  const executor = fixture(request => request.path.includes('/reviews/') ? proof : { id: jobId, reviewId: planId, status: 'queued', ownerToken: 'private-fixture', output: 'private-fixture' });
  const definition = tool(executor, 'comfy_managed_setup_start'), input = { reviewId: receipt.reviewId, expectedReviewDigest: receipt.reviewDigest };
  assert.equal((await definition.prepareApproval(input)).intent.target, localFolder);
  const result = await definition.execute(input);
  assert.deepEqual(executor.calls.at(-1).request.body, input);
  assert.equal(result.outputOmitted, true);
  assert.doesNotMatch(JSON.stringify(result), /private-fixture|ownerToken|"output":/);
});

test('default managed setup rechecks the exact destination/profile digest before install admission', async () => {
  const info = { supported: true, defaults: { target: localFolder, name: 'Fixture', port: 8188, profile: 'cpu' }, profiles: [{ id: 'cpu', label: 'CPU' }], jobs: [] };
  const http = fixture(request => request.path.endsWith('/prepare-default') ? { id: jobId, status: 'queued' } : info);
  const snapshot = await tool(http, 'comfy_managed_setup_read').execute({});
  await tool(http, 'comfy_managed_setup_prepare_default').execute({ expectedDefaultsDigest: snapshot.defaultsDigest, retryAccelerators: true });
  assert.deepEqual(http.calls.at(-1).request.body, { retryAccelerators: true });
  info.defaults.port = 8189;
  const before = http.calls.filter(item => item.request.method === 'POST').length;
  await assert.rejects(tool(http, 'comfy_managed_setup_prepare_default').execute({ expectedDefaultsDigest: snapshot.defaultsDigest }), error => error.statusCode === 409);
  assert.equal(http.calls.filter(item => item.request.method === 'POST').length, before);
});

test('execution registry projections preserve revision, default selection and binding without private profiles', async () => {
  const environment = { id: 'comfy:' + environmentId, adapterId: 'comfy', environmentId, name: 'Fixture', availability: 'registered', capabilities: { image: { state: 'supported' } }, profile: { apiKey: 'private-fixture' }, endpoint: 'private-fixture' };
  const selection = { registryId: environment.id, revision: 4, appliesTo: 'new-execution', environment };
  const listed = await tool(fixture({ items: [environment], default: selection }), 'execution_environments_list').execute({});
  assert.equal(listed.default.revision, 4);
  assert.equal(listed.default.environment.environmentId, environmentId);
  assert.doesNotMatch(JSON.stringify(listed), /private-fixture|apiKey|"profile"|endpoint/);
  const current = await tool(fixture({ binding: { registryId: environment.id, adapterId: 'comfy', environmentId, profile: { token: 'private-fixture' } }, runtimeState: 'ready', capabilities: { image: { state: 'supported' } } }), 'execution_capabilities').execute({ registryId: environment.id, refresh: true });
  assert.equal(current.binding.registryId, environment.id);
  assert.equal(current.runtimeState, 'ready');
  assert.doesNotMatch(JSON.stringify(current), /private-fixture|token|"profile"/);
});

test('fixed PUT and DELETE requests pass through the real HTTP client without raw route input', async () => {
  const calls = [];
  const http = createAwiwHttpClient({ fetchImpl: async (url, options) => { calls.push({ url, options }); return Response.json(options.method === 'PUT' ? { registryId: 'comfy:' + environmentId, revision: 5, environment: { adapterId: 'comfy', environmentId } } : { removed: true }); } });
  try {
    const changed = await tool(http, 'execution_default_set').execute({ adapterId: 'comfy', environmentId, revision: 4 });
    assert.equal(changed.revision, 5);
    assert.equal(calls[0].options.method, 'PUT');
    assert.deepEqual(JSON.parse(calls[0].options.body), { adapterId: 'comfy', environmentId, revision: 4 });
    const removed = await tool(http, 'saved_workflow_remove').execute({ workflowId: 'fixture-workflow' });
    assert.equal(removed.removed, true);
    assert.equal(calls[1].options.method, 'DELETE');
    assert.equal(calls[1].url, 'http://127.0.0.1:4173/api/comfy/workflows/fixture-workflow');
  } finally { await http.close(); }
});

test('model inventory check is an explicit indexing mutation and validates exact component selection', async () => {
  const http = fixture({ bundle: { id: 'fixture', name: 'Fixture', components: [] }, inventory: { configSource: 'preset', hasWarnings: false }, checkedAt: '2026-10-19T00:00:00.000Z', apiKey: 'private-fixture' });
  const input = { environmentId, bundleId: 'fixture', files: [{ componentId: 'model', variantId: 'int8' }], folderPath: localFolder };
  const definition = tool(http, 'model_hub_inventory_check');
  assert.equal(definition.annotations.readOnlyHint, false);
  const result = await definition.execute(input);
  assert.deepEqual(http.calls[0].request.body, input);
  assert.equal(http.calls[0].request.path, '/api/comfy/model-hub/inventory/check');
  assert.doesNotMatch(JSON.stringify(result), /private-fixture|apiKey/);
  await assert.rejects(definition.execute({ ...input, files: [...input.files, ...input.files] }));
});

test('material review/import routes preserve selected item IDs and return scrubbed durable receipts', async () => {
  const proof = { reviewId: planId, reviewDigest: 'a'.repeat(64), intent: { source: { environmentId: 'source-env', root: localFolder }, target: { environmentId, root: localFolder + '/target' }, items: [{ id: sessionId, kind: 'models', name: 'Checkpoints', path: localFolder, copyDestination: localFolder + '/copy' }], warnings: ['Original files preserved.'], originalsPreserved: true } };
  const http = fixture(request => request.path.includes('/reviews/') ? proof : request.path.endsWith('/receipts') ? { items: [{ id: jobId, reviewId: planId, status: 'complete' }] } : { id: planId, sourceEnvironmentId: 'source-env', targetEnvironmentId: environmentId, items: [{ id: sessionId, kind: 'models', name: 'Checkpoints', path: 'private-fixture', sourceIdentity: 'private-fixture' }], warnings: ['Original files preserved.'], ownerToken: 'private-fixture' });
  const receipt = await tool(http, 'comfy_materials_review').execute({ sourceEnvironmentId: 'source-env', targetEnvironmentId: environmentId });
  assert.equal(receipt.intent.items[0].id, sessionId);
  assert.doesNotMatch(JSON.stringify(receipt), /private-fixture|ownerToken|sourceIdentity/);
  const items = [{ id: sessionId, mode: 'link' }];
  const input = { reviewId: planId, expectedReviewDigest: receipt.reviewDigest, items }, definition = tool(http, 'comfy_materials_apply');
  const displayed = await definition.prepareApproval(input);
  assert.equal(displayed.intent.items[0].mode, 'link');
  assert.equal(displayed.intent.items[0].destination, localFolder);
  await definition.execute(input);
  assert.deepEqual(http.calls.at(-1).request.body, input);
  const history = await tool(http, 'comfy_materials_receipts_list').execute({});
  assert.equal(history.items[0].status, 'complete');
});

test('managed and material owner reviews bind approval metadata to immutable plan digests without running installation/import', async t => {
  const directory = await ensureDevelopmentDirectory(process.cwd(), 'app-wide-mcp-2026-10-19', 'management-review-owner-tests', randomUUID());
  const setupDir = join(directory, 'setup-data'); await mkdir(setupDir);
  let installs = 0;
  const setup = await createComfyManagedSetup({ dir: setupDir, appRoot: directory, platform: 'win32', arch: 'x64',
    provision: { async checkPort() {}, async tools() { installs++; } }, getEnvironments: () => [] });
  t.after(() => setup.close());
  const client = handle => ({ async request(request) { return (await handle({ method: request.method || 'GET', path: request.path, body: request.body || {} })).data; } });
  const setupClient = () => client(setup.handle);
  const review = await tool(setupClient(), 'comfy_managed_setup_review').execute({ target: join(directory, 'managed-runtime'), name: 'Fixture managed', port: 8199, profile: 'cpu' });
  const input = { reviewId: review.reviewId, expectedReviewDigest: review.reviewDigest }, start = tool(setupClient(), 'comfy_managed_setup_start');
  assert.equal((await start.prepareApproval(input)).intent.target, join(directory, 'managed-runtime'));
  await assert.rejects(start.prepareApproval({ ...input, expectedReviewDigest: '0'.repeat(64) }), error => error.statusCode === 409);
  await assert.rejects(start.execute({ ...input, expectedReviewDigest: '0'.repeat(64) }), error => error.statusCode === 409);
  await assert.rejects(setup.handle({ method: 'POST', path: '/api/comfy/setup/managed/start', body: { ...input, expectedReviewDigest: '0'.repeat(64) } }), error => error.statusCode === 409);
  assert.equal(installs, 0);
  const sourceRoot = join(directory, 'source'), targetRoot = join(directory, 'target'), migrationData = join(directory, 'migration-data');
  await mkdir(join(sourceRoot, 'models', 'checkpoints'), { recursive: true }); await mkdir(targetRoot); await mkdir(migrationData);
  await writeFile(join(sourceRoot, 'models', 'checkpoints', 'fixture.safetensors'), 'inert fixture bytes');
  const envs = [{ id: 'source-env', name: 'Source', root: sourceRoot, python: process.execPath, url: 'http://127.0.0.1:1' }, { id: 'target-env', name: 'Target', root: targetRoot, python: process.execPath, url: 'http://127.0.0.1:2' }];
  let imported = 0;
  const migration = await createComfyEnvironmentMigration({ dataDir: migrationData, getEnvironment: id => envs.find(item => item.id === id), library: { async addSource() { imported++; } } });
  t.after(() => migration.close());
  const migrationClient = () => client(migration.handle);
  const materials = await tool(migrationClient(), 'comfy_materials_review').execute({ sourceEnvironmentId: 'source-env', targetEnvironmentId: 'target-env' });
  const selected = { reviewId: materials.reviewId, expectedReviewDigest: materials.reviewDigest, items: [{ id: materials.intent.items[0].id, mode: 'copy' }] };
  const apply = tool(migrationClient(), 'comfy_materials_apply'), approval = await apply.prepareApproval(selected);
  assert.equal(approval.intent.source.root, sourceRoot);
  assert.equal(approval.intent.target.root, targetRoot);
  assert.equal(approval.intent.items[0].mode, 'copy');
  assert.match(approval.intent.items[0].destination, /model-library/);
  await assert.rejects(apply.prepareApproval({ ...selected, expectedReviewDigest: '0'.repeat(64) }), error => error.statusCode === 409);
  await assert.rejects(apply.execute({ ...selected, expectedReviewDigest: '0'.repeat(64) }), error => error.statusCode === 409);
  await assert.rejects(migration.handle({ method: 'POST', path: '/api/comfy/migration/apply', body: { ...selected, expectedReviewDigest: '0'.repeat(64) } }), error => error.statusCode === 409);
  assert.equal(imported, 0);
  await writeFile(join(directory, 'manifest.json'), JSON.stringify({ test: true, purpose: 'Owner review metadata and wrong-digest rejection; no actual runtime install or materials import.', directory, assetIds: [], sourceIds: [], preserveEvidence: true }, null, 2));
});
