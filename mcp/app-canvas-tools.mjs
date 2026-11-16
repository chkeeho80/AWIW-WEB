import * as z from 'zod/v4';
import { readonlyHints } from './tool-support.mjs';

// The Director canvas and these tools share one owner (/api/canvas). A tool
// takes the same steps a person takes on the screen — put a card down, wire
// it, write its words, make it — and an open screen shows them as they happen.
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const text = maximum => z.string().max(maximum).refine(value => value.isWellFormed() && !value.includes('\0'));
const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
const writeHints = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const root = '/api/canvas/boards', route = boardId => `${root}/${encodeURIComponent(boardId)}`;
const recover = ' After an uncertain reply, read the canvas with awiw_canvas_board_get before doing anything else: the step may already have been taken. Never repeat a step or a making request blindly.';
const KINDS = ['text', 'image', 'video', 'audio', 'character'], RATIOS = ['16:9', '9:16', '1:1', '4:3', '3:4'];
// Every reference view the Character owner keeps (its seven identity views, the two body views, and the old three-quarter ones).
const VIEWS = ['portrait', 'front', 'profileLeft', 'profileRight', 'back', 'fullbody', 'fullbodyBack', 'shirtlessFront', 'shirtlessBack', 'swimFront', 'swimBack', 'bodyFront', 'bodyBack', 'left', 'right'];
const name = z.union([id, z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,31}$/)]);
const fields = { title: text(120).optional(), text: text(20000).optional(), prompt: text(8000).optional(), lyrics: text(20000).optional(), ratio: z.enum(RATIOS).optional(), seconds: z.number().finite().min(2).max(300).optional(),
  start: z.boolean().optional(), mode: z.enum(['voice', 'music', 'join', 'motion']).optional(), begin: z.number().finite().min(0).max(3600).optional(), engine: z.enum(['scail', 'swap']).optional(), pace: z.enum(['detail', 'fast']).optional(), skip: z.number().int().min(0).max(96).optional().describe('A video that goes into a joining card: frames left out at its start when joined (24 = 1 second).'), move: z.enum(['out', 'in']).optional().describe('A video that goes into a joining card: a camera move made in the join (out = starts close on the face and widens to the whole picture). Use it when the video model would not make the move itself.'), mute: z.boolean().optional().describe('A video that goes into a joining card: leave its own sound out of the join (music the video model added under a silent scene, say).'), voiceId: z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/).optional(), recipeId: z.string().regex(/^[a-z0-9][a-z0-9.-]{0,79}$/).optional() };
const step = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('add'), kind: z.enum(KINDS), ref: z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,31}$/).optional(), ...fields, characterId: id.optional(), assetId: id.optional(), from: z.array(name).max(12).optional(), near: name.optional(), x: z.number().finite().optional(), y: z.number().finite().optional() }),
  z.strictObject({ op: z.literal('wire'), from: name, to: name }), z.strictObject({ op: z.literal('unwire'), from: name, to: name }),
  z.strictObject({ op: z.literal('set'), id: name, fields: z.strictObject({ ...fields, x: z.number().finite().optional(), y: z.number().finite().optional() }) }),
  z.strictObject({ op: z.literal('remove'), id: name }), z.strictObject({ op: z.literal('group'), name: text(120).optional(), ids: z.array(name).min(2).max(200) }),
]);

