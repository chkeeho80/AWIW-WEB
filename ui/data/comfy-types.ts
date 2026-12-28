// What the ComfyUI server routes send back, as the server code writes it (backend/comfy-runtime.mjs,
// comfy-runtime-projections.mjs, comfy-managed-install.mjs, comfy-setup-system/inspect). Types only: the
// replies are not checked at run time because server and screens ship together. Fields no screen reads are left out.

export type LaunchConfig = {
  memory: string; manager: string; attention: string; previewMethod: string;
  disableSmartMemory: boolean; outputDirectory: string; modelsDirectory: string;
  extraModelPathsConfigs: string[]; advancedArguments: string;
};

/** A run as `GET …/runtime?view=summary` gives it (comfyRuntimeSummary). Without a run only state/owned/hasError. */
export type RunSummary = {
  id?: string; environmentId?: string; name?: string;
  state: string; owned: boolean; pid?: number | null;
  presetId?: string; presetName?: string;
  startedAt?: string; readyAt?: string; finishedAt?: string;
  exitCode?: number | null; logSequence?: number; hasError: boolean;
};
/** A past run in a list; the full read leaves out `hasError`. */
export type PastRun = Omit<RunSummary, 'hasError'>;
export type RuntimeSummaryReply = { runtime: RunSummary; hasError: boolean; history: PastRun[]; detail: RunDetail };

/** `detail` of `GET …/runtime?view=summary&detail=run` (comfyRunDetail): the current run's settings and errors (tokens masked),
 *  the viewed run's log file path. Start, stop and restart answer with the stored run, which has the same first three. */
export type RunDetail = { config?: LaunchConfig; error?: string; logError?: string; logPath?: string };
export type RuntimeFullReply = { runtime: PastRun & RunDetail; history: PastRun[] };

export type LogEntry = { seq: number; at: string; stream: string; text: string };
/** `GET …/runtime/logs?view=summary` (comfyRuntimeLogPage). Text is redacted; one entry may arrive in pieces. */
export type LogPage = {
  runId: string; entries: LogEntry[]; nextCursor: string | null;
  hasMore: boolean; complete: boolean; retainedTruncated: boolean;
};

export type CapabilityOption = { id: string; available: boolean; flagSupported?: boolean; dependencyReady?: boolean };
type Capabilities = {
  known: boolean; flags: string[]; dependencyCheck?: string;
  memory?: CapabilityOption[]; attention?: CapabilityOption[]; previewMethod?: CapabilityOption[]; manager?: CapabilityOption[];
  accelerators?: { sage?: { status: string; version?: string } };
};
export type ModelPathConfig = {
  path: string; folder?: string; folders?: string[]; categories?: string[];
  exists?: boolean; readable?: boolean; managed?: boolean; completeRootMapping?: boolean;
};
type ModelPaths = { defaultModelsDirectory?: string; automaticConfigs?: ModelPathConfig[]; configs?: ModelPathConfig[] };
type Preset = { id: string; name: string; builtin?: boolean; config: LaunchConfig; updatedAt?: string };
/** `GET …/launch-options`; preset actions answer with the same shape. */
export type LaunchOptions = {
  config: LaunchConfig; presets: Preset[]; selectedPresetId: string; defaultPresetId: string;
  startWithApp: boolean; capabilities: Capabilities; modelPaths: ModelPaths;
};
/** `POST …/launch-options/preview` and `…/import-script`. */
export type LaunchPlan = { config: LaunchConfig; command: string[]; warnings: string[] };

/** One row of `GET /api/comfy/environments` (environmentList). */
export type EnvironmentRow = {
  id: string; name: string; root?: string; url?: string; python?: string; hasToken?: boolean;
  ownership?: string; defaultForNewWork?: boolean; connection?: string; engineState?: string; runtimeState?: string;
  system?: {
    system?: { comfyui_version?: string; python_version?: string; pytorch_version?: string; ram_total?: number; ram_free?: number };
    devices?: { name?: string; vram_total?: number; vram_free?: number }[];
  };
};
/** The app-wide engine state of one environment (shared/comfy-engine.js engineStateOfEnvironment). */
export type EngineState = 'ready' | 'starting' | 'offline' | 'failed' | 'unknown';

