// The launcher's unsaved settings ("draft") compared with what they came from: the selected preset, or the
// configuration of the run AWIW started. Also which choices the installation supports and the model folders in use.
import { launchPresetModes } from '../../../shared/comfy-launch-choices.js';
import type { CapabilityOption, LaunchConfig, LaunchOptions, ModelPathConfig } from '../../data/comfy-types.ts';

export const CHOICE_FIELDS = ['memory', 'attention', 'previewMethod', 'manager'] as const;
export type ChoiceField = typeof CHOICE_FIELDS[number];
type Key = keyof LaunchConfig;

const defaultConfig = (): LaunchConfig => ({ memory: 'automatic', manager: 'disabled', attention: 'automatic', previewMethod: 'default',
  disableSmartMemory: false, outputDirectory: '', modelsDirectory: '', extraModelPathsConfigs: [], advancedArguments: '' });
const KEYS = Object.keys(defaultConfig()) as Key[];
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** A full configuration from a stored one (older presets may miss newer fields). */
export const draftFrom = (config?: Partial<LaunchConfig>): LaunchConfig => ({ ...defaultConfig(), ...structuredClone(config) });
export const selectedPreset = (options: LaunchOptions | null) => options?.presets.find(preset => preset.id === options.selectedPresetId);

/**
 * The fields the draft changes. Against the run AWIW started when there is one (an empty output folder there means
 * "the run's own", not a change), otherwise against the selected preset.
 */
export function changedFields(draft: LaunchConfig, options: LaunchOptions | null, runConfig?: Partial<LaunchConfig>): Key[] {
  if (!options) return [];
  const base = draftFrom(runConfig ?? selectedPreset(options)?.config);
  return KEYS.filter(key => !(runConfig && key === 'outputDirectory' && !draft.outputDirectory) && !same(draft[key], base[key]));
}
/** The draft differs from the selected preset (whatever runs). */
export const unsaved = (draft: LaunchConfig, options: LaunchOptions | null) => changedFields(draft, options).length > 0;
/** "Revert": back to the running configuration, or to the selected preset. Nothing is saved or restarted. */
export const revertedDraft = (options: LaunchOptions | null, runConfig?: Partial<LaunchConfig>) => draftFrom(runConfig ?? selectedPreset(options)?.config);

/** The server's list of choices; without it only the first (default) choice of each is usable. */
export const choicesOf = (field: ChoiceField, options: LaunchOptions | null): CapabilityOption[] =>
  options?.capabilities?.[field] ?? launchPresetModes[field].map((id, index) => ({ id, available: index === 0 }));

/** The built-in SageAttention, prepared by AWIW, rather than the plain command-line option. */
export const managedSage = (options: LaunchOptions | null) => options?.capabilities?.dependencyCheck === 'sage-managed-receipt';

/* ---------- model folders ---------- */

const pathKey = (value: string) => {
  const path = String(value || '').trim().replaceAll('\\', '/').replace(/\/+$/, '');
  return /^(?:[a-z]:|\/\/)/i.test(path) ? path.toLowerCase() : path;
};
export const samePath = (a: string, b: string) => pathKey(a) === pathKey(b);
const folderNames = (entry: ModelPathConfig) => entry.folders?.length ? entry.folders : entry.folder ? [entry.folder] : [];

/** The draft's extra YAML files with what the server knows about each. */
export const linkedConfigs = (draft: LaunchConfig, options: LaunchOptions | null): ModelPathConfig[] =>
  draft.extraModelPathsConfigs.map(path => options?.modelPaths.configs?.find(item => samePath(item.path, path)) ?? { path, folders: [], categories: [] });

export const defaultModelsFolder = (options: LaunchOptions | null, root = '') =>
  options?.modelPaths.defaultModelsDirectory || (root ? `${root.replace(/[\\/]+$/, '')}/models` : '');

/** Every model folder ComfyUI will read: the default one, the installation's own YAML, then the linked ones. */
export function modelFolders(draft: LaunchConfig, options: LaunchOptions | null, root = '') {
  const automatic = options?.modelPaths.automaticConfigs ?? [];
  return [
    { path: defaultModelsFolder(options, root), automatic: true },
    ...automatic.flatMap(entry => folderNames(entry).map(path => ({ path, automatic: true }))),
    ...linkedConfigs(draft, options).flatMap(entry => (folderNames(entry).length ? folderNames(entry) : [entry.path]).map(path => ({ path, automatic: false }))),
  ].filter(row => row.path);
}

/** A folder already fully linked by an existing YAML needs no new one. */
export const linkedFolder = (folder: string, draft: LaunchConfig, options: LaunchOptions | null) =>
  [...(options?.modelPaths.automaticConfigs ?? []), ...linkedConfigs(draft, options)]
    .find(entry => entry.exists !== false && entry.completeRootMapping === true && folderNames(entry).some(path => samePath(path, folder)));
