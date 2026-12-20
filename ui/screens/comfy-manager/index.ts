// The two management screens' entry: the ComfyUI shell (ui/screens/comfy) mounts it for #comfy/custom-nodes and
// #comfy/updates when an environment is selected, and hands over the environment on show (Updates also gets the list
// and the way to choose another), the app's folder window (to bring in a node from a folder), toasts, the way to another
// ComfyUI page and the AWIW node guide.
import type { EnvironmentRow } from '../../data/comfy-types.ts';
import type { ChooseFolder } from '../../parts/folder-field/folder-field.ts';
import { ComfyNodes } from './nodes.ts';
import { ComfyUpdates } from './updates.ts';

export type NodesContext = {
  leaf: 'custom-nodes';
  environment(): EnvironmentRow | null;
  /** The environments the top line's picker offers, and the way to show another (the shell mounts the screen again). */
  environments(): readonly EnvironmentRow[];
  select(id: string): void;
  chooseFolder: ChooseFolder;
  toast(text: string, options?: { kind?: 'success' | 'error' | 'info' }): void;
  navigate(category: string, leaf: string): void;
};
export type UpdatesContext = Omit<NodesContext, 'leaf' | 'chooseFolder'> & { leaf: 'updates' };

let screen: ComfyNodes | ComfyUpdates | null = null;

export function mount(root: HTMLElement, context: NodesContext | UpdatesContext) {
  unmount();
  if (context.leaf === 'updates') { const updates = new ComfyUpdates(); updates.context = context; screen = updates; }
  else { const nodes = new ComfyNodes(); nodes.context = context; screen = nodes; }
  root.replaceChildren(screen);
}

export function unmount() {
  screen?.remove();
  screen = null;
}
