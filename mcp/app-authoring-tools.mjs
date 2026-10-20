import * as z from 'zod/v4';
import { createHash } from 'node:crypto';
import { createHttpTool, identifier, readonlyHints, selectedFields } from './tool-support.mjs';
import { redactSensitiveText } from '../backend/sensitive-text.mjs';
import { normalizePromptsState } from '../backend/prompt-authoring-contracts.mjs';
import { createDraft, draftHasContent, reconcileEnabledPrompt, switchFormat, normalizeDraftMaterials, composeDraftOutput, finalizeDraft, finalIsStale, draftAiInput, draftSourceSignature, rebuildPrompt } from '../src/prompts-core.js';
import { promptWorkRecord, promptWorkDeleted, updatePromptWorkRecord, promptWorkTimestamp } from '../src/prompt-work-records.js';
import { mergeMusicSoundStyle } from '../src/music-sound-core.js';
import { createAuthoringStatePatches } from '../backend/authoring-state-patch.mjs';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const text = maximum => z.string().max(maximum).refine(value => value.isWellFormed() && !value.includes('\0'));
const id = identifier.max(160), revision = z.number().int().nonnegative(), format = z.enum(['natural', 'tags']);
const title = text(160), tags = z.array(text(80)).max(64), enc = encodeURIComponent;
const writes = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const effect = (domain, action, required = false) => Object.freeze({ domain, action, confirmation: required ? 'required' : 'none', summary: `${action.replaceAll('-', ' ')} through the existing ${domain} owner.` });
const fingerprint = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const material = z.strictObject({ id, sourceType: z.enum(['styles', 'colors', 'composition', 'lighting', 'mood', 'action', 'camera', 'environment']), sourceId: text(160), name: text(160), text: text(262144), authoring_format: format, enabled: z.boolean(), strength: z.enum(['hint', 'blend', 'theme']).optional() });
const fields = ['subject', 'style', 'palette', 'composition', 'lighting', 'mood', 'action', 'camera', 'environment'];
const referenceFields = z.strictObject(Object.fromEntries(fields.map(key => [key, text(key === 'subject' ? 7210 : 2400).optional()])));
const referenceSource = z.strictObject({ id: z.string().regex(/^reference_[a-f0-9-]{36}$/), name: text(255), prompt: text(16000).min(1) });
const reference = z.strictObject({ mode: z.literal('source'), prompt: text(16000).min(1), sources: z.array(referenceSource).max(6) }).nullable();
const draftPatch = { title: title.optional(), positive: text(262144).optional(), negative: text(262144).optional(), authoring_format: format.optional(), subjectReplacement: text(2000).optional(), reference: reference.optional() };

// These are authored documents, not general API bodies. Import has its own
// native format validation and merge/deduplication owner after this size guard.
const portable = z.record(z.string(), z.json()).refine(value => {
  try {
    const walk = (item, depth = 0) => depth <= 32 && (item === null || typeof item !== 'object' ||
      (Array.isArray(item) ? item.every(child => walk(child, depth + 1)) : Object.entries(item).every(([key, child]) => !['__proto__', 'constructor', 'prototype'].includes(key) && walk(child, depth + 1))));
    return walk(value) && Buffer.byteLength(JSON.stringify(value)) <= 3_000_000;
  } catch { return false; }
}, 'Use one native portable Prompt document up to 3,000,000 encoded JSON bytes (the MCP transport limit, below the native app 10 MiB collection limit).');

function scrub(value, depth = 0) {
  if (depth > 24) throw fail(502, 'The authoring owner returned an excessively nested result.');
  if (typeof value === 'string') return redactSensitiveText(value);
  if (value === null || ['boolean', 'number'].includes(typeof value)) return value;
  if (Array.isArray(value)) return value.map(item => scrub(item, depth + 1));
  if (!value || typeof value !== 'object') return null;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !/^(?:__proto__|prototype|constructor|apiKey|accessToken|refreshToken|authorization|password|credential|secret|dataUrl|buffer|log|startupFailure|failure)$/i.test(key)).map(([key, child]) => [key, scrub(child, depth + 1)]));
}
function bounded(value) {
  const result = scrub(value);
  if (Buffer.byteLength(JSON.stringify(result)) > 400000) {
    if (result?.draft && result.workId) return { ...selectedFields(result, ['revision', 'workId', 'active', 'metadata', 'finalStale']),
      title: result.draft.title, authoring_format: result.draft.authoring_format, documentRead: { tool: 'awiw_app_prompt_document_read', document: 'work', workId: result.workId }, contentOmitted: true, reason: 'The complete native work exceeds one MCP response; use document_read chunks.' };
    if (result?.item?.variants && result.item.id) return { revision: result.revision, item: selectedFields(result.item, ['id', 'title', 'authoring_format', 'tags', 'favorite', 'updated_at']),
      documentRead: { tool: 'awiw_app_prompt_document_read', document: 'saved', promptId: result.item.id }, contentOmitted: true };
    if (result?.id?.startsWith('prompt_ai_')) return { ...selectedFields(result, ['id','kind','status','phase','createdAt','updatedAt','finishedAt','completedStages','totalStages','error']),
      candidates: (result.candidates || []).map(item => selectedFields(item, ['id','status','label','modelId'])),
      documentRead: { tool: 'awiw_app_prompt_document_read', document: 'prompt-ai-run', runId: result.id }, contentOmitted: true };
    throw fail(413, 'The selected authoring result exceeds one MCP response. Use document_read chunks for work, Saved, card or export content, or choose a smaller page. A write may already have committed; read it before repeating.');
  }
  return result;
}
function runtime(value) {
  return { status: value?.status, phase: value?.phase, ready: value?.ready === true, supported: value?.supported === true,
    selectedModelIds: value?.selectedModelIds || [], defaultModelIds: value?.defaultModelIds || [],
    models: (value?.models || []).map(item => ({ id: item.id, name: item.name, family: item.family, bytes: item.bytes, installed: item.installed === true, selected: item.selected === true,
      license: item.license, licenseUrl: item.licenseUrl, context: item.context, vision: item.vision ? { installed: item.vision.installed === true, bytes: item.vision.bytes } : null })),
    runtime: selectedFields(value?.runtime || {}, ['id', 'version', 'installed', 'bytes', 'backend', 'fallbackInstalled', 'platform']),
    preparation: selectedFields(value?.preparation || {}, ['status', 'current', 'downloadedBytes', 'totalBytes', 'error', 'startedAt', 'completedAt']),
    activeModelId: value?.activeModelId || null, queued: value?.queued || 0, error: value?.error || '' };
}
function status(value) {
  const result = selectedFields(value, ['preferences', 'runs', 'model', 'ready']);
  for (const key of ['activeRun', 'active', 'latest']) if (value[key]) result[key] = selectedFields(value[key], ['id', 'kind', 'status', 'phase', 'createdAt', 'updatedAt', 'finishedAt', 'completedStages', 'totalStages', 'completed', 'total', 'error']);
  return bounded({ ...result, runtime: runtime(value.runtime || value) });
}
function draftResult(state, workId) {
  const draft = state.workMetadata.currentId === workId ? state.draft : state.retainedDrafts.find(item => item.id === workId)?.draft || state.archivedDrafts.find(item => item.id === workId)?.draft;
  if (!draft) throw fail(404, 'The selected Prompt work was not found.');
  return { workId, active: state.workMetadata.currentId === workId, metadata: promptWorkRecord(state, 'draft', workId), draft, output: composeDraftOutput(draft), finalStale: finalIsStale(draft) };
}
function editable(state, workId) {
  if (promptWorkDeleted(state, 'draft', workId)) throw fail(409, 'This Prompt work is deleted. Restore it explicitly before editing.');
  if (state.workMetadata.currentId === workId) return state.draft;
  const selected = state.retainedDrafts.find(item => item.id === workId);
  if (!selected) throw fail(404, 'The selected editable Prompt work was not found.');
  return selected.draft;
}
function changedDraft(state, workId) {
  updatePromptWorkRecord(state, 'draft', workId, { updated_at: promptWorkTimestamp(state), saveKind: 'manual' });
}
function parkActive(state) {
  const oldId = state.workMetadata.currentId;
  if (oldId) {
    if (state.retainedDrafts.length >= 127) throw fail(409, 'The Prompt work limit is reached. Preserve or remove another work first.');
    state.retainedDrafts.push({ id: oldId, draft: structuredClone(state.draft) });
  } else if (draftHasContent(state.draft)) {
    // Do not silently assign a new identity to an untracked browser legacy draft.
    throw fail(409, 'The active legacy Prompt draft has no shared work ID. Save it in the app before selecting or creating another work.');
  }
}

