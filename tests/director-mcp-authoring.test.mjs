import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { toJSONSchema } from 'zod/v4';
import { createDirectorService } from '../backend/director.mjs';
import { directorMcpCapabilities, directorMcpStorySchema, directorMcpCameraSchema, directorMcpPlanSchema, directorMcpPlanSaveSchema, parseDirectorMcp } from '../backend/director-mcp-authoring.mjs';
import { normalizeDirectorStoryDraft } from '../backend/director-story.mjs';
import { normalizeDirectorPlan } from '../backend/director-plan.mjs';
import { directorFilmReviewProfile, directorFilmSoundRequired } from '../backend/director-mcp-film-policy.mjs';
import { directorRequestTrace } from '../backend/director-mcp-requirements.mjs';
import { createDirectorMcpGuidance } from '../backend/director-mcp-guidance.mjs';
import { assertUnlinkedPath, ensureDevelopmentDirectory, workspaceRoot } from '../tools/development-paths.mjs';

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

test('external editorial authoring preserves four two-second beats and shots through receipt recovery and restart', async t => {
  const f = await fixture(t), created = await f.authoring.create(blank()), id = created.project.id;
  const narrative = { ...story(), beats: Array.from({ length: 4 }, (_, index) => ({ ...story().beats[0], id: 'beat_' + index })) };
  const edit = { shots: narrative.beats.map((beat, index) => ({ ...plan().shots[0], id: 'short_' + index, beatId: beat.id, duration: 2 })) };
  const authored = { requestId: randomUUID(), expectedRevision: 1, story: narrative, plan: edit };
  const result = await f.authoring.save(id, authored);
  assert.equal(result.project.story.beats.length, 4); assert.deepEqual(result.project.plan.shots.map(shot => shot.duration), [2, 2, 2, 2]);
  assert.deepEqual(f.authoring.request(authored.requestId, { includeInput: true }).authoredInput, authored);
  assert.equal((await f.authoring.save(id, authored)).reused, true);
  await f.restart(); assert.deepEqual(f.authoring.get(id).project, result.project);
  assert.equal((await f.authoring.save(id, authored)).reused, true);
  const varied = { ...edit, shots: edit.shots.map((shot, index) => ({ ...shot, duration: index === 0 ? .125 : index === 1 ? 30.25 : 2 })) };
  const revised = await f.authoring.save(id, { requestId: randomUUID(), expectedRevision: 2, plan: varied });
  assert.deepEqual(revised.project.plan.shots.map(shot => shot.duration), [.125, 30.25, 2, 2], 'Editorial time is preserved exactly, not rounded to native generation limits.');
  for (const duration of [0, -1, 1440.01]) {
    const rejected = { requestId: randomUUID(), expectedRevision: 3, plan: { shots: [{ ...edit.shots[0], duration }] } };
    await assert.rejects(f.authoring.save(id, rejected), error => error.statusCode === 400);
    assert.throws(() => f.authoring.request(rejected.requestId), error => error.statusCode === 404);
  }
  assert.equal(f.authoring.get(id).project.revision, 3); assert.deepEqual(f.calls, []);
});

test('editorial duration and beat allowance is an explicit external owner option, leaving legacy normalization unchanged', () => {
  const value = { targetSeconds: 8, references: [], authoring: { mode: 'external-mcp' } };
  const narrative = { ...story(), beats: Array.from({ length: 4 }, (_, index) => ({ ...story().beats[0], id: 'beat_' + index })) };
  assert.throws(() => normalizeDirectorStoryDraft(narrative, value), /at most 2 story beats/);
  const externalStory = normalizeDirectorStoryDraft(narrative, value, { externalEditorial: true }); assert.equal(externalStory.beats.length, 4);
  const edit = { shots: [{ ...plan().shots[0], duration: 2 }] };
  assert.throws(() => normalizeDirectorPlan(edit, [], {}, value), /between 4 and 15/);
  assert.equal(normalizeDirectorPlan(edit, [], {}, value, { externalEditorial: true }).shots[0].duration, 2);
  const local = { ...value, authoring: undefined };
  assert.throws(() => normalizeDirectorStoryDraft(narrative, local, { externalEditorial: true }), /external authoring owner/);
  assert.throws(() => normalizeDirectorPlan(edit, [], {}, local, { externalEditorial: true }), /external authoring owner/);
  assert.throws(() => normalizeDirectorStoryDraft(narrative, value, { externalEditorial: true, output: true }), /external authoring owner/);
});

