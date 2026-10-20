import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, open, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, relative, isAbsolute, basename } from 'node:path';
import { createCivitaiStudioService } from '../backend/civitai-studio.mjs';

const trpc = value => ({ result: { data: { json: value } } });
const uploads = ['11111111-1111-1111-1111-111111111111', '22222222-2222-2222-2222-222222222222'];

async function fixture(t, { linked = [31, 32], count = 1, changeRemote, getError = false } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-studio-resource-reconciliation-'));
  const filename = join(directory, 'image.png');
  await writeFile(filename, 'reviewed original image pixels');
  const state = { calls: [], puts: 0, uploadIndex: 0, remote: null, getError, changeRemote };
  const client = { async request(route, options = {}) {
    state.calls.push({ route, body: options.body });
    if (route === '/api/trpc/user.getSelfStatus') return trpc({ id: 7 });
    if (route === '/api/v1/image-upload') return { id: uploads[state.uploadIndex++], uploadURL: 'https://upload.image.civitai.com/fixture' };
    if (route === '/api/trpc/post.createWithImages') {
      const body = options.body.json;
      state.remote = { id: 41, title: body.title, detail: body.detail, publishedAt: null, published: false, user: { id: 7 },
        images: body.images.map((image, index) => ({ id: 101 + index, index, type: 'image', url: image.url,
          resourceHelper: linked.map(modelVersionId => ({ imageId: 101 + index, modelVersionId })) })) };
      return trpc({ id: 41, publishedAt: null, imageIds: state.remote.images.map(image => image.id) });
    }
    if (route.startsWith('/api/trpc/post.getEdit?')) {
      assert.equal(JSON.parse(new URL(route, 'https://fixture.test').searchParams.get('input')).json.id, 41);
      if (state.getError) throw Object.assign(new Error('Provider read unavailable'), { statusCode: 503 });
      const value = structuredClone(state.remote);
      state.changeRemote?.(value);
      return trpc(value);
    }
    if (route === '/api/trpc/post.updateImage') return trpc(null);
    if (route === '/api/trpc/post.addResourceToImage') {
      const { id: imageIds, modelVersionId } = options.body.json;
      assert.ok(!linked.includes(modelVersionId), 'An existing provider link must not be manually added again.');
      return trpc(imageIds.map(imageId => ({ imageId, modelVersionId })));
    }
    throw new Error('Unexpected fixture route ' + route);
  } };
  const service = await createCivitaiStudioService({ dataDir: join(directory, 'state'), client, tokenProvider: () => 'fixture-token',
    galleryProvider: () => ({
      detail: async imageId => ({ id: imageId, file: imageId + '.png', width: 512, height: 768, mediaType: 'image',
        metadata: { positive: 'Original prompt', negative: 'Original negative', references: [31, 32].map(versionId => ({ versionId, kind: 'lora', name: 'Resource ' + versionId })) },
        originalMetadata: { raw: { metadata: JSON.stringify({ sampler: 'er_sde', original: 'preserved' }) } } }),
      handle: async () => ({ file: { handle: await open(filename), mime: 'image/png' } }),
    }),
    fetchImpl: async () => { state.puts++; return new Response(null); },
  });
  t.after(async () => {
    await service.close();
    const target = resolve(directory), withinTemporary = relative(resolve(tmpdir()), target);
    assert.ok(withinTemporary && !withinTemporary.startsWith('..') && !isAbsolute(withinTemporary)
      && basename(target).startsWith('awiw-studio-resource-reconciliation-'));
    await rm(target, { recursive: true, force: true });
  });
  let draft = await service.operations.createDraft({ kind: 'images', title: 'Reviewed image post', imageIds: Array.from({ length: count }, (_, index) => 'image_' + index) });
  draft = await service.operations.saveDraft({ draftId: draft.id, revision: draft.revision, images: draft.images.map(image => ({ galleryId: image.galleryId, hideMeta: true })) });
  const review = summary => service.operations.reviewDraft({ draftId: draft.id, ...(summary ? { view: 'summary', revision: draft.revision } : {}) });
  const submit = (receipt, summary = true) => service.operations.submitDraft({ draftId: draft.id, revision: draft.revision,
    nonce: receipt.nonce, ...(summary ? { view: 'summary', payloadDigest: receipt.payloadDigest } : {}) });
  return { state, service, draft, review, submit };
}

