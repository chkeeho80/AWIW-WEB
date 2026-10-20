import { directorProductionSourceText } from './director-production-source.mjs';

// Screenplay ownership is editorial, not a semantic quality verdict. Offsets
// refer to the unchanged script; normalization below is only for comparison.
const comparison = value => String(value).normalize('NFC').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/gu, ' ').trim();
const key = value => comparison(value).toLocaleLowerCase('en');
const invalid = message => Object.assign(new Error(message), {
  statusCode: 422, retryableOutput: true, code: 'director_narrative_speech_source_invalid',
});
const linesOf = text => {
  const lines = []; let offset = 0;
  for (const line of text.split(/(?<=\n)/u)) {
    lines.push({ start: offset, end: offset + line.length, text: line.replace(/\r?\n$/, '') }); offset += line.length;
  }
  return lines;
};

function speakerLookup(characters) {
  const speakers = new Map();
  const add = (name, id) => {
    const normalized = key(name); if (!normalized) return;
    speakers.set(normalized, speakers.has(normalized) && speakers.get(normalized) !== id ? null : id);
  };
  for (const actor of characters || []) { add(actor.name, actor.id); add(actor.id, actor.id); }
  for (const name of ['NARRATOR', 'NARRATION', 'VOICE OVER', 'VOICE-OVER', 'V.O.']) add(name, '');
  return speakers;
}
function heading(line, speakers) {
  const match = line.match(/^\s*(.+?)(?:\s*\((V\.?O\.?|O\.?S\.?)\))?\s*:?\s*$/iu);
  if (!match || !speakers.has(key(match[1])) || speakers.get(key(match[1])) === null) return undefined;
  return { characterId: speakers.get(key(match[1])), qualifier: match[2] || '' };
}
function explicitSpeech(script, characters) {
  const speakers = speakerLookup(characters), lines = linesOf(script), utterances = [], metadata = [];
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index], speaker = heading(line.text, speakers);
    if (!speaker) continue;
    let cursor = index + 1, delivery = speaker.qualifier;
    while (cursor < lines.length && /^\s*\([^\n]*\)\s*$/u.test(lines[cursor].text)) {
      const direction = lines[cursor].text.trim().slice(1, -1);
      delivery = delivery ? delivery + '\n' + direction : direction; cursor++;
    }
    const begin = cursor;
    while (cursor < lines.length && lines[cursor].text.trim() && !heading(lines[cursor].text, speakers)) cursor++;
    if (begin === cursor) continue; // A bare name is not proof of a spoken line.
    const start = lines[begin].start, end = lines[cursor - 1].end;
    utterances.push({ characterId: speaker.characterId, text: script.slice(start, end).trim(), delivery, startOffset: start, endOffset: end });
    metadata.push({ startOffset: line.start, endOffset: end });
    index = cursor - 1;
  }
  return { utterances, metadata };
}

function proseQuotes(script, excluded) {
  const utterances = [];
  // Do not reinterpret apostrophes inside words, or quotes inside an already
  // assigned screenplay utterance, as additional spoken occurrences.
  const pattern = /"([^"\n]+)"|“([^”\n]+)”|‘((?:[^’\n]|(?<=[\p{L}\p{N}])’(?=[\p{L}\p{N}]))+)’|(?<![\p{L}\p{N}])'((?:[^'\n]|(?<=[\p{L}\p{N}])'(?=[\p{L}\p{N}]))+)'(?![\p{L}\p{N}])|「([^」\n]+)」|『([^』\n]+)』/gu;
  for (const match of script.matchAll(pattern)) {
    const startOffset = match.index, endOffset = match.index + match[0].length;
    if (excluded.some(span => startOffset >= span.startOffset && endOffset <= span.endOffset)) continue;
    utterances.push({ characterId: null, text: match.slice(1).find(value => value !== undefined), delivery: '', startOffset, endOffset });
  }
  return utterances;
}

