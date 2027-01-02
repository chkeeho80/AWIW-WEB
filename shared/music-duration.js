// An editable writing heuristic, not a measurement from either music model.
// Phrasing, repeats and instrumental passages vary between generations. YuE2
// needs a generous ceiling; ACE Music fills the length it is asked for, so it needs a target near the estimate.
import { ACE_MUSIC, ACE_REPAINT } from './music-engine-drafts.js';
const roundUp = (seconds, step = 15) => Math.ceil(seconds / step) * step;

function syllables(text) {
  const normalized = text.normalize('NFC');
  let units = (normalized.match(/[\uac00-\ud7a3\u3040-\u30ff\u3400-\u9fff]/gu) || []).length;
  const remaining = normalized.replace(/[\uac00-\ud7a3\u3040-\u30ff\u3400-\u9fff]/gu, ' ');
  for (const word of remaining.match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu) || []) {
    if (/^[a-z'’]+$/i.test(word)) {
      const plain = word.toLowerCase().replace(/['’]/g, '');
      let groups = (plain.match(/[aeiouy]+/g) || []).length;
      if (groups > 1 && /[^aeiouy]e$/.test(plain) && !/[^aeiouy]le$/.test(plain)) groups--;
      units += Math.max(1, groups);
    } else {
      // Unknown pronunciations get a coarse allowance rather than disappearing.
      units += Math.max(1, Math.ceil([...word].length / 3));
    }
  }
  return units;
}

export function estimateMusicDuration({lyrics = '', style = '', limits, bpm:requestedBpm, recipeId} = {}) {
  if (typeof lyrics !== 'string' || typeof style !== 'string') return null;
  // Native ACE-Step passes a separate integer tempo. Do not replace an invalid
  // explicit selection with a guessed tempo while the user is editing it.
  const hasRequestedBpm = requestedBpm !== undefined;
  if (hasRequestedBpm && (!Number.isSafeInteger(requestedBpm) || requestedBpm < 10 || requestedBpm > 300)) return null;
  const sections = [{lines:[], instrumental:false}];
  for (const raw of lyrics.split(/\r?\n/)) {
    const line = raw.trim();
    if (/^(?:\[[^\]]+\]\s*)+$/.test(line)) {
      sections.push({lines:[], instrumental:/\b(?:instrumental|interlude|solo|break)\b/i.test(line)});
      continue;
    }
    const words = line.replace(/\[[^\]]*\]/g, '').replace(/<[^>]*>/g, '').trim();
    const units = syllables(words);
    if (units) sections.at(-1).lines.push(units);
  }
  const sung = sections.filter(section => section.lines.length), lineCount = sung.reduce((sum, section) => sum + section.lines.length, 0);
  if (!lineCount) return null;
  const matches = [...style.matchAll(/(?:\b(\d{2,3}(?:\.\d+)?)\s*BPM\b|\bBPM\s*[:=]?\s*(\d{2,3}(?:\.\d+)?))/gi)].map(match => Number(match[1] || match[2])).filter(value => value >= 40 && value <= 240);
  // More than one tempo instruction is ambiguous; do not treat it as measured.
  const explicitTempo = hasRequestedBpm || matches.length === 1;
  const bpm = hasRequestedBpm ? requestedBpm : matches.length === 1 ? matches[0] : 100;
  const rhythmic = /\b(?:rap|hip[ -]?hop)\b/i.test(style);
  const unitsPerBeat = rhythmic ? 3 : 1.5, minimumBeats = rhythmic ? 4 : 8;
  const lyricBeats = sung.reduce((sum, section) => sum + section.lines.reduce((beats, units) => beats + Math.max(minimumBeats, roundUp(units / unitsPerBeat, 4)), 0), 0);
  const instrumentalBeats = 48 + Math.max(0, sung.length - 1) * 8 + sections.filter(section => section.instrumental && !section.lines.length).length * 16;
  const nominal = (lyricBeats + instrumentalBeats) * 60 / bpm;
  const targetLength = recipeId === ACE_MUSIC.id || recipeId === ACE_REPAINT.id;
  const rounding = targetLength ? 5 : 15;
  const minSeconds = Math.max(rounding, roundUp(nominal * .8, rounding));
  const maxSeconds = roundUp(nominal * 1.4, rounding);
  // The nominal estimate already includes instrumental and ending allowances.
  // Do not turn YuE2's extra safety budget into the song length ACE fills.
  const requested = targetLength ? roundUp(nominal, rounding)
    : Math.max(120, roundUp(maxSeconds + Math.max(30, maxSeconds * .2)));
  const defaultLimit = targetLength ? 1000 : 900;
  const limitMin = Number.isFinite(limits?.min) && limits.min > 0 ? limits.min : .04;
  const limitMax = Number.isFinite(limits?.max) && limits.max >= limitMin ? Math.min(defaultLimit, limits.max) : defaultLimit;
  const recommendedSeconds = Math.max(Math.min(limitMin, limitMax), Math.min(limitMax, requested));
  return {minSeconds, maxSeconds, recommendedSeconds, requestedSeconds:requested, capped:recommendedSeconds < requested, bpm, explicitTempo, lineCount};
}

export const tempoPattern = /\b(\d{1,3}(?:\.\d+)?)\s*BPM\b|\bBPM\s*[:=]?\s*(\d{1,3}(?:\.\d+)?)/gi;
/** The one tempo a description states ("72 BPM"); undefined when it states none, or several. */
export function statedTempo(style, limits = {min:10,max:300}) {
  const tempos = [...style.matchAll(tempoPattern)].map(match=>Number(match[1] || match[2]));
  return tempos.length === 1 && Number.isInteger(tempos[0]) && tempos[0] >= limits.min && tempos[0] <= limits.max ? tempos[0] : undefined;
}
