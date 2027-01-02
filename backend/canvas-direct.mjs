// Cards a person makes by hand on a canvas: what the card shows is what is made. The values are those of the Create screens and go
// to the same services; nothing is added, changed, chosen or made again that the card does not say.
import { join } from 'node:path';
import { isObject as plain } from './plain-values.mjs';
import { isEngineStuck } from './comfy-engine-state.mjs';
import { fail } from './app-error.mjs';
import { videoPresetSettings } from './model-presets.mjs';
import { cleanView, EDITOR, EDITORS, engineOf, fittingMaker, inputKey, kindOf, makerTrouble, MEND_KEEP, MOST_PICTURES, SONG_STRETCH, VIDEO_MAKERS, videoLength, videoSize, wordsSent, wornIn } from '../shared/canvas-direct.js';
import { planRepaint, planSong, planSound, planSpeech } from './canvas-direct-sound.mjs';
import { bareKey, captioned, joinWords, planJoin, makeJoin } from './canvas-direct-join.mjs';
import { probeClip } from './director-canvas-join.mjs';
import { personPictures, planBody, planFace } from './canvas-direct-person.mjs';
import { FACES } from '../shared/canvas-direct-person.js';
import { samplingProfileLoras } from '../shared/composer-video-sampling.js';
import { linesSaid } from '../shared/canvas-direct-sound.js';
import { captionLines, captionRow, captionsSaid, filmLyrics, lengthOf } from '../shared/canvas-direct-join.js';
import { enlargedSize, largerVideoSize } from '../shared/image-enlarge.js';
import { needsEnglish, spoken } from '../shared/spoken-lines.js';

/** The pictures of a card in the order they are sent: the one to change first, a person as a face and, when there is one, a build. */
export function pictureParts(inputs) {
  const parts = inputs.filter(row => ['base', 'ref', 'person'].includes(row.role)).flatMap(({ role, name, item, body }) => role === 'person'
    ? [{ as: 'person', name, item }, ...(body ? [{ as: 'body', name, item: body }] : [])] : [{ as: role, name, item }]);
  return [...parts.filter(part => part.as === 'base'), ...parts.filter(part => part.as !== 'base')];
}

/** What a picture card asks for, or why it cannot be made. Reads nothing and starts nothing. */
export function planPicture(card, inputs, seed) {
  const settings = card.settings || {}, parts = pictureParts(inputs), words = wordsSent({ kind: 'image', text: settings.prompt, care: card.care, own: card.ownCare, parts });
  if (!settings.prompt?.trim()) throw fail(409, 'Write what this card should make.', 'canvas_no_words');
  const kept = { ...settings, generation: { ...settings.generation, seed: card.lock && Number.isSafeInteger(settings.generation?.seed) ? settings.generation.seed : seed } };
  if (!parts.length) { const { editEngine: _engine, editSteps: _steps, resize: _resize, ...body } = kept; return { way: 'image', words, settings: kept, body: { ...body, prompt: words } }; }
  const engine = engineOf(settings), editor = EDITORS[engine];
  if (!editor) throw fail(409, 'Choose a model that changes pictures.', 'canvas_no_editor');
  if (parts.filter(part => part.as === 'base').length > 1) throw fail(409, 'Only one picture can be the one to change.', 'canvas_two_bases');
  if (parts.length > MOST_PICTURES) throw fail(409, `Up to ${MOST_PICTURES} pictures can go in; ${parts.length} are wired.`, 'canvas_many_pictures');
  // (LoRAs are taken only with one picture alone, and by FLUX.3.)
  const alone = parts.length === 1;
  if (settings.loras?.length && !(alone && editor.loras)) throw fail(409, 'LoRAs work only with FLUX.3 and one picture.', 'canvas_no_loras');
  return { way: 'edit', words, parts, english: needsEnglish(words), settings: { ...kept, editEngine: engine },
    body: { engine, operation: 'modify', seed: kept.generation.seed, steps: settings.editSteps || editor.steps, replacementPrompt: words, spoken: false, ...(editor.whole ? { generationMode: 'whole-image' } : {}),
      ...(alone && settings.loras?.length ? { loras: settings.loras } : {}), ...(editor.size && settings.resize ? { outputSize: { width: settings.width, height: settings.height } } : {}) } };
}

/** Starts a planned picture. `ports` are the app's own services; returns the job to wait for and what was really sent. */
export async function startPicture(plan, { generate, edit, english, source, whole }, env, binding = {}) {
  if (plan.way === 'image') { const job = await generate(env, { settings: plan.body, ...binding }); return { promptId: job?.prompt_id || job?.job?.promptId, sent: plan.words }; }
  const ids = []; for (const part of plan.parts) ids.push(await source(part.item));
  const [first, second, ...more] = ids, body = { ...plan.body, ...binding, sourceId: first, ...(second ? { referenceSourceId: second } : {}), ...(more.length ? { moreReferenceSourceIds: more } : {}) };
  // The editors read English: words with Korean in them are put into English first, and the card shows that English.
  const said = plan.english ? await english(env, { engine: body.engine, operation: 'modify', replacementPrompt: plan.words }) : null;
  const sent = said?.prepared?.replacementPrompt || plan.words;
  if (EDITORS[body.engine].whole) body.replacementPrompt = sent;
  // (The whole picture, to its very edges: a size and LoRAs are refused beside a softened one.)
  else { if (plan.mask) body.maskDataUrl = plan.mask; else Object.assign(body, { maskDataUrl: await whole(plan.parts[0].item), maskExpansion: 0, feather: 0 }); if (said) body.preparedId = said.preparedId; }
  const job = await edit(env, body); return { promptId: job?.job?.promptId, sent };
}

