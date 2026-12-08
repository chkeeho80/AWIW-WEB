const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const validId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(value);
const own = (value, key) => plain(value) && Object.hasOwn(value, key) ? value[key] : undefined;
export const VIDEO_REFERENCE_FIELDS = Object.freeze({ image:'referenceSourceIds', video:'referenceVideoSourceIds', audio:'referenceAudioSourceIds' });
export const videoReferenceMediaType = role => role === 'reference-video' ? 'video' : role === 'reference-audio' ? 'audio' : 'image';
export const isVideoReferenceRole = role => ['reference','reference-video','reference-audio'].includes(role);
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

function sourceUrl(source, id) {
  const url = source?.url;
  if (typeof url !== 'string' || source.id !== undefined && source.id !== id) return '';
  const match = /^\/api\/comfy\/environments\/([A-Za-z0-9_-]{1,200})\/video\/sources\/([A-Za-z0-9_-]{1,200})\/file$/.exec(url);
  return match?.[2] === id ? url : '';
}

export function renderVideoReferenceSummary({draft, sources = {}, esc}) {
  const soundtracks=(draft?.referenceVideoSourceIds||[]).filter(id=>own(sources,id)?.hasAudio).length;
  return Object.entries(VIDEO_REFERENCE_FIELDS).flatMap(([kind, field]) => (draft?.[field] || []).map((id, index) => {
    const source = own(sources, id), url = sourceUrl(source, id);
    const label = `${kind === 'image' ? 'Picture' : kind === 'video' ? 'Video' : 'Audio'} ${index + 1 + (kind === 'audio' ? soundtracks : 0)}`;
    const media = url && kind === 'image' ? `<img src="${esc(url)}" alt="" loading="lazy">`
      : url && kind === 'video' ? `<video src="${esc(url)}#t=0.01" muted playsinline preload="metadata" aria-hidden="true"></video>` : '';
    return `<span class="cv-reference-chip" title="${esc(source?.name || label)}">${media}<span>${esc(label)}</span></span>`;
  })).join('');
}

