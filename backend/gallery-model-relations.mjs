import { parseIdentity } from './civitai-client.mjs';
import { referenceHashes, strongHash } from './resource-evidence.mjs';
import { MODEL_EXTENSION_PATTERN } from './metadata.mjs';

const key = value => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const generationKinds = new Set(['checkpoint','checkpoints','diffusion','diffusionmodel','diffusionmodels','unet','lora','loras','locon','lycoris','loha']);
const supportKinds = new Set(['vae','vaes','clip','clipvision','textencoder','textencoders','upscaler','upscalers','upscalemodel','upscalemodels','controlnet','controlnets','embedding','embeddings','textualinversion','ipadapter','adapter','motionmodule','motionmodules','hypernetwork']);
const confirmed = candidate => ['exact','resource'].includes(candidate?.confidence);
const presentId = value => Number.isSafeInteger(Number(value)) && Number(value) > 0 ? String(Number(value)) : '';
const kindOf = model => key(model?.kind || model?.group || model?.type);

function eligible(relation, models) {
  const ref = relation?.reference;
  if (!ref || typeof ref !== 'object') return false;
  const roles = [ref.kind, ref.type, ref.role, ref.resourceType].map(key).filter(Boolean);
  // A safetensors extension describes storage, not a generation model role.
  // Known support roles cannot become generation models through provider data.
  if (roles.some(role => supportKinds.has(role))) return false;
  const remoteRole = key(relation.remote?.type);
  if (supportKinds.has(remoteRole)) return false;
  const local = (relation.candidates || []).filter(confirmed).map(candidate => models.get(candidate.id)).filter(model => model && (!model.availability || model.availability === 'available'));
  if (local.length && local.every(model => supportKinds.has(kindOf(model)))) return false;
  if (roles.some(role => generationKinds.has(role))) return true;
  if (generationKinds.has(remoteRole)) return true;
  return local.length > 0 && local.every(model => generationKinds.has(kindOf(model)));
}

function evidence(relation,models) {
  const ref = relation.reference, ids = {modelId:new Set(), versionId:new Set(), fileId:new Set()}, local = new Set();
  let invalidIdentity = false;
  const addIds = value => { for (const field of Object.keys(ids)) { const id = presentId(value?.[field]); if (id) ids[field].add(id); } };
  addIds(ref); addIds(relation.remote);
  for (const value of [ref.air, ref.url]) if (value) { try { addIds(parseIdentity(value)); } catch { invalidIdentity = true; } }
  for (const candidate of relation.candidates || []) if (confirmed(candidate)) { local.add(candidate.id); addIds(candidate.provider); }
  const hashes = referenceHashes(ref, []), full = hashes.filter(strongHash);
  const path = String(ref.name || '').trim().replaceAll('\\','/').replace(/\/+/g,'/').toLowerCase().replace(MODEL_EXTENSION_PATTERN,'');
  const rank = (relation.candidates || []).some(c => c.confidence === 'exact') ? 1000 : relation.remote?.confidence === 'exact' ? 900 : (relation.candidates || []).some(confirmed) ? 800 : relation.remote ? 700 : full.length ? 500 : ids.versionId.size ? 400 : (relation.candidates || []).length ? 100 : 0;
  const role = [key(ref.kind),key(relation.remote?.type),...[...local].map(id=>kindOf(models.get(id)))].find(role=>generationKinds.has(role));
  const family = role && (['lora','loras','locon','lycoris','loha'].includes(role) ? 'lora' : 'base');
  return {relation, ids, local, hashes, full, path, rank, family, invalidIdentity, weak:!relation.remote && !local.size && !hashes.length && !Object.values(ids).some(values => values.size) && !ref.air && !ref.url};
}
const overlap = (left,right) => [...left].some(value => right.has(value));
function compatible(left,right) {
  if (left.relation.error || right.relation.error || left.invalidIdentity || right.invalidIdentity) return false;
  for (const field of Object.keys(left.ids)) {
    const a = left.ids[field], b = right.ids[field];
    if (a.size > 1 || b.size > 1 || (a.size && b.size && !overlap(a,b))) return false;
  }
  for (const a of left.hashes) for (const b of right.hashes) {
    if (a.algorithm === b.algorithm && a.digest !== b.digest) return false;
    // These two short formats explicitly derive from the complete SHA-256.
    for (const [full,short] of [[a,b],[b,a]]) if (full.algorithm === 'SHA256' && ['AutoV2','SHA256_12'].includes(short.algorithm) && !full.digest.startsWith(short.digest)) return false;
  }
  return true;
}
function sameResource(left,right) {
  if (!compatible(left,right)) return false;
  if (overlap(left.local,right.local)) return true;
  if (overlap(left.ids.fileId,right.ids.fileId)) return true;
  if (overlap(left.ids.versionId,right.ids.versionId)) return true;
  return left.full.some(a => right.full.some(b => a.algorithm === b.algorithm && a.digest === b.digest));
}
function sameName(left,right) {
  if (!left.path || !right.path || !compatible(left,right)) return false;
  if (left.path.includes('/') && right.path.includes('/') && left.path !== right.path) return false;
  if (left.path.split('/').at(-1) !== right.path.split('/').at(-1)) return false;
  return !left.family || !right.family || left.family === right.family;
}
function abbreviatedSha(record) {
  return !record.relation.remote && !record.local.size && record.hashes.length > 0
    && record.hashes.every(hash => ['AutoV2','SHA256_12'].includes(hash.algorithm));
}
function sameAbbreviatedSha(short,full) {
  return sameName(short,full) && short.hashes.every(hash => full.full.some(value => value.algorithm === 'SHA256' && value.digest.startsWith(hash.digest)));
}

