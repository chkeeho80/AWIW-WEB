import test from 'node:test';
import assert from 'node:assert/strict';
import { createComfyManagementTools } from '../mcp/comfy-management-tools.mjs';
import { createAwiwTools } from '../mcp/tools.mjs';
import { createAwiwHttpClient } from '../mcp/awiw-http-client.mjs';

const environmentId = 'env-fixture', jobId = '11111111-1111-4111-8111-111111111111', packageId = 'fixture.nodes';
const stamp = '2026-10-02T00:00:00.000Z', revision = 'a'.repeat(64);
const privateValue = 'management-private-fixture C:/private/python.exe token=fixture-secret';
const names = ['management_read', 'management_jobs_list', 'management_job_get', 'management_job_log_read', 'registry_search', 'registry_package_get'];
const inputs = { management_read: { environmentId }, management_jobs_list: { environmentId },
  management_job_get: { environmentId, jobId }, management_job_log_read: { environmentId, jobId },
  registry_search: { environmentId, query: 'Fixture' }, registry_package_get: { environmentId, packageId } };
const find = (tools, name) => { const tool = tools.find(item => item.name === 'awiw_comfy_' + name); assert.ok(tool, name); return tool; };
const rejected = error => error.statusCode === 502;
const operation = patch => ({ runtime: { state: 'stopped', owned: false }, blocker: null, canReview: true, canApply: true, ...patch });
const update = patch => ({ state: 'available', availability: 'available', reasonCode: 'update_available', latestVersion: '1.2.3', canReview: true, hasError: false, ...patch });
const core = patch => ({ id: 'core', name: 'ComfyUI', version: '0.3.0', revision: 'b'.repeat(40), git: true, dirty: false, update: update(), ...patch });
const node = patch => ({ id: '.disabled/Fixture node', name: 'Fixture node', disabled: true, linked: false, conflict: false,
  sourceKind: 'registry', registryId: packageId, version: '1.0.0', revision: 'c'.repeat(40), git: true, dirty: false,
  update: update({ state: 'excluded', availability: 'unknown', reasonCode: 'local_changes', canReview: false }), textTruncated: false, ...patch });
const component = patch => ({ name: 'torch', version: '2.8.0+cu128', status: 'installed', updateMode: 'preserved-runtime', textTruncated: false, ...patch });
const inventory = patch => ({ environmentId, installed: true, core: core(), nodes: [node()], nodeCount: 1, offset: 0, limit: 30,
  nextOffset: null, hasMore: false, nodesTruncated: false, components: [component()], componentCount: 1, componentsTruncated: false,
  check: { checkedAt: stamp, rowCount: 2 }, operation: operation(), ...patch });
const job = patch => ({ id: jobId, environmentId, kind: 'core-update', status: 'complete', startedAt: stamp, finishedAt: stamp,
  canCancel: true, cancelRequested: false, hasError: false, recovery: 'retained', stage: null, ...patch });
const jobs = patch => ({ environmentId, jobs: [job()], retainedLimit: 40, operation: operation(), ...patch });
const jobDetail = patch => ({ environmentId, job: job(), retainedLimit: 40, ...patch });
const log = patch => ({ environmentId, jobId, status: 'complete', revision, offset: 0, limit: 8000, text: 'hello', totalLength: 5,
  nextOffset: null, hasMore: false, complete: true, retainedLimit: 60000, retainedMayBeTruncated: false, ...patch });
const registryNode = patch => ({ id: packageId, name: 'Fixture package', description: 'Published package header',
  publisher: { id: 'fixture-creator', name: 'Fixture creator' }, textTruncated: false, ...patch });
const registryVersion = patch => ({ version: '1.2.3', status: 'NodeVersionStatusActive', deprecated: false,
  changelog: 'Release notes', dependencyCount: 2, textTruncated: false, ...patch });
const registrySearch = patch => ({ environmentId, query: 'Fixture', nodes: [registryNode()], total: 1, nodesTruncated: false, ...patch });
const registryPackage = patch => ({ environmentId, package: registryNode(), versions: [registryVersion()], versionCount: 1,
  versionsTruncated: false, selectedVersion: null, includedNodes: [], includedNodeCount: 0,
  includedNodesTruncated: false, includedNodesUnavailable: false, ...patch });
