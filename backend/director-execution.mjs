import { createHash } from 'node:crypto';
import { inspectVideoCatalog } from './comfy-video-workflow.mjs';
import { h3RelayDeliveryReceipt } from './comfy-h3-relay-workflow.mjs';
import { videoTakeDuration } from './comfy-video-take-duration.mjs';
import { normalizeDirectorReferences, directorReferenceIds } from './director-plan.mjs';
import { directorCurrentMaterials, directorShotMaterialReferences, directorShotMaterialCharacterIds } from './director-materials.mjs';
import { directorNativeShotPrompt, DIRECTOR_NATIVE_PROMPT_VERSION, directorStructuredPromptCurrent, directorTimelineCurrent, directorNoSpeech, directorContinuityGroup, directorContinuityStateCurrent } from './director-shot-contract.mjs';
import { directorShotVerificationFingerprint } from './director-verification-context.mjs';
import { directorApprovedOpeningEvidence, directorCompiledOpeningStill } from './director-opening-requirements.mjs';
import { directorH3NativeShotPrompt, DIRECTOR_H3_NATIVE_PROMPT_VERSION } from './director-h3-native-prompt.mjs';
import { directorShotExecutionProjectionScope, directorShotExecutionProjectionCurrent } from './director-shot-execution-projection.mjs';
import { directorWithProductionReadSnapshot, directorProductionSnapshotRead } from './director-production-source.mjs';

const clone = value => structuredClone(value);
const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const fail = (statusCode, message, code = 'director_execution_invalid') => Object.assign(new Error(message), { statusCode, code });
const checkAdmission = signal => { if (signal?.aborted) throw Object.assign(fail(409, 'Director generation canceled before admission.', 'director_execution_canceled'), { name: 'AbortError' }); };
const ID = /^[a-zA-Z0-9_-]{1,128}$/;
const ACTIVE = new Set(['running', 'stopping']);
const FORMATS = new Set(['mp4', 'webm', 'avi', 'webp']);
const canonical = value => Array.isArray(value) ? value.map(canonical) : plain(value)
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const fingerprint = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const timelineId = id => `director-${fingerprint(id).slice(0, 24)}`;
const videoFile = candidate => candidate?.status === 'complete' ? candidate.files?.findIndex(file => /\.(mp4|webm|mov)$/i.test(file?.filename || '') && (!file.mimeType || file.mimeType.startsWith('video/'))) ?? -1 : -1;
const busy = video => ACTIVE.has(video.run?.status) || video.exports?.some(item => item.status === 'exporting');
const continuationPlan = scene => scene.continuation ? { sceneId: scene.continuation.sceneId, ...(scene.continuation.target ? { target: scene.continuation.target } : {}) } : null;
const scenePlan = scene => ({ id: scene.id, name: scene.name, settings: scene.settings, random: scene.random,
  trimStart: scene.trimStart || 0, trimEnd: scene.trimEnd ?? null,
  ...(scene.renderer ? { renderer: scene.renderer } : {}),
  continuation: continuationPlan(scene) });
const executionPlan = scene => {
  const { name, trimStart, trimEnd, ...generation } = scenePlan(scene);
  if (generation.continuation) {
    generation.settings = { ...generation.settings }; delete generation.settings.sourceId;
    if (generation.continuation.target === 'guide') delete generation.settings.guideSourceId;
  }
  return generation;
};
const trimPlan = scene => ({ trimStart: scene.trimStart || 0, trimEnd: scene.trimEnd ?? null });
const recipeDefinition = recipe => Object.fromEntries(['id', 'name', 'version', 'modes', 'supportsLastFrame', 'supportsReferenceImages', 'supportsGuideImage', 'guideImageSupport', 'maxReferenceImages', 'samplingProfiles', 'defaults', 'limits', 'h3Relay'].filter(key => recipe[key] !== undefined).map(key => [key, clone(recipe[key])]));
const COMPILER_VERSION = 4;
const completeSettings = settings => plain(settings) && ['width', 'height', 'frames', 'fps', 'steps', 'cfg', 'seed'].every(key => Number.isFinite(settings[key]))
  && Boolean(settings.models?.primary) && typeof settings.prompt === 'string' && Boolean(settings.prompt.trim());
const qualityRequired = project => project.story?.continuity?.version === 1 && project.plan?.storyId === project.story.id;
function verificationContext(project) {
  return directorWithProductionReadSnapshot(project, snapshot => directorProductionSnapshotRead(snapshot, snapshotVerificationContext));
}
function snapshotVerificationContext(project) {
  const story = clone(project.story), plan = clone(project.plan);
  delete story.directionReview; delete plan.review; delete plan.progressReview;
  return { id: project.id, environmentId: project.environmentId, modelId: project.modelId, analysisModelId: project.analysisModelId, takeInspectionVersion: 13,
    ...(project.ai?.reviewModelId !== undefined ? { ai: { reviewModelId: project.ai.reviewModelId } } : {}),
    idea: project.idea || '', script: project.script || '', style: project.style || '', language: project.language || 'English',
    spokenLanguage: project.spokenLanguage || 'English', targetSeconds: project.targetSeconds,
    videoSettings: clone(project.videoSettings || {}),
    ...(project.planSemanticReview !== undefined ? { planSemanticReview: clone(project.planSemanticReview) } : {}),
    references: clone(project.references || []), comments: clone(project.comments || []),
    ...(project.referenceAnalysis !== undefined ? { referenceAnalysis: clone(project.referenceAnalysis) } : {}),
    ...(project.creativeOutline !== undefined ? { creativeOutline: clone(project.creativeOutline) } : {}), story, plan,
    materials: { version: 1, artifacts: directorCurrentMaterials(project) },
    ...(project.materials?.sequential === true ? { verificationMode: 'per-shot-v1', automaticMaterialInputs: {
      artifactIds: (project.materials.artifacts || []).map(item => item.id),
      openingSources: Object.fromEntries(plan.shots.map(shot => [shot.id, (project.materials.artifacts || []).filter(item => item.kind === 'opening' && item.shotId === shot.id).map(item => item.sourceId)])),
    } } : {}) };
}
export { verificationContext as directorExecutionVerificationContext };
function verifiedTake(project, take, scene) {
  if (!qualityRequired(project)) return true;
  const review = take?.qualityReview, trimEnd = scene?.trimEnd ?? videoTakeDuration(take);
  return review?.passed === true && review.status === 'passed' && review.ownerId === project.id && review.contextFingerprint === directorShotVerificationFingerprint(verificationContext(project), review.shotId || scene?.id)
    && review.displayedTrim?.start === (scene?.trimStart || 0) && Number.isFinite(trimEnd) && Math.abs(review.displayedTrim?.end - trimEnd) < 1e-6;
}
function samplingPlan(recipe, settings) {
  const sampling = recipe?.samplingProfiles?.find(profile => profile.id === (settings.samplingProfileId || 'base'));
  if (!sampling) return null;
  const definition = Object.fromEntries(['id', 'sampler', 'scheduler', 'videoShift', 'audioShift'].filter(key => sampling[key] !== undefined).map(key => [key, clone(sampling[key])]));
  if (sampling.loraRequired) definition.requiredLora = settings.loras?.find(lora => new RegExp(sampling.loraPattern, 'i').test(lora.name))?.name || sampling.matchingLoras?.[0] || null;
  return definition;
}
function generationPlan(scene, referenceIds, recipe, continuityConditioning, nativePromptProjection) {
  return { settings: clone(scene.settings), random: scene.random === true, continuation: continuationPlan(scene),
    ...(scene.renderer ? { renderer: clone(scene.renderer) } : {}),
    referenceIds: clone(referenceIds || []), recipeVersion: recipe?.version || null, samplingDefinition: samplingPlan(recipe, scene.settings),
    ...(continuityConditioning ? { continuityConditioning: clone(continuityConditioning) } : {}),
    ...(nativePromptProjection ? { nativePromptProjection: clone(nativePromptProjection) } : {}) };
}
function relayRenderer(recipe, settings, scene, shot, previousScene) {
  if (recipe.id !== 'minimax-h3-ref2va' || recipe.h3Relay?.available !== true || recipe.h3Relay.version !== 1
    || settings.samplingProfileId !== 'lightx2v-ref2va-4step' || settings.fps !== 24
    || (settings.output?.format || 'mp4') !== 'mp4'
    || settings.loras?.some(lora => (lora.strengthClip ?? 1) !== 0)) return null;
  // A cut may still have a preceding-frame reference for identity/layout.
  // It starts a fresh temporal sequence, never an inherited action history.
  const mode = shot.connection === 'continue' && scene.continuation?.target === 'guide' ? 'continue' : 'start';
  const deliveredFrames = Math.ceil(shot.duration * settings.fps - 1e-6);
  if (mode === 'continue') {
    const previousEnd = previousScene?.trimEnd ?? previousScene?.settings?.frames / previousScene?.settings?.fps;
    const previousVisibleFrames = Math.round((previousEnd - (previousScene?.trimStart || 0)) * settings.fps);
    if (!Number.isSafeInteger(previousVisibleFrames) || previousVisibleFrames < 18) return null;
  }
  // The raw Relay window includes 18 context frames on continuations. Long
  // shots outside that capacity retain the existing native renderer before
  // admission rather than silently switching renderers during production.
  try { h3RelayDeliveryReceipt(deliveredFrames, mode === 'continue'); }
  catch (error) { if (error.code === 'invalid_h3_relay_delivery_frames') return null; throw error; }
  return { engine: 'h3-relay', mode, deliveredFrames };
}
function comparableSettings(settings, { random = false, continuation = null } = {}) {
  const value = clone(settings);
  value.negativePrompt ??= ''; value.generateAudio ??= false; value.memoryMode ??= 'balanced';
  value.models = Object.fromEntries(['primary', 'secondary', 'textEncoder', 'projection', 'vae', 'audioVae'].map(key => [key, value.models?.[key] || '']));
  value.loras ??= []; value.output = { folder: '', embedWorkflow: true, format: 'mp4', ...value.output };
  if (value.recipeId?.startsWith('minimax-h3')) value.samplingProfileId ||= 'base';
  if (random) delete value.seed;
  if (continuation) delete value.sourceId; // Actual extracted frame is a take dependency, not a user input.
  if (continuation?.target === 'guide') delete value.guideSourceId;
  for (const key of ['sourceId', 'lastSourceId']) if (!value[key]) delete value[key];
  return value;
}
function planDifference(admitted, current) {
  if (!current) return 'comparison-unavailable';
  if (admitted.settings.recipeId !== current.settings.recipeId) return 'recipe-updated';
  if (fingerprint({ settings: comparableSettings(admitted.settings, admitted), random: admitted.random, continuation: admitted.continuation, referenceIds: admitted.referenceIds,
    renderer: admitted.renderer || null,
    locationReferenceReplacement: admitted.continuityConditioning?.locationReferenceReplacement || null })
    !== fingerprint({ settings: comparableSettings(current.settings, current), random: current.random, continuation: current.continuation, referenceIds: current.referenceIds,
      renderer: current.renderer || null,
      locationReferenceReplacement: current.continuityConditioning?.locationReferenceReplacement || null })) return 'plan-changed';
  return admitted.recipeVersion !== current.recipeVersion || fingerprint(admitted.samplingDefinition) !== fingerprint(current.samplingDefinition) ? 'recipe-updated' : '';
}
function recoverTakePlan(admission, take, scene, record, shotId) {
  if (admission.generationPlan) return;
  // A receipt hash alone cannot tell us that the user's prompt changed. Recover
  // material inputs only when the admitted receipt still matches its saved
  // scene and the actual recorded settings independently confirm that scene.
  // No guessed defaults or current editing form may replace missing evidence.
  if (admission.fingerprint !== record.shotFingerprints?.[shotId] || !scene || !completeSettings(take.settings)) return;
  const original = generationPlan(scene, admission.referenceIds, admission.recipe);
  const actual = { settings: take.settings, random: original.random, continuation: original.continuation };
  if (fingerprint(comparableSettings(original.settings, original)) !== fingerprint(comparableSettings(actual.settings, actual))) return;
  if (original.continuation && original.continuation.sceneId !== take.continuation?.sceneId) return;
  admission.generationPlan = original;
  admission.comparisonSource = 'recorded-settings';
}
function compileReferencePrompt(prompt, references, selected, enabled, replacements = null) {
  return prompt.replace(/<Reference\s+([^<>]+)>|<Picture\s+(\d+)>/gi, (span, id, ordinal) => {
    if (id) {
      const reference = references.find(reference => reference.id === id);
      if (!reference) throw fail(400, 'The prompt names a reference that is no longer in this project.');
      const resolvedId = replacements?.get(id) || id;
      if (!enabled) return references.find(item => item.id === resolvedId)?.label || reference.label;
      const index = selected.indexOf(resolvedId);
      if (index < 0) throw fail(400, `Select ${reference.label} for this shot before using its reference token.`, 'director_reference_not_selected');
      return `<Picture ${index + 1}>`;
    }
    if (!enabled || Number(ordinal) < 1 || Number(ordinal) > selected.length) throw fail(400, 'Each <Picture n> prompt token must correspond to a selected reference image.', 'director_reference_not_selected');
    return `<Picture ${Number(ordinal)}>`;
  });
}
function shotMaterials(project, shot, currentMaterials, { requireOpening = true } = {}) {
  const references = directorShotMaterialReferences(project, shot, { currentMaterials });
  const artifacts = references.map(reference => project.materials?.artifacts?.find(item => item.id === reference.id));
  const opening = artifacts.find(item => item?.kind === 'opening' && item.shotId === shot.id);
  const characterIds = directorShotMaterialCharacterIds(project, shot);
  const characters = (project.story.characters || []).filter(entity => characterIds.includes(entity.id));
  const location = (project.story.locations || []).find(entity => entity.id === shot.locationId);
  const missing = characters.filter(entity => !artifacts.some(item => item?.kind === 'character' && item.entityId === entity.id)).map(entity => entity.name || entity.id);
  if (location && !artifacts.some(item => item?.kind === 'location' && item.entityId === location.id)) missing.push(location.name || location.id);
  if (requireOpening && !opening || missing.length) throw fail(409, `Prepare current film materials for ${shot.title || shot.id}${missing.length ? ` (${missing.join(', ')})` : ''} before generating. The opening still and recurring subjects must come from this film's materials.`, 'director_materials_required');
  const replacements = new Map();
  for (const reference of project.references || []) {
    const character = characters.find(item => item.referenceIds?.includes(reference.id));
    const place = location?.referenceIds?.includes(reference.id) ? location : null;
    // Auto inspiration can ground both a person and the place around them.
    // Resolve only visible current-shot entities, preferring that person's
    // canonical identity, then the location, then the opening composition.
    const entity = reference.role === 'character' ? character : reference.role === 'location' ? place
      : reference.role === 'auto' ? character || place : null;
    const kind = entity === character && character ? 'character' : 'location';
    const material = entity && artifacts.find(item => item?.entityId === entity.id && item.kind === kind);
    if (material || opening) replacements.set(reference.id, material?.id || opening.id);
  }
  return { references, opening, replacements };
}
function automaticGuideDirections(shot, guided, directions) {
  return guided && directorStructuredPromptCurrent(shot) && !/<Reference\s+[^<>]+>|<Picture\s+\d+>/i.test(directions);
}
function filmReferenceDirections(project, shot, materials, { boundaryGuide = false, referenceIds = materials.references.map(reference => reference.id), endpointOnly = false, openingGuideOnly = false, concise = false } = {}) {
  const cast = (project.story?.characters || []).filter(entity => shot.characterIds?.includes(entity.id));
  const visible = cast.map(entity => /^[\x20-\x7e]+$/.test(entity.name || '') ? entity.name : `actor ${entity.id}`);
  return materials.references.filter(reference => referenceIds.includes(reference.id)).map((reference, ordinal) => {
    const picture = `<Picture ${ordinal + 1}>`;
    if (concise && reference.id === materials.opening?.id) return `${picture}: planned opening composition of the same cast.`;
    if (reference.id === materials.opening?.id) return `${picture} ${boundaryGuide
      ? 'is the planned composition and identity reference. The actual preceding displayed frame supplied as the frame-zero guide owns this continuation starting state; do not reset to the planned still.'
      : 'guides the opening composition and visible starting state.'} The actors in this opening and the canonical portraits are the SAME identities, not additional people or animals.`;
    const artifact = project.materials?.artifacts?.find(item => item.id === reference.id);
    const entity = (artifact?.kind === 'character' ? project.story?.characters : project.story?.locations)?.find(item => item.id === artifact?.entityId);
    const name = entity && /^[\x20-\x7e]+$/.test(entity.name || '') ? entity.name : artifact?.entityId || reference.id;
    // Material IDs identify saved files; the shot ledger identifies cast/place.
    // Bind the actual pictured entity, not an unrelated artifact UUID.
    return concise ? `${picture}: ${reference.role} ${name}${entity ? ' (' + entity.id + ')' : ''}${reference.role === 'character' ? ', identity and wardrobe' : ', physical set'}.`
      : `${picture} defines the canonical ${reference.role} ${name}${entity ? ` (identity ${entity.id})` : ''}.`;
  }).concat(concise ? endpointOnly ? 'Starting frame: continue from the supplied actual preceding displayed endpoint, including its pose, positions and composition.'
      : openingGuideOnly ? 'Starting frame: the supplied opening guide provides this shot\'s pose, positions and composition.' : []
    : endpointOnly ? 'The actual preceding displayed frame supplied as the frame-zero guide owns this continuation starting pose, position and composition. Canonical portraits define identity and wardrobe only; do not restore their neutral pose or an independently planned still.'
    : openingGuideOnly ? 'The planned opening image supplied as the frame-zero guide owns this shot\'s opening composition and visible starting state. Canonical portraits define identity and wardrobe only; their pictured pose is not a second starting pose.' : [],
    concise ? [] : `Planned cast identities: ${cast.length} ${cast.length === 1 ? 'subject' : 'subjects'}${visible.length ? ': ' + visible.join('; ') : ''}. Bind every pictured actor to these planned identities. Repeated references and the opening guide depict those same subjects rather than separate cast members. Depict the appearances specified by this shot's current action, all using their canonical identities.`).join('\n');
}
export function directorShotPrompt(shot, story, audioEnabled, { style = '', noSpeech = false, finalOutcome = '', spokenLanguage = 'English', openingEvidence = null, compiledOpeningStill = null } = {}) {
  if (directorStructuredPromptCurrent(shot)) return directorNativeShotPrompt(shot, story, { noSpeech, finalOutcome, spokenLanguage, openingEvidence, compiledOpeningStill, audioEnabled: audioEnabled === true });
  if (shot.promptProvenance) return shot.prompt;
  const additions = [];
  // A prompt edited after AI authoring owns its whole action narrative. Do not
  // append the old structured actions back into that deliberate manual edit.
  for (const [label, value] of shot.promptProvenance ? [] : [['Opening state', shot.startState], ['Main action', shot.action], ['Ending state', shot.endState]]) {
    if (value && !shot.prompt.includes(value)) additions.push(`${label}: ${value}`);
  }
  if (audioEnabled) {
    for (const line of noSpeech ? [] : shot.dialogue || []) {
      if (!line.text || shot.prompt.includes(line.text)) continue;
      const speaker = story?.characters?.find(character => character.id === line.characterId);
      additions.push(`${speaker?.name || 'The named character'} says exactly ${JSON.stringify(line.text)}${line.delivery ? `, ${line.delivery}` : ''}.`);
    }
    for (const [label, value] of [['Ambient sound', shot.sound?.ambience], ['Sound effects', shot.sound?.effects], ['Music direction', shot.sound?.music]]) {
      const text = Array.isArray(value) ? value.join('; ') : value;
      if (text && !shot.prompt.includes(text)) additions.push(`${label}: ${text}`);
    }
  }
  if (noSpeech) additions.push('No dialogue, spoken words, narration or voice-over. Ambience, sound effects and instrumental music are allowed.');
  return [shot.prompt, ...additions].join('\n');
}
const timelinePlan = timeline => timeline.map(({ id, name, source, trimStart = 0, trimEnd = null }) => ({ id, name, source, trimStart, trimEnd }));
const DURATION_RECIPES = inspectVideoCatalog().recipes;

