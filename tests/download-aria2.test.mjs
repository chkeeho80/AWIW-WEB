import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough, Writable } from 'node:stream';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { findAria2, downloadAria2, recoverAria2Control } from '../backend/download-aria2.mjs';
import { createAria2Broker } from '../backend/download-http-broker.mjs';

const secret = 'private-provider-secret';
const providerBody = Buffer.from('download bytes');
const fileResponse = (bytes = providerBody, extra = {}) => new Response(bytes, { headers: { 'content-length': String(bytes.length), ...extra } });
const fixture = async t => {
  const directory = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'awiw-aria2-')));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  return { directory, targetPath: path.join(directory, '.owned.part'), executable: path.join(directory, 'aria2c.exe') };
};
function fakeChild(action) {
  const child = new EventEmitter();
  child.stdout = new PassThrough(); child.stderr = new PassThrough(); child.kills = [];
  let input = '';
  child.stdin = new Writable({ write(chunk, _encoding, callback) { input += chunk.toString(); callback(); }, final(callback) { callback(); void action?.(child, input); } });
  child.kill = signal => { child.kills.push(signal); return true; };
  return child;
}

test('discovery probes an existing absolute executable and never falls back from an invalid configured path', async t => {
  const { executable, directory } = await fixture(t);
  await fs.writeFile(executable, 'test executable');
  const calls = [];
  const spawnImpl = (file, args, options) => {
    calls.push({ file, args, options });
    const child = fakeChild();
    queueMicrotask(() => { child.stdout.write('aria2 version 1.37.0\n'); child.emit('close', 0); });
    return child;
  };
  const detected = await findAria2(executable, { spawnImpl, platform: 'win32' });
  assert.deepEqual(detected, { path: executable, version: '1.37.0' });
  assert.equal(calls[0].options.shell, false); assert.equal(calls[0].options.windowsHide, true);
  assert.ok(calls[0].args.includes('--no-conf=true'));
  assert.equal(await findAria2(path.join(directory, 'missing.exe'), { env: { PATH: directory }, platform: 'win32', spawnImpl }), null);
  assert.equal(calls.length, 1);
  assert.deepEqual(await findAria2('', { env: { Path: directory }, platform: 'win32', spawnImpl }), detected);
});

test('discovery rejects wrappers, non-aria2 output, and configured relative paths', async t => {
  const { executable, directory } = await fixture(t); await fs.writeFile(executable, 'test executable');
  let calls = 0;
  const spawnImpl = () => { calls++; const child = fakeChild(); queueMicrotask(() => { child.stdout.write(`some tool ${secret}`); child.emit('close', 0); }); return child; };
  assert.equal(await findAria2(executable, { spawnImpl, platform: 'win32' }), null);
  assert.equal(await findAria2('aria2c.exe', { spawnImpl, platform: 'win32' }), null);
  const wrapper = path.join(directory, 'aria2c.cmd'); await fs.writeFile(wrapper, 'test wrapper');
  assert.equal(await findAria2(wrapper, { spawnImpl, platform: 'win32' }), null);
  assert.equal(calls, 1);
});

test('loopback broker exposes only one nonce route and validated metadata, forwarding no client secrets', async t => {
  const calls = [];
  const broker = await createAria2Broker({ sizeBytes: providerBody.length, openResponse: async options => { calls.push(options); return fileResponse(); } });
  t.after(() => broker.close());
  assert.equal(new URL(broker.url).hostname, '127.0.0.1');
  assert.match(new URL(broker.url).pathname, /^\/[a-f0-9]{48}\/file$/);
  const head = await fetch(broker.url, { method: 'HEAD' });
  assert.equal(head.status, 200); assert.equal(head.headers.get('content-length'), String(providerBody.length)); assert.equal(calls.length, 0);
  assert.equal((await fetch(new URL('/incorrect', broker.url))).status, 404);
  assert.equal((await fetch(broker.url, { method: 'POST' })).status, 405);
  const response = await fetch(broker.url, { headers: { Authorization: secret, Cookie: secret } });
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), providerBody);
  assert.equal(calls.length, 1); assert.equal(calls[0].method, 'GET'); assert.equal(calls[0].range, undefined);
  assert.equal('headers' in calls[0], false);
});

