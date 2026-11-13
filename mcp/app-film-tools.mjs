import * as z from 'zod/v4';
import { readonlyHints } from './tool-support.mjs';

// The Film screen and these tools share one revisioned Film owner (/api/film).
// Tools exchange the film as scenes and shots; native takes, graphs and file
// paths never cross this boundary.
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const text = maximum => z.string().max(maximum).refine(value => value.isWellFormed() && !value.includes('\0'));
const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const revision = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);
const writeHints = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const root = '/api/film';
const route = workId => `${root}/works/${encodeURIComponent(workId)}`;
const recover = ' After an uncertain reply, read the same film with awiw_film_work_get before doing anything else: the request may already have been saved or started. Never resubmit generation or saving blindly.';
const FRAMINGS = ['extreme-wide', 'wide', 'full', 'medium', 'medium-close', 'close-up', 'extreme-close-up', 'over-shoulder', 'two-shot', 'pov', 'insert'];
const MOVEMENTS = ['static', 'push-in', 'pull-out', 'pan-left', 'pan-right', 'tilt-up', 'tilt-down', 'tracking', 'handheld', 'orbit', 'crane-up'];
const VIEWS = ['front', 'portrait', 'fullbody', 'fullBody', 'bodyFront', 'profileLeft', 'profileRight', 'threeQuarterLeft', 'threeQuarterRight'];
const voice = z.strictObject({ voice: text(40).optional(), presetId: z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/).optional(), modelId: text(80).optional(), language: text(40).optional(), instruction: text(500).optional(), seed: z.number().int().min(0).max(2147483647).optional() });
const line = z.strictObject({ speaker: z.union([id, z.literal('narrator')]), text: text(600), direction: text(300).optional() });
const shotFields = { title: text(160).optional(), prompt: text(6000).optional(), castIds: z.array(id).max(4).optional(), duration: z.number().finite().min(2).max(15).optional(),
  framing: z.enum(['', ...FRAMINGS]).optional(), movement: z.enum(['', ...MOVEMENTS]).optional(), continuity: z.enum(['cut', 'continue', 'return']).optional(), sound: z.enum(['auto', 'voice', 'native', 'narration', 'silent']).optional(), line: line.nullable().optional() };
const shot = z.strictObject({ id: id.optional(), ...shotFields });
const scene = z.strictObject({ id: id.optional(), title: text(160).optional(), summary: text(2000).optional(), locationId: id.nullable().optional(), time: text(80).optional(), mood: text(200).optional(), wardrobe: text(1200).optional(), blocking: text(1200).optional(),
  musicAssetId: id.nullable().optional(), musicVolumeDb: z.number().finite().min(-30).max(12).optional(), shots: z.array(shot).max(40).optional() });

