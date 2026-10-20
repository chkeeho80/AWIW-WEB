import test from 'node:test';
import assert from 'node:assert/strict';
import { directorOpeningActorFacets, directorOpeningSourceCriteriaInput, directorOpeningSourceCriteriaSchema,
  directorOpeningSourceCriteriaMessages, normalizeDirectorOpeningSourceCriteria, directorOpeningSourceCriteriaCurrent,
  directorOpeningSourceCriteriaProjection, directorOpeningSourceCriteriaOutputTokens } from '../backend/director-opening-source-criteria.mjs';
import { unpackDirectorNarrativePlanFacts } from '../backend/director-narrative-plan.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';

const model = { id: 'chosen-writer', name: 'Selected writer', provider: 'managed' };
const authority = () => ({ projectId: 'project', shotId: 'first', requirementPolicy: { version: 1, mode: 'source-grounded-new-set', reason: 'automatic-first-opening' },
  sourcePassage: { startOffset: 10, endOffset: 126, sourceText: 'A traveler stands beside the fountain, looking toward its water.\nLater the traveler turns toward the doorway.\n' },
  currentAction: 'A traveler stands beside the fountain, looking toward its water.',
  humanDirections: { idea: '원문 😀  그대로.\n', references: [{ id: 'reference', notes: 'Hands rest on the railing.  ' }], comments: [{ text: 'Keep the gaze toward the water.' }] },
  currentFirstFrame: { firstPicture: { version: 1, text: 'The traveler stands beside the fountain and gazes toward the water.' }, camera: { shotSize: 'wide' }, visibleActorIds: ['traveler'] },
  actorLabels: [{ id: 'traveler', name: 'Traveler' }], visibleActorIds: ['traveler'],
  start: { actors: [{ id: 'traveler', facing: 'automatic invented direction' }] },
  observation: { facts: 'A front-facing traveler.' }, stagingProposal: { invented: 'Different posture' } });
const rawFor = input => ({ actorCriteria: input.actors.map(actor => ({ id: actor.id,
  ...Object.fromEntries(directorOpeningActorFacets.map(facet => [facet, { applicability: 'explicit-required',
    sourceCueIds: [input.sourceCues[0].id], reason: 'The literal first-instant clause establishes this relationship.' }])) })) });

test('source-only indexed clauses preserve complete Unicode authority and contiguous literal UTF16 bounds without candidate or staging facts', () => {
  const original = authority(), input = directorOpeningSourceCriteriaInput(original), before = structuredClone(original);
  assert.equal(input.currentAction, original.currentAction); assert.deepEqual(input.sourcePassage, original.sourcePassage);
  assert.deepEqual(input.humanDirections, original.humanDirections); assert.deepEqual(input.firstFrame.firstPicture, original.currentFirstFrame.firstPicture);
  assert.equal(input.start, undefined); assert.equal(input.observation, undefined); assert.equal(input.stagingProposal, undefined);
  for (const source of input.sources) {
    const cues = input.sourceCues.filter(cue => cue.sourceId === source.id); let offset = 0;
    for (const cue of cues) { assert.equal(cue.startOffset, offset); assert.equal(cue.text, source.text.slice(cue.startOffset, cue.endOffset)); offset = cue.endOffset; }
    assert.equal(offset, source.text.length); assert.equal(cues.map(cue => cue.text).join(''), source.text);
  }
  assert.ok(input.sourceCues.some(cue => cue.text.includes('😀')));
  const request = directorOpeningSourceCriteriaMessages(input), decoded = unpackDirectorNarrativePlanFacts(JSON.parse(request[1].content[0].text));
  assert.deepEqual(decoded.input, input); assert.equal(request[1].content.some(part => part.type === 'image_url'), false);
  assert.deepEqual(original, before);
});

test('native flat schema selects literal criterion IDs rather than generating a new required relationship', () => {
  const input = directorOpeningSourceCriteriaInput(authority()), schema = directorOpeningSourceCriteriaSchema(input), raw = rawFor(input);
  assert.strictEqual(validateLocalAiOutput(raw, schema), raw);
  for (const facet of directorOpeningActorFacets) assert.deepEqual(schema.properties.actorCriteria.items.properties[facet], { $ref: '#/$defs/criterionFacet' });
  for (const branch of schema.$defs.criterionFacet.oneOf) assert.equal(branch.additionalProperties, false);
  const receipt = normalizeDirectorOpeningSourceCriteria(raw, input, model);
  assert.equal(receipt.semanticApproval, false); assert.equal(receipt.pixelApproval, false);
  assert.deepEqual(receipt.boundCues[0].text, input.sourceCues[0].text); assert.deepEqual(receipt.actorCriteria, raw.actorCriteria);
  assert.equal(directorOpeningSourceCriteriaCurrent(authority(), model, receipt), true);
  const projection = directorOpeningSourceCriteriaProjection(receipt);
  assert.deepEqual(projection.boundCues, receipt.boundCues);
  assert.equal(projection.actorCriteria[0].facing.reason, undefined, 'Source-only explanatory prose is archive data, not a target.');
});

