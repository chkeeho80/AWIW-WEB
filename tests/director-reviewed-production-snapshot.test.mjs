import test from 'node:test';
import assert from 'node:assert/strict';
import { directorBuildProductionSource, directorReviewedProductionAuthority,
  directorWithReviewedProductionSnapshot, directorWithProductionReadSnapshot, directorProductionSnapshotRead } from '../backend/director-production-source.mjs';

function projectFixture() {
  const project = { targetSeconds: 20, idea: '', script: '', language: 'English', spokenLanguage: 'Korean', style: '',
    references: [], comments: [], videoSettings: { generateAudio: true },
    story: { title: 'A journey', script: 'A traveller follows the path and rests at the spring.', bible: 'A wooded trail.',
      endingPrompt: 'The traveller rests beside the spring.',
      characters: [{ id: 'person', name: 'Traveller', appearance: 'A blue coat.', referenceIds: [] }],
      locations: [{ id: 'place', name: 'Trail', description: 'A wooded path.', referenceIds: [] }] } };
  const allocation = { targetSeconds: 20, shots: [0, 1].map(index => ({ id: 'shot-' + index, beatId: 'event-' + index, duration: 10 })) };
  const events = allocation.shots.map((shot, index) => ({ id: shot.beatId, description: index ? 'The traveller rests at the spring.' : 'The traveller follows the path.',
    characterIds: ['person'], locationId: 'place', dialogue: [] }));
  const source = directorBuildProductionSource(project, allocation, events);
  project.story.productionScript = source.productionScript;
  project.story.beats = structuredClone(events);
  project.story.storyboard = { generatedEvents: structuredClone(events), ...source };
  project.plan = { shots: structuredClone(allocation.shots) };
  project.planSemanticReview = { version: 2, scope: 'whole-plan-preproduction', status: 'passed', inputFingerprint: 'exact-current' };
  project.materials = { artifacts: [{ id: 'opening', inspection: { sourceHash: 'exact-pixels' } }] };
  return project;
}

test('one immutable synchronous compilation validates the complete Plan once, with unchanged per-shot source authority', () => {
  const project = projectFixture(), original = structuredClone(project);
  let calls = 0;
  const reviewCurrent = (snapshot, receipt) => {
    calls++;
    assert.notEqual(snapshot, project);
    assert.deepEqual(snapshot, original);
    assert.equal(receipt, snapshot.planSemanticReview);
    return true;
  };
  directorWithReviewedProductionSnapshot(project, snapshot => {
    assert.ok(Object.isFrozen(snapshot)); assert.ok(Object.isFrozen(snapshot.materials.artifacts[0].inspection));
    for (let repeat = 0; repeat < 4; repeat++) for (const shot of snapshot.plan.shots) {
      const actual = directorReviewedProductionAuthority(snapshot, shot, { reviewCurrent });
      const expected = directorReviewedProductionAuthority(project, project.plan.shots.find(item => item.id === shot.id), { reviewCurrent: () => true });
      assert.deepEqual(actual, expected);
      actual.shot.duration = 7;
      assert.equal(shot.duration, 10, 'Returned authority remains an isolated copy.');
    }
    assert.equal(directorReviewedProductionAuthority(snapshot, { ...snapshot.plan.shots[0], duration: 9 }, { reviewCurrent }), null,
      'Memoizing the whole review never authorizes a modified shot.');
    assert.throws(() => { snapshot.story.script = 'Changed'; }, TypeError);
    assert.throws(() => { snapshot.materials.artifacts[0].inspection.sourceHash = 'Changed'; }, TypeError);
  });
  assert.equal(calls, 1); assert.deepEqual(project, original);
});

test('negative whole-review decisions and separate verifier identities remain independent', () => {
  const project = projectFixture(); let failedCalls = 0, passedCalls = 0;
  const rejected = () => { failedCalls++; return false; }, accepted = () => { passedCalls++; return true; };
  directorWithReviewedProductionSnapshot(project, snapshot => {
    for (const shot of snapshot.plan.shots) {
      assert.equal(directorReviewedProductionAuthority(snapshot, shot, { reviewCurrent: rejected }), null);
      assert.ok(directorReviewedProductionAuthority(snapshot, shot, { reviewCurrent: accepted }));
    }
  });
  assert.equal(failedCalls, 1); assert.equal(passedCalls, 1);
});

