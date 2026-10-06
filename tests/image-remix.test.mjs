import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import os from 'node:os';
import path from 'node:path';
import { setImmediate as tick } from 'node:timers/promises';
import sharp from 'sharp';
import { createImageRemixService } from '../backend/image-remix.mjs';
import { IMAGE_REMIX_CATEGORIES, normalizeImageRemixInput, normalizeImageRemixAnalysis, normalizeImageRemixOutput, deriveImageRemixKeepAnchors, imageRemixMessages, imageRemixPromptsTooSimilar } from '../backend/image-remix-workflow.mjs';

const analysis = () => ({
  prompt: 'A ceramic teapot with a curved spout and round lid stands beside a cup. A centered tabletop composition with a low viewpoint shows a quiet room with beige wallpaper. Soft window illumination shapes a muted teal and cream palette in realistic photography with a calm atmosphere.',
  traits: { subject: 'A ceramic teapot with a curved spout and round lid', composition: 'A centered tabletop composition with a low viewpoint', background: 'a quiet room with beige wallpaper', lighting: 'Soft window illumination', color: 'a muted teal and cream palette', style: 'realistic photography', mood: 'a calm atmosphere' },
});
const keep = ['subject', 'composition', 'style'], change = ['background', 'lighting', 'color', 'mood'];
const analyzeInput = { environmentId: 'env-local', sourceId: 'source-one' };
const remixInput = analysisId => ({ ...analyzeInput, analysisId, keep: [...keep], change: [...change], idea: '', locale: 'en' });
const output = (input = remixInput('analysis-one')) => ({ candidates: [
  { title: 'Midnight observatory', summary: 'Blue moonlight surrounds the unchanged teapot on an observatory desk.', positivePrompt: 'A ceramic teapot with a curved spout and round lid rests beside a cup on an observatory desk overlooking a starry midnight sky. A centered tabletop composition with a low viewpoint reveals stone arches around distant mountains. Strong blue moonlight and silver highlights create a mysterious atmosphere in realistic photography.' },
  { title: 'Warm autumn garden', summary: 'Golden sunset warms an outdoor garden setting.', positivePrompt: 'A ceramic teapot with a curved spout and round lid rests beside a cup on a garden table covered with fallen leaves. A centered tabletop composition with a low viewpoint frames orange maple trees and a mossy garden wall. Golden sunset light, rich amber and rust tones, and a welcoming autumn mood form realistic photography.' },
  { title: 'Bright geometric studio', summary: 'Clean white light and saturated geometric scenery create a playful studio.', positivePrompt: 'A ceramic teapot with a curved spout and round lid stands beside a cup against a geometric studio backdrop made from stacked cubes and cylinders. A centered tabletop composition with a low viewpoint emphasizes bold pink and yellow blocks. Clear white studio illumination creates crisp shadows and an energetic playful mood in realistic photography.' },
].map(candidate => ({ ...candidate, keep: [...input.keep], change: [...input.change] })) });
const managedState = () => ({ ready: true, status: 'ready', selectedModelIds: ['writer', 'vision'], models: [{ id: 'writer', name: 'Local writer', installed: true, vision: null }, { id: 'vision', name: 'Local vision', installed: true, vision: { installed: true } }], runtime: { installed: true }, preparation: { status: 'idle' } });
const runtimeFixture = (generate, state = managedState()) => {
  const calls = [];
  return { calls, async status() { return structuredClone(state); }, async generate(args) { calls.push(args); return generate ? generate(args, calls.length) : args.messages[0].content.includes('visible image') ? analysis() : output(); } };
};
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
async function fixture(t, { runtime = runtimeFixture(), textEncoderRuntime, readSourceImage, onActivity } = {}) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'awiw-image-remix-test-'));
  const buffer = await sharp({ create: { width: 24, height: 18, channels: 3, background: '#228877' } }).png().toBuffer();
  const reads = [];
  const reader = readSourceImage || (async (environmentId, sourceId) => { reads.push([environmentId, sourceId]); return { buffer, name: 'Original teapot.png' }; });
  const options = { dataDir: directory, runtime, textEncoderRuntime, readSourceImage: reader, onActivity };
  const service = await createImageRemixService(options);
  const f = { service, runtime, directory, options, buffer, reads };
  t.after(async () => { await f.service.close(); assert.ok(path.resolve(directory).startsWith(path.resolve(os.tmpdir()) + path.sep)); assert.ok(path.basename(directory).startsWith('awiw-image-remix-test-')); await rm(directory, { recursive: true, force: true }); });
  return f;
}
async function terminal(service, id) {
  for (let i = 0; i < 150; i++) { const run = service.read(id); if (!['queued', 'running'].includes(run.status)) return run; await tick(); }
  assert.fail('Image remix did not reach a terminal state.');
}
async function analyzed(f, input = analyzeInput) { const run = await f.service.analyze(input); const result = await terminal(f.service, run.id); assert.equal(result.status, 'complete', result.error); return result; }
async function remixed(f, base) { const run = await f.service.start(remixInput(base.id)); const result = await terminal(f.service, run.id); assert.equal(result.status, 'complete', result.error); return result; }

