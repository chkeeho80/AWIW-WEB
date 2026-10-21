import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createDirectorExternalCompiler } from '../backend/director-mcp-video-compiler.mjs';
import { createDirectorExternalVideoDriver } from '../backend/director-mcp-video-driver.mjs';
import { createDirectorMcpExecution } from '../backend/director-mcp-execution.mjs';
import { directorMcpExecutionDigest as digest } from '../backend/director-mcp-fingerprint.mjs';
import { directorStoryFingerprint } from '../backend/director-story.mjs';
import { createExternalDirectorNativePins } from '../backend/comfy-video-director-external.mjs';
import { createDirectorMcpGuidance, directorMcpRecipeRules } from '../backend/director-mcp-guidance.mjs';

const copy = value => structuredClone(value);
const sha = value => createHash('sha256').update(value).digest('hex');
const generationTopics = (await Promise.all(['planning', 'recipe-rules'].map(topic => createDirectorMcpGuidance().read({ topic })))).map(value => value.appliedGuidance.topics[0]);
const generationGuidance = selected => ({ guidanceVersion: 'director-film-guidance-v1', topics: copy(generationTopics), recipeRules: directorMcpRecipeRules(selected) });
const deferred = () => { let resolve; const promise = new Promise(yes => { resolve = yes; }); return { promise, resolve }; };
const binding = { adapterId: 'comfy', installationId: 'installation-one', profileId: 'profile-one' };
const image = (id = 'source-one', buffer = Buffer.from('exact owned source image')) => ({
  id, kind: 'source', width: 640, height: 384, size: buffer.length, buffer, digest: sha(buffer),
});

function project() {
  const story = { id: 'story-one', title: 'A window', synopsis: 'Three quiet shots.', bible: 'One room.', script: 'A quiet window.',
    endingPrompt: 'THE FINAL SHOT MUST END WITH A RED BALLOON.', characters: [], locations: [], beats: [] };
  const shot = (id, duration) => ({ id, title: id, prompt: 'Saved planning prompt for ' + id, connection: 'cut', duration,
    referenceIds: [], startState: 'A closed window.', action: 'Light moves.', endState: 'The room is brighter.', dialogue: [], sound: {} });
  return { id: 'director-one', revision: 7, name: 'A window', environmentId: 'env-one', recipeId: 'test-video',
    videoSettings: {}, references: [], authoring: { mode: 'external-mcp', genre: 'film', originalRequest: 'Preserve this request.', requirements: [], referenceReceipts: [], appliedGuidance: generationGuidance(recipe()) },
    story, plan: { title: 'A window', storyId: story.id, storyFingerprint: directorStoryFingerprint(story),
      shots: [shot('first', 4), shot('middle', 5), shot('last', 6)] } };
}
function recipe() {
  return { id: 'test-video', name: 'Native test profile', version: 3, available: true, modes: ['text', 'image'],
    supportsReferenceImages: false, supportsLastFrame: true, supportsGuideImage: false,
    defaults: { width: 640, height: 384, fps: 24, frames: 121, steps: 20, cfg: 3, seed: 42,
      models: { primary: 'existing-model.safetensors', vae: 'existing-vae.safetensors' }, output: { format: 'mp4' } },
    limits: { frames: { min: 25, max: 241, step: 8, offset: 1 } } };
}
function compilerFixture() {
  const state = { recipe: recipe(), image: image(), calls: [], preflight: undefined };
  const ports = {
    getEnvironment: async id => { state.calls.push(['environment', id]); return { id }; },
    videoCatalog: async id => { state.calls.push(['catalog', id]); return { recipes: [copy(state.recipe)] }; },
    videoPreflight: async (id, body) => {
      state.calls.push(['preflight', id, copy(body)]);
      return state.preflight ? state.preflight(id, body) : { settings: copy(body.settings), executionBinding: copy(binding) };
    },
    readSourceImage: async (id, sourceId) => { state.calls.push(['read-source', id, sourceId]); return { ...state.image, id: sourceId }; },
    runtime: { generate() { assert.fail('No local reasoning is allowed.'); }, status() { assert.fail('No local model readiness call is allowed.'); } },
    prepare() { assert.fail('Compilation must not upload source inputs.'); },
    generate() { assert.fail('Compilation must not submit native generation.'); },
  };
  return { state, ports, compile: createDirectorExternalCompiler(ports) };
}
function addReference(work, source = image()) {
  work.references.push({ id: 'ref-one', sourceId: source.id, label: 'Owned subject', role: 'character' });
  work.authoring.referenceReceipts.push({ referenceId: 'ref-one', sourceId: source.id, environmentId: work.environmentId,
    revision: source.digest, width: source.width, height: source.height, origin: 'cached-source' });
  work.plan.shots[1].referenceIds = ['ref-one'];
  return work;
}
const input = (shotId = 'middle', settings) => ({ shotId, executionInput: { prompt: 'Exact external prompt. No automatic story ending.', ...(settings ? { settings } : {}) } });

test('compile admits exactly the selected original-position cut and preserves all authored content', async () => {
  const f = compilerFixture(), work = project(), before = copy(work), request = input();
  const snapshot = await f.compile(work, request);
  assert.deepEqual(work, before);
  assert.equal(snapshot.shotId, 'middle'); assert.equal(snapshot.originalShotIndex, 1);
  assert.equal(snapshot.scene.id, 'middle'); assert.equal(snapshot.scene.continuation, null);
  assert.equal(snapshot.scene.settings.prompt, request.executionInput.prompt);
  assert.equal(snapshot.scene.settings.prompt.includes(work.story.endingPrompt), false);
  assert.equal(snapshot.scene.settings.frames, 121); assert.equal(snapshot.generatedDuration, 121 / 24);
  assert.deepEqual(snapshot.visibleRange, { start: 0, end: 5 }); assert.equal(snapshot.scene.trimEnd, 5);
  assert.equal(snapshot.scene.random, false); assert.equal(snapshot.mediaReview, 'not-evaluated');
  assert.equal(snapshot.requirementsFingerprint, digest(work.authoring.requirements || []));
  assert.deepEqual(snapshot.appliedGuidance, work.authoring.appliedGuidance); assert.equal(snapshot.appliedGuidanceFingerprint, digest(work.authoring.appliedGuidance));
  assert.deepEqual(snapshot.recipeRules, directorMcpRecipeRules(f.state.recipe));
  assert.equal(f.state.calls.filter(row => row[0] === 'preflight').length, 1);
  assert.deepEqual(f.state.calls.map(row => row[0]), ['environment', 'catalog', 'preflight']);
  const { snapshotFingerprint, ...body } = snapshot;
  assert.equal(snapshotFingerprint, digest(body));
});

