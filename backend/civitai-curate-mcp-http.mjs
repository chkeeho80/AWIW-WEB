import {fail, parseIdentity} from './civitai-client.mjs';
import {normalizeCurateRules, text, CURATE_SORTS, CURATE_PERIODS} from './civitai-curate-rules.mjs';
import {curateFeedPage, curateFeedDetail, curateCatalogSummary, curateCreatorsSummary, curateResourceFinderSummary, curateQuerySummary, curateFeedCacheSummary} from './civitai-curate-mcp-projections.mjs';
import {createCollectionMcpHttpHandler} from './civitai-collection-mcp-http.mjs';
import {createCurateQueryHttpHandler} from './civitai-curate-query-http.mjs';
import {createCurateResourceSummaryHttpHandler} from './civitai-curate-resource-http.mjs';
import {createFeaturedMcpHttpHandler} from './civitai-featured-mcp-http.mjs';

const ROOT = '/api/civitai/curate';
const uuid = prefix => new RegExp('^' + prefix + '_[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$');
const positive = value => Number.isSafeInteger(value) && value > 0;
function bodyFields(value, fields) {
  if (!value || typeof value !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(value)) || Reflect.ownKeys(value).some(key => !fields.includes(key))
    || Object.values(Object.getOwnPropertyDescriptors(value)).some(item => !item.enumerable || !Object.hasOwn(item, 'value'))) throw fail(400, 'Use supported Curate summary fields.');
}
function queryFields(query, fields) {
  const values = {}, seen = new Set();
  for (const [key, value] of query) {if (seen.has(key) || !fields.includes(key)) throw fail(400, 'Use supported Curate summary query fields once.'); seen.add(key); values[key] = value;}
  if (values.view !== 'summary') throw fail(400, 'Use the Curate summary view.'); return values;
}
function bool(value, fallback = false) {if (value === undefined) return fallback; if (typeof value !== 'boolean') throw fail(400, 'Use a boolean Curate option.'); return value;}
function queryBool(value) {if (!['true', 'false'].includes(value)) throw fail(400, 'Use a literal true or false Curate query option.'); return value === 'true';}
function paging(values, maxLimit = 100, defaultLimit = 30) {
  if (values.offset !== undefined && (!/^(0|[1-9][0-9]{0,5})$/.test(values.offset) || Number(values.offset) > 100000)
    || values.limit !== undefined && (!/^[1-9][0-9]{0,2}$/.test(values.limit) || Number(values.limit) > maxLimit)) throw fail(400, 'Use a valid Curate summary page.');
  return {offset: values.offset === undefined ? 0 : Number(values.offset), limit: values.limit === undefined ? defaultLimit : Number(values.limit)};
}
function rulesInput(rules) {
  bodyFields(rules, ['creators', 'resources', 'baseModels', 'includeTerms', 'excludeTerms', 'sort', 'period']);
  for (const [key, max] of [['creators', 8], ['resources', 8], ['baseModels', 8], ['includeTerms', 12], ['excludeTerms', 12]]) {
    if (rules[key] !== undefined && (!Array.isArray(rules[key]) || rules[key].length > max)) throw fail(400, 'Use bounded explicit Curate selector arrays.');
  }
  for (const creator of rules.creators || []) if (typeof creator !== 'string') {
    bodyFields(creator, ['username', 'userId']); text(creator.username, 96, 'Creator'); if (creator.userId !== undefined && !positive(creator.userId)) throw fail(400, 'Use a positive creator ID.');
  }
  for (const resource of rules.resources || []) if (typeof resource !== 'string') {
    bodyFields(resource, ['kind', 'modelId', 'modelVersionId', 'name', 'versionName', 'type', 'creator']);
    for (const key of ['modelId', 'modelVersionId']) if (resource[key] !== undefined && !positive(resource[key])) throw fail(400, 'Use a positive model or version ID.');
    for (const [key, max] of [['name', 192], ['versionName', 192], ['type', 64], ['creator', 96]]) if (resource[key] !== undefined) text(resource[key], max, 'Resource ' + key);
  }
  if (rules.sort !== undefined && !CURATE_SORTS.includes(rules.sort) || rules.period !== undefined && !CURATE_PERIODS.includes(rules.period)) throw fail(400, 'Use a supported Curate sort and period.');
  return normalizeCurateRules(rules);
}
function message(status) {return ({400: 'The Curate summary request is invalid.', 404: 'The selected saved feed was not found.', 405: 'Use a supported Curate summary method and route.',
  409: 'The saved feed or page changed. Reload the feed before continuing.', 428: 'Choose Civitai content ratings before browsing.', 499: 'The Curate request was cancelled.',
  429: 'Civitai is rate limiting requests. Retry later.', 503: 'The Curate service is unavailable.'})[status] || 'The Curate request could not be completed.';}

