import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { createComfyTransport } from '../backend/comfy-transport.mjs';
import { createComfyRuntimeEnvironmentReader } from '../backend/comfy-runtime-environments.mjs';

const gate = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };

test('a stalled remote Comfy DNS lookup stays inside the health deadline while a live local registration remains discoverable', async t => {
  const dns = gate(), calls = [];
  const environments = [{ id: 'stopped-default', url: 'https://stalled-dns.invalid/', defaultForNewWork: true },
    { id: 'running', url: 'http://127.0.0.1:8188/' }];
  const transport = createComfyTransport({ requestTimeoutMs: 25,
    lookupImpl: () => dns.promise,
    fetchImpl: async url => { calls.push(String(url)); return Response.json({ system: {}, devices: [] }); } });
  t.after(() => transport.close());
  const read = createComfyRuntimeEnvironmentReader({ getEnvironments: () => environments, publicEnvironment: value => value,
    readHealth: async id => {
      let status = 'offline';
      try { await transport.request(environments.find(value => value.id === id), 'system_stats', { reportErrors: false }); status = 'online'; } catch {}
      return { environmentId: id, status, checkedAt: new Date().toISOString() };
    } });
  const started = performance.now(), rows = await read();
  assert.ok(performance.now() - started < 1000);
  assert.equal(rows.find(value => value.currentForNewWork).id, 'running');
  assert.equal(rows[0].runtimeState, 'offline'); assert.equal(rows[1].runtimeState, 'ready');
  assert.deepEqual(calls, ['http://127.0.0.1:8188/system_stats']);
  dns.resolve([{ address: '192.0.2.1', family: 4 }]); await tick();
  assert.equal(calls.length, 1, 'Late DNS results cannot dispatch a timed out request.');
});

test('closing a health transport releases an unresolved DNS probe without contacting its late result', async () => {
  const dns = gate(), entered = gate(); let dispatches = 0;
  const transport = createComfyTransport({ requestTimeoutMs: 5000,
    lookupImpl: () => { entered.resolve(); return dns.promise; }, fetchImpl: async () => { dispatches++; return Response.json({}); } });
  const pending = transport.request({ id: 'remote', url: 'https://stalled-dns.invalid/' }, 'system_stats');
  const rejected = assert.rejects(pending, error => error.statusCode === 503);
  await entered.promise; transport.close(); await rejected;
  dns.resolve([{ address: '192.0.2.1', family: 4 }]); await tick();
  assert.equal(dispatches, 0);
});

test('the bounded DNS path still rejects forbidden resolutions and unresolved hostnames before dispatch', async t => {
  let dispatches = 0;
  for (const lookupImpl of [async () => [{ address: '169.254.169.254', family: 4 }], async () => { throw new Error('Unresolved fixture'); }]) {
    const transport = createComfyTransport({ lookupImpl, requestTimeoutMs: 50,
      fetchImpl: async () => { dispatches++; return Response.json({}); } });
    t.after(() => transport.close());
    await assert.rejects(transport.request({ id: 'remote', url: 'https://fixture-dns.invalid/' }, 'system_stats'), error => error.statusCode === 400);
  }
  assert.equal(dispatches, 0);
});