test('constraints classify every category once and source/analysis/model inputs cannot be injected', () => {
  assert.deepEqual(normalizeImageRemixInput(remixInput('analysis-one')).keep, keep);
  for (const request of [
    { ...remixInput('analysis-one'), keep: ['subject', 'subject'] },
    { ...remixInput('analysis-one'), keep: [...keep, 'color'] },
    { ...remixInput('analysis-one'), change: ['background'] },
    { ...remixInput('analysis-one'), change: [], keep: [...IMAGE_REMIX_CATEGORIES] },
    { ...remixInput('analysis-one'), keep: ['unknown'] },
    { ...remixInput('analysis-one'), sourceId: '../image.png' },
    { ...remixInput('analysis-one'), analysis: analysis() },
    { ...remixInput('analysis-one'), modelId: 'some/path.safetensors' },
    { ...remixInput('analysis-one'), locale: 'unsupported' },
  ]) assert.throws(() => normalizeImageRemixInput(request), error => error.statusCode === 400);
});

test('analysis anchors must actually occur in the English source prompt', () => {
  assert.deepEqual(normalizeImageRemixAnalysis(analysis()), analysis());
  const invented = analysis(); invented.traits.subject = 'A flower vase';
  assert.throws(() => normalizeImageRemixAnalysis(invented), { code: 'image-remix-invalid-traits' });
  const nonEnglish = analysis(); nonEnglish.prompt = '붉은 주전자가 탁자에 놓여 있다.';
  assert.throws(() => normalizeImageRemixAnalysis(nonEnglish), { code: 'image-remix-output-language' });
  assert.throws(() => normalizeImageRemixAnalysis({ ...analysis(), extra: true }), { code: 'image-remix-invalid-output' });
});

test('every complete alternative follows the exact keep/change conditions and retains source anchors', () => {
  const input = normalizeImageRemixInput(remixInput('analysis-one'));
  const result = normalizeImageRemixOutput(output(), input, analysis(), { id: 'writer', provider: 'managed' });
  assert.equal(result.length, 3);
  assert.equal(new Set(result.map(candidate => candidate.id)).size, 3);
  for (const candidate of result) { assert.deepEqual(candidate.keep, keep); assert.deepEqual(candidate.change, change); assert.equal(candidate.model.id, 'writer'); }
  const wrongConstraints = output(); wrongConstraints.candidates[0].keep = ['subject'];
  assert.throws(() => normalizeImageRemixOutput(wrongConstraints, input, analysis(), {}), { code: 'image-remix-constraints-changed' });
  const missingAnchor = output(); missingAnchor.candidates[0].positivePrompt = missingAnchor.candidates[0].positivePrompt.replace(analysis().traits.subject, 'A flower vase');
  assert.throws(() => normalizeImageRemixOutput(missingAnchor, input, analysis(), {}), { code: 'image-remix-kept-trait-missing' });
  const wrongLanguage = output(); wrongLanguage.candidates[0].positivePrompt = '새로운 배경으로 바꾼다.';
  assert.throws(() => normalizeImageRemixOutput(wrongLanguage, input, analysis(), {}), { code: 'image-remix-output-language' });
  assert.throws(() => normalizeImageRemixOutput({ candidates: output().candidates.slice(0, 2) }, input, analysis(), {}), { code: 'image-remix-invalid-output' });
});

test('workflow directs whole-scene prompts, independent conditions and dependent reference replacement', () => {
  const request = normalizeImageRemixInput({ ...remixInput('analysis-one'), keep: IMAGE_REMIX_CATEGORIES.filter(category => category !== 'subject'), change: ['subject'], idea: 'Replace the teapot with a wooden toy robot.' });
  const messages = imageRemixMessages(request, analysis());
  assert.match(messages[0].content, /same keep and change arrays exactly/i);
  assert.match(messages[0].content, /anatomy, parts, mechanisms, accessories and actions/);
  assert.match(messages[0].content, /whole resulting scene/);
  assert.deepEqual(JSON.parse(messages[1].content).keep, request.keep);
  assert.equal(JSON.parse(messages[1].content).idea, request.idea);
});

test('durable analysis and alternatives retain source bytes identity and exact model provenance', async t => {
  const activity = [], f = await fixture(t, { onActivity: event => activity.push(event) });
  const response = await f.service.handle({ method: 'POST', path: '/api/image/remix/analyze', body: analyzeInput });
  assert.equal(response.status, 202); assert.equal(response.data.run.kind, 'analysis');
  const base = await terminal(f.service, response.data.run.id);
  assert.equal(base.input.modelId, 'vision'); assert.equal(base.analysis.model.provider, 'managed');
  assert.equal(base.source.sha256.length, 64); assert.equal(base.source.width, 24); assert.equal(base.source.height, 18);
  assert.ok(f.runtime.calls[0].messages[1].content.some(part => part.type === 'image_url'));
  const remixResponse = await f.service.handle({ method: 'POST', path: '/api/image/remix/runs', body: remixInput(base.id) });
  assert.equal(remixResponse.status, 202);
  const remix = await terminal(f.service, remixResponse.data.run.id);
  assert.equal(remix.status, 'complete', remix.error); assert.equal(remix.candidates.length, 3); assert.equal(remix.input.modelId, 'writer');
  assert.deepEqual(remix.analysis, base.analysis); assert.equal(remix.source.sha256, base.source.sha256);
  assert.equal(f.runtime.calls[1].messages.some(message => Array.isArray(message.content)), false);
  assert.equal(f.runtime.calls.every(call => call.unloadAfter === true), true);
  const read = await f.service.handle({ method: 'GET', path: '/api/image/remix/runs/' + remix.id });
  assert.deepEqual(read.data.run, remix); read.data.run.analysis.prompt = 'tampered'; read.data.run.input.keep.splice(0);
  assert.equal(f.service.read(remix.id).analysis.prompt, analysis().prompt); assert.deepEqual(f.service.read(remix.id).input.keep, keep);
  assert.ok(activity.some(event => event.kind === 'image-remix' && event.data.status === 'complete'));
  assert.equal(JSON.stringify(f.service.read(remix.id)).includes('data:image'), false);
  assert.equal(JSON.stringify(f.service.read(remix.id)).includes('buffer'), false);
  await f.service.close(); f.service = await createImageRemixService(f.options);
  assert.deepEqual(f.service.read(base.id).analysis, base.analysis); assert.deepEqual(f.service.read(remix.id).candidates, remix.candidates);
});

