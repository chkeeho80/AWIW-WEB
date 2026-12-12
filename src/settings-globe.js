// Settings as a globe of light. The place of this PC (read from its time zone, nothing is asked of the network) is lit
// on the globe: that is this AWIW. Every settings category goes round it as a light with a tail — what is on this PC
// close by, what lies across the network far out, what is cut off on a far path of its own in red. A name under the
// pointer stops the turning and shows the way from this PC to it; pressing it opens that settings page beside the
// globe. The categories come from one list and their paths are worked out from it, so one more category is one more
// entry. The settings themselves, and how they are saved, are the pages that were already there.
import { getLocale } from './i18n.js';
import { LAND, ZONES } from './settings-globe-map.js';
import { createGlobePanels } from './settings-globe-panels.js';

const WORDS = new Set(['civitai', 'updates', 'downloads', 'youtube', 'ai-connections']);
const D = Math.PI / 180, F = 1500, R = 195;
const COL = ['240,179,90', '120,190,255', '200,242,90'], RED = '255,122,102';
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const xyz = (lat, lon) => [Math.cos(lat * D) * Math.sin(lon * D), Math.sin(lat * D), Math.cos(lat * D) * Math.cos(lon * D)];
const inside = (x, y, poly) => { let on = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) on = !on; } return on; };
const isLand = (lon, lat) => lat < -68 - 4 * Math.sin(lon * .05) || LAND.some(poly => inside(lon, lat, poly));
// A small steady generator: the same category keeps the same path every time the page is opened.
const steady = text => { let seed = 2166136261; for (const ch of text) seed = Math.imul(seed ^ ch.charCodeAt(0), 16777619); return () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };

function place() { let zone = ''; try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { /* falls back to the clock offset */ }
  if (ZONES[zone]) return { lat: ZONES[zone][0], lon: ZONES[zone][1], city: zone.split('/').pop().replace(/_/g, ' ') };
  return { lat: 30, lon: -new Date().getTimezoneOffset() / 4, city: '' }; }

