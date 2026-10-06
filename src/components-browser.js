import { serverMessage } from './api-messages.js';

// The browser only renders library records. Registration, selection and file
// operations stay in the Components controller.
export function createComponentBrowserView({ state, kinds, esc, text, tr, number, typeLabel, button, option, bytes, hashState, icon, navigation }) {
  const fileName = item => item.file || item.displayName || item.name || '—';
  const availability = item => item.availability === 'available' ? 'available' : item.availability === 'missing' ? 'missing' : 'unverified';
  const availabilityKey = item => ({ available: 'availableFile', missing: 'missing', unverified: 'unverifiedFile' })[availability(item)];
  const hashReady = item => item.hashStatus === 'ready' && /^[a-f\d]{64}$/i.test(item.hash || '');

  function filePath(item) {
    if (item.path) return item.path;
    const source = state.sources.find(source => source.id === item.sourceId);
    return [source?.path, item.folder, item.file].filter(Boolean).join('/');
  }

  function kindNavigation() {
    const facets = state.facets.kinds || [];
    const total = facets.length ? facets.reduce((sum, facet) => sum + (Number(facet.count) || 0), 0) : state.total;
    const navigationItem = (kind, label, count) => `<button type="button" class="components-kind-button${state.kind === kind ? ' is-active' : ''}" data-asset-navigation-item data-c-action="kind" data-value="${esc(kind)}" aria-pressed="${state.kind === kind}"><span>${esc(label)}</span><span class="components-kind-count">${number(count)}</span></button>`;
    return `<nav class="components-kinds" data-c-scroll="component-kinds" aria-label="${text('kindNavigation')}">${navigationItem('all', tr('allComponents'), total)}<div class="components-kind-list">${kinds.map(kind => navigationItem(kind, typeLabel(kind), facets.find(facet => facet.id === kind)?.count || 0)).join('')}</div></nav>`;
  }

  function rowState(item) {
    if (availability(item) !== 'available') return { hash: availability(item) === 'missing' ? 'hashMissingFile' : 'hashUnavailable', label: tr(availabilityKey(item)), tone: availability(item) };
    const hash = hashState(item);
    const labelKey = { fingerprint: 'hashShortReady', hashing: 'hashShortActive', hashError: 'hashShortError', hashPending: 'hashShortPending' }[hash] || hash;
    return { hash, label: tr(labelKey), tone: hash === 'fingerprint' ? 'ready' : hash === 'hashError' ? 'attention' : 'pending' };
  }

  function row(item) {
    const name = fileName(item), selected = item.id === state.selectedId, status = rowState(item);
    const folder = item.folder ? String(item.folder).replaceAll('\\', '/') : '';
    return `<tr data-c-row="${esc(item.id)}" class="${selected ? 'is-selected' : ''}" data-c-availability="${availability(item)}"><td class="components-name"><button type="button" data-c-action="select" data-value="${esc(item.id)}" aria-pressed="${selected}" aria-label="${text('selectComponent', { name })}"><span class="components-file-icon" aria-hidden="true">${icon('file')}</span><span><strong title="${esc(name)}">${esc(name)}</strong>${folder ? `<small title="${esc(folder)}">${esc(folder)}</small>` : ''}</span></button></td><td class="components-type"><span>${esc(typeLabel(item.componentKind || item.kind))}</span></td><td class="components-size">${esc(bytes(item.sizeBytes))}</td><td class="components-state"><span class="components-state-label" data-state-tone="${status.tone}" data-hash-state="${esc(status.hash)}">${esc(status.label)}</span></td></tr>`;
  }

  function list() {
    if (state.loading && !state.loaded) return `<div class="components-empty" role="status"><h2>${text('loading')}</h2></div>`;
    if (state.error && !state.items.length) return `<div class="components-empty"><h2>${text('failedList')}</h2><p role="alert">${esc(serverMessage(state.error))}</p>${button('refresh', tr('retry'))}</div>`;
    if (!state.items.length) {
      const filtered = state.query || state.kind !== 'all' || state.sourceId !== 'all' || state.status && state.status !== 'all';
      return `<div class="components-empty">${icon(filtered ? 'search' : 'box')}<h2>${text(filtered ? 'noResults' : 'emptyTitle')}</h2><p>${text(filtered ? 'noResultsHelp' : 'emptyHelp')}</p>${button(filtered ? 'reset' : 'manage', tr(filtered ? 'reset' : 'folders'), { primary: !filtered })}</div>`;
    }
    return `<div class="components-table-wrap"><table class="components-table"><caption class="sr-only">${text('title')}</caption><thead><tr>${['name', 'kind', 'size', 'state'].map(key => `<th scope="col">${text(key)}</th>`).join('')}</tr></thead><tbody>${state.items.map(row).join('')}</tbody></table></div>`;
  }

  function folderFilter() {
    if (state.sources.length === 1) return `<div class="components-source-summary"><span>${text('location')}</span><span title="${esc(state.sources[0].path || state.sources[0].name)}">${esc(state.sources[0].path || state.sources[0].name)}</span></div>`;
    return `<label class="components-source-filter"><span>${text('location')}</span><select data-c-field="sourceId">${option('all', tr('allFolders'), state.sourceId)}${state.sources.map(source => option(source.id, source.path || source.name || source.id, state.sourceId)).join('')}</select></label>`;
  }

  function library(statusMarkup) {
    const status = state.status || 'all', sort = state.sort || 'name';
    const notices = `${statusMarkup}${state.error && state.items.length ? `<div class="components-notice" role="alert">${esc(serverMessage(state.error))}</div>` : ''}`;
    return `<section class="components-library" aria-labelledby="components-library-title"><h2 id="components-library-title" class="sr-only">${text('title')}</h2><header class="components-toolbar asset-region-header"><label class="components-search"><span class="sr-only">${text('search')}</span>${icon('search')}<input type="search" data-c-field="query" value="${esc(state.query)}" placeholder="${text('search')}" autocomplete="off"></label><div class="components-filters">${folderFilter()}<label class="components-status-filter"><span>${text('state')}</span><select data-c-field="status">${['all', 'available', 'missing', 'unverified'].map(value => option(value, tr('status.' + value), status)).join('')}</select></label><label class="components-sort-filter"><span>${text('sort')}</span><select data-c-field="sort">${['name', 'name-desc', 'recent', 'oldest'].map(value => option(value, tr('sort.' + value), sort)).join('')}</select></label></div></header>${notices ? `<div class="components-library-status">${notices}</div>` : ''}<div aria-busy="${state.loading}" data-components-list data-c-scroll="component-files" tabindex="0" aria-label="${text('title')}">${list()}</div><footer class="components-pagination asset-region-footer"><span role="status" aria-live="polite">${text('range', { start: number(state.total ? state.offset + 1 : 0), end: number(Math.min(state.offset + state.items.length, state.total)), total: number(state.total) })}</span><div class="components-buttons">${button('previous', tr('previous'), { disabled: state.loading || !state.offset })}${button('next', tr('next'), { disabled: state.loading || state.offset + state.limit >= state.total })}</div></footer></section>`;
  }

  function inspector(collapsed) {
    const item = state.items.find(item => item.id === state.selectedId);
    let content = `<p class="components-inspector-empty">${text('selectHelp')}</p>`, actions = '';
    if (item) {
      const name = fileName(item), path = filePath(item), available = availability(item) === 'available';
      const ready = hashReady(item), cached = ready && !available;
      content = `<div class="components-inspector-name"><span class="components-file-icon" aria-hidden="true">${icon('file')}</span><h3>${esc(name)}</h3></div><dl class="components-inspector-facts"><div><dt>${text('kind')}</dt><dd>${esc(typeLabel(item.componentKind || item.kind))}</dd></div><div><dt>${text('size')}</dt><dd>${esc(bytes(item.sizeBytes))}</dd></div><div><dt>${text('availability')}</dt><dd data-c-file-availability="${availability(item)}">${text(availabilityKey(item))}</dd></div></dl><section class="components-inspector-section"><h3>${text('filePath')}</h3><code class="components-full-path">${esc(path || '—')}</code></section><section class="components-inspector-section components-identity"><h3>${text('fingerprintTitle')}</h3><p class="components-fingerprint-state">${text(cached ? 'cachedFingerprint' : hashState(item))}</p>${ready ? `<code class="components-hash-value">${esc(item.hash)}</code>` : ''}<p class="components-help">${text(cached ? 'hashCachedHelp' : 'identityHelp')}</p><a href="#comfy/model-hub">${text('identityCompare')}</a></section>`;
      actions = `<footer class="components-inspector-actions asset-region-footer">${button('open', tr('openDetailsShort'), { value: item.id, aria: tr('openDetails', { name }) })}${button('files', tr('fileActionsShort'), { value: item.id, disabled: !available, aria: tr('fileActions', { name }) })}</footer>`;
    }
    const toggleLabel = text(collapsed ? 'showInspector' : 'hideInspector');
    const resize = `<div class="asset-region-resize" data-c-resize-inspector role="separator" tabindex="0" aria-orientation="vertical" aria-label="${text('resizeInspector')}" aria-controls="components-inspector-content"></div>`;
    return `<aside class="components-inspector${item ? '' : ' is-empty'}" data-c-inspector data-collapsed="${collapsed}" aria-label="${text('inspectorTitle')}"><div class="components-inspector-rail asset-region-rail">${resize}<button type="button" class="asset-region-toggle" data-c-action="toggle-inspector" aria-controls="components-inspector-content" aria-expanded="${!collapsed}" aria-label="${toggleLabel}" title="${toggleLabel}"><span data-c-inspector-chevron aria-hidden="true">${collapsed ? '‹' : '›'}</span></button><span class="asset-region-label" data-c-inspector-label${collapsed ? '' : ' hidden'}>${text('inspectorTitle')}</span>${resize}</div><div id="components-inspector-content" class="components-inspector-content"${collapsed ? ' hidden' : ''}><header class="components-region-heading asset-region-header"><h2 id="components-inspector-title">${text('inspectorTitle')}</h2></header><div class="components-inspector-body" data-c-scroll="component-inspector" tabindex="0" aria-label="${text('inspectorTitle')}">${content}</div>${actions}</div></aside>`;
  }

  function renderBrowser({ actions = '', status = '', inspectorCollapsed = false } = {}) {
    return `<div class="components-browser" ${navigation.layoutAttributes()}>${navigation.render({ id: 'components-navigation', label: tr('kindNavigation'), content: kindNavigation(), actions, icon, escapeHtml: esc })}<div class="components-browser-content" data-c-inspector-collapsed="${inspectorCollapsed}">${library(status)}${inspector(inspectorCollapsed)}</div></div>`;
  }
  return { renderBrowser };
}
