// Stories: the bible a long piece is made against. One story holds what the piece is (logline, intent, tone), the three
// layers it is built on (the situation that keeps the two together, what pushes them closer, the events an episode can be
// made of), its people and places (the app's own characters and their places, linked, not copied), the rules its scenes
// follow, and its episodes and scenes — each scene with the canvas it is made on. What happens at the end of each scene is
// kept as it is made (continuity), so the next scene goes on from it. Every change is written down and can be put back.
// A story that is removed goes to the trash first.
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';

const ID = /^[A-Za-z0-9_-]{8,80}$/, CHAR = /^[A-Za-z0-9_-]{1,120}$/;
const fail = (statusCode, message, code) => Object.assign(new Error(message), { statusCode, ...(code ? { code } : {}) });
const plain = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const words = (value, max = 2000) => typeof value === 'string' ? value.replace(/\r\n/g, '\n').slice(0, max) : '';
const lines = (value, max = 40, each = 400) => (Array.isArray(value) ? value : []).map(row => words(row, each).trim()).filter(Boolean).slice(0, max);
const stamp = () => new Date().toISOString();
export const STORY_LAYERS = ['base', 'engine', 'event'];
export const SCENE_BEATS = ['laugh', 'flutter', 'tease'];
export const SCENE_STATES = ['plan', 'making', 'done'];
const FIELDS = ['title', 'working', 'genres', 'ratio', 'minutes', 'logline', 'intent', 'layers', 'cast', 'places', 'needs', 'rules', 'makeRules', 'episodes'];
const LIMIT = { stories: 200, history: 400, episodes: 60, scenes: 40, cast: 12, places: 40 };

// What a field may hold, cleaned: anything else is dropped rather than refused, so a half-filled form still saves.
export function cleanField(name, value) {
  switch (name) {
    case 'title': return words(value, 120).trim() || 'Untitled story';
    case 'working': return value === true;
    case 'genres': return lines(value, 8, 40);
    case 'ratio': return ['16:9', '9:16', '1:1', '2.39:1'].includes(value) ? value : '16:9';
    case 'minutes': return Number.isFinite(Number(value)) ? Math.max(1, Math.min(120, Math.round(Number(value)))) : 10;
    case 'logline': return words(value, 600);
    case 'intent': return words(value, 2000);
    case 'layers': return STORY_LAYERS.map(key => { const row = (Array.isArray(value) ? value : []).find(item => item?.key === key) || {};
      return { key, title: words(row.title, 120), items: lines(row.items, 12, 200), when: words(row.when, 120) }; });
    case 'cast': return (Array.isArray(value) ? value : []).filter(row => plain(row) && CHAR.test(row.characterId || '')).slice(0, LIMIT.cast)
      .map(row => ({ characterId: row.characterId, role: words(row.role, 80), want: words(row.want, 400), hide: words(row.hide, 400), speech: words(row.speech, 400) }));
    case 'places': return (Array.isArray(value) ? value : []).filter(row => plain(row) && CHAR.test(row.characterId || '') && CHAR.test(row.placeId || '')).slice(0, LIMIT.places)
      .map(row => ({ characterId: row.characterId, placeId: row.placeId }));
    case 'needs': return (Array.isArray(value) ? value : []).filter(plain).map(row => ({ name: words(row.name, 80).trim(), by: words(row.by, 80).trim() })).filter(row => row.name).slice(0, 20);
    case 'rules': case 'makeRules': return lines(value, 40, 300);
    case 'episodes': return (Array.isArray(value) ? value : []).filter(plain).slice(0, LIMIT.episodes).map((row, index) => ({
      id: ID.test(row.id || '') ? row.id : randomUUID(), no: index + 1, title: words(row.title, 120), line: words(row.line, 400),
      scenes: (Array.isArray(row.scenes) ? row.scenes : []).filter(plain).slice(0, LIMIT.scenes).map(scene => ({
        id: ID.test(scene.id || '') ? scene.id : randomUUID(), title: words(scene.title, 120), line: words(scene.line, 600),
        beats: SCENE_BEATS.filter(beat => (Array.isArray(scene.beats) ? scene.beats : []).includes(beat)),
        state: SCENE_STATES.includes(scene.state) ? scene.state : 'plan', ...(ID.test(scene.canvasId || '') ? { canvasId: scene.canvasId } : {}) })) }));
    default: throw fail(400, `A story has no field "${name}".`);
  }
}
export function newStory(title = '') {
  const at = stamp();
  return { schemaVersion: 1, id: randomUUID(), createdAt: at, updatedAt: at, ...Object.fromEntries(FIELDS.map(name => [name, cleanField(name, name === 'title' ? title : undefined)])), continuity: [], proposals: [], history: [] };
}
// What the list shows of a story.
export const storySummary = story => {
  const scenes = story.episodes.flatMap(episode => episode.scenes), at = story.episodes.findIndex(episode => episode.scenes.some(scene => scene.state !== 'done'));
  const episode = story.episodes[at < 0 ? story.episodes.length - 1 : at];
  return { id: story.id, title: story.title, working: story.working, genres: story.genres, logline: story.logline, cast: story.cast.map(row => row.characterId), places: story.places.slice(0, 1),
    episodes: story.episodes.length, scenes: scenes.length, done: scenes.filter(scene => scene.state === 'done').length,
    now: episode ? { no: episode.no, done: episode.scenes.filter(scene => scene.state === 'done').length, scenes: episode.scenes.length } : null, updatedAt: story.updatedAt };
};

