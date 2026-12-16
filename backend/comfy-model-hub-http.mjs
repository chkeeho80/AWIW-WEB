import { hubBundleDetail, hubJobSummary, hubReviewSummary, hubPage } from './comfy-model-hub-projections.mjs';
import { fail as appFail } from './app-error.mjs';
const fail = (statusCode, message, code = 'model-hub-error') => appFail(statusCode, message, code);
const queryValue = (query, key) => query?.get ? query.get(key) : query?.[key];
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
const identifier = (value, max = 160) => typeof value === 'string' && value.length > 0 && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value);
function summaryBody(body, fields) {
  if (!body || typeof body !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(body))
    || Reflect.ownKeys(body).some(key => !fields.includes(key))
    || Object.values(Object.getOwnPropertyDescriptors(body)).some(item => !item.enumerable || !Object.hasOwn(item, 'value')))
    throw fail(400, 'Use supported Model Hub summary request fields.');
}
function summaryQuery(query, fields) {
  const entries = query?.entries ? [...query.entries()] : Object.entries(query || {}), seen = new Set(), values = {};
  for (const [key, value] of entries) {
    if (seen.has(key) || !fields.includes(key) || typeof value !== 'string') throw fail(400, 'Use supported Model Hub summary query fields once.');
    seen.add(key); values[key] = value;
  }
  if (values.view !== 'summary' || !identifier(values.environmentId)) throw fail(400, 'Use the summary view and select a ComfyUI environment.');
  for (const [key, max] of [['q', 200], ['family', 100]]) if (values[key] !== undefined && (values[key].length > max || /[\u0000-\u001f\u007f]/.test(values[key]))) throw fail(400, 'Use bounded Model Hub filters.');
  for (const [key, fallback, max, zero] of [['offset', 0, 100000, true], ['limit', 30, 100, false]]) {
    if (fields.includes(key)) {
      const value = values[key];
      if (value !== undefined && (!(zero ? /^(0|[1-9][0-9]{0,5})$/ : /^[1-9][0-9]{0,2}$/).test(value) || Number(value) > max)) throw fail(400, 'Use a valid Model Hub page.');
      values[key] = value === undefined ? fallback : Number(value);
    }
  }
  if (values.status !== undefined && !['queued', 'running', 'canceling', 'complete', 'failed', 'canceled', 'interrupted'].includes(values.status)) throw fail(400, 'Use a supported Model Hub job status.');
  if (values.reviewId !== undefined && !uuid(values.reviewId)) throw fail(400, 'Use a valid Model Hub review ID.');
  return values;
}
const summaryErrors = Object.freeze({
  'review-required': 'Review the model files again before downloading.', 'review-stale': 'The reviewed files or ComfyUI model paths changed. Review again.',
  'destination-conflict': 'An existing destination file will not be overwritten.', 'destination-changed': 'The reviewed destination is no longer configured.',
  'download-busy': 'A download already targets this filename.', 'existing-outside-model-paths': 'An identical model exists outside configured model paths. Review Launcher model paths.',
  'model-paths-unavailable': 'The selected ComfyUI model paths could not be inspected.', 'hf-gated': 'This official file requires Hugging Face access or a license agreement.',
  'hf-unavailable': 'The official model source is unavailable.', 'hf-not-found': 'The official model file or revision was not found.',
  'hf-unverified': 'The official file identity could not be verified.', 'hf-catalog-changed': 'The official file differs from the model catalog.',
});

function emptyBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length) {
    throw fail(400, 'Invalid Model Hub request.');
  }
}

