import test from 'node:test';
import assert from 'node:assert/strict';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createAwiwHttpClient, directorValidationHint, composerValidationHint } from '../mcp/awiw-http-client.mjs';
import { createAwiwMcpServer } from '../mcp/server.mjs';

const requestId = '11111111-2222-4333-8444-55555555555a';
const projectId = 'director_external_fixture';
const createPath = '/api/director/mcp/projects', planPath = `${createPath}/${projectId}/plan`;
const create = { requestId, genre: 'film', inputMode: 'blank', originalRequest: '' };
const privateText = 'fixture-private token=fixture-secret C:\\Users\\private-owner\\key.txt https://private.invalid/secret <script>private-command</script>';
const codes = ['director_mcp_input_invalid', 'director_mcp_ending_prompt_english_required', 'director_mcp_camera_invalid'];
const errorValue = code => ({ error: { code, message: privateText, path: privateText, input: privateText, validation: { message: privateText } }, raw: privateText });
const wire = (code, { status = 400, type = 'application/json', headers = {}, body = JSON.stringify(errorValue(code)) } = {}) =>
  new Response(body, { status, headers: { 'content-type': type, ...headers } });
const secretPattern = /fixture-private|fixture-secret|private-owner|private\.invalid|private-command|<script>/;

async function rejected(request, response, validation) {
  let reads = 0;
  const client = createAwiwHttpClient({ fetchImpl: async () => { reads++; return response; } });
  try {
    await assert.rejects(client.request(request), error => {
      assert.equal(error.statusCode, response.status);
      assert.deepEqual(error.validation, validation);
      assert.doesNotMatch(error.message + JSON.stringify(error), secretPattern);
      assert.equal(error.cause, undefined);
      return true;
    });
    assert.equal(reads, 1);
  } finally { await client.close(); }
}

test('only three authored static Director validation codes are public, without reflecting error fields', async () => {
  for (const code of codes) {
    const hint = directorValidationHint(code);
    assert.equal(hint.code, code); assert.ok(hint.message.length > 20);
    assert.deepEqual(Object.keys(hint), ['code', 'message']);
    for (const path of [createPath, planPath]) await rejected({ method: 'POST', path, body: {} }, wire(code), hint);
  }
  for (const code of ['invalid_video_prompt', 'toString', '__proto__', privateText, undefined, {}, 'director_mcp_input_invalid_extra'])
    assert.equal(directorValidationHint(code), undefined);
  assert.equal(composerValidationHint('director_mcp_input_invalid'), undefined);
  assert.equal(composerValidationHint('invalid_video_prompt').code, 'invalid_video_prompt');
});

test('Director validation guidance requires the exact native POST route and HTTP 400 JSON response', async () => {
  const code = codes[0];
  for (const request of [
    { path: createPath }, { method: 'PUT', path: createPath, body: {} },
    { method: 'POST', path: createPath + '/', body: {} },
    { method: 'POST', path: '/api/director/projects', body: {} },
    { method: 'POST', path: planPath + '/extra', body: {} },
    { method: 'POST', path: createPath + '/%66ixture/plan', body: {} },
    { method: 'POST', path: createPath + '/fixture/save', body: {} },
    { method: 'POST', path: '/api/mcp-composers/video/generate', body: {} },
  ]) await rejected(request, wire(code), undefined);
  for (const status of [401, 403, 404, 409, 413, 500])
    await rejected({ method: 'POST', path: planPath, body: {} }, wire(code, { status }), undefined);
  for (const type of ['text/html', 'text/plain', 'application/problem+json', 'application/jsonp', 'application/json-invented'])
    await rejected({ method: 'POST', path: createPath, body: {} }, wire(code, { type }), undefined);
  await rejected({ method: 'POST', path: planPath, body: {} }, wire(code, { type: 'application/json; charset=utf-8' }), directorValidationHint(code));
});

