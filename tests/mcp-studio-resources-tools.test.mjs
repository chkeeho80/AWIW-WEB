import test from 'node:test';
import assert from 'node:assert/strict';
import { createAwiwTools } from '../mcp/tools.mjs';
import { createAwiwMcpServer } from '../mcp/server.mjs';
import { createAwiwHttpClient } from '../mcp/awiw-http-client.mjs';
import { parseMcpArgs } from '../mcp/cli.mjs';

const reads = ['resources_list', 'resource_profile_read', 'resource_previews_read'];
const writes = ['resource_profile_update', 'resource_recent_record', 'resource_favorite_set'];
const inputs = { resources_list: {}, resource_profile_read: {}, resource_previews_read: { versionIds: [12, 71] },
  resource_profile_update: { username: '@fixture' }, resource_recent_record: { versionId: 12 },
  resource_favorite_set: { versionId: 12, favorite: true } };
const privateValue = 'fixture-resource-private token=fixture-credential C:/private-resource-path';
const find = (tools, name) => {
  const tool = tools.find(item => item.name === `awiw_civitai_studio_${name}`);
  assert.ok(tool, `Missing awiw_civitai_studio_${name}`); return tool;
};
const profile = patch => ({ username: 'fixture', hasApiKey: true, accountVerified: false, ...patch });
const item = patch => ({ id: 12, modelId: 10, modelName: 'Fixture model', name: 'v1', type: 'LORA', baseModel: 'SDXL',
  favorite: false, previewAvailable: true, textTruncated: false, ...patch });
const page = patch => ({ ...profile(), source: 'recent', contentRatingsRevision: null, items: [item()], nextCursor: null, ...patch });
const escapedBytes = value => Buffer.byteLength(JSON.stringify(value)) - 2;
const failClosed = error => error.statusCode === 502;

test('Studio resources add three default reads and three local mutations only under the existing Studio-write scope', () => {
  const http = { request() { throw new Error('Discovery must not call HTTP.'); } };
  const older = { allowWorkflowWrite: true, allowExecution: true, allowTaskControl: true, allowRuntimeControl: true,
    allowSettingsWrite: true, allowModelDownloads: true, allowCivitaiDownloads: true, allowCurateWrite: true, allowStudioSubmit: true };
  for (const options of [{}, older]) {
    const tools = createAwiwTools(http, options);
    for (const name of reads) {
      const tool = find(tools, name); assert.ok(tool.title); assert.ok(tool.description);
      assert.deepEqual(tool.annotations, { readOnlyHint: true, destructiveHint: false, idempotentHint: true,
        openWorldHint: name === 'resources_list' });
    }
    for (const name of writes) assert.equal(tools.some(tool => tool.name === `awiw_civitai_studio_${name}`), false);
  }
  assert.equal(createAwiwTools(http).length, 81);
  const enabled = createAwiwTools(http, { allowStudioWrite: true }); assert.equal(enabled.length, 97);
  for (const name of writes) assert.deepEqual(find(enabled, name).annotations,
    { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false });
  assert.equal(enabled.some(tool => tool.name === 'awiw_civitai_studio_draft_submit'), false);
  assert.equal(createAwiwTools(http, { allowStudioSubmit: true }).length, 84);
  for (const value of ['true', 1, null, {}]) {
    assert.equal(createAwiwTools(http, { allowStudioWrite: value }).length, 81);
    assert.throws(() => createAwiwMcpServer({ http, allowStudioWrite: value }), /boolean/);
  }
  assert.deepEqual(parseMcpArgs(['--allow-studio-write']), { allowStudioWrite: true });
  assert.throws(() => parseMcpArgs(['--allow-studio-resources']));
});