export type MigrationReview = { id: string; items: { id: string; name: string; kind: string }[]; warnings: string[] };
export type MigrationResult = {
  status: string; items: unknown[];
  modelPaths?: { status: string; restartRequired?: boolean; error?: string; skipped?: unknown[] };
};

/* ---------- setup (built-in install, registration) ---------- */

export type SetupIssue = { code: string; message: string };
export type SystemInfo = {
  platform: string; osName?: string; arch: string;
  cpu?: { name?: string; cores?: number }; memory?: { totalBytes?: number };
  storage?: { path?: string; freeBytes?: number; totalBytes?: number } | null;
  gpus: { name?: string; vendor?: string; vramBytes?: number; driverVersion?: string }[];
  recommendation: { method: string; accelerator?: string; reason?: string; guideUrl?: string };
  issues: SetupIssue[];
};
export type Inspection = {
  root: string; installationType: string; version?: string;
  python: { path?: string; exists: boolean; candidates?: { path: string; source: string }[] };
  paths: { models?: string; input?: string; output?: string; user?: string; customNodes?: string; extraModelConfigs?: { path: string }[] };
  customNodes?: { total?: number; disabled?: number; packages?: { name: string; disabled?: boolean }[]; truncated?: boolean };
  launch?: { port?: number; flags?: string[]; scripts?: { name: string; path: string; text?: string }[] };
  issues: SetupIssue[];
};
/** The ComfyUI release an installation takes: the official latest stable one, or AWIW's pinned fallback. */
type Release = { selection?: string; tag?: string; reason?: string };
/** What a review or a job says about the release it installs. */
type ReleaseFacts = { release?: Release | null; software?: { comfyTag?: string } | null; compatibility?: { status?: string } | null; comfyVersion?: string };
/** Free space measured for one folder. */
export type Requirements = { target: string; status: string; freeBytes: number | null; profile?: string | null; minimumFreeBytes?: number | null; checkedPath?: string; checkedAt?: string };
type JobStep = { id: string; label?: string; status?: string };
export type ManagedJob = {
  id: string; name?: string; target?: string; root?: string; python?: string; port?: number; profile?: string | null;
  status: string; stage?: string | null; steps?: JobStep[];
  error?: string | { message?: string } | null;
  failure?: { code?: string; nextAction?: string; retryable?: boolean } | null;
  vcRuntime?: { status: string; installed?: boolean; before?: { installedVersion?: string }; after?: { installedVersion?: string } } | null;
  accelerators?: { status: string; version?: string; error?: string | { message?: string } } | null;
  environmentId?: string | null; preparationOnly?: boolean; supersededBy?: string | null;
  output?: string; outputDirectory?: string; requirements?: Requirements;
} & ReleaseFacts;
export type ManagedForm = { target: string; name: string; port: number; profile: string };
export type ManagedInfo = {
  supported: boolean; reason?: string;
  defaults: ManagedForm & { outputDirectory?: string };
  profiles: { id: string; label: string; minimumFreeBytes?: number }[];
  /** Free space measured for the default folder. */
  requirements: Requirements;
  builtin: { status: string; jobId: string | null; environmentId: string | null; accelerators: ManagedJob['accelerators'] };
  jobs: ManagedJob[];
  system?: { gpus?: SystemInfo['gpus'] };
};
export type ManagedReview = {
  reviewId: string; expiresAt: string | number; resumeJobId?: string; steps?: JobStep[];
  target?: string; root?: string; python?: string; outputDirectory?: string; profile?: string | null; requirements?: Requirements;
} & ReleaseFacts;

/* ---------- the environment list (GET /api/comfy/environments) ---------- */

