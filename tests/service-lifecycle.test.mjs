import test from 'node:test';
import assert from 'node:assert/strict';
import { createServiceLifecycle } from '../backend/service-lifecycle.mjs';

test('cleanup uses dependency order, skips uncreated services and closes extra resources in reverse order', async () => {
  const events = [], lifecycle = createServiceLifecycle({ order: ['worker', 'notStarted', 'storage'] });
  lifecycle.register('storage', () => events.push('storage'));
  lifecycle.register('worker', async () => events.push('worker'));
  lifecycle.register('extra1', () => events.push('extra1'));
  lifecycle.register('extra2', () => events.push('extra2'));
  const closing = lifecycle.close();
  assert.equal(lifecycle.close(), closing);
  await closing;
  await lifecycle.close();
  assert.deepEqual(events, ['worker', 'storage', 'extra2', 'extra1']);
  assert.throws(() => lifecycle.register('later', () => {}), /during shutdown/);
  await assert.rejects(lifecycle.start('later', () => ({})), /during shutdown/);
});

test('every cleanup runs after synchronous and asynchronous failures, retaining each resource and cause', async () => {
  const sync = new Error('sync failure'), asyncFailure = new Error('async failure'), events = [];
  const lifecycle = createServiceLifecycle({ order: ['sync', 'async', 'healthy'] });
  lifecycle.register('sync', () => { events.push('sync'); throw sync; });
  lifecycle.register('async', async () => { events.push('async'); throw asyncFailure; });
  lifecycle.register('healthy', () => events.push('healthy'));
  const closing = lifecycle.close();
  await assert.rejects(closing, error => {
    assert.ok(error instanceof AggregateError);
    assert.deepEqual(error.errors.map(e => [e.message, e.cause]), [
      ['Failed to close sync.', sync], ['Failed to close async.', asyncFailure],
    ]);
    return true;
  });
  assert.equal(lifecycle.close(), closing);
  assert.deepEqual(events, ['sync', 'async', 'healthy']);
});

test('startup rollback keeps the primary error and reports additional cleanup failures', async () => {
  const startup = new Error('startup failed'), cleanup = new Error('cleanup failed');
  const lifecycle = createServiceLifecycle();
  await lifecycle.start('first', () => ({ close() { throw cleanup; } }));
  await assert.rejects(lifecycle.rollback(startup), error => {
    assert.ok(error instanceof AggregateError);
    assert.equal(error.cause, startup);
    assert.equal(error.errors[0], startup);
    assert.equal(error.errors[1].cause, cleanup);
    return true;
  });
  await assert.rejects(createServiceLifecycle().rollback(startup), error => error === startup);
});

test('shutdown waits for pending creation and closes that resource exactly once', async () => {
  const lifecycle = createServiceLifecycle();
  let created, count = 0;
  const ready = new Promise(resolve => { created = resolve; });
  const starting = lifecycle.start('pending', () => ready);
  assert.throws(() => lifecycle.register('pending', () => {}), /already registered/);
  const closing = lifecycle.close();
  created({ close() { count++; } });
  await starting;
  await closing;
  assert.equal(count, 1);
});

test('failed creation does not register a nonexistent resource or skip existing cleanup', async () => {
  const error = new Error('creation failed'), events = [], lifecycle = createServiceLifecycle();
  await lifecycle.start('healthy', () => ({ close() { events.push('healthy'); } }));
  await assert.rejects(lifecycle.start('failed', () => { throw error; }), value => value === error);
  await lifecycle.close();
  assert.deepEqual(events, ['healthy']);
});
