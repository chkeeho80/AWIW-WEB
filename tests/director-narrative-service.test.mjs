import test from 'node:test';
import { directorSemanticComparisonRuntimeFixture } from './helpers/director-semantic-comparison-evidence-fixture.mjs';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import sharp from 'sharp';
import { createDirectorService } from '../backend/director.mjs';
import { unpackDirectorNarrativePlanFacts, directorNarrativePlanningRanges } from '../backend/director-narrative-plan.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';
import { directorTimelineFixture, directorTimelineScheduleFixture, directorFirstPictureFixture, readDirectorTimelineRequest, directorTimelineFixtureStage, directorTimelineFixtureWindows } from './helpers/director-timeline-fixture.mjs';
import { directorPlanSemanticReviewFingerprint, directorPlanSemanticReviewCurrent, unpackDirectorPlanSemanticReviewFacts } from '../backend/director-plan-semantic-review.mjs';
import { directorProductionSourceCurrent, directorReviewedProductionAuthority } from '../backend/director-production-source.mjs';
import { directorPlanFingerprint } from '../backend/director-review.mjs';
import { directorStoryCoverageFixture } from './helpers/director-story-coverage-fixture.mjs';
import { directorSourceInterpretationFixture } from './helpers/director-continuity-fixture.mjs';
import { directorNativePropFixture, directorNativePropCoverageSchema } from './helpers/director-native-prop-fixture.mjs';
import { directorProgressionSpeechTemporalFixture, directorProgressionSpeechTemporalEvidenceFixture,
  directorFocusedProgressionRepairFixture } from './helpers/director-progression-review-evidence-fixture.mjs';

const copy = value => structuredClone(value);
function readFacts(value) {
  const source = unpackDirectorNarrativePlanFacts(value), shared = source.sharedFacts || {};
  const decode = item => Array.isArray(item) ? item.map(decode) : item && typeof item === 'object'
    ? Object.keys(item).length === 1 && typeof item.factRef === 'string' ? decode(shared[item.factRef])
      : Object.fromEntries(Object.entries(item).filter(([key]) => key !== 'sharedFacts').map(([key, child]) => [key, decode(child)])) : item;
  const decoded = source.reviewScope || source.expandedProductionPlan || source.confirmedStory ? unpackDirectorPlanSemanticReviewFacts(source) : decode(source);
  if (decoded.sourceCueGroups && decoded.sourceCues) decoded.sourceCues = decoded.sourceCues.map(cue => {
    const group = decoded.sourceCueGroups.find(group => group.id === cue.group);
    return { ...cue, startOffset: cue.span[0], endOffset: cue.span[1],
      shotId: group.shotId, eventId: group.eventId, locationId: group.locationId };
  });
  return decoded;
}
const deferred = () => { let resolve; const promise = new Promise(yes => { resolve = yes; }); return { promise, resolve }; };
async function fixtureGate(promise) {
  let timer;
  try { return await Promise.race([promise, new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('The controlled narrative fixture did not reach its expected stage.')), 5000);
  })]); } finally { clearTimeout(timer); }
}
function semanticReviewKind(args) {
  if (!args.schema.properties?.passed) return undefined;
  const input = Object.assign({}, ...args.messages.filter(message => message.role === 'user')
    .map(message => readFacts(JSON.parse(message.content))));
  return input.reviewScope.kind;
}
const actions = ['Mara walks from the door to the table.', 'Mara picks up the red token from the table.',
  'Mara carries the token into the room center.', 'Mara carries the token to the shelf.',
  'Mara puts the token onto the shelf.', 'Mara steps back from the shelf with empty hands.'];
const narrative = { title: 'Move the token', synopsis: 'Mara moves a red token from a table to a shelf.',
  bible: 'One recurring woman in a red coat, one red token and one room. Keep all three consistent.',
  script: actions.join(' '), endingPrompt: 'Mara stands back with empty hands; the red token rests on the shelf.',
  characters: [{ id: 'mara', name: 'Mara', appearance: 'One woman in a red coat.', referenceIds: ['portrait'] }],
  locations: [{ id: 'room', name: 'Room', description: 'One room with a doorway, table and shelf joined by an open path.', referenceIds: ['portrait'] }] };
const observation = { description: 'A woman in a red coat stands in a room.', subjects: ['One woman in a red coat.'],
  setting: 'A room with a table and shelf.', style: 'Realistic portrait.', uncertainties: ['The room beyond the crop is unknown.'] };
