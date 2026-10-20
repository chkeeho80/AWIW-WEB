import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { validateLocalAiOutput } from './local-ai-runtime.mjs';
import { directorNarrativeSourceContract } from './director-narrative-source.mjs';
import { directorNoSpeech } from './director-shot-contract.mjs';
import { directorGeneratedStorySourceCurrent } from './director-story.mjs';
import { packDirectorNarrativePlanFacts, unpackDirectorNarrativePlanFacts } from './director-narrative-plan.mjs';

const clone = value => structuredClone(value);
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const record = properties => ({ type: 'object', additionalProperties: false, properties, required: Object.keys(properties) });
const text = maxLength => ({ type: 'string', minLength: 1, maxLength });
const optionalText = maxLength => ({ type: 'string', maxLength });
const choice = values => ({ type: 'string', enum: values });
const invalid = message => Object.assign(new Error(message), {
  statusCode: 422, retryableOutput: true, code: 'director_film_progression_invalid',
});
const MEANING_REVIEW_VERSION = 13;
const NATIVE_OUTPUT_LIMIT = 4096;
// Match the existing local runtime wire-schema guard when selecting a repair
// page. A fitting token estimate cannot admit an oversized JSON schema.
const NATIVE_SCHEMA_CHARACTER_LIMIT = 16384;
// A copied original line is not new dialogue, even when formatting adds spaces
// or line breaks. Keep words, case and punctuation exact: this is a transport
// identity check, not an interpretation or deletion of authored speech.
const speechTextIdentity = value => value.trim().replace(/\s+/gu, ' ');
const hasText = value => typeof value === 'string' && value.trim().length > 0;

// Native pattern grammars operate on the JSON wire characters, not decoded
// string escapes. Only newly invented automatic speech uses this one-line
// alphabet; every original occurrence is restored verbatim through ownership.
const newSpeechExcluded = '"\\\\\\x00-\\x1F\\x7F-\\x9F\\u2028\\u2029';
const newSpeechCharacter = `[^${newSpeechExcluded}]`;
const newSpeechAlphabet = new RegExp(`^${newSpeechCharacter}+$`, 'u');
const patternLiteral = value => value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
const patternClassLiteral = value => value.replace(/[\[\]\\-]/gu, '\\$&');

// A positive finite-language complement uses only native-supported character
// classes, alternatives and repetition, never unsupported not/lookaround.
// Duplicate words share this transport trie, not their distinct source owners.
export function directorNewSpeechPattern(sourceSpeech) {
  const root = { terminal: false, children: new Map() };
  for (const value of new Set(sourceSpeech.map(line => line.text))) {
    if (typeof value !== 'string' || value.length > 180 || !newSpeechAlphabet.test(value)) continue;
    let node = root;
    for (const character of value) {
      if (!node.children.has(character)) node.children.set(character, { terminal: false, children: new Map() });
      node = node.children.get(character);
    }
    node.terminal = true;
  }
  const tail = (minimum, maximum) => maximum === 0 ? '' : `${newSpeechCharacter}{${minimum},${maximum}}`;
  const flat = (node, depth, prefix = '') => {
    const alternatives = [];
    if (!node.terminal) alternatives.push(prefix);
    if (depth < 180) alternatives.push(prefix + `[^${newSpeechExcluded}${[...node.children.keys()].map(patternClassLiteral).join('')}]` + tail(0, 179 - depth));
    for (const [character, child] of node.children) alternatives.push(...flat(child, depth + 1, prefix + patternLiteral(character)));
    return alternatives;
  };
  const branch = (node, depth) => {
    if (!node.children.size) return tail(node.terminal ? 1 : 0, 180 - depth);
    // Keep group nesting below the pinned converter's depth limit, even for
    // long source speech. Flattening preserves the same exact language.
    if (depth === 64) return `(?:${flat(node, depth).join('|')})`;
    const alternatives = [`[^${newSpeechExcluded}${[...node.children.keys()].map(patternClassLiteral).join('')}]` + tail(0, 179 - depth),
      ...[...node.children].map(([character, child]) => patternLiteral(character) + branch(child, depth + 1))];
    // An empty alternate expresses a permitted proper prefix exactly. Unlike
    // quantifying the complete subtree with ?, it does not multiply all of
    // that subtree's bounded tail rules in the native GBNF parser.
    if (!node.terminal && depth) alternatives.unshift('');
    return `(?:${alternatives.join('|')})`;
  };
  return root.children.size ? `^${branch(root, 0)}$` : `^${tail(1, 180)}$`;
}

// This is a narrow wire repair of an AI proposal, never an interpretation of a
// human request to repeat speech. Unknown or edited source stays strict.
function sourceEchoReassociationAllowed(project, story, humanEventDirections) {
  return directorGeneratedStorySourceCurrent(project, story) && !story.manualStoryEdit && !humanEventDirections
    && !['idea', 'script', 'style'].some(key => hasText(project[key]))
    && !(project.comments || []).length && !project.creativeOutline
    && !(project.references || []).some(reference => hasText(reference.description) || hasText(reference.notes));
}

// The map is a creative proposal. Its fingerprint establishes which complete
// story and human directions it expanded, never that its meaning was approved.
function inputs(project, allocation) {
  const story = project?.story;
  if (typeof story?.script !== 'string' || !story.script.trim()
    || !Array.isArray(story.characters) || !Array.isArray(story.locations)
    || !Array.isArray(allocation?.shots) || !allocation.shots.length)
    throw new TypeError('Supply the complete original story, cast, places and allocated film slots.');
  const actorIds = story.characters.map(actor => actor.id), locationIds = story.locations.map(place => place.id);
  if (actorIds.some(id => typeof id !== 'string' || !id) || new Set(actorIds).size !== actorIds.length
    || locationIds.some(id => typeof id !== 'string' || !id) || new Set(locationIds).size !== locationIds.length)
    throw new TypeError('Film cast and place IDs must be unique registered strings.');
  let elapsed = 0;
  const slots = allocation.shots.map(slot => {
    if (typeof slot.id !== 'string' || !slot.id || typeof slot.beatId !== 'string' || !slot.beatId
      || !Number.isFinite(slot.duration) || slot.duration <= 0
      || !Number.isFinite(slot.startSeconds) || !Number.isFinite(slot.endSeconds)
      || Math.abs(slot.startSeconds - elapsed) > 0.01
      || Math.abs(slot.endSeconds - slot.startSeconds - slot.duration) > 0.01)
      throw new TypeError('Provide app-allocated contiguous timed slots in their original order.');
    elapsed = slot.endSeconds;
    return { shotId: slot.id, eventId: slot.beatId, duration: slot.duration,
      startSeconds: slot.startSeconds, endSeconds: slot.endSeconds };
  });
  if (new Set(slots.map(slot => slot.shotId)).size !== slots.length
    || new Set(slots.map(slot => slot.eventId)).size !== slots.length)
    throw new TypeError('Each allocated film slot needs its own shot and event ID.');
  if (Number.isFinite(project.targetSeconds) && Math.abs(project.targetSeconds - elapsed) > 0.01)
    throw new TypeError('Allocate the complete requested film duration before writing its progression.');
  const originalStory = Object.fromEntries(['title', 'synopsis', 'bible', 'script', 'endingPrompt', 'characters', 'locations']
    .filter(key => story[key] !== undefined).map(key => [key, clone(story[key])]));
  const userAuthority = Object.fromEntries(['idea', 'script', 'style', 'language', 'spokenLanguage', 'references',
    'referenceAnalysis', 'creativeOutline', 'comments'].filter(key => project[key] !== undefined).map(key => [key, clone(project[key])]));
  const generated = story.storyboard?.generatedEvents;
  let humanEventDirections;
  if (Array.isArray(generated)) {
    const events = (story.beats || []).filter(event => !generated.some(original => original.id === event.id && isDeepStrictEqual(original, event)));
    const removedEventIds = generated.filter(original => !story.beats?.some(event => event.id === original.id)).map(event => event.id);
    if (events.length || removedEventIds.length) humanEventDirections = { events: clone(events), removedEventIds };
  } else if (story.pipeline === 'narrative-first-v1' && !story.storyboard) {
    const events = (story.beats || []).filter(event => event.id !== 'narrative_whole');
    if (events.length) humanEventDirections = { events: clone(events), removedEventIds: [] };
  } else if ((story.beats || []).length || story.continuity) {
    // Unknown provenance cannot silently discard authored or historical data.
    humanEventDirections = { provenanceUnknown: true, events: clone(story.beats || []),
      ...(story.continuity ? { preparedStaging: clone(story.continuity) } : {}) };
  }
  const sourceSpeech = directorNarrativeSourceContract({ ...project, story: { ...story, productionScript: undefined } },
    { mode: 'whole-story-progression', startOffset: 0, endOffset: story.script.length, sourceText: story.script },
    { compilerAllowed: false }).utterances.map((line, sourceIndex) => ({ sourceIndex, source: 'original-story', ...clone(line) }));
  const authority = { originalStory, userAuthority, ...(humanEventDirections ? { humanEventDirections } : {}),
    slots, sourceSpeech, spokenLanguage: project.spokenLanguage || 'English', noSpeech: directorNoSpeech(project) };
  return { ...authority, actorIds, locationIds, inputFingerprint: digest(authority),
    sourceEchoReassociationAllowed: sourceEchoReassociationAllowed(project, story, humanEventDirections) };
}

function entrySchema(data, slots, nativeProposal = false) {
  const speakerIds = ['', ...data.actorIds];
  return record({ eventId: choice(slots.map(slot => slot.eventId)),
    incoming: { ...text(220), description: 'The ready-to-act situation inherited from the preceding reached result.' },
    development: { ...text(440), description: 'One main filmable causal beat paced for this slot duration; compatible reactions and a clear transition develop that beat.' },
    result: { ...text(240), description: 'The actual reached situation from which the next allocated beat can begin.' },
    characterIds: { type: 'array', uniqueItems: true, maxItems: data.actorIds.length, items: choice(data.actorIds.length ? data.actorIds : ['']),
      description: 'All registered participants performing or receiving this event action or speech, including a participant referred to through an alias or pronoun. Visibility at time zero is directed later.' },
    locationId: { ...choice(data.locationIds.length ? data.locationIds : ['']), description: 'The enclosing setting of this current filming beat; subsequent settings can begin the next slot.' },
    newDialogue: { type: 'array', maxItems: data.noSpeech ? 0 : 2,
      description: 'Optional newly invented speech only. Original sourceSpeech is restored from speechOwnership; copying any original line here makes the entire proposal invalid.',
      items: record({ characterId: choice(speakerIds), text: { ...text(180),
        ...(nativeProposal ? { pattern: directorNewSpeechPattern(data.sourceSpeech) } : {}) }, delivery: optionalText(100) }) } });
}

function speechOwnershipSchema(data) {
  return record(Object.fromEntries(data.sourceSpeech.map(line => {
    const spoken = record({ usage: { enum: ['spoken'] }, eventId: choice(data.slots.map(slot => slot.eventId)),
      characterId: choice(line.characterId === null ? ['', ...data.actorIds] : [line.characterId]) });
    const context = record({ usage: { enum: ['context'] }, eventId: { type: 'null' }, characterId: { type: 'null' } });
    return [String(line.sourceIndex), { ...(data.noSpeech ? context : line.characterId !== null ? spoken : { oneOf: [spoken, context] }),
      description: `One ownership decision for original sourceIndex ${line.sourceIndex}, not a copied speech line.` }];
  })));
}

