import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';
import { directorFilmBasis, directorFilmEdit, directorFilmRenderFingerprint } from './director-mcp-film-policy.mjs';
import { normalizeVideoColorTransform } from './comfy-video-color-transform.mjs';

const copy = value => structuredClone(value);
const fields = ['shotId', 'operationId', 'sourceRevision', 'sourceIn', 'sourceOut', 'source', 'colorTransform'];
const placementValue = item => item ? { ...Object.fromEntries(['id', ...fields.filter(key => key !== 'colorTransform')].map(key => [key, copy(item[key])])),
  ...(normalizeVideoColorTransform(item.colorTransform) ? { colorTransform: normalizeVideoColorTransform(item.colorTransform) } : {}) } : null;
const same = (left, right) => digest(left ?? null) === digest(right ?? null);
const tooLarge = () => Object.assign(Error('The exact edit impact exceeds its retained metadata limit. Preserve the edit and inspect a smaller explicit change.'),
  { statusCode: 413, code: 'director_film_response_too_large' });

function placements(items) {
  let time = 0;
  return new Map(items.map((item, index) => {
    const start = time; time += item.sourceOut - item.sourceIn;
    return [item.id, { ...placementValue(item), index, timelineStart: start, timelineEnd: time }];
  }));
}
function boundaries(items) {
  const rows = [...items.values()];
  return new Map(rows.slice(1).map((right, index) => {
    const left = rows[index];
    return [JSON.stringify([left.id, right.id]), { leftPlacementId: left.id, rightPlacementId: right.id,
      left: placementValue(left), right: placementValue(right), timelineStart: left.timelineStart, timelineEnd: right.timelineEnd }];
  }));
}
function placementBasis(project, placement) {
  if (!placement) return null;
  const shot = project.plan?.shots?.find(item => item.id === placement.shotId);
  if (!shot) return null;
  return directorFilmBasis(project, { target: { kind: 'placement', placementId: placement.id }, source: placement.source,
    sourceRevision: placement.sourceRevision, range: { start: placement.sourceIn, end: placement.sourceOut }, shot });
}

