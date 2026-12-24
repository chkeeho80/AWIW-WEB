export const VIDEO_EDIT_LIMITS = Object.freeze({ uploadBytes: 2 * 1024 ** 3, chunkBytes: 1024 ** 2, imageBytes: 10 * 1024 ** 2, soundBytes: 512 * 1024 ** 2, duration: 3600, maxSide: 4096, maxPixels: 4096 * 4096, srtCharacters: 64000, subtitleCues: 800, pendingJobs: 8 });

export function readVideoCaptions(value, fail = message => Error(message)) {
  const source = String(value || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (!source) return [];
  const time = part => { const match = /^(\d{1,3}):(\d{2}):(\d{2})[,.](\d{3})$/.exec(part); if (!match || Number(match[2]) > 59 || Number(match[3]) > 59) throw fail('Use SRT timestamps HH:MM:SS,mmm.'); return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]) + Number(match[4]) / 1000; };
  const cues = source.split(/\n[\t ]*\n/).map(block => {
    const lines = block.split('\n'); if (/^\d+$/.test(lines[0].trim())) lines.shift();
    const timing = /^\s*(\d{1,3}:\d{2}:\d{2}[,.]\d{3})\s*-->\s*(\d{1,3}:\d{2}:\d{2}[,.]\d{3})\s*$/.exec(lines.shift() || '');
    if (!timing || !lines.length) throw fail('Each SRT cue needs a time range and subtitle text.');
    const start = time(timing[1]), end = time(timing[2]), content = lines.join('\n').trim();
    if (end <= start || end > VIDEO_EDIT_LIMITS.duration || !content || content.length > 1000 || lines.length > 8) throw fail('Use non-empty subtitle cues within one hour, with at most eight lines each.');
    return { start, end, text: content };
  });
  if (cues.length > VIDEO_EDIT_LIMITS.subtitleCues) throw fail(`Use up to ${VIDEO_EDIT_LIMITS.subtitleCues} subtitle cues.`);
  for (let index = 1; index < cues.length; index++) if (cues[index].start < cues[index - 1].start) throw fail('Put SRT cues in chronological order.');
  return cues;
}