function repairSpeechOwnershipSchema(data, proposal, prefixLength) {
  const schema = speechOwnershipSchema(data), prefixIds = new Set(data.slots.slice(0, prefixLength).map(slot => slot.eventId));
  const editableIds = data.slots.slice(prefixLength).map(slot => slot.eventId);
  for (const line of data.sourceSpeech) {
    const key = String(line.sourceIndex), owner = proposal.speechOwnership[key], original = schema.properties[key];
    const branch = original.oneOf?.find(branch => branch.properties.usage.enum.includes(owner.usage)) ?? original;
    schema.properties[key] = { ...record({ ...clone(branch.properties),
      usage: choice([owner.usage]), characterId: owner.characterId === null ? { type: 'null' } : choice([owner.characterId]),
      eventId: owner.usage === 'context' ? { type: 'null' }
        : choice(prefixIds.has(owner.eventId) ? [owner.eventId] : editableIds) }), description: original.description };
  }
  return schema;
}

function proposalSchema(data, slots, count, writeOwnership, nativeProposal = false) {
  return record({ ...(writeOwnership ? { speechOwnership: speechOwnershipSchema(data) } : {}),
    entries: { type: 'array', minItems: count, maxItems: count, items: entrySchema(data, slots, nativeProposal) } });
}

const rawEntry = entry => Object.fromEntries(['eventId', 'incoming', 'development', 'result', 'characterIds',
  'locationId', 'newDialogue'].map(key => [key, clone(entry[key])]));

function ownershipAssignments(data, ownership, eventId) {
  return data.sourceSpeech.filter(line => ownership[String(line.sourceIndex)].usage === 'spoken'
    && ownership[String(line.sourceIndex)].eventId === eventId)
    .map(line => ({ sourceIndex: line.sourceIndex, characterId: ownership[String(line.sourceIndex)].characterId }));
}

function assertOwnershipOrder(data, ownership) {
  const indexOfEvent = new Map(data.slots.map((slot, index) => [slot.eventId, index]));
  let previousIndex = -1, previousSource;
  for (const line of data.sourceSpeech) {
    const owner = ownership[String(line.sourceIndex)];
    if (owner.usage !== 'spoken') continue;
    const index = indexOfEvent.get(owner.eventId);
    if (index < previousIndex) throw invalid(`Keep original speech occurrences in complete story order. sourceIndex ${line.sourceIndex} belongs to eventId ${JSON.stringify(owner.eventId)} before the owner of sourceIndex ${previousSource}. Return a corrected ownership map without changing source words.`);
    previousIndex = index; previousSource = line.sourceIndex;
  }
}

function assertPrefix(previous, data, allocation) {
  if (!previous) return [];
  if (!directorFilmProgressionCurrentFromData(previous, data, allocation))
    throw new TypeError('Provide the unchanged current progression prefix for this complete story and allocation.');
  return clone(previous.entries);
}

function normalizeWithData(value, data, { previousEntries = [], previousOwnership, previousEchoes = [], expectedCount, reassignSpeechOwnership = false, sourceRoleConfirmations } = {}) {
  const startIndex = previousEntries.length, count = value?.entries?.length;
  if (!Number.isSafeInteger(count) || count < 1 || startIndex + count > data.slots.length
    || expectedCount !== undefined && count !== expectedCount)
    throw invalid('Return one complete entry for every requested progression slot, in order.');
  const selected = data.slots.slice(startIndex, startIndex + count);
  const writeOwnership = previousOwnership === undefined || reassignSpeechOwnership;
  const schema = proposalSchema(data, selected, count, writeOwnership);
  try { validateLocalAiOutput(value, schema); }
  catch (error) { throw invalid(error.message); }
  const speechOwnership = clone(writeOwnership ? value.speechOwnership : previousOwnership);
  assertOwnershipOrder(data, speechOwnership);
  if (sourceRoleConfirmations) assertSourceRoleConfirmations(sourceRoleConfirmations, data, speechOwnership);
  if (previousOwnership && reassignSpeechOwnership) {
    const prefixIds = new Set(previousEntries.map(entry => entry.eventId));
    for (const line of data.sourceSpeech) {
      const key = String(line.sourceIndex), before = previousOwnership[key], after = speechOwnership[key];
      if ((prefixIds.has(before.eventId) || prefixIds.has(after.eventId)) && !isDeepStrictEqual(before, after))
        throw invalid(`Keep original speech occurrence ${line.sourceIndex}'s ownership exact when it affects an actual fixed progression prefix.`);
    }
  }
  const echoCounts = new Map();
  for (const entry of value.entries) for (const line of entry.newDialogue) {
    const originals = data.sourceSpeech.filter(original => speechTextIdentity(original.text) === speechTextIdentity(line.text));
    for (const original of originals) echoCounts.set(original.sourceIndex, (echoCounts.get(original.sourceIndex) || 0) + 1);
  }
  const sourceEchoReassociations = clone(previousEchoes);
  const entries = value.entries.map((entry, index) => {
    const slot = selected[index];
    if (entry.eventId !== slot.eventId) throw invalid('Keep the requested event IDs in exact allocated order.');
    for (const field of ['incoming', 'development', 'result'])
      if (!entry[field].trim()) throw invalid('Write a complete incoming situation, new development and reached result for each slot.');
    if (entry.newDialogue.some(line => !line.text.trim())) throw invalid('Write complete optional new spoken lines.');
    const newDialogue = [];
    for (const [lineIndex, line] of entry.newDialogue.entries()) {
      const originals = data.sourceSpeech.filter(original => speechTextIdentity(original.text) === speechTextIdentity(line.text));
      if (originals.length) {
        const original = originals.length === 1 ? originals[0] : null;
        const owner = original && speechOwnership[String(original.sourceIndex)];
        if (!data.sourceEchoReassociationAllowed || !original || line.text !== original.text
          || echoCounts.get(original.sourceIndex) !== 1 || owner.usage !== 'spoken'
          || owner.eventId !== entry.eventId || owner.characterId !== line.characterId || original.delivery !== line.delivery)
          throw invalid(`newDialogue[${lineIndex}] in eventId ${JSON.stringify(entry.eventId)} copies original sourceIndex ${originals.map(original => original.sourceIndex).join(', ')}. Keep those occurrences only in speechOwnership, with their exact source words restored by the app. Return the complete requested proposal with only genuinely new lines in newDialogue; preserve every original occurrence and ownership.`);
        sourceEchoReassociations.push({ version: 1, kind: 'same-event-source-speech-echo',
          entryIndex: startIndex + index, eventId: entry.eventId, newDialogueIndex: lineIndex,
          sourceIndex: original.sourceIndex, source: clone(original), owner: clone(owner), rawLine: clone(line),
          resolution: 'compiled-once-from-speechOwnership', semanticApproval: false, pixelApproval: false });
      } else newDialogue.push(clone(line));
    }
    const speechAssignments = ownershipAssignments(data, speechOwnership, entry.eventId);
    const dialogue = speechAssignments.map(assignment => {
      const original = data.sourceSpeech[assignment.sourceIndex];
      return { characterId: assignment.characterId, text: original.text, delivery: original.delivery };
    });
    return { ...clone(slot), ...clone(entry), newDialogue, speechAssignments, dialogue: [...dialogue, ...newDialogue] };
  });
  const all = [...clone(previousEntries), ...entries], complete = all.length === data.slots.length;
  return { version: 2, scope: 'film-progression-proposal', semanticApproval: false, pixelApproval: false,
    inputFingerprint: data.inputFingerprint, complete, speechOwnership, entries: all, sourceSpeech: clone(data.sourceSpeech),
    ...(sourceRoleConfirmations ? { sourceRoleConfirmations: clone(sourceRoleConfirmations) } : {}),
    ...(sourceEchoReassociations.length ? { sourceEchoReassociations,
      sourceEchoReassociationDigest: digest(sourceEchoReassociations) } : {}) };
}

function restoreSourceEchoRows(map) {
  const rows = map.entries.map(rawEntry), echoes = map.sourceEchoReassociations;
  if (echoes === undefined) return rows;
  if (!Array.isArray(echoes) || !echoes.length || map.sourceEchoReassociationDigest !== digest(echoes))
    throw new TypeError('Retain complete linked source-echo diagnostics and their exact raw-position witness.');
  let previousEntry = -1, previousLine = -1;
  for (const echo of echoes) {
    const row = rows[echo.entryIndex];
    if (!Number.isSafeInteger(echo.entryIndex) || !Number.isSafeInteger(echo.newDialogueIndex)
      || !row || row.eventId !== echo.eventId || echo.newDialogueIndex < 0 || echo.newDialogueIndex > row.newDialogue.length
      || echo.entryIndex < previousEntry || echo.entryIndex === previousEntry && echo.newDialogueIndex <= previousLine)
      throw new TypeError('Restore each exact source echo at its original progression entry and line position.');
    row.newDialogue.splice(echo.newDialogueIndex, 0, clone(echo.rawLine));
    previousLine = echo.newDialogueIndex; previousEntry = echo.entryIndex;
  }
  return rows;
}

function directorFilmProgressionCurrentFromData(map, data) {
  if (map?.version !== 2 || map.scope !== 'film-progression-proposal' || map.semanticApproval !== false || map.pixelApproval !== false
    || map.inputFingerprint !== data.inputFingerprint || !Array.isArray(map.entries) || !map.entries.length
    || !isDeepStrictEqual(map.sourceSpeech, data.sourceSpeech)) return false;
  try {
    return isDeepStrictEqual(map, normalizeWithData({ speechOwnership: map.speechOwnership, entries: restoreSourceEchoRows(map) }, data,
      { sourceRoleConfirmations: map.sourceRoleConfirmations }));
  } catch { return false; }
}

export function directorFilmProgressionCurrent(project, allocation, map) {
  try { return directorFilmProgressionCurrentFromData(map, inputs(project, allocation)); }
  catch { return false; }
}

// A fixed-prefix view retains all original ownership, but only diagnostic
// echoes actually contained in that prefix. The complete map/raw answer stays
// in its archived record; suffix rewriting is a fresh creative proposal.
export function directorFilmProgressionPrefix(project, allocation, map, length) {
  const data = inputs(project, allocation);
  if (!directorFilmProgressionCurrentFromData(map, data) || !Number.isSafeInteger(length)
    || length < 1 || length > map.entries.length)
    throw new TypeError('Select an actual fixed prefix from the unchanged current progression proposal.');
  const prefix = { ...clone(map), entries: clone(map.entries.slice(0, length)), complete: length === data.slots.length };
  if (map.sourceEchoReassociations) {
    const echoes = map.sourceEchoReassociations.filter(echo => echo.entryIndex < length);
    delete prefix.sourceEchoReassociations; delete prefix.sourceEchoReassociationDigest;
    if (echoes.length) {
      prefix.sourceEchoReassociations = clone(echoes);
      prefix.sourceEchoReassociationDigest = digest(echoes);
    }
  }
  if (!directorFilmProgressionCurrentFromData(prefix, data))
    throw new TypeError('Preserve the exact original ownership and raw-position witnesses of the fixed prefix.');
  return prefix;
}

