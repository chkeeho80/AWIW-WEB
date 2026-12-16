import { createHash } from 'node:crypto';
import { directorContinuityOpeningText, directorContinuityStateCurrent, directorStructuredPromptCurrent, directorRenderedContinuityStateMatches, directorCameraVisibleActorIds, directorTimelineCurrent } from './director-shot-contract.mjs';
import { directorNarrativeSourceContract } from './director-narrative-source.mjs';
import { directorOpeningRequirementFingerprint } from './director-opening-requirements.mjs';
import { directorProductionSourceAuthority, directorWithProductionReadSnapshot, directorProductionSnapshotRead } from './director-production-source.mjs';
import { fail as appFail } from './app-error.mjs';

const clone = value => structuredClone(value);
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const fail = message => appFail(409, message, 'director_material_plan_required');
const sameIds = (a = [], b = []) => a.length === b.length && a.every((id, index) => id === b[index]);
const DEFAULT_STYLE = 'Cinematic naturalistic imagery, coherent lighting and color palette, consistent film art direction.';
// Visual admission evolves independently from native image generation inputs.
// Only opening stills require this crop and visible pose observation receipt.
export const DIRECTOR_OPENING_INSPECTION_VERSION = 25;

// Source images remain story inspiration. A film's rendering style comes from
// its explicit brief, never from a different source image for each shot.
export function directorFilmStyle(project) {
  const prompt = project.style?.trim() || DEFAULT_STYLE;
  return { prompt, fingerprint: digest({ version: 1, prompt }), source: project.style?.trim() ? 'project' : 'default' };
}

export function directorOpeningDimensions(project) {
  const targetWidth = project.videoSettings?.width, targetHeight = project.videoSettings?.height;
  if (!Number.isSafeInteger(targetWidth) || !Number.isSafeInteger(targetHeight) || targetWidth <= 0 || targetHeight <= 0) throw fail('Choose the active video width and height before generating shot opening images.');
  // Image Composer's actual compiler accepts 64-pixel increments, 512–2048.
  // Scale the selected video framing into that range, then let its live prepare
  // operation validate the exact profile; never substitute a square default.
  const minimum = Math.max(512 / targetWidth, 512 / targetHeight), maximum = Math.min(2048 / targetWidth, 2048 / targetHeight);
  if (minimum > maximum) throw fail('This video aspect ratio cannot fit the Image Composer dimensions. Choose a supported film frame.');
  const gcd = (a, b) => b ? gcd(b, a % b) : a, unit = gcd(targetWidth, targetHeight), unitWidth = targetWidth / unit, unitHeight = targetHeight / unit;
  const widthStep = 64 / gcd(unitWidth, 64), heightStep = 64 / gcd(unitHeight, 64), step = widthStep * heightStep / gcd(widthStep, heightStep);
  const low = Math.ceil(Math.max(512 / unitWidth, 512 / unitHeight) / step) * step, high = Math.floor(Math.min(2048 / unitWidth, 2048 / unitHeight) / step) * step;
  if (low <= high) {
    const exact = Math.max(low, Math.min(high, Math.round(unit / step) * step));
    return { targetWidth, targetHeight, width: unitWidth * exact, height: unitHeight * exact };
  }
  const scale = Math.max(minimum, Math.min(maximum, 1));
  return { targetWidth, targetHeight, width: Math.max(512, Math.min(2048, Math.round(targetWidth * scale / 64) * 64)),
    height: Math.max(512, Math.min(2048, Math.round(targetHeight * scale / 64) * 64)) };
}

export function directorMaterialImageSettings(project, task, imageSettings) {
  const framing = task.kind === 'opening' ? directorOpeningDimensions(project) : {};
  return { ...clone(imageSettings), ...(task.kind === 'opening' ? { width: framing.width, height: framing.height } : {}), prompt: task.prompt };
}

export function directorMaterialInspirationReferences(project, task) {
  if (task.kind !== 'character') return [];
  const entity = project.story?.characters?.find(item => item.id === task.entityId);
  return (project.references || []).filter(reference => entity?.referenceIds?.includes(reference.id) && ['auto', 'character'].includes(reference.role) && reference.sourceId)
    .map(reference => ({ ...clone(reference), kind: 'inspiration', environmentId: project.environmentId }));
}