/** Display only generating models, retaining the resolver's original evidence.
 * Compatibility metadata may repeat a structured resource with only a name or
 * an abbreviated SHA-256. Collapse it only into one unambiguous stronger record;
 * never promote its evidence to a confirmed link in this presentation step.
 */
export function filterGenerationModelRelations(relations, {models = []} = {}) {
  const modelMap = new Map(models.map(model => [model.id,model]));
  const records = (Array.isArray(relations) ? relations : []).filter(relation => eligible(relation,modelMap)).map(relation=>evidence(relation,modelMap));
  const ambiguous = new Set(records.filter(record => {
    const peers = records.filter(other => other !== record && sameResource(record,other));
    return !peers.every((a,index) => peers.slice(index+1).every(b => compatible(a,b)));
  }));
  const groups = [];
  const remaining = new Set(records);
  for (const record of records) {
    if (!remaining.delete(record)) continue;
    const group = [record];
    // A full-hash record can connect an earlier provider reference and an
    // earlier filename reference. Collect the entire identity component so
    // its display does not depend on the metadata's reference order.
    for (const item of group) {
      if (ambiguous.has(item)) continue;
      for (const other of remaining) if (!ambiguous.has(other) && sameResource(item,other)) {
        group.push(other); remaining.delete(other);
      }
    }
    // A longer chain may contain identities that disagree without sharing a
    // direct edge. Preserve every reference rather than select one by order.
    if (group.every((a,index) => group.slice(index+1).every(b => compatible(a,b)))) groups.push(group);
    else groups.push(...group.map(item => [item]));
  }
  // AutoV2 and SHA256_12 are prefixes, not independent file identities. Resolve
  // their ambiguity against all full-hash groups before folding name-only refs.
  const abbreviatedGroups = new Map();
  for (const group of groups) {
    if (group.length !== 1 || !abbreviatedSha(group[0])) continue;
    const possible = groups.filter(other => other !== group && other.some(record => sameAbbreviatedSha(group[0],record)) && other.every(record => compatible(group[0],record)));
    if (possible.length !== 1) continue;
    const target = possible[0], sources = abbreviatedGroups.get(target) || [];
    sources.push(group); abbreviatedGroups.set(target,sources);
  }
  for (const [target,sources] of abbreviatedGroups) {
    // Two incompatible aliases must not compete for an identity-free full hash
    // by iteration order (for example, distinct explicit model version IDs).
    if (!sources.every((a,index) => sources.slice(index+1).every(b => compatible(a[0],b[0])))) continue;
    for (const group of sources) { target.push(group[0]); groups.splice(groups.indexOf(group),1); }
  }
  for (const group of [...groups]) {
    if (group.length !== 1 || !group[0].weak) continue;
    const possible = groups.filter(other => other !== group && other.some(record => !record.weak && sameName(group[0],record)) && other.every(record => compatible(group[0],record)));
    if (possible.length !== 1) continue;
    possible[0].push(group[0]); groups.splice(groups.indexOf(group),1);
  }
  return groups.sort((a,b) => Math.min(...a.map(record => records.indexOf(record))) - Math.min(...b.map(record => records.indexOf(record))))
    .map(group => group.reduce((best,record) => record.rank > best.rank ? record : best).relation);
}