export async function createDirectorStories({ directory }) {
  const root = join(directory, 'stories'), trashRoot = join(directory, 'stories-trash');
  await mkdir(root, { recursive: true }); await mkdir(trashRoot, { recursive: true });
  const stories = new Map(), trash = new Map();
  for (const [folder, map] of [[root, stories], [trashRoot, trash]]) for (const name of await readdir(folder)) { if (!/^[A-Za-z0-9_-]+\.json$/.test(name)) continue;
    try { const story = JSON.parse(await readFile(join(folder, name), 'utf8')); if (plain(story) && ID.test(story.id || '') && story.id + '.json' === name) map.set(story.id, story); } catch { /* a broken file is left as it is */ } }
  const write = async (folder, story) => { const file = join(folder, story.id + '.json'), temp = file + '.' + randomUUID() + '.tmp'; await writeFile(temp, JSON.stringify(story), { mode: 0o600 }); await rename(temp, file); };
  const owned = id => { const story = ID.test(id || '') && stories.get(id); if (!story) throw fail(404, 'This story was not found.'); return story; };
  let chain = Promise.resolve();
  const serial = work => { const next = chain.then(work, work); chain = next.catch(() => {}); return next; };

  // A change: each field given is cleaned and set, and what it was is written down first (by whom: "person" or "ai").
  function change(id, set, by = 'person', why = '') { return serial(async () => {
    const story = owned(id); if (!plain(set)) throw fail(400, 'Say what to change.');
    const names = Object.keys(set).filter(name => FIELDS.includes(name)); if (!names.length) throw fail(400, 'Nothing a story holds was given.');
    const at = stamp();
    for (const name of names) { const before = story[name], after = cleanField(name, set[name]); if (JSON.stringify(before) === JSON.stringify(after)) continue;
      story.history.push({ id: randomUUID(), at, by: by === 'ai' ? 'ai' : 'person', field: name, before, after, ...(why ? { why: words(why, 300) } : {}) }); story[name] = after; }
    story.history = story.history.slice(-LIMIT.history); story.updatedAt = at; await write(root, story); return story; }); }
  // A change put back: the field takes what it was before that change (itself a change, so it too can be put back).
  function putBack(id, historyId) { const story = owned(id), row = story.history.find(item => item.id === historyId); if (!row) throw fail(404, 'That change was not found.');
    return change(id, { [row.field]: row.before }, 'person', `put back: ${row.field}`); }
  async function create(body = {}) { if (stories.size >= LIMIT.stories) throw fail(409, 'There are too many stories. Remove some first.');
    const story = newStory(words(body.title, 120)); if (plain(body.set)) for (const name of Object.keys(body.set).filter(key => FIELDS.includes(key))) story[name] = cleanField(name, body.set[name]);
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

  async function handle({ method, path, body = {} }) {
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
  return { handle, get: id => stories.get(id) || null, change, list };
}
