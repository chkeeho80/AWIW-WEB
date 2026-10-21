import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { createDirectorService } from '../backend/director.mjs';
import { ensureDevelopmentDirectory, assertUnlinkedPath, workspaceRoot } from '../tools/development-paths.mjs';

const originalRequest = '  🔔 종소리가 들려야 한다.\r\n빛은 자유롭게 정해.  ';
const requirement = { id: 'bell', kind: 'required', text: 'A bell must be audible.', evidence: { modalities: ['audio'] } };
const blank = text => ({ requestId: randomUUID(), genre: 'film', inputMode: 'blank', originalRequest: text, requirements: [requirement], targetSeconds: 8 });
const mapping = (sourceRequestId, fields) => ({ sourceRequestId, kind: 'required', requirementIds: ['bell'], ...fields });
const story = { title: '창문의 종', synopsis: '창문 옆에서 종이 울린다.', bible: 'A room with a bell by the window.', script: 'A bell rings beside the window.', endingPrompt: 'Light rests on the still bell.', characters: [],
  locations: [{ id: 'room', name: '방', description: 'A room with a window and bell.' }], beats: [{ id: 'ring', title: '종', description: 'A bell rings.', cause: 'A breeze moves the bell.', result: 'The bell rests.', weight: 1, characterIds: [], locationId: 'room' }] };
const plan = { shots: [{ id: 'one', beatId: 'ring', characterIds: [], locationId: 'room', prompt: 'A bell moves beside the window.', duration: 8,
  startState: 'The bell is still.', action: 'A breeze rings the bell.', endState: 'The bell rests.', dialogue: [], sound: { effects: 'A bell rings.' } }] };

async function fixture(t) {
  const root = await ensureDevelopmentDirectory(workspaceRoot, 'runs', 'director-mcp-b-audit-followup-2026-10-22', 'quote-authoring-tests');
  const directory = await mkdtemp(join(root, 'quote-')), calls = [];
  const forbidden = name => () => { calls.push(name); throw Error('Quote attribution must not run inference or media generation.'); };
  const settings = { dataDir: directory, runtime: { generate: forbidden('runtime-generate'), status: forbidden('runtime-status') }, modelState: forbidden('model-state'),
    execution: { snapshot: forbidden('snapshot'), ensure: forbidden('ensure'), generate: forbidden('generate'), export: forbidden('export') },
    production: { start: forbidden('production'), catalog: forbidden('production-catalog') } };
  let service = await createDirectorService(settings);
  t.after(async () => { await service.close(); await assertUnlinkedPath(root, directory); await rm(directory, { recursive: true, force: true }); });
  return { get authoring() { return service.mcpAuthoring; }, calls, async restart() { await service.close(); service = await createDirectorService(settings); } };
}

test('quote-authored create plan and replay retain raw input but persist canonical spans across restart', async t => {
  const f = await fixture(t), initial = blank(originalRequest);
  initial.requestInterpretation = { mappings: [mapping(initial.requestId, { quote: originalRequest })] };
  const created = await f.authoring.create(initial), id = created.project.id, fingerprint = created.project.requestTrace.fingerprint;
  assert.equal(created.project.requestTrace.complete, true);
  assert.equal(created.project.authoring.originalRequest, originalRequest);
  assert.deepEqual(created.project.authoring.requestInterpretation.mappings, [mapping(initial.requestId, { start: 0, end: originalRequest.length })]);
  assert.deepEqual(f.authoring.request(initial.requestId, { includeInput: true }).authoredInput, initial);
  const legacy = { requestId: randomUUID(), expectedRevision: 1, story, plan,
    requestInterpretation: { mappings: [mapping(initial.requestId, { start: 0, end: originalRequest.length })] } };
  const saved = await f.authoring.save(id, legacy);
  assert.equal(saved.project.requestTrace.fingerprint, fingerprint);
  assert.equal(saved.project.authoring.planRequestTrace.fingerprint, fingerprint);
  const quoted = { requestId: randomUUID(), expectedRevision: 2, requestInterpretation: initial.requestInterpretation };
  const again = await f.authoring.save(id, quoted);
  assert.equal(again.project.requestTrace.fingerprint, fingerprint);
  assert.deepEqual(again.project.story, saved.project.story); assert.deepEqual(again.project.plan, saved.project.plan);
  assert.deepEqual(f.authoring.request(quoted.requestId, { includeInput: true }).authoredInput, quoted);
  assert.equal((await f.authoring.save(id, quoted)).reused, true);
  await f.restart(); assert.deepEqual(f.authoring.get(id).project, again.project);
  assert.equal((await f.authoring.save(id, quoted)).reused, true);
  await assert.rejects(f.authoring.save(id, { ...quoted, requestInterpretation: legacy.requestInterpretation }), { statusCode: 409 });
  assert.deepEqual(f.calls, []);
});