export const FILM_GUIDE = [
  'A film here is scenes; a scene is shots; one shot is one generated clip of 2–15 seconds (typically 4–8). Ten minutes is roughly 70–90 shots; write and generate it scene by scene, and look at each scene before going on: retake a shot whose people, positions or action are wrong (awiw_film_generate with shotIds and retake true) instead of assembling it.',
  'Consistency comes from three things you set up before writing shots. (1) Cast: each member is an existing Character whose approved pictures go into every shot that lists the member in castIds; give each member a voice. (2) Locations: give each recurring place one picture (an image asset) and a short English description; a scene names its location. (3) Scene fields: time, mood, wardrobe and blocking are repeated into every shot of the scene. Write wardrobe and blocking as one sentence per person, each starting with the cast name and a colon ("Mina: beige trench coat. Jun: navy sweater." / "Mina: sits at the left end of the bench, facing the road. Jun: stands by the right post of the shelter."); a shot receives only the sentences of the people in its castIds. Blocking is where each person is and which way they face for the whole scene; start a new scene when people move somewhere else. Never restate wardrobe or positions differently in shot prompts.',
  'Shot prompts are English, concrete and visual, 25–80 words: who does what, where in the frame, one clear action or beat. Do not describe the look, wardrobe, location or sound again; do not write dialogue into the prompt. Choose framing and movement from the listed values instead of describing the camera in prose. Every shot needs at least one reference picture: a cast member with pictures, or a scene location with a picture. castIds decides who is visible: the model is told that exactly those people are in the frame, so list everyone who should be seen, and only them. Give a spoken line a shot where the speaker is the only person in castIds whenever possible; with two faces in frame the wrong mouth may move.',
  'Coverage like a film: open a scene with a wide or establishing shot, then mediums and close-ups; cut on action; use an insert or reaction shot between lines. Use continuity "continue" when a shot carries on the same moment from the previous shot\'s last frame (same people and positions); use "cut" for a new angle. After a cut, the shot is still shown the last frame of the most recent wide shot of the scene as the current state, so begin each scene (and each change of positions) with a wide shot that shows everyone in place. Use continuity "return" for a shot that goes back to that wide setup after close-ups (for example a two-shot of both people on the bench): it opens on the exact final frame of that wide shot, so nobody can have changed places. A single in a conversation must be a real close-up or medium-close of one person; never frame one person alone in a shot wide enough that the other person would have to be visible. The first shot of a scene is always a cut.',
  'Speech: one spoken line per shot. A line has a speaker (a cast ID, or "narrator" for voice-over), the words in the film\'s spoken language, and an optional short direction. Keep a line under about 12 seconds of speech (roughly 25 Korean syllables or 20 English words per 5 seconds); split longer speeches across shots. The shot grows automatically to fit its line. A direction such as "quiet, tired" can slow the delivery a lot; leave it empty for a natural pace. In a dialogue, give each line its own shot on the speaker (shot / reverse shot), and list the listener in castIds only when they are visible.',
  'Sound modes: the film default is "voice" (a fixed voice per character, lip-synced). A shot can override with sound: "native" (the video model speaks), "narration" (voice-over, mouths closed) or "silent". Shots without a line keep generated ambience. Scene music is an existing audio asset; it plays under the scene and lowers itself under speech. Neighboring scenes with the same music keep it playing across the cut.',
  'Working order: awiw_film_work_create → awiw_film_cast_set and awiw_film_locations_set → awiw_film_update for logline, synopsis and look → awiw_film_scenes_write (mode "append", a few scenes per call) → awiw_film_generate for one scene first, look at the result with the user, then the rest → awiw_film_save. Generation takes about one minute per shot; it runs in the background, so report what you started and read the film again later.',
  'Automatic check: when the face detector is prepared, every new take is looked at (number of faces, face size for close framings, match with the cast pictures) and retaken up to three times; a shot that still fails is marked in its review field and the film is not assembled automatically. Look at the frames of those shots yourself before deciding. The check cannot judge action, acting or sound.',
  'Editing later: awiw_film_shots_update changes only the named shots; awiw_film_scenes_write with mode "update" replaces only the scenes you send (matched by id). An edited shot becomes "stale" and keeps its old take until it is generated again. To redo a shot the user dislikes, call awiw_film_generate with shotIds and retake true; then awiw_film_take_select can return to an earlier take.',
].join('\n\n');

