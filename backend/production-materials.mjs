import { DatabaseSync } from 'node:sqlite';
import { lstat, realpath } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { createDirectorProductionHistoryArchiveReader } from './director-history-store.mjs';
import { directorMcpExecutionDigest as digest } from './director-mcp-fingerprint.mjs';
import { createProductionCopyVerifier } from './production-copy-verification.mjs';

const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/;
const MAX_NODES = 256;
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const json = (value, fallback = null) => { try { return typeof value === 'string' ? JSON.parse(value) : value ?? fallback; } catch { return fallback; } };
const text = (value, limit = 2000) => typeof value === 'string' ? value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').slice(0, limit) : '';
const nodeId = (kind, value = '') => `${kind}_${digest(String(value)).slice(0, 24)}`;
const assetUrl = id => `/api/gallery/images/${encodeURIComponent(id)}/file`;
const safeUrl = value => typeof value === 'string' && /^\/api\/(?:gallery\/images\/[^/?#]+\/(?:file|thumbnail)|comfy\/environments\/[^/?#]+\/video\/sources\/[^/?#]+\/file)(?:\?[^#]*)?$/.test(value) ? value : undefined;
const mediaType = format => /^(?:mp4|webm|mov|avi|mkv|m4v|webp-video)$/i.test(format || '') ? 'video' : /^(?:wav|mp3|flac|ogg|m4a|aac|opus)$/i.test(format || '') ? 'audio' : 'image';
const has = (db, table) => Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table));
const listRows = (db, table, query) => has(db, table) ? db.prepare(query).all() : [];
const sameSource = (left, right) => digest(left ?? null) === digest(right ?? null);
const sortJson = rows => rows.map(row => JSON.stringify(row)).sort().map(row => JSON.parse(row));
const revisionPin = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value) ? value : null;
const signaturePin = asset => asset?.signature ? digest({ kind: 'recorded-file-signature', signature: asset.signature }) : null;
const sourceRange = duration => Number.isFinite(duration) && duration > 0 ? { start: 0, end: duration } : null;
function projectedPins(value) {
  return Object.fromEntries(Object.entries(value).flatMap(([key, item]) => {
    if (item === null) return [[key, null]];
    if (key === 'shotIds') return [[key, Array.isArray(item) ? item.filter(id => ID.test(id || '')) : []]];
    if (key === 'range') return [[key, Number.isFinite(item?.start) && Number.isFinite(item?.end) && item.start >= 0 && item.end > item.start ? { start: item.start, end: item.end } : null]];
    if (typeof item === 'string' && ID.test(item)) return [[key, item]];
    return [];
  }));
}

// Search structured identifiers only. Human story/prompt text is neither
// interpreted as an asset reference nor copied into a deletion preview.
function retainedUsage(db, excludingWorkId) {
  const keys = ['assetId', 'galleryId', 'sourceAssetId', 'sourceId', 'promptId', 'operationId', 'candidateOperationId', 'sourceRevision'];
  const result = [], tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'director_%'").all();
  for (const { name } of tables) {
    if (!/^director_[A-Za-z0-9_]+$/.test(name) || ['director_work_deletions', 'director_work_delete_receipts', 'director_work_retained_links'].includes(name)) continue;
    const columns = new Set(db.prepare(`PRAGMA table_info(${name})`).all().map(column => column.name));
    const owner = name === 'director_projects' ? 'id' : columns.has('project_id') ? 'project_id' : null;
    const payload = columns.has('payload') ? 'payload' : columns.has('input_json') ? 'input_json' : null;
    if (!owner || !payload) continue;
    const rows = db.prepare(`SELECT t.${owner} AS workId,j.key AS field,j.atom AS value FROM ${name} t,json_tree(t.${payload}) j
      WHERE t.${owner}<>? AND j.type='text' AND j.key IN (${keys.map(() => '?').join(',')})`).all(excludingWorkId, ...keys);
    result.push(...rows);
  }
  return sortJson([...new Map(result.map(row => [JSON.stringify([row.workId, row.field, row.value]), { ...row }])).values()]);
}
function completedRetainedLinks(db) {
  if (!has(db, 'director_work_deletions')) return [];
  return db.prepare("SELECT project_id,payload FROM director_work_deletions WHERE status='completed' ORDER BY id").all().flatMap(row => {
    const receipt = json(row.payload);
    if (receipt?.status !== 'completed' || receipt.workId !== row.project_id || !Array.isArray(receipt.retainedLinks)) return [];
    return receipt.retainedLinks.slice(0, 200000).filter(link => link && link.workId === row.project_id && ID.test(link.assetId || '')
      && typeof link.signature === 'string' && link.signature.length > 0 && link.signature.length <= 2000
      && typeof link.role === 'string' && link.role.length > 0 && link.role.length <= 100
      && typeof link.generated === 'boolean' && typeof link.final === 'boolean' && typeof link.proof === 'string' && link.proof.length > 0 && link.proof.length <= 16000)
      .map(link => ({ assetId: link.assetId, signature: link.signature, workId: link.workId, role: link.role, generated: link.generated, final: link.final, proof: link.proof }));
  });
}