test('broker verifies exact single byte ranges and rejects malformed ranges before opening a provider response', async t => {
  const calls = [];
  const broker = await createAria2Broker({ sizeBytes: providerBody.length, openResponse: async options => {
    calls.push(options.range);
    return new Response(providerBody.subarray(2, 6), { status: 206, headers: { 'content-length': '4', 'content-range': `bytes 2-5/${providerBody.length}` } });
  } });
  t.after(() => broker.close());
  const response = await fetch(broker.url, { headers: { Range: 'bytes=2-5' } });
  assert.equal(response.status, 206); assert.deepEqual(Buffer.from(await response.arrayBuffer()), providerBody.subarray(2, 6));
  for (const range of ['bytes=1-2,4-5', 'bytes=-5', 'bytes=6-2', 'bytes=9007199254740999-', `bytes=${providerBody.length}-`]) assert.equal((await fetch(broker.url, { headers: { Range: range } })).status, 416);
  assert.deepEqual(calls, ['bytes=2-5']);
});

test('broker refuses ignored ranges, altered totals, mismatched lengths, and compressed responses', async t => {
  const variants = [
    fileResponse(),
    new Response('1234', { status: 206, headers: { 'content-range': 'bytes 2-5/99', 'content-length': '4' } }),
    new Response('1234', { status: 206, headers: { 'content-range': `bytes 3-6/${providerBody.length}`, 'content-length': '4' } }),
    new Response('1234', { status: 206, headers: { 'content-range': `bytes 2-5/${providerBody.length}`, 'content-length': '3' } }),
    new Response('1234', { status: 206, headers: { 'content-range': `bytes 2-5/${providerBody.length}`, 'content-length': '4', 'content-encoding': 'gzip' } }),
  ];
  for (const upstream of variants) {
    const broker = await createAria2Broker({ sizeBytes: providerBody.length, openResponse: async () => upstream });
    t.after(() => broker.close());
    assert.equal((await fetch(broker.url, { headers: { Range: 'bytes=2-5' } })).status, 502);
    assert.equal(broker.failure.code, 'ARIA2_INVALID_RESPONSE');
    await broker.close();
  }
});

test('broker bounds actual bytes and returns sanitized provider failures', async t => {
  const variants = [
    async () => new Response('too many bytes', { headers: { 'content-length': '4' } }),
    async () => new Response('12', { headers: { 'content-length': '4' } }),
    async () => { throw Object.assign(new Error(`Failed https://provider.example/file?token=${secret}`), { code: 'ARIA2_UPSTREAM_FAILED' }); },
  ];
  for (const openResponse of variants) {
    const broker = await createAria2Broker({ sizeBytes: 4, openResponse });
    t.after(() => broker.close());
    await assert.rejects(async () => { const response = await fetch(broker.url); if (response.status === 502) throw new Error('broker refused'); await response.arrayBuffer(); });
    assert.ok(broker.failure); assert.ok(!JSON.stringify(broker.failure).includes(secret)); assert.ok(!broker.failure.message.includes(secret));
    await broker.close();
  }
});

test('broker close aborts and waits for all provider requests before returning', async () => {
  let observedAbort = false, completed = false, started;
  const opened = new Promise(resolve => { started = resolve; });
  const broker = await createAria2Broker({ sizeBytes: 4, openResponse: ({ signal }) => new Promise((_resolve, reject) => {
    started(); signal.addEventListener('abort', () => { observedAbort = true; setTimeout(() => { completed = true; reject(new Error(secret)); }, 10); }, { once: true });
  }) });
  const request = fetch(broker.url).catch(() => null);
  await opened; await broker.close(); await request;
  assert.equal(observedAbort, true); assert.equal(completed, true); assert.equal(broker.failure, undefined);
});

