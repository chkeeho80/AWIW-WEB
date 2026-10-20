import { createHash } from 'node:crypto';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const canonical = value => Array.isArray(value) ? value.map(canonical) : plain(value) ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
export const videoRecordDigest = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const digest = videoRecordDigest;
const trimRange = videoTrimRange;

// Pure saved-video projections. Keep legacy field selection and serialized hash
// inputs exact; these records are also used by ordinary video Relay history.
// Selection and display metadata do not turn a deliberately saved work into
// an autosave. Changes to scene inputs or the assembled sequence do.
export function videoProjectAuthoringFingerprint(project) {
  return JSON.stringify({
    scenes: project.scenes.map(scene => ({ id: scene.id, settings: scene.settings, random: scene.random, continuation: scene.continuation, ...(scene.renderer ? { renderer: scene.renderer } : {}) })),
    clips: project.clips.map(clip => ({ id: clip.id, source: clip.source })),
    timeline: project.timeline.map(clip => ({ id: clip.id, source: clip.source, trimStart: clip.trimStart, trimEnd: clip.trimEnd })),
    audioTrack: project.audioTrack && Object.fromEntries(Object.entries(project.audioTrack).filter(([key]) => key !== 'sourceInfo')),
  });
}

export function savedVideoFile(candidate) {
  const index = candidate?.files?.findIndex(file => /\.(mp4|webm|mov)$/i.test(file?.filename || '') && (!file.mimeType || file.mimeType.startsWith('video/'))) ?? -1;
  if (index < 0) throw fail(409, 'A selected scene has no recorded video result.');
  return { fileIndex: index, file: candidate.files[index] };
}
export function videoSceneAdmissionFingerprint(project) {
  return digest(project.scenes.map(scene => ({ id: scene.id, settings: scene.settings, random: scene.random,
    trimStart: scene.trimStart, trimEnd: scene.trimEnd,
    ...(scene.renderer ? { renderer: scene.renderer } : {}),
    continuation: scene.continuation ? Object.fromEntries(['sceneId', 'timelineId', 'target'].filter(key => scene.continuation[key] !== undefined).map(key => [key, scene.continuation[key]])) : null })));
}
export function videoSceneInspectionFingerprint(scene) {
  // Generated endpoint image IDs and random seeds belong to the immutable
  // candidate. Compare the unchanged authored scene and exact prior endpoint
  // separately, without reconstructing or normalizing an older admission.
  return digest({ id: scene.id, settings: scene.settings, random: scene.random, ...trimRange(scene),
    ...(scene.renderer ? { renderer: scene.renderer } : {}),
    continuation: scene.continuation ? Object.fromEntries(['sceneId', 'timelineId', 'target'].filter(key => scene.continuation[key] !== undefined).map(key => [key, scene.continuation[key]])) : null });
}
export function videoCandidateInspectionFingerprint(candidate) {
  return digest({ promptId: candidate.promptId, environmentId: candidate.environmentId, origin: candidate.origin,
    runId: candidate.runId, settings: candidate.settings, files: candidate.files, graph: candidate.graph,
    executionBinding: candidate.executionBinding, continuation: candidate.continuation, ...(candidate.relay ? { relay: candidate.relay } : {}) });
}
export function videoTrimRange(row, duration) {
  const trimStart = row.trimStart ?? 0, trimEnd = row.trimEnd ?? null;
  if (!Number.isFinite(trimStart) || trimStart < 0 || trimStart > 86400 || (trimEnd !== null && (!Number.isFinite(trimEnd) || trimEnd <= trimStart || trimEnd > 86400))) throw fail(400, 'Choose a trim end after the trim start.');
  if (Number.isFinite(duration) && duration > 0 && (trimStart >= duration || trimEnd !== null && trimEnd > duration + .001)) throw fail(400, 'The trim range exceeds the source video duration.');
  return { trimStart, trimEnd };
}
