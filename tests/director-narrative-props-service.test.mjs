import test from 'node:test';
import { directorSemanticComparisonEvidenceFixture } from './helpers/director-semantic-comparison-evidence-fixture.mjs';
import assert from 'node:assert/strict';
import { narrativePropsServiceFixture, narrativePropScenarios, actor, prop } from './helpers/director-narrative-props-service-fixture.mjs';
import { directorNativePropBranches, directorNativePropCoverageSchema, directorNativePropRecord, directorNativePropSlot } from './helpers/director-native-prop-fixture.mjs';
import { directorTimelineFixtureStage } from './helpers/director-timeline-fixture.mjs';

const copy = value => structuredClone(value);
const canonicalProps = scenario => scenario.props.map(({ id, description, initialState }) => ({ id, description, initialState: copy(initialState) }));
const isCoverageCall = call => Boolean(call.schema.properties?.causalProps && directorNativePropCoverageSchema(call.schema));

function assertNormalRegistryFlow(f) {
  const { project, storyProject, scenario, calls, schedules, checkpoints } = f;
  assert.equal(project.ai.status, 'complete', project.ai.error);
  assert.equal(project.story.script, storyProject.story.script, 'registry preparation never rewrites the original story');
  assert.equal(project.execution, null, 'the mocked service creates no video jobs or media');
  assert.equal(project.plan.shots.length, 2);
  const worldCalls = calls.filter(call => call.schema.properties?.layoutSourceId);
  assert.equal(worldCalls.length, scenario.locations?.length || 1);
  assert.ok(calls.some(call => call.schema.properties?.causalProps), 'the actual narrative path extracts causal objects before physical world preparation');
  const coverageCalls = calls.filter(isCoverageCall);
  assert.equal(coverageCalls.length, scenario.locations?.length || 1, 'even a zero-object proposal gets the same complete source coverage authoring step');
  const registryCalls = calls.filter(call => call.schema.properties?.causalProps || call.schema.properties?.propStates);
  for (const call of registryCalls) {
    assert.equal(call.envelope.originalStory.script, storyProject.story.script, 'all registry stages preserve the complete original narrative');
    assert.equal(call.envelope.humanAuthority.script, project.script, 'machine inventory preparation retains the exact human script independently');
  }
  for (const call of coverageCalls) {
    const context = call.envelope.completeContext || call.envelope;
    for (const branch of directorNativePropBranches(call.schema)) {
      assert.deepEqual(branch.properties.usedByEventIds.items.enum, context.events.map(event => event.id),
        'coverage selects exact local event IDs rather than free-form usage sentinels in both physical-origin branches');
    }
    assert.deepEqual(context.events.map(event => event.description), scenario.actions.filter((action, index) =>
      !scenario.eventLocationIds || scenario.eventLocationIds[index] === context.task?.locationId || scenario.eventLocationIds[index] === context.causalPropTask?.locationId));
  }
  for (const world of project.ai.preparedWorlds) {
    assert.deepEqual(world.props, canonicalProps(scenario), 'the server retains the complete separately established registry, including zero objects');
  }
  assert.equal(project.ai.propRegistries.length, worldCalls.length);
  assert.deepEqual(project.story.storyboard.objectInventories, project.ai.propRegistries,
    'the exact source-object registry is persisted with the prepared story rather than existing only inside an AI call');
  for (const registry of project.ai.propRegistries) {
    assert.deepEqual(registry.props, canonicalProps(scenario));
    assert.equal(registry.coverage.semanticApproval, false);
    assert.equal(registry.coverage.pixelApproval, false);
    const rawCoverage = project.ai.propInventoryStages.find(stage => stage.stage === 'coverage' && stage.groupId === registry.groupId);
    assert.deepEqual(registry.coverage.originalReply, rawCoverage.rawOutput,
      'derived usage never overwrites or fabricates the original object-bound native-shaped response');
    assert.deepEqual(new Set(registry.evidence.map(row => row.propId)), new Set(scenario.props.map(prop => prop.id)));
    const coverageContext = coverageCalls.find(call => (call.envelope.completeContext || call.envelope).causalPropTask.locationId === registry.locationId).envelope;
    const localEvents = (coverageContext.completeContext || coverageContext).events;
    assert.deepEqual(registry.coverage.eventUsage, Object.fromEntries(localEvents.map(event => {
      const index = scenario.actions.indexOf(event.description);
      return [event.id, scenario.eventProps?.[index] || scenario.props.map(prop => prop.id)];
    })), 'the app derives every event usage entry, including an actual empty set, from object-bound event selectors');
  }
  assert.ok(calls.findIndex(call => call.schema.properties?.causalProps) < calls.findIndex(call => call.schema.properties?.layoutSourceId));
  assert.ok(calls.findIndex(call => call.schema.properties?.layoutSourceId) < calls.findIndex(call => call.schema.properties?.dialogueWindows));
  assert.equal(schedules.length, 2);
  const physicalCalls = calls.filter(call => ['physics', 'schedule'].includes(directorTimelineFixtureStage(call)));
  assert.equal(physicalCalls.length, 2, 'Each event receives one actual physical realization of the source-bound registry.');
  for (const call of physicalCalls) {
    assert.deepEqual(call.envelope.CURRENT.propDefinitions.map(prop => [prop.id, prop.description]), scenario.props.map(prop => [prop.id, prop.description]),
      'physical writing receives exact registry identities and descriptions without naming or category heuristics');
  }
  for (const call of schedules.filter(call => directorTimelineFixtureStage(call) === 'performance')) {
    assert.equal(call.envelope.CURRENT.propDefinitions, undefined, 'The unapproved prose performer does not author physical custody.');
    const receipt = project.ai.performanceDraftDiagnostics.find(item => item.inputArchiveSha256 === call.envelope.writerTaskArchive.archiveRef.sha256);
    assert.ok(receipt, 'Omitted automatic proposals remain in the exact linked operation-local archive.');
    assert.deepEqual(receipt.inputArchive.input.propDefinitions.map(prop => [prop.id, prop.description]), scenario.props.map(prop => [prop.id, prop.description]));
    assert.deepEqual(receipt.inputArchive.context.preparedSet.props.map(prop => [prop.id, prop.description]), scenario.props.map(prop => [prop.id, prop.description]));
    assert.equal(call.envelope.writerTaskArchive.semanticApproval, false);
    assert.equal(call.envelope.writerTaskArchive.pixelApproval, false);
    const physical = physicalCalls.find(item => item.envelope.completeContext.currentSlot.id === receipt.shotId);
    assert.ok(physical);
    assert.deepEqual(physical.envelope.boundPerformanceDraft.raw, receipt.responses.at(-1).rawOutput,
      'Physics receives the exact accepted performer reply, including every timing selector and scene/actor clause.');
    const shot = project.plan.shots.find(item => item.id === receipt.shotId);
    for (const [index, window] of receipt.responses.at(-1).rawOutput.windows.entries()) {
      assert.equal(shot.timeline.segments[index].sceneActivity, window.sceneActivity);
      assert.deepEqual(Object.fromEntries(Object.entries(shot.timeline.segments[index].actors).map(([id, value]) => [id, value.action])), window.actors,
        'The physical realization cannot rewrite an accepted performer clause.');
    }
  }
  const focused = checkpoints.filter(call => ['shot-checkpoint', 'shot-detail'].includes(call.envelope.reviewScope.kind));
  assert.equal(focused.length, 2);
  for (const call of focused) {
    const identities = call.envelope.sourceConstraints.continuityGroups.flatMap(group => group.props);
    const distinct = [...new Map(identities.map(prop => [prop.id, [prop.id, prop.description]])).values()];
    assert.deepEqual(distinct, scenario.props.map(prop => [prop.id, prop.description]),
      'the independent critic sees the same canonical objects as the timed writer');
    for (const prop of identities) assert.equal(prop.description, scenario.props.find(item => item.id === prop.id).description,
      'incoming and current set ledgers keep an exact shared object description');
  }
  for (const shot of project.plan.shots) {
    assert.deepEqual(shot.timeline.opening.props.map(prop => prop.id), scenario.props.map(prop => prop.id));
  }
}

