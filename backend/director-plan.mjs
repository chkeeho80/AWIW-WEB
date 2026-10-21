import { randomUUID, createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { directorNarrativeSourceContract } from './director-narrative-source.mjs';
import { directorProductionSourceText } from './director-production-source.mjs';
import { normalizeDirectorCameraAuthority } from './director-camera-authority.mjs';
import { normalizeSimplePlanMetadata } from './director-simple-plan.mjs';
import { directorCameraSchema, normalizeDirectorCamera, directorNoSpeech, directorStructuredShotPrompt, directorPromptProvenance, directorStructuredPromptCurrent, normalizeDirectorPromptProvenance,
  directorShotContinuitySchema, normalizeDirectorShotContinuity, directorContinuityStateText, directorContinuityStateDigest, directorContinuityGroup,
  directorContinuityStateCurrent, directorRenderedContinuityStateMatches, directorTimelineCurrent, directorTimedParticipantIds, DIRECTOR_DERIVED_TEXT_LIMITS } from './director-shot-contract.mjs';

const object = value => value && typeof value === 'object' && !Array.isArray(value);
const fail = (statusCode, message, code) => Object.assign(new Error(message), { statusCode, ...(code ? { code } : {}) });
const outputError = message => Object.assign(fail(422, message), { retryableOutput: true });
export const DIRECTOR_LIMITS = Object.freeze({ minShotSeconds: 4, maxShotSeconds: 15, maxShots: 96, maxTargetSeconds: 1440, maxReferences: 9 });
export const directorIdentity = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
// Source authority stays stable across artifact/JIT attachment and autosave.
// A changed screenplay, human note, identity/reference or prepared world must
// revoke timed directing without erasing the earlier schedule as history.
export function directorTimelineAuthorityDigest(project, shot) {
  const story = project?.story, beatId = typeof shot === 'string' ? shot : shot?.beatId;
  const event = story?.beats?.find(item => item.id === beatId);
  const select = (value, fields) => Object.fromEntries(fields.filter(key => value?.[key] !== undefined).map(key => [key, value[key]]));
  const canonical = value => Array.isArray(value) ? value.map(canonical) : object(value)
    ? Object.fromEntries(Object.keys(value).sort().filter(key => value[key] !== undefined).map(key => [key, canonical(value[key])])) : value;
  return createHash('sha256').update(JSON.stringify(canonical({
    authority: { ...select(project, ['idea', 'script', 'style', 'language', 'spokenLanguage', 'references', 'referenceAnalysis', 'creativeOutline', 'comments']), spokenLanguage: project?.spokenLanguage || 'English' },
    narrative: select(story, ['title', 'synopsis', 'bible', 'script', 'productionScript', 'endingPrompt', 'characters', 'locations']), event,
    productionSource: story?.storyboard?.productionSource,
    generatedEvent: story?.storyboard?.generatedEvents?.find(item => item.id === beatId),
    sourceRange: story?.storyboard?.sourceRanges?.find(item => item.eventId === beatId),
    initialStaging: story?.storyboard?.initialStaging,
    preparedSet: story?.continuity?.groups?.find(item => item.id === event?.groupId),
  }))).digest('hex');
}
export function directorText(value, limit, label, required = false, output = false) {
  if (typeof value !== 'string' || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value) || value.length > limit || required && !value.trim()) {
    throw (output ? outputError(`The AI returned an invalid ${label}.`) : fail(400, `Enter a valid ${label} (${limit} characters maximum).`));
  }
  return value;
}
const string = maxLength => ({ type: 'string', minLength: 1, maxLength });
const record = properties => ({ type: 'object', additionalProperties: false, properties, required: Object.keys(properties) });

export function normalizeDirectorReferences(value = []) {
  if (!Array.isArray(value) || value.length > DIRECTOR_LIMITS.maxReferences) throw fail(400, 'Keep at most nine Director reference images.');
  const ids = new Set();
  return value.map(item => {
    if (!object(item) || Object.keys(item).some(key => !['id', 'sourceId', 'label', 'role', 'description'].includes(key))
      || !directorIdentity(item.id) || ids.has(item.id) || !directorIdentity(item.sourceId)) throw fail(400, 'Each reference needs a unique ID and a saved image identity. Paths and URLs are not accepted.');
    if (!['auto', 'character', 'location', 'style', 'prop'].includes(item.role)) throw fail(400, 'Choose an automatic, character, location, style or prop reference.');
    ids.add(item.id);
    return { id: item.id, sourceId: item.sourceId, label: directorText(item.label, 180, 'reference label', true).trim(), role: item.role,
      description: directorText(item.description ?? '', 4000, 'reference description').trim() };
  });
}
export function directorReferenceIds(value = [], references = [], output = false) {
  const invalid = () => { throw output ? outputError('Select only known reference IDs for each shot, without duplicates.') : fail(400, 'Select only references saved in this Director project, without duplicates.'); };
  if (!Array.isArray(value) || value.length > 9 || value.some(id => !directorIdentity(id)) || new Set(value).size !== value.length) invalid();
  const selected = new Set(value), known = new Set(references.map(reference => reference.id));
  if (value.some(id => !known.has(id))) invalid();
  // The injection order belongs to the project, never a model's arbitrary list.
  return references.filter(reference => selected.has(reference.id)).map(reference => reference.id);
}
function referencePrompt(prompt, referenceIds, references, output = false) {
  const invalid = () => { throw output ? outputError('Reference prompt tokens must identify a reference selected for this shot.') : fail(400, 'The prompt names a reference that is not selected for this shot.'); };
  const selected = new Set(referenceIds);
  return prompt.replace(/<Reference\s+([^<>]+)>|<Picture\s+(\d+)>/gi, (span, id, ordinal) => {
    // AI sees the whole project and uses its ordinals. Persist stable tokens so
    // changing the list order cannot quietly change a character's conditioning.
    const resolved = id || references[Number(ordinal) - 1]?.id;
    if (!resolved || !selected.has(resolved)) invalid();
    return `<Reference ${resolved}>`;
  });
}
const referenceContext = project => (project.references || []).map((reference, index) => ({ ...reference, picture: index + 1, token: `<Reference ${reference.id}>` }));

