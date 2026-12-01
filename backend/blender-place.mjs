// The place picture of a filmed take: what the room looks like from that take's camera.
// Set studio test 0-0 (2026-11-28) showed the video model draws a real room from a plain gray clay set
// plus one photograph of the room, the way it draws a real person from the gray stand-in plus his
// pictures: the clay gives the camera, layout and path, the picture every material and colour, and the
// room stays the same for all eight seconds. The picture has to line up with the clay exactly, or the
// model follows the picture's framing instead of the guide. So the picture is made FROM the take's clay
// render (an image edit restyles it, the camera untouched) and checked against it (place-match.mjs).
// A kept picture also goes into its set's place sheet with the words of its look; the next take of that
// set is styled with the same words, so every camera direction of one set reads as the same home.
import {readFile, writeFile, copyFile, mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {placeMatch} from './place-match.mjs';

const fail = (status, message) => Object.assign(new Error(message), {statusCode: status});
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
// (A cut's own camera too: a place cut turned away from every stage picture gets its room this way, 2026-12-01.)
const CAMERAS = ['wide', 'shot-0', 'shot-1', 'shot-2', 'shot-3'];
const ENGINE = 'flux3-reference-edit';

// design: an interior proposal. The building stays (walls, corners, windows, doors, ceiling lines, the camera) and
// the room is furnished and decorated freely, as the interior proposal for this direction; the chosen proposal is
// then kept as it is and the clay is fitted to its furniture (the A side was made this way: proposal first, clay
// after). Without it the clay's furniture is kept and nothing is added, so an unfurnished clay came out as bare
// walls (2026-11-29).
export function placePrompt({style = '', design = false} = {}) {
  if (design) return 'This is a plain gray clay model of the empty shell of a room seen from a fixed camera. Turn it into a real photograph of this room fully furnished and decorated as a lived-in home, seen from exactly this camera: ' +
    'keep the same framing, lens and perspective, the same horizon, and every wall, corner, window, door and ceiling line of the building at exactly the same place, size and shape in the frame. ' +
    'Do not move, widen, zoom or turn the view, and do not add or remove walls, windows or doors. Furnish and decorate the room as an interior designer would, with real materials, colours and fabrics' +
    (style ? '. ' + style.trim().replace(/[.\s]+$/, '') : '') + '. Nobody is in the picture. No text.';
  return 'This is a plain gray clay model of a room seen from a fixed camera. Turn it into a real photograph of that furnished room, seen from exactly this camera: ' +
    'keep the same framing, lens and perspective, the same horizon, and every wall, corner, window, door, ceiling line and piece of furniture at exactly the same place, size and shape in the frame. ' +
    'Do not move, widen, zoom or turn the view, and do not add or remove walls, windows, doors or furniture. ' +
    'Give everything real materials, colours, fabrics, daylight and a few small lived-in decorations' +
    (style ? '. ' + style.trim().replace(/[.\s]+$/, '') : '') + '. Nobody is in the picture. No text.';
}

export function createPlacePictures({directory, self, imageEdit, environments, readAsset = null, stagePicture = null, nearestStage = null}) {
  const jobs = new Map();
  const statePath = id => join(directory, id, 'model', 'room.json');
  const sheetPath = setId => join(directory, setId, 'model', 'place-sheet.json');
  const read = async path => { try { return JSON.parse(await readFile(path, 'utf8')); } catch { return null; } };
  let writing = Promise.resolve();
  const change = (id, camera, edit) => (writing = writing.then(async () => {
    const all = (await read(statePath(id))) || {}, now = all[camera] || {candidates: [], kept: null};
    all[camera] = edit(now) || now;
    await writeFile(statePath(id), JSON.stringify(all, null, 1));
    return all[camera];
  }));
  const setOf = row => row.author?.setId || row.sourceId || null;

  function environment(requested) {
    const list = environments();
    const pick = requested ? list.find(e => e.id === requested) : list.find(e => e.defaultForNewWork) || list[0];
    if (!pick) throw fail(409, 'Connect a ComfyUI environment first.');
    return pick.id;
  }

  // The take's clay guide (and with it the empty clay still the picture is styled from).
  async function clay(take, camera, signal) {
    const path = '/api/blender-houses/' + take + '/guide', query = () => new URLSearchParams({camera, look: 'clay'});
    let state = (await self({method: 'GET', path, query: query(), signal})).data;
    if (!state.ready && !state.running) state = (await self({method: 'POST', path, query: query(), body: {camera, look: 'clay'}, signal})).data;
    for (let i = 0; i < 600 && !state.ready; i += 1) { await wait(2000); if (signal.aborted) throw fail(499, 'Canceled.'); state = (await self({method: 'GET', path, query: query(), signal})).data; }
    if (!state.ready) throw fail(504, 'Blender could not film the clay guide.');
    return {guide: join(directory, take, 'model', state.file), still: join(directory, take, 'model', state.still)};
  }

  // The kept pictures of a set, newest first.
  async function sheet(setId) { return setId ? ((await read(sheetPath(setId)))?.pictures || []) : []; }

  async function make(row, camera, request) {
    const signal = request.signal, env = environment(request.environmentId);
    await change(row.id, camera, now => ({...now, running: true, error: '', step: 'clay'}));
    try {
      const {still} = await clay(row.id, camera, signal);
      const sharp = (await import('sharp')).default, stillBytes = await readFile(still), meta = await sharp(stillBytes).metadata();
      // A chosen picture used as it is (the A side: the interior picture the person picked, with the set's camera
      // solved from it). Only cut to this camera's shape from its middle and checked against the clay; nothing is drawn.
      if (request.pictureAssetId) {
        if (!readAsset) throw fail(503, 'Assets are not connected.');
        const original = await readAsset(request.pictureAssetId), size = await sharp(original).metadata();
        const aspect = meta.width / meta.height, wide = size.width / size.height;
        const cut = wide > aspect ? {left: Math.round((size.width - size.height * aspect) / 2), top: 0, width: Math.round(size.height * aspect), height: size.height}
          : {left: 0, top: Math.round((size.height - size.width / aspect) / 2), width: size.width, height: Math.round(size.width / aspect)};
        const bytes = await sharp(original).extract(cut).resize(meta.width, meta.height, {fit: 'fill'}).png().toBuffer();
        const id = randomUUID().slice(0, 8), file = 'room-' + camera + '-' + id + '.png';
        await writeFile(join(directory, row.id, 'model', file), bytes);
        const check = await placeMatch(stillBytes, bytes);
        // (Not judged: the check reliably catches an edit that moved the view, but a chosen picture that lines up
        // was called off on 2026-11-29; a person looks at it laid over the clay instead.)
        const candidate = {id, file, aligned: null, match: check, picture: request.pictureAssetId, ...(request.style ? {style: request.style} : {}), createdAt: new Date().toISOString()};
        await change(row.id, camera, now => ({...now, running: false, step: 'done', candidates: [candidate, ...(now.candidates || [])].slice(0, 12)}));
        return;
      }
      const white = await sharp({create: {width: meta.width, height: meta.height, channels: 3, background: '#ffffff'}}).png().toBuffer();
      // The look in words: the caller's, else the one the set's place sheet was kept with. (A picture given
      // as the edit's reference was copied whole, its own framing and all, three times out of three on
      // 2026-11-28; words restyle the clay itself and kept its framing first time.)
      const style = request.style || (await sheet(setOf(row))).find(p => p.style)?.style || '';
      const prompt = placePrompt({style, design: request.design});
      const source = (await imageEdit.source(env, {imageDataUrl: 'data:image/png;base64,' + stillBytes.toString('base64'), name: row.plan.name + ' · clay ' + camera + '.png'})).id;
      const tries = Math.max(1, Math.min(4, Number(request.tries) || 3));
      // Made again until one keeps the framing (an edit now and then moves the camera).
      for (let n = 0; n < tries; n += 1) {
        await change(row.id, camera, now => ({...now, step: 'picture', attempt: n + 1, attempts: tries}));
        const began = (await imageEdit.generate(env, {sourceId: source, operation: 'modify', engine: ENGINE, maskDataUrl: 'data:image/png;base64,' + white.toString('base64'), replacementPrompt: prompt}))?.job?.promptId;
        if (!began) throw fail(502, 'The place picture could not be started.');
        let job = null;
        for (let i = 0; i < 450; i += 1) {
          if (signal.aborted) throw fail(499, 'Canceled.');
          job = await imageEdit.getJob(env, began).catch(() => null);
          if (job && ['failed', 'error', 'interrupted', 'canceled', 'cancelled'].includes(job.status)) throw fail(502, 'The place picture failed: ' + (job.error?.message || job.error || job.status));
          if (job?.status === 'complete' && job.outputsFinalized && job.result?.id) break;
          await wait(2000);
        }
        if (!job?.result?.id) throw fail(504, 'The place picture did not finish.');
        const bytes = (await imageEdit.readSourceImage(env, job.result.id)).buffer;
        const id = randomUUID().slice(0, 8), file = 'room-' + camera + '-' + id + '.png';
        await sharp(bytes).png().toFile(join(directory, row.id, 'model', file));
        const check = await placeMatch(stillBytes, bytes);
        const candidate = {id, file, aligned: check.aligned, match: check, prompt, ...(request.design ? {design: true} : {}), ...(style ? {style} : {}), createdAt: new Date().toISOString()};
        await change(row.id, camera, now => ({...now, candidates: [candidate, ...(now.candidates || [])].slice(0, 12)}));
        if (check.aligned) break;
      }
      await change(row.id, camera, now => ({...now, running: false, step: 'done'}));
    } catch (error) {
      await change(row.id, camera, now => ({...now, running: false, step: 'failed', error: String(error?.message || error).slice(0, 400)}));
    }
  }

  async function view(row, camera) {
    const now = (await read(statePath(row.id)))?.[camera] || {candidates: [], kept: null};
    const setId = setOf(row), stage = now.kept ? null : await staged(row, camera).catch(() => null);
    return {camera, cameras: CAMERAS, stage: stage ? {camera: stage.camera, url: '/api/blender-houses/' + row.id + '/' + stage.file} : null, running: Boolean(jobs.get(row.id + camera)), step: now.step || null, attempt: now.attempt || null, attempts: now.attempts || null, error: now.error || '',
      kept: now.kept || null, candidates: (now.candidates || []).map(c => ({...c, url: '/api/blender-houses/' + row.id + '/' + c.file})),
      still: '/api/blender-houses/' + row.id + '/clay-' + camera + '.png', setId, sheet: (await sheet(setId)).length,
      look: (await sheet(setId)).find(p => p.style)?.style || '', prompt: placePrompt({})};
  }

  // The stage picture of a take filmed from a stage camera of its set (blender-stage.mjs): used as the place
  // picture by itself, copied next to the take so it is served and kept with it.
  async function staged(row, camera) {
    if (camera !== 'wide' || !stagePicture || !row.author?.camera) return null;
    const entry = await stagePicture(setOf(row), row.author.camera);
    if (!entry) return null;
    const id = entry.file.replace(/^stage-|\.png$/g, ''), file = 'room-' + camera + '-' + id + '.png';
    await copyFile(entry.path, join(directory, row.id, 'model', file));
    return {id, file, aligned: null, stage: entry.solveId, picture: entry.pictureAssetId, camera: row.author.camera, path: join(directory, row.id, 'model', file)};
  }

  // For a directed camera of a take: the set's stage picture seen from the most similar side (null when none).
  async function nearest(row, end, count = 0) {
    if (!nearestStage || !end) return count ? [] : null;
    return nearestStage(setOf(row), end.at, end.heading, count);
  }
  // The kept picture of a take's camera (for the realization), or the stage picture of its camera, or null.
  async function kept(row, camera) {
    const now = (await read(statePath(row.id)))?.[camera];
    const pick = now?.kept && (now.candidates || []).find(c => c.id === now.kept);
    return pick ? {...pick, path: join(directory, row.id, 'model', pick.file)} : await staged(row, camera);
  }

  async function handle(row, {method, query, body = {}}) {
    if (row.interior !== 'actor-take' || !row.model) throw fail(400, 'Choose a finished take.');
    const camera = (query?.get?.('camera') || body.camera || 'wide');
    if (!CAMERAS.includes(camera)) throw fail(400, 'A place picture is made for the wide camera or a cut\u2019s own camera.');
    if (method === 'GET') return {data: await view(row, camera)};
    if (method !== 'POST') throw fail(405, 'Use GET to read the place picture or POST to make or keep one.');
    if (body.keep !== undefined) {
      // Keep one (null lets go of the kept one; nothing is deleted).
      const now = (await read(statePath(row.id)))?.[camera];
      const pick = body.keep === null ? null : (now?.candidates || []).find(c => c.id === body.keep);
      if (body.keep !== null && !pick) throw fail(404, 'That place picture is not one of this take’s.');
      await change(row.id, camera, state => ({...state, kept: pick ? pick.id : null}));
      const setId = setOf(row);
      if (pick && setId) {
        // Into the set's place sheet, newest first, as the style of the set's next pictures.
        await mkdir(join(directory, setId, 'model'), {recursive: true});
        const file = 'sheet-' + pick.id + '.png', all = (await read(sheetPath(setId)))?.pictures || [];
        await copyFile(join(directory, row.id, 'model', pick.file), join(directory, setId, 'model', file));
        await writeFile(sheetPath(setId), JSON.stringify({pictures: [{id: pick.id, file, takeId: row.id, camera, ...(pick.style ? {style: pick.style} : {}), keptAt: new Date().toISOString()}, ...all.filter(p => p.id !== pick.id)].slice(0, 24)}, null, 1));
      }
      return {data: await view(row, camera)};
    }
    if (jobs.get(row.id + camera)) return {status: 202, data: await view(row, camera)};
    const style = typeof body.style === 'string' ? body.style.trim().slice(0, 600) : '';
    const pictureAssetId = typeof body.pictureAssetId === 'string' && /^[A-Za-z0-9_-]{1,120}$/.test(body.pictureAssetId) ? body.pictureAssetId : '';
    if (!pictureAssetId && !imageEdit) throw fail(503, 'Picture editing is not connected.');
    const controller = new AbortController(), key = row.id + camera;
    const task = make(row, camera, {style, pictureAssetId, design: body.design === true, tries: body.tries, environmentId: body.environmentId, signal: controller.signal}).finally(() => jobs.delete(key));
    jobs.set(key, {controller, task});
    return {status: 202, data: await view(row, camera)};
  }

  return {handle, kept, nearest, clay, close() { for (const {controller} of jobs.values()) controller.abort(); }};
}
