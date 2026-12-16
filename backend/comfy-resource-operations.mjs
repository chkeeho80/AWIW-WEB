import { fail } from './app-error.mjs';
import { waitForCaller } from './wait-for-caller.mjs';
// What a caller is told when it stops waiting (the work itself goes on).
const STOPPED_WAITING = 'The resource read was cancelled.';
const plain = value => value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype
  && Reflect.ownKeys(value).every(key => typeof key === 'string')
  && Object.values(Object.getOwnPropertyDescriptors(value)).every(field => !field.get && !field.set);

// A caller can stop waiting without cancelling the sampler shared by other
// callers. Only the monitor's owner shuts down that sampler and its process.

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
      if (signal?.aborted) return Promise.reject(fail(499, STOPPED_WAITING));
      let call;
      try { call = Promise.resolve(readSnapshot()).then(value => structuredClone(value)); }
      catch (error) { call = Promise.reject(error); }
      return waitForCaller(call, signal, STOPPED_WAITING);
    },
  });
}
