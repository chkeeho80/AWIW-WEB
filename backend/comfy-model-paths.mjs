import { createHash } from 'node:crypto';
import { lstat, mkdir, opendir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const MAX_CONFIG_BYTES = 1024 * 1024;
const categoryName = /^[a-z][a-z0-9_-]{0,63}$/i;
const excluded = new Set(['custom_nodes', 'datasets', 'input', 'output', 'temp', 'user', 'web', 'node_modules', 'models', 'base_path', 'is_default']);
const aliases = new Map([['clip', 'text_encoders'], ['unet', 'diffusion_models'], ['t2i_adapter', 'controlnet']]);
const fallbackCategories = [
  'checkpoints', 'configs', 'loras', 'vae', 'text_encoders', 'clip', 'diffusion_models', 'unet',
  'clip_vision', 'style_models', 'embeddings', 'diffusers', 'vae_approx', 'controlnet', 't2i_adapter',
  'gligen', 'upscale_models', 'latent_upscale_models', 'hypernetworks', 'photomaker', 'classifiers',
  'model_patches', 'audio_encoders', 'background_removal', 'frame_interpolation', 'geometry_estimation',
  'optical_flow', 'detection', 'sam3',
];
const allowedCategory = value => categoryName.test(value) && !excluded.has(value.toLowerCase());
const canonicalCategory = value => aliases.get(value.toLowerCase()) || (fallbackCategories.includes(value.toLowerCase()) ? value.toLowerCase() : value);
const inside = (root, path) => { const rel = relative(root, path); return rel && !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep); };

async function boundedText(path) {
  const info = await stat(path);
  if (!info.isFile() || info.size > MAX_CONFIG_BYTES) throw fail(413, 'The model path configuration is too large to inspect.');
  return readFile(path, 'utf8');
}

// Read only the literal mapping/block-scalar subset used by Comfy's example and
// generated files. Unfamiliar YAML remains an external file, never rewritten.
function scalar(text) {
  let quote = '', value = text.trim();
  for (let index = 0; index < value.length; index++) {
    const char = value[index];
    if (quote) {
      if (char === '\\' && quote === '"') index++;
      else if (char === quote) {
        if (quote === "'" && value[index + 1] === "'") index++;
        else quote = '';
      }
    } else if (char === '"' || char === "'") quote = char;
    else if (char === '#' && (index === 0 || /\s/.test(value[index - 1]))) { value = value.slice(0, index).trim(); break; }
  }
  if (value.startsWith('"')) return JSON.parse(value);
  if (value.startsWith("'")) {
    const match = value.match(/^'((?:[^']|'')*)'(?:\s+#.*)?$/);
    if (!match) throw new Error('Unsupported quoted value');
    return match[1].replaceAll("''", "'");
  }
  if (!value || /^[&*!\[\]{}]/.test(value)) throw new Error('Unsupported YAML value');
  return value;
}

