import test from 'node:test';
import assert from 'node:assert/strict';
import { createComfyPreviewStore, parseComfyPreview, PREVIEW_MAX_BYTES } from '../backend/comfy-preview.mjs';

const jpeg = Buffer.from([255, 216, 255, 224, 1, 2, 255, 217]);
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
function packet(event = 1, image = jpeg, metadata = { prompt_id: 'owned', node_id: 'sampler', image_type: 'image/jpeg' }) {
  const header = Buffer.alloc(8); header.writeUInt32BE(event, 0);
  const extra = event === 4 ? Buffer.from(JSON.stringify(metadata)) : Buffer.alloc(0);
  header.writeUInt32BE(event === 4 ? extra.length : image === png ? 2 : 1, 4);
  return Buffer.concat([header, extra, image]);
}
function fixture(options = {}) {
  const jobs = new Map([['owned', { origin: 'composer-image', status: 'running', prompt: { sampler: {}, original: {}, base: { class_type: 'Anythingwhatiwant_ImagePreview' } } }]]);
  let now = 10000;
  const store = createComfyPreviewStore({ getJob: (environment, promptId) => environment === 'env' ? jobs.get(promptId) : undefined,
    clock: () => now, ...options });
  const receive = (value = {}) => store.receive({ environmentId: 'env', identity: 'connection-a', activePromptId: 'owned', nodeId: 'sampler', packet: packet(), ...value });
  const descriptor = () => store.descriptor('env', 'owned', 'connection-a');
  return { store, jobs, receive, descriptor, tick(ms) { now += ms; } };
}

test('preview decoding follows both native envelopes, typed-array offsets and image signatures', () => {
  assert.equal(parseComfyPreview(packet()).mime, 'image/jpeg');
  assert.deepEqual(parseComfyPreview(packet(1, png)).buffer, png);
  const modern = parseComfyPreview(packet(4));
  assert.deepEqual(modern.metadata, { prompt_id: 'owned', node_id: 'sampler', image_type: 'image/jpeg' });
  assert.deepEqual(modern.buffer, jpeg);
  const full = Buffer.concat([Buffer.from([4, 5]), packet()]);
  assert.deepEqual(parseComfyPreview(new Uint8Array(full.buffer, full.byteOffset + 2, full.length - 2)).buffer, jpeg);
});

test('unknown events, internal unencoded/text packets, malformed metadata and oversized frames are discarded', () => {
  for (const event of [2, 3, 5, 4294967295]) assert.equal(parseComfyPreview(packet(event)), null);
  assert.equal(parseComfyPreview('not binary'), null);
  assert.equal(parseComfyPreview(Buffer.alloc(7)), null);
  assert.equal(parseComfyPreview(packet(1, Buffer.from('<html>'))), null);
  assert.equal(parseComfyPreview(packet(4, jpeg, { prompt_id: 'owned', node_id: 'sampler', image_type: 'text/html' })), null);
  assert.equal(parseComfyPreview(packet(4, jpeg, { image_type: 'image/jpeg' })), null);
  const malformed = packet(4); malformed.writeUInt32BE(20000, 4); assert.equal(parseComfyPreview(malformed), null);
  const invalidJson = packet(4); invalidJson[8] = 255; assert.equal(parseComfyPreview(invalidJson), null);
  assert.equal(parseComfyPreview(packet(1, Buffer.alloc(PREVIEW_MAX_BYTES + 1))), null);
});

test('only a tracked running prompt with its own native node can accept a frame', () => {
  const f = fixture();
  assert.equal(f.receive({ activePromptId: null }), false);
  assert.equal(f.receive({ activePromptId: 'external' }), false);
  assert.equal(f.receive({ nodeId: 'outside-node' }), false);
  assert.equal(f.receive({ packet: packet(4, jpeg, { prompt_id: 'external', node_id: 'sampler', image_type: 'image/jpeg' }) }), false);
  assert.equal(f.receive({ packet: packet(4, jpeg, { prompt_id: 'owned', node_id: 'outside-node', image_type: 'image/jpeg' }) }), false);
  assert.equal(f.receive({ packet: packet(4, jpeg, { prompt_id: 'owned', node_id: 'dynamic:0', real_node_id: 'original', image_type: 'image/jpeg' }) }), true);
  assert.equal(f.descriptor().nodeId, 'original');
  f.jobs.get('owned').status = 'queued'; assert.equal(f.descriptor(), null); assert.equal(f.receive(), false);
});

