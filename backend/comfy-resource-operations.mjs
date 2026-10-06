const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const plain = value => value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype
  && Reflect.ownKeys(value).every(key => typeof key === 'string')
  && Object.values(Object.getOwnPropertyDescriptors(value)).every(field => !field.get && !field.set);

// A caller can stop waiting without cancelling the sampler shared by other
// callers. Only the monitor's owner shuts down that sampler and its process.
function waitForCaller(call, signal) {
  if (!signal) return call;
  return new Promise((resolve, reject) => {
    let settled = false;
    const abort = () => finish(reject, fail(499, 'The resource read was cancelled.'));
    const finish = (settle, value) => {
      if (settled) return;
      settled = true; signal.removeEventListener('abort', abort); settle(value);
    };
    signal.addEventListener('abort', abort, { once: true });
    call.then(value => finish(resolve, value), error => finish(reject, error));
    if (signal.aborted) abort();
  });
}

// This PC-wide projection reuses the existing bounded, cached sampler. It does
// not depend on a Comfy environment, create another timer, or own another store.
export function createComfyResourceOperations({ readSnapshot, isClosing = () => false }) {
  return Object.freeze({
    readResources(value = {}, options = {}) {
      if (isClosing()) return Promise.reject(fail(503, 'Resource monitoring is closing.'));
      let signal;
      try {
        if (!plain(value) || Object.keys(value).length || !plain(options)
          || Object.keys(options).some(key => key !== 'signal')) throw new Error('Invalid fields.');
        signal = Object.getOwnPropertyDescriptor(options, 'signal')?.value;
        if (signal !== undefined && !(signal instanceof AbortSignal)) throw new Error('Invalid signal.');
      } catch {
        return Promise.reject(fail(400, 'Use an empty resource request and valid operation options.'));
      }
      if (signal?.aborted) return Promise.reject(fail(499, 'The resource read was cancelled.'));
      let call;
      try { call = Promise.resolve(readSnapshot()).then(value => structuredClone(value)); }
      catch (error) { call = Promise.reject(error); }
      return waitForCaller(call, signal);
    },
  });
}
