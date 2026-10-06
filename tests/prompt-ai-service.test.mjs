import test from 'node:test';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readdir } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { createPromptAiService, normalizePromptAiInput } from '../backend/prompt-ai.mjs';
import { candidateSchema, promptOnlyCandidateSchema, reviewSchema, protectedPromptPhrases } from '../backend/prompt-ai-workflow.mjs';
import { validateCandidate, candidateMessages, reviewMessages, normalizeReview, sourceEditSchema, sourceEditMessages, normalizeSourceEdits, materialReviewSchema } from '../backend/prompt-ai-workflow.mjs';

const defaultIds = ['fixture-writer-a', 'fixture-writer-b'];
const completed = run => !['queued', 'running'].includes(run.status);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(read, predicate = completed) {
  const start = Date.now();
  while (Date.now() - start < 5000) { const value = await read(); if (predicate(value)) return value; await sleep(5); }
  throw new Error('AI fixture did not reach the expected state.');
}
function fakeRuntime(responder, options = {}) {
  const calls = [], prep = [];
  let selected = [...defaultIds];
  return {
    calls, prep,
    async status() { return { ready: options.ready !== false, status: 'ready', defaultModelIds: selected, selectedModelIds: selected, models: defaultIds.map(id => ({ id, family: options.sameFamily ? 'same-family' : id, installed: true })) }; },
    async setPreferences({ modelIds }) { selected = [...modelIds]; return this.status(); },
    async prepare(value) { prep.push(value); return { status: 'preparing', ready: false }; },
    async cancelPreparation() { prep.push('cancel'); },
    async generate(args) {
      calls.push(args);
      if (responder) {
        const result = await responder(args, calls.length);
        if (result !== undefined) return result;
      }
      if (args.schema === reviewSchema) return { summary: 'Checked user intent.', issues: [] };
      const request = JSON.parse(args.messages.at(-1).content);
      return { positive: `A quiet mountain landscape, ${request.input.requiredPhrases.join(', ')}`.replace(/, $/, ''), negative: '', summary: `Candidate from ${args.modelId}` };
    },
    async close() {},
  };
}
async function fixture(t, runtime = fakeRuntime()) {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'awiw-prompt-ai-'));
  let service = await createPromptAiService({ dataDir, runtime });
  t.after(async () => { await service?.close(); await rm(dataDir, { recursive: true, force: true }); });
  const request = (method, route, body) => service.handle({ method, path: '/api/prompts/ai/' + route, body });
  return {
    dataDir, runtime, request,
    call: async (method, route, body) => (await request(method, route, body)).data,
    restart: async (nextRuntime = runtime, beforeStart) => { await service.close(); service = null; await beforeStart?.(); service = await createPromptAiService({ dataDir, runtime: nextRuntime }); },
    close: async () => { await service.close(); service = null; },
    get service() { return service; },
  };
}
const draft = { kind: 'draft', topic: '고요한 산 풍경', outputFormat: 'natural', language: 'ko' };

test('three candidates receive reciprocal reviews and remain unselected after SQLite restart', async t => {
  const f = await fixture(t), response = await f.request('POST', 'runs', draft);
  assert.equal(response.status, 202);
  const run = await until(() => f.call('GET', 'runs/' + response.data.id));
  assert.equal(run.status, 'complete'); assert.equal(run.completedStages, 9); assert.equal(run.totalStages, 9);
  assert.equal(run.candidates.length, 3); assert.equal(run.selectedCandidateId, undefined);
  assert.deepEqual(f.runtime.calls.map(call => call.modelId), [defaultIds[0], defaultIds[0], defaultIds[1], defaultIds[1], defaultIds[1], defaultIds[0]]);
  assert.ok(f.runtime.calls.slice(0, 3).every(call => call.schema === candidateSchema));
  assert.ok(f.runtime.calls.slice(0, 3).every(call => !JSON.parse(call.messages[1].content).candidate));
  assert.ok(run.candidates.every(candidate => candidate.status === 'ready' && candidate.original && !candidate.repairAttempted && candidate.timings.reviewing.elapsedMs >= 0));
  await f.restart(); assert.deepEqual(await f.call('GET', 'runs/' + run.id), run);
  assert.ok(!(await readdir(f.dataDir)).includes('prompts.sqlite3'), 'AI results never create or overwrite the editor state');
  assert.equal((await f.call('GET', 'runs')).items[0].candidateCount, 3);
});

test('later candidates receive bounded sibling context without modifying the immutable user input or adding generation stages', async t => {
  const f = await fixture(t), created = await f.call('POST', 'runs', draft);
  const run = await until(() => f.call('GET', 'runs/' + created.id));
  const requests = f.runtime.calls.slice(0, 3).map(call => JSON.parse(call.messages.at(-1).content));
  assert.deepEqual(requests[0].previousSiblingCandidates, []);
  assert.equal(requests[1].previousSiblingCandidates.length, 1); assert.equal(requests[2].previousSiblingCandidates.length, 2);
  assert.deepEqual(requests[2].previousSiblingCandidates, run.candidates.slice(0, 2).map(candidate => ({ positive: candidate.original.positive, negative: candidate.original.negative })));
  assert.ok(requests.every(request => /not just paraphrased wording/.test(request.variationRule) && /fixed framing/.test(request.variationRule)));
  assert.equal(run.input.previousSiblingCandidates, undefined); assert.equal(run.totalStages, 9); assert.equal(f.runtime.calls.length, 6);
  const examples = f.runtime.calls.slice(0, 3).map(call => JSON.parse(call.messages[2].content).positive);
  assert.equal(new Set(examples).size, 3); assert.match(examples[0], /balanced/); assert.match(examples[1], /close view/); assert.match(examples[2], /wider view/);
});

