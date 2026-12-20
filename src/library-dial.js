import { koEn as L } from '../shared/i18n.js';
import { FAMILY_DESCRIPTIONS } from '../shared/model-families.js';
import { createAssetDelete } from './asset-delete.js';
import { createAssetMove } from './asset-move.js';
import { createAssetRecordRemoval } from './asset-record-remove.js';
import { createFolderPicker } from './folder-picker.js';
import { openModelDownload, closeModelDownload } from '../ui/parts/civitai/download-window.ts';
import { pageZoom } from './ui-geometry.js';
import { appRequest } from '../shared/app-request.js';
import { renderLibraryTitle } from './library-title.js';

// Library › Models as a dial: one base model stands in the middle and the LoRAs of its family turn on an
// arc above it. Turning the arc (wheel, drag, arrow keys) is the only way of looking around; a LoRA at the
// front can be opened, which makes it the one in the middle and puts the pictures made with it on the arc.
// The screen is drawn on a stage 1080 high and scaled to the room it has, so cards keep one readable size.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const WY = 1440, R = 1100, STEP = 7.1 * Math.PI / 180, EASE = 'cubic-bezier(.2,.9,.2,1)';
const HERO = { y: 492, w: 240, h: 336 };
const hash = s => [...s].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
// A title written inside the file by whoever made it is sometimes a whole prompt; it is used only when it reads like a name.
const namelike = t => typeof t === 'string' && t.length > 0 && t.length <= 60 && (t.match(/,/g) || []).length < 2;
const title = m => m.civitai?.version?.modelName || (m.metadataSummary?.source === 'civitai' || namelike(m.metadataSummary?.title) ? m.metadataSummary?.title : '') || m.name;
const version = m => m.civitai?.version?.name || m.metadataSummary?.version || '';
const size = b => b >= 1e9 ? (b / 1073741824).toFixed(b >= 1e10 ? 0 : 1) + ' GB' : Math.round(b / 1048576) + ' MB';
const precision = m => (String(m.file || '').match(/(?:^|[_.-])(bf16|fp16|fp8(?:_scaled)?|fp32|int8|q\d(?:_k_[ms])?|nvfp4)(?=[_.-])/i) || [])[1]?.toLowerCase() || '';
const isAux = m => ['auxiliary', 'other'].includes(m.browseGroup) || m.entryType === 'package';
const isBase = m => m.browseGroup !== 'loras';
const tone = m => `${hash(m.family + m.id) % 360} 16% 22%`;
const poster = m => m?.remoteMedia?.posterUrl || '';
const small = m => { const url = poster(m); return url.startsWith('/api/civitai/media/') ? url + '/thumbnail?size=320' : url || (m.hasPreview ? `/api/models/${encodeURIComponent(m.id)}/preview` : ''); };
const canManage = m => m.entryType !== 'package' && !m.remoteOnly && m.capabilities?.fileActions !== false;
const wait = ms => new Promise(done => setTimeout(done, ms));
// What was in the middle and how far the arc was turned is kept while the app is open.
let remembered = null;