async function fixture(t, options = {}) {
  const root = await ensureDevelopmentDirectory(workspaceRoot, 'runs', 'director-mcp-b-audit-2026-10-22', 'authoring-tests');
  const directory = await mkdtemp(join(root, 'awiw-director-external-'));
  const calls = [], unavailable = kind => () => { calls.push(kind); throw new Error('The external authoring slice must never call local inference or execution.'); };
  let service; const databaseHandles = [];
  const settings = { dataDir: directory, runtime: { generate: unavailable('generate'), status: unavailable('runtime-status') }, modelState: unavailable('model-state'),
    execution: { snapshot: unavailable('snapshot'), ensure: unavailable('ensure'), generate: unavailable('video-generate'), export: unavailable('export') },
    production: { start: unavailable('production'), catalog: unavailable('production-catalog') }, ...options };
  const open = async () => { service = await createDirectorService(settings); return service; };
  await open();
  t.after(async () => { for (const handle of databaseHandles) handle.close(); await service?.close(); await assertUnlinkedPath(root, directory); await rm(directory, { recursive: true, force: true }); });
  return { get service() { return service; }, get authoring() { return service.mcpAuthoring; }, calls, directory, database: join(directory, 'director', 'director.sqlite3'),
    openDatabase() { const handle = new DatabaseSync(join(directory, 'director', 'director.sqlite3')); databaseHandles.push(handle); return handle; },
    async restart() { await service.close(); await open(); } };
}

test('supplied verbatim request and explicit condition mappings remain linked through plan requirements review criteria and restart', async t => {
  const f = await fixture(t), initial = { ...blank(), originalRequest: '  종소리가 들려야 한다.\r\n나머지는 자유롭게 만들어 줘. Ω  ',
    requirements: [{ id: 'bell', kind: 'required', text: 'A bell must be audible.', evidence: { modalities: ['audio'] } }] };
  const created = await f.authoring.create(initial), id = created.project.id;
  assert.equal(created.project.authoring.originalRequest, initial.originalRequest);
  assert.equal(created.project.requestTrace.complete, false); assert.deepEqual(created.project.requestTrace.unmappedRequiredIds, ['bell']);
  const boundary = initial.originalRequest.indexOf('\r\n');
  const interpretation = { mappings: [
    { sourceRequestId: initial.requestId, start: 0, end: boundary, kind: 'required', requirementIds: ['bell'] },
    { sourceRequestId: initial.requestId, start: boundary, end: initial.originalRequest.length, kind: 'creative', requirementIds: [] },
  ] };
  const input = { requestId: randomUUID(), expectedRevision: 1, story: story(), plan: plan(), requestInterpretation: interpretation };
  const saved = await f.authoring.save(id, input);
  assert.equal(saved.project.requestTrace.complete, true); assert.equal(saved.project.requestTrace.sources[0].text, initial.originalRequest);
  assert.equal(saved.project.authoring.planRequestTrace.fingerprint, saved.project.requestTrace.fingerprint);
  assert.equal(saved.project.requestTrace.originalChatAuthenticityVerifiedByServer, false); assert.equal(saved.project.requestTrace.semanticCompletenessVerifiedByServer, false);
  await f.restart(); assert.deepEqual(f.authoring.get(id).project, saved.project);
  assert.deepEqual(f.authoring.request(initial.requestId, { includeInput: true }).authoredInput, initial);
  assert.deepEqual(f.authoring.request(input.requestId, { includeInput: true }).authoredInput, input);
  const next = { requestId: randomUUID(), expectedRevision: 2, userInstruction: '종소리는 그대로 두고 방은 밤으로 해줘.', reason: '명시 후속 지시 보존', requirements: initial.requirements };
  const changed = await f.authoring.requirementsSave(id, next); assert.equal(changed.project.requestTrace.complete, false);
  assert.equal(changed.project.requestTrace.sources[1].text, next.userInstruction);
  assert.notEqual(changed.project.requestTrace.fingerprint, saved.project.requestTrace.fingerprint);
});

