import test from 'node:test';
import assert from 'node:assert/strict';

test('prose quote inventory preserves whole contractions, smart punctuation and Korean quoted phrases without treating bare apostrophes as quotes', () => {
  const script = `Mara's coat is wet. She says 'I'm ready, don't wait.' Then he answers ‘I’m here, don’t worry.’ She reads “내일 다시 와요.” and 「기다릴게요」 and 『돌아왔어요』. It's late.`;
  const project = { language: 'English', story: { script, characters: [] } };
  const contract = directorNarrativeSourceContract(project, { mode: 'whole-story-progression', startOffset: 0, endOffset: script.length,
    sourceText: script }, { compilerAllowed: false });
  assert.deepEqual(contract.utterances.map(line => line.text), ["I'm ready, don't wait.", 'I’m here, don’t worry.', '내일 다시 와요.', '기다릴게요', '돌아왔어요']);
  assert.ok(contract.utterances.every(line => line.characterId === null), 'Prose quotes remain context rather than proof that text is spoken.');
  for (const line of contract.utterances) assert.equal(script.slice(line.startOffset + 1, line.endOffset - 1), line.text);
  assert.equal(project.story.script, script);
});
import { directorNarrativeSourceContract, validateDirectorNarrativeSourceDialogue, directorNarrativeSourceCameraMovement, directorNarrativeSourcePictureTreatment, directorNarrativeSourceCues, directorNarrativeSourceSequence } from '../backend/director-narrative-source.mjs';
import { directorNarrativeEventSchema, directorNarrativeEventScope, normalizeDirectorNarrativeEvent,
  normalizeDirectorNarrativeStoryboard, directorNarrativeScreenplayRanges, directorNarrativePlanningRanges, unpackDirectorNarrativePlanFacts } from '../backend/director-narrative-plan.mjs';
import { normalizeDirectorShotStructure } from '../backend/director-plan.mjs';

const clone = value => structuredClone(value);
const passages = [
  'INT. ROOM - NIGHT\nThe camera pans across James, standing with empty hands.',
  'The door opens. Erik enters in a black suit. James stiffens.',
  'ERIK\n(softly)\nYou never came back.\nJAMES\n(quietly)\nI had to leave.',
  'They lock eyes.\nERIK\nYour mother was murdered.',
  'James steps back.\nJAMES\n(whispering)\nWhy did you not tell me?\nERIK\nBecause I was afraid.',
  'The camera slowly zooms toward James. The room fades to black as a distant clock chimes.',
];
test('detail writers direct only the currently allocated speech delivery while immutable words and speakers are restored from whole-film progression', () => {
  const { project, allocation } = fixture();
  const speech = { characterId: 'erik', text: "I'm here.  기다렸어요.", delivery: 'softly' };
  const map = { complete: true, entries: allocation.shots.map((slot, index) => ({ eventId: slot.beatId, shotId: slot.id,
    duration: slot.duration, incoming: 'The previous event has finished.', development: 'The current encounter advances.', result: 'The encounter reaches its next result.',
    speechAssignments: index === 2 ? [{ sourceIndex: 0, characterId: speech.characterId }] : [],
    dialogue: index === 2 ? [clone(speech)] : [] })) };
  const options = { progressionMap: map }, event = { id: allocation.shots[2].beatId, title: 'The encounter',
    description: 'Erik speaks while James listens.', cause: 'The two people have met.', result: 'James hears the greeting.',
    characterIds: ['james', 'erik'], locationId: 'room', dialogueDelivery: { 0: 'calmly, after a short breath' } };
  const schema = directorNarrativeEventSchema(project, allocation, 2, options).properties.events.items;
  assert.equal(schema.properties.dialogue, undefined); assert.deepEqual(schema.properties.dialogueDelivery.required, ['0']);
  const normalized = normalizeDirectorNarrativeEvent({ events: [event] }, project, allocation, 2, options);
  assert.deepEqual(normalized.dialogue, [{ ...speech, delivery: event.dialogueDelivery[0] }]);
  assert.equal(normalized.dialogueDelivery, undefined);
  assert.throws(() => normalizeDirectorNarrativeEvent({ events: [{ ...event, dialogue: [{ ...speech, text: 'A new unallocated line.' }] }] },
    project, allocation, 2, options), { code: 'invalid-ai-output' });
  const quiet = { ...event, id: allocation.shots[3].beatId, dialogueDelivery: {} };
  const noSpeech = normalizeDirectorNarrativeEvent({ events: [quiet] }, project, allocation, 3, options);
  assert.deepEqual(noSpeech.dialogue, [], 'A later silent entry cannot acquire a prior entry’s line through this writer schema.');
  assert.deepEqual(map.entries[2].dialogue, [speech]);
});
function fixture(script = passages.join('\n\n'), language = 'English') {
  const story = { title: 'The meeting', synopsis: 'Two people confront a truth.', bible: 'The same room.', script,
    endingPrompt: 'James is left with the truth.', pipeline: 'narrative-first-v1',
    characters: [{ id: 'james', name: 'James', referenceIds: ['portrait'] }, { id: 'erik', name: 'Erik', referenceIds: [] }],
    locations: [{ id: 'room', name: 'Room', referenceIds: [] }] };
  const project = { story, language, idea: '', script: '', references: [{ id: 'portrait', description: 'A portrait, not a starting pose command.' }], comments: [] };
  const allocation = { targetSeconds: 60, shots: Array.from({ length: 6 }, (_, index) => ({ id: 'shot_' + index, beatId: 'event_' + index,
    position: index + 1, duration: 10 })) };
  return { project, allocation };
}
function raw(f, index, overrides = {}) {
  const literalRange = directorNarrativeScreenplayRanges(f.project.story.script, f.allocation)[index];
  const literal = directorNarrativeSourceContract(f.project, literalRange);
  const value = { id: f.allocation.shots[index].beatId, title: 'Current passage', description: literal.actionText?.trim() || 'Perform the allocated spoken exchange in its written order.',
    cause: 'The preceding passage has completed.', result: 'The current passage reaches its result.', characterIds: ['james', 'erik'], locationId: 'room', dialogue: clone(literal.dialogueOwned ? literal.dialogue : []), ...overrides };
  const schema = directorNarrativeEventSchema(f.project, f.allocation, index).properties.events.items;
  return { events: [Object.fromEntries(Object.keys(schema.properties).map(key => [key, value[key]]))] };
}
const request = messages => Object.assign({}, ...messages.filter(message => message.role === 'user')
  .map(message => unpackDirectorNarrativePlanFacts(JSON.parse(message.content))));

