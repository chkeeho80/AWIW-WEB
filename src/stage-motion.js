// Shared motion for Create stages.
// - Moving between Create pages hands the light over: the new page's wash starts in the
//   previous page's colours and fades to its own, and the stage rises in.
// - A stage object (Image sheet, Video viewfinder) leans toward the pointer and its sheen follows it.
// Both stop when AWIW's "Reduce motion" setting is on.
import { isMotionReduced } from './motion.js';

const frame = fn => (globalThis.requestAnimationFrame || (cb => setTimeout(cb, 16)))(fn);

function visibleWash(doc) {
  for (const wash of doc.querySelectorAll('#main .sf-wash')) {
    if (!wash.getClientRects().length) continue;
    const style = doc.defaultView.getComputedStyle(wash);
    if (style.display === 'none') continue;
    return { wash, image: style.backgroundImage, color: style.backgroundColor };
  }
  return null;
}

export function bindCreateWashCarry(doc = globalThis.document) {
  if (!doc?.documentElement || typeof MutationObserver !== 'function') return () => {};
  let last = null, token = 0;
  const arrive = () => {
    const page = doc.documentElement.dataset.studioPage || '', mine = ++token, from = last;
    let tries = 0;
    const look = () => {
      if (mine !== token) return;
      const now = visibleWash(doc);
      // Page styles load on demand, so wait until this page's own light is painted.
      if (!now || !now.image || now.image === 'none') { if (++tries < 90) frame(look); else last = null; return; }
      if (from && from.page !== page && from.image !== now.image && !isMotionReduced()) {
        const layer = doc.createElement('i');
        layer.className = 'sf-wash-from'; layer.setAttribute('aria-hidden', 'true');
        layer.style.backgroundImage = from.image; layer.style.backgroundColor = from.color;
        now.wash.append(layer);
        frame(() => frame(() => layer.classList.add('is-leaving')));
        setTimeout(() => layer.remove(), 1300);
        const stage = now.wash.parentElement;
        if (stage) { stage.classList.remove('sf-arriving'); void stage.offsetWidth; stage.classList.add('sf-arriving'); setTimeout(() => stage.classList.remove('sf-arriving'), 900); }
      }
      last = { page, image: now.image, color: now.color };
    };
    frame(look);
  };
  const observer = new MutationObserver(arrive);
  observer.observe(doc.documentElement, { attributes: true, attributeFilter: ['data-studio-page'] });
  arrive();
  return () => observer.disconnect();
}

/**
 * area: selector of the zone that reacts; target: selector of the element inside it that leans.
 * The target receives <prefix>-tilt-x, -tilt-y, -sheen-x, -sheen-y and data-lit while the pointer is over the area.
 */
export function bindStageTilt(host, { area, target, prefix = '--sf', signal, tiltX = 7, tiltY = 9 } = {}) {
  if (!host) return;
  const names = ['-tilt-x', '-tilt-y', '-sheen-x', '-sheen-y'].map(name => prefix + name);
  host.addEventListener('pointermove', event => {
    const element = event.target.closest?.(area)?.querySelector(target);
    if (!element || isMotionReduced()) return;
    const box = element.getBoundingClientRect(); if (!box.width || !box.height) return;
    const clamp = value => Math.max(-.6, Math.min(.6, value));
    const x = clamp((event.clientX - box.left) / box.width - .5), y = clamp((event.clientY - box.top) / box.height - .5);
    element.style.setProperty(names[0], (-y * tiltX).toFixed(2) + 'deg');
    element.style.setProperty(names[1], (x * tiltY).toFixed(2) + 'deg');
    element.style.setProperty(names[2], ((x + .5) * 100).toFixed(1) + '%');
    element.style.setProperty(names[3], ((y + .5) * 100).toFixed(1) + '%');
    element.dataset.lit = 'true';
  }, { signal, passive: true });
  host.addEventListener('pointerout', event => {
    const zone = event.target.closest?.(area);
    if (!zone || zone.contains(event.relatedTarget)) return;
    const element = zone.querySelector(target); if (!element) return;
    for (const name of names) element.style.removeProperty(name);
    delete element.dataset.lit;
  }, { signal });
}
