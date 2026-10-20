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
export function newComposerEnvironment(environments, fallbackId = '') {
  const selected = environments.find(item => item.defaultForNewWork);
  const ready = item => item.runtimeState === 'ready' || item.runtimeState === undefined && item.connection === 'connected';
  // The backend observes registered endpoints and marks the engine available
  // for the next execution. A saved default may be a stopped installation.
  const current = environments.find(item => item.currentForNewWork)
    || (selected && ready(selected) ? selected : null) || environments.find(ready);
  // The common manager marks every registration explicitly. An absent selected
  // default must not degrade to whichever surviving row happens to be first.
  if (!current && !selected && environments.length && environments.every(item => Object.hasOwn(item,'defaultForNewWork')))
    throw failure('execution_default_unavailable','Choose a registered execution environment before generating.');
  const row = current || selected
    || environments.find(item => item.id === fallbackId) || environments[0];
  return { environmentId: row?.id || fallbackId, executionBinding: composerExecutionBinding(row?.executionBinding) };
}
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