function literalSections(text, { example = false } = {}) {
  const sections = [];
  let current, block;
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = example ? raw.replace(/^# ?/, '') : raw;
    if (!line.trim() || line.trimStart().startsWith('#')) continue;
    const indent = line.length - line.trimStart().length;
    const top = line.match(/^([A-Za-z][A-Za-z0-9_-]*)\s*:\s*(?:#.*)?$/);
    if (top) { current = { name: top[1], values: new Map() }; sections.push(current); block = null; continue; }
    if (!current || (example && current.name !== 'comfyui')) continue;
    if (block && indent > block.indent) { block.values.push(scalar(line.trim())); continue; }
    block = null;
    const pair = line.match(/^\s+([A-Za-z][A-Za-z0-9_-]*)\s*:\s*(.*?)\s*$/);
    if (!pair) { if (example) continue; throw new Error('Unsupported YAML structure'); }
    const [, key, value] = pair;
    if (current.values.has(key)) throw new Error('Duplicate model-path mapping');
    if (/^\|[-+]?(?:\s+#.*)?$/.test(value)) {
      const values = []; current.values.set(key, values); block = { indent, values };
    } else current.values.set(key, scalar(value));
  }
  return sections;
}

function relativeModelPath(value) {
  const path = value.replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/+$/, '');
  const parts = path.split('/');
  if (!parts.length || parts.some(part => !categoryName.test(part) || excluded.has(part.toLowerCase()) && part.toLowerCase() !== 'models')) return null;
  return parts[0] === 'models' ? parts.slice(1).join('/') || null : path;
}

async function directoryNames(folder) {
  const names = [];
  let examined = 0;
  const directory = await opendir(folder);
  for await (const entry of directory) {
    if (++examined > 4096) throw fail(400, 'This folder has too many entries. Choose a models root with category folders.');
    if (entry.isDirectory() || entry.isSymbolicLink() && (await stat(join(folder, entry.name)).catch(() => null))?.isDirectory()) names.push(entry.name);
  }
  return names;
}

async function installedMappings(env) {
  const mappings = new Map();
  const add = (category, path) => {
    if (!allowedCategory(category) || !path) return;
    mappings.set(process.platform === 'win32' ? path.toLowerCase() : path, canonicalCategory(category));
  };
  for (const name of fallbackCategories) add(name, name);
  const installed = await directoryNames(join(env.root, 'models')).catch(error => {
    if (['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM'].includes(error.code)) return [];
    throw error;
  });
  for (const name of installed) add(name, name);
  const text = await boundedText(join(env.root, 'extra_model_paths.yaml.example')).catch(() => '');
  let sections = [];
  try { sections = literalSections(text, { example: true }); } catch { /* Use installed folders and known categories. */ }
  for (const section of sections.filter(section => section.name === 'comfyui')) {
    for (const [category, values] of section.values) {
      if (!allowedCategory(category)) continue;
      for (const path of Array.isArray(values) ? values : [values]) {
        if (typeof path === 'string') add(category, relativeModelPath(path));
      }
    }
  }
  return mappings;
}

async function isModelDirectory(root, relativePath) {
  // Comfy supports directory links. Only inspect their metadata; never scan
  // their contents or recursively follow a link while generating the mapping.
  return Boolean((await stat(join(root, ...relativePath.split('/'))).catch(() => null))?.isDirectory());
}

function expandBase(value, yamlPath) {
  if (typeof value !== 'string') return '';
  let base = value.replace(/^~(?=$|[\\/])/, homedir());
  base = base.replace(/\$\{([^}]+)\}|\$([A-Za-z_][A-Za-z0-9_]*)|%([^%]+)%/g,
    (whole, braces, bare, windows) => process.env[braces || bare || windows] ?? whole);
  if (/\$\{|\$[A-Za-z_]|%[^%]+%/.test(base)) return '';
  return resolve(dirname(yamlPath), base);
}

const mappingIdentity = (category, path) => `${category}\0${process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path)}`;
const mappingValues = value => (Array.isArray(value) ? value : [value]).flatMap(item => typeof item === 'string' ? item.split(/\r?\n/).filter(Boolean) : []);

export async function describeModelPathConfig(path, { managedDirectory = '', modelMappings = null } = {}) {
  const descriptor = { path, managed: false, folder: '', folders: [], categories: [], exists: false, readable: false, parsed: false, completeRootMapping: false };
  let text;
  try { text = await boundedText(path); descriptor.exists = true; descriptor.readable = true; }
  catch (error) { descriptor.exists = !['ENOENT', 'ENOTDIR'].includes(error.code); return descriptor; }
  let sections;
  try { sections = literalSections(text); } catch { return descriptor; }
  if (!sections.length) return descriptor;
  const categories = new Set(), folders = new Set(), represented = new Set();
  for (const section of sections) {
    const entries = [...section.values].filter(([name]) => allowedCategory(name) && !['base_path', 'is_default'].includes(name));
    if (!entries.length) continue;
    entries.forEach(([name]) => categories.add(canonicalCategory(name)));
    const base = expandBase(section.values.get('base_path'), path);
    if (base) {
      const paths = entries.flatMap(([, value]) => mappingValues(value));
      const installRoot = paths.every(value => typeof value === 'string' && /^models[\\/]/.test(value));
      folders.add(installRoot ? join(base, 'models') : base);
      for (const [category, value] of entries) {
        for (const child of mappingValues(value)) represented.add(mappingIdentity(canonicalCategory(category), resolve(base, child)));
      }
    }
  }
  descriptor.parsed = true;
  descriptor.categories = [...categories].sort();
  descriptor.folders = [...folders];
  descriptor.folder = descriptor.folders.length === 1 ? descriptor.folders[0] : '';
  if (managedDirectory && sections.length === 1 && sections[0].name === 'awiw_models') {
    const [actual, managed] = await Promise.all([realpath(path).catch(() => ''), realpath(managedDirectory).catch(() => '')]);
    descriptor.managed = Boolean(actual && managed && inside(managed, actual));
  }
  if (modelMappings && descriptor.folder) {
    // A base_path alone does not mean the entire model root is linked. Compare
    // the current directory plan, including newly added folders, before the UI
    // can reuse this config when clearing a models-directory replacement.
    const plan = await modelPathPlan(descriptor.folder, modelMappings).catch(() => null);
    descriptor.completeRootMapping = Boolean(plan && [...plan.groups].every(([category, paths]) =>
      paths.every(child => represented.has(mappingIdentity(category, resolve(plan.folder, child))))));
  }
  return descriptor;
}

export async function inspectComfyModelPaths(env, config = {}, { managedDirectory = '' } = {}) {
  const automaticPath = join(env.root, 'extra_model_paths.yaml');
  const modelMappings = await installedMappings(env).catch(() => null);
  const automatic = await describeModelPathConfig(automaticPath, { modelMappings });
  const paths = [...new Set((Array.isArray(config.extraModelPathsConfigs) ? config.extraModelPathsConfigs : []).filter(path => typeof path === 'string' && path))];
  return {
    defaultModelsDirectory: join(env.root, 'models'),
    automaticConfigs: automatic.exists ? [automatic] : [],
    configs: await Promise.all(paths.map(path => describeModelPathConfig(path, { managedDirectory, modelMappings }))),
  };
}

async function modelPathPlan(selectedFolder, mappings) {
  if (!isAbsolute(selectedFolder)) throw fail(400, 'Use a full folder path.');
  let folder = await realpath(selectedFolder).catch(() => { throw fail(400, 'The selected folder does not exist.'); });
  if (!(await stat(folder)).isDirectory()) throw fail(400, 'Choose a models root folder.');
  const collect = async root => {
    const groups = new Map();
    for (const [path, category] of mappings) {
      if (!await isModelDirectory(root, path)) continue;
      if (!groups.has(category)) groups.set(category, []);
      groups.get(category).push(path);
    }
    return groups;
  };
  let groups = await collect(folder);
  if (!groups.size && await isModelDirectory(folder, 'models')) {
    folder = await realpath(join(folder, 'models'));
    groups = await collect(folder);
  }
  if (!groups.size) throw fail(400, 'No ComfyUI model category folders were found. Choose a models root folder or ComfyUI installation folder.');
  const categories = [...groups.keys()].sort();
  return { folder, groups, categories };
}

export async function createComfyModelPathConfig(env, selectedFolder, { managedDirectory } = {}) {
  const { folder, groups, categories } = await modelPathPlan(selectedFolder, await installedMappings(env));
  const lines = ['# AWIW model paths v1', 'awiw_models:', `  base_path: ${JSON.stringify(folder.replaceAll('\\', '/'))}`];
  for (const category of categories) {
    const paths = [...new Set(groups.get(category))].sort();
    if (paths.length === 1) lines.push(`  ${category}: ${JSON.stringify(paths[0])}`);
    else lines.push(`  ${category}: |`, ...paths.map(path => `    ${path}`));
  }
  const content = lines.join('\n') + '\n';
  const digest = createHash('sha256').update(content).digest('hex').slice(0, 24);
  const path = join(managedDirectory, `models-${digest}.yaml`);
  await mkdir(managedDirectory, { recursive: true });
  let reused = false;
  try { await writeFile(path, content, { flag: 'wx' }); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const entry = await lstat(path);
    if (!entry.isFile() || entry.isSymbolicLink()) throw fail(409, 'The generated model path configuration is not an ordinary file. It was preserved.');
    if (await boundedText(path) !== content) throw fail(409, 'An existing generated model path configuration was edited. It was preserved; choose a different configuration.');
    reused = true;
  }
  return { path, managed: true, folder, folders: [folder], categories, exists: true, readable: true, parsed: true, completeRootMapping: true, reused };
}