test('compile uses current sampling/frame constraints rather than authoring duration bounds or native randomization', async () => {
  const f = compilerFixture(), work = project();
  f.state.recipe.samplingProfiles = [{ id: 'fast', available: true, fixedSteps: true, steps: 4, sampler: 'euler', scheduler: 'simple' }];
  work.authoring.appliedGuidance = generationGuidance(f.state.recipe);
  const snapshot = await f.compile(work, input('middle', { random: true, samplingProfileId: 'fast', steps: 12 }));
  assert.equal(snapshot.scene.settings.steps, 4); assert.equal(snapshot.scene.settings.samplingProfileId, 'fast');
  assert.equal(snapshot.samplingDefinition.id, 'fast'); assert.equal(snapshot.seedPolicy.requestedRandom, true);
  assert.equal(snapshot.scene.random, false); assert.equal(snapshot.seedPolicy.actualSeed, snapshot.scene.settings.seed);
  assert.ok(Number.isSafeInteger(snapshot.scene.settings.seed));
  work.plan.shots[1].duration = 11;
  await assert.rejects(f.compile(work, input('middle', { samplingProfileId: 'fast' })), error => error.code === 'director_duration_requires_split');
  assert.equal(f.state.calls.filter(row => row[0] === 'preflight').length, 1);
});

test('explicit execution mode precedes saved work mode and only omitted modes use input inference', async t => {
  const cases = [
    { name: 'saved image mode needs its source even when execution mode is omitted', workMode: 'image', rejects: true },
    { name: 'saved text mode keeps text on a reference-capable recipe', workMode: 'text', referenceRecipe: true, expected: 'text' },
    { name: 'saved image mode keeps the starting image on a reference-capable recipe', workMode: 'image', referenceRecipe: true, source: true, expected: 'image' },
    { name: 'saved reference mode keeps ordered references', workMode: 'reference', referenceRecipe: true, source: true, expected: 'reference' },
    { name: 'explicit execution text overrides saved image mode', workMode: 'image', executionMode: 'text', expected: 'text' },
    { name: 'explicit execution image overrides saved text mode', workMode: 'text', executionMode: 'image', source: true, expected: 'image' },
    { name: 'explicit execution reference overrides saved image mode', workMode: 'image', executionMode: 'reference', referenceRecipe: true, source: true, expected: 'reference' },
    { name: 'omitted modes infer text without images', expected: 'text' },
    { name: 'omitted modes infer image from a selected reference', source: true, expected: 'image' },
    { name: 'omitted modes infer the native reference profile', referenceRecipe: true, source: true, expected: 'reference' },
    { name: 'recipe default mode is not an explicit work choice', defaultMode: 'image', expected: 'text' },
    { name: 'invalid saved mode cannot fall back', workMode: '', rejects: true },
    { name: 'invalid execution mode cannot fall back to saved mode', workMode: 'text', executionMode: '', rejects: true },
  ];
  for (const row of cases) await t.test(row.name, async () => {
    const f = compilerFixture(), work = project();
    if (row.workMode !== undefined) work.videoSettings.mode = row.workMode;
    if (row.defaultMode !== undefined) f.state.recipe.defaults.mode = row.defaultMode;
    if (row.referenceRecipe) { f.state.recipe.modes = ['text', 'image', 'reference']; f.state.recipe.supportsReferenceImages = true; }
    if (row.source) addReference(work, f.state.image);
    work.authoring.appliedGuidance = generationGuidance(f.state.recipe);
    const before = copy(work), request = input('middle', row.executionMode === undefined ? undefined : { mode: row.executionMode });
    if (row.rejects) {
      await assert.rejects(f.compile(work, request), error => error.statusCode === 409);
      assert.equal(f.state.calls.some(call => ['preflight', 'read-source'].includes(call[0])), false);
    } else {
      const snapshot = await f.compile(work, request);
      assert.equal(snapshot.scene.settings.mode, row.expected);
      if (row.expected === 'image') assert.equal(snapshot.scene.settings.sourceId, 'source-one');
      if (row.expected === 'reference') assert.deepEqual(snapshot.scene.settings.referenceSourceIds, ['source-one']);
      assert.equal(f.state.calls.filter(call => call[0] === 'preflight').length, 1);
    }
    assert.deepEqual(work, before);
  });
});

test('a short editorial image shot uses the native minimum generation length and retains its exact visible range', async () => {
  const f = compilerFixture(), work = addReference(project(), f.state.image);
  work.videoSettings.mode = 'image'; work.plan.shots[1].duration = 1.5;
  f.state.recipe.limits.frames.min = 121;
  work.authoring.appliedGuidance = generationGuidance(f.state.recipe);
  const before = copy(work), snapshot = await f.compile(work, input());
  assert.equal(snapshot.scene.settings.mode, 'image'); assert.equal(snapshot.scene.settings.sourceId, 'source-one');
  assert.equal(snapshot.scene.settings.frames, 121); assert.equal(snapshot.generatedDuration, 121 / 24);
  assert.equal(snapshot.requestedDuration, 1.5); assert.deepEqual(snapshot.visibleRange, { start: 0, end: 1.5 });
  assert.equal(snapshot.scene.trimStart, 0); assert.equal(snapshot.scene.trimEnd, 1.5);
  assert.deepEqual(work, before);
});

test('generation pins the exact applied guidance and actual recipe rules without inventing a missing recipe version', async () => {
  const f = compilerFixture(), work = project(); delete f.state.recipe.version;
  const guidance = createDirectorMcpGuidance({ getProject: async () => work, readRecipe: async () => f.state.recipe });
  const response = await guidance.read({ topic: 'duration', projectId: work.id });
  response.appliedGuidance.topics.push(...copy(generationTopics));
  work.authoring.appliedGuidance = copy(response.appliedGuidance);
  const before = copy(work), snapshot = await f.compile(work, input());
  assert.deepEqual(work, before); assert.deepEqual(snapshot.appliedGuidance, response.appliedGuidance);
  assert.equal(snapshot.appliedGuidanceFingerprint, digest(response.appliedGuidance));
  assert.deepEqual(snapshot.recipeRules, directorMcpRecipeRules(f.state.recipe));
  assert.equal(snapshot.recipeRules.recipeVersion, null); assert.equal(snapshot.recipeVersion, null);
  assert.equal(snapshot.recipeRules.rulesDigest, digest(snapshot.recipe));
  assert.deepEqual(snapshot.recipe.defaults, f.state.recipe.defaults);
  work.authoring.appliedGuidance.topics[0].contentDigest = 'b'.repeat(64); f.state.recipe.defaults.width = 768;
  assert.deepEqual(snapshot.appliedGuidance, response.appliedGuidance);
  assert.equal(snapshot.recipe.defaults.width, 640);
  const { snapshotFingerprint, ...body } = snapshot; assert.equal(snapshotFingerprint, digest(body));
});