test('new scopes and mutable caller reads revalidate changed source, human input, material pixels and receipt', () => {
  const original = projectFixture();
  for (const mutate of [p => { p.story.script += ' A changed ending.'; }, p => { p.comments.push({ id: 'human', text: 'A new human direction.' }); },
    p => { p.materials.artifacts[0].inspection.sourceHash = 'changed-pixels'; }, p => { p.plan.shots[0].duration = 4; },
    p => { p.planSemanticReview.inputFingerprint = 'changed-review'; }]) {
    const project = structuredClone(original); let calls = 0;
    const reviewCurrent = p => { calls++; return JSON.stringify(p) === JSON.stringify(original); };
    directorWithReviewedProductionSnapshot(project, snapshot => {
      assert.ok(directorReviewedProductionAuthority(snapshot, snapshot.plan.shots[0], { reviewCurrent }));
      mutate(project);
      assert.ok(directorReviewedProductionAuthority(snapshot, snapshot.plan.shots[0], { reviewCurrent }), 'Caller mutations cannot alter an isolated in-flight snapshot.');
    });
    directorWithReviewedProductionSnapshot(project, snapshot => {
      assert.equal(directorReviewedProductionAuthority(snapshot, snapshot.plan.shots[0], { reviewCurrent }), null);
    });
    assert.equal(calls, 2);
    assert.equal(directorReviewedProductionAuthority(project, project.plan.shots[0], { reviewCurrent }), null);
    assert.equal(calls, 3, 'Mutable caller records never get memoized.');
  }
});

test('scope disposal after return or error prevents escaped snapshots from retaining approval', () => {
  const project = projectFixture(); let escaped, current = true, calls = 0;
  const reviewCurrent = () => { calls++; return current; };
  assert.throws(() => directorWithReviewedProductionSnapshot(project, snapshot => {
    escaped = snapshot;
    assert.ok(directorReviewedProductionAuthority(snapshot, snapshot.plan.shots[0], { reviewCurrent }));
    throw new Error('Compile failed');
  }), /Compile failed/);
  current = false;
  assert.equal(directorReviewedProductionAuthority(escaped, escaped.plan.shots[0], { reviewCurrent }), null);
  assert.equal(calls, 2);
  assert.throws(() => directorWithReviewedProductionSnapshot(project, () => Promise.resolve()), /must be synchronous/);
  assert.throws(() => directorWithReviewedProductionSnapshot({ ...project, transient: new Map() }, () => null), /plain project records/);
});

test('nested synchronous reads reuse only the live exact frozen snapshot and isolate every returned read result', () => {
  const project = projectFixture(); let calls = 0, reviewCalls = 0, escaped;
  const read = snapshot => { calls++; return { story: snapshot.story.script, pixels: snapshot.materials.artifacts[0].inspection.sourceHash,
    review: snapshot.planSemanticReview.inputFingerprint, nested: [{ value: 'original' }] }; };
  const reviewCurrent = () => { reviewCalls++; return true; };
  directorWithReviewedProductionSnapshot(project, snapshot => {
    escaped = snapshot;
    const original = directorProductionSnapshotRead(snapshot, read);
    original.nested[0].value = 'caller poison'; original.review = 'forged';
    directorWithReviewedProductionSnapshot(snapshot, nested => {
      assert.equal(nested, snapshot, 'Only the registered exact immutable snapshot can reuse the outer scope.');
      assert.equal(directorProductionSnapshotRead(nested, read).nested[0].value, 'original');
      assert.ok(directorReviewedProductionAuthority(nested, nested.plan.shots[0], { reviewCurrent }));
    });
    assert.equal(directorProductionSnapshotRead(snapshot, read).review, 'exact-current');
    assert.ok(directorReviewedProductionAuthority(snapshot, snapshot.plan.shots[1], { reviewCurrent }));
    const other = p => ({ different: p.story.script });
    assert.deepEqual(directorProductionSnapshotRead(snapshot, other), { different: snapshot.story.script });
    assert.throws(() => directorWithReviewedProductionSnapshot(snapshot, () => Promise.resolve()), /must be synchronous/);
    assert.equal(directorProductionSnapshotRead(snapshot, read).pixels, 'exact-pixels', 'A rejected nested async read does not dispose its synchronous parent.');
  });
  assert.equal(calls, 1); assert.equal(reviewCalls, 1);
  directorProductionSnapshotRead(escaped, read); assert.equal(calls, 2, 'Escaped frozen objects have no private live cache.');
  directorWithReviewedProductionSnapshot(escaped, next => {
    assert.notEqual(next, escaped); directorProductionSnapshotRead(next, read);
  });
  assert.equal(calls, 3);
});

