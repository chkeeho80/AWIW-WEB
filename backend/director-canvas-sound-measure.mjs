import { soundSamples } from './director-canvas-join.mjs';

// How much a sound is like noise (rain, wind, a street) and not like music: the spectral flatness of its frames — the geometric
// mean of the power over the arithmetic mean, 100 Hz to 7 kHz — taken at the median. Measured on the music a music model made
// when asked for rain (notes held in bars, silence between): 0.016; on rain made of filtered noise: 0.35. Below 0.05 it is music.
export const SOUND_MUSIC_BELOW = 0.05;
function fft(re, im) { const n = re.length;
  for (let i = 1, j = 0; i < n; i += 1) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) { const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let k = 0; k < len / 2; k += 1) { const a = i + k, b = a + len / 2, tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr; re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti; const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr; } } } }
export function flatnessOf(samples, rate = 16000) { const N = 1024, lo = Math.round(100 * N / rate), hi = Math.round(7000 * N / rate), win = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1))), values = [];
  for (let start = 0; start + N <= samples.length; start += N) { const re = new Float64Array(N), im = new Float64Array(N); let energy = 0; for (let i = 0; i < N; i += 1) { re[i] = samples[start + i] * win[i]; energy += re[i] * re[i]; } if (energy < 1e-7) continue;
    fft(re, im); let logs = 0, sum = 0; for (let k = lo; k < hi; k += 1) { const p = re[k] * re[k] + im[k] * im[k] + 1e-12; logs += Math.log(p); sum += p; } const n = hi - lo; values.push(Math.exp(logs / n) / (sum / n)); }
  if (!values.length) return null; values.sort((a, b) => a - b); return Math.round(values[Math.floor(values.length / 2)] * 1000) / 1000; }
/** How loud a sound is along its length (dB, a quarter second at a time), where it is nearly silent for two seconds or more, and
 *  where an even sound stops all at once — a cut from a loud place to a still one, a sound that ends too early. */
export function soundCourse(samples, rate = 16000) {
  const size = Math.round(rate / 4), steps = [], db = power => Math.round(10 * Math.log10(power + 1e-9)), mean = rows => rows.reduce((sum, value) => sum + value, 0) / (rows.length || 1);
  for (let start = 0; start + size / 2 <= samples.length; start += size) { const part = samples.subarray(start, start + size); let sum = 0; for (const value of part) sum += value * value; steps.push(sum / part.length); }
  const levels = steps.map(db), loud = [...levels].sort((a, b) => a - b)[Math.floor(levels.length * 0.9)] ?? -90, still = Math.min(-40, loud - 25), quiet = [], drops = [], each = Math.max(1, Math.ceil(levels.length / 240));
  for (let from = 0, at = 0; at <= levels.length; at += 1) if (!(levels[at] < still)) { if (at - from >= 8) quiet.push([from / 4, at / 4]); from = at + 1; }
  for (let at = 8; at + 8 <= levels.length; at += 1) { const before = levels.slice(at - 8, at), after = levels.slice(at, at + 8), from = mean(before), to = mean(after);
    if (from - to >= 10 && Math.max(...before) - Math.min(...before) <= 10 && levels[at - 1] - levels[at] >= 8) { drops.push({ at: at / 4, from: Math.round(from), to: Math.round(to) }); at += 8; } }
  return { seconds: Math.round(samples.length / rate * 10) / 10, every: each, levels: Array.from({ length: Math.ceil(steps.length / 4 / each) }, (_, index) => db(mean(steps.slice(index * 4 * each, (index + 1) * 4 * each)))), quiet, drops };
}
// The first thirty seconds of a sound file, mono at 16 kHz, measured.
export const soundFlatness = async (ffmpegPath, input, signal) => flatnessOf(await soundSamples(ffmpegPath, input, 16000, { signal, seconds: 30 }));
