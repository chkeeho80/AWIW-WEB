// @ts-check

/** @typedef {{kind:string,assetId?:string,uploadId?:string}} VideoAudioSource */
/** @typedef {{source:VideoAudioSource,sourceInfo?:{revision?:string},trimStart?:number,trimEnd?:number|null,offset?:number,volumeDb?:number,fadeIn?:number,fadeOut?:number,originalVolumeDb?:number}} VideoAudioTrack */

export const videoAudioTrackFields = ['trimStart', 'trimEnd', 'offset', 'volumeDb', 'fadeIn', 'fadeOut', 'originalVolumeDb'];

/** @param {VideoAudioSource|null|undefined} source */
export function videoAudioSourceKey(source) {
  return source?.kind === 'asset' && typeof source.assetId === 'string' && source.assetId ? 'asset:' + source.assetId
    : source?.kind === 'upload' && typeof source.uploadId === 'string' && source.uploadId ? 'upload:' + source.uploadId : '';
}

// Save references and a pinned revision. File paths and playback URLs are
// server-owned; no audio widget, translations or DOM are needed to serialize.
/** @param {VideoAudioTrack|null|undefined} track */
export function videoAudioTrackPayload(track) {
  if (!track || !videoAudioSourceKey(track.source)) return null;
  const source = track.source.kind === 'asset' ? { kind: 'asset', assetId: track.source.assetId }
    : { kind: 'upload', uploadId: track.source.uploadId };
  const fields = /** @type {(keyof Omit<VideoAudioTrack,'source'|'sourceInfo'>)[]} */ (videoAudioTrackFields);
  return {
    source, ...Object.fromEntries(fields.map(key => [key, track[key] ?? (key === 'trimEnd' ? null : key === 'volumeDb' ? -12 : 0)])),
    ...(track.sourceInfo?.revision ? { sourceInfo: { revision: track.sourceInfo.revision } } : {}),
  };
}