test('Studio resource requests use fixed summary routes, minimal owner fields and the caller signal without normalizing provider cursors', async () => {
  const calls = [], signal = new AbortController().signal, query = { view: 'summary' }, base = '/api/civitai/studio';
  const tools = createAwiwTools({ async request(request, options) {
    calls.push({ request, signal: options.signal });
    if (request.path === `${base}/resources`) return page({ source: request.query.source });
    if (request.path === `${base}/resource-profile`) return profile({ username: request.body?.username === '@ ' ? '' : 'fixture' });
    if (request.path === `${base}/resource-previews`) return { items: request.query.ids ? request.query.ids.split(',').map(id => ({ id: Number(id), previewAvailable: false })) : [] };
    return { resource: item({ favorite: request.body.favorite ?? false }) };
  } }, { allowStudioWrite: true });
  const cases = [
    ['resources_list', {}, { path: `${base}/resources`, query: { ...query, source: 'recent' } }],
    ['resources_list', { source: 'all', q: 'fixture', cursor: 'cursor/opaque?value=1' },
      { path: `${base}/resources`, query: { ...query, source: 'all', q: 'fixture', cursor: 'cursor/opaque?value=1' } }],
    ['resources_list', { source: 'favorites', cursor: 'local:24' }, { path: `${base}/resources`, query: { ...query, source: 'favorites', cursor: 'local:24' } }],
    ['resource_profile_read', {}, { path: `${base}/resource-profile`, query }],
    ['resource_previews_read', { versionIds: [71, 12] }, { path: `${base}/resource-previews`, query: { ...query, ids: '71,12' } }],
    ['resource_previews_read', { versionIds: [] }, { path: `${base}/resource-previews`, query: { ...query, ids: '' } }],
    ['resource_profile_update', inputs.resource_profile_update, { method: 'POST', path: `${base}/resource-profile`, query, body: { username: '@fixture' } }],
    ['resource_profile_update', { username: ' @fixture ' }, { method: 'POST', path: `${base}/resource-profile`, query, body: { username: ' @fixture ' } }],
    ['resource_profile_update', { username: '@ ' }, { method: 'POST', path: `${base}/resource-profile`, query, body: { username: '@ ' } }],
    ['resource_recent_record', inputs.resource_recent_record, { method: 'POST', path: `${base}/resources/12/selected`, query, body: {} }],
    ['resource_favorite_set', inputs.resource_favorite_set, { method: 'POST', path: `${base}/resources/12/favorite`, query, body: { favorite: true } }],
  ];
  for (const [name, input] of cases) {
    const data = await find(tools, name).execute(input, { signal });
    if (name === 'resource_profile_update' && input.username === '@ ') assert.equal(data.username, '');
  }
  assert.deepEqual(calls.map(call => call.request), cases.map(([, , request]) => request));
  assert.ok(calls.every(call => call.signal === signal && !Object.hasOwn(call.request, 'headers')));
});

