const clamp = (value, length) => Math.max(0, Math.min(length, Number.isFinite(Number(value)) ? Math.trunc(Number(value)) : 0));
const lineMarker = /^(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+)/;

function webLink(value) {
  const raw = String(value ?? '').trim();
  try {
    const url = new URL(raw);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return null;
    return url.href.replaceAll('(', '%28').replaceAll(')', '%29');
  } catch { return null; }
}

// Pure textarea edits: callers retain focus/scroll and restore the returned selection.
// An unknown action or invalid explicit link URL leaves the document unchanged.
export function applyArticleFormat(value, selectionStart, selectionEnd, action, options = {}) {
  const text = String(value ?? '');
  let start = clamp(selectionStart, text.length), end = clamp(selectionEnd, text.length);
  if (start > end) [start, end] = [end, start];
  const unchanged = () => ({ text, selectionStart: start, selectionEnd: end });
  const replace = (from, to, insert, selectedFrom = 0, selectedTo = insert.length) => ({
    text: text.slice(0, from) + insert + text.slice(to),
    selectionStart: from + selectedFrom,
    selectionEnd: from + selectedTo,
  });

  function wrap(marker, placeholder) {
    let from = start, to = end;
    // Keep surrounding whitespace outside inline formatting.
    if (to > from) {
      const selected = text.slice(from, to), leading = selected.match(/^\s*/)[0].length;
      from += leading;
      to = Math.max(from, to - selected.match(/\s*$/)[0].length);
    }
    const selected = text.slice(from, to);
    // Inline marks belong to text lines, including when a range spans several
    // paragraphs. Avoid creating Markdown delimiters across blank blocks.
    if (selected.includes('\n')) {
      const replacement = selected.split('\n').map(line => line.trim() ? applyArticleFormat(line, 0, line.length, action).text : line).join('\n');
      return replace(from, to, replacement);
    }
    const runBefore = text.slice(0, from).match(/\*+$/)?.[0].length || 0;
    const runAfter = text.slice(to).match(/^\*+/)?.[0].length || 0;
    const surrounded = text.slice(from - marker.length, from) === marker && text.slice(to, to + marker.length) === marker;
    // A single asterisk inside **bold** is not an italic delimiter.
    if (surrounded && (marker !== '*' || (runBefore % 2 && runAfter % 2))) {
      return replace(from - marker.length, to + marker.length, selected);
    }
    if (selected.length > marker.length * 2 && selected.startsWith(marker) && selected.endsWith(marker) &&
        (marker !== '*' || (!selected.startsWith('**') && !selected.endsWith('**')) || (selected.startsWith('***') && selected.endsWith('***')))) {
      return replace(from, to, selected.slice(marker.length, -marker.length));
    }
    const body = selected || placeholder;
    return replace(from, to, marker + body + marker, marker.length, marker.length + body.length);
  }

  function editLines(kind) {
    const first = start === 0 ? 0 : text.lastIndexOf('\n', start - 1) + 1;
    // Selecting through a newline does not format the following unselected line.
    const lastPosition = end > start && text[end - 1] === '\n' ? end - 1 : end;
    const next = text.indexOf('\n', lastPosition), last = next < 0 ? text.length : next;
    const lines = text.slice(first, last).split('\n');
    const matches = line => kind === 'quote' ? /^>\s?/.test(line) : kind === 'bullet-list' ? /^[-*+]\s+/.test(line) : kind === 'numbered-list' ? /^\d+[.)]\s+/.test(line) : new RegExp(`^#{${kind.slice(1)}}\\s+`).test(line);
    const nonempty = lines.filter(line => line.trim());
    const remove = kind === 'paragraph' || (nonempty.length > 0 && nonempty.every(matches));
    let counter = 0, oldOffset = first, newOffset = first;
    const edits = lines.map(line => {
      const oldPrefix = line.match(kind === 'quote' ? /^>\s?/ : lineMarker)?.[0] || '';
      const content = line.slice(oldPrefix.length);
      const empty = lines.length > 1 && !line.trim();
      const prefix = remove ? '' : kind === 'quote' ? '> ' : kind === 'bullet-list' ? '- ' : kind === 'numbered-list' ? `${empty ? counter : ++counter}. ` : '#'.repeat(Number(kind.slice(1))) + ' ';
      const actualPrefix = empty && kind !== 'quote' ? '' : prefix;
      const body = lines.length === 1 && !content && !remove ? (kind.startsWith('h') ? 'Heading' : kind === 'quote' ? 'Quote' : 'List item') : content;
      const entry = { oldOffset, newOffset, oldPrefix: oldPrefix.length, prefix: actualPrefix.length, oldLength: line.length, newLength: actualPrefix.length + body.length, value: actualPrefix + body };
      oldOffset += line.length + 1;
      newOffset += entry.value.length + 1;
      return entry;
    });
    const inserted = edits.map(edit => edit.value).join('\n');
    if (start === end && lines.length === 1 && !lines[0]) return replace(first, last, inserted, edits[0].prefix, inserted.length);
    const map = point => {
      const edit = edits.find(item => point <= item.oldOffset + item.oldLength) || edits.at(-1);
      if (point > last) return point + inserted.length - (last - first);
      return edit.newOffset + edit.prefix + Math.max(0, Math.min(edit.newLength - edit.prefix, point - edit.oldOffset - edit.oldPrefix));
    };
    return { text: text.slice(0, first) + inserted + text.slice(last), selectionStart: map(start), selectionEnd: map(end) };
  }

  function block(content, editableFrom, editableTo) {
    const before = text.slice(0, start), after = text.slice(end);
    const leading = !before || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
    const trailing = after.startsWith('\n\n') ? '' : after.startsWith('\n') ? '\n' : '\n\n';
    const replacement = leading + content + trailing;
    return replace(start, end, replacement, editableFrom === null ? replacement.length : leading.length + editableFrom, editableTo === null ? replacement.length : leading.length + editableTo);
  }

  function currentLink() {
    const expression = /(?<!!)\[((?:\\.|[^\]\\\n])*)\]\((https?:\/\/[^\s)]*)\)/g;
    for (const match of text.matchAll(expression)) {
      const from = match.index, to = from + match[0].length;
      if (start >= from && end <= to) return { from, to, label: match[1] };
    }
    return null;
  }

  switch (action) {
    case 'bold': return wrap('**', 'bold text');
    case 'italic': return wrap('*', 'italic text');
    case 'strike': return wrap('~~', 'text');
    case 'h1': case 'h2': case 'h3': case 'paragraph':
    case 'quote': case 'bullet-list': case 'numbered-list': return editLines(action);
    case 'inline-code': {
      const selected = text.slice(start, end);
      const before = text.slice(0, start).match(/(`+) ?$/), after = text.slice(end).match(/^ ?(`+)/);
      if (before && after && before[1] === after[1]) return replace(start - before[0].length, end + after[0].length, selected);
      const included = selected.match(/^(`+)([\s\S]+?)\1$/);
      if (included) return replace(start, end, included[2].replace(/^ (.*) $/s, '$1'));
      const body = selected || 'code';
      const marker = '`'.repeat(Array.from(body.matchAll(/`+/g)).reduce((longest, match) => Math.max(longest, match[0].length), 0) + 1);
      const padding = body.startsWith('`') || body.endsWith('`') || (body.startsWith(' ') && body.endsWith(' ') && body.trim()) ? ' ' : '';
      return replace(start, end, marker + padding + body + padding + marker, marker.length + padding.length, marker.length + padding.length + body.length);
    }
    case 'code-block': {
      const body = text.slice(start, end) || 'code';
      const before = text.slice(0, start).match(/(^|\n)(`{3,})[^\n]*\n$/), after = text.slice(end).match(/^\n(`{3,})(?=\n|$)/);
      if (before && after && before[2] === after[1]) return replace(start - before[0].length + before[1].length, end + after[0].length, body);
      const included = body.match(/^(`{3,})[^\n]*\n([\s\S]*?)\n\1$/);
      if (included) return replace(start, end, included[2]);
      const fence = '`'.repeat(Array.from(body.matchAll(/`+/g)).reduce((longest, match) => Math.max(longest, match[0].length), 2) + 1);
      const language = /^[a-zA-Z0-9_+-]{1,30}$/.test(options.language || '') ? options.language : '';
      const opening = fence + language + '\n';
      return block(opening + body + '\n' + fence, opening.length, opening.length + body.length);
    }
    case 'horizontal-rule': return block('---', null, null);
    case 'link': {
      const existing = currentLink(), explicit = Object.hasOwn(options, 'url');
      const url = explicit ? webLink(options.url) : 'https://';
      if (!url) return unchanged();
      const label = existing ? existing.label.replace(/\\([\[\]])/g, '$1') : text.slice(start, end) || String(options.label || 'link text');
      const from = existing?.from ?? start, to = existing?.to ?? end;
      const escapedLabel = label.replace(/([\[\]])/g, '\\$1');
      const insert = `[${escapedLabel}](${url})`;
      return replace(from, to, insert, explicit ? 1 : escapedLabel.length + 3, explicit ? 1 + escapedLabel.length : insert.length - 1);
    }
    case 'unlink': {
      const existing = currentLink();
      return existing ? replace(existing.from, existing.to, existing.label.replace(/\\([\[\]])/g, '$1')) : unchanged();
    }
    default: return unchanged();
  }
}
