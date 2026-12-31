// One answer to "can this ComfyUI take work now", for every service, the canvas and AI tools.
// A connection check carries it as engineState; a service that cannot run says so with
// engineOffline(), so screens read one code (environmentOffline) and one state.
export const ENGINE_OFFLINE = 'environmentOffline';

// A process that runs but does not answer yet is still coming up.
const STARTING = new Set(['starting', 'starting-slow', 'running']);
const FAILED = new Set(['failed', 'interrupted']);
const MESSAGES = {
  starting: 'ComfyUI is still starting. Try again when it is ready.',
  failed: 'ComfyUI stopped with an error. Open Launcher to see what happened.',
  offline: 'ComfyUI is not running or cannot be reached. Open Launcher, start the selected environment, then try again.',
};

// connection: the probe's 'connected' | 'disconnected'; runtimeState: the app-run process state, if any.
export function engineStateOf(connection, runtimeState = '') {
  if (connection === 'connected') return 'ready';
  if (STARTING.has(runtimeState)) return 'starting';
  if (FAILED.has(runtimeState)) return 'failed';
  return 'offline';
}

export function engineOffline(state = 'offline') {
  const engineState = MESSAGES[state] ? state : 'offline';
  return Object.assign(new Error(MESSAGES[engineState]), {
    statusCode: 409, messageCode: ENGINE_OFFLINE, messageValues: { engineState }, engineState,
  });
}

// A checked connection that is not ready stops here with the shared answer.
export function requireEngine(connection) {
  if (connection?.connection === 'connected') return connection;
  throw engineOffline(connection?.engineState);
}

export const isEngineOffline = error => error?.messageCode === ENGINE_OFFLINE;
/** ComfyUI keeps a model that was let go in its list of loaded ones, and then fails at everything until it is started again. */
const STUCK = 'ComfyUI got stuck on a model it already let go. AWIW starts it again when AWIW opened it; if not, start it again in the launcher. Once it is on, make this once more.';
const stuck = message => message === STUCK || /'NoneType' object (has no attribute 'model_size'|is not callable)/.test(message || '');
export const isEngineStuck = error => stuck(error?.message);
const NO_MEMORY = 'There is not enough graphics memory for this. Close other programs that use the graphics card, or choose a smaller size, then try again.';
/** What an error of ComfyUI means to a person, where AWIW knows it. */
export const plainEngineError = message => stuck(message) ? STUCK : /out of memory|exceed allowed memory/i.test(message || '') ? NO_MEMORY : message;
