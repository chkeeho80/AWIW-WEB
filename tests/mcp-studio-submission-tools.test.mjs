import test from 'node:test';
import assert from 'node:assert/strict';
import { createAwiwTools } from '../mcp/tools.mjs';
import { createAwiwMcpServer } from '../mcp/server.mjs';
import { createAwiwHttpClient } from '../mcp/awiw-http-client.mjs';
import { parseMcpArgs, MCP_HELP } from '../mcp/cli.mjs';

const uuid = '11111111-1111-4111-8111-111111111111';
const draftId = `studio_${uuid}`, revision = 2, nonce = 'a'.repeat(48), payloadDigest = 'b'.repeat(64);
const privateValue = 'fixture-studio-remote-private token=fixture-credential C:/fixture-private-path';
const writes = ['draft_review', 'draft_submit', 'draft_recover'];
const inputs = { submission_read: { draftId }, draft_review: { draftId, revision },
  draft_submit: { draftId, revision, nonce, payloadDigest }, draft_recover: { draftId, revision, remoteId: 42 } };
const find = (tools, name) => {
  const tool = tools.find(item => item.name === `awiw_civitai_studio_${name}`);
  assert.ok(tool, `Missing awiw_civitai_studio_${name}`); return tool;
};
const stamp = '2026-10-02T00:00:00.000Z';
const status = patch => ({ draftId, revision, state: 'local', busy: false, submissionId: null,
  submissionStartedAt: null, remote: null, hasError: false,
  progress: { imagesRequired: 0, imagesUploaded: 0, imagesMetadataComplete: 0, attachmentsRequired: 0, attachmentsUploaded: 0 },
  nextAction: 'review', ...patch });
const review = patch => ({ review: { draftId, nonce, revision, expiresAt: stamp, kind: 'article', title: 'Fixture',
  destination: 'Civitai unpublished draft', publish: false, payloadDigest, credentialBound: true,
  contentLength: 100, detailLength: 0, imageCount: 0, attachmentCount: 0, existingRemote: null },
  images: [], attachments: [], ...patch });
const escapedBytes = value => Buffer.byteLength(JSON.stringify(value)) - 2;

