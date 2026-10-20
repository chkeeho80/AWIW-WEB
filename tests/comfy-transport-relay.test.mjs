import test from 'node:test';
import assert from 'node:assert/strict';
import { createComfyTransport } from '../backend/comfy-transport.mjs';
import { EDIT_MAX_BYTES } from '../backend/comfy-image-edit-assets.mjs';

const environment = { id: 'env', url: 'http://127.0.0.1:8189/' };
const form = (type = 'video/mp4', name = 'accepted_hash.mp4') => {
  const value = new FormData(); value.set('image', new Blob(['accepted video bytes'], { type }), name);
  value.set('type', 'input'); value.set('subfolder', 'awiw_relay_history'); value.set('overwrite', 'false'); return value;
};
const options = formData => ({ method: 'POST', formData, uploadKind: 'relay-video' });
function fixture(t, override = {}) {
  const calls = [], transport = createComfyTransport({ fetchImpl: async (url, input) => {
    calls.push({ url, input }); return new Response(JSON.stringify({ name: input.body?.get('image')?.name ?? 'ok' }), { headers: { 'content-type': 'application/json' } });
  }, ...override });
  t.after(() => transport.close()); return { ...transport, calls };
}

test('the internal Relay video upload accepts supported video types and a larger bounded media body', async t => {
  const f = fixture(t);
  for (const [mime, extension] of [['video/mp4', 'mp4'], ['video/webm', 'webm'], ['video/quicktime', 'mov']]) {
    const data = form(mime, `accepted_test.${extension}`);
    if (extension === 'mp4') Object.defineProperty(data.get('image'), 'size', { value: EDIT_MAX_BYTES + 4096 });
    assert.deepEqual(await f.request(environment, 'upload/image', options(data)), { name: `accepted_test.${extension}` });
    const request = f.calls.at(-1); assert.equal(request.url.pathname, '/upload/image');
    assert.equal(request.input.body, data); assert.equal(request.input.headers['Content-Type'], undefined);
    assert.equal(request.input.headers['Comfy-Usage-Source'], 'AWIW-WEB');
  }
});

test('Relay upload kind cannot bypass the image cap, its history folder, media type or bounded size', async t => {
  const f = fixture(t);
  const imageLimited = form(); Object.defineProperty(imageLimited.get('image'), 'size', { value: EDIT_MAX_BYTES + 4096 });
  await assert.rejects(f.request(environment, 'upload/image', { method: 'POST', formData: imageLimited }),
    error => error.statusCode === 413 && /editing image/.test(error.message));
  for (const invalid of [form('image/png'), form('application/octet-stream'), form('video/mp4', '../outside.mp4'), form('video/mp4', 'accepted.png')]) {
    await assert.rejects(f.request(environment, 'upload/image', options(invalid)), { statusCode: 400 });
  }
  for (const [key, value] of [['subfolder', 'outside'], ['type', 'output'], ['overwrite', 'true']]) {
    const invalid = form(); invalid.set(key, value);
    await assert.rejects(f.request(environment, 'upload/image', options(invalid)), { statusCode: 400 });
  }
  const duplicate = form(); duplicate.append('image', new Blob(['other'], { type: 'video/mp4' }), 'other.mp4');
  await assert.rejects(f.request(environment, 'upload/image', options(duplicate)), { statusCode: 400 });
  for (const size of [0, 512 * 1024 ** 2 + 1]) {
    const tooLarge = form(); Object.defineProperty(tooLarge.get('image'), 'size', { value: size });
    await assert.rejects(f.request(environment, 'upload/image', options(tooLarge)), { statusCode: 413 });
  }
  for (const internal of [{ uploadKind: 'unknown' }, { uploadKind: 'relay-video' }, { uploadKind: 'relay-video', formData: form(), method: 'GET' }]) {
    await assert.rejects(f.request(environment, 'upload/image', internal), { statusCode: 400 });
  }
  assert.equal(f.calls.length, 0);
});

