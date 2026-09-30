// Local evidence is intentionally broader than hashes supported by Civitai's API.
// SHA256_12 and AutoV3 have equal lengths but identify different bytes.
const algorithms = {SHA256:64, AutoV1:8, AutoV2:10, SHA256_12:12, AutoV3:12, AutoV3Full:64, BLAKE3:64, CRC32:8};
const key = value => String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export const strongHash = hash => ['SHA256','BLAKE3','AutoV3Full'].includes(hash?.algorithm);
export function referenceHash(algorithm, digest) {
  const value = String(digest || '').trim().toUpperCase();
  if (!key(algorithm)) return /^[A-F0-9]{8,128}$/.test(value) ? {algorithm:'', digest:value} : null;
  const name = Object.keys(algorithms).find(name => key(name) === key(algorithm));
  return name && value.length === algorithms[name] && /^[A-F0-9]+$/.test(value) ? {algorithm:name, digest:value} : null;
}
export function modelHashes(model) {
  if (model.hashStatus && model.hashStatus !== 'ready') return {};
  const hashes = (model.hashes || []).filter(hash => !hash.status || hash.status === 'ready')
    .map(hash => referenceHash(hash.algorithm, hash.digest)).filter(hash => hash?.algorithm);
  if (!model.hashes?.length && model.hash) {
    const sha = referenceHash('SHA256', model.hash); if (sha) hashes.push(sha);
  }
  return Object.fromEntries(hashes.map(hash => [hash.algorithm, hash.digest]));
}
export function referenceHashes(reference, models) {
  const values = [referenceHash(reference.hash_algorithm || reference.algorithm, reference.hash),
    ...(Array.isArray(reference.hashes) ? reference.hashes.map(hash => hash && typeof hash === 'object' ? referenceHash(hash.algorithm, hash.digest || hash.hash) : null) : [])].filter(Boolean);
  return values.map(hash => {
    if (hash.algorithm) return hash;
    // Never infer the algorithm from digest length alone. Unknown provenance is
    // resolved only by one currently available local file and one stored algorithm.
    const matches = models.flatMap(model => Object.entries(model.values).filter(([,digest]) => digest === hash.digest).map(([algorithm]) => ({id:model.id, algorithm})));
    return matches.length === 1 ? {...hash, algorithm:matches[0].algorithm} : hash;
  });
}
export const hashMatch = (hashes, values) => hashes.some(hash => hash.algorithm && values[hash.algorithm] === hash.digest)
  && hashes.every(hash => !hash.algorithm || !values[hash.algorithm] || values[hash.algorithm] === hash.digest);
export const matchedHash = (hashes, values) => hashes.find(hash => strongHash(hash) && values[hash.algorithm] === hash.digest)
  || hashes.find(hash => hash.algorithm && values[hash.algorithm] === hash.digest);
export function modelName(value) {
  const name = String(value || '').trim().replace(/\\/g, '/').split('/').at(-1);
  return !name || name === '.' || name === '..' || name.length > 512 || name.includes('\0') ? '' : name.replace(/[A-Z]/g, char => char.toLowerCase());
}
export function nameMatch(reference, model) {
  const name = modelName(reference), filename = modelName(model.file || model.path);
  // Strip only the catalog filename's known extension, never a reference suffix.
  // Display titles are not file identities, even if only one title matches.
  return !!name && !!filename && [filename, filename.replace(/\.(safetensors|ckpt|pt|pth|bin|gguf)$/i, '')].includes(name);
}
export function uniqueFilenameMatch(reference, models) {
  if (reference.hash || (Array.isArray(reference.hashes) ? reference.hashes.length : reference.hashes != null) || reference.air || reference.url
    || ['modelId','versionId','fileId'].some(field => reference[field] != null && reference[field] !== '')) return null;
  const matches = models.filter(model => model.availability === 'available' && kindMatch(reference, model) && nameMatch(reference.name, model));
  return matches.length === 1 ? matches[0] : null;
}
export function kindMatch(reference, model) {
  const kind = key(reference.kind || reference.type), current = key(model.kind);
  const aliases = {LORA:'LORA', LOCON:'LORA', LYCORIS:'LORA', CHECKPOINT:'CHECKPOINT', DIFFUSION:'DIFFUSION', DIFFUSIONMODEL:'DIFFUSION', VAE:'VAE', CONTROLNET:'CONTROLNET', UPSCALER:'UPSCALER'};
  return !aliases[kind] || !current || aliases[kind] === (aliases[current] || current);
}
export const sameFormat = (a,b) => String(a || '').toLowerCase().replace(/^safetensors?$/, 'safetensors') === String(b || '').toLowerCase().replace(/^safetensors?$/, 'safetensors');
