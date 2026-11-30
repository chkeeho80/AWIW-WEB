// Set studio "acting bible" on the server, so the screen, Canvas AI and MCP clients share one path.
// Short full-body acting clips are kept as reusable material: the video model acts naturally when it
// is asked for one plain action on a gray stage, and a clip that came out well is reused as the acting
// reference of later realizations. Clips are ordinary Assets in the "연기 바이블" collection, tagged
// [연기, action, mood, who], with the exact prompt in the notes so a good take can be redone.
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID, randomInt} from 'node:crypto';
import {characterPictures} from './blender-realize.mjs';

export const ACTING_COLLECTION = '연기 바이블';
const TAG = '연기';
const RECIPE = 'fasth3-omni';
const FINAL = ['complete', 'completed', 'failed', 'error', 'interrupted', 'canceled', 'cancelled', 'missing'];
const fail = (status, message) => Object.assign(new Error(message), {statusCode: status});
const wait = ms => new Promise(resolve => setTimeout(resolve, ms).unref?.());

export const ACTING_ACTIONS = [
  ['walk', '걷기', 'walks naturally across the studio floor toward the camera, then stops and stands'],
  ['sit', '앉기', 'walks to a plain light-gray cube seat, turns and sits down on it, then rests his hands on his thighs'],
  ['stand', '일어나기', 'sits on a plain light-gray cube seat, then stands up and takes a step forward'],
  ['turn', '돌아보기', 'stands with his back to the camera, then turns around to face the camera'],
  ['wait', '서서 기다리기', 'stands in place, shifts his weight and glances around naturally, waiting'],
  ['custom', '직접 쓰기', '']
];
export const ACTING_MOODS = [
  ['calm', '담담하게', 'calm and relaxed'],
  ['tired', '지친', 'tired, heavy and slow'],
  ['bright', '신난', 'upbeat and energetic'],
  ['nervous', '긴장한', 'nervous and hesitant']
];
const actionOf = id => ACTING_ACTIONS.find(a => a[0] === id) || ACTING_ACTIONS[0];
const moodOf = id => ACTING_MOODS.find(m => m[0] === id) || ACTING_MOODS[0];

export function actingPrompt({action = 'walk', mood = 'calm', custom = '', frames = 124}) {
  const act = action === 'custom' ? String(custom).trim() : actionOf(action)[2];
  return 'A ' + (frames > 124 ? 'six' : 'five') + '-second full-body shot from a locked-off camera in an empty seamless light-gray photo studio. ' +
    'One adult man, identity, face and hair from <Picture 1> and <Picture 2>, wearing exactly the outfit of <Picture 1>. He ' + act + ', ' + moodOf(mood)[2] + '. ' +
    'His whole body stays in frame from head to feet the entire time, feet grounded with soft contact shadows. Real live-action footage with natural weight, balance and timing. ' +
    'No other people, no furniture except what is named, no cuts, no text.';
}
export const actingTags = ({action, mood, custom, character}) =>
  [TAG, action === 'custom' ? (String(custom || '').trim() || '직접 쓰기').slice(0, 40) : actionOf(action)[1], moodOf(mood)[1], ...(character ? [character] : [])];

