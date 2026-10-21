import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID, randomBytes, createHash } from 'node:crypto';
import sharp from 'sharp';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { directorMcpPublicError, directorMcpPublicErrorCodes, DIRECTOR_MCP_ERROR_MAX_BYTES } from '../backend/director-mcp-errors.mjs';
import { createAwiwHttpClient } from '../mcp/awiw-http-client.mjs';
import { createAwiwMcpServer } from '../mcp/server.mjs';
import { createApp } from '../server.mjs';
import { createDirectorService } from '../backend/director.mjs';
import { createDirectorExternalCompiler } from '../backend/director-mcp-video-compiler.mjs';
import { directorStoryFingerprint } from '../backend/director-story.mjs';
import { ensureDevelopmentDirectory } from '../tools/development-paths.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import { DIRECTOR_FILM_REVIEW_PROFILE } from '../backend/director-mcp-film-policy.mjs';
import { createDirectorMcpGuidance, directorMcpRecipeRules } from '../backend/director-mcp-guidance.mjs';

const projectId = 'director_error_fixture', operationId = 'a1111111-0000-4000-8000-000000000001';
const requestId = 'a1111111-0000-4000-8000-000000000002', route = `/api/director/mcp/projects/${projectId}/judgments`;
const secret = 'PRIVATE_TOKEN C:\\Users\\private-owner\\key.txt https://private.invalid/secret <script>execute</script>';
const privatePattern = /PRIVATE_TOKEN|private-owner|private\.invalid|<script>|execute<\/script>/;
const body = { projectId, requestId, expectedRevision: 1, target: { kind: 'render', operationId }, basisFingerprint: 'a'.repeat(64),
  profileVersion: DIRECTOR_FILM_REVIEW_PROFILE, evidenceIds: [], consumption: { method: 'ordered-frames', parts: [] },
  items: [{ id: 'ending', result: 'pass', observed: 'A declared observation, not server-proven perception.' }] };
const capabilityActions = {
  'shot-identity': 'correct-shot-identity', 'noncut-connection': 'review-shot-connection', 'output-format': 'choose-video-output-format',
  'unsupported-mode': 'choose-supported-input-mode', 'guide-conflict': 'reconcile-guide-input', 'reference-list-conflict': 'reconcile-reference-list',
  'multiple-start-references': 'select-one-start-reference', 'text-mode-has-image-inputs': 'reconcile-text-image-inputs',
};

// Exercise the real compiler guard, not a handcrafted public error code. All
// source, model preparation and native submission ports stay unreachable.
async function compilerUnsupportedError(reason) {
  const story = { id: 'story-one', script: 'A quiet room.', characters: [], locations: [], beats: [] };
  const shot = { id: 'shot-one', connection: 'cut', duration: 2, referenceIds: [] };
  const work = { id: projectId, revision: 1, environmentId: 'env-one', recipeId: 'test-video', videoSettings: {}, references: [],
    authoring: { mode: 'external-mcp', genre: 'film', requirements: [], referenceReceipts: [] }, story,
    plan: { storyId: story.id, storyFingerprint: directorStoryFingerprint(story), shots: [shot] } };
  const settings = {};
  if (reason === 'shot-identity') shot.id = 's'.repeat(129);
  if (reason === 'noncut-connection') shot.connection = 'continue';
  if (reason === 'output-format') settings.output = { format: 'webp' };
  if (reason === 'unsupported-mode') settings.mode = 'reference';
  if (reason === 'guide-conflict') Object.assign(settings, { mode: 'image', guideSourceId: 'saved-guide' });
  if (reason === 'reference-list-conflict') Object.assign(settings, { mode: 'text', referenceSourceIds: ['source-one'] });
  if (['multiple-start-references', 'text-mode-has-image-inputs'].includes(reason)) {
    work.references = [{ id: 'ref-one', sourceId: 'source-one' }, { id: 'ref-two', sourceId: 'source-two' }];
    shot.referenceIds = reason === 'multiple-start-references' ? ['ref-one', 'ref-two'] : ['ref-one'];
    settings.mode = reason === 'multiple-start-references' ? 'image' : 'text';
  }
  const recipe = { id: work.recipeId, available: true, modes: ['text', 'image'],
      defaults: { width: 640, height: 384, fps: 24, frames: 49, steps: 4, cfg: 1, seed: 1, models: { primary: 'fixture-only' }, output: { format: 'mp4' } },
      limits: { frames: { min: 1, max: 241, step: 8, offset: 1 } } };
  const guidance = await createDirectorMcpGuidance().read();
  work.authoring.appliedGuidance = { guidanceVersion: guidance.appliedGuidance.guidanceVersion,
    topics: guidance.topics.filter(item => ['planning', 'recipe-rules'].includes(item.topic)).map(({ topic, contentDigest }) => ({ topic, contentDigest })), recipeRules: directorMcpRecipeRules(recipe) };
  const compiler = createDirectorExternalCompiler({ getEnvironment: async id => ({ id }),
    videoCatalog: async () => ({ recipes: [recipe] }),
    videoPreflight() { assert.fail('Unsupported inputs must not reach native preparation.'); },
    readSourceImage() { assert.fail('Unsupported inputs must not consume source bytes.'); } });
  try { await compiler(work, { shotId: shot.id, executionInput: { prompt: 'A quiet room.', settings } }); }
  catch (error) { assert.equal(error.capabilityReason, reason); return Object.assign(error, { message: secret, reason: secret, recovery: secret, providerMessage: secret }); }
  assert.fail('The actual compiler must reject this unsupported capability.');
}