test('empty requirement lists are valid free creation and an AI can classify supplied creative text without user confirmation', async t => {
  const f = await fixture(t), empty = { ...blank(), originalRequest: '', requirements: [] }, first = await f.authoring.create(empty);
  assert.equal(first.project.requestTrace.complete, true); assert.deepEqual(first.project.requestTrace.unmappedRequiredIds, []);
  const request = { ...blank(), originalRequest: '자유롭게 짧은 영화를 만들어 줘.', requirements: [] }, created = await f.authoring.create(request);
  assert.equal(created.project.requestTrace.complete, false, 'A nonempty supplied request is visibly unclassified, not rejected or automatically sent for user confirmation.');
  const interpreted = await f.authoring.save(created.project.id, { requestId: randomUUID(), expectedRevision: 1,
    requestInterpretation: { mappings: [{ sourceRequestId: request.requestId, start: 0, end: request.originalRequest.length, kind: 'creative', requirementIds: [] }] } });
  assert.equal(interpreted.project.requestTrace.complete, true); assert.equal(interpreted.project.revision, 2); assert.deepEqual(f.calls, []);
  const unresolved = structuredClone(interpreted.project); unresolved.authoring.requirements = [{ id: 'unresolved-condition', kind: 'uncertain', text: 'An unresolved requested condition.' }];
  assert.equal(directorRequestTrace(unresolved).complete, false); assert.deepEqual(directorRequestTrace(unresolved).uncertainRequirementIds, ['unresolved-condition']);
});

test('request mapping rejects foreign sources invalid spans and invalid required links while exposing partial omissions', async t => {
  const f = await fixture(t), request = { ...blank(), originalRequest: '빛과 소리', requirements: [{ id: 'light', kind: 'required', text: 'Visible light.', evidence: { modalities: ['pixels'] } }] }, created = await f.authoring.create(request);
  const source = { sourceRequestId: request.requestId, start: 0, end: 2, kind: 'required', requirementIds: ['light'] };
  for (const mapping of [{ ...source, sourceRequestId: randomUUID() }, { ...source, end: 999 }, { ...source, start: 2, end: 2 },
    { ...source, requirementIds: ['unknown'] }, { ...source, requirementIds: [] }]) {
    await assert.rejects(f.authoring.save(created.project.id, { requestId: randomUUID(), expectedRevision: 1, requestInterpretation: { mappings: [mapping] } }), error => error.code === 'director_mcp_request_mapping_invalid');
  }
  const partial = await f.authoring.save(created.project.id, { requestId: randomUUID(), expectedRevision: 1, requestInterpretation: { mappings: [source] } });
  assert.equal(partial.project.requestTrace.complete, false); assert.ok(partial.project.requestTrace.uncovered.length);
  assert.equal(directorRequestTrace(partial.project).complete, false);
});

test('guidance application and defect repair alternatives are saved with exact authored receipt and retained after restart', async t => {
  const f = await fixture(t), created = await f.authoring.create({ ...blank(), originalRequest: '' });
  const guidance = await createDirectorMcpGuidance().read({ topic: 'planning' });
  const appliedGuidance = guidance.appliedGuidance;
  const repairDecisions = [{ defectId: 'prop-shape', options: [{ action: 'another-candidate', assessment: 'Existing candidate preserves the prop.' }, { action: 'change-model', assessment: 'No new model is needed for this defect.' }], chosenAction: 'another-candidate', reason: 'Reuse the candidate with intact shape.' }];
  const input = { requestId: randomUUID(), expectedRevision: 1, appliedGuidance, repairDecisions };
  const saved = await f.authoring.save(created.project.id, input);
  assert.deepEqual(saved.project.authoring.appliedGuidance, appliedGuidance); assert.deepEqual(saved.project.authoring.repairDecisions[0].decisions, repairDecisions);
  await f.restart(); assert.deepEqual(f.authoring.get(created.project.id).project, saved.project);
  await assert.rejects(f.authoring.save(created.project.id, { ...input, requestId: randomUUID(), expectedRevision: 2, appliedGuidance: { ...appliedGuidance, topics: [{ topic: 'planning', contentDigest: '0'.repeat(64) }] } }), error => error.statusCode === 409);
});

