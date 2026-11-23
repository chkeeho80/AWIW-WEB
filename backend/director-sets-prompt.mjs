// Sets: the words a camera spot's real picture is painted from, written from the plan. What the camera sees (every piece
// whose middle falls inside its angle of view and is not behind a wall), where (left, middle, right; near or far), and
// what each thing looks like — the set's own line for it when it has one, so a thing looks the same from every spot —
// then how the set is dressed. A spot painted after the reference spot is also told to take the look of things from it.
import { FURNITURE_TYPES } from './director-sets.mjs';

// What each kind is, in the painter's words, when the set says nothing of its own about it.
export const TYPE_WORDS = {
  sofa: 'a sofa', armchair: 'an armchair', 'tv-unit': 'a TV on the wall above a low TV cabinet', 'coffee-table': 'a round coffee table', bookshelf: 'a tall open bookshelf filled with books of many sizes and colours',
  'floor-lamp': 'a floor lamp with a fabric shade', plant: 'a tall plant in a pot', pouf: 'a round pouf', rug: 'a rug', 'dining-round': 'a round dining table with chairs', pendant: 'a pendant lamp',
  hutch: 'a dresser with open shelves of plates and cups', fridge: 'a fridge', counter: 'kitchen cabinets with a worktop', cart: 'a small kitchen island cart with stools', 'shoe-cabinet': 'a low shoe cabinet',
  bench: 'a small bench', bed: 'a bed', nightstand: 'a nightstand with a table lamp', wardrobe: 'a wardrobe', vanity: 'a washbasin on a vanity with a mirror', shower: 'a glass shower', boxes: 'a stack of moving boxes', washer: 'a washing machine and a drying rack',
};
const DECOR_WORDS = { frames: 'a few small framed vintage prints in cream mats (botanical drawings, a little landscape, a bird; real pictures, not plain coloured squares)', shelf: 'a small wall shelf with books and a trailing plant', sconce: 'a small wall lamp', clock: 'a round wall clock', mirror: 'a round mirror' };
export const LEAD = 'Turn this rough 3D layout render into a real photograph of a lived-in home, keeping its layout exactly: the same camera position, height and lens, the same perspective, the same walls, doors, openings and windows, and every piece of furniture, lamp and object in the same place, size and shape. Plain wall areas stay walls: no added doors, windows or openings, and nothing is duplicated.';
export const FROM_REFERENCE = 'The second picture is another photograph of this same home, taken from a different place: everything that appears in both must look exactly the same as in that photograph, with the same colours, materials and shapes. Take only the look of things from it; where things are, the camera and the composition come only from the first picture.';
const TAIL = 'A natural interior photograph, believable and not staged. No people, no text, no letters, no logos.';

const squash = value => String(value || '').replace(/\s+/g, '');
// The set's own line for a thing: the one it is tied to, else the one named exactly like it, else the longest name it starts with.
export function propFor(set, name, tied) {
  const props = set.props || [], key = squash(name);
  if (tied) { const hit = props.find(row => row.name === tied); if (hit) return hit; }
  return props.find(row => squash(row.name) === key) || props.filter(row => row.name && key.startsWith(squash(row.name))).sort((a, b) => b.name.length - a.name.length)[0] || null;
}

// The walls a line of sight cannot pass: every room edge, less its open openings.
function blockers(set) { const out = [];
  for (const room of set.rooms) { const [x, z, w, d] = room.rect; for (const e of [[x, z, x + w, z], [x, z + d, x + w, z + d], [x, z, x, z + d], [x + w, z, x + w, z + d]]) out.push(e); }
  const holes = set.openings.filter(row => row.kind === 'open' || row.open === true).map(row => row.wall); // (a door standing open is seen through)
  return out.flatMap(e => { const vertical = e[0] === e[2]; let parts = [[vertical ? e[1] : e[0], vertical ? e[3] : e[2]]];
    for (const h of holes) { if (vertical !== (h[0] === h[2]) || (vertical ? Math.abs(h[0] - e[0]) : Math.abs(h[1] - e[1])) > .01) continue; const lo = vertical ? Math.min(h[1], h[3]) : Math.min(h[0], h[2]), hi = vertical ? Math.max(h[1], h[3]) : Math.max(h[0], h[2]);
      parts = parts.flatMap(([a, b]) => b <= lo || a >= hi ? [[a, b]] : [[a, lo], [hi, b]].filter(([p, q]) => q - p > .02)); }
    return parts.map(([a, b]) => vertical ? [e[0], a, e[0], b] : [a, e[1], b, e[1]]); }); }
