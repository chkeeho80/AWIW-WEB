import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { directorNarrativeScreenplayRanges } from '../backend/director-narrative-plan.mjs';

const allocation = durations => ({ shots: durations.map((duration, index) => ({
  id: 'shot_' + index, beatId: 'event_' + index, duration,
})) });
function exactCoverage(script, slots, ranges) {
  assert.equal(ranges.length, slots.shots.length);
  assert.equal(ranges[0].startOffset, 0);
  assert.equal(ranges.at(-1).endOffset, script.length);
  assert.deepEqual(Buffer.from(ranges.map(range => range.sourceText).join('')), Buffer.from(script));
  for (const [index, range] of ranges.entries()) {
    assert.equal(range.mode, 'temporal-source-coverage');
    assert.equal(range.sourceText, script.slice(range.startOffset, range.endOffset));
    assert.equal(range.shotId, slots.shots[index].id);
    assert.equal(range.eventId, slots.shots[index].beatId);
    if (index) assert.equal(range.startOffset, ranges[index - 1].endOffset);
  }
  assert.equal(ranges[0].startFraction, 0);
  assert.equal(ranges.at(-1).endFraction, 1);
}

test('native heading-only allocation failure assigns the complete opening depiction to the first ten seconds', () => {
  const fixture = JSON.parse(readFileSync(new URL('./fixtures/director-screenplay-heading-allocation.json', import.meta.url), 'utf8'));
  const slots = allocation([10, 10, 10, 10, 10, 10]), before = structuredClone(slots);
  const ranges = directorNarrativeScreenplayRanges(fixture.script, slots);
  exactCoverage(fixture.script, slots, ranges);
  assert.equal(fixture.targetSeconds, 60);
  assert.equal(ranges[0].endFraction, 1 / 6);
  assert.ok(ranges[0].sourceText.startsWith('INT. ELEVATED STRUCTURE - SUNSET\n\n'));
  assert.ok(ranges[0].sourceText.includes('A young woman, ELARA, sits on an elevated platform,'), 'opening presence is allocated with its establishing heading');
  assert.ok(ranges[0].sourceText.includes('The city below is dense,'), 'the full opening paragraph remains intact');
  const changedSet = ranges.find(range => range.sourceText.includes('CUT TO:'));
  assert.ok(changedSet.sourceText.includes('EXT. CITY BELOW - NIGHT'));
  assert.ok(changedSet.sourceText.includes('Elara descends into the city,'), 'transition and new heading accompany the following depiction');
  for (const speech of ["ELARA\n(softly)\nIt's been a long time since I've seen the light.", "ELARA\n(whispering)\nYou're not alone."])
    assert.equal(ranges.filter(range => range.sourceText.includes(speech)).length, 1);
  assert.deepEqual(slots, before);
});

test('different numbered scenes, combined interior/exterior headings and transitions never consume a standalone timed range', () => {
  const blocks = [
    'FADE IN:',
    '17 EXT. OBSERVATORY - DAWN',
    'An automated telescope rotates toward a pulsing violet light. A monitor traces the signal across the horizon.',
    'The pulse divides into three points. The antenna follows the middle point while the others drift apart.',
    'MATCH CUT TO:',
    '18. INT./EXT. MAINTENANCE GANTRY - DAWN',
    'A small inspection rover follows the same signal through a cable into an open maintenance bay.',
    'The rover connects the loose cable. The monitor draws one stable line as the telescope settles.',
    'FADE OUT.',
  ];
  const script = ' \r\n' + blocks.join('\r\n\r\n') + '\r\n ', slots = allocation([15, 9, 9, 9]);
  const ranges = directorNarrativeScreenplayRanges(script, slots);
  exactCoverage(script, slots, ranges);
  assert.ok(ranges[0].sourceText.includes(blocks[2]));
  const gantry = ranges.find(range => range.sourceText.includes('MATCH CUT TO:'));
  assert.ok(gantry.sourceText.includes(blocks[5]) && gantry.sourceText.includes(blocks[6]));
  assert.ok(ranges.at(-1).sourceText.includes(blocks[7]) && ranges.at(-1).sourceText.endsWith('FADE OUT.\r\n '));
  assert.equal(ranges[0].endFraction, 15 / 42);
  assert.ok(ranges.every(range => /telescope|pulse|rover/i.test(range.sourceText)), 'every allocated passage has depicted content');
});

test('sentence fallback preserves heading prefixes and final transition suffixes instead of recreating metadata-only slots', () => {
  const script = 'INT. ARCHIVE - MORNING\n\nA reel spins. Its film catches the light. The projection fills a wall.\n\nCUT TO:\n\nEXT. SQUARE - MORNING\n\nThe projected pattern crosses the pavement. Rain breaks its reflection. The light fades.\n\nFADE OUT.';
  const slots = allocation([10, 10, 10, 10, 10, 10]), ranges = directorNarrativeScreenplayRanges(script, slots);
  exactCoverage(script, slots, ranges);
  assert.ok(ranges[0].sourceText.includes('A reel spins.'));
  const square = ranges.find(range => range.sourceText.includes('CUT TO:'));
  assert.ok(square.sourceText.includes('EXT. SQUARE - MORNING') && square.sourceText.includes('The projected pattern crosses the pavement.'));
  assert.ok(ranges.at(-1).sourceText.includes('The light fades.') && ranges.at(-1).sourceText.endsWith('FADE OUT.'));
  assert.ok(ranges.every(range => range.sourceText.includes('.')), 'the fallback owns an actual depicted sentence in each slot');
});

test('formatting-only text does not fabricate timed depictions when there are no narrative units', () => {
  const script = 'FADE IN:\n\nINT. ROOM - NIGHT\n\nCUT TO:\n\nFADE OUT.', slots = allocation([10, 10, 10]);
  const ranges = directorNarrativeScreenplayRanges(script, slots);
  assert.ok(ranges.every(range => range.mode === 'whole-story-progression' && range.sourceText === script));
  assert.equal(ranges[0].startFraction, 0);
  assert.equal(ranges.at(-1).endFraction, 1);
});
