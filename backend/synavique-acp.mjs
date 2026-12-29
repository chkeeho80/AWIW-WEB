import { spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';

const failure = (code, message) => Object.assign(new Error(message), { code });
const MAX_LINE = 1024 * 1024;

/** One owned ACP process. No shell, persistent approvals or arbitrary client RPC. */
export function connectSynaviqueAcp({ provider, spec, cwd, env, signal, terminate, onAlive, onUpdate = () => {}, onPermission, additionalDirectories = [] }) {
  const args = provider === 'grok' ? ['agent', '--no-leader', 'stdio'] : ['acp', ...additionalDirectories.flatMap(directory => ['--add-dir', directory])];
  const child = spawn(spec.executable, [...spec.prefix, ...args], {
    cwd, env, shell: false, windowsHide: true, detached: process.platform !== 'win32', stdio: ['pipe', 'pipe', 'pipe'],
  });
  const pending = new Map(), decoder = new StringDecoder('utf8');
  let resolveClosed;
  const whenClosed = new Promise(resolve => { resolveClosed = resolve; });
  let serial = 0, buffer = '', bytes = 0, closed = false;
  const send = value => { if (!closed && child.stdin.writable) child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...value }) + '\n'); };
  function finish(error) {
    if (closed) return;
    closed = true;
    signal?.removeEventListener('abort', abort);
    for (const entry of pending.values()) { clearTimeout(entry.timer); entry.reject(error); }
    pending.clear(); terminate(child);
  }
  const abort = () => finish(failure('CANCELLED', 'AI request was cancelled.'));
  child.stdin.on('error', () => {});
  child.stderr.on('data', chunk => { bytes += chunk.length; if (bytes > 8 * MAX_LINE) finish(failure('OUTPUT_LIMIT', 'CLI output limit exceeded.')); });
  // An idle request (the prompt itself) is timed from the CLI's last output, and not at all while it waits for the person's yes.
  let asking = 0;
  const rearm = () => { for (const entry of pending.values()) if (entry.idle) entry.arm(); };
  child.stdout.on('data', chunk => {
    bytes += chunk.length;
    if (bytes > 16 * MAX_LINE) { finish(failure('OUTPUT_LIMIT', 'CLI output limit exceeded.')); return; }
    rearm(); onAlive?.();
    buffer += decoder.write(chunk);
    if (buffer.length > MAX_LINE && !buffer.includes('\n')) { finish(failure('OUTPUT_LIMIT', 'ACP message limit exceeded.')); return; }
    let index;
    while ((index = buffer.indexOf('\n')) >= 0 && !closed) {
      const line = buffer.slice(0, index); buffer = buffer.slice(index + 1);
      let message;
      try { if (line.length > MAX_LINE) throw new Error(); message = JSON.parse(line); }
      catch { finish(failure('ACP_PROTOCOL', 'The CLI returned an invalid ACP message.')); return; }
      if (message.method) {
        if (message.method === 'session/update' && message.id === undefined) {
          try { onUpdate(message.params); } catch { finish(failure('ACP_PROTOCOL', 'Unsupported ACP update.')); }
        } else if (message.id !== undefined) {
          if (message.method === 'session/request_permission') {
            asking += 1; rearm();
            Promise.resolve().then(() => onPermission?.(message.params)).then(outcome => {
              send({ id: message.id, result: { outcome: outcome || { outcome: 'cancelled' } } });
            }).catch(() => send({ id: message.id, result: { outcome: { outcome: 'cancelled' } } })).finally(() => { asking -= 1; rearm(); });
          } else send({ id: message.id, error: { code: -32601, message: 'This client capability is not available.' } });
        }
      } else if (pending.has(message.id)) {
        const entry = pending.get(message.id); pending.delete(message.id); clearTimeout(entry.timer);
        // Do not expose provider errors: they may contain credentials or URLs.
        if (message.error) entry.reject(failure(message.error.code === -32000 ? 'AUTH_REQUIRED' : 'ACP_REQUEST_FAILED', 'The CLI could not complete this request.'));
        else entry.resolve(message.result || {});
      }
    }
  });
  child.on('error', () => { finish(failure('CLI_START_FAILED', 'Could not start the AI CLI.')); resolveClosed(); });
  child.on('close', () => { finish(failure('CLI_CLOSED', 'The AI CLI connection closed.')); resolveClosed(); });
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) abort();
  return {
    request(method, params, timeout = 20000, idle = false) {
      if (closed) return Promise.reject(failure('CLI_CLOSED', 'The AI CLI connection closed.'));
      return new Promise((resolve, reject) => {
        const id = ++serial, entry = { resolve, reject, timer: null, idle };
        entry.arm = () => { clearTimeout(entry.timer); entry.timer = null; if (idle && asking) return;
          entry.timer = setTimeout(() => { finish(failure('TIMEOUT', idle ? `The AI CLI sent nothing for ${Math.max(1, Math.round(timeout / 60000))} minutes, so it was stopped.` : 'The AI CLI request timed out.')); }, timeout);
          entry.timer.unref?.(); };
        entry.arm(); pending.set(id, entry); send({ id, method, params });
      });
    },
    close() { finish(failure('CLI_CLOSED', 'The AI CLI connection closed.')); return whenClosed; },
  };
}

export const acpInitializeParams = () => ({ protocolVersion: 1, clientInfo: { name: 'awiw-synavique', version: '0.2.0' }, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } });

