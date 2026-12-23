import { createHash } from 'node:crypto';
import { lstat, readFile, readdir } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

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
    + `The following upstream notices cover dependencies included in app.js and its chunks.\n`
    + 'Package names and versions come from the actual\n'
    + 'esbuild input graph and are checked against package-lock.json. Upstream\n'
    + 'notice contents below are retained verbatim. AWIW original code is separately\n'
    + 'licensed under GPL-3.0-only; see the project root LICENSE.\n\n'
    + sections.join('\n\n' + '='.repeat(72) + '\n\n');
  return { text: text.endsWith('\n') ? text : text + '\n', packages };
}
