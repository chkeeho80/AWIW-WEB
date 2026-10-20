import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { createComfyTerminal } from '../backend/comfy-terminal.mjs';

const windows = process.platform === 'win32';
const quote = value => windows ? `"${value}"` : `'${value.replaceAll("'", "'\\''")}'`;
const wait = ms => new Promise(resolveWait => setTimeout(resolveWait, ms));
async function fixture(t) {
  const base = await mkdtemp(join(tmpdir(), 'awiw-comfy-terminal-')), root = join(base, 'ComfyUI'), dir = join(base, 'data');
  await mkdir(join(root, 'child folder'), { recursive: true });
  await writeFile(join(root, 'main.py'), 'raise RuntimeError("Never executed by terminal creation")');
  const python = join(root, '.venv', windows ? 'Scripts/python.exe' : 'bin/python');
  await mkdir(dirname(python), { recursive: true }); await writeFile(python, 'fixture interpreter, never execute');
  await writeFile(join(root, '.venv/pyvenv.cfg'), 'fixture only');
  const environments = new Map([['fixture', { id: 'fixture', root, python }], ['other', { id: 'other', root, python }]]);
  let locked = false, service;
  const open = async () => service = await createComfyTerminal({ dir, getEnv: id => { const env = environments.get(id); if (!env) throw Object.assign(new Error('Environment not found'), { statusCode: 404 }); return env; }, isEnvironmentBusy: () => locked });
  await open();
  t.after(async () => { await service.close(); assert.ok(resolve(base).startsWith(resolve(tmpdir()) + sep)); await rm(base, { recursive: true, force: true }); });
  const call = async (body, { environment = 'fixture', query, method = body ? 'POST' : 'GET' } = {}) => (await service.handle({ method, path: `/api/comfy/environments/${environment}/terminal`, body, query })).data;
  const until = async (predicate, options) => {
    for (let attempt = 0; attempt < 200; attempt++) { const result = await call(undefined, options); if (predicate(result)) return result; await wait(20); }
    throw new Error('Console fixture did not reach the expected state: ' + JSON.stringify(await call(undefined, options)));
  };
  const run = async (sessionId, command) => { await call({ action: 'command', sessionId, command }); return until(result => result.session?.status === 'ready'); };
  const script = async (name, text) => { const path = join(root, name); await writeFile(path, text); return `${quote(process.execPath)} ${quote(path)}`; };
  return { base, root, dir, python, environments, call, until, run, script, service: () => service, lock: value => locked = value, reopen: async () => { await service.close(); return open(); } };
}

test('persistent shell retains cwd and environment and initializes only the selected Python environment', async t => {
  const f = await fixture(t);
  let state = await f.call({ action: 'create' }); const id = state.session.id;
  assert.equal(state.session.status, 'ready'); assert.equal(f.service().isActive('fixture'), true); assert.equal(f.service().isBusy('fixture'), false);
  await f.run(id, windows ? 'set AWIW_TERMINAL_TEST=retained' : 'export AWIW_TERMINAL_TEST=retained');
  await f.run(id, windows ? 'cd /d "child folder"' : 'cd "child folder"');
  const command = await f.script('report.mjs', 'console.log("ENV="+process.env.AWIW_TERMINAL_TEST); console.log("CWD="+process.cwd()); console.log("VENV="+process.env.VIRTUAL_ENV); console.log("PYTHON="+process.env.AWIW_PYTHON);');
  state = await f.run(id, command);
  assert.match(state.session.output, /ENV=retained/);
  assert.ok(state.session.output.includes('CWD=' + join(f.root, 'child folder')));
  assert.ok(state.session.output.includes('VENV=' + join(f.root, '.venv')));
  assert.ok(state.session.output.includes('PYTHON=' + f.python));
  assert.equal(state.session.cwd.toLowerCase(), join(f.root, 'child folder').toLowerCase());
  assert.equal(state.session.history.length, 3);
  assert.ok(!state.session.output.includes('__AWIW_'), 'private prompt markers must not leak into visible transcript');
});

