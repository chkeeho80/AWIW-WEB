// A character's angle set: their face from the front to nearly side-on, every fifteen degrees each way, taken from two short
// videos of them turning their head (made from their front picture, one turning toward each side of the picture).
//
// Why: a face turned toward someone else was drawn from a front picture alone and came out as another man, and a face
// turned forty-five degrees scores far below the person's front face even when it is them (Leo turning away: 0.81 facing the
// camera, 0.63 at about forty-five degrees, 0.46 nearly side-on — all the same video of him). So a turned face is drawn from,
// and held against, the picture of them at the same angle.
//
// How far a face is turned is read from where the nose tip sits between the eyes, against the width of the face (the face
// comparison gives it as "turn"): 0 facing the camera, negative toward the left of the picture, positive toward the right;
// about ±0.27 side-on. Measured on Leo's two videos it rose evenly with the turn on both sides.

export const EYES_SHUT = 0.7, ANGLE_STEP = 15, ANGLE_TARGETS = [-75, -60, -45, -30, -15, 0, 15, 30, 45, 60, 75], TURN_SIDE_ON = 0.27;

// Degrees from the measured turn (negative: the face points toward the left of the picture).
export const yawOf = turn => Math.round(Math.asin(Math.max(-1, Math.min(1, Number(turn) / TURN_SIDE_ON))) * 180 / Math.PI);

// The best frame for every angle: within half a step of it, the most alike to the person's front face among the frames
// at that angle (they are all of the same angle, so the one most like the front face is the clearest of them). Frames
// with no single readable face are left out.
export function pickAngles(frames = []) {
  const readable = frames.filter(row => row && row.status === 'ready' && Number.isFinite(row.turn) && Number.isFinite(row.score));
  // A frame caught mid-blink is left out: told not to blink, the person still blinked, and a closed-eyed face became an
  // angle. How open the eyes are is only compared among these frames of the same person: well under the usual, they are shut.
  const open = readable.map(row => row.eyes).filter(Number.isFinite).sort((a, b) => a - b), usual = open.length >= 5 ? open[Math.floor(open.length / 2)] : null;
  const ready = readable.filter(row => !(usual && Number.isFinite(row.eyes) && row.eyes < usual * EYES_SHUT)).map(row => ({ ...row, yaw: yawOf(row.turn) }));
  const out = [];
  for (const target of ANGLE_TARGETS) {
    const near = ready.filter(row => Math.abs(row.yaw - target) <= ANGLE_STEP / 2);
    if (!near.length) continue;
    const best = near.reduce((a, b) => (b.score > a.score ? b : a));
    out.push({ target, yaw: best.yaw, turn: best.turn, score: Math.round(best.score * 1000) / 1000, from: best.from, at: best.at, id: best.id });
  }
  // The set always has its eleven pictures: an angle the videos never quite reached (a head that stopped at sixty-five
  // degrees) takes the frame nearest to it that no other angle took — marked "near", with how far it really is turned.
  const used = new Set(out.map(row => row.id));
  for (const target of ANGLE_TARGETS) { if (out.some(row => row.target === target)) continue;
    const near = ready.filter(row => !used.has(row.id) && Math.sign(row.yaw || target) === Math.sign(target || row.yaw)).sort((a, b) => Math.abs(a.yaw - target) - Math.abs(b.yaw - target))[0];
    if (!near || Math.abs(near.yaw - target) > (Math.abs(target) >= 60 ? 25 : 15)) continue; used.add(near.id);
    out.push({ target, yaw: near.yaw, turn: near.turn, score: Math.round(near.score * 1000) / 1000, from: near.from, at: near.at, id: near.id, near: true }); }
  return out.sort((a, b) => a.target - b.target);
}
// The angles the videos did not reach (each side's, by sign): to make that side again.
// (A head turned as far as it goes with the shoulders still stops short of seventy-five: within fifteen degrees of it is the
// angle as near as it can be had, and is no reason to make the side again.)
export const missingSides = pictures => ['left', 'right'].filter(side => ANGLE_TARGETS.filter(target => side === 'left' ? target < 0 : target > 0).some(target => { const row = pictures.find(item => item.target === target); return !row || row.near && Math.abs(row.yaw - target) > 15; }));

// The picture of the set nearest a measured turn (null when the set is empty).
export function nearestAngle(pictures = [], turn = 0) {
  const yaw = yawOf(turn); let best = null;
  for (const row of pictures) if (Number.isFinite(row?.yaw) && (!best || Math.abs(row.yaw - yaw) < Math.abs(best.yaw - yaw))) best = row;
  return best;
}

// What the two videos are asked to show. Said by the side of the picture, never "his left": told "first to his left" the
// model turned him the other way. Holding the last second gives the most side-on frames.
export const turnWords = (side, further = false) => `${further ? 'Turn the head fully, ninety degrees: at the end the face is a clean side profile with only one eye seen. ' : ''}The same person from the picture, head and shoulders, in front of the same plain background, in the same soft even light. Their face stays relaxed and neutral, mouth closed, eyes open, no blinking. They start facing the camera and then very slowly and evenly turn only their head toward the ${side} side of the picture, all the way until we see their face in full profile (the nose pointing straight at the ${side} edge of the picture), and hold that profile still for the last second. They do not turn back. Only the head and neck turn: the chest and both shoulders keep facing the camera squarely the whole time and do not move (Jihu, told only that the body stays still, turned his whole body); the camera does not move or zoom. They do not speak. Sound: silence, no music.`;

