// Library › Music & voice as one wave. The wave is a shape fixed on the screen and every sound is one bar passing through
// it; faint bars fill the rest, so the frame is there even with no sounds. The bar in the middle carries a small sign.
// Pressing a bar opens it where it stands: a record (music) or a ring with its own voice (speech) grows out of the bar,
// the sound plays, and colour flows across the wave while it does. Folders, choosing what to show, choosing several and
// the details are all here; the earlier three-column screen is no longer used for sounds.
import { openReminique } from './reminique.js';
import { getLocale, koEn as L } from '../shared/i18n.js';
import { isMotionReduced } from './motion.js';
import { createAssetDelete } from './asset-delete.js';
import { createAssetMove } from './asset-move.js';
import { createReelFolders } from './library-reel-folders.js';
import { createReelPick, pickAll, pickQuery, pickLabel } from './library-reel-pick.js';
import { pageZoom } from './ui-geometry.js';
import { appRequest } from '../shared/app-request.js';
import { watchLibraryList } from './library-watch.js';
import { renderLibraryTitle } from './library-title.js';

const KINDS = ['music', 'voice', 'radio', 'other'];
const kindName = kind => ({ music: L('음악', 'Music'), voice: L('음성', 'Voice'), radio: L('라디오', 'Radio'), other: L('기타', 'Other') })[kind];
const EYE = { music: 'MUSIC', voice: 'VOICE', radio: 'RADIO', other: 'SOUND' };
const GOLD = [217, 180, 124], TEAL = [143, 196, 204], PAGE = 120, MOST = 6000, SEAM = 5, RMAX = 172;
const LINES = [[1, 3.2, 0, 3, 1], [.7, 4.6, 1.3, 2, .7], [.45, 6.1, 2.4, 1.5, .5], [.25, 8.3, .7, 1, .35]];
const junk = /^(AWIW_)?[A-Za-z-]+(_[A-Za-z]+)?_?[0-9]+$/;
const clock = s => { s = Math.max(0, s || 0); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(Math.floor(s % 60)).padStart(2, '0'); };
const lerp = (a, b, t) => a + (b - a) * t, clamp = (v, a, b) => Math.min(b, Math.max(a, v)), rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const ease = v => v * v * (3 - 2 * v), cap = text => text.replace(/\b[a-z]/g, m => m.toUpperCase());
const rnd = v => { const x = Math.sin(v * 12.9898) * 43758.5453; return x - Math.floor(x); }, mix = (a, b, t) => a.map((v, k) => Math.round(v + (b[k] - v) * t));
const big = d => clamp((Math.log(Math.max(4, d)) - Math.log(4)) / (Math.log(320) - Math.log(4)), 0, 1);
const spoken = kind => kind === 'voice' || kind === 'radio';
const kindOf = item => KINDS.includes(item.audioKind) ? item.audioKind : 'other';

// What a sound says: lyrics, the text read aloud, or the lines of a radio piece. Stage marks like [verse] are left out.
export function soundWords(detail) {
  const m = detail?.metadata || {};
  return String(m.music?.settings?.lyrics || m.voice?.settings?.text || (m.radio?.settings?.lines || []).map(line => (line.speaker ? line.speaker + ' — ' : '') + (line.text || '')).join('\n') || '');
}
export const firstLine = text => String(text).split(/\r?\n/).map(x => x.trim()).find(x => x && !/^[\[(].*[\])]$/.test(x)) || '';
// A sound is called by the title a person gave it, then a name that is not just a number, then the first line of its
// chorus or of what it says (the same name Create shows for a song), then the first words of its style.
export function soundLabel(item, said = '') {
  if (item.title) return item.title; if (item.audio?.title) return item.audio.title;
  const name = String(item.name || item.file || '').replace(/\s+-\s+[0-9a-f]{6,}.*$/i, '');
  if (!junk.test(name)) return name;
  const hook = String(item.audioCreation?.hook || '').trim(); if (hook) return hook.length > 48 ? hook.slice(0, 47) + '…' : hook;
  const head = String(item.audioCreation?.description || '').split(',')[0].trim();
  if (head) return cap(head); if (said) return said.length > 44 ? said.slice(0, 43) + '…' : said; return name;
}

