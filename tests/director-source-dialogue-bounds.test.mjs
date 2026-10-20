import test from 'node:test';
import assert from 'node:assert/strict';
import { directorNarrativeEventSchema, normalizeDirectorNarrativeEvent, normalizeDirectorNarrativeStoryboard } from '../backend/director-narrative-plan.mjs';
import { normalizeDirectorShotStructure, normalizeDirectorShots, normalizeDirectorPlan } from '../backend/director-plan.mjs';

const clone = value => structuredClone(value);
function fixture({ text = 'The intended words remain exact.', delivery = 'Softly', count = 1 } = {}) {
  const script = ['Erik stands beside the window with empty hands.',
    ...Array.from({ length: count }, () => `ERIK\n(${delivery})\n${text}`), 'Erik finishes speaking and waits.'].join('\n\n');
  const project = { language: 'English', style: '', references: [], comments: [], videoSettings: { generateAudio: true },
    story: { title: 'The exchange', synopsis: 'Erik speaks and waits.', bible: 'Erik stays in the same room.', script,
      endingPrompt: 'Erik waits beside the window.', pipeline: 'narrative-first-v1',
      characters: [{ id: 'erik', name: 'Erik', appearance: 'An older man in a black suit.', referenceIds: [] }],
      locations: [{ id: 'room', name: 'Room', description: 'A room with a window.', referenceIds: [] }] } };
  const allocation = { targetSeconds: 10, shots: [{ id: 'shot_one', beatId: 'event_one', position: 1, duration: 10 }] };
  const raw = { id: 'event_one', title: 'The exchange', description: 'Erik speaks and waits.', cause: 'Erik is ready to speak.',
    result: 'Erik has spoken and waits.', characterIds: ['erik'], locationId: 'room',
    // Expanded-event authorship now owns the complete spoken occurrences.
    // The source compiler verifies them; it does not replace an empty reply.
    dialogue: Array.from({ length: count }, () => ({ characterId: 'erik', text, delivery })) };
  const fields = directorNarrativeEventSchema(project, allocation, 0).properties.events.items.properties;
  const event = normalizeDirectorNarrativeEvent({ events: [Object.fromEntries(Object.entries(raw).filter(([key]) => Object.hasOwn(fields, key)))] }, project, allocation, 0);
  const story = normalizeDirectorNarrativeStoryboard({ events: [event] }, project, allocation); project.story = story;
  const item = { id: 'shot_one', scene: 1, duration: 10, connection: 'cut', title: event.title, description: event.description, prompt: event.description,
    beatId: event.id, characterIds: ['erik'], locationId: 'room', referenceIds: [], startState: 'Erik stands beside the window with empty hands.',
    action: event.description, endState: 'Erik has finished speaking and waits beside the window.', dialogue: clone(event.dialogue),
    sound: { ambience: 'Quiet room tone.', effects: '', music: '' } };
  return { project, story, item, allocation };
}

test('exact source-compiled long speech and delivery survive native normalization and plan save without clipping', () => {
  const text = 'These are the exact intended spoken words of the source. '.repeat(20).trim();
  const delivery = 'Quietly, with a measured and deliberate pace. '.repeat(11).trim();
  const f = fixture({ text, delivery }), before = clone(f);
  assert.ok(text.length > 800); assert.ok(delivery.length > 400);
  const structured = normalizeDirectorShotStructure(f.item, f.story, true);
  assert.deepEqual(structured.dialogue, [{ characterId: 'erik', text, delivery }]);
  const shot = normalizeDirectorShots({ shots: [f.item] }, f.allocation.shots, { language: 'English', authored: f.story.script, story: f.story,
    fixedDurations: true, first: true, limits: { minSeconds: 4, maxSeconds: 15, audioEnabled: true } }).shots[0];
  assert.deepEqual(shot.dialogue, structured.dialogue); assert.ok(shot.prompt.includes(text)); assert.ok(shot.prompt.includes(delivery));
  const plan = normalizeDirectorPlan({ title: f.story.title, synopsis: f.story.synopsis, bible: f.story.bible, script: f.story.script,
    endingPrompt: f.story.endingPrompt, shots: [shot] }, [], {}, f.project);
  assert.deepEqual(plan.shots[0].dialogue, structured.dialogue); assert.equal(plan.script, f.story.script);
  assert.deepEqual(f, before, 'source text, receipts and incoming shot remain unchanged');
});

