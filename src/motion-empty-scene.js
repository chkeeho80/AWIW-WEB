import { logicalRect } from './ui-geometry.js';
// Motion's empty stage: two pools of light on a floor. Where the movement is still missing, a skeleton of light dances;
// where the person is still missing, a warm figure follows the same dance a moment later, and light runs from one to
// the other. A chosen input stands in its own frame instead, and the light still runs between the two places.
// The canvas reads the frames' live positions every frame, so it glides with them when the workbench moves.

// Poses: head, neck, l elbow, l hand, r elbow, r hand, hip, l knee, l foot, r knee, r foot (x right, y up from the floor, in figure heights).
const POSES = [
  [[0, .92], [0, .8], [-.16, .6], [-.17, .44], [.16, .6], [.17, .44], [0, .5], [-.08, .26], [-.09, 0], [.08, .26], [.09, 0]],
  [[.03, .92], [.02, .8], [-.21, .66], [-.32, .58], [.2, .96], [.25, 1.1], [.03, .5], [-.12, .27], [-.21, 0], [.1, .25], [.12, 0]],
  [[.02, .84], [0, .73], [-.28, .7], [-.43, .76], [.28, .7], [.43, .64], [0, .43], [-.17, .22], [-.16, 0], [.17, .22], [.16, 0]],
  [[-.03, .92], [-.02, .8], [-.2, .96], [-.25, 1.1], [.21, .66], [.32, .58], [-.03, .5], [-.1, .25], [-.12, 0], [.12, .27], [.21, 0]],
  [[-.06, .9], [-.04, .78], [-.22, .82], [-.3, .98], [.18, .62], [.09, .5], [0, .5], [-.06, .26], [-.07, 0], [.19, .37], [.31, .3]],
  [[.02, .84], [0, .73], [-.26, .62], [-.2, .8], [.26, .62], [.2, .8], [0, .43], [-.17, .22], [-.16, 0], [.17, .22], [.16, 0]],
];
const ORDER = [1, 2, 3, 4, 5, 2], BEAT = 0.62, LAG = 0.28;
const BONES = [[1, 0], [1, 6], [1, 2], [2, 3], [1, 4], [4, 5], [6, 7], [7, 8], [6, 9], [9, 10]];
const ease = t => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export function motionPose(time) {
  const n = ORDER.length, k = (((time / BEAT) % n) + n) % n, i = Math.floor(k), f = ease(k - i);
  const a = POSES[ORDER[i]], b = POSES[ORDER[(i + 1) % n]], bob = Math.sin(time / BEAT * Math.PI) * .012;
  return a.map((p, j) => [p[0] + (b[j][0] - p[0]) * f, p[1] + (b[j][1] - p[1]) * f + (j === 8 || j === 10 ? 0 : bob)]);
}

const PALETTE = {
  dark: { cool: '124,196,255', warm: '255,185,138', bone: '150,210,255', joint: '220,240,255', bodyTop: 'rgba(255,214,186,.92)', bodyBottom: 'rgba(255,160,110,.55)', glow: .22 },
  light: { cool: '44,127,208', warm: '226,122,64', bone: '44,127,208', joint: '30,96,170', bodyTop: 'rgba(240,150,100,.95)', bodyBottom: 'rgba(224,112,62,.7)', glow: .16 },
};