function operationRows(db, workId) {
  if (!has(db, 'director_external_operations')) return [];
  return db.prepare(`SELECT id,project_id,shot_id,candidate_id,status,updated_at,json_extract(payload,'$.statusVersion') AS status_version,
    json_extract(payload,'$.projectId') AS owner_id,json_extract(payload,'$.snapshotFingerprint') AS fingerprint,
    json_extract(payload,'$.snapshot.environmentId') AS environment_id,
    json_extract(payload,'$.receipt') AS receipt,
    json_object('environmentId',json_extract(payload,'$.result.environmentId'),'promptId',json_extract(payload,'$.result.promptId'),
      'fileIndex',json_extract(payload,'$.result.fileIndex'),'sourceRevision',json_extract(payload,'$.result.measurement.revision'),
      'duration',json_extract(payload,'$.result.measurement.duration')) AS result
    FROM director_external_operations ${workId ? 'WHERE project_id=?' : ''} ORDER BY rowid`)
    .all(...(workId ? [workId] : [])).map(row => ({ ...row, receipt: json(row.receipt), result: json(row.result) }));
}
function assemblyRows(db, workId) {
  if (!has(db, 'director_external_film_operations')) return [];
  return db.prepare(`SELECT id,project_id,status,json_extract(payload,'$.statusVersion') AS status_version,json_extract(payload,'$.projectId') AS owner_id,
    json_extract(payload,'$.snapshot.environmentId') AS environment_id,
    json_extract(payload,'$.snapshot.clips') AS clips,json_extract(payload,'$.compiled.timeMap') AS time_map,
    json_extract(payload,'$.result.assetId') AS asset_id,json_extract(payload,'$.result.saveStatus') AS save_status,
    json_extract(payload,'$.result.sourceRevision') AS source_revision,
    json_extract(payload,'$.result.measurement.duration') AS duration,json_extract(payload,'$.updatedAt') AS updated_at
    FROM director_external_film_operations ${workId ? 'WHERE project_id=?' : ''} ORDER BY rowid`)
    .all(...(workId ? [workId] : [])).map(row => ({ ...row, clips: json(row.clips, []), time_map: json(row.time_map, []) }));
}
function deliveries(db, workId) {
  if (!has(db, 'director_external_deliveries')) return [];
  return db.prepare(`SELECT id,project_id,json_extract(payload,'$.assetId') AS asset_id,
    json_extract(payload,'$.renderOperationId') AS operation_id,json_extract(payload,'$.completed') AS completed,
    json_extract(payload,'$.kind') AS kind,json_extract(payload,'$.sourceRevision') AS source_revision
    FROM director_external_deliveries ${workId ? 'WHERE project_id=?' : ''} ORDER BY rowid`)
    .all(...(workId ? [workId] : []));
}
function adoptedRows(db, workId) {
  if (!has(db, 'director_external_film_candidates')) return [];
  return db.prepare(`SELECT id,project_id,candidate_id,json_extract(payload,'$.projectId') AS owner_id,
    json_extract(payload,'$.shotId') AS shot_id,json_extract(payload,'$.status') AS status,
    json_extract(payload,'$.source.assetId') AS asset_id,json_extract(payload,'$.source.kind') AS source_kind
    FROM director_external_film_candidates ${workId ? 'WHERE project_id=?' : ''} ORDER BY rowid`)
    .all(...(workId ? [workId] : [])).filter(row => row.source_kind === 'asset' && ID.test(row.asset_id || ''));
}
function projectRows(db) {
  return listRows(db, 'director_projects', `SELECT id,updated_at,json_extract(payload,'$.revision') AS revision,
    json_extract(payload,'$.id') AS owner_id,json_extract(payload,'$.name') AS title,
    json_extract(payload,'$.genre') AS genre,json_extract(payload,'$.environmentId') AS environment_id,
    json_extract(payload,'$.deletedAt') AS deleted_at,
    json_extract(payload,'$.authoring.production.stopped') AS stopped,
    json_extract(payload,'$.authoring.film.currentRenderOperationId') AS current_render_id,
    json_extract(payload,'$.authoring.film.currentDeliveryId') AS current_delivery_id,
    json_array_length(json_extract(payload,'$.references')) AS reference_count,
    json_array_length(json_extract(payload,'$.plan.shots')) AS scene_count
    FROM director_projects ORDER BY updated_at DESC,rowid DESC`).filter(row => row.id === row.owner_id && ID.test(row.id));
}
function currentFullAssembly(db, work, assembly) {
  if (work.current_render_id !== assembly.id || assembly.status !== 'succeeded' || assembly.save_status !== 'saved') return false;
  const shots = db.prepare("SELECT json_extract(value,'$.id') AS id FROM director_projects,json_each(json_extract(payload,'$.plan.shots')) WHERE director_projects.id=?").all(work.id);
  const row = db.prepare("SELECT json_extract(payload,'$.authoring.film.placements') AS placements FROM director_projects WHERE id=?").get(work.id);
  const placements = json(row?.placements, []), clips = assembly.clips;
  return shots.length > 0 && placements.length === shots.length && clips.length === placements.length && clips.every((clip, index) => {
    const placement = placements[index];
    return clip.shotId === shots[index].id && clip.placementId === placement.id && clip.shotId === placement.shotId
      && clip.candidateOperationId === placement.operationId && clip.sourceRevision === placement.sourceRevision
      && clip.sourceIn === placement.sourceIn && clip.sourceOut === placement.sourceOut && sameSource(clip.source, placement.source);
  });
}
function historicalPartialAssembly(db, assembly) {
  if (!has(db, 'director_authoring_requests') || !assembly.clips.length) return false;
  const admission = db.prepare("SELECT applied_revision FROM director_authoring_requests WHERE project_id=? AND operation_id=? AND kind='film-render' ORDER BY applied_revision LIMIT 1").get(assembly.project_id, assembly.id);
  if (!admission) return false;
  // A later plan cannot retrospectively turn an old full result into a prefix.
  // Existing-shot patches cannot add/remove/reorder shots, so the last full
  // authored plan at admission supplies the exact historical shot order.
  const rows = db.prepare(`SELECT json_extract(value,'$.id') AS id FROM json_each((
    SELECT json_extract(input_json,'$.plan.shots') FROM director_authoring_requests
    WHERE project_id=? AND kind='plan-save' AND applied_revision<=? AND json_type(input_json,'$.plan.shots')='array'
    ORDER BY applied_revision DESC LIMIT 1))`).all(assembly.project_id, admission.applied_revision);
  return assembly.clips.length < rows.length && assembly.clips.every((clip, index) => clip.shotId === rows[index].id);
}
function assetFields(asset) {
  if (!asset || !ID.test(asset.id || '')) return {};
  return { assetId: asset.id, mediaType: asset.mediaType || mediaType(asset.format),
    thumbnailUrl: safeUrl(asset.thumbnailUrl), mediaUrl: safeUrl(asset.mediaUrl) || assetUrl(asset.id) };
}