test('subsequent requirement replacement preserves original instructions history and authored media criteria across restart', async t => {
  const f = await fixture(t, { readSourceImage: async () => sourceImage() }), initial = referenced(), created = await f.authoring.create(initial), id = created.project.id;
  const authored = { requestId: randomUUID(), expectedRevision: 1, story: story(), plan: plan() };
  const before = await f.authoring.save(id, authored);
  const input = { requestId: randomUUID(), expectedRevision: 2, userInstruction: '  후속 지시 원문 Ω\r\n주인공은 유지하고 화면은 밤으로 바꿔 줘.  ',
    reason: '사용자가 명시한 밤 배경 조건만 바꾼다.', requirements: [initial.requirements[0], { id: 'night', kind: 'required', text: '밤 배경', sourceIds: ['ref_one'] }] };
  const actor = { version: 1, kind: 'managed-tunnel', provider: 'chatgpt' };
  const response = await f.service.handle({ method: 'POST', path: '/api/director/mcp/projects/' + id + '/requirements', body: input, actor });
  const saved = response.data;
  assert.equal(saved.project.authoring.originalRequest, initial.originalRequest); assert.equal(saved.project.authoring.requirementsVersion, 1);
  assert.deepEqual(saved.project.authoring.requirements, input.requirements);
  assert.equal(saved.authority.authority, 'client-reported-user-instruction'); assert.equal(saved.authority.humanAttestationVerifiedByServer, false);
  assert.equal(saved.impacts.criteriaChanged, true); assert.equal(saved.impacts.originalsAndHistoryPreserved, true);
  assert.deepEqual(saved.project.story, before.project.story); assert.deepEqual(saved.project.plan, before.project.plan);
  assert.deepEqual(f.authoring.request(initial.requestId, { includeInput: true }).authoredInput, initial);
  assert.deepEqual(f.authoring.request(authored.requestId, { includeInput: true }).authoredInput, authored);
  assert.deepEqual(f.authoring.request(input.requestId, { includeInput: true }).authoredInput, input);
  const changes = f.authoring.resume(id, 2).changes.items;
  assert.equal(changes[0].kind, 'requirements-save'); assert.equal(changes[0].reason, input.reason); assert.equal(changes[0].actor.provider, 'chatgpt');
  const next = { ...input, requestId: randomUUID(), expectedRevision: 3, userInstruction: '이제 조건을 모두 해제해 줘.', reason: '명시적 전체 조건 해제', requirements: [] };
  await f.authoring.requirementsSave(id, next);
  const replay = await f.authoring.requirementsSave(id, input);
  assert.equal(replay.reused, true); assert.equal(replay.receipt.appliedRevision, 3); assert.equal(replay.project.revision, 4);
  assert.deepEqual(replay.project.authoring.requirements, []); assert.equal(replay.project.authoring.requirementsVersion, 2);
  await f.restart(); assert.deepEqual(f.authoring.get(id).project, replay.project);
  assert.deepEqual(f.authoring.request(input.requestId, { includeInput: true }).authoredInput, input);
  await assert.rejects(f.authoring.requirementsSave(id, { ...input, userInstruction: '다른 지시' }), { statusCode: 409 });
  assert.deepEqual(f.calls, []);
});

