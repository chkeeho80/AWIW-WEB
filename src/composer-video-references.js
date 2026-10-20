const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const validId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(value);
const own = (value, key) => plain(value) && Object.hasOwn(value, key) ? value[key] : undefined;

export function restoreVideoReferences(value) {
  if (!plain(value) || !(value.recipeId === 'minimax-h3-ref2va' || value.mode === 'reference' || Object.hasOwn(value, 'referenceSourceIds'))) return {};
  const ids = Array.isArray(value.referenceSourceIds) ? value.referenceSourceIds : [];
  const referenceSourceIds = [...new Set(ids.filter(validId))].slice(0, 9);
  return { referenceSourceIds, refImageSize: value.refImageSize === 'max' ? 'max' : 'match',
    ...(validId(value.guideSourceId) ? { guideSourceId: value.guideSourceId } : {}) };
}

export function moveVideoReference(ids, index, delta) {
  const result = Array.isArray(ids) ? [...ids] : [];
  const target = index + delta;
  if (!Number.isInteger(index) || ![-1, 1].includes(delta) || index < 0 || index >= result.length || target < 0 || target >= result.length) return result;
  [result[index], result[target]] = [result[target], result[index]];
  return result;
}

function sourceUrl(source, id) {
  const url = source?.url;
  if (typeof url !== 'string' || source.id !== undefined && source.id !== id) return '';
  const match = /^\/api\/comfy\/environments\/([A-Za-z0-9_-]{1,200})\/video\/sources\/([A-Za-z0-9_-]{1,200})\/file$/.exec(url);
  return match?.[2] === id ? url : '';
}

export function renderVideoReferenceInputs({ draft, sources = {}, errors = {}, error = '', disabled = false, esc, tr, button, choices }) {
  const restored = restoreVideoReferences(draft), ids = restored.referenceSourceIds || [];
  const full = ids.length >= 9;
  const rows = ids.map((id, index) => {
    const source = own(sources, id), url = sourceUrl(source, id);
    const label = `<Picture ${index + 1}>`, name = typeof source?.name === 'string' && source.name ? source.name : tr('referenceMissing');
    const width = source?.width, height = source?.height;
    const dimensions = Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0 ? `${width} × ${height}` : '';
    const rowError = own(errors, id), accessibility = { number: index + 1, name };
    return `<li class="cv-reference-row" data-cv-reference-index="${index}"><div class="cv-reference-thumb">${url ? `<img src="${esc(url)}" alt="${esc(name)}" loading="lazy">` : `<span>${esc(label)}</span>`}</div><div class="cv-reference-identity"><strong>${esc(label)}</strong><span title="${esc(name)}">${esc(name)}</span>${dimensions ? `<small>${esc(dimensions)}</small>` : ''}${typeof rowError === 'string' && rowError ? `<p class="cv-error" role="alert">${esc(rowError)}</p>` : ''}</div><div class="cv-reference-actions">${button('reference-up', '↑', { value: index, disabled: disabled || index === 0, accessibleLabel: tr('referenceMoveUp', accessibility) })}${button('reference-down', '↓', { value: index, disabled: disabled || index === ids.length - 1, accessibleLabel: tr('referenceMoveDown', accessibility) })}${button('reference-remove', tr('removeImage'), { value: index, disabled, accessibleLabel: tr('referenceRemove', accessibility) })}</div></li>`;
  }).join('');
  return `<section class="cv-section cv-reference-inputs"><div class="cv-reference-heading"><h2>${esc(tr('referenceImages'))}</h2><span class="cv-tag">${esc(tr('referenceCount', { count: ids.length, max: 9 }))}</span></div><p class="cv-muted cv-small">${esc(tr('referenceInputsHelp'))}</p><ol class="cv-reference-list">${rows}</ol><div class="cv-actions">${button('choose-reference-asset', tr('chooseImageAsset'), { disabled: disabled || full })}${button('choose-reference-file', tr('browseImageFile'), { disabled: disabled || full })}</div><input type="file" data-cv-upload="reference" multiple accept="image/png,image/jpeg,image/webp,image/avif" hidden${disabled || full ? ' disabled' : ''}><div class="cv-reference-sizing"${disabled ? ' inert' : ''}>${choices('refImageSize', tr('referenceSizing'), [{ value: 'match', label: tr('referenceSizeMatch') }, { value: 'max', label: tr('referenceSizeMax') }], restored.refImageSize || 'match')}</div>${typeof error === 'string' && error ? `<p class="cv-error" role="alert">${esc(error)}</p>` : ''}</section>`;
}
