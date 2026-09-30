import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createPromptsService } from '../backend/prompts.mjs';

async function fixture(t, observer) {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'awiw-prompt-activity-'));
  const events = [];
  const service = await createPromptsService({ dataDir, onSaved: event => { events.push(event); observer?.(event); } });
  t.after(async () => { service.close(); await rm(dataDir, { recursive: true, force: true }); });
  const call = (method, route, body) => service.handle({ method, path: '/api/prompts/' + route, body }).then(r => r.data);
  return { service, call, events };
}

test('Saved changes create summaries while working-draft autosaves and unchanged collections stay quiet', async t => {
  const f = await fixture(t);
  let doc = await f.call('GET', 'state');
  doc.state.draft.title = 'Working only';
  doc = await f.call('PUT', 'state', doc);
  assert.equal(f.events.length, 0);
  doc.state.saved.push({ id: 'one', title: '한글 제목', positive: 'Private full prompt text' });
  doc = await f.call('PUT', 'state', doc);
  assert.equal(f.events.length, 1);
  assert.deepEqual(Object.keys(f.events[0]).sort(), ['action', 'id', 'title', 'updatedAt']);
  assert.equal(f.events[0].action, 'saved');
  assert.equal(f.events[0].title, '한글 제목');
  assert.doesNotMatch(JSON.stringify(f.events), /Private full/);
  assert.deepEqual(f.service.activitySaved(), f.events);
  doc.state.draft.title = 'Next keystroke';
  doc = await f.call('PUT', 'state', doc);
  assert.equal(f.events.length, 1);
  doc.state.saved[0].title = 'Revised';
  doc = await f.call('PUT', 'state', doc);
  assert.equal(f.events.at(-1).action, 'updated');
  doc.state.saved = [];
  await f.call('PUT', 'state', doc);
  assert.equal(f.events.at(-1).action, 'removed');
  assert.equal(f.events.at(-1).title, 'Revised');
  assert.deepEqual(f.service.activitySaved(), []);
});

test('rejected stale writes never publish and an observer cannot fail an already committed save', async t => {
  const f = await fixture(t, () => { throw new Error('Unavailable observer'); });
  const stale = await f.call('GET', 'state'), next = structuredClone(stale);
  next.state.saved.push({ id: 'one', title: 'Kept', positive: 'content' });
  await f.call('PUT', 'state', next);
  assert.equal((await f.call('GET', 'state')).state.saved[0].title, 'Kept');
  stale.state.saved.push({ id: 'two', title: 'Rejected', positive: 'not saved' });
  await assert.rejects(f.call('PUT', 'state', stale), { statusCode: 409 });
  assert.equal(f.events.length, 1);
});

test('portable import reports committed Saved changes only once', async t => {
  const f = await fixture(t), payload = { document: { format: 'awiw-prompts', schema_version: 1, state: { saved: [{ id: 'imported', title: 'Imported', positive: 'content' }] } } };
  await f.call('POST', 'import', payload);
  assert.equal(f.events.length, 1);
  assert.equal(f.events[0].id, 'imported');
  assert.equal((await f.call('POST', 'import', payload)).alreadyImported, true);
  assert.equal(f.events.length, 1);
});