test('English actions and Korean explicit speech keep exact ownership, speakers and original chronology', () => {
  const script = 'INT. ROOM - NIGHT\r\n\r\nJames opens the door.\r\n\r\nJAMES\r\n(quietly)\r\n다시 왔군요.\r\n\r\nErik lowers his bag.\r\n\r\nERIK\r\n늦어서 미안하다.\r\n\r\nThe camera slowly zooms toward James.';
  const f = fixture(script); f.project.spokenLanguage = 'Korean';
  const before = clone(f.project), range = { mode: 'temporal-source-coverage', startOffset: 0, endOffset: script.length, sourceText: script };
  const contract = directorNarrativeSourceContract(f.project, range);
  assert.equal(contract.actionOwned, true); assert.equal(contract.dialogueOwned, true);
  assert.deepEqual(contract.dialogue, [{ characterId: 'james', text: '다시 왔군요.', delivery: 'quietly' },
    { characterId: 'erik', text: '늦어서 미안하다.', delivery: '' }]);
  assert.deepEqual(directorNarrativeSourceSequence(contract), [{ kind: 'cue', index: 0 }, { kind: 'cue', index: 1 },
    { kind: 'dialogue', index: 0 }, { kind: 'cue', index: 2 }, { kind: 'dialogue', index: 1 }, { kind: 'cue', index: 3 }]);
  assert.equal(directorNarrativeSourceCues(contract).map(cue => cue.text).join(''), contract.actionText);
  assert.ok(!contract.actionText.includes('다시')); assert.ok(!contract.actionText.includes('미안'));
  for (const span of contract.actionSourceSpans) assert.equal(contract.actionText.slice(span.startOffset, span.endOffset),
    script.slice(span.sourceStartOffset, span.sourceEndOffset));
  const scope = directorNarrativeEventScope(f.project, f.allocation, 0, []), data = request(scope.messages);
  assert.equal(data.authority.spokenLanguage, 'Korean');
  assert.deepEqual(data.currentSourceContract.dialogue, directorNarrativeSourceContract(f.project, data.currentScreenplayRange).dialogue);
  const event = normalizeDirectorNarrativeEvent(raw(f, 0), f.project, f.allocation, 0);
  assert.deepEqual(event.dialogue, raw(f, 0).events[0].dialogue);
  assert.deepEqual(f.project, before);
});

