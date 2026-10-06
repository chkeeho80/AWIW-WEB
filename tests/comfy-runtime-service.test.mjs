import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createComfyService } from '../backend/comfy.mjs';

test('parent Comfy shutdown blocks public Launcher calls before the runtime owner closes', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-runtime-parent-'));
  let releaseMonitor, monitorClosing = false;
  const monitorDrain = new Promise(resolve => { releaseMonitor = resolve; });
  const service = await createComfyService({ dataDir, resourceMonitor: {
    snapshot: async () => ({ gpus: [] }),
    close: () => { monitorClosing = true; return monitorDrain; },
  } });
  t.after(async () => { releaseMonitor(); await service.close(); await rm(dataDir, { recursive: true, force: true }); });
  const environment = (await service.environments.save({ name: 'Unstarted fixture', url: 'http://127.0.0.1:1/' })).item;
  const input = { environmentId: environment.id };
  assert.equal(Object.isFrozen(service.runtime), true);
  const direct = await service.runtime.readRuntime(input);
  const path = `/api/comfy/environments/${environment.id}/runtime`;
  assert.deepEqual(direct, (await service.handle({ method: 'GET', path })).data);
  const closing = service.close();
  assert.equal(closing, service.close());
  await assert.rejects(service.runtime.readRuntime(input), { statusCode: 503 });
  await assert.rejects(service.runtime.startRuntime(input), { statusCode: 503 });
  await assert.rejects(service.handle({ method: 'GET', path }), { statusCode: 503 });
  // The parent is still draining an earlier owner; Launcher has not closed yet.
  for (let attempt = 0; attempt < 20 && !monitorClosing; attempt++) await new Promise(resolve => setImmediate(resolve));
  assert.equal(monitorClosing, true);
  await assert.rejects(service.runtime.readLaunchOptions(input), { statusCode: 503 });
  releaseMonitor(); await closing;
});