test('read projections never memoize mutable callers or carry changed source, inspection, receipt, model or trim into a later scope', () => {
  const project = projectFixture(); project.ai = { reviewModelId: 'reviewer-1' };
  project.take = { qualityReview: { passed: true, status: 'passed', displayedTrim: { start: 0, end: 10 } } };
  let calls = 0;
  const read = p => { calls++; return structuredClone({ story: p.story, materials: p.materials, receipt: p.planSemanticReview,
    reviewer: p.ai.reviewModelId, take: p.take }); };
  const mutations = [p => { p.story.script += ' New authored ending.'; }, p => { p.materials.artifacts[0].sourceId = 'new-source'; },
    p => { p.materials.artifacts[0].inspection.sourceHash = 'changed-pixels'; }, p => { p.planSemanticReview.inputFingerprint = 'changed-review'; },
    p => { p.ai.reviewModelId = 'reviewer-2'; }, p => { p.take.qualityReview = { passed: false, status: 'pending', displayedTrim: { start: 0, end: 10 } }; },
    p => { p.take.qualityReview.status = 'canceled'; }, p => { p.take.qualityReview.displayedTrim.end = 9; }];
  for (const mutate of mutations) {
    const before = directorWithReviewedProductionSnapshot(project, snapshot => {
      const first = directorProductionSnapshotRead(snapshot, read);
      mutate(project);
      assert.deepEqual(directorProductionSnapshotRead(snapshot, read), first);
      return first;
    });
    const after = directorWithReviewedProductionSnapshot(project, snapshot => directorProductionSnapshotRead(snapshot, read));
    assert.notDeepEqual(after, before);
    assert.deepEqual(after, read(project));
  }
  assert.equal(calls, mutations.length * 3);
  assert.throws(() => directorWithReviewedProductionSnapshot(project, snapshot => directorProductionSnapshotRead(snapshot, () => Promise.resolve({ passed: true }))), /must be synchronous/);
});

test('the explicit production read view omits only execution archives and production history, preserving all source and proof authority', () => {
  const project = projectFixture(), archive = 'archived pixels and native requests '.repeat(16_000);
  project.ai = { reviewModelId: 'reviewer', originalNativeOutputs: [archive] };
  project.productionHistory = [{ completeSourceAndProof: archive }];
  project.extraHumanAuthority = { words: '保留原文\r\n그대로 보존.' };
  project.execution = { sourceExecutionProjections: { 'shot-0': { original: archive, passed: false } },
    shots: [{ id: 'shot-0', promptId: 'take-0', status: 'complete', qualityReview: { passed: false, fullArchive: archive } },
      { id: 'shot-1', promptId: null, status: 'pending', takes: [{ nativeOutput: archive }] }],
    videoProject: { completeHistory: archive }, runShotPlans: { prior: archive } };
  const original = structuredClone(project);
  directorWithProductionReadSnapshot(project, snapshot => {
    for (const key of Object.keys(project).filter(key => !['execution', 'productionHistory'].includes(key))) assert.deepEqual(snapshot[key], project[key], key);
    assert.equal(Object.hasOwn(snapshot, 'productionHistory'), false);
    assert.deepEqual(snapshot.execution, { sourceExecutionProjections: project.execution.sourceExecutionProjections,
      shots: [{ id: 'shot-0', promptId: 'take-0', status: 'complete' }, { id: 'shot-1', promptId: null, status: 'pending' }] });
    assert.ok(Object.isFrozen(snapshot.execution.shots[0]));
    assert.ok(Object.isFrozen(snapshot.execution.sourceExecutionProjections['shot-0']));
    assert.throws(() => { snapshot.story.endingPrompt = 'A different ending.'; }, TypeError);
    assert.throws(() => { snapshot.materials.artifacts[0].inspection.sourceHash = 'forged'; }, TypeError);
  });
  directorWithReviewedProductionSnapshot(project, snapshot => assert.deepEqual(snapshot, original,
    'The generic helper still supplies the complete execution and all archives.'));
  assert.deepEqual(project, original);
});