test('a spoken preference never grants English action ownership to Korean action or ambiguous Korean quotations', () => {
  for (const script of ['James opens the door.\n\nJAMES\n다시 왔군요.\n\n에릭이 가방을 내려놓는다.',
    'James reads "다시 왔군요." and waits.']) {
    const f = fixture(script); f.project.spokenLanguage = 'Korean';
    const range = { mode: 'temporal-source-coverage', startOffset: 0, endOffset: script.length, sourceText: script };
    const contract = directorNarrativeSourceContract(f.project, range);
    assert.equal(contract.actionOwned, false); assert.equal(directorNarrativeSourceSequence(contract), undefined);
    assert.ok(contract.utterances.some(line => line.text === '다시 왔군요.'));
  }
});

test('exact original spans interleave action and intentionally repeated explicit dialogue before and after removed speech blocks', () => {
  const script = ' \r\nFirst visible action without punctuation\r\n\r\nJAMES\r\n(quietly)\r\nRepeat.\r\n\r\nSecond visible action without punctuation\r\n\r\nERIK\r\nRepeat.\r\n\r\nThird visible action.\r\n ';
  const f = fixture(script), range = { mode: 'temporal-source-coverage', startOffset: 0, endOffset: script.length, sourceText: script };
  const before = clone(f.project), contract = directorNarrativeSourceContract(f.project, range), original = clone(contract);
  const cues = directorNarrativeSourceCues(contract), sequence = directorNarrativeSourceSequence(contract);
  assert.equal(cues.map(cue => cue.text).join(''), contract.actionText);
  assert.equal(cues.length, 3, 'a cue cannot cross a removed speech block even without sentence punctuation');
  assert.deepEqual(sequence, [{ kind: 'cue', index: 0 }, { kind: 'dialogue', index: 0 }, { kind: 'cue', index: 1 }, { kind: 'dialogue', index: 1 }, { kind: 'cue', index: 2 }]);
  assert.deepEqual(contract.dialogue.map(line => line.text), ['Repeat.', 'Repeat.']);
  for (const span of contract.actionSourceSpans) {
    assert.equal(contract.actionText.slice(span.startOffset, span.endOffset), script.slice(span.sourceStartOffset, span.sourceEndOffset));
    assert.equal(span.endOffset - span.startOffset, span.sourceEndOffset - span.sourceStartOffset);
  }
  assert.equal(contract.actionSourceSpans[0].startOffset, 0);
  assert.equal(contract.actionSourceSpans.at(-1).endOffset, contract.actionText.length);
  assert.deepEqual(contract, original); assert.deepEqual(f.project, before);
});

test('interleaved source position survives partial current ranges, whitespace and speech-only passages without synthetic events', () => {
  const script = 'Earlier setup.\n\nJames steps back.\n\nJAMES\nWhy?\n\nErik lowers his gaze.\n\nERIK\nBecause.\n\nThe lamp hums.';
  const f = fixture(script), startOffset = script.indexOf('James steps back.'), endOffset = script.indexOf('The lamp hums.');
  const range = { mode: 'temporal-source-coverage', startOffset, endOffset, sourceText: script.slice(startOffset, endOffset) };
  const contract = directorNarrativeSourceContract(f.project, range);
  assert.deepEqual(directorNarrativeSourceSequence(contract), [{ kind: 'cue', index: 0 }, { kind: 'dialogue', index: 0 }, { kind: 'cue', index: 1 }, { kind: 'dialogue', index: 1 }]);
  assert.ok(contract.actionSourceSpans.every(span => span.sourceStartOffset >= startOffset && span.sourceEndOffset <= endOffset));
  const spoken = fixture('JAMES\nWhy?\nERIK\nBecause.'), spokenRange = { mode: 'temporal-source-coverage', startOffset: 0, endOffset: spoken.project.story.script.length, sourceText: spoken.project.story.script };
  assert.deepEqual(directorNarrativeSourceSequence(directorNarrativeSourceContract(spoken.project, spokenRange)), [{ kind: 'dialogue', index: 0 }, { kind: 'dialogue', index: 1 }]);
  const silent = directorNarrativeSourceContract(f.project, range, { noSpeech: true });
  assert.deepEqual(directorNarrativeSourceSequence(silent), [{ kind: 'cue', index: 0 }, { kind: 'cue', index: 1 }]);
});

