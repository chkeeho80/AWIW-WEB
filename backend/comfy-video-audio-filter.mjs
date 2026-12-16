import { normalizeAudioTrack } from './comfy-video-audio-track.mjs';
import { fail as appFail } from './app-error.mjs';

const fail = message => appFail(400, message);
const decimal = value => Number(value.toFixed(9)).toString();
const RATE = 48000;

// Fades belong to the audible trimmed segment, before its timeline delay. When
// the video ends earlier than the chosen source range, both fades shrink in the
// same proportion rather than overlapping or cutting off at full volume.
export function audioMixPlan(value, { audioDuration, videoDuration, originalHasAudio = false } = {}) {
  const track = normalizeAudioTrack(value, { duration: audioDuration });
  if (!track || !Number.isFinite(videoDuration) || videoDuration <= 0 || videoDuration > 3600) throw fail('Choose a nonempty video timeline before adding audio.');
  const selectedDuration = (track.trimEnd ?? audioDuration) - track.trimStart;
  const audibleDuration = Math.min(selectedDuration, videoDuration - track.offset);
  if (audibleDuration < 1 / RATE) throw fail('The audio starts after the video ends or has no audible overlap. Move it earlier or extend the video.');
  const fadeScale = track.fadeIn + track.fadeOut > audibleDuration ? audibleDuration / (track.fadeIn + track.fadeOut) : 1;
  const fadeIn = track.fadeIn * fadeScale, fadeOut = track.fadeOut * fadeScale;
  const totalSamples = Math.round(videoDuration * RATE), delaySamples = Math.round(track.offset * RATE);
  const end = track.trimStart + audibleDuration;
  const finish = `apad=whole_len=${totalSamples},atrim=end_sample=${totalSamples},asetpts=N/SR/TB`;
  const trackFilters = [
    `atrim=start=${decimal(track.trimStart)}:end=${decimal(end)}`, 'asetpts=PTS-STARTPTS',
    `aresample=${RATE}:async=1:first_pts=0`, 'aformat=sample_fmts=fltp:channel_layouts=stereo',
    `volume=${decimal(track.volumeDb)}dB`,
    ...(fadeIn ? [`afade=t=in:st=0:d=${decimal(fadeIn)}`] : []),
    ...(fadeOut ? [`afade=t=out:st=${decimal(audibleDuration - fadeOut)}:d=${decimal(fadeOut)}`] : []),
    ...(delaySamples ? [`adelay=${delaySamples}S:all=1`] : []), finish,
  ].join(',');
  const originalFilters = `aresample=${RATE}:async=1:first_pts=0,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${decimal(track.originalVolumeDb)}dB,${finish}`;
  const filter = originalHasAudio&&!track.originalMuted
    ? `[0:a:0]${originalFilters}[original];[1:a:0]${trackFilters}[track];[original][track]amix=inputs=2:duration=longest:dropout_transition=0:normalize=0,atrim=end_sample=${totalSamples},asetpts=N/SR/TB[mixed]`
    : `[1:a:0]${trackFilters}[mixed]`;
  return { filter, output: '[mixed]', duration: videoDuration, audibleDuration, trimStart: track.trimStart, trimEnd: end, offset: track.offset, fadeIn, fadeOut };
}