/** root: the workbench element (.cmw). Returns { update(step), stop() }. */
export function mountMotionScene(root) {
  const layer = root.querySelector('[data-cmw-scene]'), canvas = layer?.querySelector('canvas');
  if (!canvas) return { update() {}, stop() {} };
  const ctx = canvas.getContext('2d'), html = document.documentElement;
  const floorEl = layer.querySelector('.cmw-floor'), beams = { ref: layer.querySelector('[data-beam=ref]'), base: layer.querySelector('[data-beam=base]') };
  const particles = Array.from({ length: 70 }, (_, i) => ({ u: i / 70, s: .5 + Math.random() * .6, o: Math.random() * 6.28 }));
  let frame = 0, on = false, W = 0, H = 0;
  const reduced = () => html.dataset.motion === 'reduced' || (html.dataset.motion !== 'full' && matchMedia?.('(prefers-reduced-motion: reduce)').matches);

  // Each place: the centre line, where its floor is, how tall the figure stands, and whether it is still open (no input).
  function spot(kind) {
    const el = root.querySelector(kind === 'ref' ? '.cmw-ref' : '.cmw-person'); if (!el) return null;
    // In the page's own pixels, the canvas's units: large screens zoom the whole page (ui-geometry.js).
    const box = logicalRect(root), r = logicalRect(el), label = el.querySelector('.cmw-spotlabel');
    const open = Boolean(label), x = r.left - box.left + r.width / 2, top = r.top - box.top;
    const floor = open ? logicalRect(label).top - box.top - 16 : r.bottom - box.top;
    return { open, x, top, floor, mid: top + r.height / 2, edge: kind === 'ref' ? r.right - box.left : r.left - box.left, h: Math.max(90, Math.min(320, (floor - top) / 1.14)) };
  }
  function size() {
    const dpr = devicePixelRatio || 1, w = root.clientWidth, h = root.clientHeight;
    if (w === W && h === H && canvas.width === Math.round(w * dpr)) return;
    W = w; H = h; canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  const at = (pose, s) => pose.map(([a, b]) => [s.x + a * s.h, s.floor - b * s.h]);
  function pool(s, rgb, k) {
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, s.h * .8);
    g.addColorStop(0, `rgba(${rgb},${k})`); g.addColorStop(1, `rgba(${rgb},0)`);
    ctx.save(); ctx.translate(s.x, s.floor); ctx.scale(1, .16); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, s.h * .8, 0, 7); ctx.fill(); ctx.restore();
  }
  function skeleton(p, s, alpha, blur, c) {
    ctx.strokeStyle = `rgba(${c.bone},${alpha * .75})`; ctx.lineWidth = 1.6; ctx.shadowColor = `rgba(${c.cool},.9)`; ctx.shadowBlur = blur;
    ctx.beginPath(); for (const [a, b] of BONES) { ctx.moveTo(...p[a]); ctx.lineTo(...p[b]); } ctx.stroke();
    ctx.fillStyle = `rgba(${c.joint},${alpha})`;
    for (let j = 1; j < p.length; j++) { ctx.beginPath(); ctx.arc(...p[j], j === 6 ? 3.2 : 2.6, 0, 7); ctx.fill(); }
    ctx.beginPath(); ctx.arc(p[0][0], p[0][1], s.h * .055, 0, 7); ctx.stroke(); ctx.shadowBlur = 0;
  }
  function body(p, s, c) {
    const w = s.h * .06, g = ctx.createLinearGradient(0, s.floor - s.h, 0, s.floor);
    g.addColorStop(0, c.bodyTop); g.addColorStop(1, c.bodyBottom);
    ctx.strokeStyle = g; ctx.fillStyle = g; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.shadowColor = `rgba(${c.warm},.55)`; ctx.shadowBlur = 24;
    ctx.lineWidth = w * 1.5; ctx.beginPath(); ctx.moveTo(...p[1]); ctx.lineTo(...p[6]); ctx.stroke();
    for (const [a, b] of BONES.slice(2)) { ctx.lineWidth = a === 1 || a === 6 ? w * .95 : w * .7; ctx.beginPath(); ctx.moveTo(...p[a]); ctx.lineTo(...p[b]); ctx.stroke(); }
    ctx.beginPath(); ctx.arc(p[0][0], p[0][1] - s.h * .01, s.h * .068, 0, 7); ctx.fill(); ctx.shadowBlur = 0;
  }
  function stream(t, a, b, c) {
    const mx = (a[0] + b[0]) / 2, my = Math.min(a[1], b[1]) - Math.abs(b[0] - a[0]) * .18;
    const [cr, cg, cb] = c.cool.split(',').map(Number), [wr, wg, wb] = c.warm.split(',').map(Number);
    for (const q of particles) {
      const u = (q.u + t * .09 * q.s) % 1, v = 1 - u;
      const x = v * v * a[0] + 2 * v * u * mx + u * u * b[0], y = v * v * a[1] + 2 * v * u * my + u * u * b[1] + Math.sin(t * 2 + q.o) * 6;
      ctx.fillStyle = `rgba(${Math.round(cr + (wr - cr) * u)},${Math.round(cg + (wg - cg) * u)},${Math.round(cb + (wb - cb) * u)},${Math.sin(u * Math.PI) * .75})`;
      ctx.beginPath(); ctx.arc(x, y, 1.6, 0, 7); ctx.fill();
    }
  }
  function draw(t) {
    size(); ctx.clearRect(0, 0, W, H);
    const ref = spot('ref'), base = spot('base'), c = PALETTE[html.dataset.theme === 'dark' ? 'dark' : 'light'];
    for (const [kind, s] of [['ref', ref], ['base', base]]) {
      const beam = beams[kind]; if (!beam || !s) continue;
      beam.style.transform = `translateX(${Math.round(s.x)}px)`; beam.style.height = `${Math.round(s.floor + 40)}px`; beam.classList.toggle('is-dim', !s.open);
    }
    const floorY = Math.max(ref?.floor || 0, base?.floor || 0); if (floorEl && floorY) floorEl.style.top = `${Math.round(floorY - 30)}px`;
    if (ref?.open) pool(ref, c.cool, c.glow); if (base?.open) pool(base, c.warm, c.glow);
    const now = motionPose(t), pl = ref?.open ? at(now, ref) : null, pr = base?.open ? at(motionPose(t - LAG), base) : null;
    if (pl) for (let k = 6; k >= 1; k--) skeleton(at(motionPose(t - k * .05), ref), ref, .035 * (7 - k), 0, c);
    if (ref && base) stream(t, pl ? pl[1] : [ref.edge + 8, ref.mid], pr ? pr[1] : [base.edge - 8, base.mid], c);
    if (pl) skeleton(pl, ref, 1, 10, c); if (pr) body(pr, base, c);
  }
  const loop = ms => { frame = 0; if (!on) return; draw(ms / 1000); if (!reduced() && !document.hidden) frame = requestAnimationFrame(loop); };
  const wake = () => { if (on && !frame && !document.hidden) frame = requestAnimationFrame(loop); };
  document.addEventListener('visibilitychange', wake);
  return {
    // Called on every paint: runs while the page is empty, and once more to redraw a still pose when motion is reduced.
    update(step) {
      on = step === 'empty'; layer.classList.toggle('is-on', on);
      if (!on) { cancelAnimationFrame(frame); frame = 0; return; }
      if (reduced()) { cancelAnimationFrame(frame); frame = 0; requestAnimationFrame(() => { frame = 0; if (on) draw(BEAT * 1.5); setTimeout(() => on && draw(BEAT * 1.5), 900); }); return; }
      wake();
    },
    stop() { on = false; cancelAnimationFrame(frame); frame = 0; document.removeEventListener('visibilitychange', wake); },
  };
}
