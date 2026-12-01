// The room a scene is made in, as code reads it: where a person can stand, walk and sit, and where a camera can be. The
// production plan the AI writes for a scene is checked against it before anything is filmed (backend/scene-production.mjs),
// so a walk through a wall, a seat that is not there or a camera outside the room is caught as words the AI fixes, not as a
// video the person has to watch and point out (the towel scene, 2026-11-30).
//
// Data: the set's layout (blender-stage.mjs ?view=layout: rooms, doors, furniture; metres, x east, y north) and its plan
// grid (blender-set-plan.py: the first surface height every 0.1 m, from above; walls are not in it, rooms are).
import { takeFrames } from './blender-actors.mjs';

const FLOOR = 0.15, SEAT_LOW = 0.3, SEAT_HIGH = 0.95, BODY = 0.2, WALK_SPEED = 1.1, FAST_WALK = 1.5;
export const CAMERA_HEIGHTS = { floor: 0.2, low: 0.6, waist: 1.0, chest: 1.3, eye: 1.6, high: 2.1, overhead: 2.6 };
const round = (v, n = 2) => Math.round(v * 10 ** n) / 10 ** n;
const hypot = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const rad = d => d * Math.PI / 180;

export function roomModel(layout, plan) {
  const rooms = (layout?.rooms || []).filter(r => Array.isArray(r.extent) && r.extent.length === 4)
    .filter(r => (r.extent[2] - r.extent[0]) > 0.3 && (r.extent[3] - r.extent[1]) > 0.3); // (a step's sliver is not a room)
  const doors = (layout?.doors || []).filter(d => Array.isArray(d.extent) && d.extent.length === 4);
  // Walls piece by piece (a doorway is a gap between pieces) and the window panes (a wall below and above them).
  const walls = [...(layout?.walls || []), ...(layout?.windows || [])].filter(w => Array.isArray(w.extent) && w.extent.length === 4);
  const wallAt = (x, y, m = 0) => walls.find(w => x >= w.extent[0] - m && x <= w.extent[2] + m && y >= w.extent[1] - m && y <= w.extent[3] + m) || null;
  // The first wall a straight line from a to b goes through (the line of sight of a camera, a step).
  // (The first 0.2 m from the eye are not looked at: a stage camera may stand right on a wall's line, where its real picture was
  // taken — camera A of Leo's home stands on the bedroom wall's line.)
  const wallBetween = (a, b) => { const d = hypot(a, b), n = Math.max(1, Math.ceil(d / 0.04)); for (let k = Math.max(1, Math.ceil(0.2 / Math.max(0.01, d / n))); k < n; k += 1) { const t = k / n, hit = wallAt(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t); if (hit) return hit; } return null; };
  const grid = plan?.grid, bounds = plan?.bounds;
  const heightAt = (x, y) => {
    if (!grid || !bounds) return 0;
    const i = Math.floor((x - bounds[0]) / grid.step), j = Math.floor((y - bounds[1]) / grid.step);
    if (i < 0 || j < 0 || i >= grid.cols || j >= grid.rows) return null;
    const h = grid.heights[j * grid.cols + i]; return h == null || h < -1 ? null : h;
  };
  const area = r => (r.extent[2] - r.extent[0]) * (r.extent[3] - r.extent[1]);
  const inside = (r, x, y, m = 0) => x >= r.extent[0] + m && x <= r.extent[2] - m && y >= r.extent[1] + m && y <= r.extent[3] - m;
  const roomOf = (x, y, m = 0) => rooms.filter(r => inside(r, x, y, m)).sort((a, b) => area(a) - area(b))[0] || null;
  const nearDoor = (x, y, slack = 0.12) => doors.find(d => x >= d.extent[0] - slack && x <= d.extent[2] + slack && y >= d.extent[1] - slack && y <= d.extent[3] + slack) || null;
  // Where a body can stand: in a room, off the furniture, a body's width from a wall (a doorway is not a wall).
  const floor = (x, y) => { const h = heightAt(x, y); return h !== null && Math.abs(h) <= FLOOR; };
  const standable = (x, y) => {
    if (!roomOf(x, y)) return 'outside the rooms';
    { const w = wallAt(x, y, BODY); if (w) return wallAt(x, y) ? 'inside the wall ' + w.name : 'against the wall ' + w.name + ' (keep a body width, 0.2 m, from it)'; }
    for (const [dx, dy] of [[0, 0], [BODY, 0], [-BODY, 0], [0, BODY], [0, -BODY], [.14, .14], [-.14, .14], [.14, -.14], [-.14, -.14]]) {
      const px = x + dx, py = y + dy;
      if (!roomOf(px, py) && !nearDoor(px, py)) return 'against the edge of the room';
      if (!floor(px, py)) { const h = heightAt(px, py); return h === null ? 'outside the floor' : 'on furniture (' + round(h) + ' m high)'; }
    }
    return '';
  };
  const seatHeight = (x, y) => { const h = heightAt(x, y); return h !== null && h >= SEAT_LOW && h <= SEAT_HIGH ? h : null; };
  // A straight walk: every 0.1 m on the floor, and from one room into another only through a door.
  const walkProblem = (a, b, { toSeat = false, fromSeat = false } = {}) => {
    const d = hypot(a, b), n = Math.max(1, Math.ceil(d / 0.1)); let last = roomOf(a[0], a[1]);
    for (let k = 0; k <= n; k += 1) {
      const t = k / n, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
      if (toSeat && d * (1 - t) < 0.75 || fromSeat && d * t < 0.75) continue; // stepping to or off a seat
      const room = roomOf(x, y), wall = wallAt(x, y, 0.08);
      if (wall) return 'goes through the wall ' + wall.name + ' at ' + JSON.stringify([round(x, 1), round(y, 1)]) + (walls.length ? ' (a door is a gap in a wall)' : '');
      if (!room && !nearDoor(x, y)) return 'goes out of the rooms at ' + JSON.stringify([round(x, 1), round(y, 1)]);
      if (!walls.length && room && last && room !== last && !nearDoor(x, y, 0.2)) return 'goes through the wall between ' + last.name + ' and ' + room.name + ' at ' + JSON.stringify([round(x, 1), round(y, 1)]) + ' (not through a door)';
      if (room) last = room;
      if (!floor(x, y)) return 'goes through furniture at ' + JSON.stringify([round(x, 1), round(y, 1)]);
    }
    return '';
  };
  return { rooms, doors, walls, wallAt, wallBetween, heightAt, roomOf, nearDoor, standable, seatHeight, walkProblem, inside };
}

