import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';
import { unpackDirectorNarrativePlanFacts } from '../backend/director-narrative-plan.mjs';
import { directorGeneratedStoryInputAuthorityDigest, directorGeneratedStoryScriptDigest } from '../backend/director-story.mjs';
import {
  directorFilmProgressionScope, normalizeDirectorFilmProgression, directorFilmProgressionCurrent, directorFilmProgressionPrefix,
  directorFilmProgressionReviewScope, normalizeDirectorFilmProgressionReview,
  directorFilmProgressionRepairProposal,
  directorFilmProgressionRepairScope, normalizeDirectorFilmProgressionRepair,
  directorNewSpeechPattern,
} from '../backend/director-film-progression.mjs';

const clone = value => structuredClone(value);
const payload = scope => JSON.parse(scope.messages.find(message => message.role === 'user').content);
const writerFindingEvidence = request => [...request.writerFindings, ...Object.values(request.findingEvidence)];
function fixture(count = 6) {
  const story = { title: 'A familiar melody', synopsis: 'Two friends finish their shared melody.', bible: 'A rehearsal studio and two friends.',
    script: 'Faye hears the beginning of a familiar melody. Milo joins her. They rehearse the unfinished passage together.\n\nFAYE\n(quietly)\n우리 다시 해볼까?\n\nThey finish the melody, listen to its final note, and smile.\n\nMILO\nAt last.\n',
    endingPrompt: 'Both friends listen to the finished final note.',
    characters: [{ id: 'faye', name: 'Faye', appearance: 'A friend in a blue shirt.' }, { id: 'milo', name: 'Milo', appearance: 'A friend in a dark jacket.' }],
    locations: [{ id: 'studio', name: 'Studio', description: 'A small rehearsal room.' }],
    beats: [{ id: 'narrative_whole', description: 'The complete story is retained in script.' }], pipeline: 'narrative-first-v1' };
  const project = { id: 'film', targetSeconds: count * 10, language: 'English', spokenLanguage: 'Korean', idea: '', script: '', story };
  const allocation = { version: 1, targetSeconds: count * 10, shots: Array.from({ length: count }, (_, index) => ({
    id: 'shot_' + index, beatId: 'event_' + index, duration: 10, startSeconds: index * 10, endSeconds: (index + 1) * 10 })) };
  return { project, allocation };
}
function answer(f, start = 0, end = f.allocation.shots.length) {
  const request = payload(directorFilmProgressionScope(f.project, f.allocation, { contextTokens: 65536 }));
  const speechOwnership = Object.fromEntries(request.sourceSpeech.map(line => [String(line.sourceIndex),
    request.noSpeech || line.characterId === null ? { usage: 'context', eventId: null, characterId: null }
      : { usage: 'spoken', eventId: f.allocation.shots[line.sourceIndex === 0 ? Math.min(1, f.allocation.shots.length - 1) : f.allocation.shots.length - 1].beatId,
        characterId: line.characterId }]));
  return { ...(start === 0 ? { speechOwnership } : {}), entries: f.allocation.shots.slice(start, end).map((slot, index) => ({
    eventId: slot.beatId, incoming: `The preceding passage leaves the friends at stage ${start + index}.`,
    development: `They develop the next part of their melody at stage ${start + index + 1}.`,
    result: `The melody has reached stage ${start + index + 1}.`, characterIds: ['faye', 'milo'], locationId: 'studio',
    newDialogue: [] })) };
}
const own = (raw, sourceIndex, eventIndex, characterId) => {
  raw.speechOwnership[String(sourceIndex)] = { usage: 'spoken', eventId: 'event_' + eventIndex, characterId };
};
const bindGeneratedStory = f => { f.project.story.generatedSource = { version: 1,
  scriptDigest: directorGeneratedStoryScriptDigest(f.project.story.script),
  inputAuthorityDigest: directorGeneratedStoryInputAuthorityDigest(f.project) }; return f; };

test('native new-speech grammar excludes exact originals while preserving every distinct source occurrence', () => {
  const sources = ['Again.', 'Again.', 'A', 'AB', '우리 다시 해볼까?', '😀 별을 보자.', '[]^$.*+?(){}|-',
    'He said "yes".', 'a\\b', 'line\nbreak'];
  const pattern = directorNewSpeechPattern(sources.map(text => ({ text }))), expression = new RegExp(pattern, 'u');
  assert.ok(pattern.startsWith('^') && pattern.endsWith('$'));
  assert.ok(!pattern.includes('(?!') && !pattern.includes('(?='));
  for (const text of sources) assert.equal(expression.test(text), false, text);
  for (const text of ['Agai', 'Again..', 'ABC', 'B', '우리 이제 시작하자.', '😀 좋아.', "Let's try.", '[]^$.*+?(){}|--'])
    assert.equal(expression.test(text), true, text);
  for (const text of ['', 'quote"', 'slash\\', 'new\nline', 'return\rline', 'tab\t', '\u0000', '\u007f', '\u0085', '\u2028', '\u2029'])
    assert.equal(expression.test(text), false, JSON.stringify(text));

  const f = fixture(2), scope = directorFilmProgressionScope(f.project, f.allocation, { contextTokens: 16384 });
  const textSchema = scope.schema.properties.entries.items.properties.newDialogue.items.properties.text;
  const sourceBefore = clone(payload(scope).sourceSpeech), raw = answer(f), before = clone(raw);
  assert.throws(() => validateLocalAiOutput('우리 다시 해볼까?', textSchema), /required text pattern/);
  validateLocalAiOutput('다시 시작하자.', textSchema);
  const map = normalizeDirectorFilmProgression(raw, f.project, f.allocation);
  assert.deepEqual(map.sourceSpeech, sourceBefore); assert.deepEqual(raw, before);
  assert.equal(map.semanticApproval, false); assert.equal(map.pixelApproval, false);
  assert.equal(directorFilmProgressionCurrent(f.project, f.allocation, map), true);
});

test('positive new-speech complement preserves prefixes, branches, escaping and long Unicode words exactly', () => {
  const words = ['A', 'AA', 'AAB', 'ABA', 'BBA', '^?', '한😀글', 'x'.repeat(180)];
  const expression = new RegExp(directorNewSpeechPattern(words.map(text => ({ text }))), 'u');
  const check = value => assert.equal(expression.test(value), value.length > 0 && value.length <= 180 && !words.includes(value), value);
  const visit = (value, remaining) => { check(value); if (remaining) for (const c of ['A', 'B', '^', '?', '한', '😀']) visit(value + c, remaining - 1); };
  visit('', 4);
  for (const word of words) {
    assert.equal(expression.test(word), false);
    if (word.length < 180) check(word + '!');
    if (word.length > 1) check(word.slice(0, -1));
  }
  assert.equal(expression.test('x'.repeat(179)), true);
  assert.equal(expression.test('y'.repeat(180)), true);
  assert.equal(expression.test('y'.repeat(181)), false);
});

test('native wire restriction never rewrites original quotes, escapes or human-owned repetitions', () => {
  const f = fixture(2); f.project.script = 'Keep Faye saying the same words twice.';
  f.project.story.script = 'FAYE\nHe said "yes".\n\nFAYE\nHe said "yes".\n';
  const before = clone(f), raw = answer(f); own(raw, 0, 0, 'faye'); own(raw, 1, 1, 'faye');
  const map = normalizeDirectorFilmProgression(raw, f.project, f.allocation);
  assert.deepEqual(map.entries.map(entry => entry.dialogue[0].text), ['He said "yes".', 'He said "yes".']);
  assert.notEqual(map.sourceSpeech[0].startOffset, map.sourceSpeech[1].startOffset);
  const scope = directorFilmProgressionScope(f.project, f.allocation, { contextTokens: 16384 });
  const textSchema = scope.schema.properties.entries.items.properties.newDialogue.items.properties.text;
  assert.throws(() => validateLocalAiOutput('He said "yes".', textSchema), /required text pattern/);
  assert.deepEqual(f, before); assert.equal(directorFilmProgressionCurrent(f.project, f.allocation, map), true);
});
const judgment = (verdict = 'coherent', revisionInstructions = '') => ({ verdict,
  reason: 'The source event and its proposed interpretation correspond in this comparison.', revisionInstructions });
function reviewAnswer(map) {
  const actualDeliveries = map.entries.flatMap(entry => entry.dialogue.map((line, deliveryIndex) => ({
    ...line, ...(deliveryIndex < entry.speechAssignments.length ? { sourceIndex: entry.speechAssignments[deliveryIndex].sourceIndex } : {})
  })));
  return { sequenceTrace: { sourceProgression: 'The friends encounter, develop and complete their source-owned shared passage.',
    proposedProgression: map.entries.map(entry => entry.development + ' ' + entry.result).join(' ').slice(0, 600),
    endingComparison: 'The final proposed consequence is compared with the complete source ending.' },
    sequence: judgment(), deliveries: actualDeliveries.map((line, index) => ({
      deliveryRef: 'D' + index, evidence: 'This actual delivered line is compared with its source moment and the other combined lines.', comparison: judgment(),
      editPlan: { operation: line.sourceIndex === undefined ? 'keep' : 'retain-source' } })),
    entries: map.entries.map((entry, index) => ({ eventId: entry.eventId,
    trace: { opening: entry.incoming, change: entry.development, closing: entry.result,
      nextOpening: map.entries[index + 1]?.incoming || 'The film reaches its stated ending.' },
    participantIds: clone(entry.characterIds), progression: judgment(), casting: judgment() })),
    speech: Object.fromEntries(map.sourceSpeech.map(line => {
      const entry = map.entries.find(entry => entry.speechAssignments.some(assignment => assignment.sourceIndex === line.sourceIndex));
      const assignment = entry?.speechAssignments.find(assignment => assignment.sourceIndex === line.sourceIndex);
      const eventIndex = entry ? map.entries.indexOf(entry) : -1;
      return { sourceIndex: line.sourceIndex,
        temporalEvidence: { sourceBeforeRef: 'B' + line.sourceIndex, sourceOccurrenceRef: 'U' + line.sourceIndex,
          sourceAfterRef: 'A' + line.sourceIndex,
          proposedBeforeEventIds: eventIndex < 0 ? [] : map.entries.slice(0, eventIndex).map(entry => entry.eventId),
          proposedAfterEventIds: eventIndex < 0 ? [] : map.entries.slice(eventIndex + 1).map(entry => entry.eventId) },
        usage: entry ? 'spoken' : 'context', speakerId: assignment?.characterId ?? null,
        temporalTrace: { sourceBefore: `Transport fixture: original narrative before exact offset ${line.startOffset}.`,
          sourceAfter: `Transport fixture: original narrative after exact offset ${line.endOffset}.`,
          proposedMoment: entry ? 'D' + actualDeliveries.findIndex(delivery => delivery.sourceIndex === line.sourceIndex) : 'unperformed',
          deliveryMeaning: entry ? `Transport fixture: actual delivery at ${entry.eventId}, ${entry.startSeconds}–${entry.endSeconds} seconds.`
            : 'Transport fixture: narrative quotation without performed delivery.',
          sourceRelation: 'Transport fixture: original before, occurrence and after are read separately from the proposal.',
          proposedRelation: 'Transport fixture: actual slot chronology, separately from matching words and emotional purpose.', chronology: judgment() },
        eventId: entry?.eventId ?? null, comparison: judgment() };
    }).map(row => [String(row.sourceIndex), row])), summary: 'The proposed melody develops through its assigned moments into the final note.' };
}

test('the compact six-slot scope preserves the full original story and fits a 16K model in one call', () => {
  const f = fixture(), before = clone(f), scope = directorFilmProgressionScope(f.project, f.allocation, { contextTokens: 16384 });
  const request = payload(scope);
  assert.equal(scope.complete, true); assert.equal(scope.startIndex, 0); assert.equal(scope.endIndex, 6);
  assert.equal(scope.schema.properties.entries.minItems, 6);
  assert.equal(request.originalStory.script, f.project.story.script);
  assert.deepEqual(request.requestedEntries, request.slots);
  assert.deepEqual(request.sourceSpeech.map(line => [line.sourceIndex, line.characterId, line.text, line.delivery]),
    [[0, 'faye', '우리 다시 해볼까?', 'quietly'], [1, 'milo', 'At last.', '']]);
  assert.ok(scope.inputTokens <= scope.inputBudget);
  assert.ok(scope.inputTokens + scope.maxTokens + scope.schemaTokens + 512 <= scope.contextTokens);
  assert.deepEqual(f, before);
});

test('normalization restores exact source dialogue without converting a proposal into an approval', () => {
  const f = fixture(), raw = answer(f), before = clone(raw), map = normalizeDirectorFilmProgression(raw, f.project, f.allocation);
  assert.equal(map.complete, true); assert.equal(map.semanticApproval, false); assert.equal(map.pixelApproval, false);
  assert.deepEqual(map.entries[1].dialogue, [{ characterId: 'faye', text: '우리 다시 해볼까?', delivery: 'quietly' }]);
  assert.deepEqual(map.entries.map(entry => [entry.shotId, entry.startSeconds, entry.endSeconds]),
    f.allocation.shots.map(slot => [slot.id, slot.startSeconds, slot.endSeconds]));
  assert.equal(directorFilmProgressionCurrent(f.project, f.allocation, map), true);
  assert.deepEqual(raw, before);
  map.semanticApproval = true;
  assert.equal(directorFilmProgressionCurrent(f.project, f.allocation, map), false);
});

test('different original-story occurrences with identical text remain separate, ordered speech', () => {
  const f = fixture(2); f.project.story.script = 'FAYE\nAgain.\n\nShe hears the answer.\n\nFAYE\nAgain.\n';
  const raw = answer(f); raw.entries.forEach((entry, index) => own(raw, index, index, 'faye'));
  const map = normalizeDirectorFilmProgression(raw, f.project, f.allocation);
  assert.equal(map.sourceSpeech.length, 2);
  assert.notEqual(map.sourceSpeech[0].startOffset, map.sourceSpeech[1].startOffset);
  assert.deepEqual(map.entries.map(entry => entry.dialogue[0].text), ['Again.', 'Again.']);
});

test('an ambiguous prose quote can remain context or be assigned a proposed speaker', () => {
  const f = fixture(1); f.project.story.script = 'A sign reads “Open”. Faye says “We made it” and smiles.';
  const raw = answer(f);
  const contextual = normalizeDirectorFilmProgression(raw, f.project, f.allocation);
  assert.deepEqual(contextual.entries[0].dialogue, []);
  assert.deepEqual(contextual.sourceSpeech.map(line => line.characterId), [null, null]);
  own(raw, 1, 0, 'faye');
  const spoken = normalizeDirectorFilmProgression(raw, f.project, f.allocation);
  assert.deepEqual(spoken.entries[0].dialogue, [{ characterId: 'faye', text: 'We made it', delivery: '' }]);
});

test('empty casts, changing landscapes and optional narration have the same generic flow', () => {
  const f = fixture(2); f.project.story.characters = [];
  f.project.story.script = 'Clouds separate above a valley. Light reaches the river.';
  const raw = answer(f); raw.entries.forEach(entry => { entry.characterIds = []; });
  raw.entries[1].newDialogue = [{ characterId: '', text: '빛이 돌아온다.', delivery: 'Soft narration.' }];
  const map = normalizeDirectorFilmProgression(raw, f.project, f.allocation);
  assert.equal(map.complete, true); assert.deepEqual(map.entries[0].characterIds, []);
  assert.deepEqual(map.entries[1].dialogue, raw.entries[1].newDialogue);
});

test('whole-film silence preserves original inventory as context and does not execute speech', () => {
  const f = fixture(1); f.project.idea = 'Make a silent film with no dialogue.';
  const raw = answer(f);
  const map = normalizeDirectorFilmProgression(raw, f.project, f.allocation);
  assert.ok(map.sourceSpeech.length); assert.deepEqual(map.entries[0].dialogue, []);
  assert.equal(payload(directorFilmProgressionScope(f.project, f.allocation)).noSpeech, true);
});

test('ownership requires each explicit source occurrence once with its registered speaker and original order', () => {
  const f = fixture(), raw = answer(f);
  const missing = clone(raw); delete missing.speechOwnership['1'];
  assert.throws(() => normalizeDirectorFilmProgression(missing, f.project, f.allocation), /speechOwnership.*1.*missing/);
  const repeated = clone(raw); repeated.entries[3].speechAssignments = [{ sourceIndex: 0, characterId: 'faye' }];
  assert.throws(() => normalizeDirectorFilmProgression(repeated, f.project, f.allocation), /speechAssignments is not expected/);
  const reverse = clone(raw); own(reverse, 1, 1, 'milo'); own(reverse, 0, 5, 'faye');
  assert.throws(() => normalizeDirectorFilmProgression(reverse, f.project, f.allocation), /complete story order/);
  const wrongSpeaker = clone(raw); wrongSpeaker.speechOwnership['0'].characterId = 'milo';
  assert.throws(() => normalizeDirectorFilmProgression(wrongSpeaker, f.project, f.allocation), /allowed choices/);
  const removed = clone(raw); removed.speechOwnership['0'] = { usage: 'context', eventId: null, characterId: null };
  assert.throws(() => normalizeDirectorFilmProgression(removed, f.project, f.allocation), /allowed choices/);
});

test('the writer cannot assign original speech through a second event-local field or reorder owners', () => {
  const f = fixture(), before = clone(f), repeated = answer(f);
  repeated.entries[3].speechAssignments = [{ sourceIndex: 0, characterId: 'faye' }];
  const rejected = clone(repeated);
  assert.throws(() => normalizeDirectorFilmProgression(repeated, f.project, f.allocation), error => {
    assert.equal(error.code, 'director_film_progression_invalid'); assert.equal(error.retryableOutput, true);
    assert.match(error.message, /speechAssignments is not expected/);
    return true;
  });
  assert.deepEqual(repeated, rejected); assert.deepEqual(f, before);

  const reversed = answer(f);
  own(reversed, 1, 1, 'milo'); own(reversed, 0, 5, 'faye');
  const reverseBefore = clone(reversed);
  assert.throws(() => normalizeDirectorFilmProgression(reversed, f.project, f.allocation),
    /sourceIndex 1 belongs to eventId "event_1" before the owner of sourceIndex 0/);
  assert.deepEqual(reversed, reverseBefore); assert.deepEqual(f, before);
});

test('later pages cannot choose owners again and retain the immutable previous progression prefix', () => {
  const f = fixture(), raw = answer(f);
  const prefix = normalizeDirectorFilmProgression({ speechOwnership: raw.speechOwnership, entries: raw.entries.slice(0, 3) }, f.project, f.allocation);
  const scope = directorFilmProgressionScope(f.project, f.allocation, { previous: prefix, contextTokens: 16384 });
  const suffix = answer(f, 3); suffix.entries[0].speechAssignments = [{ sourceIndex: 0, characterId: 'faye' }];
  const prefixBefore = clone(prefix), suffixBefore = clone(suffix);
  assert.throws(() => normalizeDirectorFilmProgression(suffix, f.project, f.allocation, { previous: prefix, scope }),
    /speechAssignments is not expected/);
  assert.deepEqual(prefix, prefixBefore); assert.deepEqual(suffix, suffixBefore);
  const correction = (() => { try { normalizeDirectorFilmProgression(suffix, f.project, f.allocation, { previous: prefix, scope }); }
    catch (error) { return error.message; } })();
  const repair = payload(directorFilmProgressionScope(f.project, f.allocation, { previous: prefix, contextTokens: 16384, correction }));
  assert.equal(repair.originalStory.script, f.project.story.script);
  assert.deepEqual(repair.sourceSpeech, prefix.sourceSpeech); assert.deepEqual(repair.previousEntries, prefix.entries);
  assert.deepEqual(repair.fixedSpeechOwnership, prefix.speechOwnership);
  assert.equal(scope.schema.properties.speechOwnership, undefined);
  assert.deepEqual(repair.requestedEntries, scope ? payload(scope).requestedEntries : []);
  assert.equal(repair.correction, correction);
});

test('large output is paged with the whole story and exact prior prefix retained', () => {
  const f = fixture(28), scope = directorFilmProgressionScope(f.project, f.allocation, { contextTokens: 16384 });
  assert.equal(scope.startIndex, 0); assert.ok(scope.endIndex < 28); assert.equal(scope.complete, false);
  const prefix = normalizeDirectorFilmProgression(answer(f, 0, scope.endIndex), f.project, f.allocation, { scope });
  const next = directorFilmProgressionScope(f.project, f.allocation, { contextTokens: 16384, previous: prefix });
  const request = payload(next);
  assert.equal(next.startIndex, scope.endIndex); assert.deepEqual(request.previousEntries, prefix.entries);
  assert.equal(request.originalStory.script, f.project.story.script); assert.equal(request.slots.length, 28);
  const before = clone(prefix);
  const appended = normalizeDirectorFilmProgression(answer(f, next.startIndex, next.endIndex), f.project, f.allocation, { previous: prefix, scope: next });
  assert.deepEqual(appended.entries.slice(0, prefix.entries.length), before.entries); assert.deepEqual(prefix, before);
});

test('a suffix rewrite accepts the exact prefix of a complete map but not a stale authority', () => {
  const f = fixture(), map = normalizeDirectorFilmProgression(answer(f), f.project, f.allocation);
  const prefix = { ...clone(map), entries: clone(map.entries.slice(0, 3)), complete: false };
  const scope = directorFilmProgressionScope(f.project, f.allocation, { previous: prefix, contextTokens: 16384 });
  const completed = normalizeDirectorFilmProgression(answer(f, 3), f.project, f.allocation, { previous: prefix, scope });
  assert.deepEqual(completed.entries.slice(0, 3), map.entries.slice(0, 3));
  f.project.story.script += ' A later change.';
  assert.throws(() => directorFilmProgressionScope(f.project, f.allocation, { previous: prefix }), /unchanged current progression/);
});

test('human scripts, comments and changed generated events remain complete and bind map currentness', () => {
  const f = fixture(); f.project.script = 'FAYE\nKeep my exact authored line.\n';
  f.project.comments = [{ id: 'comment', text: 'Preserve this complete manual direction.', status: 'pending' }];
  const original = { id: 'old-event', description: 'Old generated event.', dialogue: [] };
  f.project.story.storyboard = { generatedEvents: [clone(original), { id: 'removed-event', description: 'Removed event.' }] };
  f.project.story.beats = [{ ...clone(original), description: 'The complete human-edited scene.', dialogue: [{ characterId: 'faye', text: 'My new exact line.', delivery: '' }] }];
  const scope = directorFilmProgressionScope(f.project, f.allocation, { contextTokens: 16384 }), request = payload(scope);
  assert.equal(request.userAuthority.script, f.project.script); assert.deepEqual(request.userAuthority.comments, f.project.comments);
  assert.deepEqual(request.humanEventDirections.events, f.project.story.beats);
  assert.deepEqual(request.humanEventDirections.removedEventIds, ['removed-event']);
  const map = normalizeDirectorFilmProgression(answer(f), f.project, f.allocation);
  assert.equal(directorFilmProgressionCurrent(f.project, f.allocation, map), true);
  f.project.comments[0].text += ' Changed.';
  assert.equal(directorFilmProgressionCurrent(f.project, f.allocation, map), false);
});

