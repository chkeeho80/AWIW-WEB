import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';
import { PassThrough } from 'node:stream';
import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdtemp, readFile, readdir, rm, symlink, unlink, writeFile, mkdir } from 'node:fs/promises';
import { join, relative, isAbsolute, sep } from 'node:path';
import { ensureDevelopmentDirectory, workspaceRoot } from '../tools/development-paths.mjs';
import { createMcpTunnelClient, expandTunnelArchive, MCP_TUNNEL_RELEASE } from '../backend/mcp-tunnel-client.mjs';
import { createTunnelCredentials, runTunnelDpapi } from '../backend/mcp-tunnel-credentials.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
const archive = Buffer.from('synthetic pinned archive for an offline installation test');
const contents = { 'tunnel-client.exe': 'synthetic client; never executed', 'cloudflared.exe': 'synthetic cloudflared; never executed', LICENSE: 'test license', NOTICE: 'test notice' };
const release = { version: '0.0.16', source: MCP_TUNNEL_RELEASE.source, bytes: archive.length, sha256: hash(archive), files: Object.fromEntries(Object.entries(contents).map(([name, body]) => [name, hash(body)])) };
async function fixture(t) {
  const parent = await ensureDevelopmentDirectory(workspaceRoot, 'runs', 'mcp-tunnel-support');
  const directory = await mkdtemp(join(parent, 'fixture-'));
  t.after(async () => { const local = relative(parent, directory); assert.ok(local && !isAbsolute(local) && local !== '..' && !local.startsWith('..' + sep)); await rm(directory, { recursive: true, force: true }); });
  return directory;
}
const extract = async ({ destination }) => { for (const [name, value] of Object.entries(contents)) await writeFile(join(destination, name), value); };
const clientOptions = directory => ({ directory, platform: 'win32', arch: 'x64', release, fetchImpl: async source => { assert.equal(source, release.source); return new Response(archive); }, extractArchive: extract });

test('official installer pins the reviewed version, source, archive and all seven release files', () => {
  assert.equal(MCP_TUNNEL_RELEASE.version, '0.0.16');
  assert.equal(MCP_TUNNEL_RELEASE.bytes, 28122468);
  assert.equal(MCP_TUNNEL_RELEASE.sha256, 'edef7241b0c647fcb30f1a80ff376b6b25c51927960f257a3f01e21b17c2aba6');
  assert.equal(Object.keys(MCP_TUNNEL_RELEASE.files).length, 7);
  assert.ok(MCP_TUNNEL_RELEASE.files.LICENSE); assert.ok(MCP_TUNNEL_RELEASE.files.NOTICE);
  assert.ok(MCP_TUNNEL_RELEASE.source.startsWith('https://github.com/openai/tunnel-client/releases/download/v0.0.16/'));
});

test('offline install verifies before atomic publication, retains notices and installs only once', async t => {
  const directory = await fixture(t), phases = []; let downloads = 0;
  const client = createMcpTunnelClient({ ...clientOptions(directory), fetchImpl: async () => { downloads++; return new Response(archive); } });
  assert.deepEqual(await client.status(), { installed: false, supported: true, version: '0.0.16', downloadBytes: archive.length, installing: false });
  await client.install({ onProgress: progress => { phases.push(progress.phase); assert.equal(progress.downloadBytes, archive.length); } });
  assert.equal((await client.status()).installed, true); assert.ok(phases.includes('verifying')); assert.equal(phases.at(-1), 'installed');
  assert.equal(await readFile(join(directory, 'client/0.0.16/LICENSE'), 'utf8'), contents.LICENSE);
  assert.equal(await readFile(join(directory, 'client/0.0.16/NOTICE'), 'utf8'), contents.NOTICE);
  assert.deepEqual(await readdir(join(directory, 'client')), ['0.0.16']);
  assert.equal(client.executablePath, join(directory, 'client/0.0.16/tunnel-client.exe'));
  const receipt = JSON.parse(await readFile(join(directory, 'client/0.0.16/installation.json'), 'utf8'));
  assert.equal(receipt.sha256, release.sha256); assert.equal(receipt.source, release.source);
  await client.install(); assert.equal(downloads, 1);
  const reopened = createMcpTunnelClient(clientOptions(directory)); assert.equal((await reopened.status()).installed, true);
  await writeFile(client.executablePath, 'changed executable'); assert.equal((await reopened.status()).installed, false);
  await assert.rejects(reopened.install(), { code: 'MCP_CLIENT_UNVERIFIED' }); assert.equal(await readFile(client.executablePath, 'utf8'), 'changed executable');
});

