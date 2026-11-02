const text = (value, max = 200) => typeof value === 'string' ? value.slice(0, max) : undefined;
const list = (value, max, project) => (Array.isArray(value) ? value : []).slice(0, max).map(project);
const select = (value, strings = [], numbers = [], booleans = []) => Object.fromEntries([
  ...strings.map(key => [key, text(value?.[key])]),
  ...numbers.map(key => [key, typeof value?.[key] === 'number' && Number.isFinite(value[key]) ? value[key] : undefined]),
  ...booleans.map(key => [key, typeof value?.[key] === 'boolean' ? value[key] : undefined]),
].filter(([, value]) => value !== undefined));
const modelChoice = value => typeof value === 'string' && value.length <= 1024
  && !/[:\u0000-\u001f\u007f]/.test(value) && !/^(?:[A-Za-z]:|[\\/])/.test(value)
  && !value.split(/[\\/]/).some(part => ['.', '..'].includes(part)) ? value : undefined;
const choices = value => list(value, 100, modelChoice).filter(value => value !== undefined);
const generation = value => ({ ...select(value, ['sampler', 'scheduler'], ['seed', 'steps', 'cfg']) });
const settings = value => ({ ...select(value, ['recipeId'], ['width', 'height']),
  ...(typeof value?.prompt === 'string' ? { prompt: text(value.prompt, 16000) } : {}),
  ...(typeof value?.negativePrompt === 'string' ? { negativePrompt: text(value.negativePrompt, 16000) } : {}),
  ...Object.fromEntries(['modelName', 'clipName1', 'clipName2', 'vaeName'].filter(key => modelChoice(value?.[key]) !== undefined).map(key => [key, value[key]])),
  ...(value?.generation ? { generation: generation(value.generation) } : {}),
});
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const field = value => ({ ...select(value, ['kind', 'label', 'type']),
  ...(modelChoice(value?.selected) !== undefined ? { selected: value.selected } : {}),
  choices: choices(value?.choices), choiceCount: Array.isArray(value?.choices) ? value.choices.length : 0,
});

// UI catalogs include output roots and environment process details. These
// projections deliberately expose only recipe selection and readiness facts.
export function imageCatalog(value, input) {
  return { environmentId: input.environmentId,
    environment: select(value?.environment, ['id', 'name', 'connection']),
    recipes: list(value?.recipes, 32, recipe => ({
      ...select(recipe, ['id', 'name', 'profileId', 'reasonCode'], [], ['available', 'defaultReady', 'manualReady', 'setupRequired', 'supportsNegativePrompt', 'modelSelection']),
      readiness: {
        ...(['available', 'unavailable', 'not-required'].includes(recipe?.readiness?.profileStatus) ? { profileStatus: recipe.readiness.profileStatus } : {}),
        ...(['unverified', 'ready', 'missing', 'ambiguous', 'selection-required'].includes(recipe?.readiness?.filesStatus) ? { filesStatus: recipe.readiness.filesStatus } : {}),
      },
      recoveryActions: list(recipe?.recoveryActions, 8, action => ['check-other-environments', 'review-runtime-nodes', 'review-node-pack', 'resolve-duplicate-files', 'review-model-files', 'select-model-files', 'refresh-catalog'].includes(action) ? action : undefined).filter(Boolean),
      ...(typeof recipe?.description === 'string' ? { description: text(recipe.description, 1200) } : {}),
      dimensions: select(recipe?.dimensions, [], ['min', 'max', 'step']),
      defaults: { ...select(recipe?.defaults, [], ['width', 'height']), ...generation(recipe?.defaults) },
      modelFields: Object.fromEntries(['modelName', 'clipName1', 'clipName2', 'vaeName']
        .filter(key => recipe?.modelFields?.[key]).map(key => [key, field(recipe.modelFields[key])])),
      modelChoices: choices(recipe?.modelChoices), vaeChoices: choices(recipe?.vaeChoices),
      missingNodes: choices(recipe?.missingNodes),
      components: list(recipe?.components, 16, item => ({ ...select(item, ['kind', 'label', 'status']),
        ...(modelChoice(item?.name) !== undefined ? { name: item.name } : {}) })),
    })),
    options: { samplers: choices(value?.options?.samplers), schedulers: choices(value?.options?.schedulers) },
  };
}

export function imageJob(value, input) {
  const environmentId = input.environmentId;
  const promptId = identifier(value?.promptId) ? value.promptId : null;
  const result = { environmentId, requestId: input.requestId, promptId,
    ...select(value, ['status', 'recipeId'], [], ['reused']), deduplication: 'retained-job-history',
    ...(value?.settings ? { settings: settings(value.settings) } : {}),
    outputs: list(value?.outputs, 100, item => Number.isSafeInteger(item?.index) && item.index >= 0 && item.kind === 'images' && promptId
      ? { index: item.index, kind: 'images',
        ...(typeof item.filename === 'string' && item.filename.length <= 512 && !/[\\/\u0000-\u001f\u007f]/.test(item.filename)
          && !['.', '..'].includes(item.filename) ? { filename: item.filename } : {}),
        url: `/api/comfy/environments/${encodeURIComponent(environmentId)}/output?promptId=${encodeURIComponent(promptId)}&index=${item.index}` } : null).filter(Boolean),
  };
  if (identifier(value?.asset?.assetId)) result.asset = {
    assetId: value.asset.assetId,
    ...(identifier(value.asset.sourceId) ? { sourceId: value.asset.sourceId } : {}),
    ...(Number.isSafeInteger(value.asset.fileIndex) && value.asset.fileIndex >= 0 ? { fileIndex: value.asset.fileIndex } : {}),
    url: `#assets/images?asset=${encodeURIComponent(value.asset.assetId)}`,
  };
  const material=value?.productionMaterial;
  if(material?.authority==='production-materials-owner-v1'&&identifier(material.workId)&&material.role==='reference'
    &&Number.isSafeInteger(material.projectRevision)&&material.projectRevision>0){
    result.productionMaterial={workId:material.workId,projectRevision:material.projectRevision,role:'reference',
      ...(identifier(material.shotId)?{shotId:material.shotId}:{}),...(identifier(material.materialId)?{materialId:material.materialId}:{}),
      url:'#assets/production?work='+encodeURIComponent(material.workId)};
  }
  return result;
}
