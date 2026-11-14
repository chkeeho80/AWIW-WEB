import { SYNAVIQUE_PROVIDERS, SYNAVIQUE_PEERS } from './synavique-provider-ids.js';
const providers = SYNAVIQUE_PEERS;

/** The room switch grants capability; the model interprets the user's task. */
export function resolveTaskPolicy({ content, target = 'both', settings = {}, automaticLimit = 0 } = {}) {
  const selected = target === 'both' ? providers : SYNAVIQUE_PROVIDERS.includes(target) ? [target] : [];
  return Object.freeze({
    requested: null,
    authorized: settings.permissions?.mode === 'work',
    editAgent: null,
    editAgents: Object.freeze([...selected]),
    automaticAgents: Object.freeze(automaticLimit > 0 ? [...providers] : []),
    editMode: 'workspace-permission',
    authorizationSource: 'workspace-permission',
    scope: typeof content === 'string' ? content : '',
    intent: 'model',
  });
}

export function canEditTask(task, provider, automatic = false) {
  return task?.authorized === true && task.editMode === 'workspace-permission'
    && (automatic ? task.automaticAgents : task.editAgents)?.includes(provider) === true;
}