const poison = value => Array.isArray(value) ? value.map(poison) : value && typeof value === 'object'
  ? { ...Object.fromEntries(Object.entries(value).map(([key, item]) => [key, poison(item)])), path: privateValue, python: privateValue,
    target: privateValue, commands: [[privateValue]], output: privateValue, error: privateValue, apiKey: privateValue, repository: privateValue } : value;
const assertPublic = value => assert.doesNotMatch(JSON.stringify(value), /management-private-fixture|private\/python|fixture-secret|"(?:path|python|target|commands|output|error|apiKey|repository|pid)":/);
const maxLabel = budget => { let result = ''; for (const character of '😀"\\한\ud800'.repeat(budget)) {
  if (Buffer.byteLength(JSON.stringify(result + character)) - 2 > budget) break; result += character;
} return result; };

test('all six Comfy management tools are independent read-only operations with Registry-only remote hints', () => {
  const http = { request() { throw Error('Discovery must not read the owner.'); } };
  const expected = names.map(name => 'awiw_comfy_' + name);
  assert.deepEqual(createComfyManagementTools(http).map(tool => tool.name), expected);
  const allScopes = { allowWorkflowWrite: true, allowExecution: true, allowTaskControl: true, allowRuntimeControl: true,
    allowSettingsWrite: true, allowModelDownloads: true, allowCivitaiDownloads: true, allowCurateWrite: true,
    allowStudioWrite: true, allowStudioSubmit: true, allowUpdatesRefresh: true, allowSourceSync: true };
  for (const options of [{}, allScopes]) {
    const tools = createAwiwTools(http, options);
    assert.deepEqual(tools.filter(tool => expected.includes(tool.name)).map(tool => tool.name), expected);
    for (const name of names) {
      const tool = find(tools, name);
      assert.deepEqual(tool.annotations, { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: name.startsWith('registry_') });
      assert.ok(tool.title); assert.ok(tool.description);
    }
    assert.equal(tools.some(tool => /^awiw_comfy_(?:management|registry)_(?:apply|install|review|update_check|diagnostic|console|cancel|retry)$/.test(tool.name)), false);
  }
  assert.match(find(createComfyManagementTools(http), 'management_job_log_read').description, /local paths|private content/);
});

test('management reads use exact dedicated GET routes, normalized Registry terms and caller signals', async () => {
  const calls = [], signal = new AbortController().signal, base = `/api/comfy/environments/${environmentId}/management/mcp`;
  const tools = createComfyManagementTools({ async request(request, options) {
    calls.push({ request, signal: options.signal });
    if (request.path.endsWith('/log')) return log({ offset: request.query.offset, limit: request.query.limit,
      ...(request.query.offset ? { text: 'llo' } : {}), revision: request.query.revision ?? revision });
    if (request.path.endsWith('/jobs')) return jobs({ jobs: request.query.status ? [job({ status: request.query.status })] : [job()] });
    if (request.path.includes('/jobs/')) return jobDetail();
    if (request.path.endsWith('/registry')) return registrySearch({ query: request.query.query });
    if (request.path.includes('/registry/')) return registryPackage({ selectedVersion: request.query.version ? registryVersion({ version: request.query.version }) : null });
    return inventory({ offset: request.query.offset, limit: request.query.limit, ...(request.query.offset ? { nodes: [] } : {}) });
  } });
  const cases = [
    ['management_read', inputs.management_read, { path: base, query: { offset: 0, limit: 30 } }],
    ['management_read', { environmentId, offset: 5, limit: 1 }, { path: base, query: { offset: 5, limit: 1 } }],
    ['management_jobs_list', inputs.management_jobs_list, { path: base + '/jobs', query: {} }],
    ['management_jobs_list', { environmentId, status: 'failed' }, { path: base + '/jobs', query: { status: 'failed' } }],
    ['management_job_get', inputs.management_job_get, { path: base + '/jobs/' + jobId }],
    ['management_job_log_read', inputs.management_job_log_read, { path: base + '/jobs/' + jobId + '/log', query: { offset: 0, limit: 8000 } }],
    ['management_job_log_read', { environmentId, jobId, offset: 2, limit: 3, revision },
      { path: base + '/jobs/' + jobId + '/log', query: { offset: 2, limit: 3, revision } }],
    ['registry_search', { environmentId, query: '  한국어 ; fixture  ' }, { path: base + '/registry', query: { query: '한국어 ; fixture' } }],
    ['registry_package_get', inputs.registry_package_get, { path: base + '/registry/' + packageId, query: {} }],
    ['registry_package_get', { environmentId, packageId, version: '1.2.3' }, { path: base + '/registry/' + packageId, query: { version: '1.2.3' } }],
  ];
  for (const [name, input] of cases) await find(tools, name).execute(input, { signal });
  assert.deepEqual(calls.map(item => item.request), cases.map(([, , request]) => request));
  assert.ok(calls.every(item => item.signal === signal && !item.request.method && !item.request.body && !item.request.headers));
});