test('retry overwrite is admitted only for content-addressed accepted Relay input names', async t => {
  const f = fixture(t), name = `accepted_${'a'.repeat(64)}.mp4`, data = form('video/mp4', name);
  data.set('overwrite', 'true');
  assert.deepEqual(await f.request(environment, 'upload/image', options(data)), { name });
  assert.equal(f.calls[0].input.body.get('overwrite'), 'true');
  for (const filename of ['other.mp4', 'accepted_short.mp4', `accepted_${'A'.repeat(64)}.mp4`, `unaccepted_${'a'.repeat(64)}.mp4`]) {
    const invalid = form('video/mp4', filename); invalid.set('overwrite', 'true');
    await assert.rejects(f.request(environment, 'upload/image', options(invalid)), { statusCode: 400 });
  }
  assert.equal(f.calls.length, 1);
});

test('canceling stalled DNS rejects with the original caller cause before a native upload starts', async t => {
  const controller = new AbortController(), reason = Object.assign(Error('Director stopped this run.'), { name: 'AbortError' });
  let resolveStarted;
  const started = new Promise(resolve => { resolveStarted = resolve; });
  const f = fixture(t, { lookupImpl: () => { resolveStarted(); return new Promise(() => {}); } });
  const pending = f.request({ ...environment, url: 'http://engine.example/' }, 'upload/image', { ...options(form()), signal: controller.signal });
  const rejected = assert.rejects(pending, error => error === reason);
  await started; controller.abort(reason); await rejected;
  assert.equal(f.calls.length, 0);
});

test('canceling an in-flight video upload aborts fetch and keeps caller cancellation distinct from timeout', async t => {
  const controller = new AbortController(), reason = Object.assign(Error('Cancel this accepted-history transfer.'), { name: 'AbortError' });
  let dispatch, linked;
  const started = new Promise(resolve => { dispatch = resolve; });
  const f = fixture(t, { fetchImpl: async (url, input) => {
    linked = input.signal; dispatch();
    return new Promise((resolve, reject) => input.signal.addEventListener('abort', () => reject(input.signal.reason), { once: true }));
  } });
  const pending = f.request(environment, 'upload/image', { ...options(form()), signal: controller.signal });
  const rejected = assert.rejects(pending, error => error === reason);
  await started; controller.abort(reason); await rejected;
  assert.equal(linked.aborted, true); assert.equal(linked.reason, reason);
});

test('request completion removes caller signal listeners and a pre-canceled request never dispatches', async t => {
  const f = fixture(t), controller = new AbortController(); let added = 0, removed = 0;
  const add = controller.signal.addEventListener.bind(controller.signal), remove = controller.signal.removeEventListener.bind(controller.signal);
  t.mock.method(controller.signal, 'addEventListener', (...args) => { added++; return add(...args); });
  t.mock.method(controller.signal, 'removeEventListener', (...args) => { removed++; return remove(...args); });
  await f.request(environment, 'upload/image', { ...options(form()), signal: controller.signal });
  assert.equal(added, 1); assert.equal(removed, 1);
  const reason = Error('Already canceled.'); controller.abort(reason);
  await assert.rejects(f.request(environment, 'upload/image', { ...options(form()), signal: controller.signal }), error => error === reason);
  assert.equal(f.calls.length, 1);
  await assert.rejects(f.request(environment, 'upload/image', { ...options(form()), signal: {} }), { statusCode: 400 });
});

test('the existing request timeout remains a transport timeout with an un-aborted caller signal', async t => {
  const controller = new AbortController();
  const f = fixture(t, { transferTimeoutMs: 10, fetchImpl: async (url, input) => new Promise((resolve, reject) => {
    input.signal.addEventListener('abort', () => reject(input.signal.reason), { once: true });
  }) });
  await assert.rejects(f.request(environment, 'upload/image', { ...options(form()), signal: controller.signal }),
    error => error.statusCode === 502 && error.message === 'The ComfyUI request timed out.');
  assert.equal(controller.signal.aborted, false);
});
