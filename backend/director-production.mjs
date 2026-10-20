import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { directorMaterialTasks, attachDirectorMaterials, directorMaterialArtifact, directorMaterialImageSettings, directorOpeningDimensions, directorMaterialInspirationReferences } from './director-materials.mjs';
import { directorMaterialReferencePlan, DIRECTOR_MATERIAL_REFERENCE_ROLE_VERSION } from './director-materials-reference.mjs';
import { directorOpeningRequirementContext, directorOpeningRequirementFingerprint, directorCompiledOpeningStill,
  directorOpeningUsesDirectPixels } from './director-opening-requirements.mjs';
import { directorOpeningDepictionRevisionCurrent, DIRECTOR_OPENING_DEPICTION_VERSION } from './director-opening-depiction-revision.mjs';
export { directorMaterialTasks, attachDirectorMaterials } from './director-materials.mjs';

const clone = value => structuredClone(value);
const plain = value => value && typeof value === 'object' && !Array.isArray(value);
const fail = (statusCode, message, code) => Object.assign(new Error(message), { statusCode, code });
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const check = signal => { if (signal?.aborted) throw Object.assign(new Error('Production preparation canceled.'), { name: 'AbortError' }); };
const stamp = () => new Date().toISOString();

function nativeOpeningPrompt(picture) {
  if (!picture?.firstPicture?.text) throw fail(409, 'Rebuild this plan to prepare its camera-visible first picture.', 'director_first_picture_required');
  return 'Create one complete cinematic scene image across the whole frame. The current scene description determines its physical body pose, gaze, contact, camera framing, light and weather. ' + picture.firstPicture.text;
}

function materialInitialSettings(project, task, settings) {
  const original = directorMaterialImageSettings(project, task, settings);
  if (task.kind !== 'opening' || !plain(task.openingAuthority)) return original;
  const shot = project.plan?.shots?.find(item => item.id === task.shotId), compiled = directorCompiledOpeningStill(project, shot);
  const requiredOpening = directorOpeningRequirementContext(project, shot), picture = requiredOpening.currentFirstFrame;
  if (!directorOpeningUsesDirectPixels(requiredOpening)) return original;
  const prompt = nativeOpeningPrompt(picture);
  const actorIds = picture.visibleActorIds, visibleProps = picture.props.map(prop => ({ id: prop.id, ...(prop.description ? { description: prop.description } : {}) }));
  // An automatic image-relative facing/coordinate or registry owner is not a
  // source-owned gaze/contact instruction. Keep those proposals in the full
  // receipt; the native first instant uses its visible posture and the exact
  // source/human beginning, rather than replaying invented custody or facing.
  task.firstPromptAuthority = { version: 1, source: 'camera-bound-source-opening', taskFingerprint: task.fingerprint,
    nativePromptContract: { version: 2, depictionVersion: DIRECTOR_OPENING_DEPICTION_VERSION, referenceRoleVersion: DIRECTOR_MATERIAL_REFERENCE_ROLE_VERSION,
      promptDigest: digest(prompt), targetDigest: digest({ requiredOpening, currentFirstFrame: picture }) },
    ...(compiled ? { compiledOpeningStill: clone(compiled) } : {}), requirementFingerprint: directorOpeningRequirementFingerprint(project, shot),
    requiredOpening: clone(requiredOpening), currentFirstFrame: clone(picture), visibleActorIds: clone(actorIds), visibleProps: clone(visibleProps),
    stagingProposal: { prompt: task.prompt, openingAuthority: clone(task.openingAuthority) } };
  return { ...original, prompt };
}

function currentOpeningCache(project, task, settings, environmentId) {
  if (task.kind !== 'opening' || !task.candidateArtifact) return task;
  materialInitialSettings(project, task, settings);
  if (task.firstPromptAuthority?.source !== 'camera-bound-source-opening') return task;
  const artifact = task.candidateArtifact, oldAuthority = artifact.provenance?.firstPromptAuthority;
  const initial = artifact.provenance?.initialOpeningDepiction;
  const shot = project.plan.shots.find(item => item.id === task.shotId), requiredOpening = directorOpeningRequirementContext(project, shot);
  const input = { purpose: 'initial', project, task, picture: requiredOpening.currentFirstFrame, requiredOpening,
    references: task.dependencyIds.map(id => project.materials?.artifacts.find(item => item.id === id)), environmentId };
  if (oldAuthority?.taskFingerprint === task.fingerprint
    && digest(oldAuthority.nativePromptContract || null) === digest(task.firstPromptAuthority.nativePromptContract)
    && (artifact.conditioning !== 'reference' || artifact.provenance?.conditioningSettings?.referenceRolePolicy?.version === DIRECTOR_MATERIAL_REFERENCE_ROLE_VERSION)
    && initial && directorOpeningDepictionRevisionCurrent(input, initial.receipt)
    && initial.nativePrompt === nativeOpeningPrompt({ firstPicture: { text: initial.receipt.depiction } })
    && initial.nativePromptFingerprint === digest(initial.nativePrompt)) {
    task.initialOpeningDepiction = clone(initial); return task;
  }
  delete task.artifact; delete task.candidateArtifact;
  task.status = 'pending'; task.promptId = null; task.sourceId = null; task.url = '';
  return task;
}

