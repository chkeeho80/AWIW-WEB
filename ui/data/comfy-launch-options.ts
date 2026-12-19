// Launch options of one ComfyUI environment: presets, what the installation supports, model folders.
// Read when a screen starts watching and on a nudge ("check again"). While the built-in SageAttention is being
// prepared it is read again every 5 s so the attention choices follow it (the old screen re-read it on every 1.2 s poll).
import { appRequest } from '../../shared/app-request.js';
import { createLive, failureOf, isAbort, keyed, type Failure } from './live.ts';
import type { LaunchConfig, LaunchOptions, LaunchPlan } from './comfy-types.ts';

export type LaunchOptionsValue = { options: LaunchOptions | null; error: Failure | null };

export const launcherRoute = (environmentId: string, action: string) =>
  `/api/comfy/environments/${encodeURIComponent(environmentId)}/${action}`;

function sagePreparing(options: LaunchOptions | null) {
  const capabilities = options?.capabilities;
  return capabilities?.dependencyCheck === 'sage-managed-receipt'
    && ['queued', 'running', 'unverified'].includes(capabilities.accelerators?.sage?.status ?? '');
}

export const launchOptionsOf = keyed(environmentId => createLive<LaunchOptionsValue>({
  initial: { options: null, error: null },
  async read(current, signal) {
    try { return { options: await appRequest(launcherRoute(environmentId, 'launch-options'), { signal }), error: null }; }
    catch (error) { if (isAbort(error)) throw error; return { ...current, error: failureOf(error) }; }
  },
  delay: value => sagePreparing(value.options) ? 5000 : null,
}));

/** The server's checked plan for a configuration: the command line and its notes. Runs nothing. */
export const previewLaunch = (environmentId: string, config: LaunchConfig): Promise<LaunchPlan> =>
  appRequest(launcherRoute(environmentId, 'launch-options/preview'), { body: { config } });

type PresetAction =
  | { action: 'select' | 'default' | 'delete'; id: string }
  | { action: 'save'; id?: string; name: string; config: LaunchConfig }
  | { action: 'startWithApp'; value: boolean };

/** Changes presets or "start with AWIW"; the answer is the new launch options, shared with every watcher. */
export async function presetAction(environmentId: string, change: PresetAction): Promise<LaunchOptions> {
  const options: LaunchOptions = await appRequest(launcherRoute(environmentId, 'launch-options/presets'), { body: change });
  launchOptionsOf(environmentId).set({ options, error: null });
  return options;
}

/** Writes a model-paths YAML for a folder; answers with its path. */
export const createModelPathsConfig = (environmentId: string, folder: string): Promise<{ path: string }> =>
  appRequest(launcherRoute(environmentId, 'launch-options/model-paths'), { body: { folder } });

/** Reads the main.py arguments of a .bat/.cmd/.sh file into a configuration. Runs and saves nothing. */
export const importLaunchScript = (environmentId: string, path: string): Promise<LaunchPlan> =>
  appRequest(launcherRoute(environmentId, 'launch-options/import-script'), { body: { path } });
