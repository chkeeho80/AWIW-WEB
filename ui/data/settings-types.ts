// What the server sends the settings screen, as read from the running app on 2026-12-19 (GET only).
// Only the fields the screen reads are written down; the server may send more.

export type Expiry = { mode: 'unknown' | 'none' | 'date'; date?: string };
type ToolPermissionChoice = { id: string; label: string; scope?: string; toolCount: number };
type ToolPermissions = { configured: boolean; profile?: string; toolCount?: number; selected: string[]; available: ToolPermissionChoice[]; url?: string };
type ClientInstall = { supported: boolean; installed: boolean; version?: string | null; downloadBytes?: number;
  installing: boolean; progress: { completed?: number; total?: number; percent?: number } | null };
type Evidence = { confirmed: boolean; lastSuccessAt: string | null; toolCount?: number | null };

/** One way an app on this PC is set up (stdio). `app` is the same with every AWIW tool ("all of AWIW"). */
type LocalSetup = { transport: string; profile: string; toolCount: number; baseUrl: string; nodeExecutable: string; entryPoint: string;
  config: { mcpServers: Record<string, { command: string; args: string[]; cwd?: string }> }; codexToml: string };
type OpenAiState = 'stopped' | 'starting' | 'running' | 'ready' | 'stopping' | 'error';
export type AiConnections = {
  local: LocalSetup & { app?: LocalSetup };
  openai: {
    supported: boolean; profile: string; toolCount: number;
    toolPermissions?: ToolPermissions;
    capabilities: { credentialStorageUpdate?: boolean; credentialExpiryUpdate?: boolean; startupUpdate?: boolean; imageGenerationUpdate?: boolean; toolPermissionsUpdate?: boolean };
    client: ClientInstall;
    configuration: { tunnelId: string; autoStart: boolean; allowImageGeneration: boolean; keyExpiryRevision?: string;
      credential: { configured: boolean; storage?: string; expiry?: Expiry } };
    hostEvidence?: { discovery: Evidence; call: Evidence };
    runtime: { state: OpenAiState; pid?: number | null; health?: boolean; localReady?: boolean; ready?: boolean; lastError: unknown; lastExit?: unknown; checkedAt?: string | null;
      controlPlane?: { state: string; code?: string; checkedAt?: string | null; lastSuccessAt?: string | null } };
  };
};

export type RemoteService = 'claude' | 'grok' | 'gemini';
type RemoteStage = 'tunnel' | 'dns' | 'https' | 'ready' | string;
export type RemoteConnection = {
  supported: boolean; profile: string; toolCount: number;
  configuration: { provider: 'quick' | 'tailscale'; rememberApproval: boolean; autoStart: boolean; allowImageGeneration: boolean;
    /** Missing until it has been chosen once. */ toolCapabilities?: string[]; publicUrl?: string | null; imageUrl?: string | null };
  toolPermissions?: ToolPermissions;
  tailscale?: { installed: boolean; loggedIn: boolean; hostname?: string | null; ready: boolean; lastError: { code: string; message: string } | null; setupUrl: string | null };
  client: ClientInstall;
  runtime: { state: string; pid?: number | null; checkedAt?: string | null; url?: string | null; lastError: { code: string; message: string } | null; relayConnected?: boolean; lastExit?: { at: string; reason?: string } | null;
    preparation?: { stage: RemoteStage; failedStage: string | null; tunnelConnectedAt?: string | null; dnsReadyAt?: string | null; httpsReadyAt?: string | null;
      startedAt?: string | null; stageStartedAt?: string | null; deadlineAt?: string | null; elapsedMs?: number | null };
    recovery?: { enabled: boolean; pending: boolean; attempt: number; maxAttempts: number; exhausted: boolean } };
  authentication: string;
  oauth: { pending: { id: string; clientName?: string; createdAt?: string }[]; approvedCount: number; partnerApprovedCount?: number; imageApprovedCount?: number; storage?: { saved: boolean; storage?: string } };
  serviceEvidence?: Partial<Record<RemoteService, { approval?: { confirmed: boolean; pendingCount?: number }; discovery: Evidence; call: Evidence }>>;
  limitations?: { temporaryUrl: boolean; headerAuthRequired: boolean; reauthorizeAfterRestart: boolean };
};

export type CivitaiCheck = { at: string; status: 'verified' | 'invalid-key' | 'reachable' | 'failed' | string; keyPresent: boolean; username?: string };
export type CivitaiSettings = { configured: boolean; source: 'local' | 'environment' | string | null; lastCheck: CivitaiCheck | null;
  mediaEnabled: boolean; preferredDomain: 'civitai.com' | 'civitai.red' };
