// The ComfyUI shell's entry. src/app.js mounts it for every ComfyUI leaf (view.ts LEAVES) and hands over, once, what only
// the app shell owns: the engine states (src/comfy-engine.js), the side menu, the folder window, the asset window, the LoRA
// dial, the loading picture, the canvas place and the page marks.
import type { EngineState, EnvironmentRow } from '../../data/comfy-types.ts';
import type { ChooseFolder } from '../../parts/folder-field/folder-field.ts';
import { ComfyShell } from './shell.ts';
import type { Leaf } from './view.ts';
import type { WorkspaceContext } from '../comfy-workspace/workspace.ts';
import type { ChooseLora } from '../comfy-workspace/windows/templates.ts';
// What other screens hand to the workspace (src/app.js calls these, then opens the leaf they answer).
export { handDraft, handLora, handWorkflow } from '../comfy-workspace/handoff.ts';

export type ComfyContext = {
  toast(text: string, options?: { kind?: 'success' | 'error' | 'info' }): void;
  navigate(category: string, leaf: string): void;
  /** The app's one engine state per environment (src/comfy-engine.js), which the side menu and the make screens read too. */
  engine: {
    state(id: string): EngineState;
    ofEnvironment(row: EnvironmentRow | null): EngineState;
    ofRow(row: EnvironmentRow): EngineState;
    report(id: string, state: EngineState): void;
    reportRuntime(id: string, runtimeState: string): void;
    /** Calls back with the environment id whose state changed; returns the way to stop. */
    watch(watch: (id: string) => void): () => void;
  };
  /** The list was read: the side menu's environment dots and the component settings follow. */
  environmentsChanged(rows: readonly EnvironmentRow[]): void;
  /** The environment on show changed (the side menu's status follows it). */
  environmentSelected(id: string, name: string): void;
  /** The app's one folder window, inside the page. */
  chooseFolder: ChooseFolder;
  /** The app's loading picture (src/workspace-loading.js). */
  loading(label: string): HTMLElement;
  /** The app's asset window (src/image-edit-source-picker.js), shared with Settings: the workspace's From a picture. */
  chooseAsset: WorkspaceContext['chooseAsset'];
  /** The app's LoRA dial (src/composer-lora-picker.js): the new workflow window. */
  chooseLora: ChooseLora;
  /** Puts the canvas stage right after #workspace-content, once (the workspace's iframes live in it). */
  placeCanvas(element: HTMLElement): void;
  /** Marks the page (body class) for the shell rules that make a ComfyUI page fill the window (src/system-v2.css). */
  pageClass(name: string, on: boolean): void;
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
