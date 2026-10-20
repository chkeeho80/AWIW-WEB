import test from 'node:test';
import { directorProgressionReviewEvidenceFixture,
  directorFocusedProgressionRepairFixture } from './helpers/director-progression-review-evidence-fixture.mjs';
import { directorSemanticComparisonEvidenceFixture } from './helpers/director-semantic-comparison-evidence-fixture.mjs';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createDirectorService, directorShotRepairContext } from '../backend/director.mjs';
import { unpackDirectorNarrativePlanFacts } from '../backend/director-narrative-plan.mjs';
import { unpackDirectorPlanSemanticReviewFacts } from '../backend/director-plan-semantic-review.mjs';
import { directorTimelineScheduleFixture, directorTimelineFixture, directorFirstPictureFixture, directorTimelineFixtureStage, directorTimelineFixtureWindows } from './helpers/director-timeline-fixture.mjs';
import { directorStoryCoverageFixture } from './helpers/director-story-coverage-fixture.mjs';
import { directorNativePropFixture } from './helpers/director-native-prop-fixture.mjs';

const clone = value => structuredClone(value);
function diagnosticFindings(findings) {
  for (const finding of findings) {
    assert.equal(finding.diagnosis.authority, 'fallible-model-proposal');
    assert.equal(finding.semanticApproval, false); assert.equal(finding.pixelApproval, false);
    assert.equal(finding.reason, undefined); assert.equal(finding.repairDirection, undefined);
  }
  return findings.map(finding => ({ shotIds: finding.shotIds, origin: finding.origin,
    reason: finding.diagnosis.reason, repairDirection: finding.diagnosis.proposedRepairDirection }));
}
function repairFixture() {
  return { source: 'shot-checkpoint-semantic-review', firstAffectedShotId: 'shot_first',
    findings: [{ shotIds: ['shot_first'], origin: 'shot_plan',
      reason: 'The current rendered view contradicts its allocated source.',
      repairDirection: 'Keep the exact camera instruction Ω and current source sound.' }],
    sourceParticipants: [], failedContracts: [{ id: 'shot_first',
      camera: { viewInstruction: 'Original rejected first-shot view Ω.' },
      continuity: { end: { actors: [{ id: 'actor_a', position: 'Rejected first endpoint.' }], props: [] } } }] };
}

test('an earlier shot repair ends at its target rather than leaking into the next generated event', () => {
  const repair = repairFixture(), before = clone(repair);
  const first = directorShotRepairContext(repair, 'shot_first');
  assert.deepEqual(diagnosticFindings(first.findings), repair.findings);
  assert.deepEqual(first.failedContract, repair.failedContracts[0]);
  assert.equal(first.firstAffectedShotId, 'shot_first');
  assert.equal(directorShotRepairContext(repair, 'shot_second'), undefined,
    'the next event inherits the accepted END through its normal source flow, not stale rejected directions');
  assert.equal(directorShotRepairContext(repair, 'shot_third'), undefined);
  first.findings[0].diagnosis.proposedRepairDirection = 'Changed projected copy.';
  first.failedContract.camera.viewInstruction = 'Changed projected copy.';
  assert.deepEqual(repair, before, 'complete original rejection history and repair receipts are never edited');
});

test('a whole-plan repair projects each explicitly affected target and retains an exact cross-target finding', () => {
  const repair = repairFixture(); repair.source = 'whole-plan-semantic-review';
  repair.findings.push({ shotIds: ['shot_second'], origin: 'shot_plan', reason: 'The second ending is wrong.',
    repairDirection: 'Keep the exact second ending Ω.' });
  repair.findings.push({ shotIds: ['shot_first', 'shot_second'], origin: 'shot_plan', reason: 'The boundary disagrees.',
    repairDirection: 'Retain complete inherited state across these two exact shots.' });
  repair.failedContracts.push({ id: 'shot_second', action: 'Complete rejected second action.' });
  const before = clone(repair), second = directorShotRepairContext(repair, 'shot_second');
  assert.deepEqual(diagnosticFindings(second.findings), repair.findings.slice(1));
  assert.equal(second.firstAffectedShotId, 'shot_second');
  assert.deepEqual(second.failedContract, repair.failedContracts[1]);
  assert.equal(directorShotRepairContext(repair, 'unaffected_suffix_shot'), undefined);
  assert.deepEqual(repair, before);
});

