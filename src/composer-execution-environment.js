const clone = value => value == null ? null : JSON.parse(JSON.stringify(value));
const failure = (code, message) => Object.assign(new Error(message), { code, statusCode: 409 });

// Authoring is reusable. An installation snapshot belongs to a submitted job;
// the next execution uses the current, explicitly selected environment.
export function composerExecutionBinding(value) {
  return value == null ? null : clone(value);
}
export function composerEnvironmentBinding(environments, environmentId) {
  return composerExecutionBinding(environments.find(row => row.id === environmentId)?.executionBinding);
}
// The one rule for which ComfyUI new work uses, for every screen, the server and the AI tools.
// The server marks the one to use now (currentForNewWork: the default if it answers, else
// the first that answers); without that mark, the default that answers, any that answers,
// the default even when stopped (so the screen says it is off), then the fallback or the first.
// When every registration says whether it is the default and none is, there is no choice: null.
export function environmentForNewWork(environments, fallbackId = '') {
  const rows = Array.isArray(environments) ? environments : [];
  const selected = rows.find(item => item.defaultForNewWork);
  const ready = item => item.runtimeState === 'ready' || item.runtimeState === undefined && item.connection === 'connected';
  const current = rows.find(item => item.currentForNewWork) || (selected && ready(selected) ? selected : null) || rows.find(ready);
  if (current || selected) return current || selected;
  if (rows.length && rows.every(item => Object.hasOwn(item, 'defaultForNewWork'))) return null;
  return rows.find(item => item.id === fallbackId) || rows[0] || null;
}
export function newComposerEnvironment(environments, fallbackId = '') {
  const row = environmentForNewWork(environments, fallbackId);
  if (!row && environments.length) throw failure('execution_default_unavailable', 'Choose a registered execution environment before generating.');
  return { environmentId: row?.id || fallbackId, executionBinding: composerExecutionBinding(row?.executionBinding) };
}
// What about the list decides a screen's ComfyUI and how it runs; a screen reads again when this changes.
export const environmentFingerprint = rows => JSON.stringify(rows.map(row => [row.id, row.defaultForNewWork, row.currentForNewWork, row.runtimeState, row.executionBinding?.identity, row.executionBinding?.registryId, row.executionBinding?.profileRevision, row.connection]));
export function retainComposerEnvironment(state, { busy = false } = {}) {
  // Keep in-flight/recovery requests with their admitted owner. Changing the
  // default never redirects a submitted job or a cancellation to another engine.
  if (busy && state.environmentId)
    return state.environments.some(row => row.id === state.environmentId);
  const current = newComposerEnvironment(state.environments, state.environmentId);
  if (!current.environmentId || !state.environments.some(row => row.id === current.environmentId)) {
    state.environmentId = ''; state.executionBinding = null;
    return false;
  }
  Object.assign(state, current);
  return true;
}
export function composerExecutionRequest(state, body) {
  return state.executionBinding ? { ...body, executionBinding: composerExecutionBinding(state.executionBinding) } : body;
}