export function normalizeDirectorFilmProgression(value, project, allocation, { previous, scope, reassignSpeechOwnership = false } = {}) {
  const data = inputs(project, allocation), previousEntries = assertPrefix(previous, data, allocation);
  if (scope && (scope.inputFingerprint !== data.inputFingerprint || scope.startIndex !== previousEntries.length))
    throw new TypeError('Normalize against the current complete progression request and prefix.');
  return normalizeWithData(value, data, { previousEntries, previousOwnership: previous?.speechOwnership,
    previousEchoes: previous?.sourceEchoReassociations,
    sourceRoleConfirmations: previous?.sourceRoleConfirmations,
    reassignSpeechOwnership: scope?.reassignSpeechOwnership ?? reassignSpeechOwnership,
    ...(scope ? { expectedCount: scope.endIndex - scope.startIndex } : {}) });
}

function estimateTokens(value) {
  let ascii = 0, unicode = 0;
  for (const character of value) character.codePointAt(0) < 128 ? ascii++ : unicode += Math.max(2, Math.ceil(Buffer.byteLength(character) / 2));
  return Math.ceil(ascii / 3 + unicode);
}
function costs(schema, messages, contextTokens, maxTokens) {
  const inputTokens = messages.reduce((sum, message) => sum + estimateTokens(message.content) + 16, 0);
  const schemaTokens = estimateTokens(JSON.stringify(schema)), inputBudget = contextTokens - maxTokens - schemaTokens - 512;
  return { inputTokens, schemaTokens, inputBudget, contextTokens, maxTokens };
}
function budgetOptions(contextTokens) {
  if (!Number.isSafeInteger(contextTokens) || contextTokens < 2048)
    throw new TypeError('Choose a valid film progression context budget.');
}
function overflow(budget) {
  return Object.assign(new Error(`The complete original story, human directions and progression context do not fit the ${budget.contextTokens}-token model. Nothing was truncated.`),
    { statusCode: 413, code: 'director_film_progression_context_too_large', ...budget });
}

const progressionInstruction = `Develop one concise progression map for the COMPLETE film before writing any shot in detail. The originalStory is a whole-film narrative. Read the complete plot, then distribute its actual developments across ALL allocated slots, with its ending reached by the final slot. Each entry is one main filmable causal beat: its ready-to-act incoming situation, the action or meaningful change performed during this slot, and the actual reached result. The following entry grows from that result. Develop the story's own kind of progression, including quiet, atmospheric or nonhuman narratives. Write concise complete planning sentences in English, within the schema limits. This is creative preproduction, not a technical camera ledger or a quality approval.
Use each slot's duration as real screen time. A minute allocated as six ten-second slots has six distinct filming beats, giving each action, reaction or revealing hold time to read. Spread the opening, encounter, consequence and ending across the available film rather than using the first slot as an opening-paragraph summary. An entrance, a journey to another place or a consequential interaction can carry into the next beat. Establish that beat's actual ready-to-act setting and let the next setting grow from its reached result, with a purposeful cut or elapsed-time transition where the story needs one. Preserve the complete source plot and human directions through the full sequence; shot-level production details serve this paced telling. Read ALL slots and any unchanged previousEntries before allocating the requestedEntries. Expand only those requested entries; the previous prefix remains fixed.
Determine current participants from who performs, receives, responds to or speaks in the current development and reached result. Resolve an unnamed role, alias or pronoun through originalStory's characters and bible, and include its registered ID with the other participants. characterIds is that whole-event participation list; the later timed director chooses who is visible, offscreen or entering at each instant. An empty cast is appropriate for a subject-free view. locationId identifies the enclosing current filming setting.
sourceSpeech lists exact original occurrences. When speechOwnership is requested, read the complete narrative and ALL slots, then choose ONE owner for EACH sourceIndex key, including occurrences whose events will be written on a later page. usage=spoken selects exactly one eventId and its registered characterId; the empty character ID is narrator. Explicit known-speaker occurrences retain that speaker. A quoted prose phrase with null characterId may instead use usage=context with null eventId and characterId, for lettering or another nonspoken quotation. Repeated identical words at different sourceIndex values are separate original occurrences. Spoken owners follow chronological sourceIndex order across the film. When fixedSpeechOwnership is supplied without requesting a new map, use that exact ownership while expanding the requested events; it is already decided. A requested reassignment retains every owner affecting previousEntries exactly and proposes only changes outside that actual fixed prefix. Event entries do not choose source speech again: the app derives their speechAssignments and restores exact original text and delivery from the single map. newDialogue contains optional newly invented one-line speech in spokenLanguage, never original words. In this new text field use no double quotes, backslashes or control characters; exact original punctuation/escapes are restored only through ownership. When noSpeech is true, keep EVERY original occurrence as usage=context and newDialogue empty; the original inventory remains source context. Human source text and directions remain authoritative even when summarized by the story; the complete timed plan will be independently compared with them. Return only JSON.`;

const progressionFactInstruction = ' If packing=director-exact-strings-v1, facts is the complete payload and every factRef resolves through sharedFacts; textParts concatenates exact values in order. Shared objects and source words remain complete.';

export function directorFilmProgressionScope(project, allocation, { contextTokens = 8192, correction, previous, reassignSpeechOwnership = false } = {}) {
  budgetOptions(contextTokens);
  const data = inputs(project, allocation), previousEntries = assertPrefix(previous, data, allocation), startIndex = previousEntries.length;
  const writeOwnership = !previous || reassignSpeechOwnership;
  if (startIndex === data.slots.length) throw new TypeError('The complete film progression map is already allocated.');
  let lastBudget;
  // Paging is output admission, not story truncation: every page retains the
  // full original narrative, all slots and its exact previously written map.
  for (let count = Math.min(16, data.slots.length - startIndex); count >= 1; count--) {
    const selected = data.slots.slice(startIndex, startIndex + count);
    const schema = proposalSchema(data, selected, count, writeOwnership, true);
    const payload = {
      originalStory: data.originalStory, userAuthority: data.userAuthority,
      ...(data.humanEventDirections ? { humanEventDirections: data.humanEventDirections } : {}),
      slots: data.slots, requestedEntries: selected, previousEntries, sourceSpeech: data.sourceSpeech,
      ...(previous ? { fixedSpeechOwnership: clone(previous.speechOwnership) } : {}),
      spokenLanguage: data.spokenLanguage, noSpeech: data.noSpeech, ...(correction ? { correction } : {}) };
    let messages = [{ role: 'system', content: progressionInstruction }, { role: 'user', content: JSON.stringify(payload) }];
    const maxTokens = 600 + count * 480 + (writeOwnership ? data.sourceSpeech.length * 80 : 0);
    let budget = costs(schema, messages, contextTokens, maxTokens);
    // Structured repair diagnostics often share the same exact source/Plan
    // evidence under several witnessed paths. Carry those objects once, with
    // a verified decoder, instead of copying or shortening any finding.
    if (correction && typeof correction === 'object' && budget.inputTokens > budget.inputBudget) {
      const packed = packDirectorNarrativePlanFacts(payload);
      if (!isDeepStrictEqual(unpackDirectorNarrativePlanFacts(packed), payload))
        throw new TypeError('Shared progression repair transport must restore every complete input fact.');
      const shared = [{ role: 'system', content: progressionInstruction + progressionFactInstruction },
        { role: 'user', content: JSON.stringify(packed) }];
      const sharedBudget = costs(schema, shared, contextTokens, maxTokens);
      if (sharedBudget.inputTokens < budget.inputTokens) { messages = shared; budget = sharedBudget; }
    }
    lastBudget = budget;
    if (maxTokens <= NATIVE_OUTPUT_LIMIT && maxTokens < contextTokens && budget.inputTokens <= budget.inputBudget)
      return { schema, messages, ...budget, startIndex, endIndex: startIndex + count,
        complete: startIndex + count === data.slots.length, inputFingerprint: data.inputFingerprint,
        reassignSpeechOwnership,
        ...(correction ? { correction } : {}) };
  }
  throw overflow(lastBudget);
}

function performedDeliveries(map) {
  return map.entries.flatMap((entry, eventIndex) => entry.dialogue.map((line, deliveryIndex) => ({
    deliveryRef: '', eventId: entry.eventId, eventIndex, startSeconds: entry.startSeconds, endSeconds: entry.endSeconds, deliveryIndex,
    ...(deliveryIndex < entry.speechAssignments.length
      ? { origin: 'source-occurrence', sourceIndex: entry.speechAssignments[deliveryIndex].sourceIndex }
      : { origin: 'new-proposal', newDialogueIndex: deliveryIndex - entry.speechAssignments.length }),
    ...clone(line),
  }))).map((row, index) => ({ ...row, deliveryRef: 'D' + index }));
}

