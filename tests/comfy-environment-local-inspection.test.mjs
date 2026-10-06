import test from 'node:test';
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inspectComfyInstallation } from '../backend/comfy-inspection.mjs';

const root = join(tmpdir(), 'awiw-local-inspection-fixture'), remote = '\\\\fixture.invalid\\share\\ComfyUI';
const absent = () => Object.assign(new Error('Synthetic absent file'), { code: 'ENOENT' });
const status = code => error => error.statusCode === code;
function fileSystem({ selected = root, canonicalRoot = selected, links = new Map(), files = [] } = {}) {
  const calls = [], filePaths = new Set([join(canonicalRoot, 'main.py'), ...files]);
  return { calls, api: {
    realpath: async value => {
      calls.push(['realpath', value]);
      if (value === selected) return canonicalRoot;
      if (links.has(value)) return links.get(value);
      if (filePaths.has(value)) return value;
      throw absent();
    },
    stat: async value => {
      calls.push(['stat', value]);
      if (value === canonicalRoot) return { isDirectory: () => true };
      if (filePaths.has(value) || [...links.values()].includes(value)) return { isFile: () => true };
      throw absent();
    },
    open: async value => { calls.push(['open', value]); throw absent(); },
    opendir: async value => { calls.push(['opendir', value]); throw absent(); },
  } };
}

test('local-only inspection rejects network inputs before any filesystem access', async () => {
  const f = fileSystem();
  await assert.rejects(inspectComfyInstallation({ path: remote, localOnly: true }, f.api), status(400));
  assert.deepEqual(f.calls, []);
});

test('a local root alias resolving to a network share is rejected before stat or contents are read', async () => {
  const f = fileSystem({ canonicalRoot: remote });
  await assert.rejects(inspectComfyInstallation({ path: root, localOnly: true }, f.api), status(400));
  assert.deepEqual(f.calls, [['realpath', root]]);
});

test('an explicit Python alias is validated before installation stat or candidate contents are read', async () => {
  const python = join(root, 'explicit-python.exe'), f = fileSystem({ links: new Map([[python, remote + '\\python.exe']]) });
  await assert.rejects(inspectComfyInstallation({ path: root, python, localOnly: true }, f.api), status(400));
  assert.deepEqual(f.calls, [['realpath', root], ['realpath', python]]);
});

test('an automatically discovered venv Python alias is rejected before stat follows its network target', async () => {
  const python = join(root, '.venv', process.platform === 'win32' ? 'Scripts' : 'bin', process.platform === 'win32' ? 'python.exe' : 'python');
  const target = remote + '\\python.exe', f = fileSystem({ links: new Map([[python, target]]) });
  await assert.rejects(inspectComfyInstallation({ path: root, localOnly: true }, f.api), status(400));
  assert.ok(f.calls.some(([action, value]) => action === 'realpath' && value === python));
  assert.equal(f.calls.some(([action, value]) => action !== 'realpath' && value === target), false);
  assert.equal(f.calls.some(([action]) => ['open', 'opendir'].includes(action)), false);
});

test('portable Python discovery also validates canonical targets before testing file existence', async () => {
  const installation = join(root, 'ComfyUI'), python = join(root, 'python_embeded', 'python.exe'), target = remote + '\\python.exe';
  const f = fileSystem({ selected: installation, links: new Map([[python, target]]) });
  await assert.rejects(inspectComfyInstallation({ path: installation, localOnly: true }, f.api), status(400));
  assert.equal(f.calls.some(([action, value]) => action === 'stat' && value === target), false);
});

test('linked installation files and custom-node directories cannot cause network reads', async () => {
  for (const file of ['main.py', 'custom_nodes']) {
    const linked = join(root, file), target = remote + '\\' + file;
    const f = fileSystem({ links: new Map([[linked, target]]) });
    await assert.rejects(inspectComfyInstallation({ path: root, localOnly: true }, f.api), status(400));
    assert.equal(f.calls.some(([action, value]) => action !== 'realpath' && value === target), false);
  }
});

test('browser inspection retains its prior network-root policy when localOnly is omitted', async () => {
  const f = fileSystem({ canonicalRoot: remote });
  const result = await inspectComfyInstallation({ path: root }, f.api);
  assert.equal(result.root, remote);
  assert.ok(f.calls.some(([action, value]) => action === 'stat' && value === remote));
});
