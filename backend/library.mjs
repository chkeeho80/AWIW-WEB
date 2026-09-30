import { DatabaseSync } from 'node:sqlite';
import { promises as fs, constants } from 'node:fs';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import sharp from 'sharp';
import { setImmediate as yieldTurn } from 'node:timers/promises';
import { inspectModel, MODEL_EXTENSIONS } from './metadata.mjs';
import { computeModelHashes, HASH_PROFILE_VERSION, SHA256_PROFILE_VERSION } from './model-hashing.mjs';
import { classifyModelFamily, effectiveModelFamily, FAMILY_ORDER } from '../src/model-families.js';
import { classifyComponent, COMPONENT_KINDS } from './component-kinds.mjs';

const GROUPS = [['checkpoints', 'Checkpoints'], ['diffusion', 'Diffusion'], ['loras', 'LoRAs'], ['other', 'Other']];
const STATUSES = [['available', 'Available'], ['missing', 'Missing local file'], ['unverified', 'Unverified']];
const PREVIEWS = [['.png', 'image/png'], ['.jpg', 'image/jpeg'], ['.jpeg', 'image/jpeg'], ['.webp', 'image/webp']];
const availabilitySql = "CASE WHEN s.status IN ('ready','scanning','paused') THEN m.availability ELSE 'unverified' END";
const keyPath = value => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
const inside = (root, file) => { const relative = path.relative(keyPath(root), keyPath(file)); return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative)); };
const error = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const signature = stat => [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].map(String).join(':');
const identity = stat => [stat.dev, stat.ino].map(String).join(':');
const safeJson = (value, fallback) => { try { return JSON.parse(value); } catch { return fallback; } };

