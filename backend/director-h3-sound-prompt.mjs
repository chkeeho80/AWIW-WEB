// H3's generation prompt is authored model input. Saved planning prose is
// context for the author, never text for the app to append or translate.
import { isH3VideoRecipe } from '../src/composer-video-recipe-family.js';

const copy = value => structuredClone(value);
const baseFields = ['integrated_multimodal_description', 'overall_soundscape', 'non_diegetic_music'];
const referenceFields = ['subject_definitions', 'summary', 'retention_analysis', 'detailed_description', 'overall_soundscape', 'non_diegetic_music'];
const allFields = [...new Set([...baseFields, ...referenceFields])];
const contractVersion = 'director-h3-native-prompt-v1';
const hasNonLatinLetters = value => [...value].some(char => /\p{Letter}/u.test(char) && !/\p{Script=Latin}/u.test(char));
const englishLanguageNames = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' });
function languageKey(value) {
  const label = value.trim();
  // Interpret only explicit BCP-47 metadata, never infer/translate voice text.
  if (/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/i.test(label)) try {
    const name = englishLanguageNames.of(new Intl.Locale(label).language);
    if (name) return name.toLowerCase();
  } catch { /* Unrecognized metadata retains its exact declared label. */ }
  return label.toLowerCase();
}

function inputMode(project, shot, recipe, input) {
  return input?.settings?.mode ?? project.videoSettings?.mode
    ?? (recipe?.supportsReferenceImages ? 'reference'
      : input?.settings?.sourceId || shot.sourceId || project.videoSettings?.sourceId || recipe?.defaults?.sourceId || shot.referenceIds?.length === 1 ? 'image' : 'text');
}

export function directorH3SoundPromptGuidanceFor({ project, shot, recipe, input, native, voiceRequests, intentElements, soundPlanFingerprint }) {
  const selectedRecipe = typeof recipe === 'object' ? recipe : project.recipeId;
  if (!native.enabled || !isH3VideoRecipe(selectedRecipe)) return { applicable: false };
  const mode = inputMode(project, shot, recipe, input);
  const fields = mode === 'reference' ? referenceFields : baseFields;
  return {
    applicable: true, contractVersion, mode, fields: copy(fields),
    sectionTemplate: fields.map(field => `${field}: ${field === 'non_diegetic_music' && !native.roles.includes('music') ? 'N/A' : '<author this field for the current shot>'}`).join('\n\n'),
    alignmentInstruction: mode === 'image'
      ? 'Begin with the official first-frame or first/last-frame alignment instruction for the actual owned image inputs, then the three base fields.'
      : mode === 'reference' ? 'Use all six full-reference sections and only the reference labels bound to actual inputs.'
        : 'Begin with the three base fields; no reference relationship is invented.',
    instructions: [
      'Author the complete mode-specific H3 prompt in executionInput.prompt. The app passes it unchanged apart from resolving owned reference tokens.',
      'Write descriptive sections and soundscape prose in English. Put exact intended speech or lyrics inside <d>[Language] words</d>; preserve the original spoken language and words. Preserve visible text in double quotes and declared proper names.',
      'Use overall_soundscape for this shot\'s ambience, physical effects and non-verbal sounds. Use non_diegetic_music for audience-only score. When music is not a planned native role, retain that required section with the exact literal N/A; an empty value or prose such as No music is not the supported absence marker.',
      'Read the saved current intent below and express only its relevant current-shot sounds. Do not paste the whole-work direction, all-scene event list or planning labels into the generation input.',
      'These are format and known-plan checks, not English-language understanding, proof of semantic completeness, proof of absent speech, actual listening or an audio quality pass.',
    ],
    currentIntent: { shotId: shot.id, soundPlanFingerprint, nativeRoles: copy(native.roles), nativeDirection: native.direction,
      shotSound: copy(shot.sound || {}), elements: copy(intentElements), voiceRequests: copy(voiceRequests) },
    rawPlanningTextAppended: false, semanticCompletenessVerifiedByServer: false, audioVerified: false,
  };
}

