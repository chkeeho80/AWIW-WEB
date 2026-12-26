import {
  comfyManagementInventorySummary, comfyManagementJobsSummary, comfyManagementJobSummary,
  comfyManagementJobLogSummary, comfyRegistrySearchSummary, comfyRegistryPackageSummary,
} from './comfy-management-mcp-projections.mjs';
import { fail } from './app-error.mjs';

const controls = /[\p{Cc}\p{Cf}]/u;
const statuses = new Set(['queued', 'running', 'complete', 'failed', 'canceled', 'interrupted', 'stopped']);

function identifier(value, kind = 'environment') {
  if (typeof value !== 'string' || value.length > 200 || controls.test(value)
    || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(value)) throw fail(400, `Choose a valid ${kind} ID.`);
  return value;
}

function queryValues(query, allowed) {
  const values = query instanceof URLSearchParams ? query : new URLSearchParams(query || {});
  for (const key of values.keys()) {
    if (!allowed.includes(key) || values.getAll(key).length !== 1) throw fail(400, 'Use supported, unique management read fields.');
  }
  return values;
}

function integer(values, key, fallback, minimum, maximum) {
  if (!values.has(key)) return fallback;
  const raw = values.get(key);
  if (!raw || controls.test(raw) || !/^(?:0|[1-9][0-9]*)$/.test(raw)) throw fail(400, `Use a valid ${key}.`);
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) throw fail(400, `Use a valid ${key}.`);
  return value;
}

function decoded(value) {
  try { return decodeURIComponent(value); } catch { throw fail(400, 'Use a valid Registry identifier.'); }
}

function emptyBody(body) {
  if (body !== undefined && (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length))
    throw fail(400, 'Management reads do not accept a request body.');
}

// Owner calls remain tracked by management.activeCalls after a caller leaves.
// Cancelling a read stops its response; close still drains the underlying read.
async function read(operation, signal) {
  if (signal?.aborted) throw fail(499, 'The management read was canceled.');
  const work = operation();
  if (!signal) return work;
  let aborted;
  const canceled = new Promise((_, reject) => {
    aborted = () => reject(fail(499, 'The management read was canceled.'));
    signal.addEventListener('abort', aborted, { once: true });
    if (signal.aborted) aborted();
  });
  try { return await Promise.race([work, canceled]); }
  finally { signal.removeEventListener('abort', aborted); }
}

export function createComfyManagementMcpHttpHandler({ operations, assertAvailable }) {
  return async function handle({ method, path, query, body, signal }) {
    const match = path.match(/^\/api\/comfy\/environments\/([^/]+)\/management\/mcp(?:\/(.*))?$/);
    if (!match) return null;
    try {
      assertAvailable();
      if (controls.test(path)) throw fail(400, 'Use a valid management read path.');
      const environmentId = identifier(match[1]), action = match[2] || '';
      if (method !== 'GET') throw fail(405, 'Use GET for management summary reads.');
      emptyBody(body);
      if (!action) {
        const values = queryValues(query, ['offset', 'limit']);
        const options = { offset: integer(values, 'offset', 0, 0, 100000), limit: integer(values, 'limit', 30, 1, 100) };
        const value = await read(() => operations.getInventory(environmentId, { includeCompletedOutput: false }), signal);
        return { data: comfyManagementInventorySummary(value, environmentId, options) };
      }
      if (action === 'release') {
        queryValues(query, []);
        const value = await read(() => operations.getRelease(environmentId), signal);
        return { data: { environmentId, installedVersion: value.installed, latestVersion: value.latest, updateAvailable: value.available } };
      }
      if (action === 'jobs') {
        const values = queryValues(query, ['status']), status = values.get('status') ?? undefined;
        if (status !== undefined && !statuses.has(status)) throw fail(400, 'Use a supported management job status.');
        const value = await read(() => operations.getJobs(environmentId, { includeCompletedOutput: false }), signal);
        return { data: comfyManagementJobsSummary(value, environmentId, status) };
      }
      const jobPath = action.match(/^jobs\/([^/]+)(\/log)?$/);
      if (jobPath) {
        const jobId = identifier(jobPath[1], 'job'), log = Boolean(jobPath[2]);
        const values = queryValues(query, log ? ['offset', 'limit', 'revision'] : []);
        const options = log ? { offset: integer(values, 'offset', 0, 0, 60000),
          limit: integer(values, 'limit', 8000, 1, 16000), revision: values.get('revision') ?? undefined } : {};
        if (log && (options.revision !== undefined && (controls.test(options.revision) || options.revision.length !== 64
          || !/^[a-f0-9]+$/.test(options.revision)) || options.offset > 0 && options.revision === undefined))
          throw fail(400, 'Pin subsequent log pages to the revision returned by the first page.');
        const value = await read(() => operations.getJobs(environmentId, log ? {} : { includeCompletedOutput: false }), signal);
        // Validate the complete returned window before selecting a scoped job.
        comfyManagementJobsSummary(value, environmentId);
        const job = value.jobs.find(item => item.id === jobId);
        if (!job) throw fail(404, 'The job is not in this environment\'s retained management history.');
        return { data: log ? comfyManagementJobLogSummary(job, environmentId, options)
          : { environmentId, job: comfyManagementJobSummary(job, environmentId), retainedLimit: 40 } };
      }
      if (action === 'registry') {
        const values = queryValues(query, ['query']), requested = values.get('query');
        if (typeof requested !== 'string' || controls.test(requested) || requested.length > 200 || requested.trim().length < 2)
          throw fail(400, 'Enter between 2 and 200 Registry search characters.');
        const term = requested.trim();
        const value = await read(() => operations.searchRegistry(environmentId, { query: term }), signal);
        return { data: comfyRegistrySearchSummary(value, environmentId, term) };
      }
      const packagePath = action.match(/^registry\/([^/]+)$/);
      if (packagePath) {
        const values = queryValues(query, ['version']), packageId = decoded(packagePath[1]), version = values.get('version') ?? undefined;
        if (controls.test(packageId) || packageId.length > 180 || !/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(packageId)
          || version !== undefined && (controls.test(version) || version.length > 100 || !/^[0-9]+\.[0-9]+\.[0-9]+$/.test(version)))
          throw fail(400, 'Choose a Registry package and an exact published version.');
        const value = await read(() => operations.getRegistryPackage(environmentId, { packageId, ...(version === undefined ? {} : { version }) }), signal);
        return { data: comfyRegistryPackageSummary(value, environmentId, packageId, version) };
      }
      throw fail(404, 'This management summary read is unavailable.');
    } catch (error) {
      const statusCode = [400, 401, 403, 404, 405, 409, 413, 429, 499, 502, 503, 504].includes(error.statusCode) ? error.statusCode : 502;
      const messages = { 400: 'Use valid management summary read fields.', 401: 'Registry authentication is required.',
        403: 'This management read is unavailable to the current caller.', 404: 'The environment, retained job, or Registry package was not found.',
        405: 'Only management summary reads are available here.', 409: 'The retained log changed. Read it again from offset zero.',
        413: 'The Registry response exceeds the supported read size.', 429: 'The Registry is limiting requests. Wait before reading again.',
        499: 'The management read was canceled.', 502: 'The management service could not provide a valid summary.',
        503: 'ComfyUI management is closing or unavailable.', 504: 'The management read timed out.' };
      throw fail(statusCode, messages[statusCode]);
    }
  };
}
