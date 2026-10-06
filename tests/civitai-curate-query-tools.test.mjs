import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import { createCivitaiCurate } from '../backend/civitai-curate.mjs';

const image = (id, extra = {}) => ({ id, type: 'image', nsfwLevel: 1,
  url: 'https://private.invalid/preview-token', createdAt: new Date(Date.UTC(2026, 8, 1) + id * 1000).toISOString(),
  meta: { prompt: 'fixture coast', negativePrompt: 'fixture fog', private: 'private metadata' }, ...extra });
const rules = (name = 'artist') => ({ creators: [{ username: name }], sort: 'Newest' });
const action = (extra = {}) => ({ requestId: randomUUID(), rules: rules(), ...extra });
const abortable = signal => new Promise((_, reject) => {
  if (signal.aborted) reject(signal.reason);
  else signal.addEventListener('abort', () => reject(signal.reason), { once: true });
});

function gate() {
  let release, enter;
  return { wait: new Promise(resolve => { release = resolve; }), release,
    entered: new Promise(resolve => { enter = resolve; }), enter };
}

async function until(check) {
  for (let index = 0; index < 300; index++) {
    const value = await check();
    if (value) return value;
    await pause(3);
  }
  throw new Error('The fixture query did not settle.');
}

async function fixture(t, handler = () => ({ items: [image(3), image(2), image(1)], metadata: {} })) {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-curate-query-tools-'));
  const state = { calls: [], prefs: { configured: true, mask: 1, revision: 1 } };
  const options = { dataDir, getContentRatings: () => state.prefs,
    client: { request(path, options) {
      state.calls.push({ path, signal: options.signal });
      return handler(new URL(path, 'https://civitai.com'), options, state);
    } } };
  let service = await createCivitaiCurate(options);
  t.after(async () => {
    await service.close();
    assert.equal(dirname(dataDir), tmpdir());
    assert.ok(basename(dataDir).startsWith('awiw-curate-query-tools-'));
    await rm(dataDir, { recursive: true, force: true });
  });
  return { state, dataDir, service: () => service, ops: () => service.queryOperations,
    async reopen() { await service.close(); service = await createCivitaiCurate(options); },
    async http(method, suffix, body = {}, query = { view: 'summary' }, signal) {
      return service.handle({ method, path: '/api/civitai/curate/' + suffix, body, query: new URLSearchParams(query), signal });
    },
    async done(jobId) {
      return until(async () => {
        const job = await service.queryOperations.queryGet({ jobId });
        return job.status !== 'running' ? job : null;
      });
    },
  };
}

