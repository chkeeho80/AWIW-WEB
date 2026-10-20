import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { directorScaffold, directorRequestedShotCount, directorText, normalizeDirectorShots, directorTimelineAuthorityDigest } from './director-plan.mjs';
import { directorCameraSchema, directorShotContinuitySchema, normalizeDirectorStoryContinuity, directorNoSpeech } from './director-shot-contract.mjs';
import { directorStructuredPromptCurrent, directorStructuredShotPrompt, directorContinuityStateCurrent, directorContinuityStateText, normalizeDirectorShotContinuity, directorTimelineProvenance, directorTimelineCurrent, directorTimedParticipantIds, directorPromptProvenance } from './director-shot-contract.mjs';
import { directorStoryFingerprint, directorGeneratedStoryScriptDigest, storyContent } from './director-story.mjs';
import { directorDeterministicReview, directorPlanFingerprint } from './director-review.mjs';
import { validateLocalAiOutput } from './local-ai-runtime.mjs';
import { directorNarrativeSourceContract, validateDirectorNarrativeSourceDialogue, directorNarrativeSourceCameraMovement, directorNarrativeSourcePictureTreatment, directorNarrativeSourceCues, directorNarrativeSourceSequence } from './director-narrative-source.mjs';
import { directorAutomaticCameraAuthority } from './director-camera-authority.mjs';
import { directorShotScheduleSchema, directorShotScheduleMessages, normalizeDirectorShotSchedule, directorShotScheduleOutputBudget, directorShotTimelineSchema, directorShotTimelineMessages, normalizeDirectorShotTimeline, directorShotTimelineOutputBudget, DIRECTOR_FIRST_PICTURE_MAX_LENGTH } from './director-shot-timeline.mjs';
import { directorInitialCastSchema, directorInitialCastMessages, normalizeDirectorInitialCast,
  directorInitialCastAuditSchema, directorInitialCastAuditMessages, normalizeDirectorInitialCastAudit, directorInitialCastAuditCurrent } from './director-initial-cast.mjs';
import { directorSourceRolesSchema, directorSourceRolesMessages, normalizeDirectorSourceRoles, normalizeDirectorSourceRolesBatch, directorSourceRolesCurrent } from './director-source-roles.mjs';
import { directorBuildProductionSource, directorProductionSourceCurrent, directorProductionSourceText, directorProductionSourceRange } from './director-production-source.mjs';
import { directorPlanSemanticExactFactTransport } from './director-plan-semantic-review.mjs';
import { directorEventPerformanceSchema, directorEventPerformanceMessages, normalizeDirectorEventPerformance,
  directorEventPhysicsSchema, directorEventPhysicsMessages, directorEventPhysicsReply } from './director-event-performance.mjs';

const clone = value => structuredClone(value);
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const record = properties => ({ type: 'object', additionalProperties: false, properties, required: Object.keys(properties) });
const string = maxLength => ({ type: 'string', minLength: 1, maxLength });
const optionalString = maxLength => ({ type: 'string', maxLength });
const ids = values => ({ type: 'array', maxItems: values.length, uniqueItems: true, items: { type: 'string', enum: values.length ? values : [''] } });
const invalid = message => Object.assign(new Error(message), { statusCode: 422, retryableOutput: true, code: 'director_narrative_plan_invalid' });
const worldId = locationId => 'world_' + createHash('sha256').update(locationId).digest('hex').slice(0, 16);
const initialActorFields = ['presence', 'position', 'facing', 'travel', 'pose'];
const physicalPresence = presence => presence === 'in-scene' || presence === 'offscreen';
const initialActorCaps = { position: 72, facing: 48, travel: 48, pose: 88 };
const initialActorText = maximum => ({ ...optionalString(maximum), pattern: '^[^"\\\\\\x00-\\x1f]{0,' + maximum + '}$' });
const geometryOnly = world => Object.fromEntries(['id', 'locationId', 'layout', 'axis', 'cameraSide', 'props'].map(key => [key, clone(world[key])]));
function initialStagingSet(story, groupId) {
  const staging = story.storyboard?.initialStaging;
  if (staging?.version !== 2 || staging.scriptDigest !== directorGeneratedStoryScriptDigest(directorProductionSourceText(story))) return undefined;
  return staging.sets?.find(set => set.groupId === groupId);
}
function initialSetSource(story, task) {
  const events = new Map((story.beats || []).map(event => [event.id, event]));
  const range = story.storyboard?.sourceRanges?.find(range => events.get(range.eventId)?.locationId === task.locationId);
  if (!range) throw new TypeError('Allocate the complete screenplay before preparing its source-owned physical opening.');
  return { range: clone(range), event: clone(events.get(range.eventId)) };
}
// Evidence is an app-owned selectable source span, not text the model must
// reproduce. Identical sentences remain distinguishable by their offsets.
export function directorNarrativeWorldSourceCues(story) {
  const events = new Map((story.beats || []).map(event => [event.id, event]));
  const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' }), cues = new Map();
  for (const range of story.storyboard?.sourceRanges || []) {
    for (const sentence of segmenter.segment(range.sourceText)) {
      if (!sentence.segment.trim()) continue;
      const startOffset = range.startOffset + sentence.index, endOffset = startOffset + sentence.segment.length;
      const id = 'source_' + startOffset + '_' + endOffset;
      if (cues.has(id)) continue;
      const text = directorProductionSourceText(story).slice(startOffset, endOffset);
      if (text !== sentence.segment) throw new TypeError('Source evidence must retain its exact confirmed screenplay range.');
      cues.set(id, { id, shotId: range.shotId, eventId: range.eventId,
        locationId: events.get(range.eventId)?.locationId, startOffset, endOffset, text });
    }
  }
  if (!cues.size) throw new TypeError('Allocate the confirmed screenplay before selecting its physical source evidence.');
  return [...cues.values()];
}
export function directorNarrativeWorldLandmarks(story, task) {
  const place = story.locations.find(location => location.id === task.locationId);
  if (!place?.description?.trim()) throw new TypeError('Supply the complete physical set description.');
  const landmarks = ['left', 'right', 'near', 'far'].map(side => ({ id: 'set_' + side,
    text: side + ' side of the set', source: 'set-coordinate' }));
  const segmenter = new Intl.Segmenter('en', { granularity: 'word' }), seen = new Set();
  for (const word of segmenter.segment(place.description)) {
    if (!word.isWordLike || seen.has(word.segment)) continue;
    seen.add(word.segment);
    landmarks.push({ id: 'landmark_' + word.index, text: word.segment, source: 'location-description',
      startOffset: word.index, endOffset: word.index + word.segment.length });
  }
  return landmarks;
}
const fullAuthority = project => ({ ...Object.fromEntries(['idea', 'script', 'style', 'language', 'references', 'referenceAnalysis', 'creativeOutline', 'comments']
  .filter(key => project[key] !== undefined).map(key => [key, clone(project[key])])), spokenLanguage: project.spokenLanguage || 'English' });
const storyOf = project => {
  const story = project?.story;
  if (!story?.script?.trim() || !Array.isArray(story.characters) || !Array.isArray(story.locations) || !story.locations.length)
    throw new TypeError('Supply the complete confirmed narrative and its coarse cast and places.');
  return story;
};
const slotAt = (allocation, index) => {
  if (!Number.isSafeInteger(index) || index < 0 || !allocation?.shots?.[index]) throw new TypeError('Choose an app-allocated narrative shot.');
  return allocation.shots[index];
};
const completePrevious = (allocation, index, previousShots) => {
  if (!Array.isArray(previousShots) || previousShots.length !== index
    || previousShots.some((shot, position) => shot?.id !== allocation.shots[position].id))
    throw new TypeError('Provide every preceding planned shot in its exact allocated order.');
};

function storyboardNarrativeContext(story) {
  if (story.pipeline !== 'narrative-first-v1') return { confirmedNarrative: clone(story) };
  // The screenplay is canonical creative content. A production allocation is
  // a later app output, not a second screenplay to copy on the next planning run.
  const confirmedNarrative = Object.fromEntries(['title', 'synopsis', 'bible', 'script', 'endingPrompt', 'characters', 'locations']
    .filter(key => story[key] !== undefined).map(key => [key, clone(story[key])]));
  const generated = story.storyboard?.generatedEvents;
  if (Array.isArray(generated)) {
    const changed = (story.beats || []).filter(event => !generated.some(original => original.id === event.id && isDeepStrictEqual(original, event)));
    const removedEventIds = generated.filter(event => !story.beats?.some(current => current.id === event.id)).map(event => event.id);
    return { confirmedNarrative, ...(changed.length || removedEventIds.length ? {
      humanEventDirections: { events: clone(changed), removedEventIds }
    } : {}) };
  }
  if (story.storyboard) {
    return { confirmedNarrative, priorEventAllocation: { source: 'prior-app-production-allocation', provenanceUnknown: true,
      events: clone(story.beats || []), ...(story.continuity ? { preparedStaging: clone(story.continuity) } : {}) } };
  }
  // The narrative writer's single bridge beat is app storage, not authored
  // timing. Any other unclassified event data remain explicit human direction.
  const events = (story.beats || []).filter(event => event.id !== 'narrative_whole');
  return { confirmedNarrative, ...(events.length ? { humanEventDirections: { events: clone(events), removedEventIds: [] } } : {}) };
}
function narrativeSourceContract(project, range, slot) {
  const context = storyboardNarrativeContext(storyOf(project)), directions = context.humanEventDirections;
  const pending = (project.comments || []).filter(comment => !comment.status || comment.status === 'pending');
  const relevantComments = pending.filter(comment => !comment.shotId || comment.shotId === slot?.id || comment.shotId === slot?.beatId);
  const currentDirections = (directions?.events || []).filter(event => event.id === slot?.beatId);
  return directorNarrativeSourceContract(project, range, { noSpeech: directorNoSpeech(project),
    compilerAllowed: !directions && !pending.length,
    additionalSpeechSources: [...currentDirections.map(event => ({ source: 'authored-event:' + event.id,
      text: event.description, ...(event.dialogue ? { dialogue: event.dialogue } : {}) })),
      ...relevantComments.map(comment => ({ source: 'authored-comment:' + comment.id, text: comment.text }))] });
}
function sourceOwnedPhysicalEvent(project, allocation, index) {
  const story = storyOf(project), slot = slotAt(allocation, index), beat = story.beats.find(event => event.id === slot.beatId);
  const original = story.storyboard?.generatedEvents?.find(event => event.id === slot.beatId);
  if (story.pipeline !== 'narrative-first-v1' || !original || !isDeepStrictEqual(beat, original)) return undefined;
  const range = narrativeShotSourceRange(story, allocation, index);
  const contract = narrativeSourceContract(project, range, slot);
  const dialogue = beat.dialogue || [];
  if (!contract.actionOwned || beat.description !== contract.actionText
    || !(contract.dialogueOwned ? isDeepStrictEqual(dialogue, contract.dialogue) : !dialogue.length && !contract.utterances.length)) return undefined;
  return { event: Object.fromEntries(Object.entries(beat).filter(([key]) => !['title', 'cause', 'result'].includes(key))), range,
    notes: { source: 'app-generated-storyboard-inference', authority: 'fallible-planning-notes', eventId: beat.id,
      ...Object.fromEntries(['title', 'cause', 'result'].filter(key => beat[key] !== undefined).map(key => [key, clone(beat[key])])) } };
}
function narrativeSourceCamera(project, allocation, index) {
  const story = storyOf(project), slot = slotAt(allocation, index), beat = story.beats?.find(event => event.id === slot.beatId);
  const original = story.storyboard?.generatedEvents?.find(event => event.id === slot.beatId);
  if (story.pipeline !== 'narrative-first-v1' || !beat || !original || !isDeepStrictEqual(beat, original)) return undefined;
  // Exact server-owned production-contract receipts survive unchanged AI
  // plans, but are removed on manual changes. A prompt digest alone cannot
  // establish that its camera was never edited. Unknown/manual contracts keep
  // the conservative bypass; an unchanged AI camera is history on replan.
  const saved = project.plan?.shots?.find(shot => shot.id === slot.id || shot.beatId === slot.beatId);
  const review = project.plan?.review;
  const unchangedAutomatic = saved && review?.scope === 'preproduction-contract' && review.status === 'passed'
    && review.semanticApproval === false && review.planFingerprint === directorPlanFingerprint(project.plan)
    && saved.promptProvenance?.source === 'structured-ai' && directorStructuredPromptCurrent(saved);
  if (saved && !unchangedAutomatic) return undefined;
  const cameraAuthority = [project.idea, project.script, project.style,
    ...(project.references || []).flatMap(reference => [reference.label, reference.description])];
  if (cameraAuthority.some(text => typeof text === 'string'
    && /\bcamera\b|\b(?:zoom(?:s|ing)?|pan(?:s|ning)?|tilt(?:s|ing)?|tracking|orbit(?:s|ing)?|static|fixed|locked[- ]off|slow-push-in|slow-pull-out|pan-left|pan-right|tilt-up|tilt-down)\b|\b(?:no|without)\s+movement\b/iu.test(text))) return undefined;
  const range = narrativeShotSourceRange(story, allocation, index);
  const contract = narrativeSourceContract(project, range, slot);
  if (!contract.actionOwned || beat.description !== contract.actionText) return undefined;
  return directorNarrativeSourceCameraMovement(contract);
}
const narrativeStartingState = (story, beat, previous) => {
  const group = story.continuity.groups.find(item => item.id === beat.groupId);
  const currentPrevious = previous?.continuity && directorContinuityStateCurrent(previous);
  const inherited = Boolean(currentPrevious && previous.continuity.groupId === group.id);
  const props = group.props.map(prop => {
    const carried = currentPrevious && previous.continuity.end.props.find(row => row.id === prop.id);
    return carried ? clone(carried) : { id: prop.id, ...clone(prop.initialState) };
  });
  return { inherited, state: inherited ? clone(previous.continuity.end) : { actors: [], props } };
};

export function directorNarrativePlanAllocation(project, { limits = {}, shotCount = directorRequestedShotCount(project) } = {}) {
  const scaffold = directorScaffold(project.targetSeconds, { ...limits, shotCount });
  let elapsed = 0;
  const shots = scaffold.flatMap(scene => scene.shots).map((shot, index) => {
    const startSeconds = elapsed; elapsed = Math.round((elapsed + shot.duration) * 100) / 100;
    return { id: 'shot_' + randomUUID(), beatId: 'event_' + String(index + 1).padStart(3, '0'), scene: index + 1,
      position: index + 1, duration: shot.duration, startSeconds, endSeconds: elapsed };
  });
  return { version: 1, targetSeconds: project.targetSeconds, shots, limits: clone(limits) };
}

// Story prose is a whole-film outline, not a duration map. Writers develop
// each slot from the complete story and the actual previously written events.
export function directorNarrativePlanningRanges(script, allocation) {
  if (typeof script !== 'string' || !script.trim() || !allocation?.shots?.length)
    throw new TypeError('Supply the complete story and timed production slots.');
  const total = allocation.shots.reduce((sum, slot) => sum + slot.duration, 0);
  let elapsed = 0;
  return allocation.shots.map(slot => {
    const startFraction = elapsed / total; elapsed += slot.duration;
    return { shotId: slot.id, eventId: slot.beatId, mode: 'whole-story-progression',
      startFraction, endFraction: elapsed / total, startOffset: 0, endOffset: script.length, sourceText: script };
  });
}
function narrativeShotSourceRange(story, allocation, index) {
  const slot = slotAt(allocation, index);
  const production = directorProductionSourceRange(story, { shotId: slot.id, eventId: slot.beatId });
  if (production) return production;
  if (story.productionScript !== undefined) throw invalid('The expanded production source changed; rebuild and review its timed plan before directing shots.');
  return directorNarrativeScreenplayRanges(story.script, allocation)[index];
}

// Screenplay headings and transitions organize the following depicted block;
// they are not complete performances. This recognizes formatting grammar only,
// not actors, actions, genre, or whether the depicted story makes sense.
const screenplayMetadataLine = line => {
  const text = line.trim().toUpperCase();
  return /^(?:\d+[A-Z]?[.)]?\s+)?(?:INT\.\/EXT\.|EXT\.\/INT\.|INT\/EXT\.|EXT\/INT\.|I\/E\.|INT\.|EXT\.)(?:\s+.*)?$/u.test(text)
    || /^(?:(?:SMASH|MATCH|JUMP|HARD|SLOW)\s+)?(?:CUT|DISSOLVE|WIPE|FADE|IRIS)(?:\s+(?:TO|IN|OUT)(?:\s+.*)?)?[:.]?$/u.test(text);
};
const screenplayContentStart = (script, start, end) => {
  for (const match of script.slice(start, end).matchAll(/[^\r\n]+(?:\r?\n)?|\r?\n/g))
    if (match[0].trim() && !screenplayMetadataLine(match[0])) return start + match.index;
  return end;
};
function screenplayTextUnits(script) {
  const paragraphEnds = [...script.matchAll(/\r?\n[\t ]*(?:\r?\n)+/g)].map(match => match.index + match[0].length);
  if (paragraphEnds.at(-1) !== script.length) paragraphEnds.push(script.length);
  const blocks = []; let start = 0, pendingStart = 0;
  for (const end of paragraphEnds) {
    const contentStart = screenplayContentStart(script, start, end);
    if (contentStart < end) {
      blocks.push({ start: pendingStart, end, contentStart, contentEnd: end });
      pendingStart = end;
    }
    start = end;
  }
  // A final transition/blank suffix belongs to the last depicted block rather
  // than becoming a final shot containing only formatting.
  if (blocks.length) blocks.at(-1).end = script.length;
  return blocks;
}

