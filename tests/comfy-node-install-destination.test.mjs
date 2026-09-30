import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, rename, symlink, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from 'node:net';
import { comfyNodeInstallName } from '../backend/comfy-management.mjs';
import { createComfyService } from '../backend/comfy.mjs';

async function fixture(t) {
  const temp = await mkdtemp(join(tmpdir(), 'awiw-node-destination-')), root = join(temp, 'Selected Comfy'), source = join(temp, '한글 노드');
  await mkdir(join(root, 'custom_nodes'), { recursive: true }); await mkdir(source);
  await writeFile(join(root, 'main.py'), '# fixture'); await writeFile(join(source, '__init__.py'), '# source node');
  const listener = createServer(); await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve)); const port = listener.address().port; await new Promise(resolve => listener.close(resolve));
  const service = await createComfyService({ dataDir: join(temp, 'data') });
  const request = (path, body, method = body ? 'POST' : 'GET') => service.handle({ method, path: '/api/comfy' + path, body });
  const env = (await request('/environments', { name: 'Fixture', root, python: process.execPath, url: `http://127.0.0.1:${port}` })).data;
  const call = (action, body) => request(`/environments/${env.id}/${action}`, body);
  async function finish(id) { for (let i = 0; i < 200; i++) { const job = (await call('jobs')).data.jobs.find(item => item.id === id); if (!['queued', 'running'].includes(job.status)) return job; await new Promise(resolve => setTimeout(resolve, 10)); } throw new Error('Fixture install did not finish.'); }
  t.after(async () => { await service.close(); await rm(temp, { recursive: true, force: true }); });
  return { temp, root, source, call, finish };
}

test('Git package names come from validated repository URLs unless explicitly overridden', () => {
  for (const repository of ['https://github.com/owner/Example', 'https://github.com/owner/Example.git', 'https://github.com/owner/Example.git/', 'https://codeberg.org/owner/Example/', 'https://gitlab.com/group/subgroup/Example.git/']) {
    for (const name of [undefined, '', '   ']) assert.equal(comfyNodeInstallName({ repository, name }), 'Example');
  }
  assert.equal(comfyNodeInstallName({ repository: 'https://github.com/owner/%ED%95%9C%EA%B8%80%20%EB%85%B8%EB%93%9C.git' }), '한글 노드');
  assert.equal(comfyNodeInstallName({ repository: 'https://github.com/owner/Original.git', name: 'My 노드 2.0' }), 'My 노드 2.0');
  assert.equal(comfyNodeInstallName({ repository: 'https://github.com/owner/CON.git', name: 'SafeNode' }), 'SafeNode', 'A valid override can adapt a repository basename that is not portable locally.');
});

test('Git source validation rejects nonrepository paths, unsafe URL schemes and encoded path separators', () => {
  for (const repository of ['file:///tmp/repo', 'http://github.com/owner/repo', 'https://example.com/owner/repo', 'https://user:secret@github.com/owner/repo', 'https://github.com/owner/repo?token=x', 'https://github.com/owner/repo#main', 'https://github.com/owner', 'https://github.com/owner/repo/tree/main', 'https://gitlab.com/owner/repo/-/tree/main', 'https://github.com/owner/repo%2Fescape', 'https://github.com/owner/repo%5Cescape', 'https://github.com/owner/repo%ZZ']) {
    assert.throws(() => comfyNodeInstallName({ repository }), { statusCode: 400 }, repository);
  }
});

test('explicit and inferred folder names reject unsafe and nonportable names', () => {
  for (const name of ['../escape', 'folder/name', 'folder\\name', 'C:\\escape', '.hidden', '..', 'name..old', 'name.', 'name ', ' name', 'CON', 'NUL.py', 'COM1', 'LPT1.txt', 'COM¹', 'name:stream', 'node.disabled', 'a'.repeat(181), 12, {}]) {
    assert.throws(() => comfyNodeInstallName({ source: join(tmpdir(), 'source'), name }), { statusCode: 400 }, String(name));
  }
  for (const filename of ['CON', 'NUL.py', 'node.disabled', 'name.']) assert.throws(() => comfyNodeInstallName({ repository: `https://github.com/owner/${filename}.git` }), { statusCode: 400 });
});

test('local imports infer canonical source names and use the selected registered custom_nodes folder', async t => {
  const f = await fixture(t), base = join(f.root, 'custom_nodes');
  const inventory = (await f.call('management')).data; assert.equal(inventory.customNodesPath, base);
  const plan = (await f.call('review', { kind: 'node-local-install', source: f.source, name: '' })).data;
  assert.equal(plan.name, '한글 노드'); assert.equal(plan.installBase, base); assert.equal(plan.destination, join(base, '한글 노드'));
  assert.deepEqual(await readdir(base), [], 'Review must not install files.');
  const job = await f.finish((await f.call('apply', { planId: plan.id })).data.id); assert.equal(job.status, 'complete');
  assert.equal(await readFile(join(plan.destination, '__init__.py'), 'utf8'), '# source node');
  // Imported Unicode names must also remain manageable afterward.
  const disable = (await f.call('review', { kind: 'node-disable', name: plan.name })).data;
  assert.equal((await f.finish((await f.call('apply', { planId: disable.id })).data.id)).status, 'complete');
});

test('optional overrides stay inside the registered installation and existing or disabled packages are not overwritten', async t => {
  const f = await fixture(t), base = join(f.root, 'custom_nodes');
  const plan = (await f.call('review', { kind: 'node-local-install', source: f.source, name: 'Renamed Node' })).data;
  assert.equal(plan.destination, join(base, 'Renamed Node'));
  await mkdir(plan.destination); await writeFile(join(plan.destination, 'keep.txt'), 'existing');
  await assert.rejects(f.call('apply', { planId: plan.id }), /already uses|now exists/);
  assert.equal(await readFile(join(plan.destination, 'keep.txt'), 'utf8'), 'existing');
  await assert.rejects(f.call('review', { kind: 'node-local-install', source: f.source, name: 'renamed node' }), /already uses/);
  await mkdir(join(base, 'OldNode.disabled'));
  await assert.rejects(f.call('review', { kind: 'node-git-install', repository: 'https://github.com/example/OldNode.git' }), /already uses/);
  await mkdir(join(base, '.disabled', 'NestedNode'), { recursive: true });
  await assert.rejects(f.call('review', { kind: 'node-local-install', source: f.source, name: 'nestednode' }), /already uses/);
  assert.equal(await readFile(join(f.source, '__init__.py'), 'utf8'), '# source node');
});

test('replacing or redirecting the custom_nodes base after review prevents installation', async t => {
  const f = await fixture(t), base = join(f.root, 'custom_nodes'), plan = (await f.call('review', { kind: 'node-local-install', source: f.source })).data;
  await rename(base, join(f.root, 'old-custom-nodes')); await mkdir(base);
  await assert.rejects(f.call('apply', { planId: plan.id }), /custom_nodes folder changed/);
  assert.deepEqual(await readdir(base), []);
  await rename(base, join(f.root, 'replacement-custom-nodes'));
  const outside = join(f.temp, 'outside'); await mkdir(outside);
  await symlink(outside, base, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(f.call('review', { kind: 'node-local-install', source: f.source }), /unlinked/);
  assert.deepEqual(await readdir(outside), []);
});