function summary(work) {
  const shots = work.execution?.shots || [], state = new Map(shots.map(row => [row.id, row]));
  return { workId: work.id, revision: work.revision, name: work.name, durationSeconds: work.duration, story: work.story, sound: { dialogue: work.sound?.dialogue, ambience: work.sound?.ambience, narratorVoice: work.sound?.narrator?.presetId || work.sound?.narrator?.voice || null },
    cast: (work.cast || []).map(row => ({ id: row.id, name: row.name, description: row.description, pictures: row.references?.length || 0, voice: row.voice?.presetId || row.voice?.voice || null })),
    locations: (work.locations || []).map(row => ({ id: row.id, name: row.name, description: row.description, pictures: row.references?.length || 0 })),
    status: work.execution?.status, progress: work.execution?.progress, operation: work.operation ? { status: work.operation.status, phase: work.operation.phase, error: work.operation.error || null, failures: work.operation.failures || [] } : null,
    savedFilms: (work.execution?.films || []).map(row => ({ assetId: row.assetId, durationSeconds: row.duration, current: row.current })),
    limits: { maxShotSeconds: work.limits?.maxShotSeconds }, state };
}
function project(work, { sceneOffset = 0, sceneLimit = 8, prompts = true } = {}) {
  const { state, ...value } = summary(work), scenes = work.scenes || [];
  return { ...value, sceneCount: scenes.length, shotCount: scenes.reduce((sum, row) => sum + row.shots.length, 0), sceneOffset,
    scenes: scenes.slice(sceneOffset, sceneOffset + sceneLimit).map((row, index) => ({ id: row.id, number: sceneOffset + index + 1, title: row.title, summary: row.summary, locationId: row.locationId, time: row.time, mood: row.mood, wardrobe: row.wardrobe, blocking: row.blocking || '', musicAssetId: row.music?.assetId || null,
      shots: row.shots.map((item, shotIndex) => { const live = state.get(item.id) || {};
        return { id: item.id, number: `${sceneOffset + index + 1}-${shotIndex + 1}`, title: item.title, duration: item.duration, castIds: item.castIds, framing: item.framing, movement: item.movement, continuity: item.continuity, sound: live.sound || item.sound, line: item.line,
          ...(prompts ? { prompt: item.prompt } : {}), status: live.status || 'pending', takes: (live.takes || []).filter(take => take.status === 'complete').map(take => ({ candidateId: take.promptId, takeNumber: take.takeNumber, selected: take.promptId === live.selectedCandidateId })), ...(live.review ? { review: { status: live.review.status, issues: live.review.issues.map(item => item.text), takesMade: live.review.takes } } : {}), ...(live.error ? { error: live.error } : {}) }; }) })) };
}
const brief = work => { const { state, ...value } = summary(work); return { ...value, sceneCount: work.scenes.length, shotCount: work.scenes.reduce((sum, row) => sum + row.shots.length, 0) }; };
const sceneInput = row => { const { musicAssetId, musicVolumeDb, ...rest } = row;
  return { ...rest, ...(musicAssetId !== undefined ? { music: musicAssetId ? { assetId: musicAssetId, volumeDb: musicVolumeDb ?? 0 } : null } : {}) }; };