test('criterion currentness rejects changed model, fullsource, firstPicture, human inputs and forged cue offset/text', () => {
  const input = directorOpeningSourceCriteriaInput(authority()), receipt = normalizeDirectorOpeningSourceCriteria(rawFor(input), input, model);
  for (const edit of [value => value.sourcePassage.sourceText += ' ', value => value.currentAction += ' ',
    value => value.currentFirstFrame.firstPicture.text += ' ', value => value.humanDirections.idea += ' ', value => value.projectId = 'different']) {
    const changed = authority(); edit(changed); assert.equal(directorOpeningSourceCriteriaCurrent(changed, model, receipt), false);
  }
  assert.equal(directorOpeningSourceCriteriaCurrent(authority(), { ...model, id: 'other-writer' }, receipt), false);
  for (const edit of [value => value.boundCues[0].text = 'Observed posture substituted for required source.',
    value => value.boundCues[0].startOffset += 1, value => value.actorCriteria[0].facing.sourceCueIds = ['fake'],
    value => value.actorCriteria[0].pose.reason = 'Changed fallible classification.']) {
    const changed = structuredClone(receipt); edit(changed); assert.equal(directorOpeningSourceCriteriaCurrent(authority(), model, changed), false);
  }
});

test('unknown IDs, duplicate actors, replacement prose and invalid applicability cannot form a criterion receipt', () => {
  const input = directorOpeningSourceCriteriaInput(authority());
  for (const edit of [raw => raw.actorCriteria[0].id = 'unlisted', raw => raw.actorCriteria.push(structuredClone(raw.actorCriteria[0])),
    raw => raw.actorCriteria[0].facing.sourceCueIds = ['unlisted-cue'], raw => raw.actorCriteria[0].facing.requiredRelationship = 'Facing the observed viewer.',
    raw => raw.actorCriteria[0].facing.applicability = 'matches', raw => raw.actorCriteria[0].facing.sourceCueIds = [],
    raw => raw.actorCriteria[0].facing.reason = '']) {
    const raw = rawFor(input); edit(raw); assert.throws(() => normalizeDirectorOpeningSourceCriteria(raw, input, model), { code: 'director_opening_criteria_invalid' });
  }
});

test('empty currentcast and unresolved or source-unspecified classification remain explicit fallible receipts, never semantic approval', () => {
  const empty = authority(); empty.visibleActorIds = []; empty.currentFirstFrame.visibleActorIds = [];
  const input = directorOpeningSourceCriteriaInput(empty), receipt = normalizeDirectorOpeningSourceCriteria({ actorCriteria: [] }, input, model);
  assert.equal(directorOpeningSourceCriteriaCurrent(empty, model, receipt), true); assert.deepEqual(receipt.actorCriteria, []);
  const fullInput = directorOpeningSourceCriteriaInput(authority()), raw = rawFor(fullInput);
  raw.actorCriteria[0].hands = { applicability: 'compatible-unspecified', sourceCueIds: [], reason: 'No explicit first-instant hand contact has been established.' };
  raw.actorCriteria[0].facing = { applicability: 'unresolved', sourceCueIds: [], reason: 'The first-instant gaze relationship remains unresolved.' };
  const fallible = normalizeDirectorOpeningSourceCriteria(raw, fullInput, model);
  assert.equal(fallible.semanticApproval, false); assert.equal(fallible.actorCriteria[0].facing.applicability, 'unresolved');
});

test('eight-actor criterion grammar is shared and response allowance covers its complete bounded source-only rows', () => {
  const original = authority(); original.visibleActorIds = Array.from({ length: 8 }, (_, index) => 'actor_' + index);
  original.actorLabels = original.visibleActorIds.map(id => ({ id, name: id }));
  const input = directorOpeningSourceCriteriaInput(original), schema = directorOpeningSourceCriteriaSchema(input);
  assert.ok(JSON.stringify(schema).length < 7500); assert.equal(schema.$defs.criterionFacet.oneOf.length, 3);
  assert.ok(directorOpeningSourceCriteriaOutputTokens(input) >= 640);
  assert.strictEqual(validateLocalAiOutput(rawFor(input), schema).actorCriteria.length, 8);
});
