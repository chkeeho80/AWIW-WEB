// The console screen's entry: the ComfyUI shell (ui/screens/comfy) mounts it for #comfy/console when an environment is
// selected, and hands over what only the shell knows.
import type { EnvironmentRow } from '../../data/comfy-types.ts';
import { ComfyConsole } from './console.ts';

export type ConsoleContext = {
  /** The environment on show (its name and Python are shown at the top right). */
  environment(): EnvironmentRow | null;
  toast(text: string, options?: { kind?: 'success' | 'error' | 'info' }): void;
};

let screen: ComfyConsole | null = null;

export function mount(root: HTMLElement, context: ConsoleContext) {
  unmount();
  screen = new ComfyConsole();
  screen.context = context;
  root.replaceChildren(screen);
}

export function unmount() {
  screen?.remove();
  screen = null;
}
