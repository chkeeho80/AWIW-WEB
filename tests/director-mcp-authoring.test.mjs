import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { toJSONSchema } from 'zod/v4';
import { createDirectorService } from '../backend/director.mjs';
import { directorMcpCapabilities, directorMcpStorySchema, directorMcpCameraSchema, directorMcpPlanSaveSchema, parseDirectorMcp } from '../backend/director-mcp-authoring.mjs';

const deferred = () => { let resolve; const promise = new Promise(yes => { resolve = yes; }); return { promise, resolve }; };
const blank = () => ({ requestId: randomUUID(), genre: 'film', inputMode: 'blank', originalRequest: '  새벽의 창문 Ω\n원문을 그대로 보존해 주세요.\r\n', targetSeconds: 8, language: 'Korean' });
const story = () => ({ title: '창문의 빛', synopsis: '소녀가 창문을 연다.', bible: '한 소녀와 방 하나.', script: '  소녀가 창문을 열고 햇빛을 맞는다.\n', endingPrompt: 'The girl stands in the open window sunlight.',
  characters: [{ id: 'lead', name: '소녀', appearance: 'A girl in a blue shirt.' }],
  locations: [{ id: 'room', name: '방', description: 'A room with one window.' }],
  beats: [{ id: 'open', title: '창문', description: '소녀가 창문을 연다.', cause: '아침이 된다.', result: '햇빛이 들어온다.', weight: 1, characterIds: ['lead'], locationId: 'room' }] });
const plan = () => ({ title: '창문', shots: [{ id: 'shot_one', title: '창문을 열다', description: '소녀가 창문을 연다.', prompt: 'A girl opens a window and stands in the sunlight.', duration: 8, connection: 'cut',
  beatId: 'open', characterIds: ['lead'], locationId: 'room', startState: 'The window is closed.', action: 'The girl opens the window.', endState: 'Sunlight falls through the open window.', dialogue: [], sound: { ambience: 'Quiet morning.', effects: '', music: '' } }] });
const sourceBytes = Buffer.from('owned fixture image bytes');
const sourceImage = (id = 'source_one', buffer = sourceBytes) => ({ id, kind: 'source', width: 10, height: 20, size: buffer.length, digest: createHash('sha256').update(buffer).digest('hex'), buffer });
const reference = () => ({ id: 'ref_one', sourceId: 'source_one', label: '시각 자료', role: 'character', description: 'A girl in a blue shirt.' });
const referenced = () => ({ ...blank(), inputMode: 'reference', environmentId: 'env_one', references: [reference()], requirements: [{ id: 'keep_lead', text: 'Keep this subject.', kind: 'required', sourceIds: ['ref_one'] }] });

async function fixture(t, options = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-director-external-'));
  const calls = [], unavailable = kind => () => { calls.push(kind); throw new Error('The external authoring slice must never call local inference or execution.'); };
  let service; const databaseHandles = [];
  const settings = { dataDir: directory, runtime: { generate: unavailable('generate'), status: unavailable('runtime-status') }, modelState: unavailable('model-state'),
    execution: { snapshot: unavailable('snapshot'), ensure: unavailable('ensure'), generate: unavailable('video-generate'), export: unavailable('export') },
    production: { start: unavailable('production'), catalog: unavailable('production-catalog') }, ...options };
  const open = async () => { service = await createDirectorService(settings); return service; };
  await open();
  t.after(async () => { for (const handle of databaseHandles) handle.close(); await service?.close(); const child = relative(tmpdir(), directory); assert.ok(child && !child.startsWith('..') && !isAbsolute(child)); await rm(directory, { recursive: true, force: true }); });
  return { get service() { return service; }, get authoring() { return service.mcpAuthoring; }, calls, directory, database: join(directory, 'director', 'director.sqlite3'),
    openDatabase() { const handle = new DatabaseSync(join(directory, 'director', 'director.sqlite3')); databaseHandles.push(handle); return handle; },
    async restart() { await service.close(); await open(); } };
}

