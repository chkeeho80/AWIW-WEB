import { maintenanceIdentifier, validateMaintenanceReview, validateMaintenanceApply, validateMaintenanceEmpty } from './comfy-maintenance-operations.mjs';
import { comfyMaintenanceReviewResponse } from './comfy-maintenance-mcp-projections.mjs';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const prefix = /^\/api\/comfy\/environments\/([^/]+)\/management\/mcp\/(.*)$/;
const controls = /[\p{Cc}\p{Cf}]/u;
// Leaving an HTTP wait does not undo an owner's admitted action or its receipt.
async function wait(work, signal) {
  if (signal?.aborted) throw fail(499, 'The maintenance wait was canceled.');
  const action = work();
  if (!signal) return action;
  let aborted;
  const canceled = new Promise((_, reject) => {
    aborted = () => reject(fail(499, 'The maintenance wait was canceled.'));
    signal.addEventListener('abort', aborted, { once: true });
    if (signal.aborted) aborted();
  });
  try { return await Promise.race([action, canceled]); }
  finally { signal.removeEventListener('abort', aborted); }
}
export function createComfyMaintenanceMcpHttpHandler({ operations, assertAvailable }) {
  function matches(path) {
    const action = prefix.exec(path)?.[2];
    return action !== undefined && /^(?:update-check(?:\/|$)|review(?:\/|$)|apply(?:\/|$)|reviews(?:\/|$)|jobs\/[^/]+\/cancel(?:\/|$))/.test(action);
  }
  async function handle({ method, path, query, body = {}, signal }) {
    const match = prefix.exec(path);
    if (!match || !matches(path)) return null;
    try {
      assertAvailable();
      if (controls.test(path)) throw fail(400, 'Use a valid maintenance path.');
      const environmentId = maintenanceIdentifier(match[1]), action = match[2];
      const values = query instanceof URLSearchParams ? query : new URLSearchParams(query || {});
      if ([...values.keys()].length) throw fail(400, 'Maintenance requests do not accept query fields.');
      const get = /^reviews\/([^/]+)$/.exec(action), cancel = /^jobs\/([^/]+)\/cancel$/.exec(action);
      if (!get && !cancel && !['update-check', 'review', 'apply'].includes(action)) throw fail(404, 'This maintenance action is unavailable.');
      if (method !== (get ? 'GET' : 'POST')) throw fail(405, 'Use the supported maintenance method.');
      if (get) {
        validateMaintenanceEmpty(body);
        const value = await wait(() => operations.getMaintenanceReview(environmentId, { planId: maintenanceIdentifier(get[1]) }), signal);
        return { data: comfyMaintenanceReviewResponse(value, environmentId) };
      }
      if (cancel) {
        validateMaintenanceEmpty(body);
        return { data: await wait(() => operations.cancelMaintenanceJob(environmentId, { jobId: maintenanceIdentifier(cancel[1]) }), signal) };
      }
      if (action === 'update-check') {
        validateMaintenanceEmpty(body);
        return { data: await wait(() => operations.checkMaintenanceUpdates(environmentId, {}), signal) };
      }
      if (action === 'review') {
        const request = validateMaintenanceReview(body);
        const value = await wait(() => operations.reviewMaintenanceAction(environmentId, request), signal);
        return { data: comfyMaintenanceReviewResponse(value, environmentId) };
      }
      const request = validateMaintenanceApply(body);
      return { data: await wait(() => operations.applyMaintenanceAction(environmentId, request), signal) };
    } catch (error) {
      const statusCode = [400, 401, 403, 404, 405, 409, 413, 429, 499, 502, 503, 504].includes(error.statusCode) ? error.statusCode : 502;
      const messages = {
        400: 'Use valid, supported maintenance fields and exact identifiers.', 401: 'Registry authentication is required.',
        403: 'This maintenance action is unavailable to the current caller.',
        404: 'The environment, exact installed node, pending review, or retained maintenance receipt was not found.',
        405: 'Use GET for review receipts and POST for named maintenance actions.',
        409: 'The reviewed evidence changed, expired, is incomplete, or this environment is busy. Read the exact existing review receipt first. A missing receipt is not proof that apply did not run. Create a new review only for proven stale pending evidence.',
        413: 'The maintenance evidence exceeds the supported size.', 429: 'The provider is limiting requests. Wait before trying again.',
        499: 'The maintenance wait was canceled. An admitted action may continue; read its review receipt before retrying.',
        502: 'The maintenance service could not provide valid reviewed evidence.',
        503: 'ComfyUI management is closing or unavailable.', 504: 'The maintenance wait timed out; read its receipt before retrying.'
      };
      throw fail(statusCode, messages[statusCode]);
    }
  }
  handle.matches = matches;
  return handle;
}
