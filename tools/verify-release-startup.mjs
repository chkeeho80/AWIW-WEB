import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { verifyRelease } from './build-release.mjs';
import { ensureDevelopmentDirectory, workspaceRoot } from './development-paths.mjs';

export function releaseStartupSource({ output, dataDir, runtimeRoot }) {
  for (const value of [output, dataDir, runtimeRoot]) assert.ok(typeof value === 'string' && isAbsolute(value), 'Startup proof paths must be absolute.');
  const contains = (base, target) => { const child = relative(base, target); return !child || !isAbsolute(child) && child !== '..' && !child.startsWith('..' + sep); };
  assert.ok(!contains(output, dataDir) && !contains(dataDir, output) && !contains(output, runtimeRoot) && !contains(runtimeRoot, output), 'Startup proof data and runtimes must be outside the distributable.');
  assert.ok(!contains(dataDir, runtimeRoot) && !contains(runtimeRoot, dataDir), 'Startup proof data and runtime directories must be separate.');
  return `
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { lstat, readdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
const output = ${JSON.stringify(output)}, dataDir = ${JSON.stringify(dataDir)}, runtimeRoot = ${JSON.stringify(runtimeRoot)};
const actualFetch = globalThis.fetch;
const rejectNetwork = async () => { throw new Error('Release smoke must remain offline.'); };
globalThis.fetch = rejectNetwork;
const { createApp } = await import(${JSON.stringify(pathToFileURL(join(output, 'server.mjs')).href)});
const require = createRequire(${JSON.stringify(pathToFileURL(join(output, 'package.json')).href)});
const sharp = require('sharp');
const png = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#123456' } }).png().toBuffer();
assert.ok(png.length > 0);
const binaries = [require('ffmpeg-static'), require('@ffprobe-installer/ffprobe').path];
for (const binary of binaries) {
  assert.ok((await lstat(binary)).size > 0);
  await new Promise((resolve, reject) => {
    const child = spawn(binary, ['-version'], { windowsHide: true, stdio: 'ignore' });
    child.once('error', reject); child.once('exit', code => code === 0 ? resolve() : reject(new Error('Bundled media binary did not execute.')));
  });
}
let app;
try {
  app = await createApp({ dataDir, promptAiOptions: { runtimeOptions: { runtimeRoot } }, civitaiOptions: { fetchImpl: rejectNetwork }, nativeFolderPicker: { close() {} } });
  await new Promise((resolve, reject) => { app.server.once('error', reject); app.server.listen(0, '127.0.0.1', resolve); });
  const origin = 'http://127.0.0.1:' + app.server.address().port;
  const get = async path => { const response = await actualFetch(origin + path, { signal: AbortSignal.timeout(5000) }); assert.equal(response.status, 200, path); return response; };
  const html = await (await get('/')).text();
  assert.ok(html.includes('<html'));
  const moduleSource = html.match(/<script[^>]*src="([^\"]+)"/i)?.[1];
  assert.ok(moduleSource); await get(moduleSource);
  const runtime = await (await get('/api/app/runtime')).json();
  const sources = await (await get('/api/model-sources')).json();
  const environments = await (await get('/api/comfy/environments')).json();
  const execution = await (await get('/api/execution/environments')).json();
  const admissions = await app.executionEnvironments.listOperations();
  assert.ok(Array.isArray(sources.items)); assert.equal(sources.items.length, 0);
  assert.ok(Array.isArray(environments.items)); assert.equal(environments.items.length, 0);
  assert.equal(execution.default.registryId, '');
  assert.ok(execution.items.every(row => row.adapterId === 'local-ai' && row.defaultEligible === false));
  assert.equal(admissions.items.length, 0);
  const ai = await app.promptAi.runtime.status();
  assert.equal(ai.ready, false); assert.equal(ai.runtime.installed, false); assert.equal(ai.runtime.fallbackInstalled, false);
  assert.ok(ai.models.every(model => !model.installed && !model.vision?.installed));
  assert.ok((await lstat(join(dataDir, 'local-ai', 'models'))).isDirectory());
  assert.deepEqual(await readdir(runtimeRoot), ['downloads']);
  assert.deepEqual(await readdir(join(runtimeRoot, 'downloads')), []);
  for (const previous of ['runtimes', 'downloads']) {
    assert.equal(await lstat(join(dataDir, 'local-ai', previous)).catch(error => { if (error.code === 'ENOENT') return null; throw error; }), null);
  }
  console.log(JSON.stringify({ ok: true, node: process.versions.node, nativeImage: true, mediaBinaries: true, freshSources: sources.items.length, freshComfyEnvironments: environments.items.length, registeredHelperEnvironments: execution.items.length, creationDefault: execution.default.registryId, activeAdmissions: admissions.items.length, runtimeState: runtime.state, engineInstallPerformed: false, runtimeRootsIsolated: true }));
} finally { await app?.close(); }
`;
}

export async function verifyReleaseStartup(output, { root = workspaceRoot, timeoutMs = 45000 } = {}) {
  output = resolve(output);
  const payload = await verifyRelease(output), manifest = JSON.parse(await readFile(join(output, 'release-manifest.json'), 'utf8'));
  assert.equal(manifest.platform, process.platform, 'Run this release on its target platform.');
  assert.equal(manifest.architecture, process.arch, 'Run this release on its target architecture.');
  const parent = await ensureDevelopmentDirectory(root, 'runs'), run = await mkdtemp(join(parent, 'release-startup-'));
  const script = join(run, 'startup.mjs'), dataDir = join(run, 'fresh-data'), runtimeRoot = join(run, 'fresh-runtimes', 'local-ai');
  const source = releaseStartupSource({ output, dataDir, runtimeRoot });
  await writeFile(script, source, { flag: 'wx' });
  const node = join(output, 'node', process.platform === 'win32' ? 'node.exe' : 'node');
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => ['SystemRoot', 'WINDIR', 'COMSPEC', 'TEMP', 'TMP', 'PATHEXT'].some(name => name.toLowerCase() === key.toLowerCase())));
  const result = await new Promise((resolveResult, reject) => {
    let stdout = '', stderr = '', timedOut = false;
    const child = spawn(node, [script], { cwd: output, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, timeoutMs);
    child.stdout.on('data', block => { stdout = (stdout + block.toString()).slice(-256 * 1024); });
    child.stderr.on('data', block => { stderr = (stderr + block.toString()).slice(-256 * 1024); });
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', code => { clearTimeout(timer); resolveResult({ code, stdout, stderr, timedOut }); });
  });
  await writeFile(join(run, 'stdout.log'), result.stdout);
  await writeFile(join(run, 'stderr.log'), result.stderr);
  if (result.code !== 0 || result.timedOut) throw new Error(`Packaged startup failed (${result.timedOut ? 'timeout' : result.code}); see ${run}. ${result.stderr.slice(-1800)}`);
  const proof = JSON.parse(result.stdout.trim().split('\n').at(-1));
  await verifyRelease(output); // Startup must not mutate or populate the distributable.
  await writeFile(join(run, 'result.json'), JSON.stringify({ ...proof, payload, output }, null, 2) + '\n');
  return { ...proof, run, output };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    if (!process.argv[2]) throw new Error('Usage: node tools/verify-release-startup.mjs RELEASE_DIRECTORY');
    console.log(JSON.stringify(await verifyReleaseStartup(process.argv[2]), null, 2));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
