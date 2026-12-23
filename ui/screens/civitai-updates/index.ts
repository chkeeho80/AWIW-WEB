// The Civitai › Updates screen's entry: the app shell mounts it for #civitai/updates. It needs nothing from the shell.
import { CivitaiUpdates } from './updates.ts';

let screen: CivitaiUpdates | null = null;

export function mount(root: HTMLElement) {
  unmount();
  screen = new CivitaiUpdates();
  root.replaceChildren(screen);
}

export function unmount() {
  screen?.remove();
  screen = null;
}
