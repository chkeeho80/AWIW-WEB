import { t } from './i18n.js';
import './locales/composer-video-moves.js';

// Create › Video: one line becomes three timed moves. A picture is the recommended start; words alone are the other way.
// The English sentence stays in the work's prompt; what the person reads and changes here is the Korean plan kept beside it.
const tr = (key, values) => t(`composerVideoMoves.${key}`, values);
const PLANS = 'awiw.composer.video.moves.v1', PICTURES = 'awiw.composer.video.moves.pictures.v1', WRITER = 'awiw.composer.video.moves.writer.v1';

export function createVideoMoves({ fetcher, storage, escapeHtml, toast = () => {}, getContext, applyPrompt, setWay, addPicture } = {}) {
  const esc = escapeHtml;
  let host, observer, frame = 0, status = null, prints = null, printsFor = '', working = false, token = 0, editing = -1, hasEditing = false, sentenceOpen = false;
  const read = key => { try { const value = JSON.parse(storage?.getItem(key) || '{}'); return value && typeof value === 'object' ? value : {}; } catch { return {}; } };
  const write = (key, value, cap) => { const keys = Object.keys(value); for (const old of keys.slice(0, Math.max(0, keys.length - cap))) delete value[old]; try { storage?.setItem(key, JSON.stringify(value)); } catch {} };
  const context = () => getContext() || {};
  const sceneKey = value => `${value.projectId}:${value.sceneId}`;
  const record = value => read(PLANS)[sceneKey(value)] || {};
  const keep = (value, patch) => { const all = read(PLANS), key = sceneKey(value); delete all[key]; all[key] = { ...record(value), ...patch }; write(PLANS, all, 30); };
  const pictureText = id => (id && read(PICTURES)[id]) || '';
  const notePicture = (id, text) => { if (!id || !text) return; const all = read(PICTURES); delete all[id]; all[id] = String(text).slice(0, 4000); write(PICTURES, all, 60); };
  // A fresh work has no picture and no words yet: it is shown as "from a picture" until the person says otherwise.
  const wayOf = value => value.mode === 'text' ? record(value).way || (value.prompt ? 'text' : 'picture') : 'picture';
  const planOf = value => { const saved = record(value).plan; return saved && saved.prompt === value.prompt ? saved : null; };
  const writer = () => { const saved = storage?.getItem(WRITER) || ''; if (saved === 'local') return 'local'; const paid = status?.paid || []; return paid.find(item => item.id === saved)?.id || paid[0]?.id || 'local'; };
  async function call(path, body) {
    const response = await fetcher('/api/video/moves' + path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: JSON.stringify(body) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(data?.error?.message || tr('failed')), { code: data?.error?.code });
    return data;
  }
  const say = error => toast(error.code === 'video-moves-busy' ? tr('busy') : error.code === 'no-ai' ? tr('noAi') : error.code === 'no-scene' ? tr('needPicture') : error.code === 'no-line' ? tr('needLine') : error.message || tr('failed'));
  async function loadPrints(environmentId) {
    if (!environmentId || printsFor === environmentId) return; printsFor = environmentId;
    try {
      const response = await fetcher(`/api/comfy/environments/${encodeURIComponent(environmentId)}/image/jobs`), data = await response.json();
      const found = (data.items || []).filter(job => job.status === 'complete').flatMap(job => { const file = (job.files || []).find(item => item.type === 'output' && item.kind === 'images'); return file ? [{ promptId: job.promptId || job.id, fileIndex: file.index, url: file.url, text: job.settings?.prompt || '' }] : []; }).slice(0, 24);
      // The list of past jobs also names pictures whose file has since been deleted: only pictures that still open are offered.
      const alive = await Promise.all(found.map(item => new Promise(resolve => { const probe = new Image(); probe.onload = () => resolve(item); probe.onerror = () => resolve(null); probe.src = item.url; })));
      prints = alive.filter(Boolean).slice(0, 6);
    } catch { prints = []; }
    schedule();
  }

  function startView(way) {
    return `<div class="cvm-start" role="group" aria-label="${esc(tr('startLabel'))}" data-way="${way}"><button type="button" data-cvm-way="picture" aria-pressed="${way === 'picture'}">${esc(tr('fromPicture'))}<small>${esc(tr('recommended'))}</small></button><button type="button" data-cvm-way="text" aria-pressed="${way === 'text'}">${esc(tr('fromText'))}</button></div>`;
  }
  function printsView() {
    const list = prints || [];
    return `<div class="cvm-prints"><p>${esc(tr('printsTitle'))}</p>${list.length ? `<div>${list.map((item, index) => `<button type="button" class="cvm-print" data-cvm-print="${index}" style="--i:${index}" aria-label="${esc(tr('usePicture'))}" title="${esc(tr('usePicture'))}"><img src="${esc(item.url)}" alt="" loading="lazy"></button>`).join('')}</div>` : `<span>${esc(tr('printsEmpty'))}</span>`}</div>`;
  }
  function barView(value, way, plan) {
    const paid = status?.paid || [], chosen = writer(), options = [...paid.map(item => `<option value="${esc(item.id)}"${item.id === chosen ? ' selected' : ''}>${esc(item.name)}${item.recommended && paid.length > 1 ? ' · ' + esc(tr('best')) : ''}</option>`), ...(status?.local?.ready || !paid.length ? [`<option value="local"${chosen === 'local' ? ' selected' : ''}>${esc(tr('localAi'))}</option>`] : [])];
    const needText = way === 'picture' && value.pictureId && !pictureText(value.pictureId) && !plan;
    return `<div class="cvm-bar" data-planned="${Boolean(plan)}">${plan ? `<label class="cvm-line"><span>${esc(tr('lineLabel'))}</span><input type="text" data-cvm-line maxlength="600" value="${esc(record(value).line || '')}"></label>` : ''}
      ${needText ? `<input type="text" class="cvm-has-ask" data-cvm-picture-text maxlength="600" placeholder="${esc(tr('askPicture'))}" value="${esc(record(value).pictureText || '')}">` : ''}
      <div class="cvm-bar-row"><button type="button" class="cvm-unfold" data-cvm-act="unfold"${working || value.disabled ? ' disabled' : ''}>${esc(tr(plan ? 'unfoldAgain' : 'unfold'))}</button>
      ${status ? `<label class="cvm-writer"><span>${esc(tr('writer'))}</span><select data-cvm-writer${working ? ' disabled' : ''}>${options.join('')}</select></label>` : ''}
      <span class="cvm-state" role="status">${working ? esc(tr('working')) : plan ? `${esc(tr('planned'))} · <button type="button" data-cvm-act="open">${esc(tr('show'))}</button>` : ''}</span></div></div>`;
  }
  function layerView(value, way, plan) {
    const pair = item => esc(item?.ko || item?.en || ''), times = plan.times || [];
    const move = (item, index) => {
      const range = tr('seconds', { from: times[index]?.[0], to: times[index]?.[1] });
      if (editing === index) return `<div class="cvm-move is-editing" style="--i:${index + 1}"><em>${esc(range)}</em><input type="text" data-cvm-move-input="${index}" maxlength="300" value="${esc(item.ko || '')}"></div>`;
      return `<button type="button" class="cvm-move${item.extra?.length ? ' is-flagged' : ''}" data-cvm-move="${index}" style="--i:${index + 1}"><em>${esc(range)}</em><span>${pair(item)}</span><u>${esc(tr('edit'))}</u>${item.extra?.length ? `<small>${esc(tr('extra', { things: item.extra.join(', ') }))}</small>` : ''}</button>`;
    };
    const cameras = (status?.cameras || []).map(item => `<option value="${esc(item.id)}"${item.id === plan.camera ? ' selected' : ''}>${esc(item.ko && document.documentElement.lang !== 'en' ? item.ko : item.en)}</option>`).join('');
    const has = hasEditing ? `<input type="text" data-cvm-has-input maxlength="600" placeholder="${esc(tr('hasEdit'))}" value="${esc(plan.has.map(item => item.ko || item.en).join(', '))}">` : `<span>${plan.has.map(item => `<i>${pair(item)}</i>`).join('')}</span><u>${esc(tr('edit'))}</u>`;
    return `<section class="cvm-layer" data-way="${way}" aria-label="${esc(tr('moves'))}">
      <div class="cvm-left"><div class="cvm-picture">${way === 'picture' && value.pictureUrl ? `<img src="${esc(value.pictureUrl)}" alt="">` : `<div class="cvm-unknown"><b>${esc(tr('textStage'))}</b><span>${esc(tr('textStageHelp'))}</span></div>`}</div>
        <div class="cvm-lines"><${hasEditing ? 'div' : 'button type="button" data-cvm-act="has"'} class="cvm-fact" data-k="has"><b>${esc(tr(way === 'picture' ? 'inPicture' : 'inScene'))}</b>${has}</${hasEditing ? 'div' : 'button'}>
          <label class="cvm-fact" data-k="cam"><b>${esc(tr('camera'))}</b><select data-cvm-camera>${cameras}</select></label>
          <div class="cvm-fact" data-k="sound"><b>${esc(tr('sound'))}</b><span>${[...plan.sounds.map(pair), esc(tr('noSpeech'))].join(' · ')}</span></div>
          <p class="cvm-promise">${esc(tr('promise'))}</p></div></div>
      <div class="cvm-right"><h3><span><b>${esc(tr('moves'))}</b> · ${esc(tr('beats', { seconds: plan.times?.[2]?.[1] ?? '' }))}</span><span>${esc(tr('editHint'))}</span></h3>
        <div class="cvm-track"><i class="cvm-head" style="--cvm-run:${Number(plan.seconds) || 5}s"></i>
          <div class="cvm-move is-edge" style="--i:0"><em>${esc(tr('first'))}</em><span>${pair(plan.first)}</span></div>
          ${plan.moves.map(move).join('')}
          <div class="cvm-move is-edge" style="--i:4"><em>${esc(tr('last'))}</em><span>${pair(plan.after)}</span></div></div>
        <div class="cvm-foot"><span>${esc(tr('wroteBy', { name: plan.brain?.kind === 'local' ? tr('localAi') : plan.brain?.name || '' }))}</span><button type="button" data-cvm-act="sentence">${esc(tr('sentence'))}</button><button type="button" data-cvm-act="by-hand">${esc(tr('byHand'))}</button><button type="button" data-cvm-act="close">${esc(tr('close'))}</button></div>
        ${sentenceOpen ? `<p class="cvm-sentence">${esc(plan.prompt)}</p>` : ''}</div></section>`;
  }

  function paint() {
    frame = 0; if (!host) return;
    const stage = host.querySelector('.cv-main-stage'), direction = host.querySelector('.cv-dock-direction'), value = context();
    const usable = Boolean(stage && direction && value.projectId && !value.hidden);
    let root = host.querySelector('[data-cvm-root]'), bar = host.querySelector('[data-cvm-bar]');
    if (!usable) { root?.remove(); bar?.remove(); delete host.dataset.cvmPlanned; delete host.dataset.cvmOpen; return; }
    if (!status) void call('/status').then(data => { status = data; schedule(); }).catch(() => { status = { paid: [], local: { ready: false }, cameras: [] }; });
    const way = wayOf(value), plan = planOf(value), saved = record(value);
    const open = Boolean(plan && saved.open && saved.stageKey === value.stageKey && !value.making), showPrints = way === 'picture' && !value.pictureId && !value.hasResult && !plan && !working;
    if (showPrints) void loadPrints(value.environmentId);
    if (!root || root.parentElement !== stage) { root?.remove(); root = document.createElement('div'); root.dataset.cvmRoot = ''; stage.append(root); }
    if (!bar || bar.parentElement !== direction) { bar?.remove(); bar = document.createElement('div'); bar.dataset.cvmBar = ''; direction.append(bar); }
    const active = document.activeElement, keepFocus = active && (root.contains(active) || bar.contains(active)) && active.matches('input,select');
    const wrap = host.querySelector('.cv-prompt-dock-wrap'), room = wrap ? Math.round(stage.getBoundingClientRect().bottom - wrap.getBoundingClientRect().top) + 16 : 0;
    if (room > 0) root.style.setProperty('--cvm-dock', room + 'px');
    const rootHtml = startView(way) + (showPrints && prints?.length ? printsView() : '') + (open ? layerView(value, way, plan) : '');
    const barHtml = barView(value, way, plan);
    // An input being typed in is never rebuilt under the cursor.
    if (!keepFocus) { if (root.dataset.html !== rootHtml) { root.innerHTML = rootHtml; root.dataset.html = rootHtml; } if (bar.dataset.html !== barHtml) { bar.innerHTML = barHtml; bar.dataset.html = barHtml; } }
    host.dataset.cvmPlanned = String(Boolean(plan)); host.dataset.cvmOpen = String(open); host.dataset.cvmWay = way;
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
    const picture = hasText || pictureText(value.pictureId) || typed;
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
    const target = event.target.closest('[data-cvm-way],[data-cvm-print],[data-cvm-act],[data-cvm-move]'); if (!target || working) return;
    const value = context();
    if (target.dataset.cvmWay) { keep(value, { way: target.dataset.cvmWay }); if (target.dataset.cvmWay === 'text' && value.mode !== 'text') void setWay('text').then(repaint); return repaint(); }
    if (target.dataset.cvmPrint) { const item = prints?.[Number(target.dataset.cvmPrint)]; if (item) void addPicture({ promptId: item.promptId, fileIndex: item.fileIndex }).then(id => { if (id) notePicture(id, item.text); repaint(); }); return; }
    if (target.dataset.cvmMove) { editing = Number(target.dataset.cvmMove); return repaint(); }
    const act = target.dataset.cvmAct;
    if (act === 'unfold') void unfold();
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
    if (input.matches?.('[data-cvm-writer]')) { try { storage?.setItem(WRITER, input.value); } catch {} repaint(); }
    else if (input.matches?.('[data-cvm-camera]')) { const value = context(), plan = planOf(value); if (plan) void recompose(value, { ...plan, camera: input.value }).then(repaint, say); }
    else if (input.matches?.('[data-cvm-picture-text]')) keep(context(), { pictureText: input.value.trim() });
  }
  function onBlur(event) {
    if (event.target.matches?.('[data-cvm-move-input]') && editing >= 0) { editing = -1; schedule(); }
    else if (event.target.matches?.('[data-cvm-has-input]') && hasEditing) { hasEditing = false; schedule(); }
  }
  function mount(element) {
    unmount(); host = element; if (!host) return;
    host.addEventListener('click', onClick); host.addEventListener('keydown', onKey); host.addEventListener('change', onChange); host.addEventListener('focusout', onBlur);
    observer = new MutationObserver(schedule); observer.observe(host, { childList: true, subtree: true });
    schedule();
  }
  function unmount() {
    if (!host) return; token++; working = false; editing = -1; hasEditing = false;
    observer?.disconnect(); observer = undefined; if (frame) cancelAnimationFrame(frame); frame = 0;
    host.removeEventListener('click', onClick); host.removeEventListener('keydown', onKey); host.removeEventListener('change', onChange); host.removeEventListener('focusout', onBlur);
    host.querySelector('[data-cvm-root]')?.remove(); host.querySelector('[data-cvm-bar]')?.remove(); host = undefined; printsFor = '';
  }
  return { mount, unmount, sync: schedule, notePicture, busy: () => working };
}
