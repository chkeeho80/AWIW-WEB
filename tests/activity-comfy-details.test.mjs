import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { createActivityService } from '../backend/activity.mjs';
import { activityId } from '../backend/activity-store.mjs';

const now = Date.parse('2026-09-25T12:00:00.000Z');
const job = (extra = {}) => ({
  id: 'fixture-job', kind: 'core-update', name: 'Update ComfyUI', environmentId: 'fixture-env',
  environmentName: 'Fixture ComfyUI', status: 'complete', recovery: 'retained',
  backup: '/fixture/recovery', startedAt: new Date(now - 10000).toISOString(),
  finishedAt: new Date(now).toISOString(), output: 'python -m pip check\nfixture output', ...extra,
});
const check = (extra = {}) => ({ status: 'passed', phase: 'after', before: [], after: [], introduced: [], unchanged: [], resolved: [], ...extra });
const factValue = (record, prefix, locale = 'En') => record.detail.facts.find(item => item.labelEn.startsWith(prefix))?.['value' + locale];
const errorText = (record, locale = 'En') => record.detail.errors.map(item => item['message' + locale] || item.message).join('\n');

async function fixture(t) {
  const sandbox = resolve('.development', 'runs');
  await mkdir(sandbox, { recursive: true });
  const dataDir = await mkdtemp(join(sandbox, 'activity-comfy-details-'));
  let service = await createActivityService({ dataDir, clock: () => now });
  t.after(async () => {
    service.close();
    const target = resolve(dataDir);
    assert.ok(target.startsWith(sandbox + sep) && target.split(sep).at(-1).startsWith('activity-comfy-details-'));
    await rm(target, { recursive: true, force: true });
  });
  return {
    capture(data, kind = 'comfy-job') {
      service.capture({ kind, data });
      return service.store.read(activityId(kind + ':' + data.id));
    },
    async reopen(id = 'fixture-job') {
      service.close();
      service = await createActivityService({ dataDir, clock: () => now });
      return service.store.read(activityId('comfy-job:' + id));
    },
  };
}

test('Activity retains existing dependency warnings and resolved conflicts without failing a completed update, including after restart', async t => {
  const f = await fixture(t);
  const input = job({ dependencyCheck: check({ status: 'warning', before: ['sam3 requires numpy<2'], after: ['sam3 requires numpy<2'], unchanged: ['sam3 requires numpy<2'], resolved: ['older package conflict'] }) });
  const original = structuredClone(input), record = f.capture(input);
  assert.equal(record.status, 'complete');
  assert.equal(factValue(record, 'Dependency result'), 'Existing dependency conflicts remain');
  assert.equal(factValue(record, 'Unchanged existing conflicts'), 'sam3 requires numpy<2');
  assert.equal(factValue(record, 'Resolved during this attempt'), 'older package conflict');
  assert.equal(record.detail.errors.length, 0);
  assert.match(record.detail.messageEn, /do not fail the update/);
  assert.match(record.detail.messageEn, /Workflow execution has not been tested/);
  assert.match(record.detail.messageKo, /업데이트를 실패 처리하지 않아요/);
  assert.match(factValue(record, 'Recovery result', 'Ko'), /복구 파일을 보관/);
  assert.equal(record.detail.log, input.output);
  assert.deepEqual(input, original, 'recording does not rewrite the producer job or dependency lists');
  assert.deepEqual((await f.reopen()).detail, record.detail, 'the full detail survives outside the old manager screen');
});

test('Activity distinguishes newly introduced failures from unchanged conflicts and explains completed recovery', async t => {
  const f = await fixture(t);
  const record = f.capture(job({ status: 'failed', recovery: 'restored', stage: 'restoring', errorCode: 'dependency_conflicts', error: 'Duplicate dependency error', dependencyCheck: check({ status: 'failed', introduced: ['new package conflict'], unchanged: ['existing conflict'], error: 'New dependency conflict detected' }) }));
  assert.equal(record.status, 'failed');
  assert.equal(factValue(record, 'New or changed conflicts'), 'new package conflict');
  assert.equal(factValue(record, 'Unchanged existing conflicts'), 'existing conflict');
  assert.match(factValue(record, 'Recovery result'), /Restored the previous source and Python environment/);
  assert.match(factValue(record, 'Recovery result', 'Ko'), /이전 상태로 복원/);
  assert.match(record.detail.messageEn, /were not accepted/);
  assert.match(errorText(record), /New dependency conflict detected/);
  assert.match(errorText(record, 'Ko'), /의존성 검사/);
  assert.doesNotMatch(errorText(record), /Duplicate dependency error/);
  assert.equal(factValue(record, 'Stage'), undefined, 'terminal records must not claim recovery is still running');
});

test('incomplete verification and a blocked recovery preserve both failure reasons', async t => {
  const f = await fixture(t);
  const record = f.capture(job({ status: 'failed', recovery: 'blocked', errorCode: 'dependency_check_unverified', error: 'Recovery needs attention: restore denied', dependencyCheck: check({ status: 'unverified', before: ['previous conflict'], error: 'Python timed out' }) }));
  assert.equal(factValue(record, 'Dependency result'), 'Dependency verification incomplete');
  assert.equal(factValue(record, 'Conflicts recorded before changes'), 'previous conflict');
  assert.match(errorText(record), /Python timed out/);
  assert.match(errorText(record), /restore denied/);
  assert.match(factValue(record, 'Recovery result', 'Ko'), /복구에 확인이 필요/);
  assert.doesNotMatch(record.detail.messageEn, /No new dependency conflicts/);
});

