import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';
import { directorRequestTrace, directorRequirementVerification } from './director-mcp-requirements.mjs';

export const DIRECTOR_FILM_REVIEW_PROFILE = 'external-film-review-v4';
const copy = value => structuredClone(value);
export const directorFilmEdit = project => copy(project.authoring?.film || { schemaVersion: 1, editVersion: 0, placements: [], currentRenderOperationId: null, currentDeliveryId: null, nextActions: [] });
export const directorFilmCriteria = project => ({ story: project.story, plan: project.plan, requirements: project.authoring.requirements || [], requestTraceFingerprint: directorRequestTrace(project).fingerprint,
  ...(project.authoring.soundPlan ? { soundPlan: project.authoring.soundPlan } : {}) });
export const directorFilmRenderFingerprint = project => {
  const edit = directorFilmEdit(project);
  return digest({ criteria: directorFilmCriteria(project), placements: edit.placements,
    ...(edit.audioMix !== undefined ? { audioMix: edit.audioMix } : {}) });
};
export const directorFilmActorKey = actor => digest(actor ? { kind: actor.kind, provider: actor.provider, clientId: actor.clientId || null, grantId: actor.grantId || null } : { kind: 'local-owner-unverified' });
export const directorFilmRangeCovers = (outer, inner) => Number.isFinite(outer?.start) && Number.isFinite(outer?.end)
  && outer.start <= inner.start + 1e-6 && outer.end >= inner.end - 1e-6;
export const directorFilmSoundRequired = shots => shots.some(shot => (shot.dialogue || []).length > 0
  || Object.values(shot.sound || {}).some(value => typeof value === 'string' && value.trim()));

