import { DatabaseSync } from 'node:sqlite';
import { promises as fs, constants } from 'node:fs';
import path from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import sharp from 'sharp';
import { setImmediate as yieldTurn } from 'node:timers/promises';
import { inspectModel, MODEL_EXTENSIONS } from './metadata.mjs';
import { computeModelHashes, HASH_PROFILE_VERSION, SHA256_PROFILE_VERSION } from './model-hashing.mjs';
import { classifyModelFamily, effectiveModelFamily } from '../src/model-families.js';
import { classifyComponent, COMPONENT_KINDS } from './component-kinds.mjs';
import { initializeLibrarySchema } from './library-schema.mjs';
import { createLibraryQueries } from './library-queries.mjs';
import { classifyVoiceModelFile, VOICE_MODEL_DEFINITIONS } from './voice-model-catalog.mjs';
import { validModelRoleEvidence } from './model-role-evidence.mjs';
import { normalizeExcludedFolders, readExcludedFolders, isExcludedPath, isInsideFolder } from './source-folder-exclusion.mjs';
import { containsPath as inside, fileSignature as signature, fileIdentity as identity, relativeKey as relativeKeyOf } from './file-paths.mjs';
import { mimeTypesFor } from './media-types.mjs';

const QUICK_FINGERPRINT_OFFSET = 1024 * 1024, QUICK_FINGERPRINT_LENGTH = 64 * 1024;
const PREVIEWS = Object.entries(mimeTypesFor(['.png', '.jpg', '.jpeg', '.webp']));
const keyPath = value => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
const error = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const safeJson = (value, fallback) => { try { return JSON.parse(value); } catch { return fallback; } };

function closeFailedInitialization(db, cause) {
  try { db.close(); }
  catch (cleanup) {
    throw new AggregateError([cause, cleanup], 'The model library failed to initialize and close its database.', { cause });
  }
  throw cause;
}

