// Set studio "make it real" on the server, so the screen, Canvas AI and MCP clients share one path.
// A take's camera is filmed by Blender as the blocking reference (wide: the empty set with a gray
// pillar where the stand-in is; close: the empty set, plus a still of the whole room as a map), the
// character pictures are added, and FastH3 omni-reference draws the person from scratch.
// What the tests showed (Set studio phase 1, 2026-11-27/28) and why the steps are as they are:
// - one reference video at 832x544 keeps a 32 GB card at ~17 s per step; 1080p took 33 minutes and
//   two reference videos overflowed memory;
// - the marker must be a plain gray shape carrying only position and size (colours leak onto skin,
//   body shapes are copied into the body);
// - the prompt describes only what is in frame (describing thighs or briefs pulls the camera back);
// - a close camera carries the path itself, and a pillar there hides the framing, so close-ups use
//   the empty set and the room map (test F);
// - models are released before each generation, otherwise a second run slows down step by step.
import {mkdir, readFile, writeFile, rm, mkdtemp, rename} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID, randomInt} from 'node:crypto';
import {takeFrames} from './blender-actors.mjs';
import {nativeLines, speechRule} from './director-canvas-frames.mjs';
import {stat} from 'node:fs/promises';

const RECIPE = 'fasth3-omni';
const fail = (status, message, code) => Object.assign(new Error(message), {statusCode: status, ...(code ? {code} : {})});
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const roleOf = p => [p?.role, ...(p?.roles || [])].join(' ');
const FINAL = ['complete', 'completed', 'failed', 'error', 'interrupted', 'canceled', 'cancelled', 'missing'];