const crosses = (p, q, [a, b, c, d]) => { const r = [q[0] - p[0], q[1] - p[1]], s = [c - a, d - b], den = r[0] * s[1] - r[1] * s[0]; if (Math.abs(den) < 1e-9) return false;
  const t = ((a - p[0]) * s[1] - (b - p[1]) * s[0]) / den, u = ((a - p[0]) * r[1] - (b - p[1]) * r[0]) / den; return t > .02 && t < .98 && u > .001 && u < .999; };

// Where a point is for a camera: its angle from the line of sight (negative is left) and its distance; null when out of view.
export function seen(camera, point, walls, margin = 6) {
  const dx = camera.look[0] - camera.at[0], dz = camera.look[1] - camera.at[1], vx = point[0] - camera.at[0], vz = point[1] - camera.at[1], dist = Math.hypot(vx, vz);
  if (dist < .3) return null; const angle = Math.atan2(dx * vz - dz * vx, dx * vx + dz * vz) * 180 / Math.PI;
  if (Math.abs(angle) > (camera.fov || 70) / 2 + margin) return null;
  if (walls.some(wall => crosses(camera.at, point, wall))) return null;
  return { angle, dist };
}
// Which side of a piece the camera sees: its front, its back or its side (a sofa seen from behind shows only its back).
const FRONT = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0], NE: [.71, -.71], NW: [-.71, -.71], SE: [.71, .71], SW: [-.71, .71] };
export const facing = (camera, row) => { const [x, z, w, d] = row.rect, f = FRONT[row.face]; if (!f) return ''; const vx = x + w / 2 - camera.at[0], vz = z + d / 2 - camera.at[1], len = Math.hypot(vx, vz) || 1, dot = (f[0] * vx + f[1] * vz) / len;
  if (dot > .45) return ', seen from behind (its back is toward the camera)'; if (dot < -.45) return ', seen from the front';
  // From the side, which way its front points in the picture, and whether a little of its back or of its front shows: told only
  // "from its side", a sofa seen from behind its arm was painted facing the camera (the spot inside the bathroom door).
  const dx = camera.look[0] - camera.at[0], dz = camera.look[1] - camera.at[1], toward = dx * f[1] - dz * f[0] < 0 ? 'left' : 'right';
  return `, seen from its side: its front faces the ${toward} of the picture${dot > .12 ? ', turned a little away from the camera, so its back shows more than its front' : dot < -.12 ? ', turned a little toward the camera' : ''}`; };
const placeWords = ({ angle, dist }, fov) => `${angle < -fov / 6 ? 'On the left' : angle > fov / 6 ? 'On the right' : 'In the middle'}${dist < 2 ? ', close to the camera' : dist > 5.5 ? ', far away' : ''}`;

