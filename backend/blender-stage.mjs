// Stage pictures: a chosen picture of a room becomes a camera of the set, with the picture as its look.
// The video model draws the room from a picture and the path from the clay guide only when both are seen
// from the same camera (2026-11-29: the B night picture, taken from a spin video whose camera was unknown,
// lined up with the clay once the camera was solved from six corners: beside the sofa, 144°, 26 mm, 1 %).
// So: the set lists corners a person can find again in a picture (doors, windows, wall ends); a person or
// the Canvas AI pairs a few with where they are in the picture (a grid with pixel numbers helps); the camera
// is solved from the pairs and the clay is laid over the picture to see that it meets; kept, it becomes a
// camera of a new set version, with the same-place closer lenses cut from the same picture. Every shoot
// filmed from such a camera then uses its picture as the place picture by itself (blender-place.mjs kept()).
import {readFile, writeFile, mkdir, copyFile, mkdtemp, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID, createHash} from 'node:crypto';
import {createSpins} from './blender-spin.mjs';

const fail = (status, message) => Object.assign(new Error(message), {statusCode: status});
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
// The take cameras film 832x544 (PLATE in blender-houses.mjs): every stage camera is a cut of that shape.
export const STAGE_ASPECT = 832 / 544;
// tall: an upright 9:16 cut for a short, from the same picture (the character places' upright parts, moved here on 2026-11-29). The
// shoots film 832x544, so an upright camera gives its picture to stills and shorts, not to a realization.
const LENSES = [{key: 'wide', zoom: 1, ko: '넓게', en: 'Wide'}, {key: 'full', zoom: 1.3, ko: '전신', en: 'Full figure'}, {key: 'mid', zoom: 1.6, ko: '상반신', en: 'Medium'}, {key: 'tall', zoom: 1, tall: true, ko: '세로 9:16', en: 'Vertical 9:16'}];
export const TALL_ASPECT = 9 / 16;

// A level camera's view of world points (verticals stay vertical, as interior pictures and AI renders keep
// them): the horizon sits shift pixels below the middle of the picture (a lens shift, not a tilt: the A night
// picture's horizon is 138 px above its middle and a tilted camera could not fit it), and the horizontal field
// comes from the focal length F in pixels of the picture's width (Blender: sensor 36 mm fitted horizontally,
// lens = F / W * 36, shift_y = shift / W).
export function project(q, at, width, height) {
  const [x, y, z, heading, shift, F] = q, h = heading * Math.PI / 180;
  const dx = at[0] - x, dy = at[1] - y, dz = at[2] - z;
  const X = dx * Math.sin(h) - dy * Math.cos(h), Z = dx * Math.cos(h) + dy * Math.sin(h);
  if (Z <= .1) return null;
  return [width / 2 + (q[6] || 0) + F * X / Z, height / 2 + shift - F * dz / Z];
}