// Literal proposed delivery witnesses are paired with the original occurrence
// before the reviewer interprets their causal meaning. This projection does
// not invent a speech owner, decide chronology, or abbreviate an event.
function proposedDeliveryContext(map, sourceIndex) {
  const delivery = performedDeliveries(map).find(row => row.origin === 'source-occurrence' && row.sourceIndex === sourceIndex);
  const event = index => index < 0 || index >= map.entries.length ? null : {
    eventIndex: index,
    ...Object.fromEntries(['eventId', 'shotId', 'startSeconds', 'endSeconds', 'incoming', 'development', 'result']
      .map(key => [key, clone(map.entries[index][key])])),
  };
  return delivery ? { momentRef: delivery.deliveryRef, performedDelivery: clone(delivery),
    precedingEvent: event(delivery.eventIndex - 1), owningEvent: event(delivery.eventIndex),
    followingEvent: event(delivery.eventIndex + 1) }
    : { momentRef: 'unperformed', performedDelivery: null, precedingEvent: null, owningEvent: null, followingEvent: null };
}
function progressionReviewSchema(data, map, { nativeVerdicts = true } = {}) {
  // Read each performed event before aggregating its film-level verdict. The
  // evidence and interpreted roles precede the decision in model transport.
  // Native alternatives are complete one-hop records: coherent cannot emit a
  // correction. Structural normalization retains explicit semantic errors.
  const judgment = nativeVerdicts ? { oneOf: [
    record({ reason: text(220), verdict: { enum: ['coherent'] }, revisionInstructions: { enum: [''] } }),
    record({ reason: text(220), verdict: { enum: ['needs-revision', 'uncertain'] }, revisionInstructions: text(300) }),
  ] } : record({ reason: text(220), verdict: choice(['coherent', 'needs-revision', 'uncertain']), revisionInstructions: optionalText(300) });
  const deliveries = performedDeliveries(map);
  const editPlan = { oneOf: [record({ operation: choice(['keep']) }), record({ operation: choice(['delete']) }),
    record({ operation: choice(['rewrite']), line: record({ characterId: choice(['', ...data.actorIds]),
      text: { ...text(180), pattern: directorNewSpeechPattern(data.sourceSpeech) }, delivery: optionalText(100) }) })] };
  const schema = record({ entries: { type: 'array', minItems: data.slots.length, maxItems: data.slots.length,
      items: record({ eventId: choice(data.slots.map(slot => slot.eventId)),
        trace: record({
          opening: text(220), change: text(320), closing: text(220), nextOpening: text(240),
        }),
        progression: { $ref: '#/$defs/judgment', description: 'This beat, seconds and neighbor links. Whole-story coverage: sequence.' },
        casting: { $ref: '#/$defs/judgment' },
        participantIds: { type: 'array', uniqueItems: true, maxItems: data.actorIds.length,
          items: choice(data.actorIds.length ? data.actorIds : ['']) } }) },
    speech: { type: 'array', minItems: data.sourceSpeech.length, maxItems: data.sourceSpeech.length,
      items: record({ sourceIndex: { type: 'integer', minimum: 0, maximum: Math.max(0, data.sourceSpeech.length - 1) },
        temporalEvidence: record({
          sourceBeforeRef: choice(data.sourceSpeech.length ? data.sourceSpeech.map(line => 'B' + line.sourceIndex) : ['']),
          sourceOccurrenceRef: choice(data.sourceSpeech.length ? data.sourceSpeech.map(line => 'U' + line.sourceIndex) : ['']),
          sourceAfterRef: choice(data.sourceSpeech.length ? data.sourceSpeech.map(line => 'A' + line.sourceIndex) : ['']),
          proposedBeforeEventIds: { type: 'array', uniqueItems: true, maxItems: data.slots.length,
            items: choice(data.slots.map(slot => slot.eventId)) },
          proposedAfterEventIds: { type: 'array', uniqueItems: true, maxItems: data.slots.length,
            items: choice(data.slots.map(slot => slot.eventId)) },
        }),
        temporalTrace: record({ sourceBefore: text(200), sourceAfter: text(200),
          proposedMoment: choice(['unperformed', ...deliveries.filter(row => row.origin === 'source-occurrence').map(row => row.deliveryRef)]),
          deliveryMeaning: text(240), sourceRelation: text(300), proposedRelation: text(360),
          chronology: { $ref: '#/$defs/judgment', description: 'Original before/occurrence/after versus actual delivered event order, separately from words, speaker or emotional meaning.' } }),
        usage: choice(['spoken', 'context', 'uncertain']),
        speakerId: { type: ['string', 'null'], enum: ['', ...data.actorIds, null] },
        eventId: { type: ['string', 'null'], enum: [...data.slots.map(slot => slot.eventId), null],
          description: 'Spoken: delivery event. Context: optional narrative placement, never speech ownership.' },
        comparison: { $ref: '#/$defs/judgment' } }) },
    deliveries: { type: 'array', minItems: deliveries.length, maxItems: deliveries.length,
      items: { oneOf: deliveries.length ? deliveries.map(delivery => record({ deliveryRef: choice([delivery.deliveryRef]),
        evidence: text(240), comparison: { $ref: '#/$defs/judgment' },
        editPlan: delivery.origin === 'source-occurrence' ? record({ operation: choice(['retain-source']) })
          : { $ref: '#/$defs/optionalSpeechEdit' } })) : [record({ deliveryRef: choice(['']),
        evidence: text(240), comparison: { $ref: '#/$defs/judgment' }, editPlan: record({ operation: choice(['retain-source']) }) })] } },
    sequenceTrace: record({ sourceProgression: text(600), proposedProgression: text(600), endingComparison: text(400) }),
    sequence: { $ref: '#/$defs/judgment',
      description: 'The complete ordered film: coverage and redistribution.' }, summary: text(700) });
  if (nativeVerdicts) {
    // Known source identities and actual delivery references are transport,
    // not another inference task. Each native branch binds one exact original
    // occurrence; its interpretation, correction and verdict remain AI work.
    const properties = schema.properties.speech.items.properties;
    schema.properties.speech = record(Object.fromEntries(data.sourceSpeech.map(line => {
      const confirmed = map.sourceRoleConfirmations?.decisions.find(row => row.sourceIndex === line.sourceIndex);
      return [String(line.sourceIndex), record({
      ...properties, sourceIndex: { type: 'integer', enum: [line.sourceIndex] },
      ...(confirmed ? { usage: choice([confirmed.usage]), speakerId: confirmed.speakerId === null
        ? { type: 'null' } : choice([confirmed.speakerId]) } : {}),
      temporalEvidence: record({ ...properties.temporalEvidence.properties,
        sourceBeforeRef: choice(['B' + line.sourceIndex]), sourceOccurrenceRef: choice(['U' + line.sourceIndex]),
        sourceAfterRef: choice(['A' + line.sourceIndex]) }),
      temporalTrace: record({ ...properties.temporalTrace.properties,
        proposedMoment: choice([proposedDeliveryContext(map, line.sourceIndex).momentRef]) }),
    })]; })));
  }
  return { ...schema, $defs: { judgment, optionalSpeechEdit: editPlan } };
}

export function directorFilmProgressionReviewScope(project, allocation, map, { contextTokens = 8192, correction } = {}) {
  budgetOptions(contextTokens);
  const data = inputs(project, allocation);
  if (!map?.complete || !directorFilmProgressionCurrentFromData(map, data))
    throw new TypeError('Compare the complete current progression proposal with its unchanged original story.');
  const schema = progressionReviewSchema(data, map);
  const speechComparisons = data.sourceSpeech.map(line => ({ ...clone(line), sourceContext: sourceSpeechContext(data.originalStory.script, line),
    proposedDeliveryContext: proposedDeliveryContext(map, line.sourceIndex),
    proposedAssignment: map.entries.flatMap(entry => entry.speechAssignments.filter(assignment => assignment.sourceIndex === line.sourceIndex)
      .map(assignment => ({ eventId: entry.eventId, characterId: assignment.characterId })))[0] || null }));
  const neighborConnections = map.entries.map((entry, index) => ({ eventId: entry.eventId,
    previousResult: index ? { eventId: map.entries[index - 1].eventId, result: map.entries[index - 1].result } : null,
    nextIncoming: index + 1 < map.entries.length ? { eventId: map.entries[index + 1].eventId, incoming: map.entries[index + 1].incoming } : null }));
  const messages = [{ role: 'system', content: `First read the proposedProgression and its exact neighborConnections in chronological order as actual filming. For EVERY event, fill trace before its judgments: the actual opening situation, the change performed within its allocated seconds, the situation that development reaches, and the following proposed opening. The neighbor packet is unchanged adjacent proposal text, not a judgment. For the final event, nextOpening records no following event and the proposal's actual terminal situation. originalStory.endingPrompt is a target for sequence comparison, not evidence that this proposal reached it.
Each progression judgment evaluates this selected beat's incoming situation, performed development, reached result, readable duration and actual adjacent links. Its correction repairs that local beat or a broken neighbor connection. Each event realizes its allocated part of the film; the remaining source developments belong to other events. A theme such as growing connection cannot by itself explain a change in setting, subject position or possession. If the proposal leaves the physical staging or transition unresolved, give a constructive staging clarification rather than inventing a connecting action in the trace. Compatible production detail, purposeful cuts and elapsed-time transitions are valid. Quiet, atmospheric and nonhuman films use their own changes or purposeful holds; no human, bodily depiction or physical movement is required.
For casting, state the actual action and speech roles in the reason, resolve any unnamed role, alias or pronoun through originalStory's characters and bible, then return those registered participantIds and compare them with proposed characterIds. A participant being introduced or receiving another participant's action belongs to this event even when referred to indirectly. A registered character delivering an assigned original or new spoken line is an event-wide narrative participant, including offscreen or remote speech. Participant IDs do not establish opening-image visibility, bodily depiction or physical presence; those are separately directed by the actual timed event. An empty narrator ID needs no character participant. The proposed participant list is a claim to compare with these interpreted roles.
After the local event comparisons, read the COMPLETE originalStory and human directions. Before sequence judgment, write sequenceTrace: sourceProgression gives the source's chronological developments and causal dependencies; proposedProgression gives what the actual ordered slots perform; endingComparison compares the source conclusion with what the final slots actually reach. Compare these courses, not a checklist of included names or themes. A source action in incoming prose is not by itself performed development. Compatible elaboration, purposeful nonlinear presentation and source-supported repetition may preserve meaning; an unexplained reset, repeated completed event or action after the conclusion can change it. sequence owns whole-film coverage: identify missing or reordered causal developments across ALL entries and give a connected redistribution when needed. Each local beat realizes its allocated part, not the complete source paragraph. The full film must reach its source ending through the intervening consequences. Use local traces and complete speech when checking those links. summary reports findings, not new production requirements.
speech keys are sourceIndex; each required key owns that exact occurrence, independently of object order.
For EVERY source speech occurrence, compare its paired sourceContext and proposedDeliveryContext directly. Source before/utterance/after have exact original offsets and text; before ends where the occurrence begins and after starts where it ends. A later sentence is not source-before evidence. The proposed context contains the exact actually assigned owningEvent, its immediately preceding/following events and performedDelivery with seconds and delivery order; these are app-bound facts, not the reviewer's proposed correction. Set temporalTrace.proposedMoment to this exact momentRef, even when recommending another eventId. Interpret that actual current placement in deliveryMeaning, separately from original sourceBefore/sourceAfter. Then write sourceRelation: what has happened before the original occurrence, what accompanies it, and what happens afterward. Write proposedRelation from the actual preceding/owning/following developments and complete ordered slots, not from the source or a recommended repair. Compare those two courses in temporalTrace.chronology BEFORE interpreting usage/speaker/event and the separate comparison judgment. Matching words, speaker, theme or emotional purpose cannot establish matching chronology. Explicit source-after developments occurring before the actual delivery must be compared as that reversal; assess whether any source/human-supported nonlinear treatment preserves the original causal meaning. For a nonspoken quotation compare its source narrative role with the actual proposal without inventing a performed moment. An unperformed quotation has no owning event or performed line, even if you recommend speaking it. Select temporalEvidence refs for this source occurrence. The proposedBeforeEventIds/proposedAfterEventIds identify other proposal developments corresponding to the source-before/after excerpts, in actual slot order. An event may contain different developments corresponding to both source roles, including within the owningEvent; the same event ID may therefore appear in both lists. An ID correspondence does not itself establish before/after chronology. Explain the actual within-event order in proposedRelation and compare it independently with sourceRelation in chronology, using the complete developments and separately bound proposedDeliveryContext. Empty lists mean no corresponding development was identified. Full originalStory supplies all wider context. Compatible staging and purposeful nonlinear presentation may preserve meaning, but merely including words or a theme does not preserve an explicitly changed causal order. Decide usage=spoken with speakerId/eventId (empty speaker is narrator), or usage=context with null speakerId and optional narrative eventId; that context placement assigns no performed line or participant. eventId proposes the source-faithful owner even when chronology requires moving the currently bound delivery. Human noSpeech retains quotations as context.
Then compare EVERY performedDeliveries row with the full source, human directions and the other actual delivered lines. proposedProgression.dialogue combines original occurrences and optional newDialogue in actual order. Before each comparison, identify its meaning and moment and cite the source or human direction supporting an intentional repetition, or explain the distinct contribution of a creative addition. Calling a near-copy a creative choice does not supply that basis. Small punctuation/wording changes do not establish new meaning. Original repeated source occurrences stay distinct and exact; human-requested repetitions remain valid. A source-occurrence neighbor is not permission to repeat it. Compare original attribution and merged delivery separately; propose repairs without erasing or rewriting source speech. Speech is optional when noSpeech is false; true honors human whole-film silence.
After each delivery comparison, editPlan selects retain-source for original occurrences, or keep/delete/rewrite for that optional addition; rewrite supplies the complete replacement. The writer executes this native plan. Preserve human-supported repetitions. Optional deletion retains the restored original. Event prose annotates action; performedDeliveries counts actual emitted lines.
sourceRoleConfirmations binds exact original context/offsets and previously coherent role/speaker judgments for this bounded repair only. Each sourceContextRef resolves the complete speechComparisons row with that sourceIndex. Retain that role while independently comparing editable placement, chronology and full source meaning. Report any source conflict; this receipt approves no filming and fresh plans reinterpret roles.
Write short complete reasons describing the actual source meaning and proposed action or speech. Each judgment's verdict is coherent only when it needs no changes, with empty revisionInstructions. For needs-revision or uncertain, provide a constructive correction to the affected development, identity, speech attribution or connection. Return each event and sourceIndex once in their supplied order. This is a fallible preproduction review, not pixel evidence or final timed-plan approval. Return only JSON.` },
  { role: 'user', content: JSON.stringify({ slots: data.slots,
    proposedProgression: clone(map.entries), neighborConnections, performedDeliveries: performedDeliveries(map),
    originalStory: data.originalStory, userAuthority: data.userAuthority,
    ...(data.humanEventDirections ? { humanEventDirections: data.humanEventDirections } : {}), speechComparisons,
    noSpeech: data.noSpeech,
    ...(map.sourceRoleConfirmations ? { sourceRoleConfirmations: { ...clone(map.sourceRoleConfirmations),
      decisions: map.sourceRoleConfirmations.decisions.map(({ sourceContext, ...decision }) => ({ ...clone(decision),
        sourceContextRef: decision.sourceIndex })) } } : {}),
    ...(correction ? { correction } : {}) }) }];
  const budget = costs(schema, messages, contextTokens,
    Math.min(NATIVE_OUTPUT_LIMIT, 1100 + data.slots.length * 480 + data.sourceSpeech.length * 200 + performedDeliveries(map).length * 140));
  if (budget.inputTokens > budget.inputBudget) throw overflow(budget);
  return { schema, messages, ...budget, reviewVersion: MEANING_REVIEW_VERSION,
    inputFingerprint: data.inputFingerprint, mapFingerprint: digest(map) };
}

