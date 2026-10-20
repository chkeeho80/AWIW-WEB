import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { DIRECTOR_SHOT_CAMERA_PLANNING_INSTRUCTIONS } from './director-shot-camera-planning.mjs';
import { directorSourceRolesCurrent, directorSourceRolesSchema, directorSourceRolesSourceDigest,
  normalizeDirectorSourceRoles } from './director-source-roles.mjs';

export const DIRECTOR_SHOT_TIMELINE_VERSION = 1;
export const DIRECTOR_FIRST_PICTURE_MAX_LENGTH = 900;
export const DIRECTOR_TIMELINE_PRESENCE = Object.freeze(['in-scene', 'offscreen', 'not-yet-entered', 'exited']);
// Kept independent of the shot compiler, which consumes this pure module.
export const DIRECTOR_TIMELINE_CAMERA_CHOICES = Object.freeze({
  shotSize: ['wide', 'medium', 'close-up', 'extreme-close-up'],
  angle: ['eye-level', 'low-angle', 'high-angle', 'overhead', 'over-shoulder'],
  movement: ['static', 'slow-push-in', 'slow-pull-out', 'pan-left', 'pan-right', 'tracking', 'tilt-up', 'tilt-down', 'orbit'],
});
const actorFields = ['position', 'facing', 'travel', 'pose'];
const propFields = ['exists', 'location', 'ownerId', 'visibility'];
const propCustodyDescription = 'The participant physically holding, carrying or wearing this object; empty for objects resting independently or supporting a participant. Ownership, proximity, touching, sitting or standing on an object does not mean carrying it.';
const sourceRoleInstruction = ' CURRENT.sourceRolePartition binds semantic parts to the complete unchanged sourceCues. established-condition supplies the already-established physical setting, appearance or ongoing state for this whole shot; its sourceWindows value preserves written bookkeeping rather than scheduling a later change. Only performed-event, camera-direction, opening-cue, closing-cue and dialogue consume chronological performance slots. Preserve actual source changes and camera reveals at their assigned windows. Established physical presence permits a framing choice; it never requires a figure to be pictured before an explicit later camera reveal.';
const conciseDirectionInstruction = ' Generated text uses complete compact clauses below capacity. Sound fields supply additional audible ambience/effects/score; visual detail belongs to source/camera. Empty/none retains source audio. Preserve explicit human/source audio, including stylized effects and their visual directions.';
const cameraCropInstruction = input => ' Direct one path to each window-END picture: ' + (cameraViewAuthored(input) ? 'viewInstruction and ' : '')
  + 'typed camera/framed IDs describe that same crop. Select actual visible actors/objects, including partial views; [] is valid. Physical inventory can remain outside the picture; preserve source action/results.';
const creativePictureInstruction = 'First describe each window\'s source-prescribed visible content and change in camera.viewInstruction, then choose the typed camera that shows that picture. Source-established observational contents, environments and visible transformations are depiction material, not invented plot or extra physical cast; an empty actor list still has a picture. Use one complete compact English clause, usually 6–12 words, leaving room below the 120-character ceiling. Preserve fixed actor actions and physical START/END, placement and custody; exact human/source directions take priority. Compatible observable elaboration can communicate source meaning while those physical rows stay unchanged. A theme label alone is not a concrete picture. Empty is valid when source and typed camera already fully describe this window. ';
const cameraViewAuthored = input => !input.physicalSchedule || input.creativeSourceTiming === true;
const visiblePresence = presence => presence === 'in-scene' || presence === 'offscreen';
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const clone = value => structuredClone(value);
const identity = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const fail = (message, output = false) => Object.assign(new Error(message), { statusCode: output ? 422 : 400,
  code: output ? 'director_shot_timeline_invalid_output' : 'director_shot_timeline_invalid_input', ...(output ? { retryableOutput: true } : {}) });
const record = (properties, required = Object.keys(properties)) => ({ type: 'object', additionalProperties: false, properties, required });
const choice = values => ({ type: 'string', enum: values });
const text = (maxLength, required = false) => ({ type: 'string', ...(required ? { minLength: 1 } : {}), maxLength,
  pattern: '^[^"\\\\\\x00-\\x1f]{' + (required ? 1 : 0) + ',' + maxLength + '}$' });
const firstPictureSchema = { type: 'string', minLength: 1, maxLength: DIRECTOR_FIRST_PICTURE_MAX_LENGTH,
  pattern: '^[^\\x00-\\x1f]{1,' + DIRECTOR_FIRST_PICTURE_MAX_LENGTH + '}$',
  description: 'Concise positive natural image prose for exactly the camera-visible ready-to-act first instant, with source time/light/place/static details; no screenplay, IDs or later action.' };