export function renderVideoReferenceInputs({ draft, sources = {}, errors = {}, error = '', disabled = false, esc, tr, button, choices }) {
  const restored = restoreVideoReferences(draft), ids = restored.referenceSourceIds || [];
  const full = !canAddVideoReference(draft), multimodal = draft.recipeId === 'fasth3-omni';
  const renderRows = (ids, kind = 'image') => ids.map((id, index) => {
    const source = own(sources, id), url = sourceUrl(source, id);
    const soundtracks = (restored.referenceVideoSourceIds || []).filter(id => own(sources,id)?.hasAudio).length;
    const label = `<${kind === 'video' ? 'Video' : kind === 'audio' ? 'Audio' : 'Picture'} ${index + 1 + (kind === 'audio' ? soundtracks : 0)}>`, name = typeof source?.name === 'string' && source.name ? source.name : tr('referenceMissing');
    const width = source?.width, height = source?.height;
    const dimensions = Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0 ? `${width} × ${height}` : '';
    const rowError = own(errors, id), accessibility = { number: index + 1, name, ...(kind==='image'?{}:{kind:label}) };
    const value = kind === 'image' ? index : `${kind}:${index}`;
    const media = url && kind === 'image' ? `<img src="${esc(url)}" alt="${esc(name)}" loading="lazy">` : url && kind === 'video' ? `<video src="${esc(url)}#t=0.01" muted playsinline preload="metadata" aria-label="${esc(name)}"></video>` : `<span>${esc(kind === 'audio' ? tr('referenceAudioMark') : label)}</span>`;
    const duration = Number(source?.duration), details = [dimensions, duration > 0 ? duration.toFixed(2)+' s' : '', kind === 'video' && source?.hasAudio ? tr('referenceIncludesSound') : ''].filter(Boolean).join(' · ');
    return `<li class="cv-reference-row" data-cv-reference-index="${index}" data-cv-reference-kind="${kind}"><div class="cv-reference-thumb">${media}</div><div class="cv-reference-identity"><strong>${esc(label)}</strong><span title="${esc(name)}">${esc(name)}</span>${details ? `<small>${esc(details)}</small>` : ''}${kind === 'audio' && url ? `<audio controls preload="none" src="${esc(url)}" aria-label="${esc(name)}"></audio>` : ''}${typeof rowError === 'string' && rowError ? `<p class="cv-error" role="alert">${esc(rowError)}</p>` : ''}</div><div class="cv-reference-actions">${button('reference-up', '↑', { value, disabled: disabled || index === 0, accessibleLabel: tr(kind === 'image' ? 'referenceMoveUp' : 'referenceMediaMoveUp', accessibility) })}${button('reference-down', '↓', { value, disabled: disabled || index === ids.length - 1, accessibleLabel: tr(kind === 'image' ? 'referenceMoveDown' : 'referenceMediaMoveDown', accessibility) })}${button('reference-remove', tr('referenceRemoveShort'), { value, disabled, accessibleLabel: tr(kind === 'image' ? 'referenceRemove' : 'referenceMediaRemove', accessibility) })}</div></li>`;
  }).join('');
  const group = (kind, title, help, accept) => {const values=restored[VIDEO_REFERENCE_FIELDS[kind]]||[],remaining=15-values.reduce((sum,id)=>sum+(Number(own(sources,id)?.duration)||0),0),locked=disabled||!canAddVideoReference(draft,kind)||remaining<2;return `<section class="cv-reference-media-group"><div class="cv-reference-heading" title="${esc(tr(help))}"><h3>${esc(tr(title))}</h3><span class="cv-tag">${esc(tr('referenceCount',{count:values.length,max:3}))}</span></div><p class="cv-muted cv-small cv-reference-help">${esc(tr(help))}</p><ol class="cv-reference-list">${renderRows(values,kind)}</ol><div class="cv-actions">${button('choose-reference-'+kind+'-asset',tr('chooseImageAsset'),{disabled:locked})}${button('choose-reference-'+kind+'-file',tr('browseImageFile'),{disabled:locked})}</div><input type="file" data-cv-upload="reference-${kind}" multiple accept="${accept}" hidden${locked?' disabled':''}></section>`;};
  return `<section class="cv-section cv-reference-inputs"><div class="cv-reference-heading"><h2>${esc(tr(multimodal?'referenceMaterials':'referenceImages'))}</h2><span class="cv-tag">${esc(tr('referenceCount', { count: multimodal?videoReferenceTotal(restored):ids.length, max: multimodal?12:9 }))}</span></div>${multimodal?`<p class="cv-muted cv-small cv-reference-help cv-reference-limits">${esc(tr('referenceMultimodalHelp'))}</p><div class="cv-reference-heading" title="${esc(tr('referenceInputsHelp'))}"><h3>${esc(tr('referenceImages'))}</h3><span class="cv-tag">${esc(tr('referenceCount',{count:ids.length,max:9}))}</span></div>`:''}<p class="cv-muted cv-small cv-reference-help">${esc(tr('referenceInputsHelp'))}</p><ol class="cv-reference-list">${renderRows(ids)}</ol><div class="cv-actions">${button('choose-reference-asset', tr('chooseImageAsset'), { disabled: disabled || full })}${button('choose-reference-file', tr('browseImageFile'), { disabled: disabled || full })}</div><input type="file" data-cv-upload="reference" multiple accept="image/png,image/jpeg,image/webp,image/avif" hidden${disabled || full ? ' disabled' : ''}><div class="cv-reference-sizing"${disabled ? ' inert' : ''}>${choices('refImageSize', tr('referenceSizing'), [{ value: 'match', label: tr('referenceSizeMatch') }, { value: 'max', label: tr('referenceSizeMax') }], restored.refImageSize || 'match')}</div>${multimodal?group('video','referenceVideos','referenceVideosHelp','video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,.m4v,.mkv,.avi')+group('audio','referenceAudios','referenceAudiosHelp','audio/wav,audio/mpeg,audio/flac,audio/ogg,audio/mp4,.wav,.mp3,.flac,.ogg,.oga,.opus,.m4a,.aac'):''}${typeof error === 'string' && error ? `<p class="cv-error" role="alert">${esc(error)}</p>` : ''}</section>`;
}
