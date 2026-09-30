import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDependencyCheck, compareDependencyChecks, verifyComfyDependencies } from '../backend/comfy-dependency-check.mjs';
import { runComfyCommand } from '../backend/comfy-command.mjs';

const problem = 'example 1.0 has requirement numpy<2, but you have numpy 2.3.2.';
const result = (stdout = 'No broken requirements found.\n', exitCode = 0, extra = {}) => ({ captured: true, complete: true, stdout, stderr: '', exitCode, signal: null, ...extra });
test('dependency parser recognizes complete clean, conflicting, missing and unsupported results', () => {
  assert.deepEqual(parseDependencyCheck(result()), []);
  const lines = [problem, 'example 1.0 requires missing-package, which is not installed.', 'example 1.0 is not supported on this platform'];
  assert.deepEqual(parseDependencyCheck(result(lines.join('\r\n') + '\r\n', 1)), lines.sort());
  assert.deepEqual(parseDependencyCheck(result(problem + '\n' + problem, 1)), [problem]);
});
test('invalid, partial and process-failure results cannot be a clean or preexisting-conflict baseline', () => {
  for (const invalid of [undefined, result('', 0), result('', 1), result(problem, 0), result('unrecognized', 1), result('', 2), result(undefined, 0, { stderr: 'WARNING: Error parsing dependencies of broken-package' }), ...['signal', 'overflow', 'timedOut', 'canceled'].map(key => result(undefined, 0, { [key]: key === 'signal' ? 'SIGTERM' : true })), result(undefined, 0, { captured: false }), result(undefined, 0, { complete: false })]) assert.throws(() => parseDependencyCheck(invalid));
});
test('comparison includes actual installed and requiring package versions, not just names', () => {
  const changed = problem.replace('2.3.2', '2.4.0'), requiring = problem.replace('example 1.0', 'example 2.0');
  assert.deepEqual(compareDependencyChecks([problem], [problem]), { unchanged: [problem], introduced: [], resolved: [] });
  for (const value of [changed, requiring]) assert.deepEqual(compareDependencyChecks([problem], [value]), { unchanged: [], introduced: [value], resolved: [] });
  assert.deepEqual(compareDependencyChecks([problem], ['example 1.0 requires numpy, which is not installed.']), { unchanged: [], introduced: ['example 1.0 requires numpy, which is not installed.'], resolved: [] });
});
test('verification persists unverified state for thrown execution errors and retains the baseline', async () => {
  const job = { dependencyCheck: { before: [problem] } }; let persisted = 0;
  await assert.rejects(verifyComfyDependencies({ plan: { python: 'fixture', root: '.' }, job, phase: 'after', runCommand: async () => { throw new Error('timed out'); }, append: () => {}, persist: async () => { persisted++; } }), /could not complete after changes/);
  assert.equal(job.dependencyCheck.status, 'unverified'); assert.deepEqual(job.dependencyCheck.before, [problem]); assert.equal(job.errorCode, 'dependency_check_unverified'); assert.equal(persisted, 2);
});

function command(script, options = {}, job = { id: 'test', output: '' }) {
  return runComfyCommand(job, process.execPath, ['-e', script], process.cwd(), { capture: true, append: (item, text) => { item.output = (item.output + text).slice(-100); }, children: new Map(), terminate: async child => { child.kill(); }, ...options });
}
test('command result retains full separate streams beyond the display tail and accepted nonzero exit', async () => {
  const job = { id: 'test', output: '' }, text = problem + '\n' + 'x'.repeat(1000);
  const value = await command(`process.stdout.write(${JSON.stringify(text)}); process.stderr.write('별도 경고'); process.exitCode=1;`, { acceptedExitCodes: [0, 1] }, job);
  assert.equal(value.stdout, text); assert.equal(value.stderr, '별도 경고'); assert.equal(value.exitCode, 1); assert.equal(value.complete, true); assert.ok(job.output.length <= 100); assert.ok(!job.output.includes(problem));
});
test('command handles UTF-8 spanning chunk boundaries without replacement characters', async () => {
  const value = await command("const b=Buffer.from('한글 ℹ️'); process.stdout.write(b.subarray(0,1)); setTimeout(()=>process.stdout.write(b.subarray(1)),30)");
  assert.equal(value.stdout, '한글 ℹ️');
});
test('command output overflow, timeout, cancellation and spawn failure reject incomplete observations', async () => {
  await assert.rejects(command("process.stdout.write('x'.repeat(5000))", { maxOutputBytes: 100 }), error => error.commandResult.overflow && !error.commandResult.complete);
  await assert.rejects(command('setInterval(()=>{},100)', { timeout: 40 }), error => error.commandResult.timedOut && !error.commandResult.complete);
  const job = { id: 'cancel', output: '' }; await assert.rejects(command("process.stdout.write('ready')", { append: (_, value) => { if (value === 'ready') job.cancelRequested = true; } }, job), error => error.commandResult.canceled && !error.commandResult.complete);
  await assert.rejects(runComfyCommand({ id: 'missing', output: '' }, 'awiw-nonexistent-executable-for-test', [], process.cwd(), { append: () => {}, children: new Map(), terminate: async () => {}, capture: true }), error => !error.commandResult.complete);
});
