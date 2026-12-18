// The film's timeline, worked in while it is made: a panel fixed to the bottom of the canvas (like an editor's timeline).
// From the moment the direction is approved the cuts lie on one clock — at the length the cut list planned (dashed) until
// their videos are made, then at the length the film uses of them — with whether each has its picture and its video. A cut's
// end is dragged to use less or more of its video ("keep"). Under the cuts lies the sound in four layers: what is said and
// done in each cut, the air of each scene (an ambience card's sound, looped under its cuts), the music over its stretch, and
// how loud music and air are as the film goes (lowered under the lines). What is missing is made from here (an ambience or
// music card that waits is made; with none, the AI is asked for one). ▶ plays the made cuts one after another without joining.
// The sound is kept on the joining card ("sound"), where joining reads it; everything is placed by cut, not by second.
const LEVELS = { talk: 0, amb: -5, music: -14, duck: 8 };
const SEAM = 0.5, SNAP = 0.4, DOWN = 0.3, UP = 0.6, MIN = 0.5;
const HEIGHT_KEY = 'awiw.canvas.timelineHeight', LANES_KEY = 'awiw.canvas.timelineLanes';
const spokenIn = text => /["“”「『][^"“”」』]{2,}["”」』]/.test(text || '');
const clock = seconds => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
const round = value => Math.round(value * 10) / 10;   // (as the canvas keeps it)
const cutNumber = title => Number(/^C(\d{1,3})\b/.exec(title || '')?.[1]);
// The same sound whatever order its fields were written in.
const sorted = value => JSON.stringify(value, (key, item) => item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))) : item);
const ICON = { play: '<svg class="dcs-i" viewBox="0 0 24 24"><path d="M7 5l12 7-12 7z"/></svg>', stop: '<svg class="dcs-i" viewBox="0 0 24 24"><rect x="6" y="6" width="12" height="12" rx="1.5"/></svg>',
  fit: '<svg class="dcs-i" viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>', minus: '<svg class="dcs-i" viewBox="0 0 24 24"><path d="M5 12h14"/></svg>', plus: '<svg class="dcs-i" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  lanes: '<svg class="dcs-i" viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h10"/></svg>', level: '<svg class="dcs-i" viewBox="0 0 24 24"><path d="M6 20V10M12 20V4M18 20v-7"/></svg>', down: '<svg class="dcs-i" viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>',
  go: '<svg class="dcs-i" viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6"/></svg>', ai: '<svg class="dcs-i" viewBox="0 0 24 24"><path d="M12 3l1.8 4.6L18 9.4l-4.2 1.8L12 16l-1.8-4.8L6 9.4l4.2-1.8z"/></svg>', redo: '<svg class="dcs-i" viewBox="0 0 24 24"><path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v5h-5"/></svg>',
  join: '<svg class="dcs-i" viewBox="0 0 24 24"><path d="M4 7h7v10H4zM13 7h7v10h-7z"/></svg>', close: '<svg class="dcs-i" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>', film: '<svg class="dcs-i" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/></svg>' };