test('generated event archives do not become a new whole-story source on retry', () => {
  const f = fixture(), generated = [{ id: 'generated-event', description: 'An old automatic expansion.', dialogue: [] }];
  f.project.story.storyboard = { generatedEvents: clone(generated) }; f.project.story.beats = clone(generated);
  const scope = directorFilmProgressionScope(f.project, f.allocation, { contextTokens: 16384 });
  assert.equal(payload(scope).humanEventDirections, undefined);
  const map = normalizeDirectorFilmProgression(answer(f), f.project, f.allocation);
  f.project.story.productionScript = 'A previous allocated production script.';
  f.project.story.storyboard.progressionPlan = clone(map);
  assert.equal(directorFilmProgressionCurrent(f.project, f.allocation, map), true);
});

test('slot order, source binding and request count are structural proof rather than meaning approval', () => {
  const f = fixture(), scope = directorFilmProgressionScope(f.project, f.allocation, { contextTokens: 16384 });
  const shuffled = answer(f); [shuffled.entries[0], shuffled.entries[1]] = [shuffled.entries[1], shuffled.entries[0]];
  assert.throws(() => normalizeDirectorFilmProgression(shuffled, f.project, f.allocation, { scope }), /exact allocated order/);
  assert.throws(() => normalizeDirectorFilmProgression(answer(f, 0, 3), f.project, f.allocation, { scope }), /every requested/);
  f.allocation.shots[0].duration = 11;
  assert.throws(() => directorFilmProgressionScope(f.project, f.allocation), /contiguous/);
});

test('context overflow retains every source character and reports truthful admission failure', () => {
  const f = fixture(); f.project.story.script = '원본 내용을 그대로 보존합니다. '.repeat(2000);
  const before = clone(f);
  assert.throws(() => directorFilmProgressionScope(f.project, f.allocation, { contextTokens: 8192 }), error =>
    error.code === 'director_film_progression_context_too_large' && error.statusCode === 413
      && error.inputTokens > error.inputBudget && /Nothing was truncated/.test(error.message));
  assert.deepEqual(f, before);
});

test('structured upstream repair shares complete duplicate evidence without changing source, fixed prefix or findings', () => {
  const f = fixture(), map = normalizeDirectorFilmProgression(answer(f), f.project, f.allocation);
  const prefix = directorFilmProgressionPrefix(f.project, f.allocation, map, 5);
  const planEvidence = Array.from({ length: 83 }, (_, index) => ({ ref: 'P' + index,
    path: '/plan/shots/' + (index % 6) + '/timedDirection/' + index,
    shotId: f.allocation.shots[index % 6].id,
    value: 'Production witness ' + index + ': The performers develop this independently authored passage with its complete actual direction, exact source requirement and reached consequence retained for independent comparison.' }));
  const sourceCoverage = { sourceRef: 'S0', kind: 'plot', verdict: 'missing',
    source: { text: f.project.story.script }, requiredMeaning: 'Retain the source-defined closing result.', planEvidence };
  const correction = { source: 'independent-production-review', findings: [{ reason: 'The source ending needs a faithful production realization.',
    repairDirection: 'Repair the remaining development and its consequences.', sourceCoverage, sourceEvidence: [clone(sourceCoverage)] }],
    rejectedProgression: map, fixedPrefix: clone(prefix.entries) };
  const before = clone({ f, map, prefix, correction });
  const scope = directorFilmProgressionScope(f.project, f.allocation, { contextTokens: 16384,
    previous: prefix, reassignSpeechOwnership: true, correction });
  const packed = payload(scope), complete = unpackDirectorNarrativePlanFacts(packed);
  assert.equal(packed.packing, 'director-exact-strings-v1');
  assert.match(scope.messages[0].content, /factRef resolves through sharedFacts/);
  assert.deepEqual(complete.correction, correction);
  assert.equal(complete.originalStory.script, f.project.story.script);
  assert.equal(complete.originalStory.endingPrompt, f.project.story.endingPrompt);
  assert.deepEqual(complete.previousEntries, prefix.entries);
  assert.deepEqual(complete.fixedSpeechOwnership, prefix.speechOwnership);
  assert.equal(complete.correction.findings[0].sourceCoverage.planEvidence.length, 83);
  assert.equal(complete.correction.findings[0].sourceEvidence[0].planEvidence.length, 83);
  assert.ok(scope.inputTokens <= scope.inputBudget);
  const output = answer(f, 5); output.speechOwnership = clone(map.speechOwnership);
  const merged = normalizeDirectorFilmProgression(output, f.project, f.allocation, { previous: prefix, scope });
  assert.deepEqual(merged.entries.slice(0, 5), prefix.entries);
  assert.equal(merged.semanticApproval, false); assert.equal(merged.pixelApproval, false);
  assert.deepEqual({ f, map, prefix, correction }, before);
});

test('structured repair keeps literal packing-shaped source objects and still reports an irreducible complete overflow', () => {
  const f = fixture(), map = normalizeDirectorFilmProgression(answer(f), f.project, f.allocation);
  const prefix = directorFilmProgressionPrefix(f.project, f.allocation, map, 5);
  const correction = { literalSourceObject: { factRef: 'A literal source field, not a transport control' },
    observations: Array.from({ length: 400 }, (_, index) => ({ index,
      completeText: 'Exact original observation ' + index + ': ' + String(index).padStart(4, '0') + 'x'.repeat(180) })) };
  const before = clone({ f, map, prefix, correction });
  assert.throws(() => directorFilmProgressionScope(f.project, f.allocation, { contextTokens: 16384,
    previous: prefix, reassignSpeechOwnership: true, correction }), error =>
    error.code === 'director_film_progression_context_too_large' && error.inputTokens > error.inputBudget);
  assert.deepEqual({ f, map, prefix, correction }, before);
});

test('whole-map meaning review supplies the original story and produces an explicitly fallible receipt', () => {
  const f = fixture(), map = normalizeDirectorFilmProgression(answer(f), f.project, f.allocation);
  const scope = directorFilmProgressionReviewScope(f.project, f.allocation, map, { contextTokens: 16384 });
  const request = payload(scope);
  assert.equal(request.originalStory.script, f.project.story.script);
  assert.deepEqual(request.proposedProgression, map.entries);
  const raw = reviewAnswer(map);
  const review = normalizeDirectorFilmProgressionReview(raw,
    f.project, f.allocation, map, { scope });
  assert.equal(review.semanticApproval, false); assert.equal(review.pixelApproval, false);
  assert.equal(review.verdict, 'coherent'); assert.equal(review.revisionInstructions, '');
  assert.equal(review.mapFingerprint, scope.mapFingerprint);
  assert.equal(review.version, 13);
  assert.equal(scope.reviewVersion, 13);
  assert.deepEqual(review.entries[0].trace, raw.entries[0].trace);
  const missingCorrection = clone(raw); missingCorrection.sequence.verdict = 'needs-revision';
  assert.throws(() => normalizeDirectorFilmProgressionReview(missingCorrection,
    f.project, f.allocation, map, { scope }), /constructive revision/);
  const revised = clone(map); revised.entries[3].development = 'The friends finish a new passage.';
  assert.throws(() => normalizeDirectorFilmProgressionReview(raw,
    f.project, f.allocation, revised, { scope }), /proposal or its original authority changed/);
});

test('review reads unchanged neighboring situations before judging and never substitutes its trace for source action', () => {
  const f = fixture(2);
  f.project.story.script = 'Faye carries a paper score from the door to the piano and begins playing.';
  const rawMap = answer(f);
  
  rawMap.entries[0].incoming = 'Faye waits by the door, with a paper score on the nearby table.';
  rawMap.entries[0].development = 'She picks up the score and carries it toward the piano.';
  rawMap.entries[0].result = 'Faye reaches the piano with the score in her hands.';
  rawMap.entries[1].incoming = 'Faye begins again by the door, and the score is on the table.';
  const map = normalizeDirectorFilmProgression(rawMap, f.project, f.allocation), before = clone({ f, map });
  const scope = directorFilmProgressionReviewScope(f.project, f.allocation, map, { contextTokens: 16384 });
  const connections = payload(scope).neighborConnections;
  assert.deepEqual(connections[0], { eventId: 'event_0', previousResult: null,
    nextIncoming: { eventId: 'event_1', incoming: rawMap.entries[1].incoming } });
  assert.deepEqual(connections[1].previousResult, { eventId: 'event_0', result: rawMap.entries[0].result });
  assert.equal(connections[1].nextIncoming, null);
  assert.equal(connections[1].filmEnding, undefined);
  assert.equal(payload(scope).proposedProgression[1].result, rawMap.entries[1].result);
  assert.notEqual(payload(scope).proposedProgression[1].result, f.project.story.endingPrompt);
  assert.equal(payload(scope).originalStory.endingPrompt, f.project.story.endingPrompt);
  assert.match(scope.messages[0].content, /not evidence that this proposal reached it/);
  assert.equal(scope.schema.properties.sequence.description.includes('complete ordered film'), true);
  assert.equal(scope.schema.properties.entries.items.properties.progression.description.includes('Whole-story coverage'), true);
  // Protocol fixture only: an independent native run is needed to establish
  // whether a model actually notices this reset.
  const critic = reviewAnswer(map);
  critic.entries[0].trace.nextOpening = 'The next entry resets Faye and the score to their earlier positions.';
  critic.entries[0].progression = judgment('needs-revision', 'Start the next event from Faye at the piano holding the score, or direct a motivated transition.');
  const review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map, { scope });
  const repair = directorFilmProgressionRepairProposal(f.project, f.allocation, map, review);
  assert.deepEqual(repair.writerFindings[0].trace, critic.entries[0].trace);
  assert.equal(repair.writerFindings[0].traceAuthority, 'fallible-reviewer-interpretation');
  assert.equal(repair.requiresMeaningReview, true); assert.equal(repair.requiresWriter, true);
  assert.deepEqual(repair.proposal, map, 'Critic prose cannot silently replace the proposed film.');
  assert.deepEqual({ f, map }, before);
});

test('a meaningful atmospheric hold uses the same trace without adding bodies or motion requirements', () => {
  const f = fixture(1); f.project.story.characters = [];
  f.project.story.script = 'After the rain, the empty valley rests in soft dawn light.';
  const rawMap = answer(f); Object.assign(rawMap.entries[0], { incoming: 'An empty valley rests after rain.',
    development: 'The quiet view holds as dawn light slowly brightens the clouds.',
    result: 'The valley remains still under the soft dawn light.', characterIds: [] });
  const map = normalizeDirectorFilmProgression(rawMap, f.project, f.allocation), critic = reviewAnswer(map);
  const review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map);
  assert.deepEqual(review.entries[0].trace, critic.entries[0].trace);
  assert.deepEqual(review.entries[0].participantIds, []);
  assert.equal(review.verdict, 'coherent'); assert.equal(review.pixelApproval, false);
});

test('old or empty traces and stale review schemas cannot be reused as current meaning reviews', () => {
  const f = fixture(), map = normalizeDirectorFilmProgression(answer(f), f.project, f.allocation);
  const scope = directorFilmProgressionReviewScope(f.project, f.allocation, map, { contextTokens: 16384 });
  const critic = reviewAnswer(map), withoutTrace = clone(critic); delete withoutTrace.entries[0].trace;
  assert.throws(() => normalizeDirectorFilmProgressionReview(withoutTrace, f.project, f.allocation, map), /trace/);
  const emptyTrace = clone(critic); emptyTrace.entries[0].trace.change = ' ';
  assert.throws(() => normalizeDirectorFilmProgressionReview(emptyTrace, f.project, f.allocation, map), /Trace the actual/);
  assert.throws(() => normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map,
    { scope: { ...scope, reviewVersion: 2 } }), /authority changed/);
  const review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map, { scope });
  const oldReview = clone(review); oldReview.version = 2;
  assert.throws(() => directorFilmProgressionRepairProposal(f.project, f.allocation, map, oldReview), /complete current typed review/);
});

test('an overcrowded first filming beat and an unnamed receiver are corrected across the full minute without changing the source story', () => {
  const f = fixture(), source = 'Jin discovers a repeating signal at the observatory. She carries a receiver to the roof. '
    + 'A visiting engineer brings an adapter, and she accepts it. Together they connect the receiver and align the antenna. '
    + 'The signal settles into a clear pattern, and they celebrate their discovery.';
  f.project.story = { title: 'A signal together', synopsis: 'Two collaborators turn a faint signal into a shared discovery.',
    bible: 'Jin is an astronomer. The visiting engineer is Rao, her technical collaborator.', script: source,
    endingPrompt: 'Jin and Rao hear the clear repeating signal together.',
    characters: [{ id: 'jin', name: 'Jin', appearance: 'An astronomer in a blue coat.' },
      { id: 'rao', name: 'Rao', appearance: 'The visiting engineer carrying a small adapter.' }],
    locations: [{ id: 'observatory', name: 'Observatory', description: 'The receiver station and its adjoining roof antenna.' }],
    pipeline: 'narrative-first-v1', beats: [{ id: 'narrative_whole', description: 'The complete discovery story.' }] };
  const entries = f.allocation.shots.map((slot, index) => ({ eventId: slot.beatId,
    incoming: index ? 'The clear signal has already been discovered.' : 'Jin notices a faint pattern on the receiver.',
    development: index ? 'Jin reflects on the discovery.'
      : 'Jin discovers the signal, carries the receiver to the roof, meets the visiting engineer, accepts his adapter, aligns the antenna and celebrates.',
    result: 'The clear signal has been discovered.', characterIds: ['jin'], locationId: 'observatory', newDialogue: [] }));
  const map = normalizeDirectorFilmProgression({ speechOwnership: {}, entries }, f.project, f.allocation), before = clone({ f, map });
  const scope = directorFilmProgressionReviewScope(f.project, f.allocation, map, { contextTokens: 16384 }), request = payload(scope);
  assert.equal(request.originalStory.script, source); assert.equal(request.originalStory.bible, f.project.story.bible);
  assert.deepEqual(request.slots.map(slot => slot.duration), Array(6).fill(10));
  assert.equal(request.proposedProgression[0].development, entries[0].development);
  assert.deepEqual(request.proposedProgression[0].characterIds, ['jin']);
  assert.deepEqual(Object.keys(scope.schema.properties), ['entries', 'speech', 'deliveries', 'sequenceTrace', 'sequence', 'summary'], 'The critic reads actual deliveries and source/film evidence before its aggregate film verdict.');
  assert.deepEqual(Object.keys(scope.schema.properties.entries.items.properties),
    ['eventId', 'trace', 'progression', 'casting', 'participantIds']);
  assert.deepEqual(Object.keys(scope.schema.properties.entries.items.properties.trace.properties),
    ['opening', 'change', 'closing', 'nextOpening']);
  assert.equal(scope.schema.properties.entries.items.properties.progression.$ref, '#/$defs/judgment');
  assert.ok(scope.schema.$defs.judgment.oneOf.every(branch =>
    JSON.stringify(Object.keys(branch.properties)) === JSON.stringify(['reason', 'verdict', 'revisionInstructions'])));
  const critic = reviewAnswer(map);
  critic.entries[0].progression = { reason: 'A discovery, roof journey, encounter, adapter exchange and alignment share ten seconds while later slots only reflect.',
    verdict: 'needs-revision', revisionInstructions: 'Distribute discovery, travel, encounter, connection, alignment and reached discovery across the six allocated filming beats.' };
  critic.entries[0].casting.reason = 'Jin receives an adapter from the visiting engineer; the bible identifies that performing counterpart as Rao.';
  critic.entries[0].participantIds = ['jin', 'rao'];
  critic.sequence = { reason: 'The first slot performs the whole plot and leaves five repeated reflections.', verdict: 'needs-revision',
    revisionInstructions: 'Let each following ten-second beat perform the next causal development from the previous reached result.' };
  const review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map, { scope });
  assert.equal(review.verdict, 'needs-revision');
  assert.deepEqual(review.derivedFindings.map(row => row.kind), ['participant-meaning-disagreement']);
  const repair = directorFilmProgressionRepairProposal(f.project, f.allocation, map, review);
  assert.equal(repair.requiresWriter, true); assert.equal(repair.requiresMeaningReview, true);
  assert.deepEqual(repair.proposal.entries[0].characterIds, ['jin', 'rao']);
  assert.equal(repair.proposal.entries[0].development, map.entries[0].development, 'A critic-derived identity correction does not pretend to rewrite the overcrowded action.');
  const rewrite = directorFilmProgressionScope(f.project, f.allocation, { contextTokens: 16384, correction: review.revisionInstructions });
  assert.equal(payload(rewrite).originalStory.script, source); assert.deepEqual(payload(rewrite).slots, request.slots);
  const developments = ['Jin tunes the receiver until a faint repeating signal becomes readable.',
    'Jin carries the receiver up the adjoining stairs and reaches the roof antenna.',
    'The visiting engineer offers an adapter, and Jin accepts it beside the receiver.',
    'Jin and the engineer connect the adapter between receiver and antenna.',
    'They align the antenna together until the repeating signal settles into a clear pattern.',
    'Jin and the engineer listen to the clear signal and celebrate their discovery.'];
  const results = ['Jin has identified the repeating signal.', 'Jin and the receiver are beside the roof antenna.',
    'Jin holds the adapter beside the engineer and receiver.', 'The receiver is connected to the antenna.',
    'Both collaborators hear the clear repeating signal.', f.project.story.endingPrompt];
  const corrected = normalizeDirectorFilmProgression({ speechOwnership: {}, entries: entries.map((entry, index) => ({ ...entry,
    incoming: index ? results[index - 1] : entry.incoming, development: developments[index], result: results[index],
    characterIds: index < 2 ? ['jin'] : ['jin', 'rao'] })) }, f.project, f.allocation, { scope: rewrite });
  const recheckScope = directorFilmProgressionReviewScope(f.project, f.allocation, corrected, { contextTokens: 16384 });
  assert.deepEqual(payload(recheckScope).proposedProgression.map(entry => entry.development), developments);
  assert.equal(payload(recheckScope).originalStory.script, source);
  assert.notEqual(recheckScope.mapFingerprint, review.mapFingerprint);
  assert.equal(corrected.semanticApproval, false); assert.equal(corrected.pixelApproval, false);
  assert.deepEqual({ f, map }, before, 'The rejected proposal and exact original story remain available; corrected production is a new fallible proposal.');
});

test('a coherent typed judgment cannot simultaneously require a correction', () => {
  const f = fixture(), map = normalizeDirectorFilmProgression(answer(f), f.project, f.allocation), raw = reviewAnswer(map);
  raw.entries[0].casting.revisionInstructions = 'Use the correct person for this event.';
  assert.throws(() => normalizeDirectorFilmProgressionReview(raw, f.project, f.allocation, map), /coherent judgment has no required changes/);
});

