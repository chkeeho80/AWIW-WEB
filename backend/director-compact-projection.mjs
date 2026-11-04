import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { isH3VideoRecipe } from '../src/composer-video-recipe-family.js';

// This adapter transports written directions. Its digests establish unchanged
// content, never semantic agreement, depicted pixels or execution approval.
export const DIRECTOR_COMPACT_PRODUCT_VERSION = 'compact-boundaries-v1';
const SOURCE = 'server-compact-plan';
const clone = value => structuredClone(value);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const identity = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const canonical = value => Array.isArray(value) ? value.map(canonical) : object(value)
  ? Object.fromEntries(Object.keys(value).filter(key => value[key] !== undefined).sort().map(key => [key, canonical(value[key])])) : value;
const hash = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const promptHash = value => createHash('sha256').update(value).digest('hex');
const invalid = message => Object.assign(new TypeError(message), { code: 'director_compact_projection_invalid', statusCode: 400 });
const fields = (value, names) => Object.fromEntries(names.filter(key => value?.[key] !== undefined).map(key => [key, value[key]]));
function text(value, max, label, required = false) {
  if (typeof value !== 'string' || value.length > max || /[\x00-\x08\x0b\x0c\x0e-\x1f]/u.test(value) || required && !value.trim())
    throw invalid(`Keep a complete bounded ${label}.`);
  return value;
}
function ids(value, known, label, max = 16) {
  if (!Array.isArray(value) || value.length > max || new Set(value).size !== value.length || value.some(id => !identity(id) || !known.has(id)))
    throw invalid(`Use distinct known ${label}.`);
  return [...value];
}
function story(project) {
  const value = project?.story;
  if (!object(value) || !identity(value.id) || !Array.isArray(value.characters) || !Array.isArray(value.locations)
    || !value.locations.length || !Array.isArray(value.beats) || !value.beats.length) throw invalid('Use a complete existing Director story.');
  for (const [key, cap] of Object.entries({ title: 180, synopsis: 2000, bible: 6000, script: 12000, endingPrompt: 900 }))
    text(value[key], cap, `story ${key}`, key === 'script');
  for (const [kind, description] of [['characters', 'appearance'], ['locations', 'description']]) {
    const rows = value[kind];
    if (rows.length > 16 || new Set(rows.map(row => row?.id)).size !== rows.length) throw invalid('Use distinct story identities.');
    for (const row of rows) {
      if (!object(row) || !identity(row.id)) throw invalid('Use known-format story identities.');
      text(row.name, 180, 'identity name', true); text(row[description], 1800, 'identity appearance/place', true);
    }
  }
  return value;
}
// Material preparation may attach image prompts and generated resource IDs.
// Those operations cannot rewrite the creative story or revoke its directions.
function storyDigest(project) {
  const value = story(project);
  return hash({ story: { ...fields(value, ['id', 'title', 'synopsis', 'bible', 'script', 'endingPrompt']),
    characters: value.characters.map(row => fields(row, ['id', 'name', 'appearance'])),
    locations: value.locations.map(row => fields(row, ['id', 'name', 'description'])) },
    authority: fields(project, ['idea', 'script', 'style', 'targetSeconds', 'language', 'spokenLanguage']),
    references: (project.references || []).map(row => fields(row, ['id', 'sourceId', 'label', 'role', 'description'])),
    observations: (project.referenceAnalysis || []).map(row => fields(row, ['referenceId', 'sourceId', 'sha256'])) });
}
function shotFacts(shot) {
  const value = fields(shot, ['id', 'scene', 'beatId', 'title', 'description', 'duration', 'connection', 'startState', 'action', 'endState',
    'characterIds', 'locationId', 'referenceIds', 'dialogue', 'sound', 'camera']);
  // The saved Director shot normalizer trims these three domain fields. Keep
  // their receipt stable through that normalization, without altering the raw
  // written direction or the exact compiled/human-authored prompt.
  for (const key of ['startState', 'action', 'endState']) if (typeof value[key] === 'string') value[key] = value[key].trim();
  return value;
}
const bindingFields = new Set(['contentDigest', 'promptDigest']);
const envelopeFields = new Set(['version', 'source', 'storyId', 'storyContentDigest', 'shotId', 'entryInstruction', 'assignedEvent',
  'startBoundaryId', 'endBoundaryId', 'startState', 'endState', 'intendedChange', 'filmTreatment', 'audioTreatment', 'direction', ...bindingFields]);
