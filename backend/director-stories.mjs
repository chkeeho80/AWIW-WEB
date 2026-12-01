// Stories: the bible a long piece is made against. One story holds what the piece is (logline, intent, tone), the devices it
// is built on (as many as it needs, of kinds it can add to), its people (the app's own characters, linked, not copied) and its stages (Set studio
// places it keeps coming back to), the rules its scenes follow, and its episodes and scenes — each scene with its detail (what it
// takes on, its situation, its flow of cuts, its lines, what it leaves for the next one, the devices it uses) and the canvas
// it is made on. Every change is written down and can be put back. A story that is removed goes to the trash first.
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { storyAiPrompt, readStoryAiAnswer, mergeEpisodes, SCENE_PARTS, reviewPrompt, readReview } from './director-stories-ai.mjs';

const ID = /^[A-Za-z0-9_-]{8,80}$/, CHAR = /^[A-Za-z0-9_-]{1,120}$/;
const fail = (statusCode, message, code) => Object.assign(new Error(message), { statusCode, ...(code ? { code } : {}) });
const plain = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const words = (value, max = 2000) => typeof value === 'string' ? value.replace(/\r\n/g, '\n').slice(0, max) : '';
const lines = (value, max = 40, each = 400) => (Array.isArray(value) ? value : []).map(row => words(row, each).trim()).filter(Boolean).slice(0, max);
const stamp = () => new Date().toISOString();
// What a story is made of: its devices — the situation that keeps the two together, what pushes them closer, events an
// episode can be made of, secrets, conflicts, and any kind the person adds. As many as the story needs, each with the scenes
// that use it (kept on the scenes, so the two cannot disagree).
export const DEVICE_STATES = ['ready', 'live', 'used'];
export const BASE_KINDS = [{ key: 'base', name: '바닥 상황', colour: 'blue' }, { key: 'engine', name: '관계 장치', colour: 'pink' }, { key: 'event', name: '사건 거리', colour: 'yellow' }, { key: 'secret', name: '비밀', colour: 'purple' }, { key: 'conflict', name: '갈등', colour: 'red' }];
const SCENE_USES = ['use', 'hint', 'reveal'];
// A story's own scene tags (what a scene gives the viewer: in a romantic comedy a laugh, a flutter, a tease; in a thriller
// tension, a turn, a clue). Each has a key the scenes keep, a name and a colour from a small palette.
export const TAG_COLOURS = ['yellow', 'pink', 'red', 'blue', 'green', 'purple', 'gray'];
const TAG_KEY = /^[A-Za-z0-9_-]{1,40}$/;
export const ROMCOM_TAGS = [{ key: 'laugh', name: '웃음', colour: 'yellow' }, { key: 'flutter', name: '설렘', colour: 'pink' }, { key: 'tease', name: '아슬', colour: 'red' }];
export const SCENE_STATES = ['plan', 'making', 'done'];
// (Making rules — what the engine can make — hold for every story: they are the stories' common rules, kept once, not here.)
const FIELDS = ['title', 'working', 'genres', 'ratio', 'minutes', 'logline', 'intent', 'tags', 'kinds', 'devices', 'cast', 'stages', 'needs', 'rules', 'episodes'];
// (A change sets these first: what comes after is held against them.)
const FIRST = ['tags', 'kinds', 'devices'];
const firstOrder = (a, b) => (FIRST.includes(a) ? FIRST.indexOf(a) : 9) - (FIRST.includes(b) ? FIRST.indexOf(b) : 9);
const LIMIT = { stories: 200, history: 400, episodes: 60, scenes: 40, cast: 12, stages: 20, kinds: 12, devices: 80, flow: 30, pairs: 12, lines: 20 };
// A short list of "label: value" pairs (what a scene takes on, is set in, and leaves).
const pairs = value => (Array.isArray(value) ? value : []).filter(plain).map(row => ({ k: words(row.k, 30).trim(), v: words(row.v, 200).trim() })).filter(row => row.k || row.v).slice(0, LIMIT.pairs);
const keyed = (value, max) => { const seen = new Set(); return (Array.isArray(value) ? value : []).filter(plain).map(row => ({ ...row, key: TAG_KEY.test(row.key || '') && !seen.has(row.key) ? row.key : 't' + randomUUID().slice(0, 8) }))
  .filter(row => !seen.has(row.key) && seen.add(row.key)).slice(0, max); };