export function createLibraryDisc({ escapeHtml: esc, toast = () => {}, door = {}, openMusic, openVoice, openWorkflow, onDetailChange = () => {} }) {
  let root = null, off = null, token = 0, raf = 0, cv = null, g = null, audio = null, ac = null, watch = null, live = null;
  let W = 0, H = 0, K = 1, T = 1, mid = 0, S = [], list = [], total = 0, f = 0, ft = 0, O = 0, opened = false, order = 'recent', kind = 'all', query = '', found = null, findTimer = 0, findSeq = 0;
  let mouse = { x: -999, y: -999, in: false }, hover = null, sounding = null, shown = null, shownKey = '', sungKey = '', dwell = 0, lastX = -999, moved = false, wheel = 0, lastStep = 0, rot = 0, wrapOn = false, sp = 30;
  let fade = 0, fadeTo = 0, unlocked = false, lean = .5, phase = 0, level = .12, showLift = 0, loading = true, calm = false;
  let pick = pickAll(), choosing = false, lastChosen = -1, selMenu = '', selCollections = null, selBusy = false, more = null, moreEdit = false, moreBusy = false, collections = [], naming = false, hintKey = '';
  const chosen = new Set();
  const $ = selector => root.querySelector(selector);
  const months = i => getLocale() === 'ko' ? (i + 1) + '월' : ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][i];

  async function ask(path, method = 'GET', body) {
    return appRequest(path, { method, body, cache: 'no-store' });
  }
  const fileOps = { escapeHtml: esc, toast, onApplied: () => { closeMore(); close(true); if (choosing) setChoosing(false); reload(); } }, assetDelete = createAssetDelete(fileOps), assetMove = createAssetMove(fileOps);
  const picker = createReelPick({ ask, escapeHtml: esc, toast, media: 'audio', onPick: next => { pick = next; root.classList.remove('is-layer'); title(); close(true); reload(); } });
  const folders = createReelFolders({ ask, escapeHtml: esc, toast, media: 'audio', onChanged: () => reload() });
  const layerOpen = () => picker.isOpen() || folders.isOpen() || !!more;
  const title = () => { const text = pickLabel(pick, 'audio'); $('[data-ld-picked]').textContent = text ? ' › ' + text : ''; };
  function openLayer(which) { close(true); hush(); root.classList.add('is-layer'); if (which === 'pick') picker.open($('.lr-pick'), pick); else folders.open($('.lr-folders:not(.lr-pick)')); }
  function closeLayer() { const did = picker.escape() || folders.close(); if (!picker.isOpen() && !folders.isOpen()) root.classList.remove('is-layer'); return did; }

  // ── the sounds ──
  function make(item, i) {
    const k = kindOf(item), voice = spoken(k), h = rnd(i + 1), base = voice ? TEAL : GOLD;
    return { v: item, id: item.id, i, kind: k, duration: Number(item.duration || item.audio?.duration || 0), month: new Date(item.modified || 0).getMonth(), label: soundLabel(item), said: '', first: '', peaks: null, loud: 0, detail: null, asked: false,
      base, c: h < .5 ? mix(base, voice ? [84, 140, 152] : [170, 122, 70], (.5 - h) * 1.7) : mix(base, voice ? [214, 238, 240] : [244, 232, 208], (h - .5) * 1.7), al: .45 + .55 * rnd(i * 3.7 + 9),
      sx: 0, cy: 0, A: 0, sa: 0, amp: 0, pluck: 0, front: 0, li: -1 };
  }
  async function load(mine) {
    const items = []; let all = 0;
    for (let offset = 0; offset < MOST; offset += PAGE) { const read = await ask('/api/gallery/images?' + new URLSearchParams({ mediaType: 'audio', limit: PAGE, offset, ...pickQuery(pick) })); if (mine !== token || !root) return; items.push(...(read.items || [])); all = read.total ?? items.length; if (items.length >= all || !read.items?.length) break; }
    const keep = current()?.id; S = items.map(make); total = all; loading = false; root.classList.remove('is-loading'); for (const id of [...chosen]) if (!S.some(s => s.id === id)) chosen.delete(id);
    kinds(); arrange(keep); f = ft; lastStep = ft; shown = null; drawSel();
    if (door.want) { const id = door.want; door.want = ''; openById(id); }
  }
  function reload() { if (!root) return; const mine = ++token; return load(mine).catch(error => { if (mine === token && root) { loading = false; root.classList.remove('is-loading'); toast(L('소리를 불러오지 못했어요: ', 'The sounds could not be read: ') + error.message, { kind: 'error' }); } }); }
  const current = () => list[clamp(Math.round(ft), 0, list.length - 1)] || null;
  function arrange(keepId) {
    const keep = keepId ?? current()?.id, q = query;
    if (kind !== 'all' && !S.some(s => s.kind === kind)) kind = 'all';
    list = S.filter(s => (kind === 'all' || s.kind === kind) && (!q || found?.has(s.id) || (s.label + ' ' + (s.v.name || '') + ' ' + (s.v.audioCreation?.description || '') + ' ' + (s.v.audioCreation?.model || '') + ' ' + s.said).toLowerCase().includes(q)));
    if (order === 'length') list.sort((a, b) => a.duration - b.duration || a.i - b.i);
    S.forEach(s => { s.li = -1; }); list.forEach((s, j) => { s.li = j; });
    const at = keep ? list.findIndex(s => s.id === keep) : -1; ft = at >= 0 ? at : 0; if (at < 0) f = ft; shown = null;
    $('[data-ld-count]').textContent = list.length === total ? String(total) : list.length + ' / ' + total;
  }
  function kinds() {
    const n = k => S.filter(s => s.kind === k).length, words = [['all', L('모두', 'All'), S.length], ...KINDS.filter(n).map(k => [k, kindName(k), n(k)])];
    $('.ld-kinds').innerHTML = words.length > 2 ? words.map(([k, word, count]) => `<button type="button" data-ld-kind="${k}" class="${k === kind ? 'is-on' : ''}">${word}<i>${count}</i></button>`).join('') : '';
  }
  // The shape of a sound and what it says are read only when it comes to the middle or under the pointer.
  function learn(s) {
    if (!s || s.asked) return; s.asked = true; const mine = token;
    ask('/api/gallery/images/' + encodeURIComponent(s.id) + '/waveform?bins=96').then(read => { if (mine !== token) return; const peaks = (read.peaks || []).map(Number); if (peaks.length < 12) return; s.peaks = peaks; let best = -1, at = 0; for (let j = 2; j < peaks.length - 8; j++) { const v = peaks[j] + peaks[j + 1] + peaks[j + 2]; if (v > best) { best = v; at = j; } } s.loud = spoken(s.kind) ? 0 : at / peaks.length; }).catch(() => {});
    ask('/api/gallery/images/' + encodeURIComponent(s.id)).then(d => { if (mine !== token) return; took(s, d); }).catch(() => {});
  }
  function took(s, d) { s.detail = d; s.said = soundWords(d); s.first = firstLine(s.said); s.label = soundLabel(s.v, s.first); if (shown === s) shown = null; if (more?.s === s) drawMore(); }

  // ── hearing ──
  // The instrument's own voice while sounds pass the middle or the pointer runs across them: short sounds ring higher.
  function pluckTone(s, soft) {
    if (!unlocked || calm || choosing || (opened && fadeTo > 0)) return; try { ac ||= new AudioContext(); if (ac.state === 'suspended') ac.resume(); const t = ac.currentTime, o = ac.createOscillator(), o2 = ac.createOscillator(), v = ac.createGain(), f0 = 880 * Math.pow(2, -3.2 * big(s.duration));
      o.type = 'triangle'; o.frequency.value = f0; o2.type = 'sine'; o2.frequency.value = f0 * 2.01; v.gain.setValueAtTime(0, t); v.gain.linearRampToValueAtTime(soft ? .025 : .04, t + .006); v.gain.exponentialRampToValueAtTime(.0005, t + 1.1); o.connect(v); o2.connect(v); v.connect(ac.destination); o.start(t); o2.start(t); o.stop(t + 1.2); o2.stop(t + 1.2); } catch { /* the wave is silent without it */ }
  }
  function sound(s, from, loudly) {
    if (!s || !audio) return; if (s.v.availability === 'missing') { if (loudly) toast(L('이 소리의 파일을 찾을 수 없어요.', 'The file of this sound cannot be found.'), { kind: 'error' }); return; }
    const failed = error => { if (error?.name === 'AbortError') return; /* another sound took its place before it began */ if (loudly) toast(L('이 소리를 재생하지 못했어요.', 'This sound could not be played.'), { kind: 'error' }); };
    if (sounding !== s) { sounding = s; audio.src = s.v.audioUrl || '/api/gallery/images/' + encodeURIComponent(s.id) + '/file'; audio.volume = 0; fade = 0; const at = from ?? s.loud * s.duration; audio.addEventListener('loadedmetadata', () => { try { if (at > 0) audio.currentTime = at; } catch { /* starts at the beginning */ } }, { once: true }); audio.play().catch(failed); }
    else { if (from != null) audio.currentTime = from; audio.play().catch(failed); }
    fadeTo = 1;
  }
  const hush = () => { fadeTo = 0; };
  const toggle = () => { const cur = current(); if (!cur) return; if (sounding === cur && fadeTo > 0) hush(); else sound(cur, sounding === cur ? null : 0, true); };
  function go(n) {
    const len = list.length; if (!len) return; const to = wrapOn ? ((n % len) + len) % len : clamp(n, 0, len - 1), ring = len + SEAM;
    if (to !== ft) { if (wrapOn) { if (to - f > ring / 2) f += ring; else if (f - to > ring / 2) f -= ring; } ft = to; moved = true; hush(); if (naming) shown = null; naming = false; }
  }
  function open(s, quiet) { if (!s || choosing) return; go(s.li); opened = true; learn(s); if (Math.abs(f - ft) < .03) sound(s, 0, true); else moved = true; if (!quiet) onDetailChange({ type: 'audio', id: s.id }); }
  function close(quiet) { if (!opened) return false; opened = false; naming = false; shown = null; hush(); if (!quiet) onDetailChange(null); return true; }
  // A sound asked for from another screen or by its address.
  function openById(id) {
    if (opened && current()?.id === id) return; let s = list.find(x => x.id === id);
    if (!s && S.some(x => x.id === id)) { kind = 'all'; query = ''; found = null; $('.ld-find').value = ''; kinds(); arrange(id); s = list.find(x => x.id === id); }
    if (!s) { toast(L('이 소리는 지금 보이는 목록에 없어요', 'This sound is not among the ones shown'), { kind: 'error' }); return void onDetailChange(null, { replace: true }); }
    if (choosing) setChoosing(false); open(s, true);
  }

  // ── what is written under an opened sound ──
  function fill(s) {
    shown = s; shownKey = s ? s.id + '|' + s.label + '|' + s.first + '|' + s.v.favorite + '|' + list.length + '|' + (s.timing?.status || '') : ''; if (!s) return; const date = new Date(s.v.modified || 0);
    $('.ld-eye').textContent = `${EYE[s.kind]} · ${s.li + 1} / ${list.length}`; $('.ld-eye').style.color = rgba(s.base, 1);
    if (!naming) $('.ld-now h2').textContent = s.label;
    $('.ld-meta').innerHTML = [s.v.audioCreation?.model, clock(s.duration), date.toLocaleDateString(getLocale() === 'ko' ? 'ko-KR' : 'en', { month: 'long', day: 'numeric' })].filter(Boolean).map(esc).join(' · ') + `<button type="button" data-ld="name">${s.v.title ? L('이름 바꾸기', 'Rename') : L('이름 붙이기', 'Give it a name')}</button>`;
    // Words carry no times, so a song shows its mood instead of a line of lyrics; a voice shows what it says.
    const line = $('.ld-line'), mood = String(s.v.audioCreation?.description || '').split(',').map(x => x.trim()).filter(Boolean), rest = mood.length && cap(mood[0]) === s.label ? mood.slice(1) : mood;
    s.mood = rest.join(' · '); sungKey = '';
    if (spoken(s.kind)) { line.className = 'ld-line'; line.textContent = s.first && s.first !== s.label ? '“' + s.first + '”' : ''; } else { line.className = 'ld-line is-mood'; line.textContent = s.mood; }
    if (s.kind === 'music' && s.said && !s.timing && s.v.availability !== 'missing') void readTiming(s);
    const d = s.detail, again = d && (s.kind === 'music' ? openMusic && d.metadata?.music?.settings : s.kind === 'voice' ? openVoice && d.metadata?.voice?.settings : null), here = s.v.availability !== 'missing', b = (name, label) => `<button type="button" data-ld="${name}">${label}</button>`;
    $('.ld-acts').innerHTML = b('love', s.v.favorite ? L('즐겨찾기 빼기', 'Remove favourite') : L('즐겨찾기', 'Favourite')) + (again ? b('again', L('이 설정으로 다시 만들기', 'Make again with these settings')) : '') + (here && openVoice ? b('write', L('받아쓰기', 'Transcribe')) : '') + (here && s.timing?.ready && ['none', 'failed'].includes(s.timing.status) ? b('lyrics', L('가사 시간 맞추기', 'Place the lyrics')) : here && s.timing?.status === 'aligning' ? `<span class="ld-working">${L('가사 시간을 맞추는 중…', 'Placing the lyrics…')}</span>` : '')
      + (here ? `<a href="${esc(s.v.audioUrl || '')}" download="${esc(s.v.file || '')}">${L('내려받기', 'Download')}</a>` : '') + (here ? b('reminique', L('레미니크', 'Reminique')) : '') + b('more', L('자세히', 'Details'));
  }
  // When each lyric line of a song is sung, once the person has had it placed (the local lyric aligner, as on Home).
  async function readTiming(s, start = false) {
    if (s.timingAsking) return; s.timingAsking = true;
    try {
      const read = await ask('/api/library/music/' + encodeURIComponent(s.id) + '/lyric-timing', start ? 'POST' : 'GET');
      if (start && read.status === 'aligning') toast(L('가사 시간을 맞추고 있어요. 끝나면 노래를 따라 가사가 나와요.', 'Placing the lyrics. When it is done the line being sung follows the song.'));
      if (s.timing?.status === 'aligning' && read.status === 'failed') toast(read.note || L('이 노래의 가사 시간을 맞추지 못했어요.', 'The lyrics could not be placed on this song.'), { kind: 'error' });
      s.timing = read;
      if (read.status === 'aligning') setTimeout(() => { if (root && S.includes(s)) void readTiming(s); }, 2500);
    } catch (error) { if (start) toast(error.message, { kind: 'error' }); else s.timing = { status: 'unreadable' }; }
    finally { s.timingAsking = false; }
  }
  // The line being sung now, or the song's mood before its first line and between the lines' ends and the next one.
  function sungLine(cur) {
    const line = $('.ld-line'); if (!line || cur.timing?.status !== 'timed' || spoken(cur.kind)) return;
    const t = sounding === cur && !audio.paused ? audio.currentTime : -1, rows = cur.timing.lines || [];
    const row = t < 0 ? null : rows.findLast(item => item.start <= t + .15), live = row && t <= row.end + 2 ? row : null;
    const key = cur.id + '|' + (live ? rows.indexOf(live) : -1); if (key === sungKey) return; sungKey = key;
    line.className = live ? 'ld-line is-sung' : 'ld-line is-mood'; line.textContent = live ? live.text : cur.mood || '';
  }
  // Naming where it stands: the title becomes a field.
  function name() {
    const s = current(); if (!s || !opened) return; naming = true; const h2 = $('.ld-now h2'); h2.innerHTML = `<input class="ld-title" maxlength="160" aria-label="${L('제목', 'Title')}">`; const input = h2.firstElementChild; input.value = s.v.title || (junk.test(s.label) ? '' : s.label); input.focus(); input.select(); let settled = false;
    const done = async save => {
      if (settled) return; settled = true;
      if (save) { const text = input.value.trim(); try { await ask('/api/gallery/images/' + encodeURIComponent(s.id) + '/annotation', 'POST', { title: text }); s.v.title = text; s.label = soundLabel(s.v, s.first); if (s.detail) s.detail.title = text; } catch (error) { toast(L('제목을 저장하지 못했어요: ', 'The title was not saved: ') + error.message, { kind: 'error' }); } }
      naming = false; shown = null;
    };
    input.addEventListener('keydown', event => { event.stopPropagation(); if (event.key === 'Enter') done(true); else if (event.key === 'Escape') done(false); }); input.addEventListener('blur', () => done(false));
  }

  // ── the details, as plain text over the wave ──
  const number = value => Number(value || 0).toLocaleString(getLocale() === 'ko' ? 'ko-KR' : 'en-US');
  function openMore(s) {
    if (!s) return; more = { s }; moreEdit = false; hush(); root.classList.add('is-more'); drawMore();
    ask('/api/gallery/images/' + encodeURIComponent(s.id)).then(d => { if (more?.s === s) { took(s, d); } }).catch(error => { if (more?.s === s) toast(error.message, { kind: 'error' }); });
    ask('/api/gallery/collections?mediaType=audio').then(read => { collections = read.items || []; if (more?.s === s) drawMore(); }).catch(() => {});
  }
  function closeMore() { if (!more) return false; more = null; moreEdit = false; root?.classList.remove('is-more'); return true; }
  function drawMore() {
    const { s } = more, d = s.detail, v = d || s.v, set = d?.metadata?.music?.settings || d?.metadata?.voice?.settings || d?.metadata?.radio?.settings || {}, a = v.audio || {};
    const style = set.style || set.instruction || s.v.audioCreation?.description || '', words = s.said, tags = d?.annotation?.tags || [], notes = d?.annotation?.notes || '', mine = new Set((d?.collections || []).map(c => typeof c === 'string' ? c : c.id));
    const fact = (label, value) => value ? `<dt>${label}</dt><dd>${esc(String(value))}</dd>` : '', flow = d?.metadata?.workflow || d?.metadata?.promptGraph, here = v.availability !== 'missing';
    $('.ld-more').innerHTML = `<div class="ld-more-in"><header><small style="color:${rgba(s.base, 1)}">${EYE[s.kind]}</small><h2>${esc(s.label)}</h2></header><div class="ld-more-cols">
      <section class="ld-more-words"><h4>${s.kind === 'music' ? L('가사', 'Lyrics') : L('말', 'Words')}</h4>${words ? `<p class="ld-said">${esc(words)}</p>` : `<p class="ld-none">${d ? (s.kind === 'music' ? L('가사가 남아 있지 않아요', 'No lyrics were kept') : L('글이 남아 있지 않아요', 'No text was kept')) : L('읽는 중…', 'Reading…')}</p>`}${s.timing?.status === 'too-long' ? `<p class="ld-none">${L(`가사 시간 맞추기는 ${s.timing.limit}초까지의 노래만 돼요. 이 노래는 ${Math.round(s.timing.duration)}초예요.`, `Lyric timing works for songs up to ${s.timing.limit} seconds; this one is ${Math.round(s.timing.duration)} seconds.`)}</p>` : ''}</section>
      <section><h4>${L('만든 정보', 'How it was made')}</h4>${style ? `<p class="ld-style">${esc(style)}</p>` : ''}<dl>${fact(L('종류', 'Kind'), kindName(s.kind))}${fact(L('모델', 'Model'), s.v.audioCreation?.model || set.modelId || set.model)}${fact(L('길이', 'Length'), clock(s.duration))}${fact(L('언어', 'Language'), set.language)}${fact('Seed', set.seed)}${fact(L('날짜', 'Date'), new Date(v.modified || 0).toLocaleString(getLocale() === 'ko' ? 'ko-KR' : 'en'))}</dl>
        <h4 class="is-next">${L('파일', 'File')}</h4><dl>${fact(L('이름', 'Name'), v.file)}${fact(L('형식', 'Format'), [String(v.format || '').toUpperCase(), a.codec && a.codec !== v.format ? a.codec : '', a.sampleRate ? number(a.sampleRate) + ' Hz' : '', a.channels ? (a.channels === 1 ? 'mono' : a.channels === 2 ? 'stereo' : a.channels + ' ch') : ''].filter(Boolean).join(' · '))}${fact(L('크기', 'Size'), v.size ? (v.size / 1048576).toFixed(1) + ' MB' : '')}${fact(L('있는 곳', 'Where'), d?.path || [v.sourceName, v.folder].filter(Boolean).join(' › '))}</dl>${here ? '' : `<p class="ld-none">${L('파일을 찾을 수 없어요. 기록만 남아 있어요.', 'The file cannot be found. Only its record remains.')}</p>`}</section>
      <section><h4>${L('태그와 메모', 'Tags and notes')}</h4>${!d ? `<p class="ld-none">${L('읽는 중…', 'Reading…')}</p>` : moreEdit ? `<form class="ld-note" data-ld-note><input name="tags" maxlength="2000" autocomplete="off" placeholder="${L('태그 · 쉼표로 나눠요', 'Tags · separate with commas')}" value="${esc(tags.join(', '))}"><textarea name="notes" maxlength="4000" rows="4" placeholder="${L('메모', 'Notes')}">${esc(notes)}</textarea><div><button type="submit"${moreBusy ? ' disabled' : ''}>${L('저장', 'Save')}</button><button type="button" data-ld="note-cancel">${L('그만두기', 'Cancel')}</button></div></form>`
        : `${tags.length ? `<p class="ld-tags">${tags.map(tag => `<i>${esc(tag)}</i>`).join('')}</p>` : ''}${notes ? `<p class="ld-notes">${esc(notes)}</p>` : ''}${!tags.length && !notes ? `<p class="ld-none">${L('아직 없어요', 'None yet')}</p>` : ''}<button type="button" class="ld-word" data-ld="note-edit">${tags.length || notes ? L('고치기', 'Edit') : L('적기', 'Write')}</button>`}
        <h4 class="is-next">${L('컬렉션', 'Collections')}</h4>${collections.length ? `<p class="ld-cols">${collections.map(c => `<button type="button" data-ld="collect" data-id="${esc(c.id)}" class="${mine.has(c.id) ? 'is-on' : ''}"${d && !moreBusy ? '' : ' disabled'}>${esc(c.name)}</button>`).join('')}</p>` : `<p class="ld-none">${L('아직 컬렉션이 없어요. 왼쪽 위 글자를 눌러 만들 수 있어요.', 'No collections yet. Make one from the title at the top left.')}</p>`}
        <h4 class="is-next">${L('이 소리로', 'With this sound')}</h4><p class="ld-do">${flow && openWorkflow ? `<button type="button" data-ld="flow">${L('워크플로 열기', 'Open the workflow')}</button>` : ''}<button type="button" data-ld="move"${here ? '' : ' disabled'}>${L('옮기기', 'Move')}</button><button type="button" class="is-risky" data-ld="delete">${L('지우기…', 'Delete…')}</button></p></section>
    </div></div><button type="button" class="ld-close" data-ld="more-close" aria-label="${L('닫기', 'Close')}">✕</button>`;
  }
  async function saveNote(form) {
    const s = more?.s, d = s?.detail, at = more; if (!d || moreBusy) return; const data = new FormData(form), tags = [...new Set(String(data.get('tags') || '').split(/[,\n]/).map(x => x.trim()).filter(Boolean))], notes = String(data.get('notes') || '');
    if (tags.length > 50 || tags.some(x => [...x].length > 80)) return toast(L('태그는 50개까지, 하나에 80자까지예요', 'Up to 50 tags of 80 characters each'), { kind: 'error' });
    moreBusy = true;
    try { const saved = await ask('/api/gallery/images/' + encodeURIComponent(d.id) + '/annotation', 'POST', { tags, notes }); d.annotation = { ...d.annotation, ...(saved.annotation || { tags, notes }) }; moreEdit = false; toast(L('저장했어요', 'Saved'), { kind: 'success' }); }
    catch (error) { toast(L('저장하지 못했어요: ', 'Could not save: ') + error.message, { kind: 'error' }); }
    moreBusy = false; if (more === at) drawMore();
  }
  async function act(what, el) {
    if (what === 'pick' || what === 'folders') return openLayer(what);
    if (what === 'choose') return setChoosing(!choosing);
    if (what === 'more-close') return void closeMore();
    if (what.startsWith('sel-')) return selAct(what, el);
    if (what === 'prev' || what === 'next') return go(ft + (what === 'next' ? 1 : -1));
    if (what === 'play') return toggle();
    if (what === 'name') return name();
    const s = more?.s || current(); if (!s) return; const v = s.v;
    try {
      if (what === 'reminique') { hush(); return openReminique({id:s.id, esc, signal:off.signal}); }
      if (what === 'lyrics') return readTiming(s, true);
      if (what === 'more') return openMore(s);
      if (what === 'note-edit' || what === 'note-cancel') { moreEdit = what === 'note-edit'; return drawMore(); }
      if (what === 'love') { const read = await ask('/api/gallery/images/' + encodeURIComponent(v.id) + '/favorite', 'POST', { favorite: !v.favorite }); v.favorite = !!read.favorite; shown = null; return; }
      if (what === 'move') return assetMove.open({ ...(s.detail || v), kind: 'image' });
      if (what === 'delete') return assetDelete.open({ ...(s.detail || s.v), kind: 'image' });
      const d = s.detail || await ask('/api/gallery/images/' + encodeURIComponent(v.id)), source = { type: 'gallery', id: v.id }; if (!s.detail) took(s, d);
      if (what === 'again') { if (s.kind === 'music') await openMusic?.({ settings: d.metadata.music.settings, sourceReference: source }); else await openVoice?.({ settings: d.metadata.voice.settings, referenceSource: d.metadata.voice.referenceSource || d.metadata.voice.source || null, kind: 'tts', title: v.title || d.metadata.audio?.title || v.file, sourceReference: source }); }
      else if (what === 'write') await openVoice?.({ kind: 'stt', source: { assetId: v.id, name: v.file }, title: v.file });
      else if (what === 'flow') await openWorkflow?.({ name: d.name, workflow: d.metadata.workflow || d.metadata.promptGraph, format: d.metadata.workflow ? 'comfy-ui' : 'comfy-api', source });
      else if (what === 'collect' && !moreBusy) {
        const id = el?.dataset.id, ids = new Set((d.collections || []).map(c => typeof c === 'string' ? c : c.id)), at = more; ids.has(id) ? ids.delete(id) : ids.add(id); moreBusy = true; drawMore();
        try { await ask('/api/gallery/images/' + encodeURIComponent(d.id) + '/collections', 'POST', { ids: [...ids] }); d.collections = [...ids]; } finally { moreBusy = false; if (more === at) drawMore(); }
      }
    } catch (error) { toast(L('하지 못했어요: ', 'Could not do it: ') + error.message, { kind: 'error' }); }
  }

  // ── choosing several ──
  const chosenList = () => S.filter(s => chosen.has(s.id)).map(s => s.v);
  function setChoosing(on) { choosing = on; if (on) close(); else { chosen.clear(); lastChosen = -1; selMenu = ''; } root.classList.toggle('is-choosing', on); $('[data-ld="choose"]').classList.toggle('is-on', on); drawSel(); }
  function mark(s, event) {
    if (event.shiftKey && lastChosen >= 0 && list[lastChosen]) { const a = Math.min(lastChosen, s.li), b = Math.max(lastChosen, s.li); for (let j = a; j <= b && chosen.size < 500; j++) chosen.add(list[j].id); }
    else if (chosen.has(s.id)) chosen.delete(s.id); else if (chosen.size < 500) chosen.add(s.id); else toast(L('한 번에 500개까지 고를 수 있어요', 'Up to 500 can be chosen at once'));
    lastChosen = s.li; drawSel();
  }
  function drawSel() {
    const box = $('.ld-sel'); if (!choosing) { box.innerHTML = ''; return; }
    const n = chosen.size, here = n > 0 && chosenList().every(v => v.availability !== 'missing'), b = (name, label, dim, cls = '') => `<button type="button" data-ld="${name}"${cls ? ` class="${cls}"` : ''}${dim ? ' disabled' : ''}>${label}</button>`;
    const menu = selMenu ? `<div class="ld-sel-menu"><h4>${selMenu === 'add' ? L('어느 컬렉션에 넣을까요', 'Add to which collection') : L('어느 컬렉션에서 뺄까요', 'Take out of which collection')}</h4>${!selCollections ? `<p>${L('읽는 중…', 'Reading…')}</p>` : selCollections.length ? selCollections.map(c => `<button type="button" data-ld="sel-collection" data-id="${esc(c.id)}">${esc(c.name)}</button>`).join('') : `<p>${L('아직 컬렉션이 없어요. 왼쪽 위 글자를 눌러 만들 수 있어요.', 'No collections yet. Make one from the title at the top left.')}</p>`}</div>` : '';
    box.innerHTML = menu + `<b>${n ? L(number(n) + '개 고름', number(n) + ' chosen') : L('막대를 눌러 고르세요 · Shift를 누른 채 누르면 사이의 것까지', 'Click bars to choose · Shift-click takes everything between')}</b>${n ? b('sel-love', L('즐겨찾기', 'Favourite'), selBusy) + b('sel-unlove', L('즐겨찾기 풀기', 'Unfavourite'), selBusy) + b('sel-add', L('컬렉션에 넣기', 'Add to collection'), selBusy, selMenu === 'add' ? 'is-on' : '') + b('sel-take', L('컬렉션에서 빼기', 'Take out of collection'), selBusy, selMenu === 'take' ? 'is-on' : '') + b('sel-move', L('옮기기', 'Move'), selBusy || !here) + b('sel-delete', L('지우기', 'Delete'), selBusy, 'is-risky') + b('sel-clear', L('고르기 풀기', 'Clear')) : ''}${b('choose', L('끝내기', 'Done'))}`;
  }
  async function selAct(what, el) {
    if (what === 'sel-clear') { chosen.clear(); lastChosen = -1; selMenu = ''; return drawSel(); }
    const items = chosenList(); if (!items.length) return;
    if (what === 'sel-move') return assetMove.open(items.map(v => ({ ...v, kind: 'image' })));
    if (what === 'sel-delete') return assetDelete.open(items.map(v => ({ ...v, kind: 'image' })));
    if (what === 'sel-add' || what === 'sel-take') {
      const want = what === 'sel-add' ? 'add' : 'take'; selMenu = selMenu === want ? '' : want; drawSel(); if (!selMenu) return;
      try { selCollections = (await ask('/api/gallery/collections?mediaType=audio')).items || []; } catch (error) { selCollections = []; toast(error.message, { kind: 'error' }); }
      return drawSel();
    }
    const ids = items.map(v => v.id), body = what === 'sel-collection' ? { ids, action: 'collection', collectionId: el.dataset.id, mode: selMenu === 'take' ? 'remove' : 'add' } : { ids, action: 'favorite', favorite: what === 'sel-love' };
    selBusy = true; drawSel();
    try {
      await ask('/api/gallery/batch', 'POST', body);
      if (what === 'sel-collection') { toast(selMenu === 'take' ? L(`${ids.length}개를 컬렉션에서 뺐어요`, `${ids.length} taken out of the collection`) : L(`${ids.length}개를 컬렉션에 넣었어요`, `${ids.length} added to the collection`), { kind: 'success' }); selMenu = ''; }
      else { for (const v of items) v.favorite = what === 'sel-love'; shown = null; toast(what === 'sel-love' ? L(`${ids.length}개를 즐겨찾기에 넣었어요`, `${ids.length} added to favourites`) : L(`${ids.length}개를 즐겨찾기에서 뺐어요`, `${ids.length} removed from favourites`), { kind: 'success' }); }
    } catch (error) { toast(L('바꾸지 못했어요: ', 'Could not change it: ') + error.message, { kind: 'error' }); }
    selBusy = false; drawSel();
  }

  // ── finding ──
  function find(text) {
    query = text.trim().toLowerCase(); found = null; arrange(); clearTimeout(findTimer); const mine = ++findSeq; if (!query) return;
    // Lyrics, spoken text, tags and notes are found by the library's own search; names and styles are matched here at once.
    findTimer = setTimeout(async () => { try { const read = await ask('/api/gallery/images?' + new URLSearchParams({ mediaType: 'audio', limit: 200, q: query, ...pickQuery(pick) })); if (mine !== findSeq || !root) return; found = new Set((read.items || []).map(item => item.id)); arrange(); } catch { /* the names matched here are still shown */ } }, 260);
  }

  // ── drawing ──
  function pal(x, t) { const h = (((x / W * 230 + t * 38) % 360) + 360) % 360, sat = .62, lig = .7, q = lig + sat - lig * sat, p = 2 * lig - q, f2 = v => { v = ((v % 1) + 1) % 1; return v < 1 / 6 ? p + (q - p) * 6 * v : v < .5 ? q : v < 2 / 3 ? p + (q - p) * (2 / 3 - v) * 6 : p; }; return [f2(h / 360 + 1 / 3), f2(h / 360), f2(h / 360 - 1 / 3)].map(v => Math.round(v * 255)); }
  // The wave is a shape fixed on the screen; the sounds pass through it, one bar each.
  const Yc = (x, t) => { const u = x / W; return mid + H * .06 * Math.sin(u * 6.3 + 1 + Math.sin(t * .25) * .3) + H * .018 * Math.sin(u * 14 + 2 - t * .15); };
  const Hh = x => { const u = clamp(x / W, 0, 1); return H * .2 * (.16 + .84 * Math.abs(Math.sin(u * 10.4 + .6)) * (.45 + .55 * Math.pow(Math.sin(u * 3.3 + 1.1), 2))) * Math.pow(Math.sin(Math.PI * u), .45) * (.6 + .4 * Math.abs(Math.sin(x * .21 / K))); };
  function resize() {
    const r = devicePixelRatio || 1; W = root.clientWidth; H = root.clientHeight; if (!W || !H) return; K = Math.min(W / 1920, H / 1080) * (W < 1500 ? 1.12 : 1); T = Math.max(K, .8); root.style.setProperty('--k', T.toFixed(4)); root.classList.toggle('is-narrow', W < 1400); root.classList.toggle('is-short', H < 820);
    cv.width = Math.round(W * r); cv.height = Math.round(H * r); g.setTransform(r, 0, 0, r, 0, 0);
  }
  function icon(s, x, y, R, a, playing, t, full) {
    const show = full ? showLift : 0, c = show > .01 ? mix(s.base, pal(W * (.5 + .3 * Math.sin(t * .5)), t), show * .8) : s.base;
    if (!spoken(s.kind)) {
      g.beginPath(); g.arc(x, y, R, 0, 7); g.fillStyle = `rgba(35,32,29,${a})`; g.fill(); g.strokeStyle = rgba(c, a * .9); g.lineWidth = (full ? 1.6 : 1.2) * K; g.stroke();
      if (full) for (const q of [.84, .7, .56, .42]) { g.beginPath(); g.arc(x, y, R * q, 0, 7); g.strokeStyle = rgba(c, a * .22); g.lineWidth = K; g.stroke(); g.beginPath(); g.arc(x, y, R * q, rot + q * 9, rot + q * 9 + .7 + show * .9); g.strokeStyle = rgba(show > .01 ? mix(c, pal(q * W * 2.4, t * 1.4), show) : c, a * (.5 + .4 * show)); g.lineWidth = (1 + show * .8) * K; g.stroke(); }
      else { g.beginPath(); g.arc(x, y, R * .72, 0, 7); g.strokeStyle = rgba(c, a * .4); g.lineWidth = K; g.stroke(); }
      g.beginPath(); g.arc(x, y, R * .2, 0, 7); g.fillStyle = rgba(c, a); g.fill();
      if (full) { g.beginPath(); g.arc(x, y, R * .04, 0, 7); g.fillStyle = `rgba(27,26,25,${a})`; g.fill(); g.beginPath(); g.moveTo(x + Math.cos(rot) * R * .09, y + Math.sin(rot) * R * .09); g.lineTo(x + Math.cos(rot) * R * .17, y + Math.sin(rot) * R * .17); g.strokeStyle = `rgba(27,26,25,${a * .7})`; g.lineWidth = 2 * K; g.stroke(); }
    } else {
      g.beginPath(); g.arc(x, y, R, 0, 7); g.fillStyle = `rgba(30,38,40,${a})`; g.fill(); g.strokeStyle = rgba(c, a * .9); g.lineWidth = (full ? 1.6 : 1.2) * K; g.stroke();
      const n = full ? 17 : 5, gap = R * (full ? 1.2 : 1) / n; g.lineCap = 'round'; g.lineWidth = Math.max(1.5, gap * .34); g.strokeStyle = rgba(c, a);
      for (let k = 0; k < n; k++) { const p = s.peaks ? s.peaks[Math.floor((k + .5) * s.peaks.length / n)] || .3 : .25 + .5 * rnd(s.i * 5.1 + k * 2.3), h = R * .55 * (.15 + p) * Math.sin(Math.PI * (k + .7) / (n + .4)) * (playing ? .65 + .35 * Math.sin(t * 9 + k * 1.3) : 1), bx = x + (k - (n - 1) / 2) * gap; g.beginPath(); g.moveTo(bx, y - h); g.lineTo(bx, y + h); g.stroke(); } g.lineCap = 'butt';
    }
  }
  // The same light as Create › Voice: four layered lines, each a soft glow under a crisp stroke, fading into the dark at
  // both ends, leaning toward the pointer and swelling while a sound plays.
  function lightLines(c, to, t) {
    level += (to - level) * .05; lean += ((mouse.in ? clamp(.5 + (mouse.x / W - .5) * .5, .25, .75) : .5) - lean) * .04; if (!calm) phase += .016 * (.9 + level * 2.6);
    const amp = Math.min(H * .2, 14 * K + level * H * .2), grd = g.createLinearGradient(0, 0, W, 0); grd.addColorStop(0, rgba(c, 0)); if (showLift > .01) for (const [at, al] of [[.14, .5], [.3, .9], [.5, 1], [.7, .9], [.86, .5]]) grd.addColorStop(at, rgba(mix(c, pal(at * W, t), showLift * .9), al)); else grd.addColorStop(clamp(lean, .15, .85), rgba(c, 1)); grd.addColorStop(1, rgba(c, 0));
    g.save(); g.strokeStyle = grd; g.lineCap = 'round'; const centre = lean * W, spread = W * .62;
    for (const [scale, wv, offset, weight, alpha] of LINES) {
      g.beginPath(); for (let x = 0; x <= W; x += 6) { const d = (x - centre) / spread, env = Math.exp(-d * d * 2.2), y = Yc(x, t) + Math.sin(x / W * Math.PI * 2 * wv + phase * (1 + scale) + offset) * amp * scale * env * (.75 + .25 * Math.sin(x * .03 / K + phase + offset)); x ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.globalAlpha = alpha * .35; g.lineWidth = weight * 6 * K; g.filter = 'blur(' + Math.max(1, Math.round(6 * K)) + 'px)'; g.stroke();
      g.globalAlpha = alpha * .9; g.lineWidth = weight * K; g.filter = 'none'; g.stroke();
    }
    g.restore();
  }
  function step(now) {
    if (!root) return; raf = requestAnimationFrame(step); if (!W || !H) return; const time = now / 1000, t = calm ? 0 : time, busy = layerOpen();
    f += (ft - f) * (calm ? 1 : .13); fade += (fadeTo - fade) * .12; audio.volume = clamp(fade, 0, 1); O += ((opened ? 1 : 0) - O) * (calm ? 1 : .09); const oe = ease(clamp(O, 0, 1)); mid = H * lerp(.47, .385, oe);
    if (fadeTo === 0 && fade < .02 && !audio.paused) { audio.pause(); sounding = null; }
    const cur = current(), n = list.length, cx = W / 2; sp = clamp(W / Math.max(1, n), 17 * K, 46 * K); wrapOn = n * sp >= W * .9; const extra = Math.max(1, Math.round(sp / (11.6 * K)) - 1), playing = cur && sounding === cur && fadeTo > 0;
    if (playing && !calm) rot += .012;
    const ring = n + (wrapOn ? SEAM : 0), near = n ? ((Math.round(f) % ring) + ring) % ring : 0, marked = list[near] || null; if (near !== lastStep && marked) { lastStep = near; marked.pluck = 1; pluckTone(marked, true); }
    if (marked) learn(marked);
    if (cur !== shown || (cur && shownKey !== cur.id + '|' + cur.label + '|' + cur.first + '|' + cur.v.favorite + '|' + n + '|' + (cur.timing?.status || ''))) fill(cur); if (opened && cur) sungLine(cur);
    for (const s of S) {
      s.pluck *= .95; s.amp += ((s === sounding && fadeTo > 0 ? 1 : 0) - s.amp) * .08; if (s.li < 0) { s.sa = 0; s.front = 0; continue; }
      let d = s.li - f; if (wrapOn) d = (((d + ring / 2) % ring) + ring) % ring - ring / 2;
      s.sx = cx + d * sp; s.cy = Yc(s.sx, t); s.A = Hh(s.sx) * (.8 + .4 * big(s.duration)); s.front = clamp(1 - Math.abs(d), 0, 1);
      s.sa += (clamp(Math.min(s.sx - 20 * K, W - 20 * K - s.sx) / (200 * K), 0, 1) - s.sa) * .25;
    }
    const R = cur ? RMAX * K * ease(cur.front) * oe : 0, onDisc = cur && opened && Math.hypot(mouse.x - cur.sx, mouse.y - cur.cy) < R;
    // The pointer finds the bar it is on.
    let hit = null; if (mouse.in && !busy && !onDisc) { const s = barAt(mouse); if (s && (s.front < .5 || choosing)) hit = s; }
    if (!busy) for (const s of list) if (s.front < .5 && lastX > -900 && (lastX - s.sx) * (mouse.x - s.sx) < 0 && Math.abs(mouse.y - s.cy) < s.A + 20 * K) { s.pluck = 1; pluckTone(s); }
    lastX = mouse.in && !busy ? mouse.x : -999;
    if (hit !== hover) { hover = hit; dwell = now; if (hover) learn(hover); if (!hover && !(opened && sounding === cur)) hush(); }
    if (hover && unlocked && !opened && !choosing && now - dwell > 280 && (sounding !== hover || fadeTo === 0)) sound(hover);
    if (moved && Math.abs(f - ft) < .03) { moved = false; if (opened && cur) { sound(cur, 0, true); if (/[?&]asset=/.test(location.hash) && !location.hash.includes('asset=' + encodeURIComponent(cur.id))) history.replaceState(history.state, '', location.hash.replace(/asset=[^&]*/, 'asset=' + encodeURIComponent(cur.id))); } }
    const onMid = cur && !opened && Math.abs(mouse.x - cur.sx) < 60 * K && mouse.y > cur.cy - cur.A - 150 * K && mouse.y < cur.cy + cur.A + 30 * K; cv.style.cursor = hover || onDisc || onMid ? 'pointer' : 'default';
    g.clearRect(0, 0, W, H);
    const c0 = cur ? cur.base : GOLD, rad = g.createRadialGradient(cx, mid, 0, cx, mid, H * .8); rad.addColorStop(0, 'rgba(58,53,47,.75)'); rad.addColorStop(.5, 'rgba(40,37,34,.3)'); rad.addColorStop(1, 'rgba(27,26,25,0)'); g.fillStyle = rad; g.fillRect(0, 0, W, H);
    const lift = cur ? cur.amp : 0; showLift = lift;
    lightLines(c0, .16 + .7 * lift, t);
    g.lineCap = 'round';
    for (const s of list) {
      if (s.sa < .02) continue; const picked = choosing && chosen.has(s.id), c = lift > .01 ? mix(s.c, pal(s.sx, t), lift * .9) : s.c, on = !choosing && (s === hover || s === marked), h = s.A * (1 + (on ? .14 : 0) + .3 * s.pluck * Math.sin(time * 26) + .16 * lift * Math.sin(t * 7 + s.sx * .02));
      // While choosing, the rest of the wave goes dim; a chosen bar is white and thick with a filled mark over it, and the bar under the pointer shows the empty mark it would get.
      const aim = choosing && s === hover && !picked;
      if (picked) { g.save(); g.shadowColor = `rgba(255,250,235,${.7 * s.sa})`; g.shadowBlur = 16 * K; g.lineWidth = 6.5 * K; g.strokeStyle = `rgba(250,246,236,${s.sa})`; g.beginPath(); g.moveTo(s.sx, s.cy - h); g.lineTo(s.sx, s.cy + h); g.stroke(); g.restore(); }
      else { g.lineWidth = (on ? 5 : 3.2) * K; g.strokeStyle = choosing ? rgba(s.c, s.sa * (aim ? .9 : .3)) : on ? rgba(lift > .01 ? mix(s.base, pal(s.sx, t), lift * .9) : s.base, s.sa) : rgba(c, s.sa * lerp(s.al, .5 + .5 * s.al, lift)); g.beginPath(); g.moveTo(s.sx, s.cy - h); g.lineTo(s.sx, s.cy + h); g.stroke(); }
      if (picked || aim) { const my = s.cy - h - 20 * K, mr = 8.5 * K; g.beginPath(); g.arc(s.sx, my, mr, 0, 7); if (picked) { g.fillStyle = `rgba(250,246,236,${s.sa})`; g.fill(); g.beginPath(); g.moveTo(s.sx - mr * .45, my + mr * .02); g.lineTo(s.sx - mr * .1, my + mr * .38); g.lineTo(s.sx + mr * .48, my - mr * .34); g.strokeStyle = `rgba(27,26,25,${s.sa})`; g.lineWidth = 1.9 * K; g.stroke(); } else { g.strokeStyle = `rgba(236,231,220,${.7 * s.sa})`; g.lineWidth = 1.4 * K; g.stroke(); } }
    }
    // The wave is a frame that is always there: faint bars fill the whole width, and a sound is one of them lit up.
    // Between the newest and the first sound the bars stay low, so the join can still be seen.
    { const m = extra + 1, p = sp / m, turn = Math.max(1, ring * m), k0 = Math.floor(f * m - (cx + 30) / p), k1 = Math.ceil(f * m + (W - cx + 30) / p);
      for (let k = k0; k <= k1; k++) { const kk = wrapOn ? ((k % turn) + turn) % turn : k, at = kk / m; if (kk % m === 0 && at >= 0 && at < n) continue;
        const x = cx + (k - f * m) * p, y = Yc(x, t), quiet = wrapOn && at > n - 1 ? .4 : 1, own = n ? list[clamp(Math.round(at), 0, n - 1)] : null, v = rnd(kk * 7.3 + 2.1), v2 = rnd(kk * 1.9 + 5.7), base = own ? own.c : GOLD, c = lift > .01 ? mix(base, pal(x, t), lift * .9) : base;
        const hh = Hh(x) * (.16 + .84 * v * v) * quiet * (1 + .16 * lift * Math.sin(t * 7 + x * .02)), fadeX = clamp(Math.min(x - 20 * K, W - 20 * K - x) / (200 * K), 0, 1);
        g.lineWidth = (1.3 + 1.3 * v2) * K; g.strokeStyle = rgba(c, fadeX * (.2 + .38 * v2) * (quiet < 1 ? .7 : 1) * (choosing ? .45 : 1)); g.beginPath(); g.moveTo(x, y - hh); g.lineTo(x, y + hh); g.stroke(); } }
    if (!n) { g.font = `${Math.round(22 * T)}px Georgia, "Noto Serif KR", "Nanum Myeongjo", serif`; g.textAlign = 'center'; g.textBaseline = 'top'; g.fillStyle = 'rgba(236,231,220,.62)'; g.fillText(loading ? L('소리를 읽는 중…', 'Reading the sounds…') : S.length || query || pick.view !== 'all' || pick.format ? L('찾는 소리가 없습니다', 'No sound matches') : L('아직 소리가 없습니다 · 만들기에서 첫 소리를 만들어 보세요', 'No sounds yet · make your first one in Create'), cx, mid + H * .25); }
    g.lineCap = 'butt';
    // Where the row begins and ends, and which month each stretch is from.
    if (n && oe < .98) { g.font = `${Math.round(15 * T)}px "Pretendard Variable", Pretendard, "Malgun Gothic", sans-serif`; g.textBaseline = 'top'; const y = mid + H * .245, see = 1 - oe, taken = [], recent = order === 'recent', pad = 18 * K;
      // A label is drawn only where it has room: the two ends of the row first, then the months.
      const put = (x, text, a, align, tick, must) => { const w = g.measureText(text).width, x0 = align === 'right' ? x - 8 * K - w : x + 8 * K, x1 = x0 + w; if (!must && taken.some(([p, q]) => x0 < q + pad && x1 > p - pad)) return; taken.push([x0, x1]); g.fillStyle = tick; g.fillRect(x, y - 12 * K, 1, 8 * K); g.textAlign = 'left'; g.fillStyle = `rgba(236,231,220,${a * see})`; g.fillText(text, x0, y); };
      const a = list[0], z = list[n - 1]; if (a.sa > .05) put(a.sx - sp / 2, recent ? (pick.sort === 'oldest' ? L('처음 · ', 'First · ') : L('최근 · ', 'Newest · ')) + months(a.month) : L('짧은 것', 'Shortest'), a.sa * .8, 'left', rgba(a.base, a.sa * .7 * see), true);
      if (z.sa > .05 && n > 1) put(z.sx + sp / 2, recent ? (pick.sort === 'oldest' ? L('최근', 'Newest') : L('처음', 'First')) : L('긴 것', 'Longest'), z.sa * .5, 'right', `rgba(236,231,220,${z.sa * .3 * see})`, false);
      if (recent) { let was = -1; list.forEach((s, j) => { if (j && s.month !== was && s.sa > .05) put(s.sx - sp / 2, months(s.month), s.sa * .34, 'left', `rgba(236,231,220,${s.sa * .16 * see})`, false); was = s.month; }); } }
    // Only a chosen sound grows out of its bar: a record for music, a ring with its voice for speech.
    for (const s of list.filter(s => s.front > .02).sort((a, b) => a.front - b.front)) { const r = RMAX * K * ease(s.front) * oe; if (r < 1) continue; const a = clamp(r / (40 * K), 0, 1), c = s === cur && lift > .01 ? mix(s.base, pal(W * (.5 + .3 * Math.sin(t * .5)), t), lift * .8) : s.base; g.save(); g.shadowColor = rgba(c, (.3 + .2 * s.amp) * a); g.shadowBlur = 70 * K; g.beginPath(); g.arc(s.sx, s.cy, r, 0, 7); g.fillStyle = 'rgba(30,28,26,1)'; g.fill(); g.restore(); icon(s, s.sx, s.cy, r, a, playing && s === cur, time, r > 60 * K);
      if (sounding === s && audio.duration && s.front > .8) { const p = audio.currentTime / audio.duration; g.beginPath(); g.arc(s.sx, s.cy, r + 12 * K, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p); g.strokeStyle = rgba(c, s.amp * oe); g.lineWidth = 2.5 * K; g.lineCap = 'round'; g.stroke(); g.lineCap = 'butt'; } }
    // A small sign over the bar the pointer is on, or over the one standing in the middle.
    const tag = $('.ld-tag'), who = choosing ? null : hover || marked, sa = busy ? 0 : hover ? 1 : clamp(1 - O * 2.5, 0, 1);
    if (who && sa > .02) { const y = who.cy - who.A - 78 * K, c = who.base; g.setLineDash([3 * K, 5 * K]); g.beginPath(); g.moveTo(who.sx, y + 32 * K); g.lineTo(who.sx, who.cy - who.A - 14 * K); g.strokeStyle = rgba(c, .5 * sa); g.lineWidth = K; g.stroke(); g.setLineDash([]); icon(who, who.sx, y, 28 * K, sa, sounding === who, time, false);
      tag.style.left = clamp(who.sx, 220 * K, W - 220 * K) + 'px'; tag.style.top = y - 40 * K - 4 * T + 'px'; const text = who.label.length > 40 ? who.label.slice(0, 39) + '…' : who.label, sub = EYE[who.kind] + ' · ' + clock(who.duration) + (who.v.favorite ? ' · ★' : ''); if (tag.firstChild.textContent !== text) tag.firstChild.textContent = text; if (tag.lastChild.textContent !== sub) tag.lastChild.textContent = sub; tag.style.opacity = sa; } else tag.style.opacity = 0;
    const nowEl = $('.ld-now'), oa = cur ? oe * clamp(1 - Math.abs(f - ft) * 2.2, 0, 1) : 0; nowEl.style.opacity = oa; nowEl.style.visibility = oa < .02 ? 'hidden' : 'visible'; const acts = $('.ld-acts'); acts.style.opacity = oe; acts.style.visibility = oe < .02 ? 'hidden' : 'visible';
    const subject = opened && cur && oa > .5 ? cur.id : '';
    if (nowEl.dataset.reminiqueAsset !== subject) nowEl.dataset.reminiqueAsset = subject;
    const sign = playing ? '❙❙' : '▶', play = $('[data-ld="play"]'); if (play.textContent !== sign) play.textContent = sign;
    if (opened && cur) { const here = sounding === cur && audio.duration ? audio.currentTime : 0, long = sounding === cur && audio.duration ? audio.duration : cur.duration; $('.ld-seek i').style.width = (long ? clamp(here / long, 0, 1) * 100 : 0) + '%'; const text = clock(here) + ' / ' + clock(long), el = $('.ld-time'); if (el.textContent !== text) el.textContent = text; }
    const hint = choosing ? '' : !n ? '' : opened ? L('원을 누르면 듣기·멈추기 · 좌우 화살표로 다음 소리 · 빈 곳을 누르거나 Esc로 닫기', 'Press the disc to play or pause · arrow keys for the next sound · press an empty place or Esc to close') : L('휠로 넘기기 · 막대에 머물면 미리 듣기 · 누르면 열림', 'Turn the wheel to move · rest on a bar to hear it · press to open');
    if (hint !== hintKey) { hintKey = hint; $('.ld-hint').textContent = hint; }
  }

  // The bar at a place on the screen, the one in the middle included.
  const barAt = p => { let hit = null; if (p.y > 110 * K && p.y < H * .63) for (const s of list) if (s.sa > .08 && Math.abs(p.x - s.sx) < sp / 2 && Math.abs(p.y - s.cy) < s.A + 46 * K) hit = s; return hit; };
  function bind() {
    off = new AbortController();
    const signal = off.signal, at = event => { const box = cv.getBoundingClientRect(), z = pageZoom(); return { x: (event.clientX - box.left) / z, y: (event.clientY - box.top) / z }; };
    cv.addEventListener('pointermove', event => { mouse = { ...at(event), in: true }; }, { signal });
    cv.addEventListener('pointerleave', () => { mouse.in = false; }, { signal });
    addEventListener('pointerdown', () => { unlocked = true; }, { capture: true, signal });
    cv.addEventListener('click', event => {
      const cur = current(), p = at(event); if (layerOpen()) return;
      const bar = barAt(p); if (choosing) { if (bar) mark(bar, event); return; }
      if (bar && bar !== cur && !(opened && cur && Math.hypot(p.x - cur.sx, p.y - cur.cy) < RMAX * K)) return open(bar);
      if (!cur) return;
      if (opened) { if (Math.hypot(p.x - cur.sx, p.y - cur.cy) < RMAX * K) toggle(); else close(); }
      else if (Math.abs(p.x - cur.sx) < 60 * K && p.y > cur.cy - cur.A - 150 * K && p.y < cur.cy + cur.A + 30 * K) open(cur);
    }, { signal });
    root.addEventListener('wheel', event => {
      if (layerOpen() || event.target.closest('.ld-sel-menu')) return; event.preventDefault(); if (opened) close(); wheel += event.deltaY + event.deltaX; if (Math.abs(wheel) > 50) { go(ft + Math.sign(wheel)); wheel = 0; }
    }, { passive: false, signal });
    root.addEventListener('click', event => {
      if (picker.click(event) || folders.click(event)) { if (!picker.isOpen() && !folders.isOpen()) root.classList.remove('is-layer'); return; }
      const b = event.target.closest('[data-ld]'), k = event.target.closest('[data-ld-kind]'), o = event.target.closest('[data-ld-order]'), seek = event.target.closest('.ld-seek');
      if (b) return void act(b.dataset.ld, b);
      if (k) { kind = k.dataset.ldKind; kinds(); close(); return arrange(); }
      if (o) { order = o.dataset.ldOrder; root.querySelectorAll('[data-ld-order]').forEach(x => x.classList.toggle('is-on', x === o)); close(); return arrange(); }
      if (seek) { const cur = current(), box = seek.getBoundingClientRect(); if (cur) sound(cur, clamp((event.clientX - box.left) / box.width, 0, .995) * (sounding === cur && audio.duration ? audio.duration : cur.duration), true); return; }
      if (more && event.target === $('.ld-more')) closeMore();
    }, { signal });
    root.addEventListener('submit', event => { if (picker.submit(event)) return; const form = event.target.closest('[data-ld-note]'); if (form) { event.preventDefault(); saveNote(form); } }, { signal });
    $('.ld-find').addEventListener('input', event => { close(); find(event.target.value); }, { signal });
    addEventListener('keydown', event => {
      if (!root || document.querySelector('dialog[open]')) return; const field = event.target.closest?.('input,textarea,select,[contenteditable]');
      if (event.key === 'Escape') { if (field === $('.ld-find') && field.value) { field.value = ''; find(''); field.blur(); return; } if (field && !field.closest('.lr-pick')) return void field.blur(); if (closeLayer()) return; if (more) { if (moreEdit) { moreEdit = false; return drawMore(); } return void closeMore(); } if (choosing) return setChoosing(false); close(); return; }
      if (field || layerOpen() || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === 'ArrowRight') go(ft + 1); else if (event.key === 'ArrowLeft') go(ft - 1); else if (event.key === 'Home') go(0); else if (event.key === 'End') go(list.length - 1);
      else if ((event.key === ' ' || event.key === 'Enter') && !event.target.closest?.('button,a')) { event.preventDefault(); unlocked = true; if (choosing) { const cur = current(); if (cur) mark(cur, event); } else if (!opened) open(current()); else toggle(); }
    }, { signal });
    // When a sound that was opened ends, the next one in the row plays; a sound only being tried under the pointer just stops.
    audio.addEventListener('ended', () => { const cur = current(); if (opened && sounding === cur && cur.li < list.length - 1 && !layerOpen()) { sounding = null; go(cur.li + 1); } else fadeTo = 0; }, { signal });
    audio.addEventListener('error', () => { if (sounding) { fadeTo = 0; } }, { signal });
    watch = new ResizeObserver(resize); watch.observe(root);
  }

  function mount(element) {
    root = element; root.className = 'library-disc is-loading'; token++; S = []; list = []; total = 0; f = ft = 0; O = 0; opened = false; choosing = false; chosen.clear(); more = null; naming = false; loading = true; hover = sounding = shown = null; query = ''; found = null; hintKey = ''; calm = isMotionReduced(); unlocked = !!navigator.userActivation?.hasBeenActive;
    root.innerHTML = `<canvas class="ld-wave"></canvas>
      <header class="ld-top">${renderLibraryTitle({ name: L('라이브러리 · 음악·음성', 'Library · Music & voice'), title: L('무엇을 볼지 고르기', 'Choose what to show'), className: 'ld-where', attributes: 'data-ld="pick"', count: '', countAttributes: 'data-ld-count', picked: true, pickedAttributes: 'data-ld-picked' })}<span class="ld-grow"></span>
        <nav class="ld-words ld-kinds"></nav><nav class="ld-words"><button type="button" data-ld-order="recent" class="${order === 'recent' ? 'is-on' : ''}">${L('최근순', 'Newest')}</button><button type="button" data-ld-order="length" class="${order === 'length' ? 'is-on' : ''}">${L('길이순', 'By length')}</button></nav>
        <nav class="ld-words"><button type="button" data-ld="choose">${L('고르기', 'Choose')}</button><button type="button" data-ld="folders">${L('폴더', 'Folders')}</button></nav>
        <input class="ld-find" type="search" autocomplete="off" spellcheck="false" placeholder="${L('이름, 분위기, 가사로 찾기', 'Find by name, mood or lyrics')}"></header>
      <div class="ld-tag"><b></b><span></span></div>
      <div class="ld-now"><div class="ld-eye"></div><h2></h2><div class="ld-meta"></div><div class="ld-line"></div>
        <div class="ld-ctl"><button type="button" data-ld="prev" aria-label="${L('이전', 'Previous')}">‹</button><button type="button" class="ld-play" data-ld="play" aria-label="${L('듣기', 'Play')}">▶</button><button type="button" data-ld="next" aria-label="${L('다음', 'Next')}">›</button></div>
        <div class="ld-run"><div class="ld-seek" title="${L('눌러서 그 자리부터 듣기', 'Press to hear from there')}"><i></i></div><span class="ld-time"></span></div></div>
      <footer class="ld-foot"><span class="ld-hint"></span><span class="ld-sel"></span><span class="ld-grow"></span><span class="ld-acts"></span></footer>
      <div class="ld-more"></div>
      <div class="library-reel ld-layers"><div class="lr-folders"></div><div class="lr-folders lr-pick"></div></div>`;
    cv = $('.ld-wave'); g = cv.getContext('2d'); audio = new Audio(); audio.preload = 'none';
    bind(); resize(); title(); door.open = id => openById(id); door.close = () => { close(true); };
    raf = requestAnimationFrame(step); reload();
    live = watchLibraryList({ ask, query: () => ({ mediaType: 'audio', ...pickQuery(pick) }), busy: () => !!(opened || choosing || query || sounding || naming || more || loading), changed: reload });
  }
  function unmount() {
    if (!root) return; token++; live?.stop(); live = null; cancelAnimationFrame(raf); clearTimeout(findTimer); off?.abort(); off = null; watch?.disconnect(); watch = null; audio?.pause(); audio?.removeAttribute('src'); audio = null; ac?.close().catch(() => {}); ac = null;
    picker.unmount(); folders.unmount(); door.open = door.close = null; sounding = null; root = null;
  }
  return { mount, unmount };
}