test('Studio submission status is a default local read and three remote operations require only their explicit independent scope', () => {
  const http = { request() { throw new Error('Discovery must not call HTTP.'); } };
  const older = { allowWorkflowWrite: true, allowExecution: true, allowTaskControl: true, allowRuntimeControl: true,
    allowSettingsWrite: true, allowModelDownloads: true, allowCivitaiDownloads: true, allowCurateWrite: true, allowStudioWrite: true };
  for (const options of [{}, older]) {
    const tools = createAwiwTools(http, options), tool = find(tools, 'submission_read');
    assert.ok(tool.title); assert.ok(tool.description);
    assert.deepEqual(tool.annotations, { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
    for (const name of writes) assert.equal(tools.some(tool => tool.name === `awiw_civitai_studio_${name}`), false);
  }
  const enabled = createAwiwTools(http, { allowStudioSubmit: true }); assert.equal(enabled.length, 84);
  for (const name of writes) {
    const tool = find(enabled, name); assert.ok(tool.title); assert.ok(tool.description);
    assert.deepEqual(tool.annotations, { readOnlyHint: false, destructiveHint: name === 'draft_submit',
      idempotentHint: name === 'draft_submit', openWorldHint: name !== 'draft_review' });
  }
  assert.equal(enabled.some(tool => tool.name === 'awiw_civitai_studio_draft_create'), false);
  assert.equal(createAwiwTools(http, { allowStudioWrite: true }).length, 97);
  for (const value of ['true', 'false', 1, 0, null, {}, []]) {
    assert.equal(createAwiwTools(http, { allowStudioSubmit: value }).length, 81);
    assert.throws(() => createAwiwMcpServer({ http, allowStudioSubmit: value }), /boolean/);
  }
});

test('Studio submission tools route only exact reviewed owner identities and receipts through fixed summary endpoints with the caller signal', async () => {
  const calls = [], signal = new AbortController().signal;
  const tools = createAwiwTools({ async request(request, options) {
    calls.push({ request, signal: options.signal }); return request.path.endsWith('/review') ? review() : status();
  } }, { allowStudioSubmit: true });
  const base = `/api/civitai/studio/drafts/${draftId}`, query = { view: 'summary' };
  const cases = [
    ['submission_read', inputs.submission_read, { path: `${base}/submission`, query }],
    ['draft_review', inputs.draft_review, { method: 'POST', path: `${base}/review`, query, body: { revision } }],
    ['draft_submit', inputs.draft_submit, { method: 'POST', path: `${base}/submit`, query, body: { revision, nonce, payloadDigest } }],
    ['draft_recover', inputs.draft_recover, { method: 'POST', path: `${base}/recover`, query, body: { revision, remoteId: 42 } }],
  ];
  for (const [name, input] of cases) await find(tools, name).execute(input, { signal });
  assert.deepEqual(calls.map(call => call.request), cases.map(([, , request]) => request));
  assert.ok(calls.every(call => call.signal === signal)); assert.ok(calls.every(call => !Object.hasOwn(call.request, 'headers')));
});

test('strict Studio submission inputs reject unreviewed payloads, publishing fields, injected routes and malformed receipt identities before HTTP', async () => {
  let calls = 0;
  const tools = createAwiwTools({ async request() { calls++; return status(); } }, { allowStudioSubmit: true });
  for (const name of ['submission_read', ...writes]) for (const extra of [{ url: 'https://private.invalid' }, { path: '/api/private' },
    { body: {} }, { method: 'DELETE' }, { headers: { Authorization: privateValue } }, { scope: 'remote' },
    { allowStudioSubmit: true }, { apiKey: privateValue }, { publish: true }, { publishedAt: stamp }, { content: '# Body' },
    { images: ['gallery_fixture'] }, { remote: { id: 42 } }, { accountId: 42 }, { credentialHash: payloadDigest },
    { submissionId: uuid }, { providerMethod: 'article.upsert' }, { retry: true }, { refresh: true }])
    await assert.rejects(find(tools, name).execute({ ...inputs[name], ...extra }), `${name}: ${Object.keys(extra)[0]}`);
  for (const name of ['submission_read', ...writes])
    for (const draftId of [undefined, null, 1, uuid, 'studio_fixture', `studio_${uuid}/submit`, `studio_${uuid.replace('4111', '4ABC')}`, `studio_${uuid}\n`, '../draft'])
      await assert.rejects(find(tools, name).execute({ ...inputs[name], draftId }));
  for (const name of writes)
    for (const revision of [undefined, null, '2', 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])
      await assert.rejects(find(tools, name).execute({ ...inputs[name], revision }));
  for (const nonce of [undefined, null, 1, '', 'a'.repeat(47), 'a'.repeat(49), 'A'.repeat(48), 'g'.repeat(48), `a${'a'.repeat(47)}\n`])
    await assert.rejects(find(tools, 'draft_submit').execute({ ...inputs.draft_submit, nonce }));
  for (const payloadDigest of [undefined, null, 1, '', 'b'.repeat(63), 'b'.repeat(65), 'B'.repeat(64), 'g'.repeat(64)])
    await assert.rejects(find(tools, 'draft_submit').execute({ ...inputs.draft_submit, payloadDigest }));
  for (const remoteId of [undefined, null, '42', 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, 'https://civitai.com/articles/42'])
    await assert.rejects(find(tools, 'draft_recover').execute({ ...inputs.draft_recover, remoteId }));
  assert.equal(find(tools, 'draft_recover').inputSchema.safeParse({ draftId, revision: Number.MAX_SAFE_INTEGER, remoteId: Number.MAX_SAFE_INTEGER }).success, true);
  assert.equal(calls, 0, 'invalid input cannot issue provider-bound Studio work');
});

test('Studio local submission status selects honest progress and recovery actions without exposing account, upload or review secrets', async () => {
  let response;
  const tools = createAwiwTools({ async request() { return response; } }, { allowStudioSubmit: true });
  for (const [state, nextAction] of [['local', 'review'], ['uploading', 'wait'], ['creating', 'wait'],
    ['partial', 'review_and_resume'], ['uncertain', 'recover_identity'], ['submitted', 'complete'], ['partial', 'inspect_in_studio']]) {
    response = status({ state, nextAction, submissionId: uuid, submissionStartedAt: stamp, hasError: true,
      progress: { imagesRequired: 3, imagesUploaded: 2, imagesMetadataComplete: 1, attachmentsRequired: 2, attachmentsUploaded: 1 },
      remote: { id: 42, pageUrl: 'https://civitai.com/articles/42', unpublished: true, url: privateValue, owner: privateValue },
      nonce, payloadDigest, credentialHash: payloadDigest, principalId: 42, accountId: 42, error: privateValue, content: privateValue,
      detail: privateValue, images: [{ upload: { uuid, signature: privateValue }, positive: privateValue }], uploads: { session: privateValue } });
    const data = await find(tools, 'submission_read').execute({ draftId });
    assert.equal(data.state, state); assert.equal(data.nextAction, nextAction); assert.equal(data.submissionId, uuid);
    assert.equal(data.hasError, true); assert.deepEqual(data.progress, response.progress);
    assert.deepEqual(data.remote, { id: 42, pageUrl: 'https://civitai.com/articles/42', unpublished: true });
    assert.equal(JSON.stringify(data).includes(privateValue), false);
    for (const key of ['nonce', 'payloadDigest', 'credentialHash', 'principalId', 'accountId', 'error', 'content', 'detail', 'images', 'uploads'])
      assert.equal(Object.hasOwn(data, key), false, key);
  }
  response = status({ remote: { id: 71, pageUrl: 'https://civitai.com/posts/71', unpublished: null } });
  assert.deepEqual((await find(tools, 'submission_read').execute({ draftId })).remote,
    { id: 71, pageUrl: 'https://civitai.com/posts/71', unpublished: null });
});

test('Studio review returns exact selected file evidence and a bound receipt without body, prompts, generation metadata or credential hashes', async () => {
  const galleryId = 'gallery_fixture', assetId = `attachment_${uuid}`;
  let response = review({ review: { ...review().review, imageCount: 1, attachmentCount: 1,
    content: privateValue, detail: privateValue, credentialHash: payloadDigest, principalId: 42, html: privateValue,
    existingRemote: { id: 42, pageUrl: 'https://civitai.com/articles/42', unpublished: true, owner: privateValue } },
    images: [{ galleryId, name: 'fixture.png', size: 123, digest: payloadDigest, positiveLength: 24, negativeLength: 5,
      hideMeta: true, resourceVersionIds: [12, 71], hasGenerationMetadata: true, positive: privateValue, negative: privateValue,
      meta: { token: privateValue }, upload: { uuid }, resources: [{ path: privateValue }], diskPath: privateValue }],
    attachments: [{ id: assetId, name: 'fixture.txt', mime: 'text/plain', size: 12, digest: payloadDigest,
      url: privateValue, location: privateValue, storage: privateValue, base64: privateValue }], raw: privateValue });
  const tools = createAwiwTools({ async request() { return response; } }, { allowStudioSubmit: true });
  const data = await find(tools, 'draft_review').execute(inputs.draft_review);
  assert.equal(data.review.nonce, nonce); assert.equal(data.review.payloadDigest, payloadDigest);
  assert.equal(data.review.credentialBound, true); assert.equal(data.review.publish, false);
  assert.equal(data.review.imageCount, data.images.length); assert.equal(data.review.attachmentCount, data.attachments.length);
  assert.deepEqual(data.images, [{ galleryId, name: 'fixture.png', size: 123, digest: payloadDigest,
    positiveLength: 24, negativeLength: 5, hideMeta: true, resourceVersionIds: [12, 71], hasGenerationMetadata: true }]);
  assert.deepEqual(data.attachments, [{ id: assetId, name: 'fixture.txt', mime: 'text/plain', size: 12, digest: payloadDigest }]);
  assert.equal(JSON.stringify(data).includes(privateValue), false);
  for (const key of ['credentialHash', 'principalId', 'content', 'detail', 'html']) assert.equal(Object.hasOwn(data.review, key), false);
  data.images[0].resourceVersionIds.push(99);
  assert.deepEqual((await find(tools, 'draft_review').execute(inputs.draft_review)).images[0].resourceVersionIds, [12, 71]);
});

test('malformed Studio status and review replies fail closed before reporting a guessed identity or silently dropping required files', async () => {
  let response;
  const tools = createAwiwTools({ async request() { return response; } }, { allowStudioSubmit: true });
  for (const patch of [{ draftId: `studio_${'22222222-2222-4222-8222-222222222222'}` }, { revision: 0 }, { revision: '2' },
    { state: 'published' }, { state: null }, { busy: 'false' }, { hasError: undefined }, { nextAction: 'submit_now' },
    { submissionId: 'submission_fixture' }, { remote: { id: 0, pageUrl: 'https://civitai.com/articles/0', unpublished: true } },
    { remote: { id: 42, pageUrl: 'https://private.invalid/articles/42', unpublished: true } },
    { remote: { id: 42, pageUrl: 'https://civitai.com/articles/43', unpublished: true } },
    { remote: { id: 42, pageUrl: 'https://civitai.com/articles/42?key=private', unpublished: true } },
    { progress: { ...status().progress, imagesRequired: 101 } }, { progress: { ...status().progress, attachmentsRequired: 11 } },
    { progress: { ...status().progress, imagesUploaded: 1 } }, { progress: { ...status().progress, attachmentsUploaded: 1 } }]) {
    response = status(patch); await assert.rejects(find(tools, 'submission_read').execute({ draftId }), error => error.statusCode === 502);
  }
  for (const patch of [{ draftId: `studio_${'22222222-2222-4222-8222-222222222222'}` }, { revision: revision + 1 },
    { nonce: 'a'.repeat(47) }, { payloadDigest: 'b'.repeat(63) }, { kind: 'video' }, { publish: true }, { credentialBound: false },
    { imageCount: 1 }, { attachmentCount: 1 }, { contentLength: -1 }, { detailLength: '0' }, { title: 'x'.repeat(1201) }]) {
    response = review({ review: { ...review().review, ...patch } });
    await assert.rejects(find(tools, 'draft_review').execute(inputs.draft_review), error => error.statusCode === 502);
  }
  const image = { galleryId: 'gallery_fixture', name: 'fixture.png', size: 123, digest: payloadDigest,
    positiveLength: 1, negativeLength: 0, hideMeta: false, resourceVersionIds: [12], hasGenerationMetadata: false };
  for (const patch of [{ resourceVersionIds: [12, 12] }, { resourceVersionIds: [0] }, { digest: 'unknown' }, { hideMeta: undefined },
    { name: 'x'.repeat(1531) }, { size: 0 }, { size: 50 * 1048576 + 1 },
    { resourceVersionIds: Array.from({ length: 21 }, (_, index) => index + 1) }]) {
    response = review({ review: { ...review().review, imageCount: 1 }, images: [{ ...image, ...patch }] });
    await assert.rejects(find(tools, 'draft_review').execute(inputs.draft_review), error => error.statusCode === 502);
  }
  const attachment = { id: `attachment_${uuid}`, name: 'fixture.txt', mime: 'text/plain', size: 12, digest: payloadDigest };
  for (const patch of [{ name: 'x'.repeat(1531) }, { mime: 'x'.repeat(81) }, { size: 0 }, { size: 30 * 1048576 + 1 }]) {
    response = review({ review: { ...review().review, attachmentCount: 1 }, attachments: [{ ...attachment, ...patch }] });
    await assert.rejects(find(tools, 'draft_review').execute(inputs.draft_review), error => error.statusCode === 502);
  }
  response = review({ review: { ...review().review, imageCount: 101 }, images: Array.from({ length: 101 }, (_, index) => ({ ...image, galleryId: `gallery_${index}` })) });
  await assert.rejects(find(tools, 'draft_review').execute(inputs.draft_review), error => error.statusCode === 502);
  response = review({ review: { ...review().review, kind: 'images', imageCount: 21 }, images: Array.from({ length: 21 }, (_, index) => ({ ...image, galleryId: `gallery_${index}` })) });
  await assert.rejects(find(tools, 'draft_review').execute(inputs.draft_review), error => error.statusCode === 502);
});

test('maximum Studio article review retains every exact image, reference and attachment within the protocol byte budget', async () => {
  let response;
  const tools = createAwiwTools({ async request() { return response; } }, { allowStudioSubmit: true });
  for (const character of ['🎨', '"', '\\', '\u0001', '\ud800']) {
    const title = character.repeat(Math.floor(200 / character.length)), name = character.repeat(Math.floor(255 / character.length));
    const mime = character.repeat(Math.floor(80 / escapedBytes(character)));
    response = review({ review: { ...review().review, title, imageCount: 100, attachmentCount: 10, contentLength: 1048576,
      detailLength: 32768 }, images: Array.from({ length: 100 }, (_, index) => ({ galleryId: `gallery_${index}`, name,
      size: 50 * 1048576, digest: payloadDigest, positiveLength: 32768, negativeLength: 32768, hideMeta: false,
      resourceVersionIds: Array.from({ length: 20 }, (_, resource) => Number.MAX_SAFE_INTEGER - resource), hasGenerationMetadata: true })),
    attachments: Array.from({ length: 10 }, (_, index) => ({ id: `attachment_${String(index).padStart(8, '0')}-1111-4111-8111-111111111111`,
      name, mime, size: 1048576, digest: payloadDigest })) });
    const data = await find(tools, 'draft_review').execute(inputs.draft_review);
    assert.equal(data.images.length, 100); assert.equal(data.attachments.length, 10);
    assert.ok(data.images.every(image => image.resourceVersionIds.length === 20 && escapedBytes(image.name) <= 1530));
    assert.ok(escapedBytes(data.review.title) <= 1200);
    assert.ok(data.attachments.every(attachment => escapedBytes(attachment.name) <= 1530 && escapedBytes(attachment.mime) <= 80));
    const bytes = Buffer.byteLength(JSON.stringify({ data })); assert.ok(bytes <= 512000, `${bytes} bytes`);
  }
});

test('uncertain Studio remote replies retain sanitized failures and status recovery never renews a receipt or replays a write automatically', async t => {
  const calls = []; let statusCode = 409;
  const http = createAwiwHttpClient({ fetchImpl: async (url, options) => {
    calls.push({ url, method: options.method }); return Response.json({ error: privateValue, stack: privateValue, draft: { token: privateValue } }, { status: statusCode });
  } });
  t.after(() => http.close());
  const failingTools = createAwiwTools(http, { allowStudioSubmit: true });
  for (const code of [400, 401, 403, 404, 409, 413, 499, 500, 502, 504]) {
    statusCode = code;
    for (const name of writes) {
      const before = calls.length;
      await assert.rejects(find(failingTools, name).execute(inputs[name]), error => {
        assert.equal(error.statusCode, code); assert.equal(error.message.includes(privateValue), false); return true;
      });
      assert.equal(calls.length, before + 1, 'each explicit operation sends exactly one request');
    }
  }
  const recoveryCalls = [], tools = createAwiwTools({ async request(request) {
    recoveryCalls.push(request);
    if (request.path.endsWith('/submit')) throw Object.assign(new Error(privateValue), { statusCode: 504 });
    return status({ state: 'uncertain', nextAction: 'recover_identity', hasError: true, submissionId: uuid, submissionStartedAt: stamp });
  } }, { allowStudioSubmit: true });
  await assert.rejects(find(tools, 'draft_submit').execute(inputs.draft_submit));
  const recovered = await find(tools, 'submission_read').execute(inputs.submission_read);
  assert.equal(recovered.state, 'uncertain'); assert.equal(recovered.nextAction, 'recover_identity');
  assert.equal(recoveryCalls.length, 2); assert.ok(recoveryCalls[0].path.endsWith('/submit')); assert.ok(recoveryCalls[1].path.endsWith('/submission'));
  assert.deepEqual(recoveryCalls[0].body, { revision, nonce, payloadDigest });
});

test('Studio-submit CLI capability is explicit, independent and valueless', () => {
  assert.deepEqual(parseMcpArgs(['--allow-studio-submit']), { allowStudioSubmit: true });
  assert.deepEqual(parseMcpArgs(['--allow-studio-write', '--allow-studio-submit']), { allowStudioWrite: true, allowStudioSubmit: true });
  for (const args of [['--allow-studio-submit', 'true'], ['--allow-studio-submit', 'false'], ['--allow-studio-submit', '1'],
    ['--allow-studio-submit', '--allow-studio-submit'], ['--allow-studio-submit=true'], ['--allow-studio-submit=false'],
    ['--help', '--allow-studio-submit'], ['--allow-studio-submit', '--help'], ['allowStudioSubmit', 'true']]) assert.throws(() => parseMcpArgs(args));
  assert.match(MCP_HELP, /--allow-studio-submit/);
});
