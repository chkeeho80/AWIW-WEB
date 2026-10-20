import { createHash } from 'node:crypto';
import { redactSensitiveText } from './sensitive-text.mjs';

const queryValue = (query, key) => query?.get ? query.get(key) : query?.[key];
const saved = ({ created, item }) => ({ status: created ? 201 : 200, data: item });
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });

function nativePage(query, kind) {
  if (query instanceof URLSearchParams && new Set(query.keys()).size !== [...query.keys()].length) throw fail(400, 'Use each native Comfy filter once.');
  const values = query instanceof URLSearchParams ? Object.fromEntries(query) : query;
  const allowed = kind === 'queue' ? ['view', 'offset', 'limit'] : ['view', 'promptId', 'offset', 'limit', 'length', 'expectedDigest'];
  if (!values || typeof values !== 'object' || Array.isArray(values) || Object.keys(values).some(key => !allowed.includes(key))) throw fail(400, 'Use supported native Comfy page fields.');
  const integer = (key, fallback, maximum) => {
    if (values[key] === undefined) return fallback;
    if (!/^(?:0|[1-9]\d*)$/.test(String(values[key])) || !Number.isSafeInteger(Number(values[key])) || Number(values[key]) > maximum) throw fail(400, 'Choose a valid native Comfy page offset or length.');
    return Number(values[key]);
  };
  const chunk = values.view === 'mcp-chunk';
  if (values.view !== 'mcp-summary' && !(kind === 'history' && chunk)) throw fail(400, 'Choose a supported native Comfy view.');
  if (values.promptId !== undefined && !/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(values.promptId)) throw fail(400, 'Choose an exact native prompt ID.');
  if (chunk && !values.promptId) throw fail(400, 'Read one exact native prompt document.');
  if (!chunk && (values.length !== undefined || values.expectedDigest !== undefined)) throw fail(400, 'Document digest and length apply to native history chunks only.');
  if (chunk && values.limit !== undefined) throw fail(400, 'Use document length, not a page limit, for history chunks.');
  const offset = integer('offset', 0, chunk ? 32 * 1024 * 1024 : Number.MAX_SAFE_INTEGER), limit = integer('limit', 40, kind === 'history' ? 40 : 100), length = integer('length', 16384, 16384);
  if (!limit || !length || values.expectedDigest !== undefined && !/^[a-f0-9]{64}$/.test(values.expectedDigest)) throw fail(400, 'Choose a nonempty page or a valid native document digest.');
  if (chunk && offset && !values.expectedDigest) throw fail(400, 'Bind subsequent native history chunks to the first document digest.');
  return { ...values, offset, limit, length, chunk };
}

function nativeData(value, depth = 0) {
  if (depth > 40) throw fail(502, 'The native Comfy document is too deeply nested.');
  if (typeof value === 'string') return redactSensitiveText(value);
  if (value === null || ['number', 'boolean'].includes(typeof value)) return value;
  if (Array.isArray(value)) return value.map(item => nativeData(item, depth + 1));
  if (!value || typeof value !== 'object') return null;
  return Object.fromEntries(Object.entries(value).filter(([key]) => !/^(?:__proto__|prototype|constructor|authorization|apiKey|accessToken|refreshToken|password|secret|credential|token|dataUrl|buffer)$/i.test(key)).map(([key, item]) => [key, nativeData(item, depth + 1)]));
}
function nativeHistorySummary(item) {
  const short = (value, maximum) => typeof value === 'string' ? value.slice(0, maximum) : '';
  return { promptId: item.promptId, own: item.own === true, status: { completed: item.status?.completed === true, status_str: item.status?.status_str || '' },
    fileCount: item.files?.length || 0, files: (item.files || []).slice(0, 3).map(file => ({ filename: short(file.filename, 255), subfolder: short(file.subfolder, 512), type: short(file.type, 40), index: file.index, url: short(file.url, 512), metadataTruncated: (file.filename?.length || 0) > 255 || (file.subfolder?.length || 0) > 512 || (file.url?.length || 0) > 512 })), filesTruncated: (item.files?.length || 0) > 3,
    documentRead: { promptId: item.promptId }, workflowAvailable: Boolean(item.workflow), messageCount: item.messages?.length || 0 };
}

function workflowView(query) {
  if (query === undefined || query === null) return undefined;
  if (query instanceof URLSearchParams) {
    if (query.getAll('view').length > 1) throw fail(400, 'Choose one workflow view.');
    return query.get('view') ?? undefined;
  }
  if (!query || typeof query !== 'object' || Array.isArray(query) || ![Object.prototype, null].includes(Object.getPrototypeOf(query)))
    throw fail(400, 'Use a workflow query object.');
  const descriptor = Object.getOwnPropertyDescriptor(query, 'view');
  if (descriptor && (!descriptor.enumerable || !Object.hasOwn(descriptor, 'value'))) throw fail(400, 'Use a scalar workflow view.');
  return descriptor?.value;
}