test('deterministic exact-phrase checks cause only one bounded repair and preserve the original', async t => {
  const runtime = fakeRuntime((args, number) => number === 1 ? { positive: 'A mountain landscape', negative: '', summary: 'Original' } : undefined);
  const f = await fixture(t, runtime), created = await f.call('POST', 'runs', { ...draft, requiredPhrases: ['blue hour'] });
  const run = await until(() => f.call('GET', 'runs/' + created.id));
  assert.equal(run.status, 'complete'); assert.equal(runtime.calls.length, 7);
  const candidate = run.candidates[0];
  assert.equal(candidate.original.positive, 'A mountain landscape'); assert.match(candidate.positive, /blue hour/);
  assert.equal(candidate.repairAttempted, true); assert.equal(candidate.repair.accepted, true); assert.equal(candidate.validation.valid, true);
  assert.equal(run.candidates.filter(candidate => candidate.repairAttempted).length, 1);
});

test('an invalid correction keeps the original available and cannot trigger an endless review loop', async t => {
  const runtime = fakeRuntime(args => {
    const request = JSON.parse(args.messages.at(-1).content);
    if (args.schema === reviewSchema) return { summary: 'Consider a change.', issues: [{ kind: 'unsupported_addition', field: 'positive', evidence: 'quiet', description: 'This adjective was not requested.', suggestion: 'Remove quiet.' }] };
    if (request.task.startsWith('Make one bounded')) return { positive: 'A different scene', negative: '', summary: 'Loses the required phrase' };
    return { positive: 'A quiet mountain landscape', negative: '', summary: 'Missing the exact phrase' };
  });
  const f = await fixture(t, runtime), created = await f.call('POST', 'runs', { ...draft, requiredPhrases: ['blue hour'] });
  const run = await until(() => f.call('GET', 'runs/' + created.id));
  assert.equal(run.status, 'partial'); assert.equal(runtime.calls.length, 9);
  assert.ok(run.candidates.every(candidate => candidate.positive === candidate.original.positive && !candidate.repair.accepted && candidate.status === 'needs_attention'));
});

test('semantic peer criticism stays advisory and cannot erase requested negative exclusions', async t => {
  const runtime = fakeRuntime(args => args.schema === reviewSchema
    ? { summary: 'A mistaken semantic criticism.', issues: [{ kind: 'conflict', field: 'negative', evidence: 'people, text', description: 'These should not be excluded.', suggestion: 'Replace the negative prompt with an empty string.' }] }
    : { positive: 'quiet forest, soft daylight', negative: 'people, text', summary: 'An empty forest' });
  const f = await fixture(t, runtime), created = await f.call('POST', 'runs', { ...draft, topic: 'A quiet forest without people or text', outputFormat: 'tags' });
  const run = await until(() => f.call('GET', 'runs/' + created.id));
  assert.equal(runtime.calls.length, 6); assert.equal(run.status, 'complete');
  assert.ok(run.candidates.every(candidate => candidate.negative === 'people, text' && candidate.review.advisory && candidate.review.issues[0].actionable && !candidate.repairAttempted));
});

test('deterministic repair excludes peer advice and only changes the field with a validation failure', async t => {
  const runtime = fakeRuntime(args => {
    const request = JSON.parse(args.messages.at(-1).content);
    if (args.schema === reviewSchema) return { summary: 'Mistaken opinion.', issues: [{ kind: 'conflict', field: 'negative', evidence: 'people, text', description: 'Remove exclusions.', suggestion: 'Clear the negative prompt.' }] };
    if (request.task.startsWith('Make one bounded')) {
      assert.equal(request.review, undefined); assert.match(request.task, /ONLY the listed deterministic/);
      return { positive: 'quiet forest, blue hour', negative: '', summary: 'Attempted unrelated changes' };
    }
    return { positive: 'quiet forest', negative: 'people, text', summary: 'Forest without people or text' };
  });
  const f = await fixture(t, runtime), created = await f.call('POST', 'runs', { ...draft, requiredPhrases: ['blue hour'] });
  const run = await until(() => f.call('GET', 'runs/' + created.id));
  assert.equal(runtime.calls.length, 9); assert.equal(run.status, 'complete');
  assert.ok(run.candidates.every(candidate => candidate.positive.includes('blue hour') && candidate.negative === 'people, text' && candidate.summary === candidate.original.summary));
  assert.deepEqual(run.candidates[0].repair.repairedFields, ['positive']);
  assert.equal(run.candidates[0].repair.proposal.negative, '', 'The unaccepted field change remains inspectable.');
});

test('a critic cannot cause repairs with fabricated evidence', async t => {
  const runtime = fakeRuntime(args => args.schema === reviewSchema ? { summary: 'Advisory only.', issues: [{ kind: 'unsupported_addition', field: 'positive', evidence: 'an invented spaceship', description: 'Remove spaceship.', suggestion: 'Remove spaceship.' }] } : undefined);
  const f = await fixture(t, runtime), created = await f.call('POST', 'runs', draft);
  const run = await until(() => f.call('GET', 'runs/' + created.id));
  assert.equal(runtime.calls.length, 6); assert.equal(run.status, 'complete');
  assert.ok(run.candidates.every(candidate => candidate.review.issues[0].actionable === false && !candidate.repairAttempted));
});

test('tag punctuation failures remain visible after the single correction attempt', async t => {
  const runtime = fakeRuntime(args => args.schema === candidateSchema ? { positive: '(mountain, blue hour', negative: '', summary: 'Broken tags' } : undefined);
  const f = await fixture(t, runtime), created = await f.call('POST', 'runs', { ...draft, outputFormat: 'tags' });
  const run = await until(() => f.call('GET', 'runs/' + created.id));
  assert.equal(run.status, 'partial'); assert.equal(runtime.calls.length, 9);
  assert.ok(run.candidates.every(candidate => candidate.validation.issues.some(issue => issue.code === 'tag_syntax') && candidate.repairAttempted));
});