test('independent source advice retains its rejected critic separately and only at the affected realization', () => {
  const repair = repairFixture();
  const rejected = clone(repair.findings[0]);
  Object.assign(repair.findings[0], { reason: 'The original action is feasible.',
    repairDirection: 'Realize the original current source.', rejectedFindings: [rejected] });
  const before = clone(repair), first = directorShotRepairContext(repair, 'shot_first');
  assert.equal(first.findings[0].diagnosis.reason, 'The original action is feasible.');
  assert.deepEqual(diagnosticFindings(first.rejectedFindings), [rejected]);
  assert.equal(directorShotRepairContext(repair, 'shot_second'), undefined);
  first.rejectedFindings[0].diagnosis.reason = 'Changed copy';
  assert.deepEqual(repair, before);
});

test('unscoped findings belong to the repair start while explicit onset obligations retain only their assigned shot', () => {
  const repair = repairFixture(); repair.findings = [{ shotIds: [], origin: 'shot_plan',
    reason: 'The allocated realization requires a correction.', repairDirection: 'Retain full source Ω.' }];
  repair.sourceParticipants = [{ characterId: 'actor_a', firstEventId: 'event_first', firstShotId: 'shot_first' },
    { characterId: 'actor_b', firstEventId: 'event_second', firstShotId: 'shot_second' }];
  const first = directorShotRepairContext(repair, 'shot_first');
  assert.deepEqual(diagnosticFindings(first.findings), repair.findings);
  assert.deepEqual(first.sourceParticipants, repair.sourceParticipants.slice(0, 1));
  const second = directorShotRepairContext(repair, 'shot_second');
  assert.deepEqual(second.findings, [], 'an unscoped earlier correction is not a later shot instruction');
  assert.deepEqual(second.sourceParticipants, repair.sourceParticipants.slice(1));
  assert.equal(second.failedContract, undefined, 'no unrelated old contract replaces this target');
  assert.equal(directorShotRepairContext(repair, 'shot_third'), undefined);
  assert.equal(directorShotRepairContext(undefined, 'shot_first'), undefined);
});

