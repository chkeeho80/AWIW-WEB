import { DatabaseSync } from 'node:sqlite';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { createDraft, draftHasContent, composeDraftOutput, normalizeDraftMaterials, normalizeDraftFinal, normalizeDraftSavedId, normalizeDraftSavedView, normalizeDraftSubjectReplacement, RETAINED_DRAFT_LIMIT, PROMPT_TEXT_LIMIT } from '../src/prompts-core.js';
import { MATERIAL_CATALOG, normalizeRandomizer } from '../src/prompts-materials.js';
import { normalizePromptReference } from '../src/prompt-reference-core.js';
import { ARCHIVED_PROMPT_WORK_LIMIT, normalizePromptWorkMetadata, mergePromptWorkMetadata, promptWorkRecord, promptWorkDeleted, updatePromptWorkRecord } from '../src/prompt-work-records.js';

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
const initialState = () => normalizePromptsState({ draft: {}, boards: [{ id: 'inbox', name: 'Inbox', cards: [] }] });
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function protectWorkRecords(previous,incoming,{permanentSavedDeletes=[]}={}){
  const state=structuredClone(incoming),metadata=mergePromptWorkMetadata(previous.workMetadata,incoming.workMetadata),archives=new Map((previous.archivedDrafts||[]).map(row=>[row.id,row]));
  state.workMetadata=metadata;
  const explicitDeletes=new Set(permanentSavedDeletes);
  state.workMetadata.rows=metadata.rows.filter(row=>row.type!=='saved'||!explicitDeletes.has(row.id));
  for(const row of previous.saved||[]){
    if(explicitDeletes.has(row.id)||!promptWorkDeleted(previous,'saved',row.id)||!promptWorkDeleted(state,'saved',row.id))continue;
    const index=state.saved.findIndex(value=>value.id===row.id);if(index<0)state.saved.push(row);else state.saved[index]=row;
  }
  for(const row of incoming.archivedDrafts||[]){
    const record=promptWorkRecord(state,'draft',row.id),requested=promptWorkRecord(incoming,'draft',row.id);
    if(record.restored_at&&!record.deleted_at&&(!requested.deleted_at||requested.deleted_at<=record.restored_at))continue;
    if(!archives.has(row.id))archives.set(row.id,row);
  }
  const retained=[];
  for(const row of state.retainedDrafts||[]){if(promptWorkDeleted(state,'draft',row.id)){if(!archives.has(row.id))archives.set(row.id,row);}else retained.push(row);}
  state.retainedDrafts=retained;
  // A browser opened before a restoration may omit the recovered closed work.
  // Keep that body until a newer explicit delete, rather than losing it in a PUT.
  const previousWorks=[...(previous.retainedDrafts||[]),...(previous.workMetadata?.currentId?[{id:previous.workMetadata.currentId,draft:previous.draft}]:[])];
  const requestedCurrent=incoming.workMetadata===undefined?previous.workMetadata?.currentId:incoming.workMetadata?.currentId;
  const requestedWorks=[...(incoming.retainedDrafts||[]),...(requestedCurrent?[{id:requestedCurrent,draft:incoming.draft}]:[])];
  for(const row of previousWorks){
    const old=promptWorkRecord(previous,'draft',row.id),record=promptWorkRecord(state,'draft',row.id);
    const requested=promptWorkRecord(incoming,'draft',row.id),requestedBody=requestedWorks.find(value=>value.id===row.id);
    if(old.restored_at&&(!requested.restored_at||requested.restored_at<old.restored_at)&&!(requested.deleted_at>old.restored_at)&&(!requestedBody||digest(requestedBody.draft)!==digest(row.draft)))throw fail(409,'This prompt work was restored in another browser. Reload or import your recovery copy.');
    if(old.restored_at&&!record.deleted_at&&!retained.some(value=>value.id===row.id)&&metadata.currentId!==row.id)retained.push(row);
  }
  if(metadata.currentId&&promptWorkDeleted(state,'draft',metadata.currentId)){
    if(!archives.has(metadata.currentId))archives.set(metadata.currentId,{id:metadata.currentId,draft:state.draft});
    state.draft=createDraft();metadata.currentId=null;
  }
  const activeIds=new Set([...retained.map(row=>row.id),...(metadata.currentId?[metadata.currentId]:[])]);
  for(const [key,row] of archives){
    const record=metadata.rows.find(value=>value.type==='draft'&&value.id===key);
    if(activeIds.has(key)&&!record?.deleted_at&&record?.restored_at)archives.delete(key);
    else if(activeIds.has(key))throw fail(400,'An archived prompt work requires an explicit restoration.');
  }
  state.archivedDrafts=[...archives.values()];
  return normalizePromptsState(state);
}
function portableImport(payload) {
  if (!object(payload)) throw fail(400, 'Invalid import document.');
  if (payload.format === 'awiw-prompts' && payload.schema_version === 1) return normalizePromptsState(payload.state);
  // Desktop library exports contain exact reusable text, not Compose state.
  if (payload.schema_version === 1 && Array.isArray(payload.items)) return normalizePromptsState({ library: payload.items });
  if (payload.format === 'awiw-browser-prompts-v2') return normalizePromptsState(payload.state);
  throw fail(400, 'Choose an AWIW prompt export or Desktop Prompt Library JSON.');
}
function mergeItems(existing, incoming, importedIds) {
  const result = [...existing], identities = new Map(result.map(item => [item.id, item]));
  for (const item of incoming) {
    const same = identities.get(item.id);
    if (same && digest(same) === digest(item)) { importedIds?.set(item.id, item.id); continue; }
    const next = same ? { ...item, id: randomUUID() } : item;
    importedIds?.set(item.id, next.id);
    result.push(next); identities.set(next.id, next);
  }
  return result;
}
function mergeState(current, incoming) {
  const state = structuredClone(current); state.retainedDrafts ||= [];state.archivedDrafts ||= [];
  const originalIncomingDraft=digest(incoming.draft);
  const before = state.library.length + state.saved.length + state.retainedDrafts.length + state.boards.reduce((n, b) => n + b.cards.length, 0);
  state.library = mergeItems(state.library, incoming.library);
  const importedSavedIds = new Map(), existingSavedCount = state.saved.length;
  state.saved = mergeItems(state.saved, incoming.saved, importedSavedIds);
  state.workMetadata=mergePromptWorkMetadata(current.workMetadata,{...incoming.workMetadata,rows:incoming.workMetadata.rows.map(row=>row.type==='saved'?{...row,id:importedSavedIds.get(row.id)||row.id}:row)});
  state.workMetadata.currentId=current.workMetadata?.currentId??null;
  // A portable Saved ID may collide with unrelated work on this installation.
  // Keep imported editing links inside the imported document, never that local ID.
  const relink = draft => ({ ...draft, savedId: draft.savedId ? importedSavedIds.get(draft.savedId) || null : null });
  state.saved = state.saved.map((item, index) => index < existingSavedCount ? item : relink(item));
  incoming = { ...incoming, draft: relink(incoming.draft), retainedDrafts: incoming.retainedDrafts.map(item => ({ ...item, draft: relink(item.draft) })) };
  for(const archived of incoming.archivedDrafts||[]){
    const mergedRecord=promptWorkRecord(state,'draft',archived.id),incomingRecord=promptWorkRecord(incoming,'draft',archived.id);
    if(mergedRecord.restored_at&&incomingRecord.deleted_at&&incomingRecord.deleted_at<=mergedRecord.restored_at)continue;
    const existing=state.archivedDrafts.find(row=>row.id===archived.id);
    if(existing&&digest(existing.draft)===digest(archived.draft))continue;
    const conflict=existing||state.retainedDrafts.some(row=>row.id===archived.id)||state.workMetadata.currentId===archived.id;
    const key=conflict?randomUUID():archived.id;
    state.archivedDrafts.push({id:key,draft:relink(archived.draft)});
    const metadata=incoming.workMetadata.rows.find(row=>row.type==='draft'&&row.id===archived.id);
    if(metadata)updatePromptWorkRecord(state,'draft',key,{...metadata,id:key});
  }
  const allCardIds = new Set(state.boards.flatMap(board => board.cards.map(card => card.id)));
  for (const board of incoming.boards) {
    const same = state.boards.find(b => b.id === board.id);
    if (same && digest(same) === digest(board)) continue;
    const cards = board.cards.map(card => { const next = allCardIds.has(card.id) ? { ...card, id: randomUUID() } : card; allCardIds.add(next.id); return next; });
    state.boards.push({ ...board, id: same ? randomUUID() : board.id, cards });
  }
  for (const retained of incoming.retainedDrafts) {
    if(promptWorkDeleted(state,'draft',retained.id))continue;
    if (state.retainedDrafts.some(item => digest(item.draft) === digest(retained.draft))) continue;
    if (state.retainedDrafts.length < RETAINED_DRAFT_LIMIT){
      const key=state.retainedDrafts.some(item => item.id === retained.id)?randomUUID():retained.id;
      state.retainedDrafts.push({...retained,id:key});
      const metadata=incoming.workMetadata.rows.find(row=>row.type==='draft'&&row.id===retained.id);if(metadata)updatePromptWorkRecord(state,'draft',key,{...metadata,id:key});
    }
    else state.saved.unshift({ id: randomUUID(), ...retained.draft, title: retained.draft.title || 'Imported working draft', tags: ['imported'], favorite: false, updated_at: new Date().toISOString() });
  }
  if (draftHasContent(incoming.draft)&&!promptWorkDeleted(state,'draft',incoming.workMetadata.currentId)&&!state.archivedDrafts.some(row=>digest(row.draft)===digest(incoming.draft))) {
    if (!draftHasContent(state.draft)){state.draft=incoming.draft;state.workMetadata.currentId=incoming.workMetadata.currentId||randomUUID();}
    else if (originalIncomingDraft!==digest(state.draft)&&digest(incoming.draft) !== digest(state.draft)) state.saved.unshift({ id: randomUUID(), ...incoming.draft, title: incoming.draft.title || 'Imported draft', tags: ['imported'], favorite: false, updated_at: new Date().toISOString() });
  }
  state.favorites = [...new Set([...state.favorites, ...incoming.favorites])];
  state.randomizer ||= normalizeRandomizer();
  state.randomizer.history=mergeItems(state.randomizer.history,incoming.randomizer.history);
  const normalized = protectWorkRecords(current,state);
  return { state: normalized, imported: normalized.library.length + normalized.saved.length + normalized.retainedDrafts.length + normalized.boards.reduce((n, b) => n + b.cards.length, 0) - before };
}
export async function createPromptsService({ dataDir, onSaved = () => {} }) {
  if (!path.isAbsolute(dataDir)) throw fail(400, 'Prompt data directory must be absolute.');
  await mkdir(dataDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, 'prompts.sqlite3'));
  db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS prompt_state (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL, payload TEXT NOT NULL); CREATE TABLE IF NOT EXISTS prompt_imports (token TEXT PRIMARY KEY, created_at TEXT NOT NULL);');
  db.prepare('INSERT OR IGNORE INTO prompt_state VALUES (1,0,?)').run(JSON.stringify(initialState()));
  const [styles, colors] = await Promise.all(['styles', 'colors'].map(kind => readFile(new URL(`../public/prompts/${kind}.json`, import.meta.url), 'utf8').then(JSON.parse)));
  const read = () => { const row = db.prepare('SELECT revision,payload FROM prompt_state WHERE id=1').get(); return { revision: row.revision, state: JSON.parse(row.payload) }; };
  // Working-draft autosaves are not activities. Emit only changes to Saved,
  // after the write (and any enclosing import transaction) has committed.
  const publishSaved = (before, after) => {
    const previous = new Map((before.saved || []).map(item => [item.id, item]));
    for (const item of after.saved || []) {
      const old = previous.get(item.id);
      previous.delete(item.id);
      if (old && digest(old) === digest(item)) continue;
      try { onSaved({ id: item.id, title: item.title, updatedAt: item.updated_at, action: old ? 'updated' : 'saved' }); } catch { /* Activity observers must not invalidate a committed save. */ }
    }
    for (const item of previous.values()) {
      try { onSaved({ id: item.id, title: item.title, updatedAt: new Date().toISOString(), action: 'removed' }); } catch {}
    }
  };
  const write = (state, revision) => {
    const result = db.prepare('UPDATE prompt_state SET revision=revision+1,payload=? WHERE id=1 AND revision=?').run(JSON.stringify(state), revision);
    if (!result.changes) throw fail(409, 'Prompts changed in another browser. Your edits are kept locally. Reload or import your recovery copy.');
    return { revision: revision + 1, state };
  };
  return {
    activitySaved() { return read().state.saved.map(item => ({ id: item.id, title: item.title, updatedAt: item.updated_at, action: 'saved' })); },
    async handle({ method, path: route, body }) {
      if (route !== '/api/prompts' && !route.startsWith('/api/prompts/')) return null;
      if (route === '/api/prompts/catalog' && method === 'GET') return { data: { styles, colors, ...MATERIAL_CATALOG } };
      if (route === '/api/prompts/state' && method === 'GET') return { data: read() };
      if (route === '/api/prompts/state' && method === 'PUT') {
        if (!object(body) || !Number.isSafeInteger(body.revision) || body.revision < 0) throw fail(400, 'A prompt revision is required.');
        const before = read().state;
        if(before.archivedDrafts?.length&&!before.workMetadata?.currentId&&!body.state?.workMetadata&&draftHasContent(normalizePromptsState(body.state).draft))throw fail(409,'Prompt work records changed. Reload before opening another draft.');
        const normalized=normalizePromptsState(body.state);
        if(!body.state?.workMetadata)delete normalized.workMetadata;
        const permanentSavedDeletes=body.permanentSavedDeletes===undefined?[]:list(body.permanentSavedDeletes,2000,'permanent Saved deletions').map(id);
        if(permanentSavedDeletes.some(key=>normalized.saved.some(row=>row.id===key)))throw fail(400,'A permanently deleted Saved prompt must be removed from the collection.');
        const result = write(protectWorkRecords(before,normalized,{permanentSavedDeletes}), body.revision);
        publishSaved(before, result.state);
        return { data: result };
      }
      if (route === '/api/prompts/export' && method === 'GET') return { data: { format: 'awiw-prompts', schema_version: 1, exported_at: new Date().toISOString(), state: read().state } };
      if (route === '/api/prompts/import' && method === 'POST') {
        const incoming = portableImport(body?.document), token = body?.token ? string(body.token, 160, 'migration token') : `file:${digest(body?.document)}`;
        db.exec('BEGIN IMMEDIATE');
        try {
          if (db.prepare('SELECT token FROM prompt_imports WHERE token=?').get(token)) { db.exec('COMMIT'); return { data: { ...read(), imported: 0, alreadyImported: true } }; }
          const current = read(), merged = mergeState(current.state, incoming), result = write(merged.state, current.revision);
          db.prepare('INSERT INTO prompt_imports VALUES (?,?)').run(token, new Date().toISOString()); db.exec('COMMIT');
          publishSaved(current.state, result.state);
          return { data: { ...result, imported: merged.imported, alreadyImported: false } };
        } catch (error) { db.exec('ROLLBACK'); throw error; }
      }
      throw fail(404, 'Prompt endpoint not found.');
    },
    close() { db.close(); },
  };
}
