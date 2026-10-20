import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as files from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import * as z from 'zod/v4';
import { createMcpOperations } from '../backend/mcp-operations.mjs';
import { createMcpOperationReceiptStore } from '../backend/mcp-operation-receipt-store.mjs';
import { ensureDevelopmentDirectory, assertUnlinkedPath } from '../tools/development-paths.mjs';

const id = n => `019a021b-65db-7000-8000-${String(n).padStart(12, '0')}`;
const toolName = 'awiw_fixture_remove';
const fingerprint = target => createHash('sha256').update(JSON.stringify({ input: { target }, name: toolName })).digest('hex');
async function fixture(t, options = {}) {
  const parent = await ensureDevelopmentDirectory(process.cwd(), 'external-review-stabilization-2026-10-20', 'fixtures');
  const directory = await files.mkdtemp(join(parent, 'receipts-'));
  const calls = [], tools = [{ name: toolName, title: 'Fixture owner operation', annotations: { readOnlyHint: false, destructiveHint: true },
    inputSchema: z.strictObject({ target: z.string() }), execute: async input => { calls.push(input.target); return options.execute ? options.execute(input) : { accepted: input.target }; } }];
  let owner, clock = Date.now();
  const open = async extra => owner = await createMcpOperations({ directory, getTools: () => tools, now: () => clock, ...options, ...extra });
  const handle = request => owner.handle(request);
  const request = (n, target = `target-${n}`, extra = {}) => handle({ method: 'POST', path: '/api/mcp/operations/host-request',
    body: { operationId: id(n), toolName, input: { target }, ...extra } });
  const read = n => handle({ method: 'GET', path: '/api/mcp/operations/' + id(n) });
  const list = () => handle({ method: 'GET', path: '/api/mcp/operations', query: new URLSearchParams('status=all') });
  t.after(async () => { await owner?.close(); assert.ok(resolve(directory).startsWith(resolve(parent) + sep)); await assertUnlinkedPath(parent, directory); await files.rm(directory, { recursive: true }); });
  return { directory, calls, tools, open, handle, request, read, list, advance: ms => clock += ms,
    async close() { await owner?.close(); owner = undefined; },
    async restart(extra) { await owner?.close(); await open(extra); },
  };
}
async function terminal(f, n) {
  for (let i = 0; i < 100; i++) {
    const receipt = (await f.read(n)).data;
    if (receipt.status !== 'running') return receipt;
    await new Promise(resolve => setTimeout(resolve, 2));
  }
  assert.fail('The fixture did not finish.');
}

test('more than 1000 completed operations admit new work and old IDs cannot execute again after restart', async t => {
  const f = await fixture(t); await f.open();
  await Promise.all(Array.from({ length: 1005 }, (_, n) => f.request(n + 1)));
  await f.restart();
  const listing = (await f.list()).data;
  assert.equal(listing.total, 1005); assert.equal(f.calls.length, 1005);
  assert.equal(listing.storage.state, 'ready'); assert.ok(listing.storage.cachedResults <= 100);
  const before = (await files.stat(join(f.directory, 'receipts-ledger.jsonl'))).size;
  const replay = (await f.request(1)).data;
  assert.equal(replay.status, 'completed'); assert.deepEqual(replay.result, { accepted: 'target-1' });
  assert.equal(f.calls.length, 1005);
  await assert.rejects(f.request(1, 'different'), { statusCode: 409 });
  await f.request(1006); assert.equal((await terminal(f, 1006)).status, 'completed');
  assert.equal(f.calls.length, 1006);
  const after = (await files.stat(join(f.directory, 'receipts-ledger.jsonl'))).size;
  assert.ok(after - before < 6000, 'one operation appends compact entries instead of rewriting historical results');
});