export function cameraPrompt(set, camera, { fromReference = false } = {}) {
  const walls = blockers(set), fov = camera.fov || 70, found = [];
  for (const row of set.furniture) { const [x, z, w, d] = row.rect, corners = [[x + w / 2, z + d / 2], [x + .1, z + .1], [x + w - .1, z + .1], [x + .1, z + d - .1], [x + w - .1, z + d - .1]];
    // Only a piece that is really in the picture is named. One whose every corner lies outside the lens was named before when a corner
    // fell within the 6° spare margin, and was painted large (a sofa beside the camera, at the spot between the bathroom door and the
    // sofa); one whose middle is outside but a corner inside is named as cut off by the edge of the picture.
    const inside = corners.map(point => seen(camera, point, walls, 0)).filter(Boolean); if (!inside.length) continue;
    const middle = seen(camera, corners[0], walls, 0), view = middle || inside.sort((a, b) => Math.abs(a.angle) - Math.abs(b.angle))[0];
    const prop = propFor(set, row.name, row.prop), kind = FURNITURE_TYPES[row.type] || {};
    found.push({ view, ...(middle ? {} : { edge: view.angle < 0 ? 'left' : 'right' }), text: (middle ? '' : 'only partly in the picture, cut off by the frame: ') + (prop?.text || TYPE_WORDS[row.type] || row.name) + (kind.face && row.face ? facing(camera, row) : ''), key: prop ? 'p:' + prop.name : 'f:' + row.id, low: kind.flat }); }
  for (const w of set.windows) { const mid = [(w.wall[0] + w.wall[2]) / 2, (w.wall[1] + w.wall[3]) / 2], view = seen(camera, mid, walls.filter(wall => !onWall(wall, w.wall)));
    if (view) { const curtains = w.curtains ? propFor(set, '커튼')?.text || 'curtains' : ''; found.push({ view, text: `a window${w.sill > .5 ? '' : ' down to the floor'} showing the outside${curtains ? ', with ' + curtains : ''}`, key: 'w:' + w.id }); } }
  for (const o of set.openings.filter(row => row.kind !== 'open')) { const mid = [(o.wall[0] + o.wall[2]) / 2, (o.wall[1] + o.wall[3]) / 2], view = seen(camera, mid, walls.filter(wall => !onWall(wall, o.wall)));
    if (view) { const prop = propFor(set, o.name), lock = o.between?.includes('out'); found.push({ view, text: prop?.text || (o.kind === 'slide' ? 'a frosted-glass sliding door' : lock ? 'the front door with a digital door lock' : o.open ? 'a wooden door standing wide open' : 'a closed wooden door'), key: 'o:' + o.id }); } }
  for (const dc of set.decor || []) { const mid = dc.from !== undefined ? (dc.from + dc.to) / 2 : dc.z ?? 0, at = dc.wall === 'x' ? [dc.at + (dc.side || 1) * .1, mid] : [mid, dc.at + (dc.side || 1) * .1], view = seen(camera, at, walls);
    if (view) found.push({ view, text: DECOR_WORDS[dc.type] + ' on the wall', key: 'd:' + dc.id }); }
  // One line per thing (a thing in two pieces, like a kitchen in two runs, is named once, where it is nearest the middle).
  const once = new Map(); for (const row of found) { const had = once.get(row.key); if (!had || Math.abs(row.view.angle) < Math.abs(had.view.angle)) once.set(row.key, row); }
  // (The door a spot looks out through is told once, as the doorway around the picture, not also as a thing on one side.)
  const outThrough = set.openings.find(o => o.open && o.kind === 'door' && Math.hypot((o.wall[0] + o.wall[2]) / 2 - camera.at[0], (o.wall[1] + o.wall[3]) / 2 - camera.at[1]) < 1.8);
  const rows = [...once.values()].filter(row => !(outThrough && row.key === 'o:' + outThrough.id)).sort((a, b) => a.view.angle - b.view.angle);
  const lines = rows.map(row => `${row.edge ? `At the ${row.edge} edge` : placeWords(row.view, fov)}: ${row.text}.`);
  // A spot just behind a door standing open, looking out through it: the doorway frames the picture (the first cut seen from inside
  // the bathroom, Leo stepping out — from in front of the door, nothing said he came out of it).
  const through = set.openings.find(o => o.open && o.kind === 'door' && (() => { const mid = [(o.wall[0] + o.wall[2]) / 2, (o.wall[1] + o.wall[3]) / 2], dx = mid[0] - camera.at[0], dz = mid[1] - camera.at[1], far = Math.hypot(dx, dz);
    const lx = camera.look[0] - camera.at[0], lz = camera.look[1] - camera.at[1], n = Math.hypot(lx, lz) || 1; return far < 1.8 && (dx * lx + dz * lz) / (far * n || 1) > 0.8; })());
  const doorway = through ? `The camera stands just inside the room, behind a wooden door standing wide open, and looks out through its doorway: the dark door frame stands up both sides of the picture close to the camera, the open door at one side, and the rest is seen beyond it.` : '';
  return [LEAD, doorway, `In this picture: ${lines.join(' ') || 'an empty corner of the room.'}`, camera.note ? camera.note : '', set.style ? 'Style and mood: ' + set.style : '', TAIL, fromReference ? FROM_REFERENCE : ''].filter(Boolean).join(' ');
}
const onWall = (wall, seg) => { const vertical = wall[0] === wall[2]; if (vertical !== (seg[0] === seg[2])) return false;
  if (vertical) return Math.abs(wall[0] - seg[0]) < .01 && Math.min(seg[1], seg[3]) >= Math.min(wall[1], wall[3]) - .01 && Math.max(seg[1], seg[3]) <= Math.max(wall[1], wall[3]) + .01;
  return Math.abs(wall[1] - seg[1]) < .01 && Math.min(seg[0], seg[2]) >= Math.min(wall[0], wall[2]) - .01 && Math.max(seg[0], seg[2]) <= Math.max(wall[0], wall[2]) + .01; };

