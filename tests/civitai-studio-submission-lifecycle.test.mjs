import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, open, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createCivitaiStudioService } from '../backend/civitai-studio.mjs';

const uploadUuid = '11111111-1111-1111-1111-111111111111';
const storage = 'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com';
const trpc = value => ({ result: { data: { json: value } } });
const deferred = () => {
  let resolve, reject;
  const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
};

async function fixture(t, { onCreate, onActivity, onRequest } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'awiw-studio-lifecycle-'));
  const dataDir = path.join(root, 'data'), imagePath = path.join(root, 'one.png');
  await writeFile(imagePath, Buffer.from('reviewed image pixels'));
  const calls = [], puts = [], services = [];
  const options = {
    dataDir, tokenProvider: () => 'fixture-only-token', onActivity,
    galleryProvider: () => ({
      detail: async imageId => ({ id: imageId, file: 'one.png', width: 512, height: 512, metadata: { positive: 'sample', references: [{ kind: 'lora', versionId: 88, name: 'style' }] } }),
      handle: async () => ({ file: { handle: await open(imagePath), mime: 'image/png' } }),
    }),
    client: { request: async (route, request = {}) => {
      calls.push({ route, request });
      if (onRequest) { const result = await onRequest(route, request); if (result !== undefined) return result; }
      if (route === '/api/v1/image-upload') return { id: uploadUuid, uploadURL: storage + '/civitai-prod/images/one?sig=fixture' };
      if (route === '/api/trpc/post.createWithImages' || route === '/api/trpc/article.upsert') {
        if (onCreate) return onCreate(route, request);
        return trpc(route.endsWith('article.upsert') ? { id: 71, status: 'Draft' } : { id: 41, imageIds: [100], publishedAt: null });
      }
      if (route === '/api/trpc/post.updateImage') return trpc(null);
      if (route === '/api/trpc/post.addResourceToImage') return trpc([{ id: 1 }]);
      if (route.startsWith('/api/trpc/post.getEdit?')) return trpc({ id: 41, publishedAt: null,
        images: [{ id: 100, index: 0, type: 'image', url: uploadUuid, resourceHelper: [] }] });
      throw new Error('Unexpected fixture provider request: ' + route);
    } },
    fetchImpl: async (url, request) => { puts.push({ url, request }); return new Response(null, { headers: { etag: '"one"' } }); },
  };
  const reopen = async () => { const service = await createCivitaiStudioService(options); services.push(service); return service; };
  const service = await reopen();
  t.after(async () => { for (const item of services) await item.close(); await rm(root, { recursive: true, force: true }); });
  const makeImageDraft = async () => {
    const draft = await service.operations.createDraft({ kind: 'images', title: 'Lifecycle proof', imageIds: ['image_one'] });
    return service.operations.saveDraft({ draftId: draft.id, revision: draft.revision, images: [{ galleryId: 'image_one', hideMeta: true }] });
  };
  const reviewInput = async draft => {
    const review = await service.operations.reviewDraft({ draftId: draft.id });
    return { draftId: draft.id, revision: draft.revision, nonce: review.nonce };
  };
  return { service, reopen, calls, puts, makeImageDraft, reviewInput };
}