// These excerpts are app-bound reading context, not guessed attribution. The
// complete original story remains in the same request and in its full receipt.
function sourceSpeechContext(script, line) {
  const sentences = [...new Intl.Segmenter('en', { granularity: 'sentence' }).segment(script)]
    .map(segment => ({ start: segment.index, end: segment.index + segment.segment.length }));
  const first = sentences.findIndex(sentence => line.startOffset < sentence.end && line.endOffset > sentence.start);
  let startOffset = 0, endOffset = script.length;
  if (first >= 0) {
    let last = first;
    while (last + 1 < sentences.length && sentences[last + 1].start < line.endOffset) last++;
    startOffset = sentences[Math.max(0, first - 1)].start;
    endOffset = sentences[Math.min(sentences.length - 1, last + 1)].end;
  }
  const witness = (ref, role, startOffset, endOffset) => ({ ref, role, startOffset, endOffset,
    text: script.slice(startOffset, endOffset) });
  return {
    before: witness('B' + line.sourceIndex, 'source-before', startOffset, line.startOffset),
    utterance: witness('U' + line.sourceIndex, 'source-occurrence', line.startOffset, line.endOffset),
    after: witness('A' + line.sourceIndex, 'source-after', line.endOffset, endOffset),
  };
}

// A bounded repair may revise filming placement without reclassifying an
// already confirmed original quotation as invented speech. Explicit speaker
// blocks remain owned by the original source contract. These receipts are
// source-role evidence only; a new plan starts without them and final whole-
// source review still evaluates all narrative meaning and production detail.
function assertSourceRoleConfirmations(receipt, data, ownership) {
  const { fingerprint, ...body } = receipt || {};
  if (body.version !== 1 || body.scope !== 'bounded-progression-source-role'
    || body.inputFingerprint !== data.inputFingerprint || fingerprint !== digest(body)
    || body.semanticApproval !== false || !Array.isArray(body.decisions) || !body.decisions.length)
    throw invalid('Keep source-role confirmation bound to the exact original authority and complete native evidence.');
  let previous = -1;
  for (const decision of body.decisions) {
    const source = data.sourceSpeech[decision.sourceIndex], owner = ownership[String(decision.sourceIndex)];
    if (!source || source.characterId !== null || decision.sourceIndex <= previous
      || !isDeepStrictEqual(decision.sourceContext, sourceSpeechContext(data.originalStory.script, source))
      || decision.usage !== owner.usage || decision.speakerId !== owner.characterId
      || decision.comparison.verdict !== 'coherent' || decision.chronology.verdict !== 'coherent')
      throw invalid('Retain the confirmed exact original role and speaker; event placement is independently editable.');
    assertMeaningJudgment(decision.comparison); assertMeaningJudgment(decision.chronology);
    previous = decision.sourceIndex;
  }
}

function confirmSourceRoles(map, review, data) {
  const decisions = new Map((map.sourceRoleConfirmations?.decisions || []).map(row => [row.sourceIndex, clone(row)]));
  for (const row of review.speech) {
    const original = data.sourceSpeech[row.sourceIndex], owner = map.speechOwnership[String(row.sourceIndex)];
    if (original.characterId !== null || decisions.has(row.sourceIndex)
      || row.usage !== owner.usage || row.speakerId !== owner.characterId
      || row.comparison.verdict !== 'coherent' || row.temporalTrace.chronology.verdict !== 'coherent') continue;
    decisions.set(row.sourceIndex, { sourceIndex: row.sourceIndex, usage: row.usage, speakerId: row.speakerId,
      sourceContext: sourceSpeechContext(data.originalStory.script, original),
      comparison: clone(row.comparison), chronology: clone(row.temporalTrace.chronology) });
  }
  if (!decisions.size) return undefined;
  const body = { version: 1, scope: 'bounded-progression-source-role', inputFingerprint: data.inputFingerprint,
    semanticApproval: false, decisions: [...decisions.values()].sort((a, b) => a.sourceIndex - b.sourceIndex) };
  const receipt = { ...body, fingerprint: digest(body) };
  assertSourceRoleConfirmations(receipt, data, map.speechOwnership);
  return receipt;
}

// The app binds literal source positions and actual proposed rows. Their
// causal meaning remains the independent reviewer's fallible comparison.
function temporalSourceEvidence(row, data, map) {
  const context = sourceSpeechContext(data.originalStory.script, data.sourceSpeech[row.sourceIndex]);
  const deliveryContext = proposedDeliveryContext(map, row.sourceIndex);
  if (row.temporalTrace.proposedMoment !== deliveryContext.momentRef)
    throw invalid('Compare this occurrence at its exact current performed delivery reference, not a recommended or invented owner.');
  const evidence = row.temporalEvidence;
  if (evidence.sourceBeforeRef !== context.before.ref || evidence.sourceOccurrenceRef !== context.utterance.ref
    || evidence.sourceAfterRef !== context.after.ref)
    throw invalid('Bind each temporal source role to this exact original occurrence, not another occurrence or a proposed summary.');
  const events = new Map(map.entries.map((entry, eventIndex) => [entry.eventId,
    { eventIndex, ...Object.fromEntries(['eventId', 'shotId', 'startSeconds', 'endSeconds', 'incoming', 'development', 'result']
      .map(key => [key, clone(entry[key])])) }]));
  const resolve = ids => {
    const rows = ids.map(id => events.get(id));
    if (rows.some((event, index) => !event || index && event.eventIndex <= rows[index - 1].eventIndex))
      throw invalid('Select actual proposed temporal evidence events once in their supplied slot order.');
    return clone(rows);
  };
  const proposedBefore = resolve(evidence.proposedBeforeEventIds), proposedAfter = resolve(evidence.proposedAfterEventIds);
  // One allocated event can contain developments before and after its line.
  // Reusing its identity across source-role correspondences is not a temporal
  // contradiction. The separately bound actual delivery context remains the
  // comparison authority; the reviewer still judges the complete chronology.
  return { sourceContext: context, proposedDeliveryContext: deliveryContext, proposedBefore, proposedAfter };
}

function assertMeaningJudgment(judgment) {
  if (!judgment.reason.trim()) throw invalid('Describe the actual source meaning and its comparison in each review reason.');
  if (judgment.verdict === 'coherent' && judgment.revisionInstructions.trim())
    throw invalid('A coherent judgment has no required changes and empty revisionInstructions. Mark needs-revision or uncertain when correction is required.');
  if (judgment.verdict !== 'coherent' && !judgment.revisionInstructions.trim())
    throw invalid('Provide constructive revision instructions for every needs-revision or uncertain judgment.');
}

export function normalizeDirectorFilmProgressionReview(value, project, allocation, map, { scope } = {}) {
  const data = inputs(project, allocation);
  if (!map?.complete || !directorFilmProgressionCurrentFromData(map, data))
    throw new TypeError('Compare the complete current progression proposal with its unchanged original story.');
  // Transport admission happened before inference. Reconstruct only source
  // identity here; normalization must not introduce a different default budget.
  const request = { reviewVersion: MEANING_REVIEW_VERSION, inputFingerprint: data.inputFingerprint, mapFingerprint: digest(map) };
  if (scope && (scope.reviewVersion !== request.reviewVersion
    || scope.inputFingerprint !== request.inputFingerprint || scope.mapFingerprint !== request.mapFingerprint))
    throw new TypeError('The reviewed progression proposal or its original authority changed.');
  // Native speech records are addressed by immutable source occurrence keys.
  // Decode only that transport into the existing canonical source order;
  // every authored interpretation, verdict and evidence field is unchanged.
  // The raw native response remains separately archived by the caller.
  try { validateLocalAiOutput(value?.speech, record(Object.fromEntries(data.sourceSpeech
    .map(line => [String(line.sourceIndex), { type: 'object' }])))); }
  catch (error) { throw invalid(error.message); }
  return normalizeMeaningReview({ ...clone(value), speech: data.sourceSpeech
    .map(line => clone(value.speech[String(line.sourceIndex)])) }, data, map, request);
}

