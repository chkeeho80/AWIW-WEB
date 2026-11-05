import * as z from 'zod/v4';
import { createHash } from 'node:crypto';
import { normalizeDirectorStoryDraft, directorStoryFingerprint } from './director-story.mjs';
import { normalizeDirectorPlan, normalizeDirectorShotStructure } from './director-plan.mjs';
import { directorCameraChoices, normalizeDirectorCamera } from './director-shot-contract.mjs';
import { directorMcpRequirementSchema, directorMcpRequestInterpretationSchema, validateDirectorRequestInterpretation, directorRequestTrace, assertDirectorRequirementRegistration } from './director-mcp-requirements.mjs';
export { directorMcpRequirementSchema, directorMcpRequestInterpretationSchema } from './director-mcp-requirements.mjs';
import { directorMcpAppliedGuidanceSchema, directorMcpRepairDecisionSchema, assertDirectorMcpAppliedGuidance } from './director-mcp-guidance.mjs';
import { directorMcpProductionUpdateSchema, createDirectorProductionState, applyDirectorProductionUpdate } from './director-mcp-production.mjs';
import { directorMcpSoundPlanSchema, validateDirectorSoundPlan, directorSoundPlanSchemaIssue } from './director-mcp-sound-plan.mjs';
import { directorMaterialReferencePolicyFields, directorMcpMaterialSchema, directorMcpMaterialStateUseSchema, directorMcpReferenceCheckSchema,
  applyDirectorAuthoredStoryMaterials, applyDirectorAuthoredPlanMaterials, directorMaterialPreparation, directorReferenceCheckRecords } from './director-mcp-materials.mjs';
import { directorMcpMaterialInventorySchema, directorMaterialInventoryRecord, directorMaterialInventoryPreparation } from './director-mcp-material-inventory.mjs';
import { directorMcpSchemaDiagnostics, directorMcpAuthoringDomainDiagnostics } from './director-mcp-errors.mjs';
import { sanitizeMcpActor } from '../mcp/actor.mjs';

const fail = (statusCode, message, code = 'director_mcp_input_invalid') => Object.assign(new Error(message), { statusCode, code });
const identity = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/);
const text = max => z.string().max(max).regex(/^[^\x00-\x08\x0b\x0c\x0e-\x1f]*$/);
const requestId = z.string().regex(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/);
const number = z.number().finite().min(0).max(Number.MAX_SAFE_INTEGER);
const refIds = z.array(identity).max(9);
const language = z.enum(['English', 'Korean']);
const models = z.strictObject({
  ...Object.fromEntries(['primary', 'secondary', 'textEncoder', 'projection', 'vae', 'audioVae'].map(key => [key, text(2048).optional()])),
  videoDecoder: text(1000).optional(),
});
export const directorMcpVideoSettingsSchema = z.strictObject({
  ...Object.fromEntries(['recipeId', 'mode', 'memoryMode', 'sourceId', 'lastSourceId', 'guideSourceId', 'samplingProfileId'].map(key => [key, text(256).optional()])),
  // Store the selected catalog identity; the shared Video preflight remains
  // authoritative for supported decoders and installed model files.
  decodingProfileId: text(200).optional(),
  prompt: text(24000).optional(), negativePrompt: text(24000).optional(),
  ...Object.fromEntries(['width', 'height', 'frames', 'fps', 'seed', 'steps', 'cfg'].map(key => [key, number.optional()])),
  ...Object.fromEntries(['generateAudio', 'autoRelease', 'random'].map(key => [key, z.boolean().optional()])),
  refImageSize: z.enum(['match', 'max']).optional(), referenceSourceIds: refIds.optional(), models: models.optional(),
  referenceVideoSourceIds: z.array(identity).max(3).optional(), referenceAudioSourceIds: z.array(identity).max(3).optional(),
  contextWindows: z.strictObject({
    contextLength: z.number().int().min(22).max(Number.MAX_SAFE_INTEGER).refine(value => (value - 5) % 17 === 0),
    overlap: z.number().int().min(5).max(Number.MAX_SAFE_INTEGER).refine(value => (value - 5) % 17 === 0),
    fuseMethod: z.enum(['pyramid', 'relative', 'flat', 'overlap-linear']), freeNoise: z.boolean(), splitConditionsToWindows: z.boolean(),
  }).refine(value => value.overlap < value.contextLength).optional(),
  loras: z.array(z.strictObject({ name: text(2048).min(1), strengthModel: z.number().finite().min(-10).max(10).optional(), strengthClip: z.number().finite().min(-10).max(10).optional(), phase: z.enum(['both', 'high', 'low']).optional() })).max(16).optional(),
  output: z.strictObject({ folder: text(2048).optional(), embedWorkflow: z.boolean().optional(), format: z.enum(['mp4', 'webm', 'avi', 'webp']).optional() }).optional(),
}).superRefine((value, context) => {
  const ids = ['referenceSourceIds', 'referenceVideoSourceIds', 'referenceAudioSourceIds'].flatMap(field => value[field] || []);
  if (ids.length > 12 || new Set(ids).size !== ids.length) context.addIssue({ code: 'custom', path: ['referenceSourceIds'], message: 'Choose up to twelve distinct reference files across image, video and audio slots.' });
  if (value.recipeId && value.recipeId !== 'fasth3-omni' && (value.referenceVideoSourceIds?.length || value.referenceAudioSourceIds?.length))
    context.addIssue({ code: 'custom', path: ['recipeId'], message: 'Video and audio conditioning references require FastH3 Omni.' });
});
const reference = z.strictObject({ id: identity, sourceId: identity, label: text(180).trim().min(1), role: z.enum(['auto', 'character', 'location', 'style', 'prop']), description: text(4000).optional() });
const requirement = directorMcpRequirementSchema;
export const directorMcpCreateSchema = z.strictObject({
  requestId, genre: z.literal('film'), inputMode: z.enum(['blank', 'reference']), originalRequest: text(8000),
  name: text(180).optional(), targetSeconds: z.number().finite().min(4).max(1440).optional(),
  language: language.optional(), spokenLanguage: language.optional(), environmentId: identity.optional(), recipeId: identity.optional(),
  videoSettings: directorMcpVideoSettingsSchema.optional(), references: z.array(reference).max(9).optional(), requirements: z.array(requirement).max(64).optional(),
  requestInterpretation: directorMcpRequestInterpretationSchema.optional(),
}).superRefine((value, context) => {
  if (value.inputMode === 'reference' && !value.references?.length || value.inputMode === 'blank' && value.references?.length)
    context.addIssue({ code: 'custom', path: ['inputMode'], message: 'Reference mode needs verified cached images; blank mode has no image references.' });
  if (value.references?.length && !value.environmentId) context.addIssue({ code: 'custom', path: ['environmentId'], message: 'Choose the environment that owns these cached image references.' });
  for (const rows of [value.references || [], value.requirements || []]) if (new Set(rows.map(row => row.id)).size !== rows.length)
    context.addIssue({ code: 'custom', message: 'Keep distinct saved reference and requirement identities.' });
  const known = new Set((value.references || []).map(row => row.id));
  if (value.requirements?.some(row => row.sourceIds?.some(id => !known.has(id)) || new Set(row.sourceIds || []).size !== (row.sourceIds || []).length))
    context.addIssue({ code: 'custom', path: ['requirements'], message: 'Requirement sourceIds refer only to the supplied distinct reference IDs.' });
});

// Detailed domain objects are still normalized by the existing Director
// normalizers. These schemas describe authored inputs, never server receipts.
const domainObject = z.record(z.string(), z.unknown());
const dialogue = z.strictObject({ id: identity.optional(), characterId: text(200), text: text(800).min(1), delivery: text(400).optional() });
const entity = extra => z.strictObject({ id: identity, name: text(180).min(1), ...extra, imagePrompt: text(2000).optional(), referenceIds: refIds.optional(), ...directorMaterialReferencePolicyFields });
const englishEndingPattern = /^(?=[\s\S]*[A-Za-z]{3})[^\u3131-\uD79D\u4e00-\u9fff]*$/u;
const storyEnding = text(900).min(1).regex(englishEndingPattern)
  .describe('Write the concrete visible final story outcome in English, even for a Korean story. The existing story format requires at least three consecutive Latin letters and no Hangul or CJK characters.');