test('Korean copied into an English output is repaired while literal Korean phrases and Latin names remain valid', async t => {
  const runtime = fakeRuntime((args, number) => number === 1 ? { positive: '고요한 산 풍경', negative: '', summary: '한국어 원문 복사' } : undefined);
  const f = await fixture(t, runtime), created = await f.call('POST', 'runs', draft);
  const run = await until(() => f.call('GET', 'runs/' + created.id));
  assert.equal(runtime.calls.length, 7); assert.equal(run.candidates[0].repairAttempted, true);
  assert.equal(run.candidates[0].original.positive, '고요한 산 풍경'); assert.match(run.candidates[0].positive, /mountain/);
  assert.equal(run.status, 'complete');
  assert.equal(validateCandidate({ positive: 'Björk near a café, 한글 표지, <lora:한글모델:0.8>', negative: '' }, { outputFormat: 'natural', requiredPhrases: ['한글 표지'] }).valid, true);
  assert.equal(validateCandidate({ positive: 'A quiet mountain', negative: '네온사인' }, { outputFormat: 'natural', requiredPhrases: [] }).issues[0].code, 'english_output_required');
  const prompt = JSON.parse(runtime.calls[0].messages.at(-1).content);
  assert.equal(prompt.input.outputLanguage, 'English'); assert.equal(prompt.input.summaryLanguage, 'Korean');
});

test('candidate directions stay subordinate to fixed framing and the critic compares actions, entities, time and exclusions', () => {
  const input = { ...draft, topic: 'At dusk a child releases a paper boat. Fixed close-up; no birds.', requiredPhrases: [], positive: '', negative: '', feedback: '' };
  const requests = [0, 1, 2].map(index => candidateMessages(input, index));
  const approaches = requests.map(messages => JSON.parse(messages.at(-1).content).approach);
  assert.match(approaches[0], /Balanced scene/); assert.match(approaches[1], /Subject detail/); assert.match(approaches[2], /Environment/);
  assert.ok(requests.every(messages => /Explicit user framing always overrides/.test(messages[0].content)));
  assert.match(approaches[1], /If framing is fixed, retain it/); assert.match(approaches[2], /If framing is fixed, retain it/);
  const candidate = { positive: 'At noon a child retrieves a paper boat.', negative: 'birds' };
  const messages = reviewMessages(input, candidate), instruction = messages[0].content;
  assert.match(instruction, /exact action and object state/); assert.match(instruction, /entities and who acts on what/); assert.match(instruction, /before\/after order/);
  assert.match(instruction, /Check exclusions in negative/); assert.match(instruction, /Do not flag compatible unspecified/);
  const referenceReview = JSON.parse(messages.at(-2).content);
  assert.ok(referenceReview.issues.some(issue => issue.kind === 'conflict' && issue.evidence === 'carries a red kite'));
  const actionFinding = normalizeReview({ summary: 'The action changed.', issues: [{ kind: 'conflict', field: 'positive', evidence: 'retrieves a paper boat', description: 'Retrieving is not releasing.', suggestion: 'Restore the child releasing the boat.' }] }, candidate, input);
  assert.equal(actionFinding.issues[0].actionable, true);
});

test('generation and reviewer failures retain the candidates that were produced', async t => {
  const runtime = fakeRuntime((args, number) => {
    if (number === 1) throw new Error('Fixture writer unavailable');
    if (args.schema === reviewSchema && args.modelId === defaultIds[0]) throw new Error('Fixture reviewer unavailable');
  });
  const f = await fixture(t, runtime), created = await f.call('POST', 'runs', draft);
  const run = await until(() => f.call('GET', 'runs/' + created.id));
  assert.equal(run.status, 'partial'); assert.equal(run.completedStages, 9);
  assert.equal(run.candidates[0].status, 'failed'); assert.match(run.candidates[0].error, /writer unavailable/);
  assert.equal(run.candidates[1].status, 'ready'); assert.equal(run.candidates[2].status, 'needs_attention');
  assert.match(run.candidates[2].review.error, /reviewer unavailable/); assert.ok(run.candidates[2].positive);
});

test('malformed structured output is a failed candidate, never trusted as an editor result', async t => {
  const runtime = fakeRuntime(() => ({ positive: 42, negative: '', summary: '' }));
  const f = await fixture(t, runtime), created = await f.call('POST', 'runs', draft);
  const run = await until(() => f.call('GET', 'runs/' + created.id));
  assert.equal(run.status, 'failed'); assert.ok(run.candidates.every(candidate => !candidate.positive));
  assert.equal(runtime.calls.length, 3);
});

test('cancel preserves a completed candidate and stops later model requests', async t => {
  const runtime = fakeRuntime((args, number) => number === 2 ? new Promise((resolve, reject) => args.signal.addEventListener('abort', () => reject(Object.assign(new Error('Stopped'), { name: 'AbortError' })), { once: true })) : undefined);
  const f = await fixture(t, runtime), created = await f.call('POST', 'runs', draft);
  await until(async () => runtime.calls.length, count => count === 2);
  const stopping = await f.call('POST', 'runs/' + created.id + '/cancel', {});
  assert.equal(stopping.cancelRequested, true);
  const run = await until(() => f.call('GET', 'runs/' + created.id));
  assert.equal(run.status, 'canceled'); assert.ok(run.candidates[0].positive); assert.equal(runtime.calls.length, 2);
  assert.equal((await f.call('POST', 'runs/' + created.id + '/cancel', {})).status, 'canceled');
});

test('queued jobs are individually cancellable and never run after cancellation', async t => {
  const runtime = fakeRuntime(args => new Promise((resolve, reject) => args.signal.addEventListener('abort', () => reject(new Error('Stopped')), { once: true })));
  const f = await fixture(t, runtime), first = await f.call('POST', 'runs', draft), second = await f.call('POST', 'runs', draft);
  assert.equal(second.status, 'queued');
  const status = await f.call('GET', 'status'); assert.equal(status.activeRun.id, first.id);
  assert.equal((await f.call('POST', 'runs/' + second.id + '/cancel', {})).status, 'canceled');
  await f.call('POST', 'runs/' + first.id + '/cancel', {}); await until(() => f.call('GET', 'runs/' + first.id));
  assert.equal(runtime.calls.length, 1);
});

test('shutdown stops active inference and retains queued work as interrupted without automatic replay', async t => {
  const runtime = fakeRuntime(args => new Promise((resolve, reject) => args.signal.addEventListener('abort', () => reject(new Error('Stopped for shutdown')), { once: true })));
  const f = await fixture(t, runtime), active = await f.call('POST', 'runs', draft), queued = await f.call('POST', 'runs', draft);
  const nextRuntime = fakeRuntime(); await f.restart(nextRuntime);
  assert.equal((await f.call('GET', 'runs/' + active.id)).status, 'interrupted');
  assert.equal((await f.call('GET', 'runs/' + queued.id)).status, 'interrupted');
  assert.equal((await f.call('GET', 'status')).activeRun, null); assert.equal(nextRuntime.calls.length, 0);
});

