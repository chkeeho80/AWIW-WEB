// What the settings globe and the pages of AWIW itself show, worked out in one place from the server values.
// No document, clock or server here: the drawing reads these results and never weighs a condition again.
import type { Failure, Reading } from '../../data/live.ts';
import type { UpdatesValue } from '../../data/app-updates.ts';
import type { AiConnections, AppRuntime, AppUpdates, CivitaiSettings, ContentRatings, DownloadSettings, Locale, RatingLevel, RemoteConnection,
  ResourceProfile, StorageCleanup, YoutubeStatus } from '../../data/settings-types.ts';
import type { Phrase } from '../../text/phrase.ts';
import { ITEM_IDS, hrefOf, type ItemId } from './route.ts';

/* ---------- ① the globe ---------- */

/** ok: working · off: not set up or switched off · bad: cut off · unread: its state could not be read (decision 12). */
type Tone = 'ok' | 'off' | 'bad' | 'unread';
/** 0 AWIW itself · 1 AIs that call AWIW · 2 where AWIW goes. */
type Group = 0 | 1 | 2;
export type GlobeItem = { id: ItemId; group: Group; near: boolean; name: Phrase; status: Phrase | null; href: string; tone: Tone };
type GlobeInput = {
  ai: Reading<AiConnections>; remote: Reading<RemoteConnection>; civitai: Reading<CivitaiSettings>; youtube: Reading<YoutubeStatus>;
  downloads: Reading<DownloadSettings>; updates: Reading<AppUpdates>;
  locale: Locale;
  /** The city of this PC's time zone ('' when unknown). */
  city: string;
};

const GROUPS: Record<ItemId, Group> = { home: 0, screen: 0, storage: 0, updates: 0, openai: 1, remote: 1, grok: 1, 'gemini-web': 1, json: 1, toml: 1,
  gemini: 1, generic: 1, civitai: 2, youtube: 2, downloads: 2 };
const NEAR = new Set<ItemId>(['home', 'screen', 'storage', 'updates', 'json', 'toml', 'gemini', 'generic']);
const say = (key: string, values?: Phrase['values']): Phrase => values ? { key, values } : { key };
type State = [Tone, Phrase | null];

/** A value whose latest read failed says so; one not read yet says nothing until it is. */
function from<T>(reading: Reading<T>, state: (data: T) => State): State {
  if (reading.error) return ['unread', say('statusUnread')];
  return reading.data ? state(reading.data) : ['off', null];
}

function stateOf(id: ItemId, input: GlobeInput): State {
  switch (id) {
    case 'home': return ['ok', say(input.city ? 'statusHomeNear' : 'statusHome', { version: input.updates.data?.current.version ?? '', city: input.city })];
    case 'screen': return ['ok', say('statusLanguage', { language: input.locale === 'ko' ? '한국어' : 'English' })];
    case 'storage': return ['ok', say('statusStorage')];
    case 'updates': return from(input.updates, data => data.available ? ['ok', say('statusUpdateReady')]
      : data.status === 'error' ? ['off', say('statusUpdateUnchecked')] : ['ok', say('statusUpToDate')]);
    case 'openai': return from(input.ai, data => data.openai.runtime.ready ? ['ok', say('statusTunnelOn')]
      : data.openai.runtime.state === 'error' ? ['bad', say('statusCutOff')] : ['off', say('statusOff')]);
    case 'remote': case 'grok': case 'gemini-web': return from(input.remote, data => data.runtime.state === 'ready' ? ['ok', say('statusAddressReady')]
      : data.runtime.state === 'error' ? ['bad', say('statusCutOff')] : ['off', say('statusOff')]);
    case 'json': case 'toml': case 'gemini': return from(input.ai, () => ['ok', say('statusSetupReady')]);
    case 'generic': return from(input.ai, () => ['off', say('statusCopySetup')]);
    case 'civitai': return from(input.civitai, data => !data.configured ? ['off', say('statusNoKey')]
      : [data.lastCheck && data.lastCheck.status !== 'verified' ? 'bad' : 'ok', data.lastCheck?.username ? say('statusName', { name: data.lastCheck.username }) : say('statusKeySaved')]);
    case 'youtube': return from(input.youtube, data => data.connected ? ['ok', say('statusConnected')]
      : data.reauthorizationRequired ? ['bad', say('statusReconnect')] : ['off', say('statusNotConnected')]);
    case 'downloads': return from(input.downloads, data => ['ok', say(`statusEngine-${data.downloadTransfer.engine}`)]);
  }
}

