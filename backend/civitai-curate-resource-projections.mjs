const array = value => Array.isArray(value) ? value : [];
const positive = value => Number.isSafeInteger(value) && value > 0 ? value : null;
const sensitive = /(?:https?:\/\/|[A-Za-z]:[\\/]|[\\/]|\bBearer\s+\S+|\b(?:api[_-]?key|authorization|password|access[_-]?token|token|secret)\s*[:=]|\.safetensors\b|\.ckpt\b)/i;
const label = (value, max = 192) => {
  if (typeof value !== 'string' || !value.isWellFormed() || /[\p{Cc}\p{Cf}]/u.test(value) || sensitive.test(value)) return '';
  let output = '', bytes = 0;
  for (const character of value.trim()) {const size = Buffer.byteLength(JSON.stringify(character)) - 2; if (bytes + size > max) break; output += character; bytes += size;}
  return output;
};
const reference = value => ({modelId: positive(value?.modelId), versionId: positive(value?.versionId),
  hash: typeof value?.hash === 'string' && value.hash.length >= 8 && value.hash.length <= 128 && !/[^a-f\d]/i.test(value.hash) ? value.hash : '',
  algorithm: label(value?.algorithm, 32), name: label(value?.name), type: label(value?.type, 64), ...(label(value?.versionName) ? {versionName:label(value.versionName)} : {})});
const assetId = value => typeof value === 'string' && value.length === 42 && /^model_[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value) ? value : null;
const status = value => ['matched', 'candidate', 'unresolved', 'error'].includes(value) ? value : 'unresolved';
const warningCodes = new Map([
  ['Linked image resources could not be checked.', 'image_resources_unavailable'],
  ['The public image page could not provide linked model details.', 'image_page_resources_unavailable'],
  ['Civitai image resource records could not be checked.', 'image_resources_unavailable'],
  ['Some linked model details could not be loaded.', 'model_details_unavailable'],
]);

// A resource identity is evidence about a selected image, not a downloadable
// file. Keep paths, previews, raw metadata and resolver/provider errors private.
export function curateImageResourceSummary(result, imageId) {
  const references = array(result.references), items = array(result.items);
  return {imageId, references: references.slice(0, 40).map(reference), referenceCount: references.length,
    referenceLimitReached: references.length >= 40, referencesTruncated: references.length > 40,
    items: items.slice(0, 40).map(item => {
      const candidates = array(item.candidates);
      return {reference: reference(item.reference), status: status(item.status),
        ...(item.attribution?.source === 'civitai-image-resources' ? {attribution:{source:'civitai-image-resources',modelId:positive(item.attribution.modelId),versionId:positive(item.attribution.versionId),name:label(item.attribution.name),versionName:label(item.attribution.versionName),type:label(item.attribution.type,64)}} : {}),
        localCandidates: candidates.slice(0, 8).map(candidate => ({assetId: assetId(candidate.id), name: label(candidate.name),
          confidence: ['exact', 'resource', 'candidate'].includes(candidate.confidence) ? candidate.confidence : 'candidate',
          basis: candidate.basis === 'Civitai version/file' ? 'Civitai resource' : label(candidate.basis, 96),
          modelId: positive(candidate.provider?.modelId), modelVersionId: positive(candidate.provider?.versionId)})),
        localCandidateCount: candidates.length, localCandidatesTruncated: candidates.length > 8,
        remote: item.remote ? {modelId: positive(item.remote.modelId), modelVersionId: positive(item.remote.versionId ?? item.remote.id),
          name: label(item.remote.name ?? item.remote.modelName), versionName: label(item.remote.version ?? item.remote.versionName),
          type: label(item.remote.type, 64), creator: label(item.remote.creator, 96), ...(item.remote.metadataOnly===true ? {metadataOnly:true,metadataSource:item.remote.metadataSource==='civitai-website'?'civitai-website':'unconfirmed'} : {})} : null};
    }), total: items.length, hasMore: items.length > 40,
    warnings: [...new Set(array(result.warnings).map(value => warningCodes.get(value) || 'resource_details_unavailable'))].slice(0, 4)};
}
