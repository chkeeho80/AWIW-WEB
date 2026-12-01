// The AI of a story: asked to draft a bible from a line, change part of one, or fill in a scene. It never changes the story
// itself: what it answers becomes proposals, one a part of the story (or one a scene), each with why, and nothing changes
// until the person applies one. What it is told: the story as it is now (without its history), the common rules and the
// story's own, the app's people it may cast, and — for a scene — the scene before it, what that left and the scene after.
import { CANVAS_LESSONS_SEED } from './director-canvas-symptoms.mjs';
const plain = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const short = (value, max) => typeof value === 'string' ? value.slice(0, max) : '';
export const AI_FIELDS = ['title', 'working', 'genres', 'ratio', 'minutes', 'logline', 'intent', 'tags', 'kinds', 'devices', 'cast', 'stages', 'needs', 'rules', 'episodes'];
export const SCENE_PARTS = ['title', 'line', 'beats', 'situation', 'carryIn', 'setup', 'place', 'flow', 'cuts', 'lines', 'memo', 'carryOut', 'devices'];

// What the AI is shown of the story: everything it is made of, not how it got there.
export function storyBrief(story) {
  const { history, proposals, asks, continuity, createdAt, updatedAt, schemaVersion, trashedAt, ...rest } = story; return rest;
}
const FORMATS = `Field values (each change gives the WHOLE new value of its field):
- title: string. working: true when the title is a working title. genres: [string]. ratio: "16:9" | "9:16" | "1:1" | "2.39:1". minutes: minutes an episode.
- logline: one sentence — who wants what, and what stands in the way. intent: what it should leave people with, and its tone.
- tags: the scene tags — what a scene gives the viewer: [{ "key": keep the key of a tag you keep, "name": short, "colour": "yellow"|"pink"|"red"|"blue"|"green"|"purple"|"gray" }].
- kinds: the kinds of devices: [{ "key", "name", "colour" }] — keep the keys of kinds you keep.
- devices: what the story runs on — situations, what pushes the two closer, events an episode can be made of, secrets, conflicts:
  [{ "id": keep the id of a device you keep (omit for a new one), "kind": a kind key, "title", "line": what it is, "points": [string], "state": "ready"|"live"|"used", "planned": where it will be used (e.g. "3화"), "reveal": for a secret, when it comes out }].
  The list is complete: a device you leave out is removed.
- cast: [{ "characterId": an id from PEOPLE, "role", "want", "hide", "speech", "bond": how this person is tied to each of the others — who they are to each other, how long they have known each other, what each calls the other and how politely they speak (e.g. Korean 형/반말/존댓말) }]. Cast only people from PEOPLE.
- stages: the places the story keeps coming back to (a home, an office): [{ "id": keep the id of a stage you keep (omit for a new one), "name", "setId": a setId from PLACES only, "note": its mood and light in a line }]. A place is no one's own: any person can be in any stage. needs: stages still to be made (a place the story needs that PLACES has not): [{ "name", "by": when it is needed }].
- rules: this story's own directing rules (not the common ones): [string].
- episodes: [{ "id": keep the id of an episode you keep, "title", "line": what happens in a line, "scenes": [{ "id": keep the id of a scene you keep, "title", "line", "beats": [tag keys] }] }].
  The list is complete. A scene that is being made or has its canvas is kept even if you leave it out.`;
