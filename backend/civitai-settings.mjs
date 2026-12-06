import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { fail } from './civitai-client.mjs';
import { normalizeContentRatingLevels } from './civitai-content-ratings.mjs';
import { validateDownloadRouting, inspectDownloadDirectory } from './download-routing.mjs';
import { normalizeDownloadTransfer } from './download-transfer-settings.mjs';

const plainObject = value => value && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const parse = (value, fallback = null) => { try { return JSON.parse(value); } catch { return fallback; } };
const now = () => new Date().toISOString();
const visitDomains = new Set(['civitai.com', 'civitai.red']);
const signalAborted = Object.getOwnPropertyDescriptor(AbortSignal.prototype, 'aborted').get;
const assertActive = signal => { if (signal && signalAborted.call(signal)) throw fail(499, 'The settings operation was cancelled.'); };

// Civitai still owns this database. Credential encryption, routing and browsing
// policy have one owner, shared by HTTP and other in-process callers.
export async function createCivitaiSettings({ db, dataDir, library, checkCatalog, checkAccount = null, onSaved = () => {}, getDownloadModelDefaults = () => null }) {
  const readSetting = (key, fallback) => parse(db.prepare('SELECT value FROM settings WHERE key=?').get(key)?.value, fallback);
  const setSetting = (key, value) => db.prepare('INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, JSON.stringify(value));
  const keyFile = path.join(dataDir, '.credentials-key');
  let encryptionKey, secret = '';
  try { encryptionKey = await fs.readFile(keyFile); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    encryptionKey = randomBytes(32); await fs.writeFile(keyFile, encryptionKey, { flag: 'wx', mode: 0o600 });
  }
  if (encryptionKey.length !== 32) throw fail(500, 'The local credential store key is invalid.');
  const storedKey = db.prepare("SELECT value FROM settings WHERE key='apiKey'").get();
  if (storedKey) {
    try {
      const value = parse(storedKey.value), decipher = createDecipheriv('aes-256-gcm', encryptionKey, Buffer.from(value.iv, 'base64'));
      decipher.setAuthTag(Buffer.from(value.tag, 'base64'));
      secret = Buffer.concat([decipher.update(Buffer.from(value.data, 'base64')), decipher.final()]).toString();
    } catch { throw fail(500, 'The saved Civitai credential could not be read.'); }
  }
  const tokenProvider = () => process.env.CIVITAI_API_KEY || secret;
  const downloadFallbackPath = path.resolve(dataDir, 'downloads');
  const downloadModelDefaults = () => getDownloadModelDefaults() || null;
  const persistedRouting = db.prepare("SELECT value FROM settings WHERE key='downloadRouting'").get();
  let savedRouting = persistedRouting ? validateDownloadRouting(parse(persistedRouting.value)) : null;
  let savedTransfer = normalizeDownloadTransfer(readSetting('downloadTransfer', {}));
  let browsingPreferences = { configured: false, levels: [], mask: 0, revision: 0 };
  const savedContentRatings = readSetting('contentRatings', null);
  if (savedContentRatings?.configured === true) {
    try {
      const selected = normalizeContentRatingLevels(savedContentRatings.levels);
      if (Number.isSafeInteger(savedContentRatings.revision) && savedContentRatings.revision > 0) {
        browsingPreferences = { configured: true, ...selected, revision: savedContentRatings.revision };
      }
    } catch { /* Invalid saved choices require an explicit selection again. */ }
  }
  function routingSettings() {
    if (savedRouting) return structuredClone(savedRouting);
    const legacy = (library.listSources?.() || []).find(source => source.id === readSetting('downloadSourceId', ''));
    return validateDownloadRouting({ defaultPath: legacy?.path || '', kinds: {}, categories: {} });
  }
  // Response presentation must not enumerate model/download environments. This
  // scalar remains readable while HTTP requests drain during Comfy shutdown.
  function preferredVisitDomain() {
    const value = readSetting('preferredDomain', '');
    return visitDomains.has(value) ? value : 'civitai.com';
  }
  function settings() {
    const downloadRouting = routingSettings();
    const modelDefaults = downloadModelDefaults();
    return { configured: !!tokenProvider(), source: process.env.CIVITAI_API_KEY ? 'environment' : secret ? 'local' : 'none',
      lastCheck: readSetting('lastCheck', null), downloadSourceId: readSetting('downloadSourceId', ''),
      mediaEnabled: readSetting('mediaEnabled', true), showDownloadLocationNotice: readSetting('showDownloadLocationNotice', true) !== false,
      preferredDomain: preferredVisitDomain(),
      downloadRouting, downloadTransfer: structuredClone(savedTransfer), downloadDefaultPath: downloadRouting.defaultPath || (modelDefaults ? modelDefaults.root : downloadFallbackPath),
      downloadFallbackPath, dataDirectory: path.resolve(dataDir), ...(modelDefaults ? { downloadModelDefaults: structuredClone(modelDefaults) } : {}) };
  }
  const contentRatings = () => structuredClone(browsingPreferences);
  function checkContentRatings(prefs) {
    if (prefs.revision !== browsingPreferences.revision || prefs.mask !== browsingPreferences.mask) {
      throw fail(409, 'Civitai content ratings changed. Refresh this view.');
    }
  }

  let effects = {}, credentialRevision = 0, checkRevision = 0, closing = false, closePromise, tail = Promise.resolve();
  const active = new Set(), lifecycle = new AbortController();
  function setSettingsEffects(callbacks = {}) {
    if (!plainObject(callbacks) || Object.keys(callbacks).some(key => !['onCredentialsChanged', 'onContentRatingsChanged'].includes(key))
      || Object.values(callbacks).some(value => value !== undefined && typeof value !== 'function')) {
      throw fail(400, 'Provide valid settings change callbacks.');
    }
    effects = { ...callbacks };
  }
  async function savedEffects(callbacks) {
    try { for (const callback of callbacks) if (callback) await callback(); }
    catch {
      throw Object.assign(fail(503, 'The settings were saved, but related views could not be refreshed. Refresh those views before continuing.'), { committed: true });
    }
  }
  async function saveSettings(body) {
    if (body.apiKey !== undefined && (typeof body.apiKey !== 'string' || body.apiKey.length > 4096 || /[\r\n]/.test(body.apiKey))) throw fail(400, 'The API key is invalid.');
    if (body.downloadSourceId !== undefined && (typeof body.downloadSourceId !== 'string' || body.downloadSourceId.length > 200)) throw fail(400, 'The destination folder identifier is invalid.');
    if (body.mediaEnabled !== undefined && typeof body.mediaEnabled !== 'boolean') throw fail(400, 'Online previews must be enabled or disabled.');
    if (body.preferredDomain !== undefined && !visitDomains.has(body.preferredDomain)) throw fail(400, 'Choose civitai.com or civitai.red for Civitai links.');
    if (body.showDownloadLocationNotice !== undefined && typeof body.showDownloadLocationNotice !== 'boolean') throw fail(400, 'The download location notice must be enabled or disabled.');
    const routing = body.downloadRouting === undefined ? null : validateDownloadRouting(body.downloadRouting);
    const transfer = body.downloadTransfer === undefined ? null : normalizeDownloadTransfer(body.downloadTransfer);
    if (routing) {
      const defaults = downloadModelDefaults(), automatic = defaults ? defaults.root : downloadFallbackPath;
      for (const folder of new Set([routing.defaultPath || automatic, ...Object.values(routing.kinds), ...Object.values(routing.categories)].filter(Boolean))) await inspectDownloadDirectory(folder);
    }
    const nextSecret = body.apiKey === undefined ? secret : body.apiKey.trim();
    db.exec('BEGIN');
    try {
      if (body.apiKey !== undefined) {
        if (nextSecret) {
          const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', encryptionKey, iv);
          const data = Buffer.concat([cipher.update(nextSecret), cipher.final()]);
          setSetting('apiKey', { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') });
        } else db.prepare("DELETE FROM settings WHERE key='apiKey'").run();
        setSetting('lastCheck', null);
      }
      if (body.downloadSourceId !== undefined) setSetting('downloadSourceId', body.downloadSourceId);
      if (body.mediaEnabled !== undefined) setSetting('mediaEnabled', body.mediaEnabled);
      if (body.preferredDomain !== undefined) setSetting('preferredDomain', body.preferredDomain);
      if (body.showDownloadLocationNotice !== undefined) setSetting('showDownloadLocationNotice', body.showDownloadLocationNotice);
      if (routing) setSetting('downloadRouting', routing);
      if (transfer) setSetting('downloadTransfer', transfer);
      db.exec('COMMIT');
    } catch (error) { db.exec('ROLLBACK'); throw error; }
    secret = nextSecret; if (routing) savedRouting = routing;
    if (transfer) savedTransfer = transfer;
    if (body.apiKey !== undefined) credentialRevision++;
    await savedEffects([() => onSaved({ mediaEnabled: body.mediaEnabled }), body.apiKey !== undefined ? effects.onCredentialsChanged : null]);
    return settings();
  }
  async function saveContentRatings(body) {
    const selected = normalizeContentRatingLevels(body.levels);
    if (browsingPreferences.configured && browsingPreferences.mask === selected.mask) return contentRatings();
    const next = { configured: true, ...selected, revision: browsingPreferences.revision + 1 };
    setSetting('contentRatings', next); browsingPreferences = next;
    await savedEffects([effects.onContentRatingsChanged]);
    return contentRatings();
  }
  async function checkConnection(input, { signal }) {
    // Wait for already accepted local writes; a later write may still replace
    // the credential while the remote request runs, so validate its generation.
    await tail; assertActive(signal);
    const checkedToken = tokenProvider(), credential = credentialRevision, check = ++checkRevision;
    const current = () => credential === credentialRevision && checkedToken === tokenProvider() && check === checkRevision;
    try {
      await checkCatalog({ signal }); assertActive(signal);
      if (!current()) throw fail(409, 'This Civitai connection check is no longer current. Check the current settings again.');
      // A reachable catalog says nothing about the key: with a key, ask
      // Civitai who it belongs to, which only a valid key answers.
      if (checkedToken && checkAccount) {
        let account;
        try { account = await checkAccount({ signal }); }
        catch (error) {
          assertActive(signal);
          if (!current()) throw fail(409, 'This Civitai connection check is no longer current. Check the current settings again.');
          if (error?.statusCode === 401 || error?.statusCode === 403) {
            const message = 'Civitai did not accept this API key. Copy a new key from civitai.com › Account settings › API keys.';
            setSetting('lastCheck', { at: now(), status: 'invalid-key', error: message });
            throw Object.assign(fail(400, message), { code: 'invalid-key' });
          }
          throw error;
        }
        assertActive(signal);
        if (!current()) throw fail(409, 'This Civitai connection check is no longer current. Check the current settings again.');
        const username = typeof account?.username === 'string' ? account.username.slice(0, 80) : null;
        const result = { at: now(), status: 'verified', keyPresent: true, ...(username ? { username } : {}),
          note: 'Civitai accepted the API key.' };
        setSetting('lastCheck', result); return result;
      }
      const result = { at: now(), status: 'reachable', keyPresent: !!checkedToken,
        note: 'The catalog responded. Access to individual resources may differ.' };
      setSetting('lastCheck', result); return result;
    } catch (error) {
      assertActive(signal);
      if (!current()) throw fail(409, 'This Civitai connection check is no longer current. Check the current settings again.');
      if (error?.code !== 'invalid-key') setSetting('lastCheck', { at: now(), status: 'error', error: error.message }); throw error;
    }
  }
  function track(call) { active.add(call); void call.finally(() => active.delete(call)).catch(() => {}); return call; }
  function operation(work, { mutation = false } = {}) {
    return (value = {}, options = {}) => {
      if (closing) return Promise.reject(fail(503, 'The Civitai service is stopping.'));
      let input, signal;
      try {
        if (!plainObject(value) || !plainObject(options) || options.signal !== undefined && !(options.signal instanceof AbortSignal)) {
          throw fail(400, 'Provide a settings action object and valid cancellation options.');
        }
        input = structuredClone(value); signal = options.signal;
        if (signal !== undefined) signalAborted.call(signal);
      } catch { return Promise.reject(fail(400, 'Provide a copyable settings action object and valid cancellation options.')); }
      try { assertActive(signal); }
      catch { return Promise.reject(fail(499, 'The settings operation was cancelled.')); }
      // Once admitted, a local save owns its commit and required effects even
      // after a browser disconnects. Reads/checks remain cancellable.
      let call;
      if (mutation) { call = tail.then(() => work(input)); tail = call.catch(() => {}); }
      else {
        signal = signal ? AbortSignal.any([signal, lifecycle.signal]) : lifecycle.signal;
        call = Promise.resolve().then(() => { assertActive(signal); return work(input, { signal }); })
          .then(result => { assertActive(signal); return result; }).catch(error => { assertActive(signal); throw error; });
      }
      return track(call.then(result => structuredClone(result)));
    };
  }
  const operations = Object.freeze({ readSettings: operation(settings), saveSettings: operation(saveSettings, { mutation: true }),
    readContentRatings: operation(contentRatings), saveContentRatings: operation(saveContentRatings, { mutation: true }),
    checkConnection: operation(checkConnection) });
  function stop() { closing = true; lifecycle.abort(); }
  function close() { if (closePromise) return closePromise; stop(); closePromise = Promise.allSettled([...active]).then(() => {}); return closePromise; }
  return { operations, settings, preferredVisitDomain, contentRatings, checkContentRatings, routingSettings, readSetting, downloadFallbackPath, downloadModelDefaults, tokenProvider, setSettingsEffects, stop, close };
}