test('the native review scope constrains every verdict with complete disjoint one-hop correction records', () => {
  const f = fixture(), map = normalizeDirectorFilmProgression(answer(f), f.project, f.allocation), before = clone({ f, map });
  const scope = directorFilmProgressionReviewScope(f.project, f.allocation, map, { contextTokens: 16384 });
  const definition = scope.schema.$defs.judgment;
  assert.deepEqual(Object.keys(definition), ['oneOf']); assert.equal(definition.oneOf.length, 2);
  for (const branch of definition.oneOf) {
    assert.equal(branch.type, 'object'); assert.equal(branch.additionalProperties, false);
    assert.deepEqual(branch.required, ['reason', 'verdict', 'revisionInstructions']);
    assert.deepEqual(Object.keys(branch.properties), branch.required);
    assert.equal(branch.properties.reason.minLength, 1); assert.equal(branch.properties.reason.maxLength, 220);
    assert.equal(JSON.stringify(branch).includes('$ref'), false, 'The native definition has no unsupported reference chain.');
  }
  assert.deepEqual(definition.oneOf[0].properties.verdict.enum, ['coherent']);
  assert.deepEqual(definition.oneOf[0].properties.revisionInstructions.enum, ['']);
  assert.deepEqual(definition.oneOf[1].properties.verdict.enum, ['needs-revision', 'uncertain']);
  assert.equal(definition.oneOf[1].properties.revisionInstructions.minLength, 1);
  assert.equal(definition.oneOf[1].properties.revisionInstructions.maxLength, 300);
  for (const field of [scope.schema.properties.entries.items.properties.progression,
    scope.schema.properties.entries.items.properties.casting, ...Object.values(scope.schema.properties.speech.properties).map(row => row.properties.comparison),
    ...scope.schema.properties.deliveries.items.oneOf.map(row => row.properties.comparison),
    scope.schema.properties.sequence]) assert.equal(field.$ref, '#/$defs/judgment');
  assert.equal(scope.schema.properties.entries.items.properties.progression.description, 'This beat, seconds and neighbor links. Whole-story coverage: sequence.');
  assert.equal(scope.schema.properties.sequence.description, 'The complete ordered film: coverage and redistribution.');
  assert.match(scope.messages[0].content, /Each progression judgment evaluates this selected beat's incoming situation, performed development, reached result, readable duration and actual adjacent links/);
  assert.match(scope.messages[0].content, /sequence owns whole-film coverage/);
  assert.equal(scope.maxTokens, 4096); assert.ok(scope.inputTokens <= scope.inputBudget);
  assert.ok(scope.inputTokens + scope.maxTokens + scope.schemaTokens + 512 <= scope.contextTokens);
  assert.deepEqual({ f, map }, before, 'Grammar changes preserve the complete source and fallible proposal.');
});

test('native progression transport rejects conflicting correction metadata without discarding it or changing a verdict', () => {
  const f = fixture(), map = normalizeDirectorFilmProgression(answer(f), f.project, f.allocation);
  const scope = directorFilmProgressionReviewScope(f.project, f.allocation, map, { contextTokens: 16384 });
  const rows = value => [...value.entries.flatMap(entry => [entry.progression, entry.casting]),
    ...Object.values(value.speech).flatMap(line => [line.comparison, line.temporalTrace.chronology]), ...value.deliveries.map(line => line.comparison), value.sequence];
  const schemaBefore = clone(scope.schema), count = rows(reviewAnswer(map)).length;
  for (let index = 0; index < count; index++) {
    for (const [verdict, correction] of [['coherent', 'No correction needed.'], ['coherent', ' '],
      ['needs-revision', ''], ['uncertain', '']]) {
      const raw = reviewAnswer(map); Object.assign(rows(raw)[index], { verdict, revisionInstructions: correction });
      const before = clone(raw);
      assert.throws(() => validateLocalAiOutput(raw, scope.schema), { code: 'invalid-ai-output' });
      assert.deepEqual(raw, before, 'A conflicting answer stays exact; validation never supplies an approval.');
    }
    for (const verdict of ['needs-revision', 'uncertain']) {
      const raw = reviewAnswer(map); Object.assign(rows(raw)[index], { verdict,
        revisionInstructions: 'Clarify the proposed development and carry its actual consequence into the next event. 한글 원문 Ω' });
      const before = clone(raw);
      assert.equal(validateLocalAiOutput(raw, scope.schema), raw);
      const reviewed = normalizeDirectorFilmProgressionReview(raw, f.project, f.allocation, map, { scope });
      assert.equal(reviewed.verdict, 'needs-revision');
      assert.deepEqual(rows(reviewed)[index], rows(before)[index], 'Constructive corrections and evidence survive normalization exactly.');
      assert.equal(reviewed.semanticApproval, false); assert.equal(reviewed.pixelApproval, false);
      assert.deepEqual(raw, before);
    }
  }
  assert.equal(validateLocalAiOutput(reviewAnswer(map), scope.schema).sequence.revisionInstructions, '');
  assert.deepEqual(scope.schema, schemaBefore, 'The complete shared union is the actual transport schema, never expanded or mutated.');
});

test('structural review normalization diagnoses correction conflicts and rejects whitespace-only required revisions', () => {
  const f = fixture(), map = normalizeDirectorFilmProgression(answer(f), f.project, f.allocation);
  for (const verdict of ['needs-revision', 'uncertain']) {
    const raw = reviewAnswer(map); Object.assign(raw.sequence, { verdict, revisionInstructions: ' \t ' });
    const before = clone(raw);
    assert.throws(() => normalizeDirectorFilmProgressionReview(raw, f.project, f.allocation, map), /constructive revision/);
    assert.deepEqual(raw, before);
  }
});

test('independent source attribution disagreement requests map repair without inventing a source speaker in code', () => {
  const f = fixture(2); f.project.story.script = 'Faye waits beside Milo. “We made it,” he says. She answers with a smile.';
  const value = answer(f); own(value, 0, 0, 'faye');
  const map = normalizeDirectorFilmProgression(value, f.project, f.allocation), raw = reviewAnswer(map), before = clone({ f, map, raw });
  assert.equal(map.sourceSpeech[0].characterId, null);
  raw.speech[0].speakerId = 'milo';
  raw.speech[0].comparison.reason = 'The source speech is attributed to the other registered participant; the proposed speaker differs.';
  const review = normalizeDirectorFilmProgressionReview(raw, f.project, f.allocation, map);
  assert.equal(review.verdict, 'needs-revision'); assert.equal(review.semanticApproval, false);
  assert.deepEqual(review.derivedFindings[0].proposedAssignment, { eventId: 'event_0', characterId: 'faye' });
  assert.deepEqual(review.derivedFindings[0].interpretedAssignment, { eventId: 'event_0', characterId: 'milo' });
  assert.match(review.revisionInstructions, /Assign original speech occurrence 0/);
  assert.equal(review.speech[0].sourceEvidence.text, 'We made it,');
  for (const witness of Object.values(review.speech[0].sourceEvidence.sourceContext))
    assert.equal(witness.text, f.project.story.script.slice(witness.startOffset, witness.endOffset));
  assert.ok(review.speech[0].sourceEvidence.sourceContext.after.text.includes('he says'));
  assert.deepEqual(f, before.f); assert.deepEqual(map, before.map);
  assert.deepEqual(review.speech[0].proposedAssignment, { eventId: 'event_0', characterId: 'faye' });
});

test('source moment and participant interpretations are compared with the exact proposal', () => {
  const f = fixture(), map = normalizeDirectorFilmProgression(answer(f), f.project, f.allocation), raw = reviewAnswer(map);
  raw.speech[0].eventId = 'event_2';
  raw.entries[0].participantIds = ['faye'];
  const review = normalizeDirectorFilmProgressionReview(raw, f.project, f.allocation, map);
  assert.equal(review.verdict, 'needs-revision');
  assert.deepEqual(review.derivedFindings.map(row => row.kind), ['participant-meaning-disagreement', 'speech-meaning-disagreement']);
  assert.match(review.revisionInstructions, /event_2/);
});

test('typed review covers each current event and source occurrence exactly once in order', () => {
  const f = fixture(), map = normalizeDirectorFilmProgression(answer(f), f.project, f.allocation), raw = reviewAnswer(map);
  const duplicateEvent = clone(raw); duplicateEvent.entries[1].eventId = duplicateEvent.entries[0].eventId;
  assert.throws(() => normalizeDirectorFilmProgressionReview(duplicateEvent, f.project, f.allocation, map), /event once/);
  const reversedSource = clone(raw); reversedSource.speech = Object.fromEntries(Object.entries(raw.speech).reverse());
  assert.deepEqual(normalizeDirectorFilmProgressionReview(reversedSource, f.project, f.allocation, map).speech.map(row => row.sourceIndex), [0, 1]);
  const mismatchedSource = clone(raw); mismatchedSource.speech['0'].sourceIndex = 1;
  assert.throws(() => normalizeDirectorFilmProgressionReview(mismatchedSource, f.project, f.allocation, map), /source order/);
  const unknownActor = clone(raw); unknownActor.speech[0].speakerId = 'unregistered';
  assert.throws(() => normalizeDirectorFilmProgressionReview(unknownActor, f.project, f.allocation, map), /allowed choices/);
});

test('native source review keys preserve distinct identical quotations and exact evidence without inferring their roles', () => {
  const f = fixture(2);
  f.project.story.script = 'A label reads "Again." Faye reaches the console and says "Again." The console restarts.';
  const proposal = answer(f); own(proposal, 1, 1, 'faye');
  const map = normalizeDirectorFilmProgression(proposal, f.project, f.allocation), before = clone({ f, map });
  const scope = directorFilmProgressionReviewScope(f.project, f.allocation, map, { contextTokens: 16384 });
  const raw = reviewAnswer(map), rawBefore = clone(raw), native = scope.schema.properties.speech;
  assert.equal(native.type, 'object'); assert.equal(native.additionalProperties, false);
  assert.deepEqual(native.required, ['0', '1']); assert.deepEqual(Object.keys(native.properties), ['0', '1']);
  assert.deepEqual(map.sourceSpeech.map(row => row.text), ['Again.', 'Again.']);
  assert.notEqual(map.sourceSpeech[0].startOffset, map.sourceSpeech[1].startOffset);
  validateLocalAiOutput(raw, scope.schema);
  const reviewed = normalizeDirectorFilmProgressionReview(raw, f.project, f.allocation, map, { scope });
  assert.deepEqual(reviewed.speech.map(row => [row.sourceIndex, row.usage, row.eventId]), [[0, 'context', null], [1, 'spoken', 'event_1']]);
  for (const row of reviewed.speech) {
    const { sourceEvidence, temporalSourceEvidence, proposedAssignment, ...authored } = row;
    assert.deepEqual(authored, raw.speech[String(row.sourceIndex)]);
    assert.deepEqual(sourceEvidence.sourceContext, payload(scope).speechComparisons[row.sourceIndex].sourceContext);
  }
  assert.deepEqual(raw, rawBefore); assert.deepEqual({ f, map }, before);
  assert.equal(reviewed.semanticApproval, false); assert.equal(reviewed.pixelApproval, false);
});

test('native source review rejects absent, invented or misaddressed keys and keeps real negative judgments', () => {
  const f = fixture(2), map = normalizeDirectorFilmProgression(answer(f), f.project, f.allocation);
  const scope = directorFilmProgressionReviewScope(f.project, f.allocation, map, { contextTokens: 16384 }), raw = reviewAnswer(map);
  for (const edit of [value => { delete value.speech['0']; }, value => { value.speech['2'] = clone(value.speech['0']); },
    value => { value.speech['0'].sourceIndex = 1; }, value => { value.speech['0'].temporalEvidence.sourceOccurrenceRef = 'U1'; }]) {
    const changed = clone(raw); edit(changed);
    assert.throws(() => validateLocalAiOutput(changed, scope.schema), { code: 'invalid-ai-output' });
    assert.throws(() => normalizeDirectorFilmProgressionReview(changed, f.project, f.allocation, map, { scope }));
  }
  const oldArray = { ...clone(raw), speech: Object.values(raw.speech).reverse() }, untouched = clone(oldArray);
  assert.throws(() => normalizeDirectorFilmProgressionReview(oldArray, f.project, f.allocation, map, { scope }), /invalid type/);
  assert.deepEqual(oldArray, untouched, 'An invalid old native shape is neither reordered nor repaired by normalization.');
  raw.speech['1'].temporalTrace.chronology = judgment('needs-revision', 'Return this original occurrence to its source-described moment.');
  validateLocalAiOutput(raw, scope.schema);
  const review = normalizeDirectorFilmProgressionReview(raw, f.project, f.allocation, map, { scope });
  assert.equal(review.verdict, 'needs-revision');
  assert.deepEqual(review.speech[1].temporalTrace.chronology, raw.speech['1'].temporalTrace.chronology);
  assert.equal(review.semanticApproval, false); assert.equal(review.pixelApproval, false);
});

test('uncertain source interpretations remain actionable uncertainty, not a metadata pass', () => {
  const f = fixture(1); f.project.story.script = 'A written phrase appears: “Welcome”.';
  const value = answer(f);
  const map = normalizeDirectorFilmProgression(value, f.project, f.allocation), raw = reviewAnswer(map);
  raw.speech[0].usage = 'uncertain'; raw.speech[0].comparison = judgment('uncertain', 'Clarify whether this quoted phrase is visible lettering or performed speech.');
  const review = normalizeDirectorFilmProgressionReview(raw, f.project, f.allocation, map);
  assert.equal(review.verdict, 'needs-revision'); assert.match(review.revisionInstructions, /Clarify/);
  assert.equal(review.speech[0].usage, 'uncertain'); assert.deepEqual(map.entries[0].dialogue, []);
});

test('a nonhuman map needs no artificial participants or speech judgments', () => {
  const f = fixture(2); f.project.story.characters = []; f.project.story.script = 'Clouds part. Light reaches the valley.';
  const value = answer(f); value.entries.forEach(entry => { entry.characterIds = []; });
  const map = normalizeDirectorFilmProgression(value, f.project, f.allocation), raw = reviewAnswer(map);
  const review = normalizeDirectorFilmProgressionReview(raw, f.project, f.allocation, map);
  assert.deepEqual(review.speech, []); assert.equal(review.verdict, 'coherent'); assert.deepEqual(review.derivedFindings, []);
});

test('an assigned source speaker missing from both participant lists receives semantic-repair feedback', () => {
  const f = fixture(), rawMap = answer(f); rawMap.entries[1].characterIds = ['milo'];
  const map = normalizeDirectorFilmProgression(rawMap, f.project, f.allocation), rawReview = reviewAnswer(map);
  const before = clone({ map, rawReview });
  const review = normalizeDirectorFilmProgressionReview(rawReview, f.project, f.allocation, map);
  assert.equal(review.verdict, 'needs-revision');
  assert.deepEqual(review.derivedFindings.map(row => row.kind), ['delivery-participant-disagreement']);
  assert.deepEqual(review.derivedFindings[0].missingProposedParticipantIds, ['faye']);
  assert.deepEqual(review.derivedFindings[0].missingInterpretedParticipantIds, ['faye']);
  assert.match(review.revisionInstructions, /offscreen or remote/);
  assert.match(review.revisionInstructions, /without requiring opening-image visibility or physical presence/);
  assert.deepEqual(map, before.map); assert.deepEqual(rawReview, before.rawReview);
});

test('offscreen original and new speech remain valid with event-wide participants; narrator adds no actor', () => {
  const f = fixture(2); f.project.story.script = 'MILO\n(through a telephone speaker)\nI can hear the melody.\n';
  const rawMap = answer(f);
  
  own(rawMap, 0, 0, 'milo');
  rawMap.entries[0].incoming = 'Faye is alone in the visible studio, receiving Milo remotely by telephone.';
  rawMap.entries[0].characterIds = ['faye', 'milo'];
  rawMap.entries[1].newDialogue = [{ characterId: '', text: 'The sound bridges their distance.', delivery: 'Narration.' }];
  const map = normalizeDirectorFilmProgression(rawMap, f.project, f.allocation), review = normalizeDirectorFilmProgressionReview(
    reviewAnswer(map), f.project, f.allocation, map);
  assert.equal(review.verdict, 'coherent'); assert.deepEqual(review.derivedFindings, []);
  assert.match(map.entries[0].incoming, /alone in the visible studio/);
  const missingNewSpeaker = clone(rawMap); missingNewSpeaker.entries[1].characterIds = ['faye'];
  missingNewSpeaker.entries[1].newDialogue = [{ characterId: 'milo', text: 'We can play together from here.', delivery: 'From the telephone.' }];
  const newMap = normalizeDirectorFilmProgression(missingNewSpeaker, f.project, f.allocation);
  const newReview = normalizeDirectorFilmProgressionReview(reviewAnswer(newMap), f.project, f.allocation, newMap);
  assert.equal(newReview.verdict, 'needs-revision');
  assert.deepEqual(newReview.derivedFindings[0].deliverySpeakerIds, ['milo']);
});

test('a typed attribution repair constructs a fresh exact proposal and still requires independent meaning review', () => {
  const f = fixture(3); f.project.story.script = 'Faye hears a knock. Milo arrives with a photograph. “We made it,” he says. They sit together.';
  const raw = answer(f); raw.entries.forEach(entry => { entry.characterIds = ['faye']; });
  own(raw, 0, 0, 'faye');
  const map = normalizeDirectorFilmProgression(raw, f.project, f.allocation), critic = reviewAnswer(map);
  critic.speech[0].speakerId = 'milo'; critic.speech[0].eventId = 'event_1';
  const review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map), before = clone({ f, map, review });
  const repaired = directorFilmProgressionRepairProposal(f.project, f.allocation, map, review);
  assert.equal(repaired.requiresWriter, false); assert.equal(repaired.requiresMeaningReview, true);
  assert.deepEqual(repaired.unresolved, []); assert.equal(repaired.proposal.semanticApproval, false);
  assert.equal(repaired.proposal.pixelApproval, false); assert.equal(repaired.semanticApproval, false);
  assert.deepEqual(repaired.proposal.entries[0].dialogue, []);
  assert.deepEqual(repaired.proposal.entries[1].dialogue, [{ characterId: 'milo', text: 'We made it,', delivery: '' }]);
  assert.deepEqual(repaired.proposal.entries[1].characterIds, ['faye', 'milo']);
  assert.deepEqual(repaired.proposal.sourceSpeech, map.sourceSpeech);
  assert.deepEqual(repaired.proposal.entries.map(({ incoming, development, result }) => ({ incoming, development, result })),
    map.entries.map(({ incoming, development, result }) => ({ incoming, development, result })));
  assert.equal(repaired.changes.length, 2); assert.deepEqual({ f, map, review }, before);
  const rechecked = normalizeDirectorFilmProgressionReview(reviewAnswer(repaired.proposal), f.project, f.allocation, repaired.proposal);
  assert.equal(rechecked.verdict, 'coherent'); assert.equal(rechecked.semanticApproval, false);
  assert.notEqual(rechecked.mapFingerprint, review.mapFingerprint);
});

test('the actual completed prefix stays exact and conflicting criticism remains unresolved', () => {
  const f = fixture(), map = normalizeDirectorFilmProgression(answer(f), f.project, f.allocation), critic = reviewAnswer(map);
  critic.speech[0].eventId = 'event_3'; critic.entries[0].participantIds = ['faye'];
  const review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map);
  const repaired = directorFilmProgressionRepairProposal(f.project, f.allocation, map, review, { prefixLength: 2 });
  assert.deepEqual(repaired.proposal.entries.slice(0, 2), map.entries.slice(0, 2));
  assert.deepEqual(repaired.unresolved.map(row => row.kind), ['fixed-prefix-speech-conflict', 'fixed-prefix-participant-conflict']);
  assert.equal(repaired.requiresWriter, true); assert.equal(repaired.requiresMeaningReview, true);
  assert.throws(() => directorFilmProgressionRepairProposal(f.project, f.allocation, map, review, { prefixLength: 7 }), /actual fixed prefix/);
});

test('contradictory critic event placements never reorder exact original speech occurrences', () => {
  const f = fixture(), map = normalizeDirectorFilmProgression(answer(f), f.project, f.allocation), critic = reviewAnswer(map);
  critic.speech[0].eventId = 'event_5'; critic.speech[1].eventId = 'event_0';
  const review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map);
  const repaired = directorFilmProgressionRepairProposal(f.project, f.allocation, map, review);
  assert.deepEqual(repaired.proposal.entries.map(row => row.speechAssignments), map.entries.map(row => row.speechAssignments));
  assert.equal(repaired.unresolved.length, 2); assert.ok(repaired.unresolved.every(row => row.kind === 'review-directed-source-order-conflict'));
  assert.deepEqual(repaired.changes, []); assert.equal(repaired.requiresWriter, true);
});

test('typed prose and uncertain criticism remains writer work after mechanically resolved attributes', () => {
  const f = fixture(), map = normalizeDirectorFilmProgression(answer(f), f.project, f.allocation), critic = reviewAnswer(map);
  critic.speech[0].eventId = 'event_2';
  critic.entries[2].progression = judgment('needs-revision', 'Continue the earlier rehearsal rather than restart its introduction.');
  critic.sequence = judgment('uncertain', 'Clarify the transition into the final shared melody.');
  const review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map);
  const repaired = directorFilmProgressionRepairProposal(f.project, f.allocation, map, review);
  assert.equal(repaired.proposal.entries[2].speechAssignments[0].sourceIndex, 0);
  assert.equal(repaired.requiresWriter, true);
  assert.deepEqual(repaired.writerFindings.map(row => row.scope), ['whole-sequence', 'event-progression:event_2']);
  assert.equal(repaired.proposal.entries[2].development, map.entries[2].development);
});

test('context reinterpretation retains its exact source receipt and repeated spoken occurrences remain separate', () => {
  const f = fixture(3); f.project.story.script = 'A written sign reads “Again”. Faye calls “Again”. Later Milo answers “Again”.';
  const raw = answer(f); raw.entries.forEach((entry, index) => own(raw, index, index, 'faye'));
  const map = normalizeDirectorFilmProgression(raw, f.project, f.allocation), critic = reviewAnswer(map);
  critic.speech[0].usage = 'context'; critic.speech[0].speakerId = null; critic.speech[0].eventId = null;
  critic.speech[2].speakerId = 'milo';
  const review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map);
  const repaired = directorFilmProgressionRepairProposal(f.project, f.allocation, map, review);
  assert.deepEqual(repaired.proposal.entries.flatMap(entry => entry.speechAssignments.map(row => row.sourceIndex)), [1, 2]);
  assert.deepEqual(repaired.proposal.entries.flatMap(entry => entry.dialogue.map(row => row.text)), ['Again', 'Again']);
  assert.deepEqual(repaired.proposal.sourceSpeech, map.sourceSpeech); assert.equal(repaired.proposal.sourceSpeech.length, 3);
  assert.equal(repaired.requiresWriter, false);
});

test('nonspoken context may retain a known narrative placement without becoming speech ownership or hiding a negative delivery', () => {
  for (const [contextText, spokenText, addedText] of [
    ['Welcome.', 'You made it.', 'You made it'],
    ['어서 와.', '다시 만났네.', '다시 만났네'],
  ]) {
    const f = fixture(3);
    f.project.story.script = `A sign reads “${contextText}”. The performer says “${spokenText}”. They finish the rehearsal.`;
    const raw = answer(f); own(raw, 1, 2, 'faye');
    raw.entries[2].newDialogue = [{ characterId: 'faye', text: addedText, delivery: '' }];
    const map = normalizeDirectorFilmProgression(raw, f.project, f.allocation), critic = reviewAnswer(map);
    critic.speech[0].eventId = 'event_1';
    critic.deliveries[1].comparison = judgment('needs-revision', 'Revise the optional added line because it repeats the original utterance without a source-supported purpose.');
    const before = clone({ f, map, critic }), scope = directorFilmProgressionReviewScope(f.project, f.allocation, map, { contextTokens: 16384 });
    const review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map, { scope });
    assert.equal(review.verdict, 'needs-revision');
    assert.deepEqual([review.speech[0].usage, review.speech[0].speakerId, review.speech[0].eventId], ['context', null, 'event_1']);
    assert.equal(review.speech[0].proposedAssignment, null);
    assert.equal(review.derivedFindings.length, 0);
    assert.deepEqual(review.deliveries[1].comparison, critic.deliveries[1].comparison);
    assert.equal(review.semanticApproval, false); assert.equal(review.pixelApproval, false);
    const repair = directorFilmProgressionRepairProposal(f.project, f.allocation, map, review);
    assert.deepEqual(repair.proposal.speechOwnership['0'], { usage: 'context', eventId: null, characterId: null });
    assert.deepEqual(repair.proposal.entries.map(entry => entry.speechAssignments), map.entries.map(entry => entry.speechAssignments));
    assert.deepEqual(repair.proposal.entries[1].dialogue, []);
    assert.deepEqual(repair.proposal.entries[2].dialogue.map(line => line.text), [spokenText, addedText]);
    assert.deepEqual(repair.changes, []); assert.equal(repair.requiresWriter, true);
    const focused = directorFilmProgressionRepairScope(f.project, f.allocation, map, review, { contextTokens: 16384 });
    assert.deepEqual(focused.requestedEventIds, ['event_2']);
    assert.equal(writerFindingEvidence(payload(focused))[0].performedDelivery.origin, 'new-proposal');
    assert.deepEqual({ f, map, critic }, before);
    assert.match(scope.schema.properties.speech.properties['0'].properties.eventId.description, /never speech ownership/);
    const unplaced = clone(critic); unplaced.speech[0].eventId = null;
    assert.equal(normalizeDirectorFilmProgressionReview(unplaced, f.project, f.allocation, map).verdict, 'needs-revision');
  }
});

test('context placement admits only known events and no speaker while spoken attribution retains its required identity', () => {
  const f = fixture(3); f.project.story.script = 'A sign reads “Welcome”.\n\nFAYE\nLet us begin.\n';
  const raw = answer(f), map = normalizeDirectorFilmProgression(raw, f.project, f.allocation), critic = reviewAnswer(map);
  critic.speech[0].eventId = 'event_1';
  assert.equal(normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map).speech[0].eventId, 'event_1');
  const unknown = clone(critic); unknown.speech[0].eventId = 'unknown_event';
  assert.throws(() => normalizeDirectorFilmProgressionReview(unknown, f.project, f.allocation, map), /allowed choices/);
  for (const speakerId of ['', 'faye']) {
    const spokenContext = clone(critic); spokenContext.speech[0].speakerId = speakerId;
    assert.throws(() => normalizeDirectorFilmProgressionReview(spokenContext, f.project, f.allocation, map), /no speaker/);
  }
  for (const field of ['speakerId', 'eventId']) {
    const missingSpoken = clone(critic); missingSpoken.speech[1][field] = null;
    assert.throws(() => normalizeDirectorFilmProgressionReview(missingSpoken, f.project, f.allocation, map), /spoken occurrence needs/);
  }
  const erasedExplicitSpeaker = clone(critic); Object.assign(erasedExplicitSpeaker.speech[1], { usage: 'context', speakerId: null });
  assert.throws(() => normalizeDirectorFilmProgressionReview(erasedExplicitSpeaker, f.project, f.allocation, map), /proven explicit original speaker/);
  const oldScope = directorFilmProgressionReviewScope(f.project, f.allocation, map, { contextTokens: 16384 });
  oldScope.reviewVersion = 6;
  assert.throws(() => normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map, { scope: oldScope }), /original authority changed/);
});

