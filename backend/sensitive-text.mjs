const REDACTIONS = [
  [/(["']?(?:api[_-]?key|authorization|password|access[_-]?token|token|secret)["']?\s*[:=]\s*)(["'])[^"']*\2/gi, prefix => prefix + '[redacted]'],
  [/(--(?:token|api[_-]?key|password|secret)\s+)(?:"[^"]*"|'[^']*'|\S+)/gi, prefix => prefix + '[redacted]'],
  [/\bBearer\s+[^\s]+/gi, () => 'Bearer [redacted]'],
  [/([?&](?:token|api[_-]?key|key|secret)=)[^&\s]+/gi, prefix => prefix + '[redacted]'],
  [/(\b(?:api[_-]?key|authorization|password|access[_-]?token|token|secret)\s*[:=]\s*)[^\s,;]+/gi, prefix => prefix + '[redacted]'],
];

export function redactSensitiveText(value) {
  let text = String(value ?? '');
  for (const [pattern, replacement] of REDACTIONS) text = text.replace(pattern, (match, prefix) => replacement(prefix));
  return text;
}

// Retain ownership of UTF-16 code units while applying the same rules as text
// redaction. A replacement belongs to the entry where its match began; later
// chunks lose the covered text without losing their sequence or timestamp.
function redactStream(entries, indexes) {
  let text = indexes.map(index => entries[index].text).join('');
  let owners = new Uint32Array(text.length), position = 0;
  for (const index of indexes) { owners.fill(index, position, position + entries[index].text.length); position += entries[index].text.length; }
  for (const [pattern, replacement] of REDACTIONS) {
    const segments = []; let previous = 0, length = 0;
    for (const match of text.matchAll(pattern)) {
      if (match.index > previous) { segments.push({ start: previous, end: match.index }); length += match.index - previous; }
      const value = replacement(match[1]); segments.push({ value, owner: owners[match.index] }); length += value.length;
      previous = match.index + match[0].length;
    }
    if (!segments.length) continue;
    if (previous < text.length) { segments.push({ start: previous, end: text.length }); length += text.length - previous; }
    const nextOwners = new Uint32Array(length), parts = []; position = 0;
    for (const segment of segments) {
      if (segment.value !== undefined) { parts.push(segment.value); nextOwners.fill(segment.owner, position, position + segment.value.length); position += segment.value.length; }
      else { parts.push(text.slice(segment.start, segment.end)); nextOwners.set(owners.subarray(segment.start, segment.end), position); position += segment.end - segment.start; }
    }
    text = parts.join(''); owners = nextOwners;
  }
  for (const index of indexes) entries[index].text = '';
  for (let start = 0; start < text.length;) {
    let end = start + 1; while (end < text.length && owners[end] === owners[start]) end++;
    entries[owners[start]].text += text.slice(start, end); start = end;
  }
}

// Apply to the complete bounded retained buffer BEFORE paging or clipping.
// Stream grouping keeps split stdout credentials recognizable when stderr
// chunks are interleaved. This does not read older, discarded log history.
export function redactSensitiveEntries(entries) {
  const result = entries.map(entry => ({ ...entry, text: typeof entry?.text === 'string' ? entry.text : '' }));
  const streams = new Map();
  for (let index = 0; index < result.length; index++) {
    const stream = typeof result[index].stream === 'string' ? result[index].stream : '';
    if (!streams.has(stream)) streams.set(stream, []);
    streams.get(stream).push(index);
  }
  for (const indexes of streams.values()) redactStream(result, indexes);
  return result;
}