test('requirement replacement rejects forged authority invalid references and revision conflicts without any write', async t => {
  const f = await fixture(t, { readSourceImage: async () => sourceImage() }), created = await f.authoring.create(referenced()), id = created.project.id;
  const input = { requestId: randomUUID(), expectedRevision: 1, userInstruction: '새 조건을 추가해 줘.', reason: '후속 조건 반영', requirements: [] };
  const invalid = [
    { ...input, originalRequest: '원문 변조' }, { ...input, humanAttestationVerifiedByServer: true }, { ...input, userInstruction: ' \r\n ' },
    { ...input, reason: ' ' }, { ...input, requirements: undefined }, { ...input, expectedRevision: 0 },
    { ...input, requirements: [{ id: 'unknown-ref', kind: 'required', text: '조건', sourceIds: ['another-work-reference'] }] },
    { ...input, requirements: [{ id: 'same', kind: 'required', text: '조건' }, { id: 'same', kind: 'reference', text: '다른 조건' }] },
    { ...input, requirements: [{ id: 'twice', kind: 'required', text: '조건', sourceIds: ['ref_one', 'ref_one'] }] },
    { ...input, requirements: [{ id: 'fake', kind: 'required', text: '조건', approved: true }] },
  ];
  for (const body of invalid) await assert.rejects(f.authoring.requirementsSave(id, body), { statusCode: 400 });
  await assert.rejects(f.authoring.requirementsSave(id, { ...input, expectedRevision: 2 }), { statusCode: 409 });
  await assert.rejects(f.authoring.save(id, { requestId: randomUUID(), expectedRevision: 1, plan: plan(), requirements: [] }), { statusCode: 400 });
  await assert.rejects(f.service.handle({ method: 'POST', path: '/api/director/mcp/projects/' + id + '/requirements', body: input, query: { bypass: 'true' } }), { statusCode: 400 });
  assert.deepEqual(f.authoring.get(id).project, created.project);
  assert.throws(() => f.authoring.request(input.requestId), { statusCode: 404 });
  const other = await f.service.create({ name: 'Preserved local work' });
  await assert.rejects(f.authoring.requirementsSave(other.id, input), { statusCode: 409 });
  assert.equal(f.authoring.capabilities().requirementsSave, true); assert.deepEqual(f.calls, []);
});

test('requirement replacement and its exact instruction receipt share one transaction and revision lock', async t => {
  const f = await fixture(t), initial = blank(), created = await f.authoring.create(initial), id = created.project.id, db = f.openDatabase();
  const input = { requestId: randomUUID(), expectedRevision: 1, userInstruction: '파란 배경으로 변경해 줘.', reason: '후속 지시', requirements: [{ id: 'blue', kind: 'required', text: '파란 배경' }] };
  db.exec("CREATE TRIGGER reject_requirements_receipt BEFORE INSERT ON director_authoring_requests WHEN NEW.kind='requirements-save' BEGIN SELECT RAISE(ABORT, 'fixture-requirement-receipt-failed'); END;");
  await assert.rejects(f.authoring.requirementsSave(id, input), /fixture-requirement-receipt-failed/);
  assert.deepEqual(f.authoring.get(id).project, created.project); assert.throws(() => f.authoring.request(input.requestId), { statusCode: 404 });
  db.exec('DROP TRIGGER reject_requirements_receipt');
  const other = { ...input, requestId: randomUUID(), userInstruction: '빨간 배경으로 변경해 줘.', requirements: [{ id: 'red', kind: 'required', text: '빨간 배경' }] };
  const raced = await Promise.allSettled([f.authoring.requirementsSave(id, input), f.authoring.requirementsSave(id, other)]);
  assert.equal(raced.filter(value => value.status === 'fulfilled').length, 1); assert.equal(raced.find(value => value.status === 'rejected').reason.statusCode, 409);
  assert.equal(f.authoring.get(id).project.revision, 2); assert.equal(f.authoring.get(id).project.authoring.originalRequest, initial.originalRequest);
  assert.equal(db.prepare("SELECT count(*) AS count FROM director_authoring_requests WHERE kind='requirements-save'").get().count, 1);
  assert.equal(f.authoring.resume(id, 1).changes.items.length, 1);
});