async function until(service, id, predicate = project => !['queued', 'running'].includes(project.ai?.status)) {
  for (let count = 0; count < 300; count++) { const project = await service.read(id); if (predicate(project)) return project; await delay(5); }
  throw new Error('Narrative service fixture did not finish.');
}
function plannerRuntime({ storyboardGate, malformedShot = -1, dialogueEvents = {}, narrativeDraft = narrative, eventActions = actions, eventResults = {}, eventCast = {}, screenplay, initialCastModes = {} } = {}) {
  const calls = [];
  let tokenId;
  const writtenNarrative = copy(narrativeDraft);
  if (Object.keys(dialogueEvents).length || eventActions !== actions) writtenNarrative.script = eventActions.map((action, index) => action + (dialogueEvents[index] || [])
    .map(line => '\n' + (writtenNarrative.characters.find(actor => actor.id === line.characterId)?.name || 'NARRATOR').toUpperCase()
      + '\n' + (line.delivery ? '(' + line.delivery + ')\n' : '') + line.text).join('')).join('\n\n');
  if (screenplay !== undefined) writtenNarrative.script = screenplay;
  return { calls, get propId() { return tokenId; },
    async status() { return { ready: true, selectedModelIds: ['writer'], runtime: { installed: true }, models: [
      { id: 'writer', name: 'Writer', installed: true, context: 16384, provider: 'managed' },
      { id: 'analyst', name: 'Analyst', installed: true, context: 8192, provider: 'managed', vision: { installed: true } },
    ] }; },
    async generate(args) {
      const schema = args.schema.properties || {}; calls.push(copy({ ...args, signal: undefined })); let value;
      const sourceInterpretation = directorSourceInterpretationFixture(args);
      const storyCoverage = directorStoryCoverageFixture(args);
      if (sourceInterpretation) value = sourceInterpretation;
      else if (storyCoverage) value = storyCoverage;
      else if (schema.passed) value = { passed: true, summary: 'Explicit mocked current textual scope; no pixel approval.', issues: [] };
      else if (schema.subjects) { assert.equal(args.modelId, 'analyst'); value = copy(observation); }
      else {
        const envelope = Object.assign({}, ...args.messages.filter(message => message.role === 'user')
          .map(message => readFacts(JSON.parse(message.content))));
        const request = { ...(envelope.completeContext || envelope), ...(envelope.CURRENT || {}) };
        assert.equal(args.modelId, 'writer');
        if (schema.sequence) {
          assert.equal(request.originalStory.script, writtenNarrative.script,
            'The whole progression reviewer owns the complete original story comparison.');
          const judgment = () => ({ verdict: 'coherent', reason: 'This fixture explicitly compares the supplied narrative meaning; it does not approve video pixels.', revisionInstructions: '' });
          value = { sequence: judgment(), sequenceTrace: { sourceProgression: writtenNarrative.synopsis,
            proposedProgression: 'The explicit fixture retains the ordered authored transfer steps.', endingComparison: writtenNarrative.endingPrompt },
            deliveries: request.performedDeliveries.map(row => ({ deliveryRef: row.deliveryRef,
              evidence: 'Explicit transport fixture compares this complete delivered line at its assigned source moment.', comparison: judgment(),
              editPlan: { operation: row.origin === 'source-occurrence' ? 'retain-source' : 'keep' } })),
            entries: request.proposedProgression.map((entry, index) => ({ eventId: entry.eventId,
            trace: { opening: entry.incoming, change: entry.development, closing: entry.result,
              nextOpening: request.proposedProgression[index + 1]?.incoming || 'The fixture ends.' },
            participantIds: copy(entry.characterIds), progression: judgment(), casting: judgment() })),
            speech: Object.fromEntries(request.speechComparisons.map(line => ({ sourceIndex: line.sourceIndex,
        temporalEvidence: directorProgressionSpeechTemporalEvidenceFixture(request, line.sourceIndex),
              temporalTrace: directorProgressionSpeechTemporalFixture(request, line.sourceIndex),
              usage: line.proposedAssignment ? 'spoken' : 'context', speakerId: line.proposedAssignment?.characterId ?? null,
              eventId: line.proposedAssignment?.eventId ?? null, comparison: judgment() })).map(row => [String(row.sourceIndex), row])),
            summary: 'The mocked progression distributes these exact developments before detail writing.' };
        } else if (schema.entries) {
          const used = [], speechOwnership = Object.fromEntries(request.sourceSpeech.map(line => [String(line.sourceIndex),
            { usage: 'context', eventId: null, characterId: null }])), newDialogueByEvent = new Map();
          for (const [index, slot] of request.slots.entries()) {
            const newDialogue = [];
            for (const line of dialogueEvents[index] || []) {
              const source = request.sourceSpeech.find(source => !used.includes(source.sourceIndex) && source.text === line.text
                && (source.characterId === null || source.characterId === line.characterId));
              if (source) {
                speechOwnership[String(source.sourceIndex)] = { usage: 'spoken', eventId: slot.eventId, characterId: line.characterId };
                used.push(source.sourceIndex);
              } else newDialogue.push(copy(line));
            }
            newDialogueByEvent.set(slot.eventId, newDialogue);
          }
          const progressionRow = slot => {
            const index = request.slots.findIndex(candidate => candidate.eventId === slot.eventId);
            return { eventId: slot.eventId,
              incoming: index ? 'Transfer step ' + index + ' has been completed.' : 'The token lies on the table.',
              development: eventActions[index], result: index === 5 ? writtenNarrative.endingPrompt : 'Transfer step ' + (index + 1) + ' is complete.',
              characterIds: eventCast[index] || ['mara'], locationId: 'room', newDialogue: newDialogueByEvent.get(slot.eventId) };
          };
          if (request.requestedEventIds) {
            value = directorFocusedProgressionRepairFixture(request);
            for (const id of request.requestedEventIds) {
              const { eventId, newDialogue, ...fields } = progressionRow(request.slots.find(slot => slot.eventId === id));
              Object.assign(value.entries[id], fields);
            }
          } else value = { ...(schema.speechOwnership ? { speechOwnership } : {}), entries: request.requestedEntries.map(progressionRow) };
        } else if (schema.cues) {
          const source = envelope.currentAuthority || envelope;
          // This lifecycle transport fixture does not judge source semantics
          // or supply native-video approval.
          value = { cues: Object.fromEntries(source.sourceCues.filter(cue => !source.requestedCueIndices
            || source.requestedCueIndices.includes(cue.index)).map(cue => [String(cue.index), {
            role: 'performed-event',
            evidence: 'The lifecycle fixture supplies this complete source event.',
          }])) };
        } else if (schema.characters) {
          assert.equal(request.authority.idea, ''); assert.equal(request.authority.suppliedScript, '');
          assert.equal(request.authority.references[0].id, 'portrait');
          assert.equal(request.authority.references[0].observed.description, observation.description);
          value = copy(writtenNarrative);
        } else if (schema.events) {
          if (storyboardGate) { storyboardGate.entered.resolve(); await fixtureGate(storyboardGate.release.promise); args.signal.throwIfAborted(); }
          assert.equal(request.authority.referenceAnalysis[0].description, observation.description);
          const slot = request.currentSlot, index = slot.position - 1;
          assert.equal(request.currentProductionEntry.eventId, slot.beatId);
          assert.equal(request.currentProductionEntry.shotId, slot.id);
          assert.equal(request.currentProductionEntry.development, eventActions[index]);
          assert.deepEqual(request.currentProductionEntry.dialogue, dialogueEvents[index] || []);
          assert.equal(schema.events.minItems, 1); assert.equal(schema.events.maxItems, 1);
          assert.deepEqual(schema.events.items.properties.id.enum, [slot.beatId]);
          if (request.eventTaskProjection.scope === 'assigned-production-event') {
            assert.equal(request.confirmedNarrative, undefined); assert.equal(request.currentScreenplayRange, undefined);
            assert.equal(request.filmProgression, undefined); assert.equal(request.previousEvents, undefined);
            assert.equal(request.allocation, undefined);
            assert.deepEqual(request.eventTaskProjection.wholeSourceReviewOwners, ['film-progression-review', 'global-plan-semantic-review']);
            assert.equal(request.eventTaskProjection.semanticApproval, false);
            assert.deepEqual(request.materialIdentities.characters.map(actor => [actor.id, actor.appearance]),
              writtenNarrative.characters.map(actor => [actor.id, actor.appearance]));
            if (index) {
              assert.equal(request.previousProductionEvent.id, slot.beatId.replace(/\d+$/u, String(index).padStart(3, '0')));
              assert.equal(request.previousProductionEvent.result, eventResults[index - 1] || 'Mara has completed transfer step ' + index + '.');
              assert.equal(request.previousProductionEvent.description, eventActions[index - 1]);
              assert.deepEqual(request.previousProductionEvent.dialogue, dialogueEvents[index - 1] || []);
            } else assert.equal(request.previousProductionEvent, undefined);
            if (index < eventActions.length - 1) assert.equal(request.nextIncoming.incoming, 'Transfer step ' + (index + 1) + ' has been completed.');
            else assert.equal(request.nextIncoming, undefined);
          } else {
            assert.equal(request.eventTaskProjection.scope, 'complete-authored-production-context');
            assert.equal(request.confirmedNarrative.script, writtenNarrative.script);
            assert.deepEqual(request.filmProgression.entries.map(entry => entry.development), eventActions);
            assert.deepEqual(request.currentScreenplayRange, directorNarrativePlanningRanges(writtenNarrative.script, request.allocation)[index]);
            assert.equal(request.previousEvents.length, index);
            for (let prior = 0; prior < index; prior++) {
              assert.equal(request.previousEvents[prior].description, eventActions[prior]);
              assert.deepEqual(request.previousEvents[prior].dialogue, dialogueEvents[prior] || []);
            }
          }
          value = { events: [{ id: slot.beatId, title: 'Event ' + (index + 1),
            description: eventActions[index], cause: index ? 'The preceding transfer step is complete.' : 'The token lies on the table.',
            result: eventResults[index] || (index === 5 ? writtenNarrative.endingPrompt : 'Mara has completed transfer step ' + (index + 1) + '.'), characterIds: eventCast[index] || ['mara'], locationId: 'room', dialogue: copy(dialogueEvents[index] || []),
            dialogueDelivery: Object.fromEntries((dialogueEvents[index] || []).map((line, index) => [String(index), line.delivery])) }] };
          value.events = value.events.map(event => Object.fromEntries(Object.entries(event)
            .filter(([key]) => Object.hasOwn(schema.events.items.properties, key))));
        } else if (schema.causalProps) {
          assert.equal(request.originalStory.script, writtenNarrative.script);
          const covered = directorNativePropCoverageSchema(args.schema);
          tokenId = covered ? request.proposedRegistry[0].id : request.newIdentityIds[0];
          value = directorNativePropFixture(args.schema, [{ id: tokenId, description: 'One small red token.',
            ...(covered ? { usedByEventIds: request.events.map(event => event.id) } : {}), kind: 'movable-object',
            origin: 'already-present-at-film-start', sourceEvidence: { eventId: request.events[0].id, field: 'description' } }]);
        } else if (schema.propStates) {
          value = { propStates: request.props.map(prop => ({ propId: prop.id, custody: 'unheld', holderId: '',
            location: 'On the table.', visibility: 'visible', eventId: request.filmStartEventId,
            evidence: 'The token rests on the table before the first source action.' })) };
        } else if (schema.layoutSourceId) {
          assert.equal(request.confirmedNarrative.script, writtenNarrative.script);
          value = { layoutSourceId: request.task.locationId, axis: { fromLandmarkId: 'set_left', toLandmarkId: 'set_right', filmingSide: 'near' },
            openingStill: 'Mara stands at the room door with empty hands facing the shelf; the small red token rests on the table.',
            initialActors: Object.fromEntries(writtenNarrative.characters.map(actor => {
              const cue = request.sourceCues.find(cue => actor.id === 'mara'
                ? cue.startOffset >= request.openingSource.range.startOffset && cue.endOffset <= request.openingSource.range.endOffset
                  && (cue.text.includes(eventActions[0].split('\n')[0]) || eventActions[0].startsWith(cue.text.trim()))
                : cue.text.includes(eventActions[1]) || eventActions[1].startsWith(cue.text.trim()));
              assert.ok(cue, 'World preparation selects the exact current source directly, without a separate mode proposal.');
              const absent = initialCastModes[actor.id] === 'opening-entry' || actor.id !== 'mara';
              return [actor.id, { ...(absent ? { presence: 'not-yet-entered', position: '', facing: '', travel: '', pose: '' }
                : { presence: 'in-scene', position: 'At the door.', facing: 'Toward the shelf.', travel: 'Stopped.', pose: 'Standing with empty hands.' }), sourceCueId: cue.id }];
            })),
            ...(!schema.props ? {} : { props: [{ id: tokenId, description: 'One small red token.', initialState: { exists: true, location: 'On the table.', ownerId: '', visibility: 'visible' } }] }) };
        } else if (schema.firstPicture && !schema.windows) {
          value = directorFirstPictureFixture(args);
        } else if (directorTimelineFixtureStage(args) === 'performance') {
          value = directorTimelineScheduleFixture(args);
          // Preserve this fixture's explicitly authored source/speech timing;
          // the subsequent physics stage may not rewrite these selectors.
          if (schema.sourceWindows) value.sourceWindows = Object.fromEntries(Object.entries(schema.sourceWindows.properties)
            .map(([key, cue], index) => [key, cue.enum.includes(Math.min(index, 3)) ? Math.min(index, 3) : cue.enum[0]]));
          value.dialogueWindows = Object.fromEntries(Object.keys(schema.dialogueWindows.properties).map(key => [key, 1]));
          if (request.sourceSequence) {
            let previousWindow = 0;
            for (const [position, item] of request.sourceSequence.entries()) {
              const field = item.kind === 'cue' ? 'sourceWindows' : 'dialogueWindows', allowed = schema[field].properties[item.index].enum;
              const preferred = Math.max(previousWindow, Math.min(position, 3));
              const window = allowed.includes(preferred) ? preferred : allowed.find(candidate => candidate >= previousWindow);
              assert.notEqual(window, undefined, 'The authored fixture must preserve the complete source sequence.');
              value[field][item.index] = window; previousWindow = window;
            }
          }
        } else if (directorTimelineFixtureStage(args) === 'physics' || schema.dialogueWindows) {
          const physics = directorTimelineFixtureStage(args) === 'physics';
          assert.ok(args.maxTokens >= 1024);
          assert.equal(request.confirmedNarrative, undefined);
          assert.equal(request.sourceAction, eventActions[request.currentSlot.position - 1]);
          assert.equal(request.previousPlannedShots, undefined);
          value = physics ? copy(envelope.boundPerformanceDraft.raw) : {
            ...(schema.sourceWindows ? { sourceWindows: Object.fromEntries(Object.entries(schema.sourceWindows.properties).map(([key, cue], index) => {
              const window = Math.min(index, 3);
              return [key, cue.enum.includes(window) ? window : cue.enum[0]];
            })) } : {}),
            dialogueWindows: Object.fromEntries(Object.keys(schema.dialogueWindows.properties).map(key => [key, 1])),
          };
          if (!physics && request.sourceSequence) {
            let previousWindow = 0;
            for (const [position, item] of request.sourceSequence.entries()) {
              const field = item.kind === 'cue' ? 'sourceWindows' : 'dialogueWindows';
              const key = String(item.index), allowed = schema[field].properties[key].enum;
              const preferred = Math.max(previousWindow, Math.min(position, 3));
              const assigned = allowed.includes(preferred) ? preferred : allowed.find(window => window >= previousWindow);
              assert.notEqual(assigned, undefined, 'fixture timing must obey the exact source sequence and the schema-owned terminal window');
              value[field][key] = assigned; previousWindow = assigned;
            }
          }
          const timing = value, index = request.currentSlot.position - 1, group = request.preparedSet;
          const start = request.inheritedStart ? request.startingState : { actors: [{ id: 'mara', position: 'At the door.', facing: 'Toward the shelf.', travel: 'Stopped.', pose: 'Standing with empty hands.' }],
            props: [{ id: tokenId, exists: true, location: 'On the table.', ownerId: '', visibility: 'visible' }] };
          const end = copy(start), held = index >= 1 && index <= 3;
          end.actors[0].position = ['At the table.', 'At the table.', 'At the room center.', 'At the shelf.', 'At the shelf.', 'Back from the shelf.'][index];
          end.actors[0].pose = held ? 'Holding the token in her right hand.' : 'Standing with empty hands.';
          end.props[0].ownerId = held ? 'mara' : ''; end.props[0].location = held ? 'In Mara right hand.' : index >= 4 ? 'On the shelf.' : 'On the table.';
          for (const id of request.actorIds) if (!end.actors.some(actor => actor.id === id))
            end.actors.push({ id, position: 'Beside the table.', facing: 'Toward Mara.', travel: 'Stopped.', pose: 'Standing with empty hands.' });
          const physicalReply = directorTimelineScheduleFixture(args, { openingActors: start.actors, endActors: end.actors,
            openingProps: start.props, endProps: end.props, connection: request.inheritedStart ? 'continue' : 'cut' });
          value = physics ? physicalReply : { ...physicalReply, ...timing };
          // Model transport follows the exact final timing map; the mocked
          // review remains separate and supplies no native-video evidence.
          for (const [id, cues] of Object.entries(request.sourceActorActivation || {})) {
            if (!cues.length) continue;
            const onset = Math.min(...cues.map(cue => timing.sourceWindows[cue]));
            const initial = request.openingActorStates?.[id] || value.openingPlacements?.[id], actor = end.actors.find(actor => actor.id === id);
            if (!initial) throw new Error('The physical fixture requires its authored or inherited opening actor state.');
            for (const [windowIndex, window] of directorTimelineFixtureWindows(value).entries()) {
              if (windowIndex < onset) window.actors[id] = { ...(!physics ? { performance: '' } : {}), ...copy(initial) };
              else if (initial.presence === 'not-yet-entered') window.actors[id] = {
                ...(!physics ? { performance: '' } : {}), presence: 'in-scene', ...Object.fromEntries(['position', 'facing', 'travel', 'pose'].map(field => [field, actor[field]])) };
            }
          }
          if (index === malformedShot) value.windows[3].propChanges[tokenId].ownerId = 'unknown_actor';
        } else if (directorTimelineFixtureStage(args) === 'direction') {
          const index = request.currentSlot.position - 1;
          assert.equal(request.confirmedNarrative, undefined); assert.equal(request.previousPlannedShots, undefined);
          assert.ok(args.maxTokens >= 1536); assert.equal(request.duration, 10);
          assert.equal(schema.sourceWindows, undefined, 'detail writing cannot change an accepted source schedule');
          assert.equal(schema.dialogueWindows, undefined, 'detail writing cannot change an accepted speech schedule');
          assert.deepEqual(Object.keys(request.fixedSchedule).sort(), ['connection', 'opening', 'windows']);
          assert.deepEqual(request.fixedSchedule.windows.map(window => [window.startSeconds, window.endSeconds]), [[0, 2], [2, 5], [5, 8], [8, 10]]);
          assert.deepEqual(request.dialogue.map(({ index, ...line }) => line), dialogueEvents[index] || []);
          assert.equal(schema.windows.items.properties.propChanges, undefined);
          assert.equal(schema.windows.items.properties.actors, undefined, 'the camera stage cannot author or replace actor performances');
          value = directorTimelineFixture(args, { sound: { ambience: 'Quiet room tone.', effects: 'Soft footsteps.', music: '' } });
        } else if (schema.continuity && !schema.camera) {
          const index = request.currentSlot.position - 1, group = request.preparedSet;
          assert.equal(request.confirmedNarrative, undefined); assert.equal(request.previousPlannedShots, undefined);
          assert.deepEqual(request.currentEvent.dialogue, dialogueEvents[index] || []);
          assert.equal(schema.dialogue, undefined, 'staging cannot author a second speech allocation');
          assert.equal(request.currentSlot.duration, 10);
          const start = request.openingActorsRequired ? { actors: [{ id: 'mara', position: 'At the door.', facing: 'Toward the shelf.', travel: 'Stopped.', pose: 'Standing with empty hands.' }],
            props: [{ id: tokenId, ...group.props[0].initialState }] } : request.startingState;
          const end = copy(start); end.actors[0].position = ['At the table.', 'At the table.', 'At the room center.', 'At the shelf.', 'At the shelf.', 'Back from the shelf.'][index];
          const held = index >= 1 && index <= 3; end.props[0].ownerId = held ? 'mara' : '';
          end.props[0].location = held ? 'In Mara right hand.' : index >= 4 ? 'On the shelf.' : 'On the table.';
          end.actors[0].pose = held ? 'Holding the token in her right hand.' : 'Standing with empty hands.';
          value = { connection: index ? 'continue' : 'cut', continuity: { groupId: group.id, openingActors: request.openingActorsRequired ? copy(start.actors) : [],
            endDelta: { actorChanges: copy(end.actors), removedActorIds: [], propChanges: copy(end.props) }, transitionReason: '' },
            sound: { ambience: 'Quiet room tone.', effects: 'Soft footsteps.', music: '' } };
          if (index === malformedShot) value.continuity.endDelta.propChanges[0].ownerId = 'unknown_actor';
        } else if (schema.camera && !schema.continuity) {
          const physical = request.physicalStage, index = request.currentSlot.position - 1;
          assert.equal(request.confirmedNarrative.script, writtenNarrative.script);
          assert.equal(request.previousPlannedShots, undefined);
          assert.deepEqual(request.currentEvent.dialogue, dialogueEvents[index] || []);
          assert.equal(request.currentSlot.duration, 10);
          assert.equal(schema.continuity, undefined, 'camera planning cannot rewrite accepted physical state');
          value = { camera: { shotSize: 'wide', angle: 'eye-level', movement: schema.camera.properties.movement.const || 'static', focusEntityId: 'mara',
            frameCast: { startIds: physical.continuity.start.actors.map(actor => actor.id), endIds: physical.continuity.end.actors.map(actor => actor.id) } } };
        } else throw new Error('Unexpected old critic or planner schema: ' + Object.keys(schema).join(', '));
      }
      validateLocalAiOutput(value, args.schema); return value;
    },
  };
}
function missingParticipantPlannerOptions() {
  const draft = copy(narrative);
  draft.characters.push({ id: 'erik', name: 'Erik', appearance: 'An older man wearing a gray coat.', referenceIds: [] });
  return { narrativeDraft: draft, eventActions: [actions[0],
    'A door opens and Erik enters the room, then stops facing Mara beside the table.',
    'Mara pauses beside the table while Erik speaks to her.', ...actions.slice(3)],
    dialogueEvents: { 2: [{ characterId: 'erik', text: 'The token is for you.', delivery: 'softly' }] },
    eventCast: Object.fromEntries([1, 2, 3, 4, 5].map(index => [index, ['mara', 'erik']])) };
}
function participantRepairControl(f) {
  const originalGenerate = f.runtime.generate.bind(f.runtime), control = { mode: 'recover', directions: [], gate: null };
  f.runtime.generate = async args => {
    const value = await originalGenerate(args);
    if (directorTimelineFixtureStage(args) !== 'physics') return value;
    const envelope = Object.assign({}, ...args.messages.filter(message => message.role === 'user')
      .map(message => readFacts(JSON.parse(message.content))));
    const request = { ...envelope.completeContext, ...envelope.CURRENT, correction: envelope.correction };
    control.directions.push(copy(request));
    if (request.currentSlot.position === 2 && request.correction && control.gate) {
      control.gate.arrived.resolve(); await fixtureGate(control.gate.release.promise);
    }
    if (request.currentSlot.position === 2 && control.mode === 'malformed') value.windows[3].propChanges[f.runtime.propId].ownerId = 'unknown_actor';
    else if (request.currentSlot.position === 2 && (control.mode === 'missing' || control.mode === 'recover' && !request.correction))
      delete value.windows[1].actors.erik;
    return value;
  };
  return control;
}
async function fixture(t, { plannerOptions = {}, productionOptions = {}, referenceDescription = 'Keep this red coat. 한글 소재도 보존.' } = {}) {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'awiw-narrative-service-'));
  const png = await sharp({ create: { width: 16, height: 20, channels: 3, background: '#884444' } }).png().toBuffer();
  const runtime = plannerRuntime(plannerOptions), timeline = []; let failShot = productionOptions.failShot || 0, blockedShot = productionOptions.blockedShot || 0;
  const heldMaterial = deferred(), materialEntered = deferred(); let currentReceipt;
  const videoWaiting = deferred(), runningSnapshots = [], stoppedExecutions = [], generationSignals = new Map(), videoPolls = new Map();
  const execution = {
    async durationLimits() { return { minSeconds: 4, maxSeconds: 15, maxShots: 96, connectionModes: ['cut', 'continue'] }; },
    async preflight(project) { timeline.push('preflight'); assert.equal(project.plan.shots.length, 6); },
    async previousEndpoint(project, { shotId }) {
      const index = project.plan.shots.findIndex(s => s.id === shotId), previous = project.execution.shots.find(s => s.id === project.plan.shots[index - 1].id);
      assert.equal(previous.status, 'complete'); assert.equal(previous.takes.at(-1).qualityReview.status, 'passed');
      timeline.push('endpoint' + index);
      return { sourceId: 'endpoint_' + index, previousShotId: previous.id, promptId: previous.takes.at(-1).promptId, sourceRevision: 'actual_revision_' + index };
    },
    async ensure(project, { throughShotId }) {
      assert.ok(project.plan.shots.find(s => s.id === throughShotId).sourceId);
      currentReceipt = { ...(project.execution || {}), ownerId: project.id, environmentId: project.environmentId, videoProjectId: 'owned_video',
        status: 'ready', shots: copy(project.execution?.shots || []) }; return copy(currentReceipt);
    },
    async generate(project, { shotIds, signal }) {
      signal.throwIfAborted(); const index = project.plan.shots.findIndex(s => s.id === shotIds[0]) + 1;
      timeline.push('video' + index);
      generationSignals.set(index, signal); videoPolls.set(index, 0);
      currentReceipt = { ...copy(project.execution), status: 'running', run: { status: 'running' }, activeIndex: index };
      currentReceipt.shots = currentReceipt.shots.filter(s => s.id !== shotIds[0]);
      currentReceipt.shots.push({ id: shotIds[0], status: 'running', takes: [{ promptId: 'take_' + index, status: 'running' }] });
      return copy(currentReceipt);
    },
    async snapshot(project) {
      const result = copy(project.execution);
      if (result.status === 'running') {
        const index = result.activeIndex, selected = result.shots.at(-1), poll = (videoPolls.get(index) || 0) + 1;
        videoPolls.set(index, poll);
        if (index === productionOptions.waitingVideoShot || poll <= (productionOptions.runningPolls || 0)) {
          timeline.push('poll' + index + '.' + poll); runningSnapshots.push(copy(result));
          if (index === productionOptions.waitingVideoShot) videoWaiting.resolve();
          return result;
        }
        timeline.push('qa' + index);
        result.status = result.run.status = index === failShot ? 'failed' : 'complete';
        selected.status = index === failShot ? 'needs-review' : 'complete'; selected.takes.at(-1).status = 'complete';
        selected.takes.at(-1).qualityReview = { status: index === failShot ? 'failed' : 'passed', scope: 'sampled-video-pixels',
          inspectionVersion: 2, sourceRevision: 'actual_revision_' + index, observedEnd: copy(project.plan.shots[index - 1].continuity.end) };
        if (index === failShot) selected.error = 'The actual generated take reset the actor pose.';
        currentReceipt = copy(result);
      }
      return result;
    },
    async stop(project) { stoppedExecutions.push(copy(project.execution)); currentReceipt = { ...copy(project.execution), status: 'stopped', run: { status: 'canceled' } }; return copy(currentReceipt); },
  };
  const production = { async start(project, { shotIds, sequential }, { signal, previousEndpoint, onUpdate }) {
    assert.equal(sequential, true); const index = project.plan.shots.findIndex(s => s.id === shotIds[0]) + 1;
    timeline.push('material' + index);
    if (index > 1) { assert.equal(previousEndpoint.sourceId, 'endpoint_' + (index - 1)); assert.equal(previousEndpoint.sourceRevision, 'actual_revision_' + (index - 1)); }
    else assert.equal(previousEndpoint, undefined);
    if (index === blockedShot) { materialEntered.resolve(); await fixtureGate(heldMaterial.promise); signal.throwIfAborted(); }
    const artifacts = [...(project.materials?.artifacts || []), { id: 'opening_' + index, kind: 'opening', shotId: shotIds[0], sourceId: 'opening_pixels_' + index,
      inspection: { status: 'passed', inspectionVersion: 2 } }];
    const plan = copy(project.plan); plan.shots[index - 1].sourceId = 'opening_pixels_' + index;
    const result = { materials: { sequential: true, artifacts }, plan };
    await onUpdate({ state: { status: 'complete', phase: 'complete', tasks: [{ id: 'material_' + index, status: 'complete' }] }, result }); return result;
  } };
  let service = await createDirectorService({ dataDir, runtime: directorSemanticComparisonRuntimeFixture(runtime), production, execution, pollMs: 25, readSourceImage: async (environmentId, sourceId) => {
    assert.equal(environmentId, 'engine'); assert.equal(sourceId, 'original_pixels'); return { buffer: png };
  } });
  t.after(async () => { heldMaterial.resolve(); plannerOptions.storyboardGate?.release.resolve(); await service.close(); assert.ok(path.resolve(dataDir).startsWith(path.resolve(os.tmpdir()) + path.sep)); await rm(dataDir, { recursive: true, force: true }); });
  const created = await service.create({ name: 'Reference-only film', targetSeconds: 60, environmentId: 'engine', recipeId: 'minimax-h3-ref2va',
    videoSettings: { steps: 4, width: 640, height: 960, fps: 24, generateAudio: true }, analysisModelId: 'analyst', references: [
      { id: 'portrait', sourceId: 'original_pixels', label: 'Original portrait', role: 'auto', description: referenceDescription },
    ] });
  return { get service() { return service; }, runtime, timeline, created, materialEntered, heldMaterial,
    videoWaiting, runningSnapshots, stoppedExecutions, generationSignals,
    async reopen() { await service.close(); service = await createDirectorService({ dataDir, runtime: directorSemanticComparisonRuntimeFixture(runtime), production, execution, pollMs: 25 }); return service; },
    failShot(index) { failShot = index; }, blockShot(index) { blockedShot = index; } };
}
async function storyAndPlan(f) {
  await f.service.story(f.created.id, { revision: f.created.revision });
  let project = await until(f.service, f.created.id); assert.equal(project.ai.status, 'complete', project.ai.error);
  await f.service.plan(project.id, { revision: project.revision }); project = await until(f.service, project.id);
  assert.equal(project.ai.status, 'complete', project.ai.error); return project;
}

