import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeDirectorStoryDraft } from '../backend/director-story.mjs';
import { directorNarrativeScreenplayRanges } from '../backend/director-narrative-plan.mjs';
import { directorNarrativeSourceContract } from '../backend/director-narrative-source.mjs';

const clone = value => structuredClone(value);
function fixture({ count = 13 } = {}) {
  const longText = 'The original authored spoken words remain in this exact order. '.repeat(15).trim();
  const longDelivery = 'Softly, with a short breath and an unhurried delivery. '.repeat(9).trim();
  const spoken = Array.from({ length: count }, (_, index) => 'MARA\n' + (index === 0 ? '(' + longDelivery + ')\n' + longText : 'Original short line ' + index + '.')).join('\n');
  const parts = [spoken, 'Mara walks toward the shelf.', 'Mara opens the drawer.', 'Mara sets the letter inside.', 'Mara closes the drawer.', 'The image fades to black.'];
  const story = { id: 'saved-narrative', mode: 'references', title: 'The saved letter', synopsis: 'Mara speaks and puts away the letter.',
    bible: 'One woman and one room.', script: parts.join('\n\n'), endingPrompt: 'The image fades to black.',
    characters: [{ id: 'mara', name: 'Mara', appearance: 'One woman in a red coat.', imagePrompt: 'One woman in a red coat.', referenceIds: [] }],
    locations: [{ id: 'room', name: 'Room', description: 'A room with a shelf.', imagePrompt: 'One room with a shelf.', referenceIds: [] }],
    continuity: { version: 1, objective: 'Stage the confirmed screenplay and reach its complete visible ending.',
      groups: [{ id: 'set', locationId: 'room', layout: 'Shelf at the rear wall.', axis: 'Door to shelf.', cameraSide: 'Near side.', props: [] }] },
    pipeline: 'narrative-first-v1', worldPrepared: true };
  const allocation = { shots: parts.map((_, index) => ({ id: 'shot_' + index, beatId: 'event_' + index, duration: 10 })) };
  const sourceRanges = directorNarrativeScreenplayRanges(story.script, allocation);
  story.beats = sourceRanges.map(range => {
    const contract = directorNarrativeSourceContract({ story, language: 'English' }, range);
    return { id: range.eventId, title: 'Event ' + range.eventId, description: contract.actionText, cause: 'The previous passage has completed.',
      result: 'This source passage is complete.', weight: 1, characterIds: ['mara'], locationId: 'room', referenceIds: [], groupId: 'set', dialogue: contract.dialogue };
  });
  story.storyboard = { sourceRanges, generatedEvents: clone(story.beats) };
  const project = { targetSeconds: 60, language: 'English', idea: '', script: '', style: '', references: [], referenceAnalysis: [] };
  return { story, project, longText, longDelivery };
}

test('unchanged saved source speech survives story normalization beyond manual count, text and delivery limits', () => {
  const f = fixture(), before = clone(f.story);
  assert.equal(f.story.beats[0].dialogue.length, 13); assert.ok(f.longText.length > 800); assert.ok(f.longDelivery.length > 400);
  const normalized = normalizeDirectorStoryDraft(clone(f.story), f.project, { previous: f.story });
  assert.deepEqual(normalized.beats[0].dialogue, before.beats[0].dialogue);
  assert.equal(normalized.script, before.script); assert.deepEqual(f.story, before);
  assert.deepEqual(normalized.beats.flatMap(beat => beat.dialogue), before.beats.flatMap(beat => beat.dialogue));
});

test('forged input provenance, changed source ranges and edited event fields cannot expand manual dialogue limits', () => {
  const f = fixture(), before = clone(f.story);
  assert.throws(() => normalizeDirectorStoryDraft(clone(f.story), f.project), /at most twelve/);
  const noReceipt = clone(f.story); delete noReceipt.storyboard;
  assert.throws(() => normalizeDirectorStoryDraft(clone(f.story), f.project, { previous: noReceipt }), /at most twelve/);
  const stale = clone(f.story); stale.storyboard.sourceRanges[0].sourceText += ' A forged source suffix.';
  assert.throws(() => normalizeDirectorStoryDraft(clone(f.story), f.project, { previous: stale }), /at most twelve/);
  const edited = clone(f.story); edited.beats[0].title = 'A human edit'; edited.storyboard.generatedEvents = clone(edited.beats);
  assert.throws(() => normalizeDirectorStoryDraft(edited, f.project, { previous: f.story }), /at most twelve/);
  const changedScript = clone(f.story); changedScript.script += '\nA new authored action.';
  assert.throws(() => normalizeDirectorStoryDraft(changedScript, f.project, { previous: f.story }), /at most twelve/);
  assert.deepEqual(f.story, before);
});

test('individual changed long words or delivery stay capped, and known speaker validation remains mandatory', () => {
  const f = fixture({ count: 1 }), before = clone(f.story);
  const text = clone(f.story); text.beats[0].dialogue[0].text += ' An unsourced addition.';
  assert.throws(() => normalizeDirectorStoryDraft(text, f.project, { previous: f.story }), /event dialogue \(800 characters maximum\)/);
  const delivery = clone(f.story); delivery.beats[0].dialogue[0].text = 'A short original line.'; delivery.beats[0].dialogue[0].delivery += ' An unsourced direction.';
  assert.throws(() => normalizeDirectorStoryDraft(delivery, f.project, { previous: f.story }), /event dialogue delivery \(400 characters maximum\)/);
  const unknown = clone(f.story); unknown.beats[0].dialogue[0].characterId = 'unknown';
  assert.throws(() => normalizeDirectorStoryDraft(unknown, f.project, { previous: f.story }), /known character/);
  assert.deepEqual(f.story, before);
});
