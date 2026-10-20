import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setImmediate as tick } from 'node:timers/promises';
import { createDirectorService } from '../backend/director.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';
import { directorShotScheduleOutputBudget, directorShotTimelineOutputBudget } from '../backend/director-shot-timeline.mjs';
import { readDirectorTimelineRequest, directorTimelineScheduleFixture, directorTimelineFixture, directorFirstPictureFixture } from './helpers/director-timeline-fixture.mjs';
import { directorStoryCoverageFixture } from './helpers/director-story-coverage-fixture.mjs';
import { directorProgressionReviewEvidenceFixture } from './helpers/director-progression-review-evidence-fixture.mjs';
import { directorNativePropFixture, directorNativePropCoverageSchema } from './helpers/director-native-prop-fixture.mjs';

const script = 'Mara walks from the doorway toward the desk. She reaches the desk, lifts the red token and stands holding it in her right hand.';
const firstAction = 'Mara walks from the doorway toward the desk.';
const finalAction = 'She reaches the desk, lifts the red token and stands holding it in her right hand.';
const tokenAtDesk = { id: 'token', exists: true, location: 'On the desk at screen right.', ownerId: '', visibility: 'visible' };

function worldState(position, holding = false, tokenId = tokenAtDesk.id) {
  return { actors: [{ id: 'mara', position, facing: 'Toward the desk at screen right.', travel: holding ? 'none' : 'Left to right.',
    pose: holding ? 'Standing with the red token in her right hand.' : 'Walking with both hands empty.' }],
  props: [holding ? { ...tokenAtDesk, id: tokenId, location: 'In Mara right hand.', ownerId: 'mara' } : { ...tokenAtDesk, id: tokenId }] };
}

function storyOutput() {
  return { title: 'Retrieve the token', synopsis: 'Mara crosses the room and picks up the red token.',
    bible: 'One woman in a red coat. One red token begins on the desk and is lifted only after Mara reaches it.', script,
    endingPrompt: 'Mara stands beside the desk holding the red token in her right hand.',
    characters: [{ id: 'mara', name: 'Mara', appearance: 'A woman in a red coat.', referenceIds: [] }],
    locations: [{ id: 'room', name: 'Room', description: 'A doorway on the left and a desk on the right, connected by a clear path.',
      referenceIds: [] }] };
}

async function finished(service, id) {
  for (let count = 0; count < 1000; count++) {
    const project = await service.read(id);
    if (!['queued', 'running'].includes(project.ai?.status)) return project;
    await tick();
  }
  throw new Error('Director did not finish the allocated story/plan flow.');
}

