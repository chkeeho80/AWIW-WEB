import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeDirectorShots, normalizeDirectorPlan } from '../backend/director-plan.mjs';
import { DIRECTOR_DERIVED_TEXT_LIMITS, directorContinuityStateText, directorRenderedContinuityStateMatches,
  directorStructuredPromptCurrent, normalizeDirectorStoryContinuity } from '../backend/director-shot-contract.mjs';
import { directorShotPrompt } from '../backend/director-execution.mjs';
import { directorShotStateReviewScopes, directorShotStateReviewMessages } from '../backend/director-shot-state-review.mjs';

function fixture() {
  const props = Array.from({ length: 8 }, (_, index) => ({ id: 'tool-' + (index + 1),
    description: 'A separate small brass tool with a polished silver handle, a red enamel stripe around its base and a clear engraved number that identifies this one tool.',
    initialState: { exists: true,
      location: 'Near the far side of the wooden workbench behind the glass barrier beside numbered tray 0' + (index + 1),
      ownerId: '', visibility: ['visible', 'hidden', 'offscreen'][index % 3] } }));
  assert.ok(props.every(prop => prop.initialState.location.length === 90));
  const story = { id: 'eight-tool-story', title: 'The chosen tool', synopsis: 'A man selects one tool from eight separate tools.',
    script: 'The man lifts the first brass tool from its tray while the other seven tools keep their exact positions.',
    bible: 'Keep all eight separate brass tools in their places until the man lifts the first one.',
    endingPrompt: 'The man holds the first brass tool in his right hand.',
    characters: [{ id: 'man', name: 'The man', appearance: 'A man in a gray coat.', referenceIds: [] }],
    locations: [{ id: 'workshop', name: 'Workshop', description: 'A workshop with a wooden workbench.', referenceIds: [] }],
    beats: [{ id: 'pickup', title: 'Pick up', description: 'The man lifts the first brass tool.',
      cause: 'The first brass tool rests in its tray.', result: 'The man holds the first brass tool.',
      characterIds: ['man'], locationId: 'workshop', referenceIds: [], groupId: 'bench-world' }] };
  story.continuity = normalizeDirectorStoryContinuity({ objective: 'Select and hold the first brass tool.', groups: [{ id: 'bench-world',
    locationId: 'workshop', layout: 'The wooden workbench stands beneath the window; its eight numbered trays sit behind the clear glass barrier.',
    axis: 'The bench runs from screen left to screen right.', cameraSide: 'The room side of the bench.', props }] }, story, { output: true });
  const state = held => ({ actors: [{ id: 'man', position: 'Beside the first tray at the workbench', facing: 'Toward the workbench',
    travel: 'none', pose: held ? 'Standing with the first tool in the right hand' : 'Standing with empty hands' }],
    props: props.map((prop, index) => ({ id: prop.id, ...prop.initialState,
      ...(held && index === 0 ? { location: 'In the man right hand beside the workbench', ownerId: 'man', visibility: 'visible' } : {}) })) });
  const item = { id: 'shot-one', title: 'Choose the first tool', description: 'The man lifts the first brass tool.',
    prompt: 'The man lifts the first brass tool into his right hand.', duration: 4, connection: 'cut', beatId: 'pickup',
    characterIds: ['man'], locationId: 'workshop', referenceIds: [], startState: 'The man stands beside the tools.',
    action: 'The man lifts the first brass tool from its tray into his right hand.', endState: story.endingPrompt,
    dialogue: [], sound: { ambience: 'Quiet workshop room tone.', effects: 'A soft scrape as the tool leaves its tray.', music: '' },
    continuity: { groupId: 'bench-world', start: state(false), end: state(true), transitionReason: '' } };
  const project = { language: 'English', idea: story.script, script: '', style: '', story, references: [], videoSettings: { generateAudio: true } };
  const normalize = () => normalizeDirectorShots({ shots: [item] }, [{ id: item.id, beatId: item.beatId, duration: 4 }], {
    language: 'English', story, limits: { story, minSeconds: 4, maxSeconds: 15, audioEnabled: true },
    fixedDurations: true, first: true, endingPrompt: story.endingPrompt, finalShotId: item.id }).shots[0];
  return { story, item, project, normalize };
}

