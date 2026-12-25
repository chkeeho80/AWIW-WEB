const heard = new Map();
// What is drawn of a sound, worked out once per address in the browser (the sound is the person's own).
/** @returns {Promise<{ points: number[][], pitch: number, duration: number } | null>} */
export function loadVoiceShape(url, Window, read) {
  if (heard.has(url)) return heard.get(url);
  const job = (async () => {
    const Context = Window.AudioContext || Window.webkitAudioContext;
    if (!Context) return null;
    const options = { credentials: 'same-origin' };
    const response = await (read ? read(url, options) : Window.fetch(url, options));
    if (!response.ok) return null;
    const context = new Context();
    try { const audio = await context.decodeAudioData(await response.arrayBuffer()); return voiceShape(audio.getChannelData(0), audio.sampleRate, audio.duration); }
    finally { void Promise.resolve(context.close?.()).catch(() => {}); }
  })().catch(() => null);
  if (heard.size >= 160) heard.delete(heard.keys().next().value);
  heard.set(url, job);
  void job.then(value => { if (!value && heard.get(url) === job) heard.delete(url); });
  return job;
}
// How a voice rises and falls: every 20 ms (further apart in a sound longer than a minute, so that reading it stays quick) its height in hertz (0 while nothing is voiced) and how loud it is.
const STEP = 0.02;
export function voiceShape(samples, rate, duration = samples.length / rate) {
  const every = Math.max(1, Math.round(rate / 8000)), low = rate / every, data = new Float32Array(Math.floor(samples.length / every));
  for (let i = 0; i < data.length; i++) { let sum = 0; for (let j = 0; j < every; j++) sum += samples[i * every + j]; data[i] = sum / every; }
  const hop = Math.round(low * Math.max(STEP, duration / 3000)), size = Math.round(low * 0.04), short = Math.floor(low / 480), long = Math.ceil(low / 65), points = [];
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
