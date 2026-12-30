// What the AI connection pages show: ChatGPT · Codex (the OpenAI tunnel), the web services (Claude, Grok, Gemini) and
// the four apps on this PC. No document, clock or server here.
import type { Failure, Reading } from '../../../data/live.ts';
import type { AiConnections, Expiry, RemoteConnection, RemoteService } from '../../../data/settings-types.ts';
import type { Phrase } from '../../../text/phrase.ts';

const say = (key: string, values?: Phrase['values']): Phrase => values ? { key, values } : { key };
const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every(item => b.includes(item));
const sameExpiry = (a: Expiry, b: Expiry) => a.mode === b.mode && (a.mode !== 'date' || a.date === b.date);

/* ---------- ⑥ ChatGPT · Codex ---------- */

export type OpenAiDraft = {
  tunnelId: string; key: string; remember: boolean; expiry: Expiry;
  /** The expiry was touched; a new key without a touched expiry is saved as "unknown". */
  expiryEdited: boolean;
  startup: boolean; capabilities: string[]; image: boolean;
};
type Openai = AiConnections['openai'];

/** The draft as saved: what the page starts from and what a saved step goes back to. */
export function openaiDraftOf(openai: Openai): OpenAiDraft {
  const configuration = openai.configuration;
  return { tunnelId: configuration.tunnelId ?? '', key: '', remember: configuration.credential.storage === 'windows-dpapi',
    expiry: configuration.credential.expiry ?? { mode: 'unknown' }, expiryEdited: false, startup: configuration.autoStart === true,
    capabilities: openai.toolPermissions?.selected ?? [], image: configuration.allowImageGeneration === true };
}

export type SaveStep =
  | { step: 'config'; body: { tunnelId: string; apiKey?: string; rememberKey?: boolean; keyExpiry?: Expiry } }
  | { step: 'expiry'; keyExpiry: Expiry; keyRevision: string | undefined }
  | { step: 'storage'; rememberKey: boolean }
  | { step: 'startup'; autoStart: boolean }
  | { step: 'permissions'; permission: { capabilities: string[] } | { allowImageGeneration: boolean } };

/**
 * "Save connection" commits each changed part once, in this order: settings (tunnel, key) → key expiry → key storage →
 * start with AWIW → tool permissions. The page runs the steps one by one and, after each that succeeds, puts that part of
 * the draft back to the saved value; a failure leaves only the unfinished parts, so a retry never sends a saved key again.
 */
export function openaiSaveSteps(openai: Openai, draft: OpenAiDraft): SaveStep[] {
  const configuration = openai.configuration, can = openai.capabilities, steps: SaveStep[] = [];
  const key = draft.key.trim(), current = configuration.credential.expiry ?? { mode: 'unknown' as const };
  const expiry: Expiry = key && !draft.expiryEdited ? { mode: 'unknown' } : draft.expiry;
  if (draft.tunnelId.trim() !== (configuration.tunnelId ?? '') || key)
    steps.push({ step: 'config', body: { tunnelId: draft.tunnelId.trim(), ...(key ? { apiKey: key, rememberKey: draft.remember, ...(can.credentialExpiryUpdate ? { keyExpiry: expiry } : {}) } : {}) } });
  if (can.credentialExpiryUpdate && draft.expiryEdited && !key && !sameExpiry(draft.expiry, current))
    steps.push({ step: 'expiry', keyExpiry: draft.expiry, keyRevision: configuration.keyExpiryRevision });
  if (can.credentialStorageUpdate && configuration.credential.configured && !key && draft.remember !== (configuration.credential.storage === 'windows-dpapi'))
    steps.push({ step: 'storage', rememberKey: draft.remember });
  if (can.startupUpdate && draft.startup !== (configuration.autoStart === true)) steps.push({ step: 'startup', autoStart: draft.startup });
  const tools = can.toolPermissionsUpdate === true && Boolean(openai.toolPermissions);
  if (tools ? !sameSet(draft.capabilities, openai.toolPermissions!.selected) : can.imageGenerationUpdate && draft.image !== (configuration.allowImageGeneration === true))
    steps.push({ step: 'permissions', permission: tools ? { capabilities: draft.capabilities } : { allowImageGeneration: draft.image } });
  return steps;
}

