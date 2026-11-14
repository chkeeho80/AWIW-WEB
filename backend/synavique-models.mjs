import { spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import {
  inspectProvider, resolveProviderCommand, subscriptionEnvironment,
  terminateProviderProcess, ProviderError,
} from './synavique-providers.mjs';

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_MODELS = 300;
const META_TIMEOUT = 25000;
const STATUS_TIMEOUT = 2000;
const SOURCES = { codex: 'codex-app-server', claude: 'claude-initialize' };
const text = (value, limit = 500) => typeof value === 'string' ? value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, limit) : '';
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:\[\]-]{0,159}$/.test(value) ? value : null;
const effortId = value => typeof value === 'string' && /^[a-z][a-z0-9_-]{0,39}$/.test(value) ? value : null;
const effortName = value => ({ none: 'None', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max', ultra: 'Ultra' })[value] || value;

function normalizeModel(provider, raw) {
  const id = identifier(provider === 'codex' ? raw.model || raw.id : raw.value || raw.id);
  if (!id) return null;
  const options = provider === 'codex' ? raw.supportedReasoningEfforts : raw.supportedEffortLevels;
  const seen = new Set();
  const reasoningEfforts = (Array.isArray(options) ? options : []).map(option => {
    const id = effortId(typeof option === 'string' ? option : option?.reasoningEffort || option?.id);
    if (!id || seen.has(id)) return null;
    seen.add(id);
    return { id, name: effortName(id) };
  }).filter(Boolean).slice(0, 20);
  const result = {
    id, name: text(raw.displayName || raw.display_name || raw.name, 160) || id,
    description: text(raw.description), reasoningEfforts,
    defaultReasoningEffort: effortId(raw.defaultReasoningEffort || raw.defaultEffort) || null,
    isDefault: provider === 'codex' ? raw.isDefault === true : id === 'default',
  };
  const resolved = identifier(raw.resolvedModel);
  if (resolved) result.resolvedModel = resolved;
  return result;
}

/** Only initialize/catalog/config/status metadata is sent. Never starts a model turn. */
function metadataProcess(provider, spec, { cwd, signal, mode = 'read' }) {
  if (signal?.aborted) throw new ProviderError('CANCELLED', 'Model catalog lookup was cancelled.');
  const args = provider === 'codex'
    ? ['-c', 'model_provider="openai"', '-c', 'forced_login_method="chatgpt"', 'app-server', '--listen', 'stdio://']
    : ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
      '--permission-mode', mode === 'work' ? 'dontAsk' : 'plan', '--tools', '', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}',
      '--settings', '{"disableAllHooks":true}', '--no-session-persistence'];
  return new Promise((resolve, reject) => {
    const child = spawn(spec.executable, [...spec.prefix, ...args], {
      cwd, env: subscriptionEnvironment(), shell: false, windowsHide: true,
      detached: process.platform !== 'win32', stdio: ['pipe', 'pipe', 'pipe'],
    });
    let bytes = 0, pending = '', failure = null, completed = false, closed = false;
    let modelsReady = false, configReady = provider === 'claude', pages = 0;
    let defaultModel, defaultReasoningEffort;
    const models = [], seen = new Set();
    const decoder = new StringDecoder('utf8');
    let cleanupTimer, statusTimer;
    const stop = err => {
      if (err) failure ||= err;
      completed = true;
      clearTimeout(statusTimer);
      child.stdin.end();
      if (err) terminateProviderProcess(child);
      else cleanupTimer ||= setTimeout(() => terminateProviderProcess(child), 100);
    };
    const abort = () => stop(new ProviderError('CANCELLED', 'Model catalog lookup was cancelled.'));
    const timeout = setTimeout(() => {
      if (provider === 'claude' && modelsReady) finishStatus();
      else stop(new ProviderError('CATALOG_TIMEOUT', 'The native CLI model catalog did not respond in time.'));
    }, META_TIMEOUT);
    const send = message => {
      if (!completed && !child.stdin.destroyed) child.stdin.write(JSON.stringify(message) + '\n');
    };
    const addModels = rows => {
      for (const raw of Array.isArray(rows) ? rows : []) {
        if (!raw || typeof raw !== 'object' || raw.hidden === true || models.length >= MAX_MODELS) continue;
        const model = normalizeModel(provider, raw);
        if (model && !seen.has(model.id)) { seen.add(model.id); models.push(model); }
      }
    };
    const maybeFinish = () => { if (modelsReady && configReady) stop(); };
    const finishStatus = () => {
      clearTimeout(statusTimer);
      configReady = true;
      maybeFinish();
    };
    const message = data => {
      if (!data || typeof data !== 'object' || completed) return;
      if (provider === 'claude') {
        if (data.type !== 'control_response') return;
        if (data.response?.request_id === 'synavique-models-status') {
          if (data.response.subtype === 'success') {
            // /status also contains account and path rows. Keep only an exact
            // Model row containing a plain model identifier; never its prose.
            const sections = data.response.response?.sections;
            for (const section of Array.isArray(sections) ? sections : []) {
              for (const row of Array.isArray(section?.rows) ? section.rows : []) {
                if (row?.label === 'Model') defaultModel ||= identifier(row.value) || undefined;
              }
            }
          }
          finishStatus();
          return;
        }
        if (data.response?.request_id !== 'synavique-models-initialize' || modelsReady) return;
        if (data.response.subtype !== 'success') { stop(new ProviderError('CATALOG_UNAVAILABLE', 'The native CLI could not initialize its model catalog.')); return; }
        const response = data.response.response || {};
        // The response also contains account/paths/commands; retain only model
        // metadata and an explicitly reported current model/effort if present.
        addModels(response.models);
        defaultModel = identifier(response.session_state?.model || response.current_model) || undefined;
        defaultReasoningEffort = effortId(response.session_state?.effort || response.current_effort) || undefined;
        modelsReady = true;
        if (!defaultModel) {
          // This optional rendered-status API is not supported by every CLI
          // version. Its failure or absence must not discard a valid catalog.
          configReady = false;
          statusTimer = setTimeout(finishStatus, STATUS_TIMEOUT);
          send({ type: 'control_request', request_id: 'synavique-models-status', request: { subtype: 'get_status' } });
        }
        maybeFinish();
      } else {
        if (data.id === 'synavique-initialize') {
          if (data.error) { stop(new ProviderError('CATALOG_UNAVAILABLE', 'The native CLI could not initialize its model catalog.')); return; }
          send({ method: 'initialized' });
          send({ id: 'synavique-models', method: 'model/list', params: { includeHidden: false, limit: 100 } });
          send({ id: 'synavique-defaults', method: 'config/read', params: { includeLayers: false } });
        }
        if (data.id === 'synavique-defaults') {
          const config = data.result?.config;
          defaultModel = identifier(config?.model) || undefined;
          defaultReasoningEffort = effortId(config?.model_reasoning_effort) || undefined;
          configReady = true; maybeFinish();
        }
        if (data.id === 'synavique-models') {
          if (data.error) { stop(new ProviderError('CATALOG_UNAVAILABLE', 'The native CLI could not return its model catalog.')); return; }
          addModels(data.result?.data);
          pages++;
          const cursor = data.result?.nextCursor;
          if (typeof cursor === 'string' && cursor.length < 2048 && pages < 4 && models.length < MAX_MODELS) {
            send({ id: 'synavique-models', method: 'model/list', params: { includeHidden: false, limit: 100, cursor } });
          } else { modelsReady = true; maybeFinish(); }
        }
      }
    };
    const consume = chunk => {
      pending += chunk;
      let end;
      while ((end = pending.indexOf('\n')) >= 0) {
        const line = pending.slice(0, end); pending = pending.slice(end + 1);
        let data; try { data = JSON.parse(line); } catch { continue; }
        message(data);
      }
    };
    child.stdout.on('data', chunk => {
      bytes += chunk.length;
      if (bytes > MAX_BYTES) { stop(new ProviderError('CATALOG_OUTPUT_LIMIT', 'The native CLI model catalog exceeded the allowed size.')); return; }
      consume(decoder.write(chunk));
    });
    child.stderr.on('data', chunk => {
      bytes += chunk.length;
      if (bytes > MAX_BYTES) stop(new ProviderError('CATALOG_OUTPUT_LIMIT', 'The native CLI model catalog exceeded the allowed size.'));
      // Never log native stderr or initialization account metadata.
    });
    child.stdin.on('error', () => {});
    const cleanup = () => { clearTimeout(timeout); clearTimeout(cleanupTimer); clearTimeout(statusTimer); signal?.removeEventListener('abort', abort); };
    child.on('error', () => { if (closed) return; closed = true; cleanup(); reject(new ProviderError('CATALOG_START_FAILED', 'Could not start the native CLI model catalog.')); });
    child.on('close', () => {
      if (closed) return; closed = true; cleanup();
      if (failure) { reject(failure); return; }
      if (!modelsReady || !models.length) { reject(new ProviderError('CATALOG_UNAVAILABLE', 'The native CLI returned no model choices.')); return; }
      resolve({ models, ...(defaultModel ? { defaultModel } : {}), ...(defaultReasoningEffort ? { defaultReasoningEffort } : {}) });
    });
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) { abort(); return; }
    if (provider === 'codex') send({ id: 'synavique-initialize', method: 'initialize', params: { clientInfo: { name: 'synavique_model_catalog', title: 'Synavique model catalog', version: '1.0.0' } } });
    else send({ type: 'control_request', request_id: 'synavique-models-initialize', request: { subtype: 'initialize', hooks: {}, sdkMcpServers: [] } });
  });
}

