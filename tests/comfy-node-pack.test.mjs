import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, watch, writeFileSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, readdir, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createComfyNodePack } from '../backend/comfy-node-pack.mjs';

const hash = data => createHash('sha256').update(data).digest('hex');
const errorCode = code => error => error.code === code;
async function fixture(t) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'awiw-node-pack-')));
  t.after(async () => {
    const temporary = await realpath(tmpdir());
    assert.ok(resolve(base).startsWith(resolve(temporary) + sep));
    await rm(base, { recursive: true, force: true });
  });
  const root = join(base, 'ComfyUI'), bundle = join(base, 'bundle');
  const put = async (path, data) => { await mkdir(dirname(path), { recursive: true }); await writeFile(path, data); };
  await put(join(root, 'main.py'), 'raise RuntimeError("never execute")');
  await put(join(root, 'folder_paths.py'), 'raise RuntimeError("never import")');
  await mkdir(join(root, 'custom_nodes'));
  const contents = {
    '__init__.py': '# node entry point\n',
    'contracts/awiw_contracts.json': JSON.stringify({ pack: { version: '1.2.3', distribution: 'node-only' } }),
    'nodes/runtime.py': '# runtime\n',
    'web/extension.js': '// browser extension\n',
  };
  for (const [path, data] of Object.entries(contents)) await put(join(bundle, path), data);
  const manifest = { profile: 'node-only', manifest_version: 1, version: '1.2.3', preserved_user_prompt_files: [], files: Object.entries(contents).map(([path, data]) => ({ path, bytes: Buffer.byteLength(data), sha256: hash(data) })) };
  const saveManifest = () => put(join(bundle, 'node-only-manifest.json'), JSON.stringify(manifest));
  await saveManifest();
  return { base, root, bundle, put, manifest, saveManifest, contents, target: join(root, 'custom_nodes', 'Anythingwhatiwant'), service: createComfyNodePack({ bundleDir: bundle }) };
}

test('installs the verified bundle without running code and cleans only its owned staging directory', async t => {
  const f = await fixture(t);
  const otherStage = join(f.root, '.awiw-node-install-unowned');
  await f.put(join(otherStage, 'keep.txt'), 'unrelated');
  const before = await f.service.inspect(f.root);
  assert.deepEqual({ state: before.state, targetPath: before.targetPath, bundleVersion: before.bundleVersion, canInstall: before.canInstall }, { state: 'missing', targetPath: f.target, bundleVersion: '1.2.3', canInstall: true });
  assert.match(before.bundleId, /^[a-f0-9]{64}$/);
  const installed = await f.service.install(f.root);
  assert.equal(installed.state, 'installed');
  assert.equal(installed.installedNow, true);
  assert.equal(installed.restartRequired, true);
  assert.equal(installed.canInstall, false);
  for (const [path, data] of Object.entries(f.contents)) assert.equal(await readFile(join(f.target, path), 'utf8'), data);
  assert.deepEqual((await readdir(f.root)).filter(name => name.startsWith('.awiw-node-install-')), ['.awiw-node-install-unowned']);
  assert.equal(await readFile(join(otherStage, 'keep.txt'), 'utf8'), 'unrelated');
  const again = await f.service.install(f.root);
  assert.equal(again.installedNow, false);
  assert.equal(again.restartRequired, false);
});

test('preserves an existing legacy or modified pack, including user files', async t => {
  const f = await fixture(t);
  await f.put(join(f.target, '__init__.py'), '# legacy code');
  await f.put(join(f.target, 'features/SystemPromptLibrary/prompts/private.txt'), 'private prompt');
  assert.equal((await f.service.inspect(f.root)).state, 'existing');
  await assert.rejects(f.service.install(f.root), errorCode('awiw-node-pack-existing'));
  assert.equal(await readFile(join(f.target, '__init__.py'), 'utf8'), '# legacy code');
  assert.equal(await readFile(join(f.target, 'features/SystemPromptLibrary/prompts/private.txt'), 'utf8'), 'private prompt');
  assert.deepEqual((await readdir(f.root)).filter(name => name.startsWith('.awiw-node-install-')), []);
});

