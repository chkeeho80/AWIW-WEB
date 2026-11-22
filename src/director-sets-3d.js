// Sets: the rough 3D model of a set's plan — walls with their doors, openings and windows cut in, floors and ceilings,
// every piece of furniture built from simple shapes in its own size and facing, what hangs on the walls, curtains, lamps —
// photographed from the plan's camera spots. The pictures are rough on purpose: they fix where everything is, how big it
// is and where the camera stands; the real pictures are painted over them.
import * as THREE from './vendor/three.module.js';

export const SHOT = { width: 1344, height: 768 };

export function buildBlockout(plan, { width = SHOT.width, height = SHOT.height, canvas = null } = {}) {
  const W = width, Hpx = height, H = plan.ceiling || 2.4;
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, ...(canvas ? { canvas } : {}) });
  renderer.setSize(W, Hpx, false); renderer.shadowMap.enabled = true;
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#0b1426');
  const M = c => new THREE.MeshStandardMaterial({ color: c, roughness: .85 });
  const mats = { wall: M('#9c8a70'), wood: M('#7a5232'), tile: M('#8a7c6a'), ceil: M('#cbbfa8'), furn: M('#5a4a3a'), door: M('#6a4528'), slide: M('#93a596'), glass: new THREE.MeshBasicMaterial({ color: '#1d3566' }), neighbor: M('#9c8a70'), frame: M('#4a3626'), cove: new THREE.MeshBasicMaterial({ color: '#fff1d6' }), tv: M('#111214'), leather: M('#9a5a32'), fabric: M('#5b6a3e') };
  const box = (x0, z0, x1, z1, y0, y1, m) => { const g = new THREE.BoxGeometry(Math.max(.02, x1 - x0), y1 - y0, Math.max(.02, z1 - z0)), mesh = new THREE.Mesh(g, m); mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); mesh.castShadow = mesh.receiveShadow = true; scene.add(mesh); return mesh; };
  const T = .12; // wall thickness
  // floors and ceilings
  for (const r of plan.rooms) { const [x, z, w, d] = r.rect; box(x, z, x + w, z + d, -.02, 0, r.floor === 'tile' ? mats.tile : mats.wood); box(x, z, x + w, z + d, H, H + .02, mats.ceil);
    if (r.zones && plan.cove !== false) { const R = .7, low = H - .28; // the lowered rim, and the light line inside its edge
      box(x, z, x + w, z + R, low, H, mats.ceil); box(x, z + d - R, x + w, z + d, low, H, mats.ceil); box(x, z, x + R, z + d, low, H, mats.ceil); box(x + w - R, z, x + w, z + d, low, H, mats.ceil);
      box(x + R, z + R - .04, x + w - R, z + R, low + .02, low + .06, mats.cove); box(x + R, z + d - R, x + w - R, z + d - R + .04, low + .02, low + .06, mats.cove);
      box(x + R - .04, z + R, x + R, z + d - R, low + .02, low + .06, mats.cove); box(x + w - R, z + R, x + w - R + .04, z + d - R, low + .02, low + .06, mats.cove);
      for (let i = 0; i < Math.floor(w / 1.6); i++) for (const zz of [z + R / 2, z + d - R / 2]) { const dl = new THREE.Mesh(new THREE.CircleGeometry(.06, 16), mats.cove); dl.rotation.x = Math.PI / 2; dl.position.set(x + .8 + i * 1.6, low - .005, zz); scene.add(dl); } }
    else for (let i = 0; i < Math.max(1, Math.floor(w / 1.4)); i++) { const dl = new THREE.Mesh(new THREE.CircleGeometry(.06, 16), mats.cove); dl.rotation.x = Math.PI / 2; dl.position.set(x + .7 + i * 1.4, H - .005, z + d / 2); scene.add(dl); } }
  // a wall along an edge, with what is cut out of it
  const on = (seg, edge) => { const [a, b, c, d] = seg, [e, f, g, h] = edge; const vert = e === g; return vert ? (a === c && Math.abs(a - e) < 1e-6 ? [Math.min(b, d), Math.max(b, d)] : null) : (b === d && Math.abs(b - f) < 1e-6 ? [Math.min(a, c), Math.max(a, c)] : null); };
  const cuts = []; for (const o of plan.openings) cuts.push({ seg: o.wall, kind: o.kind, open: o.open === true }); for (const w of plan.windows) cuts.push({ seg: w.wall, kind: 'window', sill: w.sill });
  const neighbor = plan.walls?.neighbor || [];
  function wall(edge) {
    const [e, f, g, h] = edge, vert = e === g, lo = vert ? Math.min(f, h) : Math.min(e, g), hi = vert ? Math.max(f, h) : Math.max(e, g), fixed = vert ? e : f;
    const pieces = cuts.map(c => ({ ...c, span: on(c.seg, edge) })).filter(c => c.span).sort((a, b) => a.span[0] - b.span[0]);
    const isNeighbor = neighbor.some(n => on(n, edge)), wm = isNeighbor ? mats.neighbor : mats.wall;
    const seg = (a, b, y0, y1, m) => { if (b - a < .01) return; if (vert) box(fixed - T / 2, a, fixed + T / 2, b, y0, y1, m); else box(a, fixed - T / 2, b, fixed + T / 2, y0, y1, m); };
    let at = lo;
    for (const c of pieces) { const [a, b] = c.span; seg(at, a, 0, H, wm);
      if (c.kind === 'window') { const sl = c.sill ?? .1, tp = Math.min(2.25, H - .15); seg(a, b, 0, sl, wm); seg(a, b, sl, tp, mats.glass); seg(a, b, tp, H, wm);
        // the frame and its mullions: the glass reads as windows, not as a coloured wall
        const bar = (p, y0, y1, wdt) => { if (vert) box(fixed - .06, p - wdt / 2, fixed + .06, p + wdt / 2, y0, y1, mats.frame); else box(p - wdt / 2, fixed - .06, p + wdt / 2, fixed + .06, y0, y1, mats.frame); };
        const n = Math.max(1, Math.round((b - a) / 1.4)); for (let k = 0; k <= n; k++) bar(a + (b - a) * k / n, sl, tp, .07);
        if (vert) { box(fixed - .06, a, fixed + .06, b, sl - .03, sl + .03, mats.frame); box(fixed - .06, a, fixed + .06, b, tp - .03, tp + .03, mats.frame); } else { box(a, fixed - .06, b, fixed + .06, sl - .03, sl + .03, mats.frame); box(a, fixed - .06, b, fixed + .06, tp - .03, tp + .03, mats.frame); } }
      else if (c.kind === 'door') { seg(a, b, 2.1, H, wm); const m = mats.door, w = b - a;
        // (A door standing open is swung back against the wall beside it, into the side it opens to: one can look through it.)
        if (c.open) { if (vert) box(fixed - w, b - .04, fixed, b, 0, 2.1, m); else box(b - .04, fixed - w, b, fixed, 0, 2.1, m); }
        else if (vert) box(fixed - .03, a, fixed + .03, b, 0, 2.1, m); else box(a, fixed - .03, b, fixed + .03, 0, 2.1, m);
        const cs = (p0, p1, y0, y1) => { if (vert) box(fixed - .09, p0, fixed + .09, p1, y0, y1, mats.frame); else box(p0, fixed - .09, p1, fixed + .09, y0, y1, mats.frame); };
        cs(a - .05, a, 0, 2.15); cs(b, b + .05, 0, 2.15); cs(a - .05, b + .05, 2.1, 2.15); }
      else if (c.kind === 'slide') { seg(a, b, 2.1, H, wm); if (vert) box(fixed - .03, a, fixed + .03, b, 0, 2.1, mats.slide); else box(a, fixed - .03, b, fixed + .03, 0, 2.1, mats.slide); }
      at = Math.max(at, b); }
    seg(at, hi, 0, H, wm);
  }
  const edges = new Map(); for (const r of plan.rooms) { const [x, z, w, d] = r.rect; for (const e of [[x, z, x + w, z], [x, z + d, x + w, z + d], [x, z, x, z + d], [x + w, z, x + w, z + d]]) edges.set(e.join(','), e); }
  for (const e of edges.values()) wall(e);
  // ---- cozy furniture: every piece built facing +z in its own group, then turned to face its room ----
  const C = c => new THREE.MeshStandardMaterial({ color: c, roughness: .8 });
  const K = { oak: C('#8a5a34'), walnut: C('#5a3a22'), olive: C('#5f6b3a'), rust: C('#a4552e'), mustard: C('#c08a2e'), cream: C('#d9ccb0'), teal: C('#2f5b5a'), plum: C('#6a3b4a'), brass: new THREE.MeshStandardMaterial({ color: '#b08a45', roughness: .35, metalness: .7 }), glow: new THREE.MeshBasicMaterial({ color: '#ffd59a' }), shade: new THREE.MeshStandardMaterial({ color: '#e6c79a', emissive: '#7a4a18', emissiveIntensity: .6, roughness: .9, side: THREE.DoubleSide }), leaf: C('#3f6b3a'), pot: C('#9a5a3a'), white: C('#e6e0d2'), steel: C('#9a9c9e'), rug: C('#8c3f2e'), rug2: C('#c9a26a'), linen: C('#c7b8a0'), boxes: C('#a88a5c') };
  const FACE = { S: 0, N: Math.PI, E: Math.PI / 2, W: -Math.PI / 2, NE: 3 * Math.PI / 4, NW: -3 * Math.PI / 4, SE: Math.PI / 4, SW: -Math.PI / 4 };
  const put = (g, mesh, x, y, z) => { mesh.position.set(x, y, z); mesh.castShadow = mesh.receiveShadow = true; g.add(mesh); return mesh; };
  const B = (g, w, h, d, x, y, z, m) => put(g, new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m), x, y, z);
  const Cy = (g, r0, r1, h, x, y, z, m, n = 28) => put(g, new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, h, n), m), x, y, z);
  const Sp = (g, r, x, y, z, m, sx = 1, sy = 1, sz = 1) => { const o = put(g, new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), m), x, y, z); o.scale.set(sx, sy, sz); return o; };
  const lamp = (x, y, z, i = 1.4, d = 3.5) => { const l = new THREE.PointLight('#ffc98a', i, d, 2); l.position.set(x, y, z); scene.add(l); };
  // a group at the rect's centre; w = length along its front, d = depth; front faces +z locally
  function piece(f) { const [x, z, rw, rd] = f.rect, rot = FACE[f.face || 'S'] ?? 0, g = new THREE.Group(); g.position.set(x + rw / 2, 0, z + rd / 2); g.rotation.y = rot; scene.add(g);
    const side = Math.abs(Math.sin(rot)) > .9; return { g, w: side ? rd : rw, d: side ? rw : rd }; }
  const legs = (g, w, d, h, m, r = .025, inset = .06) => { for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) Cy(g, r, r * .8, h, a * (w / 2 - inset), h / 2, b * (d / 2 - inset), m, 10); };
  function chair(x, z, rot, m, seat) { const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rot; scene.add(g); // back at -z, seat facing +z
    legs(g, .42, .42, .45, K.oak, .018, .03); B(g, .44, .05, .44, 0, .47, 0, seat || m); for (let i = 0; i < 4; i++) Cy(g, .012, .012, .45, -.15 + i * .1, .72, -.2, m, 8); B(g, .44, .08, .04, 0, .95, -.2, m); }
  let SEED = 11; const rnd = () => (SEED = SEED * 16807 % 2147483647, (SEED - 1) / 2147483646);
  const BOOKC = ['#7a2e2a', '#2f5b5a', '#c08a2e', '#5f6b3a', '#d9ccb0', '#6a3b4a', '#3a4a6a', '#a4552e', '#2b2b2b', '#8e7a5a', '#b9b1a0', '#4e6b7a', '#9c6b4a', '#c9b27a', '#5a2f3a', '#e0d6c0'];
  const bookMat = () => { const c = new THREE.Color(BOOKC[Math.floor(rnd() * BOOKC.length)]); c.offsetHSL(0, (rnd() - .5) * .15, (rnd() - .5) * .12); return new THREE.MeshStandardMaterial({ color: c, roughness: .85 }); };
  // a real shelf: books of every height and thickness, some leaning, a stack lying flat, gaps with a small thing in them
  function books(g, x0, x1, y, z, depth, maxH = .3) { let x = x0;
    while (x < x1 - .09) { const r = rnd();
      if (r < .1) { const n = 2 + Math.floor(rnd() * 3), w = .18 + rnd() * .1; let yy = y; for (let k = 0; k < n; k++) { const t = .025 + rnd() * .03, ww = w - rnd() * .04; B(g, ww, t, depth * (.8 + rnd() * .2), x + w / 2, yy + t / 2, z, bookMat()); yy += t; } x += w + .02; continue; }
      if (r < .16) { const w = .1 + rnd() * .08; if (rnd() < .5) Cy(g, .035 + rnd() * .02, .03, .08 + rnd() * .1, x + w / 2, y + .07, z, [K.white, K.teal, K.mustard, K.rust, K.cream][Math.floor(rnd() * 5)], 14); else B(g, .1, .13, .02, x + w / 2, y + .065, z - depth * .3, K.oak).rotation.x = -.15; x += w; continue; }
      const t = .016 + rnd() * .04, h = Math.min(maxH, .15 + rnd() * .15), lean = rnd() < .08 ? (rnd() < .5 ? -1 : 1) * (.15 + rnd() * .15) : 0, b = B(g, t, h, depth * (.7 + rnd() * .3), x + t / 2 + Math.abs(lean) * h * .5, y + h / 2, z + (rnd() - .5) * .02, bookMat());
      if (lean) { b.rotation.z = lean; x += Math.abs(lean) * h * .6; } x += t + .002 + (rnd() < .05 ? .04 : 0); } }
  const TY = {
    'tv-unit'(f) { const { g, w, d } = piece(f); legs(g, w, d, .14, K.walnut, .02); B(g, w, .4, d, 0, .34, 0, K.walnut); B(g, w / 2 - .02, .32, .01, -w / 4, .34, d / 2 + .005, K.oak); B(g, w / 2 - .02, .32, .01, w / 4, .34, d / 2 + .005, K.oak);
      B(g, 1.2, .7, .05, 0, 1.0 + .35 + .02, -d / 2 + .02, mats.tv); Cy(g, .08, .1, .2, w / 2 - .18, .64, 0, K.pot); Sp(g, .16, w / 2 - .18, .88, 0, K.leaf); books(g, -w / 2 + .1, -w / 2 + .45, .54, 0, .16); },
    sofa(f) { const { g, w, d } = piece(f); legs(g, w, d, .1, K.walnut, .02, .1); B(g, w, .26, d, 0, .23, 0, K.olive); // skirted olive velvet sofa, rolled arms, soft cushions
      for (let i = 0; i < 3; i++) B(g, (w - .4) / 3 - .02, .13, d - .3, -w / 2 + .2 + (i + .5) * (w - .4) / 3, .42, .1, K.olive);
      B(g, w - .3, .45, .22, 0, .62, -d / 2 + .13, K.olive); for (const s of [-1, 1]) { B(g, .2, .32, d, s * (w / 2 - .1), .48, 0, K.olive); Cy(g, .11, .11, d, s * (w / 2 - .1), .64, 0, K.olive).rotation.x = Math.PI / 2; }
      B(g, .42, .38, .12, -w / 2 + .45, .66, -d / 2 + .3, K.mustard).rotation.z = .12; B(g, .4, .36, .12, w / 2 - .45, .66, -d / 2 + .3, K.rust).rotation.z = -.1; B(g, .36, .32, .12, -.1, .66, -d / 2 + .3, K.cream);
      { const t = Cy(g, .135, .135, .55, -w / 2 + .1, .66, .05, K.cream, 20); t.rotation.x = Math.PI / 2; B(g, .03, .42, .55, -w / 2 - .035, .45, .05, K.cream); B(g, .03, .3, .55, -w / 2 + .23, .5, .05, K.cream).rotation.z = .25; } },
    rug(f) { const [x, z, w, d] = f.rect; box(x, z, x + w, z + d, 0, .012, K.rug); box(x + .25, z + .25, x + w - .25, z + d - .25, .012, .016, K.rug2); box(x + .45, z + .45, x + w - .45, z + d - .45, .016, .02, K.rug); },
    'coffee-table'(f) { const [x, z, w] = f.rect, cx = x + w / 2, cz = z + w / 2, g = new THREE.Group(); g.position.set(cx, 0, cz); scene.add(g);
      Cy(g, w / 2, w / 2, .06, 0, f.h - .03, 0, K.oak, 40); for (let i = 0; i < 3; i++) { const a = i * 2.1; Cy(g, .03, .03, f.h - .06, Math.sin(a) * w * .32, (f.h - .06) / 2, Math.cos(a) * w * .32, K.oak, 10); }
      books(g, -.2, .05, f.h, .02, .2); Cy(g, .06, .05, .12, .18, f.h + .06, -.1, K.white, 16); Cy(g, .05, .05, .07, .12, f.h + .035, .16, K.mustard, 16); Sp(g, .05, -.15, f.h + .05, -.15, K.rust); },
    bookshelf(f) { const { g, w, d } = piece(f); B(g, w, f.h, .03, 0, f.h / 2, -d / 2 + .015, K.walnut); for (const s of [-1, 1]) B(g, .03, f.h, d, s * (w / 2 - .015), f.h / 2, 0, K.walnut);
      const n = 5; for (let i = 0; i <= n; i++) B(g, w, .025, d, 0, .05 + i * (f.h - .1) / n, 0, K.walnut); for (let i = 0; i < n; i++) books(g, -w / 2 + .05, w / 2 - .05, .065 + i * (f.h - .1) / n, 0, d * .8, (f.h - .1) / n - .06);
      },
    armchair(f) { const { g, w, d } = piece(f); legs(g, w, d, .14, K.walnut, .02, .1); B(g, w, .2, d, 0, .24, 0, mats.leather); B(g, w - .2, .12, d - .25, 0, .4, .08, mats.leather);
      Sp(g, .42, 0, .62, -d / 2 + .12, mats.leather, 1, .9, .35); for (const s of [-1, 1]) B(g, .14, .3, d - .1, s * (w / 2 - .07), .46, .02, mats.leather); B(g, .55, .03, .6, .15, .55, .1, K.cream).rotation.z = .3; },
    'floor-lamp'(f) { const [x, z, w] = f.rect, cx = x + w / 2, cz = z + w / 2, g = new THREE.Group(); g.position.set(cx, 0, cz); scene.add(g); Cy(g, .14, .16, .03, 0, .015, 0, K.brass); Cy(g, .012, .012, f.h - .3, 0, (f.h - .3) / 2, 0, K.brass, 8);
      put(g, new THREE.Mesh(new THREE.CylinderGeometry(.16, .24, .3, 24, 1, true), K.shade), 0, f.h - .15, 0); lamp(cx, f.h - .2, cz, 1.6); },
    plant(f) { const [x, z, w] = f.rect, g = new THREE.Group(); g.position.set(x + w / 2, 0, z + w / 2); scene.add(g); Cy(g, w * .42, w * .34, .4, 0, .2, 0, K.pot); for (let i = 0; i < 7; i++) { const a = i * .9; Sp(g, .22, Math.sin(a) * .18, .7 + (i % 3) * .28, Math.cos(a) * .18, K.leaf, 1, 1.6, .5).rotation.y = a; } },
    pouf(f) { const [x, z, w] = f.rect, g = new THREE.Group(); g.position.set(x + w / 2, 0, z + w / 2); scene.add(g); Sp(g, w / 2, 0, f.h / 2, 0, K.mustard, 1, f.h / w, 1); },
    'dining-round'(f) { const [x, z, w] = f.rect, cx = x + w / 2, cz = z + w / 2, g = new THREE.Group(); g.position.set(cx, 0, cz); scene.add(g); const r = w / 2;
      Cy(g, r, r, .04, 0, f.h - .02, 0, K.oak, 44); Cy(g, .055, .07, f.h - .1, 0, (f.h - .04) / 2, 0, K.oak, 16); Cy(g, .26, .3, .06, 0, .03, 0, K.oak, 36); Cy(g, .1, .16, .2, 0, .16, 0, K.oak, 24); Sp(g, .1, 0, .45, 0, K.oak, 1, .6, 1);
      B(g, .5, .005, .5, 0, f.h + .003, 0, K.cream).rotation.y = .4; Cy(g, .05, .04, .16, .1, f.h + .08, -.05, K.teal, 14); Sp(g, .06, .1, f.h + .2, -.05, K.mustard);
      const seats = [K.olive, K.rust, K.mustard]; [0, 1, 2].forEach(i => { const a = .6 + i * 2.1, px = cx + Math.sin(a) * (r + .3), pz = cz + Math.cos(a) * (r + .3); chair(px, pz, Math.atan2(cx - px, cz - pz), K.oak, seats[i]); }); },
    pendant(f) { const [x, z, w] = f.rect, cx = x + w / 2, cz = z + w / 2; const g = new THREE.Group(); scene.add(g); Cy(g, .004, .004, H - f.y, cx, (H + f.y) / 2, cz, K.walnut, 6);
      put(g, new THREE.Mesh(new THREE.SphereGeometry(f.size / 2, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), K.shade), cx, f.y - .05, cz); lamp(cx, f.y - .25, cz, 1.6); },
    hutch(f) { const { g, w, d } = piece(f); B(g, w, .85, d, 0, .425, 0, K.teal); B(g, w - .1, .9, .05, 0, 1.33, -d / 2 + .05, K.teal); for (const s of [-1, 1]) B(g, .05, .9, d * .6, s * (w / 2 - .05), 1.33, -d / 2 + d * .3, K.teal);
      B(g, w - .1, .03, d * .6, 0, 1.3, -d / 2 + d * .3, K.teal); B(g, w, .05, d * .7, 0, 1.8, -d / 2 + d * .35, K.teal); for (let i = 0; i < 5; i++) Cy(g, .11, .11, .02, -w / 2 + .3 + i * .25, 1.0, -d / 2 + .09, [K.white, K.cream, K.rust][i % 3], 20).rotation.x = Math.PI / 2 - .2;
      for (let i = 0; i < 6; i++) Cy(g, .04, .035, .1, -w / 2 + .2 + i * .22, 1.37, -d / 2 + .12, [K.white, K.teal, K.mustard][i % 3], 12); },
    fridge(f) { const { g, w, d } = piece(f); B(g, w, f.h, d, 0, f.h / 2, 0, K.cream); B(g, .03, .5, .03, w / 2 - .08, 1.2, d / 2 + .02, K.brass); B(g, w - .02, .01, .01, 0, 1.25, d / 2 + .005, K.oak); for (let i = 0; i < 4; i++) B(g, .08, .1, .005, -.15 + (i % 2) * .2, 1.45 + (i >> 1) * .15, d / 2 + .004, [K.rust, K.teal, K.mustard, K.white][i]); },
    counter(f) { const { g, w, d } = piece(f); B(g, w, .82, d - .04, 0, .41, -.02, K.olive); B(g, w, .04, d, 0, .86, 0, K.oak); for (let i = 1; i < Math.round(w / .5); i++) B(g, .006, .7, .005, -w / 2 + i * w / Math.round(w / .5), .42, d / 2 - .015, K.walnut);
      for (let i = 0; i < Math.round(w / .5); i++) Cy(g, .012, .012, .05, -w / 2 + (i + .5) * w / Math.round(w / .5), .72, d / 2 - .01, K.brass, 8).rotation.x = Math.PI / 2;
      if (f.shelves) for (const y of [1.55, 1.95]) { B(g, w - .2, .03, .26, 0, y, -d / 2 + .13, K.oak); for (let i = 0; i < Math.floor((w - .3) / .16); i++) Cy(g, .045, .045, .12 + (i % 3) * .03, -w / 2 + .2 + i * .16, y + .08, -d / 2 + .13, [K.cream, K.white, K.teal, K.mustard, K.rust][i % 5], 12); }
      Cy(g, .13, .1, .12, w / 2 - .5, .94, 0, K.rust); Sp(g, .07, -w / 2 + .5, .95, 0, K.mustard); B(g, .35, .02, .25, -w / 2 + .9, .89, 0, K.oak); },
    cart(f) { const [x, z, w, d] = f.rect, g = new THREE.Group(); g.position.set(x + w / 2, 0, z + d / 2); scene.add(g); legs(g, w, d, f.h - .04, K.oak, .025, .04); B(g, w, .04, d, 0, f.h - .02, 0, K.oak); B(g, w - .06, .03, d - .06, 0, .25, 0, K.oak);
      for (let i = 0; i < 3; i++) Cy(g, .08, .07, .1, -w / 2 + .2 + i * .25, .32, 0, [K.cream, K.teal, K.rust][i], 14); Sp(g, .09, .2, f.h + .06, 0, K.rust); Sp(g, .06, .32, f.h + .05, .05, K.mustard);
      for (const s of [-.3, .3]) { const sg = new THREE.Group(); sg.position.set(x + w / 2 + s, 0, z - .35); scene.add(sg); legs(sg, .34, .34, .6, K.oak, .016, .03); Cy(sg, .19, .19, .05, 0, .62, 0, K.mustard, 20); } },
    'shoe-cabinet'(f) { const { g, w, d } = piece(f); B(g, w, f.h - .1, d, 0, (f.h + .1) / 2, 0, K.oak); for (let i = 1; i < 3; i++) B(g, .006, f.h - .14, .005, -w / 2 + i * w / 3, (f.h + .1) / 2, d / 2 + .002, K.walnut);
      Cy(g, .09, .07, .2, w / 2 - .2, f.h + .1, 0, K.teal); Sp(g, .12, w / 2 - .2, f.h + .3, 0, K.leaf); B(g, .25, .2, .03, -w / 2 + .3, f.h + .1, 0, K.cream); B(g, .3, .015, .2, 0, f.h + .01, 0, K.brass); },
    bench(f) { const [x, z, w, d] = f.rect, g = new THREE.Group(); g.position.set(x + w / 2, 0, z + d / 2); scene.add(g); legs(g, w, d, f.h - .05, K.oak, .02, .04); B(g, w, .05, d, 0, f.h - .025, 0, K.oak); B(g, w - .05, .05, d - .1, 0, f.h + .02, 0, K.rust);
      B(g, .28, .1, .1, 0, .05, -.2, K.walnut); B(g, .28, .1, .1, 0, .05, .2, K.cream); },
    bed(f) { const { g, w, d } = piece(f); B(g, w, .25, d, 0, .2, 0, K.oak); legs(g, w, d, .08, K.oak, .025); B(g, w - .06, .2, d - .1, 0, .42, .03, K.white);
      B(g, w - .02, .1, d * .62, 0, .56, d * .17, K.rust); B(g, w + .02, .04, .3, 0, .6, d / 2 - .05, K.mustard); for (const s of [-1, 1]) B(g, w / 2 - .15, .14, .35, s * w / 4, .6, -d / 2 + .3, K.cream);
      B(g, w + .1, 1.05, .08, 0, .52, -d / 2 - .04, K.olive); Sp(g, (w + .1) / 2, 1.05, -d / 2 - .04, K.olive, 1, .35, .08); },
    nightstand(f) { const [x, z, w, d] = f.rect, g = new THREE.Group(); g.position.set(x + w / 2, 0, z + d / 2); scene.add(g); legs(g, w, d, .2, K.oak, .015); B(g, w, .32, d, 0, .37, 0, K.oak);
      Cy(g, .06, .08, .25, 0, .66, -.05, K.mustard, 16); put(g, new THREE.Mesh(new THREE.CylinderGeometry(.1, .15, .16, 20, 1, true), K.shade), 0, .86, -.05); lamp(x + w / 2, .8, z + d / 2, 1.0, 2.5); books(g, .02, .2, .53, .1, .15); },
    wardrobe(f) { const { g, w, d } = piece(f); B(g, w, f.h, d, 0, f.h / 2, 0, K.oak); B(g, .006, f.h - .1, .005, 0, f.h / 2, d / 2 + .002, K.walnut); for (const s of [-1, 1]) Cy(g, .015, .015, .03, s * .06, 1.1, d / 2 + .02, K.brass, 8).rotation.x = Math.PI / 2;
      for (let i = 0; i < 3; i++) B(g, .4, .25, .35, -w / 2 + .3 + i * .45, f.h + .13, 0, [K.boxes, K.teal, K.cream][i]); },
    vanity(f) { const [x, z, w, d] = f.rect; box(x, z, x + w, z + d, .5, .85, K.oak); box(x + .1, z + .05, x + w - .1, z + d - .1, .85, .9, K.white); box(x + .15, z, x + w - .15, z + .02, 1.1, 1.8, C('#8aa0a6')); },
    shower(f) { const [x, z, w, d] = f.rect; box(x, z + d - .02, x + w, z + d, 0, 2.0, new THREE.MeshStandardMaterial({ color: '#b9d0d6', transparent: true, opacity: .35 })); },
    boxes(f) { const [x, z, w, d] = f.rect; const g = new THREE.Group(); scene.add(g); let i = 0; for (let a = x; a < x + w - .3; a += .45) for (let b = z; b < z + d - .3; b += .45) { const h = .4 + (i % 3) * .1; let y = 0; for (let k = 0; k < 2 + (i % 2); k++) { B(g, .42, h, .42, a + .21, y + h / 2, b + .21, K.boxes); y += h; } i++; } },
    washer(f) { const [x, z, w, d] = f.rect; box(x, z, x + w, z + .65, 0, .85, K.white); box(x, z + .7, x + w, z + 1.35, 0, .85, K.white); box(x + .05, z + .2, x + w - .05, z + 1.6, 1.6, 1.62, K.steel); }
  };
  for (const f of plan.furniture) (TY[f.type] || ((f) => { const [x, z, w, d] = f.rect; box(x, z, x + w, z + d, 0, Math.max(.01, f.h), mats.furn); }))(f);
  // curtains at the windows that have them: heavy linen panels gathered at both ends, on a brass rod
  for (const w of plan.windows.filter(w => w.curtains)) { const [a, b, c, e] = w.wall, vert = a === c, lo = vert ? Math.min(b, e) : Math.min(a, c), hi = vert ? Math.max(b, e) : Math.max(a, c), fix = vert ? a : b, mid = (lo + hi) / 2, inRoom = (px, pz) => plan.rooms.some(r => px > r.rect[0] && px < r.rect[0] + r.rect[2] && pz > r.rect[1] && pz < r.rect[1] + r.rect[3]), inward = (vert ? (inRoom(fix + .3, mid) ? 1 : -1) : (inRoom(mid, fix + .3) ? 1 : -1)) * .12, mat = K.rust;
    const panel = (p0, p1) => { for (let i = 0; i < 4; i++) { const p = p0 + (p1 - p0) * (i + .5) / 4, m = new THREE.Mesh(new THREE.CylinderGeometry(.06, .07, H - .2, 10), mat); m.position.set(vert ? fix + inward : p, (H - .2) / 2, vert ? p : fix + inward); m.castShadow = true; scene.add(m); } };
    panel(lo - .3, lo + .25); panel(hi - .25, hi + .3); if (vert) box(fix + inward - .01, lo - .35, fix + inward + .01, hi + .35, H - .18, H - .16, K.brass); else box(lo - .35, fix + inward - .01, hi + .35, fix + inward + .01, H - .18, H - .16, K.brass); }
  // wall decor: a gallery of frames, a clock, a round mirror
  const FR = [K.walnut, K.brass, K.oak, K.cream], ART = [K.mustard, K.teal, K.rust, K.olive, K.plum, K.cream];
  for (const dc of plan.decor || []) { const side = dc.side || 1;
    if (dc.type === 'frames') { const [y0, y1] = dc.y, span = dc.to - dc.from; let p = dc.from, i = 0; while (p < dc.to - .15) { const fw = .25 + ((i * 3) % 3) * .12, fh = .3 + ((i * 5) % 3) * .1, yc = y0 + (y1 - y0) / 2 + (i % 2 ? .15 : -.12); if (p + fw > dc.to) break;
        const o = dc.at + side * .085; if (dc.wall === 'x') { box(o - .015, p, o + .015, p + fw, yc - fh / 2, yc + fh / 2, FR[i % 4]); box(o + side * .016 - .002, p + .04, o + side * .016 + .002, p + fw - .04, yc - fh / 2 + .04, yc + fh / 2 - .04, ART[i % 6]); }
        else { box(p, o - .015, p + fw, o + .015, yc - fh / 2, yc + fh / 2, FR[i % 4]); box(p + .04, o + side * .016 - .002, p + fw - .04, o + side * .016 + .002, yc - fh / 2 + .04, yc + fh / 2 - .04, ART[i % 6]); }
        p += fw + .1; i++; } }
    if (dc.type === 'shelf') { const g = new THREE.Group(); scene.add(g); const o = dc.at + side * .16; if (dc.wall === 'x') { box(o - .13, dc.from, o + .13, dc.to, dc.y - .025, dc.y, K.oak); const gg = new THREE.Group(); gg.position.set(o, 0, (dc.from + dc.to) / 2); gg.rotation.y = Math.PI / 2; scene.add(gg); books(gg, -(dc.to - dc.from) / 2 + .03, (dc.to - dc.from) / 2 - .25, dc.y, 0, .18, .24); Cy(gg, .06, .05, .12, (dc.to - dc.from) / 2 - .12, dc.y + .06, 0, K.pot, 14); Sp(gg, .1, (dc.to - dc.from) / 2 - .12, dc.y + .2, 0, K.leaf, 1, .8, 1); } }
    if (dc.type === 'sconce') { const o = dc.at + side * .12; const m = new THREE.Mesh(new THREE.CylinderGeometry(.07, .1, .14, 20, 1, true), K.shade); m.position.set(dc.wall === 'x' ? o : dc.z, dc.y, dc.wall === 'x' ? dc.z : o); scene.add(m); lamp(m.position.x, dc.y - .05, m.position.z, .8, 2.2); box(dc.wall === 'x' ? dc.at + side * .06 - .01 : dc.z - .01, dc.wall === 'x' ? dc.z - .01 : dc.at + side * .06 - .01, dc.wall === 'x' ? dc.at + side * .12 + .01 : dc.z + .01, dc.wall === 'x' ? dc.z + .01 : dc.at + side * .12 + .01, dc.y - .02, dc.y, K.brass); }
    if (dc.type === 'clock' || dc.type === 'mirror') { const r = dc.type === 'clock' ? .17 : .3, m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, .03, 32), dc.type === 'clock' ? K.cream : C('#9fb3b8')); m.rotation.z = Math.PI / 2; m.position.set(dc.at + side * .08, dc.y, dc.z); scene.add(m);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(r, .025, 8, 32), K.brass); rim.rotation.y = Math.PI / 2; rim.position.set(dc.at + side * .095, dc.y, dc.z); scene.add(rim); } }

  const sky = new THREE.Mesh(new THREE.SphereGeometry(60, 32, 16), new THREE.MeshBasicMaterial({ color: '#0a1630', side: THREE.BackSide })); scene.add(sky);
  scene.add(new THREE.HemisphereLight('#fff1dc', '#3a2a1c', 1.3));
  for (const r of plan.rooms) { const [x, z, w, d] = r.rect; const l = new THREE.PointLight('#ffd9a8', 1.6, 5, 1.6); l.position.set(x + w / 2, H - .3, z + d / 2); scene.add(l); }
  const cam = new THREE.PerspectiveCamera(50, W / Hpx, .05, 200);
  // A camera spot: its horizontal angle is the spot's fov, its eye at its height (1.45 m unless set), looking a little down.
  const aim = spot => { const hf = (spot.fov || 70) * Math.PI / 180, eye = spot.height || 1.45; cam.fov = 2 * Math.atan(Math.tan(hf / 2) / (W / Hpx)) * 180 / Math.PI; cam.updateProjectionMatrix();
    cam.position.set(spot.at[0], eye, spot.at[1]); cam.lookAt(spot.look[0], eye - .12, spot.look[1]); };
  return {
    canvas: renderer.domElement,
    render(spot) { aim(spot); renderer.render(scene, cam); },
    shot(spot) { aim(spot); renderer.render(scene, cam); return renderer.domElement.toDataURL('image/png'); },
    dispose() { scene.traverse(node => { node.geometry?.dispose?.(); for (const m of [].concat(node.material || [])) m.dispose?.(); }); renderer.dispose(); renderer.forceContextLoss?.(); },
  };
}
