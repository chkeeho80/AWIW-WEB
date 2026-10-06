import {fail} from './civitai-client.mjs';
import {sourceSyncIdentifier, sourceSyncPage, sourceSyncFailuresPage, sourceSyncChanged} from './civitai-source-sync-mcp-projections.mjs';

const ROOT = '/api/civitai/source-sync';
const invalidInput = () => {throw fail(400, 'Use supported folder synchronization summary inputs.');};
const MESSAGES = {
  400: 'The folder synchronization request is invalid.',
  401: 'Civitai requires a configured API key for synchronization.',
  403: 'Civitai refused this synchronization request.',
  404: 'The selected model folder is no longer registered.',
  405: 'Use a supported folder synchronization method.',
  409: 'The folder synchronization state changed. Read it before continuing.',
  429: 'Civitai limited this synchronization request.',
  499: 'The folder synchronization request was cancelled.',
  502: 'The folder synchronization source could not provide valid summary data.',
  503: 'The folder synchronization service is unavailable. Read current consent before repeating a change.',
  504: 'The folder synchronization request timed out. Read current consent before repeating a change.',
};

function fields(value, allowed) {
  if (!value || typeof value !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(value))
    || Reflect.ownKeys(value).some(key => !allowed.includes(key))
    || Object.values(Object.getOwnPropertyDescriptors(value)).some(item => !item.enumerable || !Object.hasOwn(item, 'value'))) invalidInput();
}

function integer(value, fallback, min, max) {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || !/^(0|[1-9][0-9]*)$/.test(value) || /[^0-9]/.test(value)) invalidInput();
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < min || number > max) invalidInput();
  return number;
}

function pageInput(values) {
  if (values.sourceId !== undefined && !sourceSyncIdentifier(values.sourceId)) invalidInput();
  return {sourceId: values.sourceId, offset: integer(values.offset, 0, 0, 100000), limit: integer(values.limit, 30, 1, 100)};
}

function changeInput(body) {
  fields(body, ['sourceIds', 'action']);
  if (!Array.isArray(body.sourceIds) || body.sourceIds.length < 1 || body.sourceIds.length > 100
    || body.sourceIds.some(id => !sourceSyncIdentifier(id)) || new Set(body.sourceIds).size !== body.sourceIds.length
    || !['enable', 'disable'].includes(body.action)) invalidInput();
  return {sourceIds: [...body.sourceIds], action: body.action};
}

export function createSourceSyncMcpHttpHandler(operations) {
  return async function handle({method, path, body = {}, query = new URLSearchParams(), signal}) {
    if (path !== ROOT && !path.startsWith(ROOT + '/')) return null;
    try {
      const read = method === 'GET', values = {}, options = {signal};
      const allowed = read ? ['view', 'sourceId', 'offset', 'limit'] : ['view'];
      for (const [key, value] of query) {
        if (!allowed.includes(key) || Object.hasOwn(values, key)) invalidInput();
        values[key] = value;
      }
      if (values.view !== 'summary') invalidInput();
      if (read) fields(body, []);
      if (read && (path === ROOT || path === ROOT + '/failures')) {
        const input = pageInput(values);
        if (path === ROOT) return {data: sourceSyncPage(await operations.listSourceSync({}, options), input)};
        return {data: sourceSyncFailuresPage(await operations.listSourceSyncFailures(input, options), input)};
      }
      if (method === 'POST' && path === ROOT) {
        const input = changeInput(body);
        // Validate the entire explicit selection before admitting any consent
        // change. The owner checks it again inside its serialized action.
        const current = await operations.listSourceSync({}, options);
        if (!current || !Array.isArray(current.items)) throw fail(502, 'The registered folder list is invalid.');
        if (input.sourceIds.some(id => !current.items.some(item => item?.id === id))) invalidInput();
        const changed = await operations.changeSourceSync(input, options);
        return {status: 202, data: sourceSyncChanged(changed, input.sourceIds, input.action === 'enable')};
      }
      throw fail(405, 'This folder synchronization summary action is not supported.');
    } catch (error) {
      const status = Object.hasOwn(MESSAGES, error?.statusCode) ? error.statusCode : 503;
      throw fail(status, MESSAGES[status]);
    }
  };
}