/** A snapshot of this edit's known dependencies, not a regeneration policy. */
export function directorFilmEditImpact({ before, after, requestId, reason, createdAt, actor = null,
  reviews = [], renders = [], deliveries = [], generations = [] }) {
  const oldEdit = directorFilmEdit(before), newEdit = directorFilmEdit(after);
  const old = placements(oldEdit.placements), next = placements(newEdit.placements);
  const beforeFingerprint = directorFilmRenderFingerprint(before), afterFingerprint = directorFilmRenderFingerprint(after);
  const changed = beforeFingerprint !== afterFingerprint, items = [], totals = Object.fromEntries(['placement', 'boundary', 'review', 'render', 'delivery', 'derived-reference', 'generation'].map(kind => [kind, 0]));
  let bytes = 0;
  function add(kind, value) {
    const item = { index: items.length, kind, consumerId: value.id || JSON.stringify([value.leftPlacementId, value.rightPlacementId]), ...value, originalsPreserved: true };
    bytes += Buffer.byteLength(JSON.stringify(item));
    if (items.length >= 100000 || bytes > 32 * 1024 * 1024) throw tooLarge();
    items.push(item); totals[kind] = (totals[kind] || 0) + 1;
  }
  const contentChanged = new Map(), common = [...old.keys()].filter(id => next.has(id));
  const audioChanged = !same(oldEdit.audioMix, newEdit.audioMix);
  if (audioChanged) {
    const previous = new Map((oldEdit.audioMix?.cues || []).map(item => [item.cueId, item]));
    const current = new Map((newEdit.audioMix?.cues || []).map(item => [item.cueId, item]));
    for (const cueId of new Set([...previous.keys(), ...current.keys()])) {
      if (same(previous.get(cueId), current.get(cueId))) continue;
      add('audio-cue', { id: cueId, purpose: 'audio-placement', reasons: [!previous.has(cueId) ? 'audio-cue-added' : !current.has(cueId) ? 'audio-cue-removed' : 'audio-cue-changed'],
        before: copy(previous.get(cueId) || null), after: copy(current.get(cueId) || null), producerIds: [previous.get(cueId)?.source.assetId, current.get(cueId)?.source.assetId].filter(Boolean),
        consumerVersion: { before: oldEdit.editVersion, after: newEdit.editVersion }, action: 'retain-source-and-observations-and-review-current-mix-audio-av' });
    }
    if (!same(oldEdit.audioMix?.original, newEdit.audioMix?.original)) add('audio-original', { id: 'original-audio', purpose: 'audio-placement',
      reasons: ['native-original-audio-control-changed'], before: copy(oldEdit.audioMix?.original || null), after: copy(newEdit.audioMix?.original || null),
      producerIds: [...new Set([...oldEdit.placements, ...newEdit.placements].map(item => item.operationId))], action: 'retain-original-video-sound-and-review-new-mix-audio-av' });
  }
  for (const id of new Set([...old.keys(), ...next.keys()])) {
    const previous = old.get(id), current = next.get(id), reasons = [];
    if (!previous) reasons.push('placement-inserted');
    else if (!current) reasons.push('placement-removed');
    else {
      for (const field of fields) if (!same(previous[field], current[field])) reasons.push(field + '-changed');
      if (common.some(other => (old.get(other).index < previous.index) !== (next.get(other).index < current.index))) reasons.push('relative-order-changed');
      if (previous.timelineStart !== current.timelineStart) reasons.push('nominal-timeline-start-changed');
    }
    if (reasons.some(value => !['relative-order-changed', 'nominal-timeline-start-changed'].includes(value))) contentChanged.set(id, reasons);
    if (reasons.length) add('placement', { id, purpose: 'placement', reasons, before: previous || null, after: current || null,
      producerIds: [...new Set([previous?.operationId, current?.operationId].filter(Boolean))],
      consumerVersion: { before: oldEdit.editVersion, after: newEdit.editVersion },
      action: !current ? 'retain-original-and-remove-only-this-use' : contentChanged.has(id) ? 'review-exact-current-use' : 'review-new-edit-context-without-regenerating-source' });
  }
  const oldBoundaries = boundaries(old), newBoundaries = boundaries(next);
  for (const key of new Set([...oldBoundaries.keys(), ...newBoundaries.keys()])) {
    const previous = oldBoundaries.get(key), current = newBoundaries.get(key), reasons = [];
    if (!previous) reasons.push('adjacency-added');
    else if (!current) reasons.push('adjacency-removed');
    else {
      if (!same(previous.left, current.left) || !same(previous.right, current.right)) reasons.push('adjacent-use-changed');
      if (previous.timelineStart !== current.timelineStart || previous.timelineEnd !== current.timelineEnd) reasons.push('nominal-boundary-range-changed');
    }
    if (reasons.length) add('boundary', { ...Object.fromEntries(['leftPlacementId', 'rightPlacementId'].map(field => [field, (current || previous)[field]])),
      purpose: 'review', reasons, before: previous || null, after: current || null,
      producerIds: [(current || previous).leftPlacementId, (current || previous).rightPlacementId],
      consumerVersion: { before: oldEdit.editVersion, after: newEdit.editVersion }, action: current ? 'inspect-actual-new-render-boundary' : 'retain-historical-boundary-only' });
  }
  const affectedRenders = new Set();
  if (changed) for (const render of renders) {
    if (render.snapshot?.renderPlanFingerprint !== beforeFingerprint) continue;
    affectedRenders.add(render.id);
    add('render', { id: render.id, purpose: 'placement', reasons: ['render-edit-context-changed'], status: render.status,
      producerIds: oldEdit.placements.map(placement => placement.id),
      producerVersion: beforeFingerprint, consumerVersion: afterFingerprint, snapshotFingerprint: render.snapshotFingerprint,
      wasCurrent: oldEdit.currentRenderOperationId === render.id, action: 'retain-render-and-render-current-edit-only-when-requested' });
  }
  if (changed) for (const review of reviews) {
    const target = review.target; let reasons = [], nextBasis = null;
    if (target?.kind === 'placement' && contentChanged.has(target.placementId)) {
      const previousBasis = placementBasis(before, old.get(target.placementId));
      nextBasis = placementBasis(after, next.get(target.placementId));
      if (review.basisFingerprint === previousBasis && previousBasis !== nextBasis) reasons = contentChanged.get(target.placementId);
    } else if (target?.kind === 'render' && affectedRenders.has(target.operationId)
      || target?.kind === 'boundary' && affectedRenders.has(target.renderOperationId)) reasons = ['render-edit-context-changed'];
    if (reasons.length) add('review', { id: review.id, target: copy(target), purpose: 'review', reasons,
      producerIds: Object.entries(target).filter(([key]) => key !== 'kind').map(([, value]) => value),
      producerVersion: review.basisFingerprint, consumerVersion: nextBasis, profileVersion: review.profileVersion,
      previousResults: [...new Set((review.items || []).map(item => item.result))],
      action: 'retain-judgment-as-history-and-record-current-context-judgment' });
  }
  if (changed) for (const delivery of deliveries) if (delivery.renderPlanFingerprint === beforeFingerprint) {
    add('delivery', { id: delivery.id, purpose: 'review', reasons: ['delivered-edit-context-changed'],
      producerIds: [delivery.renderOperationId],
      renderOperationId: delivery.renderOperationId, reviewIds: copy(delivery.reviewIds || []),
      producerVersion: beforeFingerprint, consumerVersion: afterFingerprint,
      wasCurrent: oldEdit.currentDeliveryId === delivery.id, action: 'retain-delivered-version-and-review-new-version-before-completion' });
  }
  function affectedDependency(dependency) {
    const previous = old.get(dependency.placementId);
    return contentChanged.has(dependency.placementId) && previous && previous.operationId === dependency.operationId
      && previous.sourceRevision === dependency.sourceRevision && previous.sourceIn === dependency.sourceIn && previous.sourceOut === dependency.sourceOut
      && placementBasis(before, previous) === dependency.basisFingerprint;
  }
  for (const dependency of before.authoring?.derivedReferences || []) {
    if (!affectedDependency(dependency)) continue;
    add('derived-reference', { id: dependency.referenceId, sourceId: dependency.sourceId, targetShotId: dependency.targetShotId,
      placementId: dependency.placementId, operationId: dependency.operationId, purpose: 'generation-reference',
      producerIds: [dependency.placementId, dependency.operationId],
      reasons: contentChanged.get(dependency.placementId), producerVersion: dependency.sourceRevision, consumerVersion: dependency.revision,
      producerRange: { start: dependency.sourceIn, end: dependency.sourceOut }, edge: dependency.edge, frameIndex: dependency.frameIndex,
      reviewIds: copy(dependency.reviewIds || []), basisFingerprint: dependency.basisFingerprint,
      action: 'preserve-cached-reference-and-reconfirm-or-derive-current-source-before-generation' });
  }
  for (const operation of generations) {
    const dependencies = (operation.snapshot?.derivedReferenceDependencies || []).filter(affectedDependency);
    if (!dependencies.length) continue;
    add('generation', { id: operation.id, candidateId: operation.candidateId, shotId: operation.shotId, purpose: 'generation-reference',
      reasons: ['used-generation-reference-source-context-changed'], status: operation.status,
      consumerVersion: operation.snapshotFingerprint, producerIds: [...new Set(dependencies.map(item => item.referenceId))],
      producerVersions: dependencies.map(item => ({ referenceId: item.referenceId, revision: item.revision, sourceRevision: item.sourceRevision,
        placementId: item.placementId, sourceIn: item.sourceIn, sourceOut: item.sourceOut, basisFingerprint: item.basisFingerprint, reviewIds: copy(item.reviewIds || []),
        currentReferenceRecorded: (before.authoring?.derivedReferences || []).some(reference => reference.referenceId === item.referenceId && reference.sourceId === item.sourceId && reference.revision === item.revision) })),
      action: 'inspect-retained-operation-and-reuse-result-only-after-current-context-review' });
  }
  return { header: { schemaVersion: 1, id: requestId, requestId, projectId: before.id, createdAt, actor, reason, changed,
    fromRevision: before.revision, toRevision: before.revision + 1, fromEditVersion: oldEdit.editVersion, toEditVersion: newEdit.editVersion,
    fromRenderPlanFingerprint: beforeFingerprint, toRenderPlanFingerprint: afterFingerprint,
    total: items.length, totals, originalsPreserved: true, sourceIntegrity: 'not-assessed-no-source-file-change', automaticRegeneration: false,
    timelineBasis: 'nominal-editorial-duration-not-decoded-output-frame-mapping',
    note: 'Impacts describe outdated uses and review context, not damaged originals or a command to regenerate. Historical records are not rewritten.' }, items };
}
