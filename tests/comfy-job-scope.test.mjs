import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyComfyJobWorkspace } from '../src/comfy-job-scope.js';

test('updates stay in Updates for every terminal and recovery state', () => {
  for (const kind of ['core-update', 'nodes-update', 'git-update']) {
    for (const status of ['queued', 'running', 'complete', 'failed', 'canceled']) {
      for (const recovery of [undefined, 'restored', 'retained', 'blocked']) {
        assert.equal(classifyComfyJobWorkspace({ kind, status, recovery }), 'updates');
      }
    }
  }
});

test('installation, removal, restoration and node configuration belong to Custom Nodes', () => {
  for (const kind of [
    'node-registry-install', 'node-git-install', 'node-local-install',
    'node-enable', 'node-disable', 'node-remove', 'node-restore', 'node-dependencies',
  ]) {
    assert.equal(classifyComfyJobWorkspace({ kind }), 'custom-nodes', kind);
  }
});

test('launcher and console activity do not enter either management history', () => {
  assert.equal(classifyComfyJobWorkspace({ kind: 'launch' }), 'launcher');
  assert.equal(classifyComfyJobWorkspace({ kind: 'install' }), 'launcher');
  assert.equal(classifyComfyJobWorkspace({ kind: 'console' }), 'console');
  assert.equal(classifyComfyJobWorkspace({ kind: 'diagnostic' }), 'console');
});

test('unknown or missing kinds remain unclassified rather than guessing from a name', () => {
  for (const job of [null, undefined, {}, { kind: 'future-node-action' }, { kind: 'update' }, { name: 'Update KJNodes', target: '/custom_nodes/KJNodes' }]) {
    assert.equal(classifyComfyJobWorkspace(job), null);
  }
});

test('mixed histories retain only their owned actions without mutating the records', () => {
  const jobs = Object.freeze([
    Object.freeze({ id: 'update-core', kind: 'core-update', status: 'failed', recovery: 'restored' }),
    Object.freeze({ id: 'install-node', kind: 'node-registry-install', status: 'complete' }),
    Object.freeze({ id: 'update-node', kind: 'nodes-update', status: 'running' }),
    Object.freeze({ id: 'restore-node', kind: 'node-restore', status: 'complete' }),
    Object.freeze({ id: 'future', kind: 'new-operation', status: 'failed' }),
  ]);
  assert.deepEqual(jobs.filter(job => classifyComfyJobWorkspace(job) === 'updates').map(job => job.id), ['update-core', 'update-node']);
  assert.deepEqual(jobs.filter(job => classifyComfyJobWorkspace(job) === 'custom-nodes').map(job => job.id), ['install-node', 'restore-node']);
  assert.deepEqual(jobs.filter(job => classifyComfyJobWorkspace(job) === null).map(job => job.id), ['future']);
});
