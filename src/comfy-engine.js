// The one place on the screen that knows whether each ComfyUI can take work.
// The shell status poller and every screen's server answers report here; screens,
// the sidebar dot and the off line only read and watch it. States follow the server:
// ready · starting · offline · failed, plus 'unknown' before anything was heard.
export const ENGINE_OFFLINE = 'environmentOffline';
const STATES = new Set(['ready', 'starting', 'offline', 'failed']);
const states = new Map(), watchers = new Set();

export const engineState = id => states.get(String(id || '')) || 'unknown';
export const engineReady = id => engineState(id) === 'ready';
// Known to be unable to take work now (not merely unheard of).
export const engineDown = id => ['starting', 'offline', 'failed'].includes(engineState(id));

export function reportEngine(id, state) {
  const key = String(id || ''), next = STATES.has(state) ? state : 'offline', previous = engineState(key);
  if (!key || previous === next) return;
  states.set(key, next);
  for (const watch of [...watchers]) { try { watch(key, next, previous); } catch { /* One screen cannot stop the others hearing. */ } }
}

// A server answer: the shared "cannot take work" error marks the engine down; anything else says nothing.
export function reportEngineError(id, error) {
  if (error?.messageCode !== ENGINE_OFFLINE) return false;
  reportEngine(id, error.messageValues?.engineState || 'offline');
  return true;
}

// An environment row or health answer from the server.
export const engineStateOfRow = row => STATES.has(row?.engineState) ? row.engineState
  : row?.runtimeState === 'ready' || row?.status === 'online' || row?.connection === 'connected' ? 'ready' : 'offline';

// One environment row as the whole app sees it: the shared state once anything was heard, else the row's own answer.
export const engineStateOfEnvironment = row => { const heard = engineState(row?.id); return heard === 'unknown' ? engineStateOfRow(row) : heard; };

// The app-run process's own state, where it is certain (the server reads it the same way, backend/comfy-engine-state.mjs):
// a starting or failed run is said at once, and a run that ended clears what it said. A running process says nothing:
// only a connection check knows whether it answers yet.
export function reportRuntime(id, runtimeState) {
  if (['starting', 'starting-slow'].includes(runtimeState)) reportEngine(id, 'starting');
  else if (['failed', 'interrupted'].includes(runtimeState)) reportEngine(id, 'failed');
  else if (runtimeState === 'stopped' && ['starting', 'failed'].includes(engineState(id))) reportEngine(id, 'offline');
}

export function watchEngine(watch) { watchers.add(watch); return () => watchers.delete(watch); }

// Runs once each time an environment becomes ready again.
export const onEngineReady = handler => watchEngine((id, state, previous) => { if (state === 'ready' && previous !== 'ready' && previous !== 'unknown') handler(id); });

// Which ComfyUI each make screen works with, so the off line follows the screen, not the shell's default.
const screens = new Map();
export function useEngine(screen, id) {
  const key = String(screen || ''), next = String(id || '');
  if (!key || screens.get(key) === next) return;
  screens.set(key, next);
  for (const watch of [...watchers]) { try { watch(next, engineState(next), engineState(next)); } catch { /* as above */ } }
}
export const engineOfScreen = screen => screens.has(screen) ? screens.get(screen) : null;

// The environment list, read once by the shell's status watch and handed to every screen.
// Screens never poll the list themselves: they watch it and act when it changes.
const listWatchers = new Set();
let latest = null;
export function publishEnvironments(data) {
  if (!Array.isArray(data?.items)) return;
  latest = data;
  for (const row of data.items) if (row?.id && row.runtimeState) reportEngine(row.id, engineStateOfRow(row));
  for (const watch of [...listWatchers]) { try { watch(data); } catch { /* One screen cannot stop the others hearing. */ } }
}
export const latestEnvironments = () => latest;
export function watchEnvironments(watch) { listWatchers.add(watch); return () => listWatchers.delete(watch); }
