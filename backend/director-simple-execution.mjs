import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { simplePlanCurrent, renderSimpleNativeScene } from './director-simple-plan.mjs';
import { videoTakeDuration } from './comfy-video-take-duration.mjs';
import { DIRECTOR_MATERIAL_REFERENCE_ROLE_VERSION } from './director-materials-reference.mjs';
import { h3RelayDeliveryReceipt } from './comfy-h3-relay-workflow.mjs';

const VERSION = 'source-scenes-v1';
const clone = value => structuredClone(value);
const plain = value => value && typeof value === 'object' && !Array.isArray(value);
const fail = (statusCode, message, code = 'director_simple_execution_invalid') => Object.assign(new Error(message), { statusCode, code });
const canonical = value => Array.isArray(value) ? value.map(canonical) : plain(value)
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const digest = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const active = video => ['running', 'stopping'].includes(video.run?.status) || video.exports?.some(item => item.status === 'exporting');
const check = signal => { if (signal?.aborted) throw Object.assign(fail(409, 'Director draft generation canceled.', 'director_simple_canceled'), { name: 'AbortError' }); };
const fileIndex = take => take?.status === 'complete' && take.outputsFinalized !== false
  ? take.files?.findIndex(file => /\.(mp4|webm|mov)$/i.test(file.filename || '') && (!file.mimeType || file.mimeType.startsWith('video/'))) ?? -1 : -1;
const stamp = () => new Date().toISOString();
const planDigest = project => digest({ deliveryVersion: 7, plan: project.plan?.simplePlan, shots: project.plan?.shots,
  recipeId: project.recipeId, videoSettings: project.videoSettings, references: project.references || [] });

function continuationRenderer(recipe, settings, shot, previousShot) {
  if (!previousShot || shot.connection !== 'continue' || settings.generateAudio !== true
    || recipe.id !== 'minimax-h3-ref2va' || recipe.h3Relay?.available !== true || recipe.h3Relay.version !== 1
    || settings.samplingProfileId !== 'lightx2v-ref2va-4step' || settings.steps !== 4 || settings.fps !== 24
    || (settings.output?.format || 'mp4') !== 'mp4' || settings.loras?.some(lora => (lora.strengthClip ?? 1) !== 0)) return null;
  const deliveredFrames = Math.ceil(shot.duration * settings.fps - 1e-6);
  if (Math.round(previousShot.duration * settings.fps) < 18) return null;
  try { h3RelayDeliveryReceipt(deliveredFrames, true); }
  catch (error) { if (error.code === 'invalid_h3_relay_delivery_frames') return null; throw error; }
  return { engine: 'h3-relay', mode: 'continue', deliveredFrames };
}

function sourceReferences(project, shot, { first = false, seenCharacters = new Set(), seenLocations = new Set() } = {}) {
  const characters = (project.story?.characters || []).filter(actor => (shot.characterIds || []).includes(actor.id)
    && (first || !seenCharacters.has(actor.id)));
  const location = (project.story?.locations || []).find(place => place.id === shot.locationId && (first || !seenLocations.has(place.id)));
  const known = new Set([...(project.story?.characters || []), ...(project.story?.locations || [])].flatMap(entity => entity.referenceIds || []));
  const selected = new Set([...characters.flatMap(actor => actor.referenceIds || []), ...(location?.referenceIds || []),
    ...(first ? shot.referenceIds || [] : [])]);
  return (project.references || []).filter(reference => selected.has(reference.id) || first && (reference.role === 'style' || !known.has(reference.id)))
    .map(reference => ({ id: reference.id, sourceId: reference.sourceId, environmentId: project.environmentId, label: reference.label,
      // A narrative link selects a useful source; it does not establish that
      // the source photograph depicts an invented actor or location.
      kind: ['character', 'location', 'style', 'prop'].includes(reference.role) ? reference.role : 'appearance-context' }));
}

function sharedOpeningAppearance(project, shot) {
  const first = project.plan.shots[0], sharedCast = (shot.characterIds || []).filter(id => first.characterIds?.includes(id));
  const sharedPlace = Boolean(shot.locationId && shot.locationId === first.locationId);
  if (shot.id === first.id || !sharedCast.length && !sharedPlace) return null;
  const names = sharedCast.map(id => project.story?.characters?.find(actor => actor.id === id)?.name || id);
  const place = sharedPlace ? project.story?.locations?.find(location => location.id === shot.locationId)?.name || shot.locationId : '';
  return { characterIds: sharedCast, locationId: sharedPlace ? shot.locationId : '',
    description: [names.length ? `the appearance of ${names.join(', ')}` : '', place ? `the persistent design and layout of ${place}` : ''].filter(Boolean).join(' and ') };
}

