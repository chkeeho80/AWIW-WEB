import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { createLibrary } from '../backend/library.mjs';
import { createComponentsService } from '../backend/components.mjs';
import { createComponentFolderSync } from '../backend/component-folder-sync.mjs';
import { containsPath, pathKey } from '../backend/download-routing.mjs';

async function fixture(t) {
  const temporary = await fs.realpath(tmpdir());
  const root = await fs.realpath(await fs.mkdtemp(path.join(temporary, 'awiw-component-sync-boundaries-')));
  const dataDir = path.join(root, 'data');
  const library = await createLibrary({ dataDir });
  const consumers = [];
  t.after(async () => {
    for (const consumer of consumers.reverse()) await consumer.close();
    await library.close();
    assert.ok(containsPath(temporary, root) && path.basename(root).startsWith('awiw-component-sync-boundaries-'));
    await fs.rm(root, { recursive: true, force: true });
  });
  return { root, dataDir, library, consumers, async folder(relative) {
    const folder = path.join(root, relative);
    await fs.mkdir(folder, { recursive: true });
    return folder;
  } };
}

for (const [name, mainRelative, auxiliaryRelative] of [
  ['same path', 'shared', 'shared'],
  ['auxiliary parent', 'shared/checkpoints', 'shared'],
  ['auxiliary child', 'shared', 'shared/vae'],
]) {
  test(`generation paths from another environment block automatic component registration: ${name}`, async t => {
    const f = await fixture(t);
    const main = await f.folder(mainRelative), auxiliary = await f.folder(auxiliaryRelative);
    const unrelated = await f.folder('safe/model_patches');
    const contexts = {
      first: { folders: { vae: [{ path: auxiliary }], model_patches: [{ path: unrelated }] } },
      second: { folders: { diffusion_models: [{ path: main }] } },
    };
    const sync = createComponentFolderSync({
      library: f.library,
      listEnvironments: () => [{ id: 'first' }, { id: 'second' }],
      getEnvironment: id => ({ environment: { id, root: f.root } }),
      resolvePaths: ({ environment }) => contexts[environment.id],
      intervalMs: 60_000,
    });
    f.consumers.push(sync);
    const result = await sync.refresh();
    assert.ok(result.warnings.some(warning => warning.includes('overlaps a generation model path') && warning.includes(auxiliary)));
    assert.deepEqual(f.library.listSources().map(source => source.path), [unrelated], 'Only an unrelated supported folder is registered');
    assert.deepEqual(f.library.listComponentRoots().map(({ path: folder, kind }) => ({ path: folder, kind })), [{ path: unrelated, kind: 'model-patch' }]);
    assert.equal(f.library.listSources()[0].status, 'ready');
    assert.equal((await fs.stat(main)).isDirectory(), true, 'The conflicting folder is untouched');
  });
}

test('failed manual registration keeps removed Launcher folders excluded across subsequent sync and restart', async t => {
  const f = await fixture(t), auxiliary = await f.folder('configured/vae');
  const original = await f.library.addSource(auxiliary);
  await f.library.scanSource(original.id); await f.library.waitForScan(original.id);
  const environments = [];
  const options = {
    dataDir: f.dataDir, library: f.library, listEnvironments: () => environments,
    getEnvironment: id => ({ environment: { id, root: f.root } }),
    resolvePaths: () => ({ folders: { vae: [{ path: auxiliary }] } }),
    pollMs: 60_000, discoveryPollMs: 60_000,
  };
  let service = await createComponentsService(options); f.consumers.push(service);
  await f.library.removeSource(original.id);
  environments.push({ id: 'local' });
  await service.refreshFolders();
  assert.deepEqual(f.library.listSources(), [], 'Removing the source suppresses automatic recreation');

  const addSource = f.library.addSource;
  f.library.addSource = async () => { throw Object.assign(new Error('Folder registration failed.'), { statusCode: 409 }); };
  try {
    await assert.rejects(service.handle({ method: 'POST', path: '/api/components/sources', body: { folders: [{ path: auxiliary, kind: 'vae' }] } }), { statusCode: 409 });
  } finally { f.library.addSource = addSource; }
  await service.refreshFolders();
  assert.deepEqual(f.library.listSources(), [], 'A failed POST does not authorize automatic re-registration');
  await service.close();
  const stored = new DatabaseSync(path.join(f.dataDir, 'components.sqlite3'), { readOnly: true });
  try {
    const state = JSON.parse(stored.prepare("SELECT data FROM state WHERE key='folderSync'").get().data);
    assert.ok(state.ignoredPaths.includes(pathKey(auxiliary)), 'The removal survives in persisted folder-sync preferences');
  } finally { stored.close(); }

  service = await createComponentsService(options); f.consumers.push(service);
  await service.refreshFolders();
  assert.deepEqual(f.library.listSources(), [], 'The failed registration still cannot recreate the source after restart');
});
