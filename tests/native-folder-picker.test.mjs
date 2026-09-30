import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { createNativeFolderPicker, runWindowsFolderDialog } from '../backend/native-folder-picker.mjs';

async function fixture(t) {
  const path = await mkdtemp(join(tmpdir(), 'awiw-folder-picker-'));
  t.after(() => rm(path, { recursive: true, force: true }));
  return path;
}
const tick = () => new Promise(resolve => setImmediate(resolve));
const waitForAbort = ({ signal }) => new Promise((resolve, reject) => {
  signal.addEventListener('abort', () => reject(Object.assign(new Error('Cancelled'), { name: 'AbortError' })), { once: true });
});

test('returns canonical existing folder and starts at the closest existing parent', async t => {
  const root = await fixture(t), selected = join(root, '한글 models');
  await mkdir(selected);
  let input;
  const picker = createNativeFolderPicker({ platform: 'win32', runDialog: async options => { input = options; return selected; } });
  assert.deepEqual(await picker.pick({ initialPath: join(root, 'not-created', 'output') }), { supported: true, cancelled: false, path: await realpath(selected) });
  assert.equal(input.initialPath, await realpath(root));
  await picker.close();
});

test('starts from a file parent and returns cancellation without changing a path', async t => {
  const root = await fixture(t), file = join(root, 'input.json');
  await writeFile(file, '{}');
  let input;
  const picker = createNativeFolderPicker({ platform: 'win32', runDialog: async options => { input = options; return null; } });
  assert.deepEqual(await picker.pick({ initialPath: file }), { supported: true, cancelled: true });
  assert.equal(input.initialPath, await realpath(root));
});

test('unsupported platforms do not spawn a process and report web fallback availability', async () => {
  const picker = createNativeFolderPicker({ platform: 'linux', runDialog: () => assert.fail('No native helper on unsupported platforms') });
  assert.deepEqual(await picker.pick(), { supported: false, reason: 'unsupported-platform' });
});

test('rejects unsafe or relative initial paths before opening the picker', async () => {
  const picker = createNativeFolderPicker({ platform: 'win32', runDialog: () => assert.fail('Invalid input must not open a dialog') });
  for (const initialPath of ['relative', '\0', 12, {}, 'x'.repeat(32768)]) {
    await assert.rejects(picker.pick({ initialPath }), error => error.statusCode === 400);
  }
});

test('rejects file, missing, blank and invalid native selection responses', async t => {
  const root = await fixture(t), file = join(root, 'ordinary.txt');
  await writeFile(file, 'test');
  for (const selected of [file, join(root, 'gone'), '', 'relative', {}, '\0']) {
    const picker = createNativeFolderPicker({ platform: 'win32', runDialog: async () => selected });
    await assert.rejects(picker.pick(), error => error.statusCode === 400);
  }
});

test('permits only one dialog and releases its lock after cancellation', async () => {
  const picker = createNativeFolderPicker({ platform: 'win32', runDialog: waitForAbort });
  const controller = new AbortController();
  const first = picker.pick({ signal: controller.signal });
  await tick();
  await assert.rejects(picker.pick(), error => error.statusCode === 409 && error.code === 'PICKER_BUSY');
  controller.abort();
  assert.deepEqual(await first, { supported: true, cancelled: true });
  const alreadyCancelled = new AbortController(); alreadyCancelled.abort();
  assert.deepEqual(await picker.pick({ signal: alreadyCancelled.signal }), { supported: true, cancelled: true });
  await picker.close();
});

test('closing the service aborts the pending helper and prevents subsequent dialogs', async () => {
  const picker = createNativeFolderPicker({ platform: 'win32', runDialog: waitForAbort });
  const pending = picker.pick();
  await tick();
  await picker.close();
  assert.deepEqual(await pending, { supported: true, cancelled: true });
  await assert.rejects(picker.pick(), error => error.code === 'PICKER_CLOSED');
});

test('timeout aborts the owned helper and allows another attempt', async () => {
  const keepAlive = setTimeout(() => {}, 1000);
  try {
    const picker = createNativeFolderPicker({ platform: 'win32', runDialog: waitForAbort, timeoutMs: 20 });
    await assert.rejects(picker.pick(), error => error.statusCode === 408 && error.code === 'PICKER_TIMEOUT');
    await assert.rejects(picker.pick(), error => error.code === 'PICKER_TIMEOUT');
    await picker.close();
  } finally { clearTimeout(keepAlive); }
});

