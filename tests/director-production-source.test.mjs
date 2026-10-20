import test from 'node:test';
import assert from 'node:assert/strict';
import { directorBuildProductionSource, directorProductionSourceCurrent, directorProductionSourceText,
  directorProductionSourceRange, directorProductionSourceAuthority, directorReviewedProductionAuthority } from '../backend/director-production-source.mjs';
import { directorNarrativeWorldTasks, directorNarrativeWorldScope, unpackDirectorNarrativePlanFacts } from '../backend/director-narrative-plan.mjs';

const clone = value => structuredClone(value);
function fixture(kind = 'person') {
  const character = kind === 'person' ? { id: 'traveller', name: 'Traveller', appearance: 'A traveller in a blue coat.', referenceIds: ['ref'] }
    : { id: 'otter', name: 'Otter', appearance: 'A small brown otter.', referenceIds: ['ref'] };
  const descriptions = kind === 'person' ? ['The traveller notices light through the trees.', 'The traveller follows the light to the clearing.', 'The traveller rests beside the spring.']
    : kind === 'animal' ? ['The otter notices a ripple beside the bank.', 'The otter follows the ripple into the reeds.', 'The otter returns to its quiet bank.']
      : ['The moon appears beyond the clouds.', 'Moonlight moves across the still lake.', 'The lake brightens as the clouds part.'];
  const project = { targetSeconds: 30, idea: '', script: '', language: 'English', spokenLanguage: 'Korean', style: 'Soft natural light.',
    references: [{ id: 'ref', sourceId: 'asset', sha256: 'source-hash', description: 'Visual inspiration.', role: 'auto' }], comments: [],
    videoSettings: { generateAudio: true }, story: { title: 'A quiet discovery', script: kind === 'person' ? 'A traveller finds a peaceful spring and rests.'
      : kind === 'animal' ? 'An otter explores the reeds and returns home.' : 'Moonlight reveals a lake as the clouds clear.',
    bible: 'One coherent place and style.', endingPrompt: descriptions.at(-1),
    characters: kind === 'landscape' ? [] : [character], locations: [{ id: 'place', name: 'Place', description: 'A wooded lakeshore.', referenceIds: ['ref'] }] } };
  const allocation = { targetSeconds: 30, shots: descriptions.map((_, index) => ({ id: 'shot-' + index, beatId: 'event-' + index, duration: 10 })) };
  const events = descriptions.map((description, index) => ({ id: allocation.shots[index].beatId, description,
    characterIds: kind === 'landscape' ? [] : [character.id], locationId: 'place', dialogue: [] }));
  const source = directorBuildProductionSource(project, allocation, events);
  project.story.productionScript = source.productionScript;
  project.story.beats = clone(events);
  project.story.storyboard = { generatedEvents: clone(events), ...source };
  return { project, events, allocation, source };
}

for (const kind of ['person', 'animal', 'landscape']) test(kind + ' production expands an unchanged outline into exact, ordered timed source without assuming a body or fixed plot', () => {
  const { project, events, allocation, source } = fixture(kind), original = project.story.script;
  assert.equal(directorProductionSourceCurrent(project.story), true);
  assert.notEqual(source.productionScript, original);
  assert.equal(directorProductionSourceText(project.story), source.productionScript);
  assert.deepEqual(source.sourceRanges.map(range => [range.startSeconds, range.endSeconds]), [[0, 10], [10, 20], [20, 30]]);
  assert.deepEqual(source.sourceRanges.map(range => source.productionScript.slice(range.startOffset, range.endOffset)), source.sourceRanges.map(range => range.sourceText));
  assert.equal(source.sourceRanges.map(range => range.sourceText).join(''), source.productionScript);
  for (const [index, slot] of allocation.shots.entries()) {
    const authority = directorProductionSourceAuthority(project, slot);
    assert.equal(authority.originalStory, original); assert.equal(authority.sourcePassage, source.sourceRanges[index].sourceText);
    assert.deepEqual(authority.event, events[index]); assert.equal(directorReviewedProductionAuthority(project, slot), null);
  }
  assert.equal(project.story.script, original);
});