test('new Curate query owner preserves all 26 UI operations and validates before cloning getters or admitting jobs', async t => {
  const f = await fixture(t);
  assert.equal(Object.keys(f.service().operations).length, 26);
  assert.ok(Object.isFrozen(f.ops()));
  assert.deepEqual(Object.keys(f.ops()), ['rulesQuery', 'queryStart', 'queryGet', 'queryCancel']);
  const baseline = await readFile(join(f.dataDir, 'civitai-curate.json'), 'utf8');
  let accessed = 0;
  const getter = { requestId: randomUUID(), get rules() { accessed++; return {}; } };
  await assert.rejects(f.ops().queryStart(getter), { statusCode: 400 });
  const array = [];
  Object.defineProperty(array, 0, { enumerable: true, get() { accessed++; return { username: 'artist' }; } });
  await assert.rejects(f.ops().rulesQuery({ rules: { creators: array } }), { statusCode: 400 });
  assert.equal(accessed, 0);
  const invalid = [
    action({ requestId: randomUUID() + '\n' }), action({ rules: { creators: ['artist'] } }),
    action({ rules: { resources: ['model:11'] } }), action({ rules: { creators: [{ username: 'artist', userId: '1' }] } }),
    action({ rules: { creators: [{ username: 'artist', private: 'private' }] } }),
    action({ rules: { creators: [{ username: '　' }] } }),
    action({ rules: { creators: [{ username: '@' }] } }),
    action({ rules: { baseModels: ['   '] } }), action({ rules: { includeTerms: ['　'] } }),
    action({ rules: { excludeTerms: ['\u00a0'] } }),
    action({ rules: { baseModels: ['bad\ud800'] } }), action({ rules: { includeTerms: ['bad\u0000'] } }),
    action({ rules: { creators: Array(9).fill({ username: 'artist' }) } }),
    action({ rules: { resources: [{ kind: 'model', modelId: 11, modelVersionId: 12 }] } }),
    action({ rules: { includeTerms: Array(13).fill('coast') } }), action({ limit: '24' }),
    action({ refresh: 'true' }), action({ mature: true }), action({ feedRevision: 1 }),
    action({ cursor: 'curate_' + randomUUID() + '\n' }), action({ includePrompts: true }),
  ];
  for (const input of invalid) {
    await assert.rejects(f.ops().queryStart(input), { statusCode: 400 });
    await assert.rejects(f.ops().queryGet({ jobId: 'query_' + input.requestId }), error => [400, 404].includes(error.statusCode));
  }
  assert.equal(f.state.calls.length, 0);
  assert.equal(await readFile(join(f.dataDir, 'civitai-curate.json'), 'utf8'), baseline);
});

test('strict rules foreground queries preserve opaque single-use cursors without saving a feed or exposing raw fields', async t => {
  const f = await fixture(t);
  const baseline = await readFile(join(f.dataDir, 'civitai-curate.json'), 'utf8');
  const first = (await f.http('POST', 'conditions/query', { rules: rules(), limit: 1 })).data;
  assert.equal(first.items[0].id, 3);
  assert.ok(first.nextCursor);
  assert.equal(first.feedId, null);
  assert.equal(first.items[0].prompt, undefined);
  assert.equal(first.items[0].pageUrl, 'https://civitai.com/images/3');
  assert.doesNotMatch(JSON.stringify(first), /preview-token|private metadata|previewUrl|negativePrompt/);
  const second = await f.ops().rulesQuery({ rules: rules(), limit: 1, cursor: first.nextCursor, includePrompts: true });
  assert.equal(second.items[0].id, 2);
  assert.equal(second.items[0].prompt, 'fixture coast');
  await assert.rejects(f.ops().rulesQuery({ rules: rules(), cursor: first.nextCursor }), { statusCode: 409 });
  await assert.rejects(f.ops().rulesQuery({ rules: rules('other'), cursor: second.nextCursor }), { statusCode: 409 });
  assert.equal(await readFile(join(f.dataDir, 'civitai-curate.json'), 'utf8'), baseline);
});

test('concurrent request ID starts share one admitted query and equivalent normalized inputs replay its receipt', async t => {
  const hold = gate();
  const f = await fixture(t, async () => { hold.enter(); await hold.wait; return { items: [image(1)], metadata: {} }; });
  t.after(() => hold.release());
  const input = action();
  const [first, second] = await Promise.all([f.ops().queryStart(input), f.ops().queryStart({ ...input, limit: 24, refresh: false })]);
  assert.equal(first.jobId, 'query_' + input.requestId);
  assert.equal(second.jobId, first.jobId);
  assert.equal(first.reused, false);
  assert.equal(second.reused, true);
  assert.equal(first.expiresAt, null);
  assert.equal(first.ephemeral, true);
  await hold.entered;
  assert.equal(f.state.calls.length, 1);
  await assert.rejects(f.ops().queryStart({ ...input, limit: 2 }), { statusCode: 409 });
  await assert.rejects(f.ops().queryStart({ ...input, rules: rules('different') }), { statusCode: 409 });
  hold.release();
  const done = await f.done(first.jobId);
  assert.equal(done.status, 'done');
  assert.ok(Number.isFinite(Date.parse(done.expiresAt)));
  assert.equal(done.canCancel, false);
  assert.equal((await f.ops().queryStart(input)).reused, true);
  assert.equal(f.state.calls.length, 1);
});

