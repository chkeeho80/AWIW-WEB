// The ratios of a blend as small pictures, so that a person can choose one by looking (Create › Image, "mix with other models").
// It is the picture's own workflow up to its prompt, LoRAs and VAE, ending in the AWIW node that draws every ratio with the models
// loaded once. The pictures lie in ComfyUI's temporary folder, are nobody's results, and are asked for by job and ratio.
import { randomUUID } from 'node:crypto';
import { BLEND_PARTS, blendCells, blendOrder, blendRows, cellKey, cellSize, withShares } from '../shared/model-blend.js';
import { withComposerHint } from './comfy-composer-hints.mjs';
import { validatePrompt } from './comfy-workflows.mjs';
import { fail } from './app-error.mjs';

const PREFIX = 'Anythingwhatiwant_', NODE = PREFIX + 'ModelBlendCells', FOLDER = 'awiw-model-blend';
/** The ratios asked for, or all of them, in drawing order. */
export function cellsOf(rows, wanted) {
  const all = blendCells(rows.length), known = new Set(all.map(cellKey));
  if (wanted === undefined) return blendOrder(all);
  if (!Array.isArray(wanted) || !wanted.length || wanted.length > all.length || new Set(wanted).size !== wanted.length || wanted.some(key => !known.has(key)))
    throw fail(400, `Name each ratio once as parts of ${BLEND_PARTS}, such as ${cellKey(all[1])}.`, 'invalid_blend');
  return wanted.map(key => key.split('-').map(Number));
}

/** Turns the prompt of one blended picture into the prompt that draws its cells. */
export function blendCellsPrompt({ prompt, settings }, cells, run) {
  const rows = Object.entries(prompt), idOf = type => rows.find(([, node]) => node.class_type === type)?.[0];
  const one = Object.fromEntries(['ModelStudio', 'LoRAStudio', 'PromptEncoder', 'EmptyLatentStudio', 'SamplerStudio', 'VAEDecodeStudio', 'ModelSamplingAuraFlow']
    .map(name => [name, idOf(name === 'ModelSamplingAuraFlow' ? name : PREFIX + name)]));
  const sampler = prompt[one.SamplerStudio].inputs, checkpoint = prompt[one.ModelStudio].inputs.source_kind === 'checkpoint';
  const { width, height, steps } = cellSize(settings);
  const kept = structuredClone(prompt), used = {};
  // The first model goes into the LoRAs alone; the others are loaded beside it and mixed in the node.
  kept[one.LoRAStudio].inputs.model = [one.ModelStudio, 0];
  Object.assign(kept[one.EmptyLatentStudio].inputs, { manual_width: width, manual_height: height });
  const loader = name => ({ class_type: checkpoint ? 'CheckpointLoaderSimple' : 'UNETLoader',
    inputs: checkpoint ? { ckpt_name: name } : { unet_name: name, weight_dtype: prompt[one.ModelStudio].inputs.weight_dtype } });
  settings.blend.slice(1).forEach((row, index) => { kept['blend' + (index + 2)] = loader(row.name); });
  kept.cells = { class_type: NODE, inputs: { model: sampler.model, ...Object.fromEntries(settings.blend.slice(1).map((_, index) => ['model_' + (index + 2), ['blend' + (index + 2), 0]])),
    positive: sampler.positive, negative: sampler.negative, vae: prompt[one.VAEDecodeStudio].inputs.vae, latent_image: sampler.latent_image,
    cells: cells.map(cellKey).join(','), run, seed: settings.generation.seed, steps,
    cfg: settings.generation.cfg, sampler_name: settings.generation.sampler, scheduler: settings.generation.scheduler } };
  const keep = id => { if (used[id]) return; used[id] = kept[id]; for (const value of Object.values(kept[id].inputs)) if (Array.isArray(value) && typeof value[0] === 'string' && kept[value[0]]) keep(value[0]); };
  keep('cells');
  validatePrompt(used);
  return used;
}

export function createComfyImageBlend({ prepare, getEnvironment, request, submit, getJob }) {
  async function start(environmentId, body = {}) {
    const rows = blendRows(body.settings?.blend);
    if (!rows) throw fail(400, 'Choose two or three models of one family to mix.', 'invalid_blend');
    const cells = cellsOf(rows, body.cells), whole = [BLEND_PARTS - rows.length + 1, ...rows.slice(1).map(() => 1)];
    const { includeRefiner, refiner, includeUpscale, upscale, fromCell, ...settings } = body.settings;
    // Compiled at a ratio that holds every model, so that each file is checked as for a real picture.
    const prepared = await prepare(environmentId, { ...body, settings: { ...settings, blend: withShares(rows, whole) } });
    const run = randomUUID();
    try {
      const result = await submit(getEnvironment(environmentId), { prompt: blendCellsPrompt(prepared, cells, run), name: 'Model blend ratios',
        image: { settings: { ...prepared.settings, blend: withShares(rows) }, recipeId: prepared.recipeId, purpose: 'blend' },
        ...(prepared.executionBinding === undefined ? {} : { executionBinding: prepared.executionBinding }) });
      return { promptId: result.prompt_id, cells: cells.map(cellKey), settings: prepared.settings };
    } catch (error) {
      if (!String(error.message).includes(NODE)) throw error;
      throw withComposerHint(fail(409, 'This needs the newer AWIW nodes. Update them in Workspace and restart ComfyUI.'), { reasonCode: 'imageAwiwNodesRestart' });
    }
  }
  async function owned(environmentId, promptId) {
    const job = await getJob(environmentId, promptId);
    if (job.purpose !== 'blend') throw fail(404, 'This is not a job that draws the ratios of a blend.');
    return { job, inputs: Object.values(job.prompt).find(node => node.class_type === NODE).inputs };
  }
  /** How far it is: the ratios drawn so far, which can be asked for already. */
  async function status(environmentId, promptId) {
    const { job, inputs } = await owned(environmentId, promptId), cells = inputs.cells.split(','), node = job.progress?.node;
    const drawn = job.status === 'complete' ? cells.length : node?.id === 'cells' && node.max === cells.length ? Math.min(cells.length, node.value || 0) : 0;
    return { promptId, status: job.status, cells, drawn, ...(job.error ? { error: job.error } : {}) };
  }
  async function picture(environmentId, promptId, key) {
    const { inputs } = await owned(environmentId, promptId);
    if (!inputs.cells.split(',').includes(key)) throw fail(404, 'This ratio was not asked for.');
    const query = new URLSearchParams({ filename: key + '.jpg', subfolder: `${FOLDER}/${inputs.run}`, type: 'temp' });
    const file = await request(getEnvironment(environmentId), `view?${query}`, { binary: true, maxBytes: 4 * 1024 * 1024, reportErrors: false });
    return { buffer: file.buffer, mime: 'image/jpeg' };
  }
  /** The same picture as an AI is shown it. */
  async function preview(environmentId, promptId, key) {
    const { buffer } = await picture(environmentId, promptId, key);
    return { environmentId, promptId, cell: key, preview: (await (await import('./bounded-image-preview.mjs')).boundedWebpPreview(buffer)).preview };
  }
  return { start, status, picture, preview };
}