// A clip's execution measurements belong to its admitted take. In particular,
// preparing a replacement must not display the previous take's finished steps.
function clipJobProgress(candidate, environmentId) {
  if (!candidate) return null;
  const progress = plain(candidate.progress) && (!candidate.progress.promptId || candidate.progress.promptId === candidate.promptId) ? clone(candidate.progress) : null;
  return { runId: candidate.runId || null, promptId: candidate.promptId, environmentId: candidate.environmentId || environmentId || null,
    status: candidate.status, stage: plain(candidate.stage) ? clone(candidate.stage) : null, progress,
    queuePosition: Number.isSafeInteger(candidate.queuePosition) && candidate.queuePosition >= 0 ? candidate.queuePosition : null,
    activityUnverified: candidate.activityUnverified === true || Boolean(candidate.connectionError) || progress?.status === 'disconnected',
    createdAt: candidate.createdAt || candidate.submittedAt || null, startedAt: candidate.startedAt || null,
    finishedAt: candidate.finishedAt || null, updatedAt: candidate.updatedAt || candidate.observedAt || candidate.finishedAt || candidate.startedAt || candidate.createdAt || candidate.submittedAt || null,
    connectionError: candidate.connectionError || null,
    timings: plain(candidate.timings) ? clone(candidate.timings) : null,
    preparationTimings: plain(candidate.preparationTimings) ? clone(candidate.preparationTimings) : null,
  };
}
// Rechecking existing pixels is work of the current sequence, while the
// immutable native job and its generation run remain the original records.
const candidateInspectedInRun = (candidate, run) => Boolean(run?.id && (candidate?.runId === run.id || candidate?.qualityReview?.reinspectionRunId === run.id));
function productionProgress(project, record, video, shots, status) {
  const run = video.run, running = ACTIVE.has(run?.status), sceneIds = run?.sceneIds || [];
  const environmentId = run?.executionEnvironmentId || record.executionEnvironmentId || video.environmentId;
  const currentScene = video.scenes.find(scene => scene.id === run?.currentSceneId)
    || (!running && run?.currentPromptId ? video.scenes.find(scene => scene.candidates?.some(candidate => candidate.promptId === run.currentPromptId)) : null);
  const promptId = run?.currentPromptId === undefined ? currentScene?.selectedCandidateId : run.currentPromptId;
  const current = currentScene?.candidates?.find(candidate => candidate.promptId === promptId && candidateInspectedInRun(candidate, run)
    && (candidate.environmentId || video.environmentId) === environmentId)
    || (run?.phase === 'repairing-take' ? [...(currentScene?.candidates || [])].reverse().find(candidate => candidateInspectedInRun(candidate, run)
      && (candidate.environmentId || video.environmentId) === environmentId) : null);
  const job = clipJobProgress(current, environmentId);
  const exporting = video.exports?.find(item => item.status === 'exporting');
  const phase = exporting ? 'exporting' : run?.phase || status;
  const stage = exporting ? { id: 'exporting', nodeId: null, nodeType: null }
    : running && run.status === 'stopping' ? { id: 'stopping', nodeId: null, nodeType: null }
    : running && ['checking-take', 'repairing-take', 'reconnecting'].includes(phase) ? { id: phase, nodeId: null, nodeType: null }
    : running && current?.status === 'complete' && !current.files?.length ? { id: 'awaiting-output', nodeId: null, nodeType: null }
    : running && job?.stage ? clone(job.stage)
    : { id: running ? job?.status === 'queued' ? 'queued' : phase === 'generating' ? 'running' : phase : status, nodeId: null, nodeType: null };
  const sceneIndex = currentScene ? project.plan.shots.findIndex(shot => shot.id === currentScene.id) : -1;
  return { status, phase, stage, environmentId, runId: run?.id || null,
    sceneId: currentScene?.id || null, sceneIndex: sceneIndex >= 0 ? sceneIndex + 1 : null, sceneTitle: currentScene?.name || '',
    promptId: current?.promptId || null, job,
    completed: shots.filter(shot => shot.status === 'complete').length, total: shots.length,
    runCompleted: sceneIds.filter(id => video.scenes.find(scene => scene.id === id)?.candidates?.some(candidate => candidateInspectedInRun(candidate, run)
      && (candidate.environmentId || video.environmentId) === environmentId && videoFile(candidate) >= 0
      && (!qualityRequired(project) || candidate.qualityReview?.status === 'passed' && candidate.qualityReview?.passed === true))).length,
    runTotal: sceneIds.length,
    startedAt: exporting?.createdAt || run?.startedAt || null,
    updatedAt: video.updatedAt || record.updatedAt || record.createdAt || null,
    finishedAt: exporting ? null : run?.finishedAt || null,
    connectionError: job?.connectionError || null,
    // This is the settings snapshot used by execution, including recipe defaults
    // and rounded frame counts, rather than the possibly sparse authoring form.
    settings: current ? completeSettings(current.settings) ? clone(current.settings) : null : clone(record.admittedSettings?.[currentScene?.id || video.scenes[0]?.id] || currentScene?.settings || video.scenes[0]?.settings || null),
    settingsAvailable: current ? completeSettings(current.settings) : completeSettings(record.admittedSettings?.[currentScene?.id || video.scenes[0]?.id] || currentScene?.settings || video.scenes[0]?.settings),
    ...(current?.qualityReview ? { attempt: current.qualityReview.attempt + (phase === 'repairing-take' ? 1 : 0), maxAttempts: 3, qualityReview: clone(current.qualityReview) } : {}),
    export: exporting ? { id: exporting.id, createdAt: exporting.createdAt || null, progress: clone(exporting.progress || null) } : null,
  };
}