export function createSoundPanel(ctx) {
  const { tr, esc } = ctx;
  const s = { open: false, pps: 0, fit: true, pick: null, sel: null, drag: null, height: 262, lanes: false, levels: false, play: null, now: null, scroll: 0 };
  try { const saved = Number(globalThis.localStorage?.getItem(HEIGHT_KEY)); if (saved >= 200 && saved <= 900) s.height = saved; s.lanes = globalThis.localStorage?.getItem(LANES_KEY) === '1'; } catch { /* the defaults */ }
  let holder = null;
  const live = node => !ctx.result(node)?.earlier;
  const join = () => ctx.defaultJoin?.() || null;
  // The cuts on the clock: what the joining card joins, in its order; before it joins anything, the videos titled as cuts (C1, C2 …).
  function cuts(card = join()) { const board = ctx.board(); if (!board) return [];
    const wired = card ? board.wires.filter(wire => wire.to === card.id).map(wire => ctx.byId(wire.from)).filter(node => node?.kind === 'video' && node.ambience !== true && live(node)) : [];
    return wired.length ? wired : board.nodes.filter(node => node.kind === 'video' && node.mode !== 'join' && node.ambience !== true && live(node) && cutNumber(node.title) > 0).sort((a, b) => cutNumber(a.title) - cutNumber(b.title)); }
  const picture = node => ctx.board().wires.filter(wire => wire.to === node.id).map(wire => ctx.byId(wire.from)).find(row => row?.kind === 'image' && live(row)) || null;
  // Where each cut plays: exactly as the last joining laid it out while the cuts and what is used of them are the same; else as
  // near as can be told now — a made cut by the length its file was found to have (or was made at), a cut not made yet at its plan.
  function spans(card, list) { const made = card ? ctx.result(card)?.spans : null, cut = node => (Array.isArray(made) ? made : []).find(row => row.id === node.id), kept = (row, node) => row && (Number(row.keep) || 0) === (Number(node.keep) || 0) && (row.skip ?? null) === (Number.isInteger(node.skip) ? node.skip : null);
    const same = !(s.drag?.kind === 'end' && s.drag.now != null) && Array.isArray(made) && made.length === list.length && made.every((row, index) => row.id === list[index].id && kept(row, list[index]) && ctx.media(list[index]));
    if (same) return made.map((row, index) => ({ ...row, node: list[index], made: true }));
    let at = 0; return list.map(node => { const value = ctx.result(node), has = Boolean(ctx.media(node)), old = cut(node), plan = Number(node.seconds) || 5;
      if (!has) { const row = { id: node.id, node, at, seconds: plan, before: 0, after: 0, made: false, guess: true }; at += plan; return row; }
      const length = old ? old.before + old.seconds + old.after : Math.max(Number(value?.seconds) || plan, 5.2), before = (Number.isInteger(node.skip) ? node.skip : Number(value?.lead) || 0) / 24,
        keep = s.drag?.kind === 'end' && s.drag.row?.id === node.id && s.drag.now != null ? s.drag.now : Number(node.keep), seconds = keep > 0 ? Math.min(keep, Math.max(MIN, length - before)) : Math.max(MIN, length - before), row = { id: node.id, node, at, seconds, before, after: Math.max(0, length - before - seconds), made: true, guess: !old }; at += seconds; return row; }); }
  const plan = card => { const sound = card?.sound || {}; return { ...sound, levels: { ...LEVELS, ...(sound.levels || {}) } }; };
  function save(card, next) { card.sound = next; ctx.touch(); render(); ctx.paint(); }
  const total = rows => rows.length ? rows.at(-1).at + rows.at(-1).seconds : 0;
  const indexOf = (rows, id) => rows.findIndex(row => row.id === id);
  const at = (rows, id, into = 0) => { const row = rows[indexOf(rows, id)]; return row ? row.at + Math.min(into, row.seconds) : null; };
  function place(rows, seconds) { const all = [...rows.map(row => row.at), total(rows)], near = all.reduce((best, edge) => Math.abs(edge - seconds) < Math.abs(best - seconds) ? edge : best, all[0]); if (Math.abs(near - seconds) <= SNAP) seconds = near;
    let index = rows.findIndex(row => seconds >= row.at && seconds < row.at + row.seconds); if (index < 0) index = seconds <= 0 ? 0 : rows.length - 1;
    return { id: rows[index].id, into: round(Math.max(0, seconds - rows[index].at)), seconds }; }
  function musicSpan(rows, music) { if (!music) return null; const from = at(rows, music.from, music.fromAt || 0), last = rows[indexOf(rows, music.to)]; if (from === null || !last) return null;
    const to = Number.isFinite(music.toAt) ? last.at + Math.min(music.toAt, last.seconds) : last.at + last.seconds; return to > from ? { from, to } : null; }
  function bedSpan(rows, bed) { const a = indexOf(rows, bed.from), b = indexOf(rows, bed.to); return a >= 0 && b >= a ? { from: rows[a].at, to: rows[b].at + rows[b].seconds, a, b } : null; }
  // A card's own stretch ("cuts": "C1-C5"), on the clock.
  function cutsSpan(rows, text) { const [a, b] = String(text || '').split('-').map(part => Number(part.slice(1))), inside = rows.filter(row => cutNumber(row.node.title) >= a && cutNumber(row.node.title) <= b); return inside.length ? { from: inside[0].at, to: inside.at(-1).at + inside.at(-1).seconds } : null; }
  const talks = rows => rows.filter(row => spokenIn(row.node.prompt) && row.node.mute !== true).map(row => ({ from: row.at, to: row.at + row.seconds }));
  const duckAt = (spansOf, t) => spansOf.reduce((most, row) => Math.max(most, Math.min(Math.max(0, Math.min(1, (t - (row.from - DOWN)) / DOWN)), Math.max(0, Math.min(1, (row.to + UP - t) / UP)))), 0);
  const available = () => { const board = ctx.board(); return Boolean(board && cuts().length); };

  function open(id) { s.open = true; s.pick = null; s.fit = true; if (id && ctx.byId(id)?.mode !== 'join') s.sel = id; stop(); render(); ctx.paint(); }
  function close() { s.open = false; stop(); render(); ctx.paint(); }
  function stop() { const play = s.play; s.play = null; s.now = null; if (play) { clearTimeout(play.timer); play.video?.pause(); play.audio?.pause(); play.view?.remove(); } }

  function render(target = holder) { holder = target || holder; const el = holder; if (!el) return;
    // Closed, the panel leaves a small tab at the bottom of the screen to bring it back.
    if (!s.open || !available()) { const can = available(); el.classList.toggle('is-tab', can); el.style.height = ''; el.hidden = !can; if (!can) { s.open = false; stop(); }
      // The tab says what is in it — how many cuts and how long — and wears the film's sign, a strip of film.
      const info = can ? (() => { try { const list = cuts(), rows = list.length ? spans(join(), list) : []; return { count: list.length, sum: rows.length ? Math.max(...rows.map(row => (Number(row.at) || 0) + (Number(row.seconds) || 0))) : 0 }; } catch { return null; } })() : null;
      el.innerHTML = can ? `<button type="button" class="dcs-tab" data-snd="reopen">${ICON.film}<span class="dcs-tab-name">${esc(tr('timelineTab'))}</span>${info?.count ? `<span class="dcs-tab-dot"></span><span class="dcs-tab-info">${esc(tr('timelineTabCuts', { n: info.count }))}${info.sum > 0 ? ` · ${clock(info.sum)}` : ''}</span>` : ''}</button>` : ''; return; }
    el.classList.remove('is-tab');
    const card = join(), list = cuts(card), rows = spans(card, list), sum = total(rows), sound = plan(card), board = ctx.board();
    el.hidden = false; el.style.height = s.height + 'px';
    // (The width left for the clock leaves out the labels, the gutters and the scroll bar: the last cut's end stays in reach.)
    const width = Math.max(320, (el.clientWidth || 1200) - 130); if (s.fit || !s.pps) s.pps = sum ? Math.max(6, width / sum) : 20; const px = seconds => (seconds * s.pps).toFixed(1) + 'px', track = sum * s.pps;
    const ambience = board.nodes.filter(node => node.kind === 'video' && node.ambience === true && live(node)), songs = board.nodes.filter(node => node.kind === 'audio' && node.mode === 'music' && live(node));
    const music = musicSpan(rows, sound.music), joined = card && ctx.media(card), stale = joined && sorted(ctx.result(card)?.sound || null) !== sorted(card.sound || null), done = rows.filter(row => row.made).length;
    const now = s.now !== null ? `<span class="dcs-now" style="left:${px(s.now)}"></span>` : '';
    const step = s.pps * 5 >= 60 ? 5 : s.pps * 10 >= 60 ? 10 : 30; let ruler = ''; for (let t = 0; t <= sum + 0.01; t += step) ruler += `<span class="dcs-tick" style="left:${px(t)}">${clock(t)}</span>`;
    // The cuts: the picture of each behind it, whether its picture and video are made, its length; a made cut's end can be dragged.
    const cutsLane = rows.map((row, index) => { const image = picture(row.node), shown = image && ctx.media(image), thumb = shown ? (shown.thumb || shown.url) : '', working = ['queued', 'running'].includes(ctx.result(row.node)?.status);
      return `<div class="dcs-cut${row.made ? '' : ' is-plan'}${spokenIn(row.node.prompt) ? ' is-talk' : ''}${s.sel === row.id ? ' is-sel' : ''}${working ? ' is-working' : ''}" data-snd-cut="${esc(row.id)}" style="left:${px(row.at)};width:calc(${px(row.seconds)} - 2px)" title="${esc(row.node.title || '')}">${thumb ? `<span class="dcs-thumb" style="background-image:url('${esc(thumb)}')"></span>` : ''}`
        + `<span class="dcs-cut-nm"><b>${esc((row.node.title || String(index + 1)).split(' ')[0])}</b> ${esc((row.node.title || '').split(' ').slice(1).join(' '))}</span><span class="dcs-cut-len">${row.seconds.toFixed(1)}${esc(tr('soundSec'))}</span>`
        + `<span class="dcs-dots"><i class="${shown ? 'is-pic' : ''}"></i><i class="${row.made ? 'is-vid' : ''}"></i></span>${row.made ? '<span class="dcs-end" data-snd-end="1"></span>' : ''}</div>`; }).join('');
    const seams = rows.slice(1).map((row, index) => { const before = rows[index], j = row.made && row.before >= 0.3, l = before.made && before.after >= 0.3, way = sound.seams?.[row.id] || '';
      return `<button type="button" class="dcs-seam${way ? ' is-' + way : ''}${j || l ? '' : ' is-off'}" data-snd="seam" data-value="${esc(row.id)}" style="left:${px(row.at)}" title="${esc(j || l ? tr('soundSeamHint', { j: j ? row.before.toFixed(1) : '0', l: l ? before.after.toFixed(1) : '0' }) : tr('soundSeamNone'))}"${j || l ? '' : ' disabled'}>${way ? way.toUpperCase() : '·'}</button>`; }).join('');
    const talkLane = rows.map((row, index) => { const way = sound.seams?.[row.id], next = rows[index + 1] && sound.seams?.[rows[index + 1].id];
      return `<span class="dcs-blk is-talk${spokenIn(row.node.prompt) ? '' : ' is-act'}${row.node.mute ? ' is-mute' : ''}" style="left:${px(row.at)};width:calc(${px(row.seconds)} - 1px)">${esc(row.node.mute ? tr('soundMuted') : spokenIn(row.node.prompt) ? tr('soundTalk') : tr('soundAction'))}</span>`
        + (way === 'j' ? `<span class="dcs-over" style="left:${px(row.at - Math.min(SEAM, row.before))};width:${px(Math.min(SEAM, row.before))}"></span>` : '') + (next === 'l' ? `<span class="dcs-over" style="left:${px(row.at + row.seconds)};width:${px(Math.min(SEAM, row.after))}"></span>` : ''); }).join('');
    // The air: each bed laid out on the joining card; an ambience card not made yet stands dashed where its "cuts" say, to be made from here.
    const beds = (sound.beds || []).map((bed, index) => { const span = bedSpan(rows, bed); if (!span) return ''; const cardOf = ctx.byId(bed.cardId), ready = cardOf && ctx.media(cardOf), working = cardOf && ['queued', 'running'].includes(ctx.result(cardOf)?.status);
      return ready ? `<span class="dcs-blk is-amb${s.pick === 'bed' + index ? ' is-picked' : ''}" data-snd-drag="bed" data-value="${index}" style="left:${px(span.from)};width:${px(span.to - span.from)}"><span class="dcs-h is-l" data-edge="l"></span>${esc(bed.name || cardOf?.title || tr('soundAmb'))}<span class="dcs-h is-r" data-edge="r"></span></span>`
        : `<button type="button" class="dcs-make${working ? ' is-busy' : ''}" data-snd="make" data-value="${esc(bed.cardId)}" style="left:${px(span.from)};width:${px(span.to - span.from)}">${esc(working ? tr('timelineMaking') : tr('timelineMakeAir', { name: bed.name || cardOf?.title || '' }))}</button>`; }).join('');
    const laid = new Set((sound.beds || []).map(bed => bed.cardId)), waiting = ambience.filter(node => !laid.has(node.id)).map(node => { const span = cutsSpan(rows, node.cuts); if (!span) return ''; const working = ['queued', 'running'].includes(ctx.result(node)?.status);
      return `<button type="button" class="dcs-make${working ? ' is-busy' : ''}" data-snd="make" data-value="${esc(node.id)}" style="left:${px(span.from)};width:${px(span.to - span.from)}">${esc(working ? tr('timelineMaking') : tr('timelineMakeAir', { name: String(node.title || '').replace(/^[^·]*·\s*/, '') }))}</button>`; }).join('');
    const askAir = !ambience.length && sum ? `<button type="button" class="dcs-make" data-snd="ask-air" style="left:0;width:${px(sum)}">${esc(tr('timelineAskAir'))}</button>` : '';
    const song = sound.music ? ctx.byId(sound.music.cardId) : songs.find(node => node.cuts) || songs[0], songReady = song && ctx.media(song), songWorking = song && ['queued', 'running'].includes(ctx.result(song)?.status), songSpan = music || (song?.cuts ? cutsSpan(rows, song.cuts) : null);
    const musicBlock = music && songReady ? (() => { const length = music.to - music.from, fi = Math.min(sound.music.fadeIn ?? 2, length / 2), fo = Math.min(sound.music.fadeOut ?? 3, length / 2);
      return `<span class="dcs-blk is-music${s.pick === 'music' ? ' is-picked' : ''}" data-snd-drag="music" style="left:${px(music.from)};width:${px(length)};--fi:${(fi / length * 100).toFixed(1)}%;--fo:${(fo / length * 100).toFixed(1)}%"><span class="dcs-h is-l" data-edge="l"></span>${esc(tr('soundMusicSpan', { name: song?.title || tr('soundMusic'), from: (ctx.byId(sound.music.from)?.title || '').split(' ')[0], to: (ctx.byId(sound.music.to)?.title || '').split(' ')[0], fi: fi.toFixed(1), fo: fo.toFixed(1) }))}<span class="dcs-h is-r" data-edge="r"></span></span>`; })()
      : song && !songReady ? `<button type="button" class="dcs-make${songWorking ? ' is-busy' : ''}" data-snd="make" data-value="${esc(song.id)}" style="left:${px(songSpan?.from || 0)};width:${px(songSpan ? songSpan.to - songSpan.from : sum)}">${esc(songWorking ? tr('timelineMaking') : tr('timelineMakeMusic', { name: song.title || '' }))}</button>`
      : song && songReady && card ? `<button type="button" class="dcs-make" data-snd="lay-music" data-value="${esc(song.id)}" style="left:${px(songSpan?.from || 0)};width:${px(songSpan ? songSpan.to - songSpan.from : sum)}">${esc(tr('timelineLayMusic', { name: song.title || '' }))}</button>`
      : sum ? `<button type="button" class="dcs-make" data-snd="ask-music" style="left:0;width:${px(sum)}">${esc(tr('timelineAskMusic'))}</button>` : '';
    // Folded, the sound is one line: the air and the music as thin bars, and how much is still to be made.
    const toMake = ambience.filter(node => !ctx.media(node)).length + (song && !songReady ? 1 : 0) + (!ambience.length ? 1 : 0) + (!song ? 1 : 0);
    const mini = (sound.beds || []).map(bed => { const span = bedSpan(rows, bed), ok = ctx.byId(bed.cardId) && ctx.media(ctx.byId(bed.cardId)); return span ? `<span class="dcs-mini is-amb${ok ? '' : ' is-wait'}" style="left:${px(span.from)};width:${px(span.to - span.from)}"></span>` : ''; }).join('') + (music ? `<span class="dcs-mini is-music${songReady ? '' : ' is-wait'}" style="left:${px(music.from)};width:${px(music.to - music.from)}"></span>` : '');
    const spoken = talks(rows), W = Math.max(1, Math.round(track)), H = 34, y = db => (3 + Math.min(40, -db) / 40 * (H - 6)).toFixed(1); let line = '', air = '';
    if (sum && s.lanes) for (let i = 0; i <= 240; i += 1) { const t = sum * i / 240, d = sound.duck === false ? 0 : duckAt(spoken, t);
      let m = -40; if (music && songReady && t >= music.from && t <= music.to) { const fi = Math.min(sound.music.fadeIn ?? 2, (music.to - music.from) / 2), fo = Math.min(sound.music.fadeOut ?? 3, (music.to - music.from) / 2); m = sound.levels.music - d * sound.levels.duck; if (t < music.from + fi && fi > 0) m -= 26 * (1 - (t - music.from) / fi); if (t > music.to - fo && fo > 0) m -= 26 * (1 - (music.to - t) / fo); }
      const inBed = (sound.beds || []).some(bed => { const span = bedSpan(rows, bed); return span && t >= span.from && t <= span.to; }), a = inBed ? sound.levels.amb - d * sound.levels.duck * 0.6 : -40;
      line += `${(t / sum * W).toFixed(1)},${y(m)} `; air += `${(t / sum * W).toFixed(1)},${y(a)} `; }
    const curve = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><polyline points="${air}" class="dcs-air"/><polyline points="${line}" class="dcs-music"/></svg>`;
    const lanes = [['ruler', '', ruler], ['cuts', tr('soundCuts'), cutsLane]];
    if (s.lanes) lanes.push(['seams', 'J / L', seams], ['talk', tr('soundTalkLane'), talkLane], ['amb', tr('soundAmbLane'), beds + waiting + askAir], ['music', tr('soundMusicLane'), musicBlock], ['curve', tr('soundCurveLane'), curve]);
    else lanes.push(['sound', tr('timelineSound') + (toMake ? ` <em class="dcs-count">${toMake}</em>` : ''), mini || `<span class="dcs-hint">${esc(tr('timelineSoundHint'))}</span>`]);
    // The picked cut (or sound) says what it is and what can be done with it, in one line that is always there.
    const row = rows.find(item => item.id === s.sel), pickedBed = /^bed\d+$/.test(s.pick || '') ? sound.beds?.[Number(s.pick.slice(3))] : null;
    const info = s.pick === 'music' && music ? `<b>${esc(tr('soundMusic'))}</b><label>${esc(tr('soundFadeIn'))}<input type="number" min="0" max="10" step="0.5" data-snd-field="fadeIn" value="${sound.music.fadeIn ?? 2}"></label><label>${esc(tr('soundFadeOut'))}<input type="number" min="0" max="10" step="0.5" data-snd-field="fadeOut" value="${sound.music.fadeOut ?? 3}"></label><label>${esc(tr('soundSongFrom'))}<input type="number" min="0" max="3600" step="0.5" data-snd-field="start" value="${sound.music.start || 0}"></label><span class="dcs-grow"></span><button type="button" class="dcs-btn" data-snd="go" data-value="${esc(sound.music.cardId)}">${ICON.go}${esc(tr('soundShowCard'))}</button><button type="button" class="dcs-btn is-bad" data-snd="drop-music">${esc(tr('soundRemove'))}</button>`
      : pickedBed ? `<b>${esc(pickedBed.name || tr('soundAmb'))}</b><span class="dcs-soft">${esc(tr('soundBedHint'))}</span><span class="dcs-grow"></span><button type="button" class="dcs-btn" data-snd="go" data-value="${esc(pickedBed.cardId)}">${ICON.go}${esc(tr('soundShowCard'))}</button><button type="button" class="dcs-btn is-bad" data-snd="drop-bed" data-value="${s.pick.slice(3)}">${esc(tr('soundRemove'))}</button>`
      : row ? `<b>${esc(row.node.title || '')}</b><span class="dcs-soft">${esc(row.made ? tr('timelineUses', { use: row.seconds.toFixed(1), all: (row.before + row.seconds + row.after).toFixed(1) }) : tr('timelinePlanned', { n: row.seconds.toFixed(1) }))}</span><span class="dcs-grow"></span><button type="button" class="dcs-btn" data-snd="go" data-value="${esc(row.id)}">${ICON.go}${esc(tr('soundShowCard'))}</button>${row.made && Number(row.node.keep) > 0 ? `<button type="button" class="dcs-btn" data-snd="unkeep" data-value="${esc(row.id)}">${esc(tr('timelineWhole'))}</button>` : ''}<button type="button" class="dcs-btn is-ai" data-snd="ask-cut" data-value="${esc(row.id)}">${ICON.ai}${esc(tr('timelineAskCut'))}</button>`
      : `<span class="dcs-soft">${esc(tr('timelinePickHint'))}</span>`;
    const level = key => `<label class="dcs-level"><span>${esc(tr('soundLevel_' + key))}</span><input type="range" min="${key === 'duck' ? 0 : key === 'talk' ? -12 : -36}" max="${key === 'duck' ? 16 : key === 'talk' ? 6 : -4}" step="1" data-snd-field="level-${key}" value="${sound.levels[key]}"><em>${key === 'duck' ? '-' : ''}${sound.levels[key]} dB</em></label>`;
    const pop = s.levels && card ? `<div class="dcs-pop">${level('talk')}${level('amb')}${level('music')}${level('duck')}<button type="button" class="dcs-btn${sound.duck === false ? '' : ' is-on'}" data-snd="duck">${esc(sound.duck === false ? tr('soundDuckOff') : tr('soundDuckOn'))}</button></div>` : '';
    el.innerHTML = `<div class="dcs-grip" data-snd-grip title="${esc(tr('soundResize'))}"></div>`
      + `<header class="dcs-head"><div class="dcs-ttl"><b>${esc(tr('timelineTitle'))}</b><span>${esc(tr('timelineMeta', { cuts: rows.length, time: clock(sum), made: done }))}${rows.some(item => item.guess) ? ' · ' + esc(tr('soundGuess')) : ''}</span>${stale ? `<span class="dcs-stale">${esc(tr('soundStale'))}</span>` : ''}</div><span class="dcs-grow"></span>`
      + `<span class="dcs-seg"><button type="button" data-snd="play" title="${esc(tr('timelinePlayHint'))}"${done ? '' : ' disabled'}>${s.play ? ICON.stop : ICON.play}</button></span><span class="dcs-time">${clock(s.now || 0)} / ${clock(sum)}</span>`
      + `<span class="dcs-seg"><button type="button" data-snd="zoom" data-value="out" title="${esc(tr('zoomOut'))}">${ICON.minus}</button><button type="button" data-snd="zoom" data-value="fit" title="${esc(tr('soundFit'))}">${ICON.fit}</button><button type="button" data-snd="zoom" data-value="in" title="${esc(tr('zoomIn'))}">${ICON.plus}</button></span>`
      + `<span class="dcs-seg"><button type="button" data-snd="lanes" class="${s.lanes ? 'is-on' : ''}">${ICON.lanes}${esc(tr('timelineLanes'))}</button><button type="button" data-snd="levels" class="${s.levels ? 'is-on' : ''}"${card ? '' : ' disabled'}>${ICON.level}${esc(tr('timelineLevels'))}</button></span>`
      + `${card ? `<span class="dcs-seg"><button type="button" data-snd="join" class="${(stale || !joined) && done === rows.length ? 'is-primary' : ''}"${done === rows.length ? '' : ` disabled title="${esc(tr('timelineJoinWait', { n: rows.length - done }))}"`}>${ICON.join}${esc(tr(joined ? 'soundRejoin' : 'soundJoin'))}</button></span>` : ''}<span class="dcs-seg"><button type="button" data-snd="close" title="${esc(tr('timelineFold'))}">${ICON.down}</button></span>${pop}</header>`
      + `<div class="dcs-info">${info}</div>`
      + `<div class="dcs-body" data-snd-body><div class="dcs-grid">${lanes.map(([key, label, body]) => `<div class="dcs-lab">${key === 'sound' ? label : esc(label)}</div><div class="dcs-lane is-${key}" style="width:${track.toFixed(0)}px">${body}${key === 'ruler' ? '' : now}</div>`).join('')}</div></div>`;
    const body = el.querySelector('[data-snd-body]'); if (body && s.scroll) body.scrollLeft = s.scroll; }

  // ▶: the made cuts one after another, as the film uses them (from its skipped start for its kept length); a cut not made yet
  // shows its picture, or nothing, for its planned length. Shown in a small window above the panel.
  function play() { const card = join(), rows = spans(card, cuts(card)); if (!rows.length) return; stop();
    const view = holder.ownerDocument.createElement('div'); view.className = 'dcs-preview'; view.style.bottom = (holder.offsetHeight + 10) + 'px'; holder.parentElement.appendChild(view);
    const video = holder.ownerDocument.createElement('video'); video.playsInline = true; view.appendChild(video); const label = holder.ownerDocument.createElement('span'); view.appendChild(label);
    const state = { video, view, index: 0, timer: 0 }; s.play = state; let started = 0;
    const tick = () => { if (s.play !== state) return; const row = rows[state.index]; if (!row) { stop(); render(); return; }
      s.now = row.at + (row.made ? Math.max(0, video.currentTime - row.before) : (performance.now() - started) / 1000); for (const mark of holder.querySelectorAll('.dcs-now')) mark.style.left = (s.now * s.pps).toFixed(1) + 'px'; const time = holder.querySelector('.dcs-time'); if (time) time.textContent = `${clock(s.now)} / ${clock(total(rows))}`;
      if (row.made ? video.currentTime >= row.before + row.seconds - 0.03 || video.ended : s.now >= row.at + row.seconds) { state.index += 1; next(); return; } state.timer = setTimeout(tick, 50); };
    const next = () => { if (s.play !== state) return; const row = rows[state.index]; if (!row) { stop(); render(); return; } label.textContent = row.node.title || ''; s.sel = row.id;
      if (row.made) { const file = ctx.media(row.node); view.style.backgroundImage = ''; video.hidden = false; video.src = file.url; video.currentTime = row.before; void video.play().catch(() => {}); }
      else { video.pause(); video.hidden = true; const image = picture(row.node), shown = image && ctx.media(image); view.style.backgroundImage = shown ? `url('${shown.thumb || shown.url}')` : ''; started = performance.now(); }
      render(); state.timer = setTimeout(tick, 60); };
    next(); }

  async function act(name, value) { if (name === 'reopen') return open(); const card = join(), rows = spans(card, cuts(card)), sound = plan(card);
    if (name === 'close') return close();
    if (name === 'go') return ctx.go(value);
    if (name === 'join') return card && ctx.make(card.id);
    if (name === 'make') return ctx.make(value);
    if (name === 'ask-air') return ctx.askAi(tr('timelineAskAirText'));
    if (name === 'ask-music') return ctx.askAi(tr('timelineAskMusicText'));
    if (name === 'ask-cut') { const node = ctx.byId(value); return node && ctx.askAi(tr('timelineAskCutText', { name: node.title || '' }), [value]); }
    if (name === 'unkeep') { const node = ctx.byId(value); if (node) { ctx.checkpoint?.(); delete node.keep; ctx.touch(); ctx.paint(); } return render(); }
    if (name === 'lay-music' && card && rows.length) { const song = ctx.byId(value), span = song?.cuts ? song.cuts.split('-').map(part => rows.find(row => cutNumber(row.node.title) === Number(part.slice(1)))) : null; s.pick = 'music';
      return save(card, { ...sound, music: { cardId: value, from: (span?.[0] || rows[0]).id, fromAt: 0, to: (span?.[1] || rows.at(-1)).id, fadeIn: 2, fadeOut: 3, start: 0 } }); }
    if (name === 'play') { if (s.play) { stop(); return render(); } return play(); }
    if (name === 'lanes') { s.lanes = !s.lanes; if (s.lanes && s.height < 380) s.height = 380; else if (!s.lanes && s.height > 300) s.height = 262; try { globalThis.localStorage?.setItem(LANES_KEY, s.lanes ? '1' : '0'); globalThis.localStorage?.setItem(HEIGHT_KEY, String(s.height)); } catch { /* for now */ } render(); return ctx.paint(); }
    if (name === 'levels') { s.levels = !s.levels; return render(); }
    if (name === 'duck' && card) { const { duck, ...rest } = sound; return save(card, duck === false ? rest : { ...rest, duck: false }); }   // (kept the way the canvas keeps it: said only when off)
    if (name === 'zoom') { if (value === 'fit') s.fit = true; else { s.fit = false; s.pps = Math.max(2, Math.min(200, s.pps * (value === 'in' ? 1.5 : 1 / 1.5))); } return render(); }
    if (name === 'seam' && card) { const index = indexOf(rows, value), row = rows[index], before = rows[index - 1]; if (!row || !before) return;
      const order = ['', ...(row.before >= 0.3 ? ['j'] : []), ...(before.after >= 0.3 ? ['l'] : [])], next = order[(order.indexOf(sound.seams?.[value] || '') + 1) % order.length], seams = { ...(sound.seams || {}) };
      if (next) seams[value] = next; else delete seams[value]; return save(card, { ...sound, seams }); }
    if (name === 'drop-music' && card) { const { music, ...rest } = sound; s.pick = null; return save(card, rest); }
    if (name === 'drop-bed' && card) { s.pick = null; return save(card, { ...sound, beds: (sound.beds || []).filter((_, index) => index !== Number(value)) }); } }
  function field(name, value) { const card = join(); if (!card) return; const sound = plan(card);
    if (name.startsWith('level-')) { const key = name.slice(6); return save(card, { ...sound, levels: { ...sound.levels, [key]: Number(value) } }); }
    if (['fadeIn', 'fadeOut', 'start'].includes(name) && sound.music) return save(card, { ...sound, music: { ...sound.music, [name]: Math.max(0, Number(value) || 0) } }); }

  // Dragging: a made cut's end (how much of its video the film uses), the music moved or stretched (to a cut's edge when near
  // one), a bed's ends moved from cut to cut, the panel's height. A press without a drag picks.
  function down(event) { if (event.button !== 0) return; const grip = event.target.closest('[data-snd-grip]');
    if (grip) { s.drag = { kind: 'grip', y: event.clientY, height: s.height }; event.preventDefault(); return; }
    const card = join(), rows = spans(card, cuts(card));
    const cutEl = event.target.closest('[data-snd-cut]'); if (cutEl) { const row = rows[indexOf(rows, cutEl.dataset.sndCut)]; if (!row) return;
      s.drag = { kind: event.target.dataset.sndEnd ? 'end' : 'pick', row, x: event.clientX, use: row.seconds, moved: false }; event.preventDefault(); return; }
    const block = event.target.closest('[data-snd-drag]'); if (!block || !card) return; const sound = plan(card), kind = block.dataset.sndDrag, edge = event.target.dataset.edge || 'm';
    const span = kind === 'music' ? musicSpan(rows, sound.music) : bedSpan(rows, sound.beds[Number(block.dataset.value)]); if (!span) return;
    s.pick = kind === 'music' ? 'music' : 'bed' + block.dataset.value; s.sel = null; s.drag = { kind, index: Number(block.dataset.value), edge, x: event.clientX, span, rows, moved: false }; event.preventDefault(); render(); }
  function move(event) { const drag = s.drag; if (!drag) return;
    if (drag.kind === 'grip') { s.height = Math.max(150, Math.min(Math.round(globalThis.innerHeight * 0.8), drag.height + drag.y - event.clientY)); if (holder) holder.style.height = s.height + 'px'; return; }
    if (Math.abs(event.clientX - drag.x) > 3) drag.moved = true; if (!drag.moved) return; const shift = (event.clientX - drag.x) / s.pps;
    if (drag.kind === 'pick') return;
    if (drag.kind === 'end') { const most = drag.row.seconds + drag.row.after; drag.now = Math.max(MIN, Math.min(most, round(drag.use + shift))); render(); return; }
    const card = join(); if (!card) return; const sound = plan(card), rows = drag.rows, sum = total(rows);
    if (drag.kind === 'music') { let from = drag.span.from, to = drag.span.to; const length = to - from;
      if (drag.edge === 'l') from = Math.min(to - 2, Math.max(0, from + shift)); else if (drag.edge === 'r') to = Math.max(from + 2, Math.min(sum, to + shift)); else { from = Math.max(0, Math.min(sum - length, from + shift)); to = from + length; }
      const a = place(rows, from), b = place(rows, to - 0.001), last = rows[indexOf(rows, b.id)], ends = Math.abs(to - (last.at + last.seconds)) <= SNAP;
      card.sound = { ...sound, music: { ...sound.music, from: a.id, fromAt: a.into, to: b.id, ...(ends ? {} : { toAt: round(to - last.at) }) } }; if (ends) delete card.sound.music.toAt; }
    else { const bed = sound.beds[drag.index], near = seconds => rows.reduce((best, row, index) => Math.abs(row.at - seconds) < Math.abs(rows[best].at - seconds) ? index : best, 0), nearEnd = seconds => rows.reduce((best, row, index) => Math.abs(row.at + row.seconds - seconds) < Math.abs(rows[best].at + rows[best].seconds - seconds) ? index : best, 0);
      let a = drag.span.a, b = drag.span.b; if (drag.edge === 'l') a = Math.min(b, near(drag.span.from + shift)); else if (drag.edge === 'r') b = Math.max(a, nearEnd(drag.span.to + shift)); else { const width = b - a; a = Math.max(0, Math.min(rows.length - 1 - width, near(drag.span.from + shift))); b = a + width; }
      const beds = [...sound.beds]; beds[drag.index] = { ...bed, from: rows[a].id, to: rows[b].id }; card.sound = { ...sound, beds }; }
    render(); }
  function up() { const drag = s.drag; s.drag = null; if (!drag) return;
    if (drag.kind === 'grip') { try { globalThis.localStorage?.setItem(HEIGHT_KEY, String(s.height)); } catch { /* for now */ } render(); return ctx.paint(); }
    if (drag.kind === 'end' && drag.moved && drag.now != null) { ctx.checkpoint?.(); drag.row.node.keep = drag.now; ctx.touch(); ctx.paint(); render(); return; }
    if (drag.kind === 'pick' || drag.kind === 'end' && !drag.moved) { s.sel = s.sel === drag.row.id && !drag.moved ? null : drag.row.id; s.pick = null; render(); return; }
    if (drag.moved) { ctx.touch(); ctx.paint(); } render(); }

  function bind(el, signal) { holder = el;
    el.addEventListener('click', event => { const target = event.target.closest('[data-snd]'); if (target && !target.disabled) void Promise.resolve(act(target.dataset.snd, target.dataset.value || '')).catch(error => ctx.report?.(error)); }, { signal });
    el.addEventListener('change', event => { const target = event.target.closest('[data-snd-field]'); if (target) field(target.dataset.sndField, target.value); }, { signal });
    el.addEventListener('input', event => { const target = event.target.closest('[data-snd-field^="level-"]'); if (target) { const em = target.parentElement.querySelector('em'); if (em) em.textContent = (target.dataset.sndField === 'level-duck' ? '-' : '') + target.value + ' dB'; } }, { signal });
    el.addEventListener('scroll', event => { if (event.target.matches?.('[data-snd-body]')) s.scroll = event.target.scrollLeft; }, { signal, capture: true });
    el.addEventListener('pointerdown', down, { signal }); el.ownerDocument.addEventListener('pointermove', move, { signal }); el.ownerDocument.addEventListener('pointerup', up, { signal });
    el.ownerDocument.defaultView?.addEventListener('resize', () => { if (s.open && s.fit) render(); }, { signal }); }
  // A short line of what the sound holds, for the joining card.
  function summary(card) { const sound = card?.sound; if (!sound) return ''; const rows = spans(card, cuts(card)), music = musicSpan(rows, sound.music);
    return tr('soundSummary', { music: music ? `${(ctx.byId(sound.music.from)?.title || '').split(' ')[0]}–${(ctx.byId(sound.music.to)?.title || '').split(' ')[0]}` : tr('soundNone'), beds: (sound.beds || []).length, seams: Object.keys(sound.seams || {}).length }); }
  return { bind, render, open, close, summary, stop, get isOpen() { return s.open; } };
}
