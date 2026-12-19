import { createHash } from 'node:crypto';
import { basename, join } from 'node:path';
import { COMPONENT_ROLES } from './component-kinds.mjs';
import { containsPath, inspectDownloadDirectory, pathKey } from './download-routing.mjs';
import { DOWNLOAD_GROUPS } from '../shared/download-categories.js';

// Only established folder roles are reused. A generic Assets source is not a
// generation-model type, and model files are never inspected by setup.
const assetRoles = Object.freeze({ checkpoints: 'checkpoints', diffusion: 'diffusion_models', loras: 'loras' });
const assetFolders = DOWNLOAD_GROUPS.filter(group => assetRoles[group.id]);
const conventionalRoles = Object.freeze({
  checkpoints: 'checkpoints', diffusion_models: 'diffusion_models', unet: 'diffusion_models', loras: 'loras',
  vae: 'vae', vae_approx: 'vae_approx', text_encoders: 'text_encoders', clip: 'text_encoders',
  clip_vision: 'clip_vision', controlnet: 'controlnet', model_patches: 'model_patches',
  upscale_models: 'upscale_models', latent_upscale_models: 'latent_upscale_models', embeddings: 'embeddings',
  ipadapter: 'ipadapter', ip_adapter: 'ipadapter',
  ...Object.fromEntries(assetFolders.map(group => [group.folder.toLowerCase(), assetRoles[group.id]])),
});
const categoryFolders = [...new Set([...Object.keys(conventionalRoles), ...assetFolders.map(group => group.folder)])];
const uniqueComponentRoles = Object.freeze({
  'clip-vision': 'clip_vision', controlnet: 'controlnet', 'model-patch': 'model_patches', embedding: 'embeddings',
});
const allowedSource = source => source && (!source.sourceKind || ['models', 'components'].includes(source.sourceKind));

export async function discoverManagedComfyModelPaths({ sources = [], componentRoots = [] } = {}) {
  const folders = [], skipped = [], registered = new Map(), typed = new Map(), checked = new Map();
  const skip = (path, reason) => { if (!skipped.some(item => item.path === path && item.reason === reason)) skipped.push({ path: typeof path === 'string' ? path : '', reason }); };
  async function directory(path) {
    if (!checked.has(path)) checked.set(path, (async () => {
      try { const value = await inspectDownloadDirectory(path); return value.absent.length ? null : value.directory; }
      catch { return null; }
    })());
    return checked.get(path);
  }
  for (const source of Array.isArray(sources) ? sources : []) {
    if (!allowedSource(source) || typeof source.id !== 'string' || !source.id) continue;
    const path = await directory(source.path);
    if (!path) { skip(source.path, 'The registered model folder is unavailable or unsafe.'); continue; }
    registered.set(source.id, { ...source, path });
  }
  for (const root of Array.isArray(componentRoots) ? componentRoots : []) {
    const source = registered.get(root?.sourceId);
    if (!source || typeof root.path !== 'string' || !containsPath(source.path, root.path)) {
      skip(root?.path, 'The component folder is outside its registered model source.'); continue;
    }
    const path = await directory(root.path);
    if (!path) { skip(root.path, 'The registered component folder is unavailable or unsafe.'); continue; }
    typed.set(pathKey(path), { ...root, path });
  }
  function add(path, source) {
    const name = basename(path).toLowerCase(), explicit = typed.get(pathKey(path));
    let role = conventionalRoles[name];
    if (explicit) {
      if (role && COMPONENT_ROLES[name] !== explicit.kind) {
        skip(path, 'The component kind conflicts with its conventional folder role.'); return false;
      }
      role ||= uniqueComponentRoles[explicit.kind];
    }
    if (!role) return false;
    if (!folders.some(folder => pathKey(folder.path) === pathKey(path) && folder.role === role)) folders.push({ path, role, sourceId: source.id });
    return true;
  }
  for (const source of registered.values()) {
    let mapped = add(source.path, source);
    // Probe a fixed set of category folders, never enumerate model files or
    // infer a family's loader from filenames or metadata.
    for (const base of [source.path, join(source.path, 'models')]) {
      for (const name of categoryFolders) {
        const path = await directory(join(base, name));
        if (path) mapped = add(path, source) || mapped;
      }
    }
    if (!mapped && ![...typed.values()].some(root => root.sourceId === source.id)) skip(source.path, 'No explicit or conventional model folder role was found.');
  }
  for (const root of typed.values()) {
    if (!add(root.path, registered.get(root.sourceId))) skip(root.path, 'This component kind needs a conventional folder role before reuse.');
  }
  folders.sort((a, b) => pathKey(a.path).localeCompare(pathKey(b.path), 'en') || a.role.localeCompare(b.role, 'en'));
  skipped.sort((a, b) => a.path.localeCompare(b.path, 'en') || a.reason.localeCompare(b.reason, 'en'));
  const content = folders.length ? '# AWIW managed model paths v1\n' + folders.map((folder, index) =>
    `awiw_assets_${String(index + 1).padStart(4, '0')}:\n  base_path: ${JSON.stringify(folder.path.replaceAll('\\', '/'))}\n  ${folder.role}: "."\n`).join('') : '';
  return { content, folders, skipped, digest: createHash('sha256').update(content).digest('hex') };
}
