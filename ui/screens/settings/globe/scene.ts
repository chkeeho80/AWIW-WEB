// The globe of light, drawn on two canvases that the settings screen makes once and keeps:
// - the globe sheet: land and sea points, this PC's place, light travelling to far cities, every item a head of light
//   with a tail of grains on its own path; the item names (links the screen draws) are moved here every frame;
// - the moon sheet: with an item open, its moon on the left, its nameless satellites and the way of light from this PC.
// Moving to another item changes only what `focus` says; nothing here is made again. The board is 1688 × 1080 and
// scales to the canvas the way the old globe did (src/settings-globe.js until 2026-12-19).
import { motionReduced } from '../../../parts/base.ts';
import { globe, orbitOf, satellitesOf, type Orbit, type Satellite, type Vec } from './points.ts';

type SceneItem = { id: string; group: 0 | 1 | 2; near: boolean; tone: 'ok' | 'off' | 'bad' | 'unread'; label: HTMLElement };
type Shown = SceneItem & { o: Orbit; lg: number; vis: number; fade: number; want: number; w: number; x: number; y: number; scale: number; alpha: number; depth: number };
/** "r,g,b" of the design values the canvas draws with (read from the screen's styles once). */
type Colours = { group: [string, string, string]; cut: string; warm: string; land: string; sea: string; amber: string };

const D = Math.PI / 180, F = 1500, BOARD_W = 1688, BOARD_H = 1080, CX = 844, CY = 520, RR = 195;
const proj = (x: number, y: number, z: number, cx: number, cy: number) => { const k = F / (F - z); return [cx + x * k, cy - y * k, k] as const; };
const rgba = (colour: string, alpha: number) => `rgba(${colour},${alpha.toFixed(3)})`;
// A grain of a tail keeps its place on the path once the head has passed, and twinkles there.
const grain = (seed: number, n: number) => { const v = Math.sin(seed * 12.9898 + n * 78.233) * 43758.5453; return v - Math.floor(v); };

/** "#RRGGBB" or "rgb(r g b)" → "r,g,b". */
function channels(value: string) {
  const hex = /^#([0-9a-f]{6})$/i.exec(value.trim());
  if (hex) return [0, 2, 4].map(at => parseInt(hex[1].slice(at, at + 2), 16)).join(',');
  return (value.match(/[\d.]+/g) ?? ['0', '0', '0']).slice(0, 3).join(',');
}
/** Two colours mixed: the warmer white lights of the old globe are the white light leaning towards the land colour. */
const mix = (a: string, b: string, part: number) => { const x = a.split(',').map(Number), y = b.split(',').map(Number); return x.map((v, i) => Math.round(v + (y[i] - v) * part)).join(','); };

type Arc = { to: { d: Vec; ang: number }; t0: number; dur: number; lift: number; so: number };

export class GlobeScene {
  #host: HTMLElement;
  #globe: HTMLCanvasElement;
  #moon: HTMLCanvasElement;
  #colours: Colours | null = null;
  #items: Shown[] = [];
  #open: string | null = null;
  #satellites: Satellite[] = [];
  #hover: string | null = null;
  #highlight: number | null = null;
  #mx = 0; #my = 0;
  #s = { T: 0, speed: 1, f: 0, last: 0, arcT: 0, arcNext: .4 };
  #arcs: Arc[] = [];
  #home: { x: number; y: number; front: boolean } = { x: CX, y: CY, front: false };
  #size = { w: 0, h: 0, dpr: 1 };
  #raf = 0;
  #watch: ResizeObserver | null = null;

  constructor(host: HTMLElement, globeSheet: HTMLCanvasElement, moonSheet: HTMLCanvasElement) {
    this.#host = host; this.#globe = globeSheet; this.#moon = moonSheet;
  }