/** The relay counts as ready only when this PC's tunnel and OpenAI's side both said so. */
export const relayReady = (runtime: Openai['runtime']) =>
  runtime.state === 'ready' && runtime.ready === true && (!runtime.controlPlane || runtime.localReady === true && runtime.controlPlane.state === 'accepted');

export type OpenAiBusy = '' | 'save' | 'install' | 'start' | 'stop' | 'check' | 'remove-key';
export function openaiView({ reading, draft, busy }: { reading: Reading<AiConnections>; draft: OpenAiDraft | null; busy: OpenAiBusy }) {
  const data = reading.data;
  if (!data || !draft) return { state: reading.error ? 'unreadable' as const : 'loading' as const, error: reading.error };
  const openai = data.openai, runtime = openai.runtime, client = openai.client, configuration = openai.configuration;
  const relay = relayReady(runtime), active = ['starting', 'running', 'stopping'].includes(runtime.state) || (runtime.pid ?? 0) > 0;
  const evidence = openai.hostEvidence ?? { discovery: { confirmed: false, lastSuccessAt: null }, call: { confirmed: false, lastSuccessAt: null } };
  const done = { client: client.installed, config: Boolean(configuration.tunnelId && configuration.credential.configured), relay,
    service: relay && (evidence.discovery.confirmed || evidence.call.confirmed), call: relay && evidence.call.confirmed };
  const steps = openaiSaveSteps(openai, draft), working = Boolean(busy), supported = openai.supported;
  const expiryInvalid = Boolean(openai.capabilities.credentialExpiryUpdate && (draft.key.trim() && !draft.expiryEdited ? false : draft.expiry.mode === 'date' && !draft.expiry.date));
  return {
    state: 'ready' as const, error: reading.error, supported,
    flow: (['client', 'config', 'relay', 'service', 'call'] as const).map(id => ({ id, status: done[id] ? 'done' : id === 'relay' && active ? 'active' : 'waiting' })),
    status: say(relay ? 'openai-ready' : `openai-${runtime.state}`), tone: relay ? 'ok' : runtime.state === 'error' || runtime.controlPlane?.state === 'rejected' ? 'bad' : 'off',
    client: { installed: client.installed, version: client.version ?? null, installing: client.installing, progress: client.progress,
      install: { shown: supported && !client.installed, disabled: working || client.installing } },
    key: { saved: configuration.credential.configured, locked: working || active, storageLocked: !configuration.credential.configured && !draft.key.trim(), expiryInvalid },
    changed: steps.map(step => step.step),
    save: { disabled: working || !steps.length || expiryInvalid },
    removeKey: { shown: configuration.credential.configured, disabled: working || active },
    start: { disabled: working || !supported || !client.installed || !configuration.tunnelId || !configuration.credential.configured || active },
    stop: { disabled: working || !active },
    check: { disabled: working || !relay },
    facts: { process: runtime.state, pid: runtime.pid ?? null, checkedAt: runtime.checkedAt ?? null, discovery: evidence.discovery, call: evidence.call,
      expiry: configuration.credential.expiry ?? { mode: 'unknown' } },
    tools: openai.toolPermissions ? { available: openai.toolPermissions.available, selected: draft.capabilities, count: openai.toolPermissions.toolCount ?? openai.toolCount }
      : { image: draft.image },
  };
}

/* ---------- ⑦ Claude · Grok · Gemini on the web ---------- */

/** What the outside AI may use now: as chosen, or what holds while nothing was chosen yet. */
export const capabilitiesOf = (data: RemoteConnection) => data.configuration.toolCapabilities ?? data.toolPermissions?.selected ?? [];
export type RemoteDraft = { provider: 'quick' | 'tailscale'; rememberApproval: boolean; autoStart: boolean; toolCapabilities: string[]; consent: boolean };
export const remoteDraftOf = (data: RemoteConnection): RemoteDraft => ({ provider: data.configuration.provider, rememberApproval: data.configuration.rememberApproval,
  autoStart: data.configuration.autoStart, toolCapabilities: capabilitiesOf(data), consent: false });
/** The three items share one connection; the item says only which service's evidence and wording to show. */
export const serviceOf = (item: 'remote' | 'grok' | 'gemini-web'): RemoteService => item === 'remote' ? 'claude' : item === 'grok' ? 'grok' : 'gemini';
const STAGE_ORDER = ['tunnel', 'dns', 'https'] as const;