function workflowSummaryFilters(query) {
  if (query instanceof URLSearchParams && new Set(query.keys()).size !== [...query.keys()].length)
    throw fail(400, 'Use each workflow summary filter once.');
  const value = query instanceof URLSearchParams ? Object.fromEntries(query) : query;
  const fields = ['view', 'query', 'offset', 'limit'];
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))
    || Reflect.ownKeys(value).some(key => typeof key !== 'string' || !fields.includes(key)
      || !Object.getOwnPropertyDescriptor(value, key).enumerable || !Object.hasOwn(Object.getOwnPropertyDescriptor(value, key), 'value')))
    throw fail(400, 'Use supported workflow summary filters.');
  const filters = {};
  for (const key of ['query', 'offset', 'limit']) {
    if (Object.hasOwn(value, key)) filters[key] = ['offset', 'limit'].includes(key) && typeof value[key] === 'string'
      ? (/^\d+$/.test(value[key]) ? Number(value[key]) : NaN) : value[key];
  }
  return filters;
}

function jobFilters(query, fields) {
  if (query instanceof URLSearchParams && new Set(query.keys()).size !== [...query.keys()].length)
    throw fail(400, 'Use each job filter once.');
  const value = query instanceof URLSearchParams ? Object.fromEntries(query) : query ?? {};
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value)))
    throw fail(400, 'Use a job query object.');
  const filters = {};
  for (const key of Reflect.ownKeys(value)) {
    const field = Object.getOwnPropertyDescriptor(value, key);
    if (typeof key !== 'string' || !fields.includes(key) || !field.enumerable || !Object.hasOwn(field, 'value'))
      throw fail(400, 'Use supported job filters.');
    filters[key] = ['offset', 'limit'].includes(key) && typeof field.value === 'string'
      ? (/^\d+$/.test(field.value) ? Number(field.value) : NaN) : field.value;
  }
  return filters;
}

function emptyJobBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || ![Object.prototype, null].includes(Object.getPrototypeOf(body)) || Reflect.ownKeys(body).length)
    throw fail(400, 'The selected job is identified by its route.');
}

function workflowReadFilters(query, fields = []) {
  if (query === undefined || query === null) return {};
  if (query instanceof URLSearchParams && new Set(query.keys()).size !== [...query.keys()].length)
    throw fail(400, 'Use each saved workflow filter once.');
  const value = query instanceof URLSearchParams ? Object.fromEntries(query) : query;
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))
    || Reflect.ownKeys(value).some(key => typeof key !== 'string' || !fields.includes(key)
      || !Object.getOwnPropertyDescriptor(value, key).enumerable || !Object.hasOwn(Object.getOwnPropertyDescriptor(value, key), 'value')))
    throw fail(400, 'Use supported saved workflow filters.');
  return value;
}

export function createComfyResourceHttpHandler({ operations }) {
  return async function handle({ method, path, signal }) {
    if (path !== '/api/comfy/system/resources') return null;
    if (method !== 'GET') throw Object.assign(new Error('Resource snapshots are read-only.'), { statusCode: 405 });
    return { data: await operations.readResources({}, signal ? { signal } : {}) };
  };
}

