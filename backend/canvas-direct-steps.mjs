// The steps an AI takes on a canvas whose cards are made by hand: the same cards, values, wires and ticks a person's hand puts there,
// and what the canvas looks like in words. Taken by the canvas's own AI and by the MCP tools alike.
import { isObject as plain } from './plain-values.mjs';
import { cleanUse } from './canvas-direct.mjs';
import { beforeLarger, CARE, changeRole, cleanView, DIRECT_ROLES, inputKey, kindOf, LEAST_VIEW, rolesFor, wireRole } from '../shared/canvas-direct.js';
import { CAPTIONS } from '../shared/canvas-direct-join.js';
import { CAPTION_LOOKS } from '../shared/caption-looks.js';
import { SONG_MODELS, SPEECH } from '../shared/canvas-direct-sound.js';
import { placeCards, untouched } from './canvas-placing.mjs';
import { songOn } from './canvas-layout.mjs';
import { choiceSettings, CLOSER_WORDS, DIRECT_KINDS, LONG, MOST_LORAS, shapeOf, SHAPES, sizeFor, startingCard } from '../shared/canvas-direct-start.js';
import { findChoice } from '../shared/model-choice.js';

const ID = /^[A-Za-z0-9_-]{1,160}$/, WIDTH = { image: 320, video: 360, audio: 320, character: 300 };
const words = most => value => typeof value === 'string' ? value.slice(0, most) : undefined, one = list => value => list.includes(String(value)) ? String(value) : undefined, yes = value => typeof value === 'boolean' ? value : undefined;
const number = (least, most, round = true) => value => Number.isFinite(value) ? Math.min(most, Math.max(least, round ? Math.round(value) : value)) : undefined;
const loras = value => Array.isArray(value) ? value.filter(row => typeof row?.name === 'string' && row.name).slice(0, MOST_LORAS).map(row => { const strength = number(-4, 4, false)(row.strength) ?? 1; return { name: row.name, strengthModel: strength, strengthClip: strength }; }) : undefined;
/** What can be set on each kind of card, by the names its settings have; a value that does not fit is told back, not kept. */
const VALUES = {
  image: { prompt: words(20000), negativePrompt: words(8000), loras, resize: yes, editSteps: number(1, 100) },
  video: { prompt: words(20000), negativePrompt: words(8000), loras, resize: yes, seconds: number(1, 60, false), steps: number(1, 100), songAt: number(0, 3600, false), generateAudio: yes },
  song: { prompt: words(8000), lyrics: words(20000), seconds: number(...SONG_MODELS.all[SONG_MODELS.usual].seconds), steps: number(1, 200), whenCut: one(['keep']) },
  voice: { prompt: words(3000), direction: words(SPEECH.directed), modelId: words(130), lora: words(160), voiceId: value => ID.test(value || '') ? value : undefined },
  sound: { prompt: words(4000), seconds: number(1, 120), steps: number(1, 100) },
  person: { prompt: words(4000) },
  join: { captions: one(CAPTIONS), captionAt: number(.05, .95, false), captionLang: value => typeof value === 'string' ? value.trim().slice(0, 40) : undefined, captionLook: one(Object.keys(CAPTION_LOOKS)), titled: yes, fade: yes, levels: (value, idOf) => plain(value) ? Object.fromEntries(Object.entries(value).filter(([, level]) => Number.isFinite(level)).map(([id, level]) => [id === 'own' ? id : idOf(id), Math.min(100, Math.max(0, Math.round(level)))])) : undefined },
};
const FAMILIES = { image: 'image', person: 'image', video: 'video', song: 'music', sound: 'music' };