/** `builtin` of the list (comfy-managed-install.mjs preparationStatus): the built-in installation as the shell watches it. */
type BuiltinStatus = { required: boolean; status: string; jobId: string | null; environmentId: string | null };
export type EnvironmentList = { items: EnvironmentRow[]; builtin: BuiltinStatus | null };

/* ---------- the console (backend/comfy-terminal.mjs snapshot / publicSession) ---------- */

type TerminalSessionSummary = {
  id: string; title: string; status: string; cwd?: string; createdAt?: string; currentCommand?: string; restartCount?: number;
  canInput: boolean; canCommand: boolean; canInterrupt: boolean; canEnd: boolean; canRemove: boolean; canRestore: boolean;
};
/** One command as the server recorded it (comfy-terminal-command-records.mjs). The screen never guesses commands from output. */
export type CommandRecord = {
  id: string; command: string; status: string; cwd?: string; output?: string;
  exitCode?: number | null; durationMs?: number; startedAt?: string; outputTruncated?: boolean;
};
/** The selected session in full. `output` is only what follows `after` when `outputIsDelta`. */
export type TerminalSession = TerminalSessionSummary & {
  history: string[]; output: string; outputIsDelta: boolean; outputStart: number; outputEnd: number; retainedFrom: number;
  commandRecordsVersion: number; commands: CommandRecord[]; legacyOutput: string; commandsDropped: number;
};
type SavedCommand = { id: string; name: string; command: string };
export type TerminalReply = {
  sessions: TerminalSessionSummary[]; removedSessions: TerminalSessionSummary[]; session: TerminalSession | null;
  savedCommands: SavedCommand[]; capabilities: { shell: string; transcriptLimit: number };
};

/* ---------- replies the next rounds draw (their fields are written down when a screen reads them) ---------- */