export function directorShotNeedsOpening(project, shot) {
  const index = project.plan?.shots?.findIndex(item => item.id === shot.id) ?? -1, previous = project.plan?.shots?.[index - 1];
  return !(project.materials?.sequential === true && project.recipeId === 'fasth3-omni' && previous
    && shot.connection === 'continue' && directorStructuredPromptCurrent(shot) && directorContinuityStateCurrent(shot)
    && directorContinuityStateCurrent(previous) && shot.continuity.groupId === previous.continuity.groupId
    && shot.locationId === previous.locationId && !/<Reference\s+[^<>]+>|<Picture\s+\d+>/i.test(shot.prompt || ''));
}

export function directorShotMaterialCharacterIds(project, shot) {
  const known = new Set((project.story?.characters || []).map(actor => actor.id)), all = shot?.characterIds || [];
  if (!Array.isArray(all) || new Set(all).size !== all.length || all.some(id => !known.has(id)))
    throw fail('Use confirmed distinct story characters before selecting shot identity materials.');
  // The physical cast ledger can retain an established actor outside this
  // shot's camera. Canonical pictures condition only actual timed appearances,
  // including intermediate reveals/entrances, not just the opening boundary.
  // Authored or stale contracts retain their complete explicit selection.
  if (project.story?.manualStoryEdit === true || !directorStructuredPromptCurrent(shot)
    || !directorContinuityStateCurrent(shot) || !directorTimelineCurrent(shot)) return [...all];
  const visible = new Set();
  for (const segment of shot.timeline.segments) {
    const ids = segment.camera?.framedActorIds;
    if (!Array.isArray(ids) || new Set(ids).size !== ids.length || ids.some(id => !all.includes(id)))
      throw fail('Use the complete confirmed timed camera cast before selecting shot identity materials.');
    for (const id of ids) visible.add(id);
  }
  return all.filter(id => visible.has(id));
}

export function directorOpeningCharacterIds(project, shot) {
  const known = new Set((project.story?.characters || []).map(actor => actor.id)), all = shot?.characterIds || [];
  if (!Array.isArray(all) || new Set(all).size !== all.length || all.some(id => !known.has(id))) throw fail('Use confirmed distinct story characters before preparing a shot opening.');
  // A generated opening depicts one boundary, while a video may reveal or
  // introduce another actor later. Manual/whole-prompt authoring retains its
  // original visible-cast authority instead of using a stale typed ledger.
  if (!directorStructuredPromptCurrent(shot) || !directorContinuityStateCurrent(shot)) return [...all];
  const actors = shot.continuity?.start?.actors;
  if (!Array.isArray(actors)) throw fail('Use the complete typed START actor list before preparing an automatic shot opening.');
  const ids = actors.map(actor => actor?.id);
  if (new Set(ids).size !== ids.length || ids.some(id => !known.has(id) || !all.includes(id))) throw fail('Every opening START actor must be a known distinct member of the shot cast.');
  return shot.camera?.frameCast ? directorCameraVisibleActorIds(shot, 'start') : ids;
}

export function directorOpeningCamera(project, shot) {
  if (!shot.camera) return undefined;
  const camera = clone(shot.camera), visible = directorOpeningCharacterIds(project, shot);
  if (directorStructuredPromptCurrent(shot) && directorContinuityStateCurrent(shot) && camera.focusEntityId
    && camera.focusEntityId !== shot.locationId && !visible.includes(camera.focusEntityId)) {
    if (!(shot.characterIds || []).includes(camera.focusEntityId)) throw fail('Focus the opening camera only on a known shot actor or its current location.');
    // The full video camera choice is retained in the shot. An actor who only
    // appears at END is not an instruction to include them in the first still.
    camera.focusEntityId = '';
  }
  return camera;
}