test('manual, translated, ambiguous quotation and additional authored speech preserve scope without claiming source-order compilation', () => {
  for (const [script, language, options, mode] of [
    ['James steps back.\n\nJAMES\nWhy?', 'English', { compilerAllowed: false }, 'temporal-source-coverage'],
    ['James steps back.\n\nJAMES\nWhy?', 'English', {}, 'whole-story-progression'],
    ['James reads "Why?" and waits.', 'English', {}, 'temporal-source-coverage'],
    ['James steps back.\n\nJAMES\nWhy?', 'Korean', {}, 'temporal-source-coverage'],
    ['James steps back.\n\nJAMES\nWhy?', 'English', { additionalSpeechSources: [{ source: 'manual-comment', dialogue: [{ characterId: 'james', text: 'My new line.', delivery: '' }] }] }, 'temporal-source-coverage'],
  ]) {
    const f = fixture(script, language), before = clone(f.project), range = { mode, startOffset: 0, endOffset: script.length, sourceText: script };
    const contract = directorNarrativeSourceContract(f.project, range, options);
    assert.equal(directorNarrativeSourceSequence(contract), undefined); assert.deepEqual(f.project, before);
  }
});

test('source cues cover complete English paragraphs and screenplay headers without guessing actor actions', () => {
  const script = 'INT. STUDY - NIGHT\n\nDr. Lane waits by the door.  The lamp hums.\n\nThe camera moves closer.';
  const f = fixture(script), range = { mode: 'temporal-source-coverage', startOffset: 0, endOffset: script.length, sourceText: script };
  const contract = directorNarrativeSourceContract(f.project, range), before = clone(contract), cues = directorNarrativeSourceCues(contract);
  assert.equal(cues.map(cue => cue.text).join(''), script);
  assert.equal(cues[0].text, 'INT. STUDY - NIGHT\n\n');
  assert.ok(cues.every(cue => cue.text.trim()), 'empty lines are preserved beside a meaningful cue rather than treated as timed events');
  cues.forEach((cue, index) => {
    assert.equal(cue.index, index); assert.equal(cue.startOffset, index ? cues[index - 1].endOffset : 0);
    assert.equal(cue.text, script.slice(cue.startOffset, cue.endOffset));
  });
  assert.equal(cues.at(-1).endOffset, script.length); assert.deepEqual(contract, before);
  for (const changed of [{ ...contract, actionOwned: false }, { ...contract, source: 'manual' }]) assert.equal(directorNarrativeSourceCues(changed), undefined);
  const foreign = fixture('문을 열고 들어온다.', 'Korean'), foreignRange = { ...range, endOffset: foreign.project.story.script.length, sourceText: foreign.project.story.script };
  assert.equal(directorNarrativeSourceCues(directorNarrativeSourceContract(foreign.project, foreignRange)), undefined);
});

test('screenplay headings and surrounding CRLF/blank whitespace remain byte-exact across multiple places', () => {
  const actionText = ' \r\nINT. FIRST ROOM - NIGHT\r\n\r\nA lamp hums.\r\n\r\nEXT. PORCH - DAWN\r\n\r\n  A door opens.  \r\n';
  const cues = directorNarrativeSourceCues({ version: 1, source: 'current-screenplay-passage', actionOwned: true, actionText });
  assert.equal(cues.map(cue => cue.text).join(''), actionText); assert.ok(cues.every(cue => cue.text.trim()));
  assert.equal(cues[0].text, ' \r\nINT. FIRST ROOM - NIGHT\r\n\r\n');
  assert.equal(cues.find(cue => cue.text.trim().startsWith('EXT.')).text, 'EXT. PORCH - DAWN\r\n\r\n');
  assert.ok(cues.find(cue => cue.text.includes('A door opens.')).text.startsWith('  '), 'leading spaces stay with the following meaningful cue');
  cues.forEach((cue, index) => { assert.equal(cue.index, index); assert.equal(cue.startOffset, index ? cues[index - 1].endOffset : 0);
    assert.equal(actionText.slice(cue.startOffset, cue.endOffset), cue.text); });
  assert.equal(cues.at(-1).endOffset, actionText.length);
});