  /** The items as the screen drew their names; an item keeps how lit it was when the list is given again. */
  setItems(items: readonly SceneItem[]) {
    const before = new Map(this.#items.map(item => [item.id, item]));
    this.#items = items.map(item => {
      const was = before.get(item.id);
      return { ...item, o: orbitOf(item.id, item.near, item.tone === 'bad'), lg: was?.lg ?? 1, vis: was?.vis ?? 1, fade: was?.fade ?? 1, want: 1,
        w: item.label.offsetWidth, x: 0, y: 0, scale: 1, alpha: 0, depth: 0 };
    });
  }

  /** An item opened (its moon comes forward, the globe softens behind) or none (the whole globe). */
  focus(id: string | null) {
    if (id === this.#open) return;
    this.#open = id;
    if (id) this.#satellites = satellitesOf(id);
  }
  /** A name under the pointer stops the turning and shows the way to it. */
  hover(id: string | null) { this.#hover = id; }
  /** A legend entry under the pointer lights its group only (3: the cut-off ones). */
  highlight(group: number | null) { this.#highlight = group; }
  /** The pointer from the middle of the screen, -0.5…0.5 each way: the globe leans a little towards it. */
  pointer(x: number, y: number) { this.#mx = x; this.#my = y; }

  start() {
    if (this.#raf) return;
    const read = getComputedStyle(this.#host), value = (name: string) => channels(read.getPropertyValue(name));
    this.#colours = { group: [value('--color-progress'), value('--color-info'), value('--color-accent')], cut: value('--color-danger'),
      warm: value('--color-glow-warm'), land: value('--color-glow-land'), sea: value('--color-glow-sea'), amber: value('--color-progress') };
    this.#watch = new ResizeObserver(() => this.#resize());
    this.#watch.observe(this.#host);
    this.#resize();
    this.#s.last = 0;
    this.#raf = requestAnimationFrame(now => this.#frame(now));
  }
  stop() {
    cancelAnimationFrame(this.#raf); this.#raf = 0;
    this.#watch?.disconnect(); this.#watch = null;
  }
  /** Whether frames are being drawn (the screen test reads it after the screen is left). */
  get running() { return this.#raf !== 0; }

  #resize() {
    const w = this.#host.clientWidth, h = this.#host.clientHeight, dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    if (w === this.#size.w && h === this.#size.h && dpr === this.#size.dpr) return;
    this.#size = { w, h, dpr };
    for (const sheet of [this.#globe, this.#moon]) { sheet.width = Math.round(w * dpr); sheet.height = Math.round(h * dpr); }
  }

  #orbit(item: Shown, a: number): Vec {
    const g = item.o, x = g.r * Math.cos(a), z = g.r * Math.sin(a), y1 = -z * Math.sin(g.tx), z1 = z * Math.cos(g.tx);
    const x2 = x * Math.cos(g.tz) - y1 * Math.sin(g.tz), y2 = x * Math.sin(g.tz) + y1 * Math.cos(g.tz);
    const px = this.#my * .12, y3 = y2 * Math.cos(px) - z1 * Math.sin(px), z3 = y2 * Math.sin(px) + z1 * Math.cos(px), py = this.#mx * .14;
    return [x2 * Math.cos(py) + z3 * Math.sin(py), y3, -x2 * Math.sin(py) + z3 * Math.cos(py)];
  }

  // The tail of a moving light: grains of its own colour left along its path, thinning out and twinkling behind the head.
  #dust(c: CanvasRenderingContext2D, at: (turn: number) => readonly number[], a: number, dir: number, length: number, colour: string, strength: number, seed: number, now: number, scale = 1) {
    const gap = .011, first = Math.floor(a / gap), warm = this.#colours!.warm;
    for (let n = 0; n < length; n++) {
      const slot = first - dir * n, t = n / length, left = (1 - t) ** 1.6 * strength;
      if (left < .012) break;
      const spread = (2 + 13 * t) * scale, jx = (grain(seed, slot) - .5) * spread, jy = (grain(seed + 7, slot) - .5) * spread, q = at(slot * gap);
      const twinkle = .55 + .45 * Math.sin(now / 260 + grain(seed + 3, slot) * 40), size = (1.9 * (1 - t) + .5) * q[2] * scale * (.6 + .8 * grain(seed + 5, slot));
      c.fillStyle = rgba(grain(seed + 9, slot) > .82 ? warm : colour, Math.min(1, left * twinkle * (.5 + .5 * (q[3] ?? 1))));
      c.fillRect(q[0] + jx - size / 2, q[1] + jy - size / 2, size, size);
    }
  }

  // Two names that cross do not push each other: the farther one goes dim, passes behind and comes back after.
  #pass(listed: Shown[], dt: number, tall: number, still: number) {
    listed.sort((a, b) => b.depth - a.depth);
    for (const one of listed) one.want = 1;
    if (still < .9) for (let i = 0; i < listed.length; i++) for (let j = i + 1; j < listed.length; j++) {
      const a = listed[i], b = listed[j];
      if (a.alpha < .08 || b.alpha < .08) continue;
      const cross = Math.min(a.x + a.w * a.scale, b.x + b.w * b.scale) - Math.max(a.x, b.x), dy = Math.abs(b.y - a.y);
      if (cross > 0 && dy < tall) b.want = Math.min(b.want, .08 + .92 * Math.max(dy / tall, 1 - Math.min(1, cross / 60)));
    }
    for (const one of listed) one.fade += (one.want - one.fade) * Math.min(1, dt * 6);
  }

  #frame(now: number) {
    this.#raf = requestAnimationFrame(next => this.#frame(next));
    const { w, h, dpr } = this.#size, colours = this.#colours!;
    const c = this.#globe.getContext('2d'), m = this.#moon.getContext('2d');
    if (!w || !h || !c || !m) return;
    const s = this.#s, { points, homeAt, reach, moon } = globe();
    const dt = Math.min(.05, (now - (s.last || now)) / 1000); s.last = now;
    const calm = motionReduced() ? .2 : 1, focus = this.#open !== null, hovering = this.#hover !== null;
    const k = Math.min(w / BOARD_W, h / BOARD_H), sx0 = w / 2 - CX * k, sy0 = h / 2 - 540 * k, label = Math.max(.72, Math.min(2.2, k));
    s.f += ((focus ? 1 : 0) - s.f) * Math.min(1, dt * 4); s.speed += ((!focus && hovering ? 0 : calm) - s.speed) * Math.min(1, dt * 5); s.T += dt * s.speed;
    const f = s.f, warm = colours.warm, ring = mix(warm, colours.land, .3), line = mix(warm, colours.land, .6);

    // The globe keeps its place and keeps turning. With a setting open it is the scene behind: the screen's styles soften this sheet.
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.globalCompositeOperation = 'source-over'; c.clearRect(0, 0, w, h);
    c.setTransform(dpr * k, 0, 0, dpr * k, dpr * sx0, dpr * sy0);
    const glow = c.createRadialGradient(CX, CY, 0, CX, CY, 520);
    glow.addColorStop(0, rgba(colours.amber, .18)); glow.addColorStop(.5, rgba(colours.amber, .05)); glow.addColorStop(1, rgba(colours.amber, 0));
    c.fillStyle = glow; c.fillRect(CX - 560, CY - 560, 1120, 1120);
    c.globalCompositeOperation = 'lighter';
    const lon = Math.atan2(homeAt[0], homeAt[2]) / D;
    const yw = -lon * D + .5 * Math.sin(now / 5200) * calm + this.#mx * .3, pit = .45 + this.#my * .15, cyw = Math.cos(yw), syw = Math.sin(yw), cp = Math.cos(pit), sp = Math.sin(pit);
    const date = new Date(), sun = -(date.getUTCHours() + date.getUTCMinutes() / 60 - 12) * 15 * D, sunX = Math.sin(sun), sunZ = Math.cos(sun);
    const turn = (p: Vec): Vec => { const x = p[0] * cyw + p[2] * syw, z = -p[0] * syw + p[2] * cyw; return [x, p[1] * cp - z * sp, p[1] * sp + z * cp]; };
    const rim = c.createRadialGradient(CX, CY, RR * .72, CX, CY, RR * 1.18);
    rim.addColorStop(0, rgba(colours.amber, 0)); rim.addColorStop(.8, rgba(colours.amber, .10)); rim.addColorStop(1, rgba(colours.amber, 0));
    c.fillStyle = rim; c.beginPath(); c.arc(CX, CY, RR * 1.2, 0, 7); c.fill();
    for (const p of points) {
      const t = turn([p.x, p.y, p.z]), q = proj(t[0] * RR, t[1] * RR, t[2] * RR, CX, CY), front = t[2] > 0, day = Math.max(0, Math.min(1, .5 + (p.x * sunX + p.z * sunZ) * 2.2));
      if (p.hot) { c.fillStyle = rgba(warm, front ? .75 + .25 * Math.sin(now / 420) : .15); c.fillRect(q[0] - 1.5, q[1] - 1.5, 3, 3); continue; }
      const a = p.land ? (front ? .22 + .6 * day : .07) : (front ? .07 : .02), size = p.land ? 1.5 : 1.2;
      c.fillStyle = rgba(p.land ? colours.land : colours.sea, a); c.fillRect(q[0] - size / 2, q[1] - size / 2, size, size);
    }
    {
      const t = turn(homeAt), q = proj(t[0] * RR, t[1] * RR, t[2] * RR, CX, CY);
      this.#home = { x: q[0], y: q[1], front: t[2] > .05 };
      if (this.#home.front) {
        for (let n = 0; n < 2; n++) { const ph = ((now / 1900) + n * .5) % 1; c.strokeStyle = rgba(ring, (1 - ph) * .7); c.lineWidth = 1.4; c.beginPath(); c.arc(q[0], q[1], 6 + ph * 34, 0, 7); c.stroke(); }
        c.fillStyle = rgba(warm, .95); c.beginPath(); c.arc(q[0], q[1], 4, 0, 7); c.fill();
        c.fillStyle = rgba(colours.amber, .35); c.beginPath(); c.arc(q[0], q[1], 12, 0, 7); c.fill();
      }
    }
    this.#arcsFrame(c, dt, calm, reach, homeAt, turn, warm, ring, line);

    // Every item a head of light with a tail of grains on its own path; their names show only on the whole view.
    const dim = 1 - f, named: Shown[] = [], home = this.#home;
    for (const it of this.#items) {
      const g = it.o, a = g.a0 + s.T * g.sp, cut = it.tone === 'bad', colour = cut ? colours.cut : colours.group[it.group], dir = Math.sign(g.sp);
      const group = cut ? 3 : it.group, lg = this.#highlight === null || this.#highlight === group ? 1 : .1;
      it.lg += (lg - it.lg) * Math.min(1, dt * 7);
      const blink = (cut ? .55 + .45 * Math.sin(now / 260) : it.tone === 'ok' ? 1 : .45) * it.lg, lit = focus && it.id === this.#open ? 1 : 1 - .45 * f;
      if (it.id === 'home') {
        it.vis += ((home.front ? 1 : 0) - it.vis) * Math.min(1, dt * 6);
        it.x = sx0 + home.x * k + 10; it.y = sy0 + home.y * k; it.scale = label; it.alpha = dim * it.vis * it.lg; it.depth = 2; named.push(it); continue;
      }
      const at = (turnAt: number) => { const o = this.#orbit(it, turnAt), q = proj(o[0], o[1], o[2], CX, CY); return [q[0], q[1], q[2], (o[2] + 600) / 1200]; };
      this.#dust(c, at, a, dir, it.tone === 'ok' || cut ? 120 : 50, colour, .95 * blink * lit, g.a0 * 10, now);
      const o = this.#orbit(it, a), q = proj(o[0], o[1], o[2], CX, CY), depth = (o[2] + 600) / 1200;
      c.fillStyle = rgba(colour, .3 * blink * lit); c.beginPath(); c.arc(q[0], q[1], 9 * q[2], 0, 7); c.fill();
      c.fillStyle = rgba(warm, blink * lit); c.beginPath(); c.arc(q[0], q[1], 3.4 * q[2], 0, 7); c.fill();
      if (this.#hover === it.id && home.front && f < .05) {
        const way = c.createLinearGradient(home.x, home.y, q[0], q[1]); way.addColorStop(0, rgba(warm, .8)); way.addColorStop(1, rgba(colour, .7));
        c.strokeStyle = way; c.lineWidth = 1.5; c.beginPath(); c.moveTo(home.x, home.y); c.quadraticCurveTo((home.x + q[0]) / 2, Math.min(home.y, q[1]) - 70, q[0], q[1]); c.stroke();
      }
      const behind = Math.hypot(q[0] - CX, q[1] - CY) < RR * 1.1 && o[2] < 0 ? 0 : 1;
      it.vis += (behind - it.vis) * Math.min(1, dt * 6);
      it.x = sx0 + q[0] * k; it.y = sy0 + q[1] * k; it.scale = (.72 + .4 * depth) * label; it.alpha = (.3 + .7 * depth) * dim * it.vis * it.lg; it.depth = depth; named.push(it);
    }
    this.#pass(named, dt, 30 * label, hovering ? 1 : 0);
    // A name flying over the legend at the bottom lets the legend be read.
    const floor = h * .95 - 84;
    for (const it of named) {
      const alpha = it.alpha * it.fade * Math.max(0, Math.min(1, (floor - it.y) / 24)), style = it.label.style;
      style.transform = `translate(${it.x.toFixed(1)}px,${(it.y - 22).toFixed(1)}px) scale(${it.scale.toFixed(3)})`;
      style.opacity = alpha.toFixed(3); style.zIndex = String(Math.round(it.depth * 100)); style.pointerEvents = alpha < .2 || focus ? 'none' : '';
    }

    // One item open: it stands on the left as a moon, sharp in front of the softened globe, joined to this PC's place by a way of light.
    m.setTransform(dpr, 0, 0, dpr, 0, 0); m.clearRect(0, 0, w, h);
    if (f < .01) return;
    m.setTransform(dpr * k, 0, 0, dpr * k, dpr * sx0, dpr * sy0); m.globalCompositeOperation = 'lighter';
    const item = this.#items.find(row => row.id === this.#open), cut = item?.tone === 'bad', colour = cut ? colours.cut : colours.group[item?.group ?? 0];
    const MX = 300, MY = 560 + 26 * (1 - f), mr = 82 * (.7 + .3 * f), hx = home.x, hy = home.y, bx = (hx + MX) / 2, by = Math.min(hy, MY) - 210;
    const along = (t: number) => { const v = 1 - t; return [v * v * hx + 2 * v * t * bx + t * t * MX, v * v * hy + 2 * v * t * by + t * t * MY]; };
    if (home.front) {
      for (let i = 0; i < 120; i++) {
        const t0 = i / 120, a = along(t0), b = along((i + 1) / 120), dead = cut && t0 > .5;
        if (dead && i % 4 > 1) continue;
        m.strokeStyle = dead ? rgba(colours.cut, .3 * f) : rgba(ring, (.2 + .5 * t0) * f); m.lineWidth = dead ? 1 : 1.6;
        m.beginPath(); m.moveTo(a[0], a[1]); m.lineTo(b[0], b[1]); m.stroke();
      }
      const limit = cut ? .5 : 1;
      for (let n = 0; n < 3; n++) { const t = ((now / 2600) + n / 3) % 1; if (t > limit) continue; const p = along(t); m.fillStyle = rgba(warm, f * Math.sin(t / limit * Math.PI)); m.beginPath(); m.arc(p[0], p[1], 3, 0, 7); m.fill(); }
      if (cut) {
        const p = along(.5);
        m.fillStyle = rgba(colours.cut, (.6 + .4 * Math.sin(now / 240)) * f); m.beginPath(); m.arc(p[0], p[1], 5, 0, 7); m.fill();
        m.strokeStyle = rgba(colours.cut, .5 * f); m.lineWidth = 1; m.beginPath(); m.arc(p[0], p[1], 10 + 5 * Math.sin(now / 240), 0, 7); m.stroke();
      }
    }
    const halo = m.createRadialGradient(MX, MY, 0, MX, MY, 300); halo.addColorStop(0, rgba(colour, .22 * f)); halo.addColorStop(1, rgba(colour, 0));
    m.fillStyle = halo; m.fillRect(MX - 300, MY - 300, 600, 600);
    const spin = now / 4200 * calm;
    for (const p of moon) {
      const x = p[0] * Math.cos(spin) + p[2] * Math.sin(spin), z = -p[0] * Math.sin(spin) + p[2] * Math.cos(spin), q = proj(x * mr, p[1] * mr, z * mr, MX, MY);
      m.fillStyle = rgba(colour, (z > 0 ? .85 : .16) * f); m.fillRect(q[0] - 1.1, q[1] - 1.1, 2.2, 2.2);
    }
    for (const one of this.#satellites) {
      const a = one.a0 + s.T * one.sp, spotAt = (turnAt: number) => {
        const x = one.r * Math.cos(turnAt), z = one.r * Math.sin(turnAt), y1 = -z * Math.sin(one.tx), z1 = z * Math.cos(one.tx);
        const q = proj(x * Math.cos(one.tz) - y1 * Math.sin(one.tz), x * Math.sin(one.tz) + y1 * Math.cos(one.tz), z1, MX, MY);
        return [q[0], q[1], q[2], (z1 + one.r) / (2 * one.r)];
      };
      this.#dust(m, spotAt, a, Math.sign(one.sp), 100, colour, .9 * f, one.seed, now, .9);
      const q = spotAt(a), near = .45 + .55 * q[3];
      m.fillStyle = rgba(colour, .3 * f * near); m.beginPath(); m.arc(q[0], q[1], one.size * 2.6 * q[2], 0, 7); m.fill();
      m.fillStyle = rgba(warm, f * near); m.beginPath(); m.arc(q[0], q[1], one.size * q[2], 0, 7); m.fill();
    }
  }

  // Light leaves this place for the far cities along high bows: a head runs out drawing its line, the city answers with a ring,
  // the line stays a while as the tie between the two, then lets go from this end. Several are on their way at once.
  #arcsFrame(c: CanvasRenderingContext2D, dt: number, calm: number, reach: readonly { d: Vec; ang: number }[], homeAt: Vec, turn: (p: Vec) => Vec, warm: string, ring: string, line: string) {
    const s = this.#s;
    s.arcT += dt * (calm < 1 ? .4 : 1);
    if (reach.length && this.#arcs.length < (calm < 1 ? 3 : 7) && s.arcT > s.arcNext) {
      let to = reach[Math.floor(Math.random() * reach.length)];
      for (let n = 0; n < 4 && this.#arcs.some(a => a.to === to); n++) to = reach[Math.floor(Math.random() * reach.length)];
      if (!this.#arcs.some(a => a.to === to)) this.#arcs.push({ to, t0: s.arcT, dur: 1.5 + to.ang * .75, lift: .1 + .2 * to.ang / Math.PI, so: Math.sin(to.ang) });
      s.arcNext = s.arcT + .3 + Math.random() * .7;
    }
    this.#arcs = this.#arcs.filter(a => s.arcT - a.t0 < a.dur + 3.1);
    const ease = (v: number) => v * v * (3 - 2 * v);
    for (const a of this.#arcs) {
      const u = s.arcT - a.t0, head = ease(Math.min(1, u / a.dur)), tail = u > a.dur + 1.9 ? ease(Math.min(1, (u - a.dur - 1.9) / 1.2)) : 0, held = u > a.dur ? Math.max(0, 1 - (u - a.dur) / 3.1) : 1;
      const at = (v: number) => {
        const k1 = Math.sin((1 - v) * a.to.ang) / a.so, k2 = Math.sin(v * a.to.ang) / a.so, up = 1 + a.lift * Math.sin(Math.PI * v);
        const t = turn([(homeAt[0] * k1 + a.to.d[0] * k2) * up, (homeAt[1] * k1 + a.to.d[1] * k2) * up, (homeAt[2] * k1 + a.to.d[2] * k2) * up]);
        const q = proj(t[0] * RR, t[1] * RR, t[2] * RR, CX, CY);
        return { x: q[0], y: q[1], see: t[2] > 0 ? 1 : t[0] * t[0] + t[1] * t[1] < 1 ? 0 : .3 };
      };
      const N = 44; let last: ReturnType<typeof at> | null = null; c.lineCap = 'round';
      for (let n = 0; n <= N; n++) {
        const v = tail + (head - tail) * n / N, p = at(v);
        if (last && (p.see || last.see)) {
          const near = 1 - (head - v) / Math.max(.001, head - tail), alpha = Math.min(p.see, last.see || p.see) * (u < a.dur ? .16 + .7 * near * near * near : .16 + .34 * held);
          c.strokeStyle = rgba(line, alpha); c.lineWidth = u < a.dur ? .9 + 1.1 * near * near : 1.1; c.beginPath(); c.moveTo(last.x, last.y); c.lineTo(p.x, p.y); c.stroke();
        }
        last = p;
      }
      if (u < a.dur && last && last.see) {
        const g = c.createRadialGradient(last.x, last.y, 0, last.x, last.y, 9);
        g.addColorStop(0, rgba(warm, .95 * last.see)); g.addColorStop(.3, rgba(line, .5 * last.see)); g.addColorStop(1, rgba(line, 0));
        c.fillStyle = g; c.beginPath(); c.arc(last.x, last.y, 9, 0, 7); c.fill();
      }
      if (u >= a.dur) {
        const t = turn(a.to.d);
        if (t[2] > 0) {
          const q = proj(t[0] * RR, t[1] * RR, t[2] * RR, CX, CY), grow = Math.min(1, (u - a.dur) / 1.3);
          if (grow < 1) { c.strokeStyle = rgba(ring, (1 - grow) * .8); c.lineWidth = 1.2; c.beginPath(); c.arc(q[0], q[1], 2 + grow * 16, 0, 7); c.stroke(); }
          c.fillStyle = rgba(warm, .9 * held); c.beginPath(); c.arc(q[0], q[1], 2.1, 0, 7); c.fill();
        }
      }
    }
  }
}
