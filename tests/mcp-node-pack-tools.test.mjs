import test from 'node:test';
import assert from 'node:assert/strict';
import * as z from 'zod/v4';
import { createNodePackTools } from '../mcp/node-pack-tools.mjs';

const environmentId = 'fixture-environment', reviewId = 'abcdef11-1111-4111-8111-111111111111';
const privateValue = 'node-pack-private-token C:/private/ComfyUI/private-prompt.txt';
const suffixes = ['status', 'install', 'update_preview', 'update_apply'];
const prefix = `/api/comfy/environments/${environmentId}/node-pack/mcp`;
const inputs = Object.fromEntries(suffixes.map(suffix => [suffix, { environmentId, ...(suffix === 'update_apply' ? { reviewId } : {}) }]));
const status = patch => ({ environmentId, state: 'missing', runtime: 'stopped', loaded: false, canInstall: true, canUpdate: false,
  restartRequired: false, bundleVersion: '1.2.3', installedVersion: null, issueCodes: ['nodes-missing'], ...patch });
const installed = patch => status({ state: 'installed', canInstall: false, restartRequired: true, installedVersion: '1.2.3',
  issueCodes: ['restart-required'], ...patch });
const review = patch => ({ environmentId, reviewId, expiresAt: '2026-10-02T00:10:00.000Z', fromVersion: '1.2.2', toVersion: '1.2.3',
  addedFileCount: 1, changedFileCount: 2, removedFileCount: 1, preservedUserPromptCount: 3, ...patch });
const find = (tools, suffix) => { const result = tools.find(tool => tool.name === 'awiw_comfy_node_pack_' + suffix); assert.ok(result, suffix); return result; };
const poisoned = value => ({ ...value, path: privateValue, targetPath: privateValue, backupPath: privateValue, root: privateValue,
  token: privateValue, reason: privateValue, raw: privateValue, changedFiles: [privateValue], preservedFiles: [privateValue] });
const publicOnly = value => assert.doesNotMatch(JSON.stringify(value), /node-pack-private-token|private-prompt|"(?:path|targetPath|backupPath|root|token|reason|raw|changedFiles|preservedFiles)":/);
const unsupported = error => error.statusCode === 502 && error.message === 'The AWIW node-pack summary is unsupported.';

test('AWIW node-pack grant is independent and literal true; discovery performs no HTTP', () => {
  const http = { request() { assert.fail('Discovery cannot make a request.'); } };
  const defaults = ['awiw_comfy_node_pack_status'];
  assert.deepEqual(createNodePackTools(http).map(tool => tool.name), defaults);
  for (const allowComfyNodePack of [false, 'true', 1, 0, null, {}, []])
    assert.deepEqual(createNodePackTools(http, { allowComfyNodePack }).map(tool => tool.name), defaults);
  assert.deepEqual(createNodePackTools(http, { allowComfyMaintenance: true, allowRuntimeControl: true, allowExecution: true,
    allowComfyEnvironments: true, allowSettingsWrite: true }).map(tool => tool.name), defaults);
  const tools = createNodePackTools(http, { allowComfyNodePack: true });
  assert.deepEqual(tools.map(tool => tool.name), suffixes.map(suffix => 'awiw_comfy_node_pack_' + suffix));
  for (const suffix of suffixes) assert.deepEqual(find(tools, suffix).annotations, { readOnlyHint: suffix === 'status',
    destructiveHint: suffix === 'update_apply', idempotentHint: ['status', 'install'].includes(suffix), openWorldHint: false });
  assert.match(find(tools, 'status').description, /files on disk from loaded nodes/);
  assert.match(find(tools, 'install').description, /never overwritten/);
  assert.match(find(tools, 'update_preview').description, /private prompt filenames remain omitted/i);
  assert.match(find(tools, 'update_apply').description, /not replay-safe/);
});

test('schemas accept only named environment operations and an exact reviewed update UUID', () => {
  const tools = createNodePackTools({}, { allowComfyNodePack: true });
  for (const suffix of suffixes) {
    const schema = z.toJSONSchema(find(tools, suffix).inputSchema);
    assert.equal(schema.type, 'object'); assert.equal(schema.additionalProperties, false);
    assert.deepEqual(Object.keys(schema.properties), suffix === 'update_apply' ? ['environmentId', 'reviewId'] : ['environmentId']);
    assert.doesNotMatch(JSON.stringify(schema), /"(?:url|path|token|command|root|method|headers|scope)":/);
  }
});

test('each tool selects the safe HTTP route, fixed method/body and caller cancellation signal', async () => {
  const calls = [], signal = new AbortController().signal;
  const tools = createNodePackTools({ async request(request, options) {
    calls.push({ request, signal: options.signal });
    if (request.path.endsWith('/preview')) return review();
    if (request.path.endsWith('/install')) return installed({ installedNow: true });
    if (request.path.endsWith('/update')) return installed({ updatedNow: true, backupAvailable: true, previousVersion: '1.2.2' });
    return status();
  } }, { allowComfyNodePack: true });
  for (const suffix of suffixes) publicOnly(await find(tools, suffix).execute(inputs[suffix], { signal }));
  assert.deepEqual(calls.map(call => call.request), [
    { path: prefix }, { method: 'POST', path: prefix + '/install', body: {} },
    { method: 'POST', path: prefix + '/update/preview', body: {} },
    { method: 'POST', path: prefix + '/update', body: { reviewId } },
  ]);
  assert.ok(calls.every(call => call.signal === signal));
});

