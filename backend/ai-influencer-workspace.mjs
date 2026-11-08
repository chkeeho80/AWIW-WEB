import { mkdir, readFile, lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { createAtomicStateStore } from './atomic-state-store.mjs';
import { composerSchemas } from '../mcp/composer-tools.mjs';
import { nativeEditRequestSchema } from './native-composer-contracts.mjs';
import { CHARACTER_BASE_REFERENCE_ROLES, CHARACTER_BODY_REFERENCE_ROLES, characterIsDeleted } from '../src/character-studio-state.js';
import { getInfluencerCutPlan, influencerGenerationDraft } from '../src/ai-influencer-cuts.js';
import { parseCharacterMcp } from './character-mcp-contracts.mjs';
import { influencerIntentDigest } from './ai-influencer-intent.mjs';

const validId = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const validHash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const plain = value => value && typeof value === 'object' && !Array.isArray(value);
const copy = value => structuredClone(value);
const canonical = value => Array.isArray(value) ? value.map(canonical) : plain(value)
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const hash = value => createHash('sha256').update(JSON.stringify(canonical(value)) ?? 'null').digest('hex');
const characterFingerprint = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const clean = (value, size = 200) => typeof value === 'string' ? value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').slice(0, size) : '';
const fail = (statusCode, code, message) => Object.assign(new Error(message), { statusCode, code: 'INFLUENCER_WORKSPACE_' + code });
const nodeId = (kind, identity) => kind + '_' + hash(identity).slice(0, 24);
const dataOf = result => result?.data ?? result;
const collectionPath = '/api/composer/works/ai-influencer';
const safeStatus = value => ['pending', 'queued', 'preparing', 'prepared', 'submitting', 'running', 'stopping', 'complete', 'failed', 'canceled', 'cancelled', 'uncertain', 'unknown'].includes(value) ? value : 'unknown';
const entryFields = new Set(['entryId', 'key', 'receiptFingerprint', 'roomId', 'runId', 'provider', 'callId', 'toolName', 'ownerKind', 'action', 'requestId', 'environmentId', 'characterId', 'cutId', 'role', 'nativeInterface', 'requestFingerprint', 'receiptStatus', 'createdAt', 'status', 'nativeId', 'assetId', 'sourceAssetId', 'ownerFingerprint', 'canonicalId', 'lifecycleVersion', 'sourceCharacterId', 'errorCode']);
function validEntry(entry) {
  return plain(entry) && !Object.keys(entry).some(key => !entryFields.has(key)) && validId(entry.entryId) && validHash(entry.key) && validHash(entry.receiptFingerprint)
    && ['codex', 'claude', 'user'].includes(entry.provider) && ['image-edit', 'character', 'authoring', 'influencer-production', 'influencer-assembly', 'character-selection'].includes(entry.ownerKind)
    && ['pending', 'confirmed', 'failed', 'recovery-required'].includes(entry.receiptStatus)
    && ['roomId', 'runId', 'callId', 'action'].every(key => validId(entry[key]))
    && ['requestId', 'environmentId', 'characterId', 'cutId', 'role', 'nativeId', 'assetId', 'sourceAssetId', 'canonicalId', 'sourceCharacterId', 'errorCode', 'toolName'].every(key => entry[key] === undefined || validId(entry[key]))
    && ['requestFingerprint', 'ownerFingerprint'].every(key => entry[key] === undefined || validHash(entry[key]))
    && (entry.nativeInterface === undefined || typeof entry.nativeInterface === 'boolean')
    && (entry.status === undefined || safeStatus(entry.status) === entry.status)
    && (entry.lifecycleVersion === undefined || Number.isSafeInteger(entry.lifecycleVersion) && entry.lifecycleVersion >= 0)
    && typeof entry.createdAt === 'string' && Number.isFinite(Date.parse(entry.createdAt));
}

/** A bounded binding journal. Generation, approval and saving stay with their owners. */
export async function createAiInfluencerWorkspace({ dataDir, composerWorks, characterStudio, readAsset, requestOwner,
  readComposerReceipt = () => null, readProductionState = () => null, readAssemblyState = () => null, storeFactory = createAtomicStateStore,
  maxWorks = 256, maxEntries = 512, maxBytes = 16 * 1024 * 1024 } = {}) {
  if (!composerWorks?.handle || !characterStudio?.get || typeof readAsset !== 'function' || typeof requestOwner !== 'function') throw new TypeError('Use the existing Influencer, Character and media owners.');
  await mkdir(dataDir, { recursive: true });
  const filename = join(dataDir, 'ai-influencer-workspace.json');
  let state = { schemaVersion: 1, works: {} }, closed = false, writes = Promise.resolve();
  try {
    const stat = await lstat(filename);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > maxBytes) throw fail(503, 'STORAGE_INVALID', 'Workspace bindings could not be verified. Existing data was preserved.');
    state = JSON.parse(await readFile(filename, 'utf8'));
    if (state?.schemaVersion !== 1 || !plain(state.works) || Object.keys(state.works).length > maxWorks) throw fail(503, 'STORAGE_INVALID', 'Workspace bindings are invalid. Existing data was preserved.');
    for (const [workId, row] of Object.entries(state.works)) if (!validId(workId) || row.workId !== workId || !Number.isSafeInteger(row.revision)
      || !Array.isArray(row.entries) || row.entries.length > maxEntries || row.entries.some(entry => !validEntry(entry))) throw fail(503, 'STORAGE_INVALID', 'Workspace binding records are invalid. Existing data was preserved.');
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const store = storeFactory({ path: filename, initialState: state }), tickets = new WeakMap(), listeners = new Set();
  const record = workId => Object.hasOwn(state.works, workId) ? state.works[workId] : { workId, revision: 0, entries: [] };
  async function commit(workId, update) {
    const operation = writes.then(async () => {
      if (closed) throw fail(503, 'CLOSED', 'The Influencer workspace is closing.');
      const next = copy(state), row = copy(record(workId)), before = hash(row);
      await update(row);
      if (before === hash(row)) return copy(row);
      row.revision++; next.works[workId] = row;
      if (Object.keys(next.works).length > maxWorks || row.entries.length > maxEntries || Buffer.byteLength(JSON.stringify(next)) > maxBytes) throw fail(409, 'LIMIT', 'The retained workspace limit was reached. Preserve this work and start another work; no history was discarded.');
      await store.save(next); state = next;
      for (const listener of listeners) { try { listener({ workId, graphRevision: row.revision }); } catch { /* A view notification cannot change an owner receipt. */ } }
      return copy(row);
    });
    writes = operation.catch(() => {}); return operation;
  }
  async function work(workId) {
    if (!validId(workId)) throw fail(404, 'WORK_UNAVAILABLE', 'Open an available Influencer work.');
    const collection = dataOf(await composerWorks.handle({ method: 'GET', path: collectionPath }));
    const item = collection?.state?.items?.find(row => row.id === workId && !row.deletedAt);
    if (!item || collection.state.tombstones?.some(row => row.id === workId)) throw fail(404, 'WORK_UNAVAILABLE', 'This Influencer work is deleted or unavailable. Existing media was preserved.');
    return { item, revision: collection.revision, intentDigest: influencerIntentDigest(workId, item) };
  }
  const intent = async workId => (await work(workId)).intentDigest;
  const characters = async () => (await characterStudio.get()).state.items.filter(row => !characterIsDeleted(row) && !row.purgedAt);
  async function asset(assetId) {
    if (!validId(assetId)) return null;
    try {
      const current = await readAsset(assetId);
      if (!current || current.availability && current.availability !== 'available' || !['image', 'video', 'audio'].includes(current.mediaType)) return null;
      return { assetId, mediaType: current.mediaType, sourceId: validId(current.sourceId) ? current.sourceId : null };
    } catch { return null; }
  }
  const currentCharacter = (rows, id) => rows.find(row => row.id === id);
  const knownCharacter = (workId, selectedId, characterId) => characterId === selectedId || record(workId).entries.some(entry => entry.receiptStatus === 'confirmed' && entry.characterId === characterId);
  const productionAsset = (retained, operation) => {
    if (!operation) return null;
    const receipt = operation.resultReceipt;
    if (validId(receipt?.assetId) && receipt.projectId === operation.projectId && receipt.environmentId === operation.environmentId && receipt.runId === operation.runId) return receipt.assetId;
    if (receipt) return null;
    const selection = retained?.selections?.[operation.cutId || 'legacy'] || retained?.selection;
    return validId(operation.runId) && selection?.requestId === operation.requestId && selection.projectId === operation.projectId && selection.environmentId === operation.environmentId && selection.runId === operation.runId ? selection.assetId : null;
  };
  function classify(request) {
    const method = request.method || 'GET', path = request.path || '', body = request.body || {}, query = request.query instanceof URLSearchParams ? Object.fromEntries(request.query) : request.query || {};
    // The shared composer_work_* tools retain their normal collection owner.
    // A dedicated chat must recognize that same owner's exact commit too.
    if (path === collectionPath && method === 'PUT') return { ownerKind: 'authoring', action: 'composer-authoring' };
    let match = /^\/api\/mcp-composers\/image-edit(-native)?\/(generate|save|result-save|jobs\/([^/]+))$/.exec(path);
    if (match && (method === 'POST' && ['generate', 'save', 'result-save'].includes(match[2]) || method === 'GET' && match[3])) {
      const requestId = match[3] || body.requestId, environmentId = body.environmentId || query.environmentId;
      if (!validId(requestId) || !validId(environmentId)) return null;
      let parsed = null;
      if (match[2] === 'generate') { const result = (match[1] ? nativeEditRequestSchema : composerSchemas['image-edit']).safeParse(body); if (!result.success) return null; parsed = result.data; }
      return { ownerKind: 'image-edit', action: match[3] ? 'recover' : match[2], requestId, environmentId, nativeInterface: Boolean(match[1]), ...(parsed ? { requestFingerprint: hash(parsed), requestedSourceAssetId: parsed.assetId } : {}) };
    }
    if (path === '/api/mcp-characters/characters' && method === 'POST' && validId(body.requestId)) return { ownerKind: 'character', action: 'create', requestId: body.requestId, characterId: 'character_' + body.requestId, sourceCharacterId: validId(body.sourceCharacterId) ? body.sourceCharacterId : null };
    match = /^\/api\/mcp-characters\/characters\/([^/]+)\/(candidate|reference|identity|asset|approve|edited|baseline|reference-settings|update|jobs\/([^/]+)(?:\/save)?)$/.exec(path);
    if (match && validId(match[1]) && (method === 'POST' || method === 'GET' && match[3])) {
      let requestFingerprint;
      if (['candidate', 'reference'].includes(match[2])) {
        try { requestFingerprint = characterFingerprint({ ...parseCharacterMcp(match[2], { ...body, characterId: match[1] }), kind: match[2] }); }
        catch { return null; }
      }
      return {
      ownerKind: 'character', action: match[3] ? 'recover' : match[2], characterId: match[1], requestId: validId(match[3] || body.requestId) ? match[3] || body.requestId : null,
      environmentId: validId(body.environmentId) ? body.environmentId : null, role: validId(body.role) ? body.role : null, requestedAssetId: validId(body.assetId) ? body.assetId : null,
      ...(requestFingerprint ? { requestFingerprint } : {}),
      };
    }
    match = /^\/api\/ai-influencer\/works\/([^/]+)\/(authoring|cuts|assembly(?:\/(stop))?|production(?:\/(generate|stop|select|generate-remaining|stop-remaining))?)$/.exec(path);
    if (match && method === 'POST') return { ownerKind: ['authoring','cuts'].includes(match[2]) ? 'authoring' : match[2].startsWith('assembly')?'influencer-assembly':'influencer-production', action: match[2]==='cuts'?'cuts-'+body.action:match[3]||match[4]||match[2], explicitWorkId: match[1], requestId: validId(body.requestId) ? body.requestId : null, ...(validId(body.cutId)?{cutId:body.cutId}:{}) };
    return null;
  }
  function identity(locator, callId) {
    if (locator.requestId) return hash([locator.ownerKind, locator.ownerKind === 'character' ? null : locator.environmentId || null, locator.characterId || null, locator.nativeInterface || false, locator.requestId]);
    return hash([locator.ownerKind, locator.characterId || null, locator.action, callId]);
  }
  async function beginCall(binding, request, context = {}) {
    const locator = classify(request); if (!locator) return null;
    if (!binding || !['codex', 'claude'].includes(binding.provider) || !['workId', 'roomId', 'runId'].every(key => validId(binding[key]))) throw fail(403, 'BINDING_INVALID', 'Use the current server-owned Influencer run.');
    if (locator.explicitWorkId && locator.explicitWorkId !== binding.workId) return null;
    const before = await work(binding.workId);
    if (locator.ownerKind === 'character' && locator.action !== 'create' && !knownCharacter(binding.workId, before.item.snapshot?.draft?.characterId, locator.characterId)) return null;
    const callId = validId(context.callId || request.callId) ? context.callId || request.callId : randomUUID(), key = identity(locator, callId);
    if (Object.entries(state.works).some(([id, value]) => id !== binding.workId && value.entries.some(entry => entry.key === key))) return null;
    const existing = record(binding.workId).entries.find(entry => entry.key === key);
    if (!existing && locator.action === 'recover') return null;
    if (!existing && locator.ownerKind === 'image-edit' && await readComposerReceipt({ kind: 'image-edit', ...locator })) return null;
    if (!existing && locator.ownerKind === 'image-edit' && locator.action !== 'generate') return null;
    if (!existing && locator.ownerKind === 'character' && locator.action === 'create' && currentCharacter(await characters(), locator.characterId)) return null;
    let entryId = existing?.entryId || 'receipt_' + randomUUID(), admitted = true;
    const receiptFingerprint = hash({ locator, method: request.method || 'GET', action: locator.action });
    await commit(binding.workId, row => {
      if (Object.entries(state.works).some(([id, value]) => id !== binding.workId && value.entries.some(entry => entry.key === key))) { admitted = false; return; }
      const retained = row.entries.find(entry => entry.key === key);
      if (retained) { entryId = retained.entryId; return; }
      row.entries.push({ entryId, key, receiptFingerprint, roomId: binding.roomId, runId: binding.runId, provider: binding.provider, callId,
        ...(validId(context.toolName || request.toolName) ? { toolName: context.toolName || request.toolName } : {}),
        ownerKind: locator.ownerKind, action: locator.action, ...(locator.requestId ? { requestId: locator.requestId } : {}), ...(locator.environmentId ? { environmentId: locator.environmentId } : {}),
        ...(locator.characterId ? { characterId: locator.characterId } : {}), ...(locator.role ? { role: locator.role } : {}), ...(locator.nativeInterface ? { nativeInterface: true } : {}),
        ...(locator.cutId ? {cutId:locator.cutId} : {}),
        ...(locator.requestFingerprint ? { requestFingerprint: locator.requestFingerprint } : {}),
        receiptStatus: 'pending', createdAt: new Date().toISOString() });
    });
    if (!admitted) return null;
    const ticket = Object.freeze({ id: randomUUID() });
    tickets.set(ticket, { workId: binding.workId, entryId, locator, previouslyConfirmed: existing?.receiptStatus === 'confirmed', beforeDigest: before.intentDigest, beforeRevision: before.revision, body: copy(request.body || {}), finished: null });
    return ticket;
  }
  async function verify(info, result) {
    const value = dataOf(result), locator = info.locator;
    if (!plain(value)) throw fail(502, 'RECEIPT_INVALID', 'The original owner did not confirm a typed receipt. Recover the same request.');
    if (locator.ownerKind === 'image-edit') {
      const actual = await readComposerReceipt({ kind: 'image-edit', ...locator }), entry = record(info.workId).entries.find(entry => entry.entryId === info.entryId);
      const expected = locator.requestFingerprint || entry?.requestFingerprint || entry?.ownerFingerprint;
      if (!actual || actual.requestId !== locator.requestId || actual.environmentId !== locator.environmentId || Boolean(actual.nativeInterface) !== locator.nativeInterface
        || !expected || actual.fingerprint !== expected || value.requestId !== actual.requestId
        || value.asset?.assetId && value.asset.assetId !== actual.asset?.assetId || value.nativeId && value.nativeId !== actual.nativeId) throw fail(409, 'RECEIPT_CONFLICT', 'The original image owner receipt does not match this retained request.');
      const output = await asset(actual.asset?.assetId), source = locator.requestFingerprint ? await asset(locator.requestedSourceAssetId) : null;
      return { status: safeStatus(actual.status), nativeId: validId(actual.nativeId) ? actual.nativeId : null, assetId: output?.assetId || null, sourceAssetId: source?.assetId || null, ownerFingerprint: actual.fingerprint };
    }
    if (locator.ownerKind === 'character') {
      const row = currentCharacter(await characters(), locator.characterId);
      if (!row || value.character?.id !== row.id || value.character.canonicalId !== row.canonicalId) throw fail(409, 'RECEIPT_CONFLICT', 'The original Character receipt changed. Read its current exact saved record.');
      if (locator.action === 'create' && (row.id !== 'character_' + locator.requestId || locator.sourceCharacterId && row.parentId !== locator.sourceCharacterId)) throw fail(409, 'RECEIPT_CONFLICT', 'This Character belongs to another creation request.');
      if (locator.action === 'create' && value.created !== true && !info.previouslyConfirmed) throw fail(409, 'CREATION_UNCONFIRMED', 'The Character already exists, but this run did not receive its original creation confirmation. Read the saved source; it was not relabeled as a new work creation.');
      const job = locator.requestId && row.jobs.find(job => job.requestId === locator.requestId), expected = locator.requestFingerprint || record(info.workId).entries.find(entry => entry.entryId === info.entryId)?.requestFingerprint;
      if (['candidate', 'reference', 'recover'].includes(locator.action) && (!job || value.job?.requestId !== locator.requestId || value.job.assetId && value.job.assetId !== job.assetId)) throw fail(409, 'RECEIPT_CONFLICT', 'This Character job does not belong to the original request.');
      if (job && (!expected || job.characterMcpFingerprint !== expected)) throw fail(409, 'RECEIPT_CONFLICT', 'The retained Character request belongs to different generation inputs.');
      const chosen = locator.role === 'canonical' || ['identity','baseline'].includes(locator.action) ? row.candidates.find(candidate => candidate.assetId === row.canonicalId) : locator.role === 'candidate' ? row.candidates.find(candidate => candidate.assetId === locator.requestedAssetId) : row.references[locator.role];
      if (['edited', 'asset', 'approve', 'identity','baseline'].includes(locator.action) && (!chosen || chosen.assetId !== locator.requestedAssetId || locator.action === 'approve' && chosen.approved !== info.body.approved)) throw fail(409, 'RECEIPT_CONFLICT', 'The exact Character asset or approval changed before confirmation.');
      if(locator.action==='reference-settings'&&(info.body.prompt!==undefined&&row.referencePrompts[locator.role]!==info.body.prompt||info.body.generation&&Object.entries(info.body.generation).some(([key,value])=>hash(row.referenceGeneration[locator.role]?.[key])!==hash(value))))throw fail(409,'RECEIPT_CONFLICT','The saved Character view settings changed before confirmation.');
      const output = await asset(job?.assetId || chosen?.assetId || row.canonicalId);
      return { status: job ? safeStatus(job.status) : 'complete', characterId: row.id, canonicalId: row.canonicalId || null, lifecycleVersion: row.lifecycleVersion,
        assetId: output?.assetId || null, ...(validId(job?.nativeId || job?.promptId) ? { nativeId: job.nativeId || job.promptId } : {}),
        ...(validId(job?.sourceAssetId) ? { sourceAssetId: job.sourceAssetId } : {}), ...(validId(row.parentId) ? { sourceCharacterId: row.parentId } : {}) };
    }
    const current = await work(info.workId);
    if (locator.action === 'composer-authoring') {
      const requested = info.body.state?.items?.find(row => row.id === info.workId && !row.deletedAt), committed = value.state?.items?.find(row => row.id === info.workId && !row.deletedAt);
      if (info.body.revision !== info.beforeRevision || value.revision !== info.beforeRevision + 1 || !requested || !committed
        || info.body.state.tombstones?.some(row => row.id === info.workId) || value.state.tombstones?.some(row => row.id === info.workId)
        || influencerIntentDigest(info.workId, requested) !== influencerIntentDigest(info.workId, committed)
        || influencerIntentDigest(info.workId, committed) !== current.intentDigest) throw fail(409, 'INTENT_CONFLICT', 'The shared work commit changed before its authoring write could be confirmed.');
      return { status: 'complete', acceptedIntent: { beforeDigest: info.beforeDigest, afterDigest: current.intentDigest } };
    }
    if (value.workId !== info.workId) throw fail(409, 'RECEIPT_CONFLICT', 'This owner reply belongs to another Influencer work.');
    if (locator.ownerKind === 'authoring') {
      const receipt = value.writeReceipt;
      const cutWrite=locator.action.startsWith('cuts-'),authoringRevision=receipt?.authoringRevision;
      if (!Number.isSafeInteger(value.revision) || value.revision < info.beforeRevision || info.body.revision !== info.beforeRevision
        || receipt?.version !== 1 || receipt.workId !== info.workId || receipt.beforeRevision !== info.beforeRevision || receipt.beforeDigest !== info.beforeDigest
        || (cutWrite?(![info.beforeRevision,info.beforeRevision+1].includes(authoringRevision)||![authoringRevision,authoringRevision+1].includes(receipt.revision)):![info.beforeRevision,info.beforeRevision+1].includes(receipt.revision)) || !validHash(receipt.afterDigest) || receipt.afterDigest !== current.intentDigest
        || hash(value.draft) !== hash(current.item.snapshot?.draft) || value.title !== current.item.title) throw fail(409, 'INTENT_CONFLICT', 'The work changed before its own authoring write could be confirmed.');
      return { status: 'complete', acceptedIntent: { beforeDigest: info.beforeDigest, afterDigest: current.intentDigest } };
    }
    if(locator.ownerKind==='influencer-assembly'){
      const retained=await readAssemblyState(info.workId),job=retained?.jobs?.find(row=>row.requestId===locator.requestId);
      if(!job||job.workId!==info.workId||value.job?.workId!==info.workId||value.job?.id!==job.id||value.job?.requestId!==job.requestId||value.job?.snapshotDigest!==job.snapshotDigest||locator.action==='assembly'&&(job.snapshotDigest!==info.body.snapshotDigest||job.mode!==info.body.mode||job.workRevision!==info.body.revision))throw fail(409,'RECEIPT_CONFLICT','Recover the exact retained assembly request.');
      return {status:safeStatus(job.status==='succeeded'?'complete':job.status),nativeId:job.id,...(validId(job.saved?.assetId)&&await asset(job.saved.assetId)?{assetId:job.saved.assetId}:{})};
    }
    const retained = await readProductionState(info.workId), operation = retained?.requests?.find(row => row.requestId === locator.requestId&&(!locator.cutId||row.cutId===locator.cutId));
    if(locator.cutId&&value.cutId!==locator.cutId)throw fail(409,'RECEIPT_CONFLICT','This production reply belongs to another cut.');
    if(['generate-remaining','stop-remaining'].includes(locator.action)){
      const batch=retained?.batches?.find(row=>row.requestId===locator.requestId);
      if(!batch||value.batch?.requestId!==batch.requestId)throw fail(409,'RECEIPT_CONFLICT','Recover this work’s exact retained cut sequence.');
      return {status:safeStatus(batch.status),...(validId(batch.currentRequestId)?{nativeId:batch.currentRequestId}:{})};
    }
    if (locator.action !== 'select' && (!operation || value.requestId !== locator.requestId)) throw fail(409, 'RECEIPT_CONFLICT', 'Recover this work’s original production request.');
    const effectiveCutId=locator.cutId||(validId(value.cutId)?value.cutId:null),selected=effectiveCutId?retained?.selections?.[effectiveCutId]||(effectiveCutId==='legacy'?retained?.selection:null):retained?.selection;
    if (locator.action === 'select' && (!selected || selected.assetId !== info.body.assetId)) throw fail(409, 'RECEIPT_CONFLICT', 'The selected video receipt is not retained by this work.');
    const resultAssetId = productionAsset(retained, operation);
    return { status: safeStatus(operation?.phase || value.status), ...(validId(operation?.environmentId) ? { environmentId: operation.environmentId } : {}),
      ...(validId(operation?.runId) ? { nativeId: operation.runId } : {}), ...(validId(resultAssetId) && await asset(resultAssetId) ? { assetId: resultAssetId } : {}) };
  }
  async function finishCall(ticket, result) {
    if (!ticket) return {};
    const info = tickets.get(ticket); if (!info) throw fail(403, 'TICKET_INVALID', 'Use the original admitted call ticket.');
    if (info.finished) return copy(info.finished);
    const receipt = await verify(info, result), { acceptedIntent, ...facts } = receipt;
    await commit(info.workId, row => {
      const entry = row.entries.find(entry => entry.entryId === info.entryId);
      if (!entry) throw fail(409, 'RECEIPT_MISSING', 'Recover the original retained request.');
      if (entry.requestFingerprint && info.locator.requestFingerprint && entry.requestFingerprint !== info.locator.requestFingerprint) throw fail(409, 'RECEIPT_CONFLICT', 'The original journal receipt belongs to different inputs.');
      Object.assign(entry, Object.fromEntries(Object.entries(facts).filter(([, value]) => value !== null && value !== undefined)), { receiptStatus: 'confirmed' }); delete entry.errorCode;
    });
    info.finished = acceptedIntent ? { acceptedIntent } : {}; return copy(info.finished);
  }
  async function failCall(ticket, error) {
    if (!ticket) return;
    const info = tickets.get(ticket); if (!info || info.finished) return;
    let nonAdmission = false;
    if ([400, 422].includes(error?.statusCode || error?.status)) {
      if (info.locator.ownerKind === 'image-edit') nonAdmission = !await readComposerReceipt({ kind: 'image-edit', ...info.locator });
      else if (info.locator.ownerKind === 'character') { const row = currentCharacter(await characters(), info.locator.characterId); nonAdmission = info.locator.action === 'create' ? !row : !row?.jobs.some(job => job.requestId === info.locator.requestId); }
      else if (info.locator.ownerKind === 'authoring') nonAdmission = await intent(info.workId) === info.beforeDigest;
    }
    await commit(info.workId, row => { const entry = row.entries.find(entry => entry.entryId === info.entryId); if (entry && entry.receiptStatus !== 'confirmed') Object.assign(entry, { receiptStatus: nonAdmission ? 'failed' : 'recovery-required', ...(nonAdmission ? { status: 'failed' } : {}), errorCode: validId(error?.code) ? error.code : 'OWNER_REPLY_UNCONFIRMED' }); });
  }
  async function projection(workId) {
    const current = await work(workId), journal = copy(record(workId)), rows = await characters(), selectedId = current.item.snapshot?.draft?.characterId;
    const selected = currentCharacter(rows, selectedId), retained = await readProductionState(workId), nodes = [], edges = [], bindings = new Map(), assetNodes = new Map(), mediaCache = new Map(), productionTakes = [];
    const linkedCharacters = new Set([selected?.id, ...journal.entries.filter(row => row.receiptStatus === 'confirmed').map(row => row.characterId)].filter(validId));
    function add(node, source = {}) {
      const pinned = { ...source }, bindingDigest = hash({ workId, nodeId: node.id, source: pinned });
      const binding = { schemaVersion: 1, projectId: workId, projectRevision: current.revision, nodeId: node.id, kind: node.kind, title: clean(node.title), bindingDigest,
        intentDigest: current.intentDigest, source: pinned, readReferences: node.readReferences || [] };
      node.chatTarget = { nodeId: node.id, bindingDigest }; nodes.push(node); bindings.set(node.id, binding); if (node.assetId) assetNodes.set(node.assetId, node.id); return node;
    }
    function link(source, target, relation, label = relation) { if (source && target && source !== target) edges.push({ id: nodeId('edge', [source, target, relation]), source, target, relation, kind: relation, label }); }
    async function media(assetId) { if (!mediaCache.has(assetId)) mediaCache.set(assetId, await asset(assetId)); const value = mediaCache.get(assetId); return value ? { assetId, mediaType: value.mediaType, mediaUrl: '/api/gallery/images/' + encodeURIComponent(assetId) + '/file', thumbnailUrl: '/api/gallery/images/' + encodeURIComponent(assetId) + '/thumbnail' } : {}; }
    const root = add({ id: nodeId('request', workId), kind: 'request', title: clean(current.item.title || 'Short video'), status: 'saved', summary: 'Your short-video work', details: { facts: [] } }, { workId, intentDigest: current.intentDigest });
    const plan = getInfluencerCutPlan(current.item.snapshot.draft), sceneByCut = new Map();
    for (const [index, cut] of plan.items.filter(row => !row.retiredAt).entries()) {
      const draft = cut.draft, scene = add({ id: cut.id === 'legacy' ? nodeId('scene', workId) : nodeId('scene', [workId, cut.id]), kind: 'scene', title: clean(cut.title || `Cut ${index + 1}`), status: 'planned',
        summary: clean(draft.action || draft.location, 300), provenance: { ownerKind: 'authoring', cutId: cut.id, cutNumber: index + 1 },
        details: { text: [draft.location, draft.action, draft.dialogue].filter(Boolean).map(value => clean(value, 2000)).join('\n\n'), facts: [{ label: 'Duration', value: draft.duration + ' s' }, { label: 'Sound', value: draft.generateAudio === false ? 'Silent' : draft.voiceMode || 'Scene sound' }], timeline: copy(draft.timeline || []) } },
      { workId, cutId: cut.id, intentDigest: current.intentDigest });
      sceneByCut.set(cut.id, scene);link(root.id, scene.id, 'planned-from');
    }
    for (const entry of journal.entries) {
      // Production requests also exist when submitted from the manual editor.
      // Render their retained owner records once below, rather than drawing a
      // new take for each chat control call or hiding non-chat generations.
      if (['influencer-production','influencer-assembly'].includes(entry.ownerKind)) continue;
      let facts = entry;
      if (entry.ownerKind === 'image-edit') {
        const actual = await readComposerReceipt({ kind: 'image-edit', environmentId: entry.environmentId, requestId: entry.requestId, nativeInterface: Boolean(entry.nativeInterface) });
        const fingerprint = entry.ownerFingerprint || entry.requestFingerprint;
        if (actual && fingerprint && fingerprint === actual.fingerprint) facts = { ...entry, status: safeStatus(actual.status), nativeId: actual.nativeId, assetId: actual.asset?.assetId };
      } else if (entry.ownerKind === 'character' && entry.requestId) {
        const character = currentCharacter(rows, entry.characterId), job = character?.jobs.find(job => job.requestId === entry.requestId);
        if (job && entry.requestFingerprint && entry.requestFingerprint === job.characterMcpFingerprint) facts = { ...entry, status: safeStatus(job.status), assetId: job.assetId, nativeId: job.nativeId || job.promptId, sourceAssetId: job.sourceAssetId };
      }
      if (['authoring', 'character-selection'].includes(entry.ownerKind) || entry.ownerKind === 'character' && !['candidate', 'reference', 'recover'].includes(entry.action)) continue;
      const savedMedia = await media(facts.assetId), kind = 'material';
      let sourceNode = assetNodes.get(facts.sourceAssetId);
      if (!sourceNode && entry.receiptStatus === 'confirmed' && validId(facts.sourceAssetId)) {
        const source = await media(facts.sourceAssetId);
        if (source.assetId) sourceNode = add({ id: nodeId('material', ['reused-source', source.assetId]), kind: 'material', title: 'Reference image', status: 'reused', ...source,
          provenance: { ownerKind: 'asset', sourceAssetId: source.assetId }, details: { facts: [{ label: 'Source', value: 'Existing image' }] } }, { assetId: source.assetId }).id;
      }
      const node = add({ id: nodeId(kind, entry.key), kind, title: entry.role ? 'Generated ' + entry.role : 'Generated material',
        status: safeStatus(facts.status || (entry.receiptStatus === 'pending' ? 'pending' : 'unknown')), ...savedMedia, approval: 'unreviewed',
        provenance: { ownerKind: entry.ownerKind, ...(entry.requestId ? { requestId: entry.requestId } : {}), ...(entry.characterId ? { characterId: entry.characterId } : {}) },
        readReferences: entry.ownerKind === 'character' ? [{ toolName: 'awiw_character_get', arguments: { characterId: entry.characterId } }]
          : entry.ownerKind === 'image-edit' ? [{ toolName: entry.nativeInterface ? 'awiw_image_edit_native_request_get' : 'awiw_image_edit_job_get', arguments: { environmentId: entry.environmentId, requestId: entry.requestId } }] : [],
        details: { facts: [{ label: 'Result', value: entry.receiptStatus === 'confirmed' ? 'Saved or running' : entry.receiptStatus === 'failed' ? 'Request refused' : entry.receiptStatus === 'pending' ? 'Waiting for confirmation' : 'Needs recovery' }, ...(entry.errorCode ? [{ label: 'Next step', value: 'Check the original request before trying again' }] : [])] } },
      { ownerKind: entry.ownerKind, requestId: entry.requestId || null, environmentId: entry.environmentId || null, nativeId: facts.nativeId || null, assetId: savedMedia.assetId || null, ownerFingerprint: entry.ownerFingerprint || null });
      link(root.id, node.id, 'generated-from');
      if (sourceNode) link(sourceNode, node.id, 'generated-from');
    }
    const productionEntries = new Map(journal.entries.filter(entry => entry.ownerKind === 'influencer-production' && validId(entry.requestId)).map(entry => [entry.requestId, entry]));
    const operations = new Map((retained?.requests || []).filter(operation => validId(operation.requestId)).map(operation => [operation.requestId, operation]));
    // Keep failed or uncertain admissions visible without inventing media.
    for (const requestId of productionEntries.keys()) if (!operations.has(requestId)) operations.set(requestId, null);
    for (const [requestId, operation] of operations) {
      const entry = productionEntries.get(requestId), owned = operation && retained?.projects?.some(project => project.projectId === operation.projectId && project.environmentId === operation.environmentId);
      const value = owned ? await media(productionAsset(retained, operation)) : {}, status = safeStatus(operation?.phase || entry?.status || (entry?.receiptStatus === 'pending' ? 'pending' : 'unknown'));
      const cutId = operation?.cutId || 'legacy', cut = plan.items.find(row => row.id === cutId), scene = sceneByCut.get(cutId), staleSettings = Boolean(operation?.draft && cut && hash(influencerGenerationDraft(operation.draft)) !== hash(influencerGenerationDraft(cut.draft)));
      const usedReferences = [];
      for (const reference of operation?.references || []) usedReferences.push({ role: reference.role, assetId: reference.assetId, ...await media(reference.assetId) });
      const recorded = operation?.draft ? { draft: copy(operation.draft), ...(operation.recipeReceipt ? { recipe: copy(operation.recipeReceipt) } : {}), usedReferences } : null;
      const source = { workId, ownerKind: 'influencer-production', cutId, requestId, environmentId: operation?.environmentId || null, projectId: operation?.projectId || null, nativeId: operation?.runId || null, assetId: value.assetId || null };
      const take = add({ id: nodeId('video-take', [workId, requestId]), kind: 'video-take', title: 'Video request', status, ...value,
        provenance: { ownerKind: 'influencer-production', requestId, cutId, ...(scene ? { cutNumber: scene.provenance.cutNumber } : {}) },
        details: { staleSettings, ...(recorded ? { recorded } : {}), facts: [{ label: 'Request', value: requestId }, { label: 'Result', value: value.assetId ? 'Saved video' : entry?.receiptStatus === 'failed' ? 'Request refused' : status === 'complete' ? 'No verified saved video' : 'No saved video yet' }] } }, source);
      link(root.id, take.id, 'generated-from');
      if(scene)link(scene.id,take.id,'generated-from');
      productionTakes.push({ take, operation, value, source });
    }
    for (const characterId of linkedCharacters) {
      const character = currentCharacter(rows, characterId); if (!character) continue;
      const approvedRoles = CHARACTER_BASE_REFERENCE_ROLES.filter(role => character.references?.[role]?.approved && character.references[role].canonicalId === character.canonicalId);
      const uniqueApprovedImages = new Set(approvedRoles.map(role => character.references[role].assetId)).size;
      const selectedNode = add({ id: nodeId('selected-character', character.id), kind: 'selected-character', title: clean(character.name || 'Character'), status: character.id === selectedId ? 'selected' : 'available',
        ...await media(character.canonicalId), provenance: { ownerKind: 'character', characterId: character.id, canonicalId: character.canonicalId || null },
        actions: character.canonicalId ? { select: true } : {}, readReferences: [{ toolName: 'awiw_character_get', arguments: { characterId: character.id } }],
        details: { facts: [{ label: 'Source', value: character.parentId ? 'Character version' : 'Saved character' }, { label: 'Approved roles', value: String(approvedRoles.length) }, { label: 'Unique approved images', value: String(uniqueApprovedImages) }] } },
      { characterId: character.id, canonicalId: character.canonicalId || null, lifecycleVersion: character.lifecycleVersion });
      link(root.id, selectedNode.id, character.id === selectedId ? 'selected-as' : 'candidate-of');
      for (const candidate of character.candidates || []) {
        const value = await media(candidate.assetId); if (!value.assetId) continue;
        const generated = assetNodes.get(candidate.assetId);
        const candidateNode = add({ id: nodeId('candidate', [character.id, candidate.assetId]), kind: 'candidate', title: clean(character.name || 'Character') + ' · candidate', status: candidate.assetId === character.canonicalId ? 'selected' : 'saved', ...value,
          provenance: { ownerKind: 'character', characterId: character.id, canonicalId: character.canonicalId || null },
          actions: !character.canonicalId || candidate.assetId === character.canonicalId ? { select: true } : {},
          readReferences: [{ toolName: 'awiw_character_get', arguments: { characterId: character.id } }],
          details: { facts: [{ label: 'Source', value: 'Character candidate' }] } },
        { characterId: character.id, candidateAssetId: candidate.assetId, canonicalId: character.canonicalId || null, lifecycleVersion: character.lifecycleVersion });
        link(candidateNode.id, selectedNode.id, candidate.assetId === character.canonicalId ? 'selected-as' : 'candidate-of');
        if (generated) link(generated, candidateNode.id, 'candidate-of');
      }
      for (const role of [...CHARACTER_BASE_REFERENCE_ROLES, ...CHARACTER_BODY_REFERENCE_ROLES.filter(role => character.references?.[role])]) {
        const reference = character.references?.[role], value = await media(reference?.assetId), belongs = reference && (reference.canonicalId === character.canonicalId || ['portrait', 'front'].includes(role) && reference.assetId === character.canonicalId && !reference.canonicalId);
        const generated = assetNodes.get(reference?.assetId);
        const referenceNode = add({ id: nodeId('reference', [character.id, role]), kind: 'reference', title: role, status: reference ? value.assetId ? 'saved' : 'unavailable' : 'planned', ...value,
          approval: !reference ? 'unreviewed' : !belongs ? 'stale' : reference.approved ? 'approved' : 'unreviewed',
          provenance: { ownerKind: 'character', characterId: character.id, role, canonicalId: character.canonicalId || null, ...(reference?.requestId ? { requestId: reference.requestId } : {}) },
          readReferences: [{ toolName: 'awiw_character_get', arguments: { characterId: character.id } }],
          details: { facts: [{ label: 'Visual approval', value: reference?.approved && belongs ? 'Approved' : 'Not approved' }] } },
        { characterId: character.id, role, canonicalId: character.canonicalId || null, lifecycleVersion: character.lifecycleVersion, assetId: reference?.assetId || null, approved: Boolean(reference?.approved), belongs: Boolean(belongs) });
        link(selectedNode.id, referenceNode.id, 'reference-for');
        if (generated && generated !== referenceNode.id) link(generated, referenceNode.id, 'produced-from');
      }
    }
    for(const scene of sceneByCut.values())link(selected ? nodeId('selected-character', selected.id) : root.id, scene.id, 'produced-from');
    for (const { take, operation, value, source } of productionTakes) {
      if (!value.assetId) continue;
      const selection = retained?.selections?.[source.cutId] || (source.cutId === 'legacy' ? retained?.selection : null);
      const selected = selection?.assetId === value.assetId && selection.projectId === operation.projectId && selection.environmentId === operation.environmentId;
      const result = add({ id: nodeId('result', [workId, source.requestId]), kind: 'result', title: selected ? 'Selected video result' : 'Video result', status: 'complete', ...value,
        selected, provenance: { ownerKind: 'influencer-production', requestId: source.requestId, cutId: source.cutId, ...(take.provenance.cutNumber ? { cutNumber: take.provenance.cutNumber } : {}) },
        details: { ...take.details, facts: [{ label: 'Source', value: 'Video from this take' }, { label: 'Request', value: source.requestId }, { label: 'Work selection', value: selected ? 'Selected' : 'Retained take' }] } }, source);
      link(take.id, result.id, 'produced-from');
    }
    const whole = { schemaVersion: 1, projectId: workId, projectRevision: current.revision, nodeId: null, kind: 'work', title: clean(current.item.title), bindingDigest: current.intentDigest, intentDigest: current.intentDigest,
      readReferences: [{ toolName: 'awiw_influencer_work_get', arguments: { workId } }] };
    const activeRequests = nodes.filter(node => ['pending', 'queued', 'preparing', 'prepared', 'submitting', 'running', 'stopping'].includes(node.status)).map(node => ({ nodeId: node.id, ...node.provenance, status: node.status }));
    const graphRevision = hash({ intent: current.intentDigest, journalRevision: journal.revision, nodes, edges });
    const recoveryRequired = journal.entries.filter(entry => entry.receiptStatus === 'recovery-required' || entry.receiptStatus === 'pending').map(entry => ({ entryId: entry.entryId, ownerKind: entry.ownerKind, requestId: entry.requestId || null }));
    return { public: { schemaVersion: 1, workId, projectId: workId, revision: current.revision, work: { id: workId, title: current.item.title || '', revision: current.revision, intentDigest: current.intentDigest },
      graphRevision, version: graphRevision, graph: { nodes, edges, totalNodes: nodes.length, truncated: false }, cuts: plan.items.filter(row=>!row.retiredAt).map(row=>({id:row.id,title:row.title,duration:Number(row.draft.duration),trim:row.trim,selectedAssetId:retained?.selections?.[row.id]?.assetId||(row.id==='legacy'?retained?.selection?.assetId:null)||null})),activeCutId:plan.activeCutId,activeRequests,
      recoveryRequired, hasRecoveryRequired: recoveryRequired.length > 0 }, bindings, whole };
  }
  const get = async workId => (await projection(workId)).public;
  async function capture({ projectId, expectedRevision, target } = {}) {
    const current = await projection(projectId);
    if (!Number.isSafeInteger(expectedRevision) || current.public.revision !== expectedRevision) throw fail(409, 'STALE', 'Refresh the saved work before sending.');
    if (target === undefined || target === null) return copy(current.whole);
    if (!plain(target) || Object.keys(target).some(key => !['nodeId', 'bindingDigest'].includes(key)) || !validId(target.nodeId) || !validHash(target.bindingDigest)) throw fail(400, 'TARGET_INVALID', 'Choose one exact current canvas material.');
    const binding = current.bindings.get(target.nodeId);
    if (!binding || binding.bindingDigest !== target.bindingDigest) throw fail(409, 'TARGET_STALE', 'This material changed. Refresh the canvas before sending.');
    return copy(binding);
  }
  async function check({ projectId, binding, acceptedIntentDigest } = {}) {
    if (binding?.schemaVersion !== 1 || binding.projectId !== projectId || !validHash(binding.bindingDigest)) return { current: false, reason: 'target-binding-invalid' };
    const value = await projection(projectId), next = binding.nodeId === null || binding.nodeId === undefined ? value.whole : value.bindings.get(binding.nodeId);
    if (!next) return { current: false, reason: 'target-no-longer-available' };
    const accepted = validHash(acceptedIntentDigest) ? acceptedIntentDigest : binding.intentDigest || binding.bindingDigest;
    if (value.whole.intentDigest !== accepted) return { current: false, reason: 'work-authoring-intent-changed' };
    const expected = binding.nodeId ? binding.bindingDigest : validHash(acceptedIntentDigest) ? acceptedIntentDigest : binding.bindingDigest;
    return next.bindingDigest === expected ? { current: true, binding: copy(next) } : { current: false, reason: 'target-source-or-authoring-intent-changed' };
  }
  async function select(workId, body) {
    if (!plain(body) || Object.keys(body).some(key => !['nodeId', 'bindingDigest', 'expectedRevision'].includes(key))) throw fail(400, 'SELECTION_INVALID', 'Choose an exact current Character candidate or version.');
    const binding = await capture({ projectId: workId, expectedRevision: body.expectedRevision, target: { nodeId: body.nodeId, bindingDigest: body.bindingDigest } });
    const current = await projection(workId), node = current.public.graph.nodes.find(node => node.id === body.nodeId);
    if (!node?.actions?.select || !['candidate', 'selected-character'].includes(node.kind)) throw fail(409, 'SELECTION_INVALID', 'Only an actual saved Character candidate or version can be selected.');
    const characterId = binding.source.characterId, candidateAssetId = binding.source.candidateAssetId;
    const key = hash(['character-selection', body.nodeId, body.bindingDigest]), entryId = 'selection_' + key.slice(0, 24);
    await commit(workId, row => { if (!row.entries.some(entry => entry.key === key)) row.entries.push({ entryId, key, receiptFingerprint: hash(body), roomId: 'user', runId: 'user', provider: 'user', callId: randomUUID(), ownerKind: 'character-selection', action: 'select', characterId, receiptStatus: 'pending', createdAt: new Date().toISOString() }); });
    try {
      if (candidateAssetId) {
        await requestOwner({ method: 'POST', path: '/api/mcp-characters/characters/' + characterId + '/identity', body: { assetId: candidateAssetId } });
        if (currentCharacter(await characters(), characterId)?.canonicalId !== candidateAssetId) throw fail(409, 'SELECTION_RECOVERY_REQUIRED', 'The Character owner has not confirmed the exact selected candidate.');
      }
      await requestOwner({ method: 'POST', path: '/api/ai-influencer/works/' + workId + '/authoring', body: { revision: body.expectedRevision, patch: { characterId } } });
      if ((await work(workId)).item.snapshot?.draft?.characterId !== characterId) throw fail(409, 'SELECTION_RECOVERY_REQUIRED', 'The owner has not confirmed this work’s exact Character choice.');
    } catch (error) {
      await commit(workId, row => { const entry = row.entries.find(entry => entry.entryId === entryId); Object.assign(entry, { receiptStatus: 'recovery-required', errorCode: 'SELECTION_PENDING' }); });
      throw fail(error.statusCode || 409, 'SELECTION_RECOVERY_REQUIRED', 'The Character choice remains saved. Refresh this work and select that same candidate again to finish its work binding. No generation was started.');
    }
    await commit(workId, row => { for (const entry of row.entries.filter(entry => entry.ownerKind === 'character-selection' && entry.characterId === characterId)) { Object.assign(entry, { receiptStatus: 'confirmed', status: 'complete' }); delete entry.errorCode; } });
    return get(workId);
  }
  return { get, intent, beginCall, finishCall, failCall, capture, check, select,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    async handle({ method, path, body = {}, query } = {}) {
      const match = /^\/api\/ai-influencer\/works\/([^/]+)\/canvas(?:\/(select))?$/.exec(path || ''); if (!match) return null;
      const entries = query instanceof URLSearchParams ? [...query.entries()] : Object.entries(query || {}); if (entries.length) throw fail(400, 'QUERY_INVALID', 'Read this exact saved work without query overrides.');
      if (method === 'GET' && !match[2]) return { data: await get(match[1]) };
      if (method === 'POST' && match[2] === 'select') return { data: await select(match[1], body) };
      throw fail(405, 'METHOD_INVALID', 'Use the declared canvas read or exact Character selection.');
    },
    async close() { await writes; closed = true; listeners.clear(); await store.flush(); },
  };
}