for (const copiedAnswers of [1, 2]) test(`${copiedAnswers === 1 ? 'one copied original line receives one full retry' : 'two copied original lines exhaust the full retry'} without deleting source speech or replacing the saved film`, async t => {
  const originalLine = { characterId: 'mara', text: 'I can do this.', delivery: 'Quietly.' };
  const f = await fixture(t, { plannerOptions: { dialogueEvents: { 0: [originalLine] } } });
  const previous = await storyAndPlan(f), saved = copy({ story: previous.story, plan: previous.plan, review: previous.planSemanticReview });
  const offset = f.runtime.calls.length, generate = f.runtime.generate.bind(f.runtime), malformed = [];
  f.runtime.generate = async args => {
    const value = await generate(args);
    if (args.schema.properties?.entries && !args.schema.properties?.sequence && malformed.length < copiedAnswers) {
      value.entries[1].newDialogue.push(copy(originalLine));
      malformed.push(copy(value));
    }
    return value;
  };
  await f.service.plan(previous.id, { revision: previous.revision });
  const project = await until(f.service, previous.id), calls = f.runtime.calls.slice(offset);
  const mapCalls = calls.filter(call => call.schema.properties?.entries && !call.schema.properties?.sequence);
  assert.equal(mapCalls.length, 2, 'Malformed progression answers use the existing one-retry limit.');
  const repaired = project.ai.outputRepairs.filter(receipt => receipt.reason.includes('copies original sourceIndex'));
  assert.equal(repaired.length, copiedAnswers);
  assert.deepEqual(repaired.map(receipt => receipt.output), malformed, 'Keep complete malformed native answers as raw diagnostics.');
  assert.equal(project.story.script, previous.story.script);
  const retrySource = JSON.parse(mapCalls[1].messages.at(-1).content);
  assert.equal(retrySource.originalStory.script, previous.story.script);
  assert.equal(retrySource.sourceSpeech[0].text, originalLine.text);
  assert.match(retrySource.correction, /newDialogue.*copies original sourceIndex 0/);
  if (copiedAnswers === 1) {
    assert.equal(project.ai.status, 'complete', project.ai.error);
    const progression = project.story.storyboard.progressionPlan;
    assert.deepEqual(progression.entries.flatMap(entry => entry.dialogue.map(line => line.text)), [originalLine.text]);
    assert.ok(progression.entries.every(entry => entry.newDialogue.length === 0));
    assert.equal(progression.semanticApproval, false);
    assert.equal(directorPlanSemanticReviewCurrent(project), true, 'A fresh complete Plan still passes independent textual review after rewriting.');
  } else {
    assert.equal(project.ai.status, 'failed');
    assert.equal(project.ai.errorCode, 'director_film_progression_invalid');
    assert.deepEqual({ story: project.story, plan: project.plan, review: project.planSemanticReview }, saved);
    assert.equal(calls.filter(call => call.schema.properties?.sequence || directorTimelineFixtureStage(call) === 'physics').length, 0,
      'No invalid dialogue proposal advances to meaning review or timed directing.');
  }
  assert.deepEqual(f.timeline, []);
});

test('server timed-receipt cleanup preserves a bound structural origin while semantic approval remains stale and replanning uses assigned events', async t => {
  const f = await fixture(t), previous = await storyAndPlan(f), structural = copy(previous.plan.review),
    semantic = copy(previous.planSemanticReview), story = copy(previous.story);
  assert.equal(structural.planFingerprint, directorPlanFingerprint(previous.plan));
  assert.ok(previous.plan.shots.every(shot => shot.timelineProvenance));
  // A direct style change revokes the source-bound server timeline receipts
  // while leaving every saved shot's editable directing fact untouched.
  let project = await f.service.save(previous.id, { revision: previous.revision, style: 'A complete direct style instruction. 마지막 Ω.' });
  const withoutTimelineReceipts = plan => ({ ...copy(plan), shots: plan.shots.map(shot => {
    const value = copy(shot); delete value.timelineProvenance; return value;
  }) });
  const editable = withoutTimelineReceipts(previous.plan); editable.review.planFingerprint = directorPlanFingerprint(editable);
  assert.deepEqual(project.plan, editable);
  assert.deepEqual(project.plan.review, { ...structural, planFingerprint: directorPlanFingerprint(project.plan) });
  const draftStory = { ...story, status: 'draft' }; delete draftStory.confirmedAt;
  assert.deepEqual(project.story, draftStory, 'a direct style edit changes only the expected confirmation metadata in the saved story');
  assert.equal(project.planSemanticReview.status, 'stale');
  assert.deepEqual(project.planSemanticReview, { ...semantic, status: 'stale' }, 'cleanup creates no new meaning or pixel receipt');
  assert.equal(directorPlanSemanticReviewCurrent(project), false);
  const firstNewCall = f.runtime.calls.length;
  await f.service.plan(project.id, { revision: project.revision }); project = await until(f.service, project.id);
  assert.equal(project.ai.status, 'complete', project.ai.error);
  const calls = f.runtime.calls.slice(firstNewCall).filter(call => call.schema.properties?.events);
  assert.equal(calls.length, 6);
  for (const call of calls) {
    const input = Object.assign({}, ...call.messages.filter(message => message.role === 'user').map(message => readFacts(JSON.parse(message.content))));
    assert.equal(input.eventTaskProjection.scope, 'assigned-production-event');
    assert.equal(input.authoredPlanDirections, undefined); assert.equal(input.confirmedNarrative, undefined);
    assert.equal(input.filmProgression, undefined); assert.equal(input.currentScreenplayRange, undefined);
    assert.equal(input.authority.style, 'A complete direct style instruction. 마지막 Ω.');
    assert.equal(input.eventTaskProjection.semanticApproval, false); assert.equal(input.eventTaskProjection.pixelApproval, false);
  }
  assert.deepEqual(f.timeline, [], 'replanning invokes no image or video generation');
});

test('real manual camera and timed action edits stay unbound full authority after persistence and planning admission', async t => {
  for (const field of ['camera', 'timed-action']) await t.test(field, async t => {
    const f = await fixture(t), previous = await storyAndPlan(f), plan = copy(previous.plan),
      human = field === 'camera' ? ' Exact human camera instruction. 마지막 Ω.' : ' Exact human timed action. 마지막 Ω.';
    if (field === 'camera') plan.shots[0].timeline.segments[0].camera.direction += human;
    else plan.shots[0].timeline.segments[0].actors.mara.action += human;
    let project = await f.service.save(previous.id, { revision: previous.revision, plan });
    assert.equal(project.plan.shots[0].timelineProvenance, undefined);
    assert.equal(project.plan.review, undefined, 'a real manual plan edit removes the structural receipt; cleanup must not recreate it');
    assert.equal(project.planSemanticReview.status, 'stale');
    const saved = copy(project.plan), gate = { entered: deferred(), release: deferred() }, generate = f.runtime.generate.bind(f.runtime);
    let packet;
    t.after(() => gate.release.resolve());
    f.runtime.generate = async args => {
      if (args.schema.properties?.events && !packet) {
        packet = Object.assign({}, ...args.messages.filter(message => message.role === 'user').map(message => readFacts(JSON.parse(message.content))));
        gate.entered.resolve(); await fixtureGate(gate.release.promise); args.signal.throwIfAborted();
      }
      return generate(args);
    };
    await f.service.plan(project.id, { revision: project.revision }); await fixtureGate(gate.entered.promise);
    assert.equal(packet.eventTaskProjection.scope, 'complete-authored-production-context');
    assert.deepEqual(packet.authoredPlanDirections.shots, [saved.shots[0]]);
    assert.ok(JSON.stringify(packet.authoredPlanDirections.shots[0]).includes(human));
    const active = await f.service.read(project.id);
    assert.deepEqual(active.plan, saved, 'admission cannot rebind an already unbound manual plan');
    assert.equal(active.planSemanticReview.status, 'stale');
    f.service.cancelAi(project.id); gate.release.resolve(); project = await until(f.service, project.id);
    assert.equal(project.ai.status, 'canceled'); assert.deepEqual(project.plan, saved);
    assert.deepEqual(f.timeline, []);
  });
});

test('a short whole-story outline expands into six new timed events while original story, human references and current approved Plan survive preparation and reopen', async t => {
  const outline = 'Mara moves the token to a safe place, then steps away satisfied.';
  const f = await fixture(t, { plannerOptions: { narrativeDraft: { ...copy(narrative), script: outline } } });
  let project = await storyAndPlan(f);
  assert.equal(project.story.script, outline); assert.equal(project.plan.script, outline);
  assert.deepEqual(project.story.beats.map(event => event.description), actions);
  assert.notEqual(project.story.productionScript, outline);
  assert.equal(directorProductionSourceCurrent(project.story), true, 'World preparation preserves exact original actor/place identity authority.');
  assert.equal(directorPlanSemanticReviewCurrent(project), true);
  for (const [index, shot] of project.plan.shots.entries()) {
    const authority = directorReviewedProductionAuthority(project, shot, { reviewCurrent: directorPlanSemanticReviewCurrent });
    assert.ok(authority); assert.equal(authority.originalStory, outline);
    assert.equal(authority.sourcePassage, project.story.storyboard.sourceRanges[index].sourceText);
    assert.equal(authority.event.description, actions[index]); assert.deepEqual(authority.shot.timeline, shot.timeline);
    const changed = copy(project); changed.plan.shots[index].timeline.segments[0].camera.direction += ' New human camera direction.';
    assert.equal(directorPlanSemanticReviewCurrent(changed), false);
    assert.equal(directorReviewedProductionAuthority(changed, changed.plan.shots[index], { reviewCurrent: directorPlanSemanticReviewCurrent }), null);
  }
  const meaning = f.runtime.calls.filter(call => call.schema.properties?.passed).map(call => Object.assign({}, ...call.messages.filter(message => message.role === 'user')
    .map(message => readFacts(JSON.parse(message.content)))));
  assert.equal(meaning.length, 7);
  const focused = meaning.filter(input => input.reviewScope.kind === 'shot-checkpoint');
  const global = meaning.filter(input => input.reviewScope.purpose === 'global-narrative');
  assert.equal(focused.length, 6); assert.equal(global.length, 1);
  assert.equal(global[0].confirmedStory.script, outline);
  assert.equal(global[0].expandedProductionPlan.productionScript, project.story.productionScript);
  assert.equal(global[0].reviewScope.completeStory, true);
  assert.deepEqual(global[0].reviewScope.chronologicalShotIds, project.plan.shots.map(shot => shot.id));
  for (const [index, input] of focused.entries()) {
    const shot = project.plan.shots[index], range = project.story.storyboard.sourceRanges[index];
    assert.equal(input.confirmedStory, undefined); assert.equal(input.expandedProductionPlan, undefined); assert.equal(input.plan, undefined);
    assert.equal(input.reviewScope.completeStory, false);
    assert.deepEqual(input.reviewScope.chronologicalShotIds, [shot.id]);
    assert.deepEqual(input.reviewScope.reservedForGlobal, ['whole-story', 'other-shot-events', 'film-ending']);
    assert.equal(input.currentShotFocus.shotId, shot.id);
    assert.equal(input.currentShotFocus.allocatedSource.sourceText, range.sourceText);
    assert.deepEqual(input.currentShotFocus.filmTimeSeconds, { start: index * 10, end: (index + 1) * 10 });
    assert.deepEqual(input.currentShotFocus.firstPictureFocus.firstPicture, shot.timeline.firstPicture);
    assert.equal(input.humanInput.references[0].description, 'Keep this red coat. 한글 소재도 보존.');
    assert.deepEqual(input.sourceConstraints.characters.map(actor => actor.id), ['mara']);
    assert.deepEqual(input.sourceConstraints.locations.map(location => location.id), ['room']);
    assert.equal(input.completeShotDirections.length, 1);
    const windows = input.completeShotDirections[0].timedDirection.segments;
    assert.equal(windows.length, shot.timeline.segments.length);
    for (const [windowIndex, window] of windows.entries()) {
      const authored = shot.timeline.segments[windowIndex];
      assert.deepEqual([window.startSeconds, window.endSeconds], [authored.startSeconds, authored.endSeconds]);
      assert.deepEqual(window.sourceCues, authored.sourceCues);
      assert.deepEqual(window.dialogue, authored.dialogue);
      assert.deepEqual(window.END.actors.mara, authored.actors.mara.endState);
      assert.equal(window.performed.mara.action, authored.actors.mara.action);
    }
    if (index) {
      assert.equal(input.adjacentPhysicalEndpoints.previousEnd.id, project.plan.shots[index - 1].id);
      assert.deepEqual(input.adjacentPhysicalEndpoints.previousEnd.completeTimedActors.mara, project.plan.shots[index - 1].timeline.segments.at(-1).actors.mara.endState);
    } else assert.equal(input.adjacentPhysicalEndpoints.previousEnd, null);
    assert.equal(typeof input.storyAuthorityFingerprint, 'string'); assert.equal(typeof input.allocationFingerprint, 'string');
  }
  assert.equal(new Set(focused.map(input => input.storyAuthorityFingerprint)).size, 1, 'Each focused receipt remains bound to the same complete original and expanded source authority.');
  assert.equal(project.ai.productionEvents.length, 6); assert.equal(project.ai.storyboardDraft.originalStory, outline);
  assert.equal(project.ai.storyboardDraft.semanticApproval, false); assert.equal(project.ai.storyboardDraft.pixelApproval, false);
  assert.deepEqual(project.ai.storyboardDraft.events, project.story.beats);
  assert.equal(project.ai.progressionPlans.length, 1); assert.equal(project.ai.progressionReviews.length, 1);
  assert.equal(project.ai.progressionReviews[0].review.verdict, 'coherent');
  assert.equal(project.ai.progressionReviews[0].semanticApproval, false);
  assert.deepEqual(project.story.storyboard.progressionPlan.entries.map(entry => entry.development), actions);
  const originalSource = project.story.productionScript, originalReceipt = copy(project.story.storyboard.productionSource);
  project = await f.service.save(project.id, { revision: project.revision, story: { ...copy(project.story), productionScript: 'Forged inbound source.',
    storyboard: { productionSource: { provenanceDigest: 'forged' }, generatedEvents: [], sourceRanges: [] } } });
  assert.equal(project.story.productionScript, originalSource); assert.deepEqual(project.story.storyboard.productionSource, originalReceipt);
  const saved = copy(project); await f.reopen(); assert.deepEqual(await f.service.read(project.id), saved);
});

test('the complete progression is revised before any detail writer when its independent review finds a repeated whole-story development', async t => {
  const outline = 'Mara moves the token to a safe place, then steps away satisfied.';
  const f = await fixture(t, { plannerOptions: { narrativeDraft: { ...copy(narrative), script: outline } } });
  const generate = f.runtime.generate.bind(f.runtime); let mapCalls = 0, reviewCalls = 0, detailCalls = 0;
  f.runtime.generate = async args => {
    const value = await generate(args);
    if (args.schema.properties?.entries && !args.schema.properties?.sequence) {
      mapCalls++;
      if (mapCalls === 1) for (const entry of value.entries) entry.development = outline;
      else {
        const request = Object.assign({}, ...args.messages.filter(message => message.role === 'user').map(message => JSON.parse(message.content)));
        assert.deepEqual(request.requestedEventIds, request.slots.map(slot => slot.eventId));
        assert.equal(request.currentProgression.length, 6);
        assert.ok(request.writerFindings.some(finding => finding.scope === 'whole-sequence'));
        assert.deepEqual(request.fixedPrefixEventIds, [], 'A first proposal has no completed prefix to preserve.');
        assert.equal(request.originalStory.script, outline);
        assert.deepEqual(Object.keys(value.entries), request.requestedEventIds);
      }
    } else if (args.schema.properties?.sequence) {
      reviewCalls++;
      if (reviewCalls === 1) {
        assert.equal(detailCalls, 0, 'The whole-film distribution is checked before any event consumes the entire story.');
        value.sequence = { verdict: 'needs-revision', reason: 'All six entries describe the whole development instead of distributing it.',
          revisionInstructions: 'Allocate the introduction, transfer and resolution across the six slots with distinct reached results that feed the next incoming situation.' };
        return value;
      }
    } else if (args.schema.properties?.events) { assert.equal(reviewCalls, 2); detailCalls++; }
    return value;
  };
  const project = await storyAndPlan(f);
  assert.equal(mapCalls, 2); assert.equal(reviewCalls, 2); assert.equal(detailCalls, 6);
  assert.equal(project.ai.progressionPlans.length, 2); assert.equal(project.ai.progressionReviews.length, 2);
  assert.equal(project.ai.progressionPlans[0].map.entries[0].development, outline, 'Rejected model output remains inspectable.');
  assert.equal(project.ai.progressionReviews[0].review.verdict, 'needs-revision');
  assert.equal(project.ai.progressionReviews[1].review.verdict, 'coherent');
  assert.equal(project.ai.progressionRepairs.length, 1);
  assert.equal(project.ai.progressionRepairs[0].requiresWriter, true);
  assert.equal(project.ai.progressionRepairs[0].semanticApproval, false);
  assert.equal(project.story.script, outline); assert.deepEqual(project.story.beats.map(event => event.description), actions);
  assert.equal(directorPlanSemanticReviewCurrent(project), true);
  assert.deepEqual(f.timeline, [], 'Progression or timed textual approval is not generated-video evidence.');
});

