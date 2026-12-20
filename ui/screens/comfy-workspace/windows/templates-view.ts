// The new workflow window's rules (W19·W20), apart from drawing: the recommended size (an upscaled export keeps its
// evidence and gets an editable base size), the upscale result, the extension's catalog check, whether the form can be
// sent, what is sent and whether the answer confirms it. Rebuilt from src/comfy-workflow-resolution.js and the rules
// inside src/comfy-workflow-templates.js (2026-12-20, round 6).
import { matchCatalogName } from '../../../../shared/comfy-metadata-workflow.js';

export const isWorkflowDimension = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 512 && (value as number) <= 2048 && (value as number) % 64 === 0;
const sourceDimension = (value: unknown) => Number.isSafeInteger(value) && (value as number) > 0 && (value as number) <= 1_000_000;
const pair = (width: unknown, height: unknown) => sourceDimension(width) && sourceDimension(height);

type Recommended = { width: number; height: number; sourceWidth?: number; sourceHeight?: number; exact: boolean; origin: 'default' | 'generation' | 'image' };
function recommendWorkflowResolution({ sourceWidth, sourceHeight, width, height, dimensionsOrigin = 'generation', recipeId = '', defaultWidth = 1024, defaultHeight = 1024 }:
  { sourceWidth?: number; sourceHeight?: number; width?: number; height?: number; dimensionsOrigin?: string; recipeId?: string; defaultWidth?: number; defaultHeight?: number } = {}): Recommended {
  const source = pair(sourceWidth, sourceHeight) ? { sourceWidth, sourceHeight } : {};
  const provided = pair(width, height), image = pair(sourceWidth, sourceHeight);
  const origin = provided ? (dimensionsOrigin === 'image' ? 'image' : 'generation') : image ? 'image' : 'default';
  if (origin === 'default') return { width: isWorkflowDimension(defaultWidth) ? defaultWidth : 1024, height: isWorkflowDimension(defaultHeight) ? defaultHeight : 1024, ...source, exact: true, origin };
  const referenceWidth = (provided ? width : sourceWidth) as number, referenceHeight = (provided ? height : sourceHeight) as number;
  if (origin === 'generation' && isWorkflowDimension(referenceWidth) && isWorkflowDimension(referenceHeight)) return { width: referenceWidth, height: referenceHeight, ...source, exact: true, origin };
  const ratio = referenceWidth / referenceHeight, sd15 = recipeId === 'sd15-checkpoint';
  const shortEdge = sd15 ? 512 : 1024, maxEdge = sd15 ? 768 : 1536;
  const preferredEdge = Math.max(512, Math.min(maxEdge, Math.max(referenceWidth, referenceHeight), shortEdge * Math.max(ratio, 1 / ratio)));
  // Search the allowed grid rather than rounding the two sides independently: the ratio close, a practical size for the family.
  let best = { width: 512, height: 512, score: Infinity };
  for (let w = 512; w <= maxEdge; w += 64) for (let h = 512; h <= maxEdge; h += 64) {
    const score = 4 * Math.abs(Math.log((w / h) / ratio)) + Math.abs(Math.log(Math.max(w, h) / preferredEdge));
    if (score < best.score) best = { width: w, height: h, score };
  }
  return { width: best.width, height: best.height, ...source, exact: best.width === referenceWidth && best.height === referenceHeight, origin };
}

export function workflowUpscaleDimensions(width: number, height: number, target: string) {
  const longEdge = target === '2k' ? 2048 : target === '4k' ? 4096 : 0;
  if (!isWorkflowDimension(width) || !isWorkflowDimension(height) || !longEdge || longEdge <= Math.max(width, height)) return null;
  const scale = longEdge / Math.max(width, height);
  if (scale > 8) return null;
  return { width: Math.round(width * scale), height: Math.round(height * scale), longEdge, scale };
}

