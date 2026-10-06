import test from 'node:test';
import assert from 'node:assert/strict';
import { createCivitaiClient } from '../backend/civitai-client.mjs';
import {createHash} from 'node:crypto';

test('internal credential pin checks the exact current request key before fetch and never transfers the digest',async()=>{
 let key='first-fixture-key';const calls=[],expectedCredentialHash=createHash('sha256').update(key).digest('hex');
 const client=createCivitaiClient({tokenProvider:()=>key,fetchImpl:async(url,options)=>{calls.push({url,options});return Response.json({ok:true});}});
 assert.deepEqual(await client.request('/api/trpc/user.getSelfStatus',{expectedCredentialHash}),{ok:true});assert.equal(calls[0].options.headers.Authorization,'Bearer first-fixture-key');assert.ok(!JSON.stringify(calls[0]).includes(expectedCredentialHash));
 key='second-fixture-key';await assert.rejects(client.request('/api/trpc/user.getSelfStatus',{expectedCredentialHash}),{statusCode:409});assert.equal(calls.length,1);assert.deepEqual(await client.request('/api/v1/models'),{ok:true});assert.equal(calls[1].options.headers.Authorization,'Bearer second-fixture-key');
});

const secret = 'https://private.invalid/model?token=fixture-secret 192.168.1.20';
const endpoints = [
  { name: 'JSON API', headers: { 'content-type': 'application/json' }, start: (client, options = {}) => client.request('/api/v1/models', options), limit: 32 },
  { name: 'public image page', headers: { 'content-type': 'text/html' }, start: (client, options = {}) => client.imageResources(11, options), limit: 2 * 1024 * 1024 },
];
function safeError(error, statusCode) {
  assert.equal(error.statusCode, statusCode);
  assert.doesNotMatch(error.message + JSON.stringify(error), /fixture-secret|private\.invalid|192\.168/);
  assert.equal(error.cause, undefined);
  return true;
}

for (const endpoint of endpoints) {
  test(`${endpoint.name} sanitizes response-body disconnects and timeout errors`, async () => {
    for (const [failure, networkCode] of [
      [new TypeError(secret, { cause: Object.assign(new Error(secret), { code: 'UND_ERR_SOCKET' }) }), 'UND_ERR_SOCKET'],
      [new DOMException(secret, 'TimeoutError'), 'TIMEOUT'],
      [Object.assign(new Error(secret), { statusCode: 401, code: secret }), 'NETWORK_ERROR'],
    ]) {
      let streamController;
      const response = new Response(new ReadableStream({ start(controller) { streamController = controller; controller.enqueue(Buffer.from('{')); } }), { headers: endpoint.headers });
      const client = createCivitaiClient({ tokenProvider: () => 'fixture-secret', fetchImpl: async () => response });
      const rejected = assert.rejects(endpoint.start(client), error => {
        safeError(error, 503); assert.equal(error.networkCode, networkCode); assert.notEqual(error, failure); return true;
      });
      streamController.error(failure);
      await rejected;
      assert.equal(response.body.locked, false);
    }
  });

  test(`${endpoint.name} cancels a stalled body, releases its reader and returns 499`, { timeout: 2000 }, async () => {
    const controller = new AbortController();
    let resolveRead, cancellations = 0;
    const reading = new Promise(resolve => { resolveRead = resolve; });
    const response = new Response(new ReadableStream({
      pull() { resolveRead(); },
      cancel() { cancellations++; },
    }, { highWaterMark: 0 }), { headers: endpoint.headers });
    // The transport deliberately ignores the signal; the client must own body cancellation.
    const client = createCivitaiClient({ fetchImpl: async () => response });
    const rejected = assert.rejects(endpoint.start(client, { signal: controller.signal }), error => {
      safeError(error, 499); assert.equal(error.networkCode, undefined); return true;
    });
    await reading;
    controller.abort(new Error(secret));
    await rejected;
    assert.equal(cancellations, 1);
    assert.equal(response.body.locked, false);
  });

  test(`${endpoint.name} preserves the byte limit and disposes oversized response bodies`, async () => {
    for (const declared of [true, false]) {
      let cancellations = 0;
      const response = new Response(new ReadableStream({
        start(controller) { if (!declared) controller.enqueue(Buffer.alloc(endpoint.limit + 1)); },
        cancel() { cancellations++; throw new Error(secret); },
      }), { headers: { ...endpoint.headers, ...(declared ? { 'content-length': String(endpoint.limit + 1) } : {}) } });
      const client = createCivitaiClient({ fetchImpl: async () => response });
      await assert.rejects(endpoint.start(client, { limit: endpoint.limit }), error => {
        safeError(error, 502); assert.match(error.message, /too large/); assert.equal(error.networkCode, undefined); return true;
      });
      assert.equal(cancellations, 1);
      assert.equal(response.body.locked, false);
    }
  });
}

test('HTTP response status and provider backoff survive an error while disposing the body', async () => {
  for (const status of [401, 403, 404, 429, 503, 504, 500]) {
    let cancellations = 0;
    const response = new Response(new ReadableStream({ cancel() { cancellations++; throw new Error(secret); } }), { status, headers: { 'retry-after': '12' } });
    const client = createCivitaiClient({ fetchImpl: async () => response });
    await assert.rejects(client.request('/api/v1/models'), error => {
      safeError(error, status === 500 ? 502 : status); assert.equal(error.retryAfterMs, 12000); return true;
    });
    assert.equal(cancellations, 1);
  }
});

test('public-page missing, HTTP and content-type outcomes survive disposal errors', async () => {
  for (const [status, type, expected] of [[404, 'text/html', null], [503, 'text/html', /could not be read/], [200, 'application/json', /did not return an image page/]]) {
    let cancellations = 0;
    const response = new Response(new ReadableStream({ cancel() { cancellations++; throw new Error(secret); } }), { status, headers: { 'content-type': type } });
    const client = createCivitaiClient({ fetchImpl: async () => response });
    if (expected) await assert.rejects(client.imageResources(11), error => { safeError(error, 502); assert.match(error.message, expected); return true; });
    else assert.deepEqual(await client.imageResources(11), []);
    assert.equal(cancellations, 1);
  }
});

test('complete chunked JSON is decoded intact and malformed JSON remains a domain error', async () => {
  for (const content of ['{"name":"한글 🎨"}', 'not JSON ' + secret]) {
    const bytes = Buffer.from(content);
    const response = new Response(new ReadableStream({ start(controller) { for (const byte of bytes) controller.enqueue(Uint8Array.of(byte)); controller.close(); } }));
    const client = createCivitaiClient({ fetchImpl: async () => response });
    if (content.startsWith('{')) assert.deepEqual(await client.request('/api/v1/models'), { name: '한글 🎨' });
    else await assert.rejects(client.request('/api/v1/models'), error => { safeError(error, 502); assert.match(error.message, /invalid JSON/); return true; });
    assert.equal(response.body.locked, false);
  }
});