// Offline planning uses an authoring policy, not a guessed native node limit.
// An explicitly supplied catalog can narrow that policy to observed frame
// bounds. Generation still validates the connected recipe in preflight.
export function directorRecipeDurationLimits({ recipeId, fps, catalog } = {}) {
  if (!recipeId) return { minSeconds: 4, maxSeconds: 15, maxShots: 96 };
  const recipe = DURATION_RECIPES.find(item => item.id === recipeId);
  if (!recipe) throw fail(400, 'Choose a supported video profile.');
  const rate = fps ?? recipe.defaults.fps, fpsLimits = recipe.limits.fps;
  if (!Number.isSafeInteger(rate) || rate < fpsLimits.min || rate > fpsLimits.max) throw fail(400, `Choose a frame rate between ${fpsLimits.min} and ${fpsLimits.max} for ${recipe.name}.`);
  const observed = catalog?.recipes?.find(item => item.id === recipeId)?.limits?.frames;
  const grid = observed ?? recipe.durationLimits?.policyFrames;
  const common = { recipeId, fps: rate, minSeconds: 4, maxSeconds: 15, maxShots: 96,
    nativeLimitsKnown: Boolean(observed), limitsSource: observed ? 'native-node' : grid ? 'training-policy' : 'authoring-policy',
    supportsReferenceImages: recipe.supportsReferenceImages === true,
    connectionModes: ['cut', 'continue'] };
  if (!grid) return common;
  if (![grid.min, grid.max, grid.step, grid.offset ?? 0].every(Number.isSafeInteger)
    || grid.min < 1 || grid.max < grid.min || grid.step < 1) throw fail(400, 'Choose a video profile with valid frame limits.');
  const offset = grid.offset ?? 0;
  const minFrames = offset + Math.ceil((grid.min - offset) / grid.step) * grid.step;
  const maxFrames = offset + Math.floor((grid.max - offset) / grid.step) * grid.step;
  // Visible clip length is independent of the model's minimum sampling grid.
  // Short clips are generated with enough native frames, then trimmed for both
  // export and the next clip's continuation frame.
  if (minFrames > maxFrames) throw fail(400, 'Choose a video profile with a supported frame length.');
  return { ...common, minFrames, maxFrames, ...(observed ? { nativeMinSeconds: minFrames / rate } : {}),
    maxSeconds: Math.min(15, Math.floor(maxFrames / rate * 100) / 100) };
}

