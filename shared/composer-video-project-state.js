// @ts-check
import { videoAudioTrackPayload } from './composer-video-audio-record.js';

/** @typedef {{kind:string, assetId?:string, promptId?:string, fileIndex?:number, environmentId?:string, [key:string]:unknown}} VideoSource */
/** @typedef {{revision?:string, [key:string]:unknown}} SourceInfo */
/** @typedef {{id:string, name:string, source:VideoSource, sourceInfo?:SourceInfo, refreshSource?:boolean, trimStart?:number, trimEnd?:number|null, addedAt?:string}} VideoClip */
/** @typedef {{id:string, name:string, settings:object, moves?:object|null, random?:boolean, continuation?:object|null, selectedCandidateId?:string, trimStart?:number, trimEnd?:number|null, importPromptId?:string, importEnvironmentId?:string, candidates?:object[], staleContinuation?:unknown}} VideoScene */
/** @typedef {import('./composer-video-audio-record.js').VideoAudioTrack & {sourceInfo?:SourceInfo}} AudioTrack */
/** @typedef {{name:string, scenes:VideoScene[], clips?:VideoClip[], timeline?:VideoClip[], clipNames?:{source:VideoSource,name:string}[], hiddenJobIds?:string[], audioTrack?:AudioTrack|null, revision?:number, run?:unknown, exports?:unknown[], saveKind?:string, savedAt?:string, updatedAt?:string, deletedAt?:string|null}} VideoProject */

/** @template T @param {T} value @returns {T} */
const clone = value => JSON.parse(JSON.stringify(value));

/** @param {VideoScene} item */
export function videoScenePayload(item) {
  return {
    id: item.id, name: item.name, settings: item.settings, random: item.random,
    continuation: item.continuation || null, selectedCandidateId: item.selectedCandidateId || '',
    trimStart: item.trimStart || 0, trimEnd: item.trimEnd ?? null, moves: item.moves || null,
    ...(item.importPromptId ? { importPromptId: item.importPromptId,
      ...(item.importEnvironmentId ? { importEnvironmentId: item.importEnvironmentId } : {}) } : {}),
  };
}

/** @param {VideoClip} item */
export function videoClipPayload(item) {
  return {
    id: item.id, name: item.name, source: clone(item.source),
    ...(item.sourceInfo?.revision ? { sourceInfo: { revision: item.sourceInfo.revision } } : {}),
    ...(item.refreshSource ? { refreshSource: true } : {}),
  };
}

/** @param {VideoClip} item */
export function videoTimelinePayload(item) {
  return { ...videoClipPayload(item), trimStart: item.trimStart || 0, trimEnd: item.trimEnd ?? null };
}

// Payloads retain pinned revisions, never hydrated file paths or playback URLs.
/** @param {VideoProject} project */
export function videoProjectPayload(project) {
  return {
    name: project.name,
    scenes: project.scenes.map(videoScenePayload), clips: (project.clips || []).map(videoClipPayload),
    timeline: (project.timeline || []).map(videoTimelinePayload),
    clipNames: (project.clipNames || []).map(item => ({ source: clone(item.source), name: item.name })),
    hiddenJobIds: [...(project.hiddenJobIds || [])], audioTrack: videoAudioTrackPayload(project.audioTrack),
  };
}

// API field order is not an authoring change. Keep the pinned audio revision
// while excluding hydrated video preview information.
/** @param {unknown} value @param {unknown} audioTrack @returns {unknown} */
function comparablePayload(value, audioTrack) {
  if (Array.isArray(value)) return value.map(item => comparablePayload(item, audioTrack));
  if (value && typeof value === 'object') {
    const record = /** @type {Record<string,unknown>} */ (value);
    return Object.fromEntries(Object.keys(record).filter(key => key !== 'sourceInfo' || value === audioTrack)
      .sort().map(key => [key, comparablePayload(record[key], audioTrack)]));
  }
  return value;
}

/** @param {Record<string,unknown>} payload */
export function videoPayloadFingerprint(payload) {
  return JSON.stringify(comparablePayload(payload, payload.audioTrack));
}

/** @param {VideoProject} project */
export function videoProjectFingerprint(project) {
  return videoPayloadFingerprint(videoProjectPayload(project));
}

