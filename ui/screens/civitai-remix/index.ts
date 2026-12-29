// The Civitai › Remix screen's entry: the app shell mounts it for #civitai/remix.
import { libraryScreen } from '../../parts/library/screen.ts';
import { CivitaiRemix } from './remix.ts';

export const { mount, unmount } = libraryScreen(CivitaiRemix);