// A walk from one spot to another, as one continuous shot: how far the camera goes and which way, how much it turns, and
// how long that takes at an easy walking pace. A turn of more than about a right angle is where a shot made between two
// pictures starts to invent the room in between; such a walk is better broken at a spot in the middle.
export const WALK_TURN_LIMIT = 75;
export function walkPlan(set, from, to) {
  const unit = c => { const dx = c.look[0] - c.at[0], dz = c.look[1] - c.at[1], n = Math.hypot(dx, dz) || 1; return [dx / n, dz / n]; };
  const a = unit(from), b = unit(to), move = [to.at[0] - from.at[0], to.at[1] - from.at[1]], dist = Math.hypot(...move);
  const turn = Math.atan2(a[0] * b[1] - a[1] * b[0], a[0] * b[0] + a[1] * b[1]) * 180 / Math.PI, ahead = move[0] * a[0] + move[1] * a[1], aside = a[0] * move[1] - a[1] * move[0];
  const seconds = Math.max(5, Math.min(10, Math.round(4 + dist * .6 + Math.abs(turn) / 45)));
  const steps = dist < .4 ? 'stays where it stands' : `${dist < 1.5 ? 'takes a couple of slow steps' : dist < 3.5 ? 'walks slowly a few steps' : 'walks slowly across the room'} ${Math.abs(aside) > Math.abs(ahead) * 1.3 ? `sideways to the ${aside > 0 ? 'right' : 'left'}` : ahead >= 0 ? 'forward' : 'backward'}`;
  const turning = Math.abs(turn) < 12 ? 'keeps looking the same way' : `${Math.abs(turn) < 40 ? 'turns a little' : Math.abs(turn) < 80 ? 'turns' : 'turns a long way'} to the ${turn > 0 ? 'right' : 'left'}`;
  const text = [`One continuous handheld-steady shot at eye level, no cuts, from the first picture to the second: the camera ${steps} and ${turning}, at one slow, even walking pace from start to end, without speeding up, and ends exactly on the view of the second picture.`,
    'Every piece of furniture, every cushion, throw, book and lamp, the walls, doors and windows stay exactly the same and in the same places throughout; nothing appears, disappears or changes. No people.', set.style ? 'The place: ' + set.style : ''].filter(Boolean).join(' ');
  return { text, seconds, turn: Math.round(turn), dist: Math.round(dist * 10) / 10, tooFar: Math.abs(turn) > WALK_TURN_LIMIT };
}