test('late confirmed create after request abort retains its identity and resumes without another remote post', async t => {
  const started = deferred(), reply = deferred(), controller = new AbortController();
  const x = await fixture(t, { onCreate: async (_route, request) => { started.resolve(request); return reply.promise; } });
  const draft = await x.makeImageDraft(), input = await x.reviewInput(draft);
  const pending = x.service.operations.submitDraft(input, { signal: controller.signal });
  const rejected = assert.rejects(pending, error => error.statusCode === 499 && error.draft?.state === 'partial' && error.draft.remote?.id === 41);
  const request = await started.promise;
  assert.equal(request.body.json.publish, false);
  controller.abort();
  assert.equal(request.signal.aborted, true);
  reply.resolve(trpc({ id: 41, imageIds: [100], publishedAt: null }));
  await rejected;
  const saved = await x.service.operations.getDraft({ draftId: draft.id });
  assert.equal(saved.state, 'partial');
  assert.equal(saved.remote.id, 41);
  assert.equal(saved.images[0].upload.uuid, uploadUuid);
  assert.equal(saved.images[0].hideApplied, false);
  assert.deepEqual(saved.images[0].resourcesApplied, []);
  assert.equal(x.calls.filter(call => call.route.includes('post.updateImage') || call.route.includes('post.addResourceToImage')).length, 0);
  const reviewed = await x.service.operations.reviewDraft({ draftId: saved.id });
  const complete = await x.service.operations.submitDraft({ draftId: saved.id, revision: saved.revision, nonce: reviewed.nonce });
  assert.equal(complete.state, 'submitted');
  assert.equal(complete.remote.id, 41);
  assert.equal(x.calls.filter(call => call.route === '/api/trpc/post.createWithImages').length, 1);
  assert.equal(x.calls.filter(call => call.route === '/api/v1/image-upload').length, 1);
  assert.equal(x.puts.length, 1);
  assert.equal(x.calls.filter(call => call.route === '/api/trpc/post.updateImage').length, 1);
  assert.equal(x.calls.filter(call => call.route === '/api/trpc/post.addResourceToImage').length, 1);
});

test('cancellation at the pre-create boundary never contacts the remote create endpoint', async t => {
  const controller = new AbortController();
  const x = await fixture(t, { onActivity: event => { if (event.data?.state === 'uploading') controller.abort(); } });
  const draft = await x.service.operations.createDraft({ kind: 'article', title: 'No remote write', content: 'Local body' });
  const input = await x.reviewInput(draft);
  await assert.rejects(x.service.operations.submitDraft(input, { signal: controller.signal }), error => error.statusCode === 499 && error.draft?.state === 'partial');
  assert.equal(x.calls.length, 0);
  assert.equal(x.puts.length, 0);
  const saved = await x.service.operations.getDraft({ draftId: draft.id });
  assert.equal(saved.state, 'partial');
  assert.equal(saved.remote, null);
});

test('service close waits for a late create confirmation, preserves it durably, and is idempotent', async t => {
  const started = deferred(), reply = deferred();
  const x = await fixture(t, { onCreate: async (_route, request) => { started.resolve(request); return reply.promise; } });
  const draft = await x.makeImageDraft(), input = await x.reviewInput(draft);
  const pending = x.service.operations.submitDraft(input);
  const rejected = assert.rejects(pending, error => error.statusCode === 499 && error.draft?.state === 'partial' && error.draft.remote?.id === 41);
  const request = await started.promise;
  const closing = x.service.close();
  assert.equal(x.service.close(), closing);
  assert.equal(request.signal.aborted, true);
  let completed = false;
  void closing.then(() => { completed = true; });
  await new Promise(setImmediate);
  assert.equal(completed, false);
  await assert.rejects(x.service.operations.getDraft({ draftId: draft.id }), error => error.statusCode === 503);
  reply.resolve(trpc({ id: 41, imageIds: [100], publishedAt: null }));
  await rejected;
  await closing;
  const restored = await x.reopen();
  const saved = await restored.operations.getDraft({ draftId: draft.id });
  assert.equal(saved.state, 'partial');
  assert.equal(saved.remote.id, 41);
  assert.equal(saved.images[0].upload.uuid, uploadUuid);
  assert.equal(x.calls.filter(call => call.route === '/api/trpc/post.createWithImages').length, 1);
});

test('service close after an unconfirmed remote create preserves uncertainty and prohibits automatic retry', async t => {
  const started = deferred(), reply = deferred();
  const x = await fixture(t, { onCreate: async (_route, request) => { started.resolve(request); return reply.promise; } });
  const draft = await x.makeImageDraft(), input = await x.reviewInput(draft);
  const pending = x.service.operations.submitDraft(input);
  const rejected = assert.rejects(pending, error => error.draft?.state === 'uncertain' && error.draft.remote === null);
  await started.promise;
  const closing = x.service.close();
  assert.equal(x.service.close(), closing);
  reply.reject(new Error('Transport disconnected after sending create'));
  await rejected;
  await closing;
  const restored = await x.reopen();
  const saved = await restored.operations.getDraft({ draftId: draft.id });
  assert.equal(saved.state, 'uncertain');
  assert.equal(saved.remote, null);
  assert.equal(saved.images[0].upload.uuid, uploadUuid);
  await assert.rejects(restored.operations.reviewDraft({ draftId: saved.id }), error => error.statusCode === 409);
  await assert.rejects(restored.operations.submitDraft(input), error => error.statusCode === 409);
  assert.equal(x.calls.filter(call => call.route === '/api/trpc/post.createWithImages').length, 1);
});

