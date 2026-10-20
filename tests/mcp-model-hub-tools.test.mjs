import test from 'node:test';
import assert from 'node:assert/strict';
import { createAwiwTools } from '../mcp/tools.mjs';
import { createAwiwMcpServer } from '../mcp/server.mjs';
import { createAwiwHttpClient } from '../mcp/awiw-http-client.mjs';
import { parseMcpArgs, MCP_HELP } from '../mcp/cli.mjs';

const environmentId = 'env-fixture', bundleId = 'bundle-fixture';
const reviewId = '11111111-1111-4111-8111-111111111111';
const jobId = `job_${reviewId}`;
const file = { componentId: 'model', variantId: 'default', destinationId: 'destination-1' };
const privateValue = 'fixture-private-secret token=fixture-credential C:/fixture-private-path';
const reads = ['model_hub_list', 'model_hub_bundle_get', 'model_hub_jobs_list', 'model_hub_job_get'];
const writes = ['model_hub_download_review', 'model_hub_download_start', 'model_hub_download_cancel'];
const inputs = {
  model_hub_list: { environmentId },
  model_hub_bundle_get: { environmentId, bundleId },
  model_hub_jobs_list: { environmentId },
  model_hub_job_get: { environmentId, jobId },
  model_hub_download_review: { environmentId, bundleId, files: [file] },
  model_hub_download_start: { environmentId, reviewId },
  model_hub_download_cancel: { environmentId, jobId },
};
const find = (tools, name) => {
  const tool = tools.find(item => item.name === `awiw_${name}`);
  assert.ok(tool, `Missing awiw_${name}`);
  return tool;
};