test('recognizes matching runtime files despite an installed manifest with preserved private prompts', async t => {
  const f = await fixture(t);
  await f.service.install(f.root);
  await f.put(join(f.target, 'features/SystemPromptLibrary/prompts/private.txt'), 'private');
  await f.put(join(f.target, 'node-only-manifest.json'), JSON.stringify({ ...f.manifest, preserved_user_prompt_files: ['features/SystemPromptLibrary/prompts/private.txt'], files: [...f.manifest.files, { path: 'features/SystemPromptLibrary/prompts/private.txt', bytes: 7, sha256: hash('private') }] }));
  assert.equal((await f.service.inspect(f.root)).state, 'installed');
  await f.put(join(f.target, 'nodes/runtime.py'), '# modified');
  assert.equal((await f.service.inspect(f.root)).state, 'existing');
  await assert.rejects(f.service.install(f.root), errorCode('awiw-node-pack-existing'));
  assert.equal(await readFile(join(f.target, 'nodes/runtime.py'), 'utf8'), '# modified');
});

test('a disabled AWIW pack blocks a second installation and preserves its code and user prompts', async t => {
  const f = await fixture(t);
  const disabled = f.target + '.disabled';
  await f.put(join(disabled, '__init__.py'), '# disabled legacy code');
  await f.put(join(disabled, 'features/SystemPromptLibrary/prompts/private.txt'), 'disabled private prompt');
  const inspected = await f.service.inspect(f.root);
  assert.equal(inspected.state, 'existing');
  assert.equal(inspected.canInstall, false);
  assert.equal(inspected.disabledPath, disabled);
  assert.match(inspected.reason, /disabled.*Enable it in Custom Nodes/);
  await assert.rejects(f.service.install(f.root), errorCode('awiw-node-pack-existing'));
  assert.deepEqual(await readdir(join(f.root, 'custom_nodes')), ['Anythingwhatiwant.disabled']);
  assert.equal(await readFile(join(disabled, '__init__.py'), 'utf8'), '# disabled legacy code');
  assert.equal(await readFile(join(disabled, 'features/SystemPromptLibrary/prompts/private.txt'), 'utf8'), 'disabled private prompt');
  assert.deepEqual((await readdir(f.root)).filter(name => name.startsWith('.awiw-node-install-')), []);
});

test('refuses unsafe manifest paths, case collisions and file-directory collisions before creating a stage', async t => {
  for (const path of ['../escaped.py', '/escaped.py', 'C:/escaped.py', 'nodes\\escaped.py', 'nodes//bad.py', 'nodes/./bad.py', 'nodes/bad.py:stream', 'nodes/CON.py', 'nodes/bad.']) {
    await t.test(path, async t => {
      const f = await fixture(t);
      f.manifest.files.push({ path, bytes: 0, sha256: hash('') });
      await f.saveManifest();
      await assert.rejects(f.service.install(f.root), errorCode('awiw-node-pack-invalid-bundle'));
      assert.deepEqual(await readdir(join(f.root, 'custom_nodes')), []);
      assert.deepEqual((await readdir(f.root)).filter(name => name.startsWith('.awiw-node-install-')), []);
    });
  }
  for (const path of ['NODES/extra.py', 'nodes/runtime.py', 'nodes/runtime.py/child.py', 'nodes']) {
    await t.test(`collision ${path}`, async t => {
      const f = await fixture(t);
      f.manifest.files.push({ path, bytes: 0, sha256: hash('') });
      await f.saveManifest();
      await assert.rejects(f.service.install(f.root), errorCode('awiw-node-pack-invalid-bundle'));
    });
  }
});

test('refuses corrupt source files and bundles carrying preserved user prompts', async t => {
  const f = await fixture(t);
  await f.put(join(f.bundle, 'nodes/runtime.py'), '# changed!\n');
  await assert.rejects(f.service.inspect(f.root), errorCode('awiw-node-pack-invalid-bundle'));
  await f.put(join(f.bundle, 'nodes/runtime.py'), f.contents['nodes/runtime.py']);
  f.manifest.preserved_user_prompt_files = ['private.txt'];
  await f.saveManifest();
  await assert.rejects(f.service.install(f.root), errorCode('awiw-node-pack-invalid-bundle'));
  assert.deepEqual(await readdir(join(f.root, 'custom_nodes')), []);
});

