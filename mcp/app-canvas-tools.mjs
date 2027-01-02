import { choiceNames } from '../shared/model-choice.js';
import * as z from 'zod/v4';
import { CHARACTER_VIEWS } from '../shared/canvas-direct-person.js';
import { readonlyHints } from './tool-support.mjs';
import { CANVAS_RECIPES, CANVAS_RECIPE_SETS } from '../shared/canvas-recipes.js';
import { environmentForNewWork } from '../shared/composer-execution-environment.js';

// The Director canvas and these tools share one owner (/api/canvas). A tool
// takes the same steps a person takes on the screen — put a card down, wire
// it, write its words, make it — and an open screen shows them as they happen.
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const text = maximum => z.string().max(maximum).refine(value => value.isWellFormed() && !value.includes('\0'));
const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const writeHints = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const root = '/api/canvas/boards', route = boardId => `${root}/${encodeURIComponent(boardId)}`;
const recover = ' After an uncertain reply, read the canvas with awiw_canvas_board_get before doing anything else: the step may already have been taken. Never repeat a step or a making request blindly.';
const name = z.union([id, z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,31}$/)]);
const view = z.strictObject({ at: z.number().min(0).optional(), box: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1), z.number().min(0).max(1), z.number().min(0).max(1)]).optional() }).nullable().optional();
// The steps a canvas takes are told in backend/canvas-direct-steps.mjs.
const part = z.strictObject({ card: name, as: z.string().max(12).optional(), view, use: z.tuple([z.number().min(0), z.number().min(0)]).optional(), seam: z.enum(['j', 'l']).optional(), mute: z.boolean().optional() });
const ticks = { tick: z.array(text(40)).max(20).optional(), untick: z.array(text(40)).max(20).optional(), own: z.array(text(400)).max(20).optional(), values: z.record(z.string(), z.unknown()).optional() }, span = z.tuple([z.number().min(0), z.number().min(0)]).nullable().optional();
const cardStep = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('add'), kind: z.enum(['image', 'video', 'song', 'voice', 'sound', 'person', 'join']), ref: z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,31}$/).optional(), title: text(120).optional(), ...ticks, from: z.array(z.union([name, part])).max(40).optional(), near: name.optional(), characterId: id.optional(), assetId: id.optional(), fromCanvas: id.optional(), fileId: id.optional() }),
  z.strictObject({ op: z.literal('set'), id: name, title: text(120).optional(), ...ticks, use: span }),
  z.strictObject({ op: z.literal('wire'), from: name, to: name, as: z.string().max(12).optional(), view, use: span, seam: z.enum(['j', 'l']).nullable().optional(), mute: z.boolean().optional(), place: z.strictObject({ cut: name, after: z.number().min(0).optional(), seconds: z.number().min(0.5).optional(), from: z.number().min(0).optional() }).nullable().optional() }),
  z.strictObject({ op: z.literal('unwire'), from: name, to: name }), z.strictObject({ op: z.literal('order'), id: name, cuts: z.array(name).min(1).max(200) }),
  z.strictObject({ op: z.literal('take'), id: name, take: id }), z.strictObject({ op: z.literal('remove'), id: name }), z.strictObject({ op: z.literal('group'), name: text(120).optional(), ids: z.array(name).min(1).max(200) }),
]);

const GUIDE = [
  'What the canvases already made. What a canvas makes is not part of the general assets: it stands with its canvas (Library → Canvas on the screen). Before making a place, clothes or a thing anew, see whether a canvas already made it — awiw_canvas_library_list, then awiw_canvas_library_get for a canvas, or awiw_canvas_library_find. A thing found there is used as it is: add a card with its assetId, or with fromCanvas and fileId, never made again to look the same.',
  'Working order: awiw_canvas_boards_list or awiw_canvas_board_create → awiw_canvas_board_get → awiw_canvas_apply (add cards with ref names, wired in the same call with from) → awiw_canvas_make with the card ids in the order they depend on each other → awiw_canvas_board_get until nothing is making or waiting. Making takes real time (a picture about 15 s, a 5-second video about 75 s, a voice about 30 s) and everything waits in one line. The person sees the board live: work in small visible steps, and look at a result with the asset and media tools before describing it.',
];