test('Model Hub reads are always discoverable and downloads require only their own literal boolean scope', () => {
  const http = { request() { throw new Error('Discovery must not call HTTP.'); } };
  const allOtherScopes = { allowWorkflowWrite: true, allowExecution: true, allowTaskControl: true,
    allowRuntimeControl: true, allowSettingsWrite: true, allowCivitaiDownloads: true, allowCurateWrite: true, allowStudioWrite: true, allowStudioSubmit: true };
  for (const options of [{}, allOtherScopes]) {
    const tools = createAwiwTools(http, options);
    for (const name of reads) {
      const tool = find(tools, name);
      assert.deepEqual(tool.annotations, { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
      assert.ok(tool.title); assert.ok(tool.description);
    }
    for (const name of writes) assert.equal(tools.some(tool => tool.name === `awiw_${name}`), false);
  }
  const enabled = createAwiwTools(http, { allowModelDownloads: true });
  assert.equal(enabled.length, 84);
  for (const name of writes) {
    const tool = find(enabled, name);
    assert.equal(tool.annotations.readOnlyHint, false);
    assert.ok(tool.title); assert.ok(tool.description);
  }
  assert.deepEqual(find(enabled, 'model_hub_download_review').annotations,
    { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true });
  assert.deepEqual(find(enabled, 'model_hub_download_start').annotations,
    { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true });
  assert.deepEqual(find(enabled, 'model_hub_download_cancel').annotations,
    { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false });
  assert.equal(enabled.some(tool => /model_hub.*(?:retry|inventory_check|save|delete)/.test(tool.name)), false);
  for (const value of ['true', 'false', 1, 0, null, {}, []]) {
    assert.equal(createAwiwTools(http, { allowModelDownloads: value }).length, 81);
    assert.throws(() => createAwiwMcpServer({ http, allowModelDownloads: value }), /boolean/);
  }
});

test('Model Hub tools reuse fixed summary endpoints, selected fields and caller cancellation signals', async () => {
  const calls = [], signal = new AbortController().signal;
  const tools = createAwiwTools({ async request(request, options) { calls.push({ request, signal: options.signal }); return {}; } },
    { allowModelDownloads: true });
  const query = { view: 'summary', environmentId };
  const base = '/api/comfy/model-hub';
  const cases = [
    ['model_hub_list', { environmentId }, { path: `${base}/catalog`, query: { ...query, offset: 0, limit: 30 } }],
    ['model_hub_list', { environmentId, q: 'Fixture', family: 'WAN', offset: 5, limit: 1 },
      { path: `${base}/catalog`, query: { ...query, q: 'Fixture', family: 'WAN', offset: 5, limit: 1 } }],
    ['model_hub_bundle_get', { environmentId, bundleId }, { path: `${base}/bundles/${bundleId}`, query }],
    ['model_hub_jobs_list', { environmentId }, { path: `${base}/jobs`, query: { ...query, offset: 0, limit: 30 } }],
    ['model_hub_jobs_list', { environmentId, status: 'failed', reviewId, offset: 1, limit: 2 },
      { path: `${base}/jobs`, query: { ...query, status: 'failed', reviewId, offset: 1, limit: 2 } }],
    ['model_hub_job_get', { environmentId, jobId }, { path: `${base}/jobs/${jobId}`, query }],
    ['model_hub_download_review', inputs.model_hub_download_review,
      { method: 'POST', path: `${base}/review`, query, body: { bundleId, files: [file] } }],
    ['model_hub_download_start', { environmentId, reviewId },
      { method: 'POST', path: `${base}/downloads`, query, body: { reviewId } }],
    ['model_hub_download_cancel', { environmentId, jobId },
      { method: 'POST', path: `${base}/jobs/${jobId}/cancel`, query, body: {} }],
  ];
  for (const [name, input] of cases) await find(tools, name).execute(input, { signal });
  assert.deepEqual(calls.map(call => call.request), cases.map(([, , request]) => request));
  assert.ok(calls.every(call => call.signal === signal));
  assert.ok(calls.every(call => !Object.hasOwn(call.request, 'headers')));
});

test('strict Model Hub schemas reject unknown request fields, arbitrary paths and malformed identities before HTTP', async () => {
  let calls = 0;
  const tools = createAwiwTools({ async request() { calls++; return {}; } }, { allowModelDownloads: true });
  for (const name of [...reads, ...writes]) {
    for (const extra of [{ url: 'https://private.invalid' }, { path: 'C:/arbitrary' }, { method: 'DELETE' },
      { query: { view: 'full' } }, { body: {} }, { headers: { Authorization: privateValue } },
      { allowModelDownloads: true }, { command: 'run' }, { retry: true }]) {
      await assert.rejects(find(tools, name).execute({ ...inputs[name], ...extra }), name);
    }
    for (const badId of ['', '../private', 'env/other', 'env?query', 'x'.repeat(201), null, 1])
      await assert.rejects(find(tools, name).execute({ ...inputs[name], environmentId: badId }), name);
    await assert.rejects(find(tools, name).execute({ ...inputs[name], environmentId: undefined }), name);
  }
  for (const name of ['model_hub_list', 'model_hub_jobs_list']) {
    for (const limit of [0, 101, 1.5, '30', Infinity]) await assert.rejects(find(tools, name).execute({ environmentId, limit }));
    for (const offset of [-1, 1.5, '0', Number.MAX_SAFE_INTEGER + 1])
      await assert.rejects(find(tools, name).execute({ environmentId, offset }));
  }
  for (const input of [{ q: 'x'.repeat(201) }, { family: 'x'.repeat(101) }, { q: {} }, { family: [] }])
    await assert.rejects(find(tools, 'model_hub_list').execute({ environmentId, ...input }));
  for (const input of [{ status: 'arbitrary' }, { status: '' }, { reviewId: '../review' }, { reviewId: 'review-fixture' }])
    await assert.rejects(find(tools, 'model_hub_jobs_list').execute({ environmentId, ...input }));
  for (const name of ['model_hub_bundle_get', 'model_hub_download_review'])
    for (const badId of ['', '../bundle', 'bundle/other', 'x'.repeat(201), undefined])
      await assert.rejects(find(tools, name).execute({ ...inputs[name], bundleId: badId }));
  for (const name of ['model_hub_job_get', 'model_hub_download_cancel']) {
    for (const badId of ['job-fixture', reviewId, `job_${'1'.repeat(36)}`, `job_${reviewId}/other`, undefined])
      await assert.rejects(find(tools, name).execute({ environmentId, jobId: badId }));
  }
  for (const badId of ['review-fixture', jobId, '../review', '1'.repeat(36), undefined])
    await assert.rejects(find(tools, 'model_hub_download_start').execute({ environmentId, reviewId: badId }));
  for (const files of [undefined, null, [], {}, Array.from({ length: 17 }, () => file),
    [file, file],
    [{ componentId: 'model' }], [{ ...file, componentId: '../model' }], [{ ...file, variantId: '' }],
    [{ ...file, destinationId: '../folder' }], [{ ...file, destinationId: 'x'.repeat(101) }], [{ ...file, destination: 'C:/arbitrary' }],
    [{ ...file, sourceUrl: 'https://private.invalid' }], [{ ...file, sha256: '1'.repeat(64) }]])
    await assert.rejects(find(tools, 'model_hub_download_review').execute({ environmentId, bundleId, files }));
  assert.equal(calls, 0, 'invalid input never reaches the owner or provider');
  assert.equal(find(tools, 'model_hub_list').inputSchema.safeParse({ environmentId, q: 'x'.repeat(200), family: 'f'.repeat(100), limit: 100 }).success, true);
  assert.equal(find(tools, 'model_hub_download_review').inputSchema.safeParse({ environmentId, bundleId,
    files: Array.from({ length: 16 }, (_, index) => ({ componentId: `model-${index}`, variantId: 'default' })) }).success, true);
});

test('Model Hub catalog and bundle results preserve availability evidence while bounding text and hiding configured paths', async () => {
  let response;
  const tools = createAwiwTools({ async request() { return response; } });
  const rawBundle = { id: bundleId, name: 'n'.repeat(300), family: 'Fixture', role: 'generation', summary: 's'.repeat(900),
    availabilityStatus: 'unchecked', token: privateValue, sourceUrl: 'https://private.invalid',
    availability: { requiredCount: 2, verifiedCount: 1, foundCount: 1, path: privateValue,
      missingComponentIds: ['encoder'], uncheckedComponentIds: ['model'], candidates: [{ path: privateValue }] } };
  response = { environment: { id: environmentId, name: 'Fixture Comfy', root: privateValue, token: privateValue },
    items: Array.from({ length: 110 }, () => rawBundle), total: 110, offset: 0, limit: 100, hasMore: true,
    inventory: { configSource: 'preset', presetName: 'Fixture preset', hasWarnings: true, warnings: [privateValue], paths: [privateValue] }, raw: privateValue };
  const catalog = await find(tools, 'model_hub_list').execute({ environmentId, limit: 100 });
  assert.equal(catalog.items.length, 100); assert.equal(catalog.total, 110); assert.equal(catalog.hasMore, true);
  assert.equal(catalog.items[0].name.length, 200); assert.equal(catalog.items[0].summary.length, 600);
  assert.deepEqual(catalog.environment, { id: environmentId, name: 'Fixture Comfy' });
  assert.deepEqual(catalog.inventory, { configSource: 'preset', presetName: 'Fixture preset', hasWarnings: true });
  assert.deepEqual(catalog.items[0].availability, { requiredCount: 2, verifiedCount: 1, foundCount: 1,
    missingComponentIds: ['encoder'], uncheckedComponentIds: ['model'] });
  assert.doesNotMatch(JSON.stringify(catalog), /fixture-private|fixture-credential|private\.invalid|sourceUrl|candidates|"root"|"paths"/);
  const variant = { id: 'default', label: 'l'.repeat(300), filename: 'fixture.safetensors', sha256: '1'.repeat(64), sizeBytes: 42,
    status: 'verified', remoteStatus: 'unchecked', presetCompatible: true, gated: false, destinationId: 'destination-1',
    path: privateValue, sourceUrl: 'https://private.invalid', repo: privateValue, error: privateValue,
    evidence: { verifiedConfigured: true, verifiedOutsideConfigured: false, filenamePresent: true, candidateCount: 1,
      hasLocalIssues: false, candidates: [{ path: privateValue }], verifiedPath: privateValue },
    destinations: Array.from({ length: 40 }, () => ({ id: 'destination-1', label: 'd'.repeat(300), role: 'diffusion_models', path: privateValue })) };
  response = { bundle: { ...rawBundle, components: Array.from({ length: 20 }, () => ({ id: 'model', label: 'Model',
    role: 'diffusion_models', required: true, defaultVariantId: 'default', preferredVariantId: 'default', availabilityStatus: 'verified',
    availableVariantIds: Array.from({ length: 40 }, (_, index) => `variant-${index}`), path: privateValue,
    variants: Array.from({ length: 40 }, () => variant) })) }, environment: { root: privateValue } };
  const detail = await find(tools, 'model_hub_bundle_get').execute({ environmentId, bundleId });
  assert.equal(detail.bundle.components.length, 16);
  const component = detail.bundle.components[0], projected = component.variants[0];
  assert.equal(component.variants.length, 32); assert.ok(component.availableVariantIds.length <= 32);
  assert.equal(projected.label.length, 200); assert.equal(projected.destinations.length, 32);
  assert.equal(projected.destinations[0].label.length, 200);
  assert.deepEqual(projected.evidence, { verifiedConfigured: true, verifiedOutsideConfigured: false,
    filenamePresent: true, candidateCount: 1, hasLocalIssues: false });
  assert.equal(projected.sha256, '1'.repeat(64)); assert.equal(projected.sizeBytes, 42); assert.equal(projected.destinationId, 'destination-1');
  assert.doesNotMatch(JSON.stringify(detail), /fixture-private|fixture-credential|private\.invalid|sourceUrl|"path"|"error"|"repo"|candidates/);
  component.availableVariantIds.push('caller mutation'); projected.evidence.candidateCount = 999;
  assert.equal(response.bundle.components[0].availableVariantIds.length, 40);
  assert.equal(response.bundle.components[0].variants[0].evidence.candidateCount, 1);
});

test('Model Hub reads preserve application readiness separately from selected Comfy availability without runtime private fields', async () => {
  let response;
  const tools = createAwiwTools({ async request() { return response; } });
  const states = [
    { status: 'ready', ready: true, modelReady: true, runtimeReady: true, inSelectedEnvironment: false },
    { status: 'runtime-missing', ready: false, modelReady: true, runtimeReady: false, inSelectedEnvironment: true },
    { status: 'model-missing', ready: false, modelReady: false, runtimeReady: true, inSelectedEnvironment: false },
    { status: 'unknown', ready: false, modelReady: false, runtimeReady: false, inSelectedEnvironment: false },
  ];
  for (const state of states) {
    const expected = { scope: 'application', modelId: 'qwen3-tts-custom-voice', verification: 'compatible-layout', ...state };
    const runtime = { ...expected, modelPath: privateValue, pythonPath: privateValue, files: [{ path: privateValue }],
      reason: privateValue, token: privateValue, checkedAt: privateValue };
    const raw = { id: bundleId, availabilityStatus: 'missing', purposes: ['voice', 'local-ai'], runtimeAvailability: runtime };
    response = { items: [raw], total: 1 };
    const listItem = (await find(tools, 'model_hub_list').execute({ environmentId })).items[0];
    response = { bundle: raw };
    const detail = (await find(tools, 'model_hub_bundle_get').execute({ environmentId, bundleId })).bundle;
    for (const result of [listItem, detail]) {
      assert.equal(result.availabilityStatus, 'missing');
      assert.deepEqual(result.purposes, ['voice', 'local-ai']);
      assert.deepEqual(result.runtimeAvailability, expected);
      assert.doesNotMatch(JSON.stringify(result), /fixture-private|fixture-credential|modelPath|pythonPath|"files"|"reason"|"token"|checkedAt/);
    }
    listItem.purposes.push('caller-mutation'); listItem.runtimeAvailability.ready = !state.ready;
    assert.deepEqual(raw.purposes, ['voice', 'local-ai']); assert.equal(runtime.ready, state.ready);
  }
  response = { items: [{ id: 'ordinary-comfy-bundle', purposes: ['image', 'video', 'all', '../private', {}, 1, 'x'.repeat(65)] }] };
  const ordinary = (await find(tools, 'model_hub_list').execute({ environmentId })).items[0];
  assert.deepEqual(ordinary.purposes, ['image', 'video']);
  assert.equal(Object.hasOwn(ordinary, 'runtimeAvailability'), false, 'absence is not reported as ready or missing');
  response = { bundle: { id: bundleId, purposes: Array.from({ length: 40 }, () => 'voice'),
    runtimeAvailability: { scope: 'application', modelId: 'm'.repeat(200), status: 's'.repeat(100), verification: 'v'.repeat(100),
      ready: 'true', modelReady: 1, runtimeReady: null, inSelectedEnvironment: {} } } };
  const malformed = (await find(tools, 'model_hub_bundle_get').execute({ environmentId, bundleId })).bundle;
  assert.equal(malformed.purposes.length, 32);
  assert.deepEqual(malformed.runtimeAvailability, { scope: 'application', modelId: 'm'.repeat(160), status: 's'.repeat(40), verification: 'v'.repeat(40) });
  response.bundle.runtimeAvailability.scope = 'unrecognized';
  assert.equal(Object.hasOwn((await find(tools, 'model_hub_bundle_get').execute({ environmentId, bundleId })).bundle, 'runtimeAvailability'), false);
});

test('Model Hub job reads and mutation receipts retain scoped provenance and progress without paths or raw provider errors', async () => {
  let response;
  const tools = createAwiwTools({ async request() { return response; } }, { allowModelDownloads: true });
  const rawJob = { id: jobId, reviewId, environmentId, environmentName: 'Fixture Comfy', bundleId, title: 't'.repeat(300),
    status: 'running', createdAt: '2026-10-01T00:00:00Z', currentFile: 'fixture.safetensors', completedBytes: 1, totalBytes: 42,
    hasError: true, hasWarning: true, error: privateValue, warning: privateValue, roots: [privateValue],
    files: Array.from({ length: 20 }, () => ({ componentId: 'model', variantId: 'default', filename: 'fixture.safetensors',
      role: 'diffusion_models', sha256: '1'.repeat(64), status: 'running', sizeBytes: 42, completedBytes: 1,
      path: privateValue, destination: privateValue, sourceUrl: 'https://private.invalid', error: privateValue })) };
  response = { items: Array.from({ length: 110 }, () => rawJob), total: 110, offset: 1, limit: 100, hasMore: true, raw: privateValue };
  const jobs = await find(tools, 'model_hub_jobs_list').execute({ environmentId, reviewId, limit: 100 });
  assert.equal(jobs.items.length, 100); assert.equal(jobs.total, 110); assert.equal(jobs.hasMore, true);
  assert.equal(jobs.items[0].files.length, 16); assert.equal(jobs.items[0].title.length, 200);
  assert.equal(jobs.items[0].reviewId, reviewId); assert.equal(jobs.items[0].environmentId, environmentId);
  assert.equal(jobs.items[0].hasError, true); assert.equal(jobs.items[0].hasWarning, true);
  assert.doesNotMatch(JSON.stringify(jobs), /fixture-private|fixture-credential|private\.invalid|"error"|"warning"|"path"|"destination"|sourceUrl|"roots"/);
  response = { job: rawJob, raw: privateValue };
  for (const name of ['model_hub_job_get', 'model_hub_download_start', 'model_hub_download_cancel']) {
    const result = await find(tools, name).execute(inputs[name]);
    assert.equal(result.job.id, jobId); assert.equal(result.job.reviewId, reviewId);
    assert.equal(result.job.files.length, 16); assert.equal(result.job.completedBytes, 1);
    assert.doesNotMatch(JSON.stringify(result), /fixture-private|fixture-credential|private\.invalid|"error"|"path"|sourceUrl/);
    result.job.files[0].completedBytes = 999;
    assert.equal(rawJob.files[0].completedBytes, 1);
  }
  response = { job: { id: { token: privateValue }, completedBytes: -1, totalBytes: Infinity,
    hasError: { token: privateValue }, files: [{ filename: { token: privateValue }, sizeBytes: '42' }] } };
  const malformed = await find(tools, 'model_hub_job_get').execute(inputs.model_hub_job_get);
  assert.deepEqual(malformed, { job: { files: [{}] } });
});

test('a Model Hub review exposes exact destinations and official source pages with bounded preview fields', async () => {
  let response;
  const tools = createAwiwTools({ async request() { return response; } }, { allowModelDownloads: true });
  const sourceUrl = `https://huggingface.co/Comfy-Org/fixture/blob/${'1'.repeat(40)}/fixture.safetensors`;
  const previewFile = { componentId: 'model', variantId: 'default', filename: 'fixture.safetensors', role: 'diffusion_models',
    sha256: '1'.repeat(64), sizeBytes: 42, status: 'download', destinationId: 'destination-1', destination: 'C:/reviewed-models/fixture.safetensors',
    sourceUrl, repo: 'Comfy-Org/fixture', revision: '1'.repeat(40), error: privateValue, signedDownloadUrl: 'https://private.invalid',
    candidates: [{ path: privateValue }], rawHeaders: { Authorization: privateValue } };
  response = { reviewId, expiresAt: '2026-10-01T00:10:00Z', environmentId, environmentName: 'Fixture Comfy', bundleId,
    downloadSize: 42, hasWarnings: true, warnings: [privateValue], requiresReview: false, privatePaths: false,
    files: [previewFile], raw: privateValue };
  const review = await find(tools, 'model_hub_download_review').execute(inputs.model_hub_download_review);
  assert.equal(review.reviewId, reviewId); assert.equal(review.downloadSize, 42); assert.equal(review.hasWarnings, true);
  assert.equal(review.requiresReview, true); assert.equal(review.privatePaths, true);
  assert.equal(review.files[0].destination, previewFile.destination); assert.equal(review.files[0].sourceUrl, sourceUrl);
  assert.equal(review.files[0].revision, '1'.repeat(40)); assert.equal(review.files[0].sha256, '1'.repeat(64));
  assert.doesNotMatch(JSON.stringify(review), /fixture-private|fixture-credential|private\.invalid|signedDownloadUrl|rawHeaders|"error"|candidates/);
  review.files[0].destination = 'caller mutation'; assert.equal(previewFile.destination, 'C:/reviewed-models/fixture.safetensors');
  response = { files: Array.from({ length: 20 }, () => ({ ...previewFile, destination: 'p'.repeat(5000) })) };
  const bounded = await find(tools, 'model_hub_download_review').execute(inputs.model_hub_download_review);
  assert.equal(bounded.files.length, 16); assert.equal(bounded.files[0].destination.length, 4608);
  const longDestination = 'C:/' + 'p'.repeat(4082) + '/' + 'm'.repeat(255);
  response = { files: [{ ...previewFile, destination: longDestination }] };
  assert.equal((await find(tools, 'model_hub_download_review').execute(inputs.model_hub_download_review)).files[0].destination, longDestination,
    'the full target includes both a valid long folder and its model filename');
  for (const invalidUrl of ['https://private.invalid/fixture', 'http://huggingface.co/fixture',
    'https://user:password@huggingface.co/fixture', 'https://huggingface.co:444/fixture',
    'https://huggingface.co/fixture?token=private', 'https://huggingface.co/fixture#private',
    'https://huggingface.co.evil.invalid/fixture', 'not-a-url', { token: privateValue }]) {
    response = { files: [{ ...previewFile, sourceUrl: invalidUrl }] };
    const result = await find(tools, 'model_hub_download_review').execute(inputs.model_hub_download_review);
    assert.equal(Object.hasOwn(result.files[0], 'sourceUrl'), false, JSON.stringify(invalidUrl));
  }
});

test('Model Hub HTTP failures expose sanitized status, never replay mutations and remain recoverable by reads', async t => {
  let status = 409;
  const requests = [];
  const http = createAwiwHttpClient({ fetchImpl: async (url, options) => {
    requests.push({ url, method: options.method });
    if (options.method === 'POST') return Response.json({ error: privateValue, stack: privateValue, sourceUrl: 'https://private.invalid' }, { status });
    return Response.json({ items: [{ id: jobId, reviewId, environmentId, bundleId, status: 'queued', completedBytes: 0, totalBytes: 1 }],
      total: 1, offset: 0, limit: 30, hasMore: false });
  } });
  t.after(() => http.close());
  const tools = createAwiwTools(http, { allowModelDownloads: true });
  for (const name of writes) for (const code of [400, 401, 404, 409, 428, 500, 502, 504]) {
    status = code;
    const before = requests.length;
    await assert.rejects(find(tools, name).execute(inputs[name]), error => {
      assert.equal(error.statusCode, code);
      assert.doesNotMatch(error.message + JSON.stringify(error), /fixture-private|fixture-credential|private\.invalid|stack/);
      assert.equal(error.cause, undefined);
      return true;
    });
    assert.equal(requests.length, before + 1, 'an uncertain mutation is never retried automatically');
  }
  const jobs = await find(tools, 'model_hub_jobs_list').execute({ environmentId, reviewId });
  assert.equal(jobs.items[0].id, jobId); assert.equal(jobs.items[0].reviewId, reviewId);
  assert.equal(requests.filter(request => request.method === 'POST').length, writes.length * 8);
  assert.equal(requests.at(-1).method, 'GET');
});

test('Model Hub CLI download scope is independent, valueless, documented and rejects accidental values', () => {
  assert.deepEqual(parseMcpArgs(['--allow-model-downloads']), { allowModelDownloads: true });
  assert.deepEqual(parseMcpArgs(['--allow-settings-write', '--allow-model-downloads']),
    { allowSettingsWrite: true, allowModelDownloads: true });
  assert.deepEqual(parseMcpArgs(['--url', 'http://127.0.0.1:4173', '--allow-model-downloads', '--timeout-ms', '12000']),
    { url: 'http://127.0.0.1:4173', allowModelDownloads: true, timeoutMs: 12000 });
  for (const args of [['--allow-model-downloads', 'true'], ['--allow-model-downloads', 'false'], ['--allow-model-downloads', '1'],
    ['--allow-model-downloads', '--allow-model-downloads'], ['--allow-model-downloads=true'], ['--allow-model-downloads=false'],
    ['--help', '--allow-model-downloads'], ['--allow-model-downloads', '--help'], ['allowModelDownloads', 'true']])
    assert.throws(() => parseMcpArgs(args));
  assert.match(MCP_HELP, /--allow-model-downloads/);
});

test('current catalog identifiers including Qwen Image 2.1 remain selectable and tool bounds match HTTP', async () => {
  const { MODEL_HUB_CATALOG } = await import('../backend/comfy-model-hub-catalog.mjs');
  const tools = createAwiwTools({}, { allowModelDownloads: true });
  assert.ok(MODEL_HUB_CATALOG.bundles.some(bundle => bundle.id === 'qwen-image-2.1'));
  for (const bundle of MODEL_HUB_CATALOG.bundles) {
    assert.ok(find(tools, 'model_hub_bundle_get').inputSchema.safeParse({ environmentId, bundleId: bundle.id }).success, bundle.id);
    for (const component of bundle.components) for (const variant of component.variants) {
      assert.ok(find(tools, 'model_hub_download_review').inputSchema.safeParse({ environmentId, bundleId: bundle.id,
        files: [{ componentId: component.id, variantId: variant.id }] }).success, `${bundle.id}/${component.id}/${variant.id}`);
    }
  }
  assert.equal(find(tools, 'model_hub_list').inputSchema.safeParse({ environmentId, offset: 100001 }).success, false);
  assert.equal(find(tools, 'model_hub_list').inputSchema.safeParse({ environmentId: 'e'.repeat(161) }).success, false);
});