test('the queue stays bounded while existing work remains available and cancellable', async t => {
  const runtime = fakeRuntime(args => new Promise((resolve, reject) => args.signal.addEventListener('abort', () => reject(new Error('Stopped')), { once: true })));
  const f = await fixture(t, runtime), runs = [];
  for (let index = 0; index < 4; index++) runs.push(await f.call('POST', 'runs', draft));
  await assert.rejects(f.call('POST', 'runs', draft), error => error.statusCode === 409);
  assert.equal((await f.call('GET', 'runs')).items.length, 4);
  for (const run of runs.slice(1)) await f.call('POST', 'runs/' + run.id + '/cancel', {});
  await f.call('POST', 'runs/' + runs[0].id + '/cancel', {}); await until(() => f.call('GET', 'runs/' + runs[0].id));
  assert.equal(runtime.calls.length, 1);
});

test('restart marks unfinished persisted work interrupted without replaying it', async t => {
  const f = await fixture(t), created = await f.call('POST', 'runs', draft);
  const run = await until(() => f.call('GET', 'runs/' + created.id));
  const nextRuntime = fakeRuntime();
  await f.restart(nextRuntime, () => {
    const db = new DatabaseSync(path.join(f.dataDir, 'prompt-ai.sqlite3'));
    run.status = 'running'; run.phase = 'reviewing'; run.completedStages = 3; run.finishedAt = ''; run.candidates[0].status = 'reviewing';
    db.prepare('UPDATE prompt_ai_runs SET status=?,payload=? WHERE id=?').run(run.status, JSON.stringify(run), run.id); db.close();
  });
  const restored = await f.call('GET', 'runs/' + run.id);
  assert.equal(restored.status, 'interrupted'); assert.equal(restored.candidates[0].status, 'needs_attention');
  assert.equal(restored.candidates[0].positive, run.candidates[0].positive); assert.equal(nextRuntime.calls.length, 0);
});

test('refinement uses edited current content, returns one candidate, and preserves the input snapshot and lineage', async t => {
  const f = await fixture(t), created = await f.call('POST', 'runs', draft), previous = await until(() => f.call('GET', 'runs/' + created.id));
  const body = { kind: 'refine', topic: 'Original topic', feedback: 'Change daylight to blue hour', positive: 'User edited content with selected materials', negative: 'no cars', requiredPhrases: ['blue hour'], previousRunId: previous.id, selectedCandidateId: previous.candidates[1].id };
  const refined = await f.call('POST', 'runs', body); body.requiredPhrases.push('not part of the snapshot'); body.positive = 'mutated outside the service';
  const run = await until(() => f.call('GET', 'runs/' + refined.id));
  assert.equal(run.candidates.length, 1); assert.equal(run.totalStages, 3); assert.equal(run.status, 'complete');
  assert.equal(run.input.positive, 'User edited content with selected materials'); assert.deepEqual(run.input.requiredPhrases, ['blue hour']);
  const request = JSON.parse(f.runtime.calls[6].messages.at(-1).content);
  assert.equal(request.input.positive, run.input.positive); assert.equal(request.input.negative, 'no cars'); assert.match(request.task, /Current edits/);
  assert.deepEqual(await f.call('GET', 'runs/' + previous.id), previous);
  assert.equal(request.input.previousCandidates.length, 1); assert.equal(request.input.previousCandidates[0].id, body.selectedCandidateId);
});

test('single-prompt tools persist their purpose, use constrained output, and retain exclusions without a negative field', async t => {
  const runtime = fakeRuntime(args => args.schema === reviewSchema
    ? { summary: 'Exclusions remain in the single prompt.', issues: [] }
    : { positive: 'A quiet forest at dawn, without people or buildings.', negative: '', summary: 'A cleaned prompt.' });
  const f = await fixture(t, runtime);
  for (const operation of ['convert', 'enhance', 'cleanup']) {
    const created = await f.call('POST', 'runs', { kind: 'refine', promptOnly: true, operation, positive: 'Quiet forest, quiet forest at dawn. No people or buildings.', outputFormat: 'natural', language: 'ko' });
    const run = await until(() => f.call('GET', 'runs/' + created.id));
    assert.equal(run.status, 'complete'); assert.equal(run.candidates.length, 1);
    assert.equal(run.input.promptOnly, true); assert.equal(run.input.operation, operation);
    assert.equal(run.candidates[0].negative, ''); assert.match(run.candidates[0].positive, /without people or buildings/);
    const calls = runtime.calls.slice(-2), generation = calls[0], review = calls[1];
    assert.equal(generation.schema, promptOnlyCandidateSchema);
    assert.deepEqual(generation.schema.properties.negative.enum, ['']);
    const request = JSON.parse(generation.messages.at(-1).content);
    assert.equal(request.input.operation, operation); assert.equal(request.input.promptOnly, true);
    assert.match(review.messages[0].content, /empty negative field is required/);
    assert.match(review.messages[0].content, new RegExp('Requested operation: ' + operation));
    assert.match(review.messages[0].content, /current draft after applying the explicit feedback/);
    assert.ok(generation.messages.filter(m => m.role === 'assistant').every(m => JSON.parse(m.content).negative === ''));
    const snapshot = structuredClone(run);
    await f.restart(runtime); assert.deepEqual(await f.call('GET', 'runs/' + created.id), snapshot);
    assert.equal((await f.call('GET', 'runs')).items[0].operation, operation);
  }
});

test('single-prompt output never silently discards a model-generated negative field', async t => {
  const runtime = fakeRuntime(() => ({ positive: 'A quiet forest.', negative: 'people', summary: 'A forest.' }));
  const f = await fixture(t, runtime), created = await f.call('POST', 'runs', { kind: 'refine', promptOnly: true, positive: 'A quiet forest without people.' });
  const run = await until(() => f.call('GET', 'runs/' + created.id));
  assert.equal(run.status, 'failed'); assert.equal(run.candidates[0].positive, '');
  assert.match(run.candidates[0].error, /Exclusions must be preserved inside the single prompt/);
  assert.equal(runtime.calls.length, 1);
});

