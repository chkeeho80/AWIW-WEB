import { spawn } from 'node:child_process';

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
// The first thirty seconds of a sound file, mono at 16 kHz, measured.
export function soundFlatness(ffmpegPath, input, signal) { return new Promise((resolve, reject) => {
  const child = spawn(ffmpegPath, ['-v', 'error', '-t', '30', '-i', input, '-ac', '1', '-ar', '16000', '-f', 's16le', '-'], { signal }), parts = [];
  child.stdout.on('data', part => parts.push(part)); child.on('error', reject);
  child.on('close', code => { if (code !== 0) return reject(new Error('The sound could not be read.')); const bytes = Buffer.concat(parts), samples = new Float64Array(Math.floor(bytes.length / 2)); for (let i = 0; i < samples.length; i += 1) samples[i] = bytes.readInt16LE(i * 2) / 32768; resolve(flatnessOf(samples)); }); }); }