test('repair refuses stale or altered reviews and leaves uncertain source attribution unresolved', () => {
  const f = fixture(1); f.project.story.script = 'Faye notices “Welcome”.';
  const raw = answer(f);
  const map = normalizeDirectorFilmProgression(raw, f.project, f.allocation), critic = reviewAnswer(map);
  critic.speech[0].usage = 'uncertain'; critic.speech[0].comparison = judgment('uncertain', 'Determine whether the quotation is heard or appears as lettering.');
  const review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map);
  const repaired = directorFilmProgressionRepairProposal(f.project, f.allocation, map, review);
  assert.equal(repaired.requiresWriter, true); assert.deepEqual(repaired.proposal, map);
  assert.deepEqual(repaired.unresolved.map(row => row.kind), ['uncertain-source-interpretation']);
  const altered = clone(review); altered.speech[0].sourceEvidence.text = 'Different text';
  assert.throws(() => directorFilmProgressionRepairProposal(f.project, f.allocation, map, altered), /complete current typed review/);
  const staleMap = clone(map); staleMap.entries[0].result += ' A changed result.';
  assert.throws(() => directorFilmProgressionRepairProposal(f.project, f.allocation, staleMap, review), /complete current typed review/);
  const staleAuthority = clone(f.project); staleAuthority.idea = 'A changed human direction.';
  assert.throws(() => directorFilmProgressionRepairProposal(staleAuthority, f.allocation, map, review), /complete current proposal/);
});

test('source-occurrence keys select one owner; entries cannot supply a second ownership or copied original text', () => {
  const f = fixture(), scope = directorFilmProgressionScope(f.project, f.allocation, { contextTokens: 16384 });
  assert.deepEqual(scope.schema.properties.speechOwnership.required, ['0', '1']);
  assert.equal(scope.schema.properties.speechOwnership.additionalProperties, false);
  assert.equal(scope.schema.properties.entries.items.properties.speechAssignments, undefined);
  const raw = answer(f), map = normalizeDirectorFilmProgression(raw, f.project, f.allocation, { scope });
  assert.equal(map.version, 2); assert.deepEqual(map.speechOwnership, raw.speechOwnership);
  assert.deepEqual(map.entries.flatMap(entry => entry.speechAssignments.map(line => line.sourceIndex)), [0, 1]);
  assert.equal(JSON.stringify(raw).includes(map.sourceSpeech[0].text), false);
  const extra = clone(raw); extra.speechOwnership['2'] = clone(extra.speechOwnership['0']);
  assert.throws(() => normalizeDirectorFilmProgression(extra, f.project, f.allocation), /speechOwnership.*2.*not expected/);
  const multipleOwners = clone(raw); multipleOwners.speechOwnership['0'].eventId = ['event_1', 'event_2'];
  assert.throws(() => normalizeDirectorFilmProgression(multipleOwners, f.project, f.allocation), /eventId/);
  assert.deepEqual(raw.speechOwnership, map.speechOwnership, 'Invalid answers never edit the accepted proposal or original source.');
});

test('the stored no-input failure shape has five single owners instead of two copies of each occurrence', () => {
  const f = fixture(2);
  f.project.story.script = "Jack rides alone through the desert, the sun beating down on his back. He stops at a dusty roadside diner, sipping coffee and staring at the horizon. A woman walks up to him, her presence both eerie and familiar. 'You're going the wrong way,' she says. Jack looks at her, confused. 'How do you know that?' 'Because I've been there before.' The two sit in silence, the weight of their shared history hanging between them. Jack finally speaks: 'I thought I left that behind.' Elara smiles, 'You never really do.' As the sun sets, they ride off in opposite directions, each carrying the memory of the encounter.";
  f.project.story.characters = [{ id: 'JACK', name: 'Jack' }, { id: 'ELARA', name: 'Elara' }];
  const raw = answer(f), speakers = ['ELARA', 'JACK', 'ELARA', 'JACK', 'ELARA'];
  raw.entries.forEach(entry => { entry.characterIds = ['JACK', 'ELARA']; });
  speakers.forEach((speaker, sourceIndex) => own(raw, sourceIndex, 1, speaker));
  const before = clone(f), map = normalizeDirectorFilmProgression(raw, f.project, f.allocation);
  assert.equal(map.sourceSpeech.length, 5); assert.deepEqual(map.entries[0].speechAssignments, []);
  assert.deepEqual(map.entries[1].speechAssignments.map(line => line.sourceIndex), [0, 1, 2, 3, 4]);
  assert.deepEqual(map.entries[1].dialogue.map(line => line.text), map.sourceSpeech.map(line => line.text));
  assert.deepEqual(map.entries[1].dialogue.map(line => line.characterId), speakers);
  assert.equal(map.semanticApproval, false, 'A structurally single-owned proposal still needs independent narrative review.');
  const duplicate = clone(raw);
  duplicate.entries[0].newDialogue = map.sourceSpeech.slice(3).map((line, index) => ({ characterId: speakers[index + 3], text: line.text, delivery: line.delivery }));
  duplicate.entries[1].newDialogue = map.sourceSpeech.slice(0, 2).map((line, index) => ({ characterId: speakers[index], text: line.text, delivery: line.delivery }));
  const rejected = clone(duplicate);
  assert.throws(() => normalizeDirectorFilmProgression(duplicate, f.project, f.allocation),
    error => error.code === 'director_film_progression_invalid' && error.retryableOutput
      && /event_0.*copies original sourceIndex 3/.test(error.message));
  assert.deepEqual(duplicate, rejected, 'The malformed native answer is retained, never silently deduplicated.');
  assert.equal(directorFilmProgressionCurrent(f.project, f.allocation, map), true);
  assert.deepEqual(f, before);
});

test('new dialogue cannot copy original speech into its own event, another event, another speaker or narration', () => {
  const f = fixture(2), accepted = normalizeDirectorFilmProgression(answer(f), f.project, f.allocation);
  for (const [sourceIndex, eventIndex, characterId, copiedText] of [
    [0, 0, 'faye', '우리 다시 해볼까?'], [0, 1, 'milo', '우리 다시 해볼까?'],
    [1, 1, 'milo', 'At last.'], [1, 0, '', ' \tAt\n   last.  '],
  ]) {
    const raw = answer(f); raw.entries[eventIndex].newDialogue = [{ characterId, text: copiedText, delivery: 'A different delivery cannot make copied words new.' }];
    const before = clone({ f, raw });
    assert.throws(() => normalizeDirectorFilmProgression(raw, f.project, f.allocation),
      error => error.code === 'director_film_progression_invalid' && error.statusCode === 422
        && error.retryableOutput && error.message.includes('sourceIndex ' + sourceIndex));
    assert.deepEqual({ f, raw }, before);
  }
  assert.equal(directorFilmProgressionCurrent(f.project, f.allocation, accepted), true);
});

test('an exact unique same-event AI source echo reassociates once with complete raw diagnostics and no semantic approval', () => {
  for (const sourceIndex of [0, 1]) {
    const f = bindGeneratedStory(fixture(2)), raw = answer(f);
    const request = payload(directorFilmProgressionScope(f.project, f.allocation, { contextTokens: 16384 }));
    const original = request.sourceSpeech[sourceIndex], owner = raw.speechOwnership[String(sourceIndex)];
    const echo = { characterId: owner.characterId, text: original.text, delivery: original.delivery };
    const genuine = { characterId: '', text: 'A new quiet refrain begins.', delivery: 'Soft narration.' };
    raw.entries[1].newDialogue = [clone(echo), clone(genuine)];
    const before = clone({ f, raw }), map = normalizeDirectorFilmProgression(raw, f.project, f.allocation);
    assert.deepEqual({ f, raw }, before, 'Both the immutable original and the complete native answer remain exact.');
    assert.deepEqual(map.sourceSpeech, request.sourceSpeech); assert.deepEqual(map.speechOwnership, raw.speechOwnership);
    assert.deepEqual(map.entries[1].newDialogue, [genuine]);
    assert.equal(map.entries.flatMap(entry => entry.dialogue).filter(line => line.text === original.text).length, 1);
    assert.deepEqual(map.entries[1].dialogue.at(-1), genuine);
    assert.deepEqual(map.sourceEchoReassociations, [{ version: 1, kind: 'same-event-source-speech-echo',
      entryIndex: 1, eventId: 'event_1', newDialogueIndex: 0, sourceIndex, source: original, owner,
      rawLine: echo, resolution: 'compiled-once-from-speechOwnership', semanticApproval: false, pixelApproval: false }]);
    assert.equal(map.semanticApproval, false); assert.equal(map.pixelApproval, false);
    assert.equal(directorFilmProgressionCurrent(f.project, f.allocation, map), true);
    const reviewScope = directorFilmProgressionReviewScope(f.project, f.allocation, map, { contextTokens: 16384 });
    assert.ok(reviewScope.inputTokens <= reviewScope.inputBudget);
    assert.equal(normalizeDirectorFilmProgressionReview(reviewAnswer(map), f.project, f.allocation, map).semanticApproval, false);
    for (const edit of [m => { m.sourceEchoReassociations[0].rawLine.delivery += ' changed'; },
      m => { m.sourceEchoReassociations[0].source.text += ' changed'; },
      m => { m.sourceEchoReassociations[0].owner.eventId = 'event_0'; },
      m => { m.sourceEchoReassociations[0].newDialogueIndex = 1; },
      m => { m.sourceEchoReassociations[0].semanticApproval = true; },
      m => { m.entries[1].dialogue.push(clone(echo)); }]) {
      const changed = clone(map); edit(changed);
      assert.equal(directorFilmProgressionCurrent(f.project, f.allocation, changed), false);
    }
    const stale = clone(f); stale.project.story.script += ' New authored ending.';
    assert.equal(directorFilmProgressionCurrent(stale.project, stale.allocation, map), false);
  }
});

test('source-echo reassociation protects unknown or edited stories and every persistent human instruction', () => {
  for (const edit of [f => { delete f.project.story.generatedSource; },
    f => { f.project.story.manualStoryEdit = true; }, f => { f.project.idea = 'Repeat the original words once more.'; },
    f => { f.project.script = 'The original line is intentionally repeated.'; }, f => { f.project.style = 'Repeat each refrain.'; },
    f => { f.project.comments = [{ text: 'Say the same line again.' }]; },
    f => { f.project.references = [{ id: 'reference', description: 'Keep the recurring spoken line.' }]; },
    f => { f.project.references = [{ id: 'reference', notes: 'Repeat the line.' }]; },
    f => { f.project.creativeOutline = { repeatingSpeech: true }; },
    f => { f.project.story.beats.push({ id: 'event_1', description: 'Repeat the line.' }); }]) {
    const f = bindGeneratedStory(fixture(2)); edit(f);
    // A current generated-script digest alone cannot erase human instructions.
    if (f.project.story.generatedSource) bindGeneratedStory(f);
    const raw = answer(f), original = payload(directorFilmProgressionScope(f.project, f.allocation, { contextTokens: 16384 })).sourceSpeech[1];
    raw.entries[1].newDialogue = [{ characterId: 'milo', text: original.text, delivery: original.delivery }];
    const before = clone({ f, raw });
    assert.throws(() => normalizeDirectorFilmProgression(raw, f.project, f.allocation), /copies original sourceIndex 1/);
    assert.deepEqual({ f, raw }, before);
  }
});

test('an AI echo with ambiguous occurrence, event, speaker, delivery or formatting remains a rejected exact proposal', () => {
  for (const edit of [raw => { raw.entries[0].newDialogue = raw.entries[1].newDialogue; raw.entries[1].newDialogue = []; },
    raw => { raw.entries[1].newDialogue[0].characterId = 'faye'; },
    raw => { raw.entries[1].newDialogue[0].delivery = 'Another delivery.'; },
    raw => { raw.entries[1].newDialogue[0].text = '  At\n last. '; },
    raw => { raw.entries[1].newDialogue.push(clone(raw.entries[1].newDialogue[0])); }]) {
    const f = bindGeneratedStory(fixture(2)), raw = answer(f);
    raw.entries[1].newDialogue = [{ characterId: 'milo', text: 'At last.', delivery: '' }]; edit(raw);
    const before = clone(raw);
    assert.throws(() => normalizeDirectorFilmProgression(raw, f.project, f.allocation), /copies original sourceIndex 1/);
    assert.deepEqual(raw, before);
  }
  const f = fixture(2); f.project.story.script = 'MILO\nAgain\n\nMILO\nAgain\n'; bindGeneratedStory(f);
  const raw = answer(f); raw.entries[1].newDialogue = [{ characterId: 'milo', text: 'Again', delivery: '' }];
  assert.throws(() => normalizeDirectorFilmProgression(raw, f.project, f.allocation), /copies original sourceIndex 0, 1/);
  const near = bindGeneratedStory(fixture(2)), nearRaw = answer(near);
  nearRaw.entries[1].newDialogue = [{ characterId: 'milo', text: 'At last, we meet.', delivery: '' }];
  const proposal = normalizeDirectorFilmProgression(nearRaw, near.project, near.allocation);
  assert.equal(proposal.sourceEchoReassociations, undefined, 'A different sentence is never fuzzily reassociated with source words.');
  assert.equal(proposal.semanticApproval, false, 'Its new meaning still needs an independent review.');
});

test('same-event source-echo diagnostics survive paging and currentness reconstructs every exact line position', () => {
  const f = bindGeneratedStory(fixture(28)), raw = answer(f), firstScope = directorFilmProgressionScope(f.project, f.allocation, { contextTokens: 16384 });
  const source = payload(firstScope).sourceSpeech[0], owner = raw.speechOwnership['0'];
  raw.entries[1].newDialogue = [{ characterId: '', text: 'A genuinely new introduction.', delivery: '' },
    { characterId: owner.characterId, text: source.text, delivery: source.delivery }];
  const prefix = normalizeDirectorFilmProgression({ speechOwnership: raw.speechOwnership, entries: raw.entries.slice(0, firstScope.endIndex) },
    f.project, f.allocation, { scope: firstScope });
  assert.equal(prefix.sourceEchoReassociations[0].newDialogueIndex, 1);
  const previous = clone(prefix), nextScope = directorFilmProgressionScope(f.project, f.allocation, { previous: prefix, contextTokens: 16384 });
  const next = normalizeDirectorFilmProgression(answer(f, nextScope.startIndex, nextScope.endIndex), f.project, f.allocation, { previous: prefix, scope: nextScope });
  assert.deepEqual(next.sourceEchoReassociations, prefix.sourceEchoReassociations); assert.deepEqual(prefix, previous);
  assert.equal(directorFilmProgressionCurrent(f.project, f.allocation, prefix), true);
  assert.equal(directorFilmProgressionCurrent(f.project, f.allocation, next), true);
  assert.ok(nextScope.inputTokens <= nextScope.inputBudget);
});

test('an actual fixed prefix keeps only its own raw echo witnesses while preserving complete original ownership', () => {
  const f = bindGeneratedStory(fixture(6)), raw = answer(f);
  const source = payload(directorFilmProgressionScope(f.project, f.allocation, { contextTokens: 16384 })).sourceSpeech;
  for (const sourceIndex of [0, 1]) {
    const owner = raw.speechOwnership[String(sourceIndex)], entry = raw.entries.find(entry => entry.eventId === owner.eventId);
    entry.newDialogue = [{ characterId: owner.characterId, text: source[sourceIndex].text, delivery: source[sourceIndex].delivery }];
  }
  const map = normalizeDirectorFilmProgression(raw, f.project, f.allocation), before = clone({ f, raw, map });
  for (const length of [1, 2, 6]) {
    const prefix = directorFilmProgressionPrefix(f.project, f.allocation, map, length);
    assert.equal(directorFilmProgressionCurrent(f.project, f.allocation, prefix), true);
    assert.deepEqual(prefix.entries, map.entries.slice(0, length));
    assert.deepEqual(prefix.sourceSpeech, map.sourceSpeech); assert.deepEqual(prefix.speechOwnership, map.speechOwnership);
    assert.equal(prefix.complete, length === 6);
    assert.deepEqual(prefix.sourceEchoReassociations || [], map.sourceEchoReassociations.filter(echo => echo.entryIndex < length));
    if (length === 1) { assert.equal(prefix.sourceEchoReassociations, undefined); assert.equal(prefix.sourceEchoReassociationDigest, undefined); }
    if (length < 6) {
      const scope = directorFilmProgressionScope(f.project, f.allocation, { previous: prefix, contextTokens: 16384 });
      const next = normalizeDirectorFilmProgression(answer(f, scope.startIndex, scope.endIndex), f.project, f.allocation, { previous: prefix, scope });
      assert.equal(directorFilmProgressionCurrent(f.project, f.allocation, next), true);
      assert.deepEqual(next.entries.slice(0, length), prefix.entries);
    }
  }
  for (const length of [0, 7, 1.5]) assert.throws(() => directorFilmProgressionPrefix(f.project, f.allocation, map, length), /actual fixed prefix/);
  const changed = clone(map); changed.sourceEchoReassociations[0].newDialogueIndex = 1;
  assert.throws(() => directorFilmProgressionPrefix(f.project, f.allocation, changed, 1), /unchanged current/);
  assert.deepEqual({ f, raw, map }, before);
});

test('contextual and repeated original quotations remain single-owned when new-dialogue copies are rejected', () => {
  const f = fixture(3); f.project.story.script = 'A sign reads “Again”. A narrator says “Again”.\n\nFAYE\nAgain\n';
  const raw = answer(f); own(raw, 1, 1, ''); own(raw, 2, 2, 'faye');
  const map = normalizeDirectorFilmProgression(raw, f.project, f.allocation);
  assert.deepEqual(map.sourceSpeech.map(line => line.text), ['Again', 'Again', 'Again']);
  raw.entries[0].newDialogue = [{ characterId: 'milo', text: 'Again', delivery: '' }];
  assert.throws(() => normalizeDirectorFilmProgression(raw, f.project, f.allocation), /copies original sourceIndex 0, 1, 2/);
  assert.equal(map.speechOwnership['0'].usage, 'context');
  assert.deepEqual(map.entries.flatMap(entry => entry.dialogue.map(line => line.text)), ['Again', 'Again']);
  assert.equal(new Set(map.sourceSpeech.map(line => line.startOffset)).size, 3);
});

test('new dialogue uses complete original inventory across pages and invalidates altered persisted maps without mutating a fixed prefix', () => {
  const f = fixture(28), scope = directorFilmProgressionScope(f.project, f.allocation, { contextTokens: 16384 });
  const prefix = normalizeDirectorFilmProgression(answer(f, 0, scope.endIndex), f.project, f.allocation, { scope });
  const next = directorFilmProgressionScope(f.project, f.allocation, { contextTokens: 16384, previous: prefix });
  const page = answer(f, next.startIndex, next.endIndex), before = clone(prefix);
  page.entries[0].newDialogue = [{ characterId: '', text: prefix.sourceSpeech[0].text, delivery: '' }];
  assert.throws(() => normalizeDirectorFilmProgression(page, f.project, f.allocation, { previous: prefix, scope: next }), /copies original sourceIndex 0/);
  assert.deepEqual(prefix, before);
  const altered = clone(prefix); altered.entries[0].newDialogue = clone(page.entries[0].newDialogue);
  altered.entries[0].dialogue.push(...clone(page.entries[0].newDialogue));
  assert.equal(directorFilmProgressionCurrent(f.project, f.allocation, altered), false);
  assert.equal(directorFilmProgressionCurrent(f.project, f.allocation, prefix), true);
});

test('genuinely new optional lines remain creative proposals without fuzzy matching or deleting original repeated speech', () => {
  const f = fixture(2), raw = answer(f);
  raw.entries[0].newDialogue = [{ characterId: '', text: 'The last note is finally here.', delivery: 'Soft narration.' }];
  raw.entries[1].newDialogue = [{ characterId: 'milo', text: 'At last. Shall we play it once more?', delivery: '' }];
  const map = normalizeDirectorFilmProgression(raw, f.project, f.allocation);
  assert.deepEqual(map.entries[1].dialogue.slice(0, 2).map(line => line.text), ['우리 다시 해볼까?', 'At last.']);
  assert.equal(map.entries[1].dialogue[2].text, raw.entries[1].newDialogue[0].text);
  assert.equal(map.entries[0].dialogue[0].text, raw.entries[0].newDialogue[0].text);
  assert.equal(map.semanticApproval, false);
});

for (const subject of [
  { name: 'blank user input', cast: [], script: 'Dawn light reveals a calm valley.', idea: '', references: [] },
  { name: 'person reference with different names', cast: [{ id: 'NARA', name: 'Nara' }],
    script: 'Nara studies a sign reading “North”. She turns toward the road.', reference: 'person', spoken: null },
  { name: 'animal reference and narration', cast: [{ id: 'FOX', name: 'Silver fox' }],
    script: 'A fox crosses a clearing as a narrator says “The morning begins”.', reference: 'animal', spoken: '' },
  { name: 'landscape reference', cast: [], script: 'Mist lifts from the lake and reveals the mountains.', reference: 'landscape' },
]) test(`the same ownership protocol handles ${subject.name}`, () => {
  const f = fixture(2); f.project.idea = subject.idea || '';
  f.project.references = subject.reference ? [{ id: subject.reference, assetId: subject.reference, kind: 'image' }] : [];
  f.project.story.characters = clone(subject.cast); f.project.story.script = subject.script;
  const raw = answer(f); raw.entries.forEach(entry => { entry.characterIds = subject.cast.map(actor => actor.id); });
  if (typeof subject.spoken === 'string') own(raw, 0, 1, subject.spoken);
  const scope = directorFilmProgressionScope(f.project, f.allocation, { contextTokens: 16384 });
  const map = normalizeDirectorFilmProgression(raw, f.project, f.allocation, { scope });
  assert.equal(directorFilmProgressionCurrent(f.project, f.allocation, map), true);
  assert.deepEqual(payload(scope).userAuthority.references, f.project.references);
  assert.deepEqual(map.entries.flatMap(entry => entry.speechAssignments.map(line => line.sourceIndex)),
    typeof subject.spoken === 'string' ? [0] : []);
  assert.equal(map.semanticApproval, false); assert.equal(map.pixelApproval, false);
  assert.deepEqual(map.sourceSpeech.map(line => line.sourceIndex), Object.keys(map.speechOwnership).map(Number));
});

test('identical quotations retain separate contextual, narrated and character-spoken ownership', () => {
  const f = fixture(3);
  f.project.story.script = 'A sign reads “Again”. A narrator says “Again”.\n\nFAYE\nAgain\n';
  const raw = answer(f); own(raw, 1, 1, ''); own(raw, 2, 2, 'faye');
  const map = normalizeDirectorFilmProgression(raw, f.project, f.allocation);
  assert.deepEqual(map.sourceSpeech.map(line => line.text), ['Again', 'Again', 'Again']);
  assert.equal(new Set(map.sourceSpeech.map(line => line.startOffset)).size, 3);
  assert.deepEqual(map.speechOwnership['0'], { usage: 'context', eventId: null, characterId: null });
  assert.deepEqual(map.entries[1].dialogue, [{ characterId: '', text: 'Again', delivery: '' }]);
  assert.deepEqual(map.entries[2].dialogue, [{ characterId: 'faye', text: 'Again', delivery: '' }]);
  const review = normalizeDirectorFilmProgressionReview(reviewAnswer(map), f.project, f.allocation, map);
  assert.equal(review.verdict, 'coherent'); assert.equal(review.semanticApproval, false);
});

