// Beat and section estimates for a finished song, computed in the browser
// from decoded PCM. They guide cuts; they are not lyric or vocal timing.
// Generated songs keep a steady tempo, so one tempo and phase are fitted
// for the whole recording and each beat is nudged to its nearest onset.

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

export function monoSamples(channels) {
  const list = Array.isArray(channels) ? channels : [channels];
  if (list.length === 1) return list[0];
  const out = new Float32Array(list[0].length);
  for (const channel of list) for (let index = 0; index < out.length; index++) out[index] += channel[index] / list.length;
  return out;
}

function downsample(samples, sampleRate, target) {
  const factor = Math.max(1, Math.floor(sampleRate / target)), out = new Float32Array(Math.floor(samples.length / factor));
  for (let index = 0; index < out.length; index++) { let sum = 0; for (let k = 0; k < factor; k++) sum += samples[index * factor + k]; out[index] = sum / factor; }
  return { samples: out, sampleRate: sampleRate / factor };
}

// Log-energy novelty in a full band and a low band (kick and bass).
function onsetEnvelopes(samples, sampleRate, hop) {
  const frames = Math.floor(samples.length / hop), full = new Float32Array(frames), low = new Float32Array(frames), energy = new Float32Array(frames);
  const alpha = Math.exp(-2 * Math.PI * 150 / sampleRate); let lowState = 0, prevFull = 0, prevLow = 0;
  for (let frame = 0; frame < frames; frame++) {
    let e = 0, l = 0;
    for (let k = 0; k < hop; k++) { const x = samples[frame * hop + k]; lowState = alpha * lowState + (1 - alpha) * x; e += x * x; l += lowState * lowState; }
    const logFull = Math.log1p(1000 * e / hop), logLow = Math.log1p(1000 * l / hop);
    full[frame] = Math.max(0, logFull - prevFull); low[frame] = Math.max(0, logLow - prevLow); energy[frame] = Math.sqrt(e / hop);
    prevFull = logFull; prevLow = logLow;
  }
  const detrend = values => { const out = new Float32Array(values.length), w = 16; let sum = 0;
    for (let index = 0; index < values.length; index++) { sum += values[index]; if (index >= w) sum -= values[index - w]; out[index] = Math.max(0, values[index] - sum / Math.min(index + 1, w)); } return out; };
  return { full: detrend(full), low: detrend(low), energy };
}

function tempoLag(envelope, frameRate, { minBpm = 70, maxBpm = 180, bpmHint } = {}) {
  const minLag = Math.floor(60 * frameRate / maxBpm), maxLag = Math.ceil(60 * frameRate / minBpm), scores = [];
  for (let lag = minLag; lag <= maxLag; lag++) {
    let sum = 0; for (let index = lag; index < envelope.length; index++) sum += envelope[index] * envelope[index - lag];
    const bpm = 60 * frameRate / lag, center = bpmHint || 115, prior = Math.exp(-0.5 * (Math.log2(bpm / center) / (bpmHint ? 0.08 : 0.9)) ** 2);
    scores.push({ lag, score: sum / (envelope.length - lag) * prior });
  }
  let best = 0; for (let index = 1; index < scores.length; index++) if (scores[index].score > scores[best].score) best = index;
  const a = scores[best - 1]?.score ?? scores[best].score, b = scores[best].score, c = scores[best + 1]?.score ?? b, denominator = a - 2 * b + c;
  return scores[best].lag + (denominator ? clamp(0.5 * (a - c) / denominator, -0.5, 0.5) : 0);
}