for (const scenario of narrativePropScenarios()) test('active narrative registry remains source-bound for ' + scenario.name, async t => {
  const f = await narrativePropsServiceFixture(t, scenario);
  assertNormalRegistryFlow(f);
  if (scenario.name === 'landscape-zero-props') {
    assert.deepEqual(f.project.story.characters, []);
    assert.deepEqual(f.project.ai.preparedWorlds[0].props, []);
    assert.deepEqual(f.project.plan.shots.flatMap(shot => shot.timeline.opening.props), []);
  }
  if (scenario.name === 'existing-hidden-object') {
    assert.deepEqual(f.project.ai.preparedWorlds[0].props.find(prop => prop.id === f.propIds.letter).initialState,
      { exists: true, location: 'Inside the wooden box.', ownerId: '', visibility: 'hidden' });
    assert.equal(f.project.plan.shots[0].continuity.end.props.find(prop => prop.id === f.propIds.letter).visibility, 'visible');
  }
  if (scenario.name === 'physically-created-later-object') {
    assert.equal(f.project.ai.preparedWorlds[0].props.find(prop => prop.id === f.propIds.postcard).initialState.exists, false);
    assert.equal(f.project.plan.shots[0].timeline.opening.props.find(prop => prop.id === f.propIds.postcard).exists, false);
    assert.equal(f.project.plan.shots[0].continuity.end.props.find(prop => prop.id === f.propIds.postcard).exists, true);
    assert.equal(f.project.plan.shots[1].timeline.opening.props.find(prop => prop.id === f.propIds.postcard).exists, true);
  }
});