// Director owns an ordinary video project. Generation, continuation frames,
// media provenance and export remain inside the existing video lifecycle.
export function createDirectorExecution({ videoProjects, videoCatalog, prepare, videoPreflight, getEnvironment, sources, probeTake, takeInspector, extractFrame, executionProjection }) {
  if (!videoProjects || typeof videoCatalog !== 'function' || typeof prepare !== 'function' || typeof getEnvironment !== 'function') throw new TypeError('Director requires the existing video execution services.');
  const locks = new Map(), receipts = new Map(), recipes = new Map(), measuredTakes = new Map(), pendingMeasurements = new Map(), measurementQueue = [];
  const projectionReceipts = new Map();
  let measuring = false;
  function storeMeasurement(key, value) {
    measuredTakes.delete(key); measuredTakes.set(key, value);
    if (measuredTakes.size > 256) measuredTakes.delete(measuredTakes.keys().next().value);
  }
  function inspectNextTake() {
    if (measuring || !measurementQueue.length) return;
    measuring = true; const task = measurementQueue.shift();
    // Media inspection shares the assembly queue. It may wait for a long film
    // operation, so presentation metadata must never hold a project response.
    Promise.resolve().then(() => probeTake(task.owner, task.source)).then(info => {
      storeMeasurement(task.key, Number.isFinite(info?.duration) && info.duration > 0 ? { duration: info.duration } : { retryAt: Date.now() + 30000 });
    }, () => storeMeasurement(task.key, { retryAt: Date.now() + 30000 })).finally(() => {
      if (pendingMeasurements.get(task.key) === task) pendingMeasurements.delete(task.key);
      measuring = false; inspectNextTake();
    }).catch(() => {});
  }
  function takeMeasurement(key, owner, source) {
    const measurement = measuredTakes.get(key);
    if (measurement) { measuredTakes.delete(key); measuredTakes.set(key, measurement); }
    if ((!measurement || measurement.retryAt && measurement.retryAt <= Date.now()) && !pendingMeasurements.has(key) && pendingMeasurements.size < 256) {
      const task = { key, owner, source }; pendingMeasurements.set(key, task); measurementQueue.push(task); inspectNextTake();
    }
    return measurement;
  }
  function locked(project, operation) {
    if (!plain(project) || typeof project.id !== 'string' || !ID.test(project.id)) return Promise.reject(fail(400, 'Choose a saved Director project.'));
    const previous = locks.get(project.id) || Promise.resolve();
    const pending = previous.catch(() => {}).then(operation);
    locks.set(project.id, pending);
    pending.finally(() => { if (locks.get(project.id) === pending) locks.delete(project.id); }).catch(() => {});
    return pending;
  }
  function owned(project) {
    const record = project.execution;
    if (!plain(record) || !ID.test(record.videoProjectId || '') || !ID.test(record.environmentId || '')) throw fail(409, 'Prepare the Director plan before executing it.', 'director_execution_missing');
    if (record.ownerId !== project.id) throw fail(403, 'This execution belongs to another Director project.', 'director_execution_owner');
    if (record.environmentId !== project.environmentId) throw fail(409, 'This production already belongs to another environment. Use its original environment or create another Director project.', 'director_environment_changed');
    const receipt = receipts.get(project.id);
    return { ...clone(record),
      sourceExecutionProjections: { ...(record.sourceExecutionProjections || {}), ...(receipt?.videoProjectId === record.videoProjectId ? receipt.sourceExecutionProjections : {}) },
      runPlans: { ...(record.runPlans || {}), ...(receipt?.videoProjectId === record.videoProjectId ? receipt.runPlans : {}) },
      resultFingerprints: { ...(record.resultFingerprints || {}), ...(receipt?.videoProjectId === record.videoProjectId ? receipt.resultFingerprints : {}) },
      invalidatedResults: { ...(record.invalidatedResults || {}), ...(receipt?.videoProjectId === record.videoProjectId ? receipt.invalidatedResults : {}) },
      takePlans: { ...(record.takePlans || {}), ...(receipt?.videoProjectId === record.videoProjectId ? receipt.takePlans : {}) },
      runShotPlans: { ...(record.runShotPlans || {}), ...(receipt?.videoProjectId === record.videoProjectId ? receipt.runShotPlans : {}) },
      runCompilerVersions: { ...(record.runCompilerVersions || {}), ...(receipt?.videoProjectId === record.videoProjectId ? receipt.runCompilerVersions : {}) },
    };
  }
  function remember(project, record) { receipts.set(project.id, clone(record)); return clone(record); }
  async function read(record) {
    const video = await videoProjects.get(record.environmentId, record.videoProjectId);
    if (video.id !== record.videoProjectId || video.environmentId !== record.environmentId) throw fail(403, 'The video project is outside this Director execution.', 'director_execution_owner');
    return video;
  }
  function executionTarget(project, requested) {
    const id = requested ?? project.environmentId;
    if (!ID.test(id || '')) throw fail(400, 'Choose a ComfyUI execution environment.');
    return id;
  }
  async function compile(project, executionEnvironmentId = project.environmentId, options = {}) {
    if (!ID.test(project.environmentId || '')) throw fail(400, 'Choose a ComfyUI environment.');
    await getEnvironment(executionEnvironmentId);
    if (!plain(project.videoSettings)) throw fail(400, 'Choose video generation settings.');
    if (!Array.isArray(project.plan?.shots) || !project.plan.shots.length || project.plan.shots.length > 96) throw fail(400, 'Create a plan with between 1 and 96 clips.');
    const catalog = await videoCatalog(executionEnvironmentId);
    const recipe = catalog.recipes?.find(item => item.id === project.recipeId);
    if (!recipe) throw fail(400, 'Choose a supported video profile.');
    if (!recipe.available) throw fail(409, recipe.reason || 'Set up the selected video profile first.', 'director_video_setup_required');
    cacheRecipe(executionEnvironmentId, recipe);
    const savedProjections = { ...(project.execution?.sourceExecutionProjections || {}), ...(projectionReceipts.get(project.id) || {}) };
    let compiled = compilePlan(project, recipe, { ...options, executionEnvironmentId, sourceExecutionProjections: savedProjections });
    // Only explicit production preparation invokes the writer. Read/status
    // comparisons below deterministically reuse the archived current receipt.
    if (options.prepareExecution === true && typeof executionProjection?.compose === 'function') {
      for (const context of Object.values(compiled.projectionContexts)) {
        const args = { project, shot: project.plan.shots.find(shot => shot.id === context.shotId), ...context,
          environmentId: executionEnvironmentId, signal: options.signal };
        if (!directorShotExecutionProjectionScope(args)) continue;
        const receipt = await executionProjection.compose({ ...args, previous: savedProjections[context.shotId] });
        checkAdmission(options.signal);
        if (!directorShotExecutionProjectionCurrent(args, receipt)) throw fail(409,
          'Use a current complete source-bound execution direction before preparing this shot.', 'director_execution_projection_stale');
        savedProjections[context.shotId] = clone(receipt);
      }
      projectionReceipts.set(project.id, clone(savedProjections));
      while (projectionReceipts.size > 128) projectionReceipts.delete(projectionReceipts.keys().next().value);
      compiled = compilePlan(project, recipe, { ...options, executionEnvironmentId, sourceExecutionProjections: savedProjections });
    }
    return compiled;
  }
  async function preflight(project, { executionEnvironmentId: requested, signal, shotIds } = {}) {
    const executionEnvironmentId = executionTarget(project, requested);
    checkAdmission(signal);
    if (shotIds !== undefined && (!Array.isArray(shotIds) || !shotIds.length || new Set(shotIds).size !== shotIds.length
      || shotIds.some(id => !project.plan?.shots?.some(shot => shot.id === id))))
      throw fail(400, 'Choose distinct current shots before preparing this production.', 'director_execution_scope_invalid');
    const requestedIds = shotIds === undefined ? null : new Set(shotIds);
    if (qualityRequired(project)) {
      if (typeof takeInspector?.preflight !== 'function' || typeof videoProjects.configureDirectorVerification !== 'function') throw fail(503, 'Prepare the required visual take inspector before generating this Director film.', 'director_take_inspector_unavailable');
      await takeInspector.preflight(project, executionEnvironmentId, { signal, ...(shotIds === undefined ? {} : { shotIds }) }); checkAdmission(signal);
    }
    await getEnvironment(executionEnvironmentId);
    if (typeof videoPreflight !== 'function') throw fail(503, 'Video model validation is unavailable before film material preparation.', 'director_video_preflight_unavailable');
    if (!plain(project.videoSettings) || !Array.isArray(project.plan?.shots) || !project.plan.shots.length || project.plan.shots.length > 96) throw fail(400, 'Create a saved video plan before preparing the film.');
    const recipe = (await videoCatalog(executionEnvironmentId)).recipes?.find(item => item.id === project.recipeId);
    if (!recipe?.available) throw fail(409, recipe?.reason || 'Set up the selected video profile first.', 'director_video_setup_required');
    const base = { ...clone(recipe.defaults), ...clone(project.videoSettings), recipeId: project.recipeId,
      models: { ...clone(recipe.defaults?.models || {}), ...clone(project.videoSettings.models || {}) },
      output: { ...clone(recipe.defaults?.output || {}), ...clone(project.videoSettings.output || {}) } };
    delete base.random; delete base.autoRelease;
    const managedStory = Boolean(project.story && project.plan.storyId === project.story.id);
    const grid = recipe.limits?.frames, fps = base.fps;
    if (!grid || !Number.isFinite(fps) || fps <= 0 || !Number.isSafeInteger(grid.step) || grid.step < 1) throw fail(400, 'Choose a valid video frame rate and profile.');
    const offset = grid.offset || 0, lowest = offset + Math.ceil((grid.min - offset) / grid.step) * grid.step,
      highest = offset + Math.floor((grid.max - offset) / grid.step) * grid.step;
    const preparedShots = project.plan.shots.filter(shot => !requestedIds || requestedIds.has(shot.id));
    for (const shot of preparedShots) {
      if (!Number.isFinite(shot.duration) || shot.duration <= 0 || shot.duration * fps > highest + .001) throw fail(400, 'Fit every shot within the selected video profile before preparing its images.', 'director_duration_requires_split');
      const settings = { ...clone(base), prompt: directorShotPrompt(shot, project.story, base.generateAudio, { style: project.style || '', noSpeech: directorNoSpeech(project), spokenLanguage: project.spokenLanguage || 'English' }),
        frames: Math.max(lowest, offset + Math.ceil((shot.duration * fps - offset) / grid.step) * grid.step),
        mode: recipe.supportsReferenceImages ? 'reference' : recipe.modes.includes('text') ? 'text' : 'image' };
      const group = managedStory && directorContinuityStateCurrent(shot) ? directorContinuityGroup(project.story, shot) : null;
      if (recipe.supportsReferenceImages) {
        delete settings.sourceId; delete settings.lastSourceId; delete settings.guideSourceId;
        if (group && recipe.supportsGuideImage !== true) throw fail(409, recipe.guideImageSupport?.reason || 'Update ComfyUI to anchor the opening and boundary frames with the H3 reference profile.', 'director_guide_unavailable');
        if (managedStory) {
          const index = project.plan.shots.indexOf(shot), previous = project.plan.shots[index - 1];
          const priorGroup = previous && directorContinuityStateCurrent(previous) ? directorContinuityGroup(project.story, previous) : null;
          const guideOnlyOpening = automaticGuideDirections(shot, Boolean(group), settings.prompt)
            && (shot.connection === 'cut' || shot.connection === 'continue' && priorGroup?.id === group.id);
          const materialCount = directorShotMaterialCharacterIds(project, shot).length + (shot.locationId ? 1 : 0) + (guideOnlyOpening ? 0 : 1);
          if (materialCount + (group && priorGroup?.id === group.id && shot.connection === 'cut' ? 1 : 0) > (recipe.maxReferenceImages || 9)) throw fail(400, 'The scoped cast, location, opening and preceding displayed frame exceed this video profile’s reference capacity.', 'director_reference_limit');
          // This native preflight validates model/settings, not still-missing
          // film sources. The real scoped sources are admitted by ensure later.
          settings.referenceSourceIds = [];
        }
      } else { delete settings.referenceSourceIds; delete settings.refImageSize; delete settings.guideSourceId; }
      await videoPreflight(executionEnvironmentId, { settings, ...(group && recipe.supportsReferenceImages ? { requireGuideImage: true } : {}) });
    }
    return { recipeId: recipe.id, executionEnvironmentId, shotCount: preparedShots.length, validated: true };
  }
  function cacheRecipe(environmentId, recipe) {
    const key = JSON.stringify([environmentId, recipe.id]);
    recipes.delete(key); recipes.set(key, recipeDefinition(recipe));
    while (recipes.size > 32) recipes.delete(recipes.keys().next().value);
  }
  async function observedPlan(project, record) {
    const environmentId = record.executionEnvironmentId || record.environmentId;
    const key = JSON.stringify([environmentId, project.recipeId]);
    let recipe = record.recipeDefinition?.id === project.recipeId ? record.recipeDefinition : recipes.get(key);
    const unavailable = error => ({ comparisonAvailable: false, recipe: null, scenes: [], shotFingerprints: {}, planFingerprint: null,
      error: { message: error.message, code: error.code || 'director_video_setup_required' } });
    if (recipe?.unavailableUntil) {
      if (recipe.unavailableUntil > Date.now()) return unavailable(recipe.error);
      recipes.delete(key); recipe = null;
    }
    if (!recipe) {
      // Resolve metadata once per observed profile, not on every progress poll.
      // Future receipts carry that admission snapshot and work without a live
      // catalog, even after application restart or an installation update.
      let catalog;
      try { catalog = await videoCatalog(environmentId); }
      catch (error) {
        // Losing the engine must not hide already-recorded videos. Keep their
        // last known validity; admission and export require a known comparison.
        const result = unavailable(error);
        recipes.set(key, { unavailableUntil: Date.now() + 30000, error: result.error });
        while (recipes.size > 32) recipes.delete(recipes.keys().next().value);
        return result;
      }
      recipe = catalog.recipes?.find(item => item.id === project.recipeId);
      if (!recipe) throw fail(400, 'Choose a supported video profile.');
      cacheRecipe(environmentId, recipe);
      recipe = recipes.get(JSON.stringify([environmentId, project.recipeId]));
    }
    try { return { ...compilePlan(project, recipe, { throughShotId: record.preparedThroughShotId, executionEnvironmentId: environmentId,
      sourceExecutionProjections: record.sourceExecutionProjections }), comparisonAvailable: true, error: null }; }
    catch (error) { return { recipe, comparisonAvailable: true, scenes: [], shotFingerprints: {}, planFingerprint: null, error: { message: error.message, code: error.code || 'director_execution_invalid' } }; }
  }
  function compilePlan(project, recipe, options) {
    return directorWithProductionReadSnapshot(project, snapshot => compileSnapshot(snapshot, recipe, options));
  }
  function compileSnapshot(project, recipe, { throughShotId, executionEnvironmentId = project.environmentId,
    sourceExecutionProjections = project.execution?.sourceExecutionProjections || projectionReceipts.get(project.id) || {} } = {}) {
    const throughIndex = throughShotId === undefined ? project.plan.shots.length - 1 : project.plan.shots.findIndex(shot => shot.id === throughShotId);
    if (throughIndex < 0) throw fail(400, 'Choose a current shot for sequential admission.', 'director_execution_scope_invalid');
    if (project.videoSettings.recipeId && project.videoSettings.recipeId !== project.recipeId) throw fail(400, 'The selected profile and saved video settings disagree.');
    const base = { ...clone(recipe.defaults), ...clone(project.videoSettings), recipeId: project.recipeId,
      models: { ...clone(recipe.defaults?.models || {}), ...clone(project.videoSettings.models || {}) },
      output: { ...clone(recipe.defaults?.output || {}), ...clone(project.videoSettings.output || {}) } };
    const random = base.random === true;
    delete base.random; delete base.autoRelease;
    // Profile defaults may fill a sparse authoring form. The resulting plan
    // must still carry a complete admitted settings snapshot before any job.
    for (const field of ['width', 'height', 'steps', 'cfg', 'seed']) if (!Number.isFinite(base[field]) || base[field] < (field === 'seed' ? 0 : 1)) throw fail(400, `Choose a valid video ${field} before generating the production.`, 'director_settings_incomplete');
    if (!plain(base.models) || !base.models.primary) throw fail(400, 'Choose the video model files before generating the production.', 'director_settings_incomplete');
    const references = normalizeDirectorReferences(project.references || []), referenceMode = recipe.supportsReferenceImages === true;
    const managedStory = Boolean(project.story && project.plan.storyId === project.story.id);
    const currentMaterials = managedStory ? directorCurrentMaterials(project) : null;
    if (referenceMode) {
      base.refImageSize ??= 'match';
      if (!['match', 'max'].includes(base.refImageSize)) throw fail(400, 'Choose match or max reference image sizing.');
    } else { delete base.refImageSize; delete base.referenceSourceIds; delete base.guideSourceId; }
    let samplingDefinition = null;
    if (recipe.samplingProfiles?.length) {
      base.samplingProfileId ||= 'base';
      const sampling = recipe.samplingProfiles.find(profile => profile.id === base.samplingProfileId);
      if (!sampling) throw fail(400, 'Choose a sampling profile supported by this video model.', 'director_sampling_profile_invalid');
      if (sampling.available === false) throw fail(409, sampling.reason || 'Install the files and nodes required by the chosen sampling profile.', 'director_sampling_profile_unavailable');
      if (sampling.fixedSteps) base.steps = sampling.steps;
      const matched = sampling.loraRequired ? (base.loras || []).find(lora => new RegExp(sampling.loraPattern, 'i').test(lora.name)) : null;
      samplingDefinition = Object.fromEntries(['id', 'sampler', 'scheduler', 'videoShift', 'audioShift'].filter(key => sampling[key] !== undefined).map(key => [key, clone(sampling[key])]));
      if (sampling.loraRequired) samplingDefinition.requiredLora = matched?.name || sampling.matchingLoras?.[0] || null;
    } else delete base.samplingProfileId;
    const fps = base.fps;
    if (!Number.isFinite(fps) || fps <= 0) throw fail(400, 'Choose a positive frame rate.');
    const grid = recipe.limits?.frames;
    if (!grid || !Number.isFinite(grid.min) || !Number.isFinite(grid.max) || !Number.isSafeInteger(grid.step) || grid.step < 1) throw fail(503, 'The video profile does not provide a supported frame grid.');
    const offset = grid.offset || 0;
    const lowest = offset + Math.ceil((grid.min - offset) / grid.step) * grid.step;
    const highest = offset + Math.floor((grid.max - offset) / grid.step) * grid.step;
    if (lowest > highest) throw fail(503, 'The video profile has no supported frame lengths.');
    const ids = new Set(), scenes = [], shotDurations = {}, shotFingerprints = {}, shotReferences = {}, shotPlans = {}, projectionContexts = {};
    for (const [index, shot] of project.plan.shots.entries()) {
      if (index > throughIndex) break;
      if (!plain(shot) || !ID.test(shot.id || '') || ids.has(shot.id)) throw fail(400, 'Each planned clip needs a different valid ID.');
      ids.add(shot.id);
      if (typeof shot.prompt !== 'string' || !shot.prompt.trim()) throw fail(400, `Write a video prompt for clip ${index + 1}.`);
      if (!Number.isFinite(shot.duration) || shot.duration <= 0) throw fail(400, `Choose a positive duration for clip ${index + 1}.`);
      if (shot.duration * fps > highest + .001) throw fail(400, `Split ${shot.title || `clip ${index + 1}`} into clips no longer than ${(highest / fps).toFixed(2)} seconds for ${recipe.name || recipe.id}.`, 'director_duration_requires_split');
      if (!['cut', 'continue'].includes(shot.connection)) throw fail(400, 'Choose a cut or continuation for each clip.');
      if (shot.connection === 'continue' && !index) throw fail(400, 'The first clip must begin with a cut.');
      for (const key of ['sourceId', 'lastSourceId']) if (shot[key] !== undefined && (typeof shot[key] !== 'string' || shot[key].length > 200)) throw fail(400, `Choose a saved ${key === 'sourceId' ? 'starting' : 'ending'} image.`);
      const authoredReferences = directorReferenceIds(shot.referenceIds || [], references);
      const previousShot = project.plan.shots[index - 1];
      const deferredOpening = project.materials?.sequential === true && referenceMode && recipe.supportsGuideImage === true
        && shot.connection === 'continue' && previousShot && directorStructuredPromptCurrent(shot)
        && directorContinuityStateCurrent(shot) && directorContinuityStateCurrent(previousShot)
        && shot.continuity.groupId === previousShot.continuity.groupId && !/<Reference\s+[^<>]+>|<Picture\s+\d+>/i.test(shot.prompt);
      const materials = managedStory ? shotMaterials(project, shot, currentMaterials, { requireOpening: !deferredOpening }) : null;
      let promptReferences = materials ? [...references, ...materials.references] : references;
      let selectedReferences = referenceMode ? materials ? materials.references.map(item => item.id) : authoredReferences : [];
      if (referenceMode && !selectedReferences.length) throw fail(400, `Select at least one reference image for ${shot.title || `clip ${index + 1}`}.`, 'director_reference_required');
      const frameContinuation = !referenceMode && shot.connection === 'continue';
      const group = managedStory && directorContinuityStateCurrent(shot) ? directorContinuityGroup(project.story, shot) : null;
      const guided = referenceMode && Boolean(group);
      if (guided && recipe.supportsGuideImage !== true) throw fail(409, recipe.guideImageSupport?.reason || 'Update ComfyUI to anchor the film opening and displayed boundary frames with the H3 reference profile.', 'director_guide_unavailable');
      const prior = project.plan.shots[index - 1];
      const priorGroup = prior && directorContinuityStateCurrent(prior) ? directorContinuityGroup(project.story, prior) : null;
      const linkedReference = guided && priorGroup?.id === group.id;
      const openingEvidence = materials?.opening && directorStructuredPromptCurrent(shot)
        ? directorApprovedOpeningEvidence(project, shot, materials.opening) : null;
      const compiledOpeningStill = openingEvidence ? directorCompiledOpeningStill(project, shot) : null;
      const directions = directorShotPrompt(shot, project.story, base.generateAudio, { style: project.style || '', noSpeech: directorNoSpeech(project), spokenLanguage: project.spokenLanguage || 'English',
        openingEvidence, compiledOpeningStill, finalOutcome: index === project.plan.shots.length - 1 ? project.story?.endingPrompt || '' : '' });
      // An automatically rendered continuation already receives its real start
      // from the preceding displayed endpoint. A separate planned still would
      // compete with that pose as a Ref2VA picture. Keep it in the film's saved
      // materials and full inspection authority, but do not send it twice.
      // Manual whole prompts and explicit picture/reference tokens retain their
      // complete input order and authority, as do intentional composition cuts.
      const automaticGuide = automaticGuideDirections(shot, guided, directions);
      const endpointOnly = automaticGuide && linkedReference && shot.connection === 'continue';
      // For an automatic composition cut, its own opening already enters the
      // native model through frame zero. Do not also make the same source an
      // all-clip picture reference. Canonical identities/place and the separate
      // previous-endpoint reference at a linked cut retain their roles.
      const openingGuideOnly = automaticGuide && shot.connection === 'cut' && Boolean(materials.opening);
      const omitOpeningPicture = endpointOnly || openingGuideOnly;
      const continuityConditioning = omitOpeningPicture ? { version: 1, startAuthority: endpointOnly ? 'previous-displayed-endpoint-guide' : 'planned-opening-guide',
        ...(materials.opening ? { omittedPlannedOpening: { artifactId: materials.opening.id, sourceId: materials.opening.sourceId } } : { plannedOpeningRequired: false }),
        canonicalReferenceIds: selectedReferences.filter(id => id !== materials.opening?.id) } : null;
      if (omitOpeningPicture) selectedReferences = selectedReferences.filter(id => id !== materials.opening?.id);
      // An approved automatic cut has already established this shot's actual
      // place and conditions. Use those exact pixels in its location slot as
      // well as frame zero, rather than competing with an independently lit
      // canonical set. Canonical artifacts remain unchanged for image creation
      // and identity inspection; the projection records both source roles.
      const locationArtifact = recipe.id === 'minimax-h3-ref2va' && openingGuideOnly && openingEvidence
        ? currentMaterials.find(item => item.kind === 'location' && item.entityId === shot.locationId && selectedReferences.includes(item.id)) : null;
      const locationReferenceReplacement = locationArtifact ? { version: 1, role: 'location', entityId: locationArtifact.entityId,
        canonicalArtifactId: locationArtifact.id, originalSourceId: locationArtifact.sourceId, openingArtifactId: materials.opening.id,
        sourceId: openingEvidence.sourceId, sourceHash: openingEvidence.sourceHash, requirementFingerprint: openingEvidence.requirementFingerprint } : null;
      if (locationReferenceReplacement) {
        continuityConditioning.locationReferenceReplacement = locationReferenceReplacement;
        promptReferences = promptReferences.map(reference => reference.id === locationArtifact.id ? { ...reference, sourceId: openingEvidence.sourceId } : reference);
      }
      if (referenceMode && !selectedReferences.length) throw fail(400, `Select at least one canonical reference image for ${shot.title || `clip ${index + 1}`}.`, 'director_reference_required');
      if (linkedReference && shot.connection === 'cut' && selectedReferences.length >= (recipe.maxReferenceImages || 9)) throw fail(400, 'Keep one H3 reference slot available for the preceding displayed frame at this composition cut.', 'director_reference_limit');
      const sourceId = materials?.opening?.sourceId || shot.sourceId;
      const mode = referenceMode ? 'reference' : frameContinuation || sourceId ? 'image' : 'text';
      if (!recipe.modes?.includes(mode)) throw fail(400, mode === 'image' ? 'This video profile cannot continue from an image.' : 'This video profile needs a starting image for every cut.', 'director_video_mode_unavailable');
      if (!referenceMode && shot.lastSourceId && !recipe.supportsLastFrame) throw fail(400, 'This video profile does not support an ending image.');
      const frames = Math.max(lowest, Math.min(highest, offset + Math.ceil((shot.duration * fps - offset) / grid.step) * grid.step));
      let prompt = compileReferencePrompt(directions, promptReferences, selectedReferences, referenceMode, materials?.replacements);
      const automaticPrompt = directorStructuredPromptCurrent(shot);
      const authoredWholePrompt = Boolean(shot.promptProvenance && !automaticPrompt);
      if (referenceMode && materials && !authoredWholePrompt) prompt += '\nFilm materials:\n' + filmReferenceDirections(project, shot, materials, { boundaryGuide: linkedReference && shot.connection === 'continue', referenceIds: selectedReferences, endpointOnly, openingGuideOnly, concise: automaticPrompt });
      const settings = { ...clone(base), prompt, frames, mode };
      delete settings.sourceId; delete settings.lastSourceId; delete settings.guideSourceId;
      if (referenceMode) settings.referenceSourceIds = selectedReferences.map(id => promptReferences.find(reference => reference.id === id).sourceId);
      else {
        delete settings.referenceSourceIds;
        if (!frameContinuation && sourceId) settings.sourceId = sourceId;
        if (shot.lastSourceId) settings.lastSourceId = shot.lastSourceId;
      }
      if (guided && materials.opening) settings.guideSourceId = materials.opening.sourceId;
      if (settings.referenceSourceIds && new Set(settings.referenceSourceIds).size !== settings.referenceSourceIds.length) throw fail(400, 'Use each reference image only once in a shot.');
      const referenceBindings = selectedReferences.map(id => {
        const reference = promptReferences.find(item => item.id === id), artifact = project.materials?.artifacts?.find(item => item.id === id);
        return { ...reference, ...(artifact ? { entityId: artifact.entityId, kind: artifact.kind } : {}) };
      });
      const projectionArgs = { project, shot, settings, openingEvidence, referenceBindings, environmentId: executionEnvironmentId };
      const savedProjection = sourceExecutionProjections[shot.id];
      const currentProjection = directorShotExecutionProjectionCurrent(projectionArgs, savedProjection) ? savedProjection : null;
      projectionContexts[shot.id] = { shotId: shot.id, settings: clone(settings), openingEvidence: clone(openingEvidence), referenceBindings: clone(referenceBindings) };
      const h3Prompt = directorH3NativeShotPrompt(project, shot, settings, { openingEvidence, compiledOpeningStill,
        executionProjection: currentProjection, environmentId: executionEnvironmentId,
        guideAuthority: continuityConditioning?.startAuthority,
        finalOutcome: index === project.plan.shots.length - 1 ? project.story?.endingPrompt || '' : '',
        referenceBindings });
      if (h3Prompt !== null) settings.prompt = prompt = compileReferencePrompt(h3Prompt, promptReferences, selectedReferences, referenceMode, materials?.replacements);
      const padded = frames / fps > shot.duration + .000001;
      const scene = { id: shot.id, name: String(shot.title || `Clip ${index + 1}`).slice(0, 160), settings, random,
        trimStart: 0, trimEnd: padded ? shot.duration : null,
        continuation: frameContinuation ? { sceneId: scenes[index - 1].id } : linkedReference
          ? { sceneId: scenes[index - 1].id, target: shot.connection === 'continue' ? 'guide' : 'reference' } : null };
      const renderer = relayRenderer(recipe, settings, scene, shot, scenes.at(-1));
      if (renderer) scene.renderer = renderer;
      scenes.push(scene);
      shotDurations[shot.id] = { requestedDuration: shot.duration, visibleDuration: shot.duration, actualDuration: frames / fps, padded, frames, fps };
      shotReferences[shot.id] = selectedReferences;
      shotFingerprints[shot.id] = fingerprint({ compilerVersion: COMPILER_VERSION, recipeVersion: recipe.version || null, samplingDefinition, referenceIds: selectedReferences, settings, random, continuation: scene.continuation,
        ...(renderer ? { renderer } : {}),
        ...(locationReferenceReplacement ? { locationReferenceReplacement } : {}) });
      const nativePromptProjection = automaticPrompt ? { version: DIRECTOR_NATIVE_PROMPT_VERSION, source: directorTimelineCurrent(shot) ? 'timed-shot' : 'structured-shot',
        sourcePromptDigest: shot.promptProvenance.promptDigest, compiledPromptDigest: createHash('sha256').update(prompt).digest('hex'),
        ...(h3Prompt !== null ? { h3FormatterVersion: DIRECTOR_H3_NATIVE_PROMPT_VERSION } : {}),
        ...(openingEvidence ? { openingEvidence: clone(openingEvidence) } : {}),
        ...(compiledOpeningStill ? { compiledOpeningStill: clone(compiledOpeningStill) } : {}),
        ...(currentProjection ? { executionProjection: { version: currentProjection.version, inputFingerprint: currentProjection.inputFingerprint,
          sourceDigest: currentProjection.input.binding.sourceDigest, openingDigest: currentProjection.input.binding.openingDigest,
          projectionDigest: currentProjection.projectionDigest, receiptDigest: currentProjection.receiptDigest, model: clone(currentProjection.model) } } : {}),
        ...(directorTimelineCurrent(shot) ? { timelineDigest: shot.timelineProvenance.timelineDigest } : {}) } : null;
      shotPlans[shot.id] = generationPlan(scene, selectedReferences, recipe, continuityConditioning, nativePromptProjection);
    }
    return { scenes, shotDurations, shotFingerprints, shotReferences, shotPlans, projectionContexts,
      sourceExecutionProjections: clone(sourceExecutionProjections), planFingerprint: fingerprint(scenes.map(executionPlan)), recipe };
  }
  async function validate(project, compiled, executionEnvironmentId = project.environmentId) {
    let anchorSourceId = '';
    const transferred = new Map();
    compiled.admittedSettings = {};
    // No graph is submitted here. Check every planned clip before admitting
    // any generation, so a later invalid selection cannot fail after earlier
    // clips have already spent GPU time.
    for (const scene of compiled.scenes) {
      const openingEvidence = compiled.shotPlans[scene.id]?.nativePromptProjection?.openingEvidence;
      if (openingEvidence) {
        if (typeof sources?.read !== 'function') throw fail(503, 'Read the owned approved opening before admitting its observed starting state.', 'director_opening_evidence_unavailable');
        const opening = await sources.read(project.environmentId, openingEvidence.sourceId);
        if (!Buffer.isBuffer(opening?.buffer) || createHash('sha256').update(opening.buffer).digest('hex') !== openingEvidence.sourceHash)
          throw fail(409, 'The approved opening pixels changed. Prepare and inspect the current opening before generating.', 'director_opening_evidence_changed');
      }
      if (!scene.continuation) anchorSourceId = scene.settings.sourceId || '';
      const settings = clone(scene.settings);
      if (scene.continuation && !scene.continuation.target && !settings.sourceId) {
        if (anchorSourceId) settings.sourceId = anchorSourceId;
        else if (settings.lastSourceId) settings.sourceId = settings.lastSourceId;
        else if (compiled.recipe.modes.includes('text')) settings.mode = 'text';
        else throw fail(400, 'A continuation with this profile needs a saved starting image in its preceding scene.');
      }
      if (executionEnvironmentId !== project.environmentId) {
        for (const field of ['sourceId', 'lastSourceId', 'guideSourceId']) if (settings[field]) {
          if (typeof sources?.clone !== 'function') throw fail(503, 'Starting-image transfer is unavailable.');
          if (!transferred.has(settings[field])) transferred.set(settings[field], (await sources.clone(project.environmentId, settings[field], executionEnvironmentId)).id);
          settings[field] = transferred.get(settings[field]);
        }
        if (settings.referenceSourceIds) settings.referenceSourceIds = await Promise.all(settings.referenceSourceIds.map(async sourceId => {
          if (typeof sources?.clone !== 'function') throw fail(503, 'Reference-image transfer is unavailable.');
          if (!transferred.has(sourceId)) transferred.set(sourceId, (await sources.clone(project.environmentId, sourceId, executionEnvironmentId)).id);
          return transferred.get(sourceId);
        }));
      }
      const admitted = await prepare(executionEnvironmentId, { settings });
      if (!completeSettings(admitted?.settings)) throw fail(502, 'The video profile did not return a complete validated settings snapshot.', 'director_settings_incomplete');
      const snapshot = clone(admitted.settings);
      // These IDs belong to project storage. Preflight may temporarily use a
      // transferred image or a surrogate anchor for a future continuation.
      for (const field of ['mode', 'sourceId', 'lastSourceId', 'guideSourceId', 'referenceSourceIds']) {
        if (scene.settings[field] !== undefined) snapshot[field] = clone(scene.settings[field]); else delete snapshot[field];
      }
      compiled.admittedSettings[scene.id] = snapshot;
    }
  }
  function timeline(video, project) {
    const previous = new Map((video.timeline || []).map(item => [item.id, item]));
    return project.plan.shots.flatMap(shot => {
      const scene = video.scenes.find(item => item.id === shot.id), candidate = scene?.candidates?.find(item => item.promptId === scene.selectedCandidateId);
      const id = timelineId(shot.id), prior = previous.get(id), fileIndex = videoFile(candidate);
      if (fileIndex < 0) {
        // Keep the last successful clip visible while its replacement runs
        // or fails. Export still requires a complete current plan.
        if (!prior || !scene?.candidates?.some(item => item.promptId === prior.source?.promptId && videoFile(item) >= 0)) return [];
        return [{ ...clone(prior), name: scene.name }];
      }
      const source = { kind: 'job', promptId: candidate.promptId, fileIndex,
        ...(candidate.environmentId && candidate.environmentId !== video.environmentId ? { environmentId: candidate.environmentId } : {}) };
      const same = prior && fingerprint(prior.source) === fingerprint(source);
      const duration = videoTakeDuration(candidate) ?? prior?.sourceInfo?.duration;
      // A Director placement follows its scene's current edit, even when the
      // underlying generated take is unchanged. A stale shorter take remains
      // reviewable until its replacement is available; never over-trim it.
      const trimEnd = Number.isFinite(duration) && scene.trimEnd >= duration ? null : scene.trimEnd ?? null;
      return [{ id, name: scene.name, source, trimStart: scene.trimStart || 0, trimEnd,
        ...(same && prior.sourceInfo ? { sourceInfo: clone(prior.sourceInfo) } : {}) }];
    });
  }
  function expectedTrim(scene, project, record, compiled) {
    const requested = project.plan.shots.find(shot => shot.id === scene.id)?.duration;
    const saved = record.shotDurations?.[scene.id];
    // Existing takes retain their recorded edit unless a changed duration is
    // evidenced or this receipt already owns an explicit visible-duration plan.
    const editOwned = saved && (Math.abs(saved.requestedDuration - requested) > .000001
      || Number.isFinite(saved.visibleDuration) && Math.abs(saved.visibleDuration - saved.requestedDuration) < .000001);
    return editOwned ? trimPlan(compiled.scenes.find(item => item.id === scene.id) || scene) : trimPlan(scene);
  }
  function displayedTrimChanged(scene, expected) {
    const selected = scene.candidates?.find(take => take.promptId === scene.selectedCandidateId);
    const duration = videoTakeDuration(selected);
    const displayed = trim => ({ trimStart: trim.trimStart || 0, trimEnd: trim.trimEnd ?? duration ?? null });
    return fingerprint(displayed(expected)) !== fingerprint(displayed(scene));
  }
  function continuationChanged(take, video, project, record, compiled) {
    const dependency = take?.continuation;
    if (!dependency?.sceneId) return false;
    const source = video.scenes.find(scene => scene.id === dependency.sceneId);
    if (!source || dependency.candidateId !== source.selectedCandidateId) return true;
    if (!Object.hasOwn(dependency, 'trimEnd')) return false;
    const selected = source.candidates.find(candidate => candidate.promptId === dependency.candidateId);
    if (!completeSettings(selected?.settings)) return true;
    const expected = expectedTrim(source, project, record, compiled);
    const endpoint = end => end === null || end === undefined ? Math.round(videoTakeDuration(selected) * selected.settings.fps) - 1
      : Math.max(0, Math.floor(end * selected.settings.fps - 1 + .000001));
    return endpoint(dependency.trimEnd) !== endpoint(expected.trimEnd);
  }
  function summarize(project, record, video, compiled) {
    return directorWithProductionReadSnapshot(project, snapshot => summarizeSnapshot(snapshot, record, video, compiled));
  }
  function summarizeSnapshot(project, record, video, compiled) {
    const resultFingerprints = clone(record.resultFingerprints || {}), invalidatedResults = clone(record.invalidatedResults || {}), takePlans = clone(record.takePlans || {}), shots = [];
    for (const shot of project.plan.shots) {
      const scene = video.scenes.find(item => item.id === shot.id);
      const candidate = scene?.candidates?.find(item => item.promptId === scene.selectedCandidateId);
      const fileIndex = videoFile(candidate), completed = fileIndex >= 0 && verifiedTake(project, candidate, scene);
      for (const take of scene?.candidates || []) {
        const admitted = record.runPlans?.[take.runId]?.[shot.id];
        if (!takePlans[take.promptId] && admitted) takePlans[take.promptId] = { shotId: shot.id, fingerprint: admitted,
          compilerVersion: record.runCompilerVersions?.[take.runId] || null, referenceIds: clone(record.runReferences?.[take.runId]?.[shot.id] || []),
          ...(record.runShotPlans?.[take.runId]?.[shot.id] ? { generationPlan: clone(record.runShotPlans[take.runId][shot.id]), comparisonSource: 'admission-snapshot' } : {}),
          recipe: clone(record.runRecipes?.[take.runId] || record.recipeDefinition || null) };
        if (takePlans[take.promptId]) recoverTakePlan(takePlans[take.promptId], take, scene, record, shot.id);
        // Capture the take's actual immutable settings, including randomized
        // seeds and the resolved continuation image, without replacing them
        // with settings from a later editing session.
        if (takePlans[take.promptId] && plain(take.settings)) {
          takePlans[take.promptId].settings = clone(take.settings);
          takePlans[take.promptId].settingsFingerprint = fingerprint({ compilerVersion: takePlans[take.promptId].compilerVersion,
            recipe: takePlans[take.promptId].recipe?.id, referenceIds: takePlans[take.promptId].referenceIds, settings: take.settings });
        }
      }
      const admittedFingerprint = candidate && takePlans[candidate.promptId]?.fingerprint;
      if (completed && admittedFingerprint) resultFingerprints[shot.id] = { promptId: candidate.promptId, fingerprint: admittedFingerprint };
      const receipt = resultFingerprints[shot.id];
      const invalidated = invalidatedResults[shot.id];
      if (completed && invalidated && candidate.promptId !== invalidated.promptId && admittedFingerprint === record.shotFingerprints?.[shot.id]) delete invalidatedResults[shot.id];
      const continuation = (compiled.scenes.find(item => item.id === shot.id) || scene)?.continuation;
      const upstream = continuation ? shots.find(item => item.id === continuation.sceneId) : null;
      if (invalidatedResults[shot.id] && !ACTIVE.has(video.run?.status) && candidate?.continuation?.sceneId && upstream?.status === 'complete'
        && candidate.continuation.candidateId === upstream.promptId && !continuationChanged(candidate, video, project, record, compiled)) delete invalidatedResults[shot.id];
      const endpointChanged = continuationChanged(candidate, video, project, record, compiled);
      const affectedBy = [...new Set([...(invalidatedResults[shot.id]?.affectedBy || []), ...(upstream?.stale ? [upstream.id, ...upstream.affectedBy] : []), ...(endpointChanged && candidate.continuation?.sceneId ? [candidate.continuation.sceneId] : [])])];
      const compareTake = take => {
        const admission = takePlans[take?.promptId];
        if (!completeSettings(take?.settings)) return 'settings-missing';
        if (!admission) return 'admission-missing';
        if (!verifiedTake(project, take, scene)) return take?.qualityReview?.status === 'rejected' ? 'quality-rejected' : 'quality-review-required';
        if (!compiled.comparisonAvailable) { const previous = record.shots?.find(previous => previous.id === shot.id); return previous?.staleReason || (previous?.stale ? 'comparison-unavailable' : ''); }
        if (admission.generationPlan) return planDifference(admission.generationPlan, compiled.shotPlans?.[shot.id]);
        return admission.fingerprint === compiled.shotFingerprints[shot.id] ? '' : 'compiler-updated';
      };
      const selectedDifference = candidate ? compareTake(candidate) : '';
      const continuationStale = candidate?.continuation?.sceneId && Object.hasOwn(candidate.continuation, 'trimEnd') ? endpointChanged : scene?.staleContinuation;
      const stale = Boolean(fileIndex >= 0 && (selectedDifference
        || continuationStale || invalidatedResults[shot.id] || affectedBy.length));
      const pendingRun = ACTIVE.has(video.run?.status) && video.run.sceneIds?.includes(shot.id) && !candidateInspectedInRun(candidate, video.run);
      const latestReview = [...(scene?.candidates || [])].reverse().find(take => candidateInspectedInRun(take, video.run))?.qualityReview;
      const status = pendingRun ? video.run.currentSceneId === shot.id ? 'running' : 'queued' : stale ? 'stale' : completed ? 'complete'
        : ['rejected', 'failed', 'canceled'].includes(latestReview?.status) ? 'failed'
        : candidate?.status === 'complete' ? 'awaiting-output' : candidate?.status || 'pending';
      const job = pendingRun ? null : clipJobProgress(candidate, video.environmentId);
      const takes = (scene?.candidates || []).map(take => {
        const admission = takePlans[take.promptId], selected = take.promptId === candidate?.promptId;
        const dependencyChanged = continuationChanged(take, video, project, record, compiled);
        const staleReason = compareTake(take) || (dependencyChanged || selected && affectedBy.length ? 'continuation-changed' : selected && stale ? 'invalidated' : '');
        const fileIndex = videoFile(take), timing = clipJobProgress(take, video.environmentId);
        const start = Date.parse(timing?.startedAt), finish = Date.parse(timing?.finishedAt);
        return { promptId: take.promptId, runId: take.runId || null, takeNumber: take.takeNumber || null, status: take.status,
          selected, stale: fileIndex >= 0 && Boolean(staleReason), staleReason, files: clone(take.files || []), url: fileIndex >= 0 ? take.files[fileIndex].url || '' : '',
          settings: completeSettings(take.settings) ? clone(take.settings) : null, settingsAvailable: completeSettings(take.settings),
          admittedRecipe: clone(admission?.recipe || null), referenceIds: clone(admission?.referenceIds || []), settingsFingerprint: admission?.settingsFingerprint || null,
          createdAt: timing?.createdAt || null, startedAt: timing?.startedAt || null, finishedAt: timing?.finishedAt || null,
          elapsedMs: Number.isFinite(start) && Number.isFinite(finish) ? Math.max(0, finish - start) : null,
          timings: plain(take.timings) ? clone(take.timings) : null, preparationTimings: plain(take.preparationTimings) ? clone(take.preparationTimings) : null,
          qualityReview: clone(take.qualityReview || null), selectable: fileIndex >= 0 && verifiedTake(project, take, scene),
          error: take.error || take.connectionError || null };
      });
      shots.push({ id: shot.id, sceneId: shot.id, status, stale, affectedBy,
        promptId: candidate?.promptId || null, selectedPromptId: candidate?.promptId || null, takes,
        staleReason: takes.find(take => take.selected)?.staleReason || '', files: clone(candidate?.files || []),
        url: completed ? candidate.files[fileIndex].url || '' : '',
        error: candidate?.error || candidate?.connectionError || (video.run?.currentSceneId === shot.id ? video.run.error : null) || null,
        stage: job?.stage || { id: pendingRun && status === 'running' ? video.run.phase || 'preparing' : status, nodeId: null, nodeType: null },
        progress: job?.progress || null, queuePosition: job?.queuePosition ?? null, activityUnverified: job?.activityUnverified || false,
        createdAt: job?.createdAt || null, startedAt: job?.startedAt || null, finishedAt: job?.finishedAt || null,
        updatedAt: job?.updatedAt || null, connectionError: job?.connectionError || null,
        timings: job?.timings || null, preparationTimings: job?.preparationTimings || null,
        settings: candidate ? completeSettings(candidate.settings) ? clone(candidate.settings) : null : clone(record.admittedSettings?.[shot.id] || scene?.settings || null),
        settingsAvailable: candidate ? completeSettings(candidate.settings) : completeSettings(record.admittedSettings?.[shot.id] || scene?.settings),
        admittedRecipe: clone(takePlans[candidate?.promptId]?.recipe || null),
        ...(record.shotDurations?.[shot.id] || {}),
      });
    }
    let status;
    if (video.exports?.some(item => item.status === 'exporting')) status = 'exporting';
    else if (ACTIVE.has(video.run?.status)) status = video.run.status;
    else if (shots.length && shots.every(shot => shot.status === 'complete')) status = 'complete';
    else if (['failed', 'canceled', 'interrupted'].includes(video.run?.status)) status = video.run.status;
    else status = shots.some(shot => shot.promptId) ? 'partial' : 'ready';
    // A film edit selects and orders existing scenes through its timeline.
    // Omitted scenes retain their recorded takes, but their former position or
    // admission cannot make unchanged current clips need a new GPU run.
    const currentScenes = compiled.scenes.map(scene => video.scenes.find(item => item.id === scene.id)).filter(Boolean);
    const { authoringFingerprint: ignoredAuthoring, shotAuthoringFingerprints: ignoredShots, ...generationRecord } = record;
    return { ...generationRecord, ...(compiled.recipe ? { recipeDefinition: recipeDefinition(compiled.recipe) } : {}), status, shots, resultFingerprints, invalidatedResults, takePlans,
      planChanged: compiled.comparisonAvailable ? compiled.planFingerprint !== fingerprint(currentScenes.map(executionPlan))
        || currentScenes.some(scene => displayedTrimChanged(scene, expectedTrim(scene, project, record, compiled)))
        || compiled.scenes.some(scene => record.shotPlans?.[scene.id] && Boolean(planDifference(record.shotPlans[scene.id], compiled.shotPlans?.[scene.id]))) : record.planChanged,
      planComparisonAvailable: compiled.comparisonAvailable, planError: compiled.error || null,
      pollError: null,
      progress: productionProgress(project, record, video, shots, status),
      run: clone(video.run || null), exports: clone(video.exports || []), videoProject: clone(video),
      videoProjectRevision: video.revision, updatedAt: video.updatedAt || record.updatedAt || record.createdAt };
  }
  async function snapshotRecord(project, record, suppliedVideo) {
    let video = suppliedVideo || await read(record);
    const compiled = await observedPlan(project, record);
    let desired = timeline(video, project);
    let different = fingerprint(timelinePlan(desired)) !== fingerprint(timelinePlan(video.timeline || []));
    if (different && !busy(video)) {
      try { video = await videoProjects.save(record.environmentId, record.videoProjectId, { revision: video.revision, timeline: desired }); }
      catch (error) {
        if (error.statusCode !== 409) throw error;
        video = await read(record);
        desired = timeline(video, project);
        if (!busy(video) && fingerprint(timelinePlan(desired)) !== fingerprint(timelinePlan(video.timeline || []))) video = await videoProjects.save(record.environmentId, record.videoProjectId, { revision: video.revision, timeline: desired });
      }
      different = fingerprint(timelinePlan(timeline(video, project))) !== fingerprint(timelinePlan(video.timeline || []));
    }
    const result = { ...summarize(project, record, video, compiled), timelinePending: different };
    if (probeTake) {
      for (const shot of result.shots) for (const take of shot.takes) {
        const fileIndex = videoFile(take);
        if (fileIndex < 0) continue;
        const candidate = video.scenes.find(scene => scene.id === shot.id)?.candidates?.find(item => item.promptId === take.promptId);
        const owner = candidate?.environmentId || video.environmentId;
        const key = JSON.stringify([owner, take.promptId, take.files[fileIndex]]);
        const measurement = takeMeasurement(key, owner, { kind: 'job', promptId: take.promptId, fileIndex });
        if (Number.isFinite(measurement?.duration) && measurement.duration > 0) {
          take.actualDuration = measurement.duration;
          if (take.selected) shot.actualDuration = measurement.duration;
        }
      }
    }
    return remember(project, result);
  }
  async function ensure(project, { executionEnvironmentId: requested, throughShotId, signal } = {}) {
    checkAdmission(signal);
    const executionEnvironmentId = executionTarget(project, requested);
    let record = project.execution ? owned(project) : null;
    let video = record ? await read(record) : null;
    if (video && busy(video)) {
      const current = await snapshotRecord(project, record, video);
      if (current.planChanged || !current.planComparisonAvailable) throw fail(409, 'Stop the current production before changing its plan.', 'director_execution_active');
      return current;
    }
    const preparedThroughShotId = throughShotId ?? record?.preparedThroughShotId;
    const compiled = await compile(project, executionEnvironmentId, { throughShotId: preparedThroughShotId, prepareExecution: true, signal });
    checkAdmission(signal);
    for (const scene of compiled.scenes) if (scene.continuation?.target === 'guide' && !scene.settings.guideSourceId) {
      const boundary = await previousEndpoint(project, { shotId: scene.id, signal });
      scene.settings.guideSourceId = boundary.source.id;
      compiled.shotPlans[scene.id].settings.guideSourceId = boundary.source.id;
    }
    await validate(project, compiled, executionEnvironmentId);
    checkAdmission(signal);
    if (!video) {
      video = await videoProjects.create(project.environmentId, { name: String(project.name || project.plan.title || 'Director production').slice(0, 160), scenes: compiled.scenes,
        autoReleaseMemory: project.videoSettings.autoRelease !== false });
      record = { ownerId: project.id, environmentId: project.environmentId, videoProjectId: video.id, runPlans: {}, runRecipes: {}, runReferences: {}, runShotPlans: {}, runCompilerVersions: {}, takePlans: {}, resultFingerprints: {}, invalidatedResults: {}, createdAt: new Date().toISOString() };
    } else {
      const prior = new Map(video.scenes.map(scene => [scene.id, scene]));
      let scenes = compiled.scenes.map(scene => {
        const previous = prior.get(scene.id);
        const savedDuration = record.shotDurations?.[scene.id];
        const keepRecordedTrim = previous && savedDuration && (!Number.isFinite(savedDuration.visibleDuration) || Math.abs(savedDuration.visibleDuration - savedDuration.requestedDuration) > .000001)
          && savedDuration.requestedDuration === project.plan.shots.find(shot => shot.id === scene.id).duration;
        return { ...scene, selectedCandidateId: previous?.selectedCandidateId || null,
          ...(keepRecordedTrim ? trimPlan(previous) : trimPlan(scene)),
          continuation: scene.continuation ? { ...scene.continuation,
            candidateId: previous?.continuation?.sceneId === scene.continuation.sceneId ? previous.continuation.candidateId || null : null } : null };
      });
      if (preparedThroughShotId) {
        const plannedIds = new Set(project.plan.shots.map(shot => shot.id)), compiledIds = new Set(scenes.map(scene => scene.id));
        scenes = [...scenes, ...video.scenes.filter(scene => plannedIds.has(scene.id) && !compiledIds.has(scene.id))];
      }
      const name = String(project.name || project.plan.title || 'Director production').slice(0, 160);
      const autoReleaseMemory = project.videoSettings.autoRelease !== false;
      if (video.name !== name || video.autoReleaseMemory !== autoReleaseMemory || fingerprint(scenes.map(scenePlan)) !== fingerprint(video.scenes.map(scenePlan))) video = await videoProjects.save(record.environmentId, record.videoProjectId, { revision: video.revision, name, scenes, autoReleaseMemory });
    }
    // A read/prepare without a changed duration does not retime an older take.
    // Its recorded visible edit remains authoritative until an actual new run.
    for (const scene of compiled.scenes) {
      const saved = record.shotDurations?.[scene.id], current = video.scenes.find(item => item.id === scene.id);
      if (saved && (!Number.isFinite(saved.visibleDuration) || Math.abs(saved.visibleDuration - saved.requestedDuration) > .000001) && saved.requestedDuration === compiled.shotDurations[scene.id].requestedDuration) {
        const selected = current.candidates?.find(take => take.promptId === current.selectedCandidateId);
        const visibleEnd = current.trimEnd ?? videoTakeDuration(selected || current);
        compiled.shotDurations[scene.id] = { ...compiled.shotDurations[scene.id], visibleDuration: visibleEnd - (current.trimStart || 0) };
        Object.assign(scene, trimPlan(current));
      }
    }
    record = { ...record, ...(preparedThroughShotId ? { preparedThroughShotId } : {}), executionEnvironmentId, recipeDefinition: recipeDefinition(compiled.recipe), planFingerprint: compiled.planFingerprint,
      shotFingerprints: compiled.shotFingerprints, shotPlans: compiled.shotPlans, shotReferences: compiled.shotReferences, shotDurations: compiled.shotDurations,
      sourceExecutionProjections: compiled.sourceExecutionProjections, admittedSettings: compiled.admittedSettings };
    return snapshotRecord(project, record, video);
  }
  async function previousEndpoint(project, { shotId, signal } = {}) {
    checkAdmission(signal);
    const index = project.plan?.shots?.findIndex(shot => shot.id === shotId) ?? -1;
    if (index <= 0) throw fail(400, 'Choose a shot with a preceding displayed take.', 'director_endpoint_required');
    if (typeof extractFrame !== 'function' || typeof sources?.source !== 'function' || typeof sources?.read !== 'function') throw fail(503, 'Owned displayed endpoint extraction is unavailable.', 'director_endpoint_unavailable');
    const record = await snapshotRecord(project, owned(project)), previousShot = project.plan.shots[index - 1];
    const previous = record.shots.find(shot => shot.id === previousShot.id);
    if (previous?.status !== 'complete') throw fail(409, 'The preceding shot must have a current visually passed take before advancing the film.', 'director_endpoint_unverified');
    const scene = record.videoProject.scenes.find(item => item.id === previousShot.id), take = scene?.candidates.find(item => item.promptId === scene.selectedCandidateId);
    if (!qualityRequired(project) || !verifiedTake(project, take, scene) || !/^[a-f0-9]{64}$/i.test(take?.qualityReview?.sourceHashes?.takeRevision || '')) throw fail(409, 'Inspect the exact preceding displayed take before preparing another shot.', 'director_endpoint_unverified');
    const fps = take.settings.fps, trimEnd = scene.trimEnd ?? videoTakeDuration(take);
    const time = Math.max(scene.trimStart || 0, (Math.floor(trimEnd * fps + .000001) - 1) / fps);
    const fileIndex = videoFile(take), owner = take.environmentId || record.environmentId, sourceRevision = take.qualityReview.sourceHashes.takeRevision;
    const frame = await extractFrame(owner, { promptId: take.promptId, fileIndex, sourceRevision, time, signal }); checkAdmission(signal);
    if (!Number.isFinite(frame?.time) || Math.abs(frame.time - time) > 1e-6 || typeof frame.dataUrl !== 'string') throw fail(409, 'The reader did not confirm the exact preceding displayed frame.', 'director_endpoint_frame_mismatch');
    const prior = project.materials?.openingCanvases?.[shotId];
    let source;
    if (prior?.promptId === take.promptId && prior.sourceRevision === sourceRevision && prior.time === time && prior.source?.environmentId === project.environmentId) source = prior.source;
    else source = { ...await sources.source(project.environmentId, { dataUrl: frame.dataUrl, name: `${previousShot.title || previousShot.id} displayed endpoint.png` }), environmentId: project.environmentId };
    const image = await sources.read(project.environmentId, source.id); checkAdmission(signal);
    if (!Buffer.isBuffer(image?.buffer) || !image.buffer.length) throw fail(409, 'The saved displayed frame has no owned pixels.', 'director_endpoint_frame_mismatch');
    const sourceHash = createHash('sha256').update(image.buffer).digest('hex');
    if (prior && source.id === prior.source?.id && prior.sourceHash !== sourceHash) throw fail(409, 'The saved displayed frame changed.', 'director_endpoint_frame_mismatch');
    return { version: 1, ownerId: project.id, storyId: project.story.id, shotId, previousShotId: previousShot.id, promptId: take.promptId,
      fileIndex, sourceEnvironmentId: owner, sourceRevision, trimStart: scene.trimStart || 0, trimEnd, time, sourceHash, source: clone(source) };
  }
  async function generate(project, { shotIds = [], executionEnvironmentId: requested, signal } = {}) {
    checkAdmission(signal);
    const executionEnvironmentId = executionTarget(project, requested);
    let record = owned(project);
    if (!Array.isArray(shotIds) || new Set(shotIds).size !== shotIds.length || shotIds.some(id => !project.plan.shots.some(shot => shot.id === id))) throw fail(400, 'Choose different clips from this Director plan.');
    let video = await read(record);
    if (busy(video)) {
      if (shotIds.length) throw fail(409, 'Wait for the current production or stop it before regenerating clips.', 'director_execution_active');
      return snapshotRecord(project, record, video);
    }
    record = await snapshotRecord(project, record, video);
    if (record.planChanged || !record.planComparisonAvailable) throw fail(409, 'Prepare the updated plan before generating it.', 'director_execution_plan_changed');
    const beforeExecution = await compile(project, executionEnvironmentId, { throughShotId: record.preparedThroughShotId });
    if (typeof executionProjection?.compose === 'function' && Object.values(beforeExecution.projectionContexts).some(context =>
      directorShotExecutionProjectionScope({ project, shot: project.plan.shots.find(shot => shot.id === context.shotId), ...context }))) {
      // Existing prepared projects receive the same initial execution writer
      // before their first/replacement generation; this is not a poll action.
      record = await ensure(project, { executionEnvironmentId, throughShotId: record.preparedThroughShotId, signal });
      video = record.videoProject;
    }
    video = record.videoProject;
    const compiled = await compile(project, executionEnvironmentId, { throughShotId: record.preparedThroughShotId });
    if (shotIds.some(id => !compiled.scenes.some(scene => scene.id === id))) throw fail(409, 'Prepare this shot just before generating it.', 'director_execution_scope_invalid');
    const states = new Map(record.shots.map(shot => [shot.id, shot]));
    const selected = new Set(shotIds.length ? shotIds : record.shots.filter(shot => shot.status !== 'complete' && compiled.scenes.some(scene => scene.id === shot.id)).map(shot => shot.id));
    // A selected continuation needs a current, successful ancestor. Include
    // missing or stale prerequisites in their existing plan order.
    for (let index = compiled.scenes.length - 1; index >= 0; index--) {
      const scene = compiled.scenes[index];
      if (selected.has(scene.id) && scene.continuation && states.get(scene.continuation.sceneId)?.status !== 'complete') selected.add(scene.continuation.sceneId);
      if (qualityRequired(project) && selected.has(scene.id) && index > 0 && states.get(compiled.scenes[index - 1].id)?.status !== 'complete') selected.add(compiled.scenes[index - 1].id);
    }
    const sceneIds = project.plan.shots.filter(shot => selected.has(shot.id)).map(shot => shot.id);
    if (!sceneIds.length) return record;
    if (sceneIds.some(id => fingerprint(video.scenes.find(scene => scene.id === id)?.renderer || null)
      !== fingerprint(compiled.scenes.find(scene => scene.id === id)?.renderer || null))) throw fail(409,
      'Prepare the current video renderer before generating this production.', 'director_execution_plan_changed');
    // Recheck the live model and source selections for the whole batch before
    // generation; installation or source readiness may have changed since ensure.
    await validate(project, compiled, executionEnvironmentId);
    checkAdmission(signal);
    const scenes = video.scenes.map(scene => selected.has(scene.id) ? { ...scene, ...trimPlan(compiled.scenes.find(item => item.id === scene.id)) } : scene);
    if (fingerprint(scenes.map(scenePlan)) !== fingerprint(video.scenes.map(scenePlan))) {
      video = await videoProjects.save(record.environmentId, record.videoProjectId, { revision: video.revision, scenes });
    }
    const invalidatedResults = clone(record.invalidatedResults || {});
    let causes = [];
    for (const shot of project.plan.shots) {
      if (!compiled.scenes.find(scene => scene.id === shot.id)?.continuation) causes = [];
      if (causes.length && !selected.has(shot.id) && states.get(shot.id)?.promptId) invalidatedResults[shot.id] = { promptId: states.get(shot.id).promptId, affectedBy: [...causes] };
      if (selected.has(shot.id)) causes.push(shot.id);
    }
    checkAdmission(signal);
    if (qualityRequired(project)) {
      if (typeof takeInspector?.preflight !== 'function' || typeof videoProjects.configureDirectorVerification !== 'function') throw fail(503, 'The required visual take inspector is unavailable.', 'director_take_inspector_unavailable');
      await takeInspector.preflight(project, executionEnvironmentId, { signal, shotIds: sceneIds, requirePreparedOpening: true }); checkAdmission(signal);
      video = await videoProjects.configureDirectorVerification(record.environmentId, record.videoProjectId,
        { revision: video.revision, ownerId: project.id, project: verificationContext(project) }, takeInspector);
    }
    video = await videoProjects.generate(record.environmentId, record.videoProjectId, { revision: video.revision, sceneIds, executionEnvironmentId });
    const runPlans = { ...record.runPlans, [video.run.id]: Object.fromEntries(sceneIds.map(id => [id, record.shotFingerprints[id]])) };
    while (Object.keys(runPlans).length > 32) delete runPlans[Object.keys(runPlans)[0]];
    const runRecipes = { ...record.runRecipes, [video.run.id]: recipeDefinition(compiled.recipe) };
    const runReferences = { ...record.runReferences, [video.run.id]: clone(compiled.shotReferences) };
    const runShotPlans = { ...record.runShotPlans, [video.run.id]: clone(compiled.shotPlans) };
    const runCompilerVersions = { ...record.runCompilerVersions, [video.run.id]: COMPILER_VERSION };
    for (const key of Object.keys(runRecipes)) if (!runPlans[key]) { delete runRecipes[key]; delete runReferences[key]; }
    for (const key of Object.keys(runShotPlans)) if (!runPlans[key]) { delete runShotPlans[key]; delete runCompilerVersions[key]; }
    record = { ...record, executionEnvironmentId, runPlans, runRecipes, runReferences, runShotPlans, runCompilerVersions, invalidatedResults,
      shotDurations: { ...record.shotDurations, ...Object.fromEntries(sceneIds.map(id => [id, compiled.shotDurations[id]])) }, admittedSettings: compiled.admittedSettings };
    remember(project, record);
    return snapshotRecord(project, record, video);
  }
  async function stop(project) {
    const record = owned(project);
    await read(record);
    const video = await videoProjects.stop(record.environmentId, record.videoProjectId);
    return snapshotRecord(project, record, video);
  }
  async function selectTake(project, { shotId, promptId } = {}) {
    const record = owned(project), video = await read(record);
    if (busy(video)) throw fail(409, 'Wait for the active production or export before selecting another take.', 'director_execution_active');
    const scene = video.scenes.find(scene => scene.id === shotId), selected = scene?.candidates.find(take => take.promptId === promptId);
    if (!scene || !project.plan?.shots.some(shot => shot.id === shotId) || !selected || videoFile(selected) < 0) throw fail(400, 'Choose a completed take recorded for this shot.', 'director_take_invalid');
    if (!verifiedTake(project, selected, scene)) throw fail(409, 'Only a visually passed take can be selected for this Director film.', 'director_take_verification_required');
    const refreshed = await snapshotRecord(project, record, video);
    const admission = refreshed.takePlans[promptId];
    if (!admission || !completeSettings(selected.settings)) throw fail(409, 'This take has no verified generation settings. Regenerate the shot before selecting it.', 'director_take_settings_missing');
    const duration = videoTakeDuration(selected);
    const visibleDuration = Math.min(project.plan.shots.find(shot => shot.id === shotId).duration, duration);
    const keepAuthoredTrim = selected.relay?.engine === 'h3-relay' && selected.relay.exactDelivery === true && Number.isFinite(scene.trimEnd);
    const selectedTrimEnd = visibleDuration < duration - .000001 || keepAuthoredTrim ? visibleDuration : null;
    const scenes = video.scenes.map(scene => ({ ...scenePlan(scene), selectedCandidateId: scene.id === shotId ? promptId : scene.selectedCandidateId,
      trimStart: scene.id === shotId ? 0 : scene.trimStart || 0, trimEnd: scene.id === shotId ? selectedTrimEnd : scene.trimEnd ?? null,
      continuation: clone(scene.continuation || null) }));
    const saved = await videoProjects.save(record.environmentId, record.videoProjectId, { revision: refreshed.videoProjectRevision, scenes });
    const invalidatedResults = clone(refreshed.invalidatedResults);
    // Selecting a recorded take may restore the exact prerequisite of an older
    // continuation. Actual candidate dependencies determine validity on read.
    delete invalidatedResults[shotId];
    return snapshotRecord(project, { ...refreshed, invalidatedResults }, saved);
  }
  async function exportProduction(project, { format = 'mp4', width, height, fps, upscale, saveFolder, executionEnvironmentId: requested } = {}) {
    if (!FORMATS.has(format) || format === 'webp') throw fail(400, 'Choose MP4, WebM or AVI to save a film in Assets Videos.');
    const params = { width, height, fps };
    for (const [key, value] of Object.entries(params)) if (value !== undefined && (!Number.isFinite(value) || value <= 0 || value > (key === 'fps' ? 120 : 16384))) throw fail(400, `Choose a valid export ${key}.`);
    if (upscale !== undefined && (!plain(upscale) || Object.keys(upscale).some(key => !['engine', 'scale', 'model', 'vae'].includes(key)) || upscale.engine !== 'seedvr2' || upscale.scale !== 2
      || ['model', 'vae'].some(key => typeof upscale[key] !== 'string' || !upscale[key] || upscale[key].length > 2048))) throw fail(400, 'Choose the existing SeedVR2 2× model and VAE for finalization.');
    if (upscale && (format !== 'mp4' || Object.values(params).some(value => value !== undefined))) throw fail(400, 'SeedVR2 finalization preserves FPS and chooses its output size. Use MP4 without size or FPS overrides.');
    const record = await snapshotRecord(project, owned(project));
    if (record.planChanged || !record.planComparisonAvailable || record.status !== 'complete' || record.timelinePending) throw fail(409, 'Generate and review all current clips before exporting the production.', 'director_export_incomplete');
    let videoRevision = record.videoProjectRevision;
    const title = project.name === 'Untitled Director' ? project.story?.title || project.plan?.title || project.name : project.name;
    const desiredAudio = project.music?.audioTrack || null;
    const audioFields = value => value ? Object.fromEntries(['source', 'sourceInfo', 'trimStart', 'trimEnd', 'offset', 'volumeDb', 'fadeIn', 'fadeOut', 'originalVolumeDb'].map(key => [key, value[key]])) : null;
    const audioChanged = JSON.stringify(audioFields(desiredAudio)) !== JSON.stringify(audioFields(record.videoProject.audioTrack));
    if (title !== record.videoProject.name || audioChanged) {
      const saved = await videoProjects.save(record.environmentId, record.videoProjectId, { revision: videoRevision, name: title,
        ...(audioChanged ? { audioTrack: clone(desiredAudio) } : {}) });
      videoRevision = saved.revision;
    }
    const video = await videoProjects.exportProject(record.environmentId, record.videoProjectId, { revision: videoRevision, target: 'sequence', format, saveFilm: true,
      ...(saveFolder ? { saveFolder } : {}),
      ...Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined)),
      ...(upscale ? { upscale: clone(upscale), executionEnvironmentId: executionTarget(project, requested) } : {}) });
    return snapshotRecord(project, record, video);
  }
  async function filmAction(project, options, action) {
    const record = owned(project), video = await videoProjects.get(record.environmentId, record.videoProjectId);
    if (!ID.test(options?.exportId || '') || !video.exports?.some(item => item.id === options.exportId)) throw fail(404, 'Choose a saved film from this Director project.');
    const updated = await videoProjects[action](record.environmentId, record.videoProjectId, options.exportId,
      { revision: video.revision, ...(options.saveFolder ? { saveFolder: options.saveFolder } : {}) });
    return snapshotRecord(project, record, updated);
  }
  return {
    durationLimits: project => directorRecipeDurationLimits({ recipeId: project?.recipeId, fps: project?.videoSettings?.fps }),
    preflight: (project, options) => locked(project, () => preflight(project, options)),
    ensure: (project, options) => locked(project, () => ensure(project, options)),
    previousEndpoint: (project, options) => locked(project, () => previousEndpoint(project, options)),
    generate: (project, options) => locked(project, () => generate(project, options)),
    snapshot: project => locked(project, () => project.execution ? snapshotRecord(project, owned(project)) : null),
    stop: project => locked(project, () => stop(project)),
    export: (project, options) => locked(project, () => exportProduction(project, options)),
    selectTake: (project, options) => locked(project, () => selectTake(project, options)),
    saveFilm: (project, options) => locked(project, () => filmAction(project, options, 'saveExport')),
    deleteFilm: (project, options) => locked(project, () => filmAction(project, options, 'deleteExport')),
    restoreFilm: (project, options) => locked(project, () => filmAction(project, options, 'restoreExport')),
  };
}