export const CANVAS_GUIDE = [
  'The Director canvas is one endless board of cards. A card is the thing itself: a text, a picture (image), a video, a sound (audio) or a character. A wire means "this goes into that": a picture, video or sound card is made from its own words (prompt) and from the cards wired into it. The person sees the board live, so work in small visible steps and lay cards out left to right in the order things are made.',
  'What may be wired into what — text: nothing. character: nothing. audio: text. image: text, image, video, character. video: text, image, video, audio, character. A card that only holds a library item or an uploaded file takes nothing in.',
  'How each card is made. image with no picture or character wired in: a new picture from the words (ratio 16:9, 9:16, 1:1, 4:3 or 3:4). image with a picture wired in: that picture is CHANGED as the words say and keeps its size; a second wired picture or a character is what to take from. image with only a character wired in: a new picture of that person as the words say. video with pictures and/or characters wired in: FastH3 Omni, 2–15 seconds; with start true the first wired picture is also the first frame; a wired audio card is the voice the speaker uses. A video wired into a picture card, or into a video card that is not a joining card, hands over its LAST MOMENT as a picture: that is how a shot is carried on from where the one before really ended. video with nothing wired in: made from the words alone (slower, at least about 5 seconds). video with mode join: makes nothing new — the video cards wired into it are joined into one video in the order they were wired (the order of from), each fitted into the frame of the first; a sound card wired into it lies under the whole (music quietly, a voice at its own level); it needs no words. video with mode motion: wire exactly one picture (the person) and one video (the movement); begin is where in that video to start (seconds), seconds the length; engine scail (default, SCAIL-2, 3.4–30 s, ratio applies): the person, clothes and place of the picture follow the movement; engine swap (MiniMax H3 character swap, 2–60 s, made in pieces of up to 15 s and joined, pace detail (default) or fast (20–25% quicker, a little less detail), about 1 min of making per second, needs about 32 GB graphics memory): the video keeps its stage, camera and music and only its person becomes the person in the picture — use a full-body picture; it needs no words. audio mode voice: says the words (text of the card plus wired text cards), optional voiceId of a recorded voice; mode music: prompt is the musical style, lyrics optional, seconds 10–300.',
  'Words. Wired text cards are added to the card\'s own words, so shared description (the place, the look, the mood) belongs in one text card wired into several cards. Write picture and video words in concrete visual English: who, where, what happens, framing. Dialogue in a video is written in the spoken language inside quotes: says in Korean: "…" — one speaker per video, and the video no longer than the line plus two or three seconds, or it is filled with speech nobody wrote; where nobody speaks, write: Nobody speaks. A finished video is listened to: when what is said is not the line, it is taken once more and what was heard is told with the card. Picture models cannot write real Hangul on signs; do not promise readable Korean text in a picture. A video uses only pictures it is told about; the canvas adds that sentence itself.',
  'Making again never replaces what was made: asking to make a card that already holds a result puts a new card just below it, fed by the same cards, and makes that one (awiw_canvas_make returns which card is being made for each request). Making takes real time (picture about 15 s, changed picture about 15 s, 5-second video about 75 s, video from words alone about 160 s, voice about 30 s) and everything waits in one line; read the canvas to see what is made, waiting or failed, and look at a result with the asset and media tools before describing it.',
  'Working order: awiw_canvas_boards_list or awiw_canvas_board_create → awiw_canvas_board_get → awiw_canvas_apply (add cards with ref names, wire them in the same call with from) → awiw_canvas_make with the card ids in the order they depend on each other → awiw_canvas_board_get until nothing is making or waiting. Characters come from Character Studio (awiw_canvas_characters lists those with approved pictures); library items are added by their asset id.',
];

// The characters a canvas can hold: those of Character Studio that have approved pictures.
export const canvasCharacterList = data => (data?.state?.items || []).filter(item => item && typeof item === 'object' && typeof item.id === 'string').map(item => ({ characterId: item.id, name: item.name || '',
  pictures: VIEWS.map(view => ({ view, ...item.references?.[view] })).filter(row => row.approved === true && typeof row.assetId === 'string').map(row => ({ assetId: row.assetId, view: row.view })) })).filter(item => item.pictures.length);

