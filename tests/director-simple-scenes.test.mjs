import test from 'node:test';
import assert from 'node:assert/strict';
import { simpleScenesSchema, simpleScenesMessages, simpleScenesOutputBudget, normalizeSimpleScenes } from '../backend/director-simple-scenes.mjs';

function fixture(count = 6, { landscape = false, blank = false } = {}) {
  const project = { targetSeconds: count * 10, idea: '', script: '', style: '', spokenLanguage: 'Korean',
    videoSettings: { generateAudio: true }, references: blank ? [] : [{ id: 'ref_1', role: 'auto', label: 'Source', description: '' }],
    referenceAnalysis: [], story: { id: 'story_1', title: 'A Small Delivery', synopsis: 'A courier carries a parcel and makes a delivery.',
      bible: 'A city morning.', script: 'A courier collects a parcel. She crosses town. She delivers it and waves goodbye.',
      endingPrompt: 'The recipient receives the parcel and waves goodbye.',
      characters: landscape ? [] : [{ id: 'courier', name: 'Jin', appearance: 'Blue coat.' }],
      locations: [{ id: 'city', name: 'City', description: 'Streets and courtyards.' }] } };
  const allocation = { targetSeconds: project.targetSeconds, shots: Array.from({ length: count }, (_, index) =>
    ({ id: `shot_${index + 1}`, beatId: `beat_${index + 1}`, duration: 10, startSeconds: index * 10, endSeconds: index * 10 + 10 })) };
  const raw = { scenes: [
    { title: 'Collection', startState: 'Jin stands beside the parcel.', action: 'Jin lifts the parcel and starts walking.',
      endState: 'Jin carries the parcel along the street.', characterIds: landscape ? [] : ['courier'], locationId: 'city' },
    { title: 'Arrival', startState: 'Later, Jin approaches the destination courtyard.', action: 'Jin enters the courtyard and gives the parcel to its recipient.',
      endState: 'The recipient holds the parcel and they wave goodbye.', characterIds: landscape ? [] : ['courier'], locationId: 'city' },
  ] };
  return { project, allocation, raw };
}

test('event author writes creative developments while the app owns complete contiguous shot allocation', () => {
  const { project, allocation, raw } = fixture(), before = structuredClone({ project, allocation, raw });
  const schema = simpleScenesSchema(project, allocation), messages = simpleScenesMessages(project, allocation);
  assert.equal(schema.properties.scenes.minItems, 2); assert.equal(schema.properties.scenes.maxItems, 3);
  assert.equal(schema.properties.scenes.items.properties.endShotId, undefined);
  assert.equal(schema.properties.scenes.items.properties.segments, undefined);
  assert.match(messages[0].content, /visible event that changes the situation/);
  assert.match(messages[0].content, /result gives the following event a reason/);
  assert.match(messages[0].content, /completed ending/);
  assert.match(messages[0].content, /app distributes the film's shots/);
  assert.equal(JSON.parse(messages[1].content).story.script, project.story.script);
  assert.deepEqual(Object.keys(JSON.parse(messages[1].content).story), ['id', 'title', 'script', 'endingPrompt', 'characters', 'locations']);
  assert.equal(JSON.parse(messages[1].content).story.synopsis, undefined);
  assert.equal(JSON.parse(messages[1].content).story.bible, undefined);
  assert.deepEqual(JSON.parse(messages[1].content).allocation, allocation.shots.map(({ duration }) => ({ duration })));
  assert.equal(simpleScenesOutputBudget(allocation), 2312);
  assert.deepEqual(normalizeSimpleScenes(raw, project, allocation), raw.scenes.map((scene, index) =>
    ({ id: `event_scene_${index + 1}`, ...scene, shotIds: allocation.shots.slice(index * 3, index * 3 + 3).map(row => row.id) })));
  assert.deepEqual({ project, allocation, raw }, before);
});

test('blank, different references and characterless stories receive the same event organizing instructions', () => {
  const base = fixture(), prompt = simpleScenesMessages(base.project, base.allocation)[0].content;
  for (const variant of [fixture(6, { blank: true }), fixture(6, { landscape: true })]) {
    assert.equal(simpleScenesMessages(variant.project, variant.allocation)[0].content, prompt);
    assert.equal(normalizeSimpleScenes(variant.raw, variant.project, variant.allocation).length, 2);
  }
  const changed = structuredClone(base.project); changed.references[0].label = 'A very different reference';
  assert.equal(simpleScenesMessages(changed, base.allocation)[0].content, prompt);
});

test('event normalizer checks content shape, known membership and call bounds without a genre, body or reference gate', () => {
  for (const mutate of [raw => { raw.scenes = []; },
    raw => { raw.scenes = [raw.scenes[0]]; }, raw => { raw.scenes[0].endShotId = 'shot_3'; },
    raw => { raw.scenes[0].characterIds = ['unknown']; },
    raw => { raw.scenes[0].characterIds = ['courier', 'courier']; },
    raw => { raw.scenes[0].locationId = 'unknown'; }, raw => { raw.scenes[0].action = ' '; },
    raw => { raw.scenes.push({ ...raw.scenes[1] }, { ...raw.scenes[1] }); }]) {
    const { project, allocation, raw } = fixture(); mutate(raw);
    assert.throws(() => normalizeSimpleScenes(raw, project, allocation));
  }
  for (const count of [1, 2]) {
    const { project, allocation, raw } = fixture(count);
    raw.scenes = [{ ...raw.scenes[0] }];
    assert.equal(simpleScenesSchema(project, allocation).properties.scenes.maxItems, 1);
    assert.equal(normalizeSimpleScenes(raw, project, allocation)[0].shotIds.length, count);
  }
});

test('the app covers every slot once for every supported film and AI-chosen event count', () => {
  for (let count = 1; count <= 12; count++) {
    const { project, allocation, raw } = fixture(count), template = raw.scenes[0];
    for (let eventCount = Math.ceil(count / 3); eventCount <= Math.ceil(count / 2); eventCount++) {
      raw.scenes = Array.from({ length: eventCount }, (_, index) => ({ ...structuredClone(template), title: `Event ${index}` }));
      const scenes = normalizeSimpleScenes(raw, project, allocation);
      assert.deepEqual(scenes.flatMap(scene => scene.shotIds), allocation.shots.map(slot => slot.id));
      assert.ok(scenes.every(scene => scene.shotIds.length >= 1 && scene.shotIds.length <= 3));
      const sizes = scenes.map(scene => scene.shotIds.length);
      assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1);
      assert.deepEqual(scenes.map(({ id, shotIds, ...scene }) => scene), raw.scenes, 'authored event content remains verbatim');
    }
  }
  const { project, allocation, raw } = fixture();
  assert.deepEqual(normalizeSimpleScenes(raw, project, allocation).map(scene => scene.shotIds.length), [3, 3]);
  raw.scenes.splice(1, 0, structuredClone(raw.scenes[0]));
  assert.deepEqual(normalizeSimpleScenes(raw, project, allocation).map(scene => scene.shotIds.length), [2, 2, 2]);
});
