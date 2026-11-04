import { readFile, lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createAtomicStateStore } from './atomic-state-store.mjs';
import { characterIsDeleted, characterIsPurged } from '../src/character-studio-state.js';
import { redactSensitiveText } from './sensitive-text.mjs';

const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/;
const valid = value => typeof value === 'string' && ID.test(value);
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const text = value => typeof value === 'string' ? redactSensitiveText(value).slice(0, 200) : '';
const page = (value, fallback, max) => value === undefined || value === '' ? fallback : Number.isSafeInteger(Number(value)) && Number(value) >= 0 && Number(value) <= max ? Number(value) : (() => { throw fail(400, 'Use a bounded Character asset page.'); })();
const key = row => JSON.stringify([row.characterId, row.assetId, row.signature]);
const date = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : '';

function imageRows(character) {
  const rows = new Map();
  function add(row, role, current = false, approved = false) {
    if (!valid(row?.assetId)) return;
    const item = rows.get(row.assetId) || { assetId: row.assetId, roles: [], currentRoles: [], approvedRoles: [], records: [], createdAt: '' };
    if (role && !item.roles.includes(role)) item.roles.push(role);
    if (current && role && !item.currentRoles.includes(role)) item.currentRoles.push(role);
    if (approved && role && !item.approvedRoles.includes(role)) item.approvedRoles.push(role);
    item.records.push(row); item.createdAt = [item.createdAt, date(row.createdAt)].sort().at(-1) || '';
    rows.set(row.assetId, item);
  }
  for (const row of character.candidates || []) add(row, 'candidate', row.assetId === character.canonicalId);
  for (const [role, row] of Object.entries(character.references || {})) add(row, role, true, row?.approved === true);
  for (const [role, history] of Object.entries(character.referenceHistory || {})) for (const row of history || []) add(row, role);
  for (const row of character.jobs || []) if (row.status === 'complete') add(row, row.role || 'candidate');
  if (valid(character.canonicalId) && !rows.has(character.canonicalId)) add({ assetId: character.canonicalId, origin: 'assets' }, 'candidate', true);
  return rows;
}