export function directorFilmReviewProfile({ project, target, shot, range, measurement, executionHistory }) {
  const creative = new Set(['intended-action', 'identity-and-cast', 'edit-continuity', 'story-and-edit', 'ending',
    'audio-intent', 'dialogue-and-acting', 'audiovisual-synchrony', 'audio-continuity', 'audio-overall']);
  const row = (id, modality) => ({ id, required: true, blocker: true, modality, range: copy(range),
    checkKind: creative.has(id) ? 'creative' : 'technical', userAcceptanceEligible: creative.has(id) });
  const shots = shot ? [shot] : (project.plan?.shots || []).filter(value => directorFilmEdit(project).placements.some(item => item.shotId === value.id));
  const nativeSoundRequired = project.authoring.soundPlan?.original?.muted === false
    && shots.some(shot => project.authoring.soundPlan.shots.some(item => item.shotId === shot.id && item.native.enabled));
  const soundingShots = directorFilmSoundRequired(shots) || nativeSoundRequired;
  let items;
  if (['candidate', 'placement'].includes(target.kind)) {
    items = [row('visual-integrity', 'pixels'), row('intended-action', 'temporal')];
    if (shot?.characterIds?.length) items.push(row('identity-and-cast', 'pixels'));
    if (measurement.hasAudio || soundingShots) items.push(row('audio-intent', 'audio'));
    if (shot?.dialogue?.length) items.push(row('dialogue-and-acting', 'audio'));
    if (shot?.dialogue?.length && shot.characterIds?.length) items.push(row('audiovisual-synchrony', 'audiovisual'));
  } else if (target.kind === 'boundary') {
    items = [row('edit-continuity', 'temporal')];
    if (measurement.hasAudio || soundingShots) items.push(row('audio-continuity', 'audio'));
  } else {
    items = [row('story-and-edit', 'temporal'), row('ending', 'temporal')];
    if (measurement.hasAudio || soundingShots) items.push(row('audio-overall', 'audio'));
    const trace = directorRequestTrace(project);
    items.push({ ...row('request-interpretation', 'request-mapping'), serverCheck: { result: trace.complete
      && (project.authoring.planRequestTrace?.fingerprint === trace.fingerprint || !trace.sources.some(item => item.text.trim()) && !(project.authoring.requirements || []).length) ? 'pass' : 'unknown' } });
    for (const requirement of project.authoring.requirements || []) if (requirement.kind === 'required') {
      const modalities = requirement.evidence?.modalities || [], verification = directorRequirementVerification(requirement);
      items.push({ ...row('requirement:' + requirement.id, modalities.length === 1 ? modalities[0] : modalities.length ? 'multiple' : 'unclassified'),
        modalities: copy(modalities), requirementId: requirement.id, requirementText: requirement.text,
        checkKind: verification.userAcceptanceEligible ? 'creative' : 'technical',
        userAcceptanceEligible: verification.userAcceptanceEligible && verification.registrationSupported,
        verification: copy(verification),
        ...(modalities.includes('execution-history') ? { serverCheck: executionHistory?.requirements?.find(item => item.requirementId === requirement.id) || { result: 'unknown' } } : {}) });
    }
  }
  const audioMix = directorFilmEdit(project).audioMix;
  if (['render', 'boundary'].includes(target.kind) && audioMix) {
    if ((audioMix.cues.length || !audioMix.original.muted && measurement.hasAudio)
      && !items.some(item => item.modality === 'audio')) items.push(row(target.kind === 'boundary' ? 'audio-continuity' : 'audio-overall', 'audio'));
    if (audioMix.cues.some(cue => cue.role === 'dialogue')) {
      if (target.kind === 'render') items.push(row('dialogue-and-acting', 'audio'), row('audiovisual-synchrony', 'audiovisual'));
    }
  }
  if (target.kind === 'render' && (soundingShots || audioMix?.cues.length)) {
    items.push({ ...row('required-audio-stream', 'execution-history'), serverCheck: {
      result: measurement.hasAudio === true ? 'pass' : measurement.hasAudio === false ? 'fail' : 'unknown',
      reason: 'A planned sounding result needs an actual audio stream. Stream presence proves neither audible content nor creative quality.' } });
  }
  // The server assigns creative scope. Unknown/unclassified obligations never
  // become user-acceptable merely because an AI cannot evaluate them.
  items = items.flatMap(item => {
    const modalities = item.modalities || [item.modality];
    if (!item.userAcceptanceEligible && modalities.some(modality => !['pixels', 'temporal', 'execution-history', 'request-mapping'].includes(modality)))
      return [{ ...item, reviewer: 'automatic' }];
    const automatic = modalities.filter(modality => ['pixels', 'temporal', 'execution-history', 'request-mapping'].includes(modality));
    const user = modalities.filter(modality => !automatic.includes(modality));
    if (!user.length && modalities.length) return [{ ...item, reviewer: 'automatic' }];
    const userItem = { ...item, reviewer: 'user', blocker: false, judgmentScope: 'exact-result-user-acceptance-not-native-ai-consumption' };
    return automatic.length ? [{ ...item, id: item.id + ':automatic', modality: automatic.length === 1 ? automatic[0] : 'multiple', modalities: automatic, reviewer: 'automatic' }, userItem] : [userItem];
  });
  return { id: DIRECTOR_FILM_REVIEW_PROFILE, items, acceptancePolicy: 'user-accepts-exact-result-v1',
    preparationRule: 'AI must finish current visual/technical reviews and feedback bookkeeping first. Only server-scoped creative uncertainty can be disclosed for exact-version user acceptance; actual failures and missing technical evidence remain blocked.',
    perceptionClaim: 'Client-declared consumption and judgment; the server validates references, issued parts, coverage and known client capability, not actual perception. User acceptance is separate and never certifies native listening.' };
}

export function directorFilmBasis(project, resolved) {
  const { target, source, sourceRevision, range, shot, executionHistory } = resolved;
  return digest({ profile: DIRECTOR_FILM_REVIEW_PROFILE, target, source, sourceRevision, range,
    criteria: shot ? { story: project.story, shot, requirements: project.authoring.requirements || [], requestTraceFingerprint: directorRequestTrace(project).fingerprint,
      ...(project.authoring.soundPlan ? { nativeSound: project.authoring.soundPlan.shots.find(item => item.shotId === shot.id)?.native || null } : {}) } : directorFilmCriteria(project),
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
      return profile.reviewer === 'user' ? item?.result === 'not-evaluated' : item?.result === 'pass';
    });
}

/** Prepared for a separate user decision; this is not an AI all-pass judgment. */
export function directorFilmReviewPrepared(review, basisFingerprint) {
  return review?.profileVersion === DIRECTOR_FILM_REVIEW_PROFILE && review.basisFingerprint === basisFingerprint
    && review.profile?.items?.every(profile => {
      const item = review.items.find(value => value.id === profile.id);
      if (!item || item.result === 'fail') return false;
      if (profile.reviewer === 'user') return ['not-evaluated', 'uncertain'].includes(item.result) && item.delegationReady === true;
      return item.result === 'pass' || item.result === 'uncertain' && profile.userAcceptanceEligible === true && item.delegationReady === true;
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
