// A draft can use today's execution environment while its completed and active
// jobs continue to be read and controlled through their original registration.
export function restoreComposerJobEnvironments(value, jobIds = [], environmentId = '') {
  const entries = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  return Object.fromEntries(jobIds.filter(id => typeof id === 'string' && id.length <= 100)
    .map(id => [id, typeof entries[id] === 'string' && entries[id].length <= 100 ? entries[id] : environmentId])
    .filter(([, id]) => typeof id === 'string' && id));
}

export function rememberComposerJobEnvironment(state, promptId, environmentId = state.environmentId) {
  if (!promptId || !environmentId) return;
  state.jobEnvironments = { ...state.jobEnvironments, [promptId]: environmentId };
}

export function composerJobEnvironment(state, promptId) {
  return state.jobEnvironments && Object.hasOwn(state.jobEnvironments,promptId) ? state.jobEnvironments[promptId] : state.environmentId;
}

export function composerJobEnvironmentGroups(state) {
  return [...new Set([state.environmentId, ...state.jobIds.map(id => composerJobEnvironment(state, id))].filter(Boolean))];
}
