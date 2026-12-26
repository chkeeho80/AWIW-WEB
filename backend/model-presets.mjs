// The one shelf of model presets: models saved with their values, to be chosen again by name in Create, on canvas cards and in
// Model Studio and Sampler Studio. Each is one JSON file in a folder both the app and the nodes read and write
// (_awiw_core/preset_shelf.py in the node pack is the other side, with the same fields), so one made or forgotten in either is so
// in both, and nothing is remembered here between two reads.
// A picture preset is a model file with the way it is made (recipeId), its steps, guidance, sampler, scheduler and LoRAs, and its
// text encoders and VAE; a sampler, scheduler or file left out is that way's own. The nodes read only these. A video one is a
// person's own H3 checkpoint (a fine-tune or merge such as H3 Eros Max) with its sampler, steps and LoRAs; a music one is an
// engine with its steps.
// A preset only names files ComfyUI already lists; it never downloads, moves or checks a file's architecture. Which H3
// way it is used for (reference pictures = FastH3 Omni, a starting picture or words = MiniMax H3) is the person's choice.
import { isObject as plain } from './plain-values.mjs';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fail as appFail } from './app-error.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';

export const VIDEO_PRESET_RECIPES = Object.freeze(['fasth3-omni', 'minimax-h3']);
const LIMIT = 200, KINDS = ['image', 'video', 'music'];
const fail = (statusCode, message) => appFail(statusCode, message, 'video_model_preset');
const PICTURE_FIELDS = ['source', 'second', 'clips', 'clipType', 'vae', 'sampler', 'scheduler'];
const file = value => typeof value === 'string' && value.length > 0 && value.length <= 1000 && !value.includes('\0');

const number = (value, low, high) => Number.isFinite(value) && value >= low && value <= high;
function clean(input, previous) {
  const kind = previous?.kind || input?.kind || 'video';
  if (kind === 'video') { const { kind: _, ...fields } = plain(input) ? input : {}; return { kind, ...cleanVideo(fields, previous) }; }
  if (!KINDS.includes(kind) || !plain(input) || Object.keys(input).some(key => !['kind', 'name', 'recipeId', 'primary', 'steps', 'cfg', 'loras', ...PICTURE_FIELDS].includes(key))) throw fail(400, 'Unsupported model preset fields.');
  const row = { ...previous, ...input }, name = cleanName(row.name);
  if (typeof row.recipeId !== 'string' || !/^[a-z0-9][a-z0-9.-]{0,79}$/.test(row.recipeId) && !(kind === 'image' && row.recipeId === '')) throw fail(400, 'Say which way this model is made.');
  if (!Number.isInteger(row.steps) || !number(row.steps, 1, 1000)) throw fail(400, 'Steps must be a whole number from 1 to 1000.');
  if (kind === 'music') return { kind, name, recipeId: row.recipeId, steps: row.steps };
  if (!file(row.primary)) throw fail(400, 'Choose the model file of this preset.');
  if (!number(row.cfg, 0, 100)) throw fail(400, 'Guidance goes from 0 to 100.');
  const { source = 'diffusion', clips = [] } = row, words = key => { const value = row[key] ?? ''; if (value !== '' && !file(value)) throw fail(400, `${key} must be a name ComfyUI lists.`); return value; };
  if (!['checkpoint', 'diffusion'].includes(source)) throw fail(400, 'source must be checkpoint or diffusion.');
  if (!Array.isArray(clips) || clips.length > 2 || !clips.every(file)) throw fail(400, 'A model preset holds up to 2 text encoders.');
  return { kind, name, recipeId: row.recipeId, source, primary: row.primary, second: words('second'), clips, clipType: words('clipType'), vae: words('vae'), steps: row.steps, cfg: Math.round(row.cfg * 100) / 100, sampler: words('sampler'), scheduler: words('scheduler'), loras: cleanLoras(row.loras || [], 128, 100) };
}
function cleanName(value) {
  const name = String(value ?? '').trim().replace(/\s+/g, ' ');
  if (!name || name.length > 60) throw fail(400, 'Give the model preset a name of up to 60 characters.');
  return name;
}
function cleanVideo(input, previous) {
  if (!plain(input) || Object.keys(input).some(key => !['name', 'recipes', 'primary', 'sampler', 'steps', 'loras'].includes(key))) throw fail(400, 'Unsupported video model preset fields.');
  const name = cleanName(input.name ?? previous?.name);
  const recipes = [...new Set(input.recipes ?? previous?.recipes ?? [])];
  if (!recipes.length || recipes.some(id => !VIDEO_PRESET_RECIPES.includes(id))) throw fail(400, 'Choose at least one H3 way: FastH3 Omni (reference pictures) or MiniMax H3 (starting picture or words).');
  const primary = input.primary ?? previous?.primary;
  if (!file(primary)) throw fail(400, 'Choose the H3 model file of this preset.');
  const sampler = input.sampler ?? previous?.sampler ?? '';
  if (typeof sampler !== 'string' || sampler.length > 64 || sampler && !/^[a-z0-9_]+$/i.test(sampler)) throw fail(400, 'Choose a sampler by its ComfyUI name.');
  const steps = input.steps === undefined ? previous?.steps ?? null : input.steps;
  if (steps !== null && (!Number.isInteger(steps) || steps < 2 || steps > 60)) throw fail(400, 'Steps must be a whole number from 2 to 60.');
  return { name, recipes, primary, sampler, steps, loras: cleanLoras(input.loras ?? previous?.loras ?? []) };
}
function cleanLoras(loras, most = 15, edge = 10) {
  if (!Array.isArray(loras) || loras.length > most) throw fail(400, `A model preset holds up to ${most} LoRAs.`);
  return loras.map(row => {
    if (!plain(row) || Object.keys(row).some(key => !['name', 'strengthModel', 'strengthClip', 'phase'].includes(key)) || !file(row.name)) throw fail(400, 'Each LoRA needs its file name.');
    const weight = (value, fallback) => value === undefined ? fallback : Number.isFinite(value) && value >= -edge && value <= edge ? Math.round(value * 1000) / 1000 : (() => { throw fail(400, `LoRA weights go from -${edge} to ${edge}.`); })();
    const strengthModel = weight(row.strengthModel, 1);
    return { name: row.name, strengthModel, ...(row.strengthClip !== undefined ? { strengthClip: weight(row.strengthClip, 0) } : {}), ...(row.phase ? { phase: String(row.phase).slice(0, 8) } : {}) };
  });
}

