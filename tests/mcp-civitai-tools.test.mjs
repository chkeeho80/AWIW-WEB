import test from 'node:test';
import assert from 'node:assert/strict';
import { createAwiwTools } from '../mcp/tools.mjs';
import { createAwiwMcpServer } from '../mcp/server.mjs';
import { createAwiwHttpClient } from '../mcp/awiw-http-client.mjs';
import { parseMcpArgs, MCP_HELP } from '../mcp/cli.mjs';

const versionId = 11, fileId = 12, destinationId = 'destination-fixture';
const reviewId = '11111111-1111-4111-8111-111111111111', jobId = `job_${reviewId}`;
const privateValue = 'fixture-civitai-private token=fixture-credential C:/fixture-private-path';
const reads = ['civitai_search', 'civitai_resolve', 'civitai_version_get', 'civitai_download_destinations_list',
  'civitai_download_jobs_list', 'civitai_download_job_get'];
const writes = ['civitai_download_review', 'civitai_download_start', 'civitai_download_cancel'];
const inputs = {
  civitai_search: {}, civitai_resolve: { identity: 'version:11' }, civitai_version_get: { versionId },
  civitai_download_destinations_list: {}, civitai_download_jobs_list: {}, civitai_download_job_get: { jobId },
  civitai_download_review: { versionId, fileId, destinationId }, civitai_download_start: { reviewId }, civitai_download_cancel: { jobId },
};
const find = (tools, name) => {
  const tool = tools.find(item => item.name === `awiw_${name}`);
  assert.ok(tool, `Missing awiw_${name}`); return tool;
};

test('Civitai discovery exposes bounded reads and an independent explicit download scope without doing HTTP work', () => {
  const http = { request() { throw new Error('Discovery must not call HTTP.'); } };
  const allOtherScopes = { allowWorkflowWrite: true, allowExecution: true, allowTaskControl: true,
    allowRuntimeControl: true, allowSettingsWrite: true, allowModelDownloads: true, allowCurateWrite: true, allowStudioWrite: true, allowStudioSubmit: true };
  for (const options of [{}, allOtherScopes]) {
    const tools = createAwiwTools(http, options);
    for (const name of reads) {
      const tool = find(tools, name);
      assert.equal(tool.annotations.readOnlyHint, true); assert.equal(tool.annotations.destructiveHint, false);
      assert.equal(tool.annotations.idempotentHint, true);
      assert.equal(tool.annotations.openWorldHint, ['civitai_search', 'civitai_resolve', 'civitai_version_get'].includes(name));
      assert.ok(tool.title); assert.ok(tool.description);
    }
    for (const name of writes) assert.equal(tools.some(tool => tool.name === `awiw_${name}`), false);
  }
  const tools = createAwiwTools(http, { allowCivitaiDownloads: true });
  assert.equal(tools.length, 84);
  for (const name of writes) { const tool = find(tools, name); assert.equal(tool.annotations.readOnlyHint, false); assert.ok(tool.description); }
  assert.deepEqual(find(tools, 'civitai_download_review').annotations,
    { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true });
  assert.deepEqual(find(tools, 'civitai_download_start').annotations,
    { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true });
  assert.deepEqual(find(tools, 'civitai_download_cancel').annotations,
    { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false });
  assert.equal(tools.some(tool => /^awiw_civitai_(?:download_(?:retry|sync|refresh|upload)|proxy|settings)/.test(tool.name)), false);
  for (const value of ['true', 'false', 1, 0, null, {}, []]) {
    assert.equal(createAwiwTools(http, { allowCivitaiDownloads: value }).length, 81);
    assert.throws(() => createAwiwMcpServer({ http, allowCivitaiDownloads: value }), /boolean/);
  }
});

