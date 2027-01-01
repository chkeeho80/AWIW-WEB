// What the settings list and the pages of AWIW itself show, worked out in one place from the server values.
// No document, clock or server here: the drawing reads these results and never weighs a condition again.
import type { Reading } from '../../data/live.ts';
import type { UpdatesValue } from '../../data/app-updates.ts';
import type { WriterMode } from '../../data/home.ts';
import type { ReminiqueSettings } from '../../data/reminique-settings.ts';
import type { NodeReading, NodeUpdates } from '../../data/node-updates.ts';
import type { AiConnections, AppRuntime, AppUpdates, CivitaiSettings, ContentRatings, DownloadSettings, Locale, RatingLevel, RemoteConnection,
  ResourceProfile, StorageCleanup, YoutubeStatus } from '../../data/settings-types.ts';
import type { Phrase } from '../../text/phrase.ts';
import { hrefOf, type ItemId } from './route.ts';

/* ---------- ① the list ---------- */

/** ok: working · off: not set up or switched off · bad: cut off · unread: its state could not be read (decision 12). */
type Tone = 'ok' | 'off' | 'bad' | 'unread';
/** One thing on a line that opens a page: the word it stands as, and its state in words where the word does not say it. */
export type Entry = { id: ItemId; href: string; word: Phrase; tone: Tone; status: Phrase | null };
type LineId = 'language' | 'size' | 'motion' | 'reminique' | 'server' | 'version' | 'storage' | 'far' | 'near' | 'writer' | 'civitai' | 'youtube' | 'downloads';
/** A line: its name, then either words to choose from (changed there) or what is so now (opens a page). `href` is where its name goes. */
export type Line = { id: LineId; name: Phrase; entries: Entry[]; choice: { value: string; options: { id: string; label: Phrase }[] } | null; note: Phrase | null; bad: boolean };
type LinesInput = {
  screen: ReturnType<typeof screenView>;
  ai: Reading<AiConnections>; remote: Reading<RemoteConnection>; civitai: Reading<CivitaiSettings>; youtube: Reading<YoutubeStatus>;
  downloads: Reading<DownloadSettings>; updates: Reading<AppUpdates>; node: Reading<NodeUpdates>; storage: Reading<StorageCleanup>;
  reminique: Reading<ReminiqueSettings>; starShown: boolean; starHere: boolean; writer: Reading<WriterMode>; now: number;
};

const say = (key: string, values?: Phrase['values']): Phrase => values ? { key, values } : { key };
const FAR = ['openai', 'remote', 'grok', 'gemini-web'] as const;
const NEAR = ['json', 'toml', 'gemini', 'generic'] as const;
const WRITERS = ['auto', 'device', 'ask'] as const;
const ENGINES = ['auto', 'builtin', 'aria2'] as const;
const UNREAD: Phrase = { key: 'statusUnread' };

/** A value whose latest read failed says so; one not read yet is quiet dots until it is. */
function from<T>(reading: Reading<T>, state: (data: T) => { tone: Tone; word: Phrase; status?: Phrase }): { tone: Tone; word: Phrase; status: Phrase | null } {
  if (reading.error) return { tone: 'unread', word: UNREAD, status: null };
  return reading.data ? { status: null, ...state(reading.data) } : { tone: 'off', word: say('reading'), status: null };
}
const sum = (items: readonly { bytes: number }[]) => items.reduce((total, item) => total + item.bytes, 0);
/** What the data folder keeps for its own use: previews, logs, working copies and what works still need (the cleanup trash is said beside it). */
const storedBytes = (data: StorageCleanup) => sum([...data.caches, ...data.logs, ...data.copies, ...data.held]);