/** Puts values on a card; returns the names of those it did not take. */
function setValues(card, values, choice, idOf, edits) {
  const kind = kindOf(card), rules = VALUES[kind], refused = [], { model, shape, long, seed, steps, cfg, ...rest } = values; card.settings = { ...card.settings };
  const put = (key, value) => { if (value === undefined || value === null) delete card.settings[key]; else card.settings[key] = value; };
  if (choice) for (const [key, value] of Object.entries(choiceSettings(choice.kind, choice.row, { settings: card.settings }))) put(key, value);
  // (A picture's steps and guidance stand with its sampler; a changed picture has steps of its own.)
  const drawn = (key, value) => { if (value !== undefined) card.settings.generation = { ...card.settings.generation, [key]: value === null ? undefined : number(key === 'cfg' ? 0 : 1, 1000, key !== 'cfg')(value) }; };
  if (kind === 'image' && !edits && choice?.kind !== 'edit') { drawn('steps', steps); drawn('cfg', cfg); }
  else { if (cfg !== undefined) refused.push('cfg'); if (steps !== undefined) rest[kind === 'image' ? 'editSteps' : 'steps'] = steps; }
  if (shape !== undefined || long !== undefined) {
    if (!['image', 'video'].includes(kind) || shape !== undefined && !SHAPES[shape]) refused.push('shape');
    else Object.assign(card.settings, sizeFor(kind, shape || shapeOf(card.settings), number(512, 2048)(long) ?? Math.max(card.settings.width || LONG, card.settings.height || 0)));
  }
  if (seed === null) delete card.lock;
  else if (seed !== undefined) { if (!Number.isSafeInteger(seed) || seed < 0 || kind === 'join' || kind === 'person') refused.push('seed'); else { card.lock = true; if (kind === 'image') card.settings.generation = { ...card.settings.generation, seed }; else card.settings.seed = seed; } }
  for (const [key, value] of Object.entries(rest)) { if (value === null && rules[key]) { put(key, null); continue; } const kept = rules[key]?.(value, idOf); if (kept === undefined) refused.push(key); else put(key, kept); }
  // (Put at one of the three places, captions leave where a hand had them.)
  if (rest.captions !== undefined && rest.captionAt === undefined) delete card.settings.captionAt;
  return refused;
}
/** Ticks and unticks what is minded, and takes the person's or the AI's own sentences. */
function setCare(card, { tick, untick, own }) {
  const all = (CARE[kindOf(card)] || []).map(row => row.id), wanted = list => Array.isArray(list) ? list.filter(id => all.includes(id)) : [], refused = [...tick || [], ...untick || []].filter(id => !all.includes(id));
  card.care = [...new Set([...card.care || [], ...wanted(tick)])].filter(id => !wanted(untick).includes(id));
  if (Array.isArray(own)) card.ownCare = own.filter(line => typeof line === 'string' && line.trim()).map(line => line.trim().slice(0, 400)).slice(0, 20);
  return refused.map(id => 'tick ' + id);
}

/** What the steps need to know before they are taken: the models they name, and how many frames a second of a card is. */
export async function readSteps(board, ops, { choices, fps, step }) {
  const known = new Map(ops.filter(op => op.op === 'add' && op.ref).map(op => [op.ref, op.kind])), found = { models: new Map(), fps: new Map() };
  const kindAt = id => known.get(id) || (row => row && kindOf(row))(board.nodes.find(row => row.id === id));
  for (const [index, op] of ops.entries()) {
    const model = plain(op.values) ? op.values.model : undefined, kind = FAMILIES[op.op === 'add' ? op.kind : kindAt(op.id)];
    if (model !== undefined && model !== null) {
      if (!kind) throw step(index, 'no model is chosen for such a card this way (a voice card has "modelId").');
      const names = kind === 'image' ? ['image', 'edit'] : [kind]; let row = null, from = '';
      for (const name of names) if (!row) { row = findChoice(await choices(name), model); from = name; }
      if (!row) throw step(index, `no model "${String(model).slice(0, 200)}" is in the list of models.`); if (row.why) throw step(index, `the model "${row.name}" cannot be used: ${row.reason || row.why}.`);
      found.models.set(index, { kind: from, row });
    }
    for (const id of [(op.use !== undefined || op.view) && (op.op === 'wire' ? op.from : op.id), ...(op.op === 'add' && Array.isArray(op.from) ? op.from : []).map(item => (item?.use || item?.view) && item.card)]) if (id && !found.fps.has(id)) found.fps.set(id, await fps(id));
  }
  return found;
}