test('external blank authoring saves the original request, typed story and plan without a local model, and resumes after restart', async t => {
  const f = await fixture(t), input = blank(), created = await f.authoring.create(input), id = created.project.id;
  assert.equal(created.project.authoring.originalRequest, input.originalRequest);
  assert.equal(created.project.idea, input.originalRequest);
  assert.equal(created.project.authoring.mode, 'external-mcp');
  assert.equal(created.project.authoring.state, 'awaiting-ai');
  assert.equal(created.project.revision, 1);
  const authored = { requestId: randomUUID(), expectedRevision: 1, story: story(), plan: plan() };
  const result = await f.authoring.save(id, authored);
  assert.equal(result.project.revision, 2);
  assert.equal(result.project.plan.storyId, result.project.story.id);
  assert.equal(result.project.plan.storyFingerprint, result.project.story.fingerprint);
  assert.equal(result.project.story.script, authored.story.script.trim(), 'The established domain normalizer still owns its stored format.');
  assert.deepEqual(f.authoring.request(authored.requestId, { includeInput: true }).authoredInput, authored, 'The exact authored input is preserved separately from normalized content.');
  assert.equal(result.project.plan.review, undefined);
  assert.equal(result.project.planSemanticReview, undefined);
  assert.equal(result.project.capabilities.generation, false);
  assert.equal(result.project.capabilities.completed, false);
  const before = f.authoring.get(id);
  await f.restart();
  assert.deepEqual(f.authoring.get(id), before);
  assert.deepEqual((await f.service.read(id)).authoring, before.project.authoring);
  const resume = f.authoring.resume(id, 1);
  assert.equal(resume.currentRevision, 2); assert.equal(resume.fullRefreshRequired, true); assert.equal(resume.changeHistoryComplete, false);
  assert.deepEqual(resume.operations, []); assert.equal(f.authoring.resume(id, 2).fullRefreshRequired, false);
  assert.equal(f.authoring.request(authored.requestId).authoredInput, undefined);
  assert.equal(f.authoring.list().total, 1);
  assert.deepEqual(f.calls, []);
});

test('identical request replay precedes revision conflicts and different intent cannot reuse an accepted ID', async t => {
  const f = await fixture(t), initial = blank(), created = await f.authoring.create(initial), id = created.project.id;
  const first = { requestId: randomUUID(), expectedRevision: 1, story: story() };
  const saved = await f.authoring.save(id, first);
  const second = { requestId: randomUUID(), expectedRevision: 2, plan: plan() };
  await f.authoring.save(id, second);
  const replay = await f.authoring.save(id, { story: first.story, expectedRevision: 1, requestId: first.requestId });
  assert.equal(replay.reused, true); assert.deepEqual(replay.receipt, saved.receipt); assert.equal(replay.project.revision, 3);
  assert.equal((await f.authoring.create(initial)).project.id, id);
  assert.equal(f.authoring.get(id).project.revision, 3);
  await assert.rejects(f.authoring.save(id, { ...first, story: { ...first.story, title: '다른 이야기' } }), error => error.statusCode === 409);
  await assert.rejects(f.authoring.create({ ...initial, originalRequest: initial.originalRequest + ' ' }), error => error.statusCode === 409);
  await assert.rejects(f.authoring.save(id, { ...second, requestId: randomUUID(), expectedRevision: 1 }), error => error.statusCode === 409);
  assert.equal(f.authoring.get(id).project.revision, 3);
  assert.deepEqual(f.calls, []);
});

test('two callers waiting for the same owned reference return the first durable create without duplicate works', async t => {
  const ready = deferred(), release = deferred(); let reads = 0;
  const f = await fixture(t, { async readSourceImage(environment, id) { assert.equal(environment, 'env_one'); assert.equal(id, 'source_one'); if (++reads === 2) ready.resolve(); await release.promise; return sourceImage(); } });
  const input = referenced(), first = f.authoring.create(input), second = f.authoring.create(structuredClone(input));
  await ready.promise; input.originalRequest = 'Mutated after admission'; input.references[0].label = 'Changed by the caller'; release.resolve();
  const [a, b] = await Promise.all([first, second]);
  assert.equal(a.project.id, b.project.id); assert.equal(a.receipt.requestId, b.receipt.requestId);
  assert.deepEqual([a.reused, b.reused].sort(), [false, true]); assert.equal(f.authoring.list().total, 1);
  assert.notEqual(a.project.authoring.originalRequest, input.originalRequest);
  assert.equal(a.project.references[0].label, '시각 자료');
  assert.equal(a.project.authoring.referenceReceipts[0].revision, sourceImage().digest);
  assert.equal(f.authoring.request(a.receipt.requestId, { includeInput: true }).authoredInput.references[0].label, '시각 자료');
});