test('Unicode command text produces real output and leaves the same shell ready for another command', async t => {
  const f = await fixture(t), id = (await f.call({ action: 'create' })).session.id;
  const expected = '한글 명령 입력 확인 🌿';
  let state = await f.run(id, `echo ${expected}`);
  assert.ok(state.session.output.split(/\r?\n/).includes(expected), 'the echo result must be a separate output line, not merely the recorded command');
  assert.equal(state.session.id, id);
  assert.equal(state.session.restartCount, 0, 'Unicode input must not be repaired by silently replacing the shell');
  state = await f.run(id, 'echo AFTER_UNICODE_COMMAND');
  assert.ok(state.session.output.split(/\r?\n/).includes('AFTER_UNICODE_COMMAND'));
  assert.equal(state.session.canCommand, true);
});

test('Unicode paths with spaces remain usable as the working directory and as script arguments', async t => {
  const f = await fixture(t), id = (await f.call({ action: 'create' })).session.id;
  const directory = join(f.root, '한글 작업 폴더'), scriptPath = join(directory, '출력 확인.mjs');
  await mkdir(directory);
  await writeFile(scriptPath, 'console.log("UNICODE_CWD="+process.cwd()); console.log("UNICODE_ARG="+process.argv[2]);');
  await f.run(id, `${windows ? 'cd /d' : 'cd'} ${quote(directory)}`);
  let state = await f.run(id, `${quote(process.execPath)} ${quote(scriptPath)} ${quote('전달된 한글 값 🌿')}`);
  assert.equal(state.session.cwd.toLowerCase(), directory.toLowerCase());
  assert.ok(state.session.output.split(/\r?\n/).includes('UNICODE_CWD=' + directory));
  assert.ok(state.session.output.split(/\r?\n/).includes('UNICODE_ARG=전달된 한글 값 🌿'));
  state = await f.run(id, `${quote(process.execPath)} ${quote('출력 확인.mjs')} ${quote('다음 실행')}`);
  assert.ok(state.session.output.split(/\r?\n/).includes('UNICODE_ARG=다음 실행'), 'a later command must use the retained Unicode working directory');
  assert.equal(state.session.restartCount, 0);
});

test('unknown ASCII and Unicode commands report an error without ending the shell', async t => {
  const f = await fixture(t), id = (await f.call({ action: 'create' })).session.id;
  for (const [index, command] of ['awiw_nonexistent_console_test_command', 'awiw_없는_콘솔_명령_테스트'].entries()) {
    const before = (await f.call()).session.output;
    let state = await f.run(id, command);
    const output = state.session.output.slice(before.length);
    // The transcript records the requested command once. A failed command must
    // also produce a diagnostic, regardless of the operating system's language.
    const diagnosticLines = output.split(/\r?\n/).map(line => line.trim()).filter(line => line && line !== command && !line.endsWith(`> ${command}`) && !line.endsWith(`>${command}`) && !line.endsWith('>'));
    assert.ok(diagnosticLines.length > 0, 'a rejected command must have a visible diagnostic');
    assert.equal(state.session.id, id);
    assert.equal(state.session.restartCount, 0);
    const marker = `AFTER_UNKNOWN_COMMAND_${index}`;
    state = await f.run(id, `echo ${marker}`);
    assert.ok(state.session.output.split(/\r?\n/).includes(marker), 'the existing shell must accept another command after the error');
  }
});