test('spoken-only source keeps exact speech without turning the app storage bridge into a primary physical event', () => {
  const script = 'ERIK\n(softly)\nYou never came back.';
  const f = fixture(script), range = { mode: 'temporal-source-coverage', startOffset: 0, endOffset: script.length, sourceText: script };
  const contract = directorNarrativeSourceContract(f.project, range);
  assert.equal(contract.actionTextFallback, true); assert.deepEqual(directorNarrativeSourceCues(contract), []);
  assert.deepEqual(contract.dialogue, [{ characterId: 'erik', text: 'You never came back.', delivery: 'softly' }]);
});

test('one explicit source-camera directive maps to existing visual movement with its exact evidence', () => {
  const cases = [
    ['The camera slowly zooms toward James.', 'slow-push-in'],
    ['The camera zooms in on James. The room fades to black.', 'slow-push-in'],
    ['The camera zooms in on his face as he realizes the truth: he is not who he thinks he is.', 'slow-push-in'],
    ['The camera pulls back while she realizes she never returned.', 'slow-pull-out'],
    ['The camera smoothly pulls back from James.', 'slow-pull-out'],
    ['The camera pans to the left across the room.', 'pan-left'],
    ['The camera pans right across the room.', 'pan-right'],
    ['The camera tilts upward to the ceiling.', 'tilt-up'],
    ['The camera tilts down to the floor.', 'tilt-down'],
    ['The camera tracks James along the hallway.', 'tracking'],
    ['The camera orbits James.', 'orbit'],
    ['The camera holds a static view of the room.', 'static'],
  ];
  for (const [script, movement] of cases) {
    const f = fixture(script), range = { mode: 'temporal-source-coverage', startOffset: 0, endOffset: script.length, sourceText: script };
    const contract = directorNarrativeSourceContract(f.project, range), before = clone(contract);
    const result = directorNarrativeSourceCameraMovement(contract);
    assert.equal(result.movement, movement, script); assert.ok(script.includes(result.evidence));
    assert.equal(result.evidence, script.split(' The room')[0]); assert.deepEqual(contract, before);
  }
});

test('camera compiler declines compound, conditional, quoted, negated, foreign and unowned action', () => {
  const ambiguous = [
    'The camera pans left, then zooms in on James.',
    'The camera zooms in and pulls back.',
    'The camera zooms in. The camera then pans right.',
    'The camera does not zoom in on James.',
    'The camera does not zoom in as he realizes the truth.',
    'The camera never pans left.',
    'The camera never pans left while she waits.',
    'The camera might zoom in on James.',
    'If James moves, the camera zooms in.',
    'The camera zooms in if James moves.',
    'James reads "The camera zooms in on James."',
    'The note reads “The camera pans right.”',
    'The camera zooms in on “James”.',
    'The camera pans across the room.',
    'James moves closer to the still doorway.',
  ];
  for (const script of ambiguous) {
    const f = fixture(script), range = { mode: 'temporal-source-coverage', startOffset: 0, endOffset: script.length, sourceText: script };
    assert.equal(directorNarrativeSourceCameraMovement(directorNarrativeSourceContract(f.project, range)), undefined, script);
  }
  const script = 'The camera zooms in on James.', f = fixture(script), range = { mode: 'temporal-source-coverage', startOffset: 0, endOffset: script.length, sourceText: script };
  assert.equal(directorNarrativeSourceCameraMovement(directorNarrativeSourceContract(f.project, range, { compilerAllowed: false })), undefined);
  assert.equal(directorNarrativeSourceCameraMovement(directorNarrativeSourceContract({ ...f.project, language: '한국어' }, range)), undefined);
  assert.equal(directorNarrativeSourceCameraMovement(directorNarrativeSourceContract(f.project, { ...range, mode: 'whole-story-progression' })), undefined);
  const spoken = fixture('JAMES\nThe camera zooms in on James.');
  const spokenRange = { ...range, endOffset: spoken.project.story.script.length, sourceText: spoken.project.story.script };
  assert.equal(directorNarrativeSourceCameraMovement(directorNarrativeSourceContract(spoken.project, spokenRange)), undefined,
    'a spoken camera sentence is not a visual camera command');
});

