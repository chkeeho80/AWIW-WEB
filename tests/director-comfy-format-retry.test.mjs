import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setImmediate as tick } from 'node:timers/promises';
import { createDirectorService } from '../backend/director.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';

const narrative = Object.freeze({ title: 'Return the box', synopsis: 'A subject clears the path and reaches the doorway.', bible: 'The same subject and box remain in one room.',
  script: 'The subject moves the box aside. The subject crosses the cleared path and stops at the doorway.',
  endingPrompt: 'The box rests beside the path and the subject stands at the doorway.',
  characters: [{ id: 'subject', name: 'Subject', appearance: 'An adult wearing a red shirt.', referenceIds: [] }],
  locations: [{ id: 'room', name: 'Room', description: 'One plain room with a doorway and a box beside the path.', referenceIds: [] }] });
const rejectedOutput = '{"title":"Return the box",""synopsis":"Move the box"}';
const syntaxDetail = "Expected ':' after property name in JSON at position 29";
const syntaxError = () => Object.assign(new Error('Invalid native JSON: ' + syntaxDetail), { code: 'invalid-ai-output', rejectedOutput, syntaxDetail });

async function run(t, { provider = 'comfy', failure = 'syntax', badSecond = false, repeat = false } = {}) {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'awiw-director-format-retry-'));
  const calls = [], validations = [], binding = { adapterId: 'comfy', environmentId: 'author-env', registryId: 'comfy:author-env', identity: 'owned-format-retry-installation' };
  const model = { id: 'writer', name: 'Writer', installed: true, context: 8192,
    ...(provider === 'comfy' ? { provider, environmentId: 'author-env', available: true } : {}) };
  let writes = 0;
  async function generate(args) {
    calls.push(args);
    // The story route now writes the complete narrative directly. Format
    // recovery must retain this exact contract, without invoking old critics
    // or manufacturing production/visual approval.
    assert.deepEqual(args.schema.required, ['title', 'synopsis', 'bible', 'script', 'endingPrompt', 'characters', 'locations']);
    if (++writes === 1) {
      if (failure === 'syntax') throw syntaxError();
      if (failure === 'unclassified-format') throw Object.assign(new Error('Output does not match the requested JSON schema.'), { code: 'invalid-ai-output' });
      if (failure === 'truncated') throw Object.assign(new Error('The native answer did not finish.'), { code: 'ai-output-truncated', partialOutput: '{"title":', syntaxDetail });
      const semanticFailure = { ...structuredClone(narrative), endingPrompt: '???' };
      validateLocalAiOutput(semanticFailure, args.schema);
      return semanticFailure; // Valid schema; the service normalizer rejects its non-English ending.
    }
    const result = badSecond ? { ...structuredClone(narrative), extra: 'Untrusted undeclared authority.' } : structuredClone(narrative);
    if (!badSecond) validateLocalAiOutput(result, args.schema);
    return result;
  }
  const runtime = { generate: provider === 'comfy' ? async () => { throw new Error('Native requests must use the owned native adapter.'); } : generate };
  const service = await createDirectorService({ dataDir, runtime, pollMs: 0,
    modelState: async () => ({ ready: true, selectedModelIds: ['writer'], runtime: { installed: true }, models: [model] }),
    textEncoderRuntime: { generate: provider === 'comfy' ? generate : async () => { throw new Error('Managed requests must use the managed runtime.'); } },
    validateExecutionBinding: async (environmentId, provided) => {
      assert.equal(environmentId, 'author-env');
      if (provided !== undefined) assert.deepEqual(provided, binding);
      validations.push({ environmentId, provided }); return binding;
    },
  });
  t.after(async () => { await service.close(); await rm(dataDir, { recursive: true, force: true }); });
  const authored = { environmentId: 'author-env', modelId: 'writer', targetSeconds: 12, language: 'English', recipeId: 'minimax-h3',
    idea: 'Preserve the same subject. Move the original box aside, then reach the doorway. ORIGINAL AUTHORITY END.',
    style: 'A quiet continuous scene. FULL STYLE END.' };
  let project = await service.create(authored);
  await service.story(project.id, { revision: project.revision });
  async function settled(id) {
    for (let count = 0; count < 1000; count++) {
      const value = await service.read(id);
      if (!['queued', 'running'].includes(value.ai?.status)) return value;
      await tick();
    }
    throw new Error('The mocked narrative request did not finish.');
  }
  project = await settled(project.id);
  assert.equal(project.ai.status, badSecond ? 'failed' : 'complete', project.ai.error);
  assert.equal(project.idea, authored.idea); assert.equal(project.style, authored.style);
  assert.equal(project.plan, null);
  if (badSecond) assert.equal(project.story, null);
  else {
    assert.deepEqual(Object.fromEntries(Object.keys(narrative).filter(key => !['characters', 'locations'].includes(key)).map(key => [key, project.story[key]])),
      Object.fromEntries(Object.entries(narrative).filter(([key]) => !['characters', 'locations'].includes(key))));
    assert.equal(project.story.pipeline, 'narrative-first-v1'); assert.equal(project.story.worldPrepared, false);
    assert.equal(project.story.directionReview, undefined); assert.equal(project.story.status, 'draft');
  }
  let nextProject;
  if (repeat) {
    await service.story(project.id, { revision: project.revision }); nextProject = await settled(project.id);
    assert.equal(nextProject.ai.status, 'complete', nextProject.ai.error);
    assert.equal(nextProject.story.pipeline, 'narrative-first-v1'); assert.equal(nextProject.story.directionReview, undefined);
  }
  return { calls, validations, binding, project, nextProject };
}

