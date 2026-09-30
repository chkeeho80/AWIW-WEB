import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import { createApp } from '../server.mjs';

async function until(read, predicate, message) {
  const deadline = Date.now() + 20000;
  let value;
  while (Date.now() < deadline) {
    value = await read();
    if (predicate(value)) return value;
    await pause(50);
  }
  assert.fail(`${message}: ${JSON.stringify(value)}`);
}

test('Explorer-style move in watched component roots hashes the destination without another preparation request', async t => {
  const temporary = await fs.realpath(tmpdir());
  const root = await fs.mkdtemp(path.join(temporary, 'awiw-component-watch-'));
  const from = path.join(root, 'old', 'vae'), to = path.join(root, 'new', 'vae');
  await fs.mkdir(from, { recursive: true });
  await fs.mkdir(to, { recursive: true });
  const bytes = Buffer.alloc(4096, 41), file = path.join(from, 'moved.pt');
  await fs.writeFile(file, bytes);
  const app = await createApp({ dataDir: path.join(root, 'data'), hashEnrichmentOptions: { idleMs: 60000 } });
  t.after(async () => {
    await app.close();
    const relative = path.relative(temporary, path.resolve(root));
    assert.ok(relative && !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep));
    assert.ok(path.basename(root).startsWith('awiw-component-watch-'));
    await fs.rm(root, { recursive: true, force: true });
  });
  const register = await app.components.handle({ method: 'POST', path: '/api/components/sources', body: {
    folders: [{ path: from, kind: 'vae' }, { path: to, kind: 'vae' }],
  } });
  assert.equal(register.status, 202);
  await until(() => app.components.getJob(), job => job?.status === 'complete', 'Initial component preparation');
  const original = app.library.listModels({ scope: 'components' }).items.find(model => model.path === file);
  const digest = createHash('sha256').update(bytes).digest('hex');
  assert.equal(original.hash, digest);
  await until(() => app.library.listSources(), sources => sources.length === 2 && sources.every(source => source.watching), 'Folder watchers');

  const destination = path.join(to, 'renamed.pt');
  await fs.rename(file, destination);
  const indexed = await until(() => app.library.listModels({ scope: 'components' }).items,
    models => models.some(model => model.path === destination && model.hashStatus === 'ready') && models.some(model => model.id === original.id && model.availability === 'missing'),
    'Moved component should be fingerprinted automatically');
  const moved = indexed.find(model => model.path === destination);
  assert.notEqual(moved.id, original.id);
  assert.equal(moved.hash, digest);
  assert.equal(moved.availability, 'available');
  assert.equal(indexed.find(model => model.id === original.id).availability, 'missing');
  assert.deepEqual(await fs.readFile(destination), bytes);
  await until(() => app.components.getJob(), job => job?.status === 'complete', 'Follow-up component preparation');
});