export type RatingLevel = 'PG' | 'PG13' | 'R' | 'X' | 'XXX';
export type ContentRatings = { configured: boolean; levels: RatingLevel[]; mask: number; revision: number };
export type ResourceProfile = { username: string; hasApiKey: boolean };

export type YoutubeFeature = 'analytics' | 'upload' | 'manage';
export type YoutubeStatus = { configured: boolean; connected: boolean; busy: boolean; credentialSource: 'secure-store' | 'environment' | string | null;
  storage?: string; revoked?: boolean; grantedScopes?: string[]; capabilities?: Partial<Record<'read' | YoutubeFeature, boolean>>; redirectUri?: string;
  expiresAt?: string | null; refreshAvailable?: boolean; reauthorizationRequired: boolean };

export type DownloadRouting = { defaultPath: string; kinds: Record<string, string>; categories: Record<string, string>; hub?: Record<string, string> };
export type DownloadTransfer = { engine: 'auto' | 'builtin' | 'aria2'; thresholdMiB: number; aria2Path: string; connections: number };
export type DownloadSettings = {
  downloadRouting: DownloadRouting; downloadTransfer: DownloadTransfer; showDownloadLocationNotice: boolean;
  downloadDefaultPath: string | null; downloadFallbackPath: string; dataDirectory?: string;
  downloadModelDefaults?: { source: string; registered: boolean; available: boolean; reason: string | null; root: string | null;
    environment?: { id: string; name: string }; groups: Record<string, string>; hub: Record<string, string> };
};
export type ModelSource = { id: string; path: string; name: string; status: string };

export type AppRuntime = { instanceId: string; managed: boolean; canRestart: boolean; canStop?: boolean; state: string; lastError?: unknown;
  updateMaintenance?: boolean; startedAt?: string; activeTasks: { titleEn?: string; titleKo?: string; name?: string; label?: string; type?: string }[];
  activeTaskCount: number; shutdownEffects?: { ownedComfy: { name: string }[]; externalComfyCount: number } };

type UpdateStatus = 'idle' | 'checking' | 'available' | 'current' | 'unsupported' | 'error' | 'preparing' | 'ready' | 'applying' | 'succeeded' | 'rolled-back' | 'failed';
type UpdateOperation = { status: string; phase?: string; version?: string; startedAt?: string;
  progress?: { percent?: number; completed?: number; total?: number } | null; recovery?: { pending?: boolean } };
export type AppUpdates = { current: { version: string; channel: string }; status: UpdateStatus; available: boolean;
  release: { id: string; version: string; name?: string; notes?: string; publishedAt?: string } | null;
  checkedAt: string | null; error: { code: string; message: string } | null; operation: UpdateOperation | null; canApply: boolean; blockers: unknown[];
  runtime?: { activeTaskCount: number; updateMaintenance?: boolean } };

type CleanupTask = { kind: 'find' | 'move' | 'restore' | 'empty' | 'auto' | 'release' | string; progress?: { done: number; total: number } };
export type StorageCleanup = {
  caches: { key: string; labelEn: string; labelKo: string; capBytes: number; files: number; bytes: number }[];
  copies: { key: string; labelEn: string; labelKo: string; files: number; bytes: number }[];
  logs: { key: string; labelEn: string; labelKo: string; files: number; bytes: number }[];
  /** What a work or a download still needs: shown, never cleaned up here. */
  held: { key: string; labelEn: string; labelKo: string; files: number; bytes: number }[];
  keepDays: { logs: number; trash: number; copiesOlderThan: number };
  trash: { batches: { id: string; createdAt: string; deleteAfter: string; reason: string; items: number; bytes: number; unreadable?: true }[]; items: number; bytes: number };
  lastAuto: { at: string; caches: { removedBytes: number }[]; logs: { removedBytes: number }[]; trash?: { deletedBytes: number }; errors: string[] } | null;
  found: { findId: string; at: string; count: number; bytes: number; stores: { key: string; count: number; bytes: number; recent?: number; recentBytes?: number; error?: string }[] } | null;
  lastMove: { moved: number; movedBytes: number; failed: number } | null;
  lastRestore: { restored: number; failed: number } | null;
  failure: { error: string } | null;
  task: CleanupTask | null;
};

export type Locale = 'en' | 'ko';
