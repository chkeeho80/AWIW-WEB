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

/** One row of `GET /api/comfy/environments`, handed over by the old ComfyUI shell. */
export type EnvironmentRow = {
  id: string; name: string; root?: string; url?: string; python?: string; hasToken?: boolean;
  ownership?: string; defaultForNewWork?: boolean; connection?: string; engineState?: string; runtimeState?: string;
  system?: {
    system?: { comfyui_version?: string; python_version?: string; pytorch_version?: string; ram_total?: number; ram_free?: number };
    devices?: { name?: string; vram_total?: number; vram_free?: number }[];
  };
};
/** The app-wide engine state of one environment (src/comfy-engine.js engineStateOfEnvironment). */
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
