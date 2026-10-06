import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createCivitaiCurate} from '../backend/civitai-curate.mjs';
import {curateQuerySummary, curateCatalogSummary} from '../backend/civitai-curate-mcp-projections.mjs';

async function fixture(t) {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'awiw-curate-summary-')), state = {calls: [], prefs: {configured: true, mask: 1, revision: 1}, hold: null, failure: false, users: [{id: 123, username: 'fixture'}]};
  const images = Array.from({length: 5}, (_, index) => ({id: index + 1, type: 'image', username: 'fixture', createdAt: new Date(Date.UTC(2026, 9, 1, index)).toISOString(),
    width: 640, height: 480, baseModel: 'Pony', nsfwLevel: 1, url: 'https://image.civitai.com/fixture.jpg?token=private',
    resources: [{modelId: 10, modelVersionId: 11, name: 'Fixture model', type: 'LoRA'}], meta: {prompt: 'fixture coast', negativePrompt: 'bad fixtures', seed: 42, steps: 20, cfgScale: 7, sampler: 'Euler', clipSkip: 2, apiKey: 'private', path: 'C:\\private\\models', Model: 'C:\\private\\models', unknown: true}})).reverse();
  const stateVersion = {id: 11, modelId: 10, modelName: 'Fixture model', name: 'Fixture version', baseModel: 'Pony', type: 'LoRA', creator: 'fixture'};
  const client = {
    request: async (route, options = {}) => {
      state.calls.push({route, signal: options.signal}); if (state.hold) await state.hold(options.signal);
      if (state.failure) throw new Error('C:\\private\\models?token=private');
      if (route === '/api/v1/enums') return {BaseModel: ['Pony', 'SDXL']};
      if (route.startsWith('/api/v1/users?')) return {items: state.users};
      assert.ok(route.startsWith('/api/v1/images?'), 'Only isolated Curate provider fixtures are allowed.'); return {items: images, metadata: {}};
    },
    search: async (input, options) => {state.calls.push({input, signal: options.signal}); return {items: [{id: 10, name: 'Fixture model', type: 'LoRA', creator: 'fixture', versions: [stateVersion]}]};},
    resolve: async (identity, options) => {state.calls.push({identity, signal: options.signal}); return {versions: [stateVersion]};},
  };
  let service = await createCivitaiCurate({dataDir, client, mediaURL: value => value, getContentRatings: () => state.prefs});
  const server = http.createServer(async (req, res) => {
    const controller = new AbortController(); res.once('close', () => {if (!res.writableEnded) controller.abort();});
    let raw = ''; for await (const chunk of req) raw += chunk; const url = new URL(req.url, 'http://127.0.0.1');
    try {const result = await service.handle({method: req.method, path: url.pathname, query: url.searchParams, body: raw ? JSON.parse(raw) : {}, signal: controller.signal});
      if (res.destroyed) return; res.writeHead(result?.status || 200, {'Content-Type': 'application/json'}); res.end(JSON.stringify(result?.data));
    } catch (error) {if (res.destroyed) return; res.writeHead(error.statusCode || 500, {'Content-Type': 'application/json'}); res.end(JSON.stringify({error: {message: error.message}}));}
  }); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const send = (suffix, method = 'GET', body) => new Promise((resolve, reject) => {
    const serialized = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request({host: '127.0.0.1', port: server.address().port, path: '/api/civitai/curate' + suffix, method, headers: {'Content-Type': 'application/json', ...(serialized === undefined ? {} : {'Content-Length': Buffer.byteLength(serialized)})}}, res => {let raw = ''; res.setEncoding('utf8'); res.on('data', chunk => raw += chunk); res.on('end', () => resolve({status: res.statusCode, body: JSON.parse(raw)}));});
    req.on('error', reject); req.end(serialized);
  });
  const summary = (suffix, body, query = {}, method = body === undefined ? 'GET' : 'POST') => send(suffix + '?' + new URLSearchParams({view: 'summary', ...query}), method, body);
  const saved = async rules => (await summary('/feeds', {name: 'Fixture feed', rules: rules || {creators: ['fixture'], sort: 'Newest', period: 'AllTime'}})).body.feed;
  t.after(async () => {state.hold = null; server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await service.close(); const relative = path.relative(path.resolve(tmpdir()), path.resolve(dataDir));
    assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative) && path.basename(dataDir).startsWith('awiw-curate-summary-')); await rm(dataDir, {recursive: true, force: true});});
  return {dataDir, state, images, summary, send, saved, server, service: () => service, reopen: async () => {await service.close(); service = await createCivitaiCurate({dataDir, client, mediaURL: value => value, getContentRatings: () => state.prefs});}};
}