// Keep the complete current action as temporal authority, without guessing a
// pose from individual words. Only a source-bound screenplay passage may add
// its original prose; a manual whole prompt never inherits this auto context.
export function directorOpeningActionAuthority(project, shot) {
  if (!directorStructuredPromptCurrent(shot) || !directorContinuityStateCurrent(shot)) return undefined;
  const currentAction = typeof shot.action === 'string' ? shot.action : '';
  const productionSource = directorProductionSourceAuthority(project, shot);
  if (productionSource) return { currentAction, sourcePassage: clone(productionSource.sourceRange) };
  // A stale expanded plan never falls back to the earlier broad story passage.
  if (typeof project.story?.productionScript === 'string') return { currentAction };
  const story = project.story, range = story?.storyboard?.sourceRanges?.find(item => item.eventId === shot.beatId);
  let sourcePassage;
  if (story?.pipeline === 'narrative-first-v1' && range && Number.isSafeInteger(range.startOffset) && Number.isSafeInteger(range.endOffset)
    && range.startOffset >= 0 && range.endOffset >= range.startOffset && typeof story.script === 'string'
    && story.script.slice(range.startOffset, range.endOffset) === range.sourceText) {
    const contract = directorNarrativeSourceContract(project, range);
    if (contract.actionOwned && contract.actionText === currentAction) sourcePassage = clone(range);
  }
  return { currentAction, ...(sourcePassage ? { sourcePassage } : {}) };
}

function openingComposition(camera, characters, location) {
  const crop = { wide: 'A wide opening shot', medium: 'A waist-up medium opening shot', 'close-up': 'A close-up opening shot', 'extreme-close-up': 'An extreme close-up opening shot' };
  const focus = [...characters, ...(location ? [location] : [])].find(entity => entity.id === camera?.focusEntityId);
  return `${crop[camera?.shotSize] || 'One opening still'}${camera?.angle ? ` from ${camera.angle.replaceAll('-', ' ')} view` : ''}${focus ? ` focused on ${focus.name}` : ''}. ${characters.length ? `Show ${characters.map(entity => entity.name).join('; ')}` : 'Show the empty place'}${location ? ` in ${location.name}` : ''}.`;
}

function readableOpeningState(shot, story, visibleIds) {
  const group = story.continuity?.groups?.find(item => item.id === shot.continuity.groupId);
  const actorName = id => story.characters.find(actor => actor.id === id)?.name || id;
  const actors = shot.continuity.start.actors.filter(actor => !visibleIds || visibleIds.includes(actor.id))
    .map(actor => `Actor ${actorName(actor.id)}: position ${actor.position}; facing ${actor.facing}; travel ${actor.travel}; pose ${actor.pose}.`);
  const visible = visibleIds ? new Set(visibleIds) : null;
  const props = shot.continuity.start.props.filter(prop => prop.exists && prop.visibility === 'visible'
    && (!prop.ownerId || !visible || visible.has(prop.ownerId))).map(prop => {
    const description = group?.props?.find(item => item.id === prop.id)?.description || prop.id;
    return `Object ${description}: ${prop.exists ? 'exists' : 'does not exist'}; location ${prop.location}; ${prop.ownerId ? 'physically held/carried/worn by ' + actorName(prop.ownerId) : 'not held or worn by any actor'}; ${prop.visibility}.`;
  });
  return { state: [...(!directorRenderedContinuityStateMatches(shot, 'startState') ? [shot.startState] : []), ...actors, ...props].join('\n'), world: group ? [`Shared scene layout: ${group.layout}`, `Stable action axis: ${group.axis}`,
    `Camera remains on: ${shot.continuity.cameraSide || group.cameraSide}`].join('\n') : '' };
}