test('app-owned thirteen deliberate repeated utterances retain count and order while an added occurrence cannot gain the derived allowance', () => {
  const f = fixture({ text: 'Stay here with me.', count: 13 });
  assert.equal(f.item.dialogue.length, 13);
  assert.deepEqual(normalizeDirectorShotStructure(f.item, f.story, true).dialogue, f.item.dialogue);
  const saved = normalizeDirectorShotStructure(f.item, undefined, false, { sourceStory: f.story });
  assert.deepEqual(saved.dialogue, f.item.dialogue);
  assert.throws(() => normalizeDirectorShotStructure({ ...f.item, dialogue: [...f.item.dialogue, clone(f.item.dialogue[0])] }, f.story, true), /at most twelve/);
});

test('manual, altered, legacy and missing-receipt speech keep the original authoring bounds', () => {
  const f = fixture({ text: 'The exact authored words are preserved. '.repeat(24).trim() });
  const scenarios = [
    ['altered shot words', f.story, { ...f.item, dialogue: [{ ...f.item.dialogue[0], text: f.item.dialogue[0].text + ' Added words.' }] }],
    ['changed human event direction', { ...clone(f.story), beats: f.story.beats.map(beat => ({ ...clone(beat), description: beat.description + ' A human changes this direction.' })) }, f.item],
    ['missing generated receipt', { ...clone(f.story), storyboard: { ...clone(f.story.storyboard), generatedEvents: undefined } }, f.item],
    ['missing source range', { ...clone(f.story), storyboard: { ...clone(f.story.storyboard), sourceRanges: [] } }, f.item],
    ['legacy story', { ...clone(f.story), pipeline: undefined }, f.item],
    ['manual without source story', undefined, f.item]
  ];
  for (const [name, story, item] of scenarios) {
    assert.throws(() => normalizeDirectorShotStructure(item, story, true), error => error.statusCode === 422 && error.retryableOutput && /invalid dialogue/.test(error.message), name);
    assert.throws(() => normalizeDirectorShotStructure(item, undefined, false, { sourceStory: story }), error => error.statusCode === 400 && /800 characters maximum/.test(error.message), name + ' on save');
  }
  const delivery = fixture({ delivery: 'The actor speaks slowly and softly. '.repeat(13).trim() });
  const unsourced = { ...clone(delivery.story), storyboard: undefined };
  assert.throws(() => normalizeDirectorShotStructure(delivery.item, unsourced, true), /invalid dialogue delivery/);
});

test('a matching forged event receipt cannot replace original source speech, offsets or speaker authority', () => {
  const f = fixture({ text: 'The actual words from the screenplay. '.repeat(24).trim() });
  const changed = clone(f.story), item = clone(f.item);
  item.dialogue[0].text += ' These words were never authored.';
  changed.beats[0].dialogue = clone(item.dialogue); changed.storyboard.generatedEvents = clone(changed.beats);
  assert.throws(() => normalizeDirectorShotStructure(item, changed, true), /invalid dialogue/);
  const wrongRange = clone(f.story); wrongRange.storyboard.sourceRanges[0].sourceText += ' Changed source.';
  assert.throws(() => normalizeDirectorShotStructure(f.item, wrongRange, true), /invalid dialogue/);
  const wrongSpeaker = clone(f.story), wrongItem = clone(f.item); wrongItem.dialogue[0].characterId = '';
  wrongSpeaker.beats[0].dialogue = clone(wrongItem.dialogue); wrongSpeaker.storyboard.generatedEvents = clone(wrongSpeaker.beats);
  assert.throws(() => normalizeDirectorShotStructure(wrongItem, wrongSpeaker, true), /invalid dialogue/);
});
