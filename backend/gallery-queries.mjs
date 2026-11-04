import path from 'node:path';
import { galleryMetadataRevisionSql } from './gallery-metadata.mjs';
import { AUDIO_FORMATS, VIDEO_FORMATS } from './gallery-media-types.mjs';
import { normalizeSearch } from './gallery-search.mjs';
import { galleryTagKey, normalizeGalleryTag } from './gallery-tags.mjs';
import { galleryAssetSummary } from './gallery-records.mjs';
import { galleryProductionScope } from './gallery-production-links.mjs';
import { initializeGalleryCharacterScope, galleryCharacterScope } from './gallery-character-links.mjs';

const failure = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const parse = (text, fallback = null) => {
  try { return JSON.parse(text); } catch { return fallback; }
};
const finite = (value, fallback, min, max) => Number.isInteger(Number(value)) && Number(value) >= min && Number(value) <= max
  ? Number(value) : fallback;

function validateQuery(query) {
  if (!query || typeof query !== 'object' || Array.isArray(query)) throw failure(400, 'Gallery filters must be an object.');
}

export function galleryMediaScope(mediaType, prefix = 'i.') {
  if (!mediaType || mediaType === 'all') return { sql: '', args: [] };
  if (!['image', 'video', 'audio'].includes(mediaType)) throw failure(400, 'Choose images, videos, audio or all media.');
  const formats = mediaType === 'audio' ? AUDIO_FORMATS : mediaType === 'video' ? VIDEO_FORMATS : [...VIDEO_FORMATS, ...AUDIO_FORMATS];
  return {
    sql: `${prefix}format ${mediaType === 'image' ? 'NOT IN' : 'IN'} (${formats.map(() => '?').join(',')})`,
    args: formats,
  };
}

function browseScope(query) {
  const media = galleryMediaScope(query.mediaType), production = galleryProductionScope(query.productionScope), character = galleryCharacterScope(query.characterScope);
  return { sql: [media.sql, production.sql, character.sql].filter(Boolean).join(' AND '), args: [...media.args, ...production.args, ...character.args] };
}

// Old cached records predate the compact flags. Inspect only each requested
// page's cached JSON, without reopening originals or migrating the library.
const workflowColumns = [
  ['hasWorkflow', 'workflow.nodes', 'array', 'has_workflow'],
  ['hasPromptGraph', 'promptGraph', 'object', 'has_prompt_graph'],
].map(([name, jsonPath, type, column]) => `CASE WHEN json_valid(i.summary) AND json_type(i.summary,'$.${name}') IN ('true','false') THEN json_extract(i.summary,'$.${name}') WHEN json_valid(i.metadata) THEN COALESCE(json_type(i.metadata,'$.${jsonPath}')='${type}',0) ELSE NULL END AS ${column}`).join(',');

function scopedProgress(shared, mediaType, source, scanning) {
  if (!shared || !['image', 'video', 'audio'].includes(mediaType)) return shared;
  const media = shared.media?.[mediaType];
  const sharedScan = scanning || source.status === 'scanning'
    || shared.status === 'running' && ['discovering', 'indexing'].includes(shared.phase);
  if (!media) return { ...shared, mediaType, ...(sharedScan ? { scanScope: 'shared' } : {}) };
  const progress = { ...shared, ...media, mediaType };
  delete progress.media;
  if (sharedScan) {
    progress.status = shared.status;
    progress.phase = shared.phase;
    progress.current = shared.current;
    progress.error = shared.error;
    progress.scanScope = 'shared';
  } else if (source.paused || source.status === 'paused') progress.status = 'paused';
  else if (source.status === 'error') {
    progress.status = 'error';
    progress.error = shared.error;
  }
  return progress;
}