test('summary feed management has paged headers and normalized full rules while raw UI selection and policy stay compatible', async t => {
  const f = await fixture(t), raw = (await f.send('/feeds', 'POST', {name: 'Legacy mature feed', rules: {creators: ['fixture']}, mature: true})).body;
  await f.send('/selection', 'POST', {id: raw.id});
  const full = (await f.summary('/feeds/' + raw.id)).body.feed; assert.ok(!('userId' in full.rules.creators[0])); assert.equal(full.rules.creators[0].username, 'fixture');
  const updated = await f.summary('/feeds', {id: raw.id, revision: raw.revision, name: 'Renamed feed', rules: {creators: ['fixture'], sort: 'Newest', period: 'Day'}});
  assert.equal(updated.body.feed.revision, 2); assert.equal((await f.send('/feeds')).body.items[0].mature, true);
  assert.equal((await f.summary('/feeds/' + raw.id + '/favorite', {favorite: true})).body.feed.favorite, true);
  const other = await f.saved({baseModels: ['Pony']});
  const list = await f.summary('/feeds', undefined, {favorite: 'true', q: 'renamed', limit: '1'}); assert.equal(list.body.total, 1); assert.equal(list.body.items[0].id, raw.id); assert.ok(!('rules' in list.body.items[0])); assert.equal(list.body.selectedId, raw.id);
  assert.equal((await f.summary('/feeds', undefined, {offset: '1', limit: '1'})).body.items[0].id, other.id);
  await f.reopen(); assert.equal((await f.summary('/feeds/' + raw.id)).body.feed.name, 'Renamed feed'); assert.equal(f.state.calls.length, 0);
  assert.equal((await f.send('/feeds/' + other.id, 'DELETE')).status, 200, 'Legacy raw DELETE still accepts no revision body.');
});

test('canonical summary rules roundtrip directly through feed update without owner zero-ID sentinels', async t => {
  const f = await fixture(t), rules = {creators: ['fixture'], resources: [
    {kind: 'model', modelId: 10, name: 'Fixture model', type: 'LoRA', creator: 'fixture'},
    {kind: 'version', modelVersionId: 11, name: 'Version-only model', versionName: 'Fixture version'},
  ], baseModels: ['Pony'], includeTerms: ['coast'], excludeTerms: ['bad'], sort: 'Newest', period: 'AllTime'};
  const created = await f.saved(rules), full = (await f.summary('/feeds/' + created.id)).body.feed;
  assert.ok(!('userId' in full.rules.creators[0])); assert.ok(!('modelVersionId' in full.rules.resources[0])); assert.equal(full.rules.resources[0].modelId, 10);
  assert.ok(!('modelId' in full.rules.resources[1])); assert.equal(full.rules.resources[1].modelVersionId, 11);
  assert.equal(full.rules.resources[0].creator, 'fixture'); assert.equal(full.rules.resources[1].versionName, 'Fixture version');
  const updated = await f.summary('/feeds', {id: full.id, revision: full.revision, name: full.name, rules: full.rules}); assert.equal(updated.status, 200); assert.deepEqual(updated.body.feed.rules, full.rules); assert.equal(updated.body.feed.revision, full.revision + 1);
  const raw = (await f.send('/feeds')).body.items[0]; assert.equal(raw.rules.creators[0].userId, 0); assert.equal(raw.rules.resources[0].modelVersionId, 0); assert.equal(raw.rules.resources[1].modelId, 0);
});

test('creator suggestions without provider IDs roundtrip directly into summary creator append', async t => {
  const f = await fixture(t), feed = await f.saved({baseModels: ['Pony']}); f.state.users = [{username: 'username_only'}];
  const searched = await f.summary('/creators', {query: 'username_only'}); assert.equal(searched.status, 200);
  const suggestion = searched.body.items[0]; assert.deepEqual(suggestion, {username: 'username_only'});
  const added = await f.summary('/feeds/' + feed.id + '/creators', suggestion); assert.equal(added.status, 200); assert.equal(added.body.added, true);
  assert.deepEqual(added.body.feed.rules.creators, [suggestion]); assert.deepEqual((await f.summary('/feeds/' + feed.id)).body.feed.rules.creators, [suggestion]);
  assert.equal((await f.send('/feeds')).body.items[0].rules.creators[0].userId, 0, 'Raw normalized rules retain their legacy sentinel.');
});

