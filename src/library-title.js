import { escapeHtml } from '../shared/html-escape.js';

// The "Library · Name" line at the top left of every Library page: one look (sidebar-island.css, .lib-title) and one
// markup. Each page keeps its own class for where the line stands and when it hides, and its own hooks for the
// count and the chosen view, so its code fills them as before.
//   name            the page's name ("라이브러리 · 영상")
//   count           null: no count; otherwise the first text of the count slot (filled later by the page)
//   picked          true: a "› chosen view" slot between the name and the count
export function renderLibraryTitle({ name, title = '', className = '', attributes = '', count = null, countAttributes = '', picked = false, pickedAttributes = '' }) {
  const own = value => value ? ' ' + value : '';
  return `<button type="button" class="lib-title${own(className)}"${title ? ` title="${escapeHtml(title)}"` : ''}${own(attributes)}>${escapeHtml(name)}`
    + (picked ? `<span class="lib-title-picked"${own(pickedAttributes)}></span>` : '')
    + (count === null ? '' : `<span class="lib-title-n"${own(countAttributes)}>${escapeHtml(String(count))}</span>`)
    + '</button>';
}
