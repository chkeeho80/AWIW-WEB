import { lstat, open } from 'node:fs/promises';
import { join } from 'node:path';

const MAX_BYTES = 256 * 1024;
const FILES = ['pyproject.toml', 'setup.cfg', '__init__.py', '_version.py', 'version.py'];
const REVISION = /^[a-f0-9]{40,64}$/;
const commitVersions = new Map(), exactTags = new Map();
function remember(cache, key, value) { cache.delete(key); cache.set(key, value); if (cache.size > 512) cache.delete(cache.keys().next().value); return value; }
// Accept ordinary Python/package release identifiers, but never a computed
// expression, URL, arbitrary label or a Git hash presented as a release.
export function packageVersion(value) {
  const text = typeof value === 'string' ? value.trim().replace(/^v(?=\d)/, '') : '';
  return text.length <= 80 && /^\d+\.\d+(?:\.\d+)*(?:(?:a|b|rc)\d+|[-.](?:[a-zA-Z][a-zA-Z0-9]*)(?:[.\d-][a-zA-Z0-9.-]*)?)?(?:\+[a-zA-Z0-9][a-zA-Z0-9.-]*)?$/.test(text) ? text : null;
}

// Ignore multiline descriptions/docstrings. They can contain examples that
// look exactly like a project table or a Python version assignment.
function withoutMultilineStrings(text) {
  let output = '', quote = '', triple = false;
  for (let i = 0; i < text.length;) {
    if (triple) {
      if (text.startsWith(quote.repeat(3), i) && text[i - 1] !== '\\') { output += '   '; i += 3; quote = ''; triple = false; }
      else { output += text[i] === '\n' ? '\n' : ' '; i++; }
    } else if (quote) {
      const char = text[i++]; output += char;
      if (char === '\\' && i < text.length) output += text[i++];
      else if (char === quote || char === '\n') quote = '';
    } else if (text[i] === '#') {
      const end = text.indexOf('\n', i); if (end < 0) break; output += '\n'; i = end + 1;
    } else if (text[i] === '"' || text[i] === "'") {
      quote = text[i]; triple = text.startsWith(quote.repeat(3), i);
      output += triple ? '   ' : quote; i += triple ? 3 : 1;
    } else output += text[i++];
  }
  return output;
}

export function parseComfyNodeVersion(file, text) {
  if (typeof text !== 'string' || Buffer.byteLength(text, 'utf8') > MAX_BYTES) return null;
  const lines = withoutMultilineStrings(text).split(/\r?\n/);
  if (file === 'pyproject.toml' || file === 'setup.cfg') {
    let section = '';
    for (const line of lines) {
      const header = line.match(/^\s*\[([^\]]+)\]\s*$/);
      if (header) { section = header[1].trim(); continue; }
      const allowed = file === 'pyproject.toml' ? ['project', 'tool.poetry'].includes(section) : section === 'metadata';
      if (!allowed) continue;
      const match = file === 'pyproject.toml' ? line.match(/^\s*version\s*=\s*(['"])([^'"\r\n]+)\1\s*$/) : line.match(/^\s*version\s*=\s*(\S+)\s*$/);
      const version = packageVersion(match?.[file === 'pyproject.toml' ? 2 : 1]);
      if (version) return version;
    }
    return null;
  }
  // Only root, literal assignments are read. Importing a custom node to obtain
  // its version could load Torch, run installers or execute arbitrary code.
  for (const line of lines) {
    const match = line.match(/^__version__\s*(?::\s*str\s*)?=\s*(['"])([^'"\r\n]+)\1\s*$/);
    const version = packageVersion(match?.[2]); if (version) return version;
  }
  return null;
}

async function readLocal(root, file) {
  const path = join(root, file), stat = await lstat(path).catch(() => null);
  if (!stat?.isFile() || stat.isSymbolicLink() || stat.size > MAX_BYTES) return null;
  const handle = await open(path, 'r');
  try {
    const value = Buffer.alloc(MAX_BYTES + 1), { bytesRead } = await handle.read(value, 0, value.length, 0);
    return bytesRead > MAX_BYTES ? null : value.subarray(0, bytesRead).toString('utf8');
  } finally { await handle.close(); }
}

export async function readComfyNodeVersion({ root, git, revision = null, head = null, receipt = null }) {
  if (revision && !REVISION.test(revision)) return { version: null, versionSource: null };
  // Receipts describe a Registry archive. They must not label an independently
  // updated Git checkout with the version of an older archive.
  if (!git && packageVersion(receipt?.version)) return { version: packageVersion(receipt.version), versionSource: 'registry-receipt' };
  const commitKey = revision ? `${root}\0${revision}` : null;
  if (commitKey && commitVersions.has(commitKey)) return commitVersions.get(commitKey);
  let available = null;
  if (revision) {
    const tree = await git(root, ['ls-tree', '-z', revision, '--', ...FILES]).catch(() => '');
    available = new Set(tree.split('\0').flatMap(line => { const match = line.match(/^100(?:644|755) blob [a-f0-9]+\t(.+)$/); return match ? [match[1]] : []; }));
  }
  for (const file of FILES) {
    if (available && !available.has(file)) continue;
    let text = null;
    try {
      if (revision) {
        const size = Number(await git(root, ['cat-file', '-s', `${revision}:${file}`]));
        if (Number.isSafeInteger(size) && size >= 0 && size <= MAX_BYTES) text = await git(root, ['show', `${revision}:${file}`]);
      } else text = await readLocal(root, file);
    } catch { /* Optional, unreadable or unsupported metadata stays unknown. */ }
    const version = parseComfyNodeVersion(file, text);
    if (version) {
      const result = { version, versionSource: file };
      return commitKey ? remember(commitVersions, commitKey, result) : result;
    }
  }
  if (git) {
    // A nearest tag can belong to an older release. Only a tag on this exact
    // commit qualifies; no additional network request or tag fetch is made.
    const ref = revision || (REVISION.test(head || '') ? head : 'HEAD'), key = `${root}\0${ref}`, cached = exactTags.get(key);
    // Tag references can change independently of file contents. Cache briefly
    // to avoid spawning Git on each inventory poll for unversioned packages.
    const tags = cached && Date.now() - cached.at < 30000 ? cached.tags : (await git(root, ['tag', '--points-at', ref]).catch(() => ''));
    if (!cached || cached.tags !== tags || Date.now() - cached.at >= 30000) remember(exactTags, key, { tags, at: Date.now() });
    const versions = [...new Set(tags.split(/\r?\n/).filter(tag => /^v?\d+\.\d+\.\d+(?:-[a-zA-Z0-9][a-zA-Z0-9.-]*)?(?:\+[a-zA-Z0-9][a-zA-Z0-9.-]*)?$/.test(tag)).map(packageVersion).filter(Boolean))];
    if (versions.length === 1) return { version: versions[0], versionSource: 'exact-git-tag' };
  }
  return { version: null, versionSource: null };
}
