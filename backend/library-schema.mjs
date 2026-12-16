import path from 'node:path';
import { classifyModelFamily } from '../src/model-families.js';
import { classifyComponent } from './component-kinds.mjs';
import { classifyVoiceModelFile } from './voice-model-catalog.mjs';

const parseJson = (value, fallback) => {
  try { return JSON.parse(value); }
  catch { return fallback; }
};

function tableColumns(db, table) {
  return new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(column => column.name));
}

function migrateModelColumns(db, columns) {
  const deletionColumns = tableColumns(db, 'model_deletion_receipts');
  if (!deletionColumns.has('signature')) {
    db.exec("ALTER TABLE model_deletion_receipts ADD COLUMN signature TEXT NOT NULL DEFAULT ''");
  }
  db.exec('CREATE INDEX IF NOT EXISTS model_deletion_retained_revision ON model_deletion_receipts(model_id,signature,delete_metadata)');

  if (!columns.has('metadata_details')) db.exec("ALTER TABLE models ADD COLUMN metadata_details TEXT NOT NULL DEFAULT '{}'");
  if (!columns.has('hashes')) db.exec("ALTER TABLE models ADD COLUMN hashes TEXT NOT NULL DEFAULT '[]'");
  if (!columns.has('hash_profile_version')) db.exec('ALTER TABLE models ADD COLUMN hash_profile_version INTEGER NOT NULL DEFAULT 0');
  if (!columns.has('dependency_signature')) db.exec("ALTER TABLE models ADD COLUMN dependency_signature TEXT NOT NULL DEFAULT ''");
  if (!columns.has('metadata_revision')) db.exec('ALTER TABLE models ADD COLUMN metadata_revision INTEGER NOT NULL DEFAULT 0');
  if (!columns.has('preview_cache')) db.exec("ALTER TABLE models ADD COLUMN preview_cache TEXT NOT NULL DEFAULT ''");

  if (!columns.has('component_kind')) {
    db.exec("ALTER TABLE models ADD COLUMN component_kind TEXT NOT NULL DEFAULT ''");
    const write = db.prepare('UPDATE models SET component_kind=? WHERE id=?');
    const rows = db.prepare('SELECT m.id,m.kind,m.group_id,m.relative_path,s.path FROM models m JOIN sources s ON s.id=m.source_id').all();
    for (const row of rows) {
      const kind = classifyComponent({ kind: row.kind, group: row.group_id, path: path.join(row.path, row.relative_path) });
      write.run(kind, row.id);
    }
  }
  db.exec('CREATE INDEX IF NOT EXISTS models_component_kind ON models(component_kind); CREATE TABLE IF NOT EXISTS component_roots(source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,path TEXT NOT NULL,path_key TEXT NOT NULL UNIQUE,kind TEXT NOT NULL);');
}

function migrateSourceColumns(db) {
  const columns = tableColumns(db, 'sources');
  if (!columns.has('progress')) db.exec('ALTER TABLE sources ADD COLUMN progress TEXT');
  if (!columns.has('user_paused')) db.exec('ALTER TABLE sources ADD COLUMN user_paused INTEGER NOT NULL DEFAULT 0');
  if (!columns.has('civitai_auto')) db.exec('ALTER TABLE sources ADD COLUMN civitai_auto INTEGER NOT NULL DEFAULT 0');
  if (!columns.has('excluded')) db.exec("ALTER TABLE sources ADD COLUMN excluded TEXT NOT NULL DEFAULT '[]'");

  const interrupted = db.prepare("SELECT id,progress FROM sources WHERE status='paused' AND progress IS NOT NULL").all();
  const write = db.prepare('UPDATE sources SET progress=? WHERE id=?');
  for (const row of interrupted) {
    const progress = parseJson(row.progress, null);
    if (progress?.status === 'running') {
      write.run(JSON.stringify({ ...progress, status: 'paused', updatedAt: new Date().toISOString() }), row.id);
    }
  }
}

function classificationFor(row, detail) {
  return classifyModelFamily({
    group: row.group_id,
    path: path.join(row.source_path, row.relative_path),
    sourceRoot: row.source_path,
    base: row.base,
    metadata: parseJson(row.metadata, {}),
    ...detail,
  });
}

function classifiedDetails(detail, classification) {
  return JSON.stringify({
    ...detail,
    familySource: classification.familySource,
    familyEvidence: classification.familyEvidence,
  });
}

