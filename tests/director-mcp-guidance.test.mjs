import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { createDirectorService } from '../backend/director.mjs';
import { createDirectorMcpGuidance, directorMcpRecipeRules, directorMcpRepairDecisionSchema,
  assertDirectorMcpAppliedGuidance, assertDirectorMcpGenerationGuidance, DIRECTOR_MCP_GUIDANCE_TOPICS, DIRECTOR_MCP_GUIDANCE_VERSION } from '../backend/director-mcp-guidance.mjs';
import { directorMcpExecutionDigest as digest } from '../backend/director-mcp-fingerprint.mjs';
import { assertUnlinkedPath, ensureDevelopmentDirectory, workspaceRoot } from '../tools/development-paths.mjs';

const project = () => ({ id: 'film-guidance', revision: 7, authoring: { mode: 'external-mcp', genre: 'film' },
  environmentId: 'owned-environment', recipeId: 'native-profile', videoSettings: { seed: 17 } });
const recipe = () => ({ id: 'native-profile', name: 'Native profile', available: true, modes: ['text', 'image'],
  supportsLastFrame: false, limits: { frames: { min: 124, max: 362, step: 17, offset: 5 } },
  defaults: { fps: 24, models: { primary: 'model.safetensors' } },
  compatibilityNote: 'Use compatible components.', durationNote: 'Native generation bounds; no hardware guarantee.' });
const route = '/api/director/mcp/guidance';

test('topic reads are versioned, bounded, independently immutable and have exact reproducible receipts', async () => {
  const owner = createDirectorMcpGuidance({ getProject() { throw Error('Static guidance must not read a work.'); },
    readRecipe() { throw Error('Static guidance must not probe a recipe.'); } });
  const seen = new Set();
  for (const topic of DIRECTOR_MCP_GUIDANCE_TOPICS) {
    const value = await owner.read({ topic });
    assert.equal(value.guidanceVersion, DIRECTOR_MCP_GUIDANCE_VERSION);
    assert.equal(value.topic, topic); assert.ok(value.guidance.length);
    assert.equal(Buffer.byteLength(JSON.stringify(value)) < 12000, true);
    assert.equal(value.contentDigest, digest({ genre: value.genre, guidanceVersion: value.guidanceVersion, topic, title: value.title, guidance: value.guidance }));
    assert.equal(seen.has(value.contentDigest), false); seen.add(value.contentDigest);
    assert.deepEqual(assertDirectorMcpAppliedGuidance(value.appliedGuidance), value.appliedGuidance);
    value.guidance.length = 0; value.topics.length = 0;
    assert.ok((await owner.read({ topic })).guidance.length, 'returned mutations cannot change shipped guidance');
  }
  assert.equal((await owner.read()).topic, 'start');
});

test('native minimum and used time, contextual repair alternatives and explicit stop remain separate decisions', async () => {
  const owner = createDirectorMcpGuidance();
  const duration = (await owner.read({ topic: 'duration' })).guidance.join(' ');
  assert.match(duration, /longer source.*model minimum.*trimmed/);
  assert.match(duration, /Do not reject a model.*native minimum is longer/);
  const repair = (await owner.read({ topic: 'repair-choice' })).guidance.join(' ');
  for (const alternative of ['reuse', 'trim', 'candidate', 'seed', 'reference', 'model', 'plan']) assert.match(repair, new RegExp(alternative));
  assert.match(repair, /not a fixed order or cost ranking/);
  assert.match(repair, /one repair and then stop on failure/);
  assert.match(repair, /failure ends new work even when quota remains/);
});

test('unknown fields, genres, topics, paths and duplicate query keys fail before reading any owner', async () => {
  let reads = 0;
  const owner = createDirectorMcpGuidance({ getProject() { reads++; return project(); }, readRecipe() { reads++; return recipe(); } });
  for (const input of [{ topic: 'all' }, { topic: 'radio' }, { topic: 'planning', genre: 'film' }, { topic: ['start'] },
    { projectId: '../private' }, { projectId: 'film-guidance', topic: 'start', path: '/anything' }, { topic: 'start', limit: 100 }])
    await assert.rejects(owner.read(input), error => error.statusCode === 400);
  await assert.rejects(owner.handle({ method: 'GET', path: route, query: new URLSearchParams('topic=start&topic=duration') }), error => error.statusCode === 400);
  await assert.rejects(owner.handle({ method: 'POST', path: route, query: {} }), error => error.statusCode === 405);
  assert.equal(await owner.handle({ method: 'GET', path: route + '/other', query: {} }), null);
  assert.equal(reads, 0);
});