test('a typed speaker and narrative-moment correction becomes a new proposal and passes independent review before any detail writing', async t => {
  const plannerOptions = missingParticipantPlannerOptions();
  plannerOptions.dialogueEvents[2][0].delivery = '';
  plannerOptions.screenplay = plannerOptions.eventActions.map((action, index) => action
    + (index === 2 ? ' "The token is for you." he says.' : '')).join(' ');
  const f = await fixture(t, { plannerOptions }), generate = f.runtime.generate.bind(f.runtime);
  let mapCalls = 0, reviewCalls = 0, detailCalls = 0;
  f.runtime.generate = async args => {
    const value = await generate(args);
    if (args.schema.properties?.entries && !args.schema.properties?.sequence) {
      mapCalls++;
      const assignment = value.speechOwnership['0'];
      assert.ok(assignment, 'The ambiguous prose quotation remains exact original speech, not a newly invented line.');
      value.speechOwnership['0'] = { ...assignment, eventId: value.entries[0].eventId, characterId: 'mara' };
    } else if (args.schema.properties?.sequence) {
      reviewCalls++;
      assert.equal(detailCalls, 0);
      const request = Object.assign({}, ...args.messages.filter(message => message.role === 'user').map(message => JSON.parse(message.content)));
      if (reviewCalls === 1) {
        assert.equal(request.speechComparisons[0].proposedAssignment.characterId, 'mara');
        value.speech[0].speakerId = 'erik';
        value.speech[0].eventId = request.proposedProgression[2].eventId;
      } else {
        assert.equal(reviewCalls, 2, 'The app correction still needs an independent whole-map meaning review.');
        assert.equal(mapCalls, 1, 'A determined identity/occurrence correction does not ask a free writer to echo its rejected allocation.');
        assert.deepEqual(request.proposedProgression[0].speechAssignments, []);
        assert.deepEqual(request.proposedProgression[2].speechAssignments, [{ sourceIndex: 0, characterId: 'erik' }]);
        assert.equal(request.speechComparisons[0].text, 'The token is for you.');
        assert.equal(request.originalStory.script, plannerOptions.screenplay);
      }
    } else if (args.schema.properties?.events) { assert.equal(reviewCalls, 2); detailCalls++; }
    return value;
  };
  let project = await storyAndPlan(f);
  assert.equal(mapCalls, 1); assert.equal(reviewCalls, 2); assert.equal(detailCalls, 6);
  assert.equal(project.ai.progressionPlans.length, 1); assert.equal(project.ai.progressionReviews.length, 2);
  const repair = project.ai.progressionRepairs[0];
  assert.equal(repair.nextRole, 'film-progression-reviewer'); assert.equal(repair.requiresWriter, false);
  assert.equal(repair.requiresMeaningReview, true); assert.equal(repair.semanticApproval, false); assert.equal(repair.pixelApproval, false);
  assert.equal(repair.changes[0].kind, 'review-directed-speech-proposal');
  assert.equal(project.ai.progressionReviews[0].review.verdict, 'needs-revision');
  assert.equal(project.ai.progressionReviews[1].review.verdict, 'coherent');
  assert.equal(project.story.script, plannerOptions.screenplay);
  assert.deepEqual(project.story.beats[2].dialogue, plannerOptions.dialogueEvents[2]);
  assert.deepEqual(project.story.beats.flatMap(event => event.dialogue), plannerOptions.dialogueEvents[2]);
  assert.equal(directorPlanSemanticReviewCurrent(project), true);
  assert.deepEqual(f.timeline, [], 'An independently reviewed production plan still does not establish video quality.');
  const saved = copy(project.ai.progressionRepairs); await f.reopen(); project = await f.service.read(project.id);
  assert.deepEqual(project.ai.progressionRepairs, saved, 'The new fallible proposal and its exact provenance remain inspectable.');
});

test('a review-directed attribute proposal is never approved when its independent narrative re-review still needs changes', async t => {
  const f = await fixture(t), generate = f.runtime.generate.bind(f.runtime);
  let mapCalls = 0, reviewCalls = 0, detailCalls = 0;
  f.runtime.generate = async args => {
    const value = await generate(args);
    if (args.schema.properties?.entries && !args.schema.properties?.sequence) mapCalls++;
    else if (args.schema.properties?.sequence) {
      reviewCalls++;
      if (reviewCalls === 1) value.entries[0].participantIds = [];
      else value.sequence = { verdict: 'needs-revision', reason: 'The proposed sequence still does not realize its story development.',
        revisionInstructions: 'Reconcile the participants and developments with the complete source narrative, then have the new proposal independently reviewed.' };
    } else if (args.schema.properties?.events) detailCalls++;
    return value;
  };
  await f.service.story(f.created.id, { revision: f.created.revision });
  let project = await until(f.service, f.created.id); assert.equal(project.ai.status, 'complete', project.ai.error);
  const originalStory = copy(project.story);
  await f.service.plan(project.id, { revision: project.revision }); project = await until(f.service, project.id);
  assert.equal(project.ai.status, 'failed'); assert.equal(project.ai.errorCode, 'director_progression_revision_failed');
  assert.equal(mapCalls, 2); assert.equal(reviewCalls, 3); assert.equal(detailCalls, 0);
  assert.equal(project.ai.progressionRepairs[0].nextRole, 'film-progression-reviewer');
  assert.equal(project.ai.progressionRepairs[1].requiresWriter, true);
  assert.ok(project.ai.progressionReviews.every(receipt => receipt.review.verdict === 'needs-revision'));
  for (const key of ['id', 'script', 'synopsis', 'endingPrompt', 'characters', 'locations', 'beats', 'continuity', 'generatedSource'])
    assert.deepEqual(project.story[key], originalStory[key], 'A rejected proposed allocation preserves original Story ' + key);
  assert.equal(project.story.worldPrepared, false); assert.equal(project.planSemanticReview, undefined);
  assert.deepEqual(f.timeline, [], 'Rejected map proposals never reach native generation.');
});

test('an expanded production-event finding rebuilds only the affected event suffix and rechecks complete timed Plan without changing the original story', async t => {
  const outline = 'Mara carries a token to its new resting place and lets go.';
  const conflictingResult = 'The red token stays on the table permanently and can never be placed on the shelf.';
  const eventResults = { 2: conflictingResult };
  const f = await fixture(t, { plannerOptions: { narrativeDraft: { ...copy(narrative), script: outline }, eventResults } });
  const generate = f.runtime.generate.bind(f.runtime); let rejected = false, confirmationCalls = 0;
  f.runtime.generate = async args => {
    if (args.schema.oneOf && args.schema.$defs?.collision) {
      // A real source mismatch, rather than the earlier critic's prescription,
      // owns this routing test. It does not assert native semantic quality.
      f.runtime.calls.push(copy({ ...args, signal: undefined })); confirmationCalls++;
      const request = Object.assign({}, ...args.messages.filter(message => message.role === 'user')
        .map(message => readFacts(JSON.parse(message.content))));
      assert.equal(request.taskScope.kind, 'source-only-upstream-confirmation');
      assert.equal(request.originalStory.script, outline); assert.equal(request.originalStory.endingPrompt, narrative.endingPrompt);
      assert.equal(request.currentEvent.id, 'event_003'); assert.equal(request.currentEvent.result, conflictingResult);
      assert.equal(request.previousEvent.id, 'event_002');
      assert.equal(request.failedCandidate, undefined); assert.equal(request.automaticRepair, undefined);
      const value = { verdict: 'confirmed-source-conflict', reason: 'The proposed permanent table outcome prevents the original shelf ending.',
        shotRepairDirection: '', conflicts: [{ left: { sourcePath: '/currentEvent/result', exactText: conflictingResult },
          right: { sourcePath: '/originalStory/endingPrompt', exactText: narrative.endingPrompt },
          reason: 'A token permanently excluded from the shelf cannot finish resting on that shelf.' }] };
      validateLocalAiOutput(value, args.schema);
      delete eventResults[2]; // The separately rebuilt event now restores the authored ending's possible progression.
      return value;
    }
    const value = await generate(args);
    if (args.schema.properties?.passed && semanticReviewKind(args) !== 'shot-checkpoint' && !rejected) {
      rejected = true; return { passed: false, summary: 'A production-event result needs its own revision.', issues: [{ objectEvidence: [],
        origin: 'production_plan', shotIds: [args.schema.$defs.issue.properties.shotIds.items.enum[2]],
        reason: 'The proposed permanent table outcome conflicts with the original shelf ending.', repairDirection: 'Revise this event and its following consequences while preserving the original complete story.' }] };
    }
    if (args.schema.properties?.events && rejected) value.events[0].title += ' · revised';
    return value;
  };
  const project = await storyAndPlan(f), eventCalls = f.runtime.calls.filter(call => call.schema.properties?.events);
  assert.equal(eventCalls.length, 10); assert.equal(project.story.script, outline); assert.equal(project.plan.script, outline);
  assert.equal(project.ai.productionEventRepairs.length, 1); assert.equal(project.ai.productionEventRepairs[0].startIndex, 2);
  assert.equal(project.ai.productionEventRepairs[0].status, 'passed'); assert.equal(project.ai.productionEventRepairs[0].originalStory, outline);
  assert.deepEqual(project.story.beats.slice(0, 2).map(event => event.title), ['Event 1', 'Event 2']);
  assert.ok(project.story.beats.slice(2).every(event => event.title.endsWith(' · revised')));
  assert.equal(directorPlanSemanticReviewCurrent(project), true);
  assert.equal(project.ai.semanticReviews.length, 2); assert.equal(project.ai.semanticStoryRepairs?.length || 0, 0);
  assert.equal(confirmationCalls, 1); assert.equal(project.ai.sourceConfirmations.length, 1);
  const confirmed = project.ai.sourceConfirmations[0];
  assert.equal(confirmed.target, 'revise-expanded-production-source'); assert.equal(confirmed.semanticApproval, false); assert.equal(confirmed.pixelApproval, false);
  assert.equal(confirmed.originalIssues[0].origin, 'production_plan'); assert.equal(confirmed.rejectedReview.status, 'needs_changes');
  assert.equal(confirmed.sourceConfirmation.conflicts[0].left.exactText, conflictingResult);
  assert.equal(confirmed.sourceConfirmation.conflicts[0].right.exactText, narrative.endingPrompt);
  assert.equal(project.ai.productionEvents.find(event => event.eventId === 'event_003').event.result, 'Mara has completed transfer step 3.');
  const mapCalls = f.runtime.calls.filter(call => call.schema.properties?.entries && !call.schema.properties?.sequence);
  assert.equal(mapCalls.length, 2);
  const revisionMap = Object.assign({}, ...mapCalls[1].messages.filter(message => message.role === 'user').map(message => JSON.parse(message.content)));
  assert.equal(revisionMap.previousEntries.length, 2); assert.equal(revisionMap.requestedEntries.length, 4);
  assert.deepEqual(revisionMap.previousEntries.map(entry => entry.development), actions.slice(0, 2));
  assert.deepEqual(f.timeline, [], 'Textual approval submits no video or material jobs.');
});

test('an unsupported draft START is repaired through the actual shot checkpoint without mode preflights, and persistent failures preserve the saved film', async t => {
  const eventActions = ['The room is blue. Mara walks from the door to the table.', ...actions.slice(1)];
  const f = await fixture(t, { plannerOptions: { eventActions }, referenceDescription: '' });
  const generate = f.runtime.generate.bind(f.runtime), read = args => Object.assign({}, ...args.messages.filter(message => message.role === 'user')
    .map(message => readFacts(JSON.parse(message.content))));
  let rejectAll = false, firstCheckpoint = true;
  f.runtime.generate = async args => {
    const value = await generate(args);
    if (args.schema.properties?.layoutSourceId) {
      const request = read(args), cue = request.sourceCues.find(cue => cue.text.trim() === 'The room is blue.');
      value.initialActors.mara.sourceCueId = cue.id;
      value.initialActors.mara.position = 'Inside an unrelated prepared set.';
    } else if (directorTimelineFixtureStage(args) === 'physics' && read(args).completeContext.currentSlot.position === 1
      && !read(args).completeContext.automaticRepair) {
      value.openingPlacements.mara.position = 'Inside an unrelated prepared set.';
      for (const window of directorTimelineFixtureWindows(value)) window.actors.mara.position = 'Inside an unrelated prepared set.';
    } else if (args.schema.properties?.passed && semanticReviewKind(args) === 'shot-checkpoint' && (rejectAll || firstCheckpoint)) {
      if (firstCheckpoint) assert.ok(JSON.stringify(read(args)).includes('Inside an unrelated prepared set.'), 'The independent checkpoint sees the actual unsupported START, not a presence-mode label.');
      firstCheckpoint = false;
      return { passed: false, summary: 'The literal source and proposed START disagree.', issues: [{ objectEvidence: [],
        shotIds: [args.schema.$defs.issue.properties.shotIds.items.enum[0]], origin: 'shot_plan',
        reason: 'The START places the source participant in an unrelated set rather than at this room door.',
        repairDirection: 'Prepare the participant at the source-described door before the current walk; preserve the complete story.' }] };
    }
    return value;
  };
  let project = await storyAndPlan(f);
  assert.equal(f.runtime.calls.filter(call => call.schema.properties?.actors
    && (call.schema.$defs?.initialCast || call.schema.$defs?.judgment)).length, 0);
  assert.equal(project.ai.initialCastInterpretations, undefined);
  assert.equal(project.ai.initialCastGroundingReviews, undefined);
  assert.equal(project.ai.preparedWorlds[0].initialActors.mara.position, 'Inside an unrelated prepared set.', 'The rejected preparation remains inspectable, not silently rewritten as proof.');
  assert.equal(project.ai.semanticRepairs.length, 1);
  assert.equal(project.ai.semanticRepairs[0].source, 'shot-checkpoint-semantic-review');
  assert.equal(project.ai.semanticRepairs[0].status, 'passed');
  const schedules = f.runtime.calls.filter(call => directorTimelineFixtureStage(call) === 'physics').map(read);
  assert.equal(schedules[0].CURRENT.initialActorPlacements, undefined, 'A world draft is not a fixed opening authoring constraint.');
  assert.equal(schedules[0].CURRENT.startingState, undefined, 'The new-set writer receives the actual authoring task rather than a fallible prepared START.');
  assert.equal(schedules[0].completeContext.preparedOpeningProposal, undefined);
  assert.ok(schedules[0].completeContext.preparedSet.props.every(prop => prop.initialState === undefined), 'Prop identity is retained without promoting prepared physical custody into authority.');
  assert.equal(schedules[1].CURRENT.initialActorPlacements, undefined, 'A new-set repair composes START from unchanged source rather than locking the rejected world draft.');
  const rejectedTiming = project.ai.timingDraftDiagnostics[0];
  assert.equal(rejectedTiming.rawOutput.openingPlacements.mara.position, 'Inside an unrelated prepared set.',
    'The independent review compares the actual authored opening, rather than merely finding a bad draft citation in its context.');
  assert.equal(schedules[1].CURRENT.sourcePassage, schedules[0].CURRENT.sourcePassage);
  assert.equal(project.plan.shots[0].timeline.opening.actors.mara.position, 'At the door.');
  assert.equal(project.planSemanticReview.status, 'passed');
  assert.equal(project.story.script, eventActions.join('\n\n'));
  const saved = copy({ story: project.story, plan: project.plan, planSemanticReview: project.planSemanticReview });
  rejectAll = true;
  await f.service.plan(project.id, { revision: project.revision }); project = await until(f.service, project.id);
  assert.equal(project.ai.status, 'failed'); assert.equal(project.ai.errorCode, 'director_semantic_plan_repair_failed');
  assert.equal(project.ai.semanticCheckpoints.filter(review => !review.passed).length, 3);
  assert.equal(project.ai.rejectedSemanticPlan.review.status, 'needs_changes');
  assert.deepEqual({ story: project.story, plan: project.plan, planSemanticReview: project.planSemanticReview }, saved);
  assert.deepEqual(f.timeline, [], 'Textual verification never submits material or native video generation.');
  const receipts = copy({ preparedWorlds: project.ai.preparedWorlds, semanticCheckpoints: project.ai.semanticCheckpoints });
  await f.reopen(); const reopened = await f.service.read(project.id);
  assert.deepEqual({ story: reopened.story, plan: reopened.plan, planSemanticReview: reopened.planSemanticReview }, saved);
  assert.deepEqual({ preparedWorlds: reopened.ai.preparedWorlds, semanticCheckpoints: reopened.ai.semanticCheckpoints }, receipts);
});

test('two current shots each receive their own two bounded repairs before the corrected END can be inherited', async t => {
  const f = await fixture(t), generate = f.runtime.generate.bind(f.runtime);
  const read = args => Object.assign({}, ...args.messages.filter(message => message.role === 'user')
    .map(message => readFacts(JSON.parse(message.content))));
  const scheduleCounts = new Map(), rejectedTargets = new Map();
  const wrongDestination = 'At an unrelated fixture destination.';
  f.runtime.generate = async args => {
    const value = await generate(args);
    if (directorTimelineFixtureStage(args) === 'physics') {
      const request = read(args), position = request.completeContext.currentSlot.position;
      const count = (scheduleCounts.get(position) || 0) + 1; scheduleCounts.set(position, count);
      // Author a concrete, schema-valid incorrect END. The separate checkpoint
      // judges the exact proposal; fixture call counts never supply approval.
      if (position <= 2 && count <= 2) directorTimelineFixtureWindows(value).at(-1).actors.mara.position = wrongDestination;
    } else if (args.schema.properties?.passed && semanticReviewKind(args) === 'shot-checkpoint'
      && JSON.stringify(read(args)).includes(wrongDestination)) {
      const shotId = args.schema.$defs.issue.properties.shotIds.items.enum[0];
      rejectedTargets.set(shotId, (rejectedTargets.get(shotId) || 0) + 1);
      return { passed: false, summary: 'The proposed current END differs from its exact source action.', issues: [{ objectEvidence: [],
        shotIds: [shotId], origin: 'shot_plan',
        reason: 'The final physical position is an unrelated destination rather than the current source action result.',
        repairDirection: 'Perform this unchanged source action from the accepted START and author its reached destination.' }] };
    }
    return value;
  };
  const project = await storyAndPlan(f);
  assert.deepEqual([...scheduleCounts.values()], [3, 3, 1, 1, 1, 1]);
  const targetIds = project.plan.shots.slice(0, 2).map(shot => shot.id);
  assert.deepEqual(targetIds.map(id => rejectedTargets.get(id)), [2, 2]);
  const repairs = project.ai.semanticRepairs.filter(receipt => receipt.source === 'shot-checkpoint-semantic-review');
  assert.equal(repairs.length, 4);
  for (const id of targetIds) {
    const targetRepairs = repairs.filter(receipt => receipt.firstAffectedShotId === id);
    assert.deepEqual(targetRepairs.map(receipt => receipt.attempt), [1, 2]);
    assert.deepEqual(targetRepairs.map(receipt => receipt.repairNumber), [1, 2]);
    assert.ok(targetRepairs.every(receipt => receipt.status === 'passed'));
  }
  const schedules = f.runtime.calls.filter(call => directorTimelineFixtureStage(call) === 'physics').map(read);
  const firstSchedules = schedules.filter(request => request.completeContext.currentSlot.position === 1);
  const secondSchedules = schedules.filter(request => request.completeContext.currentSlot.position === 2);
  for (const requests of [firstSchedules, secondSchedules]) {
    assert.ok(requests.every(request => request.CURRENT.sourcePassage === requests[0].CURRENT.sourcePassage));
    assert.deepEqual(requests.slice(1).map(request => request.completeContext.automaticRepair.firstAffectedShotId),
      [requests[0].completeContext.currentSlot.id, requests[0].completeContext.currentSlot.id]);
  }
  assert.deepEqual(project.plan.shots[1].timeline.opening.actors.mara, project.plan.shots[0].timeline.segments.at(-1).actors.mara.endState,
    'Only the corrected first END becomes the second shot START.');
  assert.equal(project.story.script, narrative.script); assert.equal(project.ai.semanticReviews.length, 1);
  assert.equal(directorPlanSemanticReviewCurrent(project), true);
  assert.deepEqual(f.timeline, [], 'This is a textual transport lifecycle test, not native video or pixel approval.');
});

