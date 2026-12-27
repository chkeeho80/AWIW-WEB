import { randomUUID } from 'node:crypto';
import { redactSensitiveText } from './sensitive-text.mjs';
import { fail as appFail } from './app-error.mjs';

const fail = (statusCode, code, message) => appFail(statusCode, message, code);
const activeStates = new Set(['queued', 'pending', 'running', 'waiting', 'starting', 'starting-slow', 'stopping', 'canceling', 'submitting', 'applying', 'exporting', 'uploading', 'creating']);
const backgroundActions = new Set(['scan', 'source-sync', 'component-hash', 'hash', 'launch']);
const clean = (value, length = 200) => redactSensitiveText(typeof value === 'string' ? value : '').slice(0, length);

// Foreground owners provide their current jobs, rather than a paginated or stale
// Activity screen. Scans, hashes and idle Comfy sessions drain at shutdown.
export function filterActiveAppTasks(items = []) {
  if (!Array.isArray(items)) throw new TypeError('Runtime tasks must be an array.');
  const tasks = [], seen = new Set();
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const action = item.action || item.kind || '';
    if (!activeStates.has(item.status || item.state) || backgroundActions.has(action) || item.background === true) continue;
    const task = {
      id: clean(item.id, 200), action: clean(action, 100),
      titleEn: clean(item.titleEn || item.name || 'Active task'), titleKo: clean(item.titleKo || '진행 중인 작업'),
      status: ['queued', 'pending', 'waiting'].includes(item.status || item.state) ? 'queued' : 'running',
    };
    // Owners may report the same job in multiple collections. Never copy file
    // paths, request bodies, logs, workflow inputs or provider configuration.
    const key = task.id ? task.action + ':' + task.id : JSON.stringify(task);
    if (seen.has(key)) continue;
    seen.add(key); tasks.push(task);
  }
  return tasks;
}

function emptyBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(body))
    || Reflect.ownKeys(body).length) throw fail(400, 'runtime_invalid_body', 'Server controls require an empty JSON object.');
}

function shutdownEffects(value) {
  return {
    ownedComfy: (Array.isArray(value?.ownedComfy) ? value.ownedComfy : []).map(item => ({ name: clean(item?.name || 'ComfyUI') })),
    externalComfyCount: Number.isSafeInteger(value?.externalComfyCount) && value.externalComfyCount >= 0 ? value.externalComfyCount : 0,
  };
}