function taskDefinitions(project, imageSettings) {
  const story = project.story;
  if (!story) return [];
  const style = directorFilmStyle(project);
  // A narrative bible is useful to the story planner, but diffusion models may
  // depict all its events and cast even when asked for an empty location. Image
  // prompts select only the explicit style and structured visible-state fields.
  const common = `FILM ART DIRECTION: ${style.prompt}`;
  const settingsFingerprint = digest(imageSettings || {}), definitions = [];
  function add(kind, identity, label, description, dependencies = [], identityReferences = [], semanticAuthority) {
    const entityId = kind === 'opening' ? '' : identity, shotId = kind === 'opening' ? identity : '';
    const id = 'material_' + digest([story.id, kind, identity]).slice(0, 24);
    const prompt = [description, common].join('\n');
    const semanticFingerprint = digest({ version: 1, storyId: story.id, kind, identity, prompt, dependencies: dependencies.map(task => task.semanticFingerprint),
      ...(semanticAuthority ? { semanticAuthority } : {}),
      ...(identityReferences.length ? { identityInputs: identityReferences.map(reference => [reference.id, reference.sourceId, project.referenceAnalysis?.find(item => item.referenceId === reference.id && item.sourceId === reference.sourceId)?.sha256 || '']) } : {}) });
    const dependencyIds = dependencies.map(task => task.artifact?.id).filter(Boolean);
    const fingerprint = digest({ semanticFingerprint, settingsFingerprint, dependencyIds });
    const candidateArtifact = [...(project.materials?.artifacts || [])].reverse().find(item => item.taskId === id && item.fingerprint === fingerprint
      && item.sourceId && item.environmentId === project.environmentId && sameIds(item.dependencyIds, dependencyIds));
    const needsInspection = project.materials?.verificationRequired === true || project.story?.continuity?.version === 1;
    const artifact = candidateArtifact && (!needsInspection || candidateArtifact.inspection?.passed === true && candidateArtifact.inspection.taskFingerprint === fingerprint
      && (kind !== 'opening' || candidateArtifact.inspection.inspectionVersion === DIRECTOR_OPENING_INSPECTION_VERSION
        && (!candidateArtifact.inspection.openingStateGate?.acceptedOpeningEvidence
          || candidateArtifact.inspection.openingStateGate.acceptedOpeningEvidence.requirementFingerprint === directorOpeningRequirementFingerprint(project, project.plan.shots.find(shot => shot.id === identity))))) ? candidateArtifact : null;
    const task = { id, kind, entityId, shotId, role: kind === 'opening' ? 'prop' : kind, label, prompt, semanticFingerprint, fingerprint,
      settingsFingerprint, dependencyIds, dependencyTaskIds: dependencies.map(item => item.id), status: artifact ? 'complete' : 'pending',
      promptId: candidateArtifact?.promptId || null, sourceId: candidateArtifact?.sourceId || null, url: candidateArtifact?.url || '', error: '',
      inspirationReferenceIds: identityReferences.map(reference => reference.id), ...(candidateArtifact ? { candidateArtifact } : {}), ...(artifact ? { artifact } : {}) };
    definitions.push(task); return task;
  }
  const characters = new Map((story.characters || []).map(entity => [entity.id, add('character', entity.id, entity.name,
    `One face-and-upper-body identity portrait of ${entity.name} against a simple empty background. EXACTLY ONE subject: ${entity.name}.\nCANONICAL CHARACTER: ${entity.name}\nComplete story appearance and wardrobe: ${entity.appearance}\nFrame the species-appropriate head and upper body, with a clearly readable face and distinctive visible upper wardrobe. Preserve the observed species, visible face, muzzle, ears, fur or skin, distinctive markings, clothing and age cues. Do not turn an animal into a person or replace the observed face with a generic different animal. Do not assert a specific breed or age that the references do not establish. This portrait supplies identity and visible upper wardrobe; the complete source appearance and each shot's opening state supply whole-body wardrobe, proportions and physical pose. No other people or animals, duplicate subjects, twins, doubles, reflected copies, multiple views, story action, scene sequence or alternate costume.`, [], directorMaterialInspirationReferences(project, { kind: 'character', entityId: entity.id }))]));
  const locations = new Map((story.locations || []).map(entity => {
    // These IDs are assigned by the focused world builder. Older/manual worlds
    // may retain narrative or mixed-style imagePrompt fields, so keep their
    // established description fallback instead of copying those fields.
    const preparedWorld = story.continuity?.groups?.find(group => group.locationId === entity.id
      && group.id === 'world_' + createHash('sha256').update(entity.id).digest('hex').slice(0, 16));
    const prepared = preparedWorld && typeof entity.imagePrompt === 'string' && entity.imagePrompt.trim();
    const visibleProps = prepared ? (preparedWorld.props || []).filter(prop => prop.initialState?.exists === true
      && prop.initialState.visibility === 'visible' && prop.initialState.ownerId === '') : [];
    const description = prepared ? [
      `One EMPTY, unoccupied establishing view of ${entity.name}. ZERO people, animals or cast subjects.`,
      `CANONICAL LOCATION: ${entity.name}`,
      `Prepared empty physical set: ${preparedWorld.layout}`,
      // Generated location directions are the same fixed geometry as the
      // prepared set. State it once, while preserving distinct authored text.
      ...(entity.imagePrompt === preparedWorld.layout ? [] : [`Additional location visual directions: ${entity.imagePrompt}`]),
      `Physical action axis: ${preparedWorld.axis}; camera side: ${preparedWorld.cameraSide}`,
      visibleProps.length ? 'Initially visible set props: ' + visibleProps.map(prop => `${prop.id}: ${prop.description}; at ${prop.initialState.location}`).join('\n')
        : 'No initially visible unowned interaction props are present.',
      'Only the initial empty set exists in this image. Keep hidden, offscreen, nonexistent and actor-owned or worn props absent. Do not show actors, animals, body parts, a story action, future state or future outcome.',
    ].join('\n') : `One EMPTY, unoccupied establishing view of ${entity.name}. ZERO people, animals or cast subjects.\nCANONICAL LOCATION: ${entity.name}\nFixed spatial layout and appearance: ${entity.description}\nReadable architecture, props and lighting. Exclude all people and animals even if the location description mentions them. No story action or future outcome.`;
    return [entity.id, add('location', entity.id, entity.name, description, [], [], prepared ? { preparedImagePrompt: entity.imagePrompt, world: preparedWorld } : undefined)];
  }));
  const openings = new Map();
  for (const [index, shot] of (project.plan?.shots || []).entries()) {
    if (!directorShotNeedsOpening(project, shot)) continue;
    const framing = directorOpeningDimensions(project);
    if (typeof shot.startState !== 'string' || !shot.startState.trim()) throw fail(`Plan a concrete opening state for ${shot.title || `shot ${index + 1}`} before generating its starting image.`);
    const openingCharacterIds = directorOpeningCharacterIds(project, shot), openingCamera = directorOpeningCamera(project, shot);
    const selectedCharacters = (story.characters || []).filter(entity => openingCharacterIds.includes(entity.id));
    if ((shot.characterIds || []).some(id => !characters.has(id)) || shot.locationId && !locations.has(shot.locationId)) throw fail('Use confirmed story characters and locations in every shot before preparing film images.');
    const location = (story.locations || []).find(entity => entity.id === shot.locationId);
    const previous = project.plan.shots[index - 1];
    const canvas = project.materials?.openingCanvases?.[shot.id], priorTake = project.execution?.shots?.find(item => item.id === previous?.id);
    const actualCanvas = canvas && canvas.ownerId === project.id && canvas.storyId === story.id && canvas.shotId === shot.id
      && canvas.previousShotId === previous?.id && canvas.promptId === priorTake?.promptId && priorTake.status === 'complete'
      && canvas.source?.environmentId === project.environmentId && canvas.source?.id && canvas.artifactId
      ? { id: canvas.artifactId, semanticFingerprint: digest(canvas), artifact: (project.materials.artifacts || []).find(item => item.id === canvas.artifactId) } : null;
    // Automatic production advances actual passed pixels. An explicit batch
    // storyboard can instead use its previous planned still; these sources
    // must never be described to the image model as the same authority.
    const predecessor = actualCanvas?.artifact ? actualCanvas : previous && directorStructuredPromptCurrent(shot) && directorContinuityStateCurrent(shot)
      && directorContinuityStateCurrent(previous) && shot.continuity.groupId === previous.continuity.groupId
      && shot.locationId === previous.locationId ? openings.get(previous.id) : null;
    const dependencies = [...selectedCharacters.map(entity => characters.get(entity.id)), ...(location ? [locations.get(location.id)] : []), ...(predecessor ? [predecessor] : [])];
    const automatic = directorStructuredPromptCurrent(shot) && directorContinuityStateCurrent(shot);
    const actionAuthority = directorOpeningActionAuthority(project, shot);
    const readable = automatic ? readableOpeningState(shot, story, openingCharacterIds) : { state: shot.startState, world: directorContinuityOpeningText(shot, story) };
    // Native prose uses names and physical descriptions; exact IDs and source
    // state remain owned metadata for hashing and the independent pixel QA.
    const sourceSet = story.storyboard?.initialStaging?.sets?.find(set => set.groupId === shot.continuity?.groupId
      && set.locationId === shot.locationId && set.openingSourceRange?.shotId === shot.id
      && set.openingSourceRange.eventId === shot.beatId);
    const compiledOpening = automatic && !story.manualStoryEdit && actionAuthority?.sourcePassage
      && sourceSet?.openingStill?.version === 1 && typeof sourceSet.openingStill.text === 'string'
      && (!previous || previous.continuity?.groupId !== shot.continuity?.groupId) ? sourceSet.openingStill : undefined;
    const openingAuthority = automatic ? { startState: shot.startState, start: clone(shot.continuity.start), ...actionAuthority,
      ...(compiledOpening ? { compiledOpeningStill: clone(compiledOpening) } : {}),
      camera: openingCamera ? Object.fromEntries(['shotSize', 'angle', 'focusEntityId', 'frameCast'].filter(key => openingCamera[key] !== undefined).map(key => [key, openingCamera[key]])) : undefined,
      group: clone(story.continuity?.groups?.find(item => item.id === shot.continuity.groupId)) } : undefined;
    const opening = add('opening', shot.id, `${shot.title || `Shot ${index + 1}`} · opening`, [
      openingComposition(openingCamera, selectedCharacters, location),
      `EXACT VISIBLE CAST COUNT: ${selectedCharacters.length}. ${selectedCharacters.length ? `Planned START identities: ${selectedCharacters.map(entity => entity.name).join('; ')}. Honor START, including explicitly authored reflections or repeated appearances.` : 'Show NO people, animals or cast subjects.'} Stage planned cast without unrelated figures.`,
      `EXACT OPENING STATE: ${readable.state}`,
      // The full source/action remains in openingAuthority for independent
      // inspection. Feeding an entrance, gesture or reveal to a still-image
      // model also depicts that future result at frame zero. Render only the
      // resolved START here; source-specific omissions are repaired by the
      // current-state inspector, rather than illustrating the whole event.
      ...(automatic ? ['Depict this ready-to-act START instant. Portraits supply identity; the stated START supplies the current pose and visible cast.'] : []),
      readable.world,
      selectedCharacters.length ? 'Recurring cast: ' + selectedCharacters.map(entity => `${entity.name}: ${entity.appearance}`).join('\n') : 'No recurring character is visible in this opening.',
      location ? `Location: ${location.name}: ${location.description}` : 'Use only the place established in the opening state.',
      `Film frame: ${framing.targetWidth} by ${framing.targetHeight}; compose for this ${framing.targetWidth > framing.targetHeight ? 'landscape' : framing.targetWidth < framing.targetHeight ? 'portrait' : 'square'} aspect. Generated still frame: ${framing.width} by ${framing.height}.`,
      'SHOT OPENING STILL: one frame at the instant the clip begins, not a storyboard, collage, sequence, upcoming action or later outcome.',
      'Canonical identity portraits supply appearance and identity only. Compose this opening with its own camera crop and current pose. Canonical place images supply the set. Remove any people or animals appearing in the location reference. A subject shown in more than one reference is the same identity, not multiple people.',
      ...(predecessor && !actualCanvas?.artifact ? ['SEQUENTIAL SCENE CANVAS: advance the previous planned still to this exact opening state; preserve its scene, not its old pose. It is not a video endpoint.'] : []),
      ...(actualCanvas?.artifact ? ['ACTUAL DISPLAYED SCENE CANVAS: this is the preceding visually passed take\'s real last displayed frame. Preserve established identity and carried prop state while staging the current opening and its requested camera/location; never restore the original reference pose.'] : []),
    ].filter(Boolean).join('\n'), dependencies, [], { ...(openingAuthority ? { openingAuthority } : {}),
      ...(project.materials?.sequential && index > 0 ? { requiredPreviousShotId: previous.id, displayedEndpoint: actualCanvas?.artifact ? canvas : null } : {}) });
    if (openingAuthority) opening.openingAuthority = openingAuthority;
    if (predecessor) opening.sceneCanvasTaskId = predecessor.id;
    if (project.materials?.sequential && index > 0) opening.requiresActualEndpoint = !actualCanvas?.artifact;
    openings.set(shot.id, opening);
  }
  return definitions;
}