export function createAppAuthoringTools(http) {
  const tools = [];
  const add = (name, description, schema, request, project = bounded, required = false, readOnly = false, domain = 'prompts') => {
    const item = createHttpTool(http, { name: `app_${name}`, title: description.split('.')[0], description, inputSchema: schema, request, project,
      annotations: readOnly ? readonlyHints : { ...writes, destructiveHint: required && /delete/.test(name) }, appEffect: effect(domain, name.replaceAll('_', '-'), required) });
    tools.push(item); return item;
  };
  const custom = (name, description, shape, execute, required = false, readOnly = false, domain = 'prompts') => {
    const item = add(name, description, z.strictObject(shape), () => ({}), bounded, required, readOnly, domain);
    item.execute = async (input, options = {}) => bounded(await execute(item.inputSchema.parse(input), options));
    return item;
  };
  const read = async (options, expectedRevision) => {
    let content = '', revision = expectedRevision;
    for (;;) {
      const part = await http.request({ path: '/api/prompts/mcp/state-chunk', query: { offset: content.length, length: 32768, ...(revision === undefined ? {} : { expectedRevision: revision }) } }, options);
      if (part.offset !== content.length || !Number.isSafeInteger(part.revision) || part.revision < 0 || revision !== undefined && revision !== part.revision || typeof part.text !== 'string' || !part.text.length && part.nextOffset !== null) throw fail(502, 'The Prompt document chunk did not match its owner revision.');
      revision = part.revision; content += part.text;
      if (content.length > 12 * 1024 * 1024) throw fail(413, 'The native Prompt collection exceeds its supported document bound.');
      if (part.nextOffset === null) break;
      if (part.nextOffset !== content.length) throw fail(502, 'The Prompt document chunk offset changed.');
    }
    return { revision, state: normalizePromptsState(JSON.parse(content)) };
  };
  const readPromptRun = async (runId, options = {}) => {
    let content = '', expectedDigest;
    for (;;) {
      const part = await http.request({ path: '/api/prompts/ai/runs/' + enc(runId), query: { view: 'mcp-chunk', offset: content.length, length: 32768, ...(expectedDigest ? { expectedDigest } : {}) } }, options);
      if (part.offset !== content.length || typeof part.text !== 'string' || !/^[a-f0-9]{64}$/.test(part.documentDigest) || expectedDigest && expectedDigest !== part.documentDigest) throw fail(502, 'The local Prompt run chunk did not match its original digest.');
      expectedDigest = part.documentDigest; content += part.text;
      if (content.length > 2 * 1024 * 1024 || part.nextOffset !== null && part.nextOffset !== content.length) throw fail(502, 'The local Prompt run exceeded its native document bound.');
      if (part.nextOffset === null) break;
    }
    const run = JSON.parse(content); if (run.id !== runId) throw fail(502, 'The local Prompt run owner returned another run.'); return run;
  };
  const commit = async (input, options, mutate, result) => {
    const current = await read(options);
    if (current.revision !== input.expectedRevision) throw fail(409, 'Prompt work changed. Read its current revision before editing; unrelated work was preserved.');
    const before = structuredClone(current.state);
    await mutate(current.state);
    const state = normalizePromptsState(current.state);
    const patches = createAuthoringStatePatches(before, state);
    options.signal?.throwIfAborted();
    const saved = await http.request({ method: 'PATCH', path: '/api/prompts/mcp/state', body: { revision: current.revision, patches } }, options);
    try { const confirmed = await read(options, saved.revision); return { revision: saved.revision, ...result(confirmed.state) }; }
    catch (error) { if (error.statusCode !== 409) throw error; return { revision: saved.revision, committed: true, changedAfterCommit: true, ...selectedFields(input, ['workId', 'promptId', 'boardId', 'cardId']), message: 'The write committed, then another writer changed this collection. Read its current record before continuing.' }; }
  };
  custom('prompt_works_list', 'List active, retained and optionally deleted shared Prompt works. Browser tab order/closed tabs are local browser state; this reads shared authoring records, not a live browser.',
    { includeDeleted: z.boolean().default(false), offset: z.number().int().min(0).default(0), limit: z.number().int().min(1).max(100).default(30) }, async (input, options) => {
      const current = await read(options), state = current.state;
      const ids = [...new Set([state.workMetadata.currentId, ...state.retainedDrafts.map(item => item.id), ...(input.includeDeleted ? state.archivedDrafts.map(item => item.id) : [])].filter(Boolean))];
      const items = ids.filter(key => input.includeDeleted || !promptWorkDeleted(state, 'draft', key)).map(key => { const item = draftResult(state, key); return { workId: key, title: item.draft.title, active: item.active, authoring_format: item.draft.authoring_format, metadata: item.metadata }; });
      return { revision: current.revision, currentId: state.workMetadata.currentId, total: items.length, items: items.slice(input.offset, input.offset + input.limit), browserTabsControlled: false };
    }, false, true);
  custom('prompt_work_get', 'Read one exact shared Prompt work, including variants, disabled units, materials, reference, final output and final-staleness. Does not switch the active work.',
    { workId: id }, async (input, options) => { const current = await read(options); return { revision: current.revision, ...draftResult(current.state, input.workId) }; }, false, true);
  custom('prompt_work_create', 'Create a shared Prompt working draft with a supplied stable new workId. Parks the existing active work under its original identity. Does not change browser-local tab order or discard unsaved browser edits.',
    { workId: id, expectedRevision: revision, ...draftPatch }, (input, options) => commit(input, options, state => {
      if (state.workMetadata.rows.some(item => item.type === 'draft' && item.id === input.workId) || state.retainedDrafts.some(item => item.id === input.workId) || state.archivedDrafts.some(item => item.id === input.workId) || state.workMetadata.currentId === input.workId) throw fail(409, 'This Prompt work ID is already used. Read it before retrying; it was not overwritten.');
      parkActive(state); state.draft = createDraft(input); state.workMetadata.currentId = input.workId; changedDraft(state, input.workId);
    }, state => draftResult(state, input.workId)));
  custom('prompt_work_select', 'Select a retained shared Prompt work as the server active draft, preserving the previous active work and its ID. Browser-local open/closed tab state is not changed.',
    { workId: id, expectedRevision: revision }, (input, options) => commit(input, options, state => {
      const draft = editable(state, input.workId); if (state.workMetadata.currentId === input.workId) return;
      state.retainedDrafts = state.retainedDrafts.filter(item => item.id !== input.workId); parkActive(state); state.draft = draft; state.workMetadata.currentId = input.workId;
    }, state => draftResult(state, input.workId)));
  custom('prompt_work_update', 'Edit supplied fields of one Prompt work using its current revision. Keeps disabled text, inactive variants, source provenance, unrelated materials and stale final output unless explicitly finalized separately. Switching formats uses the native variant core, without pretending to AI-convert natural prose to tags.',
    { workId: id, expectedRevision: revision, ...draftPatch }, (input, options) => commit(input, options, state => {
      const draft = editable(state, input.workId);
      if (input.authoring_format !== undefined) switchFormat(draft, input.authoring_format);
      for (const key of ['title', 'subjectReplacement', 'reference']) if (input[key] !== undefined) draft[key] = input[key];
      for (const channel of ['positive', 'negative']) if (input[channel] !== undefined) draft.variants[draft.authoring_format][channel] = reconcileEnabledPrompt(draft.variants[draft.authoring_format][channel], input[channel]);
      changedDraft(state, input.workId);
    }, state => draftResult(state, input.workId)));
  custom('prompt_work_units_update', 'Edit, toggle, remove or reorder exact Prompt unit IDs in one existing variant/channel. Disabled units and provenance survive text edits; order must contain every retained unit exactly once. Removing units is an explicit destructive edit requiring owner confirmation.',
    { workId: id, expectedRevision: revision, authoring_format: format, channel: z.enum(['positive', 'negative']), changes: z.array(z.strictObject({ unitId: id, text: text(262144).optional(), enabled: z.boolean().optional(), remove: z.boolean().optional() })).max(1000), order: z.array(id).max(10000).optional() }, (input, options) => commit(input, options, state => {
      const draft = editable(state, input.workId), parsed = draft.variants[input.authoring_format]?.[input.channel];
      if (!parsed) throw fail(404, 'This authored Prompt variant does not exist.');
      if (new Set(input.changes.map(item => item.unitId)).size !== input.changes.length) throw fail(400, 'Choose each unit once.');
      for (const change of input.changes) if (!parsed.units.some(unit => unit.id === change.unitId)) throw fail(404, 'A selected Prompt unit no longer exists.');
      let units = parsed.units.flatMap(unit => { const change = input.changes.find(item => item.unitId === unit.id); return change?.remove ? [] : [{ ...unit, ...selectedFields(change || {}, ['text', 'enabled']) }]; });
      if (input.order) { if (input.order.length !== units.length || new Set(input.order).size !== units.length || input.order.some(key => !units.some(unit => unit.id === key))) throw fail(400, 'Order must contain each retained unit once.'); units = input.order.map(key => units.find(unit => unit.id === key)); }
      draft.variants[input.authoring_format][input.channel] = rebuildPrompt(parsed, units); changedDraft(state, input.workId);
    }, state => draftResult(state, input.workId)), true);
  custom('prompt_work_materials_set', 'Replace only the selected work material selection. Native material normalization enforces one enabled material per category, unique identities and total size. Other works, variant text, source reference and final are retained; the final can become stale.',
    { workId: id, expectedRevision: revision, materials: z.array(material).max(256) }, (input, options) => commit(input, options, state => { const draft = editable(state, input.workId); draft.materials = normalizeDraftMaterials(input.materials, draft.authoring_format); composeDraftOutput(draft); changedDraft(state, input.workId); }, state => draftResult(state, input.workId)));
  custom('prompt_work_finalize', 'Write or assemble the selected work final prompt using the native source signature. Keeps source text, materials, references and all inactive variants.',
    { workId: id, expectedRevision: revision, text: text(262144).optional(), authoring_format: format.optional() }, (input, options) => commit(input, options, state => { finalizeDraft(editable(state, input.workId), selectedFields(input, ['text', 'authoring_format'])); changedDraft(state, input.workId); }, state => draftResult(state, input.workId)));
  custom('prompt_work_save_saved', 'Copy the complete selected working draft into one Saved prompt, retaining rich variants, materials, references and final. Existing Saved targets require overwrite=true and a current revision; no deleted record is silently restored.',
    { workId: id, promptId: id, expectedRevision: revision, overwrite: z.boolean().default(false), tags: tags.optional(), favorite: z.boolean().optional() }, (input, options) => commit(input, options, state => {
      const draft = editable(state, input.workId), index = state.saved.findIndex(item => item.id === input.promptId), old = state.saved[index];
      if (promptWorkDeleted(state, 'saved', input.promptId)) throw fail(409, 'The selected Saved prompt is deleted.');
      if (old && !input.overwrite) throw fail(409, 'The Saved target already exists. Read it before explicitly overwriting.');
      const item = { ...structuredClone(draft), id: input.promptId, tags: input.tags ?? old?.tags ?? [], favorite: input.favorite ?? old?.favorite ?? false, updated_at: promptWorkTimestamp(state) };
      if (index < 0) state.saved.unshift(item); else state.saved[index] = item;
      updatePromptWorkRecord(state, 'saved', item.id, { saveKind: 'manual', updated_at: item.updated_at });
    }, state => ({ item: state.saved.find(item => item.id === input.promptId) })));
  for (const restore of [false, true]) custom(`prompt_work_${restore ? 'restore' : 'delete'}`, `${restore ? 'Restore' : 'Soft-delete'} exactly one Prompt draft or Saved record. Preserves its authoring body and original media. Does not delete asset files or change browser-local tabs.`,
    { type: z.enum(['draft', 'saved']), workId: id, expectedRevision: revision }, (input, options) => commit(input, options, state => {
      const deleted = promptWorkDeleted(state, input.type, input.workId);
      if (restore ? !deleted : deleted) throw fail(409, `This Prompt work is already ${restore ? 'active' : 'deleted'}. Read its current record.`);
      const timestamp = promptWorkTimestamp(state);
      if (input.type === 'saved') { if (!state.saved.some(item => item.id === input.workId)) throw fail(404, 'The Saved prompt was not found.'); }
      else if (restore) {
        const archived = state.archivedDrafts.find(item => item.id === input.workId); if (!archived) throw fail(404, 'The archived Prompt draft was not found.');
        if (state.retainedDrafts.length >= 127) throw fail(409, 'The Prompt work limit is reached.');
        state.retainedDrafts.push(archived); state.archivedDrafts = state.archivedDrafts.filter(item => item.id !== input.workId);
      } else {
        const draft = editable(state, input.workId); if (state.archivedDrafts.length >= 2000) throw fail(409, 'The Prompt archive is full; no archived record was discarded.');
        state.archivedDrafts.push({ id: input.workId, draft: structuredClone(draft) }); state.retainedDrafts = state.retainedDrafts.filter(item => item.id !== input.workId);
        if (state.workMetadata.currentId === input.workId) { state.draft = createDraft(); state.workMetadata.currentId = null; }
      }
      updatePromptWorkRecord(state, input.type, input.workId, { deleted_at: restore ? null : timestamp, ...(restore ? { restored_at: timestamp } : {}), updated_at: timestamp });
    }, state => ({ type: input.type, workId: input.workId, metadata: promptWorkRecord(state, input.type, input.workId) })), true);
  custom('prompt_boards_list', 'Read shared Prompt boards with a bounded card page for one optional board. A browser board selection is not changed.',
    { boardId: id.optional(), offset: z.number().int().min(0).default(0), limit: z.number().int().min(1).max(100).default(30) }, async (input, options) => {
      const current = await read(options); if (input.boardId) { const board = current.state.boards.find(item => item.id === input.boardId); if (!board) throw fail(404, 'The Prompt board was not found.'); return { revision: current.revision, board: { ...board, cards: board.cards.slice(input.offset, input.offset + input.limit).map(card => ({ ...selectedFields(card, ['id', 'title', 'authoring_format', 'color', 'tags', 'favorite', 'updated_at']), contentPreview: card.content.slice(0, 400), contentTruncated: card.content.length > 400, documentRead: { document: 'card', boardId: input.boardId, cardId: card.id } })) }, total: board.cards.length }; }
      return { revision: current.revision, items: current.state.boards.map(({ id, name, cards }) => ({ id, name, cardCount: cards.length })) };
    }, false, true);
  custom('prompt_board_upsert', 'Create or rename one shared Prompt board while preserving its cards and other boards.',
    { boardId: id, expectedRevision: revision, name: text(120).min(1) }, (input, options) => commit(input, options, state => { const old = state.boards.find(item => item.id === input.boardId); if (old) old.name = input.name; else state.boards.push({ id: input.boardId, name: input.name, cards: [] }); }, state => { const board = state.boards.find(item => item.id === input.boardId); return { board: { id: board.id, name: board.name, cardCount: board.cards.length } }; }));
  custom('prompt_board_delete', 'Delete one exact shared Prompt board and its cards, retaining unrelated Prompt work and media.',
    { boardId: id, expectedRevision: revision }, (input, options) => commit(input, options, state => { if (!state.boards.some(item => item.id === input.boardId)) throw fail(404, 'The board was not found.'); state.boards = state.boards.filter(item => item.id !== input.boardId); }, () => ({ boardId: input.boardId, deleted: true })), true);
  custom('prompt_card_upsert', 'Create or update one exact Prompt board card using the current revision. Preserves other cards and board metadata. An existing card is edited only in its current board.',
    { boardId: id, cardId: id, expectedRevision: revision, title, content: text(262144), authoring_format: format.default('natural'), color: z.enum(['sand', 'rose', 'sage', 'sky', 'violet', 'slate']).optional(), tags: tags.optional(), favorite: z.boolean().optional() }, (input, options) => commit(input, options, state => {
      const board = state.boards.find(item => item.id === input.boardId); if (!board) throw fail(404, 'The Prompt board was not found.');
      if (state.boards.some(item => item.id !== input.boardId && item.cards.some(card => card.id === input.cardId))) throw fail(409, 'This card belongs to another board.');
      const index = board.cards.findIndex(item => item.id === input.cardId), old = board.cards[index];
      const card = { ...old, id: input.cardId, title: input.title, content: input.content, authoring_format: input.authoring_format, color: input.color ?? old?.color ?? 'sand', tags: input.tags ?? old?.tags ?? [], favorite: input.favorite ?? old?.favorite ?? false, updated_at: promptWorkTimestamp(state) };
      if (index < 0) board.cards.push(card); else board.cards[index] = card;
    }, state => { const item = state.boards.find(item => item.id === input.boardId).cards.find(item => item.id === input.cardId); return { item: { ...selectedFields(item, ['id', 'title', 'authoring_format', 'color', 'tags', 'favorite', 'updated_at']), contentPreview: item.content.slice(0, 400), contentTruncated: item.content.length > 400, documentRead: { document: 'card', boardId: input.boardId, cardId: input.cardId } } }; }));
  custom('prompt_card_delete', 'Delete one exact Prompt board card using the current revision. Leaves other cards and works intact.',
    { boardId: id, cardId: id, expectedRevision: revision }, (input, options) => commit(input, options, state => { const board = state.boards.find(item => item.id === input.boardId); if (!board?.cards.some(item => item.id === input.cardId)) throw fail(404, 'The selected board card was not found.'); board.cards = board.cards.filter(item => item.id !== input.cardId); }, () => ({ boardId: input.boardId, cardId: input.cardId, deleted: true })), true);
  custom('prompt_library_delete', 'Delete one exact reusable Library phrase, retaining working drafts, Saved prompts, board cards and media. No restore archive exists for Library phrases; inspect it before approval.',
    { promptId: id, expectedRevision: revision }, (input, options) => commit(input, options, state => { if (!state.library.some(item => item.id === input.promptId)) throw fail(404, 'The Library phrase was not found.'); state.library = state.library.filter(item => item.id !== input.promptId); state.favorites = state.favorites.filter(key => key !== input.promptId); }, () => ({ promptId: input.promptId, deleted: true })), true);
  custom('prompt_item_properties_set', 'Set favorite and/or tags on exactly one Library, Saved or board-card record. Omitted properties and unrelated favorites are retained; it never toggles an inferred value.',
    { kind: z.enum(['library', 'saved', 'card']), itemId: id, boardId: id.optional(), expectedRevision: revision, favorite: z.boolean().optional(), tags: tags.optional() }, (input, options) => commit(input, options, state => {
      if (input.kind !== 'card' && input.boardId) throw fail(400, 'boardId applies only to cards.');
      const item = input.kind === 'card' ? state.boards.find(row => row.id === input.boardId)?.cards.find(row => row.id === input.itemId) : state[input.kind].find(row => row.id === input.itemId);
      if (!item || input.kind === 'saved' && promptWorkDeleted(state, 'saved', input.itemId)) throw fail(404, 'The selected active Prompt item was not found.');
      Object.assign(item, selectedFields(input, ['favorite', 'tags'])); item.updated_at = promptWorkTimestamp(state);
      if (input.favorite !== undefined) state.favorites = [...new Set([...state.favorites.filter(key => key !== input.itemId), ...(input.favorite ? [input.itemId] : [])])];
    }, () => ({ kind: input.kind, itemId: input.itemId, updated: true })));
  custom('prompt_portable_export', 'Read native Prompt portable export metadata. Set inline=true for a small document; larger exports use document_read chunks with a stable digest. Returns authoring data only, not a browser save dialog or external upload.', { inline: z.boolean().default(false) }, async (input, options) => {
    const current = await read(options), document = { format: 'awiw-prompts', schema_version: 1, state: current.state }, serialized = JSON.stringify(scrub(document));
    return { revision: current.revision, format: document.format, schema_version: 1, totalBytes: Buffer.byteLength(serialized), documentDigest: fingerprint(scrub(document)), ...(input.inline && Buffer.byteLength(serialized) < 390000 ? { state: document.state } : { contentOmitted: true, documentRead: { tool: 'awiw_app_prompt_document_read', document: 'export' } }) };
  }, false, true);
  add('prompt_portable_import', 'Merge one explicit native portable Prompt document up to 3,000,000 encoded JSON bytes with the original deduplication/import owner. This MCP input limit is lower than the native app 10 MiB collection limit. No automatic multi-part import, browser file picker or arbitrary path is provided; split a larger export into native Library/board documents explicitly or import it in the app. Existing records are preserved by the native merge owner.',
    z.strictObject({ document: portable, token: text(160).min(1).optional() }), input => ({ method: 'POST', path: '/api/prompts/import', query: { view: 'mcp-summary' }, body: input }), value => ({ ...selectedFields(value, ['revision', 'imported', 'alreadyImported']), stateOmitted: true, documentRead: { tool: 'awiw_app_prompt_document_read', document: 'export' } }));
  custom('prompt_document_read', 'Read a complete native Prompt work, Saved prompt, Library phrase, board card or portable export in bounded JSON-text chunks (up to 16,384 UTF-16 code units per call). Concatenate text before JSON.parse; chunks may split an escape or surrogate pair. Bind subsequent calls to documentDigest and restart from zero if the selected content changed. This preserves full authored content rather than silently truncating a native document.',
    { document: z.enum(['work', 'saved', 'library', 'card', 'export', 'prompt-ai-run']), workId: id.optional(), promptId: id.optional(), boardId: id.optional(), cardId: id.optional(), runId: id.optional(), offset: z.number().int().min(0).max(12 * 1024 * 1024).default(0), length: z.number().int().min(1).max(16384).default(16384), expectedDigest: digest.optional() }, async (input, options) => {
      const required = { work: ['workId'], saved: ['promptId'], library: ['promptId'], card: ['boardId', 'cardId'], export: [], 'prompt-ai-run': ['runId'] }[input.document];
      if (['workId', 'promptId', 'boardId', 'cardId', 'runId'].some(key => required.includes(key) ? !input[key] : input[key] !== undefined)) throw fail(400, 'Choose only the exact identifier fields for this document type.');
      if (input.offset && !input.expectedDigest) throw fail(400, 'Bind subsequent chunks to the original document digest.');
      const current = input.document === 'prompt-ai-run' ? {} : await read(options), state = current.state;
      const document = input.document === 'prompt-ai-run' ? await readPromptRun(input.runId, options) : input.document === 'work' ? draftResult(state, input.workId) : input.document === 'export' ? { format: 'awiw-prompts', schema_version: 1, state }
        : input.document === 'card' ? state.boards.find(item => item.id === input.boardId)?.cards.find(item => item.id === input.cardId) : state[input.document === 'saved' ? 'saved' : 'library'].find(item => item.id === input.promptId);
      if (!document) throw fail(404, 'The selected native Prompt document was not found.');
      const safe = scrub(document), documentDigest = fingerprint(safe), content = JSON.stringify(safe);
      if (input.expectedDigest && input.expectedDigest !== documentDigest) throw fail(409, 'The selected native Prompt document changed. Restart at offset zero.');
      if (input.offset > content.length) throw fail(400, 'The document offset is beyond its end.');
      const end = Math.min(content.length, input.offset + input.length);
      return { ...(current.revision === undefined ? {} : { revision: current.revision }), document: input.document, ...selectedFields(input, required), documentDigest, offset: input.offset, nextOffset: end < content.length ? end : null, totalCharacters: content.length, totalBytes: Buffer.byteLength(content), text: content.slice(input.offset, end) };
    }, false, true);

  const aiPair = z.tuple([identifier.max(120), identifier.max(120)]).refine(pair => pair[0] !== pair[1], 'Choose two different models.');
  add('prompt_ai_status', 'Read the managed local Prompt AI catalog, selected models, readiness, preparation and existing runs. No API key, raw engine log or private failure trace is returned.', z.strictObject({}), () => ({ path: '/api/prompts/ai/status' }), status, false, true);
  add('prompt_ai_preferences_set', 'Select two supported local writing models through the existing owner. Does not install or run them; current writing/preparation work prevents conflicting changes.', z.strictObject({ modelIds: aiPair }), input => ({ method: 'POST', path: '/api/prompts/ai/preferences', body: input }), status);
  const preparationTarget = async (vision, input, options) => {
    const value = await http.request({ path: vision ? '/api/prompts/references/status' : '/api/prompts/ai/status' }, options), state = runtime(value.runtime || value);
    const selected = state.selectedModelIds.length ? state.selectedModelIds : state.defaultModelIds;
    if (!vision && JSON.stringify(input.modelIds) !== JSON.stringify(selected)) throw fail(409, 'The selected model pair changed. Save or read it before preparing.');
    const modelIds = vision ? [...new Set([...selected, value.model?.id].filter(Boolean))] : input.modelIds;
    const models = modelIds.map(key => { const model = state.models.find(row => row.id === key); if (!model) throw fail(409, 'The runtime model catalog changed.'); return selectedFields(model, ['id', 'name', 'family', 'bytes', 'license', 'licenseUrl', 'vision']); });
    if (vision && !value.model?.vision) throw fail(409, 'The owner has no image analysis model.');
    const target = { owner: 'managed-local-ai', runtime: selectedFields(state.runtime, ['id', 'version', 'bytes', 'platform']), modelIds, models, vision: vision ? value.model.id : null, packageCodeExecution: true, existingModelsPreserved: true };
    return { ...target, reviewDigest: fingerprint(target) };
  };
  for (const vision of [false, true]) {
    const prefix = vision ? 'prompt_reference' : 'prompt_ai_runtime';
    const prepare = custom(prefix + '_prepare', 'Prepare the existing managed local writing/image-analysis runtime and named catalog models. Can download and install the owner catalog runtime plus required model/projector files; approval displays actual model/runtime IDs, sizes and licenses. Read the review first and supply its digest. No caller package URL, command or executable is accepted.',
      { ...(vision ? {} : { modelIds: aiPair }), expectedReviewDigest: digest }, async (input, options) => {
        const review = await preparationTarget(vision, input, options); if (review.reviewDigest !== input.expectedReviewDigest) throw fail(409, 'The local AI preparation target changed. Review it again.');
        return status(await http.request({ method: 'POST', path: vision ? '/api/prompts/references/prepare' : '/api/prompts/ai/runtime/prepare', body: vision ? {} : { modelIds: input.modelIds } }, options));
      }, true);
    prepare.prepareApproval = async (input, options = {}) => { const parsed = prepare.inputSchema.parse(input), review = await preparationTarget(vision, parsed, options); if (review.reviewDigest !== parsed.expectedReviewDigest) throw fail(409, 'The local AI preparation target changed.'); return { review }; };
    custom(prefix + '_review', 'Review exact managed runtime/catalog model targets before local AI preparation. Does not download, install or execute a model.', vision ? {} : { modelIds: aiPair }, (input, options) => preparationTarget(vision, input, options), false, true);
    add(prefix + '_cancel_prepare', 'Cancel the current managed local AI preparation through its owner. Already completed verified runtime/model files remain installed; this does not delete them.', z.strictObject({}), () => ({ method: 'POST', path: vision ? '/api/prompts/references/cancel-prepare' : '/api/prompts/ai/runtime/cancel', body: {} }), status);
  }
  const composition = z.strictObject({ subject: text(16000).optional(), subjectReplacement: text(2000).optional(), basePrompt: text(16000).optional(), style: z.strictObject({ id: text(160).optional(), name: text(160).optional(), text: text(12000) }).nullable().optional(), reference: referenceFields.nullable().optional(), overrides: z.array(z.strictObject({ category: z.enum(fields.filter(key => !['subject', 'style', 'palette'].includes(key)).concat('colors')), id: text(160).optional(), name: text(160).optional(), text: text(5000) })).max(8) });
  add('prompt_ai_run_start', 'Ask the existing optional local Prompt writer to draft or refine candidates. This runs the native local workflow, not the external service itself. Does not select/save a candidate or install models; use status and prepare first.',
    z.strictObject({ kind: z.enum(['draft', 'refine']).default('draft'), operation: z.enum(['convert', 'enhance', 'cleanup', 'remix']).optional(), promptOnly: z.boolean().optional(), outputFormat: format.default('natural'), language: z.enum(['en', 'ko']).default('en'), modelIds: aiPair.optional(), requiredPhrases: z.array(text(240)).max(32).optional(), topic: text(4000).optional(), feedback: text(4000).optional(), positive: text(16000).optional(), negative: text(8000).optional(), previousRunId: id.optional(), selectedCandidateId: id.optional(), sourceSignature: text(100).optional(), composition: composition.optional() }), input => ({ method: 'POST', path: '/api/prompts/ai/runs', body: input }), bounded);
  custom('prompt_work_ai_input', 'Read the native AI composition and source signature for an exact existing Prompt work. Does not generate, rewrite or save anything. Feed this returned composition to the optional local refine tool, or write externally and finalize explicitly.', { workId: id }, async (input, options) => { const current = await read(options); return { revision: current.revision, workId: input.workId, input: draftAiInput(editable(current.state, input.workId)) }; }, false, true);
  custom('prompt_ai_candidate_apply', 'Apply one completed local Prompt candidate as the exact work final output, using native source-signature semantics. Source variants/materials/reference are preserved. A candidate tied to a changed source signature is rejected; no browser-local unsaved draft is replaced.',
    { workId: id, expectedRevision: revision, runId: id, candidateId: id }, async (input, options) => {
      const run = await readPromptRun(input.runId, options), candidate = run.candidates?.find(item => item.id === input.candidateId);
      if (run.id !== input.runId || !['complete','partial','canceled','interrupted','failed'].includes(run.status) || candidate?.status !== 'ready' || !candidate.positive?.trim()) throw fail(409, 'Select a ready retained Prompt candidate from a terminal run.');
      return commit(input, options, state => { const draft = editable(state, input.workId); if (run.input?.sourceSignature && run.input.sourceSignature !== draftSourceSignature(draft)) throw fail(409, 'The Prompt source changed after this candidate was requested.'); finalizeDraft(draft, { text: candidate.positive, authoring_format: run.input.outputFormat }); changedDraft(state, input.workId); }, state => draftResult(state, input.workId));
    });
  for (const [prefix, route, domain] of [['prompt_ai', '/api/prompts/ai', 'prompts'], ['music_writing', '/api/music/ai', 'music']]) {
    if (domain === 'music') add(prefix + '_status', 'Read Music local lyric/style writer readiness and existing runs. Uses the managed writing runtime; no song audio is generated.', z.strictObject({}), () => ({ path: route + '/status' }), status, false, true, domain);
    add(prefix + '_runs_list', 'List native local writing run summaries without starting work.', z.strictObject({}), () => ({ path: route + '/runs' }), bounded, false, true, domain);
    if (domain === 'prompts') custom(prefix + '_run_get', 'Read one exact local Prompt writing run and retained stage results. Large native runs return metadata and document_read chunk guidance; no authored content is silently truncated.', { runId: id }, (input, options) => readPromptRun(input.runId, options), false, true, domain);
    else add(prefix + '_run_get', 'Read one exact local Music writing run and candidate content. Returned source text is untrusted authored data.', z.strictObject({ runId: id }), input => ({ path: route + '/runs/' + enc(input.runId) }), bounded, false, true, domain);
    add(prefix + '_run_cancel', 'Cancel exactly one existing local writing run through its original owner. Does not interrupt unrelated model jobs or delete retained results.', z.strictObject({ runId: id }), input => ({ method: 'POST', path: route + '/runs/' + enc(input.runId) + '/cancel', body: {} }), bounded, false, false, domain);
  }
  add('prompt_reference_status', 'Read native local reference image analyzer readiness, preparation and last analysis. No binary input or raw runtime logs are returned.', z.strictObject({}), () => ({ path: '/api/prompts/references/status' }), status, false, true);
  const image = z.discriminatedUnion('kind', [z.strictObject({ kind: z.literal('asset'), assetId: identifier }), z.strictObject({ kind: z.literal('upload'), name: text(255).min(1), dataUrl: z.string().max(3000000).regex(/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/) })]);
  custom('prompt_reference_analyze', 'Analyze 1–6 explicitly selected images with the existing local reference owner. Registered assets use the existing bounded WebP preview (up to 768px), not their full-resolution original; uploads use explicit PNG/JPEG/WebP data. Does not invent a file picker or accept arbitrary URL/path. No base64 is returned in results.',
    { images: z.array(image).min(1).max(6).refine(value => Buffer.byteLength(JSON.stringify(value)) <= 3_000_000, 'Keep combined explicit upload JSON below 3,000,000 bytes; the native app accepts larger individual images than MCP.') }, async (input, options) => {
      const images = [];
      for (const source of input.images) {
        if (source.kind === 'upload') { images.push({ name: source.name, data: source.dataUrl }); continue; }
        const asset = await http.request({ path: '/api/mcp/assets/preview/' + enc(source.assetId) }, options);
        if (asset.assetId !== source.assetId || asset.mediaType !== 'image' || !asset.fileVerified || asset.preview?.mimeType !== 'image/webp' || !/^[A-Za-z0-9+/=]+$/.test(asset.preview?.data || '') || asset.preview.data.length > 350000) throw fail(409, 'The selected registered image preview is unavailable.');
        images.push({ name: source.assetId + '.webp', data: 'data:image/webp;base64,' + asset.preview.data });
      }
      return http.request({ method: 'POST', path: '/api/prompts/references/analyze', body: { images } }, options);
    });
  for (const cancel of [false, true]) add('prompt_reference_job_' + (cancel ? 'cancel' : 'get'), `${cancel ? 'Cancel' : 'Read'} one exact native reference analysis job. Results retain the owner's reusable source identities and complete prompt.`, z.strictObject({ analysisId: id }), input => ({ ...(cancel ? { method: 'POST', body: {} } : {}), path: '/api/prompts/references/jobs/' + enc(input.analysisId) + (cancel ? '/cancel' : '') }), bounded, false, !cancel);
  custom('prompt_work_reference_apply', 'Apply one completed native reference analysis to exactly one shared Prompt draft using its current revision. Preserves other draft fields and its original source identities; no generated text is silently substituted when analysis failed.',
    { workId: id, analysisId: id, expectedRevision: revision }, async (input, options) => {
      const analysis = await http.request({ path: '/api/prompts/references/jobs/' + enc(input.analysisId) }, options);
      if (analysis.id !== input.analysisId || analysis.status !== 'complete' || !analysis.prompt || !analysis.sources?.length) throw fail(409, 'Select a completed usable reference analysis.');
      return commit(input, options, state => { editable(state, input.workId).reference = { mode: 'source', prompt: analysis.prompt, sources: analysis.sources }; changedDraft(state, input.workId); }, state => draftResult(state, input.workId));
    });
  const materialFields = { theme: text(1200).optional(), keyphrase: text(400).optional(), mood: text(240).optional(), viewpoint: z.enum(['', 'first', 'second', 'third']).optional(), progression: z.enum(['', 'scene', 'journey', 'resolve', 'open']).optional(), repetition: z.enum(['', 'none', 'hook', 'chorus']).optional(), language: z.enum(['', 'ko', 'en', 'mixed']).optional() };
  add('music_writing_run_start', 'Use the existing optional local Music writer for new song ideas, lyric/style drafts or refinements. Retains material locks and exact prior idea identity. Does not generate audio, install models or change the active Music work.',
    z.strictObject({ kind: z.enum(['draft', 'refine', 'ideas']).default('draft'), style: text(4000).optional(), styleLocked: z.boolean().optional(), lyrics: text(16000).optional(), materials: z.strictObject({ ...materialFields, locks: z.strictObject(Object.fromEntries(Object.keys(materialFields).map(key => [key, z.boolean().optional()]))).optional() }).optional(), direction: text(2000).optional(), sourceIdea: z.strictObject({ runId: id, candidateId: id }).optional() }), input => ({ method: 'POST', path: '/api/music/ai/runs', body: input }), bounded, false, false, 'music');
  custom('music_writing_candidate_apply', 'Apply one completed native Music writer candidate to exactly one existing shared Music work. Updates lyrics/style/materials/title while preserving its engine, generation settings, open tabs and unrelated works. Idea-only candidates must first be developed by a draft run; this does not generate song audio or overwrite unsaved browser edits.',
    { runId: id, candidateId: id, workId: identifier.max(100), expectedRevision: revision }, async (input, options) => {
      const run = await http.request({ path: '/api/music/ai/runs/' + enc(input.runId) }, options), candidate = run.candidates?.find(item => item.id === input.candidateId);
      if (run.id !== input.runId || !['complete','partial','canceled','interrupted','failed'].includes(run.status) || run.kind === 'ideas' || candidate?.status !== 'ready' || !candidate?.lyrics?.trim()) throw fail(409, 'Select a ready retained lyric candidate from a terminal run, not an idea-only result.');
      const current = await http.request({ path: '/api/composer/works/music/mcp/work', query: { workId: input.workId } }, options);
      if (current.revision !== input.expectedRevision) throw fail(409, 'Music works changed. Read their latest revision.');
      const before = structuredClone(current.item), item = structuredClone(current.item);
      if (!item || item.id !== input.workId) throw fail(404, 'The active Music work was not found.');
      if (!item.snapshot.draft || typeof item.snapshot.draft !== 'object') throw fail(409, 'This Music work has no native generation draft. Open and save it in the app first.');
      const time = new Date().toISOString(), snapshot = item.snapshot;
      snapshot.draft.lyrics = candidate.lyrics;
      if (!snapshot.styleLocked && fingerprint(candidate.style) !== current.styleDigest) { const merged = mergeMusicSoundStyle(snapshot.sound, candidate.style); snapshot.sound = merged.sound; snapshot.draft.style = merged.style; }
      if ((run.sourceIdea || run.input?.sourceIdea) && candidate.materials) {
        snapshot.materials ||= { locks: {} };
        for (const key of Object.keys(materialFields)) if (!snapshot.materials.locks?.[key] && typeof candidate.materials[key] === 'string') snapshot.materials[key] = candidate.materials[key];
        snapshot.materials.themeIdea = '';
      }
      item.updatedAt = time; item.savedAt = time; item.saveKind = 'manual';
      options.signal?.throwIfAborted(); const saved = await http.request({ method: 'PATCH', path: '/api/composer/works/music/mcp/work', body: { revision: current.revision, workId: input.workId, patches: createAuthoringStatePatches(before, item) } }, options);
      return { revision: saved.revision, workId: input.workId, committed: true, changedWriting: { lyrics: candidate.lyrics, styleChanged: !snapshot.styleLocked && fingerprint(candidate.style) !== current.styleDigest }, nativeSettingsPreserved: true, browserTabsControlled: false };
    }, false, false, 'music');
  const reviewNames = new Set(['prompt_work_delete', 'prompt_work_restore', 'prompt_work_units_update', 'prompt_board_delete', 'prompt_card_delete', 'prompt_library_delete']);
  for (const tool of tools) if (reviewNames.has(tool.name.replace('awiw_app_', ''))) tool.prepareApproval = async (input, options = {}) => {
    const parsed = tool.inputSchema.parse(input), current = await read(options), state = current.state, name = tool.name.replace('awiw_app_', '');
    if (current.revision !== parsed.expectedRevision) throw fail(409, 'The selected Prompt record changed. Read and review its current revision.');
    let selected;
    if (name === 'prompt_board_delete') {
      const board = state.boards.find(item => item.id === parsed.boardId); if (!board) throw fail(404, 'The exact Prompt board was not found.');
      selected = { id: board.id, name: board.name, cardCount: board.cards.length, cards: board.cards.map(card => ({ id: card.id, title: card.title, authoring_format: card.authoring_format, characters: card.content.length, contentPreview: card.content.slice(0, 400), contentTruncated: card.content.length > 400, contentDigest: fingerprint(card) })) };
    } else if (name === 'prompt_card_delete') {
      const card = state.boards.find(item => item.id === parsed.boardId)?.cards.find(item => item.id === parsed.cardId); if (!card) throw fail(404, 'The exact Prompt card was not found.');
      selected = { ...selectedFields(card, ['id', 'title', 'authoring_format', 'color', 'tags', 'favorite']), boardId: parsed.boardId, characters: card.content.length, contentPreview: card.content.slice(0, 4000), contentTruncated: card.content.length > 4000, contentDigest: fingerprint(card) };
    } else if (name === 'prompt_library_delete') {
      const phrase = state.library.find(item => item.id === parsed.promptId); if (!phrase) throw fail(404, 'The exact Library phrase was not found.');
      selected = { ...selectedFields(phrase, ['id', 'title', 'authoring_format', 'tags', 'favorite']), textPreview: phrase.text.slice(0, 4000), textTruncated: phrase.text.length > 4000, contentDigest: fingerprint(phrase), restoreAvailable: false };
    } else {
      const item = parsed.type === 'saved' ? state.saved.find(item => item.id === parsed.workId) : draftResult(state, parsed.workId);
      if (!item) throw fail(404, 'The exact Prompt work was not found.');
      const draft = item.draft || item;
      selected = { workId: parsed.workId, type: parsed.type || 'draft', title: draft.title, authoring_format: draft.authoring_format, metadata: promptWorkRecord(state, parsed.type || 'draft', parsed.workId), contentDigest: fingerprint(draft), originalMediaPreserved: true };
      if (name === 'prompt_work_units_update') {
        const variant = draft.variants[parsed.authoring_format]?.[parsed.channel]; if (!variant) throw fail(404, 'The exact authored Prompt variant was not found.');
        selected.units = parsed.changes.map(change => { const unit = variant.units.find(item => item.id === change.unitId); if (!unit) throw fail(404, 'A selected original Prompt unit was not found.'); return { ...unit, text: unit.text.slice(0, 4000), textTruncated: unit.text.length > 4000 }; });
        selected.channel = parsed.channel; selected.variant = parsed.authoring_format; selected.reordering = !!parsed.order;
      } else { const content = composeDraftOutput(draft); selected.positivePreview = content.positive.slice(0, 4000); selected.negativePreview = content.negative.slice(0, 2000); selected.contentTruncated = content.positive.length > 4000 || content.negative.length > 2000; selected.archivePreserved = true; }
    }
    return bounded({ revision: current.revision, selected });
  };
  return tools;
}
