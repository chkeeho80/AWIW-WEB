// Edit > Video as one stage. The video stands in the middle and keeps playing; its whole length lies under it as a
// film whose two ends are pulled to trim, with the captions over the film and the sound under it. The tools are words
// under the film, the tool in hand shows its few words beside the picture, and the picture itself is where things are
// moved. The saving, rendering and upload engine is edit-video.js; this file draws and listens only.
import { t } from './i18n.js';
import { logicalRect, pageZoom } from './ui-geometry.js';
import { renderIcon } from './icons.js';
import { videoEditCaptionCues, videoEditMediaUrl, changeVideoEditCaption, videoEditFingerprint } from './edit-video-state.js';
import { videoEditUpscaleStatus, videoEditUpscaleWithDefaults } from './edit-video-upscale.js';
import { videoEditResultState } from './edit-video-view.js';
import { createImagePostprocessingSignature } from './image-postprocessing-signature.js';
import './locales/edit-video-stage.js';
import { environmentForNewWork } from './composer-execution-environment.js';

const tr = (key, values) => t('editVideoStage.' + key, values);
const h = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const f1 = value => (Math.round(Number(value) * 10) / 10).toFixed(1);
const sign = value => (value > 0 ? '+' : '') + Math.round(value);
const TOOLS = ['source', 'frame', 'captions', 'audio', 'color', 'text', 'upscale'];
const RATIOS = [['original', null, null], ['portrait', 1080, 1920], ['landscape', 1920, 1080], ['square', 1080, 1080]];
const RATIO_NAMES = { portrait: '9:16', landscape: '16:9', square: '1:1' };
// What a colour word shows (−100…+100 around "as it is") and what the saved setting holds.
const COLORS = { brightness: { min: -50, max: 50, show: v => v * 100, keep: v => v / 100 }, contrast: { min: -50, max: 100, show: v => (v - 1) * 100, keep: v => 1 + v / 100 }, saturation: { min: -100, max: 100, show: v => (v - 1) * 100, keep: v => 1 + v / 100 } };
const running = job => ['queued', 'running', 'stopping'].includes(job?.status);
const ratioOf = canvas => RATIOS.find(([, w, hgt]) => w === canvas.width && hgt === canvas.height)?.[0] || 'custom';

// Settings from the earlier editor that this screen no longer shows are switched off when a work is opened, so nothing
// is applied that the screen cannot show. Returns true when something was changed.
export function retireHiddenVideoEditSettings(draft) {
  if (!draft) return false; const before = videoEditFingerprint(draft);
  if (draft.title) draft.title.enabled = false; if (draft.letterbox) draft.letterbox.enabled = false; draft.colorTransform = null;
  if (draft.color) draft.color.gamma = 1; if (draft.output) { draft.output.fps = null; draft.output.format = 'mp4'; }
  if (draft.watermark?.enabled && draft.watermark.type !== 'signature') draft.watermark.enabled = false;
  return videoEditFingerprint(draft) !== before;
}

export function renderVideoEditStage(state) {
  if (!state.work) return `<section class="evs is-waiting" data-evs><div class="evs-note" role="status" data-ev-error>${h(state.error || tr('loading'))}</div></section>`;
  const tools = TOOLS.map(id => `<button type="button" data-ev-action="select-tool" data-ev-panel="${id}" aria-pressed="${state.panel === id}">${h(tr('tool_' + id))}</button>`).join('');
  return `<section class="evs" data-evs><div class="evs-glow" data-evs-glow></div><div class="evs-veil"></div>
    <div class="evs-bar" data-evs-bar></div>
    <div class="evs-notes"><div class="evs-note is-bad" role="alert" data-ev-error hidden></div><div class="evs-note" role="status" data-ev-recovery hidden></div><div class="evs-note" role="status" data-evs-notice hidden></div></div>
    <div class="evs-stage ev-video-stage" data-ev-stage></div><div class="ev-player-error" role="status" data-ev-player-error hidden></div>
    <div class="evs-lead" data-evs-lead></div><div class="evs-hand" data-evs-hand></div>
    <div class="evs-big" data-evs-big></div><div class="evs-loupe" data-evs-loupe><canvas width="460" height="460"></canvas><i></i><em class="a">${h(tr('loupeNow'))}</em><em class="b">${h(tr('loupeUp'))}</em></div>
    <div class="evs-time" data-ev-timeline></div><div class="evs-recent" data-evs-recent hidden></div>
    <nav class="evs-tools" data-evs-tools>${tools}</nav><i class="evs-beam" data-evs-beam></i>
    <div class="evs-quiet" data-evs-quiet></div><div class="evs-out" data-evs-out></div></section>`;
}

export function renderVideoEditEmpty(state) {
  return state.work?.sourceId ? `<div class="evs-empty"><h2>${h(tr('emptyResult'))}</h2></div>`
    : `<div class="evs-empty"><div class="evs-empty-frame"><span>${renderIcon('video', { size: 30 })}</span></div><h2>${h(tr('emptyTitle'))}</h2><p>${h(tr('emptyHelp'))}</p><div class="evs-empty-words"><button type="button" class="is-main" data-ev-action="source-assets">${h(tr('fromAssets'))}</button><button type="button" data-ev-action="source-file">${h(tr('fromFile'))}</button></div></div>`;
}

