// The models a person can make with, as one list for each kind of thing: every downloaded model file with its name, picture and
// family from the library, the way it is made (its recipe) and that way's own steps and guidance, and the models saved with their
// values (backend/model-presets.mjs). A model that cannot be used is listed too, with why. The canvas, Create and the AI tools
// all choose from here; nothing is guessed from a file's name — a family the library does not know is asked of the person.
import { FAMILY_RECIPES, SOUND_RECIPE, VIDEO_WAYS } from '../shared/model-choice.js';
import { presentationFromAsset } from '../shared/composer-lora-assets.js';
import { fail } from './app-error.mjs';

const key = value => String(value || '').replaceAll('\\', '/').toLowerCase();
const stem = value => String(value || '').replaceAll('\\', '/').split('/').at(-1).replace(/\.(safetensors|gguf|ckpt|pt|pth|bin)$/i, '');
// Models of solid things lie in the same folder as those of pictures, and no recipe here makes a picture with them.
const SOLID = /^(trellis|pixal3d|hunyuan3d|triposg)/i;
const EDITS = [{ engine: '', recipe: '' }, { engine: 'flux3-reference-edit', recipe: 'flux3-image-klein' }, { engine: 'ideogram-reference-edit', recipe: 'ideogram4.6' }, { engine: 'reference-edit', recipe: 'qwen-image-2.1' }];