// --- videos ----------------------------------------------------------------------------------------------------------------
const NEEDED = { start: 'a picture or a video to begin on', motion: 'a video whose movement is followed', swap: 'a video whose person is replaced', person: 'a person or a picture of one' };
const REFUSED = { start: 'a first picture', from: 'a video to go on from', end: 'a last picture', person: 'a person', ref: 'pictures to take from', song: 'a song', speech: 'a voice', motion: 'a movement to follow', swap: 'a video to change' };
/** What a video card goes in with, in the order the words count it: the first picture, what is taken from, the people, and the sounds. */
function videoParts(inputs, { order, voiced }) {
  const as = role => inputs.filter(row => row.role === role), people = as('person');
  const said = people.map((row, who) => ({ ...row, tag: order.indexOf(who) + 1 })).filter(row => row.tag);
  return { pictures: [...as('start'), ...as('from')].map(row => ({ as: row.role, item: row.item })).concat(as('ref').map(row => ({ as: 'ref', name: row.name, item: row.item, worn: row.worn })),
      people.flatMap(row => [{ as: 'person', name: row.name, item: row.item }, ...(row.body ? [{ as: 'body', name: row.name, item: row.body }] : [])])),
    videos: as('motion').map(row => ({ as: 'motion', item: row.item, use: row.use })),
    // (A voice wired in is the voice of whoever speaks first, the next one of the next; else each one speaks with the voice kept with them.)
    sounds: as('speech').length ? as('speech').map((row, at) => ({ as: 'speech', name: people[order[at]]?.name || '', who: at + 1, item: row.item, use: row.use })) : voiced ? said.filter(row => row.voice).slice(0, 3).map(row => ({ as: 'speech', name: row.name, who: row.tag, item: row.voice })) : [] };
}
/** What a video card asks for, or why it cannot be made. `recipes` are the engine's ways, `preset` the saved model the card names.
 * Reads nothing and starts nothing. */
