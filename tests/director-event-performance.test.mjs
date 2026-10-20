import test from 'node:test';
import assert from 'node:assert/strict';
import { directorEventPerformanceSchema, directorEventPerformanceMessages, normalizeDirectorEventPerformance,
  directorEventPhysicsSchema, directorEventPhysicsMessages, directorEventPhysicsReply } from '../backend/director-event-performance.mjs';
import { directorShotScheduleSchema, directorShotScheduleMessages, normalizeDirectorShotSchedule } from '../backend/director-shot-timeline.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';
const clone = value => structuredClone(value);
function fixture({ empty = false, inherited = false, speech = false } = {}) {
  const action = empty ? 'Cloud shadows cross the hill.' : 'The participant remains beside the path.';
  const state = { presence: 'in-scene', position: 'Beside the path', facing: 'Toward the hill', travel: 'none', pose: 'Standing still' };
  const i = { duration: 10, characterIds: empty ? [] : ['person'], locationId: 'hill', physicalSchedule: true,
    creativeSourceTiming: true, inheritedStart: inherited, newSet: !inherited, authorOpeningProps: !inherited,
    startingState: { actors: empty ? [] : [{ id: 'person', ...state }],
      props: [{ id: 'stone', exists: true, location: 'On the path', ownerId: '', visibility: 'visible' }] },
    propDefinitions: [{ id: 'stone', description: 'A stone on the path', initialState: { exists: true, location: 'On the path', ownerId: '', visibility: 'visible' } }],
    knownOwnerIds: empty ? [] : ['person'], sourceAction: action, sourcePassage: action + '\n\n',
    sourceCues: [{ index: 0, startOffset: 0, endOffset: action.length, text: action }],
    dialogue: speech ? [{ characterId: '', text: '한글 "대사" 그대로 Ω', delivery: 'Quiet voiceover.' }] : [] };
  const context = { authority: { script: '', style: 'Human exact style Ω', comments: [{ text: 'Preserve the quiet pause.' }],
    unknownHuman: { transportText: ['Literal @T:2: must survive.'] } },
    currentEvent: { id: 'event', description: action, cause: 'The current view is established.', result: 'The current activity continues.',
      unknownSource: { literal: 'Unrecognized source metadata Ω' } },
    productionTimingAuthority: { scope: 'expanded-production-event', sourceOrder: 'descriptive-serialization' },
    preparedSet: { id: 'set', layout: 'Automatic global layout', axis: 'Automatic axis', cameraSide: 'Automatic side', props: clone(i.propDefinitions),
      unknownSource: { exact: 'Prepared metadata explicitly preserved.' } },
    automaticRepair: { findings: [{ reason: 'Independent focused advice Ω', repairDirection: 'Keep the unchanged current action.' }],
      failedContract: { action: 'FAILED_UNAPPROVED_ACTION' }, rejectedFindings: [{ reason: 'BULK_UNAPPROVED_COMPARISON' }],
      sourceParticipants: [], unknown: { human: 'Unknown exact repair metadata.' } } };
  const messages = directorShotScheduleMessages(i, { context, correction: 'Exact structural retry reason Ω' });
  const raw = { sourceRoles: { cues: { 0: { role: 'established-condition', evidence: action } } }, sourceWindows: { 0: 0 },
    dialogueWindows: speech ? { 0: 2 } : {}, windows: [0, 1, 2, 3].map(() => ({ sceneActivity: empty ? action : '',
      actors: empty ? {} : { person: 'The participant remains quietly beside the path throughout this interval.' } })) };
  const physics = { connection: inherited ? 'continue' : 'cut',
    ...(!inherited ? { openingPlacements: empty ? {} : { person: clone(state) },
      openingProps: { stone: { exists: true, location: 'On the path', ownerId: '', visibility: 'visible' } } } : {}),
    windows: Object.fromEntries([0, 1, 2, 3].map(index => [String(index), { actors: empty ? {} : { person: clone(state) }, propChanges: {} }])) };
  return { i, context, messages, raw, physics };
}
const users = messages => Object.assign({}, ...messages.filter(message => message.role === 'user').map(message => JSON.parse(message.content)));
test('fresh performer preserves full source/human/unknowns and focused advice while declaring archived failed drafts', () => {
  const f = fixture({ speech: true }), before = clone(f);
  const messages = directorEventPerformanceMessages(f.messages, f.i, f.context, { aiId: 'operation', path: '/ai/receipt/inputArchive', sha256: 'exact' });
  const data = users(messages);
  assert.deepEqual(data.completeContext.authority, f.context.authority);
  assert.deepEqual(data.completeContext.currentEvent, f.context.currentEvent);
  assert.deepEqual(data.completeContext.preparedSet.unknownSource, f.context.preparedSet.unknownSource);
  assert.deepEqual(data.completeContext.automaticRepair.findings, f.context.automaticRepair.findings);
  assert.deepEqual(data.completeContext.automaticRepair.unknown, f.context.automaticRepair.unknown);
  assert.equal(data.CURRENT.sourcePassage, f.i.sourcePassage); assert.deepEqual(data.CURRENT.sourceCues, f.i.sourceCues);
  assert.deepEqual(data.CURRENT.dialogue, users(f.messages).CURRENT.dialogue);
  assert.deepEqual(data.correction, users(f.messages).correction);
  assert.equal(data.CURRENT.propDefinitions, undefined); assert.equal(data.completeContext.automaticRepair.failedContract, undefined);
  assert.equal(data.completeContext.automaticRepair.rejectedFindings, undefined);
  assert.ok(data.writerTaskArchive.omittedWriterPaths.includes('/completeContext/automaticRepair/failedContract'));
  assert.equal(data.writerTaskArchive.semanticApproval, false); assert.deepEqual(f, before);
});
test('performance schema contains only timing/roles/short clauses and reachable native definitions', () => {
  const f = fixture(), schema = directorEventPerformanceSchema(f.i), physical = directorShotScheduleSchema(f.i);
  assert.deepEqual(schema.properties.sourceWindows, physical.properties.sourceWindows);
  assert.deepEqual(schema.properties.dialogueWindows, physical.properties.dialogueWindows);
  assert.equal(schema.properties.windows.items.properties.actors.properties.person.maxLength, 140);
  assert.equal(schema.properties.windows.items.properties.sceneActivity.maxLength, 140);
  assert.equal(schema.properties.openingProps, undefined); assert.equal(schema.properties.windows.items.properties.propChanges, undefined);
  validateLocalAiOutput(f.raw, schema);
  assert.throws(() => normalizeDirectorEventPerformance({ ...f.raw, windows: [...f.raw.windows, f.raw.windows[0]] }, f.i, f.context));
});
test('physics receives one exact fallible proposal, full registry and human facts, excluding bulk failed history', () => {
  const f = fixture(), draft = normalizeDirectorEventPerformance(f.raw, f.i, f.context);
  const messages = directorEventPhysicsMessages(f.messages, draft, f.i, f.context, { aiId: 'operation', sha256: 'exact' });
  const data = users(messages);
  assert.equal(messages.filter(message => message.role === 'user' && JSON.parse(message.content).boundPerformanceDraft).length, 1);
  assert.deepEqual(data.boundPerformanceDraft, draft); assert.deepEqual(data.CURRENT.propDefinitions, f.i.propDefinitions);
  assert.deepEqual(data.completeContext.authority, f.context.authority); assert.deepEqual(data.completeContext.currentEvent, f.context.currentEvent);
  assert.equal(data.completeContext.automaticRepair.failedContract, undefined);
  assert.equal(draft.semanticApproval, false); assert.equal(draft.pixelApproval, false);
});
test('physics bridge restores exact native performance/roles/timing and actorless scene activity without approval', () => {
  for (const empty of [false, true]) {
    const f = fixture({ empty }), draft = normalizeDirectorEventPerformance(f.raw, f.i, f.context);
    const raw = directorEventPhysicsReply(f.physics, draft, f.i, f.context);
    assert.deepEqual(raw.sourceRoles, f.raw.sourceRoles); assert.deepEqual(raw.sourceWindows, f.raw.sourceWindows);
    for (let index = 0; index < 4; index++) {
      assert.equal(raw.windows[index].sceneActivity, f.raw.windows[index].sceneActivity);
      for (const id of f.i.characterIds) assert.equal(raw.windows[index].actors[id].performance, f.raw.windows[index].actors[id]);
    }
    const normalized = normalizeDirectorShotSchedule(raw, f.i, { context: f.context });
    assert.equal(normalized.windows[0].sceneActivity, f.raw.windows[0].sceneActivity);
    assert.equal(normalized.semanticApproval, undefined);
  }
});
test('current immutable draft and inherited START reject edits, unknown physics identities and extra timing', () => {
  const f = fixture({ inherited: true }), draft = normalizeDirectorEventPerformance(f.raw, f.i, f.context);
  const data = users(directorEventPerformanceMessages(f.messages, f.i, f.context, { sha256: 'archive' }));
  assert.deepEqual(data.CURRENT.startingState, f.i.startingState);
  const schema = directorEventPhysicsSchema(f.i);
  assert.equal(schema.properties.openingPlacements, undefined); assert.equal(schema.properties.openingProps, undefined);
  assert.throws(() => directorEventPhysicsReply(f.physics, { ...draft, raw: { ...draft.raw, sourceWindows: { 0: 1 } } }, f.i, f.context));
  assert.throws(() => directorEventPhysicsReply(f.physics, draft, f.i, { ...f.context, authority: { script: 'Changed human' } }));
  assert.throws(() => directorEventPhysicsReply({ ...f.physics, sourceWindows: { 0: 1 } }, draft, f.i, f.context));
  const unknown = clone(f.physics); unknown.windows[0].actors.unknown = unknown.windows[0].actors.person;
  assert.throws(() => directorEventPhysicsReply(unknown, draft, f.i, f.context));
});
test('performer admission cannot silently substitute the authored literal source path', () => {
  const f = fixture(); f.i.creativeSourceTiming = false;
  assert.throws(() => directorEventPerformanceMessages(f.messages, f.i, f.context, { sha256: 'archive' }));
  assert.throws(() => normalizeDirectorEventPerformance(f.raw, f.i, f.context));
});
