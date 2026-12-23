// The Civitai › Search screen's entry. The app shell mounts it for #civitai/search
// and hands over what only the shell owns: the toast and the app's ways to other places (making a picture, a library model, the folder window).
// Other screens send a search here with openSearch(q) (the assets model dial's "Find on Civitai", Curate's used models).
import type { ChooseFolder } from '../../parts/folder-field/folder-field.ts';
import { libraryScreen } from '../../parts/library/screen.ts';
import { CivitaiSearch, memory } from './search.ts';

export type SearchContext = {
  toast(text: string, options?: { kind?: string }): void;
  navigate(category: string, leaf?: string): void;
  /** Create › Image with these words (the trigger words). */
  openPrompt(draft: { positive: string; source?: string; sourceReference?: { type: string; id: string } }): void;
  /** Assets › Models at this library model. */
  openModel(id: string): void;
  /** The app's one folder window. */
  chooseFolder: ChooseFolder;
};

export const { mount, unmount } = libraryScreen(CivitaiSearch);

/** Searches these words when the screen opens next: type, creator and base model are cleared (the caller then navigates). */
export function openSearch(q: string) {
  Object.assign(memory, { q, type: '', creator: '', baseModel: '', detail: false, started: true, pendingSearch: true });
}
