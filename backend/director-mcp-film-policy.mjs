import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';
import { directorRequestTrace, directorRequirementVerification } from './director-mcp-requirements.mjs';
import { directorShotMaterials, directorReferenceCriteriaFingerprint } from './director-mcp-materials.mjs';
import { sanitizeMcpActor } from '../mcp/actor.mjs';
import { normalizeVideoColorTransform } from './comfy-video-color-transform.mjs';

export const DIRECTOR_FILM_REVIEW_PROFILE = 'external-film-review-v5';
const copy = value => structuredClone(value);
export const directorFilmEdit = project => copy(project.authoring?.film || { schemaVersion: 1, editVersion: 0, placements: [], currentRenderOperationId: null, currentDeliveryId: null, nextActions: [] });
const referenceBasis = (project, shots) => shots.flatMap(shot => {
  try { return [...(shot.referenceIds || []), ...directorShotMaterials(project, shot).flatMap(item => item.referenceIds)]; }
  catch (error) {
    // A stale plan is still readable. Its invalid bindings must change the
    // fingerprint rather than disappear as an empty, apparently valid subject.
    if (error.code !== 'director_material_binding_invalid') throw error;
    return [{ invalidBinding: true, shotId: shot.id, code: error.code,
      materialIds: copy(shot.materialIds || []), materialStates: copy(shot.materialStates || []) }];
  }
}).filter((value, index, values) => typeof value !== 'string' || values.indexOf(value) === index)
  .sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right))).map(referenceId => {
    if (typeof referenceId !== 'string') return referenceId;
    const reference = project.references?.find(item => item.id === referenceId);
    const receipt = project.authoring?.referenceReceipts?.find(item => item.referenceId === referenceId && item.sourceId === reference?.sourceId && item.environmentId === project.environmentId);
    return { referenceId, reference: reference ? copy(reference) : null, receipt: receipt ? copy(receipt) : null,
      criteriaFingerprint: directorReferenceCriteriaFingerprint(project, referenceId) };
  });
export const directorFilmCriteria = project => {
  const references = referenceBasis(project, project.plan?.shots || []);
  return { story: project.story, plan: project.plan, requirements: project.authoring.requirements || [], requestTraceFingerprint: directorRequestTrace(project).fingerprint,
    ...(references.length ? { referenceBasis: references } : {}),
    ...(project.authoring.soundPlan ? { soundPlan: project.authoring.soundPlan } : {}) };
};
export function directorFilmShotCriteria(project, shot) {
  let story = copy(project.story || {});
  // Subject collections contain unrelated/future states. Pin only subjects and
  // reference bytes actually applicable to this scene, alongside the narrative.
  for (const key of ['materials', 'characters', 'locations', 'fingerprint', 'createdAt', 'updatedAt', 'inputFingerprint']) delete story[key];
  if (project.authoring?.production?.contractVersion === 2) {
    const beat = project.story?.beats?.find(item => item.id === shot.beatId);
    // Match the v2 production owner's scene scope without importing it back
    // through this policy module. A future beat rewrite is not a rejudgment of
    // this exact scene; the common bible/objective and its own beat still bind.
    story = { bible: project.story?.bible ?? null, objective: project.story?.continuity?.objective ?? null,
      group: copy(project.story?.continuity?.groups?.find(item => item.id === beat?.groupId) ?? null), beat: copy(beat ?? null),
      precedingShotIds: (project.plan?.shots || []).slice(0, project.plan.shots.findIndex(item => item.id === shot.id)).map(item => item.id) };
  }
  const soundPlan = project.authoring.soundPlan;
  const nativeDecision = soundPlan?.shots?.find(item => item.shotId === shot.id)?.native || null;
  const nativeSound = project.authoring?.production?.contractVersion === 2 ? { decision: nativeDecision,
    elements: copy((soundPlan?.elements || []).filter(item => item.binding?.kind === 'native'
      && (item.scope === 'whole-work' || item.shotIds?.includes(shot.id)))) } : nativeDecision;
  return { story, shot, subjects: directorShotMaterials(project, shot), referenceBasis: referenceBasis(project, [shot]),
    requirements: project.authoring.requirements || [], requestTraceFingerprint: directorRequestTrace(project).fingerprint,
    ...(soundPlan ? { nativeSound } : {}) };
}
export const directorFilmRenderFingerprint = project => {
  const edit = directorFilmEdit(project);
  return digest({ criteria: directorFilmCriteria(project), placements: edit.placements,
    ...(edit.audioMix !== undefined ? { audioMix: edit.audioMix } : {}) });
};
export const directorFilmActorKey = actor => {
  const native = actor?.kind === 'native-subscription' ? sanitizeMcpActor(actor) : null;
  return digest(native ? { kind: native.kind, provider: native.provider, workId: native.workId, chatId: native.chatId, evidenceProfile: native.evidenceProfile }
    : actor ? { kind: actor.kind, provider: actor.provider, clientId: actor.clientId || null, grantId: actor.grantId || null } : { kind: 'local-owner-unverified' });
};
export const directorFilmRangeCovers = (outer, inner) => Number.isFinite(outer?.start) && Number.isFinite(outer?.end)
  && outer.start <= inner.start + 1e-6 && outer.end >= inner.end - 1e-6;
