// Settings as a globe of light. The place of this PC (read from its time zone, nothing is asked of the network) is lit
// on the globe: that is this AWIW. Every settings category goes round it as a light with a tail — what is on this PC
// close by, what lies across the network far out, what is cut off on a far path of its own in red. A name under the
// pointer stops the turning and shows the way from this PC to it; pressing it opens that settings page beside the
// globe. The categories come from one list and their paths are worked out from it, so one more category is one more
// entry. The settings themselves, and how they are saved, are the pages that were already there.
import { getLocale } from '../shared/i18n.js';
import { LAND, ZONES } from './settings-globe-map.js';
import { createGlobePanels } from './settings-globe-panels.js';
import { escapeHtml } from './html-escape.js';

const WORDS = new Set(['civitai', 'updates', 'downloads', 'youtube', 'ai-connections']);
const D = Math.PI / 180, F = 1500, R = 195;
const COL = ['240,179,90', '120,190,255', '200,242,90'], RED = '255,122,102';
const esc = escapeHtml;
const xyz = (lat, lon) => [Math.cos(lat * D) * Math.sin(lon * D), Math.sin(lat * D), Math.cos(lat * D) * Math.cos(lon * D)];
const inside = (x, y, poly) => { let on = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) on = !on; } return on; };
const isLand = (lon, lat) => lat < -68 - 4 * Math.sin(lon * .05) || LAND.some(poly => inside(lon, lat, poly));
// A small steady generator: the same category keeps the same path every time the page is opened.
const steady = text => { let seed = 2166136261; for (const ch of text) seed = Math.imul(seed ^ ch.charCodeAt(0), 16777619); return () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; };

const FAR = [[40.7,-74],[34,-118.2],[43.7,-79.4],[19.4,-99.1],[61.2,-149.9],[21.3,-157.9],[-23.5,-46.6],[-34.6,-58.4],[4.7,-74.1],[-12,-77],[51.5,-.1],[48.9,2.3],[52.5,13.4],[40.4,-3.7],[41.9,12.5],[59.3,18.1],[55.8,37.6],[41,29],[30,31.2],[6.5,3.4],[-1.3,36.8],[-26.2,28],[25.2,55.3],[28.6,77.2],[19.1,72.9],[13.8,100.5],[1.3,103.8],[-6.2,106.8],[14.6,121],[39.9,116.4],[31.2,121.5],[22.3,114.2],[35.7,139.7],[37.5,127],[-33.9,151.2],[-36.8,174.8],[64.1,-21.9],[43.1,131.9]];

function place() { let zone = ''; try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { /* falls back to the clock offset */ }
  if (ZONES[zone]) return { lat: ZONES[zone][0], lon: ZONES[zone][1], city: zone.split('/').pop().replace(/_/g, ' ') };
  return { lat: 30, lon: -new Date().getTimezoneOffset() / 4, city: '' }; }

