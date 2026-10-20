import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';

const bindError = (code, attempt = 0) => Object.assign(new Error(`Fixture bind ${code} ${attempt}`), { code });

function fakeServer(outcomes, { synchronous = false } = {}) {
  const server = new EventEmitter(), calls = [], seenErrors = [], seenListening = [];
  const retainedError = error => seenErrors.push(error), retainedListening = () => seenListening.push(true);
  server.on('error', retainedError); server.on('listening', retainedListening);
  server.listen = (port, host) => {
    calls.push({ port, host, errors: server.listenerCount('error'), listening: server.listenerCount('listening') });
    const error = outcomes[calls.length - 1];
    if (synchronous && error) throw error;
    queueMicrotask(() => error ? server.emit('error', error) : server.emit('listening'));
    return server;
  };
  return { server, calls, seenErrors, seenListening, assertReleased([minPort, maxPort] = [49152, 65535]) {
    for (const call of calls) {
      assert.ok(Number.isInteger(call.port) && call.port >= minPort && call.port < maxPort);
      assert.equal(call.host, '127.0.0.1');
      assert.equal(call.errors, 2, 'Every attempt has only the caller and current bind error listeners.');
      assert.equal(call.listening, 2, 'Every attempt has only the caller and current bind success listeners.');
    }
    assert.deepEqual(server.listeners('error'), [retainedError], 'Temporary listeners are removed without removing caller listeners.');
    assert.deepEqual(server.listeners('listening'), [retainedListening]);
  } };
}

test('fetch listener succeeds on the first bind and preserves caller listeners', async () => {
  const f = fakeServer([]);
  await listenForFetch(f.server);
  assert.equal(f.calls.length, 1); assert.equal(f.seenListening.length, 1); assert.deepEqual(f.seenErrors, []);
  f.assertReleased();
});

test('fetch listener accepts a separate fetch-safe fixture range without changing its default', async () => {
  const f = fakeServer([]);
  await listenForFetch(f.server, { portRange: [20000, 40000] });
  assert.equal(f.calls.length, 1); assert.equal(f.seenListening.length, 1);
  f.assertReleased([20000, 40000]);
});

test('fetch listener retries an address collision before accepting the next bind', async () => {
  const collision = bindError('EADDRINUSE'), f = fakeServer([collision]);
  await listenForFetch(f.server, { platform: 'linux' });
  assert.equal(f.calls.length, 2); assert.deepEqual(f.seenErrors, [collision]); assert.equal(f.seenListening.length, 1);
  f.assertReleased();
});

test('Windows fetch listener reselects a port after reserved-range EACCES', async () => {
  const denied = bindError('EACCES'), f = fakeServer([denied]);
  await listenForFetch(f.server, { platform: 'win32' });
  assert.equal(f.calls.length, 2); assert.deepEqual(f.seenErrors, [denied]); assert.equal(f.seenListening.length, 1);
  f.assertReleased();
});

test('non-Windows EACCES fails immediately with the original bind error', async () => {
  const denied = bindError('EACCES'), f = fakeServer([denied]);
  await assert.rejects(listenForFetch(f.server, { platform: 'linux' }), error => error === denied);
  assert.equal(f.calls.length, 1); assert.deepEqual(f.seenErrors, [denied]); assert.equal(f.seenListening.length, 0);
  f.assertReleased();
});

for (const code of ['EADDRINUSE', 'EACCES']) test(`Windows fetch listener stops after 32 ${code} binds with the last original error`, async () => {
  const errors = Array.from({ length: 32 }, (_, index) => bindError(code, index)), f = fakeServer(errors);
  await assert.rejects(listenForFetch(f.server, { platform: 'win32' }), error => error === errors.at(-1));
  assert.equal(f.calls.length, 32); assert.deepEqual(f.seenErrors, errors); assert.equal(f.seenListening.length, 0);
  f.assertReleased();
});

test('other bind errors fail immediately without exhausting the port choices', async () => {
  for (const original of [bindError('EADDRNOTAVAIL'), bindError('EINVAL'), new TypeError('Fixture invalid listener')]) {
    const f = fakeServer([original]);
    await assert.rejects(listenForFetch(f.server, { platform: 'win32' }), error => error === original);
    assert.equal(f.calls.length, 1); assert.deepEqual(f.seenErrors, [original]); assert.equal(f.seenListening.length, 0);
    f.assertReleased();
  }
});

test('synchronous Windows bind denial uses the same bounded retry and listener cleanup', async () => {
  const denied = bindError('EACCES'), f = fakeServer([denied], { synchronous: true });
  await listenForFetch(f.server, { platform: 'win32' });
  assert.equal(f.calls.length, 2); assert.equal(f.seenListening.length, 1);
  f.assertReleased();
});