test('legacy stores above the old cap migrate without changing their bytes or dropping an ID', async t => {
  const f = await fixture(t);
  const items = Array.from({ length: 1002 }, (_, n) => ({ id: id(n + 1), toolName, digest: fingerprint(`target-${n + 1}`),
    confirmationSource: 'client', status: 'completed', createdAt: '2026-10-01T00:00:00.000Z', updatedAt: '2026-10-01T00:00:00.000Z',
    ...(n === 0 ? { result: { accepted: 'target-1', details: 'x'.repeat(110000) } } : {}) }));
  const original = Buffer.from(JSON.stringify({ version: 1, items }));
  await files.writeFile(join(f.directory, 'receipts.json'), original);
  await f.open({ receiptStorage: { cacheEntries: 0 } });
  assert.deepEqual(await files.readFile(join(f.directory, 'receipts.json')), original);
  assert.equal((await f.list()).data.total, 1002);
  assert.equal((await f.request(1)).data.result.details.length, 110000);
  await f.request(1003); assert.equal((await terminal(f, 1003)).status, 'completed');
  assert.deepEqual(f.calls, ['target-1003']);
  await f.restart({ receiptStorage: { cacheEntries: 0 } });
  assert.equal((await f.request(1)).data.status, 'completed'); assert.deepEqual(f.calls, ['target-1003']);
  assert.deepEqual(await files.readFile(join(f.directory, 'receipts.json')), original);
});

test('cold result archives preserve replay while the in-memory result cache stays bounded', async t => {
  const f = await fixture(t), store = await createMcpOperationReceiptStore({ directory: f.directory, cacheEntries: 2, cacheBytes: 15000 });
  for (let n = 1; n <= 8; n++) {
    const metadata = await store.commit({ id: id(n), toolName, digest: fingerprint(`target-${n}`), status: 'completed', result: { detail: 'x'.repeat(10000), n } });
    store.records.set(metadata.id, metadata);
  }
  assert.equal(store.status().cachedResults, 1); assert.ok(store.status().cachedResultBytes <= 15000);
  assert.equal((await store.result(store.records.get(id(1)))).n, 1);
  assert.ok(store.status().cachedResults <= 2); assert.ok(store.status().cachedResultBytes <= 15000);
  assert.equal((await files.readdir(join(f.directory, 'receipt-results'))).length, 8, 'cold payloads are retained, not deleted');
  assert.ok((await files.stat(join(f.directory, 'receipts-ledger.jsonl'))).size < 8000, 'the ledger contains identities and outcomes, not result bodies');
  await store.close();
});

test('damaged legacy receipts are copied exactly for recovery and do not stop read-only startup', async t => {
  const f = await fixture(t), original = Buffer.from('{"items":[invalid-private-record]}');
  await files.writeFile(join(f.directory, 'receipts.json'), original);
  await f.open();
  const status = (await f.list()).data.storage;
  assert.equal(status.state, 'recovery-required'); assert.equal(status.mutationsAllowed, false);
  assert.equal(status.reason, 'legacy-receipts-damaged'); assert.equal(status.quarantineFiles.length, 1);
  assert.deepEqual(await files.readFile(join(f.directory, 'quarantine', status.quarantineFiles[0])), original);
  assert.deepEqual(await files.readFile(join(f.directory, 'receipts.json')), original);
  await assert.rejects(f.request(1), { statusCode: 503 }); assert.equal(f.calls.length, 0);
  await f.restart(); assert.equal((await f.list()).data.storage.mutationsAllowed, false);
  await assert.rejects(f.request(1), { statusCode: 503 }); assert.equal(f.calls.length, 0);
});

test('a ledger truncated at a complete line is detected by the durable head and never becomes an empty execution owner', async t => {
  const f = await fixture(t); await f.open(); await f.request(1); await terminal(f, 1); await f.close();
  const filename = join(f.directory, 'receipts-ledger.jsonl'), original = await files.readFile(filename, 'utf8');
  const firstLine = original.split('\n')[0] + '\n';
  await files.writeFile(filename, firstLine);
  await f.open();
  const status = (await f.list()).data.storage;
  assert.equal(status.mutationsAllowed, false); assert.equal(status.reason, 'receipt-ledger-damaged');
  await assert.rejects(f.request(1), { statusCode: 503 }); assert.equal(f.calls.length, 1);
  assert.equal(await files.readFile(filename, 'utf8'), firstLine, 'startup never replaces a damaged ledger');
});