test('Civitai tools use fixed summary routes and carry only selected request fields and caller signals', async () => {
  const calls = [], signal = new AbortController().signal;
  const tools = createAwiwTools({ async request(request, options) { calls.push({ request, signal: options.signal }); return {}; } },
    { allowCivitaiDownloads: true });
  const base = '/api/civitai', query = { view: 'summary' };
  const cases = [
    ['civitai_search', {}, { path: `${base}/search`, query: { ...query, q: '', sort: 'Newest', limit: 20 } }],
    ['civitai_search', { q: 'Fixture', type: 'LORA', base: 'SDXL 1.0', username: 'fixture', tag: 'portrait', sort: 'Highest Rated', period: 'Week', limit: 1 },
      { path: `${base}/search`, query: { ...query, q: 'Fixture', type: 'LORA', base: 'SDXL 1.0', username: 'fixture', tag: 'portrait', sort: 'Highest Rated', period: 'Week', limit: 1 } }],
    ['civitai_resolve', { identity: 'version:11' }, { method: 'POST', path: `${base}/resolve`, query, body: { identity: 'version:11' } }],
    ['civitai_version_get', { versionId }, { path: `${base}/versions/${versionId}`, query: { ...query, cached: '0', fileOffset: 0, fileLimit: 30 } }],
    ['civitai_version_get', { versionId, cached: true, fileOffset: 2, fileLimit: 1 },
      { path: `${base}/versions/${versionId}`, query: { ...query, cached: '1', fileOffset: 2, fileLimit: 1 } }],
    ['civitai_download_destinations_list', {}, { path: `${base}/download/destinations`, query: { ...query, offset: 0, limit: 30 } }],
    ['civitai_download_jobs_list', {}, { path: `${base}/jobs`, query: { ...query, offset: 0, limit: 30 } }],
    ['civitai_download_jobs_list', { status: 'cancelled', reviewId, offset: 1, limit: 2 },
      { path: `${base}/jobs`, query: { ...query, status: 'cancelled', reviewId, offset: 1, limit: 2 } }],
    ['civitai_download_job_get', { jobId }, { path: `${base}/jobs/${jobId}`, query }],
    ['civitai_download_review', { versionId, fileId }, { method: 'POST', path: `${base}/download/review`, query, body: { versionId, fileId } }],
    ['civitai_download_review', { versionId, fileId, destinationId },
      { method: 'POST', path: `${base}/download/review`, query, body: { versionId, fileId, destinationId } }],
    ['civitai_download_start', { reviewId }, { method: 'POST', path: `${base}/download`, query, body: { reviewId } }],
    ['civitai_download_cancel', { jobId }, { method: 'POST', path: `${base}/jobs/${jobId}/cancel`, query, body: {} }],
  ];
  for (const [name, input] of cases) await find(tools, name).execute(input, { signal });
  assert.deepEqual(calls.map(call => call.request), cases.map(([, , request]) => request));
  assert.ok(calls.every(call => call.signal === signal)); assert.ok(calls.every(call => !Object.hasOwn(call.request, 'headers')));
});

