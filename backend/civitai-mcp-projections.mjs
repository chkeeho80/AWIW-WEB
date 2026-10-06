const text = (value, max = 200) => typeof value === 'string' ? value.slice(0, max) : '';
// Bound the serialized JSON bytes, including escaped controls and lone
// surrogates, so every full catalog page fits before the MCP boundary.
const catalogText = (value, max = 200) => {
  if (typeof value !== 'string') return '';
  let output = '', bytes = 0;
  for (const character of value) {
    const length = Buffer.byteLength(JSON.stringify(character)) - 2;
    if (bytes + length > max) break;
    output += character; bytes += length;
  }
  return output;
};
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
const id = value => Number.isSafeInteger(value) && value > 0 ? value : null;
const list = (value, max) => Array.isArray(value) ? value.slice(0, max) : [];
export const civitaiFileSize = file => { const bytes = Math.round(Number(file?.sizeKB) * 1024); return Number.isSafeInteger(bytes) && bytes > 0 && bytes <= 100 * 1024 ** 3 ? bytes : null; };
const sha = value => typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value) ? value.toUpperCase() : null;
const pageUrl = (modelId, versionId) => id(modelId) ? `https://civitai.com/models/${modelId}${id(versionId) ? '?modelVersionId=' + versionId : ''}` : null;
export function civitaiVersionSummary(version) {
  return {id: id(version.id), modelId: id(version.modelId), modelName: text(version.modelName, 512), name: text(version.name, 512),
    baseModel: text(version.baseModel), type: text(version.type, 100), creator: text(version.creator), fileCount: count(version.files?.length),
    previewStatus: text(version.previewStatus, 40), pageUrl: pageUrl(version.modelId, version.id)};
}
export function civitaiSearchSummary(result, limit = 20) {
  const grouped = new Map();
  for (const version of result.versions || []) {const model = grouped.get(version.modelId) || {id: version.modelId, name: version.modelName, type: version.type, creator: version.creator, description: version.description, tags: version.tags, versions: []}; model.versions.push(version); grouped.set(version.modelId, model);}
  const header = version => ({...civitaiVersionSummary(version), ...Object.fromEntries(['modelName', 'name', 'baseModel', 'type', 'creator', 'previewStatus'].map(key => [key, catalogText(version[key], key === 'type' ? 100 : key === 'previewStatus' ? 40 : 200)]))});
  return {items: list(result.items || [...grouped.values()], limit).map(model => ({id: id(model.id), name: catalogText(model.name), type: catalogText(model.type, 100), creator: catalogText(model.creator),
    description: catalogText(model.description, 600), tags: list(model.tags, 20).map(value => catalogText(value, 100)), pageUrl: pageUrl(model.id),
    versionCount: count(model.versions?.length), versions: list(model.versions, 5).map(header)})),
    nextCursor: result.nextCursor ? text(result.nextCursor, 1024) : null, limit, contentRatingsRevision: count(result.contentRatingsRevision)};
}
export function civitaiResolveSummary(result) {
  const identity = result.identity || {}, versions = result.versions || (result.items || []).flatMap(item => item.versions || []), modelIds = new Set(versions.map(version => version.modelId));
  return {identityKind: text(identity.kind, 20), modelId: id(identity.modelId) || (modelIds.size === 1 ? id(versions[0].modelId) : null), versionId: id(identity.versionId), fileId: id(result.fileId),
    versions: list(versions, 30).map(civitaiVersionSummary), versionCount: versions.length, hasMoreVersions: versions.length > 30,
    contentRatingsRevision: count(result.contentRatingsRevision)};
}
export function civitaiVersionDetail(version, {fileOffset = 0, fileLimit = 30} = {}) {
  const files = Array.isArray(version.files) ? version.files : [];
  return {version: {...civitaiVersionSummary(version), description: text(version.description, 2000), tags: list(version.tags, 30).map(value => text(value, 100)),
    triggerWords: list(version.triggerWords, 50).map(value => text(value)), createdAt: text(version.createdAt, 40) || null, updatedAt: text(version.updatedAt, 40) || null,
    availability: text(version.availability, 80), files: files.slice(fileOffset, fileOffset + fileLimit).map(file => ({id: id(file.id), name: text(file.name, 255),
      type: text(file.type, 100), sizeBytes: civitaiFileSize(file), primary: file.primary === true, format: text(file.format, 100), precision: text(file.precision, 100),
      size: text(file.size, 100), sha256: sha(file.hashes?.SHA256), owned: Boolean(file.ownedIds?.length), ownedCount: count(file.ownedIds?.length)}))},
    fileOffset, fileLimit, fileCount: files.length, hasMoreFiles: fileOffset + fileLimit < files.length, contentRatingsRevision: count(version.contentRatingsRevision)};
}
export function civitaiDownloadJobSummary(job) {
  const reviewed = job.review || {}, payload = job.payload || {};
  return {id: text(job.id, 200), reviewId: text(job.reviewId, 36) || null, kind: 'download', title: text(job.title, 255), status: text(job.status, 40),
    versionId: id(payload.versionId), fileId: id(payload.fileId), destinationId: text(reviewed.destinationId, 200) || text(payload.sourceId, 200) || 'automatic',
    sourceId: text(job.routing?.sourceId || payload.sourceId, 200) || null, filename: text(reviewed.filename || job.routing?.filename || job.title, 255),
    sha256: sha(reviewed.sha256 || job.verifiedDigest || job.result?.sha256), sizeBytes: id(reviewed.sizeBytes), completedBytes: count(job.completed), totalBytes: count(job.total),
    createdAt: text(job.createdAt, 40), updatedAt: text(job.updatedAt, 40), committed: job.committed === true, hasError: Boolean(job.error), hasWarning: Boolean(job.warning),
    ...(['builtin', 'aria2'].includes(job.transfer?.engine) ? {transfer: {engine: job.transfer.engine, resumed: job.transfer.resumed === true}, resumeAvailable: job.resumeAvailable === true} : {})};
}