test('different request IDs racing at one revision commit one authored change and preserve the losing input', async t => {
  let hold = false, reads = 0; const ready = deferred(), release = deferred();
  const f = await fixture(t, { async readSourceImage() { if (hold) { if (++reads === 2) ready.resolve(); await release.promise; } return sourceImage(); } });
  const created = await f.authoring.create(referenced()), id = created.project.id;
  hold = true;
  const one = { requestId: randomUUID(), expectedRevision: 1, story: story() }, two = { requestId: randomUUID(), expectedRevision: 1, story: { ...story(), title: '두 번째 이야기' } };
  const first = f.authoring.save(id, one), second = f.authoring.save(id, two); await ready.promise; release.resolve();
  const results = await Promise.allSettled([first, second]);
  assert.equal(results.filter(row => row.status === 'fulfilled').length, 1);
  assert.equal(results.find(row => row.status === 'rejected').reason.statusCode, 409);
  assert.equal(f.authoring.get(id).project.revision, 2);
  const winner = results[0].status === 'fulfilled' ? one : two, loser = winner === one ? two : one;
  assert.equal(f.authoring.request(winner.requestId).receipt.appliedRevision, 2);
  assert.throws(() => f.authoring.request(loser.requestId), error => error.statusCode === 404);
  assert.equal(loser.expectedRevision, 1);
});

test('a receipt failure rolls back its project write and the same ID can create exactly one work after recovery', async t => {
  const f = await fixture(t), input = blank(), db = f.openDatabase();
  db.exec("CREATE TRIGGER reject_authoring_receipt BEFORE INSERT ON director_authoring_requests BEGIN SELECT RAISE(ABORT, 'fixture-receipt-failed'); END;");
  await assert.rejects(f.authoring.create(input), /fixture-receipt-failed/);
  assert.equal(db.prepare('SELECT count(*) AS count FROM director_projects').get().count, 0);
  assert.equal(db.prepare('SELECT count(*) AS count FROM director_authoring_requests').get().count, 0);
  assert.equal(f.authoring.list().total, 0);
  db.exec('DROP TRIGGER reject_authoring_receipt');
  const created = await f.authoring.create(input); assert.equal(created.project.revision, 1); assert.equal(created.reused, false);
  assert.equal((await f.authoring.create(input)).project.id, created.project.id);
  assert.equal(db.prepare('SELECT count(*) AS count FROM director_projects').get().count, 1);
  const before = f.authoring.get(created.project.id);
  db.exec("CREATE TRIGGER reject_authoring_receipt BEFORE INSERT ON director_authoring_requests BEGIN SELECT RAISE(ABORT, 'fixture-receipt-failed'); END;");
  await assert.rejects(f.authoring.save(created.project.id, { requestId: randomUUID(), expectedRevision: 1, story: story() }), /fixture-receipt-failed/);
  assert.deepEqual(f.authoring.get(created.project.id), before);
  assert.equal(db.prepare('SELECT count(*) AS count FROM director_authoring_requests').get().count, 1);
});

test('external request recovery can inspect a deleted work without restoring or creating another project', async t => {
  const f = await fixture(t), input = blank(), created = await f.authoring.create(input), id = created.project.id;
  const deleted = await f.service.delete(id, { revision: created.project.revision });
  const result = await f.authoring.create(input);
  assert.equal(result.reused, true); assert.equal(result.project.id, id); assert.equal(result.project.deletedAt, deleted.deletedAt);
  assert.equal(f.authoring.request(input.requestId).project.deletedAt, deleted.deletedAt);
  assert.equal(f.authoring.list().total, 0); assert.equal(f.authoring.list({ includeDeleted: true }).total, 1);
  assert.throws(() => f.authoring.get(id), error => error.code === 'director_project_deleted');
  await f.restart(); assert.equal(f.authoring.request(input.requestId).project.deletedAt, deleted.deletedAt);
});