export const directorFilmSoundRequired = shots => shots.some(shot => (shot.dialogue || []).length > 0
  || Object.values(shot.sound || {}).some(value => typeof value === 'string' && value.trim()));

export function directorFilmReviewProfile({ project, target, shot, range, measurement, executionHistory, render }) {
  const creative = new Set(['intended-action', 'identity-and-cast', 'edit-continuity', 'story-and-edit', 'ending',
    'audio-intent', 'dialogue-and-acting', 'audiovisual-synchrony', 'audio-continuity', 'audio-overall']);
  const row = (id, modality) => ({ id, required: true, blocker: true, modality, range: copy(range),
    checkKind: creative.has(id) ? 'creative' : 'technical', userAcceptanceEligible: false,
    ...(['pixels', 'temporal'].includes(modality) ? { evidencePlan: { purpose: id === 'identity-and-cast' ? 'identity'
      : id === 'edit-continuity' ? 'connection' : 'event',
    range: copy(range), coverage: modality === 'temporal' ? 'all-decoded-frames-in-judged-range' : 'declared-visible-frame-detail',
    ...(id === 'identity-and-cast' ? { comparison: 'Compare exact shared reference, current native-size detail and applicable preceding detail together. Review chronological scene material separately for transient changes.',
      detail: 'Use purpose:identity frames with exact frameTimes when geometry/material is too small or ambiguous; a 320px tile cannot substitute for missing detail.' }
      : { detail: 'Inspect chronological material in this exact range. Request purpose:detail frames or a smaller purpose:event interval when an action/brief defect is unclear.' }),
    sampledEvidenceEstablishesWholeInterval: false, issuedIsPerception: false } } : {}) });
  const shots = shot ? [shot] : (project.plan?.shots || []).filter(value => directorFilmEdit(project).placements.some(item => item.shotId === value.id));
  const nativeSoundRequired = project.authoring.soundPlan?.original?.muted === false
    && shots.some(shot => project.authoring.soundPlan.shots.some(item => item.shotId === shot.id && item.native.enabled));
  const soundingShots = directorFilmSoundRequired(shots) || nativeSoundRequired;
  let items;
  if (['candidate', 'placement'].includes(target.kind)) {
    items = [row('visual-integrity', 'pixels'), row('intended-action', 'temporal')];
    if (directorShotMaterials(project, shot).length) items.push(row('identity-and-cast', 'pixels'));
    if (shot?.id === project.plan?.shots?.at(-1)?.id) items.push(row('ending', 'temporal'));
    if (measurement.hasAudio || soundingShots) items.push(row('audio-intent', 'audio'));
    if (shot?.dialogue?.length) items.push(row('dialogue-and-acting', 'audio'));
    if (shot?.dialogue?.length && shot.characterIds?.length) items.push(row('audiovisual-synchrony', 'audiovisual'));
  } else if (target.kind === 'boundary' || target.kind === 'scene-connection') {
    items = [row('edit-continuity', 'temporal')];
    if (measurement.hasAudio || soundingShots) items.push(row('audio-continuity', 'audio'));
  } else {
    // Scene action, identity and the ending belong to their exact used ranges.
    // Assembly checks must not demand the same entire movie be watched again.
    items = [];
    let colorFrame = 0;
    const colorFps = render?.compiled?.outputOptions?.fps || measurement.fps;
    for (const clip of render?.snapshot?.clips || directorFilmEdit(project).placements) {
      const frames = Math.max(1, Math.round((clip.sourceOut - clip.sourceIn) * colorFps));
      const start = colorFrame / colorFps, end = Math.min(range.end, (colorFrame + frames) / colorFps);
      colorFrame += frames;
      const colorTransform = normalizeVideoColorTransform(clip.colorTransform);
      if (!colorTransform || !Number.isFinite(start) || !(end > start)) continue;
      const placedRange = { start, end }, placementId = clip.placementId || clip.id;
      const check = row('color-transform:' + placementId, 'pixels');
      items.push({ ...check, checkKind: 'creative', range: placedRange, placementId, colorTransform,
        evidencePlan: { ...check.evidencePlan, purpose: 'detail', range: placedRange,
          detail: 'Inspect native detail from the beginning, middle and end of this transformed output interval and compare its adjacent actual cut. Original candidate pixels and a numeric transform are not a rendered color judgment.' } });
    }
    if (measurement.hasAudio || soundingShots) items.push(row('audio-overall', 'audio'));
    const trace = directorRequestTrace(project);
    items.push({ ...row('request-interpretation', 'request-mapping'), serverCheck: { result: trace.complete
      && (project.authoring.planRequestTrace?.fingerprint === trace.fingerprint || !trace.sources.some(item => item.text.trim()) && !(project.authoring.requirements || []).length) ? 'pass' : 'unknown' } });
    for (const requirement of project.authoring.requirements || []) if (requirement.kind === 'required') {
      const modalities = requirement.evidence?.modalities || [], verification = directorRequirementVerification(requirement);
      items.push({ ...row('requirement:' + requirement.id, modalities.length === 1 ? modalities[0] : modalities.length ? 'multiple' : 'unclassified'),
        modalities: copy(modalities), requirementId: requirement.id, requirementText: requirement.text,
        checkKind: verification.userAcceptanceEligible ? 'creative' : 'technical',
        userAcceptanceEligible: false,
        verification: copy(verification),
        ...(modalities.includes('execution-history') ? { serverCheck: executionHistory?.requirements?.find(item => item.requirementId === requirement.id) || { result: 'unknown' } } : {}) });
    }
  }
  const audioMix = directorFilmEdit(project).audioMix;
  if (['render', 'boundary', 'scene-connection'].includes(target.kind) && audioMix) {
    if ((audioMix.cues.length || !audioMix.original.muted && measurement.hasAudio)
      && !items.some(item => item.modality === 'audio')) items.push(row(target.kind !== 'render' ? 'audio-continuity' : 'audio-overall', 'audio'));
    if (audioMix.cues.some(cue => cue.role === 'dialogue')) {
      if (target.kind === 'render') items.push(row('dialogue-and-acting', 'audio'), row('audiovisual-synchrony', 'audiovisual'));
    }
  }
  if (target.kind === 'render' && (soundingShots || audioMix?.cues.length)) {
    items.push({ ...row('required-audio-stream', 'execution-history'), serverCheck: {
      result: measurement.hasAudio === true ? 'pass' : measurement.hasAudio === false ? 'fail' : 'unknown',
      reason: 'A planned sounding result needs an actual audio stream. Stream presence proves neither audible content nor creative quality.' } });
  }
  // Observation capability is separate from completion and user taste. Missing
  // listening is retained as unverified work; no user acceptance turns it pass.
  items = items.flatMap(item => {
    const modalities = item.modalities || [item.modality];
    const automatic = modalities.filter(modality => ['pixels', 'temporal', 'execution-history', 'request-mapping'].includes(modality));
    const observation = modalities.filter(modality => ['audio', 'audiovisual'].includes(modality));
    if (!observation.length) return [{ ...item, reviewer: 'automatic' }];
    const observedItem = { ...item, modality: observation.length === 1 ? observation[0] : 'multiple', modalities: observation,
      reviewer: 'observer', blocker: false, judgmentScope: 'supported-audio-observation-not-user-acceptance',
      responsibility: 'director-with-supported-observation-tools', unsupportedIsPass: false };
    return automatic.length ? [{ ...item, id: item.id + ':automatic', modality: automatic.length === 1 ? automatic[0] : 'multiple', modalities: automatic, reviewer: 'automatic' }, observedItem] : [observedItem];
  });
  return { id: DIRECTOR_FILM_REVIEW_PROFILE, items, scope: target.kind === 'render' ? 'assembly-and-explicit-global-requirements'
      : target.kind === 'scene-connection' ? 'prior-end-and-current-start-source-windows-not-final-edit' : 'exact-scene-or-boundary',
    acceptancePolicy: 'production-observations-not-final-acceptance',
    preparationRule: 'Inspect exact scenes and changed assembly boundaries during production. Finish technical checks and repair actual defects. Keep unsupported creative observations unverified; final artwork acceptance is optional and cannot verify them.',
    perceptionClaim: 'Client-declared consumption and judgment; the server validates references, issued parts, coverage and known client capability, not actual perception. Storage, production completion, request fulfillment and verified quality are distinct.' };
}

