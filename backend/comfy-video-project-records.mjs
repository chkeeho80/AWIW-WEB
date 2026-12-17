import { createHash } from 'node:crypto';
import { fail } from './app-error.mjs';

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

/** @param {number} statusCode @param {string} message */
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
/** @param {VideoTrimInput} row @param {unknown} [duration] @returns {VideoTrimRange} */
export function videoTrimRange(row, duration) {
  const trimStart = row.trimStart ?? 0, trimEnd = row.trimEnd ?? null;
  if (!Number.isFinite(trimStart) || trimStart < 0 || trimStart > 86400 || (trimEnd !== null && (!Number.isFinite(trimEnd) || trimEnd <= trimStart || trimEnd > 86400))) throw fail(400, 'Choose a trim end after the trim start.');
  if (Number.isFinite(duration) && (/** @type {number} */ (duration)) > 0 && (trimStart >= (/** @type {number} */ (duration)) || trimEnd !== null && trimEnd > (/** @type {number} */ (duration)) + .001)) throw fail(400, 'The trim range exceeds the source video duration.');
  return { trimStart, trimEnd };
}
