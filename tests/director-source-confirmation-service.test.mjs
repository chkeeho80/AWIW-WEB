import test from 'node:test';
import { directorProgressionReviewEvidenceFixture,
  directorFocusedProgressionRepairFixture } from './helpers/director-progression-review-evidence-fixture.mjs';
import { directorSemanticComparisonEvidenceFixture } from './helpers/director-semantic-comparison-evidence-fixture.mjs';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createDirectorService } from '../backend/director.mjs';
import { unpackDirectorNarrativePlanFacts, directorNarrativePlanAllocation, directorNarrativeSourceConfirmationInput } from '../backend/director-narrative-plan.mjs';
import { unpackDirectorPlanSemanticReviewFacts, directorPlanSemanticReviewCurrent,
  directorPlanStoryCoverageCurrent } from '../backend/director-plan-semantic-review.mjs';
import { directorTimelineScheduleFixture, directorTimelineFixture, directorFirstPictureFixture } from './helpers/director-timeline-fixture.mjs';
import { directorStoryCoverageFixture } from './helpers/director-story-coverage-fixture.mjs';
import { directorNativePropFixture } from './helpers/director-native-prop-fixture.mjs';

// This uses the real service and an isolated temporary store. Its authored
// transport replies test routing and provenance, never native model quality.
const clone = value => structuredClone(value);
const poisonedPrescription = 'POISON_CRITIC_PRESCRIPTION: teleport Mira to an unrelated balcony and rewrite the story.';
const independentDirection = 'Perform only the exact current door-to-bench movement and settle at the bench.';
const wrongExpandedEvent = 'Mira remains at the door for the whole event and never approaches the bench.';