export function planVideo(card, inputs, seed, { recipes = [], preset = null } = {}) {
  const settings = card.settings || {}, roles = inputs.map(row => row.role), file = settings.modelName ? recipes.filter(row => row.models?.primary?.includes(settings.modelName)).map(row => row.id) : null;
  if (settings.videoModel && !preset) throw fail(409, 'The model chosen on this card no longer exists. Choose another.', 'canvas_model_gone');
  if (file && !file.length) throw fail(409, 'The model file chosen on this card is no longer in ComfyUI. Choose another.', 'canvas_model_gone');
  const allowed = preset?.recipes || file || (settings.recipeId ? [settings.recipeId] : undefined), maker = fittingMaker(roles, allowed) || (allowed || ['minimax-h3']).find(id => VIDEO_MAKERS[id]);
  if (!maker) throw fail(409, 'This model cannot be used on a canvas card.', 'canvas_model_gone');
  const trouble = makerTrouble(maker, roles);
  if (trouble) throw fail(409, trouble.why === 'many' ? `This model takes up to ${trouble.n} here.` : `This model ${trouble.why === 'refuses' ? 'does not take' : 'needs'} ${trouble.roles.map(role => (trouble.why === 'refuses' ? REFUSED : NEEDED)[role]).join(' and ')}.`, 'canvas_model_unfit');
  const people = inputs.filter(row => row.role === 'person'), voices = people.filter(row => row.voice).length, said = spoken(settings.prompt?.trim() || '', people.map(row => row.name)), { follow, seconds: span } = VIDEO_MAKERS[maker];
  const own = card.lock && Number.isSafeInteger(settings.seed) ? settings.seed : seed, parts = videoParts(inputs, { order: said.speakers, voiced: card.care?.includes('voice') });
  const all = [...parts.pictures, ...parts.videos, ...parts.sounds], omni = maker === 'fasth3-omni', opening = inputs.find(row => ['start', 'from'].includes(row.role)), song = inputs.find(row => row.role === 'song');
  const words = wordsSent({ kind: 'video', text: settings.prompt, care: card.care, own: card.ownCare, parts: omni ? all : [], roles, voices, maker, people: people.map(row => row.name) });
  // The shape is that of the picture it begins on unless another was asked for.
  const shaped = opening || follow && inputs.find(row => row.item.kind === 'image'), shape = !settings.resize && shaped?.size || [settings.width || 16, settings.height || 9], long = Math.max(settings.width || 1344, settings.height || 0);
  if (follow) {
    const video = inputs.find(row => ['motion', 'swap'].includes(row.role)), fps = video.fps || 24, [from, to] = video.use || [0, video.frames || 0], seconds = Math.round((to - from) / fps * 100) / 100;
    if (to && (seconds < span[0] - .05 || seconds > span[1] + .05)) throw fail(409, `This model makes ${span[0]} to ${span[1]} seconds, and ${seconds} of the video go in. Choose the stretch to use on the video's own card.`, 'canvas_length');
    const [width, height] = videoSize(shape, Math.min(long, 1120));
    return { way: 'motion', maker, words: maker === 'h3-swap' ? '' : words, settings: { ...settings, seed: own }, picture: inputs.find(row => row !== video), video,
      body: maker === 'h3-swap' ? { engine: 'swap', start: from / fps, seconds, options: { seed: own } } : { start: from / fps, seconds, width, height, quality: 'fast', prompt: words, options: { seed: own, sound: true } } };
  }
  if (!settings.prompt?.trim()) throw fail(409, 'Write what this card should make.', 'canvas_no_words');
  const recipe = recipes.find(row => row.id === maker); if (!recipe?.available || recipe.setupRequired) throw fail(409, recipe?.reason || recipe?.setupReason || 'The video model is not ready.', 'canvas_model_not_ready');
  const fps = recipe.defaults?.fps || 24, { frames, seconds } = videoLength(Math.min(settings.seconds || 5, song ? SONG_STRETCH : Infinity), recipe.limits.frames, fps), [width, height] = videoSize(shape, long);
  if (song && (settings.songAt || 0) + 2 > (song.seconds || Infinity)) throw fail(409, 'This stretch begins at the very end of the song.', 'canvas_song_end');
  const { min = 1, max = 0 } = recipe.limits?.steps || {}, quick = (recipe.samplingProfiles || []).find(row => row.id === settings.samplingProfileId && row.available !== false), saved = videoPresetSettings(preset || (file && { primary: settings.modelName, recipes: file }), recipe) || {};
  if (settings.samplingProfileId && !quick) throw fail(409, 'The quick way chosen on this card is not ready with this model.', 'canvas_model_unfit');
  const loras = (settings.loras || []).map(row => ({ phase: 'both', ...row }));
  return { way: 'video', maker, words, frames, fps, parts: all, opening, end: inputs.find(row => row.role === 'end'), song: song && { ...song, from: settings.songAt || 0, to: Math.min((settings.songAt || 0) + Math.min(frames / fps, 15), song.seconds || Infinity) }, size: [width, height],
    settings: { ...settings, seconds, seed: own },
    body: { ...recipe.defaults, ...saved, recipeId: maker, mode: omni ? 'reference' : opening ? 'image' : 'text', width, height, frames, fps, seed: own, prompt: words, ...(recipe.supportsNegativePrompt && settings.negativePrompt ? { negativePrompt: settings.negativePrompt } : {}),
      ...(quick ? { samplingProfileId: quick.id, steps: quick.steps } : min < max && settings.steps ? { steps: Math.min(max, Math.max(min, settings.steps)) } : {}), loras: quick ? samplingProfileLoras(recipe, loras, quick.id) : loras, ...(recipe.audio ? { generateAudio: Boolean(song) || settings.generateAudio !== false } : {}) } };
}
/** Hands the card's things to the video engine and says the whole of what it is asked. `source` hands over one of them. */
export async function videoBody(plan, source) {
  const body = { ...plan.body }, ids = async (rows, kind) => { const out = []; for (const row of rows) out.push(await source(kind, row.item, row)); return out; };
  if (body.mode === 'reference') {
    const of = (...as) => plan.parts.filter(part => as.includes(part.as));
    body.referenceSourceIds = await ids(of('start', 'from', 'ref', 'person', 'body'), 'picture'); body.referenceVideoSourceIds = await ids(of('motion'), 'video'); body.referenceAudioSourceIds = await ids(of('speech'), 'sound');
    if (plan.opening) body.guideSourceId = body.referenceSourceIds[0];
  } else if (plan.opening) { body.sourceId = await source('picture', plan.opening.item, { size: plan.size }); if (plan.end) body.lastSourceId = await source('picture', plan.end.item, { size: plan.size }); }
  if (plan.song) body.guideAudioSourceId = await source('song', plan.song.item, { from: plan.song.from, to: plan.song.to });
  return body;
}