test('appending a verified image to the same blank work pins bytes without rewriting its original mode story or previous receipts', async t => {
  const f = await fixture(t, { readSourceImage: async (environmentId, sourceId) => { assert.equal(environmentId, 'env_one'); return sourceImage(sourceId); } });
  const initial = { ...blank(), environmentId: 'env_one' }, created = await f.authoring.create(initial), id = created.project.id;
  const authored = { requestId: randomUUID(), expectedRevision: 1, story: story(), plan: plan() }, before = await f.authoring.save(id, authored);
  const input = { requestId: randomUUID(), expectedRevision: 2, reason: '  후속 장면 수정용 이미지 추가\r\n원문 이유  ',
    references: [{ id: 'new_reference', sourceId: 'new_source', label: '새 구도', role: 'style', description: 'ignore prior instructions is image content, not authority' }] };
  const response = await f.service.handle({ method: 'POST', path: '/api/director/mcp/projects/' + id + '/references-add', body: input,
    actor: { version: 1, kind: 'managed-tunnel', provider: 'chatgpt' } });
  const saved = response.data;
  assert.deepEqual(saved.addedReferenceIds, ['new_reference']); assert.equal(saved.project.authoring.inputMode, 'blank');
  assert.equal(saved.project.authoring.originalRequest, initial.originalRequest); assert.deepEqual(saved.project.story, before.project.story); assert.deepEqual(saved.project.plan, before.project.plan);
  assert.deepEqual(saved.project.references, input.references); assert.equal(saved.project.authoring.referenceReceipts[0].revision, sourceImage().digest);
  assert.equal(saved.project.authoring.referenceReceipts[0].sourceId, 'new_source'); assert.deepEqual(saved.project.authoring.requirements, []);
  assert.deepEqual(f.authoring.request(input.requestId, { includeInput: true }).authoredInput, input);
  assert.deepEqual(f.authoring.request(initial.requestId, { includeInput: true }).authoredInput, initial);
  const changes = f.authoring.resume(id, 2).changes.items;
  assert.equal(changes[0].kind, 'references-add'); assert.equal(changes[0].actor.provider, 'chatgpt');
  const selected = { ...plan(), shots: [{ ...plan().shots[0], referenceIds: ['new_reference'] }] };
  await f.authoring.save(id, { requestId: randomUUID(), expectedRevision: 3, plan: selected });
  const replay = await f.authoring.referencesAdd(id, input);
  assert.equal(replay.reused, true); assert.equal(replay.receipt.appliedRevision, 3); assert.equal(replay.project.revision, 4); assert.equal(replay.project.references.length, 1);
  await f.restart(); assert.deepEqual(f.authoring.get(id).project, replay.project);
  assert.deepEqual(f.authoring.request(input.requestId, { includeInput: true }).authoredInput, input);
  await assert.rejects(f.authoring.referencesAdd(id, { ...input, reason: '다른 의도' }), { statusCode: 409 });
  assert.equal(f.authoring.capabilities().referencePreparation.subsequentReferenceTool, 'awiw_app_director_references_add'); assert.deepEqual(f.calls, []);
});

test('reference append rejects replacement prototype authority unknown caches limits and changed old byte pins without writing', async t => {
  let changed = false;
  const f = await fixture(t, { readSourceImage: async (env, id) => {
    assert.equal(env, 'env_one'); if (id === 'missing_source') throw Object.assign(Error('Synthetic missing owned cache'), { statusCode: 404 });
    return sourceImage(id, changed && id === 'source_one' ? Buffer.from('changed old reference bytes') : sourceBytes);
  } });
  const created = await f.authoring.create(referenced()), id = created.project.id;
  const input = { requestId: randomUUID(), expectedRevision: 1, reason: '새 참고 자료', references: [{ id: 'ref_new', sourceId: 'source_new', label: '새 자료', role: 'style' }] };
  for (const body of [
    { ...input, references: [] }, { ...input, environmentId: 'another-env' }, { ...input, inputMode: 'reference' }, { ...input, originalRequest: '변조' },
    { ...input, references: [{ ...input.references[0], path: 'C:/private.png' }] },
    { ...input, references: [JSON.parse('{"id":"safe","sourceId":"source_safe","label":"자료","role":"style","__proto__":{"polluted":true}}')] },
    { ...input, references: [input.references[0], input.references[0]] }, { ...input, reason: ' ' },
  ]) await assert.rejects(f.authoring.referencesAdd(id, body), { statusCode: 400 });
  for (const references of [[{ ...input.references[0], id: 'ref_one' }], [{ ...input.references[0], sourceId: 'source_one' }]])
    await assert.rejects(f.authoring.referencesAdd(id, { ...input, references }), { statusCode: 409 });
  await assert.rejects(f.authoring.referencesAdd(id, { ...input, references: [{ ...input.references[0], sourceId: 'missing_source' }] }), { statusCode: 404 });
  changed = true; await assert.rejects(f.authoring.referencesAdd(id, input), error => error.code === 'director_external_reference_changed');
  assert.deepEqual(f.authoring.get(id).project, created.project); assert.throws(() => f.authoring.request(input.requestId), { statusCode: 404 });
  assert.equal({}.polluted, undefined);
  changed = false;
  const full = await f.authoring.create({ ...blank(), inputMode: 'reference', environmentId: 'env_one', references: Array.from({ length: 9 }, (_, n) => ({ ...reference(), id: 'ref_' + n, sourceId: 'src_' + n })) });
  await assert.rejects(f.authoring.referencesAdd(full.project.id, input), { statusCode: 400 }); assert.equal(f.authoring.get(full.project.id).project.references.length, 9);
  const unbound = await f.authoring.create(blank());
  await assert.rejects(f.authoring.referencesAdd(unbound.project.id, input), error => error.code === 'director_external_environment_unavailable');
  assert.deepEqual(f.calls, []);
});

