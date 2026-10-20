import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createTunnelHealthReader, readTunnelHealth } from '../backend/mcp-tunnel-health.mjs';

async function fixture(t, handler, ports = [0]) {
  const server = http.createServer(handler);
  let listening = false;
  for (const port of ports) {
    try {
      await new Promise((resolve, reject) => {
        const onError = error => { server.removeListener('listening', onListening); reject(error); };
        const onListening = () => { server.removeListener('error', onError); resolve(); };
        server.once('error', onError); server.once('listening', onListening); server.listen(port, '127.0.0.1');
      });
      listening = true; break;
    } catch (error) { if (error.code !== 'EADDRINUSE') throw error; }
  }
  if (!listening) throw new Error('No free fixture health port.');
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  return `http://127.0.0.1:${server.address().port}`;
}

test('owned health works on a valid local port blocked by the Fetch bad-port list', async t => {
  const paths = [];
  const base = await fixture(t, (req, res) => { paths.push(req.url); res.writeHead(200, { 'content-type': 'text/plain' }); res.end('ok'); }, [6667, 6668, 10080]);
  await assert.rejects(fetch(base + '/healthz'), error => error.cause?.message === 'bad port');
  assert.deepEqual(await readTunnelHealth(base + '/healthz'), { ok: true, status: 200 });
  assert.deepEqual(await readTunnelHealth(base.replace('127.0.0.1', 'localhost') + '/readyz'), { ok: true, status: 200 });
  assert.deepEqual(paths, ['/healthz', '/readyz']);
});

test('health reader accepts only the two exact owned-loopback endpoints before any network access', async () => {
  let requests = 0;
  const read = createTunnelHealthReader({ requestImpl() { requests++; throw new Error('Must not reach network.'); } });
  for (const url of ['https://127.0.0.1:4173/healthz', 'http://private.invalid:4173/healthz',
    'http://127.0.0.2:4173/healthz', 'http://[::1]:4173/healthz', 'http://localhost.evil:4173/healthz',
    'http://127.0.0.1/healthz', 'http://127.0.0.1:0/healthz', 'http://user:secret@127.0.0.1:4173/healthz',
    'http://127.0.0.1:4173/', 'http://127.0.0.1:4173/api/ai-connections', 'http://127.0.0.1:4173/healthz?token=secret',
    'http://127.0.0.1:4173/healthz#fragment', 'not-a-url']) {
    await assert.rejects(read(url), { code: 'MCP_HEALTH_URL_INVALID' });
  }
  await assert.rejects(read('http://127.0.0.1:4173/healthz', { redirect: 'follow' }), { code: 'MCP_HEALTH_URL_INVALID' });
  assert.equal(requests, 0);
});

test('health reader distinguishes unavailable status and never follows redirects', async t => {
  const paths = [];
  const base = await fixture(t, (req, res) => {
    paths.push(req.url);
    if (req.url === '/healthz') { res.writeHead(503); res.end('not yet'); }
    else { res.writeHead(302, { location: '/unexpected' }); res.end(); }
  });
  assert.deepEqual(await readTunnelHealth(base + '/healthz'), { ok: false, status: 503 });
  await assert.rejects(readTunnelHealth(base + '/readyz'), { code: 'MCP_HEALTH_REDIRECT' });
  assert.deepEqual(paths, ['/healthz', '/readyz']);
});

test('health reader bounds both declared and streaming response bodies without retaining their content', async t => {
  const base = await fixture(t, (req, res) => {
    if (req.url === '/healthz') { res.writeHead(200, { 'content-length': '4097' }); res.end('private'); }
    else { res.writeHead(200); res.write('a'.repeat(2048)); res.end('b'.repeat(2049)); }
  });
  await assert.rejects(readTunnelHealth(base + '/healthz'), { code: 'MCP_HEALTH_BODY_TOO_LARGE' });
  await assert.rejects(readTunnelHealth(base + '/readyz'), { code: 'MCP_HEALTH_BODY_TOO_LARGE' });
});

test('health reader has an overall timeout and honors cancellation', async t => {
  let requests = 0;
  const base = await fixture(t, (_req, res) => { requests++; res.writeHead(200); res.write('waiting'); });
  const read = createTunnelHealthReader({ timeoutMs: 80 });
  await assert.rejects(read(base + '/healthz'), { code: 'MCP_HEALTH_TIMEOUT' });
  const controller = new AbortController();
  const pending = read(base + '/readyz', { signal: controller.signal });
  setTimeout(() => controller.abort(), 10);
  await assert.rejects(pending, { code: 'MCP_HEALTH_ABORTED' });
  const before = requests;
  await assert.rejects(read(base + '/healthz', { signal: controller.signal }));
  assert.equal(requests, before);
});
