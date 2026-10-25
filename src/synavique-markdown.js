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
markdown.validateLink = value => !!safeLink(value);
markdown.renderer.rules.link_open = (tokens, index) => {
  const token = tokens[index], href = safeLink(token.attrGet('href')), title = token.attrGet('title');
  return href ? `<a href="${escape(href)}" target="_blank" rel="noopener noreferrer nofollow"${title ? ` title="${escape(title)}"` : ''}>` : '<a>';
};
markdown.renderer.rules.image = (tokens, index, options, environment, renderer) => {
  const alt = renderer.renderInlineAsText(tokens[index].children || [], options, environment);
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
export function renderSynaviqueMarkdown(value, { copyLabel = 'Copy code', codeLabel = 'Code', tableLabel = 'Table', imageLabel = 'Image' } = {}) {
  const source = typeof value === 'string' ? value : String(value ?? '');
  const fallback = () => ({ html: `<div class="synavique-markdown-fallback">${escape(source)}</div>`, codeBlocks: [] });
  if (source.length > MAX_RENDER_CHARACTERS) return fallback();
  try {
    const environment = { lines: originalLines(source), codeBlocks: [], copyLabel, codeLabel, tableLabel, imageLabel };
    return { html: markdown.render(source, environment), codeBlocks: environment.codeBlocks };
  } catch { return fallback(); }
}