/** The film under the picture: frames of the whole video, the two ends that trim it, captions over it, sound under it. */
export function createVideoEditFilm({ host, getState, onSeek = () => {}, onTrim = () => {}, onCaption = () => {}, onAudio = () => {} }) {
  const doc = host.ownerDocument, view = doc.defaultView, controller = new view.AbortController(), signal = controller.signal, FRAMES = 16;
  host.innerHTML = `<div class="evs-clock" data-ev-timeline-playback></div><div class="evs-cues" data-evs-cues></div><div class="evs-film" data-evs-film>${'<canvas></canvas>'.repeat(FRAMES)}</div>
    <div class="evs-cut" data-evs-cut="a"></div><div class="evs-cut" data-evs-cut="b"></div><div class="evs-keep" data-evs-keep></div>
    <button class="evs-grip" type="button" data-evs-grip="start" role="slider" aria-label="${h(tr('startHere'))}"></button><button class="evs-grip" type="button" data-evs-grip="end" role="slider" aria-label="${h(tr('endHere'))}"></button>
    <i class="evs-ph" data-evs-ph></i><canvas class="evs-wave" data-evs-wave></canvas>`;
  const $ = name => host.querySelector(`[data-evs-${name}]`), film = $('film'), wave = $('wave');
  let drag = null, cueStamp = '', waveStamp = '', framesFor = '', loader = null, destroyed = false;
  const read = () => { const state = getState() || {}, source = state.source || {}, duration = Math.max(.01, Number(source.duration) || 0), trim = state.settings?.trim || { start: 0, end: null }; return { state, source, duration, start: clamp(trim.start || 0, 0, duration), end: clamp(trim.end ?? duration, 0, duration), fps: Number(source.fps) || 24 }; };
  const width = () => film.clientWidth || 1;
  function frames(source) {
    const key = source.id + ':' + (source.revision || ''); if (key === framesFor || !videoEditMediaUrl(source.url)) return; framesFor = key;
    loader?.remove(); const video = loader = doc.createElement('video'); video.muted = true; video.preload = 'auto'; video.playsInline = true; video.src = videoEditMediaUrl(source.url);
    const cells = [...film.querySelectorAll('canvas')]; let at = 0;
    const next = () => { if (destroyed || framesFor !== key || at >= cells.length) { video.removeAttribute('src'); video.load(); return; } video.currentTime = Math.min(Math.max(0, video.duration - .05), (at + .5) / cells.length * video.duration); };
    video.addEventListener('seeked', () => {
      const cell = cells[at], cw = cell.clientWidth * 2 || 140, ch = cell.clientHeight * 2 || 132, vw = video.videoWidth || 16, vh = video.videoHeight || 9, scale = Math.max(cw / vw, ch / vh);
      cell.width = cw; cell.height = ch; try { cell.getContext('2d').drawImage(video, (cw - vw * scale) / 2, (ch - vh * scale) / 2, vw * scale, vh * scale); } catch { /* A frame that cannot be drawn stays dark. */ }
      at++; next();
    }, { signal });
    video.addEventListener('loadedmetadata', next, { once: true, signal });
  }
  function drawWave(data) {
    const { state, duration, start, end } = data, audio = state.settings?.audio || {}, peaks = state.waveform?.state === 'ready' ? state.waveform.peaks : null;
    const stamp = JSON.stringify([state.waveform?.state, state.waveform?.sourceId, audio, start, end, state.panel === 'audio', wave.clientWidth]); if (stamp === waveStamp) return; waveStamp = stamp;
    const W = wave.clientWidth, H = wave.clientHeight, g = wave.getContext('2d'); wave.width = W * 2; wave.height = H * 2; g.scale(2, 2); g.clearRect(0, 0, W, H); if (!peaks?.length) return;
    const top = Math.max(.02, ...peaks), gain = audio.muted ? 0 : Math.pow(10, (audio.gainDb || 0) / 20), ink = getComputedStyle(wave); g.lineWidth = 1.4; g.lineCap = 'round';
    peaks.forEach((peak, index) => {
      const time = (index + .5) / peaks.length * duration, inside = time >= start && time <= end; let level = gain;
      if (inside && audio.fadeIn && time - start < audio.fadeIn) level *= (time - start) / audio.fadeIn; if (inside && audio.fadeOut && end - time < audio.fadeOut) level *= (end - time) / audio.fadeOut;
      const y = clamp(Math.sqrt(peak / top) * (H / 2 - 2) * (inside ? level : .25), .6, H / 2 - 1), x = (index + .5) / peaks.length * W;
      g.strokeStyle = inside ? (state.panel === 'audio' ? ink.getPropertyValue('--lime') || '#c8f04a' : 'rgba(243,242,238,.7)') : 'rgba(243,242,238,.2)'; g.beginPath(); g.moveTo(x, H / 2 - y); g.lineTo(x, H / 2 + y); g.stroke();
    });
  }
  function update() {
    if (destroyed) return; const data = read(), { state, duration, start, end } = data, W = width(), px = time => time / duration * W;
    frames(data.source); host.dataset.disabled = String(Boolean(state.disabled));
    $('keep').style.cssText = `left:${px(start)}px;width:${px(end - start)}px`;
    host.querySelector('[data-evs-cut=a]').style.width = px(start) + 'px'; host.querySelector('[data-evs-cut=b]').style.width = (W - px(end)) + 'px';
    host.querySelector('[data-evs-grip=start]').style.left = px(start) + 'px'; host.querySelector('[data-evs-grip=end]').style.left = px(end) + 'px';
    $('ph').style.left = px(clamp(Number(state.currentTime) || 0, 0, duration)) + 'px';
    const stamp = JSON.stringify([state.settings?.subtitles?.srt, state.settings?.subtitles?.enabled, state.selectedCue, W, duration]);
    if (stamp !== cueStamp) { cueStamp = stamp; $('cues').innerHTML = videoEditCaptionCues(state.settings?.subtitles?.srt).map((cue, index) => `<button type="button" data-evs-cue="${index}" class="${state.selectedCue === index ? 'is-now' : ''}" style="left:${px(cue.start)}px;width:${Math.max(22, px(cue.end - cue.start))}px">${h(cue.text.replace(/\s+/g, ' '))}</button>`).join(''); }
    drawWave(data);
  }
  const timeAt = event => { const rect = film.getBoundingClientRect(); return clamp((event.clientX - rect.left) / Math.max(1, rect.width), 0, 1) * read().duration; };
  host.addEventListener('pointerdown', event => {
    const data = read(); if (event.button !== 0 || drag || data.state.disabled) return;
    const grip = event.target.closest('[data-evs-grip]'), cue = event.target.closest('[data-evs-cue]'), onWave = event.target === wave, onFilm = event.target.closest('[data-evs-film]');
    if (cue) { const index = Number(cue.dataset.evsCue), record = videoEditCaptionCues(data.state.settings.subtitles.srt)[index]; if (record) onCaption({ ...record, index }); return; }
    if (grip) { drag = { kind: grip.dataset.evsGrip, key: 'trim-' + grip.dataset.evsGrip, original: { ...data.state.settings.trim } }; onTrim({ ...drag.original }, { phase: 'begin', key: drag.key }); }
    else if (onWave && data.state.panel === 'audio' && data.source.hasAudio) { drag = { kind: 'gain', key: 'audio-gain', y: event.clientY, original: { ...data.state.settings.audio } }; onAudio({ ...drag.original }, { phase: 'begin', key: drag.key }); }
    else if (onFilm || onWave) { drag = { kind: 'seek' }; onSeek(clamp(timeAt(event), data.start, Math.max(data.start, data.end - .02))); }
    else return;
    event.preventDefault(); drag.pointerId = event.pointerId; try { host.setPointerCapture(event.pointerId); } catch { /* Capture is a convenience. */ }
  }, { signal });
  host.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.pointerId) return; const data = read(), time = timeAt(event), least = Math.max(.1, 1 / data.fps);
    if (drag.kind === 'seek') onSeek(clamp(time, data.start, Math.max(data.start, data.end - .02)));
    else if (drag.kind === 'start') { drag.latest = { start: Math.round(clamp(time, 0, data.end - least) * 100) / 100, end: drag.original.end }; onTrim({ ...drag.latest }, { phase: 'move', key: drag.key }); }
    else if (drag.kind === 'end') { const to = clamp(time, data.start + least, data.duration); drag.latest = { start: drag.original.start, end: to >= data.duration - .01 ? null : Math.round(to * 100) / 100 }; onTrim({ ...drag.latest }, { phase: 'move', key: drag.key }); }
    else if (drag.kind === 'gain') { drag.latest = { ...drag.original, muted: false, gainDb: clamp(Math.round(((drag.original.muted ? 0 : drag.original.gainDb) + (drag.y - event.clientY) / 3) * 2) / 2, -60, 24) }; onAudio({ ...drag.latest }, { phase: 'move', key: drag.key }); }
    update();
  }, { signal });
  const finish = cancel => {
    if (!drag) return; const own = drag; drag = null; try { host.releasePointerCapture(own.pointerId); } catch { /* Already released. */ }
    if (own.kind === 'start' || own.kind === 'end') { onTrim(cancel || !own.latest ? own.original : own.latest, { phase: cancel || !own.latest ? 'cancel' : 'commit', key: own.key }); if (!cancel && own.latest) onSeek(own.kind === 'start' ? own.latest.start : Math.max(own.latest.start, (own.latest.end ?? read().duration) - .5)); }
    else if (own.kind === 'gain') onAudio(cancel || !own.latest ? own.original : own.latest, { phase: cancel || !own.latest ? 'cancel' : 'commit', key: own.key });
    update();
  };
  host.addEventListener('pointerup', event => { if (drag && event.pointerId === drag.pointerId) finish(false); }, { signal });
  host.addEventListener('pointercancel', event => { if (drag && event.pointerId === drag.pointerId) finish(true); }, { signal });
  host.addEventListener('keydown', event => {
    const grip = event.target.closest?.('[data-evs-grip]'); if (!grip || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return; event.preventDefault();
    const data = read(), step = (event.shiftKey ? 1 : 1 / data.fps) * (event.key === 'ArrowLeft' ? -1 : 1), key = 'trim-key-' + grip.dataset.evsGrip, original = { ...data.state.settings.trim };
    const next = grip.dataset.evsGrip === 'start' ? { start: Math.round(clamp(data.start + step, 0, data.end - .1) * 100) / 100, end: original.end } : (() => { const to = clamp(data.end + step, data.start + .1, data.duration); return { start: original.start, end: to >= data.duration - .01 ? null : Math.round(to * 100) / 100 }; })();
    onTrim(original, { phase: 'begin', key }); onTrim(next, { phase: 'move', key }); onTrim(next, { phase: 'commit', key }); update();
  }, { signal });
  const resize = view.ResizeObserver ? new view.ResizeObserver(() => { cueStamp = ''; waveStamp = ''; update(); }) : null; resize?.observe(host);
  update();
  return { update, destroy() { destroyed = true; controller.abort(); resize?.disconnect(); loader?.remove(); host.replaceChildren(); } };
}

