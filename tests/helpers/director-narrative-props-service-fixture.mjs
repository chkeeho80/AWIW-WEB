import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createDirectorService } from '../../backend/director.mjs';
import { unpackDirectorNarrativePlanFacts } from '../../backend/director-narrative-plan.mjs';
import { unpackDirectorPlanSemanticReviewFacts } from '../../backend/director-plan-semantic-review.mjs';
import { directorTimelineScheduleFixture, directorTimelineFixture, directorFirstPictureFixture, directorTimelineFixtureStage } from './director-timeline-fixture.mjs';
import { directorStoryCoverageFixture } from './director-story-coverage-fixture.mjs';
import { directorSourceInterpretationFixture } from './director-continuity-fixture.mjs';
import { directorFocusedProgressionRepairFixture } from './director-progression-review-evidence-fixture.mjs';
import { directorNativePropFixture, directorNativePropCoverageSchema } from './director-native-prop-fixture.mjs';

const copy = value => structuredClone(value);
export const actor = (id, name, appearance) => ({ id, name, appearance, referenceIds: [] });
export const prop = (id, description, location, { visibility = 'visible', ownerId = '', created = false, kind = 'movable-object', eventIndex = 0 } = {}) => ({
  id, description, initialState: { exists: !created, location, ownerId, visibility }, kind,
  origin: created ? 'physically-created-later-on-camera' : 'already-present-at-film-start', eventIndex,
});

export function narrativePropScenarios() {
  const person = actor('maker', 'Maker', 'A woman wearing a plain gray coat.');
  const fox = actor('fox', 'Fox', 'One red fox with a white tail tip.');
  return [
    { name: 'person-multiple-props', actors: [person], actions: ['The maker unlocks the drawer with the key and opens it.', 'The maker removes the sealed letter from the drawer and sets it on the desk.'],
      eventProps: [['key', 'drawer'], ['drawer', 'letter']],
      props: [prop('key', 'A brass key.', 'On the desk.'), prop('drawer', 'A hinged wooden desk drawer.', 'Attached to the desk.', { kind: 'articulated-fixture' }),
        prop('letter', 'A sealed cream letter.', 'Inside the closed drawer.', { visibility: 'hidden', eventIndex: 1 })],
      endProps: [{ key: { ownerId: 'maker', location: 'In the maker right hand.' } }, { letter: { location: 'On the desk.', visibility: 'visible' }, key: { ownerId: '', location: 'On the desk.' } }] },
    { name: 'animal-multiple-props', actors: [fox], actions: ['The fox nudges a fallen leaf away from a berry.', 'The fox picks up the exposed berry in its mouth.'],
      eventProps: [['leaf', 'berry'], ['berry']],
      props: [prop('leaf', 'One fallen brown leaf.', 'Over the berry.'), prop('berry', 'One small red berry.', 'Under the fallen leaf.', { visibility: 'hidden' })],
      endProps: [{ berry: { visibility: 'visible' }, leaf: { location: 'Beside the berry.' } }, { berry: { ownerId: 'fox', location: 'In the fox mouth.' } }] },
    { name: 'landscape-zero-props', actors: [], actions: ['The dawn light spreads across the quiet sea.', 'Soft waves shimmer beneath the rising sun.'],
      locations: [{ id: 'place', name: 'Coast', description: 'One empty coastal view with a distant sea horizon and a quiet beach in the foreground.', referenceIds: [] }],
      props: [], eventProps: [[], []], endProps: [{}, {}] },
    { name: 'existing-hidden-object', actors: [person], actions: ['The maker opens a wooden box to reveal the sealed letter already inside.', 'The maker lifts the letter out of the box.'],
      eventProps: [['box', 'letter'], ['letter']],
      props: [prop('box', 'A small hinged wooden box.', 'On the desk.', { kind: 'articulated-fixture' }), prop('letter', 'A sealed cream letter.', 'Inside the wooden box.', { visibility: 'hidden' })],
      endProps: [{ letter: { visibility: 'visible' } }, { letter: { ownerId: 'maker', location: 'In the maker right hand.' } }] },
    { name: 'physically-created-later-object', actors: [person], actions: ['The maker operates the printer to print a new postcard.', 'The maker lifts the newly printed postcard from the printer tray and places it on the desk.'],
      eventProps: [['printer', 'postcard'], ['printer', 'postcard']],
      props: [prop('printer', 'A small mechanical postcard printer.', 'On the desk.', { kind: 'articulated-fixture' }),
        prop('postcard', 'A newly printed picture postcard.', 'Not yet produced by the printer.', { created: true, visibility: 'hidden' })],
      endProps: [{ postcard: { exists: true, location: 'In the printer output tray.', visibility: 'visible' } },
        { postcard: { location: 'On the desk.' } }] },
  ];
}

