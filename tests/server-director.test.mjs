import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { createApp } from '../server.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';

test('Director HTTP owner saves Unicode scripts and plans durably, rejects stale writes and never submits unprepared video', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'awiw-director-http-'));
  const options = { dataDir: folder, appRoot: join(folder, 'product'), civitaiOptions: { fetchImpl() { throw new Error('This test stays offline.'); } } };
  let app;
  t.after(async () => {
    await app?.close();
    const child = relative(tmpdir(), folder);
    assert.ok(child && !child.startsWith('..') && !isAbsolute(child));
    await rm(folder, { recursive: true, force: true });
  });
  app = await createApp(options);
  await listenForFetch(app.server);
  const origin = 'http://127.0.0.1:' + app.server.address().port;
  async function request(path, body) {
    const response = await fetch(origin + path, { ...(body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: JSON.stringify(body) }) });
    return { status: response.status, data: await response.json() };
  }
  const script = '비가 그친 정원에서 작은 빛을 발견한다.\n'.repeat(550);
  const created = await request('/api/director/projects', { name: 'A garden story', script, language: 'Korean', targetSeconds: 20 });
  assert.equal(created.status, 201);
  assert.equal(created.data.script, script);
  const project = created.data;
  const plan = { title: 'The garden light', synopsis: 'A discovery in the garden.', bible: 'One gardener in a quiet garden.', shots: [{ id: 'shot_one', scene: 1, title: 'A discovery', description: 'The gardener notices the light.', prompt: 'A gardener walks slowly through the wet garden and discovers a small glowing flower.', duration: 5, connection: 'cut', sourceId: '', lastSourceId: '' }] };
  const saved = await request('/api/director/projects/' + project.id + '/save', { revision: project.revision, plan, comments: [{ id: 'note_one', shotId: 'shot_one', text: 'Let the gardener pause before reaching for the flower.', status: 'pending' }] });
  assert.equal(saved.status, 200);
  assert.equal(saved.data.plan.shots[0].id, 'shot_one');
  assert.equal(saved.data.comments[0].status, 'pending');
  assert.equal((await request('/api/director/projects/' + project.id + '/save', { revision: project.revision, idea: 'Stale edit' })).status, 409);
  assert.equal((await request('/api/director/projects/' + project.id + '/generate', { revision: saved.data.revision })).status, 400);
  assert.equal((await request('/api/director/projects')).data.items.length, 1);
  const status = await request('/api/director/status');
  assert.equal(status.status, 200);
  assert.equal(status.data.ready, false);
  assert.equal((await request('/api/app/runtime')).data.activeTaskCount, 0);
  await app.close();
  app = await createApp(options);
  const reopened = await app.director.read(project.id);
  assert.equal(reopened.script, script);
  assert.equal(reopened.plan.shots[0].prompt, plan.shots[0].prompt);
  assert.equal(reopened.comments[0].text, saved.data.comments[0].text);
  assert.equal(reopened.execution, null);
});

test('Director saved-work HTTP lifecycle preserves authored work and makes deletion recoverable', async t => {
  const folder = await mkdtemp(join(tmpdir(), 'awiw-director-saved-work-http-'));
  const app = await createApp({ dataDir: folder, appRoot: join(folder, 'product'), civitaiOptions: { fetchImpl() { throw new Error('This test stays offline.'); } } });
  t.after(async () => {
    await app.close();
    const child = relative(tmpdir(), folder);
    assert.ok(child && !child.startsWith('..') && !isAbsolute(child));
    await rm(folder, { recursive: true, force: true });
  });
  await listenForFetch(app.server);
  const origin = 'http://127.0.0.1:' + app.server.address().port;
  async function request(path, body) {
    const response = await fetch(origin + path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: JSON.stringify(body) });
    return { status: response.status, data: await response.json() };
  }
  let result = await request('/api/director/projects', { name: 'Saved film', idea: 'A paper boat reaches a lantern.', language: 'English' });
  assert.equal(result.status, 201);
  let project = result.data;
  const route = '/api/director/projects/' + project.id;
  assert.equal(project.saveKind, 'auto');
  result = await request(route + '/save', { revision: project.revision, saveKind: 'manual' });
  assert.equal(result.status, 200); project = result.data;
  assert.equal(project.saveKind, 'manual'); assert.ok(project.savedAt);
  result = await request(route + '/save', { revision: project.revision, saveKind: 'auto', style: 'Soft morning light' });
  assert.equal(result.status, 200); project = result.data;
  assert.equal(project.saveKind, 'manual');
  assert.equal((await request(route + '/delete', { revision: project.revision - 1 })).status, 409);
  result = await request(route + '/delete', { revision: project.revision });
  assert.equal(result.status, 200); project = result.data; assert.ok(project.deletedAt);
  assert.equal((await request('/api/director/projects')).data.items.length, 0);
  const deleted = (await request('/api/director/projects?includeDeleted=true')).data.items;
  assert.equal(deleted.length, 1); assert.equal(deleted[0].id, project.id);
  assert.equal((await request(route)).data.error.code, 'director_project_deleted');
  assert.equal((await request(route + '/save', { revision: project.revision, idea: 'Overwrite deleted work' })).status, 409);
  assert.equal((await request(route + '/restore', { revision: project.revision - 1 })).status, 409);
  result = await request(route + '/restore', { revision: project.revision });
  assert.equal(result.status, 200); project = result.data;
  assert.equal(project.deletedAt, null);
  assert.equal(project.idea, 'A paper boat reaches a lantern.'); assert.equal(project.style, 'Soft morning light');
  assert.equal(project.saveKind, 'manual');
  assert.equal((await request('/api/director/projects')).data.items[0].id, project.id);
});