export function directorMaterialTasks(project, { imageSettings = project.materials?.imageSettings, includeComplete = false, shotIds } = {}) {
  let tasks = taskDefinitions(project, imageSettings);
  if (shotIds !== undefined) {
    if (!Array.isArray(shotIds) || !shotIds.length || new Set(shotIds).size !== shotIds.length || shotIds.some(id => !project.plan?.shots?.some(shot => shot.id === id))) throw fail('Choose current shots for material preparation.', 'director_material_scope_invalid');
    const shots = project.plan.shots.filter(shot => shotIds.includes(shot.id)), needed = new Set();
    const characterIds = new Set(shots.flatMap(shot => directorShotMaterialCharacterIds(project, shot)));
    for (const task of tasks) if (task.kind === 'opening' && shotIds.includes(task.shotId)
      || task.kind === 'character' && characterIds.has(task.entityId)
      || task.kind === 'location' && shots.some(shot => shot.locationId === task.entityId)) needed.add(task.id);
    for (let index = tasks.length - 1; index >= 0; index--) if (needed.has(tasks[index].id)) for (const id of tasks[index].dependencyTaskIds) needed.add(id);
    tasks = tasks.filter(task => needed.has(task.id));
  }
  return includeComplete ? tasks : tasks.filter(task => task.status !== 'complete');
}

