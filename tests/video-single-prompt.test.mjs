import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setImmediate as tick } from 'node:timers/promises';
import sharp from 'sharp';
import { createVideoIdeasService } from '../backend/video-ideas.mjs';

const input = { environmentId: 'owner', projectId: 'project', sceneId: 'scene', recipeId: 'minimax-h3', mode: 'text',
  prompt: '', idea: '', duration: 15, includeAudio: true, language: 'Korean' };
const finalPrompt = 'A baker lifts a finished loaf, taps its crisp crust and smiles as the camera moves closer. The crust crackles softly.';
async function fixture(t, options = {}) {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'awiw-video-single-prompt-')), calls = [], reads = [];
  const runtime = {
    async status() { return { ready: true, runtime: { installed: true }, selectedModelIds: ['writer', 'vision'], models: [
      { id: 'writer', name: 'Writer', installed: true }, { id: 'vision', name: 'Vision', installed: true, vision: { installed: true } },
    ] }; },
    async generate(args) { calls.push(args); return options.respond ? options.respond(args) : { prompt: finalPrompt }; },
  };
  const png = await sharp({ create: { width: 32, height: 24, channels: 3, background: '#ab7755' } }).png().toBuffer();
  const service = await createVideoIdeasService({ dataDir, runtime,
    readSourceImage: async (...args) => { reads.push(args); return { buffer: png, name: args[1] + '.png' }; },
    ...options.service,
  });
  t.after(async () => { await service.close(); assert.equal(path.dirname(path.resolve(dataDir)), path.resolve(tmpdir())); await rm(dataDir, { recursive: true, force: true }); });
  const finished = async id => { for (let n = 0; n < 200; n++) { const run = service.read(id); if (!['queued', 'running'].includes(run.status)) return run; await tick(); } assert.fail('Prompt did not finish'); };
  return { service, calls, reads, finished };
}

test('empty input writes one prompt with one call and persists through the existing run/status contract', async t => {
  const f = await fixture(t), reply = await f.service.handle({ method: 'POST', path: '/api/video/ideas/prompts', body: input });
  assert.equal(reply.status, 202); assert.equal(reply.data.run.kind, 'prompt');
  const run = await f.finished(reply.data.run.id);
  assert.equal(run.status, 'complete'); assert.equal(run.prompt, finalPrompt); assert.deepEqual(run.candidates, []);
  assert.equal(run.totalStages, 1); assert.equal(run.completedStages, 1); assert.equal(f.calls.length, 1);
  const args = f.calls[0]; assert.equal(args.maxTokens, 1200); assert.equal(args.unloadAfter, true);
  assert.deepEqual(Object.keys(args.schema.properties), ['prompt']); assert.deepEqual(args.schema.required, ['prompt']);
  assert.match(args.messages[0].content, /invent a fresh simple scene/); assert.match(args.messages[0].content, /15 seconds/);
  assert.match(args.messages[0].content, /speech should use Korean/);
  assert.equal((await f.service.status()).runs[0].kind, 'prompt');
  assert.equal((await f.service.handle({ method: 'GET', path: '/api/video/ideas/runs/' + run.id })).data.run.prompt, finalPrompt);
  await assert.rejects(f.service.start(input), /Enter a video idea/); // The existing 3-plan contract is unchanged.
});