// Count only an explicit shot/scene request, not an incidental number of people,
// props or seconds. The user's authoring text remains unchanged.
export function directorRequestedShotCount(project) {
  const text = [project.idea, project.script].filter(Boolean).join('\n');
  const words = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
  const english = /\b(\d{1,3}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?:(?:calm|quiet|gentle|short|brief|distinct|different|separate|connected|continuous|cinematic|consecutive|slow|fast)\s+){0,3}(?:(?:\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen)[-\s]+seconds?[-\s]+)?(?:shots?|clips?|scenes?)\b/gi;
  const korean = /(\d{1,3}|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*(?:개(?:의)?\s*)?(?:장면|샷|클립)/gu;
  const koreanWords = { 한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10 };
  const counts = [...text.matchAll(english)].map(match => /^\d+$/.test(match[1]) ? Number(match[1]) : words[match[1].toLowerCase()])
    .concat([...text.matchAll(korean)].map(match => /^\d+$/.test(match[1]) ? Number(match[1]) : koreanWords[match[1]]));
  const unique = [...new Set(counts.filter(Number.isSafeInteger))];
  if (unique.length > 1) throw fail(400, 'The story requests different shot counts. Use one clear count before planning.', 'director_shot_count_ambiguous');
  return unique[0] ?? null;
}

// The application allocates time before requesting prose. Large projects are
// written in bounded scene calls; no generated scene is silently truncated.
export function directorScaffold(targetSeconds, { minSeconds = DIRECTOR_LIMITS.minShotSeconds, maxSeconds = DIRECTOR_LIMITS.maxShotSeconds, maxShots = DIRECTOR_LIMITS.maxShots, shotCount = null } = {}) {
  if (!Number.isFinite(targetSeconds) || targetSeconds < 4 || !Number.isFinite(minSeconds) || !Number.isFinite(maxSeconds) || minSeconds < 4 || maxSeconds > 15 || maxSeconds < minSeconds || !Number.isSafeInteger(maxShots) || maxShots < 1 || maxShots > 96) throw fail(400, 'This video profile cannot produce the supported Director shot durations. Choose another frame rate or profile.');
  const required = Math.ceil((targetSeconds - .000001) / maxSeconds);
  const allowed = Math.floor((targetSeconds + .000001) / minSeconds);
  if (targetSeconds < minSeconds || required > maxShots || required > allowed) throw fail(400, `This profile supports ${minSeconds}–${maxSeconds} second shots and at most ${maxShots} shots (${Math.round(maxSeconds * maxShots * 100) / 100} seconds total). Adjust the target duration, frame rate or video profile.`, 'director_duration_requires_split');
  if (shotCount !== null && (!Number.isSafeInteger(shotCount) || shotCount < required || shotCount > Math.min(maxShots, allowed))) throw fail(400, `The requested ${shotCount} shots cannot fit ${targetSeconds} seconds with this profile's ${minSeconds}–${maxSeconds} second clip limits. Adjust the count or target duration.`, 'director_duration_requires_split');
  const count = shotCount ?? Math.max(required, Math.min(maxShots, allowed, Math.ceil(targetSeconds / Math.min(10, maxSeconds))));
  const durations = Array.from({ length: count }, (_, index) => (Math.round(targetSeconds * (index + 1) / count * 100) - Math.round(targetSeconds * index / count * 100)) / 100);
  if (durations.some(duration => duration < minSeconds - .000001 || duration > maxSeconds + .000001)) throw fail(400, 'Adjust the target duration to fit the selected video profile shot limits.', 'director_duration_requires_split');
  const sceneCount = Math.ceil(count / 6), result = [];
  let position = 0;
  for (let scene = 1; scene <= sceneCount; scene++) {
    const size = Math.ceil((count - position) / (sceneCount - scene + 1));
    const shots = Array.from({ length: size }, () => ({ id: `shot_${String(++position).padStart(3, '0')}`, duration: durations[position - 1] }));
    result.push({ id: `scene_${scene}`, scene, seconds: Math.round(shots.reduce((sum, shot) => sum + shot.duration, 0) * 100) / 100, shots });
  }
  return result;
}
export function directorStorySchema(scaffold) {
  return record({ title: string(180), synopsis: string(2000), bible: string(6000), script: string(12000), endingPrompt: string(900), scenes: {
    type: 'array', minItems: scaffold.length, maxItems: scaffold.length,
    items: record({ id: { type: 'string', enum: scaffold.map(scene => scene.id) }, title: string(180), description: string(900) }),
  } });
}
const generationFields = ids => ({
  id: { type: 'string', enum: ids }, title: string(180), description: string(1400), prompt: string(4000),
  duration: { type: 'number', minimum: 4, maximum: 15 }, connection: { type: 'string', enum: ['cut', 'continue'] },
});
function allocatedShotDuration(shot, limits) {
  if (!Number.isFinite(shot.duration) || shot.duration < (limits.minSeconds ?? 4) || shot.duration > (limits.maxSeconds ?? 15)) {
    throw fail(400, 'The allocated shot duration is outside the selected video profile limits.', 'director_invalid_shot_allocation');
  }
  return shot.duration;
}
export function directorShotsSchema(shots, comments, limits = {}, references = [], { fixedDurations = false } = {}) {
  const properties = { shots: { type: 'array', minItems: shots.length, maxItems: shots.length, items: record(generationFields(shots.map(shot => shot.id))) } };
  const ending = limits.story?.endingPrompt || limits.endingPrompt;
  // Reserve room for the canonical outcome the compiler owns; this prevents
  // a valid paraphrase at the decoder cap from becoming an unsaveable prompt.
  if (ending) properties.shots.items.properties.prompt.maxLength = 4000 - ending.length - '\nFinal outcome: '.length;
  if (limits.story) {
    const known = values => ({ type: 'array', maxItems: values.length, uniqueItems: true, items: values.length ? { type: 'string', enum: values } : { type: 'string' } });
    const characterIds = limits.story.characters.map(item => item.id), locationIds = limits.story.locations.map(item => item.id);
    Object.assign(properties.shots.items.properties, { beatId: { type: 'string', enum: limits.story.beats.map(item => item.id) },
      startState: string(1200), action: string(1600), endState: string(1200), characterIds: known(characterIds), locationId: { type: 'string', enum: ['', ...locationIds] },
      dialogue: { type: 'array', maxItems: 12, items: record({ characterId: { type: 'string', enum: ['', ...characterIds] }, text: string(800), delivery: { type: 'string', maxLength: 400 } }) },
      sound: record({ ambience: { type: 'string', maxLength: 600 }, effects: { type: 'string', maxLength: 600 }, music: { type: 'string', maxLength: 600 } }),
      camera: directorCameraSchema(limits.story) });
    properties.shots.items.properties.action.description = 'The next feasible visible part of the current beat at this allocated shot. previousShot.action is already completed; the ending state must show this new action\'s actual result.';
    properties.shots.items.properties.endState.description = 'The concrete endpoint caused by this shot\'s action. Complete the approved beat result only at its last allocated shot.';
    properties.shots.items.properties.title.description = 'Name this shot\'s structured action after determining that action and its result.';
    properties.shots.items.properties.description.description = 'Describe exactly this shot\'s structured action and result, with no separate or future event.';
    properties.shots.items.required = Object.keys(properties.shots.items.properties).filter(key => key !== 'camera');
    if (limits.noSpeech) properties.shots.items.properties.dialogue.maxItems = 0;
    if (limits.story.continuity) {
      const requestedBeats = shots.map(shot => limits.story.beats.find(beat => beat.id === shot.beatId));
      const groupIds = requestedBeats.every(beat => beat?.groupId) ? [...new Set(requestedBeats.map(beat => beat.groupId))] : undefined;
      properties.shots.items.properties.continuity = directorShotContinuitySchema(limits.story, { groupIds });
      properties.shots.items.properties.continuity.properties.end.description = 'The resulting actor/prop ledger after this exact action. Record its actual position, pose, visibility and physical custody changes; retain unchanged facts.';
      if (groupIds) properties.shots.items.properties.beatId.enum = [...new Set(requestedBeats.map(beat => beat.id))];
      properties.shots.items.required.push('continuity');
      properties.shots.items.properties.prompt.maxLength = Math.min(320, properties.shots.items.properties.prompt.maxLength);
      properties.shots.items.properties.prompt.description = 'A brief source draft of this action and camera only. Complete spatial facts belong to continuity.start/end and are compiled by the app.';
      properties.shots.items.properties.startState.maxLength = 160; properties.shots.items.properties.endState.maxLength = 160;
    }
  }
  if (references.length) {
    properties.shots.items.properties.referenceIds = { type: 'array', minItems: limits.supportsReferenceImages ? 1 : 0, maxItems: references.length, uniqueItems: true, items: { type: 'string', enum: references.map(reference => reference.id) } };
    properties.shots.items.required.push('referenceIds');
  }
  if (fixedDurations) {
    for (const shot of shots) allocatedShotDuration(shot, limits);
    // Timing belongs to the allocation, not the model's repeated numeric echo.
    // Let any numeric echo reach the compiler instead of rejecting otherwise
    // useful directions before the authoritative duration can be restored.
    properties.shots.items.properties.duration = { type: 'number', description: 'The app owns this timing allocation. Echo the requested duration; the app retains the allocated value.' };
  } else {
    properties.shots.items.properties.duration.minimum = limits.minSeconds ?? 4;
    properties.shots.items.properties.duration.maximum = limits.maxSeconds ?? 15;
  }
  if (limits.connectionModes?.length) properties.shots.items.properties.connection.enum = [...limits.connectionModes];
  if (limits.story) {
    // Write the current beat/action and its actual result before deriving card
    // prose. Early source prose previously diverged from a copied prior action.
    const fields = properties.shots.items.properties;
    const first = ['id', 'beatId', 'action', 'continuity', 'startState', 'endState'], prose = ['title', 'description', 'prompt'];
    const order = [...first, ...Object.keys(fields).filter(key => !first.includes(key) && !prose.includes(key)), ...prose];
    properties.shots.items.properties = Object.fromEntries(order.filter(key => fields[key]).map(key => [key, fields[key]]));
    const required = new Set(properties.shots.items.required);
    properties.shots.items.required = Object.keys(properties.shots.items.properties).filter(key => required.has(key));
  }
  if (comments) properties.appliedCommentIds = { type: 'array', minItems: 0, maxItems: comments.length, items: { type: 'string', enum: comments.map(comment => comment.id) } };
  return record(properties);
}
export function normalizeDirectorStory(value, scaffold, language, references = []) {
  if (!object(value) || !Array.isArray(value.scenes) || value.scenes.length !== scaffold.length) throw outputError('The AI must return every planned story scene.');
  const result = Object.fromEntries(Object.entries({ title: 180, synopsis: 2000, bible: 6000, script: 12000 }).map(([key, limit]) => [key, directorText(value[key], limit, key, true, true).trim()]));
  result.endingPrompt = referencePrompt(directorText(value.endingPrompt, 900, 'story ending', true, true).trim(), references.map(reference => reference.id), references, true);
  if (!/[A-Za-z]{3}/.test(result.endingPrompt) || /[\u3131-\uD79D\u4e00-\u9fff]/u.test(result.endingPrompt)) throw outputError('Write endingPrompt as a concrete visible final outcome in English, preserving the requested story ending.');
  result.scenes = scaffold.map((scene, index) => {
    const item = value.scenes[index];
    if (!object(item) || item.id !== scene.id) throw outputError('The AI must keep all story scene identities in their requested order.');
    return { ...scene, title: directorText(item.title, 180, 'scene title', true, true).trim(), description: directorText(item.description, 900, 'scene description', true, true).trim() };
  });
  if (language === 'Korean' && [result.title, result.synopsis, result.script, ...result.scenes.flatMap(scene => [scene.title, scene.description])].some(text => !/[가-힣]/u.test(text))) throw outputError('Write the story and scene descriptions in Korean.');
  return result;
}
function narrativeWithoutAuthoredDialogue(prompt, authored) {
  const quoted = /"([^"\r\n]+)"|“([^”\r\n]+)”|‘([^’\r\n]+)’/gu;
  const speech = /\b(?:says?|said|saying|speaks?|spoken|dialogue|whispers?|shouts?|replies|uttered)\b|대사|대화|말(?:하|해|한|했)|외(?:치|쳐)|속삭|인사/iu;
  const original = new Set([...authored.matchAll(quoted)].filter(match => {
    const before = authored.slice(Math.max(0, match.index - 120), match.index).split(/[.!?\n]/u).at(-1);
    const after = authored.slice(match.index + match[0].length, match.index + match[0].length + 120).split(/[.!?\n]/u)[0];
    return speech.test(before) || speech.test(after) || /[\p{L}][\p{L} ]{0,40}:\s*$/u.test(before);
  }).map(match => match.slice(1).find(item => item !== undefined)));
  return prompt.replace(quoted, (span, ...groups) => original.has(groups.slice(0, 3).find(item => item !== undefined)) ? '' : span);
}
function canonicalNarrativeAction(item, story) {
  if (story?.pipeline !== 'narrative-first-v1' || item.action !== story.beats?.find(beat => beat.id === item.beatId)?.description) return undefined;
  const range = story.storyboard?.sourceRanges?.find(range => range.eventId === item.beatId);
  if (!range) return undefined;
  try {
    const contract = directorNarrativeSourceContract({ story, language: 'English' }, range);
    return contract.actionOwned && contract.actionText === item.action ? item.action : undefined;
  } catch { return undefined; }
}
function canonicalNarrativeDialogue(item, story) {
  if (story?.pipeline !== 'narrative-first-v1' || typeof directorProductionSourceText(story) !== 'string'
    || !Array.isArray(story.beats) || !Array.isArray(story.storyboard?.generatedEvents) || !Array.isArray(story.storyboard?.sourceRanges)) return undefined;
  const beat = story.beats?.find(beat => beat.id === item.beatId);
  const generated = story.storyboard?.generatedEvents?.find(beat => beat.id === item.beatId);
  const range = story.storyboard?.sourceRanges?.find(range => range.eventId === item.beatId);
  // Only unchanged app-owned speech can exceed authoring limits. A matching
  // mutable beat alone is insufficient: bind its receipt and the complete
  // shot array to speech compiled from the exact unchanged source passage.
  if (!beat || !generated || !range || !isDeepStrictEqual(beat, generated)
    || !isDeepStrictEqual(item.dialogue, beat.dialogue)) return undefined;
  try {
    const contract = directorNarrativeSourceContract({ story, language: 'English' }, range);
    return contract.dialogueOwned && isDeepStrictEqual(contract.dialogue, item.dialogue) ? contract.dialogue : undefined;
  } catch { return undefined; }
}
export function normalizeDirectorShots(value, expected, { language, authored = '', fixedDurations = false, scene = 1, first = false, comments, limits = {}, references = [], endingPrompt = '', finalShotId = '', story, previousShot, verifiedTimedParticipantIds = new Map(), verifiedTimedStarts = new Map(), sourceOwnedPropPresence = new Map() } = {}) {
  if (!object(value) || !Array.isArray(value.shots) || value.shots.length !== expected.length) throw outputError('The AI must return every requested shot.');
  let previous = previousShot;
  const shots = expected.map((original, index) => {
    const item = value.shots[index];
    if (!object(item) || item.id !== original.id) throw outputError('The AI must keep the requested shot identities and order.');
    const result = { id: original.id, scene: original.scene ?? scene };
    const sourceAction = canonicalNarrativeAction(item, story);
    for (const [key, limit] of Object.entries({ title: 180, description: 1400, prompt: 4000 })) result[key] = directorText(item[key],
      sourceAction && item[key] === sourceAction ? Math.max(limit, sourceAction.length) : limit, key, true, true).trim();
    if (!Number.isFinite(item.duration)) throw outputError('Return a numeric shot duration. The app retains fixed allocations.');
    const duration = fixedDurations ? allocatedShotDuration(original, limits) : item.duration;
    if (!fixedDurations && (duration < (limits.minSeconds ?? 4) || duration > (limits.maxSeconds ?? 15))) throw outputError(`Keep each shot within the profile's ${limits.minSeconds ?? 4}–${limits.maxSeconds ?? 15} second limits.`);
    if (!['cut', 'continue'].includes(item.connection) || first && index === 0 && item.connection !== 'cut') throw outputError('Use cut or continue for each shot; the first shot starts with cut.');
    if (limits.connectionModes && !limits.connectionModes.includes(item.connection)) throw outputError('Choose a logical shot connection supported by this planning profile.');
    const narrative = narrativeWithoutAuthoredDialogue(result.prompt, authored);
    if (!/[A-Za-z]{3}/.test(narrative) || /[\u3131-\uD79D\u4e00-\u9fff]/u.test(narrative)) throw outputError('Write complete generation prompts in English. Only exact authored quoted dialogue may retain its original language.');
    if (language === 'Korean' && [result.title, result.description].some(text => !/[가-힣]/u.test(text))) throw outputError('Write every shot title and description in Korean; generation prompts stay English.');
    if ([result.title, result.description, result.prompt].some(text => /(.)\1{14,}/u.test(text))) throw outputError('The AI returned repeated filler instead of a usable shot.');
    const referenceIds = directorReferenceIds(item.referenceIds ?? original.referenceIds ?? [], references, true);
    // Inspiration is optional. Production images are prepared after planning.
    if (limits.supportsReferenceImages && references.length && !referenceIds.length) throw outputError('Choose at least one relevant supplied reference for every reference-to-video shot.');
    result.prompt = referencePrompt(result.prompt, referenceIds, references, true);
    if (!story && endingPrompt && original.id === finalShotId && !result.prompt.replace(/\s+/g, ' ').toLowerCase().includes(endingPrompt.replace(/\s+/g, ' ').toLowerCase())) {
      result.prompt += '\nFinal outcome: ' + endingPrompt;
      if (result.prompt.length > 4000) throw outputError('Shorten the final shot directions to leave room for the confirmed story outcome.');
    }
    const shot = { ...result, ...normalizeDirectorShotStructure(item, story, true), duration: fixedDurations ? duration : Math.round(duration * 100) / 100, connection: item.connection, sourceId: original.sourceId || '', lastSourceId: original.lastSourceId || '', referenceIds,
      ...(original.generatedReferenceIds ? { generatedReferenceIds: [...original.generatedReferenceIds] } : {}) };
    if (story) {
      if (limits.noSpeech && shot.dialogue.length) throw outputError('The supplied story forbids speech. Return dialogue:[]; ambience, effects and instrumental music remain allowed.');
      try { shot.camera = normalizeDirectorCamera(item.camera, shot, story); } catch (error) { throw outputError(error.message); }
      try {
        const continuity = normalizeDirectorShotContinuity(item.continuity, shot, story, { output: true, previousShot: previous,
          verifiedTimedParticipantIds: verifiedTimedParticipantIds.get(original.id) || [], verifiedTimedStart: verifiedTimedStarts.get(original.id),
          sourceOwnedPropPresence: sourceOwnedPropPresence.get(original.id) === true });
        if (continuity) {
          shot.continuity = continuity;
          shot.startState = directorContinuityStateText(continuity.start, { characterIds: shot.characterIds });
          shot.endState = directorContinuityStateText(continuity.end, { characterIds: shot.characterIds });
          directorText(shot.startState, DIRECTOR_DERIVED_TEXT_LIMITS.state, 'complete opening continuity state', true, true); directorText(shot.endState, DIRECTOR_DERIVED_TEXT_LIMITS.state, 'complete ending continuity state', true, true);
          shot.continuity.stateDigest = directorContinuityStateDigest(shot);
        }
      } catch (error) { throw outputError(error.message); }
      shot.prompt = directorStructuredShotPrompt(shot, story, { style: limits.directorStyle || '', noSpeech: limits.noSpeech === true, audioEnabled: limits.audioEnabled !== false, spokenLanguage: limits.spokenLanguage || 'English',
        finalOutcome: original.id === finalShotId ? endingPrompt : '' });
      directorText(shot.prompt, DIRECTOR_DERIVED_TEXT_LIMITS.prompt, 'complete compiled shot prompt', true, true);
      shot.promptProvenance = directorPromptProvenance(item.prompt, shot.prompt);
      // New English AI cards display the admitted action, never an additional
      // narrative from the model's discarded full-prompt draft. Manual cards
      // and localized descriptions retain their author's existing prose.
      if (language === 'English') shot.description = sourceAction || (shot.action.length <= 1400 ? shot.action : 'This shot performs the complete action in its shot direction.');
    }
    previous = shot;
    return shot;
  });
  let appliedCommentIds;
  if (comments) {
    const allowed = new Set(comments.map(comment => comment.id));
    if (!Array.isArray(value.appliedCommentIds) || value.appliedCommentIds.some(id => !allowed.has(id)) || new Set(value.appliedCommentIds).size !== value.appliedCommentIds.length) throw outputError('Identify only the supplied comments that were successfully applied.');
    appliedCommentIds = value.appliedCommentIds;
  }
  return { shots, ...(comments ? { appliedCommentIds } : {}) };
}
export function normalizeDirectorShotStructure(item, story, output = false, { sourceStory = story } = {}) {
  const invalid = message => { throw output ? outputError(message) : fail(400, message); };
  const result = {}, sourceAction = canonicalNarrativeAction(item, sourceStory), sourceDialogue = canonicalNarrativeDialogue(item, sourceStory);
  for (const [key, max] of Object.entries({ beatId: 200, startState: 1200, action: 1600, endState: 1200, locationId: 200 })) {
    if (story || item[key] !== undefined) result[key] = directorText(item[key] ?? '',
      key === 'action' && sourceAction ? Math.max(max, sourceAction.length) : ['startState', 'endState'].includes(key) && directorRenderedContinuityStateMatches(item, key) ? DIRECTOR_DERIVED_TEXT_LIMITS.state : max,
      key, Boolean(story && key !== 'locationId'), output).trim();
  }
  if (story && output && ['startState', 'action', 'endState'].some(key => !/[A-Za-z]{3}/.test(result[key]) || /[\u3131-\uD79D\u4e00-\u9fff]/u.test(result[key]))) invalid('Write the structured opening, action and resulting state in English for video generation.');
  if (story && !story.beats.some(beat => beat.id === result.beatId)) invalid('Use an existing causal story beat for each shot.');
  if (story && result.locationId && !story.locations.some(location => location.id === result.locationId)) invalid('Use a known story location.');
  if (story || item.characterIds !== undefined) {
    const ids = item.characterIds;
    if (!Array.isArray(ids) || ids.length > 16 || new Set(ids).size !== ids.length || ids.some(id => !directorIdentity(id) || story && !story.characters.some(character => character.id === id))) invalid('Use known distinct story characters in each shot.');
    result.characterIds = [...ids];
  }
  if (story || item.dialogue !== undefined) {
    if (!Array.isArray(item.dialogue) || item.dialogue.length > Math.max(12, sourceDialogue?.length || 0)) invalid('Keep at most twelve dialogue lines in a shot.');
    result.dialogue = item.dialogue.map((line, index) => {
      if (!object(line) || typeof line.characterId !== 'string' || line.characterId && (!directorIdentity(line.characterId) || story && !story.characters.some(character => character.id === line.characterId))) invalid('Assign dialogue to a known character or an empty narration identity.');
      const sourceLine = sourceDialogue?.[index];
      const delivery = directorText(line.delivery ?? '', Math.max(400, sourceLine?.delivery.length || 0), 'dialogue delivery', false, output);
      // Standard screenplay voice/offscreen qualifiers are English directions
      // even though punctuation separates their single-letter abbreviations.
      const screenplayVoice = /^(?:V\.?O\.?|O\.?S\.?|O\.?C\.?)$/i.test(delivery.trim());
      if (story && output && delivery && ((!/[A-Za-z]{3}/.test(delivery) && !screenplayVoice) || /[\u3131-\uD79D\u4e00-\u9fff]/u.test(delivery))) invalid('Write dialogue delivery directions in English; keep the spoken words in their intended language.');
      return { characterId: line.characterId, text: directorText(line.text, Math.max(800, sourceLine?.text.length || 0), 'dialogue', true, output), delivery };
    });
  }
  if (story || item.sound !== undefined) {
    if (!object(item.sound)) invalid('Describe the shot ambience, effects and music intent.');
    result.sound = Object.fromEntries(['ambience', 'effects', 'music'].map(key => [key, directorText(item.sound[key] ?? '', 600, 'sound ' + key, false, output)]));
    if (story && output && Object.values(result.sound).some(value => value && (!/[A-Za-z]{3}/.test(value) || /[\u3131-\uD79D\u4e00-\u9fff]/u.test(value)))) invalid('Write sound generation directions in English, or leave them empty.');
  }
  return result;
}
export function normalizeDirectorPlan(value, references = [], materials = {}, project, options = {}) {
  if (value === null) return null;
  if (options.externalEditorial && project?.authoring?.mode !== 'external-mcp') throw fail(400, 'External editorial timing belongs only to the saved external authoring owner.');
  if (!object(value) || !Array.isArray(value.shots) || !value.shots.length || value.shots.length > DIRECTOR_LIMITS.maxShots) throw fail(400, 'A Director plan needs 1–96 shots.');
  const result = { title: directorText(value.title ?? '', 180, 'plan title'), synopsis: directorText(value.synopsis ?? '', 2000, 'synopsis'), bible: directorText(value.bible ?? '', 6000, 'continuity bible'), script: directorText(value.script ?? '', 12000, 'generated script'), endingPrompt: directorText(value.endingPrompt ?? '', 900, 'story ending'),
    ...Object.fromEntries(['storyId', 'storyFingerprint'].filter(key => value[key] !== undefined).map(key => [key, directorText(value[key], 200, key)])) };
  const ids = new Set();
  result.shots = value.shots.map((item, index) => {
    if (!object(item)) throw fail(400, 'Enter valid shot details.');
    const id = item.id || 'shot_' + randomUUID();
    if (!directorIdentity(id) || ids.has(id)) throw fail(400, 'Each shot must have a unique saved identity.');
    ids.add(id);
    const scene = item.scene ?? 1;
    if (!Number.isSafeInteger(scene) || scene < 1 || scene > 96) throw fail(400, 'Use a scene number between 1 and 96.');
    if (options.externalEditorial) {
      // An authored edit may reuse a shorter/longer registered source. Native
      // generation still validates its selected recipe's frame limits later.
      if (!Number.isFinite(item.duration) || item.duration <= 0 || item.duration > DIRECTOR_LIMITS.maxTargetSeconds) throw fail(400, 'Use a positive editorial shot duration of at most 1440 seconds.');
    } else if (!Number.isFinite(item.duration) || item.duration < 4 || item.duration > 15) throw fail(400, 'Split each shot into a duration between 4 and 15 seconds.');
    const connection = item.connection ?? 'cut';
    if (!['cut', 'continue'].includes(connection) || index === 0 && connection !== 'cut') throw fail(400, 'The first shot starts with a cut; following shots use cut or continue.');
    for (const key of ['sourceId', 'lastSourceId']) if (item[key] !== undefined && (typeof item[key] !== 'string' || item[key] && !directorIdentity(item[key]))) throw fail(400, 'Choose a saved image identity; paths and URLs are not accepted.');
    const referenceIds = directorReferenceIds(item.referenceIds ?? [], references);
    const generatedReferenceIds = item.generatedReferenceIds || [];
    const materialIds = new Set((materials?.artifacts || []).map(artifact => artifact.id));
    if (!Array.isArray(generatedReferenceIds) || generatedReferenceIds.length > 9 || new Set(generatedReferenceIds).size !== generatedReferenceIds.length || generatedReferenceIds.some(id => !directorIdentity(id) || !materialIds.has(id))) throw fail(400, 'Use generated film materials from this project.');
    const selected = referenceIds.map(id => references.find(reference => reference.id === id));
    const prompt = directorText(item.prompt ?? '', value.simplePlan ? DIRECTOR_DERIVED_TEXT_LIMITS.prompt : directorStructuredPromptCurrent(item) ? DIRECTOR_DERIVED_TEXT_LIMITS.prompt : 4000, 'generation prompt').replace(/<Picture\s+(\d+)>/gi, (span, ordinal) => {
      const reference = selected[Number(ordinal) - 1];
      if (!reference) throw fail(400, 'Each <Picture n> token must correspond to a selected reference image.');
      return `<Reference ${reference.id}>`;
    });
    const sourceAction = canonicalNarrativeAction(item, project?.story);
    const shot = { id, scene, title: directorText(item.title ?? `Shot ${index + 1}`, 180, 'shot title'), description: directorText(item.description ?? '',
      sourceAction && item.description === sourceAction ? Math.max(1400, sourceAction.length) : 1400, 'shot description'), prompt,
      ...normalizeDirectorShotStructure(item, undefined, false, { sourceStory: project?.story }), duration: item.duration, connection, sourceId: item.sourceId || '', lastSourceId: item.lastSourceId || '', referenceIds, ...(generatedReferenceIds.length ? {generatedReferenceIds} : {}) };
    const storedTimelineShot = project?.plan?.shots?.find(previous => previous.id === id);
    const timelineReceipt = options.automaticTimelineAuthority ? item.timelineProvenance : storedTimelineShot?.timelineProvenance;
    // Only the internal compiled result, or an unchanged known saved receipt,
    // proves participants that exist between the physical START/END boundaries.
    const trustedTimeline = object(item.timeline) && project?.story && timelineReceipt && directorStructuredPromptCurrent(item)
      && (options.automaticTimelineAuthority || isDeepStrictEqual(item.timelineProvenance, timelineReceipt))
      && directorTimelineCurrent({ ...item, timelineProvenance: timelineReceipt }, { authorityDigest: directorTimelineAuthorityDigest(project, item) });
    try {
      if (item.camera !== undefined) {
        const stored = project?.plan?.shots?.find(previous => previous.id === id), focus = item.camera?.focusEntityId;
        const previouslyVisible = stored && [...(stored.characterIds || []), stored.locationId].includes(focus);
        const nowVisible = [...(shot.characterIds || []), shot.locationId].includes(focus);
        // A retained camera cannot focus an entity removed through the cast or
        // location editor. Clear only that unchanged stored focus; newly
        // supplied invalid choices still fail the normal camera validation.
        const camera = focus && focus === stored?.camera?.focusEntityId && previouslyVisible && !nowVisible
          ? { ...item.camera, focusEntityId: '' } : item.camera;
        shot.camera = normalizeDirectorCamera(camera, shot, project?.story);
      }
      const provenance = normalizeDirectorPromptProvenance(item.promptProvenance, prompt);
      if (provenance) shot.promptProvenance = provenance;
      if (item.continuity !== undefined) shot.continuity = normalizeDirectorShotContinuity(item.continuity, shot, project?.story,
        { verifiedTimedParticipantIds: trustedTimeline ? directorTimedParticipantIds(item.timeline) : [] });
    } catch (error) { throw fail(400, error.message); }
    if (item.timeline !== undefined) {
      if (!object(item.timeline)) throw fail(400, 'Keep a valid saved time-ranged direction object.');
      shot.timeline = structuredClone(item.timeline);
      if (trustedTimeline && directorTimelineCurrent({ ...shot, timelineProvenance: timelineReceipt }, { authorityDigest: directorTimelineAuthorityDigest(project, shot) }))
        shot.timelineProvenance = structuredClone(timelineReceipt);
    }
    if (directorStructuredPromptCurrent(shot) && project?.story && ['startState', 'action', 'endState'].every(key => shot[key]?.trim())) {
      const noSpeech = directorNoSpeech(project);
      if (noSpeech) shot.dialogue = [];
      shot.prompt = directorStructuredShotPrompt(shot, project.story, { style: project.style || '', noSpeech, audioEnabled: project.videoSettings?.generateAudio !== false, spokenLanguage: project.spokenLanguage || 'English',
        finalOutcome: index === value.shots.length - 1 ? project.story.endingPrompt : '' });
      directorText(shot.prompt, DIRECTOR_DERIVED_TEXT_LIMITS.prompt, 'complete compiled shot prompt', true);
      shot.promptProvenance = directorPromptProvenance(shot.promptProvenance.rawPrompt, shot.prompt);
    }
    const cameraAuthority = normalizeDirectorCameraAuthority(item, shot, project, options);
    if (cameraAuthority) shot.cameraAuthority = cameraAuthority;
    return shot;
  });
  if (value.review && object(value.review)) result.review = structuredClone(value.review);
  if (value.progressReview && object(value.progressReview)) result.progressReview = structuredClone(value.progressReview);
  const simple = normalizeSimplePlanMetadata(value.simplePlan, result, project, { previousPlan: project?.plan, serverIssued: options.serverIssuedSimple === true });
  if (simple) result.simplePlan = simple;
  return result;
}
const creativeRules = `You are a film director planning a complete story, then compiling it into individual short video generation shots. Respect ALL supplied story facts and explicit constraints. Establish a beginning, causal development, and satisfying outcome. A shot must have an initial state, a concrete visible main action and a resulting state; purposeful camera movement supports this progression. Do not substitute vague atmosphere, drifting hair or a slow zoom for the requested action. Preserve character identity, clothing, locations, props, palette and continuity. Do not invent random actors or unrelated events. Each clip lasts 4–15 seconds and contains only physically feasible closely linked developments. 'continue' means the same scene and action follows the previous clip without restarting; 'cut' means a deliberate new composition, time or location. Never assume latent or audio continuity is available. No markdown, no commentary: return the requested JSON.`;
export function directorStoryMessages(project, scaffold, { previous, comments, repair, limits } = {}) {
  return [
    { role: 'system', content: creativeRules + ` Write the title, synopsis, screenplay, continuity bible and scene descriptions in ${project.language}. Write endingPrompt in English as a short, concrete visible final outcome, retaining ALL explicit ending details from the idea or supplied script. The last story scene must reach this outcome; do not stop at approaching the destination or anticipating the action. The bible must name recurring subjects and appearance, locations, style, props and any dialogue/audio rules. Keep the screenplay concise while retaining the whole story. Allocate the beginning, middle and actual completed ending across the available shots; never use all their time on the opening.` },
    { role: 'user', content: JSON.stringify({ idea: project.idea, suppliedScript: project.script, style: project.style, references: referenceContext(project), targetSeconds: project.targetSeconds, ...(limits ? { videoProfileLimits: limits } : {}), allocation: scaffold.map(({ shots, ...scene }) => ({ ...scene, shotCount: shots.length })), ...(previous ? { currentStory: previous, comments, instruction: 'Revise the existing story only to satisfy these global comments. Keep the supplied scene identities and count; do not change unrelated facts.' } : {}), ...(repair ? { correction: repair } : {}) }) },
  ];
}
export function directorShotMessages(project, story, scene, previousShot, { currentShots, comments, automaticFindings, repair, limits, fixedDurations = false, beatShots, finalShotId = story.scenes?.at(-1)?.shots?.at(-1)?.id || '' } = {}) {
  // Material image prompts and source receipts are not motion-writing inputs.
  // Keep the approved narrative intact; project only the current cast/location
  // details, causal outline and preceding state instead of duplicating the
  // entire material bible and scene descriptions in every shot request.
  const select = (value, keys) => Object.fromEntries(keys.filter(key => value?.[key] !== undefined).map(key => [key, value[key]]));
  const stateProse = shot => ['startState', 'endState'].filter(key =>
    !directorContinuityStateCurrent(shot) || !directorRenderedContinuityStateMatches(shot, key));
  const shotFacts = (shot, keys) => {
    const projected = select(shot, keys);
    if (projected.continuity) {
      // Receipt hashes and rendered prose repeat no additional scene fact.
      // Keep every typed actor/prop state and all genuinely authored prose.
      projected.continuity = select(projected.continuity, ['groupId', 'cameraSide', 'start', 'end', 'transitionReason']);
    }
    return projected;
  };
  const localShots = currentShots || [];
  if (currentShots) currentShots = currentShots.map(shot => shotFacts(shot, ['id', 'scene', 'beatId', 'title', ...(shot.description === shot.action ? [] : ['description']),
    ...(directorStructuredPromptCurrent(shot) && ['startState', 'action', 'endState'].every(key => shot[key]?.trim()) ? [] : ['prompt']),
    'duration', 'connection', 'sourceId', 'lastSourceId', 'referenceIds', 'characterIds', 'locationId', ...stateProse(shot), 'action', 'dialogue', 'sound', 'camera', 'continuity']));
  const cast = new Set([...(scene.beat?.characterIds || []), ...localShots.flatMap(shot => shot.characterIds || []), ...(previousShot?.characterIds || [])]);
  const places = new Set([scene.beat?.locationId, ...localShots.map(shot => shot.locationId), previousShot?.locationId].filter(Boolean));
  const related = new Set([...(scene.beat?.referenceIds || []), ...localShots.flatMap(shot => shot.referenceIds || []), ...(previousShot?.referenceIds || []),
    ...(story.characters || []).filter(item => cast.has(item.id)).flatMap(item => item.referenceIds || []),
    ...(story.locations || []).filter(item => places.has(item.id)).flatMap(item => item.referenceIds || [])]);
  const scoped = Boolean(scene.beat);
  const references = (project.references || []).map(reference => ({ ...select(reference, scoped && !related.has(reference.id) ? ['id','label','role'] : ['id','label','role','description']), token: `<Reference ${reference.id}>` }));
  const referenceAnalysis = (project.referenceAnalysis || []).filter(item => !scoped || related.has(item.referenceId))
    .map(item => select(item, ['referenceId','description','subjects','setting','style','uncertainties']));
  const characters = (story.characters || []).map(item => select(item, !scoped || cast.has(item.id) ? ['id','name','appearance','referenceIds'] : ['id','name','referenceIds']));
  const locations = (story.locations || []).map(item => select(item, !scoped || places.has(item.id) ? ['id','name','description','referenceIds'] : ['id','name','referenceIds']));
  const beats = (story.beats || []).map(item => select(item, ['id','title','cause','result','characterIds','locationId','referenceIds','groupId']));
  const groupIds = new Set([scene.beat?.groupId, ...localShots.map(shot => shot.continuity?.groupId), previousShot?.continuity?.groupId].filter(Boolean));
  const continuityContext = story.continuity ? { objective: story.continuity.objective, groups: story.continuity.groups.filter(group => !scoped || groupIds.has(group.id)) } : undefined;
  const requestedGroupIds = new Set(scene.shots.map(shot => story.beats?.find(beat => beat.id === shot.beatId)?.groupId || localShots.find(item => item.id === shot.id)?.continuity?.groupId || scene.beat?.groupId).filter(Boolean));
  const requiredPropIdsByGroup = continuityContext ? Object.fromEntries(story.continuity.groups.filter(group => requestedGroupIds.has(group.id)).map(group => [group.id, group.props.map(prop => prop.id)])) : undefined;
  // A bounded one-shot request is only part of its causal beat. Keep the full
  // allocation visible so the writer does not complete and repeat that event
  // on each call. These are timing/position facts, never invented sub-events.
  const allocated = (beatShots || (!currentShots ? story.scenes?.flatMap(item => item.shots || []) : undefined) || []).filter(shot => shot.beatId === scene.beat?.id);
  const beatAllocation = scene.beat && allocated.length && scene.shots.every(shot => allocated.some(item => item.id === shot.id))
    ? { beatId: scene.beat.id, shots: allocated.map(shot => select(shot, ['id', 'duration'])) } : undefined;
  const requestedShotProgress = beatAllocation ? scene.shots.map(shot => {
    const positionInBeat = allocated.findIndex(item => item.id === shot.id) + 1, lastInBeat = positionInBeat === allocated.length;
    return { id: shot.id, beatId: scene.beat.id, positionInBeat, shotsInBeat: allocated.length, lastInBeat,
      endpointRequirement: lastInBeat ? 'complete-beat-result' : 'intermediate-state', ...(lastInBeat ? { requiredEndState: scene.beat.result } : {}) };
  }) : undefined;
  const revisionTiming = fixedDurations ? 'The app owns the requested shot durations: retain each allocated duration exactly, including decimal places. Fit or simplify action and dialogue to that duration; do not extend, shorten, round or redistribute time while correcting continuity.' : `Each duration remains within the video profile's ${limits?.minSeconds ?? 4}–${limits?.maxSeconds ?? 15} second limits.`;
  const revisionDraft = 'A currentShots.prompt, when present, is authored whole-prompt direction: preserve its facts in the revised action, spatial states, camera and audio; it is never discarded AI source prose. ' + (continuityContext ? 'Write a new source draft of at most 35 words, with only this action and camera; the complete revised states and ledger carry the admitted facts. Never copy a long compiled prompt or duplicate its spatial paragraphs into the source draft. ' : '');
  const previousState = previousShot ? shotFacts(previousShot, ['id','beatId','duration','connection','characterIds','locationId','referenceIds',...stateProse(previousShot),'action','dialogue','sound','camera','continuity',
    ...(['startState','action','endState'].every(key => previousShot[key]?.trim()) ? [] : ['description','prompt'])]) : null;
  return [
    { role: 'system', content: creativeRules + ` Titles and descriptions are in ${project.language}. EVERY generation prompt must be complete English prose (except exact dialogue already quoted in the supplied story). Translate instructions and identity details, not just camera words. The app compiles the runtime prompt from structured startState/action/endState, scoped identities/place/style, dialogue/sound and the dedicated camera choices. Your prompt is kept only as a source draft. Description and source prompt must describe exactly this shot's structured action; never advance a later beat or add a future action. Choose camera shotSize/angle/movement and focusEntityId only; camera framing cannot introduce story actions. Return structured startState, action and endState explaining each progression, stable beatId/characterIds/locationId, dialogue lines assigned to characterId and sound ambience/effects/music intent. startState, action, endState, sound and dialogue delivery are ENGLISH video generation directions, even when titles and descriptions are Korean. dialogue text retains the exact intended spoken language. These structured fields and the English generation prompt must agree. Carry the prior endState into the next startState, or explicitly explain a cut/time/location transition; never restart an already completed action. Include actual dialogue and important sound instructions in the prompt when audioEnabled; use empty dialogue when the story is silent.${directorNoSpeech(project) ? ' The supplied brief explicitly forbids speech: return dialogue:[] and no talking, narration or voice-over. Ambient sounds, effects and instrumental music remain allowed.' : ''} Preserve actual image identities: image sources are assigned by the user, never invent image IDs. Select referenceIds only from the supplied references and only those relevant to this shot. Use the supplied <Reference id> token when naming the matching subject, place, style or prop in its prompt; never invent reference IDs or select the entire list without a reason. Only reference observed data marked in referenceAnalysis comes from image pixels; user descriptions alone are not visual observations.${limits?.supportsReferenceImages && references.length ? ' This profile renders separate reference-based clips. Logical continue may carry the previous action and state; the application compiles physical reference cuts with shared generated film materials. Select relevant inspiration IDs for narrative grounding. Do not promise native last-frame or audio continuation.' : ''}` },
    { role: 'user', content: JSON.stringify({ style: project.style, references, referenceAnalysis, title: story.title, synopsis: story.synopsis, bible: story.bible, screenplay: story.script, characters, locations, beats,
      ...(continuityContext ? { continuityContext, requiredPropIdsByGroup, continuityInstruction: 'Use the current beat groupId. In BOTH continuity.start.props and continuity.end.props return exactly ONE complete state for EVERY ID in requiredPropIdsByGroup[groupId], including unchanged, hidden, offscreen or nonexistent props. Never omit an end prop or assume it stayed unchanged. Each state needs exists/location/ownerId/visibility. ownerId means the actor physically holding, carrying or wearing the prop, never legal ownership; empty means unheld. Picking up an unattached whole object ends with ownerId set to the actor and location at their hands/body. Contact or movement of an attached part preserves its support and does not imply carrying the whole fixture. A put-down begins held and ends unheld at its destination. Actor holding poses must agree with the prop ledger. Record changed object placement or arrangement in that object\'s own state, not only in actor.pose; the next shot inherits the consequence rather than reconstructing it from the original portrait. Prop description retains appearance and known attachment/support; the current state determines placement. Give every visible characterId a compact English actor position/facing/travel/pose. Keep values short and concrete; the complete ledger is mandatory. startState/endState are only brief summaries; the app replaces them with full rendered ledger states. For the same group, start inherits the exact previous end even on a cut; never restart the route, reverse screen travel, recreate or move a prop before its action. Carry the shared camera side of the fixed action axis. The first opening inherits group prop initialState. New groups and actor entrances need transitionReason describing the visible bridge. Progress toward the objective and a concrete changed endpoint, not generic walking or atmospheric prose. Source prompt is brief; the app renders full spatial states and camera into runtime directions.' } : {}),
      audioEnabled: project.videoSettings?.generateAudio !== false, ...(story.endingPrompt ? { endingPrompt: story.endingPrompt, finalShotId, endingInstruction: 'The finalShotId must visibly reach this confirmed completed outcome, including its full ending state. Its wording may differ; the compiler adds the canonical endingPrompt when needed. Earlier shots develop toward it without repeating the final action. Match the final structured endState to the confirmed outcome rather than contradicting it.' } : {}), ...(limits ? { videoProfileLimits: Object.fromEntries(Object.entries(limits).filter(([key]) => key !== 'story')) } : {}), ...(!story.beats?.length ? { storyScenes: story.scenes?.map(({ id, title, description }) => ({ id, title, description })) } : {}), currentScene: { id: scene.id, scene: scene.scene, title: scene.title, description: scene.description, beat: scene.beat }, requestedShots: scene.shots,
      ...(beatAllocation ? { beatAllocation, requestedShotProgress, allocationInstruction: 'The full beatAllocation remains authoritative even when requestedShots contains only one shot. Follow each requestedShotProgress position and endpointRequirement. A non-final shot performs a new feasible physical part of the approved beat and ends in an intermediate changed state with the beat result still incomplete. Only the last allocated shot completes requiredEndState, which is the approved beat result. Begin at previousShot.endState, determine what remains unfinished, and never replay a completed part. Split only the existing beat action; do not fabricate extra events, add camera/emotion filler, or perform a later beat early. With one allocated clip, preserve the complete approved beat action and result; staging, English translation and camera cannot replace its event. The full story ending is completed only by finalShotId.' } : {}),
      ...(automaticFindings?.length ? { automaticReview: { provenance: 'generated-preproduction-review', findings: automaticFindings,
        instruction: 'These are fallible automatic findings, not human requests to change the story. Verify their complete evidence against the approved beat and actual states. Repair physical staging while preserving the approved event and result; do not replace a lift with a lowering or invent a future event to accommodate a faulty predecessor. An impossible predecessor must remain a failure.' } } : {}),
      previousShot: previousState, ...(currentShots ? { currentShots, comments, instruction: `Revise only these existing shots to apply the supplied comments. Keep IDs and order, and retain all unaffected details. ${revisionTiming} ${revisionDraft}previousShot.action is already completed context, not this shot's action template. Determine this shot's action and resulting state from currentScene.beat and its allocated position before describing them. Return appliedCommentIds only for comments actually satisfied by these changes; leave unresolvable comments pending.` } : { instruction: 'Return exactly these allocated shot IDs, in this order, using their exact durations. The first shot of the entire story must be a cut. Create varied purposeful shots that carry this causal beat forward; do not spend its time repeating earlier events. previousShot.action is already completed context, not this shot\'s action template. Determine this shot\'s action and resulting state from currentScene.beat and its allocated position before describing them. ' + (continuityContext ? 'Write a source prompt of at most 35 words and one brief start/end summary; spend output on the complete continuity ledger and one concrete action, without duplicating spatial paragraphs. ' : 'Write concise directions: roughly 100–180 words per English generation prompt, compact state fields, ') + 'Use only necessary sound/dialogue. Do not fill schema character limits with repeated narrative or material-image descriptions.' }), ...(repair ? { correction: repair } : {}) }) },
  ];
}