test('strict Curate summary bodies and queries reject unsupported actions and selectors before network or persistence', async t => {
  const f = await fixture(t), baseline = await readFile(path.join(f.dataDir, 'civitai-curate.json'), 'utf8');
  for (const route of ['/feeds?view=summary&view=summary', '/feeds?view=wrong', '/feeds?view=summary&limit=101', '/feeds?view=summary&offset=01', '/feeds?view=summary&favorite=1', '/catalog?view=summary&unknown=1']) assert.equal((await f.send(route)).status, 400);
  for (const body of [{name: 'bad', rules: {}, mature: true}, {name: 'bad', rules: {}, favorite: true}, {name: 'bad', rules: {creators: 'fixture'}},
    {name: 'bad', rules: {creators: Array(9).fill('fixture')}}, {name: 'bad', rules: {includeTerms: Array(13).fill('fixture')}}, {name: 'bad', rules: {unknown: 'private'}},
    {name: 'bad', rules: {creators: [{username: 'fixture', userId: 0}]}}, {name: 'bad', rules: {creators: [{username: 123}]}}, {name: 'bad', rules: {period: false}},
    {name: 'bad', rules: {resources: [{kind: 'version', modelVersionId: '11'}]}}, {name: 'bad', rules: {resources: [{kind: 'version', modelVersionId: 11, name: 123}]}}, {name: 'bad\u0000', rules: {}}]) assert.equal((await f.summary('/feeds', body)).status, 400);
  assert.equal((await f.summary('/query', {rules: {}, background: true})).status, 400); assert.equal((await f.summary('/selection', {id: null})).status, 405);
  assert.equal((await f.summary('/collections', {selection: true})).status, 405); assert.equal((await f.summary('/resources', {references: []})).status, 400);
  assert.equal((await f.summary('/resource', {identity: 'https://private.invalid/models/10'})).status, 400); assert.equal((await f.summary('/creators', {query: 'fixture', apiKey: 'private'})).status, 400);
  assert.equal(f.state.calls.length, 0); assert.equal(await readFile(path.join(f.dataDir, 'civitai-curate.json'), 'utf8'), baseline);
});

test('summary delete checks the expected revision inside the serialized owner transaction', async t => {
  const f = await fixture(t), feed = await f.saved(), ops = f.service().operations;
  const save = ops.saveFeed({id: feed.id, revision: feed.revision, name: 'Changed before queued delete', rules: feed.rules});
  const remove = ops.removeFeed({feedId: feed.id, expectedRevision: feed.revision}); const rejected = assert.rejects(remove, {statusCode: 409}); await save; await rejected;
  const current = (await f.summary('/feeds/' + feed.id)).body.feed; assert.equal(current.revision, 2);
  assert.equal((await f.summary('/feeds/' + feed.id, {}, {}, 'DELETE')).status, 400); assert.equal((await f.summary('/feeds/' + feed.id, {revision: 1}, {}, 'DELETE')).status, 409);
  assert.equal((await f.summary('/feeds/' + feed.id, {revision: 2}, {}, 'DELETE')).body.removed, true); assert.equal((await f.summary('/feeds/' + feed.id)).status, 404);
});

test('summary creator append caps eight inside the owner while raw legacy append remains available', async t => {
  const f = await fixture(t), feed = await f.saved({creators: Array.from({length: 7}, (_, index) => 'fixture_' + index)});
  const result = await Promise.all([f.summary('/feeds/' + feed.id + '/creators', {username: 'eighth'}), f.summary('/feeds/' + feed.id + '/creators', {username: 'ninth'})]);
  assert.deepEqual(result.map(value => value.status).sort(), [200, 409]); assert.equal((await f.summary('/feeds/' + feed.id)).body.feed.selectorCounts.creators, 8);
  const duplicate = await f.summary('/feeds/' + feed.id + '/creators', {username: 'eighth'}); assert.equal(duplicate.body.added, false);
  assert.equal((await f.send('/feeds/' + feed.id + '/creators', 'POST', {username: 'legacy_extra'})).status, 200);
  const detail = (await f.summary('/feeds/' + feed.id)).body.feed; assert.equal(detail.selectorCounts.creators, 9); assert.equal(detail.rules.creators.length, 8); assert.equal(detail.rulesTruncated, true);
});