// This is an explicit draft strategy. It preserves source text and uses the
// ordinary Composer sequence lifecycle; it never creates semantic/pixel passes
// or changes the legacy Director verification requirement.
export function createDirectorSimpleExecution({ videoProjects, sources, images, conditionedImages, videoCatalog, videoPreflight, getEnvironment,
  probeTake, extractFrame, cancelJob, pollMs = 1000 } = {}) {
  if (!videoProjects || typeof videoCatalog !== 'function' || typeof getEnvironment !== 'function' || !sources)
    throw new TypeError('Simple Director execution needs the existing video, source and environment services.');
  if (!Number.isFinite(pollMs) || pollMs < 0) throw new TypeError('Choose a valid draft polling interval.');
  const receipts = new Map(), locks = new Set();

  function priorOwned(project, { required = true } = {}) {
    const receipt = receipts.get(project.id) || project.execution;
    if (!receipt) { if (required) throw fail(409, 'Prepare this Director draft before running it.'); return null; }
    if (receipt.ownerId !== project.id || receipt.environmentId !== project.environmentId
      || typeof receipt.videoProjectId !== 'string' || !receipt.videoProjectId)
      throw fail(403, 'This draft execution does not belong to the Director work.', 'director_simple_owner');
    return clone(receipt);
  }
  function owned(project, options) {
    const receipt = priorOwned(project, options);
    if (receipt && receipt.strategy !== VERSION)
      throw fail(403, 'This draft execution does not belong to the Director work.', 'director_simple_owner');
    return receipt;
  }
  function remember(project, record) { receipts.set(project.id, clone(record)); return clone(record); }
  async function locked(project, operation) {
    if (locks.has(project.id)) throw fail(409, 'Wait for the current draft operation.', 'director_simple_active');
    locks.add(project.id); try { return await operation(); } finally { locks.delete(project.id); }
  }
  async function videoFor(record, { legacy = false } = {}) {
    const video = await videoProjects.get(record.environmentId, record.videoProjectId);
    if (video.id !== record.videoProjectId || video.environmentId !== record.environmentId || !legacy && video.directorVerification?.required)
      throw fail(403, 'Use the owned ordinary video sequence for this draft.', 'director_simple_owner');
    return video;
  }
  function current(project, record) { return simplePlanCurrent(project.plan, project) && record.planFingerprint === planDigest(project); }

  const eventScenes = project => Array.isArray(project.plan?.simplePlan?.scenes) ? project.plan.simplePlan.scenes : null;
  function precedingSceneState(project, video, group) {
    const index = project.plan.shots.findIndex(shot => shot.id === group.shotIds[0]);
    if (index <= 0) return null;
    const scene = video.scenes.find(item => item.id === project.plan.shots[index - 1].id);
    const take = scene?.candidates?.find(item => item.promptId === scene.selectedCandidateId), indexInTake = fileIndex(take);
    if (indexInTake < 0) return null;
    const value = { sceneId: scene.id, promptId: take.promptId, fileIndex: indexInTake,
      environmentId: take.environmentId || video.environmentId, trimStart: scene.trimStart || 0,
      trimEnd: scene.trimEnd ?? videoTakeDuration(take), fps: take.settings?.fps || 24 };
    return { ...value, fingerprint: digest(value) };
  }

  function eventOpeningStale(project, record, video, shot) {
    const groups = eventScenes(project), groupIndex = groups?.findIndex(item => item.shotIds.includes(shot.id)) ?? -1;
    if (groupIndex < 0) return false;
    return groups.slice(0, groupIndex + 1).some(group => {
      const opening = record.sceneOpenings?.[group.id], preceding = precedingSceneState(project, video, group);
      return Boolean(opening?.predecessor && (preceding?.fingerprint !== opening.predecessor.fingerprint
        || video.scenes.find(scene => scene.id === preceding?.sceneId)?.staleContinuation));
    });
  }

  function snapshot(project, record, video) {
    const changed = !current(project, record);
    const shots = (project.plan?.shots || []).map(shot => {
      const scene = video.scenes.find(item => item.id === shot.id);
      const selected = scene?.candidates?.find(take => take.promptId === scene.selectedCandidateId);
      const takes = (scene?.candidates || []).map(take => {
        const index = fileIndex(take), start = Date.parse(take.startedAt), end = Date.parse(take.finishedAt);
        return { ...clone(take), selected: take.promptId === scene.selectedCandidateId,
          selectable: index >= 0, stale: changed, staleReason: changed ? 'plan-changed' : '', settingsAvailable: plain(take.settings),
          url: index >= 0 ? take.files[index].url || '' : '', actualDuration: videoTakeDuration(take),
          elapsedMs: Number.isFinite(start) && Number.isFinite(end) ? Math.max(0, end - start) : null };
      });
      const index = fileIndex(selected), inActiveRun = ['running', 'stopping'].includes(video.run?.status) && video.run?.sceneIds?.includes(shot.id);
      // A sequence remains running while later scenes render. Its already
      // selected result is complete only when it belongs to this exact run;
      // an older selected take cannot count as a completed regeneration.
      const running = inActiveRun && !(index >= 0 && selected.runId === video.run.id);
      const openingChanged = eventOpeningStale(project, record, video, shot);
      const stale = (changed || openingChanged || scene?.staleContinuation === true) && index >= 0;
      const status = stale ? 'stale' : running ? video.run.currentSceneId === shot.id ? 'running' : 'queued'
        : index >= 0 ? 'complete' : selected?.status || 'pending';
      return { id: shot.id, sceneId: shot.id, status, stale, staleReason: changed ? 'plan-changed' : openingChanged ? 'scene-opening-changed' : stale ? 'continuation-changed' : '',
        promptId: selected?.promptId || null, selectedPromptId: selected?.promptId || null, takes,
        files: clone(selected?.files || []), url: index >= 0 ? selected.files[index].url || '' : '',
        settings: clone(selected?.settings || scene?.settings || null), settingsAvailable: plain(selected?.settings || scene?.settings),
        requestedDuration: shot.duration, visibleDuration: shot.duration, actualDuration: videoTakeDuration(selected),
        frames: selected?.settings?.frames ?? scene?.settings?.frames, fps: selected?.settings?.fps ?? scene?.settings?.fps,
        error: selected?.error || null };
    });
    const completed = shots.filter(shot => shot.status === 'complete').length;
    const status = video.exports?.some(item => item.status === 'exporting') ? 'exporting'
      : ['running', 'stopping'].includes(video.run?.status) ? video.run.status
        : ['failed', 'canceled', 'interrupted'].includes(video.run?.status) ? video.run.status
          : completed && completed === shots.length ? 'complete' : completed ? 'partial' : 'ready';
    const openingActive = !record.opening?.sourceId && (['queued', 'running', 'submitting'].includes(record.opening?.status)
      || record.preparationPhase === 'generating-opening');
    const openingShotId = openingActive && eventScenes(project)?.find(group => group.id === record.opening.sceneId)?.shotIds[0];
    const currentIndex = Math.max(0, shots.findIndex(shot => shot.id === (openingShotId || video.run?.currentSceneId)));
    return remember(project, { ...record, status, shots, planChanged: changed, planComparisonAvailable: true, timelinePending: false,
      run: clone(video.run || null), exports: clone(video.exports || []), videoProject: clone(video), videoProjectRevision: video.revision,
      progress: { status, phase: record.preparationPhase || video.run?.phase || status, completed, total: shots.length,
        sceneIndex: currentIndex + 1, sceneId: openingShotId || video.run?.currentSceneId || null, sceneTitle: project.plan?.shots?.[currentIndex]?.title || '',
        promptId: (openingActive ? record.opening.promptId : video.run?.currentPromptId) || null, environmentId: record.executionEnvironmentId,
        runId: video.run?.id || null }, updatedAt: video.updatedAt || stamp() });
  }

  async function compile(project, requested) {
    if (!simplePlanCurrent(project.plan, project)) throw fail(409, 'Create a current source-bound draft plan before generating.', 'director_simple_plan_stale');
    const environmentId = requested || project.environmentId;
    if (!environmentId || !project.environmentId) throw fail(400, 'Choose a ComfyUI environment.');
    // A new simple sequence owns its sources and results in one environment.
    // Cross-installation migration remains the existing explicit asset action.
    if (environmentId !== project.environmentId) throw fail(409, 'Use this draft’s selected execution environment.', 'director_simple_environment');
    await getEnvironment(environmentId);
    const catalog = await videoCatalog(environmentId), recipe = catalog.recipes?.find(item => item.id === project.recipeId);
    if (!recipe?.available) throw fail(409, recipe?.reason || 'Prepare the selected video profile.', 'director_video_setup_required');
    const base = { ...clone(recipe.defaults || {}), ...clone(project.videoSettings || {}), recipeId: recipe.id,
      models: { ...clone(recipe.defaults?.models || {}), ...clone(project.videoSettings?.models || {}) },
      output: { ...clone(recipe.defaults?.output || {}), ...clone(project.videoSettings?.output || {}) } };
    const random = base.random === true;
    delete base.random; delete base.autoRelease;
    for (const field of ['sourceId', 'lastSourceId', 'guideSourceId']) delete base[field];
    const grid = recipe.limits?.frames, fps = base.fps;
    if (!grid || !Number.isFinite(fps) || fps <= 0 || !Number.isSafeInteger(grid.step) || grid.step < 1)
      throw fail(409, 'The selected video profile needs valid frame limits.', 'director_simple_profile');
    const offset = grid.offset || 0, lowest = offset + Math.ceil((grid.min - offset) / grid.step) * grid.step,
      highest = offset + Math.floor((grid.max - offset) / grid.step) * grid.step;
    const reference = recipe.supportsReferenceImages === true;
    if (reference && project.plan.shots.length > 1 && (!recipe.supportsGuideImage || recipe.id !== 'minimax-h3-ref2va'))
      throw fail(409, 'This draft sequence needs a profile with preceding-frame guidance.', 'director_guide_unavailable');
    if (!reference && !recipe.modes?.includes('image')) throw fail(409, 'This draft sequence needs an image-capable video profile.');
    const openingReferences = sourceReferences(project, project.plan.shots[0], { first: true });
    const groups = eventScenes(project), firstShotIds = new Set(groups?.map(group => group.shotIds[0]) || []);
    const seenCharacters = new Set(), seenLocations = new Set();
    const scenes = project.plan.shots.map((shot, index) => {
      if (!Number.isFinite(shot.duration) || shot.duration <= 0 || shot.duration * fps > highest + 1e-6)
        throw fail(400, 'Fit each draft shot within the selected video profile.', 'director_duration_requires_split');
      const frames = Math.max(lowest, offset + Math.ceil((shot.duration * fps - offset) / grid.step) * grid.step);
      const settings = { ...clone(base), mode: reference ? 'reference' : 'image', prompt: shot.prompt, frames };
      const boundary = groups && firstShotIds.has(shot.id);
      const renderer = !boundary && continuationRenderer(recipe, settings, shot, project.plan.shots[index - 1]);
      if (renderer) settings.prompt = renderSimpleNativeScene(shot, project, 18 / settings.fps);
      const appearanceReferences = index ? sourceReferences(project, shot, { seenCharacters, seenLocations }) : [];
      for (const id of shot.characterIds || []) seenCharacters.add(id);
      if (shot.locationId) seenLocations.add(shot.locationId);
      if (reference) {
        settings.referenceSourceIds = [...new Set(appearanceReferences.map(item => item.sourceId))];
        if (appearanceReferences.length) settings.prompt += '\nAppearance references for newly introduced subjects or places: '
          + appearanceReferences.map((item, ordinal) => `<Picture ${ordinal + 1}> supplies ${item.kind} appearance for ${item.label}.`).join(' ')
          + ' The authored scene determines their current action and arrangement; these pictures supply appearance context rather than a moment to replay.';
      }
      else { delete settings.referenceSourceIds; delete settings.refImageSize; }
      return { id: shot.id, name: shot.title || `Shot ${index + 1}`, settings, random,
        trimStart: 0, trimEnd: frames / fps > shot.duration + 1e-6 ? shot.duration : null,
        ...(renderer ? { renderer } : {}),
        continuation: index && !boundary ? { sceneId: project.plan.shots[index - 1].id,
          ...(reference ? { target: shot.connection === 'cut' ? 'reference' : 'guide' } : {}) } : null };
    });
    const laterCount = Math.max(...scenes.slice(1).map(scene => scene.settings.referenceSourceIds?.length
      + (scene.continuation?.target === 'reference' || !scene.settings.referenceSourceIds?.length ? 1 : 0)), 0);
    if (reference && Math.max(1, laterCount) > (recipe.maxReferenceImages || 9))
      throw fail(400, 'New appearance references and the actual preceding frame exceed this video profile’s image capacity.', 'director_reference_limit');
    return { environmentId, recipe, scenes, reference, openingReferences, groups };
  }
  async function preflightCompiled(compiled, signal) {
    if (!videoPreflight) return;
    for (const [index, scene] of compiled.scenes.entries()) {
      // These inputs only compile the supported native graph. No placeholder
      // is uploaded, persisted as a source, or submitted as a generation job.
      const renderer = scene.renderer ? { engine: 'h3-relay', runName: 'awiw_director_preflight',
        deliveredFrames: scene.renderer.deliveredFrames, acceptedVideo: { video: 'awiw_video_inputs/preflight-history.mp4',
          endFrame: Math.round((compiled.scenes[index - 1].trimEnd ?? compiled.scenes[index - 1].settings.frames / scene.settings.fps) * scene.settings.fps) } } : null;
      await videoPreflight(compiled.environmentId, { settings: clone(scene.settings), ...(compiled.reference ? { requireGuideImage: true } : {}) },
        renderer ? { renderer, ...(signal ? { signal } : {}) } : signal ? { signal } : undefined);
      check(signal);
    }
  }
  async function preflight(project, options = {}) {
    check(options.signal); const compiled = await compile(project, options.executionEnvironmentId); check(options.signal);
    await preflightCompiled(compiled, options.signal);
    return { recipeId: compiled.recipe.id, executionEnvironmentId: compiled.environmentId, shotCount: compiled.scenes.length, validated: true };
  }

  async function emit(project, record, video, options) {
    check(options.signal); const result = snapshot(project, record, video);
    await options.onUpdate?.(clone(result)); check(options.signal); return result;
  }
  function openingPrompt(project, first = project.plan.shots[0], group) {
    const cast = new Set(first.characterIds || []);
    const appearances = (project.story?.characters || []).filter(actor => cast.has(actor.id))
      .map(actor => [actor.name, actor.appearance].filter(Boolean).join(': '));
    const place = project.story?.locations?.find(location => location.id === first.locationId);
    const identity = [appearances.length ? 'Visible subjects:\n' + appearances.join('\n') : '',
      place ? 'Location: ' + (group ? place.name : [place.name, place.description].filter(Boolean).join(': ')) : ''].filter(Boolean).join('\n\n');
    const camera = project.plan.simplePlan.authored.find(item => item.id === first.id)?.segments?.[0]?.camera;
    return ['Create one complete cinematic first frame for this authored scene.', project.style || '', identity,
      group?.startState || first.startState || first.description || first.prompt, camera ? 'Opening camera: ' + camera : ''].filter(Boolean).join('\n\n');
  }
  function imageSettings(catalog, project, first, group) {
    const requested = project.materials?.imageSettings || {};
    const recipe = catalog.recipes?.find(item => item.id === requested.recipeId)
      || (!requested.recipeId && catalog.recipes?.find(item => item.available && !item.modelSelection && !item.setupRequired));
    if (!recipe?.available) throw fail(409, recipe?.reason || 'Prepare an Image profile for the first frame.', 'director_image_setup');
    const defaults = recipe.defaults || {}, modelFields = Object.fromEntries(Object.entries(recipe.modelFields || {})
      .filter(([, value]) => value.selected).map(([key, value]) => [key, value.selected]));
    return { recipeId: recipe.id, width: project.videoSettings?.width || defaults.width || 1024,
      height: project.videoSettings?.height || defaults.height || 1024, ...modelFields,
      generation: Object.fromEntries(['steps', 'cfg', 'seed', 'sampler', 'scheduler'].filter(key => defaults[key] !== undefined).map(key => [key, defaults[key]])),
      ...clone(requested),
      prompt: openingPrompt(project, first, group),
      output: { format: 'png', embedWorkflow: true, subfolder: 'AWIW/Director/References' } };
  }
  function openingService(record) {
    const service = record.opening?.conditioning === 'reference' ? conditionedImages : images;
    if (!service?.prepare || !service?.generate || !service?.getJob)
      throw fail(503, 'The recorded opening generation service is unavailable.');
    return service;
  }
  async function prepareOpening(project, record, video, options, { shot = project.plan.shots[0], group, references: suppliedReferences, predecessor } = {}) {
    const environmentId = record.environmentId;
    if (group) {
      record.sceneOpenings ||= {};
      record.opening = record.sceneOpenings[group.id] || null;
    }
    const setOpening = value => {
      record.opening = value;
      if (group) record.sceneOpenings[group.id] = value;
    };
    if (record.opening?.sourceId) {
      await sources.read(environmentId, record.opening.sourceId); return { record, video };
    }
    const selected = shot.sourceId;
    if (selected) {
      await sources.read(environmentId, selected);
      setOpening({ sourceId: selected, origin: 'authored-opening', ...(group ? { sceneId: group.id } : {}),
        ...(predecessor ? { predecessor: clone(predecessor) } : {}), createdAt: stamp() });
      await emit(project, record, video, options); return { record, video };
    }
    if (record.opening?.status === 'submitting' && !record.opening.promptId)
      throw fail(409, 'The first-frame submission was not acknowledged. Check Tasks before starting another generation.', 'director_material_submission_unknown');
    if (!record.opening?.promptId) {
      const references = suppliedReferences || sourceReferences(project, shot, { first: true });
      let settings, request, preparation, service;
      if (references.length) {
        if (!conditionedImages?.catalog || !conditionedImages?.resultSource)
          throw fail(503, 'Reference-conditioned opening generation is unavailable.', 'director_simple_reference_opening_unavailable');
        const capability = await conditionedImages.catalog(environmentId); check(options.signal);
        if (!capability.available || !capability.supportsReferences)
          throw fail(409, capability.reason || 'Prepare Reference edit to compose this film’s first frame from its materials.', 'director_simple_reference_opening_unavailable');
        const sourceLimit = capability.authoredOpeningReferences?.maxSourceReferences || capability.maxSourceReferences || capability.maxReferenceImages;
        if (references.length > sourceLimit) throw fail(409, 'The opening profile cannot condition every relevant source reference.', 'director_simple_reference_opening_capacity');
        settings = { recipeId: capability.profileId || 'reference-edit', width: project.videoSettings?.width || 1024,
          height: project.videoSettings?.height || 1024, prompt: openingPrompt(project, shot, group),
          generation: { ...clone(capability.defaults || {}), steps: capability.steps || capability.defaults?.steps || 20,
            seed: project.materials?.imageSettings?.generation?.seed ?? 0 },
          output: { format: 'png', embedWorkflow: true, subfolder: 'AWIW/Director/References' } };
        const taskFingerprint = digest({ shotId: shot.id, settings, references });
        const task = { id: 'opening_' + shot.id, kind: 'opening', label: 'Authored scene first frame', fingerprint: taskFingerprint,
          firstPromptAuthority: { source: 'authored-scene-opening', taskFingerprint,
            nativePromptContract: { referenceRoleVersion: DIRECTOR_MATERIAL_REFERENCE_ROLE_VERSION } } };
        request = { task, settings, references }; service = conditionedImages;
        preparation = await service.prepare(environmentId, request);
      } else {
        if (!images?.catalog) throw fail(503, 'Image generation is unavailable for this draft’s opening.');
        settings = imageSettings(await images.catalog(environmentId), project, shot, group); request = { settings }; service = images;
        preparation = await service.prepare(environmentId, request);
      }
      check(options.signal);
      setOpening({ origin: references.length ? 'reference-conditioned-opening' : 'generated-opening',
        conditioning: references.length ? 'reference' : 'text', status: 'submitting', settings: clone(settings),
        inputReferences: clone(references), ...(references.length ? { preparation: clone(preparation) } : {}), request: clone(request),
        ...(group ? { sceneId: group.id } : {}), ...(predecessor ? { predecessor: clone(predecessor) } : {}), createdAt: stamp() });
      record.preparationPhase = 'generating-opening'; await emit(project, record, video, options);
      const submitted = await service.generate(environmentId, references.length ? request : { ...request, name: `${project.name || 'Director draft'} · First frame` });
      const promptId = submitted.job?.promptId || submitted.prompt_id || submitted.promptId;
      if (!promptId) throw fail(502, 'The image engine did not acknowledge the first frame.', 'director_material_submission_unknown');
      record.opening.promptId = promptId; record.opening.status = 'running';
      // Native acknowledgment establishes ownership even if cancellation was
      // requested while submitting. Keep its exact ID before an abort-aware
      // update can throw, so the cancellation path can stop that owned job.
      remember(project, record);
      await emit(project, record, video, options);
    }
    for (;;) {
      check(options.signal);
      const service = openingService(record), job = await service.getJob(environmentId, record.opening.promptId);
      record.opening.status = job.status; record.opening.progress = clone(job.progress || null);
      record.opening.stage = clone(job.stage || null);
      if (job.startedAt) record.opening.startedAt = job.startedAt;
      await emit(project, record, video, options);
      if (job.status === 'complete' && job.outputsFinalized !== false) {
        let source;
        if (record.opening.conditioning === 'reference') {
          const result = await service.resultSource(environmentId, job); check(options.signal);
          source = await sources.source(environmentId, result);
        } else {
          const index = job.files?.findIndex(file => /\.(png|jpe?g|webp|avif)$/i.test(file.filename || '') || file.mimeType?.startsWith('image/')) ?? -1;
          if (index < 0) throw fail(409, 'The first-frame job completed without an image.', 'director_material_failed');
          source = await sources.source(environmentId, { promptId: job.promptId || record.opening.promptId, fileIndex: index });
        }
        setOpening({ ...record.opening, sourceId: source.id, url: source.url, status: 'complete', finishedAt: job.finishedAt || stamp() });
        delete record.preparationPhase; await emit(project, record, video, options); return { record, video };
      }
      if (['failed', 'canceled', 'interrupted', 'submission-unknown', 'unknown'].includes(job.status))
        throw fail(409, job.error || 'The first-frame image did not complete.', 'director_material_failed');
      await delay(pollMs, undefined, { signal: options.signal });
    }
  }

  async function ensureInternal(project, options = {}) {
    check(options.signal); const compiled = await compile(project, options.executionEnvironmentId); check(options.signal);
    await preflightCompiled(compiled, options.signal);
    const sourceIds = [...new Set([...compiled.openingReferences.map(item => item.sourceId),
      ...compiled.scenes.flatMap(scene => scene.settings.referenceSourceIds || [])])];
    for (const id of sourceIds) { await sources.read(compiled.environmentId, id); check(options.signal); }
    let record = priorOwned(project, { required: false }), video, preceding;
    if (record) {
      const legacy = record.strategy !== VERSION;
      video = await videoFor(record, { legacy });
      if (active(video)) {
        if (legacy || !current(project, record)) throw fail(409, 'Finish or stop the previous owned production before preparing this draft.', 'director_simple_active');
        return emit(project, record, video, options);
      }
      if (!legacy && current(project, record) && compiled.groups) {
        const pendingOpening = Object.values(record.sceneOpenings || {}).find(opening => opening
          && ['submitting', 'queued', 'running'].includes(opening.status));
        if (pendingOpening) { record.opening = pendingOpening; return emit(project, record, video, options); }
      }
      if (legacy || !current(project, record)) {
        const previousOpenings = [record.opening, ...Object.values(record.sceneOpenings || {})].filter(Boolean);
        for (const opening of previousOpenings) {
          if (opening.status === 'submitting' && !opening.promptId)
            throw fail(409, 'Check the unacknowledged first-frame submission before starting a new draft.', 'director_material_submission_unknown');
          if (opening.promptId && ['queued', 'running'].includes(opening.status)) {
            const service = openingService({ opening });
            const job = await service.getJob(record.environmentId, opening.promptId);
            if (['queued', 'running'].includes(job.status)) throw fail(409, 'Finish or stop the preceding first-frame job before starting a new draft.', 'director_simple_active');
          }
        }
        preceding = [...clone(record.previousExecutions || []), {
          strategy: record.strategy || 'legacy', ownerId: record.ownerId, environmentId: record.environmentId,
          videoProjectId: record.videoProjectId, planFingerprint: record.planFingerprint || null,
          createdAt: record.createdAt || null, exports: clone(video.exports || []) }];
        record = null; video = null;
      }
    }
    if (!record) {
      // Persist an owned empty sequence before submitting the opening job.
      // Reference cuts become valid only after that real image is imported;
      // the skeleton must not invent an input merely to satisfy continuation.
      const skeleton = compiled.scenes.map(({ renderer, ...scene }) => ({ ...scene, continuation: null }));
      video = await videoProjects.create(compiled.environmentId, { name: project.name || project.plan.title || 'Director draft',
        autoReleaseMemory: project.videoSettings?.autoRelease !== false, scenes: skeleton });
      record = { strategy: VERSION, ownerId: project.id, environmentId: project.environmentId, executionEnvironmentId: compiled.environmentId,
        videoProjectId: video.id, planFingerprint: planDigest(project), createdAt: stamp(), opening: null,
        ...(preceding ? { previousExecutions: preceding } : {}) };
      await emit(project, record, video, options);
    }
    ({ record, video } = await prepareOpening(project, record, video, options,
      compiled.groups ? { group: compiled.groups[0] } : {})); check(options.signal);
    const firstOpening = compiled.groups ? record.sceneOpenings[compiled.groups[0].id] : record.opening;
    const firstIds = compiled.reference ? [firstOpening.sourceId] : [];
    record.appearanceReferences = Object.fromEntries(compiled.scenes.map(scene => [scene.id,
      clone(scene.settings.referenceSourceIds || [])]));
    record.inputPolicy = compiled.groups ? 'event-scene-openings-and-within-scene-endpoint-v7' : 'authored-opening-appearance-and-displayed-endpoint-v7';
    record.continuationPolicy = Object.fromEntries(compiled.scenes.map(scene => [scene.id,
      scene.renderer ? { mode: 'accepted-video-endpoint', sourceSceneId: scene.continuation.sceneId,
        historyFrames: 18, deliveredFrames: scene.renderer.deliveredFrames }
        : scene.continuation ? { mode: scene.continuation.target === 'reference' ? 'displayed-frame-reference' : 'displayed-frame-guide',
          sourceSceneId: scene.continuation.sceneId } : { mode: 'authored-opening' }]));
    record.openingAppearance = {};
    const scenes = compiled.scenes.map((scene, index) => {
      const group = compiled.groups?.find(item => item.shotIds[0] === scene.id);
      const groupOpening = group && record.sceneOpenings?.[group.id];
      const settings = { ...scene.settings, ...(compiled.reference ? { referenceSourceIds: clone(index ? scene.settings.referenceSourceIds : firstIds),
        ...(index ? {} : { guideSourceId: firstOpening.sourceId }) } : index ? {} : { sourceId: firstOpening.sourceId }) };
      if (group) {
        if (compiled.reference) {
          settings.referenceSourceIds = groupOpening?.sourceId ? [groupOpening.sourceId] : [];
          if (groupOpening?.sourceId) settings.guideSourceId = groupOpening.sourceId;
        } else if (groupOpening?.sourceId) settings.sourceId = groupOpening.sourceId;
      }
      // Native AV history already carries the reached appearance and action.
      // An additional full opening photograph also conditions the DiT and can
      // pull it back to the opening arrangement despite an appearance-only
      // prompt. With no newly introduced references, the ordinary sequence
      // runner supplies the actual endpoint as Ref2VA's required picture.
      const shared = !compiled.groups && index && compiled.reference && !scene.renderer ? sharedOpeningAppearance(project, project.plan.shots[index]) : null;
      if (shared) {
        const ids = settings.referenceSourceIds, present = ids.includes(record.opening.sourceId);
        const boundarySlots = scene.continuation?.target === 'reference' ? 1 : 0;
        // Appearance memory is optional. Explicit newly introduced identities
        // and the real endpoint retain their slots at the native capacity.
        if (present || ids.length + 1 + boundarySlots <= (compiled.recipe.maxReferenceImages || 9)) {
          if (!present) ids.push(record.opening.sourceId);
          const ordinal = ids.indexOf(record.opening.sourceId) + 1;
          settings.prompt += `\nAppearance memory <Picture ${ordinal}> supplies only ${shared.description}. `
            + 'The actual preceding displayed frame supplies current pose, action progress, lighting and time. '
            + 'The authored scene determines this shot’s composition and unfolding action.';
          record.openingAppearance[scene.id] = { sourceId: record.opening.sourceId, ...clone(shared), role: 'appearance-memory' };
        } else record.openingAppearance[scene.id] = { ...clone(shared), role: 'omitted-at-native-capacity' };
      }
      return { ...scene, selectedCandidateId: video.scenes.find(item => item.id === scene.id)?.selectedCandidateId || null, settings };
    });
    video = await videoProjects.save(compiled.environmentId, video.id, { revision: video.revision, scenes });
    return emit(project, record, video, options);
  }
  async function read(project) {
    const record = owned(project); return snapshot(project, record, await videoFor(record));
  }
  async function synchronizeTimeline(project, record, video) {
    const timeline = project.plan.shots.flatMap(shot => {
      const scene = video.scenes.find(item => item.id === shot.id), candidate = scene?.candidates?.find(item => item.promptId === scene.selectedCandidateId);
      const index = fileIndex(candidate);
      if (index < 0) return [];
      return [{ id: 'director-' + digest([project.id, shot.id]).slice(0, 24), name: scene.name,
        source: { kind: 'job', promptId: candidate.promptId, fileIndex: index,
          ...(candidate.environmentId && candidate.environmentId !== record.environmentId ? { environmentId: candidate.environmentId } : {}) },
        trimStart: scene.trimStart || 0, trimEnd: scene.trimEnd ?? null }];
    });
    return videoProjects.save(record.environmentId, video.id, { revision: video.revision, timeline });
  }

  async function prepareEventOpening(project, record, video, group, options) {
    const first = project.plan.shots.find(shot => shot.id === group.shotIds[0]);
    const predecessor = precedingSceneState(project, video, group);
    const previous = record.sceneOpenings?.[group.id];
    if (previous?.predecessor && previous.predecessor.fingerprint !== predecessor?.fingerprint) {
      if (previous.promptId && ['queued', 'running', 'submitting'].includes(previous.status))
        throw fail(409, 'Finish or stop the preceding scene-opening job before preparing its replacement.', 'director_simple_active');
      record.previousSceneOpenings ||= {};
      (record.previousSceneOpenings[group.id] ||= []).push(clone(previous));
      record.sceneOpenings[group.id] = null;
    }
    const references = sourceReferences(project, first, { first: true });
    let dependency = predecessor && clone(predecessor);
    // An actual preceding result is optional appearance/progress context for
    // composing a NEW frame. It is never the new scene's native start guide.
    if (!record.sceneOpenings?.[group.id]?.sourceId && !record.sceneOpenings?.[group.id]?.promptId
      && predecessor && typeof probeTake === 'function' && typeof extractFrame === 'function' && conditionedImages?.catalog) {
      const capability = await conditionedImages.catalog(record.environmentId); check(options.signal);
      const limit = capability.authoredOpeningReferences?.maxSourceReferences || capability.maxSourceReferences || capability.maxReferenceImages || 0;
      if (capability.available && capability.supportsReferences && references.length < limit) {
        const source = { kind: 'job', promptId: predecessor.promptId, fileIndex: predecessor.fileIndex };
        const info = await probeTake(predecessor.environmentId, source); check(options.signal);
        if (!/^[a-f0-9]{64}$/i.test(info?.revision || '') || !Number.isFinite(info.fps) || info.fps <= 0)
          throw fail(409, 'The recorded preceding scene file could not be identified.', 'director_endpoint_unavailable');
        const time = Math.max(predecessor.trimStart, (Math.floor(predecessor.trimEnd * info.fps + 1e-6) - 1) / info.fps);
        const frame = await extractFrame(predecessor.environmentId, { promptId: predecessor.promptId, fileIndex: predecessor.fileIndex,
          sourceRevision: info.revision, time, signal: options.signal }); check(options.signal);
        if (typeof frame?.dataUrl !== 'string' || !Number.isFinite(frame.time) || Math.abs(frame.time - time) > 1e-6)
          throw fail(409, 'The frame reader did not confirm the preceding displayed endpoint.', 'director_endpoint_frame_mismatch');
        const image = await sources.source(record.environmentId, { dataUrl: frame.dataUrl, name: `${group.title || group.id} incoming appearance.png` });
        check(options.signal);
        references.push({ id: 'incoming_' + group.id, sourceId: image.id, environmentId: record.environmentId,
          label: 'Actual preceding displayed result', kind: 'appearance-context' });
        dependency = { ...dependency, sourceRevision: info.revision, time, sourceId: image.id };
      }
    }
    ({ record, video } = await prepareOpening(project, record, video, options, { shot: first, group, references, predecessor: dependency }));
    video = await videoFor(record); check(options.signal);
    if (dependency && precedingSceneState(project, video, group)?.fingerprint !== dependency.fingerprint)
      throw fail(409, 'The preceding selected take changed while the next scene opening was being prepared.', 'director_scene_opening_stale');
    const opening = record.sceneOpenings[group.id];
    const scenes = video.scenes.map(scene => scene.id !== first.id ? scene : { ...scene,
      settings: { ...scene.settings, prompt: first.prompt, ...(scene.settings.mode === 'reference'
        ? { referenceSourceIds: [opening.sourceId], guideSourceId: opening.sourceId } : { sourceId: opening.sourceId }) },
      continuation: null });
    video = await videoProjects.save(record.environmentId, video.id, { revision: video.revision, scenes });
    return { record: await emit(project, record, video, options), video };
  }

  async function runSelected(project, record, video, sceneIds, options) {
    check(options.signal);
    video = await videoProjects.generate(record.environmentId, video.id, { revision: video.revision, sceneIds, executionEnvironmentId: record.executionEnvironmentId });
    try {
      record = await emit(project, record, video, options);
      while (['running', 'stopping'].includes(video.run?.status)) {
        check(options.signal); await delay(pollMs, undefined, { signal: options.signal });
        video = await videoFor(record); record = await emit(project, record, video, options);
      }
    } catch (error) {
      if (options.signal?.aborted) {
        await videoProjects.stop(record.environmentId, video.id);
        record = snapshot(project, record, await videoFor(record));
        await options.onUpdate?.(clone(record));
      }
      throw error;
    }
    return { record, video };
  }

  async function generateInternal(project, options = {}) {
    let record = await prepareInternal(project, options), video = record.videoProject;
    if (record.planChanged) throw fail(409, 'Use the current source-bound draft before generating.');
    if (active(video)) throw fail(409, 'Wait for the current draft run or stop it.', 'director_simple_active');
    const requested = options.shotIds;
    if (requested !== undefined && (!Array.isArray(requested) || !requested.length || new Set(requested).size !== requested.length
      || requested.some(id => !project.plan.shots.some(shot => shot.id === id)))) throw fail(400, 'Choose current draft shots.');
    const chosen = new Set(requested || record.shots.filter(shot => shot.status !== 'complete').map(shot => shot.id));
    for (let index = project.plan.shots.length - 1; index > 0; index--)
      if (chosen.has(project.plan.shots[index].id) && record.shots[index - 1]?.status !== 'complete') chosen.add(project.plan.shots[index - 1].id);
    const sceneIds = project.plan.shots.filter(shot => chosen.has(shot.id)).map(shot => shot.id);
    if (!sceneIds.length) return record;
    const groups = eventScenes(project);
    if (groups) {
      try {
        for (const group of groups) {
          const selected = group.shotIds.filter(id => chosen.has(id));
          if (!selected.length) continue;
          ({ record, video } = await prepareEventOpening(project, record, video, group, options));
          ({ record, video } = await runSelected(project, record, video, selected, options));
          if (video.run?.status !== 'complete') return emit(project, record, video, options);
        }
      } catch (error) {
        if (options.signal?.aborted) await stop(project);
        throw error;
      }
    } else {
      ({ record, video } = await runSelected(project, record, video, sceneIds, options));
    }
    if (video.run?.status === 'complete') video = await synchronizeTimeline(project, record, video);
    return emit(project, record, video, options);
  }
  async function stop(project) {
    const record = owned(project);
    if (record.opening?.promptId && ['queued', 'running'].includes(record.opening.status) && cancelJob) {
      await cancelJob(record.environmentId, record.opening.promptId);
      record.opening.status = 'canceled'; delete record.preparationPhase;
      for (const opening of Object.values(record.sceneOpenings || {})) if (opening?.promptId === record.opening.promptId) opening.status = 'canceled';
    }
    const video = await videoProjects.stop(record.environmentId, record.videoProjectId);
    return snapshot(project, record, video);
  }
  async function exportFilm(project, options = {}) {
    let record = owned(project), video = await videoFor(record);
    const state = snapshot(project, record, video);
    if (state.planChanged || state.status !== 'complete') throw fail(409, 'Generate all current draft shots before assembling the film.', 'director_export_incomplete');
    video = await synchronizeTimeline(project, record, video);
    const desiredAudio = project.music?.audioTrack || null;
    const audioFields = value => value ? Object.fromEntries(['source', 'sourceInfo', 'trimStart', 'trimEnd', 'offset', 'volumeDb', 'fadeIn', 'fadeOut', 'originalVolumeDb']
      .map(key => [key, key === 'sourceInfo' ? value.sourceInfo?.revision : value[key]])) : null;
    if (JSON.stringify(audioFields(desiredAudio)) !== JSON.stringify(audioFields(video.audioTrack)))
      video = await videoProjects.save(record.environmentId, video.id, { revision: video.revision, audioTrack: clone(desiredAudio) });
    const format = options.format || 'mp4';
    if (!['mp4', 'webm', 'avi'].includes(format)) throw fail(400, 'Choose MP4, WebM or AVI for the saved film.');
    video = await videoProjects.exportProject(record.environmentId, video.id, { revision: video.revision, target: 'sequence', format,
      saveFilm: true, ...(options.saveFolder ? { saveFolder: options.saveFolder } : {}),
      ...Object.fromEntries(['width', 'height', 'fps', 'upscale', 'executionEnvironmentId'].filter(key => options[key] !== undefined).map(key => [key, clone(options[key])])) });
    return snapshot(project, record, video);
  }
  async function filmAction(project, options, action) {
    const record = owned(project), video = await videoFor(record);
    if (!video.exports?.some(item => item.id === options.exportId)) throw fail(404, 'Choose a saved film from this draft.');
    const result = await videoProjects[action](record.environmentId, video.id, options.exportId,
      { revision: video.revision, ...(options.saveFolder ? { saveFolder: options.saveFolder } : {}) });
    return snapshot(project, record, result);
  }
  async function selectTake(project, options = {}) {
    const record = owned(project), video = await videoFor(record);
    if (!current(project, record) || active(video)) throw fail(409, 'Finish the current draft run before choosing a take.');
    const scene = video.scenes.find(item => item.id === options.shotId), candidate = scene?.candidates.find(item => item.promptId === options.promptId);
    if (fileIndex(candidate) < 0) throw fail(400, 'Choose a completed take belonging to this draft shot.');
    const scenes = video.scenes.map(item => ({ ...item, selectedCandidateId: item.id === scene.id ? candidate.promptId : item.selectedCandidateId }));
    return snapshot(project, record, await videoProjects.save(record.environmentId, video.id, { revision: video.revision, scenes }));
  }
  async function prepareInternal(project, options = {}) {
    try { return await ensureInternal(project, options); }
    catch (error) {
      if (options.signal?.aborted && priorOwned(project, { required: false })?.strategy === VERSION) {
        const stopped = await stop(project);
        await options.onUpdate?.(clone(stopped));
      }
      throw error;
    }
  }
  return { preflight,
    ensure: (project, options) => locked(project, () => prepareInternal(project, options)),
    generate: (project, options) => locked(project, () => generateInternal(project, options)),
    read, snapshot: read, stop, export: (project, options) => locked(project, () => exportFilm(project, options)),
    selectTake: (project, options) => locked(project, () => selectTake(project, options)),
    saveFilm: (project, options) => locked(project, () => filmAction(project, options, 'saveExport')),
    deleteFilm: (project, options) => locked(project, () => filmAction(project, options, 'deleteExport')),
    restoreFilm: (project, options) => locked(project, () => filmAction(project, options, 'restoreExport')) };
}
