import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { createApp } from '../server.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';

test('server exposes edit preparation before Comfy routing and supports manual English without a prepared model', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-edit-prompt-http-'));
  const app = await createApp({ dataDir, civitaiOptions: { fetchImpl: () => { throw new Error('No external requests allowed.'); } } });
  t.after(async () => { await app.close(); assert.ok(resolve(dataDir).startsWith(resolve(tmpdir()) + sep)); await rm(dataDir, { recursive: true, force: true }); });
  const { item } = await app.comfy.environments.save({ name: 'Offline edit fixture', url: 'http://127.0.0.1:9/' });
  await listenForFetch(app.server);
  const base = `http://127.0.0.1:${app.server.address().port}/api/comfy/environments/${item.id}/image/edit/prompt-assist/`;
  const status = await fetch(base + 'status'); assert.equal(status.status, 200);
  assert.equal((await status.json()).code, 'prompt_assist_unavailable');
  const input = { engine: 'native-inpaint', operation: 'modify', replacementPrompt: '주전자를 청록색으로 바꿔줘', scenePrompt: '' };
  const post = body => fetch(base + 'prepare', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: JSON.stringify(body) });
  const unavailable = await post(input); assert.equal(unavailable.status, 409);
  assert.equal((await unavailable.json()).error.code, 'prompt_assist_unavailable');
  const manual = await post({ ...input, mode: 'manual', preparedReplacementPrompt: 'A turquoise teapot.', preparedScenePrompt: '' });
  assert.equal(manual.status, 200); const preview = await manual.json(); assert.equal(preview.method, 'manual');
  const resolved = app.imageEditPromptAssist.resolve(item.id, { ...input, preparedId: preview.preparedId });
  assert.equal(resolved.replacementPrompt, 'A turquoise teapot.'); assert.equal(resolved.promptPreparation.original.replacementPrompt, input.replacementPrompt);
  const unknown = await fetch(base.replace(item.id, 'missing') + 'status'); assert.equal(unknown.status, 404);
});