/** Takes the steps on the board. `on` is the canvas: what a card shows, where there is room, what is being made. */
export function putSteps(next, ops, known, { step, newId, at = null, choose, making, asset, person }) {
  const refs = {}, added = [], ignored = [], near = new Map();
  const idOf = key => typeof key === 'string' ? refs[key] || key : '', of = (index, key) => { const card = next.nodes.find(node => node.id === idOf(key)); if (!card) throw step(index, `there is no card "${key}".`); return card; };
  const holds = card => Boolean(card.fileId || card.assetId || card.characterId), told = (card, keys) => { if (keys.length) ignored.push({ id: card.id, title: card.title || kindOf(card), keys, why: 'not something this card takes' }); };
  const frames = (key, use) => { const fps = known.fps.get(key) || 24; return cleanUse(Array.isArray(use) ? use.map(value => Math.round(value * fps)) : null); };
  const reaches = (from, to) => { const seen = new Set(), open = [from]; for (const id of open) { if (id === to) return true; if (seen.has(id)) continue; seen.add(id); open.push(...next.wires.filter(wire => wire.from === id).map(wire => wire.to)); } return false; };
  /** Wires one card into another, or changes what a wire that is there is for and how it is used. */
  function wire(index, from, to, op = {}) {
    let line = next.wires.find(one => one.from === from.id && one.to === to.id); const can = rolesFor(from, to), { as } = op;
    if (as !== undefined && !can.includes(as)) throw step(index, can.length ? `a ${kindOf(from)} card goes into a ${kindOf(to)} card as ${can.join(' or ')}, not as "${as}".` : `a ${kindOf(from)} card cannot go into a ${kindOf(to)} card.`);
    if (!line) {
      if (from === to || reaches(to.id, from.id)) throw step(index, 'a card cannot be made from itself.'); if (holds(to)) throw step(index, 'a card that only holds a file, a library item or a character takes nothing in.');
      line = { id: newId(), from: from.id, to: to.id }; line.role = wireRole({ ...line, role: as }, from, to, next.wires); if (!line.role) throw step(index, can.length ? `the place a ${kindOf(from)} card can take there is already taken.` : `a ${kindOf(from)} card cannot go into a ${kindOf(to)} card.`);
      next.wires.push(line);
    }
    if (as && line.role !== as) changeRole(next.wires, line, as, id => next.nodes.find(node => node.id === id));
    if (op.use !== undefined) { const use = op.use === null ? null : frames(op.from, op.use); if (op.use && !use) throw step(index, '"use" is [from, to] in seconds.'); if (use) line.use = use; else delete line.use; }
    if (op.view !== undefined) { const { at, box } = op.view || {}, view = op.view && cleanView({ box, ...(at === undefined ? {} : { at: Math.round(Number(at) * (known.fps.get(op.from) || 24)) }) });
      if (op.view && (!['from', 'base', 'ref', 'clip'].includes(line.role) || !['video', 'join'].includes(kindOf(from)))) throw step(index, '"view" is a moment of a video that goes into a picture or that another video goes on from, or the part of a cut that a film shows.'); if (view && line.role === 'clip' && (view.at !== undefined || view.box && view.box[2] !== view.box[3])) throw step(index, 'a cut of a film takes only "box", as wide as it is high in parts of the picture, so that it keeps its shape.'); if (view?.box && line.role === 'from') throw step(index, 'a part of a moment goes into a picture card first (as base); the new video then starts from that picture.'); if (view) line.view = view; else delete line.view; }
    if (op.seam !== undefined) { if (['j', 'l'].includes(op.seam)) line.seam = op.seam; else delete line.seam; } if (op.mute !== undefined) { if (op.mute === true) line.mute = true; else delete line.mute; }
    if (op.place !== undefined) { if (op.place === null) delete line.put; else { const cut = plain(op.place) && next.wires.find(one => one.to === to.id && one.role === 'clip' && one.from === idOf(op.place.cut)); if (!cut) throw step(index, '"place" names a cut of the same film ("cut"), with "after" and "seconds".'); line.put = { id: cut.from, off: Math.max(0, Number(op.place.after) || 0), len: Math.max(.5, Number(op.place.seconds) || 5), from: Math.max(0, Number(op.place.from) || 0) }; } }
  }
  /** The new cards are put in their places once all is wired: a card stands by what it is made from. */
  const unplaced = [], place = () => { const ids = unplaced.splice(0).filter(id => next.nodes.some(card => card.id === id)); if (ids.length) placeCards(next, ids, { at, near }); };
  function add(index, op) {
    const { kind, mode } = DIRECT_KINDS[op.kind] || {}; if (!kind) throw step(index, `choose ${Object.keys(DIRECT_KINDS).join(', ')}.`);
    const card = { id: newId(), kind, title: String(op.title || '').slice(0, 120), x: 0, y: 0, w: WIDTH[kind] }, values = plain(op.values) ? op.values : {};
    if (op.characterId) { const who = op.kind === 'person' && person(op); if (!who) throw step(index, 'this character was not found or has no approved pictures.'); Object.assign(card, { characterId: op.characterId, pictures: who.pictures }); card.title ||= who.name; }
    else if (op.assetId || op.fileId) { const held = !['person', 'join'].includes(op.kind) && asset(index, op); if (!held) throw step(index, 'this item cannot be put on such a card.'); Object.assign(card, held, mode ? { mode } : {}); }
    else Object.assign(card, startingCard(op.kind)), told(card, [...setValues(card, values, known.models.get(index), idOf, Boolean(op.from?.length)), ...setCare(card, op)]);
    const from = (Array.isArray(op.from) ? op.from : op.from ? [op.from] : []).map(item => typeof item === 'string' ? { card: item } : item), sources = from.map(item => of(index, item?.card)); if (!sources.length && op.near) near.set(card.id, of(index, op.near).id);
    next.nodes.push(card); added.push(card.id); unplaced.push(card.id); if (op.ref) refs[op.ref] = card.id;
    for (const [at, item] of from.entries()) wire(index, sources[at], card, { ...item, from: item.card });
    // (A shape asked for by name holds against the picture it is made from.)
    if (values.shape && next.wires.some(one => one.to === card.id) && ['image', 'video'].includes(op.kind)) card.settings.resize = true;
  }
  function set(index, op) {
    const card = of(index, op.id); if (making(card.id)) throw step(index, `"${card.title || kindOf(card)}" is being made; change it when it is done.`);
    if (typeof op.title === 'string') card.title = op.title.slice(0, 120);
    if (op.use !== undefined) { const use = op.use === null ? null : frames(op.id, op.use); if (op.use && !use) throw step(index, '"use" is [from, to] in seconds.'); const take = (next.takes?.[card.id] || []).find(one => one.id === next.shown?.[card.id]) || card; if (use) take.use = use; else delete take.use; }
    if (plain(op.values) || op.tick || op.untick || op.own) { const fixes = kindOf(card) === 'song' && plain(op.values) && Object.keys(op.values).join() === 'lyrics' && !op.tick && !op.untick && !op.own; if (holds(card) && !fixes) throw step(index, `a card that only holds something has nothing to set${kindOf(card) === 'song' ? ' but "lyrics"' : ''}.`); told(card, [...setValues(card, op.values || {}, known.models.get(index), idOf, next.wires.some(one => one.to === card.id)), ...setCare(card, op)]); if (op.values?.shape && next.wires.some(one => one.to === card.id)) card.settings.resize = true; }
  }
  const STEPS = {
    add, set, wire: (index, op) => wire(index, of(index, op.from), of(index, op.to), op),
    unwire: (index, op) => { const from = of(index, op.from), to = of(index, op.to); next.wires = next.wires.filter(one => one.from !== from.id || one.to !== to.id); },
    /** The cuts of a film in another order; those not named keep theirs, after them. */
    order: (index, op) => { const film = of(index, op.id), named = (Array.isArray(op.cuts) ? op.cuts : []).map(key => of(index, key).id), mine = next.wires.filter(one => one.to === film.id && one.role === 'clip'); if (!mine.length) throw step(index, 'this card joins no videos.');
      const place = one => { const at = named.indexOf(one.from); return at < 0 ? named.length : at; }, sorted = [...mine].sort((a, b) => place(a) - place(b)); let at = 0; next.wires = next.wires.map(one => mine.includes(one) ? sorted[at++] : one); },
    remove: (index, op) => { const card = of(index, op.id); if (making(card.id)) throw step(index, 'this card is being made; stop it first.'); next.nodes = next.nodes.filter(one => one !== card); next.wires = next.wires.filter(one => one.from !== card.id && one.to !== card.id); for (const group of next.groups || []) group.nodeIds = group.nodeIds.filter(id => id !== card.id); },
    take: (index, op) => { const card = of(index, op.id); try { choose(next, { nodeId: card.id, takeId: op.take }); } catch (error) { throw step(index, error.message); } },
    group: (index, op) => { const nodeIds = (Array.isArray(op.ids) ? op.ids : []).map(key => of(index, key).id); if (!nodeIds.length) throw step(index, 'a group holds at least one card.'); next.groups = [...(next.groups || []).filter(one => one.name !== op.name || !op.name), { id: newId(), name: String(op.name || '').slice(0, 120), nodeIds }]; },
    /** Puts cards in order anew: those named, or all that still stand where they were put. (What a hand has moved stays.) */
    arrange: (index, op) => { place(); const ids = Array.isArray(op.ids) ? op.ids.map(key => of(index, key).id) : next.nodes.filter(untouched).map(card => card.id), cards = next.nodes.filter(card => ids.includes(card.id)); if (cards.length) placeCards(next, ids, { at: { x: Math.min(...cards.map(card => card.x)), y: Math.min(...cards.map(card => card.y)) } }); },
  };
  for (const [index, op] of ops.entries()) { if (!Object.hasOwn(STEPS, op?.op || '')) throw step(index, `use ${Object.keys(STEPS).join(', ')}.`); STEPS[op.op](index, op); }
  place(); return { refs, added, ignored };
}

