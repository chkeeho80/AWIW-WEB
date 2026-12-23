// The Civitai › Curate screen's entry. The app shell mounts it for #civitai/curate and hands over what only the shell owns: the toast and the
// app's ways to other places (settings, making a picture, a library model, a new Civitai search).
import { libraryScreen } from '../../parts/library/screen.ts';
import { CivitaiCurate } from './curate.ts';

export type CurateContext = {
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

export const { mount, unmount } = libraryScreen(CivitaiCurate);