export function createAppRuntime({ instanceId = randomUUID(), supervisorId, managed = false,
  startedAt = new Date().toISOString(), requestAction, getActiveTasks = () => [], getComfyImpact = () => ({}), getUpdateMaintenance = () => false } = {}) {
  if (typeof instanceId !== 'string' || !/^[a-zA-Z0-9_-]{1,200}$/.test(instanceId)) throw new TypeError('Use a valid runtime instance identifier.');
  if (supervisorId !== undefined && (typeof supervisorId !== 'string' || !/^[a-zA-Z0-9_-]{1,200}$/.test(supervisorId))) throw new TypeError('Use a valid supervisor identifier.');
  if (!Number.isFinite(Date.parse(startedAt))) throw new TypeError('Use a valid runtime start time.');
  if (requestAction !== undefined && typeof requestAction !== 'function') throw new TypeError('Use a runtime action callback.');
  if (typeof getActiveTasks !== 'function' || typeof getComfyImpact !== 'function' || typeof getUpdateMaintenance !== 'function') throw new TypeError('Use runtime snapshot callbacks.');
  const canStop = typeof requestAction === 'function', canRestart = managed === true && canStop;
  let state = 'running', reservation = null, lastError = null;
  let cachedTasks = [], cachedEffects = shutdownEffects({});

  const data = () => ({ instanceId, ...(supervisorId === undefined ? {} : { supervisorId }), managed: managed === true, canRestart, canStop, state, updateMaintenance: getUpdateMaintenance() === true,
    startedAt: new Date(startedAt).toISOString(), activeTasks: cachedTasks.slice(0, 20).map(item => ({ ...item })),
    activeTaskCount: cachedTasks.length, shutdownEffects: structuredClone(cachedEffects),
    ...(lastError ? { lastError } : {}) });

  async function readSnapshot() {
    if (!reservation?.dispatched) {
      const [tasks, impact] = await Promise.all([getActiveTasks(), getComfyImpact()]);
      cachedTasks = filterActiveAppTasks(tasks); cachedEffects = shutdownEffects(impact);
    }
    return data();
  }

  async function handle({ method, path = '', body = {} } = {}) {
    if (path !== '/api/app/runtime' && !path.startsWith('/api/app/runtime/')) return null;
    if (path === '/api/app/runtime') {
      if (method !== 'GET' && method !== 'HEAD') throw fail(405, 'runtime_method_not_allowed', 'Use GET to read server status.');
      return { data: await readSnapshot() };
    }
    const match = /^\/api\/app\/runtime\/(restart|stop)$/.exec(path);
    if (!match) throw fail(404, 'runtime_endpoint_not_found', 'Server control endpoint not found.');
    if (method !== 'POST') throw fail(405, 'runtime_method_not_allowed', 'Use POST for server controls.');
    emptyBody(body);
    const action = match[1];
    if (getUpdateMaintenance() === true) throw fail(409, 'runtime_update_verifying', 'The new application version is being verified.');
    if (reservation) throw fail(409, 'runtime_action_pending', 'A server action is already in progress.');
    if (action === 'restart' && !canRestart) throw fail(409, 'runtime_restart_unavailable', 'Restart is available when AWIW is started with its launcher.');
    if (!canStop) throw fail(409, 'runtime_stop_unavailable', 'Server control is unavailable for this session.');

    // Reserve before yielding. The HTTP server uses state to stop admitting new
    // mutations while the accepted action checks current work and drains.
    const current = { action, dispatched: false, abandoned: false, completion: null };
    reservation = current; state = action === 'restart' ? 'restarting' : 'stopping'; lastError = null;
    try {
      const snapshot = await readSnapshot();
      if (snapshot.activeTaskCount) throw fail(409, 'runtime_busy', 'Finish or cancel active tasks before stopping or restarting the server.');
    } catch (error) {
      if (reservation === current) { reservation = null; state = 'running'; }
      throw error;
    }

    return {
      status: 202, data: { accepted: true, action, ...data() },
      // The HTTP response must finish before this callback runs: closing from
      // inside the request would wait for its own HTTP drain indefinitely.
      afterResponse() {
        if (current.abandoned) return Promise.resolve();
        if (current.completion) return current.completion;
        current.dispatched = true;
        current.completion = Promise.resolve().then(() => requestAction(action)).catch(error => {
          if (reservation === current) { reservation = null; state = 'running'; lastError = 'The server action could not be completed.'; }
          throw error;
        });
        return current.completion;
      },
      // A disconnected client that never received the acknowledgement should
      // not leave the still-running app unable to accept another action.
      abandonResponse() {
        if (current.dispatched || current.abandoned) return;
        current.abandoned = true;
        if (reservation === current) { reservation = null; state = 'running'; }
      },
    };
  }

  // Private owner boundary: the updates owner calls this only after its HTTP
  // acknowledgement has finished. There is deliberately no public /runtime/update.
  async function closeFor(action, now, before, payload) {
    if (!canRestart) throw fail(409, 'runtime_update_unavailable', 'Update is available when AWIW is started with its launcher.');
    if (getUpdateMaintenance() === true) throw fail(409, 'runtime_update_verifying', 'The new application version is being verified.');
    if (reservation) throw fail(409, 'runtime_action_pending', 'A server action is already in progress.');
    const current = { action, dispatched: false };
    reservation = current; state = now; lastError = null;
    try {
      const snapshot = await readSnapshot();
      if (snapshot.activeTaskCount) throw fail(409, 'runtime_busy', 'Finish or cancel active tasks before updating the application.');
      await before();
      current.dispatched = true;
      await requestAction(action, ...payload);
    } catch (error) {
      if (reservation === current) { reservation = null; state = 'running'; lastError = 'The update could not be started.'; }
      throw error;
    }
    return { accepted: true, ...data() };
  }
  async function requestUpdate(operationId) {
    if (typeof operationId !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(operationId)) throw fail(400, 'runtime_update_invalid', 'Use a valid update operation reference.');
    return { operationId, ...await closeFor('update', 'updating', () => {}, [{ operationId }]) };
  }
  // The Node updater: AWIW closes for good, and the launcher that `before` started opens it again.
  const requestRelaunch = before => closeFor('stop', 'restarting', before, []);

  return { handle, snapshot: readSnapshot, requestUpdate, requestRelaunch, get state() { return state; }, get updateMaintenance() { return getUpdateMaintenance() === true; } };
}