test('strict schemas reject command, path, provider, cursor and unpinned continuation injection before HTTP', async () => {
  let calls = 0;
  const tools = createComfyManagementTools({ async request() { calls++; return {}; } });
  for (const name of names) {
    for (const extra of [{ command: 'run' }, { path: 'C:/private' }, { url: 'https://private.invalid' }, { method: 'POST' },
      { headers: { Authorization: privateValue } }, { body: {} }, { cursor: 'next' }, { view: 'full' }, { retry: true }, { scope: true }])
      await assert.rejects(find(tools, name).execute({ ...inputs[name], ...extra }));
    for (const id of ['', '../env', 'env/other', 'env?query', 'env%2Fother', 'env\n', 'env\r\n', 'x'.repeat(201), '\u0000', '\ud800', null, 1, undefined])
      await assert.rejects(find(tools, name).execute({ ...inputs[name], environmentId: id }));
  }
  for (const name of ['management_job_get', 'management_job_log_read'])
    for (const id of ['', '../job', 'job/other', 'job?query', 'job\n', 'x'.repeat(201), null, undefined])
      await assert.rejects(find(tools, name).execute({ ...inputs[name], jobId: id }));
  for (const offset of [-1, 100001, 1.5, '0', Infinity]) await assert.rejects(find(tools, 'management_read').execute({ environmentId, offset }));
  for (const limit of [0, 101, 1.5, '30', Infinity]) await assert.rejects(find(tools, 'management_read').execute({ environmentId, limit }));
  for (const status of ['cancelled', 'starting', '', null, 1]) await assert.rejects(find(tools, 'management_jobs_list').execute({ environmentId, status }));
  for (const patch of [{ offset: 1 }, { offset: -1 }, { offset: 60001 }, { offset: '0' }, { limit: 0 }, { limit: 16001 },
    { limit: 1.5 }, { revision: revision.toUpperCase() }, { revision: 'a'.repeat(63) }, { revision: revision + '\n' }, { revision: null }])
    await assert.rejects(find(tools, 'management_job_log_read').execute({ environmentId, jobId, ...patch }));
  for (const query of ['', ' ', 'a', ' a ', 'x'.repeat(201), 'aa\n', 'aa\u0085', 'aa\u200b', 'aa\ud800', null, 1])
    await assert.rejects(find(tools, 'registry_search').execute({ environmentId, query }));
  for (const id of ['', '../package', 'a/b', 'a?query', 'a%2Fpath', 'package\n', '.hidden', 'x'.repeat(181), undefined])
    await assert.rejects(find(tools, 'registry_package_get').execute({ environmentId, packageId: id }));
  for (const version of ['', 'v1.2.3', 'latest', '1.2', '1.2.3+cpu', '1.2.3/path', '1.2.3\n', '1'.repeat(101) + '.2.3', null])
    await assert.rejects(find(tools, 'registry_package_get').execute({ environmentId, packageId, version }));
  assert.equal(calls, 0);
  assert.equal(find(tools, 'management_read').inputSchema.safeParse({ environmentId, offset: 100000, limit: 100 }).success, true);
  assert.equal(find(tools, 'management_job_log_read').inputSchema.safeParse({ environmentId, jobId, offset: 60000, limit: 16000, revision }).success, true);
});

