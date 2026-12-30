import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { randomBytes, randomUUID, createHash, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { characterIsDeleted, characterIsPurged } from '../shared/character-studio-state.js';
import { fail as appFail } from './app-error.mjs';
import { isObject as plain } from './plain-values.mjs';

const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/;
const fail = (statusCode, code, message) => appFail(statusCode, message, code);
const clone = value => structuredClone(value);
const stable = value => Array.isArray(value) ? value.map(stable) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])])) : value;
const digest = value => createHash('sha256').update(JSON.stringify(stable(value))).digest('hex');
const terminal = new Set(['completed', 'partial', 'failed', 'interrupted', 'stale']);
const list = value => value instanceof Set ? [...value] : Array.isArray(value) ? value : null;
const text = (value, max = 4096) => typeof value === 'string' ? value.replace(/[\x00-\x1f\x7f]/g, '').slice(0, max) : '';
const assetsOf = character => [...new Set([character.canonicalId,
  ...(character.candidates || []).map(row => row.assetId), ...Object.values(character.references || {}).map(row => row?.assetId),
  ...Object.values(character.referenceHistory || {}).flat().map(row => row.assetId), ...(character.jobs || []).map(row => row.assetId), ...(character.covers || []).map(row => row.assetId)].filter(id => ID.test(id || '')))];
const publicAsset = value => ({ assetId: value.assetId, name: value.name, role: value.role || 'generated-reference', ...(value.path ? { path: value.path } : {}),
  ...(Number.isSafeInteger(value.sizeBytes) ? { sizeBytes: value.sizeBytes } : {}), ...(value.reason ? { reason: value.reason } : {}) });

