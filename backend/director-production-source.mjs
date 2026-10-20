import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

const clone = value => structuredClone(value);
const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const hash = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const scriptHash = text => createHash('sha256').update(text).digest('hex');
const reviewedSnapshots = new WeakMap();

function freezeSnapshot(value, seen = new WeakSet()) {
  if (!value || typeof value !== 'object' || seen.has(value)) return value;
  if (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)
    throw new TypeError('A reviewed production snapshot must contain plain project records.');
  seen.add(value);
  for (const item of Object.values(value)) freezeSnapshot(item, seen);
  return Object.freeze(value);
}

// One synchronous read owns one isolated, recursively immutable project. Nested
// reads share only this live private scope; its disposal revokes all reuse even
// when a frozen snapshot escapes. Mutable callers and later reads always clone.
export function directorWithReviewedProductionSnapshot(project, operation) {
  if (typeof operation !== 'function') throw new TypeError('Compile a reviewed production snapshot synchronously.');
  const nested = reviewedSnapshots.has(project), snapshot = nested ? project : freezeSnapshot(clone(project));
  if (!nested) reviewedSnapshots.set(snapshot, { reviews: new Map(), reads: new Map() });
  try {
    const result = operation(snapshot);
    if (result && typeof result.then === 'function') throw new TypeError('A reviewed production snapshot scope must be synchronous.');
    return result;
  } finally {
    if (!nested) reviewedSnapshots.delete(snapshot);
  }
}

const plainRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
function productionReadProject(project) {
  if (!plainRecord(project)) return project;
  const { productionHistory: _productionHistory, ...source } = project;
  if (!plainRecord(project.execution)) return source;
  const execution = Object.fromEntries(['sourceExecutionProjections', 'shots']
    .filter(key => Object.hasOwn(project.execution, key)).map(key => [key, project.execution[key]]));
  if (Array.isArray(execution.shots)) execution.shots = execution.shots.map(shot => plainRecord(shot)
    ? Object.fromEntries(['id', 'promptId', 'status'].filter(key => Object.hasOwn(shot, key)).map(key => [key, shot[key]]))
    : shot);
  return { ...source, execution };
}

// Only the known pure production-read callbacks use this input view. Their
// execution dependencies are the complete projection receipts and ordered
// endpoint identity/status links; actual video/take history arrives separately
// as record/video arguments. Archived productionHistory is consumed by the
// production driver, never these pure reads. Preserve every other top-level
// field, source and current proof. The generic snapshot contract is unchanged.
export function directorWithProductionReadSnapshot(project, operation) {
  return directorWithReviewedProductionSnapshot(reviewedSnapshots.has(project) ? project : productionReadProject(project), operation);
}

// Only pure project-derived reads use this helper. Distinct read functions keep
// independent entries, and a clone on every return prevents caller mutation of
// the cached value. No result or approval survives the enclosing sync read.
export function directorProductionSnapshotRead(project, read) {
  if (typeof read !== 'function') throw new TypeError('Read a production snapshot synchronously.');
  const scope = reviewedSnapshots.get(project);
  if (scope?.reads.has(read)) return clone(scope.reads.get(read));
  const result = read(project);
  if (result && typeof result.then === 'function') throw new TypeError('A production snapshot read must be synchronous.');
  if (!scope) return result;
  const saved = freezeSnapshot(clone(result));
  scope.reads.set(read, saved);
  return clone(saved);
}
const originalStory = story => ({ ...Object.fromEntries(['title', 'synopsis', 'bible', 'script', 'endingPrompt']
  .filter(key => story?.[key] !== undefined).map(key => [key, clone(story[key])])),
  characters: (story?.characters || []).map(actor => Object.fromEntries(['id', 'name', 'appearance', 'referenceIds']
    .filter(key => actor[key] !== undefined).map(key => [key, clone(actor[key])]))),
  locations: (story?.locations || []).map(place => Object.fromEntries(['id', 'name', 'description', 'referenceIds']
    .filter(key => place[key] !== undefined).map(key => [key, clone(place[key])]))),
});
const humanInput = project => ({ ...Object.fromEntries(['idea', 'script', 'style', 'language', 'spokenLanguage', 'targetSeconds']
  .map(key => [key, project?.[key] ?? ''])),
  references: (project?.references || []).map(reference => Object.fromEntries(['id', 'sourceId', 'sha256', 'role', 'label', 'description', 'notes']
    .filter(key => reference[key] !== undefined).map(key => [key, clone(reference[key])]))),
  comments: (project?.comments || []).map(comment => Object.fromEntries(['id', 'shotId', 'text']
    .filter(key => comment[key] !== undefined).map(key => [key, clone(comment[key])]))),
  audioEnabled: project?.videoSettings?.generateAudio !== false });