/** GET …/node-pack and its install/update answers (comfy-node-pack.mjs). */
export type NodePackState = Record<string, unknown>;
/** POST …/lora-transfer. */
export type LoraTransfer = Record<string, unknown>;
/** GET /api/comfy/model-hub (backend/comfy-model-hub.mjs): the published bundles, their files and where they are. */
type Translated = { translations?: Record<string, Record<string, string | undefined> | undefined> };
type HubMatch = { match: string; configured?: boolean; path: string; sizeBytes?: number; sha256?: string };
export type HubDestination = { id: string; path: string; label?: string; loaderRoot?: string; configured?: boolean; routingRule?: string };
export type HubVariant = Translated & {
  id: string; label?: string; filename: string; repo?: string; sha256?: string; sizeBytes?: number; sourceUrl?: string; note?: string;
  status?: string; remoteStatus?: string; remoteReason?: string; presetCompatible?: boolean; connectionAvailable?: boolean; candidateCount?: number;
  matches?: HubMatch[]; installedPaths?: (string | { path: string })[]; destinations?: HubDestination[]; destinationId?: string;
  runtimePresence?: { present?: boolean; path?: string };
};
export type HubComponent = Translated & {
  id: string; label?: string; role?: string; required?: boolean; availabilityStatus?: string;
  defaultVariantId?: string; preferredVariantId?: string; variants: HubVariant[];
};
type HubRuntime = {
  ready?: boolean; modelReady?: boolean; runtimeReady?: boolean; status?: string; modelPath?: string;
  environmentName?: string; inSelectedEnvironment?: boolean; selectedEnvironmentName?: string;
};
export type HubBundle = Translated & {
  id: string; name: string; family?: string; role?: string; summary?: string; availabilityStatus?: string; components: HubComponent[];
  sources?: (Translated & { label?: string; author?: string; url?: string })[];
  dependencies?: (string | (Translated & { label?: string; name?: string; message?: string; url?: string }))[];
  runtimeAvailability?: HubRuntime;
};
export type HubInventory = {
  configSource?: string; presetName?: string; folders?: { path: string; label?: string; role?: string }[];
  manualFolders?: (string | { path: string })[]; extraConfigFiles?: (string | { path: string })[]; warnings?: (string | { message: string })[];
};
export type HubJob = {
  id: string; status: string; environmentId?: string; bundleId?: string; title?: string; bytes?: number; totalBytes?: number;
  currentFile?: string | { filename?: string } | null; files?: { componentId: string; sizeBytes?: number; status?: string }[];
  error?: string | { message: string }; warning?: string | { message: string }; hasWarning?: boolean; retryable?: boolean; resumeAvailable?: boolean;
  transfer?: { engine?: string; resumed?: boolean }; loaderConnection?: { status?: string; restartRequired?: boolean };
};
export type ModelHubReply = { bundles: HubBundle[]; inventory?: HubInventory | null; jobs?: HubJob[] };
/** GET /api/comfy/model-hub/jobs. */
export type ModelHubJobs = { jobs?: HubJob[] };
/** POST /api/comfy/model-hub/review: what the reviewed download would do, valid until expiresAt. */
export type HubReviewFile = {
  componentId: string; variantId: string; status: string; filename: string; destination: string; sha256: string; revision: string;
  sizeBytes: number; configured?: boolean; repo?: string; sourceUrl?: string; routingRule?: string; loaderRoot?: string;
};
export type HubReview = { reviewId: string; environmentId: string; bundleId: string; expiresAt: string; downloadSize?: number; files: HubReviewFile[]; warnings?: string[] };
/** GET/POST /api/voice/setup. */
export type VoiceSetup = { setup?: { id?: string; kind?: string; status?: string; message?: string; error?: string; errorCode?: string; settings?: { modelId?: string } } };
/** What the server allows now (comfy-management.mjs liveOperation): a blocker stops applying, sometimes reviewing. */
export type ManagementOperation = {
  runtime?: { state?: string; owned?: boolean; pid?: number } | null;
  blocker?: { kind?: string; code?: string; message?: string } | null;
  canReview?: boolean; canApply?: boolean; canStopForUpdate?: boolean;
};
/** One installed custom node package (comfy-management.mjs inventory). */
export type ManagementNode = {
  id: string; name: string; path: string; disabled?: boolean; linked?: boolean; conflict?: boolean; git?: boolean;
  head?: string; branch?: string; remote?: string; version?: string | null; registryId?: string | null; sourceKind?: string;
  dirty?: boolean; trackedDirty?: boolean; changes?: string[]; trackedChanges?: string[]; untrackedChanges?: string[]; changesTruncated?: boolean;
  dependencies?: string[]; includedNodes?: (string | RegistryIncluded)[]; nodeTypes?: (string | RegistryIncluded)[];
  capabilities?: { canEnable?: boolean; canDisable?: boolean; canRemove?: boolean; canUpdate?: boolean };
};
type RegistryIncluded = { display_name?: string; name?: string; comfy_node_name?: string; id?: string };
/** GET …/node-board (comfy-node-board.mjs): every pack with its nodes, the workflows that use them, and what needs a hand. */
export type BoardNode = { type: string; title: string; in: string[]; out: string[]; old?: boolean; screen?: boolean; flows: string[] };
type NodeVersion = { version?: string; revision?: string; at: string | null };
export type BoardPack = {
  id: string; key: string; name: string; folder: string; about: string; maker: string; version: string; head: string; at: string | null; repository: string;
  source: string; registryId: string; path: string; state: 'on' | 'off' | 'broken' | 'new'; own: string | null; conflict?: boolean; changed: boolean;
  can: { canEnable?: boolean; canDisable?: boolean; canRemove?: boolean; canUpdate?: boolean; canChooseVersion?: boolean } | undefined; nodes: BoardNode[];
  failure?: { kind: string; part?: string; text: string; trace?: string; parts: string[] | null };
  stop?: { flow: string; type: string; text: string; since: string | null }; update?: NodeVersion & { notes: string }; back?: NodeVersion;
};
export type BoardFlow = { id: string; name?: string; feature?: string; at?: string; nodes: [number, number, number, number, string][]; missing: { type: string; hint: string | null }[];
  failed?: { type: string; pack: string | null; text: string; at: number; retry: boolean } };
