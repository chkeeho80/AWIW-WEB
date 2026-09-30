// An editable writing aid, not a prediction from YuE2. Phrasing, repeats and
// instrumental passages vary between generations. Keep a range and extra room
// for the ending instead of asking the model to hit an exact song length.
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

export function estimateMusicDuration({lyrics = '', style = '', limits} = {}) {
  if (typeof lyrics !== 'string' || typeof style !== 'string') return null;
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
  const explicitTempo = matches.length === 1, bpm = explicitTempo ? matches[0] : 100;
  const rhythmic = /\b(?:rap|hip[ -]?hop)\b/i.test(style);
  const unitsPerBeat = rhythmic ? 3 : 1.5, minimumBeats = rhythmic ? 4 : 8;
  const lyricBeats = sung.reduce((sum, section) => sum + section.lines.reduce((beats, units) => beats + Math.max(minimumBeats, roundUp(units / unitsPerBeat, 4)), 0), 0);
  const instrumentalBeats = 48 + Math.max(0, sung.length - 1) * 8 + sections.filter(section => section.instrumental && !section.lines.length).length * 16;
  const nominal = (lyricBeats + instrumentalBeats) * 60 / bpm;
  const minSeconds = Math.max(15, roundUp(nominal * .8));
  const maxSeconds = roundUp(nominal * 1.4);
  const requested = Math.max(120, roundUp(maxSeconds + Math.max(30, maxSeconds * .2)));
  const limitMin = Number.isFinite(limits?.min) && limits.min > 0 ? limits.min : .04;
  const limitMax = Number.isFinite(limits?.max) && limits.max >= limitMin ? Math.min(900, limits.max) : 900;
  const recommendedSeconds = Math.max(Math.min(limitMin, limitMax), Math.min(limitMax, requested));
  return {minSeconds, maxSeconds, recommendedSeconds, requestedSeconds:requested, capped:recommendedSeconds < requested, bpm, explicitTempo, lineCount};
}
