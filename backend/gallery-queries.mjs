import path from 'node:path';
import { galleryMetadataRevisionSql } from './gallery-metadata.mjs';
import { AUDIO_FORMATS, VIDEO_FORMATS } from './gallery-media-types.mjs';
import { normalizeSearch } from './gallery-search.mjs';
import { galleryTagKey, normalizeGalleryTag } from './gallery-tags.mjs';
import { galleryAssetSummary, galleryRecentAssetSummary } from './gallery-records.mjs';
import { galleryProductionScope } from './gallery-production-links.mjs';
import { galleryOriginScope } from './gallery-origins.mjs';
import { initializeGalleryCharacterScope, galleryCharacterScope } from './gallery-character-links.mjs';
import { classifyModelFamily, FAMILY_DESCRIPTIONS, FAMILY_ORDER } from '../src/model-families.js';
import { createGalleryModelFamilyIndex, galleryModelFamily } from './gallery-model-families.mjs';
import { createGalleryFacetRevision } from './gallery-facet-revision.mjs';

const galleryFamily = value => classifyModelFamily({group:'loras',path:'image',base:value}).family;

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

export function browseScope(query) {
  // (A section of its own — a canvas's, the Set studio's — is listed whole: the rule that keeps working results out of the general
  // list is for the general list. Asked for everything, working results included, the sections are not taken out either.)
  const everything = query.productionScope === 'all' || query.productionScope === 'production', origin = everything && !query.origin ? { sql: '', args: [], own: false } : galleryOriginScope(query);
  const media = galleryMediaScope(query.mediaType), production = galleryProductionScope(origin.own ? 'all' : query.productionScope), character = galleryCharacterScope(query.characterScope);
  return { sql: [media.sql, production.sql, origin.sql, character.sql].filter(Boolean).join(' AND '), args: [...media.args, ...production.args, ...origin.args, ...character.args] };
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
// Every image's effective base model, as model filters and the library table file it. The library table reads it on its
// own read-only connection too (gallery-table-worker.mjs), which registers the same functions first.
export const galleryBasesSql=familyIndex=>`SELECT i.id AS id,awiw_gallery_base_key(${familyIndex.baseSql('i')}) AS base FROM images i INDEXED BY images_presence_catalog`;

export function createGalleryQueries({ db, searchIndex, presenceIndex, isScanning = () => false, isWatching = () => false, facetRevision }) {
  initializeGalleryCharacterScope(db);
  const familyIndex=createGalleryModelFamilyIndex(db);
  db.function('awiw_gallery_base_key',{deterministic:true},value=>normalizeSearch(value));
  const effectiveBase=alias=>`awiw_gallery_base_key(${familyIndex.baseSql(alias)})`;
  // An image's effective base is resolved through per-row subqueries and a JSON reading of its relations, which takes
  // seconds over a whole library. Filtering by base or family resolves every image once per classification revision (the
  // same triggers that keep the facets current) and then reads the result by id, so a click on a model family no longer
  // repeats that work for the count and again for the page while the server waits.
  let baseCache=null;
  function resolvedBases(){
    const revision=classificationRevision();
    if(baseCache?.revision===revision)return baseCache;
    const bases=new Map(),families=new Map();
    for(const row of db.prepare(galleryBasesSql(familyIndex)).all()){
      bases.set(row.id,row.base);families.set(row.id,galleryModelFamily(row.base));
    }
    baseCache={revision,bases,families};
    return baseCache;
  }
  db.function('awiw_gallery_resolved_base',{deterministic:false},id=>baseCache?.bases.get(id)??'');
  db.function('awiw_gallery_resolved_family',{deterministic:false},id=>baseCache?.families.get(id)??galleryModelFamily(''));
  let folderCache = Object.create(null);
  const facetCache = new Map();
  const classificationRevision=facetRevision||createGalleryFacetRevision(db);
  const hasAudioReceipts = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='gallery_music_generations'").get();
  const audioReceiptKind = `CASE WHEN json_valid(g.generation) THEN CASE
    WHEN json_extract(g.generation,'$.kind') IN ('voice','radio') THEN json_extract(g.generation,'$.kind')
    WHEN json_type(g.generation,'$.settings.style')='text' AND json_type(g.generation,'$.settings.lyrics')='text' THEN 'music'
    ELSE 'other' END ELSE 'other' END`;
  const cachedAudioReady = `i.metadata_signature<>'' AND i.metadata_signature=i.signature AND i.metadata_revision=${galleryMetadataRevisionSql('i.')}
    AND NOT EXISTS(SELECT 1 FROM preparation ap WHERE ap.image_id=i.id AND ap.signature=i.signature AND ap.metadata_state IN ('failed','skipped')) AND json_valid(i.metadata)`;
  const cachedAudioKind = `CASE WHEN ${cachedAudioReady} THEN CASE
    WHEN json_type(i.metadata,'$.voice.settings.text')='text' AND COALESCE(json_type(i.metadata,'$.voice.settings.modelId'),json_type(i.metadata,'$.voice.settings.model'))='text' THEN 'voice'
    WHEN json_type(i.metadata,'$.radio.settings.cast')='array' AND json_type(i.metadata,'$.radio.settings.lines')='array' THEN 'radio'
    WHEN json_type(i.metadata,'$.music.settings.style')='text' AND json_type(i.metadata,'$.music.settings.lyrics')='text' THEN 'music'
    ELSE 'other' END ELSE 'other' END`;
  const audioKindExpression = `COALESCE(${hasAudioReceipts?`NULLIF((SELECT ${audioReceiptKind} FROM gallery_music_generations g WHERE g.image_id=i.id AND g.signature=i.signature),'other'),`:''}${cachedAudioKind},'other')`;
  let audioInventoryCache;
  const databaseRevision = () => `${db.prepare('SELECT total_changes() AS n').get().n}:${db.prepare('PRAGMA data_version').get().data_version}`;
  // What a sound is called when nobody named it: a song by the first line of its chorus (as Create > Music shows it),
  // anything spoken by its first words. Section marks like [Verse] are not lines.
  function audioHook(kind, lyrics, text) {
    const lines = String((kind === 'music' ? lyrics : text) || '').slice(0, 20000).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    let first = '', chorus = '', inChorus = false;
    for (const line of lines) {
      const head = line.match(/^\[([^\]]{1,40})\]$/);
      if (head) { inChorus = /chorus|hook|후렴|코러스/i.test(head[1]); continue; }
      if (/^\(.*\)$/.test(line)) continue;
      if (!first) first = line; if (inChorus && !chorus) chorus = line; if (chorus || kind !== 'music') break;
    }
    return (chorus || first).replace(/\s+/g, ' ').slice(0, 80);
  }
  function audioInventory() {
    const revision = databaseRevision();
    if (audioInventoryCache?.revision === revision) return audioInventoryCache.rows;
    const saved=name=>hasAudioReceipts?`CASE WHEN json_valid(g.generation) THEN json_extract(g.generation,'$.${name}') END`:'NULL';
    const cached=name=>`CASE WHEN ${cachedAudioReady} THEN json_extract(i.metadata,'$.${name}') END`;
    const audioScope=galleryMediaScope('audio');
    const rows = new Map(db.prepare(`SELECT i.id,${audioKindExpression} AS kind,
      COALESCE(${saved('settings.style')},${cached('music.settings.style')}) AS style,
      COALESCE(${saved('settings.speaker')},${cached('voice.settings.speaker')}) AS speaker,
      COALESCE(${saved('settings.lyrics')},${cached('music.settings.lyrics')}) AS lyrics,
      COALESCE(${saved('settings.text')},${cached('voice.settings.text')}) AS spokenText,
      COALESCE(${saved('settings.instruct')},${cached('voice.settings.instruct')}) AS instruction,
      COALESCE(${saved('settings.modelId')},${saved('settings.model')},${saved('recipeId')},${cached('voice.settings.modelId')},${cached('radio.settings.model')},${cached('music.settings.recipeId')}) AS model,
      ${hasAudioReceipts?"CASE WHEN json_valid(g.generation) THEN json_array_length(g.generation,'$.settings.cast') END":'NULL'} AS castCount
      FROM images i INDEXED BY images_presence_catalog ${hasAudioReceipts?'LEFT JOIN gallery_music_generations g ON g.image_id=i.id AND g.signature=i.signature':''}
      WHERE ${audioScope.sql}`).all(...audioScope.args).map(row=>[row.id,{
        kind:row.kind, model:String(row.model||'').slice(0,500),
        description:String(row.kind==='music'?row.style||'':row.kind==='voice'?[row.speaker,row.instruction].filter(Boolean).join(' · '):'').slice(0,1000),
        ...(row.kind==='music'||row.kind==='voice'?{hook:audioHook(row.kind,row.lyrics,row.spokenText)}:{}),
        ...(row.kind==='radio'&&Number.isSafeInteger(row.castCount)?{castCount:row.castCount}:{}),
      }]));
    audioInventoryCache = { revision, rows };
    return rows;
  }
  // Music cards show the cached audio title, falling back to the filename stem.
  // Match that exact presentation without opening or decoding source media.
  db.function('awiw_gallery_audio_name', { deterministic: true }, (file, summary) =>
    String(String(parse(summary)?.audio?.title || '').trim() || path.parse(file).name || file));

  // count:false for callers that only ask whether a folder is being read: counting every picture of every folder
  // took a quarter of a second, and busy checks ask often.
  function listSources(query = {}, { count = true } = {}) {
    validateQuery(query);
    const scope = browseScope(query);
    const rows = count ? db.prepare('SELECT s.*,(SELECT COUNT(*) FROM images i WHERE i.source_id=s.id'
      + (scope.sql ? ' AND ' + scope.sql : '') + ') AS count FROM sources s ORDER BY name COLLATE NOCASE').all(...scope.args)
      : db.prepare('SELECT s.*,NULL AS count FROM sources s ORDER BY name COLLATE NOCASE').all();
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
    const cacheKey = JSON.stringify([query.mediaType || 'all', query.productionScope || 'library', query.characterScope || 'library', query.origin || 'library', query.workId || '', query.originState || '']);
    return folderCache[cacheKey] ??= db.prepare('SELECT source_id AS sourceId,folder,COUNT(*) AS count,MAX(NULLIF(modified,\'\')) AS latestModified,MIN(NULLIF(modified,\'\')) AS oldestModified FROM images i'
      + (scope.sql ? ' WHERE ' + scope.sql : '') + ' GROUP BY source_id,folder ORDER BY folder COLLATE NOCASE').all(...scope.args);
  }

  // Facets come from the whole saved catalog, not the current 60-card page.
  // Only the compact indexed projections are read; original files and large
  // metadata/graph payloads are never decoded to build this navigation.
  function listFacets(query = {}) {
    validateQuery(query);
    const scope = browseScope(query), key = JSON.stringify([query.mediaType || 'all', query.productionScope || 'library', query.characterScope || 'library', query.origin || 'library', query.workId || '', query.originState || '']);
    const revision = classificationRevision();
    const cached = facetCache.get(key);
    if (cached && cached.revision === revision) return cached.value;
    const clause = scope.sql ? ' AND ' + scope.sql : '';
    const models = db.prepare(`WITH model_bases AS MATERIALIZED (SELECT ${effectiveBase('i')} AS value FROM images i INDEXED BY images_presence_catalog${scope.sql?' WHERE '+scope.sql:''}) SELECT value,COUNT(*) AS count FROM model_bases WHERE value<>'' GROUP BY value ORDER BY count DESC,value`).all(...scope.args);
    const familyMap = new Map();
    for(const model of models){const family=galleryFamily(model.value);if(!familyMap.has(family))familyMap.set(family,{value:family,label:FAMILY_DESCRIPTIONS[family],count:0,bases:[]});const row=familyMap.get(family);row.count+=model.count;row.bases.push({...model});}
    const total=db.prepare(`SELECT COUNT(*) AS n FROM images i INDEXED BY images_presence_catalog${scope.sql?' WHERE '+scope.sql:''}`).get(...scope.args).n;
    const knownTotal=models.reduce((n,row)=>n+row.count,0);
    if(total>knownTotal){if(!familyMap.has('OTHER'))familyMap.set('OTHER',{value:'OTHER',label:FAMILY_DESCRIPTIONS.OTHER,count:0,bases:[]});familyMap.get('OTHER').count+=total-knownTotal;}
    const order=[...new Set([...FAMILY_ORDER.checkpoints,...FAMILY_ORDER.diffusion,...FAMILY_ORDER.loras])].filter(value=>value!=='OTHER').concat('OTHER');
    const families=order.flatMap(value=>familyMap.has(value)?[familyMap.get(value)]:[]);
    const generation = [['workflow','present'],['workflow','graph'],['workflow','absent'],['metadata','present']].map(([filter, value]) => ({
      filter, value,
      count: db.prepare(`SELECT COUNT(*) AS n FROM images i INDEXED BY images_presence_catalog WHERE ${presenceIndex.query(filter,value)}${clause}`).get(...scope.args).n,
    }));
    let audioKinds;
    if(query.mediaType==='audio'){
      const known = db.prepare(`SELECT ${audioKindExpression} AS kind,COUNT(*) AS count FROM images i INDEXED BY images_presence_catalog
        WHERE 1=1${clause} GROUP BY kind`).all(...scope.args);
      const counts = new Map(known.map(row=>[row.kind,row.count]));
      audioKinds = ['music','voice','radio','other'].map(value=>({value,count:counts.get(value)||0}));
    }
    const value = { models: models.slice(0,100), moreModels: models.length > 100, families, generation, ...(audioKinds?{audioKinds}:{}), checkedAt: new Date().toISOString() };
    if (facetCache.size >= 16) facetCache.delete(facetCache.keys().next().value);
    facetCache.set(key, { revision, until: Date.now() + 15000, value });
    return value;
  }

  function listImages(query = {}) {
    validateQuery(query);
    const audioKind = query.audioKind === undefined ? '' : query.audioKind;
    if(!['','all','music','voice','radio','other'].includes(audioKind))throw failure(400,'Choose a recorded music, voice, radio or other audio kind.');
    if(audioKind&&audioKind!=='all'&&query.mediaType&&query.mediaType!=='all'&&query.mediaType!=='audio')throw failure(400,'Audio kinds are available in the audio library.');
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
      const folder = String(query.folder).split(/[\\/]/).join(path.sep);
      args.push(folder, folder.replace(/[!%_]/g, character => '!' + character) + path.sep + '%');
    }
    if (query.format && query.format !== 'all') {
      where.push('i.format=?'); args.push(query.format);
    }
    if (scope.sql) { where.push(scope.sql); args.push(...scope.args); }
    if(audioKind&&audioKind!=='all'){
      const audio=galleryMediaScope('audio');where.push(audio.sql);args.push(...audio.args);
      where.push(`${audioKindExpression}=?`);args.push(audioKind);
    }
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
      resolvedBases();
      where.push('awiw_gallery_resolved_base(i.id)=?');
      args.push(normalizeSearch(query.baseModel));
    }
    if(query.modelFamily){
      if(!Object.hasOwn(FAMILY_DESCRIPTIONS,query.modelFamily))throw failure(400,'Choose a model family from the library tree.');
      resolvedBases();
      where.push('awiw_gallery_resolved_family(i.id)=?');args.push(query.modelFamily);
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
    // The library table lights matches where they lie, so it asks only for which pictures match, not for a page of them.
    if (query.only === 'ids') return { ids: db.prepare('SELECT i.id FROM images i' + catalog + clause + ' LIMIT 200000').all(...args).map(row => row.id), total, partial: !!(coverage.pending || coverage.failed || metadataPending || metadataFailed || presencePending) };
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
    let audioRows;
    const items = db.prepare(page + 'SELECT i.id,i.source_id,i.file,i.folder,i.relative_path,i.format,i.size,i.modified,i.width,i.height,i.favorite,i.availability,i.summary,i.signature,i.metadata_signature,i.thumbnail_signature,i.metadata_revision,json_extract(i.annotation,\'$.title\') AS user_title,p.metadata_state,p.thumbnail_state,'
      + workflowColumns + ',s.name AS source_name,s.status AS source_status FROM ' + from
      + ' JOIN sources s ON s.id=i.source_id LEFT JOIN preparation p INDEXED BY preparation_image_status ON p.image_id=i.id AND p.signature=i.signature' + tail)
      .all(...args, limit, offset).map(galleryAssetSummary).map(item=>{if(item.mediaType!=='audio')return item;const creation=(audioRows??=audioInventory()).get(item.id)||{kind:'other'};return{...item,audioKind:creation.kind,audioCreation:creation};});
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

  function listRecentImages(query = {}) {
    validateQuery(query);
    if (Object.keys(query).some(key => key !== 'limit')) throw failure(400, 'Recent media accepts only a bounded page size.');
    const limit = query.limit === undefined ? 9 : Number(query.limit);
    if (query.limit !== undefined && !['number', 'string'].includes(typeof query.limit)
      || !Number.isSafeInteger(limit) || limit < 1 || limit > 12 || typeof query.limit === 'string' && !/^[1-9][0-9]?$/.test(query.limit))
      throw failure(400, 'Choose between 1 and 12 recent media results.');
    const scope = browseScope({ mediaType: 'all' });
    // Walk newest identities first and stop at the small page boundary. Do not
    // build the 40k-item availability set, readiness totals or folder tree.
    const rows = db.prepare(`WITH gallery_recent AS MATERIALIZED (
      SELECT i.id FROM images i INDEXED BY images_recent_page
      WHERE i.availability='available' AND i.source_id IN(SELECT id FROM sources WHERE status<>'error')
      ${scope.sql ? 'AND ' + scope.sql : ''} ORDER BY i.modified DESC,i.id ASC LIMIT ?)
      SELECT i.id,i.source_id,i.file,i.format,i.size,i.modified,i.width,i.height,i.availability,i.signature,i.thumbnail_signature,
        s.name AS source_name,s.status AS source_status,
        CASE WHEN json_valid(i.summary) THEN COALESCE(json_extract(i.summary,'$.duration'),json_extract(i.summary,'$.audio.duration')) END AS duration,
        CASE WHEN json_valid(i.summary) THEN json_extract(i.summary,'$.video.frameRate') END AS frame_rate,
        CASE WHEN json_valid(i.summary) AND json_type(i.summary,'$.video.hasAudio') IN('true','false') THEN json_extract(i.summary,'$.video.hasAudio') END AS has_audio
      FROM gallery_recent page CROSS JOIN images i ON i.id=page.id JOIN sources s ON s.id=i.source_id
      ORDER BY i.modified DESC,i.id ASC`).all(...scope.args, limit);
    return { items: rows.map(galleryRecentAssetSummary) };
  }
  function invalidateFolders() { folderCache = Object.create(null); facetCache.clear(); }
  return { listSources, listImages, listRecentImages, listCollections, listFacets, invalidateFolders, resolvedBases };
}