test('strict resource inputs reject injected fields, malformed Unicode, wrong cursor modes and noncanonical typed IDs before HTTP', async () => {
  let calls = 0;
  const tools = createAwiwTools({ async request() { calls++; return {}; } }, { allowStudioWrite: true });
  for (const name of [...reads, ...writes]) for (const extra of [{ url: 'https://private.invalid' }, { path: '../resources' },
    { body: {} }, { method: 'DELETE' }, { headers: { Authorization: privateValue } }, { view: 'raw' }, { allowStudioWrite: true },
    { apiKey: privateValue }, { thumbnailUrl: privateValue }, { draftId: 'studio_fixture' }, { publish: true }, { retry: true }])
    await assert.rejects(find(tools, name).execute({ ...inputs[name], ...extra }));
  for (const bad of ['x\n', 'x\r', 'x\u0000', 'x\u007f', 'x\u0085', 'x\u200b', 'x\ud800']) {
    await assert.rejects(find(tools, 'resources_list').execute({ q: bad }));
    await assert.rejects(find(tools, 'resources_list').execute({ source: 'all', cursor: bad }));
    await assert.rejects(find(tools, 'resource_profile_update').execute({ username: bad }));
  }
  for (const source of [null, 1, 'owned', 'Recent']) await assert.rejects(find(tools, 'resources_list').execute({ source }));
  for (const source of ['recent', 'favorites']) for (const cursor of ['remote', 'local:01', 'local:-1', 'local:1000000', 'local:24\n'])
    await assert.rejects(find(tools, 'resources_list').execute({ source, cursor }));
  for (const source of ['all', 'mine']) await assert.rejects(find(tools, 'resources_list').execute({ source, cursor: 'local:24' }));
  for (const q of [null, 1, 'x'.repeat(513)]) await assert.rejects(find(tools, 'resources_list').execute({ q }));
  for (const cursor of [null, 1, 'x'.repeat(2049)]) await assert.rejects(find(tools, 'resources_list').execute({ source: 'all', cursor }));
  for (const username of [null, 1, 'x'.repeat(101), '@ fixture', 'https://civitai.com/user/fixture', 'fixture@example.test', '../fixture'])
    await assert.rejects(find(tools, 'resource_profile_update').execute({ username }));
  for (const versionId of [undefined, null, '12', 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, '12/selected']) {
    for (const name of ['resource_recent_record', 'resource_favorite_set']) await assert.rejects(find(tools, name).execute({ ...inputs[name], versionId }));
    await assert.rejects(find(tools, 'resource_previews_read').execute({ versionIds: [versionId] }));
  }
  for (const versionIds of [undefined, null, '12,71', [12, 12], Array.from({ length: 51 }, (_, index) => index + 1)])
    await assert.rejects(find(tools, 'resource_previews_read').execute({ versionIds }));
  for (const favorite of [undefined, null, 'true', 1]) await assert.rejects(find(tools, 'resource_favorite_set').execute({ versionId: 12, favorite }));
  assert.equal(calls, 0);
  assert.equal(find(tools, 'resources_list').inputSchema.safeParse({ source: 'recent', cursor: 'local:0' }).success, true);
  assert.equal(find(tools, 'resource_recent_record').inputSchema.safeParse({ versionId: Number.MAX_SAFE_INTEGER }).success, true);
  assert.equal(find(tools, 'resource_profile_update').inputSchema.safeParse({ username: '' }).success, true);
});

test('resource summaries preserve selectable identities and honest truncation while removing private provider fields and preview URLs', async () => {
  let response = page({ username: '공개.creator', contentRatingsRevision: 7,
    items: [item({ modelName: `Fixture\u200b\u0001${'🎨'.repeat(300)}`, name: 'n'.repeat(900), textTruncated: false,
      thumbnailUrl: privateValue, images: [{ url: privateValue }], files: [{ path: privateValue }], positive: privateValue,
      hashes: { SHA256: privateValue }, error: privateValue, raw: privateValue }), item({ id: 71, previewAvailable: false, textTruncated: true })],
    key: privateValue, accountId: 42, email: privateValue, total: 999, hasMore: true, limit: 100, raw: privateValue });
  const tools = createAwiwTools({ async request() { return response; } }, { allowStudioWrite: true });
  const data = await find(tools, 'resources_list').execute({});
  assert.equal(data.source, 'recent'); assert.equal(data.username, '공개.creator'); assert.equal(data.accountVerified, false);
  assert.equal(data.contentRatingsRevision, 7); assert.deepEqual(data.items.map(item => item.id), [12, 71]);
  assert.equal(data.items[0].modelId, 10); assert.equal(data.items[0].previewAvailable, true);
  assert.ok(data.items.every(item => item.textTruncated === true));
  assert.ok(escapedBytes(data.items[0].modelName) <= 768 && escapedBytes(data.items[0].name) <= 768);
  assert.doesNotMatch(data.items[0].modelName, /[\p{Cc}\p{Cf}]/u);
  assert.equal(JSON.stringify(data).includes(privateValue), false);
  for (const key of ['accountId', 'email', 'key', 'total', 'limit', 'hasMore', 'raw']) assert.equal(Object.hasOwn(data, key), false);
  data.items[0].name = 'caller mutation'; assert.equal(response.items[0].name.length, 900);
  for (const name of ['resource_recent_record', 'resource_favorite_set']) {
    response = { resource: item({ favorite: name === 'resource_favorite_set', thumbnailUrl: privateValue, files: [privateValue] }), raw: privateValue };
    const result = await find(tools, name).execute(inputs[name]); assert.equal(result.resource.id, 12);
    assert.equal(JSON.stringify(result).includes(privateValue), false);
  }
});

