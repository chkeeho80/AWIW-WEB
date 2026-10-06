import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, mkdir, writeFile, readFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { preflightVideoOutput } from '../backend/comfy-video-output.mjs';
import { videoOutputPrefix } from '../backend/comfy-video-workflow.mjs';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'awiw-video-save-'));
  t.after(async () => { assert.ok(resolve(root).startsWith(resolve(tmpdir()) + sep)); await rm(root, { recursive: true, force: true }); });
  return { root, browseable: true };
}
test('automatic API save path is a concrete local date, writable before generation', async t => {
  const location = await fixture(t), prefix = videoOutputPrefix({ recipeId: 'wan22-i2v', output: {} }, new Date(2026, 8, 27, 23, 50));
  assert.equal(prefix, 'AWIW/Video/wan22-i2v/2026-09-27/Video');
  const result = await preflightVideoOutput({ prefix, location });
  assert.equal(result.checked, true); assert.deepEqual(await readdir(result.folder), []);
  await writeFile(join(result.folder, 'Video_00001_.mp4'), 'existing');
  await preflightVideoOutput({ prefix, location });
  assert.equal(await readFile(join(result.folder, 'Video_00001_.mp4'), 'utf8'), 'existing');
});
test('invalid literal date token, escape and Windows folder names fail before any write', async t => {
  const location = await fixture(t);
  for (const prefix of ['AWIW/%date:yyyy-MM-dd%/Video', '../outside/Video', 'C:/outside/Video', '/absolute', 'NUL/Video', 'space /Video', 'one//Video']) {
    await assert.rejects(preflightVideoOutput({ prefix, location }), error => error.statusCode === 400);
  }
  assert.deepEqual(await readdir(location.root), []);
});
test('unwritable location or a file blocking a folder prevents generation', async t => {
  const location = await fixture(t); await writeFile(join(location.root, 'blocked'), 'keep');
  await assert.rejects(preflightVideoOutput({ prefix: 'blocked/Video', location }), /Generation has not started/);
  assert.equal(await readFile(join(location.root, 'blocked'), 'utf8'), 'keep');
  await assert.rejects(preflightVideoOutput({ prefix: 'safe/Video', location: { ...location, root: join(location.root, 'missing') } }), /Generation has not started/);
});
test('a redirected descendant is rejected and unknown remote paths remain unchecked', async t => {
  const location = await fixture(t); await mkdir(join(location.root, 'elsewhere'));
  await symlink(join(location.root, 'elsewhere'), join(location.root, 'redirect'), process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(preflightVideoOutput({ prefix: 'redirect/Video', location }), /redirects/);
  assert.deepEqual(await readdir(join(location.root, 'elsewhere')), []);
  assert.equal((await preflightVideoOutput({ prefix: 'Project/Video', location: { root: '/remote/output', browseable: false } })).checked, false);
});

test('An installation replacement at the filesystem boundary prevents output folders and preserves its error code', async t => {
  const location = await fixture(t);
  await assert.rejects(preflightVideoOutput({ prefix:'Project/Video', location, beforeMutation:async () => {
    await Promise.resolve(); throw Object.assign(new Error('The installation changed.'), { statusCode:409, code:'execution_binding_changed' });
  } }), error => error.code === 'execution_binding_changed');
  assert.deepEqual(await readdir(location.root), []);
});

test('Output preflight checks identity again before probing an existing destination', async t => {
  const location = await fixture(t); await mkdir(join(location.root, 'Project')); let checks = 0;
  await assert.rejects(preflightVideoOutput({ prefix:'Project/Video', location, beforeMutation:async () => {
    await Promise.resolve(); if (++checks === 2) throw Object.assign(new Error('The installation changed.'), { statusCode:409, code:'execution_binding_changed' });
  } }), error => error.code === 'execution_binding_changed');
  assert.equal(checks, 2); assert.deepEqual(await readdir(join(location.root, 'Project')), []);
});