test('running programs receive explicit stdin replies without recording replies as commands', async t => {
  const f = await fixture(t), id = (await f.call({ action: 'create' })).session.id;
  const command = await f.script('input.mjs', 'console.log("WAITING_FOR_REPLY"); process.stdin.once("data", chunk => { console.log("REPLY="+chunk.toString().trim()); process.exit(0); });');
  await f.call({ action: 'command', sessionId: id, command });
  let state = await f.until(result => result.session.output.includes('WAITING_FOR_REPLY'));
  assert.equal(state.session.status, 'running'); assert.equal(state.session.canInput, true); assert.equal(f.service().isBusy('fixture'), true);
  await assert.rejects(f.call({ action: 'command', sessionId: id, command: 'echo should-not-run' }), { statusCode: 409 });
  const reply = '한글 응답과 공백 🌿';
  await f.call({ action: 'input', sessionId: id, text: reply });
  state = await f.until(result => result.session.status === 'ready');
  assert.ok(state.session.output.split(/\r?\n/).includes('REPLY=' + reply), 'Unicode input must reach the child intact, not just appear in the terminal echo');
  assert.deepEqual(state.session.history, [command]);
  await assert.rejects(f.call({ action: 'input', sessionId: id, text: 'late reply' }), { statusCode: 409 });
});

test('interrupt stops an owned child but keeps the session usable; end terminates the shell', async t => {
  const f = await fixture(t), id = (await f.call({ action: 'create' })).session.id;
  await f.run(id, windows ? 'set AWIW_TERMINAL_TEST=before-interrupt' : 'export AWIW_TERMINAL_TEST=before-interrupt');
  const command = await f.script('wait.mjs', 'console.log("LONG_COMMAND_STARTED"); setInterval(()=>{}, 1000);');
  await f.call({ action: 'command', sessionId: id, command });
  await f.until(result => result.session.output.includes('LONG_COMMAND_STARTED'));
  let state = await f.call({ action: 'interrupt', sessionId: id });
  assert.equal(state.session.status, 'ready');
  assert.equal(state.session.restartCount, 0, 'a normal child command should be interrupted without resetting shell state');
  state = await f.run(id, windows ? 'echo RESULT=%AWIW_TERMINAL_TEST%' : 'printf "RESULT=%s\\n" "$AWIW_TERMINAL_TEST"');
  assert.match(state.session.output, /RESULT=before-interrupt/);
  state = await f.call({ action: 'end', sessionId: id });
  assert.equal(state.session.status, 'ended'); assert.equal(state.session.canEnd, false); assert.equal(f.service().isActive('fixture'), false);
  await assert.rejects(f.call({ action: 'command', sessionId: id, command: 'echo no' }), { statusCode: 409 });
});

test('ending a running session also ends its owned child process', async t => {
  const f = await fixture(t), id = (await f.call({ action: 'create' })).session.id;
  const command = await f.script('end-running.mjs', 'console.log("OWNED_CHILD_PID="+process.pid); setInterval(()=>{}, 1000);');
  await f.call({ action: 'command', sessionId: id, command });
  const before = await f.until(result => /OWNED_CHILD_PID=\d+/.test(result.session.output));
  const pid = Number(before.session.output.match(/OWNED_CHILD_PID=(\d+)/)[1]);
  const result = await f.call({ action: 'end', sessionId: id });
  assert.equal(result.session.status, 'ended');
  assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
});

test('interrupting a blocked Windows builtin keeps the shell, cwd and variables intact', { skip: !windows }, async t => {
  const f = await fixture(t), id = (await f.call({ action: 'create' })).session.id;
  await f.run(id, 'cd /d "child folder"');
  await f.run(id, 'set AWIW_TERMINAL_TEST=retained-after-builtin');
  await f.call({ action: 'command', sessionId: id, command: 'set /p AWIW_REPLY=BUILTIN_WAITING' });
  // The echoed command already contains this marker before set /p can read.
  // Its separate output line confirms the builtin is actually awaiting input.
  await f.until(result => result.session.status === 'running' && result.session.output.split(/\r?\n/).includes('BUILTIN_WAITING'));
  let result = await f.call({ action: 'interrupt', sessionId: id });
  assert.equal(result.session.status, 'ready');
  assert.equal(result.session.restartCount, 0);
  assert.equal(result.session.cwd.toLowerCase(), join(f.root, 'child folder').toLowerCase());
  result = await f.run(id, 'echo %AWIW_TERMINAL_TEST%');
  assert.ok(result.session.output.split(/\r?\n/).includes('retained-after-builtin'));
});

