// The time a long FFmpeg run (an export or upscale step that writes a whole length of video) may take. A fixed ten minutes
// stopped a long export that was still working, so the limit grows with the length written, and a run that stops reporting
// progress is stopped after two minutes instead of waiting out the whole limit.
//
// FFMPEG_TIME_PER_SECOND_MS: four seconds of work per second of video. Two-thread x264 at 1080p runs about one to two times
// realtime on an ordinary desktop; 4K or a slow source can fall to about a quarter of realtime (estimated, not measured on
// this machine). A one-hour export (the project limit) gets ten minutes plus four hours; a hung FFmpeg is caught by the
// stall watch long before that.
export const FFMPEG_TIME_PER_SECOND_MS = 4000;
export const FFMPEG_STALL_MS = 120000;
const PROGRESS_LINE = /^[a-z_0-9]+=\S*\s*$/;

// args: the FFmpeg arguments; seconds: the length of video the run writes (0 or absent: a short run, base limit only).
// Returns the arguments to start FFmpeg with, text(data) for its stderr (progress lines removed, each one counts as progress),
// flush() for what is left at the end, and clear() to stop both timers. onTime: told how many seconds are written so far.
export function watchFfmpeg({ args, seconds = 0, baseMs, stallMs = FFMPEG_STALL_MS, onTimeout, onStall, onTime }) {
  const watched = Number.isFinite(seconds) && seconds > 0;
  let stall, pending = '';
  const still = () => { clearTimeout(stall); stall = setTimeout(onStall, stallMs); };
  const timer = setTimeout(onTimeout, watched ? baseMs + seconds * FFMPEG_TIME_PER_SECOND_MS : baseMs);
  if (watched) still();
  return {
    args: watched ? ['-progress', 'pipe:2', '-nostats', ...args] : args,
    text(data) {
      if (!watched) return data;
      pending += data.toString('utf8'); const lines = pending.split('\n'); pending = lines.pop(); let kept = '';
      for (const line of lines) { if (PROGRESS_LINE.test(line.replace(/\r$/, ''))) { still(); const at = /^out_time_us=(\d+)/.exec(line); if (at) onTime?.(Number(at[1]) / 1e6); } else kept += line + '\n'; }
      if (pending.length > 4096) { kept += pending; pending = ''; }
      return Buffer.from(kept);
    },
    flush() { const rest = pending; pending = ''; return watched && rest && !PROGRESS_LINE.test(rest.replace(/\r$/, '')) ? Buffer.from(rest) : Buffer.alloc(0); },
    clear() { clearTimeout(timer); clearTimeout(stall); },
  };
}
