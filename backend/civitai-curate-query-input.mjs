import { fail } from './civitai-client.mjs';
import { CURATE_SORTS, CURATE_PERIODS, normalizeCurateRules } from './civitai-curate-rules.mjs';

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const RULE_FIELDS = ['creators', 'resources', 'baseModels', 'includeTerms', 'excludeTerms', 'sort', 'period'];
const invalid = () => fail(400, 'The Curate query action is invalid.');

export function curateQueryFields(value, fields) {
  if (!value || typeof value !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw invalid();
  const descriptors = Object.getOwnPropertyDescriptors(value);
  for (const key of Reflect.ownKeys(descriptors)) {
    const descriptor = descriptors[key];
    if (typeof key !== 'string' || !fields.includes(key) || !descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) throw invalid();
  }
  return value;
}

export function curateQueryIdentifier(value, prefix = '') {
  if (typeof value !== 'string') throw invalid();
  const identifier = prefix ? value.slice(prefix.length + 1) : value;
  if (identifier.length !== 36 || !UUID.test(identifier) || prefix && value !== `${prefix}_${identifier}`) throw invalid();
  return value;
}

function positive(value) {
  if (!Number.isSafeInteger(value) || value < 1) throw invalid();
  return value;
}

function label(value, maximum, { required = false } = {}) {
  if (typeof value !== 'string' || value.length > maximum || !value.isWellFormed()
    || /[\u0000-\u001f\u007f-\u009f\p{Cf}]/u.test(value)) throw invalid();
  const normalized = value.normalize('NFKC').trim();
  if (normalized.length > maximum || required && !normalized) throw invalid();
  return normalized;
}

function list(value, maximum, convert) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || Object.getPrototypeOf(value) !== Array.prototype || value.length > maximum) throw invalid();
  const descriptors = Object.getOwnPropertyDescriptors(value);
  if (Reflect.ownKeys(descriptors).length !== value.length + 1) throw invalid();
  const result = [];
  for (let index = 0; index < value.length; index++) {
    const descriptor = descriptors[index];
    if (!descriptor?.enumerable || !Object.hasOwn(descriptor, 'value')) throw invalid();
    result.push(convert(descriptor.value));
  }
  return result;
}

function creator(value) {
  curateQueryFields(value, ['username', 'userId']);
  return { username: label(value.username, 96, { required: true }),
    ...(value.userId === undefined ? {} : { userId: positive(value.userId) }) };
}

function resource(value) {
  curateQueryFields(value, ['kind', 'modelId', 'modelVersionId', 'name', 'versionName', 'type', 'creator']);
  if (!['model', 'version'].includes(value.kind)) throw invalid();
  const result = { kind: value.kind };
  for (const key of ['modelId', 'modelVersionId']) if (value[key] !== undefined) result[key] = positive(value[key]);
  for (const [key, maximum] of [['name', 192], ['versionName', 192], ['type', 64], ['creator', 96]]) {
    if (value[key] !== undefined) result[key] = label(value[key], maximum);
  }
  return result;
}

export function curateQueryRules(value) {
  curateQueryFields(value, RULE_FIELDS);
  if (value.sort !== undefined && !CURATE_SORTS.includes(value.sort)
    || value.period !== undefined && !CURATE_PERIODS.includes(value.period)) throw invalid();
  return normalizeCurateRules({
    creators: list(value.creators, 8, creator),
    resources: list(value.resources, 8, resource),
    baseModels: list(value.baseModels, 8, item => label(item, 256, { required: true })),
    includeTerms: list(value.includeTerms, 12, item => label(item, 96, { required: true })),
    excludeTerms: list(value.excludeTerms, 12, item => label(item, 96, { required: true })),
    ...(value.sort === undefined ? {} : { sort: value.sort }),
    ...(value.period === undefined ? {} : { period: value.period }),
  });
}

// Saved UI feeds contain normalized zero-valued optional IDs. Translate only
// those known defaults before applying the same bounded query-only contract.
export function curateStoredQueryRules(value) {
  for (const [key, maximum] of [['creators', 8], ['resources', 8], ['baseModels', 8], ['includeTerms', 12], ['excludeTerms', 12]]) {
    if (!Array.isArray(value?.[key]) || value[key].length > maximum) throw invalid();
  }
  return curateQueryRules({
    ...value,
    creators: value.creators.map(item => ({ username: item.username, ...(item.userId ? { userId: item.userId } : {}) })),
    resources: value.resources.map(({ modelId, modelVersionId, ...item }) => ({
      ...item,
      ...(modelId ? { modelId } : {}),
      ...(modelVersionId ? { modelVersionId } : {}),
    })),
  });
}

function boolean(value, fallback = false) {
  if (value === undefined) return fallback;
  if (typeof value !== 'boolean') throw invalid();
  return value;
}

function limit(value) {
  if (value === undefined) return 24;
  if (positive(value) > 50) throw invalid();
  return value;
}

function queryOptions(value) {
  return {
    ...(value.cursor === undefined ? {} : { cursor: curateQueryIdentifier(value.cursor, 'curate') }),
    limit: limit(value.limit),
    refresh: boolean(value.refresh),
  };
}

export function curateConditionsQueryInput(value) {
  curateQueryFields(value, ['rules', 'cursor', 'limit', 'refresh', 'includePrompts']);
  return { rules: curateQueryRules(value.rules), ...queryOptions(value), includePrompts: boolean(value.includePrompts) };
}

export function curateBackgroundQueryInput(value) {
  curateQueryFields(value, ['requestId', 'feedId', 'feedRevision', 'rules', 'cursor', 'limit', 'refresh']);
  const requestId = curateQueryIdentifier(value.requestId);
  if (Object.hasOwn(value, 'feedId') === Object.hasOwn(value, 'rules')) throw invalid();
  const selection = value.feedId === undefined
    ? { rules: curateQueryRules(value.rules) }
    : { feedId: curateQueryIdentifier(value.feedId, 'feed'), feedRevision: positive(value.feedRevision) };
  if (!selection.feedId && value.feedRevision !== undefined) throw invalid();
  return { requestId, ...selection, ...queryOptions(value) };
}

export function curateQueryReadInput(value) {
  curateQueryFields(value, ['jobId', 'offset', 'limit', 'includePrompts']);
  const offset = value.offset ?? 0;
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 50) throw invalid();
  return { jobId: curateQueryIdentifier(value.jobId, 'query'), offset, limit: limit(value.limit), includePrompts: boolean(value.includePrompts) };
}

export function curateQueryCancelInput(value) {
  curateQueryFields(value, ['jobId']);
  return { jobId: curateQueryIdentifier(value.jobId, 'query') };
}