function migrateModelFamilies(db, columns) {
  if (!columns.has('family')) {
    db.exec("ALTER TABLE models ADD COLUMN family TEXT NOT NULL DEFAULT 'OTHER'");
    // Backfill only indexed paths and cached metadata. No original assets are opened.
    const write = db.prepare('UPDATE models SET family=?, metadata_details=? WHERE id=?');
    const rows = db.prepare('SELECT m.*, s.path AS source_path FROM models m JOIN sources s ON s.id=m.source_id').all();
    for (const row of rows) {
      const detail = parseJson(row.metadata_details, {});
      const classification = classificationFor(row, detail);
      write.run(classification.family, classifiedDetails(detail, classification), row.id);
    }
  }
  db.exec('CREATE INDEX IF NOT EXISTS models_family ON models(group_id, family)');
  db.exec('CREATE TABLE IF NOT EXISTS library_migrations(name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');

  const migration = 'qwen-image-21-family-v1';
  if (db.prepare('SELECT 1 FROM library_migrations WHERE name=?').get(migration)) return;
  // New family vocabulary must also reach cached assets without overriding
  // explicit classifications or folder priority.
  const write = db.prepare('UPDATE models SET family=?, metadata_details=? WHERE id=?');
  const rows = db.prepare("SELECT m.*,s.path AS source_path FROM models m JOIN sources s ON s.id=m.source_id WHERE m.family IN ('QWEN','OTHER') AND m.group_id IN ('diffusion','loras')").all();
  for (const row of rows) {
    const detail = parseJson(row.metadata_details, {});
    if (['manual', 'user'].includes(detail.familySource)) continue;
    const classification = classificationFor(row, detail);
    if (classification.family === 'QWEN21') write.run('QWEN21', classifiedDetails(detail, classification), row.id);
  }
  db.prepare('INSERT INTO library_migrations(name,applied_at) VALUES(?,?)').run(migration, new Date().toISOString());
}

function migrateFlux3KleinFamilies(db) {
  const migration = 'flux3-klein-family-v1';
  if (db.prepare('SELECT 1 FROM library_migrations WHERE name=?').get(migration)) return;
  const write = db.prepare('UPDATE models SET family=?, metadata_details=? WHERE id=?');
  // Refine only the former shared Klein bucket using retained exact metadata.
  // The classifier reads no assets; filenames and a generic Flux.3 label do
  // not establish Klein identity. Original paths and file identities stay put.
  const rows = db.prepare("SELECT m.*,s.path AS source_path FROM models m JOIN sources s ON s.id=m.source_id WHERE m.family IN ('F2K','OTHER') AND m.group_id IN ('diffusion','loras')").all();
  for (const row of rows) {
    const detail = parseJson(row.metadata_details, {});
    if (['manual', 'user'].includes(detail.familySource)) continue;
    const classification = classificationFor(row, detail);
    if (classification.family === 'F3K' && ['metadata', 'tensor'].includes(classification.familySource)) {
      write.run('F3K', classifiedDetails(detail, classification), row.id);
    }
  }
  db.prepare('INSERT INTO library_migrations(name,applied_at) VALUES(?,?)').run(migration, new Date().toISOString());
}

function migrateModelPatchComponents(db) {
  const migration = 'model-patch-components-v1';
  if (db.prepare('SELECT 1 FROM library_migrations WHERE name=?').get(migration)) return;
  const roots = db.prepare('SELECT source_id,path,kind FROM component_roots ORDER BY length(path) DESC').all();
  const normalize = value => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
  const inside = (root, file) => {
    const relative = path.relative(normalize(root), normalize(file));
    return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
  };
  const rows = db.prepare(`SELECT m.id,m.source_id,m.kind,m.group_id,m.relative_path,m.component_kind,s.path AS source_path
    FROM models m JOIN sources s ON s.id=m.source_id WHERE m.group_id NOT IN ('checkpoints','diffusion','loras')`).all();
  const write = db.prepare('UPDATE models SET component_kind=? WHERE id=?');
  // Upgrade cached classification only. Sources, file revisions, hashes,
  // previews and provenance remain intact, and no original assets are opened.
  for (const row of rows) {
    const filename = path.join(row.source_path, row.relative_path);
    const classified = classifyComponent({ kind: row.kind, group: row.group_id, path: filename });
    if (classified !== 'model-patch') continue;
    const override = roots.find(root => root.source_id === row.source_id && inside(root.path, filename));
    const kind = override?.kind || classified;
    if (kind !== row.component_kind) write.run(kind, row.id);
  }
  db.prepare('INSERT INTO library_migrations(name,applied_at) VALUES(?,?)').run(migration, new Date().toISOString());
}

