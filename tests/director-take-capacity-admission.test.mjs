import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { directorTakeCapacityAdmission, directorQueueTakeCapacityAdmission, directorCompleteTakeCapacityAdmission,
  preflightDirectorTakeFramePairs, preflightDirectorBlindFrames } from '../backend/director-take-boundary-inspector.mjs';
import { createDirectorTakeInspector } from '../backend/director-take-inspector.mjs';

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const cap = Object.freeze({ kind: 'native-template-tokenize', rejectBeforeGeneration: true, capacityOnly: true });
const model = { id: 'selected-vision', provider: 'managed', context: 4096, sha256: 'a'.repeat(64) };
const caller = args => Object.fromEntries(['modelId', 'messages', 'schema', 'maxTokens', 'reasoningTokens', 'samplingProfile', 'cpuOnly', 'reserveImageTokens'].map(key => [key, args[key]]));
function nativeReceipt(args, selected = model) {
  const outputTokens = args.maxTokens, visionReservedTokens = args.reserveImageTokens, textTokens = 8;
  return { kind: 'native-template-tokenize', admitted: true, semanticApproval: false, pixelApproval: false,
    model: { id: selected.id, sha256: selected.sha256, context: Math.min(16384, selected.context) }, inputDigest: hash(caller(args)), requestDigest: 'b'.repeat(64),
    measurement: { contextTokens: Math.min(16384, selected.context), textTokens, visionReservedTokens, outputTokens,
      totalTokens: textTokens + visionReservedTokens + outputTokens + 32 } };
}
const overflow = { code: 'director_take_inspection_context_too_large', statusCode: 413 };

test('only exact queued managed capacity receipts admit an estimated overflow; default, forged and unsupported collectors fail closed', async () => {
  assert.throws(() => preflightDirectorTakeFramePairs(model), overflow);
  assert.throws(() => preflightDirectorTakeFramePairs(model, {}), overflow);
  for (const runtime of [{}, { admit() {}, contextAdmission: { ...cap, capacityOnly: false } }, { admit() {}, contextAdmission: { kind: 'estimate', rejectBeforeGeneration: true, capacityOnly: true } }])
    assert.throws(() => preflightDirectorTakeFramePairs(model, directorTakeCapacityAdmission(runtime)), overflow);
  const calls = [], runtime = { contextAdmission: cap, async admit(args) { calls.push(structuredClone(caller(args))); return nativeReceipt(args); } };
  const admission = directorTakeCapacityAdmission(runtime);
  assert.throws(() => preflightDirectorTakeFramePairs({ ...model, provider: 'comfy' }, admission), overflow);
  preflightDirectorTakeFramePairs(model, admission);
  assert.equal(calls.length, 0, 'sync preflight only queues complete input');
  const receipts = await directorCompleteTakeCapacityAdmission(admission);
  assert.equal(calls.length, 1); assert.equal(calls[0].reserveImageTokens, 2048); assert.equal(calls[0].maxTokens, 1200);
  assert.equal(calls[0].reasoningTokens, 0); assert.equal(calls[0].samplingProfile, 'grounded'); assert.equal(calls[0].cpuOnly, false);
  assert.match(calls[0].messages[1].content, /frozenObservationFacts/); assert.match(calls[0].messages[1].content, /correction/);
  assert.equal(calls[0].messages.some(message => Array.isArray(message.content)), false, 'preflight reserves images without invented pixels');
  assert.equal(receipts[0].semanticApproval, false); assert.equal(receipts[0].pixelApproval, false);
  const fit = directorTakeCapacityAdmission(runtime); preflightDirectorTakeFramePairs({ ...model, context: 16384 }, fit);
  assert.deepEqual(await directorCompleteTakeCapacityAdmission(fit), []); assert.equal(calls.length, 1, 'fit requests do not invoke native capacity');
});

test('capacity receipt binding rejects altered full input, model, context, output, image reservation and approval flags', async () => {
  const mutations = [r => { r.inputDigest = 'c'.repeat(64); }, r => { r.model.id = 'substitute'; }, r => { r.model.sha256 = 'c'.repeat(64); },
    r => { r.model.context += 1; }, r => { r.measurement.contextTokens += 1; }, r => { r.measurement.outputTokens -= 1; },
    r => { r.measurement.visionReservedTokens = 0; }, r => { r.measurement.totalTokens += 1; }, r => { r.measurement.totalTokens = 5000; },
    r => { r.semanticApproval = true; }, r => { r.pixelApproval = true; }, r => { delete r.requestDigest; }];
  for (const mutate of mutations) {
    const runtime = { contextAdmission: cap, async admit(args) { const receipt = nativeReceipt(args); mutate(receipt); return receipt; } };
    const admission = directorTakeCapacityAdmission(runtime); preflightDirectorTakeFramePairs(model, admission);
    await assert.rejects(directorCompleteTakeCapacityAdmission(admission), overflow);
  }
  const actualOverflow = Object.assign(new Error('Native complete input is over context.'), { code: 'ai-context-too-large', statusCode: 400 });
  const admission = directorTakeCapacityAdmission({ contextAdmission: cap, async admit() { throw actualOverflow; } });
  preflightDirectorTakeFramePairs(model, admission);
  await assert.rejects(directorCompleteTakeCapacityAdmission(admission), error => error === actualOverflow);
});

