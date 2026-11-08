// Saved production media stays on its existing local owner. The viewer never
// turns saved plan text into external requests or file/executable URLs.
export function productionPreviewMediaUrl(value) {
  if (typeof value === 'string' && /^\/api\/ai-influencer\/works\/[A-Za-z0-9_-]{1,200}\/assembly\/jobs\/[a-f0-9-]{36}\/(?:file|poster)$/.test(value)) return value;
  if (typeof value === 'string' && /^\/api\/edit-video\/(?:sources|jobs)\/[A-Za-z0-9_-]{1,200}\/(?:file|poster)$/.test(value)) return value;
  if (typeof value !== 'string' || value.length > 2048 || !/^\/api\/(?:gallery|comfy|director|production-materials)\//.test(value)
    || /[\s\\\u0000-\u001f\u007f]/.test(value) || /%2f|%5c/i.test(value)) return '';
  try {
    const url = new URL(value, 'http://awiw.local');
    return url.origin === 'http://awiw.local' && !decodeURIComponent(value.split(/[?#]/)[0]).split('/').some(part => part === '.' || part === '..') ? value : '';
  } catch { return ''; }
}

export function createProductionMediaPreview({ getRoot, labels = () => '' } = {}) {
  let current = null;
  const label = key => labels(key) || ({ preview: 'Full preview', close: 'Close preview', error: 'Preview unavailable. The original record is preserved.' }[key]);
  function pause() {
    const media = current?.media;
    if (media && media.tagName !== 'IMG') { try { media.pause(); } catch { /* unavailable decoder */ } }
  }
  function close() {
    const record = current; if (!record) return;
    current = null; record.events.abort();
    if (record.media.tagName !== 'IMG') { try { record.media.pause(); } catch { /* disconnected media */ } }
    record.media.removeAttribute('src');
    if (record.media.tagName !== 'IMG') { try { record.media.load(); } catch { /* unavailable decoder */ } }
    if (record.dialog.open) { if (record.dialog.close) record.dialog.close(); else record.dialog.removeAttribute('open'); }
    record.dialog.remove();
    if (record.origin?.isConnected) record.origin.focus({ preventScroll: true });
  }
  function open(item, { origin, inlineMedia } = {}) {
    const root = getRoot?.(), type = item?.mediaType;
    if (!root || !['image', 'video', 'audio'].includes(type)) return false;
    const thumbnail = productionPreviewMediaUrl(item.thumbnailUrl), url = productionPreviewMediaUrl(item.mediaUrl) || (type === 'image' ? thumbnail : '');
    if (!url) return false;
    close();
    const doc = root.ownerDocument, win = doc.defaultView, dialog = doc.createElement('dialog'), header = doc.createElement('header'), title = doc.createElement('h2'), dismiss = doc.createElement('button'), body = doc.createElement('div'), message = doc.createElement('p');
    const media = doc.createElement(type === 'image' ? 'img' : type), events = new win.AbortController();
    const record = { dialog, media, events, origin: origin || doc.activeElement };
    current = record;
    dialog.className = 'production-media-dialog'; dialog.dataset.productionMediaPreview = ''; dialog.dataset.mediaType = type;
    const sizeMedia = (width, height) => {
      if (current !== record || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0 || width > 32768 || height > 32768) return;
      dialog.style.setProperty('--production-preview-ratio', String(width / height));
      if (type === 'image') dialog.style.setProperty('--production-preview-natural-width', width + 'px');
    };
    sizeMedia(item.width, item.height);
    const name = typeof item.title === 'string' && item.title ? item.title : label('preview');
    dialog.setAttribute('aria-label', name); title.textContent = name;
    dismiss.type = 'button'; dismiss.className = 'button'; dismiss.textContent = label('close'); dismiss.autofocus = true;
    body.className = 'production-media-body'; media.className = 'production-media-content';
    message.className = 'production-media-error'; message.setAttribute('role', 'status'); message.hidden = true; message.textContent = label('error');
    if (type === 'image') {
      media.alt = name;
      media.addEventListener('load', () => sizeMedia(media.naturalWidth, media.naturalHeight), { signal: events.signal });
    }
    else {
      media.controls = true; media.preload = 'metadata'; media.setAttribute('aria-label', name);
      if (type === 'video') {
        media.playsInline = true; if (thumbnail) media.poster = thumbnail;
        // Owned metadata can size the dialog before the browser decodes its
        // first frame. This avoids a wide placeholder for a portrait video.
        if (Number.isFinite(item.width) && Number.isFinite(item.height) && item.width > 0 && item.height > 0 && item.width <= 32768 && item.height <= 32768)
          media.style.setProperty('--production-video-ratio', String(item.width / item.height));
        // The thumbnail's small intrinsic size must not size the full viewer.
        const sizeVideo = () => {
          if (current !== record) return;
          if (media.videoWidth > 0 && media.videoHeight > 0) {
            media.style.setProperty('--production-video-ratio', String(media.videoWidth / media.videoHeight));
            sizeMedia(media.videoWidth, media.videoHeight);
          }
          if (media.readyState >= 2) media.removeAttribute('poster');
        };
        if (inlineMedia?.getAttribute('src') === url && inlineMedia.videoWidth > 0 && inlineMedia.videoHeight > 0) {
          media.style.setProperty('--production-video-ratio', String(inlineMedia.videoWidth / inlineMedia.videoHeight));
          sizeMedia(inlineMedia.videoWidth, inlineMedia.videoHeight);
        }
        for (const event of ['loadedmetadata', 'loadeddata', 'resize']) media.addEventListener(event, sizeVideo, { signal: events.signal });
        media.addEventListener('loadeddata', () => {
          if (current !== record || media.currentTime !== 0) return;
          // Paint the decoded first frame while staying paused, including when
          // the inline player was never started and had no saved seek position.
          try { media.currentTime = 0; } catch { /* source is not seekable */ }
        }, { once: true, signal: events.signal });
      }
      if (inlineMedia && inlineMedia.tagName?.toLowerCase() === type && inlineMedia.getAttribute('src') === url) {
        const time = inlineMedia.currentTime, volume = inlineMedia.volume, muted = inlineMedia.muted;
        try { inlineMedia.pause(); } catch { /* unavailable decoder */ }
        media.volume = Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : 1; media.muted = Boolean(muted);
        media.addEventListener('loadedmetadata', () => {
          if (current !== record || !Number.isFinite(time) || time <= 0) return;
          try { media.currentTime = Number.isFinite(media.duration) ? Math.min(time, media.duration) : time; } catch { /* source is not seekable */ }
        }, { once: true, signal: events.signal });
      }
    }
    media.addEventListener('error', () => { if (current === record) { message.hidden = false; media.hidden = true; dialog.dataset.previewState = 'error'; } }, { signal: events.signal });
    dismiss.addEventListener('click', close, { signal: events.signal });
    dialog.addEventListener('cancel', event => { event.preventDefault(); close(); }, { signal: events.signal });
    dialog.addEventListener('close', close, { signal: events.signal });
    // A click on the native backdrop targets the dialog itself. Coordinates
    // distinguish that from an empty part of the dialog's own surface.
    dialog.addEventListener('click', event => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) close();
    }, { signal: events.signal });
    header.append(title, dismiss); body.append(media, message); dialog.append(header, body); root.append(dialog);
    media.src = url;
    try { if (dialog.showModal) dialog.showModal(); else dialog.setAttribute('open', ''); }
    catch { close(); return false; }
    return true;
  }
  return { open, close, pause };
}
