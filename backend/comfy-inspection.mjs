import { opendir, open, realpath, stat } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const inside = (root, value) => {
  const child = relative(root, value);
  return child === '' || child !== '..' && !child.startsWith('..' + sep) && !isAbsolute(child);
};
const fullPath = (value, label) => {
  if (typeof value !== 'string' || !value.trim() || value.length > 32768 || !isAbsolute(value) || /[\u0000-\u001f\u007f]/.test(value) || /^\\\\[?.]\\/.test(value)) throw fail(400, `Choose an absolute ${label} path without control characters or device paths.`);
  return resolve(value);
};
const defaultFileSystem = { opendir, open, realpath, stat };
const localPath = value => {
  if (typeof value !== 'string' || !value.isWellFormed() || /[\p{Cc}\p{Cf}]/u.test(value)
    || /^(?:\\\\|\/\/)/.test(value) || !isAbsolute(value)
    || process.platform === 'win32' && !/^[A-Za-z]:[\\/]/.test(value))
    throw fail(400, 'Choose a local installation and Python executable without network or device paths.');
  return value;
};
const scriptsToInspect = ['run_nvidia_gpu.bat', 'run_nvidia_gpu_fast_fp16_accumulation.bat', 'run_cpu.bat', 'run_amd_gpu.bat', 'run.bat', 'start.bat', 'run.sh', 'start.sh'];
const MAX_PACKAGES = 512, MAX_DIRECTORY_ENTRIES = 2048, MAX_SCRIPT_BYTES = 32768;

