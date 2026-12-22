export const opaque = value => typeof value === 'string' && value.length > 0 && value.length <= 1024 && !/[\\/:\u0000-\u001f]/.test(value);
export const active = run => ['queued', 'running'].includes(run?.status);
export const terminal = status => ['complete', 'failed', 'canceled', 'interrupted'].includes(status);
export const modelId = value => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,119}$/.test(value) ? value : '';
export const referenceIds = value => Array.isArray(value?.referenceSourceIds) ? value.referenceSourceIds : [];
// The retired ID remains readable only so saved idea history survives. Its
// composer context is disabled; new reference work uses FastH3.
export const validReferences = value => ['fasth3-omni','minimax-h3-ref2va'].includes(value?.recipeId) && referenceIds(value).length > 0 && referenceIds(value).length <= 9
  && referenceIds(value).every(opaque) && new Set(referenceIds(value)).size === referenceIds(value).length && !value.sourceId && !value.lastSourceId;
export const identity = value => value && [value.environmentId, value.projectId, value.sceneId, value.recipeId].every(opaque) && ['text', 'image', 'reference'].includes(value.mode)
  && (!value.sourceId || opaque(value.sourceId)) && (!value.lastSourceId || value.mode==='image'&&opaque(value.lastSourceId)) && (value.mode !== 'reference' || validReferences(value))
  ? JSON.stringify([value.environmentId, value.projectId, value.sceneId, value.recipeId, value.mode, value.sourceId || '', Boolean(value.continuation),
    ...(value.mode === 'reference' ? [[...value.referenceSourceIds]] : value.lastSourceId ? [value.lastSourceId] : [])]) : '';
export const executionEnvironment = value => value?.executionEnvironmentId || value?.environmentId || '';
export const kind = run => run?.kind === 'prompt' || run?.input?.operation === 'prompt' ? 'prompt' : run?.kind === 'revision' || run?.input?.operation === 'revision' ? 'revision' : 'ideas';
