import { readFile, lstat } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createAtomicStateStore } from './atomic-state-store.mjs';
import { characterIsDeleted, characterIsPurged, characterVersionView, characterInheritedAssetIds, CHARACTER_PRIMARY_REFERENCE_ROLES, APPEARANCE_GROUPS } from '../src/character-studio-state.js';
import { redactSensitiveText } from './sensitive-text.mjs';

const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/;
const valid = value => typeof value === 'string' && ID.test(value);
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const text = value => typeof value === 'string' ? redactSensitiveText(value).slice(0, 200) : '';
const page = (value, fallback, max) => value === undefined || value === '' ? fallback : Number.isSafeInteger(Number(value)) && Number(value) >= 0 && Number(value) <= max ? Number(value) : (() => { throw fail(400, 'Use a bounded Character asset page.'); })();
const key = row => JSON.stringify([row.characterId, row.assetId, row.signature]);
// Stored design choices describe the author's settings, never an inferred image
// analysis or the exact recipe of every image in this character's history.
const appearanceFor = character => characterIsPurged(character) ? {} : Object.fromEntries(APPEARANCE_GROUPS.flatMap(group => group.fields)
  .filter(field => field.options.some(option => option.value === character?.appearance?.[field.key]))
  .map(field => [field.key, character.appearance[field.key]]));