test('summary query preserves ordered cursors and cached page metadata with prompts opt-in and no preview/raw metadata leaks', async t => {
  const f = await fixture(t), feed = await f.saved(), first = await f.summary('/query', {feedId: feed.id, limit: 3});
  assert.equal(first.status, 200); assert.deepEqual(first.body.items.map(item => item.id), [5, 4, 3]); assert.match(first.body.nextCursor, /^curate_/); assert.equal(first.body.ordering, 'chronological');
  const item = first.body.items[0]; assert.equal(item.hasPrompt, true); assert.ok(!('prompt' in item)); assert.equal(item.parameters.seed, 42); assert.equal(item.parameters.sampler, 'Euler');
  assert.equal(item.contentRating.mask, 1); assert.equal(item.contentRating.known, true); assert.ok(!JSON.stringify(first.body).includes('private')); assert.ok(!('previewUrl' in item)); assert.ok(!('meta' in item));
  const page = await f.summary('/query', {feedId: feed.id, cursor: first.body.nextCursor, includePrompts: true, limit: 3}); assert.deepEqual(page.body.items.map(item => item.id), [2, 1]); assert.equal(page.body.items[0].prompt, 'fixture coast'); assert.equal(page.body.items[0].negativePrompt, 'bad fixtures');
  const calls = f.state.calls.length, cached = await f.summary('/feeds/' + feed.id + '/cache', undefined, {offset: '1', limit: '1', includePrompts: 'true'});
  assert.equal(cached.body.total, 3); assert.equal(cached.body.result.items[0].id, 4); assert.equal(cached.body.result.cached, true); assert.equal(cached.body.result.nextCursor, null); assert.equal(f.state.calls.length, calls);
  const raw = await f.send('/feeds/' + feed.id + '/cache'); assert.ok(raw.body.result.items[0].previewUrl.includes('private')); assert.equal(raw.body.result.items[0].meta.path, 'C:\\private\\models');
  const edited = await f.summary('/feeds', {id: feed.id, revision: feed.revision, name: 'Updated rules', rules: {creators: ['other'], sort: 'Newest'}});
  assert.equal(edited.status, 200); assert.equal((await f.summary('/query', {feedId: feed.id, cursor: first.body.nextCursor})).status, 409); assert.equal((await f.summary('/feeds/' + feed.id + '/cache')).body.result, null);
});

test('catalog, creator and exact resource summaries keep typed bounds and redact stale provider errors', async t => {
  const f = await fixture(t), catalog = await f.summary('/catalog'); assert.deepEqual(catalog.body.baseModels, ['Pony', 'SDXL']); assert.equal(catalog.body.baseModelCount, 2);
  assert.equal((await f.summary('/creators', {query: '@fixture'})).body.items[0].userId, 123);
  const resource = await f.summary('/resource', {identity: 'version:11'}); assert.equal(resource.body.items[0].modelId, 10); assert.equal(resource.body.items[0].versions[0].modelVersionId, 11);
  f.state.failure = true; const stale = await f.summary('/catalog'); assert.equal(stale.body.stale, true); assert.equal(stale.body.hasError, true); assert.deepEqual(stale.body.baseModels, ['Pony', 'SDXL']); assert.ok(!JSON.stringify(stale.body).includes('private'));
  f.state.failure = false; const feed = await f.saved(); await f.summary('/query', {feedId: feed.id}); f.state.failure = true;
  const cached = await f.summary('/query', {feedId: feed.id, refresh: true}); assert.equal(cached.status, 200); assert.equal(cached.body.stale, true); assert.equal(cached.body.hasError, true); assert.equal(cached.body.nextCursor, null); assert.ok(!('error' in cached.body));
});

test('rating revisions gate summary queries and invalidate cached reads and previous page sessions', async t => {
  const f = await fixture(t), feed = await f.saved(); f.state.prefs = {configured: false, mask: 0, revision: 0};
  assert.equal((await f.summary('/query', {feedId: feed.id})).status, 428); assert.equal((await f.summary('/feeds/' + feed.id + '/cache')).status, 428); assert.equal(f.state.calls.length, 0);
  f.state.prefs = {configured: true, mask: 1, revision: 1}; const page = await f.summary('/query', {feedId: feed.id, limit: 2});
  f.state.prefs = {configured: true, mask: 2, revision: 2}; assert.equal((await f.summary('/feeds/' + feed.id + '/cache')).body.result, null);
  assert.equal((await f.summary('/query', {feedId: feed.id, cursor: page.body.nextCursor})).status, 409);
  assert.equal((await f.summary('/resource', {identity: 'version:11'})).status, 200);
});

