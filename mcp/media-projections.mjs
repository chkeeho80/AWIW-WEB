import { assetSettings } from './asset-projections.mjs';

// Reuse the same bounded authoring record as Assets. Filenames, arbitrary
// workflow nodes and current model defaults never establish provenance.
export function imagePreviewGeneration(record) {
  if (!['image', 'image-edit'].includes(record?.kind)) return undefined;
  const settings = assetSettings(record.settings, record.kind);
  if (!settings) return undefined;
  const result = { kind: record.kind, evidence: record.settingsEvidence === 'retained-composer-save-receipt'
    || record.evidence === 'retained-composer-save-receipt' ? 'retained-composer-save-receipt' : 'recorded-authoring-settings' };
  const fields = ['recipeId', 'modelName', 'blend', 'fromCell', 'clipName1', 'clipName2', 'vaeName', 'width', 'height', 'prompt', 'negativePrompt',
    'engine', 'operation', 'replacementPrompt', 'scenePrompt', 'steps', 'seed', 'controlStrength', 'maskExpansion', 'feather', 'contextPadding'];
  for (const key of fields) if (settings[key] !== undefined && settings[key] !== '') result[key] = settings[key];
  for (const key of ['seed', 'steps', 'cfg', 'sampler', 'scheduler']) {
    if (settings.generation?.[key] !== undefined && settings.generation[key] !== '') result[key] = settings.generation[key];
  }
  // Keep the combined six-image JSON response within the host transport cap,
  // including worst-case JSON escapes, without silently claiming a full prompt.
  for (const key of ['prompt', 'negativePrompt', 'replacementPrompt', 'scenePrompt']) {
    if (typeof result[key] !== 'string') continue;
    if (result[key].length > 8000 || record.settings?.[key + 'Truncated'] === true) result[key + 'Truncated'] = true;
    result[key] = result[key].slice(0, 8000);
  }
  return result;
}

export function selectedImagePreview(value, assetId) {
  const preview = value?.preview;
  if (value?.assetId !== assetId || value.mediaType !== 'image' || value.fileVerified !== true
    || preview?.mimeType !== 'image/webp' || typeof preview.data !== 'string' || !preview.data.length
    || preview.data.length > 349528 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(preview.data)
    || !Number.isInteger(preview.width) || preview.width < 1 || preview.width > 768
    || !Number.isInteger(preview.height) || preview.height < 1 || preview.height > 768) {
    throw Object.assign(new Error('The selected image preview is invalid.'), { statusCode: 502 });
  }
  const bytes = Buffer.from(preview.data, 'base64');
  if (bytes.length > 256 * 1024 || bytes.toString('base64') !== preview.data
    || preview.bytes !== bytes.length) throw Object.assign(new Error('The selected image preview is invalid.'), { statusCode: 502 });
  return { type: 'image', mimeType: preview.mimeType, data: preview.data };
}