export function directorCurrentMaterials(project, options = {}) {
  return directorWithProductionReadSnapshot(project, snapshot => Object.keys(options).length
    ? currentMaterialsSnapshot(snapshot, options) : directorProductionSnapshotRead(snapshot, defaultCurrentMaterialsSnapshot));
}
function defaultCurrentMaterialsSnapshot(project) { return currentMaterialsSnapshot(project); }
function currentMaterialsSnapshot(project, options = {}) {
  return directorMaterialTasks(project, { ...options, includeComplete: true }).flatMap(task => task.artifact ? [clone(task.artifact)] : []);
}

export function directorShotMaterialReferences(project, shot, { currentMaterials, ...options } = {}) {
  const current = currentMaterials || directorCurrentMaterials(project, options);
  const characterIds = directorShotMaterialCharacterIds(project, shot);
  const selected = [
    ...(project.story?.characters || []).filter(entity => characterIds.includes(entity.id)).map(entity => current.find(item => item.kind === 'character' && item.entityId === entity.id)),
    current.find(item => item.kind === 'location' && item.entityId === shot.locationId),
    current.find(item => item.kind === 'opening' && item.shotId === shot.id),
  ].filter(Boolean);
  return selected.map(item => ({ id: item.id, sourceId: item.sourceId, label: item.label, role: item.role,
    description: item.description || item.prompt }));
}