test('installer rejects wrong bytes, wrong hash, cancellation and extraction failure without publication', async t => {
  for (const [name, override, code] of [
    ['bytes', { fetchImpl: async () => new Response(Buffer.concat([archive, Buffer.from('overflow')])) }, 'MCP_CLIENT_INTEGRITY'],
    ['hash', { fetchImpl: async () => new Response(Buffer.alloc(archive.length)) }, 'MCP_CLIENT_INTEGRITY'],
    ['extract', { extractArchive: async () => { throw new Error('Synthetic extraction failure'); } }, undefined],
  ]) {
    const directory = join(await fixture(t), name), client = createMcpTunnelClient({ ...clientOptions(directory), ...override });
    await assert.rejects(client.install(), error => !code || error.code === code);
    assert.equal((await client.status()).installed, false); assert.deepEqual(await readdir(join(directory, 'client')), []);
  }
  const directory = await fixture(t), controller = new AbortController(); controller.abort();
  const client = createMcpTunnelClient(clientOptions(directory)); await assert.rejects(client.install({ signal: controller.signal }), { name: 'AbortError' });
  assert.equal((await client.status()).installed, false);
});

test('a live installation rejects duplicate starts and respects abort while streaming', async t => {
  const directory = await fixture(t), controller = new AbortController(); let started, releaseRead;
  const ready = new Promise(resolve => { started = resolve; });
  const response = new Response(new ReadableStream({ start(stream) { stream.enqueue(archive.subarray(0, 8)); started(); releaseRead = () => stream.enqueue(archive.subarray(8)); } }));
  const client = createMcpTunnelClient({ ...clientOptions(directory), fetchImpl: async () => response });
  const run = client.install({ signal: controller.signal }); await ready;
  await assert.rejects(client.install(), { code: 'MCP_CLIENT_BUSY' });
  controller.abort(); releaseRead(); await assert.rejects(run, { name: 'AbortError' });
  assert.equal((await client.status()).installed, false); assert.deepEqual(await readdir(join(directory, 'client')), []);
});

test('unsupported systems never download', async t => {
  const directory = await fixture(t); let calls = 0;
  const unsupported = createMcpTunnelClient({ directory, platform: 'linux', arch: 'x64', fetchImpl: () => { calls++; throw Error(); } });
  assert.equal((await unsupported.status()).supported, false); await assert.rejects(unsupported.install(), { code: 'MCP_CLIENT_UNSUPPORTED' }); assert.equal(calls, 0);
});