export function directorNarrativeSourceContract(project, range, { noSpeech = false, compilerAllowed = true, additionalSpeechSources = [] } = {}) {
  const story = project?.story, script = directorProductionSourceText(story);
  if (typeof script !== 'string' || script.slice(range?.startOffset, range?.endOffset) !== range?.sourceText)
    throw new TypeError('Supply an exact current range of the complete screenplay.');
  const explicit = explicitSpeech(script, story.characters), quoted = proseQuotes(script, explicit.metadata);
  const temporal = range.mode === 'temporal-source-coverage';
  // Speech can use a different language from action prose. Only proven
  // explicit speaker blocks are excluded; foreign action or ambiguous prose
  // quotations still prevent the English action compiler claiming ownership.
  let actionForLanguage = '', languageOffset = 0;
  for (const span of explicit.metadata) {
    actionForLanguage += script.slice(languageOffset, span.startOffset);
    languageOffset = span.endOffset;
  }
  actionForLanguage += script.slice(languageOffset);
  const english = project.language === 'English' && ![...actionForLanguage].some(character => /\p{L}/u.test(character) && !/\p{Script=Latin}/u.test(character));
  const sourceUtterances = [...explicit.utterances, ...quoted].sort((a, b) => a.startOffset - b.startOffset)
    .flatMap(line => {
      const start = Math.max(range.startOffset, line.startOffset), end = Math.min(range.endOffset, line.endOffset);
      if (start >= end) return [];
      const text = line.characterId === null ? line.text : script.slice(start, end).trim();
      // A partial prose quotation has no complete utterance assigned here.
      if (!text || line.characterId === null && (start !== line.startOffset || end !== line.endOffset)) return [];
      return [{ ...line, text, startOffset: start, endOffset: end }];
    });
  const actionOwned = temporal && english && compilerAllowed;
  let actionText = range.sourceText, actionTextFallback = false, actionSourceSpans;
  if (actionOwned) {
    let offset = range.startOffset; const parts = [];
    for (const span of explicit.metadata) {
      const start = Math.max(range.startOffset, span.startOffset), end = Math.min(range.endOffset, span.endOffset);
      if (start >= end) continue;
      if (start > offset) parts.push({ sourceStartOffset: offset, sourceEndOffset: start, text: script.slice(offset, start) });
      offset = end;
    }
    if (offset < range.endOffset) parts.push({ sourceStartOffset: offset, sourceEndOffset: range.endOffset, text: script.slice(offset, range.endOffset) });
    const complete = parts.map(part => part.text).join('');
    const first = complete.length - complete.trimStart().length, last = complete.trimEnd().length;
    let cursor = 0;
    actionSourceSpans = parts.flatMap(part => {
      const start = Math.max(cursor, first), end = Math.min(cursor + part.text.length, last), original = cursor;
      cursor += part.text.length;
      return start < end ? [{ startOffset: start - first, endOffset: end - first,
        sourceStartOffset: part.sourceStartOffset + start - original, sourceEndOffset: part.sourceStartOffset + end - original }] : [];
    });
    actionText = complete.trim();
    if (!actionText) { actionTextFallback = true; actionText = 'Perform the allocated spoken exchange in its written order.'; }
  }
  const additionalUtterances = additionalSpeechSources.flatMap(source => {
    if (Array.isArray(source.dialogue)) return source.dialogue.map(line => ({ ...structuredClone(line), source: source.source }));
    if (typeof source.text !== 'string') return [];
    const spoken = explicitSpeech(source.text, story.characters);
    return [...spoken.utterances, ...proseQuotes(source.text, spoken.metadata)].map(line => ({ ...line, source: source.source }));
  });
  const dialogueOwned = noSpeech || compilerAllowed && temporal && explicit.utterances.length > 0 && quoted.length === 0;
  return { version: 1, source: 'current-screenplay-passage', actionOwned, dialogueOwned,
    ...(actionOwned ? { actionText, actionSourceSpans, ...(actionTextFallback ? { actionTextFallback: true } : {}) } : {}),
    utterances: [...sourceUtterances, ...additionalUtterances],
    ...(dialogueOwned ? { dialogue: noSpeech ? [] : sourceUtterances.map(({ characterId, text, delivery }) => ({ characterId, text, delivery })) } : {}),
  };
}

