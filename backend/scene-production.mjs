// Scene production: a scene of a story made from its approved direction, by code, cut after cut (made new, 2026-11-30, in place
// of the drama canvas preset, which was built for pictures-then-video and had the Set studio bolted on: an AI asking itself
// what to do next round after round, approvals per card, spins, cuts skipped).
//
//   1. plan      the AI turns each direction cut into a Set studio shoot: who moves from where to where, the other person,
//                the camera's keys, the length, the lines, a start picture for a close insert. CODE checks every spot,
//                walk and camera against the room (walls, doors, furniture: scene-production-room.mjs) and the shoot rules
//                (blender-actors.mjs stageProfile); what is wrong goes back to the AI as sentences, until nothing is.
//   2. outfits   each person's scene outfit (one kept already, or a new one drawn): the person approves them once.
//   3. making    every cut in order: the shoot, a start picture when the cut has one, the realization with the cut's
//                direction, camera, lines and outfits. Nothing asks: the direction and the outfits were approved.
//   4. canvas    a new canvas with one card per cut (filled as each is made) and a joining card, run at the end.
//   A cut can be made again with a note: the AI changes only that cut, the room check runs again, it is filmed again.
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { stageProfile, validateActorInput, takeFrames, MAX_SHOOT_SECONDS } from './blender-actors.mjs';
import { roomModel, floorMap, checkShoot, walkTiming, personAt, CAMERA_HEIGHTS } from './scene-production-room.mjs';
import { RULE_SAID } from './director-canvas-rulebook.mjs';

const ID = /^[A-Za-z0-9_-]{1,120}$/, PLAN_ROUNDS = 4, MIN_CUT = 4;
const plain = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const fail = (status, message, code) => Object.assign(new Error(message), { statusCode: status, ...(code ? { code } : {}) });
const stamp = () => new Date().toISOString();
const wait = ms => new Promise(resolve => setTimeout(resolve, ms).unref?.());
const num = v => Number.isFinite(Number(v)) ? Number(v) : undefined;
const pt = (v, n = 2) => Array.isArray(v) && v.length >= n && v.slice(0, n).every(x => Number.isFinite(Number(x))) ? v.slice(0, n).map(x => Math.round(Number(x) * 100) / 100) : undefined;
const DUMMY = '00000000-0000-4000-8000-000000000000';

// Which way a seat faces: away from its back (the highest strip of the piece).
export function seatFacing(room, extent) {
  const [x0, y0, x1, y1] = extent, strip = 0.2, mean = (ax, ay, bx, by) => { let sum = 0, n = 0; for (let x = ax + 0.05; x < bx; x += 0.1) for (let y = ay + 0.05; y < by; y += 0.1) { const h = room.heightAt(x, y); if (h !== null) { sum += h; n += 1; } } return n ? sum / n : -1; };
  const sides = [{ heading: 180, h: mean(x1 - strip, y0, x1, y1) }, { heading: 0, h: mean(x0, y0, x0 + strip, y1) }, { heading: -90, h: mean(x0, y1 - strip, x1, y1) }, { heading: 90, h: mean(x0, y0, x1, y0 + strip) }];
  const back = sides.sort((a, b) => b.h - a.h)[0]; return back.h > 0 ? back.heading : null;
}