export function createModelChoices({ imageCatalog, videoCatalog, musicCatalog, listModels, presets }) {
  /** The library's files of the kinds a thing is made with, found by the name ComfyUI gives them. */
  let reading = null;
  const shelf = () => reading ||= readShelf().finally(() => { reading = null; });
  async function readShelf() {
    const rows = [];
    for (const group of ['diffusion', 'checkpoints']) for (let offset = 0; ;) {
      const page = await listModels({ group, offset, limit: 120 });
      rows.push(...page.items.filter(row => row.path));
      offset += page.items.length;
      if (!page.items.length || offset >= page.total) break;
    }
    return name => { const end = '/' + key(name); return rows.find(row => key(row.path).endsWith(end)); };
  }
  const shown = (name, asset) => {
    const look = asset ? presentationFromAsset(asset) : {}, { group = '', family = '' } = asset || {}, base = asset?.base && asset.base !== 'Unknown' ? asset.base : asset?.metadataSummary?.baseModel || '';
    return { file: name, name: look.displayName && look.displayName !== asset.file ? look.displayName : stem(name), version: look.version || '', family: base, group, code: family, bytes: asset?.sizeBytes || 0, picture: look.previewUrl?.startsWith('/api/civitai/media/') ? look.previewUrl + '/thumbnail' : look.previewUrl || '', purposes: asset?.purposes || [] };
  };
  /** The file a way uses by itself goes by the way's own name, as everywhere else in the app. */
  const called = way => String(way.name || way.id).split(' · ')[0], usual = way => way ? { name: called(way) } : {};
  const told = ({ group, code, purposes, ...row }) => row;
  const saved = async (kind, build) => (await presets.list(kind)).items.flatMap(row => { const made = build(row); return made ? [{ ...made, id: 'preset:' + row.id, preset: row.id, name: row.name }] : []; });

  /** Whether only choosing is left: there are as many files that fit as the way needs. */
  const toChoose = ({ missingSelections: missing = [], suggestedModels: fit = [] }) => missing.length > 0 && fit.length >= Math.max(1, missing.filter(name => name === 'primary' || name === 'secondary').length);
  /** A way without its model file yet, or whose files are here but not chosen: shown with why, and in Create it can be opened to choose them. */
  const unready = (recipe, create) => ({ id: 'recipe:' + recipe.id, file: '', name: called(recipe), version: '', family: '', bytes: 0, picture: '', standard: true, why: recipe.available && toChoose(recipe) ? 'choose-files' : 'not-ready', reason: recipe.reason || recipe.setupReason || '', ...(create ? { open: true } : {}) });

  async function pictures(env, create) {
    const [catalog, find] = await Promise.all([imageCatalog(env), shelf()]), recipes = new Map(catalog.recipes.map(row => [row.id, row]));
    const files = new Map();
    for (const recipe of catalog.recipes) for (const name of recipe.modelFields?.modelName?.choices || recipe.modelChoices || []) {
      const row = files.get(name) || { name, recipes: [] }; row.recipes.push(recipe.id); files.set(name, row);
    }
    const makes = (id, checkpoint) => { const recipe = recipes.get(id), { steps, cfg, sampler, scheduler } = recipe?.defaults || {}; return { recipe: id, steps, cfg, ...(sampler ? { sampler, scheduler } : {}), checkpoint, ...(!recipe?.available || !recipe.defaultReady || recipe.setupRequired ? { why: 'not-ready', reason: recipe?.reason || recipe?.setupReason || '' } : {}) }; };
    // (The second model of a way that needs two makes nothing by itself.)
    const second = new Set(catalog.recipes.map(recipe => recipe.secondModel).filter(Boolean).map(key));
    const items = [...files.values()].filter(row => !SOLID.test(stem(row.name)) && !second.has(key(row.name))).map(({ name, recipes: takes }) => {
      const look = shown(name, find(name)), standard = takes.find(id => key(recipes.get(id).modelFields?.modelName?.selected) === key(name));
      const own = standard || FAMILY_RECIPES[look.group]?.[look.code], id = takes.includes(own) ? own : '';
      return { id: 'file:' + name.replaceAll('\\', '/'), ...told(look), ...usual(recipes.get(standard)), standard: Boolean(standard), ...(id ? makes(id, Boolean(recipes.get(id).modelSelection)) : look.code && look.code !== 'OTHER' ? { why: 'no-way' } : { why: 'unknown-family', ways: takes }) };
    });
    for (const recipe of catalog.recipes) if (!recipe.modelSelection && !items.some(row => row.standard && row.recipe === recipe.id)) items.push({ ...unready(recipe, create), recipe: recipe.id });
    const mine = await saved('image', row => { const file = items.find(item => key(item.file) === key(row.primary)); const { ways: _, why: __, reason: ___, ...look } = file || { file: row.primary, name: '', family: '', picture: '', bytes: 0 };
      // (One kept in a node may be of a way this app does not make with yet, or of none anybody told it.)
      const made = recipes.has(row.recipeId) ? makes(row.recipeId, row.source === 'checkpoint') : row.recipeId ? { why: 'no-way' } : { why: 'unknown-family', ways: [...recipes.keys()] };
      const files = { ...(row.clips[0] ? { clipName1: row.clips[0] } : {}), ...(row.clips[1] ? { clipName2: row.clips[1] } : {}), ...(row.vae ? { vaeName: row.vae } : {}) };
      return { ...look, ...made, standard: false, steps: row.steps, cfg: row.cfg, ...(row.sampler ? { sampler: row.sampler } : {}), ...(row.scheduler ? { scheduler: row.scheduler } : {}), loras: row.loras, ...(Object.keys(files).length ? { files } : {}), ...(file ? {} : { why: 'file-gone' }) }; });
    return { items, mine, recipes: catalog.recipes.map(row => { const { steps, cfg, sampler, scheduler } = row.defaults || {}; return { id: row.id, name: called(row), steps, cfg, sampler, scheduler }; }), samplers: catalog.options?.samplers || [], schedulers: catalog.options?.schedulers || [] };
  }
  async function edits(env, _create, made = pictures(env)) {
    const { items } = await made;
    return { items: EDITS.map(({ engine, recipe }) => { const model = items.find(row => row.standard && row.recipe === recipe);
      return { id: 'engine:' + engine, engine, recipe, file: model?.file || '', name: model?.name || '', version: model?.version || '', family: model?.family || '', bytes: model?.bytes || 0, picture: model?.picture || '', ...(engine && (!model || model.why) ? { why: 'not-ready', reason: model?.reason || '' } : {}) }; }), mine: [] };
  }
  async function videos(env, create) {
    const [catalog, find] = await Promise.all([videoCatalog(env), shelf()]), ways = catalog.recipes.filter(row => VIDEO_WAYS[row.id]), more = create ? catalog.recipes.filter(row => !VIDEO_WAYS[row.id]) : [];
    const names = [...new Set((create ? ways : catalog.recipes).flatMap(row => row.models?.primary || []))];
    const steps = list => { const free = list.find(row => row.limits?.steps?.min !== row.limits?.steps?.max) || list[0]; return { steps: free.defaults?.steps, fixedSteps: free.limits?.steps?.min === free.limits?.steps?.max, ...(free.limits?.steps ? { range: [free.limits.steps.min, free.limits.steps.max] } : {}) }; };
    const items = names.flatMap(name => {
      const look = shown(name, find(name)), takes = ways.filter(row => row.models?.primary?.includes(name));
      if (!takes.length && !look.purposes.includes('video')) return [];
      const standard = takes.find(row => key(row.defaults?.models?.primary) === key(name)), able = takes.filter(row => row.available && !row.setupRequired);
      return [{ id: 'file:' + name.replaceAll('\\', '/'), ...told(look), ...usual(standard), standard: Boolean(standard), recipes: takes.map(row => row.id), ...(able.length ? steps(able) : takes.length ? { why: 'not-ready', reason: takes[0].reason || takes[0].setupReason || '' } : { why: 'no-way' }) }];
    });
    for (const recipe of [...ways, ...more]) if (!items.some(row => row.standard && row.recipes.includes(recipe.id))) {
      const file = recipe.defaults?.models?.primary || '', here = file && recipe.available && !recipe.setupRequired;
      items.push({ ...(here ? { id: 'recipe:' + recipe.id, ...told(shown(file, find(file))), name: called(recipe), standard: true, ...steps([recipe]) } : unready(recipe, create)), recipes: [recipe.id] });
    }
    const mine = await saved('video', row => { const file = items.find(item => key(item.file) === key(row.primary)), able = ways.filter(way => row.recipes.includes(way.id)), own = able.length ? steps(able) : {}; return { ...(file || { file: row.primary, family: '', picture: '', bytes: 0 }), standard: false, recipes: row.recipes, ...own, ...(own.fixedSteps || !row.steps ? {} : { steps: row.steps }), sampler: row.sampler, loras: row.loras, ...(file ? {} : { why: 'file-gone' }) }; });
    return { items, mine, samplers: catalog.options?.samplers || [] };
  }
  async function songs(env, create) {
    const [catalog, find] = await Promise.all([musicCatalog(env), shelf()]);
    // Create writes songs; a sound effect is made on the canvas and in the sound tools.
    const items = catalog.recipes.filter(row => !row.repaints && (!create || row.id !== SOUND_RECIPE)).map(row => { const file = row.defaults?.checkpoint || row.models?.[0] || '';
      return { id: 'recipe:' + row.id, recipe: row.id, ...told(shown(file, find(file))), family: '', name: row.name || row.id, standard: true, steps: row.defaults?.steps, ...(row.ready ? {} : { why: 'not-ready', reason: row.reason || '', ...(create ? { open: true } : {}) }) }; });
    const mine = await saved('music', row => { const model = items.find(item => item.recipe === row.recipeId); return model && { ...model, standard: false, steps: row.steps }; });
    return { items, mine, repaints: catalog.recipes.some(row => row.repaints && row.repaint?.ready) };
  }
  const lists = { image: pictures, edit: edits, video: videos, music: songs };
  return {
    /** Every kind at once, as a canvas needs them; a kind that cannot be read is left out. */
    async all(env) {
      const image = pictures(env), kinds = Object.entries({ image, edit: edits(env, false, image), video: videos(env), music: songs(env) });
      const read = await Promise.allSettled(kinds.map(([, list]) => list)), here = kinds.flatMap(([kind], index) => read[index].status === 'fulfilled' ? [[kind, { kind, ...read[index].value }]] : []);
      if (!here.length) throw read[0].reason;
      return Object.fromEntries(here);
    },
    /** `create`: for the Create screens, which make with more ways of video than a card does and can open a way that is not ready. */
    async list(env, kind, create = false) { if (!lists[kind]) throw fail(400, 'Choose image, edit, video or music models.'); return { kind, ...await lists[kind](env, create) }; },
  };
}