function migrateVoiceModelPackages(db, columns) {
  const fields = { domain: 'visual', voice_model_id: '', voice_bundle_id: '', voice_package_path: '', voice_relative_path: '', voice_file_role: '' };
  for (const [field, fallback] of Object.entries(fields)) if (!columns.has(field)) db.exec(`ALTER TABLE models ADD COLUMN ${field} TEXT NOT NULL DEFAULT '${fallback}'`);
  db.exec('CREATE INDEX IF NOT EXISTS models_domain ON models(domain,source_id)');
  db.exec('CREATE TABLE IF NOT EXISTS voice_package_roots(source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,path TEXT NOT NULL,path_key TEXT NOT NULL,model_id TEXT NOT NULL,PRIMARY KEY(source_id,path_key))');
  const migration = 'voice-model-packages-v1';
  if (db.prepare('SELECT 1 FROM library_migrations WHERE name=?').get(migration)) return;
  const write = db.prepare('UPDATE models SET domain=?,voice_model_id=?,voice_bundle_id=?,voice_package_path=?,voice_relative_path=?,voice_file_role=?,component_kind=? WHERE id=?');
  // Classify cached paths without changing file identity, hashes or metadata.
  for (const row of db.prepare('SELECT m.id,m.relative_path,m.component_kind,s.path AS source_path FROM models m JOIN sources s ON s.id=m.source_id').all()) {
    const voice = classifyVoiceModelFile(path.join(row.source_path, row.relative_path));
    write.run(voice ? 'voice' : 'visual', voice?.modelId || '', voice?.bundleId || '', voice?.packagePath || '', voice?.relativePath || '', voice?.role || '', voice ? '' : row.component_kind, row.id);
  }
  db.prepare('INSERT INTO library_migrations(name,applied_at) VALUES(?,?)').run(migration, new Date().toISOString());
}

// The owner opens/closes the connection. Existing table definitions, migration
// identities and interrupted-work recovery remain unchanged by this extraction.
export function initializeLibrarySchema(db) {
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
    CREATE INDEX IF NOT EXISTS models_file_name ON models(file COLLATE NOCASE);
    CREATE INDEX IF NOT EXISTS models_group ON models(group_id);
    CREATE TABLE IF NOT EXISTS model_action_commits(operation_id TEXT PRIMARY KEY, model_id TEXT NOT NULL, action TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS model_action_snapshots(model_id TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS model_deletion_receipts(operation_id TEXT PRIMARY KEY, model_id TEXT NOT NULL, delete_metadata INTEGER NOT NULL, result TEXT NOT NULL, signature TEXT NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS model_role_evidence(sha256 TEXT NOT NULL,evidence_key TEXT NOT NULL,data TEXT NOT NULL,verified_signature TEXT NOT NULL,verified_at TEXT NOT NULL,PRIMARY KEY(sha256,evidence_key));
    UPDATE sources SET status = 'paused', error = 'The previous scan was interrupted. It will continue in the background.', scan = NULL WHERE status = 'scanning';
    UPDATE sources SET status = 'error', error = 'A previous file hash was interrupted. Scan this folder again.', scan = NULL
      WHERE id IN (SELECT source_id FROM models WHERE hash_status = 'hashing');
    UPDATE models SET hash_status = 'error', hash = '', hash_error = 'The previous hash was interrupted.', availability = 'unverified' WHERE hash_status = 'hashing';
  `);
  const columns = tableColumns(db, 'models');
  db.exec('BEGIN');
  try {
    migrateModelColumns(db, columns);
    migrateSourceColumns(db);
    migrateModelFamilies(db, columns);
    migrateFlux3KleinFamilies(db);
    migrateModelPatchComponents(db);
    migrateVoiceModelPackages(db, columns);
    db.exec("UPDATE models SET hash_profile_version=1 WHERE hash_status='ready' AND hash<>'' AND hash_profile_version=0");
    db.exec("UPDATE models SET hashes='[]', hash_profile_version=0 WHERE hash_status='error' AND hash_error='The previous hash was interrupted.'");
    db.exec('PRAGMA user_version=5');
    db.exec('COMMIT');
  } catch (cause) {
    db.exec('ROLLBACK');
    throw cause;
  }
}