export function createSceneProduction({ directory, think, stories, blenderHouse, characters, people, canvas }) {
  const root = join(directory, 'productions'), rows = new Map(); let running = null, queue = Promise.resolve();
  const base = '/api/blender-houses';
  const house = (path, method = 'GET', body = {}, query = {}) => blenderHouse({ path: base + path, method, body, query: new URLSearchParams(query) });

  async function load() {
    await mkdir(root, { recursive: true });
    for (const name of await readdir(root)) { if (!/^[A-Za-z0-9_-]+\.json$/.test(name)) continue;
      try { const row = JSON.parse(await readFile(join(root, name), 'utf8')); if (!ID.test(row.id || '')) continue;
        // Nothing runs when the app starts: what was running stops where it was, and goes on when asked.
        if (['planning', 'making', 'outfits-making'].includes(row.state)) { row.state = row.state === 'making' ? 'stopped' : row.state === 'planning' ? 'failed' : 'outfits'; row.error = row.state === 'failed' ? '앱이 다시 시작되어 계획이 멈췄어요. 다시 계획해 주세요.' : ''; }
        for (const cut of row.cuts || []) if (['shooting', 'picture', 'realizing'].includes(cut.status)) cut.status = 'waiting';
        rows.set(row.id, row); } catch { /* a broken file is left as it is */ } }
  }
  async function save(row) { row.updatedAt = stamp(); const file = join(root, row.id + '.json'), temp = file + '.' + randomUUID().slice(0, 8) + '.tmp'; await writeFile(temp, JSON.stringify(row, null, 1)); await rename(temp, file); }
  const owned = id => { const row = rows.get(id); if (!row) throw fail(404, '그 장면 제작을 찾지 못했어요.'); return row; };
  const log = (row, text) => { row.log = [...(row.log || []), { at: stamp(), text: String(text).slice(0, 400) }].slice(-80); };

  // --- what the plan is made from ---------------------------------------------------------------------------------------
  async function roomOf(setId) {
    const layout = (await house('/' + setId + '/stage', 'GET', {}, { view: 'layout' })).data;
    let plan = (await house('/' + setId + '/plan')).data;
    if (!plan.ready) { if (!plan.running) await house('/' + setId + '/plan', 'POST'); for (let i = 0; i < 90 && !plan.ready; i += 1) { await wait(2000); plan = (await house('/' + setId + '/plan')).data; } }
    if (!plan.ready) throw fail(504, '세트 평면도를 만들지 못했어요.');
    const room = roomModel(layout, plan.plan);
    const seats = (layout.furniture || []).map(f => ({ ...f, ...(room.seatHeight(f.middle[0], f.middle[1]) !== null ? { seat: Math.round(room.seatHeight(f.middle[0], f.middle[1]) * 100) / 100, faces: seatFacing(room, f.extent) } : {}) }));
    return { layout: { ...layout, furniture: seats }, room };
  }
  // The people with their kept scene outfits (the Character Studio collection: a character read alone carries no outfits).
  async function castOf(brief) {
    const all = await people(), out = [];
    for (const row of brief.story.cast || []) {
      const person = all.find(p => p.characterId === row.characterId); if (!person) continue;
      out.push({ characterId: row.characterId, name: person.name || '', role: row.role || '', outfits: (person.outfits || []).map(o => ({ id: o.id, name: o.name, wear: o.wear, kept: o.kept === true })) });
    }
    return out;
  }

  function planPrompt({ brief, cast, layout, room, previous = null, problems = [], only = null, note = '', decided = {} }) {
    const scene = brief.scene, who = id => cast.find(c => c.characterId === id)?.name || id;
    const describe = {
      rooms: layout.rooms, doors: layout.doors, walls: (layout.walls || []).map(w => ({ name: w.name, extent: w.extent })), windows: (layout.windows || []).map(w => ({ name: w.name, extent: w.extent })),
      furniture: layout.furniture.map(f => ({ name: f.name, middle: f.middle, extent: f.extent, height: f.height, ...(f.seat ? { seatHeight: f.seat, seatFaces: f.faces } : {}) })),
      setCameras: (layout.cameras || []).map(c => ({ name: c.name, at: c.at, height: c.height, heading: c.heading })) };
    return [
      'You are the first assistant director of a drama. The director approved the scene\'s cuts below. Turn every cut into a shoot in a 3D set of the room: where each person is, who moves from where to where and when, where the camera is through the cut, how long it lasts and what is said. A gray stand-in is filmed so, and a video model then draws the real people in the real room following it: so every spot must be possible in THIS room, and the camera must see what the cut is about.',
      '', 'THE ROOM (metres; x to the east, y to the north; headings in degrees from east towards north: 0 east, 90 north, 180 west, -90 south). Walls are listed piece by piece: a doorway is the gap between two pieces. Nobody walks or looks through a wall.',
      JSON.stringify(describe),
      '', 'The floor seen from above (0.2 m a letter, north up): "." floor, "o" furniture, "#" wall, "D" door, blank outside.', floorMap(room),
      '', 'THE SCENE: ' + JSON.stringify({ title: scene.title, situation: scene.situation, setup: scene.setup, takesOn: scene.takesOn }),
      'THE PEOPLE: ' + JSON.stringify(cast.map(c => ({ characterId: c.characterId, name: c.name, role: c.role, outfits: c.outfits }))),
      'THE LINES OF THE SCENE (who, words, how): ' + JSON.stringify(scene.lines.map(l => ({ who: who(l.who), characterId: l.who, text: l.text, tone: l.tone }))),
      'THE CUTS THE DIRECTOR APPROVED: ' + JSON.stringify((scene.cuts || []).map(c => ({ cut: c.cut, text: c.text, intent: c.intent, shot: c.shot, camera: c.camera, seconds: c.secs }))),
      '', 'HOW A SHOOT WORKS (all of these are checked by code; a plan that breaks one comes back to you):',
      '- Every cut has a "mover" (characterId): the one who walks, always FORWARDS (facing where he goes). He begins standing at start [x,y] (begin "stand") or seated on a seat (begin "sit", startSeat [x,y] on a seat cell; he gets up at once) and ends standing at stop [x,y] (end "stand") or seated on seat [x,y] (end "sit"). heading is the way he faces at the end. Standing still through the cut: start = stop. A walk round furniture: via [x,y]. arrive: the second he is there (leave it out for a natural pace).',
      '- The other person in the room is "partner" {characterId, at [x,y], pose "sit" (at on a seat) or "stand", walk {to [x,y], from, until (seconds), backward true when he backs away still facing the mover}}. Whoever backs away or steps back (to a wall, from a reaching hand) is the partner with backward true — the mover cannot walk backwards; the mover is then the other person. Someone seated through the WHOLE cut is the partner (pose sit), never the mover: then the mover is the other person (standing still where he is, start = stop, if he does not move — even off-screen, he still stands where the scene has him). Keep the partner out when he is not in the room.',
      '- Spots: on open floor ("."), 0.2 m from any wall, not on furniture; at least 0.45 m between the two people where they end up. A seat is a seat cell of a piece with seatHeight; seated people face that seat\'s seatFaces. A door leads into a room: someone coming out of the bathroom starts just inside it (behind the door gap) and walks out through the gap.',
      '- seconds: 4 to ' + MAX_SHOOT_SECONDS + ' (the video model makes no more at once), close to the cut\'s seconds. A walk takes about 1 m a second plus 1.3 s to sit down.',
      '- camera: {keys:[{t (seconds), from, look, part, size}]} — 1 to 6 keys; between keys the camera moves smoothly (a key alone, or keys at the same place, is a fixed camera). from {who "walker" (the mover) or "partner", angle round that person from the way he faces at that moment (0 his face, 90 his left, -90 his right, 180 his back), distance (metres from his chest, 0.6 to 6), height "floor"/"low"/"waist"/"chest"/"eye"/"high"/"overhead"} or {at [x,y,z]} a fixed spot in the room. look "walker", "partner", "both" or [x,y,z]; part "head", "chest", "waist" or "feet" (what the frame is centred on: for waist, chest and face sizes use "head", so the head sits in the upper third, not cut by the top; a seated person is filmed from "waist" height); size "wide" (the room), "full" (whole figure), "knee", "waist", "chest", "face" or "feet". The camera stands in the same room as the people, inside the walls, not inside furniture, with no wall between it and what it looks at. A camera close to someone who walks follows him (from who, so it moves with him); a fixed view of a walk uses at. Follow the cut\'s shot: its size, its side, its move (fixed, follow, push in, pull out). Who is off-screen in the cut stays off-screen: point the camera away from him.',
      '- direction: the cut in ENGLISH for the video model, in present tense: who is in the frame and where (screen left/right), what each does, the acting and feeling, and how the camera moves. Only what is in the frame. Say what the people wear only through the outfits (the app adds them).',
      '- lines: [{who (characterId), line, how (English: the tone)}] — the cut\'s lines from the scene\'s lines, in order, only those said in this cut. Write each line as it is SAID: ' + RULE_SAID,
      '- startPicture: for a close insert in which a body part fills the frame (feet, hands, a knot) write in English what the first frame shows (who, which part, where): the cut then begins on a picture drawn from the camera\'s own first frame. Empty for other cuts.',
      '- outfits (when they are not decided below): per person, the outfit he wears in this scene: the id of one of his kept outfits (kept true) that fits the scene, or a new one {name (Korean, short), wear (English, head to feet, footwear fit for where the scene is: indoors at home bare feet or socks)}.',
      Object.keys(decided).length ? 'THE OUTFITS ARE DECIDED (answer "outfits": []): ' + JSON.stringify(Object.entries(decided).map(([characterId, outfitId]) => ({ who: who(characterId), outfitId, ...(cast.find(c => c.characterId === characterId)?.outfits.find(o => o.id === outfitId) || {}) }))) : '',
      '', only ? 'CHANGE ONLY CUT ' + only + (note ? ', AS THE DIRECTOR ASKS: ' + note : '') + '. Answer the same JSON with that cut alone in "cuts" (outfits: []).' : note ? 'THE DIRECTOR ASKS: ' + note : '',
      previous ? 'YOUR LAST PLAN: ' + JSON.stringify(previous) : '',
      problems.length ? 'THE ROOM CHECK FOUND THESE PROBLEMS IN IT — fix every one (move the spots, the walk or the camera; keep what the cut shows):\n' + problems.map(p => '- ' + p).join('\n') : '',
      '', 'Answer only JSON: {"outfits":[{"characterId","outfitId"} or {"characterId","name","wear"}],"cuts":[{"cut":1,"title":"(Korean, short)","mover":"characterId","begin","start","startSeat","end","stop","seat","heading","via","arrive","seconds","partner":{...} or null,"camera":{"keys":[...]},"direction":"","lines":[],"startPicture":""}]} — one entry per approved cut, in order.'
    ].filter(line => line !== null).join('\n');
  }

  // One cut of the AI's answer made into a shoot spec, and everything wrong with it.
  function shootOf(cut, { room, layout, cast, outfits, setId }) {
    const problems = [], ids = cast.map(c => c.characterId), mover = String(cut.mover || ''), partnerIn = plain(cut.partner) ? cut.partner : null;
    if (!ids.includes(mover)) problems.push('mover must be one of the people (characterId).');
    const spec = { begin: cut.begin === 'sit' ? 'sit' : 'stand', end: cut.end === 'sit' ? 'sit' : 'stand', heading: num(cut.heading) ?? 0, seconds: Math.max(2, Math.min(MAX_SHOOT_SECONDS, num(cut.seconds) || 6)) };
    if (spec.begin === 'sit') { spec.startSeat = pt(cut.startSeat || cut.start); spec.start = spec.startSeat; if (!spec.startSeat) problems.push('begin sit needs startSeat [x,y].'); }
    else { spec.start = pt(cut.start); if (!spec.start) problems.push('start [x,y] is missing.'); }
    if (spec.end === 'sit') { spec.seat = pt(cut.seat || cut.stop); if (!spec.seat) problems.push('end sit needs seat [x,y].'); }
    else { spec.stop = pt(cut.stop) || spec.start; if (!spec.stop) problems.push('end stand needs stop [x,y].'); }
    if (pt(cut.via)) spec.via = pt(cut.via);
    const facingOf = p => { const f = (layout.furniture || []).find(item => item.seat && p && p[0] >= item.extent[0] && p[0] <= item.extent[2] && p[1] >= item.extent[1] && p[1] <= item.extent[3]); return f?.faces ?? null; };
    if (spec.end === 'sit') { const f = facingOf(spec.seat); if (f !== null) spec.heading = f; }
    if (spec.begin === 'sit') { const f = facingOf(spec.startSeat); if (f !== null) spec.startHeading = f; }
    // Standing still: the take walks from start to stop, and a walk of nothing has no way to face (he would turn round from
    // whatever way the take guessed). He starts 6 cm behind where he stands, so he faces the heading from the first frame.
    else if (spec.start && spec.stop && spec.end === 'stand' && Math.hypot(spec.start[0] - spec.stop[0], spec.start[1] - spec.stop[1]) < 0.05) {
      const a = spec.heading * Math.PI / 180; spec.start = [Math.round((spec.stop[0] - Math.cos(a) * 0.06) * 1000) / 1000, Math.round((spec.stop[1] - Math.sin(a) * 0.06) * 1000) / 1000]; }
    spec.characterId = mover; if (outfits[mover]) spec.outfitId = outfits[mover];
    if (partnerIn) {
      const other = String(partnerIn.characterId || ''), at = pt(partnerIn.at);
      if (!ids.includes(other) || other === mover) problems.push('partner.characterId must be the other person.');
      if (!at) problems.push('partner.at [x,y] is missing.');
      if (at && ids.includes(other) && other !== mover) {
        spec.partner = { characterId: other, at, pose: partnerIn.pose === 'sit' ? 'sit' : 'stand', ...(outfits[other] ? { outfitId: outfits[other] } : {}) };
        if (plain(partnerIn.walk) && pt(partnerIn.walk.to)) spec.partner.walk = { to: pt(partnerIn.walk.to), from: Math.max(0, num(partnerIn.walk.from) ?? 0.5), until: num(partnerIn.walk.until) ?? Math.min(spec.seconds - 0.5, 3), ...(partnerIn.walk.backward === true ? { backward: true } : {}) };
      }
    }
    const keys = Array.isArray(cut.camera?.keys) ? cut.camera.keys.filter(plain).slice(0, 8) : [];
    if (!keys.length) problems.push('camera.keys is empty.');
    spec.shots = [{ name: ('C' + cut.cut).slice(0, 40), direction: String(cut.direction || '').slice(0, 2000), keys: keys.map(k => ({ t: Math.max(0, Math.min(8, num(k.t) ?? 0)), from: plain(k.from) ? (Array.isArray(k.from.at) ? { at: k.from.at.slice(0, 3).map(Number) } : { who: k.from.who === 'partner' ? 'partner' : 'walker', angle: num(k.from.angle) ?? 0, distance: num(k.from.distance) ?? 2, height: k.from.height ?? 'chest' }) : { who: 'walker', angle: 0, distance: 2, height: 'chest' },
      look: Array.isArray(k.look) ? k.look.slice(0, 3).map(Number) : ['walker', 'partner', 'both'].includes(k.look) ? k.look : 'walker', part: ['head', 'chest', 'waist', 'feet'].includes(k.part) ? k.part : 'head', size: k.size ?? 'waist' })) }];
    // The pace: the walk done when the cut lets it be (at least 1 s, at most 0.4 s before the end).
    if (!problems.length) {
      const timing = walkTiming(spec), latest = takeFrames(spec.seconds) / 24 - 0.4;
      spec.sitAt = Math.round(Math.max(1, Math.min(latest, num(cut.arrive) ?? (timing.distance < 0.05 ? 1 : Math.max(timing.easy, Math.min(latest, timing.easy))))) * 100) / 100;
      if (spec.partner?.walk) spec.partner.walk.until = Math.min(spec.partner.walk.until, takeFrames(spec.seconds) / 24 - 0.2);
      problems.push(...checkShoot(room, spec));
      try { validateActorInput(stageProfile, { ...spec, actorId: DUMMY, setId }); } catch (error) { problems.push('Shoot rules: ' + error.message); }
      if (spec.seconds < MIN_CUT) problems.push('The cut is ' + spec.seconds + ' s: make it at least ' + MIN_CUT + ' s.');
    }
    const lines = (Array.isArray(cut.lines) ? cut.lines : []).filter(plain).filter(l => typeof l.line === 'string' && l.line.trim()).slice(0, 6).map(l => ({ who: String(l.who || ''), line: l.line.trim().slice(0, 300), how: String(l.how || '').slice(0, 200) }));
    for (const l of lines) if (l.who !== mover && l.who !== spec.partner?.characterId) problems.push('The line "' + l.line + '" is said by someone not in this shoot: put him in it (partner) or move the line.');
    return { spec, lines, problems, startPicture: String(cut.startPicture || '').trim().slice(0, 800) };
  }

  const readJson = text => { const s = String(text || ''), a = s.indexOf('{'), b = s.lastIndexOf('}'); if (a < 0 || b < a) throw fail(502, 'AI의 답이 JSON이 아니었어요.'); return JSON.parse(s.slice(a, b + 1)); };

  async function planRounds(row, { only = null, note = '' } = {}) {
    const brief = stories.sceneBrief(row.storyId, row.sceneId), { layout, room } = await roomOf(row.setId), cast = await castOf(brief);
    const directionCuts = brief.scene.cuts || []; if (!directionCuts.length) throw fail(409, '이 장면에는 승인된 연출 컷이 없어요. 스토리에서 연출을 먼저 만들어 주세요.');
    let previous = only ? { cuts: row.cuts.filter(c => c.no === only).map(c => c.answer) } : null, problems = [], answer = null, made = null;
    // Outfits already chosen or drawn stay (a plan made again does not draw them again).
    const decided = Object.fromEntries([...Object.entries(row.outfitIds || {}).filter(([, v]) => v && !String(v).startsWith('new:')), ...(row.newOutfits || []).filter(o => o.outfitId).map(o => [o.characterId, o.outfitId])]);
    const allDecided = cast.every(c => decided[c.characterId]);
    for (let round = 0; round < PLAN_ROUNDS; round += 1) {
      row.step = (only ? 'C' + only + ' 다시 계획 ' : '제작 계획 ') + (round + 1) + '/' + PLAN_ROUNDS; await save(row);
      const text = await think({ provider: row.ai.provider, model: row.ai.model, reasoning: row.ai.reasoning, prompt: planPrompt({ brief, cast, layout, room, previous, problems, only, note, decided: allDecided ? decided : {} }) });
      try { answer = readJson(text); } catch (error) { problems = ['Your answer was not the JSON asked for: ' + error.message]; continue; }
      // The outfits: a kept one by id, or a new one to draw.
      const outfits = allDecided ? { ...decided } : { ...(row.outfitIds || {}) }, newOutfits = allDecided ? (row.newOutfits || []).filter(o => o.outfitId) : [];
      if (!only && !allDecided) for (const o of (Array.isArray(answer.outfits) ? answer.outfits : []).filter(plain)) {
        const c = cast.find(x => x.characterId === o.characterId); if (!c) continue;
        const kept = c.outfits.find(x => x.id === o.outfitId && x.kept);
        if (kept) outfits[c.characterId] = kept.id; else if (typeof o.wear === 'string' && o.wear.trim()) { newOutfits.push({ characterId: c.characterId, name: String(o.name || '장면 의상').slice(0, 60), wear: o.wear.trim().slice(0, 300) }); outfits[c.characterId] = 'new:' + c.characterId; }
      }
      const got = (Array.isArray(answer.cuts) ? answer.cuts : []).filter(plain), want = only ? [only] : directionCuts.map(c => c.cut);
      problems = []; made = [];
      for (const no of want) {
        const cut = got.find(c => Number(c.cut) === no); if (!cut) { problems.push('Cut ' + no + ' is missing.'); continue; }
        const shoot = shootOf(cut, { room, layout, cast, outfits: Object.fromEntries(Object.entries(outfits).filter(([, v]) => !String(v).startsWith('new:'))), setId: row.setId });
        made.push({ no, title: String(cut.title || '').slice(0, 60) || ('C' + no), text: directionCuts.find(c => c.cut === no)?.text || '', answer: cut, ...shoot });
        problems.push(...shoot.problems.map(p => 'Cut ' + no + ': ' + p));
      }
      if (!only) { for (const c of cast) if (!outfits[c.characterId]) problems.push('No outfit for ' + c.name + ' (' + c.characterId + ').'); row.newOutfits = newOutfits; row.outfitIds = outfits; }
      previous = answer; log(row, (only ? 'C' + only + ' ' : '') + '계획 ' + (round + 1) + '회차: 문제 ' + problems.length + '개');
      if (!problems.length) break;
    }
    row.cast = cast.map(c => ({ characterId: c.characterId, name: c.name }));
    row.landmarks = [...(layout.doors || []).map(d => ({ name: d.name, at: [(d.extent[0] + d.extent[2]) / 2, (d.extent[1] + d.extent[3]) / 2] })), ...(layout.furniture || []).map(f => ({ name: f.name, at: f.middle, seat: Boolean(f.seat) }))];
    return { made: made || [], problems };
  }

  // --- the steps ---------------------------------------------------------------------------------------------------------
  function start(row, work) { // one production works at a time (one GPU); the rest wait their turn
    const job = queue.then(async () => { running = row.id; try { await work(); } catch (error) { row.state = 'failed'; row.error = String(error?.message || error).slice(0, 500); log(row, '멈춤: ' + row.error); await save(row).catch(() => {}); } finally { running = null; } });
    queue = job.catch(() => {}); return job;
  }
  async function plan(row, options = {}) {
    row.state = 'planning'; row.error = ''; await save(row);
    const { made, problems } = await planRounds(row, options);
    if (options.only) { const at = row.cuts.findIndex(c => c.no === options.only), cut = made[0]; if (cut && !problems.length) { row.cuts[at] = { ...row.cuts[at], ...cut, planShown: false, status: 'waiting', takeId: '', recordId: '', startAssetId: '', error: '', earlier: [...(row.cuts[at].earlier || []), ...(row.cuts[at].assetId ? [row.cuts[at].assetId] : [])], assetId: '' }; } row.problems = problems; }
    else { const before = new Map((row.cuts || []).map(c => [c.no, c])); // (a cut keeps its card on the production canvas, and what it made before)
      row.cuts = made.map(c => ({ ...c, status: 'waiting', takeId: '', recordId: '', assetId: '', error: '', ...(before.get(c.no)?.cardId ? { cardId: before.get(c.no).cardId } : {}), ...(before.get(c.no)?.planId ? { planId: before.get(c.no).planId } : {}), earlier: [...(before.get(c.no)?.earlier || []), ...(before.get(c.no)?.assetId ? [before.get(c.no).assetId] : [])] })); row.problems = problems; }
    if (problems.length) { row.state = 'blocked'; row.step = ''; row.error = '방 구조 검사에서 고치지 못한 문제가 ' + problems.length + '개 남았어요.'; await save(row); return false; }
    row.step = ''; await save(row); return true;
  }
  async function dress(row) {
    row.state = 'outfits-making'; await save(row);
    for (const o of row.newOutfits || []) {
      if (o.outfitId) continue;
      const made = (await characters('POST', '/characters/' + encodeURIComponent(o.characterId) + '/outfits', { requestId: randomUUID(), environmentId: row.environmentId, name: o.name, wear: o.wear }))?.outfit;
      if (!made) throw fail(502, '의상 그림을 시작하지 못했어요.'); o.outfitId = made.id; row.outfitIds[o.characterId] = made.id; await save(row);
    }
    for (const o of row.newOutfits || []) for (let i = 0; i < 180; i += 1) {
      const now = (await characters('GET', '/characters/' + encodeURIComponent(o.characterId) + '/outfits/' + encodeURIComponent(o.outfitId)))?.outfit;
      if (now?.pending?.status === 'failed') throw fail(502, '의상 그림이 실패했어요: ' + (now.pending.error || ''));
      if (now?.assetId && now.pending?.status !== 'running') { o.assetId = now.assetId; break; }
      await wait(5000);
    }
    row.state = 'outfits'; row.step = ''; await save(row);
  }
  async function outfitList(row) {
    const out = [];
    for (const c of row.cast || []) {
      const id = row.outfitIds?.[c.characterId]; if (!id || String(id).startsWith('new:')) { out.push({ characterId: c.characterId, name: c.name }); continue; }
      const now = (await characters('GET', '/characters/' + encodeURIComponent(c.characterId) + '/outfits/' + encodeURIComponent(id)).catch(() => null))?.outfit;
      out.push({ characterId: c.characterId, name: c.name, outfitId: id, outfit: now?.name || '', wear: now?.wear || '', assetId: now?.assetId || '', kept: now?.approved === true, isNew: (row.newOutfits || []).some(o => o.outfitId === id) });
    }
    return out;
  }

  // One cut made: shoot, start picture, realization. Each step's id is kept, so a cut stopped half way goes on from there.
  async function makeCut(row, cut) {
    const step = async (status, text) => { cut.status = status; row.step = 'C' + cut.no + ' · ' + text; await save(row); await canvas.mark(row.boardId, cut.cardId, { status: 'running', step: text }); };
    const spec = { ...cut.spec, ...(row.outfitIds?.[cut.spec.characterId] ? { outfitId: row.outfitIds[cut.spec.characterId] } : {}), ...(cut.spec.partner ? { partner: { ...cut.spec.partner, ...(row.outfitIds?.[cut.spec.partner.characterId] ? { outfitId: row.outfitIds[cut.spec.partner.characterId] } : {}) } } : {}) };
    if (!cut.takeId) {
      await step('shooting', '촬영 준비');
      const items = (await house('', 'GET', {}, { view: 'library' })).data.items || [];
      const actor = items.find(r => r.kind === 'actor' && r.state === 'ready' && r.name === '마네킹 · 남자 · 보통 체형') || items.find(r => r.kind === 'actor' && r.state === 'ready' && /^마네킹/.test(r.name || ''));
      if (!actor) throw fail(409, '세트 스튜디오에 준비된 회색 마네킹이 없어요.');
      const take = (await house('/performances', 'POST', { requestId: randomUUID(), name: (row.title + ' · C' + cut.no).slice(0, 80), performance: { ...spec, actorId: actor.id, setId: row.setId } })).data;
      cut.takeId = take.id; await save(row);
    }
    await step('shooting', '촬영');
    for (let i = 0; ; i += 1) { const now = (await house('/' + cut.takeId)).data; if (now.state === 'failed' || now.error) throw fail(502, 'C' + cut.no + ' 촬영 실패: ' + (now.error || '')); if (now.model && now.state === 'ready') break; if (i > 360) throw fail(504, 'C' + cut.no + ' 촬영이 너무 오래 걸려요.'); await wait(5000); }
    if (!cut.planShown) { await canvas.plan?.(row, cut).catch(() => {}); cut.planShown = true; await save(row); }
    // A near cut (knee-up to a close-up) begins on its first picture: the framing is then the cut's, not the room picture's.
    const near = !['wide', 'full'].includes(cut.spec.shots?.[0]?.keys?.at(-1)?.size);
    if ((cut.startPicture || near) && !cut.startAssetId) { await step('picture', '첫 장면 그림'); cut.startAssetId = await canvas.startPicture(row, cut, firstView(cut.spec)); await save(row); }
    const start = cut.startAssetId?.startsWith('file:') ? { startImage: await canvas.dataUrl(row.boardId, cut.startAssetId.slice(5)) } : cut.startAssetId ? { startAssetId: cut.startAssetId } : {};
    if (!cut.recordId) {
      await step('realizing', '실사화 시작');
      const roles = { [spec.characterId]: 'walker', ...(spec.partner ? { [spec.partner.characterId]: 'partner' } : {}) };
      const started = (await house('/' + cut.takeId + '/realize', 'POST', { camera: 'shot-0', direction: spec.shots[0].direction, lines: cut.lines.map(l => ({ who: roles[l.who], line: l.line, how: l.how })).filter(l => l.who),
        characterId: spec.characterId, ...(spec.outfitId ? { outfitId: spec.outfitId } : {}), ...(spec.partner ? { partnerCharacterId: spec.partner.characterId, ...(spec.partner.outfitId ? { partnerOutfitId: spec.partner.outfitId } : {}) } : {}), ...start, environmentId: row.environmentId })).data;
      cut.recordId = started.id; await save(row);
    }
    for (let i = 0; ; i += 1) {
      const rec = ((await house('/' + cut.takeId + '/realize')).data.records || []).find(r => r.id === cut.recordId);
      if (!rec || ['failed', 'missing'].includes(rec.status)) { cut.recordId = ''; throw fail(502, 'C' + cut.no + ' 실사화 실패: ' + (rec?.error || '기록이 없어요')); }
      if (rec.status === 'done' && rec.assetId) { cut.assetId = rec.assetId; break; }
      await step('realizing', '실사화' + (Number.isFinite(rec.progress?.percent) ? ' ' + Math.round(rec.progress.percent) + '%' : ''));
      if (i > 720) throw fail(504, 'C' + cut.no + ' 실사화가 너무 오래 걸려요.'); await wait(5000);
    }
    cut.status = 'done'; cut.error = ''; log(row, 'C' + cut.no + ' 완성'); await save(row); await canvas.mark(row.boardId, cut.cardId, { assetId: cut.assetId });
  }
  async function make(row, { only = null } = {}) {
    row.state = 'making'; row.error = ''; await save(row);
    if (row.cuts.some(cut => !cut.cardId)) { const made = await canvas.board(row); row.boardId = made.boardId; row.joinId = made.joinId; for (const cut of row.cuts) { cut.cardId = made.cards[cut.no]; cut.planId = made.plans?.[cut.no] || cut.planId; } await save(row); }
    for (const cut of row.cuts) {
      if (rows.get(row.id)?.stopAsked) break;
      if (cut.status === 'done' || only && cut.no !== only) continue;
      try { await makeCut(row, cut); }
      catch (error) { cut.status = 'failed'; cut.error = String(error?.message || error).slice(0, 400); log(row, cut.error); await save(row); await canvas.mark(row.boardId, cut.cardId, { status: 'failed', error: cut.error }).catch(() => {}); }
    }
    if (row.stopAsked) { row.stopAsked = false; row.state = 'stopped'; row.step = ''; await save(row); return; }
    const failed = row.cuts.filter(c => c.status !== 'done');
    if (failed.length) { row.state = 'stopped'; row.step = ''; row.error = failed.map(c => 'C' + c.no).join(', ') + ' 컷이 완성되지 않았어요.'; await save(row); return; }
    row.step = '이어 붙이기'; await save(row); await canvas.join(row); row.state = 'done'; row.step = ''; log(row, '장면 완성'); await save(row);
  }

  async function approveAndMake(row) {
    for (const o of await outfitList(row)) { if (!o.outfitId || !o.assetId) throw fail(409, o.name + '의 의상 그림이 아직 없어요.'); if (!o.kept) await characters('POST', '/characters/' + encodeURIComponent(o.characterId) + '/outfits/' + encodeURIComponent(o.outfitId), { approved: true }); }
    if (row.auto) await canvas.outfits?.(row, await outfitList(row)).catch(() => {});
    row.outfitsApproved = stamp(); log(row, row.auto ? '의상 준비됨' : '의상 승인'); await save(row); await make(row);
  }
  // --- the API (screen, Canvas AI and MCP alike) ---------------------------------------------------------------------------
  const view = row => ({ ...row, running: running === row.id, cuts: (row.cuts || []).map(({ answer, ...cut }) => cut) });
  async function create(body) {
    const storyId = String(body?.storyId || ''), sceneId = String(body?.sceneId || ''), brief = stories.sceneBrief(storyId, sceneId);
    const setId = brief.scene.place?.setId; if (!setId) throw fail(409, '이 장면의 장소(세트 스튜디오의 무대)가 정해지지 않았어요.');
    const ai = plain(body?.ai) ? body.ai : {}; if (!String(ai.model || '').trim() || !String(ai.reasoning || '').trim()) throw fail(400, '계획을 세울 AI 모델과 생각 깊이를 골라 주세요.');
    const environmentId = canvas.environment(body?.environmentId); if (!environmentId) throw fail(409, '캔버스를 한 번 열어 그림과 영상을 만들 곳을 골라 주세요.');
    const row = { id: randomUUID(), ...(typeof body?.boardId === 'string' && body.boardId ? { boardId: body.boardId } : {}), ...(body?.auto === true ? { auto: true } : {}), storyId, sceneId, setId, title: `${brief.story.title} ${brief.episode.no}화 ${String(brief.sceneNo).padStart(2, '0')} ${brief.scene.title}`.trim(), environmentId, ai: { provider: ai.provider || 'claude', model: String(ai.model), reasoning: String(ai.reasoning) }, createdAt: stamp(), state: 'planning', step: '', cuts: [], log: [] };
    rows.set(row.id, row); await save(row);
    const note = String(body?.note || '').trim().slice(0, 1500);
    start(row, async () => { if (await plan(row, note ? { note } : {})) { await dress(row); if (row.auto) await approveAndMake(row); } });
    return view(row);
  }
  async function handle({ method, path, body = {}, query = null }) {
    const m = path.match(/^\/api\/canvas\/productions(?:\/([A-Za-z0-9_-]+))?(?:\/(outfits|approve-outfits|replan|stop|go|cuts\/(\d{1,3})\/redo))?$/); if (!m) return null;
    const [, id, action, cutNo] = m;
    if (!id && method === 'GET') { const storyId = query?.get?.('storyId'), sceneId = query?.get?.('sceneId'); return { data: { items: [...rows.values()].filter(r => (!storyId || r.storyId === storyId) && (!sceneId || r.sceneId === sceneId)).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(view) } }; }
    if (!id && method === 'POST') return { status: 202, data: await create(body) };
    const row = owned(id);
    if (!action && method === 'GET') return { data: view(row) };
    if (method !== 'POST' && action !== 'outfits') throw fail(405, 'POST로 요청해 주세요.');
    const busy = () => { if (running === row.id || ['planning', 'making', 'outfits-making'].includes(row.state)) throw fail(409, '이 장면은 지금 작업 중이에요. 멈춘 뒤에 다시 요청해 주세요.'); };
    if (action === 'outfits') return { data: { outfits: await outfitList(row) } };
    if (action === 'approve-outfits') { busy(); if (row.state !== 'outfits') throw fail(409, '승인할 의상이 아직 준비되지 않았어요.');
      start(row, () => approveAndMake(row)); return { data: view(row) }; }
    if (action === 'replan') { busy(); row.boardId = row.boardId || ''; start(row, async () => { if (await plan(row, { note: String(body?.note || '').slice(0, 1500) })) { if (row.outfitsApproved && !(row.newOutfits || []).some(o => !o.outfitId)) await make(row); else await dress(row); } }); return { data: view(row) }; }
    if (action === 'go') { busy(); if (!row.outfitsApproved) throw fail(409, '의상을 먼저 승인해 주세요.'); start(row, () => make(row)); return { data: view(row) }; }
    if (action === 'stop') { if (running === row.id) { row.stopAsked = true; await save(row); } return { data: view(row) }; }
    if (cutNo) { busy(); const no = Number(cutNo); if (!row.cuts.some(c => c.no === no)) throw fail(404, '그 컷이 없어요.'); const note = String(body?.note || '').trim().slice(0, 1500);
      start(row, async () => { if (await plan(row, { only: no, note })) { if (row.outfitsApproved) await make(row, { only: no }); else { row.state = 'outfits'; await save(row); } } }); return { data: view(row) }; }
    throw fail(405, '장면 제작에서 할 수 없는 요청이에요.');
  }
  return { load, handle, list: () => [...rows.values()].map(view), get: id => rows.get(id) ? view(rows.get(id)) : null };
}