/** @param {VideoProject} project */
export function videoAuthoringFingerprint(project) {
  const payload = videoProjectPayload(project);
  return videoPayloadFingerprint({
    scenes: payload.scenes.map(({ id, settings, random, continuation }) => ({ id, settings, random, continuation })),
    clips: payload.clips.map(({ id, source }) => ({ id, source })),
    timeline: payload.timeline.map(({ id, source, trimStart, trimEnd }) => ({ id, source, trimStart, trimEnd })),
    audioTrack: payload.audioTrack && Object.fromEntries(Object.entries(payload.audioTrack).filter(([key]) => key !== 'sourceInfo')),
  });
}

// A save receipt may carry only the pin. Preserve playback metadata solely for that same revision.
/** @param {SourceInfo|undefined} local @param {SourceInfo|undefined} remote */
function refreshedInfo(local,remote){
  if(!remote)return local;
  return local?.revision && remote.revision===local.revision && Object.keys(remote).length===1 ? local : remote;
}

// Refresh runtime-owned fields in place. Local editable settings and collection
// identities stay intact while the composer owns revisions and save ordering.
/**
 * @param {VideoProject} local @param {VideoProject} remote
 * @param {{preserveRevision?:boolean, authoringChanged?:boolean, sourceKey:(source:VideoSource)=>string}} options
 */
export function mergeVideoProjectRefresh(local, remote, { preserveRevision = false, authoringChanged = false, sourceKey }) {
  if (!preserveRevision) local.revision = remote.revision;
  local.run = remote.run;
  local.exports = remote.exports;
  local.saveKind = remote.saveKind || 'auto';
  local.savedAt = remote.savedAt || remote.updatedAt;
  local.deletedAt = remote.deletedAt || null;
  if (authoringChanged) local.saveKind = 'auto';
  for (const item of local.scenes) {
    const latest = remote.scenes.find(row => row.id === item.id);
    if (latest) { item.candidates = latest.candidates; item.staleContinuation = latest.staleContinuation; }
  }
  for (const kind of /** @type {const} */ (['timeline', 'clips'])) {
    for (const item of local[kind] || []) {
      const latest = (remote[kind] || []).find(row => row.id === item.id && sourceKey(row.source) === sourceKey(item.source));
      if (latest?.sourceInfo) item.sourceInfo = refreshedInfo(item.sourceInfo,latest.sourceInfo);
      if (latest?.addedAt) item.addedAt = latest.addedAt;
    }
  }
  const localAudio = local.audioTrack, remoteAudio = remote.audioTrack;
  if (localAudio && remoteAudio && JSON.stringify(localAudio.source) === JSON.stringify(remoteAudio.source)
    && (!localAudio.sourceInfo?.revision || localAudio.sourceInfo.revision === remoteAudio.sourceInfo?.revision)) {
    localAudio.sourceInfo = refreshedInfo(localAudio.sourceInfo, remoteAudio.sourceInfo);
  }
}

/** @param {AudioTrack|null|undefined} local @param {AudioTrack|null|undefined} remote */
export function recoverVideoAudioTrack(local, remote) {
  const same = local && remote && JSON.stringify(local.source) === JSON.stringify(remote.source)
    && (!local.sourceInfo?.revision || local.sourceInfo.revision === remote.sourceInfo?.revision);
  return local ? { ...clone(local), sourceInfo: same ? remote.sourceInfo || local.sourceInfo : local.sourceInfo } : null;
}

/** @param {VideoProject} remote @param {VideoProject} local @param {(source:VideoSource)=>string} sourceKey */
export function recoverVideoProject(remote, local, sourceKey) {
  /** @param {VideoClip} item */
  const recoverMedia = item => {
    const rows = [...(remote.timeline || []), ...(remote.clips || [])], revision = item.sourceInfo?.revision;
    return { ...item, sourceInfo: rows.find(row => sourceKey(row.source) === sourceKey(item.source)
      && (revision ? row.sourceInfo?.revision === revision : row.id === item.id))?.sourceInfo || item.sourceInfo };
  };
  return {
    ...remote, name: local.name,
    clipNames: local.clipNames || remote.clipNames || [], hiddenJobIds: local.hiddenJobIds || remote.hiddenJobIds || [],
    scenes: local.scenes.map(item => ({ ...item, candidates: remote.scenes.find(row => row.id === item.id)?.candidates || [] })),
    timeline: (local.timeline || []).map(recoverMedia), clips: (local.clips || []).map(recoverMedia),
  };
}