/** Saved Character metadata and Gallery receipts only: no reconciliation or media generation. */
export async function createCharacterAssetsService({ dataDir, characterStudio, gallery, verifyGeneratedAsset = async () => null, atomicStoreFactory = createAtomicStateStore } = {}) {
  if (!characterStudio?.get || !gallery?.productionCatalog || typeof verifyGeneratedAsset !== 'function') throw new TypeError('Use the shared Character and Gallery owners.');
  const path = join(dataDir, 'character-assets-provenance.json');
  let retained = new Map(), storageError, closed = false, captureTail = Promise.resolve();
  const knownSignatures = new Map(), derivedCache = new Map();
  try {
    const stat = await lstat(path);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 16 * 1024 * 1024) throw Error('Invalid provenance store.');
    const value = JSON.parse(await readFile(path, 'utf8'));
    if (value.version !== 1 || !Array.isArray(value.items) || value.items.length > 200000) throw Error('Invalid provenance store.');
    for (const row of value.items) {
      if (!valid(row?.characterId) || !valid(row.assetId) || typeof row.signature !== 'string' || row.signature.length > 2000 || !['character-job', 'character-edit'].includes(row.proof)) throw Error('Invalid provenance receipt.');
      retained.set(key(row), row);
      if (!knownSignatures.has(row.assetId)) knownSignatures.set(row.assetId, row.signature);
    }
  } catch (error) { if (error.code !== 'ENOENT') storageError = fail(503, 'Preserve the Character asset provenance store before recovery.'); }
  const store = atomicStoreFactory({ path, initialState: { version: 1, items: [...retained.values()] } });
  const open = () => { if (closed) throw fail(503, 'Character assets are closing.'); if (storageError) throw storageError; };
  async function derived(saved) {
    const revision = createHash('sha256').update(JSON.stringify(saved || null)).digest('hex');
    if (derivedCache.has(revision)) return derivedCache.get(revision);
    const records = [];
    for (const character of saved?.state?.items || []) {
      for (const row of imageRows(character).values()) {
        // A mere imported link, filename or origin label is not generation proof.
        const jobs = (character.jobs || []).filter(job => job.status === 'complete' && job.assetId === row.assetId);
        const edits = row.records.filter(record => record.origin === 'character-edit' && valid(record.sourceAssetId) && valid(record.characterEditToken) && !record.baselineRequestId);
        if (!jobs.length && !edits.length) continue;
        for (const receipt of [...jobs, ...edits]) {
          let proof; try { proof = await verifyGeneratedAsset({ characterId: character.id, assetId: row.assetId, receipt, kind: jobs.includes(receipt) ? 'character-job' : 'character-edit' }); } catch { continue; }
          if (!proof || proof.assetId !== row.assetId || typeof proof.signature !== 'string' || !proof.signature || proof.signature.length > 2000) continue;
          // Never relabel a replacement file as the earlier generated image.
          if (!knownSignatures.has(row.assetId)) knownSignatures.set(row.assetId, proof.signature);
          records.push({ characterId: character.id, assetId: row.assetId, signature: knownSignatures.get(row.assetId), proof: jobs.includes(receipt) ? 'character-job' : 'character-edit' }); break;
        }
      }
    }
    derivedCache.set(revision, records); while (derivedCache.size > 3) derivedCache.delete(derivedCache.keys().next().value);
    return records;
  }
  // Called before actual Character commits, including purge. No reads call this.
  function capture({ previous, next }) {
    open();
    const task = captureTail.then(async () => {
      const rows = [...await derived(previous), ...await derived(next)], updated = new Map(retained);
      for (const row of rows) updated.set(key(row), row);
      if (updated.size > 200000) throw fail(409, 'The retained Character asset provenance limit was reached.');
      if (updated.size === retained.size) return;
      await store.save({ version: 1, items: [...updated.values()] }); await store.flush(); retained = updated;
    });
    captureTail = task.catch(() => {}); return task;
  }
  async function links() {
    open(); await captureTail;
    const saved = await characterStudio.get();
    return [...new Map([...retained.values(), ...await derived(saved)].map(row => [key(row), row])).values()];
  }
  async function projection() {
    open(); await captureTail;
    const saved = await characterStudio.get(), characters = (saved.state?.items || []).filter(row => !characterIsDeleted(row) && valid(row.canonicalId));
    const ids = [...new Set(characters.flatMap(character => [...imageRows(character).keys()]))];
    const catalog = await gallery.productionCatalog({ assetIds: ids });
    const media = new Map((catalog.items || []).filter(row => row.mediaType === 'image').map(row => [row.id, row]));
    const dto = (assetId, record = {}) => {
      const asset = media.get(assetId), url = `/api/gallery/images/${encodeURIComponent(assetId)}`;
      return { assetId, thumbnailUrl: asset?.thumbnailUrl || url + '/thumbnail', mediaUrl: asset?.mediaUrl || url + '/file',
        width: asset?.width || record.width || 0, height: asset?.height || record.height || 0,
        createdAt: date(record.createdAt) || date(asset?.modified), available: asset?.availability === 'available', roles: record.roles || [] };
    };
    return { saved, characters, dto };
  }
  async function list(query = {}) {
    const offset = page(query.offset, 0, 1000000), limit = page(query.limit, 40, 120);
    if (limit < 1 || query.q !== undefined && (typeof query.q !== 'string' || query.q.length > 200)) throw fail(400, 'Use a short Character search and a positive page size.');
    const { saved, characters, dto } = await projection(), q = (query.q || '').toLocaleLowerCase();
    const filtered = characters.filter(row => !q || (row.name || '').toLocaleLowerCase().includes(q)).sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')) || a.id.localeCompare(b.id));
    const generated = new Set([...retained.values(), ...await derived(saved)].map(row => JSON.stringify([row.characterId, row.assetId])));
    return { revision: saved.revision, total: filtered.length, offset, limit, items: filtered.slice(offset, offset + limit).map(row => ({
      id: row.id, name: text(row.name), parentId: row.parentId || '', updatedAt: row.updatedAt,
      canonical: valid(row.canonicalId) ? dto(row.canonicalId, row.candidates?.find(item => item.assetId === row.canonicalId)) : null,
      approvedCount: Object.values(row.references || {}).filter(item => item?.approved).length,
      generatedCount: [...imageRows(row).keys()].filter(id => generated.has(JSON.stringify([row.id, id]))).length,
    })) };
  }
  async function detail(id, query = {}) {
    if (!valid(id)) throw fail(400, 'Choose a saved Character.');
    const offset = page(query.offset, 0, 1000000), limit = page(query.limit, 60, 120);
    if (limit < 1) throw fail(400, 'Use a positive Character history page size.');
    const { saved, characters, dto } = await projection(), character = characters.find(row => row.id === id);
    if (!character || characterIsPurged(character)) throw fail(404, 'This Character is not available in the library.');
    const rows = [...imageRows(character).values()];
    const approved = Object.entries(character.references || {}).filter(([, row]) => row?.approved).map(([role, row]) => ({ ...dto(row.assetId, { ...row, roles: [role] }), role }));
    const approvedIds = new Set(approved.map(row => row.assetId));
    const generated = new Set([...retained.values(), ...await derived(saved)].filter(row => row.characterId === id).map(row => row.assetId));
    const history = rows.filter(row => !approvedIds.has(row.assetId) && row.assetId !== character.canonicalId).map(row => ({ ...dto(row.assetId, row),
      status: row.currentRoles.length ? 'unapproved' : 'previous', roles: row.roles, currentRoles: row.currentRoles,
      generated: generated.has(row.assetId), provenance: generated.has(row.assetId) ? 'generated' : 'existing-asset' }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.assetId.localeCompare(b.assetId));
    return { revision: saved.revision, character: { id, name: text(character.name), parentId: character.parentId || '', canonicalId: character.canonicalId, updatedAt: character.updatedAt,
      composerUrl: '#composer/character-studio?characterId=' + encodeURIComponent(id) }, canonical: valid(character.canonicalId) ? dto(character.canonicalId, character.candidates?.find(row => row.assetId === character.canonicalId)) : null,
      approved, generatedCount: [...imageRows(character).keys()].filter(assetId => generated.has(assetId)).length,
      history: { total: history.length, generatedCount: history.filter(row => row.generated).length, offset, limit, items: history.slice(offset, offset + limit) } };
  }
  return { list, detail, links, capture,
    async handle({ method, path: route, query = {} } = {}) {
      const match = /^\/api\/character-assets(?:\/([A-Za-z0-9_-]{1,200}))?$/.exec(route || '');
      if (!match) return null;
      if (!['GET', 'HEAD'].includes(method)) throw fail(405, 'Character assets are read-only projections.');
      if (query instanceof URLSearchParams) query = Object.fromEntries(query);
      return { data: match[1] ? await detail(match[1], query) : await list(query) };
    },
    async close() { closed = true; await captureTail; await store.flush(); },
  };
}