test('saved feed starts require the current revision and retained completed receipts reject subsequent edits', async t => {
  const f = await fixture(t);
  const feed = await f.service().operations.saveFeed({ name: 'Saved', rules: { creators: ['artist'], sort: 'Newest' } });
  const input = { requestId: randomUUID(), feedId: feed.id, feedRevision: feed.revision, limit: 1 };
  await assert.rejects(f.ops().queryStart({ ...input, feedRevision: 2 }), { statusCode: 409 });
  await assert.rejects(f.ops().queryStart({ ...input, feedRevision: '1' }), { statusCode: 400 });
  await assert.rejects(f.ops().queryStart({ ...input, rules: {} }), { statusCode: 400 });
  assert.equal(f.state.calls.length, 0);
  const started = await f.ops().queryStart(input);
  const done = await f.done(started.jobId);
  assert.equal(done.result.feedRevision, 1);
  assert.equal((await f.service().operations.readFeedCache({ feedId: feed.id })).result.items.length, 1);
  await f.service().operations.saveFeed({ ...feed, name: 'Edited', rules: feed.rules });
  await assert.rejects(f.ops().queryGet({ jobId: started.jobId }), { statusCode: 409 });
  await assert.rejects(f.ops().queryCancel({ jobId: started.jobId }), { statusCode: 409 });
  await assert.rejects(f.ops().queryStart(input), { statusCode: 409 });
  assert.equal((await f.service().operations.readFeedCache({ feedId: feed.id })).result, null);
});

test('saved legacy feeds larger than the safe query bound remain available to UI but cannot create a summary job', async t => {
  const f = await fixture(t);
  const feed = await f.service().operations.saveFeed({ name: 'Legacy', rules: { creators: Array.from({ length: 9 }, (_, index) => 'artist' + index) } });
  const input = { requestId: randomUUID(), feedId: feed.id, feedRevision: 1 };
  await assert.rejects(f.ops().queryStart(input), { statusCode: 400 });
  await assert.rejects(f.ops().queryGet({ jobId: 'query_' + input.requestId }), { statusCode: 404 });
  assert.equal((await f.service().operations.getFeed({ feedId: feed.id })).rules.creators.length, 9);
  assert.equal(f.state.calls.length, 0);
});

test('summary get and cancel cannot read or mutate a UI-origin background job', async t => {
  const f = await fixture(t, (_, { signal }) => abortable(signal));
  const ui = await f.service().operations.startFeedQuery({ rules: {}, limit: 1 });
  await assert.rejects(f.ops().queryGet({ jobId: ui.jobId }), { statusCode: 404 });
  await assert.rejects(f.ops().queryCancel({ jobId: ui.jobId }), { statusCode: 404 });
  assert.equal((await f.service().operations.getFeedQuery({ jobId: ui.jobId })).status, 'running');
  assert.equal((await f.service().operations.cancelFeedQuery({ jobId: ui.jobId })).status, 'failed');
});

test('explicit background cancellation preserves a terminal receipt while a shared provider query finishes for another consumer', async t => {
  const hold = gate();
  const f = await fixture(t, async (_, { signal }) => {
    hold.enter(); await Promise.race([hold.wait, abortable(signal)]);
    return { items: [image(1)], metadata: {} };
  });
  t.after(() => hold.release());
  const a = await f.ops().queryStart(action());
  const b = await f.ops().queryStart(action());
  await hold.entered;
  const canceled = await f.ops().queryCancel({ jobId: a.jobId });
  assert.equal(canceled.status, 'failed');
  assert.equal(canceled.cancelRequested, true);
  assert.equal(canceled.canCancel, false);
  assert.equal(canceled.issueCode, 'cancelled');
  assert.equal(canceled.result, null);
  assert.equal(f.state.calls[0].signal.aborted, false);
  hold.release();
  assert.equal((await f.done(b.jobId)).status, 'done');
  assert.deepEqual(await f.ops().queryGet({ jobId: a.jobId }), canceled);
  assert.equal(f.state.calls.length, 1);
});