test('an old analysis cannot be used for another source or environment and cannot be client overwritten', async t => {
  const f = await fixture(t), base = await analyzed(f);
  for (const request of [{ ...remixInput(base.id), sourceId: 'source-two' }, { ...remixInput(base.id), environmentId: 'env-another' }]) assert.throws(() => f.service.start(request), { code: 'image-remix-analysis-context-changed' });
  assert.throws(() => f.service.start({ ...remixInput(base.id), analysis: { prompt: 'client content' } }), { code: 'image-remix-invalid-input' });
  assert.equal(f.runtime.calls.length, 1);
  assert.equal(f.service.read(base.id).analysis.prompt, analysis().prompt);
});

test('changed source bytes reject reuse even when the source identifier stays the same', async t => {
  let current = await sharp({ create: { width: 10, height: 10, channels: 3, background: '#ffffff' } }).png().toBuffer();
  const f = await fixture(t, { readSourceImage: async () => ({ buffer: current, name: 'Source.png' }) }), base = await analyzed(f);
  current = await sharp({ create: { width: 10, height: 10, channels: 3, background: '#000000' } }).png().toBuffer();
  await assert.rejects(f.service.start(remixInput(base.id)), { code: 'image-remix-analysis-source-changed' });
  assert.equal(f.runtime.calls.length, 1); assert.equal(f.service.read(base.id).analysis.prompt, analysis().prompt);
});

test('entire native catalog is exposed without experimental defaults; exact trial works without declared vision', async t => {
  const nativeCalls = [];
  const models = [{ id: 'comfy-te-trial', filename: 'trial.safetensors', provider: 'comfy', environmentId: 'env-local', installed: true, available: true, compatibility: 'unverified' }, { id: 'comfy-te-unavailable', filename: 'other.gguf', provider: 'comfy', environmentId: 'env-local', installed: true, available: false, compatibility: 'unverified' }];
  const native = { async status(id) { assert.equal(id, 'env-local'); return { ready: true, models }; }, async generate(args) { nativeCalls.push(args); return args.sourceId ? analysis() : output(); } };
  const f = await fixture(t, { textEncoderRuntime: native }), state = await f.service.status('env-local');
  assert.equal(state.groups[1].models.length, 2); assert.equal(state.analysisModelId, 'vision'); assert.equal(state.remixModelId, 'writer');
  assert.equal(state.groups[1].models[0].canAnalyze, true); assert.equal(state.groups[1].models[0].experimental, true);
  const base = await analyzed(f, { ...analyzeInput, modelId: 'comfy-te-trial' });
  const run = await f.service.start({ ...remixInput(base.id), modelId: 'comfy-te-trial' }), remix = await terminal(f.service, run.id);
  assert.equal(remix.status, 'complete', remix.error); assert.equal(f.runtime.calls.length, 0);
  assert.deepEqual(nativeCalls.map(call => [call.modelId, call.sourceId, call.environmentId]), [['comfy-te-trial', 'source-one', 'env-local'], ['comfy-te-trial', '', 'env-local']]);
  assert.equal('unloadAfter' in nativeCalls[0], false); assert.equal(remix.candidates[0].model.filename, 'trial.safetensors');
});

test('native models require node readiness, exact environment and image input availability', async t => {
  let catalog = { ready: false, models: [{ id: 'comfy-te-trial', provider: 'comfy', environmentId: 'env-local', installed: true, available: true }], reason: 'TextGenerate node is missing.' };
  const native = { async status() { return catalog; }, async generate() { assert.fail('Unavailable native model must not execute'); } };
  const f = await fixture(t, { textEncoderRuntime: native });
  await assert.rejects(f.service.analyze({ ...analyzeInput, modelId: 'comfy-te-trial' }), { code: 'image-remix-model-unavailable' });
  catalog = { ready: true, models: [{ ...catalog.models[0], environmentId: 'another-env' }] };
  await assert.rejects(f.service.analyze({ ...analyzeInput, modelId: 'comfy-te-trial' }), { code: 'image-remix-model-unavailable' });
  catalog = { ready: true, models: [{ ...catalog.models[0], environmentId: 'env-local', vision: { available: false } }] };
  await assert.rejects(f.service.analyze({ ...analyzeInput, modelId: 'comfy-te-trial' }), { code: 'image-remix-model-unavailable' });
  assert.equal(f.runtime.calls.length, 0);
});

test('managed defaults prefer installed vision and installed text without native or experimental fallback', async t => {
  const state = managedState(); state.models[0].installed = false; state.models[1].vision.installed = false;
  state.models.push({ id: 'experimental', installed: true, compatibility: 'unverified', vision: { installed: true } });
  const f = await fixture(t, { runtime: runtimeFixture(undefined, state) }), status = await f.service.status();
  assert.equal(status.analysisModelId, ''); assert.equal(status.analysisReady, false); assert.equal(status.remixModelId, 'vision');
  await assert.rejects(f.service.analyze(analyzeInput), { code: 'image-remix-model-unavailable' });
  await assert.rejects(f.service.analyze({ ...analyzeInput, modelId: 'writer' }), { code: 'image-remix-model-unavailable' });
});