test('remix persists the full source, material selection and source signature without rewriting the input snapshot', async t => {
  const basePrompt='A white cat with green eyes and a black bow sits in a studio, lit from the left. No people.';
  const runtime=fakeRuntime(args=>args.schema.properties.edits?{edits:[{categories:['environment'],before:'in a studio',after:'among woodland ferns'}]}:args.schema===promptOnlyCandidateSchema
    ? {positive:'A white cat with green eyes and a black bow sits among woodland ferns, lit from the left. No people.',negative:'',summary:'Changed the setting while preserving the source details.'}
    : {environment:{covered:true,evidence:'woodland ferns',conflicts:[]}});
  const f=await fixture(t,runtime),body={kind:'refine',operation:'remix',promptOnly:true,positive:basePrompt,sourceSignature:'compose-v1:123:0123456789abcdef',composition:{basePrompt,overrides:[{category:'environment',id:'ferns',text:'A woodland full of ferns.'}]}};
  const created=await f.call('POST','runs',body);body.composition.basePrompt='A changed external draft';body.sourceSignature='compose-v1:999:ffffffffffffffff';
  const run=await until(()=>f.call('GET','runs/'+created.id));assert.equal(run.status,'complete');assert.equal(run.input.operation,'remix');assert.equal(run.input.positive,basePrompt);assert.equal(run.input.composition.basePrompt,basePrompt);assert.equal(run.input.sourceSignature,'compose-v1:123:0123456789abcdef');assert.equal(runtime.calls.length,3);assert.equal(run.totalStages,4);assert.equal(run.completedStages,4);
  const writer=JSON.parse(runtime.calls[1].messages.at(-1).content).input;assert.match(writer.positive,/among woodland ferns/);assert.doesNotMatch(writer.positive,/in a studio/);assert.equal(writer.composition,undefined);assert.equal(writer.operation,'cleanup');assert.equal(writer.sourceSignature,undefined);
  await f.restart(runtime);assert.deepEqual(await f.call('GET','runs/'+run.id),run);
});

test('evidence-backed obsolete source clauses require attention without automatic semantic repair',async t=>{
  const basePrompt='A red bicycle in a kitchen with yellow wallpaper and a brass bell.';
  const runtime=fakeRuntime(args=>args.schema.properties.edits?{edits:[{categories:['environment'],before:'in a kitchen with yellow wallpaper',after:'on an outdoor beach'}]}:args.schema===promptOnlyCandidateSchema
    ? {positive:basePrompt+' An outdoor beach fills the background.',negative:'',summary:'Applied the requested beach.'}
    : {environment:{covered:true,evidence:'An outdoor beach',conflicts:[{sourceEvidence:'in a kitchen with yellow wallpaper',candidateEvidence:'in a kitchen with yellow wallpaper'}]}});
  const f=await fixture(t,runtime),created=await f.call('POST','runs',{kind:'refine',operation:'remix',promptOnly:true,positive:basePrompt,composition:{basePrompt,overrides:[{category:'environment',text:'An outdoor beach.'}]}}),run=await until(()=>f.call('GET','runs/'+created.id));
  assert.equal(run.status,'partial');assert.equal(run.candidates[0].status,'needs_attention');assert.equal(run.candidates[0].review.sourceConflicts.length,1);assert.equal(run.candidates[0].repairAttempted,false);assert.equal(runtime.calls.length,3);assert.equal(run.input.positive,basePrompt);assert.equal(run.candidates[0].positive,basePrompt+' An outdoor beach fills the background.');
});

test('missing material coverage remains advisory and cannot mark a source remix ready',async t=>{
  const basePrompt='A bicycle in a kitchen.';
  const runtime=fakeRuntime(args=>args.schema.properties.edits?{edits:[{categories:['environment'],before:'in a kitchen',after:'on a beach'}]}:args.schema===promptOnlyCandidateSchema?{positive:basePrompt,negative:'',summary:'Unchanged.'}:{environment:{covered:false,evidence:'',conflicts:[]}});
  const f=await fixture(t,runtime),created=await f.call('POST','runs',{kind:'refine',operation:'remix',promptOnly:true,positive:basePrompt,composition:{basePrompt,overrides:[{category:'environment',text:'A beach.'}]}}),run=await until(()=>f.call('GET','runs/'+created.id));
  assert.equal(run.status,'partial');assert.equal(run.candidates[0].status,'needs_attention');assert.equal(run.candidates[0].repairAttempted,false);assert.equal(runtime.calls.length,3);
});

test('source remix validation repair uses the edited source and invalidates older semantic coverage',async t=>{
  const basePrompt='a bicycle, indoor kitchen';
  const runtime=fakeRuntime((args,number)=>args.schema.properties.edits?{edits:[{categories:['environment'],before:'indoor kitchen',after:'outdoor beach'}]}:args.schema===promptOnlyCandidateSchema?{positive:number===2?'a bicycle, outdoor beach,':basePrompt,negative:'',summary:'Result.'}:{environment:{covered:true,evidence:'outdoor beach',conflicts:[]}});
  const f=await fixture(t,runtime),created=await f.call('POST','runs',{kind:'refine',operation:'remix',promptOnly:true,outputFormat:'tags',positive:basePrompt,composition:{basePrompt,overrides:[{category:'environment',text:'An outdoor beach.'}]}}),run=await until(()=>f.call('GET','runs/'+created.id));
  assert.equal(runtime.calls.length,4);const repair=JSON.parse(runtime.calls[3].messages.at(-1).content);assert.equal(repair.input.positive,'a bicycle, outdoor beach');assert.equal(repair.input.composition,undefined);
  assert.equal(run.status,'partial');assert.equal(run.candidates[0].status,'needs_attention');assert.equal(run.candidates[0].review.status,'stale');assert.equal(run.candidates[0].repair.accepted,true);
});