async function runFixture(t, { verdict = 'feasible', malformed = false, rejectTarget = 0, global = false, humanScript = false,
  humanEventText = '', humanShotText = '', coverageOmission = false, alwaysMissingCoverage = false } = {}) {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'awiw-source-confirmation-'));
  const actions = ['Mira walks from the door to the bench.', 'Mira walks from the bench to the window.'];
  const narrative = { title: 'Across the room', synopsis: 'Mira crosses a quiet room.', bible: 'One woman and one fixed room.',
    script: actions.join('\n\n'), endingPrompt: coverageOmission
      ? 'Mira stands beside the window and waves gently.' : 'Mira stands beside the window.',
    characters: [{ id: 'mira', name: 'Mira', appearance: 'One woman in a navy coat.', referenceIds: [] }],
    locations: [{ id: 'room', name: 'Room', description: 'One room with a door, bench and window linked by an open walkway.', referenceIds: [] }] };
  const read = args => Object.assign({}, ...args.messages.filter(message => message.role === 'user').map(message => {
    const payload = unpackDirectorNarrativePlanFacts(JSON.parse(message.content));
    return payload.reviewScope ? unpackDirectorPlanSemanticReviewFacts(payload) : payload;
  }));
  const calls = [], requests = [], reviews = [], confirmations = [], writerRequests = [];
  let firstDraft = !coverageOmission, firstGlobalReview = true, upstreamFixed = false,
    preparingSavedPlan = Boolean(humanEventText || humanShotText), coverageRepairActive = false;
  const coverageRequests = [];
  const placement = position => ({ id: 'mira', position, facing: 'Toward the window.', travel: 'Stopped.', pose: 'Standing with empty hands.' });
  const runtime = {
    async status() { return { ready: true, selectedModelIds: ['writer'], runtime: { installed: true },
      models: [{ id: 'writer', name: 'Mock writer', installed: true, context: 16384, provider: 'managed' }] }; },
    async generate(args) {
      const coverage = directorStoryCoverageFixture(args);
      if (coverage) {
        const context = unpackDirectorPlanSemanticReviewFacts(JSON.parse(args.messages.at(-1).content));
        coverageRequests.push(clone(context));
        if (coverageOmission && (!coverageRepairActive || alwaysMissingCoverage)) {
          const ending = coverage.checks.find(row => context.storyCoverage.sourceFields[row.sourceRef].kind === 'conclusion');
          Object.assign(ending, { verdict: 'missing', requiredMeaning: narrative.endingPrompt,
            explanation: 'The closing performed action reaches the window but omits the original requested wave.',
            repairShotIds: [context.storyCoverage.finalShotId],
            repairDirection: 'Preserve the existing room journey and perform the original closing wave in the last event.' });
          delete ending.finalPlanRef; // Explicit negative fixture has no covered-conclusion witness.
          coverageRepairActive = true;
        }
        return coverage;
      }
      const envelope = read(args), current = envelope.CURRENT, context = envelope.completeContext || envelope;
      const schema = args.schema.properties || {};
      calls.push({ request: clone(envelope), messages: clone(args.messages), schema: clone(args.schema),
        maxTokens: args.maxTokens, reasoningTokens: args.reasoningTokens, samplingProfile: args.samplingProfile });
      if (envelope.taskScope?.kind === 'source-only-upstream-confirmation') {
        confirmations.push(clone(calls.at(-1)));
        if (malformed) return { verdict: 'feasible', reason: 'Malformed response omits the required fields.' };
        if (verdict === 'confirmed-source-conflict') {
          upstreamFixed = true;
          return { verdict, reason: 'The expanded event contradicts the exact original first movement.', shotRepairDirection: '', conflicts: [{
            left: { sourcePath: '/originalStory/script', exactText: actions[0] },
            right: { sourcePath: '/currentEvent/description', exactText: wrongExpandedEvent },
            reason: 'Mira cannot both stay at the door for the whole event and walk to the bench.' }] };
        }
        return { verdict, reason: verdict === 'feasible' ? 'The unchanged authored movement is feasible.' : 'The source interpretation remains unresolved.',
          shotRepairDirection: verdict === 'feasible' ? (rejectTarget ? 'Perform only the exact current bench-to-window movement and settle at the window.' : independentDirection) : '', conflicts: [] };
      }
      let value;
      if (schema.characters) value = clone(narrative);
      else if (schema.entries?.type === 'object' && context.requestedEventIds) {
        writerRequests.push(clone(calls.at(-1)));
        value = directorFocusedProgressionRepairFixture(context);
      }
      else if (schema.entries && !schema.sequence) {
        writerRequests.push(clone(calls.at(-1)));
        value = { ...(schema.speechOwnership ? { speechOwnership: Object.fromEntries((context.sourceSpeech || []).map(line =>
          [String(line.sourceIndex), { usage: 'context', eventId: null, characterId: null }])) } : {}), entries: context.requestedEntries.map(slot => {
          const index = context.slots.findIndex(candidate => candidate.eventId === slot.eventId);
          return { eventId: slot.eventId, incoming: index ? 'Mira stands at the bench.' : 'Mira stands at the door.',
            development: actions[index] + (coverageRepairActive && index ? ' Mira waves gently at the window.' : ''),
            result: index ? narrative.endingPrompt : 'Mira stands at the bench.',
            characterIds: ['mira'], locationId: 'room', newDialogue: [] };
        }) };
      } else if (schema.sequence) {
        const judgment = () => ({ verdict: 'coherent', reason: 'The fixture compares this exact assigned movement.', revisionInstructions: '' });
        value = { ...directorProgressionReviewEvidenceFixture(context, judgment), sequence: judgment(), entries: context.proposedProgression.map((entry, index) => ({ eventId: entry.eventId,
          trace: { opening: entry.incoming, change: entry.development, closing: entry.result,
            nextOpening: context.proposedProgression[index + 1]?.incoming || 'The film ends.' },
          participantIds: ['mira'], progression: judgment(), casting: judgment() })), speech: {}, summary: 'The two assigned movements are continuous.' };
      } else if (schema.events) {
        writerRequests.push(clone(calls.at(-1)));
        const slot = context.currentSlot, index = slot.position - 1;
        const event = { id: slot.beatId, title: 'Movement ' + (index + 1),
          description: verdict === 'confirmed-source-conflict' && !upstreamFixed && !index && !preparingSavedPlan ? wrongExpandedEvent
            : actions[index] + (coverageRepairActive && index ? ' Mira waves gently at the window.' : ''),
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
      else if (schema.cues) value = { cues: Object.fromEntries(Object.keys(schema.cues.properties).map(key => [key,
        { role: 'performed-event', evidence: 'The fixture supplies this complete performed source progression.' }])) };
      else if (schema.dialogueWindows) {
        const index = context.currentSlot.position - 1;
        const performer = Boolean(schema.windows?.items?.properties.sceneActivity);
        if (!performer) requests.push(clone(envelope));
        const start = current.startingState || { actors: [placement('At the door.')], props: [] };
        value = directorTimelineScheduleFixture(args, { openingActors: start.actors,
          endActors: [placement(index ? 'At the window.' : 'At the bench.')], openingProps: [], endProps: [],
          connection: current.inheritedStart ? 'continue' : 'cut' });
        if (!performer && index === rejectTarget && firstDraft && !global && !preparingSavedPlan) {
          firstDraft = false; value.windows.at(-1).actors.mira.position = 'Rejected unrelated destination.';
        }
      } else if (schema.windows?.type === 'object' && envelope.boundPerformanceDraft) {
        const index = context.currentSlot.position - 1;
        requests.push(clone(envelope));
        const start = current.startingState || { actors: [placement('At the door.')], props: [] };
        value = directorTimelineScheduleFixture(args, { openingActors: start.actors,
          endActors: [placement(index ? 'At the window.' : 'At the bench.')], openingProps: [], endProps: [],
          connection: current.inheritedStart ? 'continue' : 'cut' });
        if (index === rejectTarget && firstDraft && !global && !preparingSavedPlan) {
          firstDraft = false; value.windows['3'].actors.mira.position = 'Rejected unrelated destination.';
        }
      } else if (schema.windows) value = directorTimelineFixture(args);
      else if (schema.firstPicture) value = directorFirstPictureFixture(args);
      else if (schema.passed) {
        const kind = envelope.reviewScope.kind;
        const rejected = !preparingSavedPlan && (global ? ['whole-plan', 'story-overview', 'narrative-overview'].includes(kind) && firstGlobalReview : JSON.stringify(envelope).includes('Rejected unrelated destination.'));
        if (rejected && global) firstGlobalReview = false;
        const shotIds = args.schema.$defs.issue.properties.shotIds.items.enum;
        reviews.push({ kind, rejected });
        value = rejected ? { passed: false, summary: 'The critic wrongly blames the authored source instead of this fallible staging.', issues: [{
          shotIds: [global ? shotIds[rejectTarget] : shotIds[0]], objectEvidence: [], origin: 'production_plan',
          reason: 'The authored movement is allegedly impossible; ' + poisonedPrescription, repairDirection: poisonedPrescription }] }
          : { passed: true, summary: 'The exact mocked source and proposed endpoints agree; no pixel approval.', issues: [] };
      } else throw new Error('Unexpected schema in source-confirmation service regression: ' + Object.keys(schema).join(','));
      return directorSemanticComparisonEvidenceFixture({ resultSchema: args.schema }, value);
    },
  };
  const service = await createDirectorService({ dataDir, runtime,
    execution: { async durationLimits() { return { minSeconds: 4, maxSeconds: 15, maxShots: 96, connectionModes: ['cut', 'continue'] }; } } });
  t.after(async () => { await service.close(); assert.ok(path.resolve(dataDir).startsWith(path.resolve(os.tmpdir()) + path.sep));
    await rm(dataDir, { recursive: true, force: true }); });
  const created = await service.create({ name: 'Source confirmation isolation', targetSeconds: 20, environmentId: 'engine', recipeId: 'minimax-h3-ref2va',
    ...(humanScript ? { script: narrative.script } : {}),
    videoSettings: { steps: 4, width: 640, height: 960, fps: 24, generateAudio: false } });
  const settled = async () => { for (let index = 0; index < 400; index++) {
    const project = await service.read(created.id); if (!['queued', 'running'].includes(project.ai?.status)) return project; await delay(5);
  } throw new Error('Isolated source confirmation service did not settle.'); };
  await service.story(created.id, { revision: created.revision }); let storyProject = await settled();
  assert.equal(storyProject.ai.status, 'complete', storyProject.ai.error);
  if (humanEventText || humanShotText) {
    await service.plan(created.id, { revision: storyProject.revision }); const automatic = await settled();
    assert.equal(automatic.ai.status, 'complete', automatic.ai.error);
    if (humanEventText) {
      const editedStory = clone(automatic.story);
      editedStory.beats[0].description += ' ' + humanEventText;
      // Keep this narrow event-authority probe independent of a saved physical
      // shot document; the separate plan authority has its own context budget.
      storyProject = await service.save(created.id, { revision: automatic.revision, story: editedStory, plan: null });
      assert.equal(storyProject.story.manualStoryEdit, true);
    } else {
      const editedPlan = clone(automatic.plan); editedPlan.shots[0].prompt += '\n' + humanShotText;
      storyProject = await service.save(created.id, { revision: automatic.revision, plan: editedPlan });
      assert.ok(storyProject.plan.shots[0].prompt.includes(humanShotText));
    }
    preparingSavedPlan = false;
    for (const rows of [requests, reviews, confirmations, writerRequests]) rows.length = 0;
  }
  await service.plan(created.id, { revision: storyProject.revision }); const project = await settled();
  assert.equal(project.story.script, storyProject.story.script, 'the original story words are retained');
  assert.deepEqual(project.story.characters, storyProject.story.characters, 'registered actor definitions remain exact');
  assert.equal(project.execution, null, 'this regression creates no execution or generated media');
  if (coverageOmission) {
    assert.equal(confirmations.length, 0, 'Missing original meaning is not routed through a contradictory-source confirmation.');
    return { project, storyProject, requests, reviews, confirmations, calls, writerRequests, narrative, actions, coverageRequests };
  }
  assert.equal(confirmations.length, 1, 'independent source confirmation gets exactly one call, with no hidden structural retry: ' + project.ai.error);
  const confirmation = confirmations[0];
  assert.equal(confirmation.samplingProfile, 'grounded');
  assert.equal(confirmation.reasoningTokens, 512);
  assert.equal(confirmation.maxTokens, 1024);
  assert.equal(confirmation.request.taskScope.candidateEvidenceIncluded, false);
  assert.ok(!JSON.stringify(confirmation.messages).includes(poisonedPrescription), 'a rejected critic is not source evidence');
  assert.ok(!JSON.stringify(confirmation.messages).includes('Rejected unrelated destination.'), 'fallible physical state is absent from source-only evidence');
  assert.equal(confirmation.request.originalStory.script, narrative.script);
  return { project, storyProject, requests, reviews, confirmations, calls, writerRequests, narrative, actions };
}

test('source-only feasible diagnosis repairs only the rejected first shot and preserves the original critic receipt', async t => {
  const { project, requests, writerRequests } = await runFixture(t);
  assert.equal(project.ai.status, 'complete', project.ai.error);
  assert.equal(requests.length, 3);
  const correction = requests[1].completeContext.automaticRepair;
  assert.equal(correction.findings[0].origin, 'shot_plan');
  assert.equal(correction.findings[0].diagnosis.proposedRepairDirection, independentDirection);
  assert.equal(correction.findings[0].diagnosis.authority, 'fallible-model-proposal');
  assert.equal(correction.findings[0].semanticApproval, false);
  assert.equal(correction.findings[0].pixelApproval, false);
  assert.ok(!JSON.stringify(correction.findings).includes(poisonedPrescription));
  assert.equal(correction.rejectedFindings, undefined, 'bulk failed diagnostics are archived rather than priming a fresh physics proposal');
  const archived = project.ai.performanceDraftDiagnostics[1].inputArchive.context.automaticRepair;
  assert.equal(archived.rejectedFindings[0].diagnosis.reason,
    project.ai.semanticCheckpoints[0].rawOutput.issues[0].reason,
    'the complete operation-local input archive retains the exact original failure');
  assert.equal(archived.rejectedFindings[0].diagnosis.proposedRepairDirection, poisonedPrescription);
  assert.equal(archived.rejectedFindings[0].diagnosis.authority, 'fallible-model-proposal');
  assert.equal(archived.rejectedFindings[0].semanticApproval, false);
  assert.equal(archived.rejectedFindings[0].pixelApproval, false);
  assert.equal(requests[1].writerTaskArchive.archiveRef.sha256, project.ai.performanceDraftDiagnostics[1].inputArchiveSha256);
  assert.equal(project.ai.performanceDrafts.length, 3, 'each new or repaired creative shot re-authors its performance proposal');
  assert.equal(requests[2].completeContext.automaticRepair, undefined);
  assert.deepEqual(requests[2].CURRENT.startingState, project.plan.shots[0].continuity.end);
  assert.equal(requests[2].CURRENT.startingState.actors[0].position, 'At the bench.');
  assert.equal(project.ai.productionEventRepairs, undefined);
  assert.equal(writerRequests.length, 3, 'the progression and two production events need no upstream rewrite');
  assert.equal(project.ai.semanticCheckpoints[0].rawOutput.issues[0].origin, 'production_plan');
  assert.equal(project.ai.semanticCheckpoints[0].rawOutput.issues[0].repairDirection, poisonedPrescription);
  const rawBasis = project.ai.semanticCheckpoints[0].rawOutput.issues[0].comparisonEvidence;
  assert.ok(rawBasis.sourceRefs.length && rawBasis.timedFactRefs.length,
    'The mocked negative keeps scope-bound transport selectors alongside its unchanged test-authored failure; it proves no native semantic judgment.');
  assert.equal(project.ai.sourceConfirmations[0].semanticApproval, false);
  assert.equal(project.ai.sourceConfirmations[0].pixelApproval, false);
  assert.equal(project.ai.sourceConfirmations[0].target, 'repair-current-shot');
});

test('source-only feasible repair of the second shot leaves the completed first shot intact', async t => {
  const { project, requests } = await runFixture(t, { rejectTarget: 1 });
  assert.equal(project.ai.status, 'complete', project.ai.error);
  assert.equal(requests.length, 3, 'an accepted first shot is not regenerated for a later local feasibility finding');
  assert.deepEqual(requests.map(row => row.completeContext.currentSlot.position), [1, 2, 2]);
  assert.deepEqual(requests[2].CURRENT.startingState, project.plan.shots[0].continuity.end);
  assert.equal(project.ai.semanticCheckpoints.filter(row => row.shotId === project.plan.shots[0].id).length, 1);
  assert.equal(project.ai.productionEventRepairs, undefined);
});

test('missing original ending uses bound whole-story coverage to repair production without inventing contradictory source facts', async t => {
  const { project, storyProject, narrative, confirmations, coverageRequests, requests, writerRequests } = await runFixture(t, { coverageOmission: true });
  assert.equal(project.ai.status, 'complete', project.ai.error);
  assert.equal(confirmations.length, 0);
  assert.equal(coverageRequests.length, 2, 'The exact original conclusion is compared again after the real production repair.');
  assert.equal(project.ai.productionEventRepairs.length, 1);
  const repairRequests = writerRequests.filter(call => call.request.correction?.source === 'expanded-production-semantic-review');
  assert.ok(repairRequests.length >= 2, 'Both progression and event writers receive the actual upstream repair.');
  assert.ok(repairRequests.some(call => call.request.requestedEntries), 'The progression correction remains structured data.');
  assert.ok(repairRequests.some(call => call.request.currentProductionEntry), 'The assigned production event correction remains structured data.');
  for (const call of repairRequests) {
    assert.equal(typeof call.request.correction, 'object');
    assert.equal(call.request.correction.findings[0].sourceCoverage.source.text, narrative.endingPrompt,
      'The exact ending and original rejected coverage evidence survive repair transport.');
  }
  const repair = project.ai.productionEventRepairs[0], finding = repair.findings[0];
  assert.equal(finding.source, 'independent-story-plan-coverage');
  assert.equal(finding.sourceCoverage.verdict, 'missing');
  assert.equal(finding.sourceCoverage.source.text, narrative.endingPrompt);
  assert.ok(finding.sourceCoverageFingerprint);
  assert.deepEqual(finding.shotIds, [project.plan.shots.at(-1).id]);
  assert.equal(project.story.script, storyProject.story.script);
  assert.equal(project.story.endingPrompt, storyProject.story.endingPrompt);
  assert.ok(project.plan.shots.at(-1).action.includes('waves gently'));
  assert.deepEqual(requests.map(row => row.completeContext.currentSlot.position), [1, 2, 1, 2], 'The production rebuild keeps the complete sequence in order.');
  assert.equal(project.plan.shots[0].action, narrative.script.split('\n\n')[0], 'The missing closing requirement does not rewrite the first event.');
  assert.equal(directorPlanSemanticReviewCurrent(project), true);
  assert.equal(directorPlanStoryCoverageCurrent(project, project.plan, project.planSemanticReview.sourceCoverage), true);
  const missingProof = clone(project); delete missingProof.planSemanticReview.sourceCoverage;
  assert.equal(directorPlanSemanticReviewCurrent(missingProof), false);
  const staleSource = clone(project); staleSource.story.endingPrompt += ' She then opens the window.';
  assert.equal(directorPlanSemanticReviewCurrent(staleSource), false);
  const forgedProof = clone(project); forgedProof.planSemanticReview.sourceCoverage = repair.rejectedReview.sourceCoverage;
  assert.equal(directorPlanSemanticReviewCurrent(forgedProof), false, 'A failed older omission receipt cannot borrow the repaired Plan approval.');
});

test('repeated missing ending coverage stops after bounded production repairs and cannot publish a Plan approval', async t => {
  const { project, storyProject, confirmations, coverageRequests } = await runFixture(t, { coverageOmission: true, alwaysMissingCoverage: true });
  assert.equal(project.ai.status, 'failed');
  assert.equal(project.ai.errorCode, 'director_semantic_plan_repair_failed');
  assert.equal(confirmations.length, 0);
  assert.equal(coverageRequests.length, 3);
  assert.equal(project.ai.productionEventRepairs.length, 2);
  assert.equal(project.plan, null); assert.ok(!project.planSemanticReview);
  assert.equal(project.story.script, storyProject.story.script);
  assert.equal(project.story.endingPrompt, storyProject.story.endingPrompt);
  assert.ok(project.ai.storyCoverageReviews.every(review => review.passed === false));
});

test('a whole-plan upstream finding uses the same independent confirmation boundary and preserves its completed prefix', async t => {
  const { project, requests, writerRequests } = await runFixture(t, { rejectTarget: 1, global: true });
  assert.equal(project.ai.status, 'complete', project.ai.error);
  assert.equal(requests.length, 3);
  assert.deepEqual(requests.map(row => row.completeContext.currentSlot.position), [1, 2, 2]);
  assert.deepEqual(requests[2].CURRENT.startingState, project.plan.shots[0].continuity.end);
  assert.equal(writerRequests.length, 3);
  assert.equal(project.ai.productionEventRepairs, undefined);
  assert.ok(['whole-plan', 'story-overview', 'narrative-overview'].includes(project.ai.sourceConfirmations[0].originalCheckpointReview.coverage.kind));
  assert.equal(project.ai.semanticReviews[0].globalReview.rawOutput.issues[0].repairDirection, poisonedPrescription);
  assert.ok(!JSON.stringify(requests[2].completeContext.automaticRepair.findings).includes(poisonedPrescription));
  assert.equal(requests[2].completeContext.automaticRepair.rejectedFindings, undefined);
  assert.equal(project.ai.performanceDraftDiagnostics.at(-1).inputArchive.context.automaticRepair.rejectedFindings[0].diagnosis.reason,
    project.ai.semanticReviews[0].globalReview.rawOutput.issues[0].reason);
});

test('an uncertain source-only answer holds the plan without rewriting the source or retrying the diagnosis', async t => {
  const { project, requests, writerRequests } = await runFixture(t, { verdict: 'uncertain' });
  assert.equal(project.ai.status, 'failed');
  assert.equal(project.ai.errorCode, 'director_source_confirmation_unresolved');
  assert.equal(requests.length, 1);
  assert.equal(writerRequests.length, 3);
  assert.equal(project.ai.productionEventRepairs, undefined);
  assert.equal(project.ai.semanticRepairs, undefined);
  assert.equal(project.plan, null);
  assert.equal(project.ai.sourceConfirmations[0].target, 'unresolved-source-check');
  assert.equal(project.ai.semanticCheckpoints[0].rawOutput.issues[0].repairDirection, poisonedPrescription);
});

test('a malformed source-only answer is rejected after one call and cannot authorize source changes', async t => {
  const { project, requests, writerRequests } = await runFixture(t, { malformed: true });
  assert.equal(project.ai.status, 'failed');
  assert.equal(requests.length, 1);
  assert.equal(writerRequests.length, 3);
  assert.equal(project.ai.productionEventRepairs, undefined);
  assert.equal(project.ai.semanticRepairs, undefined);
  assert.equal(project.plan, null);
  assert.equal(project.ai.sourceConfirmations, undefined, 'no malformed reply is minted as a confirmed routing receipt');
  assert.equal(project.ai.semanticCheckpoints[0].rawOutput.issues[0].repairDirection, poisonedPrescription);
});

test('an evidenced expanded-event conflict gives upstream writers only independent source witnesses', async t => {
  const { project, writerRequests } = await runFixture(t, { verdict: 'confirmed-source-conflict' });
  assert.equal(project.ai.status, 'complete', project.ai.error);
  assert.equal(project.ai.productionEventRepairs.length, 1);
  const finding = project.ai.productionEventRepairs[0].findings[0];
  assert.equal(finding.source, 'independent-source-confirmation');
  assert.equal(finding.origin, 'production_plan');
  assert.equal(finding.sourceEvidence[0].left.exactText, 'Mira walks from the door to the bench.');
  assert.equal(finding.sourceEvidence[0].right.exactText, wrongExpandedEvent);
  assert.ok(!JSON.stringify(finding).includes(poisonedPrescription));
  const revisedWriterCalls = writerRequests.slice(3);
  assert.equal(revisedWriterCalls.length, 3);
  assert.ok(revisedWriterCalls.every(call => !JSON.stringify(call.messages).includes(poisonedPrescription)),
    'the wrong critic prescription never reaches the upstream progression/event writers');
  assert.ok(revisedWriterCalls.every(call => JSON.stringify(call.messages).includes('sourceEvidence')),
    'every affected source writer receives the independent exact witnesses');
  assert.equal(project.ai.productionEventRepairs[0].rejectedReview.reviews[0].rawOutput.issues[0].repairDirection, poisonedPrescription,
    'raw rejection remains available in history despite its sanitized routing');
  assert.equal(project.story.beats[0].description, 'Mira walks from the door to the bench.');
  assert.equal(project.ai.sourceConfirmations[0].upstreamRevisionAuthorized, true);
  assert.equal(project.ai.sourceConfirmations[0].semanticApproval, false);
  assert.equal(project.ai.sourceConfirmations[0].pixelApproval, false);
});

test('a human-authored original script does not block repair of a conflicting app-generated event', async t => {
  const { project, confirmations, narrative } = await runFixture(t, { verdict: 'confirmed-source-conflict', humanScript: true });
  assert.equal(project.ai.status, 'complete', project.ai.error);
  assert.equal(project.script, narrative.script);
  assert.equal(confirmations[0].request.humanAuthority.script, narrative.script);
  assert.equal(project.ai.productionEventRepairs.length, 1);
  assert.equal(project.ai.semanticStoryRepairs, undefined, 'no human original story is automatically rewritten');
  assert.equal(project.story.beats[0].description, 'Mira walks from the door to the bench.');
});

test('source-only confirmation keeps saved human event directions while excluding generated cache and review metadata', async t => {
  const humanEventText = 'Human event direction Ω: Mira keeps the small blue scarf in her left hand throughout this movement.';
  const { project, storyProject, confirmations } = await runFixture(t, { verdict: 'uncertain', humanEventText });
  assert.equal(project.ai.status, 'failed');
  assert.equal(project.ai.errorCode, 'director_source_confirmation_unresolved');
  for (const key of ['title', 'synopsis', 'bible', 'script', 'endingPrompt', 'characters', 'locations', 'beats', 'storyboard', 'manualStoryEdit'])
    assert.deepEqual(project.story[key], storyProject.story[key], 'failed admission preserves saved human content: ' + key);
  assert.equal(project.ai.sourceConfirmations[0].target, 'unresolved-source-check');
  assert.equal(project.ai.productionEventRepairs, undefined);
  const allocation = directorNarrativePlanAllocation(storyProject, { limits: { minSeconds: 4, maxSeconds: 15, maxShots: 96 } });
  const savedSource = directorNarrativeSourceConfirmationInput(storyProject, allocation, 0);
  assert.ok(JSON.stringify(savedSource.humanAuthority.humanEventDirections).includes(humanEventText),
    'saved hand edits remain available before producing a separate fallible draft');
  const authority = confirmations[0].request.humanAuthority;
  assert.ok(JSON.stringify(authority.humanEventDirections).includes(humanEventText),
    'the saved human source must survive creating a separate fallible generatedEvents draft');
  for (const field of ['storyboard', 'directionReview', 'generatedSource', 'productionScript', 'fingerprint'])
    assert.equal(authority.authoredStory?.[field], undefined, 'generated metadata is not human source authority: ' + field);
});

test('an independently witnessed conflict does not authorize automatic rewriting of a directly saved human event', async t => {
  const humanEventText = 'Human event direction Ω: keep the exact left-hand scarf movement in this saved event.';
  const { project, storyProject, confirmations, writerRequests } = await runFixture(t, { verdict: 'confirmed-source-conflict', humanEventText });
  assert.equal(project.ai.status, 'failed');
  assert.equal(project.ai.errorCode, 'director_authored_event_revision_required');
  assert.deepEqual(project.story.beats, storyProject.story.beats);
  assert.equal(project.story.script, storyProject.story.script);
  assert.equal(project.ai.productionEventRepairs, undefined);
  assert.equal(writerRequests.length, 3, 'no independent witness may bypass direct human event ownership to start an upstream writer');
  assert.ok(JSON.stringify(confirmations[0].request.humanAuthority.humanEventDirections).includes(humanEventText));
  assert.equal(project.ai.sourceConfirmations[0].semanticApproval, false);
  assert.equal(project.ai.sourceConfirmations[0].pixelApproval, false);
});

test('source-only confirmation retains current human shot content without approval receipts or other assigned shots', async t => {
  const humanShotText = 'Human shot direction Ω: retain a low eye-level view of the entire walk and bench.';
  const { project, storyProject, confirmations } = await runFixture(t, { verdict: 'uncertain', humanShotText });
  assert.equal(project.ai.status, 'failed');
  assert.equal(project.ai.errorCode, 'director_source_confirmation_unresolved');
  assert.deepEqual(project.plan, storyProject.plan, 'uncertain source confirmation keeps the actual saved shot document intact');
  const authority = confirmations[0].request.humanAuthority;
  const directions = authority.authoredContext.authoredPlanDirections;
  assert.equal(directions.shots.length, 1, 'other explicitly assigned shots belong to their own event source check');
  assert.equal(directions.shots[0].id, storyProject.plan.shots[0].id);
  assert.ok(directions.shots[0].prompt.includes(humanShotText));
  for (const key of ['review', 'progressReview']) assert.equal(directions[key], undefined, 'server approval is not human content: ' + key);
  for (const key of ['cameraAuthority', 'timelineProvenance', 'promptProvenance'])
    assert.equal(directions.shots[0][key], undefined, 'server shot receipt is not human direction: ' + key);
});
