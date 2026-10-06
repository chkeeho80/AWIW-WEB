import { fail, MiB } from './civitai-studio-validation.mjs';

export function studioEditingFields(value, fields, required = []) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    throw fail(400, 'Use supported Studio editing fields.');
  }
  const descriptors = Object.getOwnPropertyDescriptors(value);
  if (Reflect.ownKeys(descriptors).some(key => typeof key !== 'string' || !fields.includes(key)
    || !descriptors[key].enumerable || !Object.hasOwn(descriptors[key], 'value'))
    || required.some(key => !Object.hasOwn(descriptors, key))) {
    throw fail(400, 'Use supported Studio editing fields.');
  }
  return Object.fromEntries(Object.entries(descriptors).map(([key, descriptor]) => [key, descriptor.value]));
}

export function studioEditingArray(value, maximum) {
  if (!Array.isArray(value) || value.length > maximum) throw fail(400, 'Use a bounded Studio list.');
  const descriptors = Object.getOwnPropertyDescriptors(value);
  if (Reflect.ownKeys(descriptors).some(key => key !== 'length' && (typeof key !== 'string'
    || !/^(?:0|[1-9][0-9]*)$/.test(key) || Number(key) >= value.length
    || !descriptors[key].enumerable || !Object.hasOwn(descriptors[key], 'value')))
    || value.length !== Object.keys(descriptors).length - 1) {
    throw fail(400, 'Use a dense Studio list without extra fields.');
  }
  return Array.from({ length: value.length }, (_, index) => descriptors[index].value);
}

export const studioEditingGalleryId = value => typeof value === 'string' && value.length >= 1 && value.length <= 180
  && /^[A-Za-z0-9_-]+$/.test(value) && !/[\p{Cc}\p{Cf}]/u.test(value);
export const studioEditingDraftId = value => typeof value === 'string' && value.length === 43
  && /^studio_[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
export const studioEditingPositive = value => Number.isSafeInteger(value) && value > 0;

export function studioEditingText(value, maximum, { label = false } = {}) {
  if (typeof value !== 'string' || !value.isWellFormed() || value.length > maximum || value.includes('\0')
    || label && /[\p{Cc}\p{Cf}]/u.test(value)) {
    throw fail(400, 'Use bounded, well-formed Studio text.');
  }
  return value;
}

export function studioEditingRevision(value) {
  if (!studioEditingPositive(value)) throw fail(400, 'Use a positive Studio draft revision.');
  return value;
}

export function studioEditingQuery(query, fields) {
  const entries = query instanceof URLSearchParams ? [...query] : Object.entries(studioEditingFields(query || {}, fields));
  const result = {};
  for (const [key, value] of entries) {
    if (!fields.includes(key) || Object.hasOwn(result, key) || typeof value !== 'string') {
      throw fail(400, 'Use supported Studio editing query fields once.');
    }
    result[key] = value;
  }
  if (result.view !== 'summary') throw fail(400, 'Use the Studio summary view.');
  return result;
}

export function studioPortablePage(query) {
  const values = studioEditingQuery(query, ['view', 'offset', 'limit', 'revision']);
  for (const [key, maximum] of [['offset', MiB], ['limit', 16_000], ['revision', Number.MAX_SAFE_INTEGER]]) {
    if (values[key] !== undefined && (values[key].length > 16 || !/^(?:0|[1-9][0-9]*)$/.test(values[key])
      || !Number.isSafeInteger(Number(values[key])) || Number(values[key]) > maximum
      || key !== 'offset' && Number(values[key]) < 1)) {
      throw fail(400, 'Use a valid Studio export page and revision.');
    }
  }
  const offset = values.offset === undefined ? 0 : Number(values.offset);
  if (offset > 0 && values.revision === undefined) throw fail(400, 'Pin continuing export pages to the draft revision.');
  return {
    offset, limit: values.limit === undefined ? 8_000 : Number(values.limit),
    ...(values.revision === undefined ? {} : { revision: Number(values.revision) }),
  };
}

export function studioEditingError(error) {
  const statusCode = [400, 404, 405, 409, 499, 502, 503].includes(error?.statusCode) ? error.statusCode : 500;
  const messages = {
    400: 'The Studio editing request is invalid.',
    404: 'The selected local draft or attached Gallery image was not found.',
    405: 'Use a supported Studio editing method and summary route.',
    409: 'The draft changed or the requested Studio operation is busy. Reload before continuing.',
    499: 'The Studio request was cancelled.',
    500: 'The local Studio editing operation could not be completed.',
    502: 'The Studio data exceeds the supported portable boundary or the provider returned invalid categories.',
    503: 'The local Studio service is unavailable.',
  };
  return fail(statusCode, messages[statusCode]);
}
