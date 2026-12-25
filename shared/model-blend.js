// Several models of one family used as one at a ratio, without making a new model file. The ratio is ten parts over two or three
// files, and the first is the model the picture is otherwise made with (settings.modelName). It is kept with the picture's
// settings as `blend: [{name, share}, …]`, so that the same picture can be made again. While no ratio is chosen every share is 0.
export const BLEND_PARTS = 10, BLEND_MODELS = 3;
const path = value => String(value || '').replaceAll('\\', '/').toLowerCase();

/** The rows as they may be kept, or null: two or three different files with whole parts that make ten, or none chosen yet. */
export function blendRows(value) {
  if (!Array.isArray(value) || value.length < 2 || value.length > BLEND_MODELS) return null;
  const rows = value.map(row => ({ name: row?.name, share: row?.share }));
  if (rows.some(({ name, share }) => typeof name !== 'string' || !name.trim() || name.length > 1024 || !Number.isInteger(share) || share < 0)) return null;
  const sum = rows.reduce((total, row) => total + row.share, 0);
  return new Set(rows.map(row => path(row.name))).size === rows.length && (sum === 0 || sum === BLEND_PARTS) ? rows : null;
}
export const blendChosen = rows => Boolean(rows?.some(row => row.share > 0));
export const sharesOf = rows => rows.map(row => row.share);
/** The blend a draft may keep: one that starts with the draft's own model. */
export function blendOf({ blend, modelName } = {}) {
  const rows = blendRows(blend);
  return rows && path(rows[0].name) === path(modelName) ? rows : undefined;
}
/** The blend with another model at a place (or without that place, for no name); undefined once a single model is left. */
export function blendWith(rows, at, name) {
  const next = [...rows];
  if (name) next[at] = { name, share: rows[at]?.share ?? 0 }; else next.splice(at, 1);
  const kept = next.filter((row, i) => !name || i === at || path(row.name) !== path(name));
  return kept.length < 2 ? undefined : kept.length === rows.length ? kept : withShares(kept);
}
export const withShares = (rows, shares) => rows.map((row, i) => ({ name: row.name, share: shares ? shares[i] : 0 }));
export const cellKey = shares => shares.join('-');
/** How a ratio is drawn as a taste: enough steps for the picture to stand, and the smallest size its family still draws well at. */
export function cellSize({ width, height, recipeId, generation }) {
  const scale = Math.min(1, Math.sqrt((recipeId === 'sdxl-checkpoint' ? 896 * 640 : 640 * 448) / (width * height)));
  const side = value => Math.max(256, Math.round(value * scale / 32) * 32);
  return { width: side(width), height: side(height), steps: Math.min(12, generation.steps) };
}

/** Every ratio of two (11) or three (66) models, as shares. */
export function blendCells(count) {
  const cells = [];
  for (let a = BLEND_PARTS; a >= 0; a--) {
    if (count === 2) cells.push([a, BLEND_PARTS - a]);
    else for (let b = BLEND_PARTS - a; b >= 0; b--) cells.push([a, b, BLEND_PARTS - a - b]);
  }
  return cells;
}
/** The order they are drawn in: the whole triangle in broad steps first, then what lies between. */
export function blendOrder(cells) {
  const between = shares => shares.every(share => share % 2 === 0) ? 0 : 1;
  return [...cells].sort((a, b) => between(a) - between(b) || Math.max(...b) - Math.max(...a));
}
export const modelStemOf = name => String(name || '').replaceAll('\\', '/').split('/').at(-1).replace(/\.(safetensors|gguf|ckpt|pt|pth|bin)$/i, '');
/** "adonisAnima 5 · HomoFidelis 3" — what is written beside a blend everywhere. */
export const blendText = (rows, nameOf = modelStemOf) => rows.filter(row => row.share).map(row => `${nameOf(row.name)} ${row.share}`).join(' · ');

/** The blend a saved picture's workflow was made with, or undefined: one chain of ModelMergeSimple whose shares are whole parts of ten. */
export function blendOfPrompt(prompt) {
  const nodes = Object.values(prompt || {}), at = link => Array.isArray(link) ? prompt[link[0]] : undefined, merge = node => node?.class_type === 'ModelMergeSimple';
  const last = nodes.filter(node => merge(node) && !nodes.some(other => merge(other) && [other.inputs.model1, other.inputs.model2].some(link => at(link) === node)));
  if (last.length !== 1) return undefined;
  const rows = [], add = (node, share) => {
    const { unet_name, ckpt_name, source_kind, checkpoint_name, diffusion_name } = node?.inputs || {};
    rows.unshift({ name: unet_name || ckpt_name || (source_kind === 'checkpoint' ? checkpoint_name : diffusion_name), share: Math.round(share * 1e6) / 1e6 });
  };
  let node = last[0], left = BLEND_PARTS;
  for (; merge(node) && rows.length < BLEND_MODELS; node = at(node.inputs.model1)) { add(at(node.inputs.model2), left * (1 - node.inputs.ratio)); left *= node.inputs.ratio; }
  add(node, left);
  return blendRows(rows) ?? undefined;
}
