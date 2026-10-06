import { listComfyNodes, describeComfyNode } from './comfy-node-query.mjs';
import { snapshotComfyWorkflow, validateComfyWorkflow } from './comfy-workflow-validation.mjs';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const plain = value => value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype
  && Reflect.ownKeys(value).every(key => typeof key === 'string')
  && Object.values(Object.getOwnPropertyDescriptors(value)).every(field => field.enumerable && Object.hasOwn(field, 'value'));

function readSignal(options) {
  if (!plain(options) || Object.keys(options).some(key => key !== 'signal')) throw fail(400, 'Provide valid inspection options.');
  const signal = options.signal;
  if (signal !== undefined && !(signal instanceof AbortSignal)) throw fail(400, 'Use an AbortSignal for inspection.');
  if (signal?.aborted) throw fail(499, 'The inspection was cancelled.');
  return signal;
}

function waitForCaller(call, signal) {
  if (!signal) return call;
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true; signal.removeEventListener('abort', abort); callback(value);
    };
    const abort = () => finish(reject, fail(499, 'The inspection was cancelled.'));
    signal.addEventListener('abort', abort, { once: true });
    call.then(value => finish(resolve, value), error => finish(reject, error));
    if (signal.aborted) abort();
  });
}

// AWIW inspection only requests object_info. It never invokes prepare, /prompt,
// uploads, workflow storage or model loading. Native object_info may initiate
// ComfyUI's own background asset scan; its custom schema providers still run.
export function createComfyInspectionOperations({ getEnvironment, request, isClosing = () => false }) {
  const pendingSchemas = new Map();
  function ready() { if (isClosing()) throw fail(503, 'ComfyUI services are shutting down.'); }
  function admitted(value, options, fields) {
    ready(); const signal = readSignal(options);
    if (!plain(value) || Object.keys(value).some(key => !fields.includes(key))) throw fail(400, 'Provide a valid inspection request.');
    const { environmentId } = value;
    if (typeof environmentId !== 'string' || !environmentId || environmentId.length > 100 || /\0/.test(environmentId)) throw fail(400, 'Choose a ComfyUI environment.');
    const environment = getEnvironment(environmentId);
    if (!environment) throw fail(404, 'The ComfyUI environment was not found.');
    return { environment: structuredClone(environment), signal };
  }
  function schemas(environment) {
    const key = JSON.stringify([environment.id, environment.url, environment.token]);
    if (!pendingSchemas.has(key)) {
      const call = Promise.resolve().then(() => request(environment, 'object_info'));
      pendingSchemas.set(key, call);
      void call.finally(() => { if (pendingSchemas.get(key) === call) pendingSchemas.delete(key); }).catch(() => {});
    }
    return pendingSchemas.get(key);
  }
  return Object.freeze({
    async searchNodes(value = {}, options = {}) {
      const { environment, signal } = admitted(value, options, ['environmentId', 'query', 'category', 'offset', 'limit']);
      const { environmentId, ...filters } = value;
      // Validate and snapshot filters before starting the network read.
      listComfyNodes({}, filters);
      const input = structuredClone(filters);
      const data = await waitForCaller(schemas(environment), signal); ready();
      return { environmentId, ...listComfyNodes(data, input) };
    },
    async describeNode(value = {}, options = {}) {
      const { environment, signal } = admitted(value, options, ['environmentId', 'classType']);
      const { environmentId } = value;
      const classType = typeof value.classType === 'string' ? value.classType.trim() : value.classType;
      if (typeof classType !== 'string' || !classType || classType.length > 200 || /[\0\r\n]/.test(classType) || ['.', '..'].includes(classType)) throw fail(400, 'Choose a node class.');
      const read = (async () => {
        try { return await request(environment, 'object_info/' + encodeURIComponent(classType)); }
        catch (error) { if (![404, 405].includes(error.upstreamStatus)) throw error; return schemas(environment); }
      })();
      const data = await waitForCaller(read, signal); ready();
      return { environmentId, ...describeComfyNode(data, { classType }) };
    },
    async validateWorkflow(value = {}, options = {}) {
      const { environment, signal } = admitted(value, options, ['environmentId', 'workflow', 'prompt']);
      if (value.workflow !== undefined && value.prompt !== undefined) throw fail(400, 'Provide one workflow or prompt.');
      const workflow = snapshotComfyWorkflow(value.workflow ?? value.prompt);
      const environmentId = environment.id;
      const data = await waitForCaller(schemas(environment), signal); ready();
      return { environmentId, ...validateComfyWorkflow(workflow, data) };
    },
  });
}