export const directorMcpCameraSchema = z.strictObject({
  ...Object.fromEntries(Object.entries(directorCameraChoices).map(([key, choices]) => [key, z.enum(choices)])),
  focusEntityId: text(200).describe('Use an empty string, a characterId present in this shot, or this shot locationId. The owner verifies membership.'),
  frameCast: z.strictObject({ startIds: z.array(identity).max(16), endIds: z.array(identity).max(16) }).optional(),
}).describe('Optional camera composition. If supplied, include shotSize, angle, movement and focusEntityId with these exact fields and enum values. Do not use a framing prose field. Omission retains the existing medium/eye-level/static default.');
export const directorMcpStorySchema = z.strictObject({
  mode: z.enum(['random', 'references', 'idea', 'script']).optional(),
  title: text(180).min(1), synopsis: text(2000).min(1), bible: text(5000).min(1), script: text(12000).min(1), endingPrompt: storyEnding,
  characters: z.array(entity({ appearance: text(1800).min(1) })).max(16).describe('Use an empty array for a story without living participants; do not invent a cast to satisfy the format.'),
  locations: z.array(entity({ description: text(1800).min(1) })).max(16),
  materials: z.array(directorMcpMaterialSchema).max(32).optional()
    .describe('Explicit repeated object/prop/style registry; characters and locations keep their existing registries. New Film work requires an explicit array, including [] when no additional materials are needed.'),
  beats: z.array(z.strictObject({ id: identity, title: text(180).min(1), description: text(1800).min(1), cause: text(1000).min(1), result: text(1000).min(1),
    weight: z.number().finite().min(1).max(8), characterIds: z.array(identity).max(16), locationId: text(200), groupId: identity.optional(), referenceIds: refIds.optional(), dialogue: z.array(dialogue).max(12).optional() })).min(1).max(32),
  continuity: domainObject.optional(),
});
export const directorMcpPlanSchema = z.strictObject({
  title: text(180).optional(), synopsis: text(2000).optional(), bible: text(6000).optional(), script: text(12000).optional(),
  endingPrompt: text(900).optional().describe('Optional retained plan text; empty or Korean text remains valid in the existing plan format. The bound story.endingPrompt separately requires an English visible outcome.'),
  shots: z.array(z.strictObject({ id: identity, scene: z.number().int().min(1).max(96).optional(), title: text(180).optional(), description: text(1400).optional(),
    purpose: text(1600).optional(),
    prompt: text(4000), duration: z.number().finite().positive().max(1440)
      .describe('Positive editorial shot length in seconds, including reused media shorter than four seconds. Saving a plan does not promise native model generation; live recipe frame limits are checked separately on candidate admission.'), connection: z.enum(['cut', 'continue']).optional(),
    sourceId: text(200).optional(), lastSourceId: text(200).optional(), referenceIds: refIds.optional(),
    beatId: identity, characterIds: z.array(identity).max(16), locationId: text(200).optional(),
    materialIds: z.array(identity).max(32).optional(), materialStates: z.array(directorMcpMaterialStateUseSchema).max(32).optional(),
    startState: text(1200), action: text(1600), endState: text(1200), dialogue: z.array(dialogue).max(12),
    sound: z.strictObject({ ambience: text(600).optional(), effects: text(600).optional(), music: text(600).optional() })
      .describe('Every nonempty sound value declares an intended sound, including prose such as none or 없음(무성); no natural-language absence parser runs. For an intentionally silent shot use sound={} or empty string values, dialogue=[], and videoSettings.generateAudio=false. Actual source audio still requires its applicable review. Do not remove an existing sound or dialogue requirement.'),
    camera: directorMcpCameraSchema.optional(), continuity: domainObject.optional(),
  })).min(1).max(96),
}).describe('Complete authored plan replacement, not a shot patch. Include every shot and authored field to retain. Omitted optional plan text normalizes to empty values; story is a separate document. Omit plan to preserve it, or use planPatch for explicit fields of existing shots.');
const directorMcpShotPatchChangesSchema = directorMcpPlanSchema.shape.shots.element.omit({ id: true }).partial()
  .refine(changes => Object.values(changes).some(value => value !== undefined), 'Supply at least one authored shot field.');
export const directorMcpPlanPatchSchema = z.strictObject({
  reason: text(2000).refine(value => value.trim().length > 0, 'Explain this existing-shot change.'),
  shots: z.array(z.strictObject({ shotId: identity, changes: directorMcpShotPatchChangesSchema }))
    .min(1).max(96).refine(shots => new Set(shots.map(item => item.shotId)).size === shots.length, 'Patch each existing shot at most once.'),
}).describe('Patch only explicitly supplied authored fields of existing shots in a current story-bound plan. Preserve story, plan text, shot order and all unmentioned shots/fields. Supplied arrays and nested objects replace that entire field; they are not deep-merged. Cannot add/remove/reorder shots or be combined with plan or story.');
export const directorMcpPlanSaveSchema = z.strictObject({ requestId, expectedRevision: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  story: directorMcpStorySchema.optional(), plan: directorMcpPlanSchema.optional(),
  planPatch: directorMcpPlanPatchSchema.optional(),
  productionUpdate: directorMcpProductionUpdateSchema.optional(), soundPlan: directorMcpSoundPlanSchema.optional(),
  referenceChecks: z.array(directorMcpReferenceCheckSchema).min(1).max(64).optional(),
  materialInventory: directorMcpMaterialInventorySchema.optional(),
  requestInterpretation: directorMcpRequestInterpretationSchema.optional(),
  appliedGuidance: directorMcpAppliedGuidanceSchema.optional(), repairDecisions: z.array(directorMcpRepairDecisionSchema).min(1).max(64).optional(),
}).superRefine((value, context) => {
  if (value.planPatch && value.plan) context.addIssue({ code: 'custom', path: ['planPatch'], message: 'Choose full plan replacement or existing-shot patch.' });
  if (value.planPatch && value.story) context.addIssue({ code: 'custom', path: ['planPatch'], message: 'A story change needs an explicit complete plan, not an existing-shot patch.' });
}).refine(value => value.story !== undefined || value.plan !== undefined || value.planPatch !== undefined || value.requestInterpretation !== undefined || value.appliedGuidance !== undefined || value.repairDecisions !== undefined || value.productionUpdate !== undefined || value.soundPlan !== undefined || value.referenceChecks !== undefined || value.materialInventory !== undefined, 'Supply authored story, plan, existing-shot patch, interpretation, sound direction, production choice, reference image observations, inventory comparison or guidance decisions.');
export const directorMcpRequirementsSaveSchema = z.strictObject({ requestId,
  expectedRevision: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  userInstruction: text(12000).min(1).refine(value => value.trim().length > 0, 'Keep the exact nonempty subsequent user instruction.'),
  reason: text(4000).min(1).refine(value => value.trim().length > 0, 'Explain this explicit full replacement.'),
  requirements: z.array(requirement).max(64),
  requestInterpretation: directorMcpRequestInterpretationSchema.optional(),
}).refine(value => new Set(value.requirements.map(row => row.id)).size === value.requirements.length
  && value.requirements.every(row => new Set(row.sourceIds || []).size === (row.sourceIds || []).length),
  'Keep distinct requirement identities and distinct source reference IDs.');
export const directorMcpReferencesAddSchema = z.strictObject({ requestId,
  expectedRevision: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  reason: text(4000).min(1).refine(value => value.trim().length > 0, 'Explain why these new existing image sources are added.'),
  references: z.array(reference).min(1).max(9),
}).refine(value => new Set(value.references.map(row => row.id)).size === value.references.length
  && new Set(value.references.map(row => row.sourceId)).size === value.references.length,
  'Add distinct new reference IDs and distinct prepared source IDs.');