// Editorial coverage follows source order and the app's time allocation. It
// assigns complete text units, never guesses what a passage means or approves
// its staging. Offsets are JavaScript UTF-16 indices into the unchanged script.
export function directorNarrativeScreenplayRanges(script, allocation) {
  if (typeof script !== 'string' || !script.trim() || !allocation?.shots?.length
    || allocation.shots.some(slot => !Number.isFinite(slot.duration) || slot.duration <= 0))
    throw new TypeError('Supply the complete screenplay and positive app-allocated slot durations.');
  const total = allocation.shots.reduce((sum, slot) => sum + slot.duration, 0), blocks = screenplayTextUnits(script);
  const boundaries = new Set(blocks.map(block => block.end));
  let units = [...boundaries].sort((a, b) => a - b);
  // Prefer paragraphs: a speaker, parenthetical and spoken lines in one
  // screenplay block stay together whenever there are enough complete blocks.
  if (units.length < allocation.shots.length) {
    const sentences = new Set(boundaries), segmenter = new Intl.Segmenter('en', { granularity: 'sentence' });
    for (const block of blocks) {
      const passages = [...segmenter.segment(script.slice(block.contentStart, block.contentEnd))].filter(sentence => sentence.segment.trim());
      // Keep the heading prefix with the first sentence, and a final formatting
      // suffix with the last sentence, even when short prose needs subdivision.
      for (const sentence of passages.slice(0, -1)) sentences.add(block.contentStart + sentence.index + sentence.segment.length);
    }
    units = [...sentences].filter(end => end > 0).sort((a, b) => a - b);
  }
  const whole = units.length < allocation.shots.length;
  let offset = 0, unitIndex = -1, elapsed = 0;
  return allocation.shots.map((slot, index) => {
    const startFraction = elapsed / total; elapsed += slot.duration;
    const endFraction = index === allocation.shots.length - 1 ? 1 : elapsed / total;
    let end = script.length;
    if (!whole && index < allocation.shots.length - 1) {
      const lastAllowed = units.length - (allocation.shots.length - index), target = script.length * endFraction;
      let next = unitIndex + 1;
      for (let candidate = next + 1; candidate <= lastAllowed; candidate++)
        if (Math.abs(units[candidate] - target) < Math.abs(units[next] - target)) next = candidate;
      unitIndex = next; end = units[next];
    }
    const startOffset = whole ? 0 : offset, endOffset = whole ? script.length : end;
    if (!whole) offset = end;
    return { shotId: slot.id, eventId: slot.beatId, mode: whole ? 'whole-story-progression' : 'temporal-source-coverage',
      startFraction, endFraction, startOffset, endOffset, sourceText: script.slice(startOffset, endOffset) };
  });
}

// Only repeated exact strings are shared. The decoder reconstructs the entire
// original object, including whitespace, Unicode, authored prose and receipts.
// Substring sharing also preserves derived prompts instead of dropping them.
export function packDirectorNarrativePlanFacts(payload, { shareExactSegments = false, minimumStringLength = 64, shareRecordRows = false,
  recordRowsAfterSharing = false } = {}) {
  const strings = [], objects = []; let reservedShape = false;
  const visit = value => {
    if (typeof value === 'string') strings.push(value);
    else if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === 'object') {
      if (Object.keys(value).length === 1 && (Object.hasOwn(value, 'factRef') || Object.hasOwn(value, 'textParts')
        || Object.hasOwn(value, 'factRows'))) reservedShape = true;
      objects.push(value);
      Object.values(value).forEach(visit);
    }
  };
  visit(payload);
  // Never reinterpret a literal source object as a packing control token.
  if (reservedShape) return clone(payload);
  const candidateStrings = shareExactSegments ? [...strings, ...strings.flatMap(text => text.split(/(?<=\n)/u)),
    ...strings.flatMap(text => text.split(/(?<=\n)|(?<=; )|(?<=\. )/u))] : strings;
  const candidates = [...new Set(candidateStrings.filter(text => text.length >= minimumStringLength))].map(text => ({ text,
    count: strings.reduce((sum, source) => sum + source.split(text).length - 1, 0) }))
    .filter(({ count, text }) => count > 1 && (JSON.stringify(text).length - 22) * (count - 1) > 40)
    .sort((a, b) => b.text.length - a.text.length);
  const objectCounts = new Map();
  for (const value of objects) {
    const encoded = JSON.stringify(value);
    if (encoded.length >= 64) objectCounts.set(encoded, (objectCounts.get(encoded) || 0) + 1);
  }
  const objectCandidates = [...objectCounts].filter(([encoded, count]) => count > 1 && (encoded.length - 22) * (count - 1) > 40)
    .sort(([a], [b]) => b.length - a.length);
  if (!candidates.length && !objectCandidates.length && !shareRecordRows) return clone(payload);
  const sharedFacts = {}, used = new Set(), objectLabels = new Map(), encodedObjects = new Set();
  const labels = candidates.map(({ text }, index) => { const id = 'f' + (index + 1); sharedFacts[id] = text; return { text, id }; });
  for (const [encoded] of objectCandidates) {
    const id = 'o' + (objectLabels.size + 1); objectLabels.set(encoded, id); sharedFacts[id] = JSON.parse(encoded);
  }
  const encodeString = text => {
    let parts = [text];
    for (const entry of labels) parts = parts.flatMap(part => {
      if (typeof part !== 'string' || !part.includes(entry.text)) return [part];
      const pieces = part.split(entry.text), result = [];
      pieces.forEach((piece, index) => { if (index) { result.push({ factRef: entry.id }); used.add(entry.id); } if (piece) result.push(piece); });
      return result;
    });
    if (parts.length === 1) return parts[0];
    return { textParts: parts };
  };
  const encode = value => {
    if (typeof value === 'string') return encodeString(value);
    if (shareRecordRows && value && typeof value === 'object' && Object.keys(value).length === 1 && Object.hasOwn(value, 'factRows'))
      return { factRows: { columns: [...value.factRows.columns], rows: value.factRows.rows.map(row => row.map(encode)) } };
    if (value && typeof value === 'object' && objectLabels.has(JSON.stringify(value))) {
      const id = objectLabels.get(JSON.stringify(value)); used.add(id);
      if (shareExactSegments && !encodedObjects.has(id)) {
        encodedObjects.add(id);
        sharedFacts[id] = Object.fromEntries(Object.entries(value).map(([key, item]) => [key, encode(item)]));
      }
      return { factRef: id };
    }
    return Array.isArray(value) ? value.map(encode) : value && typeof value === 'object'
      ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, encode(item)])) : value;
  };
  // Optional structural reuse changes only repeated record keys. Values, key
  // order, row order, unknown fields and nested source content remain exact.
  const encodeRows = value => {
    if (Array.isArray(value)) {
      const rows = value.map(encodeRows), columns = rows[0] && !Array.isArray(rows[0]) && typeof rows[0] === 'object' ? Object.keys(rows[0]) : [];
      if (rows.length >= 2 && columns.length && !(columns.length === 1 && ['factRef', 'textParts', 'factRows'].includes(columns[0]))
        && rows.every(row => row && !Array.isArray(row) && typeof row === 'object'
        && JSON.stringify(Object.keys(row)) === JSON.stringify(columns)
        // Object JSON omits undefined/function/symbol values; an array slot
        // would instead become null and add a false own-property on decode.
        && columns.every(key => JSON.stringify(row[key]) !== undefined))) {
        const shared = { factRows: { columns, rows: rows.map(row => columns.map(key => row[key])) } };
        if (JSON.stringify(shared).length < JSON.stringify(rows).length) return shared;
      }
      return rows;
    }
    return value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([key, child]) => [key, encodeRows(child)])) : value;
  };
  // Default row-first packing keeps its existing wire shape. An optional
  // sharing-first candidate retains exact whole-object aliases whose nested
  // rows would otherwise change their shape before the aliases are matched.
  const facts = encode(shareRecordRows && !recordRowsAfterSharing ? encodeRows(payload) : payload), packed = { packing: 'director-exact-strings-v1',
    facts: shareRecordRows ? encodeRows(facts) : facts,
    sharedFacts: Object.fromEntries(Object.entries(sharedFacts).filter(([id]) => used.has(id)).map(([id, value]) =>
      [id, shareRecordRows ? encodeRows(value) : value])) };
  return JSON.stringify(packed).length < JSON.stringify(payload).length ? packed : clone(payload);
}
export function unpackDirectorNarrativePlanFacts(value) {
  if (value?.packing !== 'director-exact-strings-v1' || !value.facts || !value.sharedFacts) return clone(value);
  const resolving = new Set();
  const decode = item => {
    if (Array.isArray(item)) return item.map(decode);
    if (item && typeof item === 'object') {
      if (Object.keys(item).length === 1 && typeof item.factRef === 'string') {
        if (!Object.hasOwn(value.sharedFacts, item.factRef)) throw new TypeError('Unknown complete shared narrative fact.');
        if (resolving.has(item.factRef)) throw new TypeError('Cyclic complete shared narrative fact.');
        resolving.add(item.factRef);
        const result = decode(value.sharedFacts[item.factRef]);
        resolving.delete(item.factRef);
        return result;
      }
      if (Object.keys(item).length === 1 && Array.isArray(item.textParts)) return item.textParts.map(decode).join('');
      if (Object.keys(item).length === 1 && Object.hasOwn(item, 'factRows')) {
        const table = item.factRows;
        if (!table || Object.keys(table).length !== 2 || !Array.isArray(table.columns) || !Array.isArray(table.rows)
          || !table.columns.length || table.columns.some(key => typeof key !== 'string')
          || new Set(table.columns).size !== table.columns.length
          || table.rows.some(row => !Array.isArray(row) || row.length !== table.columns.length))
          throw new TypeError('Use complete distinct factRows columns and every ordered row value.');
        return table.rows.map(row => Object.fromEntries(table.columns.map((key, index) => [key, decode(row[index])])));
      }
      return Object.fromEntries(Object.entries(item).map(([key, child]) => [key, decode(child)]));
    }
    return item;
  };
  return decode(value.facts);
}
const factInstruction = ' Decode facts recursively: {factRef:"ID"} is its complete sharedFacts value; concatenate textParts in order, retaining all whitespace. All original data remain present.';
const messagePair = (instruction, payload, correction) => [{ role: 'system', content: instruction },
  { role: 'user', content: JSON.stringify({ ...payload, ...(correction ? { correction } : {}) }) }];
function estimateTokens(text) {
  let ascii = 0, unicode = 0;
  for (const character of text) character.codePointAt(0) < 128 ? ascii++ : unicode += Math.max(2, Math.ceil(Buffer.byteLength(character) / 2));
  return Math.ceil(ascii / 3 + unicode);
}
// Repeated schema clauses describe the same output language. Native validation
// permits only root-local, one-hop definitions; never intern a clause containing
// an existing reference or a properties/definitions map as though it were a
// schema. Expansion must reproduce the complete original schema exactly.
export function packDirectorNarrativePlanSchema(schema) {
  const counts = new Map(), labels = new Map(), definitions = clone(schema.$defs || {});
  const children = (value, apply) => {
    const result = clone(value);
    for (const field of ['properties']) if (value[field]) result[field] = Object.fromEntries(Object.entries(value[field]).map(([key, child]) => [key, apply(child)]));
    for (const field of ['items', 'additionalProperties']) if (value[field] && typeof value[field] === 'object') result[field] = apply(value[field]);
    for (const field of ['oneOf', 'anyOf', 'allOf']) if (Array.isArray(value[field])) result[field] = value[field].map(apply);
    return result;
  };
  const hasReference = value => value && typeof value === 'object' && (Object.hasOwn(value, '$ref') || Object.values(value).some(hasReference));
  const visit = (value, root = false) => {
    if (!root && !hasReference(value)) {
      const encoded = JSON.stringify(value);
      if (encoded.length >= 64) counts.set(encoded, (counts.get(encoded) || 0) + 1);
    }
    children(value, child => { visit(child); return child; });
  };
  visit(schema, true);
  let next = 0;
  for (const [encoded, count] of [...counts].sort(([a], [b]) => b.length - a.length)) {
    if (count < 2 || (encoded.length - 30) * (count - 1) <= 50) continue;
    let name; do { name = 'n' + next++; } while (Object.hasOwn(definitions, name));
    labels.set(encoded, name);
  }
  const used = new Set();
  const encode = (value, root = false) => {
    const name = !root && labels.get(JSON.stringify(value));
    if (name) { used.add(name); definitions[name] = clone(value); return { $ref: '#/$defs/' + name }; }
    return children(value, encode);
  };
  const result = encode(schema, true);
  if (!used.size) return clone(schema);
  result.$defs = definitions;
  const decode = value => value.$ref && used.has(value.$ref.slice(8))
    ? clone(definitions[value.$ref.slice(8)]) : children(value, decode);
  const restored = decode(result);
  if (schema.$defs) restored.$defs = clone(schema.$defs); else delete restored.$defs;
  if (!isDeepStrictEqual(restored, schema)) throw new TypeError('Shared narrative output schema must restore every exact original clause.');
  return JSON.stringify(result).length < JSON.stringify(schema).length ? result : clone(schema);
}

function shareAdjacentNarrativeMessages(messages, packingOptions) {
  const result = [];
  for (let index = 0; index < messages.length; index++) {
    const current = messages[index];
    if (current.role !== 'user' || messages[index + 1]?.role !== 'user') { result.push(current); continue; }
    const payloads = [unpackDirectorNarrativePlanFacts(JSON.parse(current.content))];
    let last = index;
    while (messages[last + 1]?.role === 'user') payloads.push(unpackDirectorNarrativePlanFacts(JSON.parse(messages[++last].content)));
    // A repeated key or non-record payload cannot be coalesced without changing
    // message meaning. Leave that scope's complete original messages intact.
    if (payloads.some(payload => !payload || Array.isArray(payload) || typeof payload !== 'object')) {
      result.push(...messages.slice(index, last + 1)); index = last; continue;
    }
    const keys = payloads.flatMap(payload => Object.keys(payload));
    if (new Set(keys).size !== keys.length) {
      result.push(...messages.slice(index, last + 1)); index = last; continue;
    }
    const payload = Object.assign({}, ...payloads), packed = packDirectorNarrativePlanFacts(payload, packingOptions);
    if (!isDeepStrictEqual(unpackDirectorNarrativePlanFacts(packed), payload)) throw new TypeError('Shared narrative messages must restore every complete original input fact.');
    result.push({ ...current, content: JSON.stringify(packed) }); index = last;
  }
  return result;
}

const scopeFor = (schema, messages, { contextTokens = 8192, maxTokens = 1800, correction, literalFields = [], shareExactSegments = false, minimumStringLength = 64,
  nativeInputAdmission = false, nativeAdmissionScope = false } = {}) => {
  if (!Number.isSafeInteger(contextTokens) || contextTokens < 2048 || !Number.isSafeInteger(maxTokens) || maxTokens < 256 || maxTokens >= contextTokens)
    throw new TypeError('Choose valid narrative planning input/output budgets.');
  // Native output schemas also have a fixed character limit independent of
  // context admission. A full input can fit while repeated output clauses
  // exceed that limit; share only exact, one-hop schema clauses before either
  // budget is measured. Small request schemas retain their existing shape.
  if (JSON.stringify(schema).length > 16384) schema = packDirectorNarrativePlanSchema(schema);
  const cost = values => values.reduce((sum, message) => sum + estimateTokens(message.content) + 16, 0);
  let inputTokens = cost(messages);
  let schemaTokens = estimateTokens(JSON.stringify(schema));
  // Headroom covers chat framing and a short structural-output correction. A
  // larger actual correction is measured in full when that scope is rebuilt.
  let inputBudget = contextTokens - maxTokens - schemaTokens - 512;
  // Prefer plain complete JSON whenever it fits. Shared strings are only a
  // lossless overflow fallback, not the default model-reading representation.
  if (inputTokens > inputBudget) {
    messages = messages.map(message => {
      if (message.role !== 'user') return message;
      const payload = JSON.parse(message.content), literal = {};
      for (const key of literalFields) if (Object.hasOwn(payload, key)) { literal[key] = payload[key]; delete payload[key]; }
      const packed = packDirectorNarrativePlanFacts(payload, { shareExactSegments, minimumStringLength });
      if (!isDeepStrictEqual(unpackDirectorNarrativePlanFacts(packed), payload)) throw new TypeError('Shared narrative transport must restore every exact input fact.');
      return { ...message, content: JSON.stringify(packed.packing ? { ...packed, facts: { ...literal, ...packed.facts } } : { ...literal, ...packed }) };
    });
    if (messages.some(message => message.role === 'user' && JSON.parse(message.content).packing === 'director-exact-strings-v1'))
      messages = messages.map(message => message.role === 'system' ? { ...message, content: message.content + factInstruction } : message);
    inputTokens = cost(messages);
  }
  if (inputTokens > inputBudget && shareExactSegments) {
    schema = packDirectorNarrativePlanSchema(schema);
    schemaTokens = estimateTokens(JSON.stringify(schema));
    inputBudget = contextTokens - maxTokens - schemaTokens - 512;
    if (inputTokens > inputBudget) messages = shareAdjacentNarrativeMessages(messages, { shareExactSegments, minimumStringLength });
    inputTokens = cost(messages);
  }
  if (inputTokens > inputBudget) {
    let instruction = '';
    const shared = messages.map(message => {
      if (message.role !== 'user') return message;
      const data = unpackDirectorNarrativePlanFacts(JSON.parse(message.content));
      const rejected = data.completeContext?.automaticRepair?.rejectedCandidate;
      if (rejected?.scope !== 'previous-rejected-current-shot-realization' || rejected.semanticApproval !== false
        || rejected.pixelApproval !== false || !rejected.contract || typeof rejected.contract !== 'object') return message;
      const candidate = directorPlanSemanticExactFactTransport(data);
      if (!candidate) return message;
      instruction = candidate.instruction;
      return { ...message, content: JSON.stringify(candidate.payload) };
    }).map(message => message.role === 'system' && instruction ? { ...message, content: message.content + instruction } : message);
    // Count the complete decoder clause as well as the user packet. Never
    // replace the existing transport with a larger optional representation.
    const sharedTokens = cost(shared);
    if (instruction && sharedTokens < inputTokens) { messages = shared; inputTokens = sharedTokens; }
  }
  // Only a live engine capability may delegate this estimate to its strict
  // apply-template/tokenize admission. The creative scope supplies the second
  // opt-in; other callers retain their existing conservative rejection.
  const nativeAdmission = nativeInputAdmission === true && nativeAdmissionScope === true;
  const estimatedOverflow = inputTokens > inputBudget;
  if (estimatedOverflow && !nativeAdmission) throw Object.assign(new Error(`The complete narrative, authorities and preceding planned shots do not fit the ${contextTokens}-token model. Nothing was truncated.`),
    { statusCode: 413, code: 'director_narrative_plan_context_too_large', inputTokens, inputBudget, schemaTokens, maxTokens });
  return { schema, messages, contextTokens, maxTokens, inputTokens, inputBudget, schemaTokens,
    ...(nativeAdmission ? { admissionMode: 'native-template-tokenize', estimatedOverflow } : {}), ...(correction ? { correction } : {}) };
};

