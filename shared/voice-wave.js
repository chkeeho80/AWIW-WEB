const heard = new Map();
// What is drawn of a sound, worked out once per address in the browser (the sound is the person's own).
function hear(kind, url, Window, read, work) {
  const key = kind + ' ' + url;
  if (heard.has(key)) return heard.get(key);
  const job = (async () => {
    const Context = Window.AudioContext || Window.webkitAudioContext;
    if (!Context) return null;
    const options = { credentials: 'same-origin' };
    const response = await (read ? read(url, options) : Window.fetch(url, options));
    if (!response.ok) return null;
    const context = new Context();
    try { return work(await context.decodeAudioData(await response.arrayBuffer())); }
    finally { void Promise.resolve(context.close?.()).catch(() => {}); }
  })().catch(() => null);
  if (heard.size >= 160) heard.delete(heard.keys().next().value);
  heard.set(key, job);
  void job.then(value => { if (!value && heard.get(key) === job) heard.delete(key); });
  return job;
}
export const loadPeaks = (url, Window, bins = 120, read) => hear('peaks' + bins, url, Window, read, audio => {
  const data = audio.getChannelData(0), size = Math.max(1, Math.floor(data.length / bins)), out = [];
  for (let bin = 0; bin < bins; bin++) {
    let top = 0;
    for (let index = bin * size, end = Math.min(data.length, index + size); index < end; index += 16) top = Math.max(top, Math.abs(data[index]));
    out.push(top);
  }
  const max = Math.max(...out, 0.0001);
  return { values: out.map(value => Math.max(0.06, value / max)), duration: audio.duration };
});
// How a voice rises and falls: every 20 ms its height in hertz (0 while nothing is voiced) and how loud it is.
const STEP = 0.02;
export function voiceShape(samples, rate, duration = samples.length / rate) {
  const every = Math.max(1, Math.round(rate / 8000)), low = rate / every, data = new Float32Array(Math.floor(samples.length / every));
  for (let i = 0; i < data.length; i++) { let sum = 0; for (let j = 0; j < every; j++) sum += samples[i * every + j]; data[i] = sum / every; }
  const hop = Math.round(low * STEP), size = Math.round(low * 0.04), short = Math.floor(low / 480), long = Math.ceil(low / 65), points = [];
  for (let at = 0; at + size + long < data.length; at += hop) {
    let own = 0; for (let i = 0; i < size; i++) own += data[at + i] ** 2;
    const loud = Math.sqrt(own / size);
    let best = 0, lag = 0; const match = [];
    if (loud > 0.006) for (let step = short; step <= long; step++) {
      let sum = 0, other = 0;
      for (let i = 0; i < size; i++) { sum += data[at + i] * data[at + i + step]; other += data[at + i + step] ** 2; }
      match[step] = sum / Math.sqrt(own * other + 1e-9); if (match[step] > best) best = match[step];
    }
    // The first peak nearly as good as the best one: a whole number of periods later matches just as well.
    if (best > 0.55) for (let step = short + 1; step < long; step++) if (match[step] > best * 0.9 && match[step] >= match[step - 1] && match[step] >= match[step + 1]) { lag = step; break; }
    points.push([lag ? low / lag : 0, loud]);
  }
  const top = Math.max(...points.map(point => point[1]), 0.0001), voiced = points.map(point => point[0]).filter(Boolean).sort((a, b) => a - b);
  return { points: points.map(([hz, loud]) => [hz, loud / top]), pitch: voiced[voiced.length >> 1] || 160, duration };
}
/** @returns {Promise<{ points: number[][], pitch: number, duration: number } | null>} */
export const loadVoiceShape = (url, Window, read) => hear('voice', url, Window, read, audio => voiceShape(audio.getChannelData(0), audio.sampleRate, audio.duration));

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