test('rejects a linked source directory and a linked custom_nodes directory', async t => {
  const f = await fixture(t);
  const external = join(f.base, 'external');
  await f.put(join(external, 'runtime.py'), f.contents['nodes/runtime.py']);
  const sourceDirectory = join(f.bundle, 'nodes');
  assert.ok(sourceDirectory.startsWith(f.base + sep));
  await rm(sourceDirectory, { recursive: true });
  await symlink(external, sourceDirectory, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(f.service.install(f.root), errorCode('awiw-node-pack-invalid-bundle'));
  await rm(sourceDirectory);
  await f.put(join(f.bundle, 'nodes/runtime.py'), f.contents['nodes/runtime.py']);
  const customNodes = join(f.root, 'custom_nodes');
  assert.ok(customNodes.startsWith(f.base + sep));
  await rm(customNodes, { recursive: true });
  await symlink(external, customNodes, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(f.service.install(f.root), errorCode('awiw-node-pack-linked-path'));
  assert.deepEqual(await readdir(external), ['runtime.py']);
});

test('never follows or replaces a linked target and refuses a linked root', async t => {
  const f = await fixture(t);
  const external = join(f.base, 'external');
  await f.put(join(external, 'keep.txt'), 'keep');
  await symlink(external, f.target, process.platform === 'win32' ? 'junction' : 'dir');
  assert.equal((await f.service.inspect(f.root)).state, 'existing');
  await assert.rejects(f.service.install(f.root), errorCode('awiw-node-pack-existing'));
  const alias = join(f.base, 'root-alias');
  await symlink(f.root, alias, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(f.service.install(alias), errorCode('awiw-node-pack-linked-path'));
  assert.equal(await readFile(join(external, 'keep.txt'), 'utf8'), 'keep');
});

test('blocks concurrent installs across service instances and releases the guard afterward', async t => {
  const f = await fixture(t);
  const second = createComfyNodePack({ bundleDir: f.bundle });
  const first = f.service.install(f.root);
  await assert.rejects(second.install(f.root), errorCode('awiw-node-pack-busy'));
  assert.equal((await first).state, 'installed');
  assert.equal((await second.install(f.root)).installedNow, false);
});

test('an existing destination introduced during staging is retained and only owned stage is removed', async t => {
  const f = await fixture(t);
  let introduced = false;
  const watcher = watch(f.root, (_event, filename) => {
    if (!introduced && String(filename).startsWith('.awiw-node-install-')) {
      introduced = true;
      mkdirSync(f.target);
      writeFileSync(join(f.target, 'keep.txt'), 'concurrent owner');
    }
  });
  t.after(() => watcher.close());
  await assert.rejects(f.service.install(f.root), errorCode('awiw-node-pack-existing'));
  watcher.close();
  assert.equal(introduced, true);
  assert.deepEqual(await readdir(f.target), ['keep.txt']);
  assert.equal(await readFile(join(f.target, 'keep.txt'), 'utf8'), 'concurrent owner');
  assert.deepEqual((await readdir(f.root)).filter(name => name.startsWith('.awiw-node-install-')), []);
});

test('validates a ComfyUI root and can create its missing custom_nodes directory', async t => {
  const f = await fixture(t);
  await assert.rejects(f.service.install(f.bundle), errorCode('awiw-node-pack-invalid-root'));
  await assert.rejects(f.service.install('relative/path'), errorCode('awiw-node-pack-path'));
  const customNodes = join(f.root, 'custom_nodes');
  assert.ok(customNodes.startsWith(f.base + sep));
  await rm(customNodes, { recursive: true });
  assert.equal((await f.service.inspect(f.root)).state, 'missing');
  assert.equal((await f.service.install(f.root)).state, 'installed');
});

test('the production node-only bundle installs into an isolated ComfyUI fixture', async t => {
  const f = await fixture(t);
  const bundleDir = fileURLToPath(new URL('../resources/awiw-comfy-nodes/', import.meta.url));
  const service = createComfyNodePack({ bundleDir });
  const installed = await service.install(f.root);
  assert.equal(installed.state, 'installed');
  assert.equal(installed.installedNow, true);
  assert.equal((await service.inspect(f.root)).state, 'installed');
  const manifest = JSON.parse(await readFile(join(f.target, 'node-only-manifest.json'), 'utf8'));
  assert.deepEqual(manifest.preserved_user_prompt_files, []);
  assert.deepEqual((await readdir(f.root)).filter(name => name.startsWith('.awiw-node-install-')), []);
});


async function upgradeBundle(f) {
  f.manifest.version = '1.2.4';
  f.contents['contracts/awiw_contracts.json'] = JSON.stringify({pack:{version:'1.2.4',distribution:'node-only'}});
  f.contents['nodes/runtime.py'] = '# new runtime with Qwen21\n';
  f.contents['web/new.js'] = '// new capability\n';
  delete f.contents['web/extension.js'];
  f.manifest.files = Object.entries(f.contents).map(([path,data])=>({path,bytes:Buffer.byteLength(data),sha256:hash(data)}));
  for(const [path,data] of Object.entries(f.contents)) await f.put(join(f.bundle,path),data);
  await f.saveManifest();
}

test('managed update reviews changes, preserves private prompts and retains the complete old tree outside custom_nodes',async t=>{
  const f=await fixture(t); await f.service.install(f.root);
  await f.put(join(f.target,'features/SystemPromptLibrary/prompts/private.txt'),'user text');
  await f.put(join(f.target,'nodes/__pycache__/runtime.cpython.pyc'),'bytecode');
  await upgradeBundle(f);
  const state=await f.service.inspect(f.root);
  assert.equal(state.state,'update-available');assert.equal(state.canUpdate,true);assert.equal(state.canInstall,false);
  assert.equal(state.installedVersion,'1.2.3');assert.equal(state.bundleVersion,'1.2.4');
  const review=await f.service.previewUpdate(f.root);
  assert.deepEqual(review.addedFiles,['web/new.js']);assert.deepEqual(review.removedFiles,['web/extension.js']);
  assert.ok(review.changedFiles.includes('nodes/runtime.py'));assert.deepEqual(review.preservedFiles,['features/SystemPromptLibrary/prompts/private.txt']);
  let checks=0;
  const result=await f.service.update(f.root,{reviewId:review.reviewId,beforeCommit:async()=>{checks++;}});
  assert.equal(result.updatedNow,true);assert.ok(checks>=2);assert.equal(result.previousVersion,'1.2.3');
  assert.ok(result.backupPath.startsWith(join(f.root,'.awiw-node-backups')+sep));
  assert.equal(await readFile(join(result.backupPath,'nodes/runtime.py'),'utf8'),'# runtime\n');
  assert.equal(await readFile(join(result.backupPath,'nodes/__pycache__/runtime.cpython.pyc'),'utf8'),'bytecode');
  assert.equal(await readFile(join(result.backupPath,'web/extension.js'),'utf8'),'// browser extension\n');
  assert.equal(await readFile(join(f.target,'features/SystemPromptLibrary/prompts/private.txt'),'utf8'),'user text');
  assert.equal(await readFile(join(f.target,'nodes/runtime.py'),'utf8'),f.contents['nodes/runtime.py']);
  await assert.rejects(readFile(join(f.target,'web/extension.js')),error=>error.code==='ENOENT');
  assert.equal((await f.service.inspect(f.root)).state,'installed');
  await assert.rejects(f.service.update(f.root,{reviewId:review.reviewId}),errorCode('awiw-node-pack-review-required'));
  assert.equal((await readdir(f.root)).filter(name=>name.startsWith('.awiw-node-update-')).length,0);
});

test('an explicit AWIW recovery directory keeps future node backups outside the Comfy installation',async t=>{
  const f=await fixture(t), recoveryDir=join(f.base,'awiw-data','recovery','nodes');
  f.service=createComfyNodePack({bundleDir:f.bundle,recoveryDir});
  await f.service.install(f.root);await upgradeBundle(f);
  const review=await f.service.previewUpdate(f.root);assert.equal(review.backupRoot,recoveryDir);
  const result=await f.service.update(f.root,{reviewId:review.reviewId});
  assert.ok(result.backupPath.startsWith(recoveryDir+sep));
  assert.equal(await readFile(join(result.backupPath,'nodes/runtime.py'),'utf8'),'# runtime\n');
  assert.equal((await readdir(f.root)).some(name=>name==='.awiw-node-backups'),false);
});

test('modified runtime and untracked executable files block managed update without moving or changing them',async t=>{
  for(const [file,content] of [['nodes/runtime.py','# local edits'],['nodes/custom.py','# local extension']]) {
    const f=await fixture(t);await f.service.install(f.root);await upgradeBundle(f);await f.put(join(f.target,file),content);
    const state=await f.service.inspect(f.root);assert.equal(state.canUpdate,false);assert.equal(state.state,'existing');
    assert.match(state.reason,/modified|untracked/);
    await assert.rejects(f.service.previewUpdate(f.root),errorCode('awiw-node-pack-update-unavailable'));
    assert.equal(await readFile(join(f.target,file),'utf8'),content);
    await assert.rejects(readdir(join(f.root,'.awiw-node-backups')),error=>error.code==='ENOENT');
  }
});

test('stale private documents, changed distribution, wrong root and expired reviews never move the installed folder',async t=>{
  const f=await fixture(t);await f.service.install(f.root);await upgradeBundle(f);
  const review=await f.service.previewUpdate(f.root);
  await f.put(join(f.target,'features/SystemPromptLibrary/prompts/private.txt'),'new text after review');
  await assert.rejects(f.service.update(f.root,{reviewId:review.reviewId}),errorCode('awiw-node-pack-review-stale'));
  const fresh=await f.service.previewUpdate(f.root);
  await assert.rejects(f.service.update(f.bundle,{reviewId:fresh.reviewId}),errorCode('awiw-node-pack-review-required'));
  t.mock.method(Date,'now',()=>Date.parse(fresh.expiresAt)+1);
  await assert.rejects(f.service.update(f.root,{reviewId:fresh.reviewId}),errorCode('awiw-node-pack-review-required'));
  t.mock.restoreAll();
  const latest=await f.service.previewUpdate(f.root);
  f.manifest.files[0].sha256=hash('new content');await f.put(join(f.bundle,'__init__.py'),'new content');f.manifest.files[0].bytes=11;await f.saveManifest();
  await assert.rejects(f.service.update(f.root,{reviewId:latest.reviewId}),errorCode('awiw-node-pack-review-stale'));
  assert.equal(await readFile(join(f.target,'nodes/runtime.py'),'utf8'),'# runtime\n');
});

test('runtime recheck failure cancels a staged update and leaves the original package intact',async t=>{
  const f=await fixture(t);await f.service.install(f.root);await upgradeBundle(f);
  const review=await f.service.previewUpdate(f.root);
  await assert.rejects(f.service.update(f.root,{reviewId:review.reviewId,beforeCommit:async()=>{throw new Error('Comfy started');}}),/Comfy started/);
  assert.equal(await readFile(join(f.target,'nodes/runtime.py'),'utf8'),'# runtime\n');
  assert.equal((await readdir(f.root)).some(name=>name.startsWith('.awiw-node-update-')),false);
  assert.equal((await f.service.inspect(f.root)).canUpdate,true);
});

test('managed update refuses symbolic links and linked recovery roots',async t=>{
  const f=await fixture(t);await f.service.install(f.root);await upgradeBundle(f);
  const external=join(f.base,'external');await f.put(join(external,'keep.txt'),'keep');
  const link=join(f.target,'linked');await symlink(external,link,process.platform==='win32'?'junction':'dir');
  assert.equal((await f.service.inspect(f.root)).canUpdate,false);
  await rm(link);const review=await f.service.previewUpdate(f.root);
  await symlink(external,join(f.root,'.awiw-node-backups'),process.platform==='win32'?'junction':'dir');
  await assert.rejects(f.service.update(f.root,{reviewId:review.reviewId}),errorCode('awiw-node-pack-linked-path'));
  assert.equal(await readFile(join(f.target,'nodes/runtime.py'),'utf8'),'# runtime\n');
  assert.deepEqual(await readdir(external),['keep.txt']);
});


test('Comfy service routes review IDs through the real production updater and retains the prior isolated install',async t=>{
  const f=await fixture(t);await f.service.install(f.root);
  const {createServer}=await import('node:net');
  const listener=createServer();await new Promise(done=>listener.listen(0,'127.0.0.1',done));
  const port=listener.address().port;await new Promise(done=>listener.close(done));
  const {createComfyService}=await import('../backend/comfy.mjs');
  const events=[];
  const service=await createComfyService({dataDir:join(f.base,'data'),onActivity:event=>events.push(event),resourceMonitor:{close:async()=>{},snapshot:async()=>({})}});
  let closed=false; t.after(()=>closed?undefined:service.close());
  const env=(await service.handle({method:'POST',path:'/api/comfy/environments',body:{name:'Update fixture',url:`http://127.0.0.1:${port}`,root:f.root}})).data;
  const route=`/api/comfy/environments/${env.id}/node-pack`;
  assert.equal((await service.handle({method:'GET',path:route})).data.canUpdate,true);
  const review=(await service.handle({method:'POST',path:route+'/update/preview',body:{}})).data;
  const applied=(await service.handle({method:'POST',path:route+'/update',body:{reviewId:review.reviewId}})).data;
  assert.equal(applied.updatedNow,true);assert.equal(applied.bundleVersion,'0.1.7');
  assert.equal(await readFile(join(applied.backupPath,'nodes/runtime.py'),'utf8'),'# runtime\n');
  assert.ok(events.some(event=>event.data?.action==='node-pack-updated'));
  assert.equal((await service.handle({method:'GET',path:route})).data.state,'installed');
  await service.close(); closed=true;
});


test('recovery directory swapped during final runtime check cannot redirect the original installation',async t=>{
  const f=await fixture(t);await f.service.install(f.root);await upgradeBundle(f);
  const external=join(f.base,'external');await f.put(join(external,'keep.txt'),'keep');
  const review=await f.service.previewUpdate(f.root);let checks=0;
  await assert.rejects(f.service.update(f.root,{reviewId:review.reviewId,beforeCommit:async()=>{
    if(++checks!==2)return;
    const backupRoot=join(f.root,'.awiw-node-backups'), [child]=await readdir(backupRoot), recovery=join(backupRoot,child);
    assert.ok(recovery.startsWith(f.root+sep));await rename(recovery,recovery+'-original');
    await symlink(external,recovery,process.platform==='win32'?'junction':'dir');
  }}),errorCode('awiw-node-pack-linked-path'));
  assert.equal(await readFile(join(f.target,'nodes/runtime.py'),'utf8'),'# runtime\n');
  assert.deepEqual(await readdir(external),['keep.txt']);
});

test('post-copy private prompt verification detects altered stage data and reports the preserved original backup',async t=>{
  const f=await fixture(t);await f.service.install(f.root);await upgradeBundle(f);
  const privateFile='features/SystemPromptLibrary/prompts/private.txt';await f.put(join(f.target,privateFile),'user text');
  const review=await f.service.previewUpdate(f.root);let checks=0,reported;
  await assert.rejects(f.service.update(f.root,{reviewId:review.reviewId,beforeCommit:async()=>{
    if(++checks!==1)return;
    const stage=(await readdir(f.root)).find(name=>name.startsWith('.awiw-node-update-'));
    await f.put(join(f.root,stage,privateFile),'evil text');
  }}),error=>{reported=error;return error.code==='awiw-node-pack-update-incomplete';});
  assert.match(reported.message,/preserved prompt failed verification/);
  assert.equal(await readFile(join(reported.backupPath,privateFile),'utf8'),'user text');
});

test('legacy preserved flags on byte-identical bundled prompts do not create false update conflicts',async t=>{
  const f=await fixture(t);
  const example='features/SystemPromptLibrary/prompts/example_general.txt',readme='features/SystemPromptLibrary/prompts/README.md';
  Object.assign(f.contents,{[example]:'A built-in example.\n',[readme]:'# Prompt library\n'});
  for(const path of [example,readme]){
    await f.put(join(f.bundle,path),f.contents[path]);
    f.manifest.files.push({path,bytes:Buffer.byteLength(f.contents[path]),sha256:hash(f.contents[path])});
  }
  await f.saveManifest();await f.service.install(f.root);
  const installedManifest={...f.manifest,preserved_user_prompt_files:[example,readme]};
  await f.put(join(f.target,'node-only-manifest.json'),JSON.stringify(installedManifest));
  await f.put(join(f.target,'features/SystemPromptLibrary/prompts/private.txt'),'An actual private prompt.');
  await upgradeBundle(f);
  const review=await f.service.previewUpdate(f.root);
  assert.deepEqual(review.addedFiles,['web/new.js']);
  assert.ok(review.preservedFiles.includes(example));assert.ok(review.preservedFiles.includes(readme));
  const result=await f.service.update(f.root,{reviewId:review.reviewId});
  assert.equal(result.updatedNow,true);assert.equal((await f.service.inspect(f.root)).state,'installed');
  for(const path of [example,readme]){
    assert.equal(await readFile(join(f.target,path),'utf8'),f.contents[path]);
    assert.equal(await readFile(join(result.backupPath,path),'utf8'),f.contents[path]);
  }
  assert.equal(await readFile(join(f.target,'features/SystemPromptLibrary/prompts/private.txt'),'utf8'),'An actual private prompt.');
});

test('preserved prompt names colliding with different bundled content still block review without moving user data',async t=>{
  const f=await fixture(t),path='features/SystemPromptLibrary/prompts/example_general.txt';
  await f.service.install(f.root);
  await f.put(join(f.target,path),'User example');
  const installedManifest={...f.manifest,preserved_user_prompt_files:[path],files:[...f.manifest.files,{path,bytes:12,sha256:hash('User example')}]};
  await f.put(join(f.target,'node-only-manifest.json'),JSON.stringify(installedManifest));
  f.contents[path]='Core example';await upgradeBundle(f);
  await assert.rejects(f.service.previewUpdate(f.root),errorCode('awiw-node-pack-user-conflict'));
  assert.equal(await readFile(join(f.target,path),'utf8'),'User example');
  await assert.rejects(readdir(join(f.root,'.awiw-node-backups')),error=>error.code==='ENOENT');
});

test('install final runtime guard cancels before publishing any user node file', async t => {
  for (const finalCheck of [1, 2]) {
    const f = await fixture(t); let checks = 0;
    await assert.rejects(f.service.install(f.root, {beforeCommit: async () => {
      if (++checks === finalCheck) throw new Error('Comfy started during staging');
    }}), /Comfy started during staging/);
    assert.equal(checks, finalCheck); assert.deepEqual(await readdir(join(f.root, 'custom_nodes')), []);
    assert.equal((await readdir(f.root)).some(name => name.startsWith('.awiw-node-install-')), false);
    assert.equal((await f.service.inspect(f.root)).state, 'missing');
  }
});

test('bundle changes during final runtime checks cancel install and update before replacing nodes', async t => {
  for (const action of ['install', 'update']) {
    const f = await fixture(t);
    if (action === 'update') { await f.service.install(f.root); await upgradeBundle(f); }
    const review = action === 'update' ? await f.service.previewUpdate(f.root) : null;
    let checks = 0;
    const options = {reviewId: review?.reviewId, beforeCommit: async () => {
      if (++checks !== 2) return;
      const data = '# changed while checking runtime\n';
      await f.put(join(f.bundle, 'nodes/runtime.py'), data);
      Object.assign(f.manifest.files.find(item => item.path === 'nodes/runtime.py'), {bytes:Buffer.byteLength(data), sha256:hash(data)});
      await f.saveManifest();
    }};
    await assert.rejects(f.service[action](f.root, options), errorCode(action === 'install' ? 'awiw-node-pack-bundle-changed' : 'awiw-node-pack-review-stale'));
    if (action === 'install') assert.deepEqual(await readdir(join(f.root, 'custom_nodes')), []);
    else assert.equal(await readFile(join(f.target, 'nodes/runtime.py'), 'utf8'), '# runtime\n');
    assert.equal((await readdir(f.root)).some(name => /^\.awiw-node-(?:install|update)-/.test(name)), false);
  }
});

test('synchronous publication rejection leaves the original node destination unchanged', async t => {
  for (const action of ['install', 'update']) {
    const f = await fixture(t);
    if (action === 'update') { await f.service.install(f.root); await upgradeBundle(f); }
    const review = action === 'update' ? await f.service.previewUpdate(f.root) : null;
    await assert.rejects(f.service[action](f.root, {reviewId:review?.reviewId,
      beforePublish: () => { throw new Error('registration changed before publication'); }}), /registration changed before publication/);
    if (action === 'install') assert.deepEqual(await readdir(join(f.root, 'custom_nodes')), []);
    else assert.equal(await readFile(join(f.target, 'nodes/runtime.py'), 'utf8'), '# runtime\n');
  }
});
