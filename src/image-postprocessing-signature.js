import { t } from './i18n.js';
import './locales/image-signature.js';
import { createImageEditSourcePicker } from './image-edit-source-picker.js';
import { renderIcon } from './icons.js';

// The picture editor's "서명" tool: choose one of my signatures, drag it onto the picture, turn it, and it is
// stamped when the picture is saved (by the server, over the finished picture, keeping the prompt and models).
// A new signature can be written as text, brought in as a logo file, or drawn by an image model.
const tr = (key, values) => t('imageSignature.' + key, values);
const API = '/api/image-postprocessing/signatures';
const ANCHORS = [[0, 0], [0.5, 0], [1, 0], [0, 0.5], [0.5, 0.5], [1, 0.5], [0, 1], [0.5, 1], [1, 1]];
const MARGIN = 0.035, BRIGHT_AT = 0.55, SNAP_PX = 70;
// Light colours are used where the picture is dark, dark colours where it is bright.
const LIGHTS = ['#ffffff', '#f3ecd8', '#e6dcc4', '#d9d9de', '#f2d58a', '#f4c7c3', '#c9ead8', '#c7dcf2', '#d4f25a'], DARKS = ['#16161a', '#2b2b30', '#1d2433', '#3a2a1f', '#203325', '#4a1f24', '#2e2440', '#5a4632', '#6b6b70'];
const LOOKS = ['pen', 'penBold', 'script', 'callig', 'brush', 'logo'];
const MODELS = { both: ['flux3-image-klein', 'qwen-image-2.1'], flux: ['flux3-image-klein'], qwen: ['qwen-image-2.1'] };
const FONTS = ["'Pretendard Variable',Pretendard,'Malgun Gothic',sans-serif", "Georgia,'Batang',serif", "'Segoe Script','Ink Free',cursive"];
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const cap = value => value.charAt(0).toUpperCase() + value.slice(1);
const style = (element, values) => { for (const [key, value] of Object.entries(values)) if (element.style[key] !== value) element.style[key] = value; };

// A text signature becomes a shape picture here, so text, logos and AI drawings all take the same road.
export function textSignatureShape(text, font, doc = globalThis.document) {
  const canvas = doc.createElement('canvas'), context = canvas.getContext('2d'), size = 160;
  context.font = `700 ${size}px ${font}`;
  const width = Math.ceil(context.measureText(text).width) + size * 0.4;
  canvas.width = Math.max(8, Math.min(4096, width)); canvas.height = Math.round(size * 1.5);
  context.font = `700 ${size}px ${font}`; context.fillStyle = '#ffffff'; context.textBaseline = 'middle'; context.textAlign = 'center';
  context.fillText(text, canvas.width / 2, canvas.height / 2);
  return { url: canvas.toDataURL('image/png'), ratio: canvas.width / canvas.height };
}

