import { randomInt, createHash } from 'node:crypto';
import { directorStoryFingerprint } from './director-story.mjs';
import { directorPlanFingerprint } from './director-review.mjs';
import { directorVideoSettings, compileDirectorReferencePrompt } from './director-video-settings.mjs';
import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';
import { directorDerivedReferenceDependencies, assertDirectorDerivedReferenceSnapshotIntegrity } from './director-mcp-derived-references.mjs';
import { DIRECTOR_MCP_RECIPE_RULE_FIELDS, assertDirectorMcpGenerationGuidance, directorMcpRecipeRules } from './director-mcp-guidance.mjs';
import { prepareDirectorSoundGeneration } from './director-mcp-sound-plan.mjs';
import { assertDirectorMaterialPreparation } from './director-mcp-materials.mjs';
import { directorProductionShotBasis } from './director-mcp-production.mjs';
import { directorFinalPromptAudit } from './director-mcp-prompt-audit.mjs';
import { isH3VideoRecipe } from '../src/composer-video-recipe-family.js';
import { readDirectorMediaReferenceReceipts, verifyDirectorMediaReferenceReceipts } from './director-mcp-media-references.mjs';

const copy = value => structuredClone(value);
const fail = (statusCode, message, code = 'director_external_execution_invalid') => Object.assign(new Error(message), { statusCode, code });
const inputRejections = new WeakMap(), inputContexts = new WeakMap();
const plain = value => value && typeof value === 'object' && !Array.isArray(value);

// Only errors created by this compiler's synchronous authored-input checks
// qualify. Sources, environment/catalog/preflight ports and native postconditions
// cannot turn their own errors or serialized lookalikes into this evidence.
export const isDirectorExternalInputRejection = (error, context) => Boolean(context && inputContexts.get(context)
  && inputRejections.get(error) === inputContexts.get(context));

export async function verifyDirectorExternalSources(snapshot, readSourceImage) {
  assertDirectorDerivedReferenceSnapshotIntegrity(snapshot);
  for (const receipt of snapshot.sourceReceipts || []) {
    if (typeof readSourceImage !== 'function') throw fail(503, 'The owned source reader is unavailable.');
    const image = await readSourceImage(snapshot.environmentId, receipt.sourceId);
    if (!Buffer.isBuffer(image?.buffer) || image.kind !== 'source' || image.id !== receipt.sourceId
      || image.size !== image.buffer.length || image.digest !== receipt.revision
      || digestBytes(image.buffer) !== receipt.revision || image.width !== receipt.width || image.height !== receipt.height)
      throw fail(409, 'The exact source pixels changed. Preserve this operation and read the current work.', 'director_external_reference_changed');
  }
  await verifyDirectorMediaReferenceReceipts(snapshot, readSourceImage);
}

// Source receipts use byte SHA-256, rather than canonical JSON hashing.
const digestBytes = bytes => createHash('sha256').update(bytes).digest('hex');

