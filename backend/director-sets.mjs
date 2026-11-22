// Sets: the places a long piece is shot in, built once and kept. A set is a floor plan in metres — its rooms, the doors,
// openings and windows in their walls, the furniture and what hangs on the walls, the spots a camera stands on — with what
// the story needs of it (its conditions), the things that must look the same in every picture (its props, one line each)
// and how it is dressed (its style). From the plan the page builds a rough 3D model and photographs it from every camera
// spot; those rough pictures are kept here, one per spot, and are what the set's real pictures are painted from.
import { mkdir, open, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { cameraPrompt, walkPlan } from './director-sets-prompt.mjs';

const ID = /^[A-Za-z0-9_-]{8,80}$/, KEY = /^[A-Za-z0-9_-]{1,40}$/;
const fail = (statusCode, message, code) => Object.assign(new Error(message), { statusCode, ...(code ? { code } : {}) });
const plain = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const words = (value, max = 400) => typeof value === 'string' ? value.replace(/\r\n/g, '\n').slice(0, max) : '';
const stamp = () => new Date().toISOString();
// Lengths are metres, kept to the centimetre; a plan is at most 60 m across.
const metres = (value, min = 0, max = 60, fallback = 0) => { const n = Number(value); return Number.isFinite(n) ? Math.round(Math.min(max, Math.max(min, n)) * 100) / 100 : fallback; };
const rect = value => { const [x, z, w, d] = Array.isArray(value) ? value : []; return [metres(x), metres(z), metres(w, .05, 60, 1), metres(d, .05, 60, 1)]; };
const segment = value => { const [a, b, c, e] = Array.isArray(value) ? value : []; return [metres(a), metres(b), metres(c), metres(e)]; };
const point = value => { const [x, z] = Array.isArray(value) ? value : []; return [metres(x), metres(z)]; };

export const SET_LIMITS = { sets: 200, rooms: 40, openings: 80, windows: 40, furniture: 300, decor: 80, cameras: 40, conditions: 30, props: 60, zones: 8 };
export const FACES = ['N', 'E', 'S', 'W', 'NE', 'NW', 'SE', 'SW'];
export const OPENING_KINDS = ['door', 'open', 'slide'];
export const FLOORS = ['wood', 'tile'];
// What can stand in a set: its kind, its name and the size it comes in (w along its front, d deep, h high).
export const FURNITURE_TYPES = {
  sofa: { name: '소파', w: 2.4, d: .95, h: .85, face: true }, armchair: { name: '암체어', w: .85, d: .85, h: .85, face: true },
  'tv-unit': { name: 'TV장', w: 1.8, d: .45, h: .55, face: true }, 'coffee-table': { name: '커피 테이블', w: .9, d: .9, h: .42, round: true },
  bookshelf: { name: '책장', w: 2, d: .35, h: 2.1, face: true }, 'floor-lamp': { name: '플로어 스탠드', w: .3, d: .3, h: 1.6, lamp: true },
  plant: { name: '화분', w: .45, d: .45, h: 1.5 }, pouf: { name: '푸프', w: .5, d: .5, h: .4, round: true }, rug: { name: '러그', w: 2.4, d: 1.8, h: .01, flat: true },
  'dining-round': { name: '원형 식탁', w: 1.1, d: 1.1, h: .74, round: true }, pendant: { name: '펜던트 조명', w: .3, d: .3, h: 0, hangs: true, lamp: true },
  hutch: { name: '그릇장', w: 1.6, d: .4, h: 1.9, face: true }, fridge: { name: '냉장고', w: .6, d: .7, h: 1.85, face: true },
  counter: { name: '주방 조리대', w: 2.4, d: .6, h: .9, face: true }, cart: { name: '아일랜드 카트', w: 1.1, d: .55, h: .9 },
  'shoe-cabinet': { name: '신발장', w: 1.8, d: .38, h: 1.1, face: true }, bench: { name: '벤치', w: .9, d: .45, h: .45 },
  bed: { name: '침대', w: 1.6, d: 2, h: .5, face: true }, nightstand: { name: '협탁', w: .45, d: .45, h: .55, lamp: true },
  wardrobe: { name: '옷장', w: 2, d: .6, h: 2.1, face: true }, vanity: { name: '세면대', w: .9, d: .5, h: .85 }, shower: { name: '샤워부스', w: .95, d: 1, h: 2 },
  boxes: { name: '박스 더미', w: 1.4, d: 1, h: 1.5 }, washer: { name: '세탁기', w: .65, d: 1.8, h: 1 },
};
export const DECOR_TYPES = ['frames', 'shelf', 'sconce', 'clock', 'mirror'];

// A plan cleaned: what does not fit is dropped rather than refused, so a half-made plan still saves. Every part keeps an
// id of its own (the page selects by it and a check points at it).
const keyed = (rows, max, clean) => { const seen = new Set(); return (Array.isArray(rows) ? rows : []).filter(plain).slice(0, max).map(row => {
  const id = KEY.test(row.id || '') && !seen.has(row.id) ? row.id : 'k' + randomUUID().slice(0, 8); seen.add(id); return { id, ...clean(row) }; }); };
export function cleanSet(input = {}, was = {}) {
  const value = plain(input) ? input : {};
  const rooms = keyed(value.rooms, SET_LIMITS.rooms, row => ({ name: words(row.name, 40).trim(), rect: rect(row.rect), floor: FLOORS.includes(row.floor) ? row.floor : 'wood',
    ...(Array.isArray(row.zones) && row.zones.length ? { zones: row.zones.filter(plain).slice(0, SET_LIMITS.zones).map(zone => ({ name: words(zone.name, 30).trim(), at: point(zone.at) })).filter(zone => zone.name) } : {}),
    ...(Number.isFinite(Number(row.labelAt)) ? { labelAt: metres(row.labelAt, 0, 60) } : {}) }));
  const openings = keyed(value.openings, SET_LIMITS.openings, row => ({ kind: OPENING_KINDS.includes(row.kind) ? row.kind : 'door', wall: segment(row.wall), name: words(row.name, 40).trim(), ...(row.open === true && row.kind !== 'open' ? { open: true } : {}),
    ...(Array.isArray(row.between) ? { between: row.between.slice(0, 2).map(side => words(side, 40)) } : {}) }));
  const windows = keyed(value.windows, SET_LIMITS.windows, row => ({ wall: segment(row.wall), name: words(row.name, 40).trim(), ...(row.sill !== undefined ? { sill: metres(row.sill, 0, 2) } : {}), ...(row.curtains === true ? { curtains: true } : {}) }));
  const furniture = keyed(value.furniture, SET_LIMITS.furniture, row => { const type = FURNITURE_TYPES[row.type] ? row.type : 'boxes', kind = FURNITURE_TYPES[type];
    return { type, name: words(row.name, 40).trim() || kind.name, rect: rect(row.rect), h: metres(row.h ?? kind.h, 0, 3), ...(FACES.includes(row.face) ? { face: row.face } : {}),
      ...(kind.round || row.round === true ? { round: true } : {}), ...(kind.hangs ? { y: metres(row.y ?? 1.6, .5, 3), size: metres(row.size ?? .45, .1, 1.5) } : {}),
      ...(type === 'counter' && row.shelves === true ? { shelves: true } : {}), ...(words(row.prop, 40).trim() ? { prop: words(row.prop, 40).trim() } : {}), ...(row.nolabel === true ? { nolabel: true } : {}), ...(words(row.label, 20).trim() ? { label: words(row.label, 20).trim() } : {}) }; });
  const decor = keyed(value.decor, SET_LIMITS.decor, row => ({ type: DECOR_TYPES.includes(row.type) ? row.type : 'frames', wall: row.wall === 'z' ? 'z' : 'x', at: metres(row.at), side: Number(row.side) < 0 ? -1 : 1,
    ...(row.from !== undefined ? { from: metres(row.from), to: metres(row.to) } : {}), ...(row.z !== undefined ? { z: metres(row.z) } : {}),
    y: Array.isArray(row.y) ? [metres(row.y[0], 0, 3), metres(row.y[1], 0, 3)] : metres(row.y, 0, 3, 1.5) }));
  const usedCams = new Set(); const cameras = (Array.isArray(value.cameras) ? value.cameras : []).filter(plain).slice(0, SET_LIMITS.cameras).map(row => {
    let id = Number.isInteger(row.id) && row.id > 0 && row.id < 1000 && !usedCams.has(row.id) ? row.id : 0; if (!id) { id = 1; while (usedCams.has(id)) id++; } usedCams.add(id);
    return { id, name: words(row.name, 60).trim(), at: point(row.at), look: point(row.look), fov: metres(row.fov, 30, 110, 70), ...(row.height !== undefined ? { height: metres(row.height, .3, 2.4) } : {}), for: words(row.for, 200).trim(), ...(words(row.note, 600).trim() ? { note: words(row.note, 600).trim() } : {}) }; });
  const props = keyed(value.props, SET_LIMITS.props, row => ({ name: words(row.name, 40).trim(), text: words(row.text, 400).trim() })).filter(row => row.name || row.text);
  const neighbor = (Array.isArray(value.walls?.neighbor) ? value.walls.neighbor : []).slice(0, 12).map(segment);
  return { name: words(value.name ?? was.name, 80).trim() || '새 세트', about: words(value.about ?? was.about, 600).trim(), units: 'm', ceiling: metres(value.ceiling ?? was.ceiling ?? 2.4, 2, 4, 2.4),
    ...(value.cove === false ? { cove: false } : {}), rooms, openings, windows, walls: { neighbor, note: words(value.walls?.note, 200).trim() }, furniture, decor, cameras,
    conditions: (Array.isArray(value.conditions) ? value.conditions : []).map(row => words(row, 200).trim()).filter(Boolean).slice(0, SET_LIMITS.conditions),
    props, style: words(value.style ?? was.style, 2000).trim(), accepted: (Array.isArray(value.accepted) ? value.accepted : []).map(row => words(row, 200)).filter(Boolean).slice(0, 100), hero: cameras.some(camera => camera.id === value.hero) ? value.hero : (cameras[0]?.id ?? null) };
}

// --- checks ---------------------------------------------------------------
// What a plan gets wrong before anything is built from it: a piece pushed into a wall (the wall is 12 cm thick and swallows
// what is put against its centre line), two pieces in one place, two lamps doing one job side by side, a piece in front of a
// door, a camera outside the home or inside a piece, a piece standing outside every room.
const WALL = .06, overlap = (a, b) => Math.max(0, Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]));
const inside = (r, [x, z], pad = 0) => x >= r[0] - pad && x <= r[0] + r[2] + pad && z >= r[1] - pad && z <= r[1] + r[3] + pad;
const centre = r => [r[0] + r[2] / 2, r[1] + r[3] / 2];
// '와' after a vowel, '과' after a consonant (Korean), so a check reads as it is spoken.
const andOf = name => { const code = String(name).trim().charCodeAt(String(name).trim().length - 1) - 0xAC00; return name + (code >= 0 && code < 11172 && code % 28 ? '과' : '와'); };
export function checkSet(set) {
  const issues = [], accepted = new Set(set.accepted || []), add = (kind, ids, text) => { const key = kind + ':' + [...ids].sort().join('+'); issues.push({ key, kind, ids, text, ...(accepted.has(key) ? { accepted: true } : {}) }); };
  const solid = set.furniture.filter(row => !FURNITURE_TYPES[row.type]?.flat && !FURNITURE_TYPES[row.type]?.hangs);
  const edges = []; for (const room of set.rooms) { const [x, z, w, d] = room.rect; edges.push({ v: false, at: z, lo: x, hi: x + w }, { v: false, at: z + d, lo: x, hi: x + w }, { v: true, at: x, lo: z, hi: z + d }, { v: true, at: x + w, lo: z, hi: z + d }); }
  for (const row of solid) { const [x, z, w, d] = row.rect;
    const buried = edges.some(edge => { const lo = edge.v ? z : x, hi = edge.v ? z + d : x + w, near = edge.v ? x : z, far = edge.v ? x + w : z + d;
      return Math.min(hi, edge.hi) - Math.max(lo, edge.lo) > .05 && near < edge.at + WALL - .005 && far > edge.at - WALL + .005; });
    if (buried) add('buried', [row.id], `${row.name}: 벽 속(벽 두께 12cm)에 묻혀요. 벽 중심선에서 6cm 이상 띄워 주세요.`);
    if (!set.rooms.some(room => inside(room.rect, centre(row.rect)))) add('outside', [row.id], `${row.name}: 어느 방에도 들어 있지 않아요.`); }
  for (let i = 0; i < solid.length; i++) for (let j = i + 1; j < solid.length; j++) if (overlap(solid[i].rect, solid[j].rect) > .02) add('overlap', [solid[i].id, solid[j].id], `${andOf(solid[i].name)} ${solid[j].name}: 같은 자리에 겹쳐 있어요.`);
  const lamps = [...set.furniture.filter(row => FURNITURE_TYPES[row.type]?.lamp && row.type !== 'pendant').map(row => ({ id: row.id, name: row.name, at: centre(row.rect) })),
    ...set.decor.filter(row => row.type === 'sconce').map(row => ({ id: row.id, name: '벽등', at: row.wall === 'x' ? [row.at, row.z ?? 0] : [row.z ?? 0, row.at] }))];
  for (let i = 0; i < lamps.length; i++) for (let j = i + 1; j < lamps.length; j++) if (Math.hypot(lamps[i].at[0] - lamps[j].at[0], lamps[i].at[1] - lamps[j].at[1]) < .7)
    add('lamps', [lamps[i].id, lamps[j].id], `${andOf(lamps[i].name)} ${lamps[j].name}: 조명 두 개가 바로 옆에 붙어 같은 일을 해요. 하나를 빼거나 옮겨 주세요.`);
  for (const door of set.openings.filter(row => row.kind !== 'open')) { const [a, b, c, e] = door.wall, vertical = a === c;
    const zone = vertical ? [a - .8, Math.min(b, e), 1.6, Math.abs(e - b)] : [Math.min(a, c), b - .8, Math.abs(c - a), 1.6];
    for (const row of solid) if (overlap(zone, row.rect) > .03) add('door', [row.id, door.id], `${row.name}: ${door.name || '문'} 앞을 막아요.`); }
  for (const camera of set.cameras) { if (!set.rooms.some(room => inside(room.rect, camera.at))) add('camera', [`cam${camera.id}`], `카메라 ${camera.id}: 집 밖에 서 있어요.`);
    const hit = solid.find(row => row.h > .5 && inside(row.rect, camera.at)); if (hit) add('camera', [`cam${camera.id}`, hit.id], `카메라 ${camera.id}: ${hit.name} 안에 서 있어요.`); }
  return issues;
}