export async function initializeSynaviqueAcp(client, provider, cwd, mcpServers = []) {
  const initialize = await client.request('initialize', acpInitializeParams());
  let account;
  if (provider === 'grok') {
    const auth = await client.request('authenticate', { methodId: 'cached_token', _meta: { headless: true } });
    const metadata = auth?._meta;
    if (metadata?.auth_mode !== 'Oidc' || !metadata.subscription_tier || metadata.backend_billed === true
      || metadata.is_team_principal === true || metadata.is_organization_principal === true) {
      throw failure('API_AUTH_DISABLED', 'A personal Grok subscription login is required.');
    }
    account = { plan: metadata.subscription_tier };
  }
  const session = await client.request('session/new', { cwd, mcpServers });
  if (provider === 'gemini') {
    const tier = session?._meta?.antigravity?.tier;
    if (!tier || !['g1-pro-tier', 'g1-ultra-tier', 'free-tier', 'standard-tier'].includes(tier.id)) {
      throw failure('API_AUTH_DISABLED', 'A personal Google account login is required.');
    }
    account = { plan: tier.name };
  }
  return { initialize, session, account };
}

export function synaviqueAcpCatalog(session, provider) {
  const options = session.configOptions || [];
  const modelOption = options.find(value => value.category === 'model');
  const effortOption = options.find(value => ['thought_level', 'reasoning_effort'].includes(value.id));
  const available = modelOption?.options || session.models?.availableModels || [];
  const current = modelOption?.currentValue || session.models?.currentModelId || '';
  const valid = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:\[\]-]{0,159}$/.test(value);
  return { defaultModel: current, defaultReasoningEffort: effortOption?.currentValue || null,
    models: available.filter(item => valid(item.value || item.modelId) && (provider !== 'gemini' || (item.value || item.modelId).startsWith('gemini-'))).slice(0, 100).map(item => ({
      id: item.value || item.modelId, name: String(item.name || item.value || item.modelId).slice(0, 160), isDefault: (item.value || item.modelId) === current,
      description: '', reasoningEfforts: (provider === 'gemini'
        ? (session.models?.availableModels || []).flatMap(model => {
          const prefix = (item.value || item.modelId) + '-';
          const effort = model.modelId?.startsWith(prefix) ? model.modelId.slice(prefix.length) : '';
          return /^(low|medium|high|xhigh|max)$/.test(effort) ? [{ value: effort, name: effort }] : [];
        })
        : session.models?.availableModels?.find(model => model.modelId === (item.value || item.modelId))?._meta?.reasoningEfforts || effortOption?.options || [])
        .filter(option => valid(option.value || option.id)).map(option => ({ id: option.value || option.id, name: effortName(option) })).sort(byEffort),
    })) };
}

// Grok lists reasoning levels from the largest, Gemini in no order and in
// lower case. Show them like Codex and Claude: smallest first, named alike.
const EFFORT_ORDER = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
const EFFORT_NAMES = { none: 'None', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' };
const effortRank = id => { const at = EFFORT_ORDER.indexOf(String(id).toLowerCase()); return at < 0 ? EFFORT_ORDER.length : at; };
function byEffort(a, b) { return effortRank(a.id) - effortRank(b.id); }
function effortName(option) {
  const id = String(option.value || option.id), name = String(option.name || option.label || id);
  return (name.toLowerCase() === id.toLowerCase() || name.toLowerCase() === 'extra high') && EFFORT_NAMES[id.toLowerCase()] ? EFFORT_NAMES[id.toLowerCase()] : name.slice(0, 80);
}

export async function runSynaviqueAcp({ client, provider, cwd, material, settings, readOnly = false, mcpServers, timeout = 10 * 60 * 1000, onEvent, onPermissionReady }) {
  const { initialize, session } = await initializeSynaviqueAcp(client, provider, cwd, mcpServers);
  onPermissionReady?.(session.sessionId);
  // Grok accepts the standard request but currently omits availableModes.
  // Default mode preserves native permission prompts. Never select auto,
  // accept-edits, allow-always, or any permission-bypass mode.
  await client.request('session/set_mode', { sessionId: session.sessionId, modeId: !readOnly && settings.permissions?.mode === 'work' ? 'default' : 'plan' });
  const model = settings.models?.[provider], effort = settings.reasoning?.[provider];
  if (model) {
    const options = session.configOptions?.find(option => option.category === 'model');
    if (options) await client.request('session/set_config_option', { sessionId: session.sessionId, configId: options.id, value: model });
    else await client.request('session/set_model', { sessionId: session.sessionId, modelId: model });
  }
  if (effort) {
    const option = session.configOptions?.find(option => ['thought_level', 'reasoning_effort'].includes(option.id));
    if (!option) throw failure('REASONING_UNSUPPORTED', 'This CLI did not report a reasoning control.');
    await client.request('session/set_config_option', { sessionId: session.sessionId, configId: option.id, value: effort });
  }
  if (material.images.length && initialize.agentCapabilities?.promptCapabilities?.image !== true) throw failure('ATTACHMENT_UNSUPPORTED', 'This CLI does not support image input.');
  const prompt = [{ type: 'text', text: material.text }, ...material.images.map(image => ({ type: 'image', mimeType: image.mime, data: image.bytes.toString('base64') }))];
  onEvent({ type: 'input-submitted' });
  const result = await client.request('session/prompt', { sessionId: session.sessionId, prompt }, timeout, true);
  if (!['end_turn', 'max_tokens'].includes(result.stopReason)) throw failure(result.stopReason === 'cancelled' ? 'CANCELLED' : 'ACP_TURN_FAILED', 'The AI did not complete its response.');
  return result;
}
