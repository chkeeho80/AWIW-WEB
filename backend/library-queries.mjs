import { fail as error } from './app-error.mjs';
import path from 'node:path';
import { effectiveModelFamily, FAMILY_ORDER } from '../shared/model-families.js';
import { COMPONENT_KINDS } from './component-kinds.mjs';
import { modelSummary, modelSummaryColumns } from './model-summary.mjs';

const GROUPS = [['checkpoints', 'Checkpoints'], ['diffusion', 'Diffusion'], ['loras', 'LoRAs'], ['other', 'Other']];
const STATUSES = [['available', 'Available'], ['missing', 'Missing local file'], ['unverified', 'Unverified']];
const availabilitySql = "CASE WHEN s.status IN ('ready','scanning','paused') THEN m.availability ELSE 'unverified' END";
const matchDataSql = "CASE WHEN json_valid(cm.data) THEN cm.data ELSE '{}' END";
const provenanceDataSql = "CASE WHEN json_valid(ps.data) THEN ps.data ELSE '{}' END";
const modelDetailsSql = "CASE WHEN json_valid(m.metadata_details) THEN m.metadata_details ELSE '{}' END";
const parseJson = (value, fallback) => {
  try { return JSON.parse(value); }
  catch { return fallback; }
};
const countFacets = (choices, counts) => choices.map(([id, label]) => ({
  id,
  label,
  count: counts.find(row => row.id === id)?.count || 0,
}));