const date = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : '';
const viewOf = query => {
  if (query.view === undefined || query.view === '' || query.view === 'active') return 'active';
  if (query.view === 'trash') return 'trash';
  throw fail(400, 'Choose the Character library or Trash.');
};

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
  // Display pictures made for this character: shown, never used to make anything.
  for (const row of character.covers || []) add(row, 'cover', row.assetId === character.coverId);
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
          records.push({ characterId: character.id, assetId: row.assetId, signature: knownSignatures.get(row.assetId), proof: jobs.includes(receipt) ? 'character-job' : 'character-edit',
            characterName: text(character.name), sourceCharacterId: character.parentId || '', roles: row.roles, createdAt: row.createdAt, canonical: character.canonicalId === row.assetId }); break;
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
      for (const row of rows) updated.set(key(row), { ...updated.get(key(row)), ...row });
      if (updated.size > 200000) throw fail(409, 'The retained Character asset provenance limit was reached.');
      if (JSON.stringify([...updated.values()]) === JSON.stringify([...retained.values()])) return;
      await store.save({ version: 1, items: [...updated.values()] }); await store.flush(); retained = updated;
    });
    captureTail = task.catch(() => {}); return task;
  }
  async function links() {
    open(); await captureTail;
    const saved = await characterStudio.get();
    return [...new Map([...retained.values(), ...await derived(saved)].map(row => [key(row), row])).values()];
  }
  async function ownedLinks(characterId) {
    open(); await captureTail;
    const saved = await characterStudio.get(), character = saved.state?.items?.find(row => row.id === characterId);
    if (!character) throw fail(404, 'Choose a retained Character.');
    const inherited = characterInheritedAssetIds(character, saved.state.items);
    const rows = [...new Map([...retained.values(), ...await derived(saved)].map(row => [key(row), row])).values()];
    // Old versions copied edit receipts. They are historical links, not proof
    // that an ancestor's file belongs exclusively to the new version.
    const lineageKnown = !character.parentId || saved.state.items.some(row => row.id === character.parentId);
    return rows.filter(row => row.characterId === characterId && !inherited.has(row.assetId)
      && (!characterIsPurged(character) || row.proof === 'character-job'
        || lineageKnown && Object.hasOwn(row, 'sourceCharacterId') && row.sourceCharacterId === (character.parentId || '')));
  }
  async function projection(view) {
    open(); await captureTail;
    const saved = await characterStudio.get(), allCharacters = saved.state?.items || [], receipts = [...new Map([...retained.values(), ...await derived(saved)].map(row => [key(row), row])).values()], receiptGroups = new Map(), rowCache = new Map();
    const views = new Map(allCharacters.map(row => [row.id, characterVersionView(row, allCharacters)]));
    const inheritedByCharacter = new Map(allCharacters.map(row => [row.id, characterInheritedAssetIds(row, allCharacters)]));
    const visibleReceipts = receipts.filter(row => !inheritedByCharacter.get(row.characterId)?.has(row.assetId));
    for (const receipt of receipts) { if (!receiptGroups.has(receipt.characterId)) receiptGroups.set(receipt.characterId, []); receiptGroups.get(receipt.characterId).push(receipt); }
    // A purged Character keeps only its lifecycle fence. Its exact, previously
    // verified output receipts remain a read-only route to the preserved files.
    const rowsFor = character => {
      if (rowCache.has(character.id)) return rowCache.get(character.id);
      const rows = imageRows(views.get(character.id) || character);
      if (characterIsPurged(character)) for (const receipt of receiptGroups.get(character.id) || []) {
        if (rows.has(receipt.assetId) || inheritedByCharacter.get(character.id)?.has(receipt.assetId)) continue;
        rows.set(receipt.assetId, { assetId: receipt.assetId, roles: Array.isArray(receipt.roles) ? receipt.roles.filter(role => typeof role === 'string' && /^[A-Za-z][A-Za-z0-9]{0,50}$/.test(role)) : [],
          currentRoles: [], approvedRoles: [], records: [], createdAt: date(receipt.createdAt), signature: receipt.signature });
      }
      rowCache.set(character.id, rows);
      return rows;
    };
    // A generated candidate is already an asset before a representative is
    // chosen. The shared image rows, not canonical selection, own discovery.
    const characters = (saved.state?.items || []).filter(row => (view === 'trash' ? characterIsDeleted(row) : !characterIsDeleted(row)) && rowsFor(row).size > 0);
    const ids = [...new Set(characters.flatMap(character => [...rowsFor(character).keys()]))];
    const catalog = await gallery.productionCatalog({ assetIds: ids });
    const media = new Map((catalog.items || []).filter(row => row.mediaType === 'image').map(row => [row.id, row]));
    // A completed file+record deletion must not leave a purged Character full
    // of dead cards. Offline/missing files with retained Gallery records stay.
    for (const character of characters.filter(characterIsPurged)) rowCache.set(character.id,
      new Map([...rowsFor(character)].filter(([assetId]) => media.has(assetId))));
    const dto = (assetId, record = {}) => {
      const asset = media.get(assetId), url = `/api/gallery/images/${encodeURIComponent(assetId)}`;
      return { assetId, thumbnailUrl: asset?.thumbnailUrl || url + '/thumbnail', mediaUrl: asset?.mediaUrl || url + '/file',
        width: asset?.width || record.width || 0, height: asset?.height || record.height || 0,
        createdAt: date(record.createdAt) || date(asset?.modified), available: asset?.availability === 'available' && (!record.signature || record.signature === asset.signature), roles: record.roles || [],
        file: text(asset?.file), format: text(asset?.format), detailUrl: '#assets/images?asset=' + encodeURIComponent(assetId) };
    };
    const nameFor = character => text(character.name) || text(receiptGroups.get(character.id)?.find(row => row.characterName)?.characterName);
    const canonicalFor = character => valid(character.canonicalId) ? character.canonicalId : characterIsPurged(character)
      ? receiptGroups.get(character.id)?.find(row => row.canonical && rowsFor(character).has(row.assetId))?.assetId || rowsFor(character).keys().next().value || '' : '';
    // What shows who a character is: the display picture chosen for it; else its approved face close-up; else the chosen face.
    const coverFor = character => valid(character.coverId) && rowsFor(character).has(character.coverId) ? character.coverId
      : character.references?.portrait?.approved && valid(character.references.portrait.assetId) && rowsFor(character).has(character.references.portrait.assetId) ? character.references.portrait.assetId : '';
    const previewFor = character => coverFor(character) || canonicalFor(character)
      || views.get(character.id)?.candidates?.findLast(row => valid(row.assetId) && rowsFor(character).has(row.assetId))?.assetId
      || [...rowsFor(character).values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).at(-1)?.assetId || '';
    const identityStatusFor = character => !valid(character.canonicalId) ? 'draft'
      : views.get(character.id)?.candidates?.some(row => row.assetId === character.canonicalId && row.versionSource === true) ? 'source' : 'confirmed';
    const candidateCountFor = character => {
      const sources = new Set((views.get(character.id)?.candidates || []).filter(row => row.versionSource === true).map(row => row.assetId));
      return [...rowsFor(character).values()].filter(row => row.roles.includes('candidate') && !sources.has(row.assetId)).length;
    };
    return { saved, characters: characters.filter(row => rowsFor(row).size > 0), dto, rowsFor, receipts: visibleReceipts, nameFor, canonicalFor, previewFor, identityStatusFor, candidateCountFor, views };
  }
  async function list(query = {}) {
    const offset = page(query.offset, 0, 1000000), limit = page(query.limit, 40, 120);
    if (limit < 1 || query.q !== undefined && (typeof query.q !== 'string' || query.q.length > 200)) throw fail(400, 'Use a short Character search and a positive page size.');
    const view = viewOf(query), { saved, characters, dto, rowsFor, receipts, nameFor, canonicalFor, previewFor, identityStatusFor, candidateCountFor, views } = await projection(view), q = (query.q || '').toLocaleLowerCase();
    const filtered = characters.filter(row => !q || nameFor(row).toLocaleLowerCase().includes(q)).sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')) || a.id.localeCompare(b.id));
    const generated = new Set(receipts.map(row => JSON.stringify([row.characterId, row.assetId])));
    return { revision: saved.revision, view, total: filtered.length, offset, limit, items: filtered.slice(offset, offset + limit).map(row => ({
      id: row.id, name: nameFor(row), parentId: row.parentId || '', updatedAt: row.updatedAt, deletedAt: date(row.deletedAt), archived: characterIsPurged(row),
      canonical: canonicalFor(row) ? dto(canonicalFor(row), rowsFor(row).get(canonicalFor(row))) : null,
      preview: previewFor(row) ? dto(previewFor(row), rowsFor(row).get(previewFor(row))) : null,
      identityStatus: identityStatusFor(row), candidateCount: candidateCountFor(row),
      approvedCount: CHARACTER_PRIMARY_REFERENCE_ROLES.filter(role => views.get(row.id)?.references?.[role]?.approved).length,
      generatedCount: [...rowsFor(row).keys()].filter(id => generated.has(JSON.stringify([row.id, id]))).length,
    })) };
  }
  async function detail(id, query = {}) {
    if (!valid(id)) throw fail(400, 'Choose a saved Character.');
    const offset = page(query.offset, 0, 1000000), limit = page(query.limit, 60, 120);
    if (limit < 1) throw fail(400, 'Use a positive Character history page size.');
    const view = viewOf(query), { saved, characters, dto, rowsFor, receipts, nameFor, canonicalFor, previewFor, identityStatusFor, candidateCountFor, views } = await projection(view), character = characters.find(row => row.id === id);
    if (!character) throw fail(404, 'This Character is not available in the library.');
    const rows = [...rowsFor(character).values()], canonicalId = canonicalFor(character);
    const visible = views.get(id) || character;
    const representativePending = visible.candidates?.find(row => row.assetId === canonicalId)?.versionSource === true;
    const approved = CHARACTER_PRIMARY_REFERENCE_ROLES.filter(role => visible.references?.[role]?.approved).map(role => ({ ...dto(visible.references[role].assetId, { ...visible.references[role], roles: [role] }), role }));
    const approvedIds = new Set(approved.map(row => row.assetId));
    const generated = new Set(receipts.filter(row => row.characterId === id).map(row => row.assetId));
    const mediaDto = assetId => assetId ? { ...dto(assetId, rowsFor(character).get(assetId)),
      generated: !(assetId === canonicalId && representativePending) && generated.has(assetId),
      provenance: assetId === canonicalId && representativePending ? 'inherited' : generated.has(assetId) ? 'generated' : 'existing-asset' } : null;
    for (const row of approved) Object.assign(row, { generated: generated.has(row.assetId), provenance: generated.has(row.assetId) ? 'generated' : 'existing-asset' });
    const history = rows.filter(row => !approvedIds.has(row.assetId) && row.assetId !== canonicalId).map(row => ({ ...dto(row.assetId, row),
      status: row.currentRoles.length ? 'unapproved' : 'previous', roles: row.roles, currentRoles: row.currentRoles,
      generated: generated.has(row.assetId), provenance: generated.has(row.assetId) ? 'generated' : 'existing-asset' }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.assetId.localeCompare(b.assetId));
    return { revision: saved.revision, view, character: { id, name: nameFor(character), parentId: character.parentId || '', canonicalId, updatedAt: character.updatedAt, appearance: appearanceFor(character),
      identityStatus: identityStatusFor(character), candidateCount: candidateCountFor(character),
      deletedAt: date(character.deletedAt), purgedAt: date(character.purgedAt), canRestore: characterIsDeleted(character) && !characterIsPurged(character), canPermanentlyDelete: characterIsDeleted(character), archived: characterIsPurged(character), representativePending,
      // Their own voice and places (kept from a canvas): shown here, changed in the Character composer.
      ...(character.voice?.savedAt ? { voice: { text: character.voice.text || '', savedAt: character.voice.savedAt } } : {}),
      ...(Array.isArray(character.places) && character.places.length ? { places: character.places.map(place => ({ id: place.id, name: place.name, note: place.note || '', pictures: (place.pictures || []).map(row => ({ assetId: row.assetId, ...(row.view ? { view: row.view } : {}), ...(row.source ? { source: row.source } : {}), ...(row.tall?.length ? { tall: row.tall } : {}) })), ...(place.history?.length ? { history: place.history } : {}), ...(place.archived ? { archived: true } : {}) })) } : {}),
      ...(Array.isArray(character.outfits) && character.outfits.length ? { outfits: character.outfits.map(row => ({ id: row.id, name: row.name, wear: row.wear || '', ...(row.assetId ? { assetId: row.assetId, width: row.width, height: row.height, thumbnailUrl: '/api/gallery/images/' + encodeURIComponent(row.assetId) + '/thumbnail' } : {}), approved: row.approved === true, ...(Number.isFinite((row.tries || []).find(item => item.assetId === row.assetId)?.score) ? { faceScore: row.tries.find(item => item.assetId === row.assetId).score } : {}), tries: (row.tries || []).map(item => ({ assetId: item.assetId, thumbnailUrl: '/api/gallery/images/' + encodeURIComponent(item.assetId) + '/thumbnail', ...(Number.isFinite(item.score) ? { faceScore: item.score } : {}) })), ...(row.pending ? { pending: { status: row.pending.status, ...(row.pending.error ? { error: row.pending.error } : {}), createdAt: row.pending.createdAt } } : {}) })) } : {}),
      composerUrl: '#composer/character-studio?characterId=' + encodeURIComponent(id) }, canonical: mediaDto(canonicalId), preview: mediaDto(previewFor(character)),
      approved, generatedCount: rows.filter(row => generated.has(row.assetId)).length,
      history: { total: history.length, generatedCount: history.filter(row => row.generated).length, offset, limit, items: history.slice(offset, offset + limit) } };
  }
  return { list, detail, links, ownedLinks, capture,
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