test('inventory preserves exact paged node identities and cached Core/node comparisons without exposing private source fields', async () => {
  let response = poison(inventory());
  const tools = createComfyManagementTools({ async request() { return response; } });
  const first = await find(tools, 'management_read').execute(inputs.management_read);
  assertPublic(first); assert.equal(first.core.update.state, 'available'); assert.equal(first.nodes[0].update.reasonCode, 'local_changes');
  assert.equal(first.nodes[0].disabled, true); assert.equal(first.nodes[0].registryId, packageId);
  const fullId = '.disabled/' + '한'.repeat(255);
  response = poison(inventory({ nodes: [node({ id: fullId, name: maxLabel(96), textTruncated: true })], nodeCount: 512,
    offset: 511, limit: 1, nodesTruncated: true }));
  const last = await find(tools, 'management_read').execute({ environmentId, offset: 511, limit: 1 });
  assert.equal(last.nodes[0].id, fullId); assert.equal(last.hasMore, false); assert.equal(last.nextOffset, null); assert.equal(last.nodesTruncated, true);
  response = inventory({ installed: false, core: null, nodes: [], nodeCount: 0, components: [], componentCount: 0, check: null });
  assert.equal((await find(tools, 'management_read').execute(inputs.management_read)).installed, false);
  for (const state of ['failed', 'interrupted']) {
    response = inventory({ operation: operation({ runtime: { state, owned: false } }) });
    assert.equal((await find(tools, 'management_read').execute(inputs.management_read)).operation.runtime.state, state);
  }
  for (const patch of [{ environmentId: 'other' }, { nodeCount: 0 }, { offset: 1 }, { limit: 1 }, { hasMore: true }, { nextOffset: 1 },
    { nodes: [node(), node()] }, { nodes: [node({ id: 'C:/private/node' })] }, { nodes: [node({ id: '\u0000' })] },
    { nodes: [node({ name: 'x'.repeat(97) })] }, { nodes: [node({ sourceKind: 'remote' })] },
    { nodes: [node({ version: 'C:/python.exe' })] }, { nodes: [node({ version: '1.2.3\n' })] },
    { core: core({ revision: 'a'.repeat(40) + '\n' }) }, { core: core({ update: update({ state: 'failed', hasError: false }) }) },
    { componentCount: 0 }, { componentsTruncated: true }, { check: { checkedAt: 'not-a-date', rowCount: 2 } },
    { operation: operation({ blocker: { kind: 'runtime', code: 'console_busy' } }) }]) {
    response = inventory(patch); await assert.rejects(find(tools, 'management_read').execute(inputs.management_read), rejected);
  }
});

test('retained management jobs enforce exact environment/job ownership and requested status without logs or commands', async () => {
  let response = poison(jobs()); const tools = createComfyManagementTools({ async request() { return response; } });
  assertPublic(await find(tools, 'management_jobs_list').execute(inputs.management_jobs_list));
  response = poison(jobDetail()); assertPublic(await find(tools, 'management_job_get').execute(inputs.management_job_get));
  for (const patch of [{ environmentId: 'other' }, { retainedLimit: 41 }, { jobs: Array.from({ length: 41 }, (_, i) => job({ id: 'job_' + i })) },
    { jobs: [job(), job()] }, { jobs: [job({ environmentId: 'other' })] }, { jobs: [job({ status: 'cancelled' })] },
    { jobs: [job({ kind: 'arbitrary' })] }, { jobs: [job({ startedAt: 'not-a-date' })] }, { jobs: [job({ canCancel: 'true' })] },
    { jobs: [job({ recovery: privateValue })] }, { jobs: [job({ stage: 'run-command' })] }]) {
    response = jobs(patch); await assert.rejects(find(tools, 'management_jobs_list').execute(inputs.management_jobs_list), rejected);
  }
  response = jobs(); await assert.rejects(find(tools, 'management_jobs_list').execute({ environmentId, status: 'failed' }), rejected);
  for (const patch of [{ environmentId: 'other' }, { job: job({ id: 'other-job' }) }, { job: job({ environmentId: 'other' }) }]) {
    response = jobDetail(patch); await assert.rejects(find(tools, 'management_job_get').execute(inputs.management_job_get), rejected);
  }
});