// What a rough picture shows: the shape of the place and where things stand, not their names or the words around them.
// A change of anything else leaves the pictures taken before it as good as new.
export const layoutKey = set => JSON.stringify([set.ceiling, set.cove, set.rooms.map(({ name, labelAt, zones, ...row }) => row), set.openings.map(({ name, ...row }) => row), set.windows.map(({ name, ...row }) => row),
  set.walls?.neighbor, set.furniture.map(({ name, label, nolabel, prop, ...row }) => row), set.decor]);
// Where one camera stands and looks: its rough picture goes old when the place changes or when it moves, not when another spot is
// added or moved (a tenth spot made the other nine "taken before the last change").
export const camKey = camera => JSON.stringify([camera?.at || null, camera?.look || null, camera?.fov ?? null, camera?.height ?? null]);
export const shotOld = (set, cameraId) => { const shot = set.shots?.[cameraId], camera = set.cameras.find(row => row.id === Number(cameraId)); return !shot || (shot.layout || 0) < (set.layout || 1) || Boolean(shot.cam && camera && shot.cam !== camKey(camera)); };
const summary = set => ({ id: set.id, name: set.name, about: set.about, rooms: set.rooms.length, furniture: set.furniture.length, cameras: set.cameras.length, shots: Object.keys(set.shots || {}).length, hero: set.hero, updatedAt: set.updatedAt });

