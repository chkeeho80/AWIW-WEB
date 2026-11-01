import MarkdownIt from './vendor/markdown-it.js';

const MAX_RENDER_CHARACTERS = 1024 * 1024;
const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
const safeLink = value => {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value)) return null;
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch { return null; }
};

// A generated reply may reference only existing, ID-selected AWIW media routes.
// Do not let Markdown load arbitrary local endpoints or external tracking images.
function localImagePath(value, origin) {
  if (typeof value !== 'string' || value.length > 2048 || /[\u0000-\u0020\u007f\\]/.test(value)) return null;
  let path = value;
  if (!path.startsWith('/') || path.startsWith('//')) {
    try {
      const current = new URL(origin), url = new URL(value);
      if (!['http:', 'https:'].includes(current.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(current.hostname)
        || url.origin !== current.origin || url.username || url.password) return null;
      path = url.pathname + url.search + url.hash;
    } catch { return null; }
  }
  const asset = /^\/api\/gallery\/images\/([A-Za-z0-9][A-Za-z0-9_-]{0,199})\/(file|thumbnail)(?:\?v=([a-f0-9]{16}))?$/.exec(path);
  if (asset) return asset[2] === 'file' && asset[3] ? null : path;
  const output = /^\/api\/comfy\/environments\/([A-Za-z0-9][A-Za-z0-9_-]{0,199})\/output\?([^#]+)$/.exec(path);
  if (!output) return null;
  const query = new URLSearchParams(output[2]), fields = [...query.keys()];
  if (fields.length !== 2 || !fields.includes('promptId') || !fields.includes('index')
    || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(query.get('promptId') || '')
    || !/^(?:0|[1-9][0-9]?)$/.test(query.get('index') || '')) return null;
  return `/api/comfy/environments/${output[1]}/output?promptId=${query.get('promptId')}&index=${query.get('index')}`;
}

function originalLines(value) {
  const result = [];
  for (const match of value.matchAll(/([^\r\n]*)(\r\n|\r|\n|$)/g)) {
    if (!match[0]) break;
    result.push({ text: match[1], ending: match[2] });
  }
  return result;
}

// Code excludes Markdown's fence/container indentation, but retains the
// original body's newlines, tabs, spaces and symbols. In particular an EOF
// without a newline must not gain the newline CommonMark adds to code blocks.
function codeContent(token, lines) {
  if (!token.content) return '';
  const logicalLines = token.content.split('\n');
  if (token.content.endsWith('\n')) logicalLines.pop();
  const start = token.map?.[0] + (token.type === 'fence' ? 1 : 0);
  return logicalLines.map((logical, index) => {
    const original = lines[start + index];
    if (!original) return logical + (index < logicalLines.length - 1 ? '\n' : '');
    // The parser replaces NUL; restore the source suffix where the only
    // removed text is a Markdown container/indentation prefix.
    const normalized = original.text.replace(/\0/g, '\ufffd');
    const content = logical && normalized.endsWith(logical) ? original.text.slice(normalized.length - logical.length) : logical;
    return content + original.ending;
  }).join('');
}

const markdown = new MarkdownIt('commonmark', { html: false, linkify: false, maxNesting: 64 }).enable(['table', 'strikethrough']);
markdown.validateLink = value => !!safeLink(value) || !!localImagePath(value);
markdown.renderer.rules.link_open = (tokens, index) => {
  const token = tokens[index], href = safeLink(token.attrGet('href')) || localImagePath(token.attrGet('href')), title = token.attrGet('title');
  return href ? `<a href="${escape(href)}" target="_blank" rel="noopener noreferrer nofollow"${title ? ` title="${escape(title)}"` : ''}>` : '<a>';
};
markdown.renderer.rules.image = (tokens, index, options, environment, renderer) => {
  const alt = renderer.renderInlineAsText(tokens[index].children || [], options, environment);
  const path = localImagePath(tokens[index].attrGet('src'), environment.imageOrigin);
  if (path && environment.imageCount < 6) {
    environment.imageCount++;
    return `<a class="synavique-image-link" href="${escape(path)}" target="_blank" rel="noopener noreferrer nofollow"><img class="synavique-image-preview" src="${escape(path)}" alt="${escape(alt || environment.imageLabel)}" loading="lazy" decoding="async" referrerpolicy="no-referrer"></a>`;
  }
  return `<span class="synavique-markdown-image">[${escape(alt || environment.imageLabel)}]</span>`;
};
markdown.renderer.rules.table_open = (tokens, index, options, environment) => `<div class="synavique-table-scroll" tabindex="0" role="region" aria-label="${escape(environment.tableLabel)}"><table>\n`;
markdown.renderer.rules.table_close = () => '</table></div>\n';
const renderCode = (tokens, index, options, environment) => {
  const token = tokens[index], content = codeContent(token, environment.lines);
  const language = token.type === 'fence' ? token.info.trim().split(/\s+/)[0].slice(0, 80) : '';
  const codeIndex = environment.codeBlocks.push({ content, language }) - 1;
  return `<div class="synavique-code-block"><div class="synavique-code-header"><span class="synavique-code-language">${escape(language || environment.codeLabel)}</span><button type="button" class="synavique-button synavique-code-copy" data-syn-action="copy-code" data-code-index="${codeIndex}">${escape(environment.copyLabel)}</button></div><pre tabindex="0" aria-label="${escape(environment.codeLabel)}"><code>${escape(content)}</code></pre></div>\n`;
};
markdown.renderer.rules.fence = renderCode;
markdown.renderer.rules.code_block = renderCode;

/** Display only: stored Markdown and clipboard source are never modified. */
export function renderSynaviqueMarkdown(value, { copyLabel = 'Copy code', codeLabel = 'Code', tableLabel = 'Table', imageLabel = 'Image', imageOrigin = globalThis.location?.origin } = {}) {
  const source = typeof value === 'string' ? value : String(value ?? '');
  const fallback = () => ({ html: `<div class="synavique-markdown-fallback">${escape(source)}</div>`, codeBlocks: [] });
  if (source.length > MAX_RENDER_CHARACTERS) return fallback();
  try {
    const environment = { lines: originalLines(source), codeBlocks: [], copyLabel, codeLabel, tableLabel, imageLabel, imageOrigin, imageCount: 0 };
    return { html: markdown.render(source, environment), codeBlocks: environment.codeBlocks };
  } catch { return fallback(); }
}