async function providerCatalog(id, { commands = {}, cwd, signal, mode }) {
  const base = { id, models: [], source: SOURCES[id], status: 'error', message: '' };
  if (signal?.aborted) return { ...base, message: 'Model catalog lookup was cancelled.' };
  const auth = await inspectProvider(id, { command: commands[id], cwd, signal });
  if (!auth.installed) return { ...base, status: 'unavailable', message: 'The native CLI is not installed.' };
  if (auth.authenticated && ['grok', 'gemini'].includes(id)) return {...base,...auth.catalog,source:'native-acp',status:'ready',message:'Models reported by your personal account CLI.'};
  if (!auth.authenticated) return { ...base, status: 'auth_required', message: 'A native CLI subscription login is required to query model choices.' };
  try {
    const spec = resolveProviderCommand(id, commands[id]);
    const result = await metadataProcess(id, spec, { cwd, signal, mode });
    return { ...base, ...result, status: 'ready', message: 'Choices reported by the native CLI. Model access and usage remain subject to the subscription and provider policy.' };
  } catch (err) {
    return { ...base, message: err instanceof ProviderError ? err.message : 'The native CLI model catalog is unavailable.' };
  }
}

export async function inspectModelCatalog({ commands = {}, cwd, signal, mode = 'read' } = {}) {
  const providers = await Promise.all(['codex', 'claude', 'grok', 'gemini'].map(id => providerCatalog(id, { commands, cwd, signal, mode })));
  return { providers, checkedAt: new Date().toISOString() };
}
