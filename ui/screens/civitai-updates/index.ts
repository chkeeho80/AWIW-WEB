// The Civitai › Updates screen's entry. src/app.js mounts it for #civitai/updates and hands over what only the shell owns:
// the page mark that makes a Civitai page fill the window (src/system-v2.css) and the start-up report.
import { CivitaiUpdates } from './updates.ts';

export type UpdatesContext = {
  /** Marks the page (body class) for the shell rules that make a Civitai page fill the window (src/system-v2.css). */
  pageClass(name: string, on: boolean): void;
  /** Tells the start-up report that the screen has drawn (src/startup-diagnostics.js workspaceReady). */
  ready(): void;
};

let screen: CivitaiUpdates | null = null, shown: UpdatesContext | null = null;

export function mount(root: HTMLElement, context: UpdatesContext) {
  unmount();
  shown = context;
  context.pageClass('civitai-category-page', true);
  screen = new CivitaiUpdates();
  screen.context = context;
  root.replaceChildren(screen);
}

export function unmount() {
  screen?.remove();
  screen = null;
  shown?.pageClass('civitai-category-page', false);
  shown = null;
}