export async function createLibrary({ dataDir, onActivity = () => {} }) {
  const activityObserver=onActivity;onActivity=event=>{try{activityObserver(event);}catch{ /* Logging cannot block the operation. */ }};
  if (!dataDir || !path.isAbsolute(dataDir)) throw error(400, 'The library data directory must be absolute.');
  await fs.mkdir(dataDir, { recursive: true });
  const previewCacheDir = path.join(dataDir, 'model-previews');
  await fs.mkdir(previewCacheDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, 'library.sqlite3'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS sources (
      id TEXT PRIMARY KEY, path TEXT NOT NULL, path_key TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL, identity TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'idle',
      error TEXT NOT NULL DEFAULT '', last_scan_at TEXT, scan TEXT
    );
    CREATE TABLE IF NOT EXISTS models (
      id TEXT PRIMARY KEY, source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
      relative_path TEXT NOT NULL, relative_key TEXT NOT NULL, name TEXT NOT NULL,
      file TEXT NOT NULL, folder TEXT NOT NULL, extension TEXT NOT NULL,
      size_bytes INTEGER NOT NULL, modified_at TEXT NOT NULL, signature TEXT NOT NULL,
      group_id TEXT NOT NULL, kind TEXT NOT NULL, base TEXT NOT NULL, format TEXT NOT NULL,
      metadata TEXT NOT NULL DEFAULT '{}', trigger_words TEXT NOT NULL DEFAULT '[]',
      metadata_error TEXT NOT NULL DEFAULT '', availability TEXT NOT NULL DEFAULT 'available',
      hash TEXT NOT NULL DEFAULT '', hash_status TEXT NOT NULL DEFAULT 'idle', hash_error TEXT NOT NULL DEFAULT '',
      preview_relative TEXT, preview_mime TEXT, seen_token TEXT NOT NULL,
      UNIQUE(source_id, relative_key)
    );
    CREATE INDEX IF NOT EXISTS models_source ON models(source_id);
    CREATE INDEX IF NOT EXISTS models_verified_sha256 ON models(hash) WHERE hash<>'';
    CREATE INDEX IF NOT EXISTS models_file_size ON models(size_bytes);
    CREATE INDEX IF NOT EXISTS models_group ON models(group_id);
    CREATE TABLE IF NOT EXISTS model_action_commits(operation_id TEXT PRIMARY KEY, model_id TEXT NOT NULL, action TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS model_action_snapshots(model_id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS model_deletion_receipts(operation_id TEXT PRIMARY KEY, model_id TEXT NOT NULL, delete_metadata INTEGER NOT NULL, result TEXT NOT NULL, signature TEXT NOT NULL DEFAULT '');
    UPDATE sources SET status = 'paused', error = 'The previous scan was interrupted. It will continue in the background.', scan = NULL WHERE status = 'scanning';
    UPDATE sources SET status = 'error', error = 'A previous file hash was interrupted. Scan this folder again.', scan = NULL
      WHERE id IN (SELECT source_id FROM models WHERE hash_status = 'hashing');
    UPDATE models SET hash_status = 'error', hash = '', hash_error = 'The previous hash was interrupted.', availability = 'unverified' WHERE hash_status = 'hashing';
  `);
  // Additive migration: preserve existing source/model IDs and the SHA-256 cache.
  const columns = new Set(db.prepare('PRAGMA table_info(models)').all().map(column => column.name));
  db.exec('BEGIN');
  try {
    const deletionColumns=new Set(db.prepare('PRAGMA table_info(model_deletion_receipts)').all().map(column=>column.name));
    if(!deletionColumns.has('signature'))db.exec("ALTER TABLE model_deletion_receipts ADD COLUMN signature TEXT NOT NULL DEFAULT ''");
    db.exec('CREATE INDEX IF NOT EXISTS model_deletion_retained_revision ON model_deletion_receipts(model_id,signature,delete_metadata)');
    if (!columns.has('metadata_details')) db.exec("ALTER TABLE models ADD COLUMN metadata_details TEXT NOT NULL DEFAULT '{}'");
    if (!columns.has('hashes')) db.exec("ALTER TABLE models ADD COLUMN hashes TEXT NOT NULL DEFAULT '[]'");
    if (!columns.has('hash_profile_version')) db.exec('ALTER TABLE models ADD COLUMN hash_profile_version INTEGER NOT NULL DEFAULT 0');
    if (!columns.has('dependency_signature')) db.exec("ALTER TABLE models ADD COLUMN dependency_signature TEXT NOT NULL DEFAULT ''");
    if (!columns.has('metadata_revision')) db.exec('ALTER TABLE models ADD COLUMN metadata_revision INTEGER NOT NULL DEFAULT 0');
    if (!columns.has('preview_cache')) db.exec("ALTER TABLE models ADD COLUMN preview_cache TEXT NOT NULL DEFAULT ''");
    if (!columns.has('component_kind')) {
      db.exec("ALTER TABLE models ADD COLUMN component_kind TEXT NOT NULL DEFAULT ''");
      const write=db.prepare('UPDATE models SET component_kind=? WHERE id=?');
      for(const row of db.prepare('SELECT m.id,m.kind,m.group_id,m.relative_path,s.path FROM models m JOIN sources s ON s.id=m.source_id').all())write.run(classifyComponent({kind:row.kind,group:row.group_id,path:path.join(row.path,row.relative_path)}),row.id);
    }
    db.exec('CREATE INDEX IF NOT EXISTS models_component_kind ON models(component_kind); CREATE TABLE IF NOT EXISTS component_roots(source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,path TEXT NOT NULL,path_key TEXT NOT NULL UNIQUE,kind TEXT NOT NULL);');
    const sourceColumns = new Set(db.prepare('PRAGMA table_info(sources)').all().map(column => column.name));
    if (!sourceColumns.has('progress')) db.exec('ALTER TABLE sources ADD COLUMN progress TEXT');
    if (!sourceColumns.has('user_paused')) db.exec('ALTER TABLE sources ADD COLUMN user_paused INTEGER NOT NULL DEFAULT 0');
    if (!sourceColumns.has('civitai_auto')) db.exec('ALTER TABLE sources ADD COLUMN civitai_auto INTEGER NOT NULL DEFAULT 0');
    for (const row of db.prepare("SELECT id,progress FROM sources WHERE status='paused' AND progress IS NOT NULL").all()) {
      const progress=safeJson(row.progress,null);
      if(progress?.status==='running')db.prepare('UPDATE sources SET progress=? WHERE id=?').run(JSON.stringify({...progress,status:'paused',updatedAt:new Date().toISOString()}),row.id);
    }
    if (!columns.has('family')) {
      db.exec("ALTER TABLE models ADD COLUMN family TEXT NOT NULL DEFAULT 'OTHER'");
      // Backfill only indexed paths and cached metadata. No original assets are opened.
      const writeFamily = db.prepare('UPDATE models SET family=?, metadata_details=? WHERE id=?');
      for (const row of db.prepare('SELECT m.*, s.path AS source_path FROM models m JOIN sources s ON s.id=m.source_id').all()) {
        const detail = safeJson(row.metadata_details, {});
        const classification = classifyModelFamily({group:row.group_id, path:path.join(row.source_path, row.relative_path), sourceRoot:row.source_path,
          base:row.base, metadata:safeJson(row.metadata, {}), ...detail});
        writeFamily.run(classification.family, JSON.stringify({...detail, familySource:classification.familySource, familyEvidence:classification.familyEvidence}), row.id);
      }
    }
    db.exec('CREATE INDEX IF NOT EXISTS models_family ON models(group_id, family)');
    db.exec('CREATE TABLE IF NOT EXISTS library_migrations(name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
    if (!db.prepare('SELECT 1 FROM library_migrations WHERE name=?').get('qwen-image-21-family-v1')) {
      // New family vocabulary must also reach already indexed assets. Use only
      // their cached evidence, preserving explicit classifications and folder priority.
      const writeFamily = db.prepare('UPDATE models SET family=?, metadata_details=? WHERE id=?');
      for (const row of db.prepare("SELECT m.*,s.path AS source_path FROM models m JOIN sources s ON s.id=m.source_id WHERE m.family IN ('QWEN','OTHER') AND m.group_id IN ('diffusion','loras')").all()) {
        const detail = safeJson(row.metadata_details, {});
        if (['manual', 'user'].includes(detail.familySource)) continue;
        const classification = classifyModelFamily({group:row.group_id, path:path.join(row.source_path,row.relative_path), sourceRoot:row.source_path,
          base:row.base, metadata:safeJson(row.metadata,{}), ...detail});
        if (classification.family !== 'QWEN21') continue;
        writeFamily.run('QWEN21',JSON.stringify({...detail,familySource:classification.familySource,familyEvidence:classification.familyEvidence}),row.id);
      }
      db.prepare('INSERT INTO library_migrations(name,applied_at) VALUES(?,?)').run('qwen-image-21-family-v1',new Date().toISOString());
    }
    db.exec("UPDATE models SET hash_profile_version=1 WHERE hash_status='ready' AND hash<>'' AND hash_profile_version=0");
    db.exec("UPDATE models SET hashes='[]', hash_profile_version=0 WHERE hash_status='error' AND hash_error='The previous hash was interrupted.'");
    db.exec('PRAGMA user_version=4');
    db.exec('COMMIT');
  } catch (cause) { db.exec('ROLLBACK'); db.close(); throw cause; }
  const tasks = new Map();
  // Only the provider's cached match index is joined here; filtering never opens
  // original models or fetches remote metadata, and runs before LIMIT/OFFSET.
  let civitaiMetadataAttached = false, provenanceMetadataAttached = false;
  db.function('awiw_model_revision', { deterministic: true }, (id, sourcePath, relativePath, size, modifiedAt, hash) =>
    [id, path.join(sourcePath, relativePath), size, modifiedAt, hash].join('|'));
  db.function('awiw_model_family', { deterministic: true }, (group, family, base) => effectiveModelFamily({group, family}, base).family);
  const matchDataSql = "CASE WHEN json_valid(cm.data) THEN cm.data ELSE '{}' END";
  function civitaiFamilyBaseSql() {
    if (!civitaiMetadataAttached) return 'NULL';
    return `CASE WHEN m.family='OTHER' AND (${availabilitySql})='available'
      AND cm.revision=awiw_model_revision(m.id,s.path,m.relative_path,m.size_bytes,m.modified_at,m.hash)
      AND json_type(${matchDataSql}, '$.version')='object'
      AND json_extract(${matchDataSql}, '$.status') IN ('matched','unavailable')
      THEN json_extract(${matchDataSql}, '$.version.baseModel') ELSE NULL END`;
  }
  const modelFamilySql = () => civitaiMetadataAttached ? `CASE WHEN m.family='OTHER' THEN awiw_model_family(m.group_id,m.family,${civitaiFamilyBaseSql()}) ELSE m.family END` : 'm.family';
  const modelsFromSql = () => 'FROM models m JOIN sources s ON s.id=m.source_id' +
    (civitaiMetadataAttached ? ' LEFT JOIN civitai_metadata.matches cm ON cm.asset_id=m.id' : '');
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
  const verifiedProvenanceSql = () => provenanceMetadataAttached ? `m.hash_status='ready' AND (${availabilitySql})='available' AND EXISTS (
    SELECT 1 FROM provenance_metadata.sources ps WHERE ps.sha256=lower(m.hash) AND ps.hidden=0
      AND json_valid(ps.data) AND json_extract(ps.data,'$.verified')=1
      AND length(trim(COALESCE(json_extract(ps.data,'$.metadata.name'),'')))>0
  )` : '0';
  const subscribers = new Set();
  const emit = (type, sourceId, detail={}) => { for (const listener of subscribers) { try { listener({type, sourceId, ...detail}); } catch {} } };
  const subscribe = listener => { subscribers.add(listener); return () => subscribers.delete(listener); };
  const sourceWork = new Map(), scanControls = new Map(), sourceWatches = new Map(), scanGenerations = new Map(), deletionLeases = new Map();
  const hashControls=new Map(),hashEnrichments=new Map();
  let backgroundNotBefore=0,foregroundRequests=0;
  let reconcileTimer, reconcileGeneration = 0;
  let closing = false, closed = false;
  const ensureOpen = () => { if (closing || closed) throw error(503, 'The model library is closing.'); };
  const rawSource = id => db.prepare('SELECT * FROM sources WHERE id = ?').get(id);
  const requireSource = id => { const source = rawSource(id); if (!source) throw error(404, 'The model folder is not registered.'); return source; };
  const sourceDto = row => ({ id: row.id, path: row.path, name: row.name, status: row.status, error: row.error,
    civitaiAutoSync: Boolean(row.civitai_auto), userPaused: Boolean(row.user_paused),
    lastScanAt: row.last_scan_at, modelCount: db.prepare('SELECT COUNT(*) AS count FROM models WHERE source_id = ?').get(row.id).count,
    scan: row.scan ? safeJson(row.scan, null) : null, progress: row.progress ? safeJson(row.progress, null) : null,
    watchEnabled: Boolean(sourceWatches.get(row.id)?.enabled), watching: Boolean(sourceWatches.get(row.id)?.watching),
    watchStatus: sourceWatches.get(row.id)?.status || 'off', watchError: sourceWatches.get(row.id)?.error || '' });
  const enrichmentDto=row=>{
    if(row.availability!=='available'||row.hash_status!=='ready'||!row.hash)return{status:'unavailable'};
    if(row.hash_profile_version>=HASH_PROFILE_VERSION)return{status:'complete'};
    const current=hashEnrichments.get(row.id);return current?.signature===row.signature?Object.fromEntries(Object.entries(current).filter(([key])=>key!=='signature')):{status:'pending'};
  };
  const modelDto = row => ({ id: row.id, sourceId: row.source_id, name: row.name, file: row.file,
    fileRevision: createHash('sha256').update([row.id, row.source_path, row.relative_path, row.signature].join('|')).digest('hex'),
    path: path.join(row.source_path, row.relative_path), folder: row.folder, extension: row.extension,
    sizeBytes: row.size_bytes, modifiedAt: row.modified_at, group: row.group_id, kind: row.kind, componentKind:row.component_kind||'', base: row.base,
    format: row.format, metadata: safeJson(row.metadata, {}), triggerWords: safeJson(row.trigger_words, []),
    metadataError: row.metadata_error, availability: ['ready','scanning','paused'].includes(row.source_status) ? row.availability : 'unverified',
    refreshState: row.source_status === 'scanning' ? 'refreshing' : row.source_status === 'ready' ? 'current' : 'stale',
    baseSource:'unknown', baseConfidence:'unknown', baseEvidence:'', metadataSummary:{}, metadataSources:[], declaredHashes:[],
    ...safeJson(row.metadata_details, {}),
    ...effectiveModelFamily({group:row.group_id, family:row.family, familySource:safeJson(row.metadata_details, {}).familySource || 'unknown', familyEvidence:safeJson(row.metadata_details, {}).familyEvidence || ''}, row.civitai_family_base),
    hash: row.hash, hashStatus: row.hash_status, hashError: row.hash_error,
    hashes: row.hashes !== '[]' ? safeJson(row.hashes, []) : row.hash ? [{algorithm:'SHA256', digest:row.hash.toUpperCase(), status:'ready', error:'', source:'computed'}] : [],
    hashProfileVersion:row.hash_profile_version,
    hashEnrichment:enrichmentDto(row),
    previewRevision: row.preview_cache || (row.dependency_signature ? createHash('sha256').update(row.dependency_signature).digest('hex').slice(0,16) : row.modified_at),
    hasCachedPreview: Boolean(row.preview_cache),
    hasPreview: Boolean(row.preview_cache || row.preview_relative) && row.availability !== 'missing', sourceStatus: row.source_status });
  const rawModel = id => db.prepare(`SELECT m.*, s.path AS source_path, s.status AS source_status, ${civitaiFamilyBaseSql()} AS civitai_family_base ${modelsFromSql()} WHERE m.id = ?`).get(id);

  async function validateRoot(source) {
    let stat, resolved;
    try { stat = await fs.lstat(source.path, { bigint: true }); resolved = await fs.realpath(source.path); }
    catch (cause) { throw error(409, `The model folder is unavailable: ${cause.code || cause.message}`); }
    if (!stat.isDirectory() || stat.isSymbolicLink() || keyPath(resolved) !== keyPath(source.path) || identity(stat) !== source.identity)
      throw error(409, 'The registered folder changed or resolves through a symbolic link.');
    return stat;
  }
  async function checkedPath(source, file, directory = false) {
    if (!inside(source.path, file)) throw error(409, 'The file is outside its registered folder.');
    const stat = await fs.lstat(file, { bigint: true });
    if (stat.isSymbolicLink() || (directory ? !stat.isDirectory() : !stat.isFile())) throw error(409, 'Symbolic links and non-regular files are not indexed.');
    const resolved = await fs.realpath(file);
    if (!inside(source.path, resolved) || keyPath(file) !== keyPath(resolved)) throw error(409, 'A folder or file resolves through a symbolic link.');
    return stat;
  }
  async function findPreview(source, modelFile) {
    const stem = modelFile.slice(0, -path.extname(modelFile).length);
    for (const suffix of ['.preview', '']) for (const [extension, mime] of PREVIEWS) {
      const candidate = `${stem}${suffix}${extension}`;
      try { const stat = await checkedPath(source, candidate); return { relative: path.relative(source.path, candidate), mime, signature: signature(stat) }; }
      catch (cause) { if (!['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM'].includes(cause.code) && cause.statusCode !== 409) throw cause; }
    }
    return null;
  }
  // Keep this list aligned with metadata-sources.mjs; inspect only signatures,
  // never metadata contents, to decide whether the stored result is reusable.
  async function dependencies(source, modelFile) {
    const stem = modelFile.slice(0, -path.extname(modelFile).length);
    const values = [];
    for (const candidate of [...new Set([`${stem}.civitai.info`, `${modelFile}.civitai.info`, `${stem}.civitai.info.json`, `${stem}.metadata.json`, `${modelFile}.metadata.json`])]) {
      try { values.push([path.basename(candidate), signature(await checkedPath(source, candidate))]); }
      catch (cause) {
        if (['ENOENT','ENOTDIR'].includes(cause.code) || cause.statusCode === 409) values.push([path.basename(candidate), 'absent']);
        else throw cause;
      }
    }
    const preview = await findPreview(source, modelFile);
    values.push(['preview', preview?.relative || '', preview?.signature || '']);
    return { signature: JSON.stringify(values), preview };
  }
  async function cachePreview(source, preview) {
    if (!preview) return '';
    const key = createHash('sha256').update(`webp-v1:${source.id}:${preview.relative}:${preview.signature}`).digest('hex') + '.webp';
    const destination = path.join(previewCacheDir, key);
    try { const stat = await fs.lstat(destination); if (stat.isFile() && !stat.isSymbolicLink()) return key; } catch (cause) { if (cause.code !== 'ENOENT') throw cause; }
    const full = path.join(source.path, preview.relative), before = await checkedPath(source, full);
    if (signature(before) !== preview.signature || before.size > 64n * 1024n * 1024n) throw error(409, 'The preview changed or exceeds the preview size limit.');
    const handle = await fs.open(full, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    let bytes;
    try {
      if (signature(await handle.stat({bigint:true})) !== preview.signature) throw error(409, 'The preview changed before caching.');
      bytes = await handle.readFile();
      if (signature(await handle.stat({bigint:true})) !== preview.signature || signature(await checkedPath(source, full)) !== preview.signature) throw error(409, 'The preview changed while caching.');
    } finally { await handle.close(); }
    const prepared = await sharp(bytes, {limitInputPixels:64_000_000}).rotate().resize({width:640,height:960,fit:'inside',withoutEnlargement:true}).webp({quality:82}).toBuffer();
    const temporary = path.join(previewCacheDir, `${key}.${randomUUID()}.tmp`);
    try { await fs.writeFile(temporary, prepared, {flag:'wx'}); await fs.rename(temporary, destination); }
    finally { await fs.unlink(temporary).catch(()=>{}); }
    return key;
  }
  function track(key, sourceId, run) {
    sourceWork.set(sourceId, key);
    const promise = yieldTurn().then(run).catch(cause => {
      db.prepare("UPDATE sources SET status='error', error=?, scan=NULL WHERE id=?").run(cause.message || String(cause), sourceId);
    }).finally(() => {
      tasks.delete(key); if (sourceWork.get(sourceId) === key) sourceWork.delete(sourceId);
      if (key.startsWith('scan:')) emit('scan-finished', sourceId);
      if (key.startsWith('hash:')) {const modelId=key.slice(5),control=hashControls.get(modelId);hashControls.delete(modelId);emit('hash-finished',sourceId,{modelId,priority:control?.background?'background':'foreground'});}
    });
    tasks.set(key, promise);
    // Observe errors even when no caller is currently waiting for shutdown.
    promise.catch(() => {});
    return promise;
  }
  function listSources({scope='all'}={}) {
    ensureOpen();if(!['all','models','components'].includes(scope))throw error(400,'Unknown source scope.');
    return db.prepare('SELECT * FROM sources ORDER BY name, path').all().map(sourceDto).map(source=>{
      const componentCount=db.prepare("SELECT COUNT(*) AS count FROM models WHERE source_id=? AND component_kind<>''").get(source.id).count,totalCount=source.modelCount;
      return{...source,componentCount,totalCount,modelCount:scope==='models'?totalCount-componentCount:scope==='components'?componentCount:totalCount};
    }).filter(source=>scope==='all'||(scope==='models'?source.modelCount>0||source.totalCount===0:source.componentCount>0));
  }
  function setSourceAutoSync(id, enabled) {
    ensureOpen(); requireSource(id);
    if (typeof enabled !== 'boolean') throw error(400, 'Automatic Civitai sync must be a boolean.');
    db.prepare('UPDATE sources SET civitai_auto=? WHERE id=?').run(enabled ? 1 : 0, id);
    emit('auto-sync-changed', id);
    return sourceDto(requireSource(id));
  }
  async function addSource(folder, {autoSync = false} = {}) {
    ensureOpen();
    if (typeof autoSync !== 'boolean') throw error(400, 'Automatic Civitai sync must be a boolean.');
    if (typeof folder !== 'string' || !folder.trim() || !path.isAbsolute(folder) || folder.includes('\0')) throw error(400, 'Choose an absolute model folder path.');
    const selected = path.resolve(folder);
    let stat, resolved;
    try { stat = await fs.lstat(selected, { bigint: true }); resolved = await fs.realpath(selected); }
    catch (cause) { throw error(400, `The model folder cannot be opened: ${cause.code || cause.message}`); }
    if (!stat.isDirectory() || stat.isSymbolicLink() || keyPath(selected) !== keyPath(resolved)) throw error(400, 'Choose a real directory without symbolic links or junctions.');
    // Repeat the identity read after realpath so a replaced root is not registered.
    let after;
    try { after = await fs.lstat(resolved, { bigint: true }); }
    catch (cause) { throw error(409, `The folder changed while it was being registered: ${cause.code || cause.message}`); }
    if (!after.isDirectory() || after.isSymbolicLink() || identity(stat) !== identity(after)) throw error(409, 'The folder changed while it was being registered.');
    ensureOpen();
    const existing = db.prepare('SELECT path FROM sources').all();
    if (existing.some(s => inside(s.path, resolved) || inside(resolved, s.path))) throw error(409, 'This folder overlaps an already registered model folder.');
    const id = `source_${randomUUID()}`;
    db.prepare('INSERT INTO sources(id, path, path_key, name, identity, civitai_auto) VALUES (?, ?, ?, ?, ?, ?)').run(id, resolved, keyPath(resolved), path.basename(resolved) || resolved, identity(after), autoSync ? 1 : 0);
    emit('source-added', id); onActivity({kind:'source',sourceKind:'models',data:sourceDto(requireSource(id))});
    return sourceDto(requireSource(id));
  }
  async function scanSource(id, { paths = null, trigger = paths?'watch':'manual' } = {}) {
    ensureOpen();
    requireSource(id);await yieldBackgroundHashes();ensureOpen();
    const source = requireSource(id);
    if (sourceWork.has(id)) throw error(409, 'This folder already has an active scan or hash.');
    if (paths !== null && (!Array.isArray(paths) || !paths.length || paths.some(value => typeof value !== 'string'))) throw error(400, 'Changed model paths must be a non-empty array.');
    const requested = paths?.map(value => path.isAbsolute(value) ? path.resolve(value) : path.resolve(source.path, value));
    if (requested?.some(value => !inside(source.path, value))) throw error(400, 'Changed paths must be inside their registered folder.');
    const fullScan = !requested || requested.some(value => keyPath(value) === keyPath(source.path));
    scanGenerations.set(id,(scanGenerations.get(id)||0)+1);
    const startedAt = new Date().toISOString();
    const progress = {runId:randomUUID(),trigger,status:'running', phase:'discovering', discovered:0, total:null, indexed:0, unchanged:0, updated:0, added:0, missing:0,
      metadata:{completed:0,total:null,failed:0}, thumbnails:{completed:0,total:null,failed:0}, current:'', startedAt, updatedAt:startedAt, error:'', scope:fullScan?'folder':'changes'};
    const legacy = () => ({phase:'scanning', visited:visited, found:progress.indexed, current:progress.current});
    let visited = 0;
    const control = {paused:false, userPaused:false}; scanControls.set(id, control);
    const publish = () => {
      progress.updatedAt = new Date().toISOString();
      db.prepare('UPDATE sources SET scan=?, progress=? WHERE id=?').run(progress.status==='running'?JSON.stringify(legacy()):null, JSON.stringify(progress), id);
      onActivity({kind:'scan',sourceKind:'models',data:{id,name:source.name,path:source.path,progress}});
    };
    db.prepare("UPDATE sources SET status='scanning', error='', user_paused=0 WHERE id=?").run(id); publish();
    emit('scan-started', id);
    const token = randomUUID();
    track(`scan:${id}`, id, async () => {
      const problems = [], files = new Map(), scopes = []; let lastPublish = 0, thumbnailCandidates = 0;
      const checkpoint = () => { if (control.paused) throw Object.assign(new Error('Indexing paused.'), {scanPaused:true}); };
      const tick = async (force=false) => { checkpoint(); if (force || Date.now()-lastPublish>=60) {publish();lastPublish=Date.now();} await yieldTurn(); checkpoint(); };
      const fail = (relative,cause) => {if(cause.scanPaused)throw cause;if(problems.length<8)problems.push(`${relative||source.name}: ${cause.code||cause.message}`);};
      async function discover(full, recursive = true) {
        checkpoint(); let info;
        try {info=await fs.lstat(full,{bigint:true});}
        catch(cause){if(['ENOENT','ENOTDIR'].includes(cause.code))return;fail(path.relative(source.path,full),cause);return;}
        if(info.isSymbolicLink())return;
        if(info.isFile()) {
          if(MODEL_EXTENSIONS.has(path.extname(full).toLowerCase())) {files.set(keyPath(full),full);progress.discovered=files.size;}
          return;
        }
        if(!info.isDirectory())return;
        let handle;
        try {await checkedPath(source,full,true);handle=await fs.opendir(full);}
        catch(cause){fail(path.relative(source.path,full),cause);return;}
        try {
          for await(const entry of handle) {
            checkpoint();visited++;progress.current=path.relative(source.path,path.join(full,entry.name));
            if(entry.isDirectory()) {if(recursive)await discover(path.join(full,entry.name),true);}
            else if(entry.isFile()&&MODEL_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {const file=path.join(full,entry.name);files.set(keyPath(file),file);progress.discovered=files.size;}
            await tick();
          }
        }catch(cause){fail(path.relative(source.path,full),cause);}
      }
      function inScope(row) {
        const full=path.join(source.path,row.relative_path);
        return fullScan || scopes.some(scope=>scope.file?keyPath(full)===keyPath(scope.full):scope.recursive?inside(scope.full,full):keyPath(path.dirname(full))===keyPath(scope.full));
      }
      try {
        await validateRoot(source);
        if(fullScan) {scopes.push({full:source.path,recursive:true});await discover(source.path);}
        else {
          const dedup=new Set();
          for(const requestedPath of requested) {
            checkpoint();let info;try{info=await fs.lstat(requestedPath);}catch(cause){if(!['ENOENT','ENOTDIR'].includes(cause.code))throw cause;}
            const extension=path.extname(requestedPath).toLowerCase();
            const relativePrefix=path.relative(source.path,requestedPath)+path.sep,prefix=process.platform==='win32'?relativePrefix.toLowerCase():relativePrefix;
            const indexedSubtree=!info&&db.prepare('SELECT id FROM models WHERE source_id=? AND substr(relative_key,1,?)=? LIMIT 1').get(id,prefix.length,prefix);
            const scope=info?.isDirectory()||indexedSubtree?{full:requestedPath,recursive:true}:MODEL_EXTENSIONS.has(extension)?{full:requestedPath,file:true}:!info&&!extension?{full:requestedPath,recursive:true}:{full:path.dirname(requestedPath),recursive:false};
            const key=`${keyPath(scope.full)}:${scope.file?'file':scope.recursive?'tree':'directory'}`;if(dedup.has(key))continue;dedup.add(key);scopes.push(scope);await discover(scope.full,scope.recursive!==false);
          }
        }
        progress.total=files.size;progress.metadata.total=files.size;progress.phase='indexing';await tick(true);
        for(const full of files.values()) {
          checkpoint();const relative=path.relative(source.path,full),relativeKey=process.platform==='win32'?relative.toLowerCase():relative,extension=path.extname(full).toLowerCase();
          progress.current=relative;
          try {
            const before=await checkedPath(source,full),deps=await dependencies(source,full);
            const old=db.prepare('SELECT * FROM models WHERE source_id=? AND relative_key=?').get(id,relativeKey);
            const sameFile=old?.signature===signature(before),reusable=sameFile&&old.dependency_signature===deps.signature&&old.metadata_revision===1;
            let previewCache=old?.preview_cache||'';
            if(deps.preview) {
              thumbnailCandidates++;
              try {previewCache=await cachePreview(source,deps.preview);progress.thumbnails.completed++;}
              catch {progress.thumbnails.failed++;}
            }else previewCache='';
            if(reusable) {
              if(signature(await checkedPath(source,full))!==signature(before)||(await dependencies(source,full)).signature!==deps.signature)throw error(409,'The file or metadata changed while its cached entry was being checked.');
              db.prepare("UPDATE models SET availability='available', seen_token=?, preview_cache=? WHERE id=?").run(token,previewCache,old.id);progress.unchanged++;
            }else {
              const detail=await inspectModel(full,{relativePath:`${source.name}/${relative.replaceAll(path.sep,'/')}`,expectedSignature:signature(before),sourceRoot:source.path});
              const after=await checkedPath(source,full),afterDeps=await dependencies(source,full);
              if(signature(before)!==signature(after)||deps.signature!==afterDeps.signature)throw error(409,'The file or metadata changed while being indexed.');
              const {baseSource,baseConfidence,baseEvidence,metadataSummary,metadataSources,declaredHashes}=detail;
              const {family,familySource,familyEvidence}=classifyModelFamily({...detail,path:full,sourceRoot:source.path});
              const detailJson=JSON.stringify({baseSource,baseConfidence,baseEvidence,metadataSummary,metadataSources,declaredHashes,familySource,familyEvidence});
              db.prepare(`INSERT INTO models(id,source_id,relative_path,relative_key,name,file,folder,extension,size_bytes,modified_at,signature,group_id,kind,base,format,metadata,trigger_words,metadata_error,availability,hash,hash_status,hash_error,preview_relative,preview_mime,seen_token,metadata_details,hashes,hash_profile_version,family,dependency_signature,metadata_revision,preview_cache)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'available',?,?,?,?,?,?,?,?,?,?,?,1,?)
                ON CONFLICT(source_id,relative_key) DO UPDATE SET relative_path=excluded.relative_path,name=excluded.name,file=excluded.file,folder=excluded.folder,extension=excluded.extension,size_bytes=excluded.size_bytes,modified_at=excluded.modified_at,signature=excluded.signature,group_id=excluded.group_id,kind=excluded.kind,base=excluded.base,format=excluded.format,metadata=excluded.metadata,trigger_words=excluded.trigger_words,metadata_error=excluded.metadata_error,availability='available',hash=excluded.hash,hash_status=excluded.hash_status,hash_error=excluded.hash_error,preview_relative=excluded.preview_relative,preview_mime=excluded.preview_mime,seen_token=excluded.seen_token,metadata_details=excluded.metadata_details,hashes=excluded.hashes,hash_profile_version=excluded.hash_profile_version,family=excluded.family,dependency_signature=excluded.dependency_signature,metadata_revision=excluded.metadata_revision,preview_cache=excluded.preview_cache`).run(
                old?.id||`model_${randomUUID()}`,id,relative,relativeKey,path.basename(full).slice(0,-extension.length),path.basename(full),path.dirname(relative)==='.'?'':path.dirname(relative),extension,Number(after.size),new Date(Number(after.mtimeMs)).toISOString(),signature(after),detail.group||'other',detail.kind||'Model',detail.base||'Unknown',detail.format||extension.slice(1),JSON.stringify(detail.metadata||{}),JSON.stringify(detail.triggerWords||[]),detail.metadataError||'',sameFile?old.hash:'',sameFile?old.hash_status:'idle',sameFile?old.hash_error:'',deps.preview?.relative||null,deps.preview?.mime||null,token,detailJson,sameFile?old.hashes:'[]',sameFile?old.hash_profile_version:0,family,deps.signature,previewCache);
              if(old)progress.updated++;else progress.added++;
            }
            const indexed=db.prepare('SELECT id,kind,group_id FROM models WHERE source_id=? AND relative_key=?').get(id,relativeKey);
            if(indexed){const root=db.prepare('SELECT path,kind FROM component_roots WHERE source_id=? ORDER BY length(path) DESC').all(id).find(root=>inside(root.path,full));db.prepare('UPDATE models SET component_kind=? WHERE id=?').run(root?.kind||classifyComponent({kind:indexed.kind,group:indexed.group_id,path:full}),indexed.id);}
            progress.indexed++;progress.metadata.completed++;
          }catch(cause){progress.metadata.failed++;fail(relative,cause);}
          await tick();
        }
        checkpoint();await validateRoot(source);
        if(problems.length)throw error(409,`The scan was incomplete. ${problems.join('; ')}`);
        db.exec('BEGIN');
        try {
          const markMissing=db.prepare("UPDATE models SET availability='missing',hash='',hashes='[]',hash_profile_version=0,hash_status='idle',hash_error='',preview_relative=NULL,preview_mime=NULL WHERE id=?");
          const retainedDeletion=db.prepare('SELECT 1 FROM model_deletion_receipts WHERE model_id=? AND signature=? AND delete_metadata=0 LIMIT 1');
          for(const row of db.prepare('SELECT id,relative_path,availability,signature FROM models WHERE source_id=? AND seen_token<>?').all(id,token))if(inScope(row)){
            // Only an explicit file deletion with retained metadata preserves
            // hashes. Quarantine and ordinary missing-file scans keep their
            // existing invalidation behavior; a new file revision never inherits it.
            if(row.availability!=='missing'||!retainedDeletion.get(row.id,row.signature))markMissing.run(row.id);
            progress.missing++;
          }
          const previousError=!fullScan&&source.status==='error'?source.error:'';
          progress.status=previousError?'error':'complete';progress.phase='complete';progress.current='';progress.error=previousError;progress.thumbnails.total=thumbnailCandidates;publish();
          db.prepare('UPDATE sources SET status=?,error=?,scan=NULL,last_scan_at=? WHERE id=?').run(previousError?'error':'ready',previousError,new Date().toISOString(),id);
          db.exec('COMMIT');
        }catch(cause){db.exec('ROLLBACK');throw cause;}
      }catch(cause){
        progress.status=cause.scanPaused?'paused':'error';progress.error=cause.scanPaused?'':cause.message||String(cause);publish();
        // An incomplete traversal cannot establish that any retained file is missing.
        db.prepare('UPDATE sources SET status=?,error=?,scan=NULL,user_paused=? WHERE id=?').run(cause.scanPaused?'paused':'error',progress.error,control.userPaused?1:0,id);
      }finally{scanControls.delete(id);}
    });
    return sourceDto(requireSource(id));
  }
  async function pauseScan(id) {
    ensureOpen();requireSource(id);const control=scanControls.get(id);
    if(!control)throw error(409,'This folder does not have an active scan.');
    control.paused=true;control.userPaused=true;await tasks.get(`scan:${id}`);return sourceDto(requireSource(id));
  }
  async function resumeScan(id) {return scanSource(id);}
  function reconcileSources({delay=50}={}) {
    ensureOpen();clearTimeout(reconcileTimer);
    // Reconciliation belongs to the folders present when it was requested.
    // A new registration or explicit scan must not be followed by an unexpected
    // delayed startup scan that takes its file-operation lease away again.
    const generation=++reconcileGeneration;
    const planned=db.prepare('SELECT id FROM sources WHERE user_paused=0').all().map(row=>({id:row.id,scanGeneration:scanGenerations.get(row.id)||0}));
    reconcileTimer=setTimeout(()=>{reconcileTimer=null;void (async()=>{
      for(const item of planned) {
        if(closing||closed||generation!==reconcileGeneration)return;
        const row=rawSource(item.id);
        if(!row||row.user_paused||(scanGenerations.get(item.id)||0)!==item.scanGeneration||sourceWork.has(item.id))continue;
        try{await scanSource(item.id,{trigger:'startup'});await tasks.get(`scan:${item.id}`);}catch{}
      }
    })();},Math.max(0,Number(delay)||0));reconcileTimer.unref?.();
  }
  async function removeSource(id) {
    ensureOpen(); requireSource(id);
    await yieldBackgroundHashes();ensureOpen();requireSource(id);
    if (sourceWork.has(id)) throw error(409, 'Wait for this folder scan or hash before removing it.');
    for(const row of db.prepare('SELECT id FROM models WHERE source_id=?').all(id))hashEnrichments.delete(row.id);
    const removedSource=sourceDto(requireSource(id));
    db.prepare('DELETE FROM sources WHERE id=?').run(id);
    emit('source-removed', id); onActivity({kind:'source',sourceKind:'models',action:'removed',data:removedSource});
    return true;
  }
  async function removeModelRecord(id, { assertRemovable = () => {} } = {}) {
    ensureOpen();
    const row = rawModel(id);
    if (!row) throw error(404, 'The model is not indexed.');
    const source = requireSource(row.source_id);
    if (row.availability !== 'missing' || !['ready', 'paused'].includes(source.status))
      throw error(409, 'Only a confirmed missing model can be removed from the library. Scan its folder first.');
    const release = acquireSourceLease([source.id]);
    try {
      assertRemovable(id);
      if (db.prepare('SELECT 1 FROM model_action_snapshots WHERE model_id=?').get(id))
        throw error(409, 'Restore this quarantined model in File history before removing its record.');
      const full = path.resolve(source.path, row.relative_path);
      if (!inside(source.path, full) || keyPath(full) === keyPath(source.path)) throw error(409, 'The recorded model path is outside its registered folder.');
      await validateRoot(source);
      // A missing parent is valid; an inaccessible or redirected parent is not
      // proof that the model was deleted from the registered folder.
      let parent = source.path;
      for (const part of path.relative(source.path, path.dirname(full)).split(path.sep).filter(Boolean)) {
        parent = path.join(parent, part);
        try { await checkedPath(source, parent, true); }
        catch (cause) {
          if (cause.code === 'ENOENT') break;
          throw error(409, 'The model location cannot be verified. Scan its folder again.');
        }
      }
      const assertAbsent = async () => {
        try { await fs.lstat(full); }
        catch (cause) {
          if (cause.code === 'ENOENT') return;
          throw error(409, 'The model location cannot be verified. Scan its folder again.');
        }
        throw error(409, 'The model file exists again. Scan its folder to restore it to the library.');
      };
      await assertAbsent();
      await validateRoot(source);
      await assertAbsent();
      ensureOpen();
      assertRemovable(id);
      // The source lease excludes indexing, hashing and file operations until
      // this synchronous deletion and its cleanup notification have completed.
      db.prepare('DELETE FROM models WHERE id=?').run(id);
      hashEnrichments.delete(id);
      emit('model-record-removed', source.id, { modelId: id });
      return { removed: true, id };
    } finally { release(); }
  }
  function listModels({ q = '', group = 'all', sourceId = 'all', status = 'all', base = 'all', family = 'all', metadata = 'all', sort = 'recent', scope='all', componentKind='all', offset = 0, limit = 60 } = {}) {
    ensureOpen();
    if (![q, group, sourceId, status, base, family, metadata, sort].every(value => typeof value === 'string')) throw error(400, 'Model filters must be strings.');
    if (!Number.isInteger(Number(offset)) || Number(offset) < 0 || !Number.isInteger(Number(limit)) || Number(limit) < 1 || Number(limit) > 500) throw error(400, 'Invalid model page.');
    if (!['all', ...GROUPS.map(([id]) => id)].includes(group) || !['all', ...STATUSES.map(([id]) => id)].includes(status)) throw error(400, 'Unknown model filter.');
    if (!['all', 'synced', 'missing'].includes(metadata)) throw error(400, 'Unknown model metadata filter.');
    if(!['all','models','components'].includes(scope)||!['all',...COMPONENT_KINDS.map(([id])=>id)].includes(componentKind))throw error(400,'Unknown component scope or kind.');
    family = family.toUpperCase();
    if (family !== 'ALL' && !Object.values(FAMILY_ORDER).flat().includes(family)) throw error(400, 'Unknown model family.');
    const ordering = { recent: 'm.modified_at DESC, m.id', oldest: 'm.modified_at ASC, m.id', name: 'm.name COLLATE NOCASE, m.id', 'name-desc': 'm.name COLLATE NOCASE DESC, m.id' }[sort];
    if (!ordering) throw error(400, 'Unknown model ordering.');
    const clauses = [], params = [], effectiveFamily = modelFamilySql();
    if(scope==='models')clauses.push("m.component_kind=''");
    if(scope==='components')clauses.push("m.component_kind<>''");
    if (sourceId !== 'all') { clauses.push('m.source_id=?'); params.push(sourceId); }
    if (q.trim()) {
      const localSearch = `instr(lower(m.name || ' ' || m.file || ' ' || m.folder || ' ' || m.base || ' ' || ${effectiveFamily}), lower(?)) > 0`;
      // Search the same retained, current-file titles exposed by Civitai's
      // decorate(), before counting and paging the library results.
      const civitaiSearch = civitaiMetadataAttached ? `(${availabilitySql})='available'
        AND cm.revision=awiw_model_revision(m.id,s.path,m.relative_path,m.size_bytes,m.modified_at,m.hash)
        AND json_type(${matchDataSql}, '$.version')='object'
        AND json_extract(${matchDataSql}, '$.status') IN ('matched','unavailable')
        AND instr(lower(COALESCE(json_extract(${matchDataSql}, '$.version.modelName'),'') || ' ' || COALESCE(json_extract(${matchDataSql}, '$.version.name'),'')),lower(?))>0` : '';
      const sourceSearch = provenanceMetadataAttached ? `m.hash_status='ready' AND (${availabilitySql})='available' AND EXISTS (SELECT 1 FROM provenance_metadata.sources ps WHERE ps.sha256=lower(m.hash) AND ps.hidden=0 AND json_extract(CASE WHEN json_valid(ps.data) THEN ps.data ELSE '{}' END,'$.verified')=1 AND instr(lower(COALESCE(json_extract(CASE WHEN json_valid(ps.data) THEN ps.data ELSE '{}' END,'$.metadata.name'),'') || ' ' || COALESCE(json_extract(CASE WHEN json_valid(ps.data) THEN ps.data ELSE '{}' END,'$.metadata.version'),'')),lower(?))>0)` : '';
      const searchFields = [localSearch, civitaiSearch, sourceSearch].filter(Boolean);
      clauses.push('(' + searchFields.map(field => '(' + field + ')').join(' OR ') + ')');
      params.push(...searchFields.map(() => q.trim()));
    }
    if (metadata !== 'all') {
      const matchData = "CASE WHEN json_valid(cm.data) THEN cm.data ELSE '{}' END";
      // Keep retained last-known metadata during refresh/errors and a remote
      // deletion, exactly as decorate() does. A changed/offline local file is stale.
      const hasMetadata = civitaiMetadataAttached ? `(${availabilitySql})='available' AND EXISTS (
        SELECT 1 FROM civitai_metadata.matches cm WHERE cm.asset_id=m.id
          AND cm.revision=awiw_model_revision(m.id,s.path,m.relative_path,m.size_bytes,m.modified_at,m.hash)
          AND json_type(${matchData}, '$.version')='object'
          AND json_extract(${matchData}, '$.status') IN ('matched','unavailable')
      )` : '0';
      const knownMetadata = `(${hasMetadata}) OR (${verifiedProvenanceSql()})`;
      clauses.push(metadata === 'synced' ? `(${knownMetadata})` : `NOT (${knownMetadata})`);
    }
    const scopeWhere = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const from = modelsFromSql();
    const scopeTotal = db.prepare(`SELECT COUNT(*) AS count ${from} ${scopeWhere}`).get(...params).count;
    // Navigation categories partition the library. An unknown family appears
    // only in Other, while its saved type remains available on the model DTO.
    const category = `CASE WHEN m.group_id='other' OR ${effectiveFamily}='OTHER' THEN 'other' ELSE m.group_id END`;
    const groupCounts = db.prepare(`SELECT ${category} AS id, COUNT(*) AS count ${from} ${scopeWhere} GROUP BY ${category}`).all(...params);
    const statusCounts = db.prepare(`SELECT ${availabilitySql} AS id, COUNT(*) AS count ${from} ${scopeWhere} GROUP BY ${availabilitySql}`).all(...params);
    const bases = db.prepare(`SELECT DISTINCT m.base ${from} ${scopeWhere} ORDER BY m.base COLLATE NOCASE`).all(...params).map(row => row.base);
    const baseGroups = db.prepare(`SELECT m.group_id AS 'group', m.base AS base, COUNT(*) AS count ${from} ${scopeWhere} GROUP BY m.group_id, m.base ORDER BY m.group_id, m.base COLLATE NOCASE`).all(...params).map(row => ({...row}));
    const familyGroups = db.prepare(`SELECT m.group_id AS 'group', ${effectiveFamily} AS family, COUNT(*) AS count ${from} ${scopeWhere} GROUP BY m.group_id, ${effectiveFamily} ORDER BY m.group_id, family`).all(...params).map(row => ({...row}));
    const kindCounts=db.prepare(`SELECT m.component_kind AS id,COUNT(*) AS count ${from} ${scopeWhere} GROUP BY m.component_kind`).all(...params);
    if(componentKind!=='all'){clauses.push('m.component_kind=?');params.push(componentKind);}
    if (group !== 'all') { clauses.push(`${category}=?`); params.push(group); }
    if (base !== 'all') { clauses.push('m.base=?'); params.push(base); }
    if (family !== 'ALL') { clauses.push(`${effectiveFamily}=?`); params.push(family); }
    if (status !== 'all') { clauses.push(`${availabilitySql}=?`); params.push(status); }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const total = db.prepare(`SELECT COUNT(*) AS count ${from} ${where}`).get(...params).count;
    const items = db.prepare(`SELECT m.*, s.path AS source_path, s.status AS source_status, ${civitaiFamilyBaseSql()} AS civitai_family_base ${from} ${where} ORDER BY ${ordering} LIMIT ? OFFSET ?`).all(...params, Number(limit), Number(offset)).map(modelDto);
    return { items, total, facets: { total:scopeTotal, kinds:COMPONENT_KINDS.map(([id,label])=>({id,label,count:kindCounts.find(row=>row.id===id)?.count||0})), groups: GROUPS.map(([id, label]) => ({ id, label, count: groupCounts.find(row => row.id === id)?.count || 0 })), bases, baseGroups, familyGroups,
      statuses: STATUSES.map(([id, label]) => ({ id, label, count: statusCounts.find(row => row.id === id)?.count || 0 })) } };
  }
  function listResourceModels() {
    ensureOpen();
    // Relation resolution needs identity evidence, not browsing facets or the
    // model's potentially large metadata/preview documents.
    return db.prepare(`SELECT m.id,m.name,m.file,m.kind,m.relative_path,m.size_bytes,m.modified_at,m.hash,m.hash_status,m.hashes,
      s.path AS source_path,${availabilitySql} AS availability FROM models m JOIN sources s ON s.id=m.source_id`).all().map(row => ({
      id:row.id,name:row.name,file:row.file,kind:row.kind,path:path.join(row.source_path,row.relative_path),
      sizeBytes:row.size_bytes,modifiedAt:row.modified_at,availability:row.availability,hash:row.hash,hashStatus:row.hash_status,
      hashes:row.hashes !== '[]' ? safeJson(row.hashes,[]) : row.hash ? [{algorithm:'SHA256',digest:row.hash.toUpperCase(),status:'ready'}] : [],
    }));
  }
  function findModelsBySha256(hash){
    ensureOpen();if(typeof hash!=='string'||!/^[a-f0-9]{64}$/i.test(hash))return[];
    return db.prepare("SELECT m.id,m.file,m.relative_path,m.availability,s.path,s.status FROM models m JOIN sources s ON s.id=m.source_id WHERE m.hash=? AND m.hash_status='ready' ORDER BY m.id").all(hash.toLowerCase()).map(r=>({id:r.id,file:r.file,path:path.join(r.path,r.relative_path),availability:['ready','scanning','paused'].includes(r.status)?r.availability:'unverified'}));
  }
  // This internal lookup supplies identity candidates, not proof that a file is
  // still present. Consumers must compare the saved stat signature with disk.
  function findModelIdentityCandidates({sha256s=[],sizeBytes=[]}={}){
    ensureOpen();
    const hashes=[...new Set((Array.isArray(sha256s)?sha256s:[]).filter(v=>typeof v==='string'&&/^[a-f0-9]{64}$/i.test(v)).map(v=>v.toLowerCase()))].slice(0,256);
    const sizes=[...new Set((Array.isArray(sizeBytes)?sizeBytes:[]).filter(v=>Number.isSafeInteger(v)&&v>0))].slice(0,256);
    if(!hashes.length&&!sizes.length)return[];
    const clauses=[],params=[];
    if(hashes.length){clauses.push(`(m.hash<>'' AND m.hash_status='ready' AND m.hash IN (${hashes.map(()=>'?').join(',')}))`);params.push(...hashes);}
    if(sizes.length){clauses.push(`m.size_bytes IN (${sizes.map(()=>'?').join(',')})`);params.push(...sizes);}
    return db.prepare(`SELECT m.id,m.file,m.relative_path,m.size_bytes,m.signature,m.hash,m.hash_status,s.path
      FROM models m JOIN sources s ON s.id=m.source_id
      WHERE m.availability='available' AND s.status IN ('ready','scanning','paused') AND (${clauses.join(' OR ')}) ORDER BY m.id`).all(...params).map(row=>({
      id:row.id,file:row.file,path:path.join(row.path,row.relative_path),sizeBytes:row.size_bytes,signature:row.signature,
      sha256:row.hash_status==='ready'?row.hash:'',hashStatus:row.hash_status,
    }));
  }
  function getModel(id) { ensureOpen(); const row = rawModel(id); return row ? modelDto(row) : null; }
  function listComponentRoots(){ensureOpen();return db.prepare('SELECT source_id AS sourceId,path,kind FROM component_roots').all().map(row=>({...row}));}
  function setComponentRoot(sourceId,folder,kind){
    ensureOpen();const source=requireSource(sourceId);
    if(typeof folder!=='string'||!path.isAbsolute(folder)||!inside(source.path,folder)||!COMPONENT_KINDS.some(([id])=>id===kind))throw error(400,'Choose a component kind and a folder within its registered source.');
    const normalized=path.resolve(folder);
    db.prepare('INSERT INTO component_roots VALUES(?,?,?,?) ON CONFLICT(path_key) DO UPDATE SET source_id=excluded.source_id,kind=excluded.kind').run(sourceId,normalized,keyPath(normalized),kind);
    // This additive classification does not open files or change identity hashes.
    for(const row of db.prepare('SELECT id,relative_path FROM models WHERE source_id=?').all(sourceId))if(inside(normalized,path.join(source.path,row.relative_path)))db.prepare('UPDATE models SET component_kind=? WHERE id=?').run(kind,row.id);
  }
  async function acceptVerifiedHash(proof){
    ensureOpen();
    if(!proof||typeof proof.path!=='string'||!path.isAbsolute(proof.path)||typeof proof.signature!=='string'||!/^[a-f0-9]{64}$/i.test(proof.sha256||''))return false;
    const source=db.prepare('SELECT * FROM sources').all().find(source=>inside(source.path,proof.path));
    if(!source||sourceWork.has(source.id)||source.status!=='ready')return false;
    const relative=path.relative(source.path,proof.path),relativeKey=process.platform==='win32'?relative.toLowerCase():relative;
    const row=db.prepare('SELECT * FROM models WHERE source_id=? AND relative_key=?').get(source.id,relativeKey);
    if(!row||row.availability!=='available'||row.signature!==proof.signature)return false;
    await validateRoot(source);const stat=await checkedPath(source,proof.path);await validateRoot(source);
    if(signature(stat)!==proof.signature||sourceWork.has(source.id))return false;
    const current=rawModel(row.id);if(!current||current.signature!==proof.signature)return false;
    if(current.hash_status==='ready'&&current.hash===proof.sha256.toLowerCase())return true;
    const hashes=[{algorithm:'SHA256',digest:proof.sha256.toUpperCase(),status:'ready',source:'verified-cache',error:''}];
    db.prepare("UPDATE models SET hash=?,hashes=?,hash_profile_version=?,hash_status='ready',hash_error='' WHERE id=? AND signature=?").run(proof.sha256.toLowerCase(),JSON.stringify(hashes),SHA256_PROFILE_VERSION,row.id,proof.signature);
    emit('hash-finished',source.id,{modelId:row.id,priority:'background'});return true;
  }
  async function waitForScan(id){await tasks.get('scan:'+id);return sourceDto(requireSource(id));}
  function isBackgroundWork(key){return typeof key==='string'&&key.startsWith('hash:')&&hashControls.get(key.slice(5))?.background===true;}
  function isSourceBusy(id,{includeBackground=false}={}) { const key=sourceWork.get(id);return Boolean(key)&&(includeBackground||!isBackgroundWork(key)); }
  function isForegroundBusy(){return foregroundRequests>0||[...sourceWork.values()].some(key=>!isBackgroundWork(key));}
  function canStartBackgroundHash(){return !closing&&!closed&&Date.now()>=backgroundNotBefore&&!isForegroundBusy()&&![...hashControls.values()].some(control=>control.background);}
  async function yieldBackgroundHashes(){
    backgroundNotBefore=Math.max(backgroundNotBefore,Date.now()+1000);foregroundRequests++;emit('foreground-requested',undefined);
    try{const pending=[];for(const [id,control]of hashControls)if(control.background){control.controller.abort();const task=tasks.get('hash:'+id);if(task)pending.push(task);}await Promise.allSettled(pending);}
    finally{foregroundRequests--;backgroundNotBefore=Math.max(backgroundNotBefore,Date.now()+1000);}
  }
  async function waitForHash(id){ensureOpen();const task=tasks.get('hash:'+id);if(task)await task;return getModel(id);}
  function acquireSourceLease(ids) {
    ensureOpen();const unique=[...new Set(ids)];for(const id of unique){requireSource(id);if(sourceWork.has(id))throw error(409,'Wait for this folder to finish its current operation.');}
    backgroundNotBefore=Math.max(backgroundNotBefore,Date.now()+1000);emit('foreground-requested',undefined);
    const key='action:'+randomUUID();for(const id of unique)sourceWork.set(id,key);
    return ()=>{for(const id of unique)if(sourceWork.get(id)===key){sourceWork.delete(id);emit('file-action',id);}};
  }
  function getFileActionModel(id) {ensureOpen();const row=rawModel(id);if(!row)throw error(404,'The model is not indexed.');return {model:modelDto(row),signature:row.signature};}
  function getDeletionAsset(id) {
    ensureOpen();const row=rawModel(id);if(!row)throw error(404,'The model is not indexed.');
    const source=requireSource(row.source_id),full=path.resolve(source.path,row.relative_path);
    if(!inside(source.path,full)||keyPath(full)===keyPath(source.path))throw error(409,'The recorded model path is outside its registered folder.');
    if(db.prepare('SELECT 1 FROM model_action_snapshots WHERE model_id=?').get(id))throw error(409,'Restore this quarantined model in Recovery before deleting it.');
    return {id,kind:'model',sourceId:row.source_id,path:full,name:row.file,signature:row.signature,root:source.path,rootIdentity:source.identity,availability:modelDto(row).availability};
  }
  async function acquireAssetLease(ids,{sourceIds=[]}={}) {
    const snapshots=[...new Set(ids)].map(getDeletionAsset);await yieldBackgroundHashes();const release=acquireSourceLease([...snapshots.map(a=>a.sourceId),...sourceIds]);
    try {
      for(const before of snapshots){
        const current=getDeletionAsset(before.id);if(current.path!==before.path||current.signature!==before.signature)throw error(409,'The model changed while preparing the file operation.');
        if(current.availability!=='available')throw error(409,'Verify the model folder before changing this file.');
        await validateRoot(requireSource(before.sourceId));deletionLeases.set(before.id,current);
      }
      for(const sourceId of sourceIds)await validateRoot(requireSource(sourceId));let released=false;
      return ()=>{if(released)return;released=true;for(const a of snapshots)deletionLeases.delete(a.id);release();};
    } catch(cause){for(const a of snapshots)deletionLeases.delete(a.id);release();throw cause;}
  }
  const acquireDeletionLease=id=>acquireAssetLease([id]);
  function getDeletionReceipt(operationId) {
    ensureOpen();const receipt=db.prepare('SELECT result FROM model_deletion_receipts WHERE operation_id=?').get(operationId);
    return receipt?safeJson(receipt.result,null):null;
  }
  async function commitDeletion({id,deleteMetadata,operationId}={}) {
    ensureOpen();if(typeof deleteMetadata!=='boolean'||typeof operationId!=='string'||!operationId||operationId.length>200)throw error(400,'Provide a deletion operation and metadata choice.');
    const receipt=db.prepare('SELECT * FROM model_deletion_receipts WHERE operation_id=?').get(operationId);
    if(receipt){if(receipt.model_id!==id||receipt.delete_metadata!==Number(deleteMetadata))throw error(409,'The deletion operation identity was reused.');return safeJson(receipt.result,null);}
    const lease=deletionLeases.get(id);if(!lease)throw error(409,'The model needs a deletion lease.');
    const current=getDeletionAsset(id),source=requireSource(current.sourceId);
    if(current.path!==lease.path||current.signature!==lease.signature)throw error(409,'The indexed model changed during deletion.');
    await validateRoot(source);
    let parent=source.path;
    for(const part of path.relative(source.path,path.dirname(current.path)).split(path.sep).filter(Boolean)){
      parent=path.join(parent,part);try{await checkedPath(source,parent,true);}catch(cause){if(cause.code==='ENOENT')break;throw error(409,'The deleted model location cannot be verified.');}
    }
    const absent=async()=>{try{await fs.lstat(current.path);}catch(cause){if(cause.code==='ENOENT')return;throw error(409,'The deleted model location cannot be verified.');}throw error(409,'The model file still exists or was replaced.');};
    await absent();await validateRoot(source);await absent();ensureOpen();
    const result={kind:'model',id,recordRemoved:deleteMetadata,availability:deleteMetadata?'removed':'missing'};
    db.exec('BEGIN IMMEDIATE');try{
      if(deleteMetadata)db.prepare('DELETE FROM models WHERE id=?').run(id);
      else db.prepare("UPDATE models SET availability='missing',preview_relative=NULL,preview_mime=NULL WHERE id=?").run(id);
      db.prepare('INSERT INTO model_deletion_receipts(operation_id,model_id,delete_metadata,result,signature) VALUES(?,?,?,?,?)').run(operationId,id,Number(deleteMetadata),JSON.stringify(result),current.signature);db.exec('COMMIT');
    }catch(cause){db.exec('ROLLBACK');throw cause;}
    hashEnrichments.delete(id);if(deleteMetadata)emit('model-record-removed',source.id,{modelId:id});
    return result;
  }
  function assertMoveDestination({sourceId,path:target,id}) {
    const s=requireSource(sourceId);if(!inside(s.path,target)||keyPath(s.path)===keyPath(target))throw error(409,'The destination is outside its registered model folder.');
    const relative=path.relative(s.path,target),relativeKey=process.platform==='win32'?relative.toLowerCase():relative;
    if(db.prepare('SELECT id FROM models WHERE source_id=? AND relative_key=? AND id<>?').get(sourceId,relativeKey,id))throw error(409,'The destination already has a saved model record. Choose another folder.');
  }
  function getFileActionReceipt(operationId) {ensureOpen();const row=db.prepare('SELECT * FROM model_action_commits WHERE operation_id=?').get(operationId);return row?{operationId:row.operation_id,modelId:row.model_id,action:row.action,committed:true,model:getModel(row.model_id)}:null;}
  function invalidateFileActionModel(id,message='A file operation needs recovery. Rescan after resolving the file.') {ensureOpen();db.prepare("UPDATE models SET availability='unverified',hash='',hashes='[]',hash_profile_version=0,hash_status='error',hash_error=? WHERE id=?").run(message,id);}
  async function commitFileAction({operationId,action,modelId,previousPath,path:nextPath,sourceId,signature:expectedSignature}) {
    ensureOpen();const committed=db.prepare('SELECT * FROM model_action_commits WHERE operation_id=?').get(operationId);
    if(committed){if(committed.model_id!==modelId||committed.action!==action)throw error(409,'The operation identity was reused.');return getModel(modelId);}
    const row=rawModel(modelId);if(!row)throw error(404,'The model is not indexed.');
    if(!String(sourceWork.get(row.source_id)||'').startsWith('action:'))throw error(409,'The source needs a file-operation lease.');
    if(previousPath&&keyPath(path.join(row.source_path,row.relative_path))!==keyPath(previousPath))throw error(409,'The indexed model location changed.');
    if(!['rename','move','quarantine','restore'].includes(action))throw error(400,'Unknown model file operation.');
    if(action==='quarantine'){
      db.exec('BEGIN IMMEDIATE');try{db.prepare('INSERT OR REPLACE INTO model_action_snapshots VALUES(?,?)').run(modelId,JSON.stringify(row));db.prepare("UPDATE models SET availability='missing',preview_relative=NULL,preview_mime=NULL WHERE id=?").run(modelId);db.prepare('INSERT INTO model_action_commits VALUES(?,?,?)').run(operationId,modelId,action);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}return getModel(modelId);
    }
    const source=requireSource(sourceId);if(!String(sourceWork.get(sourceId)||'').startsWith('action:'))throw error(409,'The destination needs a file-operation lease.');
    await validateRoot(source);const info=await checkedPath(source,nextPath);if(expectedSignature&&signature(info)!==expectedSignature)throw error(409,'The destination file changed before indexing.');
    const relative=path.relative(source.path,nextPath),relativeKey=process.platform==='win32'?relative.toLowerCase():relative;
    const collision=db.prepare('SELECT id FROM models WHERE source_id=? AND relative_key=? AND id<>?').get(sourceId,relativeKey,modelId);if(collision)throw error(409,'The destination is already indexed as another model.');
    const snapshot=action==='restore'?safeJson(db.prepare('SELECT data FROM model_action_snapshots WHERE model_id=?').get(modelId)?.data,row):row;
    const details=safeJson(snapshot.metadata_details,{}),classification=classifyModelFamily({group:snapshot.group_id,path:nextPath,sourceRoot:source.path,base:snapshot.base,metadata:safeJson(snapshot.metadata,{}),...details});
    const deps=await dependencies(source,nextPath),preview=deps.preview,extension=path.extname(nextPath).toLowerCase();
    db.exec('BEGIN IMMEDIATE');try{
      db.prepare(`UPDATE models SET source_id=?,relative_path=?,relative_key=?,name=?,file=?,folder=?,extension=?,size_bytes=?,modified_at=?,signature=?,availability='available',hash=?,hashes=?,hash_status=?,hash_profile_version=?,hash_error='',preview_relative=?,preview_mime=?,family=?,metadata_details=? WHERE id=?`).run(sourceId,relative,relativeKey,path.basename(nextPath,extension),path.basename(nextPath),path.dirname(relative)==='.'?'':path.dirname(relative),extension,Number(info.size),new Date(Number(info.mtimeMs)).toISOString(),signature(info),snapshot.hash,snapshot.hashes,snapshot.hash_status,snapshot.hash_profile_version,preview?.relative||null,preview?.mime||null,classification.family,JSON.stringify({...details,...classification}),modelId);
      db.prepare('UPDATE models SET dependency_signature=? WHERE id=?').run(deps.signature,modelId);db.prepare('INSERT INTO model_action_commits VALUES(?,?,?)').run(operationId,modelId,action);if(action==='restore')db.prepare('DELETE FROM model_action_snapshots WHERE model_id=?').run(modelId);db.exec('COMMIT');
    }catch(e){db.exec('ROLLBACK');throw e;}return getModel(modelId);
  }
  async function hashModel(id, {profile='full', priority='foreground', signal:externalSignal, onProgress} = {}) {
    ensureOpen();externalSignal?.throwIfAborted();
    if(!['sha256','full'].includes(profile)||!['foreground','background'].includes(priority))throw error(400,'Unknown hash profile or priority.');
    if(priority==='foreground'){await yieldBackgroundHashes();ensureOpen();externalSignal?.throwIfAborted();}
    else if(!canStartBackgroundHash())throw error(409,'Background hashing is waiting for foreground work to finish.');
    const row = rawModel(id); if (!row) throw error(404, 'The model is not indexed.');
    const source = requireSource(row.source_id),background=priority==='background';
    if (sourceWork.has(source.id)) throw error(409, 'This folder already has an active scan or hash.');
    if (source.status !== 'ready' || row.availability !== 'available') throw error(409, 'Scan this folder successfully before hashing the file.');
    const preserveSha=background&&row.hash_status==='ready'&&Boolean(row.hash);
    if(background&&profile==='full'&&!preserveSha)throw error(409,'Verify SHA-256 before starting background hash enrichment.');
    const required=profile==='sha256'?SHA256_PROFILE_VERSION:HASH_PROFILE_VERSION,full=path.join(source.path,row.relative_path);
    const controller=new AbortController(),signal=externalSignal?AbortSignal.any([externalSignal,controller.signal]):controller.signal;
    hashControls.set(id,{controller,background});
    if(background)hashEnrichments.set(id,{signature:row.signature,status:'running',completed:0,total:row.size_bytes});
    if(!preserveSha)db.prepare("UPDATE models SET hash_status='hashing', hash_error='' WHERE id=?").run(id);
    const progress=value=>{if(background)hashEnrichments.set(id,{signature:row.signature,status:'running',...value});onProgress?.(value);};
    const restore=()=>db.prepare('UPDATE models SET hash=?, hashes=?, hash_profile_version=?, hash_status=?, hash_error=?, availability=? WHERE id=?').run(row.hash,row.hashes,row.hash_profile_version,row.hash_status,row.hash_error,row.availability,id);
    track(`hash:${id}`, source.id, async () => {
      let handle;
      try {
        signal.throwIfAborted();await validateRoot(source);await checkedPath(source,full);
        handle=await fs.open(full,constants.O_RDONLY|(constants.O_NOFOLLOW||0));
        const before=await handle.stat({bigint:true});
        if(!before.isFile()||signature(before)!==row.signature)throw error(409,'The file changed before hashing. Scan the folder again.');
        if(row.hash_status==='ready'&&row.hash&&row.hash_profile_version>=required){
          const current=await checkedPath(source,full);await validateRoot(source);
          if(signature(current)!==signature(before))throw error(409,'The file changed. Scan the folder again.');
          await handle.close();handle=null;signal.throwIfAborted();
          restore();progress({completed:Number(before.size),total:Number(before.size)});hashEnrichments.delete(id);return;
        }
        const computed=await computeModelHashes(handle,{extension:row.extension,expectedSignature:row.signature,signal,onProgress:progress,total:Number(before.size),profile,priority});
        const after=await handle.stat({bigint:true}),current=await checkedPath(source,full);await validateRoot(source);
        if(signature(before)!==signature(after)||signature(after)!==signature(current)||BigInt(computed.bytesRead)!==before.size)throw error(409,'The file changed during hashing. Scan the folder again.');
        await handle.close();handle=null;signal.throwIfAborted();
        db.prepare("UPDATE models SET hash=?, hashes=?, hash_profile_version=?, hash_status='ready', hash_error='' WHERE id=?").run(computed.hashes.find(item=>item.algorithm==='SHA256').digest.toLowerCase(),JSON.stringify(computed.hashes),computed.profileVersion,id);
        hashEnrichments.delete(id);
      }catch(cause){
        await handle?.close().catch(()=>{});handle=null;
        const cancelled=signal.aborted&&(cause===signal.reason||cause.name==='AbortError');
        let unchanged=false;try{await validateRoot(source);unchanged=signature(await checkedPath(source,full))===row.signature;}catch{}
        if(unchanged&&(cancelled||preserveSha)){
          restore();
          if(cancelled)hashEnrichments.delete(id);
          else hashEnrichments.set(id,{signature:row.signature,status:'error',error:cause.message||String(cause)});
          return;
        }
        hashEnrichments.delete(id);
        db.prepare("UPDATE models SET availability='unverified', hash='', hashes='[]', hash_profile_version=0, hash_status='error', hash_error=? WHERE id=?").run(cause.message||String(cause),id);
      }
    });
    emit('hash-started',source.id,{modelId:id,priority});
    return modelDto(rawModel(id));
  }
  async function previewFile(id, {original=false}={}) {
    ensureOpen();
    const row = rawModel(id);
    if (!row || row.availability === 'missing' || (!row.preview_cache && !row.preview_relative)) return null;
    if (!original && row.preview_cache && /^[a-f0-9]{64}\.webp$/.test(row.preview_cache)) {
      let cachedHandle;
      try {
        const cachedPath=path.join(previewCacheDir,row.preview_cache),before=await fs.lstat(cachedPath,{bigint:true});
        if(before.isSymbolicLink()||!before.isFile()||keyPath(await fs.realpath(cachedPath))!==keyPath(cachedPath))throw error(409,'Invalid cached preview.');
        cachedHandle=await fs.open(cachedPath,constants.O_RDONLY|(constants.O_NOFOLLOW||0));
        if(signature(await cachedHandle.stat({bigint:true}))!==signature(before))throw error(409,'Cached preview changed.');
        return {path:cachedPath,mime:'image/webp',size:Number(before.size),handle:cachedHandle,cached:true,cacheKey:row.preview_cache};
      }catch{await cachedHandle?.close();}
    }
    if(!row.preview_relative)return null;
    const source = requireSource(row.source_id);
    let handle;
    try {
      await validateRoot(source);
      const full = path.join(source.path, row.preview_relative);
      const before = await checkedPath(source, full);
      handle = await fs.open(full, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
      const opened = await handle.stat({ bigint: true });
      if (!opened.isFile() || signature(before) !== signature(opened)) throw error(409, 'The preview changed while it was being opened.');
      const after = await checkedPath(source, full);
      await validateRoot(source);
      if (signature(after) !== signature(opened)) throw error(409, 'The preview changed while it was being opened.');
      return { path: full, mime: row.preview_mime, size: Number(opened.size), handle };
    } catch { await handle?.close(); return null; }
  }
  async function close() {
    if (closed) return;
    closing = true;clearTimeout(reconcileTimer);
    for(const control of scanControls.values())control.paused=true;
    for(const control of hashControls.values())if(control.background)control.controller.abort();
    await Promise.allSettled([...tasks.values()]);
    if (!closed) { subscribers.clear(); db.close(); closed = true; }
  }
  return { activitySources:()=>db.prepare('SELECT id,name,path,progress FROM sources').all().map(s=>({...s,progress:JSON.parse(s.progress||'null'),sourceKind:'models'})), listSources, addSource, setSourceAutoSync, subscribe, scanSource, pauseScan, cancelScan:pauseScan, resumeScan, reconcileSources, setSourceWatchState:(id,value)=>sourceWatches.set(id,typeof value==='object'&&value!==null?{enabled:Boolean(value.enabled),watching:Boolean(value.watching),status:value.status||'off',error:value.error||''}:{enabled:Boolean(value),watching:Boolean(value),status:value?'watching':'off',error:''}), removeSource, removeModelRecord, getDeletionAsset, acquireDeletionLease, acquireAssetLease, assertMoveDestination, commitDeletion, getDeletionReceipt, listModels, listResourceModels, listComponentRoots, setComponentRoot, acceptVerifiedHash, waitForScan, findModelsBySha256, findModelIdentityCandidates, attachCivitaiMetadata, attachProvenanceMetadata, getModel, hashModel, waitForHash, yieldBackgroundHashes, isForegroundBusy, canStartBackgroundHash, previewFile, isSourceBusy, acquireSourceLease, getFileActionModel, getFileActionReceipt, invalidateFileActionModel, commitFileAction, close };
}