test('a torn append retains earlier receipts for reads and blocks all new confirmable mutations', async t => {
  const f = await fixture(t); await f.open(); await f.request(1); await terminal(f, 1); await f.close();
  const filename = join(f.directory, 'receipts-ledger.jsonl');
  await files.appendFile(filename, '{"version":2,"seq":');
  const damaged = await files.readFile(filename);
  await f.open();
  assert.equal((await f.list()).data.storage.mutationsAllowed, false);
  assert.equal((await f.read(1)).data.status, 'completed');
  assert.equal((await f.request(1)).data.status, 'completed'); assert.equal(f.calls.length, 1);
  await assert.rejects(f.request(2), { statusCode: 503 });
  const status = (await f.list()).data.storage;
  assert.deepEqual(await files.readFile(join(f.directory, 'quarantine', status.quarantineFiles.at(-1))), damaged);
});

test('restarted pending/running and uncertain records are retained and never automatically repeated', async t => {
  const f = await fixture(t), items = ['pending', 'running', 'uncertain'].map((status, n) => ({ id: id(n + 1), toolName,
    digest: fingerprint(`target-${n + 1}`), confirmationSource: 'client', status }));
  await files.writeFile(join(f.directory, 'receipts.json'), JSON.stringify({ version: 1, items }));
  await f.open();
  for (const [n, expected] of [[1, 'expired'], [2, 'uncertain'], [3, 'uncertain']]) assert.equal((await f.request(n)).data.status, expected);
  await f.restart(); assert.equal((await f.request(2)).data.status, 'uncertain'); assert.equal(f.calls.length, 0);
});

test('admission write failure runs nothing, leaves a readable recovery status and blocks fresh IDs', async t => {
  const f = await fixture(t); let failing = false;
  const io = { ...files, async open(filename, ...rest) {
    if (failing && filename.endsWith('receipts-ledger.jsonl')) throw Object.assign(new Error('fixture EIO'), { code: 'EIO' });
    return files.open(filename, ...rest);
  } };
  await f.open({ receiptStorage: { files: io } }); failing = true;
  await assert.rejects(f.request(1), { statusCode: 503 });
  assert.equal(f.calls.length, 0); assert.equal((await f.list()).data.storage.mutationsAllowed, false);
  await assert.rejects(f.request(2), { statusCode: 503 }); assert.equal(f.calls.length, 0);
});

test('terminal write failure cannot expose a false completed receipt or allow a second execution', async t => {
  let failTerminal = false;
  const io = { ...files, async open(filename, ...rest) {
    if (failTerminal && filename.endsWith('receipts-ledger.jsonl')) throw Object.assign(new Error('fixture EIO'), { code: 'EIO' });
    return files.open(filename, ...rest);
  } };
  const f = await fixture(t, { execute: async () => { failTerminal = true; return { accepted: true }; } });
  await f.open({ receiptStorage: { files: io } }); await f.request(1);
  const result = await terminal(f, 1);
  assert.equal(result.status, 'uncertain'); assert.equal(result.result, undefined); assert.equal(f.calls.length, 1);
  assert.equal((await f.request(1)).data.status, 'uncertain'); await assert.rejects(f.request(2), { statusCode: 503 });
  failTerminal = false; await f.restart({ receiptStorage: {} });
  assert.equal((await f.request(1)).data.status, 'uncertain'); assert.equal(f.calls.length, 1);
});

test('a torn admission write is quarantined and stays fail-closed after restart', async t => {
  let failAppend = false;
  const io = { ...files, async open(filename, ...rest) {
    const handle = await files.open(filename, ...rest);
    if (!failAppend || !filename.endsWith('receipts-ledger.jsonl')) return handle;
    return { async writeFile(body) {
      await handle.writeFile(String(body).slice(0, 50));
      throw Object.assign(new Error('fixture partial write'), { code: 'EIO' });
    }, sync: () => handle.sync(), close: () => handle.close() };
  } };
  const f = await fixture(t); await f.open({ receiptStorage: { files: io } }); failAppend = true;
  await assert.rejects(f.request(1), { statusCode: 503 });
  assert.equal(f.calls.length, 0); assert.equal((await f.list()).data.storage.mutationsAllowed, false);
  const damaged = await files.readFile(join(f.directory, 'receipts-ledger.jsonl'));
  failAppend = false; await f.restart({ receiptStorage: {} });
  const status = (await f.list()).data.storage;
  assert.equal(status.reason, 'receipt-ledger-damaged'); assert.equal(status.mutationsAllowed, false);
  assert.deepEqual(await files.readFile(join(f.directory, 'quarantine', status.quarantineFiles.at(-1))), damaged);
  await assert.rejects(f.request(1), { statusCode: 503 }); assert.equal(f.calls.length, 0);
});