function random(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// The camera from pairs [{at:[x,y,z], px:[u,v]}]: least squares over place, height, heading, horizon shift and
// focal length, from many starts inside the set (Nelder-Mead; the solve that placed B night by hand, solve-b.py).
// With three or four pairs (a picture of mostly one wall) the height is held at eye level (1.3 m).
export const EYE = 1.3;
export function solveCamera(pairs, {width, height, bounds}) {
  if (pairs.length < 3) throw fail(400, 'Pair at least three points (five or more also solve the camera height).');
  const level = pairs.length < 5;
  const [x0, x1, y0, y1] = bounds;
  const full = raw => level ? [raw[0], raw[1], EYE, raw[3], raw[4], raw[5]] : raw;
  const cost = raw => {
    const q = full(raw);
    if (q[0] < x0 || q[0] > x1 || q[1] < y0 || q[1] > y1 || q[2] < .3 || q[2] > 2.2 || Math.abs(q[4]) > height * .45 || q[5] < width * .25 || q[5] > width * 4) return 1e12;
    let s = 0;
    for (const {at, px} of pairs) { const o = project(q, at, width, height); if (!o) return 1e12; s += (o[0] - px[0]) ** 2 + (o[1] - px[1]) ** 2; }
    return s;
  };
  const simplex = (start, step, rounds = 2500) => {
    const n = start.length;
    let pts = [start, ...start.map((_, i) => start.map((v, j) => v + (i === j ? step[j] : 0)))], vals = pts.map(cost);
    for (let k = 0; k < rounds; k += 1) {
      const order = vals.map((v, i) => i).sort((a, b) => vals[a] - vals[b]); pts = order.map(i => pts[i]); vals = order.map(i => vals[i]);
      const c = start.map((_, j) => pts.slice(0, n).reduce((s, p) => s + p[j], 0) / n), worst = pts[n];
      const xr = c.map((v, j) => v + (v - worst[j])), fr = cost(xr);
      if (fr < vals[0]) { const xe = c.map((v, j) => v + 2 * (v - worst[j])), fe = cost(xe); [pts[n], vals[n]] = fe < fr ? [xe, fe] : [xr, fr]; }
      else if (fr < vals[n - 1]) { pts[n] = xr; vals[n] = fr; }
      else {
        const xc = c.map((v, j) => v + .5 * (worst[j] - v)), fc = cost(xc);
        if (fc < vals[n]) { pts[n] = xc; vals[n] = fc; }
        else { pts = pts.map((p, i) => i ? p.map((v, j) => pts[0][j] + .5 * (v - pts[0][j])) : p); vals = pts.map(cost); }
      }
    }
    const best = vals.indexOf(Math.min(...vals)); return [pts[best], vals[best]];
  };
  const rand = random(7);
  let best = null;
  for (let t = 0; t < 80; t += 1) {
    const start = [x0 + rand() * (x1 - x0), y0 + rand() * (y1 - y0), .9 + rand() * .7, rand() * 360 - 180, (rand() - .5) * height * .4, width * (.5 + rand())];
    const found = simplex(start, [.4, .4, .1, 12, height * .05, width * .1]);
    if (!best || found[1] < best[1]) best = found;
  }
  const q = full(best[0]), rms = Math.sqrt(best[1] / pairs.length);
  // Points that all stand on one wall (one line on the plan) fit a near camera with a wide lens as well as a far
  // one with a long lens: the A night picture paired on its green wall alone came out 1.35 % "good" with the
  // camera 2.6 m too close. Such a solve is marked unsure until a point off that wall is added.
  const xy = pairs.map(p => p.at.slice(0, 2)), far = xy.reduce((b, p) => Math.hypot(p[0] - xy[0][0], p[1] - xy[0][1]) > Math.hypot(b[0] - xy[0][0], b[1] - xy[0][1]) ? p : b, xy[0]);
  const span = Math.hypot(far[0] - xy[0][0], far[1] - xy[0][1]);
  const offLine = span < .2 ? 0 : Math.max(...xy.map(p => Math.abs((far[0] - xy[0][0]) * (xy[0][1] - p[1]) - (xy[0][0] - p[0]) * (far[1] - xy[0][1])) / span));
  const oneWall = offLine < .3;
  return {location: q.slice(0, 3).map(v => +v.toFixed(3)), heading: +((q[3] % 360 + 540) % 360 - 180).toFixed(2), pitch: 0, shift: +q[4].toFixed(1), shiftY: +(q[4] / width).toFixed(4),
    focal: +q[5].toFixed(1), lens: +(q[5] / width * 36).toFixed(2), level, oneWall, rms: +rms.toFixed(1), percent: +(rms / width * 100).toFixed(2),
    residuals: pairs.map(({at, px}) => { const o = project(q, at, width, height); return o ? +Math.hypot(o[0] - px[0], o[1] - px[1]).toFixed(1) : null; })};
}

// One same-place camera cut from the picture: the 832x544-shaped part at zoom (1 = the largest such part)
// around center, as a Blender lens and shift of the solved camera (its horizon shift carried into the cut).
export function lensCut(solved, {width, height}, zoom = 1, center = null, tall = false) {
  const aspect = tall ? TALL_ASPECT : STAGE_ASPECT, fit = width / height > aspect ? [height * aspect, height] : [width, width / aspect];
  const z = Math.max(1, Math.min(4, Number(zoom) || 1)), w = fit[0] / z, h = fit[1] / z;
  const cx = center ? center[0] : width / 2, cy = center ? center[1] : height / 2;
  const left = Math.round(Math.max(0, Math.min(width - w, cx - w / 2))), top = Math.round(Math.max(0, Math.min(height - h, cy - h / 2)));
  const mx = left + w / 2, my = top + h / 2;
  return {zoom: z, ...(tall ? {tall: true} : {}), crop: [left, top, Math.round(w), Math.round(h)], lens: +(solved.focal / w * 36).toFixed(2), shiftX: +((mx - width / 2 - (solved.offsetX || 0)) / w).toFixed(4), shiftY: +((height / 2 + (solved.shift || 0) - my) / w).toFixed(4)};
}

export function createStage({directory, self, engine, runBlender, script, readAsset, rowOf, spin = {}}) {
  const model = id => join(directory, id, 'model');
  const read = async path => { try { return JSON.parse(await readFile(path, 'utf8')); } catch { return null; } };
  const saving = new Map();
  let queue = Promise.resolve();
  // One Blender stage run at a time (a few seconds each).
  const blender = (args, signal) => (queue = queue.catch(() => {}).then(async () => runBlender(await engine(), args, signal || new AbortController().signal)));

  async function points(row, signal) {
    const path = join(model(row.id), 'stage-points.json');
    const have = await read(path);
    if (have) return have.points;
    await blender(['-b', join(model(row.id), 'house.blend'), '--disable-autoexec', '--python-exit-code', '7', '-P', script('./blender-stage.py'), '--', 'points', path], signal);
    return (await read(path))?.points || [];
  }

  async function picture(assetId) {
    if (!readAsset) throw fail(503, 'Assets are not connected.');
    if (typeof assetId !== 'string' || !/^[A-Za-z0-9_-]{1,120}$/.test(assetId)) throw fail(400, 'Choose a picture from Assets.');
    const sharp = (await import('sharp')).default, bytes = await readAsset(assetId), meta = await sharp(bytes).metadata();
    return {sharp, bytes, width: meta.width, height: meta.height};
  }

  // The picture with a labelled pixel grid, for finding the points by number (the Canvas AI reads it).
  async function grid(row, assetId) {
    const {sharp, bytes, width, height} = await picture(assetId);
    const step = [25, 50, 100, 200].find(s => Math.max(width, height) / s <= 24) || 200, font = Math.max(12, Math.round(width / 70));
    let svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' + height + '">';
    for (let x = step; x < width; x += step) svg += '<line x1="' + x + '" y1="0" x2="' + x + '" y2="' + height + '" stroke="' + (x % (step * 4) ? '#ff3030' : '#ffe040') + '" stroke-opacity="' + (x % (step * 4) ? .45 : .8) + '" stroke-width="1"/>' + (x % (step * 2) ? '' : '<text x="' + (x + 3) + '" y="' + (font + 2) + '" font-family="Arial" font-size="' + font + '" fill="#ffe040" stroke="#000" stroke-width="3" paint-order="stroke">' + x + '</text>');
    for (let y = step; y < height; y += step) svg += '<line x1="0" y1="' + y + '" x2="' + width + '" y2="' + y + '" stroke="' + (y % (step * 4) ? '#30ff60' : '#ffe040') + '" stroke-opacity="' + (y % (step * 4) ? .45 : .8) + '" stroke-width="1"/>' + (y % (step * 2) ? '' : '<text x="3" y="' + (y - 3) + '" font-family="Arial" font-size="' + font + '" fill="#ffe040" stroke="#000" stroke-width="3" paint-order="stroke">' + y + '</text>');
    svg += '</svg>';
    const id = createHash('sha1').update(assetId).digest('hex').slice(0, 8), file = 'stage-grid-' + id + '.png';
    await sharp(bytes).composite([{input: Buffer.from(svg)}]).png().toFile(join(model(row.id), file));
    return {file, url: '/api/blender-houses/' + row.id + '/' + file, width, height, step};
  }

  // The clay from a camera, at the picture's size, laid half over the picture.
  async function overlay(row, id, camera, {sharp, bytes, width, height}, signal) {
    const scale = Math.min(1, 1280 / width), w = Math.round(width * scale), h = Math.round(height * scale);
    const temp = await mkdtemp(join(directory, row.id, 'stage-'));
    try {
      await writeFile(join(temp, 'camera.json'), JSON.stringify({location: camera.location, heading: camera.heading, pitch: 0, lens: camera.lens, shiftX: -(camera.offsetX || 0) / width, shiftY: camera.shiftY, width: w, height: h, frontOpen: true}));
      await blender(['-b', join(model(row.id), 'house.blend'), '--disable-autoexec', '--python-exit-code', '7', '-P', script('./blender-stage.py'), '--', 'overlay', join(temp, 'camera.json'), join(temp, 'clay.png')], signal);
      const clay = await sharp(join(temp, 'clay.png')).ensureAlpha(.5).png().toBuffer();
      await sharp(bytes).resize(w, h).composite([{input: clay}]).png().toFile(join(model(row.id), 'stage-overlay-' + id + '.png'));
      await copyFile(join(temp, 'clay.png'), join(model(row.id), 'stage-clay-' + id + '.png'));
    } finally { await rm(temp, {recursive: true, force: true, maxRetries: 3}); }
  }

  // A camera of the set already fitted to the picture by hand (the A side of Leo's home, 2026-11-28: its picture is mostly one wall,
  // too few corners to solve from), taken as it is: it frames the picture's middle 832:544 part, as a chosen place picture is cut.
  async function adopt(row, body, signal) {
    const {sharp, bytes, width, height} = await picture(body.pictureAssetId), name = String(body.camera || '').trim();
    if (!name) throw fail(400, 'Name the set camera fitted to this picture.');
    const temp = await mkdtemp(join(directory, row.id, 'stage-'));
    let cam;
    try {
      await blender(['-b', join(model(row.id), 'house.blend'), '--disable-autoexec', '--python-exit-code', '7', '-P', script('./blender-stage.py'), '--', 'camera', name, join(temp, 'camera.json')], signal);
      cam = await read(join(temp, 'camera.json'));
    } finally { await rm(temp, {recursive: true, force: true, maxRetries: 3}); }
    if (!cam) throw fail(404, 'The set has no camera of that name.');
    if (Math.abs(cam.tilt) > .2) throw fail(409, 'That camera is tilted; a stage camera stays level. Solve the picture from points instead.');
    const cw = width / height > STAGE_ASPECT ? height * STAGE_ASPECT : width, F = cw * cam.lens / cam.sensor;
    const camera = {location: cam.location, heading: cam.heading, pitch: 0, shift: +(cam.shiftY * cw).toFixed(1), shiftY: +(cam.shiftY * cw / width).toFixed(4), offsetX: +(-cam.shiftX * cw).toFixed(1),
      focal: +F.toFixed(1), lens: +(F / width * 36).toFixed(2), level: true, oneWall: false, rms: 0, percent: 0, residuals: [], adopted: name};
    const id = randomUUID().slice(0, 8);
    await overlay(row, id, camera, {sharp, bytes, width, height}, signal);
    const record = {id, pictureAssetId: body.pictureAssetId, width, height, pairs: [], camera, createdAt: new Date().toISOString()};
    await writeFile(join(model(row.id), 'stage-solve-' + id + '.json'), JSON.stringify(record, null, 1));
    return view(record, row);
  }

  async function solve(row, body, signal) {
    const list = await points(row, signal), {sharp, bytes, width, height} = await picture(body.pictureAssetId);
    if (!Array.isArray(body.pairs)) throw fail(400, 'Pair the points: [{point, x, y}].');
    const pairs = body.pairs.slice(0, 40).map(p => {
      const point = list.find(item => item.id === Number(p.point));
      if (!point || !Number.isFinite(p.x) || !Number.isFinite(p.y)) throw fail(400, 'Each pair needs a listed point number and its x, y in the picture.');
      return {point: point.id, at: point.at, px: [p.x, p.y]};
    });
    const xs = list.map(p => p.at[0]), ys = list.map(p => p.at[1]);
    const solved = solveCamera(pairs, {width, height, bounds: [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]});
    const id = randomUUID().slice(0, 8);
    await overlay(row, id, solved, {sharp, bytes, width, height}, signal);
    const record = {id, pictureAssetId: body.pictureAssetId, width, height, pairs: pairs.map(({point, px}) => ({point, x: px[0], y: px[1]})), camera: solved, createdAt: new Date().toISOString()};
    await writeFile(join(model(row.id), 'stage-solve-' + id + '.json'), JSON.stringify(record, null, 1));
    return view(record, row);
  }
  const quality = camera => camera.adopted ? 'adopted' : camera.oneWall ? 'unsure' : camera.percent <= 1.5 ? 'good' : camera.percent <= 3 ? 'fair' : 'poor';
  const view = (record, row) => ({...record, quality: quality(record.camera),
    overlay: '/api/blender-houses/' + row.id + '/stage-overlay-' + record.id + '.png', clay: '/api/blender-houses/' + row.id + '/stage-clay-' + record.id + '.png'});

  // The stage cameras of a set and of the versions it was made from (a newer version keeps its own).
  async function cameras(setId) {
    const found = {};
    for (let id = setId, depth = 0; id && depth < 30; depth += 1) {
      const stage = await read(join(model(id), 'stage.json'));
      for (const [name, entry] of Object.entries(stage?.cameras || {})) if (!found[name]) found[name] = {...entry, setId: id};
      id = rowOf(id)?.sourceId || null;
    }
    return found;
  }

  // Keep a solve: its cameras go into a new version of the set (Blender), each with its cut of the picture.
  async function keep(row, body) {
    const record = await read(join(model(row.id), 'stage-solve-' + String(body.solveId || '').replace(/[^0-9a-f]/g, '') + '.json'));
    if (!record) throw fail(404, 'Solve the camera first.');
    const name = String(body.name || '').trim().slice(0, 80);
    if (!name) throw fail(400, 'Name the camera.');
    const asked = Array.isArray(body.lenses) && body.lenses.length ? body.lenses.slice(0, 6) : [{zoom: 1}];
    const cuts = asked.map((l, i) => {
      const cut = lensCut(record.camera, record, l.zoom, Array.isArray(l.center) && l.center.length === 2 ? l.center.map(Number) : null, l.tall === true);
      const named = typeof l.name === 'string' && l.name.trim() ? l.name.trim().slice(0, 40) : cut.tall ? '세로' + (cut.zoom > 1 ? ' ' + cut.zoom + '배' : '') : (LENSES.find(k => !k.tall && k.zoom === cut.zoom)?.ko || cut.zoom + '배');
      return {...cut, camera: i === 0 && cut.zoom === 1 && !cut.tall && !l.name ? name : name + ' · ' + named};
    });
    if (new Set(cuts.map(c => c.camera)).size !== cuts.length) throw fail(400, 'Give each lens its own name.');
    if (saving.get(row.id)?.running) throw fail(409, 'A stage camera is being saved for this set.');
    const requestId = randomUUID(), state = {running: true, requestId, setId: null, error: '', cameras: cuts.map(c => c.camera)};
    saving.set(row.id, state);
    const py = 'import bpy, math\ns = bpy.context.scene\n' + cuts.map(c => [
      'old = bpy.data.objects.get(' + JSON.stringify(c.camera) + ')', 'if old: bpy.data.objects.remove(old, do_unlink=True)',
      'cd = bpy.data.cameras.new(' + JSON.stringify(c.camera) + '); cam = bpy.data.objects.new(' + JSON.stringify(c.camera) + ', cd); s.collection.objects.link(cam)',
      'cam.location = (' + record.camera.location.join(', ') + ')',
      'cam.rotation_euler = (math.radians(90 + ' + record.camera.pitch + '), 0, math.radians(' + record.camera.heading + ' - 90))',
      'cd.lens = ' + c.lens + '; cd.sensor_width = 36; cd.sensor_fit = "HORIZONTAL"; cd.clip_start = .05; cd.shift_x = ' + c.shiftX + '; cd.shift_y = ' + c.shiftY,
      's.camera = cam', 'print("CAMERA", cam.name)'].join('\n')).join('\n');
    void (async () => {
      try {
        const made = (await self({method: 'POST', path: '/api/blender-houses/native', body: {requestId, name: row.plan.name.slice(0, 80), sourceId: row.id, script: py}})).data;
        state.setId = made.id;
        let now = made;
        for (let i = 0; i < 360 && !now.model && now.state !== 'failed'; i += 1) { await wait(2000); now = (await self({method: 'GET', path: '/api/blender-houses/' + made.id})).data; }
        if (!now.model) throw new Error(now.error || 'Blender could not save the cameras.');
        const {sharp, bytes} = await picture(record.pictureAssetId), entries = {};
        for (const c of cuts) {
          const file = 'stage-' + createHash('sha1').update(made.id + c.camera).digest('hex').slice(0, 8) + '.png';
          const [left, top, width, height] = c.crop, out = Math.min(width, c.tall ? 1080 : 1664);
          await sharp(bytes).extract({left, top, width, height}).resize(out, Math.round(out / (c.tall ? TALL_ASPECT : STAGE_ASPECT)), {fit: 'fill'}).png().toFile(join(model(made.id), file));
          entries[c.camera] = {file, pictureAssetId: record.pictureAssetId, solveId: record.id, fromSet: row.id, zoom: c.zoom, ...(c.tall ? {tall: true} : {}), crop: c.crop, lens: c.lens, shiftX: c.shiftX, shiftY: c.shiftY,
            location: record.camera.location, heading: record.camera.heading, pitch: record.camera.pitch, percent: record.camera.percent, keptAt: new Date().toISOString()};
        }
        await mkdir(model(made.id), {recursive: true});
        await writeFile(join(model(made.id), 'stage.json'), JSON.stringify({cameras: entries}, null, 1));
        state.running = false;
      } catch (error) { state.running = false; state.error = String(error?.message || error).slice(0, 400); }
    })();
    return {status: 202, data: await stateOf(row)};
  }

  async function stateOf(row) {
    const all = await cameras(row.id);
    return {setId: row.id, saving: saving.get(row.id) || null, lenses: LENSES,
      cameras: Object.entries(all).map(([name, e]) => ({name, ...e, url: '/api/blender-houses/' + e.setId + '/' + e.file}))};
  }

  // The room as a director reads it (for a scene's camera plan): rooms, doors, windows and furniture with where they are, and
  // where each stage camera stands and which way it looks. Metres; x to the east, y to the north.
  const compass = heading => { const h = ((heading % 360) + 360) % 360; return ['east', 'north-east', 'north', 'north-west', 'west', 'south-west', 'south', 'south-east'][Math.round(h / 45) % 8]; };
  async function layout(row, signal) {
    const path = join(model(row.id), 'stage-layout.json');
    let have = await read(path);
    // (A layout read before the walls were taken down is read again: scene production checks walks against them.)
    if (!have || !Array.isArray(have.walls)) { await blender(['-b', join(model(row.id), 'house.blend'), '--disable-autoexec', '--python-exit-code', '7', '-P', script('./blender-stage.py'), '--', 'layout', path], signal); have = await read(path) || {}; }
    const cams = Object.entries(await cameras(row.id)).filter(([, c]) => Array.isArray(c.location) && Number.isFinite(c.heading))
      .map(([name, c]) => ({name, at: c.location.slice(0, 2).map(v => +v.toFixed(2)), height: +(c.location[2] || 0).toFixed(2), looks: compass(c.heading), heading: +c.heading.toFixed(1), lens: c.lens, zoom: c.zoom || 1, ...(c.tall ? {tall: true} : {})}));
    return {setId: row.id, name: row.plan.name, units: 'metres; x to the east, y to the north; heading in degrees from east towards north', ...have, cameras: cams};
  }

  // Spins of the place (blender-spin.mjs): a frame of one is a picture to make a stage camera from.
  const spins = createSpins({directory, model, cameras, blender, script, readAsset, ...spin});

  async function handle(row, {method, body = {}, query, signal}) {
    if (!row.model || ['actor', 'actor-take'].includes(row.interior)) throw fail(400, 'Choose a finished set.');
    if (method === 'GET') {
      const view = query?.get?.('view');
      if (view === 'points') return {data: {setId: row.id, points: await points(row, signal)}};
      if (view === 'spins') return {data: {setId: row.id, spins: await spins.list(row.id)}};
      if (view === 'layout') return {data: await layout(row, signal)};
      return {data: await stateOf(row)};
    }
    if (method !== 'POST') throw fail(405, 'Use GET or POST.');
    if (body.op === 'points') return {data: {setId: row.id, points: await points(row, signal)}};
    if (body.op === 'grid') return {data: await grid(row, body.pictureAssetId)};
    if (body.op === 'solve') return {data: await solve(row, body, signal)};
    if (body.op === 'keep') return keep(row, body);
    if (body.op === 'adopt') return {data: await adopt(row, body, signal)};
    if (body.op === 'spin') return {status: 202, data: await spins.start(row, body)};
    if (body.op === 'spin-pick') return {data: await spins.pick(row, body)};
    throw fail(400, 'Choose points, grid, solve, adopt, keep, spin or spin-pick.');
  }

  // The stage picture of a take's camera, when its set has one (blender-place.mjs uses it unless one is kept).
  async function pictureFor(setId, camera) {
    const entry = setId && camera ? (await cameras(setId))[camera] : null;
    return entry ? {...entry, path: join(model(entry.setId), entry.file)} : null;
  }

  // The stage picture that sees the room most like a camera that stands at `at` and looks along `heading` (degrees from
  // +X towards +Y): a directed camera of a shoot borrows the room's look from it. Upright (tall) pictures are left out.
  // The stage picture that sees the room most like a camera at `at` looking `heading` — or, with count, that many pictures
  // from different stage cameras, best first (a fixed wide view that takes in both sides of the room needs both: the towel
  // scene's C1, given only the sofa side, drew the bathroom door its own way, 2026-11-30).
  async function nearestPicture(setId, at, heading, count = 0) {
    if (!setId || !Array.isArray(at) || !Number.isFinite(heading)) return count ? [] : null;
    const rows = [];
    for (const [name, raw] of Object.entries(await cameras(setId))) {
      const entry = {...raw, name};
      if (!entry.file || entry.tall || !Array.isArray(entry.location) || !Number.isFinite(entry.heading)) continue;
      const turn = Math.abs(((entry.heading - heading) % 360 + 540) % 360 - 180), away = Math.hypot(entry.location[0] - at[0], entry.location[1] - at[1]);
      rows.push({score: turn + away * 8, turn, entry});
    }
    rows.sort((a, b) => a.score - b.score);
    const spots = [], picked = [];
    for (const row of rows) { const spot = row.entry.location.slice(0, 2).map(v => Math.round(v * 10)).join(','); if (spots.includes(spot)) continue; spots.push(spot); picked.push({...row.entry, path: join(model(row.entry.setId), row.entry.file), turn: Math.round(row.turn)}); }
    return count ? picked.slice(0, count) : picked[0] || null;
  }
  return {handle, pictureFor, nearestPicture};
}