test('stale applied guidance or recipe rules reject compilation before source access or native preflight', async t => {
  for (const variant of ['topic', 'recipe']) await t.test(variant, async () => {
    const f = compilerFixture(), work = project();
    work.authoring.appliedGuidance = generationGuidance(f.state.recipe);
    if (variant === 'topic') work.authoring.appliedGuidance.topics[0].contentDigest = 'b'.repeat(64);
    else f.state.recipe.defaults.width = 768;
    const before = copy(work);
    await assert.rejects(f.compile(work, input()), error => error.statusCode === 409);
    assert.deepEqual(work, before);
    assert.equal(f.state.calls.some(call => ['preflight', 'read-source'].includes(call[0])), false);
  });
});

test('new native generation requires planning and recipe-rule receipts tied to the exact live recipe', async t => {
  for (const variant of ['absent', 'missing-planning', 'missing-recipe-topic', 'missing-recipe-rules']) await t.test(variant, async () => {
    const f = compilerFixture(), work = project();
    if (variant === 'absent') delete work.authoring.appliedGuidance;
    else if (variant === 'missing-recipe-rules') delete work.authoring.appliedGuidance.recipeRules;
    else work.authoring.appliedGuidance.topics = work.authoring.appliedGuidance.topics.filter(row => row.topic !== (variant === 'missing-planning' ? 'planning' : 'recipe-rules'));
    const before = copy(work);
    await assert.rejects(f.compile(work, input()), error => error.statusCode === 409 && error.code === 'director_external_guidance_required');
    assert.deepEqual(work, before);
    assert.equal(f.state.calls.some(call => ['preflight', 'read-source'].includes(call[0])), false);
  });
});

test('compile rejects stale story, continuation and unavailable recipes before admitting native work', async t => {
  await t.test('an animated image output is not admitted as a Film video candidate', async () => {
    const f = compilerFixture();
    await assert.rejects(f.compile(project(), input('middle', { output: { format: 'webp' } })), error => error.code === 'director_external_unsupported_capability');
    assert.equal(f.state.calls.some(row => row[0] === 'preflight'), false);
  });
  await t.test('a saved identity exceeding the native limit is rejected before live preparation', async () => {
    const f = compilerFixture(), work = project(); work.plan.shots[1].id = 's'.repeat(129);
    await assert.rejects(f.compile(work, input(work.plan.shots[1].id)), error => error.code === 'director_external_unsupported_capability');
    assert.deepEqual(f.state.calls, []);
  });
  await t.test('stale story binding', async () => {
    const f = compilerFixture(), work = project(); work.story.script += ' Changed.';
    await assert.rejects(f.compile(work, input()), error => error.code === 'director_external_plan_stale');
    assert.deepEqual(f.state.calls, []);
  });
  await t.test('continuation remains unsupported', async () => {
    const f = compilerFixture(), work = project(); work.plan.shots[1].connection = 'continue';
    await assert.rejects(f.compile(work, input()), error => error.code === 'director_external_unsupported_capability');
    assert.deepEqual(f.state.calls, []);
  });
  await t.test('live unavailable recipe', async () => {
    const f = compilerFixture(); f.state.recipe.available = false;
    await assert.rejects(f.compile(project(), input()), error => error.code === 'director_video_setup_required');
    assert.equal(f.state.calls.some(row => row[0] === 'preflight'), false);
  });
});

test('every unsupported compiler capability has an exact safe reason without admitting native work or altering authored inputs', async t => {
  const cases = [
    ['shot-identity', work => { work.plan.shots[1].id = 's'.repeat(129); }, {}],
    ['noncut-connection', work => { work.plan.shots[1].connection = 'continue'; }, {}],
    ['output-format', () => {}, { output: { format: 'webp' } }],
    ['unsupported-mode', () => {}, { mode: 'reference' }],
    ['guide-conflict', () => {}, { mode: 'image', guideSourceId: 'saved-guide' }],
    ['reference-list-conflict', () => {}, { mode: 'text', referenceSourceIds: ['saved-list-image'] }],
    ['multiple-start-references', work => {
      work.references = [{ id: 'old-reference', sourceId: 'old-source' }, { id: 'new-reference', sourceId: 'new-source' }];
      work.plan.shots[1].referenceIds = ['old-reference', 'new-reference'];
    }, { mode: 'image', sourceId: 'new-source' }],
    ['text-mode-has-image-inputs', work => { addReference(work); }, { mode: 'text' }],
  ];
  for (const [reason, configure, settings] of cases) await t.test(reason, async () => {
    const f = compilerFixture(), work = project(); configure(work); const before = copy(work);
    await assert.rejects(f.compile(work, input(work.plan.shots[1].id, settings)), error => {
      assert.equal(error.statusCode, 409); assert.equal(error.code, 'director_external_unsupported_capability');
      assert.equal(error.capabilityReason, reason); return true;
    });
    assert.deepEqual(work, before);
    assert.equal(f.state.calls.some(row => ['preflight', 'read-source'].includes(row[0])), false);
  });
});

test('correcting only the selected starting reference preserves both source receipts and admits the intended exact image', async () => {
  const f = compilerFixture(), work = addReference(project(), f.state.image);
  work.references.push({ id: 'ref-old', sourceId: 'source-old', label: 'Retained earlier reference', role: 'character' });
  work.authoring.referenceReceipts.push({ ...copy(work.authoring.referenceReceipts[0]), referenceId: 'ref-old', sourceId: 'source-old' });
  work.plan.shots[1].referenceIds = ['ref-old', 'ref-one'];
  const preserved = copy({ references: work.references, receipts: work.authoring.referenceReceipts, otherShots: [work.plan.shots[0], work.plan.shots[2]] });
  await assert.rejects(f.compile(work, input('middle', { mode: 'image', sourceId: 'source-one' })),
    error => error.capabilityReason === 'multiple-start-references');
  work.plan.shots[1].referenceIds = ['ref-one'];
  const snapshot = await f.compile(work, input('middle', { mode: 'image', sourceId: 'source-one' }));
  assert.equal(snapshot.scene.settings.sourceId, 'source-one');
  assert.deepEqual({ references: work.references, receipts: work.authoring.referenceReceipts, otherShots: [work.plan.shots[0], work.plan.shots[2]] }, preserved);
  assert.equal(f.state.calls.filter(row => row[0] === 'preflight').length, 1);
});