/** The canvas in words: what each card is, holds and shows, and what goes into it and as what. */
/** How long a take is: a joined film and a sound say it in seconds, a video by its frames. */
export const takeSeconds = take => take?.seconds || (take?.frames ? Math.round(take.frames / (take.fps || 24) * 100) / 100 : 0);
/** What a film is cut to, besides the lines: where the bars begin, how loud it is, which part is which. */
const songShape = song => song ? { ...(song.bpm ? { bpm: song.bpm } : {}), ...(song.bars?.length ? { bars: song.bars.map(at => Math.round(at * 10) / 10) } : {}), ...(song.energy?.length ? { loudness: song.energy.map(row => [row.from, row.to, row.level]) } : {}), ...(song.parts?.length ? { parts: song.parts } : {}) } : {};
export function describeDirect(board, { now = null, waiting = [], captions = new Map() } = {}) {
  const seconds = (use, take) => use.map(value => Math.round(value / (take?.fps || 24) * 100) / 100);
  return { boardId: board.id, name: board.name, layoutRevision: board.layoutRevision, cardsMadeByHand: true, making: { now, waiting },
    cards: board.nodes.map(card => {
      const kind = kindOf(card), song = songOn(board, card), takes = board.takes?.[card.id] || [], shown = takes.find(row => row.id === board.shown?.[card.id]), result = board.results?.[card.id], { width, height, generation, loras: rows, captionRows: _rows, captionBy: _by, ...settings } = card.settings || {}, faces = takes.filter(row => row.fresh), wires = board.wires.filter(wire => wire.to === card.id);
      const old = shown?.inputs && wires.some(wire => { const from = board.takes?.[wire.from]?.find(row => row.id === board.shown?.[wire.from]), was = shown.inputs.find(row => row.from === wire.from); return !was || from && ![from, kind === 'join' ? null : beforeLarger(board.takes[wire.from], from)].some(take => take && String(was.key).startsWith(inputKey(wire.role, take.fileId || `${take.promptId}:${take.index}`))); });
      return { id: card.id, kind, ...(card.title ? { title: card.title } : {}), ...(card.assetId ? { libraryItem: card.assetId } : card.fileId ? { file: true } : card.characterId ? { characterId: card.characterId } : { values: { ...settings, ...(width ? { shape: shapeOf(card.settings), size: [width, height] } : {}), ...(generation?.steps ? { steps: generation.steps } : {}), ...(generation?.cfg !== undefined ? { cfg: generation.cfg } : {}), ...(rows?.length ? { loras: rows.map(row => ({ name: row.name, strength: row.strengthModel })) } : {}) },
          ...(card.care?.length ? { ticked: card.care } : {}), ...(card.ownCare?.length ? { own: card.ownCare } : {}), ...(card.lock ? { seedHeld: true } : {}) }),
        ...(card.settings?.lyrics && !card.characterId && (card.assetId || card.fileId) && !song?.lines?.length ? { lyrics: card.settings.lyrics } : {}), ...songShape(song),
        ...(song?.lines?.length ? { lines: song.lines.map(row => [row.from, row.to, row.text, ...(row.about ? ['about'] : [])]) } : {}),
        ...(captions.get(card.id)?.length ? { captionLines: captions.get(card.id).map(({ from, to, text, said }, at) => [at + 1, Math.round(from * 10) / 10, Math.round(to * 10) / 10, text, ...(said && said !== text ? [said] : [])]) } : {}), ...(wires.length ? { from: wires.map(wire => ({ card: wire.from, as: wire.role, ...(wire.use ? { use: seconds(wire.use) } : {}), ...(wire.view ? { view: { ...(wire.view.at === undefined ? {} : { at: seconds([wire.view.at], board.takes?.[wire.from]?.find(row => row.id === board.shown?.[wire.from]))[0] }), ...(wire.view.box ? { box: wire.view.box } : {}) } } : {}), ...(wire.seam ? { seam: wire.seam } : {}), ...(wire.mute ? { mute: true } : {}), ...(wire.put ? { place: { cut: wire.put.id, after: wire.put.off, seconds: wire.put.len, from: wire.put.from } } : {}) })) } : {}),
        state: card.assetId || card.fileId || card.characterId ? 'holds' : result?.status === 'done' ? 'made' : result?.status || (faces.length ? 'faces to choose from: the person chooses one' : 'empty'), ...(result?.error ? { error: result.error } : {}),
        ...(faces.length ? { faces: faces.map(row => row.id) } : {}), ...(shown ? { shows: shown.id, ...(takeSeconds(shown) ? { seconds: takeSeconds(shown) } : {}), ...(shown.use ? { use: seconds(shown.use, shown) } : {}), ...(shown.build ? { build: shown.build } : {}), ...(shown.larger ? { enlarged: shown.larger } : {}), ...(old ? { madeFromOlder: true } : {}) } : {}), ...(takes.length > 1 && !faces.length ? { takes: takes.map(row => row.id) } : {}) }; }),
    ...(board.groups?.length ? { groups: board.groups.map(group => ({ name: group.name, cardIds: group.nodeIds })) } : {}) };
}