test('resource profile replies preserve the public creator filter without claiming authenticated account identity', async () => {
  let response;
  const tools = createAwiwTools({ async request() { return response; } }, { allowStudioWrite: true });
  for (const username of ['', '공개.creator', 'u'.repeat(100)]) {
    response = profile({ username, accountVerified: true, accountId: 42, apiKey: privateValue, email: privateValue, profileUrl: privateValue });
    assert.deepEqual(await find(tools, 'resource_profile_read').execute({}), profile({ username }));
    assert.deepEqual(await find(tools, 'resource_profile_update').execute({ username }), profile({ username }));
  }
  for (const patch of [{ username: '@fixture' }, { username: 'x'.repeat(101) }, { username: 'x\u200b' },
    { username: 'x\ud800' }, { username: 'https://private.invalid' }, { hasApiKey: 'true' }]) {
    response = profile(patch); await assert.rejects(find(tools, 'resource_profile_read').execute({}), failClosed);
  }
  for (const username of ['wrongCreator', '']) {
    response = profile({ username });
    await assert.rejects(find(tools, 'resource_profile_update').execute({ username: ' @fixture ' }), failClosed);
  }
});

test('resource preview availability requires exact requested IDs, order and explicit booleans without fetching or forwarding URLs', async () => {
  let response = { items: [{ id: 71, previewAvailable: true, thumbnailUrl: privateValue }, { id: 12, previewAvailable: false, url: privateValue }] };
  const tools = createAwiwTools({ async request() { return response; } });
  assert.deepEqual(await find(tools, 'resource_previews_read').execute({ versionIds: [71, 12] }),
    { items: [{ id: 71, previewAvailable: true }, { id: 12, previewAvailable: false }] });
  for (const items of [[], [response.items[0]], [...response.items].reverse(), [response.items[0], response.items[0]],
    [{ id: 71, thumbnailUrl: '/api/civitai/media/' + 'a'.repeat(64) }, response.items[1]],
    [{ id: 71, previewAvailable: 'true' }, response.items[1]], [{ id: '71', previewAvailable: true }, response.items[1]]]) {
    await assert.rejects(find(createAwiwTools({ async request() { return { items }; } }), 'resource_previews_read').execute({ versionIds: [71, 12] }), failClosed);
  }
  response = { items: [] }; assert.deepEqual(await find(tools, 'resource_previews_read').execute({ versionIds: [] }), { items: [] });
});

test('resource list replies reject bad identities, excessive flattened pages and guessed or mode-changing pagination', async () => {
  let response;
  const tools = createAwiwTools({ async request() { return response; } }, { allowStudioWrite: true });
  for (const patch of [{ source: 'all' }, { source: undefined }, { hasApiKey: undefined },
    { contentRatingsRevision: -1 }, { contentRatingsRevision: '7' }, { nextCursor: 'local:01' }, { nextCursor: 'local:24\n' },
    { nextCursor: 'remote' }, { items: [item({ id: 0 })] }, { items: [item({ modelId: '10' })] },
    { items: [item({ favorite: 1 })] }, { items: [item({ previewAvailable: undefined })] },
    { items: [item(), item()] }, { items: Array.from({ length: 25 }, (_, index) => item({ id: index + 1 })) }]) {
    response = page(patch); await assert.rejects(find(tools, 'resources_list').execute({}), failClosed);
  }
  response = page({ source: 'all', nextCursor: 'provider-next', items: Array.from({ length: 201 }, (_, index) => item({ id: index + 1 })) });
  await assert.rejects(find(tools, 'resources_list').execute({ source: 'all' }), failClosed);
  for (const nextCursor of ['local:24', 'x\u200b', 'x\ud800', 'x'.repeat(2049)]) {
    response = page({ source: 'all', nextCursor }); await assert.rejects(find(tools, 'resources_list').execute({ source: 'all' }), failClosed);
  }
  response = page({ source: 'all', nextCursor: '' }); assert.equal((await find(tools, 'resources_list').execute({ source: 'all' })).nextCursor, null);
  response = { resource: item({ id: 71 }) }; await assert.rejects(find(tools, 'resource_recent_record').execute({ versionId: 12 }), failClosed);
  response = { resource: item({ favorite: false }) }; await assert.rejects(find(tools, 'resource_favorite_set').execute({ versionId: 12, favorite: true }), failClosed);
});

