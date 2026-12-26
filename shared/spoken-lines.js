// The lines a video is asked to speak: what stands in quotes beside a word of speaking, and how the video models read them.
/** ('He says in Korean: "같이 쓰실래요?"' → 같이 쓰실래요?; a quoted sign text is not a line. A sound made with the voice in quotes —
 * 'then laughs softly: "하하"' — is said too.) */
export const SAYS = /\b(?:says?|said|asks?|asked|answers?|answered|repl(?:y|ies|ied)|whispers?|shouts?|murmurs?|mutters?|calls?(?: out)?|speaks?|tells?|adds?|continues?|repeats?|repeated|goes on|mumbl(?:es?|ed|ing)|blurts?(?: out)?|snaps?|admits?|protests?|insists?|interrupts?|responds?|retorts?|stammers?|pleads?|narrat(?:es?|or)|voice-?over|laugh(?:s|ed|ing)?|chuckl(?:es?|ed|ing)|giggl(?:es?|ed|ing)|sigh(?:s|ed|ing)?|exclaim(?:s|ed|ing)?|cheer(?:s|ed|ing)?|sings?|sang|hums?|hummed)\b[^"“”\n]{0,320}["“]([^"“”\n]{1,400})["”]/gi;
/** The language a line is spoken in, as the transcriber names it. */
export const lineLanguage = text => /[가-힯ᄀ-ᇿ㄰-㆏]/.test(text) ? 'Korean' : /[぀-ヿ]/.test(text) ? 'Japanese' : /[一-鿿]/.test(text) ? 'Chinese' : /[A-Za-z]/.test(text) ? 'English' : 'Auto';

// The same in directions written in Korean: the word of speaking comes before the quote, or right after it ("…"라고 말한다).
const KOREAN_SAYS = /(?:(?:말|묻|물|대답|답|속삭|외치|외쳐|소리치|중얼|부르|불러|노래|웃|한숨|대사)[^"“”\n]{0,40})["“]([^"“”\n]{1,400})["”]|["“]([^"“”\n]{1,400})["”](?=\s*(?:이?라고|이?라며|하고|고\s|라\s*말))/g;
const sentence = /[.!?。\n]\s|["”]\s/g;

/** The words with each line marked the way the video models read speech — (S1) … <d>[Korean] …</d> — and who says each line, as a
 * place in `names`: the one named nearest before it in its sentence, else whoever was named or spoke last.
 * @param {string} text @param {string[]} [names] */
export function spoken(text, names = []) {
  const from = String(text || ''), found = [];
  for (const pattern of [SAYS, KOREAN_SAYS]) for (const match of from.matchAll(pattern)) {
    const line = match[1] ?? match[2], quote = match.index + match[0].lastIndexOf(line) - 1;
    if (!found.some(row => row.quote === quote)) found.push({ quote, line: line.trim(), end: quote + line.length + 2 });
  }
  found.sort((a, b) => a.quote - b.quote);
  const order = []; let last = 0, out = '', at = 0;
  for (const row of found) {
    const before = from.slice(0, row.quote), start = Math.max(0, ...[...before.matchAll(sentence)].map(match => match.index + match[0].length));
    const named = part => names.map((name, who) => ({ who, at: name ? part.toLowerCase().indexOf(name.toLowerCase()) : -1 })).filter(one => one.at >= 0).sort((a, b) => a.at - b.at);
    const later = names.map((name, who) => ({ who, at: name ? before.toLowerCase().lastIndexOf(name.toLowerCase()) : -1 })).filter(one => one.at >= at).sort((a, b) => b.at - a.at);
    row.who = named(before.slice(start))[0]?.who ?? later[0]?.who ?? last; last = row.who; if (!order.includes(row.who)) order.push(row.who);
    out += `${from.slice(at, row.quote)}(S${order.indexOf(row.who) + 1}) <d>[${lineLanguage(row.line)}] ${row.line}</d>`; at = row.end;
  }
  return { text: out + from.slice(at), lines: found.map(({ line, who }) => ({ line, who })), speakers: order };
}

/** Whether Korean is among these words. */
export const needsEnglish = words => /[가-힣]/.test(words);
/** What stays exactly as it is when words are put into English: the lines spoken, what is written in quotes, and the marks that count what goes in. */
export const KEPT_WORDS = /(?:\(S\d+\)\s*)?<d>[\s\S]*?<\/d>|\(S\d+\)|<(?:Image|Video|Audio) \d+>|"[^"\n]{1,400}"|“[^”\n]{1,400}”/g;
/** Whether words will be put into English on their way: something besides those is Korean. */
export const goesInEnglish = words => needsEnglish(words.replace(KEPT_WORDS, ''));
