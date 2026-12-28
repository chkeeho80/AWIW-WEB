// The custom nodes screen's entry: the ComfyUI shell (ui/screens/comfy) mounts it for #comfy/custom-nodes when an
// environment is selected, and hands over the environment on show, the list and the way to choose another, the app's
// folder window (to bring in a node from a folder), toasts and the way to another ComfyUI page.
import type { EnvironmentRow } from '../../data/comfy-types.ts';
import type { ChooseFolder } from '../../parts/folder-field/folder-field.ts';
import { ComfyNodes } from './nodes.ts';

export type NodesContext = {
  environment(): EnvironmentRow | null;
  /** The environments the top line's picker offers, and the way to show another (the shell mounts the screen again). */
  environments(): readonly EnvironmentRow[];
  select(id: string): void;
  chooseFolder: ChooseFolder;
  toast(text: string, options?: { kind?: 'success' | 'error' | 'info' }): void;
  navigate(category: string, leaf: string): void;
};

let screen: ComfyNodes | null = null;

export function mount(root: HTMLElement, context: NodesContext) {
  unmount();
  screen = new ComfyNodes(); screen.context = context;
  root.replaceChildren(screen);
}

export function unmount() {
  screen?.remove();
  screen = null;
}