test('explicit management log pages pin the redacted buffer and preserve Unicode without guessed offsets or false completion', async () => {
  let response = log({ text: 'a😀', totalLength: 5, limit: 2, nextOffset: 3, hasMore: true, complete: false });
  const tools = createComfyManagementTools({ async request() { return response; } });
  const first = await find(tools, 'management_job_log_read').execute({ environmentId, jobId, limit: 2 });
  assert.equal(first.text, 'a😀'); assert.equal(first.nextOffset, 3);
  response = poison(log({ text: 'bc', totalLength: 5, offset: 3, limit: 2 }));
  const last = await find(tools, 'management_job_log_read').execute({ environmentId, jobId, offset: 3, limit: 2, revision: first.revision });
  assert.equal(first.text + last.text, 'a😀bc'); assert.equal(last.complete, true); assertPublic(last);
  response = log({ status: 'running', complete: false, text: 'C:/private diagnostic content', totalLength: 29 });
  const active = await find(tools, 'management_job_log_read').execute(inputs.management_job_log_read);
  assert.equal(active.hasMore, false); assert.equal(active.complete, false); assert.match(active.text, /private diagnostic/);
  response = log({ text: '\ud800', totalLength: 1 }); assert.equal((await find(tools, 'management_job_log_read').execute(inputs.management_job_log_read)).text, '\ud800');
  for (const patch of [{ environmentId: 'other' }, { jobId: 'other-job' }, { revision: 'x'.repeat(64) }, { revision: revision + '\n' }, { status: 'unknown' }, { totalLength: 60001 },
    { offset: 1 }, { limit: 1 }, { nextOffset: 5 }, { hasMore: true }, { complete: false }, { retainedLimit: 60001 },
    { retainedMayBeTruncated: undefined }, { text: '', totalLength: 2, hasMore: true, nextOffset: 0, complete: false }]) {
    response = log(patch); await assert.rejects(find(tools, 'management_job_log_read').execute(inputs.management_job_log_read), rejected);
  }
  response = log({ text: 'abc', limit: 2, totalLength: 3 });
  await assert.rejects(find(tools, 'management_job_log_read').execute({ environmentId, jobId, limit: 2 }), rejected);
  response = log({ revision: 'b'.repeat(64) });
  await assert.rejects(find(tools, 'management_job_log_read').execute({ environmentId, jobId, revision }), rejected);
});

test('Registry results preserve package/version selection and honest provider limits while removing URLs, dependencies and raw fields', async () => {
  let response = poison(registrySearch()); const tools = createComfyManagementTools({ async request() { return response; } });
  assertPublic(await find(tools, 'registry_search').execute(inputs.registry_search));
  response = poison(registryPackage({ selectedVersion: registryVersion(), includedNodes: [{ name: 'FixtureNode', displayName: 'Fixture node', textTruncated: false }], includedNodeCount: 1 }));
  const selected = await find(tools, 'registry_package_get').execute({ environmentId, packageId, version: '1.2.3' });
  assertPublic(selected); assert.equal(selected.selectedVersion.dependencyCount, 2); assert.equal(selected.includedNodes[0].name, 'FixtureNode');
  response = registryPackage({ includedNodesUnavailable: true });
  assert.equal((await find(tools, 'registry_package_get').execute(inputs.registry_package_get)).includedNodesUnavailable, true);
  for (const patch of [{ environmentId: 'other' }, { query: 'Different' }, { nodes: [registryNode(), registryNode()] },
    { nodes: Array.from({ length: 31 }, (_, i) => registryNode({ id: 'package-' + i })) }, { total: 0 },
    { total: 2, nodesTruncated: false }, { nodes: [registryNode({ id: '../package' })] },
    { nodes: [registryNode({ description: 'x'.repeat(1025) })] }, { nodes: [registryNode({ publisher: { id: 'x'.repeat(161), name: '' } })] }]) {
    response = registrySearch(patch); await assert.rejects(find(tools, 'registry_search').execute(inputs.registry_search), rejected);
  }
  for (const patch of [{ environmentId: 'other' }, { package: registryNode({ id: 'other-package' }) }, { versionCount: 0 },
    { versions: [registryVersion(), registryVersion()], versionCount: 2 }, { versionsTruncated: true },
    { selectedVersion: registryVersion() }, { versions: [registryVersion({ version: '1.2.3+cpu' })] }, { versions: [registryVersion({ version: '1.2.3\n' })] },
    { versions: [registryVersion({ changelog: 'x'.repeat(2049) })] }, { includedNodeCount: 1 }, { includedNodesTruncated: true }]) {
    response = registryPackage(patch); await assert.rejects(find(tools, 'registry_package_get').execute(inputs.registry_package_get), rejected);
  }
  response = registryPackage({ selectedVersion: registryVersion({ version: '2.0.0' }) });
  await assert.rejects(find(tools, 'registry_package_get').execute({ environmentId, packageId, version: '1.2.3' }), rejected);
});