// The service and HTTP adapter share these saved-catalog reads. File access,
// preparation, watches and mutations remain in the Gallery service.
export function createGalleryQueries({ db, searchIndex, presenceIndex, isScanning = () => false, isWatching = () => false }) {
  initializeGalleryCharacterScope(db);
  let folderCache = Object.create(null);
  // Music cards show the cached audio title, falling back to the filename stem.
  // Match that exact presentation without opening or decoding source media.
  db.function('awiw_gallery_audio_name', { deterministic: true }, (file, summary) =>
    String(String(parse(summary)?.audio?.title || '').trim() || path.parse(file).name || file));

  function listSources(query = {}) {
    validateQuery(query);
    const scope = browseScope(query);
    const rows = db.prepare('SELECT s.*,(SELECT COUNT(*) FROM images i WHERE i.source_id=s.id'
      + (scope.sql ? ' AND ' + scope.sql : '') + ') AS count FROM sources s ORDER BY name COLLATE NOCASE').all(...scope.args);
    return rows.map(row => {
      const shared = parse(row.progress);
      return {
        id: row.id,
        path: row.path,
        name: row.name,
        status: row.status,
        error: row.error,
        scan: parse(row.scan),
        progress: scopedProgress(shared, query.mediaType, row, isScanning(row.id)),
        ...(['image', 'video', 'audio'].includes(query.mediaType) ? { sharedProgress: shared } : {}),
        paused: !!row.paused,
        lastScanAt: row.last_scan_at,
        count: row.count,
        watchEnabled: !!row.watch_enabled,
        watching: !!isWatching(row.id),
        watchError: row.watch_error,
      };
    });
  }

  function listCollections(query = {}) {
    validateQuery(query);
    const scope = browseScope(query);
    return db.prepare('SELECT c.*,(SELECT COUNT(*) FROM collection_images ci JOIN images i ON i.id=ci.image_id WHERE ci.collection_id=c.id'
      + (scope.sql ? ' AND ' + scope.sql : '') + ') AS count FROM collections c ORDER BY c.name COLLATE NOCASE').all(...scope.args);
  }

  function folders(query, scope) {
    const cacheKey = JSON.stringify([query.mediaType || 'all', query.productionScope || 'library', query.characterScope || 'library']);
    return folderCache[cacheKey] ??= db.prepare('SELECT source_id AS sourceId,folder,COUNT(*) AS count,MAX(NULLIF(modified,\'\')) AS latestModified,MIN(NULLIF(modified,\'\')) AS oldestModified FROM images i'
      + (scope.sql ? ' WHERE ' + scope.sql : '') + ' GROUP BY source_id,folder ORDER BY folder COLLATE NOCASE').all(...scope.args);
  }

  function listImages(query = {}) {
    validateQuery(query);
    const availability = query.availability === undefined ? '' : query.availability;
    if (!['', 'all', 'available', 'missing'].includes(availability)) throw failure(400, 'Choose all files, available files or missing files.');
    const availabilityFiltered = availability === 'available' || availability === 'missing';
    const tag = query.tag === undefined ? '' : normalizeGalleryTag(query.tag, { strict: true });
    const where = [], args = [], scope = browseScope(query);
    if (query.sourceId && query.sourceId !== 'all') {
      where.push('i.source_id=?'); args.push(query.sourceId);
    }
    if (query.folder !== undefined && query.folder !== 'all') {
      where.push('(i.folder=? OR i.folder LIKE ? ESCAPE \'!\')');
      const folder = String(query.folder);
      args.push(folder, folder.replace(/[!%_]/g, character => '!' + character) + path.sep + '%');
    }
    if (query.format && query.format !== 'all') {
      where.push('i.format=?'); args.push(query.format);
    }
    if (scope.sql) { where.push(scope.sql); args.push(...scope.args); }
    if (availabilityFiltered) {
      // The saved file-state index avoids reading large metadata blobs merely
      // to collect matching IDs. An unavailable source is unverified in the
      // shared DTO, so it belongs to neither Available nor Missing.
      where.push('i.id IN(SELECT id FROM images INDEXED BY images_progress_media_availability WHERE availability=?)');
      args.push(availability);
      where.push("i.source_id IN(SELECT id FROM sources WHERE status<>'error')");
    }
    if (query.favorite === 'true' || query.favorite === true) where.push('i.favorite=1');
    if (query.collectionId) {
      where.push('EXISTS(SELECT 1 FROM collection_images ci WHERE ci.image_id=i.id AND ci.collection_id=?)');
      args.push(query.collectionId);
    }

    // Readiness is scoped before metadata-dependent filters: an unprepared
    // image may eventually match a dimension/base/resource filter.
    const coverage = searchIndex.counts(where.length ? 'WHERE ' + where.join(' AND ') : '', [...args]);
    const metadataPending = db.prepare(`SELECT COUNT(*) AS n FROM images i WHERE ${where.length ? where.join(' AND ') + ' AND ' : ''}(i.metadata_signature='' OR i.metadata_signature<>i.signature OR i.metadata_revision<>${galleryMetadataRevisionSql('i.')})`).get(...args).n;
    // Visit the small failed queue first. The catalog index covers all scope
    // filters without fetching image rows containing large cached metadata.
    const metadataFailed = db.prepare(`SELECT COUNT(*) AS n FROM preparation p INDEXED BY preparation_pending CROSS JOIN images i INDEXED BY images_presence_catalog ON i.id=p.image_id WHERE p.metadata_state='failed' ${where.length ? 'AND ' + where.join(' AND ') : ''}`).get(...args).n;
    const presencePending = presenceIndex.pending(where.join(' AND '), args);
    let presenceFiltered = false;
    for (const kind of ['metadata', 'workflow']) {
      const condition = presenceIndex.query(kind, query[kind]);
      if (condition) { where.push(condition); presenceFiltered = true; }
    }
    for (const [field, column, operator] of [
      ['minWidth', 'width', '>='], ['maxWidth', 'width', '<='], ['minHeight', 'height', '>='], ['maxHeight', 'height', '<='],
    ]) {
      if (query[field] === undefined || query[field] === '') continue;
      const value = Number(query[field]);
      if (!Number.isSafeInteger(value) || value < 0 || value > 1000000) throw failure(400, 'Image dimensions must be whole numbers between 0 and 1,000,000.');
      where.push(`i.${column}${operator}?`); args.push(value);
    }
    if (query.baseModel) {
      where.push('i.id IN(SELECT image_id FROM gallery_search_docs WHERE base_model=?)');
      args.push(normalizeSearch(query.baseModel));
    }
    if (query.resourceKind || query.resourceName || query.resourceVersionId) {
      const filters = [];
      if (query.resourceKind) { filters.push('kind=?'); args.push(normalizeSearch(query.resourceKind)); }
      if (query.resourceName) { filters.push('instr(name,?)>0'); args.push(normalizeSearch(query.resourceName)); }
      if (query.resourceVersionId) { filters.push('version_id=?'); args.push(String(query.resourceVersionId)); }
      where.push(`i.id IN(SELECT image_id FROM gallery_search_references WHERE ${filters.join(' AND ')})`);
    }
    if (query.q) {
      const search = searchIndex.query(query.q); where.push(search.sql); args.push(...search.args);
    }
    if (tag) {
      where.push('i.id IN(SELECT image_id FROM gallery_search_tags WHERE tag=?)');
      args.push(galleryTagKey(tag));
    }

    const clause = where.length ? ' WHERE ' + where.join(' AND ') : '';
    const audioNameSort = query.sort === 'name' && !['image', 'video'].includes(query.mediaType)
      && (!query.format || query.format === 'all' || AUDIO_FORMATS.includes(query.format));
    // Keep the outer catalog scan covered. Only audio rows need a point read of
    // their compact cached summary; images/videos keep filename ordering and do
    // not load large cached metadata while collecting a sorted page.
    const displayName = `CASE WHEN lower(i.format) IN (${AUDIO_FORMATS.map(format => `'${format}'`).join(',')}) THEN
      (SELECT awiw_gallery_audio_name(audio_sort.file,audio_sort.summary) FROM images audio_sort WHERE audio_sort.id=i.id)
      ELSE i.file END`;
    const sort = { recent: 'i.modified DESC', oldest: 'i.modified ASC', name: audioNameSort ? 'gallery_name COLLATE NOCASE ASC' : 'i.file COLLATE NOCASE ASC', largest: 'i.size DESC' }[query.sort] || 'i.modified DESC';
    const catalog = presenceFiltered || availabilityFiltered ? ' INDEXED BY images_presence_catalog' : '';
    const total = db.prepare('SELECT COUNT(*) AS n FROM images i' + catalog + clause).get(...args).n;
    const offset = finite(query.offset, 0, 0, 1000000), limit = finite(query.limit, 60, 1, 120);
    const scoped = query.sourceId && query.sourceId !== 'all' || query.folder !== undefined && query.folder !== 'all';
    const boundedPage = presenceFiltered || availabilityFiltered || scoped || ['name', 'largest'].includes(query.sort);
    // Scope, presence and non-date sorts can otherwise fetch large payloads
    // before sorting. Select ordered IDs from the covering catalog first, then
    // keep that page outermost so SQLite cannot move image reads before LIMIT.
    // Unscoped recent/oldest keeps its already-fast date-index path.
    const page = boundedPage ? `WITH gallery_page AS MATERIALIZED (SELECT i.id${audioNameSort ? ',' + displayName + ' AS gallery_name' : ''} FROM images i INDEXED BY images_presence_catalog${clause} ORDER BY ${sort},i.id LIMIT ? OFFSET ?) ` : '';
    const from = boundedPage ? 'gallery_page page CROSS JOIN images i ON i.id=page.id' : 'images i';
    const tail = boundedPage ? ' ORDER BY ' + (audioNameSort ? 'page.gallery_name COLLATE NOCASE ASC' : sort) + ',i.id' : clause + ' ORDER BY ' + sort + ',i.id LIMIT ? OFFSET ?';
    const items = db.prepare(page + 'SELECT i.id,i.source_id,i.file,i.folder,i.relative_path,i.format,i.size,i.modified,i.width,i.height,i.favorite,i.availability,i.summary,i.signature,i.metadata_signature,i.thumbnail_signature,i.metadata_revision,p.metadata_state,p.thumbnail_state,'
      + workflowColumns + ',s.name AS source_name,s.status AS source_status FROM ' + from
      + ' JOIN sources s ON s.id=i.source_id LEFT JOIN preparation p INDEXED BY preparation_image_status ON p.image_id=i.id AND p.signature=i.signature' + tail)
      .all(...args, limit, offset).map(galleryAssetSummary);
    const favorites = db.prepare('SELECT COUNT(*) AS n FROM images i WHERE favorite=1' + (scope.sql ? ' AND ' + scope.sql : '')).get(...scope.args).n;
    return {
      items, total, offset, limit,
      folders: folders(query, scope),
      favorites,
      searchIndex: {
        ...coverage, metadataPending, metadataFailed, presencePending,
        partial: !!(coverage.pending || coverage.failed || metadataPending || metadataFailed || presencePending),
      },
    };
  }

  function invalidateFolders() { folderCache = Object.create(null); }
  return { listSources, listImages, listCollections, invalidateFolders };
}