export function linesOf(input: LinesInput): Line[][] {
  const { screen, updates } = input, node = input.node.data;
  const entry = (id: ItemId, state: { tone: Tone; word: Phrase; status: Phrase | null }): Entry => ({ id, href: hrefOf(id), ...state });
  /** An AI always stands as its name; how it is comes beside it only when something is wrong. */
  const named = <T,>(id: ItemId, reading: Reading<T>, state: (data: T) => [Tone, Phrase]): Entry => {
    const [tone, status] = reading.error ? ['unread' as const, UNREAD] : reading.data ? state(reading.data) : ['off' as const, null];
    return entry(id, { tone, word: say(`name-${id}`), status });
  };
  const line = (id: LineId, entries: Entry[], more: Partial<Line> = {}): Line => ({ id, name: say(`line-${id}`), entries, choice: null, note: null, bad: false, ...more });
  const engine = input.downloads.error ? null : input.downloads.data?.downloadTransfer.engine;
  return [[
    line('language', [], { choice: { value: screen.language.value, options: [{ id: 'ko', label: say('ko') }, { id: 'en', label: say('en') }] } }),
    line('size', [], { choice: { value: screen.scale.value, options: [{ id: 'auto', label: say('scaleAuto') }, ...['100', '125', '150'].map(id => ({ id, label: say('percentOf', { percent: id }) }))] },
      note: screen.scale.notSaved ? say('scaleNotSaved') : screen.scale.now, bad: screen.scale.notSaved }),
    line('motion', [], { choice: { value: screen.motion.value, options: [{ id: 'full', label: say('motionFull') }, { id: 'less', label: say('motionLess') }] }, note: screen.motion.notSaved ? say('motionNotSaved') : null, bad: screen.motion.notSaved }),
    line('reminique', [entry('reminique', from(input.reminique, data => ({ tone: 'ok', word: say(!input.starHere ? 'starNeedsAi' : !input.starShown ? 'starIsHidden' : data.pace === 'manual' ? 'starIsQuiet' : data.quietUntil > input.now ? 'starRests' : 'starSpeaksUp') })))],
      { note: input.reminique.data && !input.reminique.data.enabled ? say('starRemembersNothing') : null }),
    line('server', [entry('home', from(updates, () => ({ tone: 'ok', word: say('serverOn') })))]),
    line('version', [entry('updates', from(updates, data => ({ tone: 'ok', word: say('versionOf', { version: data.current.version }) })))], { note: updates.error || !updates.data ? null
      : updates.data.available ? say('statusUpdateReady', { version: updates.data.release?.version ?? '' }) : updates.data.status === 'error' ? say('statusUpdateUnchecked')
      : node?.supported && node.latest?.security && node.latest.version !== node.failed?.version ? say('statusNodeSecurity', { version: node.latest.version }) : null }),
    line('storage', [entry('storage', from(input.storage, data => ({ tone: 'ok', word: say('bytesOf', { bytes: storedBytes(data) }) })))],
      { note: !input.storage.error && input.storage.data?.trash.batches.length ? say('statusTrash', { bytes: sum(input.storage.data.trash.batches) }) : null }),
  ], [
    line('far', FAR.map(id => id === 'openai' ? named(id, input.ai, ({ openai: { runtime } }) => runtime.ready ? ['ok', say('statusTunnelOn')] : runtime.state === 'error' ? ['bad', say('statusCutOff')] : ['off', say('statusOff')])
      : named(id, input.remote, ({ runtime }) => runtime.state === 'ready' ? ['ok', say('statusAddressReady')] : runtime.state === 'error' ? ['bad', say('statusCutOff')] : ['off', say('statusOff')]))),
    line('near', NEAR.map(id => named(id, input.ai, () => id === 'generic' ? ['off', say('statusCopySetup')] : ['ok', say('statusSetupReady')]))),
    line('writer', [], input.writer.data ? { choice: { value: input.writer.data, options: WRITERS.map(id => ({ id, label: say(`writer-${id}`) })) }, note: say(`writerNote-${input.writer.data}`) } : { note: say(input.writer.error ? 'statusUnread' : 'reading'), bad: Boolean(input.writer.error) }),
  ], [
    line('civitai', [entry('civitai', from(input.civitai, ({ configured, lastCheck }) => !configured ? { tone: 'off', word: say('statusNoKey') }
      : { tone: lastCheck && !['verified', 'reachable'].includes(lastCheck.status) ? 'bad' : 'ok', word: lastCheck?.username ? say('statusName', { name: lastCheck.username }) : say('statusKeySaved') }))]),
    line('youtube', [entry('youtube', from(input.youtube, data => data.connected ? { tone: 'ok', word: say('statusConnected') }
      : data.reauthorizationRequired ? { tone: 'bad', word: say('statusReconnect') } : { tone: 'off', word: say('statusNotConnected') }))]),
    line('downloads', engine ? [] : [entry('downloads', from(input.downloads, () => ({ tone: 'ok', word: say('reading') })))],
      engine ? { choice: { value: engine, options: ENGINES.map(id => ({ id, label: say(`dlEngine-${id}`) })) } } : {}),
  ]];
}

