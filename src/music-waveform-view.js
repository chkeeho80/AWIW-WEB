import { createGalleryAudioWaveforms } from './gallery-audio-waveforms.js';

const identifier = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(value);
const positive = value => Number.isFinite(value) && value > 0;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[char]));
const time = value => {
  const seconds = Number.isFinite(value) ? Math.max(0, value) : 0;
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
};

// This view reads the existing registered-file waveform endpoint. It never
// imports an asset, decodes audio, changes a draft, or replaces the audio owner.
export function createMusicWaveformView({ getRoot, request, waveformPath, onRangeChange = () => {}, labels = {} } = {}) {
  let root, audio, observer, events, disposed = false, value = {}, previewRange = null;
  const text = (key, fallback) => typeof labels[key] === 'function' ? labels[key]() : labels[key] || fallback;
  const waveforms = createGalleryAudioWaveforms({
    getRoot: () => disposed ? null : root,
    request: path => request(path.replace('?bins=192','?bins=72')),
    ...(waveformPath ? { pathForId: waveformPath } : {}),
    unavailableText: () => text('unavailable', 'Waveform unavailable'),
  });
  const duration = () => positive(value.sourceDuration) ? value.sourceDuration
    : positive(audio?.duration) ? audio.duration : Number(root?.querySelector('canvas')?.dataset.waveformDuration) || 0;
  const rangeLimit = () => Math.max(duration(), positive(value.totalDuration) ? value.totalDuration : 0);
  const editable = () => value.editable === true && positive(value.sourceDuration) && value.range
    && Number.isFinite(value.range.start) && Number.isFinite(value.range.end);
  const timelineDuration = () => editable() ? rangeLimit() : duration();

  function paint() {
    if (!root) return;
    const canvas = root.querySelector('canvas'), plot = root.querySelector('.music-waveform-plot');
    const seconds = duration(), timeline = timelineDuration(), ready = canvas?.dataset.waveformState === 'ready';
    root.dataset.waveformState = canvas?.dataset.waveformState || 'pending';
    // Existing samples occupy only the original recording. A requested ending
    // extension stays blank until a later generation actually produces it.
    canvas.style.width = (positive(timeline) ? clamp(seconds / timeline, 0, 1) * 100 : 100) + '%';
    const help = root.querySelector('[data-audio-waveform-help]');
    help.hidden = ready;
    help.textContent = text(root.dataset.waveformState === 'unavailable' ? 'unavailable' : 'preparing', root.dataset.waveformState === 'unavailable' ? 'Waveform unavailable' : 'Preparing waveform');
    const position = clamp(Number(audio?.currentTime) || 0, 0, seconds || 0);
    const marker = root.querySelector('.music-waveform-playhead');
    marker.hidden = !ready || !audio || !positive(seconds);
    marker.style.left = (positive(timeline) ? position / timeline * 100 : 0) + '%';
    root.querySelector('[data-mw-position]').textContent = time(position);
    root.querySelector('[data-mw-duration]').textContent = positive(timeline) ? time(timeline) : '—';
    const canSeek = Boolean(ready && audio && positive(seconds));
    plot.setAttribute('role', canSeek ? 'slider' : 'img');
    plot.setAttribute('aria-label', text(canSeek ? 'seek' : 'waveform', canSeek ? 'Seek audio' : 'Audio waveform'));
    plot.tabIndex = canSeek ? 0 : -1;
    for (const [key, content] of Object.entries({ 'aria-valuemin':'0', 'aria-valuemax':String(seconds), 'aria-valuenow':String(position), 'aria-valuetext':time(position) })) {
      if (canSeek) plot.setAttribute(key, content); else plot.removeAttribute(key);
    }
    const range = previewRange || value.range;
    const showRange = editable() && ready && positive(seconds);
    const selection = root.querySelector('.music-waveform-selection');
    selection.hidden = !showRange;
    if (showRange) {
      const start = clamp(range.start, 0, timeline), end = clamp(range.end, 0, timeline);
      selection.style.left = start / timeline * 100 + '%';
      selection.style.width = Math.max(0, end - start) / timeline * 100 + '%';
    }
    const controls = root.querySelector('.music-waveform-range');
    controls.hidden = !editable();
    for (const name of ['start', 'end']) {
      const input = controls.querySelector('[data-mw-range=' + name + ']');
      input.max = String(rangeLimit());
      input.disabled = !editable();
      input.value = String(editable() ? clamp(range[name], 0, rangeLimit()) : 0);
      input.setAttribute('aria-valuetext', time(Number(input.value)));
      controls.querySelector('[data-mw-range-time=' + name + ']').textContent = time(Number(input.value));
    }
  }

  function seek(seconds) {
    if (!audio || root?.dataset.waveformState !== 'ready' || !positive(duration())) return;
    try { audio.currentTime = clamp(seconds, 0, duration()); paint(); } catch { /* The native player owns unavailable or unloaded media. */ }
  }
  function detachAudio() {
    if (audio) for (const name of ['timeupdate', 'loadedmetadata', 'durationchange', 'seeking', 'ended']) audio.removeEventListener(name, paint);
    audio = null;
  }
  function bind(nextRoot) {
    events?.abort(); observer?.disconnect(); root = nextRoot;
    if (!root) return;
    const view = root.ownerDocument.defaultView;
    events = new view.AbortController();
    root.innerHTML = `<div class="music-waveform-plot"><canvas width="768" height="96" data-audio-waveform data-waveform-state="pending" aria-label="${escape(text('waveform', 'Audio waveform'))}"></canvas><span class="music-waveform-selection" aria-hidden="true" hidden></span><span class="music-waveform-playhead" aria-hidden="true" hidden></span></div><span class="music-waveform-help" data-audio-waveform-help role="status">${escape(text('preparing', 'Preparing waveform'))}</span><div class="music-waveform-times"><span data-mw-position>0:00</span><span data-mw-duration>—</span></div><div class="music-waveform-range" hidden>${['start', 'end'].map(name => `<label><span>${escape(text(name, name === 'start' ? 'Edit from' : 'Edit until'))}</span><input type="range" min="0" max="0" step="any" data-mw-range="${name}" aria-label="${escape(text(name, name === 'start' ? 'Edit from' : 'Edit until'))}"><output data-mw-range-time="${name}">0:00</output></label>`).join('')}</div>`;
    root.classList.add('music-waveform-view');
    const options = { signal: events.signal }, plot = root.querySelector('.music-waveform-plot');
    plot.addEventListener('click', event => { const bounds = plot.getBoundingClientRect(); if (bounds.width > 0) seek((event.clientX - bounds.left) / bounds.width * timelineDuration()); }, options);
    plot.addEventListener('keydown', event => {
      const position = Number(audio?.currentTime) || 0;
      const values = { ArrowLeft: position - 5, ArrowRight: position + 5, Home: 0, End: duration() };
      if (!Object.hasOwn(values, event.key) || plot.tabIndex < 0) return;
      const next = values[event.key];
      event.preventDefault(); seek(next);
    }, options);
    root.addEventListener('input', event => {
      const name = event.target.dataset.mwRange;
      if (!['start', 'end'].includes(name) || !editable()) return;
      const next = Number(event.target.value), previous = previewRange || value.range;
      previewRange = { ...previous, [name]: next };
      if (name === 'start') previewRange.start = Math.min(next, previewRange.end);
      else previewRange.end = Math.max(next, previewRange.start);
      paint();
    }, options);
    root.addEventListener('change', event => {
      const name = event.target.dataset.mwRange;
      if (!['start', 'end'].includes(name) || !editable()) return;
      const next = previewRange || { ...value.range, [name]: Number(event.target.value) };
      const committed = { start: clamp(next.start, 0, rangeLimit()), end: clamp(next.end, 0, rangeLimit()) };
      value = { ...value, range: committed }; previewRange = null; paint();
      onRangeChange({ ...committed });
    }, options);
    if (view.MutationObserver) {
      observer = new view.MutationObserver(paint);
      observer.observe(root.querySelector('canvas'), { attributes: true, attributeFilter: ['data-waveform-state', 'data-waveform-duration'] });
    }
  }

  return {
    update(next = {}) {
      if (disposed) return;
      const nextRoot = getRoot?.();
      const rebound = nextRoot !== root;
      if (rebound) bind(nextRoot);
      if (!root) { detachAudio(); return; }
      if (rebound || value.assetId !== next.assetId || value.revision !== next.revision || value.range?.start !== next.range?.start || value.range?.end !== next.range?.end) previewRange = null;
      value = next;
      const nextAudio = next.audio || null;
      if (nextAudio !== audio) {
        detachAudio(); audio = nextAudio;
        if (audio) for (const name of ['timeupdate', 'loadedmetadata', 'durationchange', 'seeking', 'ended']) audio.addEventListener(name, paint);
      }
      const available = identifier(next.assetId);
      root.hidden = !available;
      const canvas = root.querySelector('canvas'), key = JSON.stringify([next.assetId, next.revision || '']);
      if (available && canvas.dataset.audioWaveformKey !== key) {
        canvas.dataset.audioWaveform = next.assetId; canvas.dataset.audioWaveformKey = key; canvas.dataset.waveformState = 'pending';
        delete canvas.dataset.waveformDuration;
        const help = root.querySelector('[data-audio-waveform-help]'); help.textContent = text('preparing', 'Preparing waveform'); help.hidden = false;
        canvas.getContext?.('2d')?.clearRect(0, 0, canvas.width, canvas.height);
      }
      paint(); if (available) waveforms.sync();
    },
    dispose() { disposed = true; events?.abort(); observer?.disconnect(); detachAudio(); waveforms.dispose(); root = null; },
  };
}