const body = envelope => Object.fromEntries(Object.entries(envelope).filter(([key]) => !bindingFields.has(key)));
function contentDigest(shot, envelope) { return hash({ shot: shotFacts(shot), direction: body(envelope) }); }
function validateDirection(direction, shot, project) {
  if (!object(direction) || direction.shotId !== shot.id || !Array.isArray(direction.segments)
    || direction.segments.length < 2 || direction.segments.length > 4
    || Object.keys(direction).some(key => !['shotId', 'segments', 'fulfilledEvent', 'resultingState'].includes(key))) throw invalid('Use the full written compact direction.');
  text(direction.fulfilledEvent, 400, 'actually written event', true);
  text(direction.resultingState, 500, 'actually written reached state', true);
  const knownCast = new Set(story(project).characters.map(row => row.id));
  let cursor = 0;
  for (const segment of direction.segments) {
    if (!object(segment) || Object.keys(segment).some(key => !['start', 'end', 'visual', 'camera', 'sound', 'dialogue'].includes(key))
      || !Number.isFinite(segment.start) || !Number.isFinite(segment.end) || Math.abs(segment.start - cursor) > 1e-5
      || segment.end <= segment.start || segment.end > shot.duration + 1e-5) throw invalid('Retain contiguous complete compact time windows.');
    text(segment.visual, 550, 'timed visible direction', true); text(segment.camera, 220, 'timed camera direction', true);
    text(segment.sound, 250, 'timed audible direction');
    if (!Array.isArray(segment.dialogue) || segment.dialogue.length > 3) throw invalid('Use bounded exact timed dialogue.');
    for (const line of segment.dialogue) {
      if (!object(line) || Object.keys(line).some(key => !['speakerId', 'text', 'delivery'].includes(key))
        || typeof line.speakerId !== 'string' || line.speakerId && !knownCast.has(line.speakerId)) throw invalid('Use known timed speakers or narration.');
      text(line.text, 320, 'exact spoken words', true); text(line.delivery, 150, 'spoken delivery');
    }
    cursor = segment.end;
  }
  if (Math.abs(cursor - shot.duration) > 1e-5) throw invalid('Retain the exact allocated compact duration.');
}
function validateShot(shot, project) {
  const value = story(project), cast = new Set(value.characters.map(row => row.id)), locations = new Set(value.locations.map(row => row.id));
  if (!object(shot) || !identity(shot.id) || !Number.isInteger(shot.scene) || shot.scene < 1 || shot.scene > 96
    || !Number.isFinite(shot.duration) || shot.duration < 4 || shot.duration > 15 || !['cut', 'continue'].includes(shot.connection)
    || !value.beats.some(beat => beat.id === shot.beatId) || !locations.has(shot.locationId)) throw invalid('Use a current bounded Director shot.');
  ids(shot.characterIds, cast, 'shot cast'); ids(shot.referenceIds, new Set((project.references || []).map(row => row.id)), 'source references', 9);
  for (const [key, cap] of Object.entries({ title: 180, description: 1400, action: 1600, startState: 1200, endState: 1200 }))
    text(shot[key], cap, key, true);
}
function validateEnvelope(envelope, shot, project) {
  validateShot(shot, project);
  if (!object(envelope) || Object.keys(envelope).some(key => !envelopeFields.has(key)) || envelope.version !== DIRECTOR_COMPACT_PRODUCT_VERSION
    || envelope.source !== SOURCE || envelope.storyId !== project.story.id || envelope.shotId !== shot.id
    || !identity(envelope.startBoundaryId) || !identity(envelope.endBoundaryId)
    || !/^[a-f0-9]{64}$/.test(envelope.storyContentDigest || '')) throw invalid('Use server-bound compact direction metadata.');
  for (const [key, cap] of Object.entries({ entryInstruction: 300, assignedEvent: 500, startState: 500, endState: 500,
    intendedChange: 300, filmTreatment: 500, audioTreatment: 300 })) text(envelope[key], cap, key, key !== 'audioTreatment');
  if (envelope.assignedEvent.trim() !== shot.action.trim() || envelope.startState.trim() !== shot.startState.trim() || envelope.endState.trim() !== shot.endState.trim())
    throw invalid('Keep the unchanged shared compact event and boundaries.');
  validateDirection(envelope.direction, shot, project);
}
export function directorCompactDirectionCurrent(shot, project) {
  try {
    const envelope = shot?.compactDirection; validateEnvelope(envelope, shot, project);
    return envelope.storyContentDigest === storyDigest(project) && envelope.contentDigest === contentDigest(shot, envelope)
      && typeof shot.prompt === 'string' && envelope.promptDigest === promptHash(shot.prompt);
  } catch { return false; }
}