// The characters a canvas can hold: those of Character Studio that have approved pictures.
export const canvasCharacterList = data => (data?.state?.items || []).filter(item => item && typeof item === 'object' && typeof item.id === 'string' && !item.deletedAt).map(item => ({ characterId: item.id, name: item.name || '', ...(item.canvasId ? { canvasId: item.canvasId } : {}),
  pictures: CHARACTER_VIEWS.map(view => ({ view, ...item.references?.[view] })).filter(row => row.approved === true && typeof row.assetId === 'string').map(row => ({ assetId: row.assetId, view: row.view })),
  ...(typeof item.voiceId === 'string' && item.voiceId ? { voiceId: item.voiceId } : {}), ...(item.voice?.savedAt ? { ownVoice: true } : {}) })).filter(item => item.pictures.length);

export function createAppCanvasTools(http) {
  const tools = [];
  const request = (spec, options) => { options?.signal?.throwIfAborted(); return http.request(spec, options); };
  const add = (name, title, description, shape, readOnly, execute) => { const inputSchema = z.strictObject(shape);
    tools.push({ name: `awiw_canvas_${name}`, title, description: description + (readOnly ? '' : recover), inputSchema, annotations: { ...(readOnly ? readonlyHints : writeHints) },
      appEffect: { domain: 'video', action: readOnly ? 'read' : name, confirmation: ['trash_purge', 'clear', 'sweep', 'lipsync_prepare'].includes(name) ? 'required' : 'none', summary: title },
      async execute(input, options = {}) { const parsed = inputSchema.parse(input); options.signal?.throwIfAborted(); const value = await execute(parsed, options);
        if (Buffer.byteLength(JSON.stringify(value)) > 390000) throw fail(413, 'The canvas response is too large.'); return value; } });
  };
  const characters = async options => canvasCharacterList(await request({ path: '/api/character-studio/collection' }, options));

  add('guide', 'How the Director canvas works', 'Read this first. It explains the cards, what may be wired into what, how to write their words, the steps of awiw_canvas_apply and the working order of the canvas tools.', {}, true, async () => { const [{ DIRECT_GUIDE, DIRECT_STEPS }, { FILM_GUIDE }] = await Promise.all([import('../backend/canvas-direct-steps.mjs'), import('../backend/canvas-direct-film.mjs')]);
    return { guide: [...DIRECT_GUIDE, ...FILM_GUIDE, ...GUIDE], steps: DIRECT_STEPS }; });
  add('boards_list', 'List canvases', 'List the saved Director canvases.', {}, true, (_input, options) => request({ path: root }, options));
  // The library's Canvas space (Library → Canvas on the screen): what the canvases made, canvas by canvas.
  add('library_list', 'List what the canvases made', 'The canvases that have made something, newest first, each with how many things it uses now (used) and how many earlier takes it keeps (discarded). What a canvas made is not part of the general assets: it stands with its canvas and is used from there. Read one canvas with awiw_canvas_library_get.', {}, true, (_input, options) => request({ path: '/api/canvas/library' }, options));
  add('library_get', 'Read what one canvas made', 'What one canvas holds, by the names of its cards: each item has title, kind (film = the finished joined video, place, prop, cut, picture, sound, person; take = a passed-over attempt without a name; part tells apart several things of one card, as a body beside a face or the tries it does not show), media (image, video or audio) and where it is kept — assetId (a library item: put it on another canvas with awiw_canvas_apply {op: "add", kind, assetId}, used as it is, never copied), fileId (kept only in that canvas\'s own folder: put it on another canvas with awiw_canvas_apply {op: "add", kind, fromCanvas: this canvas, fileId}, which copies it there) or promptId and index; alsoIn names the other canvases that use the same thing too. With state "used" the answer also has screening — how the film came to be, read from the wires: film {nodeId, parts: the cuts the last join takes, by nodeId in joining order} (null when nothing is joined yet), made {cut nodeId: what is wired into that cut — role person, place, prop or picture, with its title and nodeId or a person\'s assetId} and the film\'s ratio; the Library plays the film and shows this cut by cut. state "used" (default) is what the canvas uses now; "discarded" its earlier takes. Before making clothes, a thing or a place again, look whether another canvas already made it.', { boardId: id, state: z.enum(['used', 'discarded']).optional() }, true,
    (input, options) => request({ path: '/api/canvas/library/' + encodeURIComponent(input.boardId), ...(input.state ? { query: { state: input.state } } : {}) }, options));
  add('library_find', 'Find what the canvases use', 'What the canvases use now, of one kind (media image, video or audio), as the add window\'s Films section shows it: on every canvas, or on one (canvas: its id), found by a word (q) in a card\'s name, its words or its canvas\'s name, 24 at a time (offset). Each item has its card\'s title and kind (film, cut, place, prop, picture, sound), its canvas (canvasId, canvas), alsoIn (the other canvases that use it too) and where it is kept: assetId (put it on a canvas with awiw_canvas_apply {op: "add", kind, assetId}) or fileId (a file only that canvas keeps: {op: "add", kind, fromCanvas: canvasId, fileId} copies it onto the canvas). canvases lists every canvas holding something of that kind, with how many.',
    { media: z.enum(['image', 'video', 'audio']), q: text(120).optional(), canvas: id.optional(), offset: z.number().int().min(0).max(100000).optional() }, true,
    (input, options) => request({ path: '/api/canvas/library/find', query: { media: input.media, ...(input.q ? { q: input.q } : {}), ...(input.canvas ? { canvas: input.canvas } : {}), ...(input.offset ? { offset: String(input.offset) } : {}) } }, options));
  add('board_get', 'Read a canvas', 'Read one canvas in words: every card with its kind, words, what is wired into it and whether it is empty, made, making, waiting or failed.', { boardId: id }, true, (input, options) => request({ path: route(input.boardId) + '/outline' }, options));
  add('characters', 'Characters for the canvas', 'List the Character Studio characters that have approved pictures and can be put on a canvas as character cards. onlyOnCanvas: cast for that canvas alone and not a character of the app; use them there only.', {}, true, async (_input, options) => ({ characters: (await characters(options)).map(item => ({ characterId: item.characterId, name: item.name, pictures: item.pictures.length, ...(item.canvasId ? { onlyOnCanvas: item.canvasId } : {}) })) }));
  add('models', 'Models a card can be made with', 'The models of the screen\'s chooser for one kind of card on this canvas: image (a picture from words), edit (a picture changed from a wired picture), video or music (songs, and one model for sound effects). Give the model value as "model" in the values of awiw_canvas_apply. mine are the ones the person saved with their values; unusable are downloaded but cannot be used here, with why (no-way = the app has no way to make this family, not-ready = something is missing in ComfyUI, unknown-family = the app does not know its family, file-gone).',
    { boardId: id, kind: z.enum(['image', 'edit', 'video', 'music']) }, true, async (input, options) => {
      const board = await request({ path: route(input.boardId) }, options), list = await request({ path: `/api/model-choices/${encodeURIComponent((board.board || board).environmentId || '')}/${input.kind}` }, options);
      if (input.kind === 'edit') return { models: list.items.map(row => ({ model: row.id, name: row.name || 'chosen by the app', ...(row.why ? { why: row.why } : {}) })) };
      const names = choiceNames(list);
      return { mine: names.filter(row => row.saved), models: names.filter(row => !row.saved), unusable: [...list.items, ...list.mine].filter(row => row.why).map(row => ({ model: row.id, name: row.name, why: row.why, ...(row.ways ? { ways: row.ways } : {}), ...(row.reason ? { reason: row.reason } : {}) })) }; });
  add('recipes', 'Card recipes for making by hand', 'The recipes the add window offers with Picture and Video: each is a picture card with its shape and words already written, a part in [square brackets] being the blank to fill in. Put one down with awiw_canvas_apply add (kind, title, values: prompt with the blanks filled, shape); a recipe with from is made from that card wired into it. The set "person-video" is the combination that came out best for a video: a face close-up, the upper body made from the face, and the clothes alone (no one wearing them), each wired into one video card (wires lists them).',
    {}, true, async () => ({ recipes: CANVAS_RECIPES.map(row => ({ id: row.id, title: row.label, short: row.short, kind: row.kind, ...(row.ratio ? { shape: row.ratio } : {}), prompt: row.prompt, ...(row.from ? { from: row.from } : {}) })),
      sets: CANVAS_RECIPE_SETS.map(set => ({ id: set.id, title: set.label, short: set.short, cards: set.cards, video: set.video, wires: set.wires })) }));
  add('loras', 'LoRAs for cards', 'The LoRA files a picture or video card can be given on top of its model, from the canvas engine, filtered by q. Pick ones made for the card\'s model family (an SDXL LoRA does not fit an H3 video).',
    { boardId: id, kind: z.enum(['image', 'video']), q: text(80).optional() }, true, async (input, options) => {
      const board = await request({ path: route(input.boardId) }, options), env = encodeURIComponent((board.board || board).environmentId || '');
      const catalog = await request({ path: `/api/comfy/environments/${env}/${input.kind}/catalog` }, options), word = (input.q || '').toLowerCase();
      const loras = (catalog.options?.loras || []).filter(name => !word || name.toLowerCase().includes(word));
      return { loras: loras.slice(0, 200), ...(loras.length > 200 ? { moreLoras: loras.length - 200 } : {}) }; });
  add('board_create', 'Create a canvas', 'Create a new empty canvas. It makes pictures and videos with the engine currently chosen for new work.', { name: text(160) }, false, async (input, options) => {
    const list = (await request({ path: '/api/comfy/environments' }, options))?.items || [];
    const chosen = environmentForNewWork(list);
    if (!chosen) throw fail(409, 'No engine is registered. Start ComfyUI in the app first.');
    const board = await request({ method: 'POST', path: root, body: { name: input.name, environmentId: chosen.id, ...(chosen.executionBinding ? { executionBinding: chosen.executionBinding } : {}) } }, options);
    return { boardId: board.id, name: board.name, layoutRevision: board.layoutRevision }; });
  add('apply', 'Put down, wire and write cards', 'Take up to 100 steps on a canvas in one go, as awiw_canvas_guide tells: add a card (give it a ref name to use in later steps; from wires existing cards or refs into it; near places it beside a card), set what changes on a card, wire, unwire, put the cuts of a film in order, show another take of a card, remove a card (what it made stays in the library) or group cards. Cards are placed automatically. Nothing is made by this tool.',
    { boardId: id, cards: z.array(cardStep).min(1).max(100) }, false, async (input, options) => { let people = null; const ops = [];
      for (const item of input.cards) { const op = { ...item };
        if (op.op === 'add' && op.characterId) { people ||= await characters(options); const person = people.find(row => row.characterId === op.characterId); if (!person) throw fail(409, 'This character was not found or has no approved pictures. List them with awiw_canvas_characters.'); op.pictures = person.pictures; op.name = person.name; }
        if (op.op === 'add' && op.assetId) { const info = await request({ path: '/api/gallery/images/' + encodeURIComponent(op.assetId) }, options); if (info?.id !== op.assetId || (info.mediaType || 'image') !== (['song', 'voice', 'sound'].includes(op.kind) ? 'audio' : op.kind)) throw fail(409, `This library item is not a ${op.kind}.`); if (info.width > 0 && info.height > 0) op.size = [info.width, info.height]; op.title ||= String(info.name || info.file || '').slice(0, 80); }
        ops.push(op); }
      return request({ method: 'POST', path: route(input.boardId) + '/apply', body: { ops } }, options); });
  add('make', 'Make cards', 'Ask for cards to be made, in the given order. Each is made from its own words and what is wired into it; they wait in one line. A card wired from a card that is still empty fails, so list cards in the order they depend on each other. Read the canvas afterwards to follow progress.',
    { boardId: id, cardIds: z.array(id).min(1).max(40), count: z.number().int().min(1).max(8).optional().describe('How many takes of each.'), build: z.enum(['slim', 'athletic', 'muscular', 'broad']).optional().describe('A person card whose face is chosen: makes the bare upper body in this build.'), enlarge: z.enum(['2x', '4k']).optional().describe('A made picture, video or joined film: a larger and sharper take, twice as large or 4K.'),
      sing: z.strictObject({ from: z.number().min(0).optional(), to: z.number().min(0).optional(), more: z.number().min(1).max(90).optional() }).optional().describe('A made song card: sings the stretch from..to seconds again, or goes on for "more" seconds after its end.'),
      mend: z.strictObject({ text: text(4000), box: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1), z.number().min(0).max(1), z.number().min(0).max(1)]) }).optional().describe('A made picture card: changes only the part in box [x, y, width, height] (parts of the picture, 0 to 1) as text says.') }, false, async (input, options) => { const started = [], refused = [];
      for (const nodeId of input.cardIds) { try { const value = await request({ method: 'POST', path: route(input.boardId) + '/run', body: { nodeId, ...Object.fromEntries(['count', 'build', 'enlarge', 'sing', 'mend'].filter(key => input[key] !== undefined).map(key => [key, input[key]])) } }, options); started.push({ asked: nodeId, making: value?.madeCardId || nodeId }); } catch (error) { refused.push({ cardId: nodeId, reason: error?.message || 'refused' }); } }
      return { started, refused, ...(await request({ path: route(input.boardId) + '/outline' }, options)) }; });
  add('stop', 'Stop making', 'Stop a card that is being made or waiting, or everything on this canvas when no card is named.', { boardId: id, cardId: id.optional() }, false, async (input, options) => { const value = await request({ method: 'POST', path: route(input.boardId) + '/stop', body: input.cardId ? { nodeId: input.cardId } : {} }, options); return { stopped: value?.stopped === true }; });
  // The board list's own steps, as on the screen: rename, put away, bring back, delete for good.
  add('board_rename', 'Rename a canvas', 'Give a canvas a new name. Only the name changes: the cards are saved as they stand now.', { boardId: id, name: text(120).refine(value => value.trim().length > 0) }, false, async (input, options) => {
    const board = await request({ path: route(input.boardId) }, options);
    const saved = await request({ method: 'POST', path: route(input.boardId), body: { name: input.name.trim(), nodes: board.nodes, wires: board.wires, groups: board.groups, layoutRevision: board.layoutRevision } }, options);
    return { boardId: saved.id, name: saved.name, layoutRevision: saved.layoutRevision }; });
  add('board_trash', 'Put a canvas in the trash', 'Move a canvas to the canvas trash (the screen\'s "Move to trash"). Nothing it made is deleted and it can be brought back with awiw_canvas_trash_restore. A canvas that is still making something must be stopped first.', { boardId: id }, false,
    (input, options) => request({ method: 'POST', path: route(input.boardId) + '/remove', body: {} }, options));
  add('trash_list', 'List canvases in the trash', 'The canvases in the canvas trash, newest first, each with the key to bring it back or delete it for good.', {}, true, (_input, options) => request({ path: '/api/canvas/trash' }, options));
  add('trash_restore', 'Bring a canvas back from the trash', 'Bring a canvas back from the canvas trash by its key from awiw_canvas_trash_list.', { key: z.string().regex(/^[A-Za-z0-9_-]{1,160}$/) }, false,
    (input, options) => request({ method: 'POST', path: '/api/canvas/trash', body: { restore: input.key } }, options));
  add('trash_purge', 'Delete a canvas in the trash for good', 'Delete a canvas in the canvas trash for good, by its key. Without confirm it only counts what would go (found: files, own files); with confirm: true it deletes: the pictures, videos and sounds only that canvas made go to the Recycle Bin, its own folder is removed, and the people it cast who were never grown into characters go to the Characters trash. What is in Assets, what a character uses and what other canvases use stay. Count first and tell the person what will go; delete only when they asked for it.',
    { key: z.string().regex(/^[A-Za-z0-9_-]{1,160}$/), confirm: z.literal(true).optional() }, false,
    (input, options) => request({ method: 'POST', path: '/api/canvas/trash', body: { purge: input.key, ...(input.confirm ? { confirm: true } : {}) } }, options)); tools.at(-1).annotations.destructiveHint = true;
  // The approval window names the canvas: its key says nothing to a person.
  tools.at(-1).prepareApproval = async input => { const row = (await request({ method: 'GET', path: '/api/canvas/trash' })).items.find(item => item.key === input.key); return row && { canvas: row.name, removedAt: row.removedAt, cards: row.cards }; };
  // A canvas's cleanup: takes no longer used, and leftovers of earlier makes.
  add('clear', 'Clear what is unused', 'Find the takes the cards do not show and nothing uses any more, and the canvas\'s own files no card points to (joins made again, replaced tries), as "Clear unused" under a canvas in the list of canvases does. Without confirm it only says what it found (found.files and found.own); with confirm: true it sends them to the Recycle Bin.',
    { boardId: id, confirm: z.literal(true).optional() }, false,
    (input, options) => request({ method: 'POST', path: route(input.boardId) + '/clear', body: input.confirm ? { confirm: true } : {} }, options)); tools.at(-1).annotations.destructiveHint = true;
  // A song card's lyric lines are put where they are sung; the lines around give way, as when dragged on the song.
  add('line', 'Place a lyric line', 'Put one lyric line of a song card where it is sung, in seconds from the song\'s start, as dragging the line along the song does. The lines before and after give way so none overlaps. Read the song\'s lines with awiw_canvas_board_get.',
    { boardId: id, cardId: id, index: z.number().int().min(0).max(999), from: z.number().finite().min(0).max(3600), to: z.number().finite().min(0).max(3600) }, false,
    (input, options) => request({ method: 'POST', path: route(input.boardId) + '/line', body: { nodeId: input.cardId, index: input.index, from: input.from, to: input.to } }, options));
  // A card's own steps that leave the canvas: keep in the library, keep a voice as a character's own.
  add('keep', 'Keep a card in the library', 'Keep what a card made in the general library (Assets), as the card menu\'s "Keep" does, or take it out again with keep: false. Works for a card holding something made here, or a joined or added video.', { boardId: id, cardId: id, keep: z.boolean().optional() }, false,
    (input, options) => request({ method: 'POST', path: route(input.boardId) + '/keep', body: { nodeId: input.cardId, ...(input.keep === false ? { keep: false } : {}) } }, options));
  add('character_voice', 'Keep a voice as a character\'s own', 'Keep the voice in a made sound card (not music) or a made video card as the character\'s own voice: from then on every video of theirs speaks with it. text is what is said in it, word for word. It replaces the voice they had.', { boardId: id, characterId: id, cardId: id, text: text(300).refine(value => value.trim().length > 0) }, false,
    (input, options) => request({ method: 'POST', path: route(input.boardId) + '/own', body: { characterId: input.characterId, voice: { nodeId: input.cardId, text: input.text } } }, options));
  add('lipsync_status', 'Voice separation readiness', 'Whether the part that takes the voice out of a song, so its lines are timed on the voice alone, is ready (ready), being prepared (phase) or still to be prepared (downloadGB is how much is downloaded).', {}, true, (_input, options) => request({ path: '/api/canvas/lipsync' }, options));
  add('lipsync_prepare', 'Prepare voice separation', 'Download and set up the part that takes the voice out of a song once (it comes with a lip sync model) (about 7 GB). Ask the person first. Follow it with awiw_canvas_lipsync_status.', {}, false, (_input, options) => request({ method: 'POST', path: '/api/canvas/lipsync', body: { prepare: true } }, options));
  return tools;
}
