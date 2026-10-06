import { t } from './i18n.js';
import './locales/composer-video-audio.js';

const tr = (key, values) => t('videoAudio.' + key, values);
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const finite = value => typeof value === 'number' && Number.isFinite(value);
const sourceKey = source => source?.kind === 'asset' && typeof source.assetId === 'string' && source.assetId ? 'asset:' + source.assetId : source?.kind === 'upload' && typeof source.uploadId === 'string' && source.uploadId ? 'upload:' + source.uploadId : '';
const contextKey = context => [context.environmentId || '', context.projectId || ''].join('|');
const fields = ['trimStart', 'trimEnd', 'offset', 'volumeDb', 'fadeIn', 'fadeOut', 'originalVolumeDb'];
const extensions = /\.(wav|mp3|flac|ogg|oga|opus|m4a|aac)$/i;
const maxUpload = 32 * 1024 * 1024;

export function safeVideoAudioUrl(value) {
  return typeof value === 'string' && /^\/api\/(?:comfy|gallery)\//.test(value) && !/[\\\u0000-\u001f]/.test(value) ? value : '';
}

// Save references and a pinned revision. File paths and playback URLs are server-owned.
export function videoAudioTrackPayload(track) {
  if (!track || !sourceKey(track.source)) return null;
  const source = track.source.kind === 'asset' ? { kind: 'asset', assetId: track.source.assetId } : { kind: 'upload', uploadId: track.source.uploadId };
  return { source, ...Object.fromEntries(fields.map(key => [key, track[key] ?? (key === 'trimEnd' ? null : key === 'volumeDb' ? -12 : 0)])),
    ...(track.sourceInfo?.revision ? { sourceInfo: { revision: track.sourceInfo.revision } } : {}) };
}

// The fades end with the audible portion of the soundtrack, including a shorter video.
export function videoAudioAtTime(track, timelineTime, timelineDuration) {
  if (!track || !finite(timelineTime) || !finite(timelineDuration)) return { active: false, time: 0, gain: 0 };
  const start = Number(track.trimStart) || 0, end = track.trimEnd ?? track.sourceInfo?.duration;
  const length = Math.max(0, Math.min(Number(end) - start, timelineDuration - (Number(track.offset) || 0)));
  const at = timelineTime - (Number(track.offset) || 0);
  if (!finite(length) || length <= 0 || at < 0 || at >= length) return { active: false, time: start, gain: 0 };
  let fadeIn = Math.max(0, Number(track.fadeIn) || 0), fadeOut = Math.max(0, Number(track.fadeOut) || 0);
  const sum = fadeIn + fadeOut; if (sum > length) { fadeIn *= length / sum; fadeOut *= length / sum; }
  const fade = Math.min(fadeIn ? at / fadeIn : 1, fadeOut ? (length - at) / fadeOut : 1, 1);
  return { active: true, time: start + at, gain: Math.max(0, Math.min(1, 10 ** ((track.volumeDb ?? -12) / 20) * fade)) };
}

