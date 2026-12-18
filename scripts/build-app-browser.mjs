// Rebuild the shipped browser transport without changing workspace ownership.
// End users run the checked-in output; esbuild remains a development dependency.
import { build, version as esbuildVersion } from 'esbuild';
import { createHash } from 'node:crypto';
import { lstat, mkdir, readFile, readdir, unlink, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const portable = value => value.replaceAll('\\', '/');
const digest = value => createHash('sha256').update(value).digest('hex');
const canonicalText = value => String(value).replace(/\r\n/g, '\n');
const stylesheet = /^\s*<link rel="stylesheet" href="(\/src\/[A-Za-z0-9_./-]+\.css)"\s*\/>\s*$/;
const entrySource = /^\/src\/(?:app|route-preload)\.js$/;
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

// Keep the source list on each generated link. Rebuilding is idempotent and a
// developer can insert another native stylesheet without a separate template.
export function browserSourceIndex(html) {
  return canonicalText(html).replace(/^([ \t]*)<link rel="stylesheet" href="\/public\/app\/[A-Za-z0-9_-]+\.css" data-app-styles="([^"<>]+)"\s*\/>[ \t]*$/gm, (_, indent, sources) => {
    const paths = sources.split('|');
    if (!paths.length || paths.some(path => !stylesheet.test(`<link rel="stylesheet" href="${path}" />`))) throw new Error('Invalid browser stylesheet source group.');
    return paths.map(path => `${indent}<link rel="stylesheet" href="${path}" />`).join('\n');
  }).replace(/^([ \t]*)<script type="module"(?: async)? src="\/public\/app\/(?:app|route-preload)\.js" data-app-source="([^"]+)"><\/script>[ \t]*$/gm, (_, indent, source) => {
    if (!entrySource.test(source)) throw new Error('Invalid browser entry source.');
    return source.endsWith('/route-preload.js') ? `${indent}<script src="${source}" async></script>` : `${indent}<script type="module" src="${source}"></script>`;
  });
}

export function browserStyleGroups(html) {
  const lines = browserSourceIndex(html).split('\n'), groups = []; let current = null;
  for (let index = 0; index < lines.length; index++) {
    const match = stylesheet.exec(lines[index]);
    if (match) {
      if (!current) { current = { index: groups.length + 1, start: index, end: index, sources: [], indent: /^\s*/.exec(lines[index])[0] }; groups.push(current); }
      current.end = index; current.sources.push(match[1]);
    } else current = null;
  }
  return { lines, groups };
}

