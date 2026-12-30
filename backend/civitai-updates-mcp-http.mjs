import { fail } from './civitai-client.mjs';
import { ownSentence } from './error-language.mjs';
import { UPDATES_ROOT, UPDATE_SOURCES, validUpdateId } from './civitai-updates-library.mjs';
import { UPDATE_BODY_LIMIT, updatePage, updateDetail, updateTextPage } from './civitai-updates-mcp-projections.mjs';

const refreshSources = ['all', 'articles', ...UPDATE_SOURCES];
const cleanString = (value, maximum) => typeof value === 'string' && value.isWellFormed() && value.length <= maximum
  && !/[\u0000-\u001f\u007f-\u009f\p{Cf}]/u.test(value);
const invalid = () => { throw fail(400, 'Use supported Updates summary fields and values.'); };
const messages = { 400: 'The Updates request is invalid.', 404: 'The selected update is not in the saved catalog.',
  405: 'Use a supported Updates summary method.', 409: 'The cached Updates body is unavailable or changed. Read its metadata before continuing.',
  429: 'Civitai limited this Updates request.', 499: 'The Updates request was cancelled.',
  502: 'The saved Updates source could not provide a valid bounded summary.', 503: 'The Updates service is unavailable.' };

function fields(value, allowed) {
  if (!value || typeof value !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(value))
    || Reflect.ownKeys(value).some(key => !allowed.includes(key))
    || Object.values(Object.getOwnPropertyDescriptors(value)).some(item => !item.enumerable || !Object.hasOwn(item, 'value'))) invalid();
}

function integer(value, fallback, minimum, maximum) {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^(0|[1-9][0-9]*)$/.test(value)) invalid();
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || String(parsed) !== value || parsed < minimum || parsed > maximum) invalid();
  return parsed;
}

function parameters(query, allowed) {
  const values = {};
  for (const [key, value] of query) {
    if (!allowed.includes(key) || Object.hasOwn(values, key)) invalid();
    values[key] = value;
  }
  if (values.view !== 'summary') invalid();
  return values;
}

export function createUpdatesMcpHttpHandler(operations) {
  return async function handle({ method, path, body = {}, query, signal }) {
    try {
      const options = { signal }, get = method === 'GET';
      if (get) fields(body, []);
      if (path === UPDATES_ROOT && get) {
        const values = parameters(query, ['view', 'source', 'q', 'type', 'tag', 'offset', 'limit']);
        const source = values.source ?? 'all';
        if (!['all', ...UPDATE_SOURCES].includes(source)) invalid();
        for (const [key, maximum] of [['q', 512], ['type', 128], ['tag', 128]]) if (values[key] !== undefined && !cleanString(values[key], maximum)) invalid();
        const offset = integer(values.offset, 0, 0, 100000), limit = integer(values.limit, 30, 1, 100);
        return { data: updatePage(await operations.listUpdates({ source, ...(values.q === undefined ? {} : { q: values.q }),
          ...(values.type === undefined ? {} : { type: values.type }), ...(values.tag === undefined ? {} : { tag: values.tag }), view: 'summary' }, options), { source, offset, limit }) };
      }
      if (path === UPDATES_ROOT + '/refresh' && method === 'POST') {
        parameters(query, ['view']); fields(body, ['source', 'force']);
        const source = body.source === undefined ? 'all' : body.source, force = body.force === undefined ? false : body.force;
        if (!refreshSources.includes(source) || typeof force !== 'boolean') invalid();
        return { data: updatePage(await operations.refreshUpdates({ source, force, view: 'summary' }, options)) };
      }
      const match = path.match(/^\/api\/civitai\/updates\/([^/]+)\/([^/]+)(?:\/(text|refresh))?$/);
      if (match) {
        const source = match[1], id = Number(match[2]), action = match[3];
        if (!UPDATE_SOURCES.includes(source) || !/^[1-9][0-9]*$/.test(match[2]) || String(id) !== match[2] || !validUpdateId(id)) invalid();
        if (get && action !== 'refresh') {
          const values = parameters(query, action === 'text' ? ['view', 'offset', 'limit', 'revision'] : ['view']);
          const input = { source, id };
          if (action === 'text') {
            input.offset = integer(values.offset, 0, 0, UPDATE_BODY_LIMIT);
            input.limit = integer(values.limit, 16000, 1, 32000);
            if (values.revision !== undefined && (values.revision.length !== 64 || !/^[a-f0-9]{64}$/.test(values.revision))
              || input.offset > 0 && values.revision === undefined) invalid();
            if (values.revision !== undefined) input.revision = values.revision;
          }
          const result = await operations.getCachedUpdate({ source, id }, options);
          return { data: action === 'text' ? updateTextPage(result, input) : updateDetail(result, input) };
        }
        if (method === 'POST' && action === 'refresh') {
          parameters(query, ['view']); fields(body, []);
          return { data: updateDetail(await operations.refreshUpdate({ source, id }, options), { source, id }) };
        }
        throw fail(405, messages[405]);
      }
      parameters(query, ['view']);
      throw fail(path === UPDATES_ROOT || path === UPDATES_ROOT + '/refresh' ? 405 : 404, 'The Updates summary action does not exist.');
    } catch (error) {
      const status = Object.hasOwn(messages, error.statusCode) ? error.statusCode : 502;
      throw fail(status, await ownSentence(error.message) || messages[status]);
    }
  };
}
