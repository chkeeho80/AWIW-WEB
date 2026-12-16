import path from 'node:path';
import { types } from 'node:util';
import { fail as appFail } from './app-error.mjs';

export const DOWNLOAD_TRANSFER_DEFAULTS = Object.freeze({ engine: 'auto', thresholdMiB: 2048, aria2Path: '', connections: 4 });
export const DOWNLOAD_TRANSFER_LIMITS = Object.freeze({ thresholdMiB: 1048576, connections: 16, pathLength: 4096 });
const fail = message => appFail(400, message);

// One complete policy is stored per computer. Availability is checked when a
// download starts, so saving a preference never claims aria2 is installed.
export function normalizeDownloadTransfer(value = {}) {
  if (!value || typeof value !== 'object' || types.isProxy(value) || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw fail('Provide download transfer settings as a plain object.');
  const descriptors = Object.getOwnPropertyDescriptors(value), fields = Object.keys(DOWNLOAD_TRANSFER_DEFAULTS);
  if (Reflect.ownKeys(descriptors).some(key => typeof key !== 'string' || !fields.includes(key))
    || Object.values(descriptors).some(field => !field.enumerable || !Object.hasOwn(field, 'value'))) throw fail('Use supported download transfer settings fields.');
  const result = { ...DOWNLOAD_TRANSFER_DEFAULTS };
  for (const key of fields) if (descriptors[key]) result[key] = descriptors[key].value;
  if (!['auto', 'builtin', 'aria2'].includes(result.engine)) throw fail('Choose automatic, built-in or aria2 download transfer.');
  if (!Number.isSafeInteger(result.thresholdMiB) || result.thresholdMiB < 1 || result.thresholdMiB > DOWNLOAD_TRANSFER_LIMITS.thresholdMiB)
    throw fail('The automatic download threshold must be a whole number from 1 to 1048576 MiB.');
  if (!Number.isSafeInteger(result.connections) || result.connections < 1 || result.connections > DOWNLOAD_TRANSFER_LIMITS.connections)
    throw fail('aria2 connections must be a whole number from 1 to 16.');
  if (typeof result.aria2Path !== 'string' || result.aria2Path.length > DOWNLOAD_TRANSFER_LIMITS.pathLength || /[\x00-\x1f\x7f]/.test(result.aria2Path))
    throw fail('Provide a valid aria2 executable path.');
  result.aria2Path = result.aria2Path.trim();
  if (result.aria2Path && !path.isAbsolute(result.aria2Path) && !path.win32.isAbsolute(result.aria2Path))
    throw fail('The aria2 executable path must be absolute, or blank to search for aria2c.');
  return result;
}
