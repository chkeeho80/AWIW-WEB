// Pure native Prompt contracts shared by the store and MCP adapters.
import { createDraft, composeDraftOutput, normalizeDraftMaterials, normalizeDraftFinal, normalizeDraftSavedId, normalizeDraftSavedView, normalizeDraftSubjectReplacement, RETAINED_DRAFT_LIMIT, PROMPT_TEXT_LIMIT } from '../src/prompts-core.js';
import { normalizeRandomizer } from '../src/prompts-materials.js';
import { normalizePromptReference } from '../src/prompt-reference-core.js';
import { ARCHIVED_PROMPT_WORK_LIMIT, normalizePromptWorkMetadata } from '../src/prompt-work-records.js';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const string = (value, max = PROMPT_TEXT_LIMIT, label = 'text') => {
  if (typeof value !== 'string' || value.length > max || value.includes('\0')) throw fail(400, `Invalid prompt ${label}.`);
  return value;
};
const list = (value, limit, label) => { if (!Array.isArray(value) || value.length > limit) throw fail(400, `Invalid ${label} list.`); return value; };
const id = value => string(value, 160, 'identifier') || (() => { throw fail(400, 'Empty prompt identifier.'); })();
const format = value => { if (!['tags', 'natural'].includes(value)) throw fail(400, 'Invalid prompt format.'); return value; };
const tags = value => [...new Set(list(value ?? [], 64, 'tags').map(v => string(v, 80, 'tag').trim()).filter(Boolean))];
const date = value => value ? string(value, 40, 'date') : new Date().toISOString();
const unique = (items, label) => { if (new Set(items.map(item => item.id)).size !== items.length) throw fail(400, `Duplicate ${label} identifier.`); return items; };
function parsed(value, authoringFormat) {
  if (!object(value) || value.format !== authoringFormat) throw fail(400, 'Invalid prompt units.');
  const units = unique(list(value.units, 10000, 'units').map(unit => {
    if (!object(unit) || !['text', 'tag', 'raw'].includes(unit.kind) || typeof unit.enabled !== 'boolean') throw fail(400, 'Invalid prompt unit.');
    let provenance = null;
    if (unit.provenance) {
      const p = unit.provenance;
      provenance = { sourceType: string(p.sourceType, 32), sourceId: string(p.sourceId ?? '', 160), name: string(p.name ?? '', 160), insertedText: string(p.insertedText ?? '') };
    }
    return { id: id(unit.id), text: string(unit.text), kind: unit.kind, enabled: unit.enabled, provenance };
  }), 'unit');
  const boundaries = list(value.boundaries, 10001, 'boundaries').map(v => string(v));
  if (boundaries.length !== units.length + 1 || units.reduce((n, u) => n + u.text.length, 0) + boundaries.join('').length > PROMPT_TEXT_LIMIT) throw fail(400, 'Invalid prompt boundaries or text length.');
  return { format: authoringFormat, units, boundaries, diagnostics: list(value.diagnostics ?? [], 8, 'diagnostics').filter(v => ['ambiguous', 'emptySegments'].includes(v)) };
}
function draft(value) {
  if (!object(value)) throw fail(400, 'Invalid prompt draft.');
  let materials, final, savedId, savedView, subjectReplacement;
  try {
    materials = normalizeDraftMaterials(value.materials ?? [], value.authoring_format ?? 'natural');
    final = normalizeDraftFinal(value.final ?? null);
    savedId = normalizeDraftSavedId(value.savedId ?? null);
    savedView = normalizeDraftSavedView(value.savedView ?? (final ? 'final' : 'draft'));
    subjectReplacement = normalizeDraftSubjectReplacement(value.subjectReplacement);
  } catch (error) { throw fail(400, error.message); }
  if (!value.variants) value = createDraft({ title: string(value.title ?? '', 160), source: string(value.source ?? '', 1000), positive: string(value.positive ?? ''), negative: string(value.negative ?? ''), authoring_format: format(value.authoring_format ?? 'natural'), materials, subjectReplacement, final, savedId, savedView });
  const active = format(value.authoring_format), variants = {};
  if (!object(value.variants)) throw fail(400, 'Invalid prompt variants.');
  for (const key of ['natural', 'tags']) if (value.variants[key]) variants[key] = { positive: parsed(value.variants[key].positive, key), negative: parsed(value.variants[key].negative, key) };
  if (!variants[active]) throw fail(400, 'Active prompt variant is missing.');
  let sourceSnapshot = null;
  if (value.sourceSnapshot != null) {
    const snapshot = value.sourceSnapshot; if (!object(snapshot)) throw fail(400, 'Invalid prompt source snapshot.');
    let reference = null;
    if (snapshot.reference != null) { if (!object(snapshot.reference) || !['gallery','civitai','model'].includes(snapshot.reference.type)) throw fail(400, 'Invalid prompt source reference.'); reference = { type: snapshot.reference.type, id: id(snapshot.reference.id) }; }
    sourceSnapshot = { source: string(snapshot.source ?? '', 1000), positive: string(snapshot.positive ?? ''), negative: string(snapshot.negative ?? ''), reference };
  }
  let reference;
  try { reference=normalizePromptReference(value.reference); } catch(error){throw fail(400,error.message);}
  const result = { title: string(value.title ?? '', 160), source: string(value.source ?? '', 1000), sourceSnapshot, authoring_format: active, variants, materials, subjectReplacement, reference, final, savedId, savedView };
  try { for (const authoring_format of Object.keys(variants)) composeDraftOutput({ ...result, authoring_format }); }
  catch (error) { throw fail(400, error.message); }
  return result;
}
export function normalizePromptsState(value) {
  if (!object(value)) throw fail(400, 'Invalid prompt state.');
  let randomizer,workMetadata;
  try {randomizer=normalizeRandomizer(value.randomizer,normalizeDraftMaterials);}catch(error){throw fail(400,error.message);}
  try {workMetadata=normalizePromptWorkMetadata(value.workMetadata);}catch(error){throw fail(400,error.message);}
  const result = {
    randomizer,
    draft: draft(value.draft ?? {}),
    retainedDrafts: unique(list(value.retainedDrafts ?? [], RETAINED_DRAFT_LIMIT, 'retained working drafts').map(item => ({ id: id(item.id), draft: draft(item.draft) })), 'retained draft'),
    archivedDrafts: unique(list(value.archivedDrafts ?? [], ARCHIVED_PROMPT_WORK_LIMIT, 'archived working drafts').map(item => ({id:id(item.id),draft:draft(item.draft)})), 'archived draft'),
    workMetadata,
    library: unique(list(value.library ?? [], 2000, 'library').map(item => ({ id: id(item.id ?? item.item_id), title: string(item.title, 160), text: string(item.text), authoring_format: format(item.authoring_format ?? 'natural'), tags: tags(item.tags), favorite: item.favorite === true, updated_at: date(item.updated_at) })), 'library'),
    saved: unique(list(value.saved ?? [], 2000, 'saved prompts').map(item => ({ id: id(item.id), ...draft(item), tags: tags(item.tags), favorite: item.favorite === true, updated_at: date(item.updated_at) })), 'saved prompt'),
    boards: unique(list(value.boards ?? [], 100, 'boards').map(board => ({ id: id(board.id), name: string(board.name, 160), cards: unique(list(board.cards ?? [], 2000, 'cards').map(card => ({ id: id(card.id), title: string(card.title ?? '', 160), content: string(card.content), authoring_format: format(card.authoring_format ?? 'natural'), color: ['sand', 'rose', 'sage', 'sky', 'violet', 'slate'].includes(card.color) ? card.color : 'sand', tags: tags(card.tags), favorite: card.favorite === true, updated_at: date(card.updated_at) })), 'card') })), 'board'),
    favorites: [...new Set(list(value.favorites ?? [], 1000, 'favorites').map(v => string(v, 160)))],
  };
  if (JSON.stringify(result).length > 10 * 1024 * 1024) throw fail(413, 'The prompt collection exceeds 10 MiB. Export and split the collection.');
  const cardIds = result.boards.flatMap(b => b.cards.map(c => c.id));
  if (new Set(cardIds).size !== cardIds.length || cardIds.length > 5000) throw fail(400, 'Too many cards or duplicate card identifiers.');
  return result;
}
