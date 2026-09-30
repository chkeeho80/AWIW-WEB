// Markup and action attributes are escaped by the owning workspace before rendering.
export function renderFolderBrowserEntry({ checkboxHtml, nameHtml, browseAttributes, disabled = false, icon }) {
  return `<div class="folder-directory-entry">${checkboxHtml}<button type="button" class="folder-directory-row" ${browseAttributes} ${disabled ? 'disabled' : ''}>${icon('folder')}<span>${nameHtml}</span>${icon('chevron-right')}</button></div>`;
}