export function createAppCanvasTools(http) {
  const tools = [];
  const request = (spec, options) => { options?.signal?.throwIfAborted(); return http.request(spec, options); };
  const add = (name, title, description, shape, readOnly, execute) => { const inputSchema = z.strictObject(shape);
    tools.push({ name: `awiw_canvas_${name}`, title, description: description + (readOnly ? '' : recover), inputSchema, annotations: { ...(readOnly ? readonlyHints : writeHints) },
      appEffect: { domain: 'video', action: readOnly ? 'read' : name, confirmation: 'none', summary: title },
      async execute(input, options = {}) { const parsed = inputSchema.parse(input); options.signal?.throwIfAborted(); const value = await execute(parsed, options);
        if (Buffer.byteLength(JSON.stringify(value)) > 390000) throw fail(413, 'The canvas response is too large.'); return value; } });
  };
  const characters = async options => canvasCharacterList(await request({ path: '/api/character-studio/collection' }, options));

  add('guide', 'How the Director canvas works', 'Read this first. It explains the cards, what may be wired into what, how each kind of card is made, how to write its words and the working order of the canvas tools.', {}, true, async () => ({ guide: CANVAS_GUIDE, kinds: KINDS, ratios: RATIOS }));
  add('boards_list', 'List canvases', 'List the saved Director canvases.', {}, true, (_input, options) => request({ path: root }, options));
  add('board_get', 'Read a canvas', 'Read one canvas in words: every card with its kind, words, what is wired into it and whether it is empty, made, making, waiting or failed.', { boardId: id }, true, (input, options) => request({ path: route(input.boardId) + '/outline' }, options));
  add('characters', 'Characters for the canvas', 'List the Character Studio characters that have approved pictures and can be put on a canvas as character cards.', {}, true, async (_input, options) => ({ characters: (await characters(options)).map(item => ({ characterId: item.characterId, name: item.name, pictures: item.pictures.length })) }));
  add('board_create', 'Create a canvas', 'Create a new empty canvas. It makes pictures and videos with the engine currently chosen for new work.', { name: text(160) }, false, async (input, options) => {
    const list = (await request({ path: '/api/comfy/environments' }, options))?.items || [], ready = row => row.runtimeState === 'ready' || row.runtimeState === undefined && row.connection === 'connected';
    const chosen = list.find(row => row.currentForNewWork) || list.find(row => row.defaultForNewWork && ready(row)) || list.find(ready) || list.find(row => row.defaultForNewWork) || list[0];
    if (!chosen) throw fail(409, 'No engine is registered. Start ComfyUI in the app first.');
    const board = await request({ method: 'POST', path: root, body: { name: input.name, environmentId: chosen.id, ...(chosen.executionBinding ? { executionBinding: chosen.executionBinding } : {}) } }, options);
    return { boardId: board.id, name: board.name, layoutRevision: board.layoutRevision }; });
  add('apply', 'Put down, wire and write cards', 'Take up to 100 steps on a canvas in one go: add a card (give it a ref name to use in later steps; from wires existing cards or refs into it; near places it beside a card), wire, unwire, set fields of a card, remove a card (what it made stays in the library), or group cards. Cards are placed automatically unless x and y are given. Nothing is made by this tool.',
    { boardId: id, steps: z.array(step).min(1).max(100) }, false, async (input, options) => { let people = null; const ops = [];
      for (const item of input.steps) { const op = { ...item };
        if (op.op === 'add' && op.kind === 'character') { people ||= await characters(options); const person = people.find(row => row.characterId === op.characterId); if (!person) throw fail(409, 'This character was not found or has no approved pictures. List them with awiw_canvas_characters.'); op.pictures = person.pictures.slice(0, 3); op.title ||= person.name.slice(0, 120); }
        if (op.op === 'add' && op.assetId) { const info = await request({ path: '/api/gallery/images/' + encodeURIComponent(op.assetId) }, options); if (info?.id !== op.assetId || (info.mediaType || 'image') !== op.kind) throw fail(409, `This library item is not a ${op.kind}.`); if (info.width > 0 && info.height > 0) op.size = [info.width, info.height]; op.title ||= String(info.name || info.file || '').slice(0, 80); }
        ops.push(op); }
      return request({ method: 'POST', path: route(input.boardId) + '/apply', body: { ops } }, options); });
  add('make', 'Make cards', 'Ask for cards to be made, in the given order. Each is made from its own words and what is wired into it; they wait in one line. A card wired from a card that is still empty fails, so list cards in the order they depend on each other. Read the canvas afterwards to follow progress.',
    { boardId: id, cardIds: z.array(id).min(1).max(40) }, false, async (input, options) => { const started = [], refused = [];
      for (const nodeId of input.cardIds) { try { const value = await request({ method: 'POST', path: route(input.boardId) + '/run', body: { nodeId } }, options); started.push({ asked: nodeId, making: value?.madeCardId || nodeId }); } catch (error) { refused.push({ cardId: nodeId, reason: error?.message || 'refused' }); } }
      return { started, refused, ...(await request({ path: route(input.boardId) + '/outline' }, options)) }; });
  add('stop', 'Stop making', 'Stop a card that is being made or waiting, or everything on this canvas when no card is named.', { boardId: id, cardId: id.optional() }, false, async (input, options) => { const value = await request({ method: 'POST', path: route(input.boardId) + '/stop', body: input.cardId ? { nodeId: input.cardId } : {} }, options); return { stopped: value?.stopped === true }; });
  return tools;
}