test('Director error projection retains only typed targets and statically authored correction information', () => {
  const input = { code: 'director_film_review_evidence_missing', message: secret, recovery: secret, retryable: true, token: secret,
    currentRevision: 12, expectedRevision: 11, operationId, projectId, path: secret,
    missingItems: ['intended-action', 'requirement:visible-ending', secret],
    missingTargets: [{ kind: 'placement', placementId: 'p0', path: secret }, { kind: '__proto__', operationId }, { kind: 'render', operationId }] };
  const result = directorMcpPublicError(input, { path: route, status: 409 });
  assert.equal(result.code, input.code); assert.equal(result.retryable, false); assert.equal(result.recoveryAction, 'read-current-evidence');
  assert.equal(result.currentRevision, 12); assert.equal(result.expectedRevision, 11); assert.equal(result.operationId, operationId);
  assert.deepEqual(result.missingItems, ['intended-action', 'requirement:visible-ending']); assert.equal(result.missingItemCount, 3);
  assert.deepEqual(result.missingTargets, [{ kind: 'placement', placementId: 'p0' }, { kind: 'render', operationId }]);
  assert.equal(result.detailsTruncated, true); assert.doesNotMatch(JSON.stringify(result), privatePattern);
  for (const path of ['/api/comfy/secret', '/api/director/projects/one', '/api/director/mcp-evil/projects', '/api/director/mcp/%66ixture'])
    assert.equal(directorMcpPublicError(input, { path, status: 409 }), undefined);
  for (const code of ['__proto__', 'constructor', 'director_unknown_unclassified', secret, undefined])
    assert.equal(directorMcpPublicError({ code }, { path: route, status: 409 }), undefined);
  const getter = { code: input.code }; Object.defineProperty(getter, 'missingItems', { get() { throw Error('Do not execute error getters.'); } });
  assert.equal(directorMcpPublicError(getter, { path: route, status: 409 }).code, input.code);
});

test('large error lists disclose truncation and totals instead of silently claiming complete diagnostics', () => {
  const error = { code: 'director_film_delivery_review_required', currentRevision: Number.MAX_SAFE_INTEGER + 1,
    missingItems: Array.from({ length: 80 }, (_, index) => 'requirement:' + index),
    missingTargets: Array.from({ length: 192 }, (_, index) => ({ kind: 'boundary', renderOperationId: operationId,
      leftPlacementId: 'p' + index, rightPlacementId: 'p' + (index + 1) })) };
  const result = directorMcpPublicError(error, { path: route, status: 409 });
  assert.equal(result.currentRevision, undefined); assert.equal(result.missingItems.length, 32); assert.equal(result.missingItemCount, 80);
  assert.equal(result.missingTargets.length, 16); assert.equal(result.missingTargetCount, 192); assert.equal(result.detailsTruncated, true);
  assert.ok(Buffer.byteLength(JSON.stringify(result)) < DIRECTOR_MCP_ERROR_MAX_BYTES);
});

