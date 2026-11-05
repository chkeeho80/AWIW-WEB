import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';

const copy = value => structuredClone(value);
const voiceKinds = new Set(['dialogue', 'narration', 'song']);
const scopeIncludes = (element, shotId) => element.scope === 'whole-work' || element.shotIds?.includes(shotId);
const patterns = [
  { expression: /\b(?:no|not|without|avoid|never|do\s+not|don't|doesn't|isn't|aren't|free\s+of)\s+[A-Za-z][A-Za-z '-]{0,65}|\b(?:none|nobody|nothing)\b/gi,
    reason: 'negative-concept-in-positive-input' },
  { expression: /[가-힣A-Za-z ]{1,32}(?:금지|하지\s*말|없이)/g,
    reason: 'negative-concept-in-positive-input' },
];
const rolePatterns = [
  { roles: ['dialogue', 'narration', 'song'], expression: /\b(?:no|without|avoid)\s+(?:speech|dialogue|voices?|vocals?|singing)\b/gi },
  { roles: ['music'], expression: /\b(?:no|without|avoid)\s+(?:music|score|soundtrack)\b/gi },
  { roles: ['ambience'], expression: /\b(?:no|without|avoid)\s+(?:ambience|ambient\s+sound|environmental\s+sound)\b/gi },
  { roles: ['sfx'], expression: /\b(?:no|without|avoid)\s+(?:sound\s+effects|sfx)\b/gi },
];

/** Advisory inspection of the exact composed model text. These bounded text
 * patterns flag potential conflicts; they do not interpret every shot, decide
 * what is offscreen, prove model behavior, or rewrite authored dialogue. */
export function directorFinalPromptAudit(project, shotId, { authoredPrompt, finalPrompt, nativeSettings = {}, sourceReceipts = [], mediaSourceReceipts = [] }) {
  const shot = project.plan?.shots?.find(row => row.id === shotId);
  const input = String(finalPrompt ?? ''), authored = String(authoredPrompt ?? '');
  const plan = project.authoring?.soundPlan, native = plan?.shots?.find(row => row.shotId === shotId)?.native;
  const elements = (plan?.elements || []).filter(row => scopeIncludes(row, shotId));
  const nativeElements = elements.filter(row => row.binding.kind === 'native');
  const plannedVoices = elements.filter(row => voiceKinds.has(row.kind) && row.voice).map(row => ({ id: row.id, kind: row.kind,
    route: row.binding.kind, language: row.voice.language, text: row.voice.text, ...(row.voice.castId ? { castId: row.voice.castId } : {}) }));
  const nativeRoles = new Set([...(native?.roles || []), ...nativeElements.map(row => row.kind)]);
  const warnings = [];
  const insideVoiceText = (start, end) => plannedVoices.some(row => {
    if (!row.text) return false;
    let at = input.indexOf(row.text);
    while (at >= 0) { if (at <= start && at + row.text.length >= end) return true; at = input.indexOf(row.text, at + 1); }
    return false;
  });
  const add = (code, match, nextAction, extra = {}) => warnings.push({ code, severity: 'advisory', field: 'scene.settings.prompt',
    span: { start: match.index, end: match.index + match[0].length }, excerpt: match[0],
    reason: extra.reason || 'bounded-text-pattern-needs-contextual-review', nextAction,
    authoredVoiceTextMayContainThis: insideVoiceText(match.index, match.index + match[0].length),
    blocksGeneration: false, modelEffectVerified: false, ...extra });
  for (const pattern of patterns) for (const match of input.matchAll(pattern.expression)) add(pattern.reason, match,
    'Describe the desired visible action or requested sound positively where appropriate. If these words are intended dialogue, narration or lyrics, preserve them verbatim and review the surrounding instructions instead.');
  for (const pattern of rolePatterns) for (const match of input.matchAll(pattern.expression)) {
    const requested = pattern.roles.filter(role => nativeRoles.has(role));
    if (native?.enabled !== false && requested.length && !insideVoiceText(match.index, match.index + match[0].length))
      add('potential-sound-plan-conflict', match, 'Compare this exclusion with the explicit native roles and voice content. Re-author the contradictory direction or explicitly revise the sound plan; this audit does neither automatically.',
        { reason: 'negative-role-phrase-versus-planned-native-role', plannedRoles: requested });
  }
  if ((shot?.characterIds || []).length) for (const match of input.matchAll(/\b(?:no|without)\s+(?:people|persons?|characters?)\b/gi))
    if (!insideVoiceText(match.index, match.index + match[0].length)) add('potential-shot-intent-conflict', match,
      'Compare the current shot purpose and visible cast. An offscreen voice need not be visible; do not remove the intended person or add a person from a word-list guess.',
      { reason: 'exclusion-versus-explicit-visible-cast-binding', plannedCharacterIds: copy(shot.characterIds) });
  if (native?.enabled === false) for (const match of input.matchAll(/\b(?:audible|hear|hearing|soundtrack|background music)\b/gi))
    if (!insideVoiceText(match.index, match.index + match[0].length)) add('potential-disabled-native-sound-request', match,
      'The native audio switch is disabled. Check whether this phrase belongs to picture direction, later external mixing or a mistaken native sound request. Preserve the planned sound requirement.',
      { reason: 'sound-word-with-disabled-native-audio-not-semantic-proof' });
  const unique = [...new Map(warnings.map(row => [row.code + ':' + row.span.start + ':' + row.span.end, row])).values()];
  return { schemaVersion: 1, shotId, authoredPrompt: authored, finalPrompt: input, finalPromptDigest: digest(input),
    negativePrompt: String(nativeSettings.negativePrompt ?? ''), negativePromptScope: 'explicit-native-conditioning-not-positive-input-prose',
    nativeMode: nativeSettings.mode ?? null, nativeAudioEnabled: nativeSettings.generateAudio ?? null,
    sourceBindings: sourceReceipts.map(row => ({ referenceId: row.referenceId, sourceId: row.sourceId, sourceRevision: row.revision })),
    ...(mediaSourceReceipts.length ? { mediaBindings: mediaSourceReceipts.map(row => ({ sourceId: row.sourceId,
      mediaType: row.mediaType, sourceRevision: row.revision, sourceRange: row.sourceRange, range: row.range, hasAudio: row.hasAudio })) } : {}),
    warnings: unique.slice(0, 24), warningCount: unique.length, warningsTruncated: unique.length > 24,
    currentShotIntent: shot ? Object.fromEntries(['purpose', 'description', 'startState', 'action', 'endState', 'characterIds', 'locationId', 'dialogue', 'sound']
      .map(key => [key, copy(shot[key] ?? null)])) : null,
    soundIntent: { native: copy(native ?? null), elements: copy(elements), plannedVoices },
    reviewQuestions: ['Does the final text describe this shot rather than historical or offscreen events? Compare its actual meaning with the saved shot purpose and states; a word list cannot decide this.',
      'Do native and external tracks have their intended roles, language, content and overlap? A common prompt or lower gain does not prove continuity.'],
    authority: 'read-only-advisory-final-input-inspection', blocksGeneration: false, promptRewritten: false,
    semanticCompletenessVerifiedByServer: false, modelEffectVerified: false, mixedLanguagesAreDefect: false,
    scope: 'Exact final composed input and authored intent, not a universal negative-prompt rule, actual listening, model execution or quality pass.' };
}