test('maximum Unicode inventory and Registry pages retain all accepted records within the protocol byte budget', async () => {
  let response; const tools = createComfyManagementTools({ async request() { return response; } });
  const checkBytes = data => assert.ok(Buffer.byteLength(JSON.stringify({ data })) <= 512000);
  response = inventory({ nodes: Array.from({ length: 100 }, (_, i) => node({ id: '.disabled/' + '한'.repeat(250) + String(i).padStart(5, '0'),
    name: maxLabel(96), textTruncated: true, registryId: 'x'.repeat(180), version: 'x'.repeat(80), revision,
    update: update({ latestVersion: 'x'.repeat(80) }) })), nodeCount: 512, limit: 100, nextOffset: 100, hasMore: true, nodesTruncated: true,
    components: Array.from({ length: 100 }, () => component({ name: maxLabel(96), version: 'x'.repeat(80), textTruncated: true })),
    componentCount: 101, componentsTruncated: true });
  const inventoryPage = await find(tools, 'management_read').execute({ environmentId, limit: 100 });
  assert.equal(inventoryPage.nodes.length, 100); assert.equal(inventoryPage.components.length, 100); checkBytes(inventoryPage);
  const header = registryNode({ id: 'x'.repeat(180), name: maxLabel(200), description: maxLabel(1024),
    publisher: { id: maxLabel(160), name: maxLabel(160) }, textTruncated: true });
  response = registrySearch({ nodes: Array.from({ length: 30 }, (_, i) => ({ ...header, id: 'x'.repeat(177) + String(i).padStart(3, '0') })), total: 500, nodesTruncated: true });
  const searchPage = await find(tools, 'registry_search').execute(inputs.registry_search); assert.equal(searchPage.nodes.length, 30); checkBytes(searchPage);
  response = registryPackage({ package: { ...header, id: packageId },
    versions: Array.from({ length: 100 }, (_, i) => registryVersion({ version: '1.2.' + i, status: maxLabel(40), changelog: maxLabel(2048), textTruncated: true })),
    versionCount: 300, versionsTruncated: true,
    includedNodes: Array.from({ length: 100 }, () => ({ name: maxLabel(200), displayName: maxLabel(200), textTruncated: true })),
    includedNodeCount: 100, includedNodesTruncated: true });
  const packagePage = await find(tools, 'registry_package_get').execute(inputs.registry_package_get);
  assert.equal(packagePage.versions.length, 100); assert.equal(packagePage.includedNodes.length, 100); checkBytes(packagePage);
  response = log({ text: '\ud800'.repeat(16000), limit: 16000, totalLength: 60000, nextOffset: 16000, hasMore: true, complete: false, retainedMayBeTruncated: true });
  checkBytes(await find(tools, 'management_job_log_read').execute({ environmentId, jobId, limit: 16000 }));
});

test('management HTTP errors remain sanitized and each explicit read sends only one request', async t => {
  let status = 409, calls = 0;
  const http = createAwiwHttpClient({ fetchImpl: async () => { calls++; return Response.json({ error: privateValue, stack: privateValue }, { status }); } });
  t.after(() => http.close()); const tools = createComfyManagementTools(http);
  for (const code of [400, 401, 403, 404, 409, 413, 429, 499, 502, 503, 504]) {
    status = code;
    for (const name of names) {
      const before = calls;
      await assert.rejects(find(tools, name).execute(inputs[name]), error => {
        assert.equal(error.statusCode, code); assert.doesNotMatch(error.message, /management-private-fixture|fixture-secret|python\.exe/); return true;
      });
      assert.equal(calls, before + 1);
    }
  }
});