// The default direction for one actor. "acting" adds a second reference video (warned in the UI).
// The walk, the turn and the sit run into each other: told to turn "in front of the seat" the person walked
// up, stood square and only then turned; people start turning as they arrive (user, 2026-11-29).
const FLOW = ' He is exactly where the pillar is, at the same moments, ending seated where it ends. As he reaches the seat he is already turning round to sit, lowering himself onto it in one flowing movement: he never stops and stands still before turning, and never stands square to the seat first.';
// This shot's walk in words, from the guide (walk-<camera>.json: where he comes in, which way he walks, which
// way he faces seated, when he is seated). Told only "as he reaches the seat" and "slowing down", he lagged the
// pillar by two seconds and stood before sitting (2026-11-29).
export function walkWords(walk) {
  if (!walk) return FLOW;
  const enter = walk.enterSeen === false ? 'from beyond the ' + (walk.enter === 'left' ? 'left' : 'right') + ' edge of the frame' : walk.enter === 'middle' ? 'from the middle of the frame' : 'from the ' + walk.enter + ' of the frame';
  const way = walk.way === 'away' ? 'away from the camera, his back to us at first' : walk.way === 'toward' ? 'toward the camera' : 'across the room';
  const seat = walk.seat === 'middle' ? 'in the middle of the frame' : 'on the ' + walk.seat + ' of the frame';
  const face = walk.facing === 'camera' ? ', facing the camera' : walk.facing === 'away' ? ', his back to the camera' : walk.facing === 'side' ? ', seen from the side' : '';
  const turn = walk.facing === 'camera' && walk.way !== 'toward' ? ' turning round toward the camera as he goes,' : '';
  // Set facts from the guide: a walk that starts at a door comes out through it; a floor-height seat is the floor.
  const door = walk.door, floor = walk.floor === true;
  const what = door ? (door.kind ? 'the ' + door.kind + ' door' : 'the door') + (door.seen === false ? ' just out of view' : door.side === 'middle' ? ' in the middle of the frame' : ' on the ' + door.side + ' of the frame') : '';
  // The motion is the shot's own (blender-actors.mjs begin/end): he may begin seated and get up, and end standing still.
  const risen = walk.begin === 'sit', standing = walk.end === 'stand';
  const start = risen ? ' At first he is seated ' + (walk.enter === 'middle' ? 'in the middle of the frame' : 'on the ' + walk.enter + ' of the frame') + '; at ' + (walk.riseAt ?? .5) + ' seconds he gets up in one natural movement and walks at an easy steady pace, '
    : door ? ' He steps out through ' + what + ' and walks on at an easy steady pace, ' : ' He walks in ' + enter + ' at an easy steady pace, ';
  if (standing) return ' He is exactly where the pillar is, at the same moments.' + start + way + ',' + turn +
    ' and as he reaches the spot ' + seat + ' he slows and comes to a stop' + face + ', still by ' + (walk.arriveAt ?? walk.seatedAt) + ' seconds, and stays standing there to the end: weight settling, breathing, small natural movements, no sitting down.' +
    (door ? ' Keep ' + what.replace(/ (in the middle|on the (left|right)) of the frame| just out of view/, '') + ' where it is in <Video 1>, a real door in the wall.' : '');
  const sit = floor
    ? ' and as he reaches the spot he is already lowering himself down to sit on the floor in one flowing movement, so that by ' + walk.seatedAt + ' seconds he is sitting on the floor ' + seat + face + ', and he stays sitting on the floor to the end. There is no seat there: no stool, chair or cushion is added.'
    : ' and as he reaches the seat he is already lowering himself onto it in one flowing movement, so that by ' + walk.seatedAt + ' seconds he is seated ' + seat + face + ', and he stays seated to the end.';
  return ' He is exactly where the pillar is, at the same moments.' + start + way + ',' + turn + sit +
    ' He never stops and stands still before turning or sitting' + (floor ? '.' : ', and never stands square to the seat first.') +
    (door ? ' Keep ' + what.replace(/ (in the middle|on the (left|right)) of the frame| just out of view/, '') + ' where it is in <Video 1>, a real door in the wall.' : '');
}
// Where the follow camera stands round him (its angle from the way he faces at the end): seen from the side or from
// behind, the model is told so, or it turns his face to the lens.
// The direction says how long the shot is: the take's own length (takeFrames), not always eight seconds.
export function lasting(prompt, row) {
  const seconds = Math.round(takeFrames(row?.author?.seconds) / 24 * 10) / 10;
  return Math.abs(seconds - 8) < .05 ? prompt : String(prompt).replaceAll('eight-second', seconds + '-second');
}
// A source's name is a file name: a shoot named with a slash ("front → over the shoulder / feet insert") was refused.
const plainName = name => String(name || 'shoot').replace(/[\/:*?"<>|]+/g, '-').slice(0, 80);
export function followView(angle) {
  const a = Math.abs(Number(angle));
  if (!Number.isFinite(a) || a <= 60) return '';
  return a > 120 ? ' The camera follows from behind him: we see his back and the back of his head, and his face only when he turns.' : ' The camera is at his side: we see him in profile as he moves.';
}
export function realizePrompt({camera = 'wide', name = 'the character', acting = false, walk = null} = {}) {
  const close = camera === 'close';
  const room = close
    ? 'An unbroken eight-second live action close shot that follows exactly the camera movement and framing of <Video 1>. The room is exactly the furnished room shown whole in <Picture 3>: the same furniture, rug, windows, shelf and floor; nothing else exists in it. '
    : 'An unbroken eight-second live action shot from the camera of <Video 1>, inside the exact furnished room seen in <Video 1>. Match its camera and framing. Preserve every piece of furniture, the windows, walls and floor exactly as seen. ';
  const marker = 'In <Video 1> a plain gray rounded pillar marks where the actor is at each moment: it moves along the planned path, tall while he stands and shorter while he sits. It is only a position marker, never an object; it never appears in the result. ';
  const sits = walk?.end !== 'stand' || walk?.begin === 'sit';
  const where = close
    ? followView(walk?.view) + (walk?.begin === 'sit' ? ' He is seated at first and gets up in one natural movement before he walks.' : '') + (walk?.end === 'stand' ? ' He walks following the camera of <Video 1> and comes to a stop, standing, as it settles on him; keep him framed as that camera does.' : ' He walks up to the seat following the camera of <Video 1>, turns and sits down as it settles on him; keep him framed as that camera does.')
    : walkWords(walk);
  const action = where + ' He moves like a real person: a natural relaxed walk with weight shifting over each foot, loose swinging arms' + (sits ? ', and a smooth natural sit or rise, bending at the hips and knees' : '') + '. Ground his feet and contact shadows to the floor.';
  return room + (close ? '' : marker) + 'The room contains ONE actor throughout: adult ' + name + ', identity, face and hair from <Picture 1> and <Picture 2>, wearing exactly the outfit of <Picture 1>.' +
    (acting ? ' His relaxed natural movement and proportions follow <Video 2>.' : '') + action +
    ' Real skin, real hair and real clothes; ' + (close ? '' : 'no pillar or gray shape anywhere. ') + 'No cuts, no dialogue, no new objects.';
}

// One actor in a take whose camera has a kept place picture: the guide is the set in plain gray clay
// with the pillar, and every look of the room comes from the picture (blender-place.mjs). Picture 1 is
// the person, Picture 2 the room; no face picture in a wide (a third picture slowed every step and the
// face is small). Test 0-0 C2/2b/2c, 2026-11-28.
export function realizeRoomPrompt({name = 'the character', acting = false, walk = null} = {}) {
  return 'An unbroken eight-second live action shot from the camera of <Video 1>. <Video 1> is only a gray clay layout of the room: take from it the camera, the framing and the path. ' +
    'In <Video 1> a plain light-gray rounded pillar marks where the actor is at each moment: it moves along the planned path, tall while he stands and shorter while he sits. It is only a position marker, never an object; it never appears in the result. ' +
    'The room contains ONE actor throughout: adult ' + name + ', identity, face, hair, body and clothes exactly as in <Picture 1>.' +
    (acting ? ' His movement follows <Video 2>: the same way of walking, the same turn' + (walk?.end === 'stand' && walk?.begin !== 'sit' ? '' : ' and the same way of sitting down or getting up') + '.' : '') +
    walkWords(walk) + ' He moves like a real person, with natural weight and balance. Ground his feet and contact shadows to the floor.' +
    // Naming things ("the windows and curtains") made the model add them where the picture has none: a
    // curtained window replaced the green TV wall of B night (2026-11-29). Only the picture says what is there.
    ' <Picture 2> is exactly this view of the room: every wall and its colour, every door and opening, the floor, the furniture and the light stay exactly as in <Picture 2>, in the same places, for the whole shot, and nothing that is not in <Picture 2> is added. Where the gray layout and <Picture 2> differ, the room is as in <Picture 2>. The whole shot must look like a real photograph of the room in <Picture 2>, never like gray clay' + (acting ? ', never like the plain studio of <Video 2>' : '') + '.' +
    ' Real skin, real hair and real clothes; no pillar or gray shape anywhere. No cuts, no dialogue, no new objects.';
}

// Two people: one walks in and sits, the other is there the whole time (seated or standing still).
// The video model tells them apart by role and by side of the frame, never by colour (a coloured
// marker paints the skin), with one picture each (more pictures slow every step four to five times):
// full body for the wide shot, face for a close one (Set studio two-person tests T1-T16).
const sideOf = spot => !spot ? '' : spot.x < .42 ? 'left' : spot.x > .58 ? 'right' : 'middle';
// Two people in one frame are named against each other: the one further left is on the left (both stood right of centre in a wide).
const pairSides = (walker, partner) => walker && partner && walker.visible && partner.visible ? (walker.x <= partner.x ? ['left', 'right'] : ['right', 'left']) : [sideOf(walker), sideOf(partner)];
// The second person may move too (partner.walk): standing, he goes to another spot between two moments, forwards
// or backing away. Told he "stays there the whole time" he would not follow his pillar (2026-11-28 M1 drew two
// moving pillars by hand: the model followed both).
export function partnerMoves(walk) {
  if (!walk) return '';
  const how = walk.backward ? 'backs away, step by step, still facing the other man' : 'walks';
  return ' From about ' + walk.from + ' seconds he ' + how + ', exactly where his pillar goes, and by ' + walk.until + ' seconds he stands still where it stops, to the end.';
}
export function realizePairPrompt({camera = 'wide', walker = 'the first man', partner = 'the second man', pose = 'sit', walkerSide = '', partnerSide = '', dressed = false, faces = false, end = 'sit', begin = 'stand', view = null, partnerWalk = null}) {
  // The walker's motion is the shoot's (blender-actors.mjs begin/end): he may get up first, and end standing.
  const close = camera === 'close', there = pose === 'stand' ? 'standing' : 'seated', stands = end === 'stand';
  const pSide = partnerSide ? ' on the ' + partnerSide + ' of the frame' : '', wSide = walkerSide ? ', ending ' + (stands ? 'standing' : 'seated') + ' on the ' + walkerSide + ' of the frame' : '';
  const rises = begin === 'sit' ? ' He is seated at first and gets up in one natural movement before he walks.' : '';
  const room = close
    ? 'An unbroken eight-second live action close shot that follows exactly the camera movement and framing of <Video 1>. The room is exactly the furnished room shown whole in <Picture ' + (faces ? 5 : 3) + '>: the same furniture, rug, windows, shelf and floor; nothing else exists in it. '
    : 'An unbroken eight-second live action shot from the camera of <Video 1>, inside the exact furnished room seen in <Video 1>. Match its camera and framing. Preserve every piece of furniture, the windows, walls and floor exactly as seen. ';
  const marker = 'In <Video 1> plain gray rounded pillars mark where the two actors are at each moment: the pillar that moves along the planned path is the man who walks, tall while he stands and shorter while he sits; the ' + (partnerWalk ? 'other pillar' + pSide + ', which moves too,' : 'pillar that stays still' + pSide) + ' is the man who is already ' + there + ' there. They are only position markers, never objects; they never appear in the result. ';
  const outfit = close && !dressed ? '' : ' and outfit';
  const who = (n, face) => faces ? ', identity, face and hair exactly from <Picture ' + face + '>, wearing exactly the outfit of <Picture ' + n + '>' : ', identity, face, hair' + outfit + ' exactly from <Picture ' + n + '>';
  const people = 'The room contains TWO different men throughout. The man who walks in is adult ' + walker + who(1, 3) + '. The man already ' + there + pSide + ' from the first frame is adult ' + partner + who(2, 4) + (partnerWalk ? '.' + partnerMoves(partnerWalk) + ' Each keeps his own face from his own picture. ' : '; he stays there the whole time, moving only naturally in place: breathing, small shifts of weight, glancing at the other man. Each keeps his own face from his own picture. ');
  const where = close
    ? followView(view) + rises + ' ' + walker + (stands ? ' walks following the camera of <Video 1> and comes to a stop, standing, as it settles on him' : ' walks up to the seat following the camera of <Video 1>, turns and sits down as it settles on him') + wSide + '; keep both men framed as that camera does.'
    : rises + ' ' + walker + ' is exactly where the moving pillar is, at the same moments' + wSide + '. ' + (stands ? 'He slows as he arrives and comes to a stop, and stays standing there to the end.' : 'As he reaches the seat he is already turning round to sit and lowers himself onto it in one flowing movement, never stopping or standing square to the seat first.');
  return room + (close ? '' : marker) + people + where +
    ' He walks like a real person: a natural relaxed walk with weight shifting over each foot, loose swinging arms' + (stands && begin !== 'sit' ? '' : ', and a smooth natural sit or rise, bending at the hips and knees') + '. Ground feet and contact shadows to the floor.' +
    ' Real skin, real hair and real clothes; ' + (close ? '' : 'no pillar or gray shape anywhere. ') + 'No cuts, no dialogue, no new objects.';
}

// Follow to two-shot (test FT1, 2026-11-28): the follow camera walks in with the walker and eases off
// onto a chest-up two-shot of both seated men; gray head ovals mark each face. The walker is seen
// walking (full-body picture, for the outfit), the seated man only from the chest up (face picture).
// A directed camera (shot-N): the camera of <Video 1> is the direction's own (following beside or behind, overhead, over
// a shoulder, round them, still), so the words say only "move exactly as it does" and what each person does, never a
// fixed camera behaviour. Gray pillars mark each person; the room is the place picture when there is one.
// The camera's path in words, from the shot's keys: the video model moved the camera when told how (the follow to
// two-shot) and kept it still when only told to "move as <Video 1> does" (C4a, 2026-11-30, twice).
// fixed: the camera does not move in this cut (one place from first frame to last, as filmed): it is said to stand still, never
// "it moves" (a one-key cut was told "THE CAMERA MOVES, it is never still", towel scene C3, 2026-11-30).
// The one who walks does not walk: he stands where he is through the cut (start and stop a few centimetres apart: scene
// production gives a still person a 6 cm start so he faces his way from the first frame). Told "he walks", the frozen Leo of
// the towel scene's C2 walked up to the camera (2026-11-30).
export const standsStill = a => a?.begin !== 'sit' && a?.end === 'stand' && Array.isArray(a.start) && Array.isArray(a.stop) && Math.hypot(a.start[0] - a.stop[0], a.start[1] - a.stop[1]) < 0.15;
export function cameraWords(keys = [], names = {walker: 'MAN A', partner: 'MAN B'}, fixed = false) {
  const who = w => w === 'partner' ? names.partner : names.walker;
  const place = k => {
    const f = k.from || {};
    if (Array.isArray(f.at)) return 'from a fixed spot in the room';
    const a = ((Number(f.angle) || 0) % 360 + 540) % 360 - 180, h = typeof f.height === 'string' ? f.height : Number(f.height) > 2 ? 'high' : Number(f.height) < .8 ? 'low' : 'chest';
    const side = Math.abs(a) <= 35 ? 'in front of ' + who(f.who) : Math.abs(a) >= 135 ? 'behind ' + who(f.who) + (Math.abs(a) < 170 ? ', over his ' + (a > 0 ? 'left' : 'right') + ' shoulder (his own shoulder and the back of his head close in the near side of the frame)' : '') : 'at the ' + (a > 0 ? 'left' : 'right') + ' side of ' + who(f.who);
    const height = {floor: 'down at the floor', low: 'low', waist: 'at waist height', chest: 'at chest height', eye: 'at eye height', high: 'high, looking down', overhead: 'overhead, looking straight down'}[h] || '';
    return side + (height ? ', ' + height : '');
  };
  const looks = k => k.look === 'both' ? 'both men' : Array.isArray(k.look) ? 'a point in the room' : (k.part === 'feet' ? 'the feet of ' + who(k.look) : who(k.look));
  const sizes = {wide: 'wide, the whole room', full: 'whole figure', knee: 'from the knees up', waist: 'from the waist up', chest: 'from the chest up', face: 'close on the face', feet: 'close on the feet'};
  if (!keys.length) return '';
  const first = keys[0], rest = keys.slice(1), last = keys.at(-1);
  if (fixed) return 'THE CAMERA DOES NOT MOVE: a locked-off shot, standing ' + place(first) + ', on ' + looks(last) + (sizes[last.size] ? ' ' + sizes[last.size] : '') + ', from the first frame to the last. Hold exactly the framing of <Video 1>. ';
  return 'THE CAMERA MOVES, it is never still: it starts ' + place(first) + ', on ' + looks(first) + (sizes[first.size] ? ' ' + sizes[first.size] : '') + '; ' +
    rest.map(k => 'by ' + k.t + ' seconds it has moved smoothly so it is ' + place(k) + ', on ' + looks(k) + (sizes[k.size] ? ' ' + sizes[k.size] : '')).join('; ') + '. Follow that camera path and the camera of <Video 1> exactly. ';
}
const SIZE_WORDS = {wide: 'wide, the room and everyone in it', full: 'whole figures', knee: 'from the knees up', waist: 'from the waist up', chest: 'from the chest up', face: 'a close-up of the face', feet: 'close on the feet and lower legs only, no faces'};
// A cut's lines (2026-11-28 D1: the video model speaks a line with the right mouth when given who says it, how, and
// each speaker's own voice as a timbre reference; no lip-sync step). lines: [{who: walker|partner, line, how}].
export function shotLines(lines = [], names = {walker: 'MAN A', partner: 'MAN B'}) {
  const order = [];
  for (const l of lines) if (!order.includes(l.who)) order.push(l.who);
  const text = lines.map(l => names[l.who] + ' says in Korean' + (l.how ? ', ' + String(l.how).trim() : '') + ': "' + String(l.line).trim() + '"').join(' Then ');
  const tags = lines.map(l => order.indexOf(l.who) + 1);
  return {order, words: lines.length ? nativeLines(text + '.', tags) + ' ' + speechRule(text, {speakers: order.length}) : ''};
}
export function realizeShotPrompt({direction = '', keys = [], lines = null, voices = 0, walker = 'the first man', partner = '', walkerSide = '', partnerSide = '', begin = 'stand', end = 'sit', partnerWalk = null, pose = 'stand', size = '', room = 0, faces = false, partnerDressed = false, start = false, heads = false, still = '', fixed = false, solo = false}) {
  const o = start ? 1 : 0, P = n => '<Picture ' + (n + o) + '>', roomPics = r => (Array.isArray(r) ? r : [r]).map(P).join(' and ');
  const two = Boolean(partner);
  // (still: the one man stays where he is, seated or standing — the partner of a shoot filmed alone.)
  const rises = still ? 'He stays ' + (still === 'sit' ? 'seated' : 'standing') + ', moving only naturally in place,' : begin === 'sit' ? 'He is seated at first and gets up in one natural movement, then walks' : 'He walks';
  const ends = still ? ' as the scene says' : end === 'stand' ? ' and comes to a stop, standing, where his pillar stops' : ' and, as he reaches the seat, turns and sits down in one flowing movement where his pillar sits';
  const pic = (n, f) => faces ? 'identity, face and hair exactly from ' + P(f) + ', wearing exactly the outfit of ' + P(n) : 'identity, face, hair and outfit exactly from ' + P(n);
  // The cut's own direction comes first: the video model plays a direction; the guide (pillars, ovals, the camera of
  // <Video 1>) only puts it in exact places and times. (Leaving the direction out for "move as <Video 1> does" kept the
  // camera still, 2026-11-30.)
  return 'An unbroken eight-second live action shot. ' + (direction ? 'THE SCENE: ' + direction.trim().replace(/\s+/g, ' ') + ' ' : '') + cameraWords(keys, solo ? {walker: 'the other man, who is not in the frame', partner: 'MAN A'} : {walker: 'MAN A', partner: 'MAN B'}, fixed) + 'The camera of <Video 1> shows exactly where the camera is and how it moves at every moment. ' +
    (start ? 'The shot begins exactly on <Picture 1>: the same framing, people, clothes, floor and light, and goes on from it. ' : '') +
    ((Array.isArray(room) ? room.length : room) ? 'The room looks exactly like the room in ' + roomPics(room) + ': the same walls, floor, doors, furniture, colours and light. ' + roomPics(room) + (Array.isArray(room) && room.length > 1 ? ' show the same room from two sides, only' : ' shows only') + ' what the room looks like; it is not the camera, viewpoint or distance of this shot — the camera is only the one described above and in <Video 1>. The walls, doors and furniture in <Video 1> are only a plain layout of where things are: every colour, material and texture (walls, doors, floor, furniture, lamps) comes from ' + roomPics(room) + '. ' : 'The room is exactly the furnished room seen in <Video 1>. ') +
    (heads ? 'In <Video 1> ' + (two ? 'two plain gray ovals show exactly where the face of each man is' : 'one plain gray oval shows exactly where the face of the man is') + ' and how large it appears: each real head is exactly as large and at exactly the same place as its gray oval. The ovals are only markers and never appear in the result. '
      : 'In <Video 1> plain gray rounded pillars mark where ' + (two ? 'each man' : 'the man') + ' is at each moment, tall while standing and shorter while seated; they are only markers and never appear in the result. ') +
    (two ? 'The room contains TWO different men and nobody else: every shoulder, back or head in the frame belongs to one of them. ' : 'The room contains ONE man and nobody else. ') +
    'MAN A is adult ' + walker + ', ' + pic(1, two ? 3 : 2) + (walkerSide ? ', ending on the ' + walkerSide + ' of the frame' : '') + '. ' + rises + (still ? ' exactly where his ' + (heads ? 'oval' : 'pillar') + ' is' : ' exactly where his ' + (heads ? 'oval' : 'pillar') + ' goes, at the same moments') + ends.replace(/pillar/g, heads ? 'oval' : 'pillar') + '. ' +
    (two ? 'MAN B is adult ' + partner + ', ' + (faces ? 'identity, face and hair exactly from ' + P(4) + (partnerDressed ? ', wearing exactly the outfit of ' + P(2) : '') : 'identity, face, hair and outfit exactly from ' + P(2)) + ', ' + (pose === 'stand' ? 'standing' : 'seated') + ' where the other ' + (heads ? 'oval' : 'pillar') + ' is from the first frame' + (partnerSide ? ', on the ' + partnerSide + ' of the frame at the end' : '') + '.' + (partnerWalk ? partnerMoves(partnerWalk).replace('his pillar', heads ? 'his oval' : 'his pillar') : ' He stays there, moving only naturally in place, and watches MAN A.') + ' MAN A and MAN B are two clearly different people, each in his own clothes; never mix or swap their faces, hair or clothes. ' : '') +
    (size ? 'The camera frames them ' + (SIZE_WORDS[size] || '') + ' as <Video 1> does. ' : '') +
    (still && !two ? 'He moves like a real person: natural breathing, small shifts of weight, real gestures as the scene says.' : 'They move like real people: a natural relaxed walk with weight shifting over each foot, loose arms' + (begin === 'sit' || end !== 'stand' ? ', a smooth natural rise or sit' : '') + '.') + ' Ground feet and contact shadows to the floor. Real skin, real hair and real clothes; no pillar, oval or gray shape anywhere. ' +
    (lines?.words ? (voices ? lines.order.slice(0, voices).map((w, i) => '<Audio ' + (i + 1) + '> is the voice-timbre reference for ' + (w === 'partner' ? 'MAN B' : 'MAN A') + ' (S' + (i + 1) + '): he speaks with this voice and nobody else does; only the timbre is referenced, no words of it are repeated.').join(' ') + ' ' : '') + lines.words + ' No cuts, no captions, no new objects.' : 'No cuts, no dialogue, no new objects.');
}
export function realizeFollowTwoPrompt({walker = 'the first man', partner = 'the second man', walkerSide = 'right', partnerSide = 'left', partnerDressed = false, faces = false, end = 'sit', pose = 'sit', begin = 'stand', partnerWalk = null}) {
  // How each one is is the shoot's (not only the seated pair of the first test): A may get up first and end standing; B may stand.
  const aStands = end === 'stand', bStands = pose === 'stand';
  const W = walkerSide.toUpperCase(), P = partnerSide.toUpperCase();
  return 'An unbroken eight-second live action shot whose camera moves exactly as the camera of <Video 1> does, inside the exact furnished room seen in <Video 1>: the same furniture, cushions, windows, shelves and walls. ' +
    'In <Video 1> two plain gray ovals show exactly where the face of each man is and how large it appears: each real head is exactly as large and at exactly the same place as its gray oval. The ovals are only markers and never appear in the result. ' +
    'The camera first moves alongside MAN A as he walks through the room toward ' + (aStands ? 'MAN B' : 'the seat') + ', keeping him framed from the chest up, then eases back and settles on a still chest-up two-shot of both men ' + (aStands ? 'facing each other' : 'side by side') + '. ' +
    'MAN A is adult ' + walker + ': identity, face and hair exactly from <Picture ' + (faces ? 3 : 1) + '>, wearing exactly the outfit of <Picture 1>. ' + (begin === 'sit' ? 'He is seated at first, gets up and walks' : 'He walks in') + (aStands ? ' up to MAN B and comes to a stop in front of him, on the ' + W + ', at the ' + walkerSide + ' oval, standing to the end. ' : ' and, as he reaches the seat, is already turning round to sit, lowering himself onto the ' + W + ', at the ' + walkerSide + ' oval, in one flowing movement. ') +
    'MAN B is adult ' + partner + ': identity, face and hair exactly from <Picture ' + (faces ? 4 : 2) + '>' + (partnerDressed ? ', wearing exactly the outfit of <Picture 2>' : '') + '. He is already ' + (bStands ? 'standing' : 'seated') + ' on the ' + P + ', at the ' + partnerSide + (partnerWalk ? ' oval at first, and he looks at ' + walker + ' as he comes.' + partnerMoves(partnerWalk).replace('his pillar', 'his oval') + ' ' : ' oval, the whole time, relaxed, and he looks ' + (bStands ? 'at ' : 'up at ') + walker + ' as he ' + (aStands ? 'comes up to him' : 'sits down beside him') + '. ') +
    'MAN A and MAN B are two clearly different people; never mix or swap their faces or hair. Both move like real people: a natural relaxed walk' + (aStands && begin !== 'sit' ? '' : ', a smooth natural sit or rise') + ', small natural head turns and glances. Real skin, real hair and real clothes; no gray shape anywhere. No cuts, no dialogue, no new objects.';
}

// The shots a take can be realized with. A new directed shot is one more entry here (with its guide and
// prompt); the Set studio screen draws whatever this list holds, and Canvas AI and MCP read it too.
export const TAKE_SHOTS = [
  {id: 'wide', ko: '와이드', en: 'Wide', noteKo: '방 전체를 고정해서 찍어요', noteEn: 'A fixed view of the whole room', minutes: '4–6'},
  {id: 'close', ko: '따라가기', en: 'Follow', noteKo: '걸어오는 사람 곁에서 같이 움직여요', noteEn: 'Moves alongside the walker', minutes: '5–8'},
  {id: 'two', ko: '따라가다 투샷', en: 'Follow to two-shot', noteKo: '따라가다가 두 사람 가슴 위 투샷으로 끝나요', noteEn: 'Follows him, then ends on a chest-up two-shot', minutes: '6–9', withPartner: true}
];
export const shotsFor = row => [
  // The cut's own cameras come first: they are the direction's (blender-actor-take.py place_shots).
  ...(row.author?.shots || []).map((shot, i) => ({id: 'shot-' + i, ko: shot.name, en: shot.name, noteKo: '연출이 정한 카메라', noteEn: 'The camera the direction set', minutes: '4–7'})),
  ...TAKE_SHOTS.filter(shot => !shot.withPartner || Boolean(row.author?.partner))];

// A kept scene outfit of the character (Character Studio): its picture dresses them. Null when none is chosen or it is not kept.
export function outfitPicture(detail, outfitId) {
  if (!outfitId) return null;
  const outfit = (detail?.character?.outfits || []).find(row => row.id === outfitId);
  if (!outfit) throw fail(400, 'This outfit is not one of the character\u2019s outfits.');
  if (!outfit.approved || !outfit.assetId) throw fail(409, 'Keep the outfit\u2019s picture in Character Studio first.');
  return {assetId: outfit.assetId, name: outfit.name};
}

// Picks the full-body and face pictures of a Character Studio character, as the Set studio does.
export function characterPictures(detail) {
  const pictures = [detail?.canonical, ...(detail?.approved || [])].filter(p => p?.assetId && p.available !== false)
    .filter((p, i, a) => a.findIndex(q => q.assetId === p.assetId) === i);
  if (!pictures.length) throw fail(400, 'This character has no approved pictures to realize with.');
  const tallest = [...pictures].sort((a, b) => (b.height / b.width || 0) - (a.height / a.width || 0))[0];
  const full = pictures.find(p => /full/i.test(roleOf(p))) || pictures.find(p => /body/i.test(roleOf(p))) || tallest;
  const face = pictures.find(p => /portrait|face/i.test(roleOf(p))) || detail.canonical || full;
  return {full: full.assetId, face: face.assetId};
}

// Each generation draws its own seed: the recipe's default is 0, so every realization of a take (a remake too) came out
// laid out alike, whatever the direction said (framing test, 2026-11-30). The Canvas draws one per video the same way.
export function createRealizer({directory, self, ffmpegPath, run, gpu = null, video, characters, gallery, places = null}) {
  // Generation waits for Blender to stop rendering first (both on one card; see gpu in blender-houses.mjs).
  const handOver = (signal, submit) => gpu?.turn ? gpu.turn(signal, submit) : submit();
  // Waits up to three minutes for the environment's ComfyUI to answer (it starts again with the app server); anything else fails at once.
  async function comfyReady(env, signal) {
    for (let i = 0; i < 60; i += 1) {
      try { await video.catalog(env); return; } catch (error) { if (!/not running|cannot be reached/i.test(String(error?.message || ''))) throw error; }
      if (signal?.aborted) throw fail(499, 'Canceled.');
      await wait(3000);
    }
    throw fail(409, 'ComfyUI did not come back within three minutes. Start it in Launcher and try again.');
  }
  // A finished video deleted from Assets (to the Recycle Bin) is reported as deleted, so screens and AI
  // callers stop offering a video that is gone; the record itself stays as history.
  const gone = async assetId => { if (!gallery || !assetId) return false; try { await gallery({method: 'GET', path: '/api/gallery/images/' + encodeURIComponent(assetId), query: {}, body: {}}); return false; } catch (error) { return error?.statusCode === 404 || error?.status === 404; } };
  const tasks = new Map();
  const recordsPath = id => join(directory, id, 'model', 'realize.json');
  const readRecords = async id => { try { return JSON.parse(await readFile(recordsPath(id), 'utf8')); } catch { return []; } };
  let writing = Promise.resolve();
  const saveRecord = (id, record) => (writing = writing.then(async () => {
    const all = await readRecords(id), at = all.findIndex(r => r.id === record.id);
    if (at >= 0) all[at] = {...all[at], ...record}; else all.unshift(record);
    // Written whole and then put in place: a reader in the middle of a write read no records at all, and a scene production
    // took its running realization for lost (the towel scene's C1, 2026-12-01).
    const temp = recordsPath(id) + '.' + randomUUID().slice(0, 8) + '.tmp';
    await writeFile(temp, JSON.stringify(all.slice(0, 40), null, 1)); await rename(temp, recordsPath(id));
  }));

  async function environment(requested) {
    const list = video.environments();
    const pick = requested ? list.find(e => e.id === requested) : list.find(e => e.defaultForNewWork) || list[0];
    if (!pick) throw fail(409, 'Connect a ComfyUI environment first.');
    return pick.id;
  }
  // The guide (wide) or the plate (close / room map) of a take, made once and reused.
  async function ensure(take, kind, camera, signal) {
    const path = '/api/blender-houses/' + take + '/' + kind, query = () => new URLSearchParams({camera});
    let state = (await self({method: 'GET', path, query: query(), signal})).data;
    if (!state.ready && !state.running) state = (await self({method: 'POST', path, body: {camera}, signal})).data;
    for (let i = 0; i < 600 && !state.ready; i += 1) { await wait(2000); if (signal.aborted) throw fail(499, 'Canceled.'); state = (await self({method: 'GET', path, query: query(), signal})).data; }
    if (!state.ready) throw fail(504, 'Blender could not film the ' + (kind === 'guide' ? 'blocking guide' : 'empty set') + '.');
    return join(directory, take, 'model', state.file);
  }
  async function roomMap(file) {
    const temp = await mkdtemp(join(directory, '.realize-')), out = join(temp, 'map.png');
    try { await run(ffmpegPath, ['-v', 'error', '-y', '-ss', '0.05', '-i', file, '-frames:v', '1', out], {windowsHide: true}); return 'data:image/png;base64,' + (await readFile(out)).toString('base64'); }
    finally { await rm(temp, {recursive: true, force: true}); }
  }

  async function start(row, body = {}) {
    if (row.interior !== 'actor-take' || !row.model) throw fail(400, 'Choose a finished take.');
    const shotIndex = /^shot-[0-3]$/.test(body.camera || '') && row.author?.shots?.[Number(body.camera.slice(5))] ? Number(body.camera.slice(5)) : -1;
    const camera = shotIndex >= 0 ? body.camera : ['close', 'two'].includes(body.camera) ? body.camera : 'wide';
    if (camera === 'two' && !row.author?.partner) throw fail(400, 'The follow to two-shot camera needs a second person in the shoot.');
    const characterId = typeof body.characterId === 'string' && body.characterId ? body.characterId : row.author?.characterId;
    if (!characterId) throw fail(400, 'Choose the character to realize the stand-in as.');
    const detail = await characters(characterId);
    const picks = characterPictures(detail);
    // What they wear: the shoot's (or this request's) scene outfit, else the chosen full-body picture.
    const outfit = outfitPicture(detail, typeof body.outfitId === 'string' ? body.outfitId : row.author?.outfitId);
    const full = outfit?.assetId || (typeof body.fullAssetId === 'string' && body.fullAssetId ? body.fullAssetId : picks.full);
    const face = typeof body.faceAssetId === 'string' && body.faceAssetId ? body.faceAssetId : picks.face;
    const acting = typeof body.actingAssetId === 'string' && body.actingAssetId ? body.actingAssetId : '';
    const env = await environment(body.environmentId);
    const walkerName = detail?.character?.name || detail?.name || 'the character';
    // The second person of the shoot, if any: its character, and where both are on this camera's frame.
    const pair = row.author?.partner || null;
    const partnerId = pair ? (typeof body.partnerCharacterId === 'string' && body.partnerCharacterId ? body.partnerCharacterId : pair.characterId) : '';
    if (pair && !partnerId) throw fail(400, 'Choose the character for the second person.');
    const partnerDetail = pair ? await characters(partnerId) : null, partnerPicks = pair ? characterPictures(partnerDetail) : null;
    const partnerName = partnerDetail?.character?.name || partnerDetail?.name || 'the second man';
    const partnerOutfit = pair ? outfitPicture(partnerDetail, typeof body.partnerOutfitId === 'string' ? body.partnerOutfitId : pair.outfitId) : null;
    const custom = typeof body.prompt === 'string' && body.prompt.trim() ? body.prompt.trim().slice(0, 6000) : '';
    // extra: the cut's own direction (acting, outfit, mood) added after the app's default, which keeps the room and the pillar in
    // hand. (A stage cut's direction given as the whole prompt dropped "<Picture 2> is exactly this view" and the pillar's rules.)
    const extra = !custom && typeof body.extra === 'string' && body.extra.trim() ? ' ' + body.extra.trim().replace(/\s+/g, ' ').slice(0, 1500) : '';
    // A kept place picture of this camera (one actor, wide) makes the room from the picture; room: false keeps the set's own render.
    const room = !pair && camera === 'wide' && body.room !== false && places ? await places.kept(row, 'wide') : null;
    const record = {id: randomUUID(), env, camera, characterId, ...(room ? {room: room.id} : {}), ...(pair ? {partnerCharacterId: partnerId} : {}), character: walkerName + (pair ? ' + ' + partnerName : ''), ...(outfit || partnerOutfit ? {outfits: [outfit?.name, partnerOutfit?.name].filter(Boolean).join(' / ')} : {}), step: 'guide', promptId: '', error: '', createdAt: new Date().toISOString(),
      ...(extra ? {extra: extra.trim()} : {}), prompt: custom || (pair ? '' : (room ? realizeRoomPrompt({name: walkerName, acting: Boolean(acting)}) : realizePrompt({camera, name: walkerName, acting: Boolean(acting), walk: camera === 'close' ? {begin: row.author?.begin, end: row.author?.end, view: row.author?.follow?.angle} : null})) + extra)};
    await mkdir(join(directory, row.id, 'model'), {recursive: true});
    await saveRecord(row.id, record);
    const controller = new AbortController();
    const task = (async () => {
      const signal = controller.signal;
      try {
        // 1. The take's camera as the blocking reference (in clay when the room comes from a place picture).
        const reference = room ? (await places.clay(row.id, 'wide', signal)).guide : await ensure(row.id, camera === 'close' || body.nobody === true ? 'plate' : 'guide', camera, signal);
        // (A cut with nobody in it is guided by the empty room (the plate, no stand-ins): a gray stand-in at the edge of a guide
        // stayed a gray figure in an empty room, towel C1 2026-12-01.)
        // ComfyUI starts again with the app server: a realization asked meanwhile waits for it instead of failing (2026-11-29).
        await saveRecord(row.id, {id: record.id, step: 'sources'}); await comfyReady(env, signal);
        // A directed camera: its pillar guide, each person's pictures, and the room from the place picture of the set.
        if (shotIndex >= 0) {
          const shotDef = row.author.shots[shotIndex], pairOfShoot = row.author?.partner || null;
          // Guided by head ovals (a near shot of two): where each face ends is in heads-<camera>.json; else the pillar guide's screens.
          const headsInfo = JSON.parse(await readFile(join(directory, row.id, 'model', 'heads-' + camera + '.json'), 'utf8').catch(() => 'null'));
          const screens = headsInfo?.screens || JSON.parse(await readFile(join(directory, row.id, 'model', 'screens.json'), 'utf8').catch(() => '{}'))?.cameras?.[shotDef.name] || {};
          // The second person is drawn only if this camera sees him (or he speaks): given both men's pictures, the video model put
          // the seated partner in the foreground of a cut written as "Leo alone" (towel scene C2, 2026-11-30).
          // Likewise the one who walks: a cut of the seated partner alone, with the other standing off-screen, drew the one who
          // walks standing in the room and the frame went wide (towel scene C3, 2026-11-30). Then the partner is the only man drawn.
          // (seen: a screen position that is there and visible; the head-oval guide keeps only where each one ends.)
          const seen = point => Boolean(point) && point.visible !== false, asked = Array.isArray(body.lines) ? body.lines : [];
          const partnerSeen = seen(screens.partner_start) || seen(screens.partner_end) || asked.some(l => l?.who === 'partner');
          const walkerSeen = seen(screens.walker_start) || seen(screens.walker_end) || asked.some(l => l?.who === 'walker');
          const solo = pairOfShoot && partnerSeen && !walkerSeen ? 'partner' : '';
          const pair = pairOfShoot && partnerSeen && walkerSeen ? pairOfShoot : null;
          const [walkerSide, partnerSide] = pair ? pairSides(screens.walker_end, screens.partner_end || screens.partner_start) : [sideOf(solo ? screens.partner_end || screens.partner_start : screens.walker_end), ''];
          const faces = Boolean(outfit || partnerOutfit);
          // (A cut with nobody in its frame gets no pictures of people: given them, the video put a man into an empty room —
          // towel C1, 2026-12-01.)
          const ids = body.nobody === true ? [] : solo ? [partnerOutfit?.assetId || partnerPicks.full, partnerPicks.face] : pair ? [full, partnerOutfit?.assetId || partnerPicks.full, ...(faces ? [face, partnerPicks.face] : [])] : [full, face];
          // The room's look: the set's stage picture seen from the side most like this camera's end (the take's kept wide picture only for a camera that stands where the wide does).
          // The room's look only: worded as not the camera (a whole-room picture given as "the room" pulled C4a into a still wide, 2026-11-30).
          // The stage picture that sees the room most like where the camera ends. (Two pictures, start and end, pulled C4a into a
          // still wide on 2026-11-30; one kept the camera moving but drew its opening from that picture's side.)
          // A fixed camera that shows much of the room (wide, full) is given the stage pictures of both sides: it does not move, so
          // two pictures cannot freeze it, and one picture left the other side to be made up (towel scene C1 and C2, 2026-11-30).
          const fixed = screens.camera_start && screens.camera_end && Math.hypot(screens.camera_start.at[0] - screens.camera_end.at[0], screens.camera_start.at[1] - screens.camera_end.at[1]) < 0.05 && Math.abs(screens.camera_start.heading - screens.camera_end.heading) < 3;
          const roomy = ['wide', 'full'].includes((shotDef.keys || []).at(-1)?.size);
          // (A cut that begins on its own first picture has the room in it already: a wide stage picture given as well was
          // copied as the frame, a waist-up cut came out as the whole room — towel scene C3, 2026-11-30.)
          const begins = Boolean(body.startAssetId || body.startImage);
          // A place picture made for this very camera (kept on the take) is the room: it has the cut's own framing.
          const ownRoom = !begins && body.room !== false && places?.kept ? await places.kept(row, camera).catch(() => null) : null;
          const placesSeen = ownRoom ? [ownRoom] : !begins && body.room !== false && places?.nearest && screens.camera_end ? (fixed && roomy ? await places.nearest(row, screens.camera_end, 2).catch(() => []) : [await places.nearest(row, screens.camera_end).catch(() => null)].filter(Boolean)) : [];
          const place = placesSeen[0] || null;
          const lastSize = (shotDef.keys || []).at(-1)?.size;
          const startAsset = typeof body.startAssetId === 'string' && body.startAssetId ? body.startAssetId : '';
          // (or the picture itself: a start picture drawn on a canvas card is a file of the canvas, not an asset)
          const startImage = !startAsset && typeof body.startImage === 'string' && /^data:image\/(?:png|jpeg|webp);base64,/.test(body.startImage) && body.startImage.length < 24e6 ? body.startImage : '';
          const direction = typeof body.direction === 'string' ? body.direction.slice(0, 2000) : (typeof shotDef.direction === 'string' ? shotDef.direction : '');
          // The cut's lines and each speaker's own voice (Director canvas voices/<characterId>.wav|mp3|flac|ogg).
          const said = (Array.isArray(body.lines) ? body.lines : []).filter(l => l && ['walker', 'partner'].includes(l.who) && typeof l.line === 'string' && l.line.trim()).slice(0, 6)
            .filter(l => !solo || l.who === 'partner').map(l => ({who: l.who === 'partner' && pair ? 'partner' : 'walker', line: l.line.trim().slice(0, 300), how: typeof l.how === 'string' ? l.how.trim().slice(0, 200) : ''}));
          const spoken = said.length ? shotLines(said) : null, voiceFiles = [];
          for (const w of spoken?.order || []) {
            const owner = w === 'partner' || solo ? partnerId : characterId; let found = null;
            for (const kind of ['wav', 'mp3', 'flac', 'ogg']) { const path = join(directory, '..', 'director-canvas', 'voices', owner + '.' + kind); if ((await stat(path).catch(() => null))?.isFile()) { found = {path, kind}; break; } }
            if (!found) break; voiceFiles.push(found);
          }
          const prompt = (custom || realizeShotPrompt({lines: spoken, voices: voiceFiles.length === (spoken?.order.length || 0) ? voiceFiles.length : 0, direction, keys: shotDef.keys || [], start: Boolean(startAsset || startImage), heads: Boolean(headsInfo), walker: solo ? partnerName : walkerName, partner: pair ? partnerName : '', walkerSide, partnerSide, begin: solo ? pairOfShoot.pose === 'sit' ? 'sit' : 'stand' : row.author?.begin, end: solo ? pairOfShoot.pose === 'sit' ? 'sit' : 'stand' : row.author?.end, still: solo ? (!pairOfShoot.walk ? pairOfShoot.pose || 'stand' : '') : standsStill(row.author) ? 'stand' : '', solo: Boolean(solo), fixed: Boolean(fixed), partnerWalk: pair?.walk, pose: pair?.pose, size: typeof lastSize === 'string' ? lastSize : '', room: placesSeen.map((_, i) => ids.length + 1 + i), faces: pair ? faces : true, partnerDressed: Boolean(partnerOutfit)})) + extra;
          await saveRecord(row.id, {id: record.id, prompt, step: 'sources'});
          const videos = [(await video.source(env, {dataUrl: 'data:video/mp4;base64,' + (await readFile(reference)).toString('base64'), name: plainName(row.plan.name) + ' · ' + shotDef.name + ' reference', mediaType: 'video', purpose: 'motion', trimEnd: takeFrames(row.author?.seconds) / 24})).id];
          const pictures = [];
          // A start picture (the first frame the cut must begin on) goes first and guides the first frame.
          if (startAsset) pictures.push((await video.source(env, {assetId: startAsset, mediaType: 'image'})).id);
          else if (startImage) pictures.push((await video.source(env, {dataUrl: startImage, name: plainName(row.plan.name) + ' · start picture.png', mediaType: 'image'})).id);
          for (const assetId of ids) pictures.push((await video.source(env, {assetId, mediaType: 'image'})).id);
          const audios = [];
          if (voiceFiles.length === (spoken?.order.length || 0)) for (const v of voiceFiles) audios.push((await video.source(env, {dataUrl: 'data:audio/' + (v.kind === 'mp3' ? 'mpeg' : v.kind) + ';base64,' + (await readFile(v.path)).toString('base64'), name: 'voice.' + v.kind, mediaType: 'audio'})).id);
          for (const seen of placesSeen) pictures.push((await video.source(env, {dataUrl: 'data:image/png;base64,' + (await readFile(seen.path)).toString('base64'), name: plainName(row.plan.name) + ' · place picture.png', mediaType: 'image'})).id);
          if (await video.release(env).then(r => r?.requested || r?.released, () => false)) await wait(5000);
          const catalog = await video.catalog(env), recipe = catalog?.recipes?.find(r => r.id === RECIPE);
          if (!recipe?.available) throw fail(409, 'FastH3 reference generation is not available in this environment.');
          const job = await handOver(signal, () => video.generate(env, {settings: {...recipe.defaults, recipeId: recipe.id, seed: randomInt(0, 2 ** 31 - 1), mode: 'reference', samplingProfileId: 'fasth3-omni-8step', width: 832, height: 544, fps: 24, frames: takeFrames(row.author?.seconds), generateAudio: false,
            referenceAudioSourceIds: audios, generateAudio: Boolean(spoken), referenceSourceIds: pictures, referenceVideoSourceIds: videos, refImageSize: 'match', memoryMode: 'balanced', prompt: lasting(prompt, row), ...(startAsset || startImage ? {guideSourceId: pictures[0]} : {})}}));
          const promptId = job?.prompt_id || job?.promptId || job?.job?.promptId || '';
          if (!promptId) throw fail(502, 'The video could not be started.');
          await saveRecord(row.id, {id: record.id, step: 'generating', promptId});
          return;
        }
        // Follow to two-shot: one reference with the room and head ovals; the sides come from its last frame.
        if (camera === 'two') {
          const shot = JSON.parse(await readFile(join(directory, row.id, 'model', 'twoshot.json'), 'utf8').catch(() => '{}'))?.screens || {};
          const [walkerSide, partnerSide] = pairSides(shot.walker_end, shot.partner_end);
          // With outfits, each man's own face picture goes in after the outfit pictures (an outfit picture alone let the face drift).
          const faces = Boolean(outfit || partnerOutfit);
          const prompt = custom || realizeFollowTwoPrompt({walker: walkerName, partner: partnerName, walkerSide: walkerSide || 'right', partnerSide: partnerSide || 'left', partnerDressed: Boolean(partnerOutfit), faces, end: row.author?.end, begin: row.author?.begin, view: row.author?.follow?.angle, partnerWalk: row.author?.partner?.walk, pose: pair.pose});
          await saveRecord(row.id, {id: record.id, prompt, step: 'sources'});
          const videos = [(await video.source(env, {dataUrl: 'data:video/mp4;base64,' + (await readFile(reference)).toString('base64'), name: plainName(row.plan.name) + ' · follow two-shot reference', mediaType: 'video', purpose: 'motion', trimEnd: takeFrames(row.author?.seconds) / 24})).id];
          const pictures = [];
          for (const assetId of [full, partnerOutfit?.assetId || partnerPicks.face, ...(faces ? [face, partnerPicks.face] : [])]) pictures.push((await video.source(env, {assetId, mediaType: 'image'})).id);
          if (await video.release(env).then(r => r?.requested || r?.released, () => false)) await wait(5000);
          const catalog = await video.catalog(env), recipe = catalog?.recipes?.find(r => r.id === RECIPE);
          if (!recipe?.available) throw fail(409, 'FastH3 reference generation is not available in this environment.');
          const job = await handOver(signal, () => video.generate(env, {settings: {...recipe.defaults, recipeId: recipe.id, seed: randomInt(0, 2 ** 31 - 1), mode: 'reference', samplingProfileId: 'fasth3-omni-8step', width: 832, height: 544, fps: 24, frames: takeFrames(row.author?.seconds), generateAudio: false,
            referenceAudioSourceIds: [], referenceSourceIds: pictures, referenceVideoSourceIds: videos, refImageSize: 'match', memoryMode: 'balanced', prompt: lasting(prompt, row)}}));
          const promptId = job?.prompt_id || job?.promptId || job?.job?.promptId || '';
          if (!promptId) throw fail(502, 'The video could not be started.');
          await saveRecord(row.id, {id: record.id, step: 'generating', promptId});
          return;
        }
        const map = camera === 'close' ? await ensure(row.id, 'plate', 'wide', signal) : null;
        // Two people: the wide guide also measures where each is on every camera's frame.
        let pictureIds = room ? [full] : [full, face], prompt = record.prompt;
        // This shot's walk, written by the guide just filmed, goes into the default direction.
        if (!custom && !pair && camera === 'wide') {
          const walk = JSON.parse(await readFile(join(directory, row.id, 'model', 'walk-wide.json'), 'utf8').catch(() => 'null'));
          if (walk) { prompt = (room ? realizeRoomPrompt({name: walkerName, acting: Boolean(acting), walk}) : realizePrompt({camera, name: walkerName, acting: Boolean(acting), walk})) + extra; await saveRecord(row.id, {id: record.id, prompt}); }
        }
        if (pair) {
          if (camera === 'close') await ensure(row.id, 'guide', 'wide', signal);
          const screens = JSON.parse(await readFile(join(directory, row.id, 'model', 'screens.json'), 'utf8').catch(() => '{}'))?.cameras?.[camera] || {};
          const seen = Boolean(screens.partner_start?.visible || screens.partner_end?.visible);
          if (camera === 'wide' || seen) {
            // An outfit picture stands for its person in any camera (it carries the face too); without one, full body wide and face close.
            const faces = Boolean(outfit || partnerOutfit);
            pictureIds = camera === 'close' ? [outfit?.assetId || face, partnerOutfit?.assetId || partnerPicks.face] : [full, partnerOutfit?.assetId || partnerPicks.full];
            if (faces) pictureIds.push(face, partnerPicks.face);
            if (!custom) prompt = realizePairPrompt({camera, walker: walkerName, partner: partnerName, pose: pair.pose, end: row.author?.end, begin: row.author?.begin, view: row.author?.follow?.angle, partnerWalk: row.author?.partner?.walk, dressed: Boolean(outfit || partnerOutfit), faces, ...(([walkerSide, partnerSide]) => ({walkerSide, partnerSide}))(pairSides(screens.walker_end, screens.partner_end || screens.partner_start))});
          } else if (!custom) prompt = realizePrompt({camera, name: walkerName, acting: Boolean(acting), walk: camera === 'close' ? {begin: row.author?.begin, end: row.author?.end, view: row.author?.follow?.angle} : null});
          await saveRecord(row.id, {id: record.id, prompt, ...(camera === 'close' && !seen ? {note: 'the second person is not in this camera'} : {})});
        }
        await saveRecord(row.id, {id: record.id, step: 'sources'});
        // 2. References: one video (eight seconds), the pictures, the room map for a close shot.
        const videos = [(await video.source(env, {dataUrl: 'data:video/mp4;base64,' + (await readFile(reference)).toString('base64'), name: plainName(row.plan.name) + ' · ' + camera + ' reference', mediaType: 'video', purpose: 'motion', trimEnd: takeFrames(row.author?.seconds) / 24})).id];
        // The acting clip is used up to seven seconds; a shorter clip whole (asking for more than it holds was refused).
        if (acting) { const length = Number((await gallery?.({method: 'GET', path: '/api/gallery/images/' + encodeURIComponent(acting), query: {}, body: {}}).catch(() => null))?.data?.duration);
          videos.push((await video.source(env, {assetId: acting, mediaType: 'video', purpose: 'motion', ...(Number.isFinite(length) && length > 0 ? {trimEnd: Math.min(7, length)} : {})})).id); }
        const pictures = [];
        // Pair pictures keep their order even when two are the same file (Picture 1 and 2 are the two men).
        for (const assetId of pair ? pictureIds : pictureIds.filter((v, i, a) => v && a.indexOf(v) === i)) pictures.push((await video.source(env, {assetId, mediaType: 'image'})).id);
        if (room) pictures.push((await video.source(env, {dataUrl: 'data:image/png;base64,' + (await readFile(room.path)).toString('base64'), name: plainName(row.plan.name) + ' · place picture.png', mediaType: 'image'})).id);
        if (map) pictures.push((await video.source(env, {dataUrl: await roomMap(map), name: plainName(row.plan.name) + ' · room map.png', mediaType: 'image'})).id);
        // 3. Free what a previous generation left, then generate at the draft size. (ComfyUI's release answers
        // {released}; the wait was only taken for {requested}, so a generation could start before the last
        // model had left the card.)
        if (await video.release(env).then(r => r?.requested || r?.released, () => false)) await wait(5000);
        const catalog = await video.catalog(env), recipe = catalog?.recipes?.find(r => r.id === RECIPE);
        if (!recipe?.available) throw fail(409, 'FastH3 reference generation is not available in this environment.');
        const settings = {...recipe.defaults, recipeId: recipe.id, seed: randomInt(0, 2 ** 31 - 1), mode: 'reference', samplingProfileId: 'fasth3-omni-8step', width: 832, height: 544, fps: 24, frames: takeFrames(row.author?.seconds), generateAudio: false,
          referenceAudioSourceIds: [], referenceSourceIds: pictures, referenceVideoSourceIds: videos, refImageSize: 'match', memoryMode: 'balanced', prompt: lasting(prompt, row)};
        const job = await handOver(signal, () => video.generate(env, {settings}));
        const promptId = job?.prompt_id || job?.promptId || job?.job?.promptId || '';
        if (!promptId) throw fail(502, 'The video could not be started.');
        await saveRecord(row.id, {id: record.id, step: 'generating', promptId});
      } catch (error) {
        await saveRecord(row.id, {id: record.id, step: 'failed', error: String(error?.message || error).slice(0, 500)});
      } finally { tasks.delete(record.id); }
    })();
    tasks.set(record.id, {controller, task});
    return {...record};
  }

  // Records with the live state of their generation, for the screen and for AI callers alike.
  async function list(row) {
    const records = await readRecords(row.id);
    return Promise.all(records.map(async record => {
      if (record.step !== 'generating' || !record.promptId) return {...record, status: record.step === 'failed' ? 'failed' : 'preparing'};
      try {
        const read = await video.job(record.env, record.promptId), job = read?.job ?? read, file = job?.files?.find(f => f.type === 'output' && /\.mp4$/i.test(f.filename));
        const done = ['complete', 'completed'].includes(job?.status);
        const assetId = done && file ? job.assetRegistrations?.[file.index]?.assetId || null : null;
        if (assetId && await gone(assetId)) return {...record, status: 'deleted', assetId};
        return {...record, status: done ? 'done' : FINAL.includes(job?.status) ? 'failed' : 'generating', progress: job?.progress || null,
          ...(done && file ? {url: file.url, assetId} : {})};
      } catch (error) { return {...record, status: 'missing', error: String(error?.message || error).slice(0, 200)}; }
    }));
  }

  async function handle(row, {method, body}) {
    if (method === 'GET') {
      const shown = await read(row);
      if (shown?.data?.prompt) shown.data.prompt = Object.fromEntries(Object.entries(shown.data.prompt).map(([k, v]) => [k, lasting(v, row)]));
      return shown;
    }
    if (method === 'POST') return {status: 202, data: await start(row, body)};
    throw fail(405, 'Use GET to read realizations or POST to start one.');
  }
  async function read(row) {
    {
      // A two-person shoot shows the pair direction (with the sides once the wide guide has measured them).
      const pair = row.author?.partner;
      if (!pair) {
        // A kept place picture of the wide camera is used by the wide realization (room: false skips it).
        const room = places ? await places.kept(row, 'wide') : null;
        // The wide direction shown is the one this shot gets: its walk (door, floor, side) once the guide is filmed.
        const walk = JSON.parse(await readFile(join(directory, row.id, 'model', 'walk-wide.json'), 'utf8').catch(() => 'null'));
        return {data: {records: await list(row), cameras: shotsFor(row), room: room ? {id: room.id, url: '/api/blender-houses/' + row.id + '/' + room.file} : null,
          prompt: {wide: room ? realizeRoomPrompt({walk}) : realizePrompt({camera: 'wide', walk}), close: realizePrompt({camera: 'close', walk: {begin: row.author?.begin, end: row.author?.end, view: row.author?.follow?.angle}})}}};
      }
      const screens = JSON.parse(await readFile(join(directory, row.id, 'model', 'screens.json'), 'utf8').catch(() => '{}'))?.cameras || {};
      const pairFor = camera => realizePairPrompt({camera, pose: pair.pose, end: row.author?.end, begin: row.author?.begin, view: row.author?.follow?.angle, partnerWalk: row.author?.partner?.walk, ...(([walkerSide, partnerSide]) => ({walkerSide, partnerSide}))(pairSides(screens[camera]?.walker_end, screens[camera]?.partner_end || screens[camera]?.partner_start))});
      return {data: {records: await list(row), pair: {pose: pair.pose, characterId: pair.characterId || null, outfitId: pair.outfitId || null, screens}, prompt: {wide: pairFor('wide'), close: pairFor('close'), two: realizeFollowTwoPrompt({end: row.author?.end, begin: row.author?.begin, view: row.author?.follow?.angle, partnerWalk: row.author?.partner?.walk, pose: pair.pose})}, cameras: shotsFor(row)}};
    }
  }
  return {handle, close() { for (const {controller} of tasks.values()) controller.abort(); }};
}