function normalizeMeaningReview(value, data, map, request) {
  try { validateLocalAiOutput(value, progressionReviewSchema(data, map, { nativeVerdicts: false })); }
  catch (error) { throw invalid(error.message); }
  const judgments = [value.sequence], derivedFindings = [];
  assertMeaningJudgment(value.sequence);
  if (Object.values(value.sequenceTrace).some(text => !text.trim()))
    throw invalid('Compare complete source progression, actual proposed chronology and reached ending before the sequence judgment.');
  if (!value.summary.trim()) throw invalid('Summarize the actual compared narrative sequence.');
  value.entries.forEach((row, index) => {
    const proposed = map.entries[index];
    if (row.eventId !== proposed.eventId) throw invalid('Review every progression event once in its supplied order.');
    if (Object.values(row.trace).some(value => !value.trim()))
      throw invalid('Trace the actual opening, performed change, closing and next opening before judging each event.');
    judgments.push(row.progression, row.casting);
    assertMeaningJudgment(row.progression); assertMeaningJudgment(row.casting);
    const expected = [...row.participantIds].sort(), actual = [...proposed.characterIds].sort();
    if (!isDeepStrictEqual(expected, actual)) derivedFindings.push({ eventId: row.eventId, kind: 'participant-meaning-disagreement',
      interpretedParticipantIds: clone(row.participantIds), proposedParticipantIds: clone(proposed.characterIds),
      correction: `Use the source-interpreted participants ${JSON.stringify(row.participantIds)} for ${row.eventId}, with their actual roles in that event's development.` });
    // Delivery is already explicit in this proposal. Its named speaker is an
    // event-wide narrative participant, even if heard remotely or offscreen.
    // This says nothing about who is visible or physically present at time 0.
    const deliverySpeakerIds = [...new Set(proposed.dialogue.map(line => line.characterId).filter(Boolean))];
    const missingProposedParticipantIds = deliverySpeakerIds.filter(id => !proposed.characterIds.includes(id));
    const missingInterpretedParticipantIds = deliverySpeakerIds.filter(id => !row.participantIds.includes(id));
    if (missingProposedParticipantIds.length || missingInterpretedParticipantIds.length) {
      derivedFindings.push({ eventId: row.eventId, kind: 'delivery-participant-disagreement', deliverySpeakerIds,
        missingProposedParticipantIds, missingInterpretedParticipantIds,
        correction: `Reconcile ${row.eventId}'s participant IDs with its assigned delivery speakers ${JSON.stringify(deliverySpeakerIds)}. Named speakers participate in this narrative event even when their speech is offscreen or remote; retain the intended speech placement without requiring opening-image visibility or physical presence.` });
    }
  });
  const speech = value.speech.map((row, index) => {
    const original = data.sourceSpeech[index];
    if (row.sourceIndex !== index) throw invalid('Review each original speech occurrence exactly once in its source order.');
    const boundTemporalEvidence = temporalSourceEvidence(row, data, map);
    const { chronology, ...temporalReading } = row.temporalTrace;
    if (Object.values(temporalReading).some(text => !text.trim()))
      throw invalid('Compare the original developments before and after each occurrence with its actual proposed delivery moment before judging attribution.');
    assertMeaningJudgment(chronology); assertMeaningJudgment(row.comparison); judgments.push(chronology, row.comparison);
    if (row.usage === 'spoken' && (row.speakerId === null || row.eventId === null))
      throw invalid('An interpreted spoken occurrence needs its registered speaker and narrative event.');
    if (row.usage === 'context' && row.speakerId !== null)
      throw invalid('A nonspoken narrative quotation has no speaker; its optional event is narrative placement only.');
    if (data.noSpeech && row.usage !== 'context')
      throw invalid('Honor the human whole-film silence direction: original speech remains nonspoken narrative context.');
    if (!data.noSpeech && original.characterId !== null
      && (row.usage !== 'spoken' || row.speakerId !== original.characterId))
      throw invalid('Retain the proven explicit original speaker block when interpreting its exact spoken occurrence.');
    if (row.usage === 'uncertain' && row.comparison.verdict === 'coherent')
      throw invalid('Unresolved source meaning requires an uncertain or needs-revision judgment and constructive correction.');
    const confirmedRole = map.sourceRoleConfirmations?.decisions.find(decision => decision.sourceIndex === index);
    if (confirmedRole && (row.usage !== confirmedRole.usage || row.speakerId !== confirmedRole.speakerId))
      throw invalid('Keep this bounded repair source-role confirmation; independently review its current event placement and complete source meaning.');
    const proposedAssignment = map.entries.flatMap(entry => entry.speechAssignments.filter(assignment => assignment.sourceIndex === index)
      .map(assignment => ({ eventId: entry.eventId, characterId: assignment.characterId })))[0] || null;
    const interpretedAssignment = row.usage === 'spoken' ? { eventId: row.eventId, characterId: row.speakerId } : null;
    if (row.usage !== 'uncertain' && !isDeepStrictEqual(proposedAssignment, interpretedAssignment)) {
      const correction = interpretedAssignment
        ? `Assign original speech occurrence ${index} to ${row.eventId} with speaker ${JSON.stringify(row.speakerId)}, at the source-described narrative moment.`
        : `Keep original quotation ${index} as narrative context without a performed speech assignment.`;
      derivedFindings.push({ sourceIndex: index, kind: 'speech-meaning-disagreement', proposedAssignment, interpretedAssignment, correction });
    }
    return { ...clone(row), sourceEvidence: { text: original.text, sourceContext: sourceSpeechContext(data.originalStory.script, original),
      startOffset: original.startOffset, endOffset: original.endOffset }, temporalSourceEvidence: boundTemporalEvidence, proposedAssignment };
  });
  const actualDeliveries = performedDeliveries(map);
  const deliveries = value.deliveries.map((row, index) => {
    const actual = actualDeliveries[index];
    if (row.deliveryRef !== actual.deliveryRef) throw invalid('Compare every actual delivered line once in its complete performed order.');
    if (!row.evidence.trim()) throw invalid('Supply source-grounded meaning and actual merged-delivery evidence before judging speech.');
    assertMeaningJudgment(row.comparison); judgments.push(row.comparison);
    if (actual.origin === 'source-occurrence' && row.editPlan.operation !== 'retain-source')
      throw invalid('Original delivered occurrences retain their exact source words and are never optional edit targets.');
    // Validate the same literal identity contract before this fallible edit
    // becomes a singleton writer choice. The existing bounded review-output
    // correction asks the model for another operation; no source is edited.
    if (actual.origin === 'new-proposal' && row.editPlan.operation === 'rewrite') {
      const originals = data.sourceSpeech.filter(line => speechTextIdentity(line.text) === speechTextIdentity(row.editPlan.line.text));
      if (originals.length) throw invalid(`Optional delivery ${actual.deliveryRef} rewrite copies original sourceIndex ${originals.map(line => line.sourceIndex).join(', ')}. Return the complete review with an AI-selected keep/delete or genuinely new rewrite for this optional addition; original occurrences remain only in speechOwnership, with their exact source words restored by the app.`);
    }
    if (row.comparison.verdict === 'coherent' && !['keep', 'retain-source'].includes(row.editPlan.operation))
      throw invalid('A coherent delivery has no required speech edit; use a negative comparison when planning its deletion or rewrite.');
    return { ...clone(row), performedDelivery: clone(actual) };
  });
  const needsRevision = judgments.some(judgment => judgment.verdict !== 'coherent') || derivedFindings.length > 0;
  const revisionInstructions = [...judgments.filter(judgment => judgment.verdict !== 'coherent').map(judgment => judgment.revisionInstructions),
    ...derivedFindings.map(finding => finding.correction)].join('\n');
  return { version: MEANING_REVIEW_VERSION, scope: 'film-progression-meaning-review', inputFingerprint: request.inputFingerprint,
    mapFingerprint: request.mapFingerprint, semanticApproval: false, pixelApproval: false,
    ...clone(value), speech, deliveries, derivedFindings, verdict: needsRevision ? 'needs-revision' : 'coherent', revisionInstructions };
}