test('a human-authored script uses the same automatic registry flow without becoming machine-rewritable authority', async t => {
  const scenario = narrativePropScenarios()[0], f = await narrativePropsServiceFixture(t, scenario, { humanScript: true });
  assertNormalRegistryFlow(f);
  assert.equal(f.project.script, scenario.actions.join('\n\n'));
  assert.equal(f.project.story.script, scenario.actions.join('\n\n'));
});

test('a carried shared object retains one global film-start identity when another physical set is prepared', async t => {
  const courier = actor('courier', 'Courier', 'One person in a gray coat.');
  const scenario = { name: 'shared-object-cross-set', actors: [courier],
    actions: ['The courier carries the sealed letter from the room entrance to the open doorway.', 'The courier enters the hall carrying the same sealed letter.'],
    props: [prop('letter', 'One sealed cream letter.', 'In the courier right hand at the room entrance.', { ownerId: 'courier' })],
    locations: [{ id: 'place', name: 'Room', description: 'One room with a doorway on the right and an entrance on the left.', referenceIds: [] },
      { id: 'hall', name: 'Hall', description: 'One corridor with an entrance on the left and a window on the right.', referenceIds: [] }],
    eventLocationIds: ['place', 'hall'], endProps: [{}, {}] };
  const f = await narrativePropsServiceFixture(t, scenario);
  assertNormalRegistryFlow(f);
  assert.equal(f.project.ai.preparedWorlds.length, 2);
  assert.deepEqual(f.project.ai.preparedWorlds[0].props, f.project.ai.preparedWorlds[1].props,
    'a later set and current travel cannot reset the established global film-start custody');
});

for (const [scenarioIndex, missingId] of [[0, 'letter'], [1, 'berry']]) test('complete source coverage restores omitted ' + missingId + ' before any world or timed shot is written', async t => {
  const scenario = narrativePropScenarios()[scenarioIndex];
  const f = await narrativePropsServiceFixture(t, scenario, { extractionOutput: ({ defaultValue, propIds }) => ({
    causalProps: { ...defaultValue.causalProps, [directorNativePropSlot(defaultValue, propIds[missingId])]: null },
  }) });
  assertNormalRegistryFlow(f);
  const coverage = f.calls.find(isCoverageCall), context = coverage.envelope.completeContext || coverage.envelope;
  const source = JSON.stringify(context);
  assert.ok(source.includes(scenario.actions[1]), 'the entire exact later reveal/retrieval event remains visible to the independent coverage writer');
  assert.equal(f.project.ai.preparedWorlds[0].props.some(prop => prop.id === f.propIds[missingId]), true);
  assert.equal(f.project.story.script, scenario.actions.join('\n\n'));
});

