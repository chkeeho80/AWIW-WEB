import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { createDirectorMcpChangeHistory } from '../backend/director-mcp-change-history.mjs';
import { managedChatGptActor } from '../mcp/actor.mjs';

function fixture(t) {
  const db = new DatabaseSync(':memory:'); t.after(() => db.close());
  const service = createDirectorMcpChangeHistory({ db });
  db.exec('CREATE TABLE director_authoring_requests(request_id TEXT,project_id TEXT,kind TEXT,applied_revision INTEGER,input_json TEXT,operation_id TEXT)');
  return { db, service, project: { id: 'film-a', revision: 1, name: 'A', authoring: { mode: 'external-mcp' } } };
}

test('change records share owner transactions and retain exact transport identity without creative content copies', async t => {
  const f = fixture(t), actor = managedChatGptActor();
  f.db.prepare('INSERT INTO director_authoring_requests VALUES(?,?,?,?,?,?)').run('request-a', f.project.id, 'film-edit', 1,
    JSON.stringify({ reason: 'Trim the good source.', prompt: 'private prompt that does not belong in history', placements: [{ id: 'p1', shotId: 'shot1', operationId: 'op1' }] }), 'op1');
  await f.service.run(actor, async () => { await Promise.resolve(); f.service.record({ project: f.project }); });
  const history = f.service.since(f.project.id, 1);
  assert.equal(history.historyComplete, true); assert.equal(history.total, 1);
  assert.deepEqual(history.items[0].actor, actor); assert.equal(history.items[0].kind, 'film-edit');
  assert.deepEqual(history.items[0].targetIds, ['p1', 'shot1', 'op1']); assert.equal(history.items[0].reason, 'Trim the good source.');
  assert.ok(!JSON.stringify(history).includes('private prompt'));
  f.db.exec('BEGIN'); f.service.record({ project: { ...f.project, revision: 2, name: 'B' }, previous: f.project }); f.db.exec('ROLLBACK');
  assert.equal(f.service.since(f.project.id, 2).historyComplete, false);
});

test('older missing revisions and paginated intervals are not mistaken for complete or unchanged work', t => {
  const f = fixture(t);
  for (const revision of [5, 6, 7]) f.service.record({ project: { ...f.project, revision }, previous: { ...f.project, revision: revision - 1 } });
  assert.equal(f.service.since(f.project.id, 7, { afterRevision: 0 }).fullRefreshRequired, true);
  const page = f.service.since(f.project.id, 7, { afterRevision: 4, limit: 1 });
  assert.equal(page.historyComplete, true); assert.equal(page.total, 3); assert.equal(page.items.length, 1); assert.equal(page.nextOffset, 1);
  assert.equal(page.items[0].actorSource, 'local-or-system-unidentified');
  assert.equal(f.service.since(f.project.id, 7, { afterRevision: 7 }).historyComplete, true);
  assert.throws(() => f.service.since(f.project.id, 7, { afterRevision: 8 }), { statusCode: 400 });
});

test('concurrent request contexts cannot overwrite one another or claim a local owner is a known AI', async t => {
  const f = fixture(t), first = { ...f.project }, second = { ...f.project, id: 'film-b' };
  await Promise.all([f.service.run(managedChatGptActor(), async () => { await new Promise(resolve => setTimeout(resolve, 5)); f.service.record({ project: first }); }),
    f.service.run(undefined, async () => { await Promise.resolve(); f.service.record({ project: second }); })]);
  assert.equal(f.service.since('film-a', 1).items[0].actor.provider, 'chatgpt');
  assert.equal(f.service.since('film-b', 1).items[0].actor, null);
});