// Typed criticism supplies a new, fallible proposal rather than another free
// rewrite of the rejected JSON. No source word, narrative sentence or quality
// verdict is manufactured here. The next independent whole-map review still
// decides whether these proposed interpretations actually realize the story.
export function directorFilmProgressionRepairProposal(project, allocation, map, review, { prefixLength = 0 } = {}) {
  const data = inputs(project, allocation);
  if (!map?.complete || !directorFilmProgressionCurrentFromData(map, data)
    || !Number.isSafeInteger(prefixLength) || prefixLength < 0 || prefixLength > map.entries.length)
    throw new TypeError('Repair the complete current proposal while identifying only its actual fixed prefix.');
  const request = { reviewVersion: MEANING_REVIEW_VERSION, inputFingerprint: data.inputFingerprint, mapFingerprint: digest(map) };
  const rawReview = { sequence: clone(review?.sequence), sequenceTrace: clone(review?.sequenceTrace), entries: clone(review?.entries),
    deliveries: (review?.deliveries || []).map(({ performedDelivery, ...row }) => clone(row)),
    speech: (review?.speech || []).map(({ sourceEvidence, temporalSourceEvidence, proposedAssignment, ...row }) => clone(row)), summary: review?.summary };
  const currentReview = normalizeMeaningReview(rawReview, data, map, request);
  if (!isDeepStrictEqual(currentReview, review)) throw new TypeError('Use the complete current typed review bound to this exact progression proposal.');
  const rows = map.entries.map(rawEntry), indexOfEvent = new Map(rows.map((row, index) => [row.eventId, index]));
  let speechOwnership = clone(map.speechOwnership);
  const changes = [], unresolved = [], writerFindings = [];
  const needWriter = (scope, judgment, evidence = {}) => {
    if (judgment.verdict !== 'coherent') writerFindings.push({ scope, ...clone(evidence), ...clone(judgment) });
  };
  needWriter('whole-sequence', review.sequence, { sequenceTrace: clone(review.sequenceTrace), traceAuthority: 'fallible-reviewer-interpretation' });
  review.entries.forEach(row => {
    const evidence = { trace: clone(row.trace), traceAuthority: 'fallible-reviewer-interpretation' };
    needWriter('event-progression:' + row.eventId, row.progression, evidence);
    needWriter('event-casting:' + row.eventId, row.casting, evidence);
  });
  review.speech.forEach(row => {
    const evidence = {
    sourceIndex: row.sourceIndex, sourceEvidence: clone(row.sourceEvidence), temporalEvidence: clone(row.temporalEvidence),
    temporalSourceEvidence: clone(row.temporalSourceEvidence), temporalTrace: clone(row.temporalTrace),
    proposedAssignment: clone(row.proposedAssignment),
    interpretedAssignment: row.usage === 'spoken' ? { eventId: row.eventId, characterId: row.speakerId } : null,
    traceAuthority: 'fallible-reviewer-interpretation',
    };
    needWriter('source-speech:' + row.sourceIndex, row.comparison, evidence);
    needWriter('source-speech-chronology:' + row.sourceIndex, row.temporalTrace.chronology, evidence);
  });
  review.deliveries.forEach(row => needWriter('performed-delivery:' + row.deliveryRef, row.comparison,
    { evidence: row.evidence, performedDelivery: clone(row.performedDelivery), traceAuthority: 'fallible-reviewer-interpretation' }));
  const proposedSpeechChanges = [];
  for (const row of review.speech) {
    if (row.usage === 'uncertain' || row.comparison.verdict === 'uncertain' || row.temporalTrace.chronology.verdict === 'uncertain') {
      unresolved.push({ sourceIndex: row.sourceIndex, kind: 'uncertain-source-interpretation',
        reason: [row.comparison, row.temporalTrace.chronology].filter(judgment => judgment.verdict === 'uncertain')
          .map(judgment => judgment.reason).join('\n') || row.comparison.reason,
        revisionInstructions: [row.comparison, row.temporalTrace.chronology].filter(judgment => judgment.verdict !== 'coherent')
          .map(judgment => judgment.revisionInstructions).join('\n') });
      continue;
    }
    const owner = speechOwnership[String(row.sourceIndex)];
    const from = owner.usage === 'spoken' ? { eventId: owner.eventId, characterId: owner.characterId } : null;
    const fromIndex = from ? indexOfEvent.get(from.eventId) : -1;
    const to = row.usage === 'spoken' ? { eventId: row.eventId, characterId: row.speakerId } : null;
    if (isDeepStrictEqual(from, to)) continue;
    const toIndex = to ? indexOfEvent.get(to.eventId) : -1;
    if (fromIndex >= 0 && fromIndex < prefixLength || toIndex >= 0 && toIndex < prefixLength) {
      unresolved.push({ sourceIndex: row.sourceIndex, kind: 'fixed-prefix-speech-conflict', from, to,
        reason: 'The proposed speech correction changes an actual fixed prefix; it was not applied.' });
      continue;
    }
    speechOwnership[String(row.sourceIndex)] = to ? { usage: 'spoken', ...to }
      : { usage: 'context', eventId: null, characterId: null };
    proposedSpeechChanges.push({ kind: 'review-directed-speech-proposal', sourceIndex: row.sourceIndex, from, to });
  }
  const occurrenceOrder = rows.flatMap(row => ownershipAssignments(data, speechOwnership, row.eventId).map(assignment => assignment.sourceIndex));
  if (occurrenceOrder.some((sourceIndex, index) => index > 0 && sourceIndex <= occurrenceOrder[index - 1])) {
    // Mutually contradictory event interpretations cannot silently reorder
    // the exact original speech. Retain the existing allocation for a writer
    // to reconcile the source order with the critic's narrative interpretation.
    speechOwnership = clone(map.speechOwnership);
    unresolved.push(...proposedSpeechChanges.map(change => ({ ...change, kind: 'review-directed-source-order-conflict',
      reason: 'These interpreted event placements conflict with exact original occurrence order; no speech relocation was applied.' })));
  } else changes.push(...proposedSpeechChanges);

  rows.forEach((row, index) => {
    const interpretation = review.entries[index];
    const deliveryIds = [...new Set([...ownershipAssignments(data, speechOwnership, row.eventId).map(line => line.characterId),
      ...row.newDialogue.map(line => line.characterId)].filter(Boolean))];
    const participantIds = interpretation.casting.verdict === 'uncertain' ? row.characterIds : interpretation.participantIds;
    const proposedIds = [...new Set([...participantIds, ...deliveryIds])];
    if (isDeepStrictEqual([...proposedIds].sort(), [...row.characterIds].sort())) return;
    if (index < prefixLength) {
      unresolved.push({ eventId: row.eventId, kind: 'fixed-prefix-participant-conflict', from: clone(row.characterIds), to: proposedIds,
        reason: 'The interpreted participants would change an actual fixed prefix; they were not changed.' });
      return;
    }
    changes.push({ eventId: row.eventId, kind: 'review-directed-participant-proposal', from: clone(row.characterIds), to: proposedIds });
    row.characterIds = proposedIds;
  });
  const proposal = normalizeWithData({ speechOwnership, entries: rows }, data,
    { sourceRoleConfirmations: confirmSourceRoles(map, review, data) });
  if (!isDeepStrictEqual(proposal.entries.slice(0, prefixLength), map.entries.slice(0, prefixLength)))
    throw new TypeError('The completed progression prefix must remain exact during a repair proposal.');
  return { version: 1, scope: 'review-directed-film-progression-proposal',
    inputFingerprint: data.inputFingerprint, sourceMapFingerprint: request.mapFingerprint, sourceReviewFingerprint: digest(review),
    semanticApproval: false, pixelApproval: false, requiresMeaningReview: true,
    requiresWriter: writerFindings.length > 0 || unresolved.length > 0, proposal, changes, unresolved, writerFindings };
}

// Typed review scope, not wording similarity, chooses the editable rows.
// Every page still reads the whole original and the whole current proposal.
function progressionRepairContext(project, allocation, map, review, {
  prefixLength = 0, currentProposal, completedEventIds = [],
} = {}) {
  const data = inputs(project, allocation);
  const repair = directorFilmProgressionRepairProposal(project, allocation, map, review, { prefixLength });
  if (!repair.requiresWriter) throw new TypeError('Request a focused writer only for unresolved typed progression findings.');
  const targets = new Set();
  let global = review.sequence.verdict !== 'coherent';
  const add = eventId => { if (eventId !== null && eventId !== undefined) targets.add(eventId); };
  for (const row of review.entries)
    if (row.progression.verdict !== 'coherent' || row.casting.verdict !== 'coherent') add(row.eventId);
  for (const row of review.deliveries)
    if (row.comparison.verdict !== 'coherent') add(row.performedDelivery.eventId);
  for (const row of review.speech) {
    if (row.comparison.verdict === 'coherent' && row.temporalTrace.chronology.verdict === 'coherent') continue;
    add(row.proposedAssignment?.eventId); add(row.eventId);
    if (!row.proposedAssignment?.eventId && !row.eventId) global = true;
  }
  for (const finding of review.derivedFindings) {
    add(finding.eventId); add(finding.proposedAssignment?.eventId); add(finding.interpretedAssignment?.eventId);
    if (finding.sourceIndex !== undefined && !finding.proposedAssignment?.eventId && !finding.interpretedAssignment?.eventId) global = true;
  }
  if (repair.unresolved.length) global = true;
  const targetEventIds = data.slots.slice(prefixLength).filter(slot => global || targets.has(slot.eventId)).map(slot => slot.eventId);
  if (!targetEventIds.length)
    throw new TypeError('The unresolved progression findings cannot be rewritten inside the actual editable suffix.');
  if (!Array.isArray(completedEventIds) || new Set(completedEventIds).size !== completedEventIds.length
    || !isDeepStrictEqual(completedEventIds, targetEventIds.slice(0, completedEventIds.length)))
    throw new TypeError('Keep focused repair pages in their exact selected event order.');
  const proposal = currentProposal ?? repair.proposal;
  if (!proposal?.complete || !directorFilmProgressionCurrentFromData(proposal, data))
    throw new TypeError('Preserve the current complete proposal during focused repair.');
  try { validateLocalAiOutput(proposal.speechOwnership, repairSpeechOwnershipSchema(data, repair.proposal, prefixLength)); }
  catch { throw new TypeError('Preserve original speech usage, speaker and actual fixed-prefix ownership during focused repair.'); }
  if (!completedEventIds.length && !isDeepStrictEqual(proposal.speechOwnership, repair.proposal.speechOwnership))
    throw new TypeError('Bind the first focused ownership choice to the exact current starting proposal.');
  const completed = new Set(completedEventIds);
  for (let index = 0; index < data.slots.length; index++)
    if (!completed.has(data.slots[index].eventId) && !isDeepStrictEqual(rawEntry(proposal.entries[index]), rawEntry(repair.proposal.entries[index])))
      throw new TypeError('Only rows already submitted by this focused repair may differ from its bound starting proposal.');
  return { data, repair, proposal, targetEventIds, completedEventIds: clone(completedEventIds), prefixLength,
    pendingEventIds: targetEventIds.slice(completedEventIds.length) };
}

function optionalDialogueRows(proposal, eventId) {
  return performedDeliveries(proposal).filter(row => row.eventId === eventId && row.origin === 'new-proposal')
    .map(row => ({ editRef: 'N' + row.newDialogueIndex, ...row }));
}

function plannedOptionalEdit(review, proposal, eventId, newDialogueIndex) {
  const delivery = performedDeliveries(proposal).find(row => row.eventId === eventId && row.origin === 'new-proposal'
    && row.newDialogueIndex === newDialogueIndex);
  const planned = review.deliveries.find(row => row.performedDelivery.origin === 'new-proposal'
    && row.performedDelivery.eventId === eventId && row.performedDelivery.newDialogueIndex === newDialogueIndex);
  if (!delivery || !planned) throw new TypeError('Bind each existing optional speech edit to its exact reviewed delivery.');
  return clone(planned.editPlan);
}

function focusedRepairSchema(data, eventIds, proposal, review, { writeSpeechOwnership = false, prefixLength = 0 } = {}) {
  const { eventId, newDialogue, ...properties } = entrySchema(data, data.slots, true).properties;
  const definitions = {}, exactEntries = new Map();
  const entries = Object.fromEntries(eventIds.map((id, index) => {
    const edits = Object.fromEntries(optionalDialogueRows(proposal, id).map(row => {
      const plan = plannedOptionalEdit(review, proposal, id, row.newDialogueIndex);
      return [row.editRef, record({ operation: choice([plan.operation]), reason: text(180),
        ...(plan.operation === 'rewrite' ? { line: record(Object.fromEntries(Object.entries(plan.line)
          .map(([key, value]) => [key, choice([value])])) ) } : {}) })];
    }));
    // Known addition identities are object keys. The native writer selects an
    // operation, rather than copying the complete merged speech back to us.
    const entry = record({ optionalDialogueEdits: record(edits), ...clone(properties),
      additionalDialogue: clone(newDialogue) });
    // Root-local one-hop references can share an exactly identical whole
    // record. Each event remains its own required key and independent value;
    // differing edit choices/identities retain separate native definitions.
    const exact = JSON.stringify(entry), name = exactEntries.get(exact) ?? 'repairEntry' + index;
    if (!exactEntries.has(exact)) { exactEntries.set(exact, name); definitions[name] = entry; }
    return [id, { $ref: '#/$defs/' + name }];
  }));
  return { ...record({ ...(writeSpeechOwnership ? { speechOwnership: repairSpeechOwnershipSchema(data, proposal, prefixLength) } : {}),
    entries: record(entries) }), $defs: definitions };
}

// Group diagnoses by app-owned editable event identity, never by matching
// criticism prose. Original/source and performed-line comparisons may diagnose
// one row together; they supply evidence for one replacement, not two edits.
function focusedWriterTasks(repair, proposal, eventIds, review) {
  const findingEvidence = {}, writerFindings = [], refsByEvent = new Map(eventIds.map(id => [id, []]));
  repair.writerFindings.forEach((finding, index) => {
    const targets = finding.scope.startsWith('event-progression:') || finding.scope.startsWith('event-casting:')
      ? [finding.scope.slice(finding.scope.indexOf(':') + 1)]
      : finding.performedDelivery ? [finding.performedDelivery.eventId]
        : finding.sourceIndex !== undefined ? [finding.proposedAssignment?.eventId, finding.interpretedAssignment?.eventId].filter(Boolean) : [];
    if (!targets.length) { writerFindings.push(clone(finding)); return; }
    const ref = 'F' + index;
    findingEvidence[ref] = clone(finding);
    for (const id of new Set(targets)) refsByEvent.get(id)?.push(ref);
  });
  const deliveries = performedDeliveries(proposal);
  return { writerFindings, findingEvidence,
    eventEditTasks: eventIds.map(eventId => ({ eventId, updateKind: 'complete-entry-replacement',
      findingRefs: refsByEvent.get(eventId),
      speechEditOutput: 'decide-each-existing-optional-addition-once-then-add-only-new-lines',
      optionalDialogue: optionalDialogueRows(proposal, eventId).map(row => ({ ...clone(row),
        editPlan: plannedOptionalEdit(review, proposal, eventId, row.newDialogueIndex) })),
      automaticallyRestoredOriginalDeliveries: clone(deliveries.filter(row => row.eventId === eventId && row.origin === 'source-occurrence')),
    })) };
}