test('server-only receipts and unknown authoring fields cannot be smuggled into nested story or plan objects', async t => {
  const f = await fixture(t), created = await f.authoring.create(blank()), id = created.project.id;
  const base = { requestId: randomUUID(), expectedRevision: 1, story: story(), plan: plan() };
  const cases = [
    { ...base, requirements: [] }, { ...base, completed: true }, { ...base, story: { ...story(), generatedSource: { version: 1 } } },
    { ...base, story: { ...story(), directionReview: { passed: true } } }, { ...base, plan: { ...plan(), review: { status: 'passed' } } },
    { ...base, plan: { ...plan(), progressReview: { passed: true } } }, { ...base, plan: { ...plan(), simplePlan: { version: 'source-scenes-v1' } } },
    { ...base, plan: { ...plan(), shots: [{ ...plan().shots[0], timelineProvenance: { passed: true } }] } },
    { ...base, plan: { ...plan(), shots: [{ ...plan().shots[0], camera: { qualityReview: { passed: true } } }] } },
  ];
  for (const input of cases) await assert.rejects(f.authoring.save(id, input), error => error.statusCode === 400);
  assert.equal(f.authoring.get(id).project.revision, 1); assert.equal(f.authoring.get(id).project.story, null);
});

test('story-bound membership and verified image source ownership are validated before saving a plan', async t => {
  const f = await fixture(t, { readSourceImage: async () => sourceImage() }), created = await f.authoring.create(referenced()), id = created.project.id;
  await f.authoring.save(id, { requestId: randomUUID(), expectedRevision: 1, story: story() });
  const base = { expectedRevision: 2, plan: plan() };
  for (const patch of [{ beatId: 'not_in_story' }, { characterIds: ['not_in_story'] }, { locationId: 'not_in_story' }, { sourceId: 'unverified_cached_source' }, { lastSourceId: 'unverified_cached_source' },
    { dialogue: [{ characterId: 'not_in_story', text: 'Wrong speaker.' }] }]) {
    await assert.rejects(f.authoring.save(id, { requestId: randomUUID(), ...base, plan: { ...plan(), shots: [{ ...plan().shots[0], ...patch }] } }), error => error.statusCode === 400);
  }
  const valid = await f.authoring.save(id, { requestId: randomUUID(), ...base, plan: { ...plan(), shots: [{ ...plan().shots[0], sourceId: 'source_one', referenceIds: ['ref_one'] }] } });
  assert.equal(valid.project.revision, 3); assert.equal(valid.project.plan.shots[0].sourceId, 'source_one');
});

test('reference bytes and their metadata must match the original source pin without silently replacing an accepted reference', async t => {
  let image = sourceImage(); const f = await fixture(t, { readSourceImage: async () => image });
  const original = await f.authoring.create(referenced()), id = original.project.id;
  for (const changed of [{ ...sourceImage(), id: 'other_source' }, { ...sourceImage(), digest: '0'.repeat(64) }, sourceImage('source_one', Buffer.from('new bytes'))]) {
    image = changed;
    await assert.rejects(f.authoring.save(id, { requestId: randomUUID(), expectedRevision: 1, story: story() }), error => error.statusCode === 409);
    assert.deepEqual(f.authoring.get(id), { project: original.project });
  }
  assert.equal(f.authoring.list().total, 1);
});

test('old local writer and production paths cannot run external work, while legacy authored work remains unchanged', async t => {
  const f = await fixture(t), created = await f.authoring.create(blank()), id = created.project.id;
  for (const action of ['story', 'plan', 'review', 'revise', 'generate', 'export', 'production'])
    await assert.rejects(f.service[action](id, { revision: 1, action: 'images' }), error => error.code === 'director_external_execution_not_ready');
  await assert.rejects(f.service.save(id, { revision: 1, idea: 'Hidden local edit' }), error => error.code === 'director_external_execution_not_ready');
  const legacy = await f.service.create({ name: 'Existing authored legacy film', idea: 'A girl opens the window.', targetSeconds: 8 });
  assert.equal(legacy.authoring, undefined);
  const saved = await f.service.save(legacy.id, { revision: legacy.revision, plan: { title: 'Keep legacy', shots: [{ id: 'kept', prompt: 'A girl opens the window.', duration: 8, connection: 'cut' }] } });
  assert.equal(saved.plan.shots[0].id, 'kept'); assert.equal(saved.authoring, undefined);
  assert.throws(() => f.authoring.get(saved.id), error => error.code === 'director_external_owner_required');
  assert.equal(f.authoring.list().total, 1);
  await f.restart(); assert.deepEqual(await f.service.read(saved.id), saved); assert.deepEqual(f.calls, []);
});