export function createAppFilmTools(http) {
  const tools = [];
  const request = (spec, options) => { options?.signal?.throwIfAborted(); return http.request(spec, options); };
  const read = async (input, options) => { const work = await request({ path: route(input.workId) }, options);
    if (work?.id !== input.workId) throw fail(502, 'The Film owner returned a different work.');
    if (input.revision !== undefined && work.revision !== input.revision) throw fail(409, `This film is now at revision ${work.revision}. Read it with awiw_film_work_get and apply your change to the current film.`);
    return work; };
  const add = (name, title, description, shape, readOnly, execute) => { const inputSchema = z.strictObject(shape);
    tools.push({ name: `awiw_film_${name}`, title, description: description + (readOnly ? '' : recover), inputSchema, annotations: { ...(readOnly ? readonlyHints : writeHints) },
      appEffect: { domain: 'video', action: readOnly ? 'read' : name, confirmation: 'none', summary: title },
      async execute(input, options = {}) { const parsed = inputSchema.parse(input); options.signal?.throwIfAborted(); const value = await execute(parsed, options);
        if (Buffer.byteLength(JSON.stringify(value)) > 390000) throw fail(413, 'The film response is too large. Read fewer scenes at a time.'); return value; } });
  };
  const source = async (environmentId, assetId, options) => { const data = await request({ method: 'POST', path: `/api/comfy/environments/${encodeURIComponent(environmentId)}/video/sources`, body: { assetId } }, options), value = data?.source || data;
    if (typeof value?.id !== 'string') throw fail(502, 'The picture could not be prepared as a video reference.'); return value.id; };
  const save = (work, body, options) => request({ method: 'POST', path: route(work.id), body: { revision: work.revision, ...body } }, options);

  add('guide', 'How to make a film in AWIW', 'Read this first. It explains how a film is structured here, how cast, locations and scene fields keep a long film consistent, how to write shots and spoken lines, and the working order of the Film tools.', {}, true, async () => ({ guide: FILM_GUIDE, framings: FRAMINGS, movements: MOVEMENTS, shotSounds: ['auto', 'voice', 'native', 'narration', 'silent'], dialogueModes: ['voice', 'native', 'narration'] }));
  add('voices', 'Film voices', 'List the preset speech voices and languages available for cast members and the narrator.', {}, true, async (_input, options) => { const catalog = await request({ path: '/api/voice/catalog' }, options), profiles = [catalog?.tts, ...(Array.isArray(catalog?.ttsModels) ? catalog.ttsModels : [])].filter(Boolean);
    return { ready: profiles.some(row => row.ready), recordedVoices: (catalog?.voicePresets || []).filter(row => row?.ready).map(row => ({ presetId: row.id, name: row.name, language: row.language, gender: row.gender })), note: 'A recorded voice (presetId) is a real speaker cloned for every line and sounds most natural in its own language; it takes no voice direction. Preset speakers (voice) accept a short English direction but most are not native Korean speakers.', voices: [...new Set(profiles.flatMap(row => (row.voices || []).map(item => typeof item === 'string' ? item : item?.id)).filter(Boolean))], languages: [...new Set(profiles.flatMap(row => row.languages || []))] }; });
  add('works_list', 'List films', 'List saved Film works with their length and shot counts.', {}, true, (_input, options) => request({ path: root + '/works' }, options));
  add('work_get', 'Read a film', 'Read one film: story, cast, locations, and a page of scenes with every shot\'s direction, status and takes. Use sceneOffset and sceneLimit to page through a long film; set prompts false for a compact status view.',
    { workId: id, sceneOffset: z.number().int().min(0).max(120).default(0), sceneLimit: z.number().int().min(1).max(20).default(8), prompts: z.boolean().default(true) }, true, async (input, options) => project(await read(input, options), input));
  add('work_create', 'Create a film', 'Create an empty film with FastH3 Omni on the default video environment (or the given one). Returns its workId and revision. Add cast and locations next.',
    { name: text(160), environmentId: id.optional(), logline: text(600).optional(), synopsis: text(12000).optional(), style: text(2000).optional(), language: text(40).optional(), width: z.number().int().min(256).max(2048).optional(), height: z.number().int().min(256).max(2048).optional() }, false, async (input, options) => {
      const environments = (await request({ path: '/api/comfy/environments' }, options))?.items || [];
      const chosen = input.environmentId ? environments.find(row => row.id === input.environmentId) : environments.find(row => row.defaultForNewWork) || environments.find(row => row.connection === 'connected') || environments[0];
      if (!chosen) throw fail(409, 'No video environment is registered. Prepare ComfyUI in AWIW first.');
      const catalog = await request({ path: `/api/comfy/environments/${encodeURIComponent(chosen.id)}/video/catalog` }, options), recipe = (catalog?.recipes || []).find(row => row.id === 'fasth3-omni');
      if (!recipe?.available) throw fail(409, recipe?.reason || 'FastH3 Omni is not ready in this environment. Prepare it in Model Hub first.');
      const work = await request({ method: 'POST', path: root + '/works', body: { name: input.name, environmentId: chosen.id, ...(chosen.executionBinding ? { executionBinding: chosen.executionBinding } : {}),
        settings: { ...recipe.defaults, recipeId: recipe.id, width: input.width ?? 1344, height: input.height ?? 768, fps: 24, output: { ...(recipe.defaults?.output || {}), format: 'mp4', folder: 'AWIW/Film' } },
        story: { logline: input.logline ?? '', synopsis: input.synopsis ?? '', style: input.style ?? '', ...(input.language ? { language: input.language } : {}) } } }, options);
      return brief(work); });
  add('update', 'Update film story and sound', 'Change the film name, logline, synopsis, visual look (style, English), spoken language, or sound settings. Only the fields you send change.',
    { workId: id, revision, name: text(160).optional(), logline: text(600).optional(), synopsis: text(12000).optional(), style: text(2000).optional(), language: text(40).optional(),
      dialogue: z.enum(['voice', 'native', 'narration']).optional(), ambience: z.boolean().optional(), narratorVoice: voice.nullable().optional(), musicVolumeDb: z.number().finite().min(-40).max(0).optional(), duckDb: z.number().finite().min(-30).max(0).optional() }, false, async (input, options) => {
      const work = await read(input, options), story = Object.fromEntries(['logline', 'synopsis', 'style', 'language'].filter(key => input[key] !== undefined).map(key => [key, input[key]]));
      const sound = { ...Object.fromEntries(['dialogue', 'ambience', 'musicVolumeDb', 'duckDb'].filter(key => input[key] !== undefined).map(key => [key, input[key]])), ...(input.narratorVoice !== undefined ? { narrator: input.narratorVoice } : {}) };
      return brief(await save(work, { ...(input.name !== undefined ? { name: input.name } : {}), ...(Object.keys(story).length ? { story } : {}), ...(Object.keys(sound).length ? { sound } : {}) }, options)); });
  add('cast_set', 'Set the film cast', 'Replace the whole cast. Each member is an existing Character (characterId) with approved pictures; up to three pictures are attached (views optional). Keep an existing member\'s id to keep shots that use it. Removing a member that shots still use is refused.',
    { workId: id, revision, cast: z.array(z.strictObject({ id: id.optional(), characterId: id, name: text(80).optional(), description: text(1200).optional(), views: z.array(z.enum(VIEWS)).min(1).max(3).optional(), voice: voice.nullable().optional() })).max(12) }, false, async (input, options) => {
      const work = await read(input, options), collection = await request({ path: '/api/character-studio/collection' }, options), items = collection?.state?.items || collection?.collection?.state?.items || [], cast = [];
      for (const row of input.cast) { const character = items.find(item => item?.id === row.characterId); if (!character) throw fail(404, `Character ${row.characterId} was not found. List characters with the Character tools.`);
        const previous = work.cast.find(item => item.id === row.id || item.characterId === row.characterId), approved = (row.views || VIEWS).map(view => ({ view, ...character.references?.[view] })).filter(item => item.approved === true && typeof item.assetId === 'string').slice(0, 3);
        if (!approved.length) throw fail(409, `${character.name || 'This character'} has no approved pictures for the requested views. Approve its references in Character first.`);
        const references = []; for (const item of approved) references.push(previous?.references.find(old => old.assetId === item.assetId) || { view: item.view, assetId: item.assetId, sourceId: await source(work.environmentId, item.assetId, options) });
        cast.push({ ...(row.id || previous?.id ? { id: row.id || previous.id } : {}), name: row.name || previous?.name || character.name || 'Character', description: row.description ?? previous?.description ?? '', characterId: row.characterId, references,
          voice: row.voice === undefined ? previous?.voice ?? null : row.voice }); }
      return brief(await save(work, { cast }, options)); });
  add('locations_set', 'Set the film locations', 'Replace the whole location list. Each location has a name, a short English description and optionally one picture (an image asset ID from Library). Keep an existing location\'s id to keep scenes that use it.',
    { workId: id, revision, locations: z.array(z.strictObject({ id: id.optional(), name: text(120), description: text(1200).optional(), imageAssetId: id.nullable().optional() })).max(40) }, false, async (input, options) => {
      const work = await read(input, options), locations = [];
      for (const row of input.locations) { const previous = work.locations.find(item => item.id === row.id);
        const references = row.imageAssetId === undefined ? previous?.references || [] : row.imageAssetId === null ? [] : previous?.references[0]?.assetId === row.imageAssetId ? previous.references : [{ assetId: row.imageAssetId, sourceId: await source(work.environmentId, row.imageAssetId, options) }];
        locations.push({ ...(row.id ? { id: row.id } : {}), name: row.name, description: row.description ?? previous?.description ?? '', references }); }
      return brief(await save(work, { locations }, options)); });
  add('scenes_write', 'Write film scenes', 'Write scenes with their shots. mode "append" adds the scenes after the existing ones (use it to write a long film a few scenes at a time); "update" replaces only the scenes you send, matched by id, and keeps the rest; "replace" replaces the whole film. A shot or scene without id is new. Returns the written page of scenes with their new ids.',
    { workId: id, revision, mode: z.enum(['append', 'update', 'replace']), scenes: z.array(scene).min(1).max(20) }, false, async (input, options) => {
      const work = await read(input, options), incoming = input.scenes.map(sceneInput);
      const fill = (row, previous) => ({ ...(previous || {}), ...row, shots: (row.shots ?? previous?.shots ?? []).map(item => ({ ...(previous?.shots.find(old => old.id === item.id) || {}), ...item })) });
      let scenes;
      if (input.mode === 'replace') scenes = incoming.map(row => fill(row, work.scenes.find(old => old.id === row.id)));
      else if (input.mode === 'append') { if (incoming.some(row => row.id && work.scenes.some(old => old.id === row.id))) throw fail(400, 'Appended scenes must be new. Use mode "update" to change an existing scene.'); scenes = [...work.scenes, ...incoming.map(row => fill(row))]; }
      else { const missing = incoming.find(row => !work.scenes.some(old => old.id === row.id)); if (missing) throw fail(400, 'Mode "update" changes existing scenes; every scene needs its current id. Use "append" for new scenes.');
        scenes = work.scenes.map(old => { const row = incoming.find(item => item.id === old.id); return row ? fill(row, old) : old; }); }
      const saved = await save(work, { scenes }, options), offset = input.mode === 'append' ? work.scenes.length : 0;
      return project(saved, { sceneOffset: offset, sceneLimit: 20, prompts: false }); });
  add('shots_update', 'Update film shots', 'Change only the named shots; every field you leave out stays as it is. Set line to null to remove a spoken line.',
    { workId: id, revision, shots: z.array(z.strictObject({ id, ...shotFields })).min(1).max(40) }, false, async (input, options) => {
      const work = await read(input, options), patches = new Map(input.shots.map(row => [row.id, row]));
      const scenes = work.scenes.map(row => ({ ...row, shots: row.shots.map(item => { const patch = patches.get(item.id); if (!patch) return item; patches.delete(item.id); return { ...item, ...patch }; }) }));
      if (patches.size) throw fail(404, `These shots are not in the film: ${[...patches.keys()].join(', ')}.`);
      return brief(await save(work, { scenes }, options)); });
  add('generate', 'Generate film shots', 'Start generating in the background: named shots, whole scenes, or everything still missing or edited. Spoken lines are recorded first. With retake true, named shots get a new take even if they are finished. With assemble true, the film is assembled and saved to Library when every shot is done. About one minute per shot.',
    { workId: id, revision, shotIds: z.array(id).min(1).max(96).optional(), sceneIds: z.array(id).min(1).max(40).optional(), retake: z.boolean().optional(), assemble: z.boolean().optional() }, false, async (input, options) => {
      await read(input, options); const { workId, ...body } = input; return brief(await request({ method: 'POST', path: route(workId) + '/generate', body }, options)); });
  add('take_select', 'Choose a shot take', 'Use another finished take of a shot in the film. Read candidateId values from awiw_film_work_get.', { workId: id, revision, shotId: id, candidateId: id }, false, async (input, options) => {
    await read(input, options); const { workId, ...body } = input; return brief(await request({ method: 'POST', path: route(workId) + '/take', body }, options)); });
  add('save', 'Assemble and save the film', 'Assemble every shot\'s chosen take with spoken lines and scene music into one film and save it to Library. Every shot needs a finished take. Runs in the background.', { workId: id, revision }, false, async (input, options) => {
    await read(input, options); return brief(await request({ method: 'POST', path: route(input.workId) + '/save', body: { revision: input.revision } }, options)); });
  add('stop', 'Stop film production', 'Stop the film\'s current generation or assembly. Finished shots are kept.', { workId: id }, false, async (input, options) => brief(await request({ method: 'POST', path: route(input.workId) + '/stop', body: {} }, options)));
  return tools;
}