export async function createDirectorSets({ directory }) {
  const root = join(directory, 'sets'), trashRoot = join(directory, 'sets-trash'), shotRoot = join(directory, 'sets-shots');
  await mkdir(root, { recursive: true }); await mkdir(trashRoot, { recursive: true }); await mkdir(shotRoot, { recursive: true });
  const sets = new Map();
  for (const name of await readdir(root)) { if (!name.endsWith('.json')) continue; try { const set = JSON.parse(await readFile(join(root, name), 'utf8')); if (ID.test(set.id || '')) sets.set(set.id, set); } catch { /* a broken file is left alone */ } }
  let queue = Promise.resolve(); const serial = work => { const next = queue.then(work, work); queue = next.catch(() => {}); return next; };
  const write = async (folder, set) => { const file = join(folder, set.id + '.json'), temp = file + '.' + randomUUID().slice(0, 6) + '.tmp'; await writeFile(temp, JSON.stringify(set, null, 1)); await rename(temp, file); };
  const owned = id => { const set = ID.test(id || '') && sets.get(id); if (!set) throw fail(404, 'This set does not exist.'); return set; };
  const view = set => ({ ...set, checks: checkSet(set), types: FURNITURE_TYPES });
  const create = body => serial(async () => { if (sets.size >= SET_LIMITS.sets) throw fail(409, 'There are as many sets as can be kept.');
    const at = stamp(), set = { schemaVersion: 1, id: randomUUID(), createdAt: at, updatedAt: at, revision: 1, layout: 1, shots: {}, ...cleanSet(plain(body?.set) ? body.set : { name: body?.name }) };
    await write(root, set); sets.set(set.id, set); return view(set); });
  // A change is the whole plan, held against the revision it was made from: a page that is behind is told, not overwritten.
  const change = (id, body) => serial(async () => { const was = owned(id); if (!plain(body?.set)) throw fail(400, 'Give the set.');
    if (Number.isInteger(body.revision) && body.revision !== was.revision) throw fail(409, 'The set was changed elsewhere. Open it again.', 'stale');
    const next = { ...was, ...cleanSet(body.set, was), updatedAt: stamp(), revision: was.revision + 1 }; next.layout = layoutKey(next) === layoutKey(was) ? (was.layout || 1) : (was.layout || 1) + 1; await write(root, next); sets.set(id, next); return view(next); });
  const remove = id => serial(async () => { const set = owned(id); set.trashedAt = stamp(); await write(trashRoot, set); await rm(join(root, id + '.json'), { force: true }); sets.delete(id); return { trashed: true }; });
  // A rough picture taken from a camera spot: a PNG, kept with the plan revision it was taken from (a later change shows it is old).
  const keepShot = (id, cameraId, body) => serial(async () => { const set = owned(id), camera = set.cameras.find(row => row.id === cameraId); if (!camera) throw fail(404, 'This camera spot does not exist.');
    const match = typeof body?.dataUrl === 'string' && body.dataUrl.match(/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/); if (!match) throw fail(400, 'Give the picture as a PNG data URL.');
    const bytes = Buffer.from(match[1], 'base64'); if (bytes.length > 12e6) throw fail(413, 'The picture is too large.');
    await mkdir(join(shotRoot, id), { recursive: true }); await writeFile(join(shotRoot, id, `cam${cameraId}.png`), bytes);
    const next = { ...set, shots: { ...(set.shots || {}), [cameraId]: { at: stamp(), revision: set.revision, layout: set.layout || 1, cam: camKey(set.cameras.find(row => row.id === Number(cameraId))), bytes: bytes.length } } }; await write(root, next); sets.set(id, next); return { shot: next.shots[cameraId] }; });
  const openShot = async (id, cameraId) => { const set = owned(id); if (!set.shots?.[cameraId]) throw fail(404, 'No picture was taken from this spot yet.');
    return { handle: await open(join(shotRoot, id, `cam${cameraId}.png`), 'r'), mime: 'image/png', cacheKey: `${id}-${cameraId}-${set.shots[cameraId].at}` }; };

  const shotBytes = (id, cameraId) => { const set = owned(id); if (!set.shots?.[cameraId]) throw fail(409, `Take the rough picture of spot ${cameraId} first.`, 'no_shot');
    if (shotOld(set, cameraId)) throw fail(409, `The rough picture of spot ${cameraId} is older than the plan. Take it again first.`, 'old_shot');
    return readFile(join(shotRoot, id, `cam${cameraId}.png`)); };
  // What the painting of a spot is: the canvas it is made on, its cards and the plan revision its rough picture was taken at.
  const notePaint = (id, change) => serial(async () => { const set = owned(id), next = { ...set, paint: { ...(set.paint || {}) } }; change(next); await write(root, next); sets.set(id, next); return next; });
  const prompts = set => Object.fromEntries(set.cameras.map(camera => [camera.id, cameraPrompt(set, camera, { fromReference: camera.id !== set.hero })]));

  async function handle({ method, path, body = {} }) {
    const words_ = path.match(/^\/api\/canvas\/sets\/([A-Za-z0-9_-]+)\/prompts$/); if (words_) { if (method !== 'GET') throw fail(405, 'Use GET.'); const set = owned(words_[1]), walks = {}; for (const one of set.cameras) for (const two of set.cameras) if (one.id !== two.id) { const { text, ...plan } = walkPlan(set, one, two); walks[`${one.id}-${two.id}`] = plan; } return { data: { prompts: prompts(set), walks } }; }
    const shot = path.match(/^\/api\/canvas\/sets\/([A-Za-z0-9_-]+)\/shots\/([0-9]{1,3})$/);
    if (shot) { const cameraId = Number(shot[2]); if (['GET', 'HEAD'].includes(method)) return { file: await openShot(shot[1], cameraId) }; if (method === 'POST') return { data: await keepShot(shot[1], cameraId, body) }; throw fail(405, 'Use GET or POST.'); }
    const match = path.match(/^\/api\/canvas\/sets(?:\/([A-Za-z0-9_-]+))?$/); if (!match) return null;
    const [, id] = match;
    if (!id && method === 'GET') return { data: { items: [...sets.values()].map(summary).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)), types: FURNITURE_TYPES } };
    if (!id && method === 'POST') return { status: 201, data: await create(body) };
    if (id && method === 'GET') return { data: view(owned(id)) };
    if (id && method === 'POST') return { data: await change(id, body) };
    if (id && method === 'DELETE') return { data: await remove(id) };
    throw fail(405, 'This is not something a set does.');
  }
  return { handle, get: id => owned(id), list: () => [...sets.values()].map(summary), shotBytes, notePaint, prompts };
}
