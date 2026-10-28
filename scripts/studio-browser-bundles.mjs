import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { lstat, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

const noticeName = 'NOTICE';
const noticePointer = '/*! Third-party copyright and license notices: see ./NOTICE. */';
const portable = path => path.replaceAll('\\', '/');

function dependencyPath(input) {
  const parts = portable(input).split('/'), index = parts.lastIndexOf('node_modules');
  if (index < 0) return null;
  if (parts.some(part => part === '..') || !parts[index + 1]) throw new Error('Invalid bundled dependency path.');
  const count = parts[index + 1].startsWith('@') ? 2 : 1;
  return parts.slice(0, index + 1 + count).join('/');
}

export async function collectBrowserNotices({ root, inputs }) {
  root = resolve(root);
  const lock = JSON.parse(await readFile(join(root, 'package-lock.json'), 'utf8'));
  const paths = [...new Set(inputs.map(dependencyPath).filter(Boolean))].sort();
  const packages = [];
  for (const path of paths) {
    const directory = resolve(root, ...path.split('/')), within = relative(root, directory);
    if (within.startsWith('..' + sep) || within === '..' || isAbsolute(within)) throw new Error('Bundled dependency is outside the source root.');
    if ((await lstat(directory)).isSymbolicLink()) throw new Error('Bundled dependency must be an ordinary installed directory.');
    const metadata = JSON.parse(await readFile(join(directory, 'package.json'), 'utf8'));
    if (!metadata.name || !metadata.version || lock.packages?.[path]?.version !== metadata.version) throw new Error(`Bundled package differs from its lockfile: ${path}`);
    const names = (await readdir(directory)).filter(name => /^(?:LICEN[CS]E|COPYING|NOTICE|COPYRIGHT)(?:[.-]|$)/i.test(name)).sort();
    const notices = [];
    for (const name of names) {
      const file = join(directory, name), info = await lstat(file);
      if (!info.isFile() || info.isSymbolicLink()) throw new Error(`Bundled notice must be an ordinary file: ${path}/${name}`);
      const bytes = await readFile(file), text = bytes.toString('utf8');
      if (!text.trim() || text.includes('\0')) throw new Error(`Bundled notice is empty or binary: ${path}/${name}`);
      notices.push({ name, text, sha256: createHash('sha256').update(bytes).digest('hex') });
    }
    if (!notices.length) throw new Error(`Bundled package has no retained license notice: ${path}`);
    packages.push({ path, name: metadata.name, version: metadata.version, license: metadata.license ?? 'See upstream notice', notices });
  }
  const sections = packages.map(pkg => [
    `Package: ${pkg.name}@${pkg.version}`,
    `Declared license: ${pkg.license}`,
    ...pkg.notices.map(notice => `\nUpstream file: ${pkg.path}/${notice.name}\nSHA-256: ${notice.sha256}\n\n${notice.text}`),
  ].join('\n'));
  const text = 'AWIW browser bundle third-party notices\n\n'
    + 'The following upstream notices cover dependencies included in markdown-it.js\n'
    + 'and studio-rich-editor.js. Package names and versions come from the actual\n'
    + 'esbuild input graph and are checked against package-lock.json. Upstream\n'
    + 'notice contents below are retained verbatim. AWIW original code is separately\n'
    + 'licensed under GPL-3.0-only; see the project root LICENSE.\n\n'
    + sections.join('\n\n' + '='.repeat(72) + '\n\n');
  return { text: text.endsWith('\n') ? text : text + '\n', packages };
}

export async function buildStudioBrowserBundles({ root, output = root } = {}) {
  root = resolve(root); output = resolve(output);
  const options = { absWorkingDir: root, bundle: true, format: 'esm', platform: 'browser', target: 'es2022', minify: true,
    legalComments: 'eof', write: false, metafile: true };
  const definitions = [
    { file: 'markdown-it.js', stdin: { contents: "export { default } from 'markdown-it';", resolveDir: root, sourcefile: 'markdown-it-entry.js' } },
    { file: 'studio-rich-editor.js', entryPoints: [join(root, 'src/studio-rich-editor.js')] },
  ];
  const bundles = [];
  for (const { file, ...entry } of definitions) {
    const result = await build({ ...options, ...entry, outfile: join(output, 'src/vendor', file) });
    if (result.outputFiles.length !== 1) throw new Error('Unexpected browser bundle outputs.');
    bundles.push({ file, bytes: result.outputFiles[0].contents, inputs: Object.keys(result.metafile.inputs) });
  }
  // Resolve every notice before replacing any output, so missing/upgraded
  // dependencies cannot silently produce bundles without their legal notices.
  const notices = await collectBrowserNotices({ root, inputs: bundles.flatMap(bundle => bundle.inputs) });
  const destination = join(output, 'src/vendor');
  await mkdir(destination, { recursive: true });
  await writeFile(join(destination, noticeName), notices.text);
  for (const bundle of bundles) await writeFile(join(destination, bundle.file), Buffer.concat([Buffer.from(noticePointer + '\n'), bundle.bytes]));
  return { output: destination, notice: noticeName,
    bundles: bundles.map(({ file, inputs }) => ({ file, dependencyPaths: [...new Set(inputs.map(dependencyPath).filter(Boolean))].sort() })),
    packages: notices.packages.map(({ path, name, version, license, notices: files }) => ({ path, name, version, license, notices: files.map(({ name, sha256 }) => ({ name, sha256 })) })) };
}