test('real compiler reasons select only allowlisted static recovery, including exact plan selection without deleting retained references', async t => {
  for (const [reason, action] of Object.entries(capabilityActions)) await t.test(reason, async () => {
    const error = await compilerUnsupportedError(reason), projected = directorMcpPublicError(error, { path: route, status: 409 });
    assert.equal(projected.code, 'director_external_unsupported_capability'); assert.equal(projected.capabilityReason, reason);
    assert.equal(projected.recoveryAction, action); assert.equal(projected.retryable, false);
    assert.doesNotMatch(JSON.stringify(projected), privatePattern);
    assert.deepEqual(directorMcpPublicError(projected, { path: route, status: 409 }), projected, 'HTTP/client/MCP projection can repeat without losing the safe reason.');
    if (reason === 'multiple-start-references') {
      assert.match(projected.recovery, /plan_save.*complete current plan.*only that shot.referenceIds/);
      assert.match(projected.recovery, /Preserve every other shot and plan field, all work references/);
      assert.match(projected.recovery, /explicit sourceId must match.*sourceId alone does not override/);
      assert.match(projected.recovery, /Do not recreate the work, delete old references, change only a todo/);
    }
  });
  for (const reason of [secret, '__proto__', 'constructor', 'unknown-reason', undefined, { toString() { throw Error('Do not coerce.'); } }]) {
    const projected = directorMcpPublicError({ code: 'director_external_unsupported_capability', capabilityReason: reason }, { path: route, status: 409 });
    assert.equal(projected.capabilityReason, undefined); assert.equal(projected.recoveryAction, 'read-capabilities');
    assert.doesNotMatch(JSON.stringify(projected), privatePattern);
  }
  const accessor = { code: 'director_external_unsupported_capability' };
  Object.defineProperty(accessor, 'capabilityReason', { get() { assert.fail('Do not evaluate an error property getter.'); } });
  assert.equal(directorMcpPublicError(accessor, { path: route, status: 409 }).recoveryAction, 'read-capabilities');
  assert.equal(directorMcpPublicError({ code: 'director_film_source_changed', capabilityReason: 'multiple-start-references' }, { path: route, status: 409 }).capabilityReason, undefined);
});

