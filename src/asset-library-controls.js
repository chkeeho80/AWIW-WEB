const escapeText = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));

// Attribute names and actionAttributes belong to the workspace, never asset data.
export function renderAssetViewSwitch({ options, value, dataAttribute, actionAttributes = '', label, icon = () => '', escapeHtml = escapeText, className = '' }) {
  return `<div class="asset-view-switch${className ? ` ${escapeHtml(className)}` : ''}" role="group" aria-label="${escapeHtml(label)}">${options.map(option => `<button type="button" ${dataAttribute}="${escapeHtml(option.value)}" ${actionAttributes} aria-label="${escapeHtml(option.label)}" aria-pressed="${value === option.value}">${icon(option.glyph)}<span>${escapeHtml(option.label)}</span></button>`).join('')}</div>`;
}
