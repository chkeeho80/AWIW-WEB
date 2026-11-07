import { bindComposerSplitters } from './composer-regions.js';
import { registerMessages, t } from './i18n.js';

registerMessages('workbenchRegions', {
  en: { hide: 'Hide {name}', show: 'Show {name}', resize: 'Resize {name}' },
  ko: { hide: '{name} 접기', show: '{name} 펼치기', resize: '{name} 너비 조절' },
});

const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

/** Presentation-only regions share resizing while retaining category-specific preferences. */
export function createWorkbenchRegionPanel({ key, label, prefix = 'workbench', storagePrefix = 'awiw.workbench-region', defaultWidth = 280, min = 184, max = 640, maxRatio = .7, direction = 'left', breakpoint = 761, collapsed: initialCollapsed = false, collapsible = true }) {
  if (!/^[a-z][a-z0-9-]*$/.test(prefix)) throw new TypeError('Use a valid region prefix.');
  const storageKey = `${storagePrefix}.${key}`, attr = `data-${prefix}-region`, cls = `${prefix}-region`;
  let collapsed = collapsible ? initialCollapsed : false, root = null, binding = null, layout = null, panel = null, events = null;
  if(collapsible)try {
    const saved = globalThis.localStorage?.getItem(`${storageKey}.collapsed`);
    if (saved !== null && saved !== undefined) collapsed = saved === 'true';
  } catch {}
  const name = () => typeof label === 'function' ? label() : label;
  const side = direction === 'right' ? 'right' : 'left';
  const message = action => t(`workbenchRegions.${action}`, { name: name() });
  const selector = suffix => `[${attr}-${suffix}]`;

  function layoutAttributes() {
    return `${attr}-layout="${escape(key)}" ${attr}-side="${side}" ${attr}-collapsed="${collapsed}" style="--${cls}-default:${defaultWidth}px"`;
  }

  function headerToggle({ id, attributes = '' }) {
    if(!collapsible)return '';
    return `<button type="button" class="${cls}-header-toggle panel-header-toggle" ${attr}-toggle ${attributes} aria-expanded="${!collapsed}" aria-label="${escape(message(collapsed ? 'show' : 'hide'))}" title="${escape(message(collapsed ? 'show' : 'hide'))}" aria-controls="${escape(id)}"><img class="icon" src="/public/icons/chevron-${side}.svg" alt=""></button>`;
  }

  function render({ id, content, actions = '', className = '', heading = true, headerContent = '', headerToggleAttributes = '', contentAttributes = '', railToggleContent = '' }) {
    const title = escape(name());
    const handle = `<div class="${cls}-resize" ${attr}-resize role="separator" aria-orientation="vertical" aria-label="${escape(message('resize'))}" title="${escape(message('resize'))}" aria-controls="${escape(id)}" ${collapsed ? 'hidden' : ''}></div>`;
    const rail = `<div class="${cls}-rail panel-resize-gap">${handle}${collapsible?`<button type="button" class="${cls}-toggle" ${attr}-toggle aria-expanded="${!collapsed}" aria-label="${escape(message(collapsed ? 'show' : 'hide'))}" title="${escape(message(collapsed ? 'show' : 'hide'))}" aria-controls="${escape(id)}" ${collapsed ? '' : 'hidden'}>${railToggleContent || `<span aria-hidden="true">${side === 'left' ? '›' : '‹'}</span>`}</button><span class="${cls}-label" aria-hidden="true" ${collapsed ? '' : 'hidden'}>${title}</span>`:''}</div>`;
    const body = `<div class="${cls}-main" ${collapsed ? 'hidden' : ''}>${heading ? `<header class="${cls}-heading">${headerContent || `<strong>${title}</strong><div class="${cls}-heading-actions">${actions}</div>`}${headerToggle({ id, attributes: headerToggleAttributes })}</header>` : ''}<div id="${escape(id)}" class="${cls}-content" ${contentAttributes} ${collapsed ? 'hidden' : ''}>${content}</div></div>`;
    return `<section class="${cls}-panel ${escape(className)}" ${attr}-panel ${attr}-key="${escape(key)}" ${attr}-side="${side}" ${attr}-collapsed="${collapsed}" aria-label="${title}">${side === 'right' ? rail + body : body + rail}</section>`;
  }

  function restore(nextRoot = root) {
    if (!nextRoot?.querySelectorAll) return;
    const nextLayout = nextRoot.querySelector(`[${attr}-layout="${key}"]`);
    const nextPanel = nextRoot.querySelector(`[${attr}-key="${key}"]`);
    if (!nextLayout || !nextPanel) {
      if (root === nextRoot) { binding?.dispose(); binding = null; layout = null; panel = null; }
      return;
    }
    nextLayout.setAttribute(`${attr}-collapsed`, String(collapsed));
    nextPanel.setAttribute(`${attr}-collapsed`, String(collapsed));
    const main = nextPanel.querySelector(`:scope > .${cls}-main`), rail = nextPanel.querySelector(`:scope > .${cls}-rail`), railButton = rail?.querySelector(selector('toggle')), headerButton = main?.querySelector(selector('toggle'));
    const focused = nextPanel.ownerDocument?.activeElement, focusRail = collapsed && (main?.contains(focused) || (rail?.contains(focused) && focused !== railButton)), focusHeader = !collapsed && focused === railButton;
    if (railButton) railButton.hidden = !collapsed;
    const railLabel = rail?.querySelector(`.${cls}-label`);
    if (railLabel) railLabel.hidden = !collapsed;
    for (const handle of rail?.querySelectorAll(selector('resize')) || []) handle.hidden = collapsed;
    if (main) main.hidden = collapsed;
    const content = nextPanel.querySelector(`.${cls}-content`);
    if (content) content.hidden = collapsed;
    for (const button of nextPanel.querySelectorAll(selector('toggle'))) {
      if (button.closest(selector('key')) !== nextPanel) continue;
      button.setAttribute('aria-expanded', String(!collapsed));
      button.setAttribute('aria-label', message(collapsed ? 'show' : 'hide'));
      button.title = message(collapsed ? 'show' : 'hide');
    }
    if (focusRail) railButton?.focus({ preventScroll: true });
    if (focusHeader) headerButton?.focus({ preventScroll: true });
    if (root === nextRoot && (layout !== nextLayout || panel !== nextPanel)) {
      binding?.dispose(); layout = nextLayout; panel = nextPanel;
      binding = bindComposerSplitters(layout, {
        key: storageKey, breakpoint,
        splitters: [...rail.querySelectorAll(selector('resize'))].map(handle => ({
          selector: handle, panel, variable: `--${cls}-size`, min, max, maxRatio,
          direction: side === 'right' ? -1 : 1, isCollapsed: () => collapsed,
        })),
      });
    }
    binding?.refresh();
  }

  function setCollapsed(value,{persist=true}={}) {
    collapsed = collapsible && Boolean(value);
    if(collapsible&&persist)try { globalThis.localStorage?.setItem(`${storageKey}.collapsed`, String(collapsed)); } catch {}
    restore();
  }

  function mount(nextRoot, { signal } = {}) {
    dispose(); root = nextRoot;
    if (!root?.addEventListener || !root.querySelectorAll) return;
    const EventController = root.ownerDocument?.defaultView?.AbortController || globalThis.AbortController;
    events = new EventController();
    const mountedEvents = events;
    const onAbort = () => { if (events === mountedEvents) dispose(); };
    signal?.addEventListener('abort', onAbort, { once: true });
    events.signal.addEventListener('abort', () => signal?.removeEventListener('abort', onAbort), { once: true });
    if (signal?.aborted) { dispose(); return; }
    root.addEventListener('click', event => {
      if (!collapsible || event.defaultPrevented) return;
      const toggle = event.target.closest?.(selector('toggle'));
      if (toggle?.closest(selector('key'))?.getAttribute(`${attr}-key`) === key) setCollapsed(!collapsed);
    }, { signal: events.signal });
    restore();
  }

  function dispose() { events?.abort(); events = null; binding?.dispose(); binding = null; layout = null; panel = null; root = null; }
  return { render, headerToggle, layoutAttributes, mount, restore, dispose, setCollapsed, isCollapsed: () => collapsed };
}