test('failed explicit native generation never retries through a managed provider', async t => {
  let calls = 0;
  const native = { async status() { return { ready: true, models: [{ id: 'comfy-te-trial', provider: 'comfy', environmentId: 'env-local', installed: true, available: true }] }; }, async generate() { calls++; throw Object.assign(new Error('Exact encoder cannot execute'), { code: 'comfy-ai-generation-failed' }); } };
  const f = await fixture(t, { textEncoderRuntime: native });
  const initial = await f.service.analyze({ ...analyzeInput, modelId: 'comfy-te-trial' }), run = await terminal(f.service, initial.id);
  assert.equal(run.status, 'failed'); assert.equal(run.errorCode, 'comfy-ai-generation-failed'); assert.equal(calls, 1); assert.equal(f.runtime.calls.length, 0);
});

test('duplicate proposals receive one automatic repair on the same exact selected model', async t => {
  const repeated = output(); repeated.candidates[1].positivePrompt = repeated.candidates[0].positivePrompt;
  assert.equal(imageRemixPromptsTooSimilar(repeated.candidates[0].positivePrompt, repeated.candidates[1].positivePrompt, analysis(), keep), true);
  const f = await fixture(t, { runtime: runtimeFixture((args, count) => count === 1 ? analysis() : count === 2 ? repeated : output()) });
  const base = await analyzed(f), remix = await remixed(f, base);
  assert.equal(remix.repairAttempts, 1); assert.equal(remix.validationFailures[0].code, 'image-remix-duplicate-concepts');
  assert.deepEqual(f.runtime.calls.map(call => call.modelId), ['vision', 'writer', 'writer']);
  assert.match(f.runtime.calls[2].messages.at(-1).content, /single automatic repair/);
  assert.equal(f.service.read(base.id).analysis.prompt, analysis().prompt);
});

test('malformed and duplicate output exhaustion fails without changing the original analysis', async t => {
  const repeated = output(); repeated.candidates[2].positivePrompt = repeated.candidates[0].positivePrompt;
  const f = await fixture(t, { runtime: runtimeFixture((args, count) => count === 1 ? analysis() : count === 2 ? { candidates: [] } : repeated) });
  const base = await analyzed(f), initial = await f.service.start(remixInput(base.id)), failed = await terminal(f.service, initial.id);
  assert.equal(failed.status, 'failed'); assert.equal(failed.repairAttempts, 1); assert.equal(f.runtime.calls.length, 3);
  assert.deepEqual(failed.analysis, base.analysis); assert.equal(failed.candidates.length, 0); assert.deepEqual(f.service.read(base.id).analysis, base.analysis);
});

test('Korean card text keeps complete generation prompts in English', async t => {
  const korean = output(); korean.candidates.forEach((candidate, i) => { candidate.title = `리믹스 방향 ${i + 1}`; candidate.summary = '선택한 피사체와 구도를 유지하며 배경을 바꿉니다.'; });
  const f = await fixture(t, { runtime: runtimeFixture((args, count) => count === 1 ? analysis() : korean) }), base = await analyzed(f);
  const initial = await f.service.start({ ...remixInput(base.id), locale: 'ko' }), run = await terminal(f.service, initial.id);
  assert.equal(run.status, 'complete', run.error); assert.match(run.candidates[0].title, /리믹스/); assert.match(run.candidates[0].positivePrompt, /A ceramic teapot/);
  assert.match(f.runtime.calls[1].messages[0].content, /summary in Korean/);
});

test('usable English generation prompts survive a missed card-localization preference without repair', async t => {
  const f = await fixture(t), base = await analyzed(f);
  const initial = await f.service.start({ ...remixInput(base.id), locale: 'ko' }), run = await terminal(f.service, initial.id);
  assert.equal(run.status, 'complete', run.error); assert.equal(run.repairAttempts, 0); assert.equal(f.runtime.calls.length, 2);
  assert.equal(run.candidates[0].title, 'Midnight observatory'); assert.equal(run.candidates[0].positivePrompt, output().candidates[0].positivePrompt);
});

test('cancel and busy preserve completed analysis and drain the exact running task', async t => {
  const gate = deferred(), called = deferred();
  const runtime = runtimeFixture((args, count) => {
    if (count === 1) return analysis();
    called.resolve(); args.signal.addEventListener('abort', () => gate.reject(Object.assign(new Error('Aborted'), { name: 'AbortError' })), { once: true }); return gate.promise;
  });
  const f = await fixture(t, { runtime }), base = await analyzed(f), run = await f.service.start(remixInput(base.id)); await called.promise;
  await assert.rejects(f.service.start(remixInput(base.id)), { code: 'image-remix-busy' });
  const response = await f.service.handle({ method: 'POST', path: `/api/image/remix/runs/${run.id}/cancel` }); assert.equal(response.data.run.cancelRequested, true);
  const canceled = await terminal(f.service, run.id); assert.equal(canceled.status, 'canceled'); assert.deepEqual(canceled.analysis, base.analysis); assert.equal(canceled.candidates.length, 0);
  assert.deepEqual(f.service.read(base.id).analysis, base.analysis); assert.equal((await f.service.status()).activeRun, null);
});