// This receipt proves exact source provenance, never semantic approval. The
// original story remains separate from the expanded production screenplay.
export function directorBuildProductionSource(project, allocation, events) {
  const story = project?.story;
  if (typeof story?.script !== 'string' || !Array.isArray(events) || events.length !== allocation?.shots?.length
    || !events.length || events.some((event, index) => event?.id !== allocation.shots[index].beatId
      || typeof event.description !== 'string' || !event.description.trim() || !Array.isArray(event.dialogue)))
    throw new TypeError('Build an expanded production source from every exact ordered timed event.');
  if (!Number.isFinite(allocation.targetSeconds) || allocation.targetSeconds <= 0
    || allocation.shots.some(slot => typeof slot.id !== 'string' || !slot.id || !Number.isFinite(slot.duration) || slot.duration <= 0)
    || new Set(allocation.shots.map(slot => slot.id)).size !== allocation.shots.length
    || new Set(events.map(event => event.id)).size !== events.length)
    throw new TypeError('Supply distinct timed production slots and a positive film duration.');
  let productionScript = '', elapsed = 0;
  const sourceRanges = events.map((event, index) => {
    const slot = allocation.shots[index], startOffset = productionScript.length;
    let sourceText = event.description;
    for (const line of event.dialogue) {
      const actor = story.characters?.find(actor => actor.id === line.characterId);
      if (typeof line.text !== 'string' || !line.text.trim() || line.characterId && !actor)
        throw new TypeError('Preserve complete production dialogue and its known speaker.');
      sourceText += '\n\n' + (actor?.name || 'NARRATOR') + '\n'
        + (line.delivery ? '(' + line.delivery + ')\n' : '') + line.text;
    }
    if (index < events.length - 1) sourceText += '\n\n';
    productionScript += sourceText;
    const startSeconds = elapsed; elapsed = Math.round((elapsed + slot.duration) * 100) / 100;
    return { shotId: slot.id, eventId: event.id, mode: 'temporal-source-coverage', source: 'expanded-shot-plan',
      startSeconds, endSeconds: elapsed, duration: slot.duration,
      startFraction: startSeconds / allocation.targetSeconds, endFraction: elapsed / allocation.targetSeconds,
      startOffset, endOffset: productionScript.length, sourceText };
  });
  const productionSource = { version: 1, source: 'expanded-shot-plan', offsetUnit: 'utf16-code-unit',
    storyScriptDigest: scriptHash(story.script), storyAuthorityDigest: hash(originalStory(story)), scriptDigest: scriptHash(productionScript), eventsDigest: hash(events),
    rangesDigest: hash(sourceRanges), targetSeconds: allocation.targetSeconds, humanInputDigest: hash(humanInput(project)) };
  if (Math.abs(elapsed - allocation.targetSeconds) > 0.01) throw new TypeError('Expanded production slots must cover the complete target duration.');
  productionSource.provenanceDigest = hash(productionSource);
  return { productionScript, productionSource, sourceRanges };
}

