// The Civitai › Search screen's entry. src/app.js mounts it for #civitai/search (and any Civitai leaf no other screen takes)
// and hands over what only the shell owns: the page mark that makes a Civitai page fill the window (src/system-v2.css),
// the start-up report, and the app's ways to other places (making a picture, a library model, the folder window).
// Other screens send a search here with openSearch(q) (the assets model dial's "Find on Civitai", Curate's used models).
import type { ChooseFolder } from '../../parts/folder-field/folder-field.ts';
import { CivitaiSearch, memory } from './search.ts';

export type SearchContext = {
  /** Marks the page (body class) for the shell rules that make a Civitai page fill the window (src/system-v2.css). */
  pageClass(name: string, on: boolean): void;
  /** Tells the start-up report that the screen has drawn (src/startup-diagnostics.js workspaceReady). */
  ready(): void;
  toast(text: string, options?: { kind?: string }): void;
  navigate(category: string, leaf?: string): void;
  /** Create › Image with these words (the trigger words). */
  openPrompt(draft: { positive: string; source?: string; sourceReference?: { type: string; id: string } }): void;
  /** Assets › Models at this library model. */
  openModel(id: string): void;
  /** The app's one folder window. */
  chooseFolder: ChooseFolder;
};

let screen: CivitaiSearch | null = null, shown: SearchContext | null = null;

export function mount(root: HTMLElement, context: SearchContext) {
  unmount();
  shown = context;
  context.pageClass('civitai-category-page', true);
  screen = new CivitaiSearch();
  screen.context = context;
  root.replaceChildren(screen);
}

export function unmount() {
  screen?.remove();
  screen = null;
  shown?.pageClass('civitai-category-page', false);
  shown = null;
}

/** Searches these words when the screen opens next: type, creator and base model are cleared (the caller then navigates). */
export function openSearch(q: string) {
  Object.assign(memory, { q, type: '', creator: '', baseModel: '', detail: false, started: true, pendingSearch: true });
}
