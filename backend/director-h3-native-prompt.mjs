import { isDeepStrictEqual } from 'node:util';
import { directorStructuredPromptCurrent, directorTimelineCurrent, directorContinuityGroup, directorContinuityStateCurrent,
  directorNoSpeech } from './director-shot-contract.mjs';
import { directorObservedOpeningProjection, directorSourceCueCopyIndices, nativeBaselineStateEcho } from './director-shot-timeline.mjs';
import { DIRECTOR_SOURCE_ROLES, DIRECTOR_SOURCE_ROLE_MAX_PARTS } from './director-source-roles.mjs';
import { directorApprovedOpeningEvidence, directorOpeningPictureContext } from './director-opening-requirements.mjs';
import { directorGeneratedStorySourceCurrent } from './director-story.mjs';
import { directorShotExecutionProjectionCurrent } from './director-shot-execution-projection.mjs';
import { directorReviewedProductionAuthority } from './director-production-source.mjs';
import { directorPlanSemanticReviewCurrent } from './director-plan-semantic-review.mjs';
import { isH3VideoRecipe } from '../src/composer-video-recipe-family.js';

// This is a native model projection, never an alternative screenplay or a
// shortened inspection contract. The original shot/source/timeline stays saved.
export const DIRECTOR_H3_NATIVE_PROMPT_VERSION = 16;
const clone = value => structuredClone(value);
const time = value => String(value);
const period = value => /[.!?。！？]\s*$/u.test(value) ? value : value + '.';
const range = (start, end) => `From ${time(start)} to ${time(end)} seconds`;
// These are documented empty values in generated supplemental fields, not
// screenplay tokens. Literal source cues and dialogue never pass through this
// projection, so an authored word such as "none" keeps its exact spelling.
const supplementalText = value => Array.isArray(value) ? value.map(supplementalText).filter(Boolean).join('; ')
  : typeof value === 'string' && !/^(?:\s*|\s*(?:none|n\/a)\.?\s*)$/iu.test(value) ? value : '';
const cameraMotion = { static: 'holds a static view', 'slow-push-in': 'pushes in at slow speed', 'slow-pull-out': 'pulls out at slow speed',
  'pan-left': 'pans left', 'pan-right': 'pans right', tracking: 'tracks the subject', 'tilt-up': 'tilts up', 'tilt-down': 'tilts down', orbit: 'arcs around the subject' };
const cameraAngle = { 'eye-level': 'at eye level', 'low-angle': 'from a low angle', 'high-angle': 'from a high angle',
  overhead: 'from overhead', 'over-shoulder': 'from over the shoulder' };

function contiguousRuns(segments, read) {
  const runs = [];
  for (const segment of segments) {
    const value = read(segment), previous = runs.at(-1);
    if (previous && previous.end === segment.startSeconds && isDeepStrictEqual(previous.value, value)) previous.end = segment.endSeconds;
    else runs.push({ start: segment.startSeconds, end: segment.endSeconds, value });
  }
  return runs;
}
function contiguousSourceRuns(parts) {
  const runs = [];
  for (const part of parts) {
    const previous = runs.at(-1);
    if (previous && previous.endOffset === part.startOffset) {
      previous.text += part.text;
      previous.endOffset = part.endOffset;
    } else runs.push({ ...part });
  }
  return runs;
}
function joinInstructions(instructions) {
  return instructions.reduce((joined, text) => joined + (joined && !/\s$/u.test(joined) && !/^\s/u.test(text) ? ' ' : '') + text, '');
}
function hasHumanDirections(project) {
  const hasText = value => typeof value === 'string' && Boolean(value.trim());
  return ['idea', 'script', 'style'].some(key => hasText(project[key]))
    || (project.references || []).some(reference => ['description', 'notes'].some(key => hasText(reference[key])))
    || Boolean(project.comments?.length);
}
function speakers(project) {
  const result = new Map();
  for (const shot of project.plan?.shots || []) for (const line of shot.dialogue || []) {
    const id = line.characterId || 'voiceover';
    if (line.text && !result.has(id)) result.set(id, `(S${result.size + 1})`);
  }
  return result;
}

