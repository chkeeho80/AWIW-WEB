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
const CUTS_FORMAT = `- cuts: the scene's direction: [{ "flow": [the numbers of the flow steps this cut shows], "text": what is seen and heard in it (a sentence), "intent": what the viewer must see or feel (kept whatever happens in the making), "shot": how it is shown — its size (wide, thigh, waist, chest, face, or an insert of a hand or a thing), the stage camera it is seen from, who comes into or leaves the frame, a camera move if any, "secs": seconds }].
  A cut is one shot the video engine makes: 4 to 12 seconds, one clear action, two or three people at most.`;
const DIRECTING = [
  'EVERY STEP OF THE FLOW IS SHOWN. You translate, you never cut: each event and each feeling of the flow is in a cut (several neighbouring steps may share one cut, and one step may take two), in order, with its lines. What the flow makes funny, tense or moving stays as strong. A step that is hard to film is shown another way that keeps it — a chase across the room as the two dodging left and right in one near shot, a knot slipping as an insert of the hands, a walk as someone coming into a near frame — never left out or softened.',
  'NEAR WHERE A FACE OR A LINE CARRIES IT. Waist up for talk and for faces, chest up or closer for the line that must land and for reactions, down to the thighs when what someone wears or does must be seen; an insert for a hand or a thing that matters. These are defaults: when the moment wants another way (a shot that opens up as he walks off), write it and say where the face is read.',
  'ONE SHOT OF THE PLACE, where it helps the viewer (the opening, or when the people move apart): wide, the room and where everyone is, in which no face has to be read.',
  'SEEN FROM WHERE A CAMERA STANDS. A stage is filmed only from its stage cameras: each cut names the one it is seen from, and what it shows must be what that camera can see (a camera that faces the sofa sees the faces of those sitting on it, not their backs).',
  'The cuts together come to about the flow\'s seconds, and the lines of the scene are said in the cuts in order, word for word.',
];
export function storyAiPrompt({ story, common = [], people = [], places = [], scope = 'story', sceneId = '', text = '' }) {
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
// The review, right after a scene's story or its direction is written and before the person sees it: another reading, as a
// script editor, that finds what does not hold and puts it right. (A scene written freely had a T-shirt taken out of a bag for no
// reason, a threshold nobody had placed, and "hold it tight" said by the one holding the towel — 2026-11-30. The writer does not
// see these in its own text.) The story is reviewed before it is directed: a direction of a broken story is broken too.
const REVIEW_STORY = [
  'REASONS: every action has a cause inside the scene — what someone does follows from what they want and from what just happened (a shirt is fetched because he is cold or bare, and it comes from somewhere already in the scene).',
  'SPACE: every place and thing named is somewhere you can point to in this room (the stage and its cameras, the setup, what came in): where the door, the threshold, the sofa are against each other, and who stands where at each step. Nothing appears that the room or the scene before did not have.',
  'PROPS: the things the scene starts with (carryIn, setup, what the scene before left) are used or left where they are, never swapped for new ones; a thing used later was seen or said before. Where each thing comes from must be natural for this place and these people: in the home of a person his own things are at hand (his clothes are in his room, not in the bag of a guest); a thing handed over is one the other needs at that moment (nobody is handed a towel he is already wearing).',
  'EVERY LINE IN ITS PLACE: each line in "lines" is said in the flow, at the step where it is said, by the one the flow has saying it, word for word — a line in the list that the flow never has someone say, or a flow line missing from the list, is a fault.',
  'LINES AND HANDS: each line fits who is doing what at that instant — a line about holding something is said to the one who will hold it, after it is handed over; nobody answers a question that was not asked; how each calls the other is the cast\'s bond.',
  'FLOW OF TIME: what the scene takes on (the scene before, carryIn) is where it starts; what it leaves (carryOut) is where it really ends.',
  'KEEP THE STORY: the review mends, it does not tame — what makes the scene funny, tense or moving stays as strong; change as little as a fix needs.',
];
const REVIEW_DIRECTION = [
  'EVERY STEP: each step of the flow is shown by a cut, in order; nothing of it dropped or softened.',
  'WHAT A CAMERA SEES: each cut is seen from a stage camera that can see it (a camera facing the sofa sees the faces of those on it, not their backs; someone behind a door is not seen from the other side of it).',
  'LINES AND HANDS: each line in a cut is said by the one the cut shows saying it, while doing what the flow has them do.',
  'MAKING: each cut is one clear action of 4 to 12 seconds that the models can make (the lessons), the faces that carry a moment near, one shot of the place where it helps; a cut that asks for something the models are known to fail is shown another way.',
];
export function reviewPrompt({ story, scope, sceneId, draft, places = [] }) {
  const all = story.episodes.flatMap(episode => episode.scenes.map((scene, i) => ({ episode, scene, i }))), at = all.findIndex(row => row.scene.id === sceneId), here = all[at], before = all[at - 1], after = all[at + 1];
  const scene = { ...here.scene, ...draft }, direction = scope === 'direction';
  return [
    direction ? 'You review the DIRECTION of a scene of a long drama made with AI video, as its script supervisor: its cuts against its story, the room and what the video models can make.'
      : 'You review a SCENE just written for a long drama made with AI video, as its script editor: you read it as a viewer who believes nothing that is not on the page, and you put right what does not hold.',
    `THE STORY (for the cast, their bond, the devices): ${JSON.stringify({ title: story.title, logline: story.logline, cast: story.cast, rules: story.rules })}`,
    `THE ROOM (the scene's stage and its cameras): ${JSON.stringify({ place: scene.place || null, stages: (story.stages || []).map(stage => ({ ...stage, cameras: places.find(place => place.setId === stage.setId)?.cameras || [] })) })}`,
    before ? `THE SCENE BEFORE IT left: ${JSON.stringify(before.scene.carryOut)}` : `It is the first scene; it starts from: ${JSON.stringify(scene.carryIn || [])}`,
    after ? `THE SCENE AFTER IT: "${after.scene.title}" — ${after.scene.line}` : 'It is the last scene so far.',
    `THE SCENE AS WRITTEN: ${JSON.stringify(scene)}`,
    ...(direction ? [`WHAT THE VIDEO AND PICTURE MODELS ARE KNOWN TO DO:\n${CANVAS_LESSONS_SEED.map(row => '- ' + row).join('\n')}`] : []),
    'Go through it item by item:', ...(direction ? REVIEW_DIRECTION : REVIEW_STORY).map(row => '- ' + row),
    `Then answer with ONE JSON object and nothing else: { "scene": { only the parts you corrected, each its WHOLE new value, in the same form as written${direction ? ' ("cuts")' : ''} }, "fixed": [one short sentence in the story's language for each thing you put right: what was wrong and how it reads now], "ask": [a question in the story's language for each problem whose fix would change where the story goes — those you leave as they are] }. When nothing needs fixing: { "scene": {}, "fixed": [], "ask": [] }.`,
  ].join('\n\n');
}
export function readReview(raw) {
  const text = String(raw || ''), start = text.indexOf('{'), end = text.lastIndexOf('}'); let value = null;
  try { value = start >= 0 && end > start ? JSON.parse(text.slice(start, end + 1)) : null; } catch { value = null; }
  if (!plain(value)) return null;
  const list = items => (Array.isArray(items) ? items : []).filter(item => typeof item === 'string' && item.trim()).map(item => item.trim().slice(0, 300)).slice(0, 12);
  return { scene: plain(value.scene) ? Object.fromEntries(Object.entries(value.scene).filter(([key]) => SCENE_PARTS.includes(key))) : {}, fixed: list(value.fixed), ask: list(value.ask) };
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