export function directorNarrativeStoryboardSchema(allocation, story, { noSpeech = false, language } = {}) {
  const original = { ...story }; delete original.productionScript;
  const contracts = directorNarrativePlanningRanges(story.script, allocation).map(range =>
    directorNarrativeSourceContract({ story: original, language }, range, { noSpeech, compilerAllowed: false }));
  const descriptionLimit = 1200;
  const dialogueLimit = Math.max(800, ...contracts.flatMap(contract => contract.utterances.map(line => line.text.length)));
  const deliveryLimit = Math.max(400, ...contracts.flatMap(contract => contract.utterances.map(line => line.delivery.length)));
  const event = record({ id: { type: 'string', enum: allocation.shots.map(slot => slot.beatId) }, title: string(180),
    description: string(descriptionLimit), cause: string(180), result: string(220),
    characterIds: ids(story.characters.map(item => item.id)), locationId: { type: 'string', enum: story.locations.map(item => item.id) },
    dialogue: { type: 'array', maxItems: noSpeech ? 0 : Math.max(12, ...contracts.map(contract => contract.utterances.length)),
      description: 'Spoken lines in their actual order during this event. Preserve exact intended-language words, including intentional repeated lines.',
      items: record({ characterId: { type: 'string', enum: ['', ...story.characters.map(actor => actor.id)] },
        text: string(dialogueLimit), delivery: optionalString(deliveryLimit) }) } });
  return record({ events: { type: 'array', minItems: allocation.shots.length, maxItems: allocation.shots.length, items: event } });
}
export function directorNarrativeStoryboardMessages(project, allocation, correction) {
  const story = storyOf(project), sourceRanges = directorNarrativePlanningRanges(story.script, allocation);
  const editorialAllocation = { ...clone(allocation), screenplayOffsetUnit: 'utf16-code-unit', shots: allocation.shots.map((slot, index) => ({ ...clone(slot),
    screenplayRange: clone(sourceRanges[index]), ...(index === allocation.shots.length - 1 ? { finalOutcome: story.endingPrompt } : {}) })) };
  return messagePair("Develop the complete story into an expanded production plan across ALL timed slots. confirmedNarrative.script is the whole-film story, not a sentence-to-shot allocation. Invent concrete compatible shot actions, reactions, visual progression and connecting transitions that realize its beginning, development and ending within the allocated seconds. Each event starts from the preceding reached result and advances the same story. Preserve original plot facts, human authority/comments, known identities and exact supplied spoken words. Added production details are legitimate directing choices, not observations from reference images. Use every app event ID once in order. description is complete visible English production action used verbatim downstream; cause is its incoming situation and result the actual reached outcome. Assign known participants and the actual enclosing place. dialogue contains spoken lines in their chronological event order with exact intended-language wording and known speaker (empty ID for narration). Newly created speech uses spokenLanguage when audio is enabled; speech is optional. Preserve every original explicit spoken line once per original occurrence across the plan. Finish the last event at the story ending. humanEventDirections preserves exact manual changes. The app retains the original story and stores the expanded production plan separately; independent continuity review decides approval.",
    { authority: fullAuthority(project), ...storyboardNarrativeContext(story), allocation: editorialAllocation }, correction);
}
export function directorNarrativeStoryboardScope(project, allocation, options = {}) {
  return scopeFor(directorNarrativeStoryboardSchema(allocation, storyOf(project), { noSpeech: directorNoSpeech(project), language: project.language }), directorNarrativeStoryboardMessages(project, allocation, options.correction), options);
}
export function directorNarrativeEventSchema(project, allocation, index, options = {}) {
  const slot = slotAt(allocation, index);
  const story = storyOf(project);
  const schema = directorNarrativeStoryboardSchema(allocation, story, { noSpeech: directorNoSpeech(project), language: project.language });
  schema.properties.events.minItems = 1; schema.properties.events.maxItems = 1;
  schema.properties.events.items.properties.id = { type: 'string', const: slot.beatId, enum: [slot.beatId] };
  const entry = options.progressionMap?.entries?.find(entry => entry.eventId === slot.beatId);
  if (entry) {
    // The whole-film planner owns dialogue creation and occurrence allocation.
    // This writer directs delivery; the app restores immutable words/speakers.
    const item = schema.properties.events.items;
    delete item.properties.dialogue;
    item.properties.dialogueDelivery = record(Object.fromEntries(entry.dialogue.map((_, index) => [String(index), { type: 'string', maxLength: 400 }])));
    item.required = Object.keys(item.properties);
  }
  return schema;
}
function narrativeEventAuthoredContext(project, story, narrative, allocation, index, { eventIds, scope = 'current-slot-and-unassigned-records' } = {}) {
  const reasons = [];
  if (story.pipeline !== 'narrative-first-v1') reasons.push('unclassified-story');
  if (project.script?.trim()) reasons.push('human-script');
  if (story.manualStoryEdit) reasons.push('human-story-or-material-edit');
  if (narrative.humanEventDirections) reasons.push('human-event-directions');
  if (narrative.priorEventAllocation) reasons.push('unclassified-prior-allocation');
  const plan = project.plan;
  const automaticPlan = plan?.review?.scope === 'preproduction-contract' && plan.review.status === 'passed'
    && plan.review.semanticApproval === false && plan.review.planFingerprint === directorPlanFingerprint(plan);
  const authoredShots = (plan?.shots || []).filter(shot => !(automaticPlan
    && shot.promptProvenance?.source === 'structured-ai' && directorStructuredPromptCurrent(shot)));
  if (authoredShots.length) reasons.push('human-or-unverified-shot-directions');
  if (!reasons.length) return undefined;
  // Unknown records stay literal, but only their own assigned task owns them.
  // A stale plan receipt must not promote every prior shot into this event's
  // directing instructions. Unassigned or ambiguously assigned records remain
  // direct authority rather than being silently discarded.
  const currentSlot = eventIds ? undefined : slotAt(allocation, index);
  const assignment = shot => {
    const matches = (allocation?.shots || []).filter(slot => slot.id === shot.id || slot.beatId === shot.beatId);
    return matches.length === 1 ? matches[0] : undefined;
  };
  const selected = slot => eventIds ? eventIds.includes(slot.beatId) : slot.id === currentSlot.id;
  const retainedShots = authoredShots.filter(shot => !assignment(shot) || selected(assignment(shot)));
  const fullStory = story.pipeline !== 'narrative-first-v1' || story.manualStoryEdit || narrative.priorEventAllocation;
  return { reasons, fullStory,
    ...(authoredShots.length ? { authoredPlanDirections: { ...clone(plan), shots: clone(retainedShots) },
      authoredPlanProjection: {
        sourceFingerprint: directorPlanFingerprint(plan), scope,
        originalShotIds: plan.shots.map(shot => shot.id),
        retainedShotIds: retainedShots.map(shot => shot.id),
        unassignedShotIds: retainedShots.filter(shot => !assignment(shot)).map(shot => shot.id),
        otherSlotShotIds: authoredShots.filter(shot => assignment(shot) && !selected(assignment(shot))).map(shot => shot.id),
        otherSlotCoverage: 'saved-source-and-own-event-task',
        savedSourceChanged: false, globalAuthoredShotCoverage: false,
      } } : {}) };
}
// Source confirmation and interaction-object registration share the same
// saved-direction classification. Only editable domain fields cross this
// boundary; plan/shot approval records never become a second human source.
export function directorNarrativeHumanAuthority(project, allocation, { eventIds, scope } = {}) {
  const story = storyOf(project), narrative = storyboardNarrativeContext(story);
  const authored = narrativeEventAuthoredContext(project, story, narrative, allocation, undefined,
    { eventIds: eventIds || (allocation?.shots || []).map(slot => slot.beatId), ...(scope ? { scope } : {}) });
  const fields = (value, keys) => Object.fromEntries(keys.filter(key => value?.[key] !== undefined).map(key => [key, clone(value[key])]));
  let authoredStory, authoredContext;
  if (authored) {
    authoredContext = clone(authored);
    if (authored.fullStory) {
      authoredStory = clone(storyContent(story));
      // Changed/deleted events stay literal in humanEventDirections. Known
      // unchanged generated rows are app allocation, not human instructions.
      if (story.pipeline === 'narrative-first-v1' && Array.isArray(story.storyboard?.generatedEvents)) delete authoredStory.beats;
    }
    if (authored.authoredPlanDirections) {
      const plan = authored.authoredPlanDirections;
      authoredContext.authoredPlanDirections = { ...fields(plan, ['title', 'synopsis', 'bible', 'script', 'endingPrompt', 'storyId']),
        shots: plan.shots.map(shot => ({ ...fields(shot, ['id', 'scene', 'title', 'description', 'prompt', 'beatId', 'duration', 'connection',
          'sourceId', 'lastSourceId', 'referenceIds', 'generatedReferenceIds', 'startState', 'action', 'endState', 'locationId',
          'characterIds', 'dialogue', 'sound', 'camera', 'timeline']),
          ...(shot.continuity ? { continuity: fields(shot.continuity, ['groupId', 'start', 'end', 'cameraSide', 'transitionReason']) } : {}) })) };
    }
  }
  return { ...fullAuthority(project),
    ...(narrative.humanEventDirections ? { humanEventDirections: clone(narrative.humanEventDirections) } : {}),
    ...(authoredContext ? { authoredContext, ...(authoredStory ? { authoredStory } : {}) } : {}) };
}
// This projection is deliberately separate from a rejected shot or its critic.
// It asks whether the authored event can be realized before allowing that critic
// to change the upstream production source. Human directions remain complete.
export function directorNarrativeSourceConfirmationInput(project, allocation, index, { authorityProject = project } = {}) {
  const story = storyOf(project), slot = slotAt(allocation, index);
  // A new generatedEvents draft must not erase an earlier direct event edit or
  // reclassify failed generation as human direction. The service supplies its
  // operation-start source here; currentEvent remains the actual new proposal.
  const eventFields = ['id', 'title', 'description', 'cause', 'result', 'characterIds', 'locationId', 'dialogue'];
  const event = position => {
    if (position < 0) return null;
    const beat = story.beats.find(item => item.id === allocation.shots[position].beatId);
    if (!beat || eventFields.some(key => beat[key] === undefined)) throw new TypeError('Use complete current and preceding production events.');
    return Object.fromEntries(eventFields.map(key => [key, clone(beat[key])]));
  };
  return { originalStory: Object.fromEntries(['title', 'synopsis', 'bible', 'script', 'endingPrompt', 'characters', 'locations']
    .map(key => [key, clone(story[key])])), currentEvent: event(index), previousEvent: event(index - 1),
    humanAuthority: directorNarrativeHumanAuthority(authorityProject, allocation, { eventIds: [slot.beatId] }),
    currentSlot: { ...clone(slot), eventId: slot.beatId } };
}
function assignedNarrativeEventMessages(project, story, allocation, index, previousEvents, entry, progressionMap, correction) {
  const slot = slotAt(allocation, index), previous = previousEvents.at(-1), next = progressionMap.entries[index + 1];
  const coverage = {
    version: 1, scope: 'assigned-production-event', currentEventId: slot.beatId,
    sourceFingerprint: directorStoryFingerprint(story), progressionFingerprint: hash(progressionMap),
    currentEvent: 'complete-assigned-entry', humanAuthority: 'complete-direct-input',
    materialIdentities: 'complete-registered-definitions', previousContext: 'complete-immediate-production-event', nextContext: 'assigned-next-incoming',
    previousEventAuthority: 'unapproved-planning-context',
    excludedAutomaticContext: ['whole-story-prose', 'whole-progression-map', 'whole-story-progression-range', 'non-immediate-event-history', 'prepared-physical-staging'],
    wholeSourceReviewOwners: ['film-progression-review', 'global-plan-semantic-review'], semanticApproval: false, pixelApproval: false,
  };
  return messagePair('Direct ONE detailed production event from the complete currentProductionEntry, within currentSlot.duration. '
    + 'Its incoming situation, development and reached result are this writing task. Invent concrete compatible filming actions, reactions and transitions that realize that development. '
    + 'Translate abstract developments into specific observable pictures or audible performances in description, preserving their meaning and established facts. Describe what changes on screen and how the viewer recognizes the reached result; repeating a theme or asking the renderer to show that theme is not directing its realization. These compatible details are proposed staging, not new story facts. '
    + 'previousProductionEvent is the complete immediately preceding written production event, including its action, speech and reached result. Use that record as past planning context to preserve its persistent consequences, including facts present only in its description or dialogue. Its actions have already been allocated to that previous event; this is not an instruction to perform or replay them now. This record is an unapproved planning proposal, not an observed generated take or established physical START. '
    + 'nextIncoming is the connection the following allocated event will start from, not an additional action or arrival to perform now. '
    + 'materialIdentities is an inventory of stable registered appearances and places, not a list of current performers. Choose actual participants and the enclosing place for the assigned development. '
    + 'authority preserves complete human ideas, scripts, style, comments and reference directions; retain their exact facts and requested identities. New compatible production details are directing choices, not reference observations. '
    + 'The whole-film progression owns spoken words, speakers and occurrences. currentProductionEntry.dialogue is this event\'s complete exact speech; the app restores it unchanged. Return only dialogueDelivery keyed by each assigned line\'s index. '
    + 'description is complete fluent English action to film during this event, cause its actual incoming situation and result its actual reached situation. '
    + 'A finalSlot realizes the assigned ending; write its reached result as this film\'s completed ending. Write title in authority.language and cause/result/delivery in English. '
    + 'eventTaskProjection states this packet\'s exact scope. Whole-story distribution and coverage belong to the separate film-progression and global-plan reviewers. '
    + 'Return exactly one complete event using the app-owned ID. This is a fallible production proposal, never semantic or pixel approval.',
  { eventTaskProjection: coverage, authority: fullAuthority(project),
    materialIdentities: { characters: clone(story.characters), locations: clone(story.locations) },
    currentSlot: clone(slot), finalSlot: index === allocation.shots.length - 1,
    ...(previous ? { previousProductionEvent: Object.fromEntries(['id', 'title', 'description', 'cause', 'result',
      'characterIds', 'locationId', 'dialogue'].map(key => [key, clone(previous[key])])) } : {}),
    ...(next ? { nextIncoming: { eventId: next.eventId, incoming: clone(next.incoming), locationId: next.locationId } } : {}),
    currentProductionEntry: clone(entry) }, correction);
}
export function directorNarrativeEventMessages(project, allocation, index, previousEvents = [], correction, options = {}) {
  const story = storyOf(project), slot = slotAt(allocation, index);
  if (!Array.isArray(previousEvents) || previousEvents.length !== index
    || previousEvents.some((event, position) => event?.id !== allocation.shots[position].beatId)) {
    throw new TypeError('Supply every preceding allocated event in its exact app-owned order.');
  }
  const currentScreenplayRange = directorNarrativePlanningRanges(story.script, allocation)[index];
  const original = { ...story }; delete original.productionScript;
  const currentSourceContract = directorNarrativeSourceContract({ ...project, story: original }, currentScreenplayRange,
    { noSpeech: directorNoSpeech(project), compilerAllowed: false });
  const progressionMap = options.progressionMap;
  const currentProductionEntry = progressionMap?.entries?.find(entry => entry.eventId === slot.beatId);
  if (progressionMap && (!progressionMap.complete || !currentProductionEntry
    || currentProductionEntry.shotId !== slot.id || currentProductionEntry.duration !== slot.duration)) {
    throw new TypeError('Supply the complete current film progression proposal with this exact allocated slot.');
  }
  const narrative = storyboardNarrativeContext(story);
  const authoredContext = currentProductionEntry && narrativeEventAuthoredContext(project, story, narrative, allocation, index);
  if (currentProductionEntry && !authoredContext) return assignedNarrativeEventMessages(project, story, allocation, index,
    previousEvents, currentProductionEntry, progressionMap, correction);
  const assignedSource = currentProductionEntry ? { source: 'film-progression-assigned-speech',
    utterances: clone(currentProductionEntry.dialogue), sourceSpeechAssignments: clone(currentProductionEntry.speechAssignments) }
    : currentSourceContract;
  const messages = messagePair("Create ONE detailed production event for currentSlot within the complete film story. confirmedNarrative.script is the whole-film story, not literal shot wording or a sentence allocation. "
    + (currentProductionEntry
      ? "filmProgression supplies the whole film's causal progression. Realize ONLY currentProductionEntry in this slot: its incoming situation, new development and reached result. Its assigned exact dialogue belongs to this event. Elaborate filmable actions, reactions and transitions for that development within its allocated seconds; the other entries supply earlier/later context. The detailed event must leave the next entry able to start from this reached result. "
      : "Use currentScreenplayRange progression fractions to pace its beginning, development and ending, not to copy prose. Invent the visible actions, reactions, physical transitions, camera intent and result needed to realize this part of the story within currentSlot.duration seconds. ")
    + "previousEvents is the actual completed production plan: begin from its last result, preserve persistent consequences and move the story forward. New compatible details are valid production choices, never claimed reference observations. Preserve every human idea, script, style, comment and humanEventDirections; retain exact supplied spoken words and registered identities. "
    + "Translate abstract developments into specific observable pictures or audible performances in description. Preserve their meaning and established facts, while directing what changes and how the viewer recognizes the reached result. A theme label alone is not its realization; compatible detail is proposed staging, not a new story fact. "
    + "authoredPlanDirections, when present, preserves complete plan fields and complete current-slot or unassigned saved shot records. Apply those exact directing instructions to their assigned task. authoredPlanProjection identifies other saved records routed to their own event tasks; it does not claim their review or modify the saved source. "
    + (currentProductionEntry ? "The whole progression owns every spoken line and its occurrence. currentProductionEntry.dialogue contains this event's complete exact speech: the app restores its words and speakers in order. Return only dialogueDelivery, keyed by the assigned line's index, to direct how each is performed. "
      : "Use currentSourceContract.utterances as exact dialogue inventory, allocating each original occurrence once across the complete plan rather than repeating all lines in each event. ")
    + (currentProductionEntry ? "Develop visible filming actions and the delivery of assigned speech; speech creation and assignment belong to the whole-film progression stage. "
      : "Newly invented dialogue is optional and uses authority.spokenLanguage; visual/camera prose is not narration. ")
    + "Choose the actual known participants and enclosing location. description is complete fluent English filming action, cause its incoming situation, result its reached state; these will become the separate production screenplay. For finalSlot reach endingContext as this story completed ending, not another event afterward. Write title in authority.language, cause/result/delivery in English. Return exactly one complete event with the app-owned ID and all requested production fields. This is a production proposal requiring independent whole-plan semantic and continuity review.",
    { authority: fullAuthority(project), ...narrative,
      ...(authoredContext?.fullStory ? { confirmedNarrative: clone(story) } : {}), allocation: clone(allocation),
      ...(authoredContext ? { eventTaskProjection: { version: 1, scope: 'complete-authored-production-context',
        reasons: clone(authoredContext.reasons), sourceFingerprint: directorStoryFingerprint(story),
        progressionFingerprint: hash(progressionMap), humanAuthority: 'complete-direct-input',
        authoredStory: authoredContext.fullStory ? 'complete-record' : 'complete-narrative-and-material-definitions',
        authoredPlan: authoredContext.authoredPlanDirections ? 'complete-plan-fields-and-current-or-unassigned-records' : 'not-present',
        semanticApproval: false, pixelApproval: false }, reasons: clone(authoredContext.reasons),
        ...(authoredContext.authoredPlanDirections ? { authoredPlanDirections: authoredContext.authoredPlanDirections,
          authoredPlanProjection: authoredContext.authoredPlanProjection } : {}) } : {}),
      previousEvents: clone(previousEvents), currentSlot: clone(slot), finalSlot: index === allocation.shots.length - 1,
      ...(index === allocation.shots.length - 1 ? { endingContext: story.endingPrompt } : {}),
      ...(correction ? { correction } : {}), currentSourceContract: clone(assignedSource), currentScreenplayRange: clone(currentScreenplayRange),
      ...(currentProductionEntry ? { filmProgression: clone(progressionMap), currentProductionEntry: clone(currentProductionEntry) } : {}) });
  messages.push({ role: 'user', content: JSON.stringify({ writingScope: currentProductionEntry
    ? 'Realize the CURRENT assigned progression entry as one detailed timed production event'
    : 'Create CURRENT timed production event from whole story and preceding events',
    currentSlot: clone(slot), finalSlot: index === allocation.shots.length - 1,
    currentSourceContract: clone(assignedSource), currentScreenplayRange: clone(currentScreenplayRange),
    ...(currentProductionEntry ? { currentProductionEntry: clone(currentProductionEntry) } : {}) }) });
  return messages;
}
export function directorNarrativeEventScope(project, allocation, index, previousEvents = [], options = {}) {
  return scopeFor(directorNarrativeEventSchema(project, allocation, index, options),
    directorNarrativeEventMessages(project, allocation, index, previousEvents, options.correction, options), { maxTokens: 1800, ...options });
}
function normalizeNarrativeEventFields(event, { descriptionLimit = 450, dialogueLimit = 800, deliveryLimit = 400 } = {}) {
  return { ...clone(event), title: directorText(event.title, 180, 'production event title', true, true).trim(),
    description: directorText(event.description, descriptionLimit, 'production event action', true, true).trim(),
    cause: directorText(event.cause, 180, 'production event cause', true, true).trim(),
    result: directorText(event.result, 220, 'production event result', true, true).trim(),
    dialogue: event.dialogue.map(line => ({ characterId: line.characterId,
      text: directorText(line.text, dialogueLimit, 'event dialogue', true, true), delivery: directorText(line.delivery, deliveryLimit, 'event dialogue delivery', false, true) })) };
}
function validateProductionOriginalDialogue(project, beats) {
  const story = { ...storyOf(project) }; delete story.productionScript;
  const sources = [{ text: story.script, story }, ...(project.script?.trim() && project.script !== story.script
    ? [{ text: project.script, story: { ...story, script: project.script } }] : [])];
  const dialogue = beats.flatMap(beat => beat.dialogue);
  for (const source of sources) {
    const range = { mode: 'whole-story-progression', startOffset: 0, endOffset: source.text.length, sourceText: source.text };
    const contract = directorNarrativeSourceContract({ ...project, story: source.story }, range, { compilerAllowed: false });
    // Only explicit speaker blocks prove exact spoken words. Quoted nicknames,
    // visible lettering and prose quotations need the semantic review instead.
    let next = 0;
    for (const line of contract.utterances.filter(line => line.characterId !== null)) {
      const index = dialogue.findIndex((spoken, index) => index >= next
        && spoken.text === line.text && spoken.characterId === line.characterId);
      if (index < 0) throw invalid('Preserve every original explicit spoken line exactly with its speaker and chronological occurrence in the expanded production plan.');
      next = index + 1;
    }
  }
}
export function normalizeDirectorNarrativeEvent(value, project, allocation, index, options = {}) {
  validateLocalAiOutput(value, directorNarrativeEventSchema(project, allocation, index, options));
  const event = clone(value.events[0]);
  const entry = options.progressionMap?.entries?.find(entry => entry.eventId === slotAt(allocation, index).beatId);
  if (entry) {
    event.dialogue = entry.dialogue.map((line, index) => ({ ...clone(line), delivery: event.dialogueDelivery[String(index)] }));
    delete event.dialogueDelivery;
  }
  return normalizeNarrativeEventFields(event, { descriptionLimit: 1200,
    dialogueLimit: Math.max(800, ...event.dialogue.map(line => line.text.length)),
    deliveryLimit: Math.max(400, ...event.dialogue.map(line => line.delivery.length)) });
}
export function normalizeDirectorNarrativeStoryboard(value, project, allocation) {
  const story = storyOf(project), schema = directorNarrativeStoryboardSchema(allocation, story, { noSpeech: directorNoSpeech(project), language: project.language });
  validateLocalAiOutput(value, schema);
  const eventProperties = schema.properties.events.items.properties;
  const beats = value.events.map((event, index) => {
    const slot = allocation.shots[index];
    if (event.id !== slot.beatId) throw invalid('Return every app-owned production event in its exact allocated order.');
    return { ...normalizeNarrativeEventFields(event, { descriptionLimit: eventProperties.description.maxLength,
      dialogueLimit: eventProperties.dialogue.items.properties.text.maxLength, deliveryLimit: eventProperties.dialogue.items.properties.delivery.maxLength }),
      weight: 1, groupId: worldId(event.locationId), referenceIds: [...new Set([...story.characters.filter(actor => event.characterIds.includes(actor.id)),
        ...story.locations.filter(place => place.id === event.locationId)].flatMap(entity => entity.referenceIds || []))] };
  });
  validateProductionOriginalDialogue(project, beats);
  const production = directorBuildProductionSource(project, allocation, beats);
  const result = { ...clone(story), beats, productionScript: production.productionScript, worldPrepared: false,
    storyboard: { version: 1, scope: 'production-event-allocation', semanticApproval: false, allocationFingerprint: hash(allocation),
      productionSource: production.productionSource, sourceRanges: production.sourceRanges, generatedEvents: clone(beats) } };
  delete result.directionReview;
  result.fingerprint = directorStoryFingerprint(result);
  return result;
}