test('eight full prop states and appearances survive derived rendering, plan storage and runtime compilation', () => {
  const f = fixture(), before = structuredClone({ story: f.story, item: f.item }), shot = f.normalize();
  assert.ok(shot.startState.length > 1200); assert.ok(shot.endState.length > 1200);
  assert.ok(shot.startState.length <= DIRECTOR_DERIVED_TEXT_LIMITS.state);
  assert.ok(shot.endState.length <= DIRECTOR_DERIVED_TEXT_LIMITS.state);
  assert.ok(shot.prompt.length > 4000); assert.ok(shot.prompt.length <= DIRECTOR_DERIVED_TEXT_LIMITS.prompt);
  assert.equal(shot.startState, directorContinuityStateText(shot.continuity.start, { characterIds: shot.characterIds }));
  assert.equal(shot.endState, directorContinuityStateText(shot.continuity.end, { characterIds: shot.characterIds }));
  assert.ok(directorRenderedContinuityStateMatches(shot, 'startState'));
  assert.ok(directorRenderedContinuityStateMatches(shot, 'endState'));
  assert.ok(directorStructuredPromptCurrent(shot));
  const plan = { ...f.story, storyId: f.story.id, shots: [shot] };
  const saved = normalizeDirectorPlan(plan, [], {}, { ...f.project, plan });
  const roundTrip = normalizeDirectorPlan(JSON.parse(JSON.stringify(saved)), [], {}, { ...f.project, plan: saved });
  assert.deepEqual(roundTrip.shots[0], saved.shots[0]);
  const runtime = directorShotPrompt(roundTrip.shots[0], f.story, true, { finalOutcome: f.story.endingPrompt });
  assert.ok(runtime.includes(shot.action)); assert.ok(runtime.includes(f.story.endingPrompt));
  assert.ok(runtime.includes(f.story.continuity.groups[0].layout)); assert.ok(runtime.includes(f.story.continuity.groups[0].axis));
  for (const boundary of ['start', 'end']) for (const actor of shot.continuity[boundary].actors)
    for (const key of ['position', 'facing', 'travel', 'pose']) assert.ok(runtime.includes(actor[key]), `${boundary} actor ${key} remains complete`);
  for (const prop of f.story.continuity.groups[0].props) {
    const row = runtime.split('\n').find(line => line.startsWith('Object ' + prop.id + ' '));
    assert.ok(row, `native direction retains separate identity ${prop.id}`); assert.ok(row.includes(prop.description));
    for (const boundary of ['start', 'end']) {
      const state = shot.continuity[boundary].props.find(row => row.id === prop.id);
      const text = directorContinuityStateText({ actors: [], props: [state] });
      assert.ok(shot[boundary === 'start' ? 'startState' : 'endState'].includes(text));
      assert.ok(row.includes(state.location), `${prop.id} ${boundary} keeps the entire long location, including its numbered tray tail`);
      assert.ok(row.includes(state.visibility), `${prop.id} ${boundary} keeps visibility`);
      assert.ok(row.includes('present'), `${prop.id} remains physically present`);
      if (state.ownerId) assert.ok(row.includes('held/carried/worn by ' + state.ownerId));
    }
    if (prop.id === 'tool-1') { assert.ok(row.includes('before present')); assert.ok(row.includes('resting freely')); assert.ok(row.includes('after present')); }
    else assert.ok(!row.includes('held/carried/worn by'), `${prop.id} does not acquire invented custody`);
  }
  assert.deepEqual(roundTrip.shots[0].continuity, shot.continuity, 'compact native rendering never changes the exact saved START/END ledger');
  assert.deepEqual({ story: f.story, item: f.item }, before);
});