test('one and two image reservations and cancellation preserve complete queued input without any completion', async () => {
  const openingModel = { ...model, id: 'selected-opening', context: 2048 };
  const calls = [], runtime = { contextAdmission: cap, async admit(args) { calls.push(caller(args)); return nativeReceipt(args, args.modelId === openingModel.id ? openingModel : model); } };
  const admission = directorTakeCapacityAdmission(runtime);
  preflightDirectorBlindFrames(openingModel, { count: 1, openingScene: true, capacityAdmission: admission });
  preflightDirectorBlindFrames(model, { count: 2, capacityAdmission: admission });
  await directorCompleteTakeCapacityAdmission(admission);
  assert.deepEqual(calls.map(item => item.reserveImageTokens), [1024, 2048]); assert.deepEqual(calls.map(item => item.maxTokens), [700, 1200]);
  const controller = new AbortController(), cancelled = directorTakeCapacityAdmission(runtime, { signal: controller.signal });
  preflightDirectorTakeFramePairs(model, cancelled); controller.abort();
  await assert.rejects(directorCompleteTakeCapacityAdmission(cancelled), { name: 'AbortError' }); assert.equal(calls.length, 2);
});

test('full current input and correction are frozen before admission and unknown fields are never projected away', async () => {
  const source = { originalStory: 'A new animal remains beside a tree.', originalEnding: 'The same animal sleeps.', human: { opaque: ['정확한 사용자 원문'] }, negative: { passed: false }, correction: 'Keep the observed failed verdict.' };
  const request = { messages: [{ role: 'system', content: 'Compare every complete current fact.' }, { role: 'user', content: JSON.stringify(source) }],
    schema: { type: 'object', properties: { passed: { type: 'boolean' } }, required: ['passed'], additionalProperties: false }, maxTokens: 700, reserveImageTokens: 0 };
  const before = structuredClone(request), calls = [];
  const admission = directorTakeCapacityAdmission({ contextAdmission: cap, async admit(args) { calls.push(caller(args)); return nativeReceipt(args); } });
  directorQueueTakeCapacityAdmission(admission, model, request, Object.assign(new Error('estimated overflow'), overflow));
  request.messages[1].content = 'forged after queue'; request.schema.required = [];
  await directorCompleteTakeCapacityAdmission(admission);
  assert.deepEqual(calls[0].messages, before.messages); assert.deepEqual(calls[0].schema, before.schema);
  assert.deepEqual(JSON.parse(calls[0].messages[1].content), source);
});

test('async inspector preflight drains capacity before media and returns only diagnostic receipts for complete selected requests', async () => {
  const selected = { ...model, context: 4096, installed: true, vision: { installed: true } }, calls = [];
  const forbidden = () => { throw new Error('No media or completion is allowed in capacity preflight.'); };
  const runtime = { contextAdmission: cap, generate: forbidden, async admit(args) { calls.push(caller(args)); return nativeReceipt(args, selected); } };
  const inspector = createDirectorTakeInspector({ runtime, modelState: async () => ({ ready: true, models: [selected] }), probeTake: forbidden, extractFrame: forbidden, readSourceImage: forbidden });
  const project = { modelId: selected.id, analysisModelId: selected.id, story: { script: 'Wind moves across an empty field.', endingPrompt: 'Clouds remain above the field.', characters: [], locations: [] },
    plan: { shots: [{ id: 'field', duration: 10, characterIds: [], action: 'Wind moves across an empty field.', endState: 'The field remains empty.' }] } };
  const before = structuredClone(project), report = await inspector.preflight(project, 'owned');
  assert.ok(calls.length >= 2); assert.equal(report.capacityReceipts.length, calls.length);
  assert.ok(calls.some(item => item.maxTokens === 2100 && item.reserveImageTokens === 1024));
  assert.ok(calls.some(item => item.maxTokens === 1200 && item.reserveImageTokens === 2048));
  assert.deepEqual(project, before); assert.equal(Object.hasOwn(report, 'passed'), false);
  assert.ok(report.capacityReceipts.every(item => item.semanticApproval === false && item.pixelApproval === false));
});