test('a changed external story preserves the old plan as stale until an explicit new plan is saved', async t => {
  const f = await fixture(t), created = await f.authoring.create(blank()), id = created.project.id;
  const saved = await f.authoring.save(id, { requestId: randomUUID(), expectedRevision: 1, story: story(), plan: plan() });
  const updated = await f.authoring.save(id, { requestId: randomUUID(), expectedRevision: 2, story: { ...story(), title: '달라진 창문' } });
  assert.equal(updated.project.authoring.planStale, true);
  assert.equal(updated.project.story.id, saved.project.story.id);
  assert.deepEqual(updated.project.plan, saved.project.plan);
  assert.equal(updated.project.capabilities.completed, false);
  const repinned = await f.authoring.save(id, { requestId: randomUUID(), expectedRevision: 3, plan: plan() });
  assert.equal(repinned.project.authoring.planStale, false);
});

test('the public owner route is strict and its read or resume requests never mutate the saved authoring revision', async t => {
  const f = await fixture(t), request = (method, path, body, query) => f.service.handle({ method, path, body, query });
  const caps = await request('GET', '/api/director/mcp/capabilities'); assert.deepEqual(caps.data, directorMcpCapabilities());
  const preparation = caps.data.referencePreparation;
  assert.equal(preparation.tool, 'awiw_app_video_source_prepare');
  assert.deepEqual(Object.keys(preparation.registeredImageInput), ['environmentId', 'assetId']);
  assert.equal(preparation.resultIdPayloadField, 'id'); assert.equal(preparation.useAs, 'references[].sourceId');
  assert.equal(preparation.automaticPreparation, false); assert.equal(preparation.creationIdempotent, false);
  assert.match(preparation.uncertainOutcome, /sourceId instead of assetId/);
  assert.match(preparation.pinReceipt, /not a revision receipt/);
  assert.equal(caps.data.generation, false); assert.equal(caps.data.requiresLocalWriter, false); assert.deepEqual(f.calls, []);
  const created = await request('POST', '/api/director/mcp/projects', blank()); assert.equal(created.status, 201);
  const id = created.data.project.id, route = '/api/director/mcp/projects/' + id;
  for (let index = 0; index < 3; index++) {
    assert.equal((await request('GET', route)).data.project.revision, 1);
    assert.equal((await request('GET', route + '/resume', undefined, new URLSearchParams({ lastSeenRevision: '0' }))).data.currentRevision, 1);
  }
  const receipt = await request('GET', '/api/director/mcp/requests/' + created.data.receipt.requestId, undefined, new URLSearchParams({ includeInput: 'true' }));
  assert.equal(receipt.data.authoredInput.originalRequest, created.data.project.authoring.originalRequest);
  await assert.rejects(request('POST', route + '/generate', {}), error => error.statusCode === 404 || error.statusCode === 405);
  await assert.rejects(request('GET', route, undefined, new URLSearchParams({ unsafe: 'true' })), error => error.statusCode === 400);
  await assert.rejects(request('POST', '/api/director/mcp/projects', { ...blank(), genre: 'radio' }), error => error.statusCode === 400);
  await assert.rejects(request('POST', '/api/director/mcp/projects', { ...blank(), apiKey: 'not-a-credential-fixture' }), error => error.statusCode === 400);
  assert.equal(f.authoring.get(id).project.revision, 1); assert.deepEqual(f.calls, []);
});

