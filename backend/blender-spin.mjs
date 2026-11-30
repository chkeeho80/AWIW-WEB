// A spin of a place: from one of its stage cameras, the video model turns a full circle round the room, drawing every side it
// was not shown in one take, so all of them are the same room. Any direction a scene needs is then a frame of it, and that frame
// becomes a stage camera by the usual way (the corners paired, the camera solved: blender-stage.mjs). This is how the B side of
// Leo's home was made by hand on 2026-11-29 (frame 124 of a spin from the A camera, solved to 144°, 26 mm, 1 % off); here it is
// the app's: the Set studio, the Canvas AI and MCP all use it through POST /api/blender-houses/<set>/stage.
// (The spin follows its gray guide only roughly: it turns at its own pace and draws the room a little deeper, so the guide's
// recorded camera is never used — the camera of a picked frame is always solved from the frame.)
import {readFile, writeFile, mkdtemp, rm, readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {randomBytes, randomInt} from 'node:crypto';

const fail = (status, message) => Object.assign(new Error(message), {statusCode: status});
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const RECIPE = 'fasth3-omni', FRAMES = 192, STEP = 8;
// The words of the spin of 2026-11-29 that kept the room: the structure from the guide, the look from the picture, nothing named.
// (Naming the furniture or the finishes of the unseen sides drew them as named, and drew the seen ones again on the other side.)
const PROMPT = 'An unbroken eight-second live action shot of the empty place, no people. The camera moves exactly as the camera of <Video 1>: it starts on exactly the view of <Picture 1>, glides a little into the room and turns slowly to the right all the way round, a full circle. <Video 1> is only a plain gray model of the bare place: take from it the camera movement and the exact place of every wall, corner, window, glass door, door, open doorway and passage, and keep each one exactly there; where <Video 1> shows an open doorway or a passage, it stays open. <Picture 1> is the same place. The parts of the place not seen in <Picture 1> are designed to the same level and in the same style and light as <Picture 1>, furnished naturally for how each area is used. Real photograph quality, natural light as in <Picture 1>, steady smooth camera, no cuts, no people, no text.';

export function createSpins({directory, model, cameras, blender, script, video, gpuTurn, ffmpegPath, run, readAsset, keepImage}) {
  const records = new Map();   // setId -> Map(spinId -> record)
  const file = (setId, id) => join(model(setId), 'spin-' + id + '.json');
  const save = async (setId, record) => { records.get(setId)?.set(record.id, record); await writeFile(file(setId, record.id), JSON.stringify(record, null, 1)); };
  async function list(setId) {
    if (!records.has(setId)) { const map = new Map(); records.set(setId, map);
      for (const name of await readdir(model(setId)).catch(() => [])) { const m = /^spin-([0-9a-f]{8})\.json$/.exec(name); if (!m) continue;
        try { const row = JSON.parse(await readFile(join(model(setId), name), 'utf8')); if (['guide', 'generating'].includes(row.state)) Object.assign(row, {state: 'failed', error: 'The app stopped while this spin was being made.'}); map.set(row.id, row); } catch { /* unreadable */ } } }
    return [...records.get(setId).values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(view(setId));
  }
  const view = setId => row => ({...row, ...(row.state === 'done' ? {url: '/api/blender-houses/' + setId + '/spin-' + row.id + '.mp4',
    frames: Array.from({length: Math.ceil(FRAMES / STEP)}, (_, i) => ({frame: i * STEP, url: '/api/blender-houses/' + setId + '/spin-' + row.id + '-t' + String(i + 1).padStart(3, '0') + '.jpg'}))} : {})});

  async function start(row, body = {}) {
    if (!video) throw fail(503, 'Video generation is not connected.');
    const name = String(body.camera || '').trim(), entry = (await cameras(row.id))[name];
    if (!entry) throw fail(400, 'Choose a stage camera of this place to start the spin from.');
    if (!Array.isArray(entry.location) || !Number.isFinite(entry.heading) || !Number.isFinite(entry.lens)) throw fail(409, 'This stage camera has no place in the set to turn from.');
    await list(row.id);
    if ([...records.get(row.id).values()].some(r => ['guide', 'generating'].includes(r.state))) throw fail(409, 'A spin of this place is being made. Wait for it to finish.');
    const record = {id: randomBytes(4).toString('hex'), camera: name, state: 'guide', createdAt: new Date().toISOString(), error: ''};
    await save(row.id, record);
    void make(row, entry, record).catch(async error => { await save(row.id, {...record, ...records.get(row.id).get(record.id), state: 'failed', error: String(error?.message || error).slice(0, 400)}); });
    return view(row.id)(record);
  }

  async function make(row, entry, record) {
    const temp = await mkdtemp(join(directory, row.id, 'spin-')), dir = model(row.id), set = patch => save(row.id, Object.assign(records.get(row.id).get(record.id), patch));
    try {
      // 1. The gray guide: the bare structure from the stage camera, gliding in and turning a full circle (blender-stage.py spin).
      await writeFile(join(temp, 'spec.json'), JSON.stringify({location: entry.location, heading: entry.heading, pitch: entry.pitch || 0, lens: entry.lens, shiftX: entry.shiftX || 0, shiftY: entry.shiftY || 0, width: 832, height: 544, frames: FRAMES}));
      await blender(['-b', join(model(row.id), 'house.blend'), '--disable-autoexec', '--python-exit-code', '7', '-P', script('./blender-stage.py'), '--', 'spin', join(temp, 'spec.json'), temp]);
      const guide = join(dir, 'spin-' + record.id + '-guide.mp4');
      await run(ffmpegPath, ['-v', 'error', '-y', '-framerate', '24', '-i', join(temp, 'f_%04d.png'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', guide], {windowsHide: true});
      // 2. The spin: the stage camera's picture and the guide, the words that kept the room on 2026-11-29.
      await set({state: 'generating'});
      const env = (video.environments().find(e => e.defaultForNewWork) || video.environments()[0])?.id; if (!env) throw fail(409, 'Connect a ComfyUI environment first.');
      const picture = await readFile(join(model(entry.setId), entry.file));
      const videoSource = (await video.source(env, {dataUrl: 'data:video/mp4;base64,' + (await readFile(guide)).toString('base64'), name: row.plan.name + ' · spin guide', mediaType: 'video', purpose: 'motion', trimEnd: 8})).id;
      const pictureSource = (await video.source(env, {dataUrl: 'data:image/png;base64,' + picture.toString('base64'), name: row.plan.name + ' · ' + record.camera + '.png', mediaType: 'image'})).id;
      const catalog = await video.catalog(env), recipe = catalog?.recipes?.find(r => r.id === RECIPE);
      if (!recipe?.available) throw fail(409, 'FastH3 reference generation is not available in this environment.');
      const settings = {...recipe.defaults, recipeId: recipe.id, seed: randomInt(0, 2 ** 31 - 1), mode: 'reference', samplingProfileId: 'fasth3-omni-8step', width: 832, height: 544, fps: 24, frames: FRAMES, generateAudio: false,
        referenceAudioSourceIds: [], referenceSourceIds: [pictureSource], referenceVideoSourceIds: [videoSource], refImageSize: 'match', memoryMode: 'balanced', prompt: PROMPT};
      const job = await (gpuTurn ? gpuTurn(null, () => video.generate(env, {settings})) : video.generate(env, {settings}));
      const promptId = job?.prompt_id || job?.promptId || job?.job?.promptId || ''; if (!promptId) throw fail(502, 'The spin could not be started.');
      await set({promptId, env});
      // 3. Wait for it, then keep the video beside the set and the frames to pick from (every eighth).
      let assetId = null;
      for (let i = 0; i < 360 && !assetId; i += 1) {
        await wait(5000);
        const read = await video.job(env, promptId), done = read?.job ?? read;
        if (['failed', 'error', 'interrupted', 'canceled', 'cancelled', 'missing'].includes(done?.status)) throw fail(502, 'The spin video failed.');
        if (['complete', 'completed'].includes(done?.status)) { const index = done.files?.findIndex(f => f.type === 'output' && /\.mp4$/i.test(f.filename)); assetId = index >= 0 ? done.assetRegistrations?.[index]?.assetId || null : null; }
      }
      if (!assetId) throw fail(504, 'The spin video did not reach Assets.');
      const movie = join(dir, 'spin-' + record.id + '.mp4');
      await writeFile(movie, await readAsset(assetId));
      await run(ffmpegPath, ['-v', 'error', '-y', '-i', movie, '-vf', 'select=not(mod(n\\,' + STEP + ')),scale=320:-2', '-vsync', 'vfr', '-q:v', '4', join(dir, 'spin-' + record.id + '-t%03d.jpg')], {windowsHide: true});
      await set({state: 'done', assetId});
    } finally { await rm(temp, {recursive: true, force: true, maxRetries: 3}); }
  }

  // A frame of a spin as a picture in Assets, to make a stage camera from (the corners paired, the camera solved).
  async function pick(row, body = {}) {
    await list(row.id);
    const record = records.get(row.id).get(String(body.spinId || '')); if (!record || record.state !== 'done') throw fail(404, 'Choose a finished spin of this place.');
    const frame = Math.round(Number(body.frame)); if (!Number.isInteger(frame) || frame < 0 || frame >= FRAMES) throw fail(400, 'Choose a frame of the spin (0 to ' + (FRAMES - 1) + ').');
    if (typeof keepImage !== 'function') throw fail(503, 'Assets cannot take pictures here.');
    const temp = await mkdtemp(join(directory, row.id, 'spin-'));
    try {
      const out = join(temp, 'frame.png');
      await run(ffmpegPath, ['-v', 'error', '-y', '-i', join(model(row.id), 'spin-' + record.id + '.mp4'), '-vf', 'select=eq(n\\,' + frame + ')', '-vsync', 'vfr', '-frames:v', '1', out], {windowsHide: true});
      const kept = await keepImage(out, row.plan.name + ' · ' + record.camera + ' 회전 ' + frame);
      return {pictureAssetId: kept.assetId, width: 832, height: 544, spinId: record.id, frame};
    } finally { await rm(temp, {recursive: true, force: true, maxRetries: 3}); }
  }

  return {list, start, pick};
}
