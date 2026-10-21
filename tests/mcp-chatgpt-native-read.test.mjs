import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createAwiwMcpServer } from '../mcp/server.mjs';
import { managedChatGptActor, sanitizeMcpActor } from '../mcp/actor.mjs';

const projectId = 'director_native_canary', evidenceId = 'c1111111-0000-4000-8000-000000000001';
const args = { projectId, evidenceId, partIndex: 0 }, toolName = 'awiw_app_director_evidence_part_get';
const invoke = client => client.callTool({ name: 'awiw_app_read', arguments: { toolName, argumentsJson: JSON.stringify(args) } });
const oauth = provider => ({ version: 1, kind: 'oauth', provider, clientId: 'client-fixture', grantId: 'grant-fixture',
  grantIssuedAt: '2026-10-22T00:00:00Z', approvalMetadata: 'recorded', approvedAt: '2026-10-22T00:00:00Z',
  redirectOrigin: provider === 'claude' ? 'https://claude.ai' : 'https://grok.com',
  registeredRedirectOrigins: [provider === 'claude' ? 'https://claude.ai' : 'https://grok.com'], clientNameSelfReported: 'ChatGPT' });

async function connect(t, { actor, toolPresentation = 'gateway', request = () => { throw Error('Descriptor-only fixture must not call an owner.'); } } = {}) {
  const server = createAwiwMcpServer({ http: { request }, profile: 'partner', capabilities: ['app-use'],
    executionConfirmation: 'client', toolPresentation, ...(actor ? { actor } : {}) });
  // A self-reported client name cannot select managed transport behavior.
  const client = new Client({ name: 'ChatGPT managed-tunnel', version: '1' });
  const [a, b] = InMemoryTransport.createLinkedPair(); await server.connect(b); await client.connect(a);
  t.after(async () => { await client.close(); await server.close(); }); return client;
}
async function tools(client) {
  const rows = []; let cursor;
  do { const page = await client.listTools(cursor ? { cursor } : {}); rows.push(...page.tools); cursor = page.nextCursor; } while (cursor);
  return rows;
}

test('only the trusted managed ChatGPT read gateway omits an output schema; names, inputs, actions and permissions stay identical', async t => {
  const baselineClient = await connect(t), managedClient = await connect(t, { actor: managedChatGptActor() });
  const baseline = await tools(baselineClient), managed = await tools(managedClient);
  assert.equal(baseline.length, 7); assert.equal(managed.length, baseline.length);
  const expected = structuredClone(baseline); delete expected.find(tool => tool.name === 'awiw_app_read').outputSchema;
  assert.deepEqual(managed, expected, 'Only one optional descriptor field may differ.');
  assert.ok(baseline.find(tool => tool.name === 'awiw_app_read').outputSchema);
  for (const actor of [oauth('claude'), oauth('grok'), { version: 1, kind: 'oauth', provider: 'chatgpt' },
    { version: 1, kind: 'managed-tunnel', provider: 'grok' }]) {
    const client = await connect(t, { actor }); assert.deepEqual(await tools(client), baseline);
  }
  const query = { query: toolName, limit: 1 };
  const discover = client => client.callTool({ name: 'awiw_app_discover', arguments: query });
  const describe = client => client.callTool({ name: 'awiw_app_describe', arguments: { toolName } });
  assert.deepEqual((await discover(managedClient)).structuredContent, (await discover(baselineClient)).structuredContent);
  assert.deepEqual((await describe(managedClient)).structuredContent, (await describe(baselineClient)).structuredContent);
});

test('direct registration retains its original output schemas even if the trusted actor is managed ChatGPT', async t => {
  const baseline = await tools(await connect(t, { toolPresentation: 'direct' }));
  const managed = await tools(await connect(t, { toolPresentation: 'direct', actor: managedChatGptActor() }));
  assert.deepEqual(managed, baseline);
  assert.ok(managed.find(tool => tool.name === toolName).outputSchema);
  assert.equal(managed.some(tool => tool.name === 'awiw_app_read'), false);
});

