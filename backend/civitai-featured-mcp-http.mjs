import {fail} from './civitai-client.mjs';
import {featuredQuerySummary, featuredCacheSummary, featuredImageSummary} from './civitai-featured-mcp-projections.mjs';

const ROOT = '/api/civitai/curate/featured';
const cursorPattern = /^featured_[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const positive = value => Number.isSafeInteger(value) && value > 0;
function bodyFields(value, fields) {
  if (!value || typeof value !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(value)) || Reflect.ownKeys(value).some(key => !fields.includes(key))
    || Object.values(Object.getOwnPropertyDescriptors(value)).some(item => !item.enumerable || !Object.hasOwn(item, 'value'))) throw fail(400, message(400));
}
function queryFields(query, fields) {
  const values = {}, seen = new Set();
  for (const [key, value] of query) {if (seen.has(key) || !fields.includes(key)) throw fail(400, message(400)); seen.add(key); values[key] = value;}
  if (values.view !== 'summary') throw fail(400, message(400));
  return values;
}
function bool(value) {if (value === undefined) return false; if (typeof value !== 'boolean') throw fail(400, message(400)); return value;}
function queryBool(value) {if (value === undefined) return false; if (!['true', 'false'].includes(value)) throw fail(400, message(400)); return value === 'true';}
function limit(value, query = false) {
  if (value === undefined) return 24;
  if (query && (typeof value !== 'string' || !/^[1-9][0-9]?$/.test(value))) throw fail(400, message(400));
  const number = query ? Number(value) : value;
  if (!positive(number) || number > 50) throw fail(400, message(400));
  return number;
}
function message(status) {
  return ({400: 'The Featured Images summary request is invalid.', 401: 'Civitai did not allow Featured Images reading. Check its configured read access.',
    403: 'Civitai did not allow Featured Images reading. Check its configured read access.',
    404: 'This Featured image is unavailable in the current source. Read Featured Images again.', 405: 'Use a supported Featured Images summary method and route.',
    409: 'The Featured Images page or its settings changed. Restart from the first page.', 428: 'Choose Civitai content ratings before browsing.',
    429: 'Civitai is rate limiting Featured Images requests. Retry later.', 499: 'The Featured Images request was cancelled.',
    502: 'Civitai returned unsupported Featured Images data.', 503: 'The Featured Images service is unavailable.',
    504: 'The Featured Images request timed out. Retry later.'})[status] || 'The Featured Images request could not be completed.';
}

export function createFeaturedMcpHttpHandler(operations) {
  return async function handle({method, path, body = {}, query = new URLSearchParams(), signal}) {
    if (path !== ROOT && !path.startsWith(ROOT + '/')) return null;
    try {
      const image = new RegExp('^' + ROOT + '/images/([1-9][0-9]*)$').exec(path);
      const sync = new RegExp('^' + ROOT + '/sync/(featured_sync_[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$').exec(path);
      const values = queryFields(query, ['view', ...(method === 'GET' && path === ROOT + '/cache' ? ['limit', 'includePrompts'] : method === 'GET' && (image || sync) ? ['includePrompts'] : [])]);
      const options = {signal};
      if (method === 'GET') bodyFields(body, []);
      if (method === 'POST' && path === ROOT + '/query') {
        bodyFields(body, ['limit', 'cursor', 'refresh', 'includePrompts']);
        if (body.cursor !== undefined && (typeof body.cursor !== 'string' || !cursorPattern.test(body.cursor))) throw fail(400, message(400));
        const pageLimit = limit(body.limit), refresh = bool(body.refresh), includePrompts = bool(body.includePrompts);
        if (body.cursor && refresh) throw fail(400, message(400));
        const result = await operations.queryFeatured({limit: pageLimit, ...(body.cursor ? {cursor: body.cursor} : {}), refresh}, options);
        return {data: featuredQuerySummary(result, {limit: pageLimit, includePrompts})};
      }
      if (method === 'GET' && path === ROOT + '/cache') {
        const pageLimit = limit(values.limit, true), includePrompts = queryBool(values.includePrompts);
        return {data: featuredCacheSummary(await operations.readFeaturedCache({limit: pageLimit}, options), {limit: pageLimit, includePrompts})};
      }
      if (method === 'GET' && image) {
        const imageId = Number(image[1]), includePrompts = queryBool(values.includePrompts);
        if (!positive(imageId) || imageId > 2147483647) throw fail(400, message(400));
        const result = await operations.getFeaturedImage({imageId}, options);
        if (result?.image?.id !== imageId) throw fail(502, message(502));
        return {data: featuredImageSummary(result, {includePrompts})};
      }
      if (method === 'GET' && sync) {
        const includePrompts = queryBool(values.includePrompts);
        return {data: featuredQuerySummary(await operations.readFeaturedSync({syncId: sync[1]}, options), {limit: 50, includePrompts})};
      }
      throw fail(405, message(405));
    } catch (error) {throw fail(error.statusCode || 500, message(error.statusCode || 500));}
  };
}
