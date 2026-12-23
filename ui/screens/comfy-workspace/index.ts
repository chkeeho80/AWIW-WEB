// The workspace's entry: the ComfyUI shell (ui/screens/comfy) mounts it for #comfy/workspace when an environment is
// selected. The workspace is not drawn in the shell's page but over the canvas stage, which the app shell places once
// beside its page (placeCanvas) and which stays while the page lives; leaving the leaf only hides the stage.
// While the stage shows, the shell folds its page away (ui/screens/app-shell/page.css looks for the stage itself).
import type { EnvironmentRow } from '../../data/comfy-types.ts';
import { workflowResume } from '../../data/comfy-workflow.ts';
import { stage } from './stage.ts';
import { ComfyWorkspace, type WorkspaceContext } from './workspace.ts';

export type WorkspaceLeafContext = Omit<WorkspaceContext, 'environment'> & {
  environment(): EnvironmentRow | null;
  /** Puts the stage into the app shell's canvas place (right after #workspace-content), once. */
  placeCanvas(element: HTMLElement): void;
};

let screen: ComfyWorkspace | null = null;

export function mount(_root: HTMLElement, context: WorkspaceLeafContext) {
  unmount();
  const environment = context.environment();
  if (!environment) return;
  const host = stage.take(context.placeCanvas);
  screen = new ComfyWorkspace();
  screen.context = { environment, toast: context.toast, navigate: context.navigate, chooseAsset: context.chooseAsset, connectionChecked: context.connectionChecked, nodeTools: context.nodeTools };
  host.append(screen);
}

export function unmount() {
  screen?.remove(); screen = null;
  stage.hide();
}

/** The environment was removed in Launcher: its canvas goes, and a new workflow waiting for it (old forget). */
export function forget(environmentId: string) {
  stage.forget(environmentId);
  if (workflowResume.get()?.environmentId === environmentId) workflowResume.set(null);
}