test('the production view preserves absent, null, scalar and malformed execution dependencies', () => {
  const absent = { ...projectFixture(), productionHistory: { original: 'complete archived source' } };
  directorWithProductionReadSnapshot(absent, snapshot => {
    assert.equal(Object.hasOwn(snapshot, 'execution'), false);
    assert.equal(Object.hasOwn(snapshot, 'productionHistory'), false);
  });
  for (const execution of [undefined, null, false, 0, 'invalid', [], [null], { shots: null }, { shots: 'invalid' },
    { sourceExecutionProjections: null, shots: [null, 0, 'invalid', ['not-a-record'], { status: null }, {}] }]) {
    const project = { ...projectFixture(), execution, productionHistory: { original: 'complete archived source' } };
    directorWithProductionReadSnapshot(project, snapshot => {
      assert.deepEqual(snapshot.execution, execution);
      assert.equal(Object.hasOwn(snapshot, 'productionHistory'), false);
    });
    directorWithReviewedProductionSnapshot(project, snapshot => assert.deepEqual(snapshot, project));
  }
  assert.throws(() => directorWithProductionReadSnapshot({ ...projectFixture(), execution: new Map() }, () => null), /plain project records/);
});

test('production views share only their live nested scope and revalidate source, proofs and endpoint links on later reads', () => {
  const project = projectFixture(); project.execution = { sourceExecutionProjections: { current: { meaning: 'exact' } },
    shots: [{ id: 'shot-0', promptId: 'take-0', status: 'complete' }] };
  let reads = 0, escaped;
  const read = p => { reads++; return structuredClone({ story: p.story, human: p.comments, receipt: p.planSemanticReview,
    pixels: p.materials, execution: p.execution }); };
  const mutate = [p => { p.story.script += ' An authored change.'; }, p => { p.story.endingPrompt += ' Another ending.'; },
    p => { p.comments.push({ text: 'A new instruction.' }); }, p => { p.planSemanticReview.inputFingerprint = 'stale'; },
    p => { p.materials.artifacts[0].inspection.sourceHash = 'different-pixels'; },
    p => { p.execution.sourceExecutionProjections.current.meaning = 'new'; },
    p => { p.execution.shots[0].promptId = 'take-1'; }, p => { p.execution.shots[0].status = 'failed'; }];
  for (const change of mutate) {
    const before = directorWithProductionReadSnapshot(project, snapshot => {
      escaped = snapshot;
      const result = directorProductionSnapshotRead(snapshot, read);
      change(project);
      directorWithProductionReadSnapshot(snapshot, nested => {
        assert.equal(nested, snapshot);
        assert.deepEqual(directorProductionSnapshotRead(nested, read), result);
      });
      assert.throws(() => directorWithProductionReadSnapshot(snapshot, () => Promise.resolve()), /must be synchronous/);
      return result;
    });
    const after = directorWithProductionReadSnapshot(project, snapshot => directorProductionSnapshotRead(snapshot, read));
    assert.notDeepEqual(after, before);
  }
  assert.equal(reads, mutate.length * 2);
  directorProductionSnapshotRead(escaped, read);
  assert.equal(reads, mutate.length * 2 + 1, 'Disposed views have no retained approval or read cache.');
});