// The same signature panel serves the picture editor and the video editor. host 'image' reads the picture from the
// editor's canvas and can stamp other pictures; host 'video' is given a surface adapter: rect(surface) gives the shown
// picture inside the surface, brightness(surface, rect, fx, fy, fw, fh) reads the frame under a box.
export function createImagePostprocessingSignature({ fetcher = (...args) => fetch(...args), esc, getEnvironmentId = () => '', onChange = () => {}, onMore = () => {}, isBusy = () => false, host = 'image', adapter = null } = {}) {
  const forVideo = host === 'video';
  let panel = null, surface = null, layer = null, frame = null, rect = null, items = [], loaded = false, visible = false, showOnCanvas = true;
  const state = { id: '', size: 18, opacity: 85, halo: true, tone: 'auto', angle: 0, anchor: 8, x: 0.5, y: 0.5, lum: 0 };
  let mode = 'stamp', confirmDelete = '', error = '', textCache = null, measuredFor = '';
  // Stamping on several library pictures: each becomes a new saved copy; originals stay unchanged.
  const batch = { running: false, total: 0, done: 0, failed: 0, saved: [], name: '', lastError: '' };
  let pickerHost = null;
  const picker = createImageEditSourcePicker({ icon: renderIcon, escapeHtml: esc, assetsOnly: true, multiple: true, dialogContainer: () => globalThis.document?.body,
    getMessage: key => ({ assetsTitle: tr('pickTitle'), assetsDescription: tr('pickHelp') })[key],
    onChoose: value => { const list = Array.isArray(value?.assets) ? value.assets.filter(item => /^image_[a-f0-9-]{36}$/.test(item?.assetId || '')) : []; if (!list.length) return false; void stampMany(list); return true; } });
  async function stampMany(list) {
    const placed = placement({ resolved: false }), item = selected(); if (!placed || batch.running) return;
    Object.assign(batch, { running: true, total: list.length, done: 0, failed: 0, saved: [], name: item?.name || '', lastError: '' }); render();
    for (const one of list) {
      try { const result = await call('/stamp', { assetId: one.assetId, signature: placed }); batch.saved.push(result.assetId); }
      catch (problem) { batch.failed++; batch.lastError = problem.message; }
      batch.done++; render();
    }
    batch.running = false; render();
  }
  function batchView() {
    if (batch.running) return `<div class="isg-batch is-running"><p>${esc(tr('batchRunning', { done: batch.done, total: batch.total }))}</p><span class="isg-bar"><i style="width:${batch.total ? batch.done / batch.total * 100 : 0}%"></i></span></div>`;
    if (!batch.total) return '';
    const ok = batch.saved.length;
    return `<div class="isg-batch"><p>${esc(tr('batchDone', { count: ok, name: batch.name }))}${batch.failed ? `<small class="isg-batch-fail">${esc(tr('batchFailed', { count: batch.failed, reason: batch.lastError }))}</small>` : ''}</p><small>${esc(tr('batchWhere'))}</small></div>`;
  }
  let logoHost = null;
  const logoPicker = createImageEditSourcePicker({ icon: renderIcon, escapeHtml: esc, assetsOnly: true, dialogContainer: () => globalThis.document?.body,
    getMessage: key => ({ assetsTitle: tr('logoPickTitle'), assetsDescription: tr('logoPickHelp') })[key],
    onChoose: async value => { if (!/^image_[a-f0-9-]{36}$/.test(value?.assetId || '')) return false; try { make.logo = await assetLogo(value); make.bright = null; error = ''; } catch (problem) { error = problem.message; } render(); place(true); return true; } });
  // A library picture as a logo: read it, and keep it at most 1600 pixels wide so it is light to save.
  async function assetLogo({ assetId, name }) {
    const response = await fetcher('/api/gallery/images/' + encodeURIComponent(assetId) + '/file'); if (!response.ok) throw new Error(tr('logoReadFailed'));
    const bitmap = await createImageBitmap(await response.blob()), scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = globalThis.document.createElement('canvas'); canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height); bitmap.close?.();
    return { url: canvas.toDataURL('image/png'), ratio: canvas.width / canvas.height, name: String(name || '').replace(/\.[^.]+$/, '').slice(0, 60) };
  }
  const make = { tab: 'ai', text: 'AWIW', look: 'pen', model: 'both', candidates: [], pick: '', drawing: false, font: 0, light: LIGHTS[0], dark: DARKS[0], logo: null, bright: null, keepColours: false, saving: false };
  const selected = () => items.find(item => item.id === state.id) || null;

  async function call(path, body, method = body === undefined ? 'GET' : 'POST') {
    const response = await fetcher(API + path, { method, headers: body === undefined ? {} : { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result?.error?.message || (typeof result?.error === 'string' ? result.error : 'Signature request failed.'));
    return result;
  }
  async function load() {
    try { items = (await call('')).items || []; loaded = true; if (state.id && !selected()) state.id = ''; }
    catch (problem) { error = problem.message; }
    render(); place();
  }

  // What is being shown on the picture: the chosen signature, or the one being made.
  function current() {
    if (mode === 'make') {
      if (make.tab === 'ai') { const pick = make.candidates.find(item => item.id === make.pick); return pick ? { kind: 'shape', url: pick.url, ratio: pick.ratio, light: make.light, dark: make.dark } : null; }
      if (make.tab === 'text') { if (!make.text.trim()) return null; const key = make.font + '|' + make.text.trim(); if (textCache?.key !== key) textCache = { key, ...textSignatureShape(make.text.trim(), FONTS[make.font], panel?.ownerDocument) }; const shape = textCache; return { kind: 'shape', url: shape.url, ratio: shape.ratio, light: make.light, dark: make.dark }; }
      if (make.logo) return { kind: make.keepColours ? 'image' : 'shape', url: make.logo.url, brightUrl: make.bright?.url, ratio: make.logo.ratio, light: make.light, dark: make.dark };
      return null;
    }
    const item = selected(); return item ? { kind: item.kind, url: item.url, brightUrl: item.brightUrl, ratio: item.ratio, light: item.light, dark: item.dark } : null;
  }
  const toneFor = lum => state.tone === 'light' ? 'light' : state.tone === 'dark' ? 'dark' : lum > BRIGHT_AT ? 'dark' : 'light';
  function mark(sig, colour, height, tone = 'light') {
    if (!sig) return '';
    const width = height * sig.ratio;
    if (sig.kind === 'image') return `<img class="isg-mk-img" alt="" src="${esc(tone === 'dark' && sig.brightUrl ? sig.brightUrl : sig.url)}" style="width:${width}px;height:${height}px">`;
    return `<i class="isg-mk" style="--m:url('${esc(sig.url)}');color:${esc(colour)};width:${width}px;height:${height}px"></i>`;
  }

  /* ---- the picture's place on screen, read from the editor's own canvas ---- */
  function pictureRect() {
    if (adapter) return surface ? adapter.rect(surface) : null;
    const stage = surface?.ownerDocument?.defaultView?.Konva?.stages?.find(item => item.content === surface);
    const design = stage?.findOne?.('#FIE_design-layer'); if (!design) return null;
    const w = design.clipWidth?.(), h = design.clipHeight?.();
    if (w > 0 && h > 0) {
      const transform = design.getAbsoluteTransform(), x = design.clipX() || 0, y = design.clipY() || 0, a = transform.point({ x, y }), b = transform.point({ x: x + w, y: y + h });
      return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) };
    }
    const box = design.getClientRect({ skipShadow: true, skipStroke: true });
    return box.width > 0 && box.height > 0 ? box : null;
  }
  // brightness of the edited picture under a box (in picture fractions), read from the editor's canvas
  const probe = globalThis.document?.createElement('canvas');
  function brightness(fx, fy, fw, fh) {
    if (adapter) { const value = surface && rect ? adapter.brightness(surface, rect, fx, fy, fw, fh) : null; return Number.isFinite(value) ? value : state.lum; }
    const scene = surface?.querySelector('canvas'); if (!scene || !rect || !probe) return state.lum;
    const ratio = scene.width / Math.max(1, surface.clientWidth);
    const sx = (rect.x + fx * rect.width) * ratio, sy = (rect.y + fy * rect.height) * ratio, sw = Math.max(1, fw * rect.width * ratio), sh = Math.max(1, fh * rect.height * ratio);
    try {
      probe.width = 24; probe.height = 24; const context = probe.getContext('2d', { willReadFrequently: true });
      context.clearRect(0, 0, 24, 24); context.drawImage(scene, sx, sy, sw, sh, 0, 0, 24, 24);
      const data = context.getImageData(0, 0, 24, 24).data; let total = 0, count = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i + 3] > 0) { total += (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255; count++; }
      return count ? total / count : state.lum;
    } catch { return state.lum; }
  }
  function turnedBox(w, h) { const r = state.angle * Math.PI / 180; return { bw: Math.abs(w * Math.cos(r)) + Math.abs(h * Math.sin(r)), bh: Math.abs(w * Math.sin(r)) + Math.abs(h * Math.cos(r)) }; }
  // centre of a w×h signature (pixels of the shown picture) — the same rule as the server's stamp
  function centre(W, H, w, h) {
    const { bw, bh } = turnedBox(w, h); let cx, cy;
    if (state.anchor !== null) { const [ax, ay] = ANCHORS[state.anchor]; cx = (MARGIN + (1 - 2 * MARGIN) * ax) * W + (0.5 - ax) * bw; cy = (MARGIN + (1 - 2 * MARGIN) * ay) * H + (0.5 - ay) * bh; }
    else { cx = state.x * W; cy = state.y * H; }
    return { cx: clamp(cx, bw / 2, W - bw / 2), cy: clamp(cy, bh / 2, H - bh / 2), bw, bh };
  }

  function mountCanvas(element) {
    if (surface === element && layer?.parentElement === element) return;
    clearCanvas(); surface = element; if (!element) return;
    const doc = element.ownerDocument;
    layer = doc.createElement('div'); layer.className = 'isg-layer'; layer.hidden = true;
    layer.innerHTML = `<div class="isg-anchors">${ANCHORS.map(([x, y], i) => `<i data-i="${i}" style="left:${(MARGIN + (1 - 2 * MARGIN) * x) * 100}%;top:${(MARGIN + (1 - 2 * MARGIN) * y) * 100}%"></i>`).join('')}</div>
      <div class="isg-sig"><span class="isg-rot"><span class="isg-ring"></span><span class="isg-knob" title=""><i></i></span><span class="isg-mark"></span></span><span class="isg-deg"></span></div>`;
    element.append(layer); bindCanvas();
    const tick = () => { frame = (doc.defaultView.requestAnimationFrame)(tick); if (!visible || !showOnCanvas) return; const next = pictureRect(); if (next && (!rect || ['x', 'y', 'width', 'height'].some(key => Math.abs(next[key] - rect[key]) > 0.5))) { rect = next; place(); } };
    frame = doc.defaultView.requestAnimationFrame(tick);
  }
  function clearCanvas() { if (frame !== null) surface?.ownerDocument?.defaultView?.cancelAnimationFrame(frame); frame = null; layer?.remove(); layer = null; surface = null; rect = null; }

  function place(press = false) {
    if (!layer) return;
    const sig = current(), show = Boolean(visible && showOnCanvas && sig && rect);
    if (layer.hidden !== !show) layer.hidden = !show; if (!show) { syncRead(); return; }
    style(layer, { left: rect.x + 'px', top: rect.y + 'px', width: rect.width + 'px', height: rect.height + 'px' });
    const W = rect.width, H = rect.height, w = W * state.size / 100, h = w / sig.ratio;
    const el = layer.querySelector('.isg-sig'), markBox = layer.querySelector('.isg-mark');
    style(layer.querySelector('.isg-rot'), { transform: `rotate(${state.angle}deg)` });
    const { cx, cy, bw, bh } = centre(W, H, w, h);
    style(el, { left: (cx - w / 2) + 'px', top: (cy - h / 2) + 'px', width: w + 'px', height: h + 'px', opacity: String(state.opacity / 100) });
    state.lum = brightness((cx - bw / 2) / W, (cy - bh / 2) / H, bw / W, bh / H); measuredFor = sig.url + '|' + rect.width;
    const tone = toneFor(state.lum);
    const markup = mark(sig, tone === 'light' ? sig.light : sig.dark, h, tone), className = 'isg-mark' + (state.halo ? tone === 'light' ? ' isg-halo-dark' : ' isg-halo-light' : '');
    if (markBox.isgMarkup !== markup) { markBox.innerHTML = markup; markBox.isgMarkup = markup; }
    if (markBox.className !== className) markBox.className = className;
    if (press) { el.classList.remove('isg-press'); void el.offsetWidth; el.classList.add('isg-press'); }
    syncRead();
  }
  function bindCanvas() {
    const el = layer.querySelector('.isg-sig'), knob = layer.querySelector('.isg-knob'); let drag = null, turn = false;
    el.addEventListener('pointerdown', event => {
      if (event.target.closest('.isg-knob') || isBusy()) return; event.preventDefault(); event.stopPropagation();
      el.setPointerCapture(event.pointerId); const box = el.getBoundingClientRect();
      drag = { dx: event.clientX - (box.left + box.width / 2), dy: event.clientY - (box.top + box.height / 2) }; el.classList.add('is-grab'); layer.classList.add('is-dragging');
    });
    el.addEventListener('pointermove', event => {
      if (!drag || !rect) return;
      const box = layer.getBoundingClientRect(), scale = box.width / rect.width || 1;
      const cx = (event.clientX - drag.dx - box.left) / box.width, cy = (event.clientY - drag.dy - box.top) / box.height;
      const sig = current(); if (!sig) return;
      const w = state.size / 100, h = w * rect.width / sig.ratio / rect.height, { bw, bh } = turnedBox(w * rect.width, h * rect.height), fw = bw / rect.width, fh = bh / rect.height;
      let best = null, distance = Infinity;
      ANCHORS.forEach(([ax, ay], index) => { const px = (MARGIN + (1 - 2 * MARGIN) * ax) - ax * fw + fw / 2, py = (MARGIN + (1 - 2 * MARGIN) * ay) - ay * fh + fh / 2, d = Math.hypot((px - cx) * box.width, (py - cy) * box.height) / scale; if (d < distance) { distance = d; best = index; } });
      for (const dot of layer.querySelectorAll('.isg-anchors i')) dot.classList.toggle('is-near', Number(dot.dataset.i) === best && distance < SNAP_PX);
      if (distance < SNAP_PX) state.anchor = best; else { state.anchor = null; state.x = clamp(cx, 0, 1); state.y = clamp(cy, 0, 1); }
      place(); syncWhere();
    });
    const drop = () => { if (!drag) return; drag = null; el.classList.remove('is-grab'); layer.classList.remove('is-dragging'); for (const dot of layer.querySelectorAll('.isg-anchors i')) dot.classList.remove('is-near'); place(true); changed(); };
    el.addEventListener('pointerup', drop); el.addEventListener('pointercancel', drop);
    const degree = value => { const label = layer.querySelector('.isg-deg'); label.textContent = Math.round(value) + '°'; label.classList.toggle('is-snap', Math.round(value) % 15 === 0); };
    knob.addEventListener('pointerdown', event => { if (isBusy()) return; event.preventDefault(); event.stopPropagation(); knob.setPointerCapture(event.pointerId); turn = true; el.classList.add('is-turning'); degree(state.angle); });
    knob.addEventListener('pointermove', event => {
      if (!turn) return; const box = layer.querySelector('.isg-rot').getBoundingClientRect(), cx = box.left + box.width / 2, cy = box.top + box.height / 2;
      let angle = Math.atan2(event.clientY - cy, event.clientX - cx) * 180 / Math.PI + 90; if (angle > 180) angle -= 360;
      const near = Math.round(angle / 15) * 15; if (Math.abs(angle - near) < 4) angle = near;
      state.angle = Math.round(angle); degree(state.angle); place(); syncSliders();
    });
    const release = () => { if (!turn) return; turn = false; el.classList.remove('is-turning'); place(true); changed(); };
    knob.addEventListener('pointerup', release); knob.addEventListener('pointercancel', release);
  }

  /* ---- the panel ---- */
  const where = () => state.anchor !== null ? `${esc(tr('anchor' + state.anchor))}<small>${esc(tr('margin', { value: Math.round(MARGIN * 1000) / 10 }))}</small>` : `${esc(tr('free'))}<small>${esc(tr('freeAt', { x: Math.round(state.x * 100), y: Math.round(state.y * 100) }))}</small>`;
  function readout() {
    const tone = toneFor(state.lum), pct = Math.round(state.lum * 100), name = tr(tone === 'light' ? 'light' : 'dark');
    return `<span class="isg-meter"><i style="left:${pct}%"></i></span><p>${tr(state.tone === 'auto' ? 'readAuto' : 'readFixed', { value: pct, tone: esc(name) })}</p>`;
  }
  const duo = item => { const h = item.kind === 'shape' ? Math.min(24, 80 / item.ratio) : Math.min(26, 80 / item.ratio); return `<span class="isg-duo"><span class="isg-duo-d">${mark(item, item.light, h, 'light')}</span><span class="isg-duo-l">${mark(item, item.dark, h, 'dark')}</span></span>`; };
  const slider = (key, label, min, max, unit) => `<label class="isg-slider"><span>${esc(label)}</span><input type="range" min="${min}" max="${max}" step="1" value="${state[key]}" data-isg-k="${key}" style="--v:${(state[key] - min) / (max - min) * 100}%"><em>${state[key]}${unit}</em></label>`;
  function stampPanel() {
    const list = items.length ? `<div class="isg-sigs">${items.map(item => `<div class="isg-sigopt${item.id === state.id ? ' is-on' : ''}"><button type="button" class="isg-sigpick" data-isg-sig="${esc(item.id)}" aria-pressed="${item.id === state.id}"><span class="isg-dot"></span>${duo(item)}<small>${esc(item.name)}</small></button><button type="button" class="isg-del${confirmDelete === item.id ? ' is-armed' : ''}" data-isg-del="${esc(item.id)}" title="${esc(tr(confirmDelete === item.id ? 'deleteAgain' : 'deleteOne'))}">${esc(confirmDelete === item.id ? tr('deleteAgain') : '×')}</button></div>`).join('')}</div>` : `<p class="isg-note">${esc(loaded ? tr('empty') : '…')}</p>`;
    const on = Boolean(selected());
    return `<p class="isg-k isg-k-first">${esc(tr('mine'))} <span>· ${esc(tr('mineHint'))}</span></p>${list}
      <div class="isg-links"><button type="button" class="isg-link" data-isg-go="make">${esc(tr('make'))}</button>${on ? `<button type="button" class="isg-link isg-link-quiet" data-isg-remove>${esc(tr('remove'))}</button>` : ''}</div>
      ${on ? `<p class="isg-k">${esc(tr('where'))}</p><div class="isg-where" data-isg-where>${where()}</div>
      <p class="isg-k">${esc(tr('colour'))}</p><div class="isg-chips">${[['auto', 'toneAuto'], ['light', 'toneLight'], ['dark', 'toneDark']].map(([value, key]) => `<button type="button" class="isg-chip" data-isg-tone="${value}" aria-pressed="${state.tone === value}">${esc(tr(key))}</button>`).join('')}</div>
      <div class="isg-read" data-isg-read>${readout()}</div>${forVideo ? `<p class="isg-note">${esc(tr(state.tone === 'auto' ? 'videoReadAuto' : 'videoReadFixed'))}</p>` : ''}
      <div data-isg-colours>${colourRows()}</div>
      <p class="isg-k">${esc(tr('look'))}</p>${slider('size', tr('size'), 4, 40, '%')}${slider('opacity', tr('strength'), 10, 100, '%')}
      <div class="isg-angle">${slider('angle', tr('angle'), -180, 180, '°')}<button type="button" class="isg-zero" data-isg-zero>${esc(tr('zero'))}</button></div>
      <button type="button" class="isg-toggle" data-isg-halo aria-pressed="${state.halo}"><b></b>${esc(tr('halo'))} <small>${esc(tr('haloHint'))}</small></button>
      <div class="isg-keep"><b>✓</b>${esc(tr(forVideo ? 'videoKeep' : 'keep'))}<br><span>${esc(tr('keepNote'))}</span></div>
      ${forVideo ? '' : `<button type="button" class="isg-more" data-isg-more ${batch.running ? 'disabled' : ''}>${esc(tr('more'))}</button><p class="isg-note isg-more-note">${esc(tr(state.tone === 'auto' ? 'moreNoteAuto' : 'moreNoteFixed'))}</p>${batchView()}`}` : forVideo ? '' : batchView()}
      ${error ? `<p class="isg-error" role="alert">${esc(error)}</p>` : ''}`;
  }
  function makePanel() {
    const sig = current(), ph = sig ? (sig.kind === 'shape' ? Math.min(40, 150 / sig.ratio) : Math.min(44, 150 / sig.ratio)) : 0;
    const preview = `<div class="isg-preview"><div class="isg-pv-d">${mark(sig, make.light, ph, 'light')}<small>${esc(tr('onDark'))}</small></div><div class="isg-pv-l">${mark(sig, make.dark, ph, 'dark')}<small>${esc(tr('onLight'))}</small></div></div>`;
    const tabs = `<div class="isg-tabs">${[['ai', 'tabAi'], ['text', 'tabText'], ['logo', 'tabLogo']].map(([value, key]) => `<button type="button" class="${value === 'ai' ? 'is-ai' : ''}" data-isg-tab="${value}" aria-pressed="${make.tab === value}">${esc(tr(key))}</button>`).join('')}</div>`;
    let body = '';
    if (make.tab === 'ai') {
      const count = make.model === 'both' ? 4 : 2;
      body = `<input class="isg-field" data-isg-text value="${esc(make.text)}" maxlength="40" placeholder="${esc(tr('words'))}" aria-label="${esc(tr('words'))}">
        <p class="isg-k">${esc(tr('lookChoice'))}</p><div class="isg-chips">${LOOKS.map(look => `<button type="button" class="isg-chip" data-isg-look="${look}" aria-pressed="${make.look === look}">${esc(tr('look' + cap(look)))}</button>`).join('')}</div>
        <p class="isg-k">${esc(tr('model'))}</p><div class="isg-chips">${Object.keys(MODELS).map(model => `<button type="button" class="isg-chip" data-isg-model="${model}" aria-pressed="${make.model === model}">${esc(tr('model' + cap(model)))}</button>`).join('')}</div>
        <div class="isg-row isg-row-draw"><button type="button" class="isg-pill" data-isg-draw ${make.drawing || !make.text.trim() ? 'disabled' : ''}>${esc(tr(make.drawing ? 'drawing' : make.candidates.length ? 'drawAgain' : 'draw'))}</button><span class="isg-note">${tr('drawNote')}</span></div>
        <div class="isg-cands">${make.drawing ? Array.from({ length: count }, () => '<div class="isg-cand is-wait"></div>').join('') : make.candidates.map(item => `<button type="button" class="isg-cand" data-isg-pick="${esc(item.id)}" aria-pressed="${make.pick === item.id}">${mark({ kind: 'shape', url: item.url, ratio: item.ratio }, make.light, Math.min(44, 190 / item.ratio))}<em>${item.recipeId.startsWith('flux') ? 'FLUX.3' : 'Qwen'}</em></button>`).join('')}</div>`;
    } else if (make.tab === 'text') {
      body = `<input class="isg-field" data-isg-text value="${esc(make.text)}" maxlength="40" placeholder="${esc(tr('words'))}" aria-label="${esc(tr('words'))}">
        <p class="isg-k">${esc(tr('font'))}</p><div class="isg-fonts">${FONTS.map((font, index) => `<button type="button" data-isg-font="${index}" aria-pressed="${index === make.font}" style="font-family:${esc(font)}">${esc(make.text || 'Aa')}</button>`).join('')}</div>`;
    } else {
      const slot = (key, title, hint, file) => `<label class="isg-drop${file ? ' has-file' : ''}">${file ? `<img alt="" src="${esc(file.url)}">` : '<b>+</b>'}<span>${esc(title)}</span><small>${esc(hint)}</small><input type="file" accept="image/png,image/webp,image/jpeg" data-isg-file="${key}"></label>`;
      body = `<div class="isg-drops">${slot('logo', tr('logoMain'), tr('logoMainHint'), make.logo)}${slot('bright', tr('logoBright'), tr('logoBrightHint'), make.bright)}</div>
        <div class="isg-links"><button type="button" class="isg-link" data-isg-logo-asset>${esc(tr('logoFromAssets'))}</button></div>
        <button type="button" class="isg-toggle" data-isg-keep aria-pressed="${make.keepColours}"><b></b>${esc(tr('keepColours'))}</button>
        <p class="isg-note">${esc(tr('logoNote'))}</p>`;
    }
    const colours = make.tab === 'logo' && make.keepColours ? '' : `<p class="isg-note isg-note-colour">${esc(tr('makeColourNote'))}</p>`;
    const ready = make.tab === 'ai' ? Boolean(make.pick) : make.tab === 'text' ? Boolean(make.text.trim()) : Boolean(make.logo);
    return `${preview}${tabs}${body}${colours}
      <div class="isg-row"><button type="button" class="isg-pill" data-isg-save ${!ready || make.saving ? 'disabled' : ''}>${esc(tr(make.saving ? 'saving' : 'save'))}</button><button type="button" class="isg-quiet" data-isg-go="stamp">${esc(tr('cancel'))}</button></div>
      ${error ? `<p class="isg-error" role="alert">${esc(error)}</p>` : ''}
      <p class="isg-note">${esc(tr('sharedNote'))}</p>`;
  }
  function render() {
    if (!panel) return;
    panel.dataset.isgMode = mode;
    const head = `<p class="isg-eyebrow">${esc(tr(mode === 'make' ? 'newEyebrow' : 'eyebrow'))}</p>`;
    const markup = head + (mode === 'make' ? makePanel() : stampPanel());
    if (panel.innerHTML !== markup) panel.innerHTML = markup;
  }
  const syncWhere = () => { const box = panel?.querySelector('[data-isg-where]'); if (box) box.innerHTML = where(); };
  function syncRead() {
    const box = panel?.querySelector('[data-isg-read]'); if (box) { const markup = readout(); if (box.innerHTML !== markup) box.innerHTML = markup; }
    const rows = panel?.querySelector('[data-isg-colours]'); if (rows) { const markup = colourRows(); if (rows.innerHTML !== markup) rows.innerHTML = markup; }
  }
  // The two colours of the chosen signature, changeable at any time; the row in use at this spot is marked,
  // so a dark colour chosen over a dark spot says why it is not on the picture yet.
  function colourRows() {
    const item = selected(); if (!item || item.kind !== 'shape') return '';
    const using = toneFor(state.lum);
    const row = (key, list, value) => `<div class="isg-crow${using === key ? ' is-using' : ''}"><p>${esc(tr(key === 'light' ? 'lightFor' : 'darkFor'))}<small>${esc(tr(using === key ? 'usingNow' : key === 'dark' ? 'darkNotNow' : 'lightNotNow'))}</small></p><div class="isg-colours">${list.map(colour => `<button type="button" data-isg-colour="${key}" data-value="${colour}" aria-pressed="${colour === value}" style="background:${colour}" aria-label="${colour}"></button>`).join('')}<label class="isg-custom${list.includes(value) ? '' : ' is-on'}" title="${esc(tr('customColour'))}" style="--c:${esc(value)}"><input type="color" value="${esc(value)}" data-isg-colour-input="${key}" aria-label="${esc(tr('customColour'))}"></label></div></div>`;
    return `<p class="isg-k">${esc(tr('twoColours'))}</p>${row('light', LIGHTS, item.light)}${row('dark', DARKS, item.dark)}`;
  }
  let colourTimer = null;
  function setColour(key, value, { save = true } = {}) {
    const item = selected(); if (!item || !['light', 'dark'].includes(key) || !/^#[0-9a-f]{6}$/i.test(value)) return;
    item[key] = value.toLowerCase();
    if (!save) { place(); return; } // the colour window stays open while it is moved
    render(); place(true);
    clearTimeout(colourTimer); const id = item.id;
    colourTimer = setTimeout(async () => { try { await call('/' + encodeURIComponent(id), { light: item.light, dark: item.dark }, 'PUT'); changed(); } catch (problem) { error = problem.message; await load(); } }, 350);
  }
  function syncSliders() { for (const input of panel?.querySelectorAll('[data-isg-k]') || []) { const key = input.dataset.isgK; input.value = String(state[key]); input.style.setProperty('--v', (state[key] - Number(input.min)) / (Number(input.max) - Number(input.min)) * 100 + '%'); input.nextElementSibling.textContent = state[key] + (key === 'angle' ? '°' : '%'); } }
  function changed() { onChange(); }

  async function draw() {
    const environmentId = getEnvironmentId();
    if (!environmentId) { error = tr('needComfy'); render(); return; }
    make.drawing = true; make.pick = ''; error = ''; render(); place();
    try {
      const result = await call('/drafts', { environmentId, text: make.text.trim(), look: make.look, models: MODELS[make.model], count: 2 });
      make.candidates = result.items || []; make.pick = make.candidates[0]?.id || '';
    } catch (problem) { error = problem.message; }
    finally { make.drawing = false; render(); place(true); }
  }
  async function readFile(input) {
    const file = input.files?.[0]; input.value = ''; if (!file) return null;
    const url = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(file); });
    const ratio = await new Promise(resolve => { const image = new Image(); image.onload = () => resolve(image.naturalWidth / Math.max(1, image.naturalHeight)); image.onerror = () => resolve(1); image.src = url; });
    return { url, ratio, name: file.name.replace(/\.[^.]+$/, '') };
  }
  async function save() {
    make.saving = true; error = ''; render();
    try {
      let body;
      if (make.tab === 'ai') body = { name: tr('aiName', { look: tr('look' + cap(make.look)) }), draftId: make.pick };
      else if (make.tab === 'text') body = { name: make.text.trim(), kind: 'shape', origin: 'text', dataUrl: textSignatureShape(make.text.trim(), FONTS[make.font], panel.ownerDocument).url };
      else body = { name: make.logo.name || tr('logoName'), kind: make.keepColours ? 'image' : 'shape', origin: 'file', dataUrl: make.logo.url, ...(make.keepColours && make.bright ? { brightDataUrl: make.bright.url } : {}) };
      const item = await call('', body);
      items = [item, ...items.filter(row => row.id !== item.id)]; state.id = item.id; mode = 'stamp';
      make.candidates = []; make.pick = ''; make.logo = null; make.bright = null;
      changed();
    } catch (problem) { error = problem.message; }
    finally { make.saving = false; render(); place(true); }
  }
  async function remove(id) {
    try { await call('/' + encodeURIComponent(id), undefined, 'DELETE'); items = items.filter(item => item.id !== id); if (state.id === id) { state.id = ''; changed(); } }
    catch (problem) { error = problem.message; }
    confirmDelete = ''; render(); place();
  }

  function mount(element) {
    panel = element; if (!panel) return;
    if (!pickerHost?.isConnected) { pickerHost = panel.ownerDocument.createElement('div'); pickerHost.hidden = true; panel.ownerDocument.body.append(pickerHost); picker.mount(pickerHost); }
    if (!logoHost?.isConnected) { logoHost = panel.ownerDocument.createElement('div'); logoHost.hidden = true; panel.ownerDocument.body.append(logoHost); logoPicker.mount(logoHost); }
    panel.addEventListener('click', event => {
      if (isBusy()) return;
      const target = event.target; let control;
      if ((control = target.closest('[data-isg-sig]'))) { state.id = control.dataset.isgSig; confirmDelete = ''; error = ''; render(); place(true); changed(); return; }
      if ((control = target.closest('[data-isg-del]'))) { const id = control.dataset.isgDel; if (confirmDelete === id) void remove(id); else { confirmDelete = id; render(); } return; }
      if (target.closest('[data-isg-remove]')) { state.id = ''; render(); place(); changed(); return; }
      if ((control = target.closest('[data-isg-go]'))) { mode = control.dataset.isgGo; error = ''; confirmDelete = ''; render(); place(true); return; }
      if ((control = target.closest('[data-isg-tone]'))) { state.tone = control.dataset.isgTone; render(); place(true); changed(); return; }
      if (target.closest('[data-isg-zero]')) { state.angle = 0; syncSliders(); place(true); changed(); return; }
      if (target.closest('[data-isg-halo]')) { state.halo = !state.halo; render(); place(); changed(); return; }
      if (target.closest('[data-isg-more]')) { if (!batch.running && selected()) picker.openAssets(); onMore(); return; }
      if ((control = target.closest('[data-isg-tab]'))) { make.tab = control.dataset.isgTab; error = ''; render(); place(true); return; }
      if ((control = target.closest('[data-isg-look]'))) { make.look = control.dataset.isgLook; render(); return; }
      if ((control = target.closest('[data-isg-model]'))) { make.model = control.dataset.isgModel; render(); return; }
      if (target.closest('[data-isg-draw]')) { void draw(); return; }
      if ((control = target.closest('[data-isg-pick]'))) { make.pick = control.dataset.isgPick; render(); place(true); return; }
      if ((control = target.closest('[data-isg-font]'))) { make.font = Number(control.dataset.isgFont); render(); place(true); return; }
      if ((control = target.closest('[data-isg-colour]'))) { setColour(control.dataset.isgColour, control.dataset.value); return; }
      if (target.closest('[data-isg-keep]')) { make.keepColours = !make.keepColours; render(); place(true); return; }
      if (target.closest('[data-isg-logo-asset]')) { logoPicker.openAssets(); return; }
      if (target.closest('[data-isg-save]')) { void save(); }
    });
    panel.addEventListener('input', event => {
      const key = event.target.dataset?.isgK;
      if (key) { state[key] = Number(event.target.value); syncSliders(); place(); return; }
      const colourKey = event.target.dataset?.isgColourInput; if (colourKey) { setColour(colourKey, event.target.value, { save: false }); return; }
      if (event.target.matches('[data-isg-text]')) {
        make.text = event.target.value;
        if (make.tab === 'text') { for (const button of panel.querySelectorAll('[data-isg-font]')) button.textContent = make.text || 'Aa'; const sig = current(); const preview = panel.querySelector('.isg-preview'); if (preview) { const h = sig ? Math.min(40, 150 / sig.ratio) : 0; preview.querySelector('.isg-pv-d').firstElementChild?.remove(); preview.querySelector('.isg-pv-l').firstElementChild?.remove(); preview.querySelector('.isg-pv-d').insertAdjacentHTML('afterbegin', mark(sig, make.light, h)); preview.querySelector('.isg-pv-l').insertAdjacentHTML('afterbegin', mark(sig, make.dark, h, 'dark')); } place(); }
        const button = panel.querySelector('[data-isg-draw]'); if (button) button.disabled = make.drawing || !make.text.trim();
        const saveButton = panel.querySelector('[data-isg-save]'); if (saveButton && make.tab === 'text') saveButton.disabled = !make.text.trim();
      }
    });
    panel.addEventListener('change', async event => {
      const key = event.target.dataset?.isgK; if (key) { changed(); return; }
      const colourKey = event.target.dataset?.isgColourInput; if (colourKey) { setColour(colourKey, event.target.value); return; }
      const slot = event.target.dataset?.isgFile; if (!slot) return;
      try { make[slot] = await readFile(event.target); } catch { error = 'File'; }
      render(); place(true);
    });
    if (!loaded) void load(); else render();
  }
  function dispose() { clearCanvas(); panel = null; picker.closeAssets({ restoreFocus: false }); logoPicker.closeAssets({ restoreFocus: false }); }
  // visible: the signature tool is open; onCanvas: the editor shows the edit (not the original or a comparison)
  function sync({ visible: open, onCanvas = true } = {}) {
    const before = visible; visible = Boolean(open); showOnCanvas = onCanvas;
    if (visible && !before) { rect = pictureRect(); render(); }
    place();
  }
  // What the server stamps when the picture is saved, or null.
  // resolved: the colour shown here is the one stamped (this picture); off for other pictures, which read their own spot.
  function placement({ resolved = true } = {}) {
    const item = selected(); if (!item) return null;
    return { signatureId: item.id, ...(state.anchor !== null ? { anchor: state.anchor } : { x: Math.round(state.x * 10000) / 10000, y: Math.round(state.y * 10000) / 10000 }), width: state.size / 100, angle: state.angle, opacity: state.opacity / 100, tone: resolved && state.tone === 'auto' && measuredFor.startsWith(item.url + '|') ? toneFor(state.lum) : state.tone, halo: state.halo };
  }
  function summary() {
    const item = selected(); if (!item) return null;
    return { name: item.name, where: state.anchor !== null ? tr('anchor' + state.anchor) : tr('free') };
  }
  function exportState() { return { ...state }; }
  function restore(value) {
    measuredFor = '';
    if (!value || typeof value !== 'object') { state.id = ''; render(); place(); return; }
    if (typeof value.id === 'string') state.id = value.id;
    for (const [key, min, max] of [['size', 4, 40], ['opacity', 10, 100], ['angle', -180, 180]]) if (Number.isFinite(value[key])) state[key] = clamp(Math.round(value[key]), min, max);
    if (['auto', 'light', 'dark'].includes(value.tone)) state.tone = value.tone;
    if (typeof value.halo === 'boolean') state.halo = value.halo;
    state.anchor = Number.isInteger(value.anchor) && value.anchor >= 0 && value.anchor <= 8 ? value.anchor : null;
    if (state.anchor === null) { state.x = clamp(Number(value.x) || 0.5, 0, 1); state.y = clamp(Number(value.y) || 0.5, 0, 1); }
    render(); place();
  }
  return { mount, mountCanvas, sync, refresh: () => place(), dispose, placement, summary, exportState, restore, reload: load, items: () => items };
}
