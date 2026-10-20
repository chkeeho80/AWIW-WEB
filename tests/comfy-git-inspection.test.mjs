import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { inspectComfyGitSource, comfyGitDiagnosticDetail, comfyGitRemoteDisplay } from '../backend/comfy-git-inspection.mjs';
import { createComfyManagerOperations } from '../backend/comfy-manager-operations.mjs';
import { createComfyManagement } from '../backend/comfy-management.mjs';
import { comfyManagementInventorySummary } from '../backend/comfy-management-mcp-projections.mjs';

const head = 'a'.repeat(40);
async function fixture(t, { metadata = 'directory', refs = true } = {}) {
  const temporary = await mkdtemp(join(tmpdir(), 'awiw-git-inspection-')), root = join(temporary, 'ComfyUI');
  await mkdir(root); await writeFile(join(root, 'main.py'), '# fixture only');
  await writeFile(join(root, 'comfyui_version.py'), '__version__ = "0.39.0"');
  if (metadata === 'directory') {
    await mkdir(join(root, '.git', 'objects'), { recursive: true });
    if (refs) await mkdir(join(root, '.git', 'refs'));
    await writeFile(join(root, '.git', 'HEAD'), head);
  } else if (metadata === 'file') await writeFile(join(root, '.git'), 'gitdir: ../worktree-source');
  const calls = [], cleanup = [];
  const git = async (cwd, args) => {
    calls.push({ cwd, args });
    if (args.includes('--show-toplevel')) return root;
    if (args.includes('HEAD')) return head;
    if (args.includes('--show-current')) return '';
    if (args.includes('--porcelain=v1')) return '?? personal.bat\0';
    if (args.includes('origin')) return 'https://github.com/Comfy-Org/ComfyUI.git';
    throw new Error('Unexpected fixture Git command.');
  };
  t.after(async () => {
    for (const close of cleanup) await close();
    assert.ok(relative(tmpdir(), temporary).startsWith('awiw-git-inspection-'));
    await rm(temporary, { recursive: true, force: true });
  });
  return { temporary, root, calls, git, cleanup };
}

test('missing checkout and incomplete Git metadata are distinct and never borrow a parent repository', async t => {
  const missing = await fixture(t, { metadata: 'none' });
  const noCheckout = await inspectComfyGitSource(missing.root, missing.git);
  assert.equal(noCheckout.gitInspection.reasonCode, 'not_git'); assert.equal(missing.calls.length, 0);
  const invalid = await fixture(t, { refs: false });
  const broken = await inspectComfyGitSource(invalid.root, invalid.git);
  assert.equal(broken.gitInspection.reasonCode, 'git_metadata_invalid');
  assert.equal(broken.gitInspection.operation, 'metadata'); assert.match(broken.gitInspection.detail, /refs.*missing/);
  assert.equal(invalid.calls.length, 0);
  const wrong = await fixture(t);
  const parent = await inspectComfyGitSource(wrong.root, async () => wrong.temporary);
  assert.equal(parent.git, false); assert.equal(parent.gitInspection.reasonCode, 'git_metadata_invalid');
  assert.equal(parent.gitInspection.operation, 'repository-root'); assert.equal(parent.head, undefined);
});

test('normal detached Core tags and .git-file worktrees retain exact source facts', async t => {
  for (const metadata of ['directory', 'file']) {
    const f = await fixture(t, { metadata });
    const inspected = await inspectComfyGitSource(f.root, f.git);
    assert.equal(inspected.git, true); assert.equal(inspected.head, head); assert.equal(inspected.branch, '');
    assert.equal(inspected.gitInspection.state, 'verified');
    assert.equal(inspected.trackedDirty, false); assert.deepEqual(inspected.untrackedChanges, ['?? personal.bat']);
    assert.equal(f.calls.length, 5); assert.ok(f.calls.every(call => call.cwd === f.root));
  }
});