const goesIn = Object.entries(DIRECT_ROLES).map(([to, from]) => `${to} takes ${Object.entries(from).map(([kind, roles]) => `${kind} (as ${roles.join(', ')})`).join('; ')}`).join('. ');
const ticks = kind => CARE[kind].map(row => `${row.id}${row.on ? '*' : ''}${row.say ? `: "${row.say}"` : ''}`).join(' | ');
/** How such a canvas works, for whoever takes steps on it. */
export const DIRECT_GUIDE = [
  'On this canvas a card is what the person set on it: everything that is sent stands on the card, nothing is added, retaken or chosen behind it. Kinds: image, video, song, voice (words said aloud), sound (an effect or the air of a place), person (a face made for a scene, or one of the Characters), join (videos put together into one film). Making a card again adds a take to the same card; the last one shows, and "take" shows another. Nothing made is lost.',
  `What a wire is for ("as"): ${goesIn}. base = the picture that is changed; ref = something to take from (clothes, a thing, a place); start / end = the first and last picture; from = goes on from where that video ends; motion = its movement is followed; swap = the person in that video is replaced; speech = the voice of whoever speaks, taken from a voice or from another video (only how it sounds, never its words); clip = a cut of the film; bed = lies under it. The model is chosen from what goes in, unless one is set: a first picture, people, things or a voice → FastH3 Omni (up to 9 pictures and 3 sounds); words alone or a last picture → MiniMax H3, much slower; a movement → SCAIL-2; a person replaced → H3 swap. A picture takes up to 4 pictures; a size and LoRAs only while at most one goes in.`,
  'Words. Picture and video words are concrete visual English: who, where, what happens, framing. What is said in a video stands in quotes in the language it is spoken: He says in Korean: "…". (Words written in another language are put into English on their way; the quoted lines stay.) That is all a video needs to speak: how it sounds is directed there too ("in a low, calm voice"). Wire a voice in only to keep the same voice over several videos, for instance the first of them into the next ones as speech. A video with a voice wired in and no line in quotes says words nobody wrote. Do not write what a wired card is for: the card says that itself ("Picture 1 is the picture to change."). Do not write the ticked sentences again either.',
  `Ticks ("tick", "untick"; * = ticked on a new card), each a sentence sent with the words. image: ${ticks('image')}. video: ${ticks('video')}. join (done to the cuts, no words): even = the voices as loud as each other, tone = the colours brought together, first = a doubled first frame left out, duck = music lower under words, tight = cut close to the words. "own": the whole list of the card's own such sentences.`,
  `Values ("values"; null takes one off). Any that is made: model, seed (holds it; null lets go), steps. image, video: prompt, negativePrompt, shape (${Object.keys(SHAPES).join(', ')}), long (the long side in pixels), loras [{name, strength}]; image also cfg. A card made from a picture keeps that picture's shape: leave shape out unless another is wanted. video: seconds (5 to 15 mostly), songAt (where in its song it begins), generateAudio. song: prompt (its style), lyrics with [Verse] and [Chorus] headings, seconds; tempo and key are said in its style ("96 BPM, E minor"); music without a voice: the ACE Music model with no lyrics, which fills the seconds asked for (the usual song model sings even when its style says no vocals). voice: prompt (the words said), direction (in English: who speaks and how — age, man or woman, what the voice is like, feeling, situation, pace; with no other voice this makes a new one, and each seed another), voiceId (a voice the person keeps, to speak with again). A voice or person wired in is what it sounds like instead, and direction then only changes the manner; without a direction it speaks just as the recording does. sound: prompt, seconds. person: prompt (who they are: age, face, hair; never clothes). join: captions (${CAPTIONS.join(', ')}), captionLook (${Object.keys(CAPTION_LOOKS).join(', ')}: plain = bold letters for talk; film = a soft serif whose words come up one by one; hand = handwriting written letter by letter; light = words that light up as they are sung; for the words of a song choose one of the last three), captionAt (how far down they stand, 0.05 to 0.95, instead of the place), captionLang (the language they are written in, by its own name: English, 日本語; "" = as they are spoken; what is not in it yet is translated by itself), captionLines (the lines changed, added or taken off: [{"n": the number in the outline's captionLines, which lists [number, from, to, words, as spoken], "text", "from", "to", "remove": true}], without n a new line with text, from and to in seconds of the film), titled, fade (true: the film comes out of black at the start and goes into black at the end), levels {"own" or a card id: 0–100}.`,
  'Larger. A made picture, video or joined film is made twice as large (2x) or 4K (4k) as another take of its card ("enlarge" when it is made), best as the very last thing. While a large film is shown and only its captions are changed, making it again writes just the words anew, in a minute; any other change joins it small again.',
  'Persons. Making a person card brings four faces and the PERSON chooses one; until then nothing can be made from it. Choose one yourself (with "take") only when you were asked to. What they wear is a picture of the clothes alone wired into the scene as ref; how they are built is made on the card ("build": slim, athletic, muscular or broad). A character from Characters is put down with characterId and is ready at once.',
  `Cuts with people. Each cut is made anew from its parts, wired in one by one: a person card for each face, the place without anybody in it, clothes and things as ref, and words that say who (by the picture) stands where and does what. How the clothes are worn (tucked into the trousers or hanging out over them, sleeves, buttons) and what is worn below stand in the words of every cut of a film, in the same words each time: what is left out comes out differently in each. Do not first draw one picture with the people in it to begin on: faces change, and two people are mixed up. Going on from a video. Do this when a cut must begin just where the last one ended, or for animals and things nobody can mix up: wire that video in as "from", and with people their person cards too. To come closer or look at another part there, do not draw the place anew: add an image card from the video as base with "view" {"at": seconds (left out: its last moment), "box": [left, top, width, height] in parts of the picture, ${LEAST_VIEW} at least; equal width and height keep the video\'s shape, which cuts of one film need}, untick skin and kept (it is to become sharper), with these words: "${CLOSER_WORDS}" When fur or hair fills that part and is smeared, add a sentence that names it with its colour ("Where the deep navy-blue fur is smeared, its single hairs are drawn back in, in that same deep navy blue."); never ask for hairs without their colour, it changes. Then start the new video from that picture. Take the box so that whoever is in the scene, and what stands beside them, is still in it.`,
  'Films with a song. "lines" on a song card says when each line is sung in the song it shows, [from, to, words] in seconds of the song; put the card in "see" when it is not there. A song that was brought in has its words written down as they are heard, some of them wrongly: "set" its "lyrics", one sung line to a row, to put them right; the lines you leave as they are keep their times, and quite other words are placed in the song anew. When a line is sung is read there, never guessed from how loud it is. The part of the song that is used, and every cut in which somebody sings, begins in the gap before a line and ends in the gap after one, so that no line is cut through. songAt is the second of the song at which that cut begins, and in the cut\'s words stand the lines sung in it. In the film the song itself lies under the cuts: wire it into the join as song with "use" [its first, its last second used], "mute" every cut (what a video gives back of a song is a poorer copy of it) and level 100 for the song; its lines are then written where they are sung, also over cuts in which nobody sings.',
  'Films. The cuts play in the order they are wired; "order" changes it. "use" on a wire is the part of a cut that is used, in seconds; "seam": "j" (its sound begins earlier) or "l" (the sound before runs on); "mute" leaves its sound out; "view" {"box": [left, top, width, height]} shows only that part of the cut, as large as the whole (width and height the same number, from 0.25; the smaller, the softer; null shows all of it again), to leave out what should not be seen at an edge; "place" {cut, after, seconds, from} lays a sound from so long after a cut begins.',
];
export const DIRECT_STEPS = [
  '{"op":"add","kind":"image","ref":"name","title":"…","values":{"prompt":"…","shape":"16:9"},"from":[{"card":"card id or ref","as":"ref"}]}   ("from" may be plain ids; "as" may be left out: the first use that is free is taken, and in a video beside a person or another ref a picture is a ref; "tick", "untick", "own" as well)',
  '{"op":"add","kind":"person","ref":"name","characterId":"one of the characters listed"}   {"op":"add","kind":"image","ref":"name","assetId":"a library item"}   (kind as the item is: image, video, song, voice or sound; such a card takes nothing in)',
  '{"op":"set","id":"card id or ref","title":"…","values":{…},"tick":["…"],"untick":["…"],"own":["…"],"use":[1.5,4]}   (only what changes; "use": the stretch of a made video or sound used by what it goes into, in seconds, null for all of it)',
  '{"op":"wire","from":"id or ref","to":"id or ref","as":"…","view":{"at":4.5,"box":[0.15,0.1,0.5,0.5]},"use":[0,3],"seam":"j","mute":true,"place":{…}}   (also changes a wire that is there)   {"op":"unwire","from":"…","to":"…"}',
  '{"op":"order","id":"film card","cuts":["card id","card id"]}   {"op":"take","id":"card id","take":"take id"}   {"op":"remove","id":"card id"}   {"op":"group","name":"…","ids":["…"]}   {"op":"arrange"}   (puts the cards you put down in order anew, what belongs together side by side; those the person moved stay, unless "ids" names them; you place nothing yourself)',
];
