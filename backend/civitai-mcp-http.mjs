import {fail, parseIdentity} from './civitai-client.mjs';
import {civitaiSearchSummary, civitaiResolveSummary, civitaiVersionDetail, civitaiDownloadJobSummary} from './civitai-mcp-projections.mjs';

export const civitaiSummaryId = value => Number.isSafeInteger(value) && value > 0;
export const civitaiSummaryUuid = value => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
export const civitaiSummaryString = (value, max) => typeof value === 'string' && value.length > 0 && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value);
export function civitaiSummaryBody(body, fields) {
  if (!body || typeof body !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(body)) || Reflect.ownKeys(body).some(key => !fields.includes(key))
    || Object.values(Object.getOwnPropertyDescriptors(body)).some(value => !value.enumerable || !Object.hasOwn(value, 'value')))
    throw fail(400, 'Use supported Civitai summary request fields.');
}
function queryFields(query, allowed) {
  const result = {}, seen = new Set();
  for (const [key, value] of query) {
    if (!allowed.includes(key) || seen.has(key) || typeof value !== 'string') throw fail(400, 'Use supported Civitai summary query fields once.');
    result[key] = value; seen.add(key);
  }
  if (result.view !== 'summary') throw fail(400, 'Use the Civitai summary view.');
  return result;
}
function page(query, offsetField = 'offset', limitField = 'limit', defaultLimit = 30, maxLimit = 100) {
  const offset = query[offsetField], limit = query[limitField];
  if (offset !== undefined && (!/^(0|[1-9][0-9]{0,5})$/.test(offset) || Number(offset) > 100000)
    || limit !== undefined && (!/^[1-9][0-9]{0,2}$/.test(limit) || Number(limit) > maxLimit)) throw fail(400, 'Use a valid Civitai summary page.');
  return {[offsetField]: offset === undefined ? 0 : Number(offset), [limitField]: limit === undefined ? defaultLimit : Number(limit)};
}
const errorCodes = new Set(['review-required', 'review-stale', 'destination-conflict', 'file-unverified']);
const message = status => ({400: 'The Civitai summary request is invalid.', 401: 'Civitai refused this request. Check resource access.',
  403: 'Civitai refused this request. Check resource access.', 404: 'The selected Civitai record was not found.', 405: 'Use a supported Civitai summary method and route.',
  409: 'The selected file or destination changed. Review the download again.', 428: 'Choose Civitai content ratings before browsing.',
  429: 'Civitai is rate limiting requests. Retry later.', 499: 'The Civitai request was cancelled.', 503: 'Civitai is unavailable.', 504: 'The Civitai request timed out.'})[status] || 'The Civitai request could not be completed.';

// This view is an explicit AI-facing envelope. All raw browser routes retain
// their existing owner and payloads when view is absent.
export function createCivitaiMcpHttpHandler(operations) {
  return async function handle({method, path, query, body = {}, signal}) {
    const options = {signal}, job = /^\/api\/civitai\/jobs\/(job_[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})(\/cancel)?$/.exec(path),
      version = /^\/api\/civitai\/versions\/([1-9][0-9]{0,15})$/.exec(path);
    const fields = path === '/api/civitai/search' ? ['q', 'type', 'base', 'username', 'tag', 'cursor', 'sort', 'period', 'limit']
      : version ? ['cached', 'fileOffset', 'fileLimit'] : path === '/api/civitai/jobs' ? ['offset', 'limit', 'status', 'reviewId']
      : path === '/api/civitai/download/destinations' ? ['offset', 'limit'] : [];
    const values = queryFields(query, ['view', ...fields]);
    if (method === 'GET') civitaiSummaryBody(body, []);
    else if (method === 'POST' && path === '/api/civitai/resolve') {
      civitaiSummaryBody(body, ['identity']); if (!civitaiSummaryString(body.identity, 1024)) throw fail(400, 'Use a bounded Civitai identity.'); parseIdentity(body.identity);
    } else if (method === 'POST' && path === '/api/civitai/download/review') {
      civitaiSummaryBody(body, ['versionId', 'fileId', 'destinationId']);
      if (!civitaiSummaryId(body.versionId) || !civitaiSummaryId(body.fileId) || body.destinationId !== undefined && !civitaiSummaryString(body.destinationId, 200)) throw fail(400, 'Choose an exact Civitai version, file and configured destination.');
    } else if (method === 'POST' && path === '/api/civitai/download') {
      civitaiSummaryBody(body, ['reviewId']); if (!civitaiSummaryUuid(body.reviewId)) throw fail(400, 'Use a valid Civitai download review ID.');
    } else if (method === 'POST' && job?.[2]) civitaiSummaryBody(body, []);
    else throw fail(405, message(405));
    try {
      if (method === 'GET' && path === '/api/civitai/search') {
        for (const [field, max] of [['q', 1024], ['type', 100], ['base', 200], ['username', 200], ['tag', 200], ['cursor', 1024]]) if (values[field] !== undefined && (values[field].length > max || /[\u0000-\u001f\u007f]/.test(values[field]))) throw fail(400, message(400));
        if (values.sort !== undefined && !['Newest', 'Most Downloaded', 'Highest Rated'].includes(values.sort) || values.period !== undefined && !['AllTime', 'Year', 'Month', 'Week', 'Day'].includes(values.period)) throw fail(400, message(400));
        const {limit} = page(values, 'offset', 'limit', 20, 50);
        return {data: civitaiSearchSummary(await operations.search({...values, limit}, options), limit)};
      }
      if (method === 'POST' && path === '/api/civitai/resolve') return {data: civitaiResolveSummary({identity: parseIdentity(body.identity), ...await operations.resolve({...body, scope: 'civitai'}, options)})};
      if (method === 'GET' && version) {
        if (!civitaiSummaryId(Number(version[1])) || values.cached !== undefined && !['0', '1'].includes(values.cached)) throw fail(400, message(400));
        const paging = page(values, 'fileOffset', 'fileLimit');
        return {data: civitaiVersionDetail(await operations.getVersion({versionId: Number(version[1]), cached: values.cached === '1', scope: 'civitai'}, options), paging)};
      }
      if (method === 'GET' && path === '/api/civitai/download/destinations') return {data: await operations.getDownloadDestinations(page(values), options)};
      if (method === 'GET' && path === '/api/civitai/jobs') {
        if (values.status !== undefined && !['queued', 'running', 'cancelled', 'failed', 'complete', 'interrupted'].includes(values.status)
          || values.reviewId !== undefined && !civitaiSummaryUuid(values.reviewId)) throw fail(400, message(400));
        const result = await operations.listDownloadJobs({...page(values), status: values.status, reviewId: values.reviewId}, options);
        return {data: {...result, items: result.items.map(civitaiDownloadJobSummary)}};
      }
      if (method === 'GET' && job && !job[2]) return {data: {job: civitaiDownloadJobSummary(await operations.getDownloadJob({jobId: job[1]}, options))}};
      if (method === 'POST' && job?.[2]) return {data: {job: civitaiDownloadJobSummary(await operations.cancelDownloadJob({jobId: job[1]}, options))}};
      if (method === 'POST' && path === '/api/civitai/download/review') return {data: await operations.reviewDownload(body, options)};
      if (method === 'POST' && path === '/api/civitai/download') return {status: 202, data: {job: civitaiDownloadJobSummary(await operations.startReviewedDownload(body, options))}};
      throw fail(405, message(405));
    } catch (error) {
      const status = error.statusCode || 500, result = fail(status, message(status));
      if (errorCodes.has(error.code)) result.code = error.code;
      throw result;
    }
  };
}