export type BoardOverlap = { id: string; words: string[]; nodes: { pack: string; type: string }[] };
export type NodeBoard = {
  packs: BoardPack[]; flows: BoardFlow[]; overlaps: BoardOverlap[]; removed: { jobId: string; name: string; at: string }[]; state: string; owned?: boolean;
  found?: { pack: string | null; within: string[]; alone?: boolean; together?: boolean; flow: string | null } | null;
  crash?: { text: string; pack: string | null } | null; checkedAt?: string | null; listedAt?: string | null;
};
/** One press carried through (comfy-node-care.mjs): what is being done now, or how it ended. */
export type NodeCare = { id: string; action: string; step: string; stage?: string; at?: number; names?: string[]; ids?: string[]; flow?: string | null; left?: string[]; round?: number;
  stopping?: boolean; startedAt: string; finishedAt: string | null; results: { name: string; id: string; ok: boolean; error?: string }[]; error: string; started?: boolean };
export type NodeVersions = { via: string; current: string; items: { version: string | null; revision?: string; at: string | null; notes: string }[] };
/** What a dropped workflow lacks, and the packs that bring it in. */
export type WorkflowLook = { missing: string[]; packs: { nodeId?: string; repository?: string; name: string; types: string[] }[]; unknown: string[]; off: string[] };
/** A management job (install, switch, update …) as the jobs list reports it. */
export type ManagementJob = {
  id: string; kind?: string; name: string; status: string; target?: string; backup?: string | null; purgedAt?: string | null;
  startedAt?: string; createdAt?: string; stage?: string; canCancel?: boolean; output?: string; error?: string; errorCode?: string;
  recovery?: string; nodeNames?: string[];
  dependencyCheck?: { status?: string; phase?: string; error?: string } & Record<string, unknown>;
};
export type ManagementReply = {
  root?: string; customNodesPath?: string; nodes?: ManagementNode[]; truncated?: boolean;
  operation?: ManagementOperation; jobs?: ManagementJob[];
} & Record<string, unknown>;
export type ManagementJobs = { jobs?: ManagementJob[]; operation?: ManagementOperation };
/** POST …/review: the reviewed plan, applied by its id within 10 minutes (comfy-management.mjs prepareReview). */
export type ManagementPlan = {
  id: string; kind?: string; name?: string; nodeName?: string; description?: string; target?: string; destination?: string; root?: string;
  version?: string; archiveSha256?: string; archiveBytes?: number; warnings?: string[]; commands?: string[][];
  dependencies?: string[]; dependencyFiles?: { path: string; text: string }[]; runInstallScript?: boolean;
  targets?: { name: string; changed?: string[]; runInstallScript?: boolean; dependencyFiles?: { path: string; text: string }[];
    installedVersion?: string | null; latestVersion?: string | null; installedRevision?: string | null; latestRevision?: string | null }[];
  operation?: ManagementOperation;
};
/** GET …/nodes/:id/changes: a read-only receipt of a node's local source changes. */
export type SourceReceipt = {
  nodeId: string; name?: string; readOnly: boolean; sourceKind?: string; branch?: string; head?: string;
  trackedChanges: string[]; untrackedChanges: string[]; patch: string; patchComplete: boolean; patchTruncated?: boolean; changesTruncated?: boolean;
  patchUnavailableReason?: string; canUpdate?: boolean; blockers: { code: string; message?: string }[];
};
/** Comfy Registry: a search hit, a package with its versions, one version in detail (comfy-manager-operations.mjs registry). */
export type RegistryNode = { id: string; name?: string; description?: string; repository?: string; publisher?: string | { id?: string; name?: string }; downloads?: number;
  latest_version?: { version?: string; createdAt?: string } | null };
/** GET …/recovery-backups. */
export type RecoveryBackups = { measuring?: boolean; removing?: boolean } & Record<string, unknown>;
