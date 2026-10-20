import test from 'node:test';
import assert from 'node:assert/strict';
import { allocateMusicVideoLyrics, createMusicVideoPlanner, normalizeMusicVideoPlanInput, normalizeMusicVideoPresentation,
  musicVideoScenePresentation, compileMusicVideoScenePrompt } from '../backend/music-video-plan.mjs';

function input(count = 6) {
  return {
    source: { assetId: 'song_a', duration: count * 6, style: 'Bright acoustic pop, piano and a clear warm vocal.', lyrics: '[Verse]\nA window opens into morning\nFootsteps cross a sunlit street\n[Chorus]\nWe find another way home\nAnd carry all the light with us', settings: { recipeId: 'ace-step-1.5', seed: 42 } },
    visualDirection: 'A lively hand-painted montage, warm colors and purposeful movement.',
    scenes: Array.from({ length: count }, (_, index) => ({ id: `scene_${index + 1}`, index, start: index * 6, duration: 6, frames: 158 })),
  };
}

function fixture(options = {}) {
  const calls = [], admissions = [];
  const state = { ready: true, selectedModelIds: ['writer'], models: [{ id: 'writer', name: 'Local writer', installed: true, context: 8192 }, { id: 'other', name: 'Other writer', installed: true, context: 16384 }] };
  const runtime = {
    async status() { return structuredClone(options.state ?? state); },
    async admit(args) {
      admissions.push(args); const requested = JSON.parse(args.messages[1].content);
      if (options.overflow?.(requested, args)) throw Object.assign(new Error('capacity only overflow'), { code: 'ai-context-too-large' });
      return { measurement: { contextTokens: 8192, textTokens: 1000, outputTokens: args.maxTokens, totalTokens: 1032 + args.maxTokens } };
    },
    async generate(args) {
      calls.push(args); const requested = JSON.parse(args.messages[1].content);
      return options.generate ? options.generate(requested, args) : { scenes: requested.scenes.map(scene => ({ id: scene.id, prompt: `A hand-painted scene ${scene.order} follows a traveler moving through the changing light. The camera tracks their purposeful progress and settles on the completed action.` })) };
    },
  };
  return { runtime, calls, admissions, planner: createMusicVideoPlanner({ runtime }) };
}

test('the writer receives exact allocated scene timings and cannot rewrite the immutable song or frame settings', async () => {
  const f = fixture(), body = input(), original = structuredClone(body), result = await f.planner.plan(body);
  assert.deepEqual(body, original);
  assert.equal(result.scenes.length, 6); assert.equal(result.batchCount, 2);
  assert.equal(result.modelId, 'writer'); assert.equal(result.modelName, 'Local writer');
  assert.equal(result.lyricTiming, 'proportional-text-distribution-not-audio-alignment');
  result.scenes.forEach((scene, index) => {
    assert.equal(scene.start, original.scenes[index].start); assert.equal(scene.duration, 6); assert.equal(scene.frames, 158);
    assert.ok(scene.prompt.includes('hand-painted'));
  });
  assert.equal(result.scenes.map(scene => scene.lyricInspiration).join(''), original.source.lyrics);
  assert.equal(f.calls[0].modelId, 'writer'); assert.equal(f.calls.at(-1).unloadAfter, true); assert.equal(f.calls[0].unloadAfter, false);
  assert.ok(!JSON.stringify(f.calls).includes('recipeId'), 'Generation settings are provenance, not material for the writer to modify.');
});

test('presentation defaults remain automatic and hidden group choices survive other display modes', () => {
  assert.deepEqual(normalizeMusicVideoPresentation(), { mode: 'auto', act: 'auto', gender: 'auto', memberCount: 4 });
  const selected = { mode: 'imagery', act: 'group', gender: 'female', memberCount: 7 };
  assert.deepEqual(normalizeMusicVideoPresentation(selected), selected);
  for (const patch of [{ mode: 'unknown' }, { act: 'duet' }, { gender: 'unknown' }, { memberCount: 1 }, { memberCount: 21 }, { memberCount: 3.5 }, { sourceId: 'unchecked' }]) {
    assert.throws(() => normalizeMusicVideoPresentation(patch), { statusCode: 400 });
  }
  assert.equal(compileMusicVideoScenePrompt('An original automatic visual.', undefined), 'An original automatic visual.');
});

