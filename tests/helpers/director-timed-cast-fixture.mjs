import { normalizeDirectorShotTimeline } from '../../backend/director-shot-timeline.mjs';
import { directorNarrativeSourceCues } from '../../backend/director-narrative-source.mjs';
import { directorContinuityStateDigest, directorContinuityStateText, directorTimelineProvenance,
  directorStructuredShotPrompt, directorPromptProvenance } from '../../backend/director-shot-contract.mjs';

export function timedShotFixture({ finalBlack = false, sourceCues = false, copiedSourcePerformance = false, orderedSourceEvents = false } = {}) {
  const james = { position: 'beside the window', facing: 'toward the doorway', travel: 'still', pose: 'standing with visible hands at sides' };
  const erik = { position: 'inside the doorway', facing: 'toward James', travel: 'still', pose: 'standing in a black suit' };
  const dialogue = [{ characterId: 'erik', text: 'You never came back.', delivery: 'softly' }, { characterId: 'james', text: 'I had to leave.', delivery: 'quietly' }];
  const story = { id: 'source', characters: [{ id: 'james', name: 'James', appearance: 'A young man in a navy suit.' }, { id: 'erik', name: 'Erik', appearance: 'An older man in a black suit.' }],
    locations: [{ id: 'room', name: 'Room', description: 'A quiet room with a window and a doorway.' }],
    continuity: { groups: [{ id: 'set', locationId: 'room', layout: 'The window is left of the doorway.', axis: 'Window to doorway', cameraSide: 'Near wall', props: [] }] } };
  const input = { duration: 10, characterIds: ['james', 'erik'], locationId: 'room', inheritedStart: true,
    startingState: { actors: [{ id: 'james', ...james }], props: [] }, dialogue, sourceAction: 'Erik enters while James waits. They speak in order.', sourcePassage: 'Erik enters. James stiffens. They speak.' };
  const actions = [
    ['Waits by the window as the door opens.', 'Waits beyond the opening door.'],
    ['Turns his head toward the entrant and stiffens.', 'Steps through the doorway and stops facing James.'],
    ['Answers quietly while keeping his position.', 'Listens while holding his place at the doorway.'],
    ['Holds his gaze on Erik.', 'Meets James’s gaze in silence.'],
  ];
  const raw = { connection: 'continue', dialogueWindows: { '0': 1, '1': 2 }, windows: actions.map(([ja, ea], i) => ({
    actors: { james: { performance: ja, placementChanges: { presence: 'in-scene', ...james,
      ...(i >= 1 ? { facing: 'toward Erik', pose: 'standing stiffly with hands at sides' } : {}) } },
      erik: { performance: ea, placementChanges: i === 0 ? { presence: 'not-yet-entered', position: '', facing: '', travel: '', pose: '' }
        : { presence: i === 3 ? 'offscreen' : 'in-scene', ...erik } } },
    propChanges: {}, sound: { ambience: 'Quiet room tone', effects: '', music: '' },
    camera: { shotSize: i === 3 ? 'close-up' : 'medium', angle: 'eye-level', movement: 'static', focusEntityId: 'james', framedActorIds: i === 0 || i === 3 ? ['james'] : ['james', 'erik'],
      endPicture: i === 3 && finalBlack ? 'black' : 'scene', viewInstruction: 'Hold the near-wall view.' },
  })) };
  if (sourceCues || orderedSourceEvents) {
    input.sourceCues = directorNarrativeSourceCues({ version: 1, source: 'current-screenplay-passage', actionOwned: true, actionText: input.sourceAction });
    raw.sourceWindows = Object.fromEntries(input.sourceCues.map(cue => [cue.index, Math.min(cue.index + 1, 3)]));
    if (copiedSourcePerformance) for (const index of [0, 3]) raw.windows[index].actors.james.performance = input.sourceCues[0].text;
    if (orderedSourceEvents) {
      input.sourceSequence = [{ kind: 'cue', index: 0 }, { kind: 'dialogue', index: 0 }, { kind: 'cue', index: 1 }, { kind: 'dialogue', index: 1 }];
      raw.sourceWindows = { '0': 1, '1': 1 };
      raw.dialogueWindows = { '0': 1, '1': 1 };
    }
  }
  const directed = normalizeDirectorShotTimeline(raw, input);
  const shot = { id: 'entrance', beatId: 'arrival', characterIds: input.characterIds, locationId: 'room', duration: 10, action: input.sourceAction,
    connection: directed.connection, dialogue, sound: directed.sound, camera: directed.camera, timeline: directed.timeline,
    continuity: { groupId: 'set', start: directed.continuity.start, end: directed.continuity.end, transitionReason: 'Erik visibly enters from the doorway.' } };
  shot.startState = directorContinuityStateText(shot.continuity.start); shot.endState = directorContinuityStateText(shot.continuity.end);
  shot.continuity.stateDigest = directorContinuityStateDigest(shot);
  shot.timelineProvenance = directorTimelineProvenance(shot, { authorityDigest: 'a'.repeat(64) });
  shot.prompt = directorStructuredShotPrompt(shot, story, { audioEnabled: true }); shot.promptProvenance = directorPromptProvenance('', shot.prompt);
  return { input, raw, directed, story, shot };
}
