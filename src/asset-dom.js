// Keep the complete parent chain of active video nodes connected. Moving a video
// through a detached template can reset playback even when the element is reused.
export function patchAssetMedia(current, next) {
  const media = [...current.querySelectorAll('[data-asset-media-key]')];
  const nextMedia = [...next.querySelectorAll('[data-asset-media-key]')];
  if (!media.some(node => nextMedia.some(candidate => node.getAttribute('data-asset-media-key') === candidate.getAttribute('data-asset-media-key')))) return false;
  const before = [...current.children]; const retained = new Set(); let cursor = current.firstElementChild;
  for (const candidate of [...next.children]) {
    const key = candidate.getAttribute('data-asset-media-key');
    const previous = before.find(node => !retained.has(node) && (key ? node.getAttribute('data-asset-media-key') === key : node.className === candidate.className));
    let node = candidate;
    if (previous && (key || previous.outerHTML === candidate.outerHTML || patchAssetMedia(previous, candidate))) node = previous;
    retained.add(node);
    if (node !== cursor) current.insertBefore(node, cursor); else cursor = cursor.nextElementSibling;
  }
  for (const node of [...current.children]) if (!retained.has(node)) node.remove();
  current.className = next.className;
  if (current.attributes && next.attributes) {
    for (const attribute of [...current.attributes]) if (!next.hasAttribute(attribute.name)) current.removeAttribute(attribute.name);
    for (const attribute of [...next.attributes]) if (current.getAttribute(attribute.name) !== attribute.value) current.setAttribute(attribute.name, attribute.value);
  }
  return true;
}

// Polling must not detach unchanged image elements or their browser decode cache.
export function patchAssetCards(current, next, attribute) {
  const old = new Map([...current.children].map(node => [node.getAttribute(attribute), node]));
  let cursor = current.firstElementChild; const retained = new Set();
  for (const candidate of [...next.children]) {
    const key = candidate.getAttribute(attribute), previous = key ? old.get(key) : null;
    const node = previous && (previous.outerHTML === candidate.outerHTML || patchAssetMedia(previous, candidate)) ? previous : candidate;
    if (previous && node !== previous) {
      const images = [...previous.querySelectorAll('img')];
      for (const image of [...candidate.querySelectorAll('img')]) {
        const existing = images.find(oldImage => oldImage.outerHTML === image.outerHTML);
        if (existing) { image.replaceWith(existing); images.splice(images.indexOf(existing), 1); }
      }
    }
    retained.add(node);
    if (node !== cursor) current.insertBefore(node, cursor);
    else cursor = cursor.nextElementSibling;
  }
  for (const node of [...current.children]) if (!retained.has(node)) node.remove();
  current.className = next.className;
}

export function patchAssetWorkspace(current, next, { gridSelector, cardAttribute, inputSelector, preserveSelectors = [] }) {
  const scroll = current.matches('.asset-library-scroll') ? { top: current.scrollTop, left: current.scrollLeft } : null;
  const byClass = new Map([...current.children].map(node => [node.classList[0], node]));
  const retained = new Set(); let cursor = current.firstElementChild;
  for (const candidate of [...next.children]) {
    const previous = byClass.get(candidate.classList[0]); let node = candidate;
    if (previous && (previous.outerHTML === candidate.outerHTML || preserveSelectors.some(selector => candidate.matches(selector)))) node = previous;
    else if (previous && candidate.matches(gridSelector)) { patchAssetCards(previous, candidate, cardAttribute); node = previous; }
    // Keep the scrolling pane attached while reconciling its nested grid. Replacing
    // this wrapper during polling would reset scrolling and detach decoded media.
    else if (previous && candidate.matches('.asset-library-scroll')) {
      patchAssetWorkspace(previous, candidate, { gridSelector, cardAttribute, inputSelector, preserveSelectors });
      node = previous;
    }
    else if (previous && inputSelector) {
      const input = previous.querySelector(inputSelector), replacement = candidate.querySelector(inputSelector);
      if (input && replacement) replacement.replaceWith(input);
    }
    retained.add(node);
    if (node !== cursor) current.insertBefore(node, cursor); else cursor = cursor.nextElementSibling;
  }
  for (const node of [...current.children]) if (!retained.has(node)) node.remove();
  if (scroll) { current.scrollTop = scroll.top; current.scrollLeft = scroll.left; }
}