export function directorProductionSourceCurrent(story) {
  const source = story?.storyboard?.productionSource, ranges = story?.storyboard?.sourceRanges;
  if (source?.version !== 1 || source.source !== 'expanded-shot-plan' || typeof story?.productionScript !== 'string'
    || typeof story.script !== 'string' || !Array.isArray(ranges) || !ranges.length
    || !Array.isArray(story.storyboard.generatedEvents)
    || !Array.isArray(story.characters) || !Array.isArray(story.locations)
    || story.characters.some(actor => !actor || typeof actor !== 'object')
    || story.locations.some(place => !place || typeof place !== 'object')
    || ranges.some(range => !range || typeof range !== 'object')
    || story.storyboard.generatedEvents.some(event => !event || typeof event !== 'object')) return false;
  const { provenanceDigest, ...receipt } = source;
  if (provenanceDigest !== hash(receipt) || source.storyScriptDigest !== scriptHash(story.script)
    || source.storyAuthorityDigest !== hash(originalStory(story))
    || source.scriptDigest !== scriptHash(story.productionScript) || source.eventsDigest !== hash(story.storyboard.generatedEvents)
    || source.rangesDigest !== hash(ranges) || ranges.length !== story.storyboard.generatedEvents.length) return false;
  let cursor = 0;
  return ranges.every((range, index) => {
    const valid = range.eventId === story.storyboard.generatedEvents[index].id && range.startOffset === cursor
      && Number.isSafeInteger(range.endOffset) && range.endOffset > cursor
      && story.productionScript.slice(cursor, range.endOffset) === range.sourceText;
    cursor = range.endOffset;
    return valid;
  }) && cursor === story.productionScript.length;
}

export function directorProductionSourceText(story) {
  return directorProductionSourceCurrent(story) ? story.productionScript : story?.script;
}
export function directorProductionSourceRange(story, { shotId, eventId } = {}) {
  if (!directorProductionSourceCurrent(story)) return null;
  const range = story.storyboard.sourceRanges.find(range => (!shotId || range.shotId === shotId)
    && (!eventId || range.eventId === eventId));
  return range ? clone(range) : null;
}
export function directorProductionSourceAuthority(project, shot) {
  const story = project?.story, range = directorProductionSourceRange(story, { shotId: shot?.id, eventId: shot?.beatId });
  const event = Array.isArray(story?.beats) && story.beats.find(event => event?.id === range?.eventId);
  if (!range || !event || typeof event.description !== 'string' || !Array.isArray(event.dialogue)
    || story.storyboard.productionSource.humanInputDigest !== hash(humanInput(project))
    || story.storyboard.productionSource.targetSeconds !== project.targetSeconds) return null;
  return { version: 1, source: 'expanded-shot-plan', originalStory: story.script, productionScript: story.productionScript,
    sourcePassage: range.sourceText, sourceRange: range, event: clone(event),
    provenanceDigest: story.storyboard.productionSource.provenanceDigest };
}

// Explicit verifier injection prevents source/timeline/review import cycles.
// A stored expanded source, or one checkpoint pass, is never full approval.
export function directorReviewedProductionAuthority(project, shot, { reviewCurrent } = {}) {
  if (typeof reviewCurrent !== 'function') return null;
  const receipt = project?.planSemanticReview;
  if (receipt?.version !== 2 || receipt.scope !== 'whole-plan-preproduction' || receipt.status !== 'passed') return null;
  const scope = reviewedSnapshots.get(project);
  let current;
  if (scope?.reviews.has(reviewCurrent)) current = scope.reviews.get(reviewCurrent);
  else {
    current = reviewCurrent(project, receipt) === true;
    scope?.reviews.set(reviewCurrent, current);
  }
  if (!current) return null;
  const saved = project.plan?.shots?.find(saved => saved.id === shot?.id);
  if (!saved || !isDeepStrictEqual(saved, shot)) return null;
  const authority = directorProductionSourceAuthority(project, saved);
  return authority ? { ...authority, shot: clone(saved), reviewFingerprint: receipt.inputFingerprint } : null;
}