const invalid = (guidance, reason, section) => Object.assign(new Error('Author the complete current-shot H3 prompt using the selected mode and saved sound intent. Read the current shot prompt guidance before retrying.'), {
  statusCode: 409, code: 'director_sound_prompt_invalid', soundIssue: {
    field: 'executionInput.prompt', reason, nextAction: 'author-complete-h3-prompt-from-current-sound-plan',
    expectedFields: copy(guidance.fields), promptContractVersion: contractVersion,
    promptPreviewRead: { toolName: 'awiw_app_director_shot_prompt_preview', arguments: { guidanceOnly: true },
      requiredArguments: ['projectId', 'expectedRevision', 'shotId'],
      inputAction: 'read-current-shot-format-before-correcting-complete-input' },
    ...(section === 'non_diegetic_music' && !guidance.currentIntent.nativeRoles.includes('music') ? {
      sectionRequirement: { section, expectedValue: 'N/A', reason: 'native-music-not-planned' },
    } : {}),
  },
});

/** Mechanical format/known contradiction checks only; neither translation nor
 * model-based language, sound-role or content verification occurs here. */
export function assertDirectorH3SoundPrompt(prompt, guidance, { project, shot, voiceRequests }) {
  if (!guidance.applicable) return;
  const input = String(prompt ?? '');
  const strippedTags = input.replace(/<d>[\s\S]*?<\/d>/g, '');
  const proseWithoutVisibleText = strippedTags.replace(/"[^"\n]*"/g, '');
  if (proseWithoutVisibleText.includes('[Director native audio direction]')) throw invalid(guidance, 'h3-planning-metadata-not-model-input');
  const headings = [...input.matchAll(new RegExp('^(' + allFields.join('|') + '):[ \\t]*', 'gm'))];
  if (headings.length !== guidance.fields.length || headings.some((match, index) => match[1] !== guidance.fields[index]))
    throw invalid(guidance, 'h3-mode-sections-required');
  const sections = Object.fromEntries(headings.map((match, index) => [match[1], input.slice(match.index + match[0].length, headings[index + 1]?.index ?? input.length).trim()]));
  const emptySection = Object.keys(sections).find(field => !sections[field]);
  if (emptySection) throw invalid(guidance, 'h3-section-content-required', emptySection);
  if (guidance.currentIntent.nativeRoles.some(role => ['ambience', 'sfx'].includes(role)) && sections.overall_soundscape === 'N/A')
    throw invalid(guidance, 'h3-planned-soundscape-required');
  if (!guidance.currentIntent.nativeRoles.includes('music') && sections.non_diegetic_music !== 'N/A')
    throw invalid(guidance, 'h3-unplanned-native-score', 'non_diegetic_music');
  const tagged = [...input.matchAll(/<d>([\s\S]*?)<\/d>/g)];
  if (/<\/?d(?:\s|>)/i.test(strippedTags)) throw invalid(guidance, 'h3-dialogue-tag-format');
  const expected = voiceRequests.length ? voiceRequests : guidance.currentIntent.nativeRoles.includes('dialogue')
    ? (shot.dialogue || []).map(line => ({ text: line.text })) : [];
  if (tagged.length !== expected.length) throw invalid(guidance, 'h3-planned-voice-count-mismatch');
  const remaining = [...expected];
  for (const match of tagged) {
    const payload = /^\[([A-Za-z][A-Za-z -]*)\][ \t]*([\s\S]*)$/.exec(match[1]);
    if (!payload) throw invalid(guidance, 'h3-dialogue-language-tag-required');
    const at = remaining.findIndex(request => request.text.trim() === payload[2].trim()
      && (!request.language || languageKey(request.language) === languageKey(payload[1])));
    if (at < 0) throw invalid(guidance, 'h3-planned-voice-content-mismatch');
    remaining.splice(at, 1);
  }
  // Visible lettering and authored proper names may retain their original
  // language. This is a bounded script check, not a claim to identify English.
  let prose = proseWithoutVisibleText;
  const names = [...(project.story?.characters || []), ...(project.story?.locations || []), ...(project.references || [])]
    .flatMap(row => [row.name, row.label]).filter(value => typeof value === 'string' && value && hasNonLatinLetters(value));
  for (const name of names) prose = prose.split(name).join('');
  if (hasNonLatinLetters(prose)) throw invalid(guidance, 'h3-description-script-not-supported');
}