test('an empty initial extraction is still reviewed against the complete source and can become a full object registry', async t => {
  const scenario = narrativePropScenarios()[3];
  const f = await narrativePropsServiceFixture(t, scenario, { extractionOutput: ({ defaultValue }) => ({
    causalProps: Object.fromEntries(Object.keys(defaultValue.causalProps).map(id => [id, null])),
  }) });
  assertNormalRegistryFlow(f);
  assert.equal(f.project.ai.preparedWorlds[0].props.length, 2);
  assert.equal(f.calls.filter(isCoverageCall).length, 1,
    'empty proposal is not interpreted as evidence that the story needs no objects');
});

test('an unknown used-by event cannot publish a world or partial plan and leaves exact source intact', async t => {
  const scenario = narrativePropScenarios()[0];
  const f = await narrativePropsServiceFixture(t, scenario, { coverageOutput: ({ defaultValue, propIds }) => {
    directorNativePropRecord(defaultValue, propIds.key).usedByEventIds = ['unknown-event'];
    return defaultValue;
  } });
  assert.equal(f.project.ai.status, 'failed');
  assert.equal(f.project.story.script, f.storyProject.story.script);
  assert.deepEqual(f.project.story.characters, f.storyProject.story.characters);
  assert.equal(f.project.plan, null);
  assert.equal(f.project.execution, null);
  assert.equal(f.calls.filter(isCoverageCall).length, 2,
    'malformed coverage gets one complete correction and then stops without a hidden loop');
  assert.equal(f.calls.filter(call => call.schema.properties?.layoutSourceId).length, 0);
  assert.equal(f.schedules.length, 0);
  assert.equal(f.project.ai.outputRepairs.length, 2, 'both rejected native-shaped coverage replies remain exact failed evidence');
  assert.deepEqual(directorNativePropRecord(f.project.ai.outputRepairs[0].output, f.propIds.key).usedByEventIds, ['unknown-event']);
  const corrected = f.calls.filter(isCoverageCall)[1];
  assert.deepEqual(corrected.envelope.outputCorrection.rejectedReply, f.project.ai.outputRepairs[0].output);
  assert.equal(corrected.envelope.originalStory.script, f.storyProject.story.script);
});

test('an overfilled physical-record inventory gets one native correction with exact failed raw before world and shot preparation', async t => {
  const scenario = narrativePropScenarios()[0];
  let rejected, corrected;
  const f = await narrativePropsServiceFixture(t, scenario, { humanScript: true, coverageOutput: ({ context, defaultValue }) => {
    if (context.outputCorrection) {
      assert.deepEqual(context.outputCorrection.rejectedReply, rejected);
      assert.match(context.outputCorrection.reason, /is not expected/);
      assert.equal(context.originalStory.script, scenario.actions.join('\n\n'));
      assert.equal(context.humanAuthority.script, scenario.actions.join('\n\n'));
      assert.deepEqual(context.completeCurrentEvents.map(event => event.description), scenario.actions);
      corrected = copy(defaultValue); return corrected;
    }
    rejected = copy(defaultValue);
    for (const [index, id] of context.newIdentityIds.entries()) rejected.causalProps[id] = {
      description: 'Extra proposed source depiction ' + index + '.', kind: 'articulated-fixture', origin: 'physically-created-later-on-camera',
      sourceEvidence: { eventId: context.events[0].id, field: 'description' }, usedByEventIds: [context.events[0].id],
    };
    return rejected;
  } });
  assert.equal(f.project.ai.status, 'complete', f.project.ai.error);
  const coverageCalls = f.calls.filter(isCoverageCall);
  assert.equal(coverageCalls.length, 2);
  assert.deepEqual(coverageCalls[0].schema, coverageCalls[1].schema);
  assert.equal(coverageCalls[0].maxTokens, 2400); assert.equal(coverageCalls[1].maxTokens, 2400);
  assert.equal(coverageCalls[0].reasoningTokens, 1024); assert.equal(coverageCalls[1].reasoningTokens, 1024);
  assert.equal(Object.values(rejected.causalProps).filter(Boolean).length, scenario.props.length + 8);
  assert.equal(f.project.ai.outputRepairs.length, 1);
  assert.deepEqual(f.project.ai.outputRepairs[0].output, rejected, 'the first response remains exact rejected evidence');
  const diagnostic = f.project.ai.propInventoryStages.find(stage => stage.stage === 'coverage');
  assert.deepEqual(diagnostic.rawOutput, corrected, 'the accepted response remains the actual second native choice');
  assert.deepEqual(diagnostic.outputCorrection.rejectedReply, rejected);
  assert.ok(diagnostic.correctionContext.inputTokens <= diagnostic.correctionContext.inputBudget);
  assert.deepEqual(f.project.ai.preparedWorlds[0].props, canonicalProps(f.scenario));
  assert.equal(f.project.ai.propRegistries[0].coverage.semanticApproval, false);
  assert.deepEqual(f.project.ai.propRegistries[0].coverage.originalReply, corrected);
  assert.equal(f.project.story.script, f.storyProject.story.script);
  assert.ok(f.calls.indexOf(coverageCalls[1]) < f.calls.findIndex(call => call.schema.properties?.layoutSourceId));
  assert.equal(f.calls.filter(call => call.schema.properties?.propStates).length, 1, 'state writing keeps its separate existing one-call boundary');
});

