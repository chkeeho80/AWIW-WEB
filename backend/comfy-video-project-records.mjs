import { createHash } from 'node:crypto';

/**
 * @typedef {object} VideoTrimInput
 * @property {number | null} [trimStart]
 * @property {number | null} [trimEnd]
 */
/** @typedef {{trimStart: number, trimEnd: number | null}} VideoTrimRange */
/**
 * @typedef {object} VideoContinuationProjection
 * @property {string} [sceneId]
 * @property {string} [timelineId]
 * @property {string} [target]
 */
/**
 * @typedef {VideoTrimInput & {
 *   id: string, settings?: unknown, random?: boolean,
 *   continuation?: VideoContinuationProjection | null, renderer?: unknown
 * }} VideoSceneProjection
 */
/** @typedef {VideoTrimInput & {id: string, source: unknown}} VideoSourceProjection */
/**
 * @typedef {object} VideoAuthoringProjection
 * @property {VideoSceneProjection[]} scenes
 * @property {VideoSourceProjection[]} clips
 * @property {VideoSourceProjection[]} timeline
 * @property {Record<string, unknown> | null} [audioTrack]
 */
/**
 * @typedef {object} RecordedVideoFile
 * @property {string | null} [filename]
 * @property {string | null} [mimeType]
 * @property {string | null} [type]
 * @property {string | null} [role]
 */
/** @typedef {{files?: (RecordedVideoFile | null | undefined)[] | null}} VideoFileCandidate */
/**
 * @typedef {object} VideoCandidateProjection
 * @property {string} promptId
 * @property {string} [environmentId]
 * @property {string} [origin]
 * @property {string} [runId]
 * @property {unknown} [settings]
 * @property {unknown} [files]
 * @property {unknown} [graph]
 * @property {unknown} [executionBinding]
 * @property {unknown} [continuation]
 * @property {unknown} [relay]
 */

/** @param {number} statusCode @param {string} message */
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
/** @param {unknown} value @returns {value is Record<string, unknown>} */
const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
/** @param {unknown} value @returns {unknown} */
const canonical = value => Array.isArray(value) ? value.map(canonical) : plain(value) ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
/** @param {unknown} value @returns {string} */
export const videoRecordDigest = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const digest = videoRecordDigest;
const trimRange = videoTrimRange;

// Pure saved-video projections. Keep legacy field selection and serialized hash
// inputs exact; these records are also used by ordinary video Relay history.
// Selection and display metadata do not turn a deliberately saved work into
// an autosave. Changes to scene inputs or the assembled sequence do.
/** @param {VideoAuthoringProjection} project @returns {string} */
export function videoProjectAuthoringFingerprint(project) {
  return JSON.stringify({
    scenes: project.scenes.map(scene => ({ id: scene.id, settings: scene.settings, random: scene.random, continuation: scene.continuation, ...(scene.renderer ? { renderer: scene.renderer } : {}) })),
    clips: project.clips.map(clip => ({ id: clip.id, source: clip.source })),
    timeline: project.timeline.map(clip => ({ id: clip.id, source: clip.source, trimStart: clip.trimStart, trimEnd: clip.trimEnd })),
    audioTrack: project.audioTrack && Object.fromEntries(Object.entries(project.audioTrack).filter(([key]) => key !== 'sourceInfo')),
  });
}

/**
 * Native LoadVideo can publish its input preview in history beside SaveVideo.
 * Retain those rows/indices for exact-file receipts, but never use them as a
 * generated scene, recent result, timeline source or export.
 * @param {RecordedVideoFile | null | undefined} file
 * @returns {boolean}
 */
export function isGeneratedVideoOutput(file) {
  return Boolean(file && (!file.type || file.type === 'output') && file.role !== 'reference');
}
/**
 * @param {VideoFileCandidate | null | undefined} candidate
 * @returns {{fileIndex: number, file: RecordedVideoFile}}
 */
export function savedVideoFile(candidate) {
  const index = candidate?.files?.findIndex(file => isGeneratedVideoOutput(file) && /\.(mp4|webm|mov)$/i.test(file?.filename || '') && (!(/** @type {RecordedVideoFile} */ (file)).mimeType || (/** @type {{mimeType: string}} */ (file)).mimeType.startsWith('video/'))) ?? -1;
  if (index < 0) throw fail(409, 'A selected scene has no recorded video result.');
  return { fileIndex: index, file: /** @type {RecordedVideoFile} */ ((/** @type {{files: NonNullable<VideoFileCandidate['files']>}} */ (candidate)).files[index]) };
}
/** @param {{scenes: VideoSceneProjection[]}} project @returns {string} */
export function videoSceneAdmissionFingerprint(project) {
  return digest(project.scenes.map(scene => ({ id: scene.id, settings: scene.settings, random: scene.random,
    trimStart: scene.trimStart, trimEnd: scene.trimEnd,
    ...(scene.renderer ? { renderer: scene.renderer } : {}),
    continuation: scene.continuation ? Object.fromEntries((/** @type {const} */ (['sceneId', 'timelineId', 'target'])).filter(key => (/** @type {VideoContinuationProjection} */ (scene.continuation))[key] !== undefined).map(key => [key, (/** @type {VideoContinuationProjection} */ (scene.continuation))[key]])) : null })));
}
/** @param {VideoSceneProjection} scene @returns {string} */
export function videoSceneInspectionFingerprint(scene) {
  // Generated endpoint image IDs and random seeds belong to the immutable
  // candidate. Compare the unchanged authored scene and exact prior endpoint
  // separately, without reconstructing or normalizing an older admission.
  return digest({ id: scene.id, settings: scene.settings, random: scene.random, ...trimRange(scene),
    ...(scene.renderer ? { renderer: scene.renderer } : {}),
    continuation: scene.continuation ? Object.fromEntries((/** @type {const} */ (['sceneId', 'timelineId', 'target'])).filter(key => (/** @type {VideoContinuationProjection} */ (scene.continuation))[key] !== undefined).map(key => [key, (/** @type {VideoContinuationProjection} */ (scene.continuation))[key]])) : null });
}
/** @param {VideoCandidateProjection} candidate @returns {string} */
export function videoCandidateInspectionFingerprint(candidate) {
  return digest({ promptId: candidate.promptId, environmentId: candidate.environmentId, origin: candidate.origin,
    runId: candidate.runId, settings: candidate.settings, files: candidate.files, graph: candidate.graph,
    executionBinding: candidate.executionBinding, continuation: candidate.continuation, ...(candidate.relay ? { relay: candidate.relay } : {}) });
}
/** @param {VideoTrimInput} row @param {unknown} [duration] @returns {VideoTrimRange} */
export function videoTrimRange(row, duration) {
  const trimStart = row.trimStart ?? 0, trimEnd = row.trimEnd ?? null;
  if (!Number.isFinite(trimStart) || trimStart < 0 || trimStart > 86400 || (trimEnd !== null && (!Number.isFinite(trimEnd) || trimEnd <= trimStart || trimEnd > 86400))) throw fail(400, 'Choose a trim end after the trim start.');
  if (Number.isFinite(duration) && (/** @type {number} */ (duration)) > 0 && (trimStart >= (/** @type {number} */ (duration)) || trimEnd !== null && trimEnd > (/** @type {number} */ (duration)) + .001)) throw fail(400, 'The trim range exceeds the source video duration.');
  return { trimStart, trimEnd };
}
