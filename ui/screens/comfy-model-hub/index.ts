// The model hub's entry: the ComfyUI shell (ui/screens/comfy) mounts it for #comfy/model-hub when an environment is
// selected, and hands over what only the shell knows: the environment on show, the others to switch to, the arrival
// address (?bundle&components&returnTo) and the app's folder window.
import type { EnvironmentRow } from '../../data/comfy-types.ts';
import type { ChooseFolder } from '../../parts/folder-field/folder-field.ts';
import type { ModelHubTarget } from '../../../shared/model-hub-address.js';
import { ComfyModelHub } from './hub.ts';

export type HubContext = {
  environment(): EnvironmentRow | null;
  environments(): readonly EnvironmentRow[];
  /** Shows another environment (the shell mounts the hub again for it). */
  select(id: string): void;
  /** What the address asked for: a model, some of its files, the work screen to go back to. */
  target: ModelHubTarget;
  chooseFolder: ChooseFolder;
  toast(text: string, options?: { kind?: 'success' | 'error' | 'info' }): void;
};

let screen: ComfyModelHub | null = null;

export function mount(root: HTMLElement, context: HubContext) {
  unmount();
  screen = new ComfyModelHub();
  screen.context = context;
  root.replaceChildren(screen);
}

export function unmount() {
  screen?.remove();
  screen = null;
}