export function createSettingsGlobe({ toast = () => {}, pages, ...rest } = {}) {
  const panels = createGlobePanels({ toast, ...rest });
  const ko = () => getLocale() === 'ko', tr = (en, kr) => ko() ? kr : en;
  const home = place(), HOME = xyz(home.lat, home.lon), G = [], MOON = [];
  // where light can go from this place: every far city with the angle to it, without those too near or straight through the earth
  const REACH = FAR.map(([lat, lon]) => { const d = xyz(lat, lon), ang = Math.acos(Math.max(-1, Math.min(1, d[0] * HOME[0] + d[1] * HOME[1] + d[2] * HOME[2]))); return { d, ang }; }).filter(to => to.ang > .16 && to.ang < 2.9);
  for (let n = 0; n < 26000; n++) { const y = 1 - 2 * (n + .5) / 26000, lat = Math.asin(y) / D, lon = ((n * 2.399963 / D) % 360 + 540) % 360 - 180, land = isLand(lon, lat); if (!land && n % 12) continue;
    const p = xyz(lat, lon), far = Math.acos(Math.min(1, p[0] * HOME[0] + p[1] * HOME[1] + p[2] * HOME[2])) / D; G.push({ x: p[0], y: p[1], z: p[2], land, hot: land && far < 5.5 }); }
  for (let n = 0; n < 460; n++) { const y = 1 - 2 * (n + .5) / 460, r = Math.sqrt(1 - y * y), a = n * 2.399963; MOON.push([r * Math.cos(a), y, r * Math.sin(a)]); }
  const s = { data: {}, items: [], T: 0, speed: 1, f: 0, hover: false, hov: '', hl: null, mx: 0, my: 0, last: 0, homeS: null, arcT: 0, arcNext: .4, arcs: [] };
  const LOCAL = ['json', 'toml', 'gemini', 'generic'];
  let sync = 0, root = null, canvas = null, ctx = null, moonCanvas = null, moonCtx = null, raf = 0, timer = null, closePage = null, shown = '', openId = '', arrive = 0, mode = 'map', epoch = 0, size = { w: 0, h: 0, dpr: 1 }, moons = [];
  const api = async url => { try { const response = await fetch(url); return response.ok ? await response.json() : null; } catch { return null; } };
  // A grain of a tail keeps its place on the path once the head has passed, and twinkles there.
  const grain = (seed, n) => { const v = Math.sin(seed * 12.9898 + n * 78.233) * 43758.5453; return v - Math.floor(v); };

  function list() { const d = s.data, out = [], add = (id, group, near, name, status, href, state = 'ok') => out.push({ id, g: group, near, n: name, s: status, href, st: state });
    const version = d.updates?.current?.version || '', open = d.openai?.runtime, remote = d.remote?.runtime, civitai = d.civitai, yt = d.youtube, engine = d.downloads?.downloadTransfer?.engine;
    add('home', 0, true, tr('This AWIW', '이 AWIW'), [version, tr('running', '켜져 있음'), home.city && tr(`near ${home.city}`, `${home.city} 근처`)].filter(Boolean).join(' · '), '#settings/general?open=home');
    add('screen', 0, true, tr('Screen', '화면'), tr(getLocale() === 'ko' ? '한국어' : 'English', getLocale() === 'ko' ? '한국어' : 'English'), '#settings/general?open=screen');
    add('storage', 0, true, tr('Storage', '저장 공간'), tr('previews · copies · logs', '미리보기 · 사본 · 기록'), '#settings/general?open=storage');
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
    for (const it of s.items) { it.el = names.querySelector(`[data-sg="${it.id}"]`); it.w = it.el.offsetWidth; it.fade = it.fade ?? 1; }
    const groups = [tr('AWIW itself', 'AWIW 자체'), tr('AIs that call AWIW', 'AWIW를 부르는 AI'), tr('Where AWIW goes', 'AWIW가 다녀오는 곳'), tr('Cut off', '끊긴 곳')];
    head(); legend.innerHTML = groups.map((name, i) => { const count = s.items.filter(it => i === 3 ? it.st === 'bad' : it.g === i && it.st !== 'bad').length, colour = i === 3 ? RED : COL[i]; return count || i < 3 ? `<button data-sg-group="${i}"><i style="background:rgb(${colour});box-shadow:0 0 12px rgb(${colour})"></i>${esc(name)} ${count}</button>` : ''; }).join(''); }

  async function load() { const mine = epoch, [ai, remote, civitai, youtube, downloads, updates] = await Promise.all([api('/api/ai-connections'), api('/api/ai-connections/remote'), api('/api/settings/civitai'), api('/api/youtube/status'), api('/api/settings/downloads'), api('/api/app/updates')]);
    if (mine !== epoch || !root) return; s.data = { openai: ai?.openai, local: ai?.local, remote, civitai, youtube, downloads, updates }; paint(); }

  function resize() { if (!root || !canvas) return; const w = root.clientWidth, h = root.clientHeight, dpr = Math.min(2, globalThis.devicePixelRatio || 1); const edge = root.getBoundingClientRect(), cx = Math.round((edge.left + edge.width / 2) / (globalThis.innerWidth || 1) * 1000) / 1000; if (cx !== size.cx) root.ownerDocument.documentElement.style.setProperty('--sg-cxf', String(cx)); if (w === size.w && h === size.h && dpr === size.dpr) { size.cx = cx; return; } size = { w, h, dpr, cx };
    for (const sheet of [canvas, moonCanvas]) { sheet.width = Math.round(w * dpr); sheet.height = Math.round(h * dpr); } }
  const proj = (x, y, z, cx, cy) => { const k = F / (F - z); return [cx + x * k, cy - y * k, k]; };
  function orbit(it, a) { const g = it.o, x = g.r * Math.cos(a), z = g.r * Math.sin(a), y1 = -z * Math.sin(g.tx), z1 = z * Math.cos(g.tx), x2 = x * Math.cos(g.tz) - y1 * Math.sin(g.tz), y2 = x * Math.sin(g.tz) + y1 * Math.cos(g.tz);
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

  function frame(now) { raf = requestAnimationFrame(frame); if (!root || !ctx) return; resize(); const { w, h, dpr } = size; if (!w || !h) return;
    const dt = Math.min(.05, (now - (s.last || now)) / 1000); s.last = now; const calm = root.ownerDocument.documentElement.dataset.motion && root.ownerDocument.documentElement.dataset.motion !== 'full' ? .2 : 1, focus = mode === 'page', c = ctx;
    const k = Math.min(w / 1688, h / 1080), sx0 = w / 2 - 844 * k, sy0 = h / 2 - 540 * k, toX = x => sx0 + x * k, toY = y => sy0 + y * k, label = Math.max(.72, Math.min(2.2, k));
    s.f += ((focus ? 1 : 0) - s.f) * Math.min(1, dt * 4); s.speed += ((!focus && s.hover ? 0 : calm) - s.speed) * Math.min(1, dt * 5); s.T += dt * s.speed; const f = s.f;
    // The globe keeps its place and keeps turning. With a setting open it is the scene behind: the stylesheet dims and softens this sheet.
    const cx = 844, cy = 520, rr = 195;
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.globalCompositeOperation = 'source-over'; c.clearRect(0, 0, w, h); c.setTransform(dpr * k, 0, 0, dpr * k, dpr * sx0, dpr * sy0);
    const glow = c.createRadialGradient(cx, cy, 0, cx, cy, 520); glow.addColorStop(0, 'rgba(240,179,90,.18)'); glow.addColorStop(.5, 'rgba(240,179,90,.05)'); glow.addColorStop(1, 'rgba(240,179,90,0)'); c.fillStyle = glow; c.fillRect(cx - 560, cy - 560, 1120, 1120);
    c.globalCompositeOperation = 'lighter';
    const yw = -home.lon * D + .5 * Math.sin(now / 5200) * calm + s.mx * .3, pit = .45 + s.my * .15, cyw = Math.cos(yw), syw = Math.sin(yw), cp = Math.cos(pit), sp = Math.sin(pit), date = new Date(), sun = -(date.getUTCHours() + date.getUTCMinutes() / 60 - 12) * 15 * D, sunX = Math.sin(sun), sunZ = Math.cos(sun);
    const turn = p => { const x = p[0] * cyw + p[2] * syw, z = -p[0] * syw + p[2] * cyw; return [x, p[1] * cp - z * sp, p[1] * sp + z * cp]; };
    const rim = c.createRadialGradient(cx, cy, rr * .72, cx, cy, rr * 1.18); rim.addColorStop(0, 'rgba(240,179,90,0)'); rim.addColorStop(.8, 'rgba(240,179,90,.10)'); rim.addColorStop(1, 'rgba(240,179,90,0)'); c.fillStyle = rim; c.beginPath(); c.arc(cx, cy, rr * 1.2, 0, 7); c.fill();
    for (const p of G) { const t = turn([p.x, p.y, p.z]), q = proj(t[0] * rr, t[1] * rr, t[2] * rr, cx, cy), front = t[2] > 0, day = Math.max(0, Math.min(1, .5 + (p.x * sunX + p.z * sunZ) * 2.2));
      if (p.hot) { c.fillStyle = 'rgba(255,255,255,' + (front ? .75 + .25 * Math.sin(now / 420) : .15).toFixed(2) + ')'; c.fillRect(q[0] - 1.5, q[1] - 1.5, 3, 3); continue; }
      const a = p.land ? (front ? .22 + .6 * day : .07) : (front ? .07 : .02), dot = p.land ? 1.5 : 1.2; c.fillStyle = p.land ? 'rgba(255,214,150,' + a.toFixed(2) + ')' : 'rgba(150,190,255,' + a.toFixed(2) + ')'; c.fillRect(q[0] - dot / 2, q[1] - dot / 2, dot, dot); }
    { const t = turn(HOME), q = proj(t[0] * rr, t[1] * rr, t[2] * rr, cx, cy); s.homeS = { x: q[0], y: q[1], front: t[2] > .05 };
      if (s.homeS.front) { for (let n = 0; n < 2; n++) { const ph = ((now / 1900) + n * .5) % 1; c.strokeStyle = 'rgba(255,236,200,' + ((1 - ph) * .7).toFixed(2) + ')'; c.lineWidth = 1.4; c.beginPath(); c.arc(q[0], q[1], 6 + ph * 34, 0, 7); c.stroke(); }
        c.fillStyle = 'rgba(255,255,255,.95)'; c.beginPath(); c.arc(q[0], q[1], 4, 0, 7); c.fill(); c.fillStyle = 'rgba(240,179,90,.35)'; c.beginPath(); c.arc(q[0], q[1], 12, 0, 7); c.fill(); } }

    // light leaves this place for the far cities along high bows: a head runs out drawing its line, the city answers with a ring,
    // the line stays a while as the tie between the two, then lets go from this end. Several are on their way at once.
    s.arcT += dt * (calm < 1 ? .4 : 1);
    if (REACH.length && s.arcs.length < (calm < 1 ? 3 : 7) && s.arcT > s.arcNext) { let to = REACH[Math.floor(Math.random() * REACH.length)]; for (let n = 0; n < 4 && s.arcs.some(a => a.to === to); n++) to = REACH[Math.floor(Math.random() * REACH.length)];
      if (!s.arcs.some(a => a.to === to)) s.arcs.push({ to, t0: s.arcT, dur: 1.5 + to.ang * .75, lift: .1 + .2 * to.ang / Math.PI, so: Math.sin(to.ang) }); s.arcNext = s.arcT + .3 + Math.random() * .7; }
    s.arcs = s.arcs.filter(a => s.arcT - a.t0 < a.dur + 3.1);
    for (const a of s.arcs) { const u = s.arcT - a.t0, ease = v => v * v * (3 - 2 * v), head = ease(Math.min(1, u / a.dur)), tail = u > a.dur + 1.9 ? ease(Math.min(1, (u - a.dur - 1.9) / 1.2)) : 0, held = u > a.dur ? Math.max(0, 1 - (u - a.dur) / 3.1) : 1;
      const at = v => { const k1 = Math.sin((1 - v) * a.to.ang) / a.so, k2 = Math.sin(v * a.to.ang) / a.so, up = 1 + a.lift * Math.sin(Math.PI * v), t = turn([(HOME[0] * k1 + a.to.d[0] * k2) * up, (HOME[1] * k1 + a.to.d[1] * k2) * up, (HOME[2] * k1 + a.to.d[2] * k2) * up]);
        const q = proj(t[0] * rr, t[1] * rr, t[2] * rr, cx, cy); return { x: q[0], y: q[1], see: t[2] > 0 ? 1 : t[0] * t[0] + t[1] * t[1] < 1 ? 0 : .3 }; };
      const N = 44; let last = null; c.lineCap = 'round';
      for (let n = 0; n <= N; n++) { const v = tail + (head - tail) * n / N, p = at(v);
        if (last && (p.see || last.see)) { const near = 1 - (head - v) / Math.max(.001, head - tail), alpha = Math.min(p.see, last.see || p.see) * (u < a.dur ? .16 + .7 * near * near * near : .16 + .34 * held);
          c.strokeStyle = 'rgba(255,224,170,' + alpha.toFixed(3) + ')'; c.lineWidth = u < a.dur ? .9 + 1.1 * near * near : 1.1; c.beginPath(); c.moveTo(last.x, last.y); c.lineTo(p.x, p.y); c.stroke(); }
        last = p; }
      if (u < a.dur && last && last.see) { const g = c.createRadialGradient(last.x, last.y, 0, last.x, last.y, 9); g.addColorStop(0, 'rgba(255,255,255,' + (.95 * last.see).toFixed(2) + ')'); g.addColorStop(.3, 'rgba(255,226,170,' + (.5 * last.see).toFixed(2) + ')'); g.addColorStop(1, 'rgba(255,226,170,0)'); c.fillStyle = g; c.beginPath(); c.arc(last.x, last.y, 9, 0, 7); c.fill(); }
      if (u >= a.dur) { const t = turn(a.to.d); if (t[2] > 0) { const q = proj(t[0] * rr, t[1] * rr, t[2] * rr, cx, cy), ring = Math.min(1, (u - a.dur) / 1.3);
          if (ring < 1) { c.strokeStyle = 'rgba(255,236,200,' + ((1 - ring) * .8).toFixed(2) + ')'; c.lineWidth = 1.2; c.beginPath(); c.arc(q[0], q[1], 2 + ring * 16, 0, 7); c.stroke(); }
          c.fillStyle = 'rgba(255,244,220,' + (.9 * held).toFixed(2) + ')'; c.beginPath(); c.arc(q[0], q[1], 2.1, 0, 7); c.fill(); } } }

    // every category a head of light with a tail of grains, each on its own path round the globe; their names show only on the whole view
    const dim = 1 - f, named = [];
    for (const it of s.items) { if (!it.el) continue; const g = it.o, a = it.a0 + s.T * g.sp, colour = it.st === 'bad' ? RED : COL[it.g], dir = Math.sign(g.sp), group = it.st === 'bad' ? 3 : it.g, lg = s.hl == null || s.hl === group ? 1 : .1; it.lg += (lg - it.lg) * Math.min(1, dt * 7);
      const blink = (it.st === 'bad' ? .55 + .45 * Math.sin(now / 260) : it.st === 'off' ? .45 : 1) * it.lg, lit = focus && it.id === openId ? 1 : 1 - .45 * f;
      if (it.id === 'home') { const front = s.homeS.front ? 1 : 0; it.vis += (front - it.vis) * Math.min(1, dt * 6); it.x = toX(s.homeS.x) + 10; it.y = toY(s.homeS.y); it.scale = label; it.alpha = dim * it.vis * it.lg; it.depth = 2; named.push(it); continue; }
      dust(c, turnAt => { const o = orbit(it, turnAt), q = proj(o[0], o[1], o[2], cx, cy); return [q[0], q[1], q[2], (o[2] + 600) / 1200]; }, a, dir, it.st === 'off' ? 50 : 120, colour, .95 * blink * lit, it.a0 * 10, now);
      const o = orbit(it, a), q = proj(o[0], o[1], o[2], cx, cy), depth = (o[2] + 600) / 1200;
      c.fillStyle = 'rgba(' + colour + ',' + (.3 * blink * lit).toFixed(2) + ')'; c.beginPath(); c.arc(q[0], q[1], 9 * q[2], 0, 7); c.fill(); c.fillStyle = 'rgba(255,244,222,' + (blink * lit).toFixed(2) + ')'; c.beginPath(); c.arc(q[0], q[1], 3.4 * q[2], 0, 7); c.fill();
      if (s.hov === it.id && s.homeS.front && f < .05) { const way = c.createLinearGradient(s.homeS.x, s.homeS.y, q[0], q[1]); way.addColorStop(0, 'rgba(255,255,255,.8)'); way.addColorStop(1, 'rgba(' + colour + ',.7)'); c.strokeStyle = way; c.lineWidth = 1.5; c.beginPath(); c.moveTo(s.homeS.x, s.homeS.y); c.quadraticCurveTo((s.homeS.x + q[0]) / 2, Math.min(s.homeS.y, q[1]) - 70, q[0], q[1]); c.stroke(); }
      const behind = Math.hypot(q[0] - cx, q[1] - cy) < rr * 1.1 && o[2] < 0 ? 0 : 1; it.vis += (behind - it.vis) * Math.min(1, dt * 6);
      it.x = toX(q[0]); it.y = toY(q[1]); it.scale = (.72 + .4 * depth) * label; it.alpha = (.3 + .7 * depth) * dim * it.vis * it.lg; it.depth = depth; named.push(it); }
    pass(named, dt, 30 * label, s.hover ? 1 : 0); for (const it of named) { const alpha = it.alpha * it.fade; it.el.style.transform = `translate(${it.x.toFixed(1)}px,${(it.y - 22).toFixed(1)}px) scale(${it.scale.toFixed(3)})`; it.el.style.opacity = alpha.toFixed(3); it.el.style.zIndex = String(Math.round(it.depth * 100)); it.el.style.pointerEvents = alpha < .2 || focus ? 'none' : ''; }

    // One setting open: it stands on the left as a moon, sharp in front of the softened globe, joined to this PC's place by a way of light.
    // What goes round it has no names and nothing to press; the setting itself is read on the right.
    const m = moonCtx; m.setTransform(dpr, 0, 0, dpr, 0, 0); m.clearRect(0, 0, w, h); if (f < .01) return;
    m.setTransform(dpr * k, 0, 0, dpr * k, dpr * sx0, dpr * sy0); m.globalCompositeOperation = 'lighter';
    const item = s.items.find(it => it.id === openId), bad = item?.st === 'bad', colour = bad ? RED : COL[item?.g ?? 0], MX = 300, MY = 560 + 26 * (1 - f), mr = 82 * (.7 + .3 * f), hx = s.homeS.x, hy = s.homeS.y, bx = (hx + MX) / 2, by = Math.min(hy, MY) - 210, at = t => { const v = 1 - t; return [v * v * hx + 2 * v * t * bx + t * t * MX, v * v * hy + 2 * v * t * by + t * t * MY]; };
    if (s.homeS.front) { for (let i = 0; i < 120; i++) { const t0 = i / 120, a = at(t0), b = at((i + 1) / 120), dead = bad && t0 > .5; if (dead && i % 4 > 1) continue; m.strokeStyle = dead ? 'rgba(' + RED + ',' + (.3 * f).toFixed(2) + ')' : 'rgba(255,240,215,' + ((.2 + .5 * t0) * f).toFixed(2) + ')'; m.lineWidth = dead ? 1 : 1.6; m.beginPath(); m.moveTo(a[0], a[1]); m.lineTo(b[0], b[1]); m.stroke(); }
      const limit = bad ? .5 : 1; for (let n = 0; n < 3; n++) { const t = ((now / 2600) + n / 3) % 1; if (t > limit) continue; const p = at(t); m.fillStyle = 'rgba(255,244,222,' + (f * Math.sin(t / limit * Math.PI)).toFixed(2) + ')'; m.beginPath(); m.arc(p[0], p[1], 3, 0, 7); m.fill(); }
      if (bad) { const p = at(.5); m.fillStyle = 'rgba(' + RED + ',' + ((.6 + .4 * Math.sin(now / 240)) * f).toFixed(2) + ')'; m.beginPath(); m.arc(p[0], p[1], 5, 0, 7); m.fill(); m.strokeStyle = 'rgba(' + RED + ',' + (.5 * f).toFixed(2) + ')'; m.lineWidth = 1; m.beginPath(); m.arc(p[0], p[1], 10 + 5 * Math.sin(now / 240), 0, 7); m.stroke(); } }
    const halo = m.createRadialGradient(MX, MY, 0, MX, MY, 300); halo.addColorStop(0, 'rgba(' + colour + ',' + (.22 * f).toFixed(2) + ')'); halo.addColorStop(1, 'rgba(' + colour + ',0)'); m.fillStyle = halo; m.fillRect(MX - 300, MY - 300, 600, 600);
    const spin = now / 4200 * calm; for (const p of MOON) { const x = p[0] * Math.cos(spin) + p[2] * Math.sin(spin), z = -p[0] * Math.sin(spin) + p[2] * Math.cos(spin), q = proj(x * mr, p[1] * mr, z * mr, MX, MY); m.fillStyle = 'rgba(' + colour + ',' + ((z > 0 ? .85 : .16) * f).toFixed(2) + ')'; m.fillRect(q[0] - 1.1, q[1] - 1.1, 2.2, 2.2); }
    for (const moon of moons) { const a = moon.a0 + s.T * moon.sp, spotAt = turnAt => { const x = moon.r * Math.cos(turnAt), z = moon.r * Math.sin(turnAt), y1 = -z * Math.sin(moon.tx), z1 = z * Math.cos(moon.tx), q = proj(x * Math.cos(moon.tz) - y1 * Math.sin(moon.tz), x * Math.sin(moon.tz) + y1 * Math.cos(moon.tz), z1, MX, MY); return [q[0], q[1], q[2], (z1 + moon.r) / (2 * moon.r)]; };
      dust(m, spotAt, a, Math.sign(moon.sp), 100, colour, .9 * f, moon.seed, now, .9); const q = spotAt(a), near = .45 + .55 * q[3];
      m.fillStyle = 'rgba(' + colour + ',' + (.3 * f * near).toFixed(2) + ')'; m.beginPath(); m.arc(q[0], q[1], moon.size * 2.6 * q[2], 0, 7); m.fill(); m.fillStyle = 'rgba(255,244,222,' + (f * near).toFixed(2) + ')'; m.beginPath(); m.arc(q[0], q[1], moon.size * q[2], 0, 7); m.fill(); }
  }

  function setWord(event) { if (event.target.closest?.('[data-l-copy]')) { root.querySelector('.sg-old [data-ai-action="copy"]')?.click(); setTimeout(localSync, 60); return; } const word = event.target.closest?.('[data-sgp-set]'); if (!word || word.disabled) return; const control = root.querySelector(word.dataset.sgpSet); if (!control) return;
    if (control.type === 'checkbox') { const on = word.dataset.value === 'true'; if (control.checked === on) return; control.checked = on; } else { if (control.value === word.dataset.value) return; control.value = word.dataset.value; }
    control.dispatchEvent(new Event('change', { bubbles: true }));
    for (const other of root.querySelectorAll('[data-sgp-set]')) if (other.dataset.sgpSet === word.dataset.sgpSet && other.isConnected) other.setAttribute('aria-pressed', String(other.dataset.value === word.dataset.value)); }
  function over(event) { const name = event.target.closest?.('.sg-name'), group = event.target.closest?.('[data-sg-group]'); s.hover = Boolean(name); s.hov = name?.dataset.sg || ''; s.hl = group ? Number(group.dataset.sgGroup) : null; }
  function out(event) { if (!root?.contains(event.relatedTarget)) { s.hover = false; s.hov = ''; s.hl = null; } }
  function move(event) { const edge = root.getBoundingClientRect(); s.mx = (event.clientX - edge.left) / edge.width - .5; s.my = (event.clientY - edge.top) / edge.height - .5; }

  // What is open beside the globe: the whole setting, all of it at once, on the right. Going from one setting to another keeps the globe where it is.
  const keyOf = (leaf, params) => leaf + '|' + (params?.get?.('open') || '') + '|' + (params?.get?.('show') || '');
  function show(leaf, params) { if (!root) return; clearInterval(sync); try { closePage?.(); } catch { /* the page had already gone */ } closePage = null; shown = keyOf(leaf, params);
    const box = root.querySelector('.sg'), host = root.querySelector('.sg-page-in'), own = leaf === 'general', ai = leaf === 'ai-connections'; mode = own && !params?.get?.('open') ? 'map' : 'page'; host.innerHTML = '';
    box.classList.toggle('is-page', mode === 'page'); box.classList.toggle('is-tell', mode === 'page'); box.classList.toggle('is-ai', mode === 'page' && ai);
    openId = mode !== 'page' ? '' : own ? (['screen', 'storage'].includes(params.get('open')) ? params.get('open') : 'home') : ai ? params?.get?.('show') || 'openai' : leaf; if (mode !== 'page') { void load(); return; }
    // five or six lights go round the moon, nameless; how many and on which paths is worked out from the setting's own name, so it is the same every time
    const sr = steady('moon:' + openId), count = 5 + (sr() < .5 ? 0 : 1); moons = Array.from({ length: count }, (_, i) => ({ r: 132 + i * 21 + sr() * 14, tx: .35 + sr() * .5, tz: (i % 2 ? 1 : -1) * (.2 + sr() * .6), sp: (i % 2 ? -1 : 1) * (.2 + sr() * .16), a0: sr() * Math.PI * 2, size: 2.2 + sr() * 1.6, seed: i * 5.3 + sr() * 9 }));
    host.scrollTop = 0; host.classList.add('is-arriving'); clearTimeout(arrive); arrive = setTimeout(() => host.classList.remove('is-arriving'), 1400);
    const near = ai && LOCAL.includes(openId); if (ai) { host.innerHTML = '<div class="sgp sgp-head"></div>' + (near ? '<div class="sgp sgp-local"></div>' : '') + '<div class="sg-old' + (near ? ' is-driven' : '') + '"></div>'; head(); }
    try { closePage = own ? panels.open(openId, host) : pages.open(leaf, ai ? host.querySelector('.sg-old') : host, params); } catch (error) { toast(error.message || String(error), { kind: 'error' }); }
    if (near) { localPanel(); sync = setInterval(localSync, 400); }
    const mine = epoch, want = openId; if (ai) { let tries = 0; const pick = () => { if (mine !== epoch || !root || openId !== want) return; const button = root.querySelector(`[data-ai-target="${globalThis.CSS?.escape ? CSS.escape(want) : want}"]`); if (button) { if (button.getAttribute('aria-pressed') !== 'true' && button.getAttribute('aria-selected') !== 'true') button.click(); } else if (tries++ < 30) setTimeout(pick, 100); }; pick(); } }
  // An AI connection keeps the controls it had; its name and how it is are said in the globe's own words.
  function head() { const spot = root?.querySelector('.sgp-head'), it = s.items.find(row => row.id === openId); if (!spot || !it) return; const tone = it.st === 'bad' ? 'sgp-bad' : it.st === 'ok' ? 'sgp-good' : '', mark = it.n + it.s + it.st; if (spot.dataset.mark === mark) return; spot.dataset.mark = mark;
    spot.innerHTML = `<p class="sgp-group sgp-g1">${esc(tr('AIs that call AWIW', 'AWIW를 부르는 AI'))}</p><h2 class="sgp-title">${esc(it.n)}</h2><p class="sgp-say">${esc(it.near ? tr('An app on this PC. It reaches AWIW without going out to the network.', '이 PC 안의 앱입니다. 인터넷으로 나가지 않고 AWIW에 닿습니다.') : tr('It reaches AWIW from across the network, through a way opened on this PC.', '인터넷 건너에서 이 PC가 열어 둔 길로 AWIW에 닿습니다.'))} <b class="${tone}">${esc(it.s)}</b></p>`; }
  // An app on this PC is joined by hand: choose what it may do, copy what AWIW wrote, put it in the app, start the app again.
  // That is an order, so it is written as four numbered parts. The old page stays underneath, unseen, and still does the work:
  // the choice sets its switch, the text is its text, Copy presses its button.
  function localPanel() { const spot = root?.querySelector('.sgp-local'), name = s.items.find(row => row.id === openId)?.n || ''; if (!spot) return;
    const part = (n, label, body) => `<div class="sgp-row" data-sg-step="${n}"><span class="sgp-k">${esc(label)}</span><div class="sgp-v">${body}</div></div>`;
    spot.innerHTML = part(1, tr('What this app may do', '이 앱에 허용할 일'), `<div class="sgp-words"><button type="button" data-sgp-set="#ai-local-full-app" data-value="false">${esc(tr('Look only', '조회만'))}</button><button type="button" data-sgp-set="#ai-local-full-app" data-value="true">${esc(tr('All of AWIW', 'AWIW 전체'))}</button><span class="sgp-count" data-l="count"></span></div><small data-l="profile"></small>`)
      + part(2, tr('Copy what AWIW wrote for it', 'AWIW가 써 둔 설정 복사'), `<pre class="sgp-code" data-l="code" tabindex="0"></pre><div class="sgp-line"><button type="button" class="sgp-act is-main" data-l-copy>${esc(tr('Copy', '복사'))}</button><span class="sgp-copied" data-l="copied" role="status"></span></div><small data-l="made"></small>`)
      + part(3, tr(`Put it in ${name}`, `${name}에 넣기`), `<p class="sgp-big" data-l="register"></p><p class="sgp-where" data-l="where"></p><small>${esc(tr('Copying does not put it there for you. Leave the app\u2019s other settings as they are; add or renew only awiw-local.', '복사만으로는 등록되지 않습니다. 앱의 다른 설정은 그대로 두고 awiw-local 항목만 추가하거나 새로 바꾸세요.'))}</small>`)
      + part(4, tr('Start it again and look', '다시 실행해서 확인'), `<p class="sgp-big" data-l="confirm"></p><small><a class="sgp-link" data-l-guide href="#" target="_blank" rel="noopener noreferrer">${esc(tr('Official setup guide', '공식 설정 안내'))} ↗</a> · ${esc(tr('Keep AWIW running while the app uses it.', '앱이 쓰는 동안 AWIW는 켜 두세요.'))}</small>`);
    localSync(); }
  function localSync() { const spot = root?.querySelector('.sgp-local'), old = root?.querySelector('.sg-old'); if (!spot || !old) return;
    const text = pick => old.querySelector(pick)?.textContent.trim() || '', put = (key, value) => { const el = spot.querySelector(`[data-l="${key}"]`); if (el && el.textContent !== value) el.textContent = value; };
    const box = old.querySelector('#ai-local-full-app'), on = Boolean(box?.checked);
    for (const word of spot.querySelectorAll('[data-sgp-set]')) { word.disabled = !box || box.disabled; word.setAttribute('aria-pressed', String((word.dataset.value === 'true') === on)); }
    put('count', text('[data-ai-local-status]')); put('profile', text('#ai-local-profile')); put('code', old.querySelector('#ai-local-config')?.value || ''); put('made', text('#ai-local-generated'));
    put('register', text('[data-ai-local-register]')); put('where', text('[data-ai-local-location]')); put('confirm', text('[data-ai-local-confirm]')); put('copied', text('[data-ai-copy-status]'));
    const copy = old.querySelector('[data-ai-action="copy"]'), mine = spot.querySelector('[data-l-copy]'); if (mine) mine.disabled = !copy || copy.disabled;
    const link = old.querySelector('[data-ai-local-guide]'), to = spot.querySelector('[data-l-guide]'); if (link && to && to.getAttribute('href') !== link.href) to.setAttribute('href', link.href); }
  function moved() { const mine = epoch; setTimeout(() => { if (mine !== epoch || !root) return; const match = /^#settings\/([a-z-]+)(?:\?(.*))?$/.exec(globalThis.location.hash); if (!match) return; const params = new URLSearchParams(match[2] || ''); if (keyOf(match[1], params) !== shown) show(match[1], params); }, 80); }

  return {
    render: () => '',
    mount(target, leaf, params) { root = target; epoch++; s.hover = false; s.hov = ''; s.hl = null; s.last = 0;
      root.innerHTML = `<div class="sg"><canvas class="sg-globe"></canvas><canvas class="sg-moon"></canvas><h1>${esc(tr('SETTINGS', 'SETTINGS · 설정'))}</h1><div class="sg-names"></div><div class="sg-foot"><div class="sg-legend"></div><p>${esc(tr('A name under the pointer stops; press it to open.', '이름에 마우스를 올리면 멈추고, 누르면 열립니다'))}</p></div><a class="sg-back" href="#settings/general">${esc(tr('← The whole globe', '← 전체 보기'))}</a><div class="sg-page"><div class="sg-page-in"></div></div></div>`;
      canvas = root.querySelector('.sg-globe'); ctx = canvas.getContext('2d'); moonCanvas = root.querySelector('.sg-moon'); moonCtx = moonCanvas.getContext('2d'); size = { w: 0, h: 0, dpr: 1 }; paint(); show(leaf, params);
      root.addEventListener('mouseover', over); root.addEventListener('mouseout', out); root.addEventListener('pointermove', move); root.addEventListener('click', setWord); globalThis.addEventListener('hashchange', moved);
      void load(); timer = setInterval(() => { if (root && root.ownerDocument.visibilityState !== 'hidden') void load(); }, 15000); cancelAnimationFrame(raf); raf = requestAnimationFrame(frame); },
    unmount() { epoch++; cancelAnimationFrame(raf); clearInterval(timer); clearInterval(sync); clearTimeout(arrive); try { closePage?.(); } catch { /* the page had already gone */ } closePage = null;
      if (root) { root.removeEventListener('mouseover', over); root.removeEventListener('mouseout', out); root.removeEventListener('pointermove', move); root.removeEventListener('click', setWord); } globalThis.removeEventListener('hashchange', moved);
      root?.ownerDocument.documentElement.style.removeProperty('--sg-cxf'); for (const it of s.items) it.el = null; moons = []; root = canvas = ctx = moonCanvas = moonCtx = null; },
  };
}
