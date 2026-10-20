import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import * as z from 'zod/v4';
import { createMcpOperations } from '../backend/mcp-operations.mjs';
import { appOperationEffect } from '../mcp/app-operation-policy.mjs';
import { ensureDevelopmentDirectory, assertUnlinkedPath } from '../tools/development-paths.mjs';

const id = '019a021b-65db-7000-8000-111111111111';
async function fixture(t, execute = async input => ({ removed: input.target })) {
  const parent = await ensureDevelopmentDirectory(process.cwd(), 'app-wide-mcp-2026-10-19', 'fixtures');
  const directory = await mkdtemp(join(parent, 'approvals-'));
  const calls = [], tools = [{ name: 'awiw_fixture_remove', title: 'Delete exact fixture', annotations: { readOnlyHint: false, destructiveHint: true },
    inputSchema: z.strictObject({ target: z.string(), apiKey: z.string().optional() }), execute: async input => { calls.push(input); return execute(input); } }];
  let clock = Date.now();
  let owner = await createMcpOperations({ directory, getTools: () => tools, now: () => clock });
  const handle = (method, path, body) => owner.handle({ method, path, body });
  t.after(async () => { await owner.close(); assert.ok(resolve(directory).startsWith(resolve(parent) + sep)); await assertUnlinkedPath(parent, directory); await rm(directory, { recursive: true }); });
  return { directory, calls, tools, handle, advance: value => { clock += value; },
    request: input => handle('POST', '/api/mcp/operations/request', { operationId: id, toolName: tools[0].name, input, connectionLabel: 'Fixture' }),
    async restart() { await owner.close(); owner = await createMcpOperations({ directory, getTools: () => tools, now: () => clock }); },
  };
}
const read = f => f.handle('GET', '/api/mcp/operations/' + id);
const approve = (f, digest) => f.handle('POST', '/api/mcp/operations/' + id + '/approve', { digest });
const hostRequest = (f, input, operationId = id) => f.handle('POST', '/api/mcp/operations/host-request', {
  operationId, toolName: f.tools[0].name, input, connectionLabel: 'Chat confirmation fixture',
});
async function settled(f) {
  for (let i = 0; i < 50; i++) {
    const receipt = (await read(f)).data;
    if (receipt.status !== 'running') return receipt;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  assert.fail('The fixture operation did not settle.');
}

test('a dangerous request cannot execute, self approve, mutate its intent or accept an unknown tool', async t => {
  const f = await fixture(t);
  const first = await f.request({ target: 'fixture-only', apiKey: 'never-persist-this-secret' });
  assert.equal(first.data.status, 'pending'); assert.equal(f.calls.length, 0);
  assert.equal(first.data.arguments, undefined);
  assert.equal((await read(f)).data.arguments.apiKey, '[private value supplied]');
  await assert.rejects(f.request({ target: 'different' }), { statusCode: 409 });
  await assert.rejects(approve(f, 'wrong'), { statusCode: 409 });
  await assert.rejects(f.handle('POST', '/api/mcp/operations/request', { operationId: id, toolName: 'awiw_owner_approve', input: {} }), { statusCode: 403 });
  assert.ok(!(await readFile(join(f.directory, 'receipts-ledger.jsonl'), 'utf8')).includes('never-persist-this-secret'));
  assert.equal(f.calls.length, 0);
});

test('owner approves the exact immutable arguments once and retained replays do not execute twice', async t => {
  const f = await fixture(t), input = { target: 'exact-fixture' };
  const pending = await f.request(input); input.target = 'changed-outside-owner';
  await approve(f, pending.data.digest);
  for (let i = 0; i < 20 && (await read(f)).data.status === 'running'; i++) await new Promise(resolve => setTimeout(resolve, 5));
  assert.deepEqual(f.calls, [{ target: 'exact-fixture' }]); assert.equal((await read(f)).data.status, 'completed');
  assert.equal((await f.request({ target: 'exact-fixture' })).data.status, 'completed');
  await assert.rejects(approve(f, pending.data.digest), { statusCode: 409 });
  await f.restart();
  assert.equal((await f.request({ target: 'exact-fixture' })).data.status, 'completed'); assert.equal(f.calls.length, 1);
});

test('denial, expiration and restart never execute a pending intent', async t => {
  const f = await fixture(t), first = await f.request({ target: 'fixture' });
  await f.handle('POST', '/api/mcp/operations/' + id + '/deny', { digest: first.data.digest });
  assert.equal((await read(f)).data.status, 'denied'); assert.equal(f.calls.length, 0);
  const otherId = '019a021b-65db-7000-8000-222222222222';
  const body = { operationId: otherId, toolName: f.tools[0].name, input: { target: 'other' } };
  const second = await f.handle('POST', '/api/mcp/operations/request', body);
  f.advance(11 * 60 * 1000);
  await assert.rejects(f.handle('POST', '/api/mcp/operations/' + otherId + '/approve', { digest: second.data.digest }), { statusCode: 409 });
  const thirdId = '019a021b-65db-7000-8000-333333333333';
  await f.handle('POST', '/api/mcp/operations/request', { ...body, operationId: thirdId }); await f.restart();
  assert.equal((await f.handle('GET', '/api/mcp/operations/' + thirdId)).data.status, 'expired'); assert.equal(f.calls.length, 0);
});

test('an uncertain accepted owner reply is retained without automatic retry', async t => {
  const f = await fixture(t, async () => { throw Object.assign(new Error('private log'), { statusCode: 502 }); });
  const first = await f.request({ target: 'fixture' }); await approve(f, first.data.digest);
  for (let i = 0; i < 20 && (await read(f)).data.status === 'running'; i++) await new Promise(resolve => setTimeout(resolve, 5));
  const result = await f.request({ target: 'fixture' }); assert.equal(result.data.status, 'uncertain');
  assert.equal(f.calls.length, 1); assert.ok(!JSON.stringify(result).includes('private log'));
});

test('owner-derived review is displayed and its changed target cannot execute after approval', async t => {
  const f = await fixture(t); let destination = 'exact-reviewed-folder';
  f.tools[0].prepareApproval = async () => ({ destination, files: ['fixture.txt'] });
  const first = await f.request({ target: 'review-id' });
  assert.equal((await read(f)).data.review.destination, destination);
  destination = 'different-folder'; await approve(f, first.data.digest);
  for (let i = 0; i < 20 && (await read(f)).data.status === 'running'; i++) await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal((await read(f)).data.status, 'failed'); assert.equal(f.calls.length, 0);
});

test('confirmation classification preserves discovery and defaults unknown changes to confirmation', () => {
  const tool = (name, annotations) => ({ name, annotations });
  for (const name of ['awiw_civitai_studio_draft_submit', 'awiw_model_hub_download_start', 'awiw_comfy_node_pack_install', 'awiw_settings_civitai_update']) {
    assert.equal(appOperationEffect(tool(name, { readOnlyHint: false })).confirmation, 'required');
  }
  assert.equal(appOperationEffect(tool('awiw_future_change', { readOnlyHint: false })).confirmation, 'required');
  for (const name of ['awiw_settings_downloads_update', 'awiw_runtime_start', 'awiw_voice_generate']) assert.equal(appOperationEffect(tool(name, { readOnlyHint: false })).confirmation, 'none');
  assert.equal(appOperationEffect(tool('awiw_activity_log_read', { readOnlyHint: true })).confirmation, 'none');
});

test('client admission executes one immutable intent once without a local pending approval', async t => {
  let release;
  const work = new Promise(resolve => { release = resolve; });
  const f = await fixture(t, async input => { await work; return { removed: input.target }; });
  try {
    const input = { target: 'client-exact-target', apiKey: 'never-persist-client-secret' };
    const [first, replay] = await Promise.all([hostRequest(f, input), hostRequest(f, input)]);
    input.target = 'changed-outside-owner';
    assert.equal(first.status, 202); assert.equal(first.data.status, 'running');
    assert.equal(first.data.confirmationSource, 'client'); assert.equal(replay.data.confirmationSource, 'client');
    assert.equal(first.data.requiresLocalApproval, false);
    assert.equal(first.data.nextAction, 'read_same_operation_until_terminal');
    assert.equal(first.data.expiresAt, undefined);
    assert.equal(first.data.arguments, undefined); assert.equal(first.data.review, undefined);
    assert.match(first.data.message, /does not attest a human confirmation/);
    const pending = await f.handle('GET', '/api/mcp/operations');
    assert.equal(pending.data.total, 0);
    await assert.rejects(hostRequest(f, { target: 'different-client-intent' }), { statusCode: 409 });
    await assert.rejects(approve(f, first.data.digest), { statusCode: 409 });
    release();
    const completed = await settled(f);
    assert.equal(completed.status, 'completed'); assert.deepEqual(completed.result, { removed: 'client-exact-target' });
    assert.equal(completed.nextAction, 'complete'); assert.equal(completed.requiresLocalApproval, false);
    assert.deepEqual(f.calls, [{ target: 'client-exact-target', apiKey: 'never-persist-client-secret' }]);
    assert.equal((await hostRequest(f, { target: 'client-exact-target', apiKey: 'never-persist-client-secret' })).data.status, 'completed');
    await f.restart();
    assert.equal((await hostRequest(f, { target: 'client-exact-target', apiKey: 'never-persist-client-secret' })).data.status, 'completed');
    assert.equal(f.calls.length, 1);
    const stored = await readFile(join(f.directory, 'receipts-ledger.jsonl'), 'utf8');
    assert.ok(!stored.includes('never-persist-client-secret')); assert.ok(stored.includes('"confirmationSource":"client"'));
  } finally { release(); }
});

test('client and local receipt origins cannot consume or convert each other including legacy local receipts', async t => {
  const f = await fixture(t), local = await f.request({ target: 'local-exact' });
  assert.equal(local.data.confirmationSource, undefined, 'legacy local receipts retain their original shape');
  await assert.rejects(hostRequest(f, { target: 'local-exact' }), { statusCode: 409 });
  assert.equal((await read(f)).data.status, 'pending'); assert.equal(f.calls.length, 0);
  await f.restart();
  await assert.rejects(hostRequest(f, { target: 'local-exact' }), { statusCode: 409 });
  assert.equal((await read(f)).data.status, 'expired'); assert.equal(f.calls.length, 0);
  const otherId = '019a021b-65db-7000-8000-444444444444';
  await hostRequest(f, { target: 'client-exact' }, otherId);
  await assert.rejects(f.handle('POST', '/api/mcp/operations/request', {
    operationId: otherId, toolName: f.tools[0].name, input: { target: 'client-exact' },
  }), { statusCode: 409 });
});

test('client admission rechecks the owner-derived target before execution and retains stale failure', async t => {
  const f = await fixture(t); let reviews = 0;
  f.tools[0].prepareApproval = async () => ({ destination: ++reviews === 1 ? 'reviewed-folder' : 'changed-folder', files: ['fixture.txt'] });
  const first = await hostRequest(f, { target: 'review-bound-target' });
  assert.equal(first.data.confirmationSource, 'client');
  const failed = await settled(f);
  assert.equal(failed.status, 'failed'); assert.equal(failed.error.statusCode, 409); assert.equal(f.calls.length, 0);
  assert.equal(reviews, 2);
  assert.equal((await hostRequest(f, { target: 'review-bound-target' })).data.status, 'failed');
  assert.equal(reviews, 2, 'a retained failed receipt never renews the native owner review');
});

test('client admission rejects unknown operations, extra confirmation flags and unavailable owner review before any execution', async t => {
  const f = await fixture(t), body = { operationId: id, toolName: f.tools[0].name, input: { target: 'fixture' } };
  await assert.rejects(f.handle('POST', '/api/mcp/operations/host-request', { ...body, confirm: true }), { statusCode: 400 });
  await assert.rejects(f.handle('POST', '/api/mcp/operations/host-request', { ...body, confirmationSource: 'client' }), { statusCode: 400 });
  await assert.rejects(f.handle('POST', '/api/mcp/operations/host-request', { ...body, toolName: 'awiw_operation_approve' }), { statusCode: 403 });
  await assert.rejects(hostRequest(f, { target: 'fixture', ownerId: 'injected-owner' }), { statusCode: 400 });
  f.tools[0].prepareApproval = async () => { throw Object.assign(new Error('stale native review'), { statusCode: 409 }); };
  await assert.rejects(hostRequest(f, { target: 'fixture' }), { statusCode: 409 });
  assert.equal(f.calls.length, 0);
  await assert.rejects(read(f), { statusCode: 404 });
});

test('uncertain client execution survives restart without replaying work or exposing provider errors', async t => {
  const f = await fixture(t, async () => { throw Object.assign(new Error('private provider failure'), { statusCode: 502 }); });
  await hostRequest(f, { target: 'unknown-accepted-target' });
  const receipt = await settled(f);
  assert.equal(receipt.status, 'uncertain'); assert.equal(receipt.confirmationSource, 'client');
  assert.equal(f.calls.length, 1); assert.ok(!JSON.stringify(receipt).includes('private provider failure'));
  await f.restart();
  const replay = await hostRequest(f, { target: 'unknown-accepted-target' });
  assert.equal(replay.data.status, 'uncertain'); assert.equal(replay.data.confirmationSource, 'client'); assert.equal(f.calls.length, 1);
});

test('client execution retains only bounded scrubbed results', async t => {
  const f = await fixture(t, async () => ({ output: 'x'.repeat(120001), apiKey: 'private-result-secret' }));
  await hostRequest(f, { target: 'bounded-result-target' });
  const receipt = await settled(f);
  assert.equal(receipt.status, 'completed'); assert.equal(receipt.result.resultTruncated, true);
  const stored = await readFile(join(f.directory, 'receipts-ledger.jsonl'), 'utf8');
  assert.ok(!stored.includes('private-result-secret')); assert.ok(stored.length < 10000);
});

test('shutdown drains accepted client work and its restored receipt cannot run again', async t => {
  let release;
  const work = new Promise(resolve => { release = resolve; });
  const f = await fixture(t, async () => { await work; return { accepted: true }; });
  let restarting;
  try {
    await hostRequest(f, { target: 'shutdown-bound-target' });
    let restarted = false;
    restarting = f.restart().then(() => { restarted = true; });
    await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(restarted, false, 'shutdown must retain and drain accepted work instead of disposing its owner');
    await assert.rejects(hostRequest(f, { target: 'shutdown-bound-target' }), { statusCode: 503 });
    release(); await restarting;
    const replay = await hostRequest(f, { target: 'shutdown-bound-target' });
    assert.equal(replay.data.status, 'completed'); assert.equal(replay.data.confirmationSource, 'client');
    assert.deepEqual(replay.data.result, { accepted: true }); assert.equal(f.calls.length, 1);
  } finally { release(); await restarting; }
});
