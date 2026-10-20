import path from 'node:path';
import {VOICE_MODEL_DEFINITIONS,voiceModelFiles} from './voice-runtime.mjs';

const voiceBundles = Object.fromEntries(VOICE_MODEL_DEFINITIONS.map(item=>[item.bundleId,item]));
const fold = value => process.platform === 'win32' ? value.toLowerCase() : value;
const plain = value => value && typeof value === 'object' && !Array.isArray(value);
const localPath = value => typeof value === 'string' && path.isAbsolute(value) && !/[\x00-\x1f]/.test(value);
const inside = (root, file) => { const relative = path.relative(fold(path.resolve(root)), fold(path.resolve(file))); return relative && !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep); };

export const isVoiceHubBundle = id => Object.hasOwn(voiceBundles, id);

// Voice loads complete compatible snapshots from application-wide registered
// roots. Model Hub separately verifies a pinned publication in the selected
// Comfy environment. One cannot substitute for the other, so retain both facts.
export function attachVoiceHubAvailability(bundle, inventory, context = {}, checkedAt = '') {
  const mapping = voiceBundles[bundle.id];
  if (!mapping) return bundle;
  const {kind, modelId} = mapping, group = inventory?.[kind] || (kind === 'asr' ? inventory?.stt : null);
  // TTS exposes one independently inspected entry per selectable model. The
  // legacy group still describes the default 1.7B for older clients.
  const observed = inventory?.ttsModels?.find(item => item.modelId === modelId) || (group?.modelId === modelId ? group : null) || group?.models?.find(item => item.modelId === modelId && typeof item.modelReady === 'boolean');
  if (!plain(observed) || observed.modelId !== modelId) return { ...bundle, runtimeAvailability: { scope: 'application', modelId, status: 'unknown', ready: false, modelReady: false, runtimeReady: false, checkedAt, files: [], reason: 'Voice model inspection is unavailable.' } };
  const modelPath = localPath(observed.modelPath) ? path.resolve(observed.modelPath) : '';
  const modelRoot = localPath(observed.modelRoot) ? path.resolve(observed.modelRoot) : modelPath ? path.dirname(modelPath) : '';
  const pythonPath = localPath(observed.pythonPath) ? path.resolve(observed.pythonPath) : '';
  const files = observed.modelReady === true && modelPath && Array.isArray(observed.modelFiles) ? observed.modelFiles.filter(file => plain(file) && typeof file.relativePath === 'string' && !file.relativePath.includes('\\') && !file.relativePath.split('/').some(part => !part || part === '.' || part === '..') && localPath(file.path) && inside(modelPath, file.path) && fold(path.resolve(modelPath, ...file.relativePath.split('/'))) === fold(path.resolve(file.path)) && Number.isSafeInteger(file.sizeBytes) && file.sizeBytes > 0).map(file => ({ relativePath: file.relativePath, path: path.resolve(file.path), sizeBytes: file.sizeBytes })) : [];
  const modelReady = observed.modelReady === true && !!modelPath && voiceModelFiles(kind).every(relativePath=>files.some(file=>file.relativePath===relativePath));
  const runtimeReady = observed.runtimeReady === true && !!pythonPath;
  const ready = observed.ready === true && modelReady && runtimeReady;
  const roles = [...new Set((bundle.components || []).map(component => component.role))];
  const selectedFolders = roles.flatMap(role => context.folders?.[role] || []);
  const inSelectedEnvironment = !!modelPath && selectedFolders.some(folder => localPath(folder.path) && (fold(path.resolve(folder.path))===fold(modelPath)||inside(folder.path, modelPath)));
  const availability = { scope: 'application', modelId, status: ready ? 'ready' : modelReady ? 'runtime-missing' : 'model-missing', ready, modelReady, runtimeReady, modelPath, modelRoot, pythonPath, environmentId: typeof observed.environmentId === 'string' ? observed.environmentId : '', environmentName: typeof observed.environmentName === 'string' ? observed.environmentName : '', selectedEnvironmentId: context.environment?.id || '', selectedEnvironmentName: context.environment?.name || '', inSelectedEnvironment, verification: modelReady ? 'compatible-layout' : 'not-available', checkedAt, files, reason: typeof observed.reason === 'string' ? observed.reason : '' };
  return { ...bundle, runtimeAvailability: availability, components: (bundle.components || []).map(component => ({ ...component, variants: (component.variants || []).map(variant => {
    const file = modelReady && files.find(item => item.relativePath === variant.path);
    return { ...variant, ...(file ? { runtimePresence: { present: true, path: file.path, sizeBytes: file.sizeBytes, scope: 'application', inSelectedEnvironment, verification: 'compatible-layout', publishedIdentity: 'not-checked' } } : {}) };
  }) })) };
}
