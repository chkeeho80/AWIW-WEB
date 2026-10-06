import {fail} from './civitai-client.mjs';
import {collectionPage, collectionDetail, collectionSearchSummary, collectionQuerySummary, collectionCacheSummary} from './civitai-collection-mcp-projections.mjs';

const ROOT = '/api/civitai/curate/collections';
const positive = value => Number.isSafeInteger(value) && value > 0;
const validId = value => positive(value) && value <= 2147483647;
const cursorPattern = /^collection_[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
function bodyFields(value, fields) {
  if (!value || typeof value !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(value)) || Reflect.ownKeys(value).some(key => !fields.includes(key))
    || Object.values(Object.getOwnPropertyDescriptors(value)).some(item => !item.enumerable || !Object.hasOwn(item, 'value'))) throw fail(400, 'Use supported collection summary fields.');
}
function queryFields(query, fields) {
  const values = {}, seen = new Set();
  for (const [key, value] of query) {if (seen.has(key) || !fields.includes(key)) throw fail(400, 'Use supported collection summary query fields once.'); seen.add(key); values[key] = value;}
  if (values.view !== 'summary') throw fail(400, 'Use the collection summary view.'); return values;
}
function text(value, max) {if (typeof value !== 'string' || value.length > max || /[\u0000-\u001f\u007f-\u009f\p{Cf}]/u.test(value)) throw fail(400, 'Use a bounded collection query without control characters.'); return value.trim();}
function bool(value) {if (value === undefined) return false; if (typeof value !== 'boolean') throw fail(400, 'Use a boolean collection option.'); return value;}
function queryBool(value) {if (!['true', 'false'].includes(value)) throw fail(400, 'Use a literal true or false collection option.'); return value === 'true';}
function paging(values, maxLimit = 100, defaultLimit = 30) {
  if (values.offset !== undefined && (!/^(0|[1-9][0-9]{0,5})$/.test(values.offset) || Number(values.offset) > 100000)
    || values.limit !== undefined && (!/^[1-9][0-9]{0,2}$/.test(values.limit) || Number(values.limit) > maxLimit)) throw fail(400, 'Use a valid collection summary page.');
  return {offset: values.offset === undefined ? 0 : Number(values.offset), limit: values.limit === undefined ? defaultLimit : Number(values.limit)};
}
function message(status) {return ({400: 'The collection summary request is invalid.', 404: 'The selected collection is unavailable or is not registered.',
  405: 'Use a supported collection summary method and route.', 409: 'The collection or page changed. Reload it before continuing.', 428: 'Choose Civitai content ratings before browsing.',
  499: 'The collection request was cancelled.', 502: 'Civitai returned an unsupported or oversized collection page. Refresh the collection.',
  429: 'Civitai is rate limiting collection requests. Retry later.', 503: 'The collection service is unavailable.'})[status] || 'The collection request could not be completed.';}

export function createCollectionMcpHttpHandler(operations) {
  return async function handle({method, path, body = {}, query, signal}) {
    try {
      const match = /^\/api\/civitai\/curate\/collections\/([1-9][0-9]*)(?:\/(query|cache))?$/.exec(path);
      const values = queryFields(query, ['view', ...(path === ROOT && method === 'GET' ? ['offset', 'limit', 'q'] : match?.[2] === 'cache' && method === 'GET' ? ['offset', 'limit', 'includePrompts'] : [])]), options = {signal};
      if (method === 'GET') bodyFields(body, []);
      if (method === 'GET' && path === ROOT) {
        const page = paging(values), q = values.q === undefined ? '' : text(values.q, 100);
        return {data: collectionPage(await operations.listCollections({}, options), {...page, q})};
      }
      if (method === 'POST' && path === ROOT + '/search') {
        bodyFields(body, ['query', 'sort', 'cursor']); const query = body.query === undefined ? '' : text(body.query, 100), sort = body.sort === undefined ? 'Most Followers' : body.sort;
        if (!['Newest', 'Most Followers'].includes(sort) || body.cursor !== undefined && (typeof body.cursor !== 'string' || !cursorPattern.test(body.cursor))) throw fail(400, message(400));
        return {data: collectionSearchSummary(await operations.searchCollections({query, sort, ...(body.cursor ? {cursor: body.cursor} : {})}, options))};
      }
      if (method === 'POST' && path === ROOT + '/register') {
        bodyFields(body, ['collectionId']); if (!validId(body.collectionId)) throw fail(400, message(400));
        return {data: {collection: collectionDetail(await operations.registerCollection({identity: body.collectionId}, options))}};
      }
      if (match && !validId(Number(match[1]))) throw fail(400, message(400));
      const collectionId = match ? Number(match[1]) : null;
      if (method === 'GET' && match && !match[2]) return {data: {collection: collectionDetail(await operations.getCollection({collectionId}, options))}};
      if (method === 'GET' && match?.[2] === 'cache') {
        const page = paging(values, 50, 24), includePrompts = values.includePrompts === undefined ? false : queryBool(values.includePrompts);
        return {data: collectionCacheSummary(await operations.readCollectionCache({collectionId}, options), {...page, includePrompts})};
      }
      if (method === 'POST' && match?.[2] === 'query') {
        bodyFields(body, ['cursor', 'limit', 'refresh', 'includePrompts']);
        if (body.cursor !== undefined && (typeof body.cursor !== 'string' || !cursorPattern.test(body.cursor)) || body.limit !== undefined && (!positive(body.limit) || body.limit > 50)) throw fail(400, message(400));
        const limit = body.limit ?? 24, refresh = bool(body.refresh), includePrompts = bool(body.includePrompts);
        return {data: collectionQuerySummary(await operations.querySummaryCollection({collectionId, ...(body.cursor ? {cursor: body.cursor} : {}), limit, refresh}, options), {limit, includePrompts})};
      }
      if (method === 'DELETE' && match && !match[2]) {
        bodyFields(body, ['revision']); if (!positive(body.revision)) throw fail(400, message(400));
        return {data: await operations.unregisterCollection({collectionId, expectedRevision: body.revision}, options)};
      }
      throw fail(405, message(405));
    } catch (error) {throw fail(error.statusCode || 500, message(error.statusCode || 500));}
  };
}
