// The workspace's entry: the ComfyUI shell (ui/screens/comfy) mounts it for #comfy/workspace when an environment is
// selected. The workspace is not drawn in the shell's page but over the canvas stage, which the app shell places once
// beside its page (placeCanvas) and which stays while the page lives; leaving the leaf only hides the stage.
import type { EnvironmentRow } from '../../data/comfy-types.ts';
import { workflowResume } from '../../data/comfy-workflow.ts';
import { stage } from './stage.ts';
import { ComfyWorkspace, type WorkspaceContext } from './workspace.ts';

export type WorkspaceLeafContext = Omit<WorkspaceContext, 'environment'> & {
  environment(): EnvironmentRow | null;
  /** Puts the stage into the app shell's canvas place (right after #workspace-content), once. */
  placeCanvas(element: HTMLElement): void;
  /** body marks for the shell rules (src/system-v2.css): comfy-native-page folds the page away while the stage shows. */
  pageClass(name: string, on: boolean): void;
};

let screen: ComfyWorkspace | null = null, marked: WorkspaceLeafContext | null = null;

export function mount(_root: HTMLElement, context: WorkspaceLeafContext) {
  unmount();
  const environment = context.environment();
  if (!environment) return;
  const host = stage.take(context.placeCanvas);
  marked = context; context.pageClass('comfy-native-page', true);
  screen = new ComfyWorkspace();
  screen.context = { environment, toast: context.toast, navigate: context.navigate, chooseAsset: context.chooseAsset, chooseLora: context.chooseLora, connectionChecked: context.connectionChecked, nodeTools: context.nodeTools };
  host.append(screen);
}

export function unmount() {
  screen?.remove(); screen = null;
  stage.hide();
  marked?.pageClass('comfy-native-page', false); marked = null;
}

/** The environment was removed in Launcher: its canvas goes, and a new workflow waiting for it (old forget). */
export function forget(environmentId: string) {
  stage.forget(environmentId);
  if (workflowResume.get()?.environmentId === environmentId) workflowResume.set(null);
}