test('actual sequential service repair passes only its target correction and then inherits the accepted END without stale findings', async t => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'awiw-repair-target-'));
  const actions = ['Mira walks from the door to the bench.', 'Mira walks from the bench to the window.'];
  const narrative = { title: 'Across the room', synopsis: 'Mira crosses a quiet room.', bible: 'One woman and one fixed room.',
    script: actions.join('\n\n'), endingPrompt: 'Mira stands beside the window.',
    characters: [{ id: 'mira', name: 'Mira', appearance: 'One woman in a navy coat.', referenceIds: [] }],
    locations: [{ id: 'room', name: 'Room', description: 'One room with a door, bench and window linked by an open walkway.', referenceIds: [] }] };
  const read = args => Object.assign({}, ...args.messages.filter(message => message.role === 'user').map(message => {
    const payload = unpackDirectorNarrativePlanFacts(JSON.parse(message.content));
    return payload.reviewScope ? unpackDirectorPlanSemanticReviewFacts(payload) : payload;
  }));
  const requests = [], reviews = [], sourceInterpretations = []; let firstDraft = true;
  const placement = position => ({ id: 'mira', position, facing: 'Toward the window.', travel: 'Stopped.', pose: 'Standing with empty hands.' });
  const runtime = {
    async status() { return { ready: true, selectedModelIds: ['writer'], runtime: { installed: true },
      models: [{ id: 'writer', name: 'Mock writer', installed: true, context: 16384, provider: 'managed' }] }; },
    async generate(args) {
      const coverage = directorStoryCoverageFixture(args); if (coverage) return coverage;
      const schema = args.schema.properties, envelope = read(args), current = envelope.CURRENT,
        context = envelope.completeContext || envelope;
      if (envelope.taskScope?.kind === 'source-only-upstream-confirmation') {
        sourceInterpretations.push(clone(envelope));
        return { verdict: 'feasible',
          reason: 'The original first movement can end at the bench without changing the confirmed story.',
          shotRepairDirection: 'Perform the exact first door-to-bench movement and settle at the bench, preserving the subsequent window event.',
          conflicts: [] };
      }
      let value;
      if (schema.characters) value = clone(narrative);
      else if (schema.entries?.type === 'object' && context.requestedEventIds) value = directorFocusedProgressionRepairFixture(context);
      else if (schema.entries && !schema.sequence) value = { ...(schema.speechOwnership ? { speechOwnership: Object.fromEntries((context.sourceSpeech || []).map(line =>
        [String(line.sourceIndex), { usage: 'context', eventId: null, characterId: null }])) } : {}), entries: context.requestedEntries.map(slot => {
        const index = context.slots.findIndex(candidate => candidate.eventId === slot.eventId);
        return { eventId: slot.eventId, incoming: index ? 'Mira stands at the bench.' : 'Mira stands at the door.',
          development: actions[index], result: index ? narrative.endingPrompt : 'Mira stands at the bench.',
          characterIds: ['mira'], locationId: 'room', newDialogue: [] };
      }) };
      else if (schema.sequence) {
        const judgment = () => ({ verdict: 'coherent', reason: 'The fixture compares this exact assigned movement.', revisionInstructions: '' });
        value = { ...directorProgressionReviewEvidenceFixture(context, judgment), sequence: judgment(), entries: context.proposedProgression.map((entry, index) => ({ eventId: entry.eventId,
          trace: { opening: entry.incoming, change: entry.development, closing: entry.result,
            nextOpening: context.proposedProgression[index + 1]?.incoming || 'The film ends.' },
          participantIds: ['mira'], progression: judgment(), casting: judgment() })), speech: {}, summary: 'The two assigned movements are continuous.' };
      } else if (schema.events) {
        const slot = context.currentSlot, index = slot.position - 1;
        const event = { id: slot.beatId, title: 'Movement ' + (index + 1), description: actions[index],
          cause: index ? 'Mira has reached the bench.' : 'Mira starts at the door.',
          result: index ? narrative.endingPrompt : 'Mira stands at the bench.', characterIds: ['mira'], locationId: 'room',
          dialogue: [], dialogueDelivery: {} };
        value = { events: [Object.fromEntries(Object.entries(event).filter(([key]) => Object.hasOwn(schema.events.items.properties, key)))] };
      } else if (schema.causalProps) value = directorNativePropFixture(args.schema, []);
      else if (schema.layoutSourceId) value = { layoutSourceId: context.task.locationId,
        axis: { fromLandmarkId: 'set_left', toLandmarkId: 'set_right', filmingSide: 'near' },
        openingStill: 'Mira stands at the room door, ready to walk toward the bench.',
        initialActors: { mira: { presence: 'in-scene', ...Object.fromEntries(Object.entries(placement('At the door.')).filter(([key]) => key !== 'id')),
          sourceCueId: context.sourceCues[0].id } } };
      else if (directorTimelineFixtureStage(args) === 'performance') value = directorTimelineScheduleFixture(args);
      else if (directorTimelineFixtureStage(args) === 'physics' || schema.dialogueWindows) {
        const index = context.currentSlot.position - 1;
        requests.push(clone(envelope));
        const start = current.startingState || { actors: [placement('At the door.')], props: [] };
        value = directorTimelineScheduleFixture(args, { openingActors: start.actors,
          endActors: [placement(index ? 'At the window.' : 'At the bench.')], openingProps: [], endProps: [],
          connection: current.inheritedStart ? 'continue' : 'cut' });
        if (!index && firstDraft) {
          firstDraft = false; directorTimelineFixtureWindows(value).at(-1).actors.mira.position = 'Rejected unrelated destination.';
        }
      } else if (directorTimelineFixtureStage(args) === 'direction') value = directorTimelineFixture(args);
      else if (schema.firstPicture) value = directorFirstPictureFixture(args);
      else if (schema.passed) {
        const text = JSON.stringify(envelope), rejected = text.includes('Rejected unrelated destination.');
        reviews.push({ kind: envelope.reviewScope.kind, rejected });
        value = rejected ? { passed: false, summary: 'The actual current END differs from its source movement.', issues: [{ objectEvidence: [],
          shotIds: [args.schema.$defs.issue.properties.shotIds.items.enum[0]], origin: 'shot_plan',
          reason: 'The first shot ends at an unrelated destination.',
          repairDirection: 'Perform the original first movement and settle at the bench; keep exact source Ω.' }] }
          : { passed: true, summary: 'The exact mock source and proposed endpoints agree; no pixel approval.', issues: [] };
      } else throw new Error('Unexpected transport schema in the isolated repair service regression.');
      return directorSemanticComparisonEvidenceFixture({ resultSchema: args.schema }, value);
    },
  };
  const service = await createDirectorService({ dataDir, runtime,
    execution: { async durationLimits() { return { minSeconds: 4, maxSeconds: 15, maxShots: 96, connectionModes: ['cut', 'continue'] }; } } });
  t.after(async () => { await service.close(); assert.ok(path.resolve(dataDir).startsWith(path.resolve(os.tmpdir()) + path.sep));
    await rm(dataDir, { recursive: true, force: true }); });
  const created = await service.create({ name: 'Repair target isolation', targetSeconds: 20, environmentId: 'engine', recipeId: 'minimax-h3-ref2va',
    videoSettings: { steps: 4, width: 640, height: 960, fps: 24, generateAudio: false } });
  const settled = async () => { for (let index = 0; index < 300; index++) {
    const project = await service.read(created.id); if (!['queued', 'running'].includes(project.ai?.status)) return project; await delay(5);
  } throw new Error('Isolated repair service did not settle.'); };
  await service.story(created.id, { revision: created.revision }); let project = await settled();
  assert.equal(project.ai.status, 'complete', project.ai.error);
  await service.plan(created.id, { revision: project.revision }); project = await settled();
  assert.equal(project.ai.status, 'complete', project.ai.error);
  assert.equal(requests.length, 3, 'one rejected first draft, one corrected first draft, and one next-shot draft');
  assert.equal(requests[0].completeContext.automaticRepair, undefined);
  assert.equal(sourceInterpretations.length, 1, 'A rejected shot gets one independent interpretation of its unchanged source.');
  assert.equal(sourceInterpretations[0].currentEvent.description, actions[0]);
  assert.equal(sourceInterpretations[0].originalStory.script, narrative.script);
  assert.equal(sourceInterpretations[0].taskScope.candidateEvidenceIncluded, false);
  assert.ok(!JSON.stringify(sourceInterpretations[0]).includes('Rejected unrelated destination.'));
  assert.equal(requests[1].completeContext.automaticRepair.findings[0].diagnosis.reason,
    'The original first movement can end at the bench without changing the confirmed story.');
  assert.equal(requests[1].completeContext.automaticRepair.findings[0].diagnosis.proposedRepairDirection,
    'Perform the exact first door-to-bench movement and settle at the bench, preserving the subsequent window event.');
  assert.equal(requests[1].completeContext.automaticRepair.findings[0].semanticApproval, false);
  assert.equal(requests[1].completeContext.automaticRepair.findings[0].pixelApproval, false);
  assert.equal(requests[1].completeContext.automaticRepair.firstAffectedShotId, requests[1].completeContext.currentSlot.id);
  assert.equal(requests[2].completeContext.automaticRepair, undefined);
  assert.ok(!JSON.stringify(requests[2]).includes('Rejected unrelated destination.'));
  assert.ok(!JSON.stringify(requests[2]).includes('Perform the original first movement'));
  assert.deepEqual(requests[2].CURRENT.startingState, project.plan.shots[0].continuity.end);
  assert.equal(requests[2].CURRENT.startingState.actors[0].position, 'At the bench.');
  assert.deepEqual(reviews.slice(0, 3), [{ kind: 'shot-checkpoint', rejected: true },
    { kind: 'shot-checkpoint', rejected: false }, { kind: 'shot-checkpoint', rejected: false }]);
  assert.equal(project.ai.semanticRepairs[0].status, 'passed');
  for (const key of ['timingDraftDiagnostics', 'shotSchedules', 'shotDirections']) {
    assert.deepEqual(project.ai[key].map(receipt => receipt.repairAttempt), [undefined, 1, undefined],
      'the next target rebuilt after an earlier correction is not mislabeled as receiving that repair: ' + key);
  }
  assert.equal(project.ai.semanticRepairs[0].rejectedReview.reviews[0].issues[0].reason, 'The first shot ends at an unrelated destination.',
    'full rejected findings stay available in history without leaking into a different target');
});
