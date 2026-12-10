// Character's stage: before a face is chosen, the person-to-be stands in the light as drifting particles of light, shaped by
// the build written in the sentence beside it. While faces are offered, they circle the head; the one chosen flies onto it.
// The figure's place comes from the live position of .cs-stage-spot, so the drawing follows the page's own layout.

// Half outline of a standing figure (x out from the centre, y down from the top), in head units; 7.62 units tall.
const HALF = [[.2,1.08],[.52,1.36],[1.0,1.6],[1.12,2.3],[1.14,3.0],[1.07,3.9],[1.0,4.42],[.87,4.36],[.88,3.9],[.9,3.0],[.8,2.3],[.72,2.62],[.62,3.2],[.74,3.86],[.68,4.62],[.5,5.6],[.46,6.25],[.31,7.25],[.42,7.58],[.1,7.62],[.12,7.25],[.17,6.3],[.15,5.6],[.1,4.7],[0,4.34]];
export const CHARACTER_STAGE_BUILDS = { slim: .84, average: .94, athletic: 1.06, muscular: 1.18, curvy: .98, stocky: 1.14 };
const U0 = 36, MW = 150, MH = Math.ceil(7.7 * U0) + 8, COUNT = 4200, EDGE = 900;

const PALETTE = {
  dark: { dot: '243,189,146', edge: '255,220,189', mote: '255,226,200', key: '255,224,196', floor: '255,207,168', shadow: 'rgba(0,0,0,.5)', mode: 'lighter' },
  light: { dot: '196,112,58', edge: '160,82,36', mote: '196,120,70', key: '255,200,160', floor: '196,120,70', shadow: 'rgba(60,40,20,.16)', mode: 'source-over' },
};

function outline(cx, top, u, w, curvy) {
  const k = i => (i <= 10 ? w : i <= 13 ? w * (curvy ? .9 : 1) : 1);
  const right = HALF.map(([a, b], i) => [cx + a * u * k(i), top + b * u]);
  const left = HALF.map(([a, b], i) => [cx - a * u * k(i), top + b * u]).reverse();
  return right.concat(left.slice(1));
}