test('picture treatment belongs to the exact current source passage and retains its complete terminal audio clause', () => {
  const f = fixture(), ranges = directorNarrativeScreenplayRanges(f.project.story.script, f.allocation), before = clone(f.project);
  for (const range of ranges.slice(0, 5)) assert.deepEqual(
    directorNarrativeSourcePictureTreatment(directorNarrativeSourceContract(f.project, range)), { kind: 'scene' });
  const contract = directorNarrativeSourceContract(f.project, ranges[5]);
  const evidence = 'The room fades to black as a distant clock chimes.';
  assert.deepEqual(directorNarrativeSourcePictureTreatment(contract), { kind: 'fade-to-black', evidence });
  assert.ok(contract.actionText.includes(evidence)); assert.deepEqual(f.project, before);
  const voiced = fixture('JAMES\nThe room fades to black as a bell rings.');
  const range = { mode: 'temporal-source-coverage', startOffset: 0, endOffset: voiced.project.story.script.length, sourceText: voiced.project.story.script };
  assert.deepEqual(directorNarrativeSourcePictureTreatment(directorNarrativeSourceContract(voiced.project, range)), { kind: 'scene' },
    'a spoken sentence does not become a visual ending');
});

test('picture compiler keeps ambiguous or human-edited treatment in the complete authored scope', () => {
  for (const script of [
    'The room fades to black. The door opens and the room is visible again.',
    'The room fades to black, then a new scene appears.',
    'The room fades to black if the visitor leaves.',
    'The room never fades to black.',
    'The room does not fade to black.',
    'A note reads "The room fades to black."',
    'The room fades gradually to black.',
    'A black screen fills the picture.',
  ]) {
    const f = fixture(script), range = { mode: 'temporal-source-coverage', startOffset: 0, endOffset: script.length, sourceText: script };
    const before = clone(f.project); assert.equal(directorNarrativeSourcePictureTreatment(directorNarrativeSourceContract(f.project, range)), undefined, script);
    assert.deepEqual(f.project, before);
  }
  const script = 'The room fades to black.', f = fixture(script), range = { mode: 'temporal-source-coverage', startOffset: 0, endOffset: script.length, sourceText: script };
  assert.equal(directorNarrativeSourcePictureTreatment(directorNarrativeSourceContract(f.project, range, { compilerAllowed: false })), undefined);
  assert.equal(directorNarrativeSourcePictureTreatment(directorNarrativeSourceContract({ ...f.project, language: 'Korean' }, range)), undefined);
  assert.equal(directorNarrativeSourcePictureTreatment(directorNarrativeSourceContract(f.project, { ...range, mode: 'whole-story-progression' })), undefined);
  for (const action of [
    'The visitor waits in a black suit.',
    'The room dissolves to another room.',
    'He touches the mirror, and the room begins to dissolve around him.',
    'The city fades into a sunlit landscape.',
    'The walls fade into mist while the visitor remains visible.',
  ]) {
    const ordinary = fixture(action), before = clone(ordinary.project);
    assert.deepEqual(directorNarrativeSourcePictureTreatment(directorNarrativeSourceContract(ordinary.project,
      { ...range, endOffset: action.length, sourceText: action })), { kind: 'scene' }, action);
    assert.deepEqual(ordinary.project, before, 'visible effects keep their complete source instead of turning into a black ending');
  }
});