test('frame copies are ephemeral, throttled, revision scoped and bound to the current environment connection', () => {
  const f = fixture(), input = packet();
  assert.equal(f.receive({ packet: input }), true);
  const first = f.descriptor(); input.fill(0);
  assert.deepEqual(f.store.read('env', 'owned', 'connection-a', first.revision).buffer, jpeg);
  assert.equal(f.store.read('env', 'owned', 'connection-b', first.revision), null);
  assert.equal(f.store.read('elsewhere', 'owned', 'connection-a', first.revision), null);
  assert.equal(f.receive(), false); assert.equal(f.descriptor().revision, first.revision);
  f.tick(1000); assert.equal(f.receive(), true);
  assert.notEqual(f.descriptor().revision, first.revision);
  assert.deepEqual(f.store.read('env', 'owned', 'connection-a', first.revision).buffer, jpeg,
    'a descriptor read racing the next sampler frame can still deliver the prior revision');
  f.tick(1000); assert.equal(f.receive(), true);
  assert.equal(f.store.read('env', 'owned', 'connection-a', first.revision), null, 'only one previous revision is retained');
  assert.equal(f.jobs.get('owned').preview, undefined, 'Frames are never written into persistent job records');
});

test('brief previous revisions expire and count toward both frame and byte budgets', () => {
  const f = fixture({ previousTtlMs: 1500 }); f.receive(); const first = f.descriptor();
  f.tick(500); f.receive(); assert.ok(f.store.read('env', 'owned', 'connection-a', first.revision));
  f.tick(1001); assert.equal(f.store.read('env', 'owned', 'connection-a', first.revision), null);
  for (const options of [{ maxEntries: 1 }, { maxBytes: jpeg.length }]) {
    const bounded = fixture(options); bounded.receive(); const previous = bounded.descriptor();
    bounded.tick(500); assert.equal(bounded.receive(), true);
    assert.equal(bounded.store.read('env', 'owned', 'connection-a', previous.revision), null);
    assert.ok(bounded.descriptor(), 'the current frame remains readable under a one-frame budget');
  }
});

test('terminal jobs, expired frames, disconnected environments and shutdown release previews', () => {
  for (const status of ['complete', 'failed', 'canceled']) {
    const f = fixture(); f.receive(); f.jobs.get('owned').status = status;
    assert.equal(f.descriptor(), null); assert.equal(f.receive(), false);
  }
  const f = fixture({ ttlMs: 10 }); f.receive(); f.tick(11); assert.equal(f.descriptor(), null);
  f.receive(); f.store.clear('env'); assert.equal(f.descriptor(), null);
  f.receive(); f.store.cancel('env', 'owned'); assert.equal(f.descriptor(), null); assert.equal(f.receive(), false, 'Late running packets after cancellation cannot restore the frame');
  f.receive(); f.store.close(); assert.equal(f.descriptor(), null); assert.equal(f.receive(), false);
});

test('entry and byte limits retain only bounded newest frames', () => {
  const jobs = new Map(), store = createComfyPreviewStore({ getJob: (_, promptId) => jobs.get(promptId), minIntervalMs: 0, maxEntries: 2, maxBytes: jpeg.length * 2 });
  for (let index = 0; index < 4; index++) {
    const promptId = 'job-' + index;
    jobs.set(promptId, { status: 'running', prompt: { sampler: {} } });
    assert.equal(store.receive({ environmentId: 'env', identity: 'same', activePromptId: promptId, nodeId: 'sampler', packet: packet() }), true);
  }
  assert.equal(store.descriptor('env', 'job-0', 'same'), null);
  assert.equal(store.descriptor('env', 'job-1', 'same'), null);
  assert.ok(store.descriptor('env', 'job-2', 'same')); assert.ok(store.descriptor('env', 'job-3', 'same'));
});

