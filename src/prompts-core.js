// Prompt text checks shared by the local writing AI and its screen.
const PROMPT_TEXT_LIMIT = 262144;
const uid = () => globalThis.crypto.randomUUID();
const emptyParsed = format => ({ format, units: [], boundaries: [''], diagnostics: [] });
export function parsePrompt(text, format = 'natural') {
  if (typeof text !== 'string' || text.length > PROMPT_TEXT_LIMIT || text.includes('\0')) throw new Error('Invalid prompt text.');
  if (!text) return emptyParsed(format);
  const unit = (value, kind = 'text') => ({ id: uid(), text: value, kind, enabled: true, provenance: null });
  if (format !== 'tags') return { format: 'natural', units: [unit(text)], boundaries: ['', ''], diagnostics: [] };
  const closes = { '(': ')', '[': ']', '{': '}', '<': '>' }, stack = [], commas = [];
  let quote = '', slashes = 0, safe = true;
  for (let i = 0; i < text.length; i++) {
    const c = text[i], escaped = slashes % 2 === 1;
    if (quote) { if (c === quote && !escaped) quote = ''; }
    else if (!escaped && (c === '"' || (c === "'" && !/[\p{L}\p{N}]/u.test(text[i - 1] || '')))) quote = c;
    else if (!escaped && closes[c]) stack.push(closes[c]);
    else if (!escaped && ')]}>'.includes(c)) { if (stack.pop() !== c) { safe = false; break; } }
    else if (!escaped && c === ',' && !stack.length) commas.push(i);
    slashes = c === '\\' ? slashes + 1 : 0;
  }
  if (!safe || quote || stack.length) return { format, units: [unit(text, 'raw')], boundaries: ['', ''], diagnostics: ['ambiguous'] };
  const units = [], boundaries = []; let start = 0, previous = 0, empty = false;
  for (const end of [...commas, text.length]) {
    const segment = text.slice(start, end), trimmed = segment.trim();
    if (trimmed) {
      const begin = start + segment.indexOf(trimmed);
      boundaries.push(text.slice(previous, begin)); units.push(unit(trimmed, 'tag')); previous = begin + trimmed.length;
    } else empty = true;
    start = end + 1;
  }
  boundaries.push(text.slice(previous));
  if (units.length > 10000) throw new Error('Too many prompt units.');
  return { format, units, boundaries, diagnostics: empty ? ['emptySegments'] : [] };
}