/** root holds [data-cs-scene] > canvas, .cs-stage-spot and optional .cs-orbit-face buttons. Returns { update(state), fly(el), stop() }. */
export function mountCharacterScene(root) {
  const layer = root.querySelector('[data-cs-scene]'), canvas = layer?.querySelector('canvas');
  // (No drawing where the page cannot draw: without a 2D canvas or a resize observer the stage stays still and empty.)
  const ctx = canvas && typeof ResizeObserver === 'function' ? canvas.getContext?.('2d') : null, html = document.documentElement;
  if (!ctx) return { update() {}, fly() {}, stop() {} };
  const mask = document.createElement('canvas'); mask.width = MW; mask.height = MH;
  const mctx = mask.getContext('2d', { willReadFrequently: true });
  let rows = null, maskW = 0, curvyMask = false, parts = null, motes = null;
  let state = { mode: 'who', build: 'athletic' }, width = CHARACTER_STAGE_BUILDS.athletic, alpha = 1, alphaTarget = 1, spin = 0;
  let frame = 0, on = false, last = 0, W = 0, H = 0, flying = null;
  const reduced = () => html.dataset.motion === 'reduced' || (html.dataset.motion !== 'full' && matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const palette = () => PALETTE[html.dataset.theme === 'light' || html.classList.contains('light') ? 'light' : 'dark'];

  // Rows of the figure's silhouette at a small fixed size: every particle keeps its place across a row, so a new build flows.
  function buildMask() {
    maskW = width; curvyMask = state.build === 'curvy';
    mctx.clearRect(0, 0, MW, MH); mctx.fillStyle = '#fff';
    const p = outline(MW / 2, 4, U0, width, curvyMask);
    mctx.beginPath(); mctx.moveTo((p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2);
    for (let i = 1; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; mctx.quadraticCurveTo(a[0], a[1], (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); }
    mctx.closePath(); mctx.fill();
    mctx.beginPath(); mctx.ellipse(MW / 2, 4 + U0 * .55, U0 * .42, U0 * .54, 0, 0, 7); mctx.fill();
    const data = mctx.getImageData(0, 0, MW, MH).data; rows = [];
    for (let r = 0; r < MH; r++) {
      const runs = []; let start = -1;
      for (let c = 0; c < MW; c++) { const inside = data[(r * MW + c) * 4 + 3] > 128; if (inside && start < 0) start = c; if (!inside && start >= 0) { runs.push([start, c]); start = -1; } }
      if (start >= 0) runs.push([start, MW]); rows.push(runs);
    }
  }
  function seed() {
    if (!rows) buildMask();
    const sums = []; let total = 0;
    for (const runs of rows) { total += runs.reduce((sum, [a, b]) => sum + b - a, 0); sums.push(total); }
    parts = Array.from({ length: COUNT }, (_, i) => {
      const z = Math.random() * total, edge = i < EDGE;
      return { r: Math.max(0, sums.findIndex(value => value >= z)), k: Math.random(), s: edge ? (Math.random() < .5 ? -1 : 1) * (.92 + Math.random() * .08) : Math.random() * 2 - 1,
        ph: Math.random() * 6.28, size: edge ? 1.3 : .6 + Math.random() * 1.1, a: edge ? .9 : .35 + Math.random() * .5 };
    });
    motes = Array.from({ length: 70 }, () => ({ x: Math.random() * 2 - 1, y: Math.random(), v: .02 + Math.random() * .05, ph: Math.random() * 6.28, size: .6 + Math.random() * 1.4 }));
  }
  function size() {
    const dpr = devicePixelRatio || 1, w = layer.clientWidth, h = layer.clientHeight;
    if (w === W && h === H && canvas.width === Math.round(w * dpr)) return;
    W = w; H = h; canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  // On a large screen the app is drawn enlarged (page zoom): measured rectangles come in enlarged pixels while the
  // canvas draws in its own, so every measured length is brought back by that factor.
  const zoomOf = box => box.width / (layer.clientWidth || box.width) || 1;
  // Where the figure stands: the centre line, its floor and its height, read from the spot the page laid out.
  function spot() {
    const el = root.querySelector('.cs-stage-spot'); if (!el) return null;
    const box = layer.getBoundingClientRect(), r = el.getBoundingClientRect(), z = zoomOf(box);
    if (!r.width || !r.height) return null;
    return { x: (r.left - box.left + r.width / 2) / z, floor: (r.bottom - box.top) / z, h: r.height / z };
  }

  function draw(time, dt) {
    size(); ctx.clearRect(0, 0, W, H);
    const s = spot(); if (!s) return;
    const c = palette(), u = s.h / 7.62, top = s.floor - s.h, k = u / U0, X = col => s.x + (col - MW / 2) * k, Y = row => top + (row - 4) * k;
    const target = CHARACTER_STAGE_BUILDS[state.build] || 1, ease = n => 1 - Math.pow(1 - n, dt * 60);
    width += (target - width) * ease(.08); alpha += (alphaTarget - alpha) * ease(.06);
    if (!rows || Math.abs(width - maskW) > .004 || curvyMask !== (state.build === 'curvy')) buildMask();
    if (!parts) seed();
    // Key light behind the figure, its shadow on the floor, and (while faces circle) a ring on the floor.
    const light = ctx.createRadialGradient(s.x - s.h * .1, s.floor - s.h * .6, 0, s.x, s.floor - s.h * .5, s.h * .85);
    light.addColorStop(0, `rgba(${c.key},.2)`); light.addColorStop(.5, `rgba(${c.key},.06)`); light.addColorStop(1, `rgba(${c.key},0)`);
    ctx.fillStyle = light; ctx.fillRect(0, 0, W, H);
    ctx.save(); ctx.translate(s.x, s.floor); ctx.scale(1, .16);
    const shade = ctx.createRadialGradient(0, 0, 0, 0, 0, s.h * .3); shade.addColorStop(0, c.shadow); shade.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = shade; ctx.beginPath(); ctx.arc(0, 0, s.h * .3, 0, 7); ctx.fill(); ctx.restore();
    if (state.mode === 'faces') { ctx.strokeStyle = `rgba(${c.floor},.22)`; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.ellipse(s.x, s.floor, s.h * .42, s.h * .055, 0, 0, 7); ctx.stroke(); }
    if (alpha > .01) {
      ctx.save(); ctx.globalCompositeOperation = c.mode;
      for (const p of parts) {
        const runs = rows[p.r]; if (!runs?.length) continue;
        const [a, b] = runs[Math.floor(p.k * runs.length) % runs.length], mid = (a + b) / 2, half = (b - a) / 2;
        const px = X(mid + p.s * half) + Math.sin(time * .7 + p.ph) * u * .035, py = Y(p.r) + Math.cos(time * .55 + p.ph * 1.3) * u * .035;
        const twinkle = .55 + .45 * Math.sin(time * 1.8 + p.ph), edge = p.s * p.s > .8;
        ctx.globalAlpha = alpha * p.a * twinkle; ctx.fillStyle = `rgb(${edge ? c.edge : c.dot})`; ctx.fillRect(px, py, p.size, p.size);
        if (p.size > 1.2) { ctx.globalAlpha *= .12; ctx.fillRect(px - 2, py - 2, p.size + 4, p.size + 4); }
      }
      for (const m of motes) {
        const y = 1 - ((m.y + time * m.v) % 1), px = s.x + m.x * u * 2.2 + Math.sin(time * .4 + m.ph) * u * .2, py = top + y * s.h;
        ctx.globalAlpha = alpha * .5 * Math.sin(y * Math.PI); ctx.fillStyle = `rgb(${c.mote})`; ctx.beginPath(); ctx.arc(px, py, m.size, 0, 7); ctx.fill();
      }
      ctx.restore();
    }
    orbit(s, dt);
  }
  // The faces circle the head on a tilted halo: the near one large and bright, the far ones small and dim.
  function orbit(s, dt) {
    const faces = [...root.querySelectorAll('.cs-orbit-face')]; if (!faces.length) return;
    if (!reduced() && !root.querySelector('.cs-orbit-face:hover,.cs-orbit-face:focus-visible')) spin += .24 * dt;
    const R = Math.max(s.h * .5, 150), n = faces.length, size = Math.min(150, Math.max(84, s.h * .24));
    faces.forEach((el, i) => {
      if (el === flying) return;
      const a = spin + i / n * Math.PI * 2, d = Math.cos(a), scale = .62 + .38 * (d + 1) / 2, side = size * scale;
      const x = s.x + Math.sin(a) * R, y = s.floor - s.h * .7 + d * s.h * .13;
      el.style.width = el.style.height = side + 'px';
      el.style.transform = `translate(${x - side / 2}px,${y - side / 2}px)`;
      el.style.zIndex = d > 0 ? 3 : 1; el.style.opacity = ((.35 + .65 * (d + 1) / 2) * (el.classList.contains('is-picked') ? .3 : 1)).toFixed(2);
      el.dataset.near = String(d > .2);
    });
  }
  function loop(ms) {
    if (!on) return;
    const dt = Math.min(.1, last ? (ms - last) / 1000 : .016); last = ms;
    draw(ms / 1000, dt);
    frame = requestAnimationFrame(loop);
  }
  function start() {
    if (reduced()) { on = false; cancelAnimationFrame(frame); last = 0; requestAnimationFrame(() => draw(1.2, 1)); return; }
    if (on) return; on = true; last = 0; frame = requestAnimationFrame(loop);
  }
  function stopLoop() { on = false; cancelAnimationFrame(frame); }
  const visibility = () => (document.hidden ? stopLoop() : start());
  document.addEventListener('visibilitychange', visibility);
  const resize = new ResizeObserver(() => { if (!on) requestAnimationFrame(() => draw(1.2, 1)); });
  resize.observe(layer);
  return {
    update(next = {}) {
      state = { ...state, ...next };
      alphaTarget = state.mode === 'chosen' ? 0 : 1;
      if (reduced()) { width = CHARACTER_STAGE_BUILDS[state.build] || 1; alpha = alphaTarget; }
      start();
    },
    // The chosen face flies onto the head and fades into the light; the figure fades with it.
    fly(el) {
      const s = spot(); if (!el || !s) return;
      const side = Math.max(60, s.h * .16);
      // A picture outside the orbit (the large look) flies as a copy that starts where it stands.
      if (!el.classList.contains('cs-orbit-face')) {
        const box = layer.getBoundingClientRect(), raw = el.getBoundingClientRect(), z = zoomOf(box), r = { width: raw.width / z, height: raw.height / z, left: box.left + (raw.left - box.left) / z, top: box.top + (raw.top - box.top) / z }, copy = document.createElement('div');
        copy.className = 'cs-fly-face';
        copy.style.cssText = `position:absolute;left:0;top:0;z-index:6;pointer-events:none;width:${r.width}px;height:${r.height}px;border-radius:18px;background:center 18%/cover no-repeat url("${String(el.currentSrc || el.src).replace(/"/g, '%22')}");transform:translate(${r.left - box.left}px,${r.top - box.top}px)`;
        layer.parentElement.append(copy); el.style.visibility = 'hidden'; copy.getBoundingClientRect(); el = copy;
        root.querySelector('.cs-stage-look')?.classList.add('is-leaving');
      }
      flying = el;
      el.style.borderRadius = '50%';
      el.style.transition = 'transform .8s cubic-bezier(.2,.8,.2,1),width .8s,height .8s,opacity .8s,border-radius .8s';
      el.style.width = el.style.height = side + 'px';
      el.style.transform = `translate(${s.x - side / 2}px,${s.floor - s.h * .93}px)`; el.style.opacity = '0';
      alphaTarget = 0;
    },
    stop() { stopLoop(); resize.disconnect(); document.removeEventListener('visibilitychange', visibility); },
  };
}
