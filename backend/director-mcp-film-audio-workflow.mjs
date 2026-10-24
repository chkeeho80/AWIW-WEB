import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';
import { directorFilmEdit, directorFilmRenderFingerprint } from './director-mcp-film-policy.mjs';

export const DIRECTOR_FILM_AUDIO_WORKFLOW_LIMITS = Object.freeze({ rangeSeconds: 120, audioSeconds: 3600,
  sampleRateMin: 8000, sampleRateMax: 192000, channelsMax: 8, rangeLimit: 30 });
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(value);
const projectIdentifier = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const hash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const source = value => value?.kind === 'asset' && identifier(value.assetId);
const finitePositive = value => Number.isFinite(value) && value > 0;
const same = (left, right) => digest(left) === digest(right);
const readReference = project => ({ toolName: 'awiw_app_director_film_get',
  arguments: projectIdentifier(project?.id) ? { projectId: project.id } : {} });

function bindingReason(project, currentOperation, output) {
  if (!projectIdentifier(project?.id) || !Number.isSafeInteger(project.revision) || project.revision < 0 || project.deletedAt) return 'current-project-unavailable';
  if (!currentOperation || !identifier(currentOperation.id) || currentOperation.projectId !== project.id || currentOperation.snapshot?.projectId !== project.id
    || currentOperation.status !== 'succeeded' || currentOperation.result?.saveStatus !== 'saved'
    || directorFilmEdit(project).currentRenderOperationId !== currentOperation.id) return 'current-saved-render-unavailable';
  if (currentOperation.snapshot.renderPlanFingerprint !== directorFilmRenderFingerprint(project)) return 'current-render-basis-stale';
  if (!source(output?.source) || !identifier(output.assetId) || output.source.assetId !== output.assetId || !hash(output.sourceRevision)
    || !source(currentOperation.result.source) || currentOperation.result.assetId !== output.assetId
    || !same(currentOperation.result.source, output.source) || currentOperation.result.sourceRevision !== output.sourceRevision) return 'current-output-source-mismatch';
  if (!output.measurement || !finitePositive(output.measurement.duration)) return 'current-output-duration-unavailable';
  for (const value of [output.measurement.revision, output.measurement.sourceRevision])
    if (value !== undefined && value !== output.sourceRevision) return 'current-output-revision-collision';
  return null;
}

function audioReason(audioSource, output) {
  if (!audioSource) return 'exact-audio-owner-probe-unavailable';
  if (audioSource.source?.kind !== 'video-audio' || audioSource.source.assetId !== output.assetId
    || audioSource.sourceRevision !== output.sourceRevision || audioSource.revision !== undefined && audioSource.revision !== output.sourceRevision)
    return 'audio-owner-source-revision-mismatch';
  const limits = DIRECTOR_FILM_AUDIO_WORKFLOW_LIMITS;
  if (!finitePositive(audioSource.duration) || audioSource.duration > limits.audioSeconds) return 'audio-owner-duration-outside-supported-bounds';
  if (!Number.isSafeInteger(audioSource.sampleRate) || audioSource.sampleRate < limits.sampleRateMin || audioSource.sampleRate > limits.sampleRateMax
    || !Number.isSafeInteger(audioSource.channels) || audioSource.channels < 1 || audioSource.channels > limits.channelsMax)
    return 'audio-owner-sample-metadata-unavailable';
  if (audioSource.sourceClock !== 'decoded-audio-first-sample') return 'audio-owner-clock-unavailable';
  return null;
}

/** Pure advice only. Inputs must be freshly resolved by the existing Film and
 * audio owners; the caller invalidates the entire projection on a revision race.
 * No signal measurement, invented LUFS, observed coverage or creative pass is
 * created here. Video/container and decoded-audio clocks remain distinct. */
