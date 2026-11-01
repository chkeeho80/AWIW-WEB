import { parse as parseDevalue } from 'devalue';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const positive = value => Number.isSafeInteger(value) && value > 0;
const record = value => value && typeof value === 'object' && !Array.isArray(value);
const route = (name, input) => '/api/trpc/' + name + '?input=' + encodeURIComponent(JSON.stringify({ json: input }));
const unsupported = () => fail(502, 'Civitai returned unsupported website model details.');
const active = signal => { if (signal?.aborted) throw fail(499, 'The operation was cancelled.'); };
function decode(raw) {
  const value = encoded => {
    try {
      if (typeof encoded === 'string') return parseDevalue(encoded);
      if (record(encoded) && Object.hasOwn(encoded, 'json')) return encoded.json;
    } catch { /* Do not expose serialized provider content in errors. */ }
    throw unsupported();
  };
  if (raw?.error) {
    const error = value(raw.error), status = Number(error?.data?.httpStatus);
    throw fail([401, 403, 404, 429, 503, 504].includes(status) ? status : 502,
      status === 401 || status === 403 ? 'Civitai refused website model reading. Check the API key and model read access.' : status === 429 ? 'Civitai is limiting website model requests. Retry later.' : 'Civitai could not provide this website model.');
  }
  if (!record(raw?.result) || !Object.hasOwn(raw.result, 'data')) throw unsupported();
  return value(raw.result.data);
}

// The website can expose attribution-only versions absent from the public REST
// download catalog. Read their exact metadata without creating download files.
export async function readCivitaiWebsiteVersion(id, { request, normalizeVersion, allowedMedia, signal }) {
  if (!positive(id)) throw fail(400, 'Choose an exact Civitai version ID.');
  const read = async (name, input) => {
    active(signal);
    const result = decode(await request(route(name, input), { signal, limit: 2 * 1024 * 1024 }));
    active(signal);
    return result;
  };
  const version = await read('modelVersion.getById', { id, withFiles: false });
  if (!record(version) || version.id !== id || !record(version.model) || !positive(version.model.id)
    || version.modelId !== undefined && version.modelId !== version.model.id) throw unsupported();
  const modelId = version.model.id, model = await read('model.getById', { id: modelId });
  if (!record(model) || model.id !== modelId || !Array.isArray(model.modelVersions) || model.modelVersions.length > 300) throw unsupported();
  const matches = model.modelVersions.filter(value => value?.id === id);
  if (matches.length !== 1 || matches[0].modelId !== undefined && matches[0].modelId !== modelId) throw unsupported();
  if (typeof version.name !== 'string' || typeof model.name !== 'string' || typeof model.type !== 'string') throw unsupported();
  let images = [], previewError = null;
  try {
    if (model.mode === 'TakenDown') throw fail(404, 'The model does not expose example images.');
    const gallery = await read('image.getImagesForModelVersion', { id });
    if (!record(gallery) || Object.keys(gallery).length > 1 || Object.keys(gallery).some(key => key !== String(id))) throw unsupported();
    const group = gallery[String(id)];
    if (group !== undefined) {
      if (!record(group) || group.modelVersionId !== id || !Array.isArray(group.images) || group.images.length > 50) throw unsupported();
      const seen = new Set();
      for (const image of group.images) {
        if (!record(image) || !positive(image.id) || image.modelVersionId !== undefined && image.modelVersionId !== id) throw unsupported();
        if (image.type && image.type !== 'image' || seen.has(image.id)) continue;
        let url = allowedMedia(image.url);
        if (!url && typeof image.url === 'string' && /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(image.url)) {
          url = `https://image.civitai.com/xG1nkqKTMzGDvpLrqFT7WA/${image.url}/width=800/${image.url}.jpeg`;
        }
        if (!url) continue;
        seen.add(image.id);
        images.push({ ...image, url, type: 'image' });
      }
    }
  } catch (error) {
    active(signal);
    if ([409, 499].includes(error?.statusCode)) throw error;
    previewError = [401, 403].includes(error?.statusCode) ? 'Civitai did not allow reading this version’s example images.' : error?.statusCode === 429 ? 'Civitai is limiting example-image requests. Retry later.' : 'Example images for this exact version could not be confirmed.';
    images = [];
  }
  const tags = Array.isArray(model.tagsOnModels) ? model.tagsOnModels.slice(0, 200).flatMap(value => typeof value?.tag?.name === 'string' ? [value.tag.name] : []) : [];
  const normalized = normalizeVersion({
    id, modelId, name: version.name, description: version.description, baseModel: version.baseModel,
    trainedWords: Array.isArray(version.trainedWords) ? version.trainedWords.slice(0, 200) : [],
    createdAt: version.createdAt instanceof Date ? version.createdAt.toISOString() : version.createdAt,
    updatedAt: version.updatedAt instanceof Date ? version.updatedAt.toISOString() : version.updatedAt,
    availability: version.availability, status: version.status,
    nsfwLevel: version.nsfwLevel, browsingLevel: version.browsingLevel, nsfw: version.nsfw,
    files: [], images,
  }, {
    id: modelId, name: model.name, description: model.description, type: model.type,
    creator: { username: typeof model.user?.username === 'string' ? model.user.username : '' }, tags,
    nsfw: model.nsfw, nsfwLevel: model.nsfwLevel, browsingLevel: model.browsingLevel,
  });
  active(signal);
  return { ...normalized, files: [], metadataOnly: true, metadataSource: 'civitai-website',
    ...(previewError ? { websitePreviewUnavailable: true, previewError } : {}) };
}