const forbidden = /^(?:__proto__|prototype|constructor|review|progressReview|directionReview|planSemanticReview|qualityReview|generatedSource|pipeline|worldPrepared|storyboard|productionScript|confirmedAt|fingerprint|simplePlan|timelineProvenance|promptProvenance|cameraAuthority|execution|production|materials|delivery|completed|passed|ownerId|automaticTimelineAuthority|serverIssuedSimple)$/i;
function assertAuthored(value, depth = 0, path = []) {
  if (depth > 30) throw fail(400, 'The authored Director document is too deeply nested.');
  if (Array.isArray(value)) { for (const [index, row] of value.entries()) assertAuthored(row, depth + 1, [...path, String(index)]); }
  else if (value && typeof value === 'object') for (const [key, child] of Object.entries(value)) {
    const continuityReference = key === 'fingerprint' && path.join('.') === 'executionInput.continuity';
    const authoredMaterials = key === 'materials' && path.join('.') === 'story';
    const dialogueDelivery = key === 'delivery' && /^(?:story\.beats\.\d+\.dialogue\.\d+|plan\.shots\.\d+\.dialogue\.\d+|planPatch\.shots\.\d+\.changes\.dialogue\.\d+)$/.test(path.join('.'));
    const propCustody = key === 'ownerId' && /^(?:story\.continuity\.groups\.\d+\.props\.\d+\.initialState|plan\.shots\.\d+\.continuity\.(?:start|end)\.props\.\d+|planPatch\.shots\.\d+\.changes\.continuity\.(?:start|end)\.props\.\d+)$/.test(path.join('.'));
    if (forbidden.test(key) && !continuityReference && !authoredMaterials && !dialogueDelivery && !propCustody) throw fail(400, 'Provide authored Director fields, not server-generated authority or approval receipts.');
    assertAuthored(child, depth + 1, [...path, key]);
  }
  else if (value !== null && (!['string', 'boolean', 'number'].includes(typeof value) || typeof value === 'number' && !Number.isFinite(value)))
    throw fail(400, 'Use serializable authored Director values.');
}
const planPatchFailure = (field, reason, nextAction, patchIndex, statusCode = 400) => Object.assign(fail(statusCode,
  'Read the current authored plan and correct only the reported existing-shot patch field.', 'director_mcp_plan_patch_invalid'),
{ planPatchIssue: { field, reason, nextAction, ...(Number.isSafeInteger(patchIndex) && patchIndex >= 0 && patchIndex < 96 ? { patchIndex } : {}) } });
function planPatchSchemaError(input, issues) {
  if (input?.planPatch !== undefined && input?.plan !== undefined) return planPatchFailure('planPatch', 'plan-conflict', 'choose-full-plan-or-existing-shot-patch');
  if (input?.planPatch !== undefined && input?.story !== undefined) return planPatchFailure('planPatch', 'story-conflict', 'save-story-and-full-plan-explicitly');
  if (!issues?.some(issue => issue.path[0] === 'planPatch')) return undefined;
  const issue = issues.find(issue => issue.path[0] === 'planPatch'), patchIndex = issue.path[1] === 'shots' ? issue.path[2] : undefined;
  if (issue.path[1] === 'reason') return planPatchFailure('planPatch.reason', 'reason-required', 'read-current-plan-and-patch-schema');
  if (Array.isArray(input?.planPatch?.shots) && new Set(input.planPatch.shots.map(item => item?.shotId)).size !== input.planPatch.shots.length)
    return planPatchFailure('planPatch.shots', 'duplicate-shot', 'select-distinct-existing-shots');
  if (issue.path[3] === 'changes') {
    const changes = input?.planPatch?.shots?.[patchIndex]?.changes;
    return planPatchFailure('planPatch.shots.changes', changes && typeof changes === 'object' && !Object.values(changes).some(value => value !== undefined)
      ? 'empty-change' : 'invalid-shot-change', 'read-current-plan-and-patch-schema', patchIndex);
  }
  return planPatchFailure('planPatch', 'invalid-shape', 'read-current-plan-and-patch-schema', patchIndex);
}
export function directorMcpInputError(input, issues, schema) {
  const planPatchIssue = planPatchSchemaError(input, issues); if (planPatchIssue) return planPatchIssue;
  if (issues?.some(issue => issue.path.join('.') === 'story.endingPrompt') && typeof input?.story?.endingPrompt === 'string' && !englishEndingPattern.test(input.story.endingPrompt))
    return fail(400, 'Write the visible story ending in English.', 'director_mcp_ending_prompt_english_required');
  if (issues?.some(issue => issue.path.includes('camera')))
    return fail(400, 'Use the exact supported camera composition fields and choices.', 'director_mcp_camera_invalid');
  const soundIssue = directorSoundPlanSchemaIssue(input, issues);
  if (soundIssue) return Object.assign(fail(400, 'Correct the reported sound-plan field without changing the intended audio route.', 'director_sound_plan_invalid'), { soundIssue });
  let document;
  try { document = schema ? z.toJSONSchema(schema, { unrepresentable: 'any' }) : undefined; } catch { /* Unknown schema details stay opaque. */ }
  return Object.assign(fail(400, 'Correct the reported known fields using the current Director tool schema.', 'director_mcp_schema_invalid'),
    directorMcpSchemaDiagnostics(document, input, issues));
}
export function parseDirectorMcp(schema, input) {
  let snapshot;
  try { snapshot = structuredClone(input); } catch { throw fail(400, 'Use serializable authored Director input.'); }
  const parsed = schema.safeParse(snapshot);
  if (!parsed.success) throw directorMcpInputError(snapshot, parsed.error.issues, schema);
  assertAuthored(parsed.data);
  if (Buffer.byteLength(JSON.stringify(snapshot)) > 350000) throw fail(413, 'This authored Director document exceeds the 350,000-byte write size.');
  return parsed.data;
}
export const isExternalDirector = project => project?.authoring?.mode === 'external-mcp';
export function assertDirectorLocalAuthoring(project) {
  if (isExternalDirector(project)) throw fail(409, 'Use the external Director MCP tools for this saved work. Local AI and legacy production fallback are not enabled.', 'director_external_execution_not_ready');
}
export function directorMcpCapabilities({ executionAvailable = false, filmAvailable = false } = {}) {
  return { schemaVersion: 1, genre: 'film', experimental: true, stage: filmAvailable ? 'B-3-film-review-delivery' : executionAvailable ? 'B-2-shot-execution' : 'B-1-authoring',
    productionWorkflow: { newWorkDefault: 'automatic', stateOwner: 'existing-authoring-project-and-request-journal',
      updateTool: 'awiw_app_director_plan_save', updateFields: ['productionUpdate', 'soundPlan', 'materialInventory', 'planPatch'],
      read: 'film_get.workflow.production', supportedChoices: ['keep', 'revise', 'stop'],
      legacyWorksRequireExplicitOptIn: true, normalChoiceWaitIsError: false,
      sceneChoiceIsFinalApproval: false, observedMediaConsumptionVerifiedByServer: false,
      materialInventory: 'New works need a current AI-authored story/shot/registry comparison before generation; missing discoveries remain needs-revision. Empty discoveries are allowed with a concrete no-repetition finding. Structural validation is not semantic completeness or actual AI omission detection.' },
    create: true, authoredStoryPlanSave: true, requirementsSave: true, referencesAdd: true, read: true, resume: true, requestRecovery: true,
    planEdits: { tool: 'awiw_app_director_plan_save', fullReplacementField: 'plan', existingShotPatchField: 'planPatch',
      fullReplacement: 'The supplied complete shot list replaces the prior list; omitted optional fields normalize to defaults.',
      patch: 'Existing shots in a current story-bound plan only. Include reason and shotId/changes; unmentioned fields, shots, order and plan text remain unchanged. Supplied arrays and nested objects replace their entire field.',
      conflicts: ['plan', 'story'], receiptScope: 'Retained patch request fields, not a fresh semantic comparison or judgment.' },
    generation: executionAvailable ? 'scoped' : false, reviewSave: filmAvailable, assembly: filmAvailable, delivery: filmAvailable, completed: false,
    completionRecording: filmAvailable, ...(filmAvailable ? { completion: 'gated' } : {}), requiresLocalWriter: false,
    reason: filmAvailable ? 'Exact Film evidence, declared external judgments, explicit cut placements, render/save and gated delivery are connected. Pass still requires verified client media capability and exact issued coverage; render success is not film completion.'
      : executionAvailable ? 'External Film authoring and exact independent cut-shot candidate execution are connected. Recipe/model readiness is validated per request. Media review, selection, assembly and delivery remain unsupported.'
      : 'Only external Film authoring is implemented. Shot execution, media review, assembly and delivery are not yet connected.',
    ...(executionAvailable ? { operationTracking: true, executionSettings: true, authoredTodos: true,
      executionScope: { connections: ['cut'], nativeShotIdentityMaxLength: 128, outputFormats: ['mp4', 'webm', 'avi'], candidateAdmission: 'one explicit candidate per request; not a fixed film/retry count',
        defaultMaxNewCandidates: null, quotaBasis: 'cumulative durably prepared native submission attempts; null is unlimited',
        ackRecovery: 'partial; unknown outcomes are retained without automatic resubmission', reviewStatus: 'not-evaluated' } } : {}),
    limits: { maxReferences: 9, maxRequirements: 64, maxShots: 96, maxStoryBeats: 32,
      authoredShotSeconds: { minExclusive: 0, max: 1440, basis: 'external-editorial-plan-not-live-recipe-admission' } },
    requirementReview: { modalities: ['pixels', 'temporal', 'audio', 'audiovisual', 'execution-history'],
      unclassifiedRequired: 'Cannot pass. Explicitly classify the condition; ordered frames cannot establish an audible sound.',
      executionChecks: ['audio-stream-absence', 'max-native-submissions', 'preserve-candidate', 'preserve-reference', 'budget'],
      supportedRegistrationExecutionChecks: ['audio-stream-absence', 'max-native-submissions', 'preserve-candidate', 'preserve-reference'],
      registration: 'New required conditions need explicit evidence modalities and a supported checking method before creation/replacement. execution-history needs concrete supported executionChecks. Budget has no authoritative meter and is rejected for new registration; historical records remain unchanged.',
      categories: ['creative', 'execution', 'test-operation'],
      responsibility: 'Evidence fixes checking ownership. Execution constraints cannot be assigned to user acceptance. Nonrequired test-operation instructions remain client-workflow directions, not verified technical checks.',
      authority: 'Exact retained execution accounting and original candidate revisions are verified by their owners. Unsupported mandatory execution conditions must be explained and their scope agreed before work, never silently discarded or accepted by a final artwork approval.' },
    requestInterpretation: { textBasis: 'Exact client-supplied originalRequest and subsequent userInstruction. Prefer exact quoted passages; the server resolves their UTF-16 spans without normalization. Legacy start/end offsets remain accepted.',
      quoteSelection: 'Use quote with an optional one-based occurrence. Repeated exact quotes require occurrence; overlapping occurrences count from left to right. If quote and start/end are both supplied they must identify the same span.',
      uncoveredText: 'The returned uncovered entries include exact remaining text and its UTF-16 span, including punctuation. The AI must assess semantic omissions; the server does not automatically discard punctuation.',
      emptyRequirements: 'Valid for free creation; this alone never requires user confirmation. An AI may classify supplied creative text with creative mappings.',
      limitation: 'The server preserves supplied text and checks explicit coverage and requirement links. It cannot verify the original chat transcript authenticity or semantic completeness of the client interpretation.' },
    knownFormat: {
      storyEndingPrompt: 'A concrete visible final outcome in English, including for Korean stories; at least three consecutive Latin letters, no Hangul or CJK characters.',
      storyWithoutCast: 'characters=[] is valid for a story with no living participants.',
      authoredText: 'Korean narrative and authored shot state/sound text are accepted; no automatic translation is performed. Nonempty sound text expresses sound intent, even when its wording says none; use the silentFilm representation only for an already intended silent work. '
        + (executionAvailable ? 'Native generation uses a separate explicit executionInput.prompt for one admitted independent cut-shot candidate.'
          : 'Production generation prompts remain a separate, unsupported stage.'),
      planEndingPrompt: 'Optional retained plan text preserves the existing empty/Korean allowance; the bound story ending is separate.',
      silentFilm: { sound: {}, dialogue: [], videoSettings: { generateAudio: false },
        alternativeSound: { ambience: '', effects: '', music: '' },
        meaning: 'For an intentionally silent work with no actual source audio, use these empty sound/dialogue fields and disable native generated audio. Do not write none, silence, 없음 or 없음(무성) into sound values: every nonempty value declares an intended sound. No natural-language absence parsing or automatic conversion occurs.',
        reviewBoundary: 'Measure the actual source audio separately; an audio stream or authored sound/dialogue still requires its applicable audio review. This representation never removes an existing user sound requirement or changes an older work.' },
      camera: { optional: true, requiredFields: [...Object.keys(directorCameraChoices), 'focusEntityId'], choices: copy(directorCameraChoices),
        focus: 'Empty, a shot characterId, or its locationId; validated against the saved story.', frameCast: 'Optional distinct known story actor IDs in complete startIds/endIds arrays.',
        omittedDefault: { shotSize: 'medium', angle: 'eye-level', movement: 'static', focusEntityId: '' } },
    },
    referencePreparation: {
      tool: 'awiw_app_video_source_prepare', automaticPreparation: false,
      subsequentReferenceTool: 'awiw_app_director_references_add',
      subsequentReferenceRule: 'A newly prepared image source is not yet a reference of an existing Film work. Explicitly append it with references_add in the same already bound environment, using new reference/source identities and a reason; then select that reference in the authored shot plan or generation settings. Keep at most nine total references. This never replaces old references, changes original inputMode, writes a story, generates a shot or passes review.',
      registeredImageInput: { environmentId: 'The same registered environment used for this Director work.', assetId: 'The selected registered image asset ID.' },
      resultIdPayloadField: 'id', mcpResultIdLocation: 'structuredContent.data.id', useAs: 'references[].sourceId',
      identityRule: 'Use the preparation response top-level id. Asset IDs, Gallery source IDs and cached Video source IDs are different identities; never substitute an asset or Gallery source ID for this prepared id. references[].id is a separate stable reference identity chosen within the Director work.',
      environmentRule: 'Keep the exact same environmentId for preparation, reference verification and Director creation. No automatic environment transfer is performed.',
      pinReceipt: 'Preparation returns id/name/width/height/url, not a revision receipt. Only a successful Director create returns authoring.referenceReceipts with the verified environment, source ID and source-byte revision.',
      creationIdempotent: false,
      uncertainOutcome: 'Do not blindly repeat an unknown preparation. If its returned source id is already known, verify it using the same preparation tool with the same environmentId and sourceId instead of assetId. If no id was received, report the unknown outcome; do not invent an id or claim that no cache was created.',
      boundary: 'This is guidance for an existing explicit cache operation. It does not import chat attachments, infer source identities, generate media or start a local writer. The Director owner still verifies the selected cached bytes before accepting a reference.',
    } };
}
const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const digest = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const copy = value => structuredClone(value);
function patchDirectorPlan(project, patch) {
  const previous = project.plan;
  if (!project.story || !previous?.shots?.length) throw planPatchFailure('planPatch', 'existing-plan-required', 'read-current-plan', undefined, 409);
  if (project.authoring.planStale === true || previous.storyId !== project.story.id || previous.storyFingerprint !== directorStoryFingerprint(project.story))
    throw planPatchFailure('planPatch', 'current-plan-stale', 'save-story-and-full-plan-explicitly', undefined, 409);
  const updates = new Map();
  for (const [patchIndex, update] of patch.shots.entries()) {
    const before = previous.shots.find(shot => shot.id === update.shotId);
    if (!before) throw planPatchFailure('planPatch.shots.shotId', 'unknown-shot', 'read-current-plan', patchIndex);
    const changes = Object.fromEntries(Object.entries(update.changes).filter(([, value]) => value !== undefined));
    const merged = { ...copy(before), ...copy(changes) };
    try {
      normalizeDirectorShotStructure(merged, project.story, false);
    } catch (error) {
      if (error.statusCode === 400) throw planPatchFailure('planPatch.shots.changes', 'invalid-shot-change', 'read-current-plan-and-patch-schema', patchIndex);
      throw error;
    }
    if (merged.camera !== undefined) try { normalizeDirectorCamera(merged.camera, merged, project.story); }
    catch { throw planPatchFailure('planPatch.shots.changes', 'invalid-shot-change', 'read-current-plan-and-patch-schema', patchIndex); }
    updates.set(update.shotId, { changes, merged });
  }
  const authored = { ...copy(previous), shots: previous.shots.map(shot => updates.get(shot.id)?.merged || copy(shot)) };
  let normalized;
  try {
    normalized = applyDirectorAuthoredPlanMaterials(project, normalizeDirectorPlan(authored, project.references, project.materials, project, { externalEditorial: true }), authored);
  } catch (error) {
    if (error.statusCode === 400) throw planPatchFailure('planPatch.shots.changes', 'invalid-shot-change', 'read-current-plan-and-patch-schema');
    throw error;
  }
  // Reuse existing validation, but do not turn full-plan normalization into a
  // write to another shot, plan text or an unmentioned canonical field. Old
  // server receipts remain historical; normal basis/current checks still apply.
  return { ...copy(previous), shots: previous.shots.map((shot, index) => {
    const update = updates.get(shot.id);
    return update ? { ...copy(shot), ...Object.fromEntries(Object.keys(update.changes).map(key => [key, copy(normalized.shots[index][key])])) } : copy(shot);
  }) };
}
function retainedPlanPatchScope(row) {
  if (row.kind !== 'plan-save' || typeof row.input_json !== 'string') return undefined;
  let input; try { input = JSON.parse(row.input_json); } catch { return undefined; }
  const patch = directorMcpPlanPatchSchema.safeParse(input.planPatch); if (!patch.success) return undefined;
  return { mode: 'shot-patch', scope: 'retained-request-not-current-semantic-diff',
    shots: patch.data.shots.map(update => ({ shotId: update.shotId, fields: Object.keys(update.changes).filter(key => update.changes[key] !== undefined).sort() })),
    preserves: ['story', 'plan-text', 'shot-order', 'unmentioned-shots-and-fields'] };
}
function authoringProjectView(project, capabilities = directorMcpCapabilities()) {
  return { ...Object.fromEntries(['id', 'revision', 'name', 'idea', 'script', 'style', 'targetSeconds', 'language', 'spokenLanguage', 'environmentId', 'recipeId', 'videoSettings',
    'references', 'story', 'plan', 'saveKind', 'savedAt', 'deletedAt', 'createdAt', 'updatedAt', 'authoring'].map(key => [key, copy(project[key])])), requestTrace: directorRequestTrace(project),
    capabilities, materialPreparation: directorMaterialPreparation(project), materialInventory: directorMaterialInventoryPreparation(project, { includeContext: false }) };
}