export function globeView(input: GlobeInput) {
  const items: GlobeItem[] = ITEM_IDS.map(id => {
    const [tone, status] = stateOf(id, input);
    return { id, group: GROUPS[id], near: NEAR.has(id), name: say(`item-${id}`), status, href: hrefOf(id), tone };
  });
  const cut = items.filter(item => item.tone === 'bad').length;
  const legend = ([0, 1, 2] as Group[]).map(group => ({ group: group as Group | 'cut', count: items.filter(item => item.group === group && item.tone !== 'bad').length }));
  return { items, legend: cut ? [...legend, { group: 'cut' as const, count: cut }] : legend };
}

/** The head of an AI page (⑥⑦⑧): its group, its name, near or across the network, and how it is. */
export function pageHead(items: readonly GlobeItem[], open: ItemId) {
  const item = items.find(row => row.id === open)!;
  return { group: item.group, name: item.name, say: say(item.near ? 'headNear' : 'headFar'), status: item.status, tone: item.tone };
}

/* ---------- ② This AWIW ---------- */

/** What the server-control part is doing: reading, a request on its way, waiting for a restart or stop, or how it ended. */
export type ServerPhase = 'loading' | 'submitting' | 'restarting' | 'stopping' | 'running' | 'stopped' | 'offline' | 'restart-timeout' | 'stop-timeout' | 'error';
type HomeInput = { updates: Reading<AppUpdates>; downloads: Reading<DownloadSettings>; runtime: AppRuntime | null; phase: ServerPhase; asking: boolean; host: string };

export function homeView({ updates, downloads, runtime, phase, asking, host }: HomeInput) {
  const tasks = runtime ? Math.max(runtime.activeTasks.length, runtime.activeTaskCount) : 0;
  const gone = phase === 'offline' || phase === 'stopped';
  const working = ['loading', 'submitting', 'restarting', 'stopping'].includes(phase);
  const controllable = phase === 'running' && runtime?.state === 'running' && tasks === 0;
  const restartable = runtime?.managed === true && runtime.canRestart === true;
  const state = phase !== 'running' ? phase : runtime?.state === 'restarting' ? 'restarting' : runtime?.state === 'stopping' ? 'stopping'
    : runtime?.state === 'running' ? 'running' : 'shutting-down';
  return {
    version: updates.data?.current.version ?? null, host, dataFolder: downloads.data?.dataDirectory ?? null,
    server: { state: say(`server-${state}`), tone: (state === 'running' ? 'ok' : gone ? 'bad' : 'off') as Tone, busy: working },
    refresh: { disabled: working && phase !== 'loading' },
    restart: { shown: restartable, disabled: !controllable || asking },
    stop: { disabled: !controllable || runtime?.canStop === false || asking },
    notes: [
      ...(tasks && !gone ? [say('serverWaitForTasks')] : []),
      ...(runtime && !restartable && !gone ? [say('serverRestartNeedsLauncher')] : []),
      ...(gone ? [say('serverStartAgain')] : []),
      say(restartable ? 'serverSaveFirstRestart' : 'serverSaveFirst'),
    ],
    taskNames: runtime?.activeTasks ?? [],
    /** "Stop the local server?" with the ComfyUI processes that stop with it. */
    question: asking ? { ownedComfy: (runtime?.shutdownEffects?.ownedComfy ?? []).map(item => item.name) } : null,
  };
}

/* ---------- ③ Screen ---------- */

