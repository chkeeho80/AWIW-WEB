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

const script = 'Mara walks from the doorway toward the desk. She reaches the desk, lifts the red token and stands holding it in her right hand.';
const firstAction = 'Mara walks from the doorway toward the desk.';
const finalAction = 'She reaches the desk, lifts the red token and stands holding it in her right hand.';
const tokenAtDesk = { id: 'token', exists: true, location: 'On the desk at screen right.', ownerId: '', visibility: 'visible' };

function worldState(position, holding = false) {
  return { actors: [{ id: 'mara', position, facing: 'Toward the desk at screen right.', travel: holding ? 'none' : 'Left to right.',
    pose: holding ? 'Standing with the red token in her right hand.' : 'Walking with both hands empty.' }],
  props: [holding ? { ...tokenAtDesk, location: 'In Mara right hand.', ownerId: 'mara' } : { ...tokenAtDesk }] };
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

test('managed 8k narrative storyboard preserves the whole authored event, exact two-slot timing and final completed result', async t => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'awiw-director-beat-allocation-'));
  const shotRequests = [], reviewRequests = [], stages = [];
  const runtime = {
    async status() { return { ready: true, selectedModelIds: ['writer'], runtime: { installed: true },
      models: [{ id: 'writer', name: 'Managed writer', installed: true, provider: 'managed', context: 8192 }] }; },
    async generate(args) {
      assert.equal(args.modelId, 'writer');
      const request = readDirectorTimelineRequest(args);
      let value;
      if (args.schema.properties.characters) {
        stages.push('narrative'); assert.equal(request.authority.suppliedScript, script); value = storyOutput();
      } else if (args.schema.properties.events) {
        stages.push('storyboard'); assert.equal(request.confirmedNarrative.script, script);
        assert.deepEqual(request.allocation.shots.map(slot => slot.duration), [10, 10]);
        const slot = request.currentSlot, index = slot.position - 1;
        assert.equal(request.previousEvents.length, index); assert.deepEqual(args.schema.properties.events.items.properties.id.enum, [slot.beatId]);
        const event = { id: slot.beatId,
          title: index ? 'Reach and retrieve' : 'Cross the room', description: index ? finalAction : firstAction,
          cause: index ? 'Mara is halfway to the desk; the token remains on it.' : 'Mara begins at the doorway and the token rests on the desk.',
          result: index ? storyOutput().endingPrompt : 'Mara is halfway to the desk; the token remains on it.',
          characterIds: ['mara'], locationId: 'room', dialogue: [] };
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
        value = { layoutSourceId: request.task.locationId,
          axis: { fromLandmarkId: request.setLandmarks[0].id, toLandmarkId: request.setLandmarks[1].id, filmingSide: 'near' },
          openingStill: 'Mara in a red coat is at the doorway on the left with empty hands; a small red token rests on the desk on the right across a clear path.',
          initialActors: { mara: { presence: 'in-scene', ...Object.fromEntries(Object.entries(worldState('At the doorway on screen left.').actors[0]).filter(([key]) => key !== 'id')),
            sourceCueId: request.sourceCues.find(cue => cue.startOffset >= request.openingSource.range.startOffset && cue.endOffset <= request.openingSource.range.endOffset).id } },
          props: [{ id: 'token', description: 'One small red token.', initialState: Object.fromEntries(Object.entries(tokenAtDesk).filter(([key]) => key !== 'id')) }] };
      } else if (args.schema.properties.dialogueWindows) {
        stages.push('schedule'); assert.equal(args.maxTokens, directorShotScheduleOutputBudget({ ...request.CURRENT, characterIds: request.CURRENT.actorIds }));
        assert.equal(request.confirmedNarrative, undefined); assert.equal(request.authority.script, script);
        const final = request.finalShot;
        const action = final ? finalAction : firstAction;
        const start = final ? request.startingState : worldState('At the doorway on screen left.');
        const end = final ? worldState('Beside the desk on screen right.', true) : worldState('Halfway from doorway to desk.');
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
        assert.equal(request.currentScreenplayRange.sourceText, script.slice(request.currentScreenplayRange.startOffset,request.currentScreenplayRange.endOffset));
        if (position === 2) {
          assert.deepEqual(request.startingState.actors, worldState('Halfway from doorway to desk.').actors);
          assert.equal(request.startingState.props[0].ownerId, '');
        }
        shotRequests.push(request);
        const final = request.finalShot;
        const action = final ? finalAction : firstAction;
        const end = final ? worldState('Beside the desk on screen right.', true) : worldState('Halfway from doorway to desk.');
        assert.equal(request.CURRENT.sourceAction, action);
        assert.equal(args.schema.properties.windows.items.properties.propChanges, undefined);
        assert.equal(args.schema.properties.windows.items.properties.actors, undefined);
        const fixedEnd = request.CURRENT.fixedSchedule.windows.at(-1).actors.mara;
        assert.deepEqual(fixedEnd, { presence: 'in-scene', ...Object.fromEntries(Object.entries(end.actors[0]).filter(([key]) => key !== 'id')) });
        value = directorTimelineFixture(args, { sound: { ambience: 'Quiet room tone.', effects: 'Footsteps.', music: '' } });
      } else if (args.schema.properties.firstPicture && !args.schema.properties.windows) {
        stages.push('first-picture'); value = directorFirstPictureFixture(args);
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
  assert.equal(project.ai.status, 'complete', project.ai.error);
  assert.equal(shotRequests.length, 2);
  assert.deepEqual(project.story.storyboard.initialStaging.sets[0].openingStill, { version: 1, text: 'Mara in a red coat is at the doorway on the left with empty hands; a small red token rests on the desk on the right across a clear path.' });
  assert.deepEqual(stages, ['narrative', 'storyboard', 'storyboard', 'initial-cast', 'initial-cast-audit', 'world', 'schedule', 'shot', 'first-picture', 'semantic-review', 'schedule', 'shot', 'first-picture', 'semantic-review', 'semantic-review']);
  assert.equal(project.ai.initialCastInterpretations.length, 1);
  const castReceipt = project.ai.initialCastInterpretations[0];
  assert.equal(castReceipt.rawOutput.actors.mara.mode, 'opening-present');
  assert.equal(castReceipt.interpretation.semanticApproval, false);
  assert.equal(castReceipt.interpretation.actors.mara.source.text.trim(), firstAction);
  assert.deepEqual(project.ai.preparedWorlds[0].initialCastInterpretation, castReceipt.interpretation);
  assert.equal(Object.hasOwn(project.story.storyboard.initialStaging.sets[0], 'initialCastInterpretation'), false);
  assert.equal(reviewRequests.length, 3, 'two immediate focused checkpoints plus one final whole-plan review');
  assert.equal(project.planSemanticReview.scope, 'whole-plan-preproduction'); assert.equal(project.planSemanticReview.status, 'passed');
  assert.equal(project.planSemanticReview.reviews.length, reviewRequests.length);
  assert.ok(project.planSemanticReview.reviews.every(review => review.passed && review.summary === 'Explicit mocked whole-plan text review; no pixel approval.' && review.issues.length === 0));
  assert.equal(project.ai.semanticReviews.length, 1); assert.equal(project.ai.semanticReviews[0].attempt, 1);
  assert.deepEqual(project.ai.semanticReviews[0].reviews, project.planSemanticReview.reviews);
  assert.equal(project.ai.completedStages, project.ai.totalStages);
  assert.equal(project.ai.totalStages, 16, 'two events, initial cast, its independent audit and world, five stages per shot, and the final review');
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
});