test('late metadata confirmation after cancellation remains checkpointed and is not repeated on resume', async t => {
  const started = deferred(), reply = deferred(), controller = new AbortController();
  const x = await fixture(t, { onRequest: async (route, request) => {
    if (route === '/api/trpc/post.addResourceToImage') { started.resolve(request); return reply.promise; }
  } });
  const draft = await x.makeImageDraft(), input = await x.reviewInput(draft);
  const pending = x.service.operations.submitDraft(input, { signal: controller.signal });
  const rejected = assert.rejects(pending, error => error.statusCode === 499 && error.draft?.state === 'partial');
  const request = await started.promise;
  controller.abort();
  assert.equal(request.signal.aborted, true);
  reply.resolve(trpc([{ id: 1 }]));
  await rejected;
  const saved = await x.service.operations.getDraft({ draftId: draft.id });
  assert.equal(saved.remote.id, 41);
  assert.equal(saved.images[0].hideApplied, true);
  assert.deepEqual(saved.images[0].resourcesApplied, [88]);
  const review = await x.service.operations.reviewDraft({ draftId: saved.id });
  const result = await x.service.operations.submitDraft({ draftId: saved.id, revision: saved.revision, nonce: review.nonce });
  assert.equal(result.state, 'submitted');
  for (const route of ['/api/trpc/post.createWithImages', '/api/trpc/post.updateImage', '/api/trpc/post.addResourceToImage']) {
    assert.equal(x.calls.filter(call => call.route === route).length, 1);
  }
});

test('uncertain article updates cannot recover into a different same-title remote identity', async t => {
  let updates = 0;
  const title = 'Known remote article';
  const x = await fixture(t, {
    onCreate: async (route, request) => {
      assert.equal(route, '/api/trpc/article.upsert');
      updates++;
      if (updates === 2) { assert.equal(request.body.json.id, 71); throw new Error('Update acknowledgement disconnected'); }
      return trpc({ id: 71, status: 'Draft' });
    },
    onRequest: async route => {
      if (route.startsWith('/api/trpc/article.getById?')) {
        const raw = JSON.parse(new URL(route, 'https://fixture.test').searchParams.get('input'));
        return trpc({ id: raw.json.id, title, status: 'Draft' });
      }
    },
  });
  let draft = await x.service.operations.createDraft({ kind: 'article', title, content: 'Original body' });
  draft = await x.service.operations.submitDraft(await x.reviewInput(draft));
  assert.equal(draft.remote.id, 71);
  draft = await x.service.operations.saveDraft({ draftId: draft.id, revision: draft.revision, content: 'Changed body' });
  await assert.rejects(x.service.operations.submitDraft(await x.reviewInput(draft)), error => error.draft?.state === 'uncertain' && error.draft.remote?.id === 71);
  await assert.rejects(x.service.operations.recoverDraft({ draftId: draft.id, remoteId: 72 }), error => error.statusCode === 409);
  const uncertain = await x.service.operations.getDraft({ draftId: draft.id });
  assert.equal(uncertain.state, 'uncertain');
  assert.equal(uncertain.remote.id, 71);
  const recovered = await x.service.operations.recoverDraft({ draftId: draft.id, remoteId: 71 });
  assert.equal(recovered.state, 'partial');
  assert.equal(recovered.remote.id, 71);
  const result = await x.service.operations.submitDraft(await x.reviewInput(recovered));
  assert.equal(result.state, 'submitted');
  assert.equal(result.remote.id, 71);
  const ids = x.calls.filter(call => call.route === '/api/trpc/article.upsert').map(call => call.request.body.json.id ?? null);
  assert.deepEqual(ids, [null, 71, 71]);
});
