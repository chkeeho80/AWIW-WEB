import {fail} from './civitai-studio-validation.mjs';
import {studioResourceProfile, studioResourceHeader, studioResourcePage, studioResourcePreviews} from './civitai-studio-resource-mcp-projections.mjs';

const ROOT = '/api/civitai/studio';
const SOURCES = ['all', 'recent', 'favorites', 'mine'];
const positive = value => Number.isSafeInteger(value) && value > 0;
const boundedString = (value, max) => typeof value === 'string' && value.isWellFormed() && value.length <= max
  && !/[\u0000-\u001f\u007f-\u009f\p{Cf}]/u.test(value);
const invalidInput = () => {throw fail(400, 'Use supported Studio resource summary inputs.');};
const MESSAGES = {
  400: 'The Studio resource request is invalid.',
  401: 'Civitai requires a configured API key for this request.',
  403: 'Civitai refused this resource request.',
  404: 'The selected resource version is not saved or cached.',
  405: 'Use a supported Studio resource method.',
  409: 'The saved resource identity changed. Read it before continuing.',
  428: 'Choose Civitai content ratings before browsing resources.',
  429: 'Civitai limited this resource request.',
  499: 'The Studio resource request was cancelled.',
  502: 'The Studio resource source could not provide a valid bounded page.',
  503: 'The Studio resource service is unavailable.',
  504: 'The Civitai resource request timed out.',
};

function fields(value, allowed) {
  if (!value || typeof value !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(value))
    || Reflect.ownKeys(value).some(key => !allowed.includes(key))
    || Object.values(Object.getOwnPropertyDescriptors(value)).some(item => !item.enumerable || !Object.hasOwn(item, 'value'))) invalidInput();
}

function listInput(values) {
  const source = values.source ?? 'recent', q = values.q ?? '', cursor = values.cursor ?? '';
  if (!SOURCES.includes(source) || !boundedString(q, 512) || !boundedString(cursor, 2048)) invalidInput();
  if (cursor && (['recent', 'favorites'].includes(source)
    ? !/^local:(0|[1-9][0-9]{0,5})$/.test(cursor) : cursor.startsWith('local:'))) invalidInput();
  return {source, q, cursor, view: 'summary'};
}

function previewIds(raw = '') {
  if (!boundedString(raw, 1200) || raw && !/^[1-9][0-9]*(?:,[1-9][0-9]*)*$/.test(raw)) invalidInput();
  const ids = raw ? raw.split(',').map(Number) : [];
  if (ids.length > 50 || ids.some(id => !positive(id)) || new Set(ids).size !== ids.length) invalidInput();
  return ids;
}

function profileInput(body) {
  fields(body, ['username']);
  if (!boundedString(body.username, 100)) invalidInput();
  const normalized = body.username.trim().replace(/^@/, '');
  if (normalized !== normalized.trim() || normalized && !/^[\p{L}\p{N}_. -]+$/u.test(normalized)) invalidInput();
  // The owner performs the established trim/leading-@ normalization.
  return {body, normalized};
}

export function createStudioResourceMcpHttpHandler(operations) {
  return async function handle({method, path, body = {}, query, signal}) {
    const matched = path.match(/^\/api\/civitai\/studio\/resources\/([^/]+)\/(selected|favorite)$/);
    const isList = path === ROOT + '/resources', isProfile = path === ROOT + '/resource-profile';
    const isPreview = path === ROOT + '/resource-previews';
    if (!matched && !isList && !isProfile && !isPreview) return null;
    try {
      const values = {}, options = {signal};
      const allowed = isList && method === 'GET' ? ['view', 'source', 'q', 'cursor']
        : isPreview && method === 'GET' ? ['view', 'ids'] : ['view'];
      for (const [key, value] of query) {
        if (Object.hasOwn(values, key) || !allowed.includes(key)) invalidInput();
        values[key] = value;
      }
      if (values.view !== 'summary') invalidInput();
      if (method === 'GET') fields(body, []);

      if (isList && method === 'GET') {
        const input = listInput(values);
        return {data: studioResourcePage(await operations.listResources(input, options), input.source)};
      }
      if (isProfile && method === 'GET') return {data: studioResourceProfile(await operations.getResourceProfile({}, options))};
      if (isPreview && method === 'GET') {
        const ids = previewIds(values.ids);
        return {data: studioResourcePreviews(await operations.readResourcePreviews({ids}, options), ids)};
      }
      if (isProfile && method === 'POST') {
        const input = profileInput(body);
        return {data: studioResourceProfile(await operations.saveResourceProfile(input.body, options), input.normalized)};
      }
      if (matched && method === 'POST') {
        const versionId = Number(matched[1]);
        if (!positive(versionId) || String(versionId) !== matched[1]) invalidInput();
        const favorite = matched[2] === 'favorite';
        fields(body, favorite ? ['favorite'] : []);
        if (favorite && typeof body.favorite !== 'boolean') invalidInput();
        const operation = favorite ? 'setResourceFavorite' : 'selectResource';
        const resource = studioResourceHeader(await operations[operation]({...body, versionId, view: 'summary'}, options));
        if (resource.id !== versionId || favorite && resource.favorite !== body.favorite) throw fail(502, MESSAGES[502]);
        return {data: {resource}};
      }
      throw fail(405, MESSAGES[405]);
    } catch (error) {
      const status = Object.hasOwn(MESSAGES, error.statusCode) ? error.statusCode : 502;
      throw fail(status, MESSAGES[status]);
    }
  };
}