test('production serialization preserves repeated Unicode dialogue and exact prose independently of event timing', () => {
  const { project, allocation, events } = fixture();
  events[0].description = 'The traveller hesitates.\r\nThen the traveller turns toward the clearing.';
  const line = { characterId: 'traveller', text: '정말 여기였구나.  정말.', delivery: 'quietly' };
  events[0].dialogue = [clone(line)]; events[1].dialogue = [clone(line)];
  const before = clone({ project, allocation, events }), source = directorBuildProductionSource(project, allocation, events);
  assert.equal(source.productionScript.startsWith(events[0].description), true);
  assert.equal(source.productionScript.split(line.text).length - 1, 2);
  assert.match(source.sourceRanges[0].sourceText, /Traveller\n\(quietly\)\n정말 여기였구나\.  정말\./);
  assert.deepEqual({ project, allocation, events }, before, 'Building provenance never rewrites the outline, human input or event text.');
});

test('exact production authority rejects changed original identity, source text, human direction, timing and absent or malformed current events', () => {
  const { project, allocation } = fixture(), slot = allocation.shots[0];
  for (const mutate of [p => { p.story.script += ' Changed ending.'; }, p => { p.story.characters[0].appearance += ' Different identity.'; },
    p => { p.story.locations[0].description += ' Different place.'; }, p => { p.story.productionScript += ' Changed action.'; },
    p => { p.story.storyboard.sourceRanges[0].endOffset++; }, p => { p.story.storyboard.generatedEvents[0].description += ' Changed event.'; },
    p => { p.targetSeconds = 60; }, p => { p.script = 'Preserve my exact human instruction.'; },
    p => { p.references[0].description += ' A human identity requirement.'; }, p => { p.comments.push({ id: 'comment', text: 'Keep the original outfit.' }); },
    p => { p.story.beats = []; }, p => { p.story.beats = {}; }, p => { p.story.beats[0] = null; },
    p => { p.story.beats[0].description = {}; }, p => { p.story.beats[0].dialogue = null; },
    p => { p.story.storyboard.generatedEvents[0] = null; }, p => { p.story.storyboard.sourceRanges[0] = null; },
    p => { p.story.characters[0] = null; }, p => { p.story.locations[0] = null; }]) {
    const changed = clone(project); mutate(changed);
    assert.doesNotThrow(() => directorProductionSourceAuthority(changed, slot));
    assert.equal(directorProductionSourceAuthority(changed, slot), null);
  }
  const prepared = clone(project); prepared.story.locations[0].imagePrompt = 'New material rendering metadata.';
  assert.equal(directorProductionSourceCurrent(prepared.story), true, 'Material preparation metadata does not mutate the original location authority.');
  assert.ok(directorProductionSourceAuthority(prepared, slot));
});

test('production source provenance alone, stale shot copies and partial semantic receipts cannot grant reviewed Plan authority', () => {
  const { project, allocation } = fixture(); project.plan = { shots: clone(allocation.shots) };
  const shot = project.plan.shots[0];
  assert.equal(directorReviewedProductionAuthority(project, shot, { reviewCurrent: () => true }), null);
  project.planSemanticReview = { version: 2, scope: 'whole-plan-preproduction', status: 'passed', inputFingerprint: 'exact-review' };
  assert.equal(directorReviewedProductionAuthority(project, shot), null);
  assert.equal(directorReviewedProductionAuthority(project, shot, { reviewCurrent: () => false }), null);
  const authorized = directorReviewedProductionAuthority(project, shot, { reviewCurrent: (actual, receipt) => actual === project && receipt === project.planSemanticReview });
  assert.equal(authorized.reviewFingerprint, 'exact-review'); assert.deepEqual(authorized.shot, shot);
  authorized.shot.duration = 4; assert.equal(shot.duration, 10, 'Returned authority is an isolated snapshot.');
  assert.equal(directorReviewedProductionAuthority(project, { ...shot, duration: 9 }, { reviewCurrent: () => true }), null);
  project.planSemanticReview.scope = 'shot-checkpoint';
  assert.equal(directorReviewedProductionAuthority(project, shot, { reviewCurrent: () => true }), null);
  assert.deepEqual(directorProductionSourceRange(project.story, { shotId: shot.id }), project.story.storyboard.sourceRanges[0]);
});