test('HTTP query disconnect aborts provider work and cannot publish a cached result', async t => {
  const f = await fixture(t), feed = await f.saved(), entered = Promise.withResolvers(); let observed;
  f.state.hold = async signal => {observed = signal; entered.resolve(); await new Promise(resolve => signal.addEventListener('abort', resolve, {once: true})); signal.throwIfAborted();};
  const req = http.request({host: '127.0.0.1', port: f.server.address().port, path: '/api/civitai/curate/query?view=summary', method: 'POST', headers: {'Content-Type': 'application/json'}});
  req.on('error', () => {}); req.end(JSON.stringify({feedId: feed.id})); await entered.promise; req.destroy();
  for (let n = 0; !observed.aborted && n < 100; n++) await new Promise(resolve => setTimeout(resolve, 5)); assert.equal(observed.aborted, true); f.state.hold = null;
  assert.equal((await f.summary('/feeds/' + feed.id + '/cache')).body.result, null);
});

test('maximum prompt/ref/reason image pages stay below 512000 JSON bytes and state every truncation', () => {
  const hostile = '\u0000\ud800한글🙂"\\'.repeat(500), number = Number.MAX_SAFE_INTEGER;
  const item = {id: number, username: hostile, createdAt: hostile, width: number, height: number, baseModel: hostile, nsfwLevel: number, metadataStatus: 'present',
    contentRating: {mask: 31, known: true, blocked: false, level: null}, prompt: hostile, negativePrompt: hostile,
    resources: Array.from({length: 12}, () => ({modelId: number, versionId: number, hash: 'A'.repeat(128), algorithm: hostile, name: hostile, type: hostile})),
    reasons: Array.from({length: 12}, () => ({kind: hostile, label: hostile, evidence: hostile})), meta: {seed: number, steps: number, cfgScale: number, clipSkip: number, sampler: hostile, path: 'private'}};
  const page = curateQuerySummary({items: Array(50).fill(item), nextCursor: 'curate_fixture'}, {includePrompts: true}); assert.equal(page.items.length, 50); assert.equal(page.nextCursor, 'curate_fixture');
  const projected = page.items[0]; assert.equal(projected.resources.length, 8); assert.equal(projected.reasons.length, 8); assert.equal(projected.resourcesTruncated, true); assert.equal(projected.reasonsTruncated, true);
  assert.equal(projected.promptTruncated, true); assert.equal(projected.negativePromptTruncated, true); assert.ok(Buffer.byteLength(JSON.stringify(projected.prompt)) - 2 <= 2048); assert.ok(Buffer.byteLength(JSON.stringify(projected.negativePrompt)) - 2 <= 2048);
  assert.ok(Buffer.byteLength(JSON.stringify(page)) <= 512000); assert.ok(!JSON.stringify(page).includes('private'));
  const catalog = curateCatalogSummary({baseModels: Array(600).fill(hostile)}); assert.equal(catalog.baseModels.length, 512); assert.equal(catalog.baseModelCount, 600); assert.equal(catalog.baseModelsTruncated, true); assert.ok(Buffer.byteLength(JSON.stringify(catalog)) <= 512000);
});

test('actual owner HTTP keeps all fifty hostile image records and bounded prompt and resource evidence', async t => {
  const f = await fixture(t), hostile = '\u0000\ud800한글🙂"\\'.repeat(1000), terms = Array.from({length: 12}, (_, index) => 'term_' + index + '한'.repeat(30));
  const source = f.images[0]; f.images.splice(0, f.images.length, ...Array.from({length: 50}, (_, index) => ({...source, id: 5000 + index,
    username: hostile, baseModel: hostile, meta: {...source.meta, prompt: terms.join(' ') + hostile, negativePrompt: hostile},
    resources: Array.from({length: 12}, (_, resourceIndex) => ({modelId: 1000 + resourceIndex, modelVersionId: 2000 + resourceIndex, name: hostile, type: hostile, hash: 'A'.repeat(128), algorithm: hostile})),
  })));
  const feed = await f.saved({creators: ['fixture'], includeTerms: terms, sort: 'Newest'});
  const result = await f.summary('/query', {feedId: feed.id, limit: 50, includePrompts: true}); assert.equal(result.status, 200); assert.equal(result.body.items.length, 50);
  assert.equal(new Set(result.body.items.map(item => item.id)).size, 50); assert.equal(result.body.nextCursor, null);
  assert.ok(result.body.items.every(item => item.resources.length === 8 && item.reasons.length === 8 && item.resourcesTruncated && item.reasonsTruncated && item.promptTruncated && item.negativePromptTruncated));
  assert.ok(Buffer.byteLength(JSON.stringify(result.body)) <= 512000); assert.ok(!JSON.stringify(result.body).includes('private'));
});
