// Video model presets: a person's own H3 checkpoint (a fine-tune or merge such as H3 Eros Max) saved under a name with
// the sampler, steps and LoRAs it wants, so it can be chosen again in the video composer and on Director video cards.
// A preset only names files ComfyUI already lists; it never downloads, moves or checks a file's architecture. Which H3
// way it is used for (reference pictures = FastH3 Omni, a starting picture or words = MiniMax H3) is the person's choice.
import { isObject as plain } from './plain-values.mjs';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fail as appFail } from './app-error.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';

export const VIDEO_PRESET_RECIPES = Object.freeze(['fasth3-omni', 'minimax-h3']);
const LIMIT = 100;
const fail = (statusCode, message) => appFail(statusCode, message, 'video_model_preset');
const file = value => typeof value === 'string' && value.length > 0 && value.length <= 1000 && !value.includes('\0');

function clean(input, previous) {
  if (!plain(input) || Object.keys(input).some(key => !['name', 'recipes', 'primary', 'sampler', 'steps', 'loras'].includes(key))) throw fail(400, 'Unsupported video model preset fields.');
  const name = String(input.name ?? previous?.name ?? '').trim().replace(/\s+/g, ' ');
  if (!name || name.length > 60) throw fail(400, 'Give the model preset a name of up to 60 characters.');
  const recipes = [...new Set(input.recipes ?? previous?.recipes ?? [])];
  if (!recipes.length || recipes.some(id => !VIDEO_PRESET_RECIPES.includes(id))) throw fail(400, 'Choose at least one H3 way: FastH3 Omni (reference pictures) or MiniMax H3 (starting picture or words).');
  const primary = input.primary ?? previous?.primary;
  if (!file(primary)) throw fail(400, 'Choose the H3 model file of this preset.');
  const sampler = input.sampler ?? previous?.sampler ?? '';
  if (typeof sampler !== 'string' || sampler.length > 64 || sampler && !/^[a-z0-9_]+$/i.test(sampler)) throw fail(400, 'Choose a sampler by its ComfyUI name.');
  const steps = input.steps === undefined ? previous?.steps ?? null : input.steps;
  if (steps !== null && (!Number.isInteger(steps) || steps < 2 || steps > 60)) throw fail(400, 'Steps must be a whole number from 2 to 60.');
  const loras = input.loras ?? previous?.loras ?? [];
  if (!Array.isArray(loras) || loras.length > 15) throw fail(400, 'A model preset holds up to 15 LoRAs.');
  const keptLoras = loras.map(row => {
    if (!plain(row) || Object.keys(row).some(key => !['name', 'strengthModel', 'strengthClip', 'phase'].includes(key)) || !file(row.name)) throw fail(400, 'Each LoRA needs its file name.');
    const weight = (value, fallback) => value === undefined ? fallback : Number.isFinite(value) && value >= -10 && value <= 10 ? Math.round(value * 1000) / 1000 : (() => { throw fail(400, 'LoRA weights go from -10 to 10.'); })();
    const strengthModel = weight(row.strengthModel, 1);
    return { name: row.name, strengthModel, ...(row.strengthClip !== undefined ? { strengthClip: weight(row.strengthClip, 0) } : {}), ...(row.phase ? { phase: String(row.phase).slice(0, 8) } : {}) };
  });
  return { name, recipes, primary, sampler, steps, loras: keptLoras };
}

export function createVideoModelPresets({ dataDir }) {
  if (!dataDir) throw new Error('Video model presets need the app data folder.');
  const target = path.join(dataDir, 'video-model-presets.json');
  let items = null, writing = Promise.resolve();
  async function load() {
    if (items) return items;
    try {
      const kept = JSON.parse(await fs.readFile(target, 'utf8'));
      items = Array.isArray(kept?.items) ? kept.items.filter(row => plain(row) && typeof row.id === 'string').map(({ id, createdAt, updatedAt, ...row }) => { try { return { id, ...clean(row), createdAt, updatedAt }; } catch { return null; } }).filter(Boolean) : [];
    } catch (error) { if (error.code !== 'ENOENT') throw error; items = []; }
    return items;
  }
  function save() {
    const body = JSON.stringify({ format: 1, items }, null, 1);
    writing = writing.catch(() => {}).then(async () => {
      await fs.mkdir(dataDir, { recursive: true });
      const temporary = `${target}.${randomUUID()}.tmp`;
      try { await fs.writeFile(temporary, body, { flag: 'wx' }); await replaceAtomicFile(temporary, target); } finally { await fs.unlink(temporary).catch(() => {}); }
    });
    return writing;
  }
  const copy = row => structuredClone(row);
  return {
    async list() { return { items: (await load()).map(copy) }; },
    async get(id) { const row = (await load()).find(item => item.id === id); return row ? copy(row) : null; },
    async create(input) {
      const list = await load(); if (list.length >= LIMIT) throw fail(409, `Keep up to ${LIMIT} video model presets.`);
      const now = new Date().toISOString(), row = { id: randomUUID(), ...clean(input), createdAt: now, updatedAt: now };
      list.push(row); await save(); return copy(row);
    },
    async update(id, input) {
      const list = await load(), at = list.findIndex(item => item.id === id); if (at < 0) throw fail(404, 'That video model preset does not exist.');
      list[at] = { ...list[at], ...clean(input, list[at]), updatedAt: new Date().toISOString() }; await save(); return copy(list[at]);
    },
    async remove(id) {
      const list = await load(), at = list.findIndex(item => item.id === id); if (at < 0) throw fail(404, 'That video model preset does not exist.');
      list.splice(at, 1); await save(); return { removed: id };
    },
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
