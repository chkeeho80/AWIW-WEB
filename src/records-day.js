// Records as the flow of a day. One screen: what is running now on top, then the day going back in time. What the person
// made stands with its picture; what the app did on its own (folder scans, ComfyUI starting) and what an outside AI asked
// for are folded into one line each and open in place. The four earlier pages (Tasks, Activity, AI connections, Folder
// sync issues) are four words at the top. Nothing about how records are kept is changed: only how they are shown.
import { getLocale } from './i18n.js';

const BAD = new Set(['failed', 'partial', 'interrupted']);
const LIVE = new Set(['running', 'queued', 'pending', 'paused', 'waiting']);
const GAP = 30 * 60 * 1000;
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function createRecordsDay({ toast = () => {}, navigate = null } = {}) {
  const ko = () => getLocale() === 'ko', tr = (en, kr) => ko() ? kr : en;
  const s = { filter: 'all', q: '', items: [], next: null, live: [], films: [], open: new Set(), detail: new Map(), loading: false, more: false, linked: '', counts: {} };
  let root = null, timer = null, clock = null, epoch = 0, key = '', rise = true, fresh = '';
  const api = async (url, body) => { const response = await fetch(url, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: JSON.stringify(body) }); const data = await response.json().catch(() => ({})); if (!response.ok) throw new Error(data?.error?.message || data?.message || response.statusText); return data; };
  const title = row => (ko() ? row.titleKo : row.titleEn) || row.titleEn || row.titleKo || '';
  const at = row => Date.parse(row.finishedAt || row.updatedAt || row.createdAt) || 0;
  const hm = ms => new Date(ms).toLocaleTimeString(ko() ? 'ko-KR' : 'en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
  const dayKey = ms => { const d = new Date(ms); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };
  const span = ms => { const total = Math.max(0, Math.round(ms / 1000)), m = Math.floor(total / 60); return m >= 60 ? Math.floor(m / 60) + ':' + String(m % 60).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0') : m + ':' + String(total % 60).padStart(2, '0'); };
  // What a record is: asked by an outside AI, done by the app on its own, or done because the person asked.
  const kindOf = row => row.domain === 'mcp' ? 'ai' : (row.domain === 'assets' && row.action === 'scan') || (row.domain === 'comfy' && row.action === 'launch') || /check/i.test(row.action || '') ? 'auto' : 'mine';
  const isBad = row => BAD.has(row.status) || row.phase === 'action-required';
  const groupKey = row => { const kind = kindOf(row); if (isBad(row)) return 'bad:' + row.domain + '/' + row.action + '/' + row.titleEn + '/' + row.status; if (kind === 'auto') return 'auto'; if (kind === 'ai') return 'ai:' + (row.target || ''); return row.domain === 'comfy' && row.action === 'execution' ? 'make' : 'mine:' + row.domain + '/' + row.action; };

  // Records of one day that belong together become one line: the same kind, with no more than half an hour between them.
  function groups() { const out = [], last = new Map();
    for (const row of [...s.items].sort((a, b) => at(b) - at(a))) { const time = at(row), k = dayKey(time) + '|' + groupKey(row), open = last.get(k);
      if (open && open.from - time < GAP) { open.rows.push(row); open.from = time; continue; }
      const made = { id: 'g:' + row.id, kind: isBad(row) ? 'bad' : kindOf(row), key: groupKey(row), rows: [row], at: time, from: time }; last.set(k, made); out.push(made); }
    for (const film of s.films) { const time = Date.parse(film.updatedAt) || 0; if (film.film?.fileId && time) out.push({ id: 'f:' + film.id, kind: 'mine', key: 'film', film, rows: [], at: time, from: Date.parse(film.createdAt) || time }); }
    const oldest = s.next ? Math.min(...s.items.map(at)) : 0, q = s.q.trim().toLowerCase();
    return out.filter(g => g.at >= oldest).filter(g => s.filter === 'all' || g.kind === s.filter)
      .filter(g => !q || (g.film ? (g.film.name || '').toLowerCase().includes(q) : g.rows.some(row => (title(row) + ' ' + (row.target || '')).toLowerCase().includes(q)))).sort((a, b) => b.at - a.at); }

  const tally = rows => { const count = new Map(); for (const row of rows) count.set(title(row), (count.get(title(row)) || 0) + 1); return [...count.entries()].sort((a, b) => b[1] - a[1]); };
  const short = text => String(text).replace(/^External AI · |^외부 AI · |^AWIW · |^Canvas · /, '');
  function heading(g) { const n = g.rows.length, parts = tally(g.rows).slice(0, 3).map(([name, count]) => short(name) + (count > 1 ? ' ' + count : '')).join(', ');
    if (g.film) return { main: tr('Film', '영화') + ' “' + (g.film.name || tr('Film', '영화')) + '”', sub: '' };
    if (g.kind === 'auto') return { main: tr(`Done on its own ${n} — `, `자동으로 한 일 ${n} — `) + parts, sub: '' };
    if (g.kind === 'ai') return { main: tr(`${g.rows[0].target || 'An outside AI'} used the app`, `${g.rows[0].target || '외부 AI'}가 앱을 불렀어요`), sub: tr(`${n} time${n > 1 ? 's' : ''}`, `${n}번`), tag: tr('outside AI', '외부 AI') };
    if (g.kind === 'bad') return { main: short(title(g.rows[0])) + (n > 1 ? ' ' + n : ''), sub: [n > 1 ? '' : g.rows[0].target, statusName(g.rows[0])].filter(Boolean).join(' · ') };
    if (g.key === 'make') return { main: tr(`Made ${n} time${n > 1 ? 's' : ''}`, `만들기 ${n}번`), sub: parts + (n > 1 ? ' · ' + hm(g.from) + '–' + hm(g.at) : '') };
    return { main: n > 1 ? short(title(g.rows[0])) + ' ' + n : short(title(g.rows[0])), sub: n > 1 ? hm(g.from) + '–' + hm(g.at) : g.rows[0].target || '' }; }
  const statusName = row => ({ complete: tr('done', '완료'), failed: tr('failed', '실패'), partial: tr('partly done', '일부만 됨'), interrupted: tr('interrupted', '끊김'), canceled: tr('canceled', '취소됨'), running: tr('running', '진행 중'), queued: tr('waiting', '대기 중'), paused: tr('paused', '멈춤') })[row.status] || row.status || '';

  function detailOf(row) { const d = s.detail.get(row.id); if (d === undefined) { s.detail.set(row.id, null); void api('/api/activity/' + encodeURIComponent(row.id)).then(data => { s.detail.set(row.id, data); paint(true); }, () => { s.detail.set(row.id, { detail: {} }); paint(true); }); return ''; }
    if (!d) return `<p class="rd-wait">${esc(tr('Reading…', '읽는 중…'))}</p>`;
    const facts = [[tr('State', '상태'), statusName(row)], [tr('When', '시간'), hm(Date.parse(row.startedAt || row.createdAt)) + (row.finishedAt ? ' – ' + hm(Date.parse(row.finishedAt)) : '')], ...(row.target ? [[tr('For', '대상'), row.target]] : []),
      ...((d.detail?.facts || []).map(fact => [(ko() ? fact.labelKo : fact.labelEn) || fact.labelEn, fact.value])), ...(row.progress ? [[tr('Progress', '진행'), `${row.progress.completed} / ${row.progress.total}`]] : [])].filter(pair => pair[1] !== '' && pair[1] != null);
    const message = (ko() ? d.detail?.messageKo : d.detail?.messageEn) || d.detail?.message || '', errors = (d.detail?.errors || []).map(item => typeof item === 'string' ? item : item?.message || '').filter(Boolean);
    const controls = (row.controls || []).map((control, index) => `<button data-rd-control="${esc(row.id + '|' + index)}">${esc((ko() ? control.labelKo : control.labelEn) || control.labelEn || control.action)}</button>`).join('');
    return `<dl class="rd-facts">${facts.map(([name, value]) => `<dt>${esc(name)}</dt><dd>${esc(value)}</dd>`).join('')}</dl>${message ? `<p class="rd-msg">${esc(message)}</p>` : ''}${errors.map(text => `<p class="rd-msg is-bad">${esc(text)}</p>`).join('')}<div class="rd-go">${controls}${row.route ? `<a href="${esc(row.route)}">${esc(tr('Open where it was done', '한 곳 열기'))}</a>` : ''}</div>`; }

  function item(g, index) { const head = heading(g), open = s.open.has(g.id), quiet = g.kind === 'auto';
    const film = g.film ? `<div class="rd-shots">${[1.5, 9, 17, 25].map(t => `<a class="rd-shot" href="#director/film" data-rd-film="${esc(g.film.id)}"><video muted loop playsinline preload="metadata" src="/api/canvas/boards/${encodeURIComponent(g.film.id)}/files/${encodeURIComponent(g.film.film.fileId)}#t=${t}"></video></a>`).join('')}</div>` : '';
    let inside = '';
    if (open && g.film) inside = `<div class="rd-go"><a href="#director/film" data-rd-film="${esc(g.film.id)}">${esc(tr('Open the film', '영화 열기'))}</a></div>`;
    else if (open && g.rows.length === 1) inside = detailOf(g.rows[0]);
    else if (open) inside = `<div class="rd-rows">${g.rows.slice(0, 40).map(row => `<div class="rd-row${s.open.has('r:' + row.id) ? ' is-open' : ''}${isBad(row) ? ' is-bad' : ''}"><button data-rd-row="${esc(row.id)}"><time>${esc(hm(at(row)))}</time><b>${esc(short(title(row)))}</b><span>${esc(row.target && row.target !== title(row) ? row.target : '')}</span><i>${esc(statusName(row))}</i></button>${s.open.has('r:' + row.id) ? `<div class="rd-in${fresh === 'r:' + row.id ? ' is-fresh' : ''}">${detailOf(row)}</div>` : ''}</div>`).join('')}${g.rows.length > 40 ? `<p class="rd-wait">${esc(tr(`${g.rows.length - 40} more`, `${g.rows.length - 40}개 더`))}</p>` : ''}</div>`;
    return `<div class="rd-it is-${g.kind}${quiet ? ' is-quiet' : ''}${open ? ' is-open' : ''}" style="--i:${Math.min(index, 10)}"><time>${esc(hm(g.at))}</time><button class="rd-h" data-rd-open="${esc(g.id)}"><b>${esc(head.main)}</b>${head.tag ? `<span class="rd-tag">${esc(head.tag)}</span>` : ''}${head.sub ? `<em>${esc(head.sub)}</em>` : ''}</button>${film}${inside ? `<div class="rd-in${fresh === g.id ? ' is-fresh' : ''}">${inside}</div>` : ''}</div>`; }

  function now() { const running = s.live.filter(row => LIVE.has(row.status) && kindOf(row) !== 'auto'), need = s.live.filter(row => row.phase === 'action-required' || (BAD.has(row.status) && !row.dismissedAt)).slice(0, 3), first = running.find(row => row.status === 'running') || running[0];
    if (!first && !need.length) return `<section class="rd-now is-still"><small>${esc(tr('Now', '지금'))}</small><p>${esc(tr('Nothing is running.', '돌아가는 일이 없어요.'))}</p></section>`;
    const progress = first?.progress?.total ? `<div class="rd-bar"><span style="width:${Math.round(100 * first.progress.completed / first.progress.total)}%"></span></div>` : first ? '<div class="rd-bar is-open"><span></span></div>' : '';
    const stop = (first?.controls || []).map((control, index) => `<button data-rd-control="${esc(first.id + '|' + index)}">${esc((ko() ? control.labelKo : control.labelEn) || control.action)}</button>`).join('');
    return `<section class="rd-now"><small>${esc(tr('Now', '지금'))}</small>${first ? `<h2>${esc(short(title(first)))}</h2><p>${esc(first.target && first.target !== title(first) ? short(first.target) : statusName(first))}<time data-rd-clock="${esc(first.startedAt || first.createdAt)}"></time></p>${progress}<div class="rd-acts">${first.route ? `<a href="${esc(first.route)}">${esc(tr('Open', '열기'))}</a>` : ''}${stop}${running.length > 1 ? `<span>${esc(tr(`${running.length - 1} more after it`, `그 뒤에 기다리는 일 ${running.length - 1}`))}</span>` : ''}</div>` : ''}
      ${need.map(row => `<div class="rd-need"><span>${esc(short(title(row)))}${row.target ? ' — ' + esc(row.target) : ''} · ${esc(statusName(row))}</span><button data-rd-jump="${esc(row.id)}">${esc(tr('See it', '자세히'))}</button></div>`).join('')}</section>`; }

  function paint(force = false) { if (!root) return; const list = groups(), days = [], bad = s.items.filter(isBad).length;
    for (const g of list) { const k = dayKey(g.at); if (!days.length || days.at(-1).key !== k) days.push({ key: k, at: g.at, items: [] }); days.at(-1).items.push(g); }
    const today = dayKey(Date.now()), yesterday = dayKey(Date.now() - 86400000), dayName = d => d.key === today ? tr('Today', '오늘') : d.key === yesterday ? tr('Yesterday', '어제') : new Date(d.at).toLocaleDateString(ko() ? 'ko-KR' : 'en-GB', { month: 'short', day: 'numeric' });
    const words = [['all', tr('Everything', '전부')], ['mine', tr('What I made', '내가 만든 것')], ['ai', tr('What an outside AI did', '외부 AI가 한 일')], ['bad', tr('Problems', '문제')]];
    const body = `${s.filter === 'all' && !s.q ? now() : ''}${days.map(d => `<section class="rd-day"><h3>${esc(dayName(d))}<small>${esc(new Date(d.at).toLocaleDateString(ko() ? 'ko-KR' : 'en-GB', { month: 'long', day: 'numeric', weekday: 'short' }))}</small></h3>${d.items.map(item).join('')}</section>`).join('')}`
      + (!list.length && !s.loading ? `<p class="rd-none">${esc(s.filter === 'bad' ? tr('No problems.', '문제가 없어요.') : tr('Nothing here yet.', '아직 아무것도 없어요.'))}</p>` : '')
      + `<p class="rd-end">${s.next ? `<button data-rd-more>${esc(s.more ? tr('Reading…', '읽는 중…') : tr('Earlier days', '더 지난 날 보기'))}</button>` : ''}${s.counts.history ? `<span>${esc(tr(`${Number(s.counts.history).toLocaleString()} records in all`, `전체 ${Number(s.counts.history).toLocaleString()}건`))}</span>` : ''}</p>`;
    const next = JSON.stringify([s.filter, bad, body]);
    if (!force && next === key) return; key = next;
    if (!root.querySelector('.rd-wrap')) root.innerHTML = `<div class="rd"><div class="rd-glow"></div><div class="rd-wrap"><div class="rd-top"><h1>${esc(tr('RECORDS', 'RECORDS · 기록'))}</h1><div class="rd-words"></div><input class="rd-find" data-rd-find placeholder="${esc(tr('Find — a name, file or folder', '찾기 — 이름, 파일, 폴더'))}" maxlength="120"></div><div class="rd-body"></div></div></div>`;
    root.querySelector('.rd-words').innerHTML = words.map(([id, name]) => `<button data-rd-filter="${id}" class="${id === s.filter ? 'is-on' : ''}">${esc(name)}${id === 'bad' && bad ? `<i>${bad}</i>` : ''}</button>`).join('');
    const box = root.querySelector('.rd-body'); if (rise && list.length) { box.classList.remove('rd-anim'); void box.offsetHeight; box.classList.add('rd-anim'); rise = false; } else if (!rise) box.classList.remove('rd-anim'); box.innerHTML = body; fresh = ''; tick(); }
  function tick() { if (!root) return; for (const el of root.querySelectorAll('[data-rd-clock]')) { const from = Date.parse(el.dataset.rdClock); if (from) el.textContent = span(Date.now() - from); } }

  async function load(mode = 'first') { const mine = epoch; if (mode === 'more') { s.more = true; paint(true); } else s.loading = true;
    try { const query = new URLSearchParams({ view: 'history', domain: '', status: 'all', q: '', limit: '500' }); if (mode === 'more' && s.next) query.set('before', s.next);
      const [history, tasks, films] = await Promise.all([api('/api/activity?' + query), mode === 'more' ? null : api('/api/activity?view=tasks&domain=&status=all&q=&limit=100&presentation=none').catch(() => null), mode === 'more' ? null : api('/api/canvas/boards').catch(() => null)]);
      if (mine !== epoch) return; const have = new Set(mode === 'more' ? s.items.map(row => row.id) : []);
      s.items = mode === 'more' ? [...s.items, ...history.items.filter(row => !have.has(row.id))] : mode === 'poll' && s.items.length > history.items.length ? [...history.items, ...s.items.filter(row => !history.items.some(fresh => fresh.id === row.id))] : history.items;
      if (mode !== 'poll' || !s.next) s.next = history.nextCursor || null; s.counts = history.counts || s.counts;
      if (tasks) s.live = tasks.items || []; if (films) s.films = films.items || [];
    } catch (error) { if (mode !== 'poll') toast(error.message || String(error), 'error'); }
    s.loading = false; s.more = false; if (mine === epoch) paint(); }

  async function control(value) { const [id, index] = value.split('|'), row = [...s.items, ...s.live].find(entry => entry.id === id), act = row?.controls?.[Number(index)]; if (!act) return;
    try { if (act.url) await api(act.url, act.body || {}); else await api('/api/activity/' + encodeURIComponent(id) + '/control', { action: act.action }); await load('poll'); } catch (error) { toast(error.message || String(error), 'error'); } }
  function click(event) { const target = event.target;
    const filter = target.closest('[data-rd-filter]'); if (filter) { s.filter = filter.dataset.rdFilter; rise = true; root.querySelector('.rd').scrollTop = 0; return paint(true); }
    const open = target.closest('[data-rd-open]'); if (open) { const id = open.dataset.rdOpen; if (s.open.has(id)) s.open.delete(id); else { s.open.add(id); fresh = id; } return paint(true); }
    const row = target.closest('[data-rd-row]'); if (row) { const id = 'r:' + row.dataset.rdRow; if (s.open.has(id)) s.open.delete(id); else { s.open.add(id); fresh = id; } return paint(true); }
    const act = target.closest('[data-rd-control]'); if (act) return void control(act.dataset.rdControl);
    const jump = target.closest('[data-rd-jump]'); if (jump) { s.filter = 'bad'; const g = groups().find(entry => entry.rows.some(item => item.id === jump.dataset.rdJump)); if (g) s.open.add(g.id); return paint(true); }
    const film = target.closest('[data-rd-film]'); if (film) { try { globalThis.localStorage?.setItem('awiw.director.canvas.v1', film.dataset.rdFilm); } catch { /* opens the last one */ } return; }
    if (target.closest('[data-rd-more]') && !s.more) void load('more'); }
  function hover(event) { const video = event.target.closest?.('.rd-shot')?.querySelector('video'); if (!video) return; if (event.type === 'mouseover') void video.play().catch(() => {}); else if (!event.target.closest('.rd-shot').contains(event.relatedTarget)) video.pause(); }

  return {
    render: () => '',
    mount(target, view, params) { root = target; epoch++; key = ''; s.open.clear(); s.q = ''; const scope = params?.get?.('scope') || ''; s.linked = params?.get?.('id') || '';
      s.filter = scope === 'mcp-calls' ? 'ai' : scope === 'folder-sync-failures' ? 'bad' : 'all'; root.innerHTML = ''; s.loading = true; s.items = []; rise = true; paint(true);
      root.addEventListener('click', click); root.addEventListener('mouseover', hover); root.addEventListener('mouseout', hover);
      root.addEventListener('input', event => { if (event.target.matches('[data-rd-find]')) { s.q = event.target.value; paint(); } });
      void load('first').then(() => { if (!root || !s.linked) return; const g = groups().find(entry => entry.rows.some(row => row.id === s.linked)); if (g) { s.open.add(g.id); s.open.add('r:' + s.linked); paint(true); root.querySelector(`[data-rd-open="${g.id}"]`)?.scrollIntoView({ block: 'center' }); } });
      timer = setInterval(() => { if (root && root.ownerDocument.visibilityState !== 'hidden') void load('poll'); }, 6000); clock = setInterval(tick, 1000); },
    unmount() { epoch++; clearInterval(timer); clearInterval(clock); if (root) { root.removeEventListener('click', click); root.removeEventListener('mouseover', hover); root.removeEventListener('mouseout', hover); } root = null; },
  };
}