test('creative detailed events retain all exact cues while the timed writer owns their allocation without automatic source-role gates', async t => {
  const eventActions = ['Mara opens the door. Mara crosses the threshold. Mara turns toward the table. Mara walks along the path. Mara reaches the table.', ...actions.slice(1)];
  const f = await fixture(t, { plannerOptions: { eventActions }, referenceDescription: '' }), project = await storyAndPlan(f);
  const read = args => Object.assign({}, ...args.messages.filter(message => message.role === 'user')
    .map(message => readFacts(JSON.parse(message.content))));
  assert.equal(f.runtime.calls.filter(call => call.schema.properties?.cues).length, 0);
  assert.equal(project.ai.sourceRoleInterpretations, undefined);
  assert.equal(project.ai.sourceRoleBatches, undefined);
  const schedule = read(f.runtime.calls.find(call => directorTimelineFixtureStage(call) === 'physics'));
  assert.equal(schedule.CURRENT.sourceRolePartition, undefined);
  assert.equal(schedule.CURRENT.sourceSequence, undefined);
  assert.equal(schedule.CURRENT.compiledSourceTiming, undefined);
  assert.equal(schedule.CURRENT.sourceAction, eventActions[0]);
  assert.equal(schedule.CURRENT.sourceCues.length, 5);
  assert.equal(schedule.CURRENT.sourceCues.map(cue => cue.text).join(''), eventActions[0]);
  assert.equal(schedule.CURRENT.sourcePassage, project.story.storyboard.sourceRanges[0].sourceText);
  assert.deepEqual(schedule.completeContext.authority.references, project.references);
  assert.equal(schedule.completeContext.productionTimingAuthority.semanticApproval, false);
  assert.equal(project.ai.shotSchedules.length, 6);
  assert.equal(project.ai.timingDraftDiagnostics.length, 6);
  assert.ok(project.ai.timingDraftDiagnostics.every(receipt => receipt.normalization.status === 'accepted'
    && receipt.semanticApproval === false && receipt.pixelApproval === false));
  assert.equal(project.story.script, eventActions.join('\n\n'));
  assert.equal(directorPlanSemanticReviewCurrent(project), true);
  assert.deepEqual(f.timeline, []);
});

test('complete plan review repairs only the affected typed suffix before publishing a current server receipt', async t => {
  const f = await fixture(t), generate = f.runtime.generate.bind(f.runtime); let firstReview = true, affectedId;
  f.runtime.generate = async args => {
    const value = await generate(args);
    if (args.schema.properties?.passed && semanticReviewKind(args) !== 'shot-checkpoint' && firstReview) {
      firstReview = false; affectedId = args.schema.$defs.issue.properties.shotIds.items.enum[2];
      return { passed: false, summary: 'One explicit mocked staging contradiction remains.', issues: [{ objectEvidence: [], shotIds: [affectedId],
        reason: 'The performed token pickup needs its settled hand state in the affected production shot.',
        repairDirection: 'Restage the current source from its exact inherited endpoint and carry the token custody forward.' }] };
    }
    return value;
  };
  const project = await storyAndPlan(f), schedules = f.runtime.calls.filter(call => directorTimelineFixtureStage(call) === 'physics');
  assert.equal(project.ai.semanticReviews.length, 2); assert.equal(project.ai.semanticRepairs.length, 1);
  assert.equal(project.ai.semanticRepairs[0].firstAffectedShotId, affectedId);
  assert.equal(project.ai.semanticRepairs[0].startIndex, 2); assert.equal(schedules.length, 10);
  assert.equal(project.planSemanticReview.status, 'passed');
  assert.equal(project.planSemanticReview.inputFingerprint, directorPlanSemanticReviewFingerprint(project, project.plan, { reviewer: project.planSemanticReview.reviewer }));
  assert.equal(project.story.script, narrative.script); assert.equal(project.references[0].description, 'Keep this red coat. 한글 소재도 보존.');
  assert.equal(f.runtime.calls.filter(call => call.schema.properties?.shots).length, 0, 'semantic repair never routes through a free-form shot rewrite');
  const repairedSuffix = schedules.slice(6);
  assert.equal(repairedSuffix.length, 4, 'All later physical contracts are recompiled from the corrected prefix.');
  for (const call of repairedSuffix) {
    const data = Object.assign({}, ...call.messages.filter(message => message.role === 'user').map(message => readFacts(JSON.parse(message.content))));
    const index = data.completeContext.currentSlot.position - 1;
    if (data.completeContext.currentSlot.id === affectedId) {
      assert.equal(data.completeContext.automaticRepair.source, 'whole-plan-semantic-review');
      assert.equal(data.completeContext.automaticRepair.firstAffectedShotId, affectedId);
      assert.ok(data.completeContext.automaticRepair.findings.every(finding => finding.shotIds.includes(affectedId)));
      const interpretation = project.ai.sourceConfirmations.find(receipt => receipt.shotId === affectedId);
      assert.ok(interpretation);
      assert.equal(interpretation.originalIssues[0].reason, 'The performed token pickup needs its settled hand state in the affected production shot.');
      assert.equal(interpretation.semanticApproval, false);
      assert.equal(interpretation.pixelApproval, false);
      assert.ok(data.completeContext.automaticRepair.findings.every(finding =>
        finding.diagnosis.proposedRepairDirection === interpretation.sourceConfirmation.shotRepairDirection
        && !finding.semanticApproval && !finding.pixelApproval));
    } else assert.equal(data.completeContext.automaticRepair, undefined,
      'A recompiled later event receives its own source and accepted START without an earlier target correction.');
    assert.equal(data.CURRENT.sourcePassage, project.story.storyboard.sourceRanges[index].sourceText);
    assert.deepEqual(data.CURRENT.startingState, project.plan.shots[index - 1].continuity.end,
      'Each rebuilt suffix shot inherits the preceding approved exact END, including clean later targets.');
    assert.deepEqual(project.plan.shots[index].timeline.opening.actors.mara,
      project.plan.shots[index - 1].timeline.segments.at(-1).actors.mara.endState);
  }
  assert.deepEqual(f.timeline, [], 'a passing textual review does not itself submit pixels');
});

test('three failed complete judgments stop after two typed repairs and preserve the previous saved film plus rejected diagnostics', async t => {
  const f = await fixture(t), previous = await storyAndPlan(f), generate = f.runtime.generate.bind(f.runtime);
  const saved = { story: copy(previous.story), plan: copy(previous.plan), receipt: copy(previous.planSemanticReview) };
  f.runtime.generate = async args => {
    const value = await generate(args);
    if (args.schema.properties?.passed && semanticReviewKind(args) !== 'shot-checkpoint') return { passed: false, summary: 'An explicit mocked causal contradiction remains.', issues: [{ objectEvidence: [],
      shotIds: [args.schema.$defs.issue.properties.shotIds.items.enum[2]], reason: 'The token custody does not satisfy this source action.',
      repairDirection: 'Preserve source order and restage the affected token action with its resulting custody.' }] };
    return value;
  };
  await f.service.plan(previous.id, { revision: previous.revision }); const failed = await until(f.service, previous.id);
  assert.equal(failed.ai.status, 'failed'); assert.equal(failed.ai.errorCode, 'director_semantic_plan_repair_failed');
  assert.equal(failed.ai.semanticReviews.length, 3); assert.equal(failed.ai.semanticRepairs.length, 2);
  assert.equal(failed.ai.rejectedSemanticPlan.review.status, 'needs_changes');
  assert.equal(failed.ai.rejectedSemanticPlan.plan.shots.length, 6);
  assert.deepEqual({ story: failed.story, plan: failed.plan, receipt: failed.planSemanticReview }, saved);
  assert.deepEqual(f.timeline, []);
});

test('canceling the complete plan judgment ignores its late pass and keeps the published story plan and receipt', async t => {
  const f = await fixture(t), previous = await storyAndPlan(f), gate = { entered: deferred(), release: deferred() };
  const saved = { story: copy(previous.story), plan: copy(previous.plan), receipt: copy(previous.planSemanticReview) }, generate = f.runtime.generate.bind(f.runtime);
  f.runtime.generate = async args => {
    const value = await generate(args);
    if (args.schema.properties?.passed && semanticReviewKind(args) !== 'shot-checkpoint') { gate.entered.resolve(); await fixtureGate(gate.release.promise); }
    return value;
  };
  t.after(() => gate.release.resolve());
  await f.service.plan(previous.id, { revision: previous.revision }); await fixtureGate(gate.entered.promise);
  const active = await f.service.read(previous.id); assert.equal(active.ai.phase, 'reviewing-plan');
  await assert.rejects(f.service.generate(previous.id, { revision: active.revision }), { statusCode: 409 });
  f.service.cancelAi(previous.id); gate.release.resolve(); const canceled = await until(f.service, previous.id);
  assert.equal(canceled.ai.status, 'canceled'); assert.equal(canceled.ai.semanticReviews, undefined);
  assert.deepEqual({ story: canceled.story, plan: canceled.plan, receipt: canceled.planSemanticReview }, saved);
  assert.deepEqual(f.timeline, []);
});

test('managed final reviewers read the exact native capability and retry complete global and coverage requests without approving malformed output', async t => {
  const f = await fixture(t), capabilityReads = [], generate = f.runtime.generate.bind(f.runtime), rejected = new Map();
  const capability = Object.freeze({ kind: 'native-template-tokenize', rejectBeforeGeneration: true });
  Object.defineProperty(f.runtime, 'contextAdmission', { get() {
    capabilityReads.push(f.runtime.calls.filter(call => semanticReviewKind(call) === 'shot-checkpoint').length);
    return capability;
  } });
  f.runtime.generate = async args => {
    const output = await generate(args), coverage = Boolean(args.schema.properties?.checks);
    const global = args.schema.properties?.passed && semanticReviewKind(args) !== 'shot-checkpoint';
    if (global || coverage) {
      const kind = coverage ? 'coverage' : 'global';
      if (!rejected.has(kind)) {
        const malformed = coverage ? { checks: [], summary: 'Missing actual source comparisons.' }
          : { passed: false, summary: 'A malformed negative without findings.', issues: [] };
        rejected.set(kind, copy(malformed)); return malformed;
      }
    }
    return output;
  };
  const project = await storyAndPlan(f);
  assert.equal(project.planSemanticReview.status, 'passed');
  assert.equal(project.planSemanticReview.sourceCoverage.passed, true);
  assert.equal(project.planSemanticReview.checkpoints.length, 6);
  assert.ok(capabilityReads.includes(6), 'The final global block reads the runtime capability after every exact focused checkpoint.');
  for (const kind of ['global', 'coverage']) {
    const calls = f.runtime.calls.filter(call => kind === 'coverage' ? call.schema.properties?.checks
      : call.schema.properties?.passed && semanticReviewKind(call) !== 'shot-checkpoint');
    assert.equal(calls.length, 2);
    assert.equal(calls[0].modelId, 'writer'); assert.equal(calls[1].modelId, 'writer');
    assert.equal(calls[0].maxTokens, kind === 'global' ? 1600 : 2400);
    assert.equal(calls[1].maxTokens, calls[0].maxTokens);
    assert.deepEqual(calls[1].schema, calls[0].schema);
    const first = readFacts(JSON.parse(calls[0].messages[1].content)), next = readFacts(JSON.parse(calls[1].messages[1].content));
    const { correction, ...unchanged } = next;
    assert.equal(typeof correction, 'string'); assert.ok(correction.length);
    assert.deepEqual(unchanged, first, 'Full source, ending, chronological Plan, human directions and selectors survive output retry.');
    assert.equal(next.confirmedStory.script, project.story.script);
    assert.equal(next.confirmedStory.endingPrompt, project.story.endingPrompt);
    assert.equal(next.plan.shots.length, 6);
    assert.equal(calls[1].reasoningTokens, 1024); assert.equal(calls[1].samplingProfile, 'grounded');
    assert.deepEqual(project.ai.outputRepairs.find(row => row.output && JSON.stringify(row.output) === JSON.stringify(rejected.get(kind)))?.output,
      rejected.get(kind), 'Keep the original malformed native-like negative in diagnostics.');
  }
  assert.deepEqual(f.timeline, [], 'Textual mocked approval does not submit media or approve generated pixels.');
});