// How far, and which way, a card's words turn a person's head (as a measured turn would read; 0 when they say nothing of
// it): "in profile" nearly side-on, "turned toward …", "looks at …", "three-quarter" about forty-five degrees. Which way is
// taken from "toward the left/right" in the sentence about them, else from where they are: whoever stands on the left and
// turns to someone turns toward the right of the picture.
export function expectedTurn(words, name, side = null, others = false, names = []) {
  // The sentences about them: those that name them, and the ones right after (told with "he", "his") until another is named.
  const text = String(words || ''), sentences = text.split(/(?<=[.!?:])\s+/), plain = value => /^[A-Za-z][A-Za-z0-9 .'-]*$/.test(value || ''), named = (part, who) => new RegExp(`\\b${who.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(part);
  let about = sentences; if (name && plain(name)) { about = []; let on = false; for (const part of sentences) { if (named(part, name)) on = true; else if (names.some(other => other !== name && plain(other) && named(part.slice(0, 30), other))) on = false; if (on) about.push(part); } }
  const said = (about.length ? about : sentences).join(' ').toLowerCase();
  // What the words say a face does NOT do is not a turn: "they do not look at each other and neither is in profile" turned
  // Minjun 75 degrees. A clause with not / no / never / neither / nor / without before it is left out; and words that keep the
  // face to the camera ("faces forward", "open to the camera", "look ahead") hold it there.
  const kept = said.replace(/\b(?:not|no|never|neither|nor|without|n't|instead of)\b[^.;:,]{0,60}/g, ' ');
  if (/\b(?:faces? (?:forward|ahead)|facing (?:forward|the camera)|open to the camera|square to the camera|look(?:s|ing)? (?:ahead|forward|straight ahead|at the camera|into the camera))\b/.test(kept) && !/\b(in profile|profile view|side-on|seen from the side)\b/.test(kept)) return 0;
  // ("His head AND shoulders are turned a quarter toward the left of the frame" said it and was missed by narrower words.)
  const how = /\b(in profile|profile view|side-on|seen from the side)\b/.test(kept) ? TURN_SIDE_ON * 0.93
    : /\b(three-quarters?|a quarter toward|quarter turn|turn(?:s|ed|ing)?\b[^.;]{0,40}\btoward|turn(?:s|ed|ing)? (?:his|her|their)? ?(?:head|face)|head[^.;]{0,30}\bturned|look(?:s|ing)? at|eyes (?:are )?on|toward each other|at each other|face each other|side of (?:his|her|their) face)\b/.test(kept) ? TURN_SIDE_ON * 0.7 : 0;
  if (!how) return 0;
  const way = said.match(/\btoward(?:s)? the (left|right)\b/) || said.match(/\b(left|right) (?:of|edge of) the (?:frame|picture)\b/);
  const sign = way ? (way[1] === 'left' ? -1 : 1) : others && side ? (side === 'left' ? 1 : -1) : 0;
  return sign ? Math.round(sign * how * 1000) / 1000 : 0;
}

// How alike is alike enough, by how far the face is turned. Measured on Leo and Jihu (the app's face comparison, SFace):
// the same person at the same angle (an approved reference held against the angle set) scored 0.82–0.96 facing the camera,
// 0.55–0.65 at about thirty degrees, 0.45–0.65 from forty-five degrees on; the other of the two, at the same angles,
// 0.60–0.62 facing the camera and 0.22–0.49 turned. So a turned face is not held to the front face's bar, and the front
// bar is above where another man already scores. "good": surely them; "fine": them, look closely below "good".
// A turned face must still be the same person when held against the front face: under this, its angle score does not count
// and the lower of the two is the score, so the face-fix pass and the AI see it as drifted.
export const FRONT_FLOOR = 0.45;
export const turnedScore = (byAngle, front) => Math.round((Number.isFinite(front) && front < FRONT_FLOOR ? Math.min(byAngle, front) : byAngle) * 100) / 100;
export const faceBar = angle => { const turned = Math.abs(Number(angle) || 0); return turned >= 40 ? { good: 0.55, fine: 0.45 } : turned >= 20 ? { good: 0.65, fine: 0.55 } : { good: 0.75, fine: 0.65 }; };
// The faces of a made picture under their drifted bar, said with the score and the bar ("Jihu's face 0.43, drifted under 0.55").
export const OTHER_PERSON = 0.45;
export const faceShort = face => { if (!face || !Number.isFinite(face.score)) return null; const rows = Array.isArray(face.people) && face.people.length ? face.people : [face];
  // Only a face that is another person is held against a picture (under OTHER_PERSON). The measure counts points of the face;
  // a person looking at the two pictures judges the whole: Qwen faces scored 0.75 that did not look like Leo, FLUX faces 0.6 that
  // did. Whether it looks like them is judged by looking, not by this number.
  const low = rows.filter(row => !row.far && Number.isFinite(row.score) && row.score < OTHER_PERSON); if (!low.length) return null;   // (a face far off is not held against them: FAR_FACE)
  return low.map(row => `${row.name ? row.name + "'s face" : 'The face'} ${row.score}, another person (under ${OTHER_PERSON})`).join('; '); };