export function createDirectorExternalCompiler({ videoCatalog, videoPreflight, getEnvironment, readSourceImage }) {
  return async (project, { shotId, executionInput }, inputContext) => {
    const call = {};
    if (inputContext && typeof inputContext === 'object') inputContexts.set(inputContext, call);
    const inputFailure = (...args) => { const error = fail(...args); inputRejections.set(error, call); return error; };
    const inputCheck = check => {
      try { return check(); }
      catch (error) { if ([400, 409].includes(error?.statusCode)) inputRejections.set(error, call); throw error; }
    };
    const unsupported = (message, capabilityReason) => Object.assign(inputFailure(409, message, 'director_external_unsupported_capability'), { capabilityReason });
    if (project.authoring?.mode !== 'external-mcp' || project.authoring.genre !== 'film') throw fail(409, 'Choose an external Film work.');
    if (!project.story || !project.plan || project.authoring.planStale || project.plan.storyId !== project.story.id
      || project.plan.storyFingerprint !== directorStoryFingerprint(project.story))
      throw fail(409, 'Save a plan bound to the current authored story.', 'director_external_plan_stale');
    const index = project.plan.shots.findIndex(shot => shot.id === shotId), shot = project.plan.shots[index];
    if (!shot) throw fail(404, 'Choose a current saved shot.');
    const materialPreparation = assertDirectorMaterialPreparation(project, shotId);
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(shot.id)) throw unsupported('This saved shot identity exceeds the shared Video execution format; preserve the authored work and use a supported shot identity before admission.', 'shot-identity');
    if (shot.connection !== 'cut') throw unsupported('This execution slice supports independent cuts only; continuation is not silently converted.', 'noncut-connection');
    if (!plain(executionInput) || typeof executionInput.prompt !== 'string' || !executionInput.prompt.trim())
      throw inputFailure(400, 'Supply the exact authored generation prompt.');
    await getEnvironment(project.environmentId);
    const recipe = (await videoCatalog(project.environmentId)).recipes?.find(row => row.id === project.recipeId);
    if (!recipe?.available) throw fail(409, recipe?.reason || 'Prepare the selected live video profile.', 'director_video_setup_required');
    const appliedGuidance = inputCheck(() => assertDirectorMcpGenerationGuidance(project.authoring.appliedGuidance, { recipe }));
    const sound = inputCheck(() => prepareDirectorSoundGeneration(project, shotId, executionInput, recipe));
    const recipeRules = directorMcpRecipeRules(recipe);
    const overrides = executionInput.settings || {};
    if (overrides.recipeId && overrides.recipeId !== project.recipeId) throw inputFailure(409, 'Save a work with the intended recipe before executing it.');
    const configured = { ...project, videoSettings: { ...copy(project.videoSettings || {}), ...copy(overrides),
      models: { ...copy(project.videoSettings?.models || {}), ...copy(overrides.models || {}) },
      output: { ...copy(project.videoSettings?.output || {}), ...copy(overrides.output || {}) },
      ...(sound.enabled === undefined ? {} : { generateAudio: sound.enabled }) } };
    const { base, random, fps, grid, offset, lowest, highest, samplingDefinition } = inputCheck(() => directorVideoSettings(configured, recipe));
    if (base.output?.format && !['mp4', 'webm', 'avi'].includes(base.output.format))
      throw unsupported('Choose a video-file output format for this Film candidate; animated image output is not silently treated as video.', 'output-format');
    if (!Number.isFinite(shot.duration) || shot.duration <= 0 || shot.duration * fps > highest + .001)
      throw inputFailure(409, 'Split this authored shot to fit the live recipe frame limit.', 'director_duration_requires_split');
    const frames = Math.max(lowest, offset + Math.ceil((shot.duration * fps - offset) / grid.step) * grid.step);
    const references = project.references || [], referenceIds = materialPreparation.enabled ? materialPreparation.selectedReferenceIds : shot.referenceIds || [];
    const selected = referenceIds.map(id => {
      const reference = references.find(row => row.id === id);
      if (!reference) throw fail(409, 'A selected reference no longer belongs to the work.');
      return reference;
    });
    const settings = { ...base, frames, prompt: sound.prompt };
    if (random) settings.seed = randomInt(0, 2147483647);
    const explicitSource = overrides.sourceId || shot.sourceId || base.sourceId;
    const endingSource = overrides.lastSourceId || shot.lastSourceId || base.lastSourceId;
    // A saved work mode is an authored choice even when this execution only
    // supplies a prompt. Infer a mode only when neither level selected one.
    const mode = overrides.mode ?? project.videoSettings?.mode
      ?? (recipe.supportsReferenceImages ? 'reference' : explicitSource || selected.length === 1 ? 'image' : 'text');
    if (!recipe.modes?.includes(mode)) throw unsupported('The selected recipe does not support this explicit input mode.', 'unsupported-mode');
    settings.mode = mode;
    if (mode === 'reference') {
      if (explicitSource || endingSource) throw inputFailure(409, 'Use the reference profile’s explicit reference or guide image inputs; a starting/ending source is not silently discarded.');
      const ids = overrides.referenceSourceIds || (selected.length ? selected.map(row => row.sourceId) : base.referenceSourceIds);
      if (!Array.isArray(ids) || !ids.length && !settings.referenceVideoSourceIds?.length || ids.length > (recipe.maxReferenceImages || 9) || new Set(ids).size !== ids.length)
        throw inputFailure(409, 'Select distinct owned images required by the reference recipe.');
      settings.referenceSourceIds = copy(ids);
      const ordered = ids.map(id => references.find(row => row.sourceId === id)?.id);
      if (ordered.some(id => !id) || selected.some(row => !ids.includes(row.sourceId))) throw inputFailure(409, 'Keep every selected reference in the exact native input order.');
      settings.prompt = inputCheck(() => compileDirectorReferencePrompt(settings.prompt, references, ordered, true));
      delete settings.sourceId; delete settings.lastSourceId;
      settings.refImageSize ??= 'match';
    } else {
      if (settings.guideSourceId) throw unsupported('This input mode cannot silently discard an authored guide image.', 'guide-conflict');
      if (settings.referenceSourceIds?.length) throw unsupported('This input mode cannot silently discard an explicit reference image list.', 'reference-list-conflict');
      delete settings.referenceSourceIds; delete settings.refImageSize; delete settings.guideSourceId;
      if (mode === 'image') {
        if (selected.length > 1) throw unsupported('This image profile cannot consume multiple authored references.', 'multiple-start-references');
        settings.sourceId = explicitSource || selected[0]?.sourceId;
        if (!settings.sourceId || selected.some(row => row.sourceId !== settings.sourceId)) throw inputFailure(409, 'Select the exact owned starting image.');
        if (endingSource) settings.lastSourceId = endingSource;
      } else {
        if (selected.length || explicitSource || endingSource || base.guideSourceId)
          throw unsupported('Text mode cannot silently discard this shot’s authored image inputs.', 'text-mode-has-image-inputs');
        delete settings.sourceId; delete settings.lastSourceId;
      }
      // H3's first/last-frame instructions use Picture ordinals even when the
      // input is a pinned sourceId rather than a reference-image list. Only
      // the actual image slots qualify; source ownership is checked below.
      const nativePictureCount = isH3VideoRecipe(recipe) && mode === 'image'
        ? 1 + Number(Boolean(settings.lastSourceId)) : 0;
      settings.prompt = inputCheck(() => compileDirectorReferencePrompt(settings.prompt, references, [], false, null, { nativePictureCount }));
    }
    const mediaSourceReceipts = await readDirectorMediaReferenceReceipts(project.environmentId, settings, readSourceImage);
    const sourceIds = [...new Set([settings.sourceId, settings.lastSourceId, settings.guideSourceId, ...(settings.referenceSourceIds || [])].filter(Boolean))];
    if (materialPreparation.enabled && sourceIds.some(sourceId => !selected.some(reference => reference.sourceId === sourceId)))
      throw Object.assign(fail(409, 'Bind every actual generation image to this shot or its declared materials and inspect it before admission.', 'director_material_input_unbound'),
        { materialIssue: { field: 'plan.shots.referenceIds', nextAction: 'Save the exact intended image binding, read its current image evidence and record referenceChecks before generation. No text fallback was made.' } });
    const derived = directorDerivedReferenceDependencies(project, { shotId, sourceIds });
    const sourceReceipts = sourceIds.map(id => {
      const receipt = (project.authoring.referenceReceipts || []).find(row => row.sourceId === id && row.environmentId === project.environmentId);
      if (!receipt) throw fail(409, 'Every generation image must have a pinned receipt in this external work.', 'director_external_reference_receipt_missing');
      const dependency = derived.dependencies.find(value => value.sourceId === id);
      return { ...copy(receipt), ...(dependency ? { dependencyFingerprint: digest(dependency) } : {}) };
    });
    await verifyDirectorExternalSources({ environmentId: project.environmentId, sourceReceipts,
      ...(mediaSourceReceipts.length ? { mediaSourceReceipts, scene: { settings } } : {}) }, readSourceImage);
    // This existing native preflight validates graph/model/audio capabilities
    // using placeholders. It does not upload images, run a writer or submit GPU work.
    const admitted = await videoPreflight(project.environmentId, { settings });
    const native = admitted?.settings;
    if (!plain(native) || ['width', 'height', 'frames', 'fps', 'steps', 'cfg', 'seed'].some(key => !Number.isFinite(native[key]))
      || !native.models?.primary || native.prompt !== settings.prompt || native.mode !== mode)
      throw fail(502, 'The native profile did not return the complete exact authored settings.', 'director_settings_incomplete');
    if (sound.enabled !== undefined && native.generateAudio !== sound.enabled)
      throw fail(409, 'The native profile changed the planned audio switch.', 'director_sound_plan_conflict');
    for (const key of ['sourceId', 'lastSourceId', 'guideSourceId', 'referenceSourceIds', 'referenceVideoSourceIds', 'referenceAudioSourceIds', 'contextWindows'])
      if (digest(native[key] ?? null) !== digest(settings[key] ?? null)) throw fail(409, 'Native validation changed an owned input identity.');
    const generatedDuration = native.frames / native.fps;
    if (!(generatedDuration >= shot.duration - 1e-6)) throw fail(409, 'The native frame grid cannot cover the requested visible range.');
    const snapshot = { schemaVersion: 1, compilerVersion: 'director-external-cut-v1', projectId: project.id, authoringRevision: project.revision,
      shotId, originalShotIndex: index, storyFingerprint: directorStoryFingerprint(project.story), planFingerprint: directorPlanFingerprint(project.plan),
      ...(project.authoring.production?.contractVersion === 2 ? { productionContractVersion: 2, productionShotBasis: directorProductionShotBasis(project, shotId) } : {}),
      ...(sound.soundPlanFingerprint ? { authoredPrompt: sound.authoredPrompt, soundPlanFingerprint: sound.soundPlanFingerprint,
        nativeSound: { generateAudio: sound.enabled, roles: sound.nativeRoles, direction: sound.direction, authority: sound.roleAuthority,
          ...(sound.intentElements ? { intentElements: sound.intentElements } : {}), ...(sound.voiceRequests ? { voiceRequests: sound.voiceRequests } : {}) } } : {}),
      ...(materialPreparation.enabled ? { materialPreparation: { basisFingerprint: materialPreparation.basisFingerprint,
        subjects: materialPreparation.subjects, selectedReferenceIds: referenceIds,
        consumedSourceIds: sourceIds, referenceChecks: materialPreparation.references.filter(row => referenceIds.includes(row.referenceId)),
        perceptionVerifiedByServer: false, referenceEffectVerifiedByServer: false } } : {}),
      ...(project.authoring.materialInventory ? { materialInventory: { requestId: project.authoring.materialInventory.requestId,
        basisFingerprint: project.authoring.materialInventory.basisFingerprint, assessment: project.authoring.materialInventory.assessment,
        authority: 'retained-ai-authored-comparison-not-semantic-completeness', semanticCompletenessVerifiedByServer: false } } : {}),
      workSettingsFingerprint: digest({ recipeId: project.recipeId, videoSettings: project.videoSettings || {} }),
      requirementsFingerprint: digest(project.authoring.requirements || []),
      appliedGuidance, appliedGuidanceFingerprint: digest(appliedGuidance), recipeRules,
      shotFingerprint: digest(shot), environmentId: project.environmentId, recipeId: recipe.id, recipeVersion: recipe.version ?? null,
      recipe: Object.fromEntries(DIRECTOR_MCP_RECIPE_RULE_FIELDS.filter(key => recipe[key] !== undefined).map(key => [key, copy(recipe[key])])),
      executionBinding: admitted.executionBinding ?? null,
      scene: { id: shot.id, name: String(shot.title || shot.id).slice(0, 160), settings: copy(native), random: false,
        trimStart: 0, trimEnd: generatedDuration > shot.duration + 1e-6 ? shot.duration : null, continuation: null },
      sourceReceipts, ...(mediaSourceReceipts.length ? { mediaSourceReceipts } : {}),
      derivedReferenceDependencies: derived.dependencies, derivedReferenceFingerprint: derived.fingerprint,
      requestedDuration: shot.duration, generatedDuration, visibleRange: { start: 0, end: shot.duration },
      seedPolicy: { requestedRandom: random, actualSeed: native.seed }, samplingDefinition, mediaReview: 'not-evaluated' };
    snapshot.promptAudit = directorFinalPromptAudit(project, shotId, { authoredPrompt: executionInput.prompt,
      finalPrompt: native.prompt, nativeSettings: native, sourceReceipts, mediaSourceReceipts });
    await verifyDirectorExternalSources(snapshot, readSourceImage);
    return { ...snapshot, snapshotFingerprint: digest(snapshot) };
  };
}