test('transport uses structured safe options, stdin loopback input, validated broker data, and numeric progress', async t => {
  const { targetPath, executable, directory } = await fixture(t);
  const progress = [], calls = [];
  const spawnImpl = (file, args, options) => {
    calls.push({ file, args, options });
    return fakeChild(async (child, input) => {
      calls[0].input = input;
      child.stdout.write(`unsafe https://provider.example/?token=${secret}\n[#aabbcc 3B/${providerBody.length}B(20%) CN:4 DL:2B ETA:4s]\r`);
      const response = await fetch(input.split('\n')[0]); await fs.writeFile(targetPath, Buffer.from(await response.arrayBuffer()));
      child.emit('close', 0, null);
    });
  };
  const result = await downloadAria2({ executable, targetPath, sizeBytes: providerBody.length, openResponse: async () => fileResponse(), spawnImpl, onProgress: value => progress.push(value) });
  assert.deepEqual(result, { engine: 'aria2', receivedBytes: providerBody.length, totalBytes: providerBody.length, exitCode: 0 });
  assert.equal(calls[0].options.cwd, directory); assert.equal(calls[0].options.shell, false); assert.equal(calls[0].options.windowsHide, true);
  for (const arg of ['--no-conf=true', '--enable-rpc=false', '--continue=true', '--always-resume=true', '--allow-overwrite=false', '--auto-file-renaming=false', '--follow-torrent=false', '--follow-metalink=false', '--check-certificate=true', '--no-netrc=true']) assert.ok(calls[0].args.includes(arg));
  assert.ok(!calls[0].args.some(arg => arg.includes('http:') || arg.includes('https:') || arg.includes(secret)));
  assert.ok(calls[0].input.includes('http://127.0.0.1:')); assert.ok(!calls[0].input.includes(secret));
  assert.deepEqual(progress[0], { engine: 'aria2', receivedBytes: 3, totalBytes: providerBody.length, bytesPerSecond: 2 });
  await assert.rejects(fetch(calls[0].input.split('\n')[0]));
});

test('transport preserves partial and aria2 control files and sanitizes all failed process output', async t => {
  const { targetPath, executable } = await fixture(t);
  await fs.writeFile(targetPath, 'partial'); await fs.writeFile(targetPath + '.aria2', 'saved state');
  const spawnImpl = () => fakeChild(child => { child.stderr.write(secret); child.stdout.write(secret); queueMicrotask(() => child.emit('close', 24, null)); });
  await assert.rejects(downloadAria2({ executable, targetPath, openResponse: async () => fileResponse(), spawnImpl }), error => error.code === 'ARIA2_DOWNLOAD_FAILED' && error.exitCode === 24 && !error.message.includes(secret) && !JSON.stringify(error).includes(secret));
  assert.equal(await fs.readFile(targetPath, 'utf8'), 'partial'); assert.equal(await fs.readFile(targetPath + '.aria2', 'utf8'), 'saved state');
});

test('transport cancellation waits for process close and keeps resume state', async t => {
  const { targetPath, executable } = await fixture(t);
  await fs.writeFile(targetPath, 'partial'); await fs.writeFile(targetPath + '.aria2', 'saved state');
  const controller = new AbortController(); let child, started;
  const spawnStarted = new Promise(resolve => { started = resolve; });
  const download = downloadAria2({ executable, targetPath, signal: controller.signal, openResponse: async () => fileResponse(), spawnImpl: () => {
    child = fakeChild(() => started());
    child.kill = signal => { child.kills.push(signal); return true; }; return child;
  } });
  let settled = false; const observed = download.catch(error => { settled = true; return error; });
  await spawnStarted; controller.abort(new Error(secret));
  await new Promise(resolve => setImmediate(resolve)); assert.equal(settled, false); assert.deepEqual(child.kills, process.platform === 'win32' ? [] : ['SIGINT']);
  child.emit('close', null, 'SIGINT');
  const error = await observed; assert.equal(error.code, 'DOWNLOAD_CANCELED'); assert.ok(!error.message.includes(secret));
  assert.equal(await fs.readFile(targetPath + '.aria2', 'utf8'), 'saved state');
});

