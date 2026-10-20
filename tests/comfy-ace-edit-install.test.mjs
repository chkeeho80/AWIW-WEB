import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { installAceEditNodes, ACE_EDIT_PROFILE } from '../tools/install-ace-edit-nodes.mjs';

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(tmpdir(), 'awiw-ace-install-'));
  t.after(async () => { assert.ok(path.resolve(root).startsWith(path.resolve(tmpdir()) + path.sep)); await fs.rm(root, { recursive: true, force: true }); });
  await fs.mkdir(path.join(root, 'comfy_extras')); await fs.writeFile(path.join(root, 'comfy_extras', 'nodes_ace.py'), '# native fixture; never executed');
  return root;
}

test('explicit ACE installer copies only manifest-verified components and preserves an idempotent install', async t => {
  const root = await fixture(t); let guards = 0;
  const first = await installAceEditNodes({ comfyRoot: root, beforeCommit: async () => { guards++; } });
  assert.equal(first.profile, ACE_EDIT_PROFILE); assert.equal(first.totalFiles, 17); assert.equal(first.changedFiles, 17); assert.ok(guards >= 19);
  assert.equal((await fs.stat(path.join(first.destination, 'data', 'silence_latent.pt'))).size, 3841215);
  const second = await installAceEditNodes({ comfyRoot: root }); assert.equal(second.changedFiles, 0); assert.equal(second.restartRequired, false);
  await fs.writeFile(path.join(first.destination, 'bridge.py'), '# local change to preserve');
  await assert.rejects(installAceEditNodes({ comfyRoot: root }), /Preserve locally modified/);
  assert.equal(await fs.readFile(path.join(first.destination, 'bridge.py'), 'utf8'), '# local change to preserve');
});

test('canceled install does not create a node folder or install dependencies as a read side effect', async t => {
  const root = await fixture(t);
  await assert.rejects(installAceEditNodes({ comfyRoot: root, beforeCommit: async () => { throw Error('installation canceled'); } }), /installation canceled/);
  await assert.rejects(fs.stat(path.join(root, 'custom_nodes')), { code: 'ENOENT' });
});