test('reference-only service writes one full narrative, prepares its six-event minute with six source-bound event calls and persists autosave metadata', async t => {
  const storyboardGate = { entered: deferred(), release: deferred() }, f = await fixture(t, { plannerOptions: { storyboardGate } });
  await f.service.story(f.created.id, { revision: f.created.revision }); let project = await until(f.service, f.created.id);
  assert.equal(project.ai.status, 'complete', project.ai.error); assert.equal(f.runtime.calls.length, 2);
  assert.equal(project.story.script, narrative.script); assert.equal(project.story.worldPrepared, false); assert.equal(project.story.beats.length, 1);
  const reference = copy(project.references[0]), analysis = copy(project.referenceAnalysis[0]);
  assert.equal(analysis.sourceId, 'original_pixels'); assert.equal(analysis.description, observation.description); assert.match(analysis.sha256, /^[a-f0-9]{64}$/);
  const queued = await f.service.plan(project.id, { revision: project.revision });
  assert.equal(queued.ai.totalStages, 31);
  await fixtureGate(storyboardGate.entered.promise);
  project = await f.service.read(project.id);
  project = await f.service.save(project.id, { revision: project.revision, name: 'Renamed while planning', saveKind: 'manual', comments: [{ text: 'Keep the final pause.' }] });
  const savedAt = project.savedAt; storyboardGate.release.resolve(); project = await until(f.service, project.id);
  assert.equal(project.ai.status, 'complete', project.ai.error); assert.equal(f.runtime.calls.length, 33 + project.ai.semanticReviews[0].reviews.length);
  assert.deepEqual(f.runtime.calls.map(c => c.schema.properties?.sequence ? 'sequence' : directorTimelineFixtureStage(c) || Object.keys(c.schema.properties)[0]), ['description', 'title', 'speechOwnership', 'sequence', ...Array(6).fill('events'), 'causalProps', 'causalProps', 'propStates', 'layoutSourceId', ...Array(6).fill(['performance', 'physics', 'direction', 'passed']).flat(), 'passed', 'checks']);
  const meaningCalls = f.runtime.calls.filter(call => call.schema.properties?.passed);
  assert.equal(meaningCalls.length, 7, 'Moving each focused review before the next inherited START keeps the original six-local plus one-global call count.');
  assert.deepEqual(meaningCalls.slice(0, 6).map(semanticReviewKind), Array(6).fill('shot-checkpoint'));
  assert.notEqual(semanticReviewKind(meaningCalls.at(-1)), 'shot-checkpoint');
  assert.equal(project.planSemanticReview.version, 2);
  assert.equal(project.planSemanticReview.globalReview.passed, true);
  assert.equal(project.planSemanticReview.checkpoints.length, 6);
  assert.equal(project.story.worldPrepared, true); assert.equal(project.story.beats.length, 6);
  assert.equal(project.story.script, narrative.script); assert.equal(project.plan.script, narrative.script); assert.equal(project.plan.endingPrompt, narrative.endingPrompt);
  assert.deepEqual(project.plan.shots.map(s => s.duration), [10, 10, 10, 10, 10, 10]); assert.equal(project.ai.completedStages, 43 + (project.ai.semanticReviews?.[0]?.reviews.length || 0)); assert.equal(project.ai.totalStages, 50);
  assert.equal(project.plan.review.semanticApproval, false); assert.equal(project.plan.review.status, 'passed');
  assert.equal(project.name, 'Renamed while planning'); assert.equal(project.saveKind, 'manual'); assert.ok(Date.parse(project.savedAt) >= Date.parse(savedAt));
  assert.equal(project.comments[0].text, 'Keep the final pause.'); assert.deepEqual(project.references[0], reference); assert.deepEqual(project.referenceAnalysis[0], analysis);
  const directionCalls = f.runtime.calls.filter(call => directorTimelineFixtureStage(call) === 'direction');
  const pictureCalls = f.runtime.calls.filter(call => call.schema.properties?.firstPicture && !call.schema.properties?.windows);
  const scheduleCalls = f.runtime.calls.filter(call => directorTimelineFixtureStage(call) === 'physics');
  const sourceRoleCalls = f.runtime.calls.filter(call => call.schema.properties?.cues);
  assert.equal(sourceRoleCalls.length, 0, 'Creative roles are interpreted inside the existing scheduling call, without a new AI stage.');
  assert.equal(project.ai.sourceRoleInterpretations?.length || 0, 0);
  assert.equal(scheduleCalls.length, 6);
  assert.equal(project.ai.shotSchedules.length, 6);
  assert.equal(directionCalls.length, 6);
  assert.equal(project.ai.shotDirections.length, 6);
  assert.equal(pictureCalls.length, 0, 'the automatic START/crop renderer uses the accepted camera without another AI paragraph');
  assert.equal(project.ai.firstPictureRenderings.length, 6);
  assert.ok(f.runtime.calls.every(call => !call.schema.properties?.continuity && !call.schema.properties?.camera), 'normal planning has no independent state/camera guesses');
  for (const [index, call] of directionCalls.entries()) {
    const envelope = Object.assign({}, ...call.messages.filter(message => message.role === 'user')
      .map(message => readFacts(JSON.parse(message.content))));
    const request = { ...envelope.completeContext, ...envelope.CURRENT };
    assert.equal(request.sourceRoles, undefined);
    assert.deepEqual(request.sourceRolePartition, project.plan.shots[index].timeline.sourceRolePartition);
    assert.equal(request.sourceRolePartition.semanticApproval, false, 'Inline cue interpretation does not replace the independent semantic checkpoint.');
    assert.equal(call.maxTokens >= 1536, true); assert.equal(call.schema.properties?.windows.minItems, 4); assert.equal(call.schema.properties?.windows.maxItems, 4);
    assert.equal(request.confirmedNarrative, undefined); assert.equal(project.story.script, narrative.script);
    assert.equal(request.sourceAction, project.plan.shots[index].action);
    assert.equal(request.sourcePassage, project.story.storyboard.sourceRanges[index].sourceText);
    assert.deepEqual(request.fixedSchedule, { windows: project.ai.shotSchedules[index].schedule.windows,
      connection: project.ai.shotSchedules[index].schedule.connection, opening: project.ai.shotSchedules[index].schedule.opening });
    assert.equal(project.ai.shotSchedules[index].schedule.version, 1);
    assert.match(project.ai.shotSchedules[index].schedule.sourceDigest, /^[a-f0-9]{64}$/);
    assert.match(project.ai.shotSchedules[index].schedule.scheduleDigest, /^[a-f0-9]{64}$/);
    assert.equal(project.ai.shotSchedules[index].shotId, project.plan.shots[index].id);
    assert.equal(project.ai.shotSchedules[index].modelId, 'writer');
    assert.equal(scheduleCalls[index].maxTokens >= 1024, true);
    const performance = f.runtime.calls.find(candidate => directorTimelineFixtureStage(candidate) === 'performance'
      && readDirectorTimelineRequest(candidate).currentSlot.position === index + 1);
    assert.ok(performance.schema.properties?.sourceRoles);
    assert.ok(performance.schema.properties?.sourceWindows);
    assert.deepEqual(readDirectorTimelineRequest(scheduleCalls[index]).boundPerformanceDraft.raw.sourceWindows,
      project.ai.shotSchedules[index].schedule.sourceWindows, 'The physics stage binds the immutable performance timing.');
    assert.equal(project.ai.shotSchedules[index].schedule.sourceRoles.semanticApproval, false);
    assert.deepEqual(project.ai.shotSchedules[index].schedule.sourceRoles.cues.map(cue => {
      const { text, ...partition } = cue.parts[0];
      assert.equal(text, cue.text, 'The complete cue is retained by its normalized role receipt.');
      return partition;
    }),
      project.plan.shots[index].timeline.sourceRolePartition.cues.map(cue => cue.parts[0]));
    assert.equal(call.schema.properties?.sourceWindows, undefined);
    assert.equal(call.schema.properties?.dialogueWindows, undefined);
    assert.equal(call.schema.properties?.firstPicture, undefined, 'the camera writer does not independently invent its still composition');
    const picture = project.ai.firstPictureRenderings[index], firstCamera = project.plan.shots[index].timeline.segments[0].camera;
    assert.equal(picture.shotId, project.plan.shots[index].id); assert.equal(picture.instantSeconds, 0);
    assert.equal(picture.renderer, 'physical-start-projection'); assert.equal(picture.semanticApproval, false); assert.equal(picture.pixelApproval, false);
    assert.deepEqual(picture.camera, firstCamera); assert.deepEqual(picture.opening, project.plan.shots[index].timeline.opening);
    assert.deepEqual(picture.firstPicture, project.plan.shots[index].timeline.firstPicture);
    assert.ok(Date.parse(picture.completedAt) <= Date.parse(project.ai.semanticCheckpoints[index].reviewedAt));
    const diagnostic = project.ai.shotDirections[index], schedule = project.ai.shotSchedules[index].schedule;
    assert.equal(diagnostic.scope, 'shot-direction-diagnostic');
    assert.equal(diagnostic.semanticApproval, false); assert.equal(diagnostic.pixelApproval, false);
    assert.equal(diagnostic.shotId, project.plan.shots[index].id); assert.equal(diagnostic.shotIndex, index);
    assert.equal(diagnostic.modelId, 'writer'); assert.equal(diagnostic.sourceDigest, schedule.sourceDigest);
    assert.equal(diagnostic.scheduleDigest, schedule.scheduleDigest);
    assert.deepEqual(diagnostic.direction, directorTimelineFixture(call, { sound: { ambience: 'Quiet room tone.', effects: 'Soft footsteps.', music: '' } }));
    assert.deepEqual(diagnostic.firstPicture, project.plan.shots[index].timeline.firstPicture);
    const { timelineProvenance: observedProvenance, ...observedShot } = diagnostic.shot;
    assert.ok(observedProvenance, 'diagnostics retain the exact stage output before a later human edit revokes publication provenance');
    assert.deepEqual(observedShot, project.plan.shots[index]);
    assert.ok(Date.parse(diagnostic.completedAt) <= Date.parse(diagnostic.firstPictureCompletedAt));
    assert.ok(Date.parse(diagnostic.firstPictureCompletedAt) <= Date.parse(project.ai.semanticCheckpoints[index].reviewedAt));
    assert.ok(!JSON.stringify(call.messages).includes('shotDirections'), 'diagnostics are not added to later direction context');
    assert.match(project.plan.shots[index].continuity.stateDigest, /^[a-f0-9]{64}$/);
    if (index) assert.deepEqual(request.startingState, project.plan.shots[index - 1].continuity.end);
    assert.deepEqual(request.ranges.map(range => [range.startSeconds, range.endSeconds]), [[0, 2], [2, 5], [5, 8], [8, 10]]);
    assert.equal(project.plan.shots[index].timeline.segments.length, 4);
    assert.equal(project.plan.shots[index].timelineProvenance, undefined,
      'a human comment added during inference revokes the old source authority while preserving its complete timed history');
    assert.deepEqual(request.authority.references[0], reference);
    assert.equal(request.previousPlannedShots, undefined);
  }
  const saved = copy(project); await f.reopen(); assert.deepEqual(await f.service.read(project.id), saved);
});

test('one Generate performs material → video → mocked actual QA → verified endpoint for each shot in order', async t => {
  const f = await fixture(t), project = await storyAndPlan(f), originalPlan = copy(project.plan), originalScript = project.story.script;
  assert.equal(project.ai.completedStages, 43 + (project.ai.semanticReviews?.[0]?.reviews.length || 0)); assert.equal(project.ai.totalStages, 50);
  assert.ok(project.plan.shots.every(shot => /^[a-f0-9]{64}$/.test(shot.timelineProvenance.authorityDigest)));
  await f.service.generate(project.id, { revision: project.revision });
  const finished = await until(f.service, project.id, p => !['queued', 'running'].includes(p.production?.status));
  assert.equal(finished.production.status, 'complete', finished.production.error); assert.equal(finished.production.completedShots, 6);
  const expected = ['preflight']; for (let index = 1; index <= 6; index++) { if (index > 1) expected.push('endpoint' + (index - 1)); expected.push('material' + index, 'video' + index, 'qa' + index); }
  assert.deepEqual(f.timeline, expected); assert.equal(finished.execution.shots.length, 6); assert.equal(finished.materials.artifacts.length, 6);
  assert.ok(finished.execution.shots.every(s => s.status === 'complete' && s.takes.at(-1).qualityReview.status === 'passed'));
  assert.equal(finished.story.script, originalScript); assert.deepEqual(finished.plan.shots.map(s => s.action), originalPlan.shots.map(s => s.action));
  assert.equal(finished.references[0].sourceId, 'original_pixels');
});

test('sequential generation waits through running video snapshots before QA and the next material', async t => {
  const f = await fixture(t, { productionOptions: { runningPolls: 2 } }), project = await storyAndPlan(f);
  await f.service.generate(project.id, { revision: project.revision });
  const finished = await until(f.service, project.id, p => !['queued', 'running'].includes(p.production?.status));
  assert.equal(finished.production.status, 'complete', finished.production.error);
  assert.equal(finished.production.completedShots, 6);
  const expected = ['preflight'];
  for (let index = 1; index <= 6; index++) {
    if (index > 1) expected.push('endpoint' + (index - 1));
    expected.push('material' + index, 'video' + index, 'poll' + index + '.1', 'poll' + index + '.2', 'qa' + index);
  }
  assert.deepEqual(f.timeline, expected, 'actual running snapshots exercise the service delay path rather than completing on its first refresh');
  assert.equal(f.runningSnapshots.length, 12);
  for (const snapshot of f.runningSnapshots) {
    const take = snapshot.shots.at(-1).takes.at(-1);
    assert.equal(snapshot.ownerId, project.id); assert.equal(snapshot.run.status, 'running');
    assert.equal(snapshot.shots.at(-1).status, 'running'); assert.equal(take.status, 'running');
    assert.equal(take.qualityReview, undefined, 'running video has no manufactured QA approval');
  }
  assert.equal(f.stoppedExecutions.length, 0);
  assert.ok(finished.execution.shots.every(shot => shot.status === 'complete' && shot.takes.at(-1).qualityReview.status === 'passed'));
  assert.equal(finished.story.script, project.story.script); assert.equal(finished.plan.script, project.plan.script);
});

test('canceling during the sequential video wait aborts its timer and submits no later shot', async t => {
  const f = await fixture(t, { productionOptions: { runningPolls: 2, waitingVideoShot: 2 } }), project = await storyAndPlan(f);
  await f.service.generate(project.id, { revision: project.revision }); await fixtureGate(f.videoWaiting.promise);
  const active = await f.service.read(project.id);
  assert.equal(active.production.status, 'running'); assert.equal(active.execution.run.status, 'running');
  assert.equal(active.execution.activeIndex, 2); assert.equal(active.execution.shots[0].takes[0].qualityReview.status, 'passed');
  assert.equal(active.execution.shots[1].takes[0].qualityReview, undefined);
  f.service.cancelProduction(project.id, { revision: active.revision });
  const canceled = await until(f.service, project.id, p => p.production?.status === 'canceled');
  assert.equal(f.generationSignals.get(2).aborted, true, 'the active owned video uses the same canceled sequential signal');
  assert.equal(canceled.production.error, ''); assert.notEqual(canceled.production.errorCode, 'ReferenceError');
  assert.equal(canceled.production.completedShots, 1); assert.equal(canceled.execution.run.status, 'canceled');
  assert.equal(f.stoppedExecutions.length, 1); assert.equal(f.stoppedExecutions[0].activeIndex, 2);
  assert.equal(f.stoppedExecutions[0].ownerId, project.id);
  assert.equal(canceled.execution.shots[0].status, 'complete');
  assert.deepEqual(canceled.execution.shots[0].takes, active.execution.shots[0].takes);
  assert.equal(canceled.execution.shots[1].takes[0].qualityReview, undefined);
  assert.equal(f.timeline.filter(entry => /^poll2\./.test(entry)).length >= 1, true);
  assert.equal(f.timeline.includes('qa2'), false);
  assert.equal(f.timeline.some(entry => /^(?:endpoint2|material3|video3)$/.test(entry)), false);
  assert.equal(canceled.materials.artifacts.length, 2); assert.equal(canceled.plan.shots.length, 6);
  assert.equal(canceled.story.script, project.story.script); assert.equal(canceled.plan.script, project.plan.script);
});

test('allocated speech survives save/reopen and JIT merges without deduplicating repeated event lines', async t => {
  const line = { characterId: 'mara', text: '여기 있어.\n정말 여기 있어.', delivery: 'Quietly.' };
  const dialogueEvents = { 0: [copy(line), copy(line)], 1: [copy(line)] };
  const f = await fixture(t, { plannerOptions: { dialogueEvents } }); let project = await storyAndPlan(f);
  assert.deepEqual(project.story.beats[0].dialogue, dialogueEvents[0]); assert.deepEqual(project.story.beats[1].dialogue, dialogueEvents[1]);
  assert.deepEqual(project.plan.shots[0].dialogue, dialogueEvents[0]); assert.deepEqual(project.plan.shots[1].dialogue, dialogueEvents[1]);
  const script = project.story.script; await f.reopen(); project = await f.service.read(project.id);
  assert.equal(project.story.script, script); assert.deepEqual(project.story.beats[0].dialogue, dialogueEvents[0]);
  await f.service.generate(project.id, { revision: project.revision });
  const finished = await until(f.service, project.id, p => !['queued', 'running'].includes(p.production?.status));
  assert.equal(finished.production.status, 'complete', finished.production.error);
  assert.equal(finished.story.script, script); assert.deepEqual(finished.story.beats[0].dialogue, dialogueEvents[0]);
  assert.deepEqual(finished.story.beats[1].dialogue, dialogueEvents[1]);
  assert.deepEqual(finished.plan.shots[0].dialogue, dialogueEvents[0]); assert.deepEqual(finished.plan.shots[1].dialogue, dialogueEvents[1]);
});

test('a failed generated-take inspection stops later materials/jobs and preserves the passed earlier take and full draft', async t => {
  const f = await fixture(t, { productionOptions: { failShot: 2 } }), project = await storyAndPlan(f);
  await f.service.generate(project.id, { revision: project.revision });
  const failed = await until(f.service, project.id, p => p.production?.status === 'failed');
  assert.equal(failed.production.errorCode, 'director_take_production_failed'); assert.match(failed.production.error, /reset the actor pose/);
  assert.deepEqual(f.timeline, ['preflight', 'material1', 'video1', 'qa1', 'endpoint1', 'material2', 'video2', 'qa2']);
  assert.equal(failed.execution.shots[0].status, 'complete'); assert.equal(failed.execution.shots[0].takes[0].qualityReview.status, 'passed');
  assert.equal(failed.execution.shots[1].takes[0].qualityReview.status, 'failed'); assert.equal(failed.materials.artifacts.length, 2);
  assert.equal(failed.plan.shots.length, 6); assert.equal(failed.story.script, narrative.script); assert.equal(failed.plan.script, narrative.script);
});

test('canceling next material preparation submits no next video and retains the already-passed take', async t => {
  const f = await fixture(t, { productionOptions: { blockedShot: 2 } }), project = await storyAndPlan(f);
  await f.service.generate(project.id, { revision: project.revision }); await fixtureGate(f.materialEntered.promise);
  const active = await f.service.read(project.id); f.service.cancelProduction(project.id, { revision: active.revision }); f.heldMaterial.resolve();
  const canceled = await until(f.service, project.id, p => p.production?.status === 'canceled');
  assert.deepEqual(f.timeline, ['preflight', 'material1', 'video1', 'qa1', 'endpoint1', 'material2']);
  assert.equal(canceled.execution.shots.length, 1); assert.equal(canceled.execution.shots[0].takes[0].qualityReview.status, 'passed');
  assert.equal(canceled.materials.artifacts.length, 1); assert.equal(canceled.plan.shots.length, 6); assert.equal(canceled.story.script, narrative.script);
});

test('bounded malformed shot attempts do not replace an existing prepared story or plan', async t => {
  const f = await fixture(t), project = await storyAndPlan(f), savedPlan = copy(project.plan), savedStory = copy(project.story);
  // Same public service, new runtime behavior: keep all source facts, then
  // return an unknown identity on both bounded writer attempts.
  const originalGenerate = f.runtime.generate.bind(f.runtime);
  f.runtime.generate = async args => {
    const value = await originalGenerate(args);
    if (directorTimelineFixtureStage(args) === 'physics') value.windows[3].propChanges[f.runtime.propId] = {
      ...(value.windows[3].propChanges[f.runtime.propId] || {}), ownerId: 'unknown_actor' };
    return value;
  };
  await f.service.plan(project.id, { revision: project.revision }); const failed = await until(f.service, project.id);
  assert.equal(failed.ai.status, 'failed'); assert.equal(failed.ai.errorCode, 'invalid-ai-output');
  assert.equal(failed.ai.outputRepairs.length, 2); assert.ok(failed.ai.outputRepairs.every(r => r.output.windows[3].propChanges[f.runtime.propId].ownerId === 'unknown_actor'));
  assert.deepEqual(failed.plan, savedPlan); assert.deepEqual(failed.story, savedStory);
});

