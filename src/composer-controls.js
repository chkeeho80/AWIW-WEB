import { iconPath, renderIcon } from './icons.js';
import { logicalRect, logicalViewport } from './ui-geometry.js';

const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));

function content({icon, label, className = '', attributes = ''}) {
  return {attributes: `class="button composer-icon-button ${escape(className)}" style="--composer-control-icon:url('${iconPath(icon)}')" aria-label="${escape(label)}" title="${escape(label)}" data-composer-tooltip="${escape(label)}" ${attributes}`, image: renderIcon(icon, {size:18})};
}

export function renderComposerIconButton(options) {
  const rendered = content(options);
  return `<button type="button" ${rendered.attributes}${options.disabled ? ' disabled' : ''}>${rendered.image}</button>`;
}

export function renderComposerIconLink(options) {
  const rendered = content(options);
  return `<a ${rendered.attributes} href="${escape(options.href)}"${options.download != null ? ` download="${escape(options.download)}"` : ''}>${rendered.image}</a>`;
}

// A shared portal keeps labels visible beyond independently scrolling panels.
export function mountComposerTooltips(doc = document, signal) {
  if (signal?.aborted) return () => {};
  const tooltip = doc.createElement('div');
  tooltip.className = 'composer-tooltip';
  tooltip.id = 'composer-control-tooltip';
  tooltip.setAttribute('role', 'tooltip');
  tooltip.hidden = true;
  doc.body.append(tooltip);
  let current = null;
  let currentTitle = null;
  let hover = null;
  let focus = null;
  const view = doc.defaultView;
  const target = node => node?.closest?.('[data-composer-tooltip]');
  const unavailable = element => !element?.isConnected || element.disabled || element.matches(':disabled') || element.closest('[hidden]');
  const observer = new view.MutationObserver(() => {
    if (!current) return;
    const label = current.getAttribute('data-composer-tooltip');
    if (unavailable(current) || !label) { hover = null; focus = null; hide(); return; }
    if (tooltip.textContent !== label) {
      if (currentTitle !== null && !current.hasAttribute('title')) currentTitle = label;
      tooltip.textContent = label;
      position(current);
    }
  });
  const hide = () => {
    observer.disconnect();
    if (current) {
      const ids = (current.getAttribute('aria-describedby') || '').split(/\s+/).filter(id => id && id !== tooltip.id);
      if (ids.length) current.setAttribute('aria-describedby', ids.join(' '));
      else current.removeAttribute('aria-describedby');
      if (currentTitle !== null && !current.hasAttribute('title')) current.setAttribute('title', currentTitle);
    }
    current = null;
    currentTitle = null;
    tooltip.hidden = true;
  };
  const position = element => {
    const anchor = logicalRect(element);
    const bounds = logicalRect(tooltip),viewport=logicalViewport(view);
    const x = Math.min(Math.max(8, anchor.left + (anchor.width - bounds.width) / 2), Math.max(8, viewport.width - bounds.width - 8));
    const above = anchor.top - bounds.height - 8;
    const y = above >= 8 ? above : Math.min(anchor.bottom + 8, viewport.height - bounds.height - 8);
    tooltip.style.left = `${x}px`;
    tooltip.style.top = `${Math.max(8, y)}px`;
  };
  const show = element => {
    hide();
    const label = element?.getAttribute('data-composer-tooltip');
    if (!label || unavailable(element)) return;
    current = element;
    currentTitle = element.getAttribute('title');
    element.removeAttribute('title');
    tooltip.textContent = label;
    tooltip.hidden = false;
    const ids = new Set((element.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean));
    ids.add(tooltip.id);
    element.setAttribute('aria-describedby', [...ids].join(' '));
    position(element);
    observer.observe(doc.body, {subtree:true,childList:true,attributes:true,attributeFilter:['hidden','disabled','data-composer-tooltip']});
  };
  const listeners = [];
  const listen = (node, name, callback, capture = false) => {
    node.addEventListener(name, callback, capture);
    listeners.push(() => node.removeEventListener(name, callback, capture));
  };
  listen(doc, 'pointerover', event => { hover = target(event.target); if (hover) show(hover); });
  listen(doc, 'pointerout', event => {
    if (!hover || hover.contains(event.relatedTarget)) return;
    hover = null;
    if (focus) show(focus); else hide();
  });
  listen(doc, 'focusin', event => { focus = target(event.target); if (focus) show(focus); else hide(); });
  listen(doc, 'focusout', () => { focus = null; if (hover) show(hover); else hide(); });
  const dismiss = () => { hover = null; focus = null; hide(); };
  listen(doc, 'click', dismiss);
  listen(doc, 'scroll', dismiss, true);
  listen(doc, 'keydown', event => { if (event.key === 'Escape') dismiss(); });
  listen(view, 'resize', dismiss);
  listen(view, 'awiw:uiscalechange', dismiss);
  listen(view, 'hashchange', dismiss);
  const cleanup = () => {
    listeners.forEach(remove => remove());
    hide();
    tooltip.remove();
    signal?.removeEventListener('abort', cleanup);
  };
  signal?.addEventListener('abort', cleanup, {once:true});
  return cleanup;
}
