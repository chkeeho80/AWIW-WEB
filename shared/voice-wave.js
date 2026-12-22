const peaks = new Map();
// Peaks for a sound, worked out once per address in the browser (the sound is the user's own upload).
export async function loadPeaks(url, Window, bins = 120, read) {
  if (peaks.has(url)) return peaks.get(url);
  const job = (async () => {
    const Context = Window.AudioContext || Window.webkitAudioContext;
    if (!Context) return null;
    const options = { credentials: 'same-origin' };
    const response = await (read ? read(url, options) : Window.fetch(url, options));
    if (!response.ok) return null;
    const context = new Context();
    try {
      const audio = await context.decodeAudioData(await response.arrayBuffer());
      const data = audio.getChannelData(0), size = Math.max(1, Math.floor(data.length / bins)), out = [];
      for (let bin = 0; bin < bins; bin++) {
        let top = 0;
        for (let index = bin * size, end = Math.min(data.length, index + size); index < end; index += 16) top = Math.max(top, Math.abs(data[index]));
        out.push(top);
      }
      const max = Math.max(...out, 0.0001);
      return { values: out.map(value => Math.max(0.06, value / max)), duration: audio.duration };
    } finally { void Promise.resolve(context.close?.()).catch(() => {}); }
  })().catch(() => null);
  if (peaks.size >= 160) peaks.delete(peaks.keys().next().value);
  peaks.set(url, job);
  void job.then(value => { if (!value && peaks.get(url) === job) peaks.delete(url); });
  return job;
}
export function voiceMeter(){
  let meter = null, live = null;
  // The line of light follows the microphone while it records.
  function follow(stream, Window, onLevel) {
    if (live === stream) return;
    quiet();
    const Context = Window?.AudioContext || Window?.webkitAudioContext;
    if (!stream || !Context) return;
    live = stream;
    try {
      const context = new Context(), analyser = context.createAnalyser(), data = new Uint8Array(512);
      analyser.fftSize = 1024; context.createMediaStreamSource(stream).connect(analyser);
      let frame = 0;
      const tick = () => {
        analyser.getByteTimeDomainData(data);
        let sum = 0; for (const value of data) { const centred = (value - 128) / 128; sum += centred * centred; }
        onLevel(Math.min(1, Math.sqrt(sum / data.length) * 5));
        frame = Window.requestAnimationFrame(tick);
      };
      tick();
      meter = { stop() { Window.cancelAnimationFrame(frame); void Promise.resolve(context.close?.()).catch(() => {}); } };
    } catch { live = null; meter = null; }
  }
  function quiet() { meter?.stop(); meter = null; live = null; }
  return {follow,quiet};
}
