import { t } from '../shared/i18n.js';
import './locales/composer-video-moves.js';
import { pageZoom } from './ui-geometry.js';
import { appRequest } from '../shared/app-request.js';

// Create › Video: one line becomes three timed moves. A picture is the recommended start; words alone are the other way.
// The English sentence stays in the work's prompt; what the person reads and changes here is the Korean plan kept beside it.
const tr = (key, values) => t(`composerVideoMoves.${key}`, values);
const PICTURES = 'awiw.composer.video.moves.pictures.v1', WRITER = 'awiw.composer.video.moves.writer.v1';

export function createVideoMoves({ fetcher, storage, escapeHtml, toast = () => {}, getContext, setMoves, applyPrompt, setWay, addPicture, openLibrary, openFile, pollMs = 1500 } = {}) {
  const esc = escapeHtml;
  let host, observer, frame = 0, status = null, library = {}, stripOpen = false, tab = 'recent', writerOpen = false, working = false, token = 0, editing = -1, hasEditing = false, sentenceOpen = false;
  const read = key => { try { const value = JSON.parse(storage?.getItem(key) || '{}'); return value && typeof value === 'object' ? value : {}; } catch { return {}; } };
  const write = (key, value, cap) => { const keys = Object.keys(value); for (const old of keys.slice(0, Math.max(0, keys.length - cap))) delete value[old]; try { storage?.setItem(key, JSON.stringify(value)); } catch {} };
  const context = () => getContext() || {};
  const sceneKey = value => `${value.projectId}:${value.sceneId}`;
  // The plan, its line and what the picture shows are kept on the scene itself (saved with the work); whether the
  // plan layer is open is only this screen's view.
  const SAVED = ['plan', 'line', 'way', 'pictureText', 'given'], views = new Map();
  const record = value => ({ ...(value.moves || {}), ...views.get(sceneKey(value)) });
  const keep = (value, patch) => {
    const now = context(), current = sceneKey(now) === sceneKey(value) ? now : value, key = sceneKey(value);
    const view = { ...views.get(key) }, moves = { ...(current.moves || {}) };
    for (const [name, item] of Object.entries(patch)) {
      if (!SAVED.includes(name)) view[name] = item;
      else if (item === null || item === undefined || item === '') delete moves[name];
      else moves[name] = item;
    }
    views.set(key, view);
    if (SAVED.some(name => Object.hasOwn(patch, name))) setMoves?.(value, Object.keys(moves).length ? moves : null);
  };
  const pictureText = id => (id && read(PICTURES)[id]) || '';
  const notePicture = (id, text) => { if (!id || !text) return; const all = read(PICTURES); delete all[id]; all[id] = String(text).slice(0, 4000); write(PICTURES, all, 60); };
  // The way follows the work's own input: words alone, or a picture the model takes as reference.
  const wayOf = value => value.mode === 'text' ? 'text' : 'picture';
  const planOf = value => { const saved = record(value).plan; return saved && saved.prompt === value.prompt ? saved : null; };
  const writer = () => { const saved = storage?.getItem(WRITER) || ''; if (saved === 'local') return 'local'; const paid = status?.paid || []; return paid.find(item => item.id === saved)?.id || paid[0]?.id || 'local'; };
  async function call(path, body) {
    return appRequest('/api/video/moves' + path, { body, fetcher, fallback: tr('failed') });
  }
  // A picture with no words kept beside it (a file from outside, or a Library picture made elsewhere) is read by the
  // same picture reader Create › Image's remix uses. What it saw fills the line under the picture, which stays editable.
  const reading = new Set(), unreadable = new Set();
  async function readPicture(value) {
    const id = value.pictureId, environmentId = value.environmentId;
    if (!id || !environmentId || pictureText(id) || record(value).pictureText || reading.has(id) || unreadable.has(id)) return;
    reading.add(id); schedule();
    const ask = (url, body) => appRequest(url, { body, fetcher, fallback: tr('failed') });
    try {
      const state = await ask('/api/image/remix/status?environmentId=' + encodeURIComponent(environmentId)), modelId = state.analysisModelId;
      const model = (state.models || []).find(item => item.id === modelId);
      if (!model || model.available === false || model.canAnalyze === false || state.analysisReady === false) throw new Error('no reader');
      let run = await ask('/api/image/remix/analyze', { environmentId, sourceId: id, modelId, locale: 'en' }); run = run.run || run;
      while (['queued', 'running', 'canceling'].includes(run.status)) { await new Promise(done => setTimeout(done, pollMs)); if (!host) return; const data = await ask('/api/image/remix/runs/' + encodeURIComponent(run.id)); run = data.run || data; }
      const said = String(run.analysis?.prompt || '').trim();
      if (run.status !== 'complete' || !said) throw new Error('not read');
      notePicture(id, said);
    } catch { unreadable.add(id); }
    finally { reading.delete(id); repaint(); }
  }
  const say = error => toast(error.code === 'video-moves-busy' ? tr('busy') : error.code === 'no-ai' ? tr('noAi') : error.code === 'no-scene' ? tr('needPicture') : error.code === 'no-line' ? tr('needLine') : error.message || tr('failed'));
  // The library's own pictures, newest first; favourites are the same list narrowed.
  async function loadLibrary(kind) {
    if (library[kind]) return; library[kind] = [];
    try {
      const response = await fetcher('/api/gallery/images?limit=40&mediaType=image' + (kind === 'favorite' ? '&favorite=true' : '')), data = await response.json();
      library[kind] = (data.items || []).filter(item => item.thumbnailUrl && item.availability !== 'missing').map(item => ({ id: item.id, url: item.thumbnailUrl, ratio: item.width > 0 && item.height > 0 ? Math.min(2.4, Math.max(.5, item.width / item.height)) : 1 }));
    } catch { library[kind] = []; }
    schedule();
  }
  // What the picture shows comes from the words it was made with, when the library kept them.
  async function pickAsset(item) {
    const id = await addPicture({ assetId: item.id }); if (!id) return repaint();
    stripOpen = false;
    try { const response = await fetcher('/api/gallery/images/' + encodeURIComponent(item.id)), data = await response.json(); notePicture(id, data?.metadata?.positive || ''); } catch {}
    repaint();
  }

  function startView(way) {
    return `<div class="cvm-start" role="group" aria-label="${esc(tr('startLabel'))}" data-way="${way}"><button type="button" data-cvm-way="picture" aria-pressed="${way === 'picture'}">${esc(tr('fromPicture'))}<small>${esc(tr('recommended'))}</small></button><button type="button" data-cvm-way="text" aria-pressed="${way === 'text'}">${esc(tr('fromText'))}</button></div>`;
  }
  // Folded by default: three prints and one line. Opened, the library runs as one strip under the stage.
  function pickView() {
    const recent = library.recent || [], list = library[tab] || [];
    if (!stripOpen) return `<div class="cvm-pile"><button type="button" data-cvm-act="strip"><span class="cvm-cards">${recent.slice(0, 3).map(item => `<img src="${esc(item.url)}" alt="">`).join('')}</span><b>${esc(tr('chooseLibrary'))}</b></button><button type="button" data-cvm-act="file">${esc(tr('orFile'))}</button></div>`;
    return `<div class="cvm-strip"><nav><button type="button" data-cvm-tab="recent" aria-pressed="${tab === 'recent'}">${esc(tr('recent'))}</button><button type="button" data-cvm-tab="favorite" aria-pressed="${tab === 'favorite'}">${esc(tr('favorites'))}</button><i></i><button type="button" data-cvm-act="library">${esc(tr('allLibrary'))}</button><button type="button" data-cvm-act="file">${esc(tr('fromFile'))}</button><button type="button" data-cvm-act="strip">${esc(tr('fold'))}</button></nav>
      ${list.length ? `<div class="cvm-row" data-cvm-row>${list.map((item, index) => `<button type="button" class="cvm-shot" data-cvm-asset="${index}" style="--i:${Math.min(index, 14)};aspect-ratio:${item.ratio}" aria-label="${esc(tr('usePicture'))}" title="${esc(tr('usePicture'))}"><img src="${esc(item.url)}" alt="" loading="lazy"></button>`).join('')}</div>` : `<p>${esc(tr(tab === 'favorite' ? 'noFavorites' : 'printsEmpty'))}</p>`}</div>`;
  }
  function barView(value, way, plan) {
    const paid = status?.paid || [], chosen = writer(), names = [...paid.map(item => ({ id: item.id, name: item.name, best: item.recommended && paid.length > 1 })), ...(status?.local?.ready || !paid.length ? [{ id: 'local', name: tr('localAi') }] : [])];
    const pictureLine = way === 'picture' && value.pictureId && !plan, busyReading = reading.has(value.pictureId);
    return `<div class="cvm-bar" data-planned="${Boolean(plan)}">${plan ? `<input type="text" class="cvm-line" data-cvm-line maxlength="600" aria-label="${esc(tr('lineLabel'))}" value="${esc(record(value).line || '')}">` : ''}
      ${pictureLine ? `<input type="text" class="cvm-has-ask" data-cvm-picture-text maxlength="4000" aria-label="${esc(tr('pictureLabel'))}" placeholder="${esc(tr(busyReading ? 'readingPicture' : 'askPicture'))}" value="${esc(record(value).pictureText || pictureText(value.pictureId))}"${busyReading ? ' disabled' : ''}>` : ''}
      <div class="cvm-words"><button type="button" class="cvm-unfold" data-cvm-act="unfold"${working || value.disabled ? ' disabled' : ''}>${esc(tr(working ? 'working' : plan ? 'unfoldAgain' : 'unfold'))}</button>
      ${status ? `<span class="cvm-who" data-open="${writerOpen}"><button type="button" data-cvm-act="writer" aria-expanded="${writerOpen}"${working ? ' disabled' : ''}>${esc(tr('writerIs'))} <b>${esc(names.find(item => item.id === chosen)?.name || '')}</b></button><span class="cvm-menu" role="menu">${names.map(item => `<button type="button" role="menuitemradio" aria-checked="${item.id === chosen}" data-cvm-writer-pick="${esc(item.id)}">${esc(item.name)}${item.best ? `<small>${esc(tr('best'))}</small>` : ''}</button>`).join('')}</span></span>` : ''}
      ${plan && !working ? `<span class="cvm-state" role="status">${esc(tr('planned'))} · <button type="button" data-cvm-act="open">${esc(tr('show'))}</button></span>` : ''}</div></div>`;
  }
  // The laid-out shot: the viewfinder with the picture beside the moves as plain type on one time line. No panel.
  function layerView(value, way, plan) {
    const pair = item => esc(item?.ko || item?.en || ''), times = plan.times || [];
    const move = (item, index) => {
      const range = tr('seconds', { from: times[index]?.[0], to: times[index]?.[1] });
      if (editing === index) return `<div class="cvm-beat is-editing" style="--i:${index + 1}"><em>${esc(range)}</em><input type="text" data-cvm-move-input="${index}" maxlength="300" value="${esc(item.ko || '')}"></div>`;
      return `<button type="button" class="cvm-beat${item.extra?.length ? ' is-flagged' : ''}" data-cvm-move="${index}" style="--i:${index + 1}" title="${esc(tr('editHint'))}"><em>${esc(range)}</em><span>${pair(item)}</span>${item.extra?.length ? `<small>${esc(tr('extra', { things: item.extra.join(', ') }))}</small>` : ''}</button>`;
    };
    const cameras = (status?.cameras || []).map(item => `<option value="${esc(item.id)}"${item.id === plan.camera ? ' selected' : ''}>${esc(item.ko && document.documentElement.lang !== 'en' ? item.ko : item.en)}</option>`).join('');
    const has = hasEditing ? `<input type="text" data-cvm-has-input maxlength="600" placeholder="${esc(tr('hasEdit'))}" value="${esc(plan.has.map(item => item.ko || item.en).join(', '))}">` : `<button type="button" data-cvm-act="has" title="${esc(tr('edit'))}">${plan.has.map(pair).join(' · ')}</button>`;
    return `<section class="cvm-scene" data-way="${way}" aria-label="${esc(tr('moves'))}">
      <div class="cvm-side"><div class="cvm-finder">${way === 'picture' && value.pictureUrl ? `<img src="${esc(value.pictureUrl)}" alt="">` : '<b></b><b></b><b></b>'}<i></i><i></i><i></i><i></i></div>
        <dl class="cvm-facts"><dt>${esc(tr(way === 'picture' ? 'inPicture' : 'inScene'))}</dt><dd>${has}</dd>
          <dt>${esc(tr('camera'))}</dt><dd><select data-cvm-camera aria-label="${esc(tr('camera'))}">${cameras}</select></dd>
          <dt>${esc(tr('sound'))}</dt><dd>${[...plan.sounds.map(pair), esc(tr('noSpeech'))].join(' · ')}</dd></dl></div>
      <div class="cvm-script"><div class="cvm-track">
          <div class="cvm-beat is-edge" style="--i:0"><em>${esc(tr('first'))}</em><span>${pair(plan.first)}</span></div>
          ${plan.moves.map(move).join('')}
          <div class="cvm-beat is-edge" style="--i:4"><em>${esc(tr('last'))}</em><span>${pair(plan.after)}</span></div></div>
        <div class="cvm-foot"><span>${esc(tr('wroteBy', { name: plan.brain?.kind === 'local' ? tr('localAi') : plan.brain?.name || '' }))}</span><button type="button" data-cvm-act="sentence">${esc(tr('sentence'))}</button><button type="button" data-cvm-act="by-hand">${esc(tr('byHand'))}</button><button type="button" data-cvm-act="close">${esc(tr('close'))}</button></div>
        ${sentenceOpen ? `<p class="cvm-sentence">${esc(plan.prompt)}</p>` : ''}</div></section>`;
  }

  function paint() {
    frame = 0; if (!host) return;
    const stage = host.querySelector('.cv-main-stage'), direction = host.querySelector('.cv-dock-direction'), value = context();
    const usable = Boolean(stage && direction && value.projectId && !value.hidden);
    let root = host.querySelector('[data-cvm-root]'), bar = host.querySelector('[data-cvm-bar]');
    if (!usable) { root?.remove(); bar?.remove(); delete host.dataset.cvmPlanned; delete host.dataset.cvmOpen; delete host.dataset.cvmStrip; return; }
    if (!status) void call('/status').then(data => { status = data; schedule(); }).catch(() => { status = { paid: [], local: { ready: false }, cameras: [] }; });
    const way = wayOf(value), plan = planOf(value), saved = record(value);
    const open = Boolean(plan && saved.open && saved.stageKey === value.stageKey && !value.making), showPick = way === 'picture' && !value.pictureId && !value.hasResult && !plan && !working;
    if (showPick) { void loadLibrary('recent'); if (stripOpen) void loadLibrary(tab); }
    if (way === 'picture' && !plan) void readPicture(value);
    // The chosen picture fills the empty viewfinder, so the stage shows what the video will start from.
    const finder = host.querySelector('.cv-film-frame'), inFrame = finder?.querySelector('[data-cvm-frame-picture]'), wanted = way === 'picture' && !value.hasResult ? value.pictureUrl : '';
    if (finder && wanted) { if (!inFrame) { const image = document.createElement('img'); image.dataset.cvmFramePicture = ''; image.alt = ''; image.src = wanted; finder.prepend(image); } else if (inFrame.getAttribute('src') !== wanted) inFrame.src = wanted; } else inFrame?.remove();
    if (!root || root.parentElement !== stage) { root?.remove(); root = document.createElement('div'); root.dataset.cvmRoot = ''; stage.append(root); }
    if (!bar || bar.parentElement !== direction) { bar?.remove(); bar = document.createElement('div'); bar.dataset.cvmBar = ''; direction.append(bar); }
    const active = document.activeElement, keepFocus = active && (root.contains(active) || bar.contains(active)) && active.matches('input,select');
    const wrap = host.querySelector('.cv-prompt-dock-wrap'), room = wrap ? Math.round((stage.getBoundingClientRect().bottom - wrap.getBoundingClientRect().top) / pageZoom()) + 16 : 0;
    if (room > 0) { root.style.setProperty('--cvm-dock', room + 'px'); host.style.setProperty('--cvm-dock', room + 'px'); }
    // The composer shows the chosen picture as a small print where the add button was, and asks for one line.
    if (wrap) { const print = way === 'picture' && value.pictureUrl ? String(value.pictureUrl).replace(/[\s"'()\\]/g, encodeURIComponent) : ''; wrap.dataset.cvmDock = 'true'; wrap.dataset.cvmPrint = String(Boolean(print)); if (print) wrap.style.setProperty('--cvm-print', 'url("' + print + '")'); else wrap.style.removeProperty('--cvm-print');
      const summary = wrap.querySelector('.cv-dock-materials > summary'), count = parseInt(summary?.querySelector('.cv-reference-count')?.textContent || '', 10) || 0, label = summary?.querySelector('.cv-materials-trigger > span')?.textContent || '';
      if (summary) { if (summary.title !== label) summary.title = label; const more = count > 1 ? String(count) : ''; if ((summary.dataset.cvmCount || '') !== more) summary.dataset.cvmCount = more; }
      const field = wrap.querySelector('textarea[data-cv-field="prompt"]'), ask = tr('linePlaceholder'); if (field && field.placeholder !== ask) field.placeholder = ask; }
    const rootHtml = (open ? layerView(value, way, plan) : '') + startView(way) + (showPick && !open ? pickView() : '');
    const barHtml = barView(value, way, plan);
    // An input being typed in is never rebuilt under the cursor.
    if (!keepFocus) { if (root.dataset.html !== rootHtml) { root.innerHTML = rootHtml; root.dataset.html = rootHtml; } if (bar.dataset.html !== barHtml) { bar.innerHTML = barHtml; bar.dataset.html = barHtml; } }
    host.dataset.cvmPlanned = String(Boolean(plan)); host.dataset.cvmOpen = String(open); host.dataset.cvmWay = way; host.dataset.cvmStrip = String(Boolean(showPick && !open && stripOpen));
    if (editing >= 0) root.querySelector('[data-cvm-move-input]')?.focus({ preventScroll: true });
    if (hasEditing) root.querySelector('[data-cvm-has-input]')?.focus({ preventScroll: true });
  }
  function schedule() { if (host && !frame) frame = requestAnimationFrame(paint); }
  const repaint = () => { const root = host?.querySelector('[data-cvm-root]'), bar = host?.querySelector('[data-cvm-bar]'); if (root) delete root.dataset.html; if (bar) delete bar.dataset.html; document.activeElement?.closest?.('[data-cvm-root],[data-cvm-bar]') && document.activeElement.blur(); schedule(); };

  function accept(value, plan, line) {
    if (!applyPrompt(plan.prompt)) return false;
    keep(value, { plan, line, way: plan.way, open: true, stageKey: value.stageKey }); return true;
  }
  async function unfold({ hasText = '' } = {}) {
    const value = context(), way = wayOf(value), saved = record(value), current = planOf(value);
    const line = (host.querySelector('[data-cvm-line]')?.value ?? (current ? saved.line : value.prompt) ?? '').trim();
    if (!line) return toast(tr('needLine'));
    if (way === 'picture' && !value.pictureId) return toast(tr('needImage'));
    const typed = host.querySelector('[data-cvm-picture-text]')?.value.trim() || saved.pictureText || '';
    const picture = hasText || typed || pictureText(value.pictureId);
    if (way === 'picture' && !picture) return toast(tr('needPicture'));
    if (typed) keep(value, { pictureText: typed });
    const own = ++token; working = true; editing = -1; hasEditing = false; repaint();
    try {
      const plan = await call('', { way, line, seconds: value.seconds, brain: writer(), camera: current?.camera || 'fixed', ...(way === 'picture' ? { picture } : { given: hasText || saved.given || '' }) });
      if (own !== token || !host) return;
      const now = context(); if (sceneKey(now) !== sceneKey(value)) return;
      if (hasText && way === 'text') keep(now, { given: hasText });
      accept(now, plan, line);
    } catch (error) { if (own === token) say(error); }
    finally { if (own === token) { working = false; repaint(); } }
  }
  async function recompose(value, plan) {
    const data = await call('/compose', { camera: plan.camera, seconds: plan.seconds, scene: plan.scene, first: plan.first, moves: plan.moves, after: plan.after, sounds: plan.sounds });
    const next = { ...plan, prompt: data.prompt, times: data.times };
    if (applyPrompt(next.prompt)) keep(context(), { plan: next });
  }
  async function saveMove(index, ko) {
    const value = context(), plan = planOf(value); editing = -1;
    if (!plan || !ko.trim() || ko.trim() === plan.moves[index].ko) return repaint();
    const own = ++token; working = true; repaint();
    try {
      const line = await call('/line', { ko: ko.trim(), has: plan.has, brain: writer(), first: plan.first, moves: plan.moves.map(move => ({ en: move.en })), index }); if (own !== token) return;
      await recompose(value, { ...plan, ...(line.after ? { after: line.after } : {}), moves: plan.moves.map((move, at) => at === index ? { en: line.en, ko: line.ko, extra: line.extra } : move) });
    } catch (error) { if (own === token) say(error); }
    finally { if (own === token) { working = false; repaint(); } }
  }
  function onClick(event) {
    if (writerOpen && !event.target.closest('.cvm-who')) { writerOpen = false; repaint(); }
    const target = event.target.closest('[data-cvm-way],[data-cvm-asset],[data-cvm-tab],[data-cvm-writer-pick],[data-cvm-act],[data-cvm-move]'); if (!target || target === host || working) return; // the host carries data-cvm-way as a style marker, not a button
    const value = context();
    if (target.dataset.cvmTab) { tab = target.dataset.cvmTab; return repaint(); }
    if (target.dataset.cvmWriterPick) { try { storage?.setItem(WRITER, target.dataset.cvmWriterPick); } catch {} writerOpen = false; return repaint(); }
    // A plan belongs to the way it was made for: changing the way lets it go and moves to the model that way needs.
    if (target.dataset.cvmWay) { const next = target.dataset.cvmWay; if (next === wayOf(value)) return; if (planOf(value) && record(value).line) applyPrompt(record(value).line); keep(value, { plan: null, open: false }); void setWay(next).then(repaint); return repaint(); }
    if (target.dataset.cvmAsset) { const item = library[tab]?.[Number(target.dataset.cvmAsset)]; if (item) void pickAsset(item); return; }
    if (target.dataset.cvmMove) { editing = Number(target.dataset.cvmMove); return repaint(); }
    const act = target.dataset.cvmAct;
    if (act === 'unfold') void unfold();
    else if (act === 'strip') { stripOpen = !stripOpen; repaint(); }
    else if (act === 'writer') { writerOpen = !writerOpen; repaint(); }
    else if (act === 'library') void openLibrary?.();
    else if (act === 'file') void openFile?.();
    else if (act === 'open') { keep(value, { open: true, stageKey: value.stageKey }); repaint(); }
    else if (act === 'close') { keep(value, { open: false }); repaint(); }
    else if (act === 'sentence') { sentenceOpen = !sentenceOpen; repaint(); }
    else if (act === 'has') { hasEditing = true; repaint(); }
    else if (act === 'by-hand') { keep(value, { plan: null, open: false }); repaint(); host.querySelector('[data-cv-field=prompt]')?.focus(); }
  }
  function onKey(event) {
    const input = event.target;
    if (input.matches?.('[data-cvm-move-input]')) { if (event.key === 'Enter') { event.preventDefault(); void saveMove(Number(input.dataset.cvmMoveInput), input.value); } else if (event.key === 'Escape') { event.stopPropagation(); editing = -1; repaint(); } }
    else if (input.matches?.('[data-cvm-has-input]')) { if (event.key === 'Enter') { event.preventDefault(); const text = input.value.trim(); hasEditing = false; if (text) void unfold({ hasText: text }); else repaint(); } else if (event.key === 'Escape') { event.stopPropagation(); hasEditing = false; repaint(); } }
    else if (input.matches?.('[data-cvm-line],[data-cvm-picture-text]') && event.key === 'Enter') { event.preventDefault(); void unfold(); }
  }
  function onChange(event) {
    const input = event.target;
    if (input.matches?.('[data-cvm-camera]')) { const value = context(), plan = planOf(value); if (plan) void recompose(value, { ...plan, camera: input.value }).then(repaint, say); }
    else if (input.matches?.('[data-cvm-picture-text]')) keep(context(), { pictureText: input.value.trim() });
  }
  function onBlur(event) {
    if (event.target.matches?.('[data-cvm-move-input]') && editing >= 0) { editing = -1; schedule(); }
    else if (event.target.matches?.('[data-cvm-has-input]') && hasEditing) { hasEditing = false; schedule(); }
  }
  // The strip is one row: the wheel moves it sideways.
  function onWheel(event) { const row = event.target.closest?.('[data-cvm-row]'); if (!row || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return; row.scrollLeft += event.deltaY; event.preventDefault(); }
  function mount(element) {
    unmount(); host = element; if (!host) return;
    host.addEventListener('click', onClick); host.addEventListener('keydown', onKey); host.addEventListener('change', onChange); host.addEventListener('focusout', onBlur); host.addEventListener('wheel', onWheel, { passive: false });
    observer = new MutationObserver(schedule); observer.observe(host, { childList: true, subtree: true });
    schedule();
  }
  function unmount() {
    if (!host) return; token++; working = false; editing = -1; hasEditing = false;
    observer?.disconnect(); observer = undefined; if (frame) cancelAnimationFrame(frame); frame = 0;
    host.removeEventListener('click', onClick); host.removeEventListener('keydown', onKey); host.removeEventListener('change', onChange); host.removeEventListener('focusout', onBlur); host.removeEventListener('wheel', onWheel); host.querySelector('[data-cvm-frame-picture]')?.remove();
    host.querySelector('[data-cvm-root]')?.remove(); host.querySelector('[data-cvm-bar]')?.remove(); host = undefined; library = {}; stripOpen = false; writerOpen = false;
  }
  return { mount, unmount, sync: schedule, notePicture, busy: () => working };
}