test('owned image bytes are pinned before and after native preflight and never uploaded by the compiler', async () => {
  const f = compilerFixture(), work = addReference(project(), f.state.image);
  const snapshot = await f.compile(work, input());
  assert.equal(snapshot.scene.settings.mode, 'image'); assert.equal(snapshot.scene.settings.sourceId, 'source-one');
  assert.equal(snapshot.sourceReceipts[0].revision, f.state.image.digest);
  assert.deepEqual(f.state.calls.filter(row => row[0] === 'read-source').map(row => row.slice(1)), [['env-one', 'source-one'], ['env-one', 'source-one']]);
  f.state.image = image('source-one', Buffer.from('changed owned bytes'));
  await assert.rejects(f.compile(work, input()), error => error.code === 'director_external_reference_changed');
  assert.equal(f.state.calls.filter(row => row[0] === 'preflight').length, 1);
});

test('a prepared image without this work reference receipt has a distinct recoverable code and cannot reach native preflight', async () => {
  const f = compilerFixture(), work = project(), before = copy(work);
  await assert.rejects(f.compile(work, input('middle', { mode: 'image', sourceId: f.state.image.id })),
    error => error.statusCode === 409 && error.code === 'director_external_reference_receipt_missing');
  assert.deepEqual(work, before);
  assert.equal(f.state.calls.some(row => ['preflight', 'read-source'].includes(row[0])), false,
    'No source bytes are implicitly adopted and no native preparation happens for an unbound source.');
});

test('a source mutation during native preflight is rejected instead of pinning a different source', async () => {
  const f = compilerFixture(), work = addReference(project(), f.state.image);
  f.state.preflight = async (_id, body) => {
    f.state.image = image('source-one', Buffer.from('mutated while preflight awaited'));
    return { settings: copy(body.settings), executionBinding: copy(binding) };
  };
  await assert.rejects(f.compile(work, input()), error => error.code === 'director_external_reference_changed');
});

test('a source reader cannot preserve a receipt by claiming an old digest for different bytes or dimensions', async t => {
  for (const variant of ['bytes', 'size', 'dimensions']) await t.test(variant, async () => {
    const f = compilerFixture(), work = addReference(project(), f.state.image);
    if (variant === 'bytes') {
      f.state.image.buffer = Buffer.from('different source bytes');
      f.state.image.size = f.state.image.buffer.length;
    } else if (variant === 'size') f.state.image.size++;
    else f.state.image.width++;
    await assert.rejects(f.compile(work, input()), error => error.code === 'director_external_reference_changed');
    assert.equal(f.state.calls.some(row => row[0] === 'preflight'), false);
  });
});

test('reference tokens follow the exact selected native input order and keep only owned inputs', async () => {
  const f = compilerFixture(), work = addReference(project(), f.state.image);
  f.state.recipe.modes = ['reference']; f.state.recipe.supportsReferenceImages = true; f.state.recipe.maxReferenceImages = 9;
  work.authoring.appliedGuidance = generationGuidance(f.state.recipe);
  const request = input(); request.executionInput.prompt = 'The subject in <Reference ref-one> turns slowly.';
  const snapshot = await f.compile(work, request);
  assert.equal(snapshot.scene.settings.mode, 'reference');
  assert.deepEqual(snapshot.scene.settings.referenceSourceIds, ['source-one']);
  assert.equal(snapshot.scene.settings.prompt, 'The subject in <Picture 1> turns slowly.');
  await assert.rejects(f.compile(work, input('middle', { referenceSourceIds: ['foreign-source'] })), /exact native input order|pinned receipt/);
  await assert.rejects(f.compile(work, input('middle', { sourceId: 'source-one' })), /not silently discarded/);
});

test('native validation cannot silently replace the explicit prompt or image identity', async t => {
  for (const variant of ['prompt', 'source']) await t.test(variant, async () => {
    const f = compilerFixture(), work = addReference(project(), f.state.image);
    f.state.preflight = async (_id, body) => ({ settings: { ...copy(body.settings),
      ...(variant === 'prompt' ? { prompt: 'An unrelated prompt.' } : { sourceId: 'foreign-source' }) }, executionBinding: copy(binding) });
    await assert.rejects(f.compile(work, input()), error => [409, 502].includes(error.statusCode));
  });
});

test('an explicit mode cannot silently drop a submitted or saved image input', async t => {
  await t.test('explicit reference inputs in text mode', async () => {
    const f = compilerFixture(), work = addReference(project(), f.state.image); work.plan.shots[1].referenceIds = [];
    await assert.rejects(f.compile(work, input('middle', { mode: 'text', referenceSourceIds: ['source-one'] })),
      error => error.statusCode === 409);
    assert.equal(f.state.calls.some(row => row[0] === 'preflight'), false);
  });
  await t.test('saved ending image in text mode', async () => {
    const f = compilerFixture(), work = addReference(project(), f.state.image); work.plan.shots[1].referenceIds = [];
    work.plan.shots[1].lastSourceId = 'source-one';
    await assert.rejects(f.compile(work, input('middle', { mode: 'text' })), error => error.statusCode === 409);
    assert.equal(f.state.calls.some(row => row[0] === 'preflight'), false);
  });
});