for (const summary of [true, false]) test(`${summary ? 'MCP' : 'Studio UI'} confirms auto-linked resources without redundant resource mutations`, async t => {
  const x = await fixture(t), receipt = await x.review(summary), completed = await x.submit(receipt, summary);
  assert.equal(completed.state, 'submitted');
  assert.deepEqual(completed.images[0].resourcesApplied, [31, 32]);
  assert.equal(x.state.calls.filter(call => call.route === '/api/trpc/post.addResourceToImage').length, 0);
  assert.equal(x.state.calls.filter(call => call.route.startsWith('/api/trpc/post.getEdit?')).length, 1);
  assert.equal(x.state.puts, 1);
  const payload = x.state.calls.find(call => call.route === '/api/trpc/post.createWithImages').body.json;
  assert.equal(payload.publish, false);
  assert.equal(payload.images[0].meta.original, 'preserved');
  assert.equal(payload.images[0].meta.sampler, 'er_sde');
  assert.deepEqual(payload.images[0].meta.civitaiResources.map(resource => resource.modelVersionId), [31, 32]);
  assert.equal(Object.hasOwn(payload.images[0].meta, 'Version'), false);
});

test('only resource links absent from the verified provider image are manually added', async t => {
  const x = await fixture(t, { linked: [31] }), receipt = await x.review(true), completed = await x.submit(receipt);
  assert.equal(completed.state, 'submitted');
  assert.deepEqual(completed.images[0].resourcesApplied, [31, 32]);
  assert.deepEqual(x.state.calls.filter(call => call.route === '/api/trpc/post.addResourceToImage').map(call => call.body.json), [{ id: [101], modelVersionId: 32 }]);
});

const invalidTargets = {
  owner: value => { value.user.id = 8; },
  'contradictory owner': value => { value.userId = 8; },
  'post identity': value => { value.id = 42; },
  'published timestamp': value => { value.publishedAt = '2026-10-20T00:00:00Z'; },
  'published flag': value => { value.published = true; },
  'image identity': value => { value.images[0].id = 999; },
  'upload identity': value => { value.images[0].url = uploads[1]; },
  'image ordering': value => { value.images[0].index = 1; },
  'media kind': value => { value.images[0].type = 'video'; },
  'missing resources': value => { delete value.images[0].resourceHelper; },
  'invalid resources': value => { value.images[0].resourceHelper = [{ modelVersionId: '31' }]; },
  'resource image identity': value => { value.images[0].resourceHelper[0].imageId = 999; },
};
for (const [name, changeRemote] of Object.entries(invalidTargets)) test(`unverified ${name} cannot checkpoint links or change remote metadata`, async t => {
  const x = await fixture(t, { changeRemote }), receipt = await x.review(true);
  await assert.rejects(x.submit(receipt), error => [409, 502].includes(error.statusCode));
  const saved = await x.service.operations.getDraft({ draftId: x.draft.id });
  assert.equal(saved.state, 'partial');
  assert.equal(saved.remote.id, 41);
  assert.deepEqual(saved.images[0].resourcesApplied, []);
  assert.equal(saved.images[0].hideApplied, false);
  assert.equal(x.state.calls.filter(call => ['/api/trpc/post.addResourceToImage', '/api/trpc/post.updateImage'].includes(call.route)).length, 0);
});

test('the entire remote image page is validated before any link checkpoints are changed', async t => {
  const x = await fixture(t, { count: 2, changeRemote: value => { value.images[1].url = uploads[0]; } }), receipt = await x.review(true);
  await assert.rejects(x.submit(receipt), { statusCode: 409 });
  const saved = await x.service.operations.getDraft({ draftId: x.draft.id });
  assert.ok(saved.images.every(image => !image.resourcesApplied.length && !image.hideApplied));
  assert.equal(x.state.calls.filter(call => ['/api/trpc/post.addResourceToImage', '/api/trpc/post.updateImage'].includes(call.route)).length, 0);
});

test('a confirmed partial post resumes resource reconciliation without another upload or creation', async t => {
  const x = await fixture(t, { getError: true }), receipt = await x.review(true);
  await assert.rejects(x.submit(receipt), { statusCode: 503 });
  const partial = await x.service.operations.getDraft({ draftId: x.draft.id });
  assert.equal(partial.state, 'partial');
  assert.equal(partial.remote.id, 41);
  assert.deepEqual(partial.images[0].resourcesApplied, []);
  x.state.getError = false;
  const nextReceipt = await x.review(true);
  assert.equal(nextReceipt.payloadDigest, receipt.payloadDigest);
  const completed = await x.submit(nextReceipt);
  assert.equal(completed.state, 'submitted');
  assert.equal(completed.remote.id, 41);
  assert.deepEqual(completed.images[0].resourcesApplied, [31, 32]);
  assert.equal(x.state.calls.filter(call => call.route === '/api/trpc/post.createWithImages').length, 1);
  assert.equal(x.state.calls.filter(call => call.route === '/api/v1/image-upload').length, 1);
  assert.equal(x.state.calls.filter(call => call.route === '/api/trpc/post.addResourceToImage').length, 0);
  assert.equal(x.state.puts, 1);
});
