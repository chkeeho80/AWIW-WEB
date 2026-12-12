// The film in the middle: a canvas shown as the film it is making instead of as its cards. The cuts play one after another
// (joined or not) on one line of time; what the AI is not sure of is marked on that line. The person watches, and where
// something is wrong presses that spot of the picture and says it: the cut under that moment is found for them, and only
// that cut is made again. A cut made again can be held against what it was; an earlier take can be brought back. The cards
// stay as they are ("unfold the board") — this view only reads the board and asks for the same things the cards ask for.
const VIEW_KEY = 'awiw.canvas.filmView';
const cutNumber = title => Number(/^C(\d{1,3})\b/.exec(title || '')?.[1]);
const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
const FRAME = 1 / 12;

export function createFilmView(ctx) {
  const { tr, esc } = ctx;
  const f = { on: false, boardId: '', g: 0, cur: -1, playing: false, pins: [], open: null, peek: null, lens: {}, key: '', raf: 0 };
  let root = null, act = null, oth = null;
  const $ = selector => root?.querySelector(selector);
  const live = node => !ctx.result(node)?.earlier;
  const prefs = () => { try { return JSON.parse(globalThis.localStorage?.getItem(VIEW_KEY) || '{}') || {}; } catch { return {}; } };
  const remember = value => { try { const all = prefs(); all[f.boardId] = value; const keys = Object.keys(all); for (const key of keys.slice(0, Math.max(0, keys.length - 200))) delete all[key]; globalThis.localStorage?.setItem(VIEW_KEY, JSON.stringify(all)); } catch { /* not kept */ } };
  // The cuts of the film, in order: what the joining card joins; before it joins anything, the videos titled as cuts.
  function cuts() { const board = ctx.board(); if (!board) return [];
    const card = board.nodes.find(node => node.kind === 'video' && node.mode === 'join' && !Number.isFinite(node.at) && live(node) && !/^C\d/.test(node.title || ''));
    const wired = card ? board.wires.filter(wire => wire.to === card.id).map(wire => ctx.byId(wire.from)).filter(node => node?.kind === 'video' && node.ambience !== true && live(node)) : [];
    return wired.length ? wired : board.nodes.filter(node => node.kind === 'video' && node.mode !== 'join' && node.ambience !== true && live(node) && cutNumber(node.title) > 0).sort((a, b) => cutNumber(a.title) - cutNumber(b.title)); }
  // Each cut on the clock: a made cut at the length the film uses of it, a cut not made yet at the length it was planned.
  function rows() { let at = 0; return cuts().map(node => { const value = ctx.result(node), media = ctx.media(node), made = media?.kind === 'video', plan = Number(node.seconds) || 5;
    const length = made ? f.lens[media.key] || Number(value?.seconds) || plan : plan, before = made ? (Number.isInteger(node.skip) ? node.skip : Number(value?.lead) || 0) / 24 : 0;
    const seconds = Math.max(.5, Number(node.keep) > 0 ? Math.min(Number(node.keep), length - before) : length - before), row = { node, value, media: made ? media : null, made, at, seconds, before }; at += seconds; return row; }); }
  const total = list => list.length ? list.at(-1).at + list.at(-1).seconds : 0;
  const rowAt = (list, seconds) => { let index = list.findIndex(row => seconds >= row.at && seconds < row.at + row.seconds); if (index < 0) index = seconds <= 0 ? 0 : list.length - 1; return index; };
  const nextMade = (list, index, step = 1) => { for (let i = index; i >= 0 && i < list.length; i += step) if (list[i].made) return i; return -1; };
  // What the AI marked: a cut its own look found off, or one made before something it is made from was changed.
  function marks(list) { return list.flatMap(row => { if (!row.made) return []; const check = row.value?.check, out = [];
    if (check && check.ok === false && check.by !== 'person') out.push({ ai: true, tone: 'warn', node: row.node, g: row.at + row.seconds / 2, text: check.note || tr('filmOff') });
    else if (ctx.outdated(row.node).length) out.push({ ai: true, tone: 'soft', node: row.node, g: row.at + row.seconds / 2, text: tr('filmBehind') });
    return out; }); }
  const allPins = list => [...marks(list), ...f.pins.filter(pin => list.some(row => row.node.id === pin.node.id))];

  function load(video, row, into, then) { const url = (f.peek && f.peek.owner === row.node.id ? f.peek.media : row.media).url;
    const set = () => { try { video.currentTime = Math.max(0, Math.min(row.before + into, (video.duration || 999) - .04)); } catch { /* not ready */ } then?.(); };
    if (video.dataset.url !== url) { video.dataset.url = url; video.src = url; video.addEventListener('loadedmetadata', set, { once: true }); } else if (video.readyState > 0) set(); else video.addEventListener('loadedmetadata', set, { once: true }); }
  function seek(seconds, quiet) { const list = rows(); if (!list.some(row => row.made)) return; let index = rowAt(list, Math.max(0, Math.min(total(list) - .05, seconds)));
    if (!list[index].made) { index = nextMade(list, index) >= 0 ? nextMade(list, index) : nextMade(list, index, -1); seconds = list[index].at; }
    const row = list[index], into = Math.max(0, Math.min(row.seconds - .04, seconds - row.at)); f.g = row.at + into;
    const url = (f.peek && f.peek.owner === row.node.id ? f.peek.media : row.media).url;
    if (index !== f.cur || act.dataset.url !== url) { f.cur = index; load(oth, row, into, () => { oth.classList.add('is-on'); act.classList.remove('is-on'); act.pause(); [act, oth] = [oth, act]; if (f.playing) act.play().catch(() => {}); ahead(); }); }
    else { try { act.currentTime = row.before + into; } catch { /* not ready */ } }
    if (!quiet) draw(); }
  function ahead() { const list = rows(), next = nextMade(list, f.cur + 1); if (next >= 0 && next !== f.cur) load(oth, list[next], 0); }
  function play(on) { f.playing = on && rows().some(row => row.made); if (f.playing) { closeNote(); act.play().catch(() => {}); loop(); } else act?.pause(); draw(); }
  function loop() { cancelAnimationFrame(f.raf); const step = () => { if (!f.on || !f.playing || !root?.isConnected) return; const list = rows(), row = list[f.cur];
    if (row) { const into = act.currentTime - row.before; f.g = row.at + Math.max(0, into);
      if (into >= row.seconds - .06 || act.ended) { const next = nextMade(list, f.cur + 1); seek(next >= 0 ? list[next].at : list[nextMade(list, 0)].at, true); } }
    draw(); f.raf = requestAnimationFrame(step); }; f.raf = requestAnimationFrame(step); }
  function draw() { if (!root) return; const list = rows(), all = total(list) || 1, line = $('.dcf-line'); if (!line) return;
    $('.dcf-head').style.left = f.g / all * 100 + '%'; $('.dcf-time').textContent = `${clock(f.g)} / ${clock(total(list))}`; $('.dcf-pp').textContent = f.playing ? 'Ⅱ' : '▶'; }

  function closeNote() { f.open = null; const note = $('.dcf-note'); if (note) note.hidden = true; const ring = $('.dcf-ring'); if (ring) ring.hidden = true; }
  function openPin(pin) { play(false); f.open = pin; seek(pin.g); paintNote(); }
  function paintNote() { const note = $('.dcf-note'), ring = $('.dcf-ring'), pin = f.open; if (!note) return; if (!pin || !ctx.byId(pin.node.id)) return closeNote();
    const node = ctx.byId(pin.node.id), busy = ctx.working(node), value = ctx.result(node), takes = ctx.takesOf(node), offByAi = value?.check && value.check.ok === false && value.check.by !== 'person';
    ring.hidden = pin.x == null; if (pin.x != null) { ring.style.left = pin.x * 100 + '%'; ring.style.top = pin.y * 100 + '%'; ring.className = 'dcf-ring' + (pin.tone ? ' is-' + pin.tone : ''); }
    note.hidden = false; note.style.top = Math.round(Math.max(.08, Math.min(.7, pin.y ?? .4)) * 100) + '%';
    const head = `<div class="dcf-who${pin.tone === 'warn' ? ' is-warn' : ''}">${esc(clock(pin.g))} · ${esc(node.title || '')}${pin.ai ? ' · ' + esc(tr('filmAiMark')) : ''}</div>`;
    const acts = busy ? `<span class="dcf-busy">${esc(tr('filmWorking'))}</span>` : `<button class="dcf-pill is-go" data-dcf="again">${esc(tr('filmAgain'))}</button>${offByAi ? `<button class="dcf-pill" data-dcf="ok">${esc(tr('filmOk'))}</button>` : ''}<button class="dcf-pill" data-dcf="story">${esc(tr('filmStory'))}</button>`;
    const old = takes.length ? `<div class="dcf-takes"><span>${esc(tr('filmTakes', { count: takes.length }))}</span>${takes.map((take, index) => `<span class="dcf-take"><button class="dcf-chip" data-dcf-peek="${esc(take.id)}">${esc(tr('filmTakeHold', { n: index + 1 }))}</button><button class="dcf-link" data-dcf-back="${esc(take.id)}">${esc(tr('filmTakeBack'))}</button></span>`).join('')}</div>` : '';
    const ask = pin.ai ? `<p class="dcf-said${pin.text.length > 110 ? ' is-long' : ''}" data-dcf="more">${esc(pin.text)}</p>` : pin.sent ? `<p class="dcf-me">${esc(pin.text)}</p><p class="dcf-quiet">${esc(tr('filmSent'))}</p>`
      : `<div class="dcf-inp"><input data-dcf-say maxlength="400" placeholder="${esc(tr('filmSay'))}"><button data-dcf="send" aria-label="${esc(tr('filmSend'))}">↑</button></div><div class="dcf-chips">${['filmChipFace', 'filmChipHand', 'filmChipGone', 'filmChipOther'].map(key => `<button data-dcf-chip>${esc(tr(key))}</button>`).join('')}</div><small>${esc(tr('filmSayHint'))}</small>`;
    note.innerHTML = `<div class="dcf-in">${head}${ask}<div class="dcf-btns">${acts}</div>${old}</div>`; if (!pin.ai && !pin.sent) setTimeout(() => $('[data-dcf-say]')?.focus(), 30);
    // (The note stands beside the spot, and never runs under the line of time.)
    const room = root.clientHeight - 130 - note.offsetHeight; if (note.offsetTop > room) note.style.top = Math.max(20, room) + 'px'; }
  async function send(words) { const pin = f.open, text = String(words || '').trim(); if (!pin || !text) return; const list = rows(), row = list.find(item => item.node.id === pin.node.id);
    pin.text = text; pin.sent = true; paintNote(); paintLine();
    try { await ctx.ask(tr('filmPointText', { title: pin.node.title || '', at: (pin.g - (row?.at || 0)).toFixed(1), x: Math.round(pin.x * 100), y: Math.round(pin.y * 100), words: text }), [pin.node.id]); } catch (error) { pin.sent = false; paintNote(); ctx.report(error); } }
  function peek(id) { const take = id && ctx.byId(id), pin = f.open; if (take && pin) f.peek = { owner: pin.node.id, media: ctx.media(take) }; else f.peek = null; if (f.peek && !f.peek.media) f.peek = null; f.cur = -1; seek(f.g, true); }

  function paintLine() { const list = rows(), all = total(list) || 1, pins = allPins(list);
    $('.dcf-segs').innerHTML = list.map(row => `<i class="${row.made ? 'is-made' : ''}${ctx.working(row.node) ? ' is-busy' : ''}" style="left:${row.at / all * 100}%;width:calc(${row.seconds / all * 100}% - 3px)" title="${esc(row.node.title || '')}"></i>`).join('');
    $('.dcf-pins').innerHTML = pins.map((pin, index) => `<button class="dcf-pin${pin.tone ? ' is-' + pin.tone : ''}${pin.sent ? ' is-sent' : ''}" data-dcf-pin="${index}" style="left:${pin.g / all * 100}%" title="${esc(pin.text || '')}"></button>`).join('');
    f.shown = pins; }
  function paintLeft() { const board = ctx.board(), list = rows(), made = list.filter(row => row.made).length, todo = marks(list), busy = ctx.busy(), has = made > 0;
    const state = busy.making ? tr('filmMaking', { made, all: list.length }) : busy.asking ? tr('filmAsking') : tr('filmMeta', { seconds: Math.round(total(list.filter(row => row.made))), made, all: list.length });
    $('.dcf-left').innerHTML = `<button class="dcf-title" data-dcf="boards" title="${esc(tr('filmBoards'))}">${esc(board.name || tr('canvas'))}</button><p class="${busy.making || busy.asking ? 'is-busy' : ''}">${esc(state)}</p>`
      + `<div class="dcf-todo">${todo.length ? `${esc(tr('filmTodo', { count: todo.length }))}<button data-dcf="next">${esc(tr('filmNext'))}</button>` : has ? `<span>${esc(tr('filmNone'))}</span>` : ''}</div>`
      + `<div class="dcf-links"><button data-dcf="board">${esc(tr('filmBoard'))}</button></div><div class="dcf-how">${esc(tr(has ? 'filmHint' : 'filmNoCuts'))}</div>`; }
  function size(list) { const first = list.find(row => row.node.size?.[0] > 0)?.node.size, ratio = first ? first[0] / first[1] : 9 / 16, wide = root.clientWidth, high = root.clientHeight;
    let h = Math.max(240, Math.min(Math.max(900, (first?.[1] || 0) * 1.4), high - 176)), w = h * ratio; const room = Math.max(320, wide - 860); if (w > room) { w = room; h = w / ratio; }
    root.style.setProperty('--dcf-w', Math.round(w) + 'px'); root.style.setProperty('--dcf-h', Math.round(h) + 'px'); }

  function bind(element, signal) { root = element; f.key = ''; f.boardId = '';
    root.innerHTML = `<div class="dcf-amb"></div><div class="dcf-left"></div><div class="dcf-film"><video playsinline preload="auto"></video><video playsinline preload="auto"></video><div class="dcf-ring" hidden></div></div><div class="dcf-note" hidden></div>`
      + `<div class="dcf-tl"><button class="dcf-pp" data-dcf="pp">▶</button><div class="dcf-line"><div class="dcf-segs"></div><div class="dcf-pins"></div><div class="dcf-head"></div></div><span class="dcf-time"></span></div>`;
    [act, oth] = root.querySelectorAll('video'); const options = { signal };
    for (const video of [act, oth]) video.addEventListener('loadedmetadata', () => { const row = rows().find(item => item.media?.url === video.dataset.url); if (row && Number.isFinite(video.duration) && Math.abs((f.lens[row.media.key] || 0) - video.duration) > .05) { f.lens[row.media.key] = video.duration; f.key = ''; render(root); } }, options);
    root.addEventListener('click', event => { const target = event.target, list = rows();
      const pinEl = target.closest('[data-dcf-pin]'); if (pinEl) return openPin(f.shown[Number(pinEl.dataset.dcfPin)]);
      const chip = target.closest('[data-dcf-chip]'); if (chip) return void send(chip.textContent);
      const back = target.closest('[data-dcf-back]'); if (back) { f.peek = null; closeNote(); return void ctx.take(back.dataset.dcfBack); }
      const name = target.closest('[data-dcf]')?.dataset.dcf, pin = f.open;
      if (name === 'more') { target.closest('.dcf-said')?.classList.toggle('is-open'); return; } if (name === 'pp') return play(!f.playing); if (name === 'board') { f.on = false; remember('board'); play(false); return ctx.paint(); } if (name === 'boards') { f.on = false; play(false); return ctx.boards(); }
      if (name === 'next') { const todo = marks(list); return openPin(todo.find(item => item.g > f.g + .3) || todo[0]); }
      if (name === 'send') return void send($('[data-dcf-say]')?.value);
      if (name === 'again' && pin) { void ctx.again(pin.node.id); return; } if (name === 'ok' && pin) { closeNote(); void ctx.pass(pin.node.id); return; }
      if (name === 'story' && pin) { closeNote(); void ctx.ask(tr('filmStoryText', { title: pin.node.title || '' }), [pin.node.id]).catch(ctx.report); return; }
      const line = target.closest('.dcf-line'); if (line) { const box = line.getBoundingClientRect(); closeNote(); return seek((event.clientX - box.left) / box.width * total(list)); }
      const film = target.closest('.dcf-film'); if (film && list[f.cur]?.made) { const box = film.getBoundingClientRect(); f.pins = f.pins.filter(item => item.sent); play(false);
        const made = { node: list[f.cur].node, g: f.g, x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height, text: '' }; f.pins.push(made); paintLine(); return openPin(made); }
      if (!target.closest('.dcf-note,.dcf-left,.dcf-tl') && f.open) { f.pins = f.pins.filter(item => item.sent); closeNote(); paintLine(); } }, options);
    root.addEventListener('keydown', event => { if (event.target.matches('[data-dcf-say]') && event.key === 'Enter') { event.preventDefault(); void send(event.target.value); } }, options);
    root.addEventListener('pointerdown', event => { const hold = event.target.closest('[data-dcf-peek]'); if (hold) peek(hold.dataset.dcfPeek); }, options);
    for (const type of ['pointerup', 'pointercancel', 'pointerleave']) root.addEventListener(type, () => { if (f.peek) peek(''); }, options);
    root.addEventListener('wheel', event => { if (!event.target.closest('.dcf-film')) return; event.preventDefault(); play(false); closeNote(); seek(f.g + Math.sign(event.deltaY) * FRAME); }, { ...options, passive: false });
    // (The film is sized to the room it has: sized again whenever that room changes.)
    const watch = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { if (root && f.on) render(root); }) : null; watch?.observe(root);
    signal.addEventListener('abort', () => { watch?.disconnect(); cancelAnimationFrame(f.raf); f.playing = false; root = null; }); }
  function key(event) { if (event.target.closest?.('input,textarea,select')) return; if (event.key === ' ') { event.preventDefault(); play(!f.playing); } else if (event.key === 'Escape') { f.pins = f.pins.filter(item => item.sent); closeNote(); paintLine(); }
    else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') { event.preventDefault(); play(false); closeNote(); seek(f.g + (event.key === 'ArrowRight' ? FRAME : -FRAME)); } }
  function render(element) { if (!root || element !== root) return; const board = ctx.board(); if (!board) { root.hidden = true; return; }
    if (board.id !== f.boardId) { f.boardId = board.id; Object.assign(f, { g: 0, cur: -1, playing: false, pins: [], open: null, peek: null, key: '' }); const saved = prefs()[board.id]; f.on = saved ? saved === 'film' : rows().some(row => row.made); for (const video of [act, oth]) { video.pause(); video.removeAttribute('src'); delete video.dataset.url; video.classList.remove('is-on'); } }
    root.hidden = !f.on; if (!f.on) { if (f.playing) play(false); return; }
    const list = rows(), busy = ctx.busy(), key = JSON.stringify([board.name, root.clientWidth, root.clientHeight, busy, list.map(row => [row.node.id, row.media?.key, row.seconds, ctx.working(row.node), row.value?.check?.ok, row.value?.check?.by, ctx.outdated(row.node).length, ctx.takesOf(row.node).length]), f.pins.length]);
    if (key === f.key) return; f.key = key;
    // A cut made again is a new file: what was said about the old one has been answered.
    f.pins = f.pins.filter(pin => { const now = ctx.byId(pin.node.id); return now && (!pin.sent || ctx.media(now)?.key === (pin.madeKey ||= ctx.media(now)?.key)); });
    size(list); paintLeft(); paintLine(); const place = board.nodes.find(node => node.kind === 'image' && live(node) && /^(장소|Place)/i.test(node.title || '') && ctx.media(node)); $('.dcf-amb').style.backgroundImage = place ? `url("${ctx.media(place).thumb || ctx.media(place).url}")` : '';
    root.classList.toggle('is-empty', !list.some(row => row.made));
    if (list.some(row => row.made)) { const row = list[f.cur]; if (f.cur < 0 || !row?.made || act.dataset.url !== (f.peek ? f.peek.media.url : row.media.url)) { f.cur = -1; seek(f.g, true); } }
    if (f.open) paintNote(); draw(); }
  return { bind, render, key, on: () => f.on, open: () => { f.on = true; f.key = ''; remember('film'); } };
}
