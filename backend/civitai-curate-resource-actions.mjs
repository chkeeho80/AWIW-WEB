import {fail} from './civitai-client.mjs';
import {curateImageResourceSummary} from './civitai-curate-resource-projections.mjs';

export function curateImageResourceInput(value) {
  if (!value || typeof value !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(value))
    || Reflect.ownKeys(value).some(key => key !== 'imageId')
    || Object.values(Object.getOwnPropertyDescriptors(value)).some(field => !field.enumerable || !Object.hasOwn(field, 'value'))
    || !Number.isSafeInteger(value.imageId) || value.imageId <= 0) throw fail(400, 'Use one positive Civitai image ID.');
  return {imageId: value.imageId};
}

export function createCurateResourceActions({lookup, operation, requireFeedCacheReady}) {
  return Object.freeze({resolveImageResources: operation(async (input, {signal}) => {
    requireFeedCacheReady();
    const result = await lookup.resolve({imageId: input.imageId, references: [], remote: true}, {signal, strictImage: true});
    return curateImageResourceSummary(result, input.imageId);
  }, {validate: curateImageResourceInput})});
}
