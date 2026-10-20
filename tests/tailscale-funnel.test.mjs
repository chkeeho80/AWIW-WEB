import test from 'node:test';
import assert from 'node:assert/strict';
import { createTailscaleFunnel, tailscaleHostname, tailscaleSetupUrl } from '../backend/tailscale-funnel.mjs';

const hostname = 'awiw-fixture.tail1234.ts.net';
const file = { isFile: () => true, isSymbolicLink: () => false };
function fixture(options = {}) {
  const calls = [], spawns = [];
  const helper = createTailscaleFunnel({ platform: 'win32', programFiles: 'C:\\Program Files', lstatImpl: async () => file,
    executeImpl: async (executable, args, settings) => {
      calls.push({ executable, args, settings });
      return { stdout: JSON.stringify(args[0] === 'status'
        ? { BackendState: 'Running', Self: { DNSName: hostname + '.', TailscaleIPs: ['synthetic-private-IP'] }, AuthURL: 'https://auth.invalid/private', Peer: { secret: 'private-peer' } }
        : {}) };
    },
    spawnImpl: (executable, args, settings) => { const child = { fixture: true }; spawns.push({ executable, args, settings, child }); return child; },
    ...options });
  return { helper, calls, spawns };
}

test('Tailscale status exposes only readiness and the authenticated device DNS hostname', async () => {
  const f = fixture(); const status = await f.helper.status();
  assert.equal(status.installed, true); assert.equal(status.loggedIn, true); assert.equal(status.ready, true); assert.equal(status.hostname, hostname);
  assert.deepEqual(f.calls[0].args, ['status', '--json', '--peers=false']);
  assert.equal(f.calls[0].executable, 'C:\\Program Files\\Tailscale\\tailscale.exe');
  assert.equal(f.calls[0].settings.shell, false); assert.equal(f.calls[0].settings.windowsHide, true);
  for (const value of ['AuthURL', 'TailscaleIPs', 'Peer', 'synthetic-private-IP', 'private-peer']) assert.equal(JSON.stringify(status).includes(value), false);
  await f.helper.status(); assert.equal(f.calls.length, 1, 'polling reuses the short status cache');
});

test('a valid Tailscale identity is required and private login URLs never reach errors', async () => {
  for (const raw of [{ BackendState: 'NeedsLogin', AuthURL: 'https://login.tailscale.com/private' },
    { BackendState: 'Running', Self: { DNSName: 'https://evil.example/' } },
    { BackendState: 'Stopped', Self: { DNSName: hostname } }]) {
    const f = fixture({ executeImpl: async () => ({ stdout: JSON.stringify(raw) }) });
    const status = await f.helper.status(); assert.equal(status.ready, false); assert.equal(status.hostname, null);
    await assert.rejects(f.helper.launch({ port: 12345, hostname }), { statusCode: 409 });
    assert.equal(f.spawns.length, 0); assert.equal(JSON.stringify(status).includes('https://login'), false);
  }
  for (const invalid of ['localhost', 'evil.ts.net.evil', 'x.ts.net:443', 'https://x.y.ts.net', 'x.y.ts.net/path', '-bad.y.ts.net', 'a..ts.net', 'user@a.b.ts.net']) assert.equal(tailscaleHostname(invalid), null);
});

test('Funnel owns one foreground process for a dedicated loopback listener, with no background or reset commands', async () => {
  const f = fixture(); const child = await f.helper.launch({ port: 54321, hostname });
  assert.equal(child, f.spawns[0].child);
  assert.deepEqual(f.calls[1].args, ['funnel', 'status', '--json']);
  assert.deepEqual(f.spawns[0].args, ['funnel', '--https=443', 'http://127.0.0.1:54321']);
  assert.equal(f.spawns[0].settings.windowsHide, true); assert.equal(f.spawns[0].settings.shell, false);
  assert.deepEqual(f.spawns[0].settings.stdio, ['ignore', 'pipe', 'pipe']);
  for (const name of Object.keys(f.spawns[0].settings.env)) assert.equal(/TOKEN|SECRET|KEY|NODE_OPTIONS|TS_/i.test(name), false);
  for (const port of [4173, 80, 0, 65536, '54321']) await assert.rejects(f.helper.launch({ port, hostname }), { code: 'remote_tailscale_target_invalid' });
});

test('existing background or foreground Serve/Funnel configurations are never overwritten', async () => {
  for (const config of [{ TCP: { 443: { HTTPS: true } } }, { Web: { [hostname + ':443']: { Handlers: { '/': { Proxy: 'http://127.0.0.1:9999' } } } } },
    { AllowFunnel: { [hostname + ':443']: true } }, { Foreground: { unrelated: { TCP: { 443: { HTTPS: true } } } } }]) {
    const f = fixture({ executeImpl: async (_path, args) => ({ stdout: JSON.stringify(args[0] === 'status' ? { BackendState: 'Running', Self: { DNSName: hostname } } : config) }) });
    await assert.rejects(f.helper.launch({ port: 54321, hostname }), { code: 'remote_tailscale_port_in_use' });
    assert.equal(f.spawns.length, 0);
  }
});

test('missing executable, unreadable sharing config and changed identity fail closed', async () => {
  const missing = fixture({ lstatImpl: async () => { throw new Error('Synthetic missing'); } });
  assert.equal((await missing.helper.status()).installed, false); assert.equal(missing.calls.length, 0);
  const changed = fixture(); await assert.rejects(changed.helper.launch({ port: 54321, hostname: 'other.tail1234.ts.net' }), { code: 'remote_tailscale_identity_changed' });
  const unreadable = fixture({ executeImpl: async (_path, args) => {
    if (args[0] === 'funnel') throw new Error('Sensitive CLI failure');
    return { stdout: JSON.stringify({ BackendState: 'Running', Self: { DNSName: hostname } }) };
  } });
  await assert.rejects(unreadable.helper.launch({ port: 54321, hostname }), { code: 'remote_tailscale_configuration_unavailable' });
  assert.equal(unreadable.spawns.length, 0);
});

test('only the official HTTPS/Funnel feature permission link can be shown, never a login AuthURL', () => {
  assert.equal(tailscaleSetupUrl('Enable Funnel:\nhttps://login.tailscale.com/f/funnel?node=n1234\n'), 'https://login.tailscale.com/f/funnel?node=n1234');
  for (const text of ['https://login.tailscale.com/a/private-token', 'https://login.tailscale.com/f/funnel?node=n1&token=private',
    'https://login.tailscale.com.evil/f/funnel?node=n1', 'http://login.tailscale.com/f/funnel?node=n1',
    'https://login.tailscale.com/f/funnel?node=n1#private']) assert.equal(tailscaleSetupUrl(text), null);
});
