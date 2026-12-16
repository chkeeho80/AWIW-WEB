import { fail as appFail } from './app-error.mjs';
const fail = message => appFail(400, message);
const plain = value => value && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const ID = /^[a-zA-Z0-9_-]{1,128}$/;
export const AUDIO_TRACK_MAX_SECONDS = 3600;
export const isAudioSourceRevision = value => typeof value === 'string' && value.length === 64 && /^[a-f0-9]{64}$/.test(value);

// Only settings and opaque source IDs cross this boundary. Duration and other
// source metadata must come from an inspected file, never from the caller.
export function normalizeAudioTrack(value, { duration } = {}) {
  if (value === undefined || value === null) return null;
  const allowed = ['source', 'sourceInfo', 'trimStart', 'trimEnd', 'offset', 'volumeDb', 'fadeIn', 'fadeOut', 'originalVolumeDb', 'originalMuted'];
  if (!plain(value) || Object.keys(value).some(key => !allowed.includes(key))) throw fail('Provide one audio source and its timing and volume settings.');
  const source = value.source;
  if (!plain(source)) throw fail('Choose a recorded audio asset or uploaded audio file.');
  const idKey = source.kind === 'asset' ? 'assetId' : source.kind === 'upload' ? 'uploadId' : '';
  if (!idKey || typeof source[idKey] !== 'string' || !ID.test(source[idKey])
    || Object.keys(source).some(key => !['kind', idKey].includes(key))) throw fail('Choose a recorded audio asset or uploaded audio file; paths and URLs are not accepted.');
  if (value.sourceInfo !== undefined) {
    if (!plain(value.sourceInfo)) throw fail('Provide valid audio source information.');
    const revision = value.sourceInfo.revision;
    if (revision !== undefined && !isAudioSourceRevision(revision)) throw fail('Choose a recorded audio source revision.');
  }
  const track = { source: { kind: source.kind, [idKey]: source[idKey] }, trimStart: 0, trimEnd: null, offset: 0, volumeDb: -12, fadeIn: 0, fadeOut: 0, originalVolumeDb: 0 };
  if(value.originalMuted!==undefined&&typeof value.originalMuted!=='boolean')throw fail('Choose whether the original video audio is muted.');
  // False remains implicit so legacy track receipts/assembly keys do not change.
  if(value.originalMuted===true)track.originalMuted=true;
  for (const key of ['trimStart', 'trimEnd', 'offset', 'volumeDb', 'fadeIn', 'fadeOut', 'originalVolumeDb']) if (value[key] !== undefined) track[key] = value[key];
  for (const key of ['trimStart', 'offset', 'fadeIn', 'fadeOut']) if (!Number.isFinite(track[key]) || track[key] < 0 || track[key] > AUDIO_TRACK_MAX_SECONDS) throw fail('Choose audio times between zero and one hour.');
  if (track.trimEnd !== null && (!Number.isFinite(track.trimEnd) || track.trimEnd <= track.trimStart || track.trimEnd > AUDIO_TRACK_MAX_SECONDS)) throw fail('Choose an audio trim end after its start, within one hour.');
  for (const key of ['volumeDb', 'originalVolumeDb']) if (!Number.isFinite(track[key]) || track[key] < -60 || track[key] > 0) throw fail('Choose audio levels between -60 and 0 dB.');
  if (duration !== undefined && (!Number.isFinite(duration) || duration <= 0 || duration > AUDIO_TRACK_MAX_SECONDS)) throw fail('Choose readable audio up to one hour long.');
  if (duration !== undefined && (track.trimStart >= duration || track.trimEnd !== null && track.trimEnd > duration + .001)) throw fail('The audio trim range exceeds its source duration.');
  const end = track.trimEnd ?? duration;
  if (end !== undefined && track.fadeIn + track.fadeOut > end - track.trimStart + .000001) throw fail('Audio fades must fit inside the selected audio duration without overlapping.');
  return track;
}