test('paged writing preserves owners of not-yet-written events and derives every occurrence once on its page', () => {
  const f = fixture(28), first = directorFilmProgressionScope(f.project, f.allocation, { contextTokens: 16384 });
  const raw = answer(f, 0, first.endIndex), prefix = normalizeDirectorFilmProgression(raw, f.project, f.allocation, { scope: first });
  assert.equal(prefix.speechOwnership['1'].eventId, 'event_27');
  assert.deepEqual(prefix.entries.flatMap(entry => entry.speechAssignments.map(line => line.sourceIndex)), [0]);
  let map = prefix;
  while (!map.complete) {
    const next = directorFilmProgressionScope(f.project, f.allocation, { contextTokens: 16384, previous: map });
    assert.equal(next.schema.properties.speechOwnership, undefined);
    assert.deepEqual(payload(next).fixedSpeechOwnership, prefix.speechOwnership);
    const page = answer(f, next.startIndex, next.endIndex);
    const duplicateOwner = { ...clone(page), speechOwnership: clone(prefix.speechOwnership) };
    assert.throws(() => normalizeDirectorFilmProgression(duplicateOwner, f.project, f.allocation, { previous: map, scope: next }),
      /speechOwnership is not expected/);
    map = normalizeDirectorFilmProgression(page, f.project, f.allocation, { previous: map, scope: next });
  }
  assert.deepEqual(map.entries.slice(0, prefix.entries.length), prefix.entries);
  assert.deepEqual(map.speechOwnership, prefix.speechOwnership);
  assert.deepEqual(map.entries.flatMap(entry => entry.speechAssignments.map(line => line.sourceIndex)), [0, 1]);
});

test('an explicit suffix rewrite may reassign future speech but cannot move an occurrence into or out of its actual fixed prefix', () => {
  const f = fixture(), map = normalizeDirectorFilmProgression(answer(f), f.project, f.allocation);
  const prefix = { ...clone(map), entries: clone(map.entries.slice(0, 2)), complete: false };
  const scope = directorFilmProgressionScope(f.project, f.allocation, { contextTokens: 16384, previous: prefix, reassignSpeechOwnership: true });
  const raw = { ...answer(f, 2), speechOwnership: clone(map.speechOwnership) }; own(raw, 1, 3, 'milo');
  const before = clone({ map, prefix, raw }), rewritten = normalizeDirectorFilmProgression(raw, f.project, f.allocation, { previous: prefix, scope });
  assert.deepEqual(rewritten.entries.slice(0, 2), map.entries.slice(0, 2));
  assert.deepEqual(rewritten.entries[3].dialogue, [{ characterId: 'milo', text: 'At last.', delivery: '' }]);
  assert.deepEqual(rewritten.entries[5].dialogue, []);
  const changePast = clone(raw); own(changePast, 0, 2, 'faye');
  assert.throws(() => normalizeDirectorFilmProgression(changePast, f.project, f.allocation, { previous: prefix, scope }), /actual fixed progression prefix/);
  const moveIntoPast = clone(raw); own(moveIntoPast, 1, 1, 'milo');
  assert.throws(() => normalizeDirectorFilmProgression(moveIntoPast, f.project, f.allocation, { previous: prefix, scope }), /actual fixed progression prefix/);
  assert.deepEqual({ map, prefix, raw }, before);
});

test('map currentness binds single ownership to the exact derived assignments, source words and deliveries', () => {
  const f = fixture(), map = normalizeDirectorFilmProgression(answer(f), f.project, f.allocation);
  for (const mutate of [
    changed => { changed.speechOwnership['0'].eventId = 'event_2'; },
    changed => { changed.entries[2].speechAssignments.push({ sourceIndex: 0, characterId: 'faye' }); },
    changed => { changed.entries[1].dialogue[0].text += ' Changed.'; },
    changed => { changed.entries[1].dialogue[0].delivery = 'Different delivery'; },
    changed => { changed.version = 1; },
  ]) {
    const changed = clone(map); mutate(changed);
    assert.equal(directorFilmProgressionCurrent(f.project, f.allocation, changed), false);
  }
  assert.equal(directorFilmProgressionCurrent(f.project, f.allocation, map), true);
});

test('whole-film silence owns explicit speech as context and a critic cannot restore performed speech over the human direction', () => {
  const f = fixture(2); f.project.idea = 'Make a silent film with no dialogue.';
  const raw = answer(f), map = normalizeDirectorFilmProgression(raw, f.project, f.allocation), critic = reviewAnswer(map);
  assert.ok(Object.values(map.speechOwnership).every(owner => owner.usage === 'context'));
  critic.speech[0].usage = 'spoken'; critic.speech[0].speakerId = 'faye'; critic.speech[0].eventId = 'event_0';
  assert.throws(() => normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map), /human whole-film silence/);
  const performed = clone(raw); own(performed, 0, 0, 'faye');
  assert.throws(() => normalizeDirectorFilmProgression(performed, f.project, f.allocation), /allowed choices/);
});

test('the critic sees original and punctuation-varied new speech as the actual merged result without automatic erasure', () => {
  for (const [original, addition] of [['We begin now.', 'We begin now'], ['이제 시작해요.', '이제 시작해요']]) {
    const f = fixture(2);
    f.project.story.script = `The friends prepare the shared passage.\n\nFAYE\n${original}\n\nThey perform it together and finish the final note.`;
    const raw = answer(f); own(raw, 0, 0, 'faye');
    raw.entries[0].newDialogue = [{ characterId: 'faye', text: addition, delivery: 'quietly' }];
    const map = normalizeDirectorFilmProgression(raw, f.project, f.allocation), before = clone({ f, raw, map });
    const scope = directorFilmProgressionReviewScope(f.project, f.allocation, map, { contextTokens: 16384 }), request = payload(scope);
    assert.deepEqual(request.proposedProgression[0].dialogue.map(line => line.text), [original, addition]);
    assert.deepEqual(request.performedDeliveries.map(line => [line.deliveryRef, line.origin, line.sourceIndex, line.newDialogueIndex, line.text]),
      [['D0', 'source-occurrence', 0, undefined, original], ['D1', 'new-proposal', undefined, 0, addition]]);
    assert.equal(request.originalStory.script, f.project.story.script);
    assert.match(scope.messages[0].content, /Small punctuation\/wording changes do not establish new meaning/);
    const critic = reviewAnswer(map);
    critic.deliveries[1].evidence = 'The added line repeats the original utterance in the same moment; punctuation changes supply no new narrative meaning.';
    critic.deliveries[1].comparison = {
      reason: 'The performed combination repeats a single source utterance without a source or human repetition direction.',
      verdict: 'needs-revision', revisionInstructions: 'Propose a distinct useful addition or retain only the source occurrence, then compare the new actual performed result again.',
    };
    const review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map, { scope });
    const repair = directorFilmProgressionRepairProposal(f.project, f.allocation, map, review);
    assert.equal(review.verdict, 'needs-revision'); assert.equal(review.semanticApproval, false); assert.equal(review.pixelApproval, false);
    assert.deepEqual(review.deliveries[1].performedDelivery, request.performedDeliveries[1]);
    assert.equal(repair.requiresWriter, true); assert.equal(repair.requiresMeaningReview, true);
    assert.deepEqual(repair.writerFindings.find(row => row.scope === 'performed-delivery:D1').performedDelivery, request.performedDeliveries[1]);
    assert.deepEqual(repair.proposal.entries[0].dialogue, map.entries[0].dialogue, 'Only the next writer can propose a revised addition; the application never guesses or erases its meaning.');
    assert.deepEqual({ f, raw, map }, before);
  }
});

test('whole-source chronology and conclusion evidence precede the independent sequence verdict and remain bound to repair', () => {
  const f = fixture(3);
  f.project.story.script = 'The friends prepare the unfinished passage, rehearse it together, finish its final note, and listen in silence.';
  const raw = answer(f);
  raw.entries[0].development = 'They finish the final note immediately.'; raw.entries[0].result = 'They are listening after completing the passage.';
  raw.entries[1].incoming = raw.entries[0].result; raw.entries[1].development = 'They now begin preparing the unfinished passage.';
  raw.entries[1].result = 'The rehearsal has not yet begun.'; raw.entries[2].incoming = raw.entries[1].result;
  raw.entries[2].development = 'They repeat the opening preparation.'; raw.entries[2].result = 'The passage remains unfinished.';
  const map = normalizeDirectorFilmProgression(raw, f.project, f.allocation), before = clone({ f, raw, map });
  const scope = directorFilmProgressionReviewScope(f.project, f.allocation, map, { contextTokens: 16384 }), request = payload(scope);
  const order = Object.keys(scope.schema.properties);
  assert.ok(order.indexOf('sequenceTrace') < order.indexOf('sequence'));
  assert.deepEqual(Object.keys(scope.schema.properties.sequenceTrace.properties), ['sourceProgression', 'proposedProgression', 'endingComparison']);
  assert.deepEqual(request.proposedProgression, map.entries); assert.equal(request.originalStory.script, f.project.story.script);
  const critic = reviewAnswer(map);
  critic.sequenceTrace = {
    sourceProgression: 'Preparation leads to rehearsal, then completion and silence after the final note.',
    proposedProgression: 'Completion is performed first; later slots return to preparation and never perform rehearsal or the final completion.',
    endingComparison: 'The terminal proposed result is unfinished, while the source conclusion follows a completed final note.',
  };
  critic.sequence = { reason: 'The proposal repeats an earlier state after an unearned conclusion and does not reach the source conclusion.',
    verdict: 'needs-revision', revisionInstructions: 'Redistribute preparation, rehearsal and completion across the three supplied slots so their actual results reach the unchanged ending.' };
  const review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map, { scope });
  const repair = directorFilmProgressionRepairProposal(f.project, f.allocation, map, review);
  assert.equal(review.verdict, 'needs-revision');
  assert.deepEqual(repair.writerFindings.find(row => row.scope === 'whole-sequence').sequenceTrace, critic.sequenceTrace);
  assert.deepEqual(repair.proposal.entries, map.entries, 'The evidence informs bounded writing and honest re-review; code does not manufacture narrative developments.');
  assert.deepEqual({ f, raw, map }, before);
});

test('intentional repeated original occurrences remain distinct performed deliveries under complete human authority', () => {
  const f = fixture(2); f.project.script = 'Faye intentionally repeats the same words when beginning and after the final note.';
  f.project.story.script = 'FAYE\nAgain.\n\nThe friends finish the passage.\n\nFAYE\nAgain.\n';
  const raw = answer(f); own(raw, 0, 0, 'faye'); own(raw, 1, 1, 'faye');
  const map = normalizeDirectorFilmProgression(raw, f.project, f.allocation), before = clone({ f, raw, map });
  const scope = directorFilmProgressionReviewScope(f.project, f.allocation, map, { contextTokens: 16384 }), request = payload(scope);
  assert.deepEqual(request.performedDeliveries.map(line => [line.sourceIndex, line.eventId, line.text]),
    [[0, 'event_0', 'Again.'], [1, 'event_1', 'Again.']]);
  assert.equal(request.userAuthority.script, f.project.script);
  const critic = reviewAnswer(map);
  critic.deliveries.forEach(row => { row.evidence = 'This distinct original occurrence is intentionally repeated at its human-specified separate narrative moment.'; });
  const review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map, { scope });
  assert.equal(review.verdict, 'coherent'); assert.equal(review.semanticApproval, false); assert.equal(review.pixelApproval, false);
  assert.deepEqual({ f, raw, map }, before);
});

test('review cannot omit chronology or actual deliveries, reuse a row, or replay stale delivery bindings', () => {
  const f = fixture(), map = normalizeDirectorFilmProgression(answer(f), f.project, f.allocation);
  for (const mutate of [
    value => { delete value.sequenceTrace; }, value => { value.sequenceTrace.endingComparison = ' '; },
    value => { delete value.deliveries; }, value => { value.deliveries.pop(); },
    value => { value.deliveries[1].deliveryRef = value.deliveries[0].deliveryRef; },
    value => { value.deliveries.reverse(); }, value => { value.deliveries[0].evidence = ' '; },
  ]) {
    const raw = reviewAnswer(map); mutate(raw); const before = clone(raw);
    assert.throws(() => normalizeDirectorFilmProgressionReview(raw, f.project, f.allocation, map));
    assert.deepEqual(raw, before);
  }
  const review = normalizeDirectorFilmProgressionReview(reviewAnswer(map), f.project, f.allocation, map);
  const stale = clone(review); stale.deliveries[0].performedDelivery.text += ' altered';
  assert.throws(() => directorFilmProgressionRepairProposal(f.project, f.allocation, map, stale), /complete current typed review/);
  const changedProject = clone(f.project); changedProject.script = 'Repeat the opening line intentionally.';
  assert.throws(() => directorFilmProgressionRepairProposal(changedProject, f.allocation, map, review), /complete current proposal/);
});

const focusedAnswer = (map, ids, scope) => ({ ...(scope?.writeSpeechOwnership === false ? {} : { speechOwnership: clone(map.speechOwnership) }),
  entries: Object.fromEntries(ids.map(id => {
  const row = map.entries.find(entry => entry.eventId === id);
  return [id, { optionalDialogueEdits: Object.fromEntries(row.newDialogue.map((line, index) => ['N' + index,
    { ...(scope ? clone(payload(scope).eventEditTasks.find(task => task.eventId === id).optionalDialogue[index].editPlan)
      : { operation: 'keep' }), reason: 'Explicit transport fixture executes its independently authored edit plan.' }])),
    ...Object.fromEntries(['incoming', 'development', 'result', 'characterIds', 'locationId']
      .map(key => [key, clone(row[key])])), additionalDialogue: [] }];
})) });

const expandRootSchema = (value, root) => !value || typeof value !== 'object' ? value
  : Array.isArray(value) ? value.map(child => expandRootSchema(child, root))
    : value.$ref ? expandRootSchema(root.$defs[value.$ref.slice('#/$defs/'.length)], root)
      : Object.fromEntries(Object.entries(value).filter(([key]) => key !== '$defs')
        .map(([key, child]) => [key, expandRootSchema(child, root)]));

test('identical focused entries share one native definition while event values and all source constraints stay independent', () => {
  const f = fixture(), raw = answer(f), map = normalizeDirectorFilmProgression(raw, f.project, f.allocation), critic = reviewAnswer(map);
  critic.sequence = judgment('needs-revision', 'Develop every allocated event into the unchanged whole-film conclusion.');
  const review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map);
  const before = clone({ f, map, review }), scope = directorFilmProgressionRepairScope(f.project, f.allocation, map, review, { contextTokens: 16384 });
  assert.deepEqual(scope.requestedEventIds, f.allocation.shots.map(slot => slot.beatId));
  assert.equal(Object.keys(scope.schema.$defs).length, 1);
  assert.equal(new Set(Object.values(scope.schema.properties.entries.properties).map(entry => entry.$ref)).size, 1);
  const unshared = clone(scope.schema);
  unshared.$defs = Object.fromEntries(scope.requestedEventIds.map((id, index) => ['separate' + index,
    clone(scope.schema.$defs[scope.schema.properties.entries.properties[id].$ref.slice('#/$defs/'.length)])]));
  unshared.properties.entries.properties = Object.fromEntries(scope.requestedEventIds.map((id, index) => [id, { $ref: '#/$defs/separate' + index }]));
  assert.deepEqual(expandRootSchema(scope.schema, scope.schema), expandRootSchema(unshared, unshared));
  const response = focusedAnswer(map, scope.requestedEventIds, scope);
  response.entries.event_0.development = 'The friends hear the newly developed first phrase.';
  response.entries.event_1.development = 'They answer that phrase together in the next allocated beat.';
  validateLocalAiOutput(response, scope.schema);
  const merged = normalizeDirectorFilmProgressionRepair(response, f.project, f.allocation, map, review, { scope });
  assert.notEqual(merged.entries[0].development, merged.entries[1].development);
  assert.equal(merged.entries[2].development, map.entries[2].development);
  assert.deepEqual(merged.sourceSpeech, map.sourceSpeech); assert.deepEqual(merged.speechOwnership, map.speechOwnership);
  assert.equal(merged.semanticApproval, false); assert.equal(merged.pixelApproval, false);
  const missing = clone(response); delete missing.entries.event_1;
  assert.throws(() => validateLocalAiOutput(missing, scope.schema), /missing/);
  assert.deepEqual({ f, map, review }, before);
});

test('distinct large focused entry schemas use the existing pages under the runtime wire guard without skipping any event or source', () => {
  const f = fixture();
  f.project.story.script = 'FAYE\nThe next phrase starts here.\n\nThe friends perform the shared passage.\n\nMILO\nThe melody reaches its end.\n';
  const raw = answer(f);
  raw.entries.forEach((entry, index) => { entry.newDialogue = [{ characterId: 'faye', text: 'A distinct added phrase ' + index + '.', delivery: 'quietly' }]; });
  const map = normalizeDirectorFilmProgression(raw, f.project, f.allocation), critic = reviewAnswer(map);
  critic.sequence = judgment('needs-revision', 'Develop every event without losing the complete source conclusion.');
  critic.deliveries.filter(row => row.editPlan.operation === 'keep').forEach((row, index) => {
    row.comparison = judgment('needs-revision', 'Give this optional contribution its independently chosen replacement.');
    row.editPlan = { operation: 'rewrite', line: { characterId: 'faye', text: 'A revised added phrase ' + index + '.', delivery: 'clearly' } };
  });
  const review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map), before = clone({ f, map, review });
  let proposal = map, completedEventIds = [], pages = 0;
  // A larger model context deliberately removes the token budget as the
  // limiting factor; the runtime's unchanged JSON schema wire bound remains.
  assert.throws(() => directorFilmProgressionRepairScope(f.project, f.allocation, map, review,
    { contextTokens: 65536, requestedEventIds: f.allocation.shots.map(slot => slot.beatId) }), /do not fit/);
  while (true) {
    const scope = directorFilmProgressionRepairScope(f.project, f.allocation, map, review,
      { contextTokens: 65536, currentProposal: proposal, completedEventIds });
    assert.ok(JSON.stringify(scope.schema).length <= 16384);
    assert.equal(Object.keys(scope.schema.$defs).length, scope.requestedEventIds.length, 'Different native edit choices are never shared.');
    const request = payload(scope);
    assert.equal(request.originalStory.script, f.project.story.script);
    assert.equal(request.originalStory.endingPrompt, f.project.story.endingPrompt);
    assert.deepEqual(request.sourceSpeech, map.sourceSpeech);
    assert.deepEqual(request.currentProgression, proposal.entries);
    assert.deepEqual(scope.requestedEventIds, f.allocation.shots.slice(completedEventIds.length,
      completedEventIds.length + scope.requestedEventIds.length).map(slot => slot.beatId));
    const response = focusedAnswer(proposal, scope.requestedEventIds, scope);
    validateLocalAiOutput(response, scope.schema);
    proposal = normalizeDirectorFilmProgressionRepair(response, f.project, f.allocation, map, review, { scope, currentProposal: proposal });
    completedEventIds.push(...scope.requestedEventIds); pages++;
    if (scope.complete) break;
  }
  assert.ok(pages > 1); assert.deepEqual(completedEventIds, f.allocation.shots.map(slot => slot.beatId));
  assert.equal(new Set(completedEventIds).size, completedEventIds.length);
  assert.deepEqual(proposal.sourceSpeech, map.sourceSpeech); assert.deepEqual(proposal.speechOwnership, map.speechOwnership);
  assert.deepEqual(proposal.entries.map(entry => entry.newDialogue[0].text), raw.entries.map((_, index) => 'A revised added phrase ' + index + '.'));
  assert.equal(proposal.semanticApproval, false); assert.equal(proposal.pixelApproval, false);
  assert.deepEqual({ f, map, review }, before);
});
function rejectedDeliveryFixture(original = 'We begin now.', addition = 'We begin now') {
  const f = fixture();
  f.project.story.script = `FAYE\n${original}\n\nThe friends perform the shared passage, then finish and listen to its final note.`;
  const raw = answer(f); own(raw, 0, 4, 'faye');
  raw.entries[4].newDialogue = [{ characterId: 'faye', text: addition, delivery: 'quietly' }];
  const map = normalizeDirectorFilmProgression(raw, f.project, f.allocation), critic = reviewAnswer(map);
  critic.deliveries[1].comparison = judgment('needs-revision', 'Revise this optional addition according to the original moment and human intent.');
  critic.deliveries[1].editPlan = { operation: 'delete' };
  const review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map);
  return { ...f, map, review };
}

test('focused AI repair addresses only the failing new-delivery row and preserves every original occurrence and other row', () => {
  for (const [original, addition] of [['We begin now.', 'We begin now'], ['이제 시작해요.', '이제 시작해요']]) {
    const f = rejectedDeliveryFixture(original, addition), before = clone(f);
    const scope = directorFilmProgressionRepairScope(f.project, f.allocation, f.map, f.review, { contextTokens: 16384 });
    const request = payload(scope);
    assert.deepEqual(scope.requestedEventIds, ['event_4']); assert.equal(scope.complete, true);
    assert.deepEqual(Object.keys(scope.schema.properties.entries.properties), ['event_4']);
    assert.equal(scope.inputTokens <= scope.inputBudget, true);
    assert.equal(request.originalStory.script, f.project.story.script);
    assert.deepEqual(request.currentProgression, f.map.entries);
    assert.deepEqual(request.sourceSpeech, f.map.sourceSpeech);
    assert.deepEqual(request.currentSpeechOwnership, f.map.speechOwnership);
    assert.deepEqual(writerFindingEvidence(request)[0].performedDelivery, f.review.deliveries[1].performedDelivery);
    const output = focusedAnswer(f.map, scope.requestedEventIds, scope);
    output.entries.event_4.optionalDialogueEdits.N0 = { operation: 'delete', reason: 'The independent fixture writer removes only the diagnosed optional duplicate.' };
    const merged = normalizeDirectorFilmProgressionRepair(output, f.project, f.allocation, f.map, f.review, { scope });
    assert.deepEqual(merged.entries[4].dialogue.map(line => line.text), [original]);
    assert.deepEqual(merged.speechOwnership, f.map.speechOwnership); assert.deepEqual(merged.sourceSpeech, f.map.sourceSpeech);
    merged.entries.forEach((row, index) => { if (index !== 4) assert.deepEqual(row, f.map.entries[index]); });
    assert.equal(directorFilmProgressionCurrent(f.project, f.allocation, merged), true);
    assert.equal(merged.semanticApproval, false); assert.equal(merged.pixelApproval, false);
    assert.throws(() => normalizeDirectorFilmProgressionReview(reviewAnswer(merged), f.project, f.allocation, merged,
      { scope: directorFilmProgressionReviewScope(f.project, f.allocation, f.map, { contextTokens: 16384 }) }), /changed/);
    assert.deepEqual(f, before);
  }
});