test('an initial extraction correction stays separate from the later independent source coverage', async t => {
  const scenario = narrativePropScenarios()[1];
  let rejected;
  const f = await narrativePropsServiceFixture(t, scenario, { extractionOutput: ({ context, defaultValue }) => {
    if (context.outputCorrection) {
      assert.deepEqual(context.outputCorrection.rejectedReply, rejected);
      return defaultValue;
    }
    rejected = copy(defaultValue); rejected.causalProps.unknown_generated_identity = { original: 'Malformed native field retained verbatim.' };
    return rejected;
  } });
  assert.equal(f.project.ai.status, 'complete', f.project.ai.error);
  const extractionCalls = f.calls.filter(call => call.schema.properties?.causalProps && !isCoverageCall(call));
  assert.equal(extractionCalls.length, 2); assert.equal(f.calls.filter(isCoverageCall).length, 1);
  assert.deepEqual(f.project.ai.outputRepairs[0].output, rejected);
  const diagnostic = f.project.ai.propInventoryStages.find(stage => stage.stage === 'extraction');
  assert.deepEqual(diagnostic.outputCorrection.rejectedReply, rejected);
  assert.equal(Object.hasOwn(diagnostic.rawOutput.causalProps, 'unknown_generated_identity'), false,
    'the authored second native response chooses the schema; the app never prunes the first');
  assert.deepEqual(f.project.ai.preparedWorlds[0].props, canonicalProps(f.scenario));
  assert.equal(f.project.story.script, f.storyProject.story.script);
});

function floorAndLetterScenario() {
  return { name: 'distinct-fixture-and-hidden-letter', actors: [actor('maker', 'Maker', 'A person wearing a plain gray coat.')],
    actions: ['The maker presses the loose wooden floorboard to open a concealed compartment.',
      'The maker lifts the sealed letter from the concealed compartment.'],
    props: [prop('prop_001', 'One loose wooden floorboard.', 'Built into the wooden floor.', { kind: 'articulated-fixture' }),
      prop('prop_002', 'One sealed cream letter.', 'Inside the concealed compartment.', { visibility: 'hidden', eventIndex: 1 })],
    eventProps: [['prop_001'], ['prop_001', 'prop_002']],
    endProps: [{}, { prop_002: { ownerId: 'maker', location: 'In the maker right hand.', visibility: 'visible' } }] };
}

function literalAt(context, sourcePath) {
  return sourcePath.split('/').slice(1).reduce((value, key) => value?.[key.replaceAll('~1', '/').replaceAll('~0', '~')], context);
}