// A coarse picture of the floor for the AI (0.2 m a letter, north up): . floor, o furniture, # wall, D door, blank outside.
export function floorMap(room, layout) {
  const xs = room.rooms.flatMap(r => [r.extent[0], r.extent[2]]), ys = room.rooms.flatMap(r => [r.extent[1], r.extent[3]]);
  if (!xs.length) return '';
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), step = 0.2, out = [];
  out.push('      x→ ' + Array.from({ length: Math.ceil((x1 - x0) / step) }, (_, i) => { const x = x0 + i * step; return Math.abs(x - Math.round(x)) < 0.01 ? String(Math.round(x) % 10) : ' '; }).join(''));
  for (let y = y1 - step / 2; y > y0; y -= step) {
    let line = '';
    for (let x = x0 + step / 2; x < x1; x += step) {
      if (room.nearDoor(x, y, 0.06)) line += 'D';
      else if (room.wallAt(x, y, 0.05)) line += '#';
      else if (!room.roomOf(x, y)) line += ' ';
      else { const h = room.heightAt(x, y); line += h === null ? ' ' : Math.abs(h) <= FLOOR ? '.' : 'o'; }
    }
    out.push('y ' + round(y, 1).toFixed(1).padStart(4) + ' ' + line);
  }
  return out.join('\n');
}

