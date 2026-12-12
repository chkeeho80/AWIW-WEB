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
  const home = place(), HOME = xyz(home.lat, home.lon), G = [], MOON = [];
  for (let n = 0; n < 15000; n++) { const y = 1 - 2 * (n + .5) / 15000, lat = Math.asin(y) / D, lon = ((n * 2.399963 / D) % 360 + 540) % 360 - 180, land = isLand(lon, lat); if (!land && n % 7) continue;
    const p = xyz(lat, lon), far = Math.acos(Math.min(1, p[0] * HOME[0] + p[1] * HOME[1] + p[2] * HOME[2])) / D; G.push({ x: p[0], y: p[1], z: p[2], land, hot: land && far < 5.5 }); }
  for (let n = 0; n < 460; n++) { const y = 1 - 2 * (n + .5) / 460, r = Math.sqrt(1 - y * y), a = n * 2.399963; MOON.push([r * Math.cos(a), y, r * Math.sin(a)]); }
  const s = { data: {}, items: [], T: 0, speed: 1, f: 0, hover: false, hov: '', hl: null, mx: 0, my: 0, last: 0, homeS: null, near: false, u: 0, pf: 0, sw: 0, px: -1, py: -1 };
  let root = null, canvas = null, ctx = null, raf = 0, timer = null, closePage = null, shown = '', openId = '', arrive = 0, mode = 'map', epoch = 0, size = { w: 0, h: 0, dpr: 1 };
  let sats = [], opened = '', watch = null, stations = [], shut = 0, stepRows = [], stepMark = '';
  const api = async url => { try { const response = await fetch(url); return response.ok ? await response.json() : null; } catch { return null; } };
  // A grain of a tail keeps its place on the path once the head has passed, and twinkles there.
  const grain = (seed, n) => { const v = Math.sin(seed * 12.9898 + n * 78.233) * 43758.5453; return v - Math.floor(v); };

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

  // The way from this PC to an item, as the stages it has to pass. The first one that is not passed is where the light stops.
  function pathOf(id) { const d = s.data, run = d.remote?.runtime, prep = run?.preparation, stage = (name, ok) => ({ n: name, ok: Boolean(ok) });
    if (id === 'openai') { const o = d.openai; return [stage(tr('Client', '클라이언트'), o?.client?.installed), stage(tr('Key', '키'), o?.configuration?.credential?.configured), stage(tr('Tunnel', '터널'), o?.runtime?.ready), stage(tr('A call', '호출'), o?.hostEvidence?.call?.confirmed)]; }
    if (id === 'remote' || id === 'grok' || id === 'gemini-web') return [stage(tr('Tunnel', '터널'), prep?.tunnelConnectedAt), stage(tr('Address', '주소'), prep?.dnsReadyAt), stage('HTTPS', prep?.httpsReadyAt && run?.state === 'ready')];
    if (id === 'civitai') return [stage(tr('Key', '키'), d.civitai?.configured), stage(tr('Checked', '확인'), d.civitai?.lastCheck?.status === 'verified')];
    if (id === 'youtube') return [stage(tr('Client file', '클라이언트 파일'), d.youtube?.configured), stage(tr('Permission', '승인'), d.youtube?.connected), stage(tr('My channel', '내 채널'), d.youtube?.connected)];
    if (id === 'updates') return [stage(tr('Looked', '확인'), d.updates && d.updates.status !== 'error')];
    return []; }

  function paint() { if (!root) return; s.items = list(); const names = root.querySelector('.sg-names'), legend = root.querySelector('.sg-legend');
    names.innerHTML = s.items.map(it => `<a class="sg-name${it.st === 'bad' ? ' is-bad' : ''}" href="${esc(it.href)}" data-sg="${esc(it.id)}"><b>${esc(it.n)}</b><small>${esc(it.s)}</small></a>`).join('');
    for (const it of s.items) { it.el = names.querySelector(`[data-sg="${it.id}"]`); it.w = it.el.offsetWidth; it.fade = it.fade ?? 1; }
    const groups = [tr('AWIW itself', 'AWIW 자체'), tr('AIs that call AWIW', 'AWIW를 부르는 AI'), tr('Where AWIW goes', 'AWIW가 다녀오는 곳'), tr('Cut off', '끊긴 곳')];
    head(); station(); legend.innerHTML = groups.map((name, i) => { const count = s.items.filter(it => i === 3 ? it.st === 'bad' : it.g === i && it.st !== 'bad').length, colour = i === 3 ? RED : COL[i]; return count || i < 3 ? `<button data-sg-group="${i}"><i style="background:rgb(${colour});box-shadow:0 0 12px rgb(${colour})"></i>${esc(name)} ${count}</button>` : ''; }).join(''); }

  async function load() { const mine = epoch, [ai, remote, civitai, youtube, downloads, updates] = await Promise.all([api('/api/ai-connections'), api('/api/ai-connections/remote'), api('/api/settings/civitai'), api('/api/youtube/status'), api('/api/settings/downloads'), api('/api/app/updates')]);
    if (mine !== epoch || !root) return; s.data = { openai: ai?.openai, local: ai?.local, remote, civitai, youtube, downloads, updates }; paint(); }

  function resize() { if (!root || !canvas) return; const w = root.clientWidth, h = root.clientHeight, dpr = Math.min(2, globalThis.devicePixelRatio || 1); if (w === size.w && h === size.h && dpr === size.dpr) return; size = { w, h, dpr }; canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  const proj = (x, y, z, cx, cy) => { const k = F / (F - z); return [cx + x * k, cy - y * k, k]; };
  function orbit(it, a, shrink) { const g = it.o, r = g.r * shrink, x = r * Math.cos(a), z = r * Math.sin(a), y1 = -z * Math.sin(g.tx), z1 = z * Math.cos(g.tx), x2 = x * Math.cos(g.tz) - y1 * Math.sin(g.tz), y2 = x * Math.sin(g.tz) + y1 * Math.cos(g.tz);
    const px = s.my * .12, y3 = y2 * Math.cos(px) - z1 * Math.sin(px), z3 = y2 * Math.sin(px) + z1 * Math.cos(px), py = s.mx * .14; return [x2 * Math.cos(py) + z3 * Math.sin(py), y3, -x2 * Math.sin(py) + z3 * Math.cos(py)]; }
  // The tail of a moving light: grains of its own colour left along its path, thinning out and twinkling behind the head.
  function dust(c, at, a, dir, length, colour, strength, seed, now, scale = 1) { const gap = .011, first = Math.floor(a / gap);
    for (let n = 0; n < length; n++) { const slot = first - dir * n, t = n / length, left = (1 - t) ** 1.6 * strength; if (left < .012) break;
      const spread = (2 + 13 * t) * scale, jx = (grain(seed, slot) - .5) * spread, jy = (grain(seed + 7, slot) - .5) * spread, q = at(slot * gap), twinkle = .55 + .45 * Math.sin(now / 260 + grain(seed + 3, slot) * 40), dot = (1.9 * (1 - t) + .5) * q[2] * scale * (.6 + .8 * grain(seed + 5, slot));
      c.fillStyle = (grain(seed + 9, slot) > .82 ? 'rgba(255,244,222,' : 'rgba(' + colour + ',') + Math.min(1, left * twinkle * (.5 + .5 * (q[3] ?? 1))).toFixed(3) + ')'; c.fillRect(q[0] + jx - dot / 2, q[1] + jy - dot / 2, dot, dot); } }
  // Two names that cross do not push each other: the farther one goes dim, passes behind and comes back after.
  function pass(listed, dt, tall, still = 0) { listed.sort((a, b) => b.depth - a.depth); for (const one of listed) one.want = 1;
    if (still < .9) for (let i = 0; i < listed.length; i++) for (let j = i + 1; j < listed.length; j++) { const a = listed[i], b = listed[j]; if (a.alpha < .08 || b.alpha < .08) continue; const cross = Math.min(a.x + a.w * a.scale, b.x + b.w * b.scale) - Math.max(a.x, b.x), dy = Math.abs(b.y - a.y);
      if (cross > 0 && dy < tall) b.want = Math.min(b.want, .08 + .92 * Math.max(dy / tall, 1 - Math.min(1, cross / 60))); }
    for (const one of listed) one.fade = (one.fade ?? 1) + (one.want - (one.fade ?? 1)) * Math.min(1, dt * 6); }

  // What goes round the moon is read from the open setting itself: each part of it is one light, with its name and the value it has now.
  function nameOf(row) { if (row.dataset.sgName) return row.dataset.sgName; const el = row.querySelector(':scope > .sgp-k, :scope > summary, h3, h2'); if (!el) return ''; const copy = el.cloneNode(true); for (const extra of copy.querySelectorAll('small, .settings-state')) extra.remove(); return copy.textContent.replace(/\s+/g, ' ').trim().replace(/^\d+\.\s*/, ''); }
  function valueOf(row) { const lit = row.querySelector('.sgp-words [aria-pressed="true"]'); if (lit) return lit.textContent.trim();
    const ticks = row.querySelectorAll('.sgp-tick input'); if (ticks.length) return [...ticks].filter(tick => tick.checked).length + ' / ' + ticks.length;
    const told = row.querySelector(':scope > summary small, .settings-state'); if (told?.textContent.trim()) return told.textContent.replace(/\s+/g, ' ').trim().slice(0, 28);
    const field = row.querySelector('input:not([type="password"]):not([type="hidden"]):not([type="checkbox"]):not([type="file"]):not([type="number"])'); return field?.value ? field.value.replace(/^.*[\\/]/, '').slice(0, 22) : ''; }
  function rows() { const host = root?.querySelector('.sg-page-in'); if (!host) return [];
    for (const el of host.querySelectorAll('.sgp > .sgp-server')) el.dataset.sgName = tr('Server', '서버'); for (const el of host.querySelectorAll('.sg-old .settings-form-actions')) el.dataset.sgName = tr('Turn on and off', '켜고 끄기');
    const own = [...host.querySelectorAll('.sgp > .sgp-row, .sgp > .sgp-more, .sgp > .sgp-server')];
    const old = [...host.querySelectorAll('.sg-old .settings-section, .sg-old .settings-form-actions, .sg-old details.ai-v3-connection-guide')].filter(el => el.offsetParent !== null && !el.parentElement.closest('.settings-section, details') && el.textContent.trim());
    return [...own, ...old].filter(row => nameOf(row)); }
// A part that has to be done in order carries its place in that order (data-sg-step) and whether it is done (data-sg-done).
  // Those do not go round the moon: they stand on the way from this PC to the moon, first to last, and the first one not done is marked as next.
  function gather() { if (!root || mode !== 'page') return; const all = rows(), found = all.filter(row => !row.dataset.sgStep), spot = root.querySelector('.sg-sats'), mark = found.map(row => nameOf(row) + '=' + valueOf(row)).join('|');
    stepRows = all.filter(row => row.dataset.sgStep).sort((a, b) => Number(a.dataset.sgStep) - Number(b.dataset.sgStep)); const stepsNow = openId + ':' + stepRows.map(row => nameOf(row) + '=' + row.dataset.sgDone).join('|'); if (stepsNow !== stepMark) { stepMark = stepsNow; station(); }
    if (mark !== spot.dataset.mark) { spot.dataset.mark = mark; const before = new Map(sats.map(sat => [sat.name, sat]));
      spot.innerHTML = found.map((row, i) => `<button type="button" class="sg-sat" data-sat="${i}"><b>${esc(nameOf(row))}</b><small>${esc(valueOf(row))}</small></button>`).join('');
      sats = found.map((row, i) => { const name = nameOf(row), old = before.get(name), sr = steady(openId + i); return { name, el: spot.children[i], r: 215 + (i * 97 % 3) * 66, tx: .5 + sr() * .4, tz: (i % 2 ? 1 : -1) * (.22 + sr() * .5), sp: (i % 2 ? -1 : 1) * (.15 + sr() * .09), a0: old?.a0 ?? i * 2.1 + sr(), vis: old?.vis ?? 1, fade: old?.fade ?? 1, w: 0, x: 0, y: 0, depth: 1, scale: 1, alpha: 0 }; });
      for (const sat of sats) sat.w = sat.el.offsetWidth; }
    if (opened && !all.some(row => nameOf(row) === opened)) opened = '';
    for (const row of all) { const on = nameOf(row) === opened; if (row.classList.contains('is-open') !== on) row.classList.toggle('is-open', on); if (on && row.tagName === 'DETAILS' && !row.open) row.open = true; }
    root.querySelector('.sg').classList.toggle('is-opened', Boolean(opened)); }
  function openSat(name) { clearTimeout(shut); opened = name; gather(); }
  function station() { const spot = root?.querySelector('.sg-sts'); if (!spot) return; const own = mode === 'page' && stepRows.length > 0, bad = s.items.find(it => it.id === openId)?.st === 'bad';
    stations = mode !== 'page' ? [] : own ? stepRows.map(row => ({ n: nameOf(row), ok: row.dataset.sgDone === 'true', press: true })) : pathOf(openId); const cut = stations.findIndex(part => !part.ok);
    spot.innerHTML = stations.map((part, i) => { const tone = cut >= 0 && i === cut ? (part.press || !bad ? ' is-next' : ' is-cut') : cut >= 0 && i > cut ? ' is-dead' : '';
      return part.press ? `<button type="button" class="sg-st is-step${tone}" data-step="${esc(part.n)}"><i>${i + 1}</i>${esc(part.n)}${tone === ' is-next' ? `<em>${esc(tr('next', '다음'))}</em>` : ''}</button>` : `<span class="sg-st${tone}">${esc(part.n)}</span>`; }).join(''); }

  function frame(now) { raf = requestAnimationFrame(frame); if (!root || !ctx) return; resize(); const { w, h, dpr } = size; if (!w || !h) return;
    const dt = Math.min(.05, (now - (s.last || now)) / 1000); s.last = now; const calm = root.ownerDocument.documentElement.dataset.motion && root.ownerDocument.documentElement.dataset.motion !== 'full' ? .2 : 1, focus = mode === 'page', c = ctx;
    const k = Math.min(w / 1688, h / 1080), sx0 = w / 2 - 844 * k, sy0 = h / 2 - 540 * k, toX = x => sx0 + x * k, toY = y => sy0 + y * k, label = Math.max(.72, Math.min(2.2, k));
    // the moon stands right of the globe; with one of its settings open it rises to leave room under it
    const MX = 1130, MY = 560 - 190 * s.pf, close = focus && s.px >= 0 && Math.hypot((s.px - sx0) / k - MX, (s.py - sy0) / k - MY) < (s.near ? 560 : 420); s.near = close;
    s.f += ((focus ? 1 : 0) - s.f) * Math.min(1, dt * 4); s.pf += ((focus && opened ? 1 : 0) - s.pf) * Math.min(1, dt * 5); s.u += ((close || opened ? 1 : 0) - s.u) * Math.min(1, dt * (close ? 4.5 : 2)); s.sw += ((focus ? 1 : 0) - s.sw) * Math.min(1, dt * (focus ? 1.8 : 6));
    s.speed += (((focus ? close || opened : s.hover) ? 0 : calm) - s.speed) * Math.min(1, dt * 5); s.T += dt * s.speed; const f = s.f, ease = s.u * s.u * (3 - 2 * s.u);
    const cx = 844 + (400 - 844) * f, cy = 520 + (690 - 520) * f, rr = 195 + (175 - 195) * f;
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.globalCompositeOperation = 'source-over'; c.clearRect(0, 0, w, h); c.setTransform(dpr * k, 0, 0, dpr * k, dpr * sx0, dpr * sy0);
    const glow = c.createRadialGradient(cx, cy, 0, cx, cy, 520); glow.addColorStop(0, 'rgba(240,179,90,.18)'); glow.addColorStop(.5, 'rgba(240,179,90,.05)'); glow.addColorStop(1, 'rgba(240,179,90,0)'); c.fillStyle = glow; c.fillRect(cx - 560, cy - 560, 1120, 1120);
    c.globalCompositeOperation = 'lighter';
    // globe: it sways so that this PC's place stays in sight; the day side is lit by the real hour
    const yw = -home.lon * D + .5 * Math.sin(now / 5200) * calm + s.mx * .3, pit = .45 + s.my * .15, cyw = Math.cos(yw), syw = Math.sin(yw), cp = Math.cos(pit), sp = Math.sin(pit), date = new Date(), sun = -(date.getUTCHours() + date.getUTCMinutes() / 60 - 12) * 15 * D, sunX = Math.sin(sun), sunZ = Math.cos(sun);
    const turn = p => { const x = p[0] * cyw + p[2] * syw, z = -p[0] * syw + p[2] * cyw; return [x, p[1] * cp - z * sp, p[1] * sp + z * cp]; };
    const rim = c.createRadialGradient(cx, cy, rr * .72, cx, cy, rr * 1.18); rim.addColorStop(0, 'rgba(240,179,90,0)'); rim.addColorStop(.8, 'rgba(240,179,90,.10)'); rim.addColorStop(1, 'rgba(240,179,90,0)'); c.fillStyle = rim; c.beginPath(); c.arc(cx, cy, rr * 1.2, 0, 7); c.fill();
    for (const p of G) { const t = turn([p.x, p.y, p.z]), q = proj(t[0] * rr, t[1] * rr, t[2] * rr, cx, cy), front = t[2] > 0, day = Math.max(0, Math.min(1, .5 + (p.x * sunX + p.z * sunZ) * 2.2));
      if (p.hot) { c.fillStyle = 'rgba(255,255,255,' + (front ? .75 + .25 * Math.sin(now / 420) : .15).toFixed(2) + ')'; c.fillRect(q[0] - 1.5, q[1] - 1.5, 3, 3); continue; }
      const a = p.land ? (front ? .22 + .6 * day : .07) : (front ? .07 : .02), dot = p.land ? 1.7 : 1.2; c.fillStyle = p.land ? 'rgba(255,214,150,' + a.toFixed(2) + ')' : 'rgba(150,190,255,' + a.toFixed(2) + ')'; c.fillRect(q[0] - dot / 2, q[1] - dot / 2, dot, dot); }
    { const t = turn(HOME), q = proj(t[0] * rr, t[1] * rr, t[2] * rr, cx, cy); s.homeS = { x: q[0], y: q[1], front: t[2] > .05 };
      if (s.homeS.front) { for (let n = 0; n < 2; n++) { const ph = ((now / 1900) + n * .5) % 1; c.strokeStyle = 'rgba(255,236,200,' + ((1 - ph) * .7).toFixed(2) + ')'; c.lineWidth = 1.4; c.beginPath(); c.arc(q[0], q[1], 6 + ph * 34, 0, 7); c.stroke(); }
        c.fillStyle = 'rgba(255,255,255,.95)'; c.beginPath(); c.arc(q[0], q[1], 4, 0, 7); c.fill(); c.fillStyle = 'rgba(240,179,90,.35)'; c.beginPath(); c.arc(q[0], q[1], 12, 0, 7); c.fill(); } }

    // the whole of Settings: every category a head of light with a tail of grains, each on its own path round the globe
    const shrink = 1 - .3 * f, dim = 1 - f, named = [];
    for (const it of s.items) { if (!it.el) continue; const g = it.o, a = it.a0 + s.T * g.sp, colour = it.st === 'bad' ? RED : COL[it.g], dir = Math.sign(g.sp), group = it.st === 'bad' ? 3 : it.g, lg = s.hl == null || s.hl === group ? 1 : .1; it.lg += (lg - it.lg) * Math.min(1, dt * 7);
      const blink = (it.st === 'bad' ? .55 + .45 * Math.sin(now / 260) : it.st === 'off' ? .45 : 1) * it.lg;
      if (it.id === 'home') { const front = s.homeS.front ? 1 : 0; it.vis += (front - it.vis) * Math.min(1, dt * 6); it.x = toX(s.homeS.x) + 10; it.y = toY(s.homeS.y); it.scale = label; it.alpha = dim * it.vis * it.lg; it.depth = 2; named.push(it); continue; }
      if (dim > .01) dust(c, turnAt => { const o = orbit(it, turnAt, shrink), q = proj(o[0], o[1], o[2], cx, cy); return [q[0], q[1], q[2], (o[2] + 600) / 1200]; }, a, dir, it.st === 'off' ? 50 : 120, colour, .95 * dim * blink, it.a0 * 10, now);
      const o = orbit(it, a, shrink), q = proj(o[0], o[1], o[2], cx, cy), depth = (o[2] + 600) / 1200;
      c.fillStyle = 'rgba(' + colour + ',' + (.3 * dim * blink).toFixed(2) + ')'; c.beginPath(); c.arc(q[0], q[1], 9 * q[2], 0, 7); c.fill(); c.fillStyle = 'rgba(255,244,222,' + (dim * blink).toFixed(2) + ')'; c.beginPath(); c.arc(q[0], q[1], 3.4 * q[2], 0, 7); c.fill();
      if (s.hov === it.id && s.homeS.front && f < .05) { const way = c.createLinearGradient(s.homeS.x, s.homeS.y, q[0], q[1]); way.addColorStop(0, 'rgba(255,255,255,.8)'); way.addColorStop(1, 'rgba(' + colour + ',.7)'); c.strokeStyle = way; c.lineWidth = 1.5; c.beginPath(); c.moveTo(s.homeS.x, s.homeS.y); c.quadraticCurveTo((s.homeS.x + q[0]) / 2, Math.min(s.homeS.y, q[1]) - 70, q[0], q[1]); c.stroke(); }
      const behind = Math.hypot(q[0] - cx, q[1] - cy) < rr * 1.1 && o[2] < 0 ? 0 : 1; it.vis += (behind - it.vis) * Math.min(1, dt * 6);
      it.x = toX(q[0]); it.y = toY(q[1]); it.scale = (.72 + .4 * depth) * label; it.alpha = (.3 + .7 * depth) * dim * it.vis * it.lg; it.depth = depth; named.push(it); }
    pass(named, dt, 30 * label, s.hover ? 1 : 0); for (const it of named) { const alpha = it.alpha * it.fade; it.el.style.transform = `translate(${it.x.toFixed(1)}px,${(it.y - 22).toFixed(1)}px) scale(${it.scale.toFixed(3)})`; it.el.style.opacity = alpha.toFixed(3); it.el.style.zIndex = String(Math.round(it.depth * 100)); it.el.style.pointerEvents = alpha < .2 || focus ? 'none' : ''; }

    // one setting open: it is a moon beside the globe, joined to this PC's place by a way of light
    const box = root.querySelector('.sg'); box.style.setProperty('--sg-k', label.toFixed(3)); box.style.setProperty('--sg-left', toX(84).toFixed(1) + 'px'); box.style.setProperty('--sg-top', toY(180).toFixed(1) + 'px');
    if (f > .01) { const item = s.items.find(it => it.id === openId), colour = item?.st === 'bad' ? RED : COL[item?.g ?? 0], mr = 70 + 8 * s.pf, hx = s.homeS.x, hy = s.homeS.y, bx = (hx + MX) / 2, by = Math.min(hy, MY) - 250, at = t => { const v = 1 - t; return [v * v * hx + 2 * v * t * bx + t * t * MX, v * v * hy + 2 * v * t * by + t * t * MY]; };
      const count = stations.length, cutAt = stations.findIndex(one => !one.ok), where = i => .14 + (count > 1 ? i / (count - 1) : .5) * .54, cut = cutAt < 0 ? 2 : where(cutAt), end = Math.min(1, s.sw * 1.15), bad = item?.st === 'bad';
      if (s.homeS.front) { for (let i = 0; i < 120; i++) { const t0 = i / 120, t1 = (i + 1) / 120; if (t1 > end) break; const a = at(t0), b = at(t1), dead = t0 > cut; if (dead && i % 4 > 1) continue; c.strokeStyle = dead ? 'rgba(' + (bad ? RED : '255,255,255') + ',' + (.24 * f).toFixed(2) + ')' : 'rgba(255,240,215,' + ((.25 + .45 * t0) * f).toFixed(2) + ')'; c.lineWidth = dead ? 1 : 1.6; c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); c.stroke(); }
        for (let n = 0; n < 3; n++) { const t = ((now / 2600) + n / 3) % 1, limit = Math.min(cut, 1); if (t > limit || t > end) continue; const p = at(t); c.fillStyle = 'rgba(255,244,222,' + (f * Math.sin(t / limit * Math.PI)).toFixed(2) + ')'; c.beginPath(); c.arc(p[0], p[1], 3, 0, 7); c.fill(); } }
      const marks = root.querySelector('.sg-sts').children; for (let i = 0; i < marks.length; i++) { const t = where(i), p = at(t), el = marks[i], isCut = i === cutAt, dead = cutAt >= 0 && i > cutAt, on = t <= end && s.homeS.front;
        el.style.opacity = (on ? (dead ? (stations[i].press ? .6 : .35) : 1) * f : 0).toFixed(2); el.style.pointerEvents = on && stations[i].press ? 'auto' : 'none'; el.style.transform = stations[i].press ? `translate(${(toX(p[0]) + 10 * label).toFixed(1)}px,${toY(p[1]).toFixed(1)}px) translateY(-50%) scale(${label.toFixed(3)})` : `translate(${toX(p[0]).toFixed(1)}px,${(toY(p[1]) + (i % 2 ? 12 : -40) * label).toFixed(1)}px) translateX(-50%) scale(${label.toFixed(3)})`;
        if (on) { const hot = isCut && (bad || stations[i].press), tint = stations[i].press ? '240,179,90' : RED; c.fillStyle = hot ? 'rgba(' + tint + ',' + ((.6 + .4 * Math.sin(now / 240)) * f).toFixed(2) + ')' : dead || isCut ? 'rgba(255,255,255,' + (.25 * f).toFixed(2) + ')' : 'rgba(255,244,222,' + (.95 * f).toFixed(2) + ')'; c.beginPath(); c.arc(p[0], p[1], hot ? 6 : 4, 0, 7); c.fill(); if (hot) { c.strokeStyle = 'rgba(' + tint + ',' + (.5 * f).toFixed(2) + ')'; c.lineWidth = 1; c.beginPath(); c.arc(p[0], p[1], 10 + 5 * Math.sin(now / 240), 0, 7); c.stroke(); } } }
      const halo = c.createRadialGradient(MX, MY, 0, MX, MY, 280); halo.addColorStop(0, 'rgba(' + colour + ',' + (.2 * f).toFixed(2) + ')'); halo.addColorStop(1, 'rgba(' + colour + ',0)'); c.fillStyle = halo; c.fillRect(MX - 280, MY - 280, 560, 560);
      const spin = now / 4200 * calm; for (const p of MOON) { const x = p[0] * Math.cos(spin) + p[2] * Math.sin(spin), z = -p[0] * Math.sin(spin) + p[2] * Math.cos(spin), q = proj(x * mr, p[1] * mr, z * mr, MX, MY); c.fillStyle = 'rgba(' + colour + ',' + ((z > 0 ? .8 : .15) * f).toFixed(2) + ')'; c.fillRect(q[0] - 1, q[1] - 1, 2, 2); }
      // its settings go round it; when the pointer comes near they stop and stand in one line on one path, always in the same order
      const total = sats.length, gap = Math.min(.42, 2.5 / Math.max(1, total)), fade = (1 - s.pf) * s.sw * f, lined = [];
      if (ease > .01 && total) { c.strokeStyle = 'rgba(' + colour + ',' + (.2 * ease * fade).toFixed(3) + ')'; c.lineWidth = 1; c.beginPath(); c.arc(MX, MY, 250, -gap * (total - 1) / 2 - .16, gap * (total - 1) / 2 + .16); c.stroke(); }
      sats.forEach((sat, i) => { const a = sat.a0 + s.T * sat.sp, dir = Math.sign(sat.sp), spotAt = turnAt => { const x = sat.r * Math.cos(turnAt), z = sat.r * Math.sin(turnAt), y1 = -z * Math.sin(sat.tx), z1 = z * Math.cos(sat.tx), q = proj(x * Math.cos(sat.tz) - y1 * Math.sin(sat.tz), x * Math.sin(sat.tz) + y1 * Math.cos(sat.tz), z1, MX, MY); return [q[0], q[1], q[2], 1]; };
        if (fade * (1 - ease) > .02) dust(c, spotAt, a, dir, 90, colour, .9 * fade * (1 - ease), i * 3.7 + 1, now, .9);
        const q0 = spotAt(a), stand = (i - (total - 1) / 2) * gap, q = [q0[0] + (MX + Math.cos(stand) * 250 - q0[0]) * ease, q0[1] + (MY + Math.sin(stand) * 250 - q0[1]) * ease, q0[2] + (1.05 - q0[2]) * ease];
        c.fillStyle = 'rgba(' + colour + ',' + (.3 * fade).toFixed(2) + ')'; c.beginPath(); c.arc(q[0], q[1], 8 * q[2], 0, 7); c.fill(); c.fillStyle = 'rgba(255,244,222,' + fade.toFixed(2) + ')'; c.beginPath(); c.arc(q[0], q[1], 3.2 * q[2], 0, 7); c.fill();
        const clear = ease < .5 && Math.hypot(q[0] - MX, q[1] - MY) < mr * 1.3 && q[2] < 1 ? 0 : 1; sat.vis += (clear - sat.vis) * Math.min(1, dt * 6);
        sat.x = toX(q[0]) + 8 * label; sat.y = toY(q[1]); sat.depth = q[2]; sat.scale = (.82 + .22 * Math.max(0, Math.min(1, (q[2] - .85) / .3))) * label; sat.alpha = fade * sat.vis * (.45 + .55 * Math.max(0, Math.min(1, (q[2] - .8) / .35))); lined.push(sat); });
      pass(lined, dt, 34 * label, ease); for (const sat of lined) { const alpha = sat.alpha * sat.fade; sat.el.style.transform = `translate(${sat.x.toFixed(1)}px,${(sat.y - 22).toFixed(1)}px) scale(${sat.scale.toFixed(3)})`; sat.el.style.opacity = alpha.toFixed(3); sat.el.style.zIndex = String(Math.round(sat.depth * 100)); sat.el.style.pointerEvents = alpha < .25 || opened ? 'none' : ''; }
      box.style.setProperty('--sg-mx', toX(MX).toFixed(1) + 'px'); box.style.setProperty('--sg-my', (toY(MY) + (mr + 40) * k).toFixed(1) + 'px'); }
  }

  function setWord(event) { const word = event.target.closest?.('[data-sgp-set]'); if (!word || word.disabled) return; const control = root.querySelector(word.dataset.sgpSet); if (!control) return;
    if (control.type === 'checkbox') { const on = word.dataset.value === 'true'; if (control.checked === on) return; control.checked = on; } else { if (control.value === word.dataset.value) return; control.value = word.dataset.value; }
    control.dispatchEvent(new Event('change', { bubbles: true }));
    for (const other of root.querySelectorAll('[data-sgp-set]')) if (other.dataset.sgpSet === word.dataset.sgpSet && other.isConnected) other.setAttribute('aria-pressed', String(other.dataset.value === word.dataset.value)); }
  // A setting that is only a choice of words goes back to its place once a word is chosen; one with more in it stays open.
  function press(event) { const target = event.target, sat = target.closest?.('.sg-sat'), stepAt = target.closest?.('.sg-st.is-step'); if (sat) { openSat(sats[Number(sat.dataset.sat)]?.name || ''); return; } if (stepAt) { openSat(stepAt.dataset.step); return; }
    const row = target.closest?.('.is-open'), word = target.closest?.('.sgp-words button'); setWord(event); if (!opened) return;
    if (row && word && row.querySelectorAll('.sgp-words').length === 1 && ![...row.querySelectorAll('input, textarea, select, .sgp-act')].some(el => el.offsetParent)) { clearTimeout(shut); shut = setTimeout(() => openSat(''), 620); return; }
    if (target.isConnected && !target.closest('.is-open, .sgp-save, .sg-st, dialog, a')) openSat(''); }
  function onKey(event) { if (event.key === 'Escape' && opened && !root.ownerDocument.querySelector('dialog[open]')) openSat(''); }
  function over(event) { const name = event.target.closest?.('.sg-name'), group = event.target.closest?.('[data-sg-group]'); s.hover = Boolean(name); s.hov = name?.dataset.sg || ''; s.hl = group ? Number(group.dataset.sgGroup) : null; }
  function out(event) { if (!root?.contains(event.relatedTarget)) { s.hover = false; s.hov = ''; s.hl = null; s.px = s.py = -1; } }
  function move(event) { const edge = root.getBoundingClientRect(); s.px = event.clientX - edge.left; s.py = event.clientY - edge.top; s.mx = s.px / edge.width - .5; s.my = s.py / edge.height - .5; }

  // What is open beside the globe. Going from one setting to another keeps the globe where it is.
  const keyOf = (leaf, params) => leaf + '|' + (params?.get?.('open') || '') + '|' + (params?.get?.('show') || '');
  function show(leaf, params) { if (!root) return; try { closePage?.(); } catch { /* the page had already gone */ } closePage = null; shown = keyOf(leaf, params); opened = ''; sats = []; stepRows = []; stepMark = ''; s.sw = 0; s.u = 0; clearTimeout(shut);
    const box = root.querySelector('.sg'), host = root.querySelector('.sg-page-in'), spot = root.querySelector('.sg-sats'), own = leaf === 'general', ai = leaf === 'ai-connections'; mode = own && !params?.get?.('open') ? 'map' : 'page'; host.innerHTML = ''; spot.innerHTML = ''; spot.dataset.mark = '';
    box.classList.toggle('is-page', mode === 'page'); box.classList.toggle('is-ai', mode === 'page' && ai); box.classList.remove('is-opened');
    openId = mode !== 'page' ? '' : own ? (params.get('open') === 'screen' ? 'screen' : 'home') : ai ? params?.get?.('show') || 'openai' : leaf; station(); if (mode !== 'page') { void load(); return; }
    host.classList.add('is-arriving'); clearTimeout(arrive); arrive = setTimeout(() => host.classList.remove('is-arriving'), 1400);
    if (ai) { host.innerHTML = '<div class="sgp sgp-head"></div><div class="sg-old"></div>'; head(); }
    try { closePage = own ? panels.open(openId, host) : pages.open(leaf, ai ? host.querySelector('.sg-old') : host, params); } catch (error) { toast(error.message || String(error), 'error'); }
    const mine = epoch, want = openId; if (ai) { let tries = 0; const pick = () => { if (mine !== epoch || !root || openId !== want) return; const button = root.querySelector(`[data-ai-target="${globalThis.CSS?.escape ? CSS.escape(want) : want}"]`); if (button) { if (button.getAttribute('aria-pressed') !== 'true' && button.getAttribute('aria-selected') !== 'true') button.click(); } else if (tries++ < 30) setTimeout(pick, 100); }; pick(); }
    gather(); }
  // An AI connection keeps the controls it had; its name and how it is are said in the globe's own words.
  function head() { const spot = root?.querySelector('.sgp-head'), it = s.items.find(row => row.id === openId); if (!spot || !it) return; const tone = it.st === 'bad' ? 'sgp-bad' : it.st === 'ok' ? 'sgp-good' : '', mark = it.n + it.s + it.st; if (spot.dataset.mark === mark) return; spot.dataset.mark = mark;
    spot.innerHTML = `<p class="sgp-group sgp-g1">${esc(tr('AIs that call AWIW', 'AWIW를 부르는 AI'))}</p><h2 class="sgp-title">${esc(it.n)}</h2><p class="sgp-say">${esc(it.near ? tr('An app on this PC. It reaches AWIW without going out to the network.', '이 PC 안의 앱입니다. 인터넷으로 나가지 않고 AWIW에 닿습니다.') : tr('It reaches AWIW from across the network, through a way opened on this PC.', '인터넷 건너에서 이 PC가 열어 둔 길로 AWIW에 닿습니다.'))} <b class="${tone}">${esc(it.s)}</b></p>`; }
  function moved() { const mine = epoch; setTimeout(() => { if (mine !== epoch || !root) return; const match = /^#settings\/([a-z-]+)(?:\?(.*))?$/.exec(globalThis.location.hash); if (!match) return; const params = new URLSearchParams(match[2] || ''); if (keyOf(match[1], params) !== shown) show(match[1], params); }, 80); }

  return {
    render: () => '',
    mount(target, leaf, params) { root = target; epoch++; s.hover = false; s.hov = ''; s.hl = null; s.last = 0; s.px = s.py = -1;
      root.innerHTML = `<div class="sg"><canvas></canvas><h1>${esc(tr('SETTINGS', 'SETTINGS · 설정'))}</h1><div class="sg-names"></div><div class="sg-sts"></div><div class="sg-foot"><div class="sg-legend"></div><p>${esc(tr('A name under the pointer stops; press it to open.', '이름에 마우스를 올리면 멈추고, 누르면 열립니다'))}</p></div><a class="sg-back" href="#settings/general">${esc(tr('← The whole globe', '← 전체 보기'))}</a><div class="sg-page"><div class="sg-page-in"></div></div><div class="sg-sats"></div><p class="sg-hint">${esc(tr('Bring the pointer near the moon: its settings stop and stand in line. Press one to open it.', '마우스를 달 가까이 가져가면 설정들이 멈춰 줄을 섭니다. 하나를 누르면 열립니다.'))}</p></div>`;
      canvas = root.querySelector('canvas'); ctx = canvas.getContext('2d'); size = { w: 0, h: 0, dpr: 1 }; paint(); show(leaf, params);
      root.addEventListener('mouseover', over); root.addEventListener('mouseout', out); root.addEventListener('pointermove', move); root.addEventListener('click', press); globalThis.addEventListener('hashchange', moved); globalThis.addEventListener('keydown', onKey);
      // The open setting repaints itself as it is read and changed; what goes round the moon is read again after each change.
      watch = new (root.ownerDocument.defaultView.MutationObserver)(() => gather()); watch.observe(root.querySelector('.sg-page-in'), { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-pressed', 'hidden', 'open'] });
      void load(); timer = setInterval(() => { if (root && root.ownerDocument.visibilityState !== 'hidden') void load(); }, 15000); cancelAnimationFrame(raf); raf = requestAnimationFrame(frame); },
    unmount() { epoch++; cancelAnimationFrame(raf); clearInterval(timer); clearTimeout(shut); clearTimeout(arrive); watch?.disconnect(); watch = null; try { closePage?.(); } catch { /* the page had already gone */ } closePage = null;
      if (root) { root.removeEventListener('mouseover', over); root.removeEventListener('mouseout', out); root.removeEventListener('pointermove', move); root.removeEventListener('click', press); } globalThis.removeEventListener('hashchange', moved); globalThis.removeEventListener('keydown', onKey);
      for (const it of s.items) it.el = null; sats = []; opened = ''; root = canvas = ctx = null; },
  };
}