test('redirected installation boundaries are preserved', async t => {
  const directory = await fixture(t);
  const outside = join(directory, 'outside'), base = join(directory, 'data'); await mkdir(outside); await mkdir(base);
  const link = join(base, 'client');
  try { await symlink(outside, link, process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) { if (['EPERM', 'EACCES'].includes(error.code)) return t.skip('This environment disallows creating the isolated junction fixture.'); throw error; }
  try { const client = createMcpTunnelClient(clientOptions(base)); await assert.rejects(client.install(), { code: 'MCP_STORAGE_UNSAFE' }); assert.deepEqual(await readdir(outside), []); }
  finally { await unlink(link); }
});

function processFixture(onInput) {
  const child = new EventEmitter(); child.pid = 123; child.stdin = new PassThrough(); child.stdout = new PassThrough(); child.stderr = new PassThrough();
  child.kill = () => { queueMicrotask(() => child.emit('close', null)); return true; };
  let input = ''; child.stdin.on('data', chunk => { input += chunk; }); child.stdin.once('finish', () => { onInput(input, child); });
  return child;
}

test('fixed extraction helper sends paths on stdin and never executes caller text as shell code', async () => {
  const archive = 'C:\\test path\\$(not-code).zip', destination = 'C:\\test path\\unpacked';
  await expandTunnelArchive({ archive, destination, spawnProcess: (command, args, options) => {
    assert.equal(options.windowsHide, true); assert.equal(options.shell, false); assert.ok(!args.some(value => value.includes(archive) || value.includes(destination))); assert.ok(command.endsWith('powershell.exe'));
    return processFixture((input, child) => { assert.deepEqual(JSON.parse(input), { archive, destination }); child.stdout.end('{"ok":true}'); child.emit('close', 0); });
  } });
});

test('real Windows archive helper extracts only isolated synthetic release entries and preserves notices', { skip: process.platform !== 'win32' }, async t => {
  const directory = await fixture(t), archive = join(directory, 'synthetic release.zip'), destination = join(directory, 'synthetic unpacked'); await mkdir(destination);
  const script = "$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.IO.Compression; Add-Type -AssemblyName System.IO.Compression.FileSystem; $r=[Console]::In.ReadToEnd()|ConvertFrom-Json; $zip=[IO.Compression.ZipFile]::Open($r.path,[IO.Compression.ZipArchiveMode]::Create); try { foreach($name in $r.names){ $entry=$zip.CreateEntry($name); $writer=[IO.StreamWriter]::new($entry.Open()); try { $writer.Write('isolated synthetic release entry') } finally { $writer.Dispose() } } } finally { $zip.Dispose() }";
  await new Promise((resolve, reject) => {
    const child = spawn(join(process.env.SystemRoot || 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe'), ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, shell: false, stdio: ['pipe', 'ignore', 'ignore'] });
    child.once('error', reject); child.once('close', code => code === 0 ? resolve() : reject(new Error('The isolated zip fixture could not be prepared.')));
    child.stdin.end(JSON.stringify({ path: archive, names: Object.keys(MCP_TUNNEL_RELEASE.files) }));
  });
  await expandTunnelArchive({ archive, destination });
  assert.deepEqual((await readdir(destination)).sort(), Object.keys(MCP_TUNNEL_RELEASE.files).sort());
  assert.equal(await readFile(join(destination, 'NOTICE'), 'utf8'), 'isolated synthetic release entry');
});

const protect = async value => Buffer.from('encrypted synthetic fixture:' + value).toString('base64');
const unprotect = async value => Buffer.from(value, 'base64').toString().replace('encrypted synthetic fixture:', '');

test('credential default is session only; close forgets it and no plaintext file or parent env is written', async t => {
  const directory = await fixture(t), key = 'sk-synthetic-session-' + randomUUID(), original = process.env.CONTROL_PLANE_API_KEY;
  const credentials = await createTunnelCredentials({ directory, platform: 'win32', protect, unprotect });
  assert.deepEqual(credentials.status(), { configured: false, storage: 'none' });
  assert.deepEqual(await credentials.set(key), { configured: true, storage: 'session' }); assert.equal(await credentials.get(), key);
  assert.equal(process.env.CONTROL_PLANE_API_KEY, original); assert.deepEqual(await readdir(directory), []);
  assert.ok(!JSON.stringify(credentials.status()).includes(key)); await credentials.close(); assert.deepEqual(credentials.status(), { configured: false, storage: 'none' });
  await assert.rejects(credentials.get(), { code: 'MCP_CREDENTIAL_CLOSED' });
  const reopened = await createTunnelCredentials({ directory, platform: 'win32', protect, unprotect }); t.after(() => reopened.close()); assert.equal(await reopened.get(), '');
});

test('remember uses encrypted atomic storage, reopens lazily, removes on switching to session and survives failed replacement', async t => {
  const directory = await fixture(t), key = 'sk-synthetic-persist-' + randomUUID(); let decrypted = 0;
  const credentials = await createTunnelCredentials({ directory, platform: 'win32', protect, unprotect });
  assert.deepEqual(await credentials.set(key, { remember: true }), { configured: true, storage: 'windows-dpapi' });
  const filename = join(directory, 'credentials.dpapi.json'), raw = await readFile(filename, 'utf8'); assert.ok(!raw.includes(key)); assert.deepEqual(await readdir(directory), ['credentials.dpapi.json']);
  await credentials.close();
  const reopened = await createTunnelCredentials({ directory, platform: 'win32', protect: async () => { throw Error('Never expose a provider error with sk-private-value'); }, unprotect: async value => { decrypted++; return unprotect(value); } });
  t.after(() => reopened.close()); assert.equal(decrypted, 0); assert.equal(reopened.status().storage, 'windows-dpapi'); assert.equal(await reopened.get(), key); assert.equal(decrypted, 1);
  await assert.rejects(reopened.set('sk-replacement', { remember: true }), error => error.code === 'MCP_CREDENTIAL_UNAVAILABLE' && !error.message.includes('sk-private-value'));
  assert.equal(await readFile(filename, 'utf8'), raw); assert.equal(await reopened.get(), key);
  await reopened.set('sk-session-replacement'); assert.equal(reopened.status().storage, 'session'); assert.deepEqual(await readdir(directory), []);
  await reopened.remove(); assert.equal(await reopened.get(), ''); assert.equal(reopened.status().configured, false);
});

test('storage policy changes reuse the current key without returning it or requiring key reentry', async t => {
  const directory = await fixture(t), key = 'sk-storage-policy-' + randomUUID();
  const credentials = await createTunnelCredentials({ directory, platform: 'win32', protect, unprotect });
  await credentials.set(key);
  const persisted = await credentials.setStorage(true); assert.deepEqual(persisted, { configured: true, storage: 'windows-dpapi' }); assert.ok(!JSON.stringify(persisted).includes(key));
  assert.equal(await credentials.get(), key); await credentials.close();
  let decryptionCount = 0;
  const reopened = await createTunnelCredentials({ directory, platform: 'win32', protect, unprotect: async value => { decryptionCount++; return unprotect(value); } }); t.after(() => reopened.close());
  assert.equal(decryptionCount, 0);
  assert.deepEqual(await reopened.setStorage(false), { configured: true, storage: 'session' }); assert.equal(decryptionCount, 1); assert.deepEqual(await readdir(directory), []);
  assert.equal(await reopened.get(), key, 'removing local persistence does not erase or revoke the live session key');
  await reopened.close();
  const forgotten = await createTunnelCredentials({ directory, platform: 'win32', protect, unprotect }); t.after(() => forgotten.close()); assert.equal(await forgotten.get(), '');
  await assert.rejects(forgotten.setStorage(true), { code: 'MCP_CREDENTIAL_REQUIRED' });
  await assert.rejects(forgotten.setStorage(false), { code: 'MCP_CREDENTIAL_REQUIRED' });
  assert.throws(() => forgotten.setStorage('true'), { code: 'MCP_CREDENTIAL_INVALID' });
});

test('storage encryption, write, rename and removal failures preserve the previous key, encrypted file and policy', async t => {
  const directory = await fixture(t), key = 'sk-storage-rollback-' + randomUUID(), file = join(directory, 'credentials.dpapi.json');
  let failProtect = false, failWrite = false, failRename = false, failRemove = false;
  const credentials = await createTunnelCredentials({ directory, platform: 'win32', unprotect,
    protect: async value => { if (failProtect) throw Error('private native details ' + key); return protect(value); },
    storageFs: {
      writeFile: async (...args) => { if (failWrite) throw Error('private write details ' + key); return writeFile(...args); },
      rename: async (...args) => { if (failRename) throw Error('private rename details ' + key); const fs = await import('node:fs/promises'); return fs.rename(...args); },
      unlink: async (...args) => { if (failRemove && args[0] === file) throw Error('private removal details ' + key); return unlink(...args); },
    },
  }); t.after(() => credentials.close());
  await credentials.set(key, { remember: true }); const original = await readFile(file, 'utf8');
  const assertPreserved = async () => { assert.deepEqual(credentials.status(), { configured: true, storage: 'windows-dpapi' }); assert.equal(await credentials.get(), key); assert.equal(await readFile(file, 'utf8'), original); assert.deepEqual(await readdir(directory), ['credentials.dpapi.json']); };
  failProtect = true;
  await assert.rejects(credentials.setStorage(true), error => error.code === 'MCP_CREDENTIAL_UNAVAILABLE' && !error.message.includes(key)); await assertPreserved(); failProtect = false;
  failWrite = true;
  await assert.rejects(credentials.setStorage(true), error => error.code === 'MCP_CREDENTIAL_UNAVAILABLE' && !error.message.includes(key)); await assertPreserved(); failWrite = false;
  failRename = true;
  await assert.rejects(credentials.setStorage(true), error => error.code === 'MCP_CREDENTIAL_UNAVAILABLE' && !error.message.includes(key)); await assertPreserved(); failRename = false;
  failRemove = true;
  await assert.rejects(credentials.setStorage(false), error => error.code === 'MCP_CREDENTIAL_UNAVAILABLE' && !error.message.includes(key)); await assertPreserved(); failRemove = false;
  assert.deepEqual(await credentials.setStorage(false), { configured: true, storage: 'session' }); assert.equal(await credentials.get(), key); assert.deepEqual(await readdir(directory), []);
});

test('failed lazy decryption during a storage change preserves the saved record and previous policy', async t => {
  const directory = await fixture(t), key = 'sk-lazy-storage-' + randomUUID(), file = join(directory, 'credentials.dpapi.json');
  const original = await createTunnelCredentials({ directory, platform: 'win32', protect, unprotect }); await original.set(key, { remember: true }); await original.close();
  const raw = await readFile(file, 'utf8'); let failDecrypt = true;
  const reopened = await createTunnelCredentials({ directory, platform: 'win32', protect, unprotect: async value => { if (failDecrypt) throw Error('private DPAPI details'); return unprotect(value); } }); t.after(() => reopened.close());
  await assert.rejects(reopened.setStorage(false), { code: 'MCP_CREDENTIAL_UNAVAILABLE' }); assert.deepEqual(reopened.status(), { configured: true, storage: 'windows-dpapi' }); assert.equal(await readFile(file, 'utf8'), raw);
  failDecrypt = false; assert.equal(await reopened.get(), key); assert.deepEqual(await reopened.setStorage(false), { configured: true, storage: 'session' }); assert.deepEqual(await readdir(directory), []);
});

test('unsupported persistence and malformed saved credential records are rejected safely', async t => {
  const directory = await fixture(t), credentials = await createTunnelCredentials({ directory, platform: 'linux', protect, unprotect }); t.after(() => credentials.close());
  await assert.rejects(credentials.set('sk-valid', { remember: true }), { code: 'MCP_CREDENTIAL_UNSUPPORTED' });
  assert.throws(() => credentials.set('sk-invalid\nkey'), { code: 'MCP_CREDENTIAL_INVALID' });
  const malformed = join(directory, 'bad'); await mkdir(malformed); const raw = '{"plaintext":"sk-nope"}', file = join(malformed, 'credentials.dpapi.json'); await writeFile(file, raw);
  const damaged = await createTunnelCredentials({ directory: malformed }); t.after(() => damaged.close());
  assert.deepEqual(damaged.status(), { configured: false, storage: 'none', errorCode: 'MCP_CREDENTIAL_UNAVAILABLE' });
  await assert.rejects(damaged.get(), error => error.code === 'MCP_CREDENTIAL_UNAVAILABLE' && !error.message.includes('sk-nope'));
  assert.equal(await readFile(file, 'utf8'), raw, 'invalid saved data is preserved until an explicit set/remove');
  await damaged.set('sk-explicit-replacement'); assert.deepEqual(damaged.status(), { configured: true, storage: 'session' }); assert.deepEqual(await readdir(malformed), []);
});

test('corrupt DPAPI payload becomes a bounded feature error and explicit removal recovers it', async t => {
  const directory = await fixture(t), file = join(directory, 'credentials.dpapi.json'), raw = JSON.stringify({ version: 1, protection: 'windows-dpapi-current-user', ciphertext: 'YWJjZA==' });
  await writeFile(file, raw);
  const credentials = await createTunnelCredentials({ directory, platform: 'win32', unprotect: async () => { throw Error('native internal private details'); } }); t.after(() => credentials.close());
  await assert.rejects(credentials.get(), error => error.code === 'MCP_CREDENTIAL_UNAVAILABLE' && !error.message.includes('private details'));
  assert.deepEqual(credentials.status(), { configured: false, storage: 'none', errorCode: 'MCP_CREDENTIAL_UNAVAILABLE' }); assert.equal(await readFile(file, 'utf8'), raw);
  await credentials.remove(); assert.deepEqual(credentials.status(), { configured: false, storage: 'none' }); assert.deepEqual(await readdir(directory), []);
});

test('credential path redirects are rejected safely', async t => {
  const directory = await fixture(t);
  const outside = join(directory, 'outside'); await mkdir(outside); const link = join(directory, 'link');
  try { await symlink(outside, link, process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) { if (['EPERM', 'EACCES'].includes(error.code)) return t.skip('This environment disallows creating the isolated junction fixture.'); throw error; }
  try { await assert.rejects(createTunnelCredentials({ directory: link }), { code: 'MCP_STORAGE_UNSAFE' }); assert.deepEqual(await readdir(outside), []); } finally { await unlink(link); }
});

test('DPAPI helper never puts the key in argv or env and sanitizes failing native output', async () => {
  const secret = 'sk-synthetic-secret-' + randomUUID(); let calls = 0;
  const spawnProcess = (command, args, options) => {
    calls++; assert.equal(options.windowsHide, true); assert.equal(options.shell, false); assert.equal(options.env, undefined); assert.ok(!JSON.stringify({ command, args, options }).includes(secret));
    return processFixture((input, child) => { assert.deepEqual(JSON.parse(input), { operation: 'protect', value: secret }); child.stdout.end(JSON.stringify({ value: 'YWJjZA==' })); child.emit('close', 0); });
  };
  assert.equal(await runTunnelDpapi('protect', secret, { spawnProcess }), 'YWJjZA=='); assert.equal(calls, 1);
  await assert.rejects(runTunnelDpapi('protect', secret, { spawnProcess: () => processFixture((_input, child) => { child.stderr.end('Native bad key ' + secret); child.stdout.end(secret); child.emit('close', 1); }) }), error => error.code === 'MCP_CREDENTIAL_UNAVAILABLE' && !error.message.includes(secret));
});

test('real Windows DPAPI protects only an isolated synthetic test value and persists no plaintext', { skip: process.platform !== 'win32' }, async t => {
  const directory = await fixture(t), key = 'sk-isolated-dpapi-fixture-' + randomUUID();
  const credentials = await createTunnelCredentials({ directory }); await credentials.set(key, { remember: true }); await credentials.close();
  assert.ok(!(await readFile(join(directory, 'credentials.dpapi.json'), 'utf8')).includes(key));
  const reopened = await createTunnelCredentials({ directory }); t.after(() => reopened.close()); assert.equal(await reopened.get(), key); await reopened.remove(); assert.deepEqual(await readdir(directory), []);
});

test('real Windows storage switching preserves the same synthetic key across persistence and reopening', { skip: process.platform !== 'win32' }, async t => {
  const directory = await fixture(t), key = 'sk-isolated-storage-fixture-' + randomUUID();
  const credentials = await createTunnelCredentials({ directory }); await credentials.set(key);
  assert.deepEqual(await credentials.setStorage(true), { configured: true, storage: 'windows-dpapi' }); await credentials.close();
  assert.ok(!(await readFile(join(directory, 'credentials.dpapi.json'), 'utf8')).includes(key));
  const reopened = await createTunnelCredentials({ directory }); t.after(() => reopened.close());
  assert.deepEqual(await reopened.setStorage(false), { configured: true, storage: 'session' }); assert.equal(await reopened.get(), key); assert.deepEqual(await readdir(directory), []);
  await reopened.close();
  const forgotten = await createTunnelCredentials({ directory }); t.after(() => forgotten.close()); assert.equal(forgotten.status().configured, false);
});