// --- what a canvas keeps for such cards -----------------------------------------------------------------------------------
const text = (value, most) => typeof value === 'string' ? value.slice(0, most) : '';
const ID = /^[A-Za-z0-9_-]{1,160}$/;
// How softly a mended part runs into the picture around it, in pixels.
const MEND_EDGE = 16;
const TAKES = 200;
export const cleanUse = use => Array.isArray(use) && use.length === 2 && use.every(Number.isSafeInteger) && use[0] >= 0 && use[1] > use[0] ? [...use] : null;
/** What a join keeps on its wires: the stretch of a cut, how it is joined to the one before, whether it is silent; where a sound lies. */
export function cleanDirectWire(row) {
  const put = row.put, number = value => Number.isFinite(value) && value >= 0 && value < 36000;
  const view = cleanView(row.view);
  return { ...(view ? { view } : {}), ...(cleanUse(row.use) ? { use: cleanUse(row.use) } : {}), ...(['j', 'l'].includes(row.seam) ? { seam: row.seam } : {}), ...(row.mute === true ? { mute: true } : {}),
    ...(plain(put) && ID.test(put.id || '') && number(put.off) && number(put.len) && number(put.from) ? { put: { id: put.id, off: put.off, len: put.len, from: put.from } } : {}) };
}
/** The values of a card as the screen sent them, kept in the shape the Create screens use. */
export function cleanDirectNode(row, node) {
  if (plain(row.settings) && JSON.stringify(row.settings).length <= 300000) node.settings = structuredClone(row.settings);
  if (Array.isArray(row.care)) node.care = [...new Set(row.care.filter(id => ID.test(id)))].slice(0, 40);
  if (Array.isArray(row.ownCare)) node.ownCare = row.ownCare.map(line => text(line, 400)).filter(line => line.trim()).slice(0, 20);
  if (row.lock === true) node.lock = true;
  if (cleanUse(row.use)) node.use = cleanUse(row.use);
  // (An ordinary card's own fields say nothing here.)
  delete node.prompt; delete node.ratio;
  return node;
}
/** Everything the cards of a canvas have made: what each shows now and every other take in it. */
export const madeRows = board => [...Object.values(board.results || {}), ...Object.values(board.takes || {}).flat().flatMap(take => [take, ...Object.values(take.bodies || {})])].filter(Boolean);
export const chosenTake = (board, id) => (board.takes?.[id] || []).find(take => take.id === board.shown?.[id]) || null;
/** What the cards show now: the chosen take with the body that goes with it. While nothing is chosen, all there is to choose from. */
export const takesInUse = board => (board.nodes || []).flatMap(node => { const take = chosenTake(board, node.id); return (take ? [take, take.bodies?.[take.build]] : board.takes?.[node.id] || []).filter(Boolean).map(row => ({ node, row })); });
/** Every other take of the cards: what was tried and is not used. */
export const takesPassed = board => { const used = new Set(takesInUse(board).map(({ row }) => row));
  return (board.nodes || []).flatMap(node => (board.takes?.[node.id] || []).flatMap(take => [take, ...Object.values(take.bodies || {})]).filter(row => !used.has(row)).map(row => ({ node, row }))); };
/** The takes and bodies that were cleared away leave their cards. */
export function dropTakes(board, gone) { const used = new Set(takesInUse(board).map(({ row }) => row)), stays = row => used.has(row) || !gone(row);
  for (const [id, takes] of Object.entries(board.takes || {})) { board.takes[id] = takes.filter(stays);
    for (const take of board.takes[id]) if (take.bodies) { take.bodies = Object.fromEntries(Object.entries(take.bodies).filter(([, body]) => stays(body))); if (!Object.keys(take.bodies).length) delete take.bodies; } } }
const asResult = take => ({ status: 'done', kind: take.kind, ...(take.fileId ? { fileId: take.fileId } : { promptId: take.promptId, index: take.index }), ...(take.size ? { size: take.size } : {}), takeId: take.id, at: take.at });
/** The stretch of a video or a sound that is used, in frames; undefined: all of it. */
export const useOf = (board, card) => chosenTake(board, card.id)?.use || (board.takes?.[card.id]?.length ? undefined : card.use);

/** One moment of a video, or a part of it, as a picture. */
export const momentOf = (item, view, use, key) => ({ kind: 'image', frame: true, of: item, ...(view?.at !== undefined ? { at: view.at } : use ? { at: use[1] - 1 } : {}), ...(view?.box ? { box: view.box } : {}), key });

