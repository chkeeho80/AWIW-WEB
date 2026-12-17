import path from 'node:path';
import { modelSummary } from './model-summary.mjs';
import { COMPONENT_KINDS } from './component-kinds.mjs';
import { createModelPurposeCatalog } from './model-purpose-catalog.mjs';
import { createModelRoleClassifier } from './model-role-classifier.mjs';
import { containsPath as inside } from './file-paths.mjs';
import { fail } from './app-error.mjs';
import { civitaiStrength } from './model-civitai-strength.mjs';

const groups = [['checkpoints','Checkpoints'],['diffusion','Diffusion'],['loras','LoRAs'],['auxiliary','Auxiliary models'],['other','Other']];
const primaryGroups = new Set(['checkpoints','diffusion','loras']);
const statuses = [['available','Available'],['missing','Missing local file'],['unverified','Unverified']];
const key = value => { const resolved = path.resolve(value || '.'); return process.platform === 'win32' ? resolved.toLowerCase() : resolved; };
const plain = value => value && typeof value === 'object' && !Array.isArray(value);
const array = value => Array.isArray(value) ? value : [];
const count = (rows, pick) => { const result = new Map(); for (const row of rows) { const id = pick(row); result.set(id, (result.get(id) || 0) + 1); } return result; };
const facet = (choices, counts) => choices.map(([id,label]) => ({ id, label, count: counts.get(id) || 0 }));
// Type remains the inspected loader/file type even when its family is unknown.
// Purpose, type and family are independent dimensions in the unified browser.
const category = item => item.browseGroup || 'other';
const hideFromAll = item => ['auxiliary','other'].includes(category(item)) && !(item.entryType === 'file' && item.modelRole?.role === 'creative' && item.modelRole?.source === 'user');
const fileCapabilities = Object.freeze({ fileActions: true, selectable: true, metadata: true, hash: true });
const packageCapabilities = Object.freeze({ fileActions: false, selectable: false, metadata: false, hash: false });