// Clients can retain a trusted predecessor but cannot issue or replace one.
// Edits keep the original receipt as stale history; Current() then returns false.
export function normalizeDirectorCompactDirectionEnvelope(candidate, shot, project, { previousShot, serverIssued = false } = {}) {
  if (serverIssued) {
    if (!candidate) return undefined;
    const value = clone(candidate); const withDirection = { ...shot, compactDirection: value };
    if (!directorCompactDirectionCurrent(withDirection, project)) throw invalid('Retain the exact server-issued compact direction binding.');
    return value;
  }
  const previous = previousShot?.compactDirection;
  if (candidate !== undefined && (!previous || !isDeepStrictEqual(candidate, previous))) throw invalid('A client cannot issue or replace compact direction metadata.');
  return previous ? clone(previous) : undefined;
}
function planDigest(plan, metadata) { return hash({ storyId: plan.storyId,
  shots: (plan.shots || []).map(shot => ({ id: shot.id, contentDigest: shot.compactDirection?.contentDigest, promptDigest: shot.compactDirection?.promptDigest })),
  metadata: Object.fromEntries(Object.entries(metadata).filter(([key]) => key !== 'contentDigest')) }); }
export function directorCompactPlanCurrent(plan, project) {
  try {
    const metadata = plan?.compactPlan;
    return metadata?.version === DIRECTOR_COMPACT_PRODUCT_VERSION && metadata.source === SOURCE
      && metadata.review?.advisory === true && metadata.review.semanticApproval === false && metadata.review.pixelApproval === false
      && plan.storyId === project.story?.id && plan.shots.length > 0 && plan.shots.every(shot => directorCompactDirectionCurrent(shot, project))
      && metadata.contentDigest === planDigest(plan, metadata);
  } catch { return false; }
}
export function normalizeDirectorCompactPlanMetadata(candidate, plan, project, { previousPlan, serverIssued = false } = {}) {
  if (serverIssued) {
    if (!candidate) return undefined;
    if (!directorCompactPlanCurrent({ ...plan, compactPlan: candidate }, project))
      throw invalid('Use unchanged compact Plan metadata with an advisory assessment only.');
    return clone(candidate);
  }
  const previous = previousPlan?.compactPlan;
  if (candidate !== undefined && (!previous || !isDeepStrictEqual(candidate, previous))) throw invalid('A client cannot issue or replace compact Plan metadata.');
  return previous ? clone(previous) : undefined;
}
function renderPrompt(project, shot, envelope, { noSpeech = false, audioEnabled = true, finalOutcome = '' } = {}) {
  const value = story(project), names = new Map(value.characters.map(row => [row.id, row.name]));
  const h3 = isH3VideoRecipe(project), language = project.spokenLanguage === 'Korean' ? 'Korean' : 'English';
  const lines = [`Film art direction: ${envelope.filmTreatment}`, `Opening situation: ${envelope.startState}`,
    `Entry and framing: ${envelope.entryInstruction}`, `This clip performs: ${envelope.assignedEvent}`];
  if (audioEnabled && envelope.audioTreatment) lines.push(`Whole-film audio continuity: ${envelope.audioTreatment}`);
  for (const segment of envelope.direction.segments) {
    lines.push(`From ${segment.start} to ${segment.end} seconds: ${segment.visual}`, `Camera: ${segment.camera}`);
    if (audioEnabled && segment.sound) lines.push(`Sound: ${segment.sound}`);
    if (audioEnabled && !noSpeech) for (const line of segment.dialogue) {
      const speaker = line.speakerId ? names.get(line.speakerId) : 'The narrator';
      lines.push(h3 ? `${speaker} says${line.delivery ? ', ' + line.delivery : ''}: <d>[${language}] ${line.text}</d>`
        : `${speaker} says exactly ${JSON.stringify(line.text)}${line.delivery ? ', ' + line.delivery : ''}.`);
    }
  }
  lines.push(`Written event fulfilled: ${envelope.direction.fulfilledEvent}`,
    `Written reached state: ${envelope.direction.resultingState}`,
    `Intended shared result: ${envelope.endState}`);
  if (finalOutcome) lines.push(`Whole-film ending context, not an extra event after this clip: ${text(finalOutcome, 900, 'final outcome')}`);
  if (!audioEnabled) lines.push('Silent clip: no audio, spoken words or vocals.');
  else if (noSpeech) lines.push('No dialogue or narration. Local ambience and instrumental sound only.');
  return text(lines.join('\n'), 16000, 'compiled compact video direction', true);
}
export function directorCompactShotPrompt(project, shot, options = {}) {
  return directorCompactDirectionCurrent(shot, project) ? renderPrompt(project, shot, shot.compactDirection, options) : null;
}
export function directorCompactOpeningPrompt(project, shot) {
  if (!directorCompactDirectionCurrent(shot, project)) return null;
  const envelope = shot.compactDirection, place = story(project).locations.find(row => row.id === shot.locationId);
  return [`One still image at this clip's opening instant.`, `Film art direction: ${envelope.filmTreatment}`,
    `Current shared situation: ${envelope.startState}`, `Entry composition: ${envelope.entryInstruction}`,
    `Location identity: ${place.name}. ${place.description}`,
    'Canonical references supply identity and appearance. The current situation and entry composition determine who is visible and their present pose. This is the ready-to-act opening, before the assigned event.'].join('\n');
}

