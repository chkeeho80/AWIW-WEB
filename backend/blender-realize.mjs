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
import {mkdir, readFile, writeFile, rm, mkdtemp} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';

const RECIPE = 'fasth3-omni';
const fail = (status, message, code) => Object.assign(new Error(message), {statusCode: status, ...(code ? {code} : {})});
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const roleOf = p => [p?.role, ...(p?.roles || [])].join(' ');
const FINAL = ['complete', 'completed', 'failed', 'error', 'interrupted', 'canceled', 'cancelled', 'missing'];

// The default direction for one actor. "acting" adds a second reference video (warned in the UI).
export function realizePrompt({camera = 'wide', name = 'the character', acting = false} = {}) {
  const close = camera === 'close';
  const room = close
    ? 'An unbroken eight-second live action close shot that follows exactly the camera movement and framing of <Video 1>. The room is exactly the furnished room shown whole in <Picture 3>: the same furniture, rug, windows, shelf and floor; nothing else exists in it. '
    : 'An unbroken eight-second live action shot from the camera of <Video 1>, inside the exact furnished room seen in <Video 1>. Match its camera and framing. Preserve every piece of furniture, the windows, walls and floor exactly as seen. ';
  const marker = 'In <Video 1> a plain gray rounded pillar marks where the actor is at each moment: it moves along the planned path and becomes shorter when he sits. It is only a position marker, never an object; it never appears in the result. ';
  const where = close
    ? ' He walks up to the seat following the camera of <Video 1>, turns and sits down as it settles on him; keep him framed as that camera does.'
    : ' He is exactly where the pillar is: the same path across the floor, the same timing, the turn in front of the seat and the moment he sits, ending seated in the same place.';
  const action = where + ' He moves like a real person: a natural relaxed walk with weight shifting over each foot, loose swinging arms, and a smooth natural sit, bending at the hips and knees. Ground his feet and contact shadows to the floor.';
  return room + (close ? '' : marker) + 'The room contains ONE actor throughout: adult ' + name + ', identity, face and hair from <Picture 1> and <Picture 2>, wearing exactly the outfit of <Picture 1>.' +
    (acting ? ' His relaxed natural movement and proportions follow <Video 2>.' : '') + action +
    ' Real skin, real hair and real clothes; ' + (close ? '' : 'no pillar or gray shape anywhere. ') + 'No cuts, no dialogue, no new objects.';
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

export function createRealizer({directory, self, ffmpegPath, run, video, characters}) {
  const tasks = new Map();
  const recordsPath = id => join(directory, id, 'model', 'realize.json');
  const readRecords = async id => { try { return JSON.parse(await readFile(recordsPath(id), 'utf8')); } catch { return []; } };
  let writing = Promise.resolve();
  const saveRecord = (id, record) => (writing = writing.then(async () => {
    const all = await readRecords(id), at = all.findIndex(r => r.id === record.id);
    if (at >= 0) all[at] = {...all[at], ...record}; else all.unshift(record);
    await writeFile(recordsPath(id), JSON.stringify(all.slice(0, 40), null, 1));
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
    const camera = body.camera === 'close' ? 'close' : 'wide';
    const characterId = typeof body.characterId === 'string' && body.characterId ? body.characterId : row.author?.characterId;
    if (!characterId) throw fail(400, 'Choose the character to realize the stand-in as.');
    const detail = await characters(characterId);
    const picks = characterPictures(detail);
    const full = typeof body.fullAssetId === 'string' && body.fullAssetId ? body.fullAssetId : picks.full;
    const face = typeof body.faceAssetId === 'string' && body.faceAssetId ? body.faceAssetId : picks.face;
    const acting = typeof body.actingAssetId === 'string' && body.actingAssetId ? body.actingAssetId : '';
    const env = await environment(body.environmentId);
    const prompt = typeof body.prompt === 'string' && body.prompt.trim() ? body.prompt.trim().slice(0, 6000) : realizePrompt({camera, name: detail?.character?.name || detail?.name || 'the character', acting: Boolean(acting)});
    const record = {id: randomUUID(), env, camera, characterId, character: detail?.character?.name || detail?.name || '', step: 'guide', promptId: '', error: '', createdAt: new Date().toISOString(), prompt};
    await mkdir(join(directory, row.id, 'model'), {recursive: true});
    await saveRecord(row.id, record);
    const controller = new AbortController();
    const task = (async () => {
      const signal = controller.signal;
      try {
        // 1. The take's camera as the blocking reference.
        const reference = await ensure(row.id, camera === 'close' ? 'plate' : 'guide', camera, signal);
        const map = camera === 'close' ? await ensure(row.id, 'plate', 'wide', signal) : null;
        await saveRecord(row.id, {id: record.id, step: 'sources'});
        // 2. References: one video (eight seconds), the pictures, the room map for a close shot.
        const videos = [(await video.source(env, {dataUrl: 'data:video/mp4;base64,' + (await readFile(reference)).toString('base64'), name: row.plan.name + ' · ' + camera + ' reference', mediaType: 'video', purpose: 'motion', trimEnd: 8})).id];
        if (acting) videos.push((await video.source(env, {assetId: acting, mediaType: 'video', purpose: 'motion', trimEnd: 7})).id);
        const pictures = [];
        for (const assetId of [full, face].filter((v, i, a) => v && a.indexOf(v) === i)) pictures.push((await video.source(env, {assetId, mediaType: 'image'})).id);
        if (map) pictures.push((await video.source(env, {dataUrl: await roomMap(map), name: row.plan.name + ' · room map.png', mediaType: 'image'})).id);
        // 3. Free what a previous generation left, then generate at the draft size.
        if (await video.release(env).then(r => r?.requested, () => false)) await wait(3000);
        const catalog = await video.catalog(env), recipe = catalog?.recipes?.find(r => r.id === RECIPE);
        if (!recipe?.available) throw fail(409, 'FastH3 reference generation is not available in this environment.');
        const settings = {...recipe.defaults, recipeId: recipe.id, mode: 'reference', samplingProfileId: 'fasth3-omni-8step', width: 832, height: 544, fps: 24, frames: 192, generateAudio: false,
          referenceAudioSourceIds: [], referenceSourceIds: pictures, referenceVideoSourceIds: videos, refImageSize: 'match', memoryMode: 'balanced', prompt};
        const job = await video.generate(env, {settings});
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
        return {...record, status: done ? 'done' : FINAL.includes(job?.status) ? 'failed' : 'generating', progress: job?.progress || null,
          ...(done && file ? {url: file.url, assetId: job.assetRegistrations?.[file.index]?.assetId || null} : {})};
      } catch (error) { return {...record, status: 'missing', error: String(error?.message || error).slice(0, 200)}; }
    }));
  }

  async function handle(row, {method, body}) {
    if (method === 'GET') return {data: {records: await list(row), prompt: {wide: realizePrompt({camera: 'wide'}), close: realizePrompt({camera: 'close'})}}};
    if (method === 'POST') return {status: 202, data: await start(row, body)};
    throw fail(405, 'Use GET to read realizations or POST to start one.');
  }
  return {handle, close() { for (const {controller} of tasks.values()) controller.abort(); }};
}