test('subject-only remix normalizes explicit replacement independently of legacy subject and rejects invalid intent',()=>{
  const basePrompt='A vintage cassette with visible spools on cream paper.';
  const body={kind:'refine',operation:'remix',positive:basePrompt,composition:{subject:'Legacy scene evidence',subjectReplacement:'  A red toy robot.  ',overrides:[]}};
  const input=normalizePromptAiInput(body,defaultIds);assert.equal(input.composition.subjectReplacement,'A red toy robot.');assert.equal(input.composition.basePrompt,basePrompt);assert.equal(input.composition.subject,'Legacy scene evidence');assert.equal(input.positive,basePrompt);
  assert.equal(normalizePromptAiInput({...body,composition:{...body.composition,basePrompt:' '}},defaultIds).composition.basePrompt,basePrompt);
  assert.deepEqual(materialReviewSchema(input).required,['subject']);assert.deepEqual(sourceEditSchema(input).properties.edits.items.properties.categories.items.enum,['subject']);
  assert.match(sourceEditMessages(input)[0].content,/identity-dependent parts/);assert.match(reviewMessages(input,{positive:basePrompt})[0].content,/rather than appearing alongside/);
  for(const value of [12,'x'.repeat(2001),'bad\0value'])assert.throws(()=>normalizePromptAiInput({...body,composition:{...body.composition,subjectReplacement:value}},defaultIds),/subject replacement/);
  assert.throws(()=>normalizePromptAiInput({...body,composition:{subjectReplacement:'  ',overrides:[]}},defaultIds),/Select at least one/);
  assert.equal(normalizePromptAiInput({...body,operation:'cleanup',composition:{subjectReplacement:'  ',overrides:[]}},defaultIds).composition,undefined);
});

test('subject replacement plans and reviews reconcile old dependent parts while preserving full source snapshots',async t=>{
  const basePrompt='A vintage cassette with visible spools and a tape window rests on cream paper. Audio cables curl from the cassette. Magenta paint surrounds it.';
  const edits=[{categories:['subject'],before:'A vintage cassette with visible spools and a tape window',after:'A red toy robot with articulated arms and legs'},{categories:['subject'],before:'Audio cables curl from the cassette. ',after:''}];
  const expected='A red toy robot with articulated arms and legs rests on cream paper. Magenta paint surrounds it.';
  const runtime=fakeRuntime(args=>args.schema.properties.edits?{edits}:args.schema===promptOnlyCandidateSchema?{positive:expected,negative:'',summary:'Replaced the subject and dependent parts.'}:{subject:{covered:true,evidence:'A red toy robot with articulated arms and legs',conflicts:[]}});
  const f=await fixture(t,runtime),created=await f.call('POST','runs',{kind:'refine',operation:'remix',promptOnly:true,positive:basePrompt,composition:{basePrompt,subjectReplacement:'A red toy robot with articulated arms and legs',overrides:[]}}),run=await until(()=>f.call('GET','runs/'+created.id));
  assert.equal(run.status,'complete');assert.equal(run.candidates[0].positive,expected);assert.equal(run.candidates[0].sourceEdits.prompt,expected);assert.equal(run.input.positive,basePrompt);assert.equal(run.input.composition.basePrompt,basePrompt);assert.equal(run.input.composition.subjectReplacement,'A red toy robot with articulated arms and legs');assert.equal(run.totalStages,4);
  const writer=JSON.parse(runtime.calls[1].messages.at(-1).content).input;assert.equal(writer.positive,expected);assert.equal(writer.composition,undefined);assert.doesNotMatch(writer.positive,/cassette|spools|tape window|Audio cables/);
  await f.restart(runtime);assert.deepEqual(await f.call('GET','runs/'+run.id),run);
});

test('a subject appended alongside the original entity and its parts needs attention without automatic repair',async t=>{
  const basePrompt='A cassette with visible spools on cream paper.',candidate=basePrompt+' A red robot stands nearby.';
  const runtime=fakeRuntime(args=>args.schema.properties.edits?{edits:[{categories:['subject'],before:'A cassette with visible spools',after:'A red robot'}]}:args.schema===promptOnlyCandidateSchema?{positive:candidate,negative:'',summary:'Added the robot.'}:{subject:{covered:true,evidence:'A red robot',conflicts:[{sourceEvidence:'A cassette with visible spools',candidateEvidence:'A cassette with visible spools'}]}});
  const f=await fixture(t,runtime),created=await f.call('POST','runs',{kind:'refine',operation:'remix',promptOnly:true,positive:basePrompt,composition:{basePrompt,subjectReplacement:'A red robot',overrides:[]}}),run=await until(()=>f.call('GET','runs/'+created.id));
  assert.equal(run.status,'partial');assert.equal(run.candidates[0].status,'needs_attention');assert.equal(run.candidates[0].review.sourceConflicts[0].category,'subject');assert.equal(run.candidates[0].repairAttempted,false);assert.equal(runtime.calls.length,3);assert.equal(run.input.positive,basePrompt);
});

test('one edit can cover subject, style and all seven material categories without omitting intent',()=>{
  const input=normalizePromptAiInput({kind:'refine',operation:'remix',positive:'A cat.',composition:{subjectReplacement:'A robot',style:{text:'Ink drawing'},overrides:['colors','composition','lighting','mood','action','camera','environment'].map(category=>({category,text:'New '+category}))}},defaultIds);
  const categories=sourceEditSchema(input).properties.edits.items.properties.categories.items.enum;assert.equal(categories.length,9);assert.equal(sourceEditSchema(input).properties.edits.items.properties.categories.maxItems,9);
  assert.equal(normalizeSourceEdits({edits:[{categories,before:'A cat.',after:'A robot in the requested setting and treatment.'}]},input).edits[0].categories.length,9);
});