const baseOutput = (file = {}) => ({ image_preview_images: [{ filename: 'base.png', subfolder: 'previews', type: 'temp', ...file }] });
const receiveBase = (f, value = {}) => f.store.receiveBase({ environmentId: 'env', identity: 'connection-a',
  activePromptId: 'owned', nodeId: 'base', output: baseOutput(), ...value });
const baseDescriptor = f => f.store.baseDescriptor('env', 'owned', 'connection-a');

test('decoded base previews accept only the owned image viewer scoped native temp image', () => {
  const f = fixture();
  assert.equal(receiveBase(f, { activePromptId: 'external' }), false);
  assert.equal(receiveBase(f, { nodeId: 'sampler' }), false);
  assert.equal(receiveBase(f, { output: { images: baseOutput().image_preview_images } }), false);
  for (const file of [{ type: 'output' }, { filename: '../base.png' }, { filename: 'base.svg' }, { filename: 'base.png?type=input' },
    { subfolder: '../outside' }, { subfolder: 'C:/outside' }, { subfolder: '\\outside' }, { subfolder: 'a/./b' }]) {
    assert.equal(receiveBase(f, { output: baseOutput(file) }), false, JSON.stringify(file));
  }
  const input = baseOutput();
  assert.equal(receiveBase(f, { output: input }), true);
  const descriptor = baseDescriptor(f);
  assert.equal(descriptor.kind, 'base'); assert.equal(descriptor.nodeId, 'base');
  input.image_preview_images[0].filename = 'changed.png';
  assert.deepEqual(f.store.readBase('env', 'owned', 'connection-a', descriptor.revision), { filename: 'base.png', subfolder: 'previews', type: 'temp' });
  assert.equal(f.store.readBase('env', 'owned', 'connection-b', descriptor.revision), null);
  assert.equal(f.store.readBase('env', 'external', 'connection-a', descriptor.revision), null);
  assert.equal(receiveBase(f), false, 'repeated native descriptors retain the loaded image revision');
  assert.equal(f.jobs.get('owned').basePreview, undefined);
});

test('the base image survives sampler expiry and terminal history lag until a final output is ready', () => {
  const f = fixture({ ttlMs: 10, baseTtlMs: 1000 }); f.receive(); receiveBase(f);
  f.tick(11); assert.equal(f.descriptor(), null); assert.ok(baseDescriptor(f));
  f.jobs.get('owned').status = 'complete';
  f.store.clear('env', 'owned', { keepBase: true }); assert.ok(baseDescriptor(f));
  assert.equal(receiveBase(f), false, 'late terminal events cannot replace the decoded image');
  f.jobs.get('owned').files = [{ kind: 'images', type: 'temp' }]; assert.ok(baseDescriptor(f));
  f.jobs.get('owned').files.push({ kind: 'images', type: 'output' }); assert.equal(baseDescriptor(f), null);
  const expired = fixture({ baseTtlMs: 10 }); receiveBase(expired); expired.tick(11); assert.equal(baseDescriptor(expired), null);
});

test('base descriptors are bounded, canceled, disconnected and failed with their job', () => {
  for (const status of ['failed', 'canceled', 'queued']) {
    const f = fixture(); receiveBase(f); f.jobs.get('owned').status = status; assert.equal(baseDescriptor(f), null);
  }
  const f = fixture(); receiveBase(f); f.store.cancel('env', 'owned');
  assert.equal(baseDescriptor(f), null); assert.equal(receiveBase(f), false);
  const cleared = fixture(); receiveBase(cleared); cleared.store.clear('env'); assert.equal(baseDescriptor(cleared), null);
  receiveBase(cleared); cleared.store.close(); assert.equal(baseDescriptor(cleared), null);
  const limited = fixture({ maxEntries: 1 }); receiveBase(limited);
  limited.jobs.set('newer', { origin: 'composer-image', status: 'running', prompt: { base: { class_type: 'Anythingwhatiwant_ImagePreview' } } });
  assert.equal(receiveBase(limited, { activePromptId: 'newer' }), true);
  assert.equal(baseDescriptor(limited), null);
});