test('a timed camera cannot frame a participant before presence, and one complete directing retry retains the same source and START', async t => {
  const enteringActions = ['Mara enters the room and walks from the door to the table.', ...actions.slice(1)];
  const f = await fixture(t, { plannerOptions: { eventActions: enteringActions, initialCastModes: { mara: 'opening-entry' } } }); await f.service.story(f.created.id, { revision: f.created.revision });
  let project = await until(f.service, f.created.id); assert.equal(project.ai.status, 'complete', project.ai.error);
  const originalGenerate = f.runtime.generate.bind(f.runtime); let invalidOnce = true;
  f.runtime.generate = async args => {
    const value = await originalGenerate(args);
    if (args.schema.properties?.initialActors) Object.assign(value.initialActors.mara,
      { presence: 'not-yet-entered', position: '', facing: '', travel: '', pose: '' });
    if (args.schema.properties?.windows) {
      const envelope = Object.assign({}, ...args.messages.filter(message => message.role === 'user')
        .map(message => readFacts(JSON.parse(message.content))));
      if (envelope.completeContext.currentSlot.position === 1) {
        const absent = { presence: 'not-yet-entered', position: '', facing: '', travel: '', pose: '' };
        const prepared = { presence: 'in-scene', position: 'At the door.', facing: 'Toward the shelf.', travel: 'Stopped.', pose: 'Standing with empty hands.' };
        if (directorTimelineFixtureStage(args) === 'performance') {
          value.sourceWindows = Object.fromEntries(Object.entries(value.sourceWindows).map(([cue, window]) => [cue, Math.max(1, window)]));
        } else if (directorTimelineFixtureStage(args) === 'physics') {
          value.openingPlacements.mara = copy(absent);
          value.windows[0].actors.mara = copy(absent);
          value.windows[1].actors.mara = copy(prepared);
        } else if (directorTimelineFixtureStage(args) === 'direction') {
          value.windows[0].camera.focusEntityId = 'room';
          value.windows[0].camera.framedActorIds = invalidOnce ? ['mara'] : [];
          invalidOnce = false;
        }
      }
    }
    return value;
  };
  await f.service.plan(project.id, { revision: project.revision }); project = await until(f.service, project.id);
  assert.equal(project.ai.status, 'complete', project.ai.error); assert.equal(project.plan.shots.length, 6);
  assert.equal(project.ai.outputRepairs.length, 1);
  assert.deepEqual(project.ai.outputRepairs[0].output.windows[0].camera.framedActorIds, ['mara']);
  const calls = f.runtime.calls.filter(call => directorTimelineFixtureStage(call) === 'direction');
  assert.equal(calls.length, 7); assert.deepEqual(calls[1].schema, calls[0].schema);
  const read = call => Object.assign({}, ...call.messages.filter(message => message.role === 'user')
    .map(message => readFacts(JSON.parse(message.content))));
  const initial = read(calls[0]), retry = read(calls[1]);
  assert.deepEqual(retry.completeContext, initial.completeContext); assert.deepEqual(retry.CURRENT, initial.CURRENT);
  assert.deepEqual(retry.CURRENT.fixedSchedule, initial.CURRENT.fixedSchedule);
  assert.equal(f.runtime.calls.filter(call => directorTimelineFixtureStage(call) === 'physics').length, 6,
    'a detail format repair reuses its accepted schedule instead of independently rescheduling speech or source');
  assert.match(JSON.stringify(retry.correction), /frame|present|visible|physical/i);
  assert.equal(retry.completeContext.confirmedNarrative, undefined);
  assert.equal(retry.completeContext.authority.references[0].description, 'Keep this red coat. 한글 소재도 보존.');
  assert.equal(project.ai.completedStages, 43 + (project.ai.semanticReviews?.[0]?.reviews.length || 0)); assert.equal(project.ai.totalStages, 50);
  assert.deepEqual(project.plan.shots[0].camera.frameCast, { startIds: [], endIds: ['mara'] });
  assert.deepEqual(project.plan.shots[0].continuity.start.actors, []);
  assert.deepEqual(project.plan.shots[0].continuity.end.actors.map(actor => actor.id), ['mara']);
  assert.equal(project.story.script, enteringActions.join('\n\n'));
});

test('a missing keyed entrant retries its own source event before later timed speech and preserves the failed native witness', async t => {
  const f = await fixture(t, { plannerOptions: missingParticipantPlannerOptions() }), control = participantRepairControl(f);
  const project = await storyAndPlan(f), requests = control.directions;
  assert.equal(project.plan.review.status, 'passed'); assert.deepEqual(project.plan.review.issues, []);
  assert.equal(project.ai.completedStages, 43 + (project.ai.semanticReviews?.[0]?.reviews.length || 0)); assert.equal(project.ai.totalStages, 50);
  assert.deepEqual(requests.map(request => request.currentSlot.position), [1, 2, 2, 3, 4, 5, 6]);
  assert.equal(f.runtime.calls.filter(call => call.schema.properties?.events).length, 6);
  assert.equal(f.runtime.calls.filter(call => call.schema.properties?.layoutSourceId).length, 1);
  assert.equal(project.ai.outputRepairs.length, 1);
  const witness = project.ai.outputRepairs[0];
  assert.equal(witness.phase, 'scheduling-shot'); assert.equal(witness.attempt, 1);
  assert.equal(witness.output.windows[1].actors.erik, undefined);
  const { id: continuingId, ...continuingPlacement } = project.plan.shots[0].continuity.end.actors[0];
  assert.equal(continuingId, 'mara');
  assert.deepEqual(witness.output.windows[1].actors.mara, { presence: 'in-scene', ...continuingPlacement }, 'the continuing actor declares its complete unchanged physical snapshot independently of the bound performance');
  const physicalRequest = f.runtime.calls.find(call => directorTimelineFixtureStage(call) === 'physics'
    && readDirectorTimelineRequest(call).currentSlot.position === 2);
  assert.equal(readDirectorTimelineRequest(physicalRequest).boundPerformanceDraft.raw.windows[1].actors.mara, '',
    'The complete unchanged performance remains in its own immutable proposal.');
  assert.match(witness.reason, /erik|required/i);
  const [initial, retry] = requests.slice(1, 3);
  const { correction, ...retriedFacts } = retry, { correction: unused, ...initialFacts } = initial;
  assert.deepEqual(retriedFacts, initialFacts);
  assert.match(correction, /erik|required/i);
  for (const request of requests) {
    const index = request.currentSlot.position - 1;
    assert.equal(request.confirmedNarrative, undefined);
    assert.equal(request.authority.references[0].description, 'Keep this red coat. 한글 소재도 보존.');
    assert.equal(request.sourceAction, project.story.beats[index].description);
    assert.equal(request.sourcePassage, project.story.productionScript.slice(request.currentScreenplayRange.startOffset, request.currentScreenplayRange.endOffset));
    assert.deepEqual(request.dialogue.map(({ index, ...line }) => line), project.story.beats[index].dialogue);
    assert.equal(request.previousPlannedShots, undefined);
    if (index) assert.deepEqual(request.startingState, project.plan.shots[index - 1].continuity.end);
  }
  assert.deepEqual(project.plan.shots[1].continuity.start.actors.map(actor => actor.id), ['mara']);
  assert.deepEqual(project.plan.shots[1].continuity.end.actors.map(actor => actor.id), ['mara', 'erik']);
  assert.equal(project.plan.shots[2].timeline.segments[1].dialogue[0].characterId, 'erik');
  assert.equal(project.plan.shots[2].timeline.segments[1].dialogue[0].text, 'The token is for you.');
  assert.equal(project.ai.planRepairs?.length || 0, 0, 'a malformed keyed timed answer is repaired before a rejected plan/suffix exists');
  assert.deepEqual(f.timeline, [], 'preproduction cannot submit material or video work');
  const saved = copy(project); await f.reopen(); assert.deepEqual(await f.service.read(project.id), saved);
});

test('an entrant with complete body facts but missing presence retries physical scheduling once before immutable detail', async t => {
  const f = await fixture(t, { plannerOptions: missingParticipantPlannerOptions() });
  const generate = f.runtime.generate.bind(f.runtime); let omitted = false;
  const read = call => Object.assign({}, ...call.messages.filter(message => message.role === 'user')
    .map(message => readFacts(JSON.parse(message.content))));
  f.runtime.generate = async args => {
    const value = await generate(args);
    if (directorTimelineFixtureStage(args) === 'physics' && read(args).completeContext.currentSlot.position === 2 && !omitted) {
      for (const window of directorTimelineFixtureWindows(value)) delete window.actors.erik.presence;
      assert.deepEqual(Object.keys(value.windows[1].actors.erik).sort(), ['facing', 'pose', 'position', 'travel']);
      omitted = true;
    }
    return value;
  };
  const project = await storyAndPlan(f);
  assert.equal(omitted, true); assert.equal(project.ai.status, 'complete', project.ai.error);
  assert.equal(project.ai.completedStages, 43 + (project.ai.semanticReviews?.[0]?.reviews.length || 0)); assert.equal(project.ai.totalStages, 50);
  assert.equal(project.ai.outputRepairs.length, 1);
  const witness = project.ai.outputRepairs[0];
  assert.equal(witness.phase, 'scheduling-shot'); assert.equal(witness.attempt, 1);
  assert.match(witness.reason, /presence|required/i);
  assert.ok(directorTimelineFixtureWindows(witness.output).every(window => !Object.hasOwn(window.actors.erik, 'presence')),
    'the exact rejected native-like omission remains inspectable rather than being filled from performance prose');
  assert.deepEqual(Object.keys(witness.output.windows[1].actors.erik).sort(), ['facing', 'pose', 'position', 'travel']);
  const failedTiming = project.ai.timingDraftDiagnostics.find(receipt => receipt.normalization.status === 'rejected');
  assert.ok(failedTiming); assert.equal(failedTiming.semanticApproval, false); assert.equal(failedTiming.pixelApproval, false);
  assert.deepEqual(failedTiming.rawOutput, witness.output);
  assert.equal(failedTiming.eventId, project.plan.shots[1].beatId);
  assert.match(failedTiming.normalization.error, /presence|required/i);
  const directions = f.runtime.calls.filter(call => directorTimelineFixtureStage(call) === 'physics' && read(call).completeContext.currentSlot.position === 2);
  assert.equal(directions.length, 2);
  const initial = read(directions[0]), retry = read(directions[1]);
  assert.deepEqual(retry.completeContext, initial.completeContext); assert.deepEqual(retry.CURRENT, initial.CURRENT);
  assert.deepEqual(directions[1].schema, directions[0].schema); assert.match(retry.correction, /presence|required/i);
  const schedules = f.runtime.calls.filter(call => directorTimelineFixtureStage(call) === 'physics');
  assert.equal(schedules.length, 7, 'the malformed physical schedule is retried before any detail consumes it');
  assert.equal(project.ai.shotSchedules.length, 6);
  assert.equal(initial.CURRENT.fixedSchedule, undefined);
  const detail = f.runtime.calls.find(call => directorTimelineFixtureStage(call) === 'direction'
    && read(call).completeContext.currentSlot.position === 2);
  assert.deepEqual(read(detail).CURRENT.fixedSchedule, { windows: project.ai.shotSchedules[1].schedule.windows,
    connection: project.ai.shotSchedules[1].schedule.connection, opening: project.ai.shotSchedules[1].schedule.opening });
  const entrant = project.plan.shots[1].timeline;
  assert.equal(entrant.opening.actors.erik.presence, 'not-yet-entered');
  assert.equal(initial.CURRENT.sourceActorActivation, undefined, 'World source citations are evidence, not actor entry deadlines for expanded events.');
  const onset = entrant.segments.findIndex(window => window.actors.erik.endState.presence === 'in-scene');
  assert.ok(entrant.segments.slice(0, onset).every(window => window.actors.erik.endState.presence === 'not-yet-entered'));
  assert.equal(entrant.segments[onset].actors.erik.endState.presence, 'in-scene');
  assert.equal(entrant.segments[1].actors.erik.endState.position, 'Beside the table.');
  assert.deepEqual(project.plan.shots[1].continuity.end.actors.map(actor => actor.id), ['mara', 'erik']);
  assert.equal(initial.completeContext.confirmedNarrative, undefined); assert.equal(project.story.script, f.runtime.calls.find(call => call.schema.properties?.layoutSourceId).messages.filter(message => message.role === 'user').map(message => JSON.parse(message.content))[0].confirmedNarrative.script);
  assert.equal(initial.completeContext.authority.references[0].description, 'Keep this red coat. 한글 소재도 보존.');
  assert.deepEqual(f.timeline, [], 'preproduction repair cannot submit material or video work');
  const saved = copy(project); await f.reopen(); assert.deepEqual(await f.service.read(project.id), saved);
});

test('two malformed directing replies retain the complete original plan and raw witnesses without extending the per-shot repair budget', async t => {
  const f = await fixture(t, { plannerOptions: missingParticipantPlannerOptions() }), control = participantRepairControl(f);
  control.mode = 'valid'; let project = await storyAndPlan(f), before = copy({ story: project.story, plan: project.plan });
  control.directions.length = 0; control.mode = 'malformed';
  await f.service.plan(project.id, { revision: project.revision }); project = await until(f.service, project.id);
  assert.equal(project.ai.status, 'failed'); assert.equal(project.ai.errorCode, 'invalid-ai-output');
  assert.deepEqual({ story: project.story, plan: project.plan }, before);
  assert.equal(project.ai.completedStages, 20); assert.equal(project.ai.totalStages, 45);
  assert.equal(project.ai.outputRepairs.length, 2);
  assert.ok(project.ai.outputRepairs.every(receipt => receipt.output.windows[3].propChanges[f.runtime.propId].ownerId === 'unknown_actor'));
  assert.deepEqual(project.ai.outputRepairs.map(receipt => receipt.attempt), [1, 2]);
  assert.deepEqual(control.directions.map(request => request.currentSlot.position), [1, 2, 2]);
  const [initial, retry] = control.directions.slice(1);
  const { correction, ...retriedFacts } = retry, { correction: unused, ...initialFacts } = initial;
  assert.deepEqual(retriedFacts, initialFacts); assert.match(correction, /ownerId/);
  assert.equal(retry.confirmedNarrative, undefined); assert.equal(project.story.script, before.story.script);
  assert.equal(retry.authority.references[0].description, 'Keep this red coat. 한글 소재도 보존.');
  assert.equal(project.ai.planRepairs?.length || 0, 0);
  assert.deepEqual(f.timeline, []);
  const diagnostics = copy(project.ai.outputRepairs); await f.reopen();
  const reopened = await f.service.read(project.id);
  assert.deepEqual({ story: reopened.story, plan: reopened.plan }, before); assert.deepEqual(reopened.ai.outputRepairs, diagnostics);
});

test('a named source participant still omitted after one timed correction fails without saving or looping', async t => {
  const f = await fixture(t, { plannerOptions: missingParticipantPlannerOptions() }), control = participantRepairControl(f);
  control.mode = 'valid'; let project = await storyAndPlan(f), before = copy({ story: project.story, plan: project.plan });
  control.directions.length = 0; control.mode = 'missing';
  await f.service.plan(project.id, { revision: project.revision }); project = await until(f.service, project.id);
  assert.equal(project.ai.status, 'failed'); assert.equal(project.ai.errorCode, 'invalid-ai-output');
  assert.match(project.ai.error, /erik|required/i); assert.deepEqual({ story: project.story, plan: project.plan }, before);
  assert.equal(project.ai.completedStages, 20); assert.equal(project.ai.totalStages, 45);
  assert.deepEqual(control.directions.map(request => request.currentSlot.position), [1, 2, 2]);
  assert.equal(project.ai.outputRepairs.length, 2);
  assert.ok(project.ai.outputRepairs.every(receipt => !Object.hasOwn(receipt.output.windows[1].actors, 'erik')));
  assert.equal(project.ai.planRepairs?.length || 0, 0); assert.deepEqual(f.timeline, []);
});

test('production speech serialization is not a timing order, while original speech/action meaning remains in complete semantic review and repair', async t => {
  const question = { characterId: 'mara', text: 'Why did you hide the token?', delivery: '' };
  const eventActions = ['Mara pauses beside the table.\n\nMara takes a step back from the table.', ...actions.slice(1)];
  const screenplay = 'Mara pauses beside the table.\nMARA\n' + question.text + '\n\nMara takes a step back from the table.\n\n' + eventActions.slice(1).join('\n\n');
  const f = await fixture(t, { plannerOptions: { eventActions, dialogueEvents: { 0: [question] }, screenplay } });
  const generate = f.runtime.generate.bind(f.runtime), read = call => Object.assign({}, ...call.messages.filter(message => message.role === 'user')
    .map(message => readFacts(JSON.parse(message.content))));
  let schedules = 0, checks = 0;
  f.runtime.generate = async args => {
    const value = await generate(args);
    if (directorTimelineFixtureStage(args) !== 'performance' && !args.schema.properties?.passed) return value;
    const request = read(args);
    if (directorTimelineFixtureStage(args) === 'performance' && request.completeContext.currentSlot.position === 1) {
      assert.equal(request.CURRENT.sourceSequence, undefined, 'Description followed by stored speech is not an action-then-speech authority.');
      value.sourceWindows = { 0: 0, 1: schedules++ ? 2 : 0 }; value.dialogueWindows = { 0: 1 };
      for (const [index, window] of value.windows.entries()) window.actors.mara = request.CURRENT.sourceCues
        .filter(cue => value.sourceWindows[String(cue.index)] === index).map(cue => cue.text.trim()).join(' ').replace(/\s+/g, ' ');
    }
    if (args.schema.properties?.passed && request.reviewScope.purpose === 'global-narrative') {
      assert.equal(request.confirmedStory.script, screenplay);
      assert.ok(request.expandedProductionPlan.productionScript.includes(question.text));
      const shot = request.plan.shots[0], windows = shot.timedEventRealization;
      assert.deepEqual(windows.map(window => [window.startSeconds, window.endSeconds]), [[0, 2], [2, 5], [5, 8], [8, 10]]);
      const reactionWindow = windows.findIndex(window => window.sourceCues?.some(cue => cue.text.includes('Mara takes a step back')));
      const questionWindow = windows.findIndex(window => window.dialogue?.some(line => line.text === question.text));
      assert.equal(questionWindow, 1); assert.notEqual(reactionWindow, -1);
      assert.ok(windows[reactionWindow].performed.mara.includes('Mara takes a step back'), 'Global chronology includes the literal performed action, not only a claimed event description.');
      checks++;
      if (reactionWindow < questionWindow) return { passed: false, summary: 'The performed timing reverses the original question and reaction.',
        issues: [{ objectEvidence: [], shotIds: [shot.id], origin: 'shot_plan', reason: 'The step-back happens before the preceding exact question.',
          repairDirection: 'Place the reaction after the question in the actual timed direction.' }] };
      assert.equal(reactionWindow, 2, 'Only the repaired question-before-reaction execution order receives the mocked global pass.');
    }
    return value;
  };
  const project = await storyAndPlan(f);
  assert.equal(schedules, 2); assert.equal(checks, 2);
  assert.equal(project.story.script, screenplay); assert.equal(project.plan.script, screenplay);
  assert.equal(project.story.productionScript.includes(question.text), true);
  assert.equal(project.ai.semanticCheckpoints.filter(receipt => receipt.shotId === project.plan.shots[0].id).length, 2);
  assert.equal(project.ai.semanticRepairs?.length || 0, 1);
  assert.equal(project.ai.semanticRepairs[0].source, 'whole-plan-semantic-review');
  assert.deepEqual(project.plan.shots[0].timeline.segments.map(segment => segment.sourceSequence), [undefined, undefined, undefined, undefined]);
  assert.deepEqual(project.ai.shotSchedules.at(-6).schedule.sourceWindows, { 0: 0, 1: 2 });
  assert.deepEqual(project.ai.shotSchedules.at(-6).schedule.dialogueWindows, { 0: 1 });
  assert.equal(project.plan.shots[0].timeline.segments[1].dialogue[0].text, question.text);
  assert.equal(directorPlanSemanticReviewCurrent(project), true);
  assert.equal(project.ai.outputRepairs?.length || 0, 0, 'Meaning repair follows the independent reviewer, not a storage-order rejection.');
});

