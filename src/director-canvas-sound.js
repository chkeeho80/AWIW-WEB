// The sound of a joined film, laid out under the canvas: a panel fixed to the bottom of the screen (like an editor's timeline),
// opened from the joining card or the stage bar. It shows the cuts on one clock and four layers of sound under them — what
// is said and done in each cut, the air of each scene, the music over its stretch, and how loud the music and air are as it
// goes (lowered under the lines) — and keeps what is changed here on the joining card ("sound"), where joining reads it.
// Everything is placed by cut, not by second: a cut made again moves its sound with it.
const LEVELS = { talk: 0, amb: -18, music: -14, duck: 8 };
const SEAM = 0.5, SNAP = 0.4, DOWN = 0.3, UP = 0.6;
const HEIGHT_KEY = 'awiw.canvas.soundHeight';
const spokenIn = text => /["“”「『][^"“”」』]{2,}["”」』]/.test(text || '');
const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
const round = value => Math.round(value * 10) / 10;   // (as the canvas keeps it)
// The same sound whatever order its fields were written in.
const sorted = value => JSON.stringify(value, (key, item) => item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))) : item);

export function createSoundPanel(ctx) {
  const { tr, esc } = ctx;
  const s = { id: null, pps: 0, fit: true, pick: null, drag: null, height: 360, audio: null, now: null };
  try { const saved = Number(globalThis.localStorage?.getItem(HEIGHT_KEY)); if (saved >= 180 && saved <= 900) s.height = saved; } catch { /* the default height */ }
  let holder = null;

  const join = () => s.id ? ctx.byId(s.id) : null;
  // The cuts the joining card joins, in the order they play (as the joining does: the videos wired into it, ambience cards left out).
  function cuts(card = join()) { const board = ctx.board(); if (!card || !board) return [];
    return board.wires.filter(wire => wire.to === card.id).map(wire => ctx.byId(wire.from)).filter(node => node?.kind === 'video' && node.ambience !== true && !ctx.result(node)?.earlier); }
  // Where each cut plays: exactly as the last joining laid it out when the cuts are the same, else as near as can be told now.
  // (A cut whose kept length or skipped start was changed since is told anew, from the length its file was found to have then.)
  function spans(card, list) { const made = ctx.result(card)?.spans, cut = node => (Array.isArray(made) ? made : []).find(row => row.id === node.id), kept = (row, node) => row && (Number(row.keep) || 0) === (Number(node.keep) || 0) && (row.skip ?? null) === (Number.isInteger(node.skip) ? node.skip : null);
    const same = Array.isArray(made) && made.length === list.length && made.every((row, index) => row.id === list[index].id && kept(row, list[index]));
    if (same) return made.map((row, index) => ({ ...row, node: list[index] }));
    let at = 0; return list.map(node => { const value = ctx.result(node), old = cut(node), length = old ? old.before + old.seconds + old.after : Number(value?.seconds) || Number(node.seconds) || 5, before = (Number.isInteger(node.skip) ? node.skip : Number(value?.lead) || 0) / 24,
      seconds = Number(node.keep) > 0 ? Math.min(node.keep, Math.max(0.5, length - before)) : Math.max(0.5, length - before), row = { id: node.id, node, at, seconds, before, after: Math.max(0, length + (old ? 0 : 0.2) - before - seconds), guess: true }; at += seconds; return row; }); }
  const plan = card => { const sound = card.sound || {}; return { ...sound, levels: { ...LEVELS, ...(sound.levels || {}) } }; };
  function save(card, next) { card.sound = next; ctx.touch(); render(); ctx.paint(); }
  const total = rows => rows.length ? rows.at(-1).at + rows.at(-1).seconds : 0;
  const indexOf = (rows, id) => rows.findIndex(row => row.id === id);
  // A place on the clock as a cut and how far into it; the clock place of a cut and how far into it.
  const at = (rows, id, into = 0) => { const row = rows[indexOf(rows, id)]; return row ? row.at + Math.min(into, row.seconds) : null; };
  function place(rows, seconds) { const all = [...rows.map(row => row.at), total(rows)], near = all.reduce((best, edge) => Math.abs(edge - seconds) < Math.abs(best - seconds) ? edge : best, all[0]); if (Math.abs(near - seconds) <= SNAP) seconds = near;
    let index = rows.findIndex(row => seconds >= row.at && seconds < row.at + row.seconds); if (index < 0) index = seconds <= 0 ? 0 : rows.length - 1;
    return { id: rows[index].id, into: round(Math.max(0, seconds - rows[index].at)), seconds }; }
  function musicSpan(rows, music) { const from = at(rows, music.from, music.fromAt || 0), last = rows[indexOf(rows, music.to)]; if (from === null || !last) return null;
    const to = Number.isFinite(music.toAt) ? last.at + Math.min(music.toAt, last.seconds) : last.at + last.seconds; return to > from ? { from, to } : null; }
  function bedSpan(rows, bed) { const a = indexOf(rows, bed.from), b = indexOf(rows, bed.to); return a >= 0 && b >= a ? { from: rows[a].at, to: rows[b].at + rows[b].seconds, a, b } : null; }
  const talks = rows => rows.filter(row => spokenIn(row.node.prompt) && row.node.mute !== true).map(row => ({ from: row.at, to: row.at + row.seconds }));
  const duckAt = (spansOf, t) => spansOf.reduce((most, row) => Math.max(most, Math.min(Math.max(0, Math.min(1, (t - (row.from - DOWN)) / DOWN)), Math.max(0, Math.min(1, (row.to + UP - t) / UP)))), 0);

  function open(id) { s.id = id; s.pick = null; s.fit = true; stop(); render(); ctx.paint(); }
  function close() { s.last = s.id; s.id = null; stop(); render(); ctx.paint(); }
  function stop() { if (s.audio) { s.audio.pause(); s.audio = null; } s.now = null; }

  function render(target = holder) { holder = target || holder; const el = holder; if (!el) return; const card = join();
    // Closed, the panel leaves a small tab at the bottom of the screen (on a canvas with a joining card) to bring it back.
    if (!card) { const back = ctx.defaultJoin?.(); el.classList.toggle('is-tab', Boolean(back)); el.style.height = ''; el.hidden = !back;
      el.innerHTML = back ? `<button type="button" class="dcs-tab" data-snd="reopen" data-value="${esc(back.id)}">♪ ${esc(tr('soundTabOpen', { name: back.title || tr('video') }))}</button>` : ''; return; }
    el.classList.remove('is-tab');
    const rows = spans(card, cuts(card)), sum = total(rows), sound = plan(card), board = ctx.board();
    // (The width left for the clock leaves out the labels, the gutters and the scroll bar: the last cut's end stays in reach.)
    el.hidden = false; el.style.height = s.height + 'px';
    const width = Math.max(320, (el.clientWidth || 1200) - 176); if (s.fit || !s.pps) s.pps = sum ? Math.max(6, width / sum) : 20; const px = seconds => (seconds * s.pps).toFixed(1) + 'px', track = sum * s.pps;
    const ambience = board.nodes.filter(node => node.kind === 'video' && node.ambience === true && !ctx.result(node)?.earlier), songs = board.nodes.filter(node => node.kind === 'audio' && node.mode === 'music' && ctx.media(node));
    const music = sound.music && musicSpan(rows, sound.music), joined = ctx.media(card), stale = joined && sorted(ctx.result(card)?.sound || null) !== sorted(card.sound || null);
    // Ruler: a mark every 5 or 10 seconds, as wide as reads.
    const step = s.pps * 5 >= 60 ? 5 : s.pps * 10 >= 60 ? 10 : 30; let ruler = ''; for (let t = 0; t <= sum + 0.01; t += step) ruler += `<span class="dcs-tick" style="left:${px(t)}">${clock(t)}</span>`;
    const cutsLane = rows.map((row, index) => `<button type="button" class="dcs-cut${spokenIn(row.node.prompt) ? ' is-talk' : ''}${ctx.media(row.node) ? '' : ' is-empty'}" data-snd="go" data-value="${esc(row.id)}" style="left:${px(row.at)};width:${px(row.seconds)}" title="${esc((row.node.title || '') + ' · ' + row.seconds.toFixed(1) + tr('soundSec'))}"><b>${esc((row.node.title || String(index + 1)).split(' ')[0])}</b><i>${esc((row.node.title || '').split(' ').slice(1).join(' '))}</i></button>`).join('');
    const seams = rows.slice(1).map((row, index) => { const before = rows[index], j = row.before >= 0.3, l = before.after >= 0.3, way = sound.seams?.[row.id] || '';
      return `<button type="button" class="dcs-seam${way ? ' is-' + way : ''}${j || l ? '' : ' is-off'}" data-snd="seam" data-value="${esc(row.id)}" style="left:${px(row.at)}" title="${esc(j || l ? tr('soundSeamHint', { j: j ? row.before.toFixed(1) : '0', l: l ? before.after.toFixed(1) : '0' }) : tr('soundSeamNone'))}"${j || l ? '' : ' disabled'}>${way ? way.toUpperCase() : '·'}</button>`; }).join('');
    const talkLane = rows.map((row, index) => { const way = sound.seams?.[row.id], next = rows[index + 1] && sound.seams?.[rows[index + 1].id];
      return `<span class="dcs-blk is-talk${row.node.mute ? ' is-mute' : ''}" style="left:${px(row.at)};width:${px(row.seconds)}">${esc(row.node.mute ? tr('soundMuted') : spokenIn(row.node.prompt) ? tr('soundTalk') : tr('soundAction'))}</span>`
        + (way === 'j' ? `<span class="dcs-over" style="left:${px(row.at - Math.min(SEAM, row.before))};width:${px(Math.min(SEAM, row.before))}"></span>` : '') + (next === 'l' ? `<span class="dcs-over" style="left:${px(row.at + row.seconds)};width:${px(Math.min(SEAM, row.after))}"></span>` : ''); }).join('');
    const beds = (sound.beds || []).map((bed, index) => { const span = bedSpan(rows, bed); if (!span) return ''; const cardOf = ctx.byId(bed.cardId);
      return `<span class="dcs-blk is-amb${s.pick === 'bed' + index ? ' is-picked' : ''}${cardOf && ctx.media(cardOf) ? '' : ' is-empty'}" data-snd-drag="bed" data-value="${index}" style="left:${px(span.from)};width:${px(span.to - span.from)}"><span class="dcs-h is-l" data-edge="l"></span>${esc(bed.name || cardOf?.title || tr('soundAmb'))}${cardOf && !ctx.media(cardOf) ? ' · ' + esc(tr('soundNotMade')) : ''}<span class="dcs-h is-r" data-edge="r"></span></span>`; }).join('');
    const musicBlock = music ? (() => { const length = music.to - music.from, fi = Math.min(sound.music.fadeIn ?? 2, length / 2), fo = Math.min(sound.music.fadeOut ?? 3, length / 2), song = ctx.byId(sound.music.cardId);
      return `<span class="dcs-blk is-music${s.pick === 'music' ? ' is-picked' : ''}" data-snd-drag="music" style="left:${px(music.from)};width:${px(length)};--fi:${(fi / length * 100).toFixed(1)}%;--fo:${(fo / length * 100).toFixed(1)}%"><span class="dcs-h is-l" data-edge="l"></span>${esc(tr('soundMusicSpan', { name: song?.title || tr('soundMusic'), from: (ctx.byId(sound.music.from)?.title || '').split(' ')[0], to: (ctx.byId(sound.music.to)?.title || '').split(' ')[0], fi: fi.toFixed(1), fo: fo.toFixed(1) }))}<span class="dcs-h is-r" data-edge="r"></span></span>`; })() : '';
    // How loud the music (and, gentler, the air) is as the film goes: lowered while someone speaks.
    const spoken = talks(rows), W = Math.max(1, Math.round(track)), H = 44, y = db => (4 + Math.min(40, -db) / 40 * (H - 8)).toFixed(1); let line = '', air = '';
    if (sum) for (let i = 0; i <= 240; i += 1) { const t = sum * i / 240, d = sound.duck === false ? 0 : duckAt(spoken, t);
      let m = -40; if (music && t >= music.from && t <= music.to) { const fi = Math.min(sound.music.fadeIn ?? 2, (music.to - music.from) / 2), fo = Math.min(sound.music.fadeOut ?? 3, (music.to - music.from) / 2); m = sound.levels.music - d * sound.levels.duck; if (t < music.from + fi && fi > 0) m -= 26 * (1 - (t - music.from) / fi); if (t > music.to - fo && fo > 0) m -= 26 * (1 - (music.to - t) / fo); }
      const inBed = (sound.beds || []).some(bed => { const span = bedSpan(rows, bed); return span && t >= span.from && t <= span.to; }), a = inBed ? sound.levels.amb - d * sound.levels.duck * 0.6 : -40;
      line += `${(t / sum * W).toFixed(1)},${y(m)} `; air += `${(t / sum * W).toFixed(1)},${y(a)} `; }
    const curve = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><line x1="0" x2="${W}" y1="${y(-14)}" y2="${y(-14)}" class="dcs-guide"/><polyline points="${air}" class="dcs-air"/><polyline points="${line}" class="dcs-music"/></svg>`;
    const now = s.now !== null ? `<span class="dcs-now" style="left:${px(s.now)}"></span>` : '';
    const lane = (key, label, sub, body, cls = '', more = '') => `<div class="dcs-lab"><b>${esc(label)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}${more}</div><div class="dcs-lane is-${key} ${cls}" style="width:${track.toFixed(0)}px">${body}${now}</div>`;
    const addBed = ambience.length ? `<select class="dcs-add" data-snd-field="add-bed" title="${esc(tr('soundAddAmb'))}"><option value="">+</option>${ambience.map(node => `<option value="${esc(node.id)}">${esc(node.title || tr('soundAmb'))}</option>`).join('')}</select>` : '';
    const addMusic = songs.length && !music ? `<select class="dcs-add" data-snd-field="add-music" title="${esc(tr('soundAddMusic'))}"><option value="">+</option>${songs.map(node => `<option value="${esc(node.id)}">${esc(node.title || tr('soundMusic'))}</option>`).join('')}</select>` : '';
    const picked = s.pick === 'music' && music ? `<div class="dcs-pickbar"><b>${esc(tr('soundMusic'))}</b><label>${esc(tr('soundFadeIn'))}<input type="number" min="0" max="10" step="0.5" data-snd-field="fadeIn" value="${sound.music.fadeIn ?? 2}"></label><label>${esc(tr('soundFadeOut'))}<input type="number" min="0" max="10" step="0.5" data-snd-field="fadeOut" value="${sound.music.fadeOut ?? 3}"></label><label>${esc(tr('soundSongFrom'))}<input type="number" min="0" max="3600" step="0.5" data-snd-field="start" value="${sound.music.start || 0}"></label><button type="button" class="dcs-btn is-bad" data-snd="drop-music">${esc(tr('soundRemove'))}</button></div>`
      : /^bed\d+$/.test(s.pick || '') && sound.beds?.[Number(s.pick.slice(3))] ? `<div class="dcs-pickbar"><b>${esc(sound.beds[Number(s.pick.slice(3))].name || tr('soundAmb'))}</b><span>${esc(tr('soundBedHint'))}</span><button type="button" class="dcs-btn" data-snd="go" data-value="${esc(sound.beds[Number(s.pick.slice(3))].cardId)}">${esc(tr('soundShowCard'))}</button><button type="button" class="dcs-btn is-bad" data-snd="drop-bed" data-value="${s.pick.slice(3)}">${esc(tr('soundRemove'))}</button></div>` : '';
    const level = key => `<label class="dcs-level"><span>${esc(tr('soundLevel_' + key))}</span><input type="range" min="${key === 'duck' ? 0 : key === 'talk' ? -12 : -36}" max="${key === 'duck' ? 16 : key === 'talk' ? 6 : -4}" step="1" data-snd-field="level-${key}" value="${sound.levels[key]}"><em>${key === 'duck' ? '-' : ''}${sound.levels[key]} dB</em></label>`;
    el.innerHTML = `<div class="dcs-grip" data-snd-grip title="${esc(tr('soundResize'))}"></div>`
      + `<header class="dcs-head"><strong>${esc(tr('soundTitle', { name: card.title || tr('video') }))}</strong><span class="dcs-meta">${esc(tr('soundMeta', { cuts: rows.length, time: clock(sum), talk: spoken.length }))}${rows.some(row => row.guess) ? ' · ' + esc(tr('soundGuess')) : ''}</span>${stale ? `<span class="dcs-stale">${esc(tr('soundStale'))}</span>` : ''}`
      + `<span class="dcs-tools"><button type="button" class="dcs-btn" data-snd="play"${joined ? '' : ' disabled'}>${esc(s.audio ? tr('soundStop') : tr('soundPlay'))}</button><button type="button" class="dcs-btn${sound.duck === false ? '' : ' is-on'}" data-snd="duck">${esc(sound.duck === false ? tr('soundDuckOff') : tr('soundDuckOn'))}</button>${level('talk')}${level('amb')}${level('music')}${level('duck')}`
      + `<button type="button" class="dcs-btn" data-snd="zoom" data-value="out" title="${esc(tr('zoomOut'))}">−</button><button type="button" class="dcs-btn" data-snd="zoom" data-value="fit">${esc(tr('soundFit'))}</button><button type="button" class="dcs-btn" data-snd="zoom" data-value="in" title="${esc(tr('zoomIn'))}">+</button>`
      + `<button type="button" class="dcs-btn${stale || !joined ? ' is-primary' : ''}" data-snd="join">${esc(tr(joined ? 'soundRejoin' : 'soundJoin'))}</button><button type="button" class="dcs-btn" data-snd="close" aria-label="${esc(tr('close'))}">✕</button></span></header>`
      + (picked || `<div class="dcs-pickbar is-idle"><span>${esc(tr('soundPickHint'))}</span></div>`)
      + (rows.length ? `<div class="dcs-body" data-snd-body><div class="dcs-grid">${lane('ruler', '', '', ruler)}${lane('cuts', tr('soundCuts'), tr('soundCutsSub'), cutsLane)}${lane('seams', 'J / L', tr('soundSeamsSub'), seams)}${lane('talk', tr('soundTalkLane'), tr('soundTalkSub'), talkLane)}${lane('amb', tr('soundAmbLane'), tr('soundAmbSub'), beds, '', addBed)}${lane('music', tr('soundMusicLane'), tr('soundMusicSub'), musicBlock, '', addMusic)}${lane('curve', tr('soundCurveLane'), tr('soundCurveSub'), curve)}</div></div>`
        : `<p class="dcs-empty">${esc(tr('soundEmpty'))}</p>`);
    const body = el.querySelector('[data-snd-body]'); if (body && s.scroll) body.scrollLeft = s.scroll; }

  // What a press does.
  function act(name, value) { if (name === 'reopen') return open(value); const card = join(); if (!card) return; const rows = spans(card, cuts(card)), sound = plan(card);
    if (name === 'close') return close();
    if (name === 'go') return ctx.go(value);
    if (name === 'join') return ctx.make(card.id);
    if (name === 'duck') { const { duck, ...rest } = sound; return save(card, duck === false ? rest : { ...rest, duck: false }); }   // (kept the way the canvas keeps it: said only when off)
    if (name === 'zoom') { if (value === 'fit') s.fit = true; else { s.fit = false; s.pps = Math.max(2, Math.min(200, s.pps * (value === 'in' ? 1.5 : 1 / 1.5))); } return render(); }
    if (name === 'seam') { const index = indexOf(rows, value), row = rows[index], before = rows[index - 1]; if (!row || !before) return;
      const order = ['', ...(row.before >= 0.3 ? ['j'] : []), ...(before.after >= 0.3 ? ['l'] : [])], next = order[(order.indexOf(sound.seams?.[value] || '') + 1) % order.length], seams = { ...(sound.seams || {}) };
      if (next) seams[value] = next; else delete seams[value]; return save(card, { ...sound, seams }); }
    if (name === 'drop-music') { const { music, ...rest } = sound; s.pick = null; return save(card, rest); }
    if (name === 'drop-bed') { s.pick = null; return save(card, { ...sound, beds: (sound.beds || []).filter((_, index) => index !== Number(value)) }); }
    if (name === 'play') { if (s.audio) { stop(); return render(); } const file = ctx.media(card); if (!file) return; const audio = new Audio(file.url); s.audio = audio; s.now = 0;
      audio.addEventListener('timeupdate', () => { if (s.audio !== audio) return; s.now = audio.currentTime; for (const mark of holder?.querySelectorAll('.dcs-now') || []) mark.style.left = (s.now * s.pps).toFixed(1) + 'px'; });
      audio.addEventListener('ended', () => { if (s.audio === audio) { stop(); render(); } }); void audio.play().catch(() => { stop(); render(); }); return render(); } }
  function field(name, value) { const card = join(); if (!card) return; const rows = spans(card, cuts(card)), sound = plan(card);
    if (name.startsWith('level-')) { const key = name.slice(6); return save(card, { ...sound, levels: { ...sound.levels, [key]: Number(value) } }); }
    if (['fadeIn', 'fadeOut', 'start'].includes(name) && sound.music) return save(card, { ...sound, music: { ...sound.music, [name]: Math.max(0, Number(value) || 0) } });
    // A bed put down lies under the first stretch of cuts no other bed lies under (the whole film when every cut has one).
    if (name === 'add-bed' && value && rows.length) { const node = ctx.byId(value), covered = rows.map(() => false);
      for (const bed of sound.beds || []) { const span = bedSpan(rows, bed); if (span) for (let i = span.a; i <= span.b; i += 1) covered[i] = true; }
      let a = covered.indexOf(false), b = a; if (a < 0) { a = 0; b = rows.length - 1; } else while (b + 1 < rows.length && !covered[b + 1]) b += 1;
      s.pick = 'bed' + (sound.beds || []).length; return save(card, { ...sound, beds: [...(sound.beds || []), { cardId: value, from: rows[a].id, to: rows[b].id, name: (node?.title || '').replace(/^[^·]*·\s*/, '') }] }); }
    if (name === 'add-music' && value && rows.length) { s.pick = 'music'; return save(card, { ...sound, music: { cardId: value, from: rows[0].id, fromAt: 0, to: rows.at(-1).id, fadeIn: 2, fadeOut: 3, start: 0 } }); } }

  // Dragging: the music moved or stretched (to a cut's edge when near one), a bed's ends moved from cut to cut, the panel's height.
  function down(event) { const grip = event.target.closest('[data-snd-grip]');
    if (grip) { s.drag = { kind: 'grip', y: event.clientY, height: s.height }; event.preventDefault(); return; }
    const block = event.target.closest('[data-snd-drag]'); if (!block) return; const card = join(); if (!card) return;
    const rows = spans(card, cuts(card)), sound = plan(card), kind = block.dataset.sndDrag, edge = event.target.dataset.edge || 'm';
    const span = kind === 'music' ? musicSpan(rows, sound.music) : bedSpan(rows, sound.beds[Number(block.dataset.value)]); if (!span) return;
    s.pick = kind === 'music' ? 'music' : 'bed' + block.dataset.value; s.drag = { kind, index: Number(block.dataset.value), edge, x: event.clientX, span, rows, moved: false }; event.preventDefault(); }
  function move(event) { const drag = s.drag; if (!drag) return;
    if (drag.kind === 'grip') { s.height = Math.max(180, Math.min(Math.round(globalThis.innerHeight * 0.8), drag.height + drag.y - event.clientY)); if (holder) holder.style.height = s.height + 'px'; return; }
    const card = join(); if (!card) return; const sound = plan(card), shift = (event.clientX - drag.x) / s.pps, rows = drag.rows, sum = total(rows); if (Math.abs(event.clientX - drag.x) > 2) drag.moved = true; if (!drag.moved) return;
    if (drag.kind === 'music') { let from = drag.span.from, to = drag.span.to; const length = to - from;
      if (drag.edge === 'l') from = Math.min(to - 2, Math.max(0, from + shift)); else if (drag.edge === 'r') to = Math.max(from + 2, Math.min(sum, to + shift)); else { from = Math.max(0, Math.min(sum - length, from + shift)); to = from + length; }
      const a = place(rows, from), b = place(rows, to - 0.001), last = rows[indexOf(rows, b.id)], ends = Math.abs(to - (last.at + last.seconds)) <= SNAP;
      card.sound = { ...sound, music: { ...sound.music, from: a.id, fromAt: a.into, to: b.id, ...(ends ? {} : { toAt: round(to - last.at) }) } }; if (ends) delete card.sound.music.toAt; }
    else { const bed = sound.beds[drag.index], near = seconds => rows.reduce((best, row, index) => Math.abs(row.at - seconds) < Math.abs(rows[best].at - seconds) ? index : best, 0), nearEnd = seconds => rows.reduce((best, row, index) => Math.abs(row.at + row.seconds - seconds) < Math.abs(rows[best].at + rows[best].seconds - seconds) ? index : best, 0);
      let a = drag.span.a, b = drag.span.b; if (drag.edge === 'l') a = Math.min(b, near(drag.span.from + shift)); else if (drag.edge === 'r') b = Math.max(a, nearEnd(drag.span.to + shift)); else { const width = b - a; a = Math.max(0, Math.min(rows.length - 1 - width, near(drag.span.from + shift))); b = a + width; }
      const beds = [...sound.beds]; beds[drag.index] = { ...bed, from: rows[a].id, to: rows[b].id }; card.sound = { ...sound, beds }; }
    render(); }
  function up() { const drag = s.drag; s.drag = null; if (!drag) return; if (drag.kind === 'grip') { try { globalThis.localStorage?.setItem(HEIGHT_KEY, String(s.height)); } catch { /* kept for now only */ } render(); return; } if (drag.moved) { ctx.touch(); ctx.paint(); } render(); }

  function bind(el, signal) { holder = el;
    el.addEventListener('click', event => { const target = event.target.closest('[data-snd]'); if (target && !target.disabled) act(target.dataset.snd, target.dataset.value || ''); else if (!event.target.closest('[data-snd-drag],[data-snd-field],.dcs-pickbar') && event.target.closest('.dcs-lane') && s.pick) { s.pick = null; render(); } }, { signal });
    el.addEventListener('change', event => { const target = event.target.closest('[data-snd-field]'); if (target) field(target.dataset.sndField, target.value); }, { signal });
    el.addEventListener('input', event => { const target = event.target.closest('[data-snd-field^="level-"]'); if (target) { const em = target.parentElement.querySelector('em'); if (em) em.textContent = (target.dataset.sndField === 'level-duck' ? '-' : '') + target.value + ' dB'; } }, { signal });
    el.addEventListener('scroll', event => { if (event.target.matches?.('[data-snd-body]')) s.scroll = event.target.scrollLeft; }, { signal, capture: true });
    el.addEventListener('pointerdown', down, { signal }); el.ownerDocument.addEventListener('pointermove', move, { signal }); el.ownerDocument.addEventListener('pointerup', up, { signal });
    el.ownerDocument.defaultView?.addEventListener('resize', () => { if (s.id && s.fit) render(); }, { signal }); }
  // A short line of what the sound holds, for the joining card.
  function summary(card) { const sound = card?.sound; if (!sound) return ''; const rows = spans(card, cuts(card)), music = sound.music && musicSpan(rows, sound.music);
    return tr('soundSummary', { music: music ? `${(ctx.byId(sound.music.from)?.title || '').split(' ')[0]}–${(ctx.byId(sound.music.to)?.title || '').split(' ')[0]}` : tr('soundNone'), beds: (sound.beds || []).length, seams: Object.keys(sound.seams || {}).length }); }
  return { bind, render, open, close, summary, get openId() { return s.id; }, get lastId() { return s.last || null; } };
}