test('isolates sessions and saved commands by environment, and prevents concurrent creation or overlapping commands', async t => {
  const f = await fixture(t);
  const created = await Promise.allSettled([f.call({ action: 'create' }), f.call({ action: 'create' })]);
  assert.equal(created.filter(result => result.status === 'fulfilled').length, 1);
  const id = created.find(result => result.status === 'fulfilled').value.session.id;
  await assert.rejects(f.call({ action: 'end', sessionId: id }, { environment: 'other' }), { statusCode: 404 });
  const other = await f.call({ action: 'create' }, { environment: 'other' }); assert.notEqual(other.session.id, id);
  await f.call({ action: 'save-command', command: 'echo reusable', name: 'Reusable' });
  assert.equal((await f.call()).savedCommands.length, 1); assert.equal((await f.call(undefined, { environment: 'other' })).savedCommands.length, 0);
  const command = await f.script('short-wait.mjs', 'setTimeout(()=>{}, 250);');
  const commands = await Promise.allSettled([f.call({ action: 'command', sessionId: id, command }), f.call({ action: 'command', sessionId: id, command })]);
  assert.equal(commands.filter(result => result.status === 'fulfilled').length, 1);
  await f.until(result => result.session.status === 'ready');
});

test('transcript and history survive restart while previously live state is explicitly ended', async t => {
  const f = await fixture(t), id = (await f.call({ action: 'create' })).session.id;
  await f.run(id, 'echo PERSISTED_OUTPUT');
  await f.call({ action: 'save-command', command: 'echo saved-but-not-run' });
  await f.reopen();
  let state = await f.call();
  assert.equal(state.session.id, id); assert.equal(state.session.status, 'ended'); assert.match(state.session.output, /PERSISTED_OUTPUT/);
  assert.equal(state.savedCommands[0].command, 'echo saved-but-not-run'); assert.ok(!state.session.output.includes('saved-but-not-run'));
  assert.deepEqual(state.session.history, ['echo PERSISTED_OUTPUT']);
  await f.service().close();
  const path = join(f.dir, 'terminal.json'), stored = JSON.parse(await readFile(path, 'utf8')); stored.sessions[0].status = 'running'; await writeFile(path, JSON.stringify(stored));
  await f.reopen();
  state = await f.call();
  assert.equal(state.session.status, 'ended');
  assert.equal(state.session.endReason, 'server-restarted');
  assert.equal(f.service().isActive('fixture'), false);
});

test('persisted crash records never become fake live sessions', async t => {
  const f = await fixture(t); await f.service().close();
  const statePath = join(f.dir, 'terminal.json');
  await writeFile(statePath, JSON.stringify({ sessions: [{ id: 'crashed', environmentId: 'fixture', title: 'Crashed', status: 'running', output: 'prior text', history: ['echo prior'], createdAt: new Date().toISOString() }], savedCommands: [] }));
  const recovered = await createComfyTerminal({ dir: f.dir, getEnv: id => f.environments.get(id) });
  const result = (await recovered.handle({ method: 'GET', path: '/api/comfy/environments/fixture/terminal' })).data;
  assert.equal(result.session.status, 'ended'); assert.equal(result.session.endReason, 'server-restarted'); assert.match(result.session.output, /AWIW restarted/);
  assert.equal(result.session.canCommand, false); assert.equal(recovered.isActive('fixture'), false);
  await recovered.close();
});