test('transport validates its stage and rejects missing completed files', async t => {
  const { targetPath, executable } = await fixture(t);
  await assert.rejects(downloadAria2({ executable, targetPath: targetPath + '\n  out=escape', openResponse: async () => fileResponse() }), error => error.code === 'ARIA2_INVALID_STAGE');
  await assert.rejects(downloadAria2({ executable, targetPath, openResponse: async () => fileResponse(), spawnImpl: () => fakeChild(child => queueMicrotask(() => child.emit('close', 0, null))) }), error => error.code === 'ARIA2_INCOMPLETE_DOWNLOAD');
});

test('transport repairs only an exact, structurally valid aria2 HTTP control temporary after process exit', async t => {
  const { targetPath, executable } = await fixture(t);
  await fs.writeFile(targetPath, 'partial');
  const valid = Buffer.alloc(39); valid.writeUInt16BE(1, 0); valid.writeUInt32BE(1024 * 1024, 10); valid.writeBigUInt64BE(1000n, 14); valid.writeUInt32BE(1, 30);
  await fs.writeFile(targetPath + '.aria2__temp', valid);
  const spawnImpl = () => fakeChild(child => queueMicrotask(() => child.emit('close', 1, null)));
  await assert.rejects(downloadAria2({ executable, targetPath, sizeBytes: 1000, openResponse: async () => fileResponse(), spawnImpl }), error => error.code === 'ARIA2_DOWNLOAD_FAILED');
  assert.deepEqual(await fs.readFile(targetPath + '.aria2'), valid);
  await fs.unlink(targetPath + '.aria2');
  valid.writeBigUInt64BE(999n, 14); await fs.writeFile(targetPath + '.aria2__temp', valid);
  await assert.rejects(downloadAria2({ executable, targetPath, sizeBytes: 1000, openResponse: async () => fileResponse(), spawnImpl }));
  assert.equal(await fs.stat(targetPath + '.aria2').catch(() => null), null);
  assert.deepEqual(await fs.readFile(targetPath + '.aria2__temp'), valid);
});

test('startup control recovery requires the exact decimal inode receipt and preserves an unowned existing control', async t => {
  const { targetPath } = await fixture(t);
  const bytes = Buffer.alloc(39); bytes.writeUInt16BE(1, 0); bytes.writeUInt32BE(1024 * 1024, 10); bytes.writeBigUInt64BE(1000n, 14); bytes.writeUInt32BE(1, 30);
  await fs.writeFile(targetPath + '.aria2__temp', bytes);
  const info = await fs.lstat(targetPath + '.aria2__temp', { bigint: true }), receipt = { dev: String(info.dev), ino: String(info.ino) };
  assert.deepEqual(await recoverAria2Control(targetPath, 1000), { recovered: false });
  assert.deepEqual(await recoverAria2Control(targetPath, 1000, { expectedTempIdentity: { ...receipt, ino: String(info.ino + 1n) } }), { recovered: false });
  assert.deepEqual(await recoverAria2Control(targetPath, 1000, { expectedTempIdentity: { dev: Number(info.dev), ino: Number(info.ino) } }), { recovered: false });
  await fs.writeFile(targetPath + '.aria2', bytes);
  const existing = await fs.lstat(targetPath + '.aria2', { bigint: true });
  assert.deepEqual(await recoverAria2Control(targetPath, 1000, { expectedTempIdentity: receipt }), { recovered: false });
  assert.equal((await fs.lstat(targetPath + '.aria2', { bigint: true })).ino, existing.ino);
  await fs.unlink(targetPath + '.aria2');
  const result = await recoverAria2Control(targetPath, 1000, { expectedTempIdentity: receipt });
  assert.equal(result.recovered, true); assert.equal(result.controlIdentity.ino, receipt.ino); assert.equal(result.controlIdentity.dev, receipt.dev);
  assert.deepEqual(await fs.readFile(targetPath + '.aria2'), bytes);
  assert.equal(await fs.stat(targetPath + '.aria2__temp').catch(() => null), null);
});