export const RESOLUTIONS: [string, string][] = [['512x512', 'square'], ['1024x1024', 'square'], ['832x1216', 'portrait'], ['1216x832', 'landscape'], ['768x1344', 'tall'], ['1344x768', 'wide'], ['1536x1536', 'squareLarge']];
export const OPTIONS = [
  { id: 'multiline', field: 'useMultilineText', capability: 'optionalMultilineText', help: 'multilineHelp' },
  { id: 'refiner', field: 'useRefiner', capability: 'optionalRefiner', help: 'refinerHelp' },
  { id: 'upscale', field: 'useUpscale', capability: 'optionalUpscale', help: 'upscaleHelp' },
] as const;
type OptionField = typeof OPTIONS[number]['field'];
const FIELDS = ['seed', 'steps', 'cfg', 'sampler', 'scheduler'] as const;
export const NUMERIC = { seed: { min: 0, max: 2 ** 50, step: 1 }, steps: { min: 1, max: 1000, step: 1 }, cfg: { min: 0, max: 100, step: 0.1 } } as const;
/** The model hub bundle each recipe prepares (old openPreparation). */
export const BUNDLES: Record<string, string> = { 'krea2-turbo': 'krea2', 'qwen-image-2.1': 'qwen-image-2.1', 'sd15-checkpoint': 'sd15', 'sdxl-checkpoint': 'sdxl' };

type Component = { kind?: string; label: string; name: string };
type Recipe = {
  id: string; name: string; available: boolean; nodeCount: number; reasonCode?: string; modelHubBundleId?: string; supportsNegativePrompt?: boolean;
  optionalMultilineText?: boolean; optionalRefiner?: boolean; optionalUpscale?: boolean; components: Component[];
  modelSelection?: boolean; modelChoices?: string[]; vaeChoices?: string[]; defaults?: Record<string, unknown>; settingsVersion?: number;
};
export type Catalog = { sessionId: string; catalogToken: string; recipes: Recipe[]; options?: Partial<Record<'loras' | 'samplers' | 'schedulers' | 'vaes', string[]>> };
type LoraRow = { name: string; sourceName: string; title?: string; sub?: string; previewUrl?: string; strengthModel: number; strengthClip: number; skip: boolean };
/** A draft from a picture's record (shared/comfy-metadata-workflow.js). */
type Draft = {
  version: 1; name?: string; source?: { file?: string }; prompt: string; negativePrompt: string; recipeId?: string; modelName?: string; vaeName?: string;
  width?: number; height?: number; dimensionsOrigin?: string; sourceWidth?: number; sourceHeight?: number; generation?: Record<string, unknown>;
  loras: { name?: string; sourceName?: string; strengthModel: number; strengthClip: number }[]; notices?: { code: string; field?: string; name?: string; value?: unknown }[];
};
/** Everything the person chose: kept whole while they prepare models or updates and come back ("Continue workflow creation"). */
export type Form = {
  draft: Draft | null; initialized: boolean; recipeId: string; width: number; height: number; prompt: string; negativePrompt: string; modelName: string; vaeName: string;
  settings: Record<string, number | string>; loras: LoraRow[]; choices: Record<OptionField, boolean>; fixedModelAccepted: boolean; vaeReviewed: boolean;
  recommended: Recommended | null; settingsRequested: boolean; output: { format: string; quality: number; pngCompression: number; embedWorkflow: boolean };
  refiner: { mode: string; strength: number }; upscale: { target: string };
};
export const freshForm = (draft: Draft | null = null): Form => ({
  draft, initialized: false, recipeId: '', width: 1024, height: 1024, prompt: '', negativePrompt: '', modelName: '', vaeName: '', settings: {}, loras: [],
  choices: { useMultilineText: false, useRefiner: false, useUpscale: false }, fixedModelAccepted: false, vaeReviewed: true, recommended: null, settingsRequested: false,
  output: { format: 'png', quality: 95, pngCompression: 4, embedWorkflow: true }, refiner: { mode: 'polish', strength: 0.55 }, upscale: { target: '2k' },
});
/** A draft another screen sent, as the window accepts it (old openFromMetadata): a copied version-1 draft, else null. */
export function acceptDraft(value: unknown): Draft | null {
  const draft = value as Draft | null;
  if (!draft || typeof draft !== 'object' || Array.isArray(draft) || draft.version !== 1 || typeof draft.prompt !== 'string' || typeof draft.negativePrompt !== 'string' || !Array.isArray(draft.loras)) return null;
  try { return JSON.parse(JSON.stringify(draft)); } catch { return null; }
}