test('Civitai tool schemas reject HTTP injection, invalid paging and nonexact download selections before HTTP', async () => {
  let calls = 0;
  const tools = createAwiwTools({ async request() { calls++; return {}; } }, { allowCivitaiDownloads: true });
  for (const name of [...reads, ...writes]) {
    for (const extra of [{ url: 'https://private.invalid' }, { path: 'C:/arbitrary' }, { method: 'DELETE' },
      { query: { view: 'full' } }, { body: {} }, { headers: { Authorization: privateValue } }, { scope: 'unfiltered' },
      { allowCivitaiDownloads: true }, { command: 'run' }, { retry: true }, { nsfw: true }])
      await assert.rejects(find(tools, name).execute({ ...inputs[name], ...extra }), name);
  }
  for (const name of ['civitai_version_get', 'civitai_download_review']) {
    for (const invalid of [0, -1, 1.5, '11', null, undefined, Number.MAX_SAFE_INTEGER + 1])
      await assert.rejects(find(tools, name).execute({ ...inputs[name], versionId: invalid }));
  }
  for (const invalid of [0, -1, 1.5, '12', null, undefined, Number.MAX_SAFE_INTEGER + 1])
    await assert.rejects(find(tools, 'civitai_download_review').execute({ versionId, fileId: invalid }));
  for (const extra of [{ destination: 'C:/arbitrary' }, { sourceId: 'arbitrary' }, { directory: 'C:/arbitrary' },
    { filename: 'arbitrary.safetensors' }, { sha256: 'A'.repeat(64) }, { downloadUrl: 'https://private.invalid' }])
    await assert.rejects(find(tools, 'civitai_download_review').execute({ versionId, fileId, ...extra }));
  for (const invalid of ['', '../folder', 'source/other', 'x'.repeat(201), null])
    await assert.rejects(find(tools, 'civitai_download_review').execute({ versionId, fileId, destinationId: invalid }));
  for (const name of ['civitai_download_job_get', 'civitai_download_cancel']) {
    for (const invalid of ['job-fixture', reviewId, `job_${'1'.repeat(36)}`, `job_${reviewId}/other`, undefined])
      await assert.rejects(find(tools, name).execute({ jobId: invalid }));
  }
  for (const invalid of ['review-fixture', jobId, '../review', '1'.repeat(36), undefined])
    await assert.rejects(find(tools, 'civitai_download_start').execute({ reviewId: invalid }));
  for (const name of ['civitai_download_jobs_list', 'civitai_download_destinations_list']) {
    for (const invalid of [0, 101, 1.5, '30']) await assert.rejects(find(tools, name).execute({ limit: invalid }));
    for (const invalid of [-1, 1.5, '0', Number.MAX_SAFE_INTEGER + 1]) await assert.rejects(find(tools, name).execute({ offset: invalid }));
  }
  for (const extra of [{ status: 'canceled' }, { status: 'arbitrary' }, { reviewId: 'review-fixture' }])
    await assert.rejects(find(tools, 'civitai_download_jobs_list').execute(extra));
  for (const extra of [{ cached: 'true' }, { fileOffset: -1 }, { fileOffset: 100001 }, { fileLimit: 0 }, { fileLimit: 101 }, { fileLimit: '30' }])
    await assert.rejects(find(tools, 'civitai_version_get').execute({ versionId, ...extra }));
  for (const extra of [{ sort: 'arbitrary' }, { period: 'arbitrary' }, { limit: 0 }, { limit: 51 }, { limit: '20' },
    { cursor: 'x'.repeat(1025) }, { cursor: 'bad\npage' }, { nextPage: 'https://private.invalid/route' },
    { q: 'bad\nquery' }, { q: 'x'.repeat(1025) }, { type: 'x'.repeat(101) }, { base: 'x'.repeat(201) },
    { username: 'x'.repeat(201) }, { tag: 'x'.repeat(201) }])
    await assert.rejects(find(tools, 'civitai_search').execute(extra));
  for (const identity of ['', 'x'.repeat(1025), 'bad\nidentity'])
    await assert.rejects(find(tools, 'civitai_resolve').execute({ identity }));
  assert.equal(calls, 0, 'invalid input cannot call a provider, select a destination or start a download');
});

