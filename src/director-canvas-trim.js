// The joining card's edit panel: the videos wired into it, each cut by hand to the frame, in the order they are joined.
// Opened from the joining card ("Edit"), it stands at the bottom of the canvas. Below lie the videos in their order, each as long
// as the film uses of it (dragged to another place, the wires change order); above, the picked video at its whole length with its
// start (green) and its end (orange): dragged, nudged a frame at a time (‹ › or , .), or brought to a frame by a click on the
// strip. The screen shows the very frame the moved end stands on; ▶ plays the videos one after another as edited, not joined.
// What is chosen is the card's own "skip" (frames left out at its start) and "keep" (seconds used after them, to the frame),
// the same the AI sets, so what either did is seen and changed here. "Join again" makes the joined video anew.
import { joinStale } from './director-canvas-joined.js';

const MIN_SECONDS = 0.5;
const THUMBS = 14;

export function createTrimPanel(ctx) {
  const { tr, esc } = ctx;
  const s = { id: null, pick: null, live: 'in', facts: {}, reading: false, play: null, drag: null, lift: null };
  const thumbs = new Map();   // a video's url → its small pictures, evenly over its length
  let holder = null, thumbing = false;

  const join = () => s.id ? ctx.byId(s.id) : null;
  const live = node => node && !ctx.result(node)?.earlier;
  function clips(card = join()) { const board = ctx.board(); if (!board || !card) return [];
    return board.wires.filter(wire => wire.to === card.id).map(wire => ctx.byId(wire.from)).filter(node => node?.kind === 'video' && node.ambience !== true && live(node) && ctx.media(node)?.kind === 'video'); }
  // A clip's frames and rate: read from the file (the server), else from what the engine made, else 24 a second.
  function factsOf(node) { const read = s.facts[node.id]; if (read) return read;
    const value = ctx.result(node), seconds = Number(value?.seconds) || 5, frames = Number(value?.engine?.frames), fps = frames && seconds ? Math.round(frames / seconds) : 24;
    return { fps: fps >= 8 && fps <= 120 ? fps : 24, frames: frames > 0 ? frames : Math.round(seconds * 24), guessed: true }; }
  // Where the film's use of a clip begins and ends, in frames (the end not included).
  function span(node) { const { fps, frames } = factsOf(node), lead = Number(ctx.result(node)?.lead) || 0;
    const first = Math.max(0, Math.min(frames - 1, Number.isInteger(node.skip) ? node.skip : Math.round(lead)));
    const keep = Number(node.keep), end = keep > 0 ? Math.min(frames, first + Math.max(1, Math.round(keep * fps))) : frames;
    return { fps, frames, first, end, count: end - first }; }
  const sig = () => JSON.stringify(clips().map(node => { const row = span(node); return [node.id, row.first, row.count]; }));
  // (Whether the film would come out other than the one joined: the videos wired in now held against what it was joined from.)
  const stale = (card, list) => joinStale(ctx.result(card), list.map(node => ({ id: node.id, key: ctx.media(node)?.key, skip: node.skip, keep: node.keep })));
  const secText = (frames, fps) => (frames / fps).toFixed(2);

  function open(id) { stop(); s.id = id; const list = clips(); s.pick = list.some(node => node.id === s.pick) ? s.pick : list[0]?.id || null; s.live = 'in';
    render(); ctx.paint(); void read(); }
  function close() { if (!s.id) return; stop(); s.id = null; render(); ctx.paint(); }
  async function read() { const ids = clips().map(node => node.id).filter(id => !s.facts[id]); if (!ids.length) return;
    s.reading = true; render();
    try { const data = await ctx.request(ctx.base() + '/clips', { ids }); Object.assign(s.facts, data?.items || {}); } catch (error) { ctx.report?.(error); }
    s.reading = false; if (s.id) { render(); void makeThumbs(); } }

  // --- small pictures of each video, made in the page from the video itself --------------------------------
  async function makeThumbs() { if (thumbing) return; thumbing = true;
    try { for (const node of clips()) { const url = ctx.media(node)?.url; if (!url || thumbs.has(url)) continue; thumbs.set(url, []); await thumbsOf(url, node); if (!s.id) break; } }
    finally { thumbing = false; } }
  function thumbsOf(url, node) { return new Promise(resolve => {
    const doc = holder?.ownerDocument || document, video = doc.createElement('video'), canvas = doc.createElement('canvas'), list = thumbs.get(url);
    video.muted = true; video.preload = 'auto'; video.playsInline = true; video.src = url; let at = 0, done = false;
    const finish = () => { if (done) return; done = true; video.removeAttribute('src'); video.load(); resolve(); };
    const next = () => { if (at >= THUMBS) return finish(); const { frames, fps } = factsOf(node); video.currentTime = Math.min(video.duration - 0.01, ((frames - 1) * (at + 0.5) / THUMBS + 0.5) / fps); };
    video.addEventListener('loadeddata', () => { const ratio = video.videoWidth / Math.max(1, video.videoHeight) || 16 / 9; canvas.height = 108; canvas.width = Math.round(108 * ratio); next(); }, { once: true });
    video.addEventListener('seeked', () => { try { canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height); list[at] = canvas.toDataURL('image/jpeg', 0.72); } catch { /* a picture left out */ }
      at += 1; if (s.id) paintThumbs(url); next(); });
    video.addEventListener('error', finish, { once: true }); setTimeout(finish, 20000); }); }
  function paintThumbs(url) { if (!holder) return;
    for (const box of holder.querySelectorAll('[data-trim-thumbs]')) { if (box.dataset.trimThumbs !== url) continue; const list = thumbs.get(url) || [];
      box.querySelectorAll('[data-trim-at]').forEach(img => { const src = list[Number(img.dataset.trimAt)]; if (src && img.getAttribute('src') !== src) img.src = src; }); } }
  const strip = (url, from = 0, to = THUMBS, count = THUMBS) => { const list = thumbs.get(url) || [], step = (to - from) / count;
    return `<span class="dct-thumbs" data-trim-thumbs="${esc(url)}">${Array.from({ length: count }, (_, k) => { const at = Math.min(THUMBS - 1, Math.floor(from + step * (k + 0.5))); return `<img alt="" data-trim-at="${at}"${list[at] ? ` src="${esc(list[at])}"` : ''}>`; }).join('')}</span>`; };

  // --- the panel ---------------------------------------------------------------------------------------
  function render(target = holder) { holder = target || holder; const el = holder; if (!el) return;
    const card = join(); if (!card) { el.hidden = true; el.innerHTML = ''; return; }
    const list = clips(card); el.hidden = false;
    if (!list.some(node => node.id === s.pick)) s.pick = list[0]?.id || null;
    const rows = list.map(node => ({ node, ...span(node) })), frames = rows.reduce((sum, row) => sum + row.count, 0), seconds = rows.reduce((sum, row) => sum + row.count / row.fps, 0);
    const busy = ctx.working(card), dirty = !busy && stale(card, list);
    const head = `<div class="dct-head"><b class="dct-title">${esc(tr('trimTitle'))}</b><span class="dct-sum">${esc(rows.length ? tr('trimSum', { n: rows.length, sec: seconds.toFixed(2), frames }) : '')}${s.reading ? ` · ${esc(tr('trimReading'))}` : ''}</span><span class="dct-grow"></span>`
      + `<button type="button" class="dct-btn" data-trim="play"${rows.length ? '' : ' disabled'}>${s.play ? '■ ' + esc(tr('trimStop')) : '▶ ' + esc(tr('trimPlay'))}</button>`
      + `<button type="button" class="dct-btn" data-trim="reset" title="${esc(tr('trimResetHint'))}"${rows.length ? '' : ' disabled'}>${esc(tr('trimReset'))}</button>`
      + `<button type="button" class="dct-btn is-primary${dirty ? ' is-dirty' : ''}" data-trim="join" title="${esc(tr('trimJoinHint'))}"${busy || !rows.length ? ' disabled' : ''}>${esc(busy ? tr('trimJoining') : tr('trimJoin'))}</button>`
      + `<button type="button" class="dct-x" data-trim="close" title="${esc(tr('trimClose'))}" aria-label="${esc(tr('trimClose'))}">×</button></div>`;
    if (!rows.length) { el.innerHTML = head + `<p class="dct-empty">${esc(tr('trimEmpty'))}</p>`; return; }
    const pick = rows.find(row => row.node.id === s.pick), url = ctx.media(pick.node).url;
    const body = `<div class="dct-body"><div class="dct-mon"><div class="dct-screen"><video data-trim-screen playsinline preload="auto"></video><span class="dct-tag" data-trim-tag></span></div><span class="dct-monline" data-trim-monline></span></div>`
      + `<div class="dct-trim"><div class="dct-trimhead"><b>${esc(pick.node.title || tr('video'))}</b><span data-trim-info></span></div>`
      + `<div class="dct-lane" data-trim-lane>${strip(url)}<canvas class="dct-ticks" data-trim-ticks></canvas><span class="dct-shade" data-trim-shade="l"></span><span class="dct-shade" data-trim-shade="r"></span><span class="dct-keep" data-trim-keep></span><span class="dct-hover" data-trim-hover></span>`
      + `<span class="dct-edge is-in" data-trim-edge="in"><span class="dct-flag">${esc(tr('trimInFlag'))}</span></span><span class="dct-edge is-out" data-trim-edge="out"><span class="dct-flag">${esc(tr('trimOutFlag'))}</span></span></div>`
      + `<div class="dct-nudges"><span class="dct-nudge is-in" data-trim-side="in"><i></i><button type="button" class="dct-step" data-trim="step" data-value="in:-1" aria-label="-1">‹</button><span class="dct-val" data-trim-val="in"></span><button type="button" class="dct-step" data-trim="step" data-value="in:1" aria-label="+1">›</button></span>`
      + `<span class="dct-nudge is-out" data-trim-side="out"><i></i><button type="button" class="dct-step" data-trim="step" data-value="out:-1" aria-label="-1">‹</button><span class="dct-val" data-trim-val="out"></span><button type="button" class="dct-step" data-trim="step" data-value="out:1" aria-label="+1">›</button></span>`
      + `<span class="dct-keys">${esc(tr('trimKeys'))}</span></div></div></div>`;
    const at = rows.findIndex(row => row.node.id === s.pick), mover = at >= 0 && rows.length > 1 ? `<span class="dct-mover"><b>${esc(tr('trimPlace', { n: at + 1, of: rows.length }))}</b>`
      + `<button type="button" class="dct-move" data-trim="move" data-value="-1"${at === 0 ? ' disabled' : ''}>‹ ${esc(tr('trimEarlier'))}</button><button type="button" class="dct-move" data-trim="move" data-value="1"${at === rows.length - 1 ? ' disabled' : ''}>${esc(tr('trimLater'))} ›</button></span>` : '';
    const seq = `<div class="dct-seq"><div class="dct-seqinfo"><span class="dct-seqtitle">${esc(tr('trimOrderTitle'))}</span>${mover}<span class="dct-seqhint">${esc(tr('trimOrder'))}</span></div><div class="dct-bar" data-trim-seq>${rows.map((row, index) => { const cut = row.frames - row.count, mine = ctx.media(row.node).url, from = row.first / row.frames * THUMBS, to = row.end / row.frames * THUMBS;
      return `<span class="dct-blk${row.node.id === s.pick ? ' is-picked' : ''}" data-trim-blk="${esc(row.node.id)}" style="flex:${row.count / row.fps} 1 0">${strip(mine, from, to, 4)}<span class="dct-no">${index + 1}</span><span class="dct-lbl">${esc(row.node.title || tr('video'))} · ${esc(secText(row.count, row.fps))}${esc(tr('trimSecUnit'))}</span>${cut > 0 ? `<span class="dct-cut">−${esc(secText(cut, row.fps))}${esc(tr('trimSecUnit'))}</span>` : ''}</span>`; }).join('')}</div></div>`;
    el.innerHTML = head + body + seq;
    place(); if (!s.play) showEdge(); paintTicks(); }

  // The edges, the shade over what is left out and the readouts, as the picked clip stands now (also while an edge is dragged).
  function place() { const el = holder, node = ctx.byId(s.pick), lane = el?.querySelector('[data-trim-lane]'); if (!node || !lane) return;
    const row = span(node), width = lane.clientWidth || 1, x = frame => frame / row.frames * width;
    const set = (sel, css) => { const item = el.querySelector(sel); if (item) Object.assign(item.style, css); };
    set('[data-trim-shade="l"]', { left: '0px', width: x(row.first) + 'px' }); set('[data-trim-shade="r"]', { left: x(row.end) + 'px', width: Math.max(0, width - x(row.end)) + 'px' });
    set('[data-trim-keep]', { left: x(row.first) + 'px', width: (x(row.end) - x(row.first)) + 'px' }); set('[data-trim-edge="in"]', { left: x(row.first) + 'px' }); set('[data-trim-edge="out"]', { left: x(row.end) + 'px' });
    const text = (sel, value) => { const item = el.querySelector(sel); if (item) item.textContent = value; };
    text('[data-trim-info]', tr('trimMade', { sec: secText(row.frames, row.fps), frames: row.frames, use: secText(row.count, row.fps), count: row.count }) + (s.facts[node.id] ? '' : ' · ' + tr('trimGuess')));
    text('[data-trim-val="in"]', tr('trimIn', { sec: secText(row.first, row.fps), n: row.first + 1 })); text('[data-trim-val="out"]', tr('trimOut', { sec: secText(row.end, row.fps), n: row.end }));
    el.querySelectorAll('[data-trim-side]').forEach(item => item.classList.toggle('is-live', item.dataset.trimSide === s.live));
    el.querySelectorAll('[data-trim-edge]').forEach(item => item.classList.toggle('is-live', item.dataset.trimEdge === s.live)); }
  function paintTicks() { const canvas = holder?.querySelector('[data-trim-ticks]'), node = ctx.byId(s.pick); if (!canvas || !node) return;
    const { frames, fps } = span(node), width = canvas.width = Math.max(1, canvas.clientWidth * 2), height = canvas.height = 32, draw = canvas.getContext('2d'); if (!draw) return;
    const every = frames / width * 2 > 0.5 ? Math.ceil(frames / width) : 1;   // (frames too close together are drawn every few)
    for (let frame = 0; frame <= frames; frame += every) { const x = frame / frames * width, whole = frame % Math.round(fps) === 0;
      draw.fillStyle = whole ? 'rgb(255 255 255 / .6)' : 'rgb(255 255 255 / .2)'; draw.fillRect(x, whole ? 0 : 18, whole ? 2 : 1, whole ? 18 : 8);
      if (whole && frame) { draw.font = '600 17px system-ui, sans-serif'; draw.fillText(Math.round(frame / fps) + tr('trimSecUnit'), x + 5, 30); } } }
  // The screen shows the frame the chosen end stands on: the first frame used, or the last.
  function showEdge() { const el = holder, node = ctx.byId(s.pick), video = el?.querySelector('[data-trim-screen]'); if (!node || !video) return;
    const row = span(node), frame = s.live === 'in' ? row.first : row.end - 1, url = ctx.media(node).url;
    if (video.dataset.src !== url) { video.dataset.src = url; video.src = url; } video.muted = true; video.pause();
    const seek = () => { try { video.currentTime = (frame + 0.5) / row.fps; } catch { /* not ready */ } }; if (video.readyState >= 1) seek(); else video.addEventListener('loadedmetadata', seek, { once: true });
    const tag = el.querySelector('[data-trim-tag]'); if (tag) { tag.className = 'dct-tag is-' + s.live; tag.textContent = tr(s.live === 'in' ? 'trimAtIn' : 'trimAtOut', { n: frame + 1 }); }
    const line = el.querySelector('[data-trim-monline]'); if (line) line.textContent = tr(s.live === 'in' ? 'trimInNote' : 'trimOutNote'); }

  // A changed start or end is the card's own skip and keep (kept to the frame); the panel and the canvas follow.
  function setEdge(edge, frame, { light = false } = {}) { const node = ctx.byId(s.pick); if (!node) return; const row = span(node), least = Math.max(1, Math.ceil(MIN_SECONDS * row.fps));
    let first = row.first, end = row.end;
    if (edge === 'in') first = Math.max(0, Math.min(Math.round(frame), end - least)); else end = Math.min(row.frames, Math.max(Math.round(frame), first + least));
    const lead = Math.round(Number(ctx.result(node)?.lead) || 0);
    if (first === lead && !Number.isInteger(node.skip)) { /* as made */ } else if (first === 0 && !lead) delete node.skip; else node.skip = first;
    if (end >= row.frames) delete node.keep; else node.keep = Math.round((end - first) / row.fps * 1000) / 1000;
    s.live = edge; ctx.touch();
    if (light) { place(); showEdge(); paintSeqLengths(); } else { ctx.paint(); render(); } }
  function paintSeqLengths() { const bar = holder?.querySelector('[data-trim-seq]'); if (!bar) return;
    for (const block of bar.querySelectorAll('[data-trim-blk]')) { const node = ctx.byId(block.dataset.trimBlk); if (!node) continue; const row = span(node); block.style.flex = `${row.count / row.fps} 1 0`;
      const label = block.querySelector('.dct-lbl'); if (label) label.textContent = `${node.title || tr('video')} · ${secText(row.count, row.fps)}${tr('trimSecUnit')}`; }
    const sum = holder.querySelector('.dct-sum'), rows = clips().map(span); if (sum) sum.textContent = tr('trimSum', { n: rows.length, sec: rows.reduce((total, row) => total + row.count / row.fps, 0).toFixed(2), frames: rows.reduce((total, row) => total + row.count, 0) }); }

  // The videos into the card in a new order: the wires into it change places among themselves.
  function reorder(id, to) { const board = ctx.board(), card = join(); if (!board || !card) return;
    const ids = clips(card).map(node => node.id), slots = board.wires.map((wire, index) => wire.to === card.id && ids.includes(wire.from) ? index : -1).filter(index => index >= 0);
    const wires = slots.map(index => board.wires[index]), from = wires.findIndex(wire => wire.from === id); if (from < 0 || from === to) return;
    ctx.checkpoint?.(); const [moved] = wires.splice(from, 1); wires.splice(to, 0, moved); slots.forEach((index, k) => { board.wires[index] = wires[k]; });
    ctx.touch(); ctx.paint(); render(); }

  // ▶ every video from its start to its end as edited, one after the other on the screen (not joined: only to see it).
  function play() { if (s.play) return stop(); const rows = clips().map(node => ({ node, ...span(node) })), video = holder?.querySelector('[data-trim-screen]'); if (!rows.length || !video) return;
    const total = rows.reduce((sum, row) => sum + row.count / row.fps, 0); s.play = { index: 0, raf: 0, rows, video, total }; render();
    const screen = holder.querySelector('[data-trim-screen]'); s.play.video = screen; screen.muted = false;
    const start = index => { const play = s.play; if (!play) return; if (index >= play.rows.length) return stop(); play.index = index; const row = play.rows[index], url = ctx.media(row.node).url;
      const go = () => { screen.currentTime = (row.first + 0.5) / row.fps; void screen.play().catch(() => {}); };
      if (screen.dataset.src !== url) { screen.dataset.src = url; screen.src = url; screen.addEventListener('loadedmetadata', go, { once: true }); } else go(); };
    const tick = () => { const play = s.play; if (!play) return; const row = play.rows[play.index];
      if (screen.currentTime >= row.end / row.fps - 0.5 / row.fps && !screen.seeking) { start(play.index + 1); if (!s.play) return; }
      const now = play.rows.slice(0, play.index).reduce((sum, item) => sum + item.count / item.fps, 0) + Math.max(0, screen.currentTime - row.first / row.fps), frame = Math.max(row.first, Math.floor(screen.currentTime * row.fps));
      const tag = holder?.querySelector('[data-trim-tag]'); if (tag) { tag.className = 'dct-tag'; tag.textContent = `${now.toFixed(2)} / ${play.total.toFixed(2)}${tr('trimSecUnit')}`; }
      const line = holder?.querySelector('[data-trim-monline]'); if (line) line.textContent = tr('trimPlayingNote', { name: row.node.title || tr('video'), n: frame + 1 });
      const bar = holder?.querySelector('[data-trim-seq]'), block = bar?.querySelector(`[data-trim-blk="${CSS.escape(row.node.id)}"]`);
      if (bar && block) { let head = bar.querySelector('.dct-head-line'); if (!head) { head = bar.ownerDocument.createElement('span'); head.className = 'dct-head-line'; bar.appendChild(head); }
        head.style.left = (block.offsetLeft + Math.min(1, Math.max(0, (screen.currentTime - row.first / row.fps) / (row.count / row.fps))) * block.offsetWidth) + 'px'; }
      play.raf = requestAnimationFrame(tick); };
    start(0); s.play.raf = requestAnimationFrame(tick); }
  function stop() { const play = s.play; if (!play) return; s.play = null; cancelAnimationFrame(play.raf); try { play.video.pause(); play.video.muted = true; } catch { /* gone */ } holder?.querySelector('.dct-head-line')?.remove(); render(); }

  async function act(name, value) {
    if (name === 'close') return close();
    if (name === 'play') return play();
    if (name === 'move') { stop(); const ids = clips().map(node => node.id), at = ids.indexOf(s.pick), to = at + Number(value); if (at < 0 || to < 0 || to >= ids.length) return; return reorder(s.pick, to); }
    if (name === 'step') { stop(); const [edge, by] = value.split(':'), node = ctx.byId(s.pick); if (!node) return; const row = span(node); ctx.checkpoint?.(); return setEdge(edge, (edge === 'in' ? row.first : row.end) + Number(by), { light: true }); }
    if (name === 'reset') { stop(); ctx.checkpoint?.(); for (const node of clips()) { delete node.skip; delete node.keep; } ctx.touch(); ctx.paint(); return render(); }
    if (name === 'join') { stop(); const card = join(); if (!card) return; await ctx.run(card.id); ctx.paint(); return render(); } }

  // --- pointer: the ends on the strip, a click on the strip, and the videos below picked or moved ----------
  const frameAt = (event, lane) => { const rect = lane.getBoundingClientRect(), node = ctx.byId(s.pick); return Math.round((event.clientX - rect.left) / Math.max(1, rect.width) * span(node).frames); };
  function down(event) { if (event.button !== 0) return; const el = holder;
    const lane = event.target.closest('[data-trim-lane]');
    if (lane) { stop(); const node = ctx.byId(s.pick); if (!node) return; const row = span(node), frame = frameAt(event, lane), edge = event.target.closest('[data-trim-edge]')?.dataset.trimEdge || (Math.abs(frame - row.first) <= Math.abs(frame - row.end) ? 'in' : 'out');
      // (An end taken by its handle stays where it is until moved; a click elsewhere brings the nearer end to that frame.)
      ctx.checkpoint?.(); s.drag = { lane, edge }; if (event.target.closest('[data-trim-edge]')) { s.live = edge; place(); showEdge(); } else setEdge(edge, frame, { light: true }); event.preventDefault(); return; }
    const side = event.target.closest('[data-trim-side]'); if (side && !event.target.closest('button')) { s.live = side.dataset.trimSide; place(); showEdge(); return; }
    const block = event.target.closest('[data-trim-blk]'); if (block && el.contains(block)) { stop(); s.lift = { block, id: block.dataset.trimBlk, x: event.clientX, moved: false, to: null }; event.preventDefault(); } }
  function move(event) {
    if (s.drag) { setEdge(s.drag.edge, frameAt(event, s.drag.lane), { light: true }); return; }
    const lane = holder?.querySelector('[data-trim-lane]'), hover = holder?.querySelector('[data-trim-hover]');
    if (lane && hover) { const rect = lane.getBoundingClientRect(), inside = event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom; hover.style.display = inside ? 'block' : 'none'; if (inside) hover.style.left = (event.clientX - rect.left) + 'px'; }
    const lift = s.lift; if (!lift) return; const dx = event.clientX - lift.x; if (Math.abs(dx) > 4) lift.moved = true; if (!lift.moved) return;
    const bar = lift.block.parentElement, blocks = [...bar.querySelectorAll('[data-trim-blk]')], from = blocks.indexOf(lift.block);
    lift.block.classList.add('is-lifted'); lift.block.style.transform = `translateX(${dx}px) translateY(-6px)`;
    const box = lift.block.getBoundingClientRect(), middle = box.left + box.width / 2; let to = from;
    blocks.forEach((other, index) => { if (other === lift.block) return; const rect = other.getBoundingClientRect(), centre = rect.left + rect.width / 2; if (index > from && middle > centre) to = index; if (index < from && middle < centre && to >= from) to = index; });
    blocks.forEach((other, index) => { if (other === lift.block) return; const width = box.width + 3, shift = from < to && index > from && index <= to ? -width : from > to && index >= to && index < from ? width : 0; other.style.transform = shift ? `translateX(${shift}px)` : ''; });
    lift.to = to; }
  function up() {
    if (s.drag) { s.drag = null; ctx.paint(); render(); return; }
    const lift = s.lift; if (!lift) return; s.lift = null;
    if (!lift.moved) { if (s.pick !== lift.id) { s.pick = lift.id; s.live = 'in'; } render(); return; }
    if (lift.to != null) reorder(lift.id, lift.to); else render(); }
  function key(event) { if (!s.id || !holder || holder.hidden) return; const typing = event.target?.closest?.('input, textarea, select, [contenteditable="true"]'); if (typing) return;
    if (event.key === 'Escape') { event.stopPropagation(); event.preventDefault(); close(); return; }
    if (event.key === ',' || event.key === '.' || event.key === '<' || event.key === '>') { const node = ctx.byId(s.pick); if (!node) return; stop(); const row = span(node), by = (event.key === ',' || event.key === '<' ? -1 : 1) * (event.shiftKey ? Math.round(row.fps) : 1);
      event.stopPropagation(); event.preventDefault(); ctx.checkpoint?.(); setEdge(s.live, (s.live === 'in' ? row.first : row.end) + by, { light: true }); } }

  function bind(el, signal) { holder = el;
    el.addEventListener('click', event => { const target = event.target.closest('[data-trim]'); if (target && !target.disabled) void Promise.resolve(act(target.dataset.trim, target.dataset.value || '')).catch(error => ctx.report?.(error)); }, { signal });
    el.addEventListener('pointerdown', down, { signal }); el.ownerDocument.addEventListener('pointermove', move, { signal }); el.ownerDocument.addEventListener('pointerup', up, { signal }); el.ownerDocument.addEventListener('pointercancel', up, { signal });
    el.ownerDocument.addEventListener('keydown', key, { signal, capture: true });
    el.ownerDocument.defaultView?.addEventListener('resize', () => { if (s.id) { place(); paintTicks(); } }, { signal }); }
  // Painted again with the canvas: a card gone, or no video left in it, closes the panel.
  function refresh() { if (!s.id) { if (holder && !holder.hidden) render(); return; } if (!join()) return close(); if (s.drag || s.lift || s.play) return;
    const now = JSON.stringify([sig(), ctx.working(join()), ctx.media(join())?.key || '']); if (now !== s.painted) { s.painted = now; render(); } }
  return { bind, render, refresh, open, close, stop, get openId() { return s.id; } };
}