export async function createLibrary({ dataDir, onActivity = () => {} }) {
  const activityObserver=onActivity;onActivity=event=>{try{activityObserver(event);}catch{ /* Logging cannot block the operation. */ }};
  if (!dataDir || !path.isAbsolute(dataDir)) throw error(400, 'The library data directory must be absolute.');
  await fs.mkdir(dataDir, { recursive: true });
  const previewCacheDir = path.join(dataDir, 'model-previews');
  await fs.mkdir(previewCacheDir, { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, 'library.sqlite3'));
  try {
    initializeLibrarySchema(db);
  } catch (cause) {
    closeFailedInitialization(db, cause);
  }
  const tasks = new Map();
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
    civitaiAutoSync: Boolean(row.civitai_auto), userPaused: Boolean(row.user_paused), excluded: readExcludedFolders(row.excluded),
    lastScanAt: row.last_scan_at, modelCount: db.prepare('SELECT COUNT(*) AS count FROM models WHERE source_id = ?').get(row.id).count,
    scan: row.scan ? safeJson(row.scan, null) : null, progress: row.progress ? safeJson(row.progress, null) : null,
    watchEnabled: Boolean(sourceWatches.get(row.id)?.enabled), watching: Boolean(sourceWatches.get(row.id)?.watching),
    watchStatus: sourceWatches.get(row.id)?.status || 'off', watchError: sourceWatches.get(row.id)?.error || '' });
  const enrichmentDto=row=>{
    if(row.availability!=='available'||row.hash_status!=='ready'||!row.hash)return{status:'unavailable'};
    if(row.hash_profile_version>=HASH_PROFILE_VERSION)return{status:'complete'};
    const current=hashEnrichments.get(row.id);return current?.signature===row.signature?Object.fromEntries(Object.entries(current).filter(([key])=>key!=='signature')):{status:'pending'};
  };
  const readRoleEvidence = db.prepare(`SELECT data FROM (SELECT data FROM model_role_evidence WHERE sha256=? AND json_extract(data,'$.role')='creative' ORDER BY verified_at DESC,evidence_key LIMIT 12)
    UNION ALL SELECT data FROM (SELECT data FROM model_role_evidence WHERE sha256=? AND json_extract(data,'$.role')='auxiliary' ORDER BY verified_at DESC,evidence_key LIMIT 12)`);
  const roleEvidenceDto = row => row.availability === 'available' && row.hash_status === 'ready'
    ? validModelRoleEvidence(readRoleEvidence.all(row.hash,row.hash).map(item => safeJson(item.data, null)), { sha256: row.hash }) : [];
  const modelDto = row => ({ id: row.id, sourceId: row.source_id, name: row.name, file: row.file,
    fileRevision: createHash('sha256').update([row.id, row.source_path, row.relative_path, row.signature].join('|')).digest('hex'),
    path: path.join(row.source_path, row.relative_path), folder: row.folder, extension: row.extension,
    sizeBytes: row.size_bytes, modifiedAt: row.modified_at, group: row.group_id, kind: row.kind, componentKind:row.component_kind||'', base: row.base,
    domain: row.domain || 'visual', ...(row.voice_model_id ? {voicePackage:{modelId:row.voice_model_id,bundleId:row.voice_bundle_id,path:row.voice_package_path,relativePath:row.voice_relative_path,role:row.voice_file_role}} : {}),
    format: row.format, metadata: safeJson(row.metadata, {}), triggerWords: safeJson(row.trigger_words, []),
    metadataError: row.metadata_error, availability: ['ready','scanning','paused'].includes(row.source_status) ? row.availability : 'unverified',
    refreshState: row.source_status === 'scanning' ? 'refreshing' : row.source_status === 'ready' ? 'current' : 'stale',
    baseSource:'unknown', baseConfidence:'unknown', baseEvidence:'', metadataSummary:{}, metadataSources:[], declaredHashes:[],
    ...safeJson(row.metadata_details, {}),
    roleEvidence: roleEvidenceDto(row),
    roleSignals: [],
    ...effectiveModelFamily({group:row.group_id, family:row.family, familySource:safeJson(row.metadata_details, {}).familySource || 'unknown', familyEvidence:safeJson(row.metadata_details, {}).familyEvidence || ''}, row.civitai_family_base),
    hash: row.hash, hashStatus: row.hash_status, hashError: row.hash_error,
    hashes: row.hashes !== '[]' ? safeJson(row.hashes, []) : row.hash ? [{algorithm:'SHA256', digest:row.hash.toUpperCase(), status:'ready', error:'', source:'computed'}] : [],
    hashProfileVersion:row.hash_profile_version,
    hashEnrichment:enrichmentDto(row),
    previewRevision: row.preview_cache || (row.dependency_signature ? createHash('sha256').update(row.dependency_signature).digest('hex').slice(0,16) : row.modified_at),
    hasCachedPreview: Boolean(row.preview_cache),
    hasPreview: Boolean(row.preview_cache || row.preview_relative) && row.availability !== 'missing', sourceStatus: row.source_status });
  let queries;
  try {
    queries = createLibraryQueries({ db, dataDir, ensureOpen, toModel: modelDto });
  } catch (cause) {
    closeFailedInitialization(db, cause);
  }
  const {
    attachCivitaiMetadata, attachProvenanceMetadata, getModelMetadataRevision, rawModel, getModel,
    listModels, listResourceModels, findModelsBySha256, findModelIdentityCandidates, findModelPurposeCandidates,
  } = queries;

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
  function listSources({scope='all',domain='all'}={}) {
    ensureOpen();if(!['all','models','components'].includes(scope))throw error(400,'Unknown source scope.');
    if(!['all','visual','voice'].includes(domain))throw error(400,'Unknown model domain.');
    const componentOnly=new Set(db.prepare('SELECT path_key FROM component_roots').all().map(row=>row.path_key));
    const domainScope=domain==='all'?'':` AND domain='${domain}'`;
    const modifiedScope=(scope==='models'?" AND component_kind=''":scope==='components'?" AND component_kind<>''":'')+domainScope;
    const modified=db.prepare(`SELECT MAX(NULLIF(modified_at,'')) AS latestModified, MIN(NULLIF(modified_at,'')) AS oldestModified FROM models WHERE source_id=?${modifiedScope}`);
    return db.prepare('SELECT * FROM sources ORDER BY name, path').all().map(sourceDto).map(source=>{
      const componentCount=db.prepare(`SELECT COUNT(*) AS count FROM models WHERE source_id=? AND component_kind<>''${domainScope}`).get(source.id).count;
      const totalCount=domain==='all'?source.modelCount:db.prepare(`SELECT COUNT(*) AS count FROM models WHERE source_id=?${domainScope}`).get(source.id).count;
      return{...source,...modified.get(source.id),componentCount,totalCount,sourceTotalCount:source.modelCount,modelCount:scope==='models'?totalCount-componentCount:scope==='components'?componentCount:totalCount};
    }).filter(source=>(domain==='all'||source.totalCount>0||domain==='visual'&&source.sourceTotalCount===0)&&(scope==='all'||(scope==='models'?source.modelCount>0||source.totalCount===0&&!componentOnly.has(keyPath(source.path)):source.componentCount>0)));
  }
  function cacheModelDomain(id, filename, componentKind) {
    const packageRoots=db.prepare('SELECT path AS packagePath,model_id AS modelId FROM voice_package_roots ORDER BY length(path) DESC').all();
    const voice=classifyVoiceModelFile(filename,{packageRoots});
    db.prepare('UPDATE models SET domain=?,voice_model_id=?,voice_bundle_id=?,voice_package_path=?,voice_relative_path=?,voice_file_role=?,component_kind=? WHERE id=?').run(
      voice?'voice':'visual',voice?.modelId||'',voice?.bundleId||'',voice?.packagePath||'',voice?.relativePath||'',voice?.role||'',voice?'':componentKind,id);
  }
  // The caller is the local runtime inventory owner, after structural model
  // compatibility verification. No public file operation or Ready claim is
  // implied by this cached membership, and no filesystem bytes are changed.
  function classifyVoicePackage({modelId,packagePath}={}) {
    ensureOpen();
    if(!VOICE_MODEL_DEFINITIONS.some(item=>item.modelId===modelId)||typeof packagePath!=='string'||!path.isAbsolute(packagePath)||packagePath.includes('\0'))throw error(400,'Choose a known Voice model and an absolute package path.');
    const normalized=path.resolve(packagePath),sources=db.prepare('SELECT * FROM sources').all().filter(source=>inside(source.path,normalized)||inside(normalized,source.path));
    let updated=0;
    db.exec('BEGIN');
    try{
      for(const source of sources){
        const existing=db.prepare('SELECT model_id FROM voice_package_roots WHERE source_id=? AND path_key=?').get(source.id,keyPath(normalized));
        if(existing?.model_id===modelId)continue;
        db.prepare('INSERT INTO voice_package_roots(source_id,path,path_key,model_id) VALUES(?,?,?,?) ON CONFLICT(source_id,path_key) DO UPDATE SET model_id=excluded.model_id').run(source.id,normalized,keyPath(normalized),modelId);
        for(const row of db.prepare('SELECT id,relative_path,component_kind FROM models WHERE source_id=?').all(source.id)){
          const filename=path.join(source.path,row.relative_path);
          if(!inside(normalized,filename))continue;
          cacheModelDomain(row.id,filename,row.component_kind);updated++;
        }
      }
      db.exec('COMMIT');
    }catch(cause){db.exec('ROLLBACK');throw cause;}
    return{updated};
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
    const source = requireSource(id), excluded = readExcludedFolders(source.excluded);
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
        checkpoint(); if (isExcludedPath(source.path, full, excluded)) return; let info;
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
            else if(entry.isFile()&&MODEL_EXTENSIONS.has(path.extname(entry.name).toLowerCase())&&!isExcludedPath(source.path,path.join(full,entry.name),excluded)) {const file=path.join(full,entry.name);files.set(keyPath(file),file);progress.discovered=files.size;}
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
            const relativePrefix=path.relative(source.path,requestedPath)+path.sep,prefix=relativeKeyOf(relativePrefix);
            const indexedSubtree=!info&&db.prepare('SELECT id FROM models WHERE source_id=? AND substr(relative_key,1,?)=? LIMIT 1').get(id,prefix.length,prefix);
            const scope=info?.isDirectory()||indexedSubtree?{full:requestedPath,recursive:true}:MODEL_EXTENSIONS.has(extension)?{full:requestedPath,file:true}:!info&&!extension?{full:requestedPath,recursive:true}:{full:path.dirname(requestedPath),recursive:false};
            const key=`${keyPath(scope.full)}:${scope.file?'file':scope.recursive?'tree':'directory'}`;if(dedup.has(key))continue;dedup.add(key);scopes.push(scope);await discover(scope.full,scope.recursive!==false);
          }
        }
        progress.total=files.size;progress.metadata.total=files.size;progress.phase='indexing';await tick(true);
        for(const full of files.values()) {
          checkpoint();const relative=path.relative(source.path,full),relativeKey=relativeKeyOf(relative),extension=path.extname(full).toLowerCase();
          progress.current=relative;
          try {
            const before=await checkedPath(source,full),deps=await dependencies(source,full);
            const old=db.prepare('SELECT * FROM models WHERE source_id=? AND relative_key=?').get(id,relativeKey);
            const sameFile=old?.signature===signature(before),reusable=sameFile&&old.dependency_signature===deps.signature&&old.metadata_revision===2;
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
              const {baseSource,baseConfidence,baseEvidence,metadataSummary,metadataSources,declaredHashes,modelStructure}=detail;
              const {family,familySource,familyEvidence}=classifyModelFamily({...detail,path:full,sourceRoot:source.path});
              const detailJson=JSON.stringify({baseSource,baseConfidence,baseEvidence,metadataSummary,metadataSources,declaredHashes,familySource,familyEvidence,...(modelStructure?{modelStructure}:{})});
              db.prepare(`INSERT INTO models(id,source_id,relative_path,relative_key,name,file,folder,extension,size_bytes,modified_at,signature,group_id,kind,base,format,metadata,trigger_words,metadata_error,availability,hash,hash_status,hash_error,preview_relative,preview_mime,seen_token,metadata_details,hashes,hash_profile_version,family,dependency_signature,metadata_revision,preview_cache)
                VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'available',?,?,?,?,?,?,?,?,?,?,?,2,?)
                ON CONFLICT(source_id,relative_key) DO UPDATE SET relative_path=excluded.relative_path,name=excluded.name,file=excluded.file,folder=excluded.folder,extension=excluded.extension,size_bytes=excluded.size_bytes,modified_at=excluded.modified_at,signature=excluded.signature,group_id=excluded.group_id,kind=excluded.kind,base=excluded.base,format=excluded.format,metadata=excluded.metadata,trigger_words=excluded.trigger_words,metadata_error=excluded.metadata_error,availability='available',hash=excluded.hash,hash_status=excluded.hash_status,hash_error=excluded.hash_error,preview_relative=excluded.preview_relative,preview_mime=excluded.preview_mime,seen_token=excluded.seen_token,metadata_details=excluded.metadata_details,hashes=excluded.hashes,hash_profile_version=excluded.hash_profile_version,family=excluded.family,dependency_signature=excluded.dependency_signature,metadata_revision=excluded.metadata_revision,preview_cache=excluded.preview_cache`).run(
                old?.id||`model_${randomUUID()}`,id,relative,relativeKey,path.basename(full).slice(0,-extension.length),path.basename(full),path.dirname(relative)==='.'?'':path.dirname(relative),extension,Number(after.size),new Date(Number(after.mtimeMs)).toISOString(),signature(after),detail.group||'other',detail.kind||'Model',detail.base||'Unknown',detail.format||extension.slice(1),JSON.stringify(detail.metadata||{}),JSON.stringify(detail.triggerWords||[]),detail.metadataError||'',sameFile?old.hash:'',sameFile?old.hash_status:'idle',sameFile?old.hash_error:'',deps.preview?.relative||null,deps.preview?.mime||null,token,detailJson,sameFile?old.hashes:'[]',sameFile?old.hash_profile_version:0,family,deps.signature,previewCache);
              if(old)progress.updated++;else progress.added++;
            }
            const indexed=db.prepare('SELECT id,kind,group_id FROM models WHERE source_id=? AND relative_key=?').get(id,relativeKey);
            if(indexed){const root=db.prepare('SELECT path,kind FROM component_roots WHERE source_id=? ORDER BY length(path) DESC').all(id).find(root=>inside(root.path,full));cacheModelDomain(indexed.id,full,root?.kind||classifyComponent({kind:indexed.kind,group:indexed.group_id,path:full}));}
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
            // A record inside a folder the person left out is not a missing file: it leaves the list, as leaving the folder out does.
            if(isExcludedPath(source.path,row.relative_path,excluded)){hashEnrichments.delete(row.id);db.prepare('DELETE FROM models WHERE id=?').run(row.id);continue;}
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
  // The folders directly inside one place of a registered folder, with how many models AWIW holds from each and whether it is left out.
  async function listSourceFolders(id, under = '') {
    ensureOpen(); const source = requireSource(id), excluded = readExcludedFolders(source.excluded);
    const base = under ? normalizeExcludedFolders([under])[0] : '', full = path.resolve(source.path, ...base.split('/').filter(Boolean));
    if (!inside(source.path, full)) throw error(400, 'Choose a folder inside the registered folder.');
    let entries = []; try { entries = await fs.readdir(full, { withFileTypes: true }); } catch (cause) { if (cause.code !== 'ENOENT') throw error(400, 'This folder cannot be read.'); }
    const rows = db.prepare('SELECT relative_path FROM models WHERE source_id=?').all(id).map(row => row.relative_path.replaceAll('\\', '/'));
    const folders = entries.filter(entry => entry.isDirectory() && !entry.isSymbolicLink()).map(entry => {
      const relative = base ? base + '/' + entry.name : entry.name;
      return { path: relative, name: entry.name, count: rows.filter(row => isInsideFolder(row, relative) && row.length > relative.length).length, excluded: excluded.some(folder => isInsideFolder(relative, folder)) };
    }).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    return { sourceId: id, under: base, excluded, folders };
  }
  // Leaves folders out of a registered folder: what was read from them is taken out of AWIW (the files stay), and a folder
  // taken back in is read again.
  async function setSourceExcluded(id, list) {
    ensureOpen(); const source = requireSource(id), before = readExcludedFolders(source.excluded), next = normalizeExcludedFolders(list);
    await yieldBackgroundHashes(); ensureOpen();
    if (sourceWork.has(id)) throw error(409, 'Wait for this folder scan or hash before changing what it leaves out.');
    const added = next.filter(folder => !before.some(old => isInsideFolder(folder, old))), back = before.filter(old => !next.some(folder => isInsideFolder(old, folder)));
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('UPDATE sources SET excluded=? WHERE id=?').run(JSON.stringify(next), id);
      if (added.length) for (const row of db.prepare('SELECT id,relative_path FROM models WHERE source_id=?').all(id))
        if (added.some(folder => isInsideFolder(row.relative_path, folder))) { hashEnrichments.delete(row.id); db.prepare('DELETE FROM models WHERE id=?').run(row.id); }
      db.exec('COMMIT');
    } catch (cause) { db.exec('ROLLBACK'); throw cause; }
    emit('source-excluded', id, { excluded: next });
    if (back.length) await scanSource(id, { paths: back.map(folder => path.resolve(source.path, ...folder.split('/'))), trigger: 'manual' }).catch(() => {});
    return sourceDto(requireSource(id));
  }
  async function removeSource(id) {
    ensureOpen(); requireSource(id);
    await yieldBackgroundHashes();ensureOpen();requireSource(id);
    if (sourceWork.has(id)) throw error(409, 'Wait for this folder scan or hash before removing it.');
    for(const row of db.prepare('SELECT id FROM models WHERE source_id=?').all(id))hashEnrichments.delete(row.id);
    const removedSource=sourceDto(requireSource(id));
    db.prepare('DELETE FROM sources WHERE id=?').run(id);
    emit('source-removed', id, {path:removedSource.path}); onActivity({kind:'source',sourceKind:'models',action:'removed',data:removedSource});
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
  function listComponentRoots(){ensureOpen();return db.prepare('SELECT source_id AS sourceId,path,kind FROM component_roots').all().map(row=>({...row}));}
  function setComponentRoot(sourceId,folder,kind){
    ensureOpen();const source=requireSource(sourceId);
    if(typeof folder!=='string'||!path.isAbsolute(folder)||!inside(source.path,folder)||!COMPONENT_KINDS.some(([id])=>id===kind))throw error(400,'Choose a component kind and a folder within its registered source.');
    const normalized=path.resolve(folder);
    db.prepare('INSERT INTO component_roots VALUES(?,?,?,?) ON CONFLICT(path_key) DO UPDATE SET source_id=excluded.source_id,kind=excluded.kind').run(sourceId,normalized,keyPath(normalized),kind);
    // This additive classification does not open files or change identity hashes.
    const roots=db.prepare('SELECT path,kind FROM component_roots WHERE source_id=? ORDER BY length(path) DESC').all(sourceId);
    for(const row of db.prepare('SELECT id,relative_path FROM models WHERE source_id=?').all(sourceId)){
      const full=path.join(source.path,row.relative_path);
      if(inside(normalized,full))cacheModelDomain(row.id,full,roots.find(root=>inside(root.path,full)).kind);
    }
  }
  async function acceptVerifiedHash(proof){
    ensureOpen();
    if(!proof||typeof proof.path!=='string'||!path.isAbsolute(proof.path)||typeof proof.signature!=='string'||!/^[a-f0-9]{64}$/i.test(proof.sha256||''))return false;
    const source=db.prepare('SELECT * FROM sources').all().find(source=>inside(source.path,proof.path));
    if(!source||sourceWork.has(source.id)||source.status!=='ready')return false;
    const relative=path.relative(source.path,proof.path),relativeKey=relativeKeyOf(relative);
    const row=db.prepare('SELECT * FROM models WHERE source_id=? AND relative_key=?').get(source.id,relativeKey);
    if(!row||row.availability!=='available'||row.signature!==proof.signature)return false;
    await validateRoot(source);const stat=await checkedPath(source,proof.path);await validateRoot(source);
    if(signature(stat)!==proof.signature||sourceWork.has(source.id))return false;
    const current=rawModel(row.id);if(!current||current.signature!==proof.signature)return false;
    const roleEvidence=validModelRoleEvidence(proof.roleEvidence,{sha256:proof.sha256});
    const unchanged=current.hash_status==='ready'&&current.hash===proof.sha256.toLowerCase();
    if(unchanged&&!roleEvidence.length)return true;
    const hashes=[{algorithm:'SHA256',digest:proof.sha256.toUpperCase(),status:'ready',source:'verified-cache',error:''}];
    db.exec('BEGIN');
    try {
      if(!unchanged)db.prepare("UPDATE models SET hash=?,hashes=?,hash_profile_version=?,hash_status='ready',hash_error='' WHERE id=? AND signature=?").run(proof.sha256.toLowerCase(),JSON.stringify(hashes),SHA256_PROFILE_VERSION,row.id,proof.signature);
      const saveRole=db.prepare('INSERT INTO model_role_evidence(sha256,evidence_key,data,verified_signature,verified_at) VALUES(?,?,?,?,?) ON CONFLICT(sha256,evidence_key) DO UPDATE SET data=excluded.data,verified_signature=excluded.verified_signature,verified_at=excluded.verified_at');
      for(const evidence of roleEvidence){
        const key=createHash('sha256').update(JSON.stringify([evidence.bundleId,evidence.componentId,evidence.variantId,evidence.role,evidence.usage])).digest('hex');
        saveRole.run(evidence.sha256,key,JSON.stringify(evidence),proof.signature,new Date().toISOString());
      }
      db.exec('COMMIT');
    } catch(cause){db.exec('ROLLBACK');throw cause;}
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
    // A model moved into a folder the person left out would be listed there and then shown as missing by the next read.
    if(isExcludedPath(s.path,target,readExcludedFolders(s.excluded)))throw error(409,'This folder is left out of the model library. Choose another folder, or bring it back in first.');
    const relative=path.relative(s.path,target),relativeKey=relativeKeyOf(relative);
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
    const relative=path.relative(source.path,nextPath),relativeKey=relativeKeyOf(relative);
    const collision=db.prepare('SELECT id FROM models WHERE source_id=? AND relative_key=? AND id<>?').get(sourceId,relativeKey,modelId);if(collision)throw error(409,'The destination is already indexed as another model.');
    const snapshot=action==='restore'?safeJson(db.prepare('SELECT data FROM model_action_snapshots WHERE model_id=?').get(modelId)?.data,row):row;
    const details=safeJson(snapshot.metadata_details,{}),classification=classifyModelFamily({group:snapshot.group_id,path:nextPath,sourceRoot:source.path,base:snapshot.base,metadata:safeJson(snapshot.metadata,{}),...details});
    const deps=await dependencies(source,nextPath),preview=deps.preview,extension=path.extname(nextPath).toLowerCase();
    db.exec('BEGIN IMMEDIATE');try{
      db.prepare(`UPDATE models SET source_id=?,relative_path=?,relative_key=?,name=?,file=?,folder=?,extension=?,size_bytes=?,modified_at=?,signature=?,availability='available',hash=?,hashes=?,hash_status=?,hash_profile_version=?,hash_error='',preview_relative=?,preview_mime=?,family=?,metadata_details=? WHERE id=?`).run(sourceId,relative,relativeKey,path.basename(nextPath,extension),path.basename(nextPath),path.dirname(relative)==='.'?'':path.dirname(relative),extension,Number(info.size),new Date(Number(info.mtimeMs)).toISOString(),signature(info),snapshot.hash,snapshot.hashes,snapshot.hash_status,snapshot.hash_profile_version,preview?.relative||null,preview?.mime||null,classification.family,JSON.stringify({...details,...classification}),modelId);
      const componentRoot=db.prepare('SELECT path,kind FROM component_roots WHERE source_id=? ORDER BY length(path) DESC').all(sourceId).find(root=>inside(root.path,nextPath));
      cacheModelDomain(modelId,nextPath,componentRoot?.kind||classifyComponent({kind:snapshot.kind,group:snapshot.group_id,path:nextPath}));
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
  // AutoV1 reads 64 KiB at 1 MiB, so a whole folder gets a provisional
  // Civitai lookup in seconds. It is a lookup hint, never a verified identity:
  // nothing is stored here and the full SHA-256 pass still decides the match.
  async function quickFingerprint(id, {signal}={}) {
    ensureOpen();signal?.throwIfAborted();
    const row=rawModel(id);if(!row)throw error(404,'The model is not indexed.');
    const source=requireSource(row.source_id);
    if(source.status!=='ready'||row.availability!=='available')throw error(409,'Scan this folder successfully before reading the file.');
    if(row.size_bytes<QUICK_FINGERPRINT_OFFSET+QUICK_FINGERPRINT_LENGTH)return null;
    const full=path.join(source.path,row.relative_path);let handle;
    try{
      await validateRoot(source);await checkedPath(source,full);
      handle=await fs.open(full,constants.O_RDONLY|(constants.O_NOFOLLOW||0));
      const before=await handle.stat({bigint:true});
      if(!before.isFile()||signature(before)!==row.signature)throw error(409,'The file changed. Scan the folder again.');
      const buffer=Buffer.alloc(QUICK_FINGERPRINT_LENGTH),{bytesRead}=await handle.read(buffer,0,QUICK_FINGERPRINT_LENGTH,QUICK_FINGERPRINT_OFFSET);
      if(bytesRead!==QUICK_FINGERPRINT_LENGTH||signature(await handle.stat({bigint:true}))!==row.signature)throw error(409,'The file changed. Scan the folder again.');
      signal?.throwIfAborted();
      return {algorithm:'AutoV1',digest:createHash('sha256').update(buffer).digest('hex').slice(0,8).toUpperCase(),signature:row.signature};
    }finally{await handle?.close().catch(()=>{});}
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
  return { activitySources:()=>db.prepare('SELECT id,name,path,progress FROM sources').all().map(s=>({...s,progress:JSON.parse(s.progress||'null'),sourceKind:'models'})), listSources, addSource, setSourceAutoSync, listSourceFolders, setSourceExcluded, subscribe, scanSource, pauseScan, cancelScan:pauseScan, resumeScan, reconcileSources, setSourceWatchState:(id,value)=>sourceWatches.set(id,typeof value==='object'&&value!==null?{enabled:Boolean(value.enabled),watching:Boolean(value.watching),status:value.status||'off',error:value.error||''}:{enabled:Boolean(value),watching:Boolean(value),status:value?'watching':'off',error:''}), removeSource, removeModelRecord, getDeletionAsset, acquireDeletionLease, acquireAssetLease, assertMoveDestination, commitDeletion, getDeletionReceipt, listModels, listResourceModels, classifyVoicePackage, listComponentRoots, setComponentRoot, acceptVerifiedHash, waitForScan, findModelsBySha256, findModelIdentityCandidates, findModelPurposeCandidates, attachCivitaiMetadata, attachProvenanceMetadata, getModelMetadataRevision, getModel, hashModel, quickFingerprint, waitForHash, yieldBackgroundHashes, isForegroundBusy, canStartBackgroundHash, previewFile, isSourceBusy, acquireSourceLease, getFileActionModel, getFileActionReceipt, invalidateFileActionModel, commitFileAction, close };
}