test('Civitai search and resolve preserve bounded model identities without forwarding provider payloads or previews', async () => {
  let response;
  const tools = createAwiwTools({ async request() { return response; } });
  const rawVersion = { id: versionId, modelId: 10, name: 'v'.repeat(600), modelName: 'Fixture model', type: 'LORA',
    creator: 'Fixture creator', baseModel: 'b'.repeat(300), fileCount: 1, previewStatus: 'filtered',
    contentRatingsRevision: 7, files: [{ id: fileId, path: privateValue }], images: [{ url: 'https://private.invalid', meta: privateValue }],
    token: privateValue, description: privateValue, sourceUrl: 'https://private.invalid' };
  response = { items: Array.from({ length: 60 }, () => ({ id: 10, name: 'n'.repeat(600), type: 'LORA', creator: 'Fixture creator',
    description: 'd'.repeat(2500), tags: Array.from({ length: 40 }, () => 'tag'), versionCount: 10,
    versions: Array.from({ length: 10 }, () => rawVersion), token: privateValue, images: [{ url: 'https://private.invalid' }],
    pageUrl: 'https://private.invalid?token=private' })), nextCursor: 'c'.repeat(1200), limit: 50, contentRatingsRevision: 7,
    raw: privateValue, request: { token: privateValue } };
  const search = await find(tools, 'civitai_search').execute({ limit: 50 });
  assert.equal(search.items.length, 50); assert.equal(search.limit, 50); assert.equal(search.contentRatingsRevision, 7);
  assert.equal(search.nextCursor.length, 1024); assert.equal(search.items[0].name.length, 200);
  assert.equal(search.items[0].description.length, 600); assert.equal(search.items[0].tags.length, 20);
  assert.equal(search.items[0].versions.length, 5); assert.equal(search.items[0].versions[0].name.length, 200);
  assert.equal(search.items[0].versions[0].baseModel.length, 200);
  assert.equal(search.items[0].pageUrl, 'https://civitai.com/models/10');
  assert.doesNotMatch(JSON.stringify(search), /fixture-civitai-private|fixture-credential|private\.invalid|"images"|"files"|"token"|"request"|"raw"/);
  response = { identityKind: 'air', modelId: 10, versionId, fileId, versionCount: 40, hasMoreVersions: true, contentRatingsRevision: 7,
    versions: Array.from({ length: 40 }, () => rawVersion), raw: privateValue, identity: privateValue };
  const resolved = await find(tools, 'civitai_resolve').execute({ identity: 'urn:air:sdxl:lora:civitai:10@11+12' });
  assert.equal(resolved.modelId, 10); assert.equal(resolved.versionId, versionId); assert.equal(resolved.fileId, fileId);
  assert.equal(resolved.identityKind, 'air'); assert.equal(resolved.hasMoreVersions, true); assert.equal(resolved.versions.length, 30);
  assert.doesNotMatch(JSON.stringify(resolved), /fixture-civitai-private|fixture-credential|private\.invalid|"images"|"files"|"identity"|"raw"/);
  resolved.versions[0].name = 'caller mutation'; assert.equal(rawVersion.name.length, 600);
  response = { items: [{ id: { token: privateValue }, creator: { token: privateValue }, tags: [{ token: privateValue }] }],
    nextCursor: { token: privateValue }, limit: -1, contentRatingsRevision: Infinity };
  assert.deepEqual(await find(tools, 'civitai_search').execute({}), { items: [{ tags: [], versions: [] }], nextCursor: null });
});

test('a maximum Civitai search page fits the protocol byte limit for multibyte and JSON-escaped catalog text', async () => {
  let response;
  const tools = createAwiwTools({ async request() { return response; } });
  for (const character of ['🎨', '"', '\u0000', '\ud800']) {
    const fill = character.repeat(10000);
    const header = { id: Number.MAX_SAFE_INTEGER, modelId: Number.MAX_SAFE_INTEGER, fileCount: Number.MAX_SAFE_INTEGER,
      name: fill, modelName: fill, baseModel: fill, type: fill, creator: fill, previewStatus: fill,
      images: [{ url: 'https://private.invalid' }], path: privateValue };
    const model = { id: Number.MAX_SAFE_INTEGER, versionCount: Number.MAX_SAFE_INTEGER, name: fill, type: fill, creator: fill,
      description: fill, tags: Array.from({ length: 20 }, () => fill), versions: Array.from({ length: 5 }, () => header) };
    response = { items: Array.from({ length: 50 }, () => model), limit: 50,
      contentRatingsRevision: Number.MAX_SAFE_INTEGER, nextCursor: fill };
    const data = await find(tools, 'civitai_search').execute({ limit: 50 });
    assert.equal(data.items.length, 50, 'maximum pages retain every requested model');
    assert.ok(data.items.every(item => item.versions.length === 5 && item.tags.length === 20));
    const bytes = Buffer.byteLength(JSON.stringify({ data }));
    assert.ok(bytes <= 512000, `code point ${character.codePointAt(0)} produced ${bytes} bytes`);
    assert.doesNotMatch(JSON.stringify(data), /private\.invalid|fixture-civitai-private|"images"|"path"/);
  }
});

