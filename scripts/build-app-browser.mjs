// Rebuild the shipped browser transport without changing workspace ownership.
// End users run the checked-in output; esbuild remains a development dependency.
import { build, version as esbuildVersion } from 'esbuild';
import { createHash } from 'node:crypto';
import { lstat, mkdir, readFile, readdir, unlink, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectBrowserNotices } from './browser-notices.mjs';

const portable = value => value.replaceAll('\\', '/');
const digest = value => createHash('sha256').update(value).digest('hex');
const canonicalText = value => String(value).replace(/\r\n/g, '\n');
const links = ['<link rel="stylesheet" href="/public/app/ui.css" />', '<script type="module" src="/public/app/ui.js"></script>'];
function inside(root, path) {
  const target = resolve(root, path), local = relative(root, target);
  if (!local || isAbsolute(local) || local === '..' || local.startsWith('..' + sep)) throw new Error('Browser output must stay inside its target root.');
  return target;
}
async function ordinaryPath(root, path, { create = false } = {}) {
  const target = inside(root, path); let current = resolve(root);
  for (const part of relative(current, target).split(sep)) {
    current = join(current, part);
    let info;
    try { info = await lstat(current); }
    catch (error) { if (error.code !== 'ENOENT') throw error; if (!create) return target; await mkdir(current); info = await lstat(current); }
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('Browser output directories must not contain links.');
  }
  return target;
}
async function writeChanged(path, bytes) {
  try { if ((await readFile(path)).equals(Buffer.from(bytes))) return; }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  await writeFile(path, bytes);
}

export async function buildAppBrowser({ root = fileURLToPath(new URL('..', import.meta.url)), output = root, check = false } = {}) {
  root = resolve(root); output = resolve(output);
  const sourceInfo = await lstat(join(root, 'index.html'));
  if (!sourceInfo.isFile() || sourceInfo.isSymbolicLink()) throw new Error('The browser index must be an ordinary source file.');
  const index = canonicalText(await readFile(join(root, 'index.html'), 'utf8'));
  if (links.some(link => !index.includes(link))) throw new Error('The index does not load the app.');
  const destination = inside(output, 'public/app');
  const artifacts = new Map(), inputs = new Set();
  const put = (path, bytes) => { const name = portable(relative(output, path)); if (!name.startsWith('public/app/')) throw new Error('Unexpected browser output.'); artifacts.set(name, Buffer.from(bytes)); };
  const js = await build({ absWorkingDir: root, entryPoints: { ui: 'ui/main.ts' },
    outdir: join(root, 'public/app'), entryNames: '[name]', chunkNames: 'chunks/[name]-[hash]',
    bundle: true, splitting: true, format: 'esm', platform: 'browser', target: 'es2022', minify: true,
    legalComments: 'eof', write: false, metafile: true, charset: 'utf8' });
  for (const path of Object.keys(js.metafile.inputs)) inputs.add(path);
  const entryPaths = new Map(Object.entries(js.metafile.outputs).filter(([, record]) => record.entryPoint)
    .map(([path, record]) => ['/' + portable(record.entryPoint), '/' + portable(path)]));
  for (const file of js.outputFiles) put(join(output, portable(relative(root, file.path))), file.contents);
  // The packages the app bundle takes in (ui/: lit, prosemirror, markdown-it) keep their own verbatim notices.
  const notices = Buffer.from((await collectBrowserNotices({ root, inputs: Object.keys(js.metafile.inputs) })).text);
  put(join(destination, 'NOTICE'), notices); put(join(destination, 'chunks/NOTICE'), notices);
  inputs.add('scripts/build-app-browser.mjs'); inputs.add('package-lock.json');
  const outputGraph = js.metafile.outputs, initial = new Set();
  function visit(path) { if (initial.has(path)) return; initial.add(path); for (const item of outputGraph[path]?.imports || []) if (item.kind !== 'dynamic-import' && outputGraph[item.path]) visit(item.path); }
  visit('public/app/ui.js');
  const sourceRecords = await Promise.all([...inputs].sort().map(async path => ({ path: portable(path), sha256: digest(canonicalText(await readFile(join(root, path), 'utf8'))) })));
  const manifest = { version: 1, esbuildVersion, sourceIndexSha256: digest(index), sources: sourceRecords,
    outputs: [...artifacts].map(([path, bytes]) => ({ path, size: bytes.length, sha256: digest(bytes) })).sort((a, b) => a.path.localeCompare(b.path)),
    initialJs: [...initial].sort().map(path => '/' + path),
    entries: Object.fromEntries([...entryPaths].sort(([a], [b]) => a.localeCompare(b))) };
  put(join(destination, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
  if (check) {
    const mismatches = [];
    for (const [path, bytes] of [...artifacts, ['index.html', Buffer.from(index)]]) {
      let current; try { current = await readFile(join(output, path)); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      const same = current && (path === 'index.html'
        ? canonicalText(current.toString('utf8')) === canonicalText(bytes.toString('utf8'))
        : current.equals(bytes));
      if (!same) mismatches.push(path);
    }
    if (mismatches.length) throw new Error('Browser bundles need rebuilding: ' + mismatches.slice(0, 8).join(', ') + '. Run npm run build:app.');
  } else {
    try { const info = await lstat(join(output, 'index.html')); if (!info.isFile() || info.isSymbolicLink()) throw new Error('The output index must be an ordinary product file.'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    await ordinaryPath(output, 'public/app', { create: true }); await ordinaryPath(output, 'public/app/chunks', { create: true });
    // Only this generated namespace is cleaned; no output, asset, model or
    // application data directory participates in browser transport builds.
    for (const directory of [destination, join(destination, 'chunks')]) for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (!entry.isFile() || entry.isSymbolicLink()) { if (entry.isDirectory() && directory === destination && entry.name === 'chunks') continue; throw new Error('Unexpected browser output entry.'); }
      const path = join(directory, entry.name), local = portable(relative(output, path));
      if (!artifacts.has(local)) { if (!/^(?:[A-Za-z0-9_-]+\.(?:js|css|json)|NOTICE)$/.test(entry.name)) throw new Error('Unrecognized browser output file.'); await unlink(path); }
    }
    for (const [path, bytes] of artifacts) await writeChanged(join(output, path), bytes);
    await writeChanged(join(output, 'index.html'), index);
  }
  return { files: artifacts.size, initialJsFiles: initial.size, sourceModuleCount: Object.keys(js.metafile.inputs).length,
    entry: '/public/app/ui.js', manifest: 'public/app/manifest.json', check };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2); if (args.some(value => value !== '--check')) throw new Error('Use build-app-browser.mjs [--check].');
  console.log(JSON.stringify(await buildAppBrowser({ check: args.includes('--check') })));
}