test('failure to commit the durable head cannot execute and keeps the reserved ID across restart', async t => {
  let failHead = false;
  const io = { ...files, async open(filename, ...rest) {
    if (failHead && filename.includes('receipts-ledger-head.json.tmp-')) throw Object.assign(new Error('fixture head EIO'), { code: 'EIO' });
    return files.open(filename, ...rest);
  } };
  const f = await fixture(t); await f.open({ receiptStorage: { files: io } }); failHead = true;
  await assert.rejects(f.request(1), { statusCode: 503 }); assert.equal(f.calls.length, 0);
  failHead = false; await f.restart({ receiptStorage: {} });
  assert.equal((await f.request(1)).data.status, 'uncertain'); assert.equal(f.calls.length, 0);
  await f.request(2); assert.equal((await terminal(f, 2)).status, 'completed'); assert.deepEqual(f.calls, ['target-2']);
});

test('a damaged cold result body preserves its identity and is quarantined before blocking further changes', async t => {
  const f = await fixture(t); await f.open(); await f.request(1); await terminal(f, 1); await f.close();
  const name = (await files.readdir(join(f.directory, 'receipt-results')))[0], damaged = Buffer.from('not a gzip result');
  await files.writeFile(join(f.directory, 'receipt-results', name), damaged); await f.open();
  const receipt = (await f.request(1)).data;
  assert.equal(receipt.status, 'completed'); assert.equal(receipt.result.resultUnavailable, true); assert.equal(f.calls.length, 1);
  const status = (await f.list()).data.storage;
  assert.equal(status.reason, 'receipt-result-unavailable'); assert.equal(status.mutationsAllowed, false);
  assert.deepEqual(await files.readFile(join(f.directory, 'quarantine', status.quarantineFiles[0])), damaged);
  await assert.rejects(f.request(2), { statusCode: 503 }); assert.equal(f.calls.length, 1);
  await f.restart();
  assert.equal((await f.list()).data.storage.mutationsAllowed, false, 'restart does not silently forget outstanding archive recovery');
  await assert.rejects(f.request(2), { statusCode: 503 }); assert.equal(f.calls.length, 1);
});

test('authenticated receipt replays bind the real client and grant rather than the self-reported name', async t => {
  const f = await fixture(t); await f.open();
  const actor = { version: 1, kind: 'oauth', provider: 'grok', clientId: 'client-one', grantId: 'grant-one',
    grantIssuedAt: '2026-10-20T00:00:00.000Z', approvalMetadata: 'recorded', approvedAt: '2026-10-20T00:00:00.000Z',
    redirectOrigin: 'https://grok.com', registeredRedirectOrigins: ['https://grok.com'], clientNameSelfReported: 'Claude web' };
  await f.request(1, 'target-1', { actor }); await terminal(f, 1);
  const receipt = (await f.read(1)).data;
  assert.equal(receipt.connectionLabel, 'Grok web'); assert.equal(receipt.actor.clientNameSelfReported, 'Claude web');
  assert.equal(receipt.actor.clientId, 'client-one'); assert.equal(receipt.actor.grantId, 'grant-one');
  await f.restart();
  assert.equal((await f.request(1, 'target-1', { actor: { ...actor, clientNameSelfReported: 'Changed name' } })).data.status, 'completed');
  await assert.rejects(f.request(1, 'target-1'), { statusCode: 409 });
  await assert.rejects(f.request(1, 'target-1', { actor: { ...actor, clientId: 'another-client' } }), { statusCode: 409 });
  await assert.rejects(f.request(1, 'target-1', { actor: { ...actor, grantId: 'another-grant' } }), { statusCode: 409 });
  assert.equal(f.calls.length, 1);
});