test('a focused writer may retain or replace an addition; criticism never automatically deletes human-intended repetition', () => {
  const f = rejectedDeliveryFixture(); f.project.script = 'The speaker intentionally repeats the opening sentiment after the response.';
  f.map = normalizeDirectorFilmProgression({ speechOwnership: f.map.speechOwnership,
    entries: f.map.entries.map(row => Object.fromEntries(['eventId', 'incoming', 'development', 'result', 'characterIds', 'locationId', 'newDialogue']
      .map(key => [key, clone(row[key])])) ) }, f.project, f.allocation);
  const critic = reviewAnswer(f.map); critic.deliveries[1].comparison = judgment('needs-revision', 'Clarify the intended addition.');
  f.review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, f.map);
  const scope = directorFilmProgressionRepairScope(f.project, f.allocation, f.map, f.review, { contextTokens: 16384 });
  assert.equal(payload(scope).userAuthority.script, f.project.script);
  const retained = normalizeDirectorFilmProgressionRepair(focusedAnswer(f.map, scope.requestedEventIds, scope), f.project, f.allocation, f.map, f.review, { scope });
  assert.deepEqual(retained, f.map); assert.equal(retained.semanticApproval, false);
  critic.deliveries[1].editPlan = { operation: 'rewrite', line: { characterId: 'faye', text: 'Let us hear the completed passage together.', delivery: 'quietly' } };
  const rewriteReview = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, f.map);
  const rewriteScope = directorFilmProgressionRepairScope(f.project, f.allocation, f.map, rewriteReview, { contextTokens: 16384 });
  const output = focusedAnswer(f.map, rewriteScope.requestedEventIds, rewriteScope);
  output.entries.event_4.optionalDialogueEdits.N0 = { operation: 'rewrite', reason: 'The writer gives the human-intended addition a distinct contribution.',
    line: { characterId: 'faye', text: 'Let us hear the completed passage together.', delivery: 'quietly' } };
  const replaced = normalizeDirectorFilmProgressionRepair(output, f.project, f.allocation, f.map, rewriteReview, { scope: rewriteScope });
  assert.deepEqual(replaced.entries[4].dialogue.map(line => line.text), ['We begin now.', 'Let us hear the completed passage together.']);
  const independent = reviewAnswer(replaced); independent.sequence = judgment('needs-revision', 'The complete chronology still needs redistribution.');
  assert.equal(normalizeDirectorFilmProgressionReview(independent, f.project, f.allocation, replaced).verdict, 'needs-revision');
});

test('event findings select exact rows while sequence findings select the full editable suffix without changing a fixed prefix', () => {
  const f = fixture(), map = normalizeDirectorFilmProgression(answer(f), f.project, f.allocation);
  let critic = reviewAnswer(map); critic.entries[3].progression = judgment('needs-revision', 'Develop the missing local response.');
  let review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map);
  let scope = directorFilmProgressionRepairScope(f.project, f.allocation, map, review, { contextTokens: 16384, prefixLength: 2 });
  assert.deepEqual(scope.requestedEventIds, ['event_3']);
  critic = reviewAnswer(map); critic.sequence = judgment('needs-revision', 'Redistribute the editable developments into a connected conclusion.');
  review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map);
  scope = directorFilmProgressionRepairScope(f.project, f.allocation, map, review, { contextTokens: 16384, prefixLength: 2 });
  assert.deepEqual(scope.targetEventIds, ['event_2', 'event_3', 'event_4', 'event_5']);
  const output = focusedAnswer(map, scope.requestedEventIds, scope); output.entries.event_2.development = 'They work through the newly clarified shared passage.';
  const merged = normalizeDirectorFilmProgressionRepair(output, f.project, f.allocation, map, review, { scope });
  assert.deepEqual(merged.entries.slice(0, 2), map.entries.slice(0, 2));
  const forbidden = clone(output); forbidden.entries.event_0 = focusedAnswer(map, ['event_0']).entries.event_0;
  assert.throws(() => normalizeDirectorFilmProgressionRepair(forbidden, f.project, f.allocation, map, review, { scope }));
  critic = reviewAnswer(map); critic.entries[0].progression = judgment('needs-revision', 'The completed prefix has a problem.');
  review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map);
  assert.throws(() => directorFilmProgressionRepairScope(f.project, f.allocation, map, review, { prefixLength: 2 }), /editable suffix/);
});

test('focused pages preserve all current source and earlier edits and cannot skip, replay or mutate another row', () => {
  const f = fixture(12), map = normalizeDirectorFilmProgression(answer(f), f.project, f.allocation), critic = reviewAnswer(map);
  critic.sequence = judgment('needs-revision', 'Redistribute the complete remaining film.');
  const review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map);
  let proposal = map, completedEventIds = [], pages = 0;
  while (completedEventIds.length < map.entries.length) {
    const scope = directorFilmProgressionRepairScope(f.project, f.allocation, map, review,
      { contextTokens: 65536, currentProposal: proposal, completedEventIds });
    assert.equal(payload(scope).originalStory.script, f.project.story.script);
    assert.equal(payload(scope).currentProgression.length, 12); assert.equal(scope.maxTokens <= 4096, true);
    const output = focusedAnswer(proposal, scope.requestedEventIds, scope), first = scope.requestedEventIds[0];
    output.entries[first].development = 'They develop the newly revised passage for this allocated moment.';
    const next = normalizeDirectorFilmProgressionRepair(output, f.project, f.allocation, map, review, { scope, currentProposal: proposal });
    if (completedEventIds.length) assert.deepEqual(next.entries[0], proposal.entries[0]);
    proposal = next; completedEventIds.push(...scope.requestedEventIds); pages++;
  }
  assert.equal(pages, 2); assert.deepEqual(proposal.speechOwnership, map.speechOwnership);
  assert.throws(() => directorFilmProgressionRepairScope(f.project, f.allocation, map, review,
    { completedEventIds: ['event_2'], currentProposal: proposal }), /exact selected event order/);
  const initialScope = directorFilmProgressionRepairScope(f.project, f.allocation, map, review, { contextTokens: 65536 });
  assert.throws(() => normalizeDirectorFilmProgressionRepair(focusedAnswer(map, initialScope.requestedEventIds), f.project, f.allocation,
    map, review, { scope: initialScope, currentProposal: proposal }), /already submitted/);
});

test('focused merge rejects changed source, review, source owners and scope rather than accepting a stale edit', () => {
  const f = rejectedDeliveryFixture(), scope = directorFilmProgressionRepairScope(f.project, f.allocation, f.map, f.review, { contextTokens: 16384 });
  const output = focusedAnswer(f.map, scope.requestedEventIds, scope);
  for (const mutate of [value => { value.inputFingerprint = 'changed'; }, value => { value.sourceMapFingerprint = 'changed'; },
    value => { value.sourceReviewFingerprint = 'changed'; }, value => { value.targetEventIds.push('event_3'); },
    value => { value.requestedEventIds = ['event_3']; }]) {
    const changed = clone(scope); mutate(changed);
    assert.throws(() => normalizeDirectorFilmProgressionRepair(output, f.project, f.allocation, f.map, f.review, { scope: changed }));
  }
  const project = clone(f.project); project.story.script += ' The original narrator adds a final sentence.';
  assert.throws(() => normalizeDirectorFilmProgressionRepair(output, project, f.allocation, f.map, f.review, { scope }));
  const review = clone(f.review); review.deliveries[1].comparison.reason = 'A changed critic conclusion.';
  assert.throws(() => normalizeDirectorFilmProgressionRepair(output, f.project, f.allocation, f.map, review, { scope }));
  const addedOwnership = clone(output); addedOwnership.speechOwnership.unregistered = clone(f.map.speechOwnership['0']);
  assert.throws(() => normalizeDirectorFilmProgressionRepair(addedOwnership, f.project, f.allocation, f.map, f.review, { scope }));
});

test('the first focused writer can repair source speech placement independently of a misleading critic without rewriting other creative rows', () => {
  const f = fixture(); f.project.story.script = 'FAYE\n(softly)\nStart the instrument.\n\nThe instrument powers down. Faye rests after the sound fades.';
  const raw = answer(f); own(raw, 0, 4, 'faye');
  raw.entries[2].development = 'Faye speaks to begin the instrument performance.';
  raw.entries[3].development = 'The instrument powers down.';
  raw.entries[4].development = 'Faye rests after the sound fades.';
  const map = normalizeDirectorFilmProgression(raw, f.project, f.allocation), critic = reviewAnswer(map);
  critic.entries[0].progression = judgment('needs-revision', 'Clarify the opening preparation.');
  assert.equal(critic.speech[0].comparison.verdict, 'coherent');
  assert.equal(critic.speech[0].eventId, 'event_4', 'The critic incorrectly accepts the current late owner in this explicit transport fixture.');
  const review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map), before = clone({ f, map, review });
  const scope = directorFilmProgressionRepairScope(f.project, f.allocation, map, review, { contextTokens: 16384 });
  assert.deepEqual(scope.requestedEventIds, ['event_0']); assert.equal(scope.writeSpeechOwnership, true);
  const request = payload(scope);
  assert.deepEqual(request.currentSpeechOwnership, map.speechOwnership); assert.equal(request.fixedSpeechOwnership, undefined);
  assert.equal(request.originalStory.script, f.project.story.script); assert.deepEqual(request.currentProgression, map.entries);
  const response = focusedAnswer(map, scope.requestedEventIds, scope); response.speechOwnership['0'].eventId = 'event_2';
  const merged = normalizeDirectorFilmProgressionRepair(response, f.project, f.allocation, map, review, { scope });
  assert.equal(merged.speechOwnership['0'].eventId, 'event_2');
  assert.deepEqual(merged.entries[2].dialogue, [{ characterId: 'faye', text: 'Start the instrument.', delivery: 'softly' }]);
  assert.deepEqual(merged.entries[4].dialogue, []);
  assert.deepEqual(merged.entries.map(row => Object.fromEntries(['incoming', 'development', 'result', 'newDialogue', 'characterIds', 'locationId']
    .map(key => [key, row[key]]))), map.entries.map(row => Object.fromEntries(['incoming', 'development', 'result', 'newDialogue', 'characterIds', 'locationId']
    .map(key => [key, row[key]]))));
  assert.deepEqual(merged.sourceSpeech, map.sourceSpeech); assert.equal(merged.semanticApproval, false); assert.equal(merged.pixelApproval, false);
  assert.equal(directorFilmProgressionCurrent(f.project, f.allocation, merged), true);
  assert.equal(payload(directorFilmProgressionReviewScope(f.project, f.allocation, merged, { contextTokens: 16384 }))
    .speechComparisons[0].proposedDeliveryContext.owningEvent.eventId, 'event_2');
  assert.deepEqual({ f, map, review }, before);
});

test('focused ownership selection keeps optional operations separate and never alters original words or speaker', () => {
  const f = rejectedDeliveryFixture(), before = clone(f);
  const scope = directorFilmProgressionRepairScope(f.project, f.allocation, f.map, f.review, { contextTokens: 16384 });
  const response = focusedAnswer(f.map, scope.requestedEventIds, scope);
  response.speechOwnership['0'].eventId = 'event_2';
  response.entries.event_4.optionalDialogueEdits.N0 = { operation: 'delete', reason: 'Remove only this unsupported optional echo.' };
  const merged = normalizeDirectorFilmProgressionRepair(response, f.project, f.allocation, f.map, f.review, { scope });
  assert.equal(merged.entries[2].dialogue[0].text, f.map.sourceSpeech[0].text);
  assert.deepEqual(merged.entries[4].dialogue, []); assert.deepEqual(merged.entries[4].newDialogue, []);
  for (const mutate of [
    value => { value.speechOwnership['0'].characterId = 'milo'; },
    value => { value.speechOwnership['0'].usage = 'context'; value.speechOwnership['0'].eventId = null; value.speechOwnership['0'].characterId = null; },
    value => { value.speechOwnership['0'].text = 'Changed original words.'; },
    value => { delete value.speechOwnership['0']; },
  ]) {
    const changed = clone(response); mutate(changed);
    assert.throws(() => normalizeDirectorFilmProgressionRepair(changed, f.project, f.allocation, f.map, f.review, { scope }));
  }
  assert.deepEqual(f, before);
});

test('focused ownership is selected once across pages and cannot move a source occurrence into or out of the actual fixed prefix', () => {
  const f = fixture(), raw = answer(f); own(raw, 0, 0, 'faye'); own(raw, 1, 4, 'milo');
  const map = normalizeDirectorFilmProgression(raw, f.project, f.allocation), critic = reviewAnswer(map);
  critic.sequence = judgment('needs-revision', 'Clarify the complete editable progression while retaining the performed opening.');
  const review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map);
  const scope = directorFilmProgressionRepairScope(f.project, f.allocation, map, review,
    { contextTokens: 16384, prefixLength: 1, requestedEventIds: ['event_1'] });
  const output = focusedAnswer(map, scope.requestedEventIds, scope); output.speechOwnership['1'].eventId = 'event_3';
  for (const [sourceIndex, eventId] of [['0', 'event_2'], ['1', 'event_0']]) {
    const forbidden = clone(output); forbidden.speechOwnership[sourceIndex].eventId = eventId;
    assert.throws(() => normalizeDirectorFilmProgressionRepair(forbidden, f.project, f.allocation, map, review, { scope }));
  }
  const merged = normalizeDirectorFilmProgressionRepair(output, f.project, f.allocation, map, review, { scope });
  assert.deepEqual(merged.entries[0], map.entries[0]);
  const next = directorFilmProgressionRepairScope(f.project, f.allocation, map, review,
    { contextTokens: 16384, prefixLength: 1, currentProposal: merged, completedEventIds: ['event_1'] });
  assert.equal(next.writeSpeechOwnership, false); assert.equal(next.schema.properties.speechOwnership, undefined);
  assert.deepEqual(payload(next).fixedSpeechOwnership, merged.speechOwnership);
  const second = focusedAnswer(merged, next.requestedEventIds, next);
  const overwritten = clone(second); overwritten.speechOwnership = clone(merged.speechOwnership); overwritten.speechOwnership['1'].eventId = 'event_4';
  assert.throws(() => normalizeDirectorFilmProgressionRepair(overwritten, f.project, f.allocation, map, review, { scope: next, currentProposal: merged }));
  const final = normalizeDirectorFilmProgressionRepair(second, f.project, f.allocation, map, review, { scope: next, currentProposal: merged });
  assert.deepEqual(final.speechOwnership, merged.speechOwnership); assert.deepEqual(final.entries[0], map.entries[0]);
  assert.equal(final.semanticApproval, false);
});

test('relocating restored source speech retains its original echo archive without leaving a copied line at the old owner', () => {
  const f = bindGeneratedStory(fixture()), raw = answer(f);
  const original = payload(directorFilmProgressionScope(f.project, f.allocation)).sourceSpeech[0];
  own(raw, 0, 4, 'faye'); own(raw, 1, 5, 'milo');
  raw.entries[4].newDialogue = [{ characterId: 'faye', text: original.text, delivery: original.delivery }];
  const map = normalizeDirectorFilmProgression(raw, f.project, f.allocation), before = clone(map), critic = reviewAnswer(map);
  assert.equal(map.sourceEchoReassociations.length, 1);
  critic.entries[0].progression = judgment('needs-revision', 'Clarify the preparation and source speech moment.');
  const review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map);
  const scope = directorFilmProgressionRepairScope(f.project, f.allocation, map, review, { contextTokens: 16384 });
  const output = focusedAnswer(map, scope.requestedEventIds, scope); output.speechOwnership['0'].eventId = 'event_2';
  const merged = normalizeDirectorFilmProgressionRepair(output, f.project, f.allocation, map, review, { scope });
  assert.equal(merged.sourceEchoReassociations, undefined);
  assert.deepEqual(merged.entries[4].newDialogue, []); assert.deepEqual(merged.entries[4].dialogue, []);
  assert.equal(merged.entries[2].dialogue[0].text, original.text);
  assert.equal(directorFilmProgressionCurrent(f.project, f.allocation, merged), true);
  assert.deepEqual(map, before, 'The rejected map retains its complete exact diagnostic witness in its archive.');
});

test('speech source-before and source-after evidence stays distinct from a reordered proposed moment before judgment', () => {
  const f = fixture(3);
  f.project.story.script = 'The performer approaches the doorway and whispers, \'We can begin.\' The door closes. The performer waits in the quiet room.';
  const raw = answer(f); own(raw, 0, 2, 'faye');
  raw.entries[0].development = 'The performer approaches the doorway.'; raw.entries[0].result = 'The doorway is open.';
  raw.entries[1].incoming = raw.entries[0].result; raw.entries[1].development = 'The door closes.'; raw.entries[1].result = 'The performer waits behind the closed door.';
  raw.entries[2].incoming = raw.entries[1].result; raw.entries[2].development = 'The performer whispers after the doorway has already closed.';
  const map = normalizeDirectorFilmProgression(raw, f.project, f.allocation), scope = directorFilmProgressionReviewScope(f.project, f.allocation, map, { contextTokens: 16384 });
  const request = payload(scope), line = request.performedDeliveries[0];
  assert.deepEqual([line.eventIndex, line.startSeconds, line.endSeconds, line.deliveryIndex], [2, 20, 30, 0]);
  assert.equal(request.originalStory.script, f.project.story.script);
  assert.match(request.speechComparisons[0].sourceContext.before.text, /whispers/);
  assert.match(request.speechComparisons[0].sourceContext.after.text, /The door closes/);
  assert.deepEqual(Object.keys(scope.schema.properties.speech.properties['0'].properties).slice(0, 3), ['sourceIndex', 'temporalEvidence', 'temporalTrace']);
  const critic = reviewAnswer(map);
  critic.speech[0].temporalTrace = { ...critic.speech[0].temporalTrace, sourceBefore: 'The performer approaches the still-open doorway.',
    sourceAfter: 'The door closes after the original whispered words.',
    proposedMoment: 'D0', deliveryMeaning: 'The proposed original utterance is in event_2, after event_1 has closed the doorway.' };
  critic.speech[0].comparison = judgment('needs-revision', 'Realize the source-described spoken moment before the closing development.');
  const review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map, { scope });
  assert.equal(review.verdict, 'needs-revision'); assert.deepEqual(review.speech[0].temporalTrace, critic.speech[0].temporalTrace);
  const repair = directorFilmProgressionRepairScope(f.project, f.allocation, map, review, { contextTokens: 16384 });
  const finding = writerFindingEvidence(payload(repair)).find(row => row.scope === 'source-speech:0');
  assert.deepEqual(finding.temporalTrace, critic.speech[0].temporalTrace);
  assert.deepEqual(finding.sourceEvidence, review.speech[0].sourceEvidence);
  assert.deepEqual(finding.temporalSourceEvidence, review.speech[0].temporalSourceEvidence);
  assert.equal(finding.traceAuthority, 'fallible-reviewer-interpretation');
  assert.equal(f.project.story.script, request.originalStory.script);
  for (const key of ['sourceBefore', 'sourceAfter', 'proposedMoment', 'deliveryMeaning']) {
    const incomplete = clone(critic); incomplete.speech[0].temporalTrace[key] = ' ';
    assert.throws(() => normalizeDirectorFilmProgressionReview(incomplete, f.project, f.allocation, map));
  }
});

test('literal temporal witnesses cannot turn a later source sentence into source-before evidence', () => {
  const f = fixture(3);
  f.project.story.script = 'The researcher reaches the console and says, "Ready." The lights turn off. She waits in darkness.';
  f.project.script = 'Keep the original spoken moment and all later developments.';
  const raw = answer(f); own(raw, 0, 2, 'faye');
  raw.entries[0].development = 'The researcher reaches the console.';
  raw.entries[1].development = 'The lights turn off.';
  raw.entries[2].development = 'The researcher speaks while waiting in darkness.';
  const map = normalizeDirectorFilmProgression(raw, f.project, f.allocation);
  const scope = directorFilmProgressionReviewScope(f.project, f.allocation, map, { contextTokens: 16384 });
  const request = payload(scope), context = request.speechComparisons[0].sourceContext;
  assert.equal(context.before.endOffset, context.utterance.startOffset);
  assert.equal(context.after.startOffset, context.utterance.endOffset);
  assert.equal(context.before.text.includes('lights turn off'), false);
  assert.match(context.after.text, /lights turn off/);
  for (const witness of Object.values(context))
    assert.equal(witness.text, f.project.story.script.slice(witness.startOffset, witness.endOffset));
  const critic = reviewAnswer(map);
  critic.speech[0].temporalEvidence.proposedBeforeEventIds = ['event_0'];
  critic.speech[0].temporalEvidence.proposedAfterEventIds = ['event_1'];
  critic.speech[0].temporalTrace.sourceBefore = 'The lights have already turned off.';
  critic.speech[0].comparison = judgment('needs-revision', 'Compare the exact source occurrence before the lights change with its later proposed delivery.');
  const before = clone({ f, map, critic });
  const review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map, { scope });
  assert.deepEqual(review.speech[0].temporalSourceEvidence.sourceContext, context);
  assert.equal(review.speech[0].temporalTrace.sourceBefore, critic.speech[0].temporalTrace.sourceBefore,
    'The reviewer interpretation is archived exactly, not promoted into source evidence or silently corrected.');
  assert.deepEqual(review.speech[0].temporalSourceEvidence.proposedAfter[0], {
    eventIndex: 1, eventId: 'event_1', shotId: 'shot_1', startSeconds: 10, endSeconds: 20,
    incoming: map.entries[1].incoming, development: raw.entries[1].development, result: map.entries[1].result,
  });
  const repair = directorFilmProgressionRepairScope(f.project, f.allocation, map, review, { contextTokens: 16384 });
  const finding = writerFindingEvidence(payload(repair)).find(row => row.scope === 'source-speech:0');
  assert.deepEqual(finding.temporalSourceEvidence, review.speech[0].temporalSourceEvidence);
  assert.equal(payload(repair).originalStory.script, f.project.story.script);
  assert.equal(payload(repair).userAuthority.script, f.project.script);
  assert.equal(review.semanticApproval, false); assert.equal(review.pixelApproval, false);
  const forgery = clone(review); forgery.speech[0].temporalSourceEvidence.sourceContext.before.text += ' Forged authority.';
  assert.throws(() => directorFilmProgressionRepairProposal(f.project, f.allocation, map, forgery), /complete current typed review/);
  assert.deepEqual({ f, map, critic }, before);
});

