import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { directorNarrativeSourceContract } from './director-narrative-source.mjs';
import { directorProductionSourceText } from './director-production-source.mjs';
import { directorShotTimelinePrompt, directorSourceCueCopyIndices, directorObservedOpeningProjection, directorShotTimelineBoundaries } from './director-shot-timeline.mjs';

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const digest = value => createHash('sha256').update(String(value)).digest('hex');
const canonical = value => Array.isArray(value) ? value.map(canonical) : object(value)
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const timelineHash = value => digest(JSON.stringify(canonical(value)));

// The timeline owns directing only while the complete shot it was compiled
// with remains unchanged. The saved source receipt is never refreshed on edit.
function timelineShotFacts(shot) {
  const continuity = shot.continuity && Object.fromEntries(['groupId', 'start', 'end', 'cameraSide', 'transitionReason']
    .filter(key => shot.continuity[key] !== undefined).map(key => [key, shot.continuity[key]]));
  return { ...Object.fromEntries(['beatId', 'duration', 'characterIds', 'locationId', 'connection', 'action', 'dialogue', 'sound', 'camera']
    .filter(key => shot[key] !== undefined).map(key => [key, shot[key]])), continuity };
}
function timelineContinuityMatches(shot) {
  try {
    const boundary = directorShotTimelineBoundaries(shot.timeline);
    return isDeepStrictEqual(boundary.start, shot.continuity?.start) && isDeepStrictEqual(boundary.end, shot.continuity?.end);
  } catch { return false; }
}
export function directorTimelineProvenance(shot, { authorityDigest = '' } = {}) {
  if (!object(shot?.timeline) || shot.timeline.version !== 1 || !Array.isArray(shot.timeline.segments)
    || shot.timeline.duration !== shot.duration || authorityDigest && !/^[a-f0-9]{64}$/.test(authorityDigest)
    || !timelineContinuityMatches(shot))
    throw new TypeError('Bind a normalized time-ranged direction to its complete current shot and exact compiled START/END.');
  return { version: 1, source: 'timed-ai', timelineDigest: timelineHash(shot.timeline),
    contractDigest: timelineHash(timelineShotFacts(shot)), authorityDigest };
}
export function directorTimelineCurrent(shot, { authorityDigest } = {}) {
  const receipt = shot?.timelineProvenance;
  return Boolean(object(shot?.timeline) && shot.timeline.version === 1 && Array.isArray(shot.timeline.segments)
    && shot.timeline.duration === shot.duration && receipt?.version === 1 && receipt.source === 'timed-ai'
    && receipt.timelineDigest === timelineHash(shot.timeline) && receipt.contractDigest === timelineHash(timelineShotFacts(shot))
    && timelineContinuityMatches(shot)
    && (authorityDigest === undefined || receipt.authorityDigest === authorityDigest));
}
// A complete admitted ledger may render beyond the short authoring summaries.
// Keep these derived-only limits bounded and within native video's prompt cap;
// callers must verify the rendered state or compiler receipt before using them.
export const DIRECTOR_DERIVED_TEXT_LIMITS = Object.freeze({ state: 12000, prompt: 16000 });
export const directorCameraChoices = {
  shotSize: ['wide', 'medium', 'close-up', 'extreme-close-up'],
  angle: ['eye-level', 'low-angle', 'high-angle', 'overhead', 'over-shoulder'],
  movement: ['static', 'slow-push-in', 'slow-pull-out', 'pan-left', 'pan-right', 'tracking', 'tilt-up', 'tilt-down', 'orbit']
};
export function directorCameraSchema(story) {
  const properties = Object.fromEntries(Object.entries(directorCameraChoices).map(([key, values]) => [key, { type: 'string', enum: values }]));
  const actorIds = (story?.characters || []).map(item => item.id);
  properties.focusEntityId = { type: 'string', enum: ['', ...actorIds, ...(story?.locations || []).map(item => item.id)] };
  const required = Object.keys(properties);
  const ids = () => ({ type: 'array', maxItems: actorIds.length, uniqueItems: true,
    items: { type: 'string', ...(actorIds.length ? { enum: actorIds } : {}) } });
  properties.frameCast = { type: 'object', additionalProperties: false, properties: { startIds: ids(), endIds: ids() }, required: ['startIds', 'endIds'] };
  return { type: 'object', additionalProperties: false, properties, required };
}
export function directorCameraVisibleActorIds(shot, boundary = 'start') {
  if (!['start', 'end'].includes(boundary)) throw new TypeError('Choose a start or end camera boundary.');
  const sceneIds = shot?.continuity?.[boundary]?.actors?.map(actor => actor.id) || shot?.characterIds || [];
  const frameCast = shot?.camera?.frameCast;
  if (frameCast === undefined) return [...sceneIds];
  if (!object(frameCast) || Object.keys(frameCast).some(key => !['startIds', 'endIds'].includes(key))) throw new TypeError('Keep only the explicit startIds and endIds camera-visible cast.');
  const ids = frameCast[boundary + 'Ids'];
  if (!Array.isArray(ids) || new Set(ids).size !== ids.length || ids.some(id => typeof id !== 'string' || !sceneIds.includes(id))) {
    throw new TypeError('Each camera-visible identity must be a distinct actor present in that physical scene boundary.');
  }
  return [...ids];
}
// Inspection consumes the same timed direction as production. The receipt
// proves only its source binding; approval still needs actual sampled pixels.
export function directorTimedDirectionReview(shot) {
  if (!directorTimelineCurrent(shot)) return undefined;
  return { version: 1, duration: shot.timeline.duration,
    segments: structuredClone(shot.timeline.segments).map(segment => ({
      startSeconds: segment.startSeconds, endSeconds: segment.endSeconds,
      ...(segment.sourceCues ? { sourceCues: segment.sourceCues } : {}),
      ...(segment.sourceSequence ? { sourceSequence: segment.sourceSequence } : {}),
      ...(Object.hasOwn(segment, 'sceneActivity') ? { sceneActivity: segment.sceneActivity } : {}),
      actors: Object.fromEntries(Object.entries(segment.actors).map(([id, actor]) => {
        const sourceCueCopyIndices = directorSourceCueCopyIndices(shot.timeline, actor.action);
        return [id, { ...actor, ...(sourceCueCopyIndices.length ? { sourceCueCopyIndices } : {}) }];
      })), propChanges: segment.propChanges,
      camera: segment.camera, sound: segment.sound, dialogue: segment.dialogue,
    })) };
}
// Called only after the timeline's native output or stored receipt is verified.
// Whole-shot cast also includes a participant who enters and leaves between
// the two physical boundaries.
export function directorTimedParticipantIds(timeline) {
  const states = [timeline?.opening?.actors, ...(timeline?.segments || []).map(segment =>
    Object.fromEntries(Object.entries(segment.actors || {}).map(([id, actor]) => [id, actor.endState])))];
  return [...new Set(states.flatMap(state => Object.entries(state || {})
    .filter(([, actor]) => ['in-scene', 'offscreen'].includes(actor?.presence)).map(([id]) => id)))];
}
export function normalizeDirectorCamera(value, shot, story) {
  if (value === undefined) return { shotSize: 'medium', angle: 'eye-level', movement: 'static', focusEntityId: '' };
  if (!object(value) || Object.keys(value).some(key => ![...Object.keys(directorCameraChoices), 'focusEntityId', 'frameCast'].includes(key))) throw new TypeError('Use only the supported camera composition fields.');
  for (const [key, choices] of Object.entries(directorCameraChoices)) if (!choices.includes(value[key])) throw new TypeError(`Choose a supported camera ${key}.`);
  const scoped = new Set(['', ...(shot.characterIds || []), ...(shot.locationId ? [shot.locationId] : [])]);
  if (typeof value.focusEntityId !== 'string' || !scoped.has(value.focusEntityId) || value.focusEntityId && story && ![...(story.characters || []), ...(story.locations || [])].some(item => item.id === value.focusEntityId)) throw new TypeError('Focus the camera only on a visible character or the current location.');
  if (value.frameCast !== undefined) {
    const known = (story?.characters || []).map(actor => actor.id);
    if (!object(value.frameCast) || Object.keys(value.frameCast).length !== 2 || Object.keys(value.frameCast).some(key => !['startIds', 'endIds'].includes(key))
      || ['startIds', 'endIds'].some(key => !Array.isArray(value.frameCast[key]) || new Set(value.frameCast[key]).size !== value.frameCast[key].length
        || value.frameCast[key].some(id => typeof id !== 'string' || !known.includes(id)))) throw new TypeError('Assign complete camera-visible start/end subsets using distinct known story actor IDs.');
    if (shot.continuity) for (const boundary of ['start', 'end']) directorCameraVisibleActorIds({ ...shot, camera: value }, boundary);
  }
  return structuredClone(value);
}
// Only explicit no-speech instructions become this policy. Audio generation
// remains available for ambience, effects and music; a quiet scene alone does
// not imply that the complete film may never contain speech.
export function directorNoSpeech(project = {}) {
  const text = [project.idea, project.script].filter(value => typeof value === 'string').join('\n');
  const prohibitions = [
    /\b(?:no|without)\s+(?:talking|speaking|dialogue|speech|spoken\s+(?:words|dialogue)|voice[ -]?over|narration)\b(?!\s+(?:until|while|before|during|in\s+(?:the\s+)?(?:opening|first\s+shot|this\s+shot)))|\b(?:do not|don't)\s+(?:add|include)\s+(?:dialogue|speech|spoken\s+words|voice[ -]?over|narration)\b|\bsilent\s+film\b/giu,
    /무대사|(?:대사|대화|내레이션|나레이션|말소리|음성)(?:은|는|이|가|을|를)?\s*(?:없(?:는|이|다|음)|금지|넣지\s*(?:마|않)|사용하지\s*(?:마|않))|말(?:을\s*)?하지\s*(?:않|마)|말(?:은|이|을)?\s*없이/gu,
  ];
  return prohibitions.some(pattern => [...text.matchAll(pattern)].some(match => {
    const prefix = text.slice(0, match.index).split(/[.!?\n]/u).at(-1);
    // A preceding shot/scene clause owns only its local silence, even if the
    // same sentence later contains dialogue. An explicit whole-film clause
    // after that scope restores a global policy.
    const scopes = /\b(?:in|during|at|for)\s+(?:the\s+)?(?:opening|(?:first|this|current|last|final|next|\d+)(?:\s+\w+){0,2}\s+(?:shot|scene))\b|\b(?:opening(?:\s+(?:shot|scene))?|(?:first|this|current|last|final|next|\d+)\s+(?:shot|scene))\s*(?:(?:has|is)\b|:)|(?:첫(?:\s*번째)?|이번|이|해당|마지막|다음|\d+\s*번째)\s*(?:장면|샷|씬)|(?:도입부|오프닝)(?:에서|에는|은|에선)?/giu;
    const local = [...prefix.matchAll(scopes)].at(-1);
    return !local || /\b(?:whole|entire|complete)\s+(?:film|movie|story)|영화\s*전체|전체\s*(?:영화|영상)|전편/iu.test(prefix.slice(local.index + local[0].length));
  }));
}
function shotSpeechDirection(shot, { noSpeech, audioEnabled, spokenLanguage }) {
  if (noSpeech) return 'No dialogue, spoken words, narration or voice-over. Ambience, sound effects and instrumental music are allowed.';
  if (!audioEnabled) return '';
  const lines = [...(shot.dialogue || []), ...(directorTimelineCurrent(shot)
    ? shot.timeline.segments.flatMap(segment => segment.dialogue || []) : [])];
  if (!lines.some(line => typeof line.text === 'string' && line.text.trim())) {
    return 'This shot has no dialogue or narration. Audio: ambience, sound effects and instrumental music only; no spoken words or vocals.';
  }
  const language = spokenLanguage === 'Korean' ? 'Korean' : 'English';
  return `Spoken-language preference: ${language}. Perform only the supplied dialogue and narration, preserving every exact word; do not translate or add lines.`;
}
export function directorStructuredShotPrompt(shot, story, { style = '', noSpeech = false, finalOutcome = '', audioEnabled = true, spokenLanguage = 'English' } = {}) {
  const lines = [];
  const timed = directorTimelineCurrent(shot);
  const closingRange = story?.storyboard?.sourceRanges?.at(-1);
  const scriptedClosing = Boolean(finalOutcome && story?.pipeline === 'narrative-first-v1'
    && closingRange?.eventId === shot.beatId && closingRange.endOffset === directorProductionSourceText(story)?.length
    && directorNarrativeSourceContract({ story, language: 'English' }, closingRange).actionText === shot.action);
  // A closing summary describes the screenplay's outcome; it is not another
  // event to perform after the script has already faded to black.
  if (scriptedClosing) lines.push('Story ending summary (context for the scripted closing): ' + finalOutcome);
  const cast = (story?.characters || []).filter(item => shot.characterIds?.includes(item.id));
  const location = (story?.locations || []).find(item => item.id === shot.locationId);
  const continuity = directorContinuityMotionText(shot, story);
  // Lead native generation with what this shot actually depicts. Identity and
  // physical staging remain complete support for that action, not a preamble.
  if ((!timed || shot.timeline.sourceCues === undefined) && shot.action?.trim()) lines.push('Only main action: ' + shot.action.trim());
  if (timed) lines.push('Time-ranged shot direction:\n' + directorShotTimelinePrompt(shot.timeline,
    { characters: story?.characters || [], dialogue: shot.dialogue || [], noSpeech, audioEnabled }));
  const camera = shot.camera || normalizeDirectorCamera(undefined, shot, story);
  const focused = [...cast, ...(location ? [location] : [])].find(item => item.id === camera.focusEntityId);
  if (!timed) lines.push(`Camera: ${camera.shotSize}, ${camera.angle}, ${camera.movement}${focused ? ', framed on identity ' + focused.id : ''}.`);
  // Approved appearance/place/style prose may be Korean. The shared generated
  // film materials carry those visual constraints; never copy untranslated
  // bible/image-prompt prose or a neutral portrait pose into motion directions.
  if (cast.length) lines.push((shot.camera?.frameCast ? 'Scene character identities: ' : 'Visible character identities: ') + cast.map(item => item.id).join(', ') + '. Use their shared film references.');
  if (shot.camera?.frameCast) {
    lines.push('Camera-visible identities at opening: ' + (directorCameraVisibleActorIds(shot, 'start').join(', ') || 'none')
      + '. Camera-visible identities at ending: ' + (directorCameraVisibleActorIds(shot, 'end').join(', ') || 'none') + '.');
    lines.push('Participants outside the camera frame keep their stated physical state. Camera movement changes the view; the current action determines actor locations, facing and physical changes.');
  }
  if (location) lines.push('Current location identity: ' + location.id + '. Use its shared film reference.');
  if (continuity) lines.push(continuity);
  else for (const [label, key] of [['Opening state', 'startState'], ['Ending state', 'endState']]) if (shot[key]?.trim()) lines.push(`${label}: ${shot[key].trim()}`);
  if (finalOutcome && !scriptedClosing && !lines.some(line => line.includes(finalOutcome))) lines.push('Final outcome: ' + finalOutcome);
  lines.push('Carry out this current action once, progressing from its opening state to its stated result within this shot.');
  const speechDirection = shotSpeechDirection(shot, { noSpeech, audioEnabled, spokenLanguage });
  if (speechDirection) lines.push(speechDirection);
  if (audioEnabled && !timed) {
    if (!noSpeech) for (const line of shot.dialogue || []) {
      const speaker = cast.find(item => item.id === line.characterId);
      const name = speaker ? /^[\x20-\x7e]+$/.test(speaker.name || '') ? speaker.name : speaker.id : 'Narration';
      if (line.text) lines.push(`${name} says exactly ${JSON.stringify(line.text)}${line.delivery ? ', ' + line.delivery : ''}.`);
    }
    for (const [label, key] of [['Ambient sound', 'ambience'], ['Sound effects', 'effects'], ['Music direction', 'music']]) if (shot.sound?.[key]) lines.push(`${label}: ${shot.sound[key]}`);
  }
  return lines.join('\n');
}
// The saved prompt above is the complete planning/inspection contract. Native
// generation receives the same source action and facts as a direct visual cue,
// rather than the contract's repeated registry and interpretation instructions.
export const DIRECTOR_NATIVE_PROMPT_VERSION = 7;
export function directorNativeShotPrompt(shot, story, { noSpeech = false, finalOutcome = '', audioEnabled = true, spokenLanguage = 'English', openingEvidence = null, compiledOpeningStill = null } = {}) {
  const lines = [];
  const timed = directorTimelineCurrent(shot);
  if (timed) lines.push(directorShotTimelinePrompt(shot.timeline,
    { sourceAction: shot.action || '', characters: story?.characters || [], dialogue: shot.dialogue || [], noSpeech, audioEnabled, openingEvidence, compiledOpeningStill }));
  else if (shot.action) lines.push('Action:\n' + shot.action);
  const camera = shot.camera || normalizeDirectorCamera(undefined, shot, story);
  if (!timed) lines.push(`Camera: ${camera.shotSize}, ${camera.angle}, ${camera.movement}${camera.focusEntityId ? ', focus ' + camera.focusEntityId : ''}.`);
  if (!timed && camera.frameCast) {
    const start = directorCameraVisibleActorIds(shot, 'start'), end = directorCameraVisibleActorIds(shot, 'end');
    lines.push(isDeepStrictEqual(start, end) ? `In frame at opening and ending: ${start.join(', ') || 'empty scene'}.`
      : `In frame: opening ${start.join(', ') || 'empty scene'}; ending ${end.join(', ') || 'empty scene'}.`);
  }
  const group = directorContinuityStateCurrent(shot) && directorContinuityGroup(story, shot);
  if (group) {
    lines.push(`Setting ${shot.locationId || group.id}: ${group.layout}`);
    lines.push(`Scene axis: ${group.axis} Camera side: ${shot.continuity.cameraSide || group.cameraSide}`);
    const actorFacts = actor => `position ${actor.position}; facing ${actor.facing}; movement ${actor.travel}; pose ${actor.pose}`;
    const observed = directorObservedOpeningProjection(Object.fromEntries(shot.continuity.start.actors.map(actor => [actor.id, actor])), shot.continuity.start.props, openingEvidence);
    const propFacts = (prop, changingCustody) => `${prop.exists ? 'present' : 'absent'} at ${prop.location}${prop.ownerId
      ? '; held/carried/worn by ' + prop.ownerId : changingCustody && prop.exists ? '; resting freely' : ''}; ${prop.visibility}`;
    for (const kind of timed ? [] : ['actors', 'props']) {
      const before = new Map(shot.continuity.start[kind].map(row => [row.id, row]));
      const after = new Map(shot.continuity.end[kind].map(row => [row.id, row]));
      for (const id of new Set([...before.keys(), ...after.keys()])) {
        const first = before.get(id), last = after.get(id), same = isDeepStrictEqual(first, last);
        const prop = kind === 'props' && group.props.find(item => item.id === id);
        const label = kind === 'actors' ? `Actor ${id}` : `Object ${id}${prop ? ' (' + prop.description + ')' : ''}`;
        const facts = kind === 'actors' ? actorFacts : row => propFacts(row, first?.ownerId !== last?.ownerId);
        const firstObserved = kind === 'actors' && observed?.initialFrame.actorEvidence[id];
        const observedProp = kind === 'props' && observed?.initialFrame.props[id];
        const openingFacts = observedProp || firstObserved || (first ? facts(first) : 'outside this physical scene');
        if (firstObserved || observedProp) {
          lines.push(`${label} in the first frame: ${openingFacts}.`);
          if (same) lines.push(`${label} keeps its opening physical placement and support/contact relationship as the camera view changes.`);
          else if (!first || !last) lines.push(`${label} by ending: ${last ? facts(last) : 'outside this physical scene'}.`);
          else {
            const changed = (kind === 'actors' ? ['position', 'facing', 'travel', 'pose'] : ['exists', 'location', 'ownerId', 'visibility']).filter(key => first[key] !== last[key]);
            lines.push(`${label} changes by ending: ${changed.map(key => `${key}=${last[key]}`).join('; ')}.`);
          }
        } else lines.push(same ? `${label} at opening and ending: ${openingFacts}.`
          : `${label}: before ${openingFacts}; after ${last ? facts(last) : 'outside this physical scene'}.`);
      }
    }
    if (timed) for (const prop of group.props || []) lines.push(`Object ${prop.id}: ${prop.description}.`);
    if (shot.continuity.transitionReason) lines.push('Transition: ' + shot.continuity.transitionReason);
  } else {
    for (const [label, key] of [['Opening', 'startState'], ['Result', 'endState']]) if (shot[key]) lines.push(`${label}: ${shot[key]}`);
  }
  const closingRange = story?.storyboard?.sourceRanges?.at(-1);
  const scriptedClosing = Boolean(finalOutcome && story?.pipeline === 'narrative-first-v1'
    && closingRange?.eventId === shot.beatId && closingRange.endOffset === directorProductionSourceText(story)?.length
    && directorNarrativeSourceContract({ story, language: 'English' }, closingRange).actionText === shot.action);
  if (finalOutcome && !scriptedClosing) lines.push('Final result: ' + finalOutcome);
  const speechDirection = shotSpeechDirection(shot, { noSpeech, audioEnabled, spokenLanguage });
  if (speechDirection) lines.push(speechDirection);
  if (audioEnabled && !timed) {
    if (!noSpeech) for (const line of shot.dialogue || []) {
      const actor = story?.characters?.find(item => item.id === line.characterId);
      const name = actor ? /^[\x20-\x7e]+$/.test(actor.name || '') ? actor.name : actor.id : 'Narration';
      if (line.text) lines.push(`${name} says exactly ${JSON.stringify(line.text)}${line.delivery ? ', ' + line.delivery : ''}.`);
    }
    for (const [label, key] of [['Ambient sound', 'ambience'], ['Sound effects', 'effects'], ['Music direction', 'music']]) {
      const sound = shot.sound?.[key];
      if (sound) lines.push(`${label}: ${Array.isArray(sound) ? sound.join('; ') : sound}`);
    }
  }
  return lines.join('\n');
}
export function directorPromptProvenance(rawPrompt, prompt) {
  return { version: 1, source: 'structured-ai', rawPrompt, promptDigest: digest(prompt) };
}
export function directorStructuredPromptCurrent(shot) {
  return shot?.promptProvenance?.version === 1 && shot.promptProvenance.source === 'structured-ai' && shot.promptProvenance.promptDigest === digest(shot.prompt || '');
}
export function normalizeDirectorPromptProvenance(value, prompt) {
  if (value === undefined) return undefined;
  if (!object(value) || value.version !== 1 || value.source !== 'structured-ai' || typeof value.rawPrompt !== 'string' || value.rawPrompt.length > 4000
    || Object.keys(value).some(key => !['version', 'source', 'rawPrompt', 'promptDigest'].includes(key)) || value.promptDigest !== undefined && !/^[a-f0-9]{64}$/.test(value.promptDigest)) throw new TypeError('Keep a valid AI prompt source receipt.');
  const { promptDigest, ...provenance } = value;
  // A manual prompt edit owns the whole prompt. Keep its raw AI source for
  // inspection, but never regenerate the user's prose from structured fields.
  return { ...provenance, ...(promptDigest === digest(prompt) ? { promptDigest } : {}) };
}

const continuityId = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(value);
const continuityRecord = properties => ({ type: 'object', additionalProperties: false, properties, required: Object.keys(properties) });
const continuityString = maxLength => ({ type: 'string', minLength: 1, maxLength });
const visibility = ['visible', 'hidden', 'offscreen'];
const entityIds = values => ({ type: 'string', enum: values.length ? [...new Set(values)] : [''] });
const custodyDescription = 'Actor physically holding, carrying or wearing this prop. Empty means nobody holds or wears it, regardless of legal ownership.';
const propStateFields = characters => ({ exists: { type: 'boolean' }, location: continuityString(100), ownerId: { ...entityIds(['', ...characters]), description: custodyDescription }, visibility: { type: 'string', enum: visibility } });
const checkedRecord = (value, keys, label) => {
  if (!object(value) || Object.keys(value).some(key => !keys.includes(key))) throw new TypeError(`Use the supported ${label} fields.`);
};
const continuityText = (value, max, label, output, required = true) => {
  if (typeof value !== 'string' || value.length > max || required && !value.trim() || /[\x00-\x08\x0b\x0c\x0e-\x1f]/u.test(value)
    || output && value && (!/[A-Za-z]{2}/.test(value) || /[\u3131-\uD79D\u4e00-\u9fff]/u.test(value))) throw new TypeError(`Write a concise English ${label} (${max} characters maximum).`);
  return value.trim();
};
const uniqueRows = (value, max, label) => {
  if (!Array.isArray(value) || value.length > max || value.some(row => !object(row) || !continuityId(row.id)) || new Set(value.map(row => row.id)).size !== value.length) throw new TypeError(`Use at most ${max} distinct known ${label} identities.`);
};
function normalizePropState(value, characterIds, output) {
  checkedRecord(value, ['id', 'exists', 'location', 'ownerId', 'visibility'], 'prop state');
  if (typeof value.exists !== 'boolean' || typeof value.ownerId !== 'string' || value.ownerId && !characterIds.includes(value.ownerId) || !visibility.includes(value.visibility)) throw new TypeError('Keep explicit prop existence, the known actor physically holding or wearing it or empty identity, and visible/hidden/offscreen visibility.');
  if (!value.exists && (value.ownerId || value.visibility === 'visible')) throw new TypeError('A nonexistent prop cannot be visible or held by an actor.');
  return { exists: value.exists, location: continuityText(value.location, 100, 'prop location', output), ownerId: value.ownerId, visibility: value.visibility };
}
export function directorStoryContinuitySchema({ maxGroups = 4, maxProps = 4 } = {}) {
  return continuityRecord({ objective: continuityString(240), groups: { type: 'array', minItems: 1, maxItems: maxGroups, items: continuityRecord({
    id: continuityString(80), locationId: { type: 'string', maxLength: 80 }, layout: continuityString(1800), axis: continuityString(140), cameraSide: continuityString(80),
    props: { type: 'array', maxItems: maxProps, items: continuityRecord({ id: continuityString(80), description: { ...continuityString(180), description: 'Identity and appearance only; mutable placement belongs in initialState.location.' }, initialState: continuityRecord({ ...propStateFields([]), ownerId: { type: 'string', maxLength: 80, description: custodyDescription } }) }) },
  }) } });
}
export function normalizeDirectorStoryContinuity(value, story, { output = false, maxGroups = 32, maxProps = 8 } = {}) {
  if (value === undefined) return undefined;
  checkedRecord(value, ['version', 'objective', 'groups'], 'story continuity');
  if (value.version !== undefined && value.version !== 1) throw new TypeError('Use the supported continuity contract version.');
  uniqueRows(value.groups, maxGroups, 'continuity groups'); if (!value.groups.length) throw new TypeError('Give the story a shared visual continuity group.');
  const characters = (story.characters || []).map(item => item.id), propDescriptions = new Map();
  return { version: 1, objective: continuityText(value.objective, 240, 'visible causal objective', output), groups: value.groups.map(group => {
    checkedRecord(group, ['id', 'locationId', 'layout', 'axis', 'cameraSide', 'props'], 'continuity group');
    if (typeof group.locationId !== 'string' || group.locationId && !(story.locations || []).some(location => location.id === group.locationId)) throw new TypeError('Assign each continuity group to a known story location.');
    uniqueRows(group.props, maxProps, 'continuity props');
    const props = group.props.map(prop => {
      checkedRecord(prop, ['id', 'description', 'initialState'], 'shared prop');
      const description = continuityText(prop.description, 180, 'prop appearance', output);
      if (propDescriptions.has(prop.id) && propDescriptions.get(prop.id) !== description) throw new TypeError('Keep the same prop identity and exact appearance when it crosses continuity groups.');
      propDescriptions.set(prop.id, description);
      return { id: prop.id, description, initialState: normalizePropState(prop.initialState, characters, output) };
    });
    return { id: group.id, locationId: group.locationId, layout: continuityText(group.layout, 1800, 'shared scene layout', output),
      axis: continuityText(group.axis, 140, 'stable scene axis', output), cameraSide: continuityText(group.cameraSide, 80, 'camera side of the scene axis', output), props };
  }) };
}
export function directorContinuityGroup(story, shot) {
  const groupId = shot?.continuity?.groupId || (story?.beats || []).find(beat => beat.id === shot?.beatId)?.groupId;
  return story?.continuity?.groups?.find(group => group.id === groupId);
}
export function directorShotContinuitySchema(story, { groupIds } = {}) {
  const allGroups = story.continuity?.groups || [], requested = new Set(groupIds || []);
  const groups = requested.size ? allGroups.filter(group => requested.has(group.id)) : allGroups;
  const scoped = requested.size && groups.length === requested.size;
  const allowedActors = new Set((story.beats || []).filter(beat => groups.some(group => group.id === beat.groupId)).flatMap(beat => beat.characterIds || []));
  const characterIds = (story.characters || []).filter(item => !scoped || allowedActors.has(item.id)).map(item => item.id);
  const ownerIds = (story.characters || []).map(item => item.id), propIds = [...new Set(groups.flatMap(group => group.props.map(prop => prop.id)))];
  const propCounts = groups.map(group => group.props.length), exact = groups.length === 1;
  const state = continuityRecord({ actors: { type: 'array', maxItems: characterIds.length, uniqueItems: true, items: continuityRecord({ id: entityIds(characterIds),
    position: continuityString(100), facing: continuityString(80), travel: continuityString(80), pose: continuityString(100) }) },
    props: { type: 'array', minItems: exact ? propCounts[0] : Math.min(0, ...propCounts), maxItems: Math.max(0, ...propCounts), uniqueItems: true,
      description: 'One state for EVERY listed prop ID, including hidden, offscreen or nonexistent props. Never omit an unchanged prop.',
      items: continuityRecord({ id: entityIds(propIds), ...propStateFields(ownerIds) }) } });
  return continuityRecord({ groupId: entityIds(groups.map(group => group.id)), start: state, end: state, transitionReason: { type: 'string', maxLength: 180 } });
}
export function normalizeDirectorShotContinuity(value, shot, story, { output = false, previousShot, verifiedTimedParticipantIds = [], verifiedTimedStart, sourceOwnedPropPresence = false } = {}) {
  if (value === undefined) {
    if (output && story?.continuity) throw new TypeError('Return the complete spatial/prop continuity start and end for this shot.');
    return undefined;
  }
  checkedRecord(value, ['groupId', 'start', 'end', 'cameraSide', 'transitionReason', 'stateDigest'], 'shot continuity');
  if (value.stateDigest !== undefined && !/^[a-f0-9]{64}$/.test(value.stateDigest)) throw new TypeError('Keep a valid compiled continuity state receipt.');
  const group = story?.continuity?.groups?.find(item => item.id === value.groupId), beat = story?.beats?.find(item => item.id === shot.beatId);
  if (!group || beat?.groupId && beat.groupId !== group.id || group.locationId !== (shot.locationId || '')) throw new TypeError('Use the current causal beat’s continuity group and its location.');
  const knownCharacters = (story.characters || []).map(item => item.id), knownProps = group.props.map(item => item.id);
  const state = input => {
    checkedRecord(input, ['actors', 'props'], 'continuity state'); uniqueRows(input.actors, knownCharacters.length, 'actor states'); uniqueRows(input.props, knownProps.length, 'prop states');
    const actors = input.actors.map(actor => {
      checkedRecord(actor, ['id', 'position', 'facing', 'travel', 'pose'], 'actor state');
      if (!knownCharacters.includes(actor.id)) throw new TypeError('Use a known story actor in the continuity state.');
      return { id: actor.id, ...Object.fromEntries(Object.entries({ position: 100, facing: 80, travel: 80, pose: 100 }).map(([key, max]) => [key, continuityText(actor[key], max, 'actor ' + key, output)])) };
    });
    const props = input.props.map(prop => {
      if (!knownProps.includes(prop.id)) throw new TypeError('Keep only the current group’s known props in every state.');
      return { id: prop.id, ...normalizePropState(prop, knownCharacters, output) };
    });
    if (knownProps.some(id => !props.some(prop => prop.id === id))) throw new TypeError('Track every shared prop in both states, including offscreen or nonexistent props.');
    return { actors, props };
  };
  let start = state(value.start), end = state(value.end);
  // The timed compiler already validates the complete authored physical
  // opening. It is the same START used for the camera, H3 prompt and QA; an
  // earlier prepared world is not a replacement for that canonical state.
  // This is an internal transport witness, never semantic/pixel approval.
  const timedStart = verifiedTimedStart === undefined ? undefined : state(verifiedTimedStart);
  if (timedStart && !isDeepStrictEqual(start, timedStart))
    throw new TypeError('Keep the exact complete physical START from the validated timed direction.');
  // A visible entrance, exit or reveal can change the sampled cast within
  // one shot. Each boundary owns its complete typed rows independently;
  // the shot's cast covers their union, not a forced repeated boundary row.
  if ((shot.characterIds || []).some(id => !start.actors.some(actor => actor.id === id) && !end.actors.some(actor => actor.id === id) && !verifiedTimedParticipantIds.includes(id))) {
    throw new TypeError('Describe the position, facing, travel and pose of every visible actor in at least one boundary.');
  }
  const transitionReason = continuityText(value.transitionReason, 180, 'visual transition reason', output, false);
  if (output && previousShot?.continuity && directorContinuityStateCurrent(previousShot)) {
    if (previousShot.continuity.groupId === group.id) {
      const prior = previousShot.continuity.end;
      const newActors = start.actors.filter(actor => !prior.actors.some(previous => previous.id === actor.id));
      if (newActors.length && !transitionReason) throw new TypeError('Explain the visible entrance of a new actor instead of resetting the scene.');
      // Cuts change composition, not the state of the world. The application
      // owns the exact prior result; the model cannot restart travel or recreate
      // a consumed/vanished prop when it writes the next opening.
      start = structuredClone(prior); start.actors.push(...newActors);
    } else if (!transitionReason) throw new TypeError('Explain the visual bridge for this location/time/axis change.');
  } else if (output && !previousShot && !timedStart) {
    start.props = group.props.map(prop => ({ id: prop.id, ...structuredClone(prop.initialState) }));
  }
  // A global object registry may include a later participant's wardrobe or
  // carried object. The accepted source-owned scene START derives visibility
  // from its actual physical roster, even after restoring the initial registry.
  // Manual initialization and an inherited physical END remain untouched.
  if (output && !timedStart && sourceOwnedPropPresence && (!previousShot?.continuity || previousShot.continuity.groupId !== group.id)) {
    const present = new Set(start.actors.map(actor => actor.id));
    start.props = start.props.map(prop => prop.ownerId && prop.visibility === 'visible' && !present.has(prop.ownerId)
      ? { ...prop, visibility: 'offscreen' } : prop);
  }
  if (timedStart && !isDeepStrictEqual(start, timedStart))
    throw new TypeError('The validated timed START must retain the exact inherited previous END.');
  const result = { groupId: group.id, cameraSide: group.cameraSide, start, end, transitionReason, ...(!output && value.stateDigest ? { stateDigest: value.stateDigest } : {}) };
  if (shot.camera?.frameCast && (output || directorStructuredPromptCurrent(shot))) {
    for (const boundary of ['start', 'end']) directorCameraVisibleActorIds({ ...shot, continuity: result }, boundary);
  }
  return result;
}
export const directorContinuityStateDigest = shot => digest(JSON.stringify([shot.startState || '', shot.endState || '']));
export const directorContinuityStateCurrent = shot => Boolean(shot?.continuity
  && (shot.promptProvenance?.source !== 'structured-ai' || directorStructuredPromptCurrent(shot))
  && (!shot.continuity.stateDigest || shot.continuity.stateDigest === directorContinuityStateDigest(shot)));
export function directorContinuityStateText(state, { characterIds } = {}) {
  if (!state) return '';
  const actors = (state.actors || []).filter(actor => !characterIds || characterIds.includes(actor.id)).map(actor =>
    `Actor ${actor.id}: position ${actor.position}; facing ${actor.facing}; travel ${actor.travel}; pose ${actor.pose}.`);
  const props = (state.props || []).map(prop => `Prop ${prop.id}: ${prop.exists ? 'exists' : 'does not exist'}; location ${prop.location}; ${prop.ownerId ? 'physically held/carried/worn by ' + prop.ownerId : 'not held or worn by any actor'}; ${prop.visibility}.`);
  // A setting-only shot has a valid empty physical ledger. Keep its derived
  // display text usable without inventing an actor/prop or asking the model
  // to repair metadata that the compiler itself produced.
  return [...actors, ...props].join('\n') || 'Prepared setting as established by the scene layout.';
}
export function directorRenderedContinuityStateMatches(shot, key) {
  const boundary = key === 'startState' ? 'start' : key === 'endState' ? 'end' : '';
  const state = boundary && shot?.continuity?.[boundary];
  if (!object(state) || !Array.isArray(state.actors) || !Array.isArray(state.props)
    || state.actors.some(actor => !object(actor)) || state.props.some(prop => !object(prop))
    || shot.characterIds !== undefined && !Array.isArray(shot.characterIds) || typeof shot[key] !== 'string') return false;
  // Verify each field separately: a human edit to one state or the prompt must
  // still allow the other exact derived state to be saved without truncation.
  return shot[key] === directorContinuityStateText(state, { characterIds: shot.characterIds });
}
export function directorContinuityOpeningText(shot, story) {
  const group = directorContinuityGroup(story, shot); if (!group || !directorContinuityStateCurrent(shot)) return '';
  return [continuitySettingText(shot, group),
    'Exact world state at this opening:\n' + directorContinuityStateText(shot.continuity.start, { characterIds: shot.characterIds })].join('\n');
}
function continuitySettingText(shot, group) {
  return [`Shared scene layout: ${group.layout}`, `Stable action axis: ${group.axis}`, `Camera remains on: ${shot.continuity.cameraSide || group.cameraSide}`,
    ...group.props.map(prop => `Prop ${prop.id} identity/appearance: ${prop.description}. Its actual location and physical holding are specified by the exact state below.`),
  ].join('\n');
}
export function directorContinuityMotionText(shot, story) {
  const opening = directorContinuityOpeningText(shot, story); if (!opening) return '';
  if (isDeepStrictEqual(shot.continuity.start, shot.continuity.end)) {
    const group = directorContinuityGroup(story, shot);
    return [continuitySettingText(shot, group),
      'World state maintained throughout this shot:\n' + directorContinuityStateText(shot.continuity.start, { characterIds: shot.characterIds }),
      shot.continuity.transitionReason ? 'Intentional visual transition: ' + shot.continuity.transitionReason : 'The same scene axis, actor facing/travel and prop state continue throughout this shot.'].join('\n');
  }
  return [opening, 'Required resulting world state:\n' + directorContinuityStateText(shot.continuity.end, { characterIds: shot.characterIds }),
    shot.continuity.transitionReason ? 'Intentional visual transition: ' + shot.continuity.transitionReason : 'Retain the same scene axis, actor facing/travel and prop state across composition cuts.'].join('\n');
}