test('unchanged planner context is ignored only after validation and never counts as a selected replacement',()=>{
  const input=normalizePromptAiInput({kind:'refine',operation:'remix',positive:'A cat on a beach. An untouched blue sky.',composition:{subjectReplacement:'A robot',overrides:[]}},defaultIds);
  const real={categories:['subject'],before:'A cat',after:'A robot'},noop={categories:['subject'],before:'An untouched blue sky.',after:'An untouched blue sky.'};
  const result=normalizeSourceEdits({edits:[real,noop]},input);assert.equal(result.edits.length,1);assert.equal(result.prompt,'A robot on a beach. An untouched blue sky.');
  assert.throws(()=>normalizeSourceEdits({edits:[noop]},input),/must change at least one/);
  assert.throws(()=>normalizeSourceEdits({edits:[real,{...noop,extra:true}]},input),/requested format/);
  assert.throws(()=>normalizeSourceEdits({edits:[real,{...noop,before:'x'.repeat(2001),after:'x'.repeat(2001)}]},input),/invalid original replacement fragment/);
  const withEnvironment={...input,composition:{...input.composition,overrides:[{category:'environment',text:'A forest.'}]}};
  assert.throws(()=>normalizeSourceEdits({edits:[real,{...noop,categories:['environment']}]},withEnvironment),/omitted a selected material/);
  const long={...input,composition:{...input.composition,basePrompt:'A cat on a beach. '+'Unrelated details. '.repeat(30)}};
  assert.throws(()=>normalizeSourceEdits({edits:[{...real,before:long.composition.basePrompt,after:'A robot.'}]},long),/entire original prompt/);
});

test('purpose-specific instructions distinguish meaning conversion and cleanup from modest enhancement', () => {
  for (const operation of ['convert', 'cleanup', 'enhance']) {
    const input = normalizePromptAiInput({ kind: 'refine', promptOnly: true, operation, positive: 'A red fox at dawn.', negative: 'people', topic: 'An old topic that is no longer authoritative' }, defaultIds);
    const messages = candidateMessages(input, 0), system = messages[0].content, request = JSON.parse(messages.at(-1).content);
    assert.equal(request.input.negative, 'people', 'Legacy exclusions supplied with a new request remain visible to the generator.');
    assert.match(system, /Preserve every user exclusion/); assert.match(system, /not restore content absent from the current draft/);
    assert.match(system, /colors, quantities, materials, sizes, and object identities/);
    assert.doesNotMatch(system, /Keep it under 120 words/);
    if (operation === 'enhance') assert.match(system, /Enhance with modest compatible visual detail/);
    else assert.match(system, /Do not add (?:visual detail|scene facts)/);
    const review = reviewMessages(input, { positive: 'A red fox at dawn, without people.', negative: '' })[0].content;
    assert.match(review, /Report a changed explicit attribute/);
    if (operation !== 'enhance') {
      assert.match(review, /Conversion and cleanup do not authorize new scene facts/);
      assert.doesNotMatch(review, /Do not flag compatible unspecified/);
    }
  }
  const defaultMode = normalizePromptAiInput({ kind: 'refine', positive: 'A fox.' }, defaultIds);
  assert.equal(defaultMode.operation, 'cleanup'); assert.equal(defaultMode.promptOnly, false);
});

test('prompt tools automatically protect current LoRA and nested weight literals through the bounded repair', async t => {
  const positive = 'forest, ((soft light:1.1), wet leaves:1.2), <lora:forest_detail:0.65>, embedding:forest_embed';
  assert.deepEqual(protectedPromptPhrases(positive), ['<lora:forest_detail:0.65>', 'embedding:forest_embed', '(soft light:1.1)', '((soft light:1.1), wet leaves:1.2)']);
  let writes = 0;
  const runtime = fakeRuntime(args => {
    if (args.schema === reviewSchema) return { summary: 'Review is advisory.', issues: [] };
    writes++;
    return { positive: writes === 1 ? 'A forest without people.' : positive + ', without people', negative: '', summary: 'Converted.' };
  });
  const f = await fixture(t, runtime), created = await f.call('POST', 'runs', { kind: 'refine', operation: 'convert', promptOnly: true, positive, feedback: 'Keep people out of the scene.', outputFormat: 'tags' });
  const run = await until(() => f.call('GET', 'runs/' + created.id)), candidate = run.candidates[0];
  assert.equal(run.status, 'complete'); assert.equal(candidate.repairAttempted, true); assert.equal(candidate.repair.accepted, true);
  assert.ok(run.input.requiredPhrases.every(phrase => candidate.positive.includes(phrase)));
  assert.equal(candidate.original.positive, 'A forest without people.'); assert.equal(candidate.negative, '');
  const repairCall = runtime.calls.at(-1);
  assert.equal(repairCall.schema, promptOnlyCandidateSchema); assert.match(repairCall.messages[0].content, /Requested operation: convert/);
});

test('regeneration receives feedback and a durable snapshot of the previous candidates', async t => {
  const f = await fixture(t), created = await f.call('POST', 'runs', draft), previous = await until(() => f.call('GET', 'runs/' + created.id));
  const next = await f.call('POST', 'runs', { ...draft, feedback: 'Less detail than the previous candidates; keep the mountain.', previousRunId: previous.id });
  const run = await until(() => f.call('GET', 'runs/' + next.id));
  assert.equal(run.input.previousCandidates.length, 3);
  assert.deepEqual(run.input.previousCandidates.map(candidate => candidate.positive), previous.candidates.map(candidate => candidate.positive));
  const request = JSON.parse(f.runtime.calls[6].messages.at(-1).content);
  assert.match(request.task, /Previous candidates are reference context/); assert.match(request.input.feedback, /Less detail/);
  assert.deepEqual(request.input.previousCandidates, run.input.previousCandidates);
});

test('invalid input and unprepared runtime are rejected before generating or persisting jobs', async t => {
  const f = await fixture(t);
  for (const body of [
    { ...draft, topic: '' }, { ...draft, topic: 'x'.repeat(4001) }, { ...draft, requiredPhrases: Array(33).fill('x') },
    { ...draft, modelIds: ['same', 'same'] }, { ...draft, modelIds: ['outside', defaultIds[0]] },
    { ...draft, outputFormat: 'xml' }, { ...draft, language: 'unknown' },
    { ...draft, kind: 'refine', positive: '' }, { ...draft, selectedCandidateId: 'without-run' },
    { ...draft, promptOnly: 'true' }, { ...draft, operation: 'cleanup' },
    { kind: 'refine', positive: 'A fox.', operation: 'invent' },
  ]) await assert.rejects(f.call('POST', 'runs', body), error => error.statusCode === 400);
  assert.equal(f.runtime.calls.length, 0); assert.equal((await f.call('GET', 'runs')).items.length, 0);
  const unavailable = await fixture(t, fakeRuntime(null, { ready: false }));
  await assert.rejects(unavailable.call('POST', 'runs', draft), error => error.statusCode === 409);
});

