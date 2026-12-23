// The ComfyUI shell's entry. The app shell mounts it for every ComfyUI leaf (view.ts LEAVES) and hands over, once, what only
// the app shell owns: the engine states (shared/comfy-engine.js), the folder window, the asset window and the
// canvas place.
import type { EngineState, EnvironmentRow } from '../../data/comfy-types.ts';
import type { ChooseFolder } from '../../parts/folder-field/folder-field.ts';
import { ComfyShell } from './shell.ts';
import type { Leaf } from './view.ts';
import type { WorkspaceContext } from '../comfy-workspace/workspace.ts';
// What other screens hand to the workspace (the app shell calls these, then opens the leaf they answer).
export { handDraft, handLora, handWorkflow } from '../comfy-workspace/handoff.ts';

export type ComfyContext = {
  toast(text: string, options?: { kind?: 'success' | 'error' | 'info' }): void;
  navigate(category: string, leaf: string): void;
  /** The app's one engine state per environment (shared/comfy-engine.js), which the side menu and the make screens read too. */
  engine: {
    state(id: string): EngineState;
    ofEnvironment(row: EnvironmentRow | null): EngineState;
    ofRow(row: EnvironmentRow): EngineState;
    report(id: string, state: EngineState): void;
    reportRuntime(id: string, runtimeState: string): void;
    /** Calls back with the environment id whose state changed; returns the way to stop. */
    watch(watch: (id: string) => void): () => void;
  };
  /** The app's one folder window, inside the page. */
  chooseFolder: ChooseFolder;
  /** The app's asset window (ui/screens/app-shell/asset-window.ts), shared with Settings: the workspace's From a picture. */
  chooseAsset: WorkspaceContext['chooseAsset'];
  /** Puts the canvas stage right after #workspace-content, once (the workspace's iframes live in it). */
  placeCanvas(element: HTMLElement): void;
};

let screen: ComfyShell | null = null;

export function mount(root: HTMLElement, context: ComfyContext, leaf: Leaf, params: URLSearchParams) {
  unmount();
  screen = new ComfyShell();
  screen.context = context;
  screen.leaf = leaf;
  screen.params = params;
  root.replaceChildren(screen);
}

export function unmount() {
  screen?.remove();
  screen = null;
}