const plain = (value: unknown) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const strings = (value: unknown) => Array.isArray(value) && value.every(item => typeof item === 'string' && item.length > 0);
const validWeight = (value: number) => Number.isFinite(value) && value >= -20 && value <= 20;
/** The extension's catalog (discover) as the window trusts it; anything else is "not available". */
export function validCatalog(data: unknown): data is Catalog {
  const value = data as Catalog | null;
  if (typeof value?.sessionId !== 'string' || !value.sessionId || typeof value.catalogToken !== 'string' || !value.catalogToken || !Array.isArray(value.recipes) || !value.recipes.length) return false;
  const badRecipe = (item: Recipe) => !item || typeof item.id !== 'string' || !item.id || typeof item.name !== 'string' || !item.name || typeof item.available !== 'boolean'
    || !Number.isInteger(item.nodeCount) || item.nodeCount < 1 || item.nodeCount > 64 || OPTIONS.some(option => item[option.capability] !== undefined && typeof item[option.capability] !== 'boolean')
    || !Array.isArray(item.components) || item.components.some(part => !part || typeof part.label !== 'string' || typeof part.name !== 'string')
    || (item.modelSelection !== undefined && typeof item.modelSelection !== 'boolean') || (item.modelChoices !== undefined && !strings(item.modelChoices))
    || (item.vaeChoices !== undefined && !strings(item.vaeChoices)) || (item.defaults !== undefined && !plain(item.defaults))
    || (item.settingsVersion !== undefined && (!Number.isInteger(item.settingsVersion) || item.settingsVersion < 1));
  if (value.recipes.some(badRecipe) || new Set(value.recipes.map(item => item.id)).size !== value.recipes.length) return false;
  return value.options === undefined || (plain(value.options) && (['loras', 'samplers', 'schedulers', 'vaes'] as const).every(key => value.options![key] === undefined || strings(value.options![key])));
}

/** What the chosen recipe allows and what the form holds, read together (old selected/configurable/supports/…). */
export function formRules(catalog: Catalog | null, form: Form) {
  const recipe = catalog?.recipes.find(item => item.id === form.recipeId);
  const configurable = recipe?.settingsVersion === 1;
  const supports = (option: typeof OPTIONS[number]) => recipe?.[option.capability] === true && (option.id === 'multiline' || configurable);
  const names = (key: 'loras' | 'samplers' | 'schedulers' | 'vaes') => catalog?.options?.[key] ?? [];
  const modelNames = recipe?.modelChoices ?? [], vaeNames = recipe?.vaeChoices ?? names('vaes');
  const extended = FIELDS.every(field => Object.hasOwn(recipe?.defaults ?? {}, field));
  const upscaleSize = isWorkflowDimension(form.width) && isWorkflowDimension(form.height) ? workflowUpscaleDimensions(form.width, form.height, form.upscale.target) : null;
  const fixedMatches = !form.draft || Boolean(matchCatalogName(form.draft.modelName, (recipe?.components ?? []).filter(part => part.kind === 'model').map(part => part.name)));
  const validOutput = ['png', 'jpeg', 'webp'].includes(form.output.format) && Number.isInteger(form.output.quality) && form.output.quality >= 1 && form.output.quality <= 100
    && Number.isInteger(form.output.pngCompression) && form.output.pngCompression >= 0 && form.output.pngCompression <= 9 && typeof form.output.embedWorkflow === 'boolean';
  const validSettings = !extended ? !form.draft : Object.entries(NUMERIC).every(([field, range]) => {
    const value = form.settings[field] as number;
    return Number.isFinite(value) && value >= range.min && value <= range.max && (field === 'cfg' || Number.isSafeInteger(value));
  }) && names('samplers').includes(String(form.settings.sampler)) && names('schedulers').includes(String(form.settings.scheduler));
  const resolution = form.recommended?.width === form.width && form.recommended?.height === form.height ? 'recommended' : RESOLUTIONS.find(([value]) => value === `${form.width}x${form.height}`)?.[0] ?? 'custom';
  return { recipe, configurable, supports, names, modelNames, vaeNames, extended, upscaleSize, fixedMatches, validOutput, validSettings, resolution };
}
export type Rules = ReturnType<typeof formRules>;