test('the event writer receives the whole original story, independently authors action and speech, and stores an exact separate production source', () => {
  const f = fixture(), before = clone(f.project), ranges = directorNarrativePlanningRanges(f.project.story.script, f.allocation), events = [];
  for (let index = 0; index < 6; index++) {
    const scope = directorNarrativeEventScope(f.project, f.allocation, index, events, { contextTokens: 16384 });
    assert.ok(scope.schema.properties.events.items.properties.description); assert.ok(scope.schema.properties.events.items.properties.dialogue);
    const data = request(scope.messages), current = JSON.parse(scope.messages.at(-1).content);
    assert.equal(data.confirmedNarrative.script, before.story.script); assert.deepEqual(data.authority.references, before.references);
    assert.deepEqual(current.currentScreenplayRange, ranges[index]); assert.equal(current.currentScreenplayRange.sourceText, before.story.script);
    assert.equal(data.currentSourceContract.actionOwned, false, 'The outline is not copied into every physical event.');
    assert.ok(scope.inputTokens <= scope.inputBudget);
    const value = raw(f, index), original = clone(value), event = normalizeDirectorNarrativeEvent(value, f.project, f.allocation, index);
    assert.deepEqual(event.description, value.events[0].description); assert.deepEqual(event.dialogue, value.events[0].dialogue);
    assert.deepEqual(value, original); events.push(event);
  }
  assert.deepEqual(events.map(event => event.dialogue.map(line => line.text)), [[], [], ['You never came back.', 'I had to leave.'],
    ['Your mother was murdered.'], ['Why did you not tell me?', 'Because I was afraid.'], []]);
  const normalized = normalizeDirectorNarrativeStoryboard({ events }, f.project, f.allocation);
  assert.equal(normalized.script, before.story.script); assert.notEqual(normalized.productionScript, before.story.script);
  assert.equal(normalized.storyboard.sourceRanges.map(range => range.sourceText).join(''), normalized.productionScript);
  assert.equal(normalized.beats[1].description, events[1].description); assert.deepEqual(f.project, before);
});

test('ambiguous prose quotation stays writer-selected but exact, ordered and owned by this passage', () => {
  const parts = ['James says “Ready.” then repeats “Ready.”', 'Erik says “Later.”', ...passages.slice(2, 6)];
  const f = fixture(parts.join('\n\n')), range = directorNarrativeScreenplayRanges(f.project.story.script, f.allocation)[0];
  const contract = directorNarrativeSourceContract(f.project, range);
  assert.equal(contract.dialogueOwned, false);
  const repeated = [{ characterId: 'james', text: 'Ready.', delivery: '' }, { characterId: 'james', text: '  Ready.  ', delivery: '' }];
  const value = raw(f, 0, { dialogue: repeated });
  assert.deepEqual(normalizeDirectorNarrativeEvent(value, f.project, f.allocation, 0).dialogue, repeated);
  assert.equal(normalizeDirectorNarrativeEvent(raw(f, 0, { dialogue: [{ characterId: 'erik', text: 'Later.', delivery: '' }] }), f.project, f.allocation, 0).dialogue[0].text, 'Later.', 'Compatible new dialogue remains a production proposal for whole-plan review.');
  assert.throws(() => validateDirectorNarrativeSourceDialogue([...repeated, repeated[0]], contract), { code: 'director_narrative_speech_source_invalid' });
  assert.equal(normalizeDirectorNarrativeEvent(raw(f, 0, { dialogue: [{ characterId: '', text: 'A quiet memory returns.', delivery: '' }] }), f.project, f.allocation, 0).dialogue[0].text, 'A quiet memory returns.');
});

test('translated and whole-story progression keep writer action scope while literal multilingual speech preserves original text', () => {
  const f = fixture('Mara softly says “준비됐어.”', '한국어');
  f.project.story.characters = [{ id: 'mara', name: 'Mara', referenceIds: [] }];
  const range = directorNarrativeScreenplayRanges(f.project.story.script, f.allocation)[0];
  assert.equal(range.mode, 'whole-story-progression');
  const contract = directorNarrativeSourceContract(f.project, range);
  assert.equal(contract.actionOwned, false); assert.equal(contract.dialogueOwned, false);
  const spoken = [{ characterId: 'mara', text: '준비됐어.', delivery: 'Softly' }];
  const value = raw(f, 0, { characterIds: ['mara'], description: 'Mara softly speaks the allocated line.', dialogue: spoken });
  assert.equal(normalizeDirectorNarrativeEvent(value, f.project, f.allocation, 0).description, value.events[0].description);
  assert.deepEqual(normalizeDirectorNarrativeEvent(value, f.project, f.allocation, 0).dialogue, spoken);
  assert.equal(normalizeDirectorNarrativeEvent(raw(f, 0, { characterIds: ['mara'], dialogue: [{ characterId: 'mara', text: 'Ready.', delivery: '' }] }), f.project, f.allocation, 0).dialogue[0].text, 'Ready.', 'A new creative line is not admitted or rejected by quote matching.');
  const foreign = fixture(['James waits beside a sign saying 안녕.', ...passages.slice(1)].join('\n\n'));
  assert.ok(directorNarrativeEventSchema(foreign.project, foreign.allocation, 0).properties.events.items.properties.description,
    'declared English containing non-Latin words still needs the original scoped translation path');
});

