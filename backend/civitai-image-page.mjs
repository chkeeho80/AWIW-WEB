// The public Images JSON sometimes omits links present in the visible image
// page. Read only the list immediately following its Resources used heading;
// other model links (recommendations, prompts and script payloads) are not proof.
const voidTags = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
const ignoredTags = new Set(['script', 'style', 'iframe', 'object', 'svg', 'noscript', 'template']);
const headingTags = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p']);
const decode = value => value.replace(/&(?:amp|quot|apos|lt|gt|nbsp|#\d+|#x[a-f\d]+);/gi, entity => {
  const named = { '&amp;': '&', '&quot;': '"', '&apos;': "'", '&lt;': '<', '&gt;': '>', '&nbsp;': ' ' };
  if (named[entity.toLowerCase()]) return named[entity.toLowerCase()];
  const code = entity[2].toLowerCase() === 'x' ? parseInt(entity.slice(3, -1), 16) : Number(entity.slice(2, -1));
  return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
});
const same = (left, right) => left?.length === right?.length && left.every((value, index) => value === right[index]);
function* htmlTokens(html) {
  let offset = 0;
  while (offset < html.length) {
    if (html[offset] !== '<') { const end = html.indexOf('<', offset); yield html.slice(offset, end < 0 ? html.length : end); offset = end < 0 ? html.length : end; continue; }
    if (html.startsWith('<!--', offset)) { const end = html.indexOf('-->', offset + 4); if (end < 0) return; yield html.slice(offset, end + 3); offset = end + 3; continue; }
    if (!/^<\/?[a-zA-Z]|^<!/.test(html.slice(offset, offset + 3))) { yield '<'; offset++; continue; }
    let quote = '', end = offset + 1;
    for (; end < html.length; end++) {
      const char = html[end];
      if (quote) { if (char === quote) quote = ''; }
      else if (char === '"' || char === "'") quote = char;
      else if (char === '>' || char === '<') break;
    }
    if (end === html.length) return;
    if (html[end] === '<') { yield '<'; offset++; continue; }
    const source = html.slice(offset, end + 1); yield source; offset = end + 1;
    const raw = source.match(/^<(script|style|iframe)(?:\s|>)/i);
    if (raw) {
      const closing = new RegExp('</' + raw[1] + '\\s*>', 'ig'); closing.lastIndex = offset; const match = closing.exec(html);
      if (!match) return;
      // Raw script/style text is not tokenized as markup, even when it embeds
      // a serialized fragment containing unmatched tags or attribute quotes.
      yield match[0]; offset = closing.lastIndex;
    }
  }
}
function attributes(source) {
  const attrs = new Map();
  for (const match of source.matchAll(/([^\s=<>/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
    const key = match[1].toLowerCase(); if (!attrs.has(key)) attrs.set(key, decode(match[2] ?? match[3] ?? match[4] ?? ''));
  }
  return attrs;
}
function modelReference(href) {
  try {
    if (!href || /[\u0000-\u0020\u007f\\]/.test(href)) return null;
    const url = new URL(href, 'https://civitai.com'), match = url.pathname.match(/^\/models\/([1-9]\d*)(?:\/[^/]*)?\/?$/);
    if (url.protocol !== 'https:' || !['civitai.com', 'www.civitai.com'].includes(url.hostname) || url.username || url.password || url.port || url.hash || !match) return null;
    const versions = url.searchParams.getAll('modelVersionId'), value = versions[0];
    if (versions.length !== 1 || !/^[1-9]\d*$/.test(value)) return null;
    const modelId = Number(match[1]), versionId = Number(value);
    return Number.isSafeInteger(modelId) && Number.isSafeInteger(versionId) ? { modelId, versionId } : null;
  } catch { return null; }
}
export function parseCivitaiImageResources(html) {
  if (typeof html !== 'string' || html.length > 2 * 1024 * 1024) throw new Error('The public image page is too large or invalid.');
  const open = [], found = new Map(); let ignoredDepth = 0, ignoredCount = 0, heading = null, pending = null, listDepth = 0;
  // Quoted attribute values may include '>'; comments and raw script contents
  // never become visible heading text or resource links.
  for (const source of htmlTokens(html)) {
    if (source.startsWith('<!--') || source.startsWith('<!')) continue;
    if (source[0] !== '<') {
      if (ignoredDepth || listDepth) continue;
      if (heading) heading.text += decode(source);
      else if (pending && source.trim()) pending = null;
      continue;
    }
    const match = source.match(/^<(\/)?([\w:-]+)([\s\S]*?)>$/); if (!match) { if (pending) pending = null; continue; }
    const closing = Boolean(match[1]), tag = match[2].toLowerCase();
    if (ignoredDepth) {
      const ignoredTag = open[ignoredDepth - 1]?.tag;
      if (tag === ignoredTag) {
        if (closing && --ignoredCount === 0) { open.splice(ignoredDepth - 1); ignoredDepth = 0; }
        else if (!closing && !['script', 'style', 'iframe'].includes(tag)) ignoredCount++;
      }
      continue;
    }
    if (closing) {
      const index = open.findLastIndex(frame => frame.tag === tag); if (index < 0) { pending = null; continue; }
      const complete = !ignoredDepth && heading && heading.depth === index + 1 && heading.tag === tag;
      const completed = complete ? heading : null;
      open.splice(index);
      if (ignoredDepth && open.length < ignoredDepth) ignoredDepth = 0;
      if (listDepth && open.length < listDepth) listDepth = 0;
      if (complete) { heading = null; pending = completed.text.replace(/\s+/g, ' ').trim().toLowerCase() === 'resources used' && same(open, completed.parent) ? [...open] : null; }
      else if (pending) pending = null;
      if (heading && open.length < heading.depth) heading = null;
      continue;
    }
    const attrs = attributes(match[3]), parent = [...open];
    const startsList = tag === 'ul' && pending && same(parent, pending); pending = null;
    const skip = ignoredDepth || ignoredTags.has(tag) || attrs.has('hidden') || attrs.get('aria-hidden') === 'true';
    if (!skip) {
      if (!heading && !listDepth && headingTags.has(tag)) heading = { tag, parent, depth: open.length + 1, text: '' };
      if (startsList && !listDepth) listDepth = open.length + 1;
      if (tag === 'a' && listDepth) { const ref = modelReference(attrs.get('href')); if (ref && found.size < 40) found.set(ref.versionId, ref); }
    }
    if (!voidTags.has(tag)) { open.push({ tag }); if (skip && !ignoredDepth) { ignoredDepth = open.length; ignoredCount = 1; } }
  }
  return [...found.values()];
}
