import { CONSTELLATIONS, constellationShape } from './home-cosmos-constellations.js';

// Rare things that happen in Home's sky while it is calm: single meteors,
// a meteor shower, a slow comet, a breathing nebula, a constellation that
// draws itself, and (through onMemory) a forgotten result drifting closer.
// Only one rare event runs at a time; single meteors come and go between.
const WEIGHTS = [['shower', 10], ['comet', 25], ['nebula', 25], ['memory', 25], ['constellation', 15]];
const envelope = (t, fadeIn, fadeOut, life) => Math.max(0, Math.min(1, t / fadeIn, (life - t) / fadeOut));

export function createSkyEvents({ sprites, onMemory = () => false, random = Math.random }) {
  let meteors = [], meteorAt = null, eventAt = null, current = null;

  function meteor(view, { x, y, vx, vy, len, life, delay = 0 }) {
    meteors.push({ t0: view.time + delay, x, y, vx, vy, len, life });
  }
  function singleMeteor(view) {
    const { W, H } = view, fromLeft = random() < .5, ang = .25 + random() * .35, speed = W * (.7 + random() * .5);
    meteor(view, { x: fromLeft ? W * (-.05 + random() * .55) : W * (.5 + random() * .55), y: H * (-.05 + random() * .35),
      vx: (fromLeft ? 1 : -1) * speed * Math.cos(ang), vy: speed * Math.sin(ang), len: H * (.14 + random() * .12), life: .9 + random() * .6 });
  }
  function drawMeteors(ctx, view) {
    const { time, unit } = view;
    meteors = meteors.filter(m => time - m.t0 < m.life);
    for (const m of meteors) {
      const age = time - m.t0;
      if (age < 0) continue;
      const hx = m.x + m.vx * age, hy = m.y + m.vy * age, n = Math.hypot(m.vx, m.vy), tx = hx - m.vx / n * m.len, ty = hy - m.vy / n * m.len;
      const fade = Math.min(1, age / .15) * Math.min(1, (m.life - age) / .35), grad = ctx.createLinearGradient(hx, hy, tx, ty);
      grad.addColorStop(0, 'rgba(255,255,255,.95)'); grad.addColorStop(.25, 'rgba(200,215,255,.45)'); grad.addColorStop(1, 'rgba(160,180,255,0)');
      ctx.globalAlpha = fade; ctx.strokeStyle = grad; ctx.lineWidth = Math.max(1.2, 1.8 * unit); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(tx, ty); ctx.stroke();
      const glow = 9 * Math.max(.8, unit); ctx.drawImage(sprites.white, hx - glow, hy - glow, glow * 2, glow * 2);
    }
  }

  /* ---- the rare events ---- */
  const start = {
    // Six to nine meteors fan out from one point above the screen within a few seconds.
    shower(view) {
      const { W, H } = view, rx = W * (.25 + random() * .5), ry = -H * .06, count = 6 + Math.floor(random() * 4);
      for (let i = 0; i < count; i++) {
        const ang = Math.PI / 2 + (random() < .5 ? -1 : 1) * (.2 + random() * .75), speed = W * (.6 + random() * .4), d = H * (.05 + random() * .3);
        meteor(view, { x: rx + Math.cos(ang) * d, y: ry + Math.sin(ang) * d, vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed,
          len: H * (.08 + random() * .1), life: .6 + random() * .45, delay: i * .38 + random() * .3 });
      }
      return { life: count * .38 + 2, draw() {} };
    },
    // A comet crosses slowly in the upper half. Its head keeps boiling off light:
    // two jets turn around the nucleus, and what they throw off streams back
    // into a blue ion tail and a warm, curling dust tail.
    comet(view) {
      const { W, H } = view, fromLeft = random() < .5, y0 = H * (.12 + random() * .22), y1 = y0 + H * (random() * .2 - .05);
      const a = { x: fromLeft ? -W * .1 : W * 1.1, y: y0 }, b = { x: fromLeft ? W * 1.1 : -W * .1, y: y1 }, bend = H * (.04 + random() * .06) * (random() < .5 ? -1 : 1);
      const life = 26 + random() * 6, spin = (random() < .5 ? -1 : 1) * (1.6 + random() * .8), curl = random() < .5 ? -1 : 1;
      const at = t => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t + Math.sin(Math.PI * t) * bend });
      let bits = [], last = null, owed = 0;
      return { life, draw(ctx, v, age) {
        const dt = last === null ? 0 : Math.min(.05, age - last); last = age;
        const t = age / life, head = at(t), ahead = at(Math.min(1, t + .004)), dx = ahead.x - head.x, dy = ahead.y - head.y, n = Math.hypot(dx, dy) || 1;
        const ux = -dx / n, uy = -dy / n, px = -uy, py = ux, fade = envelope(age, 2.5, 3.5, life), u = Math.max(.8, v.unit), H0 = v.H;
        // emit
        owed += dt * 420 * (fade > .05 ? 1 : 0);
        while (owed >= 1) {
          owed--;
          const jet = random() < .5 ? 0 : Math.PI, ang = age * spin + jet + (random() - .5) * .6, r = (3 + random() * 5) * u;
          const ox = Math.cos(ang) * r, oy = Math.sin(ang) * r, ion = random() < .38;
          const back = H0 * (ion ? .16 + random() * .1 : .06 + random() * .06), side = (random() - .5) * H0 * (ion ? .012 : .05);
          bits.push({ x: head.x + ox, y: head.y + oy, vx: ux * back + px * side + ox * 2.2, vy: uy * back + py * side + oy * 2.2,
            age: 0, life: ion ? 1.6 + random() * 1.4 : 2.2 + random() * 2.4, size: (ion ? 7 + random() * 7 : 10 + random() * 14) * u, ion, ph: random() * 6.3 });
        }
        for (const p of bits) {
          p.age += dt; p.x += p.vx * dt; p.y += p.vy * dt;
          // dust drifts sideways and slows; ions keep streaming straight back
          if (!p.ion) { p.vx += px * curl * H0 * .018 * dt; p.vy += py * curl * H0 * .018 * dt; p.vx *= 1 - .25 * dt; p.vy *= 1 - .25 * dt; }
        }
        bits = bits.filter(p => p.age < p.life);
        for (const p of bits) {
          const k = p.age / p.life, s = p.size * (1 + k * (p.ion ? 1.2 : 2.6)), flicker = .75 + .25 * Math.sin(v.time * 9 + p.ph);
          ctx.globalAlpha = fade * Math.pow(1 - k, 1.4) * (p.ion ? .2 : .14) * flicker;
          ctx.drawImage(p.ion ? sprites.blue : k < .25 ? sprites.white : sprites.core, p.x - s / 2, p.y - s / 2, s, s);
        }
        // a faint glow under the particles ties the tail into one stream
        const glowLen = v.H * .3, tg = ctx.createLinearGradient(head.x, head.y, head.x + ux * glowLen, head.y + uy * glowLen);
        tg.addColorStop(0, 'rgba(190,210,255,.28)'); tg.addColorStop(1, 'rgba(150,180,255,0)');
        ctx.globalAlpha = fade; ctx.strokeStyle = tg; ctx.lineWidth = 16 * u; ctx.lineCap = 'round'; ctx.filter = `blur(${Math.round(9 * u)}px)`;
        ctx.beginPath(); ctx.moveTo(head.x, head.y); ctx.lineTo(head.x + ux * glowLen, head.y + uy * glowLen); ctx.stroke(); ctx.filter = 'none';
        // the coma breathes and flickers around a hard white nucleus
        const breathe = 1 + .12 * Math.sin(v.time * 5.3) + .07 * Math.sin(v.time * 12.7), coma = 70 * u * breathe, inner = 30 * u * breathe, core = 11 * u;
        ctx.globalAlpha = fade * .45; ctx.drawImage(sprites.blue, head.x - coma / 2, head.y - coma / 2, coma, coma);
        ctx.globalAlpha = fade * .7; ctx.drawImage(sprites.core, head.x - inner / 2, head.y - inner / 2, inner, inner);
        for (const jet of [0, Math.PI]) {
          const ang = age * spin + jet, jx = head.x + Math.cos(ang) * 7 * u, jy = head.y + Math.sin(ang) * 7 * u, js = 14 * u;
          ctx.globalAlpha = fade * .55; ctx.drawImage(sprites.white, jx - js / 2, jy - js / 2, js, js);
        }
        ctx.globalAlpha = fade; ctx.drawImage(sprites.white, head.x - core / 2, head.y - core / 2, core, core);
      } };
    },
    // A faint coloured cloud swells on one side of the sky and fades again.
    nebula(view) {
      const { W, H } = view, size = 1024, cloud = document.createElement('canvas'); cloud.width = cloud.height = size;
      const g = cloud.getContext('2d'), palette = [[150, 110, 255], [90, 130, 255], [80, 200, 210], [210, 100, 200], [225, 80, 100], [245, 125, 145]];
      const main = palette[Math.floor(random() * palette.length)];
      for (let i = 0; i < 22; i++) {
        const c = random() < .6 ? main : palette[Math.floor(random() * palette.length)], r = size * (.12 + random() * .26), ang = random() * 6.3, dist = size * .28 * Math.sqrt(random());
        const x = size / 2 + Math.cos(ang) * dist * 1.3, y = size / 2 + Math.sin(ang) * dist * .75, grad = g.createRadialGradient(x, y, 0, x, y, r);
        grad.addColorStop(0, `rgba(${c[0]},${c[1]},${c[2]},${.05 + random() * .07})`); grad.addColorStop(1, `rgba(${c[0]},${c[1]},${c[2]},0)`);
        g.fillStyle = grad; g.fillRect(0, 0, size, size);
      }
      // Fade the cloud out toward its edges so no straight border ever shows.
      const mask = g.createRadialGradient(size / 2, size / 2, size * .12, size / 2, size / 2, size * .5);
      mask.addColorStop(0, 'rgba(0,0,0,1)'); mask.addColorStop(1, 'rgba(0,0,0,0)');
      g.globalCompositeOperation = 'destination-in'; g.fillStyle = mask; g.fillRect(0, 0, size, size); g.globalCompositeOperation = 'source-over';
      const left = random() < .5, cx = W * (left ? .15 + random() * .15 : .7 + random() * .15), cy = H * (.25 + random() * .5), spin = random() * 6.3, life = 55 + random() * 15;
      return { life, draw(ctx, v, age) {
        const t = age / life, alpha = Math.pow(Math.sin(Math.PI * t), 2), s = v.H * 1.15 * (1 + t * .08);
        ctx.save(); ctx.translate(cx + t * v.W * .02, cy); ctx.rotate(spin + v.turn); ctx.globalAlpha = alpha; ctx.drawImage(cloud, -s / 2, -s * .4, s, s * .8); ctx.restore();
      } };
    },
    // A real constellation wakes in one corner of the sky: its stars bloom one
    // after another, a single point of light traces the figure with a thread so
    // fine it never touches the stars, its name surfaces faintly, then it fades.
    constellation(view) {
      const { W, H, avoid = () => false } = view;
      const figure = CONSTELLATIONS[Math.floor(random() * CONSTELLATIONS.length)], shape = constellationShape(figure);
      const xs = shape.map(p => p.x), ys = shape.map(p => p.y), w = Math.max(...xs) - Math.min(...xs) || 1, h = Math.max(...ys) - Math.min(...ys) || 1;
      const mx = (Math.max(...xs) + Math.min(...xs)) / 2, my = (Math.max(...ys) + Math.min(...ys)) / 2;
      const clear = (x, y) => x > W * .04 && x < W * .96 && y > H * .06 && y < H * .9 && (Math.abs(x - W / 2) > W * .25 || Math.abs(y - H / 2) > H * .2) && !avoid(x, y);
      let placed = null;
      for (let attempt = 0; attempt < 40 && !placed; attempt++) {
        const size = H * (.34 - attempt * .004), scale = size / Math.max(w, h), tilt = (random() - .5) * .7, c = Math.cos(tilt), s = Math.sin(tilt);
        const left = random() < .5, cx = W * (left ? .1 + random() * .2 : .7 + random() * .2), cy = H * (.2 + random() * .6);
        const points = shape.map(p => { const x = (p.x - mx) * scale, y = (p.y - my) * scale; return { x: cx + x * c - y * s, y: cy + x * s + y * c, mag: p.mag, colour: p.colour }; });
        if (points.every(p => clear(p.x, p.y))) placed = { points, cx, cy, bottom: Math.max(...points.map(p => p.y)) };
      }
      if (!placed) return null;
      const order = [], seen = new Set();
      for (const [i, j] of figure.lines) for (const k of [i, j]) if (!seen.has(k)) { seen.add(k); order.push(k); }
      shape.forEach((_, k) => { if (!seen.has(k)) order.push(k); });
      const wakeAt = new Map(order.map((k, n) => [k, n * .32])), woken = order.length * .32 + .5, travel = .8, traced = woken + figure.lines.length * travel, life = Math.max(traced + 9, 16);
      const name = figure[globalThis.document?.documentElement?.lang === 'en' ? 'en' : 'ko'] || figure.ko, seeds = shape.map(() => random() * 6.3), turn0 = view.turn;
      return { life, draw(ctx, v, age) {
        // the figure turns with the sky around the middle of the screen
        const da = v.turn - turn0, c = Math.cos(da), s = Math.sin(da), ox = v.W / 2, oy = v.H / 2;
        const points = placed.points.map(p => ({ sx: ox + (p.x - ox) * c - (p.y - oy) * s, sy: oy + (p.x - ox) * s + (p.y - oy) * c, mag: p.mag, colour: p.colour }));
        const fade = Math.min(1, (life - age) / 3), u = Math.max(.8, v.unit), gap = 10 * u;
        figure.lines.forEach(([i, j], n) => {
          const k = Math.max(0, Math.min(1, (age - woken - n * travel) / travel)); if (!k) return;
          const a = points[i], b = points[j], d = Math.hypot(b.sx - a.sx, b.sy - a.sy) || 1, ex = (b.sx - a.sx) / d, ey = (b.sy - a.sy) / d;
          const sx = a.sx + ex * gap, sy = a.sy + ey * gap, reach = Math.max(0, (d - gap * 2) * k), hx = sx + ex * reach, hy = sy + ey * reach;
          const grad = ctx.createLinearGradient(sx, sy, hx, hy);
          grad.addColorStop(0, 'rgba(200,215,255,0)'); grad.addColorStop(.2, 'rgba(200,215,255,.24)'); grad.addColorStop(.8, 'rgba(200,215,255,.24)'); grad.addColorStop(1, `rgba(220,230,255,${k < 1 ? .5 : 0})`);
          ctx.globalAlpha = fade; ctx.strokeStyle = grad; ctx.lineWidth = .8 * u; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(hx, hy); ctx.stroke();
          if (k < 1) { const r = 12 * u; ctx.globalAlpha = .9 * fade; ctx.drawImage(sprites.white, hx - r / 2, hy - r / 2, r, r); }
        });
        points.forEach((p, i) => {
          const k = Math.max(0, Math.min(1, (age - wakeAt.get(i)) / .9)); if (!k) return;
          const bright = Math.max(.45, Math.min(1.4, 1.3 - p.mag * .2)), bloom = Math.sin(k * Math.PI / 2), breath = .85 + .15 * Math.sin(v.time * 1.6 + seeds[i]);
          const halo = (24 + 18 * (1 - k)) * u * bright * breath, core = 6 * u * bright * breath;
          const tint = sprites[{ r: 'red', o: 'orange', y: 'core' }[p.colour] || 'blue'];
          ctx.globalAlpha = (p.colour ? .55 : .35) * bloom * fade; ctx.drawImage(tint, p.sx - halo / 2, p.sy - halo / 2, halo, halo);
          ctx.globalAlpha = .95 * bloom * fade; ctx.drawImage(p.colour ? tint : sprites.white, p.sx - core, p.sy - core, core * 2, core * 2);
        });
        // its name, once the figure is whole
        const shown = Math.max(0, Math.min(1, (age - traced + .4) / 1.6)) * fade;
        if (shown > 0) {
          ctx.save(); ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = .55 * shown; ctx.fillStyle = '#dfe6ff';
          ctx.font = `500 ${Math.round(15 * u)}px "Pretendard Variable", Pretendard, Inter, "Segoe UI", sans-serif`; ctx.textAlign = 'center';
          const cx = points.reduce((sum, p) => sum + p.sx, 0) / points.length, by = Math.max(...points.map(p => p.sy)) + 34 * u;
          ctx.fillText(name, cx, Math.min(v.H - 20 * u, by)); ctx.restore();
        }
      } };
    },
    memory() { return onMemory() ? { life: 0, draw() {} } : null; },
  };

  function choose() {
    const total = WEIGHTS.reduce((sum, [, w]) => sum + w, 0);
    let pick = random() * total;
    for (const [name, w] of WEIGHTS) { pick -= w; if (pick <= 0) return name; }
    return WEIGHTS[0][0];
  }
  function trigger(name, view) {
    const made = start[name]?.(view);
    if (!made) return false;
    current = { ...made, name, t0: view.time };
    return true;
  }

  // view: { time, W, H, unit, turn, calm, stars, place }
  function draw(ctx, view) {
    const { time } = view;
    lastView = view;
    if (meteorAt === null) meteorAt = time + 8 + random() * 12;
    if (eventAt === null) eventAt = time + 30 + random() * 40;
    if (view.calm && time > meteorAt && !meteors.length && current?.name !== 'shower') { singleMeteor(view); meteorAt = time + 18 + random() * 40; }
    if (!current && view.calm && time > eventAt) { if (!trigger(choose(), view)) eventAt = time + 10; }
    if (current) {
      const age = time - current.t0;
      if (age > current.life) { current = null; eventAt = time + 70 + random() * 110; }
      else current.draw(ctx, view, age);
    }
    drawMeteors(ctx, view);
  }
  let lastView = null;
  // Shows one event now; used to look at each one while building the sky.
  function show(name) { if (!lastView || !start[name]) return false; current = null; return trigger(name, lastView); }
  return { draw, show };
}