const focusedRepairInstruction = `Revise only the requestedEventIds of this creative film progression proposal. First read the complete originalStory, human authority, all currentProgression rows and the typed findings. eventEditTasks gives ONE replacement task per requested event; its findingRefs address the full diagnostic rows in findingEvidence. Multiple source and performed-line diagnoses of that same event are evidence for that one task, not instructions to create several dialogue entries. writerFindings supplies global diagnoses. The critic is a fallible comparison, not a command to erase original content. Resolve its actual source-grounded problem with a connected incoming situation, performed development and reached result. Other rows and the actual fixed prefix remain exact; whole-sequence findings make the whole editable suffix available. Read adjacent unchanged rows when repairing a local connection. Do not copy the rejected row as an exemplar or treat a negative judgment as approval.
Each task separates optionalDialogue rows from automaticallyRestoredOriginalDeliveries. Execute EACH optionalDialogue editRef's native editPlan exactly once in optionalDialogueEdits, explaining its source/human-grounded reason: keep retains that existing addition unchanged; delete omits ONLY that addition; rewrite supplies the exact complete replacement already authored in editPlan.line. These app-owned N keys name optional additions in this event, never original occurrences. The independent native critic chose these operations from the full source/human diagnoses; the app makes no semantic keep/delete choice. Deleting an optional copy leaves the separately restored original intact; rewriting it to the same rejected words does not remove it. additionalDialogue is a separate array for genuinely new optional lines not already addressed by an editRef; [] creates none. Keeping, deleting or rewriting an existing addition is not a reason to copy it again into additionalDialogue. Do not reconstruct combined dialogue or return a newDialogue array.
When speechOwnershipDecision is present, choose speechOwnership once for every original sourceIndex from the COMPLETE source and ALL slots, including slots not requested for creative row edits. currentSpeechOwnership is a fallible current allocation, not a binding instruction to preserve a mistaken event. Keep each current usage and speaker, exact original words/delivery and every ownership affecting the actual fixed prefix. Choose only an editable suffix event for each other spoken occurrence, matching where that source action is performed. The critic can be wrong: propose a source-faithful location independently of its recommended event. Do not copy words into optional dialogue. Later pages receive fixedSpeechOwnership and must not choose it again. Original deliveries are read-only words, never optional keep/delete/rewrite targets; the app restores them in your chosen locations. Output the requested ownership map when present and only requested event keys with their creative fields. Do not rewrite original words, slot times or unrequested creative rows. Preserve every original narrative development. New/replacement speech uses the supplied one-line character allowance; its semantic meaning is independently reviewed. This edit is another unapproved proposal. After applying your operations, the complete map, actual combined speech, original chronology and ending will be independently reviewed again. Return only JSON.`;

export function directorFilmProgressionRepairScope(project, allocation, map, review, {
  contextTokens = 8192, correction, requestedEventIds, ...options
} = {}) {
  budgetOptions(contextTokens);
  const context = progressionRepairContext(project, allocation, map, review, options);
  const { data, repair, proposal, targetEventIds, completedEventIds, pendingEventIds, prefixLength } = context;
  const writeSpeechOwnership = completedEventIds.length === 0;
  if (!pendingEventIds.length) throw new TypeError('The complete focused repair has already been submitted.');
  if (requestedEventIds !== undefined && (!Array.isArray(requestedEventIds) || !requestedEventIds.length
    || !isDeepStrictEqual(requestedEventIds, pendingEventIds.slice(0, requestedEventIds.length))))
    throw new TypeError('Keep this retry bound to its original requested repair page.');
  let lastBudget;
  for (let count = requestedEventIds?.length ?? Math.min(16, pendingEventIds.length); count >= 1; count--) {
    const selected = pendingEventIds.slice(0, count), schema = focusedRepairSchema(data, selected, proposal, review, { writeSpeechOwnership, prefixLength });
    const binding = { version: 1, scope: 'focused-film-progression-repair', inputFingerprint: data.inputFingerprint,
      sourceMapFingerprint: digest(map), sourceReviewFingerprint: digest(review), currentProposalFingerprint: digest(proposal),
      prefixLength, targetEventIds, completedEventIds, requestedEventIds: selected, writeSpeechOwnership };
    const messages = [{ role: 'system', content: focusedRepairInstruction }, { role: 'user', content: JSON.stringify({
      originalStory: data.originalStory, userAuthority: data.userAuthority,
      ...(data.humanEventDirections ? { humanEventDirections: data.humanEventDirections } : {}),
      slots: data.slots, sourceSpeech: data.sourceSpeech,
      ...(writeSpeechOwnership ? { currentSpeechOwnership: clone(proposal.speechOwnership),
        speechOwnershipDecision: { kind: 'original-speech-placement', requestedOnceForCompleteSuffix: true,
          immutable: ['source words', 'source delivery', 'current usage', 'current speaker', 'actual fixed-prefix ownership'],
          editableEventIds: data.slots.slice(prefixLength).map(slot => slot.eventId) } }
        : { fixedSpeechOwnership: clone(proposal.speechOwnership) }),
      currentProgression: clone(proposal.entries), requestedEventIds: selected,
      fixedPrefixEventIds: data.slots.slice(0, prefixLength).map(slot => slot.eventId),
      ...focusedWriterTasks(repair, proposal, selected, review), unresolved: clone(repair.unresolved),
      ...(proposal.sourceRoleConfirmations ? { sourceRoleConfirmations: clone(proposal.sourceRoleConfirmations) } : {}),
      reviewDirectedChanges: clone(repair.changes), spokenLanguage: data.spokenLanguage, noSpeech: data.noSpeech,
      ...(correction ? { correction } : {}),
    }) }];
    const maxTokens = 400 + count * 480 + selected.reduce((total, id) => total + optionalDialogueRows(proposal, id).length * 160, 0)
      + (writeSpeechOwnership ? data.sourceSpeech.length * 80 : 0);
    const budget = costs(schema, messages, contextTokens, maxTokens); lastBudget = budget;
    if (maxTokens <= NATIVE_OUTPUT_LIMIT && budget.inputTokens <= budget.inputBudget
      && JSON.stringify(schema).length <= NATIVE_SCHEMA_CHARACTER_LIMIT)
      return { ...binding, repairFingerprint: digest(binding), schema, messages, ...budget,
        complete: completedEventIds.length + selected.length === targetEventIds.length };
    if (requestedEventIds) break;
  }
  throw overflow(lastBudget);
}

export function normalizeDirectorFilmProgressionRepair(value, project, allocation, map, review, {
  scope, currentProposal,
} = {}) {
  if (!scope || scope.version !== 1 || scope.scope !== 'focused-film-progression-repair')
    throw new TypeError('Merge a focused edit against its exact submitted repair scope.');
  const context = progressionRepairContext(project, allocation, map, review, {
    prefixLength: scope.prefixLength, completedEventIds: scope.completedEventIds, currentProposal,
  });
  const { data, proposal, targetEventIds, completedEventIds, pendingEventIds, prefixLength } = context;
  const writeSpeechOwnership = completedEventIds.length === 0;
  if (!Array.isArray(scope.requestedEventIds) || !scope.requestedEventIds.length
    || !isDeepStrictEqual(scope.requestedEventIds, pendingEventIds.slice(0, scope.requestedEventIds.length)))
    throw new TypeError('Merge only this exact selected repair page in event order.');
  const binding = { version: 1, scope: 'focused-film-progression-repair', inputFingerprint: data.inputFingerprint,
    sourceMapFingerprint: digest(map), sourceReviewFingerprint: digest(review), currentProposalFingerprint: digest(proposal),
    prefixLength, targetEventIds, completedEventIds, requestedEventIds: scope.requestedEventIds, writeSpeechOwnership };
  if (scope.repairFingerprint !== digest(binding)
    || !Object.entries(binding).every(([key, expected]) => isDeepStrictEqual(scope[key], expected)))
    throw new TypeError('The source, review, proposal or editable repair scope changed before merging.');
  const schema = focusedRepairSchema(data, scope.requestedEventIds, proposal, review, { writeSpeechOwnership, prefixLength });
  try { validateLocalAiOutput(value, schema); } catch (error) { throw invalid(error.message); }
  const speechOwnership = clone(writeSpeechOwnership ? value.speechOwnership : proposal.speechOwnership);
  // A reassociated raw source echo is an archived duplicate of restored words,
  // not optional speech to leave behind at the original owner after relocation.
  // Keep all unchanged/prefix witnesses; the source map archive stays exact.
  const echoProposal = clone(proposal);
  if (echoProposal.sourceEchoReassociations) {
    const echoes = echoProposal.sourceEchoReassociations.filter(echo =>
      isDeepStrictEqual(proposal.speechOwnership[String(echo.sourceIndex)], speechOwnership[String(echo.sourceIndex)]));
    delete echoProposal.sourceEchoReassociations; delete echoProposal.sourceEchoReassociationDigest;
    if (echoes.length) {
      echoProposal.sourceEchoReassociations = echoes; echoProposal.sourceEchoReassociationDigest = digest(echoes);
    }
  }
  const rows = restoreSourceEchoRows(echoProposal).map(row => scope.requestedEventIds.includes(row.eventId)
    ? (() => {
      const { optionalDialogueEdits, additionalDialogue, ...creative } = value.entries[row.eventId];
      const existing = proposal.entries.find(entry => entry.eventId === row.eventId).newDialogue;
      const additions = existing.flatMap((line, index) => {
        const edit = optionalDialogueEdits['N' + index];
        if (!edit.reason.trim()) throw invalid('Give each optional speech operation its source/human-grounded reason.');
        return edit.operation === 'delete' ? [] : [clone(edit.operation === 'rewrite' ? edit.line : line)];
      });
      return { eventId: row.eventId, ...clone(creative), newDialogue: [...additions, ...clone(additionalDialogue)] };
    })() : row);
  const merged = normalizeWithData({ ...(writeSpeechOwnership ? { speechOwnership } : {}), entries: rows.slice(prefixLength) }, data,
    { previousEntries: clone(proposal.entries.slice(0, prefixLength)), previousOwnership: proposal.speechOwnership,
      reassignSpeechOwnership: writeSpeechOwnership,
      sourceRoleConfirmations: proposal.sourceRoleConfirmations,
      previousEchoes: echoProposal.sourceEchoReassociations?.filter(echo => echo.entryIndex < prefixLength) });
  for (let index = 0; index < data.slots.length; index++)
    if (!scope.requestedEventIds.includes(data.slots[index].eventId) && !isDeepStrictEqual(rawEntry(merged.entries[index]), rawEntry(proposal.entries[index])))
      throw new TypeError('Preserve every unrequested creative progression row exactly while restoring AI-proposed source speech placement.');
  return merged;
}
