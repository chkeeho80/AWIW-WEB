import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join, relative, isAbsolute } from 'node:path';
import { createComfyVideoProjects } from '../backend/comfy-video-projects.mjs';
import { createComfyInspectionMemory } from '../backend/comfy-inspection-memory.mjs';
import { createDirectorInspectionMemory } from '../backend/director-inspection-memory.mjs';
import { ensureDevelopmentDirectory } from '../tools/development-paths.mjs';

const execute = promisify(execFile);
const draft = { recipeId: 'ltx23', prompt: 'A paper boat crosses a pond.', width: 640, height: 384, frames: 49, fps: 24 };
const authority = () => ({ id: 'director-owner', environmentId: 'env', verificationMode: 'per-shot-v1',
  story: { status: 'confirmed', script: 'The boat reaches the opposite bank.' },
  plan: { shots: [{ id: 'opening', action: 'The boat crosses the pond.' }] } });
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };

async function privateDirectory(t) {
  const parent = await ensureDevelopmentDirectory(undefined, 'tests', 'video-project-boundary');
  const directory = await mkdtemp(join(parent, 'project-'));
  t.after(async () => {
    const local = relative(parent, directory);
    assert.ok(local && !isAbsolute(local) && !local.startsWith('..'));
    await rm(directory, { recursive: true, force: true });
  });
  return directory;
}
function options(directory, patch = {}) {
  return { directory, getEnvironment: id => ({ id }), ...patch };
}
async function open(t, directory, patch) {
  const service = await createComfyVideoProjects(options(directory, patch));
  t.after(() => service.close());
  return service;
}
async function create(service) {
  return service.create('env', { name: 'Owned saved video', scenes: [{ id: 'opening', name: 'Opening', settings: draft, random: false }] });
}
function inspector() {
  return { preflight() { assert.fail('Registering or opening a saved work must not inspect media.'); },
    inspect() { assert.fail('Registering or opening a saved work must not inspect media.'); } };
}
const adapter = () => import('../backend/comfy-video-director-verification.mjs');

test('cold ordinary video import, saving and reopening never resolve a Director module', async t => {
  const directory = await privateDirectory(t);
  const projectsUrl = new URL('../backend/comfy-video-projects.mjs', import.meta.url).href;
  const memoryUrl = new URL('../backend/comfy-inspection-memory.mjs', import.meta.url).href;
  const script = `
    import assert from 'node:assert/strict';
    import { registerHooks } from 'node:module';
    const resolved = [];
    registerHooks({ resolve(specifier, context, next) {
      const result = next(specifier, context);
      if (/\\/backend\\/director-[^/]+\\.mjs$/.test(result.url)) throw Error('Unexpected Director import: ' + result.url);
      resolved.push(result.url); return result;
    } });
    const { createComfyVideoProjects } = await import(${JSON.stringify(projectsUrl)});
    assert.equal(typeof (await import(${JSON.stringify(memoryUrl)})).createComfyInspectionMemory, 'function');
    const options = { directory: process.argv[1], getEnvironment: id => ({ id }),
      loadDirectorVerification() { assert.fail('An ordinary work must not load Director authority.'); } };
    let service = await createComfyVideoProjects(options);
    try {
      let project = await service.create('env', { draft: ${JSON.stringify(draft)}, saveKind: 'manual' });
      project = await service.save('env', project.id, { revision: project.revision, name: 'Saved ordinary work', saveKind: 'manual' });
      await service.close(); service = await createComfyVideoProjects(options);
      const reopened = await service.get('env', project.id);
      assert.equal(reopened.name, 'Saved ordinary work');
      assert.deepEqual(reopened.scenes[0].settings, ${JSON.stringify(draft)});
      assert.equal(reopened.directorVerification, undefined);
      assert.equal(resolved.some(url => /comfy-video-director-verification\\.mjs$/.test(url)), false);
    } finally { await service.close(); }
  `;
  await execute(process.execPath, ['--input-type=module', '-e', script, directory], { timeout: 15000, windowsHide: true });
});

test('trusted registration waits for one adapter load and captures the exact context before awaiting', { timeout: 5000 }, async t => {
  const directory = await privateDirectory(t), entered = deferred(), release = deferred();
  let loads = 0;
  t.after(() => release.resolve());
  const service = await open(t, directory, { async loadDirectorVerification() {
    loads++; entered.resolve(); await release.promise; return adapter();
  } });
  const first = await create(service), second = await create(service), context = authority(), captured = structuredClone(context);
  const file = join(directory, first.id + '.json'), before = await readFile(file, 'utf8');
  const registration = service.configureDirectorVerification('env', first.id,
    { revision: first.revision, ownerId: context.id, project: context }, inspector());
  const concurrent = service.configureDirectorVerification('env', second.id,
    { revision: second.revision, ownerId: context.id, project: context }, inspector());
  await entered.promise;
  context.story.script = 'An unapproved late mutation.';
  assert.equal((await service.get('env', first.id)).directorVerification, undefined);
  assert.equal((await service.get('env', second.id)).directorVerification, undefined);
  assert.equal(loads, 1, 'Concurrent trusted registrations share one in-flight import.');
  assert.equal(await readFile(file, 'utf8'), before, 'Loading cannot commit new authority early.');
  release.resolve();
  const registered = await registration, exact = await adapter();
  assert.deepEqual((await concurrent).directorVerification.project, captured);
  assert.deepEqual(registered.directorVerification.project, captured);
  assert.equal(registered.directorVerification.contextFingerprint, exact.directorSemanticVerificationFingerprint(captured));
  await service.configureDirectorVerification('env', first.id,
    { revision: registered.revision, ownerId: captured.id, project: captured }, inspector());
  assert.equal(loads, 1, 'One service resolves and validates its adapter once.');
});

