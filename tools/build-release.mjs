import { constants } from 'node:fs';
import { copyFile, lstat, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { fileDigest } from './development-artifacts.mjs';
import { assertUnlinkedPath, containedPath, ensureDevelopmentDirectory, workspaceRoot } from './development-paths.mjs';

export const releasePolicy = JSON.parse(await readFile(new URL('./release-policy.json', import.meta.url), 'utf8'));
const portable = path => path.replaceAll('\\', '/');
const rejectedDependencyDirectories = new Set(['tests', 'test', '__tests__', 'fixtures', 'benchmarks', 'examples', 'docs', '__pycache__']);
const exists = async path => { try { return await lstat(path); } catch (error) { if (error.code === 'ENOENT') return null; throw error; } };

function forbidden(path) {
  const parts = portable(path).split('/');
  return parts.some(part => part.startsWith('.') || /^(?:credentials|secrets)(?:[.-]|$)/i.test(part))
    || releasePolicy.excludedExtensions.includes(extname(path).toLowerCase()) || /\.(?:sqlite3?|db)-(?:wal|shm)$/i.test(path);
}

export function isProductReleaseFile(path) {
  path = portable(path);
  if (path.startsWith('/') || path.split('/').some(part => !part || part === '..') || forbidden(path)) return false;
  // Only the four redistributable Voice defaults are product audio. Never
  // sweep arbitrary recordings or generated audio into a portable release.
  if (extname(path).toLowerCase() === '.wav' && !/^resources\/voice-presets\/(?:ko|en)-(?:male|female)\.wav$/.test(path)) return false;
  if (releasePolicy.rootFiles.includes(path) || releasePolicy.runtimeScripts.includes(path)) return true;
  const parts = path.split('/'), allowed = releasePolicy.trees[parts[0]];
  return Boolean(allowed && !parts.slice(1, -1).some(part => releasePolicy.excludedDirectoryNames.includes(part.toLowerCase()))
    && (allowed.includes(extname(path).toLowerCase()) || /^(?:LICENSE|COPYING|NOTICE)(?:[.-]|$)/i.test(basename(path))));
}

async function walk(directory, visit, prune = () => false) {
  for (const entry of (await readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const path = join(directory, entry.name);
    if (prune(entry, path)) continue;
    if (entry.isSymbolicLink()) throw new Error(`Linked paths cannot be shipped: ${entry.name}`);
    if (entry.isDirectory()) await walk(path, visit, prune);
    else if (entry.isFile()) await visit(path);
    else throw new Error('Release input contains an unsupported file type.');
  }
}

async function manifestedProductFiles(root) {
  const files = [], directories = new Set();
  const runtimeDirectories = new Set(['data', 'user', 'cache', 'output', 'input', 'temp', 'logs']);
  for (const [tree, manifestName] of Object.entries(releasePolicy.manifestTrees || {})) {
    const directory = containedPath(root, ...tree.split('/')), info = await exists(directory);
    if (!info?.isDirectory() || info.isSymbolicLink()) throw new Error(`Manifested product tree must be an ordinary directory: ${tree}`);
    await assertUnlinkedPath(root, directory);
    directories.add(directory);
    const manifestPath = containedPath(directory, manifestName), manifestInfo = await exists(manifestPath);
    if (!manifestInfo?.isFile() || manifestInfo.isSymbolicLink() || manifestInfo.size > 4 * 1024 * 1024) throw new Error('Invalid product resource manifest.');
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
    const profile = releasePolicy.manifestProfiles?.[tree];
    if (profile ? manifest.profile !== profile.profile || manifest[profile.versionField] !== profile.version
      || manifest.preserved_user_prompt_files !== undefined
      : manifest.profile !== 'node-only' || manifest.manifest_version !== 1
        || !Array.isArray(manifest.preserved_user_prompt_files) || manifest.preserved_user_prompt_files.length)
      throw new Error('Product manifest cannot contain preserved private node files or an unapproved resource profile.');
    if (!Array.isArray(manifest.files) || !manifest.files.length || manifest.files.length > 10000) throw new Error('Invalid product resource manifest files.');
    const seen = new Set();
    for (const entry of manifest.files) {
      const path = entry.path, local = tree + '/' + path;
      // A single pinned calibration tensor is product runtime data. The broad
      // weight exclusion remains in force for every other .pt/model file.
      const binary = profile?.binaryFiles?.[path], pinnedBinary = binary && binary.bytes === entry.bytes && binary.sha256 === entry.sha256;
      if (typeof path !== 'string' || path.startsWith('/') || path.split('/').some(part => !part || part === '..' || part === '.' || part.includes('\\'))
        || seen.has(path) || !(pinnedBinary || isProductReleaseFile(local))
        || !pinnedBinary && path.split('/').slice(0, -1).some(part => runtimeDirectories.has(part.toLowerCase()))
        || !Number.isSafeInteger(entry.bytes) || entry.bytes < 0 || !/^[a-f0-9]{64}$/.test(entry.sha256 || '')) throw new Error('The node-only product manifest contains an unsafe or runtime data entry.');
      seen.add(path);
      const absolute = containedPath(directory, ...path.split('/')), file = await exists(absolute);
      await assertUnlinkedPath(root, absolute);
      if (!file?.isFile() || file.isSymbolicLink() || file.size !== entry.bytes || await fileDigest(absolute) !== entry.sha256) throw new Error(`Manifested product file failed verification: ${local}`);
      files.push({ local, path: absolute });
    }
    for (const path of Object.keys(profile?.binaryFiles || {})) if (!seen.has(path)) throw new Error(`Required pinned runtime component is missing: ${tree}/${path}`);
    files.push({ local: tree + '/' + manifestName, path: manifestPath });
  }
  return { files, directories };
}

export async function collectProductFiles(root = workspaceRoot) {
  const manifested = await manifestedProductFiles(root), files = [...manifested.files];
  for (const local of [...releasePolicy.rootFiles, ...releasePolicy.runtimeScripts]) {
    const path = containedPath(root, ...local.split('/')), info = await exists(path);
    if (!info) continue;
    if (!info.isFile() || info.isSymbolicLink()) throw new Error(`Release input must be an ordinary file: ${local}`);
    files.push({ local, path });
  }
  for (const tree of Object.keys(releasePolicy.trees)) {
    const dir = containedPath(root, tree), info = await exists(dir);
    if (!info) continue;
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error(`Release input must be an ordinary directory: ${tree}`);
    await walk(dir, path => { const local = portable(relative(root, path)); if (isProductReleaseFile(local)) files.push({ local, path }); },
      (entry, path) => manifested.directories.has(path) || entry.name.startsWith('.') || releasePolicy.excludedDirectoryNames.includes(entry.name.toLowerCase()));
  }
  const included = new Set(files.map(file => file.local));
  for (const path of releasePolicy.requiredFiles) if (!included.has(path)) throw new Error(`Required product file is missing: ${path}`);
  // An explicitly listed runtime helper can also live under a product tree.
  // Publish it once, rather than attempting a second exclusive copy.
  return [...new Map(files.map(file => [file.local, file])).values()];
}

function compatible(entry) {
  for (const [key, value] of [['os', process.platform], ['cpu', process.arch]]) {
    if (entry[key]?.includes('!' + value)) return false;
    const permitted = entry[key]?.filter(item => !item.startsWith('!'));
    if (permitted?.length && !permitted.includes(value)) return false;
  }
  return true;
}

export async function productionDependencies(root = workspaceRoot) {
  const lock = JSON.parse(await readFile(join(root, 'package-lock.json'), 'utf8'));
  if (lock.lockfileVersion !== 3 || !lock.packages) throw new Error('Release packaging needs the checked-in npm v3 lockfile.');
  const included = [], omittedOptional = [];
  for (const [path, entry] of Object.entries(lock.packages)) {
    if (!path || entry.dev === true || !compatible(entry)) continue;
    if (!/^node_modules\/(?:@[^/]+\/)?[^/]+(?:\/node_modules\/(?:@[^/]+\/)?[^/]+)*$/.test(path) || entry.link) throw new Error('Lockfile contains an unsafe or linked dependency.');
    const directory = containedPath(root, ...path.split('/')), info = await exists(directory);
    if (!info) {
      if (entry.optional) { omittedOptional.push({ path, version: entry.version }); continue; }
      throw new Error(`Production dependency is not installed: ${path}. Run npm ci before packaging.`);
    }
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error(`Linked production dependency cannot be packaged: ${path}`);
    const installed = JSON.parse(await readFile(join(directory, 'package.json'), 'utf8'));
    if (installed.version !== entry.version) throw new Error(`Installed dependency differs from its lockfile: ${path}`);
    included.push({ path, directory, name: installed.name, version: entry.version, integrity: entry.integrity || null,
      declaredLicense: installed.license ?? installed.licenses ?? null });
  }
  // Direct required dependencies cannot silently disappear through a malformed lockfile.
  const packageJson = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
  for (const name of Object.keys(packageJson.dependencies || {})) if (!included.some(item => item.path === 'node_modules/' + name)) throw new Error(`Required dependency is missing from the production graph: ${name}`);
  return { included, omittedOptional, lock, packageJson };
}

async function copyVerified(source, target) {
  const info = await lstat(source);
  if (!info.isFile() || info.isSymbolicLink()) throw new Error('Release copies require ordinary files.');
  const before = await fileDigest(source);
  await mkdir(dirname(target), { recursive: true });
  await copyFile(source, target, constants.COPYFILE_EXCL);
  if (before !== await fileDigest(target) || before !== await fileDigest(source)) throw new Error('Release source changed during packaging. Start a new build after edits finish.');
  return before;
}

async function nodeLicense(root, provided) {
  if (provided) return resolve(provided);
  const cache = await ensureDevelopmentDirectory(root, 'cache');
  const path = join(cache, `node-v${process.versions.node}-LICENSE`);
  if (await exists(path)) return path;
  const url = `https://raw.githubusercontent.com/nodejs/node/v${process.versions.node}/LICENSE`;
  const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error('The matching Node license could not be downloaded; provide --node-license FILE.');
  const text = await response.text();
  if (text.length < 1000 || !text.includes('Permission is hereby granted')) throw new Error('The Node license response is invalid.');
  await writeFile(path, text, { flag: 'wx' });
  return path;
}

async function buildFrontend(root, output) {
  const { build } = await import('esbuild');
  const common = { absWorkingDir: root, bundle: true, format: 'esm', platform: 'browser', target: 'es2022', minify: true, legalComments: 'eof' };
  await build({ ...common, stdin: { contents: "export { default } from 'markdown-it';", resolveDir: root, sourcefile: 'markdown-it-entry.js' }, outfile: join(output, 'src/vendor/markdown-it.js') });
  await build({ ...common, entryPoints: [join(root, 'src/studio-rich-editor.js')], outfile: join(output, 'src/vendor/studio-rich-editor.js') });
}

export async function verifyRelease(output) {
  output = resolve(output);
  const manifest = JSON.parse(await readFile(join(output, 'release-manifest.json'), 'utf8'));
  if (manifest.schema !== 1 || manifest.kind !== 'awiw-release' || !Array.isArray(manifest.files)) throw new Error('Invalid release manifest.');
  const expected = new Map(manifest.files.map(file => [file.path, file]));
  if (expected.size !== manifest.files.length) throw new Error('Release manifest contains duplicate paths.');
  const dependencies = new Set(manifest.dependencies.map(item => item.path));
  const manifested = await manifestedProductFiles(output), manifestedPaths = new Set(manifested.files.map(file => file.local));
  const permitted = local => {
    if (local === 'README.md' || local === 'third-party-notices.json' || local === 'node/LICENSE' || local === 'node/' + (manifest.platform === 'win32' ? 'node.exe' : 'node')) return true;
    if (local.startsWith('node_modules/')) {
      if (forbidden(local)) return false;
      return [...dependencies].some(path => local.startsWith(path + '/') && !local.slice(path.length + 1).split('/').slice(0, -1).some(part => rejectedDependencyDirectories.has(part.toLowerCase()) || part === 'node_modules'));
    }
    if (Object.keys(releasePolicy.manifestTrees || {}).some(tree => local.startsWith(tree + '/'))) return manifestedPaths.has(local);
    return isProductReleaseFile(local);
  };
  let count = 0;
  await walk(output, async path => {
    const local = portable(relative(output, path));
    if (local === 'release-manifest.json') return;
    const recorded = expected.get(local);
    if (!recorded || !permitted(local)) throw new Error(`Unexpected or excluded release file: ${local}`);
    if ((await lstat(path)).size !== recorded.bytes || await fileDigest(path) !== recorded.sha256) throw new Error(`Release file no longer matches its manifest: ${local}`);
    expected.delete(local); count++;
  });
  if (expected.size) throw new Error(`Release files are missing: ${[...expected.keys()].slice(0, 3).join(', ')}`);
  for (const path of [...releasePolicy.requiredFiles, 'node/LICENSE', 'node/' + (manifest.platform === 'win32' ? 'node.exe' : 'node')]) if (!manifest.files.some(file => file.path === path)) throw new Error(`Required release file is missing: ${path}`);
  if (manifest.disclosureFile && (manifest.disclosureFile !== 'third-party-notices.json' || !manifest.files.some(file => file.path === manifest.disclosureFile))) throw new Error('The recorded package/license disclosure is missing.');
  return { files: count, bytes: manifest.files.reduce((total, file) => total + file.bytes, 0), platform: manifest.platform, architecture: manifest.architecture };
}

export async function buildRelease({ root = workspaceRoot, nodeLicenseFile = null, nodeExecutable = process.execPath, rebuildFrontend = true } = {}) {
  root = resolve(root);
  // All output names are generated under the development boundary. No overwrite or
  // recursive delete is used, even after a failed build.
  const id = 'AWIW-' + new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-') + '-' + randomUUID();
  const output = await ensureDevelopmentDirectory(root, 'releases', id);
  const productFiles = await collectProductFiles(root), graph = await productionDependencies(root), sourceProofs = [];
  for (const file of productFiles) {
    if (['package.json', 'package-lock.json'].includes(file.local)) continue;
    sourceProofs.push({ path: file.path, sha256: await copyVerified(file.path, containedPath(output, ...file.local.split('/'))) });
  }
  const packagedJson = { ...graph.packageJson, scripts: { start: 'node scripts/run-awiw.mjs', 'start:console': 'node server.mjs' } };
  delete packagedJson.devDependencies;
  await writeFile(join(output, 'package.json'), JSON.stringify(packagedJson, null, 2) + '\n', { flag: 'wx' });
  const packagedLock = { ...graph.lock, packages: Object.fromEntries(Object.entries(graph.lock.packages).filter(([path, entry]) => !path || entry.dev !== true)) };
  packagedLock.packages[''] = { ...packagedLock.packages[''] }; delete packagedLock.packages[''].devDependencies;
  await writeFile(join(output, 'package-lock.json'), JSON.stringify(packagedLock, null, 2) + '\n', { flag: 'wx' });
  for (const dependency of graph.included) {
    await walk(dependency.directory, async path => {
      const within = portable(relative(dependency.directory, path)), local = dependency.path + '/' + within;
      if (!forbidden(local)) await copyVerified(path, containedPath(output, ...local.split('/')));
    }, entry => entry.name.startsWith('.') || entry.name === 'node_modules' || rejectedDependencyDirectories.has(entry.name.toLowerCase()));
  }
  if (rebuildFrontend) await buildFrontend(root, output);
  await copyVerified(nodeExecutable, join(output, 'node', process.platform === 'win32' ? 'node.exe' : 'node'));
  await copyVerified(await nodeLicense(root, nodeLicenseFile), join(output, 'node', 'LICENSE'));
  const dependencies = [];
  for (const dependency of graph.included) {
    const licenseFiles = [];
    await walk(join(output, ...dependency.path.split('/')), async path => {
      if (/^(?:LICENSE|COPYING|NOTICE|COPYRIGHT)(?:[.-]|$)/i.test(basename(path)))
        licenseFiles.push({ path: portable(relative(output, path)), sha256: await fileDigest(path) });
    }, entry => entry.name === 'node_modules');
    dependencies.push({ path: dependency.path, name: dependency.name, version: dependency.version,
      integrity: dependency.integrity, declaredLicense: dependency.declaredLicense,
      packageMetadata: dependency.path + '/package.json', licenseFiles,
      noticeStatus: licenseFiles.length ? 'included-files' : 'no-license-file-in-payload' });
  }
  const disclosureFile = 'third-party-notices.json';
  await writeFile(join(output, disclosureFile), JSON.stringify({ schema: 1,
    scope: 'declared-package-metadata-and-included-notice-files', legalReviewPerformed: false,
    note: 'Declared licenses and retained notice files are an inventory. Missing notice files are reported explicitly. This report does not establish redistribution compliance or provide corresponding source for binaries.',
    node: { version: process.versions.node, licenseFile: 'node/LICENSE', sha256: await fileDigest(join(output, 'node', 'LICENSE')) },
    dependencies, omittedOptional: graph.omittedOptional,
    separateDownloads: 'ComfyUI, Python and Git are installed separately; their upstream license files remain in the owned runtime installation.' }, null, 2) + '\n', { flag: 'wx' });
  await writeFile(join(output, 'README.md'), '# AWIW\n\nOn Windows, open start.cmd. The bundled Node runtime and production dependencies are ready; no development checkout or npm install is required.\n\nAWIW prepares its internal Comfy runtime during first setup. Model downloads and compatible external Comfy registration remain separate choices. Engine setup needs internet access.\n\nUser data is created in .awiw-data (or AWIW_DATA_DIR). Keep that data and any managed runtimes when replacing application files. Never unzip an update over user data without following the update procedure.\n\nThis folder targets ' + process.platform + '/' + process.arch + '. Node LICENSE and package notices provided by upstream are retained. See third-party-notices.json for declared package licenses, included notice paths and missing notice files. This inventory is not a legal review.\n', { flag: 'wx' });
  for (const proof of sourceProofs) if (await fileDigest(proof.path) !== proof.sha256) throw new Error('Product source changed while the release was being constructed. Start a new build after edits finish.');
  const finalInputs = await collectProductFiles(root);
  if (JSON.stringify(finalInputs.map(file => file.local).sort()) !== JSON.stringify(productFiles.map(file => file.local).sort())) throw new Error('Product files were added or removed during packaging. Start a new build after edits finish.');
  const files = [];
  await walk(output, async path => files.push({ path: portable(relative(output, path)), bytes: (await lstat(path)).size, sha256: await fileDigest(path) }));
  const manifest = { schema: 1, kind: 'awiw-release', createdAt: new Date().toISOString(), version: packagedJson.version,
    platform: process.platform, architecture: process.arch, nodeVersion: process.versions.node, nodeAbi: process.versions.modules,
    dependencies: graph.included.map(({ path, name, version, integrity, declaredLicense }) => ({ path, name, version, integrity, declaredLicense })), disclosureFile, omittedOptional: graph.omittedOptional, files };
  await writeFile(join(output, 'release-manifest.json'), JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' });
  return { output, ...await verifyRelease(output), optionalDependenciesNotInstalled: graph.omittedOptional };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    if (process.argv[2] === 'verify' && process.argv[3]) console.log(JSON.stringify(await verifyRelease(process.argv[3]), null, 2));
    else {
      const index = process.argv.indexOf('--node-license');
      if (index >= 0 && !process.argv[index + 1]) throw new Error('--node-license requires a file.');
      console.log(JSON.stringify(await buildRelease({ nodeLicenseFile: index >= 0 ? process.argv[index + 1] : null }), null, 2));
    }
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