/** Read-only projection of retained owners. It neither starts Director nor imports/moves media. */
export function createProductionMaterials({ dataDir, gallery, getJobs = () => [], getAssetUsage = () => [] } = {}) {
  if (typeof dataDir !== 'string' || !gallery || typeof gallery.productionCatalog !== 'function') throw new TypeError('Provide production storage and the read-only Gallery catalog.');
  const directory = resolve(dataDir, 'director'), filename = join(directory, 'director.sqlite3');
  const copyVerifier = createProductionCopyVerifier({ dataDir });
  let closed = false;
  async function read(callback, onStage) {
    if (closed) throw fail(503, 'Production materials are closed.');
    const report = (stage, started) => { if (typeof onStage === 'function') try { onStage(stage, Math.max(0, performance.now() - started)); } catch { /* Diagnostic failures do not change file authority. */ } };
    let info;
    let stageStarted = performance.now();
    try { info = await lstat(filename); } catch (error) { if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return callback(null); throw error; }
    finally { report('storageStat', stageStarted); }
    stageStarted = performance.now();
    if (!info.isFile() || info.isSymbolicLink() || resolve(await realpath(directory)) !== directory || resolve(await realpath(filename)) !== filename)
      throw fail(403, 'Production material storage moved or is redirected.');
    report('storageRealpath', stageStarted);
    stageStarted = performance.now();
    const db = new DatabaseSync(filename, { readOnly: true });
    report('databaseOpen', stageStarted);
    try { return await callback(db); } finally { stageStarted = performance.now(); db.close(); report('databaseClose', stageStarted); }
  }
  async function projection(db, workId, onStage) {
    if (!db) return { works: [], operations: [], assemblies: [], deliveryRows: [], assets: new Map(), links: [] };
    const measured = (stage, read) => {
      if (typeof onStage !== 'function') return read();
      const started = performance.now(), finish = () => { try { onStage(stage, Math.max(0, performance.now() - started)); } catch { /* Diagnostics cannot affect retained ownership. */ } };
      try { const value = read(); if (value && typeof value.then === 'function') return value.finally(finish); finish(); return value; }
      catch (error) { finish(); throw error; }
    };
    // A recoverable work deletion changes its browse location, not ownership
    // of its generated media. Retain those proofs while it is in Trash.
    const works = measured('projects', () => projectRows(db).filter(work => !workId || work.id === workId));
    const workMap = new Map(works.map(work => [work.id, work]));
    const operations = measured('operations', () => operationRows(db, workId).filter(row => row.owner_id === row.project_id && workMap.has(row.project_id)));
    const assemblies = measured('assemblies', () => assemblyRows(db, workId).filter(row => row.owner_id === row.project_id && workMap.has(row.project_id)));
    const deliveryRows = measured('deliveries', () => deliveries(db, workId).filter(row => workMap.has(row.project_id)));
    const adopted = measured('adopted', () => adoptedRows(db, workId).filter(row => row.owner_id === row.project_id && workMap.has(row.project_id)));
    const native = await measured('getJobs', () => getJobs()), jobs = Array.isArray(native) ? native : native?.jobs || [], retainedLinks = measured('retainedLinks', () => completedRetainedLinks(db));
    const jobsByPrompt=new Map();
    for(const job of jobs){let environment=jobsByPrompt.get(job.environmentId);if(!environment){environment=new Map();jobsByPrompt.set(job.environmentId,environment);}if(!environment.has(job.promptId))environment.set(job.promptId,job);}
    const registrations = new Map(), imageRegistrations = [], assetIds = new Set([...assemblies.map(row => row.asset_id), ...adopted.map(row => row.asset_id), ...retainedLinks.map(row => row.assetId)].filter(id => ID.test(id || '')));
    for (const op of operations) {
      const result = op.result, receipt = op.receipt;
      if (op.status !== 'succeeded' || !/^[a-f0-9]{64}$/.test(op.fingerprint || '') || !result || !receipt || !Number.isSafeInteger(result.fileIndex) || result.fileIndex < 0) continue;
      const job = jobsByPrompt.get(result.environmentId)?.get(result.promptId);
      const owner = job?.directorOwner;
      const expected = digest({ domain: 'director-external-video-v1', workId: op.project_id, operationId: op.id, snapshotFingerprint: op.fingerprint });
      if (!job || !owner || owner.workId !== op.project_id || owner.operationId !== op.id || owner.fingerprint !== expected
        || job.requestId !== op.id || job.requestFingerprint !== expected || job.environmentId !== op.environment_id
        || receipt.environmentId !== job.environmentId || receipt.promptId !== job.promptId
        || job.mcpComposerRequest !== true || job.mcpComposerKind !== 'video' || job.origin !== 'composer-video') continue;
      const registration = job.assetRegistrations?.[result.fileIndex];
      if (registration?.status !== 'complete' || !ID.test(registration.assetId || '') || registration.environmentId !== job.environmentId
        || registration.promptId !== job.promptId || registration.fileIndex !== result.fileIndex) continue;
      registrations.set(op.id, registration); assetIds.add(registration.assetId);
    }
    for (const job of jobs) {
      const binding = job.productionMaterial, registration = job.mcpImageAsset;
      if (job.mcpImageRequest !== true || job.status !== 'complete' || job.outputsFinalized !== true
        || binding?.authority !== 'production-materials-owner-v1' || binding.version !== 1 || binding.role !== 'reference'
        || !workMap.has(binding.workId) || binding.requestId !== job.requestId || binding.requestFingerprint !== job.requestFingerprint
        || !Number.isSafeInteger(binding.projectRevision) || binding.projectRevision < 1 || !/^[a-f0-9]{64}$/.test(binding.requestFingerprint || '')
        || !ID.test(registration?.assetId || '') || !registration.signature || !Number.isSafeInteger(registration.fileIndex) || registration.fileIndex < 0) continue;
      assetIds.add(registration.assetId); imageRegistrations.push({ job, binding, registration });
    }
    const catalog = await measured('catalog', () => gallery.productionCatalog({ assetIds: [...assetIds] }));
    const assets = new Map((catalog.items || []).map(item => [item.id, item]));
    const generated = new Map((catalog.videoGenerations || []).map(item => [item.assetId, item]));
    const films = new Map((catalog.directorFilms || []).map(item => [item.assetId, item]));
    const links = retainedLinks.filter(row => (!workId || row.workId === workId) && assets.get(row.assetId)?.signature === row.signature);
    for (const row of adopted) row.asset = assets.get(row.asset_id);
    for (const op of operations) {
      const registration = registrations.get(op.id), asset = registration && assets.get(registration.assetId), generation = asset && generated.get(asset.id);
      if (!asset || !generation || !asset.signature || generation.signature !== asset.signature || generation.environmentId !== op.result.environmentId
        || generation.promptId !== op.result.promptId || generation.fileIndex !== op.result.fileIndex) continue;
      op.asset = asset;
      links.push({ assetId: asset.id, signature: asset.signature, workId: op.project_id, role: 'scene-take', generated: true, final: false,
        proof: 'director-native-owner-and-current-gallery-generation-v1' });
    }
    for (const item of imageRegistrations) {
      const asset = assets.get(item.registration.assetId);
      if (!asset || asset.signature !== item.registration.signature) continue;
      item.asset = asset;
      links.push({ assetId: asset.id, signature: asset.signature, workId: item.binding.workId, role: 'generated-reference', generated: true, final: false,
        proof: 'production-materials-owned-image-request-v1' });
    }
    const eligibleAssemblies = [];
    for (const assembly of assemblies) {
      const asset = assets.get(assembly.asset_id), film = films.get(assembly.asset_id);
      if (!asset || assembly.status !== 'succeeded' || assembly.save_status !== 'saved' || film?.projectId !== assembly.project_id || film.exportId !== assembly.id) continue;
      assembly.asset = asset;
      assembly.final = deliveryRows.some(row => row.operation_id === assembly.id && row.asset_id === asset.id && row.source_revision === assembly.source_revision
        && (row.completed === 1 || row.kind === 'production-result')) || currentFullAssembly(db, workMap.get(assembly.project_id), assembly);
      assembly.partial = !assembly.final && historicalPartialAssembly(db, assembly);
      eligibleAssemblies.push({ assembly, asset });
    }
    const verifyCopy = copyVerifier.forProjection();
    const verifiedCopies = await measured('verifiedCopiesWall', () => Promise.all(eligibleAssemblies.map(({ assembly, asset }) => assembly.partial
      ? measured('verifiedCopies', () => verifyCopy(assembly, asset)) : false)));
    for (const [index, { assembly, asset }] of eligibleAssemblies.entries()) {
      const verifiedCopy = verifiedCopies[index];
      // Only a historically proven prefix with its exact retained saved copy
      // is hidden. A missing completion flag is never partial-film evidence.
      links.push({ assetId: asset.id, signature: asset.signature, workId: assembly.project_id, role: assembly.final ? 'final-result' : 'assembly-preview',
        generated: Boolean(verifiedCopy), final: Boolean(assembly.final), proof: verifiedCopy ? 'director-saved-prefix-owner-and-signature-v1' : 'director-export-owner-only-v1' });
    }
    return { works, operations, assemblies, deliveryRows, adopted, assets, links, jobs, imageRegistrations: imageRegistrations.filter(item => item.asset) };
  }
  async function validateCreationContext(context, { environmentId, requestId, requestFingerprint } = {}) {
    if (!context || typeof context !== 'object' || Array.isArray(context) || Object.keys(context).some(key => !['workId', 'expectedRevision', 'role', 'shotId', 'materialId'].includes(key))
      || !ID.test(context.workId || '') || !Number.isSafeInteger(context.expectedRevision) || context.expectedRevision < 1 || context.role !== 'reference'
      || ['shotId', 'materialId'].some(key => context[key] !== undefined && !ID.test(context[key]))
      || !ID.test(environmentId || '') || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(requestId || '') || !/^[a-f0-9]{64}$/.test(requestFingerprint || ''))
      throw fail(400, 'Use a current work, reference role and owned generation request.');
    return read(db => {
      if (!db || !has(db, 'director_projects')) throw fail(404, 'This production work could not be found.');
      const row = db.prepare(`SELECT json_extract(payload,'$.id') AS id,json_extract(payload,'$.revision') AS revision,
        json_extract(payload,'$.environmentId') AS environment_id,json_extract(payload,'$.deletedAt') AS deleted_at FROM director_projects WHERE id=?`).get(context.workId);
      if (!row || row.id !== context.workId || row.deleted_at) throw fail(404, 'This production work could not be found.');
      if (row.revision !== context.expectedRevision) throw fail(409, 'This production work changed. Read its current revision before generating its reference.');
      if (row.environment_id !== environmentId) throw fail(403, 'Generate the reference in this work’s registered environment.');
      if (context.shotId && !db.prepare("SELECT 1 FROM director_projects,json_each(json_extract(payload,'$.plan.shots')) WHERE director_projects.id=? AND json_extract(value,'$.id')=?").get(context.workId, context.shotId)) throw fail(403, 'This shot does not belong to the production work.');
      if (context.materialId) {
        const registered = ['characters', 'locations', 'materials'].some(kind => db.prepare(`SELECT 1 FROM director_projects,json_each(json_extract(payload,'$.story.${kind}')) WHERE director_projects.id=? AND json_extract(value,'$.id')=?`).get(context.workId, context.materialId));
        if (!registered) throw fail(403, 'This material does not belong to the production work.');
      }
      return { version: 1, workId: context.workId, projectRevision: row.revision, role: 'reference',
        ...(context.shotId ? { shotId: context.shotId } : {}), ...(context.materialId ? { materialId: context.materialId } : {}),
        requestId, requestFingerprint, authority: 'production-materials-owner-v1' };
    });
  }
  async function deletionPlan(workId) {
    if (!ID.test(workId || '')) throw fail(404, 'This production work could not be found.');
    return read(async db => {
      if (!db) throw fail(404, 'This production work could not be found.');
      const data = await projection(db), work = data.works.find(row => row.id === workId);
      if (!work) throw fail(404, 'This production work could not be found.');
      // On-demand full identity catalog enables alias protection. It contains
      // no filesystem paths and is never loaded by normal application startup.
      const catalog = await gallery.productionCatalog(), assets = new Map((catalog.items || []).map(asset => [asset.id, asset]));
      const usage = retainedUsage(db, workId), byField = field => new Set(usage.filter(row => row.field === field).map(row => row.value));
      const usedAssets = new Set([...byField('assetId'), ...byField('galleryId'), ...byField('sourceAssetId')]), usedPrompts = byField('promptId'), usedOperations = new Set([...byField('operationId'), ...byField('candidateOperationId')]), usedRevisions = byField('sourceRevision');
      const uncertainImageReferences = usage.some(row => row.field === 'sourceId' && ID.test(row.value));
      const outsideUsage = await getAssetUsage(), outsideRows = outsideUsage instanceof Set ? [...outsideUsage] : Array.isArray(outsideUsage) ? outsideUsage : outsideUsage?.assetIds instanceof Set ? [...outsideUsage.assetIds] : outsideUsage?.assetIds;
      if (!Array.isArray(outsideRows)) throw fail(503, 'Other saved-work references could not be checked. Retry this review before deleting generated files.');
      const outsideAssets = new Set(outsideRows.map(row => typeof row === 'string' ? row : row?.assetId).filter(value => ID.test(value || '')));
      const outsidePromptRows = outsideUsage?.promptIds instanceof Set ? [...outsideUsage.promptIds] : outsideUsage?.promptIds || [];
      if (!Array.isArray(outsidePromptRows)) throw fail(503, 'Other saved-job references could not be checked. Retry this review before deleting generated files.');
      const outsidePrompts = new Set(outsidePromptRows.filter(value => typeof value === 'string' && value.length > 0 && value.length <= 200));
      const outsideComplete = outsideUsage?.complete !== false;
      const ownLinks = data.links.filter(row => row.workId === workId), linked = new Map();
      for (const link of ownLinks) { const rows = linked.get(link.assetId) || []; rows.push(link); linked.set(link.assetId, rows); }
      const usedByThisWork = new Set([...ownLinks.map(row => row.assetId), ...data.adopted.filter(row => row.project_id === workId).map(row => row.asset_id),
        ...data.assemblies.filter(row => row.project_id === workId).map(row => row.asset_id)].filter(value => ID.test(value || '')));
      const knownGenerationAssets = new Set();
      for (const job of data.jobs || []) {
        const ids = job.directorOwner?.workId === workId ? Object.values(job.assetRegistrations || {}).map(row => row?.assetId)
          : job.productionMaterial?.workId === workId ? [job.mcpImageAsset?.assetId] : [];
        for (const assetId of ids) if (ID.test(assetId || '')) { knownGenerationAssets.add(assetId); usedByThisWork.add(assetId); }
      }
      // Asset references embedded in placements, audio cues and archived work
      // structures are preserved even when no generation ownership exists.
      for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'director_%'").all()) {
        if (!/^director_[A-Za-z0-9_]+$/.test(name) || ['director_work_deletions', 'director_work_delete_receipts', 'director_work_retained_links'].includes(name)) continue;
        const columns = new Set(db.prepare(`PRAGMA table_info(${name})`).all().map(column => column.name));
        const owner = name === 'director_projects' ? 'id' : columns.has('project_id') ? 'project_id' : null;
        const payload = columns.has('payload') ? 'payload' : columns.has('input_json') ? 'input_json' : null;
        if (!owner || !payload) continue;
        for (const row of db.prepare(`SELECT j.atom AS assetId FROM ${name} t,json_tree(t.${payload}) j WHERE t.${owner}=? AND j.type='text' AND j.key IN ('assetId','galleryId','sourceAssetId')`).all(workId))
          if (ID.test(row.assetId || '')) usedByThisWork.add(row.assetId);
      }
      const aliasRows = typeof gallery.productionAliases === 'function' ? await gallery.productionAliases({ assetIds: [...usedByThisWork] }) : [];
      if (!Array.isArray(aliasRows)) throw fail(503, 'Saved-file aliases could not be checked. Retry this review before deleting generated files.');
      const aliases = new Map(aliasRows.map(row => [row.assetId, row]));
      const eligible = [], preserved = [];
      for (const assetId of [...usedByThisWork].sort()) {
        const asset = assets.get(assetId), rows = linked.get(assetId) || [], owned = rows.find(row => row.generated && !row.final);
        const role = rows.find(row => row.final)?.role || owned?.role || rows[0]?.role || 'linked-existing-asset';
        const entry = { assetId, signature: asset?.signature || rows[0]?.signature || '', role, name: text(asset?.title || asset?.file, 200) || assetId };
        let reason;
        if (!asset || asset.availability !== 'available') reason = 'asset-unavailable';
        else if (data.links.some(row => row.assetId === assetId && row.signature === asset.signature && row.final)) reason = 'final-result-preserved';
        else if (!owned || owned.signature !== asset.signature) reason = rows.length || knownGenerationAssets.has(assetId) ? 'generation-ownership-unconfirmed' : 'existing-or-borrowed-asset';
        else if (data.links.some(row => row.workId !== workId && row.assetId === assetId && row.signature === asset.signature && row.generated)) reason = 'generated-or-owned-by-another-work';
        else if (usedAssets.has(assetId)) reason = 'used-by-another-work';
        else if (outsideAssets.has(assetId)) reason = 'used-by-another-saved-work';
        else if (!outsideComplete) reason = 'other-saved-work-usage-unconfirmed';
        else if ((catalog.items || []).some(other => other.id !== assetId && other.signature === asset.signature)) reason = 'gallery-file-alias';
        else if (!aliases.has(assetId) || aliases.get(assetId).signature !== asset.signature || !Array.isArray(aliases.get(assetId).aliases)) reason = 'file-alias-check-unavailable';
        else if (aliases.get(assetId).aliases.some(row => row.assetId !== assetId)) reason = 'gallery-file-alias';
        else if (role === 'generated-reference' && uncertainImageReferences) reason = 'other-reference-origin-unconfirmed';
        else {
          const native = data.operations.find(op => op.project_id === workId && op.asset?.id === assetId);
          const image = data.imageRegistrations.find(item => item.binding.workId === workId && item.asset?.id === assetId);
          if (native && (usedPrompts.has(native.result.promptId) || outsidePrompts.has(native.result.promptId) || usedOperations.has(native.id) || usedRevisions.has(native.result.sourceRevision))
            || image && (usedPrompts.has(image.job.promptId) || outsidePrompts.has(image.job.promptId) || usedRevisions.has(image.job.sourceRevision))) reason = 'source-used-by-another-work';
        }
        if (reason) preserved.push({ ...entry, reason }); else eligible.push(entry);
      }
      const removed = new Set(eligible.map(row => row.assetId));
      const retainedLinks = ownLinks.filter(row => !removed.has(row.assetId) && assets.get(row.assetId)?.signature === row.signature);
      const dependencyDigest = digest({ version: 1, work: [work.id, work.revision, work.deleted_at],
        workVersions: sortJson(data.works.map(row => [row.id, row.revision, row.deleted_at])),
        catalog: sortJson((catalog.items || []).map(row => [row.id, row.signature, row.availability || null])),
        ownerLinks: sortJson(data.links), usage, outsideAssets: [...outsideAssets].sort(), outsidePrompts: [...outsidePrompts].sort(), outsideComplete, aliases: sortJson(aliasRows),
        jobs: sortJson((data.jobs || []).map(job => ({ environmentId: job.environmentId, promptId: job.promptId, requestId: job.requestId,
          requestFingerprint: job.requestFingerprint, directorOwner: job.directorOwner || null, productionMaterial: job.productionMaterial || null,
          mcpImageAsset: job.mcpImageAsset || null, assetRegistrations: job.assetRegistrations || null }))), eligible, preserved });
      return { work: { id: work.id, revision: work.revision, deletedAt: work.deleted_at || null, title: text(work.title, 180) || work.id },
        eligible, preserved, retainedLinks, allLinks: ownLinks.filter(row => assets.get(row.assetId)?.signature === row.signature), dependencyDigest };
    });
  }
  const links = ({ onStage } = {}) => read(async db => (await projection(db, undefined, onStage)).links, onStage);
  const referenceUsage = () => read(async db => {
    if (!db) return { assetIds: new Set(), promptIds: new Set(), complete: true };
    const usage = retainedUsage(db, ''), kept = completedRetainedLinks(db);
    return { assetIds: new Set([...usage.filter(row => ['assetId', 'galleryId', 'sourceAssetId', 'sourceId'].includes(row.field)).map(row => row.value), ...kept.map(row => row.assetId)].filter(id => ID.test(id || ''))),
      promptIds: new Set(usage.filter(row => row.field === 'promptId').map(row => row.value)), complete: true };
  });
  async function list({ offset = 0, limit = 30, q = '', withMaterials = true, trashed = false } = {}) {
    if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100 || typeof q !== 'string' || q.length > 200 || typeof withMaterials !== 'boolean' || typeof trashed !== 'boolean')
      throw fail(400, 'Choose a valid production-material page and search.');
    return read(async db => {
      const data = await projection(db), search = q.trim().toLocaleLowerCase();
      const items = data.works.filter(work => Boolean(work.deleted_at) === trashed).map(work => {
        const operations = data.operations.filter(row => row.project_id === work.id), assemblies = data.assemblies.filter(row => row.project_id === work.id), adopted = data.adopted?.filter(row => row.project_id === work.id) || [];
        const finals = assemblies.filter(row => row.final), generatedReferences = data.imageRegistrations?.filter(item => item.binding.workId === work.id) || [], referenceCount = work.reference_count || 0;
        const currentDelivery = data.deliveryRows.find(row => row.id === work.current_delivery_id && row.project_id === work.id);
        const thumbnail = finals.at(-1)?.asset || assemblies.at(-1)?.asset || operations.find(row => row.asset)?.asset;
        return { id: work.id, revision: work.revision, deletedAt: work.deleted_at || null, title: text(work.title, 180) || work.id, kind: 'film', status: work.deleted_at ? 'trashed' : work.stopped ? 'paused' : currentDelivery?.completed === 1 ? 'completed' : 'in-progress',
          updatedAt: work.updated_at, materialCount: operations.length + adopted.length + assemblies.length + referenceCount + generatedReferences.length, referenceCount: referenceCount + generatedReferences.length,
          sceneCount: work.scene_count || 0, finalCount: finals.length, thumbnailUrl: safeUrl(thumbnail?.thumbnailUrl) || undefined };
      }).filter(work => (!withMaterials || work.materialCount > 0) && (!search || work.title.toLocaleLowerCase().includes(search)));
      return { items: items.slice(offset, offset + limit), total: items.length, offset, limit };
    });
  }
  async function get(workId) {
    if (!ID.test(workId || '')) throw fail(404, 'This production work could not be found.');
    return read(async db => {
      const data = await projection(db, workId), work = data.works[0];
      if (!db || !work) throw fail(404, 'This production work could not be found.');
      const row = db.prepare('SELECT payload,current_data_format FROM director_projects WHERE id=?').get(workId);
      const project = createDirectorProductionHistoryArchiveReader(db).select(JSON.parse(row.payload), {
        id: true, idea: true, environmentId: true, references: [{ id: true, sourceId: true, role: true, label: true, description: true }],
        story: { title: true, synopsis: true, script: true, bible: true,
          characters: [{ id: true, referenceIds: true }], locations: [{ id: true, referenceIds: true }], materials: [{ id: true, referenceIds: true }] },
        plan: { shots: [{ id: true, title: true, description: true, purpose: true, action: true, startState: true, endState: true, duration: true, referenceIds: true, materialIds: true, characterIds: true, locationId: true }] },
        authoring: { originalRequest: true, referenceReceipts: [{ referenceId: true, sourceId: true, environmentId: true, revision: true }],
          derivedReferences: [{ referenceId: true, targetShotId: true, operationId: true, sourceRevision: true, edge: true }],
          soundPlan: { mode: true, strategy: true, rationale: true, elements: [{ id: true, role: true, description: true }] } },
      }, { currentDataFormat: row.current_data_format || 0 });
      const nodes = [], edges = [], counts = { references: 0, scenes: 0, takes: 0, assemblies: 0, finals: 0 };
      const add = node => { if (node.provenance) node.provenance = projectedPins(node.provenance); nodes.push(node); return node.id; };
      const connect = (source, target, label, kind = 'production') => edges.push({ id: nodeId('edge', source + ':' + target + ':' + kind), source, target, label, kind });
      const request = add({ id: 'request', kind: 'request', title: 'Request', summary: text(project.authoring?.originalRequest || project.idea, 320), status: 'recorded',
        details: { text: text(project.authoring?.originalRequest || project.idea, 12000), facts: [{ label: 'Scope', value: 'Your original request' }] } });
      const story = add({ id: 'story', kind: 'story', title: text(project.story?.title, 180) || 'Story', summary: text(project.story?.synopsis, 420), status: project.story ? 'current-plan' : 'not-planned',
        details: { text: [project.story?.synopsis, project.story?.script, project.story?.bible].filter(value => typeof value === 'string').map(value => text(value, 12000)).join('\n\n').slice(0, 24000),
          facts: [{ label: 'Scope', value: 'Current story and direction' }] } });
      connect(request, story, 'planned');
      const references = new Map();
      for (const reference of project.references || []) {
        const receipt = project.authoring?.referenceReceipts?.find(item => item.referenceId === reference.id && item.sourceId === reference.sourceId && item.environmentId === project.environmentId);
        const url = receipt && ID.test(reference.sourceId || '') && ID.test(project.environmentId || '')
          ? `/api/comfy/environments/${encodeURIComponent(project.environmentId)}/video/sources/${encodeURIComponent(reference.sourceId)}/file` : undefined;
        const id = add({ id: nodeId('reference', reference.id), kind: 'reference', title: text(reference.label, 180) || reference.id,
          provenance: { kind: 'reference', referenceId: reference.id, sourceId: reference.sourceId, sourceRevision: revisionPin(receipt?.revision), hashStatus: revisionPin(receipt?.revision) ? 'recorded-owner-revision' : 'not-recorded' },
          summary: text(reference.description, 320), status: receipt ? 'linked-reference' : 'unverified-reference', mediaType: 'image', thumbnailUrl: url, mediaUrl: url,
          details: { text: text(reference.description, 4000), facts: [{ label: 'Origin', value: 'Reference used by this work' }] } });
        references.set(reference.id, id); connect(story, id, text(reference.role, 80) || 'reference'); counts.references++;
      }
      const generatedReferences = [];
      for (const item of data.imageRegistrations || []) {
        const id = add({ id: nodeId('generated_reference', item.job.requestId), kind: 'reference', title: 'Generated reference',
          provenance: { kind: 'generated-reference', requestId: item.job.requestId, assetId: item.asset.id, signatureDigest: signaturePin(item.asset), materialId: item.binding.materialId || null },
          summary: 'Image created as a reference for this work.', status: 'generated',
          shotId: item.binding.shotId, ...assetFields(item.asset), details: { facts: [{ label: 'Role', value: 'Generated reference' },
            { label: 'Material', value: item.binding.materialId || 'Work-wide' }] } });
        generatedReferences.push({ id, binding: item.binding }); connect(story, id, 'generated reference'); counts.references++;
      }
      const shots = new Map();
      for (const shot of project.plan?.shots || []) {
        const takes = [...data.operations, ...(data.adopted || [])].filter(op => op.shot_id === shot.id);
        const id = add({ id: nodeId('shot', shot.id), kind: 'shot', title: text(shot.title, 180) || shot.id, shotId: shot.id,
          provenance: { kind: 'shot', shotId: shot.id },
          summary: text(shot.description || shot.purpose, 320), status: takes.length ? 'generated' : 'planned-not-generated',
          details: { text: [shot.purpose, shot.startState, shot.action, shot.endState].filter(value => typeof value === 'string').map(value => text(value, 3000)).join('\n\n'),
            facts: [{ label: 'Planned duration', value: String(shot.duration ?? '') }, { label: 'Scope', value: 'Current scene direction' }] } });
        shots.set(shot.id, id); connect(story, id, 'shot'); counts.scenes++;
        const subjects = [...(project.story?.characters || []), ...(project.story?.locations || []), ...(project.story?.materials || [])];
        const subjectIds = new Set([shot.locationId, ...(shot.characterIds || []), ...(shot.materialIds || [])]);
        const referenceIds = new Set([...(shot.referenceIds || []), ...subjects.filter(subject => subjectIds.has(subject.id)).flatMap(subject => subject.referenceIds || [])]);
        for (const referenceId of referenceIds) if (references.has(referenceId)) connect(references.get(referenceId), id, 'reference used', 'reference');
        for (const reference of generatedReferences) if (reference.binding.shotId === shot.id || !reference.binding.shotId && reference.binding.materialId
          && [shot.locationId, ...(shot.characterIds || []), ...(shot.materialIds || [])].includes(reference.binding.materialId))
          connect(reference.id, id, 'reference assigned', 'reference');
      }
      const takes = new Map();
      for (const op of data.operations) {
        const id = add({ id: nodeId('take', op.id), kind: 'take', title: `Take ${counts.takes + 1}`, shotId: op.shot_id,
          statusVersion: Number.isSafeInteger(op.status_version) ? op.status_version : null,
          provenance: { kind: 'candidate', operationId: op.id, candidateId: op.candidate_id, shotId: op.shot_id, sourceRevision: revisionPin(op.result.sourceRevision), snapshotFingerprint: revisionPin(op.fingerprint), signatureDigest: signaturePin(op.asset), range: sourceRange(op.result.duration) },
          summary: op.asset ? 'Generated clip for this scene.' : 'Generation record for this scene.',
          status: op.status, ...assetFields(op.asset), details: { facts: [{ label: 'Operation', value: op.id }, { label: 'Candidate', value: op.candidate_id },
            { label: 'Clip', value: op.asset ? 'Saved in Assets' : 'No saved asset linked' }] } });
        takes.set(op.id, id); connect(shots.get(op.shot_id) || story, id, 'generated'); counts.takes++;
      }
      for (const op of data.adopted || []) {
        const id = add({ id: nodeId('adopted', op.id), kind: 'take', title: 'Existing clip', shotId: op.shot_id,
          provenance: { kind: 'candidate', operationId: op.id, candidateId: op.candidate_id, shotId: op.shot_id, sourceRevision: null, signatureDigest: signaturePin(op.asset), hashStatus: 'recorded-asset-signature-not-content-hash' },
          summary: 'An existing asset used in this scene. Its original stays in Assets.',
          status: 'adopted-existing-asset', ...assetFields(op.asset), details: { facts: [{ label: 'Operation', value: op.id }, { label: 'Origin', value: 'From your asset library; preview shows the current asset' }] } });
        takes.set(op.id, id); connect(shots.get(op.shot_id) || story, id, 'existing asset used', 'reference'); counts.takes++;
      }
      for (const derived of project.authoring?.derivedReferences || []) {
        const reference = references.get(derived.referenceId), source = takes.get(derived.operationId), target = shots.get(derived.targetShotId);
        if (reference && source) connect(source, reference, 'derived ' + (text(derived.edge, 40) || 'frame'), 'reference');
        if (reference && target) connect(reference, target, 'derived reference assigned', 'reference');
      }
      const sound = project.authoring?.soundPlan;
      if (sound) {
        const id = add({ id: 'sound', kind: 'sound', title: 'Sound direction', summary: text(sound.strategy || sound.mode, 320), status: 'current-plan',
          details: { text: text(sound.rationale, 5000), facts: (sound.elements || []).slice(0, 24).map(element => ({ label: text(element.role, 100) || 'Sound', value: text(element.description, 500) })) } });
        connect(story, id, 'sound plan');
      }
      for (const assembly of data.assemblies) {
        const id = add({ id: nodeId(assembly.final ? 'result' : 'assembly', assembly.id), kind: assembly.final ? 'result' : 'assembly',
          statusVersion: Number.isSafeInteger(assembly.status_version) ? assembly.status_version : null,
          provenance: { kind: 'render', operationId: assembly.id, sourceRevision: revisionPin(assembly.source_revision), signatureDigest: signaturePin(assembly.asset), range: sourceRange(assembly.duration), inputDigest: digest(assembly.clips || []), shotIds: [...new Set((assembly.clips || []).map(clip => clip.shotId).filter(id => ID.test(id || '')))] },
          title: assembly.final ? 'Saved result or full preview' : `Assembly ${counts.assemblies + 1}`,
          summary: assembly.final ? 'Saved result or full-length preview for this work.' : assembly.partial ? 'Preview assembled during production.' : assembly.asset ? 'Saved assembly of this work.' : 'Assembly record for this work.',
          status: assembly.final ? 'result' : assembly.status, ...assetFields(assembly.asset), details: { facts: [{ label: 'Render', value: assembly.id },
            { label: 'Duration', value: Number.isFinite(assembly.duration) ? `${assembly.duration}s` : 'Not recorded' },
            { label: 'Type', value: assembly.final ? 'Complete result or full preview' : assembly.partial ? 'Production preview' : 'Saved assembly' }] } });
        for (const clip of assembly.clips || []) connect(takes.get(clip.candidateOperationId) || shots.get(clip.shotId) || story, id, 'assembled');
        if (!assembly.clips?.length) connect(story, id, 'assembled'); counts.assemblies++; if (assembly.final) counts.finals++;
      }
      const totalNodes = nodes.length, visibleNodes = nodes.slice(0, MAX_NODES), visibleIds = new Set(visibleNodes.map(node => node.id));
      const seenEdges = new Set();
      return { work: { id: work.id, revision: work.revision, deletedAt: work.deleted_at || null, title: text(work.title, 180) || work.id, status: work.deleted_at ? 'trashed' : work.stopped ? 'paused' : data.deliveryRows.some(item => item.id === work.current_delivery_id && item.completed === 1) ? 'completed' : 'in-progress', updatedAt: work.updated_at },
        statusFingerprint: digest([...data.operations, ...data.assemblies].map(op => [op.id, op.status, op.status_version ?? null])),
        sourceFingerprint: digest({ takes: data.operations.map(op => [op.id, op.result?.sourceRevision || null, signaturePin(op.asset)]), adopted: (data.adopted || []).map(op => [op.id, signaturePin(op.asset)]), assemblies: data.assemblies.map(op => [op.id, op.source_revision, digest(op.clips || []), signaturePin(op.asset)]) }),
        graph: { nodes: visibleNodes, edges: edges.filter(edge => {
          if (!visibleIds.has(edge.source) || !visibleIds.has(edge.target) || seenEdges.has(edge.id)) return false;
          seenEdges.add(edge.id); return true;
        }), totalNodes, truncated: totalNodes > MAX_NODES }, counts };
    });
  }
  async function handle({ method, path, query }) {
    if (!path.startsWith('/api/production-materials/')) return null;
    const match = /^\/api\/production-materials\/works(?:\/([^/]+))?$/.exec(path);
    if (!match) throw fail(404, 'This production-material view could not be found.');
    if (method !== 'GET') throw fail(405, 'Production materials are read-only.');
    const values = query instanceof URLSearchParams ? Object.fromEntries(query) : query || {};
    if (match[1]) {
      if (Object.keys(values).length) throw fail(400, 'Choose one production work without extra query fields.');
      let id; try { id = decodeURIComponent(match[1]); } catch { throw fail(400, 'Choose a valid production work.'); }
      return { data: await get(id) };
    }
    if (Object.keys(values).some(key => !['offset', 'limit', 'q', 'withMaterials', 'trashed'].includes(key)) || ['withMaterials', 'trashed'].some(key => values[key] !== undefined && !['true', 'false'].includes(values[key]))) throw fail(400, 'Choose supported production-material filters.');
    const number = (value, fallback) => value === undefined ? fallback : /^\d+$/.test(String(value)) ? Number(value) : NaN;
    return { data: await list({ offset: number(values.offset, 0), limit: number(values.limit, 30), q: values.q ?? '', withMaterials: values.withMaterials !== 'false', trashed: values.trashed === 'true' }) };
  }
  async function workspaceRecords(workId) {
    if (!ID.test(workId || '')) throw fail(404, 'This production work could not be found.');
    return read(db => {
      if (!db || !has(db, 'director_projects') || !db.prepare('SELECT 1 FROM director_projects WHERE id=?').get(workId)) throw fail(404, 'This production work could not be found.');
      const result = { evidence: [], reviews: [], decisions: [], truncated: false };
      for (const [kind, table] of [['evidence', 'director_external_evidence'], ['reviews', 'director_external_reviews'], ['decisions', 'director_external_action_decisions']]) {
        if (!has(db, table)) continue;
        const rows = db.prepare(`SELECT id,payload FROM ${table} WHERE project_id=? ORDER BY rowid DESC LIMIT 129`).all(workId);
        if (rows.length > 128) result.truncated = true;
        result[kind] = rows.slice(0, 128).flatMap(row => {
          const value = json(row.payload);
          if (!value || value.id !== row.id || value.projectId !== workId) return [];
          const ids = source => Object.fromEntries(Object.entries(source || {}).filter(([key, item]) => ['kind', 'operationId', 'renderOperationId', 'referenceId', 'placementId', 'leftPlacementId', 'rightPlacementId', 'assetId', 'sourceId', 'environmentId'].includes(key) && ID.test(item || '')));
          return [{ id: row.id, projectId: workId, kind, target: ids(value.target), source: ids(value.source),
            sourceRevision: revisionPin(value.sourceRevision), basisFingerprint: revisionPin(value.basisFingerprint),
            range: value.range && Number.isFinite(value.range.start) && Number.isFinite(value.range.end) ? { start: value.range.start, end: value.range.end } : null,
            createdAt: text(value.createdAt, 40), evidenceIds: (Array.isArray(value.evidenceIds) ? value.evidenceIds : []).filter(id => ID.test(id || '')).slice(0, 64),
            reviewIds: (Array.isArray(value.reviewIds) ? value.reviewIds : []).filter(id => ID.test(id || '')).slice(0, 64), renderOperationId: ID.test(value.renderOperationId || '') ? value.renderOperationId : null,
            state: text(value.state, 60), reason: text(value.reason, 2000),
            items: (Array.isArray(value.items) ? value.items : []).slice(0, 128).filter(item => item && typeof item === 'object').map(item => ({ id: text(item.id, 200), result: text(item.result, 60), reason: text(item.reason, 2000) })),
            perceptionVerifiedByServer: false }];
        });
      }
      return result;
    });
  }
  const reminiqueWorks = collect => read(async db => collect(await projection(db)));
  return { reminiqueWorks, links, list, get, handle, workspaceRecords, validateCreationContext, deletionPlan, referenceUsage, close() { closed = true; } };
}