test('runtime prepare and cancel expose the owned runtime through the same API', async t => {
  const f = await fixture(t);
  const response = await f.request('POST', 'runtime/prepare', { modelIds: defaultIds });
  assert.equal(response.status, 202); assert.equal(response.data.runtime.status, 'preparing');
  await f.call('POST', 'runtime/cancel', {});
  assert.deepEqual(f.runtime.prep, [{ modelIds: defaultIds }, 'cancel']);
  assert.equal(await f.service.handle({ method: 'GET', path: '/api/prompts/state' }), null);
});

test('saved model selection controls later jobs without changing completed job snapshots', async t => {
  const f = await fixture(t), first = await f.call('POST', 'runs', draft), previous = await until(() => f.call('GET', 'runs/' + first.id));
  const changed = await f.call('POST', 'preferences', { modelIds: [...defaultIds].reverse() });
  assert.deepEqual(changed.preferences.modelIds, [...defaultIds].reverse());
  assert.deepEqual((await f.call('GET', 'status')).preferences, changed.preferences);
  const second = await f.call('POST', 'runs', draft), next = await until(() => f.call('GET', 'runs/' + second.id));
  assert.deepEqual(next.input.modelIds, [...defaultIds].reverse());assert.deepEqual(previous.input.modelIds, defaultIds);
  assert.deepEqual(await f.call('GET', 'runs/' + first.id), previous);
});

test('model selection cannot change queued or running work, and same-family job pairs are rejected', async t => {
  const runtime = fakeRuntime(args => new Promise((resolve, reject) => args.signal.addEventListener('abort', () => reject(new Error('Stopped')), { once: true })));
  const f = await fixture(t, runtime), first = await f.call('POST', 'runs', draft), second = await f.call('POST', 'runs', draft);
  await assert.rejects(f.call('POST', 'preferences', { modelIds: [...defaultIds].reverse() }), error => error.statusCode === 409);
  assert.deepEqual((await f.call('GET', 'status')).preferences.modelIds, defaultIds);
  await f.call('POST', 'runs/' + second.id + '/cancel', {}); await f.call('POST', 'runs/' + first.id + '/cancel', {});
  await until(() => f.call('GET', 'runs/' + first.id));
  const same = await fixture(t, fakeRuntime(null, { sameFamily: true }));
  await assert.rejects(same.call('POST', 'runs', draft), error => error.statusCode === 400 && /families/.test(error.message));
  assert.equal(same.runtime.calls.length, 0);
});

test('completed run history is bounded and keeps recent candidates across restart', async t => {
  const f = await fixture(t); let latest;
  for (let index = 0; index < 43; index++) { latest = await f.call('POST', 'runs', { ...draft, topic: 'History ' + index }); await until(() => f.call('GET', 'runs/' + latest.id)); }
  assert.equal((await f.call('GET', 'runs')).items.length, 40);
  await f.restart(); assert.equal((await f.call('GET', 'runs')).items.length, 40);
  assert.equal((await f.call('GET', 'runs/' + latest.id)).input.topic, 'History 42');
});

test('HTTP dispatch keeps legacy Prompts intact while AI work enforces the same origin boundary', async t => {
  const { createApp } = await import('../server.mjs');
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'awiw-prompt-ai-http-'));
  const runtime = fakeRuntime(), app = await createApp({ dataDir, promptAiOptions: { runtime } });
  t.after(async () => { await app.close(); await rm(dataDir, { recursive: true, force: true }); });
  await listenForFetch(app.server);
  const url = 'http://127.0.0.1:' + app.server.address().port;
  const request = async (route, options = {}) => {
    const response = await fetch(url + '/api/prompts/' + route, options);
    return { status: response.status, data: await response.json() };
  };
  const before = await request('state'); assert.equal(before.status, 200); assert.equal(before.data.revision, 0);
  assert.equal((await request('catalog')).data.styles.length, 286);
  const post = { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1', Origin: url }, body: JSON.stringify(draft) };
  assert.equal((await request('ai/runs', { ...post, headers: { 'Content-Type': 'application/json' } })).status, 403);
  assert.equal((await request('ai/runs', { ...post, headers: { ...post.headers, Origin: 'https://example.invalid' } })).status, 403);
  const created = await request('ai/runs', post); assert.equal(created.status, 202);
  const result = await until(async () => (await request('ai/runs/' + created.data.id)).data);
  assert.equal(result.status, 'complete'); assert.equal(result.candidates.length, 3);
  assert.deepEqual((await request('state')).data, before.data);
  assert.equal((await request('ai/status')).data.runtime.ready, true);
});


test('empty composition envelopes cannot weaken ordinary cleanup or conversion preservation',()=>{
  for(const operation of ['cleanup','convert']) {
    for(const composition of [
      {subject:'A red fox jumps at dawn.',style:null,reference:null,overrides:[]},
      {subject:'A red fox jumps at dawn.',style:{text:'  '},reference:{lighting:'  '},overrides:[{category:'mood',text:' '}]}]) {
      const input=normalizePromptAiInput({kind:'refine',operation,positive:'A red fox jumps at dawn.',composition},['writer','reviewer']);
      assert.equal(Object.hasOwn(input,'composition'),false);
      assert.equal(input.positive,'A red fox jumps at dawn.');assert.equal(input.operation,operation);
    }
  }
  const material=normalizePromptAiInput({kind:'refine',positive:'A red fox.',composition:{subject:'A red fox.',style:null,reference:null,overrides:[{category:'lighting',text:'Rim lighting.'}]}},['writer','reviewer']);
  assert.equal(material.composition.overrides[0].text,'Rim lighting.');
});
