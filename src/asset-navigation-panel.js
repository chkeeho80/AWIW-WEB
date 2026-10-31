import { registerMessages, t } from './i18n.js';
import { bindComposerSplitters } from './composer-regions.js';

registerMessages('assetNavigation', {
  en: { hide: 'Hide library sidebar', show: 'Show library sidebar', resize: 'Resize library sidebar', tools: 'Library tools' },
  ko: { hide: '라이브러리 탐색 접기', show: '라이브러리 탐색 펼치기', resize: '라이브러리 탐색 너비 조절', tools: '라이브러리 도구' }
});

const escapeText = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

// Each library supplies its existing actions; their shared positions stay predictable.
export function renderAssetNavigationActions({ primary, tools = '', attributes = '', accessory = '' }) {
  return `${tools ? `<details class="asset-navigation-more" data-asset-navigation-tools ${attributes}>
    <summary><span>${escapeText(t('assetNavigation.tools'))}</span><span class="asset-navigation-tools-chevron" aria-hidden="true">⌃</span></summary>
    <div class="asset-navigation-tool-list">${tools}</div>
  </details>` : ''}${accessory}<div class="asset-navigation-primary">${primary}</div>`;
}

// Presentation state stays outside the library query and never replaces result nodes.
export function createAssetNavigationPanel({ key, labels = {}, externalResize = false }) {
  const message = name => typeof labels[name] === 'function' ? labels[name]() : labels[name] || t(`assetNavigation.${name}`);
  const storageKey = `awiw.asset-navigation.${key}.collapsed`;
  let collapsed = false;
  let toolsOpen = false;
  let restoreToolsFocus = false;
  let mountedRoot = null, binding = null, boundLayout = null, boundPanel = null;
  try { collapsed = globalThis.localStorage?.getItem(storageKey) === 'true'; } catch {}

  function layoutAttributes() {
    return `data-asset-navigation-layout${externalResize ? ' data-asset-navigation-external-resize' : ''} data-asset-navigation-collapsed="${collapsed}"`;
  }

  function resizeHandle(id, escapeHtml = escapeText) {
    const resize = escapeHtml(message('resize'));
    return `<div class="asset-region-resize" data-asset-navigation-resize role="separator" aria-orientation="vertical" aria-label="${resize}" title="${resize}" aria-controls="${escapeHtml(id)}" ${externalResize && collapsed ? 'hidden' : ''}></div>`;
  }

  function renderResizeGap({ id }) {
    return externalResize ? `<div class="asset-navigation-gap panel-resize-gap" data-asset-navigation-gap>${resizeHandle(id)}</div>` : '';
  }

  function render({ id, label, content, actions = '', headerActions = '', className = '', icon = () => '', escapeHtml = escapeText }) {
    const previousTools = mountedRoot?.querySelector('[data-asset-navigation-tools]');
    if (previousTools) {
      toolsOpen = previousTools.open;
      restoreToolsFocus = previousTools.querySelector('summary') === previousTools.ownerDocument.activeElement;
    }
    const description = message(collapsed ? 'show' : 'hide');
    const toggle = (location, direction) => `<button type="button" class="asset-navigation-toggle ${location === 'header' ? 'panel-header-toggle' : 'asset-region-toggle'}" data-asset-navigation-toggle="${location}" ${collapsed === (location === 'header') ? 'hidden' : ''} aria-expanded="${!collapsed}" aria-controls="${escapeHtml(id)}" aria-label="${escapeHtml(description)}" title="${escapeHtml(description)}"><img class="icon" src="/public/icons/chevron-${direction}.svg" alt=""></button>`;
    return `<aside class="asset-navigation-panel ${escapeHtml(className)}" data-asset-navigation-panel data-asset-navigation-collapsed="${collapsed}" aria-label="${escapeHtml(label)}">
      <div class="asset-navigation-main">
        <header class="asset-navigation-heading asset-region-header"><span class="asset-navigation-title">${escapeHtml(label)}</span>${headerActions ? `<span class="asset-navigation-header-actions">${headerActions}</span>` : ''}${toggle('header', 'left')}</header>
        <div id="${escapeHtml(id)}" class="asset-navigation-body" data-asset-navigation-body ${collapsed ? 'hidden' : ''}>
          <div class="asset-navigation-content">${content}</div>
          ${actions ? `<footer class="asset-navigation-actions">${actions}</footer>` : ''}
        </div>
      </div>
      <div class="asset-navigation-rail asset-region-rail panel-resize-gap">
        ${externalResize ? '' : resizeHandle(id, escapeHtml)}
        ${toggle('rail', 'right')}
        <span class="asset-navigation-rail-label asset-region-label" aria-hidden="true">${escapeHtml(label)}</span>
      </div>
    </aside>`;
  }

  function restore(root) {
    root.querySelectorAll('[data-asset-navigation-layout],[data-asset-navigation-panel]').forEach(node => { node.dataset.assetNavigationCollapsed = String(collapsed); });
    if (externalResize) root.querySelectorAll('[data-asset-navigation-gap] [data-asset-navigation-resize]').forEach(handle => { handle.hidden = collapsed; });
    root.querySelectorAll('[data-asset-navigation-panel]').forEach(panel => {
      const buttons = [...panel.querySelectorAll('[data-asset-navigation-toggle]')];
      const body = panel.querySelector('[data-asset-navigation-body]');
      const focused = panel.ownerDocument.activeElement;
      const moveFocus = collapsed ? panel.querySelector('.asset-navigation-main')?.contains(focused) : buttons.some(button => button.dataset.assetNavigationToggle === 'rail' && button === focused);
      if (body) body.hidden = collapsed;
      for (const button of buttons) {
        button.hidden = collapsed === (button.dataset.assetNavigationToggle === 'header');
        button.setAttribute('aria-expanded', String(!collapsed));
        const description = message(collapsed ? 'show' : 'hide');
        button.setAttribute('aria-label', description);
        button.title = description;
      }
      if (moveFocus) buttons.find(button => !button.hidden)?.focus({ preventScroll: true });
      const tools = panel.querySelector('[data-asset-navigation-tools]');
      if (tools && tools.open !== toolsOpen) tools.open = toolsOpen;
      if (tools && restoreToolsFocus && !collapsed) tools.querySelector('summary')?.focus({ preventScroll: true });
    });
    restoreToolsFocus = false;
    if (mountedRoot !== root) return;
    const layout = root.querySelector('[data-asset-navigation-layout]');
    const panel = layout?.querySelector('[data-asset-navigation-panel]');
    if (layout !== boundLayout || panel !== boundPanel) {
      binding?.dispose(); binding = null;
      boundLayout = layout; boundPanel = panel;
      if (layout && panel) binding = bindComposerSplitters(layout, {
        key: `awiw.asset-navigation.${key}.width`, breakpoint: 761,
        splitters: [...(externalResize ? layout : panel).querySelectorAll('[data-asset-navigation-resize]')].map(handle => ({
          selector: handle, panel, variable: '--asset-navigation-size', min: 184, max: 360, maxRatio: .35,
          isCollapsed: () => collapsed,
        })),
      });
    }
    binding?.refresh();
  }

  function mount(root, { signal } = {}) {
    mountedRoot = root;
    signal?.addEventListener('abort', dispose, { once: true });
    root.addEventListener('click', event => {
      if (!event.target.closest('[data-asset-navigation-toggle]')) return;
      collapsed = !collapsed;
      try { globalThis.localStorage?.setItem(storageKey, String(collapsed)); } catch {}
      restore(root);
    }, { signal });
    root.addEventListener('toggle', event => {
      if (root.contains(event.target) && event.target.matches?.('[data-asset-navigation-tools]')) toolsOpen = event.target.open;
    }, { signal, capture: true });
    restore(root);
  }

  function dispose() {
    binding?.dispose(); binding = null; boundLayout = null; boundPanel = null; mountedRoot = null;
  }

  return { render, renderResizeGap, layoutAttributes, mount, restore, dispose };
}