test('creative timing preserves performed order while an independent checkpoint repairs the wrong reached physical END', async t => {
  const eventActions = ['Mara opens the door. Mara walks from the door to the table.', ...actions.slice(1)];
  const f = await fixture(t, { plannerOptions: { eventActions } });
  const generate = f.runtime.generate.bind(f.runtime); let wrongEndAuthored = false, reviewed = false;
  const wrongDestination = 'Back at the door after the walk.';
  const read = call => Object.assign({}, ...call.messages.filter(message => message.role === 'user')
    .map(message => readFacts(JSON.parse(message.content))));
  f.runtime.generate = async args => {
    const value = await generate(args);
    if (directorTimelineFixtureStage(args) === 'physics' && !wrongEndAuthored) {
      const sourceWindows = read(args).boundPerformanceDraft.raw.sourceWindows;
      const cueKeys = Object.keys(sourceWindows);
      assert.ok(cueKeys.length >= 2);
      assert.ok(sourceWindows[cueKeys[0]] <= sourceWindows[cueKeys[1]], 'The bound performance keeps its actual performed chronology while physics authors END.');
      directorTimelineFixtureWindows(value).at(-1).actors.mara.position = wrongDestination; wrongEndAuthored = true;
    }
    if (args.schema.properties?.passed && semanticReviewKind(args) === 'shot-checkpoint' && !reviewed) {
      reviewed = true;
      const request = read(args), windows = request.completeShotDirections[0].timedDirection.segments;
      assert.equal(windows[0].sourceCues[0].index, 0);
      assert.equal(windows[1].sourceCues[0].index, 1);
      assert.equal(windows.at(-1).END.actors.mara.position, wrongDestination,
        'The separate reviewer sees the actual wrong physical result despite correctly ordered source actions.');
      return { passed: false, summary: 'The walk has not reached its source-authored table destination.', issues: [{ objectEvidence: [],
        shotIds: [request.currentShotFocus.shotId], origin: 'shot_plan',
        reason: 'The current source walks Mara from the door to the table, but the final physical END places her back at the door.',
        repairDirection: 'Keep the door opening before the walk and make the performed walk reach the table in the final physical END.' }] };
    }
    return value;
  };
  const project = await storyAndPlan(f);
  assert.equal(project.ai.status, 'complete', project.ai.error);
  assert.equal(project.ai.completedStages, project.ai.totalStages);
  assert.equal(project.ai.outputRepairs?.length || 0, 0, 'A legal performed ordering cannot certify the physical destination; the independent reviewer handles this semantic mismatch.');
  assert.equal(project.ai.semanticRepairs.length, 1); assert.equal(project.ai.semanticRepairs[0].status, 'passed');
  assert.deepEqual(Object.values(project.ai.performanceDrafts[0].draft.raw.sourceWindows).slice(0, 2), [0, 1]);
  assert.equal(directorTimelineFixtureWindows(project.ai.timingDraftDiagnostics[0].rawOutput).at(-1).actors.mara.position, wrongDestination);
  assert.equal(project.ai.timingDraftDiagnostics[0].normalization.status, 'accepted');
  const schedules = f.runtime.calls.filter(call => directorTimelineFixtureStage(call) === 'physics');
  assert.equal(schedules.length, 7);
  assert.equal(read(schedules[0]).CURRENT.creativeSourceTiming, true);
  assert.equal(read(schedules[1]).CURRENT.sourceAction, eventActions[0]);
  assert.equal(read(schedules[1]).completeContext.automaticRepair.source, 'shot-checkpoint-semantic-review');
  const interpretation = project.ai.sourceConfirmations[0];
  assert.equal(interpretation.originalIssues[0].repairDirection, 'Keep the door opening before the walk and make the performed walk reach the table in the final physical END.');
  assert.equal(interpretation.semanticApproval, false);
  assert.equal(interpretation.pixelApproval, false);
  const advice = read(schedules[1]).completeContext.automaticRepair.findings[0];
  assert.equal(advice.diagnosis.proposedRepairDirection, interpretation.sourceConfirmation.shotRepairDirection);
  assert.equal(advice.semanticApproval, false);
  assert.equal(advice.pixelApproval, false);
  assert.equal(project.plan.shots[0].timeline.segments.at(-1).actors.mara.endState.position, 'At the table.');
  assert.deepEqual(project.plan.shots[1].timeline.opening.actors.mara, project.plan.shots[0].timeline.segments.at(-1).actors.mara.endState,
    'Only the semantically repaired END becomes the following shot START.');
  const detail = f.runtime.calls.filter(call => directorTimelineFixtureStage(call) === 'direction')[1];
  assert.deepEqual(read(detail).CURRENT.fixedSchedule, { windows: project.ai.shotSchedules[1].schedule.windows,
    connection: project.ai.shotSchedules[1].schedule.connection, opening: project.ai.shotSchedules[1].schedule.opening });
  assert.equal(project.ai.shotSchedules.length, 7, 'The first structural proposal and its independent semantic repair remain inspectable.');
  assert.equal(project.story.script, eventActions.join('\n\n'));
  assert.deepEqual(f.timeline, [], 'source-time preparation never starts generation');
});

test('two invalid scheduling replies preserve full source and raw timing diagnostics without publishing or running the detail stage', async t => {
  const eventActions = ['Mara opens the door. Mara walks from the door to the table.', ...actions.slice(1)];
  const f = await fixture(t, { plannerOptions: { eventActions }, referenceDescription: '' });
  let project = await storyAndPlan(f), saved = copy({ story: project.story, plan: project.plan });
  assert.equal(f.runtime.calls.filter(call => call.schema.properties?.cues).length, 0);
  const generate = f.runtime.generate.bind(f.runtime), beforeCalls = f.runtime.calls.length;
  f.runtime.generate = async args => {
    const value = await generate(args);
    if (directorTimelineFixtureStage(args) === 'performance') {
      const cueKeys = Object.keys(value.sourceWindows);
      value.sourceWindows[cueKeys[0]] = 99;
    }
    return value;
  };
  await f.service.plan(project.id, { revision: project.revision }); project = await until(f.service, project.id);
  assert.equal(project.ai.status, 'failed'); assert.equal(project.ai.errorCode, 'invalid-ai-output');
  assert.match(project.ai.error, /sourceWindows\.0 is outside its allowed choices/);
  assert.equal(project.ai.completedStages, 13); assert.equal(project.ai.totalStages, 44);
  assert.equal(project.ai.shotSchedules?.length || 0, 0);
  assert.equal(project.ai.outputRepairs.length, 2);
  assert.deepEqual(project.ai.outputRepairs.map(receipt => receipt.attempt), [1, 2]);
  const newCalls = f.runtime.calls.slice(beforeCalls);
  assert.equal(newCalls.filter(call => directorTimelineFixtureStage(call) === 'direction').length, 0);
  const read = call => Object.assign({}, ...call.messages.filter(message => message.role === 'user')
    .map(message => readFacts(JSON.parse(message.content))));
  const worldRequest = read(newCalls.find(call => call.schema.properties?.layoutSourceId));
  assert.equal(project.ai.preparedWorlds.length, 1);
  const actor = project.ai.preparedWorlds[0].initialActors.mara, cue = worldRequest.sourceCues.find(cue => cue.id === actor.source.cueId);
  assert.deepEqual(actor.source, { cueId: cue.id, startOffset: cue.startOffset, endOffset: cue.endOffset, text: cue.text });
  assert.equal(project.ai.storyboardDraft.productionScript.slice(cue.startOffset, cue.endOffset), cue.text);
  const diagnostics = project.ai.performanceDraftDiagnostics;
  assert.equal(diagnostics.length, 1, 'One immutable performance input owns both rejected native-like responses.');
  assert.equal(diagnostics[0].semanticApproval, false); assert.equal(diagnostics[0].pixelApproval, false);
  assert.equal(diagnostics[0].responses.length, 2);
  for (const [index, receipt] of diagnostics[0].responses.entries()) {
    assert.equal(receipt.semanticApproval, false); assert.equal(receipt.pixelApproval, false);
    assert.equal(receipt.normalization.status, 'rejected');
    assert.deepEqual(receipt.rawOutput, project.ai.outputRepairs[index].output);
    const request = read(receipt.request);
    assert.equal(request.CURRENT.sourceWindows, undefined);
    assert.equal(request.CURRENT.sourceAction, eventActions[0]);
    assert.equal(request.CURRENT.sourcePassage, project.ai.storyboardDraft.storyboard.sourceRanges[0].sourceText);
    assert.deepEqual(request.completeContext.authority.references, project.references);
    assert.equal(request.CURRENT.initialActorPlacements, undefined);
    assert.equal(request.CURRENT.sourceActorActivation, undefined);
    if (index) assert.match(request.correction, /sourceWindows/);
  }
  assert.deepEqual({ story: project.story, plan: project.plan }, saved);
  assert.deepEqual(f.timeline, []);
  const diagnosticSnapshot = copy(diagnostics); await f.reopen();
  const reopened = await f.service.read(project.id);
  assert.deepEqual({ story: reopened.story, plan: reopened.plan }, saved);
  assert.deepEqual(reopened.ai.performanceDraftDiagnostics, diagnosticSnapshot);
});

test('canceling after a completed schedule retains its receipt but rejects the late detail answer and preserves the saved film', async t => {
  const f = await fixture(t); let project = await storyAndPlan(f), saved = copy({ story: project.story, plan: project.plan });
  const gate = { entered: deferred(), release: deferred() }, generate = f.runtime.generate.bind(f.runtime);
  t.after(() => gate.release.resolve());
  f.runtime.generate = async args => {
    const value = await generate(args);
    if (directorTimelineFixtureStage(args) === 'direction') { gate.entered.resolve(); await fixtureGate(gate.release.promise); }
    return value;
  };
  await f.service.plan(project.id, { revision: project.revision }); await fixtureGate(gate.entered.promise);
  const active = await f.service.read(project.id);
  assert.equal(active.ai.status, 'running'); assert.equal(active.ai.phase, 'directing-shot');
  assert.equal(active.ai.completedStages, 15); assert.equal(active.ai.totalStages, 44);
  assert.equal(active.ai.shotSchedules.length, 1);
  assert.equal(active.ai.shotSchedules[0].schedule.windows.length, 4);
  f.service.cancelAi(project.id); gate.release.resolve();
  project = await until(f.service, project.id, candidate => candidate.ai.status === 'canceled');
  assert.equal(project.ai.completedStages, 15); assert.equal(project.ai.totalStages, 44);
  assert.deepEqual(project.ai.shotSchedules, active.ai.shotSchedules);
  assert.equal(project.ai.shotDirections?.length || 0, 0, 'a canceled late camera answer is not a completed diagnostic');
  assert.deepEqual({ story: project.story, plan: project.plan }, saved);
  assert.equal(project.ai.outputRepairs?.length || 0, 0);
  assert.deepEqual(f.timeline, []);
});

test('a later first-picture failure retains exact completed direction diagnostics without publishing a partial plan', async t => {
  const f = await fixture(t); let project = await storyAndPlan(f);
  project = await f.service.save(project.id, { revision: project.revision, comments: [{ text: 'Compose the opening picture under this authored direction.' }] });
  const saved = copy({ story: project.story, plan: project.plan, planSemanticReview: project.planSemanticReview });
  const generate = f.runtime.generate.bind(f.runtime), outputs = new Map();
  f.runtime.generate = async args => {
    const value = await generate(args), schema = args.schema.properties;
    if (directorTimelineFixtureStage(args) === 'direction') {
      const request = readDirectorTimelineRequest(args);
      outputs.set(request.currentSlot.id, copy(value));
    }
    if (schema.firstPicture && !schema.windows
      && readDirectorTimelineRequest(args).CURRENT.currentSource.eventId === 'event_002')
      value.firstPicture = 'x'.repeat(schema.firstPicture.maxLength + 1);
    return value;
  };
  const offset = f.runtime.calls.length;
  await f.service.plan(project.id, { revision: project.revision }); project = await until(f.service, project.id);
  assert.equal(project.ai.status, 'failed'); assert.match(project.ai.error, /firstPicture.*invalid text length/);
  const diagnostics = project.ai.shotDirections;
  assert.equal(diagnostics.length, 2); assert.equal(project.ai.semanticCheckpoints.length, 1);
  assert.notEqual(diagnostics[0].id, diagnostics[1].id);
  for (const [index, receipt] of diagnostics.entries()) {
    assert.equal(receipt.shotIndex, index); assert.equal(receipt.semanticApproval, false); assert.equal(receipt.pixelApproval, false);
    assert.equal(receipt.shotId, project.ai.shotSchedules[index].shotId);
    assert.equal(receipt.scheduleDigest, project.ai.shotSchedules[index].schedule.scheduleDigest);
    assert.equal(receipt.sourceDigest, project.ai.shotSchedules[index].schedule.sourceDigest);
    assert.deepEqual(receipt.direction, outputs.get(receipt.shotId));
  }
  assert.deepEqual(diagnostics[0].firstPicture, diagnostics[0].shot.timeline.firstPicture);
  assert.equal(diagnostics[0].shot.id, diagnostics[0].shotId);
  assert.equal(diagnostics[1].firstPicture, undefined); assert.equal(diagnostics[1].firstPictureCompletedAt, undefined);
  assert.equal(diagnostics[1].shot, undefined, 'a rejected still output cannot claim a completed shot');
  assert.deepEqual({ story: project.story, plan: project.plan, planSemanticReview: project.planSemanticReview }, saved);
  assert.ok(f.runtime.calls.slice(offset).every(call => !JSON.stringify(call.messages).includes('shot-direction-diagnostic')));
  assert.deepEqual(f.timeline, []);
  await f.reopen();
  const reopened = await f.service.read(project.id);
  assert.deepEqual(reopened.ai.shotDirections, diagnostics);
  assert.deepEqual({ story: reopened.story, plan: reopened.plan, planSemanticReview: reopened.planSemanticReview }, saved);
});

test('canceling the first-picture writer preserves only its already completed camera diagnostic', async t => {
  const f = await fixture(t); let project = await storyAndPlan(f);
  project = await f.service.save(project.id, { revision: project.revision, comments: [{ text: 'Compose the opening picture under this authored direction.' }] });
  const saved = copy({ story: project.story, plan: project.plan, planSemanticReview: project.planSemanticReview });
  const gate = { entered: deferred(), release: deferred() }, generate = f.runtime.generate.bind(f.runtime);
  t.after(() => gate.release.resolve());
  f.runtime.generate = async args => {
    const value = await generate(args);
    if (args.schema.properties?.firstPicture && !args.schema.properties?.windows) { gate.entered.resolve(); await fixtureGate(gate.release.promise); }
    return value;
  };
  await f.service.plan(project.id, { revision: project.revision }); await fixtureGate(gate.entered.promise);
  const active = await f.service.read(project.id);
  assert.equal(active.ai.phase, 'rendering-first-picture'); assert.equal(active.ai.shotDirections.length, 1);
  assert.equal(active.ai.shotDirections[0].shotId, active.ai.shotSchedules[0].shotId);
  assert.equal(active.ai.shotDirections[0].shot, undefined);
  f.service.cancelAi(project.id); gate.release.resolve();
  project = await until(f.service, project.id);
  assert.equal(project.ai.status, 'canceled'); assert.deepEqual(project.ai.shotDirections, active.ai.shotDirections);
  assert.equal(project.ai.semanticCheckpoints?.length || 0, 0);
  assert.deepEqual({ story: project.story, plan: project.plan, planSemanticReview: project.planSemanticReview }, saved);
  assert.deepEqual(f.timeline, []);
});

test('canceling a timed correction rejects its late complete answer, preserves the saved film and does not count unperformed stages', async t => {
  let control; t.after(() => control?.gate?.release.resolve());
  const f = await fixture(t, { plannerOptions: missingParticipantPlannerOptions() }); control = participantRepairControl(f);
  control.mode = 'valid'; let project = await storyAndPlan(f), before = copy({ story: project.story, plan: project.plan });
  control.directions.length = 0; control.mode = 'recover'; control.gate = { arrived: deferred(), release: deferred() };
  await f.service.plan(project.id, { revision: project.revision });
  await Promise.race([control.gate.arrived.promise, delay(3000).then(() => { throw new Error('Timed correction never reached its bounded retry.'); })]);
  const active = await f.service.read(project.id);
  assert.equal(active.ai.status, 'running'); assert.equal(active.ai.phase, 'repairing');
  assert.equal(active.ai.completedStages, 20); assert.equal(active.ai.totalStages, 45);
  assert.equal(active.ai.outputRepairs.length, 1); assert.deepEqual({ story: active.story, plan: active.plan }, before);
  f.service.cancelAi(project.id); control.gate.release.resolve();
  project = await until(f.service, project.id, candidate => candidate.ai.status === 'canceled');
  assert.deepEqual({ story: project.story, plan: project.plan }, before);
  assert.equal(project.ai.completedStages, 20); assert.equal(project.ai.totalStages, 45);
  assert.deepEqual(control.directions.map(request => request.currentSlot.position), [1, 2, 2]);
  assert.equal(project.ai.outputRepairs.length, 1); assert.equal(project.ai.outputRepairs[0].output.windows[1].actors.erik, undefined);
  assert.equal(project.ai.planRepairs?.length || 0, 0); assert.deepEqual(f.timeline, []);
});