export function directorH3NativeShotPrompt(project, shot, settings, { referenceBindings = [], openingEvidence = null,
  finalOutcome = '', guideAuthority = '', executionProjection = null, environmentId = project.environmentId } = {}) {
  if (!isH3VideoRecipe(settings) || !directorStructuredPromptCurrent(shot)) return null;
  const story = project.story || {}, timed = directorTimelineCurrent(shot), timeline = timed ? shot.timeline : null;
  const reviewedPlan = directorReviewedProductionAuthority(project, shot, { reviewCurrent: directorPlanSemanticReviewCurrent });
  const group = directorContinuityStateCurrent(shot) ? directorContinuityGroup(story, shot) : null;
  const actorNames = new Map((story.characters || []).map((actor, index) => [actor.id, actor.name || `Participant ${index + 1}`]));
  const locationNames = new Map((story.locations || []).map((location, index) => [location.id, location.name || `Setting ${index + 1}`]));
  const propNames = new Map((group?.props || []).map((prop, index) => [prop.id, prop.description || `Object ${index + 1}`]));
  const name = id => actorNames.get(id) || locationNames.get(id) || propNames.get(id) || 'the established subject';
  const selected = settings.referenceSourceIds || [];
  const references = selected.map((sourceId, index) => {
    const binding = referenceBindings.find(item => item.sourceId === sourceId);
    if (!binding) throw new TypeError('Bind every actual H3 reference image in its native input order.');
    return { ...binding, picture: `<Picture ${index + 1}>` };
  });
  // Only the already approved automatic cut can give one native picture both
  // jobs. Reference images also reach the text encoder; a guide on its own
  // does not. Bind that visible label to frame zero without guessing that two
  // different sources depict equivalent pixels or promoting a supplied receipt.
  const openingReferences = references.filter(reference => reference.role === 'location'
    && reference.entityId === shot.locationId && reference.sourceId === settings.guideSourceId);
  const openingSourceId = settings.guideSourceId || settings.sourceId;
  const openingArtifacts = (project.materials?.artifacts || []).filter(artifact => artifact.kind === 'opening'
    && artifact.shotId === shot.id && artifact.sourceId === openingSourceId);
  const approvedOpening = openingEvidence?.sourceId === openingSourceId && openingArtifacts.length === 1
    ? directorApprovedOpeningEvidence(project, shot, openingArtifacts[0]) : null;
  const currentOpening = approvedOpening && isDeepStrictEqual(approvedOpening, openingEvidence);
  const firstFrameReference = settings.recipeId === 'minimax-h3-ref2va' && shot.connection === 'cut'
    && openingReferences.length === 1 && currentOpening ? openingReferences[0] : null;
  // Only this proved automatic first/new-set contract can treat AI supplemental
  // performance as a proposal. Exact source/speech, camera membership and typed
  // physical consequences still own generation; raw proposals stay in receipts.
  // Unknown/edited sources, inherited starts and human directions keep their
  // complete existing rendering rather than guessing who authored an action.
  // A reviewed production plan already owns the concrete acting, camera and
  // physical progression. Render it deterministically, without a second writer
  // discarding that plan in favor of a new interpretation of the story.
  const sourceOwnsPerformance = !reviewedPlan && timed && currentOpening && directorOpeningPictureContext(project, shot)
    && directorGeneratedStorySourceCurrent(project) && !hasHumanDirections(project);
  const execution = sourceOwnsPerformance && executionProjection && directorShotExecutionProjectionCurrent(
    { project, shot, settings, referenceBindings, openingEvidence, environmentId }, executionProjection) ? executionProjection.projection : null;
  if (executionProjection && !execution) throw new TypeError('Use the current source-bound execution projection with its exact approved opening and native settings.');
  const audioEnabled = settings.generateAudio === true, noSpeech = directorNoSpeech(project), language = project.spokenLanguage === 'Korean' ? 'Korean' : 'English';
  const speakerIds = speakers(project);
  const speech = assigned => {
    const line = shot.dialogue?.[assigned.index] || assigned;
    if (line.text !== assigned.text || line.characterId !== assigned.characterId || (line.delivery || '') !== (assigned.delivery || ''))
      throw new TypeError('Keep the exact timed H3 dialogue, speaker and delivery.');
    if (!audioEnabled || noSpeech || !line.text) return '';
    const id = line.characterId || 'voiceover';
    if (!speakerIds.has(id)) speakerIds.set(id, `(S${speakerIds.size + 1})`);
    return `${line.characterId ? name(line.characterId) : 'The narrator'} ${speakerIds.get(id)} ${line.characterId ? 'says' : 'says in an off-screen voiceover'}${line.delivery ? ', ' + line.delivery : ''}: <d>[${language}] ${line.text}</d>`;
  };
  const actorState = (id, actor, hands = '') => {
    if (actor.presence === 'not-yet-entered' || actor.presence === 'exited') return `${name(id)} is not present in this physical scene.`;
    const parts = [supplementalText(actor.position) && `at ${actor.position}`, supplementalText(actor.facing) && `facing ${actor.facing}`, supplementalText(actor.pose) && `with the posture ${actor.pose}`,
      actor.travel && `with ${actor.travel === 'none' || actor.travel === 'stationary' ? 'no physical travel' : 'physical travel ' + actor.travel}`].filter(Boolean);
    return `${name(id)} ${actor.presence === 'offscreen' ? 'is outside the camera frame' : 'begins'}${parts.length ? ', ' + parts.join(', ') : ''}${hands ? '; ' + hands : ''}.`;
  };
  const propState = prop => !prop.exists ? `${name(prop.id)} is absent.`
    : `${name(prop.id)} ${supplementalText(prop.location) ? 'is at ' + prop.location : 'is present'}${prop.ownerId ? ', physically carried, held or worn by ' + name(prop.ownerId) : ''}${prop.visibility === 'offscreen' ? ', outside the camera frame' : prop.visibility === 'hidden' ? ', concealed from view' : ', visible in the scene'}.`;
  const openingActors = timeline?.opening.actors || Object.fromEntries((shot.continuity?.start.actors || []).map(actor => [actor.id, { presence: 'in-scene', ...actor }]));
  const openingProps = timeline?.opening.props || shot.continuity?.start.props || [];
  // The current approved source-grounded image proves this visible start only.
  // Latent future objects/custodians remain in the full physical ledger and QA
  // receipts, rather than becoming a second participant or object instruction.
  // Timed physical changes below still depict objects when this shot changes
  // them; strict, human-authored and inherited starts keep the full ledger.
  const segments = timeline?.segments || [];
  // A reviewed automatic Plan can retain objects reserved for later shots in
  // its physical ledger. Naming unchanged hidden/absent objects in this clip's
  // opening direction would ask the video model to depict that future inventory.
  // Keep actual visible props and every changed prop; preserve the full ledger
  // in receipts and all literal source directions, including authored ones.
  const depictedOpeningPropIds = sourceOwnsPerformance
    ? new Set(openingEvidence.propStates.map(prop => prop.id))
    : reviewedPlan && timed && !hasHumanDirections(project)
      ? new Set(openingProps.filter(prop => prop.exists && prop.visibility === 'visible'
        || segments.some(segment => Object.entries(segment.propChanges?.[prop.id] || {})
          .some(([key, value]) => !isDeepStrictEqual(value, prop[key])))).map(prop => prop.id)) : null;
  const rolePartition = timeline?.sourceRolePartition;
  const roleRows = rolePartition ? new Map(rolePartition.cues?.map(cue => [cue.index, cue])) : null;
  if (rolePartition && (rolePartition.version !== 1 || roleRows?.size !== timeline.sourceCues?.length
    || rolePartition.cues.length !== roleRows.size || !/^[a-f0-9]{64}$/.test(rolePartition.sourceDigest)))
    throw new TypeError('Keep the complete source-bound H3 cue role partition.');
  const cueParts = cue => {
    if (!roleRows) return [{ role: 'performed-event', startOffset: cue.startOffset, endOffset: cue.endOffset, text: cue.text }];
    const row = roleRows.get(cue.index);
    if (!row || row.startOffset !== cue.startOffset || row.endOffset !== cue.endOffset
      || !Array.isArray(row.parts) || !row.parts.length || row.parts.length > DIRECTOR_SOURCE_ROLE_MAX_PARTS)
      throw new TypeError('Keep every H3 cue role bound to its exact original source offsets.');
    let cursor = cue.startOffset;
    const parts = row.parts.map(part => {
      if (part.startOffset !== cursor || !Number.isSafeInteger(part.endOffset) || part.endOffset <= cursor
        || part.endOffset > cue.endOffset || !DIRECTOR_SOURCE_ROLES.includes(part.role))
        throw new TypeError('Keep each H3 source role partition complete and contiguous.');
      cursor = part.endOffset;
      return { role: part.role, startOffset: part.startOffset, endOffset: part.endOffset,
        text: cue.text.slice(part.startOffset - cue.startOffset, part.endOffset - cue.startOffset) };
    });
    if (cursor !== cue.endOffset) throw new TypeError('Keep the complete final H3 source role part.');
    return parts;
  };
  const observed = directorObservedOpeningProjection(openingActors, openingProps, openingEvidence);
  const framedOpening = timeline?.segments[0]?.camera.framedActorIds || shot.camera?.frameCast?.startIds
    || Object.keys(openingActors).filter(id => openingActors[id].presence === 'in-scene');
  const physicalFields = ['presence', 'position', 'facing', 'travel', 'pose'];
  const actorChanges = (actor, before) => physicalFields.filter(key => actor.endState[key] !== before?.[key]);
  const performance = (actor, before) => !sourceOwnsPerformance && supplementalText(actor.action)
    && !(isDeepStrictEqual(actor.endState, before) && nativeBaselineStateEcho(actor.action, before, new Set(physicalFields)))
    && !directorSourceCueCopyIndices(timeline, actor.action).length;
  // A complete fixed-set ledger can contain participants reserved for later
  // shots. Depict the current camera/performance/speech, not that whole registry.
  // A later reveal and genuine off-camera performance remain current members;
  // exact unchanged-state copies do not turn an inventory row into an event.
  const depictedActors = timed ? new Set(segments.flatMap(segment => segment.camera.framedActorIds)) : null;
  let priorMembershipActors = openingActors;
  for (const segment of segments) {
    for (const [id, actor] of Object.entries(segment.actors))
      if (performance(actor, priorMembershipActors[id]) || actorChanges(actor, priorMembershipActors[id]).length) depictedActors.add(id);
    if (audioEnabled && !noSpeech) for (const line of segment.dialogue || []) if (line.characterId && line.text) depictedActors.add(line.characterId);
    priorMembershipActors = Object.fromEntries(Object.entries(segment.actors).map(([id, actor]) => [id, actor.endState]));
  }
  // Model-facing direction follows playback order. The full authoring contract,
  // role classification and proof inventory remain in their saved receipts.
  // In particular, an established-condition role must not freeze a lighting,
  // weather or other change which the literal timed description actually makes.
  const body = ['[Shot 1]'];
  if (timed) body.push('The following timed description develops forward from the opening image through each action and its resulting state. Each time window follows the preceding one; camera direction follows the described events in playback order.');
  const firstFrameInstruction = firstFrameReference
    ? `For the target video, at 0.00 seconds into the target video, ${firstFrameReference.picture} (from [Shot 1]) is fully referenced.` : '';
  if (guideAuthority === 'previous-displayed-endpoint-guide') body.push('The clip begins from the supplied preceding displayed endpoint, preserving its actual pose, placement and composition.');
  else if (firstFrameReference) body.push(`The scene begins in the exact approved opening composition and physical starting instant shown in ${firstFrameReference.picture}, including its current lighting and weather.`);
  else if (settings.guideSourceId || settings.sourceId) body.push('The supplied first-frame image establishes the opening composition and physical starting instant. It also establishes the current lighting and weather.');
  // Upstream admission owns v3 hash/currentness and independent intent approval.
  // Use only exact visible actor/prop items bound to matched current rows.
  // Scene captions can mix direct pixels and extra interpretations; source
  // conditions and the supplied actual frame own the rendered environment.
  // Complete scene observations, uncertainty and limits stay in QA receipts.
  if (observed) {
    const inventory = openingEvidence.independentCandidateInventory?.items || [];
    const keys = [...openingEvidence.actorStates.filter(row => !depictedActors || depictedActors.has(row.id)).map(row => row.id),
      ...openingEvidence.propStates.map(row => row.id)];
    const indices = new Set(keys.flatMap(key => openingEvidence.evidenceBindings?.[key]?.inventoryItemIndices || []));
    const actorIndices = new Set(Object.keys(observed.initialFrame.actorEvidence)
      .flatMap(id => openingEvidence.evidenceBindings?.[id]?.inventoryItemIndices || []));
    for (const [index, item] of inventory.entries()) if (indices.has(index) && item.visibility === 'visible'
      && !actorIndices.has(index)
      && item.category !== 'scene-setting' && item.category !== 'image-appearance')
      body.push(`The opening image shows ${item.kind}${item.region ? ' in ' + item.region : ''}: ${item.facts}`);
  }
  // The earlier compiled still predates this clip's accepted camera framing.
  // Execution keeps that complete source interpretation in its saved receipt.
  // This native opening instead uses the actual approved image rows/inventory
  // and the current source/camera, without replaying an older proposed figure.
  if (!timeline && !shot.continuity && shot.startState) body.push(shot.startState);
  const offCamera = [];
  for (const [id, actor] of Object.entries(observed?.initialFrame.actors || openingActors)) {
    if (depictedActors && !depictedActors.has(id)) continue;
    const description = observed?.initialFrame.actorEvidence[id]
      ? period(`${name(id)} in the opening image: ${observed.initialFrame.actorEvidence[id]}`)
      : actorState(id, actor.presence === 'in-scene' && !framedOpening.includes(id) ? { ...actor, presence: 'offscreen' } : actor);
    if (execution && observed?.initialFrame.actorEvidence[id] || framedOpening.includes(id) && actor.presence === 'in-scene') body.push(description);
    else offCamera.push(description);
  }
  for (const prop of openingProps) {
    if (depictedOpeningPropIds && !depictedOpeningPropIds.has(prop.id)) continue;
    body.push(observed?.initialFrame.props[prop.id] ? period(observed.initialFrame.props[prop.id]) : propState(prop));
  }
  if (!execution && !framedOpening.length) body.push('The opening picture establishes the setting without an on-screen participant.');
  if (!execution && group?.layout) body.push(period(group.layout));
  if (!execution && group?.axis) body.push(`The physical scene axis is ${group.axis}; filming stays on ${shot.continuity.cameraSide || group.cameraSide}.`);
  // Render the accepted cue/speech sequence at its assigned times. When those
  // exact cue slices already preserve the complete action, do not repeat it as
  // an untimed instruction that could compete with the directed chronology.
  // Supplemental authored action remains complete when it is not that source.
  const orderedEvents = segment => segment.sourceSequence || [
    ...(segment.sourceCues || []).map(cue => ({ kind: 'cue', index: cue.index })),
    ...(segment.dialogue || []).map(line => ({ kind: 'dialogue', index: line.index })),
  ];
  const sourceCue = (segment, index) => {
    const cue = segment.sourceCues?.find(item => item.index === index);
    if (!cue || !timeline.sourceCues?.some(item => item.index === index && item.text === cue.text
      && item.startOffset === cue.startOffset && item.endOffset === cue.endOffset))
      throw new TypeError('Keep every allocated H3 narrative event in its exact source sequence.');
    return cue;
  };
  const timedNarrative = segments.flatMap(segment => orderedEvents(segment).filter(item => item.kind === 'cue')
    .map(item => sourceCue(segment, item.index).text)).join('');
  if (!execution && shot.action && (!segments.length || timedNarrative.trim() !== shot.action.trim()))
    body.push('This one shot depicts the following complete narrative:\n' + shot.action);
  if (!execution && offCamera.length) body.push('Physical state outside the opening camera view:\n' + offCamera.join('\n'));
  // A proved automatic source-owned performance already carries its complete
  // literal action and typed camera choices. The optional camera caption is a
  // diagnostic proposal, not another screenplay: replaying it can repeat,
  // contradict or end halfway through the same event. Keep it in the immutable
  // timeline receipt, but project only the typed camera for this native path.
  // Human directions and unknown/edited source ownership keep the full caption.
  const nativeCamera = camera => {
    if (!sourceOwnsPerformance) return camera;
    const { direction, ...typed } = camera;
    return typed;
  };
  const cameras = segments.length ? contiguousRuns(segments, segment => nativeCamera(segment.camera))
    : [{ start: 0, end: shot.duration, value: shot.camera || { shotSize: 'medium', angle: 'eye-level', movement: 'static' } }];
  const cameraInstruction = camera => {
    return period(`the camera ${cameraMotion[camera.movement] || 'holds the specified view'} in a ${camera.shotSize || 'medium'} shot ${cameraAngle[camera.angle] || 'at eye level'}${camera.focusEntityId ? ', focused on ' + name(camera.focusEntityId) : ''}${camera.framedActorIds ? ', framing ' + (camera.framedActorIds.map(name).join(', ') || 'the setting without visible participants') : ''}${supplementalText(camera.direction) ? '. ' + camera.direction : ''}`);
  };
  const cameraText = run => `${range(run.start, run.end)}, ${cameraInstruction(run.value)}`;
  const observedFields = new Map(Object.keys(openingActors).map(id => [id, new Set(observed?.frameFields[id] || [])]));
  let previousActors = clone(openingActors), previousProps = new Map(openingProps.map(prop => [prop.id, clone(prop)]));
  for (const segment of segments) {
    if (execution) {
      // Source literals, old allocations and staging remain immutable in the
      // receipt. The prepared execution translates their meaning into visible
      // progression from the actual image, without replaying competing prose.
      for (const item of orderedEvents(segment)) if (item.kind === 'cue') cueParts(sourceCue(segment, item.index));
      const instructions = [execution.windows[segment.index].visualDirection];
      for (const line of segment.dialogue || []) { const text = speech(line); if (text) instructions.push(text); }
      if (audioEnabled && supplementalText(segment.sound?.effects)) instructions.push(period(supplementalText(segment.sound.effects)));
      body.push(`${range(segment.startSeconds, segment.endSeconds)}, ${period(joinInstructions(instructions))}`);
      continue;
    }
    const camera = cameras.find(run => run.start === segment.startSeconds);
    const instructions = [];
    // One time window gets one directing paragraph, not a camera-only window
    // followed by a second window with the same timestamp. A longer unchanged
    // camera run remains one instruction spanning its actual allocated range.
    // Segment boundaries themselves never invent cuts or fresh opening poses.
    if (camera?.end === segment.endSeconds) instructions.push(cameraInstruction(camera.value));
    else if (camera) body.push(cameraText(camera));
    const sourceParts = [];
    const flushSource = () => {
      // Generated semantic role labels remain diagnostics. Every literal cue
      // belongs to its allocated window; offsets own word/whitespace boundaries
      // even when a role boundary divides a word, punctuation or Unicode pair.
      instructions.push(...contiguousSourceRuns(sourceParts).map(part => part.text));
      sourceParts.length = 0;
    };
    for (const item of orderedEvents(segment)) {
      if (item.kind === 'cue') sourceParts.push(...cueParts(sourceCue(segment, item.index)));
      else {
        // An intervening spoken line owns its written position in the sequence.
        flushSource();
        const line = segment.dialogue.find(value => value.index === item.index);
        if (!line) throw new TypeError('Keep every allocated H3 speech event in its exact sequence.');
        const text = speech(line); if (text) instructions.push(text);
      }
    }
    flushSource();
    if (!sourceOwnsPerformance && supplementalText(segment.sceneActivity)) instructions.push(period(segment.sceneActivity));
    for (const [id, actor] of Object.entries(segment.actors)) {
      if (depictedActors && !depictedActors.has(id)) continue;
      const changes = actorChanges(actor, previousActors[id]);
      const outside = !segment.camera.framedActorIds.includes(id) ? 'Outside the camera frame, ' : '';
      const stateEcho = observed && isDeepStrictEqual(actor.endState, previousActors[id])
        && nativeBaselineStateEcho(actor.action, previousActors[id], observedFields.get(id));
      if (performance(actor, previousActors[id]) && !stateEcho) instructions.push(period(`${outside}${name(id)}: ${actor.action}`));
      for (const key of changes) observedFields.get(id)?.delete(key);
      if (changes.length) {
        const state = actor.endState;
        const descriptions = { presence: state.presence === 'in-scene' ? 'is physically in the scene' : state.presence === 'offscreen' ? 'is outside the camera frame' : 'is no longer present in the scene',
          position: supplementalText(state.position) && `reaches ${state.position}`, facing: supplementalText(state.facing) && `faces ${state.facing}`, travel: state.travel === 'none' || state.travel === 'stationary' ? 'remains in place' : supplementalText(state.travel) && `moves ${state.travel}`, pose: supplementalText(state.pose) && `takes the posture ${state.pose}` };
        const resulting = (state.presence === 'not-yet-entered' || state.presence === 'exited' ? ['presence'] : changes)
          .map(key => descriptions[key]).filter(Boolean);
        if (resulting.length) instructions.push(`${outside}${name(id)} ${resulting.join(' and ')} by ${time(segment.endSeconds)} seconds.`);
      }
    }
    for (const [id, change] of Object.entries(segment.propChanges || {})) {
      const before = previousProps.get(id) || {}, after = { ...before, ...change }, changed = Object.keys(change).filter(key => change[key] !== before[key]);
      if (changed.length) {
        const descriptions = { exists: after.exists ? 'is now present' : 'is now absent', location: supplementalText(after.location) && `is now at ${after.location}`,
          // An empty physical holder says nothing about support, riding,
          // proximity or contact. Those relations remain in the exact location
          // and directed action instead of being replaced by an invented one.
          ownerId: after.ownerId ? `is now physically carried, held or worn by ${name(after.ownerId)}` : 'is now unheld',
          visibility: after.visibility === 'visible' ? 'is now visible' : after.visibility === 'hidden' ? 'is now concealed' : 'is now outside the camera frame' };
        const resulting = after.exists ? changed.map(key => descriptions[key]).filter(Boolean) : ['is now absent'];
        if (resulting.length) instructions.push(`${name(id)} ${resulting.join(' and ')}.`);
      }
      previousProps.set(id, after);
    }
    if (audioEnabled && supplementalText(segment.sound?.effects)) instructions.push(period(supplementalText(segment.sound.effects)));
    body.push(`${range(segment.startSeconds, segment.endSeconds)}, ${period(instructions.length ? joinInstructions(instructions) : 'the established physical placement and support relationships continue')}`);
    const endingCamera = cameras.find(run => run.end === segment.endSeconds && run.value.endPicture === 'black');
    if (endingCamera) body.push(`At ${time(endingCamera.end)} seconds, the picture ends on black.`);
    previousActors = Object.fromEntries(Object.entries(segment.actors).map(([id, actor]) => [id, clone(actor.endState)]));
  }
  if (execution) body.push(`By ${time(shot.duration)} seconds, ${period(execution.terminalResult)}`);
  if (!timed) {
    body.push(cameraText(cameras[0]));
    const before = shot.continuity?.start, after = shot.continuity?.end;
    if (after && !isDeepStrictEqual(before, after)) {
      body.push(`By ${time(shot.duration)} seconds, the resulting physical state is:`);
      for (const actor of after.actors || []) body.push(actorState(actor.id, { presence: 'in-scene', ...actor }));
      for (const prop of after.props || []) body.push(propState(prop));
    } else if (!after && shot.endState) body.push('The shot reaches this resulting state: ' + shot.endState);
    for (const [index, line] of (shot.dialogue || []).entries()) { const text = speech({ index, ...line }); if (text) body.push(text); }
    if (audioEnabled && supplementalText(shot.sound?.effects)) body.push(supplementalText(shot.sound.effects));
  }
  if (shot.continuity?.transitionReason) body.push('The intentional transition follows: ' + shot.continuity.transitionReason);
  if (finalOutcome) body.push('The complete film outcome (context for this closing shot): ' + finalOutcome);
  if (noSpeech) body.push('This film has no dialogue, narration or other spoken words.');
  else if (audioEnabled && !segments.some(segment => segment.dialogue?.length) && !shot.dialogue?.length) body.push('This shot uses ambience, effects and instrumental music without dialogue or narration.');
  const soundRuns = key => segments.length ? contiguousRuns(segments, segment => supplementalText(segment.sound?.[key])).filter(run => run.value)
    : supplementalText(shot.sound?.[key]) ? [{ start: 0, end: shot.duration, value: supplementalText(shot.sound[key]) }] : [];
  const sounds = runs => runs.map(run => `${range(run.start, run.end)}, ${period(run.value)}`).join(' ');
  const soundscape = audioEnabled ? sounds(soundRuns('ambience')) || 'No additional ambient layer is specified.' : 'Audio generation is disabled.';
  const music = audioEnabled ? sounds(soundRuns('music')) || 'N/A' : 'N/A';
  if (!references.length) return `integrated_multimodal_description:\n${body.join('\n')}\n\noverall_soundscape:\n${soundscape}\n\nnon_diegetic_music:\n${music}`;
  const referenceName = reference => reference.entityId ? name(reference.entityId) : reference.label || 'the established subject';
  const definitions = references.map(reference => `${reference.picture} ${reference.role === 'character' ? `defines the canonical identity and wardrobe of ${referenceName(reference)}`
    : reference.role === 'location' ? `defines the physical setting ${referenceName(reference)} through its fixed geography and landmark relationships; the current source and supplied first frame establish the current scene conditions`
      : `provides ${reference.label || 'the selected visual reference'}`}${reference === firstFrameReference ? `; this same picture is the exact approved first frame of [Shot 1] at 0.00 seconds` : ''}.`);
  const firstFrameRole = firstFrameReference ? ` and this same ${firstFrameReference.picture} is anchored as the opening composition at 0.00 seconds`
    : settings.guideSourceId ? ' and the separately supplied first-frame composition' : '';
  return `${firstFrameInstruction ? firstFrameInstruction + '\n\n' : ''}subject_definitions:\n${definitions.join('\n')}\n\nsummary:\n[reference generation${settings.guideSourceId ? ' + keyframe completion' : ''}] One ${time(shot.duration)}-second clip uses these ordered reference images${firstFrameRole}.\n\nretention_analysis:\n${references.map(reference => `${reference.picture}: fully_preserved - its defined ${reference.role === 'character' ? 'identity and wardrobe' : reference.role === 'location' ? 'physical setting' : 'visual reference'}${reference === firstFrameReference ? ' and exact opening composition at 0.00 seconds' : ''} role is retained.`).join('\n')}\n\ndetailed_description:\n${body.join('\n')}\n\noverall_soundscape:\n${soundscape}\n\nnon_diegetic_music:\n${music}`;
}