export function createModelPresets({ dataDir }) {
  if (!dataDir) throw new Error('Model presets need the app data folder.');
  const folder = path.join(dataDir, 'model-presets'), place = id => path.join(folder, id + '.json');
  const read = ({ id, createdAt, updatedAt, ...row }) => ({ id, ...clean(row), createdAt, updatedAt });
  async function write(row) {
    const temporary = `${place(row.id)}.${randomUUID()}.tmp`;
    await fs.mkdir(folder, { recursive: true });
    try { await fs.writeFile(temporary, JSON.stringify(row, null, 1) + '\n', { flag: 'wx' }); await replaceAtomicFile(temporary, place(row.id)); } finally { await fs.unlink(temporary).catch(() => {}); }
    return row;
  }
  // Until 2026-12-26 they were one list in one file, which only the app could read. Each becomes its own file, then the list goes.
  let moved;
  const moveOld = () => moved ??= (async () => {
    const old = path.join(dataDir, 'video-model-presets.json');
    let kept; try { kept = JSON.parse(await fs.readFile(old, 'utf8')); } catch (error) { if (error.code === 'ENOENT') return; throw error; }
    for (const row of Array.isArray(kept?.items) ? kept.items : []) await write(read(row));
    await fs.unlink(old);
  })().catch(error => { moved = undefined; throw error; });
  async function all() {
    await moveOld();
    const names = await fs.readdir(folder).catch(error => { if (error.code === 'ENOENT') return []; throw error; });
    // (A file that cannot be read as a preset is left where it is and out of the list.)
    const rows = await Promise.all(names.filter(name => /^[0-9a-f-]{36}\.json$/.test(name)).map(async name => { try { const row = read(JSON.parse(await fs.readFile(path.join(folder, name), 'utf8'))); return row.id + '.json' === name ? row : null; } catch { return null; } }));
    return rows.filter(Boolean).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  }
  const one = async id => (await all()).find(row => row.id === id), known = row => { if (!row) throw fail(404, 'That model preset does not exist.'); return row; };
  return {
    /** Those of one kind, or all. */
    async list(kind) { return { items: (await all()).filter(row => !kind || row.kind === kind) }; },
    async get(id) { return await one(id) || null; },
    async create(input) {
      if ((await all()).length >= LIMIT) throw fail(409, `Keep up to ${LIMIT} model presets.`);
      const now = new Date().toISOString();
      return write({ id: randomUUID(), ...clean(input), createdAt: now, updatedAt: now });
    },
    async update(id, input) {
      const { id: _, createdAt, updatedAt, ...before } = known(await one(id));
      return write({ id, ...clean(input, before), createdAt, updatedAt: new Date().toISOString() });
    },
    async remove(id) { known(await one(id)); await fs.unlink(place(id)); return { removed: id }; },
  };
}

// The settings a preset puts into one H3 video: its file, its sampler, its steps where the profile lets steps change, and
// its LoRAs. The rest (text encoder, VAEs) stays as the recipe's own defaults. A preset not made for this way gives nothing.
export function videoPresetSettings(preset, recipe) {
  if (!preset || !recipe || !preset.recipes?.includes(recipe.id)) return null;
  const fixed = recipe.id === 'fasth3-omni';   // FastH3 Omni always runs its 8 fixed steps
  return {
    models: { ...(recipe.defaults?.models || {}), primary: preset.primary },
    ...(preset.sampler ? { sampler: preset.sampler } : {}),
    ...(!fixed && Number.isInteger(preset.steps) ? { steps: preset.steps } : {}),
    ...(preset.loras?.length ? { loras: preset.loras.map(row => ({ ...row })) } : {}),
  };
}