/** Everything on the stage that is not the engine: sizes, the words of the tool in hand, and hands on the picture. */
export function createVideoEditStage({ host, bridge }) {
  const doc = host.ownerDocument, view = doc.defaultView, controller = new view.AbortController(), signal = controller.signal, state = bridge.state;
  const ui = { color: 'brightness', more: false, original: false, recent: null, recentAsked: false };
  let frameTimer = 0, last = '', press = null, mate = null, mateFor = '';
  const $ = name => host.querySelector(`[data-evs-${name}]`), root = () => host.querySelector('[data-evs]');
  const media = () => host.querySelector('[data-ev-stage] video'), hasSource = () => Boolean(state.work?.sourceId && state.work?.source?.id);
  const word = (label, value, attributes = '', cls = '') => `<button type="button" class="evs-w ${cls}" ${attributes}>${h(label)}${value != null && value !== '' ? ` <em>${h(value)}</em>` : ''}</button>`;
  const num = (path, value, min, max, step = 1) => `<input class="evs-num" type="number" data-evs-num="${path}" data-min="${min}" data-max="${max}" min="${min}" max="${max}" step="${step}" value="${h(value)}">`;
  const outSize = () => { const source = state.work.source, canvas = state.draft.canvas; return [canvas.width || Math.floor(source.width / 2) * 2, canvas.height || Math.floor(source.height / 2) * 2]; };

  /* ---- 서명: the shared signature panel; the picture is the video frame on the stage ---- */
  let sigBox = null, sigKey = null, environmentId = '';
  const surfaceOf = () => host.querySelector('[data-ev-stage]');
  const sigAdapter = {
    rect(surface) { const picture = pictureRect(), box = logicalRect(surface); return { x: picture.left - box.left, y: picture.top - box.top, width: picture.width, height: picture.height }; },
    // the frame under a box (fractions of the shown picture), read from the playing video
    brightness(surface, rect, fx, fy, fw, fh) {
      const video = media(); if (!video?.videoWidth || !probe) return null;
      const outer = logicalRect(video), scale = Math.min(outer.width / video.videoWidth, outer.height / video.videoHeight), shown = { left: outer.left + (outer.width - video.videoWidth * scale) / 2, top: outer.top + (outer.height - video.videoHeight * scale) / 2 };
      const box = logicalRect(surface), x = box.left + rect.x + fx * rect.width, y = box.top + rect.y + fy * rect.height;
      const sx = clamp((x - shown.left) / scale, 0, video.videoWidth - 1), sy = clamp((y - shown.top) / scale, 0, video.videoHeight - 1);
      const sw = clamp(fw * rect.width / scale, 1, video.videoWidth - sx), sh = clamp(fh * rect.height / scale, 1, video.videoHeight - sy);
      try {
        probe.width = 24; probe.height = 24; const context = probe.getContext('2d', { willReadFrequently: true }); context.drawImage(video, sx, sy, sw, sh, 0, 0, 24, 24);
        const data = context.getImageData(0, 0, 24, 24).data; let total = 0; for (let i = 0; i < data.length; i += 4) total += (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255; return total / (data.length / 4);
      } catch { return null; }
    },
  };
  const probe = doc.createElement('canvas');
  const sig = createImagePostprocessingSignature({ fetcher: bridge.fetcher, esc: h, host: 'video', adapter: sigAdapter, getEnvironmentId: () => environmentId,
    isBusy: () => Boolean(state.loading || state.importing || state.conflict || running(state.job)), onChange: keepSignature });
  void bridge.fetcher('/api/comfy/environments', { signal }).then(response => response.json()).then(value => { const items = Array.isArray(value?.items) ? value.items : []; environmentId = String(environmentForNewWork(items)?.id || ''); }).catch(() => {});
  const sigValue = mark => mark?.enabled && mark.type === 'signature' && mark.signature ? mark.signature : null;
  // what the panel shows → the work's watermark (a signature replaces an earlier words/picture watermark)
  function keepSignature() {
    const placed = sig.placement({ resolved: false }); sigKey = JSON.stringify(placed || null);
    bridge.edit(draft => {
      if (placed) Object.assign(draft.watermark, { enabled: true, type: 'signature', signature: placed });
      else if (draft.watermark.type === 'signature') Object.assign(draft.watermark, { enabled: false, signature: null });
    }, 'signature');
  }
  // the work's watermark → the panel (opening a work, undo, redo)
  function signHere(after) {
    const want = sigValue(state.draft.watermark), key = JSON.stringify(want);
    if (key !== sigKey) { sigKey = key; sig.restore(want ? { id: want.signatureId, size: Math.round(want.width * 100), opacity: Math.round(want.opacity * 100), angle: want.angle, tone: want.tone, halo: want.halo, anchor: want.anchor, x: want.x, y: want.y } : null); }
    const box = host.querySelector('[data-evs-sig]'); if (box && box !== sigBox) { sigBox = box; sig.mount(box); }
    const surface = surfaceOf(); if (surface) sig.mountCanvas(surface);
    sig.sync({ visible: state.panel === 'text' && !after && hasSource(), onCanvas: true });
  }
  for (const type of ['seeked', 'timeupdate']) host.addEventListener(type, () => { if (state.panel === 'text') sig.refresh(); }, { capture: true, signal });

  function hand() {
    const d = state.draft, source = state.work.source, panel = state.panel, title = `<h2>${h(tr('tool_' + panel))}</h2>`, say = key => `<p>${h(tr(key))}</p>`;
    if (panel === 'source') { const trimmed = d.trim.start > 0 || d.trim.end !== null; return title + say('trimHelp') + word(tr('startHere'), f1(d.trim.start) + tr('sec'), 'data-ev-action="trim-start-here"') + word(tr('endHere'), f1(d.trim.end ?? source.duration) + tr('sec'), 'data-ev-action="trim-end-here"') + (trimmed ? word(tr('useAll'), null, 'data-evs-do="trim-all"', 'is-quiet') : ''); }
    if (panel === 'frame') {
      const now = ratioOf(d.canvas), cropped = d.crop.width < 1 || d.crop.height < 1 || d.crop.x > 0 || d.crop.y > 0;
      return title + say('frameHelp') + RATIOS.map(([id]) => word(id === 'original' ? tr('ratio_original') : RATIO_NAMES[id], null, `data-ev-action="canvas-preset" data-ev-value="${id}"`, now === id ? 'is-held' : '')).join('') + (now === 'custom' ? word(tr('ratio_custom'), d.canvas.width + ' × ' + d.canvas.height, 'disabled', 'is-held') : '')
        + (now === 'original' ? '' : `<div class="evs-row">${word(tr('fitPad'), null, 'data-ev-action="setting-choice" data-ev-path="canvas.fit" data-ev-value="contain"', d.canvas.fit === 'contain' ? 'is-on' : '')}${word(tr('fitFill'), null, 'data-ev-action="setting-choice" data-ev-path="canvas.fit" data-ev-value="cover"', d.canvas.fit === 'cover' ? 'is-on' : '')}</div>${d.canvas.fit === 'contain' ? `<label class="evs-field">${h(tr('padColor'))}<input type="color" data-evs-color="canvas.background" value="${h(d.canvas.background)}"></label>` : ''}`)
        + `<div class="evs-row">${state.tool === 'crop' ? word(tr('cropDone'), null, 'data-ev-action="move-tool"', 'is-on') : word(tr('cropStart'), null, 'data-ev-action="crop-tool"')}${cropped ? word(tr('cropReset'), null, 'data-ev-action="reset-crop"', 'is-quiet') : ''}</div>`;
    }
    if (panel === 'captions') {
      const cues = videoEditCaptionCues(d.subtitles.srt), at = state.selectedCue, cue = cues[at];
      return title + say('capHelp') + cues.map((item, index) => `<button type="button" class="evs-cue${index === at ? ' is-now' : ''}" data-ev-action="caption-cue" data-ev-cue-index="${index}"><i>${f1(item.start)} – ${f1(item.end)}</i><span>${h(item.text.replace(/\s+/g, ' '))}</span></button>${index === at ? `<div class="evs-edit"><textarea data-evs-part="text" rows="2" maxlength="1000" placeholder="${h(tr('capPlaceholder'))}">${h(cue.text)}</textarea><div class="evs-row"><label class="evs-field">${h(tr('capStart'))}<input class="evs-num" type="number" data-evs-part="start" min="0" step="0.1" value="${f1(cue.start)}"></label><label class="evs-field">${h(tr('capEnd'))}<input class="evs-num" type="number" data-evs-part="end" min="0" step="0.1" value="${f1(cue.end)}"></label>${word(tr('capDelete'), null, 'data-evs-do="cue-delete"', 'is-quiet')}</div></div>` : ''}`).join('')
        + word(tr('capNew'), null, 'data-evs-do="cue-new"') + (cues.length ? `<div class="evs-row"><label class="evs-field">${h(tr('capSize'))}${num('subtitles.fontSize', d.subtitles.fontSize, 8, 256)}</label><label class="evs-field">${h(tr('capColor'))}<input type="color" data-evs-color="subtitles.color" value="${h(d.subtitles.color)}"></label></div>${d.subtitles.position ? word(tr('capCenter'), null, 'data-ev-action="reset-caption-position"', 'is-quiet') : ''}` : '') + word(tr('capSrt'), null, 'data-ev-action="srt-file"', 'is-quiet');
    }
    if (panel === 'audio') {
      if (!source.hasAudio) return title + say('audioNone');
      return title + say('audioHelp') + word(tr('volume'), d.audio.muted ? tr('muted') : sign(d.audio.gainDb) + ' dB', 'disabled', 'is-held') + word(tr('mute'), null, 'data-evs-do="mute"', d.audio.muted ? 'is-on' : '')
        + `<div class="evs-row"><label class="evs-field">${h(tr('fadeIn'))}${num('audio.fadeIn', d.audio.fadeIn, 0, 30, .1)}<small>${h(tr('sec'))}</small></label><label class="evs-field">${h(tr('fadeOut'))}${num('audio.fadeOut', d.audio.fadeOut, 0, 30, .1)}<small>${h(tr('sec'))}</small></label></div>`;
    }
    if (panel === 'color') { const any = Object.keys(COLORS).some(key => Math.round(COLORS[key].show(d.color[key])) !== 0); return title + say('colorHelp') + Object.keys(COLORS).map(key => { const shown = Math.round(COLORS[key].show(d.color[key])); return word(tr(key), shown ? sign(shown) : null, `data-evs-do="color" data-v="${key}"`, ui.color === key ? 'is-held' : ''); }).join('') + (any ? word(tr('colorReset'), null, 'data-ev-action="reset-color"', 'is-quiet') : ''); }
    // 서명: the same panel as Edit › Image › 서명 (image-postprocessing-signature.js), mounted after this markup lands.
    if (panel === 'text') return title + '<div class="ipp-sig-inspector isg-in-video" data-evs-sig></div>';
    if (panel === 'upscale') {
      const status = videoEditUpscaleStatus(state), sel = status.selection, engines = state.upscaleCatalog?.engines || [], rtx = engines.find(item => item.id === 'rtx-vsr'), can4k = (rtx?.limits?.targetModes || rtx?.targetModes || []).includes('4k');
      const busy = state.loading || state.importing || state.saving || state.conflict || state.admitting || running(state.job), seconds = Math.round(Math.min(state.previewDuration || 4, 30, status.range || 4) * 10) / 10;
      const select = (path, value, options) => `<select class="evs-select" data-evs-select="${path}">${options.map(option => `<option value="${h(option.value ?? option)}"${(option.value ?? option) === value ? ' selected' : ''}>${h(option.label ?? option)}</option>`).join('')}</select>`;
      const more = ui.more ? `<div class="evs-more">${(state.upscaleEnvironments || []).length > 1 ? `<label class="evs-field is-wide">${h(tr('upEnv'))}${select('environmentId', sel.environmentId, state.upscaleEnvironments.map(item => ({ value: item.id, label: item.name })))}</label>` : ''}${sel.engine === 'seedvr2'
        ? `<label class="evs-field is-wide">${h(tr('upModel'))}${select('model', sel.model, [...new Set([sel.model, ...(status.engine?.models || [])])].filter(Boolean))}</label><label class="evs-field is-wide">${h(tr('upVae'))}${select('vae', sel.vae, [...new Set([sel.vae, ...(status.engine?.vaes || [])])].filter(Boolean))}</label>`
        : `<label class="evs-field is-wide">${h(tr('upQuality'))}${select('quality', sel.quality, [...new Set([sel.quality, ...(status.engine?.qualities || [])])].filter(Boolean))}</label><label class="evs-field">${h(tr('upStrength'))}${num('upscale.strength%', Math.round(sel.strength * 100), 0, 100, 5)}<small>%</small></label>`}</div>` : '';
      return title + say('upHelp') + `<div class="evs-row">${word(tr('asIs'), null, 'data-evs-do="up-target" data-v="off"', !sel.enabled ? 'is-on' : '')}${word(tr('x2'), null, 'data-evs-do="up-target" data-v="2x"', sel.enabled && sel.target !== '4k' ? 'is-on' : '')}${word(tr('k4'), null, `data-evs-do="up-target" data-v="4k"${can4k ? '' : ' disabled'}`, sel.enabled && sel.target === '4k' ? 'is-on' : '')}</div>`
        + `<div class="evs-row">${word('SeedVR2', null, 'data-ev-action="upscale-engine" data-ev-engine="seedvr2"', sel.engine === 'seedvr2' ? 'is-on' : '')}${word('RTX VSR', null, 'data-ev-action="upscale-engine" data-ev-engine="rtx-vsr"', sel.engine === 'rtx-vsr' ? 'is-on' : '')}</div>`
        + `<p class="evs-size">${status.shape.inputWidth || '—'} × ${status.shape.inputHeight || '—'} → <b>${status.shape.width || '—'} × ${status.shape.height || '—'}</b><br>${h(tr(sel.engine === 'seedvr2' ? 'upSlow' : 'upFast'))}${sel.engine === 'seedvr2' && can4k ? ' ' + h(tr('k4Only')) : ''}</p>`
        + (status.reason ? `<p class="evs-warn">${h(sel.engine === 'seedvr2' && status.engine?.limits?.maxPixels && status.shape.width * status.shape.height > status.engine.limits.maxPixels ? tr('upTooBig', { now: f1(status.shape.width * status.shape.height / 1e6), max: f1(status.engine.limits.maxPixels / 1e6) }) : status.reason)}</p>` : '') + (!status.engineReady && !state.upscaleLoading ? word(tr('upHub'), null, 'data-ev-action="upscale-hub"') : '')
        + word(tr('upPreview', { n: seconds }), null, `data-evs-do="up-preview"${busy || !status.previewReady ? ' disabled' : ''}`) + word(tr(ui.more ? 'upLess' : 'upMore'), null, 'data-evs-do="up-more"', 'is-quiet') + more;
    }
    return '';
  }
  function lead() {
    const d = state.draft, source = state.work.source, panel = state.panel, [ow, oh] = outSize(), show = (big, name, small = '') => `<strong class="${/^[\d\s+\-.,:%—]+$/.test(String(big)) ? '' : 'is-word'}">${h(big)}</strong><span>${h(name)}</span><small>${h(small)}</small>`;
    const end = d.trim.end ?? source.duration;
    if (panel === 'source') return show(f1(end - d.trim.start), tr('lead_trim'), tr('lead_trimOf', { a: f1(d.trim.start), b: f1(end), d: f1(source.duration) }));
    if (panel === 'frame') { const now = ratioOf(d.canvas); return show(now === 'original' ? tr('ratio_original') : RATIO_NAMES[now] || '…', tr('lead_frame'), ow + ' × ' + oh); }
    if (panel === 'captions') { const count = videoEditCaptionCues(d.subtitles.srt).length; return show(count, tr(count === 1 ? 'capOne' : 'lead_captions')); }
    if (panel === 'audio') return source.hasAudio ? show(d.audio.muted ? tr('muted') : sign(d.audio.gainDb), d.audio.muted ? tr('lead_audioOff') : 'dB') : show('—', tr('lead_audioOff'));
    if (panel === 'color') return show(sign(COLORS[ui.color].show(d.color[ui.color])), tr(ui.color));
    if (panel === 'text') { const on = d.watermark.enabled && d.watermark.type === 'signature' && d.watermark.signature; return show(on ? Math.round(d.watermark.signature.opacity * 100) + '%' : tr('none'), tr('lead_mark')); }
    if (panel === 'upscale') { const status = videoEditUpscaleStatus(state); return show(status.selection.enabled ? tr(status.selection.target === '4k' ? 'k4' : 'x2') : tr('asIs'), tr('lead_up'), status.selection.enabled ? `${status.shape.inputWidth} × ${status.shape.inputHeight} → ${status.shape.width} × ${status.shape.height}` : `${status.shape.inputWidth} × ${status.shape.inputHeight}`); }
    return '';
  }
  const changedTool = id => { const d = state.draft, defaults = state.capabilities?.defaults || {}, differs = key => videoEditFingerprint(d[key]) !== videoEditFingerprint(defaults[key]); return ({ source: differs('trim'), frame: differs('canvas') || differs('crop'), captions: d.subtitles.enabled && Boolean(d.subtitles.srt.trim()), audio: differs('audio'), color: differs('color'), text: d.watermark.enabled, upscale: d.upscale?.enabled === true })[id]; };

  function set(target, markup) { if (target && target.dataset.evsStamp !== markup) { target.dataset.evsStamp = markup; target.innerHTML = markup; } }
  function patch() {
    const section = root(); if (!section || !state.work || !state.draft) return;
    const source = state.work.source, sourced = hasSource(), busy = running(state.job) || state.importing || state.admitting, result = videoEditResultState(state), after = state.compare !== 'edit';
    section.classList.toggle('is-empty', !sourced); section.classList.toggle('is-after', sourced && after); section.classList.toggle('is-busy', Boolean(busy)); section.dataset.tool = state.panel; section.dataset.mode = state.tool;
    
    const glow = videoEditMediaUrl(source.posterUrl); $('glow').style.backgroundImage = glow ? `url("${glow}")` : '';
    const d0 = state.draft, old = [d0.title?.enabled && d0.title.text?.trim() && 'old_title', d0.letterbox?.enabled && 'old_bars', (d0.colorTransform || d0.color?.gamma !== 1) && 'old_color', d0.output?.fps && 'old_fps', d0.output?.format !== 'mp4' && 'old_webm', d0.watermark?.enabled && d0.watermark.type !== 'signature' && 'old_mark'].filter(Boolean), notice = $('notice');
    notice.hidden = !old.length; set(notice, old.length ? `${h(tr('hiddenOn', { list: old.map(key => tr(key)).join(' · ') }))} <button type="button" data-evs-do="retire">${h(tr('hiddenOff'))}</button>` : '');
    if (!sourced) { recent(); layout(); return; }
    const [ow, oh] = outSize(), up = videoEditUpscaleStatus(state), end = state.draft.trim.end ?? source.duration, size = state.draft.upscale?.enabled ? up.shape.width + ' × ' + up.shape.height : ow + ' × ' + oh;
    for (const button of $('tools').children) { button.classList.toggle('is-done', Boolean(changedTool(button.dataset.evPanel))); const held = String(button.dataset.evPanel === state.panel); if (button.getAttribute('aria-pressed') !== held) { button.setAttribute('aria-pressed', held); last = ''; } }
    const handHost = $('hand'), active = doc.activeElement, typing = handHost.contains(active) && active.matches('input,textarea,select');
    if (!typing) set(handHost, after ? '' : hand()); set($('lead'), after ? '' : lead());
    signHere(after);
    const history = state.history, jobDone = state.job?.status === 'succeeded' && result.url, assetId = state.job?.saved?.assetId || state.job?.assetId;
    set($('quiet'), (after ? `<button type="button" data-ev-action="edit">${h(tr('backToEdit'))}</button>${result.stale ? `<span>${h(tr('stale'))}</span>` : ''}${jobDone ? `<a href="${h(result.url)}" download>${h(tr('download'))}</a>` : ''}`
      : `<span>${h(tr('holdOriginal'))}</span><button type="button" data-ev-action="undo"${history.canUndo ? '' : ' disabled'}>${h(tr('undo'))}</button><button type="button" data-ev-action="redo"${history.canRedo ? '' : ' disabled'}>${h(tr('redo'))}</button>${jobDone ? `<button type="button" data-ev-action="after">${h(tr('seeResult'))}</button>` : ''}`)
      + (assetId ? `<button type="button" data-ev-action="result-asset" data-ev-id="${h(assetId)}">${h(tr('inLibrary'))}</button>` : ''));
    const amount = state.admitting ? NaN : state.importing ? state.importPercent : Number(state.job?.progress), measured = Number.isFinite(amount), percent = measured ? Math.round(clamp(amount, 0, 1) * 100) : 0;
    const status = busy ? (measured ? tr(state.importing ? 'importing' : 'working', { n: percent }) : tr('waiting')) : state.job?.status === 'canceled' ? tr('stopped') : tr(state.saving ? 'saving' : state.dirty ? 'unsaved' : 'saved');
    const blocked = !sourced || state.loading || state.conflict || state.saving, upBlocked = state.draft.upscale?.enabled, seconds = Math.round(Math.min(state.previewDuration || 4, 30, Math.max(.1, end - state.draft.trim.start)) * 10) / 10;
    const quality = state.draft.output.quality === 'high' ? 'high' : 'balanced';
    set($('out'), `<div class="evs-say"><span class="evs-status">${h(status)}</span><span>MP4 · <button type="button" data-ev-action="setting-choice" data-ev-path="output.quality" data-ev-value="${quality === 'high' ? 'balanced' : 'high'}">${h(tr('quality_' + quality))}</button> · ${h(size)}</span><span><button type="button" data-evs-do="preview"${busy || blocked || upBlocked && !up.previewReady ? ' disabled' : ''}>${h(tr('preview', { n: seconds }))}</button> · <button type="button" data-ev-action="folder" title="${h(state.folder || state.capabilities?.outputDirectory || '')}">${h(tr('folder'))}</button></span><span class="evs-goes">${h(tr('goes'))}</span></div>`
      + (busy ? `<button class="evs-go is-busy" type="button" data-ev-action="stop"${state.admitting || state.job?.status === 'stopping' ? ' disabled' : ''}><b>${measured ? percent + '%' : '…'}</b><small>${h(tr('stop'))}</small><svg viewBox="0 0 90 90"><circle cx="45" cy="45" r="42" style="stroke-dashoffset:${264 * (1 - (measured ? clamp(amount, 0, 1) : 0))}"/></svg></button>`
        : `<button class="evs-go" type="button" data-evs-do="export"${blocked || upBlocked && !up.exportReady ? ' disabled' : ''}${upBlocked && up.exportReason ? ` title="${h(up.exportReason)}"` : ''}><b>${h(tr('export'))}</b></button>`));
    layout();
  }
  function recent() {
    const target = $('recent'); target.hidden = false;
    if (!ui.recentAsked) { ui.recentAsked = true; void bridge.fetcher('/api/gallery/images?mediaType=video&limit=8', { signal }).then(response => response.json()).then(value => { ui.recent = (value.items || []).filter(item => item.availability !== 'missing').slice(0, 8); if (!hasSource()) recent(); }).catch(() => { ui.recent = []; }); }
    set(target, ui.recent?.length ? `<h3>${h(tr('recent'))}</h3><div class="evs-recent-film">${ui.recent.map(item => `<button type="button" data-evs-pick="${h(item.id)}" title="${h(item.name || '')}"><img src="/api/gallery/images/${encodeURIComponent(item.id)}/thumbnail" alt="" loading="lazy" draggable="false"><em>${Number.isFinite(item.duration) ? f1(item.duration) + tr('sec') : ''}</em></button>`).join('')}</div>` : '');
  }
  // Where the picture really is, so the words can stand right beside it.
  // All of the stage is measured in the page's own pixels (large screens zoom the whole page): see ui-geometry.js.
  function pictureRect() {
    const live = host.querySelector('.ev-live-frame'); if (live) return logicalRect(live);
    const video = media(), box = logicalRect(host.querySelector('[data-ev-stage]')); if (!video || !video.videoWidth) return box;
    const outer = logicalRect(video), scale = Math.min(outer.width / video.videoWidth, outer.height / video.videoHeight), w = video.videoWidth * scale, hgt = video.videoHeight * scale;
    return { left: outer.left + (outer.width - w) / 2, top: outer.top + (outer.height - hgt) / 2, width: w, height: hgt, right: outer.left + (outer.width + w) / 2, bottom: outer.top + (outer.height + hgt) / 2 };
  }
  function layout() {
    const section = root(); if (!section) return; const outer = logicalRect(section), k = Math.max(.7, Math.min(outer.width / 1660, outer.height / 1000));
    section.style.setProperty('--k', k);
    const rect = pictureRect(), stamp = [Math.round(rect.left), Math.round(rect.top), Math.round(rect.width), Math.round(rect.height), Math.round(outer.width), state.panel, state.compare].join(); if (stamp === last) return; last = stamp;
    const handHost = $('hand'), leadHost = $('lead'), gap = 44 * k; if (!handHost) return;
    section.scrollLeft = 0; section.scrollTop = 0;
    handHost.style.left = Math.min(rect.left - outer.left + rect.width + gap, outer.width - handHost.offsetWidth - 20 * k) + 'px'; handHost.style.top = (rect.top - outer.top) + 'px'; handHost.style.maxHeight = Math.max(120, outer.bottom - 256 * k - rect.top) + 'px'; // down to just above the timeline (its top sits 248 × k up)
    leadHost.style.right = Math.min(outer.right - rect.left + gap, outer.width - 20 * k - 120 * k) + 'px'; leadHost.style.bottom = (outer.bottom - rect.top - rect.height) + 'px';
    const held = $('tools')?.querySelector('[aria-pressed=true]'), beam = $('beam'); if (held && beam) { const at = logicalRect(held); beam.style.left = (at.left - outer.left) + 'px'; beam.style.width = at.width + 'px'; }
  }
  // The picture watched a few times a second: the frame eases to a new shape, and the words follow it.
  frameTimer = view.setInterval(() => { layout(); loupeDraw(); }, 120);

  // ---- hands on the words
  const at = (object, path) => path.split('.').reduce((value, key) => value?.[key], object);
  function put(path, value, key) { const percent = path.endsWith('%'), clean = percent ? path.slice(0, -1) : path, [group, name] = clean.split('.'); bridge.edit(draft => { draft[group][name] = percent ? value / 100 : value; }, key || clean); }
  function cueEdit(part, raw) {
    const cues = videoEditCaptionCues(state.draft.subtitles.srt), index = state.selectedCue, cue = cues[index]; if (!cue) return;
    const next = { ...cue, [part]: part === 'text' ? raw : Number(raw) }; if (part !== 'text' && !Number.isFinite(next[part])) return; if (!String(next.text).trim() || next.end <= next.start) return;
    const srt = changeVideoEditCaption(state.draft.subtitles.srt, index, next); if (srt === null) return;
    bridge.edit(draft => { draft.subtitles.srt = srt; draft.subtitles.enabled = true; }, 'cue-' + part + '-' + index);
    const found = videoEditCaptionCues(srt).findIndex(item => Math.abs(item.start - next.start) < .001 && Math.abs(item.end - next.end) < .001); state.selectedCue = found; if (found >= 0) state.caption = { ...videoEditCaptionCues(srt)[found] };
  }
  host.addEventListener('input', event => {
    const el = event.target; if (!state.draft) return;
    if (el.dataset.evsNum) { if (el.value === '' || !Number.isFinite(Number(el.value))) return; put(el.dataset.evsNum, clamp(Number(el.value), Number(el.dataset.min), Number(el.dataset.max))); }
    else if (el.dataset.evsColor) { if (/^#[0-9a-f]{6}$/i.test(el.value)) put(el.dataset.evsColor, el.value.toUpperCase()); }
    else if (el.dataset.evsText) put(el.dataset.evsText, el.value);
    else if (el.dataset.evsPart) cueEdit(el.dataset.evsPart, el.value);
  }, { signal });
  host.addEventListener('change', event => {
    const el = event.target; if (!el.dataset.evsSelect || !state.draft) return;
    bridge.edit(draft => { draft.upscale = videoEditUpscaleWithDefaults({ ...draft.upscale, [el.dataset.evsSelect]: el.value }, state.upscaleCatalog); }, 'upscale-' + el.dataset.evsSelect); if (el.dataset.evsSelect === 'environmentId') bridge.ensureUpscale();
  }, { signal });
  host.addEventListener('focusout', event => { if (event.target.closest?.('[data-evs-hand]')) view.setTimeout(patch, 0); }, { signal });
  host.addEventListener('click', event => {
    const recentPick = event.target.closest('[data-evs-pick]'); if (recentPick) { void bridge.importAsset(recentPick.dataset.evsPick); return; }
    const pressed = doc.activeElement; if (pressed?.matches?.('button') && root()?.contains(pressed)) pressed.blur();
    const control = event.target.closest('[data-evs-do]'); if (!control || control.disabled || !state.draft) return; const what = control.dataset.evsDo, d = state.draft, source = state.work.source;
    if (what === 'retire') bridge.edit(draft => { retireHiddenVideoEditSettings(draft); }, 'retire-hidden');
    else if (what === 'trim-all') bridge.edit(draft => { draft.trim = { start: 0, end: null }; }, 'trim-all');
    else if (what === 'mute') bridge.edit(draft => { draft.audio.muted = !draft.audio.muted; }, 'audio-mute');
    else if (what === 'color') { ui.color = control.dataset.v; patch(); }
    else if (what === 'cue-new') {
      const start = Math.round(clamp(bridge.sourceTime(), 0, source.duration - .2) * 10) / 10, end = Math.min(source.duration, start + 2), srt = changeVideoEditCaption(d.subtitles.srt, -1, { start, end, text: tr('capPlaceholder') }); if (srt === null) return;
      bridge.edit(draft => { draft.subtitles.srt = srt; draft.subtitles.enabled = true; }, 'cue-new'); state.selectedCue = videoEditCaptionCues(srt).findIndex(item => Math.abs(item.start - start) < .001); bridge.seek(start + .05); patch();
      const field = host.querySelector('[data-evs-part=text]'); field?.focus(); field?.select();
    }
    else if (what === 'cue-delete') { const srt = changeVideoEditCaption(d.subtitles.srt, state.selectedCue, null); if (srt === null) return; state.selectedCue = -1; bridge.edit(draft => { draft.subtitles.srt = srt; draft.subtitles.enabled = Boolean(srt); }, 'cue-delete'); }
    else if (what === 'up-target') { const target = control.dataset.v; bridge.edit(draft => { draft.upscale = target === 'off' ? { ...draft.upscale, enabled: false } : videoEditUpscaleWithDefaults({ ...draft.upscale, enabled: true, target, ...(target === '4k' ? { engine: 'rtx-vsr' } : {}) }, state.upscaleCatalog); }, 'upscale-target'); bridge.ensureUpscale(); }
    else if (what === 'up-more') { ui.more = !ui.more; patch(); }
    else if (what === 'up-preview' || what === 'preview') { state.previewStart = Math.max(0, bridge.sourceTime() - d.trim.start); void bridge.action(what === 'preview' ? 'preview' : 'upscale-preview', control); }
    else if (what === 'export') void bridge.action('export', control);
  }, { signal });

  // ---- hands on the picture: press and hold for the original, drag for colour, a short press plays or stops
  const big = (value, label) => { const target = $('big'); target.innerHTML = `${h(value)}<small>${h(label)}</small>`; target.classList.add('is-on'); const rect = pictureRect(), outer = logicalRect(root()); target.style.left = (rect.left - outer.left) + 'px'; target.style.width = rect.width + 'px'; target.style.top = (rect.top - outer.top + rect.height * .42) + 'px'; };
  host.addEventListener('pointerdown', event => {
    if (event.button !== 0 || press || !event.target.closest('[data-ev-stage]') || event.target.closest('[data-ev-drag],button,a,input') || !hasSource()) return;
    press = { id: event.pointerId, x: event.clientX, moved: false, color: state.compare === 'edit' && state.panel === 'color' && state.tool !== 'crop', from: COLORS[ui.color].show(state.draft.color[ui.color]), live: state.compare === 'edit' && state.tool !== 'crop' };
    if (press.live) press.timer = view.setTimeout(() => { if (press && !press.moved) { ui.original = true; root()?.classList.add('is-original'); } }, 280);
  }, { signal });
  view.addEventListener('pointermove', event => {
    lastPointer = { x: event.clientX / pageZoom(), y: event.clientY / pageZoom() };
    if (!press || event.pointerId !== press.id) return; const dx = event.clientX - press.x; if (Math.abs(dx) > 4) press.moved = true;
    if (press.color && press.moved && !ui.original) { const rule = COLORS[ui.color], k = Number(root().style.getPropertyValue('--k')) || 1, shown = clamp(Math.round(press.from + dx / (3 * k)), rule.min, rule.max); state.draft.color[ui.color] = Math.round(rule.keep(shown) * 1000) / 1000; press.changed = true; big(sign(shown), tr(ui.color)); bridge.live(); }
  }, { signal });
  const release = event => {
    if (!press || event.pointerId !== press.id) return; const own = press; press = null; view.clearTimeout(own.timer); $('big')?.classList.remove('is-on');
    if (ui.original) { ui.original = false; root()?.classList.remove('is-original'); return; }
    if (own.changed) { bridge.changed('color-drag-' + ui.color); return; }
    if (!own.moved && event.type === 'pointerup') { const video = media(); if (video) { if (video.paused) void video.play()?.catch(() => {}); else video.pause(); } }
  };
  view.addEventListener('pointerup', release, { signal }); view.addEventListener('pointercancel', release, { signal });
  doc.addEventListener('keydown', event => { if (event.key !== ' ' || event.target.closest?.('input,textarea,select,button,[contenteditable]') || !host.isConnected || host.querySelector('dialog[open]')) return; const video = media(); if (!video) return; event.preventDefault(); if (video.paused) void video.play()?.catch(() => {}); else video.pause(); }, { signal });
  // While editing, the video plays only the part that is kept.
  host.addEventListener('timeupdate', event => { const video = event.target; if (state.compare !== 'edit' || video !== media() || video.paused || !state.draft) return; const end = state.draft.trim.end ?? state.work.source.duration; if (video.currentTime >= end - .03 || video.currentTime < state.draft.trim.start - .2) video.currentTime = state.draft.trim.start; }, { signal, capture: true });

  // ---- the magnifier: over an upscaled result it shows the same spot before and after, half and half
  let lastPointer = { x: 0, y: 0 };
  function loupeDraw() {
    const lens = $('loupe'); if (!lens) return; const video = media(), before = videoEditMediaUrl(state.job?.result?.beforeUrl), on = state.compare !== 'edit' && before && video && video.videoWidth;
    if (!on) { lens.classList.remove('is-on'); if (mate) { mate.remove(); mate = null; mateFor = ''; } return; }
    if (mateFor !== before) { mate?.remove(); mate = doc.createElement('video'); mate.muted = true; mate.playsInline = true; mate.preload = 'auto'; mate.src = before; mateFor = before; }
    if (Math.abs(mate.currentTime - video.currentTime) > .12) { try { mate.currentTime = video.currentTime; } catch { /* Not ready yet. */ } }
    const rect = pictureRect(), inside = lastPointer.x >= rect.left && lastPointer.x <= rect.left + rect.width && lastPointer.y >= rect.top && lastPointer.y <= rect.top + rect.height, outer = logicalRect(root());
    lens.classList.toggle('is-on', inside && mate.readyState >= 2); if (!inside || mate.readyState < 2) return;
    lens.style.left = (lastPointer.x - outer.left) + 'px'; lens.style.top = (lastPointer.y - outer.top) + 'px';
    const u = (lastPointer.x - rect.left) / rect.width, v = (lastPointer.y - rect.top) / rect.height, g = lens.querySelector('canvas').getContext('2d'), span = .07;
    const draw = (from, clipLeft) => { const w = from.videoWidth, hgt = from.videoHeight, side = span * Math.max(w, hgt); g.save(); g.beginPath(); g.rect(clipLeft ? 0 : 230, 0, 230, 460); g.clip(); g.drawImage(from, u * w - side, v * hgt - side, side * 2, side * 2, 0, 0, 460, 460); g.restore(); };
    try { g.imageSmoothingEnabled = false; draw(mate, true); draw(video, false); } catch { /* A frame not decoded yet is skipped. */ }
  }
  view.addEventListener('resize', () => { last = ''; layout(); }, { signal });
  return { patch, layout: () => { last = ''; layout(); }, destroy() { controller.abort(); sig.dispose(); view.clearInterval(frameTimer); mate?.remove(); } };
}
