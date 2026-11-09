import { iconPath } from './icons.js';

const identifier = /^[A-Za-z0-9_-]{1,200}$/;
const previewIdentifier = /^preview_[a-f0-9]{24}$/;
const mediaTypes = new Set(['image', 'video', 'audio']);

// Tool text, Markdown, remote URLs and local paths never become media sources.
// Every request goes back through the exact saved room/message binding.
export function synaviquePreviewItem(item, { roomId, messageId } = {}) {
  if (typeof roomId !== 'string' || typeof messageId !== 'string' || !identifier.test(roomId) || !identifier.test(messageId) || typeof item?.id !== 'string' || !previewIdentifier.test(item.id) || !mediaTypes.has(item.mediaType)) return null;
  const base = `/api/synavique/rooms/${roomId}/messages/${messageId}/media/${item.id}`;
  if (item.fileUrl != null && item.fileUrl !== `${base}/file` || item.previewUrl != null && item.previewUrl !== `${base}/preview`) return null;
  return { id: item.id, mediaType: item.mediaType, title: typeof item.title === 'string' ? item.title.slice(0, 240) : '',
    caption: typeof item.caption === 'string' ? item.caption.slice(0, 1600) : '', revision: typeof item.revision === 'string' ? item.revision.slice(0, 128) : '',
    unavailable: item.status === 'unavailable' || Boolean(item.error),
    fileUrl: `${base}/file`, previewUrl: `${base}/preview`,
    width: Number(item.width) || 0, height: Number(item.height) || 0 };
}

