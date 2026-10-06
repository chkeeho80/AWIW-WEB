import { fail } from './civitai-client.mjs';
import { curateQueryFields, curateQueryIdentifier } from './civitai-curate-query-input.mjs';

const ROOT = '/api/civitai/curate';

function queryValues(query, allowed) {
  if (!(query instanceof URLSearchParams)) throw fail(400, 'The Curate query parameters are invalid.');
  const values = {};
  for (const [key, value] of query) {
    if (!allowed.includes(key) || Object.hasOwn(values, key)) throw fail(400, 'The Curate query parameters are invalid.');
    values[key] = value;
  }
  if (values.view !== 'summary') throw fail(400, 'Use the Curate summary view.');
  return values;
}

function pageInteger(value, maximum, minimum, fallback) {
  if (value === undefined) return fallback;
  if (value.length > 2 || !/^(0|[1-9][0-9]*)$/.test(value)
    || Number(value) < minimum || Number(value) > maximum) throw fail(400, 'The Curate query page is invalid.');
  return Number(value);
}

function message(status) {
  return ({
    400: 'The Curate query request is invalid.',
    404: 'The Curate query receipt is unavailable or expired.',
    405: 'Use a supported Curate query method and route.',
    409: 'The Curate query intent, feed, ratings or page changed.',
    428: 'Choose Civitai content ratings before browsing.',
    499: 'The Curate query request was cancelled.',
    429: 'Civitai is rate limiting requests. Retry later.',
    502: 'Civitai returned an invalid query response.',
    503: 'The Curate query service is unavailable.',
    504: 'The Curate query took too long to complete.',
  })[status] || 'The Curate query could not be completed.';
}

export function createCurateQueryHttpHandler(operations) {
  return async function handle({ method, path, body = {}, query, signal }) {
    const conditions = path === `${ROOT}/conditions/query`;
    const start = path === `${ROOT}/queries`;
    const prefix = `${ROOT}/queries/`;
    if (!conditions && !start && !path.startsWith(prefix)) return null;
    try {
      const values = queryValues(query, path.startsWith(prefix) && method === 'GET'
        ? ['view', 'offset', 'limit', 'includePrompts'] : ['view']);
      const options = { signal };
      if (conditions && method === 'POST') return { data: await operations.rulesQuery(body, options) };
      if (start && method === 'POST') return { status: 202, data: await operations.queryStart(body, options) };
      if (path.startsWith(prefix)) {
        const jobId = curateQueryIdentifier(path.slice(prefix.length), 'query');
        curateQueryFields(body, []);
        if (method === 'GET') {
          const offset = pageInteger(values.offset, 50, 0, 0);
          const limit = pageInteger(values.limit, 50, 1, 24);
          if (values.includePrompts !== undefined && !['true', 'false'].includes(values.includePrompts)) throw fail(400, message(400));
          return { data: await operations.queryGet({ jobId, offset, limit, includePrompts: values.includePrompts === 'true' }, options) };
        }
        if (method === 'DELETE') return { data: await operations.queryCancel({ jobId }, options) };
      }
      throw fail(405, message(405));
    } catch (error) {
      const status = error.statusCode || 500;
      throw fail(status, message(status));
    }
  };
}