function evidence(bytes, type, mimeType) {
  const mediaDigest = createHash('sha256').update(bytes).digest('hex');
  return { evidenceId, basisFingerprint: 'a'.repeat(64), part: { index: 0, mediaDigest, bytes: bytes.length, mimeType },
    issued: { mediaDigest, status: 'issued-not-perception' }, content: [{ type, mimeType, data: bytes.toString('base64') }] };
}
function wav() {
  const bytes = Buffer.alloc(44 + 320); bytes.write('RIFF'); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.write('WAVEfmt ', 8);
  bytes.writeUInt32LE(16, 16); bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22); bytes.writeUInt32LE(16000, 24);
  bytes.writeUInt32LE(32000, 28); bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34); bytes.write('data', 36); bytes.writeUInt32LE(320, 40); return bytes;
}

test('the canary preserves native image/audio SHA, structured receipts and exact actor propagation without duplicating binary JSON', async t => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aRbkAAAAASUVORK5CYII=', 'base64');
  let current; const calls = [], request = async (value, options) => { calls.push({ value, options }); return structuredClone(current); };
  const baseline = await connect(t, { request }), managed = await connect(t, { request, actor: managedChatGptActor() });
  await tools(baseline); await tools(managed);
  for (const [bytes, type, mimeType] of [[png, 'image', 'image/png'], [wav(), 'audio', 'audio/wav']]) {
    current = evidence(bytes, type, mimeType);
    const original = await invoke(baseline), canary = await invoke(managed);
    assert.deepEqual(canary, original); assert.notEqual(canary.isError, true);
    assert.deepEqual(canary.content.map(block => block.type), ['text', type]);
    assert.equal(createHash('sha256').update(Buffer.from(canary.content[1].data, 'base64')).digest('hex'), current.part.mediaDigest);
    assert.equal(canary.structuredContent.data.issued.status, 'issued-not-perception');
    assert.ok(!JSON.stringify(canary.structuredContent).includes(current.content[0].data));
    assert.deepEqual(calls.at(-1).options.actor, managedChatGptActor()); assert.equal(calls.at(-2).options.actor, undefined);
    assert.deepEqual(calls.at(-1).value, calls.at(-2).value);
    assert.equal(calls.at(-1).value.path, `/api/director/mcp/projects/${projectId}/evidence/${evidenceId}/parts/0`);
  }
});

test('omitting the managed read descriptor schema cannot loosen native validation, static error recovery or read/action boundaries', async t => {
  let current, rejection; let ownerCalls = 0;
  const request = async () => { ownerCalls++; if (rejection) throw rejection; return structuredClone(current); };
  const baseline = await connect(t, { request }), managed = await connect(t, { request, actor: managedChatGptActor() });
  const assertSameFailure = async status => { const original = await invoke(baseline), canary = await invoke(managed);
    assert.deepEqual(canary, original); assert.equal(canary.isError, true); assert.equal(canary.structuredContent.error.status, status); return canary; };
  current = evidence(Buffer.from('fixture-only-bytes'), 'image', 'image/png'); current.content[0].data = Buffer.from('tampered').toString('base64');
  await assertSameFailure(502);
  current = evidence(Buffer.from('fixture-only-bytes'), 'image', 'image/png'); current.content[0].data = 'A'.repeat(3_400_004);
  await assertSameFailure(502);
  rejection = Object.assign(Error('PRIVATE_TOKEN C:\\private\\key.txt'), { statusCode: 409,
    director: { code: 'director_film_source_changed', projectId, currentRevision: 8 } });
  const failed = await assertSameFailure(409);
  assert.equal(failed.structuredContent.error.code, 'director_film_source_changed');
  assert.match(failed.structuredContent.error.recovery, /candidate_source_get.*opaque media-owner sourceRevision/);
  assert.doesNotMatch(JSON.stringify(failed), /PRIVATE_TOKEN|key\.txt/);
  const count = ownerCalls;
  for (const client of [baseline, managed]) {
    const denied = await client.callTool({ name: 'awiw_app_read', arguments: { toolName: 'awiw_app_director_edit_save', argumentsJson: '{}' } });
    assert.equal(denied.isError, true); assert.equal(denied.structuredContent.error.gatewayName, 'awiw_app_action');
    const invented = await client.callTool({ name: 'awiw_app_read', arguments: { toolName, argumentsJson: JSON.stringify({ ...args, actor: sanitizeMcpActor(oauth('claude')) }) } });
    assert.equal(invented.isError, true); assert.equal(invented.structuredContent.error.status, 400);
  }
  assert.equal(ownerCalls, count);
});