test('temporal aliases bind each repeated Unicode occurrence and retain complete long exact excerpts', () => {
  const f = fixture(2);
  const description = '새벽의 Ω 연구실에서 😀 빛의 변화를 바라보며 '.repeat(24);
  f.project.story.script = `${description}Faye says, "다시 시작해." The instrument changes. ${description}Faye says, "다시 시작해." The instrument settles.`;
  const raw = answer(f); own(raw, 0, 0, 'faye'); own(raw, 1, 1, 'faye');
  const map = normalizeDirectorFilmProgression(raw, f.project, f.allocation);
  const scope = directorFilmProgressionReviewScope(f.project, f.allocation, map, { contextTokens: 16384 });
  const request = payload(scope), critic = reviewAnswer(map), sourceBefore = clone(f.project.story);
  assert.equal(request.originalStory.script, f.project.story.script);
  assert.equal(request.speechComparisons[0].sourceContext.before.text.length > 200, true);
  const review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map, { scope });
  for (const [index, row] of review.speech.entries()) {
    const witnesses = row.temporalSourceEvidence.sourceContext;
    assert.equal(witnesses.utterance.ref, 'U' + index);
    assert.equal(witnesses.utterance.text, f.project.story.script.slice(map.sourceSpeech[index].startOffset, map.sourceSpeech[index].endOffset));
    for (const witness of Object.values(witnesses))
      assert.equal(witness.text, f.project.story.script.slice(witness.startOffset, witness.endOffset));
  }
  assert.notEqual(review.speech[0].temporalSourceEvidence.sourceContext.utterance.startOffset,
    review.speech[1].temporalSourceEvidence.sourceContext.utterance.startOffset);
  for (const key of ['sourceBeforeRef', 'sourceOccurrenceRef', 'sourceAfterRef']) {
    const changed = clone(critic); changed.speech[0].temporalEvidence[key] = critic.speech[1].temporalEvidence[key];
    assert.throws(() => normalizeDirectorFilmProgressionReview(changed, f.project, f.allocation, map), /this exact original occurrence/);
  }
  const reordered = clone(critic); reordered.speech[0].temporalEvidence.proposedAfterEventIds = ['event_1', 'event_0'];
  assert.throws(() => normalizeDirectorFilmProgressionReview(reordered, f.project, f.allocation, map), /supplied slot order/);
  const unknown = clone(critic); unknown.speech[0].temporalEvidence.sourceAfterRef = 'A999';
  assert.throws(() => normalizeDirectorFilmProgressionReview(unknown, f.project, f.allocation, map), { code: 'director_film_progression_invalid' });
  assert.deepEqual(f.project.story, sourceBefore);
});

test('an isolated narrated quotation has exact empty before and after witnesses without imposing actors', () => {
  const f = fixture(1); f.project.story.script = '"A quiet beginning."';
  f.project.story.characters = []; f.project.story.locations = [];
  const raw = { speechOwnership: { 0: { usage: 'context', eventId: null, characterId: null } }, entries: [{
    eventId: 'event_0', incoming: 'A cloud hangs over an empty sea.', development: 'The cloud slowly brightens.',
    result: 'Soft light reaches the still sea.', characterIds: [], locationId: '', newDialogue: [] }] };
  const map = normalizeDirectorFilmProgression(raw, f.project, f.allocation);
  const scope = directorFilmProgressionReviewScope(f.project, f.allocation, map, { contextTokens: 8192 });
  const context = payload(scope).speechComparisons[0].sourceContext;
  assert.equal(context.before.text, ''); assert.equal(context.after.text, '');
  assert.equal(context.utterance.text, f.project.story.script);
  const critic = reviewAnswer(map), review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map, { scope });
  assert.deepEqual(review.entries[0].participantIds, []); assert.equal(review.speech[0].usage, 'context');
  assert.equal(review.verdict, 'coherent'); assert.equal(review.semanticApproval, false); assert.equal(review.pixelApproval, false);
  assert.deepEqual(review.speech[0].temporalSourceEvidence.proposedBefore, []);
  assert.deepEqual(review.speech[0].temporalSourceEvidence.proposedAfter, []);
});

test('temporal evidence records the reviewer comparison without app-authored semantic approval or context truncation', () => {
  const f = fixture(2), map = normalizeDirectorFilmProgression(answer(f), f.project, f.allocation);
  const critic = reviewAnswer(map);
  critic.speech[0].temporalEvidence.proposedBeforeEventIds = [];
  critic.speech[0].temporalEvidence.proposedAfterEventIds = ['event_0'];
  const review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map);
  assert.equal(review.verdict, 'coherent', 'The code binds exact evidence; it does not decide a causal interpretation from event index alone.');
  assert.equal(review.semanticApproval, false); assert.equal(review.pixelApproval, false);
  const long = fixture(2); long.project.story.script = 'Original uninterrupted narrative '.repeat(2000) + 'Faye says, "Ready."';
  const longMap = normalizeDirectorFilmProgression(answer(long), long.project, long.allocation), before = clone(long.project);
  assert.throws(() => directorFilmProgressionReviewScope(long.project, long.allocation, longMap, { contextTokens: 16384 }), error =>
    error.code === 'director_film_progression_context_too_large' && error.inputTokens > error.inputBudget && /Nothing was truncated/.test(error.message));
  assert.deepEqual(long.project, before);
});

test('a reordered delivery is compared beside its exact actual owner and neighbors, separately from a proposed correction', () => {
  const f = fixture(4);
  f.project.story.script = 'The researcher approaches the console and says, "Ready." The instrument powers down. She waits in the quiet room.';
  f.project.script = 'Retain the original spoken moment and conclusion.';
  const raw = answer(f); own(raw, 0, 2, 'faye');
  raw.entries[0].development = 'The researcher approaches the console.';
  raw.entries[1].development = 'The instrument powers down.';
  raw.entries[2].incoming = 'The researcher stands beside the powered-down instrument.';
  raw.entries[2].development = 'The researcher speaks in the quiet room.';
  raw.entries[2].result = 'She continues waiting beside the unpowered console.';
  const map = normalizeDirectorFilmProgression(raw, f.project, f.allocation);
  const scope = directorFilmProgressionReviewScope(f.project, f.allocation, map, { contextTokens: 16384 });
  const request = payload(scope), source = request.speechComparisons[0], context = source.proposedDeliveryContext;
  assert.deepEqual(context.performedDelivery, request.performedDeliveries[0]);
  assert.equal(context.momentRef, 'D0');
  assert.deepEqual([context.owningEvent.eventId, context.owningEvent.eventIndex, context.owningEvent.startSeconds, context.owningEvent.endSeconds],
    ['event_2', 2, 20, 30]);
  for (const [key, index] of [['precedingEvent', 1], ['owningEvent', 2], ['followingEvent', 3]]) {
    for (const field of ['eventId', 'shotId', 'incoming', 'development', 'result', 'startSeconds', 'endSeconds'])
      assert.deepEqual(context[key][field], map.entries[index][field]);
  }
  assert.equal(request.originalStory.script, f.project.story.script);
  assert.deepEqual(request.userAuthority.script, f.project.script);
  assert.deepEqual(request.proposedProgression, map.entries);
  assert.equal(source.sourceContext.before.text.includes('powers down'), false);
  assert.match(source.sourceContext.after.text, /instrument powers down/);
  const critic = reviewAnswer(map);
  critic.speech[0].temporalEvidence.proposedBeforeEventIds = ['event_0'];
  critic.speech[0].temporalEvidence.proposedAfterEventIds = ['event_1'];
  critic.speech[0].temporalTrace.deliveryMeaning = 'The actual D0 is in event_2 after event_1 powers down; the source spoken occurrence precedes that change.';
  critic.speech[0].eventId = 'event_0';
  critic.speech[0].comparison = judgment('needs-revision', 'Assign the original words to the source-described moment before the instrument powers down.');
  const before = clone({ f, map, critic });
  const review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map, { scope });
  assert.equal(review.verdict, 'needs-revision');
  assert.deepEqual(review.speech[0].temporalSourceEvidence.proposedDeliveryContext, context);
  assert.equal(review.speech[0].eventId, 'event_0', 'The recommended owner stays distinct from the compared current owner.');
  assert.equal(review.speech[0].proposedAssignment.eventId, 'event_2');
  const repair = directorFilmProgressionRepairScope(f.project, f.allocation, map, review, { contextTokens: 16384 });
  const finding = writerFindingEvidence(payload(repair)).find(row => row.scope === 'source-speech:0');
  assert.deepEqual(finding.temporalSourceEvidence.proposedDeliveryContext, context);
  const forged = clone(review); forged.speech[0].temporalSourceEvidence.proposedDeliveryContext.owningEvent.development = 'An invented earlier event.';
  assert.throws(() => directorFilmProgressionRepairProposal(f.project, f.allocation, map, forged), /complete current typed review/);
  const inventedRef = clone(critic); inventedRef.speech[0].temporalTrace.proposedMoment = 'unperformed';
  assert.throws(() => normalizeDirectorFilmProgressionReview(inventedRef, f.project, f.allocation, map), /exact current performed delivery reference/);
  assert.deepEqual({ f, map, critic }, before);
  assert.equal(review.semanticApproval, false); assert.equal(review.pixelApproval, false);
});

test('within-event source-role correspondences retain actual delivery authority and independent chronology judgment', () => {
  const f = fixture(3), map = normalizeDirectorFilmProgression(answer(f), f.project, f.allocation);
  const critic = reviewAnswer(map), first = critic.speech[0];
  assert.equal(map.entries[1].speechAssignments[0].sourceIndex, 0);
  for (const [before, after] of [[['event_1'], ['event_1']], [['event_0'], ['event_0']], [['event_1'], []], [[], ['event_1']]]) {
    const changed = clone(critic);
    changed.speech[0].temporalEvidence.proposedBeforeEventIds = before;
    changed.speech[0].temporalEvidence.proposedAfterEventIds = after;
    const review = normalizeDirectorFilmProgressionReview(changed, f.project, f.allocation, map);
    assert.deepEqual(review.speech[0].temporalEvidence.proposedBeforeEventIds, before);
    assert.deepEqual(review.speech[0].temporalEvidence.proposedAfterEventIds, after);
    assert.equal(review.speech[0].temporalSourceEvidence.proposedDeliveryContext.owningEvent.eventId, 'event_1');
    assert.deepEqual(review.speech[0].temporalTrace.chronology, changed.speech[0].temporalTrace.chronology);
    assert.equal(review.semanticApproval, false);
  }
  const withinEvent = clone(critic);
  withinEvent.speech[0].temporalEvidence.proposedBeforeEventIds = [];
  withinEvent.speech[0].temporalEvidence.proposedAfterEventIds = [];
  const review = normalizeDirectorFilmProgressionReview(withinEvent, f.project, f.allocation, map);
  assert.equal(review.speech[0].temporalTrace.proposedMoment, first.temporalTrace.proposedMoment);
  assert.equal(review.speech[0].temporalSourceEvidence.proposedDeliveryContext.owningEvent.development, map.entries[1].development);
  assert.equal(review.semanticApproval, false); assert.equal(review.pixelApproval, false);
  const negative = clone(critic);
  negative.speech[0].temporalEvidence.proposedBeforeEventIds = ['event_1'];
  negative.speech[0].temporalEvidence.proposedAfterEventIds = ['event_1'];
  negative.speech[0].temporalTrace.chronology = judgment('needs-revision', 'Clarify the different before and after developments within this event.');
  const negativeReview = normalizeDirectorFilmProgressionReview(negative, f.project, f.allocation, map);
  assert.equal(negativeReview.verdict, 'needs-revision', 'Relaxing correspondence transport never overrules independent semantic criticism.');
  assert.equal(directorFilmProgressionRepairScope(f.project, f.allocation, map, negativeReview, { contextTokens: 16384 }).requestedEventIds[0], 'event_1');
  for (const ids of [['event_0', 'event_0'], ['event_2', 'event_0'], ['unknown-event']]) {
    const changed = clone(critic); changed.speech[0].temporalEvidence.proposedBeforeEventIds = ids;
    assert.throws(() => normalizeDirectorFilmProgressionReview(changed, f.project, f.allocation, map));
  }
});

test('identical repeated speech binds its own delivery reference while contextual quotation has no invented owner', () => {
  const f = fixture(3);
  f.project.story.script = 'A screen shows "Restart." Faye says, "Ready." The machine shifts. Faye says, "Ready." The machine settles.';
  const raw = answer(f); own(raw, 1, 0, 'faye'); own(raw, 2, 2, 'faye');
  const map = normalizeDirectorFilmProgression(raw, f.project, f.allocation);
  const scope = directorFilmProgressionReviewScope(f.project, f.allocation, map, { contextTokens: 16384 });
  const request = payload(scope), contexts = request.speechComparisons.map(row => row.proposedDeliveryContext);
  assert.deepEqual(contexts.map(row => row.momentRef), ['unperformed', 'D0', 'D1']);
  assert.deepEqual(contexts[0], { momentRef: 'unperformed', performedDelivery: null, precedingEvent: null, owningEvent: null, followingEvent: null });
  assert.equal(contexts[1].precedingEvent, null); assert.equal(contexts[2].followingEvent, null);
  assert.notEqual(contexts[1].performedDelivery.sourceIndex, contexts[2].performedDelivery.sourceIndex);
  assert.equal(contexts[1].performedDelivery.text, contexts[2].performedDelivery.text);
  const critic = reviewAnswer(map), wrong = clone(critic);
  wrong.speech[1].temporalTrace.proposedMoment = 'D1';
  assert.throws(() => normalizeDirectorFilmProgressionReview(wrong, f.project, f.allocation, map), /exact current performed delivery reference/);
  const recommendation = clone(critic);
  recommendation.speech[0].usage = 'spoken'; recommendation.speech[0].eventId = 'event_0'; recommendation.speech[0].speakerId = 'faye';
  recommendation.speech[0].comparison = judgment('needs-revision', 'Compare whether the human intended this screen quotation to be read aloud before proposing an owner.');
  const review = normalizeDirectorFilmProgressionReview(recommendation, f.project, f.allocation, map);
  assert.equal(review.speech[0].temporalTrace.proposedMoment, 'unperformed');
  assert.equal(review.speech[0].temporalSourceEvidence.proposedDeliveryContext.owningEvent, null);
  assert.equal(review.verdict, 'needs-revision');
  assert.equal(review.semanticApproval, false); assert.equal(review.pixelApproval, false);
});

test('native speech branches bind each original index, source witnesses and actual delivery without deciding attribution', () => {
  const f = fixture(3);
  f.project.story.script = 'A screen shows "Restart." Faye says, "Ready." The machine changes. Faye says, "Ready." The machine settles.';
  const raw = answer(f); own(raw, 1, 0, 'faye'); own(raw, 2, 2, 'faye');
  const map = normalizeDirectorFilmProgression(raw, f.project, f.allocation), before = clone({ f, map });
  const scope = directorFilmProgressionReviewScope(f.project, f.allocation, map, { contextTokens: 16384 });
  const request = payload(scope), branches = Object.values(scope.schema.properties.speech.properties);
  assert.equal(branches.length, 3);
  branches.forEach((branch, sourceIndex) => {
    assert.deepEqual(branch.properties.sourceIndex.enum, [sourceIndex]);
    const evidence = branch.properties.temporalEvidence.properties;
    assert.deepEqual(evidence.sourceBeforeRef.enum, ['B' + sourceIndex]);
    assert.deepEqual(evidence.sourceOccurrenceRef.enum, ['U' + sourceIndex]);
    assert.deepEqual(evidence.sourceAfterRef.enum, ['A' + sourceIndex]);
    assert.deepEqual(branch.properties.temporalTrace.properties.proposedMoment.enum,
      [request.speechComparisons[sourceIndex].proposedDeliveryContext.momentRef]);
    assert.equal(branch.properties.comparison.$ref, '#/$defs/judgment');
    assert.equal(branch.properties.eventId.enum.includes(null), true);
    assert.equal(branch.properties.usage.enum.includes('uncertain'), true);
  });
  const critic = reviewAnswer(map);
  validateLocalAiOutput(critic, scope.schema);
  for (const edit of [
    changed => { changed.speech[0].temporalTrace.proposedMoment = 'D0'; },
    changed => { changed.speech[1].temporalTrace.proposedMoment = 'D1'; },
    changed => { changed.speech[1].temporalEvidence.sourceBeforeRef = 'B2'; },
    changed => { changed.speech[1].temporalEvidence.sourceOccurrenceRef = 'U0'; },
    changed => { changed.speech[1].temporalEvidence.sourceAfterRef = 'A0'; },
    changed => { changed.speech[1].sourceIndex = 0; },
  ]) {
    const changed = clone(critic); edit(changed);
    assert.throws(() => validateLocalAiOutput(changed, scope.schema), { code: 'invalid-ai-output' });
  }
  const interpretation = clone(critic);
  interpretation.speech[0].usage = 'spoken'; interpretation.speech[0].speakerId = 'faye'; interpretation.speech[0].eventId = 'event_1';
  interpretation.speech[0].comparison = judgment('needs-revision', 'Determine whether the screen quotation was intended to be read aloud before adding performed speech.');
  validateLocalAiOutput(interpretation, scope.schema);
  const reviewed = normalizeDirectorFilmProgressionReview(interpretation, f.project, f.allocation, map, { scope });
  assert.equal(reviewed.speech[0].temporalTrace.proposedMoment, 'unperformed');
  assert.equal(reviewed.speech[0].eventId, 'event_1');
  assert.equal(reviewed.verdict, 'needs-revision');
  assert.equal(reviewed.semanticApproval, false); assert.equal(reviewed.pixelApproval, false);
  assert.deepEqual({ f, map }, before);
});

test('multiple speech diagnoses supply one event replacement task with complete separate original and optional lines', () => {
  const f = rejectedDeliveryFixture(), critic = reviewAnswer(f.map);
  critic.speech[0].comparison = judgment('needs-revision', 'Compare the restored original occurrence with the redundant optional addition.');
  critic.deliveries[1].comparison = judgment('needs-revision', 'Revise this exact optional new-proposal addition according to the full original and human intent.');
  f.review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, f.map);
  const before = clone(f), repair = directorFilmProgressionRepairProposal(f.project, f.allocation, f.map, f.review);
  assert.equal(repair.writerFindings.length, 2);
  const scope = directorFilmProgressionRepairScope(f.project, f.allocation, f.map, f.review, { contextTokens: 16384 });
  const request = payload(scope);
  assert.deepEqual(scope.requestedEventIds, ['event_4']);
  assert.equal(request.eventEditTasks.length, 1); assert.deepEqual(request.writerFindings, []);
  const task = request.eventEditTasks[0];
  assert.equal(task.eventId, 'event_4'); assert.equal(task.updateKind, 'complete-entry-replacement');
  assert.equal(task.speechEditOutput, 'decide-each-existing-optional-addition-once-then-add-only-new-lines');
  assert.deepEqual(task.findingRefs, ['F0', 'F1']);
  assert.deepEqual(task.findingRefs.map(ref => request.findingEvidence[ref]), repair.writerFindings);
  assert.deepEqual(Object.values(request.findingEvidence), repair.writerFindings);
  assert.deepEqual(task.optionalDialogue.map(row => ({ characterId: row.characterId, text: row.text, delivery: row.delivery })), f.map.entries[4].newDialogue);
  assert.deepEqual(task.optionalDialogue.map(row => [row.editRef, row.eventId, row.origin]), [['N0', 'event_4', 'new-proposal']]);
  assert.deepEqual(task.automaticallyRestoredOriginalDeliveries.map(row => ({ origin: row.origin, sourceIndex: row.sourceIndex, text: row.text })),
    [{ origin: 'source-occurrence', sourceIndex: 0, text: f.map.sourceSpeech[0].text }]);
  assert.deepEqual(request.originalStory.script, f.project.story.script);
  assert.deepEqual(request.currentProgression, f.map.entries);
  assert.match(scope.messages[0].content, /Execute EACH optionalDialogue editRef's native editPlan exactly once/);
  assert.match(scope.messages[0].content, /never optional keep\/delete\/rewrite targets/);
  const keep = normalizeDirectorFilmProgressionRepair(focusedAnswer(f.map, scope.requestedEventIds, scope), f.project, f.allocation, f.map, f.review, { scope });
  assert.deepEqual(keep, f.map, 'Criticism and task grouping never delete an addition automatically.');
  const response = focusedAnswer(f.map, scope.requestedEventIds, scope);
  response.entries.event_4.optionalDialogueEdits.N0 = { operation: 'delete', reason: 'The writer removes the optional redundant addition, retaining every restored original.' };
  critic.deliveries[1].editPlan = { operation: 'delete' };
  const deletionReview = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, f.map);
  const deletionScope = directorFilmProgressionRepairScope(f.project, f.allocation, f.map, deletionReview, { contextTokens: 16384 });
  const changed = normalizeDirectorFilmProgressionRepair(response, f.project, f.allocation, f.map, deletionReview, { scope: deletionScope });
  assert.deepEqual(changed.entries[4].dialogue.map(row => row.text), [f.map.sourceSpeech[0].text]);
  assert.deepEqual(changed.speechOwnership, f.map.speechOwnership);
  assert.equal(changed.semanticApproval, false); assert.equal(changed.pixelApproval, false);
  assert.deepEqual(f, before);
});

test('source chronology is independently compared even when words, attribution and emotional meaning are coherent', () => {
  const f = fixture(3);
  f.project.story.script = 'Faye watches the instrument glow and says, "Ready." The instrument powers down. She accepts the silence.';
  const raw = answer(f); own(raw, 0, 2, 'faye');
  raw.entries[0].development = 'Faye watches the glowing instrument.';
  raw.entries[1].development = 'The instrument powers down.';
  raw.entries[2].development = 'Faye accepts the silence and speaks.';
  const map = normalizeDirectorFilmProgression(raw, f.project, f.allocation), critic = reviewAnswer(map), before = clone({ f, raw, map });
  critic.speech[0].temporalTrace.sourceRelation = 'The original spoken occurrence precedes the instrument powering down.';
  critic.speech[0].temporalTrace.proposedRelation = 'Actual D0 belongs to event_2, after event_1 has powered the instrument down.';
  critic.speech[0].temporalTrace.chronology = judgment('needs-revision', 'Move the source speech to its original moment before the instrument powers down.');
  critic.speech[0].eventId = 'event_0';
  assert.equal(critic.speech[0].comparison.verdict, 'coherent');
  const review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map);
  assert.equal(review.verdict, 'needs-revision');
  const repair = directorFilmProgressionRepairProposal(f.project, f.allocation, map, review);
  const finding = repair.writerFindings.find(row => row.scope === 'source-speech-chronology:0');
  assert.deepEqual(finding.temporalTrace, critic.speech[0].temporalTrace);
  assert.equal(finding.temporalSourceEvidence.proposedDeliveryContext.owningEvent.eventId, 'event_2');
  assert.equal(finding.proposedAssignment.eventId, 'event_2');
  assert.equal(finding.interpretedAssignment.eventId, 'event_0');
  assert.equal(repair.proposal.speechOwnership['0'].eventId, 'event_0');
  const scope = directorFilmProgressionRepairScope(f.project, f.allocation, map, review, { contextTokens: 16384 });
  assert.deepEqual(scope.targetEventIds, ['event_0', 'event_2']);
  assert.deepEqual(writerFindingEvidence(payload(scope)), repair.writerFindings);
  assert.equal(payload(scope).originalStory.script, f.project.story.script);
  assert.equal(payload(scope).originalStory.endingPrompt, f.project.story.endingPrompt);
  assert.equal(review.semanticApproval, false); assert.equal(repair.proposal.semanticApproval, false);
  assert.deepEqual({ f, raw, map }, before);
});