function driverFixture() {
  const compiled = compilerFixture(), rows = new Map();
  const state = { calls: [], run: { id: 'run-one', status: 'running' }, candidate: undefined, nativeJob: undefined,
    getError: undefined, startError: undefined, ensureError: undefined, nativeError: undefined, preflightHold: undefined,
    measurement: { width: 640, height: 384, fps: 24, duration: 121 / 24, hasAudio: true, revision: 'exact-file-version' } };
  const env = 'env-one', child = { id: 'child-one', environmentId: env };
  const nativeAdmission = {
    async reserve({ kind, environmentId, requestId, fingerprint }) {
      state.calls.push(['reserve', requestId]);
      const row = rows.get(requestId) || { id: 'reservation-one', environmentId, requestId, requestFingerprint: fingerprint,
        mcpComposerRequest: true, mcpComposerKind: kind, status: 'submitting' };
      rows.set(requestId, row); return row;
    },
    find({ kind, environmentId, requestId }) { const row = rows.get(requestId); assert.equal(kind, 'video'); assert.equal(environmentId, env); return row; },
  };
  const pins = createExternalDirectorNativePins({ find: nativeAdmission.find,
    assertEnvironment: id => assert.equal(id, env), save: async () => state.calls.push(['persist-native-pin']) });
  nativeAdmission.pinDirector = async value => { state.calls.push(['pin', copy(value)]); return pins.pinDirector(value); };
  nativeAdmission.unpinDirector = async value => { state.calls.push(['unpin', copy(value)]); return pins.unpinDirector(value); };
  const bridge = {
    async ensure(environmentId, value) {
      state.calls.push(['ensure', environmentId, copy(value)]);
      if (state.ensureError) throw state.ensureError;
      return { project: copy(child), reused: false };
    },
    async start(environmentId, owner, options) {
      state.calls.push(['start', environmentId, copy(owner)]);
      assert.strictEqual(options.jobReservation, rows.get(owner.operationId), 'The original live native reservation must reach the worker.');
      await options.assertExecutionAdmission(); await options.assertExecutionAdmission();
      if (state.preflightHold) await state.preflightHold.promise;
      if (state.startError) throw state.startError;
      const row = rows.get(owner.operationId);
      Object.assign(row, { promptId: 'prompt-one', status: 'queued', kind: 'execution', origin: 'composer-video' });
      return { project: copy(child), run: copy(state.run) };
    },
    async get(environmentId, owner, options) {
      state.calls.push(['get', environmentId, copy(owner)]);
      if (state.getError) throw state.getError;
      if (rows.has(owner.operationId)) assert.strictEqual(options.jobReservation, rows.get(owner.operationId));
      return { project: copy(child), run: copy(state.run), candidate: copy(state.candidate),
        nativeJob: state.nativeJob || rows.get(owner.operationId), ...(state.nativeError ? { nativeError: copy(state.nativeError) } : {}) };
    },
    async stop(environmentId, owner, options) {
      state.calls.push(['stop', environmentId, copy(owner)]);
      return this.get(environmentId, owner, options);
    },
  };
  const options = { ...compiled.ports, nativeAdmission, videoProjects: { directorExternal: bridge },
    validateExecutionBinding: async (environmentId, value) => { state.calls.push(['binding', environmentId]); assert.deepEqual(value, binding); return copy(binding); },
    probeTake: async (environmentId, source) => {
      state.calls.push(['probe', environmentId, copy(source)]);
      if (state.measurement instanceof Error) throw state.measurement;
      return copy(state.measurement);
    } };
  const make = () => createDirectorExternalVideoDriver(options);
  return { state, compiled, rows, bridge, child, options, make, driver: make() };
}

test('guidance reads the selected live recipe without preflight, source access or a native reservation', async () => {
  const f = driverFixture(), work = project();
  assert.deepEqual(await f.driver.readGuidanceRecipe(work), f.compiled.state.recipe);
  assert.deepEqual(f.compiled.state.calls, [['catalog', work.environmentId]]);
  assert.deepEqual(f.state.calls, []); assert.equal(f.rows.size, 0);
  work.recipeId = 'missing-recipe';
  assert.equal(await f.driver.readGuidanceRecipe(work), undefined);
  assert.deepEqual(f.state.calls, []); assert.equal(f.rows.size, 0);
});

test('missing or conflicting inputs for an explicit work mode reject real admission without a request, quota reservation or native dispatch', async t => {
  const cases = [
    ['image mode without a starting image', work => { work.videoSettings.mode = 'image'; }],
    ['image mode with only an ending image', work => { work.videoSettings.mode = 'image'; work.plan.shots[1].lastSourceId = 'source-one'; }],
    ['text mode with a selected image', (work, f) => { work.videoSettings.mode = 'text'; addReference(work, f.compiled.state.image); }],
    ['image mode with a conflicting selected image', (work, f) => {
      addReference(work, f.compiled.state.image); work.videoSettings = { mode: 'image', sourceId: 'another-source' };
    }],
    ['image mode with an explicit reference list', work => { work.videoSettings = { mode: 'image', referenceSourceIds: ['source-one'] }; }],
    ['reference mode without required references', (work, f) => {
      work.videoSettings.mode = 'reference'; f.compiled.state.recipe.modes.push('reference'); f.compiled.state.recipe.supportsReferenceImages = true;
    }],
    ['reference mode with an incompatible starting image', (work, f) => {
      addReference(work, f.compiled.state.image); work.videoSettings = { mode: 'reference', sourceId: 'source-one' };
      f.compiled.state.recipe.modes.push('reference'); f.compiled.state.recipe.supportsReferenceImages = true;
    }],
  ];
  for (const [name, configure] of cases) await t.test(name, async t => {
    const f = driverFixture(), work = project(); configure(work, f);
    work.authoring.appliedGuidance = generationGuidance(f.compiled.state.recipe);
    const before = copy(work), db = new DatabaseSync(':memory:');
    db.exec(`CREATE TABLE director_authoring_requests (request_id TEXT PRIMARY KEY, project_id TEXT NOT NULL,
      kind TEXT NOT NULL, intent_digest TEXT NOT NULL, applied_revision INTEGER NOT NULL, created_at TEXT NOT NULL, input_json TEXT NOT NULL);`);
    const owner = createDirectorMcpExecution({ db, driver: f.driver, assertOpen: () => {},
      stored: id => { assert.equal(id, work.id); return copy(work); },
      persist: () => { assert.fail('A rejected mode must not mutate the work or create a request receipt.'); } });
    t.after(async () => { await owner.close(); db.close(); });
    const todo = { id: 'todo-middle', shotId: 'middle', purpose: 'Exact image candidate', nextAction: 'Inspect the candidate.', state: 'planned' };
    db.prepare('INSERT INTO director_external_todos(project_id,id,shot_id,payload) VALUES(?,?,?,?)')
      .run(work.id, todo.id, todo.shotId, JSON.stringify(todo));
    const request = { requestId: randomUUID(), expectedRevision: work.revision, shotId: 'middle', candidateId: 'candidate-middle',
      purpose: todo.purpose, todoId: todo.id, expectedPolicyVersion: 1, executionInput: input().executionInput };
    await assert.rejects(owner.generate(work.id, request), error => error.statusCode === 409);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(work, before);
    assert.equal(owner.summary(work.id).operationPage.total, 0);
    assert.deepEqual(owner.summary(work.id).activeOperationIds, []);
    assert.equal(owner.summary(work.id).policy.spent, 0); assert.equal(owner.summary(work.id).policy.reserved, 0);
    for (const table of ['director_authoring_requests', 'director_external_operations', 'director_external_active_targets', 'director_external_policies'])
      assert.equal(db.prepare(`SELECT count(*) AS count FROM ${table}`).get().count, 0, table);
    assert.deepEqual(JSON.parse(db.prepare('SELECT payload FROM director_external_todos WHERE project_id=? AND id=?').get(work.id, todo.id).payload), todo);
    assert.equal(f.rows.size, 0); assert.deepEqual(f.state.calls, []);
    assert.equal(f.compiled.state.calls.some(call => ['preflight', 'read-source'].includes(call[0])), false);
  });
});

