// What a card made by hand begins with, and what choosing a model puts on it: the same by a person's hand on the screen and by an
// AI's step on the server.
import { EDITOR, startingCare, videoSize } from './canvas-direct.js';
import { SONG_MODELS } from './canvas-direct-sound.js';
import { choiceFields, PICTURE_RECIPE } from './model-choice.js';

export const SHAPES = Object.freeze({ '9:16': [9, 16], '3:4': [3, 4], '1:1': [1, 1], '4:3': [4, 3], '16:9': [16, 9] });
export const LONG = 1344, MOST_LORAS = 8;
const GRID = 64;
/** The kinds of card a person puts down, as the board keeps them. */
export const DIRECT_KINDS = Object.freeze({ image: { kind: 'image' }, video: { kind: 'video' }, song: { kind: 'audio', mode: 'music' }, voice: { kind: 'audio', mode: 'voice' }, sound: { kind: 'audio', mode: 'sound' }, person: { kind: 'character' }, join: { kind: 'video', mode: 'join' } });

/** A shape and a long side, as numbers the card's models take. */
export function sizeFor(kind, shape, long = LONG) {
  if (kind === 'video') { const [width, height] = videoSize(SHAPES[shape] || SHAPES['16:9'], long); return { width, height }; }
  long = Math.round(long / GRID) * GRID; const [w, h] = SHAPES[shape] || SHAPES['1:1'], short = Math.max(512, Math.round(long * Math.min(w, h) / Math.max(w, h) / GRID) * GRID);
  return w >= h ? { width: long, height: short } : { width: short, height: long };
}
/** The words of a picture that is a part of another, come closer to: it is only drawn sharp. They name no hair or fur: told to
 *  draw single hairs without being told their colour, Ideogram turned black hair grey and an orange cat black. */
export const CLOSER_WORDS = 'Redraw this enlarged, blurry picture as a crisp, clean, high-resolution frame of the same film, with the fine texture of every surface clearly visible. Everything stays exactly where it is, with the same shapes, sizes, colours, markings, light and framing; only the blur is gone.';
/** The shape nearest to a size. */
export const shapeOf = ({ width = 1024, height = 1024 }) => Object.keys(SHAPES).reduce((best, name) => { const off = key => Math.abs(Math.log(width / height * SHAPES[key][1] / SHAPES[key][0])); return off(name) < off(best) ? name : best; }, '1:1');

/** What a new card starts with: the usual model, one size, and what is ticked from the start. */
export function startingCard(kind, { prompt = '', ratio = '16:9', recipeId = PICTURE_RECIPE, nobody = false } = {}) {
  const { mode } = DIRECT_KINDS[kind], own = { image: { recipeId, ...sizeFor('image', ratio) }, video: { ...sizeFor('video', ratio), seconds: 6 }, song: { recipeId: SONG_MODELS.usual, seconds: 180 }, sound: { seconds: 10 } }[kind];
  return { ...(mode ? { mode } : {}), care: startingCare(kind).filter(id => !nobody || id !== 'skin'), settings: kind === 'join' ? {} : { prompt, ...own } };
}

const lora = (name, strength = 1) => ({ name, strengthModel: strength, strengthClip: strength });
/** The settings a model chosen for a card puts on it; undefined takes one off. `more`: names of LoRAs chosen with it.
 * @param {string} kind @param {any} choice @param {{ values?: { steps?: number, cfg?: number }, settings?: Record<string, any>, more?: string[] }} [by] @returns {Record<string, any>} */
export function choiceSettings(kind, choice, { values = {}, settings = {}, more = [] } = {}) {
  const fields = choiceFields(kind, choice, values);
  if (kind === 'music') return { recipeId: choice.recipe, steps: fields.steps };
  if (kind === 'edit') return { editEngine: fields.editEngine || EDITOR, editSteps: undefined };
  // (A LoRA is put on once: the model's own strength, then the card's.)
  const once = rows => [...new Map(rows.map(row => [row.name, row])).values()].slice(0, MOST_LORAS);
  if (kind === 'video') return { recipeId: choice.standard ? choice.recipes?.[0] : undefined, videoModel: fields.videoModel, modelName: fields.modelName, steps: fields.steps ?? (choice.preset ? choice.steps : undefined), samplingProfileId: undefined,
    loras: once([...choice.preset ? [] : settings.loras || [], ...(choice.loras || []).map(row => lora(row.name, row.strengthModel ?? 1)), ...more.map(name => lora(name))]) };
  const own = fields.loras?.map(row => lora(row.name, row.strength)) || settings.loras || [];
  // (A sampler belongs to the model it was chosen for.)
  const { sampler, scheduler, clipName1, clipName2, vaeName } = fields.picked || {};
  return { recipeId: fields.recipeId, modelName: fields.modelName, clipName1, clipName2, vaeName, loras: [...own, ...more.filter(name => !own.some(row => row.name === name)).map(name => lora(name))].slice(0, MOST_LORAS), generation: { seed: settings.generation?.seed, steps: fields.steps, cfg: fields.cfg, sampler, scheduler } };
}