export function createCurateMcpHttpHandler(operations, {queryOperations, resourceOperations} = {}) {
  const collections = createCollectionMcpHttpHandler(operations);
  const queries = queryOperations && createCurateQueryHttpHandler(queryOperations);
  const resources = resourceOperations && createCurateResourceSummaryHttpHandler(resourceOperations);
  const featured = createFeaturedMcpHttpHandler(operations);
  return async function handle({method, path, body = {}, query, signal}) {
    const featuredResult = await featured({method, path, body, query, signal});
    if (featuredResult) return featuredResult;
    const queryResult = queries && await queries({method, path, body, query, signal});
    if (queryResult) return queryResult;
    const resourceResult = resources && await resources({method, path, body, query, signal});
    if (resourceResult) return resourceResult;
    if (path === ROOT + '/collections' || path.startsWith(ROOT + '/collections/')) return collections({method, path, body, query, signal});
    const feed = /^\/api\/civitai\/curate\/feeds\/(feed_[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})(?:\/(favorite|creators|cache))?$/.exec(path);
    const values = queryFields(query, ['view', ...(path === ROOT + '/feeds' && method === 'GET' ? ['offset', 'limit', 'q', 'favorite'] : feed?.[2] === 'cache' ? ['offset', 'limit', 'includePrompts'] : [])]), options = {signal};
    try {
      if (method === 'GET') bodyFields(body, []);
      if (method === 'GET' && path === ROOT + '/feeds') {
        const page = paging(values), q = values.q === undefined ? '' : text(values.q, 160, 'Feed query'), favorite = values.favorite === undefined ? undefined : queryBool(values.favorite);
        return {data: curateFeedPage(await operations.listFeeds({}, options), {...page, q, favorite})};
      }
      if (method === 'GET' && feed && !feed[2]) return {data: {feed: curateFeedDetail(await operations.getFeed({feedId: feed[1]}, options))}};
      if (method === 'GET' && feed?.[2] === 'cache') {
        const page = paging(values, 50, 24), includePrompts = values.includePrompts === undefined ? false : queryBool(values.includePrompts);
        return {data: curateFeedCacheSummary(await operations.readFeedCache({feedId: feed[1]}, options), {...page, includePrompts})};
      }
      if (method === 'GET' && path === ROOT + '/catalog') return {data: curateCatalogSummary(await operations.getCatalog({}, options))};
      if (method === 'POST' && path === ROOT + '/creators') {
        bodyFields(body, ['query']); const query = text(body.query, 96, 'Creator query'); if (!query) throw fail(400, message(400));
        return {data: curateCreatorsSummary(await operations.searchCreators({query}, options))};
      }
      if (method === 'POST' && path === ROOT + '/resource') {
        bodyFields(body, ['identity']); text(body.identity, 1024, 'Resource identity'); parseIdentity(body.identity);
        return {data: curateResourceFinderSummary(await operations.findResources(body, options))};
      }
      if (method === 'POST' && path === ROOT + '/query') {
        bodyFields(body, ['feedId', 'cursor', 'limit', 'refresh', 'includePrompts']);
        if (!uuid('feed').test(body.feedId) || body.cursor !== undefined && !uuid('curate').test(body.cursor) || body.limit !== undefined && (!positive(body.limit) || body.limit > 50)) throw fail(400, message(400));
        const limit = body.limit ?? 24, refresh = bool(body.refresh), includePrompts = bool(body.includePrompts);
        return {data: curateQuerySummary(await operations.queryFeed({feedId: body.feedId, ...(body.cursor ? {cursor: body.cursor} : {}), limit, refresh}, options), {limit, includePrompts})};
      }
      if (method === 'POST' && path === ROOT + '/feeds') {
        bodyFields(body, body.id === undefined ? ['name', 'rules'] : ['id', 'revision', 'name', 'rules']);
        if (body.id !== undefined && (!uuid('feed').test(body.id) || !positive(body.revision))) throw fail(400, message(400));
        const name = text(body.name, 160, 'Feed name'); if (!name) throw fail(400, message(400)); rulesInput(body.rules);
        return {data: {feed: curateFeedDetail(await operations.saveSummaryFeed(body, options))}};
      }
      if (method === 'POST' && feed?.[2] === 'favorite') {
        bodyFields(body, ['favorite']); if (typeof body.favorite !== 'boolean') throw fail(400, message(400));
        return {data: {feed: curateFeedDetail(await operations.setFavorite({feedId: feed[1], favorite: body.favorite}, options))}};
      }
      if (method === 'POST' && feed?.[2] === 'creators') {
        bodyFields(body, ['username', 'userId']); text(body.username, 96, 'Creator'); if (body.userId !== undefined && !positive(body.userId)) throw fail(400, message(400));
        const result = await operations.addSummaryCreator({...body, feedId: feed[1]}, options); return {data: {feed: curateFeedDetail(result.feed), added: result.added === true}};
      }
      if (method === 'DELETE' && feed && !feed[2]) {
        bodyFields(body, ['revision']); if (!positive(body.revision)) throw fail(400, message(400));
        return {data: await operations.removeFeed({feedId: feed[1], expectedRevision: body.revision}, options)};
      }
      throw fail(405, message(405));
    } catch (error) {throw fail(error.statusCode || 500, message(error.statusCode || 500));}
  };
}
