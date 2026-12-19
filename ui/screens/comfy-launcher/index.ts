// The launcher screen's entry: the old ComfyUI shell (src/comfy.js) mounts it into its page and hands over what
// only the shell knows. When the shell is rebuilt this contract moves into ui/main.ts's screen list.
import type { EngineState, EnvironmentRow } from '../../data/comfy-types.ts';
import type { ChooseFolder } from '../../parts/folder-field/folder-field.ts';
import { ComfyLauncher } from './launcher.ts';

export type LauncherContext = {
  /** The environment on show (null: none registered). */
  environment(): EnvironmentRow | null;
  /** Every registered environment (the board lists them). */
  environments(): readonly EnvironmentRow[];
  /** The app's one engine state for the environment on show (src/comfy-engine.js). */
  engine(): EngineState;
  /** What the app has heard of an environment's engine so far ('unknown' before anything). */
  engineHeard(id: string): EngineState;
  /** The built-in installation's state (`builtin.status` of the setup data), when known. */
  builtinStatus(): string | null;
  /** Shows another environment (the shell mounts this screen again for it). */
  select(id: string): void;
  /** The shell's setup page: add an environment, install a new one, the built-in installation. */
  addEnvironment(): void;
  newInstallation(): void;
  showBuiltin(): void;
  /** The default for new work changed: the shell reads the list again (side menu included). */
  environmentsChanged(): Promise<void>;
  /** The environment was removed: the shell forgets it and reads the list again. */
  environmentRemoved(id: string): Promise<void>;
  /** The process state changed (the shell tells the engine and checks the connection). */
  runtimeChanged(state: string): void;
  /** "Check again" answered with the environment's row. */
  connectionChecked(row: EnvironmentRow): void;
  toast(text: string, options?: { kind?: 'success' | 'error' | 'info' }): void;
  navigate(category: string, leaf: string): void;
  chooseFolder: ChooseFolder;
  /** The shell's setup page for this environment's registration. */
  editRegistration(): void;
  /** `?returnTo=`: the work screen that sent the person here. */
  returnTo: { href: string; label: string } | null;
};

let screen: ComfyLauncher | null = null;

export function mount(root: HTMLElement, context: LauncherContext) {
  unmount();
  screen = new ComfyLauncher();
  screen.context = context;
  root.replaceChildren(screen);
}

export function unmount() {
  screen?.remove();
  screen = null;
}

export function refreshEnvironment() { screen?.refreshEnvironment(); }