// Inspection uses only bounded filesystem reads. No Python, shell, Git, or
// candidate-owned configuration code is executed to discover an installation.
export async function inspectComfyInstallation(options = {}, fileSystem = defaultFileSystem) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) throw fail(400, 'Provide a ComfyUI folder to inspect.');
  // The second argument is an internal test seam, never supplied by an HTTP
  // adapter. Browser inspection keeps its existing path behavior by default.
  const { opendir, open, realpath, stat } = fileSystem;
  const { path: selected, python: explicitPython, localOnly = false } = options;
  const requested = fullPath(selected, 'ComfyUI folder');
  let selectedPath, selectedInfo, selectedPython;
  if (localOnly) localPath(requested);
  try { selectedPath = await realpath(requested); }
  catch { throw fail(404, 'The selected ComfyUI folder is unavailable.'); }
  if (localOnly) localPath(selectedPath);
  if (localOnly && explicitPython != null && explicitPython !== '') {
    const requestedPython = localPath(fullPath(explicitPython, 'Python executable'));
    try { selectedPython = await realpath(requestedPython); }
    catch { throw fail(400, 'The selected Python executable is unavailable or is not a file.'); }
    localPath(selectedPython);
  }
  try { selectedInfo = await stat(selectedPath); }
  catch { throw fail(404, 'The selected ComfyUI folder is unavailable.'); }
  if (!selectedInfo.isDirectory()) throw fail(400, 'Choose a ComfyUI folder, not a file.');
  const issues = [], issue = (code, message) => { if (!issues.some(item => item.code === code && item.message === message)) issues.push({ code, message }); };
  async function pythonFile(file) {
    let canonical = file;
    if (localOnly) {
      localPath(file);
      try { canonical = await realpath(file); } catch { return null; }
      localPath(canonical);
    }
    return await stat(canonical).then(info => info.isFile()).catch(() => false) ? canonical : null;
  }

  async function containedFile(file, scope) {
    try {
      const canonical = await realpath(file);
      if (localOnly) localPath(canonical);
      if (!inside(scope, canonical)) { issue('linked-file-outside-installation', `Skipped a linked file outside the inspected installation: ${file}`); return null; }
      return (await stat(canonical)).isFile() ? canonical : null;
    } catch (error) {
      if (error.statusCode === 400) throw error;
      if (!['ENOENT','ENOTDIR'].includes(error.code)) issue('file-unreadable', `Could not inspect ${file}.`);
      return null;
    }
  }
  async function boundedText(file, scope, maximum) {
    const canonical = await containedFile(file, scope); if (!canonical) return null;
    let handle;
    try {
      handle = await open(canonical, 'r');
      // FileHandle.read keeps this bounded even if a file grows after stat.
      const buffer = Buffer.alloc(maximum + 1); let offset = 0;
      while (offset < buffer.length) {
        const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, offset);
        if (!bytesRead) break;
        offset += bytesRead;
      }
      return { text: buffer.subarray(0, Math.min(offset, maximum)).toString('utf8'), truncated: offset > maximum };
    } catch { issue('file-unreadable', `Could not read ${file}.`); return null; }
    finally { await handle?.close(); }
  }

  let root = selectedPath, portableParent = '';
  if (!await containedFile(join(root, 'main.py'), root)) {
    const nested = join(selectedPath, 'ComfyUI');
    let canonical;
    try { canonical = await realpath(nested); } catch { /* The selected folder is not a portable parent. */ }
    if (localOnly && canonical) localPath(canonical);
    if (!canonical || !inside(selectedPath, canonical) || !await containedFile(join(canonical, 'main.py'), canonical)) throw fail(400, 'Choose the folder containing ComfyUI main.py, or its portable parent folder.');
    root = canonical; portableParent = selectedPath;
  }
  if (!portableParent && basename(root).toLowerCase() === 'comfyui') {
    const parent = dirname(root);
    if (await pythonFile(join(parent, 'python_embeded', 'python.exe')) || await pythonFile(join(parent, 'python_embedded', 'python.exe'))) portableParent = parent;
  }

  const candidates = [], candidatePaths = new Set();
  async function candidate(file, source) {
    const path = await pythonFile(resolve(file));
    if (!path) return false;
    const key = process.platform === 'win32' ? path.toLowerCase() : path;
    if (!candidatePaths.has(key)) { candidatePaths.add(key); candidates.push({ path, source }); }
    return true;
  }
  if (explicitPython != null && explicitPython !== '') {
    const explicit = selectedPython || fullPath(explicitPython, 'Python executable');
    if (!await candidate(explicit, 'explicit')) throw fail(400, 'The selected Python executable is unavailable or is not a file.');
  }
  if (portableParent && process.platform === 'win32') {
    await candidate(join(portableParent, 'python_embeded', 'python.exe'), 'portable');
    await candidate(join(portableParent, 'python_embedded', 'python.exe'), 'portable');
  }
  let hasVenv = false;
  for (const name of ['.venv','venv']) {
    const locations = process.platform === 'win32' ? ['Scripts/python.exe'] : ['bin/python','bin/python3'];
    for (const location of locations) if (await candidate(join(root, name, ...location.split('/')), name)) hasVenv = true;
  }
  const chosen = candidates[0];
  if (!chosen) issue('python-not-found', 'No Python interpreter was found in the standard environment locations. Select the interpreter used by this ComfyUI installation.');
  else if (!explicitPython && new Set(candidates.map(item => item.source)).size > 1) issue('multiple-python-environments', 'Several Python environments were found. Confirm which interpreter this installation uses before starting it.');
  const installationType = portableParent ? 'portable' : hasVenv ? 'venv' : 'manual';

  const versionFile = await boundedText(join(root, 'comfyui_version.py'), root, 65536);
  if (versionFile?.truncated) issue('version-file-truncated', 'The version file exceeded the inspection size limit.');
  const version = versionFile?.text.match(/^\s*__version__\s*=\s*['"]([^'"\r\n]{1,100})['"]/m)?.[1] || '';
  const paths = { models: join(root, 'models'), input: join(root, 'input'), output: join(root, 'output'), user: join(root, 'user'), customNodes: join(root, 'custom_nodes'), extraModelConfigs: [] };
  for (const name of ['extra_model_paths.yaml','extra_model_paths.yml']) {
    const file = join(root, name);
    if (await containedFile(file, root)) paths.extraModelConfigs.push({ path: file, resolved: false });
  }
  if (paths.extraModelConfigs.length) issue('external-paths-not-resolved', 'An extra model paths configuration exists. This inspection lists default folders only; external model and custom-node paths have not been resolved.');

  const packages = []; let truncated = false, customNodesAvailable = false;
  try {
    const canonical = await realpath(paths.customNodes);
    if (localOnly) localPath(canonical);
    if (!inside(root, canonical)) issue('custom-nodes-outside-installation', 'The custom_nodes folder links outside this installation and was not traversed.');
    else {
      const directory = await opendir(canonical); let examined = 0; customNodesAvailable = true;
      for await (const entry of directory) {
        if (++examined > MAX_DIRECTORY_ENTRIES) { truncated = true; break; }
        if (entry.name.startsWith('.') || entry.name === '__pycache__') continue;
        if (!entry.isDirectory() && !entry.isSymbolicLink() && !/\.py(?:\.disabled)?$/i.test(entry.name)) continue;
        if (packages.length >= MAX_PACKAGES) { truncated = true; break; }
        packages.push({ name: entry.name, disabled: entry.name.endsWith('.disabled'), ...(entry.isSymbolicLink() ? { linked: true } : {}) });
      }
    }
  } catch (error) {
    if (error.statusCode === 400) throw error;
    if (['ENOENT','ENOTDIR'].includes(error.code)) issue('custom-nodes-not-found', 'No custom_nodes folder was found in the selected installation.');
    else issue('custom-nodes-unreadable', 'The custom_nodes folder could not be read.');
  }
  packages.sort((first, second) => first.name.localeCompare(second.name));
  if (truncated) issue('custom-nodes-truncated', 'The custom-node inventory reached the inspection limit; its count is a lower bound.');

  const scripts = [], scriptRoots = [...new Set([portableParent, root].filter(Boolean))];
  for (const location of scriptRoots) for (const name of scriptsToInspect) {
    if (scripts.length >= 8) break;
    const file = join(location, name), content = await boundedText(file, location, MAX_SCRIPT_BYTES);
    if (content) scripts.push({ name, path: file, ...content });
  }
  if (scripts.length) issue('launch-settings-not-imported', 'Existing launch scripts were read as text only. The displayed host, port, flags and folder paths are defaults; script-specific settings have not been applied.');
  return {
    selectedPath, root, installationType, version,
    python: { path: chosen?.path || '', source: chosen?.source || '', exists: Boolean(chosen), candidates },
    paths, customNodes: { total: packages.length, disabled: packages.filter(item => item.disabled).length, packages, truncated, available: customNodesAvailable },
    launch: { host: '127.0.0.1', port: 8188, flags: [], scripts }, issues,
  };
}