/** Size, motion and panel widths stay in each browser (devices differ); only the language is the server's (decision 4'). */
type ScreenInput = {
  scale: { preference: string; scale: number; width: number; height: number; persisted?: boolean };
  locale: Locale; reducedMotion: boolean;
  /** The language could not be saved on the server; it changed on this screen only. */
  languageFailure: Failure | null;
  panels: '' | 'reset' | 'reset-now-only';
};
export function screenView({ scale, locale, reducedMotion, languageFailure, panels }: ScreenInput) {
  return {
    scale: { value: ['auto', '100', '125', '150'].includes(scale.preference) ? scale.preference : 'auto',
      now: say('scaleNow', { percent: Math.round(scale.scale * 100), width: scale.width, height: scale.height }), notSaved: scale.persisted === false },
    language: { value: locale, failure: languageFailure ? say('languageNotSaved') : null },
    motion: { value: reducedMotion ? 'less' : 'full' },
    panels: panels ? say(panels === 'reset' ? 'panelsReset' : 'panelsResetNowOnly') : null,
  };
}

/* ---------- ④ Storage ---------- */

type StorageInput = { reading: Reading<StorageCleanup>; busy: string; asking: { batchId: string } | { all: true } | null };
const bytesFreed = (auto: NonNullable<StorageCleanup['lastAuto']>) =>
  auto.caches.reduce((total, item) => total + item.removedBytes, 0) + auto.logs.reduce((total, item) => total + item.removedBytes, 0) + (auto.trash?.deletedBytes ?? 0);

export function storageView({ reading, busy, asking }: StorageInput) {
  const data = reading.data;
  if (!data) return { state: reading.error ? 'unreadable' as const : 'measuring' as const, error: reading.error };
  const locked = Boolean(busy || data.task), found = data.found, byStore = new Map((found?.stores ?? []).map(item => [item.key, item]));
  const batches = data.trash.batches;
  const named = asking && 'batchId' in asking ? batches.find(batch => batch.id === asking.batchId) : null;
  return {
    state: 'ready' as const, error: reading.error,
    task: data.task ? say(`task-${data.task.kind}`, data.task.progress ? { done: data.task.progress.done, total: data.task.progress.total } : undefined) : null,
    failure: data.failure?.message ?? null,
    caches: data.caches, logs: data.logs, keepDays: data.keepDays,
    lastAuto: data.lastAuto ? { at: data.lastAuto.at, freed: bytesFreed(data.lastAuto), errors: data.lastAuto.errors } : null,
    copies: data.copies.map(store => ({ ...store, found: store.files ? byStore.get(store.key) ?? null : null })),
    found: found ? { at: found.at, count: found.count, bytes: found.bytes } : null,
    find: { disabled: locked }, move: found?.count ? { disabled: locked, count: found.count, bytes: found.bytes } : null,
    batches: batches.map(batch => ({ ...batch, disabled: locked })),
    emptyAll: batches.length > 1 ? { bytes: data.trash.bytes, disabled: locked } : null,
    /** Deleting for good asks first, naming what goes (decision 5: the app's own question, not the browser's). */
    question: !asking ? null : named ? say('emptyBatchQuestion', { count: named.items, bytes: named.bytes })
      : 'all' in asking ? say('emptyAllQuestion', { count: data.trash.items, bytes: data.trash.bytes }) : null,
  };
}

/* ---------- ⑤ New version ---------- */

const STAGES: [string, string[]][] = [['stageDownload', ['download', 'downloading', 'preparing', 'checking-source']],
  ['stageVerify', ['verify', 'verifying', 'validating-archive', 'dependencies', 'preparing-dependencies']], ['stageStartupCheck', ['checking-startup']],
  ['stageApply', ['applying', 'replacing']], ['stageRestart', ['restarting', 'starting', 'health']], ['stageRestore', ['restoring']]];
const ACTIVE = ['preparing', 'ready', 'applying'];

