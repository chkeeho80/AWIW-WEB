// Transport-independent prompt authoring. Imported punctuation is retained until
// the user deliberately rearranges or cleans a sequence.
import { MATERIAL_CATEGORIES, refineStyleText, materialRecipe } from './prompts-materials.js';
import { normalizePromptReference, referenceRecipe, referenceSourcePrompt, combineReferenceSources } from './prompt-reference-core.js';
export const PROMPT_TEXT_LIMIT = 262144;
export const SUBJECT_REPLACEMENT_LIMIT = 2000;
export const DRAFT_MATERIAL_LIMIT = 256;
export const uid = () => globalThis.crypto.randomUUID();
export const emptyParsed = format => ({ format, units: [], boundaries: [''], diagnostics: [] });
export function parsePrompt(text, format = 'natural') {
  if (typeof text !== 'string' || text.length > PROMPT_TEXT_LIMIT || text.includes('\0')) throw new Error('Invalid prompt text.');
  if (!text) return emptyParsed(format);
  const unit = (value, kind = 'text') => ({ id: uid(), text: value, kind, enabled: true, provenance: null });
  if (format !== 'tags') return { format: 'natural', units: [unit(text)], boundaries: ['', ''], diagnostics: [] };
  const closes = { '(': ')', '[': ']', '{': '}', '<': '>' }, stack = [], commas = [];
  let quote = '', slashes = 0, safe = true;
  for (let i = 0; i < text.length; i++) {
    const c = text[i], escaped = slashes % 2 === 1;
    if (quote) { if (c === quote && !escaped) quote = ''; }
    else if (!escaped && (c === '"' || (c === "'" && !/[\p{L}\p{N}]/u.test(text[i - 1] || '')))) quote = c;
    else if (!escaped && closes[c]) stack.push(closes[c]);
    else if (!escaped && ')]}>'.includes(c)) { if (stack.pop() !== c) { safe = false; break; } }
    else if (!escaped && c === ',' && !stack.length) commas.push(i);
    slashes = c === '\\' ? slashes + 1 : 0;
  }
  if (!safe || quote || stack.length) return { format, units: [unit(text, 'raw')], boundaries: ['', ''], diagnostics: ['ambiguous'] };
  const units = [], boundaries = []; let start = 0, previous = 0, empty = false;
  for (const end of [...commas, text.length]) {
    const segment = text.slice(start, end), trimmed = segment.trim();
    if (trimmed) {
      const begin = start + segment.indexOf(trimmed);
      boundaries.push(text.slice(previous, begin)); units.push(unit(trimmed, 'tag')); previous = begin + trimmed.length;
    } else empty = true;
    start = end + 1;
  }
  boundaries.push(text.slice(previous));
  if (units.length > 10000) throw new Error('Too many prompt units.');
  return { format, units, boundaries, diagnostics: empty ? ['emptySegments'] : [] };
}
export const separator = format => format === 'tags' ? ', ' : '\n';
export function renderPrompt(parsed, { all = false, selected = null } = {}) {
  const indexes = parsed.units.flatMap((u, i) => (selected ? selected.includes(u.id) : all || u.enabled) ? [i] : []);
  if (!indexes.length) return parsed.units.length || selected ? '' : parsed.boundaries[0] || '';
  let result = selected ? '' : parsed.boundaries[0] || '';
  indexes.forEach((index, position) => {
    if (position) result += index === indexes[position - 1] + 1 ? parsed.boundaries[index] : separator(parsed.format);
    result += parsed.units[index].text;
  });
  return result + (selected ? '' : parsed.boundaries.at(-1) || '');
}
export function reconcilePrompt(previous, text) {
  const original = renderPrompt(previous, { all: true });
  if (original === text) return previous;
  if (previous.format === 'natural' && previous.units.length === 1 && text) {
    parsePrompt(text, 'natural'); // Validate before preserving the block identity.
    return { ...previous, units: [{ ...previous.units[0], text }], boundaries: ['', ''] };
  }
  if (previous.format === 'natural' && previous.units.length > 1) {
    let left = 0, right = 0;
    while (left < Math.min(original.length, text.length) && original[left] === text[left]) left++;
    while (right < Math.min(original.length, text.length) - left && original[original.length - right - 1] === text[text.length - right - 1]) right++;
    const end = original.length - right; let offset = previous.boundaries[0].length;
    for (const [index, unit] of previous.units.entries()) {
      const unitEnd = offset + unit.text.length;
      if (left >= offset && end <= unitEnd) {
        const units = previous.units.map(value => ({ ...value }));
        units[index].text = unit.text.slice(0, left - offset) + text.slice(left, text.length - right) + unit.text.slice(end - offset);
        return { ...previous, units };
      }
      offset = unitEnd + previous.boundaries[index + 1].length;
    }
  }
  const parsed = parsePrompt(text, previous.format), remaining = [...previous.units];
  parsed.units = parsed.units.map(unit => { const at = remaining.findIndex(old => old.text === unit.text && old.kind === unit.kind); return at < 0 ? unit : remaining.splice(at, 1)[0]; });
  return parsed;
}
function checkedParsed(parsed) {
  if (parsed.units.length > 10000 || parsed.units.reduce((n, unit) => n + unit.text.length, 0) + parsed.boundaries.join('').length > PROMPT_TEXT_LIMIT) throw new Error('The prompt is too large, including disabled text.');
  return parsed;
}
// The source editor represents enabled output. A hidden/off block is not a
// deletion request: retain it, its identity and provenance at a parked tail.
export function reconcileEnabledPrompt(previous, text, { reparse = false } = {}) {
  if (!reparse && renderPrompt(previous) === text) return previous;
  const indexes = previous.units.flatMap((unit, index) => unit.enabled ? [index] : []);
  const visible = { ...previous, units: indexes.map(index => previous.units[index]), boundaries: indexes.length ? [previous.boundaries[0], ...indexes.slice(1).map((index, offset) => index === indexes[offset] + 1 ? previous.boundaries[index] : separator(previous.format)), previous.boundaries.at(-1)] : [''] };
  const parsed = reparse ? parsePrompt(text, previous.format) : reconcilePrompt(visible, text);
  if (reparse) {
    const remaining = [...visible.units];
    parsed.units = parsed.units.map(unit => { const index = remaining.findIndex(old => old.kind === unit.kind && old.text === unit.text); return index < 0 ? unit : remaining.splice(index, 1)[0]; });
  }
  const parked = previous.units.filter(unit => !unit.enabled);
  if (!parked.length) return checkedParsed(parsed);
  const units = [...parsed.units, ...parked], boundaries = parsed.units.length ? [...parsed.boundaries.slice(0, -1), ...parked.map(() => separator(previous.format)), parsed.boundaries.at(-1)] : ['', ...parked.slice(1).map(() => separator(previous.format)), ''];
  return checkedParsed({ ...parsed, units, boundaries });
}
export function rebuildPrompt(parsed, units, { clean = false } = {}) {
  if (!units.length) return emptyParsed(parsed.format);
  const positions = new Map(parsed.units.map((unit, i) => [unit.id, i]));
  const boundaries = [clean ? '' : parsed.boundaries[0] || ''];
  for (let i = 1; i < units.length; i++) {
    const previous = positions.get(units[i - 1].id), next = positions.get(units[i].id);
    boundaries.push(!clean && previous !== undefined && next === previous + 1 ? parsed.boundaries[next] : separator(parsed.format));
  }
  if (units.length) boundaries.push(clean ? '' : parsed.boundaries.at(-1) || '');
  return checkedParsed({ ...parsed, units, boundaries, diagnostics: clean ? parsed.diagnostics.filter(d => d !== 'emptySegments') : parsed.diagnostics });
}
export function insertMaterial(parsed, text, { position = 'end', sourceType = 'library', sourceId = '', name = '' } = {}) {
  const material = parsePrompt(text, parsed.format);
  material.units.forEach(unit => { unit.provenance = { sourceType, sourceId, name, insertedText: unit.text }; });
  if (!parsed.units.length) return material;
  return rebuildPrompt(parsed, position === 'start' ? [...material.units, ...parsed.units] : [...parsed.units, ...material.units]);
}
export function weightText(text, delta) {
  // Numeric attention syntax only. Do not reinterpret LoRA references or nested groups.
  const match = text.match(/^\(([^()]+):([+-]?(?:\d+(?:\.\d*)?|\.\d+))\)$/);
  const body = match ? match[1] : text;
  if (!match && (/[<>\[\]{}()]/.test(text) || !text.trim())) return text;
  const weight = Math.max(0, Math.min(2, Math.round(((match ? Number(match[2]) : 1) + delta) * 100) / 100));
  return weight === 1 ? body : `(${body}:${weight})`;
}
export function createDraft(input = {}) {
  const format = input.authoring_format === 'tags' ? 'tags' : 'natural';
  return { title: input.title || '', source: input.source || '', sourceSnapshot: input.sourceSnapshot ? structuredClone(input.sourceSnapshot) : null, authoring_format: format,
    materials: normalizeDraftMaterials(input.materials ?? [], format), subjectReplacement: normalizeDraftSubjectReplacement(input.subjectReplacement ?? ''), reference: normalizePromptReference(input.reference), final: normalizeDraftFinal(input.final ?? null), savedId: normalizeDraftSavedId(input.savedId ?? null), savedView: normalizeDraftSavedView(input.savedView ?? 'draft'),
    variants: { [format]: { positive: parsePrompt(input.positive || '', format), negative: parsePrompt(input.negative || '', format) } } };
}
export function replaceDraftChannel(draft, text, { channel = 'positive', authoringFormat = draft.authoring_format, ...provenance } = {}) {
  if (!['positive', 'negative'].includes(channel)) throw new Error('Invalid prompt channel.');
  if (authoringFormat !== draft.authoring_format) throw new Error('Switch to the saved phrase format before replacing text.');
  const next = structuredClone(draft);
  next.variants[next.authoring_format][channel] = insertMaterial(emptyParsed(next.authoring_format), text, provenance);
  return next;
}
export function draftHasContent(draft) {
  return !!(draft.title || draft.sourceSnapshot || draft.reference || draft.materials?.length || draft.subjectReplacement?.trim() || draft.final || Object.values(draft.variants).some(variant => ['positive','negative'].some(channel => variant[channel].units.length || variant[channel].boundaries.some(Boolean))));
}
// Kept work includes closed tabs. Leave room for 128 complete authoring
// records without changing the native active/retained storage format.
export const RETAINED_DRAFT_LIMIT = 127;
export function activateRetainedDraft(state, id) {
  const retained = state.retainedDrafts || [], selected = retained.find(item => item.id === id);
  if (!selected) throw new Error('This working draft no longer exists.');
  const next = { ...state, draft: structuredClone(selected.draft), retainedDrafts: retained.filter(item => item.id !== id) };
  if (draftHasContent(state.draft)) next.retainedDrafts.push({ id: uid(), draft: structuredClone(state.draft) });
  return next;
}
export function openImportedDraft(state, input) {
  const sourceSnapshot = { source: input.source || '', positive: input.positive || '', negative: input.negative || '', reference: input.sourceReference ? { type: input.sourceReference.type, id: String(input.sourceReference.id) } : null };
  const same = draft => draft.sourceSnapshot && JSON.stringify(draft.sourceSnapshot) === JSON.stringify(sourceSnapshot)
    && (!input.reference || JSON.stringify(draft.reference?.sources?.map(item => item.id)) === JSON.stringify(input.reference.sources.map(item => item.id)));
  if (same(state.draft)) return state;
  const retained = state.retainedDrafts || [], existing = retained.find(item => same(item.draft));
  if (existing) return activateRetainedDraft(state, existing.id);
  if (draftHasContent(state.draft) && retained.length >= RETAINED_DRAFT_LIMIT) throw Object.assign(new Error('The kept prompt work limit has been reached. Export and split your work before opening another source.'), { code: 'draft_limit' });
  const next = { ...state, draft: createDraft({ ...input, sourceSnapshot }), retainedDrafts: [...retained] };
  if (draftHasContent(state.draft)) next.retainedDrafts.push({ id: uid(), draft: structuredClone(state.draft) });
  return next;
}
export function openReferenceDraft(state, reference, {sourceReference=null}={}) {
  const normalized = normalizePromptReference(reference);
  const positive = referenceSourcePrompt(normalized);
  if (!positive.trim()) throw new Error('Analyze an image or enter a source prompt first.');
  const source = ('Image analysis · ' + normalized.sources.map(item => item.name).join(', ')).slice(0,1000);
  return openImportedDraft(state, {positive, negative:'', authoring_format:'natural',
    title: (normalized.sources[0]?.name || 'Image reference').slice(0,160), source,
    reference: combineReferenceSources(normalized.sources,positive),sourceReference});
}
export function detachDraftReference(draft) {
  if (draft.reference && draft.reference.mode !== 'source') {
    const description = referenceSourcePrompt(draft.reference), variant = draft.variants[draft.authoring_format];
    const positive = renderPrompt(variant.positive);
    if (description && positive !== description) variant.positive = reconcileEnabledPrompt(variant.positive, [positive, description].filter(Boolean).join('\n\n'));
  }
  draft.reference = null;
  return draft;
}
export function draftOutput(draft) {
  const variant = draft.variants[draft.authoring_format];
  return { title: draft.title, source: draft.source, authoring_format: draft.authoring_format, positive: renderPrompt(variant.positive), negative: renderPrompt(variant.negative) };
}
const draftText = (value, limit, name) => {
  if (typeof value !== 'string' || value.length > limit || value.includes('\0')) throw new Error(`Invalid prompt ${name}.`);
  return value;
};
export function normalizeDraftSavedId(value) {
  if (value == null) return null;
  const result = draftText(value, 160, 'saved identifier');
  if (!result) throw new Error('Invalid prompt saved identifier.');
  return result;
}
export function normalizeDraftSubjectReplacement(value) {
  return draftText(value ?? '', SUBJECT_REPLACEMENT_LIMIT, 'subject replacement (2000 characters maximum)');
}
export function normalizeDraftSavedView(value) {
  if (!['draft','final'].includes(value)) throw new Error('Invalid saved prompt view.');
  return value;
}
export function normalizeDraftMaterials(value, defaultFormat = 'natural') {
  if (!Array.isArray(value) || value.length > DRAFT_MATERIAL_LIMIT) throw new Error('Invalid prompt materials list.');
  const ids = new Set(), sources = new Set();
  let totalTextLength = 0; const activeCategories = new Set();
  return value.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item) || !MATERIAL_CATEGORIES.includes(item.sourceType)) throw new Error('Invalid prompt material.');
    const id = draftText(item.id, 160, 'material identifier'), sourceId = draftText(item.sourceId, 160, 'material source identifier');
    const sourceKey = JSON.stringify([item.sourceType, sourceId]);
    if (!id || !sourceId || ids.has(id) || sources.has(sourceKey)) throw new Error('Empty or duplicate prompt material identifier.');
    ids.add(id); sources.add(sourceKey);
    const authoring_format = item.authoring_format ?? defaultFormat, enabled = item.enabled ?? true;
    if (!['natural','tags'].includes(authoring_format) || typeof enabled !== 'boolean') throw new Error('Invalid prompt material format or enabled state.');
    // Older compositions may contain several packs. Keep their source text,
    // but only the first active choice in each category participates.
    const result = { id, sourceType: item.sourceType, sourceId, name: draftText(item.name ?? '', 160, 'material name'), text: draftText(item.text, PROMPT_TEXT_LIMIT, 'material text'), authoring_format, enabled: enabled && !activeCategories.has(item.sourceType) };
    if(result.enabled) activeCategories.add(item.sourceType);
    totalTextLength += result.text.length;
    if (totalTextLength > PROMPT_TEXT_LIMIT) throw new Error('The prompt materials are too large, including disabled materials.');
    if (item.strength != null) {
      if (!['hint','blend','theme'].includes(item.strength)) throw new Error('Invalid prompt material strength.');
      result.strength = item.strength;
    }
    return result;
  });
}
export function normalizeDraftFinal(value) {
  if (value == null) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value) || !['natural','tags'].includes(value.authoring_format)) throw new Error('Invalid final prompt.');
  const sourceSignature = draftText(value.sourceSignature, 100, 'final source signature');
  if (!/^compose-v1:\d+:[0-9a-f]{16}$/.test(sourceSignature)) throw new Error('Invalid final prompt source signature.');
  return { text: draftText(value.text, PROMPT_TEXT_LIMIT, 'final text'), authoring_format: value.authoring_format, sourceSignature };
}
export function composeDraftOutput(draft) {
  const output = draftOutput(draft);
  const recipe = materialRecipe(draft, output.positive), reference = referenceRecipe(draft.reference)||{};
  const overrides=recipe.overrides, categories=overrides.map(item=>item.category);
  const baseStyle=recipe.style?.text || reference.style || '';
  const style=refineStyleText(baseStyle,categories,output.authoring_format);
  const referenceParts=Object.entries(reference).filter(([key])=>!['subject','style'].includes(key) && !categories.includes(key==='palette'?'colors':key)).map(([,text])=>text);
  const positive = [output.positive || reference.subject, style, ...referenceParts, ...overrides.map(item=>item.text)].filter(Boolean).join(separator(output.authoring_format));
  if (positive.length > PROMPT_TEXT_LIMIT) throw new Error('The assembled prompt is too large.');
  // An ordinary draft has no remix instructions. Keep it on the strict
  // cleanup/conversion path instead of weakening preservation with an empty
  // composition envelope containing only the same subject text.
  const subjectReplacement = normalizeDraftSubjectReplacement(draft.subjectReplacement).trim();
  const hasRecipe = Boolean(subjectReplacement || recipe.style || overrides.length || Object.keys(reference).length);
  return { ...output, positive, ...(hasRecipe ? {composition: {...recipe,reference,basePrompt:output.positive,...(subjectReplacement ? {subjectReplacement} : {})}} : {}) };
}
export function draftNeedsRemix(draft) {
  const recipe = materialRecipe(draft);
  return Boolean(normalizeDraftSubjectReplacement(draft.subjectReplacement).trim() || recipe.style || recipe.overrides.length);
}
export function draftAiInput(draft) {
  const composed = composeDraftOutput(draft), source = draftOutput(draft).positive;
  return {...composed, ...(composed.composition ? {composition:{...composed.composition,basePrompt:source || composed.positive,subject:''}} : {}), positive:source || composed.positive, sourceSignature:draftSourceSignature(draft)};
}
function setDraftMaterials(draft, materials) {
  const normalized = normalizeDraftMaterials(materials, draft.authoring_format);
  for (const authoring_format of Object.keys(draft.variants)) composeDraftOutput({ ...draft, materials: normalized, authoring_format });
  draft.materials = normalized;
  return draft;
}
export function addDraftMaterial(draft, input) {
  const materials = [...(draft.materials || [])];
  const existing = materials.find(item => item.sourceType === input.sourceType && item.sourceId === input.sourceId);
  if (existing) return draft;
  const replacements=materials.filter(item=>item.sourceType!==input.sourceType);
  replacements.push({ ...input, id: input.id || uid(), authoring_format: input.authoring_format ?? draft.authoring_format, enabled: input.enabled ?? true });
  return setDraftMaterials(draft, replacements);
}
export function updateDraftMaterial(draft, instanceId, patch) {
  const materials = (draft.materials || []).map(item => {
    if (item.id !== instanceId) return item;
    const next = { ...item };
    for (const key of ['name','text','authoring_format','enabled','strength']) if (Object.hasOwn(patch, key)) next[key] = patch[key];
    return next;
  });
  return setDraftMaterials(draft, materials);
}
export function toggleDraftMaterial(draft, instanceId, enabled) {
  const item = (draft.materials || []).find(material => material.id === instanceId);
  if(item && (enabled ?? !item.enabled)) draft.materials=draft.materials.map(material=>material.sourceType===item.sourceType&&material.id!==instanceId?{...material,enabled:false}:material);
  return item ? updateDraftMaterial(draft, instanceId, { enabled: enabled ?? !item.enabled }) : draft;
}
export function removeDraftMaterial(draft, instanceId) {
  return setDraftMaterials(draft, (draft.materials || []).filter(item => item.id !== instanceId));
}
export function draftSourceSignature(draft) {
  const { positive, negative, authoring_format } = composeDraftOutput(draft);
  const subjectReplacement = normalizeDraftSubjectReplacement(draft.subjectReplacement).trim();
  const text = JSON.stringify([authoring_format, positive, negative, ...(subjectReplacement ? [{subjectReplacement}] : [])]);
  // Two independent deterministic 32-bit hashes are sufficient for local change
  // detection. This is not an identity, security, or file-integrity hash.
  let first = 0x811c9dc5, second = 0x9e3779b9;
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    first = Math.imul(first ^ code, 0x01000193);
    second = Math.imul(second ^ code, 0x85ebca6b);
  }
  return `compose-v1:${text.length}:${(first >>> 0).toString(16).padStart(8, '0')}${(second >>> 0).toString(16).padStart(8, '0')}`;
}
export function finalizeDraft(draft, { text, authoring_format = draft.authoring_format } = {}) {
  const output = composeDraftOutput(draft);
  draft.final = normalizeDraftFinal({ text: text ?? output.positive, authoring_format, sourceSignature: draftSourceSignature(draft) });
  return draft;
}
export function finalIsStale(draft) {
  return !!draft.final && draft.final.sourceSignature !== draftSourceSignature(draft);
}
export function switchFormat(draft, format) {
  if (!draft.variants[format]) {
    const source = draftOutput(draft);
    draft.variants[format] = Object.fromEntries(['positive', 'negative'].map(channel => {
      const parsed = parsePrompt(source[channel], 'natural'); parsed.format = format;
      if (format === 'tags') parsed.units.forEach(unit => { unit.kind = 'raw'; });
      return [channel, parsed];
    }));
  }
  draft.authoring_format = format;
  return draft;
}