test('all currently named external Film owner errors have an explicit static public classification', async () => {
  const folder = new URL('../backend/', import.meta.url), names = (await fs.readdir(folder)).filter(name => /^director-mcp.*\.mjs$/.test(name) && name !== 'director-mcp-errors.mjs');
  const sources = await Promise.all(names.map(name => fs.readFile(new URL(name, folder), 'utf8'))), tables = new Set(), codes = new Set();
  for (const source of sources) {
    for (const match of source.matchAll(/CREATE TABLE(?: IF NOT EXISTS)?\s+(director_[a-z0-9_]+)/g)) tables.add(match[1]);
    for (const match of source.matchAll(/['"](director_[a-z0-9_]+)['"]/g)) codes.add(match[1]);
  }
  const legacyValidation = new Set(['director_mcp_input_invalid', 'director_mcp_camera_invalid', 'director_mcp_ending_prompt_english_required']);
  const classified = new Set(directorMcpPublicErrorCodes());
  assert.deepEqual([...codes].filter(code => !tables.has(code) && !legacyValidation.has(code) && !classified.has(code)), [], 'Classify new owner codes explicitly; never forward arbitrary Director-looking strings.');
});

test('loopback decoding rejects oversized, malformed, unrelated and unknown errors without reflecting private text', async () => {
  for (const variant of ['unknown', 'unrelated', 'oversized', 'malformed', 'truncated-stream', 'html']) {
    const payload = { error: { code: variant === 'unknown' ? 'director_unclassified' : 'director_film_source_changed', message: secret, currentRevision: 5 } };
    const client = createAwiwHttpClient({ fetchImpl: async () => {
      if (variant === 'truncated-stream') return new Response(new ReadableStream({ start(controller) {
        controller.enqueue(new TextEncoder().encode(JSON.stringify(payload))); controller.error(Error(secret));
      } }), { status: 409, headers: { 'content-type': 'application/json' } });
      return new Response(variant === 'oversized' ? JSON.stringify({ ...payload, padding: 'x'.repeat(DIRECTOR_MCP_ERROR_MAX_BYTES) })
        : variant === 'malformed' ? '{' + secret : JSON.stringify(payload), { status: 409,
        headers: { 'content-type': variant === 'html' ? 'text/html' : 'application/json' } });
    } });
    try { await assert.rejects(client.request({ method: 'POST', path: variant === 'unrelated' ? '/api/comfy/secret' : route, body: {} }), error => {
      assert.equal(error.statusCode, 409); assert.equal(error.director, undefined); assert.doesNotMatch(JSON.stringify(error) + error.message, privatePattern); return true;
    }); } finally { await client.close(); }
  }
});

for (const toolPresentation of ['direct', 'gateway']) test(`${toolPresentation} MCP preserves current evidence, revision, limit and unknown recovery without raw messages`, async t => {
  let value;
  const http = createAwiwHttpClient({ fetchImpl: async () => Response.json({ error: { message: secret, path: secret, ...value } }, { status: 409 }) });
  const server = createAwiwMcpServer({ http, profile: 'partner', capabilities: ['app-use'], toolPresentation });
  const client = new Client({ name: 'director-error-fixture', version: '1' }), [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b); await client.connect(a); t.after(async () => { await client.close(); await server.close(); await http.close(); });
  for (const error of [
    { code: 'director_film_review_evidence_missing', missingItems: ['intended-action'] },
    { code: 'director_film_delivery_review_required', missingTargets: [{ kind: 'render', operationId }, { kind: 'boundary', renderOperationId: operationId, leftPlacementId: 'p0', rightPlacementId: 'p1' }] },
    { code: 'director_revision_conflict', currentRevision: 12 },
    { code: 'director_external_operation_unknown', operationId },
    { code: 'director_film_source_changed', projectId },
    { code: 'director_external_reference_receipt_missing', projectId },
    { code: 'director_external_limit_reached' },
  ]) {
    value = error;
    const result = await client.callTool(toolPresentation === 'direct' ? { name: 'awiw_app_director_review_save', arguments: body }
      : { name: 'awiw_app_action', arguments: { toolName: 'awiw_app_director_review_save', argumentsJson: JSON.stringify(body) } });
    assert.equal(result.isError, true); assert.equal(result.structuredContent.error.code, error.code); assert.equal(result.structuredContent.error.status, 409);
    const projected = directorMcpPublicError(error, { path: route, status: 409 });
    assert.deepEqual(result.structuredContent.error, { ...projected, status: 409 });
    assert.doesNotMatch(JSON.stringify(result), privatePattern);
    if (error.code === 'director_film_source_changed') assert.match(result.structuredContent.error.recovery, /candidate_source_get.*opaque media-owner sourceRevision/);
    if (error.code === 'director_external_operation_unknown') assert.match(result.structuredContent.error.recovery, /do not resubmit unknown/);
    if (error.code === 'director_external_reference_receipt_missing') {
      assert.equal(result.structuredContent.error.recoveryAction, 'bind-current-work-reference');
      assert.match(result.structuredContent.error.recovery, /cache alone is not a work reference receipt/);
      assert.match(result.structuredContent.error.recovery, /describe awiw_app_director_references_add.*Only if advertised/);
      assert.match(result.structuredContent.error.recovery, /If unavailable, stop as unsupported/);
      assert.doesNotMatch(result.structuredContent.error.recovery, /references_save/);
    }
  }
});

test('only an exact native evidence GET raises the default wire budget and forwards real media above one megabyte', async t => {
  const image = await sharp(randomBytes(1024 * 512 * 3), { raw: { width: 1024, height: 512, channels: 3 } }).png().toBuffer();
  assert.ok(image.length > 1_000_000 && image.length < 2_500_000);
  const wav = Buffer.alloc(44 + 30 * 16000 * 2); wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(16000, 24);
  wav.writeUInt32LE(32000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(wav.length - 44, 40);
  const exact = `/api/director/mcp/projects/${projectId}/evidence/${operationId}/parts/0`;
  let value;
  const http = createAwiwHttpClient({ fetchImpl: async () => Response.json(value) });
  const server = createAwiwMcpServer({ http, profile: 'partner', capabilities: ['app-use'], toolPresentation: 'gateway' });
  const client = new Client({ name: 'large-native-evidence-fixture', version: '1' }), [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b); await client.connect(a); t.after(async () => { await client.close(); await server.close(); await http.close(); });
  for (const [bytes, type, mimeType] of [[image, 'image', 'image/png'], [wav, 'audio', 'audio/wav']]) {
    const mediaDigest = createHash('sha256').update(bytes).digest('hex');
    value = { evidenceId: operationId, basisFingerprint: 'a'.repeat(64), part: { index: 0, mediaDigest, bytes: bytes.length, mimeType },
      issued: { mediaDigest, status: 'issued-not-perception' }, content: [{ type, mimeType, data: bytes.toString('base64') }] };
    assert.ok(Buffer.byteLength(JSON.stringify(value)) > 1_000_000);
    const result = await client.callTool({ name: 'awiw_app_read', arguments: { toolName: 'awiw_app_director_evidence_part_get',
      argumentsJson: JSON.stringify({ projectId, evidenceId: operationId, partIndex: 0 }) } });
    assert.notEqual(result.isError, true, JSON.stringify(result.structuredContent)); assert.equal(result.content[1].type, type);
    assert.equal(createHash('sha256').update(Buffer.from(result.content[1].data, 'base64')).digest('hex'), mediaDigest);
    assert.ok(!JSON.stringify(result.structuredContent).includes(value.content[0].data));
    for (const request of [{ path: exact.replace('/parts/0', '') }, { path: exact + '/extra' }, { path: exact.replace('/parts/0', '/parts/00') },
      { method: 'POST', path: exact, body: {} }, { path: '/api/comfy/unrelated' }])
      await assert.rejects(http.request(request), error => error.statusCode === 502 && /byte limit/.test(error.message));
  }
  value = { padding: 'x'.repeat(4_000_001) };
  await assert.rejects(http.request({ path: exact }), error => error.statusCode === 502 && /byte limit/.test(error.message));
});

test('the real HTTP catch preserves revision conflicts and missing work-reference recovery through direct and gateway MCP', async t => {
  const parent = await ensureDevelopmentDirectory(undefined, 'runs', 'director-mcp-b-audit-2026-10-22', 'error-tests');
  const directory = await fs.mkdtemp(path.join(parent, 'fixture-'));
  let receiptMissingPath; let rejectedGenerations = 0;
  const app = await createApp({ dataDir: directory, appRoot: path.join(directory, 'product'),
    serviceFactories: { async director(options) {
      const owner = await createDirectorService(options), originalHandle = owner.handle;
      return { ...owner, async handle(input) {
        if (input.method === 'POST' && input.path === receiptMissingPath) {
          rejectedGenerations++; throw Object.assign(Error(secret), { statusCode: 409, code: 'director_external_reference_receipt_missing' });
        }
        return originalHandle(input);
      } };
    } },
    civitaiOptions: { fetchImpl() { throw Error('This fixture stays offline.'); } } });
  await listenForFetch(app.server); const origin = 'http://127.0.0.1:' + app.server.address().port;
  t.after(async () => { await app.close(); const relative = path.relative(parent, directory); assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative)); await fs.rm(directory, { recursive: true, force: true }); });
  const post = (path, body) => fetch(origin + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-awiw-request': '1' }, body: JSON.stringify(body) });
  const created = await post('/api/director/mcp/projects', { requestId: randomUUID(), genre: 'film', inputMode: 'blank', originalRequest: 'Local error projection fixture.' });
  assert.equal(created.status, 201); const project = (await created.json()).project;
  const response = await post(`/api/director/mcp/projects/${project.id}/renders`, { requestId: randomUUID(), expectedRevision: 999, options: { format: 'mp4' } });
  assert.equal(response.status, 409); const result = await response.json();
  assert.equal(result.error.code, 'director_revision_conflict'); assert.equal(result.error.currentRevision, project.revision);
  assert.equal(result.error.recoveryAction, 'read-current-work'); assert.doesNotMatch(JSON.stringify(result), privatePattern);
  receiptMissingPath = `/api/director/mcp/projects/${project.id}/generate-shot`;
  for (const toolPresentation of ['direct', 'gateway']) {
    const http = createAwiwHttpClient({ url: origin });
    const server = createAwiwMcpServer({ http, profile: 'partner', capabilities: ['app-use'], toolPresentation });
    const client = new Client({ name: 'real-http-reference-recovery-fixture', version: '1' }), [a, b] = InMemoryTransport.createLinkedPair();
    await server.connect(b); await client.connect(a);
    try {
      const args = { projectId: project.id, requestId: randomUUID(), expectedRevision: project.revision, shotId: 'one', candidateId: 'candidate-one',
        purpose: 'Inspect the missing pin without generating.', todoId: 'todo-one', expectedPolicyVersion: 1,
        executionInput: { prompt: 'Light enters the room.', settings: { mode: 'image', sourceId: 'prepared-but-unbound' } } };
      const result = await client.callTool(toolPresentation === 'direct' ? { name: 'awiw_app_director_shot_generate', arguments: args }
        : { name: 'awiw_app_action', arguments: { toolName: 'awiw_app_director_shot_generate', argumentsJson: JSON.stringify(args) } });
      assert.equal(result.isError, true); assert.equal(result.structuredContent.error.status, 409);
      assert.equal(result.structuredContent.error.code, 'director_external_reference_receipt_missing');
      assert.equal(result.structuredContent.error.retryable, false);
      assert.match(result.structuredContent.error.recovery, /awiw_app_director_references_add.*Only if advertised/);
      assert.match(result.structuredContent.error.recovery, /If unavailable, stop as unsupported/);
      assert.doesNotMatch(JSON.stringify(result), privatePattern);
    } finally { await client.close(); await server.close(); await http.close(); }
  }
  assert.equal(rejectedGenerations, 2, 'The actual HTTP owner boundary was reached once per admitted MCP fixture, without a native generation.');
  const unchanged = await (await fetch(origin + `/api/director/mcp/projects/${project.id}`)).json(); assert.equal(unchanged.project.revision, project.revision);
});

test('actual compiler capability rejection survives the real HTTP catch and direct/gateway MCP with precise safe recovery', async t => {
  const parent = await ensureDevelopmentDirectory(undefined, 'runs', 'director-mcp-b-audit-2026-10-22', 'error-tests');
  const directory = await fs.mkdtemp(path.join(parent, 'capability-fixture-'));
  let reason, rejected = 0;
  const app = await createApp({ dataDir: directory, appRoot: path.join(directory, 'product'),
    serviceFactories: { async director(options) {
      const owner = await createDirectorService(options), originalHandle = owner.handle;
      return { ...owner, async handle(input) {
        if (input.method === 'POST' && input.path === `/api/director/mcp/projects/${projectId}/generate-shot`) {
          rejected++; throw await compilerUnsupportedError(reason);
        }
        return originalHandle(input);
      } };
    } }, civitaiOptions: { fetchImpl() { throw Error('This fixture stays offline.'); } } });
  await listenForFetch(app.server); const origin = 'http://127.0.0.1:' + app.server.address().port;
  t.after(async () => { await app.close(); const relative = path.relative(parent, directory); assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative)); await fs.rm(directory, { recursive: true, force: true }); });
  for (const toolPresentation of ['direct', 'gateway']) {
    const http = createAwiwHttpClient({ url: origin }), server = createAwiwMcpServer({ http, profile: 'partner', capabilities: ['app-use'], toolPresentation });
    const client = new Client({ name: 'real-compiler-capability-fixture', version: '1' }), [a, b] = InMemoryTransport.createLinkedPair();
    await server.connect(b); await client.connect(a);
    try {
      for (const [capabilityReason, recoveryAction] of Object.entries(capabilityActions)) {
        reason = capabilityReason;
        const args = { projectId, requestId: randomUUID(), expectedRevision: 1, shotId: 'shot-one', candidateId: 'candidate-one',
          purpose: 'Inspect compiler recovery without native generation.', todoId: 'todo-one', expectedPolicyVersion: 1,
          executionInput: { prompt: 'A quiet room.' } };
        const result = await client.callTool(toolPresentation === 'direct' ? { name: 'awiw_app_director_shot_generate', arguments: args }
          : { name: 'awiw_app_action', arguments: { toolName: 'awiw_app_director_shot_generate', argumentsJson: JSON.stringify(args) } });
        assert.equal(result.isError, true); assert.equal(result.structuredContent.error.status, 409);
        assert.equal(result.structuredContent.error.code, 'director_external_unsupported_capability');
        assert.equal(result.structuredContent.error.capabilityReason, capabilityReason);
        assert.equal(result.structuredContent.error.recoveryAction, recoveryAction); assert.equal(result.structuredContent.error.retryable, false);
        assert.doesNotMatch(JSON.stringify(result), privatePattern);
        if (capabilityReason === 'multiple-start-references') assert.match(result.structuredContent.error.recovery, /plan_save.*complete current plan/);
      }
    } finally { await client.close(); await server.close(); await http.close(); }
  }
  assert.equal(rejected, Object.keys(capabilityActions).length * 2, 'Each real compiler error crosses the actual HTTP owner catch once per MCP presentation.');
});