// This is a bounded metadata projection over existing owners. Files keep their
// original IDs and actions; packages do not acquire file or directory mutation
// privileges merely because they appear in the same asset browser.
export function createModelAssetCatalog({ library, modelQueries, getVoicePackages = async () => ({ items: [] }), getLocalAiPackages = async () => ({ items: [], sources: [] }), catalog, roleOverrides, cacheMs = 1500, clock = () => Date.now(), warmAfterMs = 0 } = {}) {
  if (!library || !modelQueries) throw new Error('Model assets require the existing model library and queries.');
  const purposes = createModelPurposeCatalog(catalog === undefined ? {} : { catalog });
  const roles = createModelRoleClassifier(catalog === undefined ? {} : { catalog });
  // latest: the last list made, kept across changes. While model folders are still being read (the start-up scans
  // change the library many times a second) a request is answered with it at once and the next list is made behind.
  let cached = null, pending = null, revision = 0, librarySnapshot=null, latest = null;
  // With warmAfterMs the list is made again in the background once model changes have been quiet that long (the start-up
  // folder scans emit several in a row), so the Models screen finds it ready instead of making it on the visit.
  let warmTimer=null,closed=false;
  const warmSoon = () => { if (!warmAfterMs || closed) return; clearTimeout(warmTimer); warmTimer = setTimeout(() => { warmTimer = null; if (!closed) snapshot().catch(() => {}); }, warmAfterMs); warmTimer.unref?.(); };
  const invalidate = () => { revision++; cached = null; librarySnapshot=null; warmSoon(); };
  const unsubscribe = library.subscribe?.(invalidate);
  // Civitai's semantic notifications exclude preview registration/job writes in
  // its shared cache DB. Those writes must not rebuild every browsing title.
  const unsubscribeMetadata = modelQueries.subscribeMetadata?.(invalidate);
  const unsubscribeRoles = roleOverrides?.subscribe(invalidate);
  const metadataRevision = () => library.getModelMetadataRevision?.({ includeCivitai: !modelQueries.subscribeMetadata }) ?? '';
  const current = state => state.revision === revision && state.metadataRevision === metadataRevision();
  const scanning = () => array(library.listSources?.()).some(source => source?.status === 'scanning');
  function normalizeQuery(input = {}) {
    if (!plain(input)) throw fail(400, 'Model filters must be an object.');
    const defaults = { q:'', group:'all', sourceId:'all', folder:'', status:'all', base:'all', family:'all', metadata:'all', sort:'recent', scope:'all', componentKind:'all', purpose:'all', view:'summary', excludeOther:'false', offset:0, limit:60 };
    if (input.excludeOther !== undefined && !['true','false'].includes(input.excludeOther)) throw fail(400, 'The Other model visibility filter is invalid.');
    const query = { ...defaults };
    for (const name of Object.keys(defaults)) if (input[name] !== undefined && input[name] !== '') query[name] = input[name];
    for (const name of Object.keys(defaults).filter(name => !['offset','limit'].includes(name))) if (typeof query[name] !== 'string') throw fail(400, 'Model filters must be strings.');
    for (const name of ['offset','limit']) { if (!['number','string'].includes(typeof query[name]) || !Number.isInteger(Number(query[name])) || Number(query[name]) < (name === 'limit' ? 1 : 0)) throw fail(400, 'The page range is invalid.'); query[name] = Number(query[name]); }
    query.limit = Math.min(query.limit, 120);
    if (!['all',...groups.map(([id]) => id)].includes(query.group) || !['all',...statuses.map(([id]) => id)].includes(query.status) || !['all','synced','missing'].includes(query.metadata) || !['recent','oldest','name','name-desc'].includes(query.sort) || !['all','models','components'].includes(query.scope) || !['all',...COMPONENT_KINDS.map(([id]) => id)].includes(query.componentKind) || !['summary','full'].includes(query.view)) throw fail(400, 'Unknown model filter.');
    if (query.purpose !== 'all' && !purposes.purposes.some(item => item.id === query.purpose)) throw fail(400, 'Unknown model purpose.');
    if (query.folder) {
      if (process.platform === 'win32') query.folder = query.folder.replaceAll('/', '\\');
      if (query.folder.length > 32768 || query.folder.includes('\0') || path.isAbsolute(query.folder) || /^[A-Za-z]:/.test(query.folder) || query.folder.split(path.sep).some(part => part === '..' || part === '.')) throw fail(400, 'Enter a relative model folder.');
      query.folder = path.normalize(query.folder).replace(new RegExp(path.sep === '\\' ? '\\\\+$' : '/+$'), '');
    }
    return query;
  }
  function rolePreference(item) {
    if (item.entryType === 'package' || !roleOverrides) return { mode:'auto', selectedPurposes:[], revision:'', editable:false };
    try { return { ...roleOverrides.get(item), editable:true }; }
    catch (error) { if (error.statusCode === 409) return { mode:'auto', selectedPurposes:[], revision:'', editable:false }; throw error; }
  }
  function withRole(item) {
    const preference = rolePreference(item), automatic = roles.classify(item);
    const modelRole = preference.mode === 'auto' ? automatic : { role:preference.mode, source:'user', reason:'user-choice', evidence:[] };
    // Functional use may be unknown while the inspected file type is known.
    // Missing publisher role declarations must not move ordinary LoRAs or
    // generation weights into Other. Only confirmed support or an explicit
    // user choice replaces their existing browsing category.
    const browseGroup = modelRole.role === 'auxiliary' ? 'auxiliary' : preference.mode !== 'unknown' && item.entryType !== 'package' && primaryGroups.has(item.group) ? item.group : 'other';
    const selectedPurposes = preference.selectedPurposes || [];
    return { ...item, ...(preference.mode !== 'auto' && selectedPurposes.length ? { purposes:[...selectedPurposes], purposeEvidence:[{ source:'user', purposes:[...selectedPurposes] }] } : {}), modelRole, browseGroup };
  }
  function fileEntry(item) { return withRole({ ...item, entryType:'file', ...purposes.classify(item), capabilities:{ ...fileCapabilities } }); }
  function packageEntry(item, owner, sources, rawByPath, rawById) {
    const modelId = item.modelId || item.id, id = `package:${owner}:${modelId}`;
    const bundle = purposes.bundle(item.bundleId);
    const packagePurposes = owner === 'local-ai' ? ['local-ai'] : bundle?.purposes?.length ? bundle.purposes : ['voice'];
    const source = sources.filter(source => source.path && item.path && inside(source.path,item.path)).sort((a,b) => b.path.length - a.path.length)[0];
    const sourceId = item.sourceId || source?.id || '';
    const filesAt = (files, root) => array(files).map(file => {
      const relativePath = file.relativePath || file.path || '';
      const absolutePath = file.absolutePath || (path.isAbsolute(file.path || '') ? file.path : root && relativePath ? path.join(root,...relativePath.split('/')) : '');
      const record = rawById.get(file.assetId) || rawByPath.get(key(absolutePath));
      return { ...file, relativePath, ...(absolutePath ? { absolutePath } : {}), ...(record ? { assetId:record.id, availability:record.availability } : {}) };
    });
    const locations = array(item.locations).map(location => ({ ...location, files:filesAt(location.files,location.path || location.modelPath || item.path) }));
    const files = filesAt(item.files,item.path);
    const present = Number.isFinite(item.presentCount) ? item.presentCount : files.filter(file => file.present).length;
    const sizeBytes = Number.isFinite(item.sizeBytes) ? item.sizeBytes : files.reduce((sum,file) => sum + (file.present ? Number(file.sizeBytes) || 0 : 0),0);
    const availability = item.availability || (present || item.modelReady === true ? 'available' : 'missing');
    return withRole({
      id, entryType:'package', name:item.label || item.name || modelId, displayName:item.label || item.name || modelId,
      file:'', path:item.path || '', sourceId, folder:item.folder || (source?.path && item.path ? path.relative(source.path,item.path) : ''),
      extension:'', group:'other', kind:item.role?.toUpperCase() || (owner === 'local-ai' ? 'LOCAL AI' : 'MODEL'), componentKind:'',
      family:item.family || bundle?.family || 'OTHER', familySource:'catalog', familyEvidence:item.bundleId || modelId, base:'', format:'package',
      availability, refreshState:'current', sourceStatus:source?.status || 'ready', sizeBytes, modifiedAt:item.modifiedAt || '',
      hasPreview:false, hasCachedPreview:false, hash:'', hashStatus:'unsupported', metadataSummary:{},
      purposes:packagePurposes, purposeEvidence:[{ source:owner === 'local-ai' ? 'runtime-receipt' : 'package-layout', modelId, ...(item.bundleId ? { bundleId:item.bundleId } : {}) }],
      capabilities:{ ...packageCapabilities },
      package:{ modelId, bundleId:item.bundleId || '', modelReady:item.modelReady === true, runtimeReady:item.runtimeReady === true, ready:item.ready === true, files, locations, requiredCount:item.requiredCount ?? files.length, presentCount:present, reason:item.reason || '', manageRoute:item.manageRoute || (owner === 'voice' ? '#composer/voice' : '#composer/image') },
    });
  }
  async function snapshot() {
    const providerRevision = metadataRevision();
    if (cached && current(cached) && clock() - cached.at < cacheMs) return cached;
    // Only the time has run out (same files, same metadata): answer with the
    // current inventory now and let the readiness check refresh it behind, so
    // a list page never waits on package inspection.
    const stale = cached && current(cached), settling = !stale && !!latest && scanning();
    if (!pending) {
    const generation = revision;
    pending = (async () => {
      // Inventory owners decide which real packages exist. They never trigger
      // inference, downloads or a general filesystem scan for this projection.
      const [voice, local] = await Promise.all([getVoicePackages(),getLocalAiPackages()]);
      // Runtime readiness still expires and is inspected as before. The indexed
      // file catalog and role projection only change on their owners' revisions;
      // a readiness poll must not rebuild every model's browsing metadata.
      let stable=librarySnapshot;
      if(!stable||!current(stable)){
        const raw=[];
        for(let offset=0;;){const page=library.listModels({scope:'all',domain:'all',view:'summary',offset,limit:500});raw.push(...page.items);offset+=page.items.length;if(!page.items.length||offset>=page.total)break;}
        const rows=[];
        for(let offset=0;offset<raw.length;offset+=500)rows.push(...(modelQueries.decorateRoleSummaries?await modelQueries.decorateRoleSummaries(raw.slice(offset,offset+500)):raw.slice(offset,offset+500)));
        stable={revision:generation,metadataRevision:providerRevision,rows,sources:library.listSources()};
        if(current(stable))librarySnapshot=stable;
      }
      const roleRows=stable.rows;
      const sources = [...stable.sources,...array(local?.sources)].filter((item,index,all) => item?.id && all.findIndex(other => other.id === item.id) === index);
      const rawById = new Map(roleRows.map(item => [item.id,item])), rawByPath = new Map(roleRows.filter(item => item.path).map(item => [key(item.path),item]));
      const packages = [...array(voice?.items).map(item => packageEntry(item,'voice',sources,rawByPath,rawById)),...array(local?.items).map(item => packageEntry(item,'local-ai',sources,rawByPath,rawById))];
      const byId = new Map(packages.map(item => [item.id,item])), aliases = new Map(), memberPaths = new Map();
      for (const item of packages) for (const file of [...item.package.files,...item.package.locations.flatMap(location => location.files)]) {
        if (file.assetId) aliases.set(file.assetId,item.id);
        if (file.absolutePath) memberPaths.set(key(file.absolutePath),item.id);
      }
      for (const row of roleRows) {
        const packageId = aliases.get(row.id) || memberPaths.get(key(row.path)) || (row.voicePackage?.modelId && byId.has(`package:voice:${row.voicePackage.modelId}`) ? `package:voice:${row.voicePackage.modelId}` : '');
        if (packageId) { aliases.set(row.id,packageId); continue; }
        byId.set(row.id,fileEntry(row));
      }
      const value = { at:clock(), revision:generation, metadataRevision:providerRevision, items:[...byId.values()], byId, aliases, sources };
      latest = value;
      if (current(value)) cached = value;
      return value;
    })().finally(() => { pending = null; });
    }
    if (stale || settling) { pending.catch(() => {}); return stale ? cached : { ...latest, settling: true }; }
    return pending;
  }
  const scoped = (items,query) => items.filter(item => query.scope !== 'components' || item.entryType === 'file' && item.componentKind).filter(item => query.scope !== 'models' || !item.componentKind);
  const hasMetadata = item => item.entryType === 'package' || ['matched','unavailable'].includes(item.civitai?.status) && !!item.civitai?.version || item.provenancePrimary?.verified === true;
  function broadMatch(item,query, matchingFiles) {
    if (query.sourceId !== 'all' && item.sourceId !== query.sourceId) return false;
    if (query.folder && item.folder !== query.folder && !item.folder.startsWith(query.folder + path.sep)) return false;
    if (item.entryType === 'file' && matchingFiles) return matchingFiles.has(item.id);
    if (query.metadata !== 'all' && hasMetadata(item) !== (query.metadata === 'synced')) return false;
    return !query.q.trim() || [item.name,item.file,item.folder,item.base,item.family,item.civitai?.version?.modelName,item.civitai?.version?.name].join(' ').toLocaleLowerCase('en-US').includes(query.q.trim().toLocaleLowerCase('en-US'));
  }
  function foldersFor(items) {
    const folders = new Map();
    for (const item of items) {
      const id = `${item.sourceId}\0${item.folder}`, previous = folders.get(id) || { sourceId:item.sourceId, folder:item.folder, count:0, latestModified:null, oldestModified:null };
      previous.count++;
      if (item.modifiedAt) { if (!previous.latestModified || item.modifiedAt > previous.latestModified) previous.latestModified = item.modifiedAt; if (!previous.oldestModified || item.modifiedAt < previous.oldestModified) previous.oldestModified = item.modifiedAt; }
      folders.set(id,previous);
    }
    return [...folders.values()].sort((a,b) => a.sourceId.localeCompare(b.sourceId) || a.folder.localeCompare(b.folder));
  }
  async function list(input = {}, retry = false) {
    const query = normalizeQuery(input), state = await snapshot(), scope = scoped(state.items,query);
    // Provider text and metadata status remain owned by the existing indexed
    // query. Obtain matching IDs without loading/decorating every full model.
    let matchingFiles = null;
    if (query.q.trim() || query.metadata !== 'all') {
      matchingFiles = new Set();
      for (let offset=0; ; ) {
        const page = library.listModels({ q:query.q, metadata:query.metadata, scope:'all', domain:'all', view:'summary', offset, limit:500 });
        for (const item of page.items) matchingFiles.add(item.id);
        offset += page.items.length; if (!page.items.length || offset >= page.total) break;
      }
    }
    const searched = scope.filter(item => broadMatch(item,query,matchingFiles));
    const purposeRows = purposes.purposes.map(purpose => ({ ...purpose, count:searched.filter(item => item.purposes.includes(purpose.id)).length }));
    const chosen = searched.filter(item => query.purpose === 'all' || item.purposes.includes(query.purpose));
    const navigationRows = scope.filter(item => query.purpose === 'all' || item.purposes.includes(query.purpose));
    const familyGroups = new Map(), baseGroups = new Map();
    for (const item of chosen) {
      const group = category(item), familyKey = `${group}\0${item.family}`, baseKey = `${group}\0${item.base}`;
      const family = familyGroups.get(familyKey) || { group, family:item.family, count:0 }; family.count++; familyGroups.set(familyKey,family);
      const base = baseGroups.get(baseKey) || { group, base:item.base, count:0 }; base.count++; baseGroups.set(baseKey,base);
    }
    // Classification lists omit confirmed helpers and actual Other files.
    // Unconfirmed functional use does not override an inspected primary type.
    // A specific purpose retains its owner-issued creative package as before.
    const excludeOther = query.excludeOther === 'true' && query.scope !== 'components' && query.group === 'all';
    const visible = item => !excludeOther || !hideFromAll(item) || query.purpose !== 'all' && item.entryType === 'package' && item.modelRole.role === 'creative';
    const matches = chosen.filter(item => visible(item) && (query.group === 'all' || category(item) === query.group) && (query.family.toUpperCase() === 'ALL' || item.family.toUpperCase() === query.family.toUpperCase()) && (query.base === 'all' || item.base === query.base) && (query.status === 'all' || item.availability === query.status) && (query.componentKind === 'all' || item.componentKind === query.componentKind));
    const displayName = item => query.scope === 'components' ? item.name : item.displayName || item.name || item.label || item.file || '';
    matches.sort((a,b) => query.sort === 'name' || query.sort === 'name-desc' ? (query.sort === 'name-desc' ? -1 : 1) * displayName(a).localeCompare(displayName(b),undefined,{numeric:true,sensitivity:'base'}) || a.id.localeCompare(b.id) : (query.sort === 'oldest' ? 1 : -1) * String(a.modifiedAt || '').localeCompare(String(b.modifiedAt || '')) || a.id.localeCompare(b.id));
    const page = matches.slice(query.offset,query.offset+query.limit);
    const decoratedSummaries = query.view === 'summary' && typeof modelQueries.decorateSummaries === 'function' ? new Map((await modelQueries.decorateSummaries(page.filter(item=>item.entryType==='file'))).map(item=>[item.id,item])) : null;
    const items = await Promise.all(page.map(async item => {
      if (item.entryType === 'package') return structuredClone(item);
      if (decoratedSummaries) return fileEntry(decoratedSummaries.get(item.id));
      const current = await modelQueries.read(item.id), decorated = query.view === 'summary' ? modelSummary(current) : current;
      return fileEntry(decorated);
    }));
    if (!state.settling && !current(state)) {
      // Async inventory/decoration must not return a page ordered by one title
      // revision with labels from another. Retry once, then ask for a refresh.
      invalidate();
      if (!retry) return list(input, true);
      throw fail(409, 'The model metadata changed while loading. Refresh the current model page.');
    }
    // refreshing: answered from the last list while folders are still being read; ask again shortly for the new one.
    return { items, total:matches.length, ...(state.settling ? { refreshing:true } : {}), facets:{ total:chosen.length, libraryTotal:searched.length, purposes:purposeRows, groups:facet(groups,count(chosen,category)), statuses:facet(statuses,count(chosen,item=>item.availability)), kinds:facet(COMPONENT_KINDS,count(chosen,item=>item.componentKind)), bases:[...new Set(chosen.map(item=>item.base))].sort(), baseGroups:[...baseGroups.values()], familyGroups:[...familyGroups.values()], folders:foldersFor(navigationRows) } };
  }
  async function sources(input = {}) {
    const query = normalizeQuery(input), state = await snapshot();
    const items = scoped(state.items,query).filter(item => query.purpose === 'all' || item.purposes.includes(query.purpose));
    const counts = count(items,item=>item.sourceId), sourceCounts = count(state.items,item=>item.sourceId), components = count(items.filter(item=>item.componentKind),item=>item.sourceId), folders = foldersFor(items);
    // The indexed library owns folder scope, including empty registered main
    // folders and component-only roots. Logical runtime packages may add their
    // own source, but an empty component folder must not leak into Models.
    const scopeSources = query.scope === 'all' ? null : new Set(library.listSources({scope:query.scope}).map(source=>source.id));
    const packageSources = new Set(items.filter(item=>item.entryType==='package').map(item=>item.sourceId));
    return { items:state.sources.filter(source => !scopeSources || scopeSources.has(source.id) || packageSources.has(source.id)).map(source => ({ ...source, sourceTotalCount:sourceCounts.get(source.id) || 0, totalCount:counts.get(source.id) || 0, modelCount:counts.get(source.id) || 0, componentCount:components.get(source.id) || 0, latestModified:folders.filter(item=>item.sourceId===source.id).map(item=>item.latestModified).filter(Boolean).sort().at(-1)||null, oldestModified:folders.filter(item=>item.sourceId===source.id).map(item=>item.oldestModified).filter(Boolean).sort()[0]||null })).filter(source => source.modelCount || query.purpose === 'all') };
  }
  async function read(id) {
    if (typeof id !== 'string' || !id.trim()) throw fail(400, 'A model ID is required.');
    const state = await snapshot(), alias = state.aliases.get(id), entry = state.byId.get(alias || id);
    if (entry?.entryType === 'package') return { ...structuredClone(entry), ...(alias ? { id, packageId:entry.id, requestedFileId:id } : {}) };
    if (id.startsWith('package:')) throw fail(404, 'The model package could not be found.');
    const file = fileEntry(await modelQueries.read(id)), suggested = civitaiStrength(file);
    return suggested ? { ...file, civitaiStrength: suggested } : file;
  }
  async function classification(id) {
    const item = await read(id);
    return { id:item.id, ...rolePreference(item), purposes:[...item.purposes], modelRole:structuredClone(item.modelRole), browseGroup:item.browseGroup };
  }
  async function setClassification(id, input, options) {
    if (!roleOverrides) throw fail(503, 'Local model classification preferences are unavailable.');
    const item = await read(id);
    if (item.entryType === 'package' || item.capabilities?.fileActions !== true) throw fail(409, 'Managed packages keep their owner classification and cannot be edited here.');
    await roleOverrides.set(item, input, options);
    return classification(id);
  }
  // The first list is made from the saved catalog as soon as the app starts, not after the scans fall quiet, so the first
  // Models request joins it (or finds it) instead of starting it.
  if (warmAfterMs) setImmediate(() => { if (!closed) snapshot().catch(() => {}); });
  return { list, sources, read, classification, setClassification, invalidate, close() { closed = true; clearTimeout(warmTimer); unsubscribe?.(); unsubscribeMetadata?.(); unsubscribeRoles?.(); invalidate(); } };
}