export function createSynaviqueMediaPreviews({ getRoot, labels = () => '' } = {}) {
  const messages = new Map();
  let current = null;
  const label = key => labels(key) || ({ image: 'Image', video: 'Video', audio: 'Audio', open: 'View larger', close: 'Close', unavailable: 'Preview unavailable. The original record is preserved.' }[key] || key);
  const element = (document, tag, className, text) => {
    const value = document.createElement(tag);
    if (className) value.className = className;
    if (text != null) value.textContent = text;
    return value;
  };
  const icon = (document, name) => { const value = element(document, 'img', 'icon'); value.src = iconPath(name); value.alt = ''; value.setAttribute('aria-hidden', 'true'); return value; };
  function stop(media) {
    if (!media || media.tagName === 'IMG') return;
    try { media.pause(); } catch { /* decoder may be unavailable */ }
  }
  function release(media) {
    stop(media); media?.removeAttribute('src');
    if (media && media.tagName !== 'IMG') { try { media.load(); } catch { /* disconnected decoder */ } }
  }
  function close({ focus = true } = {}) {
    const value = current; if (!value) return;
    current = null; value.events.abort(); release(value.media);
    if (value.dialog.open) { try { value.dialog.close(); } catch { value.dialog.removeAttribute('open'); } }
    value.dialog.remove();
    if (focus && value.origin?.isConnected) value.origin.focus({ preventScroll: true });
  }
  function open(record) {
    const root = getRoot?.(); if (!root) return false;
    close({ focus: false });
    const document = root.ownerDocument, events = new document.defaultView.AbortController();
    const dialog = element(document, 'dialog', 'synavique-result-dialog'), heading = element(document, 'header', 'synavique-result-dialog-heading');
    const title = element(document, 'h2', '', record.item.title || label(record.item.mediaType));
    const dismiss = element(document, 'button', 'synavique-result-close'); dismiss.append(icon(document, 'x'));
    dismiss.type = 'button'; dismiss.title = label('close'); dismiss.setAttribute('aria-label', label('close')); dismiss.autofocus = true;
    heading.append(title, dismiss);
    const media = element(document, record.item.mediaType === 'image' ? 'img' : record.item.mediaType, 'synavique-result-large');
    const error = element(document, 'p', 'synavique-result-unavailable', label('unavailable')); error.hidden = true; error.setAttribute('role', 'status');
    if (record.item.mediaType === 'image') media.alt = record.item.title || label('image');
    else {
      stop(record.media); media.controls = true; media.preload = 'metadata'; media.playsInline = true;
      const time = record.media.currentTime, volume = record.media.volume, muted = record.media.muted;
      media.volume = Number.isFinite(volume) ? volume : 1; media.muted = Boolean(muted);
      media.addEventListener('loadedmetadata', () => { if (Number.isFinite(time) && time > 0) { try { media.currentTime = Math.min(time, media.duration || time); } catch { /* unseekable source */ } } }, { once: true, signal: events.signal });
    }
    media.addEventListener('error', () => { media.hidden = true; error.hidden = false; }, { signal: events.signal });
    dismiss.addEventListener('click', () => close(), { signal: events.signal });
    dialog.addEventListener('cancel', event => { event.preventDefault(); close(); }, { signal: events.signal });
    dialog.addEventListener('close', () => close(), { signal: events.signal });
    dialog.addEventListener('click', event => {
      if (event.target !== dialog) return;
      const bounds = dialog.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) close();
    }, { signal: events.signal });
    dialog.dataset.mediaType = record.item.mediaType; dialog.setAttribute('aria-label', title.textContent);
    dialog.append(heading, media, error); root.append(dialog);
    current = { dialog, media, events, origin: record.open, record };
    media.src = record.item.fileUrl;
    try { if (dialog.showModal) dialog.showModal(); else dialog.setAttribute('open', ''); } catch { close({ focus: false }); return false; }
    return true;
  }
  function remove(record) {
    if (current?.record === record) close({ focus: false });
    release(record.media); record.events.abort(); record.node.remove();
  }
  function card(item, document) {
    const events = new document.defaultView.AbortController(), node = element(document, 'figure', 'synavique-result-card');
    const visual = element(document, 'div', 'synavique-result-visual'), title = element(document, 'strong', 'synavique-result-title');
    const caption = element(document, 'p', 'synavique-result-caption');
    const media = element(document, item.mediaType === 'image' ? 'img' : item.mediaType, 'synavique-result-media');
    const unavailable = element(document, 'p', 'synavique-result-unavailable', label('unavailable')); unavailable.hidden = true; unavailable.setAttribute('role', 'status');
    const openButton = element(document, 'button', 'synavique-result-expand'); openButton.append(icon(document, 'scan'));
    openButton.type = 'button'; openButton.title = label('open'); openButton.setAttribute('aria-label', label('open'));
    const record = { item, node, media, title, caption, events, open: openButton };
    node.dataset.previewId = item.id; node.dataset.mediaType = item.mediaType;
    if (item.mediaType === 'image') {
      media.alt = item.title || label('image'); media.loading = 'lazy'; media.decoding = 'async';
      const imageButton = element(document, 'button', 'synavique-result-image'); imageButton.type = 'button'; imageButton.setAttribute('aria-label', label('open'));
      imageButton.append(media); visual.append(imageButton); record.imageButton = imageButton;
      imageButton.addEventListener('click', () => open(record), { signal: events.signal });
    } else {
      media.controls = true; media.preload = 'metadata'; media.playsInline = true;
      media.setAttribute('aria-label', item.title || label(item.mediaType));
      visual.append(media);
    }
    const heading = element(document, 'figcaption', 'synavique-result-heading'); heading.append(title);
    if (item.mediaType !== 'audio') { heading.append(openButton); openButton.addEventListener('click', () => open(record), { signal: events.signal }); }
    const showUnavailable = () => { media.hidden = true; unavailable.hidden = false; openButton.disabled = true; if (record.imageButton) record.imageButton.disabled = true; node.dataset.previewState = 'error'; };
    media.addEventListener('error', showUnavailable, { signal: events.signal });
    visual.append(unavailable); node.append(visual, heading, caption);
    if (item.unavailable) showUnavailable();
    else media.src = item.mediaType === 'image' ? item.previewUrl : item.fileUrl;
    return record;
  }
  function render(container, values, context) {
    const key = `${context.roomId}/${context.messageId}`, previous = messages.get(key) || new Map(), next = new Map();
    const seen = new Set();
    for (const value of Array.isArray(values) ? values.slice(0, 24) : []) {
      const item = synaviquePreviewItem(value, context); if (!item || seen.has(item.id)) continue;
      seen.add(item.id);
      let record = previous.get(item.id);
      const signature = [item.mediaType, item.revision, item.fileUrl, item.previewUrl, item.unavailable].join('|');
      if (record?.signature !== signature) { if (record) remove(record); record = card(item, container.ownerDocument); record.signature = signature; }
      record.item = item; record.title.textContent = item.title || label(item.mediaType); record.title.title = record.title.textContent;
      record.caption.textContent = item.caption; record.caption.hidden = !item.caption;
      if (record.media.tagName === 'IMG') record.media.alt = record.title.textContent;
      next.set(item.id, record);
      const position = next.size - 1;
      if (container.children[position] !== record.node) container.insertBefore(record.node, container.children[position] || null);
    }
    for (const [id, record] of previous) if (!next.has(id)) remove(record);
    if (next.size) messages.set(key, next); else messages.delete(key);
    container.hidden = !next.size;
  }
  function drop(roomId, messageId) {
    const key = `${roomId}/${messageId}`, records = messages.get(key); if (!records) return;
    for (const record of records.values()) remove(record);
    messages.delete(key);
  }
  function reset() { close({ focus: false }); for (const records of messages.values()) for (const record of records.values()) remove(record); messages.clear(); }
  return { render, drop, reset, close, get isOpen() { return Boolean(current); } };
}