// Source cues preserve sentence boundaries and exact offsets, without trying
// to classify a sentence as an actor action, camera motion, costume or sound.
// A spoken-only storage bridge is not a second primary event to perform.
export function directorNarrativeSourceCues(contract) {
  if (contract?.version !== 1 || contract.source !== 'current-screenplay-passage'
    || contract.actionOwned !== true || typeof contract.actionText !== 'string') return undefined;
  if (contract.actionTextFallback === true) return [];
  const action = contract.actionText, segmenter = new Intl.Segmenter('en', { granularity: 'sentence' }), spans = [];
  const sentenceSpans = (start, end) => {
    for (const segment of segmenter.segment(action.slice(start, end))) spans.push({ start: start + segment.index,
      end: start + segment.index + segment.segment.length });
  };
  const fences = [0, ...(contract.actionSourceSpans || []).slice(0, -1).map(span => span.endOffset), action.length];
  for (let region = 0; region < fences.length - 1; region++) {
    const start = fences[region], end = fences[region + 1]; let cursor = start;
    for (const line of linesOf(action.slice(start, end))) {
      // Screenplay slug lines are layout metadata. Their INT./EXT. punctuation
      // does not divide the enclosing place into separate timed events.
      if (!/^\s*(?:INT\.|EXT\.|INT\/EXT\.|I\/E\.)\s*\S/iu.test(line.text)) continue;
      sentenceSpans(cursor, start + line.start); spans.push({ start: start + line.start, end: start + line.end }); cursor = start + line.end;
    }
    sentenceSpans(cursor, end);
  }
  const cues = [];
  for (const span of spans) {
    if (!action.slice(span.start, span.end).trim()) {
      if (cues.length) { cues.at(-1).endOffset = span.end; cues.at(-1).text = action.slice(cues.at(-1).startOffset, span.end); }
      continue;
    }
    const startOffset = cues.length ? span.start : 0;
    cues.push({ index: cues.length, startOffset, endOffset: span.end, text: action.slice(startOffset, span.end) });
  }
  return cues;
}

// This is source-position provenance, not guessed performance semantics. An
// explicit screenplay line and the retained action fragments share the same
// original offsets even after speaker metadata is removed from actionText.
export function directorNarrativeSourceSequence(contract) {
  if (contract?.version !== 1 || contract.source !== 'current-screenplay-passage'
    || contract.actionOwned !== true || contract.dialogueOwned !== true || !Array.isArray(contract.dialogue)
    || !Array.isArray(contract.actionSourceSpans) || contract.utterances?.some(line => line.source)) return undefined;
  const cues = directorNarrativeSourceCues(contract);
  const positioned = [];
  for (const cue of cues) {
    const meaningful = cue.startOffset + cue.text.search(/\S/u), span = contract.actionSourceSpans
      .find(part => meaningful >= part.startOffset && meaningful < part.endOffset);
    if (!span) return undefined;
    positioned.push({ kind: 'cue', index: cue.index, offset: span.sourceStartOffset + meaningful - span.startOffset });
  }
  for (let index = 0; index < contract.dialogue.length; index++) {
    const line = contract.dialogue[index], original = contract.utterances[index];
    if (!original || original.characterId === null || line.characterId !== original.characterId
      || line.text !== original.text || line.delivery !== original.delivery || !Number.isSafeInteger(original.startOffset)) return undefined;
    positioned.push({ kind: 'dialogue', index, offset: original.startOffset });
  }
  return positioned.sort((left, right) => left.offset - right.offset).map(({ kind, index }) => ({ kind, index }));
}

export function validateDirectorNarrativeSourceDialogue(dialogue, contract) {
  let next = 0;
  for (const line of dialogue || []) {
    const found = contract.utterances.findIndex((original, index) => index >= next
      && comparison(original.text) === comparison(line.text)
      && (original.characterId === null || original.characterId === line.characterId));
    if (found < 0) throw invalid('Assign only the exact spoken utterances in currentSourceContract.utterances, in their source order and with their registered speaker. The current passage owns no other spoken lines; visual prose is not narration.');
    next = found + 1;
  }
  return dialogue;
}

