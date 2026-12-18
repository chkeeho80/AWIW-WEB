import { createHash } from 'node:crypto';
import { referenceHash } from './resource-evidence.mjs';
import { GALLERY_SEARCH_REVISION, normalizeSearch } from './gallery-search.mjs';
import { galleryMetadataRevisionSql, generationModelReferences } from './gallery-metadata.mjs';
import { filterGenerationModelRelations } from './gallery-model-relations.mjs';
import { galleryMediaTypeSql } from './gallery-media-types.mjs';
import { initializeGalleryProductionLinks } from './gallery-production-links.mjs';
import { galleryLibraryScope } from './gallery-library-scope.mjs';
import { initializeGalleryOrigins } from './gallery-origins.mjs';
import { initializeGalleryCharacterScope } from './gallery-character-links.mjs';

// Resolver improvements must also reach existing documents. Rebuild only this
// derived projection from compact search references, never the source metadata.
export const GALLERY_RELATIONS_REVISION = 6;
const parse = (value, fallback = null) => { try { return JSON.parse(value) ?? fallback; } catch { return fallback; } };
const stable = value => Array.isArray(value) ? value.map(stable) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])])) : value;
const digest = value => createHash('sha256').update(JSON.stringify(stable(value))).digest('hex');
const base = value => normalizeSearch(String(value || '').replaceAll('\\', '/').split('/').at(-1));
const stem = value => base(value).replace(/\.[^.]+$/, '');
const rank = { exact: 0, resource: 1, candidate: 2 };
const metadataCurrent = `i.metadata_signature=i.signature AND i.metadata_revision=${galleryMetadataRevisionSql('i.')}`;
const enqueue = `INSERT INTO gallery_relation_queue(image_id) VALUES(?) ON CONFLICT(image_id) DO UPDATE SET state='pending',error='',generation=generation+1`;

// Compare against the same model snapshot used to publish the relations.
// A file may have changed since the last gallery catalog refresh.
export function galleryModelCheck(db) {
  const fetch=db.prepare('SELECT evidence FROM gallery_relation_catalog WHERE id=?');
  return (model,{provider}={})=>{
    const previous=parse(fetch.get(model.id)?.evidence);
    const current=!!previous && previous.id===model.id && previous.availability==='available' &&
      previous.path===model.path && previous.sizeBytes===model.sizeBytes &&
      previous.modifiedAt===model.modifiedAt && previous.kind===model.kind &&
      previous.hashStatus===model.hashStatus && previous.hash===model.hash;
    if (!current || !provider) return current;
    // A Civitai version may ship several files. Require this file's current
    // local digest and the cached version file to agree before folding aliases.
    const link=previous.provider,sha=referenceHash('SHA256',model.hash)?.digest;
    if (model.hashStatus!=='ready' || !sha || link?.algorithm!=='SHA256' ||
        referenceHash('SHA256',link.digest)?.digest!==sha ||
        !['modelId','versionId','fileId'].every(k=>String(link[k])===String(provider[k]))) return false;
    const key='civitai:'+provider.versionId,version=parse(fetch.get(key)?.evidence);
    if (version?.id!==key || String(version.modelId)!==String(provider.modelId) ||
        String(version.versionId)!==String(provider.versionId) || !Array.isArray(version.files)) return false;
    const files=version.files.filter(f=>String(f?.id)===String(provider.fileId));
    return files.length===1 && referenceHash('SHA256',files[0].hashes?.SHA256)?.digest===sha;
  };
}