test('bounded output supports incremental polling and resets cursors outside the retained transcript', async t => {
  const f = await fixture(t), id = (await f.call({ action: 'create' })).session.id;
  let state = await f.call(), cursor = state.session.outputEnd;
  await f.run(id, 'echo INCREMENTAL_OUTPUT');
  state = await f.call(undefined, { query: new URLSearchParams({ sessionId: id, after: String(cursor) }) });
  assert.equal(state.session.outputIsDelta, true); assert.equal(state.session.outputStart, cursor); assert.match(state.session.output, /INCREMENTAL_OUTPUT/);
  const command = await f.script('output.mjs', 'process.stdout.write("z".repeat(200000));');
  state = await f.run(id, command);
  assert.ok(state.session.output.length <= 131072); assert.ok(state.session.outputStart > 0);
  state = await f.call(undefined, { query: { sessionId: id, after: '0' } });
  assert.equal(state.session.outputIsDelta, false); assert.ok(state.session.retainedFrom > 0);
});

test('Windows screen edits replace stale polling text without reporting false truncation or losing rows below the cursor', { skip: !windows }, async t => {
  const f = await fixture(t), id = (await f.call({ action: 'create' })).session.id;
  const command = await f.script('progress.mjs', 'process.stdout.write("OLD_PROGRESS"); setTimeout(()=>process.stdout.write("\\r\\x1b[2KNEW_PROGRESS\\r\\nSECOND_ROW\\r\\nTHIRD_ROW\\x1b[2A"), 300); setTimeout(()=>process.exit(0), 900);');
  await f.call({ action: 'command', sessionId: id, command });
  const old = await f.until(state => state.session.output.includes('OLD_PROGRESS'));
  const updated = await f.until(state => state.session.output.includes('NEW_PROGRESS'));
  assert.equal(updated.session.status, 'running');
  assert.ok(updated.session.output.includes('SECOND_ROW'));
  assert.ok(updated.session.output.includes('THIRD_ROW'), 'moving the cursor does not delete the lower rows');
  assert.ok(!updated.session.output.includes('OLD_PROGRESS'));
  assert.equal(updated.session.retainedFrom, 0, 'a VT rewrite is not log truncation');
  const polled = await f.call(undefined, { query: new URLSearchParams({ sessionId: id, after: String(old.session.outputEnd) }) });
  assert.equal(polled.session.outputIsDelta, false, 'clients must replace the overwritten log text');
  assert.ok(polled.session.output.includes('NEW_PROGRESS'));
  await f.until(state => state.session.status === 'ready');
  await f.reopen();
  assert.equal((await f.call()).session.retainedFrom, 0, 'a restored screen rewrite is not misreported as truncation');
});

test('rejects invalid roots/interpreters and blocks operations during installation changes', async t => {
  const f = await fixture(t);
  f.lock(true); await assert.rejects(f.call({ action: 'create' }), { statusCode: 409 }); f.lock(false);
  f.environments.set('invalid', { id: 'invalid', root: f.base, python: f.python });
  await assert.rejects(f.call({ action: 'create' }, { environment: 'invalid' }), /main.py/);
  f.environments.set('invalid', { id: 'invalid', root: f.root, python: 'python' });
  await assert.rejects(f.call({ action: 'create' }, { environment: 'invalid' }), /Python executable/);
  const id = (await f.call({ action: 'create' })).session.id;
  f.lock(true); await assert.rejects(f.call({ action: 'command', sessionId: id, command: 'echo no' }), { statusCode: 409 }); f.lock(false);
  await assert.rejects(f.call({ action: 'command', sessionId: id, command: 'echo first\necho second' }), { statusCode: 400 });
  await assert.rejects(f.call({ action: 'command', sessionId: id, command: 'x'.repeat(8193) }), { statusCode: 400 });
  f.environments.get('fixture').python = process.execPath;
  await assert.rejects(f.call({ action: 'command', sessionId: id, command: 'echo changed' }), /environment changed/);
  await f.call({ action: 'end', sessionId: id });
});