// A cut's shooting plan in the person's words: who is where and moves where (by the room's doors and furniture), the camera,
// the length and the lines — what the cut card shows before the video is made.
const PLACE_KO = { 'bathroom door': '욕실 문', 'front door': '현관문', 'bedroom door': '침실 문', 'study door': '작업실 문', 'storeroom door': '창고 문', 'kitchen door': '주방 문', sofa: '소파', 'kitchen units': '주방', bed: '침대', table: '테이블', desk: '책상', chair: '의자', tv: 'TV장', shelf: '선반' };
const SIZE_KO = { wide: '와이드(방이 넓게)', full: '전신', knee: '무릎 위', waist: '허리 위', chest: '가슴 위', face: '얼굴', feet: '발' };
const HEIGHT_KO = { floor: '바닥 높이', low: '낮게', waist: '허리 높이', chest: '가슴 높이', eye: '눈높이', high: '높게', overhead: '머리 위에서' };
export function planWords(row, cut) {
  const s = cut.spec || {}, name = id => (row.cast || []).find(c => c.characterId === id)?.name || '?', marks = row.landmarks || [];
  const near = p => { if (!p) return ''; const best = marks.map(m => ({ ...m, d: Math.hypot(m.at[0] - p[0], m.at[1] - p[1]) })).sort((a, b) => a.d - b.d)[0]; if (!best) return ''; const ko = PLACE_KO[best.name] || best.name; return best.d < 0.9 ? ko + (best.seat && best.d < 0.6 ? '' : ' 앞') : ko + '에서 ' + best.d.toFixed(1) + 'm'; };
  const lines = [];
  const from = s.begin === 'sit' ? s.startSeat : s.start, to = s.end === 'sit' ? s.seat : s.stop, d = from && to ? Math.hypot(from[0] - to[0], from[1] - to[1]) : 0;
  lines.push('· ' + name(s.characterId) + ' — ' + (d < 0.15 ? (s.end === 'sit' ? near(to) + '에 앉아 있음' : near(to) + '에 서 있음') : (s.begin === 'sit' ? near(from) + '에서 일어나 ' : near(from) + '에서 ') + near(to) + '까지 ' + d.toFixed(1) + 'm ' + (s.end === 'sit' ? '걸어가 앉음' : '걸어감')));
  if (s.partner) { const p = s.partner, w = p.walk; lines.push('· ' + name(p.characterId) + ' — ' + (w ? near(p.at) + '에서 ' + near(w.to) + '까지 ' + (w.backward ? '뒷걸음질' : '걸어감') + ' (' + w.from + '~' + w.until + '초)' : near(p.at) + (p.pose === 'sit' ? '에 앉아 있음' : '에 서 있음'))); }
  const keys = s.shots?.[0]?.keys || [], k0 = keys[0], kN = keys.at(-1), where = k => k?.from?.at ? near(k.from.at) + ' 쪽 고정 위치' : k?.from ? name(k.from.who === 'partner' ? s.partner?.characterId : s.characterId) + ({ 0: ' 정면', 180: ' 뒤', 90: ' 왼쪽', '-90': ' 오른쪽' }[Math.round((k.from.angle || 0) / 90) * 90] || ' 비스듬히 앞') + ' ' + (k.from.distance || 2) + 'm, ' + (HEIGHT_KO[k.from.height] || '') : '';
  const moves = keys.length > 1 && JSON.stringify(k0?.from) !== JSON.stringify(kN?.from), follows = keys.some(k => k.from && !k.from.at);
  lines.push('· 카메라 — ' + (follows ? '인물을 따라감 · ' : moves ? '움직임 · ' : '고정 · ') + where(k0) + (moves ? ' → ' + where(kN) : '') + ' · ' + (SIZE_KO[kN?.size] || kN?.size || ''));
  lines.push('· 길이 ' + s.seconds + '초' + (cut.lines?.length ? '' : ' · 대사 없음'));
  for (const l of cut.lines || []) lines.push('· ' + name(l.who) + ' "' + l.line + '"');
  if (cut.startPicture) lines.push('· 인서트: 카메라 첫 장면에 인물을 그려 넣고 시작');
  return lines.join('\n');
}

// Where a cut's camera stands at its first frame and which way it looks (degrees from east towards north), from its first key.
export function firstView(spec) {
  const k = spec?.shots?.[0]?.keys?.[0]; if (!k) return null;
  let at;
  if (Array.isArray(k.from?.at)) at = k.from.at.slice(0, 2);
  else { const p = personAt(spec, k.from?.who === 'partner' ? 'partner' : 'walker', k.t || 0); if (!p) return null; const a = (p.faces + (k.from?.angle ?? 0)) * Math.PI / 180, d = k.from?.distance ?? 2; at = [p.at[0] + Math.cos(a) * d, p.at[1] + Math.sin(a) * d]; }
  const target = Array.isArray(k.look) ? k.look : (personAt(spec, k.look === 'partner' ? 'partner' : 'walker', k.t || 0)?.at || null);
  if (!target) return null;
  return { at, heading: Math.atan2(target[1] - at[1], target[0] - at[0]) * 180 / Math.PI };
}