test('shutdown interrupts in-flight work, preserves provenance, does not close shared runtimes and rejects new work', async t => {
  const gate = deferred(), called = deferred(); let runtimeClosed = false;
  const runtime = runtimeFixture((args, count) => { if (count === 1) return analysis(); called.resolve(); args.signal.addEventListener('abort', () => gate.reject(Object.assign(new Error('Aborted'), { name: 'AbortError' })), { once: true }); return gate.promise; });
  runtime.close = () => { runtimeClosed = true; };
  const f = await fixture(t, { runtime }), base = await analyzed(f), run = await f.service.start(remixInput(base.id)); await called.promise;
  const firstClose = f.service.close(); assert.equal(f.service.close(), firstClose); await firstClose;
  assert.equal(runtimeClosed, false); assert.throws(() => f.service.read(run.id), { code: 'image-remix-stopped' });
  f.service = await createImageRemixService(f.options);
  const interrupted = f.service.read(run.id); assert.equal(interrupted.status, 'interrupted'); assert.deepEqual(interrupted.analysis, base.analysis);
  assert.equal(f.service.read(base.id).status, 'complete');
});

test('persisted queued/running work becomes interrupted on startup and remains inspectable', async t => {
  const f = await fixture(t), base = await analyzed(f); await f.service.close();
  const db = new DatabaseSync(path.join(f.directory, 'image-remix.sqlite3'));
  const pending = { ...structuredClone(base), id: 'image_remix_stale', status: 'running', phase: 'analyzing', analysis: null, finishedAt: '' };
  db.prepare('INSERT INTO image_remix_runs VALUES(?,?,?,?)').run(pending.id, pending.status, pending.createdAt, JSON.stringify(pending)); db.close();
  f.service = await createImageRemixService(f.options);
  assert.equal(f.service.read(pending.id).status, 'interrupted'); assert.equal(f.service.read(pending.id).source.sha256, base.source.sha256);
  assert.equal((await f.service.status()).activeRun, null);
});

test('generation provenance is resolved from immutable completed candidates and includes user edits separately', async t => {
  const f = await fixture(t), base = await analyzed(f), remix = await remixed(f, base), candidate = remix.candidates[0], reference = { runId: remix.id, candidateId: candidate.id };
  const exact = f.service.resolveProvenance('env-local', reference, candidate.positivePrompt);
  assert.equal(exact.promptEdited, false); assert.equal(exact.analysisId, base.id); assert.equal(exact.source.sha256, base.source.sha256); assert.equal(exact.sourcePrompt, analysis().prompt);
  const editedPrompt = candidate.positivePrompt + ' Fine mist surrounds the distant mountain peaks.';
  const edited = f.service.resolveProvenance('env-local', reference, editedPrompt);
  assert.equal(edited.promptEdited, true); assert.equal(edited.positivePrompt, editedPrompt); assert.equal(edited.candidate.positivePrompt, candidate.positivePrompt);
  edited.candidate.positivePrompt = 'tampered'; edited.keep.splice(0); edited.source.name = 'tampered';
  assert.equal(f.service.read(remix.id).candidates[0].positivePrompt, candidate.positivePrompt); assert.deepEqual(f.service.read(remix.id).input.keep, keep); assert.equal(f.service.read(remix.id).source.name, 'Original teapot.png');
  assert.throws(() => f.service.resolveProvenance('another-env', reference, editedPrompt), { code: 'image-remix-provenance-context-changed' });
  assert.throws(() => f.service.resolveProvenance('env-local', { ...reference, candidateId: 'candidate-missing' }, editedPrompt), { code: 'image-remix-candidate-not-found' });
  assert.throws(() => f.service.resolveProvenance('env-local', { runId: base.id, candidateId: candidate.id }, editedPrompt), { code: 'image-remix-provenance-not-complete' });
  assert.throws(() => f.service.resolveProvenance('env-local', { ...reference, sourcePrompt: 'client replacement' }, editedPrompt), { code: 'image-remix-invalid-provenance' });
  assert.equal(JSON.stringify(exact).includes('data:image'), false); assert.equal(JSON.stringify(exact).includes('buffer'), false);
});

test('invalid images, missing runs, failed analysis and endpoint methods cannot start a remix', async t => {
  const f = await fixture(t, { runtime: runtimeFixture(() => ({ unexpected: true })) });
  const initial = await f.service.analyze(analyzeInput), failed = await terminal(f.service, initial.id);
  assert.equal(failed.status, 'failed'); assert.equal(f.runtime.calls.length, 2);
  assert.throws(() => f.service.start(remixInput(failed.id)), { code: 'image-remix-analysis-required' });
  assert.throws(() => f.service.resolveProvenance('env-local', { runId: failed.id, candidateId: 'candidate-one' }, 'An English prompt.'), { code: 'image-remix-provenance-not-complete' });
  assert.throws(() => f.service.read('missing-run'), { code: 'image-remix-run-not-found' });
  assert.equal(await f.service.handle({ method: 'GET', path: '/api/other/status' }), null);
  await assert.rejects(f.service.handle({ method: 'GET', path: '/api/image/remix/analyze' }), { code: 'image-remix-endpoint-not-found' });
  const bad = await fixture(t, { readSourceImage: async () => ({ buffer: Buffer.from('not an image'), name: 'Invalid.png' }) });
  await assert.rejects(bad.service.analyze(analyzeInput), { code: 'image-remix-invalid-source' }); assert.equal(bad.runtime.calls.length, 0);
});