test('unknown codes, oversized or malformed error bodies and read failures remain opaque', async () => {
  const request = { method: 'POST', path: planPath, body: {} }, code = codes[0];
  for (const headers of [{ 'content-length': '8193' }, { 'content-length': '-1' }, { 'content-length': 'bad' }, { 'content-length': '1.5' }])
    await rejected(request, wire(code, { headers }), undefined);
  const padded = bytes => {
    const initial = JSON.stringify({ ...errorValue(code), padding: '' });
    return JSON.stringify({ ...errorValue(code), padding: 'x'.repeat(bytes - Buffer.byteLength(initial)) });
  };
  await rejected(request, wire(code, { body: padded(8192) }), directorValidationHint(code));
  await rejected(request, wire(code, { body: padded(8193) }), undefined);
  await rejected(request, wire('unknown_code'), undefined);
  await rejected(request, wire(code, { body: '<html>' + privateText }), undefined);
  await rejected(request, wire(code, { body: '' }), undefined);
  const readError = new ReadableStream({ start(controller) { controller.error(new Error(privateText)); } });
  await rejected(request, new Response(readError, { status: 400, headers: { 'content-type': 'application/json' } }), undefined);
  // A valid first chunk is insufficient if the stream later fails or returns an unsupported chunk.
  for (const tail of ['throw', 'invalid']) {
    let index = 0;
    const response = { ok: false, status: 400, headers: new Headers({ 'content-type': 'application/json' }), body: { getReader() { return {
      async read() { if (index++ === 0) return { value: new TextEncoder().encode(JSON.stringify(errorValue(code))), done: false }; if (tail === 'throw') throw new Error(privateText); return { value: privateText, done: false }; },
      async cancel() {}, releaseLock() {},
    }; } } };
    await rejected(request, response, undefined);
  }
});

async function gateway(t, fetchImpl) {
  const http = createAwiwHttpClient({ fetchImpl }), server = createAwiwMcpServer({ http, profile: 'partner', capabilities: ['app-use'], toolPresentation: 'gateway' });
  const client = new Client({ name: 'director-validation-fixture', version: '1' }, { versionNegotiation: { mode: 'legacy' } });
  const [a, b] = InMemoryTransport.createLinkedPair(); await server.connect(b); await client.connect(a);
  t.after(async () => { await client.close(); await server.close(); await http.close(); });
  return (name, args, gatewayName = 'awiw_app_action') => client.callTool({ name: gatewayName, arguments: { toolName: name, argumentsJson: JSON.stringify(args) } });
}

test('actual InMemory App gateway returns only a static hint for a native Director 400', async t => {
  const calls = [], code = 'director_mcp_camera_invalid';
  const invoke = await gateway(t, async (url, options) => { calls.push({ url, method: options.method }); return wire(code); });
  const result = await invoke('awiw_app_director_film_create', create);
  assert.equal(result.isError, true);
  assert.deepEqual(result.structuredContent.error, { code: 'AWIW_400', status: 400, message: 'Check the tool arguments.', validation: directorValidationHint(code) });
  assert.doesNotMatch(JSON.stringify(result), secretPattern);
  assert.deepEqual(calls, [{ url: 'http://127.0.0.1:4173' + createPath, method: 'POST' }]);
});

test('pre-HTTP Director authored-schema rejection has a static correction hint, without executing an owner', async t => {
  let calls = 0;
  const invoke = await gateway(t, async () => { calls++; throw new Error(privateText); });
  for (const [name, input] of [
    ['awiw_app_director_film_create', { ...create, genre: 'radio', originalRequest: privateText }],
    ['awiw_app_director_plan_save', { projectId, requestId, expectedRevision: 1, plan: { shots: [{ camera: { framing: privateText } }] } }],
  ]) {
    const result = await invoke(name, input);
    assert.equal(result.isError, true); assert.equal(result.structuredContent.error.status, 400);
    assert.deepEqual(result.structuredContent.error.validation, directorValidationHint('director_mcp_input_invalid'));
    assert.doesNotMatch(JSON.stringify(result), secretPattern);
  }
  assert.equal(calls, 0);
});

test('unknown Director native codes and unrelated read tools keep the existing generic failure', async t => {
  let code = 'unknown_code';
  const invoke = await gateway(t, async () => wire(code));
  const unknown = await invoke('awiw_app_director_film_create', create);
  assert.equal(unknown.structuredContent.error.validation, undefined);
  code = codes[0];
  const read = await invoke('awiw_app_director_project_get', { projectId }, 'awiw_app_read');
  assert.equal(read.structuredContent.error.validation, undefined);
  for (const result of [unknown, read]) { assert.equal(result.structuredContent.error.status, 400); assert.doesNotMatch(JSON.stringify(result), secretPattern); }
});
