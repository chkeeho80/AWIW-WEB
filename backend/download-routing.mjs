import { promises as fs } from 'node:fs';
import path from 'node:path';
import { FAMILY_ORDER } from '../shared/model-families.js';
import { DOWNLOAD_GROUPS, HUB_DOWNLOAD_ROLES, downloadCategory } from '../shared/download-categories.js';
import { fail } from './civitai-client.mjs';
import { containsPath, pathKey } from './file-paths.mjs';
import { isPlainObject as plainObject } from './plain-values.mjs';
import { MODEL_EXTENSIONS } from './metadata.mjs';
export { containsPath, pathKey };

const groups = new Map(DOWNLOAD_GROUPS.map(group => [group.id, group]));
const categories = new Set(Object.entries(FAMILY_ORDER).flatMap(([group, families]) => families.filter(family => family !== 'OTHER').map(family => `${group}:${family}`)));

export function validateDownloadPath(value, { empty = false } = {}) {
  if (typeof value !== 'string' || value.length > 4096) throw fail(400, 'Download folders must be absolute paths of at most 4096 characters.');
  const folder = value.trim();
  if (!folder && empty) return '';
  if (!folder || !path.isAbsolute(folder) || /[\u0000-\u001f\u007f]/.test(folder) || /^\\\\[?.]\\/.test(folder)) throw fail(400, 'Choose an absolute download folder without control characters or device paths.');
  const root = path.parse(folder).root, parts = folder.slice(root.length).split(/[\\/]/).filter(Boolean);
  if (parts.some(part => part === '..' || part === '.' || /[<>:"|?*]/.test(part) || /[. ]$/.test(part) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part))) throw fail(400, 'Download folders cannot contain traversal, reserved names, or unsafe path characters.');
  return path.resolve(folder);
}

export function validateDownloadRouting(value) {
  if (!plainObject(value) || Object.keys(value).some(key => !['defaultPath', 'kinds', 'categories', 'hub'].includes(key))) throw fail(400, 'Download routing must contain only defaultPath, kinds, categories, and hub.');
  const output = { defaultPath: validateDownloadPath(value.defaultPath === undefined ? '' : value.defaultPath, {empty:true}), kinds:{}, categories:{} };
  for (const [field, allowed] of [['kinds', new Set(groups.keys())], ['categories', categories], ['hub', new Set(HUB_DOWNLOAD_ROLES.map(role => role.id))]]) {
    const entries = value[field] === undefined ? {} : value[field];
    if (!plainObject(entries) || Object.keys(entries).length > allowed.size || Object.keys(entries).some(key => !allowed.has(key))) throw fail(400, `Download routing contains an invalid ${field} rule.`);
    const result = {};
    for (const [key, folder] of Object.entries(entries)) { const normalized = validateDownloadPath(folder, {empty:true}); if (normalized) result[key] = normalized; }
    if (field !== 'hub' || Object.keys(result).length) output[field] = result;
  }
  if (JSON.stringify(output).length > 60 * 1024) throw fail(413, 'Download routing is too large.');
  return output;
}

// What a model page ships: the model, or the settings, words, workflows and pictures that go with it. Never a program.
const SHIPPED = new Set([...MODEL_EXTENSIONS, '.onnx', '.zip', '.yaml', '.yml', '.json', '.txt', '.png', '.jpg', '.jpeg', '.webp']);

export function safeDownloadFilename(filename) {
  if (typeof filename !== 'string' || !filename || filename.length > 255 || filename === '.' || filename === '..' || path.basename(filename) !== filename || /[<>:"/\\|?*\u0000-\u001f\u007f]/.test(filename) || /[. ]$/.test(filename) || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(filename)) throw fail(400, 'The provider filename cannot be used safely.');
  return filename;
}

export function routeDownload({ version, file, routing, fallbackPath, modelDefaults, sources = [], sourceId = '', destinationPath = '' }) {
  const {group, family} = downloadCategory(version, file), filename = safeDownloadFilename(file?.name);
  if (!SHIPPED.has(path.extname(filename).toLowerCase())) throw fail(400, `This is not a model or a file that goes with one, so it is not downloaded: ${filename}`);
  let directory, registrationRoot, rule;
  if (sourceId && destinationPath) throw fail(400, 'Choose either a registered destination or a one-time download folder.');
  if (destinationPath) {
    directory = registrationRoot = validateDownloadPath(destinationPath); rule = 'one-time';
  } else if (sourceId) {
    const source = sources.find(source => source.id === sourceId);
    if (!source) throw fail(400, 'Select a registered destination model folder.');
    directory = registrationRoot = validateDownloadPath(source.path); rule = 'manual';
  } else {
    const exact = routing.categories[`${group}:${family}`], kind = routing.kinds[group];
    if (exact) { directory = registrationRoot = exact; rule = 'category'; }
    else if (kind) { registrationRoot = kind; directory = family === 'OTHER' ? kind : path.join(kind, family); rule = 'kind'; }
    else {
      if (!routing.defaultPath && modelDefaults?.available === false) throw fail(409, modelDefaults.reason === 'builtin-not-registered' ? 'Prepare the built-in ComfyUI in Launcher before downloading automatically, or choose a download folder.' : 'The built-in ComfyUI model folder cannot be resolved. Check its model directory in Launcher or choose a download folder.');
      registrationRoot = routing.defaultPath || modelDefaults?.root || fallbackPath;
      const normalize = value => String(value || '').toLowerCase().replace(/[\s_-]+/g, '');
      const metadataRoles = { vae:'vae', textencoder:'text_encoders', clipvision:'clip_vision', controlnet:'controlnet', embedding:'embeddings', textualinversion:'embeddings', upscaler:'upscale_models' };
      const role = metadataRoles[normalize(file.type)] || metadataRoles[normalize(version.type)];
      const native = !routing.defaultPath && (group === 'other' && role ? modelDefaults?.hub?.[role] : modelDefaults?.groups?.[group]);
      directory = path.join(native || path.join(registrationRoot, groups.get(group).folder), ...(family === 'OTHER' ? [] : [family])); rule = 'default';
    }
  }
  directory = validateDownloadPath(directory);
  const target = path.join(directory, filename), source = sources.find(source => containsPath(source.path, target));
  return {versionId:version.id, fileId:file.id, group, family, rule, directory, filename, path:target, ...(source ? {sourceId:source.id} : {}), registrationRoot};
}

const missing = error => error.code === 'ENOENT';
const sameIdentity = (before, after) => before.dev === after.dev && before.ino === after.ino;

// Inspect every existing component, including ancestors of a custom destination.
// Missing components are recorded but never created by settings or planning.
export function createDownloadDirectoryInspector({ fileSystem = fs } = {}) {
  // One read inspection may compare many files under the same directory tree.
  // Share ancestor evidence only within that inspection, never between requests
  // or across a download's later write admission/revalidation.
  const components = new Map(), canonical = new Map();
  function component(current) {
    const key = pathKey(current);
    if (!components.has(key)) components.set(key, (async () => {
      const before = await fileSystem.lstat(current, {bigint:true}).catch(error => { if (missing(error)) return null; throw error; });
      if (!before) return null;
      if (before.isSymbolicLink() || !before.isDirectory()) throw fail(409, 'Download folders must be real directories without symbolic links or junctions.');
      const after = await fileSystem.lstat(current, {bigint:true});
      if (!sameIdentity(before, after) || after.isSymbolicLink() || !after.isDirectory()) throw fail(409, 'The destination folder changed. Review its path before downloading.');
      return {path:current, dev:before.dev, ino:before.ino};
    })());
    return components.get(key);
  }
  return async function inspect(value) {
    const directory = validateDownloadPath(value), root = path.parse(directory).root, entries = [], absent = [];
    let current = root, hasMissing = false;
    for (const part of ['', ...directory.slice(root.length).split(path.sep).filter(Boolean)]) {
      if (part) current = path.join(current, part);
      if (hasMissing) { absent.push(current); continue; }
      const entry = await component(current);
      if (!entry) { hasMissing = true; absent.push(current); continue; }
      entries.push(entry);
    }
    const deepest = entries.at(-1), key = deepest && pathKey(deepest.path);
    if (deepest && !canonical.has(key)) canonical.set(key, fileSystem.realpath(deepest.path));
    if (!deepest) throw fail(409, 'This drive is not connected. Connect it or choose a folder on another drive.');
    if (pathKey(await canonical.get(key)) !== key) throw fail(409, 'Download folders must be real directories without symbolic links or junctions.');
    return {directory, entries, absent};
  };
}

export const inspectDownloadDirectory = value => createDownloadDirectoryInspector()(value);

export async function assertDownloadDirectory(snapshot) {
  for (const entry of snapshot.entries) {
    const info = await fs.lstat(entry.path, {bigint:true}).catch(error => { if (missing(error)) return null; throw error; });
    if (!info || !info.isDirectory() || info.isSymbolicLink() || !sameIdentity(entry, info)) throw fail(409, 'The destination folder changed during the download.');
  }
  const deepest = snapshot.entries.at(-1);
  if (!deepest || pathKey(await fs.realpath(deepest.path)) !== pathKey(deepest.path)) throw fail(409, 'The destination folder changed during the download.');
}

export async function createDownloadDirectory(snapshot) {
  const checked = {directory:snapshot.directory, entries:[...snapshot.entries], absent:[]};
  await assertDownloadDirectory(checked);
  for (const directory of snapshot.absent) {
    await assertDownloadDirectory(checked);
    try { await fs.mkdir(directory); } catch (error) { if (error.code !== 'EEXIST') throw error; }
    const current = await inspectDownloadDirectory(directory);
    await assertDownloadDirectory(checked);
    if (current.absent.length) throw fail(409, 'The destination folder changed while being created.');
    checked.entries = current.entries;
  }
  await assertDownloadDirectory(checked);
  return checked;
}

export function downloadRegistrationRoot(plan, sources) {
  const covering = sources.find(source => containsPath(source.path, plan.directory));
  if (covering) return {source:covering};
  // A configured root may contain separately registered category folders. Pick
  // the highest ancestor on this destination's branch that does not overlap.
  let candidate = plan.registrationRoot;
  while (sources.some(source => containsPath(candidate, source.path))) {
    const relative = path.relative(candidate, plan.directory), next = relative.split(path.sep)[0];
    if (!next || next === '..') throw fail(409, 'This destination overlaps existing model folders. Choose a folder outside those sources.');
    candidate = path.join(candidate, next);
  }
  return {path:candidate};
}