export function createLibraryDial({ escapeHtml: esc, toast = () => {}, door = {}, navigate = () => {}, openImage = () => {}, openPrompt = () => {}, openLora = () => {}, openSearch = () => {}, onDetailChange = () => {}, chooseFolder = null }) {
  let root = null, stage, ringEl, heroEl, heroText, panel, back, strip, find, vacant, tint, off = null, watch = null;
  let scale = 1, width = 1920, running = 0, settle = 0, drag = null, token = 0, sheet, noteTimer = 0, noteFor = null;
  const suggestedStrength = new Map();
  const busy = new Map(); let hush = false, cls = null, shed = null, shedTimer = 0, auxOpen = '', auxQ = '', tray, found = null;
  const worksWith = new Map(), picked = new Map(), folderPicker = createFolderPicker({ inApp: true });
  const pickable = m => canManage(m) && m.availability === 'available';
  async function ask(path, method = 'GET', body) {
    return appRequest(path, { method, body, cache: 'no-store' });
  }
  const fileOps = { escapeHtml: esc, toast, onApplied: () => reload() };
  const assetDelete = createAssetDelete(fileOps), assetMove = createAssetMove(fileOps);
  let remote = null;
  const recordRemoval = createAssetRecordRemoval({ request: ask, recordPath: id => `/api/models/${encodeURIComponent(id)}/record`, ...fileOps });
  const state = { items: [], byId: new Map(), fams: new Map(), fam: null, base: null, detail: null, hits: [], hit: 0, q: '' };
  const ring = { list: [], kind: 'lora', rot: 0, target: 0, span: 50, born: 0, from: 0, nodes: new Map(), total: 0 };
  const $ = s => root.querySelector(s), $$ = s => [...root.querySelectorAll(s)];
  const famName = key => key === 'OTHER' ? L('그 밖', 'Other') : FAMILY_DESCRIPTIONS[key] || key;
  // A box on screen is multiplied by the page zoom as well as the dial's own scale.
  const local = r => { const s = stage.getBoundingClientRect(), k = scale * pageZoom(); return { x: (r.left - s.left) / k, y: (r.top - s.top) / k, w: r.width / k, h: r.height / k }; };

  function fit() {
    if (!root) return; const w = root.clientWidth, h = root.clientHeight; if (!w || !h) return;
    scale = Math.min(h / 1080, w / 1400); width = Math.round(w / scale);
    stage.style.width = width + 'px'; stage.style.transform = `translate(0,${Math.max(0, (h - 1080 * scale) / 2)}px) scale(${scale})`; kick();
  }
  function picture(img, src) { if (!src) return img.remove(); img.onload = () => img.classList.add('is-in'); img.onerror = () => img.remove(); img.src = src; }

  // ---- the arc ----
  function setRing(list, kind, at = 0, total = list.length) {
    for (const n of ring.nodes.values()) n.remove(); ring.nodes.clear();
    Object.assign(ring, { list, kind, rot: at, target: at, born: performance.now(), from: at, total }); kick();
  }
  function card(i) {
    const it = ring.list[i], el = document.createElement('button'); el.type = 'button'; el.dataset.i = i;
    if (ring.kind === 'lora') {
      el.className = `ld-rc${it.availability === 'missing' ? ' is-gone' : ''}`;
      el.innerHTML = `<span class="ld-rc-img" style="--c:${tone(it)}"><b>${esc(title(it))}</b><img alt=""><u></u></span><span class="ld-rc-name">${esc(title(it))}</span>`;
      const img = el.querySelector('img'); img.style.cssText = 'position:relative'; picture(img, small(it));
    } else if (ring.kind === 'ghost') { el.className = 'ld-rc is-pic is-ghost'; el.innerHTML = `<span class="ld-rc-img">${i === 2 ? `<b>${L('만들면 여기에 놓여요', 'Pictures you make will stand here')}</b>` : ''}</span>`; el.tabIndex = -1;
    } else { el.className = 'ld-rc is-pic'; el.innerHTML = '<span class="ld-rc-img"><img alt=""></span>'; picture(el.querySelector('img'), `/api/gallery/images/${encodeURIComponent(it.id)}/thumbnail`); }
    ringEl.append(el); return el;
  }
  function kick() { if (root) running ||= requestAnimationFrame(tick); }
  function tick(now) {
    running = 0; if (!root) return;
    const n = ring.list.length, cx = width / 2, span = Math.min(ring.span * Math.PI / 180, Math.asin(Math.min(1, (cx - 70) / R)));
    ring.rot += (ring.target - ring.rot) * .17; if (Math.abs(ring.target - ring.rot) < .002) ring.rot = ring.target;
    const lo = Math.max(0, Math.floor(ring.rot - span / STEP - 1)), hi = Math.min(n - 1, Math.ceil(ring.rot + span / STEP + 1)), keep = new Set();
    const front = Math.round(ring.rot), hits = state.hits.length && ring.kind === 'lora' ? new Set(state.hits.map(m => m.id)) : null;
    let young = false;
    for (let i = lo; i <= hi; i++) {
      const a = (i - ring.rot) * STEP, edge = clamp((span - Math.abs(a)) / (STEP * .9), 0, 1); if (edge <= 0) continue;
      keep.add(i); let el = ring.nodes.get(i); if (!el) { el = card(i); ring.nodes.set(i, el); }
      const age = clamp((now - ring.born - Math.abs(i - ring.from) * 45) / 520, 0, 1), e = 1 - Math.pow(1 - age, 3); if (age < 1) young = true;
      const near = Math.max(0, 1 - Math.abs(a) / STEP), r = R * (.5 + .5 * e), s = (1 + .2 * near) * (.6 + .4 * e);
      el.style.transform = `translate(${(cx + r * Math.sin(a)).toFixed(1)}px,${(WY - r * Math.cos(a)).toFixed(1)}px) rotate(${a.toFixed(4)}rad) scale(${s.toFixed(3)})`;
      el.style.opacity = (edge * e).toFixed(3); el.style.zIndex = String(20 - Math.abs(i - front));
      el.classList.toggle('is-front', i === front); el.classList.toggle('is-hit', !!hits?.has(ring.list[i].id)); if (ring.kind === 'lora') el.classList.toggle('is-picked', picked.has(ring.list[i].id));
    }
    for (const [i, el] of ring.nodes) if (!keep.has(i)) { el.remove(); ring.nodes.delete(i); }
    ringEl.classList.toggle('is-finding', !!hits);
    $('[data-ld-dot]').style.left = (n > 1 ? ring.rot / (n - 1) * 100 : 50) + '%';
    if (n && ring.kind !== 'ghost') $('[data-ld-count]').textContent = `${front + 1} / ${ring.total.toLocaleString()}`;
    if (ring.rot !== ring.target || young) kick();
  }
  const turn = to => { ring.target = clamp(to, 0, Math.max(0, ring.list.length - 1)); kick(); };

  // ---- the one in the middle ----
  function setHero(m, fromRect, label) {
    const old = heroEl.querySelector('.ld-hero-card'), el = document.createElement('div');
    el.className = 'ld-hero-card'; el.style.setProperty('--c', m ? tone(m) : '40 6% 18%');
    // A model with no picture of its own (nothing on Civitai) wears the shared picture; only "no base model" stays words.
    if (m) el.classList.add('is-blank'); else el.innerHTML = `<b>${esc(label || '')}</b>`;
    if (m && (poster(m) || small(m))) { const probe = new Image(); probe.onload = () => { el.style.backgroundImage = `url("${probe.src}")`; el.classList.remove('is-blank'); }; probe.src = poster(m) || small(m); }
    heroEl.append(el);
    if (fromRect) { const x = width / 2 - HERO.w / 2; el.animate([{ transform: `translate(${fromRect.x - x}px,${fromRect.y - HERO.y}px) scale(${fromRect.w / HERO.w},${fromRect.h / HERO.h})`, transformOrigin: '0 0', opacity: .4 }, { transform: 'none', transformOrigin: '0 0', opacity: 1 }], { duration: 760, easing: EASE }); }
    else el.animate([{ opacity: 0, transform: 'scale(.9) translateY(30px)' }, { opacity: 1, transform: 'none' }], { duration: 600, easing: EASE });
    if (old) old.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.86) translateY(40px)' }], { duration: 420, easing: 'ease-in' }).onfinish = () => old.remove();
    tint.classList.remove('is-in');
    if (m && small(m)) { const probe = new Image(); probe.onload = () => { if (state.detail?.m === m || state.base === m) { tint.style.backgroundImage = `url("${probe.src}")`; tint.classList.add('is-in'); } }; probe.src = small(m); }
  }
  const heroWords = (kind, name, line) => { heroText.innerHTML = `<small>${esc(kind)}</small><h1>${esc(name)}</h1><p>${line}</p>`; };

  function browse(famKey, base, fromRect, at) {
    const fam = state.fams.get(famKey); if (!fam) return; flushNote();
    at ??= Math.min(6, Math.floor((fam.loras.length - 1) / 2));
    const same = state.fam === fam && state.base === (base || null) && !state.detail, was = state.detail;
    state.fam = fam; state.base = base || null; state.detail = null; stage.classList.remove('is-detail'); ring.span = 50;
    if (!same) setHero(base || null, fromRect, `${fam.name}\n${L('베이스 없음', 'No base model')}`);
    heroWords(`${fam.name} · ${L('베이스 모델', 'Base model')}`, base ? title(base) : L('이 계열의 베이스 모델은 없어요', 'No base model of this family'),
      base ? [version(base), precision(base), size(base.sizeBytes)].filter(Boolean).map(esc).join(' · ') + ` · <em>${L('눌러서 자세히', 'Click for details')}</em>` : L('로라만 있어요', 'LoRAs only'));
    setRing(fam.loras, 'lora', clamp(at, 0, Math.max(0, fam.loras.length - 1)));
    $('[data-ld-what]').innerHTML = `<b>${esc(fam.name)}</b> ${L('로라', 'LoRAs')}`;
    if (!fam.loras.length) $('[data-ld-count]').textContent = L('로라 없음', 'No LoRAs');
    $$('.ld-sb').forEach(b => b.classList.toggle('is-on', b.dataset.f === famKey && b.dataset.id === (base?.id || '')));
    $$('.ld-sg').forEach(g => g.classList.toggle('is-on', g.dataset.f === famKey));
    const on = $('.ld-sb.is-on'); if (on) strip.scrollTo({ left: on.offsetLeft - strip.clientWidth / 2 + 27 });
    if (was && !hush) onDetailChange(null);
    if (root.classList.contains('is-picking')) drawTray();
  }

  async function detail(m, fromRect, quiet) {
    const fam = state.fams.get(m.family), base = isBase(m), gone = m.availability === 'missing';
    hush = true;
    if (!base && (state.fam !== fam || state.detail)) browse(fam.key, fam.bases.includes(state.base) ? state.base : fam.bases[0], null, fam.loras.indexOf(m));
    if (base && (state.fam !== fam || state.base !== m || state.detail)) browse(fam.key, m);
    hush = false;
    const home = base ? null : state.base;
    state.detail = { m, at: base ? Math.round(ring.target) : fam.loras.indexOf(m) }; stage.classList.add('is-detail'); ring.span = 24;
    if (!base) setHero(m, fromRect);
    heroWords(`${fam.name} · ${base ? L('베이스 모델', 'Base model') : L('로라', 'LoRA')}`, title(m), esc(version(m) || m.file));
    flushNote(); if (cls?.id !== m.id) cls = null; renderPanel(m); readNote(m);
    back.innerHTML = `${home ? `<span style="background-image:${small(home) ? `url('${small(home)}'),` : ''}url('/public/models/model-no-preview.svg')"></span>` : ''}<div><small>${base ? L('이 계열', 'This family') : L('베이스', 'Base')}</small><b>${esc(home ? title(home) : fam.name)}</b><em>${L(`← 로라 ${fam.loras.length}개로 돌아가기`, `← Back to ${fam.loras.length} LoRAs`)}</em></div>`;
    setRing([], 'pic'); $('[data-ld-what]').textContent = L('이 모델로 만든 그림', 'Pictures made with this model'); $('[data-ld-count]').textContent = L('찾는 중…', 'Looking…');
    if (!quiet) onDetailChange({ type: 'model', id: m.id });
    try {
      const res = await (await fetch(`/api/models/${encodeURIComponent(m.id)}/related-images?limit=60`)).json();
      if (!root || state.detail?.m !== m) return;
      const list = res.items || []; setRing(list, 'pic', Math.min(3, Math.floor(list.length / 2)), res.total || list.length);
      if (!list.length) { setRing(Array.from({ length: 5 }, () => ({})), 'ghost', 2, 0); $('[data-ld-count]').textContent = L('아직 없어요', 'None yet'); }
    } catch { if (root && state.detail?.m === m) $('[data-ld-count]').textContent = ''; }
  }
  function renderPanel(m) {
    const base = isBase(m), gone = m.availability === 'missing', manage = canManage(m), state_ = busy.get(m.id) || '';
    const words = (m.triggerWords || []).filter(w => typeof w === 'string').flatMap(w => w.split(',')).map(w => w.trim()).filter(Boolean);
    const page = m.civitai?.version ? `https://civitai.com/models/${m.civitai.version.modelId}?modelVersionId=${m.civitai.version.id}` : '';
    const facts = [[size(m.sizeBytes), L('용량', 'Size')], precision(m) && [precision(m), L('정밀도', 'Precision')], [m.civitai?.version?.baseModel || (m.base !== 'Unknown' && m.base) || '—', L('베이스', 'Base')], [m.civitai?.status === 'matched' ? 'Civitai' : L('내 파일만', 'My file only'), L('확인된 곳', 'Confirmed by')]].filter(Boolean);
    const foot = gone ? [['record', L('남은 기록 지우기', 'Remove the leftover record')]] : [['move', L('옮기기', 'Move')], ['delete', L('지우기', 'Delete')], m.hashStatus !== 'ready' && ['hash', L('해시 계산', 'Work out hash')], ['sync', L('Civitai와 맞추기', 'Sync with Civitai')], ['class', L('분류 고치기', 'Fix classification')]].filter(Boolean);
    panel.innerHTML = `<div class="ld-have${gone ? ' is-gone' : ''}" style="--k:0"><svg viewBox="0 0 24 24">${gone ? '<circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16.5v.1"/>' : '<path d="m5 12.5 4.5 4.5L19 7.5"/>'}</svg>${gone ? L('기록만 남고 파일이 없어요', 'Only the record is left; the file is gone') : L('내 라이브러리에 있어요', 'In your library')}</div>
      <div class="ld-facts" style="--k:1">${facts.map(([v, k]) => `<div><b>${esc(v)}</b>${k}</div>`).join('')}</div>
      ${m.path || m.file ? `<button type="button" class="ld-file" style="--k:1" data-ld-path="${esc(m.path || m.file)}" title="${L('누르면 경로 복사', 'Click to copy the path')}"><small>${L('파일 · 저장된 곳', 'File · where it is kept')}</small><b>${esc(m.file || m.name || '')}</b>${m.path ? `<span>${esc(String(m.path).slice(0, Math.max(0, String(m.path).length - String(m.file || '').length)).replace(/[\\/]$/, ''))}</span>` : ''}</button>` : ''}
      ${base ? '' : `<div class="ld-h" style="--k:2">${L('트리거 단어 · 누르면 복사', 'Trigger words · click to copy')}</div><div style="--k:2">${words.length ? `<div class="ld-words">${words.slice(0, 12).map(w => `<button type="button" data-ld-word="${esc(w)}" title="${esc(w)}">${esc(w)}</button>`).join('')}</div>` : `<div class="ld-none">${L('적힌 단어가 없어요', 'No trigger words recorded')}</div>`}</div>`}
      <div class="ld-note" style="--k:3">${base ? '' : `<div class="ld-str"><label><span>${L('내가 쓰는 강도', 'My strength')}</span><input type="number" step="0.05" min="-10" max="10" inputmode="decimal" placeholder="—" data-ld-strength></label><button type="button" class="ld-str-hint" data-ld-act="strength-civitai" hidden></button></div>`}<label class="ld-memo"><span>${L('메모', 'Memo')} <i data-ld-saved></i></span><textarea rows="1" maxlength="2000" spellcheck="false" placeholder="${L('어디에 잘 맞는지, 같이 쓰는 모델…', 'What it suits, what you pair it with…')}" data-ld-memo></textarea></label></div>
      <div class="ld-acts" style="--k:4">${words.length ? `<button type="button" class="is-main" data-ld-act="prompt">${L('만들기에서 쓰기', 'Use in Create')}</button>` : ''}${base || gone ? '' : `<button type="button" data-ld-act="lora">${L('ComfyUI로 보내기', 'Send to ComfyUI')}</button>`}${page ? `<a href="${page}" target="_blank" rel="noreferrer">${L('Civitai에서 보기 ↗', 'View on Civitai ↗')}</a>` : ''}</div>
      ${manage ? `<div class="ld-foot" style="--k:5">${state_ ? `<span class="ld-busy">${esc(state_)}</span>` : foot.map(([act, label]) => `<button type="button" data-ld-act="${act}">${label}</button>`).join('<i>·</i>')}</div>${classBlock(m)}` : ''}`;
    showSuggestedStrength(m, suggestedStrength.get(m.id));
  }
  // ---- memo and strength: written down by the user, kept by model (backend/model-notes.mjs) ----
  async function readNote(m) {
    noteFor = null;
    const record = isBase(m) ? null : ask(`/api/model-assets/${encodeURIComponent(m.id)}`).catch(() => null);
    try {
      const note = await ask(`/api/model-assets/${encodeURIComponent(m.id)}/note`); if (!root || state.detail?.m !== m) return;
      const memo = $('[data-ld-memo]'), strength = $('[data-ld-strength]'); if (memo) memo.value = note.memo || ''; if (strength) strength.value = note.strength ?? '';
      noteFor = m;
    } catch { /* The memo stays empty and is not saved over what could not be read. */ }
    const suggested = (await record)?.civitaiStrength; if (suggested) suggestedStrength.set(m.id, suggested);
    showSuggestedStrength(m, suggested);
  }
  // The strength Civitai's own example pictures used for this LoRA (backend/model-civitai-strength.mjs): shown as the
  // field's placeholder and offered as one click; it is only written down when the user takes it.
  function showSuggestedStrength(m, suggested) {
    const hint = $('[data-ld-act="strength-civitai"]'), strength = $('[data-ld-strength]');
    if (!root || state.detail?.m !== m || !hint || !strength || !Number.isFinite(suggested?.value)) return;
    const value = String(suggested.value);
    strength.placeholder = value; hint.dataset.value = value; hint.hidden = false;
    hint.textContent = `Civitai ${value}`;
    hint.title = L(`Civitai 예시 그림 ${suggested.samples}장에 쓰인 강도의 가운데 값 · 누르면 이 강도로 적어 둬요`, `The middle strength of ${suggested.samples} Civitai example pictures · click to use it`);
    hint.setAttribute('aria-label', hint.title);
  }
  function noteBody() {
    const memo = $('[data-ld-memo]'), strength = $('[data-ld-strength]'), body = {}; if (memo) body.memo = memo.value.slice(0, 2000);
    if (strength) { const v = strength.value.trim() === '' ? null : Number(strength.value); if (v === null || (Number.isFinite(v) && v >= -10 && v <= 10)) body.strength = v; }
    return body;
  }
  function flushNote() {
    if (!noteTimer || !noteFor || !root) { clearTimeout(noteTimer); noteTimer = 0; return; }
    clearTimeout(noteTimer); noteTimer = 0; const m = noteFor, body = noteBody(), mark = $('[data-ld-saved]');
    if (!Object.keys(body).length) return;
    ask(`/api/model-assets/${encodeURIComponent(m.id)}/note`, 'PUT', body).then(() => { if (mark?.isConnected) mark.textContent = L('· 적어 뒀어요', '· saved'); }, error => toast(error.message, { kind: 'error' }));
  }
  function noteChanged() { if (!noteFor) return; const mark = $('[data-ld-saved]'); if (mark) mark.textContent = ''; clearTimeout(noteTimer); noteTimer = setTimeout(flushNote, 800); }

  // ---- hash and Civitai sync: started here, watched until the model's own record changes ----
  function redraw(m) {
    if (!root) return; if (isAux(m)) drawAux();
    if (state.detail?.m !== m) return; const keep = noteFor === m ? noteBody() : null; renderPanel(m); panel.querySelectorAll(':scope > *').forEach(el => { el.style.transitionDelay = '0s'; });
    if (keep) { const memo = $('[data-ld-memo]'), strength = $('[data-ld-strength]'); if (memo) memo.value = keep.memo ?? ''; if (strength) strength.value = keep.strength ?? ''; }
  }
  function working(m, text) { if (text) busy.set(m.id, text); else busy.delete(m.id); redraw(m); }
  // ---- classification: whether a file is a model you generate with, an auxiliary one, or left to the app ----
  const MODES = [['auto', '앱이 정하게', 'Let the app decide'], ['creative', '생성 모델', 'Generating model'], ['auxiliary', '보조 모델', 'Auxiliary model'], ['unknown', '모름', 'Unknown']];
  const PURPOSES = [['image', '이미지', 'Image'], ['video', '영상', 'Video'], ['music', '음악', 'Music'], ['voice', '음성', 'Voice'], ['local-ai', '로컬 AI', 'Local AI']];
  function classBlock(m) {
    if (cls?.id !== m.id) return '';
    if (!cls.data) return `<div class="ld-class"><span class="ld-none">${cls.error ? esc(cls.error) : L('분류를 읽는 중…', 'Reading its classification…')}</span></div>`;
    const now = cls.data.mode === 'auto' ? L(`지금은 앱이 정했어요 · ${cls.data.browseGroup === 'auxiliary' || cls.data.browseGroup === 'other' ? '보조 모델' : '생성 모델'}`, `Decided by the app now · ${cls.data.browseGroup === 'auxiliary' || cls.data.browseGroup === 'other' ? 'auxiliary' : 'generating'}`) : L('지금은 내가 정해 둔 분류예요', 'Set by you now');
    return `<div class="ld-class"><small>${now}</small><div class="ld-class-row">${MODES.map(([k, ko, en]) => `<button type="button" data-ld-mode="${k}" data-id="${esc(m.id)}" class="${cls.mode === k ? 'is-on' : ''}">${L(ko, en)}</button>`).join('')}</div>
      ${cls.mode === 'creative' ? `<div class="ld-class-row is-sub"><span>${L('무엇을 만드는 데 쓰나요', 'What is it for')}</span>${PURPOSES.map(([k, ko, en]) => `<button type="button" data-ld-purpose="${k}" data-id="${esc(m.id)}" class="${cls.purposes.includes(k) ? 'is-on' : ''}">${L(ko, en)}</button>`).join('')}</div>` : ''}
      ${cls.error ? `<span class="ld-class-err">${esc(cls.error)}</span>` : ''}
      <div class="ld-foot"><button type="button" data-ld-act="class-save" data-id="${esc(m.id)}"${cls.saving || (cls.mode === 'creative' && !cls.purposes.length) ? ' disabled' : ''}>${cls.saving ? L('바꾸는 중…', 'Changing…') : L('이렇게 바꾸기', 'Change to this')}</button><i>·</i><button type="button" data-ld-act="class-close" data-id="${esc(m.id)}">${L('그만두기', 'Leave as is')}</button></div></div>`;
  }
  async function openClass(m) {
    if (cls?.id === m.id) { cls = null; return redraw(m); }
    const mine = cls = { id: m.id, data: null, mode: 'auto', purposes: [], saving: false, error: '' }; redraw(m);
    try { const data = await ask(`/api/model-assets/${encodeURIComponent(m.id)}/classification`); if (cls !== mine) return; mine.data = data; mine.mode = data.mode; mine.purposes = [...(data.selectedPurposes?.length ? data.selectedPurposes : data.purposes || [])].filter(k => PURPOSES.some(([p]) => p === k)); }
    catch (error) { if (cls !== mine) return; mine.error = error.message; }
    redraw(m);
  }
  async function saveClass(m) {
    const mine = cls; if (!mine?.data || mine.saving) return; mine.saving = true; mine.error = ''; redraw(m);
    try {
      await ask(`/api/model-assets/${encodeURIComponent(m.id)}/classification`, 'PUT', { mode: mine.mode, ...(mine.mode === 'creative' ? { purposes: mine.purposes } : {}), revision: mine.data.revision });
      if (cls === mine) cls = null; toast(L('분류를 바꿨어요', 'Classification changed'), { kind: 'success' }); await reload();
    } catch (error) { mine.saving = false; mine.error = error.message; if (cls === mine) redraw(m); }
  }
  async function refreshOne(m) { const fresh = await ask(`/api/model-assets/${encodeURIComponent(m.id)}`); Object.assign(m, fresh.item || fresh); }
  async function startHash(m) {
    if (busy.has(m.id)) return; const mine = token; working(m, L('해시 계산 중…', 'Working out the hash…'));
    try {
      await ask(`/api/models/${encodeURIComponent(m.id)}/hash`, 'POST', {});
      for (let i = 0; i < 600 && mine === token; i++) { await wait(2000); await refreshOne(m); if (['ready', 'error', 'failed'].includes(m.hashStatus)) break; }
      if (mine === token) toast(m.hashStatus === 'ready' ? L('해시를 계산했어요', 'Hash worked out') : L('해시를 계산하지 못했어요', 'The hash could not be worked out'));
    } catch (error) { toast(error.message, { kind: 'error' }); }
    if (mine === token) working(m, '');
    else busy.delete(m.id);
  }
  async function startSync(m) {
    if (busy.has(m.id)) return; const mine = token; working(m, L('Civitai와 맞추는 중…', 'Syncing with Civitai…'));
    try {
      const job = await ask('/api/civitai/sync', 'POST', { ids: [m.id] });
      for (let i = 0; i < 300 && mine === token; i++) { await wait(1500); const now = await ask(`/api/civitai/jobs/${encodeURIComponent(job.id)}`); if (!['queued', 'running'].includes(now.status)) break; }
      if (mine === token) { await refreshOne(m); toast(m.civitai?.status === 'matched' ? L('Civitai 정보와 맞췄어요', 'Synced with Civitai') : L('Civitai에서 이 파일을 찾지 못했어요', 'Civitai does not know this file')); }
    } catch (error) { toast(error.message, { kind: 'error' }); }
    if (mine === token) working(m, '');
    else busy.delete(m.id);
  }
  // After a move, a delete or a removed record the whole list is read again and the dial stands where it stood.
  async function reload() {
    if (!root) return; const mine = token, at = { fam: state.fam?.key, base: state.base?.id, rot: state.detail ? state.detail.at : Math.round(ring.target), open: state.detail?.m.id };
    try { const { items, refreshing } = await fetchAll(); if (mine !== token || !root) return; picked.clear(); root.classList.remove('is-picking'); build(items, at); drawTray(); drawAux(); drawShed(); followRefresh(refreshing, mine); } catch { /* The screen keeps what it showed. */ }
  }

  // ---- auxiliary models: not on the dial; a plain list to see whether one is here ----
  function auxList(q = '') {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean), groups = new Map();
    for (const m of state.items) if (isAux(m) && words.every(w => `${m.name} ${m.file} ${m.kind}`.toLowerCase().includes(w))) { const k = m.kind || L('그 밖', 'Other'); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(m); }
    const rows = [...groups].sort((a, b) => b[1].length - a[1].length);
    const row = m => {
      const gone = m.availability === 'missing', open = auxOpen === m.id, doing = busy.get(m.id);
      const tools = !canManage(m) ? `<span>${L('앱이 묶어서 관리하는 모델이에요', 'Managed by the app as a package')}</span>` : doing ? `<span class="ld-busy">${esc(doing)}</span>` : (gone ? [['record', L('남은 기록 지우기', 'Remove the leftover record')]] : [['move', L('옮기기', 'Move')], ['delete', L('지우기', 'Delete')], m.hashStatus !== 'ready' && ['hash', L('해시 계산', 'Work out hash')], ['class', L('분류 고치기', 'Fix classification')]]).filter(Boolean).map(([act, label]) => `<button type="button" data-ld-act="${act}" data-id="${esc(m.id)}">${label}</button>`).join('<i>·</i>');
      return `<button type="button" class="ld-aux${gone ? ' is-gone' : ''}${open ? ' is-open' : ''}" data-ld-aux="${esc(m.id)}" aria-expanded="${open}"><b>${esc(m.file || m.name)}</b><span>${[gone ? L('파일 없음', 'File gone') : '', precision(m), m.sizeBytes ? size(m.sizeBytes) : ''].filter(Boolean).join(' · ')}</span></button>${open ? `<div class="ld-aux-more"><small>${esc(m.path || m.file || '')}</small>${worksBlock(m)}<div class="ld-foot">${tools}</div>${classBlock(m)}</div>` : ''}`;
    };
    return rows.length ? rows.map(([k, list]) => `<h4>${esc(k)} <i>${list.length}</i></h4>${list.sort((a, b) => a.name.localeCompare(b.name)).map(row).join('')}`).join('') : `<p class="ld-none">${L('이 이름의 보조 모델은 없어요', 'No auxiliary model of this name')}</p>`;
  }
  // Which base models an auxiliary file goes with, as the app works it out from the file (backend components owner).
  function worksBlock(m) {
    const w = worksWith.get(m.id); if (!w || w === 'loading' || !m.componentKind) return '';
    const bases = (w.models || []).filter(x => x.availability !== 'missing' && state.byId.has(x.id)).slice(0, 6); if (!bases.length && !w.families?.length) return '';
    return `<div class="ld-works"><span>${L('함께 쓰는 모델', 'Goes with')}${w.families?.length ? ' · ' + w.families.map(f => esc(famName(f))).join(', ') : ''}</span>${bases.map(x => `<button type="button" data-ld-open="${esc(x.id)}">${esc(title(state.byId.get(x.id)))}</button>`).join('')}</div>`;
  }
  function readWorks(m) {
    if (!m?.componentKind || worksWith.has(m.id)) return; worksWith.set(m.id, 'loading');
    ask('/api/components/works-with?' + new URLSearchParams({ id: m.id })).then(data => { worksWith.set(m.id, data); if (root && auxOpen === m.id) drawAux(); }, () => worksWith.delete(m.id));
  }
  const drawAux = () => { const list = sheet.querySelector('[data-ld-aux-list]'); if (list) { const top = list.scrollTop; list.innerHTML = auxList(auxQ); list.scrollTop = top; } };
  function openSheet(q = '') {
    closeShed(); auxQ = q; const n = state.items.filter(isAux).length;
    sheet.innerHTML = `<header><div><small>${L('생성에 직접 고르지 않는 파일', 'Files you do not pick for generating')}</small><h3>${L('보조 모델', 'Auxiliary models')} <i>${n}</i></h3></div><button type="button" data-ld-act="sheet-close" aria-label="${L('닫기', 'Close')}"><svg viewBox="0 0 24 24" width="18" height="18"><path d="M6 6l12 12M18 6 6 18"/></svg></button></header>
      <label class="ld-sheet-find"><input type="search" value="${esc(q)}" placeholder="${L('이름으로 있는지 보기', 'See whether a name is here')}" autocomplete="off" spellcheck="false" data-ld-aux-find></label><div class="ld-sheet-list" data-ld-aux-list>${auxList(q)}</div>`;
    sheet.classList.add('is-on');
  }

  // ---- folders: which folders the models are read from ----
  function shedState(source) {
    const p = source.progress;
    if (source.userPaused || p?.status === 'paused') return { kind: 'paused', text: L('읽기를 멈춰 뒀어요', 'Reading is paused') };
    if (['running', 'queued'].includes(p?.status) || source.status === 'scanning') return { kind: 'running', text: p?.total ? L(`읽는 중 · ${p.indexed || 0} / ${p.total}`, `Reading · ${p.indexed || 0} / ${p.total}`) : L('파일 찾는 중…', 'Finding files…'), ratio: p?.total ? clamp((p.indexed || 0) / p.total, 0, 1) : 0 };
    if (source.error || source.status === 'error') return { kind: 'error', text: source.error || L('읽지 못했어요', 'Could not be read') };
    if (source.watchError) return { kind: 'error', text: L('새 파일을 지켜보지 못하고 있어요', 'Not watching for new files') };
    return { kind: 'ok', text: source.watching ? L('새 파일이 생기면 알아서 올라와요', 'New files come up on their own') : L('직접 다시 읽어야 새 파일이 올라와요', 'Read again by hand for new files') };
  }
  function drawShed() {
    if (!shed?.shown) return; const list = sheet.querySelector('[data-ld-shed-list]'); if (!list) return; const top = list.scrollTop;
    const gone = state.items.filter(m => m.availability === 'missing' && canManage(m)), add = sheet.querySelector('[data-ld-act=folder-add]'); if (add) add.disabled = !!shed.adding;
    list.innerHTML = !shed.sources ? `<p class="ld-none">${shed.error ? esc(shed.error) : L('폴더를 읽는 중…', 'Reading folders…')}</p>`
      : (gone.length ? `<div class="ld-src-gone"><span>${L(`파일이 없어진 모델 ${gone.length}개의 기록이 남아 있어요.`, `Records remain for ${gone.length} models whose files are gone.`)}</span><button type="button" data-ld-act="gone-records">${L('기록 지우기…', 'Remove records…')}</button></div>` : '')
      + (shed.sources.map(source => {
        const st = shedState(source), doing = shed.busy.has(source.id), asking = shed.asking === source.id, n = source.totalCount ?? source.modelCount ?? 0;
        const auto = !!(source.civitaiAutoSync ?? source.civitaiSync?.enabled), cs = source.civitaiSync || {}, syncing = auto && ['running', 'queued'].includes(cs.status);
        const autoText = !auto ? '' : syncing ? L(` · Civitai와 맞추는 중 ${cs.completed || 0} / ${cs.total || 0}`, ` · syncing with Civitai ${cs.completed || 0} / ${cs.total || 0}`) : cs.status === 'paused' ? L(' · Civitai 맞추기 멈춤', ' · Civitai sync paused') : cs.error ? L(' · Civitai 맞추기 실패', ' · Civitai sync failed') : '';
        const tool = (name, label, risky) => `<button type="button" data-ld-shed-do="${name}" data-id="${esc(source.id)}"${doing ? ' disabled' : ''}${risky ? ' class="is-risky"' : ''}>${label}</button>`;
        return `<article class="ld-src is-${st.kind}${asking ? ' is-asking' : ''}"><div class="ld-src-head"><b>${esc(source.name)}</b>${auto ? `<i title="${L('이 폴더의 모델은 Civitai 정보와 자동으로 맞춰요', 'Models here are synced with Civitai automatically')}">${L('Civitai 자동', 'Civitai auto')}</i>` : ''}<em>${n.toLocaleString()}${L('개', '')}</em><button type="button" class="ld-src-open${shed.inner?.id === source.id ? ' is-on' : ''}" data-ld-shed-do="inner" data-id="${esc(source.id)}" aria-expanded="${shed.inner?.id === source.id}">${L('안쪽 폴더', 'Inside')}<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg></button></div><small title="${esc(source.path)}">${esc(source.path)}</small>${source.excluded?.length ? `<p class="ld-src-out">${L('빼 둔 폴더', 'Left out')} <b>${source.excluded.map(esc).join(' · ')}</b></p>` : ''}<p title="${esc(st.text)}">${esc(st.text)}${autoText ? `<b>${esc(autoText)}</b>` : ''}</p>${st.kind === 'running' ? `<u><s style="width:${(st.ratio * 100).toFixed(1)}%"></s></u>` : ''}
          <div class="ld-foot">${asking ? `<span>${L('등록을 풀까요? 다이얼에서만 사라지고 파일은 그대로 있어요.', 'Unregister? It only leaves the dial; the files stay.')}</span>${tool('remove-yes', L('등록 풀기', 'Unregister'), true)}<i>·</i>${tool('remove-no', L('그만두기', 'Keep'))}`
            : `${st.kind === 'running' ? tool('pause', L('멈추기', 'Pause')) : st.kind === 'paused' ? tool('resume', L('이어서 읽기', 'Resume')) : tool('scan', L('다시 읽기', 'Read again'))}<i>·</i>${tool(auto ? 'auto-off' : 'auto-on', auto ? L('Civitai 자동 끄기', 'Civitai auto off') : L('Civitai 자동 켜기', 'Civitai auto on'))}${st.kind === 'running' ? '' : '<i>·</i>' + tool('remove', L('등록 풀기…', 'Unregister…'), true)}`}</div>${shed.inner?.id === source.id ? drawInner(source) : ''}</article>`;
      }).join('') || `<p class="ld-none">${L('아직 등록한 폴더가 없어요. 모델이 든 폴더를 추가하면 다이얼에 놓여요.', 'No folders yet. Add a folder of models and they stand on the dial.')}</p>`);
    list.scrollTop = top;
  }
  // The folders inside a registered folder: one can be left out of the dial (its models are taken out, the files stay)
  // and taken back in. Stepping into a folder shows the folders inside it.
  function drawInner(source) {
    const inner = shed.inner, trail = inner.under ? inner.under.split('/') : [], fresh = inner.fresh; inner.fresh = '';
    const crumbs = [`<button type="button" data-ld-inner-go="">${esc(source.name)}</button>`, ...trail.map((part, i) => `<button type="button" data-ld-inner-go="${esc(trail.slice(0, i + 1).join('/'))}">${esc(part)}</button>`)].join('<i>›</i>');
    const rows = inner.loading && !inner.folders ? `<p class="ld-inner-note">${L('폴더를 살펴보는 중…', 'Looking inside…')}</p>` : inner.error ? `<p class="ld-inner-note">${esc(inner.error)}</p>`
      : !inner.folders?.length ? `<p class="ld-inner-note">${L('이 안에는 폴더가 없어요.', 'No folders in here.')}</p>`
      : inner.folders.map((f, i) => { const parentOut = f.excluded && !source.excluded?.includes(f.path);
        return `<div class="ld-inner-row${f.excluded ? ' is-out' : ''}" style="--i:${Math.min(i, 14)}"><button type="button" class="ld-inner-name" data-ld-inner-go="${esc(f.path)}" title="${L('안으로 들어가기', 'Step inside')}">${esc(f.name)}</button><em>${f.excluded ? L('빠짐', 'left out') : `${f.count.toLocaleString()}${L('개', '')}`}</em>${parentOut ? '' : `<button type="button" class="ld-inner-flip" data-ld-inner-flip="${esc(f.path)}"${inner.busy ? ' disabled' : ''}>${f.excluded ? L('다시 넣기', 'Take back') : L('빼기', 'Leave out')}</button>`}</div>`; }).join('');
    return `<div class="ld-inner${inner.loading ? ' is-loading' : ''}${fresh ? ' is-' + fresh : ''}"><nav>${crumbs}</nav><div class="ld-inner-rows">${rows}</div><p class="ld-inner-hint">${L('빼면 그 폴더의 모델이 다이얼에서 빠지고 다시 읽지 않아요 · 파일은 그대로예요', 'Leaving a folder out takes its models off the dial and stops reading it · the files stay')}</p></div>`;
  }
  async function openInner(id, under = '') {
    if (!shed) return; const mine = shed.inner = { id, under, loading: true, folders: shed.inner?.id === id ? shed.inner.folders : null, fresh: shed.inner?.id === id ? '' : 'open' }; drawShed();
    try { const read = await ask(`/api/model-sources/${encodeURIComponent(id)}/folders?` + new URLSearchParams({ under })); if (shed?.inner !== mine) return; mine.folders = read.folders || []; mine.error = ''; mine.fresh = 'fresh'; }
    catch (error) { if (shed?.inner !== mine) return; mine.error = error.message; }
    mine.loading = false; drawShed();
  }
  async function flipInner(folder) {
    const inner = shed?.inner, source = shed?.sources?.find(item => item.id === inner?.id); if (!inner || !source || inner.busy) return;
    const now = source.excluded || [], out = now.includes(folder), next = out ? now.filter(f => f !== folder) : [...now, folder];
    inner.busy = true; drawShed();
    try {
      const saved = await ask(`/api/model-sources/${encodeURIComponent(source.id)}/excluded`, 'PUT', { folders: next }); Object.assign(source, saved); shed.stale = true;
      toast(out ? L(`${folder} 폴더를 다시 넣었어요 · 다시 읽는 중이에요`, `${folder} is back · reading it again`) : L(`${folder} 폴더를 뺐어요 · 파일은 그대로예요`, `${folder} is left out · the files stay`));
    } catch (error) { toast(error.message, { kind: 'error' }); }
    if (shed?.inner === inner) { inner.busy = false; await openInner(inner.id, inner.under); } readShed();
  }
  async function readShed() {
    if (!shed) return; clearTimeout(shedTimer); const mine = shed;
    try {
      const read = await ask('/api/model-sources'); if (shed !== mine || !root) return;
      mine.sources = (read.items || []).slice().sort((a, b) => (b.totalCount || 0) - (a.totalCount || 0) || a.name.localeCompare(b.name)); mine.error = '';
      const running = mine.sources.some(source => shedState(source).kind === 'running' || (source.civitaiAutoSync && ['running', 'queued'].includes(source.civitaiSync?.status))), mark = mine.sources.map(source => source.id + ':' + (source.totalCount || 0)).join('|');
      // What the folders hold changed and nothing is being read any more: the dial is laid out again.
      if (mine.mark !== undefined && mark !== mine.mark) mine.stale = true; mine.mark = mark;
      if (mine.stale && !running) { mine.stale = false; await reload(); if (shed !== mine || !root) return; }
      if (!mine.shown && !running) { shed = null; return; }
      drawShed(); shedTimer = setTimeout(readShed, running ? 1200 : 6000);
    } catch (error) { if (shed !== mine) return; mine.error = error.message; drawShed(); shedTimer = setTimeout(readShed, 6000); }
  }
  function openShed() {
    auxOpen = ''; shed = Object.assign(shed || { busy: new Set(), asking: '' }, { shown: true });
    sheet.innerHTML = `<header><div><small>${L('여기 등록한 폴더의 모델이 다이얼에 놓여요 · 파일은 건드리지 않아요', 'Models in these folders stand on the dial · the files are never touched')}</small><h3>${L('모델이 든 폴더', 'Folders of models')}</h3></div><button type="button" data-ld-act="sheet-close" aria-label="${L('닫기', 'Close')}"><svg viewBox="0 0 24 24" width="18" height="18"><path d="M6 6l12 12M18 6 6 18"/></svg></button></header>
      <div class="ld-sheet-bar"><button type="button" class="ld-add" data-ld-act="folder-add"><svg viewBox="0 0 24 24" width="16" height="16"><path d="M12 5v14M5 12h14"/></svg>${L('폴더 추가', 'Add a folder')}</button><button type="button" data-ld-act="folder-find">${L('ComfyUI 폴더에서 찾기', 'Find in ComfyUI folders')}</button></div><div class="ld-found" data-ld-found-folders hidden></div><div class="ld-sheet-list" data-ld-shed-list></div>`;
    sheet.classList.add('is-on'); drawShed(); readShed();
  }
  // Folders a connected ComfyUI keeps its models in that are not registered here yet.
  function drawFound() {
    const box = sheet.querySelector('[data-ld-found-folders]'); if (!box) return; box.hidden = !found; if (!found) return;
    box.innerHTML = found.loading ? `<p>${L('ComfyUI의 모델 폴더를 살펴보는 중…', 'Looking through the ComfyUI model folders…')}</p>` : found.error ? `<p>${esc(found.error)}</p>`
      : !found.folders.length ? `<p>${L('ComfyUI의 모델 폴더는 이미 모두 등록돼 있어요.', 'Every ComfyUI model folder is already registered.')}</p>`
      : `<p>${L(`아직 등록하지 않은 폴더 ${found.folders.length}개`, `${found.folders.length} folders not registered yet`)}</p>${found.folders.map((f, i) => `<div class="ld-found-row"><div><b>${esc(f.label || f.path)}</b><small title="${esc(f.path)}">${esc(f.path)}</small></div><button type="button" data-ld-found-add="${i}"${found.busy ? ' disabled' : ''}>${L('등록', 'Register')}</button></div>`).join('')}`;
  }
  async function findFolders() {
    if (found?.loading) return; if (found) { found = null; return drawFound(); }
    const mine = found = { loading: true, folders: [] }; drawFound();
    try {
      const envs = (await ask('/api/comfy/environments')).items || [], seen = new Set();
      for (const env of envs) { const read = await ask('/api/components/discovery?' + new URLSearchParams({ environmentId: env.id })).catch(() => null); for (const f of read?.folders || []) if (f.exists && !f.registered && !seen.has(f.path.toLowerCase())) { seen.add(f.path.toLowerCase()); mine.folders.push({ ...f, environmentId: env.id }); } }
      if (!envs.length) mine.error = L('연결된 ComfyUI가 없어요.', 'No ComfyUI is connected.');
    } catch (error) { mine.error = error.message; }
    mine.loading = false; if (found === mine) drawFound();
  }
  async function addFound(i) {
    const f = found?.folders[i]; if (!f || found.busy) return; found.busy = true; drawFound();
    try { await ask('/api/components/sources', 'POST', { folders: [{ path: f.path, ...(f.kind ? { kind: f.kind } : {}) }], environmentId: f.environmentId }); found.folders.splice(i, 1); if (shed) shed.stale = true; toast(L('폴더를 등록했어요 · 파일을 읽는 중이에요', 'Folder registered · reading its files'), { kind: 'success' }); }
    catch (error) { toast(error.message, { kind: 'error' }); }
    if (found) { found.busy = false; drawFound(); } readShed();
  }
  function closeShed() { found = null; if (shed) { shed.shown = false; shed.asking = ''; shed.inner = null; } }
  async function addFolder() {
    if (!shed || shed.adding) return; shed.adding = true; drawShed();
    try {
      const chosen = await folderPicker.choose({ title: L('모델이 든 폴더 고르기', 'Choose a folder of models') }), path = typeof chosen === 'string' ? chosen : chosen?.path;
      if (path) { const read = await ask('/api/model-sources/batch', 'POST', { paths: [path], autoSync: true }), item = read.items?.[0]; if (item?.status === 'error') throw new Error(item.error?.message || item.error || L('폴더를 등록하지 못했어요', 'The folder could not be registered')); shed.stale = true; toast(L('폴더를 등록했어요 · 모델을 읽고 Civitai와 자동으로 맞춰요', 'Folder registered · reading its models and syncing them with Civitai'), { kind: 'success' }); }
    } catch (error) { toast(error.message, { kind: 'error' }); }
    if (shed) { shed.adding = false; readShed(); }
  }
  async function shedDo(name, id) {
    if (!shed?.sources?.some(item => item.id === id)) return;
    if (name === 'remove') { shed.asking = id; drawShed(); return; }
    if (name === 'remove-no') { shed.asking = ''; drawShed(); return; }
    if (name === 'inner') { if (shed.inner?.id === id) { shed.inner = null; drawShed(); } else openInner(id); return; }
    shed.busy.add(id); drawShed();
    try {
      if (name === 'remove-yes') { await ask('/api/model-sources/' + encodeURIComponent(id), 'DELETE', {}); shed.asking = ''; shed.stale = true; }
      else if (name === 'auto-on' || name === 'auto-off') { await ask('/api/civitai/source-sync/' + encodeURIComponent(id), 'POST', { action: name === 'auto-on' ? 'enable' : 'disable' }); toast(name === 'auto-on' ? L('이 폴더의 모델을 Civitai와 자동으로 맞춰요', 'Models in this folder are synced with Civitai automatically') : L('이 폴더는 Civitai와 자동으로 맞추지 않아요', 'This folder is no longer synced automatically')); }
      else await ask(`/api/model-sources/${encodeURIComponent(id)}/${name}`, 'POST', {});
    } catch (error) { toast(error.message, { kind: 'error' }); }
    if (shed) { shed.busy.delete(id); readShed(); }
  }

  // ---- picking several: any LoRA on the arc, across families, then move or delete them together ----
  function drawTray() {
    const on = root.classList.contains('is-picking'), n = picked.size, here = (state.fam?.loras || []).filter(pickable), all = here.length > 0 && here.every(m => picked.has(m.id));
    tray.classList.toggle('is-on', on);
    if (on) tray.innerHTML = `<b>${n ? L(`${n}개 골랐어요`, `${n} picked`) : L('고를 로라를 누르세요', 'Click the LoRAs to pick')}</b><button type="button" data-ld-act="pick-all">${all ? L('이 계열 풀기', 'Unpick this family') : L(`이 계열 ${here.length}개 전부`, `All ${here.length} of this family`)}</button><i></i><button type="button" data-ld-act="pick-move"${n ? '' : ' disabled'}>${L('옮기기', 'Move')}</button><button type="button" data-ld-act="pick-delete" class="is-risky"${n ? '' : ' disabled'}>${L('지우기', 'Delete')}</button><i></i><button type="button" data-ld-act="pick-end">${L('그만두기', 'Done')}</button>`;
    $('[data-ld-act=pick]').classList.toggle('is-on', on); kick();
  }
  // What to show: opens from the title at the top left, like the other Library pages. One line per family of models,
  // then the things kept off the dial (auxiliary models, folders) and choosing several at once.
  const showOn = () => !!root?.querySelector('.ld-show.is-on');
  function closeShow() { const el = $('.ld-show'); if (!el?.classList.contains('is-on')) return false; el.classList.remove('is-on'); return true; }
  function openShow() {
    const el = $('.ld-show'), fams = [...state.fams.values()].sort((a, b) => (a.key === 'OTHER') - (b.key === 'OTHER') || (b.loras.length + b.bases.length) - (a.loras.length + a.bases.length));
    const line = (attrs, now, text, n) => `<button type="button" class="ld-show-line${now ? ' is-now' : ''}" ${attrs}><span>${text}</span>${n === undefined ? '' : `<em>${Number(n).toLocaleString()}</em>`}</button>`;
    const aux = state.items.filter(isAux).length;
    el.innerHTML = `<div class="ld-show-in"><header><small>${L('라이브러리 · 모델', 'Library · Models')}</small><h2>${L('무엇을 볼까요', 'What to show')}</h2></header><div class="ld-show-cols">
      <section><h4>${L('모델 계열', 'Model family')}</h4><div class="ld-show-scroll">${fams.map(f => line(`data-ld-show-do="fam" data-f="${esc(f.key)}"`, state.fam === f, esc(f.name), f.loras.length + f.bases.length)).join('') || `<p>${L('아직 모델이 없어요', 'No models yet')}</p>`}</div></section>
      <section><h4>${L('다이얼 밖', 'Off the dial')}</h4>${line('data-ld-show-do="aux"', false, L('보조 모델', 'Auxiliary models'), aux)}${line('data-ld-show-do="folders"', false, L('폴더 관리', 'Folders'))}
        <h4 class="is-next">${L('한꺼번에', 'Several at once')}</h4>${line('data-ld-show-do="pick"', false, L('로라 여러 개 고르기', 'Pick several LoRAs'))}</section></div></div>
      <button type="button" class="ld-show-close" data-ld-show-do="close" aria-label="${L('닫기', 'Close')}">✕</button>`;
    el.classList.add('is-on');
  }
  function showDo(b) {
    const what = b.dataset.ldShowDo; closeShow();
    if (what === 'fam') { const fam = state.fams.get(b.dataset.f); if (fam) browse(fam.key, fam.bases.includes(state.base) ? state.base : fam.bases[0]); }
    else if (what === 'aux') openSheet(); else if (what === 'folders') openShed(); else if (what === 'pick') picking(true);
  }
  function picking(on) { if (on && state.detail) leave(); if (!on) picked.clear(); root.classList.toggle('is-picking', on); drawTray(); }
  function togglePick(m) {
    if (!pickable(m)) return toast(L('파일이 없거나 앱이 관리하는 모델은 고를 수 없어요', 'A model with no file, or one the app manages, cannot be picked'));
    if (picked.has(m.id)) picked.delete(m.id); else picked.set(m.id, m);
    if (!root.classList.contains('is-picking')) root.classList.add('is-picking'); drawTray();
  }
  const pickedAssets = () => [...picked.values()].map(m => ({ ...m, kind: 'model' }));

  const closeSheet = () => { sheet.classList.remove('is-on'); closeShed(); auxOpen = ''; };

  function leave() { const d = state.detail; if (d) browse(state.fam.key, state.base, null, d.at); }

  // ---- find ----
  function search() {
    if (remote) closeRemote();
    const words = state.q.split(/\s+/).filter(Boolean);
    state.hits = words.length ? state.items.filter(m => !isAux(m) && words.every(w => [title(m), m.name, m.file, version(m), ...(m.triggerWords || [])].join(' ').toLowerCase().includes(w))) : [];
    const aux = words.length ? state.items.filter(m => isAux(m) && words.every(w => `${m.name} ${m.file} ${m.kind}`.toLowerCase().includes(w))).length : 0;
    state.hit = 0; state.aux = aux; const none = words.length > 0 && !state.hits.length && !aux;
    stage.classList.toggle('is-vacant', none); vacant.classList.toggle('is-on', none);
    if (none) vacant.innerHTML = `<div class="ld-vacant-slot"></div><div><h3>${L(`“${esc(find.value.trim())}”은(는) 아직 없어요`, `“${esc(find.value.trim())}” is not here yet`)}</h3><p>${L('내 라이브러리에는 없는 모델이에요.<br>Civitai에서 같은 이름을 찾아 받을 수 있어요.', 'This model is not in your library.<br>You can look for the same name on Civitai and get it.')}</p><button type="button" data-ld-act="civitai">${L('Civitai에서 찾아보기', 'Look on Civitai')}</button></div>`;
    if (state.hits.length) go(0); else { $('[data-ld-found]').innerHTML = aux ? `<button type="button" data-ld-act="aux-found">${L(`보조 모델에 ${aux}개 있어요`, `${aux} among auxiliary models`)}</button>` : words.length ? L('없어요', 'Not here') : ''; kick(); }
  }
  function go(i) {
    const n = state.hits.length; if (!n) return; state.hit = (i + n) % n; const m = state.hits[state.hit], fam = state.fams.get(m.family);
    $('[data-ld-found]').innerHTML = L(`${state.hit + 1} / ${n}개 있어요`, `${state.hit + 1} of ${n} here`) + (n > 1 ? L(' · Enter 다음', ' · Enter for next') : '') + (state.aux ? ` · <button type="button" data-ld-act="aux-found">${L(`보조 ${state.aux}`, `${state.aux} auxiliary`)}</button>` : '');
    if (isBase(m)) return browse(fam.key, m);
    const at = fam.loras.indexOf(m);
    if (state.fam === fam && !state.detail) turn(at); else browse(fam.key, fam.bases.includes(state.base) ? state.base : fam.bases[0], null, at);
  }

  // A model asked for from another screen: one on the dial opens in the middle, an auxiliary one in its list,
  // and one that is only known on Civitai is shown as not here yet, with a way to get it.
  function openById(id) {
    if (state.detail?.m.id === id) return; const m = state.byId.get(id);
    if (m && !isAux(m)) return detail(m, null, true);
    if (m) { openSheet(); auxOpen = id; readWorks(m); drawAux(); sheet.querySelector(`[data-ld-aux="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'center' }); return; }
    if (/^civitai:[1-9]\d*$/.test(id)) return void showRemote(id.slice(8));
    toast(L('이 모델은 라이브러리에 없어요', 'This model is not in your library'));
  }
  async function showRemote(versionId) {
    const mine = remote = { id: versionId, version: null }; find.value = ''; state.q = ''; state.hits = [];
    stage.classList.add('is-vacant'); vacant.classList.add('is-on'); vacant.innerHTML = `<div class="ld-vacant-slot"></div><div><h3>${L('Civitai에서 알아보는 중…', 'Asking Civitai…')}</h3></div>`;
    try {
      const value = await ask(`/api/civitai/versions/${encodeURIComponent(versionId)}?cached=1`), v = value.version || value; if (remote !== mine || !root) return;
      mine.version = v; const cover = (v.images || []).find(image => image.posterUrl || image.previewUrl?.startsWith('/api/civitai/media/')), src = cover?.posterUrl || cover?.previewUrl || '';
      vacant.innerHTML = `<div class="ld-vacant-slot"${src ? ` style="background:url('${esc(src.startsWith('/api/civitai/media/') ? src + '/thumbnail?size=320' : src)}') center/cover"` : ''}></div><div><small>${L('아직 내 라이브러리에 없는 모델', 'Not in your library yet')}</small><h3>${esc(v.modelName || v.name || '')}</h3><p>${[v.name, v.baseModel, v.type].filter(Boolean).map(esc).join(' · ')}</p><div class="ld-vacant-acts"><button type="button" data-ld-act="remote-get">${L('내려받기', 'Download')}</button>${v.modelId ? `<a href="https://civitai.com/models/${encodeURIComponent(v.modelId)}?modelVersionId=${encodeURIComponent(v.id)}" target="_blank" rel="noreferrer">${L('Civitai에서 보기 ↗', 'View on Civitai ↗')}</a>` : ''}<button type="button" class="is-quiet" data-ld-act="remote-close">${L('닫기', 'Close')}</button></div></div>`;
    } catch (error) { if (remote !== mine || !root) return; vacant.innerHTML = `<div class="ld-vacant-slot"></div><div><h3>${L('이 모델을 알아보지 못했어요', 'This model could not be looked up')}</h3><p>${esc(error.message)}</p><div class="ld-vacant-acts"><button type="button" class="is-quiet" data-ld-act="remote-close">${L('닫기', 'Close')}</button></div></div>`; }
  }
  function closeRemote(quiet) { if (!remote) return false; remote = null; stage.classList.remove('is-vacant'); vacant.classList.remove('is-on'); if (!quiet) onDetailChange(null); return true; }

  function bind() {
    off = new AbortController(); const o = { signal: off.signal };
    root.addEventListener('wheel', e => {
      if (e.target.closest('.ld-sheet,.ld-show,textarea')) return;
      if (e.target.closest('.ld-strip')) { strip.scrollLeft += e.deltaY || e.deltaX; e.preventDefault(); return; }
      e.preventDefault(); turn(ring.target + clamp((Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX) / 100, -3, 3));
      clearTimeout(settle); settle = setTimeout(() => turn(Math.round(ring.target)), 140);
    }, { signal: off.signal, passive: false });
    ringEl.addEventListener('pointerdown', e => { if (e.button) return; drag = { x: e.clientX, at: ring.target, moved: false }; ringEl.setPointerCapture(e.pointerId); }, o);
    ringEl.addEventListener('pointermove', e => { if (!drag) return; const d = (e.clientX - drag.x) / scale; if (Math.abs(d) > 5) drag.moved = true; if (drag.moved) turn(drag.at - d / 136); }, o);
    ringEl.addEventListener('pointercancel', () => { drag = null; }, o);
    ringEl.addEventListener('pointerup', e => {
      const d = drag; drag = null; if (!d) return; if (d.moved) return turn(Math.round(ring.target));
      const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('.ld-rc'); if (!el) return; const i = Number(el.dataset.i);
      if (ring.kind === 'lora' && (root.classList.contains('is-picking') || e.ctrlKey || e.metaKey)) return togglePick(ring.list[i]);
      if (i !== Math.round(ring.target)) return turn(i);
      if (ring.kind === 'lora') detail(ring.list[i], local(el.querySelector('.ld-rc-img').getBoundingClientRect())); else if (ring.kind === 'pic') openImage(ring.list[i].id);
    }, o);
    root.addEventListener('click', e => {
      const t = e.target;
      const showBtn = t.closest('[data-ld-show-do]'); if (showBtn) return showDo(showBtn);
      if (t.closest('.ld-show')) { if (t.classList.contains('ld-show')) closeShow(); return; }
      if (t.closest('.ld-hero-card')) { if (!state.detail && state.base) detail(state.base); return; }
      if (t.closest('.ld-back')) return leave();
      const sb = t.closest('.ld-sb'); if (sb) return browse(sb.dataset.f, state.byId.get(sb.dataset.id), local(sb.getBoundingClientRect()));
      const bar = t.closest('.ld-scrub-bar'); if (bar) { const r = bar.getBoundingClientRect(); return turn(Math.round((e.clientX - r.left) / r.width * (ring.list.length - 1))); }
      const kept = t.closest('[data-ld-path]'); if (kept) { navigator.clipboard?.writeText(kept.dataset.ldPath).then(() => toast(L('경로를 복사했어요', 'Path copied')), () => toast(L('복사하지 못했어요. 경로는 파일 이름 아래에 있어요', 'Could not copy. The path is under the file name'), { kind: 'error' })); return; }
      const word = t.closest('[data-ld-word]'); if (word) { navigator.clipboard?.writeText(word.dataset.ldWord).then(() => toast(L('복사했어요', 'Copied')), () => {}); return; }
      const actEl = t.closest('[data-ld-act]'), act = actEl?.dataset.ldAct, m = state.byId.get(actEl?.dataset.id) || state.detail?.m;
      const opener = t.closest('[data-ld-open]'); if (opener) { closeSheet(); return openById(opener.dataset.ldOpen); }
      const auxRow = t.closest('[data-ld-aux]'); if (auxRow) { auxOpen = auxOpen === auxRow.dataset.ldAux ? '' : auxRow.dataset.ldAux; readWorks(state.byId.get(auxOpen)); return drawAux(); }
      const shedTool = t.closest('[data-ld-shed-do]'); if (shedTool) return void shedDo(shedTool.dataset.ldShedDo, shedTool.dataset.id);
      const innerGo = t.closest('[data-ld-inner-go]'); if (innerGo && shed?.inner) return void openInner(shed.inner.id, innerGo.dataset.ldInnerGo);
      const innerFlip = t.closest('[data-ld-inner-flip]'); if (innerFlip) return void flipInner(innerFlip.dataset.ldInnerFlip);
      const modeEl = t.closest('[data-ld-mode]'), purposeEl = t.closest('[data-ld-purpose]');
      if (modeEl && cls?.data) { cls.mode = modeEl.dataset.ldMode; cls.error = ''; return redraw(state.byId.get(cls.id)); }
      if (purposeEl && cls?.data) { const k = purposeEl.dataset.ldPurpose; cls.purposes = cls.purposes.includes(k) ? cls.purposes.filter(x => x !== k) : [...cls.purposes, k]; return redraw(state.byId.get(cls.id)); }
      if (m && act === 'class') return void openClass(m);
      if (m && act === 'class-save') return void saveClass(m);
      if (m && act === 'class-close') { cls = null; return redraw(m); }
      if (act === 'show') return openShow();
      if (act === 'folders') return openShed();
      if (act === 'folder-add') return void addFolder();
      if (act === 'folder-find') return void findFolders();
      const foundAdd = t.closest('[data-ld-found-add]'); if (foundAdd) return void addFound(Number(foundAdd.dataset.ldFoundAdd));
      if (act === 'gone-records') return recordRemoval.open(state.items.filter(x => x.availability === 'missing' && canManage(x)).map(x => ({ id: x.id, file: x.file, name: x.name, path: x.path || '', availability: 'missing' })));
      if (act === 'pick') return picking(!root.classList.contains('is-picking'));
      if (act === 'pick-end') return picking(false);
      if (act === 'pick-all') { const here = (state.fam?.loras || []).filter(pickable), all = here.every(x => picked.has(x.id)); for (const x of here) if (all) picked.delete(x.id); else picked.set(x.id, x); return drawTray(); }
      if (act === 'pick-move' && picked.size) return assetMove.open(pickedAssets());
      if (act === 'pick-delete' && picked.size) return assetDelete.open(pickedAssets());
      if (act === 'sheet') return openSheet();
      if (act === 'aux-found') return openSheet(find.value.trim());
      if (act === 'sheet-close') return closeSheet();
      if (m && act === 'move') return assetMove.open({ ...m, kind: 'model' });
      if (m && act === 'delete') return assetDelete.open({ ...m, kind: 'model' });
      if (m && act === 'record') return recordRemoval.open([{ id: m.id, file: m.file, name: m.name, path: m.path || '', availability: 'missing' }]);
      if (m && act === 'hash') return void startHash(m);
      if (m && act === 'sync') return void startSync(m);
      if (m && act === 'strength-civitai') { const strength = $('[data-ld-strength]'); if (!strength || !noteFor) return; strength.value = actEl.dataset.value; noteChanged(); return flushNote(); }
      if (act === 'remote-get' && remote?.version) return openModelDownload({ version: remote.version, chooseFolder, toast, navigate, openOwned: id => openById(id) });
      if (act === 'remote-close') return void closeRemote();
      if (act === 'civitai') return openSearch(find.value.trim());
      if (act === 'prompt' && m) return openPrompt({ positive: (m.triggerWords || []).filter(w => typeof w === 'string').join(', '), negative: '', source: `${title(m)} · ${L('트리거 단어', 'Trigger words')}`, sourceReference: { type: 'model', id: m.id } });
      if (act === 'lora' && m) return openLora({ modelId: m.id, name: title(m), file: m.file });
    }, o);
    find.addEventListener('input', () => { state.q = find.value.trim().toLowerCase(); search(); }, o);
    root.addEventListener('input', e => {
      if (e.target.matches('[data-ld-memo],[data-ld-strength]')) noteChanged();
      else if (e.target.matches('[data-ld-aux-find]')) { auxQ = e.target.value; drawAux(); }
    }, o);
    root.addEventListener('focusout', e => { if (e.target.matches('[data-ld-memo],[data-ld-strength]')) flushNote(); }, o);
    window.addEventListener('keydown', e => {
      if (!root || e.defaultPrevented) return;
      if (e.key === 'Escape' && closeShow()) { e.preventDefault(); return; }
      if (e.key === 'Escape' && sheet.classList.contains('is-on')) { closeSheet(); e.preventDefault(); return; }
      if (e.key === 'Escape' && remote) { closeRemote(); e.preventDefault(); return; }
      if (e.key === 'Escape' && root.classList.contains('is-picking')) { picking(false); e.preventDefault(); return; }
      if (e.key === 'Escape' && e.target instanceof HTMLElement && e.target.matches('[data-ld-memo],[data-ld-strength]')) { e.target.blur(); e.preventDefault(); return; }
      if (e.key === 'Escape') { if (state.detail) { leave(); e.preventDefault(); } else if (find.value) { find.value = ''; state.q = ''; search(); e.preventDefault(); } return; }
      if (e.key === 'Enter' && state.hits.length && document.activeElement === find) { go(state.hit + (e.shiftKey ? -1 : 1)); e.preventDefault(); return; }
      if (e.target instanceof HTMLElement && e.target.closest('input,textarea,select,[contenteditable]')) return;
      if (e.key === 'ArrowRight') turn(Math.round(ring.target) + 1); else if (e.key === 'ArrowLeft') turn(Math.round(ring.target) - 1);
    }, o);
    watch = new ResizeObserver(fit); watch.observe(root);
  }

  async function fetchAll() {
    // The first page says how many there are; the rest are asked for together instead of one after another.
    const first = await ask('/api/model-assets?limit=120&offset=0'), items = [...first.items], total = Number(first.total) || 0, refreshing = first.refreshing === true;
    if (first.items.length < 120) return { items, refreshing };
    const offsets = []; for (let offset = 120; offset < total; offset += 120) offsets.push(offset);
    for (const page of await Promise.all(offsets.map(offset => ask(`/api/model-assets?limit=120&offset=${offset}`)))) items.push(...page.items);
    // A list that grew while it was read is finished one page at a time, as before.
    for (let offset = Math.max(120, offsets.at(-1) + 120 || 120); items.length >= offset; offset += 120) { const page = await ask(`/api/model-assets?limit=120&offset=${offset}`); items.push(...page.items); if (page.items.length < 120) break; }
    return { items, refreshing };
  }
  // While the app is still reading model folders the list comes from the last one made; it is read again until it is current.
  function followRefresh(refreshing, mine) {
    if (refreshing) setTimeout(() => { if (mine !== token || !root) return; if (root.classList.contains('is-picking')) followRefresh(true, mine); else void reload(); }, 3000);
  }
  function build(items, at) {
    state.items = items; state.byId = new Map(items.map(m => [m.id, m])); state.fams = new Map(); state.fam = null; state.base = null; state.detail = null;
    for (const m of items) {
      if (isAux(m)) continue;
      if (!state.fams.has(m.family)) state.fams.set(m.family, { key: m.family, name: famName(m.family), bases: [], loras: [] });
      state.fams.get(m.family)[isBase(m) ? 'bases' : 'loras'].push(m);
    }
    const fams = [...state.fams.values()].sort((a, b) => (a.key === 'OTHER') - (b.key === 'OTHER') || (b.loras.length + b.bases.length) - (a.loras.length + a.bases.length));
    for (const f of fams) { f.bases.sort((a, b) => b.sizeBytes - a.sizeBytes); f.loras.sort((a, b) => title(a).localeCompare(title(b))); }
    $('.ld-loading')?.remove(); $('[data-ld-aux-n]').textContent = String(items.filter(isAux).length); $('[data-ld-total]').textContent = (items.length - items.filter(isAux).length).toLocaleString();
    if (!fams.length) { heroWords(L('모델', 'Models'), L('아직 모델이 없어요', 'No models yet'), L('오른쪽 위 폴더 관리에서 모델이 든 폴더를 추가하면 여기에 놓여요', 'Add a folder of models in Folders, top right, and they will stand here')); return; }
    strip.innerHTML = fams.map(f => `<div class="ld-sg" data-f="${esc(f.key)}"><small>${esc(f.name)} · ${f.loras.length}</small><div>${(f.bases.length ? f.bases : [null]).map(b => `<button type="button" class="ld-sb${b ? ' is-model' : ''}" data-f="${esc(f.key)}" data-id="${esc(b?.id || '')}" style="--c:${b ? tone(b) : '40 5% 16%'}" title="${esc(b ? title(b) : f.name)}">${b ? '<img alt="">' : `<i>${L('베이스 없음', 'No base')}</i>`}</button>`).join('')}</div></div>`).join('');
    $$('.ld-sb img').forEach(img => { img.style.cssText = 'position:relative'; picture(img, small(state.byId.get(img.parentElement.dataset.id))); });
    const keep = at?.fam && state.fams.get(at.fam), first = keep || fams[0];
    browse(first.key, keep ? state.byId.get(at.base) || first.bases[0] : first.bases[0], null, keep ? at.rot : undefined);
    const open = at?.open && state.byId.get(at.open); if (open && !isAux(open)) detail(open, null, true); else if (at?.open) onDetailChange(null);
  }
  async function load(mine) {
    const { items, refreshing } = await fetchAll(); if (mine !== token || !root) return;
    const want = door.want; door.want = ''; build(items, remembered); followRefresh(refreshing, mine);
    if (door.aux) { door.aux = false; openSheet(); }
    if (want) openById(want); else if (/[?&]civitai=sync\b/.test(location.hash)) openShed();
  }

  function mount(element) {
    root = element; root.className = 'library-dial'; const mine = ++token;
    root.innerHTML = `<div class="ld-stage"><div class="ld-tint"></div><div class="ld-glow"></div><div class="ld-arc"></div>
      <p class="ld-loading">${L('모델을 불러오는 중…', 'Bringing your models…')}</p>
      <div class="ld-ring"></div><div class="ld-hero"></div><div class="ld-hero-text"></div>
      <button type="button" class="ld-back"></button><aside class="ld-panel"></aside>
      <header class="ld-top"><label class="ld-find"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input type="search" placeholder="${L('있는지 찾아보기 — 이름, 트리거 단어', 'Is it here? — name, trigger word')}" autocomplete="off" spellcheck="false" aria-label="${L('모델 찾기', 'Find a model')}"><span class="ld-find-n" data-ld-found></span></label></header>
      <div class="ld-side"><button type="button" data-ld-act="pick">${L('고르기', 'Pick')}</button><button type="button" data-ld-act="sheet">${L('보조 모델', 'Auxiliary models')} <i data-ld-aux-n></i></button><button type="button" data-ld-act="folders">${L('폴더 관리', 'Folders')}</button></div><div class="ld-tray"></div>
      <div class="ld-scrub"><span data-ld-what></span><div class="ld-scrub-bar"><i data-ld-dot></i></div><span class="ld-scrub-n" data-ld-count></span></div>
      <nav class="ld-strip" aria-label="${L('베이스 모델', 'Base models')}"></nav><div class="ld-vacant"></div><aside class="ld-sheet" aria-label="${L('보조 모델', 'Auxiliary models')}"></aside></div>
      ${renderLibraryTitle({ name: L('라이브러리 · 모델', 'Library · Models'), title: L('무엇을 볼지 고르기', 'Choose what to show'), className: 'ld-crumb', attributes: 'data-ld-act="show"', count: '', countAttributes: 'data-ld-total' })}<div class="ld-show"></div>`;
    stage = $('.ld-stage'); ringEl = $('.ld-ring'); heroEl = $('.ld-hero'); heroText = $('.ld-hero-text'); panel = $('.ld-panel'); back = $('.ld-back'); strip = $('.ld-strip'); find = $('.ld-find input'); vacant = $('.ld-vacant'); tint = $('.ld-tint'); sheet = $('.ld-sheet'); tray = $('.ld-tray');
    bind(); fit();
    door.open = id => { if (state.items.length) openById(id); else door.want = id; };
    door.close = () => { closeRemote(true); if (state.detail) leave(); };
    load(mine).catch(() => { if (mine === token && root) { const p = $('.ld-loading'); if (p) p.textContent = L('모델을 불러오지 못했어요', 'Could not bring your models'); } });
  }
  function unmount() {
    if (!root) return; flushNote(); assetDelete.close(); assetMove.close(); recordRemoval.close(); closeModelDownload(); remote = null; busy.clear(); noteFor = null; cls = null; clearTimeout(shedTimer); shed = null; picked.clear(); auxOpen = '';
    if (state.fam) remembered = { fam: state.fam.key, base: state.base?.id || '', rot: state.detail ? state.detail.at : Math.round(ring.target) };
    ++token; off?.abort(); watch?.disconnect(); cancelAnimationFrame(running); running = 0; clearTimeout(settle); drag = null;
    door.open = null; door.close = null; ring.nodes.clear(); Object.assign(state, { items: [], byId: new Map(), fams: new Map(), fam: null, base: null, detail: null, hits: [], hit: 0, q: '' });
    root.innerHTML = ''; root.className = ''; root = null;
  }
  return { mount, unmount };
}