test('existing real aria2 executable responds to discovery', async t => {
  const detected = await findAria2(process.env.ARIA2_TEST_EXECUTABLE || '');
  if (!detected) { t.skip('aria2c is not installed on PATH'); return; }
  assert.ok(path.isAbsolute(detected.path)); assert.match(detected.version, /^\d+\.\d+\.\d+/);
});

test('real aria2 downloads into a fresh exclusive empty stage through the broker', async t => {
  const detected = await findAria2(process.env.ARIA2_TEST_EXECUTABLE || '');
  if (!detected) { t.skip('aria2c is not installed or ARIA2_TEST_EXECUTABLE is not set'); return; }
  const { targetPath } = await fixture(t); await fs.writeFile(targetPath, '', { flag: 'wx' });
  const result = await downloadAria2({ executable: detected.path, targetPath, sizeBytes: providerBody.length, openResponse: async () => fileResponse() });
  assert.equal(result.receivedBytes, providerBody.length); assert.deepEqual(await fs.readFile(targetPath), providerBody);
});

test('real aria2 cancellation preserves control state and resumes missing bytes with matching SHA256', { timeout: 30000 }, async t => {
  const detected = await findAria2(process.env.ARIA2_TEST_EXECUTABLE || '');
  if (!detected) { t.skip('aria2c is not installed or ARIA2_TEST_EXECUTABLE is not set'); return; }
  const { targetPath } = await fixture(t); await fs.writeFile(targetPath, '', { flag: 'wx' });
  const data = Buffer.alloc(32 * 1024 * 1024);
  for (let offset = 0; offset < data.length; offset++) data[offset] = offset % 251;
  const transferred = [0, 0]; let phase = 0;
  const openResponse = async ({ range, signal }) => {
    const match = range && /^bytes=(\d+)-(\d*)$/.exec(range);
    const start = match ? Number(match[1]) : 0, end = match?.[2] ? Number(match[2]) : data.length - 1;
    let offset = start, stopped = false;
    const stream = new ReadableStream({
      async pull(controller) {
        await new Promise(resolve => setTimeout(resolve, 40));
        if (stopped) return;
        if (signal.aborted) { stopped = true; controller.error(new Error('request canceled')); return; }
        const next = Math.min(offset + 64 * 1024, end + 1);
        transferred[phase] += next - offset; controller.enqueue(data.subarray(offset, next)); offset = next;
        if (offset > end) { stopped = true; controller.close(); }
      },
      cancel() { stopped = true; },
    });
    const headers = { 'content-length': String(end - start + 1) };
    if (range) headers['content-range'] = `bytes ${start}-${end}/${data.length}`;
    return new Response(stream, { status: range ? 206 : 200, headers });
  };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1800);
  await assert.rejects(downloadAria2({ executable: detected.path, targetPath, sizeBytes: data.length, connections: 4, signal: controller.signal, openResponse }), error => error.code === 'DOWNLOAD_CANCELED');
  clearTimeout(timer);
  const control = await fs.stat(targetPath + '.aria2').catch(() => null);
  assert.ok(control?.size > 0, `missing resume control; transferred=${transferred[0]}; files=${JSON.stringify(await fs.readdir(path.dirname(targetPath)))}`); assert.ok(transferred[0] > 0); assert.ok(transferred[0] < data.length);
  phase = 1;
  await downloadAria2({ executable: detected.path, targetPath, sizeBytes: data.length, connections: 4, openResponse });
  const digest = value => createHash('sha256').update(value).digest('hex');
  assert.equal(digest(await fs.readFile(targetPath)), digest(data));
  assert.ok(transferred[1] < data.length, `resume transferred ${transferred[1]} bytes instead of fewer than ${data.length}`);
});
