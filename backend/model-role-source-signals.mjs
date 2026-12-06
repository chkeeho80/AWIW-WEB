const object = value => value && typeof value === 'object' && !Array.isArray(value);
const sha = value => typeof value === 'string' && /^[a-f\d]{64}$/i.test(value) ? value.toLowerCase() : '';
const positive = value => Number.isSafeInteger(value) && value > 0;
const normalize = value => typeof value === 'string' ? value.trim().toLowerCase().replace(/[_\s]+/g, ' ').slice(0, 100) : '';
const creativeTags = new Set(['style','styles','artstyle','art style','character','characters','clothing','clothes','outfit','outfits','costume','costumes']);
const accelerationTags = new Set(['acceleration','accelerator','distillation','distill','sampling','few step','few-step','lcm','lightning','hyper-sd','dmd','dmd2','tdd']);
const baseTags = new Set(['base model','base-model']);
const ambiguousTags = new Set(['tool','tools']);
const supportTypes = new Map([['vae','vae'],['controlnet','controlnet'],['upscaler','upscale'],['textualinversion','embedding'],['textual inversion','embedding'],['ipadapter','adapter']]);
const modifierTypes = new Set(['lora','locon','lycoris','dora']);
const coreTypes = new Set(['checkpoint','diffusion','diffusion model']);
const relevantTag = tag => creativeTags.has(tag) || accelerationTags.has(tag) || baseTags.has(tag) || ambiguousTags.has(tag);

// These are publisher declarations linked to one exact file, not an execution
// of provider prose. Generic genre/name/base-family tags establish no role.
export function createModelRoleSourceSignal({ item, provider, sha256, type, tags, modelId, versionId, repoId, commit, url } = {}) {
  const digest = item?.hashStatus === 'ready' ? sha(item.hash) : '';
  if (!digest || sha(sha256) !== digest || !['civitai','huggingface','civarchive'].includes(provider)) return null;
  if (provider !== 'huggingface' && (!positive(modelId) || !positive(versionId))) return null;
  if (provider === 'huggingface' && (typeof repoId !== 'string' || !/^[\w.-]+\/[\w.-]+$/.test(repoId) || !/^(?:[a-f\d]{40}|[a-f\d]{64})$/i.test(commit || ''))) return null;
  const normalized = [...new Set((Array.isArray(tags) ? tags : []).slice(0, 100).map(normalize).filter(relevantTag))].slice(0, 24);
  const result = { provider, sha256:digest, type:normalize(type || item.kind), tags:normalized };
  if (provider === 'huggingface') Object.assign(result, { repoId, commit }); else Object.assign(result, { modelId, versionId });
  try { const address = new URL(url); if (address.protocol === 'https:' && !address.username && !address.password && ['civitai.com','civarchive.com','huggingface.co'].includes(address.hostname)) result.url = address.href.slice(0, 1000); } catch { /* A source address is optional display evidence. */ }
  return result;
}

export function civitaiModelRoleSignal(item, match) {
  if (!match?.version || match.provisional === true || !['matched','unavailable'].includes(match.status)) return null;
  const digest = match.algorithm === 'SHA256' ? sha(match.digest) : '';
  const exact = digest || match.version.files?.find(file => sha(file.hashes?.SHA256) === sha(item?.hash))?.hashes?.SHA256;
  const version = match.version;
  return createModelRoleSourceSignal({ item, provider:'civitai', sha256:exact, type:version.type, tags:version.tags,
    modelId:version.modelId, versionId:version.id, url:`https://civitai.com/models/${version.modelId}?modelVersionId=${version.id}` });
}

export function modelRoleSourceClaims(item) {
  const proofs = [];
  for (const candidate of (Array.isArray(item?.roleSignals) ? item.roleSignals : []).slice(0, 24)) {
    if (!object(candidate)) continue;
    const signal = createModelRoleSourceSignal({ ...candidate, item });
    if (!signal) continue;
    const tags = signal.tags, support = supportTypes.get(signal.type);
    if (support) { proofs.push({ ...signal, role:'auxiliary', usage:support }); continue; }
    const creative = tags.some(tag => creativeTags.has(tag)), acceleration = tags.some(tag => accelerationTags.has(tag));
    if (modifierTypes.has(signal.type)) {
      // Tags describe publisher vocabulary, not a verified functional adapter.
      // In particular "lightning"/"distill" must never hide a normal LoRA.
      // Exact catalog/receipt/structure evidence is required for that move.
      if (acceleration || tags.some(tag => ambiguousTags.has(tag))) continue;
      if (creative) proofs.push({ ...signal, role:'creative', usage:'creative-modifier' });
    } else if (coreTypes.has(signal.type) && tags.some(tag => baseTags.has(tag)) && !tags.some(tag => ambiguousTags.has(tag))) {
      proofs.push({ ...signal, role:'creative', usage:'generation-core' });
    }
  }
  return proofs;
}