// What a field may hold, cleaned: anything else is dropped rather than refused, so a half-filled form still saves.
export function cleanField(name, value, story = null) {
  switch (name) {
    case 'title': return words(value, 120).trim() || 'Untitled story';
    case 'working': return value === true;
    case 'genres': return lines(value, 8, 40);
    case 'ratio': return ['16:9', '9:16', '1:1', '2.39:1'].includes(value) ? value : '16:9';
    case 'minutes': return Number.isFinite(Number(value)) ? Math.max(1, Math.min(120, Math.round(Number(value)))) : 10;
    case 'logline': return words(value, 600);
    case 'intent': return words(value, 2000);
    case 'kinds': { const list = value === undefined ? structuredClone(BASE_KINDS) : keyed(value, LIMIT.kinds); return list.map(row => ({ key: row.key, name: words(row.name, 20).trim(), colour: TAG_COLOURS.includes(row.colour) ? row.colour : 'gray' })).filter(row => row.name); }
    case 'devices': { const kinds = story?.kinds || BASE_KINDS, seen = new Set();
      return (Array.isArray(value) ? value : []).filter(plain).map(row => ({ id: ID.test(row.id || '') && !seen.has(row.id) ? row.id : randomUUID(), kind: kinds.some(kind => kind.key === row.kind) ? row.kind : kinds[0]?.key || 'base',
        title: words(row.title, 120).trim(), line: words(row.line, 600), points: lines(row.points, 12, 200), state: DEVICE_STATES.includes(row.state) ? row.state : 'ready', planned: words(row.planned, 120).trim(), reveal: words(row.reveal, 120).trim() }))
        .filter(row => row.title && !seen.has(row.id) && seen.add(row.id)).slice(0, LIMIT.devices); }
    case 'cast': return (Array.isArray(value) ? value : []).filter(row => plain(row) && CHAR.test(row.characterId || '')).slice(0, LIMIT.cast)
      .map(row => ({ characterId: row.characterId, role: words(row.role, 80), want: words(row.want, 400), hide: words(row.hide, 400), speech: words(row.speech, 400), bond: words(row.bond, 600) }));
    // The stages of the story: the places it keeps coming back to, each a Set studio place with its stage cameras (a chosen
    // picture of the room made into a camera of the set). A place is no one's own: any person can be in any stage.
    case 'stages': { const seen = new Set(); return (Array.isArray(value) ? value : []).filter(row => plain(row) && ID.test(row.setId || '')).map(row => ({ id: ID.test(row.id || '') && !seen.has(row.id) ? row.id : randomUUID(),
      name: words(row.name, 60).trim(), setId: row.setId, note: words(row.note, 300).trim() })).filter(row => row.name && !seen.has(row.id) && seen.add(row.id)).slice(0, LIMIT.stages); }
    case 'needs': return (Array.isArray(value) ? value : []).filter(plain).map(row => ({ name: words(row.name, 80).trim(), by: words(row.by, 80).trim() })).filter(row => row.name).slice(0, 20);
    case 'rules': return lines(value, 40, 300);
    case 'tags': { const seen = new Set(); return (Array.isArray(value) ? value : []).filter(plain).map(row => ({ key: TAG_KEY.test(row.key || '') && !seen.has(row.key) ? row.key : 't' + randomUUID().slice(0, 8), name: words(row.name, 20).trim(), colour: TAG_COLOURS.includes(row.colour) ? row.colour : 'gray' }))
      .filter(row => row.name && !seen.has(row.key) && seen.add(row.key)).slice(0, 8); }
    case 'episodes': return (Array.isArray(value) ? value : []).filter(plain).slice(0, LIMIT.episodes).map((row, index) => ({
      id: ID.test(row.id || '') ? row.id : randomUUID(), no: index + 1, title: words(row.title, 120), line: words(row.line, 400),
      scenes: (Array.isArray(row.scenes) ? row.scenes : []).filter(plain).slice(0, LIMIT.scenes).map(scene => ({
        id: ID.test(scene.id || '') ? scene.id : randomUUID(), title: words(scene.title, 120), line: words(scene.line, 600),
        beats: [...new Set((Array.isArray(scene.beats) ? scene.beats : []).filter(beat => TAG_KEY.test(beat || '') && (!story?.tags || story.tags.some(tag => tag.key === beat))))].slice(0, 8),
        memo: words(scene.memo, 600), situation: words(scene.situation, 1200), carryIn: pairs(scene.carryIn), setup: pairs(scene.setup), carryOut: pairs(scene.carryOut),
        flow: (Array.isArray(scene.flow) ? scene.flow : []).filter(plain).map(cut => ({ text: words(cut.text, 300).trim(),
          // What the viewer must see or feel in the cut (kept whatever happens in the making), and how it is shown (size, view,
          // who comes into the frame): the director's choice, which the canvas may change with the person's yes, writing it back here.
          ...(words(cut.intent, 200).trim() ? { intent: words(cut.intent, 200).trim() } : {}), ...(words(cut.shot, 200).trim() ? { shot: words(cut.shot, 200).trim() } : {}),
          ...(words(cut.changed, 300).trim() ? { changed: words(cut.changed, 300).trim() } : {}), tag: story?.tags?.some(tag => tag.key === cut.tag) ? cut.tag : '', secs: Math.max(0, Math.min(600, Math.round(Number(cut.secs) || 0))) })).filter(cut => cut.text).slice(0, LIMIT.flow),
        // The scene's direction (a pass of its own after the story): the cuts the canvas makes, each with the flow steps it shows.
        cuts: (Array.isArray(scene.cuts) ? scene.cuts : []).filter(plain).map(cut => ({ flow: [...new Set((Array.isArray(cut.flow) ? cut.flow : []).map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= LIMIT.flow))].slice(0, 6),
          // Its beat: the one moment the viewer must see (the cut plays that and nothing more, 2026-12-01).
          ...(words(cut.beat, 200).trim() ? { beat: words(cut.beat, 200).trim() } : {}),
          text: words(cut.text, 300).trim(), ...(words(cut.intent, 200).trim() ? { intent: words(cut.intent, 200).trim() } : {}), ...(words(cut.shot, 300).trim() ? { shot: words(cut.shot, 300).trim() } : {}),
          ...(words(cut.changed, 300).trim() ? { changed: words(cut.changed, 300).trim() } : {}),
          // Where its camera stands and what it looks at, in the room's metres, and the stage camera that already gives it (or none:
          // a camera to make, from a spin of the place).
          ...(plain(cut.camera) ? { camera: { ...(Array.isArray(cut.camera.at) && cut.camera.at.length === 2 && cut.camera.at.every(Number.isFinite) ? { at: cut.camera.at.map(v => Math.round(v * 100) / 100) } : {}),
            ...(Array.isArray(cut.camera.look) && cut.camera.look.length === 2 && cut.camera.look.every(Number.isFinite) ? { look: cut.camera.look.map(v => Math.round(v * 100) / 100) } : {}),
            ...(words(cut.camera.where, 240).trim() ? { where: words(cut.camera.where, 240).trim() } : {}), stage: words(cut.camera.stage, 120).trim(),
            ...(['fixed', 'follow', 'follow-two', 'push', 'pull'].includes(cut.camera.move) ? { move: cut.camera.move } : {}) } } : {}),
          secs: Math.max(0, Math.min(600, Math.round(Number(cut.secs) || 0))) })).filter(cut => cut.text).slice(0, LIMIT.flow),
        lines: (Array.isArray(scene.lines) ? scene.lines : []).filter(plain).map(row => ({ who: CHAR.test(row.who || '') ? row.who : '', text: words(row.text, 300).trim(), tone: words(row.tone, 80).trim() })).filter(row => row.text).slice(0, LIMIT.lines),
        devices: (Array.isArray(scene.devices) ? scene.devices : []).filter(plain).filter((row, i, all) => (!story?.devices || story.devices.some(device => device.id === row.id)) && ID.test(row.id || '') && all.findIndex(other => other.id === row.id) === i)
          .map(row => ({ id: row.id, use: SCENE_USES.includes(row.use) ? row.use : 'use' })).slice(0, 20),
        // Where it is shot: one of the story's stages (a Set studio place) and the stage cameras of it the scene uses (their
        // pictures are its place), or a place seen only once, in words.
        ...(() => { if (!plain(scene.place)) return {}; const stage = (story?.stages || []).find(row => row.id === scene.place.stageId);
          const cameras = [...new Set((Array.isArray(scene.place.cameras) ? scene.place.cameras : []).filter(name => typeof name === 'string').map(name => name.trim().slice(0, 120)).filter(Boolean))].slice(0, 12);
          if (stage) return { place: { stageId: stage.id, setId: stage.setId, cameras } };
          if (ID.test(scene.place.setId || '')) return { place: { setId: scene.place.setId, cameras } };
          const once = words(scene.place.once, 300).trim(); return once ? { place: { once } } : {}; })(),
        state: SCENE_STATES.includes(scene.state) ? scene.state : 'plan', ...(ID.test(scene.canvasId || '') ? { canvasId: scene.canvasId } : {}) })) }));
    default: throw fail(400, `A story has no field "${name}".`);
  }
}
export function newStory(title = '') {
  const at = stamp();
  return { schemaVersion: 1, id: randomUUID(), createdAt: at, updatedAt: at, ...Object.fromEntries(FIELDS.map(name => [name, cleanField(name, name === 'title' ? title : undefined)])), continuity: [], proposals: [], asks: [], history: [] };
}
// What the list shows of a story.
export const storySummary = story => {
  const scenes = story.episodes.flatMap(episode => episode.scenes), at = story.episodes.findIndex(episode => episode.scenes.some(scene => scene.state !== 'done'));
  const episode = story.episodes[at < 0 ? story.episodes.length - 1 : at];
  return { id: story.id, title: story.title, working: story.working, genres: story.genres, logline: story.logline, cast: story.cast.map(row => row.characterId), stages: story.stages.slice(0, 1),
    episodes: story.episodes.length, scenes: scenes.length, done: scenes.filter(scene => scene.state === 'done').length,
    now: episode ? { no: episode.no, done: episode.scenes.filter(scene => scene.state === 'done').length, scenes: episode.scenes.length } : null, updatedAt: story.updatedAt };
};