async function composeOpening(project, task, settings, references, environmentId, openingDepictionRevision, signal) {
  const shot = project.plan.shots.find(item => item.id === task.shotId), requiredOpening = directorOpeningRequirementContext(project, shot);
  if (task.kind !== 'opening' || !directorOpeningUsesDirectPixels(requiredOpening)) return null;
  if (typeof openingDepictionRevision?.compose !== 'function') throw fail(503,
    'Prepare the selected local opening-depiction writer before composing this first image.', 'director_opening_depiction_revision_unavailable');
  const input = { purpose: 'initial', project: clone(project), task: clone(task), picture: clone(requiredOpening.currentFirstFrame),
    requiredOpening: clone(requiredOpening), references: clone(references), environmentId };
  const receipt = await openingDepictionRevision.compose({ ...clone(input), signal });
  try { check(signal); } catch (error) { error.openingDepictionRevision = clone(receipt); throw error; }
  const current = directorMaterialTasks(project, { imageSettings: settings, includeComplete: true }).find(item => item.id === task.id);
  if (!directorOpeningDepictionRevisionCurrent(input, receipt) || current?.fingerprint !== task.fingerprint
    || digest(directorOpeningRequirementContext(project, shot)) !== digest(requiredOpening))
    throw Object.assign(fail(409, 'The initial opening depiction no longer matches its unchanged source, camera, references and selected writer.',
      'director_opening_depiction_revision_stale'), { openingDepictionRevision: clone(receipt) });
  const prompt = nativeOpeningPrompt({ firstPicture: { text: receipt.depiction } });
  if (prompt.length > 8000) throw Object.assign(fail(409, 'The complete initial depiction exceeds the native 8000-character image limit. Nothing was truncated.',
    'director_material_reference_prompt_too_large'), { openingDepictionRevision: clone(receipt) });
  return { receipt: clone(receipt), nativePrompt: prompt, nativePromptFingerprint: digest(prompt) };
}