test('manual prompt and optional change are passed intact with starting/ending images, duration and silent context', async t => {
  const f = await fixture(t), authored = 'A baker waves and says "오늘도 좋은 하루!"', change = '카메라가 천천히 다가오게 해줘.';
  const run = await f.finished((await f.service.writePrompt({ ...input, mode: 'image', sourceId: 'first', lastSourceId: 'last', prompt: authored, idea: change, includeAudio: false, duration: 8.5 })).id);
  assert.equal(run.status, 'complete'); assert.deepEqual(f.reads, [['owner', 'first'], ['owner', 'last']]); assert.equal(f.calls.length, 1);
  const messages = f.calls[0].messages, parts = messages[1].content;
  assert.deepEqual(JSON.parse(parts[0].text), { currentPrompt: authored, requestedChange: change, durationSeconds: 8.5, includeAudio: false, speechLanguage: 'Korean' });
  assert.deepEqual(parts.filter(part => part.type === 'text').slice(1).map(part => part.text), ['STARTING FRAME', 'ENDING FRAME']);
  assert.equal(parts.filter(part => part.type === 'image_url').length, 2);
  assert.match(messages[0].content, /Edit the current prompt as source text/); assert.match(messages[0].content, /Audio is disabled/);
  assert.match(messages[0].content, /required final visual state/);
});

test('editing keeps the source as the body and treats an authored continuing end state as valid without extra calls', async t => {
  const f = await fixture(t), source = 'A street musician plays a gentle tune beneath a station canopy. Commuters walk past.', change = 'Use a fixed camera and finish with the tune and pedestrian flow still continuing.';
  const run = await f.finished((await f.service.writePrompt({ ...input, prompt: source, idea: change, duration: 6 })).id);
  assert.equal(run.status, 'complete'); assert.equal(f.calls.length, 1); assert.equal(run.totalStages, 1);
  const [system, user] = f.calls[0].messages;
  assert.equal(JSON.parse(user.content).currentPrompt, source); assert.equal(JSON.parse(user.content).requestedChange, change);
  assert.match(system.content, /preserve the remaining scene content, action and directions/);
  assert.match(system.content, /requested change takes priority/); assert.match(system.content, /Honor the user-specified camera and final state/);
  assert.match(system.content, /end while its action is still continuing/); assert.doesNotMatch(system.content, /visible result|completed|must finish/);
  assert.equal(run.correctionAttempted, undefined); assert.equal(run.diversityRepairAttempts, 0);
});

test('ordered reference materials use the same single writer without a scene/timeline plan', async t => {
  const f = await fixture(t), refs = ['character', 'setting', 'style'];
  const run = await f.finished((await f.service.writePrompt({ ...input, mode: 'reference', recipeId: 'minimax-h3-ref2va', referenceSourceIds: refs })).id);
  assert.equal(run.status, 'complete'); assert.equal(f.calls.length, 1); assert.deepEqual(f.reads.map(args => args[1]), refs);
  assert.deepEqual(run.input.referenceSourceIds, refs);
  const messages = f.calls[0].messages;
  assert.equal(messages.length, 5); assert.deepEqual(messages.slice(2).map(item => item.content[0].text), refs.map((_, n) => `<Picture ${n + 1}> · reference material, not a video frame`));
  assert.match(messages[0].content, /not a timeline/);
});

test('invalid one-prompt output fails once without hidden repair/localization and retains submitted input', async t => {
  const f = await fixture(t, { respond: () => ({ prompt: '', candidates: [] }) }), authored = 'Keep my draft.';
  const run = await f.finished((await f.service.writePrompt({ ...input, prompt: authored })).id);
  assert.equal(run.status, 'failed'); assert.equal(f.calls.length, 1); assert.equal(run.correctionAttempted, undefined);
  assert.equal(run.input.prompt, authored); assert.equal(run.diversityRepairAttempts, 0); assert.deepEqual(run.candidates, []);
});

test('canceling a single prompt aborts that same writer call and never emits an applicable result', async t => {
  const f = await fixture(t, { respond: args => new Promise((resolve, reject) => args.signal.addEventListener('abort', () => reject(Object.assign(new Error('Canceled'), { name: 'AbortError' })), { once: true })) });
  const queued = await f.service.writePrompt(input);
  for (let n = 0; n < 100 && !f.calls.length; n++) await tick();
  f.service.cancel(queued.id); const run = await f.finished(queued.id);
  assert.equal(run.status, 'canceled'); assert.equal(run.prompt, undefined); assert.equal(f.calls.length, 1);
});