/** The form can be sent (old valid()): the window is ready, the connection too, and every chosen value fits the catalog. */
export function canCreate(rules: Rules, form: Form) {
  const { recipe } = rules;
  if (!recipe?.available || !isWorkflowDimension(form.width) || !isWorkflowDimension(form.height)) return false;
  if (recipe.modelSelection ? !rules.modelNames.includes(form.modelName) : !(rules.fixedMatches || form.fixedModelAccepted)) return false;
  if (!form.vaeReviewed || (form.vaeName && !rules.vaeNames.includes(form.vaeName))) return false;
  if ((recipe.supportsNegativePrompt === false && form.negativePrompt) || !rules.validSettings) return false;
  if (!form.loras.every(row => row.skip || (rules.names('loras').includes(row.name) && validWeight(row.strengthModel) && validWeight(row.strengthClip)))) return false;
  if (form.settingsRequested && !rules.configurable) return false;
  return !rules.configurable || (rules.validOutput && (!form.choices.useRefiner || (Number.isFinite(form.refiner.strength) && form.refiner.strength >= 0 && form.refiner.strength <= 2)) && (!form.choices.useUpscale || Boolean(rules.upscaleSize)));
}

/** What "Create" sends (apply) and the node count the answer must report. */
export function createPayload(catalog: Catalog, rules: Rules, form: Form) {
  const recipe = rules.recipe!;
  const requested = Object.fromEntries(OPTIONS.map(option => [option.field, form.choices[option.field] && rules.supports(option)])) as Record<OptionField, boolean>;
  const payload = {
    sessionId: catalog.sessionId, catalogToken: catalog.catalogToken, recipeId: form.recipeId, width: form.width, height: form.height, prompt: form.prompt, ...requested,
    ...(rules.configurable ? { output: { ...form.output }, ...(requested.useRefiner ? { refiner: { ...form.refiner } } : {}), ...(requested.useUpscale ? { upscale: { ...form.upscale } } : {}) } : {}),
    ...(rules.extended ? { negativePrompt: form.negativePrompt, generation: { ...form.settings }, loras: form.loras.filter(row => !row.skip).map(({ name, strengthModel, strengthClip }) => ({ name, strengthModel, strengthClip })),
      ...(recipe.modelSelection ? { modelName: form.modelName, vaeName: form.vaeName } : {}) } : {}),
  };
  return { payload, requested, nodeCount: recipe.nodeCount + Object.values(requested).filter(Boolean).length };
}
/** The extension's answer confirms exactly what was asked (old create() checks); anything else is "not confirmed". */
export function confirmsCreate(result: Record<string, unknown> | null, catalog: Catalog, rules: Rules, form: Form, sent: ReturnType<typeof createPayload>) {
  const recipe = rules.recipe!, value = (result ?? {}) as Record<string, any>;
  const options = OPTIONS.every(option => value[option.field] === sent.requested[option.field] || (!recipe[option.capability] && !sent.requested[option.field] && value[option.field] === undefined));
  const size = sent.requested.useUpscale ? rules.upscaleSize : null;
  const settings = !rules.configurable || (value.settingsVersion === 1 && Object.entries(form.output).every(([key, item]) => value.output?.[key] === item)
    && (sent.requested.useRefiner ? Object.entries(form.refiner).every(([key, item]) => value.refiner?.[key] === item) : value.refiner === null)
    && (sent.requested.useUpscale ? value.upscale?.target === form.upscale.target && value.upscale?.width === size?.width && value.upscale?.height === size?.height : value.upscale === null));
  return value.sessionId === catalog.sessionId && value.catalogToken === catalog.catalogToken && value.recipeId === form.recipeId && options && settings && value.status === 'created'
    && typeof value.workflowName === 'string' && Boolean(value.workflowName.trim()) && Number.isInteger(value.nodeCount) && value.nodeCount === sent.nodeCount;
}