function assertPreserved(first, second) {
  assert.strictEqual(second.schema, first.schema, 'A format correction uses the same exact trusted schema object.');
  assert.deepEqual(second.schema, first.schema);
  assert.equal(second.schema.additionalProperties, false);
  assert.equal(second.messages[0].content, first.messages[0].content);
  assert.equal(second.messages.length, first.messages.length);
  const original = JSON.parse(first.messages.at(-1).content), corrected = JSON.parse(second.messages.at(-1).content);
  assert.ok(corrected.correction);
  delete corrected.correction;
  assert.deepEqual(corrected, original, 'Retry adds its correction without dropping, rewriting or replacing any original authority.');
  assert.equal(second.maxTokens, first.maxTokens);
  assert.equal(second.modelId, first.modelId);
  assert.strictEqual(second.signal, first.signal);
}

test('Comfy syntax repair alone disables sampling for its second call while preserving full authority, schema and owned binding', async t => {
  const { calls, validations, binding, project } = await run(t, { repeat: true });
  assert.equal(calls.length, 3);
  const [first, second, freshStory] = calls;
  assert.equal(Object.hasOwn(first, 'samplingMode'), false);
  assert.equal(second.samplingMode, 'off');
  assert.equal(Object.hasOwn(freshStory, 'samplingMode'), false, 'A new independent narrative request restores its ordinary sampling default.');
  assertPreserved(first, second);
  for (const call of calls) {
    assert.deepEqual(call.executionBinding, binding); assert.equal(Object.isFrozen(call.executionBinding), true);
    assert.equal(call.environmentId, 'author-env'); assert.equal(call.sourceId, ''); assert.equal(call.lastSourceId, '');
  }
  assert.ok(validations.length >= 5, 'Owned installation is checked before admission and again around successful generation.');
  assert.equal(project.ai.status, 'complete'); assert.equal(project.ai.error, '');
  assert.equal(project.ai.outputRepairs.length, 1);
  assert.equal(project.ai.outputRepairs[0].rejectedOutput, rejectedOutput);
  assert.equal(project.ai.outputRepairs[0].syntaxDetail, syntaxDetail);
});

for (const failure of ['semantic', 'unclassified-format', 'truncated']) test('native ' + failure + ' repairs keep the ordinary sampling policy', async t => {
  const { calls, project } = await run(t, { failure });
  assert.equal(calls.length, 2);
  assert.ok(calls.every(call => !Object.hasOwn(call, 'samplingMode')));
  assertPreserved(calls[0], calls[1]);
  assert.equal(project.ai.status, 'complete'); assert.equal(project.ai.error, '');
  if (failure === 'semantic') {
    assert.equal(project.ai.outputRepairs[0].output.endingPrompt, '???');
    assert.equal(project.ai.outputRepairs[0].syntaxDetail, undefined);
    assert.match(JSON.parse(calls[1].messages.at(-1).content).correction, /endingPrompt in English/);
  }
  if (failure === 'truncated') assert.equal(project.ai.outputRepairs[0].incomplete, true);
});

test('managed runtime syntax repairs do not acquire native sampling/binding options and preserve direct structured reasoning default', async t => {
  const { calls, validations, project } = await run(t, { provider: 'managed' });
  assert.equal(calls.length, 2); assert.equal(validations.length, 0);
  assertPreserved(calls[0], calls[1]);
  for (const call of calls) {
    assert.equal(Object.hasOwn(call, 'samplingMode'), false);
    assert.equal(Object.hasOwn(call, 'executionBinding'), false);
    assert.equal(Object.hasOwn(call, 'environmentId'), false);
    assert.equal(call.reasoningTokens, 0); assert.equal(call.unloadAfter, false);
  }
  assert.equal(project.ai.status, 'complete'); assert.equal(project.ai.error, '');
});

test('sampling-off syntax retry still rejects undeclared output and stops after the bounded second attempt', async t => {
  const { calls, project } = await run(t, { badSecond: true });
  assert.equal(calls.length, 2);
  assert.equal(calls[1].samplingMode, 'off'); assertPreserved(calls[0], calls[1]);
  assert.match(project.ai.error, /complete narrative fields and coarse characters\/locations only/);
  assert.equal(project.ai.outputRepairs.length, 2);
  assert.equal(project.ai.outputRepairs[1].output.extra, 'Untrusted undeclared authority.');
  assert.equal(project.story, null);
});