// Bind only a single explicit camera-subject directive in app-owned English
// action. This maps visual direction to the existing camera vocabulary; it
// does not equate an optical zoom with a physical dolly or infer actor travel.
export function directorNarrativeSourceCameraMovement(contract) {
  if (contract?.version !== 1 || contract.source !== 'current-screenplay-passage'
    || contract.actionOwned !== true || typeof contract.actionText !== 'string') return undefined;
  const action = contract.actionText;
  if ([...action.matchAll(/\bcamera\b/giu)].length !== 1) return undefined;
  const sentences = action.split(/\r?\n/u).flatMap(line => [...new Intl.Segmenter('en', { granularity: 'sentence' }).segment(line)]
    .map(segment => segment.segment.trim()));
  const evidence = sentences.find(sentence => /^(?:the\s+)?camera\b/iu.test(sentence));
  // A separate actor-subject clause can describe a realization or reaction
  // while the explicit camera predicate remains affirmative. Its negation
  // belongs to that actor clause, not to the camera motion. Keep the whole
  // original sentence as evidence even when checking the camera clause alone.
  const cameraClause = evidence?.split(/\b(?:as|while)\s+(?:he|she|they)\b/iu, 1)[0];
  if (!evidence || /["“”‘’]|(?<![\p{L}\p{N}])'|'(?![\p{L}\p{N}])/u.test(evidence)
    || /\b(?:not|never|without|unless|if|whether|may|might|could|would|should)\b/iu.test(cameraClause)) return undefined;
  const subject = evidence.match(/^(?:the\s+)?camera\s+(?:(?:slowly|gently|gradually|smoothly|steadily)\s+)?/iu);
  if (!subject) return undefined;
  const predicate = evidence.slice(subject[0].length);
  const mappings = [
    ['slow-push-in', /^(?:zooms?\s+(?:in\b|towards?\b|closer\b)|push(?:es)?\s+in\b|moves?\s+closer\b)/iu],
    ['slow-pull-out', /^(?:zooms?\s+out\b|pulls?\s+(?:back|out)\b|moves?\s+(?:back|farther\s+away|further\s+away)\b)/iu],
    ['pan-left', /^pans?\s+(?:to\s+(?:the\s+)?)?left\b/iu],
    ['pan-right', /^pans?\s+(?:to\s+(?:the\s+)?)?right\b/iu],
    ['tilt-up', /^tilts?\s+(?:up|upward|upwards)\b/iu],
    ['tilt-down', /^tilts?\s+(?:down|downward|downwards)\b/iu],
    ['tracking', /^(?:tracks?\b|follows?\b)/iu],
    ['orbit', /^orbits?\b/iu],
    ['static', /^(?:(?:is|stays|remains)\s+(?:static|still|fixed|locked[- ]off)\b|holds?\s+(?:still\b|(?:a\s+)?(?:static|fixed)\s+(?:view|shot|frame)\b))/iu],
  ];
  const found = mappings.map(([movement, pattern]) => ({ movement, match: predicate.match(pattern) })).filter(item => item.match);
  if (found.length !== 1) return undefined;
  const remaining = predicate.slice(found[0].match[0].length);
  // Compound or alternative motions remain the writer's complete scope. Do
  // not pick one part of a pan/zoom sequence or reinterpret quoted direction.
  if (/\b(?:zooms?|zooming|pans?|panning|tilts?|tilting|push(?:es|ing)?|pull(?:s|ing)?|track(?:s|ing)?|orbit(?:s|ing)?|moves?|moving|static|fixed|locked[- ]off)\b/iu.test(remaining)
    || /\b(?:then|before|after|instead|or)\b/iu.test(remaining)) return undefined;
  return { movement: found[0].movement, evidence };
}

// Ordinary views and a single literal terminal fade are editorial source
// facts. A visible dissolve or fade into another visible scene does not own a
// black picture. Compound/quoted/conditional black treatments remain the
// writer's complete scope, rather than selecting and discarding clauses.
export function directorNarrativeSourcePictureTreatment(contract) {
  if (contract?.version !== 1 || contract.source !== 'current-screenplay-passage'
    || contract.actionOwned !== true || typeof contract.actionText !== 'string') return undefined;
  const action = contract.actionText;
  const treatment = /\b(?:blackout|(?:to|into)\s+black|black\s+(?:screen|frame|picture)|(?:screen|frame|picture)\s+(?:is|turns?|becomes?|goes?)\s+black)\b/giu;
  const matches = [...action.matchAll(treatment)];
  if (!matches.length) return { kind: 'scene' };
  if (matches.length !== 1) return undefined;
  const sentences = action.split(/\r?\n/u).flatMap(line => [...new Intl.Segmenter('en', { granularity: 'sentence' }).segment(line)]
    .map(segment => segment.segment.trim())).filter(Boolean);
  const evidence = sentences.at(-1);
  if (!evidence || !/^(?:(?:the\s+)?(?:room|screen|image|picture|scene|view)\s+fades?\s+(?:out\s+)?(?:to|into)\s+black\b|fade\s+(?:out\s+)?to\s+black\b)/iu.test(evidence)
    || /["“”‘’]|(?<![\p{L}\p{N}])'|'(?![\p{L}\p{N}])/u.test(evidence)
    || /\b(?:not|never|without|unless|if|whether|may|might|could|would|should|then|before|after|instead|or)\b/iu.test(evidence)) return undefined;
  return { kind: 'fade-to-black', evidence };
}
