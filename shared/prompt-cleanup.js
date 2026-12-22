// Adapted from the AWIW PromptCleanup node's normalization pass. Prompt syntax
// and prose punctuation are kept intact; this helper never replaces words.
const INVISIBLE = /[\u00ad\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/u;
const CLOSING = { '(': ')', '[': ']', '{': '}' };

function removeUnreadable(text) {
  return [...text].filter(character => {
    const code = character.codePointAt(0);
    return character !== '\ufffd' && !INVISIBLE.test(character)
      && !(code < 32 && code !== 9 && code !== 10) && !(code >= 127 && code <= 159)
      && !(code >= 0xd800 && code <= 0xdfff) && !(code >= 0xfdd0 && code <= 0xfdef)
      && (code & 0xffff) !== 0xfffe && (code & 0xffff) !== 0xffff;
  }).join('');
}

function quotedEnd(text, start) {
  const quote = text[start];
  for (let index = start + 1; index < text.length; index++) {
    if (text[index] === '\\') { index++; continue; }
    if (text[index] === quote) return index + 1;
    if (text[index] === '\n' && quote !== '`') return -1;
  }
  return -1;
}

function bracketEnd(text, start) {
  const stack = [CLOSING[text[start]]];
  for (let index = start + 1; index < text.length; index++) {
    const character = text[index];
    if (character === '\\') { index++; continue; }
    if (character === '"' || character === '`') {
      const end = quotedEnd(text, index); if (end !== -1) { index = end - 1; continue; }
    }
    if (CLOSING[character]) stack.push(CLOSING[character]);
    else if (character === stack.at(-1)) { stack.pop(); if (!stack.length) return index + 1; }
  }
  return -1;
}

function protectSyntax(text) {
  let marker = '\ue000AWIW_PROMPT_';
  while (text.includes(marker)) marker += '_';
  const saved = [], save = value => marker + (saved.push(value) - 1) + '\ue001';
  let masked = '';
  for (let index = 0; index < text.length;) {
    const character = text[index]; let end = -1;
    if (character === '\\' && /[()[\]{}<>,.;:!?"'`\\]/.test(text[index + 1] || '')) end = index + 2;
    else if (CLOSING[character]) { end = bracketEnd(text, index); if (end === -1) end = text.length; }
    else if (character === '"' || character === '`' || character === "'" && (index === 0 || /[\s,([{]/.test(text[index - 1]))) end = quotedEnd(text, index);
    else if (character === '<' && /^<[a-z][\w-]*:/i.test(text.slice(index))) {
      const close = text.indexOf('>', index + 1); if (close !== -1) end = close + 1;
    } else if (index === 0 || /[\s,]/.test(text[index - 1])) {
      const reference = /^(?:embedding:(?:"[^"\n]*"|'[^'\n]*'|[^\s,]+)|https?:\/\/[^\s]+)/i.exec(text.slice(index));
      if (reference) end = index + reference[0].length;
    }
    if (end > index) { masked += save(text.slice(index, end)); index = end; }
    else { masked += character; index++; }
  }
  // Numeric commas are content (1,000 or 1024,1024), not empty tag separators.
  masked = masked.replace(/(?<=\d),(?=\d)/g, () => save(','));
  return { masked, restore: value => value.replace(new RegExp(marker + '(\\d+)\ue001', 'g'), (_, index) => saved[Number(index)]) };
}

const collapseBlankLines = text => text.replace(/\n(?:[^\S\n]*\n){2,}/g, '\n\n');

/**
 * Clean pasted prompt separators. The default preserves paragraph layout;
 * comma/space join unprotected lines. Protected prompt expressions keep their
 * internal punctuation and spacing. Returns a new string; no state or IO.
 */
export function cleanupPrompt(text, {
  newlineMode = 'keep', normalizeSpaces = true, cleanCommas = true,
  removeInvisible = true, unicodeForm = 'NFC', trimEdges = true, cleanStrayPeriods = true,
} = {}) {
  if (typeof text !== 'string') throw new TypeError('Prompt text must be a string.');
  if (!['keep', 'comma', 'space'].includes(newlineMode)) throw new RangeError('Unknown prompt newline mode.');
  if (!['NFC', 'NFKC', 'off'].includes(unicodeForm)) throw new RangeError('Unknown prompt Unicode form.');
  let result = text.replace(/\r\n?|\u0085|\u2028|\u2029/g, '\n');
  if (removeInvisible) result = removeUnreadable(result);
  if (unicodeForm !== 'off') result = result.normalize(unicodeForm);
  const protectedText = protectSyntax(result); result = protectedText.masked;
  if (cleanStrayPeriods) result = result.split('\n').map(line => line.split(',').filter(part => part.trim() !== '.').join(',')).join('\n');
  result = newlineMode === 'keep' ? collapseBlankLines(result) : result.replace(/(?:[^\S\n]*\n)+[^\S\n]*/g, newlineMode === 'comma' ? ', ' : ' ');
  if (normalizeSpaces) {
    result = result.replace(/[^\S\n]+/g, ' ');
    if (newlineMode === 'keep') result = result.replace(/ *\n */g, '\n');
    result = result.replace(/ +([,;:!?%]|\.(?!\d))/g, '$1');
  }
  // Joined prose and tag fragments can leave two separators ("scene., tag").
  // Keep the sentence stop; ellipses and isolated dots are separate cases.
  if (cleanCommas) result = result.replace(/(?<=[^\s.,])\.(?:[^\S\n]*,)+[^\S\n]*/g, (match, offset, source) => {
    const next = source[offset + match.length];
    return next && next !== '\n' ? '. ' : '.';
  });
  if (cleanCommas) result = result.split('\n').map(line => line.replace(/[^\S\n]*,[^\S\n]*/g, ',').replace(/,+/g, ',').replace(/^,+|,+$/g, '').replaceAll(',', ', ')).join('\n');
  if (newlineMode === 'keep') result = collapseBlankLines(result);
  if (trimEdges) result = result.trim();
  return protectedText.restore(result);
}