test('starting lock survives status awaits and shutdown cannot enqueue after closing', async t => {
  const gate = deferred(), called = deferred(), runtime = runtimeFixture();
  runtime.status = () => { called.resolve(); return gate.promise; };
  const f = await fixture(t, { runtime }), request = f.service.analyze(analyzeInput); await called.promise;
  await assert.rejects(f.service.analyze(analyzeInput), { code: 'image-remix-busy' });
  const closing = f.service.close(); gate.resolve(managedState()); await assert.rejects(request, { code: 'image-remix-stopped' }); await closing;
  assert.equal(runtime.calls.length, 0);
});

test('English scene analysis retains balanced original lettering in other scripts', () => {
  for (const lettering of ['"안녕"', '“こんにちは”', '「欢迎」', "'Привет'", '“مرحبا”']) {
    const source = analysis(); source.prompt += ` A sign reads ${lettering}.`;
    assert.equal(normalizeImageRemixAnalysis(source).prompt, source.prompt);
  }
  const source = analysis(); source.prompt += ' A wall carries a sign reading "안녕".'; source.traits.background = 'a sign reading "안녕"';
  assert.equal(normalizeImageRemixAnalysis(source).traits.background, source.traits.background);
});

test('candidate prompt quotations belong to the source while card labels can include visible lettering', () => {
  const source = analysis(); source.prompt += ' A sign reads "안녕".';
  const input = normalizeImageRemixInput(remixInput('analysis-one')), candidates = output();
  candidates.candidates.forEach(candidate => { candidate.positivePrompt += ' A sign reads “안녕”.'; });
  assert.equal(normalizeImageRemixOutput(candidates, input, source, {}).length, 3);
  const foreignQuote = structuredClone(candidates); foreignQuote.candidates[0].positivePrompt += ' A second sign reads "새 문구".';
  assert.throws(() => normalizeImageRemixOutput(foreignQuote, input, source, {}), { code: 'image-remix-output-language' });
  const foreignTitle = structuredClone(candidates); foreignTitle.candidates[0].title = 'The "안녕" sign';
  assert.equal(normalizeImageRemixOutput(foreignTitle, input, source, {})[0].title, 'The "안녕" sign');
  const foreignSummary = structuredClone(candidates); foreignSummary.candidates[0].summary = 'The sign reads "안녕".';
  assert.equal(normalizeImageRemixOutput(foreignSummary, input, source, {})[0].summary, 'The sign reads "안녕".');
});

test('scene quotations cannot disguise prose written in another script', () => {
  for (const prose of ['붉은 로봇 옆에 "hello"가 있다.', 'Красный робот стоит рядом со знаком "hello".', 'يوجد روبوت بجانب "hello".', '"English words inside a quote"', 'A sign reads "안녕']) {
    const source = analysis(); source.prompt = prose;
    assert.throws(() => normalizeImageRemixAnalysis(source), { code: 'image-remix-output-language' });
  }
  const source = analysis(); source.prompt += ' A sign reads "안녕".';
  const candidates = output(); candidates.candidates[0].positivePrompt += ' 그리고 다른 배경이 보인다.';
  assert.throws(() => normalizeImageRemixOutput(candidates, normalizeImageRemixInput(remixInput('analysis-one')), source, {}), { code: 'image-remix-output-language' });
});

test('nested raw observations remain exact while retained anchors exclude a changed observation', () => {
  const nested = analysis(); nested.prompt = nested.prompt.replace(nested.traits.subject, 'A stylized red robot figure standing'); nested.traits.subject = 'A stylized red robot figure standing'; nested.traits.color = 'red';
  assert.deepEqual(normalizeImageRemixAnalysis(nested), nested);
  const snapshot = structuredClone(nested), anchors = deriveImageRemixKeepAnchors(normalizeImageRemixInput(remixInput('analysis-one')), nested);
  assert.deepEqual(anchors.subject, ['A stylized', 'robot figure standing']); assert.deepEqual(nested, snapshot);
  const independent = analysis(); independent.prompt += ' The robot has a centered stance and a red body.'; independent.traits.subject = 'centered stance'; independent.traits.color = 'red';
  assert.deepEqual(deriveImageRemixKeepAnchors(normalizeImageRemixInput(remixInput('analysis-one')), independent).subject, ['centered stance']);
  const longerPhrase = analysis(); longerPhrase.prompt += ' A translucent glass figure stands in an unusually realistic depiction.'; longerPhrase.traits.subject = 'A translucent glass figure'; longerPhrase.traits.style = 'unusually realistic depiction';
  assert.equal(normalizeImageRemixAnalysis(longerPhrase).traits.style, 'unusually realistic depiction');
});

test('a malformed exact source trait repairs once on the same model and accepts its overlapping raw observations', async t => {
  const nested = analysis(); nested.prompt = nested.prompt.replace(nested.traits.subject, 'A stylized red robot figure standing'); nested.traits.subject = 'A stylized red robot figure standing'; nested.traits.color = 'red';
  const malformed = structuredClone(nested); malformed.traits.subject = 'A robot description absent from the source prompt';
  const f = await fixture(t, { runtime: runtimeFixture((args, count) => count === 1 ? malformed : nested) }), base = await analyzed(f);
  assert.equal(base.repairAttempts, 1); assert.equal(base.validationFailures[0].code, 'image-remix-invalid-traits');
  assert.deepEqual(f.runtime.calls.map(call => call.modelId), ['vision', 'vision']);
  const repair = JSON.parse(f.runtime.calls[1].messages.at(-1).content);
  assert.match(repair.validationError, /copied exactly/); assert.match(repair.repair, /single automatic repair/);
  assert.deepEqual(base.analysis.traits, nested.traits); assert.equal(base.analysis.prompt, nested.prompt);
});