// URL parsing and HTTP envelopes stay here. The operations also serve callers
// that have an environment/job ID without an HTTP request or synthetic route.
export function createComfyModelHubHttpHandler({ operations, assertAvailable = () => {} }) {
  return async function handle({ method, path, query, body = {}, signal }) {
    if (!/^\/api\/comfy\/model-hub(?:\/|$)/.test(path)) return null;
    assertAvailable(signal);
    const suffix = path.slice('/api/comfy/model-hub'.length);
    const environmentId = queryValue(query, 'environmentId');
    const options = { signal };

    if (queryValue(query, 'view') !== null && queryValue(query, 'view') !== undefined) {
      const isCatalog = suffix === '' || suffix === '/catalog', bundle = /^\/bundles\/([^/]+)$/.exec(suffix), job = /^\/jobs\/(job_[a-f0-9-]{36})$/.exec(suffix), cancel = /^\/jobs\/(job_[a-f0-9-]{36})\/cancel$/.exec(suffix);
      const fields = ['view', 'environmentId', ...(isCatalog ? ['q', 'family', 'offset', 'limit'] : suffix === '/jobs' ? ['offset', 'limit', 'status', 'reviewId'] : [])];
      const values = summaryQuery(query, fields);
      // Validate the entire envelope before the common owner can perform I/O.
      if (method === 'GET') summaryBody(body, []);
      else if (method === 'POST' && suffix === '/review') {
        summaryBody(body, ['bundleId', 'files']);
        if (!identifier(body.bundleId) || !Array.isArray(body.files) || !body.files.length || body.files.length > 16) throw fail(400, 'Choose one to sixteen catalog model files.');
        const seen = new Set();
        for (const file of body.files) {
          summaryBody(file, ['componentId', 'variantId', 'destinationId']);
          if (!identifier(file.componentId) || !identifier(file.variantId) || seen.has(file.componentId) || file.destinationId !== undefined && !identifier(file.destinationId, 100)) throw fail(400, 'Choose one catalog variant per component.');
          seen.add(file.componentId);
        }
      } else if (method === 'POST' && suffix === '/downloads') {
        summaryBody(body, ['reviewId']); if (!uuid(body.reviewId)) throw fail(400, 'Use a valid Model Hub review ID.');
      } else if (method === 'POST' && cancel) summaryBody(body, []);
      else throw fail(405, 'Use a supported Model Hub summary method and route.');
      try {
        if (method === 'GET' && isCatalog) return { data: await operations.getSummaryCatalog({ ...values, signal }) };
        if (method === 'GET' && bundle) return { data: { bundle: hubBundleDetail(await operations.getBundle({ environmentId: values.environmentId, bundleId: decodeURIComponent(bundle[1]), signal })) } };
        if (method === 'GET' && suffix === '/jobs') return { data: hubPage((await operations.listSummaryJobs({ ...values, signal })).map(hubJobSummary), values) };
        if (method === 'GET' && job) return { data: { job: hubJobSummary(await operations.getScopedJob({ environmentId: values.environmentId, jobId: job[1], signal })) } };
        if (method === 'POST' && suffix === '/review') return { data: hubReviewSummary(await operations.reviewDownload({ ...body, environmentId: values.environmentId }, options)) };
        if (method === 'POST' && suffix === '/downloads') return { status: 202, data: { job: hubJobSummary(await operations.startDownload(body, { ...options, environmentId: values.environmentId, replayAccepted: true })) } };
        if (method === 'POST' && cancel) return { data: { job: hubJobSummary(await operations.cancelDownload(cancel[1], { ...options, environmentId: values.environmentId })) } };
        throw fail(405, 'Use a supported Model Hub summary method and route.');
      } catch (error) {
        signal?.throwIfAborted();
        const code = Object.hasOwn(summaryErrors, error.code) ? error.code : 'model-hub-error';
        throw fail(error.statusCode || 500, summaryErrors[code] || (error.statusCode === 404 ? 'The selected Model Hub record was not found in this environment.' : 'The Model Hub request could not be completed.'), code);
      }
    }

    if (method === 'GET' && (suffix === '' || suffix === '/catalog')) {
      return { data: await operations.getCatalog({ environmentId, signal }) };
    }
    const bundle = /^\/bundles\/([^/]+)$/.exec(suffix);
    if (method === 'GET' && bundle) {
      return { data: { bundle: await operations.getBundle({ environmentId, bundleId: decodeURIComponent(bundle[1]), signal }) } };
    }
    if (method === 'GET' && suffix === '/jobs') {
      return { data: { jobs: operations.listJobs({ environmentId, signal }) } };
    }
    if (method === 'POST' && suffix === '/inventory/check') {
      return { data: await operations.checkInventory(body, options) };
    }
    if (method === 'POST' && suffix === '/review') {
      return { data: await operations.reviewDownload(body, options) };
    }
    if (method === 'POST' && suffix === '/downloads') {
      return { status: 202, data: { job: await operations.startDownload(body, options) } };
    }
    const action = /^\/jobs\/(job_[a-f0-9-]{36})\/(cancel|retry)$/.exec(suffix);
    if (method === 'POST' && action) {
      emptyBody(body);
      if (action[2] === 'cancel') {
        return { data: { job: await operations.cancelDownload(action[1], options) } };
      }
      return { status: 202, data: { job: await operations.retryDownload(action[1], options) } };
    }
    throw fail(405, 'Use a supported Model Hub method and route.');
  };
}
