import { DatabaseSync } from 'node:sqlite';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { createDraft, draftHasContent, RETAINED_DRAFT_LIMIT, PROMPT_TEXT_LIMIT } from '../src/prompts-core.js';
import { MATERIAL_CATALOG, normalizeRandomizer } from '../src/prompts-materials.js';
import { mergePromptWorkMetadata, promptWorkRecord, promptWorkDeleted, updatePromptWorkRecord } from '../src/prompt-work-records.js';
import { applyAuthoringStatePatches, assertKnownAuthoringShape } from './authoring-state-patch.mjs';
import { createGeneratedPromptArchive } from './generated-prompt-archive.mjs';

import { normalizePromptsState } from './prompt-authoring-contracts.mjs';
export { normalizePromptsState } from './prompt-authoring-contracts.mjs';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const string = (value, max = PROMPT_TEXT_LIMIT, label = 'text') => {
  if (typeof value !== 'string' || value.length > max || value.includes('\0')) throw fail(400, `Invalid prompt ${label}.`);
  return value;
};
const list = (value, limit, label) => { if (!Array.isArray(value) || value.length > limit) throw fail(400, `Invalid ${label} list.`); return value; };
const id = value => string(value, 160, 'identifier') || (() => { throw fail(400, 'Empty prompt identifier.'); })();
const initialState = () => normalizePromptsState({ draft: {}, boards: [{ id: 'inbox', name: 'Inbox', cards: [] }] });
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function protectWorkRecords(previous,incoming,{permanentSavedDeletes=[],permanentDraftDeletes=[]}={}){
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
  // Closed drafts are kept through ordinary saves. Only an explicit, named request removes one for good,
  // and never a draft that is still open.
  for(const key of permanentDraftDeletes){if(activeIds.has(key))throw fail(400,'An open prompt work cannot be permanently deleted.');archives.delete(key);metadata.rows=metadata.rows.filter(row=>row.type!=='draft'||row.id!==key);}
  state.workMetadata.rows=state.workMetadata.rows.filter(row=>row.type!=='draft'||!permanentDraftDeletes.includes(row.id));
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
export async function createPromptsService({ dataDir, onSaved = () => {}, generatedArchive }) {
  if (!path.isAbsolute(dataDir)) throw fail(400, 'Prompt data directory must be absolute.');
  await mkdir(dataDir, { recursive: true });
  const ownsGeneratedArchive=!generatedArchive;
  generatedArchive ||= createGeneratedPromptArchive({dataDir});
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
    async handle({ method, path: route, body, query }) {
      if (route !== '/api/prompts' && !route.startsWith('/api/prompts/')) return null;
      const summary = (query instanceof URLSearchParams ? query.get('view') : query?.view) === 'mcp-summary';
      if(route==='/api/prompts/generated'&&method==='GET')return {data:generatedArchive.list(query||{})};
      if(route==='/api/prompts/generated-groups'&&method==='GET')return {data:generatedArchive.groups(query||{})};
      const generatedRuns=route.match(/^\/api\/prompts\/generated\/(generated_[a-f0-9]{64})\/runs$/);
      if(generatedRuns&&method==='GET')return {data:generatedArchive.runs(generatedRuns[1])};
      const generatedAction=route.match(/^\/api\/prompts\/generated\/(generated_[a-f0-9]{64})\/(trash|restore)$/);
      if(generatedAction&&method==='POST')return {data:generatedArchive[generatedAction[2]](generatedAction[1])};
      if(/^\/api\/prompts\/generated\/generated_[a-f0-9]{64}$/.test(route)&&method==='DELETE')return {data:generatedArchive.remove(route.slice('/api/prompts/generated/'.length))};
      if(route.startsWith('/api/prompts/generated/')&&method==='GET')return {data:{item:generatedArchive.get(route.slice('/api/prompts/generated/'.length))}};
      if (route === '/api/prompts/catalog' && method === 'GET') return { data: { styles, colors, ...MATERIAL_CATALOG } };
      if (route === '/api/prompts/state' && method === 'GET') return { data: read() };
      if (route === '/api/prompts/mcp/state' && method === 'PATCH') {
        if (!object(body) || Object.keys(body).some(key => !['revision', 'patches'].includes(key)) || !Number.isSafeInteger(body.revision) || body.revision < 0) throw fail(400, 'Choose a current Prompt revision and exact authoring changes.');
        db.exec('BEGIN IMMEDIATE');
        let result, before;
        try {
          const current = read(); before = current.state;
          if (current.revision !== body.revision) throw fail(409, 'Prompt work changed before this edit. Read its current revision.');
          const next = applyAuthoringStatePatches(before, body.patches, { roots: ['draft', 'retainedDrafts', 'archivedDrafts', 'workMetadata', 'library', 'saved', 'boards', 'favorites', 'randomizer'] });
          const normalized = normalizePromptsState(next); assertKnownAuthoringShape(next, normalized);
          result = write(protectWorkRecords(before, normalized), current.revision);
          db.exec('COMMIT');
        } catch (error) { db.exec('ROLLBACK'); throw error; }
        publishSaved(before, result.state);
        return { data: { revision: result.revision, committed: true } };
      }
      // Read-only fixed endpoint for bounded MCP transport. A native collection
      // can exceed one tool result or the HTTP client's default response bound.
      // Every subsequent chunk must bind the same owner revision; no stale
      // fragments from another browser's write may be combined into a document.
      if (route === '/api/prompts/mcp/state-chunk' && method === 'GET') {
        const values = query instanceof URLSearchParams ? Object.fromEntries(query) : query || {};
        if (!object(values) || Object.keys(values).some(key => !['offset', 'length', 'expectedRevision'].includes(key))) throw fail(400, 'Use supported Prompt chunk query fields.');
        const integer = (value, fallback, maximum) => {
          if (value === undefined) return fallback;
          if (!/^(?:0|[1-9]\d*)$/.test(String(value)) || !Number.isSafeInteger(Number(value)) || Number(value) > maximum) throw fail(400, 'Choose a valid Prompt document offset, length or revision.');
          return Number(value);
        };
        const offset = integer(values.offset, 0, 12 * 1024 * 1024), length = integer(values.length, 32768, 32768);
        if (length < 1) throw fail(400, 'Choose a nonempty Prompt chunk length.');
        const current = read(), expected = integer(values.expectedRevision, undefined, Number.MAX_SAFE_INTEGER);
        if (offset && expected === undefined) throw fail(400, 'Bind subsequent Prompt chunks to the original revision.');
        if (expected !== undefined && expected !== current.revision) throw fail(409, 'Prompt collection changed during reading. Restart from offset zero.');
        const content = JSON.stringify(current.state);
        if (offset > content.length) throw fail(400, 'The Prompt document offset is beyond its end.');
        const end = Math.min(content.length, offset + length);
        return { data: { revision: current.revision, offset, nextOffset: end < content.length ? end : null, totalCharacters: content.length, text: content.slice(offset, end) } };
      }
      if (route === '/api/prompts/state' && method === 'PUT') {
        if (!object(body) || !Number.isSafeInteger(body.revision) || body.revision < 0) throw fail(400, 'A prompt revision is required.');
        const before = read().state;
        if(before.archivedDrafts?.length&&!before.workMetadata?.currentId&&!body.state?.workMetadata&&draftHasContent(normalizePromptsState(body.state).draft))throw fail(409,'Prompt work records changed. Reload before opening another draft.');
        const normalized=normalizePromptsState(body.state);
        if(!body.state?.workMetadata)delete normalized.workMetadata;
        const permanentSavedDeletes=body.permanentSavedDeletes===undefined?[]:list(body.permanentSavedDeletes,2000,'permanent Saved deletions').map(id);
        if(permanentSavedDeletes.some(key=>normalized.saved.some(row=>row.id===key)))throw fail(400,'A permanently deleted Saved prompt must be removed from the collection.');
        const permanentDraftDeletes=body.permanentDraftDeletes===undefined?[]:list(body.permanentDraftDeletes,2000,'permanent draft deletions').map(id);
        if(permanentDraftDeletes.some(key=>normalized.archivedDrafts.some(row=>row.id===key)))throw fail(400,'A permanently deleted draft must be removed from the collection.');
        const result = write(protectWorkRecords(before,normalized,{permanentSavedDeletes,permanentDraftDeletes}), body.revision);
        publishSaved(before, result.state);
        return { data: summary ? { revision: result.revision, committed: true } : result };
      }
      if (route === '/api/prompts/export' && method === 'GET') return { data: { format: 'awiw-prompts', schema_version: 1, exported_at: new Date().toISOString(), state: read().state } };
      if (route === '/api/prompts/import' && method === 'POST') {
        const incoming = portableImport(body?.document), token = body?.token ? string(body.token, 160, 'migration token') : `file:${digest(body?.document)}`;
        db.exec('BEGIN IMMEDIATE');
        try {
          if (db.prepare('SELECT token FROM prompt_imports WHERE token=?').get(token)) { db.exec('COMMIT'); const current = read(); return { data: { ...(summary ? { revision: current.revision } : current), imported: 0, alreadyImported: true } }; }
          const current = read(), merged = mergeState(current.state, incoming), result = write(merged.state, current.revision);
          db.prepare('INSERT INTO prompt_imports VALUES (?,?)').run(token, new Date().toISOString()); db.exec('COMMIT');
          publishSaved(current.state, result.state);
          return { data: { ...(summary ? { revision: result.revision } : result), imported: merged.imported, alreadyImported: false } };
        } catch (error) { db.exec('ROLLBACK'); throw error; }
      }
      throw fail(404, 'Prompt endpoint not found.');
    },
    close() { db.close();if(ownsGeneratedArchive)generatedArchive.close(); },
  };
}