test('cached-reference mode is truthful and cannot pin an unavailable or incorrectly identified source', async t => {
  const f = await fixture(t, { readSourceImage: async () => sourceImage('different_source') });
  await assert.rejects(f.authoring.create({ ...blank(), inputMode: 'reference' }), error => error.statusCode === 400);
  await assert.rejects(f.authoring.create({ ...referenced(), inputMode: 'blank' }), error => error.statusCode === 400);
  await assert.rejects(f.authoring.create(referenced()), error => error.statusCode === 409);
  await assert.rejects(f.authoring.create({ ...referenced(), requirements: [{ id: 'request', text: 'Keep it.', kind: 'required', sourceIds: ['not_provided'] }] }), error => error.statusCode === 400);
  assert.equal(f.authoring.list().total, 0); assert.deepEqual(f.calls, []);
});

test('the existing collection limit is rechecked after asynchronous source admission for concurrent new requests', async t => {
  const ready = deferred(), release = deferred(); let reads = 0;
  const f = await fixture(t, { async readSourceImage() { if (++reads === 2) ready.resolve(); await release.promise; return sourceImage(); } });
  for (let index = 0; index < 299; index++) await f.service.create({ name: 'Existing local work ' + index });
  const one = f.authoring.create(referenced()), two = f.authoring.create(referenced()); await ready.promise; release.resolve();
  const outcomes = await Promise.allSettled([one, two]);
  assert.equal(outcomes.filter(row => row.status === 'fulfilled').length, 1);
  assert.equal(outcomes.find(row => row.status === 'rejected').reason.statusCode, 409);
  assert.equal(f.service.list().items.length, 300); assert.equal(f.authoring.list().total, 1); assert.deepEqual(f.calls, []);
});

test('shutdown during source admission never commits a partially admitted external work', async t => {
  const ready = deferred(), release = deferred();
  const f = await fixture(t, { async readSourceImage() { ready.resolve(); await release.promise; return sourceImage(); } });
  const input = referenced(), pending = f.authoring.create(input); await ready.promise;
  const stopped = f.service.close(); release.resolve();
  await assert.rejects(pending, error => error.statusCode === 503); await stopped;
  await f.restart();
  assert.equal(f.authoring.list().total, 0); assert.throws(() => f.authoring.request(input.requestId), error => error.statusCode === 404);
  assert.deepEqual(f.calls, []);
});

test('oversized authored documents are rejected without partial creation or replacing existing content', async t => {
  const f = await fixture(t), excessive = { ...blank(), requirements: Array.from({ length: 64 }, (_, index) => ({ id: 'condition_' + index, text: '한'.repeat(4000), kind: 'required' })) };
  await assert.rejects(f.authoring.create(excessive), error => error.statusCode === 413);
  assert.equal(f.authoring.list().total, 0);
  const created = await f.authoring.create(blank()), id = created.project.id, before = f.authoring.get(id);
  const oversized = { requestId: randomUUID(), expectedRevision: 1, story: story(), plan: { ...plan(), shots: Array.from({ length: 96 }, (_, index) => ({ ...plan().shots[0], id: 'shot_' + index, prompt: 'A'.repeat(4000) })) } };
  await assert.rejects(f.authoring.save(id, oversized), error => error.statusCode === 413);
  assert.deepEqual(f.authoring.get(id), before);
  assert.throws(() => f.authoring.request(oversized.requestId), error => error.statusCode === 404);
});

test('published authoring schemas expose the existing English story ending and exact camera composition contract', () => {
  const ending = toJSONSchema(directorMcpStorySchema).properties.endingPrompt;
  assert.match(ending.description, /English/);
  const patterns = ending.allOf.map(rule => new RegExp(rule.pattern));
  assert.ok(patterns.every(pattern => pattern.test('The surface becomes still.')));
  assert.ok(patterns.some(pattern => !pattern.test('수면이 잔잔해진다.')));
  const camera = toJSONSchema(directorMcpCameraSchema);
  assert.deepEqual(camera.required, ['shotSize', 'angle', 'movement', 'focusEntityId']);
  assert.equal(camera.additionalProperties, false);
  assert.ok(camera.properties.shotSize.enum.includes('extreme-close-up'));
  assert.equal(camera.properties.framing, undefined);
  const input = { requestId: randomUUID(), expectedRevision: 1, story: { ...story(), endingPrompt: '수면이 잔잔해진다.' } };
  assert.throws(() => parseDirectorMcp(directorMcpPlanSaveSchema, input), error => error.code === 'director_mcp_ending_prompt_english_required');
  assert.throws(() => parseDirectorMcp(directorMcpPlanSaveSchema, { ...input, story: story(), plan: { ...plan(), shots: [{ ...plan().shots[0], camera: { framing: 'extreme close-up', movement: 'static' } }] } }), error => error.code === 'director_mcp_camera_invalid');
});

