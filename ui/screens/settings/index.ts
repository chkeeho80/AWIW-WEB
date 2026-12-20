// The settings screen's entry. The old shell (src/utility-workspaces.js) will mount it for #settings/* and, while it
// stays on settings, call show() for another leaf or query instead of mounting again: the globe is made once.
// What only the shell knows comes in the context.
import { Settings } from './settings.ts';
import type { ChooseFolder } from '../../parts/folder-field/folder-field.ts';

/** The size of text and buttons, the motion and the panel widths stay in each browser (devices differ — decision 4'):
 *  the shell owns them (src/ui-scale.js, src/motion.js, src/panel-size-preferences.js) and hands over these. */
type ScreenPreferences = {
  /** The size now; a change is announced on window as `awiw:uiscalechange`. */
  scale(): { preference: string; scale: number; width: number; height: number; persisted?: boolean };
  setScale(preference: string): void;
  reducedMotion(): boolean;
  /** false: this browser could not keep it (it still applies now). */
  setReducedMotion(reduced: boolean): boolean;
  resetPanels(): { persisted: boolean };
};

export type SettingsContext = {
  toast(text: string, options?: { kind?: 'success' | 'error' | 'info' }): void;
  navigate(category: string, leaf: string): void;
  /** The window that chooses and prepares the AI on this PC (shared with the make screens). */
  openLocalAi(): void;
  screen: ScreenPreferences;
  /** The app's one folder window (src/folder-picker.js with shortcuts): the downloads page chooses its folders in it. */
  chooseFolder: ChooseFolder;
  /** The address this window was opened at (connecting to Google starts only at http://127.0.0.1:4173). */
  origin(): string;
  /** This window goes to another address (Google's consent page; it comes back to #settings/youtube). */
  goTo(address: string): void;
  /** The app's asset window (shared with the ComfyUI workspace): YouTube's upload chooses a registered video there (null
   *  when closed). `words` gives the window its text for this use. */
  chooseAsset(request: { mediaType: 'video'; words: (key: string, values?: Record<string, string | number>) => string }): Promise<ChosenAsset | null>;
};
export type ChosenAsset = { assetId: string; name?: string; asset?: unknown };

let screen: Settings | null = null;

export function mount(root: HTMLElement, context: SettingsContext, leaf: string, params: URLSearchParams) {
  unmount();
  screen = new Settings();
  screen.context = context;
  screen.show(leaf, params);
  root.replaceChildren(screen);
}

/** Another leaf or query while settings is on screen: only the open item and the page beside the globe change. */
export function show(leaf: string, params: URLSearchParams) {
  if (!screen) return false;
  screen.show(leaf, params);
  return true;
}

export function unmount() {
  screen?.remove();
  screen = null;
}