test('owned recipe rules preserve a missing native version and bind only the exact compiler projection', async () => {
  const original = project(), selected = recipe(), calls = [];
  const owner = createDirectorMcpGuidance({ getProject(id) { calls.push(['project', id]); return original; },
    readRecipe(value) { calls.push(['recipe', value.id]); return selected; } });
  const value = await owner.read({ topic: 'recipe-rules', projectId: original.id });
  assert.deepEqual(calls, [['project', original.id], ['recipe', original.id]]);
  assert.equal(value.context.authoringRevision, original.revision);
  assert.equal(value.context.recipeRulesStatus, 'captured');
  assert.equal(value.recipeRules.recipeVersion, null); assert.equal(value.recipeRules.versionProvided, false);
  assert.deepEqual(value.recipeRulesAvailability, { available: true, reason: 'captured' });
  assert.equal(value.recipeRules.rules.version, undefined); assert.equal(value.recipeRules.rules.available, undefined);
  assert.equal(value.recipeRules.rulesDigest, digest(value.recipeRules.rules));
  assert.deepEqual(assertDirectorMcpAppliedGuidance(value.appliedGuidance, { recipe: selected }), value.appliedGuidance);
  assert.throws(() => assertDirectorMcpAppliedGuidance(value.appliedGuidance), error => error.statusCode === 409);
  assert.throws(() => assertDirectorMcpAppliedGuidance(value.appliedGuidance, { recipe: { ...selected, defaults: { fps: 25 } } }), error => error.statusCode === 409);
  assert.deepEqual(directorMcpRecipeRules({ ...selected, available: false, arbitraryCatalogMetadata: 'ignored' }), directorMcpRecipeRules(selected));
  assert.equal(directorMcpRecipeRules({ ...selected, version: 7 }).recipeVersion, 7);
  assert.equal(directorMcpRecipeRules({ ...selected, version: 'native-2.3' }).recipeVersion, 'native-2.3');
  assert.deepEqual(original, project());
});

test('missing environment or recipe never fabricates a rule receipt and local works are not converted', async () => {
  assert.deepEqual((await createDirectorMcpGuidance().read({ topic: 'recipe-rules' })).recipeRulesAvailability,
    { available: false, reason: 'project-required' });
  const unbound = createDirectorMcpGuidance({ getProject: () => ({ ...project(), environmentId: '' }),
    readRecipe() { throw Error('An unbound work must not read a recipe.'); } });
  const value = await unbound.read({ topic: 'recipe-rules', projectId: project().id });
  assert.equal(value.context.recipeRulesStatus, 'environment-unbound');
  assert.equal(value.recipeRules, undefined); assert.equal(value.appliedGuidance.recipeRules, undefined);
  const unavailable = createDirectorMcpGuidance({ getProject: project, readRecipe: () => undefined });
  assert.equal((await unavailable.read({ projectId: project().id })).context.recipeRulesStatus, 'recipe-unavailable');
  const different = createDirectorMcpGuidance({ getProject: project, readRecipe: () => ({ ...recipe(), id: 'other' }) });
  await assert.rejects(different.read({ projectId: project().id }), error => error.statusCode === 409);
  const local = createDirectorMcpGuidance({ getProject: () => ({ ...project(), authoring: { mode: 'local' } }) });
  await assert.rejects(local.read({ projectId: project().id }), error => error.statusCode === 409);
});

test('large catalog notes cannot exceed the bounded guidance response', async () => {
  const owner = createDirectorMcpGuidance({ getProject: project, readRecipe: () => ({ ...recipe(), compatibilityNote: 'x'.repeat(64000) }) });
  await assert.rejects(owner.read({ topic: 'recipe-rules', projectId: project().id }), error => error.statusCode === 413);
});

test('receipt validation rejects wrong content/version, duplicate or omitted required topics and forged authority', async () => {
  const owner = createDirectorMcpGuidance(), read = await owner.read({ topic: 'repair-choice' }), receipt = read.appliedGuidance;
  for (const forged of [{ ...receipt, guidanceVersion: 'future' }, { ...receipt, actor: 'human' },
    { ...receipt, topics: [...receipt.topics, ...receipt.topics] }, { ...receipt, topics: [] },
    { ...receipt, topics: [{ ...receipt.topics[0], contentDigest: 'a'.repeat(64) }] }])
    assert.throws(() => assertDirectorMcpAppliedGuidance(forged), error => [400, 409].includes(error.statusCode));
  assert.throws(() => assertDirectorMcpAppliedGuidance(receipt, { requiredTopics: ['duration'] }), error => error.statusCode === 409);
  const returned = assertDirectorMcpAppliedGuidance(receipt, { requiredTopics: ['repair-choice'] });
  returned.topics.length = 0; assert.equal(receipt.topics.length, 1);
});