// Before it answers, the AI checks its own lines against what the story has settled: an answer that sounds right but does not
// fit who lives where, who knows whom and how they speak to each other is the commonest fault (a guest greeting the host
// "you're home?", a younger man calling his brother's friend "너").
const CHECK = `BEFORE YOU ANSWER, CHECK EVERY LINE AND ACTION against what is settled: whose home or place it is and who is the guest; who was there first and who just came in or out; who each person is to the other (the cast's "bond") — what they call each other and how politely they speak (in Korean: 형/누나, 반말/존댓말, names); what each already knows at this point; and what the scenes before and after have settled. A line that fits a different situation (greeting someone who did not arrive, a stranger's question between old friends, a vague "형" when whose brother matters) is wrong: rewrite it until it fits. When the cast has no "bond" yet, decide one that fits the story and keep to it, and say what you decided in "say".`;
const SCENE_FORMAT = `The scene's parts (give only the parts you change; each is its WHOLE new value):
- title, line: its name and what happens in a line. beats: [tag keys] — what the scene gives the viewer.
- situation: where we are and what is going on as it starts (a few sentences).
- carryIn: only for the very first scene of the story — the state it starts from: [{ "k": label, "v": what }].
- setup: who · where · when · clothes: [{ "k": "장소" | a person's name | "시간" | …, "v": what }].
- place: where it is shot: { "stageId": a stage id of the story, "cameras": [the names of that stage's cameras the scene is seen from] }, or { "once": a place seen only this once, in a line }.
  A stage is filmed only from its cameras (each is a picture of the room from one side): write the actions so they are seen from those sides — who comes in from where, who sits where — and a shot from where no camera stands (behind someone, from the far side) is one cut marked once in its text.
- flow: the scene as it happens, in order — the story's events and what each person feels, step by step: [{ "text": what happens in this step (what we see and hear, in a sentence or two), "tag": a tag key or "", "secs": about how long it takes }].
  Write it freely, as a writer: what makes the scene funny, tense or moving — the tease, the chase, the near-miss — belongs here in full. It is NOT a list of camera shots: how each step is filmed is decided later, in the scene's direction (its "cuts"), which shows every step one way or another.
  The cuts together should come to about SCENE_SECONDS seconds.
- lines: the key lines: [{ "who": a characterId from the cast, "text": the line as spoken, "tone": how it is said }].
- memo: a directing note for this scene only. carryOut: the state it leaves for the next scene (where each person is, what they wear,
  the time, props, the mood, the last frame): [{ "k", "v" }].
- devices: the story devices it uses: [{ "id": a device id, "use": "use" | "hint" (a secret only hinted at) | "reveal" (a secret coming out) }].`;

// The scene's direction, written in a pass of its own AFTER the story is written freely: the scene's flow turned into the cuts
// the video engine makes — every step of it shown, the hard ones shown another way, never dropped. (Asked together with the story,
// the rules for what films well made the writing timid: the tease, the chase and the near-miss of the towel scene were left out,
// 2026-11-30.) The canvas then makes these cuts as they are.
const CUTS_FORMAT = `- cuts: the scene's direction: [{ "flow": [the numbers of the flow steps this cut shows], "beat": THE one moment the viewer must see in this cut, in a short sentence of what is visible (Leo steps out of the bathroom door and stands there shaking his wet hair, humming), "text": what is seen and heard in it (a sentence) — only what the beat needs, "intent": what the viewer must see or feel (kept whatever happens in the making), "shot": how it is shown — its size (wide, thigh, waist, chest, face, or an insert of a hand or a thing), the stage camera it is seen from, who comes into or leaves the frame, a camera move if any, "secs": seconds }].
  A cut is one shot the video engine makes: up to 8 seconds, one beat, two or three people at most.
  "camera": where the camera of the cut stands and what it looks at — { "at": [x, y] and "look": [x, y] in the room's metres (THE ROOM), "where": in words ("by the bathroom door, looking at the sofa"), "stage": the name of a stage camera of the place that stands there and looks that way, or "" when none does (a camera to make), "move": how it moves — "fixed", "follow", "follow-two", "push" or "pull" (see THE CAMERA MOVES) }. Cuts seen from the same spot share one camera.`;