test('invalid or rejected adapter load preserves ordinary work and cannot register or inspect authority', async t => {
  for (const [name, load, expected] of [
    ['missing exact validators', async () => ({}), { statusCode: 503 }],
    ['failed import', async () => { throw Object.assign(Error('Synthetic unavailable adapter'), { code: 'fixture_import_unavailable' }); }, { code: 'fixture_import_unavailable' }],
  ]) await t.test(name, async t => {
    const directory = await privateDirectory(t), service = await open(t, directory, { loadDirectorVerification: load });
    const project = await create(service), file = join(directory, project.id + '.json'), before = await readFile(file, 'utf8');
    await assert.rejects(service.configureDirectorVerification('env', project.id,
      { revision: project.revision, ownerId: 'director-owner', project: authority() }, inspector()), expected);
    assert.equal(await readFile(file, 'utf8'), before);
    assert.equal((await service.get('env', project.id)).directorVerification, undefined);
  });
});

test('first adapter load keeps concurrent edits behind the registered authority project lock', { timeout: 5000 }, async t => {
  const directory = await privateDirectory(t), entered = deferred(), release = deferred();
  t.after(() => release.resolve());
  const service = await open(t, directory, { async loadDirectorVerification() {
    entered.resolve(); await release.promise; return adapter();
  } });
  const project = await create(service), file = join(directory, project.id + '.json');
  const before = await readFile(file, 'utf8');
  const registration = service.configureDirectorVerification('env', project.id,
    { revision: project.revision, ownerId: 'director-owner', project: authority() }, inspector());
  const staleEdit = service.save('env', project.id, { revision: project.revision, name: 'An overlapping stale edit' });
  const outcomes = Promise.allSettled([registration, staleEdit]);
  await entered.promise;
  assert.equal(await readFile(file, 'utf8'), before);
  release.resolve();
  const [registered, saved] = await outcomes;
  assert.equal(registered.status, 'fulfilled', registered.reason?.message);
  assert.equal(saved.status, 'rejected'); assert.equal(saved.reason.statusCode, 409);
  const reopened = await service.get('env', project.id);
  assert.equal(reopened.revision, project.revision + 1);
  assert.equal(reopened.name, project.name);
  assert.deepEqual(reopened.directorVerification, registered.value.directorVerification);
});

test('closing while the trusted adapter loads prevents a late authority commit', { timeout: 5000 }, async t => {
  const directory = await privateDirectory(t), entered = deferred(), release = deferred();
  t.after(() => release.resolve());
  const service = await open(t, directory, { async loadDirectorVerification() {
    entered.resolve(); await release.promise; return adapter();
  } });
  const project = await create(service), file = join(directory, project.id + '.json'), before = await readFile(file, 'utf8');
  const registration = service.configureDirectorVerification('env', project.id,
    { revision: project.revision, ownerId: 'director-owner', project: authority() }, inspector());
  await entered.promise;
  const closing = service.close();
  const rejected = assert.rejects(registration, { statusCode: 503, message: 'Video projects are shutting down.' });
  release.resolve(); await rejected; await closing;
  assert.equal(await readFile(file, 'utf8'), before);
});

test('saved required authority blocks startup until its exact adapter is available and remains enforced after restart', { timeout: 5000 }, async t => {
  const directory = await privateDirectory(t), first = await open(t, directory);
  const registered = [];
  for (let i = 0; i < 2; i++) {
    const project = await create(first);
    registered.push(await first.configureDirectorVerification('env', project.id,
      { revision: project.revision, ownerId: 'director-owner', project: authority() }, inspector()));
  }
  await first.close();
  const files = registered.map(project => join(directory, project.id + '.json'));
  const before = await Promise.all(files.map(file => readFile(file, 'utf8')));
  const entered = deferred(), release = deferred(); let loads = 0, opened = false;
  t.after(() => release.resolve());
  const opening = createComfyVideoProjects(options(directory, { async loadDirectorVerification() {
    loads++; entered.resolve(); await release.promise; return adapter();
  } })).then(service => { opened = true; t.after(() => service.close()); return service; });
  await entered.promise;
  assert.equal(opened, false);
  assert.deepEqual(await Promise.all(files.map(file => readFile(file, 'utf8'))), before);
  release.resolve(); const service = await opening;
  assert.equal(loads, 1);
  for (const project of registered) {
    const reopened = await service.get('env', project.id);
    assert.deepEqual(reopened.directorVerification, project.directorVerification);
    await assert.rejects(service.generate('env', project.id, { revision: reopened.revision, sceneIds: ['opening'] }),
      { code: 'director_take_verification_required' });
  }
  await service.close();
  await assert.rejects(createComfyVideoProjects(options(directory, { loadDirectorVerification: async () => ({}) })), { statusCode: 503 });
  assert.deepEqual(await Promise.all(files.map(file => readFile(file, 'utf8'))), before, 'Failed loading cannot discard or rewrite durable QA.');
});

test('neutral inspection memory keeps the existing Director entry point as the identical implementation', () => {
  assert.equal(createComfyInspectionMemory, createDirectorInspectionMemory);
});
