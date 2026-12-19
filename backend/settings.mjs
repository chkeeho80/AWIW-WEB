import { fail as appFail } from './app-error.mjs';
import { types } from 'node:util';
import { settingsSummary, settingsCivitaiSummary, settingsDownloadSummary, settingsContentRatingsSummary,
  settingsAssetNavigationSummary, settingsConnectionCheckSummary, settingsLanguageSummary } from './settings-projections.mjs';

const fail = (code, message) => appFail(code, message);
const CONNECTION_FIELDS = ['apiKey', 'mediaEnabled', 'preferredDomain'];
const DOWNLOAD_FIELDS = ['downloadSourceId', 'downloadRouting', 'downloadTransfer', 'showDownloadLocationNotice'];
const signalAborted = Object.getOwnPropertyDescriptor(AbortSignal.prototype, 'aborted').get;
function dataFields(value, fields) {
  if (!value || typeof value !== 'object' || types.isProxy(value) || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw fail(400, 'Use plain settings fields.');
  const descriptors = Object.getOwnPropertyDescriptors(value);
  if (Reflect.ownKeys(descriptors).some(key => typeof key !== 'string' || fields && !fields.includes(key))
    || Object.values(descriptors).some(field => !field.enumerable || !Object.hasOwn(field, 'value')))
    throw fail(400, 'Use supported plain settings fields.');
  return descriptors;
}
function copyableData(value, ancestors = new Set()) {
  if (value === null || value === undefined || ['string', 'boolean', 'number'].includes(typeof value)) return;
  if (typeof value !== 'object' || types.isProxy(value) || ancestors.has(value)) throw fail(400, 'Use copyable settings values.');
  const array = Array.isArray(value), descriptors = array ? Object.getOwnPropertyDescriptors(value) : dataFields(value);
  if (array && (Reflect.ownKeys(descriptors).some(key => typeof key !== 'string' || key !== 'length' && !/^(0|[1-9]\d*)$/.test(key))
    || Object.keys(descriptors).length !== value.length + 1)) throw fail(400, 'Use plain settings arrays.');
  ancestors.add(value);
  for (const [key, field] of Object.entries(descriptors)) {
    if (array && key === 'length') continue;
    if (!field.enumerable || !Object.hasOwn(field, 'value')) throw fail(400, 'Use plain settings values.');
    copyableData(field.value, ancestors);
  }
  ancestors.delete(value);
}
function input(value, fields, options) {
  let copied, signal, aborted;
  try {
    dataFields(value, [...fields, 'view']); copyableData(value);
    const descriptors = dataFields(options, ['signal']); signal = descriptors.signal?.value;
    if (signal !== undefined) {
      if (types.isProxy(signal) || !(signal instanceof AbortSignal)) throw new Error();
      aborted = signalAborted.call(signal);
    }
    copied = structuredClone(value);
  } catch { throw fail(400, 'Use supported settings fields and valid cancellation options.'); }
  if (aborted) throw fail(499, 'The settings operation was cancelled.');
  if (Object.hasOwn(copied, 'view') && copied.view !== 'summary') throw fail(400, 'Use the summary Settings view.');
  return { copied, signal };
}
const connection = value => Object.fromEntries(['configured', 'source', 'lastCheck', 'mediaEnabled', 'preferredDomain'].map(key => [key, value[key]]));
const downloads = value => Object.fromEntries([...DOWNLOAD_FIELDS, 'downloadDefaultPath', 'downloadFallbackPath', 'dataDirectory', 'downloadModelDefaults'].filter(key => value[key] !== undefined).map(key => [key, value[key]]));
function summaryQuery(query) {
  let entries;
  try {
    if (types.isProxy(query)) throw new Error();
    entries = query instanceof URLSearchParams ? [...URLSearchParams.prototype.entries.call(query)]
      : Object.entries(dataFields(query ?? {})).map(([key, field]) => [key, field.value]);
  } catch { throw fail(400, 'Use valid Settings query fields.'); }
  const summary = entries.some(([key]) => key === 'view');
  if (summary && (entries.length !== 1 || entries[0][0] !== 'view' || entries[0][1] !== 'summary'))
    throw fail(400, 'Use only one view=summary Settings query field.');
  return summary;
}

// Settings is a projection of existing owners, never a second preference store.
// The screen language has its owner in app-language.mjs; the other appearance settings stay in each browser.
export function createSettingsService({ civitai, components, language }) {
  let stopped = false, closing;
  const pending = new Set();
  function operation(fields, work, project, summaryFields = fields, requireSummaryChange = false) {
    return (value = {}, options = {}) => {
      if (stopped) return Promise.reject(fail(503, 'Settings are stopping.'));
      let copied, signal, summary;
      try {
        ({ copied, signal } = input(value, fields, options)); summary = copied.view === 'summary'; delete copied.view;
        if (summary && (Object.keys(copied).some(key => !summaryFields.includes(key))
          || requireSummaryChange && !Object.keys(copied).some(key => copied[key] !== undefined)))
          throw fail(400, 'Provide supported settings changes.');
      } catch (error) { return Promise.reject(error); }
      const executionOptions = signal === undefined ? {} : { signal };
      let result;
      try { result = work(copied, executionOptions); } catch (error) { result = Promise.reject(error); }
      const call = Promise.resolve(result).then(result => structuredClone(summary ? project(result) : result));
      pending.add(call); void call.finally(() => pending.delete(call)).catch(() => {});
      return call;
    };
  }
  const operations = Object.freeze({
    readSettings: operation([], async (_, options) => {
      const [value, assetNavigation] = await Promise.all([civitai.operations.readSettings({}, options), components.operations.readSettings({}, options)]);
      return { scope: 'computer', civitai: connection(value), downloads: downloads(value),
        assetNavigation: { scope: 'computer', ...assetNavigation },
        language: { scope: 'computer', ...language.read() },
        general: { scope: 'browser', serverReadable: false, fields: ['theme', 'reducedMotion'] } };
    }, settingsSummary),
    readCivitaiSettings: operation([], async (_, options) => connection(await civitai.operations.readSettings({}, options)), settingsCivitaiSummary),
    saveCivitaiSettings: operation(CONNECTION_FIELDS, async (value, options) => connection(await civitai.operations.saveSettings(value, options)), settingsCivitaiSummary, CONNECTION_FIELDS, true),
    readDownloadSettings: operation([], async (_, options) => downloads(await civitai.operations.readSettings({}, options)), settingsDownloadSummary),
    saveDownloadSettings: operation(DOWNLOAD_FIELDS, async (value, options) => downloads(await civitai.operations.saveSettings(value, options)), settingsDownloadSummary, ['downloadRouting', 'downloadTransfer', 'showDownloadLocationNotice'], true),
    checkCivitaiConnection: operation([], (_, options) => civitai.operations.checkConnection({}, options), settingsConnectionCheckSummary),
    readContentRatings: operation([], (_, options) => civitai.operations.readContentRatings({}, options), settingsContentRatingsSummary),
    saveContentRatings: operation(['levels'], (value, options) => civitai.operations.saveContentRatings(value, options), settingsContentRatingsSummary),
    readAssetNavigationSettings: operation([], (_, options) => components.operations.readSettings({}, options), settingsAssetNavigationSummary),
    saveAssetNavigationSettings: operation(['visibility'], (value, options) => components.operations.saveSettings(value, options), settingsAssetNavigationSummary),
    readLanguage: operation([], () => language.read(), settingsLanguageSummary),
    saveLanguage: operation(['locale'], value => language.save(value), settingsLanguageSummary, ['locale'], true),
  });
  const routes = {
    '/api/settings': ['readSettings'],
    '/api/settings/civitai': ['readCivitaiSettings', 'saveCivitaiSettings'],
    '/api/settings/downloads': ['readDownloadSettings', 'saveDownloadSettings'],
    '/api/settings/content-ratings': ['readContentRatings', 'saveContentRatings'],
    '/api/settings/civitai/check': [null, 'checkCivitaiConnection'],
    '/api/settings/asset-navigation': ['readAssetNavigationSettings', 'saveAssetNavigationSettings'],
    '/api/settings/language': ['readLanguage', 'saveLanguage'],
  };
  async function handle({ method, path, body = {}, query, signal }) {
    const route = routes[path]; if (!route) return null;
    const summary = summaryQuery(query);
    if (summary && !['GET', 'POST'].includes(method)) throw fail(405, 'Method not allowed for summary Settings.');
    const name = ['GET', 'HEAD'].includes(method) ? route[0] : method === 'POST' ? route[1] : null;
    if (!name) throw fail(405, 'Method not allowed for these settings.');
    if (summary) {
      dataFields(body, method === 'POST' ? undefined : []);
      if (Object.hasOwn(body, 'view')) throw fail(400, 'Select the Settings view in the query.');
      return { data: await operations[name]({ ...body, view: 'summary' }, signal === undefined ? {} : { signal }) };
    }
    return { data: await operations[name](method === 'POST' ? body : {}, signal ? { signal } : {}) };
  }
  function stop() { stopped = true; }
  function close() {
    if (!closing) {
      stop();
      // Direct owner calls can still have committed refresh effects in flight.
      // Drain those before the application closes Curate, keeping its DB alive.
      closing = Promise.allSettled([...pending]).then(() => Promise.all([civitai.closeSettings(), components.closeSettings(), language.close()]));
    }
    return closing;
  }
  return { operations, handle, stop, close };
}