async function materialRepair(project, task, inspection, imageSettings, { openingDepictionRevision, references, environmentId, signal } = {}) {
  if (task.kind === 'opening' && plain(task.openingAuthority)) {
    // This authority is rebuilt from the unchanged plan, current dependencies
    // and chosen Image settings, not from an analyst's proposed replacement.
    const current = directorMaterialTasks(project, { imageSettings, includeComplete: true }).find(item => item.id === task.id);
    if (current?.kind === 'opening' && current.fingerprint === task.fingerprint
      && plain(current.openingAuthority) && digest(current.openingAuthority) === digest(task.openingAuthority)) {
      const opening = current.openingAuthority, group = opening.group;
      const actorIds = opening.start.actors.map(actor => actor.id);
      const target = { startState: opening.startState, start: clone(opening.start),
        ...(opening.camera ? { camera: clone(opening.camera) } : {}),
        visibleActorIds: clone(opening.camera?.frameCast?.startIds || actorIds),
        actorLabels: project.story.characters.filter(actor => actorIds.includes(actor.id)).map(({ id, name }) => ({ id, name })),
        ...(group ? { world: Object.fromEntries(['id', 'locationId', 'layout', 'axis', 'cameraSide']
          .filter(key => group[key] !== undefined).map(key => [key, clone(group[key])])),
          propDefinitions: group.props.map(prop => Object.fromEntries(['id', 'description', 'kind']
            .filter(key => prop[key] !== undefined).map(key => [key, clone(prop[key])]))) } : {}) };
      const priorCandidate = { description: inspection.description || '', issues: clone(inspection.issues),
        ...(inspection.candidateCastObservation ? { candidateCastObservation: clone(inspection.candidateCastObservation) } : {}),
        ...(inspection.openingStateGate ? { stateFindings: Object.fromEntries(['actorStates', 'propStates']
          .filter(key => inspection.openingStateGate[key] !== undefined).map(key => [key, clone(inspection.openingStateGate[key])])) } : {}) };
      const shot = project.plan.shots.find(item => item.id === task.shotId), context = directorOpeningRequirementContext(project, shot);
      if (directorOpeningUsesDirectPixels(context)) {
        const { proposedWorldOpening, currentFirstFrame, ...sourceContext } = context;
        const requiredOpening = { ...sourceContext, ...(currentFirstFrame ? { currentFirstFrame: clone(currentFirstFrame) } : {}),
          actorLabels: currentFirstFrame ? currentFirstFrame.actors.map(({ id, name }) => ({ id, name })) : clone(target.actorLabels),
          ...(currentFirstFrame ? { propDefinitions: currentFirstFrame.props.map(prop => Object.fromEntries(['id', 'description', 'kind']
            .filter(key => prop[key] !== undefined).map(key => [key, prop[key]]))) } : target.propDefinitions ? { propDefinitions: clone(target.propDefinitions) } : {}),
          visibleActorIds: clone(target.visibleActorIds), filmFrame: clone(directorOpeningDimensions(project)) };
        // The original automatic prompt contains imperative START/custody
        // prose. Retain it losslessly as proposed staging in the receipt;
        // replaying it here would overrule the source-first correction.
        const stagingProposal = { ...clone(target), prompt: task.prompt,
          ...(currentFirstFrame ? { currentFirstFrame: clone(currentFirstFrame) } : {}),
          ...(proposedWorldOpening ? { proposedWorldOpening: clone(proposedWorldOpening) } : {}) };
        if (typeof openingDepictionRevision?.revise !== 'function') throw fail(503,
          'Prepare the selected local opening-depiction writer before repairing this opening.', 'director_opening_depiction_revision_unavailable');
        const revisionInput = { project: clone(project), task: clone(task), picture: clone(currentFirstFrame), requiredOpening: clone(requiredOpening),
          inspection: clone(inspection), references: clone(references || []), environmentId };
        const revision = await openingDepictionRevision.revise({ ...clone(revisionInput), signal });
        try { check(signal); } catch (error) { error.openingDepictionRevision = clone(revision); throw error; }
        const currentAfterRevision = directorMaterialTasks(project, { imageSettings, includeComplete: true }).find(item => item.id === task.id);
        if (!directorOpeningDepictionRevisionCurrent(revisionInput, revision)
          || currentAfterRevision?.fingerprint !== current.fingerprint
          || digest(currentAfterRevision.openingAuthority) !== digest(current.openingAuthority)
          || directorOpeningRequirementFingerprint(project, shot) !== directorOpeningRequirementFingerprint(revisionInput.project, revisionInput.project.plan.shots.find(item => item.id === shot.id)))
          throw Object.assign(fail(409, 'The opening depiction revision no longer matches the unchanged current source, selected writer and rejected candidate.',
            'director_opening_depiction_revision_stale'), { openingDepictionRevision: clone(revision) });
        const prompt = nativeOpeningPrompt({ firstPicture: { text: revision.depiction } });
        if (prompt.length > 8000) throw Object.assign(fail(409,
          'The complete revised opening exceeds the native 8000-character image prompt limit. Nothing was truncated.', 'director_material_reference_prompt_too_large'),
        { openingDepictionRevision: clone(revision) });
        const depictionRevision = { receipt: clone(revision), nativePrompt: prompt, nativePromptFingerprint: digest(prompt) };
        return { prompt, depictionRevision,
          authority: { version: 1, source: 'source-grounded-opening', taskFingerprint: current.fingerprint,
            openingAuthorityDigest: digest(current.openingAuthority), requirementFingerprint: directorOpeningRequirementFingerprint(project, shot),
            requiredOpening: clone(requiredOpening), stagingProposal, rejectedCandidate: clone(priorCandidate), correction: inspection.repairPrompt,
            rejectedSourceId: inspection.sourceId || '', rejectedSourceHash: inspection.sourceHash || '' } };
      }
      return { prompt: task.prompt
        + '\nPREVIOUS REJECTED CANDIDATE FINDINGS (observed defects, not the requested depiction): ' + JSON.stringify(priorCandidate)
        + '\nRender a fresh candidate depicting the original ready-to-act START with its unchanged identity, physical set and camera. The candidate findings describe the old image; the analyst\'s proposed replacement is not new source authority.'
        + '\nAUTHORITATIVE CURRENT OPENING TARGET (unchanged): ' + JSON.stringify(target),
      authority: { version: 1, source: 'current-automatic-opening', taskFingerprint: current.fingerprint,
        openingAuthorityDigest: digest(current.openingAuthority), target: clone(target),
        rejectedSourceId: inspection.sourceId || '', rejectedSourceHash: inspection.sourceHash || '' } };
    }
  }
  // Authored whole prompts and other material domains retain their existing
  // corrective route. The original inspection remains intact in every receipt.
  return { prompt: task.prompt + '\nVERIFIED CORRECTION: ' + inspection.repairPrompt };
}

function imageSettings(catalog, requested = {}) {
  if (!plain(requested)) throw fail(400, 'Choose Image settings for production materials.');
  const recipe = catalog.recipes?.find(item => item.id === requested.recipeId)
    || (!requested.recipeId && catalog.recipes?.find(item => item.available && !item.modelSelection && !item.setupRequired));
  if (!recipe?.available) throw fail(409, recipe?.reason || 'Choose an available Image profile for production references.', 'director_image_setup');
  const defaults = recipe.defaults || {};
  const fields = Object.fromEntries(Object.entries(recipe.modelFields || {}).filter(([, field]) => field.selected).map(([key, field]) => [key, field.selected]));
  return { recipeId: recipe.id, width: defaults.width || 1024, height: defaults.height || 1024, ...fields,
    generation: Object.fromEntries(['steps', 'cfg', 'seed', 'sampler', 'scheduler'].filter(key => defaults[key] !== undefined).map(key => [key, defaults[key]])),
    output: { format: 'png', embedWorkflow: true, subfolder: 'AWIW/Director/Materials' }, ...clone(requested) };
}