test('a six-event multi-set world packet keeps complete original story, current event directions and every exact source cue within 16K without copying every event body again', () => {
  const { project } = fixture(); project.targetSeconds = 60; project.story.pipeline = 'narrative-first-v1';
  project.story.locations.push({ id: 'harbour', name: 'Harbour', description: 'The quiet harbour and its broad stone landing.', referenceIds: [] },
    { id: 'garden', name: 'Garden', description: 'A small garden joined to a wooded lakeshore by a path.', referenceIds: [] });
  const places = ['place', 'place', 'harbour', 'harbour', 'garden', 'garden'];
  const allocation = { targetSeconds: 60, shots: places.map((_, index) => ({ id: 'shot-' + index, beatId: 'event-' + index, duration: 10 })) };
  const events = places.map((locationId, index) => ({ id: allocation.shots[index].beatId, title: 'The traveller at location ' + index,
    description: Array.from({ length: 8 }, (_, sentence) => 'In moment ' + (sentence + 1) + ' of event ' + (index + 1)
      + ', the traveller follows the nearby light through the quiet surroundings and notices a new part of the way.').join(' '),
    cause: 'The preceding place has been explored and the continuing journey has a clear next direction.',
    result: 'The traveller reaches the next established part of the route, with the earlier discovery remembered.',
    characterIds: ['traveller'], locationId, dialogue: [] }));
  const source = directorBuildProductionSource(project, allocation, events);
  project.story.beats = clone(events); project.story.productionScript = source.productionScript;
  project.story.storyboard = { generatedEvents: clone(events), ...source };
  const before = clone(project);
  for (const task of directorNarrativeWorldTasks(project.story)) {
    const scope = directorNarrativeWorldScope(project, task, { contextTokens: 16384 });
    const input = Object.assign({}, ...scope.messages.filter(message => message.role === 'user')
      .map(message => unpackDirectorNarrativePlanFacts(JSON.parse(message.content))));
    assert.ok(scope.inputTokens <= scope.inputBudget);
    assert.equal(input.confirmedNarrative.script, project.story.script);
    assert.deepEqual(input.currentSetEvents, events.filter(event => event.locationId === task.locationId));
    assert.equal(input.currentEvents, undefined);
    assert.deepEqual(input.productionContext.chronologicalEvents.map(event => [event.id, event.cause, event.result]), events.map(event => [event.id, event.cause, event.result]));
    assert.equal(input.sourceCueGroups.length, allocation.shots.length);
    for (const cue of input.sourceCues) {
      assert.equal(cue.text, project.story.productionScript.slice(...cue.span));
      const group = input.sourceCueGroups.find(group => group.id === cue.group);
      const range = source.sourceRanges.find(range => range.eventId === group.eventId);
      assert.deepEqual(group.span, [range.startOffset, range.endOffset]);
      assert.equal(group.shotId, range.shotId);
      assert.equal(group.locationId, events.find(event => event.id === group.eventId).locationId);
      assert.ok(cue.span[0] >= group.span[0] && cue.span[1] <= group.span[1]);
    }
    let cursor = 0;
    for (const cue of input.sourceCues) {
      assert.match(project.story.productionScript.slice(cursor, cue.span[0]), /^\s*$/);
      cursor = cue.span[1];
    }
    assert.match(project.story.productionScript.slice(cursor), /^\s*$/);
    assert.equal(input.openingSource.range.sourceText, project.story.productionScript.slice(input.openingSource.range.startOffset, input.openingSource.range.endOffset));
    assert.deepEqual(input.authority.references, project.references);
  }
  assert.deepEqual(project, before);
});