test('Civitai version pages keep useful ownership and hash evidence with bounded files and no local identities', async () => {
  let response;
  const tools = createAwiwTools({ async request() { return response; } });
  const rawFile = { id: fileId, name: 'f'.repeat(600), type: 'Model', sizeBytes: 42, primary: true, format: 'SafeTensor', precision: 'fp16', size: 'full',
    sha256: 'A'.repeat(64), owned: true, ownedCount: 1, path: privateValue, ownedModels: [{ path: privateValue }],
    hashes: { SHA256: 'A'.repeat(64), private: privateValue }, downloadUrl: 'https://private.invalid?token=private', error: privateValue };
  const rawVersion = { id: versionId, modelId: 10, name: 'Fixture version', modelName: 'Fixture model', baseModel: 'SDXL',
    description: 'd'.repeat(2500), tags: Array.from({ length: 40 }, () => 't'.repeat(300)),
    triggerWords: Array.from({ length: 60 }, () => 'w'.repeat(300)), files: Array.from({ length: 110 }, () => rawFile),
    images: [{ url: 'https://private.invalid', meta: privateValue }], metadata: { token: privateValue }, path: privateValue };
  response = { version: rawVersion, fileOffset: 1, fileLimit: 100, fileCount: 110, hasMoreFiles: true, contentRatingsRevision: 7,
    raw: privateValue };
  const detail = await find(tools, 'civitai_version_get').execute({ versionId, cached: true, fileLimit: 100 });
  assert.equal(detail.version.id, versionId); assert.equal(detail.fileCount, 110); assert.equal(detail.hasMoreFiles, true);
  assert.equal(detail.version.description.length, 2000); assert.equal(detail.version.tags.length, 30);
  assert.equal(detail.version.tags[0].length, 200); assert.equal(detail.version.triggerWords.length, 50);
  assert.equal(detail.version.files.length, 100); assert.equal(detail.version.files[0].name.length, 512);
  assert.equal(detail.version.files[0].owned, true); assert.equal(detail.version.files[0].ownedCount, 1);
  assert.equal(detail.version.files[0].sha256, 'A'.repeat(64)); assert.equal(detail.version.files[0].sizeBytes, 42);
  assert.doesNotMatch(JSON.stringify(detail), /fixture-civitai-private|fixture-credential|private\.invalid|"images"|"metadata"|"path"|downloadUrl|ownedModels|"hashes"|"raw"/);
  detail.version.files[0].ownedCount = 99; detail.version.tags.push('caller mutation');
  assert.equal(rawFile.ownedCount, 1); assert.equal(rawVersion.tags.length, 40);
  response = { version: { id: { token: privateValue }, tags: [{ token: privateValue }], triggerWords: [1],
    files: [{ id: -1, sizeBytes: Infinity, ownedCount: -1, owned: { token: privateValue }, sha256: { token: privateValue } }] } };
  assert.deepEqual(await find(tools, 'civitai_version_get').execute({ versionId }),
    { version: { tags: [], triggerWords: [], files: [{}] } });
});

