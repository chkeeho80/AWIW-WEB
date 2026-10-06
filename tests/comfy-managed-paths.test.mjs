import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve, join } from 'node:path';
import { managedComfyPaths, managedComfyOutputDirectory } from '../backend/comfy-managed-paths.mjs';

const appRoot = resolve('fixture-awiw');
const managed = fields => ({ setup: { managed: true, origin: 'awiw', ...fields } });

test('new managed paths use one native wrapper and visible output independently of app data storage', () => {
  const paths = managedComfyPaths(appRoot);
  assert.equal(paths.target, join(appRoot, 'runtimes', 'native'));
  assert.equal(paths.root, join(paths.target, 'ComfyUI'));
  assert.deepEqual(Object.keys(paths).sort(), ['outputDirectory', 'root', 'target']);
  assert.equal(managedComfyOutputDirectory(managed({}), { appRoot }), join(appRoot, 'output', 'comfy'));
});

test('external registrations claim no AWIW output even with user-supplied metadata paths', () => {
  assert.equal(managedComfyOutputDirectory({}, { appRoot }), '');
  assert.equal(managedComfyOutputDirectory({ setup: { managed: false, origin: 'awiw', outputDirectory: resolve('arbitrary-output') } }, { appRoot }), '');
  assert.equal(managedComfyOutputDirectory({ setup: { managed: true, origin: 'external' } }, { appRoot }), '');
});

test('managed outputs never trust metadata paths and derive output after relocating the application', () => {
  const environment = managed({ outputDirectory: resolve('arbitrary-metadata-destination') });
  const relocated = resolve('relocated-awiw');
  assert.equal(managedComfyOutputDirectory(environment, { appRoot: relocated }), join(relocated, 'output', 'comfy'));
  assert.throws(() => managedComfyPaths('relative-root'), TypeError);
  assert.throws(() => managedComfyOutputDirectory(managed({}), { appRoot: 'relative-root' }), TypeError);
});
