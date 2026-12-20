// The Civitai › Curate screen's entry. src/app.js mounts it for #civitai/curate and hands over what only the shell owns:
// the page mark that makes a Civitai page fill the window (src/system-v2.css), the start-up report, the toast, and the
// app's ways to other places (settings, making a picture, a library model, a new Civitai search).
import { CivitaiCurate } from './curate.ts';

export type CurateContext = {
  /** Marks the page (body class) for the shell rules that make a Civitai page fill the window (src/system-v2.css). */
  pageClass(name: string, on: boolean): void;
  /** Tells the start-up report that the screen has drawn (src/startup-diagnostics.js workspaceReady). */
  ready(): void;
  toast(text: string, options?: { kind?: string }): void;
  /** Settings › Civitai for a missing key (old K:806). */
  navigate(category: string, leaf?: string): void;
  /** Create › Image with the picture's words (old K:818). */
  openPrompt(draft: { positive: string; negative?: string; source: string }): void;
  /** Assets › Models at this library model (old K:819). */
  openModel(id: string): void;
  /** A new Civitai search for a used model (old K:820-822, Search's openSearch, then the shell goes there). */
  openSearch(q: string): void;
};

let screen: CivitaiCurate | null = null, shown: CurateContext | null = null;

export function mount(root: HTMLElement, context: CurateContext) {
  unmount();
  shown = context;
  context.pageClass('civitai-category-page', true);
  screen = new CivitaiCurate();
  screen.context = context;
  root.replaceChildren(screen);
}

export function unmount() {
  screen?.remove();
  screen = null;
  shown?.pageClass('civitai-category-page', false);
  shown = null;
}