export function analyzeSong(samples, sampleRate, { bpmHint, beatsPerBar = 4, duration } = {}) {
  if (!samples?.length || !(sampleRate > 0)) throw new TypeError('Provide decoded audio samples.');
  const down = downsample(samples, sampleRate, 11025), hop = 128, frameRate = down.sampleRate / hop;
  const { full, low, energy } = onsetEnvelopes(down.samples, down.sampleRate, hop), envelope = full.map((value, index) => value + 1.5 * low[index]);
  const hint = Number.isFinite(bpmHint) && bpmHint >= 40 && bpmHint <= 240 ? bpmHint : undefined;
  const period = tempoLag(envelope, frameRate, { bpmHint: hint }), length = duration ?? samples.length / sampleRate;
  // Phase: the offset whose comb of beats collects the most onset energy.
  let bestOffset = 0, bestScore = -1;
  for (let offset = 0; offset < period; offset += 0.25) {
    let score = 0; for (let position = offset; position < envelope.length; position += period) score += envelope[Math.round(position)] || 0;
    if (score > bestScore) { bestScore = score; bestOffset = offset; }
  }
  const beats = [], window = Math.max(1, Math.round(period * 0.08));
  for (let position = bestOffset; position < envelope.length; position += period) {
    let at = Math.round(position), peak = envelope[at] || 0;
    for (let k = -window; k <= window; k++) { const value = envelope[Math.round(position) + k] || 0; if (value > peak * 1.25) { peak = value; at = Math.round(position) + k; } }
    const time = at / frameRate; if (time < length) beats.push(Number(time.toFixed(4)));
  }
  // Downbeat phase: the beat in each bar with the strongest low-band onset.
  const strength = [];
  for (let phase = 0; phase < beatsPerBar; phase++) { let sum = 0; for (let index = phase; index < beats.length; index += beatsPerBar) sum += low[Math.round(beats[index] * frameRate)] || 0; strength.push(sum); }
  const phase = strength.indexOf(Math.max(...strength)), downbeats = beats.filter((_, index) => index % beatsPerBar === phase);
  // Sections: bars grouped by loudness, cut where four-bar loudness changes.
  const bars = downbeats.map((start, index) => { const end = downbeats[index + 1] ?? length; let sum = 0, count = 0;
    for (let frame = Math.floor(start * frameRate); frame < Math.min(energy.length, end * frameRate); frame++) { sum += energy[frame]; count++; }
    return { start, end, level: count ? sum / count : 0 }; });
  const peakLevel = Math.max(1e-9, ...bars.map(bar => bar.level)), sections = [];
  for (let index = 0; index < bars.length; index += 4) {
    const group = bars.slice(index, index + 4), level = group.reduce((sum, bar) => sum + bar.level, 0) / group.length / peakLevel;
    const kind = level < 0.45 ? 'low' : level < 0.75 ? 'mid' : 'high', previous = sections.at(-1);
    if (previous?.kind === kind) previous.end = group.at(-1).end; else sections.push({ start: group[0].start, end: group.at(-1).end, kind });
  }
  if (sections.length) { sections[0].start = 0; sections.at(-1).end = length; }
  return { bpm: Number((60 * frameRate / period).toFixed(2)), beatsPerBar, beats, downbeats, sections, method: 'onset-autocorrelation-v1' };
}

// Nearest downbeat within a tolerance, for snapping a moved cut.
export function nearestDownbeat(analysis, time, tolerance = Infinity) {
  let best = null; for (const value of analysis?.downbeats || []) if (Math.abs(value - time) <= tolerance && (best === null || Math.abs(value - time) < Math.abs(best - time))) best = value;
  return best;
}

// Loudness per bin for drawing the song's shape on the timeline.
export function songWaveform(samples, bins = 360) {
  const out = new Array(bins).fill(0), size = Math.max(1, Math.floor(samples.length / bins));
  let peak = 0;
  for (let bin = 0; bin < bins; bin++) {
    let sum = 0; const start = bin * size, end = Math.min(samples.length, start + size);
    for (let index = start; index < end; index++) sum += samples[index] * samples[index];
    out[bin] = Math.sqrt(sum / Math.max(1, end - start)); peak = Math.max(peak, out[bin]);
  }
  return out.map(value => peak ? Math.round(value / peak * 100) / 100 : 0);
}