async function operation(f, work = project()) {
  const snapshot = await f.driver.compile(work, input());
  return { id: randomUUID(), projectId: work.id, shotId: 'middle', requestId: randomUUID(), candidateId: 'authored-candidate-one',
    snapshot, snapshotFingerprint: snapshot.snapshotFingerprint };
}
async function start(f, op) {
  const prepared = [], receipts = [];
  const receipt = await f.driver.start(op, { onPrepared: () => prepared.push('prepared'), onReceipt: value => receipts.push(copy(value)) });
  return { receipt, prepared, receipts };
}
function complete(f, op) {
  const row = f.rows.get(op.id); Object.assign(row, { status: 'complete' });
  f.state.run.status = 'complete';
  f.state.candidate = { id: 'native-candidate-one', promptId: row.promptId, status: 'complete', files: [
    { filename: 'cover.png', mimeType: 'image/png' },
    { filename: 'exact-video.mp4', mimeType: 'video/mp4', subfolder: 'video', type: 'output', path: 'MUST NOT LEAK', size: 512 },
  ] };
}

test('start uses one owned native-domain reservation and forwards repeated admission checks without changing the snapshot', async () => {
  const f = driverFixture(), op = await operation(f), before = copy(op);
  const result = await start(f, op);
  assert.deepEqual(op, before); assert.equal(f.rows.size, 1);
  assert.deepEqual(result.prepared, ['prepared', 'prepared']); assert.deepEqual(result.receipts, [result.receipt]);
  const owner = f.state.calls.find(row => row[0] === 'start')[2];
  assert.deepEqual(owner, { workId: op.projectId, operationId: op.id, fingerprint: digest({ domain: 'director-external-video-v1', workId: op.projectId,
    operationId: op.id, snapshotFingerprint: op.snapshotFingerprint }) });
  assert.equal(f.rows.get(op.id).requestFingerprint, owner.fingerprint);
  assert.deepEqual(f.state.calls.find(row => row[0] === 'pin')[1], { kind: 'video', environmentId: 'env-one', requestId: op.id, ...owner });
  assert.equal(f.rows.get(op.id).retainUntilDirectorSettled, true);
  assert.deepEqual(f.rows.get(op.id).directorOwner, owner);
  assert.equal(result.receipt.nativeRequestId, op.id);
});

test('a changed snapshot, changed source or live recipe is rejected without native submission', async t => {
  await t.test('snapshot tamper', async () => {
    const f = driverFixture(), op = await operation(f); op.snapshot.scene.settings.prompt += ' tampered';
    await assert.rejects(start(f, op), error => error.code === 'director_external_snapshot_changed');
    assert.deepEqual(f.state.calls, []);
  });
  await t.test('recipe drift', async () => {
    const f = driverFixture(), op = await operation(f); f.compiled.state.recipe.version++;
    await assert.rejects(start(f, op), error => error.code === 'director_external_recipe_changed' && error.definitelyNotSubmitted === true);
    assert.equal(f.rows.size, 0); assert.equal(f.state.calls.some(row => row[0] === 'start'), false);
  });
  await t.test('new recipe rule field', async () => {
    const f = driverFixture(), op = await operation(f); f.compiled.state.recipe.durationNote = 'The live recipe gained an additional duration constraint.';
    await assert.rejects(start(f, op), error => error.code === 'director_external_recipe_changed' && error.definitelyNotSubmitted === true);
    assert.equal(f.rows.size, 0); assert.equal(f.state.calls.some(row => row[0] === 'start'), false);
  });
  await t.test('source drift', async () => {
    const f = driverFixture(), op = await operation(f, addReference(project(), f.compiled.state.image));
    f.compiled.state.image = image('source-one', Buffer.from('changed after admission'));
    await assert.rejects(start(f, op), error => error.code === 'director_external_reference_changed' && error.definitelyNotSubmitted === true);
    assert.equal(f.rows.size, 0); assert.equal(f.state.calls.some(row => row[0] === 'start'), false);
  });
});

test('a retained older snapshot without applied generation guidance stays inspectable but cannot reserve or submit new native work', async () => {
  const f = driverFixture(), op = await operation(f);
  delete op.snapshot.appliedGuidance; delete op.snapshot.appliedGuidanceFingerprint;
  delete op.snapshot.snapshotFingerprint; op.snapshot.snapshotFingerprint = digest(op.snapshot); op.snapshotFingerprint = op.snapshot.snapshotFingerprint;
  const before = copy(op);
  await assert.rejects(start(f, op), error => error.code === 'director_external_guidance_required' && error.definitelyNotSubmitted === true);
  assert.equal(f.rows.size, 0); assert.equal(f.state.calls.some(row => ['reserve', 'ensure', 'start'].includes(row[0])), false);
  assert.equal((await f.driver.inspect(op)).status, 'unknown');
  assert.deepEqual(op, before); assert.equal(f.rows.size, 0);
});

test('an uncertain native ACK remains unknown after driver reconstruction and inspect never reserves or submits again', async () => {
  const f = driverFixture(), op = await operation(f);
  f.state.startError = Object.assign(new Error('Synthetic ACK loss'), { statusCode: 503 });
  await assert.rejects(start(f, op), error => error.message === 'Synthetic ACK loss' && error.definitelyNotSubmitted !== true);
  const row = f.rows.get(op.id); row.status = 'unknown'; f.state.run.status = 'interrupted';
  const submits = f.state.calls.filter(row => ['reserve', 'start'].includes(row[0])).length;
  const restored = f.make(), observed = await restored.inspect(op);
  assert.equal(observed.status, 'unknown');
  assert.equal(f.state.calls.filter(row => ['reserve', 'start'].includes(row[0])).length, submits);
  const canceled = await restored.cancel(op);
  assert.equal(canceled.status, 'unknown');
  assert.equal(f.state.calls.filter(row => row[0] === 'stop').length, 1);
});