function helperFixture() {
  const child = new EventEmitter();
  child.stdin = new PassThrough(); child.stdout = new PassThrough(); child.stderr = new PassThrough();
  child.kills = 0;
  child.kill = () => { child.kills++; queueMicrotask(() => child.emit('close', null)); return true; };
  return child;
}

test('Windows adapter sends Unicode and command-like paths only through JSON stdin', async () => {
  const child = helperFixture(); let invocation, stdin = '';
  child.stdin.on('data', data => { stdin += data; });
  const path = 'C:\\한글\\$(Write-Output secret); literal';
  const result = runWindowsFolderDialog({ initialPath: path, spawnImpl: (...args) => { invocation = args; return child; } });
  assert.equal(invocation[2].windowsHide, true);
  assert.equal(invocation[2].shell, false);
  assert.ok(invocation[1].includes('-STA'));
  assert.ok(!invocation[1].some(argument => argument.includes(path)));
  assert.deepEqual(JSON.parse(stdin), { initialPath: path });
  const response = Buffer.from(JSON.stringify({ cancelled: false, path }));
  // Split a Unicode character across stdout chunks.
  for (const byte of response) child.stdout.write(Buffer.from([byte]));
  child.emit('close', 0);
  assert.equal(await result, path);
});

test('Windows adapter cancellation terminates only its helper and waits for close', async () => {
  const child = helperFixture(), controller = new AbortController();
  const result = runWindowsFolderDialog({ signal: controller.signal, spawnImpl: () => child });
  controller.abort();
  await assert.rejects(result, error => error.name === 'AbortError');
  assert.equal(child.kills, 1);
});

test('Windows adapter reports user cancellation and hides native error diagnostics', async () => {
  const cancelledChild = helperFixture();
  const cancelled = runWindowsFolderDialog({ spawnImpl: () => cancelledChild });
  cancelledChild.stdout.end('{"cancelled":true}'); cancelledChild.emit('close', 0);
  assert.equal(await cancelled, null);
  const failedChild = helperFixture();
  const failed = runWindowsFolderDialog({ spawnImpl: () => failedChild });
  failedChild.stderr.write('private native diagnostics'); failedChild.emit('close', 1);
  await assert.rejects(failed, error => error.code === 'PICKER_UNAVAILABLE' && !error.message.includes('private'));
});

test('Windows adapter rejects invalid and excessive helper output', async () => {
  for (const output of ['not json', '{"cancelled":false}', 'x'.repeat(128 * 1024 + 1)]) {
    const child = helperFixture();
    const pending = runWindowsFolderDialog({ spawnImpl: () => child });
    child.stdout.write(output); child.emit('close', 0);
    await assert.rejects(pending, error => error.code === 'PICKER_INVALID_RESPONSE');
  }
});

test('fixed Windows native helper compiles without creating a dialog', { skip: process.platform !== 'win32' }, async () => {
  const helper = fileURLToPath(new URL('../backend/native-folder-picker.ps1', import.meta.url));
  const { stdout } = await promisify(execFile)('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-File', helper, '-CompileOnly'], { windowsHide: true, timeout: 30_000, maxBuffer: 256 * 1024 });
  assert.deepEqual(JSON.parse(stdout), { compiled: true });
});

test('hidden Windows helper reads stdin and prepares the real folder COM object without showing UI', { skip: process.platform !== 'win32' }, async t => {
  const root = await fixture(t), initialPath = join(root, '한글 models');
  await mkdir(initialPath);
  const helper = fileURLToPath(new URL('../backend/native-folder-picker.ps1', import.meta.url));
  const response = await new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-File', helper, '-CheckOnly'], { windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'pipe'], timeout: 30_000 });
    let stdout = '', stderr = '';
    child.stdout.setEncoding('utf8'); child.stdout.on('data', data => { stdout += data; });
    child.stderr.setEncoding('utf8'); child.stderr.on('data', data => { stderr += data; });
    child.on('error', reject);
    child.on('close', code => {
      if (code !== 0) return reject(new Error(`COM setup check failed (${code}): ${stderr}`));
      try { resolve(JSON.parse(stdout)); } catch (error) { reject(error); }
    });
    child.stdin.end(JSON.stringify({ initialPath }));
  });
  assert.equal(response.ready, true);
  assert.equal(response.initialPath, initialPath);
  assert.equal(response.options & 0x20, 0x20); // FOS_PICKFOLDERS
  assert.equal(response.options & 0x40, 0x40); // FOS_FORCEFILESYSTEM
  assert.equal(response.options & 0x800, 0x800); // FOS_PATHMUSTEXIST
});