export function updatesView({ value, checkOnStart }: { value: UpdatesValue; checkOnStart: boolean }) {
  const data = value.data, operation = data?.operation ?? null, status = data?.status ?? 'idle';
  const running = ACTIVE.includes(status) || status === 'checking' || value.checking;
  const label = value.reconnectUntil && !ACTIVE.includes(status) ? 'reconnecting' : !data ? value.error ? 'unread' : 'reading' : value.checking ? 'checking' : status;
  const progress = operation?.progress, raw = progress?.percent ?? (progress?.total ? (progress.completed ?? 0) / progress.total * 100 : null);
  const failed = ['failed', 'rolled-back'].includes(operation?.status ?? ''), succeeded = operation?.status === 'succeeded';
  const current = succeeded ? operation?.recovery?.pending ? 5 : 6 : STAGES.findIndex(([, phases]) => phases.includes(operation?.phase ?? ''));
  const canApply = Boolean(data?.available && data.release && data.canApply && !running && !value.error && !value.reconnectUntil && (data.runtime?.activeTaskCount ?? 0) === 0);
  return {
    version: data?.current.version ?? null, channel: data?.current.channel ?? null,
    status: say(`update-${label}`), reason: data?.status === 'error' ? data.error?.message ?? null : null,
    error: value.error ? value.recoveryExpired ? say('updateRecoveryExpired') : value.error.message : null,
    release: data?.available ? data.release : null,
    check: { shown: !running && !value.reconnectUntil, disabled: running },
    apply: data?.available ? { disabled: !canApply, blockedByTasks: (data.runtime?.activeTaskCount ?? 0) > 0 } : null,
    reread: Boolean(value.reconnectUntil || running || value.recoveryExpired),
    reload: status === 'succeeded',
    stages: operation && (running || succeeded || failed) ? STAGES.map(([label], index) => ({ label,
      status: index < current ? 'complete' : index === current ? failed ? 'failed' : 'running' : 'waiting' })) : null,
    percent: raw === null || raw === undefined ? null : Math.min(100, Math.max(0, raw)),
    outcome: operation && ['succeeded', 'rolled-back', 'failed'].includes(operation.status)
      ? { version: operation.version ?? null, startedAt: operation.startedAt ?? null, result: say(succeeded && operation.recovery?.pending ? 'outcomeReconnect' : `outcome-${operation.status}`) } : null,
    checkOnStart,
  };
}

/* ---------- ⑨ Civitai ---------- */

const LEVELS: RatingLevel[] = ['PG', 'PG13', 'R', 'X', 'XXX'];
type CivitaiInput = { settings: Reading<CivitaiSettings>; ratings: Reading<ContentRatings>; profile: Reading<ResourceProfile>; busy: string };

export function civitaiView({ settings, ratings, profile, busy }: CivitaiInput) {
  const data = settings.data, check = data?.lastCheck;
  const sentence = !data ? say(settings.error ? 'civitaiUnread' : 'civitaiReading')
    : !data.configured ? say('civitaiNoKey')
    : say(`civitaiKey-${data.source === 'environment' ? 'environment' : 'local'}-${check ? check.status === 'verified' ? 'verified' : check.status === 'invalid-key' ? 'invalid' : check.status === 'reachable' ? 'reachable' : 'failed' : 'unchecked'}`,
      check ? { at: check.at, name: check.username ?? '' } : undefined);
  const on = ratings.data?.levels ?? [];
  return {
    sentence, settingsError: Boolean(settings.error && !data),
    key: { saved: Boolean(data?.configured && data.source !== 'environment'), disabled: Boolean(busy) || !data },
    levels: ratings.data ? LEVELS.map(level => ({ id: level, on: on.includes(level), locked: on.length === 1 && on.includes(level), disabled: Boolean(busy) })) : null,
    all: ratings.data ? { on: on.length === LEVELS.length, disabled: Boolean(busy) || on.length === LEVELS.length } : null,
    domain: data?.preferredDomain ?? null, media: data ? data.mediaEnabled : null,
    name: profile.data?.username ?? null,
    /** Ratings or name could not be read: one sentence and "try again" reads both. */
    extrasError: Boolean(ratings.error || profile.error),
  };
}