/** The ways that are MiniMax H3, whose notice is read first. */
const H3_MAKERS = new Set(['fasth3-omni', 'minimax-h3', 'h3-swap']);
const nothingYet = () => fail(409, 'A card wired into this one has nothing in it yet. Make or fill that card first.', 'canvas_input_empty');
/** The making of these cards. `on` is the canvas they stand on: its store, its files, its queue marks and the app's services. */
export function createDirectMaking(on) {
  /** What the wires bring, each with what is known of it: its size, and a video's frames. */
  async function inputsOf(board, card) {
    const rows = [], joins = kindOf(card) === 'join'; for (const wire of board.wires.filter(row => row.to === card.id)) {
      const from = board.nodes.find(node => node.id === wire.from), take = chosenTake(board, from.id), person = kindOf(from) === 'person' && personPictures(from, take), use = useOf(board, from), own = person && await on.ownVoice(from);
      const item = wire.role === 'voice' && person ? own : person ? person.item : on.media(board, from), row = { role: wire.role, name: from.title || '', from: from.id, key: item && inputKey(wire.role, item.key + (person?.body ? '+' + person.body.key : ''), joins ? undefined : use, wire.view), item, ...(from.kind === 'image' ? { worn: wornIn(take?.settings?.prompt) } : {}), ...(person ? { body: person.body, voice: own } : {}), ...(wire.role === 'voice' && kindOf(from) === 'voice' && take?.sent ? { said: take.sent } : {}) };
      // (A film is joined of what is there already; a video still to be made keeps its place.)
      if (!item) { if (joins) continue; if (wire.role === 'voice' && person) throw fail(409, 'This character has no voice of their own yet.', 'canvas_no_voice'); throw nothingYet(); }
      const facts = card.kind === 'image' ? {} : await on.facts(board, item);
      rows.push({ ...row, ...facts, ...(use ? { use } : {}), ...(joins ? { wire, made: Boolean(take?.promptId || take?.larger), lines: take?.kind === 'video' ? spoken(take.settings?.prompt || '').lines.map(line => line.line) : [], follows: take?.inputs?.find(input => input.role === 'from')?.from } : {}),
        // (A video goes on from one moment of another, and a picture is made from one: its last, unless the wire says which.)
        ...(wire.role === 'from' || card.kind === 'image' && item.kind === 'video' ? { item: momentOf(item, wire.view, use, row.key) } : {}) }); }
    return rows;
  }
  const PLAN = {
    image: async (board, card, inputs, seed) => planPicture(card, inputs, seed),
    song: async (board, card, inputs, seed) => planSong(card, seed), sound: async (board, card, inputs, seed) => planSound(card, seed), voice: async (board, card, inputs, seed) => planSpeech(card, inputs, seed),
    // (Enough videos are wired, but not made yet: said as that.)
    join: async (board, card, inputs) => { const clips = rows => rows.filter(row => row.role === 'clip').length; if (clips(inputs) < 2 && clips(board.wires.filter(wire => wire.to === card.id)) > 1) throw nothingYet(); return planJoin(card, inputs); },
    person: async (board, card, inputs, seed, at) => planFace(card, seed, at),
    video: async (board, card, inputs, seed) => planVideo(card, inputs, seed, { recipes: await on.videoRecipes(board.environmentId), preset: card.settings?.videoModel ? await on.videoPreset(card.settings.videoModel) : null }),
  };
  async function planned(board, id, seed, at = 0) {
    const card = board.nodes.find(node => node.id === id), plan = PLAN[kindOf(card)]; if (!plan) throw fail(409, 'This card cannot be made here yet.', 'canvas_not_yet');
    const inputs = await inputsOf(board, card); return { card, inputs, plan: await plan(board, card, inputs, seed, at) };
  }
  // (`from`: the card a take was newly made from, as it was asked for: Reminique remembers what came of it.)
  const keep = (board, id, take, from) => on.update(board.id, next => {
    if (!next.nodes.some(node => node.id === id)) return;
    next.takes = { ...next.takes, [id]: [...(next.takes?.[id] || []), take].slice(-TAKES) }; 
    // (Faces are to choose from: the card goes on showing the one chosen before, if there is one.)
    if (take.fresh) { if (!backToTake(next, id)) delete next.results[id]; return; } next.shown = { ...next.shown, [id]: take.id }; next.results[id] = asResult(take); }, from);

  /** Says at once why a card cannot be made, before it is put in line. */
  async function check(board, id, body) {
    if (body.build) { const take = chosenTake(board, id); if (!take) throw fail(409, 'Choose a face first.', 'canvas_nothing_made'); planBody(take, body.build, null, 0); return; }
    if (body.sing) { const take = chosenTake(board, id); if (take?.kind !== 'audio') throw fail(409, 'There is no song here yet.', 'canvas_nothing_made'); planRepaint(take, body.sing, 0); return; }
    if (body.enlarge && board.nodes.find(node => node.id === id).mode !== 'join') { if (chosenTake(board, id)?.larger === body.enlarge) throw fail(409, 'This is already that large.', 'large-enough'); const take = smaller(board, id), [width, height] = take?.size || [0, 0]; if (!['image', 'video'].includes(take?.kind)) throw fail(409, 'There is no picture or video here yet.', 'canvas_nothing_made');
      if (width && !(take.kind === 'image' ? enlargedSize : largerVideoSize)({ width, height }, body.enlarge)) throw fail(409, 'This is already that large.', 'large-enough'); if (take.kind === 'video') await on.largerReady(board, { width, height, fps: take.fps || 24, frames: take.frames || 1, target: body.enlarge }); return; }
    if (body.mend && chosenTake(board, id)?.kind !== 'image') throw fail(409, 'There is no picture here yet.', 'canvas_nothing_made'); if (body.mend) { if (!board.files?.[body.mend.fileId]) throw fail(409, 'Paint the part to change first.', 'canvas_no_paint'); planMend(board, id, body.mend, 0); return; }
    // (What goes into it may still be in the line before it: it is looked at again when its turn comes.)
    const before = board.wires.filter(wire => wire.to === id).map(wire => board.nodes.find(node => node.id === wire.from));
    if (before.some(card => on.making(board.id, card.id) && kindOf(card) !== 'person')) return;
    const { plan } = await planned(board, id, 0); if (body.enlarge) { const [cut] = plan.cuts, [width, height] = cut.size || [0, 0]; await on.largerReady(board, { width, height, fps: cut.fps, frames: Math.round(lengthOf(plan.cuts) * cut.fps), target: body.enlarge }); } if (H3_MAKERS.has(plan.maker)) on.assertNotice?.();
  }
  /** The painted part of what the card shows, changed by words of its own: a take beside the one it came from. */
  function planMend(board, id, { text: prompt }, seed) {
    const card = board.nodes.find(node => node.id === id), take = chosenTake(board, id), engine = EDITORS[card.settings?.editEngine]?.paint ? card.settings.editEngine : EDITOR;
    const plan = planPicture({ settings: { prompt: `${prompt}\n${MEND_KEEP}`, editEngine: engine } }, [{ role: 'base', name: '', item: on.media(board, card) }], seed);
    plan.body.feather = MEND_EDGE; return { ...plan, settings: take.settings, of: take.id };
  }
  /** Runs a plan to its end and says what came of it. */
  const RUN = {
    async picture(board, plan, job, signal) {
      const env = board.environmentId, { promptId, sent } = await startPicture(plan, { ...on.ports, source: item => on.source(board, item), whole: item => on.whole(board, item) }, env, on.binding(board));
      if (!ID.test(promptId || '')) throw fail(502, 'The picture could not be started.'); on.mark(job, promptId);
      const done = await on.finished(plan.way, env, promptId, signal), index = on.fileIndex(done, /\.(png|jpe?g|webp)$/i); if (index < 0) throw fail(409, 'The engine finished without a picture.');
      return { kind: 'image', promptId, index, size: await on.sizeOf(board, { promptId, index }), sent, way: plan.way };
    },
    async video(board, plan, job) {
      const body = await videoBody(plan, (kind, item, row) => on.videoSource(board, kind, item, row));
      return { kind: 'video', ...await on.video(board, body, plan, job), size: plan.size, frames: plan.frames, fps: plan.fps, sent: plan.words, maker: plan.maker };
    },
    // (A song cut off at the most it may take is the same song with more room, until it ends by itself: only while the card says so.)
    async song(board, plan, job) {
      let body = plan.body, made; for (let round = 0; ; round += 1) { made = await on.music(board, body, job, plan.of && chosenTake(board, job.nodeId)); const cut = body.recipeId === 'yue2' && made.seconds >= body.maxDuration - .5;
        if (!cut) break; if (!plan.longer || round > 1 || body.maxDuration >= 600) { made.note = 'cut'; break; } body = { ...body, maxDuration: Math.min(600, Math.ceil(body.maxDuration * 1.5)) }; }
      return { kind: 'audio', ...made, sent: plan.words, ...(plan.did ? { did: plan.did, of: plan.of } : {}) };
    },
    async join(board, plan, job) {
      // (The words of a song laid under the film are written where they are sung: it is measured for that, once.)
      const { captions } = plan.settings, song = captions && captions !== 'none' && plan.sounds.find(row => row.role === 'song'); if (song && on.songTimes) song.sung = (await on.songTimes(board.id, song.from, job.controller.signal))?.lines; const lyrics = filmLyrics(board, job.nodeId);
      // (With only its words changed, a film shown large keeps its picture: the words are written again on the one without them.)
      const shown = chosenTake(board, job.nodeId), target = job.enlarge || shown?.larger, key = target && bareKey(plan), had = target && (board.takes?.[job.nodeId] || []).findLast(take => take.bare?.key === key && take.larger === target && board.files[take.bare.fileId]), larger = had || job.enlarge;
      const { fileId, size, seconds, cuts, bare, said } = await on.film(board, job, async tools => makeJoin(plan, { ...tools, translated: on.translated, align: on.align,
        ...(larger ? { large: { target, had: had && { fileId: had.bare.fileId, size: had.bare.size, path: await tools.write({ kind: 'video', fileId: had.bare.fileId }, 'had.mp4') }, make: film => on.larger(board, { ...tools, ...film, target, share: value => { job.share = value < 1 ? value : undefined; } }) } } : {}) })), fps = plan.cuts[0].fps;
      if (said) { const was = JSON.stringify(plan.settings.captionRows || []); plan.settings = captionsSaid(plan.settings, said); await on.change(board.id, next => { const card = next.nodes.find(node => node.id === job.nodeId); if (card && JSON.stringify(card.settings?.captionRows || []) === was) card.settings = { ...card.settings, captionRows: plan.settings.captionRows, captionBy: plan.settings.captionBy }; }); }
      return { kind: 'video', fileId, size, seconds, fps, frames: Math.round(seconds * fps), cuts, ...(bare ? { larger: target, bare: { ...bare, fileId: bare.fileId || fileId }, ...(had ? { rewritten: true } : {}) } : {}), ...(lyrics ? { lyrics } : {}), wires: board.wires.filter(wire => wire.to === job.nodeId).map(({ id: _id, to: _to, ...wire }) => wire) };
    },
    sound: async (board, plan, job) => ({ kind: 'audio', ...await on.music(board, plan.body, job), sent: plan.words }),
    speech: async (board, plan, job) => ({ kind: 'audio', ...await on.speech(board, plan, job), sent: plan.words }),
    motion: async (board, plan, job) => ({ kind: 'video', ...await on.motion(board, plan, job), sent: plan.words, maker: plan.maker }),
  };
  /** Work of the engine. When ComfyUI is stuck it is started again, once, and the work is asked of it anew. */
  async function unstuck(board, job, work) {
    try { return await work(); } catch (error) { if (!isEngineStuck(error) || !on.startAgain || job.controller.signal.aborted) throw error;
      await on.doing(board.id, job.nodeId, 'again'); const { restarted } = await on.startAgain(board.environmentId); job.controller.signal.throwIfAborted(); if (!restarted) throw error; await on.doing(board.id, job.nodeId, ''); return work(); }
  }
  async function make(job) {
    const signal = job.controller.signal, person = kindOf(on.owned(job.boardId).nodes.find(node => node.id === job.nodeId)) === 'person', count = job.enlarge || job.mend || job.sing || job.build ? 1 : person ? FACES : Math.min(Math.max(job.count || 1, 1), 8);
    if (person && !job.build) await on.update(job.boardId, next => { for (const take of next.takes?.[job.nodeId] || []) delete take.fresh; });
    for (let at = 0; at < count; at += 1) {
      signal.throwIfAborted(); const board = on.owned(job.boardId), began = Date.now(), took = () => Math.round((Date.now() - began) / 1000), node = board.nodes.find(one => one.id === job.nodeId), { kind } = node, joins = kindOf(node) === 'join';
      await on.update(board.id, next => { next.results[job.nodeId] = { status: 'running', kind, startedAt: job.startedAt, ...(job.build ? { build: job.build } : {}), ...(job.enlarge ? { enlarge: job.enlarge } : {}), ...(count > 1 ? { at, of: count } : {}) }; });
      if (job.enlarge && !joins) { const { lines: _lines, ...from } = smaller(board, job.nodeId), { promptId, index: fileIndex, fileId: _fileId, ...rest } = from, now = from.kind === 'image' ? await unstuck(board, job, async () => { const { started, index } = await on.enlarged(board.id, { promptId, fileIndex }, job.enlarge, signal); return { promptId: started, index, size: await on.sizeOf(board, { promptId: started, index }) }; })
          : await unstuck(board, job, () => on.film(board, job, async tools => { const { width, height, fps, seconds } = await probeClip(tools.ffmpegPath, await tools.write(from, 'small.mp4'), { signal }); return on.larger(board, { ...tools, path: join(tools.work, 'small.mp4'), width, height, fps, frames: from.frames || Math.round(seconds * fps), target: job.enlarge, share: value => { job.share = value < 1 ? value : undefined; } }); }));
        await keep(board, job.nodeId, { ...rest, id: on.newId(), ...now, did: 'enlarge', larger: job.enlarge, of: from.id, at: on.now(), took: took() }); return; }
      if (job.build) { const take = chosenTake(board, job.nodeId), { item } = personPictures({}, take), { way: _way, ...body } = await unstuck(board, job, () => RUN.picture(board, planBody(take, job.build, item, on.seed()), job, signal));
        await on.update(board.id, next => { const row = next.takes?.[job.nodeId]?.find(one => one.id === take.id); if (row) { row.bodies = { ...row.bodies, [job.build]: body }; row.build = job.build; } if (!backToTake(next, job.nodeId)) delete next.results[job.nodeId]; }); return; }
      const mended = (job.mend || job.sing) && chosenTake(board, job.nodeId), { card, inputs, plan } = mended ? { card: mended, inputs: mended.inputs || [], plan: job.sing ? planRepaint(mended, job.sing, on.seed()) : planMend(board, job.nodeId, job.mend, on.seed()) } : await planned(board, job.nodeId, on.seed(), at);
      if (job.mend) plan.mask = await on.fileData(board, job.mend.fileId);
      const doing = what => on.doing(board.id, job.nodeId, what), told = await on.inEnglish(plan, signal, () => doing('words')); if (told !== plan) await doing('');
      const made = await unstuck(board, job, () => (RUN[plan.way] || RUN.picture)(board, told, job, signal));
      await keep(board, job.nodeId, { id: on.newId(), ...(told.note ? { note: told.note } : {}), ...made, ...(person ? { fresh: true } : {}), settings: plan.settings, care: card.care || [], ...(card.ownCare?.length ? { ownCare: card.ownCare } : {}),
        ...(job.mend ? { did: 'mend', of: plan.of } : {}), inputs: inputs.map(({ role, from, key }) => ({ role, from, key })), at: on.now(), took: took() }, mended ? undefined : { ...card, settings: plan.settings });
    }
  }
  /** Another take of a card shown again, the stretch of it that is used, or one put away. A take put away stays in the library as everything made does. */
  const choose = (board, body) => on.update(board.id, next => chooseTake(next, body, on.making));
  /** When each line of a finished song, or of what is said, is heard: measured once for a take, and kept with it. */
  async function times(board, id, signal) {
    const take = chosenTake(board, id), card = board.nodes.find(node => node.id === id); if (card && !take && kindOf(card) === 'song') { await on.songTimes(board.id, id, signal); return; } if (take?.kind !== 'audio' || take.lines) return;
    const song = kindOf(card) === 'song', lines = linesSaid(song ? take.settings.lyrics : take.settings.prompt, song); if (!lines.length) return;
    const found = await on.linesHeard(board, on.media(board, card), lines, song, signal);
    await on.update(board.id, next => { const row = next.takes?.[id]?.find(one => one.id === take.id); if (row) row.lines = found; });
  }
  /** The words of a film before it is joined: nothing is measured for them that takes the engine, so a song's lines stand once it was listened to. */
  /** What a card shows, as it was before it was made larger: twice as large and 4K are both made from that. */
  const smaller = (board, id) => { const shown = chosenTake(board, id); let take = shown; while (take?.larger && take.did === 'enlarge') { const { of } = take; take = board.takes[id].find(row => row.id === of); } return take || shown; };
  const wordsKnown = new Map();
  async function filmWords(board, id, signal) {
    let plan; try { ({ plan } = await planned(board, id, 0)); } catch (error) { if (['canvas_few_clips', 'canvas_input_empty'].includes(error.code)) return null; throw error; }
    if (plan.way !== 'join') return null; for (const sound of plan.sounds) { if (sound.role === 'song' && on.song(board, board.nodes.find(node => node.id === sound.from))) sound.sung = (await on.songTimes(board.id, sound.from, signal))?.lines; }
    const key = JSON.stringify([captioned(plan.settings), plan.title, plan.cuts.map(cut => [cut.from, cut.item.key, cut.a, cut.b, cut.wire.mute, cut.lines]), plan.sounds.map(sound => [sound.from, sound.item.key, sound.use, sound.wire.put, sound.sung])]);
    if (!wordsKnown.has(key)) { if (wordsKnown.size > 40) wordsKnown.delete(wordsKnown.keys().next().value); wordsKnown.set(key, on.workIn(board, ({ ffmpegPath, put }) => joinWords(plan, { ffmpegPath, write: put, align: on.align })).catch(error => { wordsKnown.delete(key); throw error; })); }
    signal?.throwIfAborted(); return wordsKnown.get(key);
  }
  /** The captions of a film as they stand on its card now; null when none are written in it. */
  async function captionsOf(board, id, signal) { const { settings } = board.nodes.find(node => node.id === id) || {}, words = captioned(settings) ? await filmWords(board, id, signal) : null; return words && { settings, zeros: words.zeros, lines: captionLines(words.lines, settings, words.zeros, words.whole) }; }
  /** What of them is not in the chosen language yet, in it. */
  async function translate(board, id, signal) { const now = await captionsOf(board, id, signal); return now && await on.translated(now.settings, now.lines, signal); }
  /** Lines changed by something other than the screen: by their number as captionsOf lists them, or new ones with their place. Then what waits is translated. */
  async function writeCaptions(board, id, edits = [], signal) {
    const now = await captionsOf(board, id, signal); if (!now) return; let { settings } = now; const lang = settings.captionLang || '', { cuts } = (await planned(board, id, 0)).plan;
    for (const { n, text, from, to, remove } of edits) {
      const line = now.lines[n - 1], words = typeof text === 'string' && text.trim() ? { words: { [lang]: text.trim().slice(0, 400) } } : {}, placed = Number.isFinite(from) || Number.isFinite(to); if (n !== undefined && !line) throw fail(409, `There is no caption line ${n}.`);
      const start = Number.isFinite(from) ? Math.max(0, from) : line?.from ?? 0, end = Number.isFinite(to) ? to : start + (line ? line.to - line.from : 2), put = placed ? { from: start, to: Math.max(start + .3, end) } : {}; if (!line && (!words.words || !placed)) throw fail(409, 'A new caption line has "text", "from" and "to".');
      const cut = cuts.findLast(row => row.at <= start) || cuts[0]; settings = { ...settings, captionRows: captionRow(settings, line || { card: cut.from, nth: on.newId(), said: '' }, { ...words, ...put, ...(remove === true ? { gone: true } : {}) }, now.zeros) };
    }
    const words = await filmWords(board, id, signal), said = await on.translated(settings, captionLines(words.lines, settings, words.zeros, words.whole), signal); if (said) settings = captionsSaid(settings, said);
    if (settings !== now.settings) await on.change(board.id, next => { const card = next.nodes.find(node => node.id === id); if (card) card.settings = { ...card.settings, captionRows: settings.captionRows, ...(settings.captionBy ? { captionBy: settings.captionBy } : {}) }; });
  }
  return { check, make, choose, times, filmWords, captionsOf, translate, writeCaptions };
}
/** Shows another take of a card, or its build; keeps the stretch of it that is used; or puts one away. */
export function chooseTake(next, body, making) {
  const rows = next.takes?.[body.nodeId] || [], take = rows.find(row => row.id === body.takeId); if (!take) throw fail(404, 'This take was not found.');
  if (body.build !== undefined) { if (body.build && !take.bodies?.[body.build]) throw fail(409, 'This build was not made yet.'); if (body.build) take.build = body.build; else delete take.build; return; }
  if (body.use !== undefined) { const use = cleanUse(body.use); if (use) take.use = use; else delete take.use; return; }
  if (body.remove !== true) { for (const row of rows) delete row.fresh; next.shown = { ...next.shown }; next.shown[body.nodeId] = take.id; if (!making(next.id, body.nodeId)) next.results[body.nodeId] = asResult(take); return; }
  const left = rows.filter(row => row !== take); next.takes[body.nodeId] = left; if (next.shown[body.nodeId] !== take.id) return;
  const now = left.at(-1); if (now) { next.shown[body.nodeId] = now.id; next.results[body.nodeId] = asResult(now); } else { delete next.shown[body.nodeId]; delete next.results[body.nodeId]; }
}
/** After a stop or a failure a card shows what it held before. */
export function backToTake(board, id) { const take = chosenTake(board, id); if (take) board.results[id] = asResult(take); return Boolean(take); }
/** What belongs to cards that are gone goes with them; a copied card holds what its original made. */
export function keepTakes(board, kept, copies = {}) {
  for (const [to, from] of Object.entries(copies)) if (kept.has(to) && board.takes?.[from] && !board.takes[to]) { board.takes[to] = structuredClone(board.takes[from]); board.shown[to] = board.shown[from]; }
  for (const map of [board.takes, board.shown]) for (const id of Object.keys(map || {})) if (!kept.has(id)) delete map[id];
}
