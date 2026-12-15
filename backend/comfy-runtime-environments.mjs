import { comfyEnvironmentIdentity, comfyEnvironmentCatalogRevision } from './comfy-environment-identity.mjs';

const failure = (statusCode, message) => Object.assign(new Error(message), { statusCode });

// A saved default is a preference. New work can use another registered server
// while that preference is stopped, without changing job or media provenance.
export function createComfyRuntimeEnvironmentReader({ getEnvironments, publicEnvironment, readHealth,
  now = Date.now, cacheMs = 2000 } = {}) {
  const observations = new Map();
  function observe(environment) {
    const identity = comfyEnvironmentIdentity(environment), previous = observations.get(environment.id);
    if (previous?.identity === identity && previous.pending) return previous.pending;
    if (previous?.identity === identity && previous.expiresAt > now()) return Promise.resolve(previous.health);
    const record = { identity, pending: null };
    // Remove expired green evidence before a fresh probe; a failed refresh must
    // never return the previous server's successful observation.
    observations.set(environment.id, record);
    record.pending = Promise.resolve().then(() => readHealth(environment.id)).then(health => {
      if (health?.environmentId !== environment.id || !['online', 'offline'].includes(health.status)
        || typeof health.checkedAt !== 'string' || !Number.isFinite(Date.parse(health.checkedAt)))
        throw failure(502, 'ComfyUI returned an invalid runtime observation.');
      if (observations.get(environment.id) === record) {
        record.health = health; record.expiresAt = now() + cacheMs;
      }
      return health;
    }).finally(() => {
      if (observations.get(environment.id) === record) {
        record.pending = null;
        if (!record.health) observations.delete(environment.id);
      }
    });
    return record.pending;
  }
  return async function readRuntimeEnvironments() {
    const environments = getEnvironments(), revision = comfyEnvironmentCatalogRevision(environments);
    const currentIds = new Set(environments.map(row => row.id));
    for (const id of observations.keys()) if (!currentIds.has(id)) observations.delete(id);
    const health = await Promise.all(environments.map(observe));
    const current = getEnvironments();
    if (comfyEnvironmentCatalogRevision(current) !== revision)
      throw failure(409, 'The ComfyUI registrations changed while their runtimes were being read. Refresh the environment list.');
    const rows = current.map((environment, index) => ({ ...publicEnvironment(environment),
      runtimeState: health[index].status === 'online' ? 'ready' : 'offline', engineState: health[index].engineState || (health[index].status === 'online' ? 'ready' : 'offline'), runtimeCheckedAt: health[index].checkedAt }));
    const ready = rows.filter(row => row.runtimeState === 'ready');
    const selected = ready.find(row => row.defaultForNewWork) || ready[0];
    return rows.map(row => ({ ...row, currentForNewWork: row.id === selected?.id }));
  };
}