// The composer owns project state, autosave, clip playback and export. This module
// owns soundtrack controls, read-only source selection and synchronized playback.
export function createVideoAudioTrack({ fetcher = (...args) => fetch(...args), escapeHtml = escape, getContext = () => ({}), onChange = () => {}, onBusyChange = () => {} } = {}) {
  const esc = escapeHtml;
  let host = null, controller = null, player = null, frame = null, modal = null, opener = null;
  let epoch = 0, request = null, pickerRequest = null, pickerTimer = null, query = '', offset = 0, total = 0, items = [], loading = false;
  let importing = false, adding = '', error = '', pickerError = '', mountedKey = '', playbackKey = '', originalPlayer = null, originalVolume = 1, playPending = false, playbackFailed = '', playRequest = 0;
  const duration = () => Number(getContext().track?.sourceInfo?.duration) || 0;
  const busy = () => importing;
  const allowed = () => { const context = getContext(); return Boolean(host && context.projectId && context.environmentId && !context.disabled && !importing); };
  const current = (own, key) => host && own === epoch && key === contextKey(getContext()) && !controller?.signal.aborted;
  const seconds = value => Number(value || 0).toLocaleString(undefined, { maximumFractionDigits: 2 });
  const trackLength = track => Math.max(0, (track.trimEnd ?? track.sourceInfo?.duration ?? 0) - (track.trimStart || 0));
  const button = (action, label, disabled = false) => `<button type="button" class="button" data-cva-action="${action}"${disabled ? ' disabled' : ''}>${esc(label)}</button>`;
  const numeric = (key, value, min, max, step = '.1') => `<label class="field"><span>${esc(tr(key))}</span><input data-cva-field="${key}" type="number" min="${min}" max="${max}" step="${step}" value="${esc(value)}" required></label>`;
  function cardMarkup() {
    const context = getContext(), track = context.track, disabled = !allowed();
    return `<section class="cv-audio-card cv-section" aria-labelledby="cv-audio-title"><header><div><h2 id="cv-audio-title">${esc(tr('title'))}</h2><p class="cv-muted cv-small">${esc(tr('help'))}</p></div></header><div class="cv-actions">${button('library', tr(track ? 'changeLibrary' : 'library'), disabled)}${button('upload', tr('upload'), disabled)}</div><input data-cva-upload type="file" accept="audio/*,.wav,.mp3,.flac,.ogg,.oga,.opus,.m4a,.aac" hidden>${track ? `<div class="cv-audio-source"><strong>${esc(track.sourceInfo?.filename || tr('selectedAudio'))}</strong><small>${esc(tr('sourceDuration', { seconds: seconds(duration()) }))}</small>${button('remove', tr('remove'), disabled)}</div><div class="cv-audio-levels">${numeric('offset', track.offset || 0, 0, 3600)}${numeric('volumeDb', track.volumeDb ?? -12, -60, 0, '1')}${numeric('originalVolumeDb', track.originalVolumeDb ?? 0, -60, 0, '1')}</div><p class="cv-muted cv-small">${esc(tr('volumeHelp'))}</p><details class="cv-audio-timing"><summary>${esc(tr('timing'))}</summary><div class="cv-two">${numeric('trimStart', track.trimStart || 0, 0, duration())}${numeric('trimEnd', track.trimEnd ?? duration(), 0, duration())}${numeric('fadeIn', track.fadeIn || 0, 0, duration())}${numeric('fadeOut', track.fadeOut || 0, 0, duration())}</div></details>` : `<p class="cv-muted cv-small">${esc(tr('empty'))}</p>`}<p class="cv-audio-message" data-cva-message role="status" hidden></p></section>`;
  }
  function paint() {
    if (!host) return;
    const context = getContext(), nextKey = contextKey(context);
    if (mountedKey && mountedKey !== nextKey) { epoch++; closePicker({ focus: false }); request?.abort(); importing = false; error = ''; playbackFailed = ''; stop(); }
    mountedKey = nextKey;
    const card = host.querySelector('[data-cva-card]');
    if (card) {
      const markup = cardMarkup(), focus = card.contains(host.ownerDocument.activeElement) && host.ownerDocument.activeElement.matches('[data-cva-field]');
      if (card.dataset.context !== nextKey || !focus && card.dataset.markup !== markup) {
        const open = card.querySelector('details')?.open; card.innerHTML = markup; card.dataset.markup = markup; card.dataset.context = nextKey;
        if (open && card.querySelector('details')) card.querySelector('details').open = true;
      }
      for (const control of card.querySelectorAll('button,input')) control.disabled = !allowed();
      for (const field of card.querySelectorAll('[data-cva-field]')) if (field !== host.ownerDocument.activeElement) field.value = context.track?.[field.dataset.cvaField] ?? (field.dataset.cvaField === 'trimEnd' ? duration() : field.dataset.cvaField === 'volumeDb' ? -12 : 0);
      const overlap = context.track && context.timelineDuration > 0 && context.track.offset >= context.timelineDuration;
      const message = error || playbackFailed || (importing ? tr('importing') : overlap ? tr('noOverlap') : '');
      const status = card.querySelector('[data-cva-message]'); status.textContent = message; status.hidden = !message; status.setAttribute('role', error || playbackFailed ? 'alert' : 'status');
    }
    const row = host.querySelector('[data-cva-track]');
    if (row) {
      const track = context.track, totalDuration = context.timelineDuration || 0, length = track ? trackLength(track) : 0;
      const audible = Math.max(0, Math.min(length, totalDuration - (track?.offset || 0)));
      const left = totalDuration ? Math.min(100, (track?.offset || 0) / totalDuration * 100) : 0;
      const width = totalDuration ? audible / totalDuration * 100 : 0;
      row.innerHTML = `<span class="cv-audio-track-label">♪ ${esc(tr('title'))}</span>${track ? `<div class="cv-audio-track-content"><strong>${esc(track.sourceInfo?.filename || tr('selectedAudio'))}</strong><span>${esc(tr('placement', { start: seconds(track.offset), length: seconds(audible), end: seconds((track.offset || 0) + audible) }))}</span><div class="cv-audio-track-bar" aria-hidden="true"><span style="left:${left}%;width:${width}%"></span></div></div>` : `<span class="cv-muted cv-small">${esc(tr('emptyTrack'))}</span>`}${button('settings', tr(track ? 'edit' : 'add'), !context.projectId)}`;
    }
    sync();
  }
  function validate() {
    const context = getContext(), track = context.track;
    if (!track) return true;
    if (context.timelineDuration > 0 && (track.offset || 0) >= context.timelineDuration) { error = tr('noOverlap'); paint(); return false; }
    return ![...host.querySelectorAll('[data-cva-field]')].some(field => !field.reportValidity());
  }
  function edit(field, report = false) {
    if (!allowed() || !getContext().track || !fields.includes(field.dataset.cvaField)) return;
    const value = field.valueAsNumber, context = getContext(), track = { ...context.track, [field.dataset.cvaField]: value }, end = track.trimEnd ?? duration();
    const validFades = (track.fadeIn || 0) + (track.fadeOut || 0) <= end - track.trimStart + .0001;
    const valid = finite(value) && field.validity.rangeUnderflow === false && field.validity.rangeOverflow === false && track.trimStart >= 0 && end > track.trimStart && end <= duration() + .01 && validFades;
    field.setCustomValidity(valid ? '' : tr(validFades ? 'invalidTiming' : 'invalidFades'));
    if (!valid) { if (report) field.reportValidity(); return; }
    error = ''; onChange(track); paint();
  }
  async function probe(source, revision) {
    const context = getContext(), own = epoch, key = contextKey(context);
    request?.abort(); const activeRequest = request = new AbortController();
    const response = await fetcher(`/api/comfy/environments/${encodeURIComponent(context.environmentId)}/video/audio/probe`, {
      signal: activeRequest.signal, method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: JSON.stringify({ source, ...(revision ? { sourceRevision: revision } : {}) }),
    });
    const data = await response.json();
    if (!current(own, key) || activeRequest.signal.aborted) return null;
    if (!response.ok) throw new Error(data.error?.message || tr('sourceFailed'));
    const info = data.sourceInfo || data;
    if (!finite(info.duration) || info.duration <= 0 || info.duration > 3600 || !safeVideoAudioUrl(info.url)) throw new Error(tr('sourceFailed'));
    return info;
  }
  async function chooseAsset(id) {
    if (!allowed()) return false;
    const own = epoch, key = contextKey(getContext()); let applied = false; importing = true; adding = id; error = ''; pickerError = ''; onBusyChange(); paintPicker(); paint();
    try {
      const source = { kind: 'asset', assetId: id }, info = await probe(source);
      if (!info || !current(own, key) || getContext().disabled) return false;
      onChange({ source, sourceInfo: info, trimStart: 0, trimEnd: null, offset: 0, volumeDb: -12, fadeIn: 0, fadeOut: 0, originalVolumeDb: 0 });
      applied = true;
      closePicker(); return true;
    } catch (problem) { if (current(own, key) && problem.name !== 'AbortError') { error = pickerError = problem.message; } return false; }
    finally { if (current(own, key)) { importing = false; adding = ''; onBusyChange(); paintPicker(); paint(); if (applied) host.querySelector('[data-cva-action=library]')?.focus({ preventScroll: true }); } }
  }
  async function upload(file) {
    if (!file || !allowed()) return false;
    if (!extensions.test(file.name || '') || file.type && !file.type.startsWith('audio/') && file.type !== 'application/ogg') { error = tr('invalidFile'); paint(); return false; }
    if (file.size > maxUpload) { error = tr('tooLarge'); paint(); return false; }
    const own = epoch, key = contextKey(getContext()); importing = true; error = ''; onBusyChange(); paint();
    try {
      const dataUrl = await new Promise((resolve, reject) => { const reader = new host.ownerDocument.defaultView.FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(new Error(tr('invalidFile'))); reader.readAsDataURL(file); });
      if (!current(own, key) || getContext().disabled) return false;
      request?.abort(); const activeRequest = request = new AbortController();
      const context = getContext(), response = await fetcher(`/api/comfy/environments/${encodeURIComponent(context.environmentId)}/video/audio/sources`, {
        signal: activeRequest.signal, method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: JSON.stringify({ name: file.name, dataUrl }),
      });
      const data = await response.json();
      if (!current(own, key) || activeRequest.signal.aborted || getContext().disabled) return false;
      if (!response.ok) throw new Error(data.error?.message || tr('sourceFailed'));
      const info = data.sourceInfo || data;
      if (data.source?.kind !== 'upload' || !sourceKey(data.source) || !finite(info.duration) || info.duration <= 0 || info.duration > 3600 || !safeVideoAudioUrl(info.url)) throw new Error(tr('sourceFailed'));
      onChange({ source: data.source, sourceInfo: info, trimStart: 0, trimEnd: null, offset: 0, volumeDb: -12, fadeIn: 0, fadeOut: 0, originalVolumeDb: 0 }); return true;
    } catch (problem) { if (current(own, key) && problem.name !== 'AbortError') error = problem.message; return false; }
    finally { if (current(own, key)) { importing = false; onBusyChange(); paint(); } }
  }
  async function restore() {
    const context = getContext(), track = context.track;
    if (!track || finite(track.sourceInfo?.duration) && safeVideoAudioUrl(track.sourceInfo?.url) || !context.environmentId) return;
    const own = epoch, key = contextKey(context), identity = sourceKey(track.source); importing = true; onBusyChange(); paint();
    try {
      const info = await probe(track.source, track.sourceInfo?.revision);
      if (info && current(own, key) && sourceKey(getContext().track?.source) === identity) onChange({ ...getContext().track, sourceInfo: info });
    } catch (problem) { if (current(own, key) && problem.name !== 'AbortError') error = problem.message; }
    finally { if (current(own, key)) { importing = false; onBusyChange(); paint(); } }
  }
  function paintPicker() {
    if (!modal) return;
    modal.querySelector('[data-cva-picker-error]').textContent = pickerError;
    modal.querySelector('[data-cva-picker-error]').hidden = !pickerError;
    modal.querySelector('[data-cva-picker-list]').innerHTML = loading ? `<p role="status">${esc(tr('loading'))}</p>` : items.length ? items.map(item => `<article class="cv-audio-asset"><strong>${esc(item.file || item.name)}</strong><small>${esc([item.sourceName, item.folder, finite(item.duration) ? tr('sourceDuration', { seconds: seconds(item.duration) }) : ''].filter(Boolean).join(' · '))}</small><button type="button" class="button" data-cva-asset="${esc(item.id)}"${importing || item.availability !== 'available' ? ' disabled' : ''}>${esc(tr(adding === item.id ? 'importing' : 'use'))}</button></article>`).join('') : `<p class="cv-muted">${esc(tr(query ? 'noMatches' : 'noAssets'))}</p>`;
    modal.querySelector('[data-cva-pages]').innerHTML = `<span>${esc(tr('range', { start: total ? offset + 1 : 0, end: Math.min(total, offset + items.length), total }))}</span><div>${button('previous', tr('previous'), loading || importing || !offset)}${button('next', tr('next'), loading || importing || offset + 24 >= total)}</div>`;
  }
  async function loadAssets() {
    if (!modal) return;
    const own = epoch, key = contextKey(getContext()), currentModal = modal;
    pickerRequest?.abort(); const activeRequest = pickerRequest = new AbortController(); loading = true; pickerError = ''; paintPicker();
    try {
      const params = new URLSearchParams({ mediaType: 'audio', q: query.trim(), sort: 'recent', limit: '24', offset: String(offset) });
      const response = await fetcher('/api/gallery/images?' + params, { signal: activeRequest.signal }), data = await response.json();
      if (!current(own, key) || modal !== currentModal || activeRequest.signal.aborted) return;
      if (!response.ok) throw new Error(data.error?.message || tr('assetFailed'));
      items = (data.items || []).filter(item => item.mediaType === 'audio'); total = Math.max(0, Number(data.total) || 0);
    } catch (problem) { if (current(own, key) && modal === currentModal && !activeRequest.signal.aborted) { pickerError = problem.message; items = []; total = 0; } }
    finally { if (current(own, key) && modal === currentModal && !activeRequest.signal.aborted) { loading = false; paintPicker(); } }
  }
  function openPicker() {
    if (!allowed()) return;
    closePicker({ focus: false }); opener = host.ownerDocument.activeElement;
    query = ''; offset = 0; total = 0; items = []; pickerError = ''; loading = false;
    modal = host.ownerDocument.createElement('dialog'); modal.className = 'cv-audio-picker'; modal.setAttribute('aria-labelledby', 'cv-audio-picker-title');
    modal.innerHTML = `<header><div><h2 id="cv-audio-picker-title">${esc(tr('libraryTitle'))}</h2><p class="cv-muted">${esc(tr('libraryHelp'))}</p></div>${button('close', tr('close'))}</header><input type="search" data-cva-search aria-label="${esc(tr('search'))}" placeholder="${esc(tr('search'))}"><p class="cv-error" data-cva-picker-error role="alert" hidden></p><div data-cva-picker-list></div><footer data-cva-pages></footer>`;
    (host.querySelector('[data-cv-dialogs]') || host).append(modal);
    modal.addEventListener('cancel', event => { event.preventDefault(); closePicker(); });
    const search = event => { if (!event.target.matches('[data-cva-search]') || event.isComposing) return; query = event.target.value; offset = 0; clearTimeout(pickerTimer); pickerRequest?.abort(); pickerTimer = setTimeout(() => void loadAssets(), 180); };
    modal.addEventListener('input', search); modal.addEventListener('compositionend', search);
    modal.addEventListener('click', event => {
      const asset = event.target.closest('[data-cva-asset]'); if (asset && !asset.disabled) { void chooseAsset(asset.dataset.cvaAsset); return; }
      const control = event.target.closest('[data-cva-action]'); if (!control || control.disabled) return;
      if (control.dataset.cvaAction === 'close') closePicker();
      else { offset = Math.max(0, offset + (control.dataset.cvaAction === 'next' ? 24 : -24)); void loadAssets(); }
    });
    modal.showModal(); modal.querySelector('input').focus(); void loadAssets();
  }
  function closePicker({ focus = true } = {}) {
    pickerRequest?.abort(); pickerRequest = null; clearTimeout(pickerTimer);
    const dialog = modal, previous = opener; modal = null; opener = null;
    if (dialog) { dialog.close(); dialog.remove(); }
    if (focus && previous?.isConnected) previous.focus({ preventScroll: true });
  }
  function restoreVideoVolume() {
    const video = originalPlayer; originalPlayer = null;
    if (video && video.volume !== originalVolume) video.volume = originalVolume;
  }
  function stop() {
    if (frame !== null && host) host.ownerDocument.defaultView.cancelAnimationFrame?.(frame);
    frame = null; playRequest++; playPending = false; if (player && !player.paused) player.pause(); restoreVideoVolume();
  }
  function sync() {
    if (!host || !player) return;
    const context = getContext(), track = context.track, video = context.video;
    const identity = contextKey(context) + '|' + sourceKey(track?.source) + '|' + (track?.sourceInfo?.revision || '');
    if (identity !== playbackKey) { stop(); playbackKey = identity; playbackFailed = ''; player.removeAttribute('src'); }
    const url = safeVideoAudioUrl(track?.sourceInfo?.url);
    if (!track || !url || !context.timelinePreview || !video) { stop(); return; }
    if (player.getAttribute('src') !== url) player.setAttribute('src', url);
    if (originalPlayer !== video) { restoreVideoVolume(); originalPlayer = video; originalVolume = video.volume; }
    const videoVolume = Math.max(0, Math.min(1, originalVolume * 10 ** ((track.originalVolumeDb ?? 0) / 20)));
    if (video.volume !== videoVolume) video.volume = videoVolume;
    const mix = videoAudioAtTime(track, context.timelineTime, context.timelineDuration);
    player.playbackRate = video.playbackRate || 1; player.muted = video.muted; player.volume = mix.gain;
    if (Math.abs(player.currentTime - mix.time) > .12) { try { player.currentTime = mix.time; } catch { /* Metadata will retry the seek. */ } }
    if (mix.active && !video.paused && !video.ended && !video.seeking && !playbackFailed) {
      if (player.paused && !playPending && !playbackFailed) {
        playPending = true; const key = playbackKey, token = ++playRequest;
        Promise.resolve(player.play()).catch(() => { if (host && playbackKey === key && playRequest === token) { playbackFailed = tr('previewFailed'); paint(); } }).finally(() => { if (playRequest === token) playPending = false; });
      }
      if (frame === null && host.ownerDocument.defaultView.requestAnimationFrame) frame = host.ownerDocument.defaultView.requestAnimationFrame(() => { frame = null; sync(); });
    } else { if (!player.paused) player.pause(); if (frame !== null) host.ownerDocument.defaultView.cancelAnimationFrame?.(frame); frame = null; }
  }
  function mount(element) {
    unmount(); host = element; controller = new host.ownerDocument.defaultView.AbortController(); const signal = controller.signal;
    player = host.ownerDocument.createElement('audio'); player.hidden = true; player.preload = 'metadata'; player.dataset.cvaPlayer = ''; host.append(player);
    player.addEventListener('loadedmetadata', sync, { signal });
    player.addEventListener('error', () => { if (getContext().timelinePreview && getContext().track) { playbackFailed = tr('previewFailed'); paint(); } }, { signal });
    host.addEventListener('play', event => { if (!event.target.matches('.cv-stage video')) return; playbackFailed = ''; sync(); paint(); }, { signal, capture: true });
    host.addEventListener('input', event => { if (event.target.matches('[data-cva-field]')) edit(event.target); }, { signal });
    host.addEventListener('change', event => { if (event.target.matches('[data-cva-field]')) edit(event.target, true); if (event.target.matches('[data-cva-upload]')) void upload(event.target.files?.[0]); }, { signal });
    host.addEventListener('click', event => {
      const control = event.target.closest('[data-cva-action]'); if (!control || control.disabled || control.closest('.cv-audio-picker')) return;
      const action = control.dataset.cvaAction;
      if (action === 'library') openPicker();
      else if (action === 'upload' && allowed()) host.querySelector('[data-cva-upload]')?.click();
      else if (action === 'remove' && allowed()) { error = ''; onChange(null); stop(); paint(); host.querySelector('[data-cva-action=library]')?.focus({ preventScroll: true }); }
      else if (action === 'settings') { const card = host.querySelector('[data-cva-card]'); card?.scrollIntoView?.({ block: 'nearest' }); card?.querySelector('button')?.focus(); }
    }, { signal });
    paint();
  }
  function unmount() {
    stop(); closePicker({ focus: false }); epoch++; controller?.abort(); request?.abort(); clearTimeout(pickerTimer);
    player?.remove(); player = null; host = null; frame = null; importing = false; adding = ''; mountedKey = ''; playbackKey = ''; error = ''; playbackFailed = '';
  }
  return { mount, unmount, paint, sync, stop, validate, restore, busy };
}
