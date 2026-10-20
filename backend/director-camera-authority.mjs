import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { directorNarrativeSourceContract, directorNarrativeSourceCameraMovement } from './director-narrative-source.mjs';

const clone = value => structuredClone(value);
const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().filter(key => value[key] !== undefined).map(key => [key, canonical(value[key])])) : value;
const digest = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const textDigest = value => createHash('sha256').update(value || '').digest('hex');
const sourceKeys = ['title', 'synopsis', 'bible', 'script', 'productionScript', 'endingPrompt', 'characters', 'locations'];
const humanKeys = ['idea', 'script', 'style', 'language', 'spokenLanguage', 'references', 'referenceAnalysis', 'creativeOutline', 'comments'];
const shotKeys = ['id', 'beatId', 'title', 'action', 'dialogue', 'sound', 'duration', 'connection', 'locationId', 'characterIds',
  'startState', 'endState', 'continuity', 'camera', 'prompt', 'promptProvenance'];
const select = (value, keys) => Object.fromEntries(keys.filter(key => value?.[key] !== undefined).map(key => [key, value[key]]));
const structuredPrompt = shot => shot?.promptProvenance?.version === 1 && shot.promptProvenance.source === 'structured-ai'
  && shot.promptProvenance.promptDigest === textDigest(shot.prompt);
const cameraWords = /\bcamera\b|\b(?:zoom(?:s|ing)?|pan(?:s|ning)?|tilt(?:s|ing)?|tracking|orbit(?:s|ing)?|static|fixed|locked[- ]off|slow-push-in|slow-pull-out|pan-left|pan-right|tilt-up|tilt-down)\b|\b(?:no|without)\s+movement\b/iu;
function humanCameraDirection(project) {
  return [project.idea, project.script, project.style,
    ...(project.references || []).flatMap(reference => [reference.label, reference.description]),
    ...(project.comments || []).map(comment => comment.text)].some(text => typeof text === 'string' && cameraWords.test(text));
}
function authority(project, shot) {
  const story = project?.story;
  return { human: { ...select(project, humanKeys), spokenLanguage: project?.spokenLanguage || 'English' }, narrative: select(story, sourceKeys),
    event: story?.beats?.find(beat => beat.id === shot.beatId),
    generatedEvent: story?.storyboard?.generatedEvents?.find(beat => beat.id === shot.beatId),
    productionSource: story?.storyboard?.productionSource,
    range: story?.storyboard?.sourceRanges?.find(range => range.eventId === shot.beatId) };
}
function sourceContract(project, shot) {
  const story = project?.story, beat = story?.beats?.find(event => event.id === shot.beatId);
  const original = story?.storyboard?.generatedEvents?.find(event => event.id === shot.beatId);
  const range = story?.storyboard?.sourceRanges?.find(range => range.eventId === shot.beatId);
  if (story?.pipeline !== 'narrative-first-v1' || !beat || !original || !isDeepStrictEqual(beat, original)
    || shot.action !== beat.description || !range || humanCameraDirection(project)
    || (project.comments || []).some(comment => !comment.status || comment.status === 'pending')) return undefined;
  try {
    const contract = directorNarrativeSourceContract(project, range);
    return contract.actionOwned && contract.actionText === shot.action ? contract : undefined;
  } catch { return undefined; }
}
function horizontalPanEvidence(contract) {
  if (!contract || directorNarrativeSourceCameraMovement(contract)) return undefined;
  const action = contract.actionText;
  if ([...action.matchAll(/\bcamera\b/giu)].length !== 1) return undefined;
  const sentences = action.split(/\r?\n/u).flatMap(line => [...new Intl.Segmenter('en', { granularity: 'sentence' }).segment(line)]
    .map(segment => segment.segment.trim()));
  const evidence = sentences.find(sentence => /^(?:the\s+)?camera\b/iu.test(sentence));
  if (!evidence || !/^(?:the\s+)?camera\s+(?:(?:slowly|gently|gradually|smoothly|steadily)\s+)?pans?\s+across\b/iu.test(evidence)
    || /["“”‘’]|(?<![\p{L}\p{N}])'|'(?![\p{L}\p{N}])/u.test(evidence)
    || /\b(?:left|right|up|down|not|never|without|unless|if|whether|may|might|could|would|should|then|before|after|instead|or|zoom(?:s|ing)?|tilt(?:s|ing)?|push(?:es|ing)?|pull(?:s|ing)?|track(?:s|ing)?|orbit(?:s|ing)?|moves?|moving)\b/iu.test(evidence)
    || [...evidence.matchAll(/\bpans?\b/giu)].length !== 1) return undefined;
  return evidence;
}
function movementRequirement(project, shot) {
  const contract = sourceContract(project, shot), evidence = horizontalPanEvidence(contract);
  if (evidence && ['pan-left', 'pan-right'].includes(shot.camera?.movement))
    return { kind: 'horizontal-pan', allowedMovements: ['pan-left', 'pan-right'], sourceEvidence: evidence };
  return { kind: 'exact', allowedMovements: [shot.camera?.movement],
    ...(contract && directorNarrativeSourceCameraMovement(contract) ? { sourceEvidence: directorNarrativeSourceCameraMovement(contract).evidence } : {}) };
}

// Only the server's automatic staging compiler creates this receipt. A digest
// is a freshness check, not permission for a save request to mint new authority.
export function directorAutomaticCameraAuthority(project, shot) {
  if (!shot?.camera || !structuredPrompt(shot)) return undefined;
  return { version: 1, source: 'automatic-staging', cameraDigest: digest(shot.camera),
    shotDigest: digest(select(shot, shotKeys)), authorityDigest: digest(authority(project, shot)),
    movement: movementRequirement(project, shot) };
}
export function directorCameraAuthorityCurrent(project, shot, receipt = shot?.cameraAuthority) {
  if (!receipt || receipt.version !== 1 || receipt.source !== 'automatic-staging') return false;
  const current = directorAutomaticCameraAuthority(project, shot);
  return Boolean(current && isDeepStrictEqual(receipt, current));
}
export function directorCameraReviewAuthority(project, shot) {
  const current = directorCameraAuthorityCurrent(project, shot);
  const movement = current ? clone(shot.cameraAuthority.movement) : { kind: 'exact', allowedMovements: [shot?.camera?.movement] };
  return { version: 1, mode: current && movement.kind === 'horizontal-pan' ? 'automatic-horizontal-pan' : 'strict',
    basis: current ? 'current-automatic-staging' : 'explicit-or-unknown', camera: clone(shot?.camera || {}), movement };
}

// Newly generated receipts are admitted only by the internal compile call.
// Normal autosaves can preserve a known receipt, never replace or forge one.
export function normalizeDirectorCameraAuthority(item, shot, project, { automaticCameraAuthority = false } = {}) {
  const saved = project?.plan?.shots?.find(previous => previous.id === shot.id);
  const receipt = automaticCameraAuthority ? item?.cameraAuthority : saved?.cameraAuthority;
  if (!receipt || !automaticCameraAuthority && !isDeepStrictEqual(item?.cameraAuthority, receipt)
    || !directorCameraAuthorityCurrent(project, shot, receipt)) return undefined;
  return clone(receipt);
}