test('malformed identity, review, private fields and arbitrary controls fail before HTTP', async () => {
  let calls = 0;
  const tools = createNodePackTools({ async request() { calls++; return {}; } }, { allowComfyNodePack: true });
  for (const suffix of suffixes) {
    for (const id of ['', '../environment', 'env/other', 'env%2Fother', 'env\\other', 'env\n', 'env\u200b', '\ud800',
      'a'.repeat(201), null, undefined, 1]) await assert.rejects(find(tools, suffix).execute({ ...inputs[suffix], environmentId: id }));
    for (const extra of [{ url: 'https://other.example' }, { path: privateValue }, { token: privateValue }, { command: privateValue },
      { root: privateValue }, { method: 'POST' }, { headers: {} }, { scope: true }, { beforeCommit: true }])
      await assert.rejects(find(tools, suffix).execute({ ...inputs[suffix], ...extra }));
  }
  for (const id of ['', 'not-a-review', reviewId.toUpperCase(), reviewId + '\n', '../review', null, undefined, 1])
    await assert.rejects(find(tools, 'update_apply').execute({ environmentId, reviewId: id }));
  for (const suffix of ['status', 'install', 'update_preview']) await assert.rejects(find(tools, suffix).execute({ environmentId, reviewId }));
  assert.equal(calls, 0);
});

test('defensive projections omit paths, raw errors and private prompt filenames from every receipt', async () => {
  let response;
  const tools = createNodePackTools({ async request() { return poisoned(response); } }, { allowComfyNodePack: true });
  response = status(); assert.deepEqual(await find(tools, 'status').execute(inputs.status), status());
  response = status({ state: 'unavailable', runtime: 'unknown', loaded: null, canInstall: false, bundleVersion: null,
    issueCodes: ['local-installation-required'] });
  assert.deepEqual(await find(tools, 'status').execute(inputs.status), response);
  response = status({ state: 'installed', runtime: 'running', loaded: true, canInstall: false,
    installedVersion: '1.2.3', issueCodes: ['runtime-running'] });
  assert.deepEqual(await find(tools, 'status').execute(inputs.status), response);
  response = review(); assert.deepEqual(await find(tools, 'update_preview').execute(inputs.update_preview), review());
  response = installed({ installedNow: false }); assert.deepEqual(await find(tools, 'install').execute(inputs.install), response);
  response = installed({ updatedNow: true, backupAvailable: true, previousVersion: '1.2.2' });
  assert.deepEqual(await find(tools, 'update_apply').execute(inputs.update_apply), response);
});

test('unsupported status identities, states, types, readiness and issue codes fail closed', async () => {
  let response;
  const tools = createNodePackTools({ async request() { return response; } }, { allowComfyNodePack: true });
  for (const patch of [{ environmentId: 'other' }, { state: 'ready' }, { runtime: 'starting' }, { loaded: 'false' },
    { loaded: null }, { canInstall: 1 }, { canUpdate: true }, { restartRequired: null }, { bundleVersion: privateValue },
    { bundleVersion: 'a'.repeat(101) }, { installedVersion: '\ud800' }, { issueCodes: [privateValue] },
    { issueCodes: ['nodes-missing', 'nodes-missing'] }, { issueCodes: null },
    { runtime: 'running', loaded: true }, { runtime: 'unknown', loaded: false, canInstall: false },
    { state: 'unavailable', runtime: 'unknown', loaded: null, canInstall: false, restartRequired: true }]) {
    response = status(patch); await assert.rejects(find(tools, 'status').execute(inputs.status), unsupported);
  }
  for (const value of [null, [], 'summary', 1]) {
    response = value; await assert.rejects(find(tools, 'status').execute(inputs.status), unsupported);
  }
});

test('review and action completeness, counts and identity cannot be broadened by newer owner fields', async () => {
  let response;
  const tools = createNodePackTools({ async request() { return response; } }, { allowComfyNodePack: true });
  for (const patch of [{ environmentId: 'other' }, { reviewId: '../review' }, { expiresAt: 'tomorrow' },
    { expiresAt: '2026-02-30T00:00:00.000Z' }, { fromVersion: null }, { toVersion: privateValue },
    { addedFileCount: 10001 }, { changedFileCount: -1 }, { removedFileCount: 0.5 }, { preservedUserPromptCount: 12001 },
    { changedFileCount: 10000, addedFileCount: 1 }]) {
    response = review(patch); await assert.rejects(find(tools, 'update_preview').execute(inputs.update_preview), unsupported);
  }
  for (const patch of [{ installedNow: 1 }, { environmentId: 'other' }, { state: 'missing' }, { canInstall: true },
    { runtime: 'running', loaded: true }, { canUpdate: true }]) {
    response = installed({ installedNow: true, ...patch }); await assert.rejects(find(tools, 'install').execute(inputs.install), unsupported);
  }
  for (const patch of [{ updatedNow: null }, { backupAvailable: undefined }, { previousVersion: privateValue }]) {
    response = installed({ updatedNow: true, backupAvailable: true, previousVersion: '1.2.2', ...patch });
    await assert.rejects(find(tools, 'update_apply').execute(inputs.update_apply), unsupported);
  }
});

test('owner errors retain their status and never turn into a successful action receipt', async () => {
  const error = Object.assign(new Error('A reviewed update is stale.'), { statusCode: 409 });
  const tools = createNodePackTools({ async request() { throw error; } }, { allowComfyNodePack: true });
  for (const suffix of suffixes) await assert.rejects(find(tools, suffix).execute(inputs[suffix]), thrown => thrown === error);
});