export function remoteView({ reading, draft, service, busy }: { reading: Reading<RemoteConnection>; draft: RemoteDraft | null; service: RemoteService; busy: string }) {
  const data = reading.data;
  if (!data || !draft) return { state: reading.error ? 'unreadable' as const : 'loading' as const, error: reading.error };
  const runtime = data.runtime, preparation = runtime.preparation, evidence = data.serviceEvidence?.[service];
  const ready = runtime.state === 'ready', working = Boolean(busy), running = !['stopped', 'error'].includes(runtime.state);
  const at = { tunnel: preparation?.tunnelConnectedAt, dns: preparation?.dnsReadyAt, https: preparation?.httpsReadyAt };
  const changed = draft.provider !== data.configuration.provider || draft.rememberApproval !== data.configuration.rememberApproval
    || draft.autoStart !== data.configuration.autoStart || !sameSet(draft.toolCapabilities, capabilitiesOf(data));
  return {
    state: 'ready' as const, error: reading.error, supported: data.supported,
    status: say(runtime.recovery?.pending ? 'remote-recovering' : data.oauth.pending.length ? 'remote-pending' : `remote-${runtime.state}`, { count: data.oauth.pending.length }),
    tone: ready ? 'ok' : runtime.state === 'error' ? 'bad' : 'off',
    stages: [
      ...STAGE_ORDER.map(id => ({ id, status: preparation?.failedStage === id ? 'failed' : at[id] ? 'confirmed' : 'unobserved' })),
      { id: 'approval', status: evidence?.approval?.confirmed ? 'confirmed' : 'unobserved' },
      { id: 'call', status: evidence?.call.confirmed ? 'confirmed' : evidence?.discovery.confirmed ? 'discovered' : 'unobserved' },
    ],
    addresses: { mcp: ready ? data.configuration.publicUrl ?? runtime.url ?? null : null, partner: ready ? data.configuration.imageUrl ?? null : null },
    oauth: { pending: data.oauth.pending, approvedCount: data.oauth.approvedCount, saved: data.oauth.storage?.saved === true, answerDisabled: working || !ready },
    // While the connection is on (starting, ready, stopping, being resumed, or its process still alive) its settings
    // are locked, as on the old page: they apply to the next start.
    settings: { draft, changed, saveDisabled: working || !changed,
      locked: working || ['starting', 'ready', 'stopping'].includes(runtime.state) || runtime.recovery?.pending === true || Boolean(runtime.pid) },
    tools: data.toolPermissions ? { available: data.toolPermissions.available, selected: draft.toolCapabilities } : null,
    install: { shown: !data.client.installed && draft.provider === 'quick', disabled: working || data.client.installing },
    tailscale: draft.provider === 'tailscale' ? data.tailscale ?? null : null,
    start: { disabled: working || running || !draft.consent || changed },
    stop: { disabled: working || !running },
    forget: { shown: data.oauth.storage?.saved === true, disabled: working },
  };
}

/* ---------- ⑧ the four apps on this PC ---------- */

export type LocalApp = 'json' | 'toml' | 'gemini' | 'generic';
/**
 * Four numbered parts: what the app may do (a draft, not saved — only the text changes), the text AWIW wrote for it
 * (the server's, with Claude Desktop's `cwd` left out and Codex's TOML as given), where to put it, start it again.
 */
export function localAppView({ reading, app, fullApp }: { reading: Reading<AiConnections>; app: LocalApp; fullApp: boolean }) {
  const local = reading.data?.local;
  if (!local) return { state: reading.error ? 'unreadable' as const : 'loading' as const, error: reading.error as Failure | null };
  const full = fullApp && Boolean(local.app), setup = full ? local.app! : local;
  let config = setup.config;
  const server = config.mcpServers['awiw-local'];
  if (app === 'json' && server) { const { cwd: _left, ...rest } = server; config = { ...config, mcpServers: { ...config.mcpServers, 'awiw-local': rest } }; }
  return {
    state: 'ready' as const, error: reading.error,
    scope: { value: full ? 'all' : 'look', canChooseAll: Boolean(local.app), count: say(full ? 'localAllTools' : 'localReadTools', { count: setup.toolCount }),
      profile: say(full ? 'localProfileAll' : 'localProfileLook') },
    text: app === 'toml' ? setup.codexToml : JSON.stringify(config, null, 2),
    format: app, register: say(`register-${app}`), where: say(`where-${app}`), confirm: say(`confirm-${app}`),
  };
}