export function createSettingsGlobe({ toast = () => {}, pages, ...rest } = {}) {
  const panels = createGlobePanels({ toast, ...rest });
  const ko = () => getLocale() === 'ko', tr = (en, kr) => ko() ? kr : en;
  const home = place(), HOME = xyz(home.lat, home.lon), G = [];
  for (let n = 0; n < 15000; n++) { const y = 1 - 2 * (n + .5) / 15000, lat = Math.asin(y) / D, lon = ((n * 2.399963 / D) % 360 + 540) % 360 - 180, land = isLand(lon, lat); if (!land && n % 7) continue;
    const p = xyz(lat, lon), far = Math.acos(Math.min(1, p[0] * HOME[0] + p[1] * HOME[1] + p[2] * HOME[2])) / D; G.push({ x: p[0], y: p[1], z: p[2], land, hot: land && far < 5.5 }); }
  const s = { data: {}, items: [], T: 0, speed: 1, f: 0, hover: false, hov: '', hl: null, mx: 0, my: 0, last: 0, homeS: null };
  let root = null, canvas = null, ctx = null, raf = 0, timer = null, closePage = null, shown = '', aiShown = '', arrive = 0, mode = 'map', epoch = 0, size = { w: 0, h: 0, dpr: 1 };
  const api = async url => { try { const response = await fetch(url); return response.ok ? await response.json() : null; } catch { return null; } };

  // One list. A new category is one more entry here; where it goes round is worked out from the entry itself.
  function list() { const d = s.data, out = [], add = (id, group, near, name, status, href, state = 'ok') => out.push({ id, g: group, near, n: name, s: status, href, st: state });
    const version = d.updates?.current?.version || '', open = d.openai?.runtime, remote = d.remote?.runtime, civitai = d.civitai, yt = d.youtube, engine = d.downloads?.downloadTransfer?.engine;
    add('home', 0, true, tr('This AWIW', '이 AWIW'), [version, tr('running', '켜져 있음'), home.city && tr(`near ${home.city}`, `${home.city} 근처`)].filter(Boolean).join(' · '), '#settings/general?open=home');
    add('screen', 0, true, tr('Screen', '화면'), tr(getLocale() === 'ko' ? '한국어' : 'English', getLocale() === 'ko' ? '한국어' : 'English'), '#settings/general?open=screen');
    add('updates', 0, true, tr('New version', '새 버전'), d.updates?.available ? tr('ready to install', '설치할 수 있음') : d.updates?.status === 'error' ? tr('could not check', '확인하지 못함') : d.updates ? tr('up to date', '최신') : '', '#settings/updates', d.updates?.available ? 'ok' : d.updates?.status === 'error' || !d.updates ? 'off' : 'ok');
    const tunnel = open?.ready ? ['ok', tr('tunnel on', '터널 이어짐')] : open?.state === 'error' ? ['bad', tr('cut off', '끊김')] : ['off', tr('off', '꺼져 있음')];
    add('openai', 1, false, 'ChatGPT · Codex', tunnel[1], '#settings/ai-connections?show=openai', tunnel[0]);
    const web = remote?.state === 'ready' ? ['ok', tr('address ready', '주소 준비됨')] : remote?.state === 'error' ? ['bad', tr('cut off', '끊김')] : ['off', tr('off', '꺼져 있음')];
    for (const [id, name] of [['remote', tr('Claude web', 'Claude 웹')], ['grok', tr('Grok web', 'Grok 웹')], ['gemini-web', tr('Gemini web', 'Gemini 웹')]]) add(id, 1, false, name, web[1], '#settings/ai-connections?show=' + id, web[0]);
    const ready = d.openai || d.local ? ['ok', tr('setup ready', '설정 준비됨')] : ['off', ''];
    for (const [id, name] of [['json', 'Claude Desktop'], ['toml', 'Codex'], ['gemini', 'Gemini CLI']]) add(id, 1, true, name, ready[1], '#settings/ai-connections?show=' + id, ready[0]);
    add('generic', 1, true, tr('Another app', '다른 앱'), tr('copy the setup', '설정 복사'), '#settings/ai-connections?show=generic', 'off');
    add('civitai', 2, false, 'Civitai', civitai?.configured ? civitai.lastCheck?.username || tr('key saved', '키 저장됨') : tr('no key', '키 없음'), '#settings/civitai', civitai?.configured ? (civitai.lastCheck && civitai.lastCheck.status !== 'verified' ? 'bad' : 'ok') : 'off');
    add('youtube', 2, false, 'YouTube', yt?.connected ? tr('connected', '연결됨') : yt?.reauthorizationRequired ? tr('cut off · connect again', '끊김 · 다시 연결') : tr('not connected', '연결 안 됨'), '#settings/youtube', yt?.connected ? 'ok' : yt?.reauthorizationRequired ? 'bad' : 'off');
    add('downloads', 2, false, tr('Downloads', '받기'), ({ auto: tr('automatic', '자동'), builtin: tr('built-in', '내장 받기'), aria2: 'aria2' })[engine] || '', '#settings/downloads');
    for (const it of out) { const before = s.items.find(row => row.id === it.id), sr = steady(it.id), atom = sr() < .6, dir = sr() < .5 ? -1 : 1, r0 = it.near ? 275 : 455, r1 = it.near ? 95 : 130, a0 = sr() * Math.PI * 2;
      it.o = it.st === 'bad' ? { r: 610, tx: .2, tz: .52, sp: .035 } : atom ? { r: r0 + sr() * r1, tx: .3 + sr() * .12, tz: (sr() < .5 ? 1 : -1) * (.72 + (sr() - .5) * .14), sp: dir * (.05 + sr() * .04) } : { r: r0 + sr() * r1, tx: (sr() < .5 ? -1 : 1) * (.34 + sr() * .2), tz: -.2 + sr() * .45, sp: dir * (.045 + sr() * .05) };
      it.a0 = a0; it.lg = before?.lg ?? 1; it.vis = before?.vis ?? 1; it.dy = before?.dy ?? 0; }
    return out; }

  function paint() { if (!root) return; s.items = list(); const names = root.querySelector('.sg-names'), legend = root.querySelector('.sg-legend');
    names.innerHTML = s.items.map(it => `<a class="sg-name${it.st === 'bad' ? ' is-bad' : ''}" href="${esc(it.href)}" data-sg="${esc(it.id)}"><b>${esc(it.n)}</b><small>${esc(it.s)}</small></a>`).join('');
    for (const it of s.items) { it.el = names.querySelector(`[data-sg="${it.id}"]`); it.w = it.el.offsetWidth; }
    const groups = [tr('AWIW itself', 'AWIW 자체'), tr('AIs that call AWIW', 'AWIW를 부르는 AI'), tr('Where AWIW goes', 'AWIW가 다녀오는 곳'), tr('Cut off', '끊긴 곳')];
    head(); legend.innerHTML = groups.map((name, i) => { const count = s.items.filter(it => i === 3 ? it.st === 'bad' : it.g === i && it.st !== 'bad').length, colour = i === 3 ? RED : COL[i]; return count || i < 3 ? `<button data-sg-group="${i}"><i style="background:rgb(${colour});box-shadow:0 0 12px rgb(${colour})"></i>${esc(name)} ${count}</button>` : ''; }).join(''); }

  async function load() { const mine = epoch, [ai, remote, civitai, youtube, downloads, updates] = await Promise.all([api('/api/ai-connections'), api('/api/ai-connections/remote'), api('/api/settings/civitai'), api('/api/youtube/status'), api('/api/settings/downloads'), api('/api/app/updates')]);
    if (mine !== epoch || !root) return; s.data = { openai: ai?.openai, local: ai?.local, remote, civitai, youtube, downloads, updates }; paint(); }

  function resize() { if (!root || !canvas) return; const w = root.clientWidth, h = root.clientHeight, dpr = Math.min(2, globalThis.devicePixelRatio || 1); if (w === size.w && h === size.h && dpr === size.dpr) return; size = { w, h, dpr }; canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  const proj = (x, y, z, cx, cy) => { const k = F / (F - z); return [cx + x * k, cy - y * k, k]; };
  function orbit(it, a, shrink) { const g = it.o, r = g.r * shrink, x = r * Math.cos(a), z = r * Math.sin(a), y1 = -z * Math.sin(g.tx), z1 = z * Math.cos(g.tx), x2 = x * Math.cos(g.tz) - y1 * Math.sin(g.tz), y2 = x * Math.sin(g.tz) + y1 * Math.cos(g.tz);
    const px = s.my * .12, y3 = y2 * Math.cos(px) - z1 * Math.sin(px), z3 = y2 * Math.sin(px) + z1 * Math.cos(px), py = s.mx * .14; return [x2 * Math.cos(py) + z3 * Math.sin(py), y3, -x2 * Math.sin(py) + z3 * Math.cos(py)]; }

  function frame(now) { raf = requestAnimationFrame(frame); if (!root || !ctx) return; resize(); const { w, h, dpr } = size; if (!w || !h) return;
    const dt = Math.min(.05, (now - (s.last || now)) / 1000); s.last = now; const calm = root.ownerDocument.documentElement.dataset.motion && root.ownerDocument.documentElement.dataset.motion !== 'full' ? .2 : 1, focus = mode === 'page';
    s.speed += (((s.hover || focus) ? 0 : calm) - s.speed) * Math.min(1, dt * 5); s.f += ((focus ? 1 : 0) - s.f) * Math.min(1, dt * 4); s.T += dt * s.speed; const f = s.f;
    // The picture is drawn in a 1688 x 1080 frame and fitted to the room there is; beside an open page the globe keeps to the room left of it.
    const k = Math.min(w / 1688, h / 1080), page = root.querySelector('.sg-page'), left = focus || f > .01 ? Math.max(120, w - (page?.offsetWidth || 0)) : w, gk = 1 + (Math.min(1, left / (R * 2.9 * k)) - 1) * f, c = ctx;
    const cx = 844 + ((left / 2 - w / 2) / k) * f, cy = 520, sx0 = w / 2 - 844 * k, sy0 = h / 2 - 540 * k, toX = x => sx0 + x * k, toY = y => sy0 + y * k;
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.globalCompositeOperation = 'source-over'; c.clearRect(0, 0, w, h); c.setTransform(dpr * k, 0, 0, dpr * k, dpr * sx0, dpr * sy0);
    const glow = c.createRadialGradient(cx, cy, 0, cx, cy, 520 * gk); glow.addColorStop(0, 'rgba(240,179,90,.18)'); glow.addColorStop(.5, 'rgba(240,179,90,.05)'); glow.addColorStop(1, 'rgba(240,179,90,0)'); c.fillStyle = glow; c.fillRect(cx - 560, cy - 560, 1120, 1120);
    c.globalCompositeOperation = 'lighter';
    // globe: it sways so that this PC's place stays in sight; the day side is lit by the real hour
    const rr = R * gk, yw = -home.lon * D + .5 * Math.sin(now / 5200) * calm + s.mx * .3, pit = .45 + s.my * .15, cyw = Math.cos(yw), syw = Math.sin(yw), cp = Math.cos(pit), sp = Math.sin(pit), u = new Date(), sun = -(u.getUTCHours() + u.getUTCMinutes() / 60 - 12) * 15 * D, sunX = Math.sin(sun), sunZ = Math.cos(sun);
    const turn = p => { const x = p[0] * cyw + p[2] * syw, z = -p[0] * syw + p[2] * cyw; return [x, p[1] * cp - z * sp, p[1] * sp + z * cp]; };
    const rim = c.createRadialGradient(cx, cy, rr * .72, cx, cy, rr * 1.18); rim.addColorStop(0, 'rgba(240,179,90,0)'); rim.addColorStop(.8, 'rgba(240,179,90,.10)'); rim.addColorStop(1, 'rgba(240,179,90,0)'); c.fillStyle = rim; c.beginPath(); c.arc(cx, cy, rr * 1.2, 0, 7); c.fill();
    for (const p of G) { const t = turn([p.x, p.y, p.z]), q = proj(t[0] * rr, t[1] * rr, t[2] * rr, cx, cy), front = t[2] > 0, day = Math.max(0, Math.min(1, .5 + (p.x * sunX + p.z * sunZ) * 2.2));
      if (p.hot) { c.fillStyle = 'rgba(255,255,255,' + (front ? .75 + .25 * Math.sin(now / 420) : .15).toFixed(2) + ')'; c.fillRect(q[0] - 1.5, q[1] - 1.5, 3, 3); continue; }
      const a = p.land ? (front ? .22 + .6 * day : .07) : (front ? .07 : .02), dot = p.land ? 1.7 : 1.2; c.fillStyle = p.land ? 'rgba(255,214,150,' + a.toFixed(2) + ')' : 'rgba(150,190,255,' + a.toFixed(2) + ')'; c.fillRect(q[0] - dot / 2, q[1] - dot / 2, dot, dot); }
    { const t = turn(HOME), q = proj(t[0] * rr, t[1] * rr, t[2] * rr, cx, cy); s.homeS = { x: q[0], y: q[1], front: t[2] > .05 };
      if (s.homeS.front) { for (let n = 0; n < 2; n++) { const ph = ((now / 1900) + n * .5) % 1; c.strokeStyle = 'rgba(255,236,200,' + ((1 - ph) * .7).toFixed(2) + ')'; c.lineWidth = 1.4; c.beginPath(); c.arc(q[0], q[1], 6 + ph * 34, 0, 7); c.stroke(); }
        c.fillStyle = 'rgba(255,255,255,.95)'; c.beginPath(); c.arc(q[0], q[1], 4, 0, 7); c.fill(); c.fillStyle = 'rgba(240,179,90,.35)'; c.beginPath(); c.arc(q[0], q[1], 12, 0, 7); c.fill(); } }
    // an open setting of AWIW's own is joined to this PC's place by a thread of light with a spark going along it
    { const mark = f > .05 && root.querySelector('.sg.is-tell [data-sg-anchor]'); const box = mark && mark.getBoundingClientRect(), base = root.getBoundingClientRect(); if (mark && s.homeS.front && box.top > base.top + 20 && box.bottom < base.bottom) { const tx = (box.left - base.left - 22 - sx0) / k, ty = (box.top - base.top + box.height / 2 - sy0) / k, hx = s.homeS.x, hy = s.homeS.y, mx2 = (hx + tx) / 2, my2 = Math.min(hy, ty) - 60;
        const way = c.createLinearGradient(hx, hy, tx, ty); way.addColorStop(0, 'rgba(255,255,255,' + (.7 * f).toFixed(2) + ')'); way.addColorStop(1, 'rgba(240,179,90,' + (.55 * f).toFixed(2) + ')'); c.strokeStyle = way; c.lineWidth = 1.4; c.beginPath(); c.moveTo(hx, hy); c.quadraticCurveTo(mx2, my2, tx, ty); c.stroke();
        const t = (now / 2600) % 1, u1 = 1 - t, px = u1 * u1 * hx + 2 * u1 * t * mx2 + t * t * tx, py = u1 * u1 * hy + 2 * u1 * t * my2 + t * t * ty; c.fillStyle = 'rgba(255,244,222,' + (f * Math.sin(t * Math.PI)).toFixed(2) + ')'; c.beginPath(); c.arc(px, py, 3, 0, 7); c.fill();
        c.fillStyle = 'rgba(240,179,90,' + (.9 * f).toFixed(2) + ')'; c.beginPath(); c.arc(tx, ty, 3.5, 0, 7); c.fill(); } }
    // the categories: heads of light with a tail, each on its own path round the globe
    const shrink = 1 - .3 * f, dim = 1 - f, label = Math.max(.72, Math.min(2.2, k)), shown = [];
    for (const it of s.items) { if (!it.el) continue; const g = it.o, a = it.a0 + s.T * g.sp, colour = it.st === 'bad' ? RED : COL[it.g], dir = Math.sign(g.sp), key = it.st === 'bad' ? 3 : it.g, lg = s.hl == null || s.hl === key ? 1 : .1; it.lg += (lg - it.lg) * Math.min(1, dt * 7);
      const blink = (it.st === 'bad' ? .55 + .45 * Math.sin(now / 260) : it.st === 'off' ? .45 : 1) * it.lg;
      if (it.id === 'home') { const show = s.homeS.front ? 1 : 0; it.vis += (show - it.vis) * Math.min(1, dt * 6); it.x = toX(s.homeS.x) + 10; it.y = toY(s.homeS.y); it.scale = label; it.alpha = dim * it.vis * it.lg; it.depth = 2; shown.push(it); continue; }
      let prev = null; const steps = it.st === 'off' ? 16 : 46;
      for (let n = 0; n <= steps && dim > .01; n++) { const o = orbit(it, a - dir * n * .022, shrink), q = proj(o[0], o[1], o[2], cx, cy); if (prev) { const al = (1 - n / steps) ** 2 * .75 * dim * blink * (.45 + .55 * (o[2] + 600) / 1200); c.strokeStyle = 'rgba(' + colour + ',' + Math.max(0, al).toFixed(3) + ')'; c.lineWidth = (2.6 * (1 - n / steps) + .4) * q[2]; c.beginPath(); c.moveTo(prev[0], prev[1]); c.lineTo(q[0], q[1]); c.stroke(); } prev = q; }
      const o = orbit(it, a, shrink), q = proj(o[0], o[1], o[2], cx, cy), depth = (o[2] + 600) / 1200;
      c.fillStyle = 'rgba(' + colour + ',' + (.3 * dim * blink).toFixed(2) + ')'; c.beginPath(); c.arc(q[0], q[1], 9 * q[2], 0, 7); c.fill(); c.fillStyle = 'rgba(255,244,222,' + (dim * blink).toFixed(2) + ')'; c.beginPath(); c.arc(q[0], q[1], 3.4 * q[2], 0, 7); c.fill();
      if (s.hov === it.id && s.homeS.front && f < .05) { const way = c.createLinearGradient(s.homeS.x, s.homeS.y, q[0], q[1]); way.addColorStop(0, 'rgba(255,255,255,.8)'); way.addColorStop(1, 'rgba(' + colour + ',.7)'); c.strokeStyle = way; c.lineWidth = 1.5; c.beginPath(); c.moveTo(s.homeS.x, s.homeS.y); c.quadraticCurveTo((s.homeS.x + q[0]) / 2, Math.min(s.homeS.y, q[1]) - 70, q[0], q[1]); c.stroke(); }
      const behind = Math.hypot(q[0] - cx, q[1] - cy) < rr * 1.1 && o[2] < 0 ? 0 : 1; it.vis += (behind - it.vis) * Math.min(1, dt * 6);
      it.x = toX(q[0]); it.y = toY(q[1]); it.scale = (.72 + .4 * depth) * label; it.alpha = (.3 + .7 * depth) * dim * it.vis * it.lg; it.depth = depth; shown.push(it); }
    // names that would lie on each other are moved apart, the nearer one keeping its place
    shown.sort((a, b) => b.depth - a.depth); for (const it of shown) it.want = 0;
    for (let i = 0; i < shown.length; i++) for (let j = i + 1; j < shown.length; j++) { const a = shown[i], b = shown[j]; if (a.alpha < .08 || b.alpha < .08) continue; const ax = a.x + a.w * a.scale, bx = b.x + b.w * b.scale, gap = 30 * label, dy = (b.y + b.want) - (a.y + a.want); if (a.x < bx && b.x < ax && Math.abs(dy) < gap) b.want += (dy >= 0 ? 1 : -1) * (gap - Math.abs(dy)); }
    for (const it of shown) { it.dy += (it.want - it.dy) * Math.min(1, dt * 8); it.el.style.transform = `translate(${it.x.toFixed(1)}px,${(it.y + it.dy - 22).toFixed(1)}px) scale(${it.scale.toFixed(3)})`; it.el.style.opacity = it.alpha.toFixed(3); it.el.style.zIndex = String(Math.round(it.depth * 100)); it.el.style.pointerEvents = it.alpha < .2 || focus ? 'none' : ''; }
  }

  function setWord(event) { const word = event.target.closest?.('[data-sgp-set]'); if (!word || word.disabled) return; const control = root.querySelector(word.dataset.sgpSet); if (!control) return;
    if (control.type === 'checkbox') { const on = word.dataset.value === 'true'; if (control.checked === on) return; control.checked = on; } else { if (control.value === word.dataset.value) return; control.value = word.dataset.value; }
    control.dispatchEvent(new Event('change', { bubbles: true }));
    for (const other of root.querySelectorAll('[data-sgp-set]')) if (other.dataset.sgpSet === word.dataset.sgpSet && other.isConnected) other.setAttribute('aria-pressed', String(other.dataset.value === word.dataset.value)); }
  function over(event) { const name = event.target.closest?.('.sg-name'), group = event.target.closest?.('[data-sg-group]'); s.hover = Boolean(name); s.hov = name?.dataset.sg || ''; s.hl = group ? Number(group.dataset.sgGroup) : null; }
  function out(event) { if (!root?.contains(event.relatedTarget)) { s.hover = false; s.hov = ''; s.hl = null; } }
  function move(event) { const box = root.getBoundingClientRect(); s.mx = (event.clientX - box.left) / box.width - .5; s.my = (event.clientY - box.top) / box.height - .5; }

  // What is open beside the globe. Going from one of AWIW's own settings to another keeps the globe where it is.
  const keyOf = (leaf, params) => leaf + '|' + (params?.get?.('open') || '') + '|' + (params?.get?.('show') || '');
  function show(leaf, params) { if (!root) return; try { closePage?.(); } catch { /* the page had already gone */ } closePage = null; shown = keyOf(leaf, params);
    const box = root.querySelector('.sg'), host = root.querySelector('.sg-page-in'), own = leaf === 'general'; mode = own && !params?.get?.('open') ? 'map' : 'page'; host.innerHTML = '';
    box.classList.toggle('is-page', mode === 'page'); box.classList.remove('is-ai'); box.classList.toggle('is-tell', mode === 'page' && (own || WORDS.has(leaf))); host.classList.add('is-arriving'); clearTimeout(arrive); arrive = setTimeout(() => host.classList.remove('is-arriving'), 1400); if (mode !== 'page') { void load(); return; }
    const ai = leaf === 'ai-connections'; box.classList.toggle('is-ai', ai); aiShown = ai ? params?.get?.('show') || 'openai' : '';
    if (ai) { host.innerHTML = '<div class="sgp sgp-head"></div><div class="sg-old"></div>'; head(); }
    try { closePage = own ? panels.open(params.get('open') === 'screen' ? 'screen' : 'home', host) : pages.open(leaf, ai ? host.querySelector('.sg-old') : host, params); } catch (error) { toast(error.message || String(error), 'error'); }
    const pick = params?.get?.('show'), mine = epoch; if (leaf === 'ai-connections' && pick) { let tries = 0; const press = () => { if (mine !== epoch || !root) return; const button = root.querySelector(`[data-ai-target="${globalThis.CSS?.escape ? CSS.escape(pick) : pick}"]`); if (button) { if (button.getAttribute('aria-pressed') !== 'true' && button.getAttribute('aria-selected') !== 'true') button.click(); } else if (tries++ < 30) setTimeout(press, 100); }; press(); } }
  // An AI connection keeps the controls it had; above them stand its name and how it is, in the globe's own words.
  function head() { const spot = root?.querySelector('.sgp-head'), it = s.items.find(row => row.id === aiShown); if (!spot || !it) return; const tone = it.st === 'bad' ? 'sgp-bad' : it.st === 'ok' ? 'sgp-good' : '';
    spot.innerHTML = `<p class="sgp-group sgp-g1">${esc(tr('AIs that call AWIW', 'AWIW를 부르는 AI'))}</p><h2 class="sgp-title" data-sg-anchor>${esc(it.n)}</h2><p class="sgp-say">${esc(it.near ? tr('An app on this PC. It reaches AWIW without going out to the network.', '이 PC 안의 앱입니다. 인터넷으로 나가지 않고 AWIW에 닿습니다.') : tr('It reaches AWIW from across the network, through a way opened on this PC.', '인터넷 건너에서 이 PC가 열어 둔 길로 AWIW에 닿습니다.'))} <b class="${tone}">${esc(it.s)}</b></p>`; }
  function moved() { const mine = epoch; setTimeout(() => { if (mine !== epoch || !root) return; const match = /^#settings\/([a-z-]+)(?:\?(.*))?$/.exec(globalThis.location.hash); if (!match) return; const params = new URLSearchParams(match[2] || ''); if (keyOf(match[1], params) !== shown) show(match[1], params); }, 80); }

  return {
    render: () => '',
    mount(target, leaf, params) { root = target; epoch++; s.hover = false; s.hov = ''; s.hl = null; s.last = 0;
      root.innerHTML = `<div class="sg"><canvas></canvas><h1>${esc(tr('SETTINGS', 'SETTINGS · 설정'))}</h1><div class="sg-names"></div><div class="sg-foot"><div class="sg-legend"></div><p>${esc(tr('A name under the pointer stops; press it to open.', '이름에 마우스를 올리면 멈추고, 누르면 열립니다'))}</p></div><a class="sg-back" href="#settings/general">${esc(tr('← The whole globe', '← 전체 보기'))}</a><div class="sg-page"><div class="sg-page-in"></div></div></div>`;
      canvas = root.querySelector('canvas'); ctx = canvas.getContext('2d'); size = { w: 0, h: 0, dpr: 1 }; paint(); show(leaf, params);
      root.addEventListener('mouseover', over); root.addEventListener('mouseout', out); root.addEventListener('pointermove', move); root.addEventListener('click', setWord); globalThis.addEventListener('hashchange', moved);
      void load(); timer = setInterval(() => { if (root && root.ownerDocument.visibilityState !== 'hidden' && mode === 'map') void load(); }, 15000); cancelAnimationFrame(raf); raf = requestAnimationFrame(frame); },
    unmount() { epoch++; cancelAnimationFrame(raf); clearInterval(timer); try { closePage?.(); } catch { /* the page had already gone */ } closePage = null;
      if (root) { root.removeEventListener('mouseover', over); root.removeEventListener('mouseout', out); root.removeEventListener('pointermove', move); root.removeEventListener('click', setWord); } globalThis.removeEventListener('hashchange', moved); for (const it of s.items) it.el = null; root = canvas = ctx = null; },
  };
}