export async function verifyDirectorMcpReferenceSources(project, readSourceImage) {
  const knownSources = new Set(project.references.map(row => row.sourceId));
  const requested = [...['sourceId', 'lastSourceId', 'guideSourceId'].map(key => project.videoSettings?.[key]), ...(project.videoSettings?.referenceSourceIds || []),
    ...(project.plan?.shots || []).flatMap(shot => [shot.sourceId, shot.lastSourceId])].filter(Boolean);
  if (requested.some(id => !knownSources.has(id))) throw fail(400, 'Generation image sources must be among this external work’s verified cached references.');
  const receipts = [];
  for (const reference of project.references) {
    if (typeof readSourceImage !== 'function') throw fail(503, 'The owned Director reference reader is unavailable.');
    const image = await readSourceImage(project.environmentId, reference.sourceId);
    if (!Buffer.isBuffer(image?.buffer) || !image.buffer.length || image.id !== reference.sourceId || image.kind !== 'source'
      || !Number.isSafeInteger(image.width) || image.width < 1 || !Number.isSafeInteger(image.height) || image.height < 1 || image.size !== image.buffer.length)
      throw fail(409, 'This Director reference has no matching owned source image metadata and bytes.');
    const revision = createHash('sha256').update(image.buffer).digest('hex');
    if (image.digest !== revision) throw fail(409, 'This Director reference changed from its recorded source digest.');
    receipts.push({ referenceId: reference.id, sourceId: reference.sourceId, environmentId: project.environmentId, revision, width: image.width, height: image.height, origin: 'cached-source' });
  }
  return receipts;
}