test('known native ACK and complete file are recovered with exact file index, measurements and no Film approval', async () => {
  const f = driverFixture(), op = await operation(f); await start(f, op); complete(f, op);
  const observed = await f.make().inspect(op);
  assert.equal(observed.status, 'succeeded'); assert.equal(observed.result.fileIndex, 1);
  assert.equal(observed.result.promptId, 'prompt-one'); assert.equal(observed.result.candidateId, 'authored-candidate-one');
  assert.equal(observed.result.file.filename, 'exact-video.mp4'); assert.equal('path' in observed.result.file, false);
  assert.equal(observed.result.measurement.revision, 'exact-file-version'); assert.equal(observed.result.measurement.hasAudio, true);
  assert.deepEqual(observed.result.plannedVisibleRange, { start: 0, end: 5 }); assert.equal(observed.result.placement, null);
  assert.equal(observed.result.reviewStatus, 'not-evaluated'); assert.equal(observed.result.filmStatus, 'awaiting-ai');
  assert.deepEqual(f.state.calls.find(row => row[0] === 'probe').slice(1), ['env-one', { kind: 'job', promptId: 'prompt-one', fileIndex: 1 }]);
});

test('missing media measurements or a short file never becomes a media review pass', async () => {
  const f = driverFixture(), op = await operation(f); await start(f, op); complete(f, op);
  f.state.measurement = new Error('No probe available');
  const missing = await f.driver.inspect(op);
  assert.equal(missing.status, 'succeeded'); assert.deepEqual(missing.result.measurement, { status: 'unavailable' });
  assert.equal(missing.result.reviewStatus, 'not-evaluated');
  f.state.measurement = { duration: 2, revision: 'short-file' };
  const short = await f.driver.inspect(op);
  assert.equal(short.result.measurement.plannedRangeCovered, false); assert.equal(short.result.reviewStatus, 'not-evaluated');
  assert.equal(short.result.filmStatus, 'awaiting-ai');
});

test('missing retained child or run is unknown rather than proof of failure or permission to resubmit', async () => {
  const f = driverFixture(), op = await operation(f); await start(f, op);
  f.state.getError = Object.assign(new Error('Synthetic missing child'), { statusCode: 404 });
  assert.equal((await f.driver.inspect(op)).status, 'unknown');
  f.state.getError = undefined; f.state.run = null;
  assert.equal((await f.driver.inspect(op)).status, 'unknown');
  assert.equal(f.state.calls.filter(row => row[0] === 'start').length, 1);
});

test('another native request cannot be adopted even if a cached candidate reports complete', async () => {
  const f = driverFixture(), op = await operation(f); await start(f, op); complete(f, op);
  f.state.nativeJob = { ...f.rows.get(op.id), requestId: randomUUID() };
  await assert.rejects(f.driver.inspect(op), error => error.code === 'director_external_native_owner_mismatch');
  f.state.nativeJob = { ...f.rows.get(op.id), promptId: 'foreign-prompt' };
  await assert.rejects(f.driver.inspect(op), error => error.code === 'director_external_native_owner_mismatch');
});

test('a native read failure cannot promote an earlier complete cache or retained reservation to success', async () => {
  const f = driverFixture(), op = await operation(f); await start(f, op); complete(f, op);
  f.state.nativeError = { code: 'native_offline', message: 'Native job cannot be verified now.' };
  const observed = await f.driver.inspect(op);
  assert.equal(observed.status, 'unknown'); assert.equal(observed.result, undefined);
  assert.equal(f.state.calls.some(row => row[0] === 'probe'), false);
});

test('a retained run without a native ACK cannot prove that an external operation is running', async () => {
  const f = driverFixture(), op = await operation(f);
  f.state.startError = new Error('The worker reply disappeared before native ACK.');
  await assert.rejects(start(f, op));
  const observed = await f.make().inspect(op);
  assert.equal(observed.status, 'unknown'); assert.equal(observed.receipt?.promptId, undefined);
  assert.equal(f.state.calls.filter(row => row[0] === 'start').length, 1);
});

test('a conflicting complete cache and failed or canceled native state cannot become success', async t => {
  for (const status of ['failed', 'canceled']) await t.test(status, async () => {
    const f = driverFixture(), op = await operation(f); await start(f, op); complete(f, op);
    f.rows.get(op.id).status = status;
    const observed = await f.driver.inspect(op);
    assert.notEqual(observed.status, 'succeeded'); assert.equal(observed.result, undefined);
  });
});

test('a native job from a different composer cannot use the correct request id to impersonate this video operation', async () => {
  const f = driverFixture(), op = await operation(f); await start(f, op); complete(f, op);
  f.state.nativeJob = { ...f.rows.get(op.id), mcpComposerKind: 'music', origin: 'composer-music' };
  await assert.rejects(f.driver.inspect(op), error => error.code === 'director_external_native_owner_mismatch');
});

test('recovery requires all native owner fields even when the request id and cached output match', async t => {
  for (const [field, value] of [['environmentId', 'another-environment'], ['requestFingerprint', 'another-snapshot'],
    ['mcpComposerRequest', false], ['origin', 'composer-image']]) await t.test(field, async () => {
    const f = driverFixture(), op = await operation(f); await start(f, op); complete(f, op);
    f.state.nativeJob = { ...f.rows.get(op.id), [field]: value };
    await assert.rejects(f.driver.inspect(op), error => error.code === 'director_external_native_owner_mismatch');
    assert.equal(f.state.calls.some(row => row[0] === 'probe'), false);
  });
});

test('a native completion needs a matching complete retained candidate and an actual video output', async t => {
  await t.test('candidate still running', async () => {
    const f = driverFixture(), op = await operation(f); await start(f, op); complete(f, op);
    f.state.candidate.status = 'running';
    const observed = await f.driver.inspect(op);
    assert.equal(observed.status, 'unknown'); assert.equal(observed.result, undefined);
    assert.equal(f.state.calls.some(row => row[0] === 'probe'), false);
  });
  await t.test('image-only native output', async () => {
    const f = driverFixture(), op = await operation(f); await start(f, op); complete(f, op);
    f.state.candidate.files = [{ filename: 'cover.png', mimeType: 'image/png' }];
    const observed = await f.driver.inspect(op);
    assert.equal(observed.status, 'failed'); assert.equal(observed.error.code, 'director_external_video_output_missing');
    assert.equal(observed.result, undefined); assert.equal(f.state.calls.some(row => row[0] === 'probe'), false);
  });
});