// Keep HTTP status/path/query mapping at the edge, outside reusable operations.
export function createComfyHttpHandler({ environments, workflows, execution, jobs }) {
  return async function handle({ method, path, query, body = {}, signal }) {
    if (path === '/api/comfy/setup/system' && method === 'POST') return { data: await environments.inspectSystem(body) };
    if (path === '/api/comfy/setup/inspect' && method === 'POST') return { data: await environments.inspectInstallation(body) };
    if (path === '/api/comfy/setup/register' && method === 'POST') return saved(await environments.registerLocal(body));
    if (path === '/api/comfy/environments') {
      if (method === 'GET') return { data: { items: environments.list() } };
      if (method === 'POST') return saved(await environments.save(body));
    }
    if (path === '/api/comfy/workflows') {
      if (method === 'GET') {
        const view = workflowView(query);
        if (view === undefined) return { data: { items: workflows.list() } };
        if (view !== 'summary') throw fail(400, 'Choose the summary workflow view.');
        return { data: workflows.listSummaries(workflowSummaryFilters(query)) };
      }
      if (method === 'POST') {
        const { view } = workflowReadFilters(query, ['view']);
        if (view === undefined) return saved(await workflows.save(body));
        if (view !== 'summary') throw fail(400, 'Choose the summary workflow receipt.');
        const receipt = await workflows.saveSummary(body);
        return { status: receipt.created ? 201 : 200, data: receipt };
      }
    }
    const workflow = /^\/api\/comfy\/workflows\/([^/]+)$/.exec(path);
    if (workflow && method === 'GET') {
      workflowReadFilters(query);
      return { data: workflows.get(workflow[1]) };
    }
    if (workflow && method === 'DELETE') return { data: await workflows.remove(workflow[1]) };
    const ownedJob = /^\/api\/comfy\/environments\/([^/]+)\/workflow-jobs(?:\/([^/]+)(?:\/(outputs|cancel))?)?$/.exec(path);
    if (ownedJob) {
      if (!jobs) throw fail(503, 'Owned-job operations are unavailable.');
      const [, environmentId, promptId, action] = ownedJob;
      const options = signal ? { signal } : {};
      if (!promptId && method === 'GET') return { data: await jobs.list(environmentId, jobFilters(query, ['query', 'status', 'offset', 'limit']), options) };
      if (promptId === 'submit' && !action && method === 'POST') {
        jobFilters(query, []);
        return { status: 202, data: await jobs.submit(environmentId, body, options) };
      }
      if (promptId && !action && method === 'GET') {
        jobFilters(query, []);
        return { data: await jobs.get(environmentId, promptId, options) };
      }
      if (action === 'outputs' && method === 'GET') return { data: await jobs.outputs(environmentId, promptId, jobFilters(query, ['offset', 'limit']), options) };
      if (action === 'cancel' && method === 'POST') {
        jobFilters(query, []); emptyJobBody(body);
        return { data: await jobs.cancel(environmentId, promptId, options) };
      }
      throw fail(405, 'Use a supported owned-job method.');
    }
    if (path === '/api/comfy/events' && method === 'GET') return { data: await execution.events({ environmentId: queryValue(query, 'environmentId') }) };
    const handoff = /^\/api\/comfy\/environments\/([^/]+)\/workspace-workflow$/.exec(path);
    if (handoff && method === 'POST') return { status: 201, data: await workflows.sendToWorkspace(handoff[1], body) };
    const transfer = /^\/api\/comfy\/environments\/([^/]+)\/lora-transfer$/.exec(path);
    if (transfer && method === 'POST') return { data: await execution.prepareLoraTransfer(transfer[1], body) };
    const match = /^\/api\/comfy\/environments\/([^/]+)(?:\/(check|schema|queue|history|submit|cancel|output|inventory))?$/.exec(path);
    if (!match) return null;
    const [, id, action] = match;
    if (!action && method === 'GET') return { data: environments.get(id) };
    if (!action && method === 'DELETE') return { data: await environments.remove(id) };
    if (action === 'check' && method === 'POST') return { data: await execution.check(id) };
    if (action === 'schema' && method === 'GET') return { data: { nodes: await execution.schema(id) } };
    if (action === 'inventory' && method === 'GET') return { data: await execution.inventory(id) };
    if (action === 'queue' && method === 'GET') {
      if (queryValue(query, 'view') === 'mcp-summary') {
        const page = nativePage(query, 'queue'), value = await execution.queue(id), items = value.items || [];
        return { data: { environmentId: id, total: items.length, offset: page.offset, items: items.slice(page.offset, page.offset + page.limit).map(item => ({ promptId: item.promptId, status: item.status, number: item.number, own: item.own === true })) } };
      }
      return { data: await execution.queue(id) };
    }
    if (action === 'history' && method === 'GET') {
      if (['mcp-summary', 'mcp-chunk'].includes(queryValue(query, 'view'))) {
        const page = nativePage(query, 'history'), items = await execution.history(id, page.promptId);
        if (!page.chunk) return { data: nativeData({ environmentId: id, total: items.length, offset: page.offset, latestWindow: page.promptId ? null : 40, items: items.slice(page.offset, page.offset + page.limit).map(nativeHistorySummary) }) };
        const item = items.find(item => item.promptId === page.promptId); if (!item) throw fail(404, 'The exact native history prompt was not found.');
        const content = JSON.stringify(nativeData({ environmentId: id, promptId: item.promptId, own: item.own === true, status: { completed: item.status?.completed === true, status_str: item.status?.status_str || '' }, files: item.files || [], workflow: item.workflow, messages: item.messages || [] }));
        const documentDigest = createHash('sha256').update(content).digest('hex');
        if (page.expectedDigest !== undefined && page.expectedDigest !== documentDigest) throw fail(409, 'The native history document changed. Restart from offset zero.');
        if (page.offset > content.length) throw fail(400, 'The native history document offset is beyond its end.');
        const end = Math.min(content.length, page.offset + page.length);
        return { data: { environmentId: id, promptId: page.promptId, documentDigest, totalCharacters: content.length, totalBytes: Buffer.byteLength(content), offset: page.offset, nextOffset: end < content.length ? end : null, text: content.slice(page.offset, end) } };
      }
      return { data: { items: await execution.history(id, queryValue(query, 'promptId')) } };
    }
    if (action === 'submit' && method === 'POST') return { status: 202, data: await execution.submit(id, body) };
    if (action === 'cancel' && method === 'POST') return { data: await execution.cancel(id, body) };
    if (action === 'output' && ['GET', 'HEAD'].includes(method)) return execution.output(id, { promptId: queryValue(query, 'promptId'), index: Number(queryValue(query, 'index')) });
    return null;
  };
}