test('Civitai destinations and download receipts retain opaque IDs and progress while hiding paths, sync data and raw errors', async () => {
  let response;
  const tools = createAwiwTools({ async request() { return response; } }, { allowCivitaiDownloads: true });
  response = { items: Array.from({ length: 110 }, () => ({ id: destinationId, kind: 'source', label: 'l'.repeat(300), status: 'available',
    path: privateValue, root: privateValue, token: privateValue })), total: 110, offset: 1, limit: 100, hasMore: true, raw: privateValue };
  const destinations = await find(tools, 'civitai_download_destinations_list').execute({ limit: 100 });
  assert.equal(destinations.items.length, 100); assert.equal(destinations.total, 110); assert.equal(destinations.hasMore, true);
  assert.deepEqual(destinations.items[0], { id: destinationId, kind: 'source', label: 'l'.repeat(200), status: 'available' });
  assert.doesNotMatch(JSON.stringify(destinations), /fixture-civitai-private|"path"|"root"|"token"|"raw"/);
  const rawJob = { id: jobId, reviewId, kind: 'download', title: 't'.repeat(300), status: 'running',
    versionId, fileId, destinationId, sourceId: 'source-fixture', filename: 'fixture.safetensors', sha256: 'A'.repeat(64), sizeBytes: 42,
    completedBytes: 1, totalBytes: 42, createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-10-01T00:00:01Z', committed: false,
    hasError: true, hasWarning: true, error: privateValue, warning: privateValue, destination: privateValue,
    payload: { path: privateValue }, results: [{ path: privateValue }], downloadUrl: 'https://private.invalid', sourceSync: privateValue };
  response = { items: Array.from({ length: 110 }, () => rawJob), total: 110, offset: 0, limit: 100, hasMore: true, raw: privateValue };
  const jobs = await find(tools, 'civitai_download_jobs_list').execute({ reviewId, limit: 100 });
  assert.equal(jobs.items.length, 100); assert.equal(jobs.items[0].title.length, 200); assert.equal(jobs.items[0].reviewId, reviewId);
  assert.equal(jobs.items[0].kind, 'download'); assert.equal(jobs.items[0].hasError, true); assert.equal(jobs.items[0].hasWarning, true);
  assert.equal(jobs.items[0].completedBytes, 1); assert.equal(jobs.items[0].versionId, versionId); assert.equal(jobs.items[0].fileId, fileId);
  assert.doesNotMatch(JSON.stringify(jobs), /fixture-civitai-private|fixture-credential|private\.invalid|"error"|"warning"|"destination"|"payload"|"results"|sourceSync|downloadUrl|"raw"/);
  response = { job: rawJob, raw: privateValue };
  for (const name of ['civitai_download_job_get', 'civitai_download_start', 'civitai_download_cancel']) {
    const result = await find(tools, name).execute(inputs[name]);
    assert.equal(result.job.id, jobId); assert.equal(result.job.reviewId, reviewId); assert.equal(result.job.committed, false);
    assert.doesNotMatch(JSON.stringify(result), /fixture-civitai-private|fixture-credential|private\.invalid|"error"|"destination"|"payload"|"results"|"raw"/);
    result.job.completedBytes = 999; assert.equal(rawJob.completedBytes, 1);
  }
});

test('Civitai review shows exact routing and a canonical provider page while stripping downloaded URLs and credentials', async () => {
  let response;
  const tools = createAwiwTools({ async request() { return response; } }, { allowCivitaiDownloads: true });
  response = { reviewId, expiresAt: '2026-10-01T00:10:00Z', modelId: 10, versionId, fileId, modelName: 'Fixture model', versionName: 'Fixture version',
    filename: 'fixture.safetensors', sha256: 'A'.repeat(64), sizeBytes: 42, destinationId, sourceId: 'source-fixture',
    rule: 'category', group: 'loras', family: 'XL', destination: 'C:/reviewed-models/fixture.safetensors',
    sourceUrl: 'https://private.invalid?token=private', downloadUrl: 'https://private.invalid', token: privateValue,
    warnings: [privateValue], provider: { raw: privateValue }, requiresReview: false, privatePaths: false };
  const review = await find(tools, 'civitai_download_review').execute(inputs.civitai_download_review);
  assert.equal(review.reviewId, reviewId); assert.equal(review.versionId, versionId); assert.equal(review.fileId, fileId);
  assert.equal(review.sha256, 'A'.repeat(64)); assert.equal(review.sizeBytes, 42); assert.equal(review.rule, 'category');
  assert.equal(review.destination, 'C:/reviewed-models/fixture.safetensors'); assert.equal(review.destinationId, destinationId);
  assert.equal(review.sourceUrl, 'https://civitai.com/models/10?modelVersionId=11');
  assert.equal(review.requiresReview, true); assert.equal(review.privatePaths, true);
  assert.doesNotMatch(JSON.stringify(review), /fixture-civitai-private|fixture-credential|private\.invalid|downloadUrl|"token"|"warnings"|"provider"/);
  response = { ...response, destination: 'p'.repeat(5000), filename: 'f'.repeat(600), modelName: 'm'.repeat(600) };
  const bounded = await find(tools, 'civitai_download_review').execute(inputs.civitai_download_review);
  assert.ok(bounded.destination.length <= 4608); assert.equal(bounded.filename.length, 512); assert.equal(bounded.modelName.length, 512);
  response = { modelId: { token: privateValue }, versionId: -1, sizeBytes: Infinity, filename: { token: privateValue },
    destination: { token: privateValue }, sourceUrl: 'https://civitai.com/models/10?token=private' };
  assert.deepEqual(await find(tools, 'civitai_download_review').execute(inputs.civitai_download_review),
    { requiresReview: true, privatePaths: true });
});