function fixtureObjectFinding(args, context, { wrongDescription = false } = {}) {
  const identity = context.objectIdentityAuthority, floor = identity.registry.find(prop => prop.description === 'One loose wooden floorboard.');
  const letter = identity.registry.find(prop => prop.description === 'One sealed cream letter.');
  const sourceEntry = Object.entries(identity.sourcePaths).find(([, pointer]) => pointer === '/currentShotFocus/allocatedSource/sourceText')
    || Object.entries(identity.sourcePaths).find(([, pointer]) => String(literalAt(context, pointer)).includes('presses the loose wooden floorboard'));
  assert.ok(floor && letter && sourceEntry, 'the actual critic request supplies its canonical objects and a literal current source');
  const [sourceRef, pointer] = sourceEntry, source = literalAt(context, pointer);
  assert.ok(source.includes('presses the loose wooden floorboard'));
  assert.equal(identity.literalSources[sourceRef], source, 'the selector points to the complete literal source field supplied to the critic');
  return directorSemanticComparisonEvidenceFixture(args, { passed: false, summary: 'This authored transport finding tests only identity binding and repair routing.', issues: [{
    shotIds: [args.schema.$defs.issue.properties.shotIds.items.enum[0]], origin: 'shot_plan',
    objectEvidence: [{ target: { kind: 'registered-object', registryRef: floor.registryRef,
      description: wrongDescription ? letter.description : floor.description }, sourceRef }],
    reason: 'The proposed current performance must communicate the floorboard press before the compartment opens.',
    repairDirection: 'Perform the exact floorboard press within this current shot; retain the sealed letter for the next retrieval.' }] });
}

test('a critic cannot bind the floorboard registry reference to the separate sealed-letter description in the active service', async t => {
  const scenario = floorAndLetterScenario();
  const f = await narrativePropsServiceFixture(t, scenario, { semanticOutput: ({ args, context }) =>
    fixtureObjectFinding(args, context, { wrongDescription: true }) });
  assert.equal(f.project.ai.status, 'failed');
  assert.equal(f.project.ai.errorCode, 'director_plan_semantic_review_invalid');
  assert.equal(f.project.plan, null); assert.equal(f.project.execution, null);
  assert.equal(f.schedules.length, 1, 'invalid identity never becomes an automatic shot repair');
  assert.equal(f.checkpoints.length, 2, 'one bounded structural retry remains a rejected reply rather than fabricated evidence');
  assert.equal(f.project.ai.outputRepairs.length, 2);
  for (const [index, receipt] of f.project.ai.outputRepairs.entries()) {
    const target = receipt.output.issues[0].objectEvidence[0].target;
    assert.equal(target.description, 'One sealed cream letter.');
    assert.equal(target.registryRef, f.checkpoints[0].envelope.objectIdentityAuthority.registry.find(prop => prop.id === f.propIds.prop_001).registryRef);
    assert.deepEqual(receipt.output, fixtureObjectFinding({ schema: f.checkpoints[index].schema }, f.checkpoints[index].envelope, { wrongDescription: true }),
      'an invalid registry identity retains the actual selector-only native rejection without app-synthesized quote fields');
  }
  assert.equal(f.project.ai.semanticRepairs, undefined); assert.equal(f.project.ai.productionEventRepairs, undefined);
  assert.equal(f.project.story.script, f.storyProject.story.script, 'an invalid critic cannot rewrite original source words');
  assert.deepEqual(f.project.ai.preparedWorlds[0].props, canonicalProps(f.scenario));
});

