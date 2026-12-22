const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const validId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(value);
export const own = (value, key) => plain(value) && Object.hasOwn(value, key) ? value[key] : undefined;
export const VIDEO_REFERENCE_FIELDS = Object.freeze({ image:'referenceSourceIds', video:'referenceVideoSourceIds', audio:'referenceAudioSourceIds' });
export const videoReferenceIds = value => Object.values(VIDEO_REFERENCE_FIELDS).flatMap(key => Array.isArray(value?.[key]) ? value[key] : []);
export const videoReferenceTotal = value => videoReferenceIds(value).length;
export function canAddVideoReference(value, kind = 'image', count = 1) {
  if(!Object.hasOwn(VIDEO_REFERENCE_FIELDS,kind)||!Number.isInteger(count)||count<1)return false;
  const multimodal = value?.recipeId === 'fasth3-omni', maximum = kind === 'image' ? 9 : multimodal ? 3 : 0;
  return (value?.[VIDEO_REFERENCE_FIELDS[kind]]?.length || 0) + count <= maximum && videoReferenceTotal(value) + count <= (multimodal ? 12 : 9);
}

export function restoreVideoReferences(value) {
  if (!plain(value) || !(value.recipeId === 'minimax-h3-ref2va' || value.mode === 'reference' || Object.hasOwn(value, 'referenceSourceIds'))) return {};
  const ids = Array.isArray(value.referenceSourceIds) ? value.referenceSourceIds : [];
  const referenceSourceIds = [...new Set(ids.filter(validId))].slice(0, 9);
  return { referenceSourceIds, refImageSize: value.refImageSize === 'max' ? 'max' : 'match',
    ...Object.fromEntries(['video','audio'].filter(kind => value.recipeId === 'fasth3-omni' || Object.hasOwn(value,VIDEO_REFERENCE_FIELDS[kind]))
      .map(kind => [VIDEO_REFERENCE_FIELDS[kind],[...new Set((Array.isArray(value[VIDEO_REFERENCE_FIELDS[kind]]) ? value[VIDEO_REFERENCE_FIELDS[kind]] : []).filter(validId))].slice(0,3)])),
    ...(validId(value.guideSourceId) ? { guideSourceId: value.guideSourceId } : {}) };
}

export function moveVideoReference(ids, index, delta) {
  const result = Array.isArray(ids) ? [...ids] : [];
  const target = index + delta;
  if (!Number.isInteger(index) || ![-1, 1].includes(delta) || index < 0 || index >= result.length || target < 0 || target >= result.length) return result;
  [result[index], result[target]] = [result[target], result[index]];
  return result;
}
