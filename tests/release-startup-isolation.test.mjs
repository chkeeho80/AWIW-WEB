import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { releaseStartupSource } from '../tools/verify-release-startup.mjs';
import { ensureDevelopmentDirectory, workspaceRoot } from '../tools/development-paths.mjs';

test('startup proof rejects data or engine roots that would populate the distributable', () => {
  const output = join(workspaceRoot, 'fixture-release'), dataDir = join(workspaceRoot, 'fixture-proof', 'data'), runtimeRoot = join(workspaceRoot, 'fixture-proof', 'runtimes', 'local-ai');
  assert.throws(() => releaseStartupSource({ output, dataDir: join(output, 'data'), runtimeRoot }), /outside the distributable/);
  assert.throws(() => releaseStartupSource({ output, dataDir, runtimeRoot: join(output, 'runtimes') }), /outside the distributable/);
  assert.throws(() => releaseStartupSource({ output, dataDir: workspaceRoot, runtimeRoot }), /outside the distributable/);
  assert.throws(() => releaseStartupSource({ output, dataDir, runtimeRoot: join(dataDir, 'runtimes') }), /must be separate/);
  assert.throws(() => releaseStartupSource({ output, dataDir: runtimeRoot, runtimeRoot }), /must be separate/);
  assert.throws(() => releaseStartupSource({ output, dataDir, runtimeRoot: 'relative-runtime' }), /must be absolute/);
});

test('generated startup proof uses empty isolated engine storage and leaves the product directory unchanged', async t => {
  const parent = await ensureDevelopmentDirectory(workspaceRoot, 'runs'), run = await mkdtemp(join(parent, 'release-isolation-fixture-'));
  t.after(async () => {
    const local = relative(parent, run);
    assert.ok(local.startsWith('release-isolation-fixture-') && !isAbsolute(local) && !local.includes(sep));
    await rm(run, { recursive: true, force: true });
  });
  // This exercises the generated smoke script against the current application.
  // Native dependencies resolve from the workspace; no release is built here.
  const output = join(run, 'product'), dataDir = join(run, 'fresh-data'), runtimeRoot = join(run, 'fresh-runtimes', 'local-ai');
  await mkdir(output);
  await writeFile(join(output, 'package.json'), JSON.stringify({ type: 'module' }));
  await writeFile(join(output, 'server.mjs'), `export { createApp } from ${JSON.stringify(pathToFileURL(join(workspaceRoot, 'server.mjs')).href)};\n`);
  const before = await readdir(output), script = join(run, 'startup.mjs');
  await writeFile(script, releaseStartupSource({ output, dataDir, runtimeRoot }));
  const result = await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script], { cwd: output, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('Isolated startup fixture timed out.')); }, 45000);
    child.stdout.on('data', chunk => { stdout += chunk.toString(); });
    child.stderr.on('data', chunk => { stderr += chunk.toString(); });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', code => { clearTimeout(timer); resolve({ code, stdout, stderr }); });
  });
  assert.equal(result.code, 0, result.stderr);
  const proof = JSON.parse(result.stdout.trim().split('\n').at(-1));
  assert.equal(proof.ok, true); assert.equal(proof.runtimeRootsIsolated, true);
  assert.equal(proof.engineInstallPerformed, false); assert.equal(proof.activeAdmissions, 0);
  assert.deepEqual(await readdir(output), before);
  assert.deepEqual(await readdir(runtimeRoot), ['downloads']);
  assert.deepEqual(await readdir(join(dataDir, 'local-ai')), ['models']);
});