test('exact rendered fields remain independently identifiable after a manual state or prompt edit', () => {
  const f = fixture(), shot = f.normalize(), plan = { ...f.story, shots: [shot] };
  const manualPrompt = 'My camera observes the man holding the tool. Preserve this exact authored direction.';
  const promptEdit = { ...shot, prompt: manualPrompt };
  assert.ok(directorRenderedContinuityStateMatches(promptEdit, 'startState'));
  assert.ok(directorRenderedContinuityStateMatches(promptEdit, 'endState'));
  assert.equal(directorStructuredPromptCurrent(promptEdit), false);
  const savedPrompt = normalizeDirectorPlan({ ...plan, shots: [promptEdit] }, [], {}, { ...f.project, plan }).shots[0];
  assert.equal(savedPrompt.prompt, manualPrompt); assert.equal(savedPrompt.startState, shot.startState); assert.equal(savedPrompt.endState, shot.endState);
  assert.equal(directorShotPrompt(savedPrompt, f.story, true), manualPrompt, 'the complete manually authored prompt and its final instruction remain native authority');
  const manualStart = 'The man starts with his right hand empty and open beside the workbench.';
  const stateEdit = { ...shot, startState: manualStart };
  assert.equal(directorRenderedContinuityStateMatches(stateEdit, 'startState'), false);
  assert.ok(directorRenderedContinuityStateMatches(stateEdit, 'endState'));
  const savedState = normalizeDirectorPlan({ ...plan, shots: [stateEdit] }, [], {}, { ...f.project, plan }).shots[0];
  assert.equal(savedState.startState, manualStart); assert.equal(savedState.endState, shot.endState);
  assert.equal(directorRenderedContinuityStateMatches({ ...shot, startState: shot.startState + ' ' }, 'startState'), false);
  assert.equal(directorRenderedContinuityStateMatches(shot, 'action'), false);
  assert.equal(directorRenderedContinuityStateMatches({ ...shot, continuity: { start: { actors: null, props: [] } } }, 'startState'), false);
});

test('manual prose cannot borrow the larger derived state and prompt limits', () => {
  const f = fixture(), shot = f.normalize(), plan = { ...f.story, shots: [shot] };
  const manualState = 'The man deliberately waits beside the workbench. '.repeat(30);
  assert.ok(manualState.length > 1200);
  assert.throws(() => normalizeDirectorPlan({ ...plan, shots: [{ ...shot, startState: manualState }] }, [], {}, { ...f.project, plan }), /1200 characters maximum/);
  const manualPrompt = 'My complete authored direction must remain unchanged. '.repeat(90);
  assert.ok(manualPrompt.length > 4000);
  assert.throws(() => normalizeDirectorPlan({ ...plan, shots: [{ ...shot, prompt: manualPrompt }] }, [], {}, { ...f.project, plan }), /4000 characters maximum/);
});

test('eight long-location props fit an 8k physical review with every ledger field and appearance sent exactly once', () => {
  const f = fixture(), shot = f.normalize(), plan = { ...f.story, shots: [shot] }, before = structuredClone({ project: f.project, plan });
  const [scope] = directorShotStateReviewScopes(f.project, plan, { contextTokens: 8192 });
  assert.equal(scope.maxTokens, 700); assert.ok(scope.inputTokens <= scope.inputBudget);
  const messages = directorShotStateReviewMessages(f.project, plan, scope), data = JSON.parse(messages[1].content);
  assert.equal(data.shot.startState, undefined); assert.equal(data.shot.endState, undefined); assert.equal(data.shot.authoredPrompt, undefined);
  assert.equal(data.shot.action, shot.action);
  for (const boundary of ['start', 'end']) {
    assert.deepEqual(data.shot.continuity[boundary].actors, shot.continuity[boundary].actors);
    assert.deepEqual(data.shot.continuity[boundary].props, shot.continuity[boundary].props.map(({ ownerId, ...prop }) => ({ ...prop, heldBy: ownerId })));
  }
  assert.deepEqual(data.props, f.story.continuity.groups[0].props.map(({ id, description }) => ({ id, description })));
  assert.deepEqual({ project: f.project, plan }, before);
});