test('a long original story remains exact while its independently authored production detail and oversized human input use honest bounds', () => {
  const long = Array.from({ length: 28 }, (_, index) => 'Visible source direction ' + index + ': James walks toward the doorway.').join(' ');
  const f = fixture([long, ...passages.slice(1)].join('\n\n')), before = clone(f.project);
  const event = normalizeDirectorNarrativeEvent(raw(f, 0, { description: 'James follows the corridor toward the doorway.' }), f.project, f.allocation, 0);
  assert.ok(long.length > 1600); assert.equal(event.description, 'James follows the corridor toward the doorway.');
  assert.throws(() => normalizeDirectorNarrativeEvent(raw(f, 0, { description: long }), f.project, f.allocation, 0), { code: 'invalid-ai-output' });
  const events = f.allocation.shots.map((_, index) => index ? normalizeDirectorNarrativeEvent(raw(f, index), f.project, f.allocation, index) : event);
  const final = normalizeDirectorNarrativeStoryboard({ events }, f.project, f.allocation);
  assert.equal(final.script, before.story.script); assert.equal(final.beats[0].description, event.description);
  f.project.script = 'Exact user authority. '.repeat(1200);
  assert.throws(() => directorNarrativeEventScope(f.project, f.allocation, 0, [], { contextTokens: 4096 }), error =>
    error.code === 'director_narrative_plan_context_too_large' && /Nothing was truncated/.test(error.message));
  assert.equal(f.project.script, 'Exact user authority. '.repeat(1200)); assert.deepEqual(f.project.story, before.story);
});

test('explicit human event edits and pending comments retain writer authority and add only their complete original speech sources', () => {
  const f = fixture(), events = f.allocation.shots.map((_, index) => normalizeDirectorNarrativeEvent(raw(f, index), f.project, f.allocation, index));
  f.project.story = normalizeDirectorNarrativeStoryboard({ events }, f.project, f.allocation);
  f.project.story.beats[0].description = 'James deliberately waits beside the window for the whole interval.';
  f.project.story.beats[0].dialogue = [{ characterId: 'james', text: 'Stay here with me.', delivery: 'Softly' }];
  const scope = directorNarrativeEventScope(f.project, f.allocation, 0, [], { contextTokens: 16384 });
  assert.ok(scope.schema.properties.events.items.properties.description);
  assert.ok(scope.schema.properties.events.items.properties.dialogue);
  const data = request(scope.messages);
  assert.deepEqual(data.humanEventDirections.events, [f.project.story.beats[0]]);
  const value = raw(f, 0, { description: f.project.story.beats[0].description, dialogue: clone(f.project.story.beats[0].dialogue) });
  const event = normalizeDirectorNarrativeEvent(value, f.project, f.allocation, 0);
  assert.equal(event.description, f.project.story.beats[0].description); assert.deepEqual(event.dialogue, f.project.story.beats[0].dialogue);
  assert.deepEqual(normalizeDirectorNarrativeEvent(raw(f, 1, { dialogue: clone(event.dialogue) }), f.project, f.allocation, 1).dialogue, event.dialogue, 'Potential repeats are reviewed across the complete production plan, not blocked by outline-range ownership.');
  const pending = fixture(); pending.project.comments = [{ id: 'new-line', shotId: 'shot_0', status: 'pending', text: 'JAMES\nWait beside the window.' }];
  const pendingScope = directorNarrativeEventScope(pending.project, pending.allocation, 0, [], { contextTokens: 16384 });
  assert.ok(pendingScope.schema.properties.events.items.properties.description);
  assert.deepEqual(request(pendingScope.messages).authority.comments, pending.project.comments);
  const commented = normalizeDirectorNarrativeEvent(raw(pending, 0, { description: 'James waits beside the window.',
    dialogue: [{ characterId: 'james', text: 'Wait beside the window.', delivery: '' }] }), pending.project, pending.allocation, 0);
  assert.equal(commented.dialogue[0].text, 'Wait beside the window.');
});