test('normal remote URLs redact query credentials without clipping paths or unrelated parameters', async t => {
  const f = await fixture(t), repository = 'https://example.invalid/' + 'long-path-'.repeat(180) + 'repository.git';
  const source = repository + '?access_token=private-access&feature=keep&token=private-token&pat=private-pat#keep-fragment';
  const expected = repository + '?access_token=[redacted]&feature=keep&token=[redacted]&pat=[redacted]#keep-fragment';
  assert.equal(comfyGitRemoteDisplay(source), expected);
  const inspected = await inspectComfyGitSource(f.root, (cwd, args) => args[0] === 'remote' ? source : f.git(cwd, args));
  assert.equal(inspected.remote, expected); assert.ok(inspected.remote.length > 800);
  assert.doesNotMatch(JSON.stringify(inspected), /private-access|private-token|private-pat/);
});

test('Git executable and individual inspection failures retain bounded redacted evidence', async t => {
  const f = await fixture(t);
  const unavailable = await inspectComfyGitSource(f.root, async () => { throw Object.assign(new Error('spawn git ENOENT'), { code: 'comfy_git_command_failed', gitErrorCode: 'ENOENT' }); });
  assert.equal(unavailable.gitInspection.reasonCode, 'git_unavailable'); assert.equal(unavailable.gitInspection.operation, 'repository-root');
  for (const code of ['EACCES', 'ETIMEDOUT', 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER']) {
    const failed = await inspectComfyGitSource(f.root, async (cwd, args) => {
      if (args.includes('--porcelain=v1')) throw Object.assign(new Error('fixture'), { code, stderr: 'token=private-token https://user:private-password@example.invalid/repo\u0000 ' + 'x'.repeat(1500) });
      return f.git(cwd, args);
    });
    assert.equal(failed.gitInspection.reasonCode, 'git_inspection_failed'); assert.equal(failed.gitInspection.operation, 'source-changes');
    assert.ok(failed.gitInspection.detail.length <= 800); assert.doesNotMatch(failed.gitInspection.detail, /private-token|private-password|\u0000/);
  }
  assert.equal(comfyGitDiagnosticDetail('Bearer hidden-secret\npassword="also-hidden"'), 'Bearer [redacted]\npassword=[redacted]');
  assert.equal(comfyGitDiagnosticDetail('https://private-token@example.invalid/repo'), 'https://[redacted]@example.invalid/repo');
  const detailed = comfyGitDiagnosticDetail('Authorization: Basic private-base64\nhttps://example.invalid/?access_token=private-query&pat=private-pat\ngithub_pat_privateToken123 ghp_privateToken123\n\u001b[31merror\u001b[0m\u202e');
  assert.doesNotMatch(detailed, /private-base64|private-query|private-pat|privateToken123|\u001b|\u202e|\[31m|\[0m/);
  assert.match(detailed, /Authorization: \[redacted\]/);
});

test('an absent origin stays an ordinary source exclusion while a failed origin command is diagnosed', async t => {
  const f = await fixture(t);
  const missingOrigin = await inspectComfyGitSource(f.root, async (cwd, args) => {
    if (args[0] === 'remote') throw new Error("error: No such remote 'origin'");
    return f.git(cwd, args);
  });
  assert.equal(missingOrigin.git, true); assert.equal(missingOrigin.remote, '');
  const failedOrigin = await inspectComfyGitSource(f.root, async (cwd, args) => {
    if (args[0] === 'remote') throw new Error('permission denied');
    return f.git(cwd, args);
  });
  assert.equal(failedOrigin.git, false); assert.equal(failedOrigin.gitInspection.operation, 'origin');
});

test('an explicit update check saves its diagnosis and restart refreshes the local source without a remote request', async t => {
  const f = await fixture(t, { refs: false }), dir = join(f.temporary, 'state'); await mkdir(dir);
  const env = { id: 'fixture', root: f.root, python: '', url: 'http://127.0.0.1:1/' };
  let remoteChecks = 0, service;
  const start = () => createComfyManagement({ dir, getEnv: () => env, saveEnvironments: async () => {}, log() {},
    getEnvironmentActivity: () => ({}),
    fetchImpl: async () => { remoteChecks++; return Response.json({ tag_name: 'v0.40.0', draft: false, prerelease: false }); },
    createOperations: options => createComfyManagerOperations({ ...options, git: f.git, repoInfo: root => inspectComfyGitSource(root, f.git) }) });
  f.cleanup.push(async () => { await service?.close(); });
  service = await start();
  const result = await service.operations.checkUpdates(env.id), row = result.rows[0];
  assert.equal(row.availability, 'available'); assert.equal(row.canReview, false); assert.equal(row.reasonCode, 'git_metadata_invalid');
  const saved = JSON.parse(await readFile(join(dir, 'management.json'), 'utf8'));
  assert.equal(saved.updateChecks.length, 1); assert.deepEqual(saved.updateChecks[0].result, JSON.parse(JSON.stringify(result)));
  await service.close(); service = await start();
  const restored = await service.operations.getInventory(env.id);
  assert.equal(restored.check.checkedAt, result.checkedAt); assert.equal(restored.check.rows[0].reasonCode, row.reasonCode);
  assert.equal(remoteChecks, 1); assert.equal(restored.check.rows[0].gitInspection.detail, row.gitInspection.detail);
  assert.equal(comfyManagementInventorySummary(restored, env.id).core.update.reasonCode, 'git_metadata_invalid');
  // Only the isolated fixture is repaired by the test. Inventory itself never
  // repairs metadata and revalidates both the source and cached remote target.
  await mkdir(join(f.root, '.git', 'refs'));
  const valid = await service.operations.getInventory(env.id);
  assert.equal(valid.check.rows[0].canReview, true); assert.equal(valid.check.rows[0].gitInspection.state, 'verified');
  assert.equal(remoteChecks, 1);
  env.root = join(f.temporary, 'different-installation'); await mkdir(env.root); await writeFile(join(env.root, 'main.py'), '# fixture');
  assert.equal((await service.operations.getInventory(env.id)).check, null, 'a saved check cannot transfer to another installation path');
});

test('local repair preserves a separately recorded remote failure until a new explicit check succeeds', async t => {
  const f = await fixture(t, { refs: false }), dir = join(f.temporary, 'state'); await mkdir(dir);
  const env = { id: 'fixture', root: f.root, python: '', url: 'http://127.0.0.1:1/' };
  let remoteChecks = 0, failRemote = true, service;
  const start = () => createComfyManagement({ dir, getEnv: () => env, saveEnvironments: async () => {}, log() {},
    getEnvironmentActivity: () => ({}), fetchImpl: async () => {
      remoteChecks++;
      if (failRemote) throw new Error('Remote lookup denied. Authorization: Basic private-secret');
      return Response.json({ tag_name: 'v0.40.0', draft: false, prerelease: false });
    }, createOperations: options => createComfyManagerOperations({ ...options, git: f.git, repoInfo: root => inspectComfyGitSource(root, f.git) }) });
  f.cleanup.push(async () => { await service?.close(); });
  service = await start();
  const blocked = (await service.operations.checkUpdates(env.id)).rows[0];
  assert.equal(blocked.reasonCode, 'git_metadata_invalid'); assert.equal(blocked.gitInspection.operation, 'metadata');
  assert.equal(blocked.remoteCheck.status, 'failed'); assert.equal(blocked.remoteCheck.reasonCode, 'check_failed');
  assert.match(blocked.remoteCheck.message, /Remote lookup denied/); assert.doesNotMatch(blocked.remoteCheck.message, /private-secret/);
  const saved = JSON.parse(await readFile(join(dir, 'management.json'), 'utf8'));
  assert.deepEqual(saved.updateChecks[0].result.rows[0].remoteCheck, blocked.remoteCheck);
  await service.close(); service = await start();
  await mkdir(join(f.root, '.git', 'refs'));
  const repaired = (await service.operations.getInventory(env.id)).check.rows[0];
  assert.equal(repaired.gitInspection.state, 'verified'); assert.equal(repaired.state, 'failed');
  assert.equal(repaired.reasonCode, 'check_failed'); assert.equal(repaired.message, blocked.remoteCheck.message);
  assert.deepEqual(repaired.remoteCheck, blocked.remoteCheck); assert.equal(repaired.canReview, false); assert.equal(remoteChecks, 1);
  failRemote = false;
  const successful = (await service.operations.checkUpdates(env.id)).rows[0];
  assert.equal(successful.canReview, true); assert.equal(successful.reasonCode, 'update_available');
  assert.equal(successful.remoteCheck, undefined); assert.equal(remoteChecks, 2);
});