export function directorFilmBasis(project, resolved) {
  const { target, source, sourceRevision, range, shot, executionHistory } = resolved;
  const criteria = target.kind === 'scene-connection' ? {
    left: directorFilmShotCriteria(project, resolved.connection.leftShot),
    right: directorFilmShotCriteria(project, resolved.connection.rightShot),
    leftSelectionId: resolved.connection.leftSelectionId,
    rightOperationId: resolved.connection.rightOperationId,
    transitionPlanContext: copy(resolved.connection.transitionPlanContext),
  } : shot ? directorFilmShotCriteria(project, shot) : directorFilmCriteria(project);
  const placedColor = target.kind === 'placement'
    ? normalizeVideoColorTransform(directorFilmEdit(project).placements.find(item => item.id === target.placementId)?.colorTransform) : undefined;
  return digest({ profile: DIRECTOR_FILM_REVIEW_PROFILE, target, source, sourceRevision, range,
    criteria,
    ...(placedColor ? { colorTransform: placedColor } : {}),
    ...(executionHistory ? { executionHistoryFingerprint: digest(executionHistory) } : {}),
    ...(['render', 'boundary'].includes(target.kind) ? { renderPlanFingerprint: directorFilmRenderFingerprint(project) } : {}) });
}

export function directorFilmEvidenceSupports(record, modality, range) {
  const manifest = record.manifest;
  if (!directorFilmRangeCovers(manifest.range, range)) return false;
  if (modality === 'pixels') return ['frames', 'temporal'].includes(manifest.kind);
  if (modality === 'temporal') return manifest.kind === 'temporal' && manifest.fullFrameCoverage === true;
  return modality === 'audio' && manifest.kind === 'audio' && manifest.measurement?.hasAudio === true;
}

