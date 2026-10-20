import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { createApp } from '../server.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import { composerHint } from '../src/composer-hints.js';
import { setLocale } from '../src/i18n.js';

test('Composer HTTP failures retain structured translation data and the diagnostic code', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-composer-hints-http-'));
  let app;
  t.after(async () => {
    setLocale('en');
    await app?.close();
    assert.ok(resolve(dataDir).startsWith(resolve(tmpdir()) + sep));
    assert.ok(dataDir.includes('awiw-composer-hints-http-'));
    await rm(dataDir, { recursive: true, force: true });
  });
  app = await createApp({ appRoot: dataDir, dataDir,
    civitaiOptions: { fetchImpl: () => { throw new Error('This test must remain offline.'); } } });
  const originalHandle = app.comfy.handle.bind(app.comfy);
  app.comfy.handle = request => {
    if (request.path.endsWith('/image/prepare')) throw Object.assign(new Error('Update ComfyUI: FixtureNode.'), {
      statusCode: 400, code: 'missing_nodes', messageCode: 'updateNodes', messageValues: { nodes: ['FixtureNode'] },
    });
    return originalHandle(request);
  };
  await listenForFetch(app.server);
  const response = await fetch(`http://127.0.0.1:${app.server.address().port}/api/comfy/environments/fixture/image/prepare`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: JSON.stringify({ settings: {} }),
  });
  assert.equal(response.status, 400);
  const { error } = await response.json();
  assert.deepEqual(error, { message: 'Update ComfyUI: FixtureNode.', code: 'missing_nodes',
    messageCode: 'updateNodes', messageValues: { nodes: ['FixtureNode'] } });
  setLocale('ko');
  assert.match(composerHint(error, 'message'), /ComfyUI.*업데이트.*FixtureNode/);
  setLocale('en');
  assert.equal(composerHint(error, 'message'), error.message);
});