test('selected group size and gender reach every written performance scene without changing AI output schema', async () => {
  const f = fixture(), body = { ...input(6), presentation: { mode: 'performance', act: 'group', gender: 'male', memberCount: 5 } };
  await f.planner.plan(body);
  for (const call of f.calls) {
    const request = JSON.parse(call.messages[1].content);
    assert.deepEqual(request.presentation, body.presentation);
    assert.ok(request.scenes.every(scene => scene.presentation === 'performance' && /exactly 5 adult male performers/.test(scene.presentationDirection)));
    assert.ok(request.scenes.every(scene => /supplied reference pictures/.test(scene.presentationDirection) && /wardrobe/.test(scene.presentationDirection)));
    assert.deepEqual(Object.keys(call.schema.properties.scenes.items.properties), ['id', 'prompt']);
  }
});

test('mixed mode alternates global scene roles across AI batches while preserving one selected act', async () => {
  const f = fixture(), body = { ...input(6), presentation: { mode: 'mixed', act: 'group', gender: 'mixed', memberCount: 3 } };
  await f.planner.plan(body);
  const scenes = f.calls.flatMap(call => JSON.parse(call.messages[1].content).scenes);
  assert.deepEqual(scenes.map(scene => scene.presentation), ['performance', 'imagery', 'performance', 'imagery', 'performance', 'imagery']);
  assert.match(scenes[4].presentationDirection, /exactly 3 adult performers of mixed genders/);
  assert.match(scenes[5].presentationDirection, /without visible singers or musical performers/);
  assert.equal(musicVideoScenePresentation(body.presentation, 5), 'imagery');
});

test('every selected group performance keeps the whole cast readable without forcing dance or camera travel', async () => {
  for (const memberCount of [2, 5, 8]) {
    for (const mode of ['performance', 'mixed']) {
      const presentation = { mode, act: 'group', gender: 'mixed', memberCount }, f = fixture();
      await f.planner.plan({ ...input(2), presentation });
      const request = JSON.parse(f.calls[0].messages[1].content), native = compileMusicVideoScenePrompt('A vivid dance scene.', presentation, 0);
      for (const direction of [request.scenes[0].presentationDirection, native]) {
        assert.match(direction, new RegExp(`exactly ${memberCount} adult performers`));
        assert.match(direction, /selected whole cast/); assert.match(direction, /wide or medium-wide framing/);
        assert.match(direction, /distinct position and musical role for each performer/);
        assert.match(direction, /instrumental band playing, vocal performance or dance choreography/);
        assert.match(direction, /performance gestures and camera behavior suited to the act and requested energy/);
        assert.ok(!direction.includes('traveling footwork')); assert.ok(!direction.includes('camera follows the movement'));
      }
      if (mode === 'mixed') assert.ok(!request.scenes[1].presentationDirection.includes('selected whole cast'));
    }
  }
  for (const presentation of [{ mode: 'performance', act: 'solo', gender: 'female', memberCount: 4 }, { mode: 'imagery', act: 'group', gender: 'male', memberCount: 4 }]) {
    const native = compileMusicVideoScenePrompt('The authored scene.', presentation, 0);
    assert.ok(!native.includes('selected whole cast')); assert.ok(!native.includes('traveling footwork'));
  }
});

test('native presentation compilation applies the chosen act independently of omitted AI wording', () => {
  const creative = 'The camera glides across a vivid stage as colored lights sweep over the set.';
  const group = compileMusicVideoScenePrompt(creative, { mode: 'performance', act: 'group', gender: 'female', memberCount: 6 }, 0);
  assert.match(group, /exactly 6 adult female performers/); assert.ok(group.endsWith(creative));
  const solo = compileMusicVideoScenePrompt(creative, { mode: 'performance', act: 'solo', gender: 'male', memberCount: 6 }, 0);
  assert.match(solo, /one adult male solo singer/); assert.ok(!solo.includes('exactly 6'));
  const imagery = compileMusicVideoScenePrompt('An actor walks through a field of glowing flowers.', { mode: 'imagery', act: 'group', gender: 'female', memberCount: 6 }, 0);
  assert.match(imagery, /without visible singers or musical performers/); assert.ok(!imagery.includes('exactly 6'));
  assert.ok(imagery.endsWith('An actor walks through a field of glowing flowers.'));
  const referenced = compileMusicVideoScenePrompt(creative, { mode: 'performance', act: 'group', gender: 'male', memberCount: 5 }, 0, { referenceImageCount: 2 });
  assert.match(referenced, /performers and wardrobe shown in <Picture 1>, <Picture 2>/); assert.ok(!referenced.includes('<Picture 3>'));
});

test('reference conditioning uses native picture order in the writer request without exposing source filenames', async () => {
  const f = fixture(), body = { ...input(2), referenceImageCount: 2, presentation: { mode: 'performance', act: 'group', gender: 'female', memberCount: 4 } };
  await f.planner.plan(body); const request = JSON.parse(f.calls[0].messages[1].content);
  assert.deepEqual(request.referencePictures, ['<Picture 1>', '<Picture 2>']);
  assert.ok(request.scenes.every(scene => /<Picture 1>, <Picture 2>/.test(scene.presentationDirection)));
});

