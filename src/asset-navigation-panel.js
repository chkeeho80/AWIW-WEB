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
export function createAssetNavigationPanel({ key, labels = {} }) {
  const message = name => typeof labels[name] === 'function' ? labels[name]() : labels[name] || t(`assetNavigation.${name}`);
  const storageKey = `awiw.asset-navigation.${key}.collapsed`;
  let collapsed = false;
  let toolsOpen = false;
  let restoreToolsFocus = false;
  let mountedRoot = null, binding = null, boundLayout = null, boundPanel = null;
  try { collapsed = globalThis.localStorage?.getItem(storageKey) === 'true'; } catch {}

  function layoutAttributes() {
    return `data-asset-navigation-layout data-asset-navigation-collapsed="${collapsed}"`;
  }

  function render({ id, label, content, actions = '', className = '', icon = () => '', escapeHtml = escapeText }) {
    const previousTools = mountedRoot?.querySelector('[data-asset-navigation-tools]');
    if (previousTools) {
      toolsOpen = previousTools.open;
      restoreToolsFocus = previousTools.querySelector('summary') === previousTools.ownerDocument.activeElement;
    }
    const description = message(collapsed ? 'show' : 'hide');
    const resize = escapeHtml(message('resize'));
    return `<aside class="asset-navigation-panel ${escapeHtml(className)}" data-asset-navigation-panel data-asset-navigation-collapsed="${collapsed}" aria-label="${escapeHtml(label)}">
      <div class="asset-navigation-main">
        <header class="asset-navigation-heading asset-region-header"><span class="asset-navigation-title">${escapeHtml(label)}</span></header>
        <div id="${escapeHtml(id)}" class="asset-navigation-body" data-asset-navigation-body ${collapsed ? 'hidden' : ''}>
          <div class="asset-navigation-content">${content}</div>
          ${actions ? `<footer class="asset-navigation-actions">${actions}</footer>` : ''}
        </div>
      </div>
      <div class="asset-navigation-rail asset-region-rail">
        <div class="asset-region-resize" data-asset-navigation-resize aria-label="${resize}" title="${resize}" aria-controls="${escapeHtml(id)}"></div>
        <button type="button" class="asset-navigation-toggle asset-region-toggle" data-asset-navigation-toggle aria-expanded="${!collapsed}" aria-controls="${escapeHtml(id)}" aria-label="${escapeHtml(description)}" title="${escapeHtml(description)}"><span class="asset-navigation-chevron" aria-hidden="true">${collapsed ? '›' : '‹'}</span></button>
        <span class="asset-navigation-rail-label asset-region-label" aria-hidden="true">${escapeHtml(label)}</span>
        <div class="asset-region-resize" data-asset-navigation-resize aria-label="${resize}" title="${resize}" aria-controls="${escapeHtml(id)}"></div>
      </div>
    </aside>`;
  }

  function restore(root) {
    root.querySelectorAll('[data-asset-navigation-layout],[data-asset-navigation-panel]').forEach(node => { node.dataset.assetNavigationCollapsed = String(collapsed); });
    root.querySelectorAll('[data-asset-navigation-panel]').forEach(panel => {
      const button = panel.querySelector('[data-asset-navigation-toggle]');
      const body = panel.querySelector('[data-asset-navigation-body]');
      if (collapsed && body?.contains(panel.ownerDocument.activeElement)) button?.focus();
      if (body) body.hidden = collapsed;
      if (button) {
        button.setAttribute('aria-expanded', String(!collapsed));
        const description = message(collapsed ? 'show' : 'hide');
        button.setAttribute('aria-label', description);
        button.title = description;
        const chevron = button.querySelector('.asset-navigation-chevron');
        if (chevron) chevron.textContent = collapsed ? '›' : '‹';
      }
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
        splitters: [...panel.querySelectorAll('[data-asset-navigation-resize]')].map(handle => ({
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

  return { render, layoutAttributes, mount, restore, dispose };
}
