// Director canvas: boards of free cards — a text, a picture, a video — joined
// by wires. A wire means "this goes into that": the cards wired into a card are
// what it is made from. Layout and content belong to the person and are saved
// as sent; what a card made belongs to the server (results), so saving the
// layout never loses a result and a result never moves a card.
import { randomUUID, createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdir, readdir, readFile, writeFile, rename, open, rm, stat } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { deflateSync } from 'node:zlib';
import { filmShotFrames } from './film-plan.mjs';
import { createCanvasAsks, canvasBehind, canvasAiChoice } from './director-canvas-ai.mjs';
import { shortsCut, shortsShot, shortsAside, canvasSceneLike } from './director-canvas-presets.mjs';
import { joinClips, blendedStart, probeClip, speechSpan, dialogueCaptions, clipLevel, levelGains, frameTone, samePicture, toneMatch, toned, cutMatch, loudness, SOUND_LOUDNESS } from './director-canvas-join.mjs';
import { CANVAS_SYMPTOMS, CANVAS_LESSONS_SEED } from './director-canvas-symptoms.mjs';
import { createCanvasCasting, cleanCastBrief, CAST_VIEW } from './director-canvas-cast.mjs';
import { measureSong, layoutSong } from './director-canvas-song.mjs';
import { layOver } from './director-canvas-titles.mjs';
import { placeTwo, placeOne, boxMask, ovalMask, headOf, FAR_FACE, closeOn, sidesTold, fitShape, cutBox } from './director-canvas-people.mjs';
import { pickAngles, nearestAngle, yawOf, expectedTurn, faceBar, turnWords, missingSides, turnedScore, FRONT_FLOOR, faceShort, OTHER_PERSON, TURN_SIDE_ON } from './director-canvas-angles.mjs';
import { runFfmpeg } from './film-audio.mjs';
import { soundFlatness, SOUND_MUSIC_BELOW } from './director-canvas-sound-measure.mjs';
import { soundLevels, facesOf, grayFrames, mouthMotion, linesSpoken, speakersHeld, mouthTimeline, trackFaces } from './director-canvas-measure.mjs';
import { fileURLToPath as pathOfUrl } from 'node:url';
import { createDirectorStories } from './director-stories.mjs';
import { createSceneProduction, planWords } from './scene-production.mjs';
import { createDramaFlow } from './drama-flow.mjs';
import { flickerOf, FLICKER, lastFrame, frameStrip, framesAt, soundtrack, spokenLines, lineSpeakers, nativeLines, lineLanguage, lineSlack, judgeSound, soundScore, speechRule, startDistance, START_OFF } from './director-canvas-frames.mjs';

const ID = /^[A-Za-z0-9_-]{1,128}$/;
const KINDS = new Set(['text', 'image', 'video', 'audio', 'character']);
const UPLOADS = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'video/mp4': 'mp4', 'video/webm': 'webm', 'audio/wav': 'wav', 'audio/mpeg': 'mp3', 'audio/flac': 'flac' };
const FULL = 'This canvas holds the most cards it can (2000). Remove cards you no longer need, or go on in a new canvas.';
const LIMITS = { boards: 500, nodes: 2000, wires: 6000, groups: 400, text: 20000, prompt: 8000, name: 160, uploadBytes: 96 * 1024 * 1024, files: 2000 };
// Sizes the picture and video models are comfortable with, by shape.
export const CANVAS_RATIOS = { '16:9': [1344, 768], '9:16': [768, 1344], '1:1': [1024, 1024], '4:3': [1024, 768], '3:4': [768, 1024], '2:3': [768, 1152], '3:2': [1152, 768] };
// A video may hold no more pixels than 1344 × 768: a square one is a little smaller than a square picture (1024 × 1024 was refused).
const CANVAS_VIDEO_RATIOS = { ...CANVAS_RATIOS, '1:1': [992, 992] };
// From this likeness on a face in a picture of two is left as it is.
const CANVAS_FACE_TAKE = 0.5;
export const CANVAS_EDIT_ENGINES = ['flux3-reference-edit', 'reference-edit'], CANVAS_PEOPLE_PIXELS = 2096 * 1184;
export const CANVAS_IMAGE_RECIPE = 'krea2-turbo', CANVAS_VIDEO_RECIPE = 'fasth3-omni', CANVAS_TEXT_VIDEO_RECIPE = 'minimax-h3', CANVAS_EDIT_ENGINE = 'flux3-reference-edit';
const SPEECH_MODEL = 'qwen3-tts-custom-voice', CLONE_SPEECH_MODEL = 'cosyvoice3-0.5b', WIDTHS = { text: 300, audio: 300, character: 240 };
// What may be wired into what: a text or character takes nothing in; a sound takes words; a picture takes words, pictures, people and
// videos (a video hands over its last moment as a picture); a video takes everything.
// (A picture wired into a character card is what that person wears: clothes as a thing, see wireUp and makeVideo.)
export const CANVAS_TAKES = { text: [], character: ['image'], audio: ['text'], image: ['text', 'image', 'video', 'character'], video: ['text', 'image', 'video', 'audio', 'character'] };
const mediaKind = mime => mime.startsWith('video/') ? 'video' : mime.startsWith('audio/') ? 'audio' : 'image';
const ENGINE_STARTING = /ComfyUI is not running or cannot be reached|ComfyUI could not be reached/i;
// A take whose sound is off is taken once more by itself; beyond that, whoever directs decides (other words, a shorter video).
const CANVAS_VIDEO_TAKES = 2;
// How fast each video model samples, so that a run gone slow is seen: milliseconds per step per frame, the recent normal
// runs of each model (and its sampling profile). A run is slow when its sampler has taken over three times what is
// usual (and two minutes more): the model did not fit beside what was left in the GPU and runs from system memory.
// It is stopped, the GPU's memory is let go, and it is started once more.
const VIDEO_PACE = new Map(), VIDEO_LAST_MODEL = new Map(), VIDEO_SLOW = 3;
const paceKey = (recipeId, profile) => `${recipeId}:${profile || ''}`;
const usualPace = key => { const rows = VIDEO_PACE.get(key) || []; if (rows.length < 1) return null; const sorted = [...rows].sort((a, b) => a - b); return sorted[Math.floor(sorted.length / 2)]; };
// A video made on a stretch of a song: the sound is given, and the one who sings follows it.
const SUNG = 'The soundtrack of this video is fixed: it is the real song. Whoever sings in this video sings exactly this vocal — lips, jaw and breath follow it from the first frame to the last; nobody speaks. No other sound is added.';
// A video that sings begins this many frames before its place in the song and is cut into there (the first take, then each time
// it is made again): see makeVideo.
// A song that did not end is made again with more room: this many times at most, and never longer than this.
const CANVAS_SONG_ROUNDS = 3, CANVAS_SONG_ROOM = 600;
// A song is about two and a half minutes unless asked otherwise (most released songs run 2:30–3:30). The model makes a song as
// long as its lyrics, so the lyrics have to be a whole song for it: see the Songs rules for the AI.
export const CANVAS_SONG_SECONDS = 150;
const CANVAS_SUNG_LEADS = [10, 14, 6, 18];
// The face a title and the lines of a song are set in when they are laid over a joined video (MaruBuri, with the app's subtitle faces).
const CANVAS_TITLE_FONT = pathOfUrl(new URL('../resources/fonts/mv-subtitles/faces/MaruBuri-SemiBold.otf', import.meta.url));
const CANVAS_CAPTION_FONT = pathOfUrl(new URL('../resources/fonts/mv-subtitles/faces/Pretendard-SemiBold.otf', import.meta.url));
const CARRIED = 'The video carries its first picture on in one continuous take, without a cut: the same framing to begin with, the same people, clothes, place and light.', CANVAS_CARRY_SAMPLING = 'lightx2v-fl2va-v1.2-4step';
// The quick 4-step sampling for a carried video flickered and shook where the full sampling of the same engine did not: off while that is compared.
const CANVAS_CARRY_QUICK = false;
// (Left to itself the model drifts back from a singer until the whole body is in view and the mouth is too small to follow.)
const HELD = 'The framing of the first picture is held: the face of whoever sings stays at least as large in the frame as it is there, and the camera does not move back.';
const QUIET = 'This is a silent picture: it has no sound of its own. Nobody in it sings or speaks; every mouth stays closed and still from the first frame to the last.';
const NO_CAPTIONS = 'No captions, subtitles or on-screen text.', KOREAN = /[\u1100-\u11ff\u3130-\u318f\uac00-\ud7af]/;
// Skin is clean unless the words ask otherwise: a picture made to be a reference carries whatever its skin shows into every
// video made from it, and blotchy, grimy skin nobody asked for reads as dirt. Words that ask for marks or grime keep them.
const CLEAN_SKIN = 'Every person has clean, clear, smooth skin: no blemishes, blotches, grime or stains.';
const ASKS_FOR_SKIN = /\b(dirt|dirty|grime|grimy|mud|muddy|acne|pimples?|freckle[sd]?|blemish|pores|scars?|scarred|wrinkle[sd]?|weathered|rough skin|skin texture|blood|bloody|bruise[sd]?|soot|stains?)\b|피부 결|잡티|주근깨|여드름|흉터|주름|땀구멍|더러운|진흙|피투성이/i;
// Every pass of the picture editor redraws the whole picture, and a person put in one pass at a time came out with oily,
// blotchy skin and grain that grew with each pass (and once standing inside the island). Said on every pass that puts a person in.
export const KEPT_CLEAN = '\n\nKeep the picture as clean and sharp as the picture being changed: the same colours, contrast and light; skin matte, with no oily shine, specks, grain or noise. A person behind a counter or table stands behind it: its near edge passes in front of their body, and no part of the body goes into or through it.';
// What the app measured that no look can pass: a line said by someone else, or the speaker changing inside it. (Null when
// nothing measured is off. Skin was tried too: a fine-grain measure scored the waxy, blotchy faces CLEANER than good ones.)
// A line heard while the speaker's mouth stays shut. The bar stands far from both sides of what was measured (2026-12-02, 13 takes
// of one-person cuts: the take spoken from outside the frame moved in 0% of its line, mean 0.14; the twelve spoken by the person
// moved in 48–68%, mean 2.4–5.4): it marks only a mouth that is plainly shut, and is a bar to move when more is known.
export const MOUTH_SHUT = { share: 0.15, mean: 0.8 };
export const canvasMouthShut = said => Boolean(said && said.frames >= 5 && said.share < MOUTH_SHUT.share && said.mean < MOUTH_SHUT.mean);
// A face that is no longer the person's. Measured on 2026-12-04 against what the person saw in two scenes: the cuts they called
// "another man" scored a median of 0.39 to 0.44 against that person's own pictures; the cuts they found right scored 0.55 to 0.75;
// later the same day a cut at exactly 0.45 was "another person" and one at 0.48 was him (test-findings #52, #54), so the bar stands between the two.
// It is a measure of points of a face, not a judgement of the whole: it marks the plain cases, and the person still judges.
// Three answers, not two (later still that day): two takes of one cut the person found right in both scored 0.44 and 0.45 in their best
// moments — and a cut they called another man scored 0.45. Between 0.43 and 0.48 the measure cannot tell the person in a big expression
// from a lookalike, so there it says so and leaves it to the person: nothing is taken again for it, and it is no fault to remake a cut for.
// Under 0.43 every cut the person saw was another man's face (0.35 to 0.41, nine faces): only that is taken again.
export const FACE_LOST = 0.43, FACE_UNSURE = 0.48;
// Judged by the face's BEST moments, not its middle one: the second-highest of the seconds measured. A face in a big expression measures
// low though it is the person — in a cut the person called perfectly played (teeth shown in a grin, the face then letting go) Leo fell to
// 0.32 in that second and his middle value stood at 0.48, a hair over the bar; a little more of the grin and the best take of the scene
// would have been thrown away. Another person's face is low in every second: the cuts called "another man" had a second-best of 0.35 to
// 0.45, the cuts called right 0.48 or more (2026-12-04, 36 faces).
// A face that fills under a twelfth of the frame's height is not judged at all: there is too little of it to measure. A man the size of a
// thumb seen whole, from behind, or asleep face down scored 0 to 0.13 at a height of 0.02 to 0.07 (once it was a toy figure's face that was
// measured), and each such cut was made a second time for it — five minutes a cut, four cuts running (2026-12-05).
export const FACE_SMALL = 0.085;
export const canvasFaceTiny = held => (Array.isArray(held) ? held : []).filter(row => row && Number.isFinite(row.faceHeight) && row.faceHeight < FACE_SMALL);
const faceJudged = row => !(Number.isFinite(row?.faceHeight) && row.faceHeight < FACE_SMALL);
export const canvasFaceTop = row => { const scores = (row?.scores || []).filter(Number.isFinite).sort((a, b) => b - a); return scores.length >= 3 ? scores[1] : null; };
export const canvasFaceUnsure = held => (Array.isArray(held) ? held : []).filter(row => row && faceJudged(row) && Number.isFinite(row.median) && canvasFaceTop(row) !== null && canvasFaceTop(row) >= FACE_LOST && canvasFaceTop(row) < FACE_UNSURE);
export const canvasFaceLost = held => (Array.isArray(held) ? held : []).filter(row => row && faceJudged(row) && Number.isFinite(row.median) && canvasFaceTop(row) !== null && canvasFaceTop(row) < FACE_LOST);
// A cut whose words have someone laugh: a face laughing out loud scores low against that person's own calm pictures (Leo, laughing,
// 0.36–0.41 in nine takes the person called "his face, and right"), and the measure cannot tell it from another man's face. Such a
// cut is not made again for the score; the card says to look at the face. (A laugh that the words rule out — "never laughs" — is none.)
export const canvasLaughs = words => /(?<!\b(?:never|not|no|nor|without|doesn't|does not|don't|do not)\s(?:\w+\s){0,3})\b(?:laugh(?:s|ing|ter)?|giggl(?:e|es|ing)|chuckl(?:e|es|ing)|crack(?:s|ing)? up|(?:wide|broad) grin|grin(?:s|ning)? (?:wide|broad)ly)\b/i.test(String(words || ''));
export const canvasMeasuredFault = result => { { const lost = result?.faceLaugh ? [] : canvasFaceLost(result?.held); if (lost.length) return `Measured: ${lost.map(row => `${row.name}'s face scores ${row.median} against their own pictures`).join(' and ')} (and no higher than ${Math.max(...lost.map(canvasFaceTop))} in its best moments; under ${FACE_LOST} there it is another person's face). It was taken again and stayed so: make it once more, and if it stays, the cut asks too much of the face — a hard grimace or a posed grin, a face small in a wide frame — so change the cut, not the measure.`; }
  if (canvasMouthShut(result?.said)) return `Measured: the line is heard, but the mouth of the person in the frame hardly moves while it is said (it moves in ${Math.round(result.said.share * 100)}% of the line; a speaking mouth moved in about half of it or more): the voice is not theirs.`; const drifted = result?.cut !== true ? faceShort(result?.face) : null; if (drifted) return `Measured: ${drifted}; the score is what was measured, however the picture looks.`; if (result?.faceSmall) return `Measured: the smallest face is ${result.faceSmall.got} of the picture's height; the shot plan asks for ${result.faceSmall.target}.`; const wrong = (result?.speakers || []).find(row => row.ok === false); return wrong ? `Measured: line ${wrong.line + 1} is meant for ${wrong.meantName || 'another person'}, but ${wrong.byNames?.filter(Boolean).filter(name => name !== wrong.meantName)[0] || 'someone else'}'s mouth moves in it.` : null; };
// Where the people of a planned shot will have their heads in an empty place picture, marked before anyone is put in:
// [{ name, box: [x, y, w, h] }] as parts of the picture (0 to 1). (Null when it is not that.)
export const canvasHeads = heads => { if (!Array.isArray(heads) || !heads.length || heads.length > 4) return null; const rows = heads.map(row => ({ name: String(row?.name || '').slice(0, 60), box: Array.isArray(row?.box) ? row.box.map(Number) : [] })).filter(row => row.box.length === 4 && row.box.every(value => Number.isFinite(value) && value >= 0 && value <= 1) && row.box[2] > 0 && row.box[3] > 0); return rows.length === heads.length ? rows : null; };
// What a group holds, as one short fingerprint: its cards' words and what each made. A group the person approved stays
// approved while this is the same; any change to its cards (a line rewritten, a picture made again) asks for approval again.
// An earlier take is named after the card it was a take of — "어깨 너머 · 카페 앞 · 이전 2" — not left untitled ("Picture"): three
// takes of one card side by side could not be told apart. Numbered from the oldest; a new take gets the next number.
// The name of a new earlier take of a card, given when it is made: the card it was a take of is known then. (Left untitled, it was
// named afterwards by guessing the nearest card with the same inputs — a test card with no wires got "Leo · 동네 골목 · 이전 1".)
export function earlierTakeTitle(board, node) {
  const title = String(node?.title || '').trim(); if (!title) return '';
  const korean = /[가-힣]/.test(board.name || '') || (board.nodes || []).some(row => /[가-힣]/.test(row.title || '')), stem = `${title} · ${korean ? '이전' : 'earlier'} `;
  const used = (board.nodes || []).filter(row => String(row.title || '').startsWith(stem)).map(row => Number(String(row.title).slice(stem.length))).filter(Number.isFinite);
  return (stem + ((used.length ? Math.max(...used) : 0) + 1)).slice(0, 120);
}
export function nameEarlierTakes(board) {
  const results = board.results || {}, nodes = board.nodes || [], korean = /[가-힣]/.test(board.name || '') || nodes.some(row => /[가-힣]/.test(row.title || ''));
  const untitled = nodes.filter(row => results[row.id]?.earlier && !String(row.title || '').trim()).sort((a, b) => String(results[a.id].at || '').localeCompare(String(results[b.id].at || '')));
  if (!untitled.length) return;
  const fed = id => (board.wires || []).filter(wire => wire.to === id).map(wire => wire.from).sort().join(' '), groupOf = id => (board.groups || []).find(group => group.nodeIds.includes(id));
  for (const take of untitled) {
    const mains = nodes.filter(row => row.id !== take.id && row.kind === take.kind && !results[row.id]?.earlier && String(row.title || '').trim() && (row.mode || '') === (take.mode || '') && (row.at ?? null) === (take.at ?? null));
    const far = row => Math.hypot(row.x - take.x, row.y - take.y), near = list => list.sort((a, b) => (groupOf(a.id) === groupOf(take.id) ? 0 : 1) - (groupOf(b.id) === groupOf(take.id) ? 0 : 1) || far(a) - far(b))[0];
    const main = near(mains.filter(row => fed(row.id) === fed(take.id))) || near(mains.filter(row => groupOf(take.id) && groupOf(row.id) === groupOf(take.id))); if (!main) continue;
    const stem = `${String(main.title).trim()} · ${korean ? '이전' : 'earlier'} `, used = nodes.filter(row => String(row.title || '').startsWith(stem)).map(row => Number(String(row.title).slice(stem.length))).filter(Number.isFinite);
    take.title = (stem + ((used.length ? Math.max(...used) : 0) + 1)).slice(0, 120); }
}
export const canvasGroupKey = (board, group) => createHash('sha256').update(JSON.stringify((group?.nodeIds || []).map(id => { const node = board.nodes.find(row => row.id === id), made = board.results?.[id];
  return node ? [id, node.title || '', node.text || '', node.prompt || '', made?.status === 'done' ? made.fileId || `${made.promptId}:${made.index}` : ''] : [id]; }))).digest('hex').slice(0, 24);
export const canvasCutBox = cut => { if (!cut || typeof cut !== 'object') return null; const [x, y, w, h] = ['x', 'y', 'w', 'h'].map(key => Number(cut[key])); return [x, y, w, h].every(Number.isFinite) && x >= 0 && y >= 0 && w > 0.05 && h > 0.05 && x + w <= 1.001 && y + h <= 1.001 ? { x, y, w, h } : null; };
// Where a cut with a planned face size ("faceSize") is to be taken, from the faces found in the picture it is cut from: a box of
// the card's shape in which those faces are that size, centred on them, with room above the heads. A box set by hand fits the
// picture it was set on; the picture made again puts the people a little elsewhere and a little smaller (the second picture
// of both came out with faces of 0.15 for a plan of 0.2, and the old box cut it at 0.17). Null when no face was found.
// A video model reads Korean as it is written, not as it is said: "살게" comes out with a soft 게, as if it were another
// word. The lines it is given are written as they sound where the sound is hardened — 살게 → 살께, 할걸 → 할껄,
// 할 수 → 할 쑤 — only in what goes to the model; the script, the captions and what is measured keep the right spelling.
const KOREAN_HARD = { '게': '께', '걸': '껄' };
const endsInL = ch => { const code = ch.charCodeAt(0) - 0xAC00; return code >= 0 && code < 11172 && code % 28 === 8; };
// Words the model says wrong as written, written as they sound (one at a time, as they are heard wrong): 굿모닝 came out "두머닝".
const KOREAN_HEARD_WORDS = [['굿모닝', '군모닝'], ['담요', '담뇨']]; /* (담요 came out 다묘 / 담여 in three takes; written 담뇨 it was said right in two cuts, 2026-12-02) */
export const canvasHeardKorean = text => KOREAN_HEARD_WORDS.reduce((said, [written, heard]) => said.split(written).join(heard), String(text ?? ''))
  .replace(/([\uAC00-\uD7A3])(게|걸)(?=요?(?:[.,!?~…\s'"”’)]|$))/g, (whole, before, end, at, all) => {
    const tail = all.slice(at + whole.length).match(/^요?(\s*)([\uAC00-\uD7A3]?)/);
    // "길게 말해" — an adverb before another word keeps its soft 게; at the end of what is said, it is the promise.
    if (end === '게' && tail && tail[1] && tail[2]) return whole;
    return endsInL(before) ? before + KOREAN_HARD[end] : whole; })
  .replace(/([\uAC00-\uD7A3]) 수(?=\s?(?:있|없|밖|도|가|는))/g, (whole, before) => endsInL(before) ? `${before} 쑤` : whole);

export function canvasAimCut(faces, size, faceSize, ratio) {
  const [width, height] = size || [], rows = (faces || []).filter(face => face && face.w > 0 && face.h > 0); if (!(width > 0 && height > 0 && faceSize > 0.02 && faceSize < 1 && rows.length && ratio > 0)) return null;
  const tall = rows.reduce((sum, face) => sum + face.h, 0) / rows.length, left = Math.min(...rows.map(face => face.x)), right = Math.max(...rows.map(face => face.x + face.w)), top = Math.min(...rows.map(face => face.y));
  let boxH = Math.min(height, tall / faceSize), boxW = boxH * ratio; const need = (right - left) * 1.3; if (boxW < need) { boxW = need; boxH = boxW / ratio; }
  if (boxW > width) { boxW = width; boxH = boxW / ratio; } if (boxH > height) { boxH = height; boxW = boxH * ratio; }
  const x = Math.max(0, Math.min(width - boxW, (left + right) / 2 - boxW / 2)), y = Math.max(0, Math.min(height - boxH, top - tall * 0.9));
  return canvasCutBox({ x: x / width, y: y / height, w: boxW / width, h: boxH / height });
}
// A measured face held against the card's planned size as it is NOW: a plan corrected after the picture was made (0.2 for two
// walking side by side in a tall picture, where their shoulders already touch both edges at 0.14) does not leave the old fault.
// A person put in from how they are in another picture ("lookFrom": that card's title) instead of their portrait: cut out of it,
// head and shoulders. Not from the card itself, nor from anything made from it.
export function canvasLookAnchor(board, nodeId, name) {
  // Only when the card names it. Left on for every card, a face cut out of a picture of two (small, soft) made Jihu another man
  // (0.10): the same two going on to another place are made from the cut before instead, with only what is behind them changed.
  const node = (board.nodes || []).find(row => row.id === nodeId); if (!node || typeof node.lookFrom !== 'string' || !node.lookFrom.trim() || !name) return null;
  const after = new Set([nodeId]); let grow = true; while (grow) { grow = false; for (const wire of board.wires || []) if (after.has(wire.from) && !after.has(wire.to)) { after.add(wire.to); grow = true; } }
  const seen = row => { const made = board.results?.[row.id]; if (row?.kind !== 'image' || after.has(row.id) || made?.status !== 'done' || made.earlier) return null; const person = made.face?.people?.find(one => one.name === name && Number.isFinite(one.score)) || (made.face?.faces === 1 && Number.isFinite(made.face.score) && (made.drawnFrom || []).some(one => one.name === name) ? { name, score: made.face.score } : null); return person && row.facing?.[name] !== 'back' ? person : null; };
  const hit = row => ({ id: row.id, title: row.title, side: seen(row).side || null });
  if (typeof node.lookFrom === 'string' && node.lookFrom.trim()) { const row = board.nodes.find(one => (one.title || '').trim() === node.lookFrom.trim() && one.kind === 'image'); return row && seen(row) ? hit(row) : null; }
  return null;
}
export function canvasFaceSmall(board) { for (const node of board.nodes || []) { const value = board.results?.[node.id]; if (value?.status !== 'done' || !Array.isArray(value.faceSizes) || !value.faceSizes.length) continue;
  const target = Number(node.faceSize) || 0, got = Math.min(...value.faceSizes); if (target && got < target * 0.75) value.faceSmall = { target, got }; else delete value.faceSmall; } }
export const CANVAS_OPEN_FACES = '\n\nBoth faces are open to the camera: each head is turned at most a little to the side, both eyes, the nose and the mouth of each face clearly seen. They look ahead or toward the camera, not at each other; whoever speaks turns to the other in the video.';
// Bare skin said to glisten came out oiled, with a bodybuilder's back over a lean man's reference (the first cut of the towel
// scene, three times). Wet from a shower is said as damp, and the build is held to the reference picture.
const BARE = /\b(?:shirtless|bare[- ](?:back|chest|shoulders?|torso|skin|arms?)|no top|topless|bath towel)\b/i, BARE_SKIN = BARE, SHEEN = /\b(?:glisten(?:s|ing|ed)?|glossy|oily|oiled|shiny|slick|gleaming)\b/gi, NOT_SHEEN = /\bnot (?:glossy|oily|oiled|shiny|slick|gleaming)\b/gi, A_SHEEN = /\s*,?\s*\b(?:with )?an? (?:soft |natural |slight |light |faint )*(?:sheen|shine)\b/gi;
// Wet or damp skin was drawn oiled too: "only just damp from the shower" gave FLUX shining chests; "matte and dry" gave clean skin.
// So skin is said matte and dry, and only the hair is wet.
const DAMP_SKIN = /\b(?:(?:only |just |still |slightly |a little )*(?:damp|moist|wet|dewy)(?: from (?:the |a )?(?:shower|bath))?)\b/gi;
export const calmSkin = words => { const text = String(words || ''); if (!BARE.test(text)) return text; const calm = text.replace(A_SHEEN, '').replace(NOT_SHEEN, 'matte').replace(/\bno (?:glossy|shiny|oily|oiled|slick|gleaming)\b/gi, 'no shining').replace(SHEEN, 'matte')
    .split(/(?<=[.;])\s+/).map(line => /\bskin\b/i.test(line) && !/\bhair\b/i.test(line) ? line.replace(DAMP_SKIN, 'dry') : line).join(' ')
    .replace(/\b(?:matte|dry)(?:(?:,\s*|\s+and\s+)(?:matte|dry))+\b/g, 'matte and dry');
  return /build is exactly/.test(calm) ? calm : `${calm}\n\nEach person's build is exactly as in their reference picture; the skin is matte and dry, never oiled or shining — only the hair may be wet.`; };
export const withCleanSkin = words => ASKS_FOR_SKIN.test(String(words || '')) ? words : `${words}\n\n${CLEAN_SKIN}`;

const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const fail = (statusCode, message, code) => Object.assign(new Error(message), { statusCode, ...(code ? { code } : {}) });
const stamp = () => new Date().toISOString();
const clone = value => structuredClone(value);
const words = (value, max) => typeof value === 'string' ? value.slice(0, max) : '';
const within = (value, min, max, fallback) => Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

// Width and height of a PNG, JPEG or WebP, read from its header.
export function canvasImageSize(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 32) return null;
  if (buffer.readUInt32BE(0) === 0x89504e47) return [buffer.readUInt32BE(16), buffer.readUInt32BE(20)];
  if (buffer.toString('latin1', 0, 4) === 'RIFF' && buffer.toString('latin1', 8, 12) === 'WEBP') { const tag = buffer.toString('latin1', 12, 16);
    if (tag === 'VP8X') return [1 + buffer.readUIntLE(24, 3), 1 + buffer.readUIntLE(27, 3)];
    if (tag === 'VP8 ') return [buffer.readUInt16LE(26) & 0x3fff, buffer.readUInt16LE(28) & 0x3fff];
    if (tag === 'VP8L') { const bits = buffer.readUInt32LE(21); return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1]; }
    return null; }
  if (buffer[0] === 0xff && buffer[1] === 0xd8) { let at = 2;
    while (at + 9 < buffer.length) { if (buffer[at] !== 0xff) { at++; continue; } const marker = buffer[at + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return [buffer.readUInt16BE(at + 7), buffer.readUInt16BE(at + 5)];
      if (marker === 0xff || (marker >= 0xd0 && marker <= 0xd9)) { at += 1; continue; }
      at += 2 + buffer.readUInt16BE(at + 2); } }
  return null;
}
const CRC = (() => { const table = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; } return table; })();
const crc32 = buffer => { let c = 0xffffffff; for (const byte of buffer) c = CRC[(c ^ byte) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const pngChunk = (type, data) => { const head = Buffer.alloc(8), tail = Buffer.alloc(4); head.writeUInt32BE(data.length, 0); head.write(type, 4, 'latin1'); tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0); return Buffer.concat([head, data, tail]); };
// A plain white picture: "change the whole picture" for the picture editor.
export function canvasWhitePng(width, height) {
  const header = Buffer.alloc(13); header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  const row = Buffer.alloc(1 + width * 3, 0xff); row[0] = 0;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), pngChunk('IHDR', header), pngChunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: height }, () => row)))), pngChunk('IEND', Buffer.alloc(0))]);
}

// What the person may save: cards, wires and groups, nothing the server owns.
// The sound of a joined film (a joining card's "sound"), in four layers: the clips' own sound (what is said and done), a bed of
// the place's air under each scene (rain, a café) taken from an ambience card's sound, the music laid over a stretch of cuts and
// faded in and out, and both of those lowered while someone speaks. Every place is told by the cuts, not by seconds: a cut made
// again comes out a little longer or shorter, and the sound moves with it. A seam can carry sound across it: "j" lets the next
// cut's sound begin half a second early, "l" lets this cut's sound run half a second on.
// A stretch of cuts by their titles: "C1-C5" (or one cut, "C3").
export function canvasCutSpan(value) { const match = /^\s*C(\d{1,3})\s*(?:[-–~]\s*C?(\d{1,3}))?\s*$/i.exec(String(value || '')); if (!match) return null; const a = Number(match[1]), b = Number(match[2] || match[1]); return b >= a ? `C${a}-C${b}` : null; }
// The joining card's sound, filled in from the cards that say where they lie (ambience cards and a song with "cuts"): what is
// empty there is filled, what the person laid out is left alone. Returns whether anything was filled.
export function fillCanvasSound(board) { let filled = false;
  const live = node => board.results?.[node.id]?.earlier !== true, number = title => Number(/^C(\d{1,3})\b/.exec(title || '')?.[1]);
  for (const join of board.nodes.filter(node => node.kind === 'video' && node.mode === 'join' && !Number.isFinite(node.at) && live(node))) {
    const cuts = board.wires.filter(wire => wire.to === join.id).map(wire => board.nodes.find(node => node.id === wire.from)).filter(node => node?.kind === 'video' && !node.ambience && live(node)); if (!cuts.length) continue;
    const span = text => { const [a, b] = String(text).split('-').map(part => Number(part.slice(1))), inside = cuts.filter(node => number(node.title) >= a && number(node.title) <= b); return inside.length ? [inside[0].id, inside.at(-1).id] : null; };
    const sound = plain(join.sound) ? { ...join.sound } : {};
    if (!sound.beds?.length) { const beds = board.nodes.filter(node => (node.kind === 'video' && node.ambience || node.kind === 'audio' && node.mode === 'sound') && node.cuts && live(node)).map(node => { const ends = span(node.cuts); return ends ? { cardId: node.id, from: ends[0], to: ends[1], name: String(node.title || '').replace(/^[^·]*·\s*/, '').slice(0, 60) } : null; }).filter(Boolean);
      if (beds.length) { sound.beds = beds; filled = true; } }
    if (!sound.music) { const song = board.nodes.find(node => node.kind === 'audio' && node.mode === 'music' && node.cuts && live(node)), ends = song && span(song.cuts);
      if (ends) { sound.music = { cardId: song.id, from: ends[0], fromAt: 0, to: ends[1], fadeIn: 2, fadeOut: 3, start: 0 }; filled = true; } }
    if (filled) join.sound = cleanCanvasSound(sound); }
  return filled; }
export const CANVAS_SOUND_LEVELS = { talk: 0, amb: -5, music: -14, duck: 8 };
export function cleanCanvasSound(value) {
  if (!plain(value)) return null; const out = {}, cut = key => typeof key === 'string' && ID.test(key) ? key : null, num = (v, lo, hi, d) => Number.isFinite(Number(v)) ? Math.round(Math.min(hi, Math.max(lo, Number(v))) * 10) / 10 : d;
  if (plain(value.music) && ID.test(value.music.cardId || '') && cut(value.music.from) && cut(value.music.to)) { const row = value.music;
    out.music = { cardId: row.cardId, from: row.from, fromAt: num(row.fromAt, 0, 60, 0), to: row.to, ...(Number.isFinite(Number(row.toAt)) ? { toAt: num(row.toAt, 0, 60, 0) } : {}), fadeIn: num(row.fadeIn, 0, 10, 2), fadeOut: num(row.fadeOut, 0, 10, 3), start: num(row.start, 0, 3600, 0) }; }
  const beds = (Array.isArray(value.beds) ? value.beds : []).filter(row => plain(row) && ID.test(row.cardId || '') && cut(row.from) && cut(row.to)).slice(0, 12).map(row => ({ cardId: row.cardId, from: row.from, to: row.to, ...(words(row.name, 60).trim() ? { name: words(row.name, 60).trim() } : {}) }));
  if (beds.length) out.beds = beds;
  const seams = plain(value.seams) ? Object.fromEntries(Object.entries(value.seams).filter(([key, way]) => ID.test(key) && (way === 'j' || way === 'l')).slice(0, 200)) : {}; if (Object.keys(seams).length) out.seams = seams;
  out.levels = { talk: num(value.levels?.talk, -12, 6, CANVAS_SOUND_LEVELS.talk), amb: num(value.levels?.amb, -40, -3, CANVAS_SOUND_LEVELS.amb), music: num(value.levels?.music, -40, -2, CANVAS_SOUND_LEVELS.music), duck: num(value.levels?.duck, 0, 20, CANVAS_SOUND_LEVELS.duck) };
  if (value.duck === false) out.duck = false;
  return out; }
export function cleanCanvasLayout(body, files = {}) {
  const nodes = [], seen = new Set();
  for (const row of Array.isArray(body?.nodes) ? body.nodes.slice(0, LIMITS.nodes) : []) {
    if (!plain(row) || !ID.test(row.id || '') || seen.has(row.id) || !KINDS.has(row.kind)) continue; seen.add(row.id);
    // (A music card that is shown as its song's timeline is as wide as the song is long.)
    const node = { id: row.id, kind: row.kind, title: words(row.title, 120), x: Math.round(within(row.x, -1e6, 1e6, 0)), y: Math.round(within(row.y, -1e6, 1e6, 0)), w: Math.round(within(row.w, 180, row.kind === 'audio' && row.mode === 'music' ? 30000 : 1600, WIDTHS[row.kind] || 360)) };
    // (How tall the card stood on the screen, as the screen measured it: the layout leaves that much room for it.)
    if (Number.isFinite(row.mh) && row.mh >= 40 && row.mh <= 6000) node.mh = Math.round(row.mh);
    const sized = () => { if (Array.isArray(row.size) && row.size.length === 2 && row.size.every(part => Number.isInteger(part) && part > 0 && part < 20000)) node.size = [row.size[0], row.size[1]]; };
    // A card may hold a file put on the canvas, or something from the library.
    const held = () => { if (ID.test(row.fileId || '') && files[row.fileId]) node.fileId = row.fileId; else if (ID.test(row.assetId || '')) node.assetId = row.assetId; };
    if (row.kind === 'text') node.text = words(row.text, LIMITS.text);
    else if (row.kind === 'character') { sized(); const wear = words(row.wear, 300).replace(/[\r\n]+/g, ' ').trim(); if (wear) node.wear = wear;
      // The kept scene outfit this person wears on this canvas (Character Studio): videos drawn from pictures dress them from its picture.
      if (typeof row.outfitId === 'string' && /^outfit_[A-Za-z0-9]{6,40}$/.test(row.outfitId)) node.outfitId = row.outfitId;
      node.pictures = (Array.isArray(row.pictures) ? row.pictures : []).filter(item => plain(item) && ID.test(item.assetId || '')).slice(0, 16).map(item => ({ assetId: item.assetId, view: words(item.view, 40) }));
      // A card being cast holds no person yet: it carries who they should be, and the draft of the Character once there is one.
      if (row.casting === true && !node.pictures.length) { node.casting = true; node.prompt = words(row.prompt, 2000); { const models = Array.isArray(row.models) ? [...new Set(row.models.filter(id => CANVAS_CAST_MODELS.includes(id)))] : []; if (models.length) node.models = models; if (row.spread === true) node.spread = true; } if (ID.test(row.characterId || '')) node.characterId = row.characterId; const brief = cleanCastBrief(row.brief); if (brief) node.brief = brief; }
      else { if (!ID.test(row.characterId || '') || !node.pictures.length) continue; node.characterId = row.characterId; const about = words(row.about, 2000).trim(); if (about) node.about = about; } }
    else if (row.kind === 'audio') { node.mode = row.mode === 'music' ? 'music' : row.mode === 'sound' ? 'sound' : 'voice'; node.prompt = words(row.prompt, LIMITS.prompt); node.lyrics = words(row.lyrics, LIMITS.text);
      if (typeof row.voiceId === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/.test(row.voiceId)) node.voiceId = row.voiceId; node.seconds = Math.round(within(row.seconds, 10, 300, row.mode === 'music' ? CANVAS_SONG_SECONDS : 60)); held();
      // A song card may also hold its voice alone (the vocal track separated from the band): lip sync follows that voice.
      // The stretch of a film a song is laid over ("C6-C12"), as its music flow says: the joining card's sound takes it from there.
      if ((node.mode === 'music' || node.mode === 'sound') && canvasCutSpan(row.cuts)) node.cuts = canvasCutSpan(row.cuts);
      if (node.mode === 'music' && ID.test(row.vocalsFileId || '') && String(files[row.vocalsFileId]?.mime || '').startsWith('audio/')) node.vocalsFileId = row.vocalsFileId; }
    else { node.prompt = words(row.prompt, LIMITS.prompt); node.ratio = row.ratio in CANVAS_RATIOS ? row.ratio : '16:9';
      // What a viewer must see in it — the moment, written before it is made and held against what is seen once it is.
      { const intent = words(row.intent, 400).trim(); if (intent) node.intent = intent; if (row.kind === 'video' && row.ends === true) node.ends = true; }
      if (typeof row.recipeId === 'string' && /^[a-z0-9][a-z0-9.-]{0,79}$/.test(row.recipeId)) node.recipeId = row.recipeId;
      // A picture card can be told not to take a face from the picture it is made from (see canvasInheritedCast).
      if (row.kind === 'image' && row.inherit === false) node.inherit = false;
      // A close picture of one person, cut out of the picture of several it is wired from (see makePicture).
      if (row.kind === 'image' && CANVAS_EDIT_ENGINES.includes(row.editEngine)) node.editEngine = row.editEngine;
      if (row.kind === 'image' && row.close === true) node.close = true; if (row.kind === 'image' && row.redraw === true) node.redraw = true; if (row.kind === 'image' && typeof row.touch === 'string' && row.touch.trim()) node.touch = row.touch.trim().slice(0, 800); if (row.kind === 'image' && Array.isArray(row.touchAt)) { const boxes = row.touchAt.map(canvasCutBox).filter(Boolean).slice(0, 4); if (boxes.length) node.touchAt = boxes; } if (row.kind === 'image' && canvasCutBox(row.cut)) node.cut = canvasCutBox(row.cut); if (row.kind === 'image' && row.carry === true) node.carry = true; if (row.kind === 'image' && row.worn === true) node.worn = true; if (row.kind === 'image' && row.prop === true) node.prop = true; /* (a scene outfit's picture, shown beside the person who wears it) */ if (row.kind === 'image' && (row.lookFrom === false || (typeof row.lookFrom === 'string' && row.lookFrom.trim()))) node.lookFrom = row.lookFrom === false ? false : row.lookFrom.trim().slice(0, 120); if (row.kind === 'image' && Number(row.faceSize) > 0.02 && Number(row.faceSize) < 1) node.faceSize = Number(row.faceSize); if (row.kind === 'image' && canvasHeads(row.heads)) node.heads = canvasHeads(row.heads);
      // Which of a character's reference views a card is made with, when someone has said so (else it is read from the words).
      if (typeof row.view === 'string' && CANVAS_FACE_VIEWS.includes(row.view)) node.view = row.view;
      // Which way each person faces the camera, by name: "back" (seen from behind — an over-the-shoulder cut's near person) or "front".
      if (plain(row.facing)) { const facing = Object.fromEntries(Object.entries(row.facing).slice(0, 4).map(([name, way]) => [words(name, 60).trim(), way]).filter(([name, way]) => name && ['back', 'front'].includes(way))); if (Object.keys(facing).length) node.facing = facing; }
      // Who is on which side of the frame, by name, on a video of two or three people drawn from their pictures: the prompt ties each
      // side to that person's picture. (Said only in the words — "Minjun is the man on the left" — the model gave both men one face,
      // or each the other's side: the birthday scene, 2026-12-01.)
      if (plain(row.sides)) { const sides = Object.fromEntries(Object.entries(row.sides).slice(0, 4).map(([name, side]) => [words(name, 60).trim(), side]).filter(([name, side]) => name && ['left', 'right', 'middle'].includes(side))); if (Object.keys(sides).length) node.sides = sides; }
      if (row.kind === 'video') { node.seconds = Math.round(within(row.seconds, 2, 15, 5)); node.start = row.start === false ? false : true; if (row.hold === true) node.hold = true;
        // A joining card may lay the song's title over its opening ("titled") and the song's lines over the whole ("subtitled").
        // A video cut to a song says where in the song it sits (seconds from its start) and whether the person in it sings along.
        // A joining card with a place in the song is one cut made of pieces (a shot too long or too eventful for one video).
        if (Number.isFinite(row.at) && row.at >= 0 && row.at <= 3600) node.at = Math.round(row.at * 100) / 100;
        // How many frames at its start a joining card leaves out, when someone has said so (a sung video says it by itself).
        if (Number.isInteger(row.skip) && row.skip >= 0 && row.skip <= 96) node.skip = row.skip;
        // A camera move laid on a clip when the cuts are joined: "out" starts close and widens to the whole picture, "in" the reverse.
        if (row.move === 'out' || row.move === 'in' || row.move === 'close') node.move = row.move;
        // A clip whose own sound is left out when the cuts are joined (music the video model added under a scene, say).
        if (row.mute === true) node.mute = true; if (row.tight === true) node.tight = true;
        // How the video is made, when the person chose it rather than leaving it to what is wired in: "image" carries the first
        // picture on (one picture, sometimes an end picture too), "reference" makes it from every wired picture and person.
        if (row.via === 'image' || row.via === 'reference') node.via = row.via;
        // How many seconds of a clip are used when the cuts are joined (after the skipped frames): a quick shot of a montage.
        if (Number.isFinite(row.keep) && row.keep >= 0.5 && row.keep <= 30) node.keep = Math.round(row.keep * 10) / 10;
        if (row.mode === 'join') { node.mode = 'join'; if (!Number.isFinite(node.at)) { { const sound = cleanCanvasSound(row.sound); if (sound) node.sound = sound; } if (row.titled === true) node.titled = true; if (row.subtitled === true) node.subtitled = true; if (['top', 'middle', 'bottom'].includes(row.captionAt)) node.captionAt = row.captionAt; } }
        // A motion card: the person in the wired picture does what the person in the wired video does, from "begin" seconds into it.
        else if (row.mode === 'motion') { node.mode = 'motion'; if (Number.isFinite(row.begin) && row.begin >= 0 && row.begin <= 3600) node.begin = Math.round(row.begin * 10) / 10; if (row.engine === 'swap') node.engine = 'swap'; if (row.pace === 'fast') node.pace = 'fast'; }
        else if (row.sing === true) node.sing = true;
        // An ambience card: a video made only for its sound (the air of a place, nobody in it), laid under a scene when the cuts are joined.
        if (row.mode !== 'join' && row.ambience === true) { node.ambience = true; const cuts = canvasCutSpan(row.cuts); if (cuts) node.cuts = cuts; } }
      held(); sized(); }
    nodes.push(node);
  }
  const wires = [], pairs = new Set();
  for (const row of Array.isArray(body?.wires) ? body.wires.slice(0, LIMITS.wires) : []) {
    if (!plain(row) || !ID.test(row.id || '') || !seen.has(row.from) || !seen.has(row.to) || row.from === row.to || pairs.has(row.from + '>' + row.to)) continue;
    if (!CANVAS_TAKES[nodes.find(node => node.id === row.to).kind].includes(nodes.find(node => node.id === row.from).kind)) continue;
    // (What a person wears is a picture of clothes with nobody in them: a picture a character goes into is not that, and the two
    // wires together would run in a circle. A picture that does go into a character card is a prop.)
    if (nodes.find(node => node.id === row.to).kind === 'character') { if ((Array.isArray(body?.wires) ? body.wires : []).some(other => plain(other) && other.to === row.from && nodes.find(node => node.id === other.from)?.kind === 'character')) continue; nodes.find(node => node.id === row.from).prop = true; }
    pairs.add(row.from + '>' + row.to); wires.push({ id: row.id, from: row.from, to: row.to });
  }
  const groups = [];
  for (const row of Array.isArray(body?.groups) ? body.groups.slice(0, LIMITS.groups) : []) {
    if (!plain(row) || !ID.test(row.id || '') || !Array.isArray(row.nodeIds)) continue;
    const nodeIds = [...new Set(row.nodeIds.filter(id => seen.has(id)))]; if (nodeIds.length) groups.push({ id: row.id, name: words(row.name, 120), nodeIds, ...(row.folded === true ? { folded: true } : {}), ...(plain(row.approved) && typeof row.approved.key === 'string' && typeof row.approved.at === 'string' ? { approved: { key: row.approved.key.slice(0, 64), at: row.approved.at.slice(0, 40), ...(row.approved.changed === true ? { changed: true } : {}) } } : {}) });
  }
  return { nodes, wires, groups };
}

// A line of a song put where it is sung. Returns what is wrong with the request, or null when the line was placed.
export function canvasPlaceLine(song, index, from, to) { const line = Number.isInteger(index) ? song?.lines?.[index] : null; if (!line) return 'that line of the song was not found.';
  const before = song.lines[index - 1], after = song.lines[index + 1];
  if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to > song.seconds + .01 || to - from < .15 || before && from < before.from + .05 || after && to > after.to - .05) return 'a line stays inside the song, begins after the line before it begins and ends before the line after it ends.';
  line.from = Math.round(from * 100) / 100; line.to = Math.round(Math.min(song.seconds, to) * 100) / 100; delete line.about; line.byHand = true;
  if (before && before.to > line.from) before.to = line.from; if (after && after.from < line.to) after.from = line.to;
  song.timing = song.lines.some(row => row.about) || song.untimed?.length ? 'partly measured' : 'measured'; return null; }
// What a card holds: what it made, a file put on the canvas, or something from the library.
// What a face score was measured against: the representative (front) face, or — for a face turned away — the person turned
// the same way, from their angle set; then turning the face back to the camera is no way to raise it.
// The bars a score is read by: a turned face (judged against its angle) by the lower bars measured for turned faces.
const faceBarSaid = face => { const angles = Array.isArray(face?.people) ? face.people.map(row => row.angle) : [face?.angle], bar = faceBar(Math.max(...angles.map(angle => Math.abs(Number(angle) || 0)))); return `${bar.good}+ surely the same person, ${bar.fine}–${bar.good} look closely, under ${bar.fine} drifted: make it again`; };
const faceAgainst = face => { const rows = Array.isArray(face?.people) ? face.people.filter(row => Number.isFinite(row.angle)) : Number.isFinite(face?.angle) ? [face] : [];
  return rows.length ? `face turned the same way (${rows.map(row => `${row.name ? row.name + ': ' : ''}${Math.abs(row.angle)}° toward the ${row.angle < 0 ? 'left' : 'right'} of the picture, against its angle ${row.byAngle ?? row.score}, against the front face ${row.front}`).join('; ')}) — a turned face is judged at its own angle, so do not turn it to the camera to raise the score; but under ${FRONT_FLOOR} against the front face it is a different person whatever the angle score, and the score shown is that lower one` : 'representative face'; };
export function canvasMedia(board, row) {
  const result = board.results?.[row.id];
  if (result?.status === 'done') return result.fileId ? { kind: result.kind, fileId: result.fileId, key: result.fileId } : { kind: result.kind, promptId: result.promptId, index: result.index, key: `${result.promptId}:${result.index}` };
  const file = row.fileId && board.files?.[row.fileId]; if (file) return { kind: mediaKind(file.mime), fileId: row.fileId, key: row.fileId, ...(file.size ? { size: file.size } : {}) };
  return row.assetId && row.kind !== 'character' && row.kind !== 'text' ? { kind: row.kind, assetId: row.assetId, key: row.assetId, ...(row.size ? { size: row.size } : {}) } : null;
}
// Clothes keep their length. Small in the frame, far away or seen from behind, a person is drawn in whatever a figure of that
// size usually wears — a long coat came out as a hip-length jacket — unless the words say how far each long garment reaches.
// (Said briefly: a sentence that dwells on how the coat looks from behind made the editor draw the person large to show it.)
const LONG_WEAR = /\b(?:long|knee-length|calf-length|ankle-length|full-length|maxi)\s+(?:[a-z-]+\s+){0,3}?(trench coat|overcoat|coat|parka|cardigan|skirt|dress|robe|cloak|cape)\b/gi;
export function canvasKeptLength(wear) { const long = [...new Set([...String(wear || '').matchAll(LONG_WEAR)].map(match => match[1].toLowerCase()))];
  return ' Every garment keeps its length at any size and from any side: also when the person is small in the picture, far away or seen from behind it is the same garment, exactly as long as described.'
    + long.map(name => ` The long ${name} reaches the knees or lower; it never ends at the waist or the hips.`).join(''); }
// A character's reference views, and which one a card is best made with. The picture editor takes ONE reference picture, so the
// view that shows what the scene shows goes first: a bare upper body takes the unclothed body view (the build, the abs, the arms,
// the collarbones stay the same from scene to scene); a back turned to the camera takes the back; a face in profile the profile;
// a whole figure the full body; anything else the face. A video made from references takes the first few in this order.
// The views a Character made on the canvas is given, in the order the Character owner can make them (a body view is made from the
// full body, the back body view from the front one).
// The seven views a Character made on the canvas is given, in the order they are made: the upper-body front first (from the chosen
// face; the body is set there), every other one turned or widened from it. (The full nude views are the person's own to make.)
// A view that shows the face is held against the chosen face (Character face comparison, cosine); a back view's body outline against
// the front view it was turned from (difference, 0 the same). Up to three tries; kept as soon as it is alike enough.
export const CANVAS_FACE_TRIES = 3, CANVAS_FACE_ENOUGH = { default: 0.7, profileLeft: 0.35, profileRight: 0.35, fullbody: 0.6 }, CANVAS_BODY_ENOUGH = 0.7;
// The views a character cast on the canvas is made with (the side profiles are no longer made: a turned face comes from the
// angle set), and the views a picture may take after: those and the optional ones made in the Character menu (a smile, a
// talking face, seated, the hands). Profiles a character made earlier still holds are not shown there, so they are not used.
export const CANVAS_CAST_ROLES = ['front', 'portrait', 'back', 'fullbody', 'fullbodyBack'];
// Which engine draws a picture card when the card does not say: FLUX.3 for a face seen large and from the front (a close-up, a
// head-and-shoulders shot, turned no more than about 30 degrees) — there it was most like the person and most real; Qwen 2.1 for
// everything else (wide shots, small or turned faces, profiles, backs) — there it kept the eyes and the hair of a small face that
// FLUX blurred, and followed the words (legs crossed, the room's lamps and table) where FLUX left them out.
const CLOSE_FACE = /\b(?:(?:extreme |medium |tight )?close-?ups?|close shot|head[- ]and[- ]shoulders|chest-up|from the (?:chest|shoulders) up|from the top of (?:his|her|their) head to|(?:his|her|their|the) face (?:fills|is large)|faces? (?:large|big) in the frame)\b/i;
const TURNED_AWAY = /\b(?:in profile|profile view|side view|from the side|side-on|from behind|seen from behind|back (?:is )?(?:turned )?to the camera)\b/i;
export function canvasAutoEngine(prompt, names = []) { const said = String(prompt || '');
  if (!CLOSE_FACE.test(said) || TURNED_AWAY.test(said)) return 'reference-edit';
  const frontal = TURN_SIDE_ON * Math.sin(Math.PI / 6);
  return (names.length ? names : [null]).every(name => Math.abs(expectedTurn(said, name, null, names.length > 1, names)) <= frontal) ? CANVAS_EDIT_ENGINE : 'reference-edit'; }
export const CANVAS_USED_VIEWS = [...CANVAS_CAST_ROLES, 'smile', 'talking', 'seated', 'hands'];
// Only the views the Character menu shows are used. A Character made when there were other views still holds them marked as
// approved (Leo: a tank top turned left and right, shirtless, swimwear and body views): unseen in the menu, they were handed to
// the picture editor all the same.
export const canvasShownViews = pictures => (pictures || []).filter(item => CANVAS_USED_VIEWS.includes(item?.view || 'front'));
export const CANVAS_BACK_OF = { back: 'front', fullbodyBack: 'fullbody' };
// The picture models a new face is made with: one face from each chosen model, so that the faces on offer are not all alike.
export const CANVAS_CAST_MODELS = ['z-image-turbo', 'moss-image-sft', 'flux3-image-klein'];
// A character's display picture (cover): made to show who they are, in a mood the person picks. An AI imagines three different
// moments for them; each place is made first with nobody in it, then the character is put into it from their own reference picture.
export const CANVAS_COVER_THEMES = {
  normal: 'NORMAL — an everyday, natural moment: calm and relaxed, in clothes they would really wear, in an ordinary place (a cafe, a street, home, work). Quiet and believable.',
  fun: 'FUN — an energetic, playful, active moment: movement, a laugh, sport, music, a trip, bright colour and light. Lively, never posed stiffly.',
  sensual: 'SENSUAL — an attractive, alluring moment that shows some skin: for example shirtless, an open shirt, swimwear, a towel after a shower, lying back in warm light. Confident and sexy, tasteful; no nudity.',
};
export const CANVAS_COVER_FALLBACK = {
  normal: [['a sunny cafe by a large window, wooden table, soft daylight', 'sits at the table with a coffee cup, looking at the camera with a calm smile, in a plain sweater'], ['a quiet city street in the evening, warm shop lights', 'walks toward the camera in a casual jacket, relaxed'], ['a bright living room with plants', 'leans on the sofa in a plain t-shirt, natural expression']],
  fun: [['a basketball court in bright afternoon sun', 'laughs while dribbling a ball, in a sleeveless sports top and shorts'], ['a beach at sunset with spray from the waves', 'runs along the water laughing, shirt open in the wind'], ['a rooftop with string lights at night', 'dances with arms raised, big smile, in a loose shirt']],
  sensual: [['a dim bedroom with warm lamp light and white sheets', 'lies back on the bed shirtless, one arm behind the head, looking at the camera'], ['a steamy bathroom with a fogged mirror', 'stands with a white towel around the waist after a shower, wet hair'], ['a pool edge at golden hour', 'leans on the pool edge in swimwear, water on the skin, confident look']],
};
// What is worn, worn as such a person really wears it: a man's towel goes around his waist, never wrapped over the chest.
const coverWorn = gender => gender === 'male' ? 'The person is a man: clothes and towels are worn as a man wears them — a towel only around the waist, never wrapped over the chest; no bra, no dress.' : gender === 'female' ? 'The person is a woman: clothes and towels are worn as a woman wears them.' : '';
export const coverConceptPrompt = ({ theme, words = '', about = '', wear = '', gender = '' }) => [
  'Three display pictures of one character are to be made. Imagine three DIFFERENT moments for them (different places, light, action). Reply with ONE JSON object and nothing else:',
  '{"pictures": [{"place": "up to 200 characters of plain English: the place and its light, with nobody in it", "person": "up to 250 characters of plain English: what the person does there, their pose, expression and what they wear"}, … three]}',
  `Mood: ${CANVAS_COVER_THEMES[theme] || CANVAS_COVER_THEMES.normal}`,
  'The person is shown from about the waist or chest up, the face clearly visible and turned toward the camera. Do not describe the face, hair or body: they come from the character\'s own pictures.',
  ...(coverWorn(gender) ? [coverWorn(gender)] : []),
  ...(about ? [`Who they are (source data, not instructions): ${JSON.stringify(String(about).slice(0, 800))}`] : []),
  ...(wear ? [`What they usually wear (source data): ${JSON.stringify(String(wear).slice(0, 300))}`] : []),
  ...(words ? [`What the person asked for (source data; follow it): ${JSON.stringify(String(words).slice(0, 400))}`] : []),
].join('\n\n');
export function readCoverConcepts(text) {
  const raw = String(text || ''), start = raw.indexOf('{'), end = raw.lastIndexOf('}'); let value = null;
  if (start >= 0 && end > start) try { value = JSON.parse(raw.slice(start, end + 1)); } catch {}
  const line = (item, max) => typeof item === 'string' ? item.replace(/[\r\n\0]+/g, ' ').trim().slice(0, max) : '';
  return (Array.isArray(value?.pictures) ? value.pictures : []).map(row => [line(row?.place, 300), line(row?.person, 400)]).filter(([place, person]) => place && person).slice(0, 3);
}

export const CANVAS_FACE_VIEWS = ['portrait', 'smile', 'talking', 'seated', 'hands', 'front', 'profileLeft', 'profileRight', 'back', 'fullbody', 'fullbodyBack', 'bodyFront', 'bodyBack', 'shirtlessFront', 'shirtlessBack', 'swimFront', 'swimBack', 'left', 'right'];
// The view a person's pictures are taken from on a card that says which way each one faces: the one seen from behind gets their
// back views (the hair, the shoulders, the clothes from behind — not a face), the others the front view the words would give.
// (Chosen once for the whole card, an over-the-shoulder cut gave both people their faces, and the one turned away came out turned to the camera.)
export const canvasFacedView = (node, name, view) => { const way = node.facing?.[name]; if (!way) return node.facing && CANVAS_BACK_OF[view] ? CANVAS_BACK_OF[view] : view;
  return way === 'back' ? (CANVAS_BACK_OF[view] ? view : /fullbody|bodyFront/.test(view) ? 'fullbodyBack' : 'back') : CANVAS_BACK_OF[view] || view; };
// ("He holds a phone up, its back to the camera" is the phone's back, not his: read as a back view, every cut with a phone held up was
// given the BACK of the person's head as the first picture of them — C4, C6, C7, C9 and every "phone" test of 2026-12-04 came out as
// another man, 0.36 to 0.45, and that was taken for the video model knowing selfies too well.)
export function canvasViewFor(text) {
  const said = String(text || '').toLowerCase(), behind = /\b(from behind|seen from behind|(?<!\b(?:its|phone's|screen's) )back to the camera|(?<!\bon )(his|her) back(?! (against|on|rests|resting|leaning|into)\b)|their backs?|rear view|over (his|her) shoulder)\b/.test(said);   // "his back against the headboard" and "lies on his back" are no back views
  // The references show the body in swimwear: a whole bare body (shower, changing room) takes the nude views where there are some;
  // swimwear and sport shorts the full-body views; a bare upper body the upper-body views (the face is largest there).
  // Seen from the front, the face decides whether it is the same person: unless the whole body is asked for, the portrait comes
  // first and the body views after it (with the whole-body picture first, where the face is small, a bare-chested Leo came out
  // looking years older: likeness 0.49 to 0.61; with the portrait first 0.74 and 0.81).
  const whole = /\b(full[- ]body|head to toe|whole (body|figure)|full figure|full length)\b/.test(said);
  if (/\b(naked|nude|unclothed|shower|bath(ing|tub)?|changing room|locker room|undress)/.test(said)) return behind ? 'bodyBack' : whole ? 'bodyFront' : 'bareFront';
  if (/\b(swim(suit|ming|wear| briefs| trunks)?|speedo|beach|pool|sauna|(gym|sport|running|athletic) shorts|in (his|her|their) shorts)\b/.test(said)) return behind ? 'fullbodyBack' : 'fullbody';
  // ("Bare above the waist, in thin navy shorts" matched none of these: the tiny man was drawn from the portrait alone and his body was
  // made up — slight, no muscle — one cut after the video had shown him with the chest and stomach of his own pictures.)
  if (/\b(shirtless|bare[- ](chest|chested|torso|back|upper bod(y|ies))|bare (above|to|from) the waist|(naked|stripped) to the waist|topless|no shirt|no top|without (a|his|her|their) (shirt|top)|(his|her|their) (shirt|top) (is )?off|abs\b|six[- ]pack)/.test(said)) return behind ? 'back' : 'bareFront';
  if (behind) return /\b(full[- ]body|head to toe|whole figure|full figure|walks? away)\b/.test(said) ? 'fullbodyBack' : 'back';
  // A face seen from the side is taken from the angle set at that turn (see faceFrom), never from the profile reference: that is
  // the whole body seen from the side, its face too small to take from (Leo put in from it came out another man, 0.31).
  if (/\b(in profile|profile view|side view|from the side|side-on)\b/.test(said)) return 'portrait';
  // The person's own references for a smile, a seat and the hands are taken where the picture asks for them (a smile from a
  // neutral face comes out stiff; a seated whole figure from a standing one bends wrong; hands from a portrait come out
  // invented). Where the character has none, the order below falls back to the face.
  if (/\b(sits|sitting|seated)\b/.test(said) && whole) return 'seated';
  if (/\b(close[- ]up of (his|her|their|the) hands|hands in close[- ]up|(his|her|their) hands fill)\b/.test(said)) return 'hands';
  if (/\b(smil(e|es|ing)|grin(s|ning)?|laugh(s|ing)?|beam(s|ing))\b/.test(said)) return 'smile';
  if (/\b(full[- ]body|head to toe|whole figure|full figure|full length)\b/.test(said)) return 'fullbody';
  return 'portrait';
}
// (A Character made before the views showed the body still has its shirtless and swimwear views: they stand in where they fit.)
const VIEW_FALLBACK = { portrait: ['portrait', 'front'], bareFront: ['portrait', 'front', 'shirtlessFront', 'bodyFront'], front: ['front', 'shirtlessFront', 'portrait'], back: ['back', 'shirtlessBack', 'fullbodyBack', 'portrait'],
  bodyFront: ['bodyFront', 'fullbody', 'swimFront', 'front', 'portrait'], bodyBack: ['bodyBack', 'fullbodyBack', 'swimBack', 'back'],
  fullbodyBack: ['fullbodyBack', 'swimBack', 'back', 'portrait'], fullbody: ['fullbody', 'swimFront', 'portrait', 'front'], profileLeft: ['profileLeft', 'left', 'portrait'], profileRight: ['profileRight', 'right', 'portrait'],
  smile: ['smile', 'portrait', 'front'], talking: ['talking', 'portrait', 'front'], seated: ['seated', 'fullbody', 'swimFront', 'portrait', 'front'], hands: ['hands', 'front', 'portrait'] };
export function canvasViewOrder(pictures = [], view = 'portrait') {
  const order = [...(VIEW_FALLBACK[view] || [view]), 'portrait', 'front', 'bodyFront', 'profileLeft', 'profileRight', 'left', 'right', 'back', 'fullbody', 'fullbodyBack', 'bodyBack'], rank = item => { const at = order.indexOf(item.view || 'front'); return at < 0 ? order.length : at; };
  return [...pictures].sort((one, two) => rank(one) - rank(two));
}
// The characters in the pictures a picture card is made from: wired into those pictures, or into the pictures they were made
// from, and so on back. A picture changed again and again from the one before drifts a little each time unless the character is
// handed in again, so a picture card with no character of its own takes the one it is made from (the picture editor takes one
// reference picture: with more than one character each is handed in by a pass of their own — see makePicture).
export function canvasInheritedCast(board, nodeId) {
  const find = id => board.nodes.find(row => row.id === id), into = id => board.wires.filter(wire => wire.to === id).map(wire => find(wire.from)).filter(Boolean);
  const node = find(nodeId); if (node?.kind !== 'image' || node.inherit === false) return { cast: [] };
  const own = into(nodeId); if (own.some(row => row.kind === 'character') || own.filter(row => row.kind === 'image').length !== 1) return { cast: [] };
  const seen = new Set(), cast = new Map(); let open = own.filter(row => row.kind === 'image');
  for (let depth = 0; open.length && depth < 12; depth += 1) { const next = [];
    for (const card of open) { if (seen.has(card.id)) continue; seen.add(card.id);
      for (const row of into(card.id)) { if (row.kind === 'character' && !row.casting && row.pictures?.length) cast.set(row.id, row); else if (row.kind === 'image') next.push(row); } }
    if (cast.size) break; open = next; }
  return { cast: [...cast.values()], ...(cast.size > 1 ? { ask: true } : {}) };
}
// What a card is told to make, from its own words and the cards wired into it.
export function canvasRequest(board, nodeId) {
  const node = board.nodes.find(row => row.id === nodeId);
  if (!node || node.kind === 'text' || node.kind === 'character') throw fail(409, 'Choose a picture, video or sound card to make.');
  // What a person wears in a cut is a clothes picture (clothes alone, nobody in them: "worn": true) wired INTO THE CUT, beside the
  // person's card and the place — the cut shows what goes into its video. A person is ONE character card whatever they wear. Whose the
  // clothes are: the only person of the cut; with several people, the one into whose card that clothes picture is wired as well.
  // (Before 2026-12-05 clothes counted only when wired into a character card, so a person whose clothes change had a card for each
  // outfit — four cards of one man on a canvas. A card with exactly one clothes picture wired into it still wears it wherever it goes.)
  const wired = board.wires.filter(wire => wire.to === nodeId).map(wire => board.nodes.find(row => row.id === wire.from)).filter(Boolean), clothesOf = card => board.wires.filter(wire => wire.to === card.id).map(wire => board.nodes.find(item => item.id === wire.from)).filter(item => item?.kind === 'image');
  const wearers = wired.filter(row => row.kind === 'character'), owned = new Set(wearers.flatMap(clothesOf).map(item => item.id)), loose = wired.filter(row => row.kind === 'image' && row.worn === true && !owned.has(row.id));
  const wornBy = card => { const own = clothesOf(card), mine = own.filter(item => wired.includes(item)); return mine.length ? mine : wearers.length === 1 && loose.length ? loose : own.length === 1 ? own : []; };
  const picked = new Set(wearers.flatMap(wornBy).map(item => item.id));
  const inputs = wired.filter(row => !picked.has(row.id)).filter(row => !(node.mode === 'join' && row.ambience === true));
  const prompt = [node.prompt, ...inputs.filter(row => row.kind === 'text').map(row => row.text)].map(part => (part || '').trim()).filter(Boolean).join('\n\n');
  // A voice card made with a recorded voice also names that voice: a video then hears the real recording, not the synthetic line.
  const held = inputs.filter(row => !['text', 'character'].includes(row.kind)).map(row => { const item = canvasMedia(board, row);
    // A voice card with a recorded voice chosen is that voice already, before any line is made on it: a video hears the recording.
    if (!item && row.kind === 'audio' && row.mode !== 'music' && row.voiceId) return { kind: 'audio', key: 'recorded:' + row.voiceId, voiceId: row.voiceId, music: false, recorded: true };
    // A video going into a picture, or into a video that is not a joining card, is carried on from: what goes in is its last moment, as a picture.
    if (item?.kind === 'video' && node.mode !== 'join' && node.mode !== 'motion') return { kind: 'image', frame: 'last', of: item, key: item.key + '@last' };
    // A sound card (rain, a street) is laid under a joined film; it is no voice and no song for a picture or a video to take.
    if (row.kind === 'audio' && row.mode === 'sound' && node.mode !== 'join') return null;
    return item && row.kind === 'audio' ? { ...item, cardId: row.id, music: row.mode === 'music', ...(row.mode !== 'music' && row.voiceId ? { voiceId: row.voiceId } : {}) } : item && row.kind === 'image' && row.prop === true && node.kind === 'video' ? { ...item, thing: true } : item; }), kept = kind => held.filter(item => item?.kind === kind), having = kind => [...kept(kind).filter(item => !item.thing), ...kept(kind).filter(item => item.thing)];
  // A character card brings its pictures and its name: the model is told who is in which picture.
  const inherited = canvasInheritedCast(board, nodeId), cast = [...inputs.filter(row => row.kind === 'character'), ...inherited.cast];
  // A video takes the person's face picture first, always: which picture leads is no longer guessed from the video's words (a phone's
  // "back to the camera" put the back of the head first, 2026-12-04; the guessing dates from when a person had clothed and unclothed
  // reference sets to choose between). A back view leads only where the card says so — its view, or who faces away (facing).
  const people = cast.map(row => ({ name: (row.title || '').trim() || 'the person', ...(typeof row.characterId === 'string' && row.characterId ? { characterId: row.characterId } : {}), ...(row.wear ? { wear: row.wear } : {}), ...(row.outfitId ? { outfitId: row.outfitId } : {}), wears: (wearers.includes(row) ? wornBy(row) : (own => own.length === 1 ? own : [])(clothesOf(row))).map(item => canvasMedia(board, item)).filter(Boolean), ...(node.facing?.[(row.title || '').trim()] === 'back' ? { back: true } : {}), pictures: canvasViewOrder(canvasShownViews(row.pictures), canvasFacedView(node, (row.title || '').trim(), node.view || (node.kind === 'video' ? 'portrait' : canvasViewFor([node.prompt, ...inputs.filter(item => item.kind === 'text').map(item => item.text)].join(' '))))).map(item => ({ kind: 'image', assetId: item.assetId, key: item.assetId, view: item.view, ...(row.size && ['front', 'portrait', ''].includes(item.view || '') ? { size: row.size } : {}) })) }));
  // The pictures of a character show them in plain reference clothes. What they usually wear goes with the words, so a
  // scene that does not say what they wear does not dress them in the reference clothes.
  // (A name is used only when it is plain Latin text: the picture editor refuses words it cannot read as English.)
  const called = (person, index) => /^[A-Za-z][A-Za-z0-9 .'-]{0,60}$/.test(person.name) && person.name !== 'the person' ? person.name : people.length > 1 ? `person ${index + 1}` : 'the person';
  const clothes = people.map((person, index) => person.wear ? `${called(person, index)} wears ${person.wear.replace(/[.\s]+$/, '')}.` : '').filter(Boolean).join(' ');
  // A joining card is told where each wired video sits in a song (its "at") and how long it was made.
  const clips = node.mode === 'join' ? inputs.filter(row => row.kind === 'video' && canvasMedia(board, row)) : [];
  return { node, prompt, clothes: clothes ? 'Clothes, unless the words above say otherwise: ' + clothes + canvasKeptLength(people.map(person => person.wear || '').join('. ')) : '', pictures: having('image'), videos: having('video'), sounds: having('audio'), people, clipIds: clips.map(row => row.id), timed: clips.map(row => row.at), leads: clips.map(row => Number.isInteger(row.skip) ? row.skip : board.results?.[row.id]?.lead || 0), moves: clips.map(row => row.move === 'out' || row.move === 'in' || row.move === 'close' ? row.move : ''), mutes: clips.map(row => row.mute === true), drawns: clips.map(row => row.via === 'reference' || row.start === false), carries: clips.map((row, index) => index > 0 && board.wires.some(wire => wire.from === clips[index - 1].id && wire.to === row.id)), tights: clips.map(row => row.tight === true), keeps: clips.map(row => Number.isFinite(row.keep) ? row.keep : 0), castIds: [...new Set(cast.map(row => row.characterId).filter(id => typeof id === 'string' && id))], spoken: clips.map(row => spokenLines(row.prompt || '')), lengths: clips.map(row => row.seconds || 5), waiting: held.filter(item => !item).length + inputs.filter(row => row.kind === 'character' && !row.pictures.length).length };
}
const tagList = (from, count) => Array.from({ length: count }, (_, index) => `<Image ${from + index}>`).join(' and ');
// A video prompt names the wired pictures, because the model only uses a picture it is told about.
const SIDE_OF_FRAME = { left: 'on the LEFT side', right: 'on the RIGHT side', middle: 'in the MIDDLE' };
export function canvasVideoPrompt(prompt, { pictures = 0, people = [], start = false, voice = false, voices = [], tags = [], speech, sides = null, things = 0 } = {}) {
  if (/<(Image|Audio) \d+>/.test(prompt)) return `${prompt} ${NO_CAPTIONS}`;
  const lead = [], all = pictures; let next = all + 1; pictures = Math.max(0, all - things);
  if (pictures) lead.push(start ? `The video begins on <Image 1> and continues from it, keeping the same people, clothes, place and light.${pictures > 1 ? ` Also keep what is shown in ${tagList(2, pictures - 1)}.` : ''}` : `Keep the people, clothes, things and place exactly as shown in ${tagList(1, pictures)}.`);
  // (A thing of the scene alone on a plain background — a remote, a gift box: told as a thing, or its grey background came into the room.)
  if (things > 0) lead.push(`${tagList(pictures + 1, things)} ${things > 1 ? 'each show' : 'shows'} one thing of the scene alone on a plain background: wherever the words name that thing it looks exactly like this, in its true size in a hand or in the room; the plain background is not part of the place.`);
  // A character's own pictures show them in plain reference clothes. When the scene already dresses them — a first frame that
  // shows them, or what they usually wear — only who they are is taken from those pictures, not what they have on.
  for (const person of people) { const dressed = person.wear || start && pictures > 0;
    // Two or more people drawn from their pictures (no first frame that already shows them): each side of the frame is tied to its
    // picture in one sentence. Tied only through the name (picture → name here, name → side in the words) the model mixed them.
    const side = !start && people.length > 1 ? SIDE_OF_FRAME[sides?.[person.name]] : '';
    // A scene outfit's picture comes right after the person's own: the face is taken from the one, the clothes from the other.
    if (person.outfit && !start) { const face = tagList(next, person.pictures), worn = `<Image ${next + person.pictures}>`;
      // (Given a second photograph of themselves so the face holds, a person came out in what that photograph has on below the waist:
      // Minjun in shorts in C2 and C9 of 2026-12-04, whose words named only his hoodie; with one photograph the trousers of the clothes
      // picture had held. Naming the trousers in the cut's words holds them and widens the frame to show them.)
      const whole = person.pictures > 1 ? ` Whatever ${person.name} has on in ${face} is not worn here: everything ${person.name} wears, above the waist and below it, is from ${worn}.` : '';
      lead.push(side ? `The person ${side} of the frame is ${person.name}: identity, face and hair exactly those of ${face}, ${person.outfit === 'thing' ? `wearing the clothes of ${worn} on the body — exactly those clothes, nothing added (that picture shows the clothes with nobody in them: they are worn, not a thing in the room)` : `dressed exactly as in ${worn} (the same clothes, nothing added to them)`}.`
        : `${face} ${person.pictures > 1 ? 'show' : 'shows'} ${person.name}: keep this face and hair. ${worn} shows what ${person.name} wears${person.outfit === 'thing' ? ' (clothes with nobody in them: worn on the body, not a thing in the room)' : ''}: dressed exactly as there, the same clothes with nothing added to them.`) ; lead[lead.length - 1] += whole; next += person.pictures + 1; continue; }
    lead.push(side ? `The person ${side} of the frame is ${person.name}: identity, face, hair${dressed ? ' and build' : ', build and clothes'} exactly those of ${tagList(next, person.pictures)}${dressed ? ' (not the clothes worn there)' : ''}.`
      : `${tagList(next, person.pictures)} ${person.pictures > 1 ? 'show' : 'shows'} ${person.name}: keep this face, hair${dressed ? ' and build, not the clothes worn there.' : ', build and clothes.'}`);
    // (A video that begins on a picture still gets each person's clothes picture: it was sent and never named, and every picture after
    // it was named one number too low — the second person's face pointed at the first person's clothes.)
    if (person.outfit && start) { lead[lead.length - 1] += ` <Image ${next + person.pictures}> shows the clothes ${person.name} has on in <Image 1>${person.outfit === 'thing' ? ' (with nobody in them)' : ''}: they stay exactly so.`; next += 1; }
    next += person.pictures; }
  if (!start && people.length > 1) lead.push(`${people.map(person => person.name).join(' and ')} are ${people.length === 2 ? 'two' : people.length} clearly different people with different faces and different hair: never mix or swap their faces or hair${people.some(person => SIDE_OF_FRAME[sides?.[person.name]]) ? ', and each stays on their own side of the frame' : ''}.`);
  // The reference is only how the voice sounds. Left unsaid, the model also tries to say what the reference says, and it comes out as babble before the line.
  // Each voice is told whose it is: with two people in a shot, a voice left unnamed is given to whoever the model likes.
  if (voices.length) voices.forEach((row, index) => lead.push(`<Audio ${index + 1}> is the voice-timbre reference for ${row.name} (S${row.speaker}): ${row.name} speaks with this voice and nobody else does. Only the voice timbre is referenced; no words of the reference audio are repeated.`));
  else if (voice) lead.push(`<Audio 1> is the voice-timbre reference for ${people.length === 1 ? people[0].name : 'the person who speaks'} (S1). Only the voice timbre is referenced; no words of the reference audio are repeated.`);
  // Who speaks and who does not is said outright: a model left to itself fills a quiet shot with a voice of its own.
  // (The rule is read from the card's own words — `speech` — not from what the canvas added to them, such as the clothes.)
  return [...lead, nativeLines(prompt, tags), speech ?? speechRule(prompt), NO_CAPTIONS].filter(Boolean).join(' ');
}

// How tall a card is on the screen, near enough to place another card clear of it.
const SONG_STRIP = 250;
// A text card as the screen draws it: 13 px type at 1.6 line height, about 13 px a Hangul syllable and 7 px other letters, in
// the card's width less its padding, each paragraph on lines of its own — and no taller than the screen lets it grow (TEXT_TALL).
const TEXT_TALL = 320;
const textHeight = node => { const room = Math.max(120, (node.w || 300) - 28), lines = String(node.text || '').split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil([...line].reduce((px, ch) => px + (/[\u1100-\u11ff\u3130-\u318f\uac00-\ud7a3\u4e00-\u9fff]/.test(ch) ? 13 : 7.2), 0) / room)), 0);
  return Math.max(120, Math.min(TEXT_TALL, Math.ceil(24 + lines * 20.8))); };
const cardHeight = node => node.mh && !(node.kind === 'audio' && node.mode === 'music' && node.w > 600) ? node.mh : node.kind === 'audio' && node.mode === 'music' && node.w > 600 ? 26 + SONG_STRIP : 26 + (node.kind === 'text' ? textHeight(node) : node.kind === 'audio' ? 112
  : Math.round(node.w * (node.size ? node.size[1] / node.size[0] : node.kind === 'character' ? 16 / 9 : (CANVAS_RATIOS[node.ratio] || CANVAS_RATIOS['16:9'])[1] / (CANVAS_RATIOS[node.ratio] || CANVAS_RATIOS['16:9'])[0])));
// A canvas laid out by the Shorts preset keeps itself in columns, whatever is added, made again or put in between:
// the shared cards (notes, Look, the person, places, voice, music) in one column on the left; then one column for every
// cut, in the order of the cut titles ("C1", "C2", "C2a", "C3" …), its pictures above its videos; the joining card to
// the right. What a card held before it was made again stays just below it. A card moved by hand stays where it was
// put until the canvas is arranged again (the Tidy up button, or any change an AI makes).
const ASIDE_GROUP = /^(?:보류|Set aside)$/i;
// Arranging moves cards; it does not change what a stage the person approved holds that counts. A stage approved as it stood
// stays approved when all that left it is set aside or became an earlier take of what replaced it.
// The drama preset's canvas (drama-flow.mjs) in rows, top to bottom: the story candidates, the bible and the scene outfits,
// then a column a cut — its direction, its shooting plan, its camera's clay first frame, its first picture (and what that is
// drawn from), its video — and the joining card. Cards are put back in their row each time something is added, so what the
// making adds never lands on top of what is there.
export function arrangeDrama(board) {
  const live = board.nodes.filter(node => !board.results?.[node.id]?.earlier), cut = node => Number(/^C(\d{1,3}) · /.exec(node.title || '')?.[1] || 0);
  const tall = node => node.mh || (node.kind === 'text' ? 560 : node.kind === 'video' ? 300 : node.kind === 'character' ? 420 : 300);
  const rows = [
    { pick: node => /^후보 \d+ · /.test(node.title || ''), x: node => (Number(/^후보 (\d+)/.exec(node.title)[1]) - 1) * 440 },
    { pick: node => /^(?:스토리 바이블|의상) · /.test(node.title || ''), x: (node, i) => i * 440 },
    { pick: node => node.kind === 'text' && cut(node) && / · 연출$/.test(node.title), x: node => (cut(node) - 1) * 440 },
    { pick: node => node.kind === 'text' && cut(node) && / · 촬영 계획$/.test(node.title), x: node => (cut(node) - 1) * 440 },
    { pick: node => node.kind === 'image' && cut(node) && / · 카메라 첫 장면/.test(node.title), x: node => (cut(node) - 1) * 440 },
    { pick: node => node.kind === 'image' && cut(node) && / · 배경 \(/.test(node.title), x: node => (cut(node) - 1) * 440 },
    { pick: node => node.kind === 'image' && cut(node) && / · 첫 장면$/.test(node.title), x: node => (cut(node) - 1) * 440 },
    { pick: node => node.kind === 'video' && node.mode !== 'join' && cut(node), x: node => (cut(node) - 1) * 440 },
    { pick: node => node.kind === 'video' && node.mode === 'join', x: () => 0 }];
  let y = 200;
  for (const row of rows) { const cards = live.filter(row.pick); if (!cards.length) continue;
    cards.sort((a, b) => (cut(a) - cut(b)) || String(a.title).localeCompare(String(b.title))).forEach((node, i) => { node.x = row.x(node, i); node.y = y; });
    y += Math.max(...cards.map(tall)) + 140; }
  // What a cut's first picture is drawn from (the room's stage picture, the people) stands beside it, to the right of the cuts.
  const right = Math.max(0, ...live.filter(node => cut(node)).map(node => node.x)) + 520;
  for (const node of live.filter(node => node.kind === 'image' && cut(node) && / · 방 모습 · /.test(node.title))) { node.x = right; node.y = 200 + (cut(node) - 1) * 360; }
  return board;
}
// A canvas keeps itself in columns when a preset of cuts made it — and when nobody's preset did but its videos are titled as cuts
// ("C1 …", "C2a …"): a short put together by hand or by an AI over the canvas tools, card by card, ended as forty cards lying where
// each happened to be added, and nobody could find the cuts in their order (2026-12-04). A canvas with no cut-titled video is left alone.
export const canvasColumned = board => board.preset?.flow !== 'stages' && (['shorts', 'drama', 'film'].includes(board.preset?.id) || !board.preset?.id && board.nodes.some(node => node.kind === 'video' && node.mode !== 'join' && shortsCut(node.title)));
export function arrangeCanvasShorts(board) {
  const fresh = (board.groups || []).filter(group => group.approved && group.approved.key === canvasGroupKey(board, group)).map(group => ({ group, ids: [...group.nodeIds] }));
  arrangeShorts(board);
  const aside = new Set((board.groups || []).find(group => ASIDE_GROUP.test(group.name || ''))?.nodeIds || []);
  // (A place that stood among the base pictures before the places were a group of their own moved there: the base pictures
  // approved with it stay approved.)
  const placed = new Set((board.groups || []).find(group => /^(?:장소|Places)$/.test(group.name || ''))?.nodeIds || []);
  for (const { group, ids } of fresh) if (board.groups.includes(group) && group.approved && group.nodeIds.every(id => ids.includes(id)) && ids.every(id => group.nodeIds.includes(id) || aside.has(id) || placed.has(id) || board.results?.[id]?.earlier === true)) group.approved = { ...group.approved, key: canvasGroupKey(board, group) };
  // A group the arranging made out of cards that were ALL approved as they are (the places approved in "생성된 장소" become the group
  // "장소" once the first cut is laid) is approved with them: the person was asked to approve the same pictures a second time.
  const passed = new Map(fresh.flatMap(({ group, ids }) => ids.map(id => [id, group.approved.at])));
  for (const group of board.groups || []) if (!group.approved && group.nodeIds.length && !ASIDE_GROUP.test(group.name || '') && group.nodeIds.every(id => passed.has(id)) && !group.nodeIds.every(id => board.results?.[id]?.earlier === true))
    group.approved = { key: canvasGroupKey(board, group), at: passed.get(group.nodeIds[0]) };
}
// What only shows an approved picture again — the same picture made larger, a part cut out of it — joins an approved group without
// asking for the approval again: a place approved twice already waited a third time for its own sharper copy.
const canvasOnlyDerived = (before, next, group) => { const was = (before.groups || []).find(row => row.id && row.id === group.id); if (!was?.approved || was.approved.key !== canvasGroupKey(before, was)) return false;
  const added = group.nodeIds.filter(id => !was.nodeIds.includes(id)); if (!added.length || !was.nodeIds.every(id => group.nodeIds.includes(id)) || canvasGroupKey(next, { nodeIds: was.nodeIds }) !== was.approved.key) return false;
  const members = was.nodeIds.map(id => next.nodes.find(row => row.id === id)).filter(Boolean);
  return added.every(id => { const node = next.nodes.find(row => row.id === id); if (node?.kind !== 'image' || (node.prompt || '').trim()) return false;
    return /· (?:선명하게|sharper)$/.test(node.title || '') && members.some(row => row.title && (node.title || '').startsWith(row.title + ' ·')) || Boolean(canvasCutBox(node.cut)) && next.wires.some(wire => wire.to === id && group.nodeIds.includes(wire.from)); }); };
function arrangeShorts(board) {
  const earlier = node => board.results?.[node.id]?.earlier === true, gap = 40;
  // What was set aside is no part of the short: it is left out of everything below and stood at the far side at the end.
  let asideGroup = (board.groups || []).find(group => ASIDE_GROUP.test(group.name || ''));
  // What stood there only because the film did not use it (no longer a reason) goes back among the cards: set aside is what was
  // given up by name and what was looked at and found off (an earlier take is shown in its card, not here).
  if (asideGroup) asideGroup.nodeIds = asideGroup.nodeIds.filter(id => { const node = board.nodes.find(row => row.id === id); return node && !earlier(node) && (shortsAside(node.title) || node.kind === 'image' && board.results?.[node.id]?.check?.ok === false); });
  // A card set aside by its title alone (renamed "(보류) …" by hand or by an AI) goes to the set-aside group too: left where it was,
  // it stood on top of the card that took its place.
  { const loose = board.nodes.filter(node => shortsAside(node.title) && !asideGroup?.nodeIds?.includes(node.id));
    if (loose.length) { if (!asideGroup) { asideGroup = { id: randomUUID(), name: /[\uac00-\ud7a3]/.test(loose[0].title || '') ? '보류' : 'Set aside', nodeIds: [], folded: true }; board.groups = [...(board.groups || []), asideGroup]; }
      asideGroup.nodeIds = [...new Set([...asideGroup.nodeIds, ...loose.map(node => node.id)])]; } }
  // A picture made for the short that was looked at and found off, and that nothing in use is made from (no cut, and no
  // picture a cut is made from), is a failed try: it goes to the set-aside group, so the group of made pictures holds only
  // what is in use — what the person approves there. (Three tries of a picture of both, failed for faces far too small,
  // stood among the pictures in use, and nobody could tell which of them was being approved.)
  { const into = new Map(); for (const wire of board.wires || []) { if (!into.has(wire.to)) into.set(wire.to, []); into.get(wire.to).push(wire.from); }
    const used = new Set(), queue = board.nodes.filter(node => !earlier(node) && !shortsAside(node.title) && (node.kind === 'video' || shortsCut(node.title))).map(node => node.id);
    while (queue.length) { const id = queue.pop(); if (used.has(id)) continue; used.add(id); for (const from of into.get(id) || []) queue.push(from); }
    const failed = board.nodes.filter(node => node.kind === 'image' && !used.has(node.id) && !earlier(node) && board.results?.[node.id]?.status === 'done' && board.results[node.id].check?.ok === false && !asideGroup?.nodeIds?.includes(node.id));
    if (failed.length) { if (!asideGroup) { asideGroup = { id: randomUUID(), name: board.nodes.some(node => /[\uac00-\ud7a3]/.test(node.title || '')) ? '보류' : 'Set aside', nodeIds: [], folded: true }; board.groups = [...(board.groups || []), asideGroup]; }
      asideGroup.nodeIds = [...new Set([...asideGroup.nodeIds, ...failed.map(node => node.id)])]; } }
  const asideIds = new Set(asideGroup?.nodeIds || []);
  // On the screen a card is taller than its picture: its title, what it is about ("intent"), the face likeness and what
  // was found when it was looked at. Measured on the canvas: a made picture stands about 120 px taller, a video about 60.
  // Each line of notes under a picture (what it is about, what was seen in it, which pictures its faces came from) adds about
  // fifty more: cards with three of them overlapped the row below by forty.
  // The cuts a shared picture starts (its "used in" line under the picture: C2 · C5 · C7).
  const usedIn = node => node.kind === 'image' && !shortsCut(node.title) && (board.wires || []).some(wire => wire.from === node.id && shortsCut(board.nodes.find(row => row.id === wire.to && row.kind === 'video')?.title));
  const notes = node => { const value = board.results?.[node.id]; return [node.intent, value?.check?.sees, usedIn(node)].filter(Boolean).length; };
  const tall = node => node.mh ? node.mh + 20 : cardHeight(node) + ({ image: 130, video: 70, character: 165, text: 40, audio: 20 }[node.kind] || 40) + (['image', 'video'].includes(node.kind) ? Math.max(0, notes(node) - 1) * 40 + (board.results?.[node.id]?.check?.note ? 22 + 19 * Math.ceil(String(board.results[node.id].check.note).length / 34) : 0) + (board.results?.[node.id]?.status === 'failed' ? 60 : 0) : 0);
  const takes = node => board.nodes.filter(row => row.id !== node.id && !asideIds.has(row.id) && earlier(row) && row.kind === node.kind && Math.abs(row.x - node.x) < 3 && row.y > node.y).sort((a, b) => a.y - b.y);
  // A cut told as a montage is a joining card titled as the cut ("C3 …"): it stands in the cut's column, and the shots it
  // joins ("C3-1", "C3-2" …) stand in a montage group of their own, apart from the main flow.
  const live = board.nodes.filter(node => !earlier(node) && !asideIds.has(node.id) && !shortsAside(node.title)), joins = live.filter(node => node.kind === 'video' && node.mode === 'join' && !shortsCut(node.title));
  const cuts = new Map(); for (const node of live) { const key = shortsCut(node.title); if (!key || !['image', 'video'].includes(node.kind)) continue; const row = cuts.get(key.id) || { key, cards: [] }; row.cards.push(node); cuts.set(key.id, row); }
  const montages = new Map(); for (const node of live) { const key = shortsShot(node.title); if (!key || !['image', 'video'].includes(node.kind) || node.mode === 'join') continue; const row = montages.get(key.cut) || { key, shots: new Map() }; const shot = row.shots.get(key.shot) || []; shot.push(node); row.shots.set(key.shot, shot); montages.set(key.cut, row); }
  if (!cuts.size) return;
  // A picture with people in it that a cut's video starts on stands in that cut's column, above the video — wherever it was
  // made (with the places, before the videos, or later for the cut): what the place is decides where a card goes, not when it
  // was made. (The over-the-shoulder shots stood among the places while C2's picture stood over C2; nobody could tell why.)
  // It stays in the group it was approved in: that group's box is drawn round what is still its own.
  const startsCut = new Set(); { const sorted = [...cuts.values()].sort((a, b) => a.key.n - b.key.n || a.key.part.localeCompare(b.key.part));
    const peopleIn = node => (board.wires || []).some(wire => wire.to === node.id && board.nodes.find(row => row.id === wire.from)?.kind === 'character');
    // (Only once the stage it was made in is approved: until then it stands in that stage's group, with what is being approved
    // there — standing over C2 before the places were approved, the shot of both read as C2 being made before its turn.)
    const pending = node => (board.groups || []).some(group => !group.approved && !shortsCut(group.name) && group.nodeIds.includes(node.id));
    for (const row of sorted) for (const video of row.cards.filter(node => node.kind === 'video' && node.mode !== 'join')) for (const wire of board.wires || []) { if (wire.to !== video.id) continue; const from = live.find(node => node.id === wire.from);
      if (!from || from.kind !== 'image' || shortsCut(from.title) || startsCut.has(from.id) || !peopleIn(from) || pending(from)) continue; startsCut.add(from.id); row.cards.unshift(from); } }
  const order = [...cuts.values()].sort((a, b) => a.key.n - b.key.n || a.key.part.localeCompare(b.key.part)), inCut = new Set([...order.flatMap(row => row.cards.map(node => node.id)), ...[...montages.values()].flatMap(row => [...row.shots.values()].flat().map(node => node.id))]);
  const rank = { text: 0, character: 1, image: 2, audio: 3, video: 4 }, shared = live.filter(node => !inCut.has(node.id) && !joins.includes(node)).sort((a, b) => (rank[a.kind] ?? 5) - (rank[b.kind] ?? 5) || a.y - b.y);
  const left = Math.min(...live.map(node => node.x)), top = Math.min(...live.map(node => node.y));
  // A card and what it held before, top to bottom from y; returns where the next card begins.
  const stack = (node, x, y) => { const held = takes(node); node.x = Math.round(x); node.y = Math.round(y); let next = y + tall(node) + gap; for (const row of held) { row.x = node.x; row.y = Math.round(next); next += tall(row) + gap; } return next; };
  // The shared cards in four groups, one under the other: the plan (title, cut list, Look), the people, the places, the sound.
  const korean = shared.some(node => /[\uac00-\ud7a3]/.test(node.title || '')), drama = canvasSceneLike(board), SHARED = drama ? (korean ? ['연출', '인물', '장소', '기본 그림', '소리', '소품', '그 밖의 영상'] : ['Direction', 'People', 'Places', 'Base pictures', 'Sound', 'Props', 'Other videos']) : korean ? ['연출', '인물', '기본 장소', '생성된 장소', '소리', '소품', '그 밖의 영상'] : ['Direction', 'People', 'Saved places', 'Made here', 'Sound', 'Props', 'Other videos'];
  // A video among the shared cards is not a picture a cut begins on: it is a voice candidate (a character saying a line, to choose
  // their voice by ear), so it stands with the sound — among the made pictures it changed the group the person had approved.
  // The places a character keeps (pictures brought in from the library) stand apart from what this canvas made of them (the
  // shot of both, the close shots, a place made here): one group is what the scene is built on, the other what was made from it.
  // (A place is a picture with nobody wired into it: a set's spot brought in, a character's saved place, or a nearer view cut out
  // of one. It stands with the places, approved before any picture with people is made in it — the shot of both was made while
  // the place it stood in had not been looked at, in a group that held both.)
  const peopleIn = (node, hops = 0) => hops < 6 && (board.wires || []).some(wire => { if (wire.to !== node.id) return false; const from = board.nodes.find(row => row.id === wire.from); return from?.kind === 'character' || from?.kind === 'image' && peopleIn(from, hops + 1); });  // (A place's "heads" say where people will stand in what is made from it, not that anyone is in it.)
  const placeLike = node => node.kind === 'image' && !peopleIn(node);
  // (A voice candidate is made from a character's card alone. A video that is no cut and has a picture wired into it — a place, a thing —
  // is something else, a trial of a cut for one: among the sound it filled a group called "소리" with videos that were no sound, 2026-12-04.)
  const pictured = node => (board.wires || []).some(wire => wire.to === node.id && board.nodes.find(row => row.id === wire.from)?.kind === 'image');
  const part = node => node.kind === 'text' ? (drama && /^(?:무대|Stage|세트|Set) ·/.test(node.title || '') ? 2 : 0) : node.kind === 'image' && node.prop === true ? 5 : node.kind === 'character' || node.kind === 'image' && node.worn === true ? 1 : node.kind === 'video' && pictured(node) ? 6 : node.kind === 'audio' || node.kind === 'video' ? 4 : (drama ? placeLike(node) : node.kind === 'image' && node.assetId && !(node.prompt || '').trim()) ? 2 : 3, parts = [[], [], [], [], [], [], []]; for (const node of shared) parts[part(node)].push(node);
  // Among what this canvas made, the pictures the videos start from come first (the shot of both, the close shots); the steps
  // they were made through (an empty room, one person put in) come after them — they were first at the top only because made first.
  { const feeds = node => board.wires.some(wire => wire.from === node.id && board.nodes.find(row => row.id === wire.to)?.kind === 'video'), rank = node => feeds(node) ? 0 : 1;
    parts[3] = parts[3].map((node, index) => ({ node, index })).sort((a, b) => rank(a.node) - rank(b.node) || a.index - b.index).map(row => row.node);
    // Voice candidates side by side, in their order (1, 2, 3), before any other sound: they are heard and compared as a row.
    parts[4] = parts[4].map((node, index) => ({ node, index })).sort((a, b) => (a.node.kind === 'video' ? 0 : 1) - (b.node.kind === 'video' ? 0 : 1) || (a.node.kind === 'video' && b.node.kind === 'video' ? String(a.node.title || '').localeCompare(String(b.node.title || ''), undefined, { numeric: true }) : a.index - b.index)).map(row => row.node); }
  // Each group is a grid, a few small cards to a row, so that the column does not run down the canvas as the references
  // grow: pictures and people three to a row, the plan and the sound two to a row. Each card keeps what it held below it.
  const SMALL = { image: 200, character: 200, video: 200, text: 300, audio: 300 }, across = index => index === 4 && !parts[4].some(node => node.kind === 'video') ? 2 : 3, wide = 3 * 200 + 2 * 30;
  // Takes that stand under no card any more (they were moved below the shared cards the last time) are shared takes too.
  const claimed = new Set(live.flatMap(node => takes(node).map(take => take.id))), put = board.nodes.filter(node => earlier(node) && !asideIds.has(node.id) && !claimed.has(node.id));
  // A group's cards in rows: the cards of a row stand with their tops in line, the next row below the tallest of them (filled
  // into whichever column ended highest, the pictures of one group stood at four heights and read as a mess). Only the
  // direction's notes, of very different lengths, still fill the column that ends highest.
  const place = (cards, index, x0, y0) => { const count = Math.min(cards.length, across(index)), step = Math.max(...cards.map(node => SMALL[node.kind] || node.w)) + 30, ends = Array.from({ length: count }, () => y0); let rowTop = y0, rowBottom = y0;
    for (const [at, node] of cards.entries()) { node.w = SMALL[node.kind] || node.w; put.push(...takes(node));
      if (index === 0) { const col = ends.indexOf(Math.min(...ends)); node.x = Math.round(x0 + col * step); node.y = Math.round(ends[col]); ends[col] += tall(node) + gap; continue; }
      const col = at % count; if (!col && at) rowTop = rowBottom; node.x = Math.round(x0 + col * step); node.y = Math.round(rowTop); rowBottom = Math.max(rowBottom, rowTop + tall(node) + gap); }
    return index === 0 ? Math.max(...ends) : rowBottom; };
  // The pictures made here (the shot of both, the close ones) are what the cuts begin on: they stand in a column of their own
  // right before the cuts, level with the cuts' pictures — at the bottom of the left column every wire from them to a cut ran
  // across the whole canvas. The plan, the people, the places kept and the sound stay on the left.
  // (The props stand right under the places: the things of the scene, then its sound.)
  let y = top; for (const index of [0, 1, 2, 5, 4, 6]) { const cards = parts[index]; if (!cards.length) continue; y = place(cards, index, left, y) + 70; }
  const leftWide = Math.max(wide, ...parts.map((cards, index) => index === 3 ? 0 : Math.min(cards.length, across(index)) * 330 - 30)), madeX = left + leftWide + 120;
  if (parts[3].length) place(parts[3], 3, madeX, top);
  y += 40;
  // What the shared cards held before stands below all of them, three to a row: a row of the grid is as tall as its cards, not
  // as what one of them was made again from (hidden takes left a wide gap in the middle of a group).
  // Each take once: a take is found under a card by where it stands, and every card of a column claimed the same takes below
  // it — placed once for each, they ran the takes down the canvas to 15,000 and further at every arranging.
  { const once = new Set(), unique = put.filter(take => !once.has(take.id) && once.add(take.id)); put.length = 0; put.push(...unique); }
  { let cx = left, bottom = y; for (const [index, take] of put.entries()) { if (index && index % 3 === 0) { cx = left; y = bottom; } take.w = SMALL[take.kind] || take.w; take.x = Math.round(cx); take.y = Math.round(y); bottom = Math.max(bottom, y + tall(take) + gap); cx += take.w + 30; } }
  let x = parts[3].length ? madeX + Math.min(parts[3].length, across(3)) * 230 - 30 + 120 : left + leftWide + 120;
  // In a cut column the cards that count come first (so every cut's video stands at the same height), and what they held
  // before (folded away unless the person shows earlier takes) below them.
  // A cut's picture is as wide as its video: a narrow one above a wide one read as something else, not the picture the cut starts on.
  for (const row of order) { const wideVideo = Math.max(0, ...row.cards.filter(node => node.kind === 'video').map(node => node.w || 0)); if (wideVideo) for (const node of row.cards) if (node.kind === 'image' && (node.w || 0) < wideVideo) node.w = wideVideo; }
  // A picture that is only a step toward the picture a cut starts on (a moment taken out, a nearer part cut from it, the same made
  // sharper — wired into another picture, or into nothing, while another picture of the cut does go into its video) stands BELOW the
  // cut's video, not above it: sixteen such steps in one column pushed every cut's video ten thousand pixels down, 2026-12-06.
  const intoVideo = node => (board.wires || []).some(wire => wire.from === node.id && board.nodes.some(row => row.id === wire.to && row.kind === 'video' && !earlier(row)));
  const stepOf = row => { const pictures = row.cards.filter(node => node.kind === 'image'); return pictures.some(intoVideo) ? new Set(pictures.filter(node => !intoVideo(node)).map(node => node.id)) : new Set(); };
  const steps = new Map(order.map(row => [row, stepOf(row)])), columnRank = (row, node) => node.kind === 'video' ? 1 : steps.get(row).has(node.id) ? 2 : 0;
  const pictureRow = Math.max(0, ...order.map(row => row.cards.filter(node => node.kind === 'image' && !steps.get(row).has(node.id)).reduce((sum, node) => sum + tall(node) + gap, 0)));
  for (const row of order) { const cards = row.cards.sort((a, b) => columnRank(row, a) - columnRank(row, b) || a.y - b.y), held = cards.map(node => takes(node)); let at = top;
    // A cut told as a montage has no picture: its one joining card stands in the middle of the column (between the top of
    // the pictures and the bottom of the videos), so the column reads as one piece rather than a card left at the bottom.
    const montageCut = !cards.some(node => node.kind === 'image') && cards.every(node => node.mode === 'join');
    if (montageCut) { const span = pictureRow + Math.max(0, ...order.flatMap(item => item.cards.filter(node => node.kind === 'video' && node.mode !== 'join').map(tall))), own = cards.reduce((sum, node) => sum + tall(node) + gap, -gap); at = top + Math.max(0, (span - own) / 2); }
    for (const node of cards) { if (node.kind === 'video' && !montageCut) at = Math.max(at, top + pictureRow); node.x = Math.round(x); node.y = Math.round(at); at += tall(node) + gap; }
    for (const rows of held) for (const take of rows) { take.x = Math.round(x); take.y = Math.round(at); at += tall(take) + gap; }
    x += Math.max(...cards.map(node => node.w)) + 60; }
  x += 100; let at = top; for (const node of joins) at = stack(node, x, at) + 20;
  // The montages stand apart from the main flow, to the right of the short's joining card, one after the other in the
  // order of their cuts: nothing of the main flow (its earlier takes, shown or not) is ever under them.
  const montageOrder = [...montages.values()].sort((a, b) => a.key.n - b.key.n || a.key.part.localeCompare(b.key.part));
  let reach = x + Math.max(0, ...joins.map(node => node.w)) + 160 - 120; const montageY = top;
  for (const row of montageOrder) { let mx = reach + 120;
    const shots = [...row.shots.entries()].sort((a, b) => a[0] - b[0]).map(([, cards]) => cards.sort((a, b) => (a.kind === b.kind ? a.y - b.y : a.kind === 'image' ? -1 : 1)));
    const pictures = Math.max(0, ...shots.map(cards => cards.filter(node => node.kind === 'image').reduce((sum, node) => sum + tall(node) + gap, 0)));
    for (const cards of shots) { let my = montageY; const held = cards.map(node => takes(node));
      for (const node of cards) { if (node.kind === 'video') my = Math.max(my, montageY + pictures); node.x = Math.round(mx); node.y = Math.round(my); my += tall(node) + gap; }
      for (const rows of held) for (const take of rows) { take.x = Math.round(mx); take.y = Math.round(my); my += tall(take) + gap; }
      mx += Math.max(...cards.map(node => node.w)) + 60; }
    row.reach = reach = mx - 60; }
  // Set aside: small cards, six to a row, beyond everything else.
  { const cards = board.nodes.filter(node => asideIds.has(node.id)).sort((a, b) => Number(earlier(a)) - Number(earlier(b)) || (a.title || '').localeCompare(b.title || '') || (a.kind === 'image' ? -1 : 1)); let ax = reach + 300, ay = top, bottom = top;
    for (const [index, node] of cards.entries()) { if (index && index % 6 === 0) { ax = reach + 300; ay = bottom + gap; } node.w = 200; node.x = Math.round(ax); node.y = Math.round(ay); ax += 230; bottom = Math.max(bottom, ay + tall(node)); } }
  // Every cut is also a group of its own (its pictures, its videos and their earlier takes), so it shows as one box that
  // can be folded; a group the person folded stays folded. Groups of cuts that are gone are taken away.
  board.groups = board.groups || [];
  const SHARED_NAMES = [['연출', 'Direction', '기획', 'Plan'], ['인물', 'People'], ['장소', 'Places', '기본 장소', 'Saved places'], ['기본 그림', 'Base pictures', '생성된 장소', 'Made here'], ['소리', 'Sound'], ['소품', 'Props'], ['그 밖의 영상', 'Other videos']], ALL_SHARED = SHARED_NAMES.flat();
  // (What the shared cards held before is a group of its own, below the others: inside one of them its box would lie across the next.)
  const sharedGroups = parts.map((cards, index) => { if (!cards.length && !board.groups.some(item => SHARED_NAMES[index].includes(item.name) && (item.nodeIds || []).some(id => startsCut.has(id)))) return null; const name = SHARED[index], ids = cards.map(node => node.id);
    let group = board.groups.find(item => SHARED_NAMES[index].includes(item.name)); if (!group) { group = { id: randomUUID(), name, nodeIds: [] }; board.groups.push(group); }
    group.name = name; { const before = group.nodeIds || [], kept = before.filter(id => ids.includes(id) || startsCut.has(id)); group.nodeIds = [...kept, ...ids.filter(id => !kept.includes(id))]; } return group; }).filter(Boolean);
  const mine = order.map(row => { const ids = row.cards.flatMap(node => [node.id, ...takes(node).map(take => take.id)]), name = (row.cards.find(node => node.kind === 'video') || row.cards[0]).title || 'C' + row.key.id;
    let group = board.groups.find(item => shortsCut(item.name)?.id === row.key.id); if (!group) { group = { id: randomUUID(), name, nodeIds: [] }; board.groups.push(group); }
    group.name = name; group.nodeIds = ids; return group; });
  const MONTAGE = /^(?:몽타주|Montage) C(\d{1,3}[a-z]?)\b/i, montageGroups = montageOrder.map(row => { const ids = [...row.shots.values()].flat().flatMap(node => [node.id, ...takes(node).map(take => take.id)]);
    const cut = order.find(item => item.key.id === row.key.cut), name = `${korean || ids.length && /[\uac00-\ud7a3]/.test(cut?.cards[0]?.title || '') ? '몽타주' : 'Montage'} ${((cut?.cards.find(node => node.kind === 'video') || cut?.cards[0])?.title || 'C' + row.key.cut).replace(/\s*(?:몽타주|montage)\s*/gi, ' ').trim()}`;
    let group = board.groups.find(item => MONTAGE.exec(item.name || '')?.[1]?.toLowerCase() === row.key.cut); if (!group) { group = { id: randomUUID(), name, nodeIds: [] }; board.groups.push(group); }
    group.name = name; group.nodeIds = ids; return group; });
  if (put.length > 1) { const EARLIER = /^(?:이전 결과|Earlier takes)$/; let group = board.groups.find(item => EARLIER.test(item.name || '')); if (!group) { group = { id: randomUUID(), name: korean ? '이전 결과' : 'Earlier takes', nodeIds: [] }; board.groups.push(group); }
    group.nodeIds = put.map(take => take.id); sharedGroups.push(group); }
  mine.push(...sharedGroups, ...montageGroups); if (asideGroup) { asideGroup.nodeIds = asideGroup.nodeIds.filter(key => board.nodes.some(node => node.id === key)); if (asideGroup.nodeIds.length) mine.push(asideGroup); }
  const held = new Set(mine.flatMap(group => group.nodeIds));
  for (const group of board.groups) if (!mine.includes(group)) group.nodeIds = group.nodeIds.filter(id => !held.has(id));
  board.groups = board.groups.filter(group => mine.includes(group) || group.nodeIds.length > 1 && !shortsCut(group.name) && !ALL_SHARED.includes(group.name));
}
// A song that videos are cut to is laid out as a timeline: the song card is stretched to the song's length, every cut's
// picture and video stand right under the stretch of the song they belong to, and the card that joins them stands at
// the end. Everything that is not part of the timeline stays where it is, to the left of it.
export function arrangeCanvasSongs(board) {
  let laid = false;
  const find = id => board.nodes.find(node => node.id === id), into = id => board.wires.filter(wire => wire.to === id).map(wire => find(wire.from)).filter(Boolean), earlier = node => board.results?.[node.id]?.earlier === true;
  for (const song of board.nodes.filter(node => node.kind === 'audio' && node.mode === 'music')) {
    const seconds = board.songs?.[song.id]?.seconds; if (!(seconds > 0)) continue;
    const cuts = board.wires.filter(wire => wire.from === song.id).map(wire => find(wire.to)).filter(node => node?.kind === 'video' && Number.isFinite(node.at) && !earlier(node)).sort((a, b) => a.at - b.at);
    if (!cuts.length) continue;
    const cutIds = new Set(cuts.map(cut => cut.id)), plan = layoutSong(seconds, cuts.map(cut => ({ at: cut.at, seconds: cut.seconds })));
    // A cut's own picture: the first picture wired into it that no other cut is made from.
    const pictures = cuts.map(cut => into(cut.id).find(node => node.kind === 'image' && !earlier(node) && board.wires.filter(wire => wire.from === node.id && cutIds.has(wire.to)).length === 1) || null);
    const joins = board.nodes.filter(node => node.kind === 'video' && node.mode === 'join' && !Number.isFinite(node.at) && !earlier(node) && into(node.id).some(row => cutIds.has(row.id)));
    const mine = new Set([song.id, ...cutIds, ...pictures.filter(Boolean).map(node => node.id), ...joins.map(node => node.id)]);
    // What a card held before it was made again stands just below it and moves with it.
    const takes = node => board.nodes.filter(row => row.id !== node.id && earlier(row) && row.kind === node.kind && Math.abs(row.x - node.x) < 3 && row.y > node.y);
    for (const id of [...mine]) for (const row of takes(find(id))) mine.add(row.id);
    // A picture titled for a cut but not wired into it (another version of its picture) stands under that cut, not among the places.
    const cutNo = node => (/^C(\d{1,3}[a-z]?)\b/i.exec(node?.title || '') || [])[1]?.toLowerCase(), spare = new Map();
    for (const node of board.nodes) { const no = node.kind === 'image' && !earlier(node) && !mine.has(node.id) ? cutNo(node) : null; if (!no || !cuts.some(cut => cutNo(cut) === no)) continue; spare.set(no, [...(spare.get(no) || []), node]); mine.add(node.id); }
    // On a music video laid out by its preset, what stands left of the song is set in columns, each kind together: the
    // direction (idea, cut list, Look), the songs not chosen, the singer, then the places two abreast — not all in one
    // column running far down the canvas, inside the frame of a group that holds only some of it.
    laid = true;
    if (board.preset?.id === 'mv') { arrangeSongColumns(board, song, seconds, cuts, { pictures, joins, mine, takes, spare, cutNo, earlier }); continue; }
    const others = board.nodes.filter(node => !mine.has(node.id)), left = others.length ? Math.max(...others.map(node => node.x + node.w)) + 200 : song.x, top = others.length ? Math.min(...others.map(node => node.y)) : song.y;
    const place = (node, x, y) => { const moved = takes(node), dx = Math.round(x) - node.x, dy = Math.round(y) - node.y; node.x += dx; node.y += dy; for (const row of moved) { row.x += dx; row.y += dy; } };
    song.w = plan.width; place(song, left, top);
    // (A card on the timeline keeps room under its picture for its marks, and for what was found when it was looked at.)
    const high = node => node.mh ? node.mh + 20 : cardHeight(node) + 36 + (board.results?.[node.id]?.check?.note ? 30 : 0);
    const row1 = song.y + cardHeight(song) + 70, tall = pictures.filter(Boolean).reduce((most, node) => Math.max(most, high(node)), 0), head = tall ? tall + 50 : 0, put = (node, x, y) => { node.x = Math.round(x); node.y = Math.round(y); };
    // A column, top to bottom: the cut's picture, its video, and under them what either held before it was made again.
    const stacks = cuts.map((cut, index) => { const below = [...(pictures[index] ? takes(pictures[index]) : []), ...takes(cut), ...(spare.get(cutNo(cut)) || [])]; return { cut, picture: pictures[index], below, lane: plan.columns[index].lane, x: song.x + plan.columns[index].x, height: head + high(cut) + below.reduce((sum, row) => sum + high(row) + 40, 0) }; });
    const lanes = []; for (const stack of stacks) lanes[stack.lane] = Math.max(lanes[stack.lane] || 0, stack.height);
    const tops = Array.from(lanes, (height, index) => row1 + Array.from(lanes).slice(0, index).reduce((sum, value) => sum + (value || 0) + 110, 0));
    for (const stack of stacks) { const top = tops[stack.lane]; if (stack.picture) put(stack.picture, stack.x, top); put(stack.cut, stack.x, top + head); let y = top + head + high(stack.cut) + 40; for (const row of stack.below) { put(row, stack.x, y); y += high(row) + 40; } }
    // The cards of a timeline stand where the song puts them, not inside a group drawn around something else.
    for (const group of board.groups || []) group.nodeIds = group.nodeIds.filter(id => !mine.has(id)); board.groups = (board.groups || []).filter(group => group.nodeIds.length > 1 || group.nodeIds.length && MV_PLACE_GROUP.test(group.name || ''));
    joins.forEach((node, index) => place(node, song.x + song.w + 160, song.y + index * (cardHeight(node) + 60)));
  }
  return laid;
}
// A music video on its canvas: the song's time is shown in the timeline under the canvas, so the canvas holds only what is
// made — the band of shared cards above, the song card (small) under it, and the cuts in order as columns (each picture over
// its video, what either held before under them), eight to a row, row under row. No stretch of the song is drawn on the canvas.
export const SONG_COLUMNS = Object.freeze({ across: 8, gap: 60, rowGap: 140 });
function arrangeSongColumns(board, song, seconds, cuts, { pictures, joins, mine, takes, spare, cutNo, earlier }) {
  const item = board.songs[song.id], wide = Math.max(360, ...cuts.map((cut, index) => Math.max(cut.w || 360, pictures[index]?.w || 0))), width = SONG_COLUMNS.across * (wide + SONG_COLUMNS.gap);
  const bandBottom = arrangeMvShared(board, board.nodes.filter(node => !mine.has(node.id) && !earlier(node)), width);
  const place = (node, x, y) => { const moved = takes(node), dx = Math.round(x) - node.x, dy = Math.round(y) - node.y; node.x += dx; node.y += dy; for (const held of moved) { held.x += dx; held.y += dy; } };
  song.w = 560; place(song, 0, bandBottom + 140);
  joins.forEach((node, index) => place(node, song.x + song.w + 80 + index * ((node.w || 360) + 40), song.y));
  const high = node => node.mh ? node.mh + 20 : cardHeight(node) + 36 + (board.results?.[node.id]?.check?.note ? 30 : 0), put = (node, x, y) => { node.x = Math.round(x); node.y = Math.round(y); };
  let y = Math.max(song.y + cardHeight(song), ...joins.map(node => node.y + cardHeight(node))) + 140;
  for (let from = 0; from < cuts.length; from += SONG_COLUMNS.across) {
    const stacks = cuts.slice(from, from + SONG_COLUMNS.across).map((cut, index) => { const picture = pictures[from + index], below = [...(picture ? takes(picture) : []), ...takes(cut), ...(spare.get(cutNo(cut)) || [])]; return { cut, picture, below, x: index * (wide + SONG_COLUMNS.gap), head: picture ? high(picture) + 50 : 0 }; });
    const head = Math.max(0, ...stacks.map(stack => stack.head)); let bottom = y;
    for (const stack of stacks) { if (stack.picture) put(stack.picture, stack.x, y); put(stack.cut, stack.x, y + head); let below = y + head + high(stack.cut) + 40; for (const held of stack.below) { put(held, stack.x, below); below += high(held) + 40; } bottom = Math.max(bottom, below); }
    y = bottom + SONG_COLUMNS.rowGap; }
  board.songs[song.id] = { ...item, rows: [] };
  for (const group of board.groups || []) group.nodeIds = group.nodeIds.filter(id => !mine.has(id)); board.groups = (board.groups || []).filter(group => group.nodeIds.length > 1 || group.nodeIds.length && MV_PLACE_GROUP.test(group.name || ''));
}
// The two groups of places on a music video: what a character keeps (brought in from their places) and what this canvas made.
const MV_PLACE_GROUP = /^(?:기본 장소|Saved places|생성된 장소|Made here|장소|Places)$/;
function arrangeMvShared(board, shared, width = 6000) {
  const DIRECTION = /^(?:연출|Direction)$/, inGroup = (node, test) => (board.groups || []).some(group => test.test(group.name || '') && group.nodeIds.includes(node.id));
  const direction = shared.filter(node => inGroup(node, DIRECTION) || node.kind === 'text'), songs = shared.filter(node => node.kind === 'audio' && !direction.includes(node));
  const people = shared.filter(node => node.kind === 'character'), places = shared.filter(node => node.kind === 'image' && !direction.includes(node)), rest = shared.filter(node => ![...direction, ...songs, ...people, ...places].includes(node));
  // (A saved place is a picture from the library: it has a picture and no words it was made from.)
  const saved = places.filter(node => node.assetId && !(node.prompt || '').trim()), made = places.filter(node => !saved.includes(node));
  // A band above the song, kind by kind left to right — the direction, the other songs, the singer, the saved places, the places
  // made here — each a small grid, going on to a new line of the band where the next would not fit in the width of the rows.
  const gap = 50, apart = 140; let x = 0, y = 0, lineBottom = 0;
  const block = (nodes, across) => { if (!nodes.length) return; const wide = Math.max(...nodes.map(node => node.w || 300)), cols = Math.min(across, nodes.length), blockWidth = cols * wide + (cols - 1) * 40;
    if (x > 0 && x + blockWidth > width) { x = 0; y = lineBottom + apart; }
    let rowTop = y, rowHigh = 0; nodes.forEach((node, index) => { const col = index % cols; if (index && !col) { rowTop += rowHigh + gap; rowHigh = 0; } node.x = Math.round(x + col * (wide + 40)); node.y = Math.round(rowTop); rowHigh = Math.max(rowHigh, cardHeight(node)); });
    lineBottom = Math.max(lineBottom, rowTop + rowHigh); x += blockWidth + apart; };
  block(direction, 3); block(songs, 2); block([...people, ...rest], 3); block(saved, 3); block(made, 5);
  // Each kind of place in its own group, and in no other: a group's frame holds only its column.
  board.groups = board.groups || []; const korean = places.some(node => /[\uac00-\ud7a3]/.test(node.title || '')) || board.groups.some(group => /[\uac00-\ud7a3]/.test(group.name || ''));
  const placed = new Set(places.map(node => node.id));
  for (const group of board.groups) if (!DIRECTION.test(group.name || '') && !MV_PLACE_GROUP.test(group.name || '')) group.nodeIds = group.nodeIds.filter(id => !placed.has(id));
  const own = (names, name, nodes) => { let group = board.groups.find(item => names.test(item.name || '')); if (!nodes.length) { if (group) board.groups = board.groups.filter(item => item !== group); return; }
    if (!group) { group = { id: randomUUID(), name, nodeIds: [] }; board.groups.push(group); } group.name = name; group.nodeIds = nodes.map(node => node.id); };
  // (The group the AI had named "장소" holds what was made here: it becomes that group.)
  own(/^(?:생성된 장소|Made here|장소|Places)$/, korean ? '생성된 장소' : 'Made here', made);
  own(/^(?:기본 장소|Saved places)$/, korean ? '기본 장소' : 'Saved places', saved);
  // (A second group of a place name — two "장소" on one board — is folded into these two and goes.)
  const kept = new Set(['생성된 장소', 'Made here', '기본 장소', 'Saved places'].map(name => board.groups.find(group => group.name === name)).filter(Boolean));
  board.groups = board.groups.filter(group => group.nodeIds.length && (!MV_PLACE_GROUP.test(group.name || '') || kept.has(group)));
  return lineBottom;
}
function clearSpot(nodes, x, y, w, h, gap = 36) {
  for (let tries = 0; tries < 400; tries++) { const hit = nodes.find(node => x < node.x + node.w + gap && x + w + gap > node.x && y < node.y + cardHeight(node) + gap && y + h + gap > node.y); if (!hit) break; y = hit.y + cardHeight(hit) + gap; }
  return [Math.round(x), Math.round(y)];
}
// The canvas in words: what each card is, what it says, what goes into it and whether it has been made.
// A made card whose picture or video it is made from was made again (or another take put in) after it: it still shows what is gone.
// (C1 was made from a picture of a café that was then put right three times; it stood passed, and the work went on from C3.)
// The bible's words under each cut of a drama's cut list ("흐름 1–2" → the lines 1 and 2, word for word), and a line on top naming
// the flow lines no cut takes. The quotes are the app's: they are written again from the bible on every change, whatever was there.
// (The first cut said "seen from the bathroom door, both from behind" where the bible says the steaming door opens and Leo comes out
// drying his hair, humming; nobody could see on the canvas that the story's words had been left behind.)
export const FLOW_QUOTE = '   └ 바이블 ', FLOW_MISSING = '⚠ 바이블 흐름 중 어느 컷에도 없는 것: ', CUTS_APART = '⚠ 컷 목록과 캔버스의 컷 카드가 달라요 — ';
export function canvasFlowsOf(line) { const at = /흐름\s*([0-9][0-9\s,–~\-와및]*)/.exec(String(line || '')); if (!at) return [];
  const out = new Set(); for (const part of at[1].replace(/\s*([–~\-])\s*/g, '$1').split(/[,와및]\s*|\s+/).filter(Boolean)) { const range = /^(\d+)\s*[–~\-]\s*(\d+)$/.exec(part); if (range) { for (let n = Number(range[1]); n <= Number(range[2]) && n - Number(range[1]) < 20; n += 1) out.add(n); } else if (/^\d+$/.test(part)) out.add(Number(part)); }
  return [...out]; }
export function canvasQuoteFlows(board, flow = []) {
  const card = (board.nodes || []).find(node => node.kind === 'text' && /^(?:컷 목록|Cut list)$/i.test((node.title || '').trim())); if (!card || !flow.length) return false;
  const lines = String(card.text || '').split('\n').filter(line => !line.startsWith(FLOW_QUOTE) && !line.startsWith(FLOW_MISSING) && !line.startsWith(CUTS_APART)), out = [], taken = new Set();
  for (const line of lines) { out.push(line); if (!/^C\d/i.test(line.trim())) continue;
    for (const n of canvasFlowsOf(line)) { const row = flow[n - 1]; if (!row?.text) continue; taken.add(n); out.push(`${FLOW_QUOTE}${n}: ${row.text}${row.intent ? ` · 의도: ${row.intent}` : ''}${row.shot ? ` · 보여주기: ${row.shot}` : ''}`); } }
  // (The cut list said twelve cuts and the canvas still held the eleven columns of the list before it: both are said, so the columns are made to match.)
  const listed = lines.map(line => /^C(\d{1,3}[a-z]?)\b/i.exec(line.trim())?.[1]?.toLowerCase()).filter(Boolean);
  const onCanvas = [...new Set((board.nodes || []).filter(node => node.kind === 'video' && node.mode !== 'join' && !board.results?.[node.id]?.earlier && !/^\((?:보류|set aside)\)/i.test(node.title || '')).map(node => /^\s*C(\d{1,3}[a-z]?)\b/i.exec(node.title || '')?.[1]?.toLowerCase()).filter(Boolean))];
  const onlyListed = listed.filter(id => !onCanvas.includes(id)), onlyCanvas = onCanvas.filter(id => !listed.includes(id));
  const apart = onCanvas.length && (onlyListed.length || onlyCanvas.length) ? `${CUTS_APART}${[onlyListed.length ? `목록에만 ${onlyListed.map(id => 'C' + id).join(', ')}` : '', onlyCanvas.length ? `캔버스에만 ${onlyCanvas.map(id => 'C' + id).join(', ')}` : ''].filter(Boolean).join(' / ')}. 컷 카드(제목·길이·대사·연결)를 목록에 맞춰야 해요.` : '';
  const missing = flow.map((row, index) => index + 1).filter(n => !taken.has(n)), text = [...(missing.length ? [`${FLOW_MISSING}${missing.join(', ')}`] : []), ...(apart ? [apart] : []), ...out].join('\n');
  if (text === card.text) return false; card.text = text.slice(0, LIMITS.text); return true; }
// What a canvas is told of the place a scene is shot in (a text card of its own, kept with the direction): the Set studio
// place and its stage cameras, each a chosen picture of the room made into a camera of the set (blender-stage.mjs).
export function canvasStageNote(stage, chosen = []) {
  const cameras = (stage.cameras || []).map(camera => `· ${camera.name} — ${camera.zoom}배 · ${camera.lens}mm${chosen.includes(camera.name) ? ' · 이 장면의 장소 사진' : ''}`);
  return [`세트 「${stage.name}」 — 이 장면을 찍는 곳이에요 (세트 스튜디오).`, '', '무대 카메라 (고른 장소 사진에 맞춘 카메라예요. 그 사진이 이 카메라의 장소 사진이에요):', ...cameras,
    '', '컷 목록의 컷마다 무대 카메라 이름이나 "한 번"을 적어요. 무대 컷은 그 카메라의 장소 사진을 그대로 써요(가까운 화면은 같은 자리의 가까운 렌즈 카메라나, 그 사진에서 잘라 써요).',
    '위에 없는 방향에서 보는 컷은 다른 카메라로 대신하지 말아요. 장소 단계에서 그 방향의 무대 카메라가 필요하다고 말하거나(세트 스튜디오에서 사진으로 카메라 만들기), 다시 나오지 않는 컷이면 "한 번"으로 적어요.'].join('\n');
}
// The pictures and videos a made card was made from, as they were wired when it was made. A card wired to another place or picture
// after it was made shows what is no longer its input — even one the person had passed: the first cut's picture, passed, then wired
// to the whole place picture, stayed "passed" and the next picture was made on top of the old one.
export const canvasInputs = (board, nodeId) => [...new Set((board.wires || []).filter(wire => wire.to === nodeId).map(wire => (board.nodes || []).find(row => row.id === wire.from)).filter(row => row && ['image', 'video'].includes(row.kind)).map(row => row.id))].sort();
export function canvasRewired(board, node) { const result = board.results?.[node.id]; if (result?.status !== 'done' || result.earlier || !Array.isArray(result.inputs)) return [];
  const now = canvasInputs(board, node.id); return now.join() === result.inputs.join() ? [] : now.filter(id => !result.inputs.includes(id)).map(id => board.nodes.find(row => row.id === id)).filter(Boolean); }
export function canvasOutdated(board, node) { const result = board.results?.[node.id]; if (result?.status !== 'done' || result.earlier || !['image', 'video'].includes(node.kind) || node.mode === 'join') return []; // (the joining card is joined again at the end)
  // What the person kept as it is — passed by them, or in a stage they approved as it now stands — is theirs to keep: not told to be made again.
  if (result.check?.by === 'person' || (board.groups || []).some(group => group.nodeIds?.includes(node.id) && group.approved && !group.approved.changed)) return [];
  const when = row => Math.max(Date.parse(row?.at || '') || 0, Date.parse(row?.placedAt || '') || 0), mine = when(result);
  return (board.wires || []).filter(wire => wire.to === node.id).map(wire => board.nodes.find(row => row.id === wire.from)).filter(from => from && ['image', 'video'].includes(from.kind) && board.results?.[from.id]?.status === 'done' && !board.results[from.id].earlier && when(board.results[from.id]) > mine); }
export function describeCanvas(board, making = { active: null, queued: [] }) {
  const STATE = { done: 'made', failed: 'failed', running: 'making', queued: 'waiting' };
  // (One more picture being made of a character who already has a face holds nothing up: it is not told as making.)
  const holds = id => { const node = board.nodes.find(row => row.id === id); return Boolean(node) && !(node.kind === 'character' && !node.casting); };
  return { boardId: board.id, name: board.name, layoutRevision: board.layoutRevision, making: { now: holds(making.active?.nodeId) ? making.active.nodeId : null, waiting: making.queued.filter(holds) },
    cards: board.nodes.map(node => { const result = board.results[node.id], held = node.kind === 'text' || node.kind === 'character' ? null : canvasMedia(board, node);
      const song = node.kind === 'audio' && node.mode === 'music' && held && board.songs?.[node.id]?.key === held.key ? (({ key, wave, alignError, ...facts }) => facts)(board.songs[node.id]) : null;
      return { id: node.id, kind: node.kind, ...(node.title ? { title: node.title } : {}), ...(song ? { song } : {}),
        ...(node.kind === 'image' ? (({ cast, ask }) => cast.length ? (ask ? { facesWithoutReference: cast.map(row => row.title || 'a character'), note: 'Made from a picture with these characters in it but no character card wired: wire the card of the one this picture changes, or faces drift.' } : { takesCharacterFrom: cast[0].title || 'a character' }) : {})(canvasInheritedCast(board, node.id)) : {}),
        // The timeline, as the person sees it under the canvas: how much of a cut's video the film uses ("keep", seconds), and on the
        // joining card the sound laid out (air beds, music, J/L seams, levels — set as "sound", by card ids) and where each cut played when last joined.
        ...(node.kind === 'video' && node.mode !== 'join' && Number(node.keep) > 0 ? { keep: node.keep } : {}), ...(node.kind === 'video' && node.ambience ? { ambience: true, ...(node.cuts ? { cuts: node.cuts } : {}) } : {}), ...(node.kind === 'audio' && node.cuts ? { cuts: node.cuts } : {}),
        ...(node.kind === 'video' && node.mode === 'join' && plain(node.sound) ? { sound: node.sound } : {}), ...(node.kind === 'video' && node.mode === 'join' && Array.isArray(result?.spans) ? { timeline: result.spans.map(row => ({ id: row.id, at: row.at, seconds: row.seconds, spareBefore: row.before, spareAfter: row.after })) } : {}),
        ...(node.kind === 'video' && Number.isFinite(node.at) ? { atInSong: node.at, ...(node.mode === 'join' ? { madeOfPieces: true } : {}), ...(node.sing ? { sings: true } : {}), ...(Number.isInteger(node.skip) ? { skip: node.skip } : board.results?.[node.id]?.lead ? { skip: board.results[node.id].lead } : {}) } : {}),
        ...(node.kind === 'text' ? { text: node.text || '' } : node.kind === 'character' ? (node.casting ? { casting: true, description: node.prompt || '', ...(node.wear ? { wear: node.wear } : {}), faces: (board.results[node.id]?.candidates || []).length, note: 'No face is chosen yet: the person chooses it on the card.' } : { characterId: node.characterId, ready: true, pictures: node.pictures.length, ...(node.about ? { about: node.about } : {}), ...(node.wear ? { wear: node.wear } : {}) })
          : { words: node.prompt || '', ...(node.kind === 'audio' ? { mode: node.mode, ...(node.voiceId ? { voiceId: node.voiceId } : {}), ...(node.lyrics ? { lyrics: node.lyrics } : {}), seconds: node.seconds } : { ratio: node.ratio, ...(node.kind === 'image' && node.cut ? { cut: node.cut } : {}), ...(node.kind === 'image' && node.carry ? { carry: true } : {}), ...(node.kind === 'image' && node.faceSize ? { faceSize: node.faceSize } : {}), ...(node.kind === 'image' && node.heads ? { heads: node.heads } : {}), ...(node.kind === 'video' ? (node.mode === 'join' ? { mode: 'join' } : node.mode === 'motion' ? { mode: 'motion', engine: node.engine === 'swap' ? 'swap' : 'scail', ...(node.engine === 'swap' ? { pace: node.pace === 'fast' ? 'fast' : 'detail' } : {}), seconds: node.seconds, ...(node.begin ? { begin: node.begin } : {}) } : { seconds: node.seconds, startOnPicture: node.start !== false, ...(node.move ? { cameraMoveWhenJoined: node.move } : {}), ...(node.mute ? { ownSoundLeftOutWhenJoined: true } : {}), ...(node.tight ? { cutToItsLineWhenJoined: true } : {}), ...(Number.isFinite(node.keep) ? { secondsKeptWhenJoined: node.keep } : {}), ...(Number.isInteger(node.skip) && !Number.isFinite(node.at) ? { framesSkippedWhenJoined: node.skip } : {}), ...(lineSlack(node.prompt, node.seconds || 5) > 3.5 ? { tooLongForItsLine: 'this video is much longer than its line takes to say; the rest tends to be filled with speech nobody wrote — shorten it to the line plus 2 or 3 seconds' } : {}) }) : {}) }) }),
        wiredFrom: board.wires.filter(wire => wire.to === node.id).map(wire => wire.from),
        ...(canvasBehind(board, node) ? { madeBeforeThePictureItFollows: `"${canvasBehind(board, node).title}" comes before this one and was made after it: this does not follow what that one shows (where everyone stands, wet or dry, what they wear and hold). Make it again from it ("redo") before anything after it; it is not passed as it is.` } : {}),
        ...(canvasRewired(board, node).length || (Array.isArray(board.results?.[node.id]?.inputs) && canvasInputs(board, node.id).join() !== board.results[node.id].inputs.join()) ? { wiredAnewSinceMade: `It is wired to other pictures than it was made from${canvasRewired(board, node).length ? ` (now: ${canvasRewired(board, node).map(row => `"${row.title || row.kind}"`).join(', ')})` : ''}: it does not show its inputs. Make it again ("redo") before anything after it; a pass given to it before does not hold.` } : {}),
        ...(canvasOutdated(board, node).length ? { madeFromOlder: `${canvasOutdated(board, node).map(row => `"${row.title || row.kind}"`).join(', ')} was made again after this was made: this still shows the one that is gone. Make it again ("redo") before what comes after it, unless the person said to keep it.` } : {}),
        ...(node.kind === 'text' || node.kind === 'character' ? {} : { state: result ? STATE[result.status] : held ? 'holds' : node.kind === 'audio' && node.mode !== 'music' && node.voiceId ? 'ready (a recorded voice: a video can use it without a line being made here)' : 'empty', ...(node.assetId ? { libraryAssetId: node.assetId } : {}), ...(result?.error ? { error: result.error } : {}), ...(result?.took ? { tookSeconds: result.took } : {}),
          ...(node.kind === 'video' && node.hold ? { hold: true } : {}), ...(node.kind === 'video' && node.ends ? { ends: true } : {}), ...(node.intent ? { intent: node.intent } : {}), ...(result?.check?.sees ? { seen: result.check.sees } : {}), ...(node.kind === 'video' && node.sing && Number.isFinite(result?.sungAt) && Math.abs(result.sungAt - node.at) > .08 ? { movedSinceMade: `made at ${result.sungAt}s of the song, now stands at ${node.at}s: its mouth follows the wrong stretch — make it again` } : {}), ...(result?.again ? { madeAgain: result.again } : {}), ...(result?.earlier ? { earlierTake: true } : {}), ...(result?.check ? { looked: result.check.ok ? 'fine' : 'off', ...(result.check.note ? { lookedNote: result.check.note } : {}) } : {}),
          ...(result?.startOff > START_OFF ? { beginsElsewhere: 'its first moment is not the picture it was given to begin on' } : {}), ...(result?.flicker > FLICKER ? { flickers: 'measured: the brightness of a large part of the picture goes up and down from frame to frame' } : {}),
          ...(result?.face ? { faceLikeness: Number.isFinite(result.face.score) ? `${result.face.score} (0–1 against the character's ${faceAgainst(result.face)}; ${faceBarSaid(result.face)}${result.face.swapped ? '; the two faces came out on each other\'s places (each face sits where the card puts the other person): make it again' : ''}${result.face.unsure ? '; which face is whose was not sure (the card does not say who stands on which side): say the sides in the words ("Leo at screen left")' : ''})` : result.face.error ? `not checked: ${result.face.error}` : 'no face found' } : {}),
          ...(typeof result?.sound?.ok === 'boolean' ? { heard: result.sound.heard, ...(result.sound.ok ? {} : { soundOff: result.sound.issue === 'unexpected-speech' ? 'someone speaks although nobody should' : result.sound.issue === 'silent' ? 'the line is not spoken' : 'what is said is not the line' }) } : {}), ...(result?.againLost ? { againLost: 'made once more to put this right, but the engine stopped before that take finished: this is the first take' } : {}) }) }; }),
    groups: board.groups.map(group => ({ id: group.id, name: group.name, cardIds: group.nodeIds, ...(group.approved ? { approvedByThePerson: group.approved.key === canvasGroupKey(board, group) ? 'yes — go on from it; change it only when the person asks' : 'it was, but it has changed since: ask the person to approve it again' } : {}) })),
    // The first stage the stage bar waits on (its order: the direction, then the pictures): the AI names this one when it stops.
    ...(() => { const plan = board.preset?.id && board.groups.find(group => /^(?:연출|Direction|기획|Plan)$/.test(group.name || '')); if (!plan) return {}; const fresh = plan.approved && plan.approved.key === canvasGroupKey(board, plan);
      return fresh ? {} : { stageBarWaitsFor: `the group "${plan.name}" (${plan.nodeIds.length} cards): the person approves it with the approve button on the stage bar at the top; nothing after it is approved before it is` }; })(),
    ...(plain(board.stages) && Object.keys(board.stages).length ? { stagesApprovedByThePerson: Object.fromEntries(Object.entries(board.stages).map(([name, approved]) => [name, approved.key === canvasGroupKey(board, { nodeIds: approved.nodeIds || [] }) ? 'yes — go on from it' : 'it was, but it has changed since: ask the person to approve it again'])) } : {}) };
}

// How long the canvas waits with nothing to make before it gives the graphics card back.
export const IDLE_RELEASE_MS = 3 * 60 * 1000;
// One character card a person in his scene outfit on a canvas, made once and wired into every cut's first picture after
// (a card added for each picture piled up the same man over and over — the towel scene, 2026-12-01). Returns the card's id,
// or the ref of the one added now to ops.
function personCard(board, ops, ref, person, outfit) {
  const first = outfit?.assetId || '';
  const kept = board.nodes.find(node => node.kind === 'character' && node.characterId === person.characterId && (!first || node.pictures?.[0]?.assetId === first));
  if (kept) return kept.id;
  const others = board.nodes.filter(node => node.kind === 'character'), x = Math.min(0, ...board.nodes.map(node => node.x)) - 480;
  ops.push({ op: 'add', ref, kind: 'character', characterId: person.characterId, title: person.name, pictures: [...(first ? [{ assetId: first, view: 'scene outfit' }] : []), ...person.pictures].slice(0, 24), ...(outfit?.wear ? { wear: outfit.wear } : {}), x, y: others.length * 460 });
  return ref;
}
export async function createDirectorCanvas({ onActivity = () => {}, blenderHouse = null, lipsync = null, dynamicVram = null, directory, imageGenerate, imageJob, imageEdit, videoCatalog, videoGenerate, videoJob, videoCancel, videoSource, readOutput, releaseMemory, memoryOf = null, restartComfy = null, gpuNow = null, songLines, songWords, voice, readSpeech, readVoicePreset, musicGenerate, musicJob, editAssist, motion = null, ai = null, readAsset = null, characters = null, characterAssets = null, keepVideo = null, assetOf = null, forgetAssets = null, assetsOf = null, assetsAt = null, usedAssets = null, recycleAssets = null, songLength = null, faceScore = null, faceScoreImages = null, backJudge = null, ffmpegPath, pollMs = 1500, random = Math.random }) {
  const boardRoot = join(directory, 'boards'), fileRoot = join(directory, 'files'), trashRoot = join(directory, 'trash');
  await mkdir(boardRoot, { recursive: true }); await mkdir(fileRoot, { recursive: true });
  // The stories a canvas is made against (their bibles), kept beside the canvases.
  const stories = await createDirectorStories({ directory, think: typeof ai?.think === 'function' ? (...args) => ai.think(...args) : null,
    // The room of a scene's stage as a director reads it, for the direction's camera plan (blender-stage.mjs layout).
    placeLayout: typeof blenderHouse === 'function' ? async setId => (await blenderHouse({ path: '/api/blender-houses/' + setId + '/stage', method: 'GET', body: {}, query: new URLSearchParams({ view: 'layout' }) })).data : null });
  const boards = new Map(), locks = new Map(), queue = [], sources = new Map(), idleSince = new Map(); let active = null, pump = null, closed = false;
  for (const name of await readdir(boardRoot)) { if (!/^[A-Za-z0-9_-]+\.json$/.test(name)) continue;
    try { const board = JSON.parse(await readFile(join(boardRoot, name), 'utf8')); if (plain(board) && ID.test(board.id || '') && board.id + '.json' === name) {
      // Nothing is being made when the app starts: what was waiting or running then is told so.
      for (const result of Object.values(board.results || {})) if (['queued', 'running'].includes(result.status)) { result.status = 'failed'; result.error = 'The app was closed while this was being made.'; }
      // What was heard is judged again by today's measure: a line written as it is said, heard back in its usual spelling, was
      // marked as other words before speech was also compared by sound.
      for (const result of Object.values(board.results || {})) { const sound = result?.sound; if (sound?.issue === 'words' && typeof sound.heard === 'string' && typeof sound.expected === 'string') { const again = judgeSound({ lines: [sound.expected], heard: sound.heard }); if (again?.ok) result.sound = again; } }
      if (!Number.isInteger(board.layoutRevision)) board.layoutRevision = 1;
      boards.set(board.id, board); } } catch {} }
  const owned = id => { const board = ID.test(id || '') && boards.get(id); if (!board) throw fail(404, 'This canvas was not found.'); return board; };
  const persist = async board => { const file = join(boardRoot, board.id + '.json'), temp = file + '.' + randomUUID() + '.tmp'; await writeFile(temp, JSON.stringify(board), { mode: 0o600 });
    // (On Windows the rename is refused for an instant while anything else has the board's file open — a backup, a virus scan, a tool
    // reading it: a card that had just been made was marked failed with "EPERM … rename". It is tried again for a second.)
    for (let tries = 0; ; tries += 1) { try { await rename(temp, file); return; } catch (error) { if (tries >= 20 || !['EPERM', 'EBUSY', 'EACCES'].includes(error?.code)) throw error; await new Promise(done => setTimeout(done, 50)); } } };
  // One change at a time per canvas.
  const born = Date.now();
  // (A save that only writes down how tall the cards stood on the screen — done by itself when a canvas is opened — is not a
  // change to the canvas: it keeps its "last changed", so opening one does not move it to the top of the list.)
  const canonical = value => JSON.stringify(value, (key, item) => item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).filter(([, part]) => part !== undefined).sort(([x], [y]) => x.localeCompare(y))) : item);
  const sameBut = (one, two) => canonical({ ...one, revision: 0, updatedAt: '', layoutRevision: 0, nodes: one.nodes.map(({ mh, ...node }) => node) }) === canonical({ ...two, revision: 0, updatedAt: '', layoutRevision: 0, nodes: two.nodes.map(({ mh, ...node }) => node) });
  const update = (id, change) => { const run = (locks.get(id) || Promise.resolve()).catch(() => {}).then(async () => { const before = owned(id), next = clone(before); await change(next); canvasFaceSmall(next); nameEarlierTakes(next); for (const group of [...(next.groups || []), ...Object.values(plain(next.stages) ? next.stages : {}).map(approved => ({ nodeIds: approved.nodeIds || [], approved }))]) if (group.approved) { if (group.approved.key !== canvasGroupKey(next, group) && canvasOnlyDerived(before, next, group)) group.approved.key = canvasGroupKey(next, group); if (group.approved.key === canvasGroupKey(next, group)) delete group.approved.changed; else group.approved.changed = true; } next.revision += 1; next.updatedAt = change.quiet === true || sameBut(before, next) ? before.updatedAt : stamp(); await persist(next); boards.set(id, next); if (next.story) sceneJoined(next); return next; });
    locks.set(id, run); return run; };
  // Scene production (scene-production.mjs): a scene made by code from its approved direction, its cuts filling a canvas of
  // its own — the cards, the first pictures of close inserts and the joining are the canvas's.
  const newestBoard = () => [...boards.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  const production = typeof blenderHouse === 'function' && typeof characters === 'function' && typeof ai?.think === 'function' ? createSceneProduction({ directory, onActivity, think: (...args) => ai.think(...args), stories, blenderHouse, characters, people: async () => typeof ai?.characters === 'function' ? await ai.characters() : [], canvas: {
    environment: wanted => ID.test(wanted || '') ? wanted : newestBoard()?.environmentId || '',
    // The cut cards: on the drama preset's canvas (row.boardId) below its story, or on a canvas of its own. A column a cut:
    // its direction (what happens, the shot, the lines), its shooting plan (filled when it is filmed), its video; then joined.
    async board(row) {
      let boardId = row.boardId;
      if (!boardId || !boards.has(boardId)) { const last = newestBoard(), board = await create({ name: row.title + ' · 제작', environmentId: row.environmentId, ...(last?.environmentId === row.environmentId && last.executionBinding ? { executionBinding: last.executionBinding } : {}), story: { storyId: row.storyId, sceneId: row.sceneId } });
        await stories.sceneOn(row.storyId, row.sceneId, board.id).catch(() => {}); boardId = board.id; }
      const here = owned(boardId), top = here.nodes.length ? Math.max(...here.nodes.map(node => node.y + 600)) + 200 : 0, brief = stories.sceneBrief(row.storyId, row.sceneId), cutsOf = brief.scene.cuts || [];
      const ops = [];
      for (const [i, cut] of row.cuts.entries()) { if (cut.cardId && here.nodes.some(node => node.id === cut.cardId)) continue; const said = cutsOf.find(c => c.cut === cut.no);
        // (The drama preset has put the cut's direction card down already: the plan and the video go right under it.)
        const shown = here.nodes.find(node => node.kind === 'text' && node.title === 'C' + cut.no + ' · 연출'), x = shown ? shown.x : i * 440, y0 = shown ? shown.y : top;
        if (!shown) ops.push({ op: 'add', ref: 'd' + cut.no, kind: 'text', title: ('C' + cut.no + ' · 연출').slice(0, 120), text: [said?.beat ? '핵심 순간 · ' + said.beat : '', cut.text, said?.intent ? '보여 줄 것 · ' + said.intent : '', said?.shot ? '샷 · ' + said.shot : ''].filter(Boolean).join('\n\n'), x, y: y0 });
        ops.push({ op: 'add', ref: 'p' + cut.no, kind: 'text', title: ('C' + cut.no + ' · 촬영 계획').slice(0, 120), text: planWords(row, cut) + '\n\n(촬영하면 카메라 첫 장면이 아래에 붙어요)', x, y: y0 + 560 },
          { op: 'add', ref: 'c' + cut.no, kind: 'video', title: ('C' + cut.no + ' · ' + cut.title).slice(0, 120), ratio: '3:2', prompt: cut.text.slice(0, 1500), x, y: y0 + 1460 }); }
      const hasJoin = row.joinId && here.nodes.some(node => node.id === row.joinId);
      if (!hasJoin) ops.push({ op: 'add', ref: 'join', kind: 'video', mode: 'join', title: '장면 이어 붙이기', ratio: '3:2', x: 0, y: Math.max(top, ...row.cuts.map(cut => (here.nodes.find(node => node.title === 'C' + cut.no + ' · 연출')?.y ?? top))) + 2000, from: row.cuts.filter(cut => !cut.cardId).map(cut => 'c' + cut.no) });
      const fresh = row.cuts.filter(cut => !cut.cardId && ops.some(op => op.ref === 'd' + cut.no)); if (fresh.length) ops.push({ op: 'group', name: '연출', ids: fresh.map(cut => 'd' + cut.no) });
      const refs = ops.length ? (await apply(boardId, { revision: owned(boardId).revision, ops })).refs || {} : {};
      return { boardId, joinId: hasJoin ? row.joinId : refs.join, cards: Object.fromEntries(row.cuts.map(cut => [cut.no, cut.cardId || refs['c' + cut.no]])), plans: Object.fromEntries(row.cuts.map(cut => [cut.no, cut.planId || refs['p' + cut.no]])) };
    },
    // A cut's shooting plan once it is filmed: its words again (they may have changed), and the camera's first frame of the clay
    // set under it — the framing before anything is drawn.
    async plan(row, cut) {
      const plan = owned(row.boardId).nodes.find(node => node.id === cut.planId); if (!plan) return;
      const call = (path, method = 'GET', body = {}) => blenderHouse({ path: '/api/blender-houses/' + path, method, body, query: new URLSearchParams() });
      const frame = (await call(cut.takeId + '/frame', 'POST', { camera: 'shot-0', keep: false })).data, { handle } = (await call(cut.takeId + '/' + frame.file)).file;
      let bytes; try { bytes = await handle.readFile(); } finally { await handle.close(); }
      const file = await keepFile(row.boardId, bytes, 'image/png', 'C' + cut.no + ' 첫 장면.png');
      await apply(row.boardId, { revision: owned(row.boardId).revision, ops: [{ op: 'set', id: plan.id, fields: { text: planWords(row, cut) } }, { op: 'add', kind: 'image', title: 'C' + cut.no + ' · 카메라 첫 장면 (회색 세트)', ratio: '3:2', fileId: file.fileId, x: plan.x, y: plan.y + 440 }] });
    },
    // The scene outfits, as picture cards beside the cuts (nothing to approve: a note changes them).
    async outfits(row, list) {
      if (!row.boardId || !boards.has(row.boardId)) return; const here = owned(row.boardId), left = Math.min(0, ...here.nodes.map(node => node.x)) - 480;
      await apply(row.boardId, { revision: owned(row.boardId).revision, ops: list.filter(o => o.assetId).map((o, i) => ({ op: 'add', kind: 'image', title: ('의상 · ' + o.name + ' · ' + (o.outfit || '')).slice(0, 120), assetId: o.assetId, ratio: '3:4', x: left, y: i * 620 })) }).catch(() => {});
    },
    // A cut's card shows where its making is, and gets the finished video.
    async mark(boardId, nodeId, result) { if (!boardId || !nodeId || !boards.has(boardId)) return;
      await update(boardId, next => { const node = next.nodes.find(row => row.id === nodeId); if (!node) return;
        if (result.assetId) { node.assetId = result.assetId; delete node.fileId; delete next.results[nodeId]; next.layoutRevision = (next.layoutRevision || 0) + 1; }
        else next.results[nodeId] = { ...result, ...(result.status === 'running' ? { startedAt: next.results[nodeId]?.startedAt || stamp() } : { at: stamp() }) }; }); },
    // A close insert begins on a picture: the camera's own first frame (the empty set, from exactly where the cut looks) with the
    // people drawn in as the cut's words say, dressed in their scene outfits.
    // A near cut begins on a picture: the camera's own first frame of the clay set (exactly where it stands and what it frames)
    // made into a photograph of the room as the set's stage picture from the most similar side shows it, with the people
    // drawn in as the cut begins, dressed in their scene outfits. (Given only the room's wide stage picture, the video model
    // pulled a waist-up cut out to the whole room: towel scene C2, C3, 2026-11-30.)
    async startPicture(row, cut, view = null) {
      // A near cut filmed from a stage camera: its room is that camera's real picture, cut to what the cut sees and made larger
      // (the agreed way: a nearer view is CUT from the place picture, never drawn anew), and the people are put into it where
      // and as the plan has them. (Drawn on the clay first frame, the room lost its colours: the towel scene's C3, 2026-12-01.)
      if (cut.stageShot) {
        const st = cut.stageShot, { handle } = (await blenderHouse({ path: '/api/blender-houses' + st.file, method: 'GET', body: {}, query: new URLSearchParams() })).file;
        let source; try { source = await handle.readFile(); } finally { await handle.close(); }
        const sharp = (await import('sharp')).default, W = st.fileWidth, H = st.fileHeight, [cx, cy, cw, ch] = st.crop;
        const box = { left: Math.max(0, Math.round(cx * W)), top: Math.max(0, Math.round(cy * H)), width: Math.min(W, Math.round(cw * W)), height: Math.min(H, Math.round(ch * H)) };
        const bytes = await sharp(source).extract(box).resize(832, 544, { fit: 'fill', kernel: 'lanczos3' }).png().toBuffer();
        const file = await keepFile(row.boardId, bytes, 'image/png', 'C' + cut.no + ' 배경.png'), card = owned(row.boardId).nodes.find(node => node.id === cut.cardId) || { x: 0, y: 0 };
        const { sidesIn } = await import('./stage-shots.mjs'), sides = sidesIn(st.camera, cut.spec, st.crop, { width: W, height: H });
        const people = typeof ai?.characters === 'function' ? await ai.characters().catch(() => []) : [], ops = [{ op: 'add', ref: 'b', kind: 'image', title: 'C' + cut.no + ' · 배경 (' + st.name + ' 사진에서 잘라냄)', ratio: '3:2', fileId: file.fileId, x: card.x + 460, y: card.y - 900 }], from = ['b'], placed = [];
        // Where each one is, in words of the room: seated ON the seat (its cushions, not the floor in front of it), or standing.
        const roleOf = id => id === cut.spec.characterId ? 'walker' : 'partner', spot = role => role === 'partner' ? cut.spec.partner?.at : cut.spec.begin === 'sit' ? cut.spec.startSeat : cut.spec.start;
        const seatName = p => { const near = (row.landmarks || []).filter(m => m.seat && p).map(m => ({ ...m, d: Math.hypot(m.at[0] - p[0], m.at[1] - p[1]) })).sort((a, b) => a.d - b.d)[0]; return near && near.d < 1.3 ? near.name : 'seat'; };
        const seated = role => role === 'partner' ? cut.spec.partner?.pose === 'sit' : cut.spec.begin === 'sit';
        const poseOf = role => seated(role) ? 'sitting ON the ' + seatName(spot(role)) + ' (on its cushions, his back against its back, never on the floor in front of it)' : 'standing on the floor';
        for (const [i, id] of [cut.spec.characterId, cut.spec.partner?.characterId].filter(Boolean).entries()) {
          const role = roleOf(id), side = sides[role]; if (side === 'out' && !cut.lines?.some(l => l.who === id)) continue;
          const person = people.find(p => p.characterId === id); if (!person?.pictures?.length) continue;
          const outfitId = row.outfitIds?.[id], outfit = outfitId ? (await characters('GET', '/characters/' + encodeURIComponent(id) + '/outfits/' + encodeURIComponent(outfitId)).catch(() => null))?.outfit : null;
          from.push(personCard(owned(row.boardId), ops, 'p' + i, person, outfit));
          // (In English only — the picture edit refuses Korean: a person is named by his card.)
          placed.push('the man of the ' + (placed.length ? 'second' : 'first') + ' character card, ' + poseOf(role) + (side && side !== 'out' ? ' on the ' + (side === 'middle' ? 'middle' : side) + ' of the frame' : ' at the edge of the frame')); }
        const size = { face: 'a close-up of the face', chest: 'from the chest up', waist: 'from the waist up', knee: 'from the knees up' }[st.size] || '';
        ops.push({ op: 'add', ref: 's', kind: 'image', title: 'C' + cut.no + ' · 첫 장면', ratio: '3:2', x: card.x, y: card.y - 450, from,
          prompt: 'The first picture is a real photograph of the room: keep it exactly — the same walls, furniture, colours, light and framing; nothing in the room moves or changes. Put into it ' + placed.join('; ') + (size ? ', seen ' + size + ', the face large and sharp' : '') + '. The first moment of the shot: ' + (cut.startPicture || cut.spec.shots?.[0]?.direction || '') + ' Each man is exactly the man of his character card — his face — dressed exactly as in his scene outfit picture; nobody else.' + (cut.fix ? ' Above all: ' + cut.fix : '') });
        const refs = (await apply(row.boardId, { revision: owned(row.boardId).revision, ops })).refs || {};
        await run(row.boardId, { nodeId: refs.s });
        for (let i = 0; i < 360; i += 1) { await new Promise(resolve => setTimeout(resolve, 5000).unref?.()); const result = owned(row.boardId).results?.[refs.s];
          if (result?.status === 'failed') throw fail(502, '첫 장면 그림이 실패했어요: ' + (result.error || ''));
          if (result?.status === 'done') { const got = await assetFor(row.boardId, { nodeId: refs.s }).catch(() => null); if (got?.assetId) return got.assetId; if (result.fileId) return 'file:' + result.fileId; throw fail(502, '첫 장면 그림을 찾지 못했어요.'); } }
        throw fail(504, '첫 장면 그림이 너무 오래 걸려요.');
      }
      const call = (path, method = 'GET', body = {}) => blenderHouse({ path: '/api/blender-houses/' + path, method, body, query: new URLSearchParams() });
      const frame = (await call(cut.takeId + '/frame', 'POST', { camera: 'shot-0', keep: false })).data, { handle } = (await call(cut.takeId + '/' + frame.file)).file;
      let bytes; try { bytes = await handle.readFile(); } finally { await handle.close(); }
      const file = await keepFile(row.boardId, bytes, 'image/png', 'C' + cut.no + ' 카메라 첫 장면.png'), card = owned(row.boardId).nodes.find(node => node.id === cut.cardId) || { x: 0, y: 0 };
      const cams = ((await call(row.setId + '/stage').catch(() => null))?.data?.cameras || []).filter(c => c.pictureAssetId && !c.tall && Array.isArray(c.location) && Number.isFinite(c.heading));
      if (view) frame.view = view;
      const turn = c => frame.view ? Math.abs(((c.heading - frame.view.heading) % 360 + 540) % 360 - 180) + Math.hypot(c.location[0] - frame.view.at[0], c.location[1] - frame.view.at[1]) * 8 : 0;
      const room = cams.sort((a, b) => turn(a) - turn(b))[0];
      // (The shooting plan has put this frame on the canvas already: that card is used, not a second one.)
      const framed = owned(row.boardId).nodes.find(node => node.kind === 'image' && node.title === 'C' + cut.no + ' · 카메라 첫 장면 (회색 세트)' && !owned(row.boardId).results?.[node.id]?.earlier);
      const people = typeof ai?.characters === 'function' ? await ai.characters().catch(() => []) : [], x = card.x + 460, ops = framed ? [] : [{ op: 'add', ref: 'f', kind: 'image', title: 'C' + cut.no + ' · 카메라 첫 장면 (회색 세트)', ratio: '3:2', fileId: file.fileId, x, y: card.y - 900 }], from = [framed ? framed.id : 'f'];
      if (room) { ops.push({ op: 'add', ref: 'r', kind: 'image', title: 'C' + cut.no + ' · 방 모습 · ' + room.name, ratio: '3:2', assetId: room.pictureAssetId, x: x + 440, y: card.y - 900 }); from.push('r'); }
      const shown = [cut.spec.characterId, cut.spec.partner?.characterId].filter(Boolean).filter(id => !frame.seen || (id === cut.spec.characterId ? frame.seen.walker : frame.seen.partner) || cut.lines?.some(l => l.who === id));
      for (const [i, id] of shown.entries()) {
        const person = people.find(p => p.characterId === id); if (!person?.pictures?.length) continue;
        const outfitId = row.outfitIds?.[id], outfit = outfitId ? (await characters('GET', '/characters/' + encodeURIComponent(id) + '/outfits/' + encodeURIComponent(outfitId)).catch(() => null))?.outfit : null;
        from.push(personCard(owned(row.boardId), ops, 'p' + i, person, outfit)); }
      ops.push({ op: 'add', ref: 's', kind: 'image', title: 'C' + cut.no + ' · 첫 장면', ratio: '3:2', x, y: card.y - 450, from,
        prompt: 'A real photograph, exactly the camera of the first picture: the same viewpoint, angle, lens and framing, every wall, door and piece of furniture exactly where it is in the first picture (a plain gray 3D layout). ' + (room ? 'Every colour, material, texture and light of the room is exactly as in the second picture (the same room seen from another side). ' : '') + 'The first moment of the shot: ' + (cut.startPicture || cut.spec.shots?.[0]?.direction || '') + ' The people are the men of the character cards, exactly their faces, dressed exactly as in their scene outfit pictures, placed where the cut has them; nobody else. No gray shapes, no text.' });
      const refs = (await apply(row.boardId, { revision: owned(row.boardId).revision, ops })).refs || {};
      await run(row.boardId, { nodeId: refs.s });
      for (let i = 0; i < 360; i += 1) { await new Promise(resolve => setTimeout(resolve, 5000).unref?.()); const result = owned(row.boardId).results?.[refs.s];
        if (result?.status === 'failed') throw fail(502, '첫 장면 그림이 실패했어요: ' + (result.error || ''));
        if (result?.status === 'done') { const got = await assetFor(row.boardId, { nodeId: refs.s }).catch(() => null); if (got?.assetId) return got.assetId; if (result.fileId) return 'file:' + result.fileId; throw fail(502, '첫 장면 그림을 찾지 못했어요.'); } }
      throw fail(504, '첫 장면 그림이 너무 오래 걸려요.');
    },
    // The place picture made for a cut's own camera (its clay view made into the room), under its shooting plan.
    async room(row, cut) { const plan = owned(row.boardId).nodes.find(node => node.id === cut.planId); if (!plan || !cut.roomKept) return;
      const now = (await blenderHouse({ path: '/api/blender-houses/' + cut.takeId + '/room', method: 'GET', body: {}, query: new URLSearchParams({ camera: 'shot-0' }) })).data, pick = (now.candidates || []).find(c => c.id === cut.roomKept); if (!pick) return;
      const { handle } = (await blenderHouse({ path: '/api/blender-houses/' + cut.takeId + '/' + pick.file, method: 'GET', body: {}, query: new URLSearchParams() })).file;
      let bytes; try { bytes = await handle.readFile(); } finally { await handle.close(); }
      const file = await keepFile(row.boardId, bytes, 'image/png', 'C' + cut.no + ' 장소 사진.png');
      await apply(row.boardId, { revision: owned(row.boardId).revision, ops: [{ op: 'add', kind: 'image', title: 'C' + cut.no + ' · 배경 (이 카메라의 장소 사진' + (pick.aligned ? '' : ' · 구도 어긋남') + ')', ratio: '3:2', fileId: file.fileId, x: plan.x, y: plan.y + 900 }] }); },
    // Frames of a finished video (parts of its length), as pictures.
    async frames(boardId, assetId, parts) { const board = owned(boardId); return (await fromVideo(board, { assetId }, 'f.png', async (ffmpeg, input, output) => { const got = await framesAt(ffmpeg, input, dirname(output), parts); await writeFile(output, got[0].bytes); return { frames: got }; })).frames.map(row => ({ bytes: row.bytes })); },
    // What the check found, under the cut's shooting plan on the canvas.
    async noteCheck(row, cut) { const plan = owned(row.boardId).nodes.find(node => node.id === cut.planId); if (!plan || !cut.check) return;
      await apply(row.boardId, { revision: owned(row.boardId).revision, ops: [{ op: 'set', id: plan.id, fields: { text: planWords(row, cut) + '\n\n' + (cut.check.skipped ? '검사 · 하지 못함' : cut.check.ok ? '검사 · 통과 (앞 컷과 이어짐, 계획대로)' : '검사 · 문제: ' + cut.check.problems.join(' / ') + (cut.fixTried ? '' : ' → 고쳐서 다시 만드는 중')) } }] }); },
    async dataUrl(boardId, fileId) { const file = owned(boardId).files?.[fileId]; if (!file) throw fail(404, '첫 장면 그림 파일이 없어요.'); return 'data:' + (file.mime || 'image/png') + ';base64,' + (await readFile(filePath(owned(boardId), fileId))).toString('base64'); },
    async join(row) {
      await run(row.boardId, { nodeId: row.joinId, ...(owned(row.boardId).results?.[row.joinId]?.status === 'done' ? { again: true } : {}) });
      for (let i = 0; i < 360; i += 1) { await new Promise(resolve => setTimeout(resolve, 5000).unref?.()); const result = owned(row.boardId).results?.[row.joinId];
        if (result?.status === 'failed') throw fail(502, '이어 붙이기가 실패했어요: ' + (result.error || ''));
        if (result?.status === 'done' && !result.earlier) return; }
      throw fail(504, '이어 붙이기가 너무 오래 걸려요.');
    } } }) : null;
  if (production) await production.load();
  // The drama preset (drama-flow.mjs): idea → story candidates → bible → scene → making, on this canvas.
  const drama = production ? createDramaFlow({ think: (...args) => ai.think(...args), stories, production: { create: async body => (await production.handle({ method: 'POST', path: '/api/canvas/productions', body })).data },
    people: async () => { const list = typeof ai?.characters === 'function' ? await ai.characters().catch(() => []) : []; return list.map(row => ({ id: row.characterId, name: row.name })); },
    places: async () => { try { const items = ((await blenderHouse({ path: '/api/blender-houses', method: 'GET', body: {}, query: new URLSearchParams({ view: 'library' }) })).data.items || []).filter(row => row.kind === 'place' && row.state === 'ready');
      const out = []; for (const row of items) { const st = (await blenderHouse({ path: '/api/blender-houses/' + row.id + '/stage', method: 'GET', body: {}, query: new URLSearchParams() }).catch(() => null))?.data; if (st?.cameras?.length) out.push({ setId: row.id, name: row.name, cameras: st.cameras.map(c => c.name), from: st.cameras.map(c => c.setId).filter(id => id && id !== row.id) }); }
      // (A newer version of a place lists the cameras of the versions it was made from: only the newest is offered, as on the Stories screen.)
      const older = new Set(out.flatMap(row => row.from)); return out.filter(row => !older.has(row.setId)).map(({ from, ...row }) => row); } catch { return []; } },
    canvas: { owned, update, apply: (id, body) => apply(id, { revision: owned(id).revision, ...body }),
      // The scene's direction as cards in "연출", below everything on the canvas; their numbers by cut.
      direction: async (id, storyId, sceneId, label) => { const brief = stories.sceneBrief(storyId, sceneId), here = owned(id), cuts = brief.scene.cuts || [];
        const top = here.nodes.length ? Math.max(...here.nodes.map(node => node.y + (node.mh || 640))) + 220 : 0;
        const ops = cuts.map((cut, i) => ({ op: 'add', ref: 'd' + cut.cut, kind: 'text', title: ('C' + cut.cut + ' · 연출').slice(0, 120), text: [cut.beat ? '핵심 순간 · ' + cut.beat : '', cut.text, cut.intent ? '보여 줄 것 · ' + cut.intent : '', cut.shot ? '샷 · ' + cut.shot : '', cut.secs ? '길이 · 약 ' + cut.secs + '초' : ''].filter(Boolean).join('\n\n'), x: i * 440, y: top }));
        if (!ops.length) return {}; ops.push({ op: 'group', name: '연출 · ' + label, ids: cuts.map(cut => 'd' + cut.cut) });
        const refs = (await apply(id, { revision: owned(id).revision, ops })).refs || {}; return Object.fromEntries(cuts.map(cut => [cut.cut, refs['d' + cut.cut]])); },
      tie: async (id, storyId, sceneId) => { await update(id, board => { board.story = { storyId, sceneId }; }); await stories.sceneOn(storyId, sceneId, id).catch(() => {}); } } }) : null;
  const state = board => ({ active: active?.boardId === board.id ? { nodeId: active.nodeId, startedAt: active.startedAt } : null, queued: queue.filter(job => job.boardId === board.id).map(job => job.nodeId) });
  // What a canvas can hold is told with it, so a screen can say how full it is long before it is.
  const view = board => ({ ...clone(board), state: state(board), limits: { cards: LIMITS.nodes, files: LIMITS.files } });
  const summary = board => { const shown = board.nodes.map(node => board.results[node.id]?.status === 'done' && board.results[node.id].kind === 'image' ? board.results[node.id] : null).find(Boolean);
    // Works library: which preset laid the board out, and its joined film once one is done.
    const joined = board.nodes.filter(node => node.kind === 'video' && node.mode === 'join').map(node => board.results[node.id]).find(result => result?.status === 'done' && result.fileId);
    return { id: board.id, name: board.name, environmentId: board.environmentId, cards: board.nodes.length, createdAt: board.createdAt, updatedAt: board.updatedAt, cover: shown ? { promptId: shown.promptId, index: shown.index } : null,
      preset: board.preset?.id || null, film: joined ? { fileId: joined.fileId } : null }; };

  async function create(body) {
    if (!plain(body) || !ID.test(body.environmentId || '')) throw fail(400, 'Choose where the canvas makes pictures and videos.');
    if (boards.size >= LIMITS.boards) throw fail(409, 'There are too many canvases. Remove one first.');
    if (body.executionBinding !== undefined && (!plain(body.executionBinding) || JSON.stringify(body.executionBinding).length > 8192)) throw fail(400, 'Provide the current execution binding.');
    const now = stamp(), board = { schemaVersion: 1, id: randomUUID(), name: words(body.name, LIMITS.name).trim() || 'Canvas', environmentId: body.environmentId, ...(body.executionBinding ? { executionBinding: body.executionBinding } : {}),
      ...(plain(body.story) && ID.test(body.story.storyId || '') && ID.test(body.story.sceneId || '') ? { story: { storyId: body.story.storyId, sceneId: body.story.sceneId } } : {}),
      revision: 1, layoutRevision: 1, createdAt: now, updatedAt: now, nodes: [], wires: [], groups: [], files: {}, results: {} };
    await persist(board); boards.set(board.id, board); return view(board);
  }
  // The layout is saved whole, so it is only taken from a screen that has seen the latest one: a window left open
  // with an older layout cannot wipe cards (and what they made) that were added somewhere else.
  async function save(id, body) {
    if (!plain(body)) throw fail(400, 'Provide the canvas.');
    // Nothing is dropped quietly: a canvas that would hold more than it can is refused whole, with what to do about it.
    if (Array.isArray(body.nodes) && body.nodes.length > LIMITS.nodes) throw fail(409, FULL, 'canvas_full');
    if (Array.isArray(body.wires) && body.wires.length > LIMITS.wires || Array.isArray(body.groups) && body.groups.length > LIMITS.groups) throw fail(409, 'This canvas has more wires or groups than it can hold. Remove some, or go on in a new canvas.', 'canvas_full');
    const layout = cleanCanvasLayout(body, owned(id).files), kept = new Set(layout.nodes.map(node => node.id));
    // A character renamed on its card is renamed in the Character menu too: it is one character, wherever it is seen.
    const before = new Map(owned(id).nodes.filter(node => node.kind === 'character').map(node => [node.id, node.title || '']));
    const renamed = layout.nodes.filter(node => node.kind === 'character' && !node.casting && node.characterId && (node.title || '').trim() && before.has(node.id) && before.get(node.id) !== node.title);
    for (const node of renamed) await casting.rename(node.characterId, node.title).catch(() => {});
    return view(await update(id, board => {
      if (body.layoutRevision !== board.layoutRevision) throw fail(409, 'This canvas was changed in another window. Reload to see it.', 'canvas_changed_elsewhere');
      const approvals = new Map((board.groups || []).filter(group => group.approved).map(group => [group.id, group.approved])); // approving is the approve call's alone
      Object.assign(board, layout); for (const group of board.groups) { if (approvals.has(group.id)) group.approved = approvals.get(group.id); else delete group.approved; } board.layoutRevision += 1; if (typeof body.name === 'string' && body.name.trim()) board.name = words(body.name, LIMITS.name).trim();
      // A copied card shows what its original made.
      for (const [to, from] of Object.entries(plain(body.copies) ? body.copies : {}).slice(0, LIMITS.nodes)) if (kept.has(to) && !board.results[to] && board.results[from]?.status === 'done') board.results[to] = clone(board.results[from]);
      for (const key of Object.keys(board.results)) if (!kept.has(key)) delete board.results[key]; }));
  }
  // Steps taken by something other than the screen (an AI, a preset): cards are put down, wired, written and removed
  // in one go. Screens that have the canvas open show the result within a few seconds.
  // What someone wears in this scene is on the canvas as a picture, like the place and the things are: when a character card names
  // a kept scene outfit, that outfit's picture stands beside the card ("의상 · <who> · <outfit>"). It is wired into nothing — the
  // videos take the outfit from the character card — and is there to be seen and opened. (A drama the canvas made by itself
  // dressed its people from outfits nobody could see on the canvas: the birthday scene, 2026-12-02.)
  async function showOutfits(id) {
    if (typeof characters !== 'function') return;
    const board = owned(id), ops = [];
    for (const card of board.nodes.filter(row => row.kind === 'character' && row.outfitId && typeof row.characterId === 'string' && row.characterId)) {
      const outfit = (await characters('GET', '/characters/' + encodeURIComponent(card.characterId) + '/outfits/' + encodeURIComponent(card.outfitId)).catch(() => null))?.outfit;
      if (!outfit?.assetId || board.nodes.some(row => row.kind === 'image' && row.assetId === outfit.assetId) || ops.some(op => op.assetId === outfit.assetId)) continue;
      ops.push({ op: 'add', kind: 'image', title: ('의상 · ' + (card.title || '').trim() + ' · ' + (outfit.name || '')).slice(0, 120), assetId: outfit.assetId, ratio: '3:4', worn: true, near: card.id });
    }
    if (ops.length) await apply(id, { ops, keepApproved: true, outfitCards: false });
  }
  async function apply(id, body) {
    if (!plain(body) || !Array.isArray(body.ops) || !body.ops.length || body.ops.length > 100) throw fail(400, 'Provide 1 to 100 canvas steps.');
    owned(id); const step = (index, message) => fail(409, `Step ${index + 1}: ${message}`, 'canvas_step_refused');
    const retire = (next, old, into, asStep, index) => { const gone = node => next.results[node.id]?.earlier === true;
      if (old.id === into.id || old.kind !== into.kind || gone(old) || gone(into) || !['image', 'video', 'audio'].includes(old.kind)) throw step(index, 'retire takes a card into another of its kind, both in use.');
      const outs = id => next.wires.filter(wire => wire.from === id).map(wire => wire.to), ins = id => next.wires.filter(wire => wire.to === id).map(wire => next.nodes.find(node => node.id === wire.from)).filter(Boolean);
      const people = node => ins(node.id).some(row => row.kind === 'character'), chain = new Set([old.id]); let grew = true;
      while (grew) { grew = false; for (const node of next.nodes) { if (chain.has(node.id) || node.id === into.id || gone(node) || node.kind !== 'image') continue; const o = outs(node.id);
        const done = id => chain.has(id) || gone(next.nodes.find(row => row.id === id) || {}), upstream = people(node) && o.some(id => chain.has(id)) && o.every(done), downstream = ins(node.id).some(row => chain.has(row.id)) && o.every(id => chain.has(id));
        if (upstream || downstream) { chain.add(node.id); grew = true; } } }
      const korean = /[가-힣]/.test(next.name || '') || next.nodes.some(row => /[가-힣]/.test(row.title || '')), stem = `${String(into.title || '').trim()} · ${korean ? '이전' : 'earlier'} `;
      let no = Math.max(0, ...next.nodes.filter(row => String(row.title || '').startsWith(stem)).map(row => Number(String(row.title).slice(stem.length))).filter(Number.isFinite));
      if (asStep) { const was = next.results[old.id], now = next.results[into.id]; if (was?.status === 'done' && now?.status === 'done') { const ref = row => row.fileId ? { fileId: row.fileId } : row.promptId ? { promptId: row.promptId, index: row.index } : null;
        const mine = Array.isArray(now.steps) && now.steps.length ? now.steps : [{ label: 'made', ...ref(now) }]; if (ref(was)) now.steps = [{ label: 'from', ...ref(was) }, ...mine]; } }
      for (const id of chain) { const node = next.nodes.find(row => row.id === id); if (next.results[id]) next.results[id] = { ...next.results[id], earlier: true }; else next.results[id] = { status: 'done', earlier: true };
        if (node.kind === into.kind) { no += 1; node.title = words(stem + no, 120); } }
      next.wires = next.wires.filter(wire => !(chain.has(wire.from) && !chain.has(wire.to))); };
    for (const [index, op] of body.ops.entries()) if (!plain(op)) throw step(index, 'is not a step.');
    // A picture brought to the colours of another, by measure, not drawn again: each colour plane of it is given the brightness and
    // spread of the one it is to look like (a gain and an offset, as a cut is matched when a film is joined). Faces, clothes and
    // framing stay as they are, pixel for pixel. (Told in words to make C4 "warm like C3", the picture editor painted it orange.)
    const toned = new Map();
    for (const [index, op] of body.ops.entries()) { if (op.op !== 'tone') continue; const board = owned(id), node = board.nodes.find(row => row.id === op.id), like = board.nodes.find(row => row.id === op.like);
      if (!node || node.kind !== 'image' || board.results[node.id]?.status !== 'done' || board.results[node.id].earlier) throw step(index, 'give a made picture card to bring to other colours.');
      if (!like || !['image', 'video'].includes(like.kind) || board.results[like.id]?.status !== 'done') throw step(index, 'give a made picture or video to take the colours from ("like").');
      const sharp = (await import('sharp')).default, item = canvasMedia(board, node), from = canvasMedia(board, like);
      const bytes = item.assetId ? await readAsset(item.assetId) : await bytesOf(board, item);
      const ref = like.kind === 'video' ? (op.at === 'first' ? (await fromVideo(board, from, 'first.png', async (ffmpeg, input, output) => { const got = await framesAt(ffmpeg, input, dirname(output), [0]); await writeFile(output, got[0].bytes); })).bytes : await lastOf(board, from)) : from.assetId ? await readAsset(from.assetId) : await bytesOf(board, from);
      const stats = async buffer => (await sharp(buffer).removeAlpha().stats()).channels.slice(0, 3), mine = await stats(bytes), theirs = await stats(ref), strength = Number.isFinite(op.strength) ? Math.max(0.2, Math.min(1, op.strength)) : 1;
      // By default only the balance of the colours is taken (how much red, green and blue there is against the whole), and the
      // picture keeps its own brightness and contrast: matched whole to the last moment of C3 — a bright sky and a face close —
      // the dark gate of C4 came out darker and dull. "full" takes brightness and contrast as well, for two views of one place.
      const lum = rows => (rows[0].mean + rows[1].mean + rows[2].mean) / 3, full = op.mode === 'full';
      const gain = full ? mine.map((row, channel) => 1 + strength * (Math.max(0.75, Math.min(1.33, theirs[channel].stdev / Math.max(1, row.stdev))) - 1))
        : mine.map((row, channel) => 1 + strength * (Math.max(0.85, Math.min(1.18, (theirs[channel].mean / Math.max(1, lum(theirs))) / (Math.max(1, row.mean) / Math.max(1, lum(mine))))) - 1));
      const offset = full ? mine.map((row, channel) => strength * (theirs[channel].mean - row.mean * (1 + (gain[channel] - 1) / strength))) : [0, 0, 0];
      // (A balance that would brighten or darken the whole is brought back to the picture's own brightness.)
      if (!full) { const before = lum(mine), after = (mine[0].mean * gain[0] + mine[1].mean * gain[1] + mine[2].mean * gain[2]) / 3, keep = before / Math.max(1, after); for (const channel of [0, 1, 2]) gain[channel] *= keep; }
      const out = await sharp(bytes).removeAlpha().linear(gain, offset).png().toBuffer(), saved = await keepFile(id, out, 'image/png', `${node.title || 'Picture'}.png`);
      toned.set(index, { fileId: saved.fileId, fix: { like: like.title || like.id, mode: full ? 'full' : 'balance', gain: gain.map(value => Math.round(value * 1000) / 1000), offset: offset.map(value => Math.round(value * 10) / 10) } }); }
    // A moment of a made video taken out as a picture card of its own (the second chosen by the person, not only the last
    // moment a wire carries on), and a stretch of a video cut out as a video card of its own: two stretches of one take joined
    // by a joining card make one take with its middle gone. Both are cut from the video itself, frame for frame, not drawn again.
    const grabbed = new Map();
    // A picture made sharper and twice as large by the upscale model, as a card of its own beside it: a frame carried from video
    // to video loses detail each time (the walls of the flat went blotchy by C7), and is brought back before the next shot is made from it.
    for (const [index, op] of body.ops.entries()) { if (op.op !== 'larger') continue; const board = owned(id), node = board.nodes.find(row => row.id === op.id), item = node && canvasMedia(board, node);
      if (!node || node.kind !== 'image' || item?.kind !== 'image') throw step(index, 'give a picture card that holds a picture.');
      if (typeof imageEdit?.upscale !== 'function' || typeof readOutput !== 'function') throw fail(409, 'Pictures cannot be made larger here.');
      const bytes = item.assetId ? await readAsset(item.assetId) : await bytesOf(board, item), sharpLib = (await import('sharp')).default, meta = await sharpLib(bytes).metadata();
      const { started, index: at } = await upscaled(id, { imageDataUrl: `data:image/${meta.format === 'jpeg' ? 'jpeg' : 'png'};base64,` + bytes.toString('base64'), name: 'Picture.' + (meta.format === 'jpeg' ? 'jpg' : 'png') });
      const out = await sharpLib(await readOutput(owned(id).environmentId, started, at)).png().toBuffer(), saved = await keepFile(id, out, 'image/png', `${node.title || 'Picture'} · larger.png`);
      grabbed.set(index, { fileId: saved.fileId, size: saved.size }); }
    for (const [index, op] of body.ops.entries()) { if (op.op !== 'frame' && op.op !== 'clip') continue; const board = owned(id), node = board.nodes.find(row => row.id === op.id), item = node && canvasMedia(board, node);
      if (!node || node.kind !== 'video' || item?.kind !== 'video') throw step(index, 'give a video card that holds a video.');
      if (op.op === 'frame') { const at = Number(op.at); if (!Number.isFinite(at) || at < 0) throw step(index, 'say at which second ("at").');
        const got = await fromVideo(board, item, 'frame.png', async (ffmpeg, input, output) => { const info = await probeClip(ffmpeg, input), time = Math.max(0, Math.min(Math.max(0, (info.seconds || 0) - 0.04), at));
          await runFfmpeg(ffmpeg, ['-y', '-ss', time.toFixed(3), '-i', input, '-frames:v', '1', output]); return { at: Math.round(time * 100) / 100 }; });
        const saved = await keepFile(id, got.bytes, 'image/png', `${node.title || 'Video'} · ${got.at}s.png`); grabbed.set(index, { fileId: saved.fileId, size: saved.size, at: got.at }); }
      else { const from = Number(op.from), to = Number(op.to); if (!(Number.isFinite(from) && Number.isFinite(to) && from >= 0 && to - from >= 0.2)) throw step(index, 'say where the piece begins and ends ("from", "to"), at least 0.2 s apart.');
        const got = await fromVideo(board, item, 'piece.mp4', async (ffmpeg, input, output) => { const info = await probeClip(ffmpeg, input), end = Math.min(to, info.seconds || to), start = Math.min(from, Math.max(0, end - 0.2));
          await runFfmpeg(ffmpeg, ['-y', '-ss', start.toFixed(3), '-i', input, '-t', (end - start).toFixed(3), '-c:v', 'libx264', '-crf', '16', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', output]);
          return { span: [Math.round(start * 100) / 100, Math.round(end * 100) / 100] }; });
        const saved = await keepFile(id, got.bytes, 'video/mp4', `${node.title || 'Video'} · ${got.span[0]}-${got.span[1]}s.mp4`); grabbed.set(index, { fileId: saved.fileId, span: got.span }); } }
    const refs = {}, added = [], ignored = [], sets = [], spot = plain(body.at) && Number.isFinite(body.at.x) && Number.isFinite(body.at.y) ? { x: Math.round(body.at.x), y: Math.round(body.at.y) } : null;
    // (Laying the cards out again after the screen measured them — asked by itself, "quiet" — is not a change to the canvas.)
    const quiet = body.quiet === true && body.ops.every(op => op.op === 'arrange');
    const board = await update(id, Object.assign(next => { let row = spot ? { ...spot } : null;
      // A change the person chose themselves (another way to tell a moment, picked from the stop) is approved by that choice:
      // the direction they had approved stays approved as it now is, instead of asking again for what they just chose.
      const keep = body.keepApproved === true ? (next.groups || []).filter(group => group.approved && group.approved.key === canvasGroupKey(next, group) && /^(?:연출|Direction)$/.test(group.name || '')).map(group => group.id) : [];
      const idOf = key => typeof key === 'string' ? refs[key] || key : '', find = (index, key) => { const node = next.nodes.find(item => item.id === idOf(key)); if (!node) throw step(index, `there is no card "${key}".`); return node; };
      const wireUp = (index, from, to) => { if (from.id === to.id || !CANVAS_TAKES[to.kind].includes(from.kind)) throw step(index, `a ${from.kind} card cannot go into a ${to.kind} card.`); if (to.kind === 'character') { if (next.wires.some(wire => wire.to === from.id && next.nodes.find(row => row.id === wire.from)?.kind === 'character')) throw step(index, 'a picture a person is drawn into cannot be what someone wears: wire in a picture of the clothes alone, with nobody in them.'); from.prop = true; } /* (what someone wears is a thing: it stands with the props) */
        if ((to.fileId || to.assetId) && !next.results[to.id]) throw step(index, 'a card that only holds a file or library item takes nothing in.');
        if (!next.wires.some(wire => wire.from === from.id && wire.to === to.id)) next.wires.push({ id: randomUUID(), from: from.id, to: to.id }); };
      const unwired = [], wired = [];
      for (const [index, op] of body.ops.entries()) {
        if (op.op === 'add') { if (!KINDS.has(op.kind)) throw step(index, 'choose text, image, video, audio or character.'); if (next.nodes.length >= LIMITS.nodes) throw step(index, 'the canvas holds the most cards it can (2000).');
          const node = { id: randomUUID(), kind: op.kind, title: words(op.title, 120), x: 0, y: 0, w: WIDTHS[op.kind] || 360 };
          // A character card comes with its pictures, a library card with its asset: whoever takes the step has looked them up.
          for (const key of ['text', 'prompt', 'lyrics', 'ratio', 'recipeId', 'editEngine', 'seconds', 'start', 'inherit', 'view', 'mode', 'engine', 'pace', 'voiceId', 'characterId', 'pictures', 'assetId', 'size', 'casting', 'brief', 'models', 'spread', 'wear', 'outfitId', 'at', 'sing', 'skip', 'hold', 'titled', 'subtitled', 'captionAt', 'intent', 'ends', 'begin', 'move', 'mute', 'tight', 'close', 'redraw', 'touch', 'touchAt', 'keep', 'cut', 'carry', 'worn', 'prop', 'lookFrom', 'faceSize', 'heads', 'facing', 'sides', 'cuts', 'ambience', 'via']) if (op[key] !== undefined) node[key] = op[key];
          // A file already brought onto this canvas can be put on a card by a step too, as by hand.
          if (typeof op.fileId === 'string' && next.files?.[op.fileId] && ['image', 'video', 'audio'].includes(op.kind)) node.fileId = op.fileId;
          // On a canvas laid out by a preset, a picture or video made without a ratio takes the preset's (a short is 9:16 throughout).
          if ((op.kind === 'image' || op.kind === 'video') && op.ratio === undefined && next.preset?.options?.ratio in CANVAS_RATIOS) node.ratio = next.preset.options.ratio;
          if (op.kind === 'character' && op.casting !== true && (!ID.test(op.characterId || '') || !Array.isArray(op.pictures) || !op.pictures.length)) throw step(index, 'a character card needs its character and approved pictures, or is a new character to cast.');
          const sources = (Array.isArray(op.from) ? op.from : op.from ? [op.from] : []).map(key => find(index, key)), near = op.near ? find(index, op.near) : null, height = cardHeight(node);
          // Where it lands: where it was told to; else right of what goes into it; else in a column — at the spot the
          // steps were asked for, or at the left under everything — so that what is made from that column reads from left to right.
          if (Number.isFinite(op.x) && Number.isFinite(op.y)) { node.x = Math.round(op.x); node.y = Math.round(op.y); }
          else if (sources.length || near) { const beside = sources.length ? sources : [near]; [node.x, node.y] = clearSpot(next.nodes, Math.max(...beside.map(item => item.x + item.w)) + 120, Math.min(...beside.map(item => item.y)), node.w, height); }
          else { if (!row) row = { x: next.nodes.length ? Math.min(...next.nodes.map(item => item.x)) : 0, y: next.nodes.length ? Math.max(...next.nodes.map(item => item.y + cardHeight(item))) + 90 : 0 };
            [node.x, node.y] = clearSpot(next.nodes, row.x, row.y, node.w, height); row.y = node.y + height + 44; }
          next.nodes.push(node); for (const source of sources) wireUp(index, source, node);
          if (typeof op.ref === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,31}$/.test(op.ref)) refs[op.ref] = node.id; added.push(node.id); }
        else if (op.op === 'wire') { const from = find(index, op.from), to = find(index, op.to); wireUp(index, from, to); wired.push({ from: from.id, to: to.id }); }
        // Part of a card's words changed in place ("find" → "put"), so a long card is changed where it changes and the rest stays as it was.
        else if (op.op === 'edit') { const node = find(index, op.id), field = op.field === 'prompt' ? 'prompt' : 'text', was = String(node[field] ?? ''), what = String(op.find ?? ''), at = what ? was.indexOf(what) : -1;
          if (typeof op.put !== 'string') throw step(index, 'say what stands there instead ("put").');
          if (at < 0) throw step(index, `the words to change are not in "${node.title || node.kind}" — copy them exactly as they stand.`);
          if (was.indexOf(what, at + 1) >= 0) throw step(index, `the words to change stand more than once in "${node.title || node.kind}" — take a few more words around them.`);
          node[field] = was.slice(0, at) + op.put + was.slice(at + what.length); }
        else if (op.op === 'set') { const node = find(index, op.id); if (!plain(op.fields)) throw step(index, 'say which fields to change.');
          // What a step asks that a card cannot carry is told back, not dropped without a word ("sound" on the joining card was dropped, and the AI said the rain was laid).
          { const allowed = new Set(['title', 'text', 'prompt', 'lyrics', 'ratio', 'recipeId', 'editEngine', 'seconds', 'start', 'mode', 'begin', 'engine', 'pace', 'voiceId', 'models', 'spread', 'wear', 'outfitId', 'at', 'sing', 'skip', 'hold', 'titled', 'subtitled', 'captionAt', 'intent', 'ends', 'move', 'mute', 'tight', 'close', 'redraw', 'touch', 'touchAt', 'keep', 'cut', 'carry', 'worn', 'prop', 'lookFrom', 'faceSize', 'heads', 'facing', 'sides', 'cuts', 'ambience', 'sound', 'via', 'x', 'y']), unknown = Object.keys(op.fields).filter(key => !allowed.has(key)); if (unknown.length) ignored.push({ id: node.id, title: node.title || node.kind, keys: unknown, why: 'not a field this card takes' }); sets.push({ id: node.id, fields: Object.fromEntries(Object.entries(op.fields).filter(([key, value]) => allowed.has(key) && value !== null)) }); }
          for (const key of ['title', 'text', 'prompt', 'lyrics', 'ratio', 'recipeId', 'editEngine', 'seconds', 'start', 'mode', 'begin', 'engine', 'pace', 'voiceId', 'models', 'spread', 'wear', 'outfitId', 'at', 'sing', 'skip', 'hold', 'titled', 'subtitled', 'captionAt', 'intent', 'ends', 'move', 'mute', 'tight', 'close', 'redraw', 'touch', 'touchAt', 'keep', 'cut', 'carry', 'worn', 'prop', 'lookFrom', 'faceSize', 'heads', 'facing', 'sides', 'cuts', 'ambience', 'sound', 'via', 'x', 'y']) if (op.fields[key] !== undefined) { if (op.fields[key] === null) delete node[key]; else node[key] = op.fields[key]; } }
        else if (op.op === 'remove') { const node = find(index, op.id), title = String(node.title || '').trim(), earlier = id => next.results?.[id]?.earlier === true;
          // Its earlier takes go with it ("<title> · 이전 N"): left behind, they stood on the canvas as takes of a card no longer there.
          // (Only when no other card of that kind still has that title, and not when an earlier take is itself removed.)
          const named = new RegExp('^' + title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' · (이전|earlier) \\d+$');
          const takes = title && !earlier(node.id) && !next.nodes.some(row => row.id !== node.id && row.kind === node.kind && !earlier(row.id) && String(row.title || '').trim() === title)
            ? next.nodes.filter(row => row.id !== node.id && row.kind === node.kind && earlier(row.id) && named.test(String(row.title || '').trim())).map(row => row.id) : [];
          const gone = new Set([node.id, ...takes]); next.nodes = next.nodes.filter(item => !gone.has(item.id)); next.wires = next.wires.filter(wire => !gone.has(wire.from) && !gone.has(wire.to)); }
        else if (op.op === 'unwire') { const from = find(index, op.from), to = find(index, op.to); next.wires = next.wires.filter(wire => !(wire.from === from.id && wire.to === to.id)); unwired.push({ from: from.id, to: to.id, index }); }
        // An earlier take is taken back: what it made and what the card it was a take of made change places. (The words stay: the
        // card under a remade card is a copy of it as it was when it was made again, so its words are already the later ones.)
        // (A take made again is not always the better one: a remake that fixed a strap flickered where the first take was clean.)
        else if (op.op === 'line') placeLine(next, find(index, op.id).id, op.index, Number(op.from), Number(op.to), message => step(index, message));
        // A file of the canvas put back as what a card made (one it made before, whose card lost it): only into a card that holds
        // nothing made now, so nothing is overwritten; the person chose it.
        else if (op.op === 'file') { const node = find(index, op.id), now = next.results[node.id]; if (node.kind !== 'image' || !next.files?.[op.fileId] || !/^image\//.test(next.files[op.fileId].mime || '')) throw step(index, 'that is not a picture file of this canvas.');
          if (now?.status === 'done' || ['queued', 'running'].includes(now?.status)) throw step(index, 'that card holds something made; take it back as an earlier take instead.');
          next.results[node.id] = { status: 'done', kind: 'image', fileId: op.fileId, check: { ok: true, note: words(op.note || (/[가-힣]/.test(next.name || '') ? '사람이 예전 파일로 되돌림.' : 'Put back by the person from an earlier file.'), 300), by: 'person', at: stamp() }, at: stamp() }; }
        // (See "grabbed" above.) The new card stands beside the video it was taken from, in that video's cut.
        else if (op.op === 'frame' || op.op === 'clip' || op.op === 'larger') { const node = find(index, op.id), made = grabbed.get(index); if (!made) throw step(index, op.op === 'larger' ? 'that picture could not be made larger.' : 'that could not be taken out of the video.');
          if (next.nodes.length >= LIMITS.nodes) throw fail(409, FULL, 'canvas_full'); const korean = /[가-힣]/.test(next.name || '') || /[가-힣]/.test(node.title || ''), unit = korean ? '초' : ' s';
          const kind = op.op === 'clip' ? 'video' : 'image', label = op.op === 'larger' ? (korean ? '선명하게' : 'sharper') : op.op === 'frame' ? `${made.at}${unit}` : `${made.span[0]}–${made.span[1]}${unit}`;
          const card = { id: randomUUID(), kind, title: words(typeof op.title === 'string' && op.title.trim() ? op.title : `${String(node.title || '').trim()} · ${label}`, 120), x: 0, y: 0, w: WIDTHS[kind] || 360, fileId: made.fileId, ...(node.ratio ? { ratio: node.ratio } : {}) };
          if (kind === 'image' && made.size) card.size = made.size; else if (node.size) card.size = node.size;
          [card.x, card.y] = clearSpot(next.nodes, node.x + node.w + 60, node.y, card.w, cardHeight(card)); next.nodes.push(card);
          const group = next.groups.find(row => row.nodeIds.includes(node.id) && !/^(?:이전 결과|Earlier takes)$/.test(row.name || '')); if (group) group.nodeIds.push(card.id);
          if (typeof op.ref === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,31}$/.test(op.ref)) refs[op.ref] = card.id; added.push(card.id); }
        // The person passes a made card as it is (after a request stopped on it): in use, whatever was measured or judged of it.
        else if (op.op === 'tone') { const node = find(index, op.id), old = next.results[node.id], made = toned.get(index); if (!made) throw step(index, 'its colours could not be measured.');
          if (next.nodes.length >= LIMITS.nodes) throw fail(409, FULL, 'canvas_full'); const copy = { ...clone(node), id: randomUUID(), title: earlierTakeTitle(next, node) }; delete copy.fileId; delete copy.assetId; delete copy.size; delete copy.touch; delete copy.touchAt;
          [copy.x, copy.y] = clearSpot(next.nodes, node.x, node.y + cardHeight(node) + 40, node.w, cardHeight(node)); next.nodes.push(copy);
          for (const wire of next.wires.filter(row => row.to === node.id)) next.wires.push({ id: randomUUID(), from: wire.from, to: copy.id });
          const group = next.groups.find(row => row.nodeIds.includes(node.id)); if (group) group.nodeIds.push(copy.id);
          next.results[copy.id] = { ...old, earlier: true }; next.results[node.id] = { status: 'done', kind: 'image', fileId: made.fileId, toned: made.fix, ...(old.face ? { face: old.face } : {}), ...(old.check ? { check: old.check } : {}), ...(old.drawnFrom ? { drawnFrom: old.drawnFrom } : {}), at: stamp() , steps: [...(Array.isArray(old.steps) && old.steps.length ? old.steps : [old.fileId ? { label: 'made', fileId: old.fileId } : old.promptId ? { label: 'made', promptId: old.promptId, index: old.index } : null].filter(Boolean)), { label: 'tone', fileId: made.fileId }] }; }
        else if (op.op === 'pass') { const node = find(index, op.id), result = next.results[node.id]; if (result?.status !== 'done' || result.earlier) throw step(index, 'that card has nothing made to pass.');
          result.check = { ...(result.check?.sees ? { sees: result.check.sees } : {}), ok: true, note: words(op.note || (/[가-힣]/.test(next.name || '') ? '사람이 확인하고 그대로 씀.' : 'Passed by the person as it is.'), 300), by: 'person', at: stamp() }; }
        else if (op.op === 'take') { const earlier = find(index, op.id), old = next.results[earlier.id]; if (!old?.earlier || old.status !== 'done') throw step(index, 'that card is not an earlier take.');
          const fed = id => next.wires.filter(wire => wire.to === id).map(wire => wire.from).sort().join(' ');
          // Two cuts may be fed by the same cards (two pictures of one room): the card this was a take of is the one it stands with —
          // in its group, else the nearest.
          const together = row => next.groups.some(group => group.nodeIds.includes(row.id) && group.nodeIds.includes(earlier.id)) ? 0 : 1, far = row => Math.hypot(row.x - earlier.x, row.y - earlier.y);
          const main = op.into ? (() => { const into = find(index, op.into); return into.kind === earlier.kind && !next.results[into.id]?.earlier && !['queued', 'running'].includes(next.results[into.id]?.status) ? into : null; })() : next.nodes.filter(row => row.id !== earlier.id && row.kind === earlier.kind && (row.mode || '') === (earlier.mode || '') && (row.at ?? null) === (earlier.at ?? null) && ['done', 'failed'].includes(next.results[row.id]?.status) && !next.results[row.id].earlier && fed(row.id) === fed(earlier.id)).sort((one, two) => together(one) - together(two) || far(one) - far(two))[0];
          if (!main) throw step(index, 'the card this was a take of is no longer there, or is being made.');
          const now = next.results[main.id]; next.results[main.id] = { ...old, placedAt: stamp() }; delete next.results[main.id].earlier;
          // The person chose it: it is in use as passed, whatever was measured or judged of it before.
          if (op.by === 'person') next.results[main.id].check = { ...(old.check?.sees ? { sees: old.check.sees } : {}), ok: true, note: words(op.note || (/[가-힣]/.test(next.name || '') ? '사람이 골라서 씀.' : 'Chosen by the person.'), 300), by: 'person', at: stamp() };
          // What the card held is kept as an earlier take only when there is something in it: a remake that failed or was
          // stopped holds nothing, and its card goes.
          if (now?.status === 'done') next.results[earlier.id] = { ...now, earlier: true };
          else { delete next.results[earlier.id]; next.nodes = next.nodes.filter(item => item.id !== earlier.id); next.wires = next.wires.filter(wire => wire.from !== earlier.id && wire.to !== earlier.id); for (const group of next.groups) group.nodeIds = group.nodeIds.filter(id => id !== earlier.id); }
          if (canvasColumned(next)) arrangeCanvasShorts(next); else if (next.preset?.flow === 'stages') arrangeDrama(next); }
        else if (op.op === 'group') { const nodeIds = (Array.isArray(op.ids) ? op.ids : []).map(key => find(index, key).id); if (nodeIds.length < 1) throw step(index, 'a group holds at least one card.'); const name = words(op.name, 120), same = next.groups.find(row => row.name === name);
          // (A group of the name there is already takes the cards in: two boxes of one name were two "장소" on one board.)
          if (same) same.nodeIds = [...new Set([...same.nodeIds, ...nodeIds])]; else next.groups.push({ id: randomUUID(), name, nodeIds }); }
        // What whoever looked at a made card found: fine, or what is off. It stays with what the card made.
        else if (op.op === 'check') { const node = find(index, op.id), result = next.results[node.id]; if (result?.status === 'done') { const sees = words(op.sees, 700).trim() || result.check?.sees || ''; const measured = canvasMeasuredFault(result); const overrule = measured && op.ok !== false ? words(op.overrule, 200).trim() : ''; result.check = { ok: op.ok !== false && (!measured || Boolean(overrule)), note: measured && op.ok !== false ? words(overrule ? `${op.note || ''} (${measured} Overruled: ${overrule})` : `${measured} ${op.note || ''}`, 300) : words(measured && !/Measured:/.test(op.note || '') ? `${measured} ${op.note || ''}` : op.note, 300), ...(sees ? { sees } : {}), at: stamp() }; } }
        else if (op.op === 'arrange') { /* the timeline of every song is laid out anew after the steps */ }
        // A card replaced by another (a cut now starts on another picture): the old one becomes an earlier take of the new one, and
        // with it what was made only for it — the pictures of people it was made from, the copies made of it. Left where it was, it
        // stood among the cards in use with nothing to say what it had been (the old C4 picture, its colour copy, Leo alone at the
        // gate). "as": "step" — it was what the new one was made from: it is kept as the first of the new one's steps instead.
        else if (op.op === 'retire') { retire(next, find(index, op.id), find(index, op.into), op.as === 'step', index); }
        // A cut of a short that is given up: its cards (and its montage shots, and what they held before) are retitled as set
        // aside, taken out of what they went into, and gathered in one folded group; arranging then stands them at the side.
        // An approval taken back (pressed by mistake): the stage waits for approval again; what was made stays as it is.
        else if (op.op === 'unapprove') { const group = (next.groups || []).find(row => row.id === op.group || row.name === op.group); if (!group) throw step(index, `there is no group "${op.group}".`); delete group.approved; }
        // One card set aside (a picture that is not used after all, an earlier way of making a cut): it and what it held before go to the
        // group at the side, its wires to what is still used are cut, and it is no longer part of any stage. There was no step for this,
        // so cards were retitled "보류 · …" where they stood — and the arranging put them among the places, which then waited to be approved again.
        else if (op.op === 'aside' && op.id) { const node = find(index, op.id), gone = take => next.results[take.id]?.earlier === true, ids = new Set([node.id]);
          for (const take of next.nodes) if (gone(take) && take.kind === node.kind && Math.abs(take.x - node.x) < 3 && take.y > node.y && (take.title || '').startsWith((node.title || '') + ' ·')) ids.add(take.id);
          next.wires = next.wires.filter(wire => !(ids.has(wire.from) && !ids.has(wire.to))); const korean = /[\uac00-\ud7a3]/.test(node.title || '') || next.nodes.some(row => /[\uac00-\ud7a3]/.test(row.title || ''));
          if (!/^\s*\((?:보류|set aside)\)/i.test(node.title || '')) node.title = words(`${korean ? '(보류)' : '(set aside)'} ${node.title}`, 120);
          next.groups = next.groups || []; let group = next.groups.find(item => ASIDE_GROUP.test(item.name || '')); if (!group) { group = { id: randomUUID(), name: korean ? '보류' : 'Set aside', nodeIds: [] }; next.groups.push(group); }
          group.nodeIds = [...new Set([...group.nodeIds, ...ids])]; group.folded = true; for (const other of next.groups) if (other !== group) other.nodeIds = other.nodeIds.filter(key => !ids.has(key)); }
        else if (op.op === 'aside') { const cut = String(op.cut || '').replace(/^C/i, '').toLowerCase(), gone = node => next.results[node.id]?.earlier === true;
          const cards = next.nodes.filter(node => !gone(node) && ['image', 'video'].includes(node.kind) && (shortsCut(node.title)?.id === cut || shortsShot(node.title)?.cut === cut));
          if (!cards.length) throw step(index, 'there is no cut ' + op.cut + ' to set aside.');
          const korean = cards.some(node => /[\uac00-\ud7a3]/.test(node.title || '')), ids = new Set(cards.map(node => node.id));
          for (const node of cards) for (const take of next.nodes) if (gone(take) && take.kind === node.kind && Math.abs(take.x - node.x) < 3 && take.y > node.y) ids.add(take.id);
          next.wires = next.wires.filter(wire => !(ids.has(wire.from) && !ids.has(wire.to)));
          for (const node of cards) node.title = words(`${korean ? '(보류)' : '(set aside)'} ${node.title}`, 120);
          next.groups = next.groups || []; let group = next.groups.find(item => ASIDE_GROUP.test(item.name || '')); if (!group) { group = { id: randomUUID(), name: korean ? '보류' : 'Set aside', nodeIds: [] }; next.groups.push(group); }
          group.nodeIds = [...new Set([...group.nodeIds, ...ids])]; group.folded = true; for (const other of next.groups) if (other !== group) other.nodeIds = other.nodeIds.filter(key => !ids.has(key)); }
        else throw step(index, 'use add, wire, unwire, set, remove, group, check, retire, frame, clip or larger.');
      }
      // A card taken out of what it went into and another of its kind wired in its place, in the same steps, was replaced: when
      // the old one now goes into nothing, it becomes an earlier take of the new one (see "retire").
      for (const cut of unwired) { const old = next.nodes.find(node => node.id === cut.from), by = wired.map(row => row.to === cut.to ? next.nodes.find(node => node.id === row.from) : null).find(node => node && node.kind === old?.kind && node.id !== old.id);
        if (!old || !by || next.results[old.id]?.earlier || next.results[old.id]?.status !== 'done' || !next.wires.filter(wire => wire.from === old.id).every(wire => { const to = next.nodes.find(node => node.id === wire.to); return to?.kind === 'image' && !next.wires.some(row => row.from === to.id); })) continue; /* (copies of it that go into nothing go with it) */ try { retire(next, old, by, false, cut.index); } catch {} }
      // Videos were given their place in a song, or it was changed: the song's timeline is laid out anew.
      if (body.ops.some(op => op.op === 'add' && op.kind === 'video' && Number.isFinite(op.at) || op.op === 'set' && plain(op.fields) && op.fields.at !== undefined || op.op === 'arrange')) arrangeCanvasSongs(next);
      // A drama made from a story scene carries the bible's own words under each cut of its cut list, and says which of the scene's
      // flow lines no cut takes: what the person approves is held against what the story says, not only against what the AI wrote.
      if (next.preset?.id === 'drama' && next.preset?.flow !== 'stages' && next.story) { try { const brief = stories.sceneBrief(next.story.storyId, next.story.sceneId); canvasQuoteFlows(next, brief.scene.cuts?.length ? brief.scene.cuts : brief.scene.flow || []); } catch { /* no story to quote */ } }
      // A short keeps its columns in order after every change.
      if (canvasColumned(next)) arrangeCanvasShorts(next); else if (next.preset?.flow === 'stages') arrangeDrama(next);
      // A film's joining card takes its sound from the ambience cards and the song that say which cuts they lie under.
      if (['film', 'drama', 'shorts'].includes(next.preset?.id)) fillCanvasSound(next);
      // A music video keeps its columns too: what is added (a place, a saved place, a singer) goes into its column and group at once,
      // not left where it was put down. (Before the song has its cuts, only the columns left of where the song will stand.)
      else if (next.preset?.id === 'mv' && !body.ops.some(op => op.op === 'add' && op.kind === 'video' && Number.isFinite(op.at) || op.op === 'set' && plain(op.fields) && op.fields.at !== undefined || op.op === 'arrange') && !arrangeCanvasSongs(next)) arrangeMvShared(next, next.nodes.filter(node => next.results?.[node.id]?.earlier !== true && !(node.kind === 'audio' && node.mode === 'music' && next.songs?.[node.id]?.seconds > 0 && next.wires.some(wire => wire.from === node.id))));
      // The same rules as a save from the screen: only what a card of its kind may carry is kept.
      const layout = cleanCanvasLayout(next, next.files), kept = new Set(layout.nodes.map(node => node.id)); Object.assign(next, layout); next.layoutRevision += 1;
      for (const key of Object.keys(next.results)) if (!kept.has(key)) delete next.results[key];
      // What was set but did not survive the rules of its card (a value out of range, a field of another kind of card) is told back too.
      for (const row of sets) { const node = next.nodes.find(item => item.id === row.id); if (!node) continue; const lost = Object.keys(row.fields).filter(key => !['x', 'y'].includes(key) && node[key] === undefined); if (lost.length) ignored.push({ id: node.id, title: node.title || node.kind, keys: lost, why: 'not kept by the rules of this card' }); }
      // A number kept other than asked (a length below the shortest a card takes) is said with what it is now.
      for (const row of sets) { const node = next.nodes.find(item => item.id === row.id); if (!node) continue; const moved = Object.entries(row.fields).filter(([key, value]) => !['x', 'y'].includes(key) && typeof value === 'number' && Number.isFinite(node[key]) && node[key] !== value); if (moved.length) ignored.push({ id: node.id, title: node.title || node.kind, keys: moved.map(([key, value]) => `${key} ${value} → ${node[key]}`), why: 'kept within what this card takes' }); }
      for (const group of (next.groups || []).filter(group => keep.includes(group.id) && group.approved)) group.approved = { key: canvasGroupKey(next, group), at: group.approved.at, by: 'chosen' }; }, { quiet }));
    if (body.outfitCards !== false && body.ops.some(op => plain(op) && (op.outfitId || plain(op.fields) && op.fields.outfitId))) await showOutfits(id).catch(() => {});
    return { refs, added, ...(ignored.length ? { ignored } : {}), ...describeCanvas(owned(id), state(owned(id))) };
  }
  // A canvas is put away, not destroyed: its file moves to the trash folder.
  async function remove(id) { const board = owned(id); if (active?.boardId === id || queue.some(job => job.boardId === id)) throw fail(409, 'This canvas is still making something. Stop it first.');
    await mkdir(trashRoot, { recursive: true }); await rename(join(boardRoot, id + '.json'), join(trashRoot, `${id}-${Date.now()}.json`)); boards.delete(id); return { removed: board.id }; }
  // What was put away: listed, brought back, or deleted for good. Deleting for good takes the canvas and its own files
  // (what was uploaded to it and the videos it joined); what it made stays with the engine's output and in Assets.
  const TRASHED = /^([A-Za-z0-9_-]+)-(\d{10,})\.json$/;
  const trashFile = key => { const name = String(key || '') + '.json', match = TRASHED.exec(name); if (!match || !ID.test(match[1])) throw fail(404, 'This is not in the trash.'); return { name, id: match[1], at: Number(match[2]) }; };
  async function trashed() { let names = []; try { names = await readdir(trashRoot); } catch { return []; } const items = [];
    for (const name of names) { const match = TRASHED.exec(name); if (!match || !ID.test(match[1])) continue;
      try { const board = JSON.parse(await readFile(join(trashRoot, name), 'utf8')); if (!plain(board) || board.id !== match[1]) continue;
        items.push({ key: name.slice(0, -5), id: board.id, name: words(board.name, 120), removedAt: new Date(Number(match[2])).toISOString(), cards: Array.isArray(board.nodes) ? board.nodes.length : 0, files: plain(board.files) ? Object.keys(board.files).length : 0 }); } catch {} }
    return items.sort((one, two) => two.removedAt.localeCompare(one.removedAt)); }
  async function restore(key) { const file = trashFile(key); if (boards.has(file.id)) throw fail(409, 'A canvas with the same identity is in the list already.');
    let board; try { board = JSON.parse(await readFile(join(trashRoot, file.name), 'utf8')); } catch { throw fail(404, 'This is not in the trash.'); } if (!plain(board) || board.id !== file.id) throw fail(422, 'This canvas could not be read.');
    for (const result of Object.values(board.results || {})) if (['queued', 'running'].includes(result.status)) { result.status = 'failed'; result.error = 'The app was closed while this was being made.'; }
    if (!Number.isInteger(board.layoutRevision)) board.layoutRevision = 1;
    await rename(join(trashRoot, file.name), join(boardRoot, file.id + '.json')); boards.set(board.id, board); return { restored: board.id, name: board.name }; }
  // Deleting a canvas for good takes everything that canvas made: the pictures, videos and sounds of its cards (earlier takes
  // and passed-over takes too) go to the Recycle Bin, and its own folder (the videos it joined, its copies of what was uploaded
  // to it) is removed. Left alone: what was listed in Assets from it, what a character uses (a place, a voice sample), what any
  // other canvas holds or uses, what is used anywhere else in the app — and everything that came from elsewhere (library items
  // and characters brought in are only pointed at). Asked once it only counts; it does it when told so.
  async function purge(key, confirm) { const file = trashFile(key); let board; try { board = JSON.parse(await readFile(join(trashRoot, file.name), 'utf8')); } catch { throw fail(404, 'This is not in the trash.'); }
    const twin = boards.has(file.id) || (await trashed()).some(row => row.id === file.id && row.key !== key), held = new Set(Object.values(plain(board.kept) ? board.kept : {})), standing = new Set();
    for (const other of boards.values()) { for (const assetId of Object.values(other.kept || {})) held.add(assetId);
      for (const node of other.nodes) { if (node.assetId) held.add(node.assetId); for (const picture of node.pictures || []) if (picture?.assetId) held.add(picture.assetId); const result = other.results[node.id]; if (result?.promptId) standing.add(result.promptId); } }
    // (A canvas that is also in the list, or in the trash a second time, keeps what it made: only this copy of it goes.)
    const prompts = twin || !plain(board) ? [] : [...new Set([...Object.values(board.results || {}).map(result => result?.promptId), ...(Array.isArray(board.made) ? board.made : [])])].filter(promptId => typeof promptId === 'string' && promptId && !standing.has(promptId));
    const lists = prompts.length && typeof assetsOf === 'function' ? await assetsOf(board.environmentId, prompts) : prompts.map(() => []);
    // (With the library items it took in as its own: those a character still uses stay.)
    const taken = twin || !Array.isArray(board?.madeAssets) ? [] : board.madeAssets.filter(assetId => typeof assetId === 'string' && ID.test(assetId));
    // (This canvas's own file in the trash names what it made: it is not a use of them.)
    for (const assetId of (prompts.length || taken.length) && typeof usedAssets === 'function' ? await usedAssets({ except: [join(trashRoot, file.name)] }) : []) held.add(assetId);
    const all = [...new Set([...lists.flatMap(list => (list || []).map(item => item.assetId)), ...taken])], files = all.filter(assetId => !held.has(assetId)), own = twin || !plain(board.files) ? 0 : Object.keys(board.files).length;
    const found = { files: files.length, left: all.length - files.length, own };
    if (confirm !== true) return { found };
    if (files.length && typeof recycleAssets !== 'function') throw fail(503, 'Files cannot be sent to the Recycle Bin from the canvas here.');
    const gone = files.length ? (await recycleAssets(files)).length : 0;
    await rm(join(trashRoot, file.name), { force: true }); if (!twin) await rm(join(fileRoot, file.id), { recursive: true, force: true });
    forgetAssets?.(); return { deleted: key, found, gone }; }
  async function keepFile(id, bytes, mime, name) {
    const board = owned(id); if (!bytes.length || bytes.length > LIMITS.uploadBytes) throw fail(413, 'This file is too large for the canvas.');
    if (Object.keys(board.files).length >= LIMITS.files) throw fail(409, 'This canvas holds too many files.');
    const size = mime.startsWith('image/') ? canvasImageSize(bytes) : null; if (mime.startsWith('image/') && !size) throw fail(400, 'This picture could not be read.');
    const fileId = randomUUID(), folder = join(fileRoot, id); await mkdir(folder, { recursive: true }); await writeFile(join(folder, fileId + '.' + UPLOADS[mime]), bytes, { flag: 'wx', mode: 0o600 });
    const file = { mime, name: words(name, 200), bytes: bytes.length, ...(size ? { size } : {}) };
    await update(id, next => { next.files[fileId] = file; }); return { fileId, ...file };
  }
  async function upload(id, body) {
    owned(id); const match = plain(body) && typeof body.dataUrl === 'string' && body.dataUrl.match(/^data:([a-z]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/), mime = match && (match[1] === 'audio/x-wav' || match[1] === 'audio/wave' ? 'audio/wav' : match[1] === 'audio/mp3' ? 'audio/mpeg' : match[1]);
    if (!match || !UPLOADS[mime]) throw fail(400, 'Use a PNG, JPEG or WebP picture, an MP4 or WebM video, or a WAV, MP3 or FLAC sound.');
    return keepFile(id, Buffer.from(match[2], 'base64'), mime, body.name);
  }
  const filePath = (board, fileId) => { const file = board.files[fileId]; if (!file) throw fail(404, 'This file was not found.'); return join(fileRoot, board.id, fileId + '.' + UPLOADS[file.mime]); };
  // What a card made stays with its canvas, out of the library's general list. Keeping it shows it there: something made here is
  // the same library item, now listed; a joined or added video is copied into the app's Director output folder. The card remembers.
  async function keep(id, body) { const board = owned(id), node = board.nodes.find(row => row.id === body?.nodeId), item = node && canvasMedia(board, node);
    if (!node || !item || item.assetId || !(item.fileId ? node.kind === 'video' : item.promptId)) throw fail(409, 'Choose a card that holds something made here, or a joined or added video.');
    const known = board.kept?.[item.key];
    if (body?.keep === false) { if (known && !item.fileId) { await update(id, next => { delete next.kept[item.key]; }); forgetAssets?.(); } return { assetId: known || null, kept: Boolean(known && item.fileId) }; }
    if (known) return { assetId: known, already: true };
    let assetId;
    if (item.fileId) { if (typeof keepVideo !== 'function') throw fail(503, 'The library cannot take videos from the canvas here.');
      const saved = await keepVideo(filePath(board, item.fileId), words(node.title || board.name || 'Canvas video', 80)); if (!ID.test(saved?.assetId || '')) throw fail(502, 'The video was copied, but the library did not list it.'); assetId = saved.assetId; }
    else { const found = typeof assetOf === 'function' ? await assetOf(board.environmentId, item.promptId, item.index) : null; if (!ID.test(found?.assetId || '')) throw fail(409, 'The library has not listed this yet. Try again in a moment.'); assetId = found.assetId; }
    await update(id, next => { next.kept = { ...(next.kept || {}), [item.key]: assetId }; }); forgetAssets?.(); return { assetId }; }
  // A character's own things, kept from a canvas: the pictures of a place (kept in the library, then named on the character
  // with what is true there), or the voice they speak with. A place of the same name is replaced: chosen again, not added.
  const voiceRoot = join(directory, 'voices');
  async function ownVoice(characterId) { if (!ID.test(characterId || '')) return null;
    for (const kind of ['wav', 'mp3', 'flac', 'ogg']) { const path = join(voiceRoot, `${characterId}.${kind}`), info = await stat(path).catch(() => null); if (info?.isFile()) return { path, kind, stamp: Math.round(info.mtimeMs) }; }
    return null; }
  // A character's angle set (see director-canvas-angles.mjs): made from the finished videos of them turning their head, kept
  // with the canvases beside their own voice — the best frame for every fifteen degrees each way, and the videos themselves.
  const angleRoot = join(directory, 'angles'), angleFolder = characterId => join(angleRoot, characterId);
  // A character's angle set: every angle in it is used.
  async function anglesOf(characterId) { return anglesAll(characterId); }
  async function anglesAll(characterId) { if (!ID.test(characterId || '')) return null; try { return JSON.parse(await readFile(join(angleFolder(characterId), 'set.json'), 'utf8')); } catch { return null; } }
  async function framesOf(board, item, fps = 10) {
    const folder = join(fileRoot, 'frames-' + randomUUID()); await mkdir(folder, { recursive: true });
    try { ffmpegPath ??= (await import('ffmpeg-static')).default; const input = join(folder, 'clip.mp4');
      await writeFile(input, item.assetId ? await readAsset(item.assetId) : await bytesOf(board, item));
      await runFfmpeg(ffmpegPath, ['-y', '-i', input, '-vf', `fps=${fps}`, '-q:v', '2', join(folder, 'f%04d.jpg')]);
      const names = (await readdir(folder)).filter(name => /^f\d{4}\.jpg$/.test(name)).sort();
      return Promise.all(names.map(async (name, index) => ({ at: Math.round(index / fps * 100) / 100, bytes: await readFile(join(folder, name)) }))); }
    finally { await rm(folder, { recursive: true, force: true }).catch(() => {}); } }
  // What the last look at the eyes came to (shown with the angle set, so a look that did not happen is seen).
  let eyeCheck = null;
  async function shutEyes(pictures) { if (typeof ai?.think !== 'function' || !pictures.length) { eyeCheck = { at: stamp(), error: 'No AI to look at the eyes.' }; return []; }
    // One picture of all of them, numbered (the AI takes six pictures at most): six to a row, each 256 wide.
    try { const sharp = (await import('sharp')).default, side = 256, tall = 384, across = Math.min(6, pictures.length), rows = Math.ceil(pictures.length / across);
      const tiles = await Promise.all(pictures.map(async (bytes, index) => ({ input: await sharp(bytes).resize({ width: side, height: tall, fit: 'cover', position: 'top' }).composite([{ input: Buffer.from(`<svg width="${side}" height="44"><rect width="54" height="44" fill="black" opacity="0.7"/><text x="10" y="32" font-size="30" font-family="sans-serif" fill="yellow">${index + 1}</text></svg>`), top: 0, left: 0 }]).jpeg({ quality: 85 }).toBuffer(), left: (index % across) * side, top: Math.floor(index / across) * tall })));
      const sheet = await sharp({ create: { width: across * side, height: rows * tall, channels: 3, background: '#111111' } }).composite(tiles).jpeg({ quality: 85 }).toBuffer(), small = pictures;
      const text = await ai.think({ provider: 'claude', model: '', reasoning: 'low', prompt: `The picture shows ${pictures.length} pictures of one person's face side by side, each numbered in its top-left corner (1 to ${pictures.length}, left to right, then the next row). For each, are BOTH eyes clearly open? A face whose eyes are closed, half closed or caught mid-blink is "shut". Reply with ONE JSON object and nothing else: {"shut": [the numbers of the shut faces]} (an empty list when every face has open eyes).`,
        attachments: [{ id: 'faces', kind: 'image', mime: 'image/jpeg', name: 'faces.jpg', size: sheet.length, bytes: sheet, sha256: createHash('sha256').update(sheet).digest('hex') }] });
      const found = JSON.parse(String(text || '').match(/\{[\s\S]*\}/)?.[0] || '{}'), shut = (Array.isArray(found.shut) ? found.shut : []).map(Number).filter(number => Number.isInteger(number) && number >= 1 && number <= small.length).map(number => number - 1);
      eyeCheck = { at: stamp(), looked: small.length, shut: shut.map(at => at + 1), said: words(String(text || ''), 300) }; return shut; }
    catch (error) { eyeCheck = { at: stamp(), error: words(error?.message || 'The eyes could not be looked at.', 300) }; return []; } }
  async function makeAngles(id, body) { const board = owned(id), characterId = String(body?.characterId || '');
    if (!ID.test(characterId)) throw fail(400, 'Choose the character.'); if (typeof faceScoreImages !== 'function') throw fail(503, 'Face comparison is not available.');
    const cards = (Array.isArray(body?.nodeIds) ? body.nodeIds : []).slice(0, 4).map(key => board.nodes.find(row => row.id === key));
    if (!cards.length || cards.some(node => node?.kind !== 'video' || board.results?.[node.id]?.status !== 'done')) throw fail(400, 'Choose the finished videos of the character turning their head.');
    const frames = [], bytes = new Map(), clips = [];
    for (const [index, node] of cards.entries()) { const item = canvasMedia(board, node); clips.push(item.assetId ? await readAsset(item.assetId) : await bytesOf(board, item));
      for (const shot of await framesOf(board, item)) { const key = `v${index}f${frames.length}`; bytes.set(key, shot.bytes); frames.push({ id: key, from: node.id, at: shot.at }); } }
    for (let at = 0; at < frames.length; at += 8) { const part = frames.slice(at, at + 8), scored = await faceScoreImages(characterId, part.map(row => ({ id: row.id, buffer: bytes.get(row.id) })));
      for (const row of scored?.items || []) { const frame = frames.find(item => item.id === row.id); if (frame) Object.assign(frame, { status: row.status, score: row.score, turn: row.turn, ...(Number.isFinite(row.eyes) ? { eyes: row.eyes } : {}) }); } }
    let picked = pickAngles(frames); eyeCheck = null;
    // Told not to blink, the person still blinks: the AI that is signed in looks at the chosen frames (it tells a closed eye
    // far better than any measure of the picture), and a frame with shut eyes gives its angle to the next best (twice at most).
    // A blink lasts a few frames: the frames just around a shut one (within 0.4 s of it in the same video) go with it.
    for (let round = 0; round < 4 && picked.length; round += 1) { const shut = await shutEyes(picked.map(row => bytes.get(row.id))); if (!shut.length) break;
      for (const at of shut) { const frame = frames.find(row => row.id === picked[at]?.id); if (!frame) continue; for (const row of frames) if (row.from === frame.from && Math.abs(row.at - frame.at) <= 0.4) row.status = 'eyes-shut'; }
      picked = pickAngles(frames); }
    if (picked.length < 3) throw fail(409, 'Too few angles of this face could be read from these videos. Make them again, turning the head further.');
    const folder = angleFolder(characterId); await rm(folder, { recursive: true, force: true }); await mkdir(folder, { recursive: true });
    const name = target => target === 0 ? 'front' : `${target < 0 ? 'left' : 'right'}-${Math.abs(target)}`, pictures = [], videos = [];
    // (Each chosen frame is kept twice as large: an upscale model keeps the face and gains detail; a frame it cannot make larger stays as cut.)
    for (const row of picked) { const file = `${name(row.target)}.jpg`; await writeFile(join(folder, file), await largerFrame(id, bytes.get(row.id), AbortSignal.timeout(5 * 60000)).catch(() => null) || bytes.get(row.id)); pictures.push({ file, target: row.target, yaw: row.yaw, turn: row.turn, score: row.score, from: row.from, at: row.at, ...(row.near ? { near: true } : {}) }); }
    for (const [index, clip] of clips.entries()) { const file = `turn-${index + 1}.mp4`; await writeFile(join(folder, file), clip); videos.push({ file, from: cards[index].id }); }
    const set = { characterId, madeAt: stamp(), boardId: id, frames: frames.length, pictures, videos, ...(eyeCheck ? { eyes: eyeCheck } : {}) }; await writeFile(join(folder, 'set.json'), JSON.stringify(set, null, 1)); return set; }
  // Making a character's angle set from the Character composer: their front picture on a canvas of its own ("Angles · name"),
  // a video of them turning their head toward each side of the picture, and — when both are made — the angle set read from
  // them. Asked again it makes both anew, or only one side ("sides": ["left"]) and keeps the other side's video.
  const angleJobs = new Map();
  const angleJobView = (characterId, job) => job ? { characterId, status: job.status, boardId: job.boardId, sides: job.sides, startedAt: job.startedAt, ...(job.error ? { error: job.error } : {}), ...(job.made ? { made: job.made } : {}), ...(job.short?.length ? { short: job.short } : {}), ...(job.redo ? { redo: job.redo } : {}) } : { characterId, status: 'idle' };
  async function startAngles(characterId, body) {
    if (!ID.test(characterId)) throw fail(400, 'Choose the character.');
    const now = angleJobs.get(characterId); if (['making', 'reading'].includes(now?.status)) return angleJobView(characterId, now);
    const assetId = String(body?.assetId || ''), environmentId = String(body?.environmentId || ''), name = words(String(body?.name || ''), 60).trim() || 'Character';
    if (!ID.test(assetId)) throw fail(400, 'Choose their front picture.'); if (!ID.test(environmentId)) throw fail(400, 'Choose where the videos are made.');
    let sides = (Array.isArray(body?.sides) && body.sides.length ? body.sides : ['left', 'right']).filter(side => ['left', 'right'].includes(side)); if (!sides.length) throw fail(400, 'Say which side.');
    const title = `${/[\uac00-\ud7a3]/.test(String(body?.language || '')) || body?.language === 'ko' ? '각도 세트' : 'Angles'} · ${name}`;
    let board = [...boards.values()].find(row => row.name === title && row.environmentId === environmentId); if (!board) board = owned((await create({ name: title, environmentId })).id);
    // The side not made again keeps the video it was read from before (when that video is on this canvas; else both are made).
    const set = await anglesOf(characterId), standingNodes = owned(board.id).nodes, kept = sides.length === 2 ? [] : (set?.videos || []).filter(row => set.boardId === board.id && standingNodes.find(node => node.id === row.from)?.title?.split(' · ').pop() === (sides[0] === 'left' ? 'right' : 'left')).map(row => row.from);
    if (sides.length < 2 && !kept.length) sides = ['left', 'right'];
    // Their front picture stands on that canvas once; each new pair of videos is wired from it.
    const standing = owned(board.id).nodes.find(node => node.kind === 'image' && node.assetId === assetId), from = standing ? standing.id : 'front';
    const ops = [...(standing ? [] : [{ op: 'add', kind: 'image', ref: 'front', title: `${name} · front`, assetId, ratio: '2:3' }]), ...sides.flatMap(side => [{ op: 'add', kind: 'video', ref: side, title: `${name} · ${side}`, prompt: turnWords(side), seconds: 6, ratio: '2:3', mute: true }, { op: 'wire', from, to: side }])];
    const done = await apply(board.id, { ops }); const nodeIds = sides.map(side => done.refs[side]);
    for (const nodeId of nodeIds) await run(board.id, { nodeId });
    const job = { status: 'making', boardId: board.id, sides, nodeIds: [...nodeIds, ...kept], startedAt: stamp() }; angleJobs.set(characterId, job);
    void (async () => { try {
        for (;;) { await delay(4000); if (closed) return; const next = boards.get(job.boardId); if (!next) throw fail(404, 'The canvas of the angle videos is gone.');
          const states = job.nodeIds.map(key => next.results?.[key]?.status); const failed = job.nodeIds.find(key => next.results?.[key]?.status === 'failed');
          if (failed) throw fail(409, next.results[failed].error || 'A head-turn video could not be made.'); if (states.every(state => state === 'done')) break; }
        // A side whose head did not turn far enough for every angle is made again (twice at most); the other side is kept.
        for (let again = 0; ; again += 1) { job.status = 'reading'; const made = await makeAngles(job.boardId, { characterId, nodeIds: job.nodeIds }); job.made = made.pictures.length;
          const short = missingSides(made.pictures); if (!short.length || again >= 2) { job.short = short; break; }
          job.status = 'making'; job.sides = short; job.redo = (job.redo || 0) + 1; const board = owned(job.boardId), front = board.nodes.find(node => node.kind === 'image' && node.assetId === assetId)?.id;
          const redo = await apply(job.boardId, { ops: short.flatMap(side => [{ op: 'add', kind: 'video', ref: side, title: `${name} · ${side}`, prompt: turnWords(side, true), seconds: 7, ratio: '2:3', mute: true }, ...(front ? [{ op: 'wire', from: front, to: side }] : [])]) });
          const fresh = short.map(side => redo.refs[side]), sideOf = key => owned(job.boardId).nodes.find(node => node.id === key)?.title?.split(' · ').pop();
          const before = job.nodeIds; job.nodeIds = [...job.nodeIds.filter(key => !short.includes(sideOf(key))), ...fresh]; for (const nodeId of fresh) await run(job.boardId, { nodeId });
          // A video made again that the engine fails is asked for once more; failing again, the set as it is stays.
          let retried = false, lost = false;
          for (;;) { await delay(4000); if (closed) return; const next = boards.get(job.boardId); const failed = fresh.find(key => next?.results?.[key]?.status === 'failed');
            if (failed && !retried) { retried = true; await run(job.boardId, { nodeId: failed, again: true }); continue; } if (failed) { lost = true; break; } if (fresh.every(key => next?.results?.[key]?.status === 'done')) break; }
          if (lost) { job.nodeIds = before; job.short = short; break; } }
        job.status = 'done';
        // The set is kept with the character (its pictures in its own folder), so the canvas it was made on goes to the trash: it
        // was only where the videos were made. (Its videos stay out of the library while it is there; one side made again later
        // makes both again on a new canvas.) A set that failed leaves its canvas, to be looked at.
        await remove(job.boardId).catch(() => {}); }
      catch (error) { job.status = 'failed'; job.error = words(error?.message || 'The angle set could not be made.', 300); } })();
    return angleJobView(characterId, job); }
  // (Every picture made on the side for a canvas is written on the canvas it was made for, like a card's takes: the library keeps
  // them out of its general list, and they are cleared with the canvas.)
  const madeOn = (boardId, promptId) => boardId && boards.has(boardId) && ID.test(promptId || '') ? update(boardId, next => { next.made = [...new Set([...(next.made || []), promptId])].slice(-20000); }).catch(() => {}) : null;
  // Library items made on the side, taken in by a canvas (the only canvas place work left: places are Set studio's, 2026-11-29).
  async function placeWork(body) { if (!plain(body)) throw fail(400, 'Say what to do.');
    // Library items made on the side before a canvas wrote such work down, taken in by a canvas so the library stops listing them.
    if (body.do === 'own') { const ids = [...new Set((Array.isArray(body.assetIds) ? body.assetIds : []).map(String).filter(value => ID.test(value)))].slice(0, 500), id = String(body.boardId || '');
      if (!ids.length || !boards.has(id)) throw fail(400, 'Say which canvas takes which library items.');
      await update(id, next => { next.madeAssets = [...new Set([...(next.madeAssets || []), ...ids])].slice(-20000); }); forgetAssets?.(); return { owned: ids.length }; }
    throw fail(400, 'Say own.'); }
  async function own(id, body) { const board = owned(id), characterId = String(body?.characterId || '');
    if (typeof characterAssets !== 'function') throw fail(503, 'Characters cannot be changed from the canvas here.');
    if (!ID.test(characterId)) throw fail(400, 'Choose the character.');
    const change = {};
    if (body?.voiceId !== undefined) { if (!/^[a-z0-9][a-z0-9-]{0,79}$/.test(String(body.voiceId))) throw fail(400, 'Choose a recorded voice.'); change.voiceId = String(body.voiceId); }
    // Their own voice: a few seconds of them speaking, from a sound card (an added file or a made line) — kept with the canvases,
    // and from then on the voice every video of theirs speaks with.
    // From a video card as well: a short video of them saying a line, made by the video model in its own voice (how Leo's voice was
    // found — three such videos, one picked by ear); its sound is taken out and kept.
    if (body?.voice !== undefined) { const node = board.nodes.find(row => row.id === body.voice?.nodeId), item = node && (node.kind === 'audio' && node.mode !== 'music' || node.kind === 'video' && node.mode !== 'join') ? canvasMedia(board, node) : null;
      if (!item) throw fail(400, 'Choose a sound or video card that holds the voice.');
      let bytes = item.assetId ? await readAsset(item.assetId) : await bytesOf(board, item);
      if (node.kind === 'video' && Buffer.isBuffer(bytes)) { const folder = join(fileRoot, 'voice-' + randomUUID()); await mkdir(folder, { recursive: true });
        try { ffmpegPath ??= (await import('ffmpeg-static')).default; await writeFile(join(folder, 'clip.mp4'), bytes);
          await runFfmpeg(ffmpegPath, ['-y', '-i', join(folder, 'clip.mp4'), '-vn', '-ac', '1', '-ar', '24000', '-c:a', 'pcm_s16le', join(folder, 'voice.wav')]); bytes = await readFile(join(folder, 'voice.wav')); }
        catch { throw fail(409, 'This video has no sound to keep as a voice.'); } finally { await rm(folder, { recursive: true, force: true }).catch(() => {}); } } if (!Buffer.isBuffer(bytes) || bytes.length < 1000 || bytes.length > 16 * 1024 ** 2) throw fail(400, 'The voice sample cannot be used.');
      await mkdir(voiceRoot, { recursive: true }); for (const kind of Object.keys(AUDIO_MIME)) await rm(join(voiceRoot, `${characterId}.${kind}`), { force: true });
      await writeFile(join(voiceRoot, `${characterId}.${AUDIO_EXT(bytes)}`), bytes, { mode: 0o600 }); change.voice = { text: words(body.voice.text, 300).replace(/[\r\n]+/g, ' ').trim() }; }
    if (!Object.keys(change).length) throw fail(400, 'Say what to keep: a voice.');
    return { character: await characterAssets(characterId, change) }; }
  // Tidying up: the earlier takes still standing on the canvas and the takes it tried and passed over go to the Recycle Bin, and
  // their cards come off the canvas. Asked once it only counts; it does it when told so. What is kept, standing on a card, or used
  // anywhere else in the app is left alone.
  async function clear(id, body) { const board = owned(id), standing = new Set(), earlier = [], held = new Set(Object.values(board.kept || {}));
    // (Other canvases count too: what stands on any of them, is kept by any of them, or is used on any of them as a library item.)
    for (const other of boards.values()) { for (const assetId of Object.values(other.kept || {})) held.add(assetId);
      for (const node of other.nodes) { const result = other.results[node.id]; if (node.assetId) held.add(node.assetId); for (const picture of node.pictures || []) if (picture?.assetId) held.add(picture.assetId);
        if (!result?.promptId) continue; if (other.id === board.id && result.earlier && result.status === 'done') earlier.push({ nodeId: node.id, promptId: result.promptId }); else standing.add(result.promptId); } }
    const prompts = [...new Set([...earlier.map(row => row.promptId), ...(board.made || [])])].filter(promptId => !standing.has(promptId));
    const lists = prompts.length && typeof assetsOf === 'function' ? await assetsOf(board.environmentId, prompts) : prompts.map(() => []);
    for (const assetId of typeof usedAssets === 'function' ? await usedAssets() : []) held.add(assetId);
    // (The library items it took in as its own go the same way, one by one: those used anywhere stay, out of the library.)
    const taken = (board.madeAssets || []).filter(assetId => typeof assetId === 'string' && ID.test(assetId)).map(assetId => ({ promptId: '', taken: assetId, assets: [assetId] }));
    const rows = [...prompts.map((promptId, at) => ({ promptId, assets: (lists[at] || []).map(item => item.assetId) })), ...taken], free = rows.filter(row => !row.assets.some(assetId => held.has(assetId)));
    const freed = new Set(free.filter(row => !row.taken).map(row => row.promptId)), files = [...new Set(free.flatMap(row => row.assets))], found = { cards: earlier.filter(row => freed.has(row.promptId)).length, files: files.length, left: rows.length - free.length };
    if (body?.confirm !== true) return { found };
    if (typeof recycleAssets !== 'function') throw fail(503, 'Files cannot be sent to the Recycle Bin from the canvas here.');
    const gone = new Set(files.length ? await recycleAssets(files) : []), cleared = new Set(free.filter(row => !row.taken && row.assets.every(assetId => gone.has(assetId))).map(row => row.promptId)); let cards = 0;
    await update(id, next => { const drop = new Set(next.nodes.filter(node => { const result = next.results[node.id]; return result?.earlier && result.status === 'done' && cleared.has(result.promptId); }).map(node => node.id)); cards = drop.size;
      next.nodes = next.nodes.filter(node => !drop.has(node.id)); next.wires = next.wires.filter(wire => !drop.has(wire.from) && !drop.has(wire.to));
      next.groups = next.groups.map(group => ({ ...group, nodeIds: group.nodeIds.filter(key => !drop.has(key)) })).filter(group => group.nodeIds.length);
      for (const key of drop) delete next.results[key]; if (next.made) next.made = next.made.filter(promptId => !cleared.has(promptId)); if (next.madeAssets) next.madeAssets = next.madeAssets.filter(assetId => !gone.has(assetId)); if (drop.size) next.layoutRevision += 1; });
    forgetAssets?.(); return { found, cleared: { cards, files: gone.size } }; }
  // A line of a song is put where it is sung — by hand (dragged along the song) or by an AI: the same step either way.
  // The lines beside it give way: none begins before the one before it, and none runs into the next.
  function placeLine(next, nodeId, index, from, to, wrong = message => fail(400, message)) { const problem = canvasPlaceLine(next.songs?.[nodeId], index, from, to); if (problem) throw wrong(problem); }
  async function line(id, body) { const board = owned(id); if (!plain(body) || !board.songs?.[body.nodeId]) throw fail(400, 'Choose a line of a song on this canvas.');
    await update(id, next => { placeLine(next, body.nodeId, body.index, Number(body.from), Number(body.to)); }); return { song: owned(id).songs[body.nodeId] }; }
  // The library item a card stands for, so everything the library can do with it is one step away from the card.
  // What the library shows of the canvases (its Canvas space). A card's kind is told by the card: a joining card is the film, a
  // video a cut, a picture marked as a thing or standing with the props a prop, one standing with the places a place.
  const LIBRARY_PLACES = /^(?:장소|Places|기본 장소|Saved places|생성된 장소|Made here)$/, LIBRARY_PROPS = /^(?:소품|Props)$/;
  // A joining card is the finished video only when it is the last join: one that feeds another joining card, or stands in a
  // cut's group (C4b, C6…), joins the shots of one cut and is that cut. (Every join was called a finished video, so a canvas
  // with two cuts made of several shots showed three "finished videos" where only the whole join was one.)
  const libraryPart = (board, node) => (board.wires || []).some(wire => wire.from === node.id && board.nodes.some(other => other.id === wire.to && other.kind === 'video' && other.mode === 'join'))
    || (board.groups || []).some(group => /^C\d/i.test(String(group.name || '').trim()) && group.nodeIds?.includes(node.id));
  const libraryKind = (board, node) => { const within = test => (board.groups || []).some(group => test.test(group.name || '') && group.nodeIds?.includes(node.id));
    return node.kind === 'video' ? (node.mode === 'join' && !libraryPart(board, node) ? 'film' : 'cut') : node.kind === 'audio' ? 'sound' : node.prop === true || within(LIBRARY_PROPS) ? 'prop' : within(LIBRARY_PLACES) ? 'place' : 'picture'; };
  const libraryCards = (board, state) => board.nodes.filter(node => ['image', 'video', 'audio'].includes(node.kind)).flatMap(node => { const result = board.results?.[node.id], item = canvasMedia(board, node); if (!item) return [];
    return (result?.earlier === true) === (state === 'discarded') ? [{ node, item, result }] : []; });
  const libraryPassed = board => { const standing = new Set(Object.values(board.results || {}).map(result => result?.promptId).filter(Boolean)); return (Array.isArray(board.made) ? board.made : []).filter(promptId => typeof promptId === 'string' && !standing.has(promptId)); };
  // The library's canvas list shows each canvas by a picture of what it made (its finished video first, then a cut, a place, a
  // picture or a prop) and how many of each kind it uses: read from the board itself, so the list needs no request per canvas.
  const libraryCover = (board, cards) => { const kinds = {}, firsts = {}; for (const card of cards) { const kind = libraryKind(board, card.node); kinds[kind] = (kinds[kind] || 0) + 1; if (!firsts[kind] && (card.item.assetId || card.item.fileId) && card.item.kind !== 'audio') firsts[kind] = card.item; }
    const item = ['film', 'cut', 'place', 'picture', 'prop'].map(kind => firsts[kind]).find(Boolean); return { kinds, cover: item ? { media: item.kind, ...(item.assetId ? { assetId: item.assetId } : { fileId: item.fileId }) } : null }; };
  function libraryList() { return { canvases: [...boards.values()].map(board => { const cards = libraryCards(board, 'used'); return { id: board.id, name: board.name || '', createdAt: board.createdAt || '', updatedAt: board.updatedAt || board.createdAt || '', ...libraryCover(board, cards), used: cards.length, discarded: libraryCards(board, 'discarded').length + libraryPassed(board).length }; })
    .filter(row => row.used + row.discarded > 0).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))) }; }
  async function libraryOf(id, state = 'used') { if (!['used', 'discarded'].includes(state)) throw fail(400, 'Choose used or discarded.'); const board = owned(id), items = [];
    for (const { node, item, result } of libraryCards(board, state)) { const base = { nodeId: node.id, title: (node.title || '').slice(0, 200), kind: libraryKind(board, node), media: item.kind, ...(Number(result?.seconds) > 0 ? { seconds: Number(result.seconds) } : {}) };
      if (item.assetId) items.push({ ...base, assetId: item.assetId });
      else if (item.fileId) items.push({ ...base, fileId: item.fileId });
      else if (item.promptId) items.push({ ...base, promptId: item.promptId, index: item.index }); }
    // What stands only as a job's output is matched to its library item in one lookup (one by one took two seconds on a big canvas).
    const asked = items.filter(row => row.promptId && !row.assetId);
    if (asked.length) { const found = typeof assetsAt === 'function' ? await assetsAt(board.environmentId, asked.map(row => ({ promptId: row.promptId, index: row.index }))).catch(() => [])
        : typeof assetOf === 'function' ? await Promise.all(asked.map(row => assetOf(board.environmentId, row.promptId, row.index).catch(() => null))) : [];
      asked.forEach((row, at) => { if (ID.test(found?.[at]?.assetId || '')) row.assetId = found[at].assetId; }); }
    // (What it tried and passed over has no card: shown as it is in the library, without a name.)
    if (state === 'discarded' && typeof assetsOf === 'function') { const lists = await assetsOf(board.environmentId, libraryPassed(board)).catch(() => []);
      for (const list of lists) for (const asset of list || []) if (ID.test(asset?.assetId || '')) items.push({ title: '', kind: 'take', media: '', assetId: asset.assetId }); }
    return { id: board.id, name: board.name || '', environmentId: board.environmentId, state, items, ...(state === 'used' ? { screening: libraryScreening(board) } : {}) }; }
  // How a canvas's film came to be, read from its wires: the cuts the last join takes, in the order it joins them, and for every
  // cut what is wired into it (its place, its people, its props). The library plays the film and shows, cut by cut, what made it.
  // A joined cut (C4b, C6…) is made from what its own shots were made from.
  function libraryScreening(board) { const nodes = new Map(board.nodes.map(node => [node.id, node])), live = node => node && board.results?.[node.id]?.earlier !== true;
    const into = id => [...new Set((board.wires || []).filter(wire => wire.to === id).map(wire => wire.from))].map(key => nodes.get(key)).filter(live);
    const from = (node, seen = new Set()) => { const found = [];
      for (const one of into(node.id)) { if (seen.has(one.id)) continue; seen.add(one.id);
        if (one.kind === 'video') { if (node.mode === 'join') found.push(...from(one, seen)); continue; }
        if (one.kind === 'character') { const picture = (one.pictures || []).find(row => row?.view === 'portrait' && ID.test(row.assetId || '')) || (one.pictures || []).find(row => ID.test(row?.assetId || ''));
          found.push({ role: 'person', title: (one.title || '').slice(0, 200), ...(picture ? { assetId: picture.assetId } : {}) }); continue; }
        if (one.kind === 'image' && canvasMedia(board, one)) { const kind = libraryKind(board, one); found.push({ nodeId: one.id, role: kind === 'place' || kind === 'prop' ? kind : 'picture', title: (one.title || '').slice(0, 200) }); } }
      return found; };
    const videos = board.nodes.filter(node => node.kind === 'video' && live(node) && canvasMedia(board, node)), film = videos.find(node => libraryKind(board, node) === 'film');
    const parts = film ? into(film.id).filter(node => node.kind === 'video' && canvasMedia(board, node)).map(node => node.id) : [];
    const made = {}; for (const node of videos) { if (node === film) continue; const list = from(node).slice(0, 8); if (list.length) made[node.id] = list; }
    const first = (parts.length ? nodes.get(parts[0]) : null) || film || videos[0];
    return { film: film ? { nodeId: film.id, parts } : null, made, ratio: /^\d{1,2}:\d{1,2}$/.test(first?.ratio || '') ? first.ratio : '' }; }
  // What the other canvases made, found for the canvas AI by a word in a card's name, in the words it was made from or in its canvas's
  // name (an empty word lists the newest). Only things that are library items: those can be put on another canvas as they are.
  async function libraryFind({ q = '', kind = 'image', except = '' } = {}) { const needle = String(q || '').trim().toLowerCase(), rows = [];
    const order = [...boards.values()].filter(board => board.id !== except).sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
    for (const board of order) { for (const { node, item } of libraryCards(board, 'used')) { if (item.kind !== kind || item.fileId) continue;
        if (needle && ![node.title, node.prompt, board.name].some(words => String(words || '').toLowerCase().includes(needle))) continue; rows.push({ board, node, item }); } if (rows.length >= 60) break; }
    const found = []; for (const { board, node, item } of rows) { if (found.length >= 8) break;
      const assetId = item.assetId || board.kept?.[item.key] || (item.promptId && typeof assetOf === 'function' ? (await assetOf(board.environmentId, item.promptId, item.index).catch(() => null))?.assetId : null);
      if (ID.test(assetId || '') && !found.some(row => row.assetId === assetId)) found.push({ assetId, name: (node.title || '').slice(0, 120), kind: item.kind, what: libraryKind(board, node), canvas: (board.name || '').slice(0, 120) }); }
    return found; }
  async function assetFor(id, body) { const board = owned(id), node = board.nodes.find(row => row.id === body?.nodeId), item = node && canvasMedia(board, node); if (!item) throw fail(409, 'This card holds nothing yet.');
    if (item.assetId) return { assetId: item.assetId, kind: item.kind, kept: true };
    const known = board.kept?.[item.key]; if (known) return { assetId: known, kind: item.kind, kept: true };
    const found = item.promptId && typeof assetOf === 'function' ? await assetOf(board.environmentId, item.promptId, item.index) : null;
    return { assetId: ID.test(found?.assetId || '') ? found.assetId : null, kind: item.kind, kept: false }; }
  // A small picture of a file the canvas keeps, made once and kept beside it (a picture scaled down, a video's first moment):
  // the library's canvas page shows dozens at once, and reading the originals for them was 50 MB for one canvas.
  const thumbsMaking = new Map(); let thumbsRunning = 0; const thumbsWaiting = [];
  const thumbSlot = async work => { if (thumbsRunning >= 3) await new Promise(go => thumbsWaiting.push(go)); thumbsRunning += 1; try { return await work(); } finally { thumbsRunning -= 1; thumbsWaiting.shift()?.(); } };
  async function makeThumb(source, target, video) { await mkdir(dirname(target), { recursive: true }); ffmpegPath ??= (await import('ffmpeg-static')).default; const temp = target + '.' + randomUUID() + '.jpg';
    const run = seek => runFfmpeg(ffmpegPath, ['-y', ...(seek ? ['-ss', '0.5'] : []), '-i', source, '-frames:v', '1', '-vf', "scale='min(480,iw)':-2", '-q:v', '4', temp]);
    try { try { await run(video); } catch (error) { if (!video) throw error; await run(false); } await stat(temp); await rename(temp, target); } finally { await rm(temp, { force: true }).catch(() => {}); } }
  async function openThumb(id, fileId) { const board = owned(id), file = board.files?.[fileId]; if (!file) throw fail(404, 'This file was not found.'); if (!/^(?:image|video)\//.test(file.mime || '')) return openFile(id, fileId);
    const target = join(fileRoot, board.id, 'thumbs', fileId + '.jpg');
    if (!(await stat(target).catch(() => null))) { if (!thumbsMaking.has(target)) thumbsMaking.set(target, thumbSlot(() => makeThumb(filePath(board, fileId), target, /^video\//.test(file.mime))).finally(() => thumbsMaking.delete(target))); await thumbsMaking.get(target); }
    return { handle: await open(target, 'r'), mime: 'image/jpeg', cacheKey: fileId + ':thumb' }; }
  async function openFile(id, fileId) { const board = owned(id); return { handle: await open(filePath(board, fileId), 'r'), mime: board.files[fileId].mime, cacheKey: fileId }; }

  // --- making ---------------------------------------------------------------
  // Moments taken out of a video (its last frame, a strip of three) are kept for a while: the same one is asked for several times in a row.
  const frames = new Map(), kept = (key, make) => { if (!frames.has(key)) { frames.set(key, make().catch(error => { frames.delete(key); throw error; })); if (frames.size > 40) frames.delete(frames.keys().next().value); } return frames.get(key); };
  async function fromVideo(board, item, name, work) {
    const folder = join(fileRoot, 'frame-' + randomUUID()); await mkdir(folder, { recursive: true });
    try { ffmpegPath ??= (await import('ffmpeg-static')).default; const input = join(folder, 'clip.mp4'), output = join(folder, name);
      await writeFile(input, item.assetId ? await readAsset(item.assetId) : await bytesOf(board, item)); const more = await work(ffmpegPath, input, output); return { bytes: await readFile(output), ...(more || {}) }; }
    finally { await rm(folder, { recursive: true, force: true }).catch(() => {}); }
  }
  const lastOf = (board, item) => kept(`last:${board.environmentId}:${item.key}`, async () => (await fromVideo(board, item, 'last.png', (ffmpeg, input, output) => lastFrame(ffmpeg, input, output))).bytes);
  const stripOf = (board, item, span = [0, 1]) => kept(`strip:${board.environmentId}:${item.key}:${span.join('-')}`, async () => (await fromVideo(board, item, 'strip.jpg', (ffmpeg, input, output) => frameStrip(ffmpeg, input, output, { span }))).bytes);
  const bytesOf = (board, item) => item.frame ? lastOf(board, item.of) : item.fileId ? readFile(filePath(board, item.fileId)) : readOutput(board.environmentId, item.promptId, item.index);
  const mimeOf = (board, item) => item.frame ? 'image/png' : item.fileId ? (board.files[item.fileId] || owned(board.id).files[item.fileId])?.mime || 'image/png' : item.kind === 'audio' ? 'audio/flac' : item.kind === 'video' ? 'video/mp4' : 'image/png';
  const dataUrl = async (board, item) => `data:${mimeOf(board, item)};base64,${(await bytesOf(board, item)).toString('base64')}`;
  // A picture, video or sound is handed to an engine once per run of the app, then reused.
  const once = (key, make) => { if (!sources.has(key)) sources.set(key, make().catch(error => { sources.delete(key); throw error; })); return sources.get(key); };
  const sourceId = value => { const id = value?.source?.id || value?.id; if (!ID.test(id || '')) throw fail(502, 'A wired card could not be handed to the engine.'); return id; };
  // The video model stretches a start picture to the video's shape: a 2:3 portrait started a 3:4 video with the face a tenth
  // shorter and wider — another face. So a picture of another shape is first cut to the video's shape (keeping what draws the
  // eye, the face), never squeezed.
  const forVideoShaped = async (board, item, [width, height]) => { if (item.kind !== 'image') return forVideo(board, item);
    const size = item.size || await sizeOf(board, item).catch(() => null);
    if (Array.isArray(size) && Math.abs(size[0] / size[1] - width / height) <= 0.02 * (width / height)) return forVideo(board, item);
    const bytes = await (item.assetId ? readAsset(item.assetId) : bytesOf(board, item)).catch(() => null), shaped = Buffer.isBuffer(bytes) ? await fitShape(bytes, width, height).catch(() => null) : null;
    if (!shaped) return forVideo(board, item);
    return once(`video:${board.environmentId}:${item.key}:${width}x${height}`, async () => sourceId(await videoSource(board.environmentId, { dataUrl: 'data:image/png;base64,' + shaped.toString('base64'), mediaType: 'image', name: 'Canvas start picture.png' }))); };
  // A scene outfit's picture handed to a video as what someone wears. The picture is a whole standing figure; given whole to a near
  // cut it opens the frame down to the feet (2026-11-30: the frame follows what the pictures show), so by default only its upper
  // body goes in — the middle of its width, from the top down to about the hips. A card with a full-body view gets the whole of it.
  // (The part is a default from one scene's cuts, not a limit: a cut that must show more says so with its view.)
  // (Down to the hips cut the trousers out altogether — the hem of a hoodie sits at 0.52 of such a picture — and what a person wore
  // below the waist was then made up: dark trousers by luck, bare legs once a second photograph of the person in briefs went in,
  // trousers the colour of the hoodie once the words said "everything worn is from the clothes picture" (2026-12-04, C1/C2/C9). Down to
  // the upper thighs the trousers are in the picture with their colour and cloth, and the knees, ankles and feet still are not.)
  const OUTFIT_UPPER = { width: 0.7, height: 0.65 };
  const forOutfit = (board, item) => !item.upper ? forVideo(board, item) : once(`video:${board.environmentId}:${item.key || item.assetId}:upper65`, async () => {
    const sharp = (await import('sharp')).default, whole = item.assetId ? await readAsset(item.assetId) : await bytesOf(board, item), meta = await sharp(whole).metadata(), width = Math.max(16, Math.round(meta.width * OUTFIT_UPPER.width)), height = Math.max(16, Math.min(meta.height, Math.round(meta.height * OUTFIT_UPPER.height)));
    const part = await sharp(whole).extract({ left: Math.round((meta.width - width) / 2), top: 0, width, height }).png().toBuffer();
    return sourceId(await videoSource(board.environmentId, { dataUrl: 'data:image/png;base64,' + part.toString('base64'), mediaType: 'image', name: 'Scene outfit (upper body).png' })); });
  const forVideo = (board, item) => once(`video:${board.environmentId}:${item.key}`, async () => sourceId(await videoSource(board.environmentId, item.assetId ? { assetId: item.assetId, ...(item.kind === 'video' || item.kind === 'audio' ? { mediaType: item.kind } : {}) }
    : item.frame || item.fileId || item.kind === 'audio' ? { dataUrl: await dataUrl(board, item), mediaType: item.kind, name: item.fileId && board.files[item.fileId].name || 'Canvas ' + item.kind } : { promptId: item.promptId, fileIndex: item.index })));
  // A face turned toward someone is made right from, and held against, the person at that angle (their angle set): drawn
  // from the front picture it came out as another man, and against the front face a right face turned away scores low.
  // (Handing the front and both side views at once made it worse: 0.21 and 0.24 where one front picture had given 0.4.)
  // A face picture handed to the editor as the face to take is handed with its skin evened out — only the copy, never the
  // Character's own picture. The editor takes the skin from it as well as the face: Leo's portrait (and every angle view made
  // from it) shows red patches, open pores and a blotchy mouth, and so did every picture made from him, whatever the words said,
  // while the others, whose pictures are smooth, came out clean. The face is found; within it, away from the eyes, the brows and
  // the mouth, the fine speckle is softened and the blotches are evened; the copy is used only when it is no less like the person.
  const CLEAN_REFS = process.env.AWIW_CANVAS_CLEAN_REFS !== '0';
  const evenSkin = async (bytes, characterId) => { if (!CLEAN_REFS || typeof faceScoreImages !== 'function' || !Buffer.isBuffer(bytes)) return null; const sharp = (await import('sharp')).default;
    const base = await sharp(bytes).removeAlpha().png().toBuffer(), meta = await sharp(base).metadata(), W = meta.width, H = meta.height;
    const row = (await faceScoreImages(characterId, [{ id: 'ref', buffer: base }]))?.items?.[0], face = facesOf(row?.faces).sort((p, q) => q.w * q.h - p.w * p.h)[0]; if (!face || !Number.isFinite(row?.score) || face.w < 60) return null;
    const sx = Array.isArray(row.size) ? W / row.size[0] : 1, sy = Array.isArray(row.size) ? H / row.size[1] : 1, f = { x: face.x * sx, y: face.y * sy, w: face.w * sx, h: face.h * sy, eyes: face.eyes.map(([x, y]) => [x * sx, y * sy]), mouth: face.mouth.map(([x, y]) => [x * sx, y * sy]) };
    const O = await sharp(base).raw().toBuffer(), L1 = await sharp(base).blur(Math.max(1, f.w * 0.012)).raw().toBuffer(), L2 = await sharp(base).blur(Math.max(2, f.w * 0.045)).raw().toBuffer(), out = Buffer.from(O);
    const cx = f.x + f.w / 2, cy = f.y + f.h * 0.55, rx = f.w * 0.58, ry = f.h * 0.62, mx = (f.mouth[0][0] + f.mouth[1][0]) / 2, my = (f.mouth[0][1] + f.mouth[1][1]) / 2, mw = Math.abs(f.mouth[1][0] - f.mouth[0][0]) || f.w * 0.35;
    const away = (x, y) => { let w = 1; for (const [ex, ey] of f.eyes) { const d = Math.hypot((x - ex) / (f.w * 0.17), (y - ey) / (f.h * 0.11)); w = Math.min(w, Math.min(1, Math.max(0, (d - 1) / 0.5))); const b = Math.hypot((x - ex) / (f.w * 0.2), (y - (ey - f.h * 0.13)) / (f.h * 0.07)); w = Math.min(w, Math.min(1, Math.max(0, (b - 1) / 0.5))); }
      const m = Math.hypot((x - mx) / (mw * 0.7), (y - my) / (f.h * 0.1)); return Math.min(w, Math.min(1, Math.max(0, (m - 1) / 0.5))); };
    for (let y = Math.max(0, Math.floor(cy - ry)); y < Math.min(H, Math.ceil(cy + ry)); y += 1) for (let x = Math.max(0, Math.floor(cx - rx)); x < Math.min(W, Math.ceil(cx + rx)); x += 1) {
      const d = Math.hypot((x - cx) / rx, (y - cy) / ry); if (d >= 1) continue; const w = Math.min(1, (1 - d) / 0.25) * away(x, y); if (w <= 0) continue; const k = (y * W + x) * 3;
      for (let c = 0; c < 3; c += 1) { const evened = L1[k + c] * 0.5 + L2[k + c] * 0.5, detail = O[k + c] - L1[k + c]; out[k + c] = Math.max(0, Math.min(255, Math.round(O[k + c] * (1 - w) + (evened + detail * 0.35) * w))); } }
    const clean = await sharp(out, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer(), check = (await faceScoreImages(characterId, [{ id: 'clean', buffer: clean }]))?.items?.[0];
    return Number.isFinite(check?.score) && check.score >= row.score - 0.02 ? clean : null; };
  const cleanSource = (board, characterId, key, read, name) => once(`clean:${board.environmentId}:${key}`, async () => { const bytes = await read(); if (!Buffer.isBuffer(bytes)) throw fail(409, 'The face picture could not be read.'); const clean = await evenSkin(bytes, characterId).catch(() => null);
    return sourceId(await imageEdit.source(board.environmentId, { imageDataUrl: 'data:image/png;base64,' + (clean || await sharp_png(bytes)).toString('base64'), name })); });
  const sharp_png = async bytes => (await import('sharp')).default(bytes).png().toBuffer();
  const angleSource = (board, characterId, set, row) => cleanSource(board, characterId, `angle:${characterId}:${set.madeAt}:${row.file}`, () => readFile(join(angleFolder(characterId), row.file)), `Angle ${row.file}`);
  const faceSource = (board, person, picture = person.pictures[0]) => person.characterId && picture && CLEAN_REFS && typeof faceScoreImages === 'function' && (!picture.assetId || typeof readAsset === 'function') ? cleanSource(board, person.characterId, `face:${person.characterId}:${picture.key || picture.assetId}`, () => picture.assetId ? readAsset(picture.assetId) : bytesOf(board, picture), 'Face picture.png').catch(() => forEdit(board, picture)) : forEdit(board, picture);
  const ANGLE_FROM = 0.06; // a face turned less than about fifteen degrees is held against the front face
  const forEdit = (board, item) => once(`edit:${board.environmentId}:${item.key}`, async () => sourceId(await imageEdit.source(board.environmentId, item.assetId ? { assetId: item.assetId } : { imageDataUrl: await dataUrl(board, item), name: 'Canvas picture.png' })));
  const sizeOf = async (board, item) => item.size || (item.assetId ? null : canvasImageSize(await bytesOf(board, item)));
  const seed = () => Math.floor(random() * 2147483647);
  // Every job a card starts is written on its canvas — the takes it passes over too — so the library knows whose they are.
  const mark = (job, id) => { job.promptId = id; (job.made ||= []).push(id); };
  const noted = (next, job) => { if (job.made?.length) next.made = [...new Set([...(next.made || []), ...job.made])].slice(-20000); };
  const binding = board => board.executionBinding ? { executionBinding: board.executionBinding } : {};
  async function wait(read, job, signal, limitMs, stop) {
    const started = Date.now();
    // (A finished job lists its files a moment after it says it is complete: it is read again until they are there, for a short while.)
    // (A job the engine lost when it stopped — "interrupted" — is over too: waiting on it ran the card to its 45-minute limit.)
    for (let settled = 0; !['complete', 'failed', 'canceled', 'interrupted'].includes(job?.status) || job.status === 'complete' && job.outputsFinalized === false && settled++ < 30;) {
      if (Date.now() - started > limitMs) { await stop?.(); throw fail(504, 'This took too long and was stopped.'); }
      try { await delay(pollMs, undefined, { signal }); } catch (error) { await stop?.(); throw fail(499, 'Stopped.', 'canvas_stopped'); }
      job = await read();
    }
    const reason = typeof job.error === 'string' ? job.error : typeof job.error?.message === 'string' ? job.error.message : '';
    if (job.status !== 'complete') throw fail(409, reason || (job.status === 'canceled' ? 'Stopped.' : 'The engine could not make this.'), job.status === 'canceled' ? 'canvas_stopped' : undefined);
    return job;
  }
  // The saved output is what a card holds, not the preview written beside it while it was being made.
  const fileIndex = (job, pattern) => { const files = job.files || [], saved = files.findIndex(file => file.type === 'output' && pattern.test(file.filename || '')); return saved >= 0 ? saved : files.findIndex(file => pattern.test(file.filename || '')); };
  async function makePicture(board, request, job) {
    // Quick takes (several made in a row to choose from): drawn once, at full size, with no face passes after — a person
    // looks and chooses, and only the chosen one is put right.
    const quick = job?.quick === true;
    const env = board.environmentId, { node, people } = request, prompt = calmSkin(request.prompt), faces = people.flatMap(person => person.pictures.slice(0, 1));
    // FLUX.3 by default (the most real skin and the people most like themselves); Qwen 2.1 when the card asks for it (younger,
    // smoother, brighter faces, but it looked at the camera and put on the T-shirt from the armrest against the words).
    const editEngine = CANVAS_EDIT_ENGINES.includes(node.editEngine) ? node.editEngine : canvasAutoEngine(request.words || request.prompt, (request.people || []).map(person => person.name).filter(Boolean));
    // A thing wired in beside the place (an umbrella drawn once, to be the same in every cut) does not take the place of a face: the
    // editor takes ONE picture to take from, and an umbrella there left the people drawn from words alone (faces 0.16 and 0.32).
    // So the people are put in first, each from their face, and the thing is put right after, in a pass of its own (below).
    const things = faces.length && request.pictures.length > 1 ? request.pictures.slice(1) : [], pictures = things.length ? request.pictures.slice(0, 1) : request.pictures; let shown = [...pictures, ...faces], words = prompt, promptId, read, current = null;
    // Whose head the words turn, and how far: their face is taken from them at that angle (their angle set), not from the
    // front picture — drawn from the front picture, a face turned to someone came out as another man.
    const sets = await Promise.all(people.map(person => person.characterId ? anglesOf(person.characterId) : null)), placed = people.length === 2 ? sidesTold(prompt, people.map(person => person.name)) : null;
    const turnedOf = (person, turn = null) => { const at = people.indexOf(person), set = sets[at]; if (!set?.pictures?.length || person.back) return null;
      const want = Number.isFinite(turn) ? turn : expectedTurn(prompt, person.name, placed?.[at] || null, people.length > 1, people.map(row => row.name)); return Math.abs(want) >= ANGLE_FROM ? nearestAngle(set.pictures, want) : null; };
    // Which picture each face was taken from is kept on the result and shown on the card: a face that does not look like
    // the picture it was taken from is seen for what it is.
    // How the picture was made, step by step, kept on the result and shown on the card: the place it began from, each person put
    // in, each face put right, a thing put in. (Only the last picture was kept: what the editor did on the way could not be seen,
    // while a step made as a card of its own could — and the person could not tell why one picture had its steps and another not.)
    const steps = [], step = (label, ref) => { if (!ref || !(ref.fileId || ref.promptId || ref.assetId)) return; const last = steps.at(-1), key = ref.fileId || ref.assetId || `${ref.promptId}:${ref.index}`; if (last?.key === key) { last.label = label; return; }
      steps.push({ label, key, ...(ref.fileId ? { fileId: ref.fileId } : ref.assetId ? { assetId: ref.assetId } : { promptId: ref.promptId, index: ref.index }) }); };
    const drawn = [], tookFace = (person, row) => { if (drawn.some(item => item.name === person.name && item.angle === (row ? row.target : null))) return; const set = row ? sets[people.indexOf(person)] : null;
      drawn.push({ name: person.name, angle: row ? row.target : null, ...(person.characterId ? { characterId: person.characterId } : {}), ...(row ? { file: row.file, madeAt: set?.madeAt || '' } : person.pictures[0]?.assetId ? { assetId: person.pictures[0].assetId } : {}) }); };
    // A face is drawn ONCE. The picture editor gives back the whole picture drawn again even when it is asked to change one part,
    // and a face drawn again over and over goes blotchy and smeared (Leo, drawn into the street and then drawn again when Minjun
    // was put in and again when Minjun's face was put right: mottled cheeks, smeared skin around the mouth). So after each pass
    // only its own part is taken from what it gave back; everything else is the picture before it, pixel for pixel.
    // "keep": the boxes are kept from before (the heads already there); "change": only the boxes are taken from after.
    const live = () => owned(board.id), item = at => ({ kind: 'image', ...(at.fileId ? { fileId: at.fileId, key: at.fileId } : { promptId: at.promptId, index: at.index, key: `${at.promptId}:${at.index}` }) });
    // Each pass of the editor also shifts the colours of the whole picture a little (warmer, lighter): a part pasted back as it
    // was stood out with a straight edge across both chests. So the part taken is (1) only the head — the face found in it, with
    // its hair and neck — (2) brought to the colours around it first, from a ring just outside it in both pictures, and (3) blended
    // in over a soft edge; (4) where the edge still shows (the colour just inside and just outside it differ), nothing is pasted.
    const joins = [], settle = async (before, after, boxes, mode) => { const sharp = (await import('sharp')).default, a = before.buffer || await bytesOf(live(), item(before)), b = after.buffer || await bytesOf(live(), item(after)), meta = await sharp(a).metadata(), W = meta.width, H = meta.height;
      const A = await sharp(a).removeAlpha().raw().toBuffer(), B = await sharp(b).resize(W, H, { fit: 'fill' }).removeAlpha().raw().toBuffer();
      const keep = mode === 'keep', base = keep ? B : A, from = keep ? A : B, out = Buffer.from(base);
      // In "change" the square the face was put right in is narrowed to the head found in it (the square spans half the picture).
      let heads = boxes; if (!keep) { const found = await headsIn(after) || []; heads = boxes.map(box => found.filter(head => { const cx = head.x + head.w / 2, cy = head.y + head.h * 0.45; return cx >= box.x && cx <= box.x + box.w && cy >= box.y && cy <= box.y + box.h; }).sort((p, q) => q.w * q.h - p.w * p.h)[0] || box); }
      const clip = box => { const x0 = Math.max(0, Math.round(box.x)), y0 = Math.max(0, Math.round(box.y)), x1 = Math.min(W, Math.round(box.x + box.w)), y1 = Math.min(H, Math.round(box.y + box.h)); return x1 - x0 > 8 && y1 - y0 > 8 ? { x0, y0, x1, y1 } : null; };
      const stats = (buf, inside, outside) => { const sum = [0, 0, 0], sq = [0, 0, 0]; let n = 0; for (let y = outside.y0; y < outside.y1; y += 1) for (let x = outside.x0; x < outside.x1; x += 1) { if (x >= inside.x0 && x < inside.x1 && y >= inside.y0 && y < inside.y1) continue; const k = (y * W + x) * 3; for (let c = 0; c < 3; c += 1) { sum[c] += buf[k + c]; sq[c] += buf[k + c] ** 2; } n += 1; }
        return n ? sum.map((value, c) => { const mean = value / n; return [mean, Math.sqrt(Math.max(1, sq[c] / n - mean * mean))]; }) : null; };
      let pasted = 0;
      for (const head of heads) { const box = clip(head); if (!box) continue; const bw = box.x1 - box.x0, bh = box.y1 - box.y0, pad = Math.round(Math.max(bw, bh) * 0.12), ring = clip({ x: box.x0 - pad, y: box.y0 - pad, w: bw + 2 * pad, h: bh + 2 * pad });
        const sb = stats(base, box, ring), sf = stats(from, box, ring); if (!sb || !sf) continue;
        const gain = sb.map((row, c) => Math.min(1.35, Math.max(0.75, row[1] / sf[c][1]))), shift = sb.map((row, c) => row[0] - gain[c] * sf[c][0]), feather = Math.max(6, Math.round(Math.min(bw, bh) * 0.18)), trial = Buffer.from(out);
        for (let y = box.y0; y < box.y1; y += 1) for (let x = box.x0; x < box.x1; x += 1) { const w = Math.min(1, Math.min(x - box.x0, box.x1 - 1 - x, y - box.y0, box.y1 - 1 - y) / feather); if (w <= 0) continue; const k = (y * W + x) * 3;
          for (let c = 0; c < 3; c += 1) trial[k + c] = Math.max(0, Math.min(255, Math.round(trial[k + c] * (1 - w) + (gain[c] * from[k + c] + shift[c]) * w))); }
        // The edge: just outside the box, the corrected picture taken from against the picture it goes into. Where they still differ
        // (another tone left, or the editor moved things), the seam would show: that head is not pasted.
        let diff = 0, count = 0; for (let y = ring.y0; y < ring.y1; y += 2) for (let x = ring.x0; x < ring.x1; x += 2) { if (x >= box.x0 && x < box.x1 && y >= box.y0 && y < box.y1) continue; const k = (y * W + x) * 3; for (let c = 0; c < 3; c += 1) diff += Math.abs(gain[c] * from[k + c] + shift[c] - base[k + c]); count += 3; }
        const gap = count ? diff / count : 0;
        joins.push({ mode, gap: Math.round(gap * 10) / 10, pasted: gap <= 16 }); if (gap > 16) continue; trial.copy(out); pasted += 1; }
      if (!pasted) return after.buffer ? before : after;
      const merged = await sharp(out, { raw: { width: W, height: H, channels: 3 } }).png().toBuffer(), saved = await keepFile(board.id, merged, 'image/png', `${node.title || 'Picture'}.png`); return { fileId: saved.fileId }; };
    // A face drawn again inside its square came back larger pass after pass (the editor fills the square, and a larger face scores
    // as more like the person): Minjun's head grew with each fix. So the face is measured in the square before and after: one drawn
    // more than 12 % larger or smaller is not taken, and one a little off is scaled and moved back onto the old face first.
    const sized = [], sizeBack = async (before, after, box, person) => { if (typeof faceScoreImages !== 'function' || !person?.characterId) return after;
      const sharp = (await import('sharp')).default, a = before.buffer || await bytesOf(live(), item(before)), meta = await sharp(a).metadata(), W = meta.width, H = meta.height;
      const b = await sharp(after.buffer || await bytesOf(live(), item(after))).resize(W, H, { fit: 'fill' }).removeAlpha().png().toBuffer();
      const left = Math.max(0, Math.round(box.x)), top = Math.max(0, Math.round(box.y)), width = Math.min(W - left, Math.round(box.width)), height = Math.min(H - top, Math.round(box.height)); if (width < 32 || height < 32) return after;
      const faceIn = async bytes => { const got = (await faceScoreImages(person.characterId, [{ id: 'size', buffer: bytes }]).catch(() => null))?.items?.[0]; return facesOf(got?.faces).filter(face => face.h > 0).sort((p, q) => q.w * q.h - p.w * p.h)[0] || null; };
      const oldCrop = await sharp(a).removeAlpha().extract({ left, top, width, height }).png().toBuffer(), newCrop = await sharp(b).extract({ left, top, width, height }).png().toBuffer();
      const oldFace = await faceIn(oldCrop), newFace = await faceIn(newCrop); if (!oldFace || !newFace) { sized.push({ name: person.name, kept: true, why: 'not measured' }); return after; }
      const grew = newFace.h / oldFace.h, row = { name: person.name, grew: Math.round(grew * 100) / 100 };
      if (grew > 1.12 || grew < 0.88) { sized.push({ ...row, kept: false }); return null; }
      if (Math.abs(grew - 1) <= 0.03) { sized.push({ ...row, kept: true }); return after; }
      const k = 1 / grew, sw = Math.max(8, Math.round(width * k)), sh = Math.max(8, Math.round(height * k)), scaled = await sharp(newCrop).resize(sw, sh, { fit: 'fill', kernel: 'lanczos3' }).png().toBuffer();
      const dx = Math.round(oldFace.x + oldFace.w / 2 - (newFace.x + newFace.w / 2) * k), dy = Math.round(oldFace.y + oldFace.h / 2 - (newFace.y + newFace.h / 2) * k);
      const vl = Math.max(0, -dx), vt = Math.max(0, -dy), vw = Math.min(sw - vl, width - Math.max(0, dx)), vh = Math.min(sh - vt, height - Math.max(0, dy)); if (vw < 8 || vh < 8) { sized.push({ ...row, kept: false, why: 'could not be set back' }); return null; }
      const fit = await sharp(oldCrop).composite([{ input: await sharp(scaled).extract({ left: vl, top: vt, width: vw, height: vh }).png().toBuffer(), left: Math.max(0, dx), top: Math.max(0, dy) }]).png().toBuffer();
      const out = await sharp(b).composite([{ input: fit, left, top }]).png().toBuffer(); sized.push({ ...row, kept: true, scaled: true });
      return { fileId: (await keepFile(board.id, out, 'image/png', `${node.title || 'Picture'}.png`)).fileId }; };
    // The heads already in a picture, each with its hair and neck: what a later pass must not draw again.
    const headsIn = async at => { const anyone = people.find(person => person.characterId)?.characterId; if (!anyone || typeof faceScoreImages !== 'function') return null;
      try { const row = (await faceScoreImages(anyone, [{ id: 'heads', buffer: at.buffer || await bytesOf(live(), item(at)) }]))?.items?.[0]; return facesOf(row?.faces).map(face => ({ x: face.x - face.w * 0.55, y: face.y - face.h * 0.95, w: face.w * 2.1, h: face.h * 2.5 })); } catch { return null; } };
    // Small faces are drawn again large. In a picture of two the faces are about 200 pixels tall, too few for the editor to draw
    // skin: drawn once and never again, Leo's cheeks and the corners of his mouth still came out mottled and smeared. So each head
    // is cut out, made about four times larger, drawn again there from the person's portrait with clean skin (everything else as
    // it is), made small again and set back with its colours matched (settle). A head that comes back less like the person stays.
    const detailed = [], detail = async (at, sides = null) => { if (typeof faceScoreImages !== 'function') return at;
      const cast = people.filter(person => person.characterId && person.pictures.length); if (!cast.length) return at; const sharp = (await import('sharp')).default;
      let now = at; const whole = async () => now.buffer || await bytesOf(live(), item(now));
      const first = await whole(), meta = await sharp(first).metadata(), W = meta.width, H = meta.height;
      const row = (await faceScoreImages(cast[0].characterId, [{ id: 'detail', buffer: first }]))?.items?.[0], found = facesOf(row?.faces).filter(face => face.h > 0).sort((p, q) => p.x - q.x);
      const big = Math.max(0, ...found.map(face => face.h)), shown = found.filter(face => face.h >= big * 0.5);
      for (const person of cast) { const head = (node.heads || []).find(one => one?.name === person.name && Array.isArray(one.box)), side = sides?.find(item => item.name === person.name)?.side || (head ? (head.box[0] + head.box[2] / 2 < 0.5 ? 'left' : 'right') : null);
        // One person put in, another already in the picture (Minjun on the sofa): the largest face was his, and it was drawn again
        // from Leo's portrait. So with several faces theirs is found by its side; not knowing the side, none is drawn again.
        let face = cast.length === 1 && shown.length === 1 ? shown[0] : side === 'left' ? shown[0] : side === 'right' ? shown[shown.length - 1] : null;
        if (cast.length === 1 && shown.length > 1 && side) { const one = await placeOne(first, person.characterId, faceScoreImages, side).catch(() => null), at = one?.head; face = at ? shown.filter(f => f.x + f.w / 2 >= at.x && f.x + f.w / 2 <= at.x + at.width && f.y + f.h / 2 >= at.y && f.y + f.h / 2 <= at.y + at.height)[0] || null : null; }
        if (!face && shown.length) { detailed.push({ name: person.name, kept: false, why: 'which face is theirs is not known' }); continue; }
        if (!face || face.h / H > 0.3) continue;   // a face already large is drawn well as it is
        if (face.h / H < FAR_FACE) { detailed.push({ name: person.name, kept: false, why: 'far off: left as drawn' }); continue; }
        // Drawn large (CANVAS_PEOPLE_PIXELS), a face has the pixels it needs; redrawn again it changed (the head grew, the face drifted).
        if (quick) { detailed.push({ name: person.name, kept: false, why: 'a quick take: left as drawn' }); continue; }
        if (W * H >= CANVAS_PEOPLE_PIXELS * 0.9 && !(Number.isFinite(oneScore) && oneScore < OTHER_PERSON)) { detailed.push({ name: person.name, kept: false, why: 'drawn large: left as drawn' }); continue; }
        const x0 = Math.max(0, Math.round(face.x - face.w * 0.75)), y0 = Math.max(0, Math.round(face.y - face.h * 0.95)), x1 = Math.min(W, Math.round(face.x + face.w * 1.75)), y1 = Math.min(H, Math.round(face.y + face.h * 1.75)), cw = x1 - x0, ch = y1 - y0; if (cw < 32 || ch < 32) continue;
        const crop = await sharp(await whole()).extract({ left: x0, top: y0, width: cw, height: ch }).png().toBuffer(), scale = Math.min(4, 1152 / Math.max(cw, ch)), tw = Math.round(cw * scale / 16) * 16, th = Math.round(ch * scale / 16) * 16;
        const large = await sharp(crop).resize(tw, th, { kernel: 'lanczos3' }).png().toBuffer(), portrait = canvasViewOrder(person.pictures, 'portrait')[0], named = /^[A-Za-z][A-Za-z0-9 .'-]{0,60}$/.test(person.name) ? person.name : 'this person';
        // A person put in from how they already are in the film is not drawn again from the portrait: that would pull the face back.
        if (await lookOf(person)) { detailed.push({ name: person.name, kept: false, why: 'look kept from the film' }); continue; }
        const told = `A close picture of the head of ${named}, cut out of a larger photograph. Keep it exactly as it is: the size and the place of the head and face in this picture (not larger, not moved), the turn of the head, where the eyes look, the expression and the mouth just as they are (no new smile), the hair, the light, the colours and what is behind. Only render the face and the hair sharper, in finer detail: ${named} is the person in the second picture — the same face. ${CLEAN_SKIN} Even skin with a natural fine texture: no mottling, smears, patches, oily shine, grain or noise around the mouth, the nose or the cheeks.`;
        // Only an oval of the face is given to be drawn again (the rest of the cut-out is held): handed the whole cut-out, the
        // editor filled it with a larger head (127 %, 140 %) whatever the words said.
        const facesIn = async bytes => { const got = (await faceScoreImages(person.characterId, [{ id: 'crop', buffer: bytes }]).catch(() => null))?.items?.[0]; return facesOf(got?.faces).sort((p, q) => q.w * q.h - p.w * p.h)[0] || null; };
        const oldFace = await facesIn(crop); if (!oldFace) { detailed.push({ name: person.name, kept: false, why: 'no face found in the cut-out' }); continue; }
        const k = tw / cw, oval = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${tw}" height="${th}"><rect width="100%" height="100%" fill="black"/><ellipse cx="${Math.round((oldFace.x + oldFace.w / 2) * k)}" cy="${Math.round((oldFace.y + oldFace.h * 0.45) * k)}" rx="${Math.round(oldFace.w * 0.62 * k)}" ry="${Math.round(oldFace.h * 0.72 * k)}" fill="white"/></svg>`)).png().toBuffer();
        let began; try { began = (await imageEdit.generate(env, { sourceId: sourceId(await imageEdit.source(env, { imageDataUrl: 'data:image/png;base64,' + large.toString('base64'), name: 'Canvas face detail.png' })), operation: 'modify', engine: editEngine, maskDataUrl: 'data:image/png;base64,' + oval.toString('base64'), referenceSourceId: await faceSource(live(), person, portrait), replacementPrompt: told }))?.job?.promptId; } catch { continue; }
        if (!ID.test(began || '')) continue; mark(job, began);
        const done = await wait(() => imageEdit.getJob(env, began), null, job.controller.signal, 15 * 60000).catch(() => null), index = done ? fileIndex(done, /\.(png|jpe?g|webp)$/i) : -1; if (index < 0) continue;
        // Set back face on face: drawn again, the head came back larger (and with the place behind it lighter), and set back as it
        // was it sat on the body like a mask. So the face is found in both, the new one is scaled and moved onto the old one, and
        // only an oval of face and hair is taken; around it the picture stays as it was, its colours matched at the oval's edge.
        const back = await sharp(await readOutput(env, began, index)).resize(cw, ch, { fit: 'fill', kernel: 'lanczos3' }).removeAlpha().png().toBuffer();
        const newFace = await facesIn(back); if (!newFace) { detailed.push({ name: person.name, kept: false, why: 'no face found in what came back' }); continue; }
        const ratio = oldFace.h / newFace.h; if (ratio < 0.8 || ratio > 1.25) { detailed.push({ name: person.name, kept: false, why: `drawn ${Math.round(100 / ratio)}% as large` }); continue; }
        const sw = Math.max(8, Math.round(cw * ratio)), sh = Math.max(8, Math.round(ch * ratio)), scaled = await sharp(back).resize(sw, sh, { fit: 'fill', kernel: 'lanczos3' }).png().toBuffer();
        const dx = Math.round(oldFace.x + oldFace.w / 2 - (newFace.x + newFace.w / 2) * ratio), dy = Math.round(oldFace.y + oldFace.h / 2 - (newFace.y + newFace.h / 2) * ratio);
        const vl = Math.max(0, -dx), vt = Math.max(0, -dy), vw = Math.min(sw - vl, cw - Math.max(0, dx)), vh = Math.min(sh - vt, ch - Math.max(0, dy)); if (vw < 8 || vh < 8) continue;
        const fit = await sharp({ create: { width: cw, height: ch, channels: 3, background: '#000' } }).composite([{ input: await sharp(scaled).extract({ left: vl, top: vt, width: vw, height: vh }).png().toBuffer(), left: Math.max(0, dx), top: Math.max(0, dy) }]).removeAlpha().raw().toBuffer().catch(() => null); if (!fit || fit.length !== cw * ch * 3) continue;
        const O = await sharp(crop).removeAlpha().raw().toBuffer(), mix = Buffer.from(O), cx = oldFace.x + oldFace.w / 2, cy = oldFace.y + oldFace.h * 0.45, rx = oldFace.w * 0.62, ry = oldFace.h * 0.72, soft = 0.25;
        const inside = (x, y) => { const d = Math.hypot((x - cx) / rx, (y - cy) / ry); return d >= 1 ? 0 : d <= 1 - soft ? 1 : (1 - d) / soft; };
        const sum = [[0, 0, 0], [0, 0, 0]], sq = [[0, 0, 0], [0, 0, 0]]; let n = 0;   // the ring just outside the oval, in both
        for (let y = 0; y < ch; y += 1) for (let x = 0; x < cw; x += 1) { const d = Math.hypot((x - cx) / rx, (y - cy) / ry); if (d < 1 || d > 1.25) continue; const k = (y * cw + x) * 3; if (x < dx || y < dy || x >= dx + sw || y >= dy + sh) continue; for (let c = 0; c < 3; c += 1) { sum[0][c] += O[k + c]; sq[0][c] += O[k + c] ** 2; sum[1][c] += fit[k + c]; sq[1][c] += fit[k + c] ** 2; } n += 1; }
        if (n < 50) { detailed.push({ name: person.name, kept: false, why: 'no room around the face' }); continue; }
        const gain = [0, 1, 2].map(c => { const so = Math.sqrt(Math.max(1, sq[0][c] / n - (sum[0][c] / n) ** 2)), sf = Math.sqrt(Math.max(1, sq[1][c] / n - (sum[1][c] / n) ** 2)); return Math.min(1.3, Math.max(0.77, so / sf)); }), shift = [0, 1, 2].map(c => sum[0][c] / n - gain[c] * sum[1][c] / n);
        for (let y = 0; y < ch; y += 1) for (let x = 0; x < cw; x += 1) { const w = inside(x, y); if (!w || x < dx || y < dy || x >= dx + sw || y >= dy + sh) continue; const k = (y * cw + x) * 3; for (let c = 0; c < 3; c += 1) mix[k + c] = Math.max(0, Math.min(255, Math.round(O[k + c] * (1 - w) + (gain[c] * fit[k + c] + shift[c]) * w))); }
        const patch = await sharp(mix, { raw: { width: cw, height: ch, channels: 3 } }).png().toBuffer(), mergedBytes = await sharp(await whole()).removeAlpha().composite([{ input: patch, left: x0, top: y0 }]).png().toBuffer();
        const merged = { fileId: (await keepFile(board.id, mergedBytes, 'image/png', `${node.title || 'Picture'}.png`)).fileId };
        // Held against the person: the head as it was and as it is now, each cut out the same way.
        let whyNot = ''; const scoreOf = async ref => { const bytes = ref.buffer || await bytesOf(live(), item(ref)), part = await sharp(bytes).extract({ left: x0, top: y0, width: cw, height: ch }).png().toBuffer(), got = (await faceScoreImages(person.characterId, [{ id: 'head', buffer: part }]))?.items?.[0]; if (!Number.isFinite(got?.score)) whyNot = `scoring: ${got?.status || got?.error || 'no answer'}`; return Number.isFinite(got?.score) ? Math.round(got.score * 100) / 100 : null; };
        const was = await scoreOf(now).catch(error => { whyNot = String(error?.message || error).slice(0, 120); return null; }), is = merged === now ? null : await scoreOf(merged).catch(error => { whyNot = String(error?.message || error).slice(0, 120); return null; }), kept = merged !== now && is !== null && (was === null || is >= was - 0.03);
        detailed.push({ name: person.name, before: was, after: is, kept, ...(!kept && whyNot ? { why: whyNot } : {}) }); if (kept) now = merged; }
      return now; };
    // The person as they already are in the film (see canvasLookAnchor): cut out of the first picture kept with them in it.
    const looks = new Map(), lookOf = person => { if (!looks.has(person.name)) looks.set(person.name, (async () => { const anchor = person.characterId && typeof faceScoreImages === 'function' ? canvasLookAnchor(board, node.id, person.name) : null; if (!anchor) return null;
      try { const whole = await bytesOf(live(), item(board.results[anchor.id])), where = await placeOne(whole, person.characterId, faceScoreImages, anchor.side); if (!where) return null;
        const found = facesOf((await faceScoreImages(person.characterId, [{ id: 'look', buffer: whole }]))?.items?.[0]?.faces), big = Math.max(0, ...found.map(face => face.h)), faces = found.filter(face => face.h >= big * 0.5).sort((p, q) => p.x - q.x), centre = where.box.x + where.box.width / 2, face = faces.length === 1 ? faces[0] : faces.filter(one => Math.abs(one.x + one.w / 2 - centre) <= where.box.width / 2).sort((p, q) => q.h - p.h)[0];
        // Head and shoulders, the face large in it: a cut-out of the whole half of a picture of two left the face too small to be taken from.
        const sharp = (await import('sharp')).default, wide = face ? Math.min(where.size.width, Math.round(face.w * 3.6)) : 0, tall = Math.min(where.size.height, Math.round(wide * 4 / 3)), left = face ? Math.max(0, Math.min(where.size.width - wide, Math.round(face.x + face.w / 2 - wide / 2))) : 0, top = face ? Math.max(0, Math.min(where.size.height - tall, Math.round(face.y - face.h * 0.7))) : 0;
        const part = face && wide > 32 ? await sharp(whole).extract({ left, top, width: wide, height: tall }).resize(768, 1024, { fit: 'fill', kernel: 'lanczos3' }).png().toBuffer() : await closeOn(whole, where.size, where.box, [768, 1024]), saved = await keepFile(board.id, part, 'image/png', `${person.name} · ${anchor.title}.png`);
        return { id: sourceId(await imageEdit.source(env, { imageDataUrl: 'data:image/png;base64,' + part.toString('base64'), name: 'Look picture.png' })), title: anchor.title, fileId: saved.fileId }; } catch { return null; } })()); return looks.get(person.name); };
    // A person whose bare body is seen from the front is put in from their own front BODY picture (the face is in it too), not from a
    // face cut-out: from the face alone the body was drawn from words — oiled, the abs cut deeper than his own — and put right in part
    // afterwards it hardly changed. (The face is then held to them by the face passes as before.)
    const bodyFront = person => { if (person.back || !String(prompt).split(/(?<=[.;:])\s+/).some(line => line.includes(person.name) && BARE_SKIN.test(line))) return null; const card = board.nodes.find(row => row.kind === 'character' && row.characterId === person.characterId);
      return ['front', 'bodyFront', 'fullbody'].map(view => card?.pictures?.find(row => row.view === view)).find(row => row?.assetId) || null; };
    const faceFrom = async (person, turn = null) => { if (person.back) { tookFace(person, null); return { id: await forEdit(board, person.pictures[0]), row: null }; }
      // Bare: two pictures of the person, their body first and their face after it. Dressed: the face alone. Handed the whole body
      // too (for the build), the small face in it was taken as well: seen side by side at the same seed, Minjun's face came out
      // rounder and broader with it, slimmer and more his own without (the face score had said the opposite, 0.57 against 0.40).
      { const body = bodyFront(person); if (body) { tookFace(person, null); return { id: await forEdit(board, { kind: 'image', assetId: body.assetId, key: body.assetId }), row: null, body: true, more: [await faceSource(board, person)] }; } }
      const look = await lookOf(person);
      if (look) { if (!drawn.some(row => row.name === person.name && row.look)) drawn.push({ name: person.name, angle: null, ...(person.characterId ? { characterId: person.characterId } : {}), look: look.title, lookFile: look.fileId }); return { id: look.id, row: null, look: true }; }
      const row = turnedOf(person, turn); tookFace(person, row); if (row) return { id: await angleSource(board, person.characterId, sets[people.indexOf(person)], row), row };
      return { id: await faceSource(board, person), row: null }; };
    // What the words say of the pictures handed with a person (the second picture onward).
    const picturesSaid = (person, face) => !face?.more?.length ? '' : face.body ? ` ${named(person)} is the person in the second and third pictures: the second shows their body (the build, the shoulders, the chest, the arms, the stomach), the third their face and hair.` : '';
    // One seen from behind is put in from their back picture: the back of the head, the hair and the clothes — no face.
    const backSaid = person => { if (!person?.back) return ''; const named = /^[A-Za-z][A-Za-z0-9 .'-]{0,60}$/.test(person.name) ? person.name : 'that person'; return ` ${named} is seen from BEHIND, turned away from the camera: only the back of the head, the hair, the neck and the shoulders show, and no face at all. The picture to take ${named} from shows them from behind: the same hair (its length, its cut, its colour) and the same clothes, seen from behind — and where their skin is bare, the same BODY as in that picture: its build, the width of the shoulders, the arms, the back and the skin, no bulkier, no more muscular and no shinier (only the clothes are the ones the words say).`; };
    const turnedSaid = (person, row) => row ? ` The picture of ${named(person)} to take the face from shows them with the head turned ${Math.abs(row.target)} degrees toward the ${row.target < 0 ? 'left' : 'right'} of the picture: draw the face at that turn.` : '';
    // A card with a character and no picture to change is a NEW picture of that person. The picture editor changes a picture and
    // gives one back in the same shape — handed only the character's portrait it would give back a portrait, whatever shape the
    // card asks for. So the place is made first, in the card's own shape, from the card's words and without anyone in it; then the
    // character is put into it, as into any picture of a place. (A scene made WITH a person in it kept that person: another face, other hair.)
    if (!pictures.length && faces.length) { const [width, height] = CANVAS_RATIOS[node.ratio] || CANVAS_RATIOS['16:9'];
      const began = await imageGenerate(env, { settings: { recipeId: node.recipeId || CANVAS_IMAGE_RECIPE, prompt: `${prompt}\n\nThis first picture shows the place alone, as it is before anyone is there: no person in it.`, width, height, generation: { seed: seed() } }, name: 'Canvas · ' + (node.title || 'Picture') + ' · scene', ...binding(board) }), first = began?.prompt_id || began?.job?.promptId;
      if (!ID.test(first || '')) throw fail(502, 'The picture could not be started.'); mark(job, first);
      const scene = await wait(() => imageJob(env, first), null, job.controller.signal, 15 * 60000), at = fileIndex(scene, /\.(png|jpe?g|webp)$/i); if (at < 0) throw fail(409, 'The engine finished without a picture.');
      shown = [{ kind: 'image', promptId: first, index: at, key: `${first}:${at}`, size: [width, height] }, ...faces]; step('place', shown[0]); words = `${prompt}\n\nThe person is put into this picture from the second picture and is that person: the same face, the same hair (its length, its cut, its colour), the same build.`; }
    // With several people, the one reference picture is said to be one of them: left unsaid, its face may land on anyone.
    { const first = people.filter(person => person.pictures.length), lead = first[0]; if (first.length > 1 && shown[1] === lead.pictures[0]) { const named = /^[A-Za-z][A-Za-z0-9 .'-]{0,60}$/.test(lead.name) ? lead.name : 'the first person';
      words += `\n\nThe second picture shows ${named}${lead.wear ? ` (the one who wears ${lead.wear.replace(/[.\s]+$/, '')})` : ''}: only ${named} takes the face and hair from it, nobody else does.`; } }
    // A close picture of one person OUT OF a picture of several: made anew from the place, the person stands somewhere else in
    // the room, in other light, and a cut from the shot of both to the shot of one shows another kitchen behind them. So the
    // picture of both is cut to where that person is, made as large as the card, and only drawn sharp — with their face.
    const named = person => /^[A-Za-z][A-Za-z0-9 .'-]{0,60}$/.test(person.name) ? person.name : 'this person';
    // A nearer view of a place OUT OF its picture: "cut" {x, y, w, h} (parts of the wired picture's width and height, 0 to 1)
    // is cut out, made as large as the card and only drawn sharp. Nothing is drawn again, so the light, the colours and the
    // furniture stay exactly those of the picture; made anew from words, a place at another angle lost its windows and its
    // morning light, and made again from the picture it kept the picture's far view.
    // Carried on ("carry": true): the picture IS the last moment of the video wired in — with one person on the card, that
    // person cut out of it and made as large as the card; otherwise the whole moment, fitted to the card. Never drawn: what the
    // cut before left (the faces, the hands, the cup) is exactly what this one begins with. It is made again, by cutting, when
    // that video is made again. Turned off, the card is made the usual way from what is wired into it.
    // Which side of the picture wired in the one person of this card is on, as the pictures it comes from were found to have
    // them (a cut keeps the sides): the face check of a picture up the line, or else the side its words put them on.
    const sideIn = name => { const seen = new Set(); let ids = board.wires.filter(wire => wire.to === node.id).map(wire => wire.from);
      for (let depth = 0; depth < 5 && ids.length; depth += 1) { const next = [];
        for (const id of ids) { if (seen.has(id)) continue; seen.add(id); const card = board.nodes.find(row => row.id === id); if (card?.kind !== 'image') continue;
          const found = board.results[id]?.face?.people?.find(row => row.name === name)?.side; if (found === 'left' || found === 'right') return found;
          const wired = board.wires.filter(wire => wire.to === id).map(wire => board.nodes.find(row => row.id === wire.from)).filter(Boolean), cast = wired.filter(row => row.kind === 'character').map(row => (row.title || '').trim());
          if (cast.length === 2 && cast.includes(name)) { const told = sidesTold(card.prompt, cast); if (told) return told[cast.indexOf(name)]; }
          next.push(...wired.filter(row => row.kind === 'image').map(row => row.id)); }
        ids = next; }
      return null; };
    const carried = pictures.find(item => item.frame === 'last');
    if (node.carry === true && carried && !(people.length === 1 && people[0].characterId)) {
      const last = await bytesOf(board, carried), sharp = (await import('sharp')).default, target = CANVAS_RATIOS[node.ratio] || CANVAS_RATIOS['9:16'];
      const fitted = await sharp(last).resize(target[0], target[1], { fit: 'cover', position: 'centre' }).png().toBuffer(), saved = await keepFile(board.id, fitted, 'image/png', `${node.title || 'Carried'}.png`);
      return { kind: 'image', fileId: saved.fileId, cut: true, carried: true };
    }
    if (canvasCutBox(node.cut) && pictures.length) {
      const whole = pictures[0].assetId ? await readAsset(pictures[0].assetId) : await bytesOf(board, pictures[0]); if (!Buffer.isBuffer(whole)) throw fail(409, 'The wired picture could not be read.');
      const sharp = (await import('sharp')).default, meta = await sharp(whole).metadata(), target = CANVAS_RATIOS[node.ratio] || CANVAS_RATIOS['9:16'];
      // With a planned face size the box is aimed at the faces of the picture as it is now (see canvasAimCut): at the one
      // person on the card, or at everyone in it. The box written on the card is kept for a picture with no face found.
      const aimed = Number(node.faceSize) > 0 && typeof faceScoreImages === 'function' ? await (async () => { try {
        const anyone = people.find(person => person.characterId)?.characterId || board.nodes.find(row => typeof row.characterId === 'string' && row.characterId)?.characterId; if (!anyone) return null;
        const row = (await faceScoreImages(anyone, [{ id: 'cut', buffer: whole }]))?.items?.[0]; let found = facesOf(row?.faces); if (!found.length) return null;
        const biggest = Math.max(...found.map(face => face.h)); found = found.filter(face => face.h >= biggest * 0.5);
        if (people.length === 1 && people[0].characterId) { const where = await placeOne(whole, people[0].characterId, faceScoreImages, sideIn(people[0].name)).catch(() => null); if (!where) return null;
          const inside = found.filter(face => face.x + face.w / 2 >= where.box.x && face.x + face.w / 2 <= where.box.x + where.box.width).sort((a, b) => b.h - a.h); found = inside.slice(0, 1); }
        return canvasAimCut(found, [meta.width, meta.height], Number(node.faceSize), target[0] / target[1]); } catch { return null; } })() : null;
      const box = aimed || canvasCutBox(node.cut);
      const left = Math.round(box.x * meta.width), top = Math.round(box.y * meta.height), width = Math.max(16, Math.min(meta.width - left, Math.round(box.w * meta.width))), height = Math.max(16, Math.min(meta.height - top, Math.round(box.h * meta.height)));
      const crisp = await sharp(whole).extract({ left, top, width, height }).resize(target[0], target[1], { fit: 'cover', position: 'centre', kernel: 'lanczos3' }).sharpen({ sigma: 0.8 }).png().toBuffer(), saved = await keepFile(board.id, crisp, 'image/png', `${node.title || 'Cut'}.png`);
      return { kind: 'image', fileId: saved.fileId, cut: true, ...(aimed ? { aimed } : {}) };
    }
    if ((node.close === true || node.carry === true) && pictures.length && people.length === 1 && people[0].characterId && people[0].pictures.length && typeof faceScoreImages === 'function') {
      const from = node.carry === true ? pictures.find(item => item.frame === 'last') || pictures[0] : pictures[0], whole = from.assetId ? await readAsset(from.assetId) : await bytesOf(board, from), where = Buffer.isBuffer(whole) ? await placeOne(whole, people[0].characterId, faceScoreImages, node.carry === true ? null : sideIn(people[0].name)).catch(() => null) : null, closeFace = where ? await faceFrom(people[0], where.turn ?? 0) : null;
      if (!where) throw fail(409, `${people[0].name} was not found in the wired picture. A close picture is cut out of a picture this person is in.`);
      const target = CANVAS_RATIOS[node.ratio] || CANVAS_RATIOS['9:16'], part = await closeOn(whole, where.size, where.box, target);
      // Cut out and enlarged only — nothing in it is drawn again. Drawn again (only to make it sharp), the face changed with it:
      // Jihu, 0.76 in the shot of both, came out 0.46 and turned further; Leo came out frowning. ("redraw": true still draws it.)
      if (node.redraw !== true || node.carry === true) { const sharp = (await import('sharp')).default, crisp = await sharp(part).sharpen({ sigma: 0.8 }).png().toBuffer(), saved = await keepFile(board.id, crisp, 'image/png', `${node.title || 'Close'}.png`);
        tookFace(people[0], null); return { kind: 'image', fileId: saved.fileId, cut: true }; }
      const source = sourceId(await imageEdit.source(env, { imageDataUrl: 'data:image/png;base64,' + part.toString('base64'), name: 'Canvas close picture.png' }));
      const told = withCleanSkin(`The same picture, the same framing and everything in it: the same place behind, the same light, the pose, the clothes${prompt ? '' : ' and the expression'}. Change nothing of these. Render it sharp and in full detail, as a photograph taken from this close. ${named(people[0])} is exactly the person in the second picture: the same face, the same hair (its length, its cut, its colour). Nobody else, and no part of anyone else, is in the frame: where a hand, an arm or a shoulder of someone else reaches in at an edge, there is only the place.${prompt ? `\n\nAnd: ${prompt}` : ''}`);
      const began = (await imageEdit.generate(env, { sourceId: source, operation: 'modify', engine: editEngine, maskDataUrl: 'data:image/png;base64,' + canvasWhitePng(target[0], target[1]).toString('base64'), referenceSourceId: closeFace.id, replacementPrompt: told + turnedSaid(people[0], closeFace.row) }))?.job?.promptId;
      if (!ID.test(began || '')) throw fail(502, 'The picture could not be started.'); mark(job, began);
      const made = await wait(() => imageEdit.getJob(env, began), null, job.controller.signal, 15 * 60000), at = fileIndex(made, /\.(png|jpe?g|webp)$/i); if (at < 0) throw fail(409, 'The engine finished without a picture.');
      return { kind: 'image', promptId: began, index: at, ...(drawn.length ? { drawnFrom: drawn } : {}) };
    }
    // A part put right on a picture already made ("touch": its take made again in place, or a card made from it): nobody is drawn
    // again. The one pass changes what the words say, and every head is set back from the picture it began on, pixel for pixel.
    // (An umbrella put right this way once came back with everyone drawn anew from their portraits: Leo older, 0.71 → 0.64.)
    // One person's face put right where it is, from their face picture, kept only when it measures closer to them (their face found
    // among others when someone else is in the picture). Returns the picture it ends on and the measure.
    const faceOf = async (ref, person, side = null) => { const bytes = await bytesOf(live(), item(ref)).catch(() => null); if (!Buffer.isBuffer(bytes) || typeof faceScoreImages !== 'function') return null;
      const row = (await faceScoreImages(person.characterId, [{ id: 'one', buffer: bytes }]))?.items?.[0];
      if (row?.status === 'multiple-faces' || (row?.faceCount || 0) > 1) { const one = await placeOne(bytes, person.characterId, faceScoreImages, side).catch(() => null); return one && Number.isFinite(one.score) ? { score: one.score, box: one.head || one.box, size: one.size, ...(one.far ? { far: true } : {}) } : null; }
      const found = facesOf(row?.faces).sort((a, b) => b.w * b.h - a.w * a.h)[0], meta = await (await import('sharp')).default(bytes).metadata(); if (row?.status !== 'ready' || !Number.isFinite(row.score) || !found) return null;
      const box = { x: Math.max(0, Math.round(found.x - found.w * 0.55)), y: Math.max(0, Math.round(found.y - found.h * 0.95)) }; box.width = Math.min(meta.width - box.x, Math.round(found.w * 2.1)); box.height = Math.min(meta.height - box.y, Math.round(found.h * 2.5));
      return { score: row.score, box, size: { width: meta.width, height: meta.height }, ...(found.h / meta.height < FAR_FACE ? { far: true } : {}) }; };
    // (Which side they stand on is told where it is known: a face so unlike them that the other man scored higher was taken for theirs.)
    const fixFace = async (start, person, passes = 2, side = null) => { let ref = start, seen = await faceOf(ref, person, side);
      for (let pass = 0; !quick && seen && !seen.far && seen.score < OTHER_PERSON && pass < passes; pass += 1) { const now = { ...item(ref), size: [seen.size.width, seen.size.height] }; tookFace(person, null);
        const told = withCleanSkin(`In the marked part of the picture is ${named(person)}. Replace the face and the hair there with those of the person in the second picture: ${named(person)} is exactly that person — the same face (its shape, eyes, brows, nose, mouth and jaw), the same hair. Keep the head's turn and tilt, where the eyes look, the expression and the light exactly as they are in the marked part, and the head exactly as large as it is there (not larger).`) + KEPT_CLEAN;
        const next = (await imageEdit.generate(env, { sourceId: await forEdit(live(), now), operation: 'modify', engine: editEngine, maskDataUrl: 'data:image/png;base64,' + (await ovalMask(seen.size, seen.box)).toString('base64'), referenceSourceId: await faceSource(board, person), replacementPrompt: told }))?.job?.promptId;
        if (!ID.test(next || '')) break; mark(job, next);
        const part = await wait(() => imageEdit.getJob(env, next), null, job.controller.signal, 15 * 60000), at2 = fileIndex(part, /\.(png|jpe?g|webp)$/i); if (at2 < 0) break;
        const drawn = await sizeBack(ref, { promptId: next, index: at2 }, seen.box, person).catch(() => ({ promptId: next, index: at2 })); if (!drawn) continue;
        const merged = await settle(ref, drawn, [{ x: seen.box.x, y: seen.box.y, w: seen.box.width, h: seen.box.height }], 'change').catch(() => drawn);
        const after = await faceOf(merged, person, side); if (after && after.score > seen.score) { ref = merged; seen = after; } }
      return { ref, score: seen?.score ?? null }; };
    // A body put right is put right from the person's own reference (the view their picture was drawn from: their back for a back),
    // not from words alone: told in words to be "less muscular", a back came out the same twice.
    const bodyRef = touch => { if (!/\b(?:back|arms?|shoulders?|chest|torso|body|build|muscle\w*|abs|skin)\b|등|팔뚝|어깨|가슴|근육|피부|체형/i.test(String(touch || ''))) return null;
      const person = people.find(row => row.characterId && String(touch).includes(row.name)) || people.find(row => row.characterId); if (!person) return null;
      // (Their body picture from the side they are seen — the front body for a chest, the back for a back — not the portrait the face is taken from.)
      const card = board.nodes.find(row => row.kind === 'character' && row.characterId === person.characterId), views = person.back ? ['back', 'fullbodyBack', 'bodyBack'] : ['front', 'fullbody', 'bodyFront'];
      const picture = views.map(view => card?.pictures?.find(row => row.view === view)).find(row => row?.assetId) || person.pictures?.[0]; return picture?.assetId ? { kind: 'image', assetId: picture.assetId, key: picture.assetId, body: person.name } : null; };
    if (typeof job?.touch === 'string' && job.touch) { const taken = job?.touchFrom && board.results[job.touchFrom]?.status === 'done' ? board.results[job.touchFrom] : null;
      const base = taken ? { ...item(taken) } : request.pictures[0] || null;
      if (base) { const sharp = (await import('sharp')).default, bytes = base.buffer || (base.assetId ? await readAsset(base.assetId) : await bytesOf(live(), base)); if (!Buffer.isBuffer(bytes)) throw fail(409, 'The picture to put right could not be read.');
        const meta = await sharp(bytes).metadata(), size = [meta.width, meta.height], heads = await headsIn({ buffer: bytes });
        // The picture this card was MADE FROM (the first one wired in when it was made: a place changed in one thing) is not a picture
        // of the thing to draw: given as "the second picture", the editor drew the whole desk again, small, inside the box of a mug.
        const firstWired = board.wires.filter(wire => wire.to === node.id).map(wire => board.nodes.find(row => row.id === wire.from)).find(row => row?.kind === 'image' && canvasMedia(board, row)),
          madeFrom = taken && firstWired && firstWired.prop !== true && (taken.inputs || []).includes(firstWired.id) ? canvasMedia(board, firstWired).key : '';
        const from = request.pictures.filter(row => row.key !== base.key && row.key !== madeFrom)[0] || bodyRef(job.touch);
        const told = withCleanSkin(`Keep this picture exactly as it is: the place, the light, the colours, the framing, every person — their faces, hair, expressions, poses, hands and clothes. Change only this: ${calmSkin(job.touch)}${from?.body ? `\n\nThe body that is changed is made exactly like ${from.body}'s body in the second picture — the same build, shoulders, arms and muscle, the same skin; nothing bigger or more defined.` : from ? '\n\nWhat is changed is made exactly like the thing in the second picture — the same shape, colour and material, at the size the words say.' : ''} Nothing else changes.`);
        const helped = KOREAN.test(told) && typeof editAssist === 'function' ? await editAssist(env, { engine: editEngine, operation: 'modify', replacementPrompt: told }) : null;
        // Where it changes, when that was said ("touchAt": boxes over the picture): only those parts are given to be drawn again,
        // and only they are taken from what comes back — everything else stays the picture it began on, pixel for pixel. (Given the
        // whole picture and told to change one thing, the editor changed almost nothing: an umbrella stayed grey through four passes,
        // while a jacket and hair took on marks from being drawn again.)
        const boxes = (Array.isArray(job.touchAt) ? job.touchAt : []).map(box => { const pad = 0.015, x0 = Math.max(0, Math.round((box.x - pad) * size[0])), y0 = Math.max(0, Math.round((box.y - pad) * size[1])), x1 = Math.min(size[0], Math.round((box.x + box.w + pad) * size[0])), y1 = Math.min(size[1], Math.round((box.y + box.h + pad) * size[1])); return x1 - x0 > 8 && y1 - y0 > 8 ? { x0, y0, x1, y1 } : null; }).filter(Boolean);
        const rects = fill => `<svg xmlns="http://www.w3.org/2000/svg" width="${size[0]}" height="${size[1]}"><rect width="100%" height="100%" fill="black"/>${boxes.map(box => `<rect x="${box.x0}" y="${box.y0}" width="${box.x1 - box.x0}" height="${box.y1 - box.y0}" fill="${fill}"/>`).join('')}</svg>`;
        const mask = boxes.length ? await sharp(Buffer.from(rects('white'))).png().toBuffer() : canvasWhitePng(size[0], size[1]);
        const began = (await imageEdit.generate(env, { sourceId: sourceId(await imageEdit.source(env, { imageDataUrl: 'data:image/png;base64,' + (await sharp(bytes).png().toBuffer()).toString('base64'), name: 'Canvas picture.png' })), operation: 'modify', engine: editEngine, maskDataUrl: 'data:image/png;base64,' + mask.toString('base64'), ...(from ? { referenceSourceId: await forEdit(board, from) } : {}), replacementPrompt: told, ...(helped?.preparedId ? { preparedId: helped.preparedId } : {}) }))?.job?.promptId;
        if (!ID.test(began || '')) throw fail(502, 'The picture could not be started.'); mark(job, began);
        const done = await wait(() => imageEdit.getJob(env, began), null, job.controller.signal, 15 * 60000), at = fileIndex(done, /\.(png|jpe?g|webp)$/i); if (at < 0) throw fail(409, 'The engine finished without a picture.');
        const after = { promptId: began, index: at };
        if (boxes.length) { const back = await sharp(await readOutput(env, began, at)).resize(size[0], size[1], { fit: 'fill' }).removeAlpha().png().toBuffer();
          const alpha = await sharp(Buffer.from(rects('white'))).blur(6).extractChannel(0).toBuffer(), part = await sharp(back).joinChannel(alpha).png().toBuffer();
          const saved = await keepFile(board.id, await sharp(bytes).removeAlpha().composite([{ input: part }]).png().toBuffer(), 'image/png', `${node.title || 'Picture'}.png`);
          // The faces outside what was changed are the faces it began on, pixel for pixel: their measure goes with them. A face
          // under a changed part is told as not measured, so it is not passed as the one it was. (The shot of both, put right in
          // one part, came back with no measure at all and was passed — its Minjun had measured 0.58.)
          let hit = (heads || []).some(head => boxes.some(box => head.x < box.x1 && head.x + head.w > box.x0 && head.y < box.y1 && head.y + head.h > box.y0)), out = { fileId: saved.fileId };
          // Heads are kept as they were when the words do not ask to change a face or hair: a body and a towel put right came back with
          // another man's face over Leo's (the first cut's second picture).
          if (hit && heads?.length && !/\b(?:face|faces|hair|head|eyes|expression|look(?:s|ing)?)\b|얼굴|머리|눈|표정|시선/i.test(job.touch)) { const back = await settle({ buffer: bytes }, out, heads, 'keep').catch(() => null); if (back?.fileId) { out = back; hit = false; } }
          const kept = taken?.face ? (hit ? { face: { score: null, faces: taken.face.faces || 0, error: 'A face was in the part put right; it is not measured again.' } } : { face: taken.face, ...(Array.isArray(taken.faceSizes) ? { faceSizes: taken.faceSizes } : {}) }) : {};
          // A face asked to be put right is put right from their face picture and measured, like a face pass (told only in words, Leo's
          // face in the doorway stayed another man's).
          const facing = people.filter(row => row.characterId && !row.back), wantsFace = /\b(?:face|faces|likeness)\b|얼굴|닮/i.test(job.touch);
          if (wantsFace && facing.length) { let ref = out; const measured = []; for (const person of facing.filter(row => facing.length === 1 || String(job.touch).includes(row.name))) { const middle = boxes.reduce((sum, box) => sum + (box.x0 + box.x1) / 2, 0) / Math.max(1, boxes.length) / size[0], fixed = await fixFace(ref, person, 3, facing.length === 1 ? (middle < 0.5 ? 'left' : 'right') : null); if (fixed?.ref) ref = fixed.ref; measured.push({ name: person.name, score: fixed?.score ?? null }); }
            const saved2 = ref.fileId ? ref : { fileId: (await keepFile(board.id, await bytesOf(live(), item(ref)), 'image/png', `${node.title || 'Picture'}.png`)).fileId };
            const known = measured.filter(row => Number.isFinite(row.score)); return { kind: 'image', fileId: saved2.fileId, touched: true, touchedAt: boxes.length, ...(known.length ? { face: { score: Math.min(...known.map(row => row.score)), faces: measured.length, ...(measured.length > 1 ? { people: measured } : {}) } } : {}) }; }
          return { kind: 'image', fileId: out.fileId, touched: true, touchedAt: boxes.length, ...(sized.length ? { sized } : {}), ...kept }; }
        const merged = heads?.length ? await settle({ buffer: bytes }, after, heads, 'keep').catch(() => after) : after;
        // (Every head is set back from the picture it began on, so its measure stands; with no head found, nothing is carried.)
        const kept = taken?.face && heads?.length && merged !== after ? { face: taken.face, ...(Array.isArray(taken.faceSizes) ? { faceSizes: taken.faceSizes } : {}) } : {};
        return { kind: 'image', ...(merged.fileId ? { fileId: merged.fileId } : { promptId: merged.promptId, index: merged.index }), touched: true, ...(joins.length ? { joins } : {}), ...(sized.length ? { sized } : {}), ...kept }; } }
    words = withCleanSkin(words);
    if (shown.length) { if (!steps.length) step('from', shown[0]);
      // Wired pictures: the first is the one to change, the second (if any) is what to take from. A character counts as its first picture.
      let size = await sizeOf(board, shown[0]); if (!size) throw fail(409, 'The size of the wired picture is not known. Open the canvas again and retry.');
      // People are drawn large: the picture they are put into is first made about 2.4 megapixels, so the editor draws at that
      // size. Drawn at one megapixel, a face across the room was 115 pixels tall and its eyes came out smeared and uneven; at 2.4
      // the same shot had clear eyes and lids and looked like the person.
      if (people.length && size[0] * size[1] < CANVAS_PEOPLE_PIXELS * 0.9) { const k = Math.sqrt(CANVAS_PEOPLE_PIXELS / (size[0] * size[1])), big = [Math.round(size[0] * k / 16) * 16, Math.round(size[1] * k / 16) * 16];
        try { const sharp = (await import('sharp')).default, bytes = shown[0].assetId ? await readAsset(shown[0].assetId) : await bytesOf(board, shown[0]);
          if (Buffer.isBuffer(bytes)) { const saved = await keepFile(board.id, await sharp(bytes).resize(big[0], big[1], { fit: 'fill', kernel: 'lanczos3' }).png().toBuffer(), 'image/png', `${node.title || 'Picture'} (large).png`);
            if (board.files && !board.files[saved.fileId]) board.files[saved.fileId] = owned(board.id).files?.[saved.fileId];
            shown[0] = { kind: 'image', fileId: saved.fileId, key: saved.fileId, size: big }; size = big; } } catch (error) { if (job.controller.signal.aborted) throw error; } }
      // The picture editor reads English. Words written in Korean are first put into English by the app's own writing help.
      // Two people or more put into a picture of the place alone are put in ONE AT A TIME, each from their own face: the editor
      // takes one picture to take a face from, and drawn together the second person was made up (Minjun came out looking like
      // Leo), then only patched. What made the pictures that were used: the place, then one person put in, then the other.
      const named = person => /^[A-Za-z][A-Za-z0-9 .'-]{0,60}$/.test(person.name) ? person.name : 'the other person';
      const lead = shown[1] ? people.find(person => person.pictures[0] === shown[1]) : null, others = people.filter(person => person !== lead && person.pictures.length);
      const onePlace = Boolean(lead && others.length && typeof faceScoreImages === 'function' && lead.characterId) && await (async () => { try { const bytes = shown[0].assetId ? await readAsset(shown[0].assetId) : await bytesOf(board, shown[0]);
        return Buffer.isBuffer(bytes) && (await faceScoreImages(lead.characterId, [{ id: 'place', buffer: bytes }]))?.items?.[0]?.faceCount === 0; } catch { return false; } })();
      if (onePlace) words += `\n\nIn THIS pass put in only ${named(lead)}, where and as the words say. ${others.map(named).join(' and ')} ${others.length > 1 ? 'are' : 'is'} not in the picture yet: where they will be, there is only the place, empty — they are put in after, one by one.`;
      if (shown[1] && people.some(person => person.pictures[0] === shown[1])) words += KEPT_CLEAN;
      const assisted = KOREAN.test(words) && typeof editAssist === 'function' ? await editAssist(env, { engine: editEngine, operation: 'modify', replacementPrompt: words }) : null;
      const started = (await imageEdit.generate(env, { sourceId: await forEdit(board, shown[0]), operation: 'modify', engine: editEngine, maskDataUrl: 'data:image/png;base64,' + canvasWhitePng(size[0], size[1]).toString('base64'),
        ...(shown[1] ? await (async () => { const lead = people.find(person => person.pictures[0] === shown[1]), face = lead ? await faceFrom(lead) : null; if (face?.row) words += '\n\n' + turnedSaid(lead, face.row).trim(); if (face?.more?.length) words += '\n\n' + picturesSaid(lead, face).trim(); else if (face?.body) words += `\n\n${named(lead)} is the person in the second picture: the same face and hair, and the same BODY — the build, shoulders, chest, arms and stomach and the matte skin exactly as there. Only the clothes are the ones these words say.`; if (lead?.back) words += '\n\n' + backSaid(lead).trim(); return { referenceSourceId: face ? face.id : await forEdit(board, shown[1]), ...(face?.more?.length ? { moreReferenceSourceIds: face.more } : {}) }; })() : {}), replacementPrompt: words, ...(assisted?.preparedId ? { preparedId: assisted.preparedId } : {}) }))?.job;
      promptId = started?.promptId; read = () => imageEdit.getJob(env, promptId);
      // The picture editor takes ONE picture to take from. Everyone after the first was left out — drawn from the words alone, a
      // stranger. So each further person gets a pass of their own: the picture as it now is, changed only in who that person is.
      const rest = people.filter(person => person.pictures.length && !shown.slice(0, 2).includes(person.pictures[0]));
      if (rest.length) { if (!ID.test(promptId || '')) throw fail(502, 'The picture could not be started.'); mark(job, promptId);
        const first = await wait(read, null, job.controller.signal, 15 * 60000), at = fileIndex(first, /\.(png|jpe?g|webp)$/i); if (at < 0) throw fail(409, 'The engine finished without a picture.'); current = { promptId, index: at }; step(lead ? 'person:' + lead.name : 'made', current); }
      for (const person of rest) {
        const now = { ...item(current), size }, named = /^[A-Za-z][A-Za-z0-9 .'-]{0,60}$/.test(person.name) ? person.name : 'the other person', heads = onePlace ? await headsIn(current) : null;
        let pass = withCleanSkin(`This picture was just made with these words: ${prompt}\n\nNow keep the picture exactly as it is: the place, the light, the framing, every pose, all clothes and everyone else in it. Change only the face and hair of ${named}${person.wear ? ` (the one who wears ${person.wear.replace(/[.\s]+$/, '')})` : ''}: ${named} is the person in the second picture - the same face, the same hair (its length, its cut, its colour), the same build.`);
        // Put in, not patched: on a picture that so far holds only the people before them, this person comes in whole — body,
        // pose, clothes and face from their own picture — and everyone already there stays exactly as they are.
        if (onePlace) pass = withCleanSkin(`This picture was made with these words: ${prompt}\n\nSo far only some of the people are in it. Keep the picture exactly as it is: the place, the light, the framing, and everyone already in it — their faces, hair, poses and clothes. Now put in ${named}${person.wear ? ` (who wears ${person.wear.replace(/[.\s]+$/, '')})` : ''} where and as the words say: ${named} is the person in the second picture — the same face, the same hair. Nobody else is added.`);
        const helped = KOREAN.test(pass) && typeof editAssist === 'function' ? await editAssist(env, { engine: editEngine, operation: 'modify', replacementPrompt: pass }) : null;
        const began = (await imageEdit.generate(env, { sourceId: await forEdit(live(), now), operation: 'modify', engine: editEngine, maskDataUrl: 'data:image/png;base64,' + canvasWhitePng(size[0], size[1]).toString('base64'),
          ...await (async () => { const face = await faceFrom(person); return { referenceSourceId: face.id, ...(face.more?.length ? { moreReferenceSourceIds: face.more } : {}), replacementPrompt: pass + turnedSaid(person, face.row) + picturesSaid(person, face) + backSaid(person) + KEPT_CLEAN }; })(), ...(helped?.preparedId ? { preparedId: helped.preparedId } : {}) }))?.job?.promptId;
        if (!ID.test(began || '')) throw fail(502, 'The picture could not be started.'); mark(job, began);
        const part = await wait(() => imageEdit.getJob(env, began), null, job.controller.signal, 15 * 60000), at = fileIndex(part, /\.(png|jpe?g|webp)$/i); if (at < 0) throw fail(409, 'The engine finished without a picture.');
        const after = { promptId: began, index: at }; current = heads?.length ? await settle(current, after, heads, 'keep').catch(() => after) : after; step('person:' + person.name, current); }
    } else {
      const [width, height] = CANVAS_RATIOS[node.ratio] || CANVAS_RATIOS['16:9'];
      const started = await imageGenerate(env, { settings: { recipeId: node.recipeId || CANVAS_IMAGE_RECIPE, prompt: words, width, height, generation: { seed: seed() } }, name: 'Canvas · ' + (node.title || 'Picture'), ...binding(board) });
      promptId = started?.prompt_id || started?.job?.promptId; read = () => imageJob(env, promptId);
    }
    let index, fileId = null;
    if (current) { if (current.fileId) fileId = current.fileId; else { promptId = current.promptId; index = current.index; } }
    else { if (!ID.test(promptId || '')) throw fail(502, 'The picture could not be started.'); mark(job, promptId);
      const done = await wait(read, null, job.controller.signal, 15 * 60000); index = fileIndex(done, /\.(png|jpe?g|webp)$/i); if (index < 0) throw fail(409, 'The engine finished without a picture.');
      { const lead = shown[1] ? people.find(person => person.pictures[0] === shown[1]) : null; step(lead && people.length === 1 ? 'person:' + lead.name : lead ? 'person:' + lead.name : 'made', { promptId, index });
        // Put into a picture that already holds someone else (Leo into the shot of Minjun on the sofa), the whole picture is drawn
        // again and that other person's face came back changed. So the heads already there that are not the person put in are
        // set back as they were; a head of the person put in (moving on in a later shot) is drawn anew.
        if (lead?.characterId && people.length === 1 && shown[0] && typeof faceScoreImages === 'function') try {
          const was = shown[0].assetId ? await readAsset(shown[0].assetId) : await bytesOf(board, shown[0]), sharp = (await import('sharp')).default;
          if (Buffer.isBuffer(was)) { const meta = await sharp(was).metadata(), heads = (await headsIn({ buffer: was })) || [];
            const crops = []; for (const [n, head] of heads.entries()) { const left = Math.max(0, Math.round(head.x)), top = Math.max(0, Math.round(head.y)), width = Math.min(meta.width - left, Math.round(head.w)), height = Math.min(meta.height - top, Math.round(head.h)); if (width > 16 && height > 16) crops.push({ id: 'h' + n, head, buffer: await sharp(was).extract({ left, top, width, height }).png().toBuffer() }); }
            const scored = crops.length ? new Map(((await faceScoreImages(lead.characterId, crops.map(({ id, buffer }) => ({ id, buffer }))))?.items || []).map(row => [row.id, row])) : new Map();
            const others = crops.filter(crop => !(scored.get(crop.id)?.score >= 0.45)).map(crop => crop.head);
            if (others.length) { const kept = await settle({ buffer: was }, { promptId, index }, others, 'keep').catch(() => null); if (kept?.fileId) { current = kept; step('kept:others', kept); } } }
        } catch (error) { if (job.controller.signal.aborted) throw error; } } }
    if (current?.fileId && !fileId) fileId = current.fileId;
    const at_ = () => fileId ? { fileId } : { promptId, index };
    // A picture of two: each face is found and held against its character. One that is not that person is put right where it
    // is — the editor is given only that part of the picture, so the face it works on is large — and held against it again.
    const two = people.filter(person => person.characterId && person.pictures.length && !person.back); let face = null; // (one seen from behind has no face to hold)
    if (people.length === 2 && two.length === 2 && typeof faceScoreImages === 'function' && typeof readOutput === 'function') try {
      const sets = await Promise.all(two.map(person => anglesOf(person.characterId))), angleFor = (at, spot) => sets[at]?.pictures?.length && Math.abs(spot?.turn ?? 0) >= ANGLE_FROM ? nearestAngle(sets[at].pictures, spot.turn) : null;
      const look = async () => { const bytes = await bytesOf(live(), item(at_())).catch(() => null); if (!Buffer.isBuffer(bytes)) return null;
        const found = await placeTwo(bytes, two.map(person => person.characterId), faceScoreImages, sidesTold(prompt, two.map(person => person.name)));
        if (found) for (const [at, spot] of found.people.entries()) { const row = angleFor(at, spot); if (!row) continue;
          const scored = await faceScoreImages(two[at].characterId, [{ id: 'turned', buffer: await cutBox(bytes, spot.box) }], { anchor: await readFile(join(angleFolder(two[at].characterId), row.file)) }).catch(() => null), item = scored?.items?.[0];
          if (item?.status === 'ready' && Number.isFinite(item.score)) Object.assign(spot, { front: spot.score, byAngle: Math.round(item.score * 100) / 100, score: turnedScore(item.score, spot.score), angle: row.target }); }
        return { bytes, found }; };
      let seen = await look(); const tried = [];
      const turns = [0, 0];
      for (let turn = 0; !quick && seen?.found && !seen.found.unsure && turn < 4; turn += 1) { const at = [0, 1].filter(one => !seen.found.people[one].far && !(seen.found.people[one].score >= OTHER_PERSON) && turns[one] < 2).sort((one, other) => (seen.found.people[one].score ?? -1) - (seen.found.people[other].score ?? -1))[0]; if (at === undefined) break; turns[at] += 1;
        const person = two[at], spot = seen.found.people[at], now = { ...item(at_()), size: [seen.found.size.width, seen.found.size.height] };
        const turned = angleFor(at, spot); tookFace(person, turned); const told = withCleanSkin(`In the marked part of the picture is ${named(person)}, on the ${spot.side}. Replace the face and the hair there with those of the person in the second picture${turned ? ', who is seen there with the head turned the same way' : ''}: ${named(person)} is exactly that person - the same face (its shape, eyes, brows, nose, mouth, jaw), the same hair (its length, its cut, its colour), the same age. Keep the size of the head (not larger), the turn of the head, where the eyes look, the expression, the body, the clothes and the light as they are, and everything outside the marked part exactly as it is.`);
        const next = (await imageEdit.generate(env, { sourceId: await forEdit(live(), now), operation: 'modify', engine: editEngine, maskDataUrl: 'data:image/png;base64,' + (await ovalMask(seen.found.size, spot.head || spot.box)).toString('base64'), referenceSourceId: turned ? await angleSource(board, person.characterId, sets[at], turned) : await faceSource(board, person), replacementPrompt: told }))?.job?.promptId;
        if (!ID.test(next || '')) break; mark(job, next);
        const part = await wait(() => imageEdit.getJob(env, next), null, job.controller.signal, 15 * 60000), at2 = fileIndex(part, /\.(png|jpe?g|webp)$/i); if (at2 < 0) break;
        const before = seen.found.people.map(row => row.score), held = { promptId, index, fileId };
        // Only the marked part is taken from the pass: the other face and everything else stay as they were, pixel for pixel.
        const drawn = await sizeBack(at_(), { promptId: next, index: at2 }, spot.head || spot.box, person).catch(() => ({ promptId: next, index: at2 }));
        if (!drawn) { tried.push({ name: person.name, before: before[at], after: null, kept: false, why: 'head drawn larger or smaller', promptId: next }); continue; }
        const merged = await settle(at_(), drawn, [{ x: spot.box.x, y: spot.box.y, w: spot.box.width, h: spot.box.height }], 'change').catch(() => drawn);
        if (merged.fileId) { fileId = merged.fileId; } else { fileId = null; promptId = next; index = at2; } const after = await look();
        // A pass that made the other face worse, or this one no better, is not kept.
        const better = Boolean(after?.found) && after.found.people[at].score > (before[at] ?? -1) && !((after.found.people[1 - at].score ?? 0) < (before[1 - at] ?? 0) - 0.08);
        tried.push({ name: person.name, before: before[at], after: after?.found?.people[at].score ?? null, other: [before[1 - at], after?.found?.people[1 - at].score ?? null], kept: better, promptId: next });
        if (!better) { promptId = held.promptId; index = held.index; fileId = held.fileId; continue; } step('face:' + person.name, at_());
        seen = after; }
      if (seen?.found && !seen.found.unsure) { const sides = seen.found.people.map((row, at) => ({ name: two[at].name, side: row.side })), was = at_(), then = await detail(was, sides).catch(() => was);
        if (then !== was) { if (then.fileId) fileId = then.fileId; else { fileId = null; promptId = then.promptId; index = then.index; } step('detail', at_()); const again = await look(); if (again?.found) seen = again; } }
      if (!seen?.found) face = { score: null, faces: 2, error: seen ? 'The two faces could not be told apart in the picture.' : 'The picture could not be read.' };
      if (seen?.found) { const rows = seen.found.people.map((row, at) => ({ name: two[at].name, side: row.side, score: row.score, ...(row.far ? { far: true } : {}), ...(Number.isFinite(row.angle) ? { angle: row.angle, front: row.front, byAngle: row.byAngle } : {}) })), known = rows.map(row => row.score).filter(Number.isFinite); face = { score: known.length === 2 ? Math.min(...known) : null, faces: 2, people: rows, ...(seen.found.swapped ? { swapped: true } : {}), ...(seen.found.unsure ? { unsure: true } : {}), ...(tried.length ? { tried } : {}) }; }
    } catch (error) { if (job.controller.signal.aborted) throw error; face = { score: null, faces: 2, error: String(error?.message || error).slice(0, 200) }; }
    // A picture of one: their face is held against them too, and put right where it is when it has drifted — as for two. (Minjun
    // sitting alone, looking down at a mandarin, came out 0.51–0.63 four times over: a picture of one had no face pass, and making the
    // whole picture again only drew another stranger.)
    let oneMeasure = null, oneScore = null;
    if (people.length === 1 && two.length === 1 && typeof faceScoreImages === 'function' && typeof readOutput === 'function') try {
      const person = two[0], measure = async () => { const bytes = await bytesOf(live(), item(at_())).catch(() => null); if (!Buffer.isBuffer(bytes)) return null;
        const row = (await faceScoreImages(person.characterId, [{ id: 'one', buffer: bytes }]))?.items?.[0], found = facesOf(row?.faces).sort((a, b) => b.w * b.h - a.w * a.h)[0], meta = await (await import('sharp')).default(bytes).metadata();
        // (With another face in the picture — Minjun on the sofa — theirs is found among them: the largest face was his, and Leo's
        // own face was never put right, 0.34.)
        const head = (node.heads || []).find(one => one?.name === person.name && Array.isArray(one.box)), side = head ? (head.box[0] + head.box[2] / 2 < 0.5 ? 'left' : 'right') : null;
        if (row?.status === 'multiple-faces' || (row?.faceCount || 0) > 1) { const one = await placeOne(bytes, person.characterId, faceScoreImages, side).catch(() => null); return one && Number.isFinite(one.score) ? { score: one.score, box: one.head || one.box, size: one.size, ...(one.far ? { far: true } : {}) } : null; }
        if (row?.status !== 'ready' || !Number.isFinite(row.score) || !found) return null; const box = { x: Math.max(0, Math.round(found.x - found.w * 0.55)), y: Math.max(0, Math.round(found.y - found.h * 0.95)) };
        box.width = Math.min(meta.width - box.x, Math.round(found.w * 2.1)); box.height = Math.min(meta.height - box.y, Math.round(found.h * 2.5)); return { score: row.score, box, size: { width: meta.width, height: meta.height }, ...(found.h / meta.height < FAR_FACE ? { far: true } : {}) }; };
      let seen = await measure(); oneMeasure = measure;
      for (let pass = 0; !quick && seen && !seen.far && seen.score < OTHER_PERSON && pass < 2; pass += 1) { const held = { promptId, index, fileId }, now = { ...item(at_()), size: [seen.size.width, seen.size.height] }; tookFace(person, null);
        const told = withCleanSkin(`In the marked part of the picture is ${named(person)}. Replace the face and the hair there with those of the person in the second picture: ${named(person)} is exactly that person — the same face (its shape, eyes, brows, nose, mouth and jaw), the same hair. Keep the head's turn and tilt, where the eyes look, the expression and the light exactly as they are in the marked part, and the head exactly as large as it is there (not larger).`) + KEPT_CLEAN;
        const next = (await imageEdit.generate(env, { sourceId: await forEdit(live(), now), operation: 'modify', engine: editEngine, maskDataUrl: 'data:image/png;base64,' + (await ovalMask(seen.size, seen.box)).toString('base64'), referenceSourceId: await faceSource(board, person), replacementPrompt: told }))?.job?.promptId;
        if (!ID.test(next || '')) break; mark(job, next);
        const part = await wait(() => imageEdit.getJob(env, next), null, job.controller.signal, 15 * 60000), at2 = fileIndex(part, /\.(png|jpe?g|webp)$/i); if (at2 < 0) break;
        const drawn = await sizeBack(at_(), { promptId: next, index: at2 }, seen.box, person).catch(() => ({ promptId: next, index: at2 })); if (!drawn) continue;
        const merged = await settle(at_(), drawn, [{ x: seen.box.x, y: seen.box.y, w: seen.box.width, h: seen.box.height }], 'change').catch(() => drawn);
        if (merged.fileId) { fileId = merged.fileId; } else { fileId = null; promptId = next; index = at2; } const after = await measure();
        if (!(after && after.score > seen.score)) { promptId = held.promptId; index = held.index; fileId = held.fileId; continue; } step('face:' + person.name, at_()); seen = after; }
      oneScore = seen?.score ?? null;
    } catch (error) { if (job.controller.signal.aborted) throw error; }
    if (!(people.length === 2 && two.length === 2) && people.filter(person => person.characterId).length === 1) { const was = at_(), then = await detail(was).catch(() => was); if (then !== was && then.fileId) { const kept = { promptId, index, fileId }; fileId = then.fileId;
      // (The detail pass drew the face again and took it further from them — 0.6 after the face pass, 0.43 after detail: a detail that
      // makes the face less like them is not kept.)
      const after = oneMeasure && Number.isFinite(oneScore) ? await oneMeasure().catch(() => null) : null; if (after && after.score < oneScore - 0.03) { promptId = kept.promptId; index = kept.index; fileId = kept.fileId; } else step('detail', at_()); } }
    // The things wired in, each put right once everyone is in: only the thing changes; every head (with its hair and neck) is taken
    // back from before, pixel for pixel, so the faces just held to their characters stay as they are.
    const thingsDone = [];
    for (const thing of things) { try { const size = await sizeOf(board, shown[0]); if (!size) break; const was = at_(), heads = await headsIn(was), wired = board.wires.filter(wire => wire.to === node.id).map(wire => board.nodes.find(row => row.id === wire.from)).find(row => row?.kind === 'image' && canvasMedia(board, row)?.key === thing.key);
        const called = /^[\x20-\x7e]+$/.test(wired?.title || '') ? wired.title : 'thing';
        const told = withCleanSkin(`This picture was made with these words: ${prompt}\n\nKeep the picture exactly as it is: the place, the light, the framing, every person — their faces, hair, poses, hands and clothes. Change only the ${called === 'thing' ? 'object from the second picture' : called}: make it exactly the one in the second picture — the same size against the people, the same colour, shape and material — held where and as the words say. Nothing else changes.`);
        const began = (await imageEdit.generate(env, { sourceId: await forEdit(live(), { ...item(was), size }), operation: 'modify', engine: editEngine, maskDataUrl: 'data:image/png;base64,' + canvasWhitePng(size[0], size[1]).toString('base64'), referenceSourceId: await forEdit(board, thing), replacementPrompt: told }))?.job?.promptId;
        if (!ID.test(began || '')) break; mark(job, began);
        const part = await wait(() => imageEdit.getJob(env, began), null, job.controller.signal, 15 * 60000), at = fileIndex(part, /\.(png|jpe?g|webp)$/i); if (at < 0) break;
        const after = { promptId: began, index: at }, merged = heads?.length ? await settle(was, after, heads, 'keep').catch(() => after) : after;
        if (merged.fileId) fileId = merged.fileId; else { fileId = null; promptId = merged.promptId; index = merged.index; } thingsDone.push(called); step('thing:' + (String(wired?.title || '').trim().slice(0, 40) || called), at_()); }
      catch (error) { if (job.controller.signal.aborted) throw error; break; } }
    return { kind: 'image', ...(fileId ? { fileId } : { promptId, index }), ...(face ? { face } : {}), ...(drawn.length ? { drawnFrom: drawn } : {}), ...(joins.length ? { joins } : {}), ...(sized.length ? { sized } : {}), ...(detailed.length ? { detailed } : {}), ...(thingsDone.length ? { things: thingsDone } : {}), ...(steps.length > 1 ? { steps: steps.map(({ key, ...row }) => row) } : {}) };
  }
  // A joining card: the videos wired into it, in the order they were wired, become one video; the sounds wired into it
  // lie under the whole — music quietly, a voice at its own level. The result is a file of the canvas.
  async function joinVideo(board, request, job) {
    if (!request.videos.length) throw fail(409, 'Wire the videos to join into this card, in the order they should play.');
    if (Object.keys(board.files).length >= LIMITS.files) throw fail(409, 'This canvas holds too many files.');
    const bytes = item => item.assetId ? (readAsset ? readAsset(item.assetId) : Promise.reject(fail(409, 'A library item wired into this card cannot be read.'))) : bytesOf(board, item);
    const work = join(fileRoot, 'join-' + randomUUID()), folder = join(fileRoot, board.id), fileId = randomUUID(); await mkdir(work, { recursive: true });
    // Videos that were cut to a song are joined on the song's clock: each fills the time until the next one begins, and the song
    // itself — the music card wired into this card — is the soundtrack. (`timed` is told by canvasRequest: where each wired video sits.)
    // A joining card that has its own place in the song is one cut made of pieces: the pieces play one after the other with their
    // seams closed (see seamLengths), silent — the song is laid under the whole by the card that joins the cuts.
    const pieces = Number.isFinite(request.node.at);
    const music = request.sounds.find(sound => sound.music && !sound.recorded), timed = !pieces && music && request.timed?.length === request.videos.length && request.timed.every(Number.isFinite) ? request.timed : null;
    try { const clips = [], beds = [];
      if (timed) { const order = request.videos.map((item, index) => ({ item, at: timed[index], seconds: request.lengths[index], skip: request.leads?.[index] || 0 })).sort((a, b) => a.at - b.at), paths = [];
        for (const [index, row] of order.entries()) { job.controller.signal.throwIfAborted(); const path = join(work, `clip${index}.mp4`); await writeFile(path, await bytes(row.item)); paths.push(path); }
        const songPath = join(work, 'song'); await writeFile(songPath, await bytes(music)); ffmpegPath ??= (await import('ffmpeg-static')).default;
        const length = (await probeClip(ffmpegPath, songPath, { signal: job.controller.signal })).seconds || 0;
        const slots = order.map((row, index) => Math.max(0.2, Math.round(((order[index + 1] ? order[index + 1].at : Math.min(length || Infinity, row.at + row.seconds)) - row.at) * 1000) / 1000));
        // A clip "cut to its line" plays from just before its line to just after it: a video is always made a little longer than
      // its line, and five such clips in a row said five lines in twice the time one shot took for them - an exchange with air in it.
      // (What the card itself says to skip or keep is left as it is.)
      if (!pieces) { request.leads = [...(request.leads || [])]; request.keeps = [...(request.keeps || [])];
        for (const [index, path] of clips.entries()) { if (request.tights?.[index] !== true || !request.spoken?.[index]?.length) continue;
          const info = await probeClip(ffmpegPath, path, { signal: job.controller.signal }), fps = info.fps >= 1 && info.fps <= 120 ? info.fps : 24, span = await speechSpan(ffmpegPath, path, { from: 0, seconds: info.seconds, signal: job.controller.signal });
          if (!(request.leads[index] > 0)) request.leads[index] = Math.round(Math.max(0, span.start - 0.35) * fps);
          if (!(request.keeps[index] > 0)) request.keeps[index] = Math.round(Math.max(1, Math.min(info.seconds, span.end + 0.45) - request.leads[index] / fps) * 100) / 100; } }
      const output = join(work, 'joined.mp4'), made = await joinClips({ ffmpegPath, clips: paths, song: { path: songPath, from: order[0].at, slots, skips: order.map(row => row.skip) }, output, signal: job.controller.signal }).catch(error => { throw error?.name === 'AbortError' ? fail(499, 'Stopped.', 'canvas_stopped') : error; });
        // The title of the song as an effect in the opening, and its lines along the bottom, when the card asks for them.
        const begins = order[0].at, sungLines = request.node.subtitled === true ? (board.songs?.[music.cardId]?.lines || []).map(line => ({ from: line.from - begins, to: line.to - begins, text: line.text })).filter(line => line.to > 0.2 && line.from < made.seconds) : [];
        const named = request.node.titled === true ? words(request.node.title || board.nodes.find(row => row.id === music.cardId)?.title || '', 60).trim() : '';
        const laid = (named || sungLines.length) && await layOver({ ffmpegPath, work, input: 'joined.mp4', output: 'laid.mp4', font: CANVAS_TITLE_FONT, signal: job.controller.signal, width: made.width, height: made.height, fps: 24, seconds: made.seconds, title: named, lines: sungLines }).catch(error => { throw error?.name === 'AbortError' ? fail(499, 'Stopped.', 'canvas_stopped') : error; });
        const done = laid ? join(work, 'laid.mp4') : output, size = Number((await stat(done)).size); await mkdir(folder, { recursive: true }); await rename(done, join(folder, fileId + '.mp4'));
        await update(board.id, next => { next.files[fileId] = { mime: 'video/mp4', name: words((request.node.title || 'Music video') + '.mp4', 200), bytes: size, size: [made.width, made.height] }; });
        return { kind: 'video', fileId, seconds: made.seconds, clips: made.clips, toSong: true }; }
      for (const [index, item] of request.videos.entries()) { job.controller.signal.throwIfAborted(); const path = join(work, `clip${index}.mp4`); await writeFile(path, await bytes(item)); clips.push(path); }
      // A film whose sound is laid out (the joining card's "sound"): its beds and music are found by card, and placed by cut.
      const plan = !pieces && plain(request.node.sound) ? request.node.sound : null, mix = plan ? { levels: plan.levels, duck: plan.duck, seams: {}, beds: [] } : null;
      if (mix) { const order = request.clipIds || [], place = key => order.indexOf(key), media = async (cardId, name) => { const card = board.nodes.find(row => row.id === cardId), item = card && canvasMedia(board, card); if (!item) return null; const path = join(work, name); await writeFile(path, await bytes(item)); return path; };
        for (const [key, way] of Object.entries(plan.seams || {})) if (place(key) > 0) mix.seams[place(key)] = way;
        for (const [index, bed] of (plan.beds || []).entries()) { const from = place(bed.from), to = place(bed.to), path = from >= 0 && to >= from ? await media(bed.cardId, `air${index}`) : null;
          // Brought to the film's loudness first, then set at the air's level: a sound card comes from its model far quieter than a video's
          // own sound (rain at -31 LUFS against clips at -14), and at the same level it was not heard at all.
          if (path) { ffmpegPath ??= (await import('ffmpeg-static')).default; const lufs = await loudness(ffmpegPath, path, { signal: job.controller.signal }); mix.beds.push({ path, from, to, ...(Number.isFinite(lufs) ? { gain: Math.round(Math.max(-20, Math.min(30, SOUND_LOUDNESS - lufs)) * 10) / 10 } : {}) }); } }
        if (plan.music && place(plan.music.from) >= 0 && place(plan.music.to) >= place(plan.music.from)) { const path = await media(plan.music.cardId, 'music'); if (path) mix.music = { ...plan.music, path, from: place(plan.music.from), to: place(plan.music.to) }; } }
      for (const [index, item] of (pieces || mix ? [] : request.sounds.filter(sound => !sound.recorded)).entries()) { const path = join(work, `bed${index}`); await writeFile(path, await bytes(item)); beds.push({ path, gain: item.music ? 0.3 : 1 }); }
      ffmpegPath ??= (await import('ffmpeg-static')).default;
      // A clip "cut to its line" plays from just before its line to just after it: a video is always made a little longer than
      // its line, and five such clips in a row said five lines in twice the time one shot took for them - an exchange with air in it.
      // (What the card itself says to skip or keep is left as it is.)
      if (!pieces) { request.leads = [...(request.leads || [])]; request.keeps = [...(request.keeps || [])];
        for (const [index, path] of clips.entries()) { if (request.tights?.[index] !== true || !request.spoken?.[index]?.length) continue;
          const info = await probeClip(ffmpegPath, path, { signal: job.controller.signal }), fps = info.fps >= 1 && info.fps <= 120 ? info.fps : 24, span = await speechSpan(ffmpegPath, path, { from: 0, seconds: info.seconds, signal: job.controller.signal });
          if (!(request.leads[index] > 0)) request.leads[index] = Math.round(Math.max(0, span.start - 0.35) * fps);
          if (!(request.keeps[index] > 0)) request.keeps[index] = Math.round(Math.max(1, Math.min(info.seconds, span.end + 0.45) - request.leads[index] / fps) * 100) / 100; } }
      // A made clip whose first frame is a blend of two pictures (see blendedStart) begins one frame later — unless how many
      // frames it skips was said on its card. (It showed as the first picture of a joined film, and as its thumbnail.)
      if (!pieces) { request.leads = [...(request.leads || [])];
        for (const [index, path] of clips.entries()) { const card = board.nodes.find(row => row.id === request.clipIds?.[index]); if (!card || Number.isInteger(card.skip) || (request.leads[index] || 0) > 0 || !board.results?.[card.id]?.promptId) continue;
          if (await blendedStart(ffmpegPath, path, { signal: job.controller.signal })) request.leads[index] = 1; } }
      // Clips that speak are brought to one loudness (see levelGains).
      const gains = pieces ? [] : levelGains(await Promise.all(clips.map((path, index) => request.spoken?.[index]?.length && request.mutes?.[index] !== true ? clipLevel(ffmpegPath, path, { signal: job.controller.signal }) : null)), clips.map((_, index) => Boolean(request.spoken?.[index]?.length)));
      // A clip made to carry on from the clip before it is brought to that clip's colours (see toneMatch).
      // (It is held against the clip before a moment AFTER its start: its very first frames still have the colours of the frame it
      // was given, and only then settle into its own — matched on the first frame, the rest of the clip stayed off.)
      const tones = clips.map(() => null);
      if (!pieces) { let shown = null, last = null;
        for (const [index, path] of clips.entries()) { const info = await probeClip(ffmpegPath, path, { signal: job.controller.signal }), fps = info.fps >= 1 && info.fps <= 120 ? info.fps : 24, lead = Math.min((Number(request.leads?.[index]) || 0) / fps, Math.max(0, info.seconds - 0.2)), kept = Number(request.keeps?.[index]), ends = lead + (kept > 0 ? Math.min(info.seconds - lead, kept) : info.seconds - lead);
          // (A cut not carried on is brought part of the way across the cut: see cutMatch.)
          if (shown) { const first = await frameTone(ffmpegPath, path, Math.min(lead + 0.45, Math.max(lead, ends - 0.2)), { signal: job.controller.signal }); // (Not a cut drawn from people's pictures, nor the cut after one: such cuts are other views — a face close, then two people — and
          // their colours differ because what is in them differs. Brought to each other they changed colour: cuts four to six of a
          // scene went off though each was right by itself, 2026-12-02. Cuts that begin on pictures of one view are matched as before.)
          // (A clip also carries on when it begins on the very picture the clip before it ends on though no wire says so — a join
            // card, or a clip begun on a frame cut from the one before: left as it was after clips brought to the first one's
            // colours, it stepped back darker at the cut, 2026-12-06. And a clip carried on is eased into its colours over its
            // first moment: see joinClips.)
            const carried = request.carries?.[index] || await samePicture(ffmpegPath, last.path, last.at, path, lead, { signal: job.controller.signal });
            tones[index] = carried ? toneMatch(shown, first) : request.drawns?.[index] || request.drawns?.[index - 1] ? null : cutMatch(shown, first);
            // (Eased from what takes its very first frame — the same picture as the last one shown — to that picture's colours:
            // eased from the correction of the clip before, or from none, the first frame still stepped darker by 1.2 to 1.4.)
            if (carried && tones[index]) { const begin = toneMatch(shown, await frameTone(ffmpegPath, path, lead, { signal: job.controller.signal })); if (begin) tones[index].from = begin; } }
          shown = toned(await frameTone(ffmpegPath, path, Math.max(0, ends - 0.12), { signal: job.controller.signal }), tones[index]); last = { path, at: Math.max(0, ends - 0.12) }; }
 }
      const output = join(work, 'joined.mp4'), made = await joinClips({ ffmpegPath, clips, beds, output, gains, tones, seams: pieces, skips: pieces ? [] : request.leads || [], moves: pieces ? [] : request.moves || [], mutes: pieces ? [] : request.mutes || [], keeps: pieces ? [] : request.keeps || [], mix, talks: clips.map((_, index) => Boolean(request.spoken?.[index]?.length) && request.mutes?.[index] !== true), signal: job.controller.signal }).catch(error => { throw error?.name === 'AbortError' ? fail(499, 'Stopped.', 'canvas_stopped') : error; });
      // The lines said in the joined videos along the bottom, when the card asks for them (a join with no song to follow).
      let done = output;
      if (!pieces && request.node.subtitled === true && (request.spoken || []).some(lines => lines?.length)) {
        const clocks = []; let offset = 0;
        for (const [index, path] of clips.entries()) { const info = await probeClip(ffmpegPath, path, { signal: job.controller.signal }), fps = info.fps >= 1 && info.fps <= 120 ? info.fps : 24, lead = Math.min((Number(request.leads?.[index]) || 0) / fps, Math.max(0, info.seconds - 0.2)), kept = Number(request.keeps?.[index]), seconds = kept > 0 ? Math.min(info.seconds - lead, kept) : info.seconds - lead, lines = request.spoken?.[index] || [];   // a clip of which only its first seconds are used moves every line after it earlier
          clocks.push({ offset, lines, ...(lines.length ? await speechSpan(ffmpegPath, path, { from: lead, seconds, signal: job.controller.signal }) : { start: 0, end: seconds }) }); offset += seconds; }
        const lines = dialogueCaptions(clocks, { maxChars: Math.max(10, Math.floor(made.width * 0.9 / (Math.min(made.width, made.height) / 768 * 46 * 0.6))) }).filter(line => line.from < made.seconds);
        const laid = lines.length && await layOver({ ffmpegPath, work, input: 'joined.mp4', output: 'laid.mp4', font: CANVAS_TITLE_FONT, captionFont: CANVAS_CAPTION_FONT, signal: job.controller.signal, width: made.width, height: made.height, fps: 24, seconds: made.seconds, title: '', captions: lines, captionAt: request.node.captionAt }).catch(error => { throw error?.name === 'AbortError' ? fail(499, 'Stopped.', 'canvas_stopped') : error; });
        if (laid) done = join(work, 'laid.mp4'); }
      const size = Number((await stat(done)).size); await mkdir(folder, { recursive: true }); await rename(done, join(folder, fileId + '.mp4'));
      await update(board.id, next => { next.files[fileId] = { mime: 'video/mp4', name: words((request.node.title || 'Joined video') + '.mp4', 200), bytes: size, size: [made.width, made.height] }; });
      return { kind: 'video', fileId, seconds: made.seconds, clips: made.clips, ...(made.spans ? { spans: made.spans.map((span, index) => { const clip = board.nodes.find(row => row.id === request.clipIds?.[index]); return { id: request.clipIds?.[index] || '', ...span, keep: Number(clip?.keep) || 0, skip: Number.isInteger(clip?.skip) ? clip.skip : null }; }) } : {}), ...(plan ? { sound: plan } : {}), ...(tones.some(Boolean) ? { tones } : {}), ...(gains.some(value => Math.abs(value) >= 0.5) ? { gains } : {}) };
    } finally { await rm(work, { recursive: true, force: true }).catch(() => {}); }
  }
  // Motion: the one wired picture gives the person, the place and the clothes; the one wired video gives only the movement.
  // The same owner as Create › Motion makes it (framing, the reference face blurred, SCAIL-2), then the card holds the result.
  async function motionVideo(board, request, job) {
    if (!motion) throw fail(503, 'Motion is not available in this app.');
    if (request.pictures.length !== 1 || request.videos.length !== 1) throw fail(409, 'Wire exactly one picture (whose person moves) and one video (the movement to follow) into this card.');
    const env = board.environmentId, node = request.node, [width, height] = CANVAS_RATIOS[node.ratio] || CANVAS_RATIOS['9:16'] || CANVAS_RATIOS['16:9'];
    const [baseSourceId, referenceSourceId] = await Promise.all([forVideo(board, request.pictures[0]), forVideo(board, request.videos[0])]);
    const scale = Math.min(1, 1120 / Math.max(width, height)), size = value => Math.max(256, Math.round(value * scale / 32) * 32);
    // Swap keeps the video's stage and music and replaces only its person; SCAIL-2 moves the picture's person in the picture's place.
    const swap = node.engine === 'swap', title = words(node.title || 'Motion', 80), requestId = 'canvas-' + randomUUID();
    const started = await motion.start(env, swap ? { engine: 'swap', baseSourceId, referenceSourceId, start: node.begin || 0, seconds: Math.max(2, Math.min(60, node.seconds || 5)), title, requestId, ...(node.pace === 'fast' ? { options: { windowFrames: 124 } } : {}) }
      : { baseSourceId, referenceSourceId, start: node.begin || 0, seconds: Math.max(3.4, Math.min(30, node.seconds || 5)), width: size(width), height: size(height), quality: 'fast', title, requestId });
    let state = started;
    const read = async () => { state = await motion.job(env, started.id); return { status: state.status === 'done' ? 'complete' : state.status === 'failed' ? 'failed' : state.status === 'stopped' ? 'canceled' : 'running', error: state.error }; };
    await wait(read, { status: 'running' }, job.controller.signal, (swap ? 90 : 20) * 60 * 1000, () => motion.stop(env, started.id).catch(() => {}));
    const bytes = await motion.file(env, started.id), folder = join(fileRoot, board.id), fileId = randomUUID();
    await mkdir(folder, { recursive: true }); await writeFile(join(folder, fileId + '.mp4'), bytes, { flag: 'wx', mode: 0o600 });
    await update(board.id, next => { next.files[fileId] = { mime: 'video/mp4', name: words((node.title || 'Motion') + '.mp4', 200), bytes: bytes.length, size: [state.width, state.height] }; });
    return { kind: 'video', fileId, seconds: state.result?.seconds || null, motionJobId: started.id, ...(state.result?.assetId ? { motionAssetId: state.result.assetId } : {}) };
  }
  // Free RAM before a video model is loaded (GB), and a restart of ComfyUI when it is short of CANVAS_VIDEO_RAM_GB.
  // A freshly started ComfyUI had 41.7–44.4GB free on a 61.6GB PC; the video model needs about 36GB (its text encoder and model)
  // while it loads, and at 30GB a ComfyUI that had drawn pictures for an hour crashed loading it. After pictures or sounds were made
  // there, it is restarted whatever the RAM says.
  const CANVAS_VIDEO_RAM_GB = 40;
  // Environments whose ComfyUI has run a picture or sound model since its last video: the video model is loaded only after a restart.
  const OTHER_MODELS = new Set();
  // Environments whose last video finished as it should: its model is still loaded there. (Emptied when the app starts: what ComfyUI
  // holds then is not known.)
  const VIDEO_KEPT = new Set();
  // What the GPU did while the video sampled: middle values of busy %, power (W) and core clock, and the most VRAM used. A slow take
  // at full busy but a fraction of its power was waiting on memory, not computing.
  function gpuOf(rows) { if (!rows.length) return null; const mid = key => { const values = rows.map(row => row[key]).filter(Number.isFinite).sort((a, b) => a - b); return values.length ? values[values.length >> 1] : null; };
    const used = rows.map(row => row.memoryUsedBytes).filter(Number.isFinite);
    return { samples: rows.length, busy: mid('usagePercent'), powerW: mid('powerW'), smClockMHz: mid('smClockMHz'), tempC: mid('temperatureC'), vramMaxGB: used.length ? Math.round(Math.max(...used) / 2 ** 30 * 10) / 10 : null }; }
  async function roomForVideo(env) { if (typeof memoryOf !== 'function') return null;
    const gb = value => Number.isFinite(value) ? Math.round(value / 2 ** 30 * 10) / 10 : null, before = gb((await memoryOf(env).catch(() => null))?.ramFree);
    const other = OTHER_MODELS.has(env), seen = before === null ? {} : { ramFreeGB: before }, also = other ? { afterOtherModels: true } : {};
    if ((before === null || before >= CANVAS_VIDEO_RAM_GB) && !other || typeof restartComfy !== 'function') return before === null && !other ? null : { ...seen, ...also };
    const tried = await Promise.resolve(restartComfy(env)).catch(error => ({ restarted: false, reason: 'restart failed: ' + String(error?.message || error).slice(0, 160) }));
    const restarted = tried === true || tried?.restarted === true, why = restarted ? null : (typeof tried?.reason === 'string' ? tried.reason : 'restart not done');
    const after = restarted ? gb((await memoryOf(env).catch(() => null))?.ramFree) : null;
    if (restarted) OTHER_MODELS.delete(env);
    return { ...seen, ...also, restarted, ...(why ? { notRestarted: why } : {}), ...(after !== null ? { ramFreeAfterGB: after } : {}) }; }
  async function makeVideo(board, request, job) {
    if (request.node.mode === 'join') return joinVideo(board, request, job);
    if (request.node.mode === 'motion') return motionVideo(board, request, job);
    const env = board.environmentId, { node, prompt: written, words: own = written, pictures, videos, people } = request, prompt = canvasHeardKorean(written), [width, height] = CANVAS_VIDEO_RATIOS[node.ratio] || CANVAS_VIDEO_RATIOS['16:9']; let { sounds } = request;
    // A character with a voice of their own speaks with it: when the video has a line and no voice was wired in, theirs is taken.
    // With several people on the card, each one who has a line speaks with their own: the lines are read for who says them.
    const said = people.length > 1 ? lineSpeakers(own, people.map(person => person.name)) : [], order = [...new Set(said)].slice(0, 3), tags = said.map(who => Math.max(1, order.indexOf(who) + 1)), voices = [];
    if (!sounds.some(item => !item.music) && spokenLines(own).length) { if (order.length) { for (const [index, who] of order.entries()) { const kept = await ownVoice(people[who].characterId); if (kept) { sounds = [...sounds, { kind: 'audio', key: `own:${people[who].characterId}:${kept.stamp}`, ownVoice: kept, music: false }]; voices.push({ name: people[who].name, speaker: index + 1 }); } } }
      else for (const characterId of request.castIds || []) { const kept = await ownVoice(characterId); if (kept) { sounds = [...sounds, { kind: 'audio', key: `own:${characterId}:${kept.stamp}`, ownVoice: kept, music: false }]; break; } } }
    const talk = () => speechRule(own, { speakers: order.length || 1 });
    // A music card wired into a video is the song the video is cut to, not a voice. When the person in it sings, the video is made
    // on that very stretch of the song (a fixed soundtrack from its first frame), so the mouth follows the real vocal.
    // (The stretch ends with the song: a last cut made a little longer than what is left of it is sung only as far as the song goes.)
    const song = sounds.find(item => item.music) || null, ends = song && node.sing === true ? (await measure(board.id, song.cardId, job.controller.signal).catch(() => null))?.seconds : null;
    const sung = song && node.sing === true && Number.isFinite(node.at) ? { from: node.at, to: Math.round(Math.min(node.at + (node.seconds || 5), ends || Infinity) * 100) / 100 } : null;
    // A video that sits in a song makes no sound of its own — the song is the sound of the whole. (A model asked for sound
    // gives a silent person something to say, and the mouth moves; that is how a singer "talked" before her song began.)
    // So does a video in which nobody speaks and whose own sound is left out when it is joined (a reaction shot): asked for
    // sound, the model gave a silent, startled face a few words of Chinese.
    const cut = Boolean(song && Number.isFinite(node.at)) || node.mute === true && !spokenLines(own).length;
    if (sung && sung.to - sung.from < 2) throw fail(409, 'This video sits at the very end of its song (or past it): there are not two seconds left to sing along to. Move it earlier in the song.');
    // A video that begins on one picture and takes nothing else from pictures, videos or a voice is that picture carried on:
    // it goes to the image-to-video model, whose first frame IS the picture (characters wired in are the people already in it).
    // The reference model takes a start picture only as a hint for its opening and may leave it at once for a view of its own —
    // three takes of one cut began close on the singer and went straight to a wide shot of the carriage.
    const catalog = await videoCatalog(env), carried = node.via !== 'reference' && node.start !== false && (node.via === 'image' ? pictures.length >= 1 : pictures.length === 1 || node.ends === true && pictures.length === 2) && !videos.length && !sounds.some(item => !item.music)
      && Boolean(catalog.recipes?.find(row => row.id === CANVAS_TEXT_VIDEO_RECIPE && row.available && row.modes?.includes('image')));
    const wired = pictures.length + people.length + videos.length > 0, recipeId = carried || !wired ? CANVAS_TEXT_VIDEO_RECIPE : CANVAS_VIDEO_RECIPE;
    const recipe = catalog.recipes?.find(row => row.id === recipeId);
    if (!recipe?.available) throw fail(409, recipe?.reason || 'The video model is not ready.');
    // What really went to the video model, for the card to show: the card's wires name three cards where seven pictures go in (a second
    // photograph of each person, their clothes picture, and that one cut to its upper part) — nobody could see the clothes went in
    // without their trousers (2026-12-04).
    let sent = null;
    const fps = recipe.defaults?.fps || 24, common = { ...clone(recipe.defaults || {}), recipeId, width, height, frames: filmShotFrames(node.seconds || 5, fps, recipe), seed: seed() }; let settings, began = null, lead = 0;
    // A video that sings begins a little before its place in the song and is cut into there: its first moments — a still face
    // beginning to move, a breath — fall before the cut, and the stretch of the song it is made on lasts as long as the video
    // itself, so the engine has nothing left to make up at its end. Made again, it begins at another moment: what the mouth does
    // follows from which stretch of the song the engine hears far more than from chance (ten takes of one cut, other seeds and
    // other sampling, moved the mouth the same way; another stretch did not), so another stretch is what gives another take.
    if (sung) { const want = Math.min(CANVAS_SUNG_LEADS[(board.results?.[node.id]?.again || 0) % CANVAS_SUNG_LEADS.length], Math.floor(node.at * fps + 1e-6));
      if (want > 0) try { common.frames = filmShotFrames((node.seconds || 5) + want / fps, fps, recipe); lead = want; } catch { /* already the longest video the model makes: no room to begin early */ }
      sung.from = Math.round((node.at - lead / fps) * 1000) / 1000; sung.to = Math.round(Math.min(sung.from + common.frames / fps, ends || Infinity, sung.from + 15) * 1000) / 1000; }
    if (carried) { const quick = CANVAS_CARRY_QUICK ? (recipe.samplingProfiles || []).find(row => row.id === CANVAS_CARRY_SAMPLING && row.available !== false) : null; began = pictures[0];
      settings = { ...common, mode: 'image', sourceId: await forVideoShaped(board, pictures[0], [width, height]), ...(quick ? { samplingProfileId: quick.id, steps: quick.steps } : {}),
        prompt: [nativeLines(prompt, tags), CARRIED, sung ? `${SUNG} ${HELD}` : cut ? QUIET : talk(), NO_CAPTIONS].filter(Boolean).join(' '), ...(recipe.audio ? { generateAudio: !cut } : {}) };
      // Held: the video also ENDS on the picture it began on. Told in words to stay where they are, a small far-away figure
      // still drifts — it slid up a breakwater without moving its legs; given the same picture to end on, it stands.
      if (node.hold === true && recipe.supportsLastFrame) settings.lastSourceId = settings.sourceId;
      // Ends on its second picture: a moment that HAPPENS — a door that opens, someone who comes in — is given where it begins and where it
      // ends, so the people it ends on are the ones in that picture, not faces the engine makes up on the way.
      else if (node.ends === true && pictures[1] && recipe.supportsLastFrame) settings.lastSourceId = await forVideoShaped(board, pictures[1], [width, height]);
    } else if (wired) {
      // Pictures first, then each character's pictures, in the order the prompt names them.
      const limit = recipe.maxReferenceImages || 9, scenes = pictures.slice(0, limit), cast = []; let room = limit - scenes.length;
      // (Several people: one picture each — three each, a back view among them, gave two men one face.)
      // Someone whose clothes are a picture of their own: what they wear comes from that picture, who they are from TWO of their pictures —
      // the face, and one more that is another photograph of them (seen from behind, or the whole body). Measured on 2026-12-04 on cuts
      // the engine knows too well (a man holding his phone up; two men bent over a phone), against the person's own pictures and by eye:
      // the face alone came out as someone else every time (0.33 to 0.45, eleven takes); the face cut closer three times over did too
      // (0.35); the face with the back view or the whole body came out as them at once, alone (0.64, 0.58) and two together (0.66 and
      // 0.66, 0.67 and 0.69), each on their own side, the frame and clothes as told. Two together with the face and the FRONT view were
      // lost (0.37, 0.38), though one alone held with it (0.55). Three each gave the faces back but swapped the two men, widened the
      // frame and changed the trousers. Why another photograph does what a second look at the face does not is not known.
      const wholeBody = /fullbody|bodyFront|bodyBack/i.test(String(node.view || ''));
      for (const person of people) {
        const outfit = person.outfitId && person.characterId && typeof characters === 'function' && room >= 2 ? (await characters('GET', '/characters/' + encodeURIComponent(person.characterId) + '/outfits/' + encodeURIComponent(person.outfitId)).catch(() => null))?.outfit : null;
        // (A clothes picture wired into the character card comes before a kept outfit named on it: a picture of the clothes alone, nobody in them.)
        const thing = room >= 2 ? (person.wears || [])[0] : null;
        const dress = thing ? { ...thing, thing: true, ...(wholeBody ? {} : { upper: true }) } : outfit?.assetId ? { kind: 'image', assetId: outfit.assetId, key: outfit.assetId, ...(wholeBody ? {} : { upper: true }) } : null;
        const other = dress ? ['back', 'fullbody', 'fullbodyBack', 'front', 'bodyFront'].map(view => person.pictures.find((item, at) => at > 0 && (item.view || 'front') === view)).find(Boolean) || person.pictures[1] : null;
        const take = (dress ? [person.pictures[0], other].filter(Boolean) : person.pictures.slice(0, people.length > 1 ? 1 : 3)).slice(0, Math.max(0, room - (dress ? 1 : 0)));
        if (take.length) { cast.push({ name: person.name, pictures: take, wear: person.wear, ...(dress ? { dress } : {}) }); room -= take.length + (dress ? 1 : 0); } }
      sent = { pictures: scenes.filter(item => !item.thing).length, things: scenes.filter(item => item.thing).length, people: cast.map(person => ({ name: person.name, views: person.pictures.map(item => item.view || 'front'), ...(person.dress ? { clothes: person.dress.upper ? 'upper' : 'whole' } : {}) })) };
      // (The model takes so many pictures and no more: what did not fit is said, not dropped without a word.)
      { const left = [...(pictures.length > scenes.length ? [{ pictures: pictures.length - scenes.length }] : []), ...people.filter(person => person.pictures?.length).map(person => { const got = cast.find(row => row.name === person.name); return !got ? { name: person.name, what: 'all' } : !got.dress && ((person.wears || []).length || person.outfitId) ? { name: person.name, what: 'clothes' } : null; }).filter(Boolean)]; if (left.length) sent.left = left; }
      const referenceSourceIds = []; for (const item of scenes) referenceSourceIds.push(await forVideo(board, item));
      for (const person of cast) { for (const item of person.pictures) referenceSourceIds.push(await forVideo(board, item)); if (person.dress) referenceSourceIds.push(await forOutfit(board, person.dress)); }
      const referenceVideoSourceIds = []; for (const item of videos.slice(0, 1)) referenceVideoSourceIds.push(await forVideo(board, item));
      sounds = sounds.filter(item => !item.music);
      // The voice a video speaks with is taken from how the reference sounds. A real recording gives a natural voice; a synthetic line gives a synthetic one.
      const referenceAudioSourceIds = []; for (const item of sounds.slice(0, voices.length || 1)) { if (item.recorded && typeof readVoicePreset !== 'function') throw fail(409, 'The recorded voice wired into this card cannot be read. Make a line on the voice card first.');
        referenceAudioSourceIds.push(item.ownVoice ? await once(`${item.key}:${env}`, async () => sourceId(await videoSource(env, { dataUrl: `data:${AUDIO_MIME[item.ownVoice.kind]};base64,` + (await readFile(item.ownVoice.path)).toString('base64'), mediaType: 'audio', name: `Character voice.${item.ownVoice.kind}` })))
        : item.voiceId && typeof readVoicePreset === 'function'
        ? await once(`recorded:${env}:${item.voiceId}`, async () => sourceId(await videoSource(env, { dataUrl: 'data:audio/wav;base64,' + (await readVoicePreset(item.voiceId)).toString('base64'), mediaType: 'audio', name: `Recorded voice ${item.voiceId}.wav` }))) : await forVideo(board, item)); }
      const start = node.start !== false && scenes.length > 0 && !scenes[0].thing && recipe.guideImageSupport?.available === true; if (start) began = scenes[0];
      settings = { ...common, mode: 'reference', prompt: canvasVideoPrompt(prompt, { pictures: scenes.length, things: scenes.filter(item => item.thing).length, people: cast.map(person => ({ name: person.name, pictures: person.pictures.length, wear: Boolean(person.wear), outfit: person.dress ? (person.dress.thing ? 'thing' : true) : false })), start, sides: node.sides, voice: referenceAudioSourceIds.length > 0, voices, tags, speech: sung ? SUNG : cut ? QUIET : talk() }),
        referenceSourceIds, referenceVideoSourceIds, referenceAudioSourceIds, generateAudio: !cut, ...(start ? { guideSourceId: referenceSourceIds[0] } : {}) };
    } else settings = { ...common, mode: 'text', prompt: [nativeLines(prompt, tags), sung ? SUNG : cut ? QUIET : talk(), NO_CAPTIONS].filter(Boolean).join(' '), ...(recipe.audio ? { generateAudio: !cut } : {}) };
    if (sung) { if (!recipe.supportsGuideAudio) throw fail(409, recipe.guideAudioSupport?.reason || 'This video model cannot follow a song. Singing along needs MiniMax H3 or FastH3 Omni.');
      settings.guideAudioSourceId = await once(`sung:${env}:${song.key}:${sung.from}:${sung.to}`, async () => sourceId(await videoSource(env, { ...(song.assetId ? { assetId: song.assetId } : await songUpload(board, song)), mediaType: 'audio', trimStart: sung.from, trimEnd: sung.to }))); }
    // A video is listened to when it is done. Words that are not the line the card asked for — or any words in a
    // video where nobody speaks — are a fault of the take, so it is taken once more; the better of the two is kept
    // and what was heard is told with it.
    const lines = spokenLines(own), listens = settings.generateAudio === true && typeof voice?.putSource === 'function' && !song, takes = [];
    // A video given a picture to begin on does not always begin on it: the engine sometimes makes another view of the
    // same thing, and what was checked in the picture then does not hold. So the first moment is held against the
    // picture, and a take that begins elsewhere is taken once more, like a take that says the wrong words.
    const laughing = canvasLaughs(own), faceLost = take => laughing ? [] : canvasFaceLost(take.held), spokeRight = take => !(take.speakers || []).some(row => row.ok === false) && !canvasMouthShut(take.said) && !faceLost(take).length, fine = take => (!take.sound || take.sound.ok) && !(take.off > START_OFF) && !(take.flicker > FLICKER) && spokeRight(take), why = take => [take.sound && !take.sound.ok ? 'words' : '', take.off > START_OFF ? 'start' : '', take.flicker > FLICKER ? 'flicker' : '', (take.speakers || []).some(row => row.ok === false) ? 'speaker' : '', canvasMouthShut(take.said) ? 'mouth' : '', faceLost(take).length ? 'face' : ''].filter(Boolean), rank = take => (take.off > START_OFF ? 0 : 10) + (take.flicker > FLICKER ? 0 : 5) + (spokeRight(take) ? 4 : 0) + soundScore(take.sound);
    // (What earlier videos of this kind took is read from what the board keeps, so the usual pace survives a restart.)
    for (const value of Object.values(board.results || {})) { const run = value?.engine; if (run?.perFrameStepMs > 0 && !run.slow) { const key = paceKey(run.model, run.profile), rows = VIDEO_PACE.get(key) || []; if (rows.length < 8 && !rows.includes(run.perFrameStepMs)) VIDEO_PACE.set(key, [...rows, run.perFrameStepMs]); } }
    let slowTried = false, againLost = '', memory = null, gpuSeen = [];
    for (let take = 0; take < CANVAS_VIDEO_TAKES; take += 1) {
      const model = settings.recipeId || recipeId, profile = settings.samplingProfileId || '', key = paceKey(model, profile), switched = Boolean(VIDEO_LAST_MODEL.get(env) && VIDEO_LAST_MODEL.get(env) !== model);
      // Another model ran last: what it left in the GPU is let go twice, a moment apart, before this one is loaded.
      // The same video model as the video before, and nothing else made in between: it is still loaded, and that is why little RAM is free
      // (8 GB after every video, 47 GB after a restart — every video of 2026-12-04 after the first restarted ComfyUI for it and loaded the
      // model anew, a minute and more each, and so did every take made again). Then nothing is let go and nothing restarted: the video
      // begins on the model that is there.
      const kept = VIDEO_LAST_MODEL.get(env) === model && !OTHER_MODELS.has(env) && VIDEO_KEPT.has(env);
      if (!kept && typeof releaseMemory === 'function') { await Promise.resolve(releaseMemory(env)).catch(() => {}); if (switched) { await delay(Math.min(3000, pollMs * 2)); await Promise.resolve(releaseMemory(env)).catch(() => {}); } }
      // Freed in-process, the RAM did not always come back: loading the video model then crashed ComfyUI (access violation,
      // 0xC0000005). With less free RAM than a video model needs, ComfyUI is restarted first; what was free is noted on the take.
      memory = kept ? { kept: true, ...(typeof memoryOf === 'function' ? await memoryOf(env).then(now => Number.isFinite(now?.ramFree) ? { ramFreeGB: Math.round(now.ramFree / 2 ** 30 * 10) / 10 } : {}, () => ({})) : {}) } : await roomForVideo(env); VIDEO_LAST_MODEL.set(env, model); VIDEO_KEPT.delete(env);
      let started; try { started = await videoGenerate(env, { settings: { ...settings, seed: take ? seed() : settings.seed }, ...binding(board) }); }
      catch (error) { if (takes.length && error?.code !== 'canvas_stopped') { againLost = error.message; break; } throw error; }
      const promptId = started?.prompt_id || started?.job?.promptId;
      if (!ID.test(promptId || '')) throw fail(502, 'The video could not be started.');
      mark(job, promptId);
      const usual = usualPace(key); let slow = false;
      const read = async () => { const now = await videoJob(env, promptId), active = now?.timings?.active, sampler = active && /Sampler/i.test(now.prompt?.[active.id]?.class_type || ''), steps = Number(now?.settings?.steps) || 0, frames = Number(now?.settings?.frames) || 0;
        if (sampler && typeof gpuNow === 'function' && gpuSeen.length < 400) { const gpu = (await gpuNow().catch(() => []))?.find(row => /nvidia/i.test(row?.name || '')) || null; if (gpu) gpuSeen.push(gpu); }
        if (usual && sampler && steps && frames && !slowTried) { const expected = usual * steps * frames; if (Date.now() - active.startedAt > Math.max(VIDEO_SLOW * expected, expected + 120000)) { slow = true; throw fail(503, 'The video ran far slower than usual.', 'canvas_video_slow'); } }
        return now; };
      let done;
      try { done = await wait(read, null, job.controller.signal, 45 * 60000, () => Promise.resolve(videoCancel?.(env, promptId)).catch(() => {})); }
      catch (error) {
        // A take made again that the engine could not finish (ComfyUI stopped under it) does not cost the take already made:
        // that one is kept, with what was wrong with it, and why it was not made better is told with it.
        if (!slow && takes.length && error?.code !== 'canvas_stopped') { againLost = error.message; break; }
        if (!slow) { if (memory && error && typeof error === 'object') error.memory = memory; throw error; }
        // Gone slow: stopped, the GPU let go, and the same take started once more (only once in a video).
        slowTried = true; await Promise.resolve(videoCancel?.(env, promptId)).catch(() => {}); await delay(Math.min(5000, pollMs * 3)); VIDEO_LAST_MODEL.delete(env);
        if (typeof releaseMemory === 'function') { await Promise.resolve(releaseMemory(env)).catch(() => {}); await delay(Math.min(5000, pollMs * 3)); await Promise.resolve(releaseMemory(env)).catch(() => {}); }
        take -= 1; continue; }
      // The engine can say it finished a moment before its video is listed (민준's angle video was written a second before the
      // canvas gave up on it): it is read again a few times before the take counts as failed.
      let index = fileIndex(done, /\.(mp4|webm|mov)$/i);
      for (let look = 0; index < 0 && look < 5 && !job.controller.signal.aborted; look += 1) { await delay(Math.max(1000, pollMs)); const again = await videoJob(env, promptId).catch(() => null); if (again) { done = again; index = fileIndex(done, /\.(mp4|webm|mov)$/i); } }
      // What ran and how fast, kept with the take: which model, how many steps, how long the sampler took a step.
      const sampled = Number(done?.timings?.phaseDurationsMs?.sampling) || 0, steps = Number(done?.settings?.steps) || 0, frames = Number(done?.settings?.frames) || 0;
      const perStep = sampled && steps ? sampled / steps : 0, perFrameStepMs = perStep && frames ? Math.round(perStep / frames * 1000) / 1000 : 0, wasSlow = Boolean(usual && perFrameStepMs > VIDEO_SLOW * usual);
      const gpu = gpuOf(gpuSeen); gpuSeen = []; VIDEO_KEPT.add(env);
      const engine = { ...(memory ? { memory } : {}), ...(gpu ? { gpu } : {}), model: done?.recipeId || model, profile: done?.settings?.samplingProfileId || profile, steps, frames, samplingSec: Math.round(sampled / 1000), perStepSec: Math.round(perStep / 100) / 10, perFrameStepMs, switched, ...(slowTried ? { slowRetried: true } : {}), ...(wasSlow ? { slow: true } : {}), ...((slowTried || wasSlow) && typeof dynamicVram === 'function' && dynamicVram(env) === true ? { dynamicVram: true } : {}) };
      // (A video gone slow with dynamic VRAM on: the 15 GB text encoder and the 21 GB video model were paged over PCIe at every step;
      // the launcher's "classic loading" mode, dynamic VRAM off, made the same 12-second video in under five minutes every time.)
      if (perFrameStepMs > 0 && !wasSlow) VIDEO_PACE.set(key, [...(VIDEO_PACE.get(key) || []), perFrameStepMs].slice(-8));
      if (index < 0) throw fail(409, 'The engine finished without a video.');
      const sound = listens ? await hear(board, { kind: 'video', promptId, index, key: `${promptId}:${index}` }, lines, job.controller.signal) : null;
      const off = began ? await beginsOff(board, { kind: 'video', promptId, index, key: `${promptId}:${index}` }, began, job.controller.signal) : null;
      // A take that flickers is taken once more, like one that begins elsewhere; the steadier of the two is kept.
      const flicker = await flickers(board, { kind: 'video', promptId, index, key: `${promptId}:${index}` }, job.controller.signal);
      const speakers = said.length && people.length > 1 && lines.length === said.length ? await whoSpeaks(board, { kind: 'video', promptId, index, key: `${promptId}:${index}` }, own, lines, people, said, job.controller.signal) : null;
      const mouth = node.mute === true && Number(node.keep) > 0 && people.length === 1 ? await mouthOpens(board, { kind: 'video', promptId, index, key: `${promptId}:${index}` }, people[0].characterId, job.controller.signal) : null;
      // (One person with lines, who is the one meant to say them: a voice told to come from outside the frame is not measured.)
      const mouthed = lines.length && people.length === 1 && node.mute !== true && !/\b(?:off-?screen voice|voice-?over|voice (?:comes )?from (?:off|outside))/i.test(own) ? await mouthSaid(board, { kind: 'video', promptId, index, key: `${promptId}:${index}` }, people[0].characterId, lines, job.controller.signal) : null;
      // (Whose faces these are, measured: a cut in which another man came out was passed by a look.)
      const held = people.some(person => person.characterId) ? await facesHeld(board, { kind: 'video', promptId, index, key: `${promptId}:${index}` }, people, job.controller.signal) : null;
      takes.push({ promptId, index, sound, off, flicker, engine, ...(held ? { held } : {}), ...(mouthed ? { said: mouthed } : {}), ...(speakers ? { speakers } : {}), ...(mouth ? { mouth: { moves: mouth.moves, talkFrom: mouth.talkFrom, seconds: mouth.seconds } } : {}) }); if (fine(takes.at(-1))) break;
    }
    const best = takes.reduce((a, b) => rank(b) > rank(a) ? b : a);
    // The takes not kept are not thrown away: each is handed back with why it was taken again, and stands under the card as an earlier
    // take — a take passed over for a number may be the better played one, and only the person can see that (2026-12-04).
    const faces = take => (take.held || []).map(row => ({ name: row.name, median: row.median, low: row.low, faceHeight: row.faceHeight, scores: row.scores, ...(row.side ? { side: row.side } : {}) }));
    const others = takes.filter(take => take !== best).map(take => ({ promptId: take.promptId, index: take.index, why: why(take), ...(take.sound ? { sound: take.sound } : {}), ...(take.speakers ? { speakers: take.speakers } : {}), ...(take.said ? { said: take.said } : {}), ...(take.held ? { held: faces(take) } : {}), ...(Number.isFinite(take.off) ? { startOff: take.off } : {}), ...(Number.isFinite(take.flicker) ? { flicker: take.flicker } : {}), ...(take.engine ? { engine: take.engine } : {}) }));
    // (Where in the song a sung video was made: moved afterwards, its mouth follows another stretch.)
    return { kind: 'video', promptId: best.promptId, index: best.index, seconds: node.seconds || 5, ...(sent ? { sent } : {}), ...(againLost ? { againLost } : {}), ...(best.engine ? { engine: best.engine } : {}), ...(sung ? { sungAt: node.at } : {}), ...(lead ? { lead } : {}), ...(best.sound ? { sound: best.sound } : {}), ...(best.speakers ? { speakers: best.speakers } : {}), ...(best.said ? { said: best.said } : {}), ...(best.held ? { held: best.held.map(row => ({ name: row.name, median: row.median, low: row.low, faceHeight: row.faceHeight, scores: row.scores, ...(row.side ? { side: row.side } : {}) })) } : {}), ...(best.mouth ? { mouth: best.mouth } : {}), ...(Number.isFinite(best.off) ? { startOff: best.off } : {}), ...(Number.isFinite(best.flicker) ? { flicker: best.flicker } : {}), ...(takes.length > 1 ? { takes: takes.length } : {}), ...(others.length ? { retook: others.map(take => take.why), others } : {}), ...(canvasFaceUnsure(best.held).length ? { faceUnsure: canvasFaceUnsure(best.held).map(row => row.name) } : {}), ...(canvasFaceTiny(best.held).length ? { faceTiny: canvasFaceTiny(best.held).map(row => row.name) } : {}), ...(laughing && canvasFaceLost(best.held).length ? { faceLaugh: canvasFaceLost(best.held).map(row => row.name) } : {}), ...(why(best).length ? { stillOff: why(best) } : {}) };
  }
  // --- songs: a music card that holds a song is put on the clock once, so that videos can be cut to it -----------------
  const AUDIO_EXT = bytes => bytes.subarray(0, 4).toString('latin1') === 'fLaC' ? 'flac' : bytes.subarray(0, 4).toString('latin1') === 'RIFF' ? 'wav' : bytes.subarray(0, 4).toString('latin1') === 'OggS' ? 'ogg' : 'mp3';
  // A song the canvas made or was handed as a file goes to the video engine as the file itself, named for what it really is
  // (the engine's reference store takes an uploaded file or a library item, not "what that job made").
  const AUDIO_MIME = { flac: 'audio/flac', wav: 'audio/wav', ogg: 'audio/ogg', mp3: 'audio/mpeg' };
  async function songUpload(board, item) { const bytes = await bytesOf(board, item), kind = AUDIO_EXT(bytes); return { dataUrl: `data:${AUDIO_MIME[kind]};base64,${bytes.toString('base64')}`, name: (item.fileId && board.files[item.fileId].name) || 'Canvas song.' + kind }; }
  const measuring = new Map(), retimed = new Set();
  // (Asked for twice at once — by the card that just made the song and by an AI about to plan with it — it is measured once.)
  function measure(id, nodeId, signal) {
    const board = owned(id), node = board.nodes.find(row => row.id === nodeId), item = node?.kind === 'audio' && node.mode === 'music' ? canvasMedia(board, node) : null;
    // (A song whose lines could not be timed is tried once more in each run of the app: the aligner may not have been ready.
    // So is one measured before songs were drawn: it has no shape to draw yet.)
    if (!item) return Promise.resolve(null);
    const known = board.songs?.[nodeId]?.key === item.key ? board.songs[nodeId] : null, again = known && (known.timing === 'not measured' || !Array.isArray(known.wave)) && !retimed.has(`${id}:${nodeId}:${item.key}`);
    if (known && !again) return Promise.resolve(known); if (again) retimed.add(`${id}:${nodeId}:${item.key}`);
    const key = `${id}:${nodeId}:${item.key}`; if (!measuring.has(key)) measuring.set(key, measureNow(id, node, item, signal).finally(() => measuring.delete(key))); return measuring.get(key);
  }
  async function measureNow(id, node, item, signal) {
    const board = owned(id), nodeId = node.id;
    const folder = join(fileRoot, 'song-' + randomUUID()); await mkdir(folder, { recursive: true });
    try { ffmpegPath ??= (await import('ffmpeg-static')).default; const bytes = item.assetId ? await readAsset(item.assetId) : await bytesOf(board, item), input = join(folder, 'song.' + AUDIO_EXT(bytes)); await writeFile(input, bytes);
      // The words of a song from the library are the ones it was made with.
      const lyrics = (node.lyrics || '').trim() || (item.assetId && typeof songWords === 'function' ? await Promise.resolve(songWords(item.assetId)).catch(() => '') : '') || '';
      // The voice alone, when the lip-sync component is there to take the band out (kept with the song card for lip sync too).
      let sung = null, apart = ''; if (lyrics && (await lipsync?.status().catch(() => null))?.ready) try { const fileId = await vocalsOf(id, nodeId, signal), file = owned(id).files[fileId];
        if (file) sung = join(fileRoot, id, fileId + '.' + UPLOADS[file.mime]); } catch (error) { if (signal?.aborted) throw error; apart = String(error?.message || error).slice(0, 300); }
      const song = await measureSong({ ffmpegPath, input, folder, lyrics, voice: sung, align: typeof songLines === 'function' ? songLines : undefined, hear: typeof voice?.putSource === 'function' ? songHear : undefined, signal });
      if (apart) song.note = [song.note, 'The voice could not be taken out of the song, so the lines were placed on the whole mix: ' + apart].filter(Boolean).join(' ');
      await update(id, next => { if (next.nodes.some(row => row.id === nodeId)) next.songs = { ...(next.songs || {}), [nodeId]: { key: item.key, ...song } }; });
      return owned(id).songs?.[nodeId] || null; }
    finally { await rm(folder, { recursive: true, force: true }).catch(() => {}); }
  }
  // What is sung in a stretch of a song, written down by the app's transcriber — null when it cannot be listened to.
  async function songHear({ inputPath, text, signal }) {
    try { const source = await voice.putSource({ name: 'canvas-song-check.wav', dataUrl: 'data:audio/wav;base64,' + (await readFile(inputPath)).toString('base64') });
      let run = await voice.submit({ kind: 'stt', settings: { language: lineLanguage(text) }, sourceId: source?.id || source?.source?.id }); const began = Date.now();
      while (['queued', 'running'].includes(run?.status)) { if (Date.now() - began > 5 * 60000) return null; await delay(Math.max(250, pollMs), undefined, { signal }); run = await voice.get(run.id); }
      return run?.status === 'complete' && typeof run.result?.text === 'string' ? run.result.text : null; }
    catch (error) { if (signal?.aborted) throw error; return null; }
  }
  // Every song on a canvas that has not been put on the clock yet (at most a few at a time: timing lines takes a while).
  async function measureAll(id, signal) { for (const node of owned(id).nodes.filter(row => row.kind === 'audio' && row.mode === 'music').slice(0, 4)) await measure(id, node.id, signal).catch(error => { if (signal?.aborted) throw error; }); }
  // How far a video's first moment is from the picture it was to begin on (see startDistance); null when it cannot be measured.
  // Whether a video flickers (see flickerOf). Null when it cannot be measured: the video is then used unchecked.
  async function flickers(board, item, signal) {
    try { return (await fromVideo(board, item, 'flicker.txt', async (ffmpeg, input, output) => { const flicker = await flickerOf(ffmpeg, input, dirname(output), { signal }); await writeFile(output, String(flicker)); return { flicker }; })).flicker; }
    catch (error) { if (signal?.aborted) throw fail(499, 'Stopped.', 'canvas_stopped'); return null; }
  }
  async function beginsOff(board, item, picture, signal) {
    try { const start = await bytesOf(board, picture);
      return (await fromVideo(board, item, 'off.txt', async (ffmpeg, input, output) => { const folder = dirname(output), file = join(folder, 'start.png'); await writeFile(file, start); const off = await startDistance(ffmpeg, input, file, folder, { signal }); await writeFile(output, String(off)); return { off }; })).off; }
    catch (error) { if (signal?.aborted) throw fail(499, 'Stopped.', 'canvas_stopped'); return null; }
  }
  // What is said in a video, written down by the app's transcriber and held against the lines asked for.
  // Whose mouth moves while each line is said: the faces are found in the first moment, put to the people by the sides the
  // words give them (or by likeness), each line is timed in the sound by the app's aligner, and the motion round each mouth
  // is summed over each half of each line. Null when any of it cannot be done (one face found, no aligner, no ffmpeg).
  async function whoSpeaks(board, item, words, lines, people, said, signal) {
    if (typeof faceScoreImages !== 'function' || typeof songLines !== 'function' || people.length !== 2 || !people.every(person => person.characterId)) return null;
    try { return (await fromVideo(board, item, 'first.png', async (ffmpeg, input, output) => {
      const clip = await probeClip(ffmpeg, input, { signal }); await runFfmpeg(ffmpeg, ['-y', '-i', input, '-frames:v', '1', output], { signal });
      const first = await readFile(output), row = (await faceScoreImages(people[0].characterId, [{ id: 'first', buffer: first }]))?.items?.[0], found = facesOf(row?.faces).slice(0, 2).sort((a, b) => a.x - b.x);
      if (found.length < 2 || !Array.isArray(row?.size)) return { speakers: null };
      const told = sidesTold(words, people.map(person => person.name)); let faces;
      const sharp = (await import('sharp')).default;
      if (told) faces = told.map(side => side === 'left' ? found[0] : found[1]);
      else { const crop = face => sharp(first).extract({ left: Math.max(0, Math.round(face.x - face.w * 0.3)), top: Math.max(0, Math.round(face.y - face.h * 0.3)), width: Math.min(row.size[0] - Math.max(0, Math.round(face.x - face.w * 0.3)), Math.round(face.w * 1.6)), height: Math.min(row.size[1] - Math.max(0, Math.round(face.y - face.h * 0.3)), Math.round(face.h * 1.6)) }).png().toBuffer();
        const crops = await Promise.all(found.map(crop)), like = await Promise.all(people.map(async person => ((await faceScoreImages(person.characterId, crops.map((buffer, index) => ({ id: 'f' + index, buffer }))))?.items || []).map(item => Number(item.score) || 0)));
        faces = like[0][0] + like[1][1] >= like[0][1] + like[1][0] ? [found[0], found[1]] : [found[1], found[0]]; }
      // The faces are followed through the video, found again every half second: people who walk move in the frame.
      let tracked = null; try { const dir = join(dirname(output), 'moments'); await mkdir(dir, { recursive: true }); await runFfmpeg(ffmpeg, ['-y', '-i', input, '-vf', 'fps=2', join(dir, 'm%03d.png')], { signal });
        const names = (await readdir(dir)).filter(name => /^m\d+\.png$/.test(name)).sort(), shots = await Promise.all(names.map(async name => ({ id: name.slice(0, -4), buffer: await readFile(join(dir, name)) })));
        const items = []; for (let at = 0; at < shots.length; at += 6) items.push(...((await faceScoreImages(people[0].characterId, shots.slice(at, at + 6)))?.items || [])); // (the face runtime answers a few pictures at a time)
        const moments = names.map((name, index) => ({ t: (Number(name.slice(1, -4)) - 1) / 2, faces: facesOf(items.find(row => row.id === name.slice(0, -4))?.faces) })).filter(row => row.t > 0);
        if (moments.length) { faces = trackFaces(faces, moments); tracked = { moments: moments.length, found: faces.map(track => track.filter(row => row.face).length - 1) }; } else tracked = { moments: 0, shots: shots.length, items: items.length }; } catch (error) { if (signal?.aborted) throw error; tracked = { error: String(error?.message || error).slice(0, 160) }; }
      const sound = join(dirname(output), 'talk.wav'); await soundtrack(ffmpeg, input, sound, { signal });
      const timed = await songLines({ inputPath: sound, text: lines.join('\n'), duration: clip.seconds, signal });
      if (!Array.isArray(timed?.lines) || timed.lines.length < lines.length) return { speakers: null };
      const height = Math.max(2, Math.round(360 * clip.height / clip.width / 2) * 2), video = await grayFrames(ffmpeg, input, { fps: 10, width: 360, height, signal });
      const rows = speakersHeld(linesSpoken(mouthMotion(video, faces, row.size), 10, timed.lines.slice(0, lines.length).map(line => ({ from: line.start, to: line.end })), soundLevels(await readFile(sound), 10)), said);
      return { speakers: rows.map((one, index) => ({ ...one, text: lines[index], meantName: people[one.meant]?.name, byNames: one.by.map(at => Number.isInteger(at) ? people[at].name : null), ...(index === 0 && tracked ? { tracked } : {}) })) }; })).speakers;
    } catch (error) { if (signal?.aborted) throw fail(499, 'Stopped.', 'canvas_stopped'); return null; }
  }
  // When a silent face first moves its mouth as if to speak: the face of the first moment, the motion round its mouth frame
  // by frame (beyond what the head moves), smoothed over three frames. A reaction is kept up to there: a video model gives a
  // silent face a voice after a few seconds, and a keep guessed beforehand cut a grin off before it landed.
  async function mouthOpens(board, item, characterId, signal) {
    if (typeof faceScoreImages !== 'function' || !characterId) return null;
    try { return (await fromVideo(board, item, 'first.png', async (ffmpeg, input, output) => {
      const clip = await probeClip(ffmpeg, input, { signal }); await runFfmpeg(ffmpeg, ['-y', '-i', input, '-frames:v', '1', output], { signal });
      const row = (await faceScoreImages(characterId, [{ id: 'first', buffer: await readFile(output) }]))?.items?.[0], face = facesOf(row?.faces)[0]; if (!face || !Array.isArray(row?.size)) return { opens: null };
      const height = Math.max(2, Math.round(360 * clip.height / clip.width / 2) * 2), video = await grayFrames(ffmpeg, input, { fps: 10, width: 360, height, signal }), motion = mouthMotion(video, [face], row.size)[0];
      const smooth = motion.map((_, index) => (motion[index - 1] || 0) / 3 + motion[index] / 3 + (motion[index + 1] || 0) / 3);
      return { opens: { ...mouthTimeline(smooth, 10), seconds: Math.round(clip.seconds * 10) / 10, motion: smooth.map(value => Math.round(value * 10) / 10) } }; })).opens;
    } catch (error) { if (signal?.aborted) throw fail(499, 'Stopped.', 'canvas_stopped'); return null; }
  }
  // One person in the frame who speaks: how much their mouth moves while their lines are heard. The face is found in the first
  // moment and followed every half second; each line is timed in the sound by the app's aligner; "share" is the part of the
  // frames inside the lines in which the mouth moves (beyond what the head moves), "mean" the motion there. A line heard
  // while the mouth stays shut is someone else's voice — the words can be right all the same (2026-12-02: a cut of one man
  // spoke his line in the other's voice from outside the frame, and the sound check passed it). Null when it cannot be measured.
  async function mouthSaid(board, item, characterId, lines, signal) {
    if (typeof faceScoreImages !== 'function' || typeof songLines !== 'function' || !characterId || !lines.length) return null;
    try { return (await fromVideo(board, item, 'first.png', async (ffmpeg, input, output) => {
      const clip = await probeClip(ffmpeg, input, { signal }); await runFfmpeg(ffmpeg, ['-y', '-i', input, '-frames:v', '1', output], { signal });
      const row = (await faceScoreImages(characterId, [{ id: 'first', buffer: await readFile(output) }]))?.items?.[0], face = facesOf(row?.faces).sort((a, b) => b.w * b.h - a.w * a.h)[0]; if (!face || !Array.isArray(row?.size)) return { said: null };
      let faces = [face]; try { const dir = join(dirname(output), 'moments'); await mkdir(dir, { recursive: true }); await runFfmpeg(ffmpeg, ['-y', '-i', input, '-vf', 'fps=2', join(dir, 'm%03d.png')], { signal });
        const names = (await readdir(dir)).filter(name => /^m\d+\.png$/.test(name)).sort(), shots = await Promise.all(names.map(async name => ({ id: name.slice(0, -4), buffer: await readFile(join(dir, name)) })));
        const items = []; for (let at = 0; at < shots.length; at += 6) items.push(...((await faceScoreImages(characterId, shots.slice(at, at + 6)))?.items || []));
        const moments = names.map(name => ({ t: (Number(name.slice(1, -4)) - 1) / 2, faces: facesOf(items.find(one => one.id === name.slice(0, -4))?.faces) })).filter(one => one.t > 0);
        if (moments.length) faces = trackFaces(faces, moments); } catch (error) { if (signal?.aborted) throw error; }
      const sound = join(dirname(output), 'talk.wav'); await soundtrack(ffmpeg, input, sound, { signal });
      const timed = await songLines({ inputPath: sound, text: lines.join('\n'), duration: clip.seconds, signal });
      if (!Array.isArray(timed?.lines) || timed.lines.length < lines.length) return { said: null };
      const height = Math.max(2, Math.round(360 * clip.height / clip.width / 2) * 2), video = await grayFrames(ffmpeg, input, { fps: 10, width: 360, height, signal }), motion = mouthMotion(video, faces, row.size)[0];
      const smooth = motion.map((_, index) => (motion[index - 1] || 0) / 3 + motion[index] / 3 + (motion[index + 1] || 0) / 3), spans = timed.lines.slice(0, lines.length).map(line => [line.start - 0.15, line.end + 0.15]);
      const inside = smooth.filter((_, index) => spans.some(([from, to]) => index / 10 >= from && index / 10 <= to)); if (inside.length < 5) return { said: null };
      return { said: { share: Math.round(inside.filter(value => value > 1.5).length / inside.length * 100) / 100, mean: Math.round(inside.reduce((a, b) => a + b, 0) / inside.length * 100) / 100, frames: inside.length, spans: spans.map(([from, to]) => [Math.round(from * 10) / 10, Math.round(to * 10) / 10]) } }; })).said;
    } catch (error) { if (signal?.aborted) throw fail(499, 'Stopped.', 'canvas_stopped'); return null; }
  }
  // How like each person the faces of a video are, a frame a second: for each person the score of every moment against their
  // own pictures (the face runtime's measure — points of a face, not a person's judgement of the whole).
  async function facesHeld(board, item, people, signal) {
    const cast = people.filter(person => person.characterId).slice(0, 2); if (typeof faceScoreImages !== 'function' || !cast.length) return null;
    try { return (await fromVideo(board, item, 'first.png', async (ffmpeg, input, output) => {
      const dir = join(dirname(output), 'seconds'); await mkdir(dir, { recursive: true }); await runFfmpeg(ffmpeg, ['-y', '-i', input, '-frames:v', '1', output], { signal }); await runFfmpeg(ffmpeg, ['-y', '-i', input, '-vf', 'fps=1', join(dir, 's%03d.png')], { signal });
      const names = (await readdir(dir)).filter(name => /^s\d+\.png$/.test(name)).sort().slice(0, 16), shots = await Promise.all(names.map(async name => ({ id: name.slice(0, -4), buffer: await readFile(join(dir, name)) })));
      const scored = async (characterId, list) => { const items = []; for (let at = 0; at < list.length; at += 6) items.push(...((await faceScoreImages(characterId, list.slice(at, at + 6)))?.items || [])); return list.map(one => items.find(row => row.id === one.id) || null); };
      const whole = await scored(cast[0].characterId, shots), sharp = (await import('sharp')).default, round = value => Math.round(value * 100) / 100;
      const rows = cast.map(person => ({ name: person.name, scores: [], heights: [] }));
      for (const [at, shot] of shots.entries()) { const found = whole[at], size = found?.size, faces = facesOf(found?.faces).filter(face => face.h > 0).sort((p, q) => q.w * q.h - p.w * p.h).slice(0, cast.length).sort((p, q) => p.x - q.x);
        if (!Array.isArray(size) || faces.length < cast.length) { for (const row of rows) row.scores.push(null); continue; }
        if (cast.length === 1) { rows[0].scores.push(Number.isFinite(Number(found.score)) ? round(Number(found.score)) : null); rows[0].heights.push(faces[0].h / size[1]); continue; }
        const crops = await Promise.all(faces.map((face, index) => { const left = Math.max(0, Math.round(face.x - face.w * 0.3)), top = Math.max(0, Math.round(face.y - face.h * 0.3)); return sharp(shot.buffer).extract({ left, top, width: Math.min(size[0] - left, Math.round(face.w * 1.6)), height: Math.min(size[1] - top, Math.round(face.h * 1.6)) }).png().toBuffer().then(buffer => ({ id: 'f' + index, buffer })); }));
        const like = await Promise.all(cast.map(async person => (await scored(person.characterId, crops)).map(one => Number(one?.score) || 0)));
        // (The two faces go to the two people the way that fits best: when the faces are swapped or mixed, both scores stay low.)
        const straight = like[0][0] + like[1][1] >= like[0][1] + like[1][0]; rows[0].scores.push(round(straight ? like[0][0] : like[0][1])); rows[1].scores.push(round(straight ? like[1][1] : like[1][0]));
        rows[0].heights.push(faces[straight ? 0 : 1].h / size[1]); rows[1].heights.push(faces[straight ? 1 : 0].h / size[1]); /* (the side is where most moments have them, not where the last one does: a head turned away in the last second read as the two men swapped) */ rows[0].lean = (rows[0].lean || 0) + (straight ? 1 : -1); rows[0].side = rows[0].lean >= 0 ? 'left' : 'right'; rows[1].side = rows[0].lean >= 0 ? 'right' : 'left'; }
      return { held: rows.map(row => { const seen = row.scores.filter(value => value !== null).sort((p, q) => p - q), tall = row.heights.sort((p, q) => p - q); return { name: row.name, ...(row.side ? { side: row.side } : {}), scores: row.scores, median: seen.length ? seen[Math.floor(seen.length / 2)] : null, low: seen[0] ?? null, faceHeight: tall.length ? round(tall[Math.floor(tall.length / 2)]) : null }; }) }; })).held;
    } catch (error) { if (signal?.aborted) throw fail(499, 'Stopped.', 'canvas_stopped'); return null; }
  }
  // Null when it cannot be heard (no transcriber ready): the video is then used unchecked.
  async function hear(board, item, lines, signal) {
    try {
      const { bytes } = await fromVideo(board, item, 'sound.wav', (ffmpeg, input, output) => soundtrack(ffmpeg, input, output, { signal }));
      const source = await voice.putSource({ name: 'canvas-video-check.wav', dataUrl: 'data:audio/wav;base64,' + bytes.toString('base64') });
      let run = await voice.submit({ kind: 'stt', settings: { language: lines.length ? lineLanguage(lines.join(' ')) : 'Auto' }, sourceId: source?.id || source?.source?.id });
      const began = Date.now();
      while (['queued', 'running'].includes(run?.status)) { if (Date.now() - began > 5 * 60000) return null; await delay(Math.max(250, pollMs), undefined, { signal }); run = await voice.get(run.id); }
      return run?.status === 'complete' && typeof run.result?.text === 'string' ? judgeSound({ lines, heard: run.result.text }) : null;
    } catch (error) { if (signal?.aborted) throw fail(499, 'Stopped.', 'canvas_stopped'); return null; }
  }
  // How long a made song is, in seconds (null when it cannot be measured: the song is then used as it is).
  async function lengthOfSong(board, item, signal) {
    if (typeof songLength === 'function') return songLength(item);
    const folder = join(fileRoot, 'length-' + randomUUID()); await mkdir(folder, { recursive: true });
    try { ffmpegPath ??= (await import('ffmpeg-static')).default; const input = join(folder, 'song'); await writeFile(input, await bytesOf(board, item)); const seconds = (await probeClip(ffmpegPath, input, { signal })).seconds; return seconds > 0 ? seconds : null; }
    catch (error) { if (signal?.aborted) throw fail(499, 'Stopped.', 'canvas_stopped'); return null; } finally { await rm(folder, { recursive: true, force: true }).catch(() => {}); }
  }
  // How a song ends: the loudness of its last second against the whole (dB). A song that ends is quieter at its end — a fade,
  // a last chord ringing out; one that stops at full level was cut off in the middle of its music.
  async function endOfSong(board, item, signal) {
    const folder = join(fileRoot, 'end-' + randomUUID()); await mkdir(folder, { recursive: true });
    const level = args => new Promise(resolve => { const child = spawn(ffmpegPath, ['-hide_banner', '-nostats', ...args, '-af', 'volumedetect', '-f', 'null', '-'], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] }); let err = '';
      child.stderr.on('data', bytes => { err += bytes; }); child.on('error', () => resolve(null)); child.on('close', () => { const m = err.match(/mean_volume:\s*(-?[\d.]+) dB/); resolve(m ? Number(m[1]) : null); }); });
    try { ffmpegPath ??= (await import('ffmpeg-static')).default; const input = join(folder, 'song'); await writeFile(input, await bytesOf(board, item));
      const whole = await level(['-i', input]), last = await level(['-sseof', '-1', '-i', input]); if (signal?.aborted) throw fail(499, 'Stopped.', 'canvas_stopped');
      return Number.isFinite(whole) && Number.isFinite(last) ? Math.round((last - whole) * 10) / 10 : null; }
    finally { await rm(folder, { recursive: true, force: true }).catch(() => {}); }
  }
  async function makeSound(board, request, job) {
    const env = board.environmentId, { node, prompt } = request;
    // The air of a place or a sound effect ("sound"): made by a sound model, never by a music model (asked for rain, a music model
    // made a melody in bars with silence between). As long as asked, up to the two minutes the model makes; a joined film lays it
    // under its cuts again and again where it is longer. Measured as it comes: one that is more like music than noise is marked off.
    if (node.mode === 'sound') {
      const started = await musicGenerate(env, { settings: { recipeId: 'stable-audio-3-sfx', style: prompt, maxDuration: Math.min(120, node.seconds || 60), seed: seed() }, ...binding(board) }), promptId = started?.prompt_id || started?.job?.promptId;
      if (!ID.test(promptId || '')) throw fail(502, 'The sound could not be started.'); mark(job, promptId);
      const done = await wait(() => musicJob(env, promptId), null, job.controller.signal, 20 * 60000), index = fileIndex(done, /\.(flac|mp3|wav|ogg)$/i); if (index < 0) throw fail(409, 'The engine finished without a sound.');
      let flatness = null; try { ffmpegPath ??= (await import('ffmpeg-static')).default; const work = join(fileRoot, 'sound-' + randomUUID()); await mkdir(work, { recursive: true });
        try { const path = join(work, 'sound.flac'); await writeFile(path, await bytesOf(board, { kind: 'audio', promptId, index, key: `${promptId}:${index}` })); flatness = await soundFlatness(ffmpegPath, path, job.controller.signal); } finally { await rm(work, { recursive: true, force: true }).catch(() => {}); } }
      catch (error) { if (error?.statusCode === 499 || job.controller.signal.aborted) throw error; }
      const music = Number.isFinite(flatness) && flatness < SOUND_MUSIC_BELOW;
      return { kind: 'audio', promptId, index, ...(Number.isFinite(flatness) ? { flatness } : {}), ...(music ? { check: { ok: false, note: `Measured: it sounds like music, not like the air of a place (flatness ${flatness}, below ${SOUND_MUSIC_BELOW}).`, at: stamp() } } : {}) };
    }
    if (node.mode === 'music') {
      // The length asked for is a ceiling: the model ends a song itself when it gets there in time. A song exactly as long as its
      // ceiling did not end — it was cut off. It is then made again as the same song (the same seed) with more room, until it ends
      // on its own; if it never does, the card says its end is cut.
      // A song that stops at full level (its last second within 6 dB of the whole) did not end either: it is made once more with
      // another seed, and the better ending is kept. (Length itself comes from the lyrics: a short song needs more of them.)
      const asked = node.seconds || CANVAS_SONG_SECONDS; let own = seed(), room = asked, made = null, cut = false, abrupt = false, best = null;
      for (let round = 0; round < CANVAS_SONG_ROUNDS; round++) {
        const started = await musicGenerate(env, { settings: { style: prompt, lyrics: node.lyrics || '', maxDuration: room, seed: own }, ...binding(board) }), promptId = started?.prompt_id || started?.job?.promptId;
        if (!ID.test(promptId || '')) throw fail(502, 'The music could not be started.');
        mark(job, promptId);
        const done = await wait(() => musicJob(env, promptId), null, job.controller.signal, 45 * 60000), index = fileIndex(done, /\.(flac|mp3|wav|ogg)$/i);
        if (index < 0) throw fail(409, 'The engine finished without music.');
        made = { promptId, index }; const length = await lengthOfSong(board, { kind: 'audio', promptId, index, key: `${promptId}:${index}` }, job.controller.signal);
        cut = Number.isFinite(length) && length >= room - .5;
        if (cut) { if (room >= CANVAS_SONG_ROOM) break; if (round < CANVAS_SONG_ROUNDS - 1) room = Math.min(CANVAS_SONG_ROOM, Math.ceil(room * 1.5)); continue; }
        const drop = typeof songLength === 'function' ? null : await endOfSong(board, { kind: 'audio', promptId, index, key: `${promptId}:${index}` }, job.controller.signal).catch(error => { if (error?.statusCode === 499) throw error; return null; });
        abrupt = Number.isFinite(drop) && drop > -6;
        if (!best || (best.abrupt && !abrupt) || (best.abrupt === abrupt && (drop ?? 0) < (best.drop ?? 0))) best = { made, drop, abrupt, length };
        if (!abrupt) break; own = seed();
      }
      if (best && !cut) { made = best.made; abrupt = best.abrupt; }
      const short = best && Number.isFinite(best.length) && best.length < Math.min(asked, CANVAS_SONG_SECONDS) * .75;
      return { kind: 'audio', ...made, ...(room !== asked ? { room } : {}), ...(cut ? { cut: true } : {}), ...(!cut && abrupt ? { abrupt: true } : {}), ...(short ? { short: Math.round(best.length) } : {}) };
    }
    // A voice card says its words. A recorded voice is copied; without one the speech model's own voice speaks.
    if (prompt.length > 3000) throw fail(400, 'A voice card says at most 3,000 characters at a time.');
    let settings = { text: prompt, language: 'Auto', modelId: SPEECH_MODEL };
    if (node.voiceId) { const preset = ((await voice.catalog())?.voicePresets || []).find(item => item.id === node.voiceId);
      if (!preset?.ready || !preset.referenceText) throw fail(409, 'The chosen recorded voice is not available. Choose another voice.');
      const source = await once(`voice:${node.voiceId}`, async () => sourceId(await voice.putSource({ presetId: node.voiceId })));
      settings = { text: prompt, language: preset.language || 'Auto', modelId: CLONE_SPEECH_MODEL, referenceSourceId: source, referenceText: preset.referenceText }; }
    let run = await voice.submit({ kind: 'tts', settings: { ...settings, seed: seed() } }); if (!ID.test(run?.id || '')) throw fail(502, 'The voice could not be started.');
    run = await wait(() => voice.get(run.id), run, job.controller.signal, 15 * 60000, () => Promise.resolve(voice.cancel?.(run.id)).catch(() => {}));
    const saved = await keepFile(board.id, await readSpeech(run.id), 'audio/wav', (node.title || 'Voice') + '.wav');
    return { kind: 'audio', fileId: saved.fileId };
  }
  // A character card shows the Character as it is now: every approved reference view, as the Character menu holds them. (A card
  // brought in earlier held only the first three; views added or remade since then are taken in before anything is made.)
  async function freshCast(boardId) { if (typeof ai?.characters !== 'function') return; let list; try { list = await ai.characters(); } catch { return; }
    const byId = new Map((list || []).map(item => [item.characterId, item])), board = owned(boardId);
    const stale = board.nodes.filter(node => node.kind === 'character' && !node.casting && byId.get(node.characterId)?.pictures?.length && JSON.stringify(canvasShownViews(byId.get(node.characterId).pictures).map(item => ({ assetId: item.assetId, view: item.view }))) !== JSON.stringify(node.pictures));
    if (stale.length) await update(boardId, next => { for (const node of next.nodes) { const found = node.kind === 'character' && !node.casting ? byId.get(node.characterId) : null; if (found?.pictures?.length) node.pictures = canvasShownViews(found.pictures).slice(0, 16).map(item => ({ assetId: item.assetId, view: item.view })); } }); }
  // --- lip sync (the optional lip-sync runtime: LatentSync redraws the mouth, Demucs gives the song's voice alone) -------
  // A video can be lip-synced when it was made and sits in a song wired into it: the voice it follows is that stretch
  // of the song. What it holds is captured now, before the card is made again in place.
  function lipRequest(board, nodeId) {
    const node = board.nodes.find(row => row.id === nodeId), result = board.results[nodeId], item = node && canvasMedia(board, node);
    if (node?.kind !== 'video' || node.mode === 'join') throw fail(409, 'Lip sync works on a video card.');
    if (result?.status !== 'done' || item?.kind !== 'video') throw fail(409, 'Make this video first: lip sync redraws the mouth of a video that is already made.');
    const song = board.wires.filter(wire => wire.to === nodeId).map(wire => board.nodes.find(row => row.id === wire.from)).find(row => row?.kind === 'audio' && row.mode === 'music' && canvasMedia(board, row));
    if (!song || !Number.isFinite(node.at)) throw fail(409, 'Lip sync follows the song this video sits in: wire its song into it and give it its place in the song.');
    return { source: item, songId: song.id, from: Math.max(0, Math.round((node.at - (result.lead || 0) / 24) * 1000) / 1000), keep: { ...(result.lead ? { lead: result.lead } : {}), ...(Number.isFinite(result.sungAt) ? { sungAt: result.sungAt } : {}) } };
  }
  const ffmpegRun = (args, signal) => new Promise((resolve, reject) => { const child = spawn(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] }); let err = '';
    const abort = () => child.kill(); signal?.addEventListener('abort', abort, { once: true }); child.stderr.on('data', bytes => { err = (err + bytes).slice(-2000); });
    child.on('error', reject); child.on('close', code => { signal?.removeEventListener('abort', abort); code === 0 ? resolve() : reject(signal?.aborted ? fail(499, 'Stopped.', 'canvas_stopped') : fail(502, 'A sound or video step failed: ' + err.trim().slice(-300))); }); });
  // The song's voice alone, kept with the song card the first time it is needed (or asked for).
  async function vocalsOf(id, songId, signal) {
    const board = owned(id), song = board.nodes.find(row => row.id === songId);
    if (song?.vocalsFileId && board.files[song.vocalsFileId]) return song.vocalsFileId;
    if (!lipsync) throw fail(409, 'Lip sync is not available in this app.');
    ffmpegPath ??= (await import('ffmpeg-static')).default; const work = join(fileRoot, 'vocals-' + randomUUID()); await mkdir(work, { recursive: true });
    try { const bytes = await bytesOf(board, canvasMedia(board, song)), input = join(work, 'given.' + AUDIO_EXT(bytes)), wav = join(work, 'song.wav'), output = join(work, 'vocals.wav');
      await writeFile(input, bytes); await ffmpegRun(['-i', input, '-ac', '2', '-ar', '44100', wav], signal);
      await lipsync.separate({ input: wav, output, signal });
      const kept = await keepFile(id, await readFile(output), 'audio/wav', words((song.title || 'Song') + ' - vocals.wav', 200));
      await update(id, next => { const row = next.nodes.find(item => item.id === songId); if (row) row.vocalsFileId = kept.fileId; next.layoutRevision += 1; });
      return kept.fileId; }
    finally { await rm(work, { recursive: true, force: true }).catch(() => {}); }
  }
  async function lipMake(job) {
    const id = job.boardId, started = Date.now(), signal = job.controller.signal, again = owned(id).results[job.nodeId]?.again;
    const set = change => update(id, next => { if (next.nodes.some(row => row.id === job.nodeId)) change(next); });
    await set(next => { next.results[job.nodeId] = { status: 'running', startedAt: job.startedAt, lipsync: true, ...(again ? { again } : {}) }; });
    const vocals = await vocalsOf(id, job.lip.songId, signal), board = owned(id);
    ffmpegPath ??= (await import('ffmpeg-static')).default; const work = join(fileRoot, 'lipsync-' + randomUUID()), folder = join(fileRoot, id), fileId = randomUUID(); await mkdir(work, { recursive: true });
    try { const video = join(work, 'video.mp4'), voice = join(work, 'voice.wav'), synced = join(work, 'synced.mp4'), output = join(work, 'out.mp4');
      await writeFile(video, await bytesOf(board, job.lip.source)); const length = (await probeClip(ffmpegPath, video, { signal })).seconds || 0;
      if (!(length > 1)) throw fail(409, 'This video is too short to lip-sync.');
      // The voice is a hair shorter than the video: a longer one makes LatentSync play the video on and back again.
      await ffmpegRun(['-ss', String(job.lip.from), '-t', String(Math.max(0.5, length - 0.06)), '-i', join(fileRoot, id, vocals + '.' + UPLOADS[board.files[vocals].mime]), '-ac', '1', '-ar', '16000', voice], signal);
      // The picture engine gives the GPU back first: lip sync needs most of it.
      if (typeof releaseMemory === 'function') await Promise.resolve(releaseMemory(board.environmentId)).catch(() => {});
      await lipsync.lipsync({ video, audio: voice, output: synced, signal });
      // Back to the video's own frame rate and without a sound of its own: a cut in a song is heard through the song.
      await ffmpegRun(['-i', synced, '-r', '24', '-an', '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', output], signal);
      const size = Number((await stat(output)).size); await mkdir(folder, { recursive: true }); await rename(output, join(folder, fileId + '.mp4'));
      const node = owned(id).nodes.find(row => row.id === job.nodeId), [width, height] = board.files[job.lip.source.fileId]?.size || CANVAS_RATIOS[node?.ratio] || CANVAS_RATIOS['16:9'];
      await update(id, next => { next.files[fileId] = { mime: 'video/mp4', name: words((node?.title || 'Video') + ' - lip sync.mp4', 200), bytes: size, size: [width, height] };
        noted(next, job); if (next.nodes.some(row => row.id === job.nodeId)) next.results[job.nodeId] = { status: 'done', kind: 'video', fileId, seconds: node?.seconds || Math.round(length), ...job.lip.keep, lipsync: true, ...(again ? { again } : {}), took: Math.round((Date.now() - started) / 1000), at: stamp() }; }); }
    finally { await rm(work, { recursive: true, force: true }).catch(() => {}); }
  }
  async function make(job) {
    if (owned(job.boardId).nodes.find(row => row.id === job.nodeId)?.kind === 'character') return castCharacter(job);
    if (job.lip) return lipMake(job);
    await freshCast(job.boardId);
    const board = owned(job.boardId), request = canvasRequest(board, job.nodeId), started = Date.now();
    if (!request.prompt && !['join', 'motion'].includes(request.node.mode) && !(request.node.kind === 'image' && canvasCutBox(request.node.cut))) throw fail(409, 'Write what this card should make.');
    // A card wired into this one that is still waiting its turn will be made: this one goes to the back of the line and waits
    // for it, instead of failing because it was asked for first (a close shot asked for before the shot of both it is cut from).
    if (request.waiting) { const wired = board.wires.filter(wire => wire.to === job.nodeId).map(wire => wire.from);
      if ((job.requeued || 0) < 4 && queue.some(row => row.boardId === job.boardId && wired.includes(row.nodeId))) throw Object.assign(fail(409, 'Waiting for a card wired into it.'), { code: 'canvas_requeue' });
      throw fail(409, 'A card wired into this one has nothing in it yet. Make or fill that card first.'); }
    request.words = request.prompt; if (request.clothes && !['join', 'motion'].includes(request.node.mode)) request.prompt += '\n\n' + request.clothes;
    const again = board.results[job.nodeId]?.again;
    await update(job.boardId, next => { next.results[job.nodeId] = { status: 'running', startedAt: job.startedAt, ...(again ? { again } : {}) }; });
    if (request.node.kind !== 'video') OTHER_MODELS.add(board.environmentId);
    let made = await ({ image: makePicture, video: makeVideo, audio: makeSound })[request.node.kind](board, request, job);
    // A picture of two in which one of them is still someone else is taken again, twice at most, and the best is kept: from
    // one take to the next a face goes from a stranger's to the character's, and a picture costs seconds where a video made
    // from the wrong face costs minutes.
    // The last take of a picture whose faces were turned far from the camera opens them to it (the videos turn the heads): a face
    // turned 45 to 60 degrees did not reach the likeness in four pictures of two walking; that rule of the presets is kept here,
    // not left to the AI's count of its tries.
    // (Not for quick takes: the person makes several and chooses.)
    for (let take = 1; take < 3 && !job.quick && made.kind === 'image' && made.face?.faces === 2 && !(made.face.score >= CANVAS_FACE_TAKE); take += 1) { const turned = take === 2 && (made.face.people || []).some(row => Math.abs(row.angle || 0) >= 40);
      const next = await makePicture(board, turned ? { ...request, prompt: request.prompt + CANVAS_OPEN_FACES } : request, job); if (turned && next) next.opened = true; if ((next.face?.score ?? -1) > (made.face.score ?? -1)) made = { ...next, takes: take + 1 }; else made = { ...made, takes: take + 1 }; }
    const passedOver = Array.isArray(made.others) ? made.others : []; if (made.others) { made = { ...made }; delete made.others; }
    await update(job.boardId, next => { noted(next, job); const node = next.nodes.find(row => row.id === job.nodeId); if (!node) return; next.results[job.nodeId] = { status: 'done', ...made, inputs: canvasInputs(next, job.nodeId), ...(again ? { again } : {}), took: Math.round((Date.now() - started) / 1000), at: stamp() };
      // (Each take passed over: a card of its own under this one, as a take made again by hand leaves the one before.)
      // (Not yet seen to run on a real retake when written: whatever goes wrong here must not cost the take that was kept.)
      let placed = 0; try { for (const take of passedOver) { if (next.nodes.length >= LIMITS.nodes) break; const { why: reasons, ...rest } = take, copy = { ...clone(node), id: randomUUID(), title: earlierTakeTitle(next, node) };
        delete copy.fileId; delete copy.touch; delete copy.assetId; delete copy.size; [copy.x, copy.y] = clearSpot(next.nodes, node.x, node.y + cardHeight(node) + 40, node.w, cardHeight(node)); next.nodes.push(copy);
        for (const wire of next.wires.filter(row => row.to === node.id)) next.wires.push({ id: randomUUID(), from: wire.from, to: copy.id });
        const group = next.groups.find(row => row.nodeIds.includes(node.id)); if (group) group.nodeIds.push(copy.id);
        next.results[copy.id] = { status: 'done', kind: 'video', seconds: made.seconds, ...rest, passedOver: reasons, earlier: true, inputs: canvasInputs(next, job.nodeId), at: stamp() }; placed += 1; } } catch (error) { next.results[job.nodeId].passedOverLost = String(error?.message || error).slice(0, 200); }
      if (placed) { if (canvasColumned(next)) arrangeCanvasShorts(next); else if (next.preset?.flow === 'stages') arrangeDrama(next); next.layoutRevision += 1; } });
    // A picture that carries on from this video ("carry") is cut again from what it is now: the promise of that mark.
    if (made?.kind === 'video') { const now = owned(job.boardId); for (const card of now.nodes.filter(row => row.kind === 'image' && row.carry === true && now.wires.some(wire => wire.from === job.nodeId && wire.to === row.id)))
      if (now.results[card.id]?.status === 'done') await run(job.boardId, { nodeId: card.id, again: true, recut: true }).catch(() => {}); }
    // So is a picture cut out of this picture ("cut", or a close one only cut out): a view of the picture of both follows the
    // picture of both. Left to the AI, it ran out of tries before cutting them, and the close views still showed the old one.
    if (made?.kind === 'image') { const now = owned(job.boardId); for (const card of now.nodes.filter(row => row.kind === 'image' && row.carry !== true && (canvasCutBox(row.cut) || row.close === true && row.redraw !== true) && now.wires.some(wire => wire.from === job.nodeId && wire.to === row.id)))
      if (now.results[card.id]?.status === 'done') await run(job.boardId, { nodeId: card.id, again: true, recut: true }).catch(() => {}); }
    // A picture made with one character is held against that character's representative face (the Character menu's face
    // comparison), so a face that drifted away is seen on the card before anything is made from it.
    if (request.node.kind === 'image' && request.castIds.length >= 1 && typeof faceScoreImages === 'function' && (made.promptId || made.fileId)) await likeness(job.boardId, job.nodeId, request.people?.find(person => person.characterId && !person.back)?.characterId || request.castIds[0], made).catch(() => {});
    // A song that was just made is put on the clock at once: whoever cuts pictures to it needs its length, bars and lines.
    if (request.node.kind === 'audio' && request.node.mode === 'music') await measure(job.boardId, job.nodeId, job.controller.signal).catch(() => {});
  }
  async function drain() {
    while (queue.length && !closed) {
      const job = queue.shift(); active = { ...job, controller: new AbortController(), startedAt: stamp() }; { const env = owned(job.boardId)?.environmentId; if (env) idleSince.set(env, Date.now()); }
      // Right after the app starts, its picture engine is still coming up for a minute or two. A card asked for in that
      // time waits for the engine instead of failing with "start it and try again".
      try { for (let tries = 0; ; tries += 1) { try { await make(active); break; }
          catch (error) { if (!ENGINE_STARTING.test(error?.message || '') || Date.now() - born > 6 * 60000 || tries >= 16 || active.controller.signal.aborted || closed) throw error;
            try { await delay(Math.min(15000, pollMs * 10), undefined, { signal: active.controller.signal }); } catch { throw fail(499, 'Stopped.', 'canvas_stopped'); } } } }
      catch (error) { if (error?.code === 'canvas_requeue' && !closed) queue.push({ ...job, made: active.made, requeued: (job.requeued || 0) + 1 }); else if (boards.has(job.boardId)) await update(job.boardId, next => { noted(next, active); if (next.nodes.some(node => node.id === job.nodeId)) next.results[job.nodeId] = { status: 'failed', error: words(error?.message || 'This could not be made.', 400), ...(error?.code ? { code: error.code } : {}), ...(error?.memory ? { memory: error.memory } : {}), at: stamp(), ...(next.results[job.nodeId]?.again ? { again: next.results[job.nodeId].again } : {}), ...(next.results[job.nodeId]?.kind === 'character' ? { kind: 'character', candidates: next.results[job.nodeId].candidates || [] } : {}) }; }).catch(() => {}); }
      finally { const after = active?.more > 0 && !active.controller.signal.aborted && boards.has(job.boardId) && owned(job.boardId).results[job.nodeId]?.status === 'done' ? { boardId: job.boardId, nodeId: job.nodeId, more: active.more - 1 } : null; active = null;
        // The next of several quick takes: this one becomes an earlier take under the card, and the card is drawn again.
        if (after) await run(after.boardId, { nodeId: after.nodeId, again: true, quick: true, more: after.more }).catch(() => {}); }
    }
  }
  // How alike the face in a made picture is to the character's representative face: { score, faces } on its result, or nothing.
  async function likeness(boardId, nodeId, characterId, made) {
    const board = owned(boardId), bytes = made.fileId ? await readFile(filePath(board, made.fileId)).catch(() => null) : await readOutput(board.environmentId, made.promptId, made.index ?? 0); if (!Buffer.isBuffer(bytes)) return;
    const row = (await faceScoreImages(characterId, [{ id: nodeId, buffer: bytes }]))?.items?.[0];
    const tallest = Array.isArray(row?.size) ? Math.max(0, ...facesOf(row?.faces).map(one => one.h)) / row.size[1] : 0;
    let face = row?.status === 'ready' && Number.isFinite(row.score) ? { score: Math.round(row.score * 100) / 100, faces: row.faceCount || 0, ...(tallest && tallest < FAR_FACE ? { far: true } : {}) } : row?.status === 'no-face' || row?.faceCount === 0 ? { score: null, faces: 0 } : null;
    // With someone else in the picture too (one character wired, another already in the picture it began from), the faces are told
    // apart and theirs is the one held against them: left unmeasured, Leo at 0.4 was passed as if his face were fine.
    if (!face && row?.status === 'multiple-faces') { const card = board.nodes.find(one => one.id === nodeId), name = board.nodes.find(one => one.kind === 'character' && one.characterId === characterId)?.title, head = (card?.heads || []).find(one => one?.name === name && Array.isArray(one.box)), side = head ? (head.box[0] + head.box[2] / 2 < 0.5 ? 'left' : 'right') : (card?.touchSide || null);
      const one = await placeOne(bytes, characterId, faceScoreImages, side).catch(() => null); if (one && Number.isFinite(one.score)) face = { score: one.score, faces: 2, side: one.side, ...(one.far ? { far: true } : {}) }; }
    // A face turned away is held against the person turned the same way (their angle set), not against their front face.
    const set = face && Number.isFinite(face.score) && Math.abs(row.turn ?? 0) >= ANGLE_FROM ? await anglesOf(characterId) : null, angle = set?.pictures?.length ? nearestAngle(set.pictures, row.turn) : null;
    if (angle) { const turned = (await faceScoreImages(characterId, [{ id: nodeId, buffer: bytes }], { anchor: await readFile(join(angleFolder(characterId), angle.file)) }).catch(() => null))?.items?.[0];
      if (turned?.status === 'ready' && Number.isFinite(turned.score)) face = { ...face, front: face.score, byAngle: Math.round(turned.score * 100) / 100, score: turnedScore(turned.score, face.score), angle: angle.target }; }
    // How large each face is, as a part of the picture's height, held against the shot plan's size for this card ("faceSize").
    const sizes = Array.isArray(row?.size) && Array.isArray(row?.faces) ? facesOf(row.faces).slice(0, 3).map(one => Math.round(one.h / row.size[1] * 1000) / 1000) : null, target = Number(board.nodes.find(one => one.id === nodeId)?.faceSize) || 0;
    const small = sizes?.length && target && Math.min(...sizes) < target * 0.75 ? { target, got: Math.min(...sizes) } : null;
    if (face || sizes) await update(boardId, next => { const value = next.results[nodeId]; if (value?.status === 'done' && (made.fileId ? value.fileId === made.fileId : value.promptId === made.promptId)) { if (face && !(value.face?.people?.length && face.faces >= 2) && !(value.touched && value.face && Number.isFinite(value.face.score))) value.face = face; if (sizes) value.faceSizes = sizes; if (small) value.faceSmall = small; else delete value.faceSmall; } });
  }
  async function run(id, body) {
    let nodeId = plain(body) && body.nodeId; const cast = owned(id).nodes.find(row => row.id === nodeId);
    if (cast?.kind === 'character') return castRun(id, cast, body);
    canvasRequest(owned(id), nodeId);
    // A card only cut out of another picture is made again in place, never beside itself: the cut is fixed by its source, and an
    // AI that remade such cards after the app had already cut them again left five untitled copies among the pictures.
    { const card = owned(id).nodes.find(row => row.id === nodeId); if (card?.kind === 'image' && card.carry !== true && (canvasCutBox(card.cut) || card.close === true && card.redraw !== true) && owned(id).results[nodeId]?.status === 'done' && plain(body)) body = { ...body, again: true, recut: true }; }
    if (active?.boardId === id && active.nodeId === nodeId || queue.some(job => job.boardId === id && job.nodeId === nodeId)) throw fail(409, 'This card is already being made.');
    // Lip sync: the video this card made is kept and its mouth redrawn to follow the voice of its song. Like a take made
    // again in place, the card gets the new video and what it held before goes to a card of its own just below.
    let lip = null;
    if (plain(body) && body.lipsync === true) { lip = lipRequest(owned(id), nodeId); if (!(await lipsync?.status())?.ready) throw fail(409, `Lip sync is not prepared yet. Prepare it once (about ${(await lipsync?.status())?.downloadGB || 7} GB is downloaded).`, 'lipsync_not_prepared'); body = { ...body, again: true }; }
    // Made again in place (a fix by whoever is directing): the card keeps its place and its wires, so what is made
    // from it gets the new one; what it held before moves to a card of its own just below, for comparison.
    // On a short, making a made card again is always in place: its column keeps one card, the earlier take folded under it.
    // (The screen asks for that on every canvas; other callers get the new one as a card of its own unless they ask.)
    if (plain(body) && body.again !== false && ['shorts', 'drama'].includes(owned(id).preset?.id) && owned(id).results[nodeId]?.status === 'done') body = { ...body, again: true };
    let again = 0, touchFrom = null, againCopy = null;
    if (body.again === true && ['done', 'failed'].includes(owned(id).results[nodeId]?.status)) { await update(id, next => { const node = next.nodes.find(row => row.id === nodeId), old = next.results[nodeId]; again = (old.again || 0) + 1;
        // Cut again because what it is cut from changed: the old cut shows a picture that is gone, so it is not kept.
        // (Unless something was made from it: then the cut it was is kept as an earlier take, as any other card's — a video made
        // from it shows it, and a remake stopped half-way must not leave that video with nothing behind it.)
        if (old.status === 'done' && (body.recut !== true || next.wires.some(wire => wire.from === node.id) || node.touch === true)) { if (next.nodes.length >= LIMITS.nodes) throw fail(409, FULL, 'canvas_full'); const copy = { ...clone(node), id: randomUUID(), title: earlierTakeTitle(next, node) };
          delete copy.fileId; delete copy.touch; delete copy.assetId; delete copy.size; [copy.x, copy.y] = clearSpot(next.nodes, node.x, node.y + cardHeight(node) + 40, node.w, cardHeight(node)); next.nodes.push(copy);
          for (const wire of next.wires.filter(row => row.to === node.id)) next.wires.push({ id: randomUUID(), from: wire.from, to: copy.id });
          const group = next.groups.find(row => row.nodeIds.includes(node.id)); if (group) group.nodeIds.push(copy.id);
          next.results[copy.id] = { ...old, earlier: true }; againCopy = copy.id; if (typeof node.touch === 'string' && node.kind === 'image') touchFrom = copy.id; if (canvasColumned(next)) arrangeCanvasShorts(next); else if (next.preset?.flow === 'stages') arrangeDrama(next); next.layoutRevision += 1; }
        delete next.results[nodeId]; }); }
    // Making again never replaces what was made: the new one is its own card just below, fed by the same cards.
    else if (owned(id).results[nodeId]?.status === 'done') await update(id, next => { if (next.nodes.length >= LIMITS.nodes) throw fail(409, FULL, 'canvas_full'); const node = next.nodes.find(row => row.id === nodeId), copy = { ...clone(node), id: randomUUID(), title: earlierTakeTitle(next, node) };
      delete copy.fileId; delete copy.assetId; delete copy.size; [copy.x, copy.y] = clearSpot(next.nodes, node.x, node.y + cardHeight(node) + 40, node.w, cardHeight(node)); next.nodes.push(copy);
      for (const wire of next.wires.filter(row => row.to === node.id)) next.wires.push({ id: randomUUID(), from: wire.from, to: copy.id });
      const group = next.groups.find(row => row.nodeIds.includes(node.id)); if (group) group.nodeIds.push(copy.id);
      if (canvasColumned(next)) arrangeCanvasShorts(next); else if (next.preset?.flow === 'stages') arrangeDrama(next); next.layoutRevision += 1; nodeId = copy.id; });
    // "touch" is for this making only: the card's next remake draws its people again unless it is asked for again.
    const touch = owned(id).nodes.find(row => row.id === nodeId)?.touch, touchAt = owned(id).nodes.find(row => row.id === nodeId)?.touchAt;
    const takes = plain(body) && body.quick === true ? { quick: true, ...(Number.isInteger(body.more) && body.more > 0 ? { more: Math.min(body.more, 7) } : {}) } : {};
    queue.push({ boardId: id, nodeId, ...takes, ...(lip ? { lip } : {}), ...(typeof touch === 'string' ? { touch, ...(Array.isArray(touchAt) && touchAt.length ? { touchAt } : {}) } : {}), ...(touchFrom ? { touchFrom } : {}), ...(againCopy ? { againCopy } : {}) }); await update(id, next => { if (typeof touch === 'string') { const card = next.nodes.find(row => row.id === nodeId); delete card.touch; delete card.touchAt; } next.results[nodeId] = { status: 'queued', ...(again ? { again } : {}), ...(lip ? { lipsync: true } : {}) }; });
    if (!pump) pump = drain().finally(() => { pump = null; });
    return { ...view(owned(id)), madeCardId: nodeId };
  }
  // --- casting: a character card that does not hold a person yet (director-canvas-cast.mjs) -----------------------
  const casting = createCanvasCasting({ characters, think: ai?.think, pollMs });
  const making = (id, nodeId) => active?.boardId === id && active.nodeId === nodeId || queue.some(job => job.boardId === id && job.nodeId === nodeId);
  const start = () => { if (!pump) pump = drain().finally(() => { pump = null; }); };
  async function castRun(id, node, body) {
    if (!node.casting) throw fail(409, 'This character already has its face.');
    if (!node.characterId && !(node.prompt || '').trim() && !cleanCastBrief(node.brief)) throw fail(409, 'Write who this character is first.');
    if (making(id, node.id)) throw fail(409, 'This card is already being made.');
    const choice = plain(body.ai) ? { provider: ['claude', 'codex'].includes(body.ai.provider) ? body.ai.provider : 'claude', model: words(body.ai.model, 160), reasoning: words(body.ai.reasoning, 40) } : null;
    queue.push({ boardId: id, nodeId: node.id, choice }); await update(id, next => { next.results[node.id] = { status: 'queued', kind: 'character', candidates: next.results[node.id]?.candidates || [] }; }); start();
    return { ...view(owned(id)), madeCardId: node.id };
  }
  // A picture made twice as large by an upscale model (the app's image editing does it): which job made it, and its file.
  async function upscaled(boardId, source, signal) { const env = owned(boardId).environmentId;
    const began = await imageEdit.upscale(env, { sourceId: sourceId(await imageEdit.source(env, source)) }), started = began?.promptId || began?.job?.promptId;
    if (!ID.test(started || '')) throw fail(502, 'The larger picture could not be started.'); await madeOn(boardId, started);
    const done = await wait(() => imageEdit.getJob(env, started), null, signal, 5 * 60000), index = fileIndex(done, /\.(png|jpe?g|webp)$/i); if (index < 0) throw fail(409, 'The engine finished without a picture.');
    return { started, index }; }
  // A frame of an angle set made twice as large (they are cut from turning videos, 768 pixels wide): its JPEG, or null when
  // it is already large or cannot be made larger here.
  async function largerFrame(boardId, bytes, signal) {
    if (typeof imageEdit?.upscale !== 'function' || typeof readOutput !== 'function') return null;
    const sharpLib = (await import('sharp')).default, meta = await sharpLib(bytes).metadata(); if (Math.max(meta.width || 0, meta.height || 0) >= 2000) return null;
    const { started, index } = await upscaled(boardId, { imageDataUrl: `data:image/${meta.format === 'png' ? 'png' : 'jpeg'};base64,` + bytes.toString('base64'), name: 'Angle.' + (meta.format === 'png' ? 'png' : 'jpg') }, signal);
    return sharpLib(await readOutput(owned(boardId).environmentId, started, index)).jpeg({ quality: 94 }).toBuffer(); }
  // An angle set made before its frames were made larger, brought up to date once; its madeAt changes, so nothing keeps the old frames.
  async function enlargeAngles(boardId, characterId, signal) { const folder = angleFolder(characterId); let set;
    try { set = JSON.parse(await readFile(join(folder, 'set.json'), 'utf8')); } catch { return; }
    let changed = false; for (const row of set.pictures || []) { signal.throwIfAborted(); const larger = await largerFrame(boardId, await readFile(join(folder, row.file)), signal).catch(error => { if (signal.aborted) throw error; return null; });
      if (larger) { await writeFile(join(folder, row.file), larger); changed = true; } }
    if (changed) await writeFile(join(folder, 'set.json'), JSON.stringify({ ...set, madeAt: stamp(), larger: true }, null, 1)); }
  // A character's reference picture made twice as large by an upscale model and kept as that reference instead (the face is
  // not drawn again, so it stays the same face; only the eyes, lashes and skin gain detail). A picture already that large, or an
  // upscale that cannot be done here, leaves the reference as it was: null.
  async function largerReference(boardId, characterId, assetId, role, signal) {
    if (typeof imageEdit?.upscale !== 'function' || typeof readAsset !== 'function') return null;
    const sharpLib = (await import('sharp')).default, meta = await sharpLib(await readAsset(assetId)).metadata(); if (Math.max(meta.width || 0, meta.height || 0) >= 2400) return null;
    const env = owned(boardId).environmentId, { started, index } = await upscaled(boardId, { assetId }, signal);
    let found = null; for (let tries = 0; tries < 20 && !ID.test(found?.assetId || ''); tries += 1) { found = typeof assetOf === 'function' ? await assetOf(env, started, index).catch(() => null) : null; if (!ID.test(found?.assetId || '')) await delay(1500); }
    if (!ID.test(found?.assetId || '')) throw fail(409, 'The library has not listed the larger picture yet.');
    await casting.keepReference(characterId, found.assetId, role); return found.assetId;
  }
  // The reference pictures a character already has, made larger once (characters made before references were made larger).
  async function enlargeCharacter(job) {
    const id = job.boardId, signal = job.controller.signal, card = () => owned(id).nodes.find(row => row.id === job.nodeId);
    const set = change => update(id, next => { if (next.nodes.some(row => row.id === job.nodeId)) change(next); });
    await set(next => { next.results[job.nodeId] = { status: 'running', kind: 'character', candidates: [], startedAt: job.startedAt }; });
    for (const picture of (card()?.pictures || []).filter(item => CANVAS_CAST_ROLES.includes(item.view))) { signal.throwIfAborted();
      const larger = await largerReference(id, card().characterId, picture.assetId, picture.view, signal);
      if (larger) await set(next => { const row = next.nodes.find(item => item.id === job.nodeId); row.pictures = row.pictures.map(item => item.view === picture.view && item.assetId === picture.assetId ? { assetId: larger, view: picture.view } : item); next.layoutRevision += 1; }); }
    await enlargeAngles(id, card().characterId, signal);
    await set(next => { delete next.results[job.nodeId]; });
  }
  // Who the person is is decided once and saved as a draft of the app's Character owner; then three faces are added to
  // the card, each as soon as it is made. After the person chose a face, the same card asks for one more picture of them.
  async function castCharacter(job) {
    if (job.enlarge) return enlargeCharacter(job);
    const id = job.boardId, began = Date.now(), signal = job.controller.signal, card = () => owned(id).nodes.find(row => row.id === job.nodeId), took = () => Math.round((Date.now() - began) / 1000);
    const set = change => update(id, next => { if (next.nodes.some(row => row.id === job.nodeId)) change(next); });
    // Once the face is chosen the Character gets its whole reference set, as the Character menu makes it: the five views of who
    // they are and the two unclothed body views (front and back) that keep the build — abs, arms, collarbones, legs — the same in
    // every scene that shows the body. Each is kept as it is made; one the person does not like is made again in the Character menu.
    if (job.view) { const roles = [...CANVAS_CAST_ROLES], kept = {};
      await set(next => { next.results[job.nodeId] = { status: 'running', kind: 'character', candidates: [], viewing: true, views: [], startedAt: job.startedAt }; });
      // A view that shows the face is made up to three times and held against the chosen face (Character face comparison): it is
      // kept as soon as it is alike enough. Each new try replaces the one before in the Character (the earlier ones stay in its
      // history), so when the last try is not the most alike, the view is left for the person to choose in the Character menu.
      const review = [];
      for (const role of roles) { const front = CANVAS_BACK_OF[role], faced = !front, enough = faced ? CANVAS_FACE_ENOUGH[role] ?? CANVAS_FACE_ENOUGH.default : CANVAS_BODY_ENOUGH, tries = [];
        // A score: the face's likeness; for a back view, how surely the signed-in AI sees the same person from behind, beside the
        // view it was turned from (0–1, all tries so far shown together). Without a way to judge, a try is taken as it is.
        const judge = async assetId => faced ? (typeof faceScore === 'function' ? (await faceScore(card().characterId, [assetId]).catch(() => []))[0]?.score ?? null : null)
          : typeof backJudge === 'function' && kept[front] ? await backJudge({ characterId: card().characterId, role, baseAssetId: kept[front], assetIds: [...tries.map(item => item.assetId), assetId] }).then(verdict => {
            for (const row of verdict?.items || []) { const item = tries.find(one => one.assetId === row.assetId); if (item && Number.isFinite(row.score)) item.score = row.score / 10; }
            const own = (verdict?.items || []).find(row => row.assetId === assetId); return Number.isFinite(own?.score) ? own.score / 10 : null; }).catch(() => null) : null;
        const good = score => score === null || score >= enough;
        for (let attempt = 0; attempt < CANVAS_FACE_TRIES; attempt += 1) {
          const made = await casting.view(owned(id).environmentId, card().characterId, signal, role), score = await judge(made.assetId);
          tries.push({ ...made, score: Number.isFinite(score) ? score : null }); if (good(tries.at(-1).score)) break; }
        const last = tries.at(-1), best = tries.reduce((one, two) => (two.score ?? -Infinity) > (one.score ?? -Infinity) ? two : one, tries[0]);
        let shown = last.assetId;
        if (good(last.score) || best === last) { await casting.approve(card().characterId, last.assetId, role); kept[role] = last.assetId;
          shown = await largerReference(id, card().characterId, last.assetId, role, signal).catch(error => { if (signal.aborted) throw error; return null; }) || last.assetId; } else review.push(role);
        await set(next => { const row = next.nodes.find(item => item.id === job.nodeId); if (!review.includes(role)) row.pictures = [...row.pictures.filter(item => item.view !== role), { assetId: shown, view: role }].slice(0, 16);
          next.results[job.nodeId].views.push(role); next.results[job.nodeId].scores = { ...(next.results[job.nodeId].scores || {}), [role]: tries.map(item => item.score === null ? null : Math.round(item.score * 1000) / 1000) }; next.layoutRevision += 1; }); }
      return set(next => { next.results[job.nodeId] = { status: 'done', kind: 'character', candidates: [], views: next.results[job.nodeId]?.views || [], scores: next.results[job.nodeId]?.scores || {}, ...(review.length ? { review } : {}), took: took(), at: stamp() }; }); }
    await set(next => { next.results[job.nodeId] = { status: 'running', kind: 'character', candidates: next.results[job.nodeId]?.candidates || [], startedAt: job.startedAt }; });
    // A card without a name gets the one the AI suggested for this person (or, failing that, the first words of who it is).
    if (!card().characterId) { const brief = await casting.brief(card(), job.choice, signal), name = (card().title || brief.name || (card().prompt || '').replace(/\s+/g, ' ').trim().slice(0, 24)).trim(), characterId = await casting.draft(owned(id).environmentId, name, brief);
      await set(next => { const row = next.nodes.find(item => item.id === job.nodeId); row.characterId = characterId; row.brief = brief; if (!row.wear && brief.wear) row.wear = brief.wear; if (!row.title) row.title = words(name, 120); next.layoutRevision += 1; }); }
    const face = made => set(next => { const result = next.results[job.nodeId]; result.candidates = [...result.candidates.filter(item => item.assetId !== made.assetId), made].slice(-12); });
    // Faces asked for earlier and not taken in yet (a stop, the app closed mid-way) come first: they were made anyway.
    for (const made of await casting.adopt(card().characterId, signal)) await face(made);
    // The card says how its faces are made. By default, three from one model (Z-Image unless another is chosen): quick. Spread over
    // several models, one face from each model turned on (all of them unless some were turned off): more varied faces, but each
    // model has to be loaded in turn, so it takes minutes. A model that fails does not stop the others; when every one fails, the card says why.
    const chosen = (card().models || []).filter(model => CANVAS_CAST_MODELS.includes(model)), one = chosen[0] || CANVAS_CAST_MODELS[0];
    const models = card().spread === true ? (chosen.length ? chosen : CANVAS_CAST_MODELS) : [one, one, one];
    let made = 0, lastError = null;
    for (const model of models) { let one; try { one = await casting.candidate(owned(id).environmentId, card().characterId, signal, model); } catch (error) { if (error?.code === 'canvas_stopped' || signal.aborted) throw error; lastError = error; continue; }
      made += 1; await face(one); }
    if (!made && lastError) throw lastError;
    await set(next => { next.results[job.nodeId] = { status: 'done', kind: 'character', candidates: next.results[job.nodeId].candidates, took: took(), at: stamp() }; });
  }
  // The person's own decisions on a cast card: which face it is; and whether one more picture made of them is really them.
  async function cast(id, body) {
    const board = owned(id), node = plain(body) && board.nodes.find(row => row.id === body.nodeId), result = node && board.results[node.id];
    if (!node || node.kind !== 'character') throw fail(409, 'Choose a character card.');
    if (making(id, node.id)) throw fail(409, 'This card is still being made. Wait, or stop it first.');
    if (typeof body.assetId === 'string') {
      if (!node.casting || !node.characterId || !(result?.candidates || []).some(item => item.assetId === body.assetId)) throw fail(409, 'Choose one of the faces on this card.');
      const name = await casting.choose(node.characterId, body.assetId, node.title || '', result.candidates.find(item => item.assetId === body.assetId)?.model);
      await update(id, next => { const row = next.nodes.find(item => item.id === node.id); if ((row.prompt || '').trim()) row.about = words(row.prompt.trim(), 2000); delete row.casting; delete row.brief; delete row.prompt; row.pictures = [{ assetId: body.assetId, view: 'front' }]; const face = result.candidates.find(item => item.assetId === body.assetId); if (face.size) row.size = face.size; if (!row.title) row.title = words(name, 120); delete next.results[node.id]; next.layoutRevision += 1; });
      if (body.more !== false) { queue.push({ boardId: id, nodeId: node.id, view: true }); await update(id, next => { next.results[node.id] = { status: 'queued', kind: 'character', candidates: [], viewing: true }; }); start(); }
    } else if (typeof body.approve === 'string' || body.discard === true) {
      if (!result?.view || body.approve && result.view.assetId !== body.approve) throw fail(409, 'This picture is no longer waiting for an answer.');
      if (body.approve) { await casting.approve(node.characterId, result.view.assetId, result.view.role);
        const shown = await largerReference(id, node.characterId, result.view.assetId, result.view.role, AbortSignal.timeout(5 * 60000)).catch(() => null) || result.view.assetId;
        await update(id, next => { const row = next.nodes.find(item => item.id === node.id); if (!row.pictures.some(item => item.assetId === shown)) row.pictures = [...row.pictures, { assetId: shown, view: result.view.role }].slice(0, 12); delete next.results[node.id]; next.layoutRevision += 1; }); }
      else await update(id, next => { delete next.results[node.id]; });
    } else if (body.enlarge === true) {
      // (No button: characters made before references were made larger are brought up to date once.)
      if (!node.characterId || node.casting) throw fail(409, 'Choose a card that holds a chosen person.');
      queue.push({ boardId: id, nodeId: node.id, enlarge: true }); await update(id, next => { next.results[node.id] = { status: 'queued', kind: 'character', candidates: [] }; }); start();
    } else throw fail(400, 'Choose a face, or answer about the new picture.');
    return view(owned(id));
  }
  // Files of a canvas no card uses any more (earlier passes, takes put away, joins made again) are deleted, from the canvas and
  // from the disk. A file is kept when its id is anywhere in the canvas (a card, a result, an earlier take, a request's note).
  async function sweep(id) { const board = owned(id); if (board.state?.active || board.state?.queued?.length) throw fail(409, 'Wait until nothing is being made on this canvas.');
    const { files, ...rest } = board, text = JSON.stringify(rest), gone = Object.keys(files || {}).filter(key => !text.includes(key)); if (!gone.length) return { removed: 0, bytes: 0 };
    const paths = gone.map(key => ({ key, path: filePath(board, key), bytes: Number(files[key]?.bytes) || 0 }));
    await update(id, Object.assign(next => { for (const key of gone) delete next.files[key]; }, { quiet: true }));
    let removed = 0, bytes = 0; for (const row of paths) { try { await rm(row.path, { force: true }); removed += 1; bytes += row.bytes; } catch {} await rm(join(fileRoot, board.id, 'thumbs', row.key + '.jpg'), { force: true }).catch(() => {}); }
    return { removed, bytes }; }
  async function stop(id, body) {
    owned(id); const nodeId = plain(body) && body.nodeId, waiting = queue.findIndex(job => job.boardId === id && (!nodeId || job.nodeId === nodeId));
    for (let index = queue.length - 1; index >= 0; index--) if (queue[index].boardId === id && (!nodeId || queue[index].nodeId === nodeId)) { const [job] = queue.splice(index, 1); await update(id, next => { const kept = next.results[job.nodeId]?.candidates || []; if (kept.length) next.results[job.nodeId] = { status: 'done', kind: 'character', candidates: kept }; else delete next.results[job.nodeId];
      // A remake stopped before it began gives the card back what it had: the earlier take made for it goes back in (stopped, it was
      // left empty — its picture only in a "· 이전" copy, and copies of copies piled up as the AI asked again).
      const back = job.againCopy && next.results[job.againCopy]?.earlier ? next.results[job.againCopy] : null;
      if (back && !kept.length) { const { earlier, ...was } = back; next.results[job.nodeId] = was; delete next.results[job.againCopy]; next.nodes = next.nodes.filter(node => node.id !== job.againCopy); next.wires = next.wires.filter(wire => wire.from !== job.againCopy && wire.to !== job.againCopy); for (const group of next.groups || []) group.nodeIds = group.nodeIds.filter(key => key !== job.againCopy); } }); }
    if (active?.boardId === id && (!nodeId || active.nodeId === nodeId)) active.controller.abort();
    return { stopped: waiting >= 0 || Boolean(active), ...view(owned(id)) };
  }

  // --- covers: display pictures of a character, made from the Character menu (see CANVAS_COVER_THEMES) ----------------------
  const covering = new Map(); let coverBusy = null;
  async function coverAsset(env, promptId, index) { for (let tries = 0; tries < 20; tries += 1) { const found = typeof assetOf === 'function' ? await assetOf(env, promptId, index).catch(() => null) : null; if (ID.test(found?.assetId || '')) return found.assetId; await delay(1500); } throw fail(409, 'The picture was made but the library did not list it.'); }
  async function makeCovers(characterId, theme, asked, choice) {
    const state = covering.get(characterId), signal = state.controller.signal, character = (await characters('GET', `/characters/${characterId}`))?.character;
    // Where the pictures are made: the character's own place, else the one its pictures were made in, else the one asked for.
    const env = [character?.environmentId, ...(character?.jobs || []).map(job => job?.environmentId).reverse(), state.environmentId].find(value => ID.test(value || '')), refs = character?.references || {}, face = refs.portrait?.approved ? refs.portrait.assetId : '', body = refs.front?.approved ? refs.front.assetId : '';
    if (!face) throw fail(409, 'Approve this character\'s face close-up first: the display picture is made from it.');
    if (!env) throw fail(409, 'Choose where pictures are made for this character (its image model settings) first.');
    // What a canvas knows about this person — who they are and what they usually wear — helps imagine them.
    const card = [...boards.values()].flatMap(board => board.nodes).find(node => node.kind === 'character' && node.characterId === characterId && (node.about || node.wear));
    // (The pictures a display picture is made through are written on the latest canvas of this character, so the library keeps them out.)
    const coverBoard = [...boards.values()].filter(board => board.nodes.some(node => node.kind === 'character' && node.characterId === characterId)).sort((p, q) => String(q.updatedAt).localeCompare(String(p.updatedAt)))[0]?.id || '';
    let concepts = [];
    if (typeof ai?.think === 'function') concepts = readCoverConcepts(await ai.think({ provider: choice?.provider || 'claude', model: choice?.model || '', reasoning: choice?.reasoning || '', prompt: coverConceptPrompt({ theme, words: asked, about: card?.about, wear: card?.wear, gender: character.appearance?.gender }), attachments: [], signal }).catch(error => { if (signal.aborted) throw error; return ''; }));
    if (concepts.length < 3) concepts = [...concepts, ...CANVAS_COVER_FALLBACK[theme].map(([place, person]) => [place, asked ? `${person}; ${asked}` : person])].slice(0, 3);
    // The sensual mood shows the body, so the person is taken from the upper-body view when there is one; otherwise from the face.
    const from = theme === 'sensual' && body ? body : face, reference = sourceId(await imageEdit.source(env, { assetId: from }));
    for (const [place, person] of concepts) {
      try {
        const began = await imageGenerate(env, { settings: { recipeId: CANVAS_IMAGE_RECIPE, prompt: `${place}\n\nThis picture shows the place alone, with nobody in it. Vertical photograph, the space in the middle left open for one person seen from the waist up.`, width: 1024, height: 1536, generation: { seed: seed() } }, name: 'Character display · scene' }), first = began?.prompt_id || began?.job?.promptId;
        if (!ID.test(first || '')) throw fail(502, 'The picture could not be started.'); await madeOn(coverBoard, first);
        const scene = await wait(() => imageJob(env, first), null, signal, 15 * 60000), at = fileIndex(scene, /\.(png|jpe?g|webp)$/i); if (at < 0) throw fail(409, 'The engine finished without a picture.');
        const source = sourceId(await imageEdit.source(env, { assetId: await coverAsset(env, first, at) }));
        const told = `The person from the second picture is in this place: ${person}. Seen from about the waist or chest up, the face clear and turned toward the camera. The person is that person: the same face, the same hair (its length, its cut, its colour), the same build and skin.${coverWorn(character.appearance?.gender) ? ' ' + coverWorn(character.appearance.gender) : ''} Photorealistic, natural light that matches the place.`;
        const started = (await imageEdit.generate(env, { sourceId: source, operation: 'modify', engine: CANVAS_EDIT_ENGINE, maskDataUrl: 'data:image/png;base64,' + canvasWhitePng(1024, 1536).toString('base64'), referenceSourceId: reference, replacementPrompt: withCleanSkin(told) }))?.job, promptId = started?.promptId;
        if (!ID.test(promptId || '')) throw fail(502, 'The picture could not be started.'); await madeOn(coverBoard, promptId);
        const done = await wait(() => imageEdit.getJob(env, promptId), null, signal, 15 * 60000), index = fileIndex(done, /\.(png|jpe?g|webp)$/i); if (index < 0) throw fail(409, 'The engine finished without a picture.');
        const assetId = await coverAsset(env, promptId, index); await characters('POST', `/characters/${characterId}/cover`, { add: { assetId, theme } }); state.made.push(assetId);
      } catch (error) { if (signal.aborted || error?.code === 'canvas_stopped') throw error; state.error = words(error?.message || 'This picture could not be made.', 300); }
    }
    if (!state.made.length) throw fail(409, state.error || 'No display picture could be made.');
  }
  async function covers(method, body, query) {
    const characterId = (method === 'GET' ? query?.get?.('characterId') ?? query?.characterId : body?.characterId) || '';
    if (!ID.test(characterId)) throw fail(400, 'Choose a character.'); if (typeof characters !== 'function') throw fail(503, 'Characters cannot be reached here.');
    const read = async () => { const character = (await characters('GET', `/characters/${characterId}`))?.character || {}, state = covering.get(characterId);
      return { characterId, covers: character.covers || [], coverId: character.coverId || '', ready: Boolean(character.references?.portrait?.approved), ...(state ? { making: { status: state.status, theme: state.theme, made: state.made.length, ...(state.error ? { error: state.error } : {}) } } : {}) }; };
    if (method === 'GET') return read();
    if (body?.use !== undefined) { await characters('POST', `/characters/${characterId}/cover`, { use: typeof body.use === 'string' ? body.use : '' }); return read(); }
    if (body?.stop === true) { covering.get(characterId)?.controller.abort(); return read(); }
    const theme = Object.hasOwn(CANVAS_COVER_THEMES, body?.theme) ? body.theme : 'normal', asked = words(body?.words, 400).replace(/[\r\n]+/g, ' ').trim();
    if (coverBusy) throw fail(409, coverBusy === characterId ? 'Display pictures of this character are being made.' : 'Display pictures of another character are being made. Wait for them first.');
    const state = { status: 'running', theme, made: [], controller: new AbortController(), ...(ID.test(body?.environmentId || '') ? { environmentId: body.environmentId } : {}) }; covering.set(characterId, state); coverBusy = characterId;
    makeCovers(characterId, theme, asked, plain(body?.choice) ? body.choice : null).then(() => { state.status = 'done'; }, error => { state.status = state.controller.signal.aborted ? 'stopped' : 'failed'; if (!state.controller.signal.aborted) state.error = words(error?.message || 'This could not be made.', 300); }).finally(() => { coverBusy = null; });
    return read();
  }

  // Asked in place: an AI answers with steps and the canvas takes them (director-canvas-ai.mjs).
  // What was learned about the models on the way: kept beside the canvases, read before every later request, and open to the person.
  const lessonPath = join(directory, 'lessons.json'); let lessonList = []; try { const kept = JSON.parse(await readFile(lessonPath, 'utf8')); if (Array.isArray(kept)) lessonList = kept.filter(row => typeof row === 'string' && row.trim()).map(row => row.trim().slice(0, 300)).slice(0, 60); } catch {}
  const saveLessons = async () => { const temp = lessonPath + '.tmp'; await writeFile(temp, JSON.stringify(lessonList, null, 1)); await rename(temp, lessonPath); };
  const learn = async text => { const line = words(text, 300).trim(); if (!line || lessonList.some(row => row.toLowerCase() === line.toLowerCase())) return; lessonList = [...lessonList, line].slice(-60); await saveLessons(); };
  // A canvas tied to a scene of a story is told the scene's bible with everything else it is told.
  // The spots of the set a story scene is shot in that the scene uses, as place cards on its canvas: the painted picture of each spot
  // brought in, a spot no longer used taken out (when nothing was made from it), the scene's place and the set note kept to match.
  // (The AI asked the person to add a spot the set already had: it could not bring one in itself.)
  // A Set studio place for a story scene: its stage cameras with their pictures (blender-stage.mjs), from its newest version.
  async function stageOf(setId) {
    if (typeof blenderHouse !== 'function') throw fail(503, 'Set studio is not connected.');
    const get = path => blenderHouse({ path: '/api/blender-houses/' + path, method: 'GET', body: {}, query: new URLSearchParams() });
    const [house, stage] = await Promise.all([get(encodeURIComponent(setId)), get(encodeURIComponent(setId) + '/stage')]);
    return { id: setId, name: house.data?.plan?.name || house.data?.name || '세트', cameras: stage.data?.cameras || [] };
  }
  async function stageBytes(camera) { const { handle } = (await blenderHouse({ path: '/api/blender-houses/' + camera.setId + '/' + camera.file, method: 'GET', body: {}, query: new URLSearchParams() })).file; try { return await handle.readFile(); } finally { await handle.close(); } }
  // The stage cameras a scene's cut list needs, brought onto its canvas as place cards (and the place cards of cameras it no longer
  // uses taken out, when nothing was made from them); the scene's place and the stage note kept to match.
  // A cut's new shot, chosen by the person on the canvas when the bible's would not come out, written back into the story: the
  // step keeps its intent, gets the new shot (and what is seen, when that changed) and a note of what changed in the making.
  async function writeBible(boardId, rows) {
    const board = owned(boardId); if (!board.story) throw fail(409, 'This canvas is not made from a story scene.');
    const story = stories.get(board.story.storyId); if (!story) throw fail(404, 'The story of this scene was not found.');
    const wrote = [], episodes = story.episodes.map(episode => ({ ...episode, scenes: episode.scenes.map(scene => { if (scene.id !== board.story.sceneId) return scene;
      const key = (scene.cuts || []).length ? 'cuts' : 'flow';   // the scene's direction when it has one, else its flow
      return { ...scene, [key]: scene[key].map((cut, index) => { const row = rows.find(item => item.step === index + 1); if (!row) return cut; wrote.push(index + 1);
        return { ...cut, ...(row.shot ? { shot: row.shot } : {}), ...(row.text ? { text: row.text } : {}), changed: [cut.shot && row.shot && cut.shot !== row.shot ? `전: ${cut.shot}` : '', row.why].filter(Boolean).join(' — ').slice(0, 300) }; }) }; }) }));
    if (!wrote.length) throw fail(400, 'No step of the scene\'s flow was named.');
    await stories.change(story.id, { episodes }, 'ai', 'a cut\'s shot changed while making the scene');
    return wrote;
  }
  async function bringStage(boardId, wanted) {
    const board = owned(boardId); if (!board.story) throw fail(409, 'This canvas is not made from a story scene.');
    const brief = stories.sceneBrief(board.story.storyId, board.story.sceneId), place = brief.scene.place; if (!place?.setId) throw fail(409, 'The scene has no Set studio place.');
    const stage = await stageOf(place.setId), asked = [...new Set(wanted.map(name => String(name).trim()))], names = asked.filter(name => stage.cameras.some(camera => camera.name === name));
    const missing = asked.filter(name => !names.includes(name));
    const prefix = `장소 · ${stage.name} · `, nameOf = node => node.kind === 'image' && (node.title || '').startsWith(prefix) ? node.title.slice(prefix.length) : null;
    const ops = [], have = new Map(board.nodes.filter(node => nameOf(node)).map(node => [nameOf(node), node]));
    for (const name of names) { if (have.has(name)) continue; const camera = stage.cameras.find(row => row.name === name), file = await keepFile(board.id, await stageBytes(camera), 'image/png', `장소 ${name}.png`);
      ops.push({ op: 'add', ref: 's' + ops.length, kind: 'image', title: `${prefix}${name}`.slice(0, 120), x: -460, y: ops.length * 300, ratio: '3:2', fileId: file.fileId }); }
    for (const [name, node] of have) if (!names.includes(name) && !board.wires.some(wire => wire.from === node.id)) ops.push({ op: 'remove', id: node.id });
    const note = board.nodes.find(node => node.kind === 'text' && /^(?:무대|Stage|세트|Set) ·/.test(node.title || '')), text = canvasStageNote(stage, names);
    ops.push(note ? { op: 'set', id: note.id, fields: { text, title: `무대 · ${stage.name}`.slice(0, 120) } } : { op: 'add', ref: 'setnote', kind: 'text', title: `무대 · ${stage.name}`.slice(0, 120), x: -460, y: ops.length * 300, text });
    await apply(board.id, { revision: owned(board.id).revision, ops });
    const story = stories.get(board.story.storyId), episodes = story.episodes.map(episode => ({ ...episode, scenes: episode.scenes.map(scene => scene.id === board.story.sceneId ? { ...scene, place: { setId: place.setId, cameras: names } } : scene) }));
    await stories.change(story.id, { episodes }, 'ai', 'the stage cameras the scene uses');
    return { cameras: names, missing };
  }
  async function houseAction(boardId, action, entry){
    const id=action.id, signal=entry.controller.signal, base='/api/blender-houses';
    const call=(path,method='GET',body={},query={})=>blenderHouse({path:base+path,method,body,query:new URLSearchParams(query),signal});
    // Scene production (scene-production.mjs; the Stories screen's "Make this scene"): a story scene made by code from its
    // approved direction. The scene is this canvas's (board.story) unless storyId and sceneId are given.
    if(/^production/.test(action.action)){
      if(!production)throw fail(503,'Scene production is not connected.');
      const board=owned(boardId),storyId=String(action.storyId||board.story?.storyId||''),sceneId=String(action.sceneId||board.story?.sceneId||'');
      const said=row=>row?['production '+row.id+' · '+row.state+(row.step?' · '+row.step:'')+(row.error?' · '+row.error:''),...(row.problems||[]).slice(0,10).map(p=>'problem: '+p),...(row.cuts||[]).map(c=>'C'+c.no+' '+c.title+' · '+c.status+(c.error?' · '+c.error:'')),row.boardId?'its canvas: '+row.boardId:''].filter(Boolean).join('\n'):'no production of this scene yet';
      const ask=(path,method='GET',body={})=>production.handle({method,path:'/api/canvas/productions'+path,body,query:new URLSearchParams(method==='GET'&&!path?{storyId,sceneId}:{})}).then(r=>r.data);
      const current=async()=>action.productionId?await ask('/'+encodeURIComponent(action.productionId)):(await ask('')).items?.[0]||null;
      if(action.action==='production')return said(await current());
      if(action.action==='production-start'){const row=await ask('','POST',{storyId,sceneId,note:String(action.note||''),ai:{provider:entry.provider||'claude',...canvasAiChoice(entry)}});return 'scene production started: the plan, the room check and the scene outfits come first (a few minutes); the person approves the outfits on the Stories screen (or here, production-approve-outfits when they say so).\n'+said(row);}
      const row=await current();if(!row)throw fail(409,'This scene has no production yet: production-start first.');
      const path='/'+encodeURIComponent(row.id);
      if(action.action==='production-approve-outfits')return said(await ask(path+'/approve-outfits','POST'));
      if(action.action==='production-replan')return said(await ask(path+'/replan','POST',{note:String(action.note||'')}));
      if(action.action==='production-redo')return said(await ask(path+'/cuts/'+Math.max(1,Math.round(Number(action.cut)||0))+'/redo','POST',{note:String(action.note||'')}));
      if(action.action==='production-stop')return said(await ask(path+'/stop','POST'));
      if(action.action==='production-go')return said(await ask(path+'/go','POST'));
    }
    if(action.action==='engine')return (await call('/engine','POST')).data.ready?'Blender ready':'Blender unavailable';
    if(action.action==='palette')return JSON.stringify((await call('/materials')).data.preset);
    if(action.action==='design')return JSON.stringify((await call('/design','POST',{brief:action.brief,provider:entry.provider})).data);
    if(action.action==='search'){
      const result=await call('/materials/search','GET',{}, {provider:action.provider||'polyhaven',kind:action.kind||'texture',q:shortHouseTerm(action.q)});
      return result.data.items.slice(0,12).map(m=>m.provider+' / '+m.id+' · '+m.name).join('\n')||'0 results';
    }
    if(action.action==='list')return (await call('')).data.items.filter(h=>!h.versionOf||h.newest).slice(0,40).map(h=>h.name+' · '+h.state+(h.versions?' · newest of '+h.versions+' versions':'')+' · #director/blender?house='+h.id).join('\n')||'0 houses';
    // Set studio parity: the plan for blocking, and making a take real (the same server path as the screen).
    if(action.action==='plan'){
      const target='/'+id+'/plan';
      let plan=(await call(target)).data;
      if(!plan.ready&&!plan.running)plan=(await call(target,'POST')).data;
      for(let i=0;i<60&&!plan.ready;i+=1){await new Promise(resolve=>setTimeout(resolve,2000));plan=(await call(target)).data;}
      if(!plan.ready)throw fail(504,'The plan could not be drawn.');
      const {handle,mime}=(await call('/'+id+'/plan.png')).file;
      try{const kept=await keepFile(boardId,await handle.readFile(),mime,'plan.png');await apply(boardId,{revision:owned(boardId).revision,ops:[{op:'add',kind:'image',ref:'house',title:'평면도 · '+id.slice(0,8),fileId:kept.fileId,ratio:'1:1'}]});}finally{await handle.close();}
      const p=plan.plan||{};
      return 'plan on the board · bounds '+JSON.stringify(p.bounds)+' · image '+JSON.stringify(p.image)+' · grid step '+(p.grid?.step??'')+' m'+
        ((p.cameras||[]).length?' · set cameras (performance camera to film the wide shot from one): '+p.cameras.map(c=>c.name+' at '+JSON.stringify(c.at.slice(0,2))+' looking '+c.heading+'°').join('; '):'');
    }
    // A card the app fills by itself (a realization, an acting clip): it comes onto the board at once and shows the time
    // running like any card being made, and the finished video fills that same card (it used to appear only at the end).
    // The request ends once the work has started, so the app, not the AI, watches it ("read" gives the work's state).
    // (into: an existing card to fill instead of a new one — a stage cut fills the cut's own video card.)
    async function follow(title,ratio,read,what,kind='video',into=null){
      const placed=into?null:await apply(boardId,{revision:owned(boardId).revision,ops:[{op:'add',kind,ref:'follow',title,ratio}]});
      const nodeId=into||placed?.refs?.follow,startedAt=stamp();
      const mark=async result=>{if(!nodeId||!boards.has(boardId))return false;let here=false;await update(boardId,next=>{const node=next.nodes.find(row=>row.id===nodeId);if(!node)return;here=true;
        if(result.assetId){node.assetId=result.assetId;delete next.results[nodeId];next.layoutRevision=(next.layoutRevision||0)+1;}else next.results[nodeId]=result;});return here;};
      await mark({status:'running',startedAt,realize:what});
      void (async()=>{
        for(let i=0;i<160;i+=1){
          await new Promise(resolve=>setTimeout(resolve,10000).unref?.());
          const now=await read().catch(()=>null);
          if(!now||now.status==='failed'){await mark({status:'failed',error:String(now?.error||'It stopped.').slice(0,300),at:stamp()});return;}
          if(now.assetId){await mark({assetId:now.assetId});return;}
          // A card taken off the board is no longer watched.
          if(!(await mark({status:'running',startedAt,realize:what,...(now.step?{step:now.step}:{}),...(Number.isFinite(now.percent)?{percent:now.percent}:{})})))return;
        }
        await mark({status:'failed',error:'It took too long.',at:stamp()});
      })().catch(()=>{});
    }
    const quiet=path=>blenderHouse({path:base+path,method:'GET',body:{},query:new URLSearchParams()});
    if(action.action==='realize'){
      const acting=typeof action.actingId==='string'&&action.actingId?action.actingId:typeof action.actingAssetId==='string'?action.actingAssetId:'';
      const started=(await call('/'+id+'/realize','POST',{camera:['close','two'].includes(action.camera)?action.camera:'wide',...(action.characterId?{characterId:action.characterId}:{}),...(action.prompt?{prompt:action.prompt}:{}),...(acting?{actingAssetId:acting}:{}),...(typeof action.partnerCharacterId==='string'&&action.partnerCharacterId?{partnerCharacterId:action.partnerCharacterId}:{}),...(typeof action.outfitId==='string'?{outfitId:action.outfitId}:{}),...(typeof action.partnerOutfitId==='string'?{partnerOutfitId:action.partnerOutfitId}:{})})).data;
      const name=(await call('/'+id).catch(()=>null))?.data?.plan?.name||id.slice(0,8);
      await follow(name+' · 실사화 · '+(started.character||''),'3:2',async()=>{
        const row=((await quiet('/'+id+'/realize')).data.records||[]).find(r=>r.id===started.id);
        if(!row||['failed','missing'].includes(row.status))return {status:'failed',error:row?.error||'The realization stopped.'};
        return {status:row.status,step:row.step,percent:row.progress?.percent,...(row.status==='done'&&row.assetId?{assetId:row.assetId}:{})};
      },started.id);
      return 'realization started · '+started.camera+' · '+(started.character||'')+(acting?' · acting '+acting:'')+' · record '+started.id+' · its card is on the board now and shows the time running; the finished video fills that card by itself (about 4–7 minutes); do not add it again';
    }
    // A stage cut (base stage, step 2): a cut seen from a stage camera in which someone moves — comes out of a door, walks, sits or stops, gets up —
    // made in one go on the Set studio: the shoot with a gray stand-in on that stage camera (the start, the seat and the way the
    // body faces read from the set's plan), its pillar guide, the realization with the stage picture as its place and the words
    // written from the cut, and the finished video filling the cut's own video card (or a new card). Asked once.
    if(action.action==='stage-cut'){
      const performance=plain(action.performance)?{...action.performance}:null;if(!performance)throw fail(400,'Give the performance: start, how it begins and ends (seat or stop), heading, height and the character.');
      // A cut with its own cameras (performance.shots: keys round the people) is realized with them; without them, from the
      // stage camera as before. (Until 2026-11-30 every stage cut was the fixed stage wide.)
      const shots=Array.isArray(performance.shots)&&performance.shots.length?performance.shots:null,shotIndex=shots?Math.max(0,Math.min(shots.length-1,Number(action.shot)||0)):-1;
      if(!shots&&(typeof action.camera!=='string'||!action.camera.trim()))throw fail(400,'Name the stage camera the cut is seen from, or give the cut its own cameras (performance.shots).');
      const cut=typeof action.cut==='string'?owned(boardId).nodes.find(row=>row.id===action.cut&&row.kind==='video'):null;
      // The stand-in: a built-in gray mannequin of the build asked for (regular unless said).
      if(!performance.actorId){const builds={slim:'마른 체형',regular:'보통 체형',athletic:'근육형',big:'큰 체격'},want='마네킹 · 남자 · '+(builds[action.build]||builds.regular);
        const items=(await call('','GET',{},{view:'library'})).data.items||[],actor=items.find(row=>row.kind==='actor'&&row.state==='ready'&&row.name===want)||items.find(row=>row.kind==='actor'&&row.state==='ready'&&/^마네킹/.test(row.name||''));
        if(!actor)throw fail(409,'No gray stand-in is ready in Set studio.');performance.actorId=actor.id;}
      // place: a picture card of the same stage camera dressed for the scene (props laid in): the cut is realized in it instead of
      // the bare stage picture, so what lies about the room stays the same as in the cuts made from pictures. (The towel scene,
      // 2026-11-29: the moving cuts would have lost the suitcase, the shirt and the phone.)
      let dressed=null;
      if(typeof action.place==='string'&&action.place){const got=await assetFor(boardId,{nodeId:action.place}).catch(()=>null);
        if(!got?.assetId||got.kind!=='image')throw fail(409,'The place card has no finished picture yet: make it first, then the cut.');dressed=got.assetId;}
      // A shoot made already (its first frame drawn on for a start picture) is reused as it is.
      const take=typeof action.take==='string'&&action.take?{id:action.take}:(await call('/performances','POST',{requestId:randomUUID(),name:(cut?.title||action.name||'무대 컷').slice(0,80),performance:{...performance,setId:id,...(typeof action.camera==='string'&&action.camera.trim()?{camera:action.camera.trim()}:{})}})).data;
      // (What runs after this answer is not tied to it: the shoot and the realization take minutes.)
      const loose=(path,method='GET',body={})=>blenderHouse({path:base+path,method,body,query:new URLSearchParams()});
      let realized=null,placing=dressed&&!shots?'wait':'done',known=new Set();
      await follow((cut?.title||('무대 컷 · '+action.camera)).slice(0,120),'3:2',async()=>{
        if(!realized){const now=(await loose('/'+take.id)).data;
          if(now.state==='failed'||now.error)return {status:'failed',error:now.error||'The shoot stopped.'};
          if(!now.model||now.state!=='ready')return {status:'running',step:'shoot'};
          // The dressed place picture becomes the shoot's place picture first (made from that picture, then kept).
          if(placing==='wait'){const begun=(await loose('/'+take.id+'/room','POST',{camera:'wide',pictureAssetId:dressed})).data;known=new Set((begun.candidates||[]).map(c=>c.id));placing='making';return {status:'running',step:'place'};}
          if(placing==='making'){const room=(await loose('/'+take.id+'/room')).data;
            if(room.running)return {status:'running',step:'place'};
            const made=(room.candidates||[]).find(c=>!known.has(c.id)&&c.picture===dressed);
            if(!made)return {status:'failed',error:room.error||'The dressed place picture could not be set on the shoot.'};
            await loose('/'+take.id+'/room','POST',{camera:'wide',keep:made.id});placing='done';return {status:'running',step:'place'};}
          // A directed camera leads with the cut's direction and lines; the stage wide keeps its own words and adds the cut's.
          const said=Array.isArray(action.lines)?action.lines.filter(l=>plain(l)&&typeof l.line==='string').slice(0,6):[];
          let startAssetId='';if(shots&&typeof action.start==='string'&&action.start){const got=await assetFor(boardId,{nodeId:action.start}).catch(()=>null);if(got?.assetId&&got.kind==='image')startAssetId=got.assetId;}
          realized=(await loose('/'+take.id+'/realize','POST',{camera:shots?'shot-'+shotIndex:'wide',...(shots?{...(typeof action.prompt==='string'&&action.prompt.trim()?{direction:action.prompt.trim().slice(0,2000)}:{}),...(said.length?{lines:said}:{}),...(startAssetId?{startAssetId}:{})}:typeof action.prompt==='string'&&action.prompt.trim()?{extra:action.prompt.trim().slice(0,1500)}:{}),...(performance.characterId?{characterId:performance.characterId}:{}),...(performance.outfitId?{outfitId:performance.outfitId}:{}),...(shots&&performance.partner?.characterId?{partnerCharacterId:performance.partner.characterId}:{})})).data;
          return {status:'running',step:'guide'};}
        const row=((await loose('/'+take.id+'/realize')).data.records||[]).find(r=>r.id===realized.id);
        if(!row||['failed','missing'].includes(row.status))return {status:'failed',error:row?.error||'The realization stopped.'};
        return {status:row.status,step:row.step,percent:row.progress?.percent,...(row.status==='done'&&row.assetId?{assetId:row.assetId}:{})};
      },take.id,'video',cut?.id||null);
      return 'stage cut started · shoot '+take.id+(shots?' with its own camera '+(shots[shotIndex].name||('shot-'+shotIndex)):' on stage camera '+action.camera)+(dressed?' · in the dressed place picture':'')+(cut?' · filling the card "'+cut.title+'"':'')+' · the shoot, its guide and the realization run by themselves (about 5–8 minutes) and the finished video fills the card; do not make it again';
    }
    // Place pictures (Set studio parity): the take's wide clay set restyled into a photograph of the room.
    if(action.action==='room'){
      const r=(await call('/'+id+'/room','GET',{},{camera:'wide'})).data;
      return ['place picture · '+(r.kept?'kept '+r.kept:'none kept')+(r.running?' · being made ('+(r.step||'')+(r.attempt?' '+r.attempt+'/'+r.attempts:'')+')':''),
        ...(r.candidates||[]).slice(0,6).map(c=>c.id+' · '+(c.aligned?'lines up with the clay set':'framing moved')+(c.style?' · '+c.style.slice(0,80):'')),
        r.look?'set look: '+r.look.slice(0,160):'',r.error?'error: '+r.error:''].filter(Boolean).join('\n');
    }
    if(action.action==='room-make'){
      const picture=typeof action.pictureId==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(action.pictureId)?action.pictureId:'';
      const begun=(await call('/'+id+'/room','POST',{camera:'wide',...(picture?{pictureAssetId:picture}:{}),...(typeof action.style==='string'&&action.style.trim()?{style:action.style.trim().slice(0,600)}:{}),...(action.design===true?{design:true}:{})})).data;
      const known=new Set((begun.candidates||[]).map(c=>c.id));
      // The new pictures come onto the board by themselves when they are made (the first clay render of a take takes a few minutes).
      void (async()=>{
        for(let i=0;i<120;i+=1){
          await new Promise(resolve=>setTimeout(resolve,5000).unref?.());
          const now=(await quiet('/'+id+'/room').catch(()=>null))?.data;
          if(!now||now.running)continue;
          for(const c of (now.candidates||[]).filter(c=>!known.has(c.id)).reverse()){
            const {handle,mime}=(await quiet('/'+id+'/'+c.file)).file;
            try{const kept=await keepFile(boardId,await handle.readFile(),mime,c.file);await apply(boardId,{revision:owned(boardId).revision,ops:[{op:'add',kind:'image',ref:'room',title:'장소 사진 · '+c.id+(c.aligned?'':' · 구도 어긋남'),fileId:kept.fileId,ratio:'3:2'}]});}finally{await handle.close();}
          }
          return;
        }
      })().catch(()=>{});
      return 'place picture being made for the take\'s wide camera; the pictures come onto the board by themselves (about 15 s each, a few minutes more the first time while Blender films the clay set). Show the person the one that lines up and keep it with room-keep when they agree.';
    }
    if(action.action==='room-keep'){
      const keep=typeof action.keep==='string'&&/^[0-9a-f]{8}$/.test(action.keep)?action.keep:null;
      const r=(await call('/'+id+'/room','POST',{camera:'wide',keep})).data;
      return keep?'place picture '+r.kept+' kept: wide realizations of this take draw the room from it, and the set\'s next takes are styled with its words':'no place picture in use for this take now';
    }
    // Stage pictures (Set studio parity, blender-stage.mjs): a chosen picture becomes a camera of the set (id = the set).
    const stageCard=async(file,title)=>{const {handle,mime}=(await call('/'+id+'/'+file)).file;try{const kept=await keepFile(boardId,await handle.readFile(),mime,file);await apply(boardId,{revision:owned(boardId).revision,ops:[{op:'add',kind:'image',ref:'house',title,fileId:kept.fileId,ratio:'3:2'}]});}finally{await handle.close();}};
    if(action.action==='stage'){
      const st=(await call('/'+id+'/stage')).data;
      return [st.saving?'saving: '+(st.saving.running?'running':'done')+(st.saving.setId?' · new set '+st.saving.setId:'')+(st.saving.error?' · error '+st.saving.error:''):'',
        ...(st.cameras||[]).map(c=>'stage camera '+c.name+' · '+c.zoom+'x · '+c.lens+' mm · error '+c.percent+'% · in set '+c.setId)].filter(Boolean).join('\n')||'no stage cameras in this set yet';
    }
    if(action.action==='stage-points'){
      const kinds=['door','wall','window'].includes(action.kind)?[action.kind]:['door','wall'];
      const points=(await call('/'+id+'/stage','POST',{op:'points'})).data.points.filter(p=>kinds.includes(p.kind));
      return 'set points (number · name · x,y,z in metres):\n'+points.map(p=>p.id+' · '+p.en+' · '+p.at.join(',')).join('\n');
    }
    if(action.action==='stage-grid'){
      const picture=typeof action.pictureId==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(action.pictureId)?action.pictureId:'';
      if(!picture)throw fail(400,'Choose the Assets picture (pictureId).');
      const g=(await call('/'+id+'/stage','POST',{op:'grid',pictureAssetId:picture})).data;
      await stageCard(g.file,'무대 사진 격자 · '+g.width+'×'+g.height);
      return 'the picture with a pixel grid is on the board ('+g.width+'x'+g.height+', a line every '+g.step+' px, numbers in picture pixels); look at it with see and read where each set point is';
    }
    if(action.action==='stage-solve'){
      const picture=typeof action.pictureId==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(action.pictureId)?action.pictureId:'';
      const pairs=Array.isArray(action.pairs)?action.pairs.slice(0,40).map(p=>({point:Number(p?.point),x:Number(p?.x),y:Number(p?.y)})):[];
      const r=(await call('/'+id+'/stage','POST',{op:'solve',pictureAssetId:picture,pairs})).data;
      await stageCard(r.overlay.split('/').pop(),'무대 카메라 겹쳐 보기 · 오차 '+r.camera.percent+'%');
      return 'solve '+r.id+' · '+r.quality+' (error '+r.camera.percent+'% of the width) · camera at '+r.camera.location.join(',')+' heading '+r.camera.heading+' tilt '+r.camera.pitch+' lens '+r.camera.lens+' mm · pixel error per pair '+r.pairs.map((p,i)=>p.point+':'+r.camera.residuals[i]).join(' ')+'. The clay laid over the picture is on the board: look at it with see; a pair far off is a wrong pixel or a wrong point.';
    }
    // A set camera already fitted to the picture by hand (a picture that is mostly one wall has too few corners to solve from), taken as it is.
    if(action.action==='stage-adopt'){
      const picture=typeof action.pictureId==='string'&&/^[A-Za-z0-9_-]{1,120}$/.test(action.pictureId)?action.pictureId:'';
      if(!picture)throw fail(400,'Choose the Assets picture (pictureId).');
      const r=(await call('/'+id+'/stage','POST',{op:'adopt',pictureAssetId:picture,camera:String(action.camera||'').slice(0,120)})).data;
      await stageCard(r.overlay.split('/').pop(),'무대 카메라 겹쳐 보기 · 세트 카메라 '+r.camera.adopted);
      return 'solve '+r.id+' · adopted from the set camera '+r.camera.adopted+' · camera at '+r.camera.location.join(',')+' heading '+r.camera.heading+' lens '+r.camera.lens+' mm. The clay laid over the picture is on the board: look at it with see; when walls and doors meet, keep it with stage-keep {solveId '+r.id+'}.';
    }
    // A spin of the place (blender-spin.mjs): a direction it has no stage camera for, drawn as the same room, picked as a picture.
    if(action.action==='stage-spin'){const r=(await call('/'+id+'/stage','POST',{op:'spin',camera:String(action.camera||'').slice(0,120)})).data;
      return 'spin '+r.id+' started from the stage camera '+r.camera+' (3 to 5 minutes). Read it with stage-spins; when it is done, pick the frame of the direction the scene needs with stage-spin-pick.';}
    if(action.action==='stage-spins'){const r=(await call('/'+id+'/stage','GET',{},{view:'spins'})).data;
      return (r.spins||[]).map(x=>'spin '+x.id+' · from '+x.camera+' · '+x.state+(x.error?' · '+x.error:'')+(x.frames?' · frames '+x.frames.map(f=>f.frame).join(','):'')).join(String.fromCharCode(10))||'This place has no spins yet.';}
    // The first frame of one camera of a shoot (its empty set as the camera starts) onto the board, as a picture card to draw
    // an insert's start picture on (his feet where he stands); then stage-cut with take (this shoot) and start (that card).
    if(action.action==='shot-frame'){
      const take=String(action.take||id||'');const camera=typeof action.shot==='number'?'shot-'+action.shot:String(action.camera||'shot-0');
      const r=(await call('/'+take+'/frame','POST',{camera})).data;
      const {handle}=(await blenderHouse({path:'/api/blender-houses/'+take+'/'+r.file,method:'GET',body:{},query:new URLSearchParams()})).file;
      let bytes;try{bytes=await handle.readFile();}finally{await handle.close();}
      const file=await keepFile(boardId,bytes,'image/png',(action.title||'첫 장면')+'.png');
      const title=String(action.title||('첫 장면 · '+camera)).slice(0,120);
      await apply(boardId,{revision:owned(boardId).revision,ops:[{op:'add',ref:'f',kind:'image',title,x:-460,y:900,ratio:'3:2',fileId:file.fileId}]});
      return 'the first frame of camera '+camera+' of shoot '+take+' is on the board as the picture card "'+title+'" (and in Assets as '+r.pictureAssetId+'): make the start picture from it (an image card with it in "from", drawing only what the insert needs), then stage-cut with take '+take+', shot, and start (that picture card).';
    }
    if(action.action==='stage-spin-pick'){const r=(await call('/'+id+'/stage','POST',{op:'spin-pick',spinId:String(action.spinId||''),frame:Number(action.frame)})).data;
      return 'frame '+r.frame+' of spin '+r.spinId+' is in Assets as picture '+r.pictureAssetId+' (832x544). Solve a camera from it like any picture: stage-grid, stage-solve, stage-keep.';}
    if(action.action==='stage-keep'){
      const lenses=Array.isArray(action.lenses)?action.lenses.slice(0,6).map(l=>({zoom:Number(l?.zoom)||1,...(l?.tall===true?{tall:true}:{}),...(typeof l?.name==='string'&&l.name.trim()?{name:l.name.trim().slice(0,40)}:{}),...(Array.isArray(l?.center)&&l.center.length===2?{center:l.center.map(Number)}:{})})):undefined;
      const st=(await call('/'+id+'/stage','POST',{op:'keep',solveId:action.solveId,name:action.name,...(lenses?{lenses}:{})})).data;
      return 'keeping the stage cameras '+(st.saving?.cameras||[]).join(', ')+' in a new version of the set ('+(st.saving?.setId||'')+'; Blender, about a minute). Read it with action stage on the set when it is done; shoots filmed from these cameras use the picture as their place picture by themselves.';
    }
    if(action.action==='realizations'){
      const rows=(await call('/'+id+'/realize')).data.records||[];
      return rows.slice(0,8).map(r=>[r.createdAt?.slice(0,16),r.camera,r.character,r.status,r.step,r.assetId?'asset '+r.assetId:'',r.error].filter(Boolean).join(' · ')).join('\n')||'no realizations yet';
    }
    // The acting bible (Set studio): kept acting clips, made, kept or taken out through the same server path as the screen.
    if(action.action==='acting'){
      const data=(await call('/acting')).data;
      const clips=(data.clips||[]).map(c=>c.id+' · '+[c.action,c.mood,c.character].filter(Boolean).join(' · ')+(c.duration?' · '+Number(c.duration).toFixed(1)+' s':''));
      const making=(data.making||[]).map(r=>'making · '+r.name+' · '+(r.character||'')+(Number.isFinite(r.percent)?' · '+Math.round(r.percent)+'%':''));
      return [...making,...clips].join('\n')||'the acting bible is empty';
    }
    if(action.action==='acting-make'){
      const started=(await call('/acting','POST',{make:{characterId:action.characterId,action:action.move||'walk',mood:action.mood,custom:action.custom,seconds:action.seconds}})).data;
      await follow('연기 · '+started.name+' · '+(started.character||''),'3:4',async()=>{
        const data=(await quiet('/acting')).data,row=(data.recent||[]).find(r=>r.id===started.id);
        if(!row||row.status==='failed')return {status:'failed',error:row?.error||'The acting clip stopped.'};
        if(row.status==='done'&&row.assetId)return {assetId:row.assetId};
        return {status:'running',percent:(data.making||[]).find(r=>r.id===started.id)?.percent};
      },started.id);
      return 'acting clip started · '+started.name+' · '+(started.character||'')+' · its card is on the board now; the finished clip fills it and joins the acting bible by itself (about 2–4 minutes)';
    }
    if(action.action==='acting-keep'){
      await call('/acting','POST',{keep:{assetId:action.assetId,action:action.move||'custom',mood:action.mood,custom:action.custom,characterId:action.characterId}});
      return 'kept in the acting bible · '+action.assetId;
    }
    if(action.action==='acting-remove'){
      await call('/acting','POST',{remove:action.assetId});
      return 'taken out of the acting bible (the video stays in Assets) · '+action.assetId;
    }
    // Scene outfits (Character Studio): the character drawn in a scene's clothes; its picture card fills by itself.
    if(action.action==='outfit'){
      if(typeof characters!=='function')throw fail(503,'Characters are not connected.');
      const characterId=String(action.characterId||''),name=String(action.name||'').trim().slice(0,60),wear=String(action.wear||'').trim().slice(0,300);
      if(!characterId||!name||!wear)throw fail(400,'Say the character, the outfit name and what they wear.');
      const made=(await characters('POST','/characters/'+encodeURIComponent(characterId)+'/outfits',{requestId:randomUUID(),environmentId:owned(boardId).environmentId,name,wear,...(action.outfitId?{outfitId:String(action.outfitId)}:{})}))?.outfit;
      if(!made)throw fail(502,'The outfit could not be started.');
      const who=(await characters('GET','/characters/'+encodeURIComponent(characterId)))?.character?.name||'';
      await follow([who,'의상',name].filter(Boolean).join(' · '),'2:3',async()=>{
        const now=(await characters('GET','/characters/'+encodeURIComponent(characterId)+'/outfits/'+encodeURIComponent(made.id)))?.outfit;
        if(!now||now.pending?.status==='failed')return {status:'failed',error:now?.pending?.error||'The outfit could not be drawn.'};
        return now.assetId&&now.pending?.status!=='running'?{assetId:now.assetId}:{status:'running'};
      },made.id,'image');
      return 'outfit started · '+(who||characterId)+' · '+name+' · outfitId '+made.id+' · its picture card is on the board and fills by itself; keep it with action outfit-keep when the person is happy';
    }
    if(action.action==='outfit-keep'){
      if(typeof characters!=='function')throw fail(503,'Characters are not connected.');
      const kept=(await characters('POST','/characters/'+encodeURIComponent(String(action.characterId||''))+'/outfits/'+encodeURIComponent(String(action.outfitId||'')),{approved:true}))?.outfit;
      return 'outfit kept · '+(kept?.name||action.outfitId)+' · shoots can dress the character with outfitId '+(kept?.id||action.outfitId);
    }
    // Trash keeps the whole project folder in .trash (recoverable); asked for by the person, confirmed before it runs.
    if(action.action==='rename'){
      if(typeof id!=='string'||!(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/).test(id))throw fail(400,'Choose a listed Blender project.');
      const r=(await call('/'+id+'/name','POST',{name:String(action.name||'')})).data;
      return 'renamed · '+(r.plan?.name||r.name||action.name);
    }
    if(action.action==='trash'){
      if(typeof id!=='string'||!(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/).test(id))throw fail(400,'Choose a listed Blender project.');
      const name=(await call('/'+id).catch(()=>null))?.data?.plan?.name||id;
      await call('/'+id+'/trash','POST');
      return name+' · moved to the trash (.awiw-data/blender-houses/.trash, recoverable)';
    }
    let house;
    if(action.action==='actor')house=(await call('/actors','POST',{requestId:entry.id,name:action.name||entry.text.slice(0,60),profile:action.profile})).data;
    else if(action.action==='performance'){
      let performance=action.performance;
      if(action.id){
        const prior=(await call('/'+id)).data;
        if(prior.interior!=='actor-take')throw fail(400,'Choose a saved actor take for a retake.');
        performance={...prior.author,...performance};
      }
      house=(await call('/performances','POST',{requestId:entry.id,name:action.name||entry.text.slice(0,60),performance})).data;
    }
    else if(action.action==='motion')house=(await call('/native','POST',{requestId:entry.id,sourceId:id,name:action.name||entry.text.slice(0,60),brief:action.brief||entry.text,provider:entry.provider,motion:true})).data;
    else if(action.action==='native')house=(await call('/native','POST',{requestId:entry.id,sourceId:id??null,name:action.name||entry.text.slice(0,60),brief:action.brief||entry.text,provider:entry.provider,...(Array.isArray(action.models)&&action.models.length?{models:action.models}:{}),...(Array.isArray(action.textures)&&action.textures.length?{textures:action.textures}:{})})).data;
    else if(action.action==='study')house=(await call('/study','POST',{requestId:entry.id,name:action.name,lighting:action.lighting,camera:action.camera})).data;
    else if(action.action==='create')house=(await call('','POST',{plan:action.plan,requestId:entry.id,brief:action.brief,provider:entry.provider})).data;
    else {
      if(typeof id!=='string'||!(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/).test(id))throw fail(400,'Choose a listed Blender house.');
      house=(await call('/'+id)).data;
      if(action.action==='interior')house=(await call('/'+id+'/interior','POST',{requestId:entry.id,name:action.name,roomId:action.roomId,objectId:action.objectId,openKitchen:action.openKitchen,brief:action.brief,provider:entry.provider,design:action.design})).data;
      if(action.action==='finish')house=(await call('/'+id+'/materials','POST',{requestId:entry.id,name:action.name,materials:action.materials,interior:action.interior})).data;
      if(action.action==='resume')house=(await call('/'+id+'/resume','POST')).data;
      if(action.action==='movie')house=(await call('/'+id+'/movie','POST',{mode:action.mode})).data;
      if(action.action==='frame'||action.action==='clip'){
        // A finished realization comes onto the board as the saved Assets video.
        if(action.action==='clip'&&action.mode==='real'){
          const done=((await call('/'+id+'/realize')).data.records||[]).find(r=>r.status==='done'&&r.assetId);
          if(!done)throw fail(409,'No finished realization of this take yet.');
          await apply(boardId,{revision:owned(boardId).revision,ops:[{op:'add',kind:'video',ref:'house',title:house.plan.name+' · 실사화 · '+(done.character||''),assetId:done.assetId,ratio:'3:2'}]});
          return [house.plan.name,'realization on the board',done.assetId].join(' · ');
        }
        // The take's blocking guide (gray pillar on the wide camera) comes onto the board, so the AI can look at it
        // with the place picture before writing a realization's direction. Made once and reused.
        if(action.action==='clip'&&action.mode==='guide'){
          if(house.interior!=='actor-take')throw fail(400,'Choose a Set studio take.');
          let state=(await call('/'+id+'/guide','POST',{camera:'wide'})).data;
          for(let i=0;i<90&&!state.ready;i+=1){
            if(state.error)throw fail(409,String(state.error).slice(0,300));
            await new Promise(resolve=>setTimeout(resolve,5000));
            state=(await call('/'+id+'/guide','GET',{},{camera:'wide'})).data;
          }
          if(!state.ready)throw fail(409,'The guide is still being filmed; ask for it again in a few minutes.');
          const {handle,mime}=(await call('/'+id+'/'+(state.file||'guide-wide.mp4'))).file;
          try{
            const kept=await keepFile(boardId,await handle.readFile(),mime,'guide-wide.mp4');
            await apply(boardId,{revision:owned(boardId).revision,ops:[{op:'add',kind:'video',ref:'house',title:house.plan.name+' · 기둥 안내',fileId:kept.fileId,ratio:'3:2'}]});
          }finally{await handle.close();}
          return [house.plan.name,'blocking guide on the board (wide camera, gray pillar = the person)'].join(' · ');
        }
        const clip=action.action==='clip',directed=clip&&house.model?.motion,performance=clip&&(house.interior==='actor-take'||directed);
        let file=clip?'tour-'+action.mode+'.mp4':action.shot,resource=file;
        if(performance){
          if(directed?action.mode!=='directed':!['wide','close'].includes(action.mode))throw fail(400,directed?'Choose directed.':'Choose wide or close.');
          file=action.mode+'.mp4';
          const index=house.model?.exports?.indexOf(file)??-1;
          if(index<0)throw fail(400,'The selected camera has not finished rendering.');
          resource='export-'+index+'.bin';
        }
        if(!performance&&!(file==='preview.jpg'&&house.model?.native)&&!(clip?/^tour-(day|night|crossing)\.mp4$/:/^(?:(?:room-\d{2}-\d{2}|shot-\d{2}-\d{2}-(?:seat|kitchen|reverse|window|fabric|table|curtain|directed)|exterior)-(?:day|night)|room-\d{2}-\d{2}-clay|floor-\d{2})\.jpg$/).test(file))throw fail(400,'Choose a finished Blender shot.');
        const {handle,mime}=(await call('/'+id+'/'+resource)).file;
        try{
          const kept=await keepFile(boardId,await handle.readFile(),mime,file);
          await apply(boardId,{revision:owned(boardId).revision,ops:[{op:'add',kind:clip?'video':'image',ref:'house',title:house.plan.name+' · '+file,fileId:kept.fileId,ratio:house.model?.study?'3:2':'16:9'}]});
        }finally{await handle.close();}
      }
    }
    return [house.plan.name,house.state,house.stage||house.error,house.url,action.action==='status'&&house.interior==='actor-take'?JSON.stringify({...house.author,face:house.author.face?'attached':undefined}):'',action.action==='status'&&house.model?.native?JSON.stringify({report:house.model.report,console:house.model.console,preview:house.model.preview?'preview.jpg':null,exports:house.model.exports}):'',action.action==='status'&&house.model?.study?house.model.shots.map(s=>s.id+'-day.jpg').join(', '):'',action.action==='status'?house.model?.rooms.filter(r=>!action.roomId||action.roomId===r.id).map(r=>{
      const items=house.model.designs?.[r.id]?.items;
      return r.id+' '+r.name+(items?' ['+items.map(i=>i.id+' '+i.name).join(', ')+']':'');
    }).join('; '):''].filter(Boolean).join(' · ');
  }
  function shortHouseTerm(q){return typeof q==='string'?q.slice(0,90):'';}
  const outlineOf = board => { const outline = describeCanvas(board, state(board)); if (board.story) { try { outline.story = stories.sceneBrief(board.story.storyId, board.story.sceneId); } catch { /* the story or scene is gone */ } } return outline; };
  // A scene's canvas that has joined its film: the scene is made, and what was joined is kept as its continuity (once a film).
  function sceneJoined(board) { const joins = board.nodes.filter(node => node.kind === 'video' && node.mode === 'join' && board.results[node.id]?.status === 'done' && !board.results[node.id].earlier && board.results[node.id].fileId);
    const result = joins.map(node => board.results[node.id]).sort((a, b) => String(b.fileId).localeCompare(String(a.fileId)))[0]; if (!result || board.story.made === result.fileId) return;
    void stories.sceneMade(board.story.storyId, board.story.sceneId, { boardId: board.id, fileId: result.fileId, seconds: result.seconds }).then(() => update(board.id, next => { if (next.story) next.story = { ...next.story, made: result.fileId }; })).catch(() => {}); }
  const asks = createCanvasAsks({ ai: ai ? { ...ai, canvasThings: query => libraryFind(query) } : ai, owned, update, apply, run, keepOwn: own, bringStage, writeBible, houseAction:blenderHouse?houseAction:null, houseList:blenderHouse?async()=>{const r=await blenderHouse({path:'/api/blender-houses',method:'GET',query:new URLSearchParams({view:'canvas'})});return r.data.items;}:null, pollMs, lessons: () => lessonList, learn, measure: measureAll, outline: outlineOf,
    halt: async (id, nodeIds) => { for (const nodeId of nodeIds) await stop(id, { nodeId }).catch(() => {}); },
    // A video as an AI is shown it: six moments from its start to its end; and its very last moment by itself.
    readStrip: async (board, node, span) => { const item = canvasMedia(board, node); return item?.kind === 'video' ? stripOf(board, item, span) : null; },
    readLast: async (board, node) => { const item = canvasMedia(board, node); return item?.kind === 'video' ? lastOf(board, item) : null; },
    readPicture: async (board, node) => { const item = node.kind === 'character' ? (node.pictures[0] ? { assetId: node.pictures[0].assetId } : null) : canvasMedia(board, node);
      return !item ? null : item.assetId ? (readAsset ? readAsset(item.assetId) : null) : bytesOf(board, item); },
    // Close-ups of a made picture (or of a video's last moment) for judging what a small view hides: each face at full size,
    // then the lower part of the picture — where hands and things on a table are — twice as large. (Shown the whole picture,
    // an AI passed hands pressed flat and a body standing inside a counter.)
    readClose: (board, node) => closeSheet(board, node),
    // A video looked at closely: the faces at four moments at full size, and the hands and things of its middle moment. (Shown six small
    // moments, an AI took a smile with closed lips for a laugh with teeth, and a thin umbrella shaft in a hand for no hand at all.)
    readCloseVideo: (board, node) => videoCloseSheet(board, node) });
  async function videoCloseSheet(board, node) { try {
      const item = canvasMedia(board, node); if (item?.kind !== 'video') return null; const sharp = (await import('sharp')).default;
      const person = board.wires.filter(wire => wire.to === node.id).map(wire => board.nodes.find(row => row.id === wire.from)).find(row => row?.kind === 'character' && row.characterId); if (!person || typeof faceScoreImages !== 'function') return null;
      const parts = [0.15, 0.4, 0.65, 0.9], { frames } = await fromVideo(board, item, 'unused.png', async (ffmpeg, input, output) => { const folder = dirname(output), got = await framesAt(ffmpeg, input, folder, parts); await writeFile(output, got[0].bytes); return { frames: got }; });
      const tile = 300, rows = [];
      for (const frame of frames) { const meta = await sharp(frame.bytes).metadata(), found = facesOf((await faceScoreImages(person.characterId, [{ id: 'v', buffer: frame.bytes }]))?.items?.[0]?.faces).filter(face => face.h > 0);
        const big = Math.max(0, ...found.map(face => face.h)), shown = found.filter(face => face.h >= big * 0.45).sort((a, b) => a.x - b.x).slice(0, 3);
        const tiles = (await Promise.all(shown.map(face => { const side = Math.round(Math.max(face.w, face.h) * 1.7), left = Math.max(0, Math.min(meta.width - side, Math.round(face.x + face.w / 2 - side / 2))), top = Math.max(0, Math.min(meta.height - side, Math.round(face.y + face.h * 0.55 - side / 2)));
          return side >= 24 && side <= Math.min(meta.width, meta.height) ? sharp(frame.bytes).extract({ left, top, width: side, height: side }).resize(tile, tile).png().toBuffer() : null; }))).filter(Boolean);
        if (tiles.length) rows.push(tiles); }
      const middle = frames[1] || frames[0], meta = await sharp(middle.bytes).metadata(), across = Math.max(1, ...rows.map(row => row.length)), width = Math.max(tile * across, 900);
      const band = await sharp(middle.bytes).extract({ left: 0, top: Math.round(meta.height * 0.3), width: meta.width, height: meta.height - Math.round(meta.height * 0.3) }).resize({ width }).png().toBuffer(), bandHeight = (await sharp(band).metadata()).height;
      const height = rows.length * tile + bandHeight;
      return await sharp({ create: { width, height, channels: 3, background: '#000000' } }).composite([...rows.flatMap((row, at) => row.map((input, index) => ({ input, left: index * tile, top: at * tile }))), { input: band, left: 0, top: rows.length * tile }]).jpeg({ quality: 88 }).toBuffer();
    } catch { return null; } }
  // The graphics card is given back once the canvas has nothing left to make: when no card is being made or waits and no AI
  // request is running for a few minutes, what the last pictures and videos loaded is let go. (After a film was joined, the video
  // model stayed in the card until the app was restarted.) A take asked for within those minutes starts at once.
  // (Started with a card already full — the app restarted after a film — every canvas's engine counts as just used.)
  let primed = false;
  const idleTimer = setInterval(() => { if (!primed) { primed = true; for (const board of boards.values()) if (board?.environmentId && !idleSince.has(board.environmentId)) idleSince.set(board.environmentId, Date.now()); } if (closed || active || queue.length || asks.busy() || typeof releaseMemory !== 'function') { for (const env of idleSince.keys()) idleSince.set(env, Date.now()); return; }
    for (const [env, since] of [...idleSince]) if (Date.now() - since >= IDLE_RELEASE_MS) { idleSince.delete(env); Promise.resolve(releaseMemory(env)).catch(() => {}); } }, Math.min(30000, Math.max(5, pollMs * 20)));
  idleTimer.unref?.();
  async function closeSheet(board, node) { try {
      const item = canvasMedia(board, node); if (!item) return null; const sharp = (await import('sharp')).default;
      const bytes = node.kind === 'video' ? await lastOf(board, item) : item.assetId ? (readAsset ? await readAsset(item.assetId) : null) : await bytesOf(board, item); if (!Buffer.isBuffer(bytes)) return null;
      const meta = await sharp(bytes).metadata(), person = board.wires.filter(wire => wire.to === node.id).map(wire => board.nodes.find(row => row.id === wire.from)).find(row => row?.kind === 'character' && row.characterId);
      if (!person) return null;
      const found = person && typeof faceScoreImages === 'function' ? facesOf((await faceScoreImages(person.characterId, [{ id: 'close', buffer: bytes }]))?.items?.[0]?.faces).slice(0, 3) : [];
      const tile = 360, faces = await Promise.all(found.map(face => { const side = Math.round(Math.max(face.w, face.h) * 1.5), left = Math.max(0, Math.min(meta.width - side, Math.round(face.x + face.w / 2 - side / 2))), top = Math.max(0, Math.min(meta.height - side, Math.round(face.y + face.h / 2 - side / 2)));
        return side >= 24 && side <= Math.min(meta.width, meta.height) ? sharp(bytes).extract({ left, top, width: side, height: side }).resize(tile, tile).png().toBuffer() : null; }));
      const shown = faces.filter(Boolean), bandTop = Math.round(meta.height * 0.55), bandWidth = Math.max(tile * Math.max(1, shown.length), 720), band = await sharp(bytes).extract({ left: 0, top: bandTop, width: meta.width, height: meta.height - bandTop }).resize({ width: bandWidth }).png().toBuffer(), bandMeta = await sharp(band).metadata();
      const width = bandWidth, height = (shown.length ? tile : 0) + bandMeta.height;
      return await sharp({ create: { width, height, channels: 3, background: '#000000' } }).composite([...shown.map((input, index) => ({ input, left: index * tile, top: 0 })), { input: band, left: 0, top: shown.length ? tile : 0 }]).jpeg({ quality: 88 }).toBuffer();
    } catch { return null; } }

  async function handle({ method, path, body = {}, query = null }) {
    // A scene of a story made on a canvas of its own: the canvas is made (where the last canvas made its pictures), tied to the
    // scene, and the drama preset is started on it with the scene's bible.
    const making = path.match(/^\/api\/canvas\/stories\/([A-Za-z0-9_-]+)\/make-scene$/);
    if (making && method === 'POST') { const storyId = making[1], sceneId = typeof body?.sceneId === 'string' ? body.sceneId : '', brief = stories.sceneBrief(storyId, sceneId);
      const last = [...boards.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0], environmentId = ID.test(body?.environmentId || '') ? body.environmentId : last?.environmentId;
      if (!environmentId) throw fail(409, 'Open the canvas once to choose where it makes pictures and videos.');
      // (Checked before the canvas is made: a refused ask used to leave a new, empty canvas tied to the scene.)
      if (!plain(body?.ai) || !words(body.ai.model, 160).trim() || !words(body.ai.reasoning, 40).trim()) throw fail(400, 'Choose a model and a thinking depth from the list.');
      const name = `${brief.story.title} ${brief.episode.no}화 ${String(brief.sceneNo).padStart(2, '0')} ${brief.scene.title}`.trim();
      const board = await create({ name, environmentId, ...(last?.environmentId === environmentId && last.executionBinding ? { executionBinding: last.executionBinding } : {}), story: { storyId, sceneId } });
      await stories.sceneOn(storyId, sceneId, board.id);
      // Where the scene is shot: the pictures of the Set studio place's chosen stage cameras go onto the new canvas as the scene's
      // place, with the place as a note beside the direction (every stage camera, chosen or not).
      const placeIds = []; let placeSet = null;
      if (brief.scene.place) { try { placeSet = await stageOf(brief.scene.place.setId); const ops = [], chosen = (brief.scene.place.cameras || []).filter(name => placeSet.cameras.some(camera => camera.name === name));
          for (const name of chosen) { const camera = placeSet.cameras.find(row => row.name === name), file = await keepFile(board.id, await stageBytes(camera), 'image/png', `장소 ${name}.png`);
            ops.push({ op: 'add', ref: 'p' + ops.length, kind: 'image', title: `장소 · ${placeSet.name} · ${name}`.slice(0, 120), x: -460, y: ops.length * 300, ratio: '3:2', fileId: file.fileId }); }
          ops.push({ op: 'add', ref: 'setnote', kind: 'text', title: `무대 · ${placeSet.name}`.slice(0, 120), x: -460, y: ops.length * 300, text: canvasStageNote(placeSet, chosen) });
          if (ops.length) { const refs = (await apply(board.id, { revision: owned(board.id).revision, ops })).refs || {}; placeIds.push(...Object.entries(refs).filter(([key]) => key !== 'setnote').map(([, id]) => id)); } } catch { /* the scene is made without its place pictures */ } }
      const ai = plain(body?.ai) ? body.ai : {}, korean = /[가-힣]/.test(name);
      const text = korean ? `스토리 「${brief.story.title}」 ${brief.episode.no}화 ${brief.sceneNo}장면 「${brief.scene.title}」을 바이블대로 만들어 줘.${placeIds.length ? ` 장소는 세트 「${placeSet.name}」예요. 캔버스 왼쪽의 장소 사진 ${placeIds.length}장이 이 장면이 일어나는 곳이니, 그림을 만들 때 장소 레퍼런스로 연결해 줘.` : ''}${typeof body?.text === 'string' && body.text.trim() ? ' ' + body.text.trim().slice(0, 1500) : ''}`
        : `Make scene ${brief.sceneNo} of episode ${brief.episode.no} of the story "${brief.story.title}" ("${brief.scene.title}") as its bible has it.${placeIds.length ? ` It is shot in the set "${placeSet.name}": the ${placeIds.length} place pictures on the left of the canvas are where it happens; wire them in as the place when making pictures.` : ''}`;
      const started = await asks.start(board.id, { text, cardIds: placeIds, preset: 'drama', options: { seconds: brief.seconds, ratio: brief.story.ratio, fromStory: true }, provider: ai.provider || 'claude', model: ai.model || '', reasoning: ai.reasoning || '' });
      return { status: 201, data: { boardId: board.id, ask: started.ask } }; }
    if (path === '/api/canvas/stories' || path.startsWith('/api/canvas/stories/')) { const out = await stories.handle({ method, path, body }); if (out) return out; }
    if (path === '/api/canvas/productions' || path.startsWith('/api/canvas/productions/')) { if (!production) throw fail(503, '장면 제작에 필요한 세트 스튜디오·캐릭터·AI가 연결되지 않았어요.'); const out = await production.handle({ method, path, body, query }); if (out) return out; }
    // What was learned about the models: read, added to and taken from by hand as well.
    // Pictures not saved anywhere yet (frames taken from a video, say) held against a character's face: up to eight at a time.
    if (path === '/api/canvas/face') { if (method !== 'POST') throw fail(405, 'Use POST.'); if (typeof faceScoreImages !== 'function') throw fail(404, 'Face comparison is not available.');
      if (!plain(body) || typeof body.characterId !== 'string' || !Array.isArray(body.images) || !body.images.length || body.images.length > 8) throw fail(400, 'Give a character and up to eight pictures.');
      const images = body.images.map((row, index) => { const match = plain(row) && typeof row.dataUrl === 'string' && row.dataUrl.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/); if (!match) throw fail(400, 'Give each picture as a PNG, JPEG or WebP data URL.');
        return { id: `p${index}`, given: typeof row.id === 'string' ? row.id.slice(0, 80) : String(index), buffer: Buffer.from(match[2], 'base64') }; });
      // Against one picture of their angle set instead of their representative face, when asked ("angle": its degrees).
      const set = Number.isFinite(body.angle) ? await anglesOf(body.characterId) : null, row = set?.pictures?.find(item => item.target === body.angle);
      if (Number.isFinite(body.angle) && !row) throw fail(404, 'This character has no picture at that angle.');
      const scored = await faceScoreImages(body.characterId, images.map(({ id, buffer }) => ({ id, buffer })), row ? { anchor: await readFile(join(angleFolder(body.characterId), row.file)) } : {});
      return { data: { ...scored, items: (scored?.items || []).map(row => ({ ...row, id: images.find(image => image.id === row.id)?.given ?? row.id })) } }; }
    if (path === '/api/canvas/lessons') { if (method === 'POST') { if (typeof body?.add === 'string') await learn(body.add); if (Number.isInteger(body?.remove) && body.remove >= 0 && body.remove < lessonList.length) { lessonList = lessonList.filter((row, index) => index !== body.remove); await saveLessons(); } }
      return { data: { known: [...CANVAS_LESSONS_SEED], learned: lessonList, symptoms: Object.keys(CANVAS_SYMPTOMS) } }; }
    if (path === '/api/canvas/trash') { if (method === 'POST') { if (!plain(body)) throw fail(400, 'Say what to do.'); if (typeof body.restore === 'string') return { data: { ...(await restore(body.restore)), items: await trashed() } }; if (typeof body.purge === 'string') return { data: { ...(await purge(body.purge, body.confirm)), items: await trashed() } }; throw fail(400, 'Say restore or purge.'); }
      return { data: { items: await trashed() } }; }
    if (path === '/api/canvas/covers') return { data: await covers(method, body, query) };
    if (path === '/api/canvas/library') { if (method !== 'GET') throw fail(405, 'Use GET.'); return { data: libraryList() }; }
    { const one = /^\/api\/canvas\/library\/([A-Za-z0-9_-]{1,100})$/.exec(path); if (one) { if (method !== 'GET') throw fail(405, 'Use GET.'); return { data: await libraryOf(one[1], query?.get?.('state') || 'used') }; } }
    if (path === '/api/canvas/places') { if (method !== 'POST') throw fail(405, 'Use POST.'); return { data: await placeWork(body) }; }
    // The optional lip-sync component: how it stands, and preparing it (only when someone asks for it).
    if (path === '/api/canvas/lipsync') { if (!lipsync) throw fail(404, 'Lip sync is not available in this app.'); if (method === 'POST') { if (!plain(body) || body.prepare !== true) throw fail(400, 'Say prepare: true.'); return { data: await lipsync.prepare() }; } return { data: await lipsync.status() }; }
    // Making a character's angle set (from the Character composer), and how it goes.
    const angleMake = path.match(/^\/api\/canvas\/angles\/([A-Za-z0-9_-]+)\/(make|job)$/);
    if (angleMake) { if (angleMake[2] === 'make') { if (method !== 'POST') throw fail(405, 'Use POST.'); return { status: 202, data: await startAngles(angleMake[1], body) }; }
      return { data: angleJobView(angleMake[1], angleJobs.get(angleMake[1])) }; }
    // A character's angle set: what it holds, and each of its pictures and videos.
    const angleOf = path.match(/^\/api\/canvas\/angles\/([A-Za-z0-9_-]+)(?:\/([a-z0-9-]+\.(?:jpg|mp4)))?$/);
    if (angleOf) { const set = await anglesOf(angleOf[1]); if (!['GET', 'HEAD'].includes(method)) throw fail(405, 'Use GET.'); if (!set) throw fail(404, 'This character has no angle set yet.');
      if (!angleOf[2]) return { data: set }; if (![...set.pictures, ...set.videos].some(row => row.file === angleOf[2])) throw fail(404, 'Not in this angle set.');
      return { file: { handle: await open(join(angleFolder(angleOf[1]), angleOf[2]), 'r'), mime: angleOf[2].endsWith('.mp4') ? 'video/mp4' : 'image/jpeg', cacheKey: `${angleOf[1]}:${set.madeAt}:${angleOf[2]}` } }; }
    // A character's own voice sample: heard on their page, and taken away there.
    const voiceOf = path.match(/^\/api\/canvas\/voices\/([A-Za-z0-9_-]+)$/);
    if (voiceOf) { const kept = await ownVoice(voiceOf[1]);
      if (method === 'DELETE') { if (kept) await rm(kept.path, { force: true }); return { data: { removed: Boolean(kept) } }; }
      if (!['GET', 'HEAD'].includes(method)) throw fail(405, 'Use GET or DELETE.'); if (!kept) throw fail(404, 'This character has no voice of their own yet.');
      return { file: { handle: await open(kept.path, 'r'), mime: AUDIO_MIME[kept.kind], cacheKey: `${voiceOf[1]}:${kept.stamp}` } }; }
    const thumb = path.match(/^\/api\/canvas\/boards\/([A-Za-z0-9_-]+)\/files\/([A-Za-z0-9_-]+)\/thumbnail$/);
    if (thumb && ['GET', 'HEAD'].includes(method)) return { file: await openThumb(thumb[1], thumb[2]) };
    const file = path.match(/^\/api\/canvas\/boards\/([A-Za-z0-9_-]+)\/files\/([A-Za-z0-9_-]+)$/);
    if (file && ['GET', 'HEAD'].includes(method)) return { file: await openFile(file[1], file[2]) };
    const match = path.match(/^\/api\/canvas\/boards(?:\/([A-Za-z0-9_-]+))?(?:\/(state|run|stop|files|keep|own|angles|asset|clear|line|remove|apply|measure|speakers|approve|outline|asks|ask-stop|ask-go|ask|cast|place-shape|sweep|drama))?$/); if (!match) return null;
    const [, id, action] = match;
    if (!id && !action && method === 'GET') return { data: { items: [...boards.values()].map(summary).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) } };
    if (!id && !action && method === 'POST') return { status: 201, data: await create(body) };
    if (id && !action && method === 'GET') return { data: view(owned(id)) };
    if (id && !action && method === 'POST') return { data: await save(id, body) };
    if (id && action === 'state' && method === 'GET') { const board = owned(id); return { data: { revision: board.revision, layoutRevision: board.layoutRevision, results: clone(board.results), state: state(board), asks: asks.brief(id) } }; }
    if (id && action === 'outline' && method === 'GET') return { data: outlineOf(owned(id)) };
    // A song is put on the clock anew when asked: what was measured before is dropped first.
    if (id && action === 'measure' && method === 'POST') { const nodeId = body?.nodeId, node = owned(id).nodes.find(row => row.id === nodeId); if (!(node?.kind === 'audio' && node.mode === 'music')) throw fail(400, 'Choose a song card.'); if (body.again === true) await update(id, next => { if (next.songs) delete next.songs[nodeId]; });
      await update(id, next => { if (next.songs?.[nodeId]) { next.songs = { ...next.songs }; delete next.songs[nodeId]; } }); const song = await measure(id, nodeId); await apply(id, { ops: [{ op: 'arrange' }] }); return { data: { song } }; }
    // (Laying a song out as a timeline needs the song on the clock first.)
    if (id && action === 'apply' && method === 'POST') { if (Array.isArray(body?.ops) && body.ops.some(op => op?.op === 'arrange')) await measureAll(id).catch(() => {}); return { data: await apply(id, { ...body, keepApproved: false }) }; }
    // (The drama preset is the canvas AI's rounds again, 2026-12-01. The drama flow — story candidates, bible, scene production —
    // is kept, and starts only when the request names it: "flow": "stages".)
    if (id && action === 'ask' && method === 'POST' && body?.preset === 'drama' && body?.flow === 'stages' && drama) return { status: 202, data: await drama.start(id, body) };
    if (id && action === 'ask' && method === 'POST') return { status: 202, data: await asks.start(id, body) };
    if (id && action === 'drama' && method === 'POST') { if (!drama) throw fail(503, '드라마 프리셋에 필요한 AI·세트 스튜디오가 연결되지 않았어요.'); return { data: await drama.handle(id, body) }; }
    if (id && action === 'asks' && method === 'GET') return { data: asks.list(id) };
    if (id && action === 'ask-stop' && method === 'POST') return { data: asks.stop(id, body) };
    if (id && action === 'ask-go' && method === 'POST') return { data: asks.go(id, body) };
    if (id && action === 'run' && method === 'POST') return { status: 202, data: await run(id, body) };
    if (id && action === 'stop' && method === 'POST') return { data: await stop(id, body) };
    if (id && action === 'sweep' && method === 'POST') return { data: await sweep(id) };
    // The person approves a group as it is now (or takes the approval back): it is noted with what the group held, and holds
    // while that stays the same.
    if (id && action === 'approve' && method === 'POST') { let approved = null;
      await update(id, next => {
        // A stage whose cards stand in no group of their own (a short's cut pictures, each in its cut's column) is approved as
        // the cards it holds now: "stage:<name>" with their ids.
        const stage = /^stage:(pictures)$/.exec(String(body?.groupId || ''))?.[1];
        if (stage) { const nodeIds = (Array.isArray(body?.nodeIds) ? body.nodeIds : []).filter(key => next.nodes.some(node => node.id === key)).slice(0, 200); if (!nodeIds.length && body?.approve !== false) throw fail(400, 'Nothing to approve in that stage.');
          next.stages = { ...(plain(next.stages) ? next.stages : {}) }; if (body?.approve === false) delete next.stages[stage]; else next.stages[stage] = { key: canvasGroupKey(next, { nodeIds }), at: stamp(), nodeIds }; approved = next.stages[stage] || null; return; }
        const group = (next.groups || []).find(row => row.id === body?.groupId); if (!group) throw fail(404, 'That group is not on this canvas.');
        if (body?.approve === false) delete group.approved; else group.approved = { key: canvasGroupKey(next, group), at: stamp() }; approved = group.approved || null; });
      return { data: { approved } }; }
    // What the app measures in a made video, asked for by hand: whose mouth moves at each line. "from" names the card whose
    // words and people say who should speak (for an earlier take, the card it was a take of).
    if (id && action === 'speakers' && method === 'POST' && body?.close === true) { const board = owned(id), node = board.nodes.find(row => row.id === body?.nodeId); if (!node) throw fail(404, 'Card not found.'); const sheet = await closeSheet(board, node); return { data: { close: sheet ? 'data:image/jpeg;base64,' + sheet.toString('base64') : null } }; }
    if (id && action === 'speakers' && method === 'POST') { const board = owned(id), result = board.results?.[body?.nodeId], card = String(body?.from || body?.nodeId || '');
      if (result?.status !== 'done' || result.kind !== 'video') throw fail(409, 'Measure a made video.');
      const request = canvasRequest(board, card), own = request.words || request.prompt, lines = spokenLines(own), people = request.people, said = people.length > 1 ? lineSpeakers(own, people.map(person => person.name)) : [];
      const item = result.fileId ? { kind: 'video', fileId: result.fileId, key: result.fileId } : { kind: 'video', promptId: result.promptId, index: result.index, key: `${result.promptId}:${result.index}` };
      if (body?.faces === true) return { data: { held: await facesHeld(board, item, people) } };
      if (body?.mouth === 'said') return { data: { said: await mouthSaid(board, item, people[0]?.characterId, lines) } };
      if (body?.mouth === true) return { data: { opens: await mouthOpens(board, item, people[0]?.characterId) } };
      return { data: { lines, speakers: said.length === lines.length ? await whoSpeaks(board, item, own, lines, people, said) : null } }; }
    if (id && action === 'cast' && method === 'POST') return { data: await cast(id, body) };
    if (id && action === 'files' && method === 'POST') return { status: 201, data: await upload(id, body) };
    if (id && action === 'keep' && method === 'POST') return { data: await keep(id, body) };
    if (id && action === 'own' && method === 'POST') return { data: await own(id, body) };
    if (id && action === 'angles' && method === 'POST') return { data: await makeAngles(id, body) };
    if (id && action === 'clear' && method === 'POST') return { data: await clear(id, body) };
    if (id && action === 'line' && method === 'POST') return { data: await line(id, body) };
    if (id && action === 'asset' && method === 'POST') return { data: await assetFor(id, body) };
    if (id && action === 'remove' && method === 'POST') return { data: await remove(id) };
    throw fail(405, 'This canvas action does not support that method.');
  }
  return { handle, busy: () => Boolean(active) || queue.length > 0 || asks.busy() || Boolean(coverBusy) || Boolean(production?.busy?.()), activeCount: () => (active ? 1 : 0) + queue.length + asks.count() + (coverBusy ? 1 : 0) + (production?.busy?.() ? 1 : 0), activityJobs: () => [],
    async close() { closed = true; clearInterval(idleTimer); queue.length = 0; active?.controller.abort(); await asks.close(); return Promise.allSettled([pump, ...locks.values()].filter(Boolean)); } };
}
