import { pageZoom } from './ui-geometry.js';
// The film in the middle: a canvas shown as the film it is making instead of as its cards. The cuts play one after another
// (joined or not) on one line of time; what the AI is not sure of is marked on that line. The person watches, and where
// something is wrong presses that spot of the picture and says it: the cut under that moment is found for them, and only
// that cut is made again. A cut made again can be held against what it was; an earlier take can be brought back. The cards
// stay as they are ("unfold the board") — this view only reads the board and asks for the same things the cards ask for.
const VIEW_KEY = 'awiw.canvas.filmView';
const cutNumber = title => Number(/^C(\d{1,3})\b/.exec(title || '')?.[1]);
const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
const FRAME = 1 / 12;
// About how long the film still takes, in seconds: each cut still to make takes as long as it took the last time it was made, else as
// long as the cuts made so far took on average; the cut being made now has run for a while already. Nothing is said before one cut
// has been made. rows: { made, took (seconds it took), since (when the one being made now began) }.
export function filmTimeLeft(rows, now = Date.now()) {
  const took = rows.map(row => Number(row.took)).filter(value => value > 0); if (!took.length) return null;
  const each = took.reduce((sum, value) => sum + value, 0) / took.length;
  const left = rows.filter(row => !row.made).reduce((sum, row) => { const whole = Number(row.took) > 0 ? Number(row.took) : each, ran = row.since ? Math.max(0, (now - Date.parse(row.since)) / 1000) : 0;
    return sum + Math.max(whole * 0.1, whole - (Number.isFinite(ran) ? ran : 0)); }, 0);
  return left > 0 ? Math.round(left) : null; }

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
  function ahead() { const list = rows(), next = list[f.cur + 1]?.made ? f.cur + 1 : -1; if (next >= 0) load(oth, list[next], 0); }
  function play(on) { if (on && f.ended) { f.ended = false; const list = rows(), first = nextMade(list, 0), here = list[f.cur]; if (!list[f.cur + 1]?.made && here && f.g >= here.at + here.seconds - .3 && first >= 0) seek(list[first].at, true); } f.playing = on && rows().some(row => row.made); if (f.playing) { closeNote(); act.play().catch(() => {}); loop(); } else act?.pause(); draw(); }
  function loop() { cancelAnimationFrame(f.raf); const step = () => { if (!f.on || !f.playing || !root?.isConnected) return; const list = rows(), row = list[f.cur];
    // (While the next cut's file is still loading, the video on screen is the previous one: its clock says nothing about this cut.)
    if (row && row.media && (f.peek || act.dataset.url === row.media.url) && act.readyState > 0) { const into = act.currentTime - row.before; f.g = row.at + Math.max(0, into);
      if (into >= row.seconds - .06 || act.ended) { const next = list[f.cur + 1]?.made ? f.cur + 1 : -1; if (next >= 0) seek(list[next].at, true); else { f.g = row.at + row.seconds - .05; f.ended = true; return play(false); } } }
    draw(); f.raf = requestAnimationFrame(step); }; f.raf = requestAnimationFrame(step); }
  function draw() { if (!root) return; const list = rows(), all = total(list) || 1, line = $('.dcf-line'); if (!line) return;
    if (f.hereShown !== f.cur) { f.hereShown = f.cur; root.querySelectorAll('.dcf-cut').forEach((el, index) => el.classList.toggle('is-here', index === f.cur && el.classList.contains('is-made'))); }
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
  // The rough storyboard costs nothing to make: every cut, made or not, shows its line from the cut list and the picture it starts
  // from (the part of the place it is set in) when the pointer is over its stretch of the line. Nothing is drawn for it and nothing
  // of it goes into the video: it only lets the person see what is coming.
  function boardOf(row) { const board = ctx.board(), n = cutNumber(row.node.title), line = parts().cutLines.find(item => parseInt(item.n, 10) === n);
    const from = board.wires.filter(wire => wire.to === row.node.id).map(wire => ctx.byId(wire.from)).filter(node => node?.kind === 'image' && live(node) && !node.prop && !node.worn && ctx.media(node));
    const start = from.find(node => cutNumber(node.title) === n) || from.find(node => /부분|part|장소|place/i.test(node.title || '')) || from[0];
    return { title: row.node.title || '', text: line?.text || '', picture: start ? ctx.media(start) : null, state: row.made ? '' : ctx.working(row.node) ? tr('filmCutMaking') : tr('filmCutWaiting') }; }
  function hover(event) { const tip = $('.dcf-tip'), line = event?.target?.closest?.('.dcf-line'); if (!tip) return; const list = rows(); if (!line || !list.length || f.open) { tip.hidden = true; return; }
    const box = line.getBoundingClientRect(), index = rowAt(list, (event.clientX - box.left) / box.width * total(list)), row = list[index], key = row.node.id + '|' + row.made + '|' + ctx.working(row.node);
    if (tip.dataset.key !== key) { const info = boardOf(row); tip.dataset.key = key; tip.innerHTML = `${info.picture ? `<img src="${esc(info.picture.thumb || info.picture.url)}" alt="">` : ''}<div><b>${esc(info.title)}</b>${info.state ? `<em>${esc(info.state)}</em>` : ''}${info.text ? `<p>${esc(info.text)}</p>` : ''}</div>`; }
    const all = total(list) || 1, z = pageZoom(), mid = (row.at + row.seconds / 2) / all * box.width / z, host = root.getBoundingClientRect(); tip.hidden = false; tip.style.left = Math.max(230, Math.min(host.width / z - 230, (box.left - host.left) / z + mid)) + 'px'; tip.style.top = (box.top - host.top) / z - 6 + 'px'; }

  // The left side is the film told in lines: every cut by its name, the ones made bright (press one to go there), the one being
  // made alive with its sentence and how long it has taken, the ones to come dim. Above it, what is being done right now — a cut,
  // a picture a cut needs, the joining, or the AI looking at what it made — with its own clock.
  const cutName = title => (title || '').replace(/^C\d{1,3}[a-z]?\s*[·:.\-]?\s*/i, '') || title || '';
  // (A canvas nobody named shows its story's title.)
  const shownName = () => { const board = ctx.board(), name = board.name || ''; return (!name || /^(?:Canvas|캔버스|Film|영화)\s*\d*$/i.test(name)) && parts().title?.title || name || tr('canvas'); };
  function doing() { const board = ctx.board(), active = ctx.active(), busy = ctx.busy(), ask = ctx.asks().running[0];
    if (active) { const node = ctx.byId(active.nodeId), cut = node && rows().some(row => row.node.id === node.id); return { text: cut ? '' : tr(node?.kind === 'video' && node.mode === 'join' ? 'filmDoJoin' : 'filmDoPicture', { t: node?.title || '' }), since: active.startedAt, cut: cut ? node.id : '' }; }
    if (busy.asking) return { text: tr(ask?.status === 'looking' ? 'filmDoLooking' : ask?.status === 'checking' ? 'filmChecking' : 'filmDoThinking'), since: '' };
    return null; }
  function paintLeft() { const board = ctx.board(), list = rows(), made = list.filter(row => row.made).length, todo = marks(list), busy = ctx.busy(), now = doing(), lines = parts().cutLines;
    const active = ctx.active(), remaining = busy.making ? filmTimeLeft(list.map(row => ({ made: row.made && !ctx.working(row.node), took: Number(row.value?.took) || 0, since: active?.nodeId === row.node.id ? active.startedAt : '' }))) : null;
    const state = busy.making || busy.asking ? tr('filmMaking', { made, all: list.length }) + (remaining ? ' · ' + tr('filmLeft', { n: Math.max(1, Math.ceil(remaining / 60)) }) : '') : tr('filmMeta', { seconds: Math.round(total(list.filter(row => row.made))), made, all: list.length });
    const clockOf = since => since ? `<time data-dcf-clock="${esc(since)}"></time>` : '';
    const story = list.map((row, index) => { const n = cutNumber(row.node.title), mark = todo.find(item => item.node.id === row.node.id), live = now?.cut === row.node.id || (!now?.cut && ctx.working(row.node)), line = lines.find(item => parseInt(item.n, 10) === n);
      return `<button class="dcf-cut${row.made ? ' is-made' : ''}${live ? ' is-live' : ''}${mark ? ' is-marked' : ''}${index === f.cur && row.made ? ' is-here' : ''}" data-dcf-cut="${index}"${row.made || live ? '' : ' disabled'}><i>${index + 1}</i><span><b>${esc(cutName(row.node.title))}</b>${live ? clockOf(now?.cut ? now.since : '') : ''}${live && ctx.takesOf(row.node).length ? `<em class="dcf-cut-mark is-soft">${esc(tr('filmCutAgain', { n: ctx.takesOf(row.node).length + 1 }))}</em>` : ''}${live && line?.text ? `<em>${esc(line.text)}</em>` : ''}${mark && !live ? `<em class="dcf-cut-mark">${esc(tr(mark.tone === 'soft' ? 'filmCutBehind' : 'filmCutOff'))}</em>` : ''}</span></button>`; }).join('');
    // What the AI said last, and a place to say anything to it: a thing about the whole film has no spot to point at.
    const quiet = !busy.making && !busy.asking, last = [...ctx.asks().items].sort((a, b) => String(a.at).localeCompare(String(b.at))).at(-1), said = quiet && !f.toldAt && last?.say ? String(last.say) : '';
    if (!quiet && f.toldAt) f.toldAt = 0;
    const talk = `<div class="dcf-talk">${f.told && (!quiet || f.toldAt) ? `<p class="dcf-told">${esc(f.told)}</p>` : ''}${said ? `<p class="dcf-said${said.length > 110 ? ' is-long' : ''}" data-dcf="more">${esc(said)}</p>` : ''}${quiet && !f.toldAt ? `<div class="dcf-inp"><input data-dcf-words="tell" maxlength="1200" placeholder="${esc(tr('filmTell'))}"><button data-dcf="tell" aria-label="${esc(tr('filmSend'))}">↑</button></div>${aiLine()}` : ''}</div>`;
    const left = $('.dcf-left'), html = `<button class="dcf-title" data-dcf="boards" title="${esc(tr('filmBoards'))}">${esc(shownName())}</button><p class="${busy.making || busy.asking ? 'is-busy' : ''}">${esc(state)}</p>`
      + (now?.text ? `<p class="dcf-doing">${esc(now.text)}${clockOf(now.since)}</p>` : '') + `<div class="dcf-story-list">${story}</div>`
      + (quiet && made ? `<div class="dcf-how">${esc(tr('filmHint'))}</div>` : '') + talk;
    if (left._html !== html) { left.innerHTML = html; left._html = html; } tickClocks(); }
  function tickClocks() { if (!root) return; const two = value => String(value).padStart(2, '0'); for (const el of root.querySelectorAll('[data-dcf-clock]')) { const seconds = Math.max(0, Math.round((Date.now() - Date.parse(el.dataset.dcfClock)) / 1000)); el.textContent = Number.isFinite(seconds) ? `${Math.floor(seconds / 60)}:${two(seconds % 60)}` : ''; } }
  function size(list) { const first = list.find(row => row.node.size?.[0] > 0)?.node.size, ratio = first ? first[0] / first[1] : 9 / 16, wide = root.clientWidth, high = root.clientHeight;
    let h = Math.max(240, Math.min(Math.max(900, (first?.[1] || 0) * 1.4), high - 176)), w = h * ratio; const room = Math.max(320, wide - 860); if (w > room) { w = room; h = w / ratio; }
    root.style.setProperty('--dcf-w', Math.round(w) + 'px'); root.style.setProperty('--dcf-h', Math.round(h) + 'px'); }


  // ── Before there is a film: the start of a short, as steps the person goes through ─────────────────────────────────
  // The request, then the story the AI wrote of it (read and changed here), then what the story needs — who, where, with what —
  // read from the cut list and the thing table and changed by saying so; then the place in three looks, one chosen. These are the
  // only times the work waits for the person: after the look is chosen the cuts are made to the end and the film grows above.
  const TITLE_SKIP = /컷 목록|cut list|물건표|thing table|things? list|^look$/i, CUT_LIST = /컷 목록|cut list/i, THINGS = /물건표|thing table|things? list|prop table/i, DIRECTION = /^(?:연출|Direction)$/;
  const hangul = text => /[가-힣]/.test(text || '');
  // The thing table is written under headings (people, places, things), one "· name: sentence" line each with the English line the
  // pictures copy under it (director-canvas-short.mjs). An older table ("name — sentence" lines under a first paragraph) is read too.
  const HEAD = [[/^(?:사람|인물|등장인물|people|persons?|cast)/i, 'who'], [/^(?:옷|의상|clothes|wear|outfits?)/i, 'who'], [/^(?:장소|곳|places?|where|시간과 빛|시간|빛|time)/i, 'where'], [/^(?:물건|소품|things?|props?)/i, 'things']];
  function parts() { const board = ctx.board(), dir = (board.groups || []).find(group => DIRECTION.test(group.name || '')), texts = board.nodes.filter(node => node.kind === 'text');
    const title = texts.find(node => !TITLE_SKIP.test(node.title || '') && (!dir || dir.nodeIds.includes(node.id))), list = texts.find(node => CUT_LIST.test(node.title || '')), things = texts.find(node => THINGS.test(node.title || ''));
    const cutLines = (list?.text || '').split(/\r?\n/).map(line => /^\s*C(\d{1,3}[a-z]?)\s*[·:.\-]\s*(.+)$/.exec(line)).filter(Boolean).map(found => ({ n: found[1], text: found[2].split(/\s+·\s+/)[0].trim() }));
    const total = /(?:합계|total)[^\d]*(\d+)/i.exec(list?.text || '')?.[1] || '';
    const people = board.nodes.filter(node => node.kind === 'character'), rows = { who: [], where: [], things: [] }, lines = (things?.text || '').split(/\r?\n/);
    let section = '', last = null, headed = false;
    for (const raw of lines) { const line = raw.trim(); if (!line) { last = null; continue; }
      if (/^EN\s*[:：]/i.test(line)) continue;
      const bullet = /^[·•\-–]\s*(.+)$/.exec(line);
      if (!bullet && !/^C\d/.test(line)) { const head = line.replace(/[:：].*$/, '').trim(), found = HEAD.find(([re]) => re.test(head));
        if (found || (line.length < 24 && !/[:：—]\s*\S/.test(line))) { section = found?.[1] || ''; headed = headed || Boolean(found); last = null; if (!found) continue; const rest = line.slice(head.length).replace(/^[:：]\s*/, '').trim(); if (rest && found[1] === 'where') rows.where.push({ name: head, text: rest, full: line }); continue; } }
      if (bullet && section) { const found = /^([^:：]{1,60})[:：]\s*(.*)$/.exec(bullet[1]), item = found ? { name: found[1].replace(/\s*\([^)]*\)\s*$/, '').trim(), text: found[2].trim(), full: line } : { name: '', text: bullet[1].trim(), full: line }; rows[section].push(item); last = item; continue; }
      if (last && !bullet) { last.text += ' ' + line; last.full += ' ' + line; } }
    if (!headed) { let first = true; for (const raw of lines) { const line = raw.trim(); if (!line || /^C\d{1,3}[a-z]?\s*[:：]/.test(line)) continue; const found = /^([^—:]{1,40})\s+—\s+(.+)$/.exec(line);
        if (found) { first = false; const own = found[2].split(/(?<=[.!?。:])\s+/).filter(hangul).join(' '); rows.things.push({ name: found[1].trim(), text: own || found[2], full: line }); } else if (first) rows.where.push({ name: '', text: line, full: line }); }
      const mine = item => people.some(node => [node.title, node.name].some(value => value && (value.includes(item.name) || item.name.includes(value)))) || (people.length === 1 && rows.things[0] === item);
      rows.who = rows.things.filter(mine); rows.things = rows.things.filter(item => !rows.who.includes(item)); }
    const short = text => { const cut = /^(.{12,150}?[.!?。다요])(?:\s|$)/.exec(text || ''); return (cut ? cut[1] : text || '').trim(); };
    for (const key of Object.keys(rows)) for (const item of rows[key]) item.short = short(item.text);
    return { dir, title, list, things, cutLines, total, people, ...rows }; }
  function phase() { const board = ctx.board(), asks = ctx.asks(), running = asks.running.length > 0, list = rows();
    if (list.some(row => row.made)) return 'film'; if (!asks.known) return 'wait'; if (f.fly && Date.now() - f.fly.at < 600000 && list.length) return 'film'; if (!board.nodes.length && !running) return 'ask';
    if (board.preset?.id !== 'shorts' && board.nodes.length && !running) return 'film';
    const dir = (board.groups || []).find(group => DIRECTION.test(group.name || '')); if (running && !dir?.approved) return 'writing';
    if (dir && !dir.approved) return f.pre === 'materials' ? 'materials' : 'story';
    // (Once the direction stands: the looks while one is still to be chosen; after that the film, even before its first cut is made.)
    if (!running && ctx.looks().length) return 'looks'; if (running && lookCards().length > 1) return 'drawing'; if (list.length) return 'film'; return running ? 'drawing' : 'idle'; }
  const lookCards = () => ctx.board().nodes.filter(node => node.kind === 'image' && live(node) && /·\s*(?:안|look)\s*[A-Z]\s*$/i.test(node.title || '') && !/^\s*\(/.test(node.title || ''));
  const pill = (name, label, cls = '') => `<button class="dcf-pill${cls ? ' ' + cls : ''}" data-dcf="${name}">${esc(label)}</button>`;
  const sayBox = (hint, name = 'say') => `<div class="dcf-inp dcf-wide"><input data-dcf-words="${name}" maxlength="1200" placeholder="${esc(hint)}"><button data-dcf="${name}" aria-label="${esc(tr('filmSend'))}">↑</button></div>`;
  function paintPre(now) { const q = $('.dcf-q'), board = ctx.board(), asks = ctx.asks(); let html = '';
    if (now === 'ask') { const sec = f.seconds || 30; html = `<div class="dcf-w"><h2>${esc(tr('filmAskTitle'))}</h2>${sayBox(tr('filmAskHint'), 'start')}<div class="dcf-opts"><span>${esc(tr('filmPresetShorts'))}</span>${[30, 45, 60].map(value => `<button class="dcf-opt${value === sec ? ' is-on' : ''}" data-dcf-sec="${value}">${esc(tr('filmSeconds', { n: value }))}</button>`).join('')}</div>${aiLine()}</div>`; }
    else if (now === 'writing') html = `<div class="dcf-w"><h2 class="dcf-shine">${esc(tr(asks.running[0]?.status === 'checking' ? 'filmChecking' : board.nodes.length ? 'filmRewriting' : 'filmWriting'))}</h2><p class="dcf-sub">${esc(board.nodes.length ? f.sentWords || '' : asks.running[0]?.text || '')}</p></div>`;
    else if (now === 'story') { const p = parts(); html = `<div class="dcf-w"><p class="dcf-kicker">${esc(tr('filmStepStory'))}</p><h2>${esc(p.title?.title || board.name || '')}</h2><p class="dcf-story">${esc(p.title?.text || '')}</p>`
      + (p.cutLines.length ? `<details class="dcf-cuts"${f.cutsOpen ? ' open' : ''}><summary>${esc(tr('filmCuts', { n: p.cutLines.length }))}${p.total ? ' · ' + esc(tr('filmAbout', { n: p.total })) : ''}</summary><ol>${p.cutLines.map(row => `<li>${esc(row.text)}</li>`).join('')}</ol></details>` : '')
      + (f.words === 'story' ? sayBox(tr('filmStoryChange'), 'say') : `<div class="dcf-btns dcf-mid">${pill('to-materials', tr('filmStoryOk'), 'is-go')}${pill('words-story', tr('filmStoryNo'))}</div>`) + '</div>'; }
    else if (now === 'materials') { const p = parts(), change = f.changes || [];
      const line = (label, body) => body ? `<div class="dcf-ln"><span>${esc(label)}</span><div>${body}</div></div>` : '';
      const chip = (item, cls = '', face = null) => `<button class="dcf-wd${cls}" data-dcf-thing="${esc(item.name || item.short.slice(0, 24))}" title="${esc(item.text)}">${face ? `<img src="${esc(face.thumb || face.url)}" alt="">` : ''}${item.name ? `<b>${esc(item.name)}</b>` : ''}${item.short ? `<i>${esc(item.short)}</i>` : ''}</button>`;
      const faceOf = item => { const node = p.people.find(row => [row.title, row.name].some(value => value && item.name && (value.includes(item.name) || item.name.includes(value)))) || (p.people.length === 1 && p.who[0] === item ? p.people[0] : null); return node ? ctx.media(node) : null; };
      const shown = new Set(), who = p.who.length ? p.who.map(item => { const face = faceOf(item), first = face && !shown.has(face.url); if (first) shown.add(face.url); return chip(item, first ? ' dcf-person' : '', first ? face : null); }).join('') : p.people.map(node => chip({ name: node.title || '', short: '', text: '' }, ' dcf-person', ctx.media(node))).join('');
      html = `<div class="dcf-w dcf-mat"><p class="dcf-kicker">${esc(tr('filmStepMaterials'))}</p>${line(tr('filmWho', { n: p.people.length }), who)}${line(tr('filmWhere'), p.where.map(item => chip(item, ' dcf-place')).join(''))}${line(tr('filmWith', { n: p.things.length }), p.things.map(item => chip(item)).join(''))}`
        + (f.thing ? `<div class="dcf-edit"><span>${esc(f.thing)}</span>${sayBox(tr('filmThingHow'), 'thing')}</div>` : '')
        + (change.length ? `<div class="dcf-changes">${change.map((row, index) => `<span>${esc(row.name)}: ${esc(row.text)}<button data-dcf-drop="${index}" aria-label="x">×</button></span>`).join('')}</div>` : '')
        + `<div class="dcf-btns dcf-foot">${change.length ? pill('send-changes', tr('filmSendChanges', { n: change.length }), 'is-go') : pill('approve', tr('filmMaterialsOk'), 'is-go')}${pill('to-story', tr('filmBackStory'))}<small>${esc(tr('filmMaterialsHint'))}</small></div></div>`; }
    else if (now === 'drawing' || now === 'looks') { const drawn = board.nodes.filter(node => node.kind === 'image' && live(node) && /·\s*(?:안|look)\s*[A-Z]\s*$/i.test(node.title || '') && !/^\s*\(/.test(node.title || '')), placeOf = node => (node.title || '').replace(/\s*·\s*(?:안|look)\s*[A-Z]\s*$/i, '').replace(/^(?:장소|Place)\s*·\s*/i, ''), all = now === 'looks' ? ctx.looks() : drawn.filter(node => ctx.media(node)), places = [...new Set(all.map(placeOf))].filter(name => now !== 'looks' || all.filter(node => placeOf(node) === name).length > 1), looks = all.filter(node => placeOf(node) === (now === 'looks' ? places[0] : places.at(-1)));
      html = `<div class="dcf-w"><p class="dcf-kicker">${esc(tr('filmStepMaterials'))}</p><h2 class="${now === 'drawing' ? 'dcf-shine' : ''}">${esc(now === 'looks' ? (places[0] ? tr('filmLooksTitleOf', { t: places[0] }) : tr('filmLooksTitle')) : tr('filmDrawing'))}</h2><div class="dcf-three">${looks.map(node => `<button ${now === 'looks' ? `data-dcf-look="${esc(node.id)}"` : 'disabled'}><img src="${esc(ctx.media(node).url)}" alt=""><span>${esc(/([A-Z])\s*$/i.exec(node.title || '')?.[1] || '')}</span></button>`).join('')}${now === 'drawing' ? Array.from({ length: Math.max(0, 3 - looks.length) }, () => '<button disabled class="is-wait"></button>').join('') : ''}</div>${now === 'looks' ? `<p class="dcf-sub">${esc(tr('filmLooksSub'))}</p>${sayBox(tr('filmLooksHint'), 'say')}` : `<p class="dcf-sub">${esc(tr('filmDrawingSub'))}</p>${(now => now ? `<p class="dcf-sub dcf-doing">${esc(now.text || '')}${now.since ? `<time data-dcf-clock="${esc(now.since)}"></time>` : ''}</p>` : '')(doing())}`}</div>`; }
    else if (now === 'idle') { const last = [...(asks.items || [])].sort((a, b) => String(a.at).localeCompare(String(b.at))).at(-1); html = `<div class="dcf-w"><p class="dcf-kicker">AI</p><p class="dcf-story">${esc(last?.say || last?.error || tr('filmIdle'))}</p>${sayBox(tr('filmReply'), 'say')}</div>`; }
    html += `<div class="dcf-corner"><button data-dcf="boards">${esc(board.name || tr('canvas'))}</button><button data-dcf="board">${esc(tr('filmBoard'))}</button></div>`;
    const typing = q.contains(root.ownerDocument.activeElement) && root.ownerDocument.activeElement.matches('input');
    const was = (q.dataset.phase || '').split('|')[0]; if (f.leaving) return;
    if (was && was !== now && q.dataset.html !== html && q.firstElementChild?.classList.contains('dcf-w')) { f.leaving = true; q.firstElementChild.classList.add('is-leaving'); setTimeout(() => { f.leaving = false; if (!root) return; q.dataset.phase = ''; f.key = ''; render(root); }, 230); return; }
    if (q.dataset.html !== html && !(typing && q.dataset.phase === now + '|' + (f.thing || '') + '|' + (f.words || ''))) { q.innerHTML = html; q.dataset.html = html; q.dataset.phase = now + '|' + (f.thing || '') + '|' + (f.words || ''); q.querySelector('.dcf-edit input, .dcf-w > .dcf-inp input')?.focus(); } }
  function preClick(target) { const board = ctx.board(), words = name => (root.querySelector(`[data-dcf-words="${name}"]`)?.value || '').trim(), again = () => { f.key = ''; render(root); };
    const sec = target.closest('[data-dcf-sec]'); if (sec) { f.seconds = Number(sec.dataset.dcfSec); return again(); }
    const look = target.closest('[data-dcf-look]'); if (look) { const box = look.getBoundingClientRect(), shown = ctx.media(ctx.byId(look.dataset.dcfLook)); f.fly = { x: box.left, y: box.top, w: box.width, h: box.height, url: shown?.url || '', at: Date.now(), go: true }; void ctx.chooseLook(look.dataset.dcfLook); return true; }
    const thing = target.closest('[data-dcf-thing]'); if (thing) { f.thing = thing.dataset.dcfThing; return again(); }
    const drop = target.closest('[data-dcf-drop]'); if (drop) { f.changes.splice(Number(drop.dataset.dcfDrop), 1); return again(); }
    const name = target.closest('[data-dcf]')?.dataset.dcf; if (!name) return false;
    if (name === 'start') { const text = words('start'); if (text) void ctx.start(text, f.seconds || 30).catch(ctx.report); return true; }
    if (name === 'to-materials') { f.pre = 'materials'; f.words = ''; return again(); } if (name === 'to-story') { f.pre = 'story'; f.thing = ''; return again(); }
    if (name === 'words-story') { f.words = 'story'; return again(); }
    if (name === 'thing') { const text = words('thing'); if (text) { f.changes = [...(f.changes || []), { name: f.thing, text }]; f.thing = ''; } return again(); }
    if (name === 'send-changes') { const said = f.changes.map(row => `${row.name}: ${row.text}`).join(' / '), text = tr('filmChangesText', { list: said }); f.sentWords = said; f.changes = []; f.thing = ''; void ctx.ask(text, []).catch(ctx.report); return true; }
    if (name === 'approve') { f.pre = ''; void ctx.approve().catch(ctx.report); return true; }
    if (name === 'say') { const text = words('say'); if (text) { f.words = ''; f.sentWords = text; void ctx.ask(text, []).catch(ctx.report); } return true; }
    return false; }

  // The other canvases: a plain list over the film, newest first; the one open is marked. (Renaming and the trash stay on the board.)
  // The canvases as a shelf of films: each one its poster (its film plays under the pointer), a lit empty frame for a new one.
  function paintList() { const el = $('.dcf-list'); if (!el) return; el.hidden = !f.list; if (!f.list) { el.innerHTML = ''; f.listKey = ''; f.naming = false; f.bin = null; return; } const now = ctx.board()?.id, day = value => { const d = new Date(value); return Number.isFinite(d.getTime()) ? d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : ''; };
    const list = [...ctx.boardList()].sort((x, y) => String(y.updatedAt || '').localeCompare(String(x.updatedAt || '')));
    const key = JSON.stringify([now, f.naming, f.bin, list.map(row => [row.id, f.naming ? '' : row.name, row.updatedAt, row.cover, row.film])]); if (key === f.listKey) return; f.listKey = key;
    const card = (row, index) => { const cover = ctx.coverOf(row), film = ctx.filmOf(row), mine = row.id === now;
      return `<div class="dcf-card${mine ? ' is-now' : ''}" style="--i:${Math.min(index + 1, 12)}"><button class="dcf-poster" data-dcf-open="${esc(row.id)}"${film ? ` data-dcf-film="${esc(film)}"` : ''} aria-label="${esc(row.name || tr('canvas'))}"><span class="dcf-poster-name">${esc(row.name || tr('canvas'))}</span>${film ? `<video muted loop playsinline preload="metadata" src="${esc(film)}#t=1.5"></video>` : cover ? `<img src="${esc(cover)}" alt="" loading="lazy" draggable="false" onerror="this.remove()">` : ''}</button>`
        + (mine && f.naming ? `<input class="dcf-name" data-dcf-name value="${esc(row.name || '')}" maxlength="120">` : `<b>${esc(row.name || tr('canvas'))}</b>`)
        + `<i>${esc(day(row.updatedAt))}</i><span class="dcf-card-acts">${mine ? `<button data-dcf="list-name">${esc(tr('filmListRename'))}</button>` : ''}<button data-dcf-bin="${esc(row.id)}">${esc(tr('filmListBin'))}</button></span></div>`; };
    const bin = f.bin ? `<div class="dcf-bin">${f.bin.length ? f.bin.map(row => `<p><b>${esc(row.name || tr('canvas'))}</b><button data-dcf-restore="${esc(row.key || row.id)}">${esc(tr('filmListRestore'))}</button></p>`).join('') : `<p>${esc(tr('filmListBinEmpty'))}</p>`}</div>` : '';
    el.innerHTML = `<div class="dcf-shelf-top"><span>${esc(tr('filmBoards'))}</span><button data-dcf="list-close" aria-label="${esc(tr('filmListClose'))}">×</button></div><div class="dcf-shelf"><div class="dcf-card is-new" style="--i:0"><button class="dcf-poster" data-dcf="list-new" aria-label="${esc(tr('filmListNew'))}"><span>＋</span></button><b>${esc(tr('filmListNew'))}</b></div>${list.map(card).join('')}</div><div class="dcf-shelf-foot"><button data-dcf="list-bin">${esc(tr('filmListBinOpen'))}</button>${bin}</div>`;
    const input = el.querySelector('[data-dcf-name]'); if (input) { input.focus(); input.select(); } }
  // Which AI works on the film: said in small words, changed in place.
  const aiLine = () => { const all = ctx.ais(), on = all.find(row => row.on); if (!all.length && !f.aiAsked) { f.aiAsked = true; void Promise.resolve(ctx.loadAis()).then(() => { f.key = ''; if (root) render(root); }, () => {}); } if (!on) return ''; return `<div class="dcf-ai"><button data-dcf="ai">${esc(on.name)}</button>${f.aiOpen ? `<div class="dcf-ais"><p>${[...new Set(all.map(row => row.p))].map(who => `<button data-dcf-who="${esc(who)}" class="${who === (f.aiWho || on.p) ? 'is-on' : ''}">${esc(all.find(row => row.p === who).name.split(' · ')[0])}</button>`).join('')}</p>${all.filter(row => row.p === (f.aiWho || on.p)).map(row => `<button data-dcf-ai="${esc(row.p + '|' + row.m)}" class="${row.on ? 'is-on' : ''}">${esc(row.name.split(' · ').slice(1).join(' · '))}</button>`).join('')}</div>` : ''}</div>`; };

  function bind(element, signal) { root = element; f.key = ''; f.boardId = '';
    root.innerHTML = `<div class="dcf-amb"></div><div class="dcf-left"></div><div class="dcf-film"><video playsinline preload="auto"></video><video playsinline preload="auto"></video><div class="dcf-ring" hidden></div></div><div class="dcf-note" hidden></div><div class="dcf-under"><button data-dcf="board">${esc(tr('filmBoard'))}</button></div><div class="dcf-tip" hidden></div><div class="dcf-q" hidden></div><div class="dcf-list" hidden></div>`
      + `<div class="dcf-tl"><button class="dcf-pp" data-dcf="pp">▶</button><div class="dcf-line"><div class="dcf-segs"></div><div class="dcf-pins"></div><div class="dcf-head"></div></div><span class="dcf-time"></span></div>`;
    [act, oth] = root.querySelectorAll('video'); const options = { signal };
    for (const video of [act, oth]) video.addEventListener('loadedmetadata', () => { const row = rows().find(item => item.media?.url === video.dataset.url); if (row && Number.isFinite(video.duration) && Math.abs((f.lens[row.media.key] || 0) - video.duration) > .05) { f.lens[row.media.key] = video.duration; f.key = ''; render(root); } }, options);
    root.addEventListener('click', event => { const target = event.target, list = rows();
      const aiPick = target.closest('[data-dcf-ai]'); if (aiPick) { const [who, model] = aiPick.dataset.dcfAi.split('|'); ctx.pickAi(who, model); f.aiOpen = false; f.key = ''; const left = $('.dcf-left'); if (left) left._html = ''; return render(root); }
      const aiWho = target.closest('[data-dcf-who]'); if (aiWho) { f.aiWho = aiWho.dataset.dcfWho; f.key = ''; const left = $('.dcf-left'); if (left) left._html = ''; return render(root); }
      if (target.closest('[data-dcf="ai"]')) { f.aiOpen = !f.aiOpen; f.aiWho = ''; f.key = ''; return render(root); } if (f.aiOpen && !target.closest('.dcf-ai')) { f.aiOpen = false; f.key = ''; render(root); }
      if (target.closest('.dcf-list')) { const again = () => { f.listKey = ''; paintList(); }, shut = () => { f.list = false; paintList(); }, act = target.closest('[data-dcf]')?.dataset.dcf, bin = target.closest('[data-dcf-bin]'), back = target.closest('[data-dcf-restore]'), open = target.closest('[data-dcf-open]');
        if (target.closest('[data-dcf-name]')) return;
        if (bin) { void Promise.resolve(ctx.trashBoard(bin.dataset.dcfBin)).then(() => ctx.loadBoards()).then(async () => { if (f.bin) f.bin = await ctx.trashList(); again(); }, ctx.report); return; }
        if (back) { void ctx.restoreBoard(back.dataset.dcfRestore).then(async () => { f.bin = await ctx.trashList(); again(); }, ctx.report); return; }
        if (act === 'list-name') { f.naming = !f.naming; return again(); }
        if (act === 'list-bin') { if (f.bin) { f.bin = null; return again(); } void ctx.trashList().then(rows => { f.bin = rows; again(); }, ctx.report); return; }
        if (act === 'list-new') { shut(); void Promise.resolve(ctx.newBoard()).catch(ctx.report); return; }
        if (open) { shut(); if (open.dataset.dcfOpen !== ctx.board()?.id) void Promise.resolve(ctx.openBoard(open.dataset.dcfOpen)).catch(ctx.report); return; }
        if (act === 'list-close' || !target.closest('.dcf-card, .dcf-shelf-foot')) shut(); return; }
      if (target.closest('.dcf-q') && !target.closest('.dcf-corner') && preClick(target) !== false) return;
      const pinEl = target.closest('[data-dcf-pin]'); if (pinEl) return openPin(f.shown[Number(pinEl.dataset.dcfPin)]);
      const chip = target.closest('[data-dcf-chip]'); if (chip) return void send(chip.textContent);
      const back = target.closest('[data-dcf-back]'); if (back) { f.peek = null; closeNote(); return void ctx.take(back.dataset.dcfBack); }
      const name = target.closest('[data-dcf]')?.dataset.dcf, pin = f.open;
      if (name === 'more') { target.closest('.dcf-said')?.classList.toggle('is-open'); return; } if (name === 'pp') return play(!f.playing); if (name === 'board') { f.on = false; remember('board'); play(false); return ctx.paint(); } if (name === 'boards') { play(false); f.list = true; paintList(); void ctx.loadBoards().then(paintList, () => {}); return; }
      const cutEl = target.closest('[data-dcf-cut]'); if (cutEl) { const row = list[Number(cutEl.dataset.dcfCut)]; if (!row?.made) return; closeNote(); f.ended = false; const mark = marks(list).find(item => item.node.id === row.node.id); return mark && cutEl.classList.contains('is-here') ? openPin(mark) : seek(row.at + .01); }
      if (name === 'next') { const todo = marks(list); return openPin(todo.find(item => item.g > f.g + .3) || todo[0]); }
      if (name === 'send') return void send($('[data-dcf-say]')?.value);
      if (name === 'tell') { const text = (root.querySelector('[data-dcf-words="tell"]')?.value || '').trim(); if (!text) return; f.told = text; f.toldAt = Date.now(); const box = $('.dcf-left'); if (box) box._html = ''; void ctx.ask(text, []).catch(error => { f.told = ''; ctx.report(error); }); return paintLeft(); }
      if (name === 'again' && pin) { void ctx.again(pin.node.id); return; } if (name === 'ok' && pin) { closeNote(); void ctx.pass(pin.node.id); return; }
      if (name === 'story' && pin) { closeNote(); void ctx.ask(tr('filmStoryText', { title: pin.node.title || '' }), [pin.node.id]).catch(ctx.report); return; }
      const line = target.closest('.dcf-line'); if (line) { const box = line.getBoundingClientRect(); closeNote(); return seek((event.clientX - box.left) / box.width * total(list)); }
      const film = target.closest('.dcf-film'); if (film && list[f.cur]?.made) { const box = film.getBoundingClientRect(); f.pins = f.pins.filter(item => item.sent); play(false);
        const made = { node: list[f.cur].node, g: f.g, x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height, text: '' }; f.pins.push(made); paintLine(); return openPin(made); }
      if (!target.closest('.dcf-note,.dcf-left,.dcf-tl') && f.open) { f.pins = f.pins.filter(item => item.sent); closeNote(); paintLine(); } }, options);
    root.addEventListener('keydown', event => { if (event.target.matches('[data-dcf-say]') && event.key === 'Enter') { event.preventDefault(); void send(event.target.value); } else if (event.target.matches('[data-dcf-name]') && (event.key === 'Enter' || event.key === 'Escape')) { event.preventDefault(); f.naming = false; f.listKey = ''; paintList(); } else if (event.target.matches('[data-dcf-words]') && event.key === 'Enter' && !event.isComposing) { event.preventDefault(); event.target.parentElement.querySelector('button').click(); } }, options);
    root.addEventListener('toggle', event => { if (event.target.matches?.('.dcf-cuts')) f.cutsOpen = event.target.open; }, { ...options, capture: true });
    root.addEventListener('pointerdown', event => { const hold = event.target.closest('[data-dcf-peek]'); if (hold) peek(hold.dataset.dcfPeek); }, options);
    for (const type of ['pointerup', 'pointercancel', 'pointerleave']) root.addEventListener(type, () => { if (f.peek) peek(''); }, options);
    { const timer = setInterval(tickClocks, 1000); signal?.addEventListener('abort', () => clearInterval(timer)); }
    root.addEventListener('pointermove', hover, options); root.addEventListener('pointerleave', () => hover(null), options);
    root.addEventListener('input', event => { if (event.target.matches('[data-dcf-name]')) { ctx.rename(event.target.value); f.key = ''; } }, options);
    root.addEventListener('mouseover', event => { const poster = event.target.closest?.('[data-dcf-film]'); const video = poster?.querySelector('video'); if (video?.paused) void video.play().catch(() => {}); }, options);
    root.addEventListener('mouseout', event => { const poster = event.target.closest?.('[data-dcf-film]'); if (poster && !poster.contains(event.relatedTarget)) poster.querySelector('video')?.pause(); }, options);
    root.addEventListener('wheel', event => { const shelf = event.target.closest('.dcf-shelf'); if (shelf) { event.preventDefault(); shelf.scrollLeft += event.deltaY + event.deltaX; return; } if (!event.target.closest('.dcf-film')) return; event.preventDefault(); play(false); closeNote(); seek(f.g + Math.sign(event.deltaY) * FRAME); }, { ...options, passive: false });
    // (The film is sized to the room it has: sized again whenever that room changes.)
    const watch = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { if (root && f.on) render(root); }) : null; watch?.observe(root);
    signal.addEventListener('abort', () => { watch?.disconnect(); cancelAnimationFrame(f.raf); f.playing = false; root = null; }); }
  function key(event) { if (event.target.closest?.('input,textarea,select')) return; if (event.key === ' ') { event.preventDefault(); play(!f.playing); } else if (event.key === 'Escape') { f.pins = f.pins.filter(item => item.sent); closeNote(); paintLine(); }
    else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') { event.preventDefault(); play(false); closeNote(); seek(f.g + (event.key === 'ArrowRight' ? FRAME : -FRAME)); } }
  function render(element) { if (!root || element !== root) return; const board = ctx.board(); if (!board) { root.hidden = true; return; }
    if (board.id !== f.boardId) { f.boardId = board.id; Object.assign(f, { g: 0, cur: -1, playing: false, pins: [], open: null, peek: null, key: '', pre: '', thing: '', words: '', changes: [], cutsOpen: false }); const saved = prefs()[board.id], want = ctx.wanted?.(), film = rows().some(row => row.made) || !board.nodes.length || board.preset?.id === 'shorts';
      /* (The page asked for — Director › Film or › Canvas — decides; but Director opens on Film, and a canvas with cards and no cut made
         yet opened on an empty film: it opens on its cards, and the address follows. A new, empty canvas is asked for its film here.) */
      f.on = want === 'canvas' ? false : want === 'film' ? film : saved ? saved === 'film' : film; for (const video of [act, oth]) { video.pause(); video.removeAttribute('src'); delete video.dataset.url; video.classList.remove('is-on'); } }
    root.hidden = !f.on; if (!f.on) { if (f.playing) play(false); return; }
    const now = phase(), q = $('.dcf-q'); root.classList.toggle('is-pre', now !== 'film'); q.hidden = now === 'film';
    if (now !== 'film') { if (f.playing) play(false); closeNote(); f.key = ''; return paintPre(now); }
    const list = rows(), busy = ctx.busy(), key = JSON.stringify([board.name, root.clientWidth, root.clientHeight, busy, list.map(row => [row.node.id, row.media?.key, row.seconds, ctx.working(row.node), row.value?.check?.ok, row.value?.check?.by, ctx.outdated(row.node).length, ctx.takesOf(row.node).length]), f.pins.length]);
    if (key === f.key) return; f.key = key;
    // A cut made again is a new file: what was said about the old one has been answered.
    f.pins = f.pins.filter(pin => { const now = ctx.byId(pin.node.id); return now && (!pin.sent || ctx.media(now)?.key === (pin.madeKey ||= ctx.media(now)?.key)); }); if (f.open && !f.open.ai && !f.pins.includes(f.open)) closeNote(); else if (!f.open) { const ring = $('.dcf-ring'); if (ring) ring.hidden = true; }
    size(list); paintLeft(); paintLine(); const place = board.nodes.find(node => node.kind === 'image' && live(node) && /^(장소|Place)/i.test(node.title || '') && ctx.media(node)) || lookCards().find(node => ctx.media(node)) || list.flatMap(row => board.wires.filter(wire => wire.to === row.node.id).map(wire => ctx.byId(wire.from))).find(node => node?.kind === 'image' && live(node) && !node.prop && !node.worn && ctx.media(node)); $('.dcf-amb').style.backgroundImage = place ? `url("${ctx.media(place).thumb || ctx.media(place).url}")` : '';
    root.classList.toggle('is-empty', !list.some(row => row.made)); $('.dcf-film').style.backgroundImage = !list.some(row => row.made) && (f.fly?.url || place) ? `url("${f.fly?.url || ctx.media(place).url}")` : '';
    if (f.fly?.go) { f.fly.go = false; const box = $('.dcf-film'), to = box.getBoundingClientRect(); if (to.width && box.animate) box.animate([{ transformOrigin: '0 0', transform: `translate(${(f.fly.x - to.left) / pageZoom()}px, ${(f.fly.y - to.top) / pageZoom()}px) scale(${f.fly.w / to.width}, ${f.fly.h / to.height})` }, { transformOrigin: '0 0', transform: 'none' }], { duration: 760, easing: 'cubic-bezier(.2,.7,.2,1)' }); }
    if (list.some(row => row.made)) { const row = list[f.cur]; if (f.cur < 0 || !row?.made || act.dataset.url !== (f.peek ? f.peek.media.url : row.media.url)) { f.cur = -1; seek(f.g, true); } }
    if (f.open) paintNote(); draw(); }
  return { bind, render, key, on: () => f.on, open: () => { f.on = true; f.key = ''; remember('film'); },
    showCards: () => { f.on = false; play(false); } };
}