test('a recorded pre-change baseline does not masquerade as a successful final dependency comparison', async t => {
  const f = await fixture(t);
  for (const status of ['passed', 'warning']) {
    const record = f.capture(job({ id: status, status: 'failed', recovery: 'restored', error: 'Package installation failed: wheel unavailable', dependencyCheck: check({ phase: 'before', status, before: status === 'warning' ? ['baseline conflict'] : [] }) }));
    assert.equal(factValue(record, 'Dependency result'), 'Dependency baseline recorded');
    assert.match(record.detail.messageEn, /comparison with the updated environment has not completed/);
    assert.match(record.detail.messageKo, /비교는 완료되지 않았어요/);
    assert.match(errorText(record), /wheel unavailable/);
    assert.equal(factValue(record, 'Unchanged existing conflicts'), undefined);
    assert.doesNotMatch(record.detail.messageEn, /No new dependency conflicts|are unchanged/);
    if (status === 'warning') assert.equal(factValue(record, 'Conflicts recorded before changes'), 'baseline conflict');
  }
});

test('pre-change verification failure and legacy failure do not invent recovery or dependency history', async t => {
  const f = await fixture(t);
  const unverified = f.capture(job({ id: 'unverified', status: 'failed', recovery: 'not-needed', errorCode: 'dependency_check_unverified', dependencyCheck: check({ phase: 'before', status: 'unverified', error: 'No module named pip' }) }));
  assert.match(unverified.detail.messageEn, /installation and source updates did not proceed/);
  assert.match(factValue(unverified, 'Recovery result'), /No package or source changes were applied/);
  assert.doesNotMatch(factValue(unverified, 'Recovery result'), /Restored/);
  const legacy = f.capture(job({ id: 'legacy', status: 'failed', recovery: 'restored', error: 'Command exited with code 1', output: 'sam3 requires numpy<2' }));
  assert.match(legacy.detail.messageEn, /no dependency comparison record/);
  assert.match(legacy.detail.messageKo, /작업 전부터 있었는지는/);
  assert.match(errorText(legacy), /Command exited with code 1/);
  assert.equal(factValue(legacy, 'Dependency result'), undefined);
  assert.equal(legacy.detail.log, 'sam3 requires numpy<2');
});

test('current job progress is localized, but interrupted checks show an incomplete result and unconfirmed recovery', async t => {
  const f = await fixture(t);
  const running = f.capture(job({ status: 'running', finishedAt: null, stage: 'updating-2-of-4', recovery: 'preparing', canCancel: true }));
  assert.equal(factValue(running, 'Stage'), 'Updating package 2 of 4');
  assert.equal(factValue(running, 'Stage', 'Ko'), '패키지 업데이트 중 · 2/4');
  assert.equal(running.controls[0].url, '/api/comfy/environments/fixture-env/cancel-job');
  assert.deepEqual(running.controls[0].body, { jobId: 'fixture-job' });
  const interrupted = f.capture(job({ status: 'interrupted', stage: 'checking-dependencies-after', recovery: 'preparing', dependencyCheck: check({ status: 'checking', before: ['old conflict'] }) }));
  assert.equal(factValue(interrupted, 'Dependency result'), 'Dependency verification incomplete');
  assert.equal(factValue(interrupted, 'Conflicts recorded before changes'), 'old conflict');
  assert.match(factValue(interrupted, 'Recovery result'), /before its recovery status was confirmed/);
  assert.match(factValue(interrupted, 'Recovery result', 'Ko'), /복구 상태를 확인하기 전에/);
  assert.equal(factValue(interrupted, 'Stage'), undefined);
  assert.equal(interrupted.controls.length, 0);
});

test('large dependency details stay bounded, disclose omitted entries, and scrub secrets in bilingual fields and logs', async t => {
  const f = await fixture(t);
  const record = f.capture(job({ status: 'failed', recovery: 'blocked', error: 'restore failed password=private-value', dependencyCheck: check({ status: 'failed', introduced: Array.from({ length: 1000 }, (_, index) => 'conflict-' + index + ' ' + 'x'.repeat(120)), error: 'api_key=private-key' }), output: 'token="private-token"\n' + 'x'.repeat(70000) }));
  const list = record.detail.facts.find(item => item.labelEn.startsWith('New or changed conflicts'));
  assert.match(list.labelEn, /1000/);
  assert.match(list.valueEn, /more; see command output/);
  assert.match(list.valueKo, /명령 실행 기록에서 확인/);
  assert.ok(list.valueEn.length <= 4000 && list.valueKo.length <= 4000);
  assert.ok(record.detail.log.length <= 60000);
  const persisted = JSON.stringify(record.detail);
  assert.doesNotMatch(persisted, /private-value|private-key|private-token/);
  assert.match(persisted, /\[redacted\]/);
});