// This projection owns no files and performs no network requests. The caller
// schedules short batches after metadata/search publication and catalog changes.
export function createGalleryRelationsIndex(db, { resolveResources, prepareReferences = (_row,references) => references, decorateRelations = relations => relations } = {}) {
  if (typeof resolveResources !== 'function') throw new TypeError('A local resource resolver is required.');
  initializeGalleryProductionLinks(db);
  initializeGalleryCharacterScope(db);
  initializeGalleryOrigins(db);
  db.exec(`
    CREATE TABLE IF NOT EXISTS gallery_relation_documents(image_id TEXT PRIMARY KEY REFERENCES images(id) ON DELETE CASCADE,signature TEXT NOT NULL,metadata_revision INTEGER NOT NULL,revision INTEGER NOT NULL,relations TEXT NOT NULL,catalog_revision INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS gallery_model_relations(image_id TEXT NOT NULL REFERENCES images(id) ON DELETE CASCADE,model_id TEXT NOT NULL,confidence TEXT NOT NULL,basis TEXT NOT NULL,rank INTEGER NOT NULL,PRIMARY KEY(image_id,model_id));
    CREATE INDEX IF NOT EXISTS gallery_relations_model ON gallery_model_relations(model_id,rank,image_id);
    CREATE TABLE IF NOT EXISTS gallery_relation_queue(image_id TEXT PRIMARY KEY REFERENCES images(id) ON DELETE CASCADE,state TEXT NOT NULL DEFAULT 'pending',error TEXT NOT NULL DEFAULT '',generation INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX IF NOT EXISTS gallery_relations_pending ON gallery_relation_queue(state,image_id);
    CREATE INDEX IF NOT EXISTS gallery_relation_document_readiness ON gallery_relation_documents(image_id,revision,signature,metadata_revision);
    CREATE INDEX IF NOT EXISTS gallery_relation_queue_readiness ON gallery_relation_queue(image_id,state);
    CREATE INDEX IF NOT EXISTS gallery_relation_image_readiness ON images(source_id,id,signature,metadata_revision);
    CREATE INDEX IF NOT EXISTS gallery_relation_media_readiness ON images(source_id,format,id,signature,metadata_revision);
    -- Readiness checks must not traverse large metadata overflow records.
    CREATE INDEX IF NOT EXISTS images_relation_readiness ON images(id,source_id,format,availability,signature,metadata_signature,metadata_revision);
    CREATE TABLE IF NOT EXISTS gallery_relation_state(id INTEGER PRIMARY KEY CHECK(id=1),cursor INTEGER NOT NULL DEFAULT 0,complete INTEGER NOT NULL DEFAULT 0,revision INTEGER NOT NULL DEFAULT 0,catalog_revision INTEGER NOT NULL DEFAULT 0);
    INSERT OR IGNORE INTO gallery_relation_state(id) VALUES(1);
    CREATE TABLE IF NOT EXISTS gallery_relation_catalog(id TEXT PRIMARY KEY,fingerprint TEXT NOT NULL,evidence TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS gallery_relation_reference_model ON gallery_search_references(model_id,image_id);
    CREATE INDEX IF NOT EXISTS gallery_relation_reference_file ON gallery_search_references(file_id,image_id);
    CREATE INDEX IF NOT EXISTS gallery_relation_unknown_provider ON gallery_search_references(image_id) WHERE provider=1 AND version_id='' AND model_id='' AND file_id='';
    CREATE TRIGGER IF NOT EXISTS gallery_relations_image_insert AFTER INSERT ON images BEGIN
      INSERT OR IGNORE INTO gallery_relation_queue(image_id) VALUES(new.id);
    END;
    CREATE TRIGGER IF NOT EXISTS gallery_relations_image_update AFTER UPDATE OF metadata,metadata_revision,metadata_signature,signature,availability ON images
      WHEN old.metadata IS NOT new.metadata OR old.metadata_revision IS NOT new.metadata_revision OR old.metadata_signature IS NOT new.metadata_signature OR old.signature IS NOT new.signature OR old.availability IS NOT new.availability BEGIN
      INSERT INTO gallery_relation_queue(image_id) VALUES(new.id) ON CONFLICT(image_id) DO UPDATE SET state='pending',error='',generation=generation+1;
    END;
    CREATE TRIGGER IF NOT EXISTS gallery_relations_search_insert AFTER INSERT ON gallery_search_docs BEGIN
      INSERT INTO gallery_relation_queue(image_id) VALUES(new.image_id) ON CONFLICT(image_id) DO UPDATE SET state='pending',error='',generation=generation+1;
    END;
    CREATE TRIGGER IF NOT EXISTS gallery_relations_search_update AFTER UPDATE OF references_json,revision ON gallery_search_docs WHEN old.references_json IS NOT new.references_json OR old.revision IS NOT new.revision BEGIN
      INSERT INTO gallery_relation_queue(image_id) VALUES(new.image_id) ON CONFLICT(image_id) DO UPDATE SET state='pending',error='',generation=generation+1;
    END;
    CREATE TRIGGER IF NOT EXISTS gallery_relations_search_failed AFTER UPDATE OF state ON gallery_search_queue WHEN new.state='failed' AND old.state IS NOT new.state BEGIN
      INSERT INTO gallery_relation_queue(image_id) VALUES(new.image_id) ON CONFLICT(image_id) DO UPDATE SET state='pending',error='',generation=generation+1;
    END;
    CREATE TRIGGER IF NOT EXISTS gallery_relations_search_finished AFTER DELETE ON gallery_search_queue BEGIN
      INSERT INTO gallery_relation_queue(image_id) SELECT old.image_id WHERE EXISTS(SELECT 1 FROM images WHERE id=old.image_id)
      ON CONFLICT(image_id) DO UPDATE SET state='pending',error='',generation=generation+1;
    END;
  `);
  const hasPreparation = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='preparation'").get();
  const hasModelLinks = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='gallery_model_links'").get();
  if(hasModelLinks)db.exec(`
    CREATE TRIGGER IF NOT EXISTS gallery_relations_link_insert AFTER INSERT ON gallery_model_links BEGIN
      INSERT INTO gallery_relation_queue(image_id) VALUES(new.image_id) ON CONFLICT(image_id) DO UPDATE SET state='pending',error='',generation=generation+1;
    END;
    CREATE TRIGGER IF NOT EXISTS gallery_relations_link_update AFTER UPDATE ON gallery_model_links BEGIN
      INSERT INTO gallery_relation_queue(image_id) VALUES(new.image_id) ON CONFLICT(image_id) DO UPDATE SET state='pending',error='',generation=generation+1;
    END;
    CREATE TRIGGER IF NOT EXISTS gallery_relations_link_delete AFTER DELETE ON gallery_model_links BEGIN
      INSERT INTO gallery_relation_queue(image_id) SELECT old.image_id WHERE EXISTS(SELECT 1 FROM images WHERE id=old.image_id)
      ON CONFLICT(image_id) DO UPDATE SET state='pending',error='',generation=generation+1;
    END;`);
  const preparationJoin = hasPreparation ? 'LEFT JOIN preparation p ON p.image_id=i.id AND p.signature=i.signature' : '';
  const terminalDependency = hasPreparation ? "p.metadata_state IN ('failed','skipped')" : '0';
  if (hasPreparation) db.exec(`CREATE TRIGGER IF NOT EXISTS gallery_relations_preparation_update AFTER UPDATE OF metadata_state,signature ON preparation
    WHEN old.metadata_state IS NOT new.metadata_state OR old.signature IS NOT new.signature BEGIN
    INSERT INTO gallery_relation_queue(image_id) VALUES(new.image_id) ON CONFLICT(image_id) DO UPDATE SET state='pending',error='',generation=generation+1;
  END;`);
  db.prepare('UPDATE gallery_relation_state SET cursor=0,complete=0,revision=? WHERE revision<>?').run(GALLERY_RELATIONS_REVISION, GALLERY_RELATIONS_REVISION);
  let models = [], catalogReady = false, epoch = 0, stepping = false;
  const memo = new Map();
  const queue = db.prepare(enqueue);

  // A catalog notification can arrive while a batch is awaiting resolution.
  // Reject that batch immediately, even if rebuilding the catalog must wait.
  function invalidateCatalog() {
    if (!catalogReady) return;
    catalogReady=false;
    epoch++;
    memo.clear();
  }

  function invalidateImage(id) {
    if (db.prepare('SELECT 1 FROM images WHERE id=?').get(id)) queue.run(id);
  }

  function invalidateReferences(references) {
    const names=[...new Set(references.map(reference=>base(reference?.name)).filter(Boolean))];
    if(!names.length)return 0;
    epoch++;memo.clear();
    const rows=db.prepare(`SELECT DISTINCT image_id FROM gallery_search_references WHERE name IN (${names.map(()=>'?')}) OR name_stem IN (${names.map(()=>'?')})`).all(...names,...names.map(stem));
    for(const row of rows)queue.run(row.image_id);
    return rows.length;
  }

  function catalogRecord(value, provider = false) {
    const evidence = provider ? {
      id: `civitai:${value.id ?? value.versionId}`, name: value.modelName || value.name || '',
      kind: value.type || value.kind || '', modelId: value.modelId, versionId: value.id ?? value.versionId,
      baseModel: value.baseModel || '', files: value.files || [], evidence: value.evidence || value.fingerprint || '',
    } : {
      id: value.id, file: value.file, name: value.name, kind: value.kind,
      availability: value.availability, hashStatus: value.hashStatus, hash: value.hash,
      hashes: value.hashes || [], provider: value.provider || null,
      signature: value.signature || value.revision || '', evidence: value.evidence || value.fingerprint || '',
      path: value.path, sizeBytes: value.sizeBytes ?? value.size, modifiedAt: value.modifiedAt ?? value.modified,
    };
    return { id: evidence.id, fingerprint: digest(evidence), evidence };
  }

  function affected(record,linkedVersionsByHash) {
    const e = record.evidence, names = [...new Set([e.file, e.name, ...(e.files||[]).map(file=>file.name)].filter(Boolean).map(base))], hashes = new Set();
    const addHash = value => {
      if (typeof value !== 'string' || !value.trim()) return;
      const hash = normalizeSearch(value.trim()); hashes.add(hash);
      if (hash.length === 64) { hashes.add(hash.slice(0, 10)); hashes.add(hash.slice(0, 12)); }
    };
    addHash(e.hash); addHash(e.provider?.digest);
    for (const h of e.hashes || []) addHash(h.digest || h.hash);
    for (const file of e.files || []) for (const h of Object.values(file.hashes || {})) addHash(h);
    const parts = ['SELECT image_id FROM gallery_model_relations WHERE model_id=?'], args = [e.id];
    if (names.length) {
      parts.push(`SELECT image_id FROM gallery_search_references WHERE name IN (${names.map(() => '?')}) OR name_stem IN (${names.map(() => '?')})`);
      args.push(...names, ...names.map(stem));
    }
    if (hashes.size) { parts.push(`SELECT image_id FROM gallery_search_hashes WHERE hash IN (${[...hashes].map(() => '?')})`); args.push(...hashes); }
    // A newly downloaded local model may have no provider match yet. The
    // user's saved version/file selection can still identify it by cached hash.
    const linkedVersions=hasModelLinks?[...new Set([...hashes].flatMap(hash=>linkedVersionsByHash.get(hash)||[]))]:[];
    if(linkedVersions.length){parts.push(`SELECT image_id FROM gallery_model_links WHERE version_id IN (${linkedVersions.map(()=>'?')})`);args.push(...linkedVersions);}
    for (const [field, column] of [['modelId', 'model_id'], ['versionId', 'version_id'], ['fileId', 'file_id']]) {
      const ids = [...new Set([e[field], e.provider?.[field], ...(field === 'fileId' ? (e.files || []).map(f => f.id) : [])].filter(Boolean).map(String))];
      if (ids.length) { parts.push(`SELECT image_id FROM gallery_search_references WHERE ${column} IN (${ids.map(() => '?')})`); args.push(...ids); }
      if (hasModelLinks && ids.length) { parts.push(`SELECT image_id FROM gallery_model_links WHERE ${column} IN (${ids.map(() => '?')})`); args.push(...ids); }
    }
    return { sql: parts.join(' UNION '), args };
  }

  function updateCatalog({ models: nextModels = [], versions = [] } = {}) {
    models = nextModels; catalogReady = true;
    const current = new Map(db.prepare('SELECT * FROM gallery_relation_catalog').all().map(row => [row.id, row]));
    const next = new Map([...nextModels.map(v => catalogRecord(v)), ...versions.map(v => catalogRecord(v, true))].map(row => [row.id, row]));
    const changed = [];
    for (const [id, row] of current) if (next.get(id)?.fingerprint !== row.fingerprint) changed.push({ id, evidence: parse(row.evidence, {}) });
    for (const [id, row] of next) if (current.get(id)?.fingerprint !== row.fingerprint) changed.push(row);
    if (!changed.length) return { changed: 0, queued: 0 };
    const linkedVersionsByHash=new Map();
    if(hasModelLinks)for(const record of [...current.values(),...next.values()]){
      const evidence=typeof record.evidence==='string'?parse(record.evidence,{}):record.evidence;
      if(!String(evidence.id).startsWith('civitai:'))continue;
      for(const file of evidence.files||[])for(const hash of Object.values(file.hashes||{})){
        const key=normalizeSearch(String(hash)),ids=linkedVersionsByHash.get(key)||[];
        ids.push(evidence.versionId);linkedVersionsByHash.set(key,ids);
      }
    }
    epoch++; memo.clear(); let queued = 0;
    // First installation and resolver upgrades already schedule every old
    // document through paged backfill. Before the first current document exists,
    // avoid walking the same references once for every changed catalog model.
    const initialCatalog = !current.size && !db.prepare('SELECT 1 FROM gallery_relation_documents LIMIT 1').get();
    const rebuildingRevision = !db.prepare('SELECT complete FROM gallery_relation_state WHERE id=1').get().complete
      && !db.prepare('SELECT 1 FROM gallery_relation_documents WHERE revision=? LIMIT 1').get(GALLERY_RELATIONS_REVISION);
    const deferAffected = initialCatalog || rebuildingRevision;
    db.exec('SAVEPOINT gallery_relation_catalog_update');
    try {
      for (const record of deferAffected ? [] : changed) {
        const candidate = affected(record,linkedVersionsByHash);
        const result = db.prepare(`INSERT INTO gallery_relation_queue(image_id) SELECT image_id FROM (${candidate.sql}) WHERE 1 ON CONFLICT(image_id) DO UPDATE SET state='pending',error='',generation=generation+1`).run(...candidate.args);
        queued += Number(result.changes);
      }
      if (deferAffected) db.exec('UPDATE gallery_relation_state SET cursor=0,complete=0 WHERE id=1');
      else {
        // URL-only references predate structured URL projection. Invalidate this
        // small subset once per catalog publication through its partial index;
        // file_id='' otherwise causes SQLite to walk most reference rows.
        queued += Number(db.prepare(`INSERT INTO gallery_relation_queue(image_id)
          SELECT DISTINCT image_id FROM gallery_search_references INDEXED BY gallery_relation_unknown_provider WHERE provider=1 AND version_id='' AND model_id='' AND file_id=''
          ON CONFLICT(image_id) DO UPDATE SET state='pending',error='',generation=generation+1`).run().changes);
      }
      for (const [id] of current) if (!next.has(id)) db.prepare('DELETE FROM gallery_relation_catalog WHERE id=?').run(id);
      const write = db.prepare('INSERT INTO gallery_relation_catalog(id,fingerprint,evidence) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET fingerprint=excluded.fingerprint,evidence=excluded.evidence');
      for (const [id, record] of next) if (current.get(id)?.fingerprint !== record.fingerprint) write.run(id, record.fingerprint, JSON.stringify(record.evidence));
      db.exec('UPDATE gallery_relation_state SET catalog_revision=catalog_revision+1 WHERE id=1; RELEASE gallery_relation_catalog_update');
    } catch (error) { db.exec('ROLLBACK TO gallery_relation_catalog_update; RELEASE gallery_relation_catalog_update'); throw error; }
    return { changed: new Set(changed.map(row => row.id)).size, queued };
  }

  function backfill() {
    const state = db.prepare('SELECT cursor,complete FROM gallery_relation_state WHERE id=1').get();
    if (state.complete) return false;
    const rows = db.prepare('SELECT rowid,id FROM images WHERE rowid>? ORDER BY rowid LIMIT 64').all(state.cursor);
    db.exec('SAVEPOINT gallery_relation_backfill');
    try {
      const add = db.prepare('INSERT OR IGNORE INTO gallery_relation_queue(image_id) SELECT ? WHERE NOT EXISTS(SELECT 1 FROM gallery_relation_documents WHERE image_id=? AND revision=?)');
      for (const row of rows) add.run(row.id, row.id, GALLERY_RELATIONS_REVISION);
      db.prepare('UPDATE gallery_relation_state SET cursor=?,complete=? WHERE id=1').run(rows.at(-1)?.rowid || state.cursor, rows.length < 64 ? 1 : 0);
      db.exec('RELEASE gallery_relation_backfill');
    } catch (error) { db.exec('ROLLBACK TO gallery_relation_backfill; RELEASE gallery_relation_backfill'); throw error; }
    return rows.length > 0;
  }

  async function step({ includePaused = false, maxItems = 8, timeBudgetMs = 12 } = {}) {
    if (stepping || !catalogReady) return { more: false, processed: 0, sources: [] };
    stepping = true;
    try {
      const backfilled = backfill(), started = performance.now(), sources = new Set(); let processed = 0, invalidated = false;
      const rows = db.prepare(`SELECT q.image_id,q.generation,i.source_id,i.signature,i.metadata_revision,i.availability,d.references_json,(${metadataCurrent}) AS metadata_current,
        (d.revision=${GALLERY_SEARCH_REVISION} AND sq.image_id IS NULL) AS search_ready
        FROM gallery_relation_queue q JOIN images i INDEXED BY images_relation_readiness ON i.id=q.image_id JOIN sources s ON s.id=i.source_id
        LEFT JOIN gallery_search_docs d ON d.image_id=i.id LEFT JOIN gallery_search_queue sq ON sq.image_id=i.id ${preparationJoin}
        WHERE q.state='pending' ${includePaused ? '' : 'AND s.paused=0'}
        AND (i.availability<>'available' OR sq.state='failed' OR (NOT (${metadataCurrent}) AND ${terminalDependency}) OR (${metadataCurrent} AND d.revision=${GALLERY_SEARCH_REVISION} AND sq.image_id IS NULL))
        ORDER BY q.image_id LIMIT ?`).all(Math.min(8, Math.max(1, Number(maxItems) || 8)));
      const prepared = [];
      // Resolve outside a transaction. Publishing the small prepared batch in
      // one commit avoids one FULL-sync disk flush for every individual image.
      for (const row of rows) {
        const startedEpoch = epoch;
        try {
          let relations = [];
          if (row.availability === 'available' && row.metadata_current && row.search_ready) {
            const references = prepareReferences(row,generationModelReferences({ references: parse(row.references_json, []) }));
            if (references.length > 200) throw new Error('The cached model reference count exceeds 200.');
            const key = JSON.stringify(references);
            if (!memo.has(key)) {
              const resolved = references.length ? await resolveResources(references, { remote: false }) : [];
              if (!Array.isArray(resolved)) throw new Error('The local resource resolver returned invalid relations.');
              if (epoch !== startedEpoch) { invalidated = true; break; }
              relations = filterGenerationModelRelations(decorateRelations(resolved), { models });
              if (memo.size >= 4096) memo.delete(memo.keys().next().value);
              memo.set(key, relations);
            } else relations = memo.get(key);
          }
          const matches = new Map();
          for (const relation of relations) {
            if (relation.error || relation.status === 'error') continue;
            const candidates = relation.candidates || [], confirmed = new Set(candidates.filter(c => ['exact', 'resource'].includes(c.confidence)).map(c => c.id));
            for (const candidate of candidates) {
              if (!Object.hasOwn(rank, candidate.confidence) || !models.some(model => model.id === candidate.id && (!model.availability || model.availability === 'available'))) continue;
              const ambiguous = confirmed.size > 1 && candidate.confidence !== 'candidate';
              const value = { modelId: candidate.id, confidence: ambiguous ? 'candidate' : candidate.confidence, basis: ambiguous ? 'ambiguous local matches' : String(candidate.basis || 'local reference') };
              if (!matches.has(value.modelId) || rank[value.confidence] < rank[matches.get(value.modelId).confidence]) matches.set(value.modelId, value);
            }
          }
          prepared.push({ row, startedEpoch, relations: JSON.stringify(relations), matches });
        } catch (error) {
          if (epoch !== startedEpoch) { invalidated = true; break; }
          prepared.push({ row, startedEpoch, error: String(error.message).slice(0, 1024) });
        }
        if (performance.now() - started >= Math.max(1, timeBudgetMs)) break;
      }
      if (prepared.length) {
        db.exec('SAVEPOINT gallery_relation_batch');
        try {
          const revision = db.prepare('SELECT catalog_revision FROM gallery_relation_state WHERE id=1').get().catalog_revision;
          for (const item of prepared) {
            const { row, startedEpoch } = item;
            // Earlier prepared items can become stale while a later resolver
            // awaits. Check every generation/signature again immediately before
            // its synchronous publication; no await holds this transaction open.
            const current = db.prepare('SELECT q.generation,i.signature,i.metadata_revision,i.availability FROM gallery_relation_queue q JOIN images i INDEXED BY images_relation_readiness ON i.id=q.image_id WHERE q.image_id=?').get(row.image_id);
            if (epoch !== startedEpoch || !current || current.generation !== row.generation || current.signature !== row.signature || current.metadata_revision !== row.metadata_revision || current.availability !== row.availability) { invalidated = true; continue; }
            let failure = item.error;
            if (!Object.hasOwn(item, 'error')) {
              db.exec('SAVEPOINT gallery_relation_publish');
              try {
                db.prepare('INSERT INTO gallery_relation_documents VALUES(?,?,?,?,?,?) ON CONFLICT(image_id) DO UPDATE SET signature=excluded.signature,metadata_revision=excluded.metadata_revision,revision=excluded.revision,relations=excluded.relations,catalog_revision=excluded.catalog_revision').run(row.image_id, row.signature, row.metadata_revision, GALLERY_RELATIONS_REVISION, item.relations, revision);
                db.prepare('DELETE FROM gallery_model_relations WHERE image_id=?').run(row.image_id);
                const add = db.prepare('INSERT INTO gallery_model_relations VALUES(?,?,?,?,?)');
                for (const value of item.matches.values()) add.run(row.image_id, value.modelId, value.confidence, value.basis, rank[value.confidence]);
                db.prepare('DELETE FROM gallery_relation_queue WHERE image_id=?').run(row.image_id);
                db.exec('RELEASE gallery_relation_publish');
              } catch (error) {
                db.exec('ROLLBACK TO gallery_relation_publish; RELEASE gallery_relation_publish');
                failure = String(error.message).slice(0, 1024);
              }
            }
            if (failure !== undefined) db.prepare("UPDATE gallery_relation_queue SET state='failed',error=? WHERE image_id=? AND generation=?").run(failure, row.image_id, row.generation);
            processed++; sources.add(row.source_id);
          }
          db.exec('RELEASE gallery_relation_batch');
        } catch (error) { db.exec('ROLLBACK TO gallery_relation_batch; RELEASE gallery_relation_batch'); throw error; }
      }
      return { more: backfilled || processed > 0 || invalidated, processed, sources: [...sources] };
    } finally { stepping = false; }
  }

  function counts(sourceId) {
    const row = db.prepare(`SELECT COUNT(*) AS total,
      SUM(d.revision=${GALLERY_RELATIONS_REVISION} AND d.signature=i.signature AND d.metadata_revision=i.metadata_revision AND q.image_id IS NULL) AS completed,
      SUM(q.state='failed') AS failed FROM images i INDEXED BY gallery_relation_image_readiness LEFT JOIN gallery_relation_documents d INDEXED BY gallery_relation_document_readiness ON d.image_id=i.id LEFT JOIN gallery_relation_queue q INDEXED BY gallery_relation_queue_readiness ON q.image_id=i.id ${sourceId ? 'WHERE i.source_id=?' : ''}`).get(...(sourceId ? [sourceId] : []));
    const completed = row.completed || 0, failed = row.failed || 0, pending = row.total - completed - failed;
    return { total: row.total, completed, pending, failed, partial: !!(pending || failed) };
  }

  function countsByMedia(sourceId) {
    const rows = db.prepare(`SELECT ${galleryMediaTypeSql('i.')} AS mediaType,COUNT(*) AS total,
      SUM(d.revision=${GALLERY_RELATIONS_REVISION} AND d.signature=i.signature AND d.metadata_revision=i.metadata_revision AND q.image_id IS NULL) AS completed,
      SUM(q.state='failed') AS failed FROM images i INDEXED BY gallery_relation_media_readiness
      LEFT JOIN gallery_relation_documents d INDEXED BY gallery_relation_document_readiness ON d.image_id=i.id
      LEFT JOIN gallery_relation_queue q INDEXED BY gallery_relation_queue_readiness ON q.image_id=i.id WHERE i.source_id=? GROUP BY mediaType`).all(sourceId);
    return Object.fromEntries(rows.map(row => { const completed=row.completed||0,failed=row.failed||0;return [row.mediaType,{total:row.total,completed,failed,pending:row.total-completed-failed}]; }));
  }

  function forModel(modelId, { limit = 24, offset = 0, productionScope, characterScope } = {}) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 120 || !Number.isInteger(offset) || offset < 0) throw new RangeError('Invalid related image page.');
    const scope = galleryLibraryScope({ productionScope, characterScope });
    const from = `FROM gallery_model_relations r JOIN images i ON i.id=r.image_id JOIN sources s ON s.id=i.source_id
      LEFT JOIN gallery_relation_documents d ON d.image_id=i.id LEFT JOIN gallery_relation_queue q ON q.image_id=i.id
      WHERE r.model_id=? AND i.availability='available' AND s.status<>'error'${scope.sql ? ' AND ' + scope.sql : ''}`;
    const total = db.prepare(`SELECT COUNT(*) AS n ${from}`).get(modelId, ...scope.args).n;
    const items = db.prepare(`SELECT r.image_id AS imageId,r.confidence,r.basis,
      (q.image_id IS NOT NULL OR d.revision<>${GALLERY_RELATIONS_REVISION} OR d.signature<>i.signature OR d.metadata_revision<>i.metadata_revision) AS stale
      ${from} ORDER BY r.rank,i.modified DESC,i.id LIMIT ? OFFSET ?`).all(modelId, ...scope.args, limit, offset).map(row => ({ ...row, stale: !!row.stale }));
    return { items, total, index: counts() };
  }

  function forImage(imageId) {
    const row = db.prepare(`SELECT d.relations,d.revision,d.signature AS indexed_signature,d.metadata_revision AS indexed_metadata_revision,i.signature,i.metadata_revision,q.state,q.error
      FROM images i INDEXED BY images_relation_readiness LEFT JOIN gallery_relation_documents d ON d.image_id=i.id LEFT JOIN gallery_relation_queue q ON q.image_id=i.id WHERE i.id=?`).get(imageId);
    if (!row) return null;
    const stale = row.state != null || row.revision !== GALLERY_RELATIONS_REVISION || row.indexed_signature !== row.signature || row.indexed_metadata_revision !== row.metadata_revision;
    return { relations: parse(row.relations, []), state: row.state || (stale ? 'pending' : 'ready'), stale, ...(row.error ? { error: row.error } : {}) };
  }

  function retry(sourceId) {
    if (sourceId) db.prepare("UPDATE gallery_relation_queue SET state='pending',error='',generation=generation+1 WHERE image_id IN(SELECT id FROM images WHERE source_id=?)").run(sourceId);
    else db.exec("UPDATE gallery_relation_queue SET state='pending',error='',generation=generation+1 WHERE state='failed'");
  }
  function hasWork({ includePaused = false } = {}) {
    if (!catalogReady) return false;
    if (!db.prepare('SELECT complete FROM gallery_relation_state WHERE id=1').get().complete) return true;
    return !!db.prepare(`SELECT 1 FROM gallery_relation_queue q JOIN images i INDEXED BY images_relation_readiness ON i.id=q.image_id JOIN sources s ON s.id=i.source_id
      LEFT JOIN gallery_search_docs d ON d.image_id=i.id LEFT JOIN gallery_search_queue sq ON sq.image_id=i.id ${preparationJoin}
      WHERE q.state='pending' ${includePaused ? '' : 'AND s.paused=0'} AND (i.availability<>'available' OR sq.state='failed' OR (NOT (${metadataCurrent}) AND ${terminalDependency}) OR (${metadataCurrent} AND d.revision=${GALLERY_SEARCH_REVISION} AND sq.image_id IS NULL)) LIMIT 1`).get();
  }
  return { updateCatalog, invalidateCatalog, step, counts, countsByMedia, forModel, forImage, invalidateImage, invalidateReferences, retry, hasWork };
}