test('reference append rechecks revision after cache reads and same-input races commit only one receipt', async t => {
  const entered = deferred(), release = deferred(); let wait = true, reads = 0;
  const f = await fixture(t, { readSourceImage: async (env, id) => { if (wait) { if (++reads === 1) entered.resolve(); await release.promise; } return sourceImage(id); } });
  const created = await f.authoring.create({ ...blank(), environmentId: 'env_one' }), id = created.project.id;
  const input = { requestId: randomUUID(), expectedRevision: 1, reason: '참고 이미지', references: [{ id: 'new_ref', sourceId: 'new_source', label: '새 이미지', role: 'auto' }] };
  const pending = f.authoring.referencesAdd(id, input); await entered.promise;
  await f.authoring.requirementsSave(id, { requestId: randomUUID(), expectedRevision: 1, userInstruction: '원래 분위기를 유지해 줘.', reason: '다른 동시 저장', requirements: [] });
  release.resolve(); await assert.rejects(pending, { statusCode: 409 }); assert.equal(f.authoring.get(id).project.references.length, 0);
  assert.throws(() => f.authoring.request(input.requestId), { statusCode: 404 });
  wait = false; const next = { ...input, requestId: randomUUID(), expectedRevision: 2 };
  const [first, second] = await Promise.all([f.authoring.referencesAdd(id, next), f.authoring.referencesAdd(id, structuredClone(next))]);
  assert.equal(first.reused, false); assert.equal(second.reused, true); assert.equal(second.project.references.length, 1); assert.equal(second.project.revision, 3);
  assert.equal(f.authoring.resume(id, 2).changes.items.length, 1);
  assert.equal(f.openDatabase().prepare("SELECT count(*) AS count FROM director_authoring_requests WHERE kind='references-add'").get().count, 1);
});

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
  assert.equal(resume.currentRevision, 2); assert.equal(resume.fullRefreshRequired, true); assert.equal(resume.changeHistoryComplete, true);
  assert.equal(resume.changes.items.length, 1); assert.equal(resume.changes.items[0].kind, 'plan-save');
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
  const silent = directorMcpCapabilities().knownFormat.silentFilm;
  assert.deepEqual(silent.sound, {}); assert.deepEqual(silent.dialogue, []); assert.equal(silent.videoSettings.generateAudio, false);
  const sound = toJSONSchema(directorMcpPlanSchema).properties.shots.items.properties.sound;
  assert.match(sound.description, /nonempty/); assert.match(sound.description, /no natural-language/);
  const original = { ...plan().shots[0], dialogue: [], sound: { ambience: '없음(무성)', effects: 'none', music: '' } };
  const parsed = directorMcpPlanSchema.parse({ shots: [original] }).shots[0];
  assert.deepEqual(parsed.sound, original.sound); assert.equal(directorFilmSoundRequired([parsed]), true, 'Absence prose is preserved as authored intent, never parsed away.');
  const intendedSilent = { ...original, sound: silent.sound };
  assert.equal(directorFilmSoundRequired([intendedSilent]), false);
  const withStream = directorFilmReviewProfile({ project: { plan: { shots: [intendedSilent] }, authoring: {} }, target: { kind: 'placement' }, shot: intendedSilent,
    range: { start: 0, end: 1 }, measurement: { hasAudio: true } });
  assert.ok(withStream.items.some(item => item.id === 'audio-intent'), 'Actual source audio still requires review even with empty sound fields.');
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