/** Where a line's name goes: its page; a line that only holds choices has none. */
export const lineHref = (line: Line) => line.entries[0]?.href ?? (line.id === 'downloads' ? hrefOf('downloads') : null);
/** The line an open page belongs to. */
export function lineOfItem(open: ItemId): LineId {
  if ((FAR as readonly string[]).includes(open)) return 'far';
  if ((NEAR as readonly string[]).includes(open)) return 'near';
  return ({ home: 'server', updates: 'version' } as Partial<Record<ItemId, LineId>>)[open] ?? open as LineId;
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
    version: updates.data?.current.version ?? null, host, sentence: gone ? 'homeSilent' : 'homeRunning', dataFolder: downloads.data?.dataDirectory ?? null,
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

/** Size and motion stay in each browser (devices differ); only the language is the server's (decision 4'). */
type ScreenInput = {
  scale: { preference: string; scale: number; width: number; height: number; persisted?: boolean };
  locale: Locale; reducedMotion: boolean;
  /** This browser could not keep the motion choice (it still applies now). */
  motionNotSaved: boolean;
};
export function screenView({ scale, locale, reducedMotion, motionNotSaved }: ScreenInput) {
  return {
    scale: { value: ['auto', '100', '125', '150'].includes(scale.preference) ? scale.preference : 'auto',
      now: say('scaleNow', { percent: Math.round(scale.scale * 100), width: scale.width, height: scale.height }), notSaved: scale.persisted === false },
    language: { value: locale },
    motion: { value: reducedMotion ? 'less' : 'full', notSaved: motionNotSaved },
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
    failure: data.failure?.error ?? null,
    caches: data.caches, logs: data.logs, held: data.held, keepDays: data.keepDays,
    lastAuto: data.lastAuto ? { at: data.lastAuto.at, freed: bytesFreed(data.lastAuto), errors: data.lastAuto.errors } : null,
    copies: data.copies.map(store => ({ ...store, found: store.files ? byStore.get(store.key) ?? null : null })),
    found: found ? { at: found.at, count: found.count, bytes: found.bytes } : null,
    find: { disabled: locked }, move: found?.count ? { disabled: locked, count: found.count, bytes: found.bytes } : null,
    batches: batches.map(batch => ({ ...batch, disabled: locked })),
    emptyAll: batches.filter(batch => !batch.unreadable).length > 1 ? { bytes: data.trash.bytes, disabled: locked } : null,
    /** Deleting for good asks first, naming what goes (decision 5: the app's own question, not the browser's). */
    question: !asking ? null : named?.unreadable ? say('emptyUnreadQuestion', { bytes: named.bytes }) : named ? say('emptyBatchQuestion', { count: named.items, bytes: named.bytes })
      : 'all' in asking ? say('emptyAllQuestion', { count: data.trash.items, bytes: sum(batches.filter(batch => !batch.unreadable)) }) : null,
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

/** The Node.js AWIW runs on: what is so now, what went wrong last, and whether it can be looked for or changed. */
const NODE_ERRORS = ['node_site_failed', 'node_trial_failed', 'runtime_busy'];
export function nodeView({ value }: { value: NodeReading }) {
  const { data } = value, latest = data?.latest ?? null, moving = Boolean(value.awaiting) || data?.status === 'preparing' || data?.status === 'restarting';
  const looking = data?.status === 'checking', phase = data?.progress?.phase, total = data?.progress?.total ?? -1, problem = value.error ?? data?.error ?? null;
  const status = !data ? say(value.error ? 'nodeUnread' : 'reading') : moving ? data.status === 'preparing' ? say(phase === 'downloading' ? 'nodeDownloading' : phase === 'trying' ? 'nodeTrying' : 'nodeChecking') : say('nodeRestarting')
    : !data.supported ? say('nodeUnsupported') : looking ? say('nodeLooking') : latest ? say(latest.security ? 'nodeSecurity' : 'nodeNewer') : value.changed ? say('nodeChanged') : data.checkedAt ? say('nodeNewest') : null;
  return {
    current: data?.current ?? null, next: !data?.supported ? null : value.awaiting?.version ?? latest?.version ?? null, status,
    percent: moving && phase === 'downloading' && total > 0 ? Math.floor(data!.progress!.received / total * 100) : null,
    problem: moving || !data?.supported ? null : problem ? say(NODE_ERRORS.includes(problem.code ?? '') ? `nodeError-${problem.code}` : 'nodeError')
      : data.failed ? say('nodeFailed', { version: data.failed.version }) : null,
    look: Boolean(data?.supported) && !moving ? { disabled: looking } : null,
    apply: data?.supported && latest && !moving ? { disabled: looking || !data.canApply } : null,
    busy: Boolean(latest && data?.supported && !moving && data.activeTaskCount),
  };
}

/* ---------- Reminique ---------- */

export function reminiqueView({ reading: { data, error }, shown, here, busy }: { reading: Reading<ReminiqueSettings>; shown: boolean; here: boolean; busy: boolean }) {
  return {
    shown, here, disabled: busy, status: say(error ? 'starUnread' : 'reading'),
    data: data && !error ? { speaks: data.pace !== 'manual', enabled: data.enabled, dreaming: data.dreaming, sharing: data.sharing.enabled,
      recording: data.recording, gap: data.recording && data.records.waits ? data.records.missing : 0,
      remembersNote: say(!data.recording ? 'starNoRecords' : 'starRemembersNote') } : null,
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
