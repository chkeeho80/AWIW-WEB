import { validateRuntimeSummaryRequest } from './comfy-runtime-projections.mjs';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });

function copyInput(value) {
  function check(item, seen = new Set()) {
    if (item === undefined || item === null || ['string', 'boolean'].includes(typeof item)) return;
    if (typeof item === 'number' && Number.isFinite(item)) return;
    if (typeof item !== 'object' || seen.has(item) || !Array.isArray(item) && ![Object.prototype, null].includes(Object.getPrototypeOf(item))) throw fail(400, 'Provide plain Launcher request data.');
    if (Object.getOwnPropertySymbols(item).length) throw fail(400, 'Provide plain Launcher request data.');
    seen.add(item);
    for (const descriptor of Object.values(Object.getOwnPropertyDescriptors(item))) {
      if (descriptor.get || descriptor.set) throw fail(400, 'Provide plain Launcher request data.');
      check(descriptor.value, seen);
    }
    seen.delete(item);
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw fail(400, 'Provide a Launcher request object.');
  check(value);
  return structuredClone(value);
}

function requestSignal(options) {
  if (!options || typeof options !== 'object' || Array.isArray(options) || Object.getPrototypeOf(options) !== Object.prototype || Object.keys(options).some(key => key !== 'signal') || Object.getOwnPropertySymbols(options).length) throw fail(400, 'Provide Launcher request options.');
  const descriptor = Object.getOwnPropertyDescriptor(options, 'signal');
  if (descriptor?.get || descriptor?.set || options.signal !== undefined && !(options.signal instanceof AbortSignal)) throw fail(400, 'Use an AbortSignal for Launcher requests.');
  if (options.signal?.aborted) throw fail(499, 'Launcher request was aborted.');
}

// The owner retains its state and process lifecycle. This boundary admits calls
// before yielding, snapshots input/environment, and joins the owner's drain.
// Once admitted, a launch or save finishes even if its caller disconnects.
export function createComfyRuntimeOperations({ getEnv, assertAvailable, activeCalls, actions }) {
  function operation(action, { name, resource = false } = {}) {
    return (input = {}, options = {}) => {
      const call = (async () => {
        assertAvailable();
        requestSignal(options);
        const body = copyInput(input);
        validateRuntimeSummaryRequest(name, body);
        if (typeof body.environmentId !== 'string' || !body.environmentId || /\0/.test(body.environmentId)) throw fail(400, 'Choose a ComfyUI environment.');
        const source = getEnv(body.environmentId);
        if (!source) throw fail(404, 'The ComfyUI environment was not found.');
        const environment = structuredClone(source);
        if (body.runId !== undefined && (typeof body.runId !== 'string' || body.runId.length > 200 || /\0/.test(body.runId))) throw fail(400, 'Choose a valid launch session.');
        const value = await action(environment, body);
        // A log FileHandle is an explicit resource, closed by its consumer.
        // It must never be cloned or stored in a generic MCP JSON result.
        return resource ? value : structuredClone(value);
      })();
      activeCalls.add(call);
      void call.finally(() => activeCalls.delete(call)).catch(() => {});
      return call;
    };
  }
  return {
    operations: Object.freeze(Object.fromEntries(Object.entries(actions).map(([name, action]) => [name, operation(action, { name, resource: name === 'openRuntimeLog' })]))),
    assertEnvironment: operation(() => undefined),
  };
}
