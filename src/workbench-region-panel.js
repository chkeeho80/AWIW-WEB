import { bindComposerSplitters } from './composer-regions.js';
import { registerMessages, t } from '../shared/i18n.js';
import { escapeHtml } from '../shared/html-escape.js';

registerMessages('workbenchRegions', {
  en: { resize: 'Resize {name}' },
  ko: { resize: '{name} 너비 조절' },
});

const escape = escapeHtml;

/** Presentation-only regions share resizing while retaining category-specific preferences. */
export function createWorkbenchRegionPanel({ key, label, prefix = 'workbench', storagePrefix = 'awiw.workbench-region', defaultWidth = 280, min = 184, max = 640, maxRatio = .7, direction = 'left', breakpoint = 761 }) {
  if (!/^[a-z][a-z0-9-]*$/.test(prefix)) throw new TypeError('Use a valid region prefix.');
  const storageKey = `${storagePrefix}.${key}`, attr = `data-${prefix}-region`, cls = `${prefix}-region`;
  let root = null, binding = null, layout = null, panel = null, events = null;
  const name = () => typeof label === 'function' ? label() : label;
  const side = direction === 'right' ? 'right' : 'left';
  const message = action => t(`workbenchRegions.${action}`, { name: name() });
  const selector = suffix => `[${attr}-${suffix}]`;

  function layoutAttributes() {
    return `${attr}-layout="${escape(key)}" ${attr}-side="${side}" style="--${cls}-default:${defaultWidth}px"`;
  }

  function render({ id, content, actions = '', className = '', heading = true, headerContent = '', contentAttributes = '' }) {
    const title = escape(name());
    const handle = `<div class="${cls}-resize" ${attr}-resize role="separator" aria-orientation="vertical" aria-label="${escape(message('resize'))}" title="${escape(message('resize'))}" aria-controls="${escape(id)}"></div>`;
    const rail = `<div class="${cls}-rail panel-resize-gap">${handle}</div>`;
    const body = `<div class="${cls}-main">${heading ? `<header class="${cls}-heading">${headerContent || `<strong>${title}</strong><div class="${cls}-heading-actions">${actions}</div>`}</header>` : ''}<div id="${escape(id)}" class="${cls}-content" ${contentAttributes}>${content}</div></div>`;
    return `<section class="${cls}-panel ${escape(className)}" ${attr}-panel ${attr}-key="${escape(key)}" ${attr}-side="${side}" aria-label="${title}">${side === 'right' ? rail + body : body + rail}</section>`;
  }

  function restore(nextRoot = root) {
    if (!nextRoot?.querySelectorAll) return;
    const nextLayout = nextRoot.querySelector(`[${attr}-layout="${key}"]`);
    const nextPanel = nextRoot.querySelector(`[${attr}-key="${key}"]`);
    if (!nextLayout || !nextPanel) {
      if (root === nextRoot) { binding?.dispose(); binding = null; layout = null; panel = null; }
      return;
    }
    const rail = nextPanel.querySelector(`:scope > .${cls}-rail`);
    if (root === nextRoot && (layout !== nextLayout || panel !== nextPanel)) {
      binding?.dispose(); layout = nextLayout; panel = nextPanel;
      binding = bindComposerSplitters(layout, {
        key: storageKey, breakpoint,
        splitters: [...rail.querySelectorAll(selector('resize'))].map(handle => ({
          selector: handle, panel, variable: `--${cls}-size`, min, max, maxRatio,
          direction: side === 'right' ? -1 : 1,
        })),
      });
    }
    binding?.refresh();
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
    restore();
  }

  function dispose() { events?.abort(); events = null; binding?.dispose(); binding = null; layout = null; panel = null; root = null; }
  return { render, layoutAttributes, mount, restore, dispose };
}
