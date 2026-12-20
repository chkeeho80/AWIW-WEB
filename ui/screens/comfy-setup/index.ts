// The setup screen's entry: both ComfyUI shells (ui/screens/comfy for the launcher and console, the old src/comfy.js for
// the other four leaves until their rounds) mount it whenever they show setup — no environment on any ComfyUI leaf, "add
// environment", "install new", "edit registration", "view setup" — and hand over what only the shell knows.
import type { EnvironmentRow } from '../../data/comfy-types.ts';
import type { ChooseFolder } from '../../parts/folder-field/folder-field.ts';
import { ComfySetup } from './setup.ts';

export type SetupContext = {
  /** How it was opened: choosing (E1, E3), the installation (E2, E4, E6) or editing one registration (E5). */
  entry: { mode: 'choice' | 'managed' } | { mode: 'existing'; environment: EnvironmentRow } | { mode: 'managed'; builtinOf: string };
  /** Opened from the launcher (E3–E6): the top "back to environment" word. */
  fromLauncher: boolean;
  /** `?returnTo=`: the work screen that sent the person here. */
  returnTo: { href: string; label: string } | null;
  /** Closes without saving and shows the launcher again. */
  back(): void;
  /** Shows a saved or installed environment: the shell selects it and reads the list again (side menu included). */
  open(environmentId: string): Promise<void>;
  toast(text: string, options?: { kind?: 'success' | 'error' | 'info' }): void;
  chooseFolder: ChooseFolder;
};

let screen: ComfySetup | null = null;

/**
 * Adds the page after what `parent` holds (the launcher may stay there, hidden, to come back to). The same opening
 * (the same `entry`) gets the same page back, as it was left, when the person returns from another ComfyUI leaf.
 */
export function mount(parent: HTMLElement, context: SetupContext) {
  if (screen?.context.entry !== context.entry) { screen?.remove(); screen = new ComfySetup(); }
  screen.context = context;
  parent.append(screen);
}

export function unmount() {
  screen?.remove();
}