/** Character decisions select exact files; the existing Gallery deletion owner removes them. */
export async function createCharacterPermanentDelete({ dataDir, characterStudio, characterAssets, gallery, assetDeletions,
  beginReferenceDeletion, purgeToken, getAssetUsage, usedOnCanvases = async () => [], describeAssetUsers = async () => [], assertExternalIdle = () => {}, clock = () => Date.now() } = {}) {
  if (!characterStudio?.get || !characterStudio?.purgeReviewed || !characterAssets?.ownedLinks || !gallery?.productionCatalog
    || !gallery?.productionAliases || !gallery?.getDeletionAsset || !assetDeletions?.review || !assetDeletions?.apply
    || typeof beginReferenceDeletion !== 'function' || typeof getAssetUsage !== 'function' || !purgeToken)
    throw new TypeError('Use the shared Character, Gallery, reference and reviewed deletion owners.');
  await mkdir(dataDir, { recursive: true });
  const db = new DatabaseSync(join(dataDir, 'character-deletions.sqlite3'), { timeout: 1000 });
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS character_deletions(id TEXT PRIMARY KEY,character_id TEXT NOT NULL,status TEXT NOT NULL,payload TEXT NOT NULL);');
  const pending = new Set(), active = new Map(); let closed = false, closing;
  const open = () => { if (closed) throw fail(503, 'CHARACTER_DELETE_STOPPING', 'Character deletion is stopping.'); };
  const save = value => { value.updatedAt = new Date(clock()).toISOString(); db.prepare('INSERT INTO character_deletions VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET status=excluded.status,payload=excluded.payload').run(value.id, value.characterId, value.status, JSON.stringify(value)); };
  const load = (characterId, reviewId) => {
    if (!ID.test(characterId || '') || !ID.test(reviewId || '')) throw fail(404, 'CHARACTER_DELETE_NOT_FOUND', 'The Character deletion review could not be found.');
    const row = db.prepare('SELECT payload FROM character_deletions WHERE id=? AND character_id=?').get(reviewId, characterId);
    if (!row) throw fail(404, 'CHARACTER_DELETE_NOT_FOUND', 'The Character deletion review could not be found.');
    return JSON.parse(row.payload);
  };
  const result = value => ({ review: { id: value.id, characterId: value.characterId, revision: value.revision, title: value.title,
    deleteGeneratedFiles: value.deleteGeneratedFiles, status: value.status, nonce: value.nonce, planDigest: value.planDigest, expiresAt: value.expiresAt,
    deleting: value.deleting.map(publicAsset), preserved: value.preserved.map(publicAsset) },
    ...(value.status !== 'review' ? { operation: { id: value.id, characterId: value.characterId, status: value.status === 'stale' ? 'failed' : value.status,
      characterDeleted: value.characterDeleted === true, deletedAssets: (value.deletedAssets || []).map(publicAsset),
      preservedAssets: value.preserved.map(publicAsset), assetResults: value.assetResults || [], ...(value.errorCode ? { errorCode: value.errorCode } : {}),
      ...(value.status !== 'completed' ? { nextAction: 'refresh-state-and-prepare-new-review' } : {}) } } : {}) });
  for (const row of db.prepare("SELECT payload FROM character_deletions WHERE status='applying'").all()) {
    const value = JSON.parse(row.payload); value.status = 'interrupted'; value.characterDeleted = false; value.errorCode = 'CHARACTER_DELETE_INTERRUPTED'; save(value);
  }
  async function current(characterId, revision) {
    if (!ID.test(characterId || '') || !Number.isSafeInteger(revision) || revision < 0) throw fail(400, 'CHARACTER_DELETE_INPUT_INVALID', 'Use a saved Character ID and revision.');
    const snapshot = await characterStudio.get(), character = snapshot.state.items.find(row => row.id === characterId);
    if (snapshot.revision !== revision) throw fail(409, 'CHARACTER_DELETE_STALE', 'Characters changed. Prepare a new deletion review.');
    if (!character) throw fail(404, 'CHARACTER_NOT_FOUND', 'This Character no longer exists.');
    if (!characterIsDeleted(character)) throw fail(409, 'CHARACTER_DELETE_REQUIRES_TRASH', 'Move this Character to Trash before permanently deleting it.');
    if (character.jobs?.some(row => !['complete', 'failed', 'canceled'].includes(row.status))) throw fail(409, 'CHARACTER_BUSY', 'Finish the retained generation request before deleting this Character.');
    return { snapshot, character };
  }
  // A Character still on an open canvas (a card of it, or one of its pictures on a card) is refused, naming the canvases.
  async function assertOffCanvases(character) {
    const canvases = await usedOnCanvases(character.id, assetsOf(character));
    if (!Array.isArray(canvases) || !canvases.length) return;
    const names = canvases.map(row => text(row?.name, 120) || text(row?.id, 200)).join(', ');
    throw fail(409, 'CHARACTER_DELETE_USED_ON_CANVAS', `This Character is used on a canvas (${names}). Take it off the canvas before permanently deleting it.`);
  }
  async function plan(characterId, revision, deleteGeneratedFiles) {
    const { snapshot, character } = await current(characterId, revision);
    const [owned, otherOwners, usage] = await Promise.all([characterAssets.ownedLinks(characterId),
      Promise.all(snapshot.state.items.filter(row => row.id !== characterId).map(row => characterAssets.ownedLinks(row.id))).then(rows => rows.flat()),
      Promise.resolve().then(() => getAssetUsage(characterId)).catch(() => ({ assetIds: new Set(), complete: false }))]);
    if (!Array.isArray(owned) || owned.some(row => row.characterId !== characterId || !ID.test(row.assetId || '') || typeof row.signature !== 'string' || !row.signature)
      || !Array.isArray(otherOwners)) throw fail(503, 'CHARACTER_DELETE_OWNERSHIP_UNAVAILABLE', 'Character generation ownership could not be verified.');
    const used = list(usage?.assetIds), usageComplete = used !== null && usage?.complete !== false;
    const outside = new Set((used || []).filter(id => ID.test(id || '')));
    const ownedById = new Map(owned.map(row => [row.assetId, row])), ids = [...new Set([...assetsOf(character), ...ownedById.keys()])].sort();
    const catalog = await gallery.productionCatalog({ assetIds: ids }), aliases = await gallery.productionAliases({ assetIds: ids });
    if (!Array.isArray(catalog?.items) || !Array.isArray(aliases)) throw fail(503, 'CHARACTER_DELETE_CATALOG_UNAVAILABLE', 'The saved-file catalog could not be verified.');
    const media = new Map(catalog.items.map(row => [row.id, row])), byAlias = new Map(aliases.map(row => [row.assetId, row]));
    const eligible = [], preserved = [];
    for (const assetId of ids) {
      const asset = media.get(assetId), proof = ownedById.get(assetId);
      const entry = { assetId, signature: asset?.signature || proof?.signature || '', name: text(asset?.file || asset?.title, 250) || assetId,
        role: text(proof?.role || proof?.roles?.[0], 100) || 'generated-reference' };
      let registered;
      if (asset) { try { registered = await gallery.getDeletionAsset(assetId); entry.path = text(registered.path); const size = Number(registered.signature?.split(':')[2]); if (Number.isSafeInteger(size) && size >= 0) entry.sizeBytes = size; } catch { /* Unverified locations are never eligible. */ } }
      let reason;
      if (!asset) reason = 'asset-record-absent';
      else if (asset.availability !== 'available' || !registered || asset.mediaType !== 'image') reason = 'asset-unavailable';
      else if (!proof) reason = 'existing-or-borrowed-asset';
      else if (proof.signature !== asset.signature || registered.signature !== asset.signature) reason = 'generation-ownership-unconfirmed';
      else if (otherOwners.some(row => row.assetId === assetId && row.signature === asset.signature)) reason = 'generated-or-owned-by-another-character';
      else if (outside.has(assetId)) reason = 'used-by-another-saved-work';
      else if (!usageComplete) reason = 'other-saved-work-usage-unconfirmed';
      else if (!byAlias.has(assetId) || byAlias.get(assetId).signature !== asset.signature || !Array.isArray(byAlias.get(assetId).aliases)) reason = 'file-alias-check-unavailable';
      else if (byAlias.get(assetId).aliases.some(row => row.assetId !== assetId)) reason = 'gallery-file-alias';
      if (reason) preserved.push({ ...entry, reason }); else eligible.push(entry);
    }
    const deleting = deleteGeneratedFiles ? eligible : [], retained = deleteGeneratedFiles ? preserved : [...preserved, ...eligible.map(row => ({ ...row, reason: 'files-not-selected' }))].sort((a, b) => a.assetId.localeCompare(b.assetId));
    if (deleting.length > 1000) throw fail(409, 'CHARACTER_DELETE_SELECTION_LIMIT', 'Choose at most 1,000 exclusive generated files in one deletion review.');
    return { deleting, preserved: retained, dependencyDigest: digest({ revision: snapshot.revision, characterId, usageComplete, usage: [...outside].sort(),
      otherOwners: otherOwners.map(row => [row.characterId, row.assetId, row.signature]).sort() }) };
  }
  const planHash = value => digest({ deleting: value.deleting, preserved: value.preserved, dependencyDigest: value.dependencyDigest });
  async function review(characterId, body = {}) {
    open(); if (active.size) throw fail(409, 'CHARACTER_DELETE_APPLYING', 'Wait for the current deletion to finish.');
    if (!plain(body) || Object.keys(body).some(key => !['revision', 'deleteGeneratedFiles'].includes(key)) || typeof body.deleteGeneratedFiles !== 'boolean') throw fail(400, 'CHARACTER_DELETE_INPUT_INVALID', 'Choose the saved revision and whether to delete exclusive generated files.');
    const { character } = await current(characterId, body.revision); await assertOffCanvases(character);
    const before = await plan(characterId, body.revision, body.deleteGeneratedFiles);
    const value = { id: randomUUID(), characterId, revision: body.revision, title: text(character.name, 180) || characterId,
      deleteGeneratedFiles: body.deleteGeneratedFiles, nonce: randomBytes(32).toString('hex'), expiresAt: clock() + 10 * 60 * 1000,
      status: 'review', characterDeleted: false, ...before }; value.planDigest = planHash(value);
    if (value.deleting.length) {
      const prepared = await assetDeletions.review({ items: value.deleting.map(row => ({ kind: 'image', assetId: row.assetId })), deleteMetadata: true });
      value.assetReview = { id: prepared.review.id, nonce: prepared.review.nonce }; value.expiresAt = Math.min(value.expiresAt, prepared.review.expiresAt);
      const after = await plan(characterId, body.revision, body.deleteGeneratedFiles);
      if (planHash(after) !== value.planDigest) throw fail(409, 'CHARACTER_DELETE_STALE', 'A file or its ownership changed. Prepare a new review.');
      const verifiedFiles = prepared.review.items || [];
      if (verifiedFiles.length !== value.deleting.length || value.deleting.some(row => !verifiedFiles.some(item => item.assetId === row.assetId && item.files?.some(file => file.path === row.path && file.sizeBytes === row.sizeBytes)))) throw fail(409, 'CHARACTER_DELETE_STALE', 'The reviewed file selection changed.');
    }
    await current(characterId, body.revision); save(value); return result(value);
  }
  function outcome(value, receipt) {
    if (receipt?.operation?.id !== value.assetReview?.id) return false;
    const rows = receipt.operation.items || [];
    value.assetResults = value.deleting.map(item => { const row = rows.find(row => row.kind === 'image' && row.assetId === item.assetId); return {
      assetId: item.assetId, status: text(row?.status, 40) || 'unconfirmed', fileRemoval: ['completed', 'partial'].includes(row?.status) ? 'confirmed' : 'not-confirmed', metadataRemoved: row?.asset?.recordRemoved === true }; });
    value.deletedAssets = value.deleting.filter(item => value.assetResults.some(row => row.assetId === item.assetId && row.fileRemoval === 'confirmed'));
    return receipt.operation.status === 'completed' && receipt.operation.deleteMetadata === true && receipt.operation.mode === 'permanent'
      && rows.length === value.deleting.length && value.assetResults.every(row => row.status === 'completed' && row.metadataRemoved);
  }
  async function perform(value) {
    let release;
    try {
      await assertOffCanvases((await current(value.characterId, value.revision)).character); assertExternalIdle();
      if (planHash(await plan(value.characterId, value.revision, value.deleteGeneratedFiles)) !== value.planDigest) throw fail(409, 'CHARACTER_DELETE_STALE', 'A file or its references changed. Prepare a new review.');
      release = beginReferenceDeletion(); if (typeof release !== 'function') throw fail(503, 'CHARACTER_DELETE_GUARD_UNAVAILABLE', 'The shared reference guard is unavailable.');
      assertExternalIdle();
      if (planHash(await plan(value.characterId, value.revision, value.deleteGeneratedFiles)) !== value.planDigest) throw fail(409, 'CHARACTER_DELETE_STALE', 'References changed before deletion. Prepare a new review.');
      value.status = 'applying'; save(value);
      const beforeRemove = async ({ kind, assetId }) => {
        if (kind !== 'image') throw fail(409, 'CHARACTER_DELETE_STALE', 'Only reviewed generated images can be removed.');
        assertExternalIdle(); const fresh = await plan(value.characterId, value.revision, true), selected = value.deleting.find(row => row.assetId === assetId);
        if (fresh.dependencyDigest !== value.dependencyDigest || !selected || !fresh.deleting.some(row => row.assetId === assetId && row.signature === selected.signature)) throw fail(409, 'CHARACTER_DELETE_STALE', 'A reviewed image is no longer exclusive to this Character.');
      };
      if (value.assetReview && !outcome(value, await assetDeletions.apply({ reviewId: value.assetReview.id, nonce: value.assetReview.nonce, mode: 'permanent' }, { beforeRemove }))) {
        value.status = value.deletedAssets?.length ? 'partial' : 'failed'; value.errorCode = 'CHARACTER_DELETE_FILES_INCOMPLETE'; save(value); return result(value);
      }
      const { character } = await current(value.characterId, value.revision); assertExternalIdle();
      if (!characterIsPurged(character)) await characterStudio.purgeReviewed({ revision: value.revision, id: value.characterId, action: 'purge' }, purgeToken);
      value.status = 'completed'; value.characterDeleted = true; save(value); return result(value);
    } catch (error) {
      if (value.assetReview && assetDeletions.readOperation) { try { outcome(value, assetDeletions.readOperation(value.assetReview.id)); } catch { /* Outcome stays explicitly unconfirmed. */ } }
      value.status = value.deletedAssets?.length ? 'partial' : value.status === 'applying' ? 'failed' : 'stale'; value.characterDeleted = false;
      value.errorCode = typeof error.code === 'string' && /^(?:CHARACTER_|asset_reference_)/.test(error.code) ? error.code : 'CHARACTER_DELETE_FAILED'; save(value); return result(value);
    } finally { release?.(); }
  }
  async function confirm(characterId, body = {}) {
    open(); if (!plain(body) || Object.keys(body).some(key => !['reviewId', 'nonce', 'planDigest'].includes(key)) || !/^[a-f0-9]{64}$/.test(body.nonce || '') || !/^[a-f0-9]{64}$/.test(body.planDigest || '')) throw fail(400, 'CHARACTER_DELETE_INPUT_INVALID', 'Use the exact deletion review and confirmation.');
    const value = load(characterId, body.reviewId);
    if (!timingSafeEqual(Buffer.from(value.nonce, 'hex'), Buffer.from(body.nonce, 'hex')) || body.planDigest !== value.planDigest) throw fail(403, 'CHARACTER_DELETE_CONFIRMATION_MISMATCH', 'This confirmation does not match the saved review.');
    if (active.has(value.id)) return active.get(value.id); if (terminal.has(value.status)) return result(value);
    if (active.size) throw fail(409, 'CHARACTER_DELETE_APPLYING', 'Wait for the current deletion to finish.');
    if (clock() > value.expiresAt) throw fail(409, 'CHARACTER_DELETE_EXPIRED', 'This deletion review expired. Prepare a new review.');
    const task = perform(clone(value)); active.set(value.id, task); try { return await task; } finally { active.delete(value.id); }
  }
  const track = async task => { pending.add(task); try { return await task; } finally { pending.delete(task); } };
  // After a completed deletion: the files it kept that are still in the library, each with its reason and the saved
  // works that use it now. The trash shows this so a Character that stays there says why.
  async function kept(characterId) {
    open(); if (!ID.test(characterId || '')) throw fail(400, 'CHARACTER_DELETE_INPUT_INVALID', 'Use a saved Character ID.');
    const row = db.prepare("SELECT payload FROM character_deletions WHERE character_id=? AND status='completed' ORDER BY json_extract(payload,'$.updatedAt') DESC LIMIT 1").get(characterId);
    if (!row) return { characterId, items: [] };
    const value = JSON.parse(row.payload), reasons = new Map();
    for (const entry of value.preserved || []) if (ID.test(entry.assetId || '')) reasons.set(entry.assetId, entry);
    // A later review may list a file only as 'asset-record-absent'; the earliest real reason wins.
    for (const other of db.prepare("SELECT payload FROM character_deletions WHERE character_id=? AND status='completed'").all(characterId).map(r => JSON.parse(r.payload)))
      for (const entry of other.preserved || []) if (reasons.get(entry.assetId)?.reason === 'asset-record-absent' && entry.reason !== 'asset-record-absent') reasons.set(entry.assetId, entry);
    const ids = [...reasons.keys()], catalog = ids.length ? await gallery.productionCatalog({ assetIds: ids }) : { items: [] };
    const live = new Map((catalog.items || []).filter(item => item.availability === 'available').map(item => [item.id, item]));
    const users = live.size ? await Promise.resolve(describeAssetUsers([...live.keys()], characterId)).catch(() => []) : [];
    return { characterId, items: [...live.values()].map(item => ({ assetId: item.id, name: text(item.file, 250), reason: reasons.get(item.id).reason || '', role: reasons.get(item.id).role || '',
      thumbnailUrl: item.thumbnailUrl || '/api/gallery/images/' + encodeURIComponent(item.id) + '/thumbnail',
      users: (Array.isArray(users) ? users : []).filter(user => user.assetId === item.id).map(({ assetId, ...user }) => user) })) };
  }
  return { busy: () => active.size > 0,
    review: (id, body) => track(review(id, body)), confirm: (id, body) => track(confirm(id, body)), get: (id, reviewId) => { open(); return result(load(id, reviewId)); }, kept,
    async handle({ method, path, body = {} }) {
      const keptMatch = /^\/api\/character-studio\/characters\/([A-Za-z0-9_-]{1,200})\/permanent-delete\/kept$/.exec(path || '');
      if (keptMatch) { if (!['GET', 'HEAD'].includes(method)) throw fail(405, 'CHARACTER_DELETE_METHOD_INVALID', 'Choose a supported Character deletion operation.'); return { data: await kept(keptMatch[1]) }; }
      const match = /^\/api\/character-studio\/characters\/([A-Za-z0-9_-]{1,200})\/permanent-delete\/(review|confirm|reviews\/([A-Za-z0-9_-]{1,200}))$/.exec(path || '');
      if (!match) return null;
      if (match[2] === 'review' && method === 'POST') return { data: await track(review(match[1], body)) };
      if (match[2] === 'confirm' && method === 'POST') return { data: await track(confirm(match[1], body)) };
      if (match[3] && ['GET', 'HEAD'].includes(method)) return { data: this.get(match[1], match[3]) };
      throw fail(405, 'CHARACTER_DELETE_METHOD_INVALID', 'Choose a supported Character deletion operation.');
    },
    close() { return closing ||= (async () => { closed = true; await Promise.allSettled([...pending, ...active.values()]); db.close(); })(); } };
}