const detailedScene = ' Its square head has two circular eyes, a tiny antenna, articulated metal legs, rounded feet, a compact body, smooth shoulders, curved arms, detailed joints, and a small chest panel. A wooden table beside the window holds one cup, three books, a folded cloth, several pencils, an empty vase, and a neatly stacked set of papers. The distant garden is visible through a rectangular frame, with broad leaves, stone paths, weathered gates, and fine branches occupying the scene. The image uses clear forms and careful visual detail.';
test('single-category alternatives can retain a long protected scene while changing their mood meaningfully', () => {
  const source = analysis(); source.prompt += detailedScene;
  const input = normalizeImageRemixInput({ ...remixInput('analysis-one'), keep: IMAGE_REMIX_CATEGORIES.filter(category => category !== 'mood'), change: ['mood'] });
  const moods = ['a frightening atmosphere', 'a joyful atmosphere', 'a solemn atmosphere'];
  const candidates = { candidates: moods.map((mood, index) => ({ title: ['Frightening scene', 'Joyful scene', 'Solemn scene'][index], summary: 'The unchanged scene receives a different emotional atmosphere.', keep: input.keep, change: input.change, positivePrompt: source.prompt.replace(source.traits.mood, mood) })) };
  assert.equal(normalizeImageRemixOutput(candidates, input, source, {}).length, 3);
  for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) assert.equal(imageRemixPromptsTooSimilar(candidates.candidates[i].positivePrompt, candidates.candidates[j].positivePrompt, source, input.keep), false);
});

test('protected scene removal still rejects exact and cosmetic duplicate concepts', () => {
  const source = analysis(); source.prompt += detailedScene;
  const selectedKeep = IMAGE_REMIX_CATEGORIES.filter(category => category !== 'mood'), prompt = source.prompt.replace(source.traits.mood, 'a joyful atmosphere');
  for (const variant of [prompt, prompt.toUpperCase(), prompt.replaceAll('.', '!'), prompt.replace('a joyful atmosphere', 'a very joyful atmosphere'), prompt.replace('a joyful atmosphere', 'a quite joyful atmosphere')]) assert.equal(imageRemixPromptsTooSimilar(prompt, variant, source, selectedKeep), true);
  assert.equal(imageRemixPromptsTooSimilar(prompt.replace('a joyful atmosphere', 'a joyful carefree atmosphere'), prompt.replace('a joyful atmosphere', 'a carefree joyful atmosphere'), source, selectedKeep), true);
  // A new shared scene that was never observed in the source is not a source
  // preservation exemption for mostly identical proposals.
  assert.equal(imageRemixPromptsTooSimilar(prompt, prompt.replace('a joyful atmosphere', 'a solemn atmosphere'), analysis(), selectedKeep), true);
});

test('an observed red trait needs a whole-word source occurrence rather than centered or adjacent letters/numbers', () => {
  for (const suffix of ['', ' An éred ornament appears.', ' A redé ornament appears.', ' A red2 ornament appears.', ' A 2red ornament appears.']) {
    const source = analysis(); source.traits.color = 'red'; source.prompt += suffix;
    assert.throws(() => normalizeImageRemixAnalysis(source), { code: 'image-remix-invalid-traits' });
  }
  const source = analysis(); source.traits.color = 'red'; source.prompt += ' A red ribbon is visible.';
  assert.equal(normalizeImageRemixAnalysis(source).traits.color, 'red');
});

test('a kept red trait cannot be fulfilled by centered or embedded letters/numbers in the candidate', () => {
  const source = analysis(); source.traits.color = 'red'; source.prompt += ' A red ribbon is visible.';
  const input = normalizeImageRemixInput({ ...remixInput('analysis-one'), keep: ['subject', 'composition', 'color', 'style'], change: ['background', 'lighting', 'mood'] });
  for (const suffix of ['', ' An éred ornament appears.', ' A redé ornament appears.', ' A red2 ornament appears.', ' A 2red ornament appears.']) {
    const candidates = output(input); candidates.candidates.forEach(candidate => { candidate.positivePrompt += suffix; });
    assert.throws(() => normalizeImageRemixOutput(candidates, input, source, {}), { code: 'image-remix-kept-trait-missing' });
  }
  const candidates = output(input); candidates.candidates.forEach(candidate => { candidate.positivePrompt += ' A red ribbon is visible.'; });
  assert.equal(normalizeImageRemixOutput(candidates, input, source, {}).length, 3);
});

test('exact source anchors retain case/spacing and duplicate removal cannot erase red from centered', () => {
  for (const replacement of ['a centered tabletop composition with a low viewpoint', 'A centered  tabletop composition with a low viewpoint']) {
    const source = analysis(); source.prompt = source.prompt.replace(source.traits.composition, replacement);
    assert.throws(() => normalizeImageRemixAnalysis(source), { code: 'image-remix-invalid-traits' });
    const candidates = output(); candidates.candidates[0].positivePrompt = candidates.candidates[0].positivePrompt.replace(analysis().traits.composition, replacement);
    assert.throws(() => normalizeImageRemixOutput(candidates, normalizeImageRemixInput(remixInput('analysis-one')), analysis(), {}), { code: 'image-remix-kept-trait-missing' });
  }
  assert.equal(imageRemixPromptsTooSimilar('centered composition', 'cente composition', { traits: { color: 'red' } }, ['color']), false);
});