export function directorCompactProductPlan(result, project) {
  const value = story(project), projection = result?.plan;
  if (result?.status !== 'complete' || result.flow !== DIRECTOR_COMPACT_PRODUCT_VERSION || projection?.version !== DIRECTOR_COMPACT_PRODUCT_VERSION
    || !Array.isArray(projection.shots) || !projection.shots.length || projection.shots.length > 96 || !object(projection.boundaries))
    throw invalid('Adapt a completed written compact Plan, not a missing or partial result.');
  text(projection.filmTreatment, 500, 'film treatment', true); text(projection.audioTreatment, 300, 'film audio treatment');
  const plan = { title: value.title, synopsis: value.synopsis, bible: value.bible, script: value.script, endingPrompt: value.endingPrompt,
    storyId: value.id, ...(value.fingerprint ? { storyFingerprint: value.fingerprint } : {}), shots: [] };
  const seen = new Set(); let total = 0, previous;
  for (const [index, proposed] of projection.shots.entries()) {
    if (!object(proposed) || !identity(proposed.id) || seen.has(proposed.id) || !['opening', 'cut', 'continue'].includes(proposed.transition)
      || index === 0 && proposed.transition !== 'opening' || index > 0 && proposed.transition === 'opening') throw invalid('Keep distinct ordered compact clips and their actual transition.');
    seen.add(proposed.id);
    const start = projection.boundaries[proposed.startBoundaryId], end = projection.boundaries[proposed.endBoundaryId];
    if (!object(start) || start.id !== proposed.startBoundaryId || !object(end) || end.id !== proposed.endBoundaryId
      || start.state !== proposed.startState || end.state !== proposed.endState
      || previous && previous.endBoundaryId !== proposed.startBoundaryId) throw invalid('Retain the same app-shared boundary between adjacent clips.');
    const shot = { id: proposed.id, scene: index + 1, title: proposed.title, description: proposed.storyEvent, action: proposed.storyEvent,
      beatId: value.beats.find(beat => beat.id === proposed.beatId)?.id || value.beats[0].id,
      duration: proposed.duration, connection: proposed.transition === 'opening' ? 'cut' : proposed.transition,
      startState: proposed.startState, endState: proposed.endState, characterIds: clone(proposed.castIds), locationId: proposed.locationId,
      referenceIds: clone(proposed.referenceIds), sourceId: '', lastSourceId: '', dialogue: [], sound: { ambience: '', effects: '', music: '' } };
    validateShot(shot, project); validateDirection(proposed.direction, shot, project);
    for (const segment of proposed.direction.segments) for (const line of segment.dialogue)
      shot.dialogue.push({ characterId: line.speakerId, text: line.text, delivery: line.delivery });
    if (shot.dialogue.length > 12) throw invalid('Keep at most twelve exact allocated dialogue lines.');
    const envelope = { version: DIRECTOR_COMPACT_PRODUCT_VERSION, source: SOURCE, storyId: value.id, storyContentDigest: storyDigest(project),
      shotId: shot.id, entryInstruction: proposed.connection, assignedEvent: proposed.storyEvent,
      startBoundaryId: proposed.startBoundaryId, endBoundaryId: proposed.endBoundaryId, startState: proposed.startState, endState: proposed.endState,
      intendedChange: proposed.change, filmTreatment: projection.filmTreatment, audioTreatment: projection.audioTreatment, direction: clone(proposed.direction) };
    validateEnvelope(envelope, shot, project);
    shot.prompt = renderPrompt(project, shot, envelope);
    envelope.promptDigest = promptHash(shot.prompt); envelope.contentDigest = contentDigest(shot, envelope); shot.compactDirection = envelope;
    plan.shots.push(shot); total += shot.duration; previous = proposed;
  }
  if (!Number.isFinite(project.targetSeconds) || Math.abs(total - project.targetSeconds) > 1e-5) throw invalid('Retain the complete requested film duration.');
  const assessment = result.review || projection.review || null;
  plan.compactPlan = { version: DIRECTOR_COMPACT_PRODUCT_VERSION, source: SOURCE,
    filmTreatment: projection.filmTreatment, audioTreatment: projection.audioTreatment, boundaries: clone(projection.boundaries),
    review: { advisory: true, semanticApproval: false, pixelApproval: false, status: assessment ? 'complete' : 'unavailable',
      assessment: assessment ? clone(assessment) : null } };
  plan.compactPlan.contentDigest = planDigest(plan, plan.compactPlan);
  return plan;
}
