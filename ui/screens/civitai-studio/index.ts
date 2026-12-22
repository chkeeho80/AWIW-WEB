// The Civitai › Studio screen's entry. src/app.js mounts it for #civitai/studio and hands over what only the shell owns:
// the page mark that makes a Civitai page fill the window (src/system-v2.css), the start-up report, the toast, the way to
// a library picture, and the app's one asset chooser.
import { CivitaiStudio, type StudioPayload } from './studio.ts';

/** What the app's asset chooser is asked for (the same entry Settings and ComfyUI use, only the kind differs). */
export type StudioAssetRequest = {
  mediaType: 'image' | 'video';
  /** The chooser's words for this use (its title, the "use this" button, the line under the title). */
  words(key: string): string | undefined;
  /** Called with the chosen asset; true closes the chooser, false or null keeps it open. */
  use(chosen: { assetId?: string }): Promise<boolean | null>;
};

export type StudioContext = {
  /** Marks the page (body class) for the shell rules that make a Civitai page fill the window (src/system-v2.css). */
  pageClass(name: string, on: boolean): void;
  /** Tells the start-up report that the screen has drawn (src/startup-diagnostics.js workspaceReady). */
  ready(): void;
  toast(text: string, options?: { kind?: string }): void;
  /** Assets › Images at one picture, or the images page when no id (old A:170 openGallery). */
  openGallery(id?: string): void;
  /** The app's asset chooser window (old T:283-289 sourcePicker / videoPicker). */
  chooseAsset(request: StudioAssetRequest): Promise<unknown>;
};

// Made on the first visit and kept while the page lives: an open letter or bundle is still open after a look at another screen
// (old src/civitai-studio.js kept its state the same way). Leaving takes it off the page; it stops its watching by itself.
let screen: CivitaiStudio | null = null, shown: StudioContext | null = null, waiting: StudioPayload | null = null;

/** Pictures handed over from another screen (old studio.open, A:122): the screen takes them now, or when it is next mounted
 *  (src/app.js opens #civitai/studio right after). */
export function openStudio(payload: StudioPayload) {
  if (screen && shown) void screen.take(payload); else waiting = payload;
}

export function mount(root: HTMLElement, context: StudioContext) {
  unmount();
  shown = context;
  context.pageClass('civitai-category-page', true);
  screen ??= new CivitaiStudio();
  screen.context = context;
  root.replaceChildren(screen);
  if (waiting) { void screen.take(waiting); waiting = null; }
}

export function unmount() {
  screen?.remove();
  shown?.pageClass('civitai-category-page', false);
  shown = null;
}