export async function buildAppBrowser({ root = fileURLToPath(new URL('..', import.meta.url)), output = root, check = false } = {}) {
  root = resolve(root); output = resolve(output);
  const sourceInfo = await lstat(join(root, 'index.html'));
  if (!sourceInfo.isFile() || sourceInfo.isSymbolicLink()) throw new Error('The browser index must be an ordinary source file.');
  let vendorRoot = join(root, 'src/vendor');
  if (output !== root) {
    try { const info = await lstat(join(output, 'src/vendor/NOTICE')); if (!info.isFile() || info.isSymbolicLink()) throw new Error('The staged vendor notices must be ordinary files.'); vendorRoot = join(output, 'src/vendor'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  const inputFile = path => /^src[\\/]vendor[\\/]/.test(path) ? join(vendorRoot, path.split(/[\\/]/).at(-1)) : join(root, path);
  const sourceHtml = browserSourceIndex(await readFile(join(root, 'index.html'), 'utf8'));
  if (!sourceHtml.includes('<script type="module" src="/src/app.js"></script>') || !sourceHtml.includes('<script src="/src/route-preload.js" async></script>')) throw new Error('The native browser entries are missing.');
  const { lines, groups } = browserStyleGroups(sourceHtml), destination = inside(output, 'public/app');
  const artifacts = new Map(), inputs = new Set();
  const put = (path, bytes) => { const name = portable(relative(output, path)); if (!name.startsWith('public/app/')) throw new Error('Unexpected browser output.'); artifacts.set(name, Buffer.from(bytes)); };
  const js = await build({ absWorkingDir: root, entryPoints: { app: 'src/app.js', 'route-preload': 'src/route-preload.js', ui: 'ui/main.ts' },
    outdir: join(root, 'public/app'), entryNames: '[name]', chunkNames: 'chunks/[name]-[hash]',
    bundle: true, splitting: true, format: 'esm', platform: 'browser', target: 'es2022', minify: true,
    legalComments: 'eof', write: false, metafile: true, charset: 'utf8', plugins: [{ name: 'awiw-staged-vendor', setup(build) {
      if (vendorRoot === join(root, 'src/vendor')) return;
      build.onLoad({ filter: /[\\/]src[\\/]vendor[\\/][A-Za-z0-9_-]+\.js$/ }, async args => ({ contents: await readFile(inputFile(portable(relative(root, args.path))), 'utf8'), resolveDir: dirname(args.path), loader: 'js' }));
    } }] });
  for (const path of Object.keys(js.metafile.inputs)) inputs.add(path);
  const entryPaths = new Map(Object.entries(js.metafile.outputs).filter(([, record]) => record.entryPoint)
    .map(([path, record]) => ['/' + portable(record.entryPoint), '/' + portable(path)]));
  for (const file of js.outputFiles) {
    const local = portable(relative(root, file.path)); let bytes = file.contents;
    if (local === 'public/app/route-preload.js') {
      const source = Buffer.from(bytes).toString('utf8');
      const compiled = source.replace(/(["'])(\/src\/[A-Za-z0-9_/-]+\.js)\1/g, (_, quote, path) => {
        const target = entryPaths.get(path); if (!target) throw new Error('A speculative module does not belong to the shared browser graph: ' + path);
        return quote + target + quote;
      });
      bytes = Buffer.from(compiled);
    }
    put(join(output, local), bytes);
  }
  // CSS groups stop at every non-stylesheet line, including every lazy style
  // marker. A later workspace therefore keeps precisely the original cascade.
  const cssUrlPlugin = { name: 'awiw-css-original-resource-urls', setup(build) {
    build.onResolve({ filter: /.*/ }, args => {
      if (args.kind !== 'url-token') return;
      if (/^(?:[a-z]+:|\/|#)/i.test(args.path)) return { path: args.path, external: true };
      const separator = args.path.search(/[?#]/), file = separator < 0 ? args.path : args.path.slice(0, separator), suffix = separator < 0 ? '' : args.path.slice(separator);
      const absolute = resolve(args.resolveDir, file), local = portable(relative(root, absolute));
      if (!/^(?:src|public)\//.test(local) || local.split('/').includes('..')) throw new Error('A stylesheet resource leaves product assets.');
      return { path: '/' + local + suffix, external: true };
    });
  } };
  for (const group of groups) {
    const name = 'styles-' + String(group.index).padStart(2, '0') + '.css'; group.file = '/public/app/' + name;
    const css = await build({ absWorkingDir: root, stdin: { contents: group.sources.map(path => '@import "./' + path.slice(1) + '";').join('\n'), resolveDir: root, sourcefile: 'app-style-group-' + group.index + '.css', loader: 'css' },
      outfile: join(root, 'public/app', name), bundle: true, minify: true, target: 'chrome120', charset: 'utf8', legalComments: 'eof', write: false, metafile: true, plugins: [cssUrlPlugin] });
    for (const path of Object.keys(css.metafile.inputs)) if (!path.startsWith('app-style-group-')) inputs.add(path);
    if (css.outputFiles.length !== 1) throw new Error('A stylesheet group produced unexpected files.');
    put(join(destination, name), css.outputFiles[0].contents);
  }
  for (const group of [...groups].reverse()) lines.splice(group.start, group.end - group.start + 1,
    `${group.indent}<link rel="stylesheet" href="${group.file}" data-app-styles="${group.sources.join('|')}" />`);
  const index = lines.join('\n').replace('<script src="/src/route-preload.js" async></script>', '<script type="module" async src="/public/app/route-preload.js" data-app-source="/src/route-preload.js"></script>')
    .replace('<script type="module" src="/src/app.js"></script>', '<script type="module" src="/public/app/app.js" data-app-source="/src/app.js"></script>');
  // Existing vendor bundles retain their verbatim notices. Their ./NOTICE
  // pointers remain valid from both entry and shared-chunk directories.
  const notices = await readFile(join(vendorRoot, 'NOTICE'));
  put(join(destination, 'NOTICE'), notices); put(join(destination, 'chunks/NOTICE'), notices);
  inputs.add('src/vendor/NOTICE'); inputs.add('scripts/build-app-browser.mjs'); inputs.add('package-lock.json');
  const outputGraph = js.metafile.outputs, initial = new Set();
  function visit(path) { if (initial.has(path)) return; initial.add(path); for (const item of outputGraph[path]?.imports || []) if (item.kind !== 'dynamic-import' && outputGraph[item.path]) visit(item.path); }
  visit('public/app/app.js');
  const sourceRecords = await Promise.all([...inputs].sort().map(async path => ({ path: portable(path), sha256: digest(canonicalText(await readFile(inputFile(path), 'utf8'))) })));
  const manifest = { version: 1, esbuildVersion, sourceIndexSha256: digest(sourceHtml), sources: sourceRecords,
    outputs: [...artifacts].map(([path, bytes]) => ({ path, size: bytes.length, sha256: digest(bytes) })).sort((a, b) => a.path.localeCompare(b.path)),
    styles: groups.map(({ file, sources }) => ({ file, sources })), initialJs: [...initial].sort().map(path => '/' + path),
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
  return { files: artifacts.size, initialJsFiles: initial.size, initialCssFiles: groups.length, sourceModuleCount: Object.keys(js.metafile.inputs).length,
    entry: '/public/app/app.js', manifest: 'public/app/manifest.json', check };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2); if (args.some(value => value !== '--check')) throw new Error('Use build-app-browser.mjs [--check].');
  console.log(JSON.stringify(await buildAppBrowser({ check: args.includes('--check') })));
}