// Where a person is at time t, and which way they face (degrees from east towards north), for a shoot spec.
export function personAt(spec, who, t) {
  const toward = (a, b, fallback) => hypot(a, b) > 0.05 ? Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI : fallback;
  if (who === 'partner') {
    const p = spec.partner; if (!p) return null;
    const walker = personAt(spec, 'walker', t)?.at;
    if (p.walk) {
      const u = Math.max(0, Math.min(1, (t - p.walk.from) / Math.max(0.1, p.walk.until - p.walk.from)));
      const at = [p.at[0] + (p.walk.to[0] - p.at[0]) * u, p.at[1] + (p.walk.to[1] - p.at[1]) * u];
      const moving = u > 0 && u < 1, faces = p.walk.backward || !moving ? (walker ? toward(at, walker, 0) : 0) : toward(p.at, p.walk.to, 0);
      return { at, faces };
    }
    return { at: p.at, faces: walker ? toward(p.at, walker, 0) : 0 };
  }
  const from = spec.begin === 'sit' ? spec.startSeat : spec.start, to = spec.end === 'sit' ? spec.seat : spec.stop;
  const leave = spec.begin === 'sit' ? (spec.riseAt ?? 0.4) + 0.9 : 0, arrive = spec.sitAt ?? 5.45;
  const legs = [from, ...(spec.via ? [spec.via] : []), to].map(p => [p[0], p[1]]);
  const total = legs.slice(1).reduce((sum, p, i) => sum + hypot(legs[i], p), 0);
  const u = t <= leave ? 0 : t >= arrive ? 1 : (t - leave) / Math.max(0.1, arrive - leave);
  let left = u * total, at = legs[0], dir = toward(legs[0], legs[legs.length - 1], spec.heading ?? 0);
  for (let i = 1; i < legs.length; i += 1) { const seg = hypot(legs[i - 1], legs[i]); if (left <= seg || i === legs.length - 1) { const k = seg ? Math.min(1, left / seg) : 1; at = [legs[i - 1][0] + (legs[i][0] - legs[i - 1][0]) * k, legs[i - 1][1] + (legs[i][1] - legs[i - 1][1]) * k]; dir = toward(legs[i - 1], legs[i], dir); break; } left -= seg; }
  const faces = u >= 1 || total < 0.05 ? (u >= 1 ? spec.heading ?? dir : spec.begin === 'sit' ? spec.startHeading ?? spec.heading ?? dir : spec.startHeading ?? spec.heading ?? dir) : dir;
  return { at, faces };
}

// How long a walk takes and the arrival time a take allows.
export function walkTiming(spec) {
  const from = spec.begin === 'sit' ? spec.startSeat : spec.start, to = spec.end === 'sit' ? spec.seat : spec.stop;
  const legs = [from, ...(spec.via ? [spec.via] : []), to];
  const distance = legs.slice(1).reduce((sum, p, i) => sum + hypot(legs[i], p), 0);
  const leave = spec.begin === 'sit' ? (spec.riseAt ?? 0.4) + 0.9 : 0.2, settle = spec.end === 'sit' ? 1.3 : 0;
  const latest = takeFrames(spec.seconds) / 24 - 0.4;
  return { distance: round(distance), easy: round(leave + distance / WALK_SPEED + settle), fastest: round(leave + distance / FAST_WALK + settle), latest: round(latest) };
}