test('a native terminal failure or cancellation is distinct from Film review or media success', async t => {
  for (const status of ['failed', 'cancelled']) await t.test(status, async () => {
    const f = driverFixture(), op = await operation(f); await start(f, op); f.rows.get(op.id).status = status;
    const observed = await f.driver.inspect(op);
    assert.equal(observed.status, status === 'failed' ? 'failed' : 'canceled'); assert.equal(observed.result, undefined);
    assert.equal(f.state.calls.some(row => row[0] === 'probe'), false);
  });
});

test('recovery and cancellation must retain an already recorded exact child/run/prompt receipt', async () => {
  const f = driverFixture(), op = await operation(f), { receipt } = await start(f, op);
  op.receipt = { ...receipt, videoProjectId: 'another-child' };
  await assert.rejects(f.driver.inspect(op), error => error.code === 'director_external_native_owner_mismatch');
  await assert.rejects(f.driver.cancel(op), error => error.code === 'director_external_native_owner_mismatch');
  assert.equal(f.state.calls.filter(row => row[0] === 'stop').length, 0, 'A mismatched receipt must not cancel even the returned run.');
});

test('a poll while the owned start is still awaiting admission does not invent completion', async () => {
  const f = driverFixture(), op = await operation(f), hold = deferred(); f.state.preflightHold = hold;
  const pending = start(f, op);
  for (let turn = 0; turn < 100 && !f.state.calls.some(row => row[0] === 'start'); turn++) await new Promise(resolve => setImmediate(resolve));
  assert.ok(f.state.calls.some(row => row[0] === 'start'), 'The mocked start must reach the held native handoff.');
  const observed = await f.driver.inspect(op); assert.equal(observed.status, 'queued');
  assert.equal(f.state.calls.some(row => row[0] === 'get'), false);
  hold.resolve(); await pending;
});

test('native evidence stays pinned through unknown recovery and observation alone never unpins it', async () => {
  const f = driverFixture(), op = await operation(f); await start(f, op);
  f.rows.get(op.id).status = 'unknown'; f.state.run.status = 'interrupted';
  assert.equal((await f.make().inspect(op)).status, 'unknown');
  assert.equal(f.rows.get(op.id).retainUntilDirectorSettled, true);
  assert.equal(f.state.calls.some(row => row[0] === 'unpin'), false);
});

test('only a terminal Director operation may unpin its exact native reservation', async t => {
  for (const status of ['queued', 'running', 'canceling', 'unknown']) await t.test('retain ' + status, async () => {
    const f = driverFixture(), op = await operation(f); await start(f, op); op.status = status;
    await assert.rejects(f.driver.settle(op), error => error.statusCode === 409);
    assert.equal(f.rows.get(op.id).retainUntilDirectorSettled, true);
    assert.equal(f.state.calls.some(row => row[0] === 'unpin'), false);
  });
  for (const status of ['succeeded', 'failed', 'canceled']) await t.test('settle ' + status, async () => {
    const f = driverFixture(), op = await operation(f); await start(f, op);
    op.status = status; op.dispatchPrepared = true; op.accounting = 'spent';
    await f.driver.settle(op);
    const row = f.rows.get(op.id), owner = f.state.calls.find(entry => entry[0] === 'start')[2];
    assert.equal(row.retainUntilDirectorSettled, false);
    assert.deepEqual(f.state.calls.find(entry => entry[0] === 'unpin')[1], { kind: 'video', environmentId: 'env-one', requestId: op.id, ...owner });
    assert.equal(row.promptId, 'prompt-one'); assert.deepEqual(row.directorOwner, owner);
  });
});

test('settlement cannot release another reservation or erase an uncertain acknowledged native job', async t => {
  await t.test('native fingerprint mismatch', async () => {
    const f = driverFixture(), op = await operation(f); await start(f, op); op.status = 'failed';
    f.rows.get(op.id).requestFingerprint = 'a different input';
    await assert.rejects(f.driver.settle(op), error => error.code === 'director_external_native_owner_mismatch');
    assert.equal(f.rows.get(op.id).retainUntilDirectorSettled, true);
    assert.equal(f.state.calls.some(row => row[0] === 'unpin'), false);
  });
  await t.test('false unsubmitted claim for acknowledged job', async () => {
    const f = driverFixture(), op = await operation(f); await start(f, op);
    op.status = 'failed'; op.dispatchPrepared = false; op.accounting = 'released';
    await assert.rejects(f.driver.settle(op), error => error.statusCode === 409);
    assert.equal(f.rows.get(op.id).retainUntilDirectorSettled, true);
  });
  await t.test('missing evidence after prepared dispatch', async () => {
    const f = driverFixture(), op = await operation(f); op.status = 'failed'; op.dispatchPrepared = true; op.accounting = 'spent';
    await assert.rejects(f.driver.settle(op), error => error.statusCode === 503);
    assert.equal(f.state.calls.some(row => ['reserve', 'unpin'].includes(row[0])), false);
  });
});

test('a proven unsubmitted terminal operation releases its exact placeholder without inventing an ACK', async t => {
  await t.test('a retained placeholder', async () => {
    const f = driverFixture(), op = await operation(f); f.state.ensureError = new Error('Synthetic child admission failure');
    await assert.rejects(start(f, op), error => error.definitelyNotSubmitted === true);
    assert.equal(f.state.calls.some(row => row[0] === 'start'), false);
    op.status = 'failed'; op.dispatchPrepared = false; op.accounting = 'released';
    await f.driver.settle(op);
    const row = f.rows.get(op.id), input = f.state.calls.find(entry => entry[0] === 'unpin')[1];
    assert.equal(input.provenNotSubmitted, true); assert.equal(input.outcome, 'failed');
    assert.equal(row.retainUntilDirectorSettled, false); assert.equal(row.directorProvenNotSubmitted, true);
    assert.equal(row.promptId, undefined); assert.equal(row.status, 'failed');
  });
  await t.test('failure before reserve', async () => {
    const f = driverFixture(), op = await operation(f);
    op.status = 'failed'; op.dispatchPrepared = false; op.accounting = 'released';
    await f.driver.settle(op);
    assert.equal(f.rows.size, 0); assert.deepEqual(f.state.calls, []);
  });
});