// Indexed reads only: provider joins use cached, current-file evidence. This
// object does not scan files, compute hashes or fetch remote metadata.
export function createLibraryQueries({ db, dataDir, ensureOpen, toModel }) {
  let civitaiMetadataAttached = false;
  let provenanceMetadataAttached = false;
  db.function('awiw_model_revision', { deterministic: true }, (id, sourcePath, relativePath, size, modifiedAt, hash) =>
    [id, path.join(sourcePath, relativePath), size, modifiedAt, hash].join('|'));
  db.function('awiw_model_family', { deterministic: true }, (group, family, base, familySource) =>
    effectiveModelFamily({ group, family, familySource:familySource || 'unknown' }, base).family);

  function civitaiFamilyBaseSql() {
    if (!civitaiMetadataAttached) return 'NULL';
    return `CASE WHEN m.family IN ('OTHER','F2K') AND (${availabilitySql})='available'
      AND cm.revision=awiw_model_revision(m.id,s.path,m.relative_path,m.size_bytes,m.modified_at,m.hash)
      AND json_type(${matchDataSql}, '$.version')='object'
      AND json_extract(${matchDataSql}, '$.status') IN ('matched','unavailable')
      THEN json_extract(${matchDataSql}, '$.version.baseModel') ELSE NULL END`;
  }

  function modelFamilySql() {
    return civitaiMetadataAttached
      ? `CASE WHEN m.family IN ('OTHER','F2K') THEN awiw_model_family(m.group_id,m.family,${civitaiFamilyBaseSql()},COALESCE(json_extract(${modelDetailsSql},'$.familySource'),'unknown')) ELSE m.family END`
      : 'm.family';
  }

  function modelsFromSql() {
    return 'FROM models m JOIN sources s ON s.id=m.source_id' +
      (civitaiMetadataAttached ? ' LEFT JOIN civitai_metadata.matches cm ON cm.asset_id=m.id' : '');
  }

  function attachCivitaiMetadata() {
    if (civitaiMetadataAttached) return;
    db.prepare('ATTACH DATABASE ? AS civitai_metadata').run(path.join(dataDir, 'civitai.sqlite3'));
    civitaiMetadataAttached = true;
  }

  function attachProvenanceMetadata() {
    if (provenanceMetadataAttached) return;
    db.prepare('ATTACH DATABASE ? AS provenance_metadata').run(path.join(dataDir, 'asset-provenance.sqlite3'));
    provenanceMetadataAttached = true;
  }

  function getModelMetadataRevision({ includeCivitai = true } = {}) {
    ensureOpen();
    // Provider owners use their own SQLite connections. Their committed cache
    // changes invalidate browsing-title snapshots without reading every title.
    const civitai = includeCivitai && civitaiMetadataAttached ? db.prepare('PRAGMA civitai_metadata.data_version').get().data_version : 0;
    const provenance = provenanceMetadataAttached ? db.prepare('PRAGMA provenance_metadata.data_version').get().data_version : 0;
    return `${civitai}:${provenance}`;
  }

  function verifiedProvenanceSql() {
    return provenanceMetadataAttached ? `m.hash_status='ready' AND (${availabilitySql})='available' AND EXISTS (
      SELECT 1 FROM provenance_metadata.sources ps WHERE ps.sha256=lower(m.hash) AND ps.hidden=0
        AND json_valid(ps.data) AND json_extract(ps.data,'$.verified')=1
        AND length(trim(COALESCE(json_extract(ps.data,'$.metadata.name'),'')))>0
    )` : '0';
  }

  function displayNameSql() {
    const civitai = civitaiMetadataAttached ? `CASE WHEN (${availabilitySql})='available'
      AND cm.revision=awiw_model_revision(m.id,s.path,m.relative_path,m.size_bytes,m.modified_at,m.hash)
      AND json_type(${matchDataSql}, '$.version')='object'
      AND json_extract(${matchDataSql}, '$.status') IN ('matched','unavailable')
      THEN NULLIF(json_extract(${matchDataSql}, '$.version.modelName'),'') ELSE NULL END` : 'NULL';
    // Match asset-provenance's selectPrimary precedence and its provider/url
    // tie order. Only the selected, verified current-hash title enters the
    // browsing projection; large provider payloads never enter the Node heap.
    const provenance = provenanceMetadataAttached ? `CASE WHEN m.hash_status='ready' THEN (
      SELECT json_extract(${provenanceDataSql},'$.metadata.name')
      FROM provenance_metadata.sources ps LEFT JOIN provenance_metadata.assets pa ON pa.sha256=ps.sha256
      WHERE ps.sha256=lower(m.hash) AND ps.hidden=0
        AND json_extract(${provenanceDataSql},'$.verified')=1
        AND json_type(${provenanceDataSql},'$.metadata.name')='text'
        AND length(json_extract(${provenanceDataSql},'$.metadata.name'))>0
      ORDER BY CASE WHEN ps.id=pa.primary_source_id THEN 0
        WHEN ps.provider='huggingface' AND json_extract(${provenanceDataSql},'$.official')=1 THEN 1
        WHEN ps.provider='civitai' AND json_extract(${provenanceDataSql},'$.status')='available' THEN 2
        WHEN ps.provider='civarchive' THEN 3 WHEN ps.provider='civitai' THEN 4 ELSE 5 END,ps.provider,ps.url LIMIT 1
    ) ELSE NULL END` : 'NULL';
    return `COALESCE(${provenance},${civitai})`;
  }

  // Mutating operations also use this internal row lookup to validate the saved
  // identity/signature. Keep its raw row distinct from the public browsing DTO.
  function rawModel(id) {
    return db.prepare(`SELECT m.*, s.path AS source_path, s.status AS source_status,
      ${civitaiFamilyBaseSql()} AS civitai_family_base ${modelsFromSql()} WHERE m.id = ?`).get(id);
  }

  function listModels({ q = '', group = 'all', sourceId = 'all', folder = '', status = 'all', base = 'all', family = 'all', metadata = 'all', sort = 'recent', scope = 'all', componentKind = 'all', domain = 'all', offset = 0, limit = 60, view = 'full' } = {}) {
    ensureOpen();
    if (![q, group, sourceId, folder, status, base, family, metadata, sort].every(value => typeof value === 'string')) {
      throw error(400, 'Model filters must be strings.');
    }
    if (folder) {
      if (process.platform === 'win32') folder = folder.replace(/\//g, '\\');
      if (folder.length > 32768 || folder.includes('\0') || path.isAbsolute(folder) || /^[A-Za-z]:/.test(folder)
        || folder.split(path.sep).some(part => part === '..' || part === '.')) throw error(400, 'Enter a relative model folder.');
      folder = path.normalize(folder).replace(new RegExp(path.sep === '\\' ? '\\\\+$' : '/+$'), '');
    }
    if (!Number.isInteger(Number(offset)) || Number(offset) < 0 || !Number.isInteger(Number(limit)) || Number(limit) < 1 || Number(limit) > 500) {
      throw error(400, 'Invalid model page.');
    }
    if (!['all', ...GROUPS.map(([id]) => id)].includes(group) || !['all', ...STATUSES.map(([id]) => id)].includes(status)) {
      throw error(400, 'Unknown model filter.');
    }
    if (!['all', 'synced', 'missing'].includes(metadata)) throw error(400, 'Unknown model metadata filter.');
    if (!['full', 'summary'].includes(view)) throw error(400, 'Unknown model view.');
    if (!['all', 'visual', 'voice'].includes(domain)) throw error(400, 'Unknown model domain.');
    if (!['all', 'models', 'components'].includes(scope) || !['all', ...COMPONENT_KINDS.map(([id]) => id)].includes(componentKind)) {
      throw error(400, 'Unknown component scope or kind.');
    }
    family = family.toUpperCase();
    if (family !== 'ALL' && !Object.values(FAMILY_ORDER).flat().includes(family)) throw error(400, 'Unknown model family.');
    const displayName = displayNameSql();
    // Components display their literal local filename. Model cards display the
    // selected provider title, so their name order must use that same title.
    const name = scope === 'components' ? 'm.name' : `COALESCE(${displayName},m.name)`;
    const ordering = {
      recent: 'm.modified_at DESC, m.id',
      oldest: 'm.modified_at ASC, m.id',
      name: `${name} COLLATE NOCASE, m.id`,
      'name-desc': `${name} COLLATE NOCASE DESC, m.id`,
    }[sort];
    if (!ordering) throw error(400, 'Unknown model ordering.');

    // Folder navigation describes the whole asset scope, not the current
    // search, source selection or page. Intermediate folders aggregate these
    // direct file counts in the UI without enumerating the filesystem.
    const folderClauses = [];
    if (scope === 'models') folderClauses.push("component_kind=''");
    if (scope === 'components') folderClauses.push("component_kind<>''");
    if (domain !== 'all') folderClauses.push('domain=?');
    const folderScope = folderClauses.length ? ' WHERE ' + folderClauses.join(' AND ') : '';
    const folders = db.prepare(`SELECT source_id AS sourceId,folder,COUNT(*) AS count,
      MAX(NULLIF(modified_at,'')) AS latestModified,MIN(NULLIF(modified_at,'')) AS oldestModified
      FROM models${folderScope} GROUP BY source_id,folder ORDER BY source_id,folder COLLATE NOCASE`).all(...(domain === 'all' ? [] : [domain])).map(row => ({ ...row }));
    const clauses = [], params = [], effectiveFamily = modelFamilySql();
    if (scope === 'models') clauses.push("m.component_kind=''");
    if (scope === 'components') clauses.push("m.component_kind<>''");
    if (domain !== 'all') { clauses.push('m.domain=?'); params.push(domain); }
    if (sourceId !== 'all') { clauses.push('m.source_id=?'); params.push(sourceId); }
    if (folder) {
      const prefix = folder + path.sep, collation = process.platform === 'win32' ? ' COLLATE NOCASE' : '';
      // Prefix includes the separator: Foo never selects FooBar. Equality
      // also keeps percent, underscore and exclamation names literal.
      clauses.push(`(m.folder=?${collation} OR substr(m.folder,1,length(?))=?${collation})`);
      params.push(folder, prefix, prefix);
    }
    if (q.trim()) {
      const localSearch = `instr(lower(m.name || ' ' || m.file || ' ' || m.folder || ' ' || m.base || ' ' || ${effectiveFamily}), lower(?)) > 0`;
      // Match the retained current-file titles exposed by provider decoration,
      // before counts and pagination are applied.
      const civitaiSearch = civitaiMetadataAttached ? `(${availabilitySql})='available'
        AND cm.revision=awiw_model_revision(m.id,s.path,m.relative_path,m.size_bytes,m.modified_at,m.hash)
        AND json_type(${matchDataSql}, '$.version')='object'
        AND json_extract(${matchDataSql}, '$.status') IN ('matched','unavailable')
        AND instr(lower(COALESCE(json_extract(${matchDataSql}, '$.version.modelName'),'') || ' ' || COALESCE(json_extract(${matchDataSql}, '$.version.name'),'')),lower(?))>0` : '';
      const sourceSearch = provenanceMetadataAttached ? `m.hash_status='ready' AND (${availabilitySql})='available' AND EXISTS (
        SELECT 1 FROM provenance_metadata.sources ps WHERE ps.sha256=lower(m.hash) AND ps.hidden=0
          AND json_extract(${provenanceDataSql},'$.verified')=1
          AND instr(lower(COALESCE(json_extract(${provenanceDataSql},'$.metadata.name'),'') || ' ' || COALESCE(json_extract(${provenanceDataSql},'$.metadata.version'),'')),lower(?))>0
      )` : '';
      const searchFields = [localSearch, civitaiSearch, sourceSearch].filter(Boolean);
      clauses.push('(' + searchFields.map(field => '(' + field + ')').join(' OR ') + ')');
      params.push(...searchFields.map(() => q.trim()));
    }
    if (metadata !== 'all') {
      // Retain last-known metadata through provider errors/deletion, but reject
      // evidence for a changed or unavailable local file.
      const hasMetadata = civitaiMetadataAttached ? `(${availabilitySql})='available' AND EXISTS (
        SELECT 1 FROM civitai_metadata.matches cm WHERE cm.asset_id=m.id
          AND cm.revision=awiw_model_revision(m.id,s.path,m.relative_path,m.size_bytes,m.modified_at,m.hash)
          AND json_type(${matchDataSql}, '$.version')='object'
          AND json_extract(${matchDataSql}, '$.status') IN ('matched','unavailable')
      )` : '0';
      const knownMetadata = `(${hasMetadata}) OR (${verifiedProvenanceSql()})`;
      clauses.push(metadata === 'synced' ? `(${knownMetadata})` : `NOT (${knownMetadata})`);
    }

    const scopeWhere = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const from = modelsFromSql();
    const scopeTotal = db.prepare(`SELECT COUNT(*) AS count ${from} ${scopeWhere}`).get(...params).count;
    // Navigation partitions the library: an unknown family appears in Other,
    // while the model DTO still retains its saved group/type.
    const category = `CASE WHEN m.group_id='other' OR ${effectiveFamily}='OTHER' THEN 'other' ELSE m.group_id END`;
    const groupCounts = db.prepare(`SELECT ${category} AS id, COUNT(*) AS count ${from} ${scopeWhere} GROUP BY ${category}`).all(...params);
    const statusCounts = db.prepare(`SELECT ${availabilitySql} AS id, COUNT(*) AS count ${from} ${scopeWhere} GROUP BY ${availabilitySql}`).all(...params);
    const bases = db.prepare(`SELECT DISTINCT m.base ${from} ${scopeWhere} ORDER BY m.base COLLATE NOCASE`).all(...params).map(row => row.base);
    const baseGroups = db.prepare(`SELECT m.group_id AS 'group', m.base AS base, COUNT(*) AS count ${from} ${scopeWhere} GROUP BY m.group_id, m.base ORDER BY m.group_id, m.base COLLATE NOCASE`).all(...params).map(row => ({ ...row }));
    const familyGroups = db.prepare(`SELECT m.group_id AS 'group', ${effectiveFamily} AS family, COUNT(*) AS count ${from} ${scopeWhere} GROUP BY m.group_id, ${effectiveFamily} ORDER BY m.group_id, family`).all(...params).map(row => ({ ...row }));
    const kindCounts = db.prepare(`SELECT m.component_kind AS id,COUNT(*) AS count ${from} ${scopeWhere} GROUP BY m.component_kind`).all(...params);

    if (componentKind !== 'all') { clauses.push('m.component_kind=?'); params.push(componentKind); }
    if (group !== 'all') { clauses.push(`${category}=?`); params.push(group); }
    if (base !== 'all') { clauses.push('m.base=?'); params.push(base); }
    if (family !== 'ALL') { clauses.push(`${effectiveFamily}=?`); params.push(family); }
    if (status !== 'all') { clauses.push(`${availabilitySql}=?`); params.push(status); }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const total = db.prepare(`SELECT COUNT(*) AS count ${from} ${where}`).get(...params).count;
    const columns = view === 'summary' ? modelSummaryColumns : 'm.*';
    const rows = db.prepare(`SELECT ${columns}, ${displayName} AS browsing_display_name, s.path AS source_path, s.status AS source_status,
      ${civitaiFamilyBaseSql()} AS civitai_family_base ${from} ${where} ORDER BY ${ordering} LIMIT ? OFFSET ?`).all(...params, Number(limit), Number(offset));
    const items = rows.map(row => {
      const item = toModel(row);
      if (row.browsing_display_name) item.displayName = row.browsing_display_name;
      return view === 'summary' ? modelSummary(item) : item;
    });
    return {
      items,
      total,
      facets: {
        total: scopeTotal,
        folders,
        kinds: countFacets(COMPONENT_KINDS, kindCounts),
        groups: countFacets(GROUPS, groupCounts),
        bases,
        baseGroups,
        familyGroups,
        statuses: countFacets(STATUSES, statusCounts),
      },
    };
  }

  function getModel(id) {
    ensureOpen();
    const row = rawModel(id);
    return row ? toModel(row) : null;
  }

  function listResourceModels() {
    ensureOpen();
    // Relation resolution needs identity evidence rather than browsing facets
    // or large metadata/preview payloads.
    return db.prepare(`SELECT m.id,m.name,m.file,m.kind,m.relative_path,m.size_bytes,m.modified_at,m.hash,m.hash_status,m.hashes,
      s.path AS source_path,${availabilitySql} AS availability FROM models m JOIN sources s ON s.id=m.source_id`).all().map(row => ({
      id: row.id,
      name: row.name,
      file: row.file,
      kind: row.kind,
      path: path.join(row.source_path, row.relative_path),
      sizeBytes: row.size_bytes,
      modifiedAt: row.modified_at,
      availability: row.availability,
      hash: row.hash,
      hashStatus: row.hash_status,
      hashes: row.hashes !== '[]' ? parseJson(row.hashes, []) : row.hash
        ? [{ algorithm: 'SHA256', digest: row.hash.toUpperCase(), status: 'ready' }]
        : [],
    }));
  }

  function findModelsBySha256(hash) {
    ensureOpen();
    if (typeof hash !== 'string' || !/^[a-f0-9]{64}$/i.test(hash)) return [];
    return db.prepare("SELECT m.id,m.file,m.relative_path,m.availability,s.path,s.status FROM models m JOIN sources s ON s.id=m.source_id WHERE m.hash=? AND m.hash_status='ready' ORDER BY m.id").all(hash.toLowerCase()).map(row => ({
      id: row.id,
      file: row.file,
      path: path.join(row.path, row.relative_path),
      availability: ['ready', 'scanning', 'paused'].includes(row.status) ? row.availability : 'unverified',
    }));
  }

  // These are candidates, not proof of a present file. Callers must compare
  // their saved stat signature with disk before changing identity state.
  function findModelIdentityCandidates({ sha256s = [], sizeBytes = [] } = {}) {
    ensureOpen();
    const hashes = [...new Set((Array.isArray(sha256s) ? sha256s : [])
      .filter(value => typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value))
      .map(value => value.toLowerCase()))].slice(0, 256);
    const sizes = [...new Set((Array.isArray(sizeBytes) ? sizeBytes : [])
      .filter(value => Number.isSafeInteger(value) && value > 0))].slice(0, 256);
    if (!hashes.length && !sizes.length) return [];
    const clauses = [], params = [];
    if (hashes.length) {
      clauses.push(`(m.hash<>'' AND m.hash_status='ready' AND m.hash IN (${hashes.map(() => '?').join(',')}))`);
      params.push(...hashes);
    }
    if (sizes.length) {
      clauses.push(`m.size_bytes IN (${sizes.map(() => '?').join(',')})`);
      params.push(...sizes);
    }
    return db.prepare(`SELECT m.id,m.file,m.relative_path,m.size_bytes,m.signature,m.hash,m.hash_status,s.path
      FROM models m JOIN sources s ON s.id=m.source_id
      WHERE m.availability='available' AND s.status IN ('ready','scanning','paused') AND (${clauses.join(' OR ')}) ORDER BY m.id`).all(...params).map(row => ({
      id: row.id,
      file: row.file,
      path: path.join(row.path, row.relative_path),
      sizeBytes: row.size_bytes,
      signature: row.signature,
      sha256: row.hash_status === 'ready' ? row.hash : '',
      hashStatus: row.hash_status,
    }));
  }

  // Every present file whose SHA-256 was read from its whole content, with the file state it was read at.
  function verifiedModelFiles() {
    ensureOpen();
    return db.prepare(`SELECT m.relative_path,m.signature,m.hash,s.path FROM models m JOIN sources s ON s.id=m.source_id
      WHERE m.availability='available' AND m.hash_status='ready' AND m.hash<>''`).all()
      .map(row => ({ path: path.join(row.path, row.relative_path), signature: row.signature, sha256: row.hash }));
  }

  // Narrow by loader-provided basenames, then return cached summary evidence.
  // The consumer must resolve the exact configured path and recheck signature;
  // a matching name itself never establishes purpose or model identity.
  function findModelPurposeCandidates({ names = [] } = {}) {
    ensureOpen();
    if (!Array.isArray(names) || names.length > 2048) throw error(400, 'Provide up to 2048 model names.');
    const files=[...new Set(names.filter(value=>typeof value==='string'&&value&&!/[\x00-\x1f\x7f]/.test(value)).map(value=>value.split(/[\\/]/).at(-1)).filter(Boolean))];
    if (!files.length) return [];
    const rows=db.prepare(`SELECT ${modelSummaryColumns}, s.path AS source_path, s.status AS source_status,
      ${civitaiFamilyBaseSql()} AS civitai_family_base ${modelsFromSql()}
      WHERE m.availability='available' AND s.status IN ('ready','scanning','paused')
      AND m.file COLLATE NOCASE IN (${files.map(()=>'?').join(',')}) ORDER BY m.id LIMIT 2048`).all(...files);
    return rows.map(row=>({...modelSummary(toModel(row)),signature:row.signature,sha256:row.hash_status==='ready'?row.hash:''}));
  }

  return {
    attachCivitaiMetadata,
    attachProvenanceMetadata,
    getModelMetadataRevision,
    rawModel,
    getModel,
    listModels,
    listResourceModels,
    findModelsBySha256,
    findModelIdentityCandidates, findModelPurposeCandidates, verifiedModelFiles,
  };
}