// Everything wrong with one cut's shoot spec in this room, as sentences the AI can act on. Fills seat heights from the room.
export function checkShoot(room, spec, { stageSpots = [] } = {}) {
  const problems = [], at = p => JSON.stringify(p.slice(0, 2).map(v => round(v)));
  const seat = (p, what) => { const h = room.seatHeight(p[0], p[1]); if (h === null) { problems.push(what + ' ' + at(p) + ' is not on a seat (sofa, chair, bed): ' + (room.heightAt(p[0], p[1]) === null ? 'nothing is there' : 'the surface there is ' + round(room.heightAt(p[0], p[1])) + ' m high') + '.'); return p; } return [p[0], p[1], round(Math.min(0.95, h))]; };
  const stand = (p, what) => { const why = room.standable(p[0], p[1]); if (why) problems.push(what + ' ' + at(p) + ' is ' + why + '.'); };
  if (spec.begin === 'sit') spec.startSeat = seat(spec.startSeat, 'The seat he gets up from'); else stand(spec.start, 'The spot he starts at');
  if (spec.end === 'sit') spec.seat = seat(spec.seat, 'The seat he sits on'); else stand(spec.stop, 'The spot he stops at');
  if (spec.via) stand(spec.via, 'The point he walks by');
  const from = spec.begin === 'sit' ? spec.startSeat : spec.start, to = spec.end === 'sit' ? spec.seat : spec.stop;
  if (from && to) { const legs = [from, ...(spec.via ? [spec.via] : []), to];
    for (let i = 1; i < legs.length; i += 1) { const why = room.walkProblem(legs[i - 1], legs[i], { fromSeat: i === 1 && spec.begin === 'sit', toSeat: i === legs.length - 1 && spec.end === 'sit' }); if (why) problems.push('His walk ' + why + ': walk round it (via) or choose other spots.'); } }
  // The one who walks always walks facing where he goes: a walk that ends facing back the way it came (he backs away, steps
  // back to a wall) would be filmed as turning round and walking. Backing away is the second person's (walk.backward).
  if (from && to && spec.begin !== 'sit' && spec.end !== 'sit') { const d = hypot(from, to), way = Math.atan2(to[1] - from[1], to[0] - from[0]) * 180 / Math.PI, off = Math.abs((((spec.heading ?? way) - way) % 360 + 540) % 360 - 180);
    if (d > 0.12 && off > 110) problems.push('He walks ' + Math.round(d * 100) / 100 + ' m one way and ends facing back the other way: the one who walks always walks forwards (he would turn his back and walk). If he backs away or steps back, make him the partner with walk {to, backward: true} and make the other person the mover (standing still where he is if he does not move).'); }
  const timing = walkTiming(spec);
  if (timing.distance > 0.05 && timing.fastest > timing.latest) problems.push('His walk of ' + timing.distance + ' m needs at least ' + timing.fastest + ' s but a ' + spec.seconds + ' s cut lets him arrive by ' + timing.latest + ' s: make the cut longer (at most 8 s) or the walk shorter.');
  if (spec.partner) {
    const p = spec.partner;
    if (p.pose === 'sit') { const h = room.seatHeight(p.at[0], p.at[1]); if (h === null) problems.push('The second person sits at ' + at(p.at) + ', which is not a seat.'); }
    else stand(p.at, 'The second person\'s spot');
    if (p.walk) { stand(p.walk.to, 'Where the second person walks to'); const why = room.walkProblem(p.at, p.walk.to); if (why) problems.push('The second person\'s walk ' + why + '.'); }
  }
  // The camera: inside the room the people are in, above any furniture it stands over.
  for (const [s, shot] of (spec.shots || []).entries()) for (const key of shot.keys || []) {
    let place = null, height = 1.3;
    if (key.from?.at) { place = key.from.at; height = key.from.at[2] ?? 1.3; }
    else if (key.from) { const person = personAt(spec, key.from.who || 'walker', key.t); if (!person) { problems.push('Camera key at ' + key.t + ' s is placed round the second person, but there is none.'); continue; }
      const a = rad(person.faces + (key.from.angle ?? 0)), d = key.from.distance ?? 2; place = [person.at[0] + Math.cos(a) * d, person.at[1] + Math.sin(a) * d];
      height = typeof key.from.height === 'number' ? key.from.height : CAMERA_HEIGHTS[key.from.height || 'chest'] ?? 1.3; }
    if (!place) continue;
    const onStage = stageSpots.some(spot => Math.hypot(spot[0] - place[0], spot[1] - place[1]) < 0.15); // (where a real picture was taken is a place a camera stands)
    const inRoom = onStage || room.roomOf(place[0], place[1], 0.1) && !room.wallAt(place[0], place[1], 0.1), under = room.heightAt(place[0], place[1]);
    const where = 'The camera at ' + key.t + ' s' + (spec.shots.length > 1 ? ' (camera ' + (s + 1) + ')' : '') + ' stands at ' + at(place);
    if (!inRoom) problems.push(where + ', outside the room (in a wall or beyond it): bring it in, closer, or to another side.');
    else if (under !== null && under > FLOOR && under > height - 0.25) problems.push(   // (the floor itself is no furniture: a floor-level camera stands on it)
      where + ', inside furniture ' + round(under) + ' m high: move it.');
    else { // it must see what it looks at, not a wall
      const look = key.look === 'partner' ? personAt(spec, 'partner', key.t)?.at : Array.isArray(key.look) ? key.look : personAt(spec, 'walker', key.t)?.at;
      const wall = look && room.wallBetween(place, look);
      if (wall) problems.push(where + ' and looks at ' + at(look) + ' through the wall ' + wall.name + ': put it on the same side of the wall.');
      if (key.look === 'both' && spec.partner) { const other = personAt(spec, 'partner', key.t)?.at, w2 = other && room.wallBetween(place, other); if (w2 && !wall) problems.push(where + ' and cannot see the second person through the wall ' + w2.name + '.'); } }
  }
  return problems;
}