export async function createDirectorStories({ directory, think = null, placeLayout = null }) {
  const root = join(directory, 'stories'), trashRoot = join(directory, 'stories-trash');
  await mkdir(root, { recursive: true }); await mkdir(trashRoot, { recursive: true });
  const stories = new Map(), trash = new Map();
  for (const [folder, map] of [[root, stories], [trashRoot, trash]]) for (const name of await readdir(folder)) { if (!/^[A-Za-z0-9_-]+\.json$/.test(name)) continue;
    try { const story = JSON.parse(await readFile(join(folder, name), 'utf8')); if (plain(story) && ID.test(story.id || '') && story.id + '.json' === name) map.set(story.id, story); } catch { /* a broken file is left as it is */ } }
  // The rules every story is made under (what the engine can and cannot make): one list, its changes kept like a story's.
  const commonPath = join(root, '_common-rules.json'); let common = { rules: [], history: [] };
  try { const kept = JSON.parse(await readFile(commonPath, 'utf8')); if (plain(kept)) common = { rules: lines(kept.rules, 60, 300), history: Array.isArray(kept.history) ? kept.history.slice(-200) : [] }; } catch { /* none yet */ }
  const saveCommon = async () => { const temp = commonPath + '.' + randomUUID() + '.tmp'; await writeFile(temp, JSON.stringify(common), { mode: 0o600 }); await rename(temp, commonPath); };
  // A story kept before tags and common rules: its scene tags are the romantic-comedy three it was made with, and its making
  // rules join the common rules.
  let moved = false;
  for (const story of [...stories.values(), ...trash.values()]) { if (!Array.isArray(story.tags)) story.tags = structuredClone(ROMCOM_TAGS);
    if (Array.isArray(story.makeRules)) { for (const rule of story.makeRules) if (!common.rules.includes(rule)) { common.rules.push(rule); moved = true; } delete story.makeRules; }
    // Its three layers become its first devices (the kinds they were), and its scenes get room for their detail.
    if (!Array.isArray(story.kinds)) story.kinds = structuredClone(BASE_KINDS);
    if (!Array.isArray(story.devices)) story.devices = cleanField('devices', (story.layers || []).filter(row => row?.title).map(row => ({ kind: row.key, title: row.title, points: row.items, planned: row.when })), story);
    delete story.layers;
    // Places were once kept on characters (2026-11-29: places are Set studio's alone): a story keeps its stages instead.
    if (!Array.isArray(story.stages)) story.stages = []; delete story.places;
    story.episodes = cleanField('episodes', story.episodes || [], story);
    // What the AI was asked and proposed; an ask still thinking when the app stopped did not finish.
    if (!Array.isArray(story.proposals)) story.proposals = []; if (!Array.isArray(story.asks)) story.asks = [];
    for (const ask of story.asks) if (ask.status === 'thinking') Object.assign(ask, { status: 'failed', error: 'The app stopped before the AI answered.' }); }
  if (moved) await saveCommon();
  const write = async (folder, story) => { const file = join(folder, story.id + '.json'), temp = file + '.' + randomUUID() + '.tmp'; await writeFile(temp, JSON.stringify(story), { mode: 0o600 }); await rename(temp, file); };
  const owned = id => { const story = ID.test(id || '') && stories.get(id); if (!story) throw fail(404, 'This story was not found.'); return story; };
  let chain = Promise.resolve();
  const serial = work => { const next = chain.then(work, work); chain = next.catch(() => {}); return next; };

  // A change: each field given is cleaned and set, and what it was is written down first (by whom: "person" or "ai").
  function change(id, set, by = 'person', why = '') { return serial(async () => {
    const story = owned(id); if (!plain(set)) throw fail(400, 'Say what to change.');
    const names = Object.keys(set).filter(name => FIELDS.includes(name)); if (!names.length) throw fail(400, 'Nothing a story holds was given.');
    const at = stamp();
    // (Tags first: the scenes' tags are held against them.)
    for (const name of names.sort(firstOrder)) { const before = story[name], after = cleanField(name, set[name], story); if (JSON.stringify(before) === JSON.stringify(after)) continue;
      story.history.push({ id: randomUUID(), at, by: by === 'ai' ? 'ai' : 'person', field: name, before, after, ...(why ? { why: words(why, 300) } : {}) }); story[name] = after; }
    // Kinds or devices taken away: what used them is held against what is left (part of the same change, not one of its own).
    if (names.includes('kinds') && !names.includes('devices')) story.devices = cleanField('devices', story.devices, story);
    if ((names.includes('kinds') || names.includes('devices') || names.includes('tags')) && !names.includes('episodes')) story.episodes = cleanField('episodes', story.episodes, story);
    story.history = story.history.slice(-LIMIT.history); story.updatedAt = at; await write(root, story); return story; }); }
  // A change put back: the field takes what it was before that change (itself a change, so it too can be put back).
  function putBack(id, historyId) { const story = owned(id), row = story.history.find(item => item.id === historyId); if (!row) throw fail(404, 'That change was not found.');
    return change(id, { [row.field]: row.before }, 'person', `put back: ${row.field}`); }
  async function create(body = {}) { if (stories.size >= LIMIT.stories) throw fail(409, 'There are too many stories. Remove some first.');
    const story = newStory(words(body.title, 120)); if (plain(body.set)) for (const name of Object.keys(body.set).filter(key => FIELDS.includes(key)).sort(firstOrder)) story[name] = cleanField(name, body.set[name], story);
    stories.set(story.id, story); await write(root, story); return story; }
  // Removed: to the trash, and back; or gone for good from the trash only.
  const remove = id => serial(async () => { const story = owned(id); story.trashedAt = stamp(); await write(trashRoot, story); await rm(join(root, id + '.json'), { force: true }); stories.delete(id); trash.set(id, story); return { trashed: true }; });
  const restore = id => serial(async () => { const story = ID.test(id || '') && trash.get(id); if (!story) throw fail(404, 'This story is not in the trash.'); delete story.trashedAt; await write(root, story); await rm(join(trashRoot, id + '.json'), { force: true }); trash.delete(id); stories.set(id, story); return story; });
  const purge = (id, confirm) => serial(async () => { if (confirm !== true) throw fail(400, 'Confirm that this story is deleted for good.'); if (!trash.has(id)) throw fail(404, 'This story is not in the trash.'); await rm(join(trashRoot, id + '.json'), { force: true }); trash.delete(id); return { deleted: true }; });
  // A scene's canvas, kept on the scene (the canvas a scene is made on, opened from the story).
  const sceneCanvas = (id, sceneId, canvasId) => { const story = owned(id), episodes = structuredClone(story.episodes); let found = false;
    for (const episode of episodes) for (const scene of episode.scenes) if (scene.id === sceneId) { found = true; if (ID.test(canvasId || '')) scene.canvasId = canvasId; else delete scene.canvasId; }
    if (!found) throw fail(404, 'That scene was not found.'); return change(id, { episodes }); };
  const list = () => [...stories.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(storySummary);

  // --- the AI ------------------------------------------------------------------------------------------------------------
  // Asked: the ask is kept on the story as "thinking" and answered in the background; its answer becomes proposals.
  const running = new Map();
  const choice = value => plain(value) ? { provider: ['claude', 'codex', 'gemini', 'grok'].includes(value.provider) ? value.provider : 'claude', model: words(value.model, 160), reasoning: words(value.reasoning, 40) } : { provider: 'claude', model: '', reasoning: '' };
  const brief = value => (Array.isArray(value) ? value : []).filter(plain).slice(0, 60).map(row => ({ id: words(row.id, 120), name: words(row.name, 60), age: words(String(row.age ?? ''), 20), height: words(String(row.height ?? ''), 20), voice: row.voice === true,
 }));
  // The stages the page knows (Set studio places with their stage cameras), for the AI to write within them.
  const stageBrief = value => (Array.isArray(value) ? value : []).filter(plain).slice(0, 40).map(row => ({ setId: words(row.setId, 120), name: words(row.name, 80), cameras: (Array.isArray(row.cameras) ? row.cameras : []).filter(name => typeof name === 'string').slice(0, 20).map(name => name.slice(0, 120)) }));
  function ask(id, body = {}) { return serial(async () => {
    const story = owned(id); if (typeof think !== 'function') throw fail(503, 'No AI is connected.');
    if (story.asks.some(row => row.status === 'thinking')) throw fail(409, 'The AI is still working on the last ask.');
    const scope = ['scene', 'direction'].includes(body.scope) ? body.scope : 'story', sceneId = scope !== 'story' ? words(body.sceneId, 80) : '';
    if (scope !== 'story' && !story.episodes.some(episode => episode.scenes.some(scene => scene.id === sceneId))) throw fail(404, 'That scene was not found.');
    const row = { id: randomUUID(), at: stamp(), text: words(body.text, 2000).trim(), scope, ...(sceneId ? { sceneId } : {}), status: 'thinking', ...choice(body.ai) };
    story.asks = [...story.asks, row].slice(-30); await write(root, story);
    void answer(id, row, brief(body.people), stageBrief(body.places)); return story; }); }
  async function answer(id, row, people, places = []) {
    const controller = new AbortController(); running.set(row.id, controller); const began = Date.now(); let result;
    try { const story = owned(id), sceneNow = story.episodes.flatMap(episode => episode.scenes).find(scene => scene.id === row.sceneId);
      // A direction is written in the room as it is: its layout from the Set studio (where it fails, the direction goes on without it).
      const room = row.scope === 'direction' && sceneNow?.place?.setId && typeof placeLayout === 'function' ? await placeLayout(sceneNow.place.setId).catch(() => null) : null;
      const prompt = storyAiPrompt({ story, common: common.rules, people, places, scope: row.scope, sceneId: row.sceneId, text: row.text, room });
      result = { ok: readStoryAiAnswer(await think({ provider: row.provider, model: row.model, reasoning: row.reasoning, prompt, attachments: [], signal: controller.signal })) };
      // A scene's story or direction is reviewed before the person sees it: another reading points out what does not hold.
      if ((row.scope === 'scene' || row.scope === 'direction') && result.ok.scene && Object.keys(result.ok.scene).length) {
        await serial(async () => { const kept = stories.get(id)?.asks.find(item => item.id === row.id); if (kept) { kept.phase = 'review'; await write(root, stories.get(id)); } });
        const review = readReview(await think({ provider: row.provider, model: row.model, reasoning: row.reasoning, prompt: reviewPrompt({ story: owned(id), scope: row.scope, sceneId: row.sceneId, draft: result.ok.scene, places, room }), attachments: [], signal: controller.signal }));
        result.ok.review = review ? { notes: review.notes } : { notes: [], failed: true };   // notes only: the writing is never changed by it
      }
    } catch (error) { result = { error: controller.signal.aborted ? 'cancelled' : error?.message || 'The AI could not answer.' }; }
    running.delete(row.id);
    await serial(async () => { const story = stories.get(id), kept = story?.asks.find(item => item.id === row.id); if (!kept) return;
      kept.took = Math.round((Date.now() - began) / 1000);
      if (result.error) { Object.assign(kept, result.error === 'cancelled' ? { status: 'cancelled' } : { status: 'failed', error: words(result.error, 300) }); return write(root, story); }
      const made = proposalsOf(story, row, result.ok);
      for (const old of story.proposals) if (old.status === 'open' && made.some(item => item.kind === old.kind && item.field === old.field && item.sceneId === old.sceneId)) old.status = 'replaced';
      story.proposals = [...story.proposals, ...made].slice(-100); Object.assign(kept, { status: 'done', say: result.ok.say, made: made.length }); await write(root, story); }).catch(() => {});
  }
  // What an answer proposes, cleaned as the story would clean it, and only what would change.
  function proposalsOf(story, row, said) {
    const at = stamp(), base = { askId: row.id, at, status: 'open' }, made = [];
    if (row.scope === 'scene' || row.scope === 'direction') { const draft = structuredClone(story.episodes), scene = draft.flatMap(episode => episode.scenes).find(item => item.id === row.sceneId); if (!scene || !said.scene) return made;
      Object.assign(scene, said.scene); const clean = cleanField('episodes', draft, story).flatMap(episode => episode.scenes).find(item => item.id === row.sceneId), now = story.episodes.flatMap(episode => episode.scenes).find(item => item.id === row.sceneId);
      const keys = Object.keys(said.scene).filter(key => SCENE_PARTS.includes(key) && JSON.stringify(clean[key]) !== JSON.stringify(now[key]));
      if (keys.length) made.push({ id: randomUUID(), ...base, kind: 'scene', sceneId: row.sceneId, before: Object.fromEntries(keys.map(key => [key, now[key]])), after: Object.fromEntries(keys.map(key => [key, clean[key]])), why: said.why || said.say, ...(said.review ? { review: said.review } : {}) });
      return made; }
    const draft = structuredClone(story);
    for (const change of [...said.changes].sort((a, b) => firstOrder(a.field, b.field))) {
      const value = change.field === 'episodes' ? mergeEpisodes(draft.episodes, change.value) : change.value, after = cleanField(change.field, value, draft);
      if (JSON.stringify(after) === JSON.stringify(story[change.field])) continue; draft[change.field] = after;
      made.push({ id: randomUUID(), ...base, kind: 'field', field: change.field, before: story[change.field], after, why: change.why }); }
    return made;
  }
  // A proposal applied: the change is the AI's, written down with why, so it can be put back like any other.
  async function applyProposal(id, proposalId) {
    const story = owned(id), proposal = story.proposals.find(row => row.id === proposalId); if (!proposal) throw fail(404, 'That proposal was not found.'); if (proposal.status !== 'open') throw fail(409, 'That proposal was already settled.');
    if (proposal.kind === 'scene') { const episodes = structuredClone(story.episodes), scene = episodes.flatMap(episode => episode.scenes).find(row => row.id === proposal.sceneId); if (!scene) throw fail(409, 'That scene is no longer in the story.');
      Object.assign(scene, proposal.after); await change(id, { episodes }, 'ai', proposal.why); }
    else await change(id, { [proposal.field]: proposal.field === 'episodes' ? mergeEpisodes(story.episodes, proposal.after) : proposal.after }, 'ai', proposal.why);
    return settle(id, proposalId, 'applied');
  }
  const settle = (id, proposalId, status) => serial(async () => { const story = owned(id), proposal = story.proposals.find(row => row.id === proposalId); if (!proposal) throw fail(404, 'That proposal was not found.');
    if (proposal.status === 'open') { proposal.status = status; proposal.settledAt = stamp(); await write(root, story); } return story; });
  async function applyAll(id, askId) { const story = owned(id), open = story.proposals.filter(row => row.status === 'open' && (!askId || row.askId === askId)).sort((a, b) => firstOrder(a.field, b.field));
    for (const row of open) await applyProposal(id, row.id); return owned(id); }
  function cancelAsk(id, askId) { owned(id); running.get(askId)?.abort(); return owned(id); }

  // --- the canvas -------------------------------------------------------------------------------------------------------
  // What a scene's canvas is told of the story: the scene in full, the story's rules and people, what the scene takes on (what
  // the scene before left, and whether it was made) and what comes after it.
  function sceneBrief(id, sceneId) {
    const story = owned(id), all = story.episodes.flatMap(episode => episode.scenes.map((scene, i) => ({ episode, scene, i }))), at = all.findIndex(row => row.scene.id === sceneId);
    if (at < 0) throw fail(404, 'That scene was not found.'); const { episode, scene, i } = all[at], before = all[at - 1], after = all[at + 1];
    const tag = key => story.tags.find(row => row.key === key)?.name || key, made = row => story.continuity.find(item => item.sceneId === row.scene.id) || null;
    const seconds = scene.flow.reduce((sum, cut) => sum + cut.secs, 0) || Math.round(story.minutes * 60 / Math.max(1, episode.scenes.length));
    return { story: { id: story.id, title: story.title, genres: story.genres, logline: story.logline, intent: story.intent, ratio: story.ratio, rules: story.rules, commonRules: common.rules,
        cast: story.cast, devices: scene.devices.map(row => ({ ...story.devices.find(device => device.id === row.id), use: row.use })).filter(row => row.title).map(({ id: key, state, planned, ...rest }) => rest) },
      episode: { no: episode.no, title: episode.title, line: episode.line }, sceneNo: i + 1, scenes: episode.scenes.length, seconds,
      scene: { id: scene.id, title: scene.title, line: scene.line, ...(scene.place ? { place: scene.place } : {}), gives: scene.beats.map(tag), situation: scene.situation, setup: scene.setup, memo: scene.memo, leaves: scene.carryOut,
        takesOn: before ? before.scene.carryOut : scene.carryIn, flow: scene.flow.map((cut, n) => ({ step: n + 1, text: cut.text, ...(cut.tag ? { gives: tag(cut.tag) } : {}), seconds: cut.secs })),
        ...((scene.cuts || []).length ? { cuts: scene.cuts.map((cut, n) => ({ cut: n + 1, ...cut })) } : {}), lines: scene.lines },
      before: before ? { episode: before.episode.no, sceneNo: before.i + 1, title: before.scene.title, line: before.scene.line, left: before.scene.carryOut, made: Boolean(made(before)) } : null,
      after: after ? { episode: after.episode.no, sceneNo: after.i + 1, title: after.scene.title, line: after.scene.line } : null };
  }
  // The canvas a scene is being made on, and the scene made: what its canvas joined is kept as the scene's continuity.
  const sceneOn = (id, sceneId, canvasId) => serial(async () => { const story = owned(id), scene = story.episodes.flatMap(episode => episode.scenes).find(row => row.id === sceneId); if (!scene) throw fail(404, 'That scene was not found.');
    scene.canvasId = canvasId; if (scene.state === 'plan') scene.state = 'making'; story.updatedAt = stamp(); await write(root, story); return story; });
  const sceneMade = (id, sceneId, made) => serial(async () => { const story = stories.get(id), scene = story?.episodes.flatMap(episode => episode.scenes).find(row => row.id === sceneId); if (!scene) return null;
    story.continuity = [...story.continuity.filter(row => row.sceneId !== sceneId), { sceneId, at: stamp(), boardId: words(made.boardId, 80), fileId: words(made.fileId, 200), seconds: Number(made.seconds) || 0, left: scene.carryOut }];
    scene.state = 'done'; story.updatedAt = stamp(); await write(root, story); return story; });

  function changeCommon(rules) { return serial(async () => { const after = lines(rules, 60, 300); if (JSON.stringify(after) !== JSON.stringify(common.rules)) { common.history.push({ id: randomUUID(), at: stamp(), by: 'person', field: 'common', before: common.rules, after }); common.history = common.history.slice(-200); common.rules = after; await saveCommon(); } return common; }); }
  async function handle({ method, path, body = {} }) {
    if (path === '/api/canvas/stories/common-rules') { if (method === 'GET') return { data: common }; if (method === 'POST') return { data: await changeCommon(body?.rules) }; throw fail(405, 'Use GET or POST.'); }
    const ai = path.match(/^\/api\/canvas\/stories\/([A-Za-z0-9_-]+)\/(?:(ask|apply-all)|proposals\/([A-Za-z0-9_-]+)\/(apply|reject|edited)|asks\/([A-Za-z0-9_-]+)\/cancel)$/);
    if (ai) { if (method !== 'POST') throw fail(405, 'Use POST.'); const [, id, what, proposalId, act, askId] = ai;
      if (what === 'ask') return { status: 202, data: await ask(id, body) };
      if (what === 'apply-all') return { data: await applyAll(id, words(body?.askId, 80)) };
      if (proposalId) return { data: act === 'apply' ? await applyProposal(id, proposalId) : await settle(id, proposalId, act === 'reject' ? 'rejected' : 'edited') };
      return { data: cancelAsk(id, askId) }; }
    const match = path.match(/^\/api\/canvas\/stories(?:\/([A-Za-z0-9_-]+))?(?:\/(put-back|restore|purge|scene-canvas))?$/); if (!match) return null;
    const [, id, action] = match;
    if (!id && method === 'GET') return { data: { items: list(), trash: [...trash.values()].map(story => ({ ...storySummary(story), trashedAt: story.trashedAt })) } };
    if (!id && method === 'POST') return { status: 201, data: await create(body) };
    if (id && !action && method === 'GET') return { data: owned(id) };
    if (id && !action && method === 'POST') return { data: await change(id, body?.set, 'person') };
    if (id && !action && method === 'DELETE') return { data: await remove(id) };
    if (id && action === 'put-back' && method === 'POST') return { data: await putBack(id, body?.historyId) };
    if (id && action === 'restore' && method === 'POST') return { data: await restore(id) };
    if (id && action === 'purge' && method === 'POST') return { data: await purge(id, body?.confirm) };
    if (id && action === 'scene-canvas' && method === 'POST') return { data: await sceneCanvas(id, body?.sceneId, body?.canvasId) };
    throw fail(405, 'This is not something a story does.');
  }
  for (const story of stories.values()) await write(root, story);
  return { handle, get: id => stories.get(id) || null, change, list, common: () => common, sceneBrief, sceneOn, sceneMade };
}