export function directorFilmAudioWorkflow({ project, currentOperation, output, audioSource }) {
  const limits = DIRECTOR_FILM_AUDIO_WORKFLOW_LIMITS, refresh = readReference(project);
  const result = { schemaVersion: 1, available: false, reason: 'current-output-unavailable', scope: 'current-owner-bound-audio-measurement-guidance-only',
    current: null, streamObservation: { status: 'unavailable', hasAudio: null, source: 'current-output-owner',
      scope: 'Stream existence only; this is not amplitude, listening, creative quality or a review pass.' },
    measurement: { status: 'unavailable', executed: false, resultInvented: false }, fallback: refresh,
    // Display-only scope: completion still requires every actual required
    // observation to pass. Optional artwork acceptance cannot supply one.
    creativeJudgment: { status: 'required-observation-unverified', audioVerified: false, audiovisualVerified: false, approvalGranted: false,
      artworkAcceptanceRequiredForProductionCompletion: false, acceptanceSuppliesObservation: false },
    limits, preservation: 'Read-only guidance. It saves no measurement, review, feedback, render or approval and does not declare an unavailable measurement to be a bad file.' };
  const unavailable = reason => ({ ...result, reason, measurement: { status: 'unavailable', executed: false, resultInvented: false,
    reason, next: refresh, failureOfFileOrCreativeQualityEstablished: false } });
  try {
    const binding = bindingReason(project, currentOperation, output); if (binding) return unavailable(binding);
    result.current = { projectId: project.id, projectRevision: project.revision, renderOperationId: currentOperation.id,
      assetId: output.assetId, sourceRevision: output.sourceRevision };
    const ownerHasAudio = typeof output.measurement.hasAudio === 'boolean' ? output.measurement.hasAudio : null;
    result.streamObservation = { status: ownerHasAudio === null ? 'unknown' : ownerHasAudio ? 'present' : 'absent', hasAudio: ownerHasAudio,
      source: 'current-output-owner', sourceRevision: output.sourceRevision,
      scope: 'Exact current owner stream observation only; no signal amplitude, listening, creative or completion pass.' };
    if (ownerHasAudio === false) return unavailable(audioSource ? 'owner-stream-observation-conflict' : 'current-output-has-no-audio-stream');
    const audio = audioReason(audioSource, output); if (audio) return unavailable(audio);
    if (ownerHasAudio === null) result.streamObservation = { ...result.streamObservation, status: 'present', hasAudio: true,
      source: 'exact-registered-audio-owner-probe', previousVideoOwnerObservation: 'unknown' };
    const duration = audioSource.duration, rate = audioSource.sampleRate, totalSamples = Math.round(duration * rate);
    if (!Number.isSafeInteger(totalSamples) || totalSamples < 1) return unavailable('audio-range-has-no-rounded-sample');
    const chunkSamples = limits.rangeSeconds * rate, total = Math.ceil(totalSamples / chunkSamples), ranges = [];
    if (total > limits.rangeLimit) return unavailable('audio-range-plan-exceeds-supported-bounds');
    // Chunk interiors are exact sample boundaries. Keep the last requested end
    // equal to the actual audio owner's duration, following the existing
    // Math.round(seconds * sampleRate) measurement contract without extending,
    // truncating or tolerating an otherwise invalid <=120-second range.
    for (let index = 0; index < total; index++) {
      const sampleStart = index * chunkSamples, sampleEnd = Math.min((index + 1) * chunkSamples, totalSamples);
      const start = sampleStart / rate, end = index === total - 1 ? duration : sampleEnd / rate;
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start || end - start > limits.rangeSeconds
        || end > duration || Math.round(start * rate) !== sampleStart || Math.round(end * rate) !== sampleEnd)
        return unavailable('audio-duration-cannot-fit-exact-bounded-sample-ranges');
      ranges.push({ index, toolName: 'awiw_app_director_audio_measure',
        arguments: { projectId: project.id, assetId: output.assetId, sourceKind: 'video-audio', sourceRevision: output.sourceRevision, start, end },
        sampleRange: { start: sampleStart, end: sampleEnd, expectedSamples: sampleEnd - sampleStart, sampleRate: rate, interval: 'half-open',
          basis: 'existing-measurement-round-seconds-times-owner-sample-rate-not-observed-decoding' } });
    }
    return { ...result, available: true, reason: 'exact-current-audio-owner-range-ready-to-request',
      measurement: { status: 'ready-to-request', executed: false, resultInvented: false,
        sourceKind: 'video-audio', assetId: output.assetId, sourceRevision: output.sourceRevision,
        audioDuration: duration, videoContainerDuration: output.measurement.duration, clock: 'decoded-audio-first-sample',
        sampleRate: rate, channels: audioSource.channels,
        totalRanges: total, rangePage: { items: ranges, offset: 0, limit: limits.rangeLimit, total, returned: ranges.length, truncated: false,
          nextPage: null, refreshCurrentState: refresh,
          paginationScope: 'Complete bounded list of at most 30 ranges; no pagination query or extra range-list call is required.' },
        coverage: { scope: 'planned-request-coverage-not-measured-or-consumed', start: 0, end: duration,
          sampleStart: 0, sampleEnd: totalSamples, plannedSamples: totalSamples, interval: 'half-open',
          chunkSamples, gaps: 0, overlaps: 0, requestedFinalEnd: duration, roundedSampleEndSeconds: totalSamples / rate,
          finalRequestedEndOnSampleGrid: Number.isSafeInteger(duration * rate),
          actualDecodedSamples: null, actualCoverageComplete: null },
        nextInstruction: 'Call only the returned exact audio_measure range(s), then inspect the actual receipt/result and cite its exact source, range and values. Prepared guidance is not an issued measurement. Keep audio/AV creative judgment and final acceptance separate.' } };
  } catch { return unavailable('current-audio-owner-context-unavailable'); }
}