/** The recipe's starting values (old initializeRecipe): its defaults, the recommended size, and from a draft its settings and matched names. */
export function initializeRecipe(catalog: Catalog, form: Form) {
  const recipe = catalog.recipes.find(item => item.id === form.recipeId), defaults = recipe?.defaults ?? {};
  form.width = (defaults.width as number) ?? 1024; form.height = (defaults.height as number) ?? 1024;
  form.settings = Object.fromEntries(FIELDS.filter(field => Object.hasOwn(defaults, field)).map(field => [field, defaults[field] as number | string]));
  form.modelName = ''; form.vaeName = ''; form.fixedModelAccepted = false; form.vaeReviewed = true;
  const draft = form.draft;
  form.recommended = recommendWorkflowResolution({ ...(draft ? { sourceWidth: draft.sourceWidth, sourceHeight: draft.sourceHeight, width: draft.width, height: draft.height, dimensionsOrigin: draft.dimensionsOrigin } : {}),
    recipeId: form.recipeId, defaultWidth: form.width, defaultHeight: form.height });
  form.width = form.recommended.width; form.height = form.recommended.height;
  if (draft) {
    form.settings = { ...form.settings, ...(draft.generation as Record<string, number | string>) };
    form.modelName = matchCatalogName(draft.modelName, recipe?.modelChoices ?? []);
    form.vaeName = matchCatalogName(draft.vaeName, recipe?.vaeChoices ?? catalog.options?.vaes ?? []);
    form.vaeReviewed = !draft.vaeName || Boolean(form.vaeName) || !recipe?.modelSelection;
  }
  normalizeChoices(catalog, form);
}
/** Options the recipe cannot take are switched off. */
export function normalizeChoices(catalog: Catalog, form: Form) {
  const rules = formRules(catalog, form);
  for (const option of OPTIONS) if (!rules.supports(option)) form.choices[option.field] = false;
}
/** The first catalog read fills the form once (from the draft when there is one); later reads keep it. */
export function fillForm(catalog: Catalog, form: Form) {
  if (form.initialized) { if (!catalog.recipes.some(item => item.id === form.recipeId)) form.recipeId = ''; normalizeChoices(catalog, form); return; }
  const draft = form.draft;
  form.recipeId = draft ? (catalog.recipes.some(item => item.id === draft.recipeId) ? draft.recipeId! : '') : catalog.recipes[0].id;
  initializeRecipe(catalog, form);
  if (draft) {
    form.prompt = draft.prompt; form.negativePrompt = draft.negativePrompt;
    form.loras = draft.loras.map(row => ({ ...row, sourceName: row.sourceName ?? '', name: matchCatalogName(row.name || row.sourceName, catalog.options?.loras ?? []), skip: false }));
  }
  form.initialized = true;
}
/** "Steps · CFG · sampler · scheduler" or the recipe's defaults. */
export const generationValues = (settings: Form['settings']) => FIELDS.map(field => settings[field]).some(value => value !== undefined && value !== '')
  ? { steps: settings.steps ?? '—', cfg: settings.cfg ?? '—', sampler: settings.sampler || '—', scheduler: settings.scheduler || '—' } : null;
/** The draft's notices worth showing (metadataOnly is never one). */
export const draftNotices = (draft: Draft | null) => (draft?.notices ?? []).filter(notice => notice.code !== 'metadataOnly');
export const NOTICE_CODES = new Set(['recipeUnknown', 'multipleModels', 'missingModel', 'missingPrompt', 'missingSetting', 'invalidSetting', 'sourceDimensions', 'denoiseUnsupported', 'clipSkipUnsupported', 'loraWeightsMissing', 'loraLimit', 'ambiguousLoraWeights', 'metadataOnly', 'localEdits']);