export function directorNarrativeWorldTasks(story) {
  const used = new Set((story.beats || []).map(beat => beat.locationId));
  return story.locations.filter(place => used.has(place.id)).map(place => ({ id: worldId(place.id), locationId: place.id }));
}
// Source ownership and range labels are server metadata. The writer supplies
// the actual opening ledger and its literal source evidence, not a second
// classification of the same physical interpretation. This does not decide
// whether the source describes an entrance or a stationary reveal: the
// complete-source semantic review still checks that interpretation.
export function directorNarrativeInitialActorTiming(row, cue, openingRange, locationId) {
  const present = physicalPresence(row.presence);
  if (!present && (row.presence !== 'not-yet-entered' || Object.keys(initialActorCaps).some(field => row[field] !== '')))
    throw invalid('An absent opening participant has presence not-yet-entered and empty physical fields until its source action.');
  if (cue.locationId !== locationId) {
    if (present) throw invalid('An already-present opening participant needs literal physical source evidence belonging to this prepared set.');
    return 'other-set';
  }
  const insideOpening = cue.startOffset >= openingRange.startOffset && cue.endOffset <= openingRange.endOffset;
  const afterOpening = cue.startOffset >= openingRange.endOffset;
  if (!insideOpening && !afterOpening) throw invalid('Use an exact physical source cue within this set opening passage or its later allocated passages.');
  if (!present) return 'later-event';
  if (insideOpening) return 'opening';
  if (row.travel !== 'stationary') throw invalid('An already-present participant described by a later source cue needs its stationary physical opening, before that cue performs or reveals it.');
  return 'pre-existing-static';
}
function initialActorChoiceSchema(sourceCues, openingRange, locationId) {
  const inOpening = cue => cue.locationId === locationId && cue.startOffset >= openingRange.startOffset
    && cue.endOffset <= openingRange.endOffset;
  const laterInSet = cue => cue.locationId === locationId && cue.startOffset >= openingRange.endOffset;
  const openingCueIds = sourceCues.filter(inOpening).map(cue => cue.id);
  const laterCueIds = sourceCues.filter(laterInSet).map(cue => cue.id);
  const absentCueIds = sourceCues.filter(cue => cue.locationId !== locationId || inOpening(cue) || laterInSet(cue)).map(cue => cue.id);
  const physical = Object.fromEntries(Object.entries(initialActorCaps).map(([key, maximum]) =>
    [key, { ...initialActorText(maximum), minLength: 1 }]));
  const present = cueIds => record({ presence: { type: 'string', enum: ['in-scene', 'offscreen'] },
    ...physical, sourceCueId: { type: 'string', enum: cueIds } });
  const branches = [];
  if (openingCueIds.length) branches.push(present(openingCueIds));
  if (laterCueIds.length) {
    const stationary = present(laterCueIds);
    stationary.properties.travel = { type: 'string', enum: ['stationary'] };
    branches.push(stationary);
  }
  branches.push(record({ presence: { type: 'string', enum: ['not-yet-entered'] },
    ...Object.fromEntries(Object.keys(initialActorCaps).map(key => [key, { type: 'string', enum: [''] }])),
    sourceCueId: { type: 'string', enum: absentCueIds } }));
  // Complete union members give the native grammar the same source-owned
  // choices as receipt validation. One shared definition avoids repeating
  // every cue and physical field for each actor in the cast inventory.
  return { oneOf: branches };
}
function initialCastInput(project, task) {
  const story = storyOf(project);
  return { actors: story.characters.map(actor => Object.fromEntries(['id', 'name', 'appearance'].filter(key => actor[key] !== undefined).map(key => [key, clone(actor[key])]))),
    sourceCues: directorNarrativeWorldSourceCues(story), openingRange: initialSetSource(story, task).range,
    locationId: task.locationId, humanAuthority: fullAuthority(project) };
}
export function directorNarrativeInitialCastScope(project, task, options = {}) {
  const input = initialCastInput(project, task);
  return scopeFor(directorInitialCastSchema(input), directorInitialCastMessages(input, options),
    { maxTokens: Math.min(1800, Math.max(512, 256 + input.actors.length * 180)), ...options,
      literalFields: ['sourceCues', 'openingRange', 'humanAuthority'] });
}
export function normalizeDirectorNarrativeInitialCast(value, project, task) {
  return normalizeDirectorInitialCast(value, initialCastInput(project, task));
}
export function directorNarrativeInitialCastReviewScope(project, task, proposal, options = {}) {
  const input = initialCastInput(project, task);
  return scopeFor(directorInitialCastAuditSchema(input, proposal), directorInitialCastAuditMessages(input, proposal, options),
    { maxTokens: Math.min(2600, Math.max(768, 384 + input.actors.length * 450)), ...options,
      literalFields: ['sourceCues', 'openingRange', 'humanAuthority', 'proposal'] });
}
export function normalizeDirectorNarrativeInitialCastReview(value, project, task, proposal) {
  return normalizeDirectorInitialCastAudit(value, initialCastInput(project, task), proposal);
}
export function directorNarrativeInitialCastReviewCurrent(project, task, proposal, receipt) {
  return directorInitialCastAuditCurrent(initialCastInput(project, task), proposal, receipt);
}
function boundInitialCast(story, task, initialCast) {
  if (!initialCast) return undefined;
  const input = { actors: story.characters.map(actor => Object.fromEntries(['id', 'name', 'appearance'].filter(key => actor[key] !== undefined).map(key => [key, clone(actor[key])]))),
    sourceCues: directorNarrativeWorldSourceCues(story), openingRange: initialSetSource(story, task).range, locationId: task.locationId };
  const raw = { actors: Object.fromEntries(Object.entries(initialCast.actors || {}).map(([id, row]) => [id,
    Object.fromEntries(['mode', 'sourceCueId', 'evidence'].map(key => [key, row[key]]))])) };
  const current = normalizeDirectorInitialCast(raw, input);
  if (!isDeepStrictEqual(current, initialCast)) throw new TypeError('Bind the initial cast interpretation to this exact current source and physical set.');
  return current;
}
function boundInitialActorSchema(interpretation) {
  const present = ['opening-present', 'pre-existing-static'].includes(interpretation.mode);
  const physical = Object.fromEntries(Object.entries(initialActorCaps).map(([key, maximum]) => [key,
    !present ? { type: 'string', enum: [''] } : key === 'travel' && interpretation.mode === 'pre-existing-static'
      ? { type: 'string', enum: ['stationary'] } : { ...initialActorText(maximum), minLength: 1 }]));
  return record({ presence: { type: 'string', enum: present ? ['in-scene', 'offscreen'] : ['not-yet-entered'] },
    ...physical, sourceCueId: { type: 'string', enum: [interpretation.sourceCueId] } });
}
function narrativeRegisteredProps(worlds) {
  const props = new Map();
  for (const prop of worlds.flatMap(world => world.props || [])) {
    const prior = props.get(prop.id);
    if (prior && (!isDeepStrictEqual(prior.description, prop.description) || !isDeepStrictEqual(prior.initialState, prop.initialState)))
      throw invalid('The prepared object registry must retain one exact identity and film-start state per ID.');
    if (!prior) props.set(prop.id, clone(prop));
  }
  return [...props.values()];
}
function narrativeWorldPropSchema(story, task, worlds) {
  const known = narrativeRegisteredProps(worlds);
  const knownIds = new Set(known.map(prop => prop.id)), unusedIds = [];
  for (let index = 1; unusedIds.length < 8; index++) {
    const id = task.id + '_prop_' + String(index).padStart(3, '0');
    if (!knownIds.has(id)) unusedIds.push(id);
  }
  const newProp = record({ id: known.length
    ? { type: 'string', enum: unusedIds,
      description: 'App-assigned unused identity for a genuinely new physical interaction object. Reuse a registered object through its literal branch.' }
    : { ...string(80), pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$' },
    description: { ...string(180), description: 'One actual physical causal object and its appearance/support. Environmental light, weather, sounds, smells and atmosphere remain source/set/sound, not a held or positioned object.' },
    initialState: record({ exists: { type: 'boolean',
      description: 'Physical existence before the FIRST film action, independent of visibility or discovery. Concealed/offscreen objects can be true; false describes an object not yet physically created.' },
      location: { ...string(100), description: 'Physical place before the FIRST film action, including concealment or a not-yet-created state.' },
      ownerId: { type: 'string', enum: ['', ...story.characters.map(actor => actor.id)],
        description: 'Actor physically holding, carrying or wearing this object before the FIRST film action; empty for an unheld object. Proximity, support and legal ownership do not establish a holder.' },
      visibility: { type: 'string', enum: ['visible', 'hidden', 'offscreen'],
        description: 'Visibility at film start, independent of existence. An existing object can be hidden or offscreen.' } }) });
  if (!known.length) return newProp;
  const literal = value => ({ type: typeof value, enum: [clone(value)] });
  return { oneOf: [...known.map(prop => record({ id: literal(prop.id), description: literal(prop.description),
    initialState: record(Object.fromEntries(Object.entries(prop.initialState).map(([key, value]) => [key, literal(value)]))) })), newProp],
    description: 'Existing objects retain their exact registered identity and global film-start state. Current location/holder changes belong to the later timed openingProps and propChanges, not a rewritten registry.' };
}
function boundNarrativePropRegistry(registry, task, worlds) {
  if (!registry) return undefined;
  if (registry.locationId !== task.locationId || !Array.isArray(registry.props) || !Array.isArray(registry.evidence) || !Array.isArray(registry.roles))
    throw new TypeError('Use the source-resolved object inventory and film-start states for this exact physical set.');
  const known = narrativeRegisteredProps(worlds);
  for (const prop of registry.props) {
    const prior = known.find(item => item.id === prop.id);
    if (prior && (!isDeepStrictEqual(prior.description, prop.description) || !isDeepStrictEqual(prior.initialState, prop.initialState)))
      throw invalid('A reused object keeps its registered identity and global film-start state.');
    if (!registry.evidence.some(item => item.propId === prop.id) || !registry.roles.some(item => item.propId === prop.id))
      throw invalid('Every interaction object retains its literal source evidence and physical role.');
  }
  return registry;
}
export function directorNarrativeWorldSchema(story, task, { initialCast, worlds = [], causalRegistry } = {}) {
  if (!story.locations.some(place => place.id === task.locationId) || task.id !== worldId(task.locationId)) throw new TypeError('Choose the app-owned used physical set.');
  const landmarkIds = directorNarrativeWorldLandmarks(story, task).map(landmark => landmark.id);
  const sourceCues = directorNarrativeWorldSourceCues(story);
  const interpreted = boundInitialCast(story, task, initialCast);
  const inventory = boundNarrativePropRegistry(causalRegistry, task, worlds);
  const actorSchema = interpreted ? undefined : initialActorChoiceSchema(sourceCues, initialSetSource(story, task).range, task.locationId);
  const schema = record({ layoutSourceId: { type: 'string', enum: [task.locationId] },
    axis: record({ fromLandmarkId: { type: 'string', enum: landmarkIds }, toLandmarkId: { type: 'string', enum: landmarkIds },
      filmingSide: { type: 'string', enum: ['near', 'far', 'left', 'right'] } }),
    openingStill: { ...string(900), description: 'One complete English physical description of this set first ready-to-act instant: source light/weather and currently present subjects with their starting posture, gaze and contact. Later action belongs to its source cue, not this still.' },
    initialActors: record(Object.fromEntries(story.characters.map(actor => [actor.id, interpreted
      ? boundInitialActorSchema(interpreted.actors[actor.id]) : { $ref: '#/$defs/initialActor' }]))),
    ...(!inventory ? { props: { type: 'array', maxItems: 8, items: narrativeWorldPropSchema(story, task, worlds) } } : {}) });
  return interpreted ? schema : { ...schema, $defs: { initialActor: actorSchema } };
}
const narrativeWorldPropStateInstruction = 'Each initialState is before the FIRST action of the entire film, including later sets. Physical existence differs from depiction or being not yet discovered: hidden/offscreen objects can already exist. Finding, reveal or retrieval exposes an existing object; exists:false describes an object before source-established physical creation. Keep source chronology, human directions and shared object states exact. These are fallible preparation states, not semantic or pixel approval.';
export function directorNarrativeWorldMessages(project, task, correction, { worlds = [], initialCast, causalRegistry } = {}) {
  const story = storyOf(project), context = storyboardNarrativeContext(story);
  const interpreted = boundInitialCast(story, task, initialCast);
  const inventory = boundNarrativePropRegistry(causalRegistry, task, worlds);
  const openingSource = initialSetSource(story, task), sourceCues = directorNarrativeWorldSourceCues(story);
  const productionSource = directorProductionSourceCurrent(story);
  // Literal sentence words and spans stay exact. Event/set membership is
  // shared once per range instead of copying UUIDs into every sentence row.
  const sourceCueGroups = productionSource ? story.storyboard.sourceRanges.map((range, id) => ({ id,
    shotId: range.shotId, eventId: range.eventId, locationId: story.beats.find(event => event.id === range.eventId).locationId,
    span: [range.startOffset, range.endOffset] })) : undefined;
  const modelSourceCues = productionSource ? sourceCues.map(cue => ({ id: cue.id,
    group: sourceCueGroups.find(group => group.eventId === cue.eventId).id,
    span: [cue.startOffset, cue.endOffset], text: cue.text })) : sourceCues;
  const openingCueIds = sourceCues.filter(cue => cue.startOffset >= openingSource.range.startOffset
    && cue.endOffset <= openingSource.range.endOffset).map(cue => cue.id);
  const confirmedNarrative = { ...context.confirmedNarrative,
    characters: story.characters.map(actor => Object.fromEntries(['id', 'name', 'appearance'].map(key => [key, clone(actor[key])]))),
    locations: story.locations.map(place => Object.fromEntries(['id', 'name', 'description'].map(key => [key, clone(place[key])]))) };
  return messagePair('Prepare one fixed physical set and its source-owned opening. Select layoutSourceId for physicalSet.description; the server retains that complete description as layout. Select axis endpoints from setLandmarks and a fixed filmingSide. Location-description entries identify source landmarks; set-coordinate entries provide fixed sides when the description has no useful landmark pair. Choose different endpoints. Actor action belongs only to initialActors. openingSource.range is the first allocated passage in this set. Compile openingStill as one complete English description of the FIRST ready-to-act physical instant: source light/weather, placement, current posture, gaze, and any already-established contact. A simultaneous source starting gaze/contact belongs in this still even when the generic actor pose is less specific. Prepare the instant before the first performed gesture, entrance, movement or outcome; preserve those later events for their allocated cues. Describe physically present subjects only and honor sourceActor timing, including a genuine later entrant remaining absent. Camera choreography, audible layers and the plot ending are not a still image. The full source and human directions remain unchanged authority. Select each actor sourceCueId from the literal sourceCues table: these are screenplay spans, not event or shot IDs. The server stores their exact wording and offsets. confirmedNarrative supplies full identity/context, not permission to perform future events now. Keep full human authority and event directions exact. initialActors inventories every actor. Select one complete physical choice: opening-cue present with complete starting fields and source-appropriate travel; later same-set present with complete stationary placement and travel exactly stationary; absent with presence not-yet-entered and all four physical fields empty. Write only the actual actor physical state at this set FIRST ready-to-act instant and select its exact sourceCueId. The server derives source timing labels from the exact cue range, its allocated set and this physical ledger; do not return a separate presenceTiming classification. An actor already established by this set opening source is present and ready BEFORE its action. A later stationary description/reveal can establish that an actor was already physically there: retain complete stationary opening placement, travel stationary, and perform/frame that actor only at its assigned later cue. A static reveal is not an entrance. When a later cue owns the actual entry/action, keep opening presence not-yet-entered with position/facing/travel/pose empty until that assigned cue performs the event. Prepare each actor from this set first allocated event and its literal current or later same-set cues. Earlier appearances in other places retain identity and causal context; they do not establish absence here. Use an other-set cue for an absent inventory actor only when no current set event calls for that actor. This START is a fallible physical proposal: the independent timed-shot checkpoint compares it with the literal action and previous END and may correct its staging while preserving the story. Position/facing describe fixed physical set relationships in plain English using the physical landmark names, not opaque landmark IDs or a moving camera picture. Preserve any source-specified placement or gaze in those descriptions. Physically present actors need all complete concise English fields. Reference pose supplies appearance only. Choose opening preparation without performing its action early. Camera reveal/reflection changes depiction, not physical existence. ' + (inventory ? 'sourceObjectInventory supplies the separately extracted and source-compared interaction objects, their exact IDs/appearance and global film-start states. Prepare this set openingStill around those literal objects at their source-established starting places. Later discoveries and state changes belong to their timed events. The application attaches this inventory unchanged; return layoutSourceId, axis, openingStill and initialActors only.' : 'props includes only objects whose state/custody changes in the screenplay; costume/decoration remain appearance/layout. Give stable IDs, appearance and film-start state before action. ownerId is holder/wearer, empty for resting objects; visibility is physical concealment. Reuse object IDs/appearance across sets. Return layoutSourceId, axis, openingStill, initialActors and props.'),
    { openingSource: { ...openingSource, openingCueIds }, sourceCues: modelSourceCues,
      propStateInstruction: narrativeWorldPropStateInstruction,
      ...(inventory ? { sourceObjectInventory: clone(inventory) } : {}),
      ...(sourceCueGroups ? { sourceCueGroups,
        sourceCueTableRule: 'Every sourceCues row preserves its exact literal text and [startOffset,endOffset] span. Its numeric group selects the sourceCueGroups row carrying the exact shot/event/location ownership; these are shared membership data, never a change to the source words. Select sourceCueId from the literal sentence id.' } : {}),
      currentSetEvents: clone(story.beats.filter(event => event.locationId === task.locationId)),
      ...(interpreted ? { initialCastInterpretation: interpreted,
        initialCastInstruction: 'Compose the complete physical START from the source-owned initial cast interpretation. Each actor sourceCueId and present/absent choice is bound in the schema. Opening-present includes already established static or ongoing movement. Pre-existing-static remains physically present and stationary before its later reveal. Opening-entry/later-entry/other-set stays absent with empty fields until its allocated physical entry. The interpretation is not semantic approval: the exact source and human directions remain authority for later review.' } : {}),
      physicalSet: clone(confirmedNarrative.locations.find(place => place.id === task.locationId)), setLandmarks: directorNarrativeWorldLandmarks(story, task),
      authority: fullAuthority(project), confirmedNarrative,
      ...(story.manualStoryEdit ? { authoredMaterialDirections: { characters: clone(story.characters), locations: clone(story.locations) } } : {}),
      ...(context.humanEventDirections ? { humanEventDirections: context.humanEventDirections } : {}),
      ...(directorProductionSourceCurrent(story) ? { productionContext: { source: 'expanded-shot-plan',
        chronologicalEvents: story.beats.map(event => Object.fromEntries(['id', 'title', 'cause', 'result', 'characterIds', 'locationId']
          .filter(key => event[key] !== undefined).map(key => [key, clone(event[key])]))),
        role: 'Other sets retain story identity and cause/result context; currentSetEvents and exact sourceCues own this physical setup. Complete timed-plan meaning is independently reviewed before production.' } }
        : { currentEvents: clone(story.beats) }), ...(story.continuity ? { priorStaging: { source: 'prior-app-physical-preparation', provenanceUnknown: true, continuity: clone(story.continuity) } } : {}),
      task: clone(task), previouslyPreparedSets: worlds.map(geometryOnly),
      ...(worlds.length ? { registeredProps: narrativeRegisteredProps(worlds),
        registeredPropInstruction: 'Every known ID selects its complete literal schema branch: reuse the exact object description and global film-start initialState. The app supplies unused IDs only for genuinely new physical causal objects. Current-set action, travel, custody and location are authored later in timed openingProps/propChanges. Register actual physical causal objects; atmosphere remains in the complete source, physical set description or sound direction. These registry facts are not a replacement current shot START or semantic approval.' } : {}) }, correction);
}
export function directorNarrativeWorldScope(project, task, options = {}) {
  return scopeFor(directorNarrativeWorldSchema(storyOf(project), task, options), directorNarrativeWorldMessages(project, task, options.correction, options),
    { ...options, literalFields: ['openingSource', 'physicalSet', 'setLandmarks', 'sourceObjectInventory'] });
}
export function normalizeDirectorNarrativeWorld(value, story, task, { worlds = [], initialCast, causalRegistry } = {}) {
  const inventory = boundNarrativePropRegistry(causalRegistry, task, worlds);
  validateLocalAiOutput(value, directorNarrativeWorldSchema(story, task, { initialCast, worlds, causalRegistry }));
  const place = story.locations.find(location => location.id === task.locationId);
  const landmarks = new Map(directorNarrativeWorldLandmarks(story, task).map(landmark => [landmark.id, landmark]));
  if (value.axis.fromLandmarkId === value.axis.toLandmarkId) throw invalid('Select two different fixed set axis endpoints.');
  const group = geometryOnly({ id: task.id, locationId: task.locationId, layout: place.description,
    axis: landmarks.get(value.axis.fromLandmarkId).text + ' to ' + landmarks.get(value.axis.toLandmarkId).text,
    cameraSide: value.axis.filmingSide + ' side of the fixed set axis', props: clone(inventory ? inventory.props : value.props) });
  const openingRange = initialSetSource(story, task).range;
  const cues = new Map(directorNarrativeWorldSourceCues(story).map(cue => [cue.id, cue]));
  const initialActors = Object.fromEntries(Object.entries(value.initialActors).map(([id, row]) => {
    for (const field of Object.keys(initialActorCaps)) {
      if (physicalPresence(row.presence) && !row[field].trim()) throw invalid('Every already-present initial actor needs its complete ready-to-act physical placement.');
      if (row[field] && (!/[A-Za-z]{3}/.test(row[field]) || /[\u3131-\uD79D\u4e00-\u9fff]/u.test(row[field]))) throw invalid('Write concise initial actor physical fields in English.');
    }
    const cue = cues.get(row.sourceCueId), { startOffset, endOffset } = cue;
    const presenceTiming = directorNarrativeInitialActorTiming(row, cue, openingRange, task.locationId);
    return [id, { presenceTiming, ...Object.fromEntries(initialActorFields.map(field => [field, row[field]])),
      source: { cueId: cue.id, startOffset, endOffset, text: cue.text } }];
  }));
  for (const prop of group.props) {
    const prior = worlds.flatMap(world => world.props || []).find(item => item.id === prop.id);
    if (prior && !isDeepStrictEqual(prior.initialState, prop.initialState)) throw invalid('The same physical prop retains one exact film-start state across prepared sets.');
  }
  // The coarse objective is an app-owned narrative label and may be Korean;
  // validate it as source data. The new model-written staging fields stay English.
  // A reused literal is already registered data, including authored Unicode.
  // Only genuinely new model prose is subject to the English writing rule.
  const registeredIds = new Set(narrativeRegisteredProps(worlds).map(prop => prop.id));
  for (const text of [...group.props.filter(prop => !registeredIds.has(prop.id)).flatMap(prop => [prop.description, prop.initialState.location])])
    if (!/[A-Za-z]{3}/.test(text) || /[\u3131-\uD79D\u4e00-\u9fff]/u.test(text)) throw invalid('Write complete physical set and prop staging fields in English.');
  try {
    const result = normalizeDirectorStoryContinuity({ version: 1, objective: story.continuity?.objective || story.title,
      groups: [...worlds.map(geometryOnly), group] }, story, { output: false, maxGroups: 16, maxProps: 8 });
    return { ...result.groups.at(-1), initialActors,
      ...(inventory ? { sourceObjectInventory: clone(inventory) } : {}),
      ...(initialCast ? { initialCastInterpretation: clone(initialCast) } : {}),
      openingStill: { version: 1, text: directorText(value.openingStill, 900, 'source-owned opening still', true, true) } };
  } catch (error) { throw invalid(error.message); }
}
export function applyDirectorNarrativeWorlds(story, worlds) {
  const tasks = directorNarrativeWorldTasks(story);
  if (!Array.isArray(worlds) || worlds.length !== tasks.length || tasks.some(task => worlds.filter(world => world.id === task.id && world.locationId === task.locationId).length !== 1))
    throw invalid('Prepare every used physical set once before writing executable shots.');
  if (worlds.some(world => !world.initialActors || Object.keys(world.initialActors).length !== story.characters.length
    || story.characters.some(actor => !Object.hasOwn(world.initialActors, actor.id)))) throw invalid('Prepare the complete source-backed initial cast for each physical set.');
  const continuity = normalizeDirectorStoryContinuity({ version: 1, objective: story.continuity?.objective || story.title, groups: worlds.map(geometryOnly) }, story,
    { output: false, maxGroups: 16, maxProps: 8 });
  const result = { ...clone(story), continuity, worldPrepared: true,
    storyboard: { ...clone(story.storyboard || {}),
      objectInventories: worlds.filter(world => world.sourceObjectInventory).map(world => clone(world.sourceObjectInventory)), initialStaging: { version: 2, scriptDigest: directorGeneratedStoryScriptDigest(directorProductionSourceText(story)),
      sets: worlds.map(world => ({ groupId: world.id, locationId: world.locationId,
        openingSourceRange: initialSetSource(story, world).range, actors: clone(world.initialActors), openingStill: clone(world.openingStill) })) } },
    locations: story.locations.map(place => {
      const group = worlds.find(world => world.locationId === place.id);
      return group && !story.manualStoryEdit ? { ...clone(place), imagePrompt: group.layout } : clone(place);
    }) };
  delete result.directionReview;
  result.fingerprint = directorStoryFingerprint(result);
  return result;
}

export function directorNarrativeShotSchema(project, allocation, index, previousShots = []) {
  const story = storyOf(project), slot = slotAt(allocation, index), beat = story.beats?.find(event => event.id === slot.beatId);
  if (!beat || !story.worldPrepared) throw new TypeError('Prepare the ordered storyboard events and their compact physical sets first.');
  const previous = previousShots.at(-1), allowed = new Set([...(beat.characterIds || []),
    ...(previous?.continuity?.groupId === beat.groupId ? previous.continuity.end.actors.map(actor => actor.id) : [])]);
  const actorIds = story.characters.filter(actor => allowed.has(actor.id)).map(actor => actor.id);
  const full = directorShotContinuitySchema(story, { groupIds: [beat.groupId] }), camera = directorCameraSchema(story);
  const sourceCamera = narrativeSourceCamera(project, allocation, index);
  if (sourceCamera) camera.properties.movement = { ...camera.properties.movement,
    enum: [sourceCamera.movement], const: sourceCamera.movement,
    description: 'App-owned current screenplay direction: ' + sourceCamera.evidence };
  const actor = clone(full.properties.start.properties.actors.items), prop = clone(full.properties.start.properties.props.items);
  actor.properties.id.enum = actorIds.length ? actorIds : [''];
  const partial = fields => ({ ...record(fields), required: ['id'] });
  const starting = narrativeStartingState(story, beat, previous);
  const continuity = record({ groupId: clone(full.properties.groupId),
    openingActors: { type: 'array', maxItems: starting.inherited ? 0 : actorIds.length, uniqueItems: true, items: actor,
      description: 'All actors physically already present before the action, including anyone outside the opening camera crop. A camera reveal is not a physical entrance. Empty for app-inherited same-set START or a physically empty scene.' },
    endDelta: record({ actorChanges: { type: 'array', maxItems: actorIds.length, uniqueItems: true, items: partial(clone(actor.properties)),
      description: 'Physical END changes/entrances after this action, including its settled motion and body posture. Camera changes preserve physical state.' },
      removedActorIds: ids(actorIds), propChanges: { type: 'array', maxItems: full.properties.start.properties.props.maxItems,
        uniqueItems: true, items: partial(clone(prop.properties)) } }), transitionReason: clone(full.properties.transitionReason) });
  camera.properties.focusEntityId.enum = ['', ...actorIds, beat.locationId];
  for (const key of ['startIds', 'endIds']) {
    const list = camera.properties.frameCast.properties[key];
    // Same-set physical START is app-owned, including at a composition cut.
    // An actor entering during this event is an END candidate, never a legal
    // START identity merely because they belong to the current whole-shot cast.
    const boundaryIds = key === 'startIds' && starting.inherited ? starting.state.actors.map(actor => actor.id) : actorIds;
    list.maxItems = boundaryIds.length; list.items = { type: 'string', ...(boundaryIds.length ? { enum: boundaryIds } : {}) };
    if (key === 'startIds' && starting.inherited) list.description = 'Camera-visible subset of the exact app-owned physical START. Event entrants can appear only after this boundary.';
  }
  camera.properties.frameCast.description = 'Camera-visible actors only; all physical participants remain in the scene ledger even outside the picture.';
  camera.properties.frameCast.properties.endIds.description = 'Use [] when the current action expressly ends with a completed fade to black. Preserve physical END actors and props. Ordinary dim lighting or a dark scene does not mean a black ending. Later camera prose must not replace an explicit scripted fade.';
  camera.required.push('frameCast');
  const properties = { connection: { type: 'string', enum: index === 0 ? ['cut'] : allocation.limits?.connectionModes?.length ? allocation.limits.connectionModes : ['cut', 'continue'] },
    continuity, camera,
    sound: record({ ambience: optionalString(180),
      effects: { ...optionalString(180), description: 'Expressly heard current source cues at their stated timing, including closing cues.' },
      music: optionalString(180) }) };
  return record(properties);
}
const narrativePhysicalInstructions = 'Stage the physical participants and sound for only currentEvent. The app copies its exact action/title/dialogue and owns startingState; return neither those fields nor camera. Write endDelta only for physical changes caused by the current action. Fixed-world positions follow the prepared set, not coordinates in the camera picture. END is the snapshot after completion: use settled travel/posture after a completed arrival or step; retain movement explicitly continuing in the source. Dialogue and quiet holds can settle the prior arrival. A backward step follows established facing/path, not picture-left. A camera-only ending preserves actor location, facing, pose and props; its physical delta can be empty. First/new-set openingActors gives every participant physically ready BEFORE the first action, including off-camera people. Preserve the exact source/human preparatory pose, facing and hand placement; reference appearance supplies identity, not its pose. A camera reveal is not a physical entrance. Empty openingActors is required for app-inherited same-set START, whose full prior END the app preserves. Empty cast is valid for a physically empty scene. Actors already present remain even off-camera. actorChanges uses only changed fields for an existing inherited actor; a new entrant needs its complete position/facing/travel/pose. First/new-set changes use complete actor rows. removedActorIds contains only physical exits, never crops or fades. propChanges uses only changed exists/location/ownerId/visibility; pickup changes physical owner/location. Physical visibility means concealment, not camera coverage. A black fade retains the scene ledger. Current event participants and carried START actors are the only permitted scene actor IDs; future participants stay absent until their event. Preserve every full human direction and manually supplied previous contract. Earlier automatic shots are event history, not poses to replay. Write short clear English physical states. For an app-inherited same-set endpoint, default to continue and carry the actual previous image endpoint into this event. First/new-set shots use cut. Choose cut within the same set when an exact source/human cut or intentional new initial view requires it; a new chronological event alone does not require a cut. Exact authored/source cuts take priority. The app derives transitionReason from connection and set, so that note may be empty. Prepare audio for allocated speech in its original order without rewriting dialogue: explicitly heard current source cues belong in effects at their source timing, including a closing clock chime after a fade. Ambience describes background sound, not visual lighting; music cannot substitute for effects/speech. Exact source and human action, posture, motion and audio override defaults. Return only connection, continuity delta and sound.';
const narrativeCameraInstructions = 'Compose only currentEvent using the already normalized physicalStage. Its START/END actors, pose, positions and props are fixed facts; return only camera and never change physical staging, action, dialogue, sound or duration. camera.frameCast.startIds/endIds are camera-visible subsets of the corresponding exact physical boundaries, not the whole-shot union. Keep off-camera participants in the physical ledger. A focus does not imply single-person framing. Choose a viewpoint making the current subjects/action/setting readable. A solo frontal neutral introduction without an authored alternative uses an eye-level wide view reading person and room. An over-shoulder view needs a concrete currently present foreground shoulder and compatible viewing relation; a future dialogue partner supplies no current shoulder. Composition follows actual facing/pose rather than turning or duplicating a person. Exact source/human camera, cuts and sourceCameraMovement take priority. Pan turns the view laterally; slow-push-in/slow-pull-out changes distance; tracking follows travel; static holds. For continue begin from immediatePreviousCamera and visibleEndIds, then carry out this event movement, entrance or recomposition. physicalStage.connection is already fixed: continue carries the preceding endpoint, while a cut begins a new view. Preserve the source/human cut treatment within that chosen connection. Unknown previous visibility is not an empty frame. An explicit completed fade to black ends with frameCast.endIds:[] while all physical actors/props persist; dim/night lighting alone is not a completed fade. Preserve the full closing treatment even when earlier source prose first requests a close-up. Actual changed physical results must be visible before the closure. Stage camera timing for the exact allocated speech/order and current source action; later events are context only. Return only the camera for this current event.';

function narrativeStageMessages(project, allocation, index, previousShots, correction, system, extraCurrent = {}, includeCameraContext = true) {
  const story = storyOf(project), slot = slotAt(allocation, index); completePrevious(allocation, index, previousShots);
  const beat = story.beats.find(event => event.id === slot.beatId);
  const compilerOptions = { style: project.style || '', noSpeech: directorNoSpeech(project), audioEnabled: project.videoSettings?.generateAudio !== false };
  const previousContext = previousShots.map(shot => {
    const result = clone(shot);
    // Complete manually changed contracts remain authority. Earlier app
    // staging is history, while the immediate startingState carries every
    // current physical fact; repeating all old robot ledgers invites resets.
    if (directorStructuredPromptCurrent(shot) && shot.prompt === directorStructuredShotPrompt(shot, story, compilerOptions)) {
      return Object.fromEntries(['id', 'beatId', 'title', 'description', 'action', 'duration', 'connection', 'camera', 'dialogue', 'sound']
        .filter(key => shot[key] !== undefined).map(key => [key, clone(shot[key])]));
    }
    return result;
  });
  const starting = narrativeStartingState(story, beat, previousShots.at(-1));
  const resolvedPhysical = extraCurrent.physicalStage;
  const stageStart = resolvedPhysical ? resolvedPhysical.continuity.start : starting.state;
  const sourceCamera = includeCameraContext ? narrativeSourceCamera(project, allocation, index) : undefined;
  const physicalEvent = !includeCameraContext ? sourceOwnedPhysicalEvent(project, allocation, index) : undefined;
  const messages = messagePair(system,
    { authority: fullAuthority(project), ...storyboardNarrativeContext(story),
      preparedSet: clone(story.continuity.groups.find(group => group.id === beat.groupId)), allocation: clone(allocation),
      previousPlannedShots: previousContext, ...(physicalEvent ? { currentEventPlanningNotes: physicalEvent.notes } : {}) });
  if (physicalEvent) messages[0].content = 'Construct this endpoint chronologically: advance startingState through only currentScreenplayRange and its exact currentEvent action/dialogue, in their written order. END is the snapshot immediately after this passage finishes; the next passage supplies its subsequent movements. currentEventPlanningNotes preserves fallible app-generated title/cause/result suggestions as context, not physical-state authority. The complete screenplay remains context for identities and meaning. ' + messages[0].content;
  if (sourceCamera) messages[0].content += ' sourceCameraMovement binds the current screenplay camera direction to its existing movement value. Choose compatible framing, focus and timing while preserving its exact source evidence.';
  messages.push({ role: 'user', content: JSON.stringify({ currentSlot: clone(slot), finalShot: index === allocation.shots.length - 1,
    startingState: clone(stageStart), ...(resolvedPhysical ? {} : { openingActorsRequired: !starting.inherited }),
    ...(includeCameraContext ? { cameraCompositionContext: { currentEventActorIds: clone(beat.characterIds || []),
      carriedStartActorIds: stageStart.actors.map(actor => actor.id),
      ...(previousShots.length ? { immediatePreviousCamera: clone(previousShots.at(-1).camera || null),
        visibleEndIds: Array.isArray(previousShots.at(-1).camera?.frameCast?.endIds) ? clone(previousShots.at(-1).camera.frameCast.endIds) : null } : {}) } } : {}),
    ...(sourceCamera ? { sourceCameraMovement: sourceCamera } : {}),
    ...(correction ? { correction } : {}), ...clone(extraCurrent),
    ...(physicalEvent ? { eventAuthority: 'exact-current-screenplay-passage', currentScreenplayRange: clone(physicalEvent.range) } : {}),
    currentEvent: clone(physicalEvent?.event || beat) }) });
  return messages;
}
export function directorNarrativeShotMessages(project, allocation, index, previousShots = [], correction) {
  return narrativeStageMessages(project, allocation, index, previousShots, correction, narrativePhysicalInstructions + ' ' + narrativeCameraInstructions);
}
export function directorNarrativeShotScope(project, allocation, index, previousShots = [], options = {}) {
  return scopeFor(directorNarrativeShotSchema(project, allocation, index, previousShots), directorNarrativeShotMessages(project, allocation, index, previousShots, options.correction),
    { maxTokens: 2200, ...options });
}
// The normal narrative route resolves physical boundaries before requesting a
// camera. The combined helpers are pure compilation conveniences, never a
// second runtime path or fallback.
export function directorNarrativePhysicalSchema(project, allocation, index, previousShots = []) {
  const combined = directorNarrativeShotSchema(project, allocation, index, previousShots);
  const schema = record(Object.fromEntries(['connection', 'continuity', 'sound'].map(key => [key, clone(combined.properties[key])])));
  const story = storyOf(project), slot = slotAt(allocation, index), beat = story.beats.find(event => event.id === slot.beatId);
  const starting = narrativeStartingState(story, beat, previousShots.at(-1));
  if (index === 0 || previousShots.at(-1)?.continuity?.groupId !== beat.groupId) schema.properties.connection.enum = ['cut'];
  else if (starting.inherited && schema.properties.connection.enum.includes('continue'))
    schema.properties.connection.enum = ['continue', ...schema.properties.connection.enum.filter(mode => mode !== 'continue')];
  schema.properties.connection.description = 'Same-set endpoint inheritance defaults to continue; source/human cuts or an intentional new initial view remain cut. First/new physical set uses cut.';
  const actor = clone(schema.properties.continuity.properties.openingActors.items);
  const changes = schema.properties.continuity.properties.endDelta.properties.actorChanges;
  if (!starting.inherited) changes.items = actor;
  else {
    const existingIds = starting.state.actors.map(row => row.id), allowedIds = actor.properties.id.enum;
    const enteringIds = allowedIds.filter(id => id && !existingIds.includes(id)), variants = [];
    if (existingIds.length) {
      const partial = clone(changes.items); partial.properties.id.enum = existingIds; variants.push(partial);
    }
    if (enteringIds.length) {
      actor.properties.id.enum = enteringIds; variants.push(actor);
    }
    changes.items = variants.length === 1 ? variants[0] : variants.length ? { oneOf: variants } : actor;
  }
  return schema;
}
export function directorNarrativePhysicalMessages(project, allocation, index, previousShots = [], correction, automaticRepair) {
  const role = narrativePhysicalInstructions + (automaticRepair ? ' automaticRepair contains rejected automatic staging and exact application findings, not new human direction. Re-stage this current source event to repair that finding, beginning at the first source event of each missing participant and carrying the consequences forward. Preserve exact action/dialogue/time; never relabel an authored speaker as narration or copy an invalid missing-participant snapshot merely to remove the error.' : '');
  return narrativeStageMessages(project, allocation, index, previousShots, correction, role, automaticRepair ? { automaticRepair: clone(automaticRepair) } : {}, false);
}
export function directorNarrativePhysicalScope(project, allocation, index, previousShots = [], options = {}) {
  return scopeFor(directorNarrativePhysicalSchema(project, allocation, index, previousShots),
    directorNarrativePhysicalMessages(project, allocation, index, previousShots, options.correction, options.automaticRepair), { maxTokens: 1600, ...options });
}
export function normalizeDirectorNarrativePhysical(value, project, allocation, index, previousShots = []) {
  validateLocalAiOutput(value, directorNarrativePhysicalSchema(project, allocation, index, previousShots));
  return normalizeNarrativePhysicalCore(value, project, allocation, index, previousShots);
}
function requirePhysicalStage(physical, project, allocation, index, previousShots) {
  const story = storyOf(project), slot = slotAt(allocation, index), beat = story.beats.find(event => event.id === slot.beatId);
  completePrevious(allocation, index, previousShots);
  if (!physical || physical.shotId !== slot.id || physical.beatId !== slot.beatId || physical.locationId !== beat.locationId
    || !physical.continuity?.start || !physical.continuity?.end) throw new TypeError('Resolve this exact allocated physical stage before composing its camera.');
  const normalized = normalizeDirectorShotContinuity(physical.continuity, { beatId: slot.beatId, locationId: beat.locationId,
    characterIds: [...new Set([...physical.continuity.start.actors, ...physical.continuity.end.actors].map(actor => actor.id))] }, story,
    { output: true, previousShot: previousShots.at(-1) });
  if (!isDeepStrictEqual(normalized.start, physical.continuity.start) || !isDeepStrictEqual(normalized.end, physical.continuity.end))
    throw new TypeError('Keep the normalized app-owned physical START and END unchanged during camera composition.');
  return physical;
}
export function directorNarrativeCameraSchema(project, allocation, index, physical, previousShots = []) {
  requirePhysicalStage(physical, project, allocation, index, previousShots);
  const camera = clone(directorNarrativeShotSchema(project, allocation, index, previousShots).properties.camera);
  const actorIds = [...new Set([...physical.continuity.start.actors, ...physical.continuity.end.actors].map(actor => actor.id))];
  camera.properties.focusEntityId.enum = ['', ...actorIds, physical.locationId];
  for (const [key, boundary] of [['startIds', 'start'], ['endIds', 'end']]) {
    const values = physical.continuity[boundary].actors.map(actor => actor.id), list = camera.properties.frameCast.properties[key];
    list.maxItems = values.length; list.items = { type: 'string', ...(values.length ? { enum: values } : {}) };
    list.description = 'Camera-visible subset of the normalized physical ' + boundary.toUpperCase() + ' actors only.';
  }
  camera.properties.frameCast.properties.endIds.description += ' A completed source fade to black uses [].';
  return record({ camera });
}
export function directorNarrativeCameraMessages(project, allocation, index, physical, previousShots = [], correction, automaticRepair) {
  requirePhysicalStage(physical, project, allocation, index, previousShots);
  const role = narrativeCameraInstructions + (automaticRepair ? ' automaticRepair contains a rejected earlier automatic contract. Compose the newly corrected physicalStage and current source action rather than repeating the rejected camera; preserve all source and human camera authority.' : '');
  return narrativeStageMessages(project, allocation, index, previousShots, correction, role, { physicalStage: clone(physical), ...(automaticRepair ? { automaticRepair: clone(automaticRepair) } : {}) });
}
export function directorNarrativeCameraScope(project, allocation, index, physical, previousShots = [], options = {}) {
  return scopeFor(directorNarrativeCameraSchema(project, allocation, index, physical, previousShots),
    directorNarrativeCameraMessages(project, allocation, index, physical, previousShots, options.correction, options.automaticRepair), { maxTokens: 700, ...options });
}
export function normalizeDirectorNarrativeCamera(value, physical, project, allocation, index, previousShots = []) {
  validateLocalAiOutput(value, directorNarrativeCameraSchema(project, allocation, index, physical, previousShots));
  return composeNarrativeShot(value.camera, physical, project, allocation, index, previousShots);
}
export function normalizeDirectorNarrativeShot(value, project, allocation, index, previousShots = []) {
  validateLocalAiOutput(value, directorNarrativeShotSchema(project, allocation, index, previousShots));
  const physical = normalizeNarrativePhysicalCore(value, project, allocation, index, previousShots);
  return normalizeDirectorNarrativeCamera({ camera: value.camera }, physical, project, allocation, index, previousShots);
}

function narrativeDirectionBasis(project, allocation, index, previousShots, { automaticRepair, sourceRoles } = {}) {
  const story = storyOf(project), slot = slotAt(allocation, index), beat = story.beats.find(event => event.id === slot.beatId);
  completePrevious(allocation, index, previousShots);
  if (!beat || !story.worldPrepared) throw new TypeError('Prepare the ordered source events and their physical sets before directing a shot.');
  const starting = narrativeStartingState(story, beat, previousShots.at(-1));
  const saved = project.plan?.shots?.find(shot => shot.id === slot.id || shot.beatId === slot.beatId);
  const automaticSaved = saved && project.plan.review?.scope === 'preproduction-contract' && project.plan.review.status === 'passed'
    && project.plan.review.semanticApproval === false && project.plan.review.planFingerprint === directorPlanFingerprint(project.plan)
    && saved.promptProvenance?.source === 'structured-ai' && directorStructuredPromptCurrent(saved);
  // Set preparation is a source-cited draft, not an independently admitted
  // opening. A checkpoint repair may compose a corrected new-set START from
  // the unchanged source; a same-set START still inherits its accepted END.
  const initialSet = !starting.inherited && (!saved || automaticSaved) && !automaticRepair ? initialStagingSet(story, beat.groupId) : undefined;
  const sourceSet = initialStagingSet(story, beat.groupId);
  const range = narrativeShotSourceRange(story, allocation, index);
  const sourceEvent = (!saved || automaticSaved) && sourceOwnedPhysicalEvent(project, allocation, index);
  if (initialSet) {
    // Camera-only coverage can precede a static character reveal. The source
    // preparation owns their physical presence before either shot; framing
    // still decides whether the current picture actually includes them.
    starting.state.actors = Object.entries(initialSet.actors).filter(([, actor]) => physicalPresence(actor.presence))
      .map(([id, actor]) => ({ id, ...Object.fromEntries(Object.keys(initialActorCaps).map(key => [key, actor[key]])) }));
  }
  const sourceOwnedActors = sourceEvent && sourceSet?.actors;
  const sourceOwnedPropPresence = Boolean(sourceOwnedActors && !story.manualStoryEdit
    && (!previousShots.length || directorTimelineCurrent(previousShots.at(-1)) && directorStructuredPromptCurrent(previousShots.at(-1))));
  if (sourceOwnedPropPresence && !starting.inherited) {
    const present = new Set(starting.state.actors.map(actor => actor.id));
    starting.state.props = starting.state.props.map(prop => prop.ownerId && prop.visibility === 'visible' && !present.has(prop.ownerId)
      ? { ...prop, visibility: 'offscreen' } : prop);
  }
  const sourceCurrentIds = sourceOwnedActors ? [...new Set([
    // The current source event owns participation. Evidence of an actor in
    // another set does not prove absence here or remove them from this event.
    ...(beat.characterIds || []),
    ...Object.entries(sourceOwnedActors).filter(([, actor]) => actor.presenceTiming !== 'other-set'
      && actor.source.startOffset >= range.startOffset && actor.source.startOffset < range.endOffset).map(([id]) => id),
  ])] : beat.characterIds || [];
  const currentIds = new Set([...sourceCurrentIds, ...starting.state.actors.map(actor => actor.id),
    ...(beat.dialogue || []).map(line => line.characterId).filter(Boolean)]);
  const characterIds = story.characters.filter(actor => currentIds.has(actor.id)).map(actor => actor.id);
  const group = story.continuity.groups.find(item => item.id === beat.groupId);
  const prior = previousShots.at(-1);
  const priorCamera = prior && directorTimelineCurrent(prior)
    ? prior.timeline.segments.at(-1)?.camera : prior?.camera;
  const sourceCamera = narrativeSourceCamera(project, allocation, index);
  const originalEvent = story.storyboard?.generatedEvents?.find(event => event.id === beat.id);
  const automaticEvent = originalEvent && isDeepStrictEqual(beat, originalEvent);
  const humanDirections = storyboardNarrativeContext(story).humanEventDirections;
  const currentHumanEvents = humanDirections?.events?.filter(event => event.id === beat.id) || [];
  const authority = fullAuthority(project);
  const expandedCreativeTiming = directorProductionSourceCurrent(story)
    && !project.script?.trim() && !story.manualStoryEdit;
  // Whole-story analysis belongs to writing, allocation and world preparation.
  // A performer receives its complete current passage and physical setup, not
  // the later automatic plot that could be acted in an otherwise empty window.
  // Human instructions remain exact: explicit shot-scoped comments are routed
  // only to that shot, while global comments and authored scripts remain full.
  delete authority.referenceAnalysis;
  if (authority.comments) authority.comments = authority.comments.filter(comment => !comment.shotId
    || comment.shotId === slot.id || comment.shotId === slot.beatId);
  const context = { authority,
    characters: story.characters.filter(actor => currentIds.has(actor.id)).map(actor => Object.fromEntries(['id', 'name', 'appearance', 'referenceIds']
      .filter(key => actor[key] !== undefined).map(key => [key, clone(actor[key])]))),
    location: Object.fromEntries(['id', 'name', 'description', 'referenceIds'].filter(key => story.locations.find(place => place.id === beat.locationId)?.[key] !== undefined)
      .map(key => [key, clone(story.locations.find(place => place.id === beat.locationId)[key])])),
    preparedSet: clone(group), currentSlot: clone(slot), finalShot: index === allocation.shots.length - 1,
    currentScreenplayRange: clone(range), openingActorsRequired: !starting.inherited,
    currentEvent: clone(expandedCreativeTiming ? beat : sourceEvent?.event || (automaticEvent ? Object.fromEntries(Object.entries(beat)
      .filter(([key]) => !['title', 'cause', 'result'].includes(key))) : beat)),
    ...(currentHumanEvents.length ? { humanEventDirections: { events: clone(currentHumanEvents), removedEventIds: [] } } : {}),
    ...(priorCamera ? { immediatePreviousCamera: clone(priorCamera) } : {}),
    ...(prior && (!directorTimelineCurrent(prior) || !directorStructuredPromptCurrent(prior)) ? { previousAuthoredShot: clone(prior) } : {}),
    ...(saved && !automaticSaved ? { currentAuthoredShot: clone(saved) } : {}),
    ...(automaticRepair ? { automaticRepair: clone(automaticRepair) } : {}) };
  const sourcePictureTreatment = sourceEvent
    ? directorNarrativeSourcePictureTreatment(narrativeSourceContract(project, range, slot)) : undefined;
  const sourceCues = sourceEvent ? directorNarrativeSourceCues(narrativeSourceContract(project, range, slot)) : undefined;
  const sourceContract = sourceEvent ? narrativeSourceContract(project, range, slot) : undefined;
  const appOwnedSourceTiming = Boolean(!expandedCreativeTiming && sourceEvent && !story.manualStoryEdit
    && ['idea', 'script', 'style'].every(key => !project[key]?.trim())
    && (project.references || []).every(reference => !reference.description?.trim()));
  // Expanded production prose and appended exact speech blocks preserve the
  // authored detail event. Their storage order is not a per-second timetable;
  // the writer composes that timetable and independent meaning review checks it.
  // A directly supplied human screenplay keeps its literal sequencing path.
  const productionSpeechSerialization = directorProductionSourceCurrent(story) && beat.dialogue?.length;
  const sourceSequence = expandedCreativeTiming || productionSpeechSerialization ? undefined : sourceContract?.dialogueOwned && isDeepStrictEqual(beat.dialogue || [], sourceContract.dialogue)
    ? directorNarrativeSourceSequence(sourceContract)
    : appOwnedSourceTiming && !beat.dialogue?.length && !sourceContract?.utterances.length
      && sourceCues?.map(cue => cue.text).join('') === beat.description
      ? sourceCues.map(cue => ({ kind: 'cue', index: cue.index })) : undefined;
  const startingPresence = starting.inherited && directorTimelineCurrent(prior)
    ? Object.fromEntries(starting.state.actors.map(actor => [actor.id, prior.timeline.segments.at(-1).actors[actor.id]?.endState.presence])) : undefined;
  // World citations ground identity and proposed START, not an entry deadline.
  // Expanded events obtain physical onset from the actual timed plan, with
  // source/previous-END meaning checked independently. Retain the existing
  // literal first-mention allocation only for the authored-screenplay path.
  const sourceActorActivation = !expandedCreativeTiming && sourceOwnedActors && sourceCues ? Object.fromEntries(characterIds.flatMap(id => {
    const actor = sourceOwnedActors[id];
    if (!actor || actor.presenceTiming === 'opening' || actor.source.startOffset < range.startOffset) return [];
    const cueIndices = sourceCues.filter(cue => sourceContract.actionSourceSpans?.some(span => {
      const first = Math.max(cue.startOffset, span.startOffset), last = Math.min(cue.endOffset, span.endOffset);
      const sourceFirst = span.sourceStartOffset + first - span.startOffset;
      const sourceLast = span.sourceStartOffset + last - span.startOffset;
      return first < last && sourceFirst < actor.source.endOffset && sourceLast > actor.source.startOffset;
    })).map(cue => cue.index);
    return [[id, cueIndices]];
  })) : undefined;
  const input = { duration: slot.duration, characterIds, locationId: beat.locationId, physicalSchedule: true,
    ...(expandedCreativeTiming ? { creativeSourceTiming: true } : {}),
    startingState: clone(starting.state), inheritedStart: starting.inherited, newSet: !starting.inherited,
    ...(expandedCreativeTiming && !starting.inherited ? { authorOpeningProps: true } : {}),
    dialogue: clone(beat.dialogue || []), sourceAction: beat.description, sourcePassage: range.sourceText,
    propDefinitions: clone(group.props), knownOwnerIds: story.characters.map(actor => actor.id),
    ...(sourceOwnedPropPresence ? { sourceOwnedPropPresence: true } : {}),
    ...(!expandedCreativeTiming && sourceEvent && initialSet?.openingStill && !story.manualStoryEdit && isDeepStrictEqual(initialSet.openingSourceRange, range)
      ? { openingStill: clone(initialSet.openingStill) } : {}),
    ...(!expandedCreativeTiming && initialSet ? { initialActorPlacements: Object.fromEntries(characterIds.map(id => [id,
      Object.fromEntries(initialActorFields.map(key => [key, initialSet.actors[id][key]]))])) } : {}),
    ...(startingPresence ? { startingPresence } : {}),
    ...(sourcePictureTreatment ? { sourcePictureTreatment } : {}),
    ...(sourceCues ? { sourceCues } : {}),
    ...(sourceActorActivation && Object.keys(sourceActorActivation).length ? { sourceActorActivation } : {}),
    ...(sourceSequence ? { sourceSequence } : {}),
    ...(appOwnedSourceTiming && sourceSequence ? { appOwnedSourceTiming: true } : {}),
    ...(sourceCamera ? { sourceCamera } : {}),
    ...(saved && !automaticSaved && starting.inherited ? { sourceConnection: saved.connection } : {}) };
  if (expandedCreativeTiming) context.productionTimingAuthority = {
    scope: 'expanded-production-event', sourceOrder: 'descriptive-serialization', timingOwner: 'timed-plan-writer',
    actorCitationRole: 'grounding-evidence', semanticApproval: false,
  };
  if (expandedCreativeTiming && !starting.inherited && group.props.length) context.preparedPropStateProposals = {
    scope: 'automatic-world-film-start-proposals', semanticApproval: false, pixelApproval: false,
    props: group.props.map(prop => ({ id: prop.id, initialState: clone(prop.initialState) })),
  };
  if (expandedCreativeTiming && prior && directorContinuityStateCurrent(prior) && prior.continuity.end.props.length) context.previousPropEndContract = {
    scope: 'recorded-previous-shot-END', shotId: prior.id, groupId: prior.continuity.groupId,
    pixelObservation: false, props: clone(prior.continuity.end.props),
  };
  if (expandedCreativeTiming && !starting.inherited && sourceSet) context.preparedOpeningProposal = {
    scope: 'automatic-world-preparation', semanticApproval: false, initialActors: clone(sourceSet.actors),
    initialProps: group.props.map(prop => ({ id: prop.id, ...clone(prop.initialState) })),
    ...(sourceSet.openingStill ? { openingStill: clone(sourceSet.openingStill) } : {}),
    ...(sourceSet.openingSourceRange ? { openingSourceRange: clone(sourceSet.openingSourceRange) } : {}),
  };
  if (sourceRoles) {
    if (!input.appOwnedSourceTiming || !directorSourceRolesCurrent(sourceRoleInput(input, context), sourceRoles))
      throw invalid('Bind source roles to the exact current passage, sequence and complete human directions.');
    input.sourceRoles = clone(sourceRoles);
  }
  return { input, context, story, slot, beat, group };
}
function sourceRoleInput(input, context) {
  return { sourceAction: input.sourceAction, sourceCues: clone(input.sourceCues || []),
    ...(input.sourceSequence ? { sourceSequence: clone(input.sourceSequence) } : {}),
    sourcePassage: input.sourcePassage, dialogue: clone(input.dialogue),
    humanAuthority: clone(context.authority), sourceRange: clone(context.currentScreenplayRange) };
}
export function directorNarrativeSourceRolesScope(project, allocation, index, previousShots = [], options = {}) {
  const { input, context } = narrativeDirectionBasis(project, allocation, index, previousShots, { ...options, sourceRoles: undefined });
  // A dialogue-only passage can have an automatic display summary and no
  // literal action cues. Speech already owns its exact timing; that summary
  // is not a source clause to classify or replace with invented source text.
  if (!input.appOwnedSourceTiming || !input.sourceCues?.length) return null;
  const source = sourceRoleInput(input, context);
  const cueIndices = options.cueIndices || source.sourceCues.map(cue => cue.index);
  return { ...scopeFor(directorSourceRolesSchema(source, { cueIndices }), directorSourceRolesMessages(source, { ...options, cueIndices }),
    { maxTokens: Math.min(2600, Math.max(768, 384 + cueIndices.length * 500)), ...options,
      literalFields: ['sourceAction', 'sourceCues', 'sourceSequence', 'sourcePassage', 'sourceRange', 'humanAuthority', 'dialogue'] }),
    hasCues: source.sourceCues.length > 0, cueIndices: clone(cueIndices) };
}
export function directorNarrativeSourceRolesScopes(project, allocation, index, previousShots = [], options = {}) {
  const { input } = narrativeDirectionBasis(project, allocation, index, previousShots, { ...options, sourceRoles: undefined });
  if (!input.appOwnedSourceTiming || !input.sourceCues?.length) return [];
  const scopes = [];
  for (let offset = 0; offset < input.sourceCues.length;) {
    // Every request reads the complete unchanged source and human authority.
    // Only its requested output rows are divided, keeping mixed-clause grammar
    // and output reserve within the installed model's actual context budget.
    let scope, budgetError;
    for (let count = Math.min(4, input.sourceCues.length - offset); count > 0; count--) {
      const cueIndices = input.sourceCues.slice(offset, offset + count).map(cue => cue.index);
      try { scope = directorNarrativeSourceRolesScope(project, allocation, index, previousShots, { ...options, cueIndices }); break; }
      catch (error) {
        if (error.code !== 'director_narrative_plan_context_too_large') throw error;
        budgetError = error;
      }
    }
    if (!scope) throw budgetError;
    scopes.push(scope); offset += scope.cueIndices.length;
  }
  return scopes;
}
export function normalizeDirectorNarrativeSourceRolesBatch(value, project, allocation, index, previousShots = [], options = {}) {
  const { input, context } = narrativeDirectionBasis(project, allocation, index, previousShots, { ...options, sourceRoles: undefined });
  if (!input.appOwnedSourceTiming) throw invalid('Interpret source roles only for a complete automatic source sequence.');
  return normalizeDirectorSourceRolesBatch(value, sourceRoleInput(input, context), options.cueIndices);
}
export function normalizeDirectorNarrativeSourceRoles(value, project, allocation, index, previousShots = [], options = {}) {
  const { input, context } = narrativeDirectionBasis(project, allocation, index, previousShots, { ...options, sourceRoles: undefined });
  if (!input.appOwnedSourceTiming) throw invalid('Interpret source roles only for a complete automatic source sequence.');
  return normalizeDirectorSourceRoles(value, sourceRoleInput(input, context));
}
// Automatic set preparation and a rejected candidate are diagnostics, not a
// second physical START. The translation task owns a new set's actual START
// from its current event; only a true accepted previous END is inherited.
// Prop film-start drafts remain separate evaluable proposals, and the actual
// preceding planned prop END remains historical contract evidence across sets.
// Neither is an actor START or a claim of observed pixels. Keep canonical
// input/provenance, human directions, source words and diagnostics intact.
function creativeTranslationMessages(messages) {
  const payloads = messages.map(message => message.role === 'user' ? JSON.parse(message.content) : undefined);
  if (!payloads.some(payload => payload?.CURRENT?.creativeSourceTiming)) return messages;
  const hasRejected = payloads.some(payload => payload?.completeContext?.automaticRepair?.failedContract);
  const definitions = props => props?.map(({ initialState, ...definition }) => definition);
  return messages.map((message, index) => {
    if (message.role === 'system' && hasRejected) return { ...message, content: message.content + ' automaticRepair.rejectedCandidate.contract is the complete failed realization, never source or approved START. rejectedFindings retains the native critic\'s actual failure diagnosis; findings supplies independent source-feasibility advice. Compare each alleged gap with full current source and the rejected window START/performed/dialogue/camera/END. Repair the component that actually conflicts: schedule owns speech timing/action/result/physical custody; picture/sound depicts illumination/framing from fixedSchedule. A feasible source does not approve a failed realization, and a critic prescription is not a source requirement. Neither critic prescriptions nor feasibility advice changes human/source authority or typed startingState/fixedSchedule. Author a coherent realization from accepted previous END through each current END, then obtain independent review; embedded receipts remain rejected history.' };
    if (message.role !== 'user') return message;
    const payload = clone(payloads[index]), context = payload.completeContext, current = payload.CURRENT;
    if (context) {
      delete context.preparedOpeningProposal;
      if (context.preparedSet?.props) context.preparedSet.props = definitions(context.preparedSet.props);
      if (context.automaticRepair?.failedContract) {
        const failed = context.automaticRepair.failedContract;
        context.automaticRepair.rejectedCandidate = { id: failed.id, scope: 'previous-rejected-current-shot-realization',
          semanticApproval: false, pixelApproval: false, contract: clone(failed) };
        delete context.automaticRepair.failedContract;
      }
    }
    if (current) {
      if (current.propDefinitions) current.propDefinitions = definitions(current.propDefinitions);
      if (!current.inheritedStart) delete current.startingState;
      current.physicalStartAuthority = current.inheritedStart ? 'accepted-previous-END' : current.fixedSchedule
        ? 'current-authored-schedule' : 'author-from-current-event-and-human-directions';
    }
    return { ...message, content: JSON.stringify(payload) };
  });
}
export function directorNarrativeScheduleScope(project, allocation, index, previousShots = [], options = {}) {
  const { input, context } = narrativeDirectionBasis(project, allocation, index, previousShots, options);
  const messages = directorShotScheduleMessages(input, { context, correction: options.correction });
  if (options.performanceDraft) {
    if (!context.productionTimingAuthority) throw new TypeError('Use performance-first physics only for an expanded creative event.');
    return scopeFor(directorEventPhysicsSchema(input),
      directorEventPhysicsMessages(creativeTranslationMessages(messages), options.performanceDraft, input, context,
        options.archiveRef || { scope: 'caller-operation-local-input-archive', sha256: hash({ input, context }) }),
      { maxTokens: directorShotScheduleOutputBudget(input), ...options, literalFields: ['CURRENT'], nativeAdmissionScope: true });
  }
  // The physical timing instruction already binds performance, END and prop
  // changes within the same window; keep the extra legacy cue outside the
  // expanded branch instead of repeating it in a capacity-bound repair.
  if (!context.productionTimingAuthority) messages[0].content += ' Author each actor performance together with its resulting physical END and corresponding object changes in that same window. The later camera and sound stage depicts these accepted performances.';
  const propStateInstruction = [context.preparedPropStateProposals
    ? 'preparedPropStateProposals preserves unadmitted global film-start object states to evaluate against the current event, not an approved START to copy.' : '',
    context.previousPropEndContract
      ? 'previousPropEndContract is the exact preceding planned END, including across sets; account for its consequences and any source-established transition without claiming observed pixels.' : '',
  ].filter(Boolean).join(' ');
  if (context.productionTimingAuthority) messages[0].content += ' This is an expanded creative production event. Realize complete currentEvent cause/result as four-window observable change and reached outcome under exact source, speech and human directions. Character/reference descriptions ground stable identity; momentary expression, posture or mood is not a persistent command. Explicit human persistence takes priority. Copy accepted startingState at time zero; advance the event afterward. preparedSet/propDefinitions supply geometry/identity.' + (propStateInstruction ? ' ' + propStateInstruction : '') + ' New-set openingPlacements/openingProps depict its ready-to-act instant: participants present, entering later or physically offscreen as the event requires. physicalStartAuthority binds new authorship or literal accepted previous END as START. Repair diagnoses remain fallible; compare rejected realization with unchanged source. Resolve object identity by exact propDefinitions descriptions and app-resolved objectEvidence quotes. Reviewer prescriptions add no story facts or new object meaning. Source citations/offsets and description-then-speech storage do not set entry deadlines. Independent timed Plan review checks full original story, event and prior consequences.';
  return scopeFor(directorShotScheduleSchema(input),
    creativeTranslationMessages(messages),
    { maxTokens: directorShotScheduleOutputBudget(input), ...options, literalFields: ['CURRENT'],
      nativeAdmissionScope: Boolean(context.productionTimingAuthority),
      ...(context.productionTimingAuthority ? { shareExactSegments: true, minimumStringLength: 24 } : {}) });
}
export function directorNarrativePerformanceScope(project, allocation, index, previousShots = [], options = {}) {
  const { input, context } = narrativeDirectionBasis(project, allocation, index, previousShots, options);
  if (!context.productionTimingAuthority) return null;
  const inputArchive = { input: clone(input), context: clone(context) };
  const archiveRef = options.archiveRef || { scope: 'caller-operation-local-input-archive', sha256: hash(inputArchive) };
  const messages = creativeTranslationMessages(directorShotScheduleMessages(input, { context, correction: options.correction }));
  return { ...scopeFor(directorEventPerformanceSchema(input), directorEventPerformanceMessages(messages, input, context, archiveRef),
    { maxTokens: directorShotScheduleOutputBudget(input), ...options, literalFields: ['CURRENT'], nativeAdmissionScope: true }),
    inputArchive, inputArchiveSha256: hash(inputArchive), archiveRef: clone(archiveRef), semanticApproval: false, pixelApproval: false };
}
export function normalizeDirectorNarrativePerformance(value, project, allocation, index, previousShots = [], options = {}) {
  const { input, context } = narrativeDirectionBasis(project, allocation, index, previousShots, options);
  return normalizeDirectorEventPerformance(value, input, context);
}
export function normalizeDirectorNarrativeSchedule(value, project, allocation, index, previousShots = [], options = {}) {
  const { input, context } = narrativeDirectionBasis(project, allocation, index, previousShots, options);
  const reply = options.performanceDraft ? directorEventPhysicsReply(value, options.performanceDraft, input, context) : value;
  validateLocalAiOutput(reply, directorShotScheduleSchema(input, { sceneActivity: Boolean(options.performanceDraft) }));
  return normalizeDirectorShotSchedule(reply, input, { context });
}
export function directorNarrativeDirectionSchema(project, allocation, index, previousShots = [], options = {}) {
  if (!options.schedule) throw new TypeError('Allocate this shot’s complete source timing before writing its detailed direction.');
  const { input, context } = narrativeDirectionBasis(project, allocation, index, previousShots, options);
  return directorShotTimelineSchema(input, { schedule: options.schedule, context, deferFirstPicture: options.deferFirstPicture === true });
}
export function directorNarrativeDirectionMessages(project, allocation, index, previousShots = [], options = {}) {
  if (!options.schedule) throw new TypeError('Allocate this shot’s complete source timing before writing its detailed direction.');
  const { input, context } = narrativeDirectionBasis(project, allocation, index, previousShots, options);
  const messages = directorShotTimelineMessages(input, { context, correction: options.correction, schedule: options.schedule, deferFirstPicture: options.deferFirstPicture === true });
  const physicalRenderingInstruction = 'Film the accepted CURRENT.fixedSchedule performances and their complete progression from ready-to-act START through completed result. Choose camera and sound that show those actions and states. Film identities and fixed set supply appearance and geometry. Full human directions and currentAuthoredShot remain authoritative.';
  messages[0].content = input.creativeSourceTiming ? messages[0].content + ' ' + physicalRenderingInstruction
    : physicalRenderingInstruction + ' ' + messages[0].content;
  return creativeTranslationMessages(messages);
}
export function directorNarrativeDirectionScope(project, allocation, index, previousShots = [], options = {}) {
  const { input, context } = narrativeDirectionBasis(project, allocation, index, previousShots, options);
  return scopeFor(directorNarrativeDirectionSchema(project, allocation, index, previousShots, options),
    directorNarrativeDirectionMessages(project, allocation, index, previousShots, options), { maxTokens: directorShotTimelineOutputBudget(input, options), ...options,
      nativeAdmissionScope: Boolean(context.productionTimingAuthority),
      ...(context.productionTimingAuthority ? { shareExactSegments: true, minimumStringLength: 24 } : {}) });
}
export function normalizeDirectorNarrativeCameraDirection(value, project, allocation, index, previousShots = [], options = {}) {
  if (!options.schedule) throw new TypeError('Accept the complete source timing and physical staging before selecting its camera.');
  const { input, context } = narrativeDirectionBasis(project, allocation, index, previousShots, options);
  validateLocalAiOutput(value, directorShotTimelineSchema(input, { schedule: options.schedule, context, deferFirstPicture: true }));
  normalizeDirectorShotTimeline(value, input, { context, schedule: options.schedule, deferFirstPicture: true });
  return clone(value);
}
const firstPictureOutputSchema = () => record({ firstPicture: { type: 'string', minLength: 1,
  maxLength: DIRECTOR_FIRST_PICTURE_MAX_LENGTH, pattern: '^[^\\x00-\\x1f]{1,' + DIRECTOR_FIRST_PICTURE_MAX_LENGTH + '}$' } });
function firstPictureContext(project, allocation, index, previousShots, options) {
  const { input, context, story, slot, group } = narrativeDirectionBasis(project, allocation, index, previousShots, options);
  const direction = normalizeDirectorNarrativeCameraDirection(options.direction, project, allocation, index, previousShots, options);
  const directed = normalizeDirectorShotTimeline(direction, input, { context, schedule: options.schedule, deferFirstPicture: true });
  const openingCamera = directed.timeline.segments[0].camera;
  const visibleStartIds = openingCamera.framedActorIds.filter(id => directed.timeline.opening.actors[id]?.presence === 'in-scene');
  const visibleStartActors = visibleStartIds.map(id => {
    const state = directed.timeline.opening.actors[id], actor = story.characters.find(item => item.id === id);
    if (!state || state.presence !== 'in-scene' || !actor) throw invalid('Compose the first picture from the accepted camera-visible physical START.');
    return { id, ...Object.fromEntries(['name', 'appearance', 'description'].filter(key => actor[key] !== undefined).map(key => [key, clone(actor[key])])),
      physicalStart: clone(state) };
  });
  const framedProps = new Set(openingCamera.framedPropIds || []);
  const visibleStartProps = directed.timeline.opening.props.filter(prop => framedProps.has(prop.id) && prop.exists && prop.visibility === 'visible').map(prop => ({
      ...Object.fromEntries(['id', 'description', 'kind'].filter(key => group.props.find(item => item.id === prop.id)?.[key] !== undefined)
        .map(key => [key, clone(group.props.find(item => item.id === prop.id)[key])])), physicalStart: clone(prop) }));
  // This is a lossless provenance-bounded picture projection. The whole
  // screenplay, world, invisible actor inventory and END windows remain in
  // their original stored/review authority; they are not still-image material.
  return { version: 1, shotId: slot.id, instantSeconds: 0,
    acceptedCamera: { shotSize: openingCamera.shotSize, angle: openingCamera.angle, framedActorIds: clone(visibleStartIds),
      ...(openingCamera.framedPropIds ? { framedPropIds: clone(openingCamera.framedPropIds) } : {}) },
    visibleStartActors, visibleStartProps, location: clone(context.location), visualStyle: project.style || '',
    currentSource: clone(context.currentScreenplayRange),
    humanAuthority: clone(context.authority),
    ...(context.humanEventDirections ? { humanEventDirections: clone(context.humanEventDirections) } : {}),
    ...(context.currentAuthoredShot ? { currentAuthoredShot: clone(context.currentAuthoredShot) } : {}),
    ...(context.previousAuthoredShot ? { previousAuthoredShot: clone(context.previousAuthoredShot) } : {}) };
}
export function directorNarrativeFirstPictureProjection(project, allocation, index, previousShots = [], options = {}) {
  // An archived/author-aware camera without an explicit object crop cannot
  // prove which scene objects belong in its picture. Leave that old route
  // intact rather than treating scene visibility as an all-object framing.
  if (!Array.isArray(options.direction?.windows?.[0]?.camera?.framedPropIds)) return null;
  const current = firstPictureContext(project, allocation, index, previousShots, options);
  const story = storyOf(project), human = current.humanAuthority;
  // Literal authored picture/direction remains on the existing author-aware
  // path. This renderer owns only an automatic camera-visible physical START;
  // it neither interprets an authored screenplay nor approves its meaning.
  if (!directorProductionSourceCurrent(story) || story.manualStoryEdit || human.script?.trim()
    || human.idea?.trim() || human.creativeOutline || human.comments?.length
    || current.humanEventDirections || current.currentAuthoredShot || current.previousAuthoredShot) return null;
  const label = id => story.characters.find(actor => actor.id === id)?.name || id;
  const camera = `${current.acceptedCamera.shotSize}, ${current.acceptedCamera.angle} still at clip time zero.`;
  const location = [current.location.name, current.location.description].filter(value => typeof value === 'string' && value.length)
    .join(': ');
  const actors = current.visibleStartActors.map(actor => {
    const state = actor.physicalStart;
    const identity = [actor.name || actor.id, actor.appearance]
      .filter(value => typeof value === 'string' && value.length).join('; ');
    return `${identity}, at ${state.position}, body facing ${state.facing}, with motion ${state.travel} and pose ${state.pose}.`;
  });
  const props = current.visibleStartProps.map(prop => {
    const state = prop.physicalStart;
    return `${prop.description || prop.id}: ${state.location}${state.ownerId ? `; physically held/carried/worn by ${label(state.ownerId)}` : '; resting independently'}.`;
  });
  const parts = [camera, ...(location ? [`Setting context (crop may omit background details): ${location}.`] : []), ...actors, ...props,
    ...(current.visualStyle ? [`Visual style: ${current.visualStyle}.`] : [])];
  const firstPicture = parts.join(' ');
  if (firstPicture.length > DIRECTOR_FIRST_PICTURE_MAX_LENGTH) throw Object.assign(new Error(
    `The complete camera-visible physical START needs ${firstPicture.length} characters; its ${DIRECTOR_FIRST_PICTURE_MAX_LENGTH}-character first-picture capacity cannot retain every visible fact. Nothing was truncated.`),
  { statusCode: 422, code: 'director_first_picture_projection_too_large', characters: firstPicture.length,
    maxCharacters: DIRECTOR_FIRST_PICTURE_MAX_LENGTH, contributions: { camera: camera.length, location: location.length,
      actors: actors.map((text, number) => ({ id: current.visibleStartActors[number].id, characters: text.length })),
      props: props.map((text, number) => ({ id: current.visibleStartProps[number].id, characters: text.length })), style: current.visualStyle.length } });
  const projected = { firstPicture };
  validateLocalAiOutput(projected, firstPictureOutputSchema());
  return projected;
}
export function directorNarrativeFirstPictureScope(project, allocation, index, previousShots = [], options = {}) {
  const current = firstPictureContext(project, allocation, index, previousShots, options);
  const messages = [{ role: 'system', content: `Render the accepted camera composition as one concise positive natural English firstPicture, directly usable for a single still image at clip time zero. Write one complete paragraph within ${DIRECTOR_FIRST_PICTURE_MAX_LENGTH} characters; state each visible fact once and use only as much prose as the composition needs. CURRENT.acceptedCamera and visibleStartActors are the already selected pictured cast and ready-to-act START. Describe their exact appearance, placement, posture, gaze and contact within that crop; an empty pictured cast describes the setting. CURRENT.currentSource is the complete unchanged allocated screenplay range with source offsets: use its opening visual conditions for place, time, light, weather, palette and static features, before its performed action and later result. HumanAuthority and authored directions remain exact authority. Describe this one instant in fluent scene prose with the selected size and angle, preserving human-requested visible lettering. The camera choice and physical START are already accepted; this call renders their picture and does not choose new cast, actions or a later endpoint. Return only a JSON object containing the single firstPicture string field. Capacity is a ceiling, not a target.` },
    { role: 'user', content: JSON.stringify({ CURRENT: current, ...(options.correction ? { correction: options.correction } : {}) }) }];
  return scopeFor(firstPictureOutputSchema(), messages, { maxTokens: 768, ...options, literalFields: ['CURRENT'] });
}
export function normalizeDirectorNarrativeFirstPicture(value, project, allocation, index, previousShots = [], options = {}) {
  validateLocalAiOutput(value, firstPictureOutputSchema());
  firstPictureContext(project, allocation, index, previousShots, options);
  return normalizeDirectorNarrativeDirection({ ...clone(options.direction), firstPicture: value.firstPicture }, project, allocation, index, previousShots, options);
}
export function normalizeDirectorNarrativeDirection(value, project, allocation, index, previousShots = [], options = {}) {
  if (!options.schedule) throw new TypeError('Allocate this shot’s complete source timing before writing its detailed direction.');
  const { input, context, story, slot, beat, group } = narrativeDirectionBasis(project, allocation, index, previousShots, options);
  validateLocalAiOutput(value, directorShotTimelineSchema(input, { schedule: options.schedule, context }));
  const directed = normalizeDirectorShotTimeline(value, input, { context, schedule: options.schedule });
  const prior = previousShots.at(-1), sameSet = prior?.continuity?.groupId === group.id;
  const transitionReason = !prior ? '' : !sameSet ? 'Cut to the current physical set and direct its allocated event.'
    : directed.connection === 'continue' ? 'Continue the timed event from the preceding endpoint in the same physical set.'
      : 'Cut to the current view while retaining the preceding physical endpoint.';
  // The pure timeline has already checked every keyed identity and presence.
  // A participant can enter, speak and leave within the clip without existing
  // at either physical boundary; retain that actual timed participation.
  const characterIds = directorTimedParticipantIds(directed.timeline);
  let continuity;
  try { continuity = normalizeDirectorShotContinuity({ groupId: group.id, ...directed.continuity, transitionReason },
    { beatId: beat.id, locationId: beat.locationId, characterIds }, story,
    { output: true, previousShot: prior, verifiedTimedParticipantIds: characterIds, verifiedTimedStart: directed.continuity.start,
      sourceOwnedPropPresence: input.sourceOwnedPropPresence === true }); }
  catch (error) { throw invalid(error.message); }
  const shot = composeNarrativeShot(directed.camera, { shotId: slot.id, beatId: beat.id, locationId: beat.locationId,
    connection: directed.connection, continuity, sound: directed.sound,
    verifiedTimedParticipantIds: characterIds, verifiedTimedStart: directed.continuity.start,
    sourceOwnedPropPresence: input.sourceOwnedPropPresence === true }, project, allocation, index, previousShots);
  shot.timeline = clone(directed.timeline);
  shot.timelineProvenance = directorTimelineProvenance(shot, { authorityDigest: directorTimelineAuthorityDigest(project, shot) });
  shot.prompt = directorStructuredShotPrompt(shot, story, { style: project.style || '', noSpeech: directorNoSpeech(project),
    audioEnabled: project.videoSettings?.generateAudio !== false, finalOutcome: index === allocation.shots.length - 1 ? story.endingPrompt : '' });
  directorText(shot.prompt, 16000, 'complete compiled timed shot prompt', true, true);
  shot.promptProvenance = directorPromptProvenance(beat.description, shot.prompt);
  shot.cameraAuthority = directorAutomaticCameraAuthority(project, shot);
  return shot;
}

function normalizeNarrativePhysicalCore(value, project, allocation, index, previousShots) {
  const story = storyOf(project), slot = slotAt(allocation, index); completePrevious(allocation, index, previousShots);
  const beat = story.beats.find(event => event.id === slot.beatId);
  const group = story.continuity.groups.find(item => item.id === beat.groupId), previous = previousShots.at(-1);
  // The trusted compiler owns first prop states and subsequent same-set START
  // inheritance. Do not require the writer to echo those app-owned strings;
  // it still must return known complete typed rows and its explicit END.
  if (previous && previous.continuity?.groupId !== group.id && value.connection === 'continue')
    throw invalid('Continuous video requires the same prepared physical set as the preceding endpoint; use a cut for a new set.');
  const starting = narrativeStartingState(story, beat, previous), start = clone(starting.state);
  if (!starting.inherited) start.actors = clone(value.continuity.openingActors);
  const end = clone(start), delta = value.continuity.endDelta;
  const applyChanges = (rows, changes, label, fields) => {
    const seen = new Set();
    for (const change of changes) {
      if (seen.has(change.id) || Object.keys(change).length === 1) throw invalid('Return one meaningful typed change per ' + label + ' ID, or omit an unchanged row.');
      seen.add(change.id);
      const existing = rows.find(row => row.id === change.id);
      if (existing) Object.assign(existing, clone(change));
      else {
        if (label !== 'actor' || fields.some(field => !Object.hasOwn(change, field))) throw invalid('A newly visible actor needs its complete position, facing, travel and pose.');
        rows.push(clone(change));
      }
    }
  };
  if (delta.removedActorIds.some(id => !end.actors.some(actor => actor.id === id) || delta.actorChanges.some(change => change.id === id)))
    throw invalid('Remove only an existing opening actor, without also returning a changed row for that removed identity.');
  end.actors = end.actors.filter(actor => !delta.removedActorIds.includes(actor.id));
  applyChanges(end.actors, delta.actorChanges, 'actor', ['position', 'facing', 'travel', 'pose']);
  applyChanges(end.props, delta.propChanges, 'prop', []);
  // This is auxiliary app metadata, not a new action or authored screenplay.
  // Its exact facts are already known from the chosen connection and groups;
  // free model prose must not block an otherwise valid staging answer.
  const sameSet = previous?.continuity?.groupId === group.id;
  const transitionReason = !previous ? '' : !sameSet ? 'Cut to the current physical set and begin its allocated event.'
    : value.connection === 'continue' ? 'Continue from the preceding endpoint in the same physical set.'
      : 'Cut to the current view in the same physical set, preserving the preceding endpoint.';
  const complete = { groupId: value.continuity.groupId, start, end, transitionReason };
  const rawCharacterIds = [...new Set([...start.actors, ...end.actors].map(actor => actor.id))];
  let continuity;
  try { continuity = normalizeDirectorShotContinuity(complete, { beatId: slot.beatId, locationId: beat.locationId, characterIds: rawCharacterIds },
    story, { output: true, previousShot: previous }); }
  catch (error) { throw invalid(error.message); }
  return { shotId: slot.id, beatId: slot.beatId, locationId: beat.locationId, connection: value.connection, continuity, sound: clone(value.sound) };
}
function composeNarrativeShot(camera, physical, project, allocation, index, previousShots) {
  const story = storyOf(project), slot = slotAt(allocation, index), beat = story.beats.find(event => event.id === slot.beatId), continuity = physical.continuity;
  const characterIds = [...new Set([...continuity.start.actors, ...continuity.end.actors].map(actor => actor.id)
    .concat(physical.verifiedTimedParticipantIds || []))];
  const referenceIds = [...new Set([...story.characters.filter(actor => characterIds.includes(actor.id)),
    ...story.locations.filter(place => place.id === beat.locationId)].flatMap(entity => entity.referenceIds || []))];
  const item = { connection: physical.connection, sound: clone(physical.sound), camera: clone(camera), continuity: clone(continuity), id: slot.id, beatId: slot.beatId, locationId: beat.locationId, duration: slot.duration, characterIds, title: beat.title, action: beat.description,
    dialogue: clone(beat.dialogue || []),
    startState: directorContinuityStateText(continuity.start, { characterIds }),
    endState: directorContinuityStateText(continuity.end, { characterIds }),
    prompt: beat.description, description: beat.description, referenceIds };
  const shot = normalizeDirectorShots({ shots: [item] }, [slot], { language: project.language, authored: [project.idea || '', project.script || '', story.script].join('\n'),
    fixedDurations: true, first: index === 0, limits: { ...allocation.limits, noSpeech: directorNoSpeech(project), directorStyle: project.style || '', spokenLanguage: project.spokenLanguage || 'English',
      audioEnabled: project.videoSettings?.generateAudio !== false }, references: project.references || [], story, previousShot: previousShots.at(-1),
    endingPrompt: story.endingPrompt, finalShotId: allocation.shots.at(-1).id,
    verifiedTimedParticipantIds: new Map([[slot.id, physical.verifiedTimedParticipantIds || []]]),
    verifiedTimedStarts: new Map([[slot.id, physical.verifiedTimedStart]]),
    sourceOwnedPropPresence: new Map([[slot.id, physical.sourceOwnedPropPresence === true]]) }).shots[0];
  shot.cameraAuthority = directorAutomaticCameraAuthority(project, shot);
  return shot;
}

export function directorNarrativePlanRepair(project, plan, allocation) {
  if (plan.review?.status !== 'needs_changes') return undefined;
  const findings = (plan.review.issues || []).filter(issue => issue.severity === 'error');
  if (!findings.length) return undefined;
  const story = storyOf(project), indexOf = id => allocation.shots.findIndex(slot => slot.id === id);
  const affected = findings.flatMap(issue => (issue.shotIds || []).map(indexOf).filter(index => index >= 0));
  let startIndex = affected.length ? Math.min(...affected) : 0;
  const sourceParticipants = [];
  for (const index of affected) {
    const shot = plan.shots[index];
    const missing = [...new Set((shot.dialogue || []).map(line => line.characterId).filter(id => id && !shot.characterIds?.includes(id)))];
    for (const characterId of missing) {
      const first = allocation.shots.findIndex((slot, position) => position <= index
        && story.beats.find(event => event.id === slot.beatId)?.characterIds.includes(characterId));
      const firstIndex = first < 0 ? index : first;
      startIndex = Math.min(startIndex, firstIndex);
      const participant = { characterId, firstEventId: allocation.shots[firstIndex].beatId, firstShotId: allocation.shots[firstIndex].id };
      if (!sourceParticipants.some(item => item.characterId === characterId)) sourceParticipants.push(participant);
    }
  }
  return { source: 'automatic-preproduction-repair', startIndex, firstAffectedShotId: allocation.shots[startIndex].id,
    findings: clone(findings), sourceParticipants, failedContracts: clone(plan.shots.slice(startIndex)) };
}

export function directorNarrativePlanReview(project, plan, allocation) {
  const issues = directorDeterministicReview(project, plan);
  const add = (message, shotIds = []) => issues.push({ id: 'narrative_contract_' + issues.length, severity: 'error', category: 'coverage', message, shotIds,
    suggestion: 'Keep the app-owned complete storyboard allocation and structured shot directions.' });
  if (plan.shots.length !== allocation.shots.length) add('The executable plan does not contain every allocated storyboard shot.');
  allocation.shots.forEach((slot, index) => {
    const shot = plan.shots[index];
    if (!shot || shot.id !== slot.id || shot.beatId !== slot.beatId || shot.duration !== slot.duration) add('A storyboard identity, event or allocated duration changed.', shot ? [shot.id] : []);
    if (shot && (!shot.camera || !shot.sound || !Array.isArray(shot.dialogue))) add('A shot lacks its camera, dialogue or sound contract.', [shot.id]);
  });
  return { status: issues.some(issue => issue.severity === 'error') ? 'needs_changes' : 'passed', scope: 'preproduction-contract',
    semanticApproval: false, basis: 'Application checks allocated timing/order, known identities, complete direction fields and exact endpoint inheritance. Actual visual/cinematic quality requires generation and pixel review.',
    summary: issues.length ? 'The storyboard has structural findings to address.' : 'The complete storyboard contract is ready for actual production and visual checking.',
    issues, planFingerprint: directorPlanFingerprint(plan), allocationFingerprint: hash(allocation) };
}