function keys(value, allowed, required, label) {
  if (!plain(value) || Object.keys(value).some(key => !allowed.includes(key)) || required.some(key => !Object.hasOwn(value, key))) throw fail(`Return the complete ${label} using its supplied fields.`, true);
}
function checkedText(value, maximum, label, required = false) {
  if (typeof value !== 'string' || value.length > maximum || /["\\\x00-\x1f]/u.test(value) || required && !value.trim()) throw fail(`Return concise ${label} within ${maximum} characters.`, true);
  return value;
}
function inputContract(input) {
  if (!plain(input) || !Number.isFinite(input.duration) || input.duration < 4 || input.duration > 15
    || !identity(input.locationId) || !Array.isArray(input.characterIds) || new Set(input.characterIds).size !== input.characterIds.length
    || input.characterIds.some(id => !identity(id))) throw fail('Supply the exact supported shot duration, location and distinct current character IDs.');
  const start = input.startingState;
  if (!plain(start) || !Array.isArray(start.actors) || !Array.isArray(start.props)
    || new Set(start.actors.map(actor => actor?.id)).size !== start.actors.length || new Set(start.props.map(prop => prop?.id)).size !== start.props.length) throw fail('Supply complete distinct physical START actors and tracked props.');
  for (const actor of start.actors) if (!identity(actor?.id) || actorFields.some(key => typeof actor[key] !== 'string' || !actor[key].trim())) throw fail('Every physical START actor needs its complete unchanged placement.');
  const actorIds = [...new Set([...input.characterIds, ...start.actors.map(actor => actor.id)])];
  if (input.knownOwnerIds !== undefined && !Array.isArray(input.knownOwnerIds)) throw fail('Supply the complete registered holder list.');
  const ownerIds = [...new Set([...actorIds, ...(input.knownOwnerIds || []), ...start.props.map(prop => prop?.ownerId).filter(Boolean)])];
  if (ownerIds.some(id => !identity(id))) throw fail('Supply exact registered prop-holder identities.');
  for (const prop of start.props) if (!identity(prop?.id) || typeof prop.exists !== 'boolean' || typeof prop.location !== 'string'
    || typeof prop.ownerId !== 'string' || prop.ownerId && !ownerIds.includes(prop.ownerId) || !['visible', 'hidden', 'offscreen'].includes(prop.visibility)) throw fail('Every tracked prop needs its complete original START state.');
  if (!Array.isArray(input.dialogue) || input.dialogue.some(line => !plain(line) || typeof line.characterId !== 'string'
    || line.characterId && !actorIds.includes(line.characterId) || typeof line.text !== 'string' || !line.text.trim() || typeof line.delivery !== 'string')) throw fail('Supply the complete exact allocated dialogue and known speakers.');
  for (const key of ['sourceAction', 'sourcePassage']) if (typeof input[key] !== 'string') throw fail(`Supply the complete ${key} without shortening it.`);
  if (input.sourceCues !== undefined && (!Array.isArray(input.sourceCues) || input.sourceCues.some((cue, index) => !plain(cue)
    || Object.keys(cue).some(key => !['index', 'startOffset', 'endOffset', 'text'].includes(key))
    || cue.index !== index || cue.startOffset !== (index ? input.sourceCues[index - 1].endOffset : 0)
    || !Number.isSafeInteger(cue.endOffset) || cue.endOffset <= cue.startOffset
    || cue.text !== input.sourceAction.slice(cue.startOffset, cue.endOffset))
    || input.sourceCues.length && input.sourceCues.at(-1).endOffset !== input.sourceAction.length))
    throw fail('Supply complete ordered exact current source cues and their original offsets.');
  if (input.sourceSequence !== undefined) {
    const expected = [...(input.sourceCues || []).map(cue => 'cue:' + cue.index), ...input.dialogue.map((_, index) => 'dialogue:' + index)];
    if (!Array.isArray(input.sourceCues) || !Array.isArray(input.sourceSequence)
      || input.sourceSequence.length !== expected.length || input.sourceSequence.some(item => !plain(item)
        || Object.keys(item).length !== 2 || !Object.hasOwn(item, 'kind') || !Object.hasOwn(item, 'index')
        || !Number.isSafeInteger(item.index) || !expected.includes(item.kind + ':' + item.index))
      || new Set(input.sourceSequence.map(item => item.kind + ':' + item.index)).size !== expected.length)
      throw fail('Supply the complete unique source-position sequence of known current cues and dialogue.');
    for (const kind of ['cue', 'dialogue']) {
      const indices = input.sourceSequence.filter(item => item.kind === kind).map(item => item.index);
      if (indices.some((value, index) => value !== index)) throw fail('Keep each source-position sequence in its original cue and dialogue order.');
    }
  }
  if (input.propDefinitions !== undefined && (!Array.isArray(input.propDefinitions) || input.propDefinitions.some(prop => !identity(prop?.id))
    || new Set(input.propDefinitions.map(prop => prop.id)).size !== input.propDefinitions.length)) throw fail('Supply distinct known prop definitions.');
  const newSet = input.newSet !== undefined ? input.newSet === true : input.inheritedStart !== true;
  if (input.newSet !== undefined && typeof input.newSet !== 'boolean' || input.inheritedStart !== undefined && typeof input.inheritedStart !== 'boolean') throw fail('Declare whether the exact physical START is inherited.');
  if (input.physicalSchedule !== undefined && typeof input.physicalSchedule !== 'boolean') throw fail('Declare whether physical staging belongs to the source schedule.');
  if (input.authorOpeningProps !== undefined && (typeof input.authorOpeningProps !== 'boolean'
    || input.authorOpeningProps && (!newSet || input.inheritedStart === true || input.physicalSchedule !== true)))
    throw fail('Author opening props only while preparing a new physical set; inherited physical START remains unchanged.');
  if (input.appOwnedSourceTiming !== undefined && (typeof input.appOwnedSourceTiming !== 'boolean'
    || input.appOwnedSourceTiming && (input.physicalSchedule !== true || !Array.isArray(input.sourceSequence))))
    throw fail('App-owned source timing requires the complete ordered physical source sequence.');
  if (input.creativeSourceTiming !== undefined && (typeof input.creativeSourceTiming !== 'boolean'
    || input.creativeSourceTiming && (input.physicalSchedule !== true || input.appOwnedSourceTiming === true)))
    throw fail('Creative source timing belongs only to an authored physical plan, not an app-owned source timetable.');
  if (input.sourceOwnedPropPresence !== undefined && typeof input.sourceOwnedPropPresence !== 'boolean')
    throw fail('Declare whether source-owned actor presence determines owned prop visibility.');
  if (input.openingStill !== undefined && (!newSet || !plain(input.openingStill) || input.openingStill.version !== 1
    || Object.keys(input.openingStill).some(key => !['version', 'text'].includes(key))
    || typeof input.openingStill.text !== 'string' || !input.openingStill.text.trim() || input.openingStill.text.length > 900
    || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(input.openingStill.text)))
    throw fail('Supply the complete source-owned first still only for its new physical set.');
  if (input.sourceConnection !== undefined && !['cut', 'continue'].includes(input.sourceConnection)) throw fail('Supply only an explicit source connection binding.');
  if (newSet && input.sourceConnection === 'continue') throw fail('A new physical set needs its own opening rather than an inherited frame.');
  if (input.startingPresence !== undefined && (newSet || !plain(input.startingPresence)
    || Object.keys(input.startingPresence).length !== start.actors.length
    || Object.keys(input.startingPresence).some(id => !start.actors.some(actor => actor.id === id))
    || start.actors.some(actor => !['in-scene', 'offscreen'].includes(input.startingPresence[actor.id]))))
    throw fail('Carry the complete current timed presence of exactly the inherited physical START actors.');
  const initialActorPlacements = input.initialActorPlacements;
  if (initialActorPlacements !== undefined) {
    if (!newSet || !plain(initialActorPlacements) || Object.keys(initialActorPlacements).length !== actorIds.length
      || Object.keys(initialActorPlacements).some(id => !actorIds.includes(id)))
      throw fail('Supply source-prepared initial placements for exactly the new-set participants.');
    for (const actor of Object.values(initialActorPlacements)) {
      if (!plain(actor) || Object.keys(actor).length !== actorFields.length + 1
        || Object.keys(actor).some(key => !['presence', ...actorFields].includes(key))
        || !DIRECTOR_TIMELINE_PRESENCE.includes(actor.presence)
        || actorFields.some(key => typeof actor[key] !== 'string' || actor[key].length > { position: 72, facing: 48, travel: 48, pose: 88 }[key]
          || /["\\\x00-\x1f]/u.test(actor[key]) || visiblePresence(actor.presence) && !actor[key].trim()))
        throw fail('Keep each source-prepared initial participant placement complete and within its supported fields.');
    }
  }
  if (input.sourceActorActivation !== undefined && (!plain(input.sourceActorActivation) || !Array.isArray(input.sourceCues)
    || Object.entries(input.sourceActorActivation).some(([id, cueIndices]) => !actorIds.includes(id)
      || !Array.isArray(cueIndices) || new Set(cueIndices).size !== cueIndices.length
      || cueIndices.some(index => !Number.isSafeInteger(index) || !input.sourceCues[index]))))
    throw fail('Bind actor performance onset to exact known CURRENT source cues, with an empty cue list for a later-source stationary hold.');
  const picture = input.sourcePictureTreatment;
  if (picture !== undefined && (!plain(picture) || Object.keys(picture).some(key => !['kind', 'evidence'].includes(key))
    || !['scene', 'fade-to-black'].includes(picture.kind)
    || picture.kind === 'scene' && Object.hasOwn(picture, 'evidence')
    || picture.kind === 'fade-to-black' && (typeof picture.evidence !== 'string' || !picture.evidence.trim()
      || !input.sourceAction.includes(picture.evidence)))) throw fail('Bind the exact current source picture treatment and complete terminal evidence.');
  if (input.sourceRoles !== undefined && (!plain(input.sourceRoles) || !plain(input.sourceRoles.source)
    || !Array.isArray(input.sourceCues) || !directorSourceRolesCurrent({ ...input.sourceRoles.source,
      sourceAction: input.sourceAction, sourceCues: input.sourceCues, sourceSequence: input.sourceSequence,
      sourcePassage: input.sourcePassage, dialogue: input.dialogue }, input.sourceRoles)))
    throw fail('Bind complete normalized source roles to the exact current action, cues, sequence, passage and dialogue with their original source authority.');
  return { actorIds, ownerIds, newSet, start, propIds: start.props.map(prop => prop.id), initialActorPlacements };
}

function sourceRolePartition(input, roles = input.sourceRoles) {
  if (!roles) return undefined;
  return { version: 1, sourceDigest: roles.sourceDigest,
    ...(input.creativeSourceTiming ? { scope: 'creative-visual-cue-roles', semanticApproval: false } : {}),
    cues: roles.cues.map(({ index, startOffset, endOffset, parts }) => ({ index, startOffset, endOffset,
      parts: parts.map(({ startOffset, endOffset, role, evidence }) => ({ startOffset, endOffset, role,
        ...(input.creativeSourceTiming ? { evidence } : {}) })) })) };
}
// Creative prose and separately stored speech do not supply a literal combined
// timetable. Classify the complete visual cues only; the same timing request
// retains all exact dialogue and human directions outside this role projection.
function creativeSourceRoleInput(input, context) {
  return { sourceAction: input.sourceAction, sourceCues: clone(input.sourceCues || []), sourcePassage: input.sourcePassage,
    ...(context?.authority !== undefined ? { humanAuthority: clone(context.authority) } : {}),
    ...(context?.currentScreenplayRange !== undefined ? { sourceRange: clone(context.currentScreenplayRange) } : {}) };
}
const inlineCreativeSourceRoles = input => input.creativeSourceTiming === true && input.sourceCues?.length > 0;
function creativeSourceRolesSchema(input) {
  const schema = directorSourceRolesSchema(creativeSourceRoleInput(input));
  // One cue currently occupies one window. A mixed cue containing a change is
  // performed source as a whole; no source character or clause is discarded.
  for (const [key, cue] of Object.entries(schema.properties.cues.properties))
    schema.properties.cues.properties[key] = cue.oneOf ? cue.oneOf[0] : cue;
  return schema;
}
const creativeRoleReply = roles => ({ cues: Object.fromEntries(roles.cues.map(cue => [String(cue.index), {
  role: cue.parts[0].role, evidence: cue.parts[0].evidence,
}])) });
function creativeRolePartitionCurrent(partition, input, context) {
  try {
    if (!inlineCreativeSourceRoles(input)) return partition === undefined;
    const source = creativeSourceRoleInput(input, context);
    if (!plain(partition) || partition.sourceDigest !== directorSourceRolesSourceDigest(source)
      || !Array.isArray(partition.cues) || partition.cues.some(cue => !Array.isArray(cue?.parts) || cue.parts.length !== 1)) return false;
    const roles = normalizeDirectorSourceRoles({ cues: Object.fromEntries(partition.cues.map(cue => [String(cue.index), {
      role: cue.parts[0].role, evidence: cue.parts[0].evidence,
    }])) }, source);
    return isDeepStrictEqual(partition, sourceRolePartition(input, roles));
  } catch { return false; }
}
function establishedSourceCue(input, index) {
  return input.sourceRoles?.cues[index]?.parts.every(part => part.role === 'established-condition') === true;
}

export function directorShotTimelineRanges(duration) {
  if (!Number.isFinite(duration) || duration < 4 || duration > 15) throw fail('Supply the exact supported shot duration.');
  const boundaries = [0, .2, .5, .8, 1].map(fraction => Math.round(duration * fraction * 1000) / 1000);
  boundaries[4] = duration;
  return boundaries.slice(0, 4).map((startSeconds, index) => ({ index, startSeconds, endSeconds: boundaries[index + 1] }));
}
export function directorCompiledSourceTiming(input) {
  inputContract(input);
  if (!input.appOwnedSourceTiming) return undefined;
  const sequence = input.sourceSequence;
  const terminalCue = item => item.kind === 'cue' && (input.sourcePictureTreatment?.kind === 'fade-to-black'
    && input.sourceCues[item.index].text.includes(input.sourcePictureTreatment.evidence)
    || input.sourceRoles?.cues[item.index]?.parts.some(part => part.role === 'closing-cue'));
  const performanceSequence = sequence.filter(item => item.kind === 'dialogue' || !establishedSourceCue(input, item.index) || terminalCue(item));
  const terminal = performanceSequence.findIndex(terminalCue);
  // Compile chronological source ownership before the writer creates physical
  // END states. Contiguous partitions cannot reorder interleaved words/actions.
  // A typed terminal cue and any following source stay in the closing window.
  // Conditions retain every original cue and its monotonic map, while only
  // performed source consumes time. A condition carries the preceding source
  // window (zero before the first event) and applies throughout this shot.
  let performanceIndex = 0, previousWindow = 0;
  const allocations = sequence.map(item => {
    if (item.kind === 'dialogue' || !establishedSourceCue(input, item.index) || terminalCue(item)) {
      previousWindow = terminal >= 0 && performanceIndex >= terminal ? 3 : Math.floor(performanceIndex * 4 / performanceSequence.length);
      performanceIndex++;
    }
    return { ...clone(item), window: previousWindow };
  });
  return { version: 1,
    sourceWindows: Object.fromEntries(allocations.filter(item => item.kind === 'cue').map(item => [String(item.index), item.window])),
    dialogueWindows: Object.fromEntries(allocations.filter(item => item.kind === 'dialogue').map(item => [String(item.index), item.window])),
    windows: directorShotTimelineRanges(input.duration).map(range => ({ ...range,
      sourceSequence: allocations.filter(item => item.window === range.index).map(({ kind, index }) => ({ kind, index })) })) };
}
export function directorShotScheduleSchema(input, { sceneActivity = false } = {}) {
  const { actorIds, ownerIds, newSet, start, propIds, initialActorPlacements } = inputContract(input);
  const compiled = directorCompiledSourceTiming(input);
  const roles = inlineCreativeSourceRoles(input) ? creativeSourceRolesSchema(input) : undefined;
  // Every item is an END snapshot. An authoritative onset in the first window
  // has already completed at every END, including a source-completed exit.
  // Later onsets still use the indexed normalization gate: this array has one
  // shared item schema, and an AI-owned new-set opening is not yet authoritative.
  const openingKnown = !newSet || initialActorPlacements !== undefined;
  const schema = record({ ...(roles ? { sourceRoles: record(roles.properties) } : {}),
    ...(input.sourceCues ? { sourceWindows: record(Object.fromEntries(input.sourceCues.map(cue => [String(cue.index), {
    type: 'integer', enum: compiled ? [compiled.sourceWindows[cue.index]]
      : input.sourcePictureTreatment?.kind === 'fade-to-black' && cue.text.includes(input.sourcePictureTreatment.evidence) ? [3] : [0, 1, 2, 3],
  }]))) } : {}),
    ...(input.physicalSchedule ? {
      connection: choice(input.sourceConnection ? [input.sourceConnection] : newSet ? ['cut'] : ['continue', 'cut']),
      ...(newSet ? { openingPlacements: openingSchema(actorIds, initialActorPlacements) } : {}),
      ...(input.authorOpeningProps ? { openingProps: openingPropsSchema(propIds, ownerIds) } : {}),
      windows: { type: 'array', minItems: 4, maxItems: 4, items: record({
        actors: record(Object.fromEntries(actorIds.map(id => [id, performedActorSnapshotSchema(id, start, input,
          Boolean(compiled && openingKnown && actorSourceOnsetWindow(input, id, compiled.sourceWindows, actorSourceOpening(input, id)) === 0))]))),
        propChanges: { ...record(Object.fromEntries(propIds.map(id => [id, propChangeSchema(ownerIds)])), []),
          description: 'Physical object changes at this window END. visibility describes concealment/offscreen presence, not brightness or light emission; picture/sound renders illumination changes.' },
        ...(sceneActivity ? { sceneActivity: { ...text(140), description: 'Exact optional concurrent scene performance from the bound current-event draft; source and human directions remain authority.' } } : {}),
      }, ['actors', 'propChanges']) },
    } : {}),
    // Native physical authoring composes the performance/END first, then
    // assigns each immutable spoken occurrence to that actual window. This
    // is output ordering, not an app-selected speech timing or new gate.
    dialogueWindows: { ...record(Object.fromEntries(input.dialogue.map((_, index) => [String(index), {
      type: 'integer', enum: compiled ? [compiled.dialogueWindows[index]] : [0, 1, 2, 3] }]))),
      ...(input.physicalSchedule ? { description: 'Each exact dialogue occurrence sounds once in its selected window. Actor speaking-performance uses that same window; voiceover needs no pictured actor. Delivery belongs to that line, not another participant action.' } : {}) },
  });
  if (roles?.$defs) schema.$defs = clone(roles.$defs);
  return schema;
}
export function normalizeDirectorShotSchedule(value, input, { context } = {}) {
  const physical = input.physicalSchedule === true;
  const { actorIds, newSet } = inputContract(input);
  const mapFields = [...(input.sourceCues ? ['sourceWindows'] : []), 'dialogueWindows'];
  const rootFields = [...(inlineCreativeSourceRoles(input) ? ['sourceRoles'] : []), ...mapFields, ...(physical ? ['connection', ...(newSet ? ['openingPlacements'] : []),
    ...(input.authorOpeningProps ? ['openingProps'] : []), 'windows'] : [])];
  keys(value, rootFields, rootFields, physical ? 'source timing and physical staging' : 'source-only timing allocation');
  const sourceRoles = inlineCreativeSourceRoles(input)
    ? normalizeDirectorSourceRoles(value.sourceRoles, creativeSourceRoleInput(input, context)) : undefined;
  if (sourceRoles?.cues.some(cue => cue.parts.length !== 1))
    throw fail('Classify each complete current cue once; a mixed cue with an actual change is performed source.', true);
  const cueKeys = (input.sourceCues || []).map(cue => String(cue.index));
  if (input.sourceCues) keys(value.sourceWindows, cueKeys, cueKeys, 'one timed window for every exact source cue');
  const cueWindows = cueKeys.map(key => value.sourceWindows[key]);
  // Expanded prose and its inline role classification describe a candidate
  // realization, not a literal screenplay timetable. Preserve those claims
  // for independent timed meaning review instead of promoting cue indices or
  // fallible roles into chronological authority. Literal/compiled source
  // sequencing remains enforced below.
  if (cueWindows.some(window => !Number.isSafeInteger(window) || window < 0 || window > 3)
    || !input.creativeSourceTiming && cueWindows.some((window, index) => index && window < cueWindows[index - 1])
    || input.sourcePictureTreatment?.kind === 'fade-to-black' && input.sourceCues?.some((cue, index) =>
      cue.text.includes(input.sourcePictureTreatment.evidence) && cueWindows[index] !== 3)) {
    const invalid = cueWindows.findIndex(window => !Number.isSafeInteger(window) || window < 0 || window > 3);
    const reversed = input.creativeSourceTiming ? -1 : cueWindows.findIndex((window, index) => index && window < cueWindows[index - 1]);
    const detail = invalid >= 0 ? ` sourceWindows[${JSON.stringify(cueKeys[invalid])}] must be an integer in 0–3.`
      : reversed >= 0 ? ` Written cue order is ${cueKeys.map(key => JSON.stringify(key)).join(', ')}; sourceWindows[${JSON.stringify(cueKeys[reversed])}] = ${cueWindows[reversed]} is earlier than preceding sourceWindows[${JSON.stringify(cueKeys[reversed - 1])}] = ${cueWindows[reversed - 1]}. Several consecutive cues may share one window; later keys require an equal or later window.`
        : ' The exact terminal fade cue belongs in window 3.';
    throw fail((input.creativeSourceTiming
      ? 'Ground every exact source cue once in a supported window 0–3.'
      : 'Assign every exact source cue once to windows 0–3 in its written order.') + detail, true);
  }
  const dialogueKeys = input.dialogue.map((_, index) => String(index));
  keys(value.dialogueWindows, dialogueKeys, dialogueKeys, 'one timed window for each exact source line');
  const speechWindows = dialogueKeys.map(key => value.dialogueWindows[key]);
  if (speechWindows.some(window => !Number.isSafeInteger(window) || window < 0 || window > 3)
    || speechWindows.some((window, index) => index && window < speechWindows[index - 1]))
    throw fail('Assign each exact source line once in its complete written order.', true);
  const sourceWindows = input.sourceSequence?.map(item => item.kind === 'cue' ? cueWindows[item.index] : speechWindows[item.index]);
  const reversedSource = sourceWindows?.findIndex((window, index) => index && window < sourceWindows[index - 1]);
  if (reversedSource >= 0) {
    const allocatedKey = item => (item.kind === 'cue' ? 'sourceWindows' : 'dialogueWindows') + '[' + JSON.stringify(String(item.index)) + ']';
    const currentKey = allocatedKey(input.sourceSequence[reversedSource]), priorKey = allocatedKey(input.sourceSequence[reversedSource - 1]);
    throw fail('Allocate the exact interleaved sourceSequence of visual cues and speech in its complete written order.'
      + ` sourceSequence[${reversedSource}] ${currentKey} = ${sourceWindows[reversedSource]} is earlier than preceding sourceSequence[${reversedSource - 1}] ${priorKey} = ${sourceWindows[reversedSource - 1]}.`
      + ' Consecutive visual cues and speech may share one window; each later sourceSequence item requires an equal or later window. Preserve the exact written sourceSequence and change only its window allocation.', true);
  }
  const compiled = directorCompiledSourceTiming(input);
  if (compiled && (!isDeepStrictEqual(value.sourceWindows, compiled.sourceWindows)
    || !isDeepStrictEqual(value.dialogueWindows, compiled.dialogueWindows)))
    throw fail('Keep the exact app-owned source timing compiled before physical staging; perform its assigned source in each window.', true);
  let actors = physical ? openingActorStates(value, input) : undefined;
  let props = physical ? openingPropStates(value, input) : undefined;
  if (physical && input.sourceOwnedPropPresence) props = ownerPresenceProps(props, actors);
  if (physical) {
    normalizeConnection(value.connection, input);
    if (!Array.isArray(value.windows) || value.windows.length !== 4) throw fail('Plan physical END states for all four app-allocated windows.', true);
  }
  const openingActors = physical ? clone(actors) : undefined;
  const schedule = { version: 1, sourceDigest: hash({ version: 1, input, context: context === undefined ? null : context }),
    ...(sourceRoles ? { sourceRoles } : {}),
    ...Object.fromEntries(mapFields.map(key => [key, clone(value[key])])),
    ...(physical ? { physicalSchedule: true, connection: value.connection,
      ...(newSet ? { openingPlacements: clone(value.openingPlacements) } : {}),
      ...(input.authorOpeningProps ? { openingProps: clone(value.openingProps) } : {}),
      opening: { actors: clone(actors), props: clone(props) } } : {}),
    windows: directorShotTimelineRanges(input.duration).map((range, index) => {
      const dialogueIndices = speechWindows.flatMap((assigned, number) => assigned === index ? [number] : []);
      const startIds = physical ? Object.entries(actors).filter(([, state]) => visiblePresence(state.presence)).map(([id]) => id) : [];
      let physicalWindow;
      if (physical) {
        const window = value.windows[index];
        keys(window, ['actors', 'propChanges', 'sceneActivity'], ['actors', 'propChanges'], `physical window ${index + 1}`);
        keys(window.actors, actorIds, actorIds, `physical window ${index + 1} participants`);
        const performances = {};
        actors = Object.fromEntries(actorIds.map(id => { const row = window.actors[id];
          keys(row, ['performance', 'presence', ...actorFields], ['performance', 'presence', ...actorFields], `performed action and settled physical snapshot of ${id}`);
          const { performance, ...snapshot } = row;
          performances[id] = checkedText(performance, 140, `${id} performance`);
          if (actorAwaitingSource(input, id, index, value.sourceWindows) && performance !== '')
            throw fail('A prepared participant has empty performance until its own allocated source cue.', true);
          if (actorAwaitingSource(input, id, index, value.sourceWindows) && !isDeepStrictEqual(snapshot, actors[id]))
            throw fail('Keep a prepared participant at its exact physical START until its own allocated source cue. '
              + `${windowReference(input, index)} must copy ${id}'s exact opening state.`, true);
          const onset = actorSourceOnsetWindow(input, id, value.sourceWindows, openingActors[id]);
          if (onset !== null && index >= onset && snapshot.presence === 'not-yet-entered')
            throw fail(`Perform ${id}'s source-owned onset in ${windowReference(input, onset)} and record its complete actual presence, position, facing, travel and pose in that same window END. Then carry the actual presence/result into subsequent ENDs and the next START. windows[${index}].actors.${id} still has not-yet-entered. An exited result requires its allocated source to complete that exit.`, true);
          return [id, applyActorState(snapshot, actors[id], id)]; }));
        const applied = applyPropChanges(window.propChanges, props, input, actors, index);
        props = applied.props;
        const endIds = Object.entries(actors).filter(([, state]) => visiblePresence(state.presence)).map(([id]) => id);
        for (const number of dialogueIndices) if (input.dialogue[number].characterId && ![...startIds, ...endIds].includes(input.dialogue[number].characterId))
          throw fail('Place the actual speaker in this timed physical window before assigning its speech.', true);
        physicalWindow = { actors: clone(actors), performances, propChanges: applied.changes,
          ...(Object.hasOwn(window, 'sceneActivity') ? { sceneActivity: checkedText(window.sceneActivity, 140, 'scene activity') } : {}) };
      }
      return { ...range, ...(input.sourceCues ? { sourceCues: input.sourceCues.filter((_, number) => cueWindows[number] === index).map(clone) } : {}),
        ...(input.sourceSequence ? { sourceSequence: input.sourceSequence.filter(item => (item.kind === 'cue' ? cueWindows[item.index] : speechWindows[item.index]) === index).map(clone) } : {}),
        dialogueIndices, dialogue: dialogueIndices.map(number => ({ index: number, ...clone(input.dialogue[number]) })),
        ...(physicalWindow || {}) };
    }) };
  schedule.scheduleDigest = hash(schedule);
  return schedule;
}
function currentSchedule(schedule, input, context) {
  if (!plain(schedule)) throw fail('Supply the current complete immutable source schedule.');
  const { scheduleDigest, ...body } = schedule;
  if (schedule.version !== 1 || scheduleDigest !== hash(body)
    || schedule.sourceDigest !== hash({ version: 1, input, context: context === undefined ? null : context }))
    throw fail('The source schedule must match the complete current source, START and human context.');
  const raw = Object.fromEntries([...(input.sourceCues ? ['sourceWindows'] : []), 'dialogueWindows',
    ...(input.physicalSchedule ? ['connection', ...(inputContract(input).newSet ? ['openingPlacements'] : []),
      ...(input.authorOpeningProps ? ['openingProps'] : [])] : [])].map(key => [key, schedule[key]]));
  if (inlineCreativeSourceRoles(input)) raw.sourceRoles = creativeRoleReply(schedule.sourceRoles);
  if (input.physicalSchedule) raw.windows = schedule.windows.map(window => ({ actors: Object.fromEntries(Object.entries(window.actors)
    .map(([id, state]) => [id, { performance: window.performances?.[id], ...clone(state) }])), propChanges: clone(window.propChanges),
    ...(Object.hasOwn(window, 'sceneActivity') ? { sceneActivity: window.sceneActivity } : {}) }));
  if (hash(normalizeDirectorShotSchedule(raw, input, { context })) !== hash(schedule))
    throw fail('Keep the exact compiled source schedule and all its assigned words.');
  return schedule;
}
function stateSchema(requiredFields) {
  return record({ presence: choice(DIRECTOR_TIMELINE_PRESENCE), position: text(72), facing: text(48), travel: text(48), pose: text(88) }, ['presence', ...requiredFields]);
}
function openingSchema(actorIds, initialActorPlacements) {
  return record(Object.fromEntries(actorIds.map(id => [id, initialActorPlacements
    ? record(Object.fromEntries(['presence', ...actorFields].map(key => [key, choice([initialActorPlacements[id][key]])])))
    : stateSchema(actorFields)])));
}
function actorSourceOpening(input, id) {
  if (input.initialActorPlacements?.[id]) return clone(input.initialActorPlacements[id]);
  const actor = input.startingState.actors.find(actor => actor.id === id);
  return { presence: actor ? input.startingPresence?.[id] || 'in-scene' : 'not-yet-entered',
    ...Object.fromEntries(actorFields.map(key => [key, actor?.[key] || ''])) };
}
function actorAwaitingSource(input, id, index, sourceWindows) {
  if (!Object.hasOwn(input.sourceActorActivation || {}, id)) return false;
  const opening = actorSourceOpening(input, id);
  const windows = actorSourceCueIndices(input, id, opening).map(cue => actorSourceCueWindow(input, cue, sourceWindows, opening));
  return !windows.length || index < Math.min(...windows);
}
function actorSourceCueIndices(input, id, opening) {
  return (input.sourceActorActivation?.[id] || []).filter(cue => visiblePresence(opening?.presence) || !establishedSourceCue(input, cue));
}
function actorSourceCueWindow(input, cue, sourceWindows, opening) {
  return visiblePresence(opening?.presence) && establishedSourceCue(input, cue) ? 0 : sourceWindows?.[cue];
}
function windowCameraActorIds(input, index, sourceWindows, startActors, endActors) {
  // An entry or exit may occur within a window. Physical offscreen presence
  // can be revealed; an actor reserved for another source allocation cannot.
  return [...new Set([...Object.keys(startActors), ...Object.keys(endActors)])]
    .filter(id => (visiblePresence(startActors[id]?.presence) || visiblePresence(endActors[id]?.presence))
      && !actorAwaitingSource(input, id, index, sourceWindows));
}
function scheduledCameraActorIds(input, schedule) {
  return schedule.windows.map((window, index) => windowCameraActorIds(input, index, schedule.sourceWindows,
    index ? schedule.windows[index - 1].actors : schedule.opening.actors, window.actors));
}
function windowCameraPropIds(startProps, endProps) {
  // Visibility in the scene supplies eligibility, not a camera crop. A pan
  // can reveal an offscreen object; a hidden or absent object is eligible only
  // once the accepted physical window makes it available to the picture.
  return [...new Set([...startProps, ...endProps].filter(prop => prop.exists && prop.visibility !== 'hidden').map(prop => prop.id))];
}
function scheduledCameraPropIds(schedule) {
  let props = clone(schedule.opening.props);
  return schedule.windows.map(window => {
    const next = props.map(prop => ({ ...prop, ...window.propChanges[prop.id] }));
    const ids = windowCameraPropIds(props, next); props = next; return ids;
  });
}
function actorSourceOnsetWindow(input, id, sourceWindows, opening) {
  const cues = actorSourceCueIndices(input, id, opening);
  if (!cues?.length || visiblePresence(opening?.presence)) return null;
  return Math.min(...cues.map(cue => sourceWindows[cue]));
}
function windowReference(input, index) {
  const range = directorShotTimelineRanges(input.duration)[index];
  return `windows[${index}] (${range.startSeconds}–${range.endSeconds} seconds)`;
}
function compiledActorObligations(input, timing, openingActors) {
  return timing.windows.map(({ index, startSeconds, endSeconds }) => ({ index, startSeconds, endSeconds,
    actors: Object.fromEntries(Object.keys(input.sourceActorActivation).map(id => {
      const cueIndices = actorSourceCueIndices(input, id, openingActors[id]);
      const currentCues = cueIndices.filter(cue => actorSourceCueWindow(input, cue, timing.sourceWindows, openingActors[id]) === index);
      const firstSourceWindowIndex = cueIndices.length ? Math.min(...cueIndices.map(cue => actorSourceCueWindow(input, cue, timing.sourceWindows, openingActors[id]))) : null;
      const onsetWindowIndex = actorSourceOnsetWindow(input, id, timing.sourceWindows, openingActors[id]);
      const before = firstSourceWindowIndex === null || index < firstSourceWindowIndex;
      const phase = before ? 'preserve-opening' : index === onsetWindowIndex ? 'perform-onset'
        : currentCues.length ? 'perform-source' : 'carry-result';
      return [id, { phase, sourceCueIndices: currentCues,
        ...(currentCues.length ? { sourceCues: currentCues.map(cue => clone(input.sourceCues[cue])) } : {}),
        ...(before ? { copyOpeningState: true } : {}),
        ...(onsetWindowIndex !== null ? { onsetWindowIndex,
          ...(!before ? { endPresence: ['in-scene', 'offscreen', 'exited'] } : {}) } : {}) }];
    })) }));
}
function actorSnapshotSchema(id, start, input, onsetCompletedAtEveryEnd = false) {
  if (input?.sourceActorActivation?.[id]?.length === 0)
    return record(Object.fromEntries(Object.entries(actorSourceOpening(input, id)).map(([key, value]) => [key, choice([value])])));
  const schema = stateSchema(actorFields), original = start.actors.find(actor => actor.id === id);
  if (onsetCompletedAtEveryEnd) schema.properties.presence = choice(['in-scene', 'offscreen', 'exited']);
  schema.description = 'Complete physical snapshot at this window END after its assigned action; include unchanged facts. Facing is fixed-world body orientation; eye/head attention belongs to performance/camera. Preserve location, settled or ongoing travel and actual body/hand pose.';
  for (const key of actorFields) if (original && (original[key].length > { position: 72, facing: 48, travel: 48, pose: 88 }[key]
    || /["\\\x00-\x1f]/u.test(original[key]))) schema.properties[key] = { oneOf: [schema.properties[key], { type: 'string', enum: [original[key]] }] };
  return schema;
}
function performedActorSnapshotSchema(id, start, input, onsetCompletedAtEveryEnd = false) {
  const snapshot = actorSnapshotSchema(id, start, input, onsetCompletedAtEveryEnd);
  return { ...record({ performance: { ...(input.sourceActorActivation?.[id]?.length === 0 ? choice(['']) : text(140)),
    description: 'One complete compact clause, usually 8–16 words, for this participant\'s observable action/reaction, authored together with its resulting END and object changes. Name target/result. Empty for waiting/condition-only rows or an action fully supplied by exact source; another speaker\'s delivery is not this participant\'s action.' },
  ...snapshot.properties }), ...(snapshot.description ? { description: snapshot.description } : {}) };
}
function propChangeSchema(ownerIds) {
  return record({ exists: { type: 'boolean' }, location: text(88),
    ownerId: { ...choice(['', ...ownerIds]), description: propCustodyDescription },
    visibility: choice(['visible', 'hidden', 'offscreen']) }, []);
}
function openingPropsSchema(propIds, ownerIds) {
  return record(Object.fromEntries(propIds.map(id => [id, record({ exists: { type: 'boolean' },
    location: { ...text(100, true), description: 'Actual ready-to-act physical location or support before any window action, not legal ownership.' },
    ownerId: { ...choice(['', ...ownerIds]), description: propCustodyDescription },
    visibility: choice(['visible', 'hidden', 'offscreen']) })])));
}
export function directorShotTimelineSchema(input, { schedule, context, deferFirstPicture = false } = {}) {
  const { actorIds, ownerIds, newSet, start, propIds, initialActorPlacements } = inputContract(input);
  const physical = input.physicalSchedule === true;
  if (physical && !schedule) throw fail('Accept the complete source timing and physical staging before directing its picture and sound.');
  if (schedule) currentSchedule(schedule, input, context);
  const cameraActorIds = physical ? [...new Set(scheduledCameraActorIds(input, schedule).flat())] : actorIds;
  const pictureField = { ...text(120), description: physical
    ? 'Compact complete English clause showing source-prescribed visible content/change, camera path and reached END picture. Match typed crop and framed IDs; preserve physical states and human/source. Empty when already pictured.'
    : 'Compact complete clause for useful framing/spatial intent; typed camera and exact source supply the rest. Match the reached END crop and pictured IDs.' };
  const creativePictureFirst = physical && input.creativeSourceTiming === true;
  const cameraPropIds = physical ? [...new Set(scheduledCameraPropIds(schedule).flat())] : [];
  const camera = record({ ...(creativePictureFirst ? { viewInstruction: pictureField } : {}),
    ...Object.fromEntries(Object.entries(DIRECTOR_TIMELINE_CAMERA_CHOICES).map(([key, values]) => [key, choice(values)])),
    focusEntityId: { ...choice(['', ...cameraActorIds, input.locationId]), description: 'Visual focus inside the reached window-END crop; location for environment/object views, empty if unspecified.' },
    framedActorIds: { type: 'array', maxItems: cameraActorIds.length, uniqueItems: true, items: choice(cameraActorIds.length ? cameraActorIds : ['']),
      description: 'Actors actually pictured in the reached window-END crop, including partial views. Match viewInstruction and typed camera; physical eligibility is not framing. [] for no actors.' },
    ...(physical ? { framedPropIds: { type: 'array', maxItems: cameraPropIds.length, uniqueItems: true,
      items: choice(cameraPropIds.length ? cameraPropIds : ['']), description: 'Objects actually pictured in the same reached window-END crop; existence or worn/carried status is eligibility, not framing. [] for none.' } } : {}),
    ...(!input.sourcePictureTreatment ? { endPicture: { ...choice(['scene', 'black']),
      description: 'scene=visible world, even night; black=full-black presentation. Physical END is a world state, not that transition.' } } : {}),
    ...(cameraViewAuthored(input) && !creativePictureFirst ? { viewInstruction: pictureField } : {}) });
  if (physical && !creativePictureFirst) camera.required = camera.required.filter(key => key !== 'framedPropIds');
  if (input.sourceCamera?.movement !== undefined) {
    if (!DIRECTOR_TIMELINE_CAMERA_CHOICES.movement.includes(input.sourceCamera.movement)) throw fail('Bind only a supported explicit source camera movement.');
    camera.properties.movement = choice([input.sourceCamera.movement]);
  }
  const window = record({ ...(!physical ? { actors: record(Object.fromEntries(actorIds.map(id => [id, record({
    performance: { ...(input.sourceActorActivation?.[id]?.length === 0 ? choice(['']) : text(140, true)),
      description: 'One short complete physical action/reaction phrase, about 8–16 words; capacity is a ceiling, not a target.' },
    placementChanges: actorSnapshotSchema(id, start) })]))) } : {}),
    ...(!physical ? { propChanges: record(Object.fromEntries(propIds.map(id => [id, propChangeSchema(ownerIds)])), []) } : {}), camera,
    sound: record({ ambience: { ...text(100), description: 'Additional physically audible environmental background.' },
      effects: { ...text(100), description: 'Supplement source-cue audio; empty/none means no addition.' },
      music: { ...text(80), description: 'Additional musical score.' } }) });
  return record({ ...(physical && !deferFirstPicture ? { firstPicture: clone(firstPictureSchema) } : {}), ...(!physical ? { connection: choice(input.sourceConnection ? [input.sourceConnection] : newSet ? ['cut'] : ['continue', 'cut']),
    ...(newSet ? { openingPlacements: openingSchema(actorIds, initialActorPlacements) } : {}) } : {}),
    ...(!schedule ? directorShotScheduleSchema(input).properties : {}),
    windows: { type: 'array', minItems: 4, maxItems: 4, items: window } });
}

function currentContract(input) {
  const { actorIds, newSet } = inputContract(input);
  const contract = { duration: input.duration, ranges: directorShotTimelineRanges(input.duration), actorIds, locationId: input.locationId,
    inheritedStart: !newSet, startingState: clone(input.startingState), sourceCamera: clone(input.sourceCamera || {}),
    propDefinitions: clone(input.propDefinitions || []), dialogue: input.dialogue.map((line, index) => ({ index, ...clone(line) })),
    sourceAction: input.sourceAction, sourcePassage: input.sourcePassage, ...(input.sourceConnection ? { sourceConnection: input.sourceConnection } : {}) };
  if (input.startingPresence) contract.startingPresence = clone(input.startingPresence);
  if (input.initialActorPlacements) contract.initialActorPlacements = clone(input.initialActorPlacements);
  if (input.sourcePictureTreatment) contract.sourcePictureTreatment = clone(input.sourcePictureTreatment);
  if (input.sourceCues) contract.sourceCues = clone(input.sourceCues);
  if (input.sourceSequence) contract.sourceSequence = clone(input.sourceSequence);
  if (input.sourceRoles) contract.sourceRolePartition = sourceRolePartition(input);
  if (input.sourceActorActivation) contract.sourceActorActivation = clone(input.sourceActorActivation);
  if (input.sourceOwnedPropPresence) contract.sourceOwnedPropPresence = true;
  if (input.authorOpeningProps) contract.authorOpeningProps = true;
  if (input.creativeSourceTiming) contract.creativeSourceTiming = true;
  if (input.openingStill) contract.openingStill = clone(input.openingStill);
  if (input.physicalSchedule) {
    contract.physicalSchedule = true;
    // The physical START list contains only present people. The writer also
    // needs the app-owned absent row of a new source participant before entry.
    // An unprepared new set still lets its authored opening establish setup.
    if (!newSet || input.initialActorPlacements)
      contract.openingActorStates = Object.fromEntries(actorIds.map(id => [id, actorSourceOpening(input, id)]));
  }
  const compiled = directorCompiledSourceTiming(input);
  if (compiled) contract.compiledSourceTiming = compiled;
  return contract;
}
export function directorShotScheduleMessages(input, { context, correction } = {}) {
  const contract = currentContract(input);
  if (contract.compiledSourceTiming && contract.openingActorStates && Object.keys(input.sourceActorActivation || {}).length)
    contract.compiledActorObligations = compiledActorObligations(input, contract.compiledSourceTiming, contract.openingActorStates);
  const physicalTimingInstruction = input.appOwnedSourceTiming
    ? 'Perform the app-owned CURRENT.compiledSourceTiming for ONE shot in four windows. Copy its exact source maps; each window sourceSequence supplies its current visual cues and spoken lines in written order.'
    : input.creativeSourceTiming
      ? 'Author ONE expanded production event in four windows from complete CURRENT.sourceAction/sourcePassage and exact dialogue. When sourceCues/sourceRoles are supplied, classify their complete entries: established-condition is existing setting/appearance/ongoing state; performed-event is action/arrival/departure/reaction/change; camera-direction is view/reveal; opening-cue and closing-cue are explicit presentations. A cue mixing a condition with any performed change is performed-event. Keep complete words unchanged and map supplied cues once to sourceWindows 0–3. Compose actions, speech and results in actual causal order under full temporal/human instructions; descriptive clauses may coexist. Sentence indices and role labels are fallible planning annotations, not timing authority. Independent timed Plan review checks the realization. Separately stored speech is not a description-then-dialogue timetable. Give opening its time and terminal closing its last window.'
    : 'Plan source timing and physical staging for ONE shot in four windows. Assign each exact CURRENT source cue and spoken line once to windows 0–3 in written/sourceSequence order. Several may share a window. Give the opening its time and the terminal closing its last window.';
  const messages = [{ role: 'system', content: input.physicalSchedule
    ? physicalTimingInstruction + ' Author every actor performance together with its complete physical END and resulting propChanges in the same window. performance is one complete 8–16-word clause: this participant acts/reacts toward its target and settles. Empty is valid for waiting/condition-only rows or behavior fully supplied by exact source. An offscreen participant may act when the source directs it; presence alone supplies no action. Source words and speech remain separate unchanged authority. Each window START is preceding END; first START is prepared opening or accepted previous-shot END. Resolve each performed action from START to actual resulting presence, fixed-world position, facing, travel, body/hand pose and custody. Completed travel settles at its new position; ongoing travel continues there. Compose windows first, then dialogueWindows places each exact line once where it sounds; any actor speaking-performance uses that same window. Apply its delivery there, not to another actor; voiceover needs no pictured speaker. Retain exact written speech order and any compiled timing. Camera movement/voiceover preserve placement; speakers/listeners stay where they actually are. Cue-free windows sustain resulting state or ongoing motion. Fixed-set landmarks support spatial relationships; touching/resting against a fixture is not holding it. Prop visibility records physical concealment/offscreen presence; illumination/emission changes belong to performed/camera/sound, while objects may persist unchanged. New-set openingPlacements precedes window 0; copy supplied initialActorPlacements exactly. Continue inherits previous END; cuts preserve consequences. The later picture/sound task renders these accepted actions/states unchanged. Return performance and END in each actor row, source timing and propChanges. Finish compact English clauses below capacity; preserve full source/human facts.'
    : 'Allocate only exact CURRENT source cues and spoken lines to windows 0–3 in their written order. Each key is assigned once; several may share a window. sourceSequence gives their exact combined source order. Use the complete passage to interleave visual cues, silence and speech naturally. Give the opening its time and the terminal closing its last window. This response supplies timing, not rewritten action, reaction, camera or sound. All source words and human directions stay complete authority.' },
    { role: 'user', content: JSON.stringify({ completeContext: context === undefined ? null : context, ...(correction ? { correction } : {}) }) },
    { role: 'user', content: JSON.stringify({ CURRENT: contract }) }];
  if (input.sourceActorActivation) messages[0].content += ' sourceActorActivation gives actor-owned cue indices; CURRENT.openingActorStates is exact physical START. Copy that exact row before their assigned cue window; an empty list holds it for this whole shot. At an absent actor\'s own cue, perform its source onset and record its actual in-scene/offscreen END, carrying that result into subsequent windows and next START. This same assigned window END contains the completed entry with complete position, facing, travel and pose; subsequent windows begin at that result and carry its settled state or actual ongoing motion until their allocated source changes it. An allocated completed exit may end exited; not-yet-entered cannot be a completed onset. Offscreen/static reveal already exists and needs no entrance. Identity inventory gives appearance; allocated source gives participation.';
  if (input.appOwnedSourceTiming) messages[0].content += ' CURRENT.compiledSourceTiming is the complete app-owned chronological allocation BEFORE physical staging. Copy its sourceWindows/dialogueWindows exactly. Perform each window sourceSequence using the unchanged sourceCues and dialogue tables, then write the resulting complete physical END. Source timing is already decided; direct the assigned actions, reactions and speech without moving their source to another window.';
  if (input.appOwnedSourceTiming && input.sourceActorActivation) messages[0].content += ' CURRENT.compiledActorObligations gives each zero-based windows[index] and its exact seconds. preserve-opening copies CURRENT.openingActorStates[id] into that END. perform-onset performs the supplied current sourceCues and records the complete actual entry/result in this same indexed END. perform-source performs its allocated cue from the preceding END; a physically established static reveal retains its actual placement. carry-result begins at the preceding END and sustains the actual resulting placement, pose and ongoing motion, allowing an exit only when the current allocated source completes it. The first source onset and its physical result belong to the same index; each later START is the preceding END.';
  if (input.sourceOwnedPropPresence) messages[0].content += ' Owned objects follow actual holder presence: an object held or worn by a not-yet-entered/exited participant stays offscreen until that participant enters. Preserve its existence, identity, custody and location; a resting unowned object keeps its own state. The app derives this visibility relation from physical actor END.';
  if (input.authorOpeningProps) messages[0].content += ' CURRENT.authorOpeningProps authorizes one complete openingProps record keyed by every known tracked prop ID, alongside openingPlacements, BEFORE window 0. CURRENT.startingState.props and prepared world prop states are fallible preparation proposals, not an independently approved START. Author actual exists/location/ownerId/visibility from this current event, exact human directions and known object identity/support. Preserve every known ID, including hidden or not-yet-existing objects. ownerId means physically held, carried or worn; empty means not held or worn. Objects can support a participant, be touched, or lie nearby without being carried by them: describe that physical support/location rather than assigning a holder. This authored opening precedes current action; propChanges then carry its actual consequences forward. This draft remains subject to full timed-plan meaning review before production.';
  if (input.openingStill) messages[0].content += ' CURRENT.openingStill is an automatic world-preparation proposal. The complete current source, human directions and exact prepared actor rows own physical START and its light, gaze and contact. Advance those facts only when an allocated source cue performs a change. The world proposal supplies context, not camera framing or permission to perform a later source event.';
  if (input.sourceRoles) messages[0].content += sourceRoleInstruction;
  return messages;
}
export function directorShotTimelineMessages(input, { context, correction, schedule, deferFirstPicture = false } = {}) {
  const contract = currentContract(input);
  if (schedule) { currentSchedule(schedule, input, context); contract.fixedSchedule = { windows: clone(schedule.windows),
    ...(input.physicalSchedule ? { connection: schedule.connection, opening: clone(schedule.opening) } : {}) }; }
  if (schedule?.sourceRoles) contract.sourceRolePartition = sourceRolePartition(input, schedule.sourceRoles);
  if (input.physicalSchedule) {
    if (!schedule) throw fail('Accept the physical schedule before rendering its timed picture and sound.');
    // This automatic pre-camera proposal can include physically established
    // but later-revealed subjects. The current source, exact physical schedule
    // and camera eligibility own depiction; keep the original input/receipt
    // intact without presenting that proposal as the current first picture.
    delete contract.openingStill;
    const eligibleProps = scheduledCameraPropIds(schedule);
    contract.cameraChoicesByWindow = scheduledCameraActorIds(input, schedule).map((eligibleActorIds, index) => ({ index,
      eligibleActorIds, ...(eligibleProps ? { eligiblePropIds: eligibleProps[index] } : {}),
      focusEntityIds: ['', ...eligibleActorIds, input.locationId] }));
    const cameraSelectionInstruction = input.creativeSourceTiming
      ? ' Camera selects shotSize, angle, movement, focusEntityId, framedActorIds, framedPropIds, any supplied endPicture and viewInstruction; these compose the accepted physical performance. Static set description supplies spatial context, not mandatory crop contents.'
      : ' Camera selects only shotSize, angle, movement, focusEntityId, framedActorIds and any supplied endPicture; these typed choices compose the accepted physical performance.';
    const messages = [{ role: 'system', content: 'Direct the picture and audible layers of ONE shot in four ordered windows. CURRENT.fixedSchedule owns the exact source cues/speech, jointly authored performances, connection, opening state and complete actor END/prop changes. Each window starts at preceding END. Compose camera and sound to render these immutable actions and their spatial/hand consequences; the app inserts every performance, physical state and source word unchanged.' + cameraSelectionInstruction + cameraCropInstruction(input) + ' Spoken words occur once from fixed dialogue; voiceover is not on-screen speech. A camera path changes viewing, not physical placement. Continue carries preceding frame; cuts preserve consequences. Physical offscreen presence permits a reveal; not-yet-entered precedes entry, exited follows leaving. Keep one coherent camera path. Sound supplies additional audible background, effects or score; lighting/set detail stays in source/camera. Empty/none sound retains source sound. Source picture treatment owns scene/terminal black. Preserve full human directions and render only this current event. Capacities are ceilings; finish concise clauses naturally. Return English JSON containing ' + (deferFirstPicture ? 'windows' : 'firstPicture and windows') + '; each window contains camera and sound only.' },
      { role: 'user', content: JSON.stringify({ completeContext: context === undefined ? null : context, ...(correction ? { correction } : {}) }) },
      { role: 'user', content: JSON.stringify({ CURRENT: contract }) }];
    messages[0].content += conciseDirectionInstruction + ' ' + DIRECTOR_SHOT_CAMERA_PLANNING_INSTRUCTIONS;
    if (input.creativeSourceTiming) messages[0].content = creativePictureInstruction + messages[0].content;
    if (!deferFirstPicture) {
      messages[0].content += ' Also write firstPicture: one concise positive natural English scene description directly usable to generate a single image at clip time zero. Use the exact CURRENT source beginning and complete human directions for place, time of day, lighting, weather, palette and static visual features. Use fixedSchedule.opening for ready-to-act posture, gaze and contact before any window action or END; the first camera crop selects only physically present START figures actually visible at that instant. Preserve source-required visible identity, attire, objects and relationships. A later entrant, camera reveal, gesture, movement or result is not an opening picture. Registered identities and the pre-camera world description cannot add off-camera cast. Express the first view as fluent visual scene prose with its crop and angle, not screenplay headings, dialogue, IDs, field names, timing, JSON or source instructions. Human-requested visible lettering remains part of the depicted scene when explicit. Capacity is a ceiling, not a target. Return firstPicture and windows.';
      messages[0].content += ' firstPicture and the first camera describe the same opening composition: windows[0].camera.framedActorIds selects its pictured cast from CURRENT.cameraChoicesByWindow[0].eligibleActorIds. Describe that selected cast in its exact opening state and the current source setting; an empty selection depicts the set. The remaining physical ledger stays established outside this picture.';
    }
    messages[0].content += ' CURRENT.cameraChoicesByWindow derives camera eligibility from the accepted physical START/END and current source onset. In each window choose a framing subset of eligibleActorIds and one focusEntityIds value; an empty actor list composes the current set geometry. The shared schema contains the union across windows, while these ordered choices identify when each participant can be shown.';
    if (input.creativeSourceTiming) messages[0].content += ' Choose framedPropIds from this same window eligiblePropIds independently of the actor crop; an object close-up need not frame its holder. The first still depicts only selected objects already exists/visible at exact START; later reveals remain in their own windows.';
    if (input.sourceActorActivation) messages[0].content += ' sourceActorActivation owns onset: before its assigned cue window, or throughout an empty-list hold, the fixed performance is empty and camera frames other current participants or fixed geometry. Preserve the stationary off-camera physical ledger.';
    if (input.sourceRoles || schedule.sourceRoles) messages[0].content += sourceRoleInstruction;
    return messages;
  }
  return [{ role: 'system', content: 'Direct ONE shot in four ordered windows with simultaneous performance of EVERY keyed participant. CURRENT owns the event being performed, with later events reserved for their own shots. Each performance is one short complete physical action/reaction phrase, about 8–16 words. Capacities are ceilings, not targets; finish the phrase naturally. Wardrobe, camera and presence metadata belong in their own fields. Each window performs assigned cues/speech then settled consequences. A cue-free window sustains those consequences or ongoing motion. Return complete presence, position, facing, travel and pose in placementChanges at EVERY window END, including unchanged facts. Describe the settled instant after this performance in fixed-world coordinates; completed travel settles, actual ongoing travel continues, and hand/body pose records the action result. Performance and its physical snapshot describe the same event. A room-establishing camera retains source-grounded stationary/offscreen placement; camera-only movement retains placement. Compose one continuous camera take: size/angle and path follow the source cue; viewInstruction fits movement. Stage CURRENT from inherited START. Continue carries the preceding frame; source/requested cuts preserve consequences. Physical offscreen presence permits a reveal; not-yet-entered precedes entry, exited follows leaving. Prop changes update objects/custody. Sound fields describe physically audible background, effects and score; lighting/set appearance belongs to source/camera. Time supplementary ambience/effects/music with source cues; empty/none means no additional sound, leaving source-cue audio primary. Use scene for ordinary pictures; black completes a fade in this CURRENT allocated closing, retaining physical actors. Preserve exact human directions and each source event in its own allocation. Return English JSON.'
    + conciseDirectionInstruction + cameraCropInstruction(input) + ' ' + DIRECTOR_SHOT_CAMERA_PLANNING_INSTRUCTIONS
    + (input.sourceRoles ? sourceRoleInstruction : '')
    + (!contract.inheritedStart ? ' New-set openingPlacements establish physical setup before window 0, once.' : '')
    + (input.startingPresence || input.sourcePictureTreatment ? ' startingPresence carries prior framing; sourcePictureTreatment owns the ending picture/full closing clause.' : '')
    + (input.initialActorPlacements ? ' initialActorPlacements is source-prepared physical setup: copy each exact openingPlacements row before performing CURRENT. A participant described as already standing in a place is present there; a camera revealing them is framing, while an entrance is a source-directed physical action.' : '')
    + (schedule ? ' fixedSchedule.windows is the immutable per-window assignment: perform its exact cues/speech with concurrent source-grounded reactions and keep their consequences through later empty windows. App inserts source fields.'
      : ' dialogueWindows assigns each source line once to windows 0–3 in written order; the app inserts exact speech/delivery. Silent source uses {}.'
        + (input.sourceCues ? ' sourceWindows places exact cues once in written order. Cues supply events/camera/sound; performance supplies concurrent gaze, reaction and settling. Act assigned speech while others listen. Between cues retain consequences; sustain ongoing action without restarting its cue. Time sound with its cue. CURRENT owns this event. Empty cues mean speech/reactions alone.' : '')) },
  ...(input.sourceActorActivation ? [{ role: 'system', content: 'sourceActorActivation separates an established physical ledger from CURRENT performance ownership. An empty cue list holds that exact stationary placement through this shot. A nonempty list begins physical changes only in the assigned source cue window; earlier windows preserve the exact opening. Identity inventory alone does not authorize participation.' }] : []),
  { role: 'user', content: JSON.stringify({ completeContext: context === undefined ? null : context, ...(correction ? { correction } : {}) }) },
  { role: 'user', content: JSON.stringify({ CURRENT: contract }) }];
}
const estimateTokens = value => {
  let ascii = 0, unicode = 0;
  for (const character of value) character.codePointAt(0) < 128 ? ascii++ : unicode += Math.max(2, Math.ceil(Buffer.byteLength(character) / 2));
  return Math.ceil(ascii / 3 + unicode);
};
const outputBudget = value => Math.ceil((estimateTokens(JSON.stringify(value)) * 1.35 + 256) / 64) * 64;
const budgetActor = (id, start) => {
  const original = start.actors.find(actor => actor.id === id);
  return Object.fromEntries(['presence', ...actorFields].map(key => {
    if (key === 'presence') return [key, 'not-yet-entered'];
    const english = 'x'.repeat({ position: 72, facing: 48, travel: 48, pose: 88 }[key]);
    return [key, original && estimateTokens(JSON.stringify(original[key])) > estimateTokens(JSON.stringify(english)) ? original[key] : english];
  }));
};
export function directorShotScheduleOutputBudget(input) {
  const { actorIds, ownerIds, newSet, start, propIds } = inputContract(input);
  if (!input.physicalSchedule) return 600;
  const actors = Object.fromEntries(actorIds.map(id => [id, budgetActor(id, start)]));
  const props = Object.fromEntries(propIds.map(id => [id, { exists: true, location: 'x'.repeat(88),
    ownerId: ownerIds.reduce((longest, value) => value.length > longest.length ? value : longest, ''), visibility: 'offscreen' }]));
  return Math.max(1024, outputBudget({ ...(inlineCreativeSourceRoles(input) ? { sourceRoles: { cues: Object.fromEntries((input.sourceCues || [])
    .map(cue => [String(cue.index), { role: 'established-condition', evidence: 'x'.repeat(100) }])) } } : {}),
    ...(input.sourceCues ? { sourceWindows: Object.fromEntries(input.sourceCues.map(cue => [String(cue.index), 3])) } : {}),
    dialogueWindows: Object.fromEntries(input.dialogue.map((_, index) => [String(index), 3])), connection: 'continue',
    ...(newSet ? { openingPlacements: actors } : {}),
    ...(input.authorOpeningProps ? { openingProps: Object.fromEntries(propIds.map(id => [id, { ...props[id], location: 'x'.repeat(100) }])) } : {}),
    windows: [0, 1, 2, 3].map(() => ({ actors: Object.fromEntries(Object.entries(actors)
      .map(([id, state]) => [id, { performance: input.sourceActorActivation?.[id]?.length === 0 ? '' : 'x'.repeat(140), ...state }])), propChanges: props })) }));
}
export function directorShotTimelineOutputBudget(input, { deferFirstPicture = false } = {}) {
  const { actorIds, propIds } = inputContract(input);
  if (!input.physicalSchedule) return 3200;
  return Math.max(1536, outputBudget({ ...(!deferFirstPicture ? { firstPicture: 'x'.repeat(DIRECTOR_FIRST_PICTURE_MAX_LENGTH) } : {}), windows: [0, 1, 2, 3].map(() => ({
    camera: { shotSize: 'extreme-close-up', angle: 'over-shoulder', movement: 'slow-pull-out', focusEntityId: input.locationId,
      framedActorIds: actorIds, ...(!input.sourcePictureTreatment ? { endPicture: 'scene' } : {}),
      framedPropIds: propIds,
      ...(cameraViewAuthored(input) ? { viewInstruction: 'x'.repeat(120) } : {}) },
    sound: { ambience: 'x'.repeat(100), effects: 'x'.repeat(100), music: 'x'.repeat(80) } })) }));
}
function requestScope(input, options, schema, messages, defaultOutput) {
  const contextTokens = options.contextTokens ?? 8192, maxTokens = options.maxOutputTokens ?? options.maxTokens ?? defaultOutput;
  if (!Number.isSafeInteger(contextTokens) || contextTokens < 2048 || !Number.isSafeInteger(maxTokens) || maxTokens < 256 || maxTokens >= contextTokens) throw fail('Choose supported timed-direction input/output budgets.');
  const schemaTokens = estimateTokens(JSON.stringify(schema)), inputTokens = messages.reduce((total, message) => total + estimateTokens(message.content) + 16, 0);
  const inputBudget = contextTokens - maxTokens - schemaTokens - 512;
  if (inputTokens > inputBudget) throw Object.assign(new Error(`The complete timed shot source, physical START and authored context do not fit the ${contextTokens}-token model. Nothing was truncated.`),
    { code: 'director_shot_timeline_context_too_large', statusCode: 413, inputTokens, inputBudget, schemaTokens, maxTokens });
  return { schema, messages, contextTokens, maxTokens, inputTokens, inputBudget, schemaTokens,
    sourceDigest: hash({ version: 1, input, context: options.context === undefined ? null : options.context }),
    authorityDigest: hash({ input, messages }), ...(options.correction ? { correction: options.correction } : {}) };
}
export function directorShotScheduleScope(input, options = {}) {
  return requestScope(input, options, directorShotScheduleSchema(input), directorShotScheduleMessages(input, options), directorShotScheduleOutputBudget(input));
}
export function directorShotTimelineScope(input, options = {}) {
  return requestScope(input, options, directorShotTimelineSchema(input, options), directorShotTimelineMessages(input, options), directorShotTimelineOutputBudget(input, options));
}

function applyActorState(update, previous, id) {
  keys(update, ['presence', ...actorFields], ['presence'], `placement of ${id}`);
  if (!DIRECTOR_TIMELINE_PRESENCE.includes(update.presence)) throw fail(`Choose the physical presence of ${id}.`, true);
  const entered = visiblePresence(update.presence) && !visiblePresence(previous?.presence);
  const result = { presence: update.presence };
  for (const key of actorFields) {
    if (Object.hasOwn(update, key)) result[key] = typeof update[key] === 'string' && update[key] === previous?.[key] ? previous[key]
      : checkedText(update[key], { position: 72, facing: 48, travel: 48, pose: 88 }[key], `${id} ${key}`, entered);
    else if (entered) throw fail(`The entering ${id} needs a complete position, facing, travel and pose.`, true);
    else result[key] = previous?.[key] ?? '';
  }
  if (visiblePresence(result.presence) && actorFields.some(key => !result[key].trim())) throw fail(`The physically present ${id} needs its complete placement.`, true);
  return result;
}
function applyActorChanges(actor, previous, id) {
  keys(actor, ['performance', 'placementChanges'], ['performance', 'placementChanges'], `timed performance of ${id}`);
  const changes = actor.placementChanges;
  keys(changes, ['presence', ...actorFields], ['presence', ...actorFields], `settled physical snapshot of ${id}`);
  return applyActorState(changes, previous, id);
}
function normalizeConnection(connection, input) {
  const { newSet } = inputContract(input);
  if (!['cut', 'continue'].includes(connection) || newSet && connection !== 'cut' || input.sourceConnection && connection !== input.sourceConnection)
    throw fail('Preserve the current set and explicit source connection.', true);
  return connection;
}
function openingActorStates(value, input) {
  const { actorIds, newSet, start, initialActorPlacements } = inputContract(input);
  if (newSet) {
    keys(value.openingPlacements, actorIds, actorIds, 'opening participant placements');
    if (initialActorPlacements && !isDeepStrictEqual(value.openingPlacements, initialActorPlacements))
      throw fail('Keep the exact source-prepared opening participant placements.', true);
    return Object.fromEntries(actorIds.map(id => [id, applyActorState(initialActorPlacements?.[id] ?? value.openingPlacements[id], null, id)]));
  }
  return Object.fromEntries(actorIds.map(id => { const original = start.actors.find(actor => actor.id === id);
    return [id, original ? { presence: input.startingPresence?.[id] || 'in-scene', ...Object.fromEntries(actorFields.map(key => [key, original[key]])) }
      : { presence: 'not-yet-entered', position: '', facing: '', travel: '', pose: '' }]; }));
}
function openingPropStates(value, input) {
  if (!input.authorOpeningProps) return clone(input.startingState.props);
  const { propIds, ownerIds } = inputContract(input);
  keys(value.openingProps, propIds, propIds, 'new-set opening props');
  return propIds.map(id => {
    const prop = value.openingProps[id];
    keys(prop, propFields, propFields, `complete opening prop ${id}`);
    if (typeof prop.exists !== 'boolean' || !['', ...ownerIds].includes(prop.ownerId)
      || !['visible', 'hidden', 'offscreen'].includes(prop.visibility))
      throw fail('Give every opening prop its exact existence, registered physical holder or empty ID, and visibility.', true);
    checkedText(prop.location, 100, `opening location of ${id}`, true);
    if (!prop.exists && (prop.ownerId || prop.visibility === 'visible'))
      throw fail('A nonexistent opening prop cannot be visible or physically held or worn.', true);
    return { id, ...clone(prop) };
  });
}
function ownerPresenceProps(props, actors) {
  return props.map(prop => prop.ownerId && prop.visibility === 'visible' && !visiblePresence(actors[prop.ownerId]?.presence)
    ? { ...prop, visibility: 'offscreen' } : prop);
}
function applyPropChanges(value, priorProps, input, actors, windowIndex) {
  const { propIds, ownerIds } = inputContract(input);
  keys(value, propIds, [], 'known prop changes');
  let props = clone(priorProps);
  const changes = {};
  for (const [id, change] of Object.entries(value)) {
    keys(change, propFields, [], `prop change ${id}`);
    if (!Object.keys(change).length) throw fail('Use a concrete known prop change or omit its key.', true);
    if (change.exists !== undefined && typeof change.exists !== 'boolean' || change.ownerId !== undefined && !['', ...ownerIds].includes(change.ownerId)
      || change.visibility !== undefined && !['visible', 'hidden', 'offscreen'].includes(change.visibility)) throw fail('Use the exact tracked prop state and registered holder.', true);
    if (change.location !== undefined) checkedText(change.location, 88, `location of ${id}`);
    const previous = props.find(prop => prop.id === id), updated = { ...previous, ...clone(change) };
    if (updated.exists && !updated.location.trim()) throw fail('Give the existing tracked prop its concrete location.', true);
    props = props.map(prop => prop.id === id ? updated : prop); changes[id] = clone(change);
  }
  // Validate the composed physical END while it still belongs to the schedule
  // writer. A sparse delta can retain custody or visibility from the preceding
  // state; checking only its supplied fields would admit an impossible state
  // and fail later during first-picture/continuity compilation, outside the
  // writer's existing output-correction retry.
  for (const prop of props) if (!prop.exists && (prop.ownerId || prop.visibility === 'visible'))
    throw fail(`${windowReference(input, windowIndex)} propChanges.${prop.id} produces a nonexistent prop that is visible or physically held or worn. `
      + 'Resolve physical existence, custody and visibility together from the exact source. Hidden or offscreen physical objects can still exist; an actually nonexistent object has no physical holder and is not visible.', true);
  if (input.sourceOwnedPropPresence) {
    const projected = ownerPresenceProps(props, actors);
    for (let index = 0; index < props.length; index++) if (projected[index].visibility !== props[index].visibility)
      changes[props[index].id] = { ...(changes[props[index].id] || {}), visibility: projected[index].visibility };
    props = projected;
  }
  return { props, changes };
}
function normalizedCamera(value, actorIds, physicalIds, input, index, eligiblePropIds) {
  const fields = [...Object.keys(DIRECTOR_TIMELINE_CAMERA_CHOICES), 'focusEntityId', 'framedActorIds',
    ...(input.physicalSchedule ? ['framedPropIds'] : []),
    ...(!input.sourcePictureTreatment ? ['endPicture'] : []), ...(cameraViewAuthored(input) ? ['viewInstruction'] : [])];
  keys(value, fields, fields.filter(key => key !== 'framedPropIds' || input.creativeSourceTiming), 'timed camera');
  for (const [key, choices] of Object.entries(DIRECTOR_TIMELINE_CAMERA_CHOICES)) if (!choices.includes(value[key])) throw fail(`Choose a supported timed camera ${key}.`, true);
  if (input.sourceCamera?.movement !== undefined && value.movement !== input.sourceCamera.movement) throw fail('Keep the exact source camera movement.', true);
  if (!['', ...actorIds, input.locationId].includes(value.focusEntityId) || !input.sourcePictureTreatment && !['scene', 'black'].includes(value.endPicture)
    || !Array.isArray(value.framedActorIds) || new Set(value.framedActorIds).size !== value.framedActorIds.length
    || value.framedActorIds.some(id => !physicalIds.includes(id))) throw fail('Frame only distinct participants physically present at this timed boundary.', true);
  if (input.physicalSchedule && (input.creativeSourceTiming || value.framedPropIds !== undefined) && (!Array.isArray(value.framedPropIds)
    || new Set(value.framedPropIds).size !== value.framedPropIds.length
    || value.framedPropIds.some(id => !eligiblePropIds.includes(id))))
    throw fail('Frame only distinct registered objects physically available within this timed window.', true);
  if (cameraViewAuthored(input)) checkedText(value.viewInstruction, 120, 'timed camera view instruction');
  const { viewInstruction, ...camera } = clone(value);
  const endPicture = input.sourcePictureTreatment
    ? input.sourcePictureTreatment.kind === 'fade-to-black' && index === 3 ? 'black' : 'scene' : camera.endPicture;
  // Automatic physical staging already owns the complete action and result.
  // The creative picture clause is renderer prose, never a parser input for
  // actor/body/object state. Exact source/human camera directions and the full
  // typed physical schedule remain separate authority throughout compilation.
  return { ...camera, endPicture, direction: cameraViewAuthored(input) ? viewInstruction : '' };
}
function physicalState(actors, props) {
  return { actors: Object.entries(actors).filter(([, state]) => visiblePresence(state.presence)).map(([id, state]) => ({ id, ...Object.fromEntries(actorFields.map(key => [key, state[key]])) })), props: clone(props) };
}
// Replay only the normalized typed ledger. This is the same boundary
// projection as compilation, not an interpretation of prose or pixel approval.
export function directorShotTimelineBoundaries(timeline) {
  if (!plain(timeline) || timeline.version !== 1 || !plain(timeline.opening)
    || !plain(timeline.opening.actors) || !Array.isArray(timeline.opening.props)
    || !Array.isArray(timeline.segments) || !timeline.segments.length)
    throw new TypeError('Project a complete normalized timed physical ledger.');
  let actors = clone(timeline.opening.actors), props = clone(timeline.opening.props);
  const start = physicalState(actors, props);
  for (const segment of timeline.segments) {
    if (!plain(segment.actors) || !plain(segment.propChanges))
      throw new TypeError('Replay complete normalized actor endpoints and tracked prop deltas.');
    actors = Object.fromEntries(Object.entries(segment.actors).map(([id, actor]) => {
      if (!plain(actor?.endState)) throw new TypeError('Replay each exact normalized actor endpoint.');
      return [id, clone(actor.endState)];
    }));
    for (const [id, changes] of Object.entries(segment.propChanges)) {
      const prop = props.find(item => item.id === id);
      if (!prop || !plain(changes)) throw new TypeError('Replay only an already tracked prop delta.');
      Object.assign(prop, clone(changes));
    }
  }
  return { start, end: physicalState(actors, props) };
}
function timelineBody(timeline) {
  const { timelineDigest, ...body } = timeline;
  return body;
}
export function normalizeDirectorShotTimeline(value, input, { context, schedule, deferFirstPicture = false } = {}) {
  const { actorIds, newSet, start } = inputContract(input);
  const physical = input.physicalSchedule === true;
  if (physical && !schedule) throw fail('Accept the complete source timing and physical staging before directing its picture and sound.');
  const mapFields = [...(input.sourceCues ? ['sourceWindows'] : []), 'dialogueWindows'];
  const rootFields = [...(physical && !deferFirstPicture ? ['firstPicture'] : []), ...(!physical ? ['connection', ...(newSet ? ['openingPlacements'] : [])] : []), ...(!schedule ? mapFields : []), 'windows'];
  keys(value, rootFields, rootFields, 'timed shot direction');
  if (physical && !deferFirstPicture && (typeof value.firstPicture !== 'string' || !value.firstPicture.trim()
    || value.firstPicture.length > DIRECTOR_FIRST_PICTURE_MAX_LENGTH || /[\x00-\x1f]/u.test(value.firstPicture)))
    throw fail('Write a complete positive first-picture scene description within ' + DIRECTOR_FIRST_PICTURE_MAX_LENGTH + ' characters.', true);
  if (!Array.isArray(value.windows) || value.windows.length !== 4) throw fail('Direct all four app-allocated windows in their exact order.', true);
  const fixed = schedule ? currentSchedule(schedule, input, context)
    : normalizeDirectorShotSchedule(Object.fromEntries(mapFields.map(key => [key, value[key]])), input, { context });
  const connection = normalizeConnection(physical ? fixed.connection : value.connection, input);
  let actors = physical ? clone(fixed.opening.actors) : openingActorStates(value, input);
  let props = physical ? clone(fixed.opening.props) : clone(start.props);
  const opening = { actors: clone(actors), props: clone(props) }, ranges = directorShotTimelineRanges(input.duration);
  const segments = value.windows.map((window, index) => {
    const windowFields = [...(!physical ? ['actors', 'propChanges'] : []), 'camera', 'sound'];
    keys(window, windowFields, windowFields, `window ${index + 1}`);
    if (!physical) keys(window.actors, actorIds, actorIds, `window ${index + 1} simultaneous participants`);
    const next = {};
    for (const id of actorIds) { const actor = physical ? undefined : window.actors[id];
      const endState = physical ? clone(fixed.windows[index].actors[id]) : applyActorChanges(actor, actors[id], id);
      const action = physical ? fixed.windows[index].performances[id] : checkedText(actor.performance, 140, `${id} performance`, true);
      if (actorAwaitingSource(input, id, index, fixed.sourceWindows) && action !== '')
        throw fail('A prepared participant has empty performance until its own allocated source cue.', true);
      if (!physical && ['hold', 'change'].includes(action.trim().toLowerCase())) throw fail(`Write an observable performance for ${id}; placementChanges supplies its physical consequences.`, true);
      next[id] = { action, endState }; }
    const applied = applyPropChanges(physical ? fixed.windows[index].propChanges : window.propChanges, props, input,
      Object.fromEntries(Object.entries(next).map(([id, actor]) => [id, actor.endState])), index);
    const startProps = props; props = applied.props;
    const changes = applied.changes;
    const startActors = actors;
    const startIds = Object.entries(startActors).filter(([, state]) => visiblePresence(state.presence)).map(([id]) => id);
    actors = Object.fromEntries(Object.entries(next).map(([id, actor]) => [id, actor.endState]));
    const endIds = Object.entries(actors).filter(([, state]) => visiblePresence(state.presence)).map(([id]) => id);
    // A movement may reveal an entrant during the window. The physical START
    // and END remain separate; the overall boundary frame sets are derived below.
    const frameIds = windowCameraActorIds(input, index, fixed.sourceWindows, startActors, actors);
    const camera = normalizedCamera(window.camera, actorIds, frameIds, input, index, windowCameraPropIds(startProps, props));
    if (actorAwaitingSource(input, camera.focusEntityId, index, fixed.sourceWindows))
      throw fail('Focus the current allocated source, leaving a later participant outside the current picture.', true);
    if (actorIds.includes(camera.focusEntityId) && !frameIds.includes(camera.focusEntityId))
      throw fail('Focus a participant physically present within this timed window or the current set geometry.', true);
    keys(window.sound, ['ambience', 'effects', 'music'], ['ambience', 'effects', 'music'], 'timed sound');
    const sound = Object.fromEntries(Object.entries(window.sound).map(([key, text]) => [key, checkedText(text, key === 'music' ? 80 : 100, `timed ${key}`)]));
    const dialogueIndices = clone(fixed.windows[index].dialogueIndices);
    const dialogue = dialogueIndices.map(number => { const line = input.dialogue[number];
      if (line.characterId && ![...startIds, ...endIds].includes(line.characterId)) throw fail('Place the actual speaker in this timed physical window before assigning its speech.', true);
      return { index: number, ...clone(line) }; });
    return { ...ranges[index], ...(input.sourceCues ? { sourceCues: clone(fixed.windows[index].sourceCues) } : {}),
      ...(input.sourceSequence ? { sourceSequence: clone(fixed.windows[index].sourceSequence) } : {}),
      ...(physical && Object.hasOwn(fixed.windows[index], 'sceneActivity') ? { sceneActivity: fixed.windows[index].sceneActivity } : {}),
      actors: next, propChanges: changes, camera, sound, dialogueIndices, dialogue };
  });
  const continuity = { start: physicalState(opening.actors, opening.props), end: physicalState(actors, props) };
  const firstCamera = segments[0].camera, lastCamera = segments[3].camera;
  const camera = { ...Object.fromEntries([...Object.keys(DIRECTOR_TIMELINE_CAMERA_CHOICES), 'focusEntityId'].map(key => [key, firstCamera[key]])),
    frameCast: { startIds: continuity.start.actors.map(actor => actor.id).filter(id => opening.actors[id].presence === 'in-scene' && firstCamera.framedActorIds.includes(id)),
      endIds: lastCamera.endPicture === 'black' ? [] : continuity.end.actors.map(actor => actor.id).filter(id => actors[id].presence === 'in-scene' && lastCamera.framedActorIds.includes(id)) } };
  const sound = Object.fromEntries(['ambience', 'effects', 'music'].map(key => [key, [...new Set(segments.map(segment => segment.sound[key]).filter(Boolean))].join('\n')]));
  const timeline = { version: 1, duration: input.duration, opening, segments,
    ...(physical && !deferFirstPicture ? { firstPicture: { version: 1, text: value.firstPicture } } : {}),
    ...(input.sourceCues ? { sourceCues: clone(input.sourceCues) } : {}),
    ...(input.sourceSequence ? { sourceSequence: clone(input.sourceSequence) } : {}),
    ...(fixed.sourceRoles || input.sourceRoles ? { sourceRolePartition: sourceRolePartition(input, fixed.sourceRoles || input.sourceRoles) } : {}),
    ...(input.sourcePictureTreatment ? { sourcePictureTreatment: clone(input.sourcePictureTreatment) } : {}),
    sourceDigest: hash({ version: 1, input, context: context === undefined ? null : context }) };
  // A camera-only draft is an intermediate language-rendering input, not a
  // current persisted production contract. The complete first picture must
  // arrive before the final timeline and its receipt can be admitted.
  if (!deferFirstPicture) timeline.timelineDigest = hash(timeline);
  return { connection, timeline, continuity, camera, sound, dialogue: clone(input.dialogue) };
}

export function directorShotTimelineCurrent(timeline, input, { context } = {}) {
  try { inputContract(input); return plain(timeline) && timeline.version === 1
    && timeline.sourceDigest === hash({ version: 1, input, context: context === undefined ? null : context })
    && timeline.timelineDigest === hash(timelineBody(timeline))
    && (input.creativeSourceTiming ? creativeRolePartitionCurrent(timeline.sourceRolePartition, input, context)
      : isDeepStrictEqual(timeline.sourceRolePartition, sourceRolePartition(input))); } catch { return false; }
}

// An exact copied cue is already directed once by its source-window receipt.
// This projection recognizes no paraphrases or guessed actor/body semantics.
export function directorSourceCueCopyIndices(timeline, performance) {
  if (!plain(timeline) || timeline.version !== 1 || timeline.timelineDigest !== hash(timelineBody(timeline))
    || !Array.isArray(timeline.sourceCues) || typeof performance !== 'string') return [];
  const compare = value => value.normalize('NFC').replace(/\s+/gu, ' ').trim();
  const candidate = compare(performance);
  if (!candidate) return [];
  return timeline.sourceCues.filter(cue => typeof cue.text === 'string' && compare(cue.text) === candidate).map(cue => cue.index);
}
// The caller verifies the owned material, exact bytes and requirement receipt.
// This pure rendering projection never changes the stored physical contract.
export function directorObservedOpeningProjection(actors, props, evidence) {
  if (evidence?.version !== 3 || evidence.policy?.mode !== 'source-grounded-new-set'
    || !Array.isArray(evidence.actorStates) || !Array.isArray(evidence.propStates)
    || [...evidence.actorStates, ...evidence.propStates].some(row => row.verdict !== 'observed')
    || evidence.actorStates.some(row => typeof row.evidence !== 'string' || !row.evidence.trim())) return null;
  const actorEvidence = Object.fromEntries(evidence.actorStates.filter(row => actors[row.id]).map(row => [row.id, row.evidence]));
  const initialFrame = { actors: clone(actors), actorEvidence, hands: {},
  props: Object.fromEntries(evidence.propStates.filter(row => props.some(prop => prop.id === row.id) && typeof row.evidence === 'string' && row.evidence.trim()).map(row => [row.id, row.evidence])) };
  // A holistic caption cannot be parsed into world coordinates or body duties.
  // It owns the first image once; only later typed changes establish new fields.
  return { initialFrame, physicalPosture: {},
    frameFields: Object.fromEntries(Object.keys(actorEvidence).map(id => [id, [...actorFields]])) };
}

// An automatic supplementary row sometimes copies the entire proposed state
// into its performance text. A verified opening owns those unchanged fields;
// do not reissue the discarded proposal through a second prose channel.
// Match only exact known values and structural field labels/separators. Any
// additional action words keep the performance intact; source prose is separate.
export function nativeBaselineStateEcho(performance, state, overridden) {
  if (!overridden?.size || !plain(state)) return false;
  const exact = text => text.normalize('NFC').replace(/\s+/gu, ' ').trim();
  const candidate = exact(performance), entries = ['presence', ...actorFields].filter(key => typeof state[key] === 'string' && state[key].trim())
    .map(key => ({ key, value: exact(state[key]) }));
  const visit = (remaining, unused, affected) => {
    for (const entry of unused) for (const phrase of [entry.value, `${entry.key}=${entry.value}`, `${entry.key}: ${entry.value}`, `${entry.key} ${entry.value}`]) {
      if (!remaining.startsWith(phrase)) continue;
      const rest = remaining.slice(phrase.length).trim(), usedOverride = affected || overridden.has(entry.key);
      if (rest === '' || rest === '.') { if (usedOverride) return true; continue; }
      if ((rest[0] === ',' || rest[0] === ';') && visit(rest.slice(1).trim(), unused.filter(item => item !== entry), usedOverride)) return true;
    }
    return false;
  };
  return visit(candidate, entries, false);
}
export function directorShotTimelinePrompt(timeline, { sourceAction = '', characters = [], propDefinitions = [], actorLabels = {}, propLabels = {}, dialogue,
  noSpeech = false, audioEnabled = true, openingEvidence = null, compiledOpeningStill = null } = {}) {
  if (!plain(timeline) || timeline.version !== 1 || timeline.timelineDigest !== hash(timelineBody(timeline)) || !Array.isArray(timeline.segments)) throw fail('Render a complete current timed-direction receipt.');
  const name = id => actorLabels[id] || characters.find(actor => actor.id === id)?.name || id;
  const propName = id => propLabels[id] || propDefinitions.find(prop => prop.id === id)?.description || id;
  const lines = sourceAction && !timeline.sourceCues ? ['Source action:', sourceAction] : [];
  const observed = directorObservedOpeningProjection(timeline.opening.actors, timeline.opening.props, openingEvidence);
  const frameFields = new Map(Object.keys(timeline.opening.actors).map(id => [id, new Set(observed?.frameFields[id] || [])]));
  const changedPhysicalFields = new Map(Object.keys(timeline.opening.actors).map(id => [id, new Set()]));
  if (audioEnabled && timeline.sourceCues) lines.push('Source cues supply the primary action and sound in their assigned time range. Sound layers below supplement that source; none means no additional layer.');
  lines.push('Opening:');
  for (const [id, actor] of Object.entries(observed?.initialFrame.actors || timeline.opening.actors)) lines.push(`${name(id)}: ${observed?.initialFrame.actorEvidence[id] || ['presence', ...actorFields].filter(key => actor[key] !== '').map(key => `${key}=${actor[key]}`).join('; ')}.`);
  for (const prop of timeline.opening.props) lines.push(`${propName(prop.id)}: ${observed?.initialFrame.props[prop.id] || propFields.map(key => `${key}=${key === 'ownerId' && prop[key] ? name(prop[key]) : prop[key]}`).join('; ')}.`);
  const previousProps = new Map(timeline.opening.props.map(prop => [prop.id, prop]));
  const observedPropHolds = new Set(Object.keys(observed?.initialFrame.props || {}));
  const cameraRuns = new Map();
  for (let index = 0; index < timeline.segments.length;) {
    const first = timeline.segments[index];
    let last = index;
    while (last + 1 < timeline.segments.length
      && timeline.segments[last].endSeconds === timeline.segments[last + 1].startSeconds
      && isDeepStrictEqual(first.camera, timeline.segments[last + 1].camera)) last++;
    cameraRuns.set(first, timeline.segments[last]);
    index = last + 1;
  }
  let previousPlanned = timeline.opening.actors;
  for (const segment of timeline.segments) {
    lines.push(`[${segment.startSeconds}-${segment.endSeconds}s]`);
    if (Object.hasOwn(segment, 'sceneActivity') && segment.sceneActivity.trim()) lines.push(segment.sceneActivity);
    let observedStateHold = false;
    const appendSpeech = assigned => {
      if (!assigned) throw fail('Render the complete allocated source sequence.');
      const line = dialogue ? dialogue[assigned.index] : assigned;
      if (!line || line.characterId !== assigned.characterId || line.text !== assigned.text || line.delivery !== assigned.delivery) throw fail('Render the exact allocated source speech unchanged.');
      if (audioEnabled && !noSpeech) lines.push(`${line.characterId ? name(line.characterId) : 'Voiceover'} says: ${line.text}${line.delivery ? '\nDelivery: ' + line.delivery : ''}`);
    };
    // Proven screenplay spans retain action and speech order inside the same
    // time range as well as between ranges. Historical receipts keep their
    // existing projection; authored text is never reordered by inference.
    if (segment.sourceSequence) for (const item of segment.sourceSequence) {
      if (item.kind === 'cue') {
        const cue = segment.sourceCues?.find(value => value.index === item.index);
        if (!cue) throw fail('Render the complete allocated source sequence.');
        lines.push('Source cue: ' + cue.text);
      } else if (item.kind === 'dialogue') appendSpeech(segment.dialogue.find(value => value.index === item.index));
      else throw fail('Render the complete allocated source sequence.');
    }
    else for (const cue of segment.sourceCues || []) lines.push('Source cue: ' + cue.text);
    for (const [id, actor] of Object.entries(segment.actors)) {
      const active = frameFields.get(id), established = changedPhysicalFields.get(id);
      const stateEcho = observed && isDeepStrictEqual(actor.endState, previousPlanned[id])
        && nativeBaselineStateEcho(actor.action, previousPlanned[id], active);
      if (actor.action.trim() && !stateEcho && !directorSourceCueCopyIndices(timeline, actor.action).length) lines.push(`${name(id)}: ${actor.action}`);
      const changes = ['presence', ...actorFields].filter(key => actor.endState[key] !== previousPlanned[id]?.[key]);
      for (const key of changes) { established.add(key); active?.delete(key); }
      const physicalHold = stateEcho || observed?.frameFields[id]?.length && actor.action.trim() === '' && changes.length === 0;
      if (physicalHold) {
        observedStateHold = true;
        const hold = ['presence', ...actorFields].filter(key => established.has(key)).map(key => `${key}=${actor.endState[key]}`);
        lines.push(`${name(id)} keeps its ${established.size ? 'preceding' : 'opening'} physical posture, placement and support/contact relationship as the camera view changes${hold.length ? ': ' + hold.join('; ') : ''}.`);
      }
      // Only a planned physical change becomes a new physical instruction.
      // The first frame's composition is never compared with a world ledger.
      if (changes.length) lines.push(`${name(id)} at ${segment.endSeconds}s: ${changes.map(key => `${key}=${actor.endState[key]}`).join('; ')}.`);
    }
    for (const [id, change] of Object.entries(segment.propChanges)) {
      const prior = previousProps.get(id) || {};
      const changes = Object.entries(change).filter(([key, value]) => value !== prior[key]);
      if (changes.length) observedPropHolds.delete(id);
      if (changes.length) lines.push(`${propName(id)}: ${changes.map(([key, value]) => `${key}=${key === 'ownerId' && value ? name(value) : value}`).join('; ')}.`);
      previousProps.set(id, { ...prior, ...change });
    }
    if (observedStateHold) for (const id of observedPropHolds)
      lines.push(`${propName(id)} at ${segment.endSeconds}s keeps its opening physical placement and support/contact relationship as the camera view changes.`);
    const camera = segment.camera, cameraEnd = cameraRuns.get(segment);
    if (cameraEnd) lines.push(`Camera${cameraEnd === segment ? '' : ` [${segment.startSeconds}-${cameraEnd.endSeconds}s]`}: ${camera.shotSize}, ${camera.angle}, ${camera.movement}; framed ${camera.framedActorIds.map(name).join(', ') || 'the setting'}${Array.isArray(camera.framedPropIds) ? '; pictured objects ' + (camera.framedPropIds.map(propName).join(', ') || 'none selected') : ''}${camera.focusEntityId ? '; focus ' + name(camera.focusEntityId) : ''}${camera.direction ? '; ' + camera.direction : ''}; end picture ${camera.endPicture}.`);
    for (const [key, label] of [['ambience', 'Ambience'], ['effects', 'Additional effects'], ['music', 'Music']]) if (audioEnabled && segment.sound[key]) lines.push(`${label}: ${segment.sound[key]}`);
    if (segment.index === timeline.segments.length - 1 && timeline.sourcePictureTreatment?.kind === 'fade-to-black'
      && !timeline.sourceCues?.some(cue => cue.text.includes(timeline.sourcePictureTreatment.evidence)))
      lines.push('Closing source: ' + timeline.sourcePictureTreatment.evidence);
    if (!segment.sourceSequence) for (const assigned of audioEnabled && !noSpeech ? segment.dialogue : []) appendSpeech(assigned);
    previousPlanned = Object.fromEntries(Object.entries(segment.actors).map(([id, actor]) => [id, actor.endState]));
  }
  return lines.join('\n');
}
