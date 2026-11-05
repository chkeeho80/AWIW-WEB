import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';
import { directorProductionWorkflow } from './director-mcp-production.mjs';
import { directorFilmActorKey, directorFilmEdit } from './director-mcp-film-policy.mjs';

const copy = value => structuredClone(value);
const same = (left, right) => digest(left) === digest(right);

/** Revalidate existing stage judgments through their original owner. This is
 * reference reuse, never a new review, media observation, or approval record. */
export async function directorFilmStageCoverage(project, { read, assess }) {
  const production = directorProductionWorkflow(project);
  const applicable = production.enabled && production.contractVersion === 2
    && project.authoring.production.connectionReviewVersion === 1 && production.complete;
  const base = { mode: applicable ? 'progressive-production' : 'legacy-target-reviews',
    applicable, complete: false, sceneRefs: [], connectionRefs: [], targets: [], issues: [],
    actualAiPerception: false, currentViewingInherited: false, audioVerified: false, approvalInherited: false };
  if (!applicable) return base;
  const placements = directorFilmEdit(project).placements;
  for (const [index, choice] of production.choices.entries()) {
    try {
      const placement = placements[index];
      if (!choice.current || !placement || choice.operationId !== placement.operationId
        || choice.shotId !== placement.shotId || choice.sourceRevision !== placement.sourceRevision
        || !same(choice.source, placement.source) || !same(choice.range, { start: placement.sourceIn, end: placement.sourceOut }))
        throw Error('Stage does not match the current edit.');
      const proof = await assess(project, choice, choice.assessment.reviewId, choice.actor, choice.authority,
        choice.assessment.connection?.reviewId);
      const review = read('reviews', proof.reviewId, project.id);
      base.sceneRefs.push({ shotId: choice.shotId, choiceId: choice.id, placementId: placement.id,
        operationId: choice.operationId, source: copy(choice.source), sourceRevision: choice.sourceRevision,
        range: copy(choice.range), reviewId: proof.reviewId, basisFingerprint: proof.basisFingerprint,
        actorKey: directorFilmActorKey(choice.actor), evidenceIds: copy(proof.temporalEvidenceIds) });
      base.targets.push(copy(review.target));
      if (proof.connection) {
        base.connectionRefs.push({ reviewId: proof.connection.reviewId, basisFingerprint: proof.connection.basisFingerprint,
          leftSelectionId: proof.connection.leftSelectionId, rightOperationId: proof.connection.rightOperationId,
          sourceRevision: proof.connection.sourceRevision, range: copy(proof.connection.range),
          evidenceIds: copy(proof.connection.evidenceIds) });
        base.targets.push(copy(proof.connection.target));
      }
    } catch {
      base.issues.push({ id: 'stage:' + choice.shotId, shotId: choice.shotId, kind: 'technical-evidence',
        result: 'uncertain', reasonCode: 'current-stage-judgment-unavailable',
        nextAction: 'recover-current-scene-and-connection-assessment',
        label: 'Current production judgment / 현재 제작 판단',
        message: 'The exact selected range, original reviewer, issued evidence or current connection could not be revalidated. Preserve its history and reassess only the affected stage.' });
    }
  }
  base.targets = base.targets.filter((target, index, values) => values.findIndex(value => same(value, target)) === index);
  base.complete = base.issues.length === 0 && base.sceneRefs.length === placements.length
    && base.connectionRefs.length === Math.max(0, placements.length - 1);
  return base;
}

/** Mechanical assembly checks only. A matching canvas/timeline never proves
 * narrative quality, absence of visual defects, listening, or synchronization. */
export function directorFilmOutputChecks(project, operation, output) {
  const edit = directorFilmEdit(project), map = operation.compiled?.timeMap || [], options = operation.compiled?.outputOptions || {};
  const measured = output.measurement || {}, fps = options.fps;
  const geometry = Number.isFinite(fps) && fps > 0 && measured.width === options.width
    && measured.height === options.height && Number.isFinite(measured.fps) && Math.abs(measured.fps - fps) < 1e-6;
  let cursor = 0;
  const ordered = map.length === edit.placements.length && map.length > 0 && map.every((entry, index) => {
    const placement = edit.placements[index];
    const valid = entry.placementId === placement.id && entry.shotId === placement.shotId
      && entry.candidateOperationId === placement.operationId && entry.sourceRevision === placement.sourceRevision
      && same(entry.source, placement.source) && entry.sourceIn === placement.sourceIn && entry.sourceOut === placement.sourceOut
      && same(entry.colorTransform ?? null, placement.colorTransform ?? null)
      && Number.isSafeInteger(entry.frameStart) && entry.frameStart === cursor
      && Number.isSafeInteger(entry.frameCount) && entry.frameCount > 0
      && entry.timelineStart === cursor / fps && entry.timelineEnd === (cursor + entry.frameCount) / fps
      && entry.frameCount === Math.max(1, Math.round((placement.sourceOut - placement.sourceIn) * fps));
    cursor += entry.frameCount;
    return valid;
  });
  const duration = ordered && geometry && Number.isFinite(measured.duration)
    && Math.abs(measured.duration - cursor / fps) <= 1 / fps + 1e-6;
  return [['output-format', geometry], ['output-placements', ordered], ['output-duration', duration]].map(([id, passed]) => ({
    id, label: id, kind: 'technical-evidence', checkKind: 'technical', result: passed ? 'pass' : 'fail',
    reasonCode: passed ? 'current-output-contract-matched' : 'current-output-contract-mismatch',
    nextAction: passed ? null : 'inspect-current-render-and-compiled-output',
    message: passed ? 'The current measured output matches the saved render contract.'
      : 'The measured current output or compiled placement timeline does not match the saved render contract. Preserve the file and inspect this exact render.' }));
}