export function directorFilmReviewCurrent(review, basisFingerprint) {
  return review?.profileVersion === DIRECTOR_FILM_REVIEW_PROFILE && review.basisFingerprint === basisFingerprint
    && review.profile?.items?.every(profile => {
      const item = review.items.find(value => value.id === profile.id);
      return item?.result === 'pass';
    });
}

/** A current observation set; unverified sound is never an AI all-pass judgment. */
export function directorFilmReviewPrepared(review, basisFingerprint) {
  return review?.profileVersion === DIRECTOR_FILM_REVIEW_PROFILE && review.basisFingerprint === basisFingerprint
    && review.profile?.items?.every(profile => {
      const item = review.items.find(value => value.id === profile.id);
      if (!item || item.result === 'fail') return false;
      if (profile.reviewer === 'observer') return ['pass', 'not-evaluated', 'uncertain'].includes(item.result);
      return item.result === 'pass';
    });
}

export function directorFilmLocate(delivery, time) {
  if (!Number.isFinite(time) || time < 0 || time >= delivery.measurement.duration) return null;
  const base = { deliveryId: delivery.id, renderOperationId: delivery.renderOperationId, time };
  const entry = delivery.timeMap.find(item => time >= item.timelineStart && time < item.timelineEnd);
  // The measured container may include a final partial frame beyond the compiled
  // edit. It does not establish an ownership or source timestamp for that tail.
  if (!entry) return { ...base, placementId: null, shotId: null, operationId: null, sourceTime: null, sourceRange: null,
    sourceRevision: null, outputFrame: null, nominalSourceFrameRange: null, mappingMethod: 'outside-pinned-edit-range',
    sourceTimeAccuracy: 'unavailable', uncertainty: ['output-time-outside-pinned-edit-range'] };
  const fps = delivery.outputOptions?.fps ?? delivery.measurement.fps;
  let outputFrame = null, nominalSourceFrameRange = null;
  if (Number.isFinite(fps) && fps > 0 && Number.isSafeInteger(entry.frameStart) && entry.frameStart >= 0
    && Number.isSafeInteger(entry.frameCount) && entry.frameCount > 0
    && entry.timelineStart === entry.frameStart / fps && entry.timelineEnd === (entry.frameStart + entry.frameCount) / fps) {
    // Compare against frame boundaries instead of floor(time * fps): floating
    // multiplication can put an exact boundary in the preceding frame.
    let left = entry.frameStart, right = left + entry.frameCount;
    while (right - left > 1) { const middle = Math.floor((left + right) / 2); if (time >= middle / fps) left = middle; else right = middle; }
    outputFrame = { index: left, start: left / fps, end: (left + 1) / fps };
    const start = Math.max(entry.sourceIn, entry.sourceIn + (outputFrame.start - entry.timelineStart));
    const end = Math.min(entry.sourceOut, entry.sourceIn + (outputFrame.end - entry.timelineStart));
    if (end > start) nominalSourceFrameRange = { start, end };
  }
  // No retiming is requested, but FFmpeg FPS filtering may repeat or drop a
  // decoded source frame. This is a nominal clock estimate, not decoded PTS.
  const nominalTime = entry.sourceIn + (time - entry.timelineStart);
  const sourceTime = nominalTime >= entry.sourceIn && nominalTime < entry.sourceOut ? nominalTime : null;
  return { ...base,
    placementId: entry.placementId, shotId: entry.shotId, operationId: entry.candidateOperationId,
    sourceTime, sourceRange: { start: entry.sourceIn, end: entry.sourceOut }, outputFrame, nominalSourceFrameRange,
    mappingMethod: outputFrame ? 'pinned-output-frame-grid-nominal-source-clock' : 'pinned-placement-nominal-source-clock',
    sourceTimeAccuracy: sourceTime === null ? 'unavailable' : 'nominal-estimate',
    uncertainty: ['decoded-source-frame-correspondence-not-recorded', ...(outputFrame ? [] : ['output-frame-grid-unavailable']),
      ...(sourceTime === null ? ['nominal-source-clock-outside-trim'] : [])], sourceRevision: entry.sourceRevision };
}