test('chronology judgments are complete independent readings, not an automatic lexical or event-order rule', () => {
  const f = fixture(3); f.project.script = 'Present the final words as a recollection after the final note.';
  const map = normalizeDirectorFilmProgression(answer(f), f.project, f.allocation), critic = reviewAnswer(map);
  for (const mutate of [
    row => { delete row.temporalTrace.chronology; },
    row => { row.temporalTrace.sourceRelation = ' '; },
    row => { row.temporalTrace.proposedRelation = ' '; },
    row => { row.temporalTrace.chronology = judgment('needs-revision', ' '); },
  ]) {
    const changed = clone(critic); mutate(changed.speech[0]); const before = clone(changed);
    assert.throws(() => normalizeDirectorFilmProgressionReview(changed, f.project, f.allocation, map));
    assert.deepEqual(changed, before);
  }
  critic.speech[0].temporalTrace.chronology.reason = 'The complete human direction supports this purposeful nonlinear recollection.';
  const review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map);
  assert.equal(review.verdict, 'coherent');
  assert.deepEqual(review.speech[0].temporalTrace.chronology, critic.speech[0].temporalTrace.chronology);
  assert.equal(review.semanticApproval, false);
  const uncertain = clone(critic);
  uncertain.speech[0].temporalTrace.chronology = judgment('uncertain', 'Clarify whether the proposal follows the human recollection direction.');
  const uncertainReview = normalizeDirectorFilmProgressionReview(uncertain, f.project, f.allocation, map);
  const repair = directorFilmProgressionRepairProposal(f.project, f.allocation, map, uncertainReview);
  assert.equal(uncertainReview.verdict, 'needs-revision');
  assert.equal(repair.unresolved[0].kind, 'uncertain-source-interpretation');
  assert.deepEqual(repair.proposal.speechOwnership, map.speechOwnership, 'Uncertainty never mechanically relocates speech.');
});

test('focused optional operations require each exact existing identity and never accept original-delivery edit targets', () => {
  const f = rejectedDeliveryFixture(), scope = directorFilmProgressionRepairScope(f.project, f.allocation, f.map, f.review, { contextTokens: 16384 });
  const correct = focusedAnswer(f.map, scope.requestedEventIds, scope);
  for (const mutate of [
    value => { delete value.entries.event_4.optionalDialogueEdits.N0; },
    value => { value.entries.event_4.optionalDialogueEdits.N1 = { operation: 'delete', reason: 'Invented owner.' }; },
    value => { value.entries.event_4.optionalDialogueEdits.D0 = { operation: 'delete', reason: 'Original is read-only.' }; },
    value => { value.entries.event_4.optionalDialogueEdits.N0 = { operation: 'delete', reason: ' ' }; },
    value => { value.entries.event_4.optionalDialogueEdits.N0.operation = 'erase'; },
    value => { value.entries.event_4.optionalDialogueEdits.N0.line = f.map.entries[4].newDialogue[0]; },
    value => { delete value.entries.event_4.optionalDialogueEdits; value.entries.event_4.newDialogue = []; },
  ]) {
    const changed = clone(correct); mutate(changed); const before = clone({ f, changed });
    assert.throws(() => normalizeDirectorFilmProgressionRepair(changed, f.project, f.allocation, f.map, f.review, { scope }));
    assert.deepEqual({ f, changed }, before);
  }
  const deleteOnly = clone(correct);
  deleteOnly.entries.event_4.optionalDialogueEdits.N0 = { operation: 'delete', reason: 'The AI selects removal of only this optional addition.' };
  const merged = normalizeDirectorFilmProgressionRepair(deleteOnly, f.project, f.allocation, f.map, f.review, { scope });
  assert.equal(merged.entries[4].newDialogue.length, 0);
  assert.deepEqual(merged.entries[4].dialogue, [{ characterId: 'faye', text: f.map.sourceSpeech[0].text, delivery: '' }]);
  assert.deepEqual(merged.speechOwnership, f.map.speechOwnership);
  assert.deepEqual(merged.entries.filter(row => row.eventId !== 'event_4'), f.map.entries.filter(row => row.eventId !== 'event_4'));
});

test('identical optional repetitions have independent keep/delete operations without automatic deduplication', () => {
  const f = fixture(); f.project.script = 'Retain one intentional echo.';
  const raw = answer(f);
  raw.entries[4].newDialogue = [{ characterId: 'faye', text: 'An echo.', delivery: 'softly' }, { characterId: 'faye', text: 'An echo.', delivery: 'softly' }];
  const map = normalizeDirectorFilmProgression(raw, f.project, f.allocation), critic = reviewAnswer(map);
  critic.entries[4].progression = judgment('needs-revision', 'Interpret which echo the human direction intends to keep.');
  const keepCritic = clone(critic);
  critic.deliveries[1].comparison = judgment('needs-revision', 'Remove only the extra echo; the other intentionally repeated addition stays.');
  critic.deliveries[1].editPlan = { operation: 'delete' };
  const review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map);
  const scope = directorFilmProgressionRepairScope(f.project, f.allocation, map, review, { contextTokens: 16384 }), request = payload(scope);
  assert.deepEqual(request.eventEditTasks[0].optionalDialogue.map(row => [row.editRef, row.newDialogueIndex]), [['N0', 0], ['N1', 1]]);
  const keepReview = normalizeDirectorFilmProgressionReview(keepCritic, f.project, f.allocation, map);
  const keepScope = directorFilmProgressionRepairScope(f.project, f.allocation, map, keepReview, { contextTokens: 16384 });
  const keep = normalizeDirectorFilmProgressionRepair(focusedAnswer(map, keepScope.requestedEventIds, keepScope), f.project, f.allocation, map, keepReview, { scope: keepScope });
  assert.equal(keep.entries[4].newDialogue.length, 2);
  const response = focusedAnswer(map, scope.requestedEventIds, scope);
  response.entries.event_4.optionalDialogueEdits.N0 = { operation: 'delete', reason: 'Keep the human-supported later echo only.' };
  const merged = normalizeDirectorFilmProgressionRepair(response, f.project, f.allocation, map, review, { scope });
  assert.deepEqual(merged.entries[4].newDialogue, [map.entries[4].newDialogue[1]]);
  assert.deepEqual(merged.speechOwnership, map.speechOwnership);
});

test('optional rewrite and genuinely additional speech remain separate creative choices under the same source authority', () => {
  const f = rejectedDeliveryFixture(), before = clone(f);
  const replacement = { characterId: 'faye', text: 'The next part is clearer now.', delivery: 'softly' };
  const critic = reviewAnswer(f.map);
  critic.deliveries[1].comparison = judgment('needs-revision', 'Give this optional addition a distinct contribution.');
  critic.deliveries[1].editPlan = { operation: 'rewrite', line: clone(replacement) };
  const review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, f.map);
  const scope = directorFilmProgressionRepairScope(f.project, f.allocation, f.map, review, { contextTokens: 16384 });
  const response = focusedAnswer(f.map, scope.requestedEventIds, scope);
  const addition = { characterId: 'milo', text: 'Let us listen together.', delivery: 'warmly' };
  response.entries.event_4.optionalDialogueEdits.N0 = { operation: 'rewrite', reason: 'Give this existing optional line a distinct contribution.', line: replacement };
  response.entries.event_4.additionalDialogue = [addition]; response.entries.event_4.characterIds = ['faye', 'milo'];
  const merged = normalizeDirectorFilmProgressionRepair(response, f.project, f.allocation, f.map, review, { scope });
  assert.deepEqual(merged.entries[4].newDialogue, [replacement, addition]);
  assert.equal(merged.entries[4].dialogue[0].text, f.map.sourceSpeech[0].text);
  assert.deepEqual(merged.sourceSpeech, f.map.sourceSpeech); assert.deepEqual(merged.speechOwnership, f.map.speechOwnership);
  assert.equal(merged.semanticApproval, false); assert.equal(merged.pixelApproval, false);
  assert.deepEqual(f, before);
});

test('whole-film silence provides empty optional edit keys and cannot introduce added performed speech', () => {
  const f = fixture(); f.project.idea = 'Make a silent film with no dialogue.';
  const raw = answer(f), map = normalizeDirectorFilmProgression(raw, f.project, f.allocation), critic = reviewAnswer(map);
  critic.entries[0].progression = judgment('needs-revision', 'Clarify the opening silent passage.');
  const review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map);
  const scope = directorFilmProgressionRepairScope(f.project, f.allocation, map, review, { contextTokens: 16384 });
  assert.equal(payload(scope).noSpeech, true);
  assert.deepEqual(payload(scope).eventEditTasks[0].optionalDialogue, []);
  const response = focusedAnswer(map, scope.requestedEventIds, scope);
  response.entries.event_0.additionalDialogue = [{ characterId: '', text: 'An unwanted voice.', delivery: '' }];
  assert.throws(() => normalizeDirectorFilmProgressionRepair(response, f.project, f.allocation, map, review, { scope }));
});

test('a native delivery edit plan binds the exact optional operation and replacement while originals remain read-only', () => {
  const f = rejectedDeliveryFixture('We begin now.', 'We begin now'), before = clone(f);
  const scope = directorFilmProgressionRepairScope(f.project, f.allocation, f.map, f.review, { contextTokens: 16384 });
  const task = payload(scope).eventEditTasks[0];
  assert.deepEqual(task.optionalDialogue[0].editPlan, { operation: 'delete' });
  assert.deepEqual(task.automaticallyRestoredOriginalDeliveries.map(row => row.text), ['We begin now.']);
  const response = focusedAnswer(f.map, scope.requestedEventIds, scope);
  const unchangedRewrite = clone(response);
  unchangedRewrite.entries.event_4.optionalDialogueEdits.N0 = { operation: 'rewrite', reason: 'An unchanged rewrite is not the selected removal.',
    line: clone(f.map.entries[4].newDialogue[0]) };
  assert.throws(() => normalizeDirectorFilmProgressionRepair(unchangedRewrite, f.project, f.allocation, f.map, f.review, { scope }), /allowed choices/);
  const retained = clone(response); retained.entries.event_4.optionalDialogueEdits.N0.operation = 'keep';
  assert.throws(() => normalizeDirectorFilmProgressionRepair(retained, f.project, f.allocation, f.map, f.review, { scope }), /allowed choices/);
  const changed = normalizeDirectorFilmProgressionRepair(response, f.project, f.allocation, f.map, f.review, { scope });
  assert.deepEqual(changed.entries[4].dialogue.map(row => row.text), ['We begin now.']);
  assert.equal(changed.semanticApproval, false);
  const forbidden = reviewAnswer(f.map); forbidden.deliveries[0].editPlan = { operation: 'delete' };
  assert.throws(() => normalizeDirectorFilmProgressionReview(forbidden, f.project, f.allocation, f.map));
  const replacement = { characterId: 'faye', text: 'The next passage is ready.', delivery: 'softly' };
  const critic = reviewAnswer(f.map);
  critic.deliveries[1].comparison = judgment('needs-revision', 'Replace this optional line with its distinct source-grounded contribution.');
  critic.deliveries[1].editPlan = { operation: 'rewrite', line: replacement };
  const review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, f.map);
  const rewriteScope = directorFilmProgressionRepairScope(f.project, f.allocation, f.map, review, { contextTokens: 16384 });
  const writer = focusedAnswer(f.map, rewriteScope.requestedEventIds, rewriteScope);
  writer.entries.event_4.optionalDialogueEdits.N0.line.text = 'Different unreviewed speech.';
  assert.throws(() => normalizeDirectorFilmProgressionRepair(writer, f.project, f.allocation, f.map, review, { scope: rewriteScope }), /allowed choices/);
  assert.deepEqual(f, before);
});

const optionalSourceRewriteFixture = () => JSON.parse(readFileSync(
  new URL('./fixtures/director-progression-optional-source-rewrite.json', import.meta.url), 'utf8'));

test('actual optional rewrite copying an original through whitespace requests review correction before freezing the writer', () => {
  const f = optionalSourceRewriteFixture(), before = clone(f);
  assert.equal(f.provenance.aiId, 'director_ai_1021e11e-d303-46bf-9713-5b46643ba89e');
  const scope = directorFilmProgressionReviewScope(f.project, f.allocation, f.map, { contextTokens: 16384 });
  // This native-shaped output satisfies the exact-string grammar. Its
  // whitespace-equivalent replacement violates the existing identity contract.
  validateLocalAiOutput(f.rawReview, scope.schema);
  assert.equal(f.rawReview.deliveries[1].editPlan.line.text.trim(), f.map.sourceSpeech[1].text);
  let rejected;
  assert.throws(() => normalizeDirectorFilmProgressionReview(f.rawReview, f.project, f.allocation, f.map, { scope }), error => {
    rejected = error;
    return error.statusCode === 422 && error.retryableOutput === true
      && error.code === 'director_film_progression_invalid'
      && /Optional delivery D1 rewrite copies original sourceIndex 1/.test(error.message);
  });
  assert.throws(() => directorFilmProgressionRepairScope(f.project, f.allocation, f.map, f.originalReview,
    { contextTokens: 16384 }), /rewrite copies original sourceIndex 1/);
  const correctedScope = directorFilmProgressionReviewScope(f.project, f.allocation, f.map,
    { contextTokens: 16384, correction: rejected.message });
  assert.deepEqual(correctedScope.schema, scope.schema, 'bounded correction retains every native choice and constraint');
  const request = payload(scope), correctedRequest = payload(correctedScope);
  assert.equal(correctedRequest.correction, rejected.message);
  delete correctedRequest.correction;
  assert.deepEqual(correctedRequest, request);
  assert.equal(request.originalStory.script, f.project.story.script);
  assert.equal(request.originalStory.endingPrompt, f.project.story.endingPrompt);
  assert.deepEqual(request.speechComparisons.map(row => [row.sourceIndex, row.text, row.startOffset, row.endOffset]),
    f.map.sourceSpeech.map(row => [row.sourceIndex, row.text, row.startOffset, row.endOffset]));
  assert.ok(correctedScope.inputTokens <= correctedScope.inputBudget);
  assert.equal(correctedScope.contextTokens, scope.contextTokens);
  assert.equal(correctedScope.maxTokens, scope.maxTokens);
  assert.deepEqual(f, before, 'rejected raw native diagnostics, words, ownership and verdicts remain unchanged');
});

test('a corrected native optional operation preserves the actual negative comparison and every original occurrence', () => {
  const f = optionalSourceRewriteFixture(), before = clone(f);
  const replacement = { characterId: 'eli', text: 'I will remember this quiet evening.', delivery: 'softly' };
  for (const editPlan of [{ operation: 'delete' }, { operation: 'keep' }, { operation: 'rewrite', line: replacement }]) {
    const correctedRaw = clone(f.rawReview); correctedRaw.deliveries[1].editPlan = clone(editPlan);
    const review = normalizeDirectorFilmProgressionReview(correctedRaw, f.project, f.allocation, f.map);
    assert.equal(review.verdict, 'needs-revision');
    assert.deepEqual(review.deliveries[1].comparison, f.rawReview.deliveries[1].comparison);
    assert.deepEqual(review.deliveries[1].editPlan, editPlan, 'the app retains the model-selected optional operation');
    assert.deepEqual(review.speech.map(row => ({ sourceIndex: row.sourceIndex, usage: row.usage, speakerId: row.speakerId,
      eventId: row.eventId })), Object.values(f.rawReview.speech).map(row => ({ sourceIndex: row.sourceIndex,
      usage: row.usage, speakerId: row.speakerId, eventId: row.eventId })));
    const scope = directorFilmProgressionRepairScope(f.project, f.allocation, f.map, review, { contextTokens: 16384 });
    const response = focusedAnswer(f.map, scope.requestedEventIds, scope);
    validateLocalAiOutput(response, scope.schema);
    const merged = normalizeDirectorFilmProgressionRepair(response, f.project, f.allocation, f.map, review, { scope });
    const expected = editPlan.operation === 'delete' ? [] : editPlan.operation === 'keep' ? f.map.entries[4].newDialogue : [replacement];
    assert.deepEqual(merged.entries[4].newDialogue, expected);
    assert.deepEqual(merged.entries[4].dialogue, [{ characterId: 'eli', text: f.map.sourceSpeech[1].text, delivery: '' }, ...expected]);
    assert.deepEqual(merged.sourceSpeech, f.map.sourceSpeech);
    assert.deepEqual(merged.speechOwnership, f.map.speechOwnership);
    assert.equal(merged.semanticApproval, false); assert.equal(merged.pixelApproval, false);
    assert.equal(directorFilmProgressionCurrent(f.project, f.allocation, merged), true);
  }
  assert.deepEqual(f, before);
});

test('reviewer rewrite identity applies equally to human, animal and narrator sources without deciding their meaning', () => {
  for (const subject of [{ id: 'subject', name: 'Subject', appearance: 'A person wearing a coat.' },
    { id: 'subject', name: 'Subject', appearance: 'A small striped cat.' }, null]) {
    const f = fixture(2), original = 'We  hear the final note.';
    f.project.story.characters = subject ? [subject] : [];
    f.project.story.script = `The scene begins quietly. A voice says "${original}". The sound fades and the scene ends.`;
    const raw = answer(f), speaker = subject?.id || '';
    raw.entries.forEach(entry => { entry.characterIds = subject ? [subject.id] : []; });
    own(raw, 0, 0, speaker);
    raw.entries[0].newDialogue = [{ characterId: speaker, text: 'We hear the final note', delivery: '' }];
    const map = normalizeDirectorFilmProgression(raw, f.project, f.allocation), critic = reviewAnswer(map);
    critic.deliveries[1].comparison = judgment('needs-revision', 'Choose a meaningful treatment for this optional addition.');
    const before = clone({ f, map, critic });
    for (const text of [original + ' ', ' ' + original, 'We hear the final note.', 'We   hear the final note.']) {
      const changed = clone(critic);
      changed.deliveries[1].editPlan = { operation: 'rewrite', line: { characterId: speaker, text, delivery: '' } };
      assert.throws(() => normalizeDirectorFilmProgressionReview(changed, f.project, f.allocation, map), error =>
        error.retryableOutput === true && /rewrite copies original sourceIndex 0/.test(error.message));
    }
    // Case and punctuation remain authored words. This literal guard does not
    // assert that a near-copy has new meaning or change a negative judgment.
    for (const text of ['we hear the final note.', 'We hear the final note..', 'A different phrase now.']) {
      const changed = clone(critic);
      changed.deliveries[1].editPlan = { operation: 'rewrite', line: { characterId: speaker, text, delivery: '' } };
      const review = normalizeDirectorFilmProgressionReview(changed, f.project, f.allocation, map);
      assert.equal(review.verdict, 'needs-revision');
      assert.deepEqual(review.deliveries[1].comparison, critic.deliveries[1].comparison);
      assert.deepEqual(review.deliveries[1].editPlan, changed.deliveries[1].editPlan);
      assert.equal(review.semanticApproval, false);
    }
    assert.deepEqual({ f, map, critic }, before);
  }
});

test('bounded source-role confirmation preserves exact quotation authority without approving placement, chronology or a fresh plan', () => {
  const f = fixture();
  f.project.story.script = "Faye reads a placard marked 'Welcome.' She reaches the window and whispers 'I am ready.' The room lights dim, and she listens to the final note.";
  const raw = answer(f); own(raw, 1, 4, 'faye');
  raw.entries[0].development = "Faye reads a placard marked 'Welcome.'";
  raw.entries[4].development = "Faye reaches the window and whispers 'I am ready.'";
  raw.entries[5].development = 'The room lights dim, and she listens to the final note.';
  raw.entries[4].newDialogue = [{ characterId: 'faye', text: 'I am ready', delivery: '' }];
  const map = normalizeDirectorFilmProgression(raw, f.project, f.allocation), critic = reviewAnswer(map);
  critic.deliveries[1].comparison = judgment('needs-revision', 'Remove only the optional repeat; the source occurrence remains.');
  critic.deliveries[1].editPlan = { operation: 'delete' };
  const before = clone({ f, map, critic }), review = normalizeDirectorFilmProgressionReview(critic, f.project, f.allocation, map);
  const repair = directorFilmProgressionRepairProposal(f.project, f.allocation, map, review);
  const receipt = repair.proposal.sourceRoleConfirmations;
  assert.deepEqual(receipt.decisions.map(row => [row.sourceIndex, row.usage, row.speakerId]), [[0, 'context', null], [1, 'spoken', 'faye']]);
  assert.equal(receipt.semanticApproval, false);
  const initialPacket = payload(directorFilmProgressionReviewScope(f.project, f.allocation, map, { contextTokens: 16384 }));
  receipt.decisions.forEach(row => assert.deepEqual(row.sourceContext, initialPacket.speechComparisons[row.sourceIndex].sourceContext));
  const scope = directorFilmProgressionRepairScope(f.project, f.allocation, map, review, { contextTokens: 16384 });
  const response = focusedAnswer(repair.proposal, scope.requestedEventIds, scope);
  response.speechOwnership['1'].eventId = 'event_3';
  const merged = normalizeDirectorFilmProgressionRepair(response, f.project, f.allocation, map, review, { scope });
  assert.equal(merged.speechOwnership['1'].eventId, 'event_3', 'role confirmation does not freeze creative event placement');
  assert.equal(directorFilmProgressionCurrent(f.project, f.allocation, merged), true);
  assert.equal(merged.entries[4].newDialogue.length, 0);
  const nextScope = directorFilmProgressionReviewScope(f.project, f.allocation, merged, { contextTokens: 16384 });
  const nextPacket = payload(nextScope);
  nextPacket.sourceRoleConfirmations.decisions.forEach(decision => {
    const context = nextPacket.speechComparisons.find(row => row.sourceIndex === decision.sourceContextRef).sourceContext;
    assert.deepEqual(context, receipt.decisions.find(row => row.sourceIndex === decision.sourceIndex).sourceContext,
      'lossless source-role context sharing retains every exact before/occurrence/after field');
  });
  assert.deepEqual(nextScope.schema.properties.speech.properties['0'].properties.usage.enum, ['context']);
  const bad = reviewAnswer(merged); bad.speech[0].usage = 'spoken'; bad.speech[0].speakerId = 'faye'; bad.speech[0].eventId = 'event_3';
  assert.throws(() => normalizeDirectorFilmProgressionReview(bad, f.project, f.allocation, merged), /source-role confirmation/);
  const chronology = reviewAnswer(merged);
  chronology.speech[1].temporalTrace.chronology = judgment('needs-revision', 'This current event placement precedes its original source-described arrival.');
  const rejected = normalizeDirectorFilmProgressionReview(chronology, f.project, f.allocation, merged);
  assert.equal(rejected.verdict, 'needs-revision');
  assert.deepEqual(rejected.speech[1].temporalTrace.chronology, chronology.speech[1].temporalTrace.chronology);
  const altered = clone(f.project); altered.story.script += ' A new source development follows.';
  assert.equal(directorFilmProgressionCurrent(altered, f.allocation, merged), false);
  const fresh = normalizeDirectorFilmProgression(raw, f.project, f.allocation);
  assert.equal(fresh.sourceRoleConfirmations, undefined, 'fresh plans independently reinterpret complete source roles');
  assert.deepEqual({ f, map, critic }, before);
});