test('starting-frame and reference modes give the writer established visual context instead of a new costume or set brief', async () => {
  for (const visualInput of ['image', 'reference', 'text']) {
    const f = fixture(); await f.planner.plan({ ...input(1), visualInput });
    const request = JSON.parse(f.calls[0].messages[1].content); assert.equal(request.visualInput, visualInput);
    if (visualInput === 'image') { assert.match(request.visualInputDirection, /actual starting frame/); assert.match(request.visualInputDirection, /visible cast, wardrobe and location/); assert.match(request.visualInputDirection, /readable musical performance or action/); assert.match(request.visualInputDirection, /established objects and instruments/); }
    else if (visualInput === 'reference') { assert.match(request.visualInputDirection, /appearance and wardrobe/); assert.match(request.visualInputDirection, /leaving the wardrobe to the visual references/); }
    else assert.equal(request.visualInputDirection, '');
    assert.deepEqual(Object.keys(f.calls[0].schema.properties.scenes.items.properties), ['id', 'prompt']);
    const native = compileMusicVideoScenePrompt('The existing cast dances as the camera follows.', undefined, 0, { visualInput });
    if (visualInput === 'image') { assert.match(native, /actual starting frame/); assert.match(native, /visible cast, wardrobe and location/); }
    else assert.equal(native, 'The existing cast dances as the camera follows.');
  }
});

test('a calm instrumental band brief remains valid performance content with its pictured instruments', async () => {
  const f = fixture(), body = { ...input(2), visualInput: 'image', presentation: { mode: 'performance', act: 'group', gender: 'male', memberCount: 3 },
    visualDirection: 'A calm rehearsal-room band performance. The guitarist plays measured chords, the bassist keeps a gentle groove and the drummer lightly taps the kit; use a steady view.' };
  body.source.style = 'Warm Korean rock ballad, restrained male vocal and a live guitar, bass and drums arrangement.';
  await f.planner.plan(body); const request = JSON.parse(f.calls[0].messages[1].content);
  assert.equal(request.visualDirection, body.visualDirection); assert.equal(request.song.style, body.source.style);
  assert.match(request.visualInputDirection, /preserving its established objects and instruments/);
  for (const scene of request.scenes) {
    assert.match(scene.presentationDirection, /exactly 3 adult male performers/);
    assert.match(scene.presentationDirection, /instrumental band playing/); assert.match(scene.presentationDirection, /calm performance can use contained movement and a steady view/);
    assert.ok(!scene.presentationDirection.includes('traveling footwork'));
  }
  const native = compileMusicVideoScenePrompt(body.visualDirection, body.presentation, 0, { visualInput: 'image' });
  assert.match(native, /preserving its established objects and instruments/); assert.ok(native.endsWith(body.visualDirection));
});

test('only one completion is made per bounded batch, with previous scene context and whole-song style', async () => {
  const f = fixture(), result = await f.planner.plan(input(9));
  assert.deepEqual(f.calls.map(call => JSON.parse(call.messages[1].content).scenes.length), [4, 4, 1]);
  assert.equal(result.batchCount, 3); assert.equal(result.contextMeasurements.length, 3);
  const second = JSON.parse(f.calls[1].messages[1].content);
  assert.equal(second.previousScenePrompt, result.scenes[3].prompt);
  assert.equal(second.song.style, input().source.style);
  assert.match(f.calls[0].messages[0].content, /montage/); assert.match(f.calls[0].messages[0].content, /not measured lyric or beat timing/);
  assert.ok(f.calls.every(call => call.maxTokens <= 2728));
});

test('proportional lyric distribution preserves every original character for different subjects and input languages', () => {
  const source = input(3);
  for (const lyrics of ['', '[Verse]\n바람이 분다\n새로운 길을 걷는다\n[Chorus]\n빛나는 오늘', 'Instrumental', '🌅🌅 sunrise\nThe waves keep moving\r\nA quiet horizon', 'one'.repeat(100)]) {
    const excerpts = allocateMusicVideoLyrics(lyrics, source.scenes, source.source.duration);
    assert.equal(excerpts.length, 3); assert.equal(excerpts.join(''), lyrics);
  }
});

test('one-scene songs and instrumental songs still create a finished prompt without imaginary lyric alignment', async () => {
  const f = fixture(), body = input(1); body.source.lyrics = '';
  const result = await f.planner.plan(body), request = JSON.parse(f.calls[0].messages[1].content);
  assert.equal(request.scenes[0].lyricInspiration, ''); assert.equal(result.scenes[0].duration, 6);
  assert.equal(f.calls.length, 1); assert.equal(request.song.style, body.source.style);
});