function read(args) {
  return Object.assign({}, ...args.messages.filter(message => message.role === 'user').map(message => {
    const value = unpackDirectorNarrativePlanFacts(JSON.parse(message.content));
    const result = value.reviewScope ? unpackDirectorPlanSemanticReviewFacts(value) : value;
    if (result.sourceCueGroups && result.sourceCues) result.sourceCues = result.sourceCues.map(cue => {
      const group = result.sourceCueGroups.find(group => group.id === cue.group);
      return { ...cue, ...(group ? { eventId: group.eventId, locationId: group.locationId,
        startOffset: cue.span[0], endOffset: cue.span[1] } : {}) };
    });
    return result;
  }));
}

// Real service and isolated SQLite, with intentionally authored transport
// replies. These tests verify registry propagation, never model/pixel quality.
export async function narrativePropsServiceFixture(t, scenario, { humanScript = false, coverageOutput, extractionOutput, semanticOutput } = {}) {
  scenario = copy(scenario);
  const propIds = {};
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'awiw-narrative-props-'));
  const narrative = { title: scenario.name, synopsis: 'The two source developments form one short film.', bible: 'Retain the exact supplied participants and physical objects.',
    script: scenario.actions.join('\n\n'), endingPrompt: scenario.actions.at(-1), characters: copy(scenario.actors),
    locations: scenario.locations || [{ id: 'place', name: 'Place', description: 'One physical room with a desk, an entrance on the left and a window on the right.', referenceIds: [] }] };
  const calls = [], schedules = [], checkpoints = [];
  const placement = id => ({ id, position: 'Beside the desk.', facing: 'Toward the desk.', travel: 'Stationary.', pose: 'Ready to perform the current action.' });
  const events = context => context.events || context.currentSetEvents || [];
  const causalValue = context => ({ causalProps: scenario.props.map(item => ({ id: item.id, description: item.description, kind: item.kind, origin: item.origin,
    sourceEvidence: { eventId: events(context)[item.eventIndex]?.id || events(context)[0]?.id, field: 'description' } })) });
  const bindFixtureIds = context => {
    if (Object.keys(propIds).length || !scenario.props.length) return;
    assert.ok(context.newIdentityIds.length >= scenario.props.length, 'fixture objects require distinct supplied native transport slots');
    for (const [index, item] of scenario.props.entries()) propIds[item.id] = context.newIdentityIds[index];
    scenario.props = scenario.props.map(item => ({ ...item, id: propIds[item.id] }));
    if (scenario.eventProps) scenario.eventProps = scenario.eventProps.map(ids => ids.map(id => propIds[id]));
    scenario.endProps = scenario.endProps.map(state => Object.fromEntries(Object.entries(state).map(([id, value]) => [propIds[id], value])));
  };
  const identityValue = (schema, context, raw, coverage = false) => directorNativePropFixture(schema, raw.causalProps.map(({ id, description, ...item }) => {
    const retained = [...(context.proposedRegistry || []), ...context.previouslyBuiltProps].some(prop => prop.id === id);
    assert.ok(retained || context.newIdentityIds.includes(id), 'the authored fixture selects an exact retained identity or permitted new slot');
    return { ...item, id, description,
      ...(coverage ? { usedByEventIds: events(context).filter(event => {
        const index = scenario.actions.indexOf(event.description);
        return (scenario.eventProps?.[index] || scenario.props.map(prop => prop.id)).includes(id);
      }).map(event => event.id) } : {}) };
  }));
  const runtime = {
    async status() { return { ready: true, selectedModelIds: ['writer'], runtime: { installed: true },
      models: [{ id: 'writer', name: 'Mock writer', installed: true, context: 16384, provider: 'managed' }] }; },
    async generate(args) {
      const envelope = read(args), context = envelope.completeContext || envelope, current = envelope.CURRENT;
      const schema = args.schema.properties || {};
      const call = { envelope: copy(envelope), messages: copy(args.messages), schema: copy(args.schema),
        maxTokens: args.maxTokens, reasoningTokens: args.reasoningTokens, samplingProfile: args.samplingProfile };
      calls.push(call);
      const sourceInterpretation = directorSourceInterpretationFixture(args);
      if (sourceInterpretation) return sourceInterpretation;
      const storyCoverage = directorStoryCoverageFixture(args);
      if (storyCoverage) return storyCoverage;
      if (schema.characters) return copy(narrative);
      if (schema.entries?.type === 'object' && context.requestedEventIds) return directorFocusedProgressionRepairFixture(context);
      if (schema.entries && !schema.sequence) return { ...(schema.speechOwnership ? { speechOwnership: {} } : {}), entries: context.requestedEntries.map(slot => {
        const index = context.slots.findIndex(candidate => candidate.eventId === slot.eventId);
        return { eventId: slot.eventId, incoming: index ? scenario.actions[index - 1] : 'The subjects and objects are ready before the first action.',
          development: scenario.actions[index], result: scenario.actions[index], characterIds: scenario.actors.map(a => a.id),
          locationId: scenario.eventLocationIds?.[index] || 'place', newDialogue: [] };
      }) };
      if (schema.sequence) {
        const judgment = () => ({ verdict: 'coherent', reason: 'The authored source developments preserve the chosen chronological fixture.', revisionInstructions: '' });
        return { sequence: judgment(), sequenceTrace: { sourceProgression: narrative.synopsis,
          proposedProgression: 'The explicit fixture retains its ordered authored developments.', endingComparison: narrative.endingPrompt },
          deliveries: context.performedDeliveries.map(row => ({ deliveryRef: row.deliveryRef,
            evidence: 'The transport fixture compares this complete performed line with its original source moment.', comparison: judgment(),
            editPlan: { operation: row.origin === 'source-occurrence' ? 'retain-source' : 'keep' } })),
          entries: context.proposedProgression.map((entry, index) => ({ eventId: entry.eventId,
          trace: { opening: entry.incoming, change: entry.development, closing: entry.result, nextOpening: context.proposedProgression[index + 1]?.incoming || 'The film ends.' },
          participantIds: scenario.actors.map(a => a.id), progression: judgment(), casting: judgment() })), speech: {}, summary: 'The fixture retains its two developments.' };
      }
      if (schema.events) {
        const slot = context.currentSlot, index = slot.position - 1;
        const event = { id: slot.beatId, title: 'Development ' + (index + 1), description: scenario.actions[index],
          cause: index ? scenario.actions[index - 1] : 'The source establishes the opening state.', result: scenario.actions[index],
          characterIds: scenario.actors.map(a => a.id), locationId: scenario.eventLocationIds?.[index] || 'place', dialogue: [], dialogueDelivery: {} };
        return { events: [Object.fromEntries(Object.entries(event).filter(([key]) => Object.hasOwn(schema.events.items.properties, key)))] };
      }
      if (schema.causalProps && directorNativePropCoverageSchema(args.schema)) {
        const defaultValue = identityValue(args.schema, context, causalValue(context), true);
        return coverageOutput ? coverageOutput({ args, context, scenario, propIds, calls, defaultValue }) : defaultValue;
      }
      if (schema.causalProps) {
        bindFixtureIds(context);
        const defaultValue = identityValue(args.schema, context, causalValue(context));
        return extractionOutput ? extractionOutput({ args, context, scenario, propIds, defaultValue, calls }) : defaultValue;
      }
      if (schema.propStates) return { ...(schema.registryChecks ? { registryChecks: context.props.map(item => ({ propId: item.id, verdict: 'independent', relatedPropIds: [],
        evidence: 'The source identifies this physical unit separately.', correction: '' })) } : {}),
        propStates: context.props.map(item => { const original = scenario.props.find(prop => prop.id === item.id);
          return { propId: item.id, custody: original.initialState.ownerId ? 'held' : 'unheld', holderId: original.initialState.ownerId,
            location: original.initialState.location, visibility: original.initialState.visibility, eventId: item.eventId,
            evidence: 'The exact complete source chronology establishes this state before the first film action.' }; }) };
      if (schema.layoutSourceId) return { layoutSourceId: context.task.locationId,
        axis: { fromLandmarkId: 'set_left', toLandmarkId: 'set_right', filmingSide: 'near' },
        openingStill: scenario.actors.length ? 'The exact source subjects are ready beside the desk before the first allocated action.' : 'The empty quiet sea glows in the first dawn light before the waves shimmer.',
        initialActors: Object.fromEntries(scenario.actors.map(a => [a.id, { presence: 'in-scene', ...Object.fromEntries(Object.entries(placement(a.id)).filter(([key]) => key !== 'id')),
          sourceCueId: context.sourceCues.find(cue => cue.locationId === context.task.locationId)?.id || context.sourceCues[0].id }])),
        ...(schema.props ? { props: scenario.props.map(({ id, description, initialState }) => ({ id, description, initialState: copy(initialState) })) } : {}) };
      if (schema.cues) return { cues: Object.fromEntries(Object.keys(schema.cues.properties).map(key => [key,
        { role: 'performed-event', evidence: 'The fixture supplies this complete performed source development.' }])) };
      if (schema.dialogueWindows || directorTimelineFixtureStage(args) === 'physics') {
        const index = context.currentSlot.position - 1;
        if (schema.dialogueWindows) schedules.push(call);
        const incoming = current.startingState || { actors: scenario.actors.map(a => placement(a.id)), props: scenario.props.map(item => ({ id: item.id, ...copy(item.initialState) })) };
        const finalProps = incoming.props.map(item => ({ ...item, ...copy(scenario.endProps[index]?.[item.id] || {}) }));
        return directorTimelineScheduleFixture(args, { openingActors: incoming.actors, endActors: incoming.actors,
          openingProps: incoming.props, endProps: finalProps, connection: current.inheritedStart ? 'continue' : 'cut' });
      }
      if (schema.windows) return directorTimelineFixture(args);
      if (schema.firstPicture) return directorFirstPictureFixture(args);
      if (schema.passed) {
        checkpoints.push(call);
        return semanticOutput ? semanticOutput({ args, context: envelope, calls, scenario }) : { passed: true, summary: 'The authored mock accepts only this exact textual fixture, never pixels.', issues: [] };
      }
      throw new Error('Unexpected narrative prop service schema: ' + Object.keys(schema).join(','));
    },
  };
  const service = await createDirectorService({ dataDir, runtime, execution: { async durationLimits() { return { minSeconds: 4, maxSeconds: 15, maxShots: 96, connectionModes: ['cut', 'continue'] }; } } });
  t.after(async () => { await service.close(); assert.ok(path.resolve(dataDir).startsWith(path.resolve(os.tmpdir()) + path.sep)); await rm(dataDir, { recursive: true, force: true }); });
  const created = await service.create({ name: scenario.name, targetSeconds: 20, environmentId: 'engine', recipeId: 'minimax-h3-ref2va',
    ...(humanScript ? { script: narrative.script } : {}), videoSettings: { steps: 4, width: 640, height: 960, fps: 24, generateAudio: false } });
  const settled = async () => { for (let i = 0; i < 600; i++) { const project = await service.read(created.id);
    if (!['queued', 'running'].includes(project.ai?.status)) return project; await delay(5); } throw new Error('Narrative prop service did not settle.'); };
  await service.story(created.id, { revision: created.revision }); const storyProject = await settled();
  assert.equal(storyProject.ai.status, 'complete', storyProject.ai.error);
  await service.plan(created.id, { revision: storyProject.revision }); const project = await settled();
  return { project, storyProject, scenario, propIds, narrative, calls, schedules, checkpoints, service, settled };
}
