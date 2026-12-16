import { normalizeAudioTrack, isAudioSourceRevision } from './comfy-video-audio-track.mjs';
import { fail as appFail } from './app-error.mjs';

const fail = message => appFail(400, message);
const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const exact = (value, fields) => plain(value) && Object.keys(value).every(key => fields.includes(key));
const finite = value => typeof value === 'number' && Number.isFinite(value);
const decimal = value => Number(value.toFixed(9)).toString();
export const FILM_AUDIO_RATE = 48000;

// Additive private export contract. Public Film roles/provenance are retained by
// Director; this owner only accepts resolved opaque audio IDs and numeric mixes.
export function normalizeAudioCues(value) {
  if (value === undefined) return null;
  if (!exact(value, ['schemaVersion', 'cues', 'original']) || value.schemaVersion !== 1
    || !Array.isArray(value.cues) || value.cues.length > 64
    || !exact(value.original, ['muted', 'gainDb']) || typeof value.original.muted !== 'boolean'
    || !finite(value.original.gainDb) || value.original.gainDb < -60 || value.original.gainDb > 12)
    throw fail('Choose up to 64 pinned audio cues and explicit original-audio controls.');
  const ids = new Set();
  const cues = value.cues.map(cue => {
    if (!exact(cue, ['cueId', 'source', 'sourceRevision', 'sourceIn', 'sourceOut', 'timelineStart', 'gainDb', 'fadeIn', 'fadeOut'])
      || typeof cue.cueId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,159}$/.test(cue.cueId) || ids.has(cue.cueId)
      || !isAudioSourceRevision(cue.sourceRevision)
      || !['sourceIn', 'sourceOut', 'timelineStart', 'fadeIn', 'fadeOut'].every(key => finite(cue[key]) && cue[key] >= 0 && cue[key] <= 3600)
      || cue.sourceOut <= cue.sourceIn || cue.fadeIn + cue.fadeOut > cue.sourceOut - cue.sourceIn + 1e-9
      || !finite(cue.gainDb) || cue.gainDb < -60 || cue.gainDb > 12)
      throw fail('Pin each distinct audio cue to an exact source revision, nonempty range, placement and bounded gains/fades.');
    ids.add(cue.cueId);
    let source;
    if (exact(cue.source, ['kind', 'assetId']) && cue.source.kind === 'video-audio'
      && typeof cue.source.assetId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(cue.source.assetId)) source = { ...cue.source };
    else source = normalizeAudioTrack({ source: cue.source }).source;
    return { ...structuredClone(cue), source };
  });
  return { schemaVersion: 1, cues, original: { ...value.original } };
}

export function audioCuesMixPlan(value, { audioSources, videoDuration, originalHasAudio = false } = {}) {
  const mix = normalizeAudioCues(value), rate = FILM_AUDIO_RATE;
  if (!mix || !finite(videoDuration) || videoDuration <= 0 || videoDuration > 3600
    || !Array.isArray(audioSources) || audioSources.length !== mix.cues.length)
    throw fail('Measure the complete output and every exact audio source before mixing.');
  const totalSamples = Math.round(videoDuration * rate), timeMap = [], filters = [], labels = [];
  const finish = `apad=whole_len=${totalSamples},atrim=end_sample=${totalSamples},asetpts=N/SR/TB`;
  if (originalHasAudio && !mix.original.muted) {
    filters.push(`[0:a:0]aresample=${rate}:async=1:first_pts=0,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${decimal(mix.original.gainDb)}dB,${finish}[original]`);
    labels.push('[original]');
  }
  for (const [index, cue] of mix.cues.entries()) {
    const info = audioSources[index];
    if (!info || !finite(info.duration) || info.duration <= 0 || !Number.isInteger(info.sampleRate) || info.sampleRate < 8000 || info.sampleRate > 192000
      || cue.sourceOut > info.duration + 1e-9)
      throw fail('The pinned cue range must fit its measured audio source.');
    const sourceSampleStart = Math.round(cue.sourceIn * info.sampleRate), sourceSampleEnd = Math.round(cue.sourceOut * info.sampleRate);
    const outputSampleStart = Math.round(cue.timelineStart * rate), outputSampleCount = Math.round((sourceSampleEnd - sourceSampleStart) / info.sampleRate * rate);
    if (sourceSampleEnd <= sourceSampleStart || outputSampleCount < 1 || outputSampleStart + outputSampleCount > totalSamples)
      throw fail('Each audio cue must fit inside the output sample grid. Trim it explicitly instead of silently cutting it off.');
    const duration = outputSampleCount / rate;
    if (cue.fadeIn + cue.fadeOut > duration + 1 / rate) throw fail('Audio fades must fit the actual resampled cue range.');
    const label = `[cue${index}]`;
    const parts = [`atrim=start_sample=${sourceSampleStart}:end_sample=${sourceSampleEnd}`, 'asetpts=PTS-STARTPTS',
      `aresample=${rate}:async=1:first_pts=0`, 'aformat=sample_fmts=fltp:channel_layouts=stereo',
      `apad=whole_len=${outputSampleCount}`, `atrim=end_sample=${outputSampleCount}`, `volume=${decimal(cue.gainDb)}dB`,
      ...(cue.fadeIn ? [`afade=t=in:st=0:d=${decimal(cue.fadeIn)}`] : []),
      ...(cue.fadeOut ? [`afade=t=out:st=${decimal(duration - cue.fadeOut)}:d=${decimal(cue.fadeOut)}`] : []),
      ...(outputSampleStart ? [`adelay=${outputSampleStart}S:all=1`] : []), finish];
    filters.push(`[${index + 1}:a:0]${parts.join(',')}${label}`); labels.push(label);
    timeMap.push({ cueId: cue.cueId, source: structuredClone(cue.source), sourceRevision: cue.sourceRevision,
      sourceSampleRate: info.sampleRate, sourceSampleStart, sourceSampleEnd, outputSampleRate: rate,
      outputSampleStart, outputSampleEnd: outputSampleStart + outputSampleCount, gainDb: cue.gainDb, fadeIn: cue.fadeIn, fadeOut: cue.fadeOut,
      timingMethod: 'ffmpeg-decoded-source-sample-grid', sourceDurationBasis: 'ffprobe-audio-stream-or-container-duration',
      sourceClock: 'decoded-audio-first-sample', sourcePresentationStartTime: finite(info.startTime) ? info.startTime : null,
      decoderPaddingPolicy: 'explicit-sample-range-resampled-and-zero-padded-to-cue-grid-not-proof-of-semantic-content' });
  }
  if (labels.length) filters.push(`${labels.join('')}amix=inputs=${labels.length}:duration=longest:dropout_transition=0:normalize=0,atrim=end_sample=${totalSamples},asetpts=N/SR/TB[mixed]`);
  return { filter: filters.join(';'), output: labels.length ? '[mixed]' : null, outputSampleRate: rate, outputSampleCount: totalSamples,
    duration: totalSamples / rate, timeMap, original: { ...mix.original, sourceHasAudio: originalHasAudio },
    semanticReview: 'not-evaluated', automaticNormalization: false, automaticDucking: false };
}