export function createActing({directory, video, characters, gallery}) {
  const folder = join(directory, '.acting'), recordsPath = join(folder, 'records.json');
  const g = (method, path, {query = {}, body = {}} = {}) => gallery({method, path: '/api/gallery' + path, query, body}).then(r => r?.data ?? r);
  const readRecords = async () => { try { return JSON.parse(await readFile(recordsPath, 'utf8')); } catch { return []; } };
  let writing = Promise.resolve();
  const saveRecord = record => (writing = writing.then(async () => {
    await mkdir(folder, {recursive: true});
    const all = await readRecords(), at = all.findIndex(r => r.id === record.id);
    if (at >= 0) all[at] = {...all[at], ...record}; else all.unshift(record);
    await writeFile(recordsPath, JSON.stringify(all.slice(0, 40), null, 1));
  }));
  const watching = new Set();
  let closed = false;

  async function collection(create) {
    const found = ((await g('GET', '/collections')).items || []).find(c => c.name === ACTING_COLLECTION);
    if (found || !create) return found?.id || '';
    try { return (await g('POST', '/collections', {body: {name: ACTING_COLLECTION}})).id; }
    catch { return ((await g('GET', '/collections')).items || []).find(c => c.name === ACTING_COLLECTION)?.id || ''; }
  }
  async function clips() {
    const id = await collection(false);
    if (!id) return [];
    const items = (await g('GET', '/images', {query: {collectionId: id, mediaType: 'video', limit: '120', sort: 'modified'}})).items || [];
    // The list leaves out annotations; the tags (action, mood, who) come from each clip's details.
    return Promise.all(items.map(async item => {
      const detail = await g('GET', '/images/' + encodeURIComponent(item.id)).catch(() => null);
      const tags = (detail?.annotation?.tags || []).filter(x => typeof x === 'string');
      return {id: item.id, name: item.name || item.filename || '', tags, action: tags[0] === TAG ? tags[1] || '' : '', mood: tags[0] === TAG ? tags[2] || '' : '',
        character: tags[0] === TAG ? tags[3] || '' : '', notes: detail?.annotation?.notes || '', duration: item.duration ?? detail?.duration ?? null, modifiedAt: item.modifiedAt || item.modified || null};
    }));
  }
  async function enroll(assetId, info) {
    const id = await collection(true);
    if (!id) throw fail(500, 'The acting bible collection could not be made.');
    await g('POST', '/batch', {body: {ids: [assetId], action: 'collection', collectionId: id, mode: 'add'}});
    await g('POST', '/images/' + encodeURIComponent(assetId) + '/annotation', {body: {tags: actingTags(info), ...(info.prompt ? {notes: info.prompt} : {})}});
  }

  // A clip being made is watched here until it is done, then put into the bible by itself.
  async function settle(record) {
    try {
      const read = await video.job(record.env, record.promptId), job = read?.job ?? read;
      const file = job?.files?.find(f => f.type === 'output' && /\.mp4$/i.test(f.filename));
      const assetId = file && job.assetRegistrations?.[file.index]?.assetId;
      if (['complete', 'completed'].includes(job?.status) && assetId) { await enroll(assetId, record); await saveRecord({id: record.id, status: 'done', assetId}); return true; }
      if (FINAL.includes(job?.status) && !['complete', 'completed'].includes(job?.status)) { await saveRecord({id: record.id, status: 'failed', error: String(job?.error || job.status).slice(0, 300)}); return true; }
      return false;
    } catch (error) { await saveRecord({id: record.id, status: 'failed', error: String(error?.message || error).slice(0, 300)}); return true; }
  }
  function watch(record) {
    if (watching.has(record.id)) return;
    watching.add(record.id);
    (async () => { for (let i = 0; i < 300 && !closed; i += 1) { await wait(6000); if (await settle(record)) break; } })().finally(() => watching.delete(record.id));
  }

  async function make(body) {
    const characterId = typeof body.characterId === 'string' ? body.characterId : '';
    if (!characterId) throw fail(400, 'Choose the character who acts.');
    const action = ACTING_ACTIONS.some(a => a[0] === body.action) ? body.action : 'walk', mood = ACTING_MOODS.some(m => m[0] === body.mood) ? body.mood : 'calm';
    const custom = typeof body.custom === 'string' ? body.custom.trim().slice(0, 300) : '';
    if (action === 'custom' && !custom) throw fail(400, 'Describe the action.');
    const frames = Number(body.seconds) > 5 || Number(body.frames) > 124 ? 158 : 124;
    const detail = await characters(characterId), picks = characterPictures(detail);
    const full = typeof body.fullAssetId === 'string' && body.fullAssetId ? body.fullAssetId : picks.full;
    const face = typeof body.faceAssetId === 'string' && body.faceAssetId ? body.faceAssetId : picks.face;
    const list = video.environments(), env = (body.environmentId ? list.find(e => e.id === body.environmentId) : list.find(e => e.defaultForNewWork) || list[0])?.id;
    if (!env) throw fail(409, 'Connect a ComfyUI environment first.');
    const catalog = await video.catalog(env), recipe = catalog?.recipes?.find(r => r.id === RECIPE);
    if (!recipe?.available) throw fail(409, 'FastH3 reference generation is not available in this environment.');
    const pictures = [];
    for (const assetId of [full, face].filter((v, i, a) => v && a.indexOf(v) === i)) pictures.push((await video.source(env, {assetId, mediaType: 'image'})).id);
    // Free models a previous generation left behind (a second run otherwise slows down step by step).
    if (await video.release(env).then(r => r?.requested || r?.released, () => false)) await wait(5000);
    const prompt = actingPrompt({action, mood, custom, frames});
    const settings = {...recipe.defaults, recipeId: recipe.id, seed: randomInt(0, 2 ** 31 - 1), mode: 'reference', samplingProfileId: 'fasth3-omni-8step', width: 576, height: 768, fps: 24, frames, generateAudio: false,
      referenceAudioSourceIds: [], referenceSourceIds: pictures, referenceVideoSourceIds: [], refImageSize: 'match', memoryMode: 'balanced', prompt};
    const job = await video.generate(env, {settings});
    const promptId = job?.prompt_id || job?.promptId || job?.job?.promptId || '';
    if (!promptId) throw fail(502, 'The video could not be started.');
    const name = (action === 'custom' ? custom.slice(0, 24) : actionOf(action)[1]) + ' · ' + moodOf(mood)[1];
    const record = {id: randomUUID(), env, promptId, action, mood, custom, characterId, character: detail?.character?.name || detail?.name || '', name, prompt, status: 'making', createdAt: new Date().toISOString()};
    await saveRecord(record);
    watch(record);
    return record;
  }

  async function list() {
    const records = await readRecords();
    // Clips started before the app restarted are picked up again.
    for (const record of records) if (record.status === 'making' && record.promptId) watch(record);
    const progress = await Promise.all(records.filter(r => r.status === 'making').map(async r => {
      try { const read = await video.job(r.env, r.promptId), job = read?.job ?? read; return [r.id, job?.progress?.percent ?? null]; } catch { return [r.id, null]; }
    }));
    const percent = new Map(progress);
    return {clips: await clips(), making: records.filter(r => r.status === 'making').map(r => ({...r, percent: percent.get(r.id)})),
      failed: records.filter(r => r.status === 'failed').slice(0, 5),
      recent: records.slice(0, 10).map(({id, status, assetId, error, name, character}) => ({id, status, assetId, error, name, character})),
      actions: ACTING_ACTIONS.map(([id, label]) => ({id, label})), moods: ACTING_MOODS.map(([id, label]) => ({id, label}))};
  }

  async function handle({method, body = {}}) {
    if (method === 'GET') return {data: await list()};
    if (method !== 'POST') throw fail(405, 'Use GET to read the acting bible or POST to change it.');
    if (body.make && typeof body.make === 'object') return {status: 202, data: await make(body.make)};
    if (body.keep && typeof body.keep === 'object') {
      const k = body.keep;
      if (typeof k.assetId !== 'string' || !k.assetId) throw fail(400, 'Choose the video to keep.');
      const action = ACTING_ACTIONS.some(a => a[0] === k.action) ? k.action : 'custom', mood = ACTING_MOODS.some(m => m[0] === k.mood) ? k.mood : 'calm';
      let character = typeof k.character === 'string' ? k.character.slice(0, 60) : '';
      if (!character && typeof k.characterId === 'string' && k.characterId) { const d = await characters(k.characterId).catch(() => null); character = d?.character?.name || d?.name || ''; }
      await enroll(k.assetId, {action, mood, custom: typeof k.custom === 'string' ? k.custom : '', character});
      return {data: {kept: k.assetId}};
    }
    if (typeof body.remove === 'string' && body.remove) {
      const id = await collection(false);
      if (id) await g('POST', '/batch', {body: {ids: [body.remove], action: 'collection', collectionId: id, mode: 'remove'}});
      return {data: {removed: body.remove}};
    }
    throw fail(400, 'Say make, keep or remove.');
  }
  return {handle, close() { closed = true; }};
}