test('Civitai mutation failures retain sanitized status and recovery reads never automatically retry downloads', async t => {
  let status = 409;
  const requests = [];
  const http = createAwiwHttpClient({ fetchImpl: async (url, options) => {
    requests.push({ url, method: options.method });
    if (options.method === 'POST') return Response.json({ error: privateValue, stack: privateValue, downloadUrl: 'https://private.invalid' }, { status });
    return Response.json({ items: [{ id: jobId, reviewId, kind: 'download', versionId, fileId, status: 'queued', completedBytes: 0, totalBytes: 42 }],
      total: 1, offset: 0, limit: 30, hasMore: false });
  } });
  t.after(() => http.close());
  const tools = createAwiwTools(http, { allowCivitaiDownloads: true });
  for (const name of writes) for (const code of [400, 401, 404, 409, 428, 500, 502, 504]) {
    status = code;
    const before = requests.length;
    await assert.rejects(find(tools, name).execute(inputs[name]), error => {
      assert.equal(error.statusCode, code); assert.equal(error.cause, undefined);
      assert.doesNotMatch(error.message + JSON.stringify(error), /fixture-civitai-private|fixture-credential|private\.invalid|stack/);
      return true;
    });
    assert.equal(requests.length, before + 1, 'an uncertain mutation cannot be replayed automatically');
  }
  const jobs = await find(tools, 'civitai_download_jobs_list').execute({ reviewId });
  assert.equal(jobs.items[0].id, jobId); assert.equal(jobs.items[0].reviewId, reviewId);
  assert.equal(requests.filter(request => request.method === 'POST').length, writes.length * 8);
  assert.equal(requests.at(-1).method, 'GET');
});

test('Civitai download CLI scope is explicit, independent, valueless and documented', () => {
  assert.deepEqual(parseMcpArgs(['--allow-civitai-downloads']), { allowCivitaiDownloads: true });
  assert.deepEqual(parseMcpArgs(['--allow-model-downloads', '--allow-civitai-downloads']),
    { allowModelDownloads: true, allowCivitaiDownloads: true });
  assert.deepEqual(parseMcpArgs(['--url', 'http://127.0.0.1:4173', '--allow-civitai-downloads', '--timeout-ms', '12000']),
    { url: 'http://127.0.0.1:4173', allowCivitaiDownloads: true, timeoutMs: 12000 });
  for (const args of [['--allow-civitai-downloads', 'true'], ['--allow-civitai-downloads', 'false'], ['--allow-civitai-downloads', '1'],
    ['--allow-civitai-downloads', '--allow-civitai-downloads'], ['--allow-civitai-downloads=true'], ['--allow-civitai-downloads=false'],
    ['--help', '--allow-civitai-downloads'], ['--allow-civitai-downloads', '--help'], ['allowCivitaiDownloads', 'true']])
    assert.throws(() => parseMcpArgs(args));
  assert.match(MCP_HELP, /--allow-civitai-downloads/);
});