test('measured context overflow reduces only batch size before generation, without dropping text or retrying output', async () => {
  const f = fixture({ overflow: request => request.scenes.length > 2 }), body = input(5);
  const result = await f.planner.plan(body);
  assert.deepEqual(f.calls.map(call => JSON.parse(call.messages[1].content).scenes.length), [2, 2, 1]);
  assert.equal(result.scenes.map(scene => scene.lyricInspiration).join(''), body.source.lyrics);
  assert.equal(f.calls.length, 3); assert.equal(result.batchCount, 3);
  assert.ok(f.admissions.length > f.calls.length, 'Extra capacity checks are tokenizer admission, never extra creative completions.');
});

test('a single oversized scene fails before completion and keeps full original source material', async () => {
  const f = fixture({ overflow: () => true }), body = input(1), original = structuredClone(body);
  await assert.rejects(f.planner.plan(body), error => error.code === 'music-video-plan-context' && /8192-token/.test(error.message) && /No source text was truncated/.test(error.message));
  assert.deepEqual(body, original); assert.equal(f.calls.length, 0);
});

test('invalid AI output cannot change scene identities or timing, and is not automatically regenerated', async () => {
  const f = fixture({ generate: request => ({ scenes: request.scenes.map(scene => ({ id: scene.id, prompt: 'A usable scene.', duration: 100 })) }) });
  await assert.rejects(f.planner.plan(input()), { code: 'music-video-plan-output' });
  assert.equal(f.calls.length, 1);
});

test('unavailable explicitly selected models do not silently fall back to another installed writer', async () => {
  const f = fixture();
  await assert.rejects(f.planner.plan({ ...input(), modelId: 'missing' }), { code: 'music-video-writer-not-ready' });
  assert.equal(f.calls.length, 0);
  await f.planner.plan({ ...input(1), modelId: 'other' }); assert.equal(f.calls[0].modelId, 'other');
});

test('status exposes only shared local writers and reports preparation instead of suggesting unsupported text encoders', async () => {
  const f = fixture({ state: { ready: true, selectedModelIds: ['native'], models: [{ id: 'native', installed: true, provider: 'comfy' }, { id: 'writer', installed: false }] } });
  const status = await f.planner.status(); assert.equal(status.ready, false); assert.equal(status.textModelId, '');
  assert.deepEqual(status.models.map(model => model.id), ['writer']); assert.match(status.reason, /Prepare/);
});

test('caller edits while runtime status is pending cannot change the queued source or direction', async () => {
  const f = fixture(); let resume;
  f.runtime.status = () => new Promise(resolve => { resume = () => resolve({ ready: true, selectedModelIds: ['writer'], models: [{ id: 'writer', installed: true }] }); });
  const body = input(1), original = structuredClone(body), pending = f.planner.plan(body);
  body.source.style = 'Entirely different later song'; body.source.lyrics = 'Unrelated later lyrics'; body.visualDirection = 'Changed later'; body.scenes[0].start = 100;
  resume(); const result = await pending, request = JSON.parse(f.calls[0].messages[1].content);
  assert.equal(request.song.style, original.source.style); assert.equal(request.visualDirection, original.visualDirection);
  assert.equal(result.scenes[0].lyricInspiration, original.source.lyrics); assert.equal(result.scenes[0].start, 0);
});

test('canceling after a completed batch stops before the next creative completion', async () => {
  const f = fixture(), controller = new AbortController(), progress = [];
  await assert.rejects(f.planner.plan(input(8), { signal: controller.signal, onProgress: event => { progress.push(event); if (event.completedScenes === 4) controller.abort(); } }), { name: 'AbortError' });
  assert.equal(f.calls.length, 1); assert.ok(progress.some(event => event.completedScenes === 4));
});

test('allocation validation rejects gaps, changed end times and incomplete song coverage before calling AI', async () => {
  const f = fixture();
  for (const mutate of [body => { body.scenes[1].start += 1; }, body => { body.scenes[0].end = 99; }, body => { body.source.duration += 1; }, body => { body.scenes[1].id = body.scenes[0].id; }]) {
    const body = input(); mutate(body);
    assert.throws(() => normalizeMusicVideoPlanInput(body)); await assert.rejects(f.planner.plan(body));
  }
  assert.equal(f.calls.length, 0);
});

test('runtime transport errors are propagated without changing the selected writer or making an output retry', async () => {
  const problem = Object.assign(new Error('Writer stopped unexpectedly'), { code: 'local-ai-crash' });
  const f = fixture({ generate: () => { throw problem; } });
  await assert.rejects(f.planner.plan(input()), error => error === problem); assert.equal(f.calls.length, 1);
});