test('a canonical object finding remains exact rejected evidence while independent source advice repairs only its current shot', async t => {
  const scenario = floorAndLetterScenario(); let first = true;
  const f = await narrativePropsServiceFixture(t, scenario, { semanticOutput: ({ args, context }) => {
    if (first && context.reviewScope.kind === 'shot-checkpoint') { first = false; return fixtureObjectFinding(args, context); }
    return { passed: true, summary: 'Authored mock accepts the subsequent text fixture; no pixel approval.', issues: [] };
  } });
  assert.equal(f.project.ai.status, 'complete', f.project.ai.error);
  assert.equal(f.project.execution, null); assert.equal(f.schedules.length, 3);
  assert.deepEqual(f.schedules.map(call => call.envelope.completeContext.currentSlot.position), [1, 1, 2]);
  const correction = f.schedules[1].envelope.completeContext.automaticRepair, finding = correction.findings[0];
  const originalContext = f.checkpoints[0].envelope, rawOutput = f.project.ai.semanticCheckpoints[0].rawOutput;
  assert.deepEqual(rawOutput, fixtureObjectFinding({ schema: f.checkpoints[0].schema }, originalContext),
    'the raw critic rejection keeps only its native selector and never receives normalized source words');
  const rawEvidence = rawOutput.issues[0].objectEvidence[0];
  assert.deepEqual(Object.keys(rawEvidence).sort(), ['sourceRef', 'target']);
  const selectedPath = originalContext.objectIdentityAuthority.sourcePaths[rawEvidence.sourceRef];
  const selectedField = literalAt(originalContext, selectedPath);
  const rejectedIssue = f.project.ai.semanticCheckpoints[0].issues[0], identityEvidence = rejectedIssue.objectEvidence[0];
  assert.equal(identityEvidence.resolvedObject.id, f.propIds.prop_001);
  assert.equal(identityEvidence.resolvedObject.description, 'One loose wooden floorboard.');
  assert.equal(identityEvidence.sourceAlias, rawEvidence.sourceRef);
  assert.equal(identityEvidence.sourcePath, selectedPath);
  assert.equal(identityEvidence.exactText, selectedField, 'the app binds the entire selected literal field, not model-copied words or an object ID');
  assert.equal(identityEvidence.startOffset, 0);
  assert.equal(identityEvidence.endOffset, selectedField.length);
  assert.equal(identityEvidence.semanticApproval, false); assert.equal(identityEvidence.pixelApproval, false);
  const confirmation = f.project.ai.sourceConfirmations[0];
  assert.equal(f.project.ai.sourceConfirmations.length, 1);
  assert.deepEqual(confirmation.originalIssues, [rejectedIssue], 'source interpretation archives the exact normalized rejected object witness');
  assert.deepEqual(confirmation.rejectedReview.reviews[0].rawOutput, rawOutput);
  assert.equal(confirmation.target, 'repair-current-shot');
  assert.equal(confirmation.semanticApproval, false); assert.equal(confirmation.pixelApproval, false);
  assert.equal(confirmation.upstreamRevisionAuthorized, false);
  const sourceCall = f.calls.find(call => call.envelope.taskScope?.kind === 'source-only-upstream-confirmation');
  assert.equal(sourceCall.envelope.originalStory.script, f.storyProject.story.script);
  assert.equal(sourceCall.envelope.currentEvent.description, scenario.actions[0]);
  assert.equal(sourceCall.envelope.taskScope.candidateEvidenceIncluded, false);
  assert.ok(!JSON.stringify(sourceCall.envelope).includes(rawOutput.issues[0].reason));
  assert.ok(!JSON.stringify(sourceCall.envelope).includes(rawOutput.issues[0].repairDirection));
  assert.deepEqual(finding.objectEvidence, [], 'a failed candidate witness is not republished as the independent source proposal');
  assert.equal(finding.diagnosis.authority, 'fallible-model-proposal');
  assert.equal(finding.identityAuthority, 'scope-resolved-registered-objects-and-literal-source-quotes');
  assert.equal(finding.diagnosis.reason, confirmation.sourceConfirmation.reason);
  assert.equal(finding.diagnosis.proposedRepairDirection, confirmation.independentShotRepairDirection);
  assert.notEqual(finding.diagnosis.proposedRepairDirection, rawOutput.issues[0].repairDirection);
  assert.equal(finding.reason, undefined); assert.equal(finding.repairDirection, undefined);
  assert.equal(finding.semanticApproval, false); assert.equal(finding.pixelApproval, false);
  assert.equal(f.schedules[2].envelope.completeContext.automaticRepair, undefined,
    'the floorboard diagnosis is not reassigned to the later letter-retrieval event');
  assert.deepEqual(f.schedules[2].envelope.CURRENT.startingState, f.project.plan.shots[0].continuity.end);
  assert.equal(f.project.ai.productionEventRepairs, undefined);
  assert.equal(f.project.ai.semanticCheckpoints[0].passed, false, 'the original critic rejection remains in history');
  assert.equal(f.project.story.script, f.storyProject.story.script);
});