test('ambiguous absent or conflicting quote saves preserve the current draft and leave no authored mutation receipt', async t => {
  const f = await fixture(t), initial = blank('종소리, 종소리.'), created = await f.authoring.create(initial), id = created.project.id;
  const before = f.authoring.get(id);
  for (const selector of [{ quote: '종소리' }, { quote: '다른 소리' }, { quote: '종소리', occurrence: 2, start: 0, end: 3 }]) {
    const input = { requestId: randomUUID(), expectedRevision: 1, story, plan, requestInterpretation: { mappings: [mapping(initial.requestId, selector)] } };
    await assert.rejects(f.authoring.save(id, input), error => error.code === 'director_mcp_request_mapping_invalid');
    assert.deepEqual(f.authoring.get(id), before);
    assert.throws(() => f.authoring.request(input.requestId), { statusCode: 404 });
  }
  const valid = { requestId: randomUUID(), expectedRevision: 1, requestInterpretation: { mappings: [mapping(initial.requestId, { quote: '종소리', occurrence: 2 })] } };
  const partial = await f.authoring.save(id, valid);
  assert.equal(partial.project.revision, 2); assert.equal(partial.project.requestTrace.complete, false);
  assert.deepEqual(partial.project.requestTrace.uncovered.map(row => row.text), ['종소리,', '.']);
  await f.restart(); assert.deepEqual(f.authoring.get(id).project, partial.project); assert.deepEqual(f.calls, []);
});

test('subsequent instruction quotes resolve within their retained source while preserving initial text and replay history', async t => {
  const f = await fixture(t), initial = blank('종소리는 유지해.');
  initial.requestInterpretation = { mappings: [mapping(initial.requestId, { quote: initial.originalRequest })] };
  const created = await f.authoring.create(initial), id = created.project.id;
  const next = { requestId: randomUUID(), expectedRevision: 1, userInstruction: '종소리는 유지해.\r\n영상은 어둡게.', reason: 'Keep the sound and add a night condition.',
    requirements: [requirement, { id: 'night', kind: 'required', text: 'The image is dark.', evidence: { modalities: ['pixels'] } }] };
  next.requestInterpretation = { mappings: [mapping(initial.requestId, { quote: initial.originalRequest }), mapping(next.requestId, { quote: '종소리는 유지해.' }),
    { sourceRequestId: next.requestId, quote: '영상은 어둡게.', kind: 'required', requirementIds: ['night'] }] };
  const saved = await f.authoring.requirementsSave(id, next);
  assert.equal(saved.project.requestTrace.complete, true); assert.equal(saved.project.authoring.originalRequest, initial.originalRequest);
  assert.deepEqual(saved.project.requestTrace.sources.map(row => row.text), [initial.originalRequest, next.userInstruction]);
  assert.equal(saved.project.authoring.requestInterpretation.mappings[2].start, next.userInstruction.indexOf('영상'));
  assert.deepEqual(f.authoring.request(next.requestId, { includeInput: true }).authoredInput, next);
  await f.restart(); assert.deepEqual(f.authoring.get(id).project, saved.project);
  assert.equal((await f.authoring.requirementsSave(id, next)).reused, true); assert.deepEqual(f.calls, []);
});