test('per-defect decision contract records alternatives without prescribing their order or a retry budget', () => {
  const value = { defectId: 'boundary-motion', options: [
    { action: 'change-model', assessment: 'Unsupported reference mode for this model.' },
    { action: 'trim', assessment: 'The required gesture survives in another source range.' },
    { action: 'stop', assessment: 'No stop condition has been reached for this edit.' },
  ], chosenAction: 'trim', reason: 'Preserve the good native take and the required event.' };
  assert.deepEqual(directorMcpRepairDecisionSchema.parse(value), value);
  assert.equal(directorMcpRepairDecisionSchema.parse({ ...value, defectId: 'requirement:spoken-dialogue' }).defectId, 'requirement:spoken-dialogue');
  assert.deepEqual(directorMcpRepairDecisionSchema.parse({ ...value, options: [...value.options].reverse() }).options, [...value.options].reverse());
  for (const invalid of [{ ...value, chosenAction: 'reuse' }, { ...value, reason: ' ' }, { ...value, options: [value.options[0], value.options[0]] },
    { ...value, retryCount: 3 }, { ...value, approval: true }]) assert.equal(directorMcpRepairDecisionSchema.safeParse(invalid).success, false);
});

test('new native admission requires current planning and recipe guidance plus exact model rules while drafts remain separate', async () => {
  const selected = recipe(), owner = createDirectorMcpGuidance({ getProject: project, readRecipe: () => selected });
  const receipts = await Promise.all(['planning', 'recipe-rules'].map(topic => owner.read({ topic, projectId: project().id })));
  const receipt = { ...receipts[0].appliedGuidance, topics: receipts.flatMap(value => value.appliedGuidance.topics) };
  assert.deepEqual(assertDirectorMcpGenerationGuidance(receipt, { recipe: selected }), receipt);
  assert.deepEqual(assertDirectorMcpAppliedGuidance(receipts[0].appliedGuidance, { recipe: selected }), receipts[0].appliedGuidance,
    'A valid partial receipt can be stored on a draft without authorizing generation.');
  for (const invalid of [undefined, {}, receipts[0].appliedGuidance, { ...receipt, recipeRules: undefined },
    { ...receipt, topics: receipt.topics.map(row => ({ ...row, contentDigest: 'a'.repeat(64) })) }])
    assert.throws(() => assertDirectorMcpGenerationGuidance(invalid, { recipe: selected }),
      error => error.statusCode === 409 && error.code === 'director_external_guidance_required');
  assert.throws(() => assertDirectorMcpGenerationGuidance(receipt, { recipe: { ...selected, version: 'changed' } }),
    error => error.statusCode === 409 && error.code === 'director_external_guidance_required');
});

test('actual Director handle exposes the strict guidance route without local AI, model execution or project mutation', async t => {
  const root = await ensureDevelopmentDirectory(workspaceRoot, 'runs', 'director-mcp-b-audit-2026-10-22', 'guidance-tests');
  const directory = await mkdtemp(join(root, 'owner-'));
  const forbidden = () => { throw Error('Guidance must not invoke AI, generation, production or preflight.'); };
  const calls = [];
  const service = await createDirectorService({ dataDir: directory, runtime: { generate: forbidden, status: forbidden }, modelState: forbidden,
    externalExecution: { readGuidanceRecipe(value) { calls.push(value.id); return recipe(); }, compile: forbidden, start: forbidden, inspect: forbidden, cancel: forbidden },
    execution: { snapshot: forbidden, ensure: forbidden, generate: forbidden, export: forbidden }, production: { start: forbidden, catalog: forbidden } });
  t.after(async () => { await service.close(); await assertUnlinkedPath(workspaceRoot, directory); await rm(directory, { recursive: true, force: true }); });
  const created = await service.mcpAuthoring.create({ requestId: randomUUID(), genre: 'film', inputMode: 'blank', originalRequest: 'Create a quiet film.',
    environmentId: 'owned-environment', recipeId: recipe().id });
  const before = service.mcpAuthoring.get(created.project.id).project;
  const response = await service.handle({ method: 'GET', path: route, query: new URLSearchParams({ topic: 'recipe-rules', projectId: created.project.id }) });
  assert.equal(response.data.recipeRules.recipeVersion, null); assert.deepEqual(calls, [created.project.id]);
  assert.deepEqual(service.mcpAuthoring.get(created.project.id).project, before);
  await assert.rejects(service.handle({ method: 'GET', path: route, query: new URLSearchParams({ topic: 'start', unknown: '1' }) }), error => error.statusCode === 400);
});