export function directorMaterialState(project) {
  return directorWithProductionReadSnapshot(project, snapshot => directorProductionSnapshotRead(snapshot, materialStateSnapshot));
}
function materialStateSnapshot(project) {
  const readyShotIds = [], missingShotIds = [], modes = new Set();
  let current;
  try { current = directorCurrentMaterials(project); }
  catch (error) { if (error.code !== 'director_material_plan_required') throw error; }
  const entities = current ? current.filter(item => item.kind !== 'opening') : directorCurrentMaterials({ ...project, plan: null });
  for (const shot of project.plan?.shots || []) {
    try {
      const opening = (current || directorCurrentMaterials({ ...project, plan: { shots: [shot] } })).find(item => item.kind === 'opening' && item.shotId === shot.id);
      const needsOpening = directorShotNeedsOpening(project, shot);
      const canonicalReady = directorShotMaterialCharacterIds(project, shot).every(id => current?.some(item => item.kind === 'character' && item.entityId === id))
        && (!shot.locationId || current?.some(item => item.kind === 'location' && item.entityId === shot.locationId));
      if (opening || !needsOpening && canonicalReady) { readyShotIds.push(shot.id); modes.add(opening?.conditioning || 'reference'); }
      else missingShotIds.push(shot.id);
    } catch (error) {
      if (error.code !== 'director_material_plan_required') throw error;
      missingShotIds.push(shot.id);
    }
  }
  return { readyShotIds, missingShotIds, readyEntityIds: entities.map(item => item.entityId),
    conditioning: modes.size === 1 ? [...modes][0] : modes.size > 1 ? 'mixed' : 'text' };
}