test('a lost caller wait after admission does not cancel background work and pre-aborted calls admit nothing', async t => {
  const controller = new AbortController();
  const hold = gate();
  const f = await fixture(t, async () => {
    hold.enter(); controller.abort(); await hold.wait;
    return { items: [image(1)], metadata: {} };
  });
  t.after(() => hold.release());
  const input = action();
  const pending = f.ops().queryStart(input, { signal: controller.signal });
  const receipt = await pending.catch(error => error);
  await hold.entered;
  assert.ok(receipt.jobId === 'query_' + input.requestId || receipt.statusCode === 499);
  const recovered = await f.ops().queryGet({ jobId: 'query_' + input.requestId });
  assert.equal(recovered.status, 'running');
  assert.equal(recovered.cancelRequested, false);
  hold.release();
  assert.equal((await f.done(recovered.jobId)).status, 'done');
  const another = action();
  await assert.rejects(f.ops().queryStart(another, { signal: controller.signal }), { statusCode: 499 });
  await assert.rejects(f.ops().queryGet({ jobId: 'query_' + another.requestId }), { statusCode: 404 });
  assert.equal(f.state.calls.length, 1);
});

test('provider failures become stable safe receipts and do not expose private errors', async t => {
  const f = await fixture(t, () => { throw Object.assign(new Error('private-token C:\\private\\file https://private.invalid'), { statusCode: 502 }); });
  const started = await f.ops().queryStart(action());
  const failed = await f.done(started.jobId);
  assert.equal(failed.status, 'failed');
  assert.equal(failed.issueCode, 'provider_unavailable');
  assert.equal(failed.result, null);
  assert.doesNotMatch(JSON.stringify(failed), /private|errorStatus|error"/);
  await assert.rejects(f.http('POST', 'conditions/query', { rules: {} }), error => error.statusCode === 502 && !/private/.test(error.message));
});

test('background result paging keeps all fifty rows and bounds opt-in Unicode prompts below the MCP response budget', async t => {
  const raw = id => image(id, { meta: { prompt: '한😀'.repeat(10000), negativePrompt: '漢😄'.repeat(10000), private: 'hidden' } });
  const f = await fixture(t, () => ({ items: Array.from({ length: 50 }, (_, index) => raw(index + 1)), metadata: {} }));
  const started = await f.ops().queryStart(action({ rules: {}, limit: 50 }));
  const first = await f.done(started.jobId);
  assert.equal(first.result.total, 50);
  assert.equal(first.result.items.length, 24);
  assert.equal(first.result.hasMore, true);
  const complete = await f.ops().queryGet({ jobId: started.jobId, limit: 50, includePrompts: true });
  assert.equal(complete.result.items.length, 50);
  assert.ok(complete.result.items.every(item => item.prompt.isWellFormed() && item.promptTruncated && item.negativePromptTruncated));
  assert.ok(Buffer.byteLength(JSON.stringify(complete)) < 512000);
  assert.equal(complete.result.hasMore, false);
  const tail = await f.ops().queryGet({ jobId: started.jobId, offset: 49, limit: 1 });
  assert.deepEqual(tail.result.items.map(item => item.id), [50]);
  const beyond = await f.ops().queryGet({ jobId: started.jobId, offset: 50, limit: 1 });
  assert.equal(beyond.result.offset, 50);
  assert.equal(beyond.result.items.length, 0);
  assert.equal(beyond.result.total, 50);
});

test('ratings revisions invalidate retained results and replay even when the selected rating mask stays equal', async t => {
  const f = await fixture(t);
  const input = action();
  const started = await f.ops().queryStart(input);
  await f.done(started.jobId);
  f.state.prefs = { ...f.state.prefs, revision: 2 };
  await assert.rejects(f.ops().queryGet({ jobId: started.jobId }), { statusCode: 409 });
  await assert.rejects(f.ops().queryStart(input), { statusCode: 409 });
  assert.equal(f.state.calls.length, 1);
});

test('unconfigured ratings reject starts before recording a receipt or calling the provider', async t => {
  const f = await fixture(t);
  f.state.prefs = { configured: false, mask: 1, revision: 1 };
  const input = action();
  await assert.rejects(f.ops().queryStart(input), { statusCode: 428 });
  f.state.prefs.configured = true;
  await assert.rejects(f.ops().queryGet({ jobId: 'query_' + input.requestId }), { statusCode: 404 });
  assert.equal(f.state.calls.length, 0);
});

test('a background cursor is reserved before admission so concurrent starts cannot consume the same page twice', async t => {
  const f = await fixture(t);
  const first = await f.ops().rulesQuery({ rules: rules(), limit: 1 });
  const inputs = [action({ cursor: first.nextCursor, limit: 1 }), action({ cursor: first.nextCursor, limit: 1 })];
  const settled = await Promise.allSettled(inputs.map(input => f.ops().queryStart(input)));
  assert.equal(settled.filter(item => item.status === 'fulfilled').length, 1);
  const failure = settled.find(item => item.status === 'rejected');
  assert.equal(failure.reason.statusCode, 409);
  const started = settled.find(item => item.status === 'fulfilled').value;
  assert.equal((await f.done(started.jobId)).result.items[0].id, 2);
  const rejectedInput = inputs[settled.findIndex(item => item.status === 'rejected')];
  await assert.rejects(f.ops().queryGet({ jobId: 'query_' + rejectedInput.requestId }), { statusCode: 404 });
});

test('a stale or mismatched continuation is rejected without creating a background job', async t => {
  const f = await fixture(t);
  const input = action({ cursor: 'curate_' + randomUUID() });
  await assert.rejects(f.ops().queryStart(input), { statusCode: 409 });
  await assert.rejects(f.ops().queryGet({ jobId: 'query_' + input.requestId }), { statusCode: 404 });
  assert.equal(f.state.calls.length, 0);
});

test('background admission shares the existing eight-active bound and rejects overflow without a ghost job', async t => {
  const f = await fixture(t, (_, { signal }) => abortable(signal));
  const started = await Promise.all(Array.from({ length: 8 }, (_, index) => f.ops().queryStart(action({ rules: rules('artist' + index) }))));
  const overflow = action();
  await assert.rejects(f.ops().queryStart(overflow), { statusCode: 503 });
  await assert.rejects(f.ops().queryGet({ jobId: 'query_' + overflow.requestId }), { statusCode: 404 });
  assert.ok(f.state.calls.length <= 4);
  for (const job of started) await f.ops().queryCancel({ jobId: job.jobId });
  assert.ok(f.state.calls.length <= 8);
});

test('reset and restart discard transient receipts and cursor sessions without creating a durable query ledger', async t => {
  const f = await fixture(t);
  const input = action({ limit: 1 });
  const started = await f.ops().queryStart(input);
  const done = await f.done(started.jobId);
  assert.ok(done.result.nextCursor);
  await f.service().resetProviderCache();
  await assert.rejects(f.ops().queryGet({ jobId: started.jobId }), { statusCode: 404 });
  await assert.rejects(f.ops().rulesQuery({ rules: rules(), cursor: done.result.nextCursor }), { statusCode: 409 });
  const fresh = await f.ops().queryStart(input);
  assert.equal(fresh.reused, false);
  await f.done(fresh.jobId);
  await f.reopen();
  await assert.rejects(f.ops().queryGet({ jobId: fresh.jobId }), { statusCode: 404 });
  const persisted = JSON.parse(await readFile(join(f.dataDir, 'civitai-curate.json'), 'utf8'));
  assert.equal(persisted.jobs, undefined);
  assert.deepEqual(persisted.feeds, []);
});

test('retained query jobs evict at thirty-two and expired receipts are not durable execution proof', async t => {
  const f = await fixture(t);
  const inputs = Array.from({ length: 33 }, () => action({ limit: 1 }));
  for (const input of inputs) {
    const started = await f.ops().queryStart(input);
    await f.done(started.jobId);
  }
  await assert.rejects(f.ops().queryGet({ jobId: 'query_' + inputs[0].requestId }), { statusCode: 404 });
  const last = await f.ops().queryGet({ jobId: 'query_' + inputs.at(-1).requestId });
  const originalNow = Date.now;
  Date.now = () => Date.parse(last.expiresAt) + 1;
  try { await assert.rejects(f.ops().queryGet({ jobId: last.jobId }), { statusCode: 404 }); }
  finally { Date.now = originalNow; }
  assert.equal((await f.ops().queryStart(inputs[0])).reused, false);
});

test('close is idempotent, cancels detached queries and prevents late saved-feed cache publication', async t => {
  const hold = gate();
  const f = await fixture(t, async () => { hold.enter(); await hold.wait; return { items: [image(1)], metadata: {} }; });
  t.after(() => hold.release());
  const feed = await f.service().operations.saveFeed({ name: 'Closing', rules: {} });
  await f.ops().queryStart({ requestId: randomUUID(), feedId: feed.id, feedRevision: feed.revision });
  await hold.entered;
  const closing = f.service().close();
  assert.equal(closing, f.service().close());
  await assert.rejects(f.ops().queryStart(action()), { statusCode: 503 });
  await closing;
  assert.equal(f.state.calls[0].signal.aborted, true);
  hold.release();
  await pause(5);
  const persisted = JSON.parse(await readFile(join(f.dataDir, 'civitai-curate.json'), 'utf8'));
  assert.deepEqual(persisted.cache, {});
  assert.equal((await readdir(f.dataDir)).filter(name => name.startsWith('.curate-query-')).length, 0);
});

test('summary query HTTP strictly validates route methods, duplicate fields and pagination without leaking errors', async t => {
  const f = await fixture(t);
  const cases = [
    ['POST', 'queries', action(), [['view', 'summary'], ['view', 'summary']]],
    ['POST', 'queries', action(), { view: 'summary', unknown: 'private' }],
    ['GET', 'conditions/query', {}, { view: 'summary' }],
    ['DELETE', 'queries', {}, { view: 'summary' }],
    ['GET', 'queries/query_' + randomUUID() + '\n', {}, { view: 'summary' }],
    ['GET', 'queries/query_' + randomUUID(), {}, { view: 'summary', offset: '01' }],
    ['GET', 'queries/query_' + randomUUID(), {}, { view: 'summary', offset: '51' }],
    ['GET', 'queries/query_' + randomUUID(), {}, { view: 'summary', limit: '0' }],
    ['GET', 'queries/query_' + randomUUID(), {}, { view: 'summary', includePrompts: 'yes' }],
    ['DELETE', 'queries/query_' + randomUUID(), { reason: 'private' }, { view: 'summary' }],
  ];
  for (const [method, suffix, body, query] of cases) {
    await assert.rejects(f.http(method, suffix, body, query), error => [400, 405].includes(error.statusCode) && !/private/.test(error.message));
  }
  assert.equal(f.state.calls.length, 0);
  const input = action();
  const response = await f.http('POST', 'queries', input);
  assert.equal(response.status, 202);
  assert.equal(response.data.jobId, 'query_' + input.requestId);
  await f.done(response.data.jobId);
  assert.equal((await f.http('GET', 'queries/' + response.data.jobId)).data.result.items.length, 3);
});
