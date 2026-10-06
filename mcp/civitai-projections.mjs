// Defense at the protocol boundary: allow only the bounded catalog/download
// contract, even if an older HTTP endpoint supplies a full UI/provider object.
const text = (value, max = 200) => typeof value === 'string' ? value.slice(0, max) : undefined;
const number = value => Number.isSafeInteger(value) && value >= 0 ? value : undefined;
const select = (value, strings = [], numbers = [], booleans = []) => Object.fromEntries([
  ...strings.map(key => [key, text(value?.[key])]),
  ...numbers.map(key => [key, number(value?.[key])]),
  ...booleans.map(key => [key, typeof value?.[key] === 'boolean' ? value[key] : undefined]),
].filter(([, value]) => value !== undefined));
const list = (value, max, project) => (Array.isArray(value) ? value : []).slice(0, max).map(project);
const strings = (value, max) => list(value, max, item => text(item, 200)).filter(item => item !== undefined);
// A maximum page must fit the protocol byte limit even for multibyte names.
const catalogText = (value, max = 200) => {
  if (typeof value !== 'string') return undefined;
  let output = '', bytes = 0;
  for (const character of value) {
    const length = Buffer.byteLength(JSON.stringify(character)) - 2;
    if (bytes + length > max) break;
    output += character; bytes += length;
  }
  return output;
};
const page = (value, project) => ({ ...select(value, [], ['total', 'offset', 'limit'], ['hasMore']), items: list(value?.items, 100, project) });
const versionHeader = value => ({
  ...select(value, ['type', 'creator', 'availability', 'createdAt', 'updatedAt', 'checkedAt', 'previewStatus'], ['id', 'modelId', 'fileCount', 'contentRatingsRevision']),
  ...Object.fromEntries(['name', 'modelName', 'baseModel', 'air'].map(key => [key, text(value?.[key], key === 'baseModel' ? 200 : 512)]).filter(([, value]) => value !== undefined)),
});
const file = value => ({
  ...select(value, ['type', 'format', 'precision', 'size', 'sha256'], ['id', 'sizeBytes', 'ownedCount'], ['primary', 'owned']),
  ...(text(value?.name, 512) !== undefined ? { name: text(value.name, 512) } : {}),
});
const modelPage = (modelId, versionId) => Number.isSafeInteger(modelId) && modelId > 0
  ? `https://civitai.com/models/${modelId}${Number.isSafeInteger(versionId) && versionId > 0 ? `?modelVersionId=${versionId}` : ''}` : undefined;
const model = value => ({
  ...select(value, [], ['id', 'versionCount']),
  ...Object.fromEntries(['name', 'type', 'creator', 'description'].map(key => [key, catalogText(value?.[key], key === 'description' ? 600 : key === 'type' ? 100 : 200)]).filter(([, value]) => value !== undefined)),
  ...(modelPage(value?.id) ? { pageUrl: modelPage(value.id) } : {}),
  tags: list(value?.tags, 20, value => catalogText(value, 100)).filter(value => value !== undefined),
  versions: list(value?.versions, 5, value => ({
    ...select(value, [], ['id', 'modelId', 'fileCount']),
    ...Object.fromEntries(['name', 'modelName', 'baseModel', 'type', 'creator', 'previewStatus'].map(key => [key, catalogText(value?.[key], key === 'type' ? 100 : key === 'previewStatus' ? 40 : 200)]).filter(([, value]) => value !== undefined)),
  })),
});
const job = value => ({
  ...select(value, ['id', 'reviewId', 'kind', 'title', 'status', 'destinationId', 'sourceId', 'sha256', 'createdAt', 'updatedAt'],
    ['versionId', 'fileId', 'sizeBytes', 'completedBytes', 'totalBytes'], ['committed', 'hasError', 'hasWarning']),
  ...(text(value?.filename, 512) !== undefined ? { filename: text(value.filename, 512) } : {}),
});

export const civitaiSearch = value => ({
  ...select(value, [], ['limit', 'contentRatingsRevision']), items: list(value?.items, 50, model),
  nextCursor: typeof value?.nextCursor === 'string' ? text(value.nextCursor, 1024) : null,
});
export const civitaiResolved = value => ({
  ...select(value, ['identityKind'], ['modelId', 'versionId', 'fileId', 'versionCount', 'contentRatingsRevision'], ['hasMoreVersions']),
  versions: list(value?.versions, 30, versionHeader),
});
export const civitaiVersion = value => ({
  ...select(value, [], ['fileOffset', 'fileLimit', 'fileCount', 'contentRatingsRevision'], ['hasMoreFiles']),
  version: { ...versionHeader(value?.version),
    ...(text(value?.version?.description, 2000) !== undefined ? { description: text(value.version.description, 2000) } : {}),
    tags: strings(value?.version?.tags, 30), triggerWords: strings(value?.version?.triggerWords, 50),
    files: list(value?.version?.files, 100, file),
  },
});
export const civitaiDestinations = value => page(value, value => select(value, ['id', 'kind', 'label', 'status']));
export const civitaiJobs = value => page(value, job);
export const civitaiJob = value => ({ job: job(value?.job) });
export const civitaiReview = value => ({
  ...select(value, ['reviewId', 'expiresAt', 'destinationId', 'sourceId', 'rule', 'group', 'family', 'sha256'], ['modelId', 'versionId', 'fileId', 'sizeBytes']),
  ...Object.fromEntries(['modelName', 'versionName', 'filename'].map(key => [key, text(value?.[key], 512)]).filter(([, value]) => value !== undefined)),
  ...(text(value?.destination, 4608) !== undefined ? { destination: text(value.destination, 4608) } : {}),
  ...(modelPage(value?.modelId, value?.versionId) ? { sourceUrl: modelPage(value.modelId, value.versionId) } : {}),
  requiresReview: true, privatePaths: true,
});
