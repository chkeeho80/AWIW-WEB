// The ComfyUI shell's decisions, without document or server: which environment is on show, which page the shell draws
// (loading, an error, the setup page or the leaf) and whether the setup page opens by itself for the built-in installation.
import type { EnvironmentListValue } from '../../data/comfy-environments.ts';
import type { EnvironmentRow } from '../../data/comfy-types.ts';

/** The ComfyUI leaves (src/shell-navigation.js); this shell draws all six since 2026-12-20 (round 5). */
export const LEAVES = ['launcher', 'workspace', 'model-hub', 'console', 'custom-nodes', 'updates'] as const;
export type Leaf = typeof LEAVES[number];

/** The environment on show: the one chosen before while it still exists, else the default for new work, else the first. */
export function pickEnvironment(items: readonly EnvironmentRow[], chosen: string) {
  if (items.some(item => item.id === chosen)) return chosen;
  return (items.find(item => item.defaultForNewWork) ?? items[0])?.id ?? '';
}

/** The key under which the built-in installation opens the setup page by itself once (old src/comfy.js 194-197). */
export function automaticSetupKey(list: EnvironmentListValue) {
  const builtin = list.builtin;
  if (!builtin) return '';
  return builtin.jobId || (builtin.required && builtin.status !== 'unsupported' ? 'awaiting-built-in-job' : '');
}

type Page = 'loading' | 'error' | 'setup' | 'leaf';
/** loading: the list was never read; error: the first read failed; setup: no environment, or the person opened setup. */
export function pageOf(list: EnvironmentListValue, environmentId: string, editing: boolean): Page {
  if (!list.loaded) return 'loading';
  if (list.error && !list.items.length) return 'error';
  return editing || !environmentId ? 'setup' : 'leaf';
}

/** A watched installation job is still going. */
export const jobRunning = (status: string | undefined) => status === 'queued' || status === 'running';

/** The "Continue workflow creation" strip (old src/comfy.js metadataResume): shown when a new workflow waits for this
 *  environment; it may be continued once ComfyUI is connected, or at once when the person went to prepare models or an update. */
export function resumeView(resume: { name: string; destination?: string; environmentId: string | null } | null, environmentId: string, connected: boolean) {
  if (!resume || (resume.environmentId && resume.environmentId !== environmentId)) return null;
  const preparing = resume.destination === 'models' || resume.destination === 'updates', ready = preparing || connected;
  const help = preparing ? 'resumePreparationHelp' : ready ? (resume.name ? 'resumeWorkflowReady' : 'resumeBasicReady') : (resume.name ? 'resumeWorkflowWaiting' : 'resumeBasicWaiting');
  return { title: resume.name, help, ready, action: preparing ? 'returnWorkflow' : 'resumeWorkflow' };
}
