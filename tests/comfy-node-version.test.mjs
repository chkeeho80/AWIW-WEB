import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { packageVersion, parseComfyNodeVersion, readComfyNodeVersion } from '../backend/comfy-node-version.mjs';

test('package versions come from the package table, not dependency versions or multiline examples', () => {
  assert.equal(parseComfyNodeVersion('pyproject.toml', `[build-system]\nversion = "9.9.9"\n[project]\nname = "node"\ndescription = """Example:\n[project]\nversion = "8.8.8"\n"""\nversion = '1.5.2' # release\n[project.urls]\nversion = "7.7.7"`), '1.5.2');
  assert.equal(parseComfyNodeVersion('pyproject.toml', '[tool.poetry]\nversion = "2.1.0rc1"'), '2.1.0rc1');
  assert.equal(parseComfyNodeVersion('pyproject.toml', '[project]\ndynamic = ["version"]\n[tool.example]\nversion = "9.9.9"'), null);
  assert.equal(parseComfyNodeVersion('setup.cfg', '[metadata]\nversion = 0.9.1\n'), '0.9.1');
  assert.equal(parseComfyNodeVersion('setup.cfg', '[metadata]\nversion = attr: package.__version__'), null);
  assert.equal(parseComfyNodeVersion('__init__.py', '"""\n__version__ = "9.9.9"\n"""\n__version__: str = "1.0.2" # static'), '1.0.2');
  assert.equal(parseComfyNodeVersion('__init__.py', 'def helper():\n  __version__ = "9.9.9"\n__version__ = get_version()'), null);
  assert.equal(parseComfyNodeVersion('__init__.py', '__version__ = "1.0.0" + dangerous()'), null);
  assert.equal(parseComfyNodeVersion('pyproject.toml', '[project]\nversion = "1.0.0"\n' + ' '.repeat(256 * 1024)), null);
  for (const value of ['abc123456789', 'unknown', 'https://example.invalid', '__import__("os")', '1.2; delete']) assert.equal(packageVersion(value), null);
});

test('local version reads are bounded, never execute Python, and skip linked files', async t => {
  const root = await mkdtemp(join(tmpdir(), 'awiw-node-version-'));
  t.after(async () => { assert.ok(relative(tmpdir(), root).startsWith('awiw-node-version-')); await rm(root, { recursive: true, force: true }); });
  await writeFile(join(root, '__init__.py'), 'raise RuntimeError("never import me")\n__version__ = "3.1.1"');
  assert.deepEqual(await readComfyNodeVersion({ root }), { version: '3.1.1', versionSource: '__init__.py' });
  await writeFile(join(root, 'pyproject.toml'), '[project]\nversion = "5.0.0"\n' + ' '.repeat(256 * 1024));
  assert.equal((await readComfyNodeVersion({ root })).version, '3.1.1');
  await rm(join(root, 'pyproject.toml'));
  await writeFile(join(root, 'outside.toml'), '[project]\nversion = "9.9.9"');
  try { await symlink(join(root, 'outside.toml'), join(root, 'pyproject.toml')); }
  catch (error) { if (!['EPERM', 'EACCES'].includes(error.code)) throw error; return; }
  assert.equal((await readComfyNodeVersion({ root })).version, '3.1.1');
});

test('Registry receipt is specific to archive installs and exact tags are the only tag fallback', async () => {
  const revision = 'a'.repeat(40), calls = [], git = async (_root, args) => {
    calls.push(args); return args[0] === 'tag' ? 'v2.0.0' : '';
  };
  assert.deepEqual(await readComfyNodeVersion({ root: 'nonexistent-receipt-fixture', receipt: { version: '1.0.0' } }), { version: '1.0.0', versionSource: 'registry-receipt' });
  assert.deepEqual(await readComfyNodeVersion({ root: 'nonexistent-git-fixture', revision, git, receipt: { version: '1.0.0' } }), { version: '2.0.0', versionSource: 'exact-git-tag' });
  assert.deepEqual(calls.find(args => args[0] === 'tag'), ['tag', '--points-at', revision]);
  assert.equal(calls.some(args => args[0] === 'describe'), false);
  assert.equal((await readComfyNodeVersion({ root: 'nonexistent-git-no-version-fixture', revision, git: async () => '', receipt: { version: '1.0.0' } })).version, null);
});
