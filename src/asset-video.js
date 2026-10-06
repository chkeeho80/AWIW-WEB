// Videos acquire their source only after an intentional hover/focus or Play.
// The controller is reusable by workspaces; rendering and provider URLs stay outside it.
export function createAssetVideos({ getRoot, getDocument = () => globalThis.document,
  // Hover previews are intentional media playback. Follow the visible AWIW
  // setting so a separate browser/OS signal cannot silently disable them.
  reducedMotion = () => !!getDocument()?.body?.classList.contains('reduce-motion'),
  observerFactory = callback => typeof IntersectionObserver === 'function' ? new IntersectionObserver(callback, { threshold: 0.01 }) : null,
} = {}) {
  const records = new Map(); let observer = null, documentController = null;
  const hidden = record => getDocument()?.hidden || record.video.closest?.('[hidden],[inert]') || record.video.closest?.('dialog') && !record.video.closest('dialog').open;
  function setState(record, value) { record.holder.dataset.videoState = value; }
  function stop(record, release = record.hover) {
    clearTimeout(record.timer); record.timer = null;
    record.token++; record.wanted = false;
    record.video.pause();
    if (record.hover || release) {
      try { record.video.currentTime = 0; } catch {}
      if (record.video.hasAttribute('src')) { record.video.removeAttribute('src'); record.video.load(); }
      setState(record, 'poster');
    } else if (record.holder.dataset.videoState !== 'error') setState(record, record.video.readyState >= 2 ? 'paused' : 'poster');
  }
  async function play(record, explicit = false) {
    if (hidden(record) || !record.video.isConnected || !explicit && reducedMotion()) return;
    for (const other of records.values()) if (other !== record && other.hover) stop(other);
    const retry = record.holder.dataset.videoState === 'error';
    const token = ++record.token; record.wanted = true; setState(record, 'loading');
    const url = record.video.dataset.videoSrc;
    if (!url) { setState(record, 'error'); return; }
    if (record.video.getAttribute('src') !== url) record.video.setAttribute('src', url);
    else if (retry) record.video.load();
    if (record.hover) { record.video.muted = true; record.video.loop = true; }
    try {
      await record.video.play();
      if (token !== record.token) { if (!record.wanted) record.video.pause(); return; }
      if (hidden(record) || !record.video.isConnected) { stop(record); return; }
      setState(record, 'playing');
    } catch {
      if (token !== record.token) return;
      record.wanted = false; record.video.pause(); setState(record, 'error');
    }
  }
  function sync() {
    const root = getRoot?.(), videos = new Set(root?.querySelectorAll?.('video[data-asset-video]') || []);
    for (const [video, record] of records) if (!videos.has(video)) {
      stop(record, true); observer?.unobserve(record.holder); record.events.abort(); records.delete(video);
    }
    if (!root) return;
    if (!documentController) {
      documentController = new AbortController();
      getDocument()?.addEventListener?.('visibilitychange', () => { if (getDocument()?.hidden) pauseAll(); }, { signal: documentController.signal });
      observer = observerFactory(entries => { for (const entry of entries) if (!entry.isIntersecting) for (const record of records.values()) if (record.holder === entry.target) stop(record); });
    }
    for (const video of videos) {
      if (records.has(video)) { if (hidden(records.get(video))) stop(records.get(video)); continue; }
      const holder = video.closest('[data-asset-video-holder]'), hover = video.dataset.assetVideo === 'hover';
      if (!holder) continue;
      const record = { video, holder, hover, events: new AbortController(), wanted: false, token: 0, timer: null };
      records.set(video, record); const signal = record.events.signal;
      if (hover) {
        const target = holder.closest('[data-video-hover]') || holder;
        target.addEventListener('pointerenter', event => { if (event.pointerType !== 'touch') { clearTimeout(record.timer); record.timer = setTimeout(() => { record.timer = null; play(record); }, 160); } }, { signal });
        target.addEventListener('pointerleave', () => stop(record), { signal });
        target.addEventListener('focusin', () => play(record), { signal });
        target.addEventListener('focusout', event => { if (!target.contains(event.relatedTarget)) stop(record); }, { signal });
      } else {
        holder.querySelector('[data-video-play]')?.addEventListener('click', () => play(record, true), { signal });
        video.addEventListener('playing', () => { if (hidden(record)) stop(record); else setState(record, 'playing'); }, { signal });
        video.addEventListener('pause', () => { if (['playing', 'paused'].includes(holder.dataset.videoState)) setState(record, 'paused'); }, { signal });
      }
      video.addEventListener('error', () => { record.token++; record.wanted = false; video.pause(); setState(record, 'error'); }, { signal });
      holder.querySelector('img.asset-video-poster')?.addEventListener('error', event => { event.target.hidden = true; }, { signal });
      observer?.observe(holder);
    }
  }
  function pauseAll() { for (const record of records.values()) stop(record); }
  function dispose() {
    for (const record of records.values()) { stop(record, true); record.events.abort(); }
    records.clear(); observer?.disconnect(); observer = null; documentController?.abort(); documentController = null;
  }
  return { sync, pauseAll, dispose };
}