// Director and future application agents use typed Composer services. Native
// jobs remain owned by their existing domain, while this receipt owns the
// preparation sequence and the links between story entities and artifacts.
export function createDirectorProduction({ images, conditionedImages, materialInspector, openingDepictionRevision, prepareMaterialInspection, music, sources, importSoundtrack, cancelJob, pollMs = 1000 } = {}) {
  async function catalog(project, executionEnvironmentId = project.environmentId) {
    if (!executionEnvironmentId) throw fail(400, 'Choose a running environment for production materials.');
    const results = await Promise.allSettled([images.catalog(executionEnvironmentId), music.catalog(executionEnvironmentId),
      conditionedImages ? conditionedImages.catalog(executionEnvironmentId) : Promise.resolve({ available: false, supportsReferences: false, maxReferenceImages: 0, reason: 'No reference-conditioned opening Image profile is configured; text generation cannot guarantee visual identity.' })]);
    const value = Object.fromEntries(['images', 'music'].map((key, index) => [key, results[index].status === 'fulfilled'
      ? results[index].value : { recipes: [], error: String(results[index].reason?.message || 'The generation catalog is unavailable.') }]));
    value.openingImages = results[2].status === 'fulfilled' ? clone(results[2].value) : { available: false, supportsReferences: false, maxReferenceImages: 0, reason: String(results[2].reason?.message || 'Reference-conditioned opening generation is unavailable.') };
    value.materialInspection = { enabled: Boolean(materialInspector), maxAttempts: 3 };
    value.canonicalImages = { perEntity: directorMaterialTasks({ ...project, plan: null }, { includeComplete: true }).filter(task => task.kind === 'character').map(task => {
      const references = directorMaterialInspirationReferences(project, task), supported = value.openingImages.available && references.length > 0 && references.length <= value.openingImages.maxReferenceImages;
      return { entityId: task.entityId, conditioning: supported ? 'reference' : 'text', sourceReferenceIds: references.map(item => item.id),
        ...(supported ? { steps: value.openingImages.steps, profileId: value.openingImages.profileId } : {}),
        reason: supported ? 'Uses the linked original subject as identity context before creating its shared film image.' : 'Uses the selected Image profile and explicit appearance directions.' };
    }) };
    try {
      const tasks = directorMaterialTasks(project, { includeComplete: true });
      value.openingImages.perShot = tasks.filter(task => task.kind === 'opening').map(task => {
        const references = task.dependencyTaskIds.map(id => tasks.find(item => item.id === id)
          || project.materials?.artifacts?.find(item => item.id === id));
        if (references.some(item => !item)) throw fail(409, 'The actual preceding scene canvas is unavailable.', 'director_material_endpoint_required');
        const plan = directorMaterialReferencePlan(references, value.openingImages);
        const supported = value.openingImages.available && value.openingImages.supportsReferences && plan.supported;
        return { shotId: task.shotId, conditioning: supported ? 'reference' : 'text', dependencyCount: task.dependencyTaskIds.length,
          nativeInputCount: plan.nativeInputCount, castPlate: plan.castPlate,
          ...(supported ? { steps: value.openingImages.steps } : {}), ...directorOpeningDimensions(project),
          reason: supported ? '' : value.openingImages.reason || 'This opening exceeds the verified reference profile capacity; text directions cannot guarantee visual identity.' };
      });
    } catch (error) { value.openingImages.perShot = []; value.openingImages.planError = String(error.message); }
    return value;
  }
  async function start(project, body, { signal, onUpdate = async () => {}, previousEndpoint } = {}) {
    check(signal);
    if (!project.story || project.story.status !== 'confirmed') throw fail(409, 'Confirm the story before preparing its production materials.');
    if (!['images', 'music'].includes(body.action)) throw fail(400, 'Choose references or soundtrack preparation.');
    const environmentId = body.executionEnvironmentId || project.environmentId;
    const receipts = [...(project.productionHistory || []), ...(project.production ? [project.production] : [])].filter(item => item.storyId === project.story.id && item.action === body.action);
    const previous = receipts.at(-1);
    if (receipts.some(receipt => receipt.tasks?.some(task => task.status === 'unknown' || task.status === 'submitting' && !task.promptId))) {
      throw fail(409, 'An earlier material submission was not acknowledged. Check its Tasks entry before starting another batch.', 'director_material_submission_unknown');
    }
    const state = { id: 'production_' + randomUUID(), action: body.action, status: 'running', phase: 'preparing', environmentId,
      storyId: project.story.id, tasks: [], createdAt: stamp(), updatedAt: stamp(), finishedAt: null };
    const publish = async (result, finished = false) => {
      state.updatedAt = stamp();
      await onUpdate({ state: clone(state), ...(result ? { result: clone(result) } : {}) });
      if (!finished) check(signal);
    };
    async function wait(service, task) {
      for (;;) {
        check(signal);
        const job = await service.getJob(environmentId, task.promptId);
        task.progress = job.progress || null; task.stage = job.stage || null;
        task.startedAt = job.startedAt || task.startedAt || null;
        await publish();
        if (job.status === 'complete' && job.files?.length && job.outputsFinalized !== false) return job;
        if (['failed', 'canceled', 'interrupted', 'submission-unknown'].includes(job.status)) throw fail(409, job.error || 'Production generation did not finish.', 'director_material_failed');
        await delay(pollMs, undefined, { signal });
      }
    }
    async function generate(service, task, settings) {
      task.settings = clone(settings); task.settingsFingerprint ||= digest(settings);
      task.status = 'submitting'; await publish();
      // Durable receipt before POST; an unacknowledged submit is never retried
      // automatically, which could otherwise create a duplicate GPU job.
      try {
        const submitted = await service.generate(environmentId, { settings, name: `${project.name} · ${task.label}` });
        task.promptId = submitted.job?.promptId || submitted.prompt_id;
        task.nativeSettings = clone(submitted.settings || settings);
        if (!task.promptId) throw fail(502, 'The engine did not acknowledge the production job.');
      } catch (error) { task.status = 'unknown'; task.error = String(error.message); await onUpdate({ state: clone(state) }); throw error; }
      task.status = 'running'; await publish();
      const job = await wait(service, task); task.finishedAt = job.finishedAt || stamp();
      return job;
    }
    try {
      let result = {};
      if (body.action === 'images') {
        if (body.sequential !== undefined && typeof body.sequential !== 'boolean') throw fail(400, 'Choose sequential image preparation.', 'director_material_scope_invalid');
        if (body.shotIds !== undefined && (!Array.isArray(body.shotIds) || !body.shotIds.length || new Set(body.shotIds).size !== body.shotIds.length || body.shotIds.some(id => !project.plan?.shots.some(shot => shot.id === id)))) throw fail(400, 'Choose current shots for material preparation.', 'director_material_scope_invalid');
        if (body.sequential) project = { ...project, materials: { ...clone(project.materials || {}), sequential: true, artifacts: clone(project.materials?.artifacts || []) } };
        if (previousEndpoint) {
          const index = project.plan.shots.findIndex(shot => shot.id === previousEndpoint.shotId), prior = project.execution?.shots?.find(shot => shot.id === previousEndpoint.previousShotId);
          if (!body.sequential || index <= 0 || !body.shotIds?.includes(previousEndpoint.shotId) || previousEndpoint.ownerId !== project.id || previousEndpoint.storyId !== project.story.id
            || project.plan.shots[index - 1].id !== previousEndpoint.previousShotId || prior?.status !== 'complete' || prior.promptId !== previousEndpoint.promptId
            || previousEndpoint.source?.environmentId !== project.environmentId || !previousEndpoint.source?.id || !/^[a-f0-9]{64}$/i.test(previousEndpoint.sourceRevision || '') || !/^[a-f0-9]{64}$/i.test(previousEndpoint.sourceHash || ''))
            throw fail(409, 'Use the exact owned visually passed preceding displayed frame.', 'director_material_endpoint_invalid');
          const artifactId = 'endpoint_' + digest(previousEndpoint).slice(0, 24), canvas = { ...clone(previousEndpoint), artifactId };
          project.materials.openingCanvases = { ...project.materials.openingCanvases, [canvas.shotId]: canvas };
          if (!project.materials.artifacts.some(item => item.id === artifactId)) project.materials.artifacts.push({ id: artifactId, kind: 'opening', shotId: canvas.previousShotId, entityId: '',
            label: 'Actual preceding displayed endpoint', sourceId: canvas.source.id, environmentId: project.environmentId, promptId: canvas.promptId,
            sourceHash: canvas.sourceHash, provenance: { displayedEndpoint: canvas } });
        }
        if (project.story.continuity?.version === 1 && !materialInspector) throw fail(503, 'Prepare an image-capable material analyst before generating film materials.', 'director_material_inspector_unavailable');
        if (body.regenerate !== undefined && typeof body.regenerate !== 'boolean') throw fail(400, 'Choose whether to regenerate film materials.');
        const requested = body.imageSettings || {};
        if (!plain(requested)) throw fail(400, 'Choose Image settings for film materials.');
        const savedSettings = project.materials?.imageSettings;
        const verificationRequired = Boolean(materialInspector);
        const materialProject = verificationRequired ? { ...project, materials: { ...project.materials, verificationRequired: true } } : project;
        const probeSettings = savedSettings ? { ...savedSettings, ...clone(requested), generation: { ...savedSettings.generation, ...requested.generation } } : undefined;
        const scope = body.shotIds ? { shotIds: body.shotIds } : {};
        state.tasks = directorMaterialTasks(materialProject, { imageSettings: probeSettings, includeComplete: true, ...scope })
          .map(task => currentOpeningCache(materialProject, task, probeSettings, environmentId));
        if (state.tasks.some(task => task.requiresActualEndpoint && task.status !== 'complete')) throw fail(409, 'Wait for the preceding visually passed displayed endpoint before preparing this cut.', 'director_material_endpoint_required');
        if (!body.regenerate && state.tasks.every(task => task.status === 'complete')) {
          state.status = 'complete'; state.phase = 'complete'; state.finishedAt = stamp(); await publish();
          return { ...attachDirectorMaterials(project, [], savedSettings, { verificationRequired }), production: clone(state) };
        }
        if (materialInspector) await materialInspector.preflight(materialProject, environmentId, { signal, taskIds: state.tasks.map(task => task.id) });
        const live = await images.catalog(environmentId), settings = imageSettings(live, probeSettings || requested);
        let working = clone(materialProject);
        state.tasks = directorMaterialTasks(working, { imageSettings: settings, includeComplete: true, ...scope })
          .map(task => currentOpeningCache(working, task, settings, environmentId));
        if (body.regenerate) for (const task of state.tasks) task.status = 'pending';
        let conditioning;
        if (conditionedImages) {
          try { conditioning = await conditionedImages.catalog(environmentId); }
          catch (error) { conditioning = { available: false, reason: String(error.message) }; }
        }
        // Admit every material before submitting the first one.
        for (const task of state.tasks.filter(task => task.status !== 'complete')) await images.prepare(environmentId, { settings: materialInitialSettings(working, task, settings) });
        const generated = [];
        for (let index = 0; index < state.tasks.length; index++) {
          const desired = currentOpeningCache(working, directorMaterialTasks(working, { imageSettings: settings, includeComplete: true, ...scope }).find(item => item.id === state.tasks[index].id), settings, environmentId);
          const task = state.tasks[index] = desired;
          if (task.status === 'complete' && !body.regenerate) continue;
          task.status = 'pending';
          state.phase = task.kind === 'opening' ? 'generating-openings' : 'generating-canonical-materials';
          let taskSettings = materialInitialSettings(working, task, settings);
          const references = task.kind === 'character' ? directorMaterialInspirationReferences(project, task)
            : task.dependencyIds.map(id => working.materials?.artifacts.find(item => item.id === id));
          if (task.kind === 'opening' && task.firstPromptAuthority?.source === 'camera-bound-source-opening') {
            if (!task.initialOpeningDepiction) {
              task.status = 'composing'; state.phase = 'composing-openings'; await publish();
              task.initialOpeningDepiction = await composeOpening(working, task, settings, references, environmentId, openingDepictionRevision, signal);
              task.status = 'pending'; await publish();
            }
            taskSettings = { ...taskSettings, prompt: task.initialOpeningDepiction.nativePrompt };
            await images.prepare(environmentId, { settings: taskSettings });
          }
          const useConditioning = ['opening', 'character'].includes(task.kind) && references.length > 0 && conditioning?.available === true && conditioning.supportsReferences === true
            && directorMaterialReferencePlan(references, task.kind === 'opening' ? conditioning : { ...conditioning, referenceGrouping: null }).supported && typeof conditionedImages?.prepare === 'function';
          const service = useConditioning ? conditionedImages : images;
          task.conditioning = useConditioning ? 'reference' : 'text';
          task.conditioningReason = useConditioning ? task.kind === 'character' ? 'Using the linked original subject as identity context.' : 'Using the verified reference-conditioned profile.'
            : task.kind !== 'opening' ? 'Canonical material created in the common film style.'
            : conditioning?.reason || (references.length > (conditioning?.maxReferenceImages || 0) && conditioning?.available ? 'This profile cannot condition all cast and location images together; using common textual identity and style directions.' : 'The selected Image profile uses text directions; visual identity is not guaranteed.');
          task.attempts = [];
          let artifact;
          for (let attempt = 0; attempt < (materialInspector ? 3 : 1); attempt++) {
            check(signal);
            task.attemptStartedAt = stamp(); task.attemptFinishedAt = null;
            let owned, fileIndex = 0, nativeJobTiming, cached = !body.regenerate && !attempt && task.candidateArtifact;
            if (cached) {
              owned = { id: cached.sourceId, url: cached.url, width: cached.width, height: cached.height };
              task.promptId = cached.promptId; task.nativeSettings = clone(cached.provenance?.settings || taskSettings);
              task.conditioning = cached.conditioning || task.conditioning;
              task.conditioningSettings = clone(cached.provenance?.conditioningSettings || null);
              nativeJobTiming = cached.provenance?.nativeJobTiming;
            } else {
              task.conditioning = useConditioning ? 'reference' : 'text';
              const generationSettings = useConditioning ? { settings: taskSettings, task, references } : { settings: taskSettings };
              if (useConditioning) task.conditioningSettings = await service.prepare(environmentId, generationSettings);
              else if (attempt) await service.prepare(environmentId, generationSettings);
              const jobSettingsFingerprint = digest({ settings: taskSettings, conditioning: task.conditioning, dependencyIds: useConditioning ? references.map(item => item.id) : [],
                ...(useConditioning ? { conditioningProfile: { profileId: task.conditioningSettings?.profileId || '', workingCanvasFit: task.conditioningSettings?.workingCanvasFit || '' } } : {}) });
              task.jobSettingsFingerprint = jobSettingsFingerprint;
              const prior = !body.regenerate && !attempt && [...receipts].reverse().flatMap(receipt => receipt.environmentId === environmentId ? receipt.tasks || [] : []).find(item => item.id === task.id && item.fingerprint === task.fingerprint && item.promptId && item.jobSettingsFingerprint === jobSettingsFingerprint
                && (!task.firstPromptAuthority?.nativePromptContract || digest(item.firstPromptAuthority?.nativePromptContract || null) === digest(task.firstPromptAuthority.nativePromptContract)
                  && (item.conditioning !== 'reference' || item.conditioningSettings?.referenceRolePolicy?.version === DIRECTOR_MATERIAL_REFERENCE_ROLE_VERSION)
                  && directorOpeningDepictionRevisionCurrent({ purpose: 'initial', project: working, task, references, environmentId,
                    picture: task.firstPromptAuthority.currentFirstFrame, requiredOpening: task.firstPromptAuthority.requiredOpening }, item.initialOpeningDepiction?.receipt)));
              const priorJob = prior ? await service.getJob(environmentId, prior.promptId) : null;
              let job;
              if (prior && !['failed', 'canceled', 'interrupted'].includes(priorJob.status)) { task.promptId = prior.promptId; task.settings = clone(taskSettings); task.nativeSettings = clone(priorJob.settings || prior.nativeSettings || taskSettings); task.status = 'running'; await publish(); job = await wait(service, task); }
              else {
                const port = useConditioning ? { getJob: service.getJob, generate: (id, { settings, name }) => service.generate(id, { settings, name, task: clone(task), references: clone(references) }) } : service;
                job = await generate(port, task, taskSettings);
              }
              task.executionBinding = clone(job.executionBinding || null);
              nativeJobTiming = { startedAt: job.startedAt || null, finishedAt: job.finishedAt || null };
              task.finishedAt ||= job.finishedAt || null;
              fileIndex = job.files.findIndex(file => /\.(png|jpe?g|webp|avif)$/i.test(file.filename));
              if (fileIndex < 0) throw fail(409, 'The material job contains no reusable image.');
              const source = await sources.source(environmentId, useConditioning && typeof service.resultSource === 'function'
                ? await service.resultSource(environmentId, job) : { promptId: task.promptId, fileIndex });
              owned = environmentId === project.environmentId ? source : await sources.clone(environmentId, source.id, project.environmentId);
            }
            task.sourceId = owned.id; task.url = owned.url;
            const receipt = { attempt: attempt + 1, startedAt: task.attemptStartedAt, finishedAt: null, promptId: task.promptId, sourceId: owned.id,
              environmentId: project.environmentId, settings: clone(task.nativeSettings || taskSettings), ...(nativeJobTiming ? { nativeJobTiming: clone(nativeJobTiming) } : {}),
              ...(task.firstPromptAuthority ? { firstPromptAuthority: clone(task.firstPromptAuthority) } : {}),
              ...(task.initialOpeningDepiction ? { initialOpeningDepiction: clone(task.initialOpeningDepiction) } : {}),
              ...(task.openingDepictionRevision ? { appliedOpeningDepictionRevision: clone(task.openingDepictionRevision) } : {}),
              ...(task.repairAuthority ? { repairAuthority: clone(task.repairAuthority) } : {}), inspection: null };
            task.attempts.push(receipt);
            let inspection;
            if (materialInspector) {
              task.status = 'inspecting'; task.progress = null; task.stage = { id: 'inspecting-material' }; state.phase = 'inspecting-materials'; await publish();
              if (prepareMaterialInspection) receipt.inspectionMemoryRelease = await prepareMaterialInspection(environmentId, { ...(task.executionBinding ? { executionBinding: task.executionBinding } : {}), signal });
              inspection = await materialInspector.inspect({ project: working, task: clone(task), source: { ...owned, environmentId: project.environmentId }, references: clone(references), attempt: attempt + 1, signal });
              check(signal);
              if (!plain(inspection) || typeof inspection.passed !== 'boolean' || !Array.isArray(inspection.issues) || inspection.passed && inspection.issues.length) throw fail(502, 'The image analyst did not return a complete, consistent material inspection.', 'director_material_inspection_invalid');
              inspection = { ...clone(inspection), taskFingerprint: task.fingerprint, inspectedAt: stamp() };
              task.attemptFinishedAt = receipt.finishedAt = stamp();
              receipt.inspection = inspection; task.inspection = inspection; await publish();
              if (!inspection.passed) {
                task.error = inspection.issues.map(issue => issue.message).filter(Boolean).join(' ') || 'The material could not be verified from its pixels.';
                if (attempt === 2) throw fail(409, `Film material ${task.label} could not pass visual inspection after 3 attempts: ${task.error}`, 'director_material_verification_failed');
                if (typeof inspection.repairPrompt !== 'string' || !inspection.repairPrompt.trim() || inspection.repairPrompt.length > 8000) throw fail(409, `Film material ${task.label} needs a complete corrective image description: ${task.error}`, 'director_material_verification_failed');
                task.status = 'repairing'; state.phase = 'repairing-materials'; await publish();
                const repair = await materialRepair(working, task, inspection, settings, { openingDepictionRevision, references, environmentId, signal });
                if (repair.depictionRevision) {
                  task.openingDepictionRevision = clone(repair.depictionRevision);
                  receipt.openingDepictionRevision = clone(repair.depictionRevision);
                }
                check(signal);
                if (repair.authority) task.repairAuthority = repair.authority;
                taskSettings = { ...clone(taskSettings), prompt: repair.prompt, generation: { ...taskSettings.generation, seed: ((taskSettings.generation?.seed || 0) + 104729) % 2 ** 32 } };
                task.promptId = null; task.sourceId = null; task.url = ''; task.finishedAt = null; task.startedAt = null; task.progress = null; task.stage = null;
                continue;
              }
            }
            task.attemptFinishedAt = receipt.finishedAt ||= stamp();
            task.status = 'complete'; task.error = ''; task.finishedAt ||= stamp();
            artifact = cached ? { ...clone(cached), inspection } : directorMaterialArtifact(project, task, owned, { promptId: task.promptId, fileIndex, generationEnvironmentId: environmentId, settings: task.nativeSettings || taskSettings,
              conditioningSettings: task.conditioningSettings, conditioning: task.conditioning, conditioningReason: task.conditioningReason, inspection, createdAt: task.finishedAt });
            if (!cached && nativeJobTiming) artifact.provenance.nativeJobTiming = clone(nativeJobTiming);
            if (!cached && task.firstPromptAuthority) artifact.provenance.firstPromptAuthority = clone(task.firstPromptAuthority);
            if (!cached && task.initialOpeningDepiction) artifact.provenance.initialOpeningDepiction = clone(task.initialOpeningDepiction);
            if (!cached && task.openingDepictionRevision) artifact.provenance.openingDepictionRevision = clone(task.openingDepictionRevision);
            break;
          }
          task.artifactId = artifact.id; generated.push(artifact);
          // Commit each completed artifact before beginning the next job so
          // cancellation/restart never loses already generated materials.
          result = attachDirectorMaterials(project, generated, settings, { verificationRequired }); working = { ...project, ...result };
          await publish(result);
        }
      } else {
        const live = await music.catalog(environmentId), requested = body.musicSettings || {};
        if (!plain(requested)) throw fail(400, 'Choose soundtrack generation settings.');
        const recipe = live.recipes?.find(item => item.id === requested.recipeId) || live.recipes?.find(item => item.ready);
        if (!recipe?.ready) throw fail(409, recipe?.reason || 'Prepare an available Music model for the soundtrack.');
        const defaults = recipe.defaults || {}, settings = { ...defaults, ...clone(requested), recipeId: recipe.id,
          style: requested.style || `${project.style || 'Cinematic instrumental underscore'}, support the story: ${project.story.synopsis}`,
          lyrics: requested.lyrics || '', folder: 'AWIW/Director/Music' };
        settings.maxDuration = requested.maxDuration || project.targetSeconds;
        const task = { id: 'soundtrack', entityId: '', role: 'music', label: 'Soundtrack', status: 'pending', promptId: null, attemptStartedAt: stamp(), attemptFinishedAt: null };
        state.tasks.push(task); await music.prepare(environmentId, { settings });
        state.phase = 'generating-soundtrack';
        const prior = previous?.environmentId === environmentId
          && previous.tasks?.find(item => item.id === task.id && item.settingsFingerprint === digest(settings));
        let job;
        const priorJob = prior?.promptId && prior.status !== 'complete' ? await music.getJob(environmentId, prior.promptId) : null;
        if (priorJob && !['failed', 'canceled', 'interrupted'].includes(priorJob.status)) { task.promptId = prior.promptId; task.status = 'running'; task.settings = clone(settings); task.settingsFingerprint = digest(settings); await publish(); job = await wait(music, task); }
        else job = await generate(music, task, settings);
        const fileIndex = job.files.findIndex(file => /\.(wav|mp3|flac|ogg|opus|m4a|aac)$/i.test(file.filename));
        if (fileIndex < 0) throw fail(409, 'The soundtrack job contains no usable audio.');
        const audio = await importSoundtrack(environmentId, task.promptId, fileIndex, project.environmentId);
        task.status = 'complete'; task.finishedAt ||= stamp(); task.attemptFinishedAt = stamp();
        result.music = { ...audio, promptId: task.promptId, generationEnvironmentId: environmentId, settings: clone(settings),
          audioTrack: { source: audio.source, sourceInfo: { revision: audio.revision }, volumeDb: -18, originalVolumeDb: 0,
            trimStart: 0, trimEnd: Math.min(audio.duration, project.targetSeconds), offset: 0, fadeIn: Math.min(1, audio.duration / 4), fadeOut: Math.min(2, audio.duration / 4) } };
      }
      state.status = 'complete'; state.phase = 'complete'; state.finishedAt = stamp(); await publish(result, true);
      return { ...result, production: clone(state) };
    } catch (error) {
      const task = state.tasks.find(item => ['composing', 'submitting', 'running', 'inspecting', 'repairing'].includes(item.status));
      if (signal?.aborted && task?.promptId && ['submitting', 'running'].includes(task.status)) await cancelJob?.(environmentId, task.promptId).catch(() => {});
      if (task) {
        task.status = signal?.aborted ? 'canceled' : 'failed'; task.error = String(error.message); task.errorCode = error.code || '';
        const receipt = task.attempts?.at(-1);
        if (task.attemptStartedAt && !task.attemptFinishedAt) task.attemptFinishedAt = stamp();
        if (receipt && !receipt.finishedAt) receipt.finishedAt = task.attemptFinishedAt || stamp();
        if (receipt && plain(error.inspectionDiagnostics)) {
          receipt.inspectionDiagnostics = clone(error.inspectionDiagnostics); receipt.errorCode = error.code || '';
        }
        if (receipt && plain(error.openingIntentReview)) {
          // Preserve the failed comparison and its exact request/output evidence.
          // This diagnostic is never an inspection or material approval.
          receipt.openingIntentReview = clone(error.openingIntentReview); receipt.errorCode = error.code || '';
        }
        if (receipt && plain(error.openingDepictionRevision)) {
          receipt.openingDepictionRevision = { receipt: clone(error.openingDepictionRevision) }; receipt.errorCode = error.code || '';
        }
        if (!receipt && plain(error.openingDepictionRevision)) task.initialOpeningDepiction = { receipt: clone(error.openingDepictionRevision) };
      }
      state.status = signal?.aborted ? 'canceled' : 'failed'; state.phase = state.status; state.error = String(error.message); state.errorCode = error.code || ''; state.finishedAt = stamp();
      await onUpdate({ state: clone(state) }); throw error;
    }
  }
  return { catalog, start };
}