test('maximum flattened resource pages retain all 200 version IDs within the protocol byte budget under hostile Unicode and JSON escapes', async () => {
  let response;
  const tools = createAwiwTools({ async request() { return response; } });
  for (const character of ['🎨', '"', '\\', '\u0001', '\u200b', '\ud800']) {
    const fill = character.repeat(1000);
    response = page({ source: 'all', contentRatingsRevision: 7, nextCursor: 'opaque/' + 'c'.repeat(2000),
      items: Array.from({ length: 200 }, (_, index) => item({ id: index + 1, modelId: Math.floor(index / 10) + 1,
        modelName: fill, name: fill, type: fill, baseModel: fill })) });
    const data = await find(tools, 'resources_list').execute({ source: 'all' });
    assert.deepEqual(data.items.map(item => item.id), Array.from({ length: 200 }, (_, index) => index + 1));
    assert.equal(data.nextCursor, response.nextCursor); assert.ok(data.items.every(item => item.textTruncated));
    assert.ok(data.items.every(item => escapedBytes(item.modelName) <= 768 && escapedBytes(item.name) <= 768
      && escapedBytes(item.type) <= 150 && escapedBytes(item.baseModel) <= 300));
    const bytes = Buffer.byteLength(JSON.stringify({ data })); assert.ok(bytes <= 512000, `${bytes} bytes`);
  }
});

test('unknown resource mutation outcomes retain sanitized status and recover through reads without automatic replay', async t => {
  const calls = []; let statusCode = 409;
  const http = createAwiwHttpClient({ fetchImpl: async (url, options) => {
    calls.push({ url, method: options.method }); return Response.json({ error: privateValue, stack: privateValue }, { status: statusCode });
  } });
  t.after(() => http.close());
  const tools = createAwiwTools(http, { allowStudioWrite: true });
  for (const code of [400, 401, 403, 404, 409, 413, 499, 500, 502, 504]) {
    statusCode = code;
    for (const name of writes) {
      const before = calls.length;
      await assert.rejects(find(tools, name).execute(inputs[name]), error => {
        assert.equal(error.statusCode, code); assert.equal(error.message.includes(privateValue), false); return true;
      });
      assert.equal(calls.length, before + 1);
    }
  }
  const recoveryCalls = [], recovering = createAwiwTools({ async request(request) {
    recoveryCalls.push(request);
    if (request.method === 'POST') throw Object.assign(new Error(privateValue), { statusCode: 504 });
    return page({ source: request.query.source, items: [item({ favorite: true })] });
  } }, { allowStudioWrite: true });
  await assert.rejects(find(recovering, 'resource_favorite_set').execute(inputs.resource_favorite_set));
  assert.equal((await find(recovering, 'resources_list').execute({ source: 'favorites' })).items[0].favorite, true);
  assert.equal(recoveryCalls.length, 2); assert.equal(recoveryCalls[0].method, 'POST'); assert.equal(recoveryCalls[1].method, undefined);
});