async function allocatedStoryFixture(t, { contextTokens = 8192 } = {}) {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'awiw-director-beat-allocation-'));
  const shotRequests = [], reviewRequests = [], stages = [];
  let tokenId;
  const narrative = storyOutput();
  const runtime = {
    async status() { return { ready: true, selectedModelIds: ['writer'], runtime: { installed: true },
      models: [{ id: 'writer', name: 'Managed writer', installed: true, provider: 'managed', context: contextTokens }] }; },
    async generate(args) {
      assert.equal(args.modelId, 'writer');
      const request = readDirectorTimelineRequest(args);
      if (request.sourceCueGroups && request.sourceCues) request.sourceCues = request.sourceCues.map(cue => {
        const group = request.sourceCueGroups.find(group => group.id === cue.group);
        assert.ok(group, 'Every compact source cue retains its exact source-group identity.');
        return { ...cue, eventId: group.eventId, locationId: group.locationId, startOffset: cue.span[0], endOffset: cue.span[1] };
      });
      let value;
      if (args.schema.properties.entries && !args.schema.properties.sequence) {
        stages.push('progression');
        assert.equal(request.originalStory.script, script); assert.equal(request.userAuthority.script, script);
        assert.deepEqual(request.slots.map(slot => slot.duration), [10, 10]);
        assert.deepEqual(request.sourceSpeech, [], 'This exact supplied script contains no speech to invent or move.');
        value = { speechOwnership: {}, entries: request.requestedEntries.map(slot => {
          const index = request.slots.findIndex(item => item.eventId === slot.eventId);
          assert.ok(index === 0 || index === 1);
          return { eventId: slot.eventId,
            incoming: index ? 'Mara is halfway to the desk; the token remains on it.' : 'Mara begins at the doorway and the token rests on the desk.',
            development: index ? finalAction : firstAction,
            result: index ? storyOutput().endingPrompt : 'Mara is halfway to the desk; the token remains on it.',
            characterIds: ['mara'], locationId: 'room', newDialogue: [] };
        }) };
      } else if (args.schema.properties.sequence) {
        stages.push('progression-review');
        assert.equal(request.originalStory.script, script); assert.equal(request.userAuthority.script, script);
        assert.deepEqual(request.proposedProgression.map(entry => entry.development), [firstAction, finalAction]);
        assert.equal(request.proposedProgression.at(-1).result, storyOutput().endingPrompt);
        assert.deepEqual(request.performedDeliveries, []);
        const judgment = () => ({ verdict: 'coherent', reason: 'Explicit source-preserving two-slot lifecycle judgment, never native semantic or pixel approval.', revisionInstructions: '' });
        value = { ...directorProgressionReviewEvidenceFixture(request, judgment), sequence: judgment(),
          entries: request.proposedProgression.map((entry, index) => ({ eventId: entry.eventId,
            trace: { opening: entry.incoming, change: entry.development, closing: entry.result,
              nextOpening: request.proposedProgression[index + 1]?.incoming || 'The supplied film ends.' },
            participantIds: ['mara'], progression: judgment(), casting: judgment() })),
          speech: {}, summary: 'Explicit mocked comparison of the complete supplied script and exact two-slot progression; no native approval.' };
      } else if (args.schema.properties.causalProps) {
        const coverage = directorNativePropCoverageSchema(args.schema);
        stages.push(coverage ? 'prop-coverage' : 'prop-extraction');
        assert.equal(request.originalStory.script, script); assert.equal(request.humanAuthority.script, script);
        const event = request.events.find(event => event.description === finalAction);
        assert.ok(event, 'The token is bound to the exact complete source event that lifts it.');
        tokenId = coverage ? request.proposedRegistry[0].id : request.newIdentityIds[0];
        value = directorNativePropFixture(args.schema, [{ id: tokenId, description: 'One small red token.', kind: 'movable-object',
          origin: 'already-present-at-film-start', sourceEvidence: { eventId: event.id, field: 'description' },
          ...(coverage ? { usedByEventIds: request.events.map(event => event.id) } : {}) }]);
      } else if (args.schema.properties.propStates) {
        stages.push('prop-film-start');
        assert.equal(request.originalStory.script, script); assert.equal(request.humanAuthority.script, script);
        value = { ...(args.schema.properties.registryChecks ? { registryChecks: request.props.map(prop => ({ propId: prop.id,
          verdict: 'independent', relatedPropIds: [], evidence: 'The complete source supplies one distinct red token.', correction: '' })) } : {}),
          propStates: request.props.map(prop => ({ propId: prop.id, custody: 'unheld', holderId: '', location: tokenAtDesk.location,
            visibility: 'visible', eventId: prop.eventId, evidence: 'The token is already resting on the desk before Mara reaches and lifts it.' })) };
      } else if (args.schema.properties.characters) {
        stages.push('narrative'); assert.equal(request.authority.suppliedScript, script); value = structuredClone(narrative);
      } else if (args.schema.properties.events) {
        stages.push('storyboard'); assert.equal(request.confirmedNarrative.script, script);
        assert.deepEqual(request.allocation.shots.map(slot => slot.duration), [10, 10]);
        const slot = request.currentSlot, index = slot.position - 1;
        assert.equal(request.previousEvents.length, index); assert.deepEqual(args.schema.properties.events.items.properties.id.enum, [slot.beatId]);
        const event = { id: slot.beatId,
          title: index ? 'Reach and retrieve' : 'Cross the room', description: index ? finalAction : firstAction,
          cause: index ? 'Mara is halfway to the desk; the token remains on it.' : 'Mara begins at the doorway and the token rests on the desk.',
          result: index ? storyOutput().endingPrompt : 'Mara is halfway to the desk; the token remains on it.',
          characterIds: ['mara'], locationId: 'room', dialogue: [], dialogueDelivery: {} };
        value = { events: [Object.fromEntries(Object.keys(args.schema.properties.events.items.properties).map(key => [key, event[key]]))] };
      } else if (args.schema.properties.actors && args.schema.$defs?.initialCast) {
        stages.push('initial-cast'); assert.deepEqual(request.actors.map(actor => actor.id), ['mara']);
        assert.equal(request.locationId, 'room'); assert.equal(request.humanAuthority.script, script);
        const cue = request.sourceCues.find(item => item.locationId === request.locationId
          && item.startOffset >= request.openingRange.startOffset && item.endOffset <= request.openingRange.endOffset
          && item.text.trim() === firstAction);
        assert.ok(cue, 'Mara starts present in this exact opening source cue.');
        value = { actors: { mara: { mode: 'opening-present', sourceCueId: cue.id,
          evidence: 'Mara is already present at the doorway, ready to cross the room toward the desk.' } } };
      } else if (args.schema.properties.actors && args.schema.$defs?.judgment) {
        stages.push('initial-cast-audit');
        value = { actors: Object.fromEntries(Object.entries(request.proposal.actors).map(([id, actor]) => {
          const judgment = { verdict: 'grounded', reason: 'The explicit lifecycle fixture ties the selected cue to this actor and starting mode.',
            correction: '' };
          return [id, { sourceCueId: actor.sourceCueId, cueOwnership: { ...judgment }, modeCompatibility: { ...judgment } }];
        })) };
      } else if (args.schema.properties.cues) {
        stages.push('source-roles');
        value = { cues: Object.fromEntries(request.sourceCues.filter(cue => !request.requestedCueIndices
          || request.requestedCueIndices.includes(cue.index)).map(cue => [String(cue.index), {
          parts: [{ startOffset: cue.startOffset, endOffset: cue.endOffset, role: 'performed-event',
            evidence: 'This lifecycle fixture preserves the exact cue without claiming semantic or pixel quality.' }],
        }])) };
      } else if (args.schema.properties.layoutSourceId) {
        stages.push('world'); assert.equal(request.confirmedNarrative.script, script);
        const firstCue = request.sourceCues.find(cue => cue.startOffset >= request.openingSource.range.startOffset && cue.endOffset <= request.openingSource.range.endOffset);
        assert.ok(firstCue, 'The authored world fixture uses the exact supplied first source cue.');
        value = { layoutSourceId: request.task.locationId,
          axis: { fromLandmarkId: request.setLandmarks[0].id, toLandmarkId: request.setLandmarks[1].id, filmingSide: 'near' },
          openingStill: 'Mara in a red coat is at the doorway on the left with empty hands; a small red token rests on the desk on the right across a clear path.',
          initialActors: { mara: { presence: 'in-scene', ...Object.fromEntries(Object.entries(worldState('At the doorway on screen left.', false, tokenId).actors[0]).filter(([key]) => key !== 'id')),
            sourceCueId: firstCue.id } },
          ...(args.schema.properties.props ? { props: [{ id: tokenId, description: 'One small red token.', initialState: Object.fromEntries(Object.entries(tokenAtDesk).filter(([key]) => key !== 'id')) }] } : {}) };
      } else if (args.schema.properties.dialogueWindows) {
        stages.push('schedule'); assert.equal(args.maxTokens, directorShotScheduleOutputBudget({ ...request.CURRENT, characterIds: request.CURRENT.actorIds }));
        assert.equal(request.confirmedNarrative, undefined); assert.equal(request.authority.script, script);
        const final = request.finalShot;
        const action = final ? finalAction : firstAction;
        const start = final ? request.startingState : worldState('At the doorway on screen left.', false, tokenId);
        const end = final ? worldState('Beside the desk on screen right.', true, tokenId) : worldState('Halfway from doorway to desk.', false, tokenId);
        assert.equal(request.CURRENT.sourceAction, action);
        assert.equal(request.CURRENT.physicalSchedule, true);
        value = directorTimelineScheduleFixture(args, { openingActors: start.actors, endActors: end.actors, endProps: end.props,
          connection: final ? 'continue' : 'cut' });
      } else if (args.schema.properties.windows && !args.schema.properties.dialogueWindows) {
        stages.push('shot');
        assert.equal(args.maxTokens, directorShotTimelineOutputBudget({ ...request.CURRENT, characterIds: request.CURRENT.actorIds }, { deferFirstPicture: true }));
        assert.equal(request.confirmedNarrative, undefined); assert.equal(request.previousPlannedShots, undefined);
        assert.equal(request.allocation, undefined); assert.equal(request.currentEventPlanningNotes, undefined);
        assert.equal(request.authority.script, script);
        assert.equal(request.currentShots, undefined);
        const position = shotRequests.length + 1, slot = request.currentSlot;
        assert.equal(request.currentEvent.id, slot.beatId); assert.equal(slot.position, position); assert.equal(slot.duration, 10);
        assert.equal(request.currentScreenplayRange.sourceText.trim(), position === 1 ? firstAction : finalAction);
        if (position === 2) {
          assert.deepEqual(request.startingState.actors, worldState('Halfway from doorway to desk.', false, tokenId).actors);
          assert.equal(request.startingState.props[0].ownerId, '');
        }
        shotRequests.push(request);
        const final = request.finalShot;
        const action = final ? finalAction : firstAction;
        const end = final ? worldState('Beside the desk on screen right.', true, tokenId) : worldState('Halfway from doorway to desk.', false, tokenId);
        assert.equal(request.CURRENT.sourceAction, action);
        assert.equal(args.schema.properties.windows.items.properties.propChanges, undefined);
        assert.equal(args.schema.properties.windows.items.properties.actors, undefined);
        const fixedEnd = request.CURRENT.fixedSchedule.windows.at(-1).actors.mara;
        assert.deepEqual(fixedEnd, { presence: 'in-scene', ...Object.fromEntries(Object.entries(end.actors[0]).filter(([key]) => key !== 'id')) });
        value = directorTimelineFixture(args, { sound: { ambience: 'Quiet room tone.', effects: 'Footsteps.', music: '' } });
      } else if (args.schema.properties.firstPicture && !args.schema.properties.windows) {
        stages.push('first-picture'); value = directorFirstPictureFixture(args);
      } else if (args.schema.properties.checks) {
        stages.push('story-coverage'); value = directorStoryCoverageFixture(args);
        assert.ok(value, 'Complete original-source coverage remains a separate textual Plan comparison.');
      } else if (args.schema.properties.passed !== undefined) {
        stages.push('semantic-review'); reviewRequests.push(args);
        value = { passed: true, summary: 'Explicit mocked whole-plan text review; no pixel approval.', issues: [] };
      } else throw new Error('Unexpected legacy critic or allocation path: ' + Object.keys(args.schema.properties).join(', '));
      validateLocalAiOutput(value, args.schema);
      return value;
    },
  };
  let service = await createDirectorService({ dataDir, runtime, pollMs: 0 });
  t.after(async () => { await service.close(); assert.ok(path.resolve(dataDir).startsWith(path.resolve(os.tmpdir()) + path.sep)); await rm(dataDir, { recursive: true, force: true }); });
  let project = await service.create({ name: 'Beat allocation regression', script, targetSeconds: 20, language: 'English',
    recipeId: 'minimax-h3', videoSettings: { generateAudio: true } });
  await service.story(project.id, { revision: project.revision, mode: 'script' });
  project = await finished(service, project.id);
  assert.equal(project.ai.status, 'complete', project.ai.error);
  assert.equal(project.story.beats.length, 1);
  await service.plan(project.id, { revision: project.revision });
  project = await finished(service, project.id);
  if (contextTokens === 8192) {
    assert.equal(project.ai.status, 'failed');
    assert.match(project.ai.error, /complete story, shot meaning.*8192-token model.*Nothing was truncated/);
    assert.equal(project.story.script, script); assert.equal(project.plan, null); assert.equal(project.execution, null);
    assert.equal(reviewRequests.length, 0, 'An over-budget review is rejected before the model receives incomplete source.');
    return;
  }
  assert.equal(project.ai.status, 'complete', project.ai.error);
  assert.equal(shotRequests.length, 2);
  const directedSource = project.story.productionScript || project.story.script;
  for (const request of shotRequests) assert.equal(request.currentScreenplayRange.sourceText,
    directedSource.slice(request.currentScreenplayRange.startOffset, request.currentScreenplayRange.endOffset),
    'Each writer range is bound to the exact completed production source while the original script remains separate.');
  assert.deepEqual(project.story.storyboard.initialStaging.sets[0].openingStill, { version: 1, text: 'Mara in a red coat is at the doorway on the left with empty hands; a small red token rests on the desk on the right across a clear path.' });
  assert.deepEqual(stages, ['narrative', 'progression', 'progression-review', 'storyboard', 'storyboard',
    'prop-extraction', 'prop-coverage', 'prop-film-start', 'world',
    'schedule', 'shot', 'first-picture', 'semantic-review', 'schedule', 'shot', 'first-picture', 'semantic-review',
    'semantic-review', 'story-coverage']);
  assert.equal(project.ai.initialCastInterpretations, undefined, 'The approved expanded progression authors the source-bound world without a separate automatic cast proposal.');
  assert.equal(project.ai.propRegistries.length, 1);
  const registry = project.ai.propRegistries[0];
  assert.deepEqual(project.story.storyboard.objectInventories, [registry]);
  assert.deepEqual(registry.props, [{ id: tokenId, description: 'One small red token.',
    initialState: Object.fromEntries(Object.entries(tokenAtDesk).filter(([key]) => key !== 'id')) }]);
  assert.equal(registry.coverage.semanticApproval, false); assert.equal(registry.coverage.pixelApproval, false);
  assert.deepEqual(registry.coverage.originalReply, project.ai.propInventoryStages.find(stage => stage.stage === 'coverage').rawOutput);
  assert.deepEqual(project.ai.preparedWorlds[0].props, registry.props);
  assert.equal(Object.hasOwn(project.story.storyboard.initialStaging.sets[0], 'initialCastInterpretation'), false);
  assert.equal(reviewRequests.length, 3, 'two immediate focused checkpoints plus one final whole-plan review');
  assert.equal(project.planSemanticReview.scope, 'whole-plan-preproduction'); assert.equal(project.planSemanticReview.status, 'passed');
  assert.equal(project.planSemanticReview.reviews.length, reviewRequests.length);
  assert.ok(project.planSemanticReview.reviews.every(review => review.passed && review.summary === 'Explicit mocked whole-plan text review; no pixel approval.' && review.issues.length === 0));
  assert.equal(project.ai.semanticReviews.length, 1); assert.equal(project.ai.semanticReviews[0].attempt, 1);
  assert.deepEqual(project.ai.semanticReviews[0].reviews, project.planSemanticReview.reviews);
  assert.equal(project.ai.completedStages, project.ai.totalStages);
  assert.equal(project.ai.totalStages, 20, 'progression and its review, two events, four inventory/world stages, five stages per shot, final review and original-source coverage');
  assert.equal(stages.includes('source-roles'), false, 'The complete authored script retains its existing timing without automatic role inference.');
  assert.deepEqual(project.plan.shots.map(shot => shot.action), [firstAction, finalAction]);
  assert.deepEqual(project.plan.shots.map(shot => shot.beatId), shotRequests.map(request => request.currentSlot.beatId));
  assert.equal(new Set(project.plan.shots.map(shot => shot.beatId)).size, 2);
  assert.deepEqual(project.plan.shots.map(shot => shot.duration), [10, 10]);
  assert.equal(project.plan.shots.reduce((sum, shot) => sum + shot.duration, 0), 20);
  assert.equal(project.plan.shots[0].continuity.end.props[0].ownerId, '');
  assert.equal(project.plan.shots[1].continuity.end.props[0].ownerId, 'mara');
  assert.deepEqual(project.plan.shots[1].continuity.start, project.plan.shots[0].continuity.end);
  assert.equal(project.story.script, script); assert.equal(project.plan.script, script);
  assert.equal(project.story.productionScript, [firstAction, finalAction].join('\n\n'),
    'The source-preserving event expansion retains each complete authored action separately from the unchanged original.');
  assert.equal(project.plan.endingPrompt, storyOutput().endingPrompt);
  assert.equal(project.plan.shots[0].prompt.includes(finalAction), false);
  assert.ok(project.plan.shots[1].prompt.includes(finalAction), 'The completed exact source ending is directed in the final shot.');
  assert.equal(project.plan.shots[1].prompt.includes('Final result:'), false, 'The compiler does not append a second ending after a source-owned closing.');
  assert.equal(project.plan.review.status, 'passed');
  assert.equal(project.plan.review.scope, 'preproduction-contract');
  assert.equal(project.plan.review.semanticApproval, false);
  const saved = structuredClone(project);
  await service.close();
  service = await createDirectorService({ dataDir, runtime, pollMs: 0 });
  assert.deepEqual(await service.read(project.id), saved);
}

test('the complete original two-slot fixture fails closed when current review cannot fit its managed 8K model', t => allocatedStoryFixture(t));
test('the same complete managed 16K narrative preserves the whole authored event, exact two-slot timing and final result', t => allocatedStoryFixture(t, { contextTokens: 16384 }));