// Commit a completed artifact separately from the original references and keep
// older versions inspectable. Only opening stills become video starting images.
export function attachDirectorMaterials(project, completed, imageSettings = project.materials?.imageSettings, { verificationRequired = project.materials?.verificationRequired } = {}) {
  const style = directorFilmStyle(project), materials = clone(project.materials || { version: 1, artifacts: [] });
  materials.artifacts ||= [];
  Object.assign(materials, { version: 1, storyId: project.story.id, stylePrompt: style.prompt, styleFingerprint: style.fingerprint,
    imageSettings: clone(imageSettings || {}), ...(verificationRequired ? { verificationRequired: true } : {}) });
  for (const item of completed) {
    if (!item.sourceId || !item.promptId) throw fail('A film material must have a confirmed native job and saved source image.');
    const prior = materials.artifacts.findIndex(artifact => artifact.id === item.id);
    if (prior < 0) materials.artifacts.push(clone(item));
    else if (item.inspection?.passed && materials.artifacts[prior].sourceId === item.sourceId && materials.artifacts[prior].fingerprint === item.fingerprint) materials.artifacts[prior] = clone(item);
  }
  const plan = clone(project.plan), next = { ...project, materials, plan };
  const currentMaterials = directorCurrentMaterials(next);
  for (const shot of plan?.shots || []) {
    const references = directorShotMaterialReferences(next, shot, { currentMaterials }), opening = references.find(reference => materials.artifacts.find(item => item.id === reference.id)?.kind === 'opening');
    shot.generatedReferenceIds = references.map(reference => reference.id);
    if (opening) shot.sourceId = opening.sourceId;
  }
  return { materials, ...(plan ? { plan } : {}) };
}

export function directorMaterialArtifact(project, task, source, { promptId, fileIndex, generationEnvironmentId, settings, conditioningSettings, conditioning = 'text', conditioningReason = '', inspection, createdAt = new Date().toISOString() } = {}) {
  return { id: 'film_' + digest([task.id, task.fingerprint, promptId, source.id]).slice(0, 24), taskId: task.id, kind: task.kind,
    entityId: task.entityId, shotId: task.shotId, role: task.role, label: task.label, prompt: task.prompt, description: task.prompt,
    fingerprint: task.fingerprint, semanticFingerprint: task.semanticFingerprint, settingsFingerprint: task.settingsFingerprint,
    sourceId: source.id, url: source.url || '', promptId, fileIndex, environmentId: project.environmentId, generationEnvironmentId,
    dependencyIds: [...task.dependencyIds], conditioning, conditioningReason, ...(inspection ? { inspection: { ...clone(inspection), taskFingerprint: task.fingerprint } } : {}), createdAt, width: source.width || settings.width || settings.crop?.width,
    height: source.height || settings.height || settings.crop?.height,
    provenance: { version: 1, storyId: project.story.id, styleFingerprint: directorFilmStyle(project).fingerprint,
      settings: clone(settings), ...(conditioningSettings ? { conditioningSettings: clone(conditioningSettings) } : {}),
      ...(task.openingAuthority ? { openingAuthority: clone(task.openingAuthority) } : {}),
      dependencyIds: [...task.dependencyIds], inspirationReferenceIds: (project.references || []).map(reference => reference.id) } };
}