export function createDirectorMcpAuthoring({ db, newProject, persist, stored, listStored, readSourceImage, assertOpen,
  readGuidanceRecipe = async () => undefined,
  validateReferenceChecks,
  resolveProductionPresentation = async () => { throw fail(503, 'The existing media owner is required for a production presentation.', 'director_production_media_unavailable'); },
  executionAvailable = () => false, executionState = () => undefined, filmAvailable = () => false, filmState = () => undefined, changesSince = () => undefined, requestOperation = () => undefined }) {
  db.exec('CREATE TABLE IF NOT EXISTS director_authoring_requests (request_id TEXT PRIMARY KEY, project_id TEXT NOT NULL, kind TEXT NOT NULL, intent_digest TEXT NOT NULL, applied_revision INTEGER NOT NULL, created_at TEXT NOT NULL, input_json TEXT NOT NULL);');
  const find = db.prepare('SELECT * FROM director_authoring_requests WHERE request_id=?');
  const insert = db.prepare('INSERT INTO director_authoring_requests(request_id,project_id,kind,intent_digest,applied_revision,created_at,input_json) VALUES(?,?,?,?,?,?,?)');
  const pending = new Set();
  const inputCalls = new WeakMap(), inputRejections = new WeakMap(), inputRequests = new Map();
  const actorKey = actor => digest(sanitizeMcpActor(actor) || null);
  const inputCall = (id, body) => {
    const call = {};
    if (body && typeof body === 'object') {
      inputCalls.set(body, call);
      if (requestId.safeParse(body.requestId).success) {
        const key = id + ':' + body.requestId;
        inputRequests.delete(key); inputRequests.set(key, call);
        if (inputRequests.size > 128) inputRequests.delete(inputRequests.keys().next().value);
      }
    }
    return call;
  };
  const capabilities = () => directorMcpCapabilities({ executionAvailable: executionAvailable(), filmAvailable: filmAvailable() });
  const projectView = (project, { uncommitted = false, includeState = true } = {}) => ({ ...authoringProjectView(project, capabilities()),
    ...(includeState && executionAvailable() ? { externalExecution: executionState(project.id, { includeItems: false }) } : {}), ...(includeState && filmAvailable() && !uncommitted ? { externalFilm: filmState(project.id, { compact: true }) } : {}) });
  const track = promise => { pending.add(promise); promise.then(() => pending.delete(promise), () => pending.delete(promise)); return promise; };
  const receipt = (row, { includePlanUpdate = true } = {}) => {
    const planUpdate = includePlanUpdate ? retainedPlanPatchScope(row) : undefined;
    return { requestId: row.request_id, projectId: row.project_id, kind: row.kind, appliedRevision: row.applied_revision, createdAt: row.created_at,
      ...(row.operation_id ? { operationId: row.operation_id } : {}), ...(planUpdate ? { planUpdate } : {}) };
  };
  function external(id, { includeDeleted = false } = {}) {
    assertOpen(); const project = stored(id, { includeDeleted });
    if (!isExternalDirector(project) || project.authoring.genre !== 'film') throw fail(409, 'This is an existing local Director work. It is preserved and is not converted by the external authoring tools.', 'director_external_owner_required');
    if (!project.authoring.requestSources) {
      const sources = db.prepare("SELECT request_id,kind,input_json FROM director_authoring_requests WHERE project_id=? AND kind IN ('create','requirements-save') ORDER BY applied_revision").all(id)
        .map(row => ({ requestId: row.request_id, kind: row.kind, text: JSON.parse(row.input_json)[row.kind === 'create' ? 'originalRequest' : 'userInstruction'] }));
      project.authoring.requestSources = sources.length ? sources : [{ requestId: null, kind: 'legacy-original-request', text: project.authoring.originalRequest || '' }];
    }
    return project;
  }
  function replay(id, intent) {
    const row = find.get(id); if (!row) return null;
    if (row.intent_digest !== intent) throw fail(409, 'This Director request ID is already bound to different authoring input.', 'director_external_request_conflict');
    return { project: projectView(external(row.project_id, { includeDeleted: true })), receipt: receipt(row), reused: true };
  }
  function commit(project, input, kind, intent, authoredInput) {
    const row = { request_id: input.requestId, project_id: project.id, kind, intent_digest: intent, applied_revision: project.revision + 1, created_at: new Date().toISOString(), input_json: authoredInput };
    project.authoring.lastMutation = receipt(row, { includePlanUpdate: false });
    if (Buffer.byteLength(JSON.stringify(projectView(project, { uncommitted: true }))) > 400000) throw fail(413, 'This authored work exceeds one exact Director response. Keep the complete document below 400,000 UTF-8 bytes; no write was applied.');
    const saved = persist(project, { afterWrite: () => insert.run(row.request_id, row.project_id, row.kind, row.intent_digest, row.applied_revision, row.created_at, authoredInput) });
    return { project: projectView(saved), receipt: receipt(row), reused: false };
  }
  async function sources(project) {
    return verifyDirectorMcpReferenceSources(project, readSourceImage);
  }
  function resolveResumeInstruction(project, input, update) {
    const invalid = () => fail(409, 'Resume requires the latest exact retained subsequent user instruction recorded after STOP.', 'director_production_resume_invalid');
    // A read/resume, mode change, old request or model-supplied authority flag
    // cannot remove STOP. Only the existing retained user-instruction journal
    // provides the exact source; it remains a client report, not human proof.
    if (Object.keys(input).some(key => !['requestId', 'expectedRevision', 'productionUpdate'].includes(key))) throw invalid();
    const latest = project.authoring.requestSources?.at(-1), source = find.get(update.sourceRequestId);
    if (!project.authoring.production?.stopped || !source || source.project_id !== project.id || source.kind !== 'requirements-save'
      || latest?.requestId !== source.request_id || latest.kind !== 'requirements-save' || latest.text !== update.userInstruction
      || JSON.parse(source.input_json).userInstruction !== update.userInstruction) throw invalid();
    const stop = db.prepare("SELECT request_id,applied_revision,input_json FROM director_authoring_requests WHERE project_id=? AND kind='plan-save' ORDER BY applied_revision DESC").all(project.id)
      .find(row => { const change = JSON.parse(row.input_json).productionUpdate; return change?.kind === 'choose' && change.action === 'stop'; });
    if (!stop || source.applied_revision <= stop.applied_revision
      || (project.authoring.production.resumptions || []).some(row => row.sourceRequestId === update.sourceRequestId)) throw invalid();
    return { projectId: project.id, sourceRequestId: source.request_id, userInstruction: update.userInstruction,
      sourceRevision: source.applied_revision, stopRequestId: stop.request_id, stopRevision: stop.applied_revision };
  }
  async function create(body) {
    assertOpen(); const input = parseDirectorMcp(directorMcpCreateSchema, body), authoredInput = JSON.stringify(body), intent = digest({ kind: 'create', input: JSON.parse(authoredInput) });
    const reused = replay(input.requestId, intent); if (reused) return reused;
    const { requestId: _requestId, originalRequest, inputMode, genre, requirements = [], requestInterpretation, ...settings } = input;
    assertDirectorRequirementRegistration(requirements);
    const project = newProject({ ...settings, idea: originalRequest });
    const referenceReceipts = await sources(project); assertOpen();
    const concurrent = replay(input.requestId, intent); if (concurrent) return concurrent;
    if (listStored().length >= 300) throw fail(409, 'The Director project limit has been reached.');
    project.authoring = { schemaVersion: 1, mode: 'external-mcp', genre, inputMode, originalRequest, requirements: copy(requirements), requirementsVersion: 0, referenceReceipts,
      materialPreparationVersion: 1, materialInventoryVersion: 1, state: 'awaiting-ai', production: createDirectorProductionState() };
    project.authoring.requestSources = [{ requestId: input.requestId, kind: 'create', text: originalRequest }];
    if (requestInterpretation) project.authoring.requestInterpretation = validateDirectorRequestInterpretation(project, requestInterpretation);
    return commit(project, input, 'create', intent, authoredInput);
  }
  async function isCorrectablePreAdmissionRejection(id, request, error, actor) {
    const proof = error && typeof error === 'object' ? inputRejections.get(error) : null;
    const exactCall = () => proof && inputRejections.get(error) === proof && request?.method === 'POST'
      && request.path === '/api/director/mcp/projects/' + id + '/plan' && proof.projectId === id
      && request.body === proof.body && inputCalls.get(request.body) === proof.call
      && inputRequests.get(id + ':' + proof.requestId) === proof.call && proof.call.commitStarted !== true
      && request.body.requestId === proof.requestId && request.body.expectedRevision === proof.revision
      && error.statusCode === proof.statusCode && error.code === proof.code && error.statusCode === 409
      && actorKey(actor) === proof.actorKey;
    if (!exactCall()) return false;
    try {
      const value = external(id);
      if (value.revision !== proof.revision || value.authoring.production?.stopped || find.get(proof.requestId)
        || digest(value) !== proof.workFingerprint || digest(request.body) !== proof.inputDigest) return false;
      const observed = await sources(value); assertOpen();
      const latest = external(id);
      return exactCall() && latest.revision === proof.revision && !latest.authoring.production?.stopped
        && !find.get(proof.requestId) && digest(latest) === proof.workFingerprint
        && digest(request.body) === proof.inputDigest && digest(observed) === proof.referenceFingerprint;
    } catch { return false; }
  }
  async function save(id, body, actor) {
    const call = inputCall(id, body);
    try { return await saveInput(id, body, actor, call); }
    catch (error) {
      if (error && typeof error === 'object' && inputRejections.get(error)?.call !== call) inputRejections.delete(error);
      throw error;
    }
  }
  async function saveInput(id, body, actor, call) {
    assertOpen(); const input = parseDirectorMcp(directorMcpPlanSaveSchema, body), authoredInput = JSON.stringify(body), intent = digest({ kind: 'plan-save', projectId: id, input: JSON.parse(authoredInput) });
    const reused = replay(input.requestId, intent); if (reused) return reused;
    let project = external(id);
    if (project.revision !== input.expectedRevision) throw fail(409, 'This Director work changed. Read the current revision before applying authored changes.', 'director_revision_conflict');
    if (project.execution || project.production || project.ai) throw fail(409, 'This external work has production state outside the authoring-only contract. It was preserved.');
    const originalWorkFingerprint = digest(project), referenceFingerprint = digest(project.authoring.referenceReceipts || []);
    let domainScope = 'story';
    try {
      if (input.story) {
        const previousStory = project.story;
        const nextStory = applyDirectorAuthoredStoryMaterials(project, normalizeDirectorStoryDraft(input.story, project, { output: false, previous: previousStory || undefined, externalEditorial: true,
          mode: input.story.mode || (project.authoring.inputMode === 'blank' ? 'random' : 'references') }), input.story);
        nextStory.fingerprint = directorStoryFingerprint(nextStory);
        if (input.story.materials !== undefined) project.authoring.materialPreparationVersion = 1;
        // Keep a semantic no-op from invalidating exact retained scene/review
        // bases solely through a fresh normalization timestamp. Every other
        // normalized field, including source/authority receipts, must match.
        project.story = previousStory && digest({ ...previousStory, updatedAt: null }) === digest({ ...nextStory, updatedAt: null })
          ? previousStory : nextStory;
      }
      if (input.plan) {
        domainScope = 'plan';
        if (!project.story) throw fail(409, 'Save the external story before its shot plan, or provide both in the same authored write.');
        for (const [index, shot] of input.plan.shots.entries()) {
          domainScope = 'plan.shots[' + index + ']';
          normalizeDirectorShotStructure(shot, project.story, false);
          if (shot.camera !== undefined) try { normalizeDirectorCamera(shot.camera, shot, project.story); }
          catch { throw fail(400, 'Use supported camera choices and story-bound focus or visible cast.', 'director_mcp_camera_invalid'); }
        }
        domainScope = 'plan';
        project.plan = applyDirectorAuthoredPlanMaterials(project, normalizeDirectorPlan({ ...input.plan, storyId: project.story.id,
          storyFingerprint: directorStoryFingerprint(project.story) }, project.references, project.materials, project, { externalEditorial: true }), input.plan);
      } else if (input.story && project.plan) {
        // Preserve the prior plan and its original story binding. A new story is
        // never permission to silently adopt old directions as a current plan.
        project.authoring.planStale = project.plan.storyFingerprint !== directorStoryFingerprint(project.story);
      }
      if (input.planPatch) project.plan = patchDirectorPlan(project, input.planPatch);
    } catch (error) {
      if (error.statusCode === 400 && !error.code) {
        const diagnostic = directorMcpAuthoringDomainDiagnostics(error.message, domainScope);
        error.code = diagnostic ? 'director_mcp_domain_invalid' : 'director_mcp_input_invalid';
        if (diagnostic) Object.assign(error, diagnostic);
      }
      throw error;
    }
    if (input.plan) project.authoring.planStale = false;
    if (input.soundPlan) project.authoring.soundPlan = validateDirectorSoundPlan(project, input.soundPlan);
    if (input.referenceChecks) {
      if (typeof validateReferenceChecks !== 'function') throw fail(503, 'The owned reference-image evidence validator is unavailable.', 'director_material_inspection_unavailable');
      await validateReferenceChecks({ project, checks: input.referenceChecks, actor });
      project.authoring.referenceChecks = [...(project.authoring.referenceChecks || []), ...directorReferenceCheckRecords(project, input.referenceChecks, actor)];
    }
    if (input.materialInventory) {
      project.authoring.materialInventoryVersion = 1;
      project.authoring.materialInventory = directorMaterialInventoryRecord(project, input.materialInventory, actor, input.requestId, {
        onInputRejected: error => inputRejections.set(error, { projectId: id, requestId: input.requestId, revision: input.expectedRevision,
          body, call, inputDigest: digest(JSON.parse(authoredInput)), workFingerprint: originalWorkFingerprint, referenceFingerprint,
          actorKey: actorKey(actor), statusCode: error.statusCode, code: error.code }),
      });
    }
    if (input.productionUpdate) {
      const resolvedResume = input.productionUpdate.kind === 'resume' ? resolveResumeInstruction(project, input, input.productionUpdate) : undefined;
      let resolvedAssessment;
      if (input.productionUpdate.kind === 'choose') {
        const shown = project.authoring.production?.presentations?.find(item => item.id === input.productionUpdate.presentationId);
        if (shown) resolvedAssessment = (await resolveProductionPresentation(project, { kind: 'present', presentationId: shown.id, shotId: shown.shotId,
          operationId: shown.operationId, sourceRevision: shown.sourceRevision, range: shown.range,
          ...(shown.cumulativeRender ? { cumulativeRenderId: shown.cumulativeRender.id, cumulativeSourceRevision: shown.cumulativeRender.sourceRevision } : {}) }, actor,
        { choiceAction: input.productionUpdate.action, reviewId: input.productionUpdate.reviewId,
          authority: input.productionUpdate.authority, connectionReviewId: input.productionUpdate.connectionReviewId })).assessment;
      }
      const resolvedPresentation = input.productionUpdate.kind === 'present'
        ? await resolveProductionPresentation(project, input.productionUpdate, actor) : undefined;
      project = applyDirectorProductionUpdate(project, input.productionUpdate, { resolvedPresentation, resolvedAssessment, resolvedResume, actor });
    }
    if (input.appliedGuidance) project.authoring.appliedGuidance = assertDirectorMcpAppliedGuidance(input.appliedGuidance,
      { recipe: input.appliedGuidance.recipeRules ? await readGuidanceRecipe(project) : undefined });
    if (input.repairDecisions) project.authoring.repairDecisions = [...(project.authoring.repairDecisions || []),
      { requestId: input.requestId, decisions: copy(input.repairDecisions), authority: 'client-declared-options-and-choice' }];
    if (input.requestInterpretation) project.authoring.requestInterpretation = validateDirectorRequestInterpretation(project, input.requestInterpretation);
    if (input.plan || input.planPatch || input.requestInterpretation) project.authoring.planRequestTrace = { requestId: input.requestId, fingerprint: directorRequestTrace(project).fingerprint };
    const observed = await sources(project); assertOpen();
    const concurrent = replay(input.requestId, intent); if (concurrent) return concurrent;
    const latest = external(id);
    if (latest.revision !== input.expectedRevision) throw fail(409, 'This Director work changed while its references were checked. Your authored changes were not applied.', 'director_revision_conflict');
    if (digest(observed) !== digest(project.authoring.referenceReceipts)) throw fail(409, 'The original Director reference changed. Preserve the prior source and start another external work with its current reference.', 'director_external_reference_changed');
    call.commitStarted = true;
    return commit(project, input, 'plan-save', intent, authoredInput);
  }
  async function requirementsSave(id, body) {
    assertOpen(); const input = parseDirectorMcp(directorMcpRequirementsSaveSchema, body), authoredInput = JSON.stringify(body);
    const intent = digest({ kind: 'requirements-save', projectId: id, input: JSON.parse(authoredInput) });
    const reused = replay(input.requestId, intent); if (reused) return reused;
    const project = external(id);
    if (project.revision !== input.expectedRevision) throw fail(409, 'This Director work changed. Read the current revision before replacing its requirements.', 'director_revision_conflict');
    assertDirectorRequirementRegistration(input.requirements);
    const known = new Set(project.references.map(row => row.id));
    if (input.requirements.some(row => row.sourceIds?.some(sourceId => !known.has(sourceId))))
      throw fail(400, 'Requirement sourceIds must refer to this work’s existing distinct reference IDs.');
    const version = project.authoring.requirementsVersion ?? 0;
    if (!Number.isSafeInteger(version) || version < 0 || version >= Number.MAX_SAFE_INTEGER)
      throw fail(409, 'The retained requirements version is invalid. Preserve this work and inspect its exact history.');
    const criteriaChanged = digest(project.authoring.requirements || []) !== digest(input.requirements);
    project.authoring.requirements = copy(input.requirements);
    project.authoring.requirementsVersion = version + 1;
    project.authoring.requestSources.push({ requestId: input.requestId, kind: 'requirements-save', text: input.userInstruction });
    if (input.requestInterpretation) project.authoring.requestInterpretation = validateDirectorRequestInterpretation(project, input.requestInterpretation);
    project.authoring.requirementsChange = { requestId: input.requestId, authority: 'client-reported-user-instruction',
      humanAttestationVerifiedByServer: false, inputReadReference: { requestId: input.requestId, includeInput: true } };
    project.authoring.state = 'awaiting-ai';
    const response = commit(project, input, 'requirements-save', intent, authoredInput);
    return { ...response, authority: copy(project.authoring.requirementsChange), impacts: { criteriaChanged,
      currentReviewsAndDelivery: criteriaChanged ? 'recheck-against-current-requirements' : 'requirements-content-unchanged',
      originalsAndHistoryPreserved: true } };
  }
  async function referencesAdd(id, body) {
    assertOpen(); const input = parseDirectorMcp(directorMcpReferencesAddSchema, body), authoredInput = JSON.stringify(body);
    const intent = digest({ kind: 'references-add', projectId: id, input: JSON.parse(authoredInput) });
    const reused = replay(input.requestId, intent); if (reused) return reused;
    const project = external(id);
    if (project.revision !== input.expectedRevision) throw fail(409, 'This Director work changed. Read the current revision before adding references.', 'director_revision_conflict');
    if (!project.environmentId) throw fail(409, 'Bind this work to its registered source environment before adding references.', 'director_external_environment_unavailable');
    const originalReferences = copy(project.references), originalReceipts = copy(project.authoring.referenceReceipts || []);
    const referenceIds = new Set(originalReferences.map(row => row.id)), sourceIds = new Set(originalReferences.map(row => row.sourceId));
    if (originalReferences.length + input.references.length > 9) throw fail(400, 'Keep at most nine total references in this Film work.');
    if (input.references.some(row => referenceIds.has(row.id) || sourceIds.has(row.sourceId)))
      throw fail(409, 'Only append new reference and prepared source identities; existing references cannot be replaced or relabelled.', 'director_external_reference_changed');
    project.references = [...originalReferences, ...copy(input.references)];
    const observed = await sources(project); assertOpen();
    const concurrent = replay(input.requestId, intent); if (concurrent) return concurrent;
    const latest = external(id);
    if (latest.revision !== input.expectedRevision)
      throw fail(409, 'This Film work changed while its references were checked. Read its current version before adding sources.', 'director_revision_conflict');
    if (digest(observed.slice(0, originalReferences.length)) !== digest(originalReceipts))
      throw fail(409, 'An original reference changed. Preserve its recorded source and inspect the existing work; no reference was replaced.', 'director_external_reference_changed');
    project.authoring.referenceReceipts = observed;
    return { ...commit(project, input, 'references-add', intent, authoredInput), addedReferenceIds: input.references.map(row => row.id),
      referenceUse: 'explicit-plan-or-generation-selection-required', originalsAndHistoryPreserved: true };
  }
  function get(id, { includeState = true } = {}) { return { project: projectView(external(id), { includeState }) }; }
  function request(id, { includeInput = false } = {}) {
    assertOpen(); const parsed = requestId.safeParse(id); if (!parsed.success) throw fail(400, 'Use the exact original Director request ID.');
    if (typeof includeInput !== 'boolean') throw fail(400, 'Choose whether to read the exact authored input.');
    const row = find.get(id); if (!row) throw fail(404, 'This request is not in retained Director authoring history. Read existing works before creating new work to recover an uncertain reply.');
    const project = external(row.project_id, { includeDeleted: true });
    return { receipt: receipt(row), project: { id: project.id, revision: project.revision, name: project.name, deletedAt: project.deletedAt },
      ...(includeInput ? { authoredInput: JSON.parse(row.input_json) } : {}),
      ...(row.operation_id ? { operation: requestOperation(id) } : {}),
      nextAction: project.deletedAt ? 'inspect_deleted_work_without_restoring' : 'read_current_project' };
  }
  function list({ offset = 0, limit = 30, includeDeleted = false } = {}) {
    assertOpen(); const parsed = z.strictObject({ offset: z.number().int().min(0), limit: z.number().int().min(1).max(100), includeDeleted: z.boolean() }).safeParse({ offset, limit, includeDeleted });
    if (!parsed.success) throw fail(400, 'Choose a bounded Director work page.');
    const projects = listStored({ includeDeleted }).filter(isExternalDirector);
    return { offset, total: projects.length, items: projects.slice(offset, offset + limit).map(project => Object.fromEntries(['id', 'revision', 'name', 'saveKind', 'savedAt', 'deletedAt', 'createdAt', 'updatedAt'].map(key => [key, project[key]]))) };
  }
  function resume(id, lastSeenRevision) {
    const project = external(id);
    if (lastSeenRevision !== undefined && (!Number.isSafeInteger(lastSeenRevision) || lastSeenRevision < 0 || lastSeenRevision > project.revision)) throw fail(400, 'Choose an existing last-seen Director revision.');
    const execution = executionAvailable() ? executionState(id, { limit: 10 }) : undefined;
    const changes = changesSince(id, project.revision, { afterRevision: lastSeenRevision ?? 0, offset: 0, limit: 30 });
    const response = { project: projectView(project), lastSeenRevision: lastSeenRevision ?? null, currentRevision: project.revision,
      fullRefreshRequired: lastSeenRevision !== project.revision || changes?.fullRefreshRequired === true, changeHistoryComplete: changes?.historyComplete === true, operations: execution?.operations || [],
      ...(execution ? { execution } : {}),
      ...(filmAvailable() ? { film: filmState(id, { compact: true }) } : {}),
      ...(changes ? { changes } : {}),
      nextActions: ['read_current_authored_work', project.story ? 'save_or_revise_authored_plan' : 'write_and_save_story',
        ...(execution ? ['inspect_retained_operations_and_todos_before_admitting_new_work'] : [])],
      message: execution ? 'The exact saved plan, todo declarations and owned operation state are preserved. Unreviewed candidate files do not complete a film; AI reasoning is not run in the background.'
        : 'The current authored snapshot is preserved. Director execution and media review are not implemented in this slice; no AI reasoning runs in the background.' };
    // Large authored documents remain exact. Execution records have their own
    // explicitly paged read path instead of duplicating or truncating them here.
    if (execution && Buffer.byteLength(JSON.stringify(response)) > 460000) {
      response.execution = { ...executionState(id, { limit: 10, includeItems: false }), detailsRequirePage: true };
      response.operations = [];
    }
    if (changes && Buffer.byteLength(JSON.stringify(response)) > 460000) response.changes = { ...changes, items: [], detailsRequirePage: true,
      readReference: { projectId: id, afterRevision: changes.afterRevision, offset: 0, limit: 30 } };
    return response;
  }
  async function handle({ method, path, body = {}, query, actor }) {
    const prefix = '/api/director/mcp';
    if (path !== prefix && !path.startsWith(prefix + '/')) return null;
    const values = query?.entries ? Object.fromEntries(query.entries()) : query || {};
    const getQuery = allowed => { if (Object.keys(values).some(key => !allowed.includes(key))) throw fail(400, 'Use only the declared external Director query fields.'); return values; };
    if (path === prefix + '/capabilities' && method === 'GET') { getQuery([]); return { data: capabilities() }; }
    if (path === prefix + '/projects') {
      if (method === 'POST') return { status: 201, data: await create(body) };
      if (method === 'GET') { getQuery(['offset', 'limit', 'includeDeleted']); if (values.includeDeleted !== undefined && !['true', 'false'].includes(values.includeDeleted)) throw fail(400, 'Choose whether to include deleted Director works.');
        return { data: list({ ...(values.offset === undefined ? {} : { offset: Number(values.offset) }), ...(values.limit === undefined ? {} : { limit: Number(values.limit) }), includeDeleted: values.includeDeleted === 'true' }) }; }
      throw fail(405, 'Use GET or POST for external Director works.');
    }
    const exactRequest = /^\/api\/director\/mcp\/requests\/([^/]+)$/.exec(path);
    if (exactRequest && method === 'GET') { getQuery(['includeInput']); if (values.includeInput !== undefined && !['true', 'false'].includes(values.includeInput)) throw fail(400, 'Choose whether to read the exact authored input.');
      return { data: request(exactRequest[1], { includeInput: values.includeInput === 'true' }) }; }
    const match = /^\/api\/director\/mcp\/projects\/([A-Za-z0-9_-]{1,200})(?:\/(plan|requirements|references-add|resume))?$/.exec(path);
    if (match && method === 'GET' && !match[2]) { getQuery([]); return { data: get(match[1]) }; }
    if (match?.[2] === 'plan' && method === 'POST') return { data: await save(match[1], body, actor) };
    if (match?.[2] === 'requirements' && method === 'POST') { getQuery([]); return { data: await requirementsSave(match[1], body) }; }
    if (match?.[2] === 'references-add' && method === 'POST') { getQuery([]); return { data: await referencesAdd(match[1], body) }; }
    if (match?.[2] === 'resume' && method === 'GET') { getQuery(['lastSeenRevision']); return { data: resume(match[1], values.lastSeenRevision === undefined ? undefined : Number(values.lastSeenRevision)) }; }
    throw fail(match || exactRequest ? 405 : 404, 'This external Director action is not implemented in the authoring-only slice.');
  }
  return { create: body => track(create(body)), save: (id, body, actor) => track(save(id, body, actor)), requirementsSave: (id, body) => track(requirementsSave(id, body)), referencesAdd: (id, body) => track(referencesAdd(id, body)), get, list, request, resume,
    isCorrectablePreAdmissionRejection: (...args) => track(isCorrectablePreAdmissionRejection(...args)),
    requestOwner: id => { assertOpen(); if (!requestId.safeParse(id).success) throw fail(400, 'Use the exact original Director request ID.'); return find.get(id)?.project_id || null; },
    handle: value => track(handle(value)), drain: () => Promise.allSettled([...pending]), capabilities };
}