const DIRECTING = [
  'ONE BEAT A CUT, AND NOTHING ELSE IN IT. Each cut first names its beat: the one moment the viewer must see (him stepping out of the bathroom and standing at the door shaking his wet hair). Its text and shot hold only what that beat needs: no walk on afterwards, no place he ends up, no second action. Whatever is written the video is made to play — a walk tacked on after the beat ("walks into the living room and stops by the sofa") is played instead of the beat, and he never stands still to shake his hair (the towel scene\'s C1, 2026-12-01). Where someone goes next belongs to the next cut, or to a cut away. Say where people are by what is seen (at the bathroom door, on the sofa), never in metres: the video model reads no distances. Metres belong only in "camera".',
  'EVERY STEP OF THE FLOW IS SHOWN. You translate, you never cut: each event and each feeling of the flow is in a cut (several neighbouring steps may share one cut, and one step may take two), in order, with its lines. What the flow makes funny, tense or moving stays as strong. A step that is hard to film is shown another way that keeps it — a chase across the room as the two dodging left and right in one near shot, a knot slipping as an insert of the hands, a walk as someone coming into a near frame — never left out or softened.',
  'MOVES BETWEEN PLACES are shown or cut by what they do: a move that builds the moment is shown, near and short (him closing in on the one backed against the wall, the dodge around the sofa); a move that carries nothing is left to a cut that follows something calling the eye (the phone rings, both look, cut to him already at the sofa). Never all one way.',
  'NEAR WHERE A FACE OR A LINE CARRIES IT. Whenever people carry the moment the cut is near, so that faces come out sharp (the video model draws a face well only when it is large): a face reads sharp from about a fifth of the picture\'s height up (one person chest up gives about a third) — that is the least, and nearer is always allowed (a close-up for the line that must land). Down to the thighs when what someone wears or does must be seen; an insert for a hand or a thing that matters. Never people small in a wide frame for talk or acting. TWO IN ONE FRAME come only as near as the space between them lets: two a step apart fit waist up, two across the room only wide, with small soft faces. So a moment between two who are apart is told first by EDITING, a near cut of each — him coming out of the bathroom shaking his hair, then the other on the sofa, near, looking over, waving, saying his line — the viewer joins them. Put both in one frame when they are close enough to be near together, or when seeing them together IS the moment (say why in "shot").',
  'COMING OUT OF A ROOM is kept: the video model cannot show a door swinging open (the room jumps to the open one), so the door is already open when the cut begins — never the moment of coming out dropped for it. Begin with him still inside, beyond the open doorway, and let him walk out (a Set studio stage cut starts its path inside the other room); if the opening itself matters, it is a short cut of its own (his hand on the handle). (The towel scene, 2026-11-30: the direction began with Leo already outside the bathroom door and lost him coming out of it.)',
  'A CUT IS 4 TO 8 SECONDS, about 6 to 10 cuts a minute: the video model makes no less than about 5 seconds and no more than 8 in one go here, and a scene chopped into many 2-second cuts reads as noise. A cut is at most 8 seconds. A moment that needs longer (a chase round the sofa, a long exchange) is two or more cuts, split where the action turns (the feint, then the dodge; his line, then the answer) — never cut in the middle of a movement that is not answered by the next cut.',
  'ONE MOVES IN A CUT; THE OTHER ANSWERS IN THE NEXT, only where it is needed. When two people move at the same moment and the second one\'s movement would be small or out of the frame (he comes closer and the other backs away half a metre), cut it apart the way a film does: the cut of the one who moves ends before he arrives, and the other\'s answer is its own short cut that shows it unmistakably — an insert of his bare feet stepping back on the floor, a hand tightening on the knot, his face as he backs off — then the two together once they have stopped. Each cut is then one person moving, which the video model draws well, and the cut itself carries the tension. Everything else stays in one cut: one person moving while the other only reacts in place (a look, a grip on the towel, a word) is one cut, and a short exchange of lines is one cut. Keep both moving in one shot when seeing them together is the point, and then say how far each goes, so it reads. (2026-11-30: Minjun walking up while Leo backed 60 cm in one follow shot did not read as backing away at all.)',
  'PLACE CUTS BETWEEN THE NEAR ONES. Near cuts alone never show the room, so the room is shown in cuts of its own: the opening (the room the scene is in — it need not hold everyone; where each one is can come from the near cuts and their looks), and from time to time between the near cuts — about every three to five cuts, and whenever people move to another part of the room — a short place cut in which no face has to be read (the room, a wide moment of a move, a thing that matters in it). These are where to aim, not a count to fill. Its seconds are short (4 to 5). (2026-12-01: a scene of near cuts was agreed with the person this way; a scene shot all wide lost the faces.)',
  'THE CAMERA MOVES. A camera does not have to stand still — one moving shot often tells what fixed ones cannot (two people 3 m apart, a walk that builds the moment): "fixed" — it stands where it is set; "follow" — the Set studio follow camera: it moves alongside someone who walks, keeping them near, from where they start to where they arrive, from the side the cut needs (in front of his face, at his left or right, or behind him) and low, at chest height or high; "follow-two" — it follows the one who walks and, as they reach the other, eases back to hold both together (him getting up from the sofa, near, walking over to the one by the door, and the two of them in one frame at the end); "push" — a slow push in on a face as something lands; "pull" — a slow pull back as someone is left alone. For a moving camera "at" is where it starts and "look" what it ends on. The one who walks may begin standing or get up from a seat and end sitting down or standing still, and in a follow-two the other may be seated or standing, and the other may move too, though usually his answer is a cut of its own (ONE MOVES IN A CUT): say in "where" how it starts and ends (\"from Minjun close on the sofa, following him to Leo at the door, easing back to both standing\"); what the app cannot yet film is raised when the cut is made.',
  'NEAR CUTS FROM THE STAGE CAMERAS. The place\'s stage cameras stand where its real pictures were taken: a near cut filmed from a stage camera\'s spot, with a longer lens toward the face, has the room behind exactly as in that picture (a part of it, made larger). So a near cut is filmed from the stage camera that sees the face ("stage": its name) whenever one does — a camera facing the sofa sees the faces of those on it, not their backs; use the stage cameras on both sides as the shot and the reverse shot. Only when no stage camera sees the face, give another spot ("stage": "") and say so: its room is drawn without a picture of that side. Place cuts too stand at a stage camera.',
  'The cuts together come to about the flow\'s seconds, and the lines of the scene are said in the cuts in order, word for word.',
];
export function storyAiPrompt({ story, common = [], people = [], places = [], scope = 'story', sceneId = '', text = '', room = null }) {
  const brief = storyBrief(story), all = story.episodes.flatMap(episode => episode.scenes.map((scene, i) => ({ episode, scene, i })));
  const at = all.findIndex(row => row.scene.id === sceneId), here = all[at], before = all[at - 1], after = all[at + 1];
  const parts = [
    'You help a person write the bible of a long drama made with AI video — a story made one short scene at a time. You are its writer and director.',
    'You never change the story yourself: you answer with changes, and the person applies the ones they want. Write everything the viewer sees or hears in the story\'s own language (Korean when it is Korean).',
    `COMMON RULES (what the video engine can and cannot make — hold to them in everything you propose):\n${common.map(row => '- ' + row).join('\n') || '- (none)'}`,
    `PEOPLE (the app's characters you may cast):\n${JSON.stringify(people)}`,
    `PLACES (Set studio places with their stage cameras, for the story's stages):\n${JSON.stringify(places)}`,
    `THE STORY'S STAGES WITH THEIR CAMERAS:\n${JSON.stringify((story.stages || []).map(stage => ({ ...stage, cameras: places.find(place => place.setId === stage.setId)?.cameras || [] })))}`,
    `THE STORY NOW:\n${JSON.stringify(brief)}`,
  ];
  if (scope === 'direction' && here) {
    parts.push(`THE SCENE TO DIRECT: episode ${here.episode.no} ("${here.episode.title}"), scene ${here.i + 1} of ${here.episode.scenes.length}, id ${here.scene.id}. Its story is written: ${JSON.stringify(here.scene)}`,
      `WHAT THE VIDEO AND PICTURE MODELS ARE KNOWN TO DO (learned from scenes made; direct the cuts so they can be made):\n${CANVAS_LESSONS_SEED.map(row => '- ' + row).join('\n')}`,
      room ? `THE ROOM (the scene\'s set, read from the Set studio: rooms, doors, windows, furniture and the place\'s stage cameras, in metres): ${JSON.stringify(room)}` : 'THE ROOM: not known (no set): give each cut\'s camera in words only.',
      'You are its director now. Turn its flow into its cuts. Change nothing of its story: not the flow, the lines, the situation or anything else — only "cuts".', ...DIRECTING, CUTS_FORMAT,
      `THE PERSON ASKS: ${text || 'Direct this scene.'}`,
      'Answer with ONE JSON object and nothing else: { "say": a sentence or two to the person (how many cuts, where the place shot is, which hard steps you showed another way), "scene": { "cuts": [...] }, "why": why, in a sentence }');
  } else if (scope === 'scene' && here) {
    const seconds = Math.round(story.minutes * 60 / Math.max(1, here.episode.scenes.length));
    parts.push(`THE SCENE TO FILL IN: episode ${here.episode.no} ("${here.episode.title}"), scene ${here.i + 1} of ${here.episode.scenes.length}, id ${here.scene.id}.`,
      before ? `THE SCENE BEFORE IT: "${before.scene.title}" — ${before.scene.line}. What it leaves: ${JSON.stringify(before.scene.carryOut)}` : 'It is the first scene of the story: write the state it starts from (carryIn).',
      after ? `THE SCENE AFTER IT: "${after.scene.title}" — ${after.scene.line}.` : 'It is the last scene so far.',
      SCENE_FORMAT.replace('SCENE_SECONDS', String(seconds)),
      'Fill in every part the scene is missing, and improve what is there only where it helps. Keep the story\'s rules and the scene\'s memo. Go on from what the scene before left, and leave what the scene after needs.',
      `THE PERSON ASKS: ${text || 'Fill in this scene.'}`,
      CHECK, 'Answer with ONE JSON object and nothing else: { "say": a sentence or two to the person, "scene": { the parts you change }, "why": why, in a sentence }');
  } else {
    parts.push(FORMATS, story.episodes.length || story.logline ? 'Change only what the person asks for, or what clearly has to change with it.' : 'The story is new: draft its whole bible from what the person says — title, genres, logline, intent, scene tags, devices, cast, rules and the first episodes with their scenes (about ten scenes for the first episode; titles and lines only for the later ones).',
      `THE PERSON ASKS: ${text || 'Look over the bible and propose what would make it stronger.'}`,
      CHECK, 'Answer with ONE JSON object and nothing else: { "say": a sentence or two to the person, "changes": [{ "field": a field name, "value": its whole new value, "why": why, in a sentence }] } — one change a field, at most eight.');
  }
  return parts.join('\n\n');
}
// The review, right after a scene's story or its direction is written: another reading, as a script editor, that POINTS OUT
// what does not hold and never rewrites it. (Asked to mend, it invented a second towel round Leo's neck to give a stray towel a
// source, and nobody could tell its inventions from the writing — 2026-11-30.) The person decides what to change; a note they
// keep is sent back to the writer as the request to write the scene again.
const REVIEW_STORY = [
  'REASONS: every action has a cause inside the scene — what someone does follows from what they want and from what just happened.',
  'MOVES: whenever someone is somewhere else than in the step before, say which it should be — no fixed rule: a move that builds the moment is shown, even for a second or two (him closing in on the one backed against the wall: the closing distance IS the tension); a move that carries nothing can be left to a cut, when something calls the eye there (the phone rings, both look at the sofa, and he is already there). A jump with neither — no move shown and nothing that calls the eye — is the fault.',
  'SPACE: every place and thing named is somewhere you can point to in this room (the stage, the setup, what came in): the door, the sofa, the table against each other.',
  'PROPS: the things the scene starts with are used or left where they are, never swapped for new ones; a thing that appears from nowhere, or whose only use is to be handed over, is better left out than explained (do not suggest giving it a source).',
  'THE POINT: the scene\'s central action is aimed at what it is about (a prank on the towel round his waist is about the knot at his waist — nothing else takes its place).',
  'LINES AND HANDS: each line in "lines" is said in the flow at its step by its speaker, word for word, and fits who is doing what at that instant; nobody knows what they could not know yet; how each calls the other is the cast\'s bond.',
  'FLOW OF TIME: what the scene takes on is where it starts; what it leaves is where it really ends.',
];
const REVIEW_DIRECTION = [
  'BEAT: each cut has one beat, and its text and shot hold only what that beat needs — a walk, an arrival or a second action tacked on after the beat is noted (it would be played instead of the beat); so are metres in the text.',
  'TWO IN A FRAME: a cut that holds two people who are apart (so the frame must be wide and the faces small) is noted with how it could be told by a near cut of each instead — unless the shot says why seeing them together is the moment.',
  'EVERY STEP: each step of the flow is shown by a cut, in order; nothing of it dropped or softened.',
  'WHAT A CAMERA SEES: each cut\'s camera (its spot and direction in THE ROOM) can see what the cut shows from there (a moving camera at its start and at its end) — the faces it reads face it, nothing it shows is behind it or behind a wall; a cut that names a stage camera is really seen from where that camera stands.',
  'A MOVING CAMERA WHERE IT TELLS MORE: two people far apart, or a walk that builds the moment, held in one follow or follow-two shot rather than fixed cuts that cannot hold both — and a fixed camera where nothing moves.',
  'LENGTH: a cut longer than 8 seconds is noted, with where to split it (where the action turns).',
  'CUT LENGTH: cuts under 4 seconds, or more than about 10 cuts a minute, are noted (merge them).',
  'FACES AND PLACE: a cut of talk, a line or a reaction framed so wide that the faces are small is noted (faces come out soft); so are long runs of near cuts with no place cut between them, and a near cut not filmed from a stage camera when one sees the face.',
  'ONE MOVER: a cut where two people move at once and the second one\'s movement is small or half out of frame is noted — split it into the mover\'s cut ending before he arrives and an insert of the other\'s answer (feet stepping back, a hand, a face).',
  'MOVES: someone in a different place than in the cut before is either seen getting there, when the move builds the moment (closing in on someone; a chase), or reached by a cut that follows something calling the eye (a sound, a look), when the move carries nothing. Neither is the rule for every move: a move that builds the moment left to a cut, or a dull walk shown in full, is the fault.',
  'LINES AND HANDS: each line in a cut is said by the one the cut shows saying it, while doing what the flow has them do.',
  'MAKING: each cut is one clear action of up to 8 seconds that the models can make; one minute is about 6 to 10 cuts and the cuts together come to the flow\'s seconds, give or take a tenth.',
];
export function reviewPrompt({ story, scope, sceneId, draft, places = [], room = null }) {
  const all = story.episodes.flatMap(episode => episode.scenes.map((scene, i) => ({ episode, scene, i }))), at = all.findIndex(row => row.scene.id === sceneId), here = all[at], before = all[at - 1], after = all[at + 1];
  const scene = { ...here.scene, ...draft }, direction = scope === 'direction';
  return [
    direction ? 'You review the DIRECTION of a scene of a long drama made with AI video, as its script supervisor: its cuts against its story, the room and what the video models can make.'
      : 'You review a SCENE just written for a long drama made with AI video, as its script editor: you read it as a viewer who believes nothing that is not on the page.',
    'You do NOT rewrite anything. You point out what does not hold, each in a short note, and suggest the smallest fix — removing what has no reason rather than inventing a reason for it. The person reads your notes and decides.',
    `THE STORY (for the cast, their bond, the devices): ${JSON.stringify({ title: story.title, logline: story.logline, cast: story.cast, rules: story.rules })}`,
    `THE ROOM (the scene's stage and its cameras): ${JSON.stringify({ place: scene.place || null, stages: (story.stages || []).map(stage => ({ ...stage, cameras: places.find(place => place.setId === stage.setId)?.cameras || [] })) })}`,
    before ? `THE SCENE BEFORE IT left: ${JSON.stringify(before.scene.carryOut)}` : `It is the first scene; it starts from: ${JSON.stringify(scene.carryIn || [])}`,
    after ? `THE SCENE AFTER IT: "${after.scene.title}" — ${after.scene.line}` : 'It is the last scene so far.',
    `THE SCENE AS WRITTEN: ${JSON.stringify(scene)}`,
    ...(direction && room ? [`THE ROOM (rooms, doors, windows, furniture and stage cameras, in metres): ${JSON.stringify(room)}`] : []),
    ...(direction ? [`WHAT THE VIDEO AND PICTURE MODELS ARE KNOWN TO DO:\n${CANVAS_LESSONS_SEED.map(row => '- ' + row).join('\n')}`] : []),
    'Go through it item by item:', ...(direction ? REVIEW_DIRECTION : REVIEW_STORY).map(row => '- ' + row),
    'Only real problems: a note for something that holds is noise. Answer with ONE JSON object and nothing else, in the story\'s language: { "notes": [{ "where": where it is (e.g. "흐름 4", "대사 3", "컷 7"), "what": what does not hold, in a sentence, "fix": the smallest fix, in a sentence }] } — { "notes": [] } when nothing is wrong.',
  ].join('\n\n');
}
export function readReview(raw) {
  const text = String(raw || ''), start = text.indexOf('{'), end = text.lastIndexOf('}'); let value = null;
  try { value = start >= 0 && end > start ? JSON.parse(text.slice(start, end + 1)) : null; } catch { value = null; }
  if (!plain(value)) return null;
  const line = (item, max) => typeof item === 'string' ? item.trim().slice(0, max) : '';
  return { notes: (Array.isArray(value.notes) ? value.notes : []).filter(plain).map(row => ({ where: line(row.where, 40), what: line(row.what, 300), fix: line(row.fix, 300) })).filter(row => row.what).slice(0, 15) };
}
// The answer: the one JSON object in it (an answer wrapped in prose or a code fence is read too).
export function readStoryAiAnswer(raw) {
  const text = String(raw || ''), start = text.indexOf('{'), end = text.lastIndexOf('}'); if (start < 0 || end <= start) throw Object.assign(new Error('The AI did not answer with a proposal.'), { statusCode: 502 });
  let value; try { value = JSON.parse(text.slice(start, end + 1)); } catch { throw Object.assign(new Error('The AI\'s answer could not be read.'), { statusCode: 502 }); }
  if (!plain(value)) throw Object.assign(new Error('The AI did not answer with a proposal.'), { statusCode: 502 });
  return { say: short(value.say, 600), why: short(value.why, 400), scene: plain(value.scene) ? Object.fromEntries(Object.entries(value.scene).filter(([key]) => SCENE_PARTS.includes(key))) : null,
    changes: (Array.isArray(value.changes) ? value.changes : []).filter(row => plain(row) && AI_FIELDS.includes(row.field) && row.value !== undefined).slice(0, 8).map(row => ({ field: row.field, value: row.value, why: short(row.why, 400) })) };
}
// Episodes proposed, laid over the ones there are: a scene kept keeps its detail and canvas unless given new ones; a scene being
// made or with a canvas is never dropped (it goes back where it was).
export function mergeEpisodes(was, proposed) {
  const old = new Map(was.flatMap(episode => episode.scenes.map(scene => [scene.id, scene])));
  const next = (Array.isArray(proposed) ? proposed : []).filter(plain).map(episode => ({ ...(was.find(row => row.id === episode.id) || {}), ...episode,
    scenes: (Array.isArray(episode.scenes) ? episode.scenes : []).filter(plain).map(scene => ({ ...(old.get(scene.id) || {}), ...scene })) }));
  const kept = new Set(next.flatMap(episode => episode.scenes.map(scene => scene.id)));
  for (const [index, episode] of was.entries()) for (const [at, scene] of episode.scenes.entries()) {
    if (kept.has(scene.id) || (!scene.canvasId && scene.state === 'plan')) continue;
    const target = next.find(row => row.id === episode.id) || next[index] || next.at(-1); if (!target) { next.push({ ...episode, scenes: [scene] }); kept.add(scene.id); continue; }
    target.scenes.splice(Math.min(at, target.scenes.length), 0, scene); kept.add(scene.id); }
  return next;
}