test('keeping the physical robot while changing color permits blue and still enforces each exact physical fragment', () => {
  const source = analysis(); source.prompt = source.prompt.replace(source.traits.subject, 'A red toy robot with a square head and rounded limbs'); source.traits.subject = 'A red toy robot with a square head and rounded limbs'; source.traits.color = 'red';
  const input = normalizeImageRemixInput(remixInput('analysis-one')), snapshot = structuredClone(source), anchors = deriveImageRemixKeepAnchors(input, source);
  assert.deepEqual(anchors.subject, ['toy robot with a square head and rounded limbs']);
  const candidates = output(input); candidates.candidates.forEach(candidate => { candidate.positivePrompt = candidate.positivePrompt.replace(analysis().traits.subject, 'A blue toy robot with a square head and rounded limbs'); });
  assert.equal(normalizeImageRemixOutput(candidates, input, source, {}).length, 3);
  const changedPhysicalDetail = structuredClone(candidates); changedPhysicalDetail.candidates[0].positivePrompt = changedPhysicalDetail.candidates[0].positivePrompt.replace('square head', 'round head');
  assert.throws(() => normalizeImageRemixOutput(changedPhysicalDetail, input, source, {}), { code: 'image-remix-kept-trait-missing' });
  const replacedEntity = structuredClone(candidates); replacedEntity.candidates[0].positivePrompt = replacedEntity.candidates[0].positivePrompt.replace('toy robot', 'toy rabbit');
  assert.throws(() => normalizeImageRemixOutput(replacedEntity, input, source, {}), { code: 'image-remix-kept-trait-missing' });
  const messages = imageRemixMessages(input, source), data = JSON.parse(messages[1].content);
  assert.deepEqual(data.keepAnchors, anchors); assert.deepEqual(data.analysis, source); assert.deepEqual(source, snapshot);
});

test('replacing a subject still preserves a smaller explicitly kept color and all other category anchors', () => {
  const source = analysis(); source.prompt = source.prompt.replace(source.traits.subject, 'A red toy robot with a square head and rounded limbs'); source.traits.subject = 'A red toy robot with a square head and rounded limbs'; source.traits.color = 'red';
  const input = normalizeImageRemixInput({ ...remixInput('analysis-one'), keep: IMAGE_REMIX_CATEGORIES.filter(category => category !== 'subject'), change: ['subject'] }), anchors = deriveImageRemixKeepAnchors(input, source);
  assert.deepEqual(anchors.color, ['red']);
  const subjects = ['A red wooden toy rabbit with long ears', 'A red ceramic turtle with a curved shell', 'A red folded paper crane with pointed wings'];
  const candidates = { candidates: subjects.map((subject, index) => ({ title: ['Toy rabbit', 'Ceramic turtle', 'Paper crane'][index], summary: 'A new central subject retains the original scene treatment.', keep: input.keep, change: input.change, positivePrompt: source.prompt.replace(source.traits.subject, subject) })) };
  assert.equal(normalizeImageRemixOutput(candidates, input, source, {}).length, 3);
  const wrongColor = structuredClone(candidates); wrongColor.candidates[0].positivePrompt = wrongColor.candidates[0].positivePrompt.replace('red', 'blue');
  assert.throws(() => normalizeImageRemixOutput(wrongColor, input, source, {}), { code: 'image-remix-kept-trait-missing' });
});

test('overlap subtraction preserves exact original fragments with case and grammar boundaries', () => {
  const source = analysis(); source.prompt = source.prompt.replace(source.traits.subject, 'A Red toy robot with a square head'); source.prompt += ' A red accent is visible.'; source.traits.subject = 'A Red toy robot with a square head'; source.traits.color = 'red';
  const input = normalizeImageRemixInput(remixInput('analysis-one')), anchors = deriveImageRemixKeepAnchors(input, source);
  assert.deepEqual(anchors.subject, ['toy robot with a square head']);
  source.prompt = source.prompt.replace(source.traits.subject, 'A redder toy robot'); source.traits.subject = 'A redder toy robot';
  assert.deepEqual(deriveImageRemixKeepAnchors(input, source).subject, ['A redder toy robot']);
});

test('fully overlapped observed kept categories fail explicitly while genuinely unobserved categories remain explicit empty lists', () => {
  const source = analysis(); source.traits.subject = 'Soft window illumination'; source.traits.color = 'Soft window illumination';
  const input = normalizeImageRemixInput(remixInput('analysis-one'));
  assert.throws(() => deriveImageRemixKeepAnchors(input, source), error => error.code === 'image-remix-retention-ambiguous' && error.statusCode === 409 && /subject.*fully covered/.test(error.message));
  assert.throws(() => imageRemixMessages(input, source), { code: 'image-remix-retention-ambiguous' });
  const unobserved = analysis(); unobserved.traits.style = '';
  assert.deepEqual(deriveImageRemixKeepAnchors(input, unobserved).style, []);
  const raw = analysis(); raw.prompt = '  ' + raw.prompt + '  '; raw.traits.subject = ' ' + raw.traits.subject;
  assert.deepEqual(normalizeImageRemixAnalysis(raw), raw);
});