test('Korean silent scenery with no cast saves and reopens using the existing authored format without translating or relaxing it', async t => {
  const f = await fixture(t), created = await f.authoring.create({ ...blank(), targetSeconds: 10 }), id = created.project.id;
  const narrative = { mode: 'idea', title: '비 갠 옥상', synopsis: '물방울이 떨어져 웅덩이에 파문을 남긴다.', bible: '사람과 대사 없는 고요한 옥상.',
    script: '  난간 끝 물방울이 떨어진다.\n웅덩이에 파문이 퍼진 뒤 수면이 다시 고요해진다.\n', endingPrompt: 'The rooftop puddle becomes still and reflects the clearing sky.',
    characters: [], locations: [{ id: 'rooftop', name: '옥상', description: '젖은 콘크리트 바닥과 금속 난간.' }],
    beats: ['fall', 'settle'].map((id, index) => ({ id, title: index ? '고요함' : '낙하', description: index ? '파문이 잦아든다.' : '물방울이 떨어진다.',
      cause: index ? '물방울이 수면에 닿는다.' : '물방울의 무게가 커진다.', result: index ? '수면이 고요해진다.' : '물방울이 낙하한다.', weight: 1, characterIds: [], locationId: 'rooftop' })) };
  const shots = narrative.beats.map((beat, index) => ({ id: 'shot_' + index, title: beat.title, prompt: index ? 'Ripples spread and settle in the rooftop puddle.' : 'A droplet falls from the wet metal rooftop railing.', duration: 5,
    connection: index ? 'continue' : 'cut', beatId: beat.id, characterIds: [], locationId: 'rooftop', startState: index ? '물방울이 수면에 닿는다.' : '물방울이 난간에 맺혀 있다.',
    action: beat.description, endState: beat.result, dialogue: [], sound: { ambience: '멀리서 도시 소음이 들린다.', effects: '물방울 소리.', music: '없음' },
    camera: { shotSize: 'extreme-close-up', angle: index ? 'low-angle' : 'eye-level', movement: 'static', focusEntityId: 'rooftop', frameCast: { startIds: [], endIds: [] } } }));
  const authored = { requestId: randomUUID(), expectedRevision: 1, story: narrative, plan: { title: '옥상', endingPrompt: '', shots } };
  const saved = await f.authoring.save(id, authored);
  assert.equal(saved.project.revision, 2); assert.deepEqual(saved.project.story.characters, []);
  assert.equal(saved.project.story.script, narrative.script.trim());
  assert.equal(saved.project.plan.shots[0].action, shots[0].action); assert.equal(saved.project.plan.shots[0].sound.ambience, shots[0].sound.ambience);
  assert.equal(saved.project.plan.endingPrompt, '');
  assert.deepEqual(f.authoring.request(authored.requestId, { includeInput: true }).authoredInput, authored);
  await f.restart(); assert.deepEqual(f.authoring.get(id).project, saved.project);
  const updated = await f.authoring.save(id, { requestId: randomUUID(), expectedRevision: 2, plan: { ...authored.plan, endingPrompt: '수면이 고요해진다.' } });
  assert.equal(updated.project.plan.endingPrompt, '수면이 고요해진다.', 'Do not narrow retained plan text to the separate story ending language rule.');
  const before = f.authoring.get(id), badFocus = { requestId: randomUUID(), expectedRevision: 3, plan: { ...authored.plan, shots: [{ ...shots[0], camera: { ...shots[0].camera, focusEntityId: 'other_location' } }, shots[1]] } };
  await assert.rejects(f.authoring.save(id, badFocus), error => error.code === 'director_mcp_camera_invalid');
  assert.deepEqual(f.authoring.get(id), before);
  assert.throws(() => f.authoring.request(badFocus.requestId), error => error.statusCode === 404);
  assert.deepEqual(f.calls, []);
});
