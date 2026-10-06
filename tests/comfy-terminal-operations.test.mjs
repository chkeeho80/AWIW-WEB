import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, mkdir, readFile, writeFile, rm, stat } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { createComfyTerminal } from '../backend/comfy-terminal.mjs';

const windows = process.platform === 'win32';
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const errorStatus = statusCode => error => error.statusCode === statusCode;
const diskFailure = error => ['EISDIR', 'EACCES', 'EPERM'].includes(error.code);
function recorded(id, extra = {}) { return { id, environmentId: 'fixture', title: id, status: 'ended', createdAt: '2026-10-01T00:00:00Z', endedAt: '2026-10-01T00:01:00Z', history: [`echo ${id}`], output: `Saved ${id}\n`, outputEnd: `Saved ${id}\n`.length, sequence: 1, ...extra }; }

async function fixture(t, { sessions = [], savedCommands = [] } = {}) {
  const base = await mkdtemp(join(tmpdir(), 'awiw-terminal-operations-')), root = join(base, 'ComfyUI'), dir = join(base, 'data');
  await mkdir(dir); await mkdir(root); await writeFile(join(root, 'main.py'), '# fixture');
  const python = join(root, 'venv', windows ? 'Scripts/python.exe' : 'bin/python');
  await mkdir(dirname(python), { recursive: true }); await writeFile(python, 'never executed');
  await writeFile(join(dir, 'terminal.json'), JSON.stringify({ sessions, savedCommands }));
  const environments = new Map([['fixture', { id: 'fixture', root, python }], ['other', { id: 'other', root, python }]]);
  const children = [], hooks = {}, errors = []; let service;
  async function open() {
    service = await createComfyTerminal({ dir,
      async getEnv(id) { if (hooks.environment) { hooks.environment.entered.resolve(); await hooks.environment.release.promise; } const env = environments.get(id); if (!env) throw Object.assign(new Error('Unknown environment'), { statusCode: 404 }); return env; },
      async isEnvironmentBusy(id) {
        const pending = hooks.busy;
        if (!pending || pending.environmentId && pending.environmentId !== id) return false;
        pending.entered.resolve(); await pending.release.promise;
        if (pending.error) throw new Error(pending.error);
        return pending.value === true;
      },
      log: (...args) => errors.push(args),
      async spawnShell({ cwd, env }) {
        if (hooks.spawnError) throw new Error(hooks.spawnError);
        const child = new EventEmitter(); child.pid = 1073741824; child.exitCode = child.signalCode = null;
        child.stdout = new EventEmitter(); child.stderr = new EventEmitter(); child.stdin = new EventEmitter(); child.stdin.destroyed = false;
        child.writes = []; child.autoEnd = true; child.autoPrompt = true; child.exitRequested = deferred(); child.interruptRequested = deferred();
        child.end = () => { if (child.exitCode !== null) return; child.exitCode = 0; child.stdin.destroyed = true; child.emit('close', 0, null); };
        child.prompt = () => windows ? child.emit('prompt', cwd) : child.stderr.emit('data', Buffer.from(env.PS1.replace('$(pwd)', cwd)));
        child.stdin.write = text => {
          if (hooks.writeError) throw new Error(hooks.writeError);
          child.writes.push(text);
          if (text.trim() === 'exit') { child.exitRequested.resolve(); if (child.autoEnd) child.end(); }
          else if (child.autoPrompt) setImmediate(child.prompt);
        };
        child.interrupt = () => { child.interruptRequested.resolve(); if (child.autoPrompt) setImmediate(child.prompt); };
        children.push(child); setImmediate(child.prompt); return child;
      },
    });
    return service;
  }
  await open();
  const statePath = join(dir, 'terminal.json'), temporary = statePath + '.tmp';
  t.after(async () => {
    hooks.environment?.release.resolve(); hooks.busy?.release.resolve(); for (const child of children) child.end();
    if ((await stat(temporary).catch(() => null))?.isDirectory()) await rm(temporary, { recursive: true });
    await service.close().catch(() => {});
    assert.ok(resolve(base).startsWith(resolve(tmpdir()) + sep)); await rm(base, { recursive: true, force: true });
  });
  const call = (body, { id = 'fixture', query, method = body === undefined ? 'GET' : 'POST' } = {}) => service.handle({ method, path: `/api/comfy/environments/${encodeURIComponent(id)}/terminal`, query, body });
  return { root, dir, hooks, errors, children, environments, call, service: () => service, op: () => service.operations,
    failWrites: () => mkdir(temporary), repairWrites: () => rm(temporary, { recursive: true, force: true }),
    saved: async () => JSON.parse(await readFile(statePath, 'utf8')),
    reopen: async () => { await service.close(); return open(); },
  };
}

test('Terminal HTTP and frozen operations preserve read/delta, actions and environment semantics', async t => {
  const f = await fixture(t, { sessions: [recorded('old')] }), op = f.op();
  assert.equal(Object.isFrozen(op), true);
  assert.deepEqual(Object.keys(op).sort(), ['read', 'createSession', 'sendCommand', 'sendInput', 'interruptSession', 'endSession', 'saveCommand', 'removeCommand', 'removeSession', 'restoreSession'].sort());
  assert.deepEqual((await f.call()).data, await op.read('fixture'));
  assert.deepEqual((await f.call(undefined, { query: new URLSearchParams({ sessionId: 'old', after: '3' }) })).data,
    await op.read('fixture', { sessionId: 'old', after: 3 }));
  f.environments.set('spaces id', { ...f.environments.get('fixture'), id: 'spaces id' });
  assert.equal((await f.call(undefined, { id: 'spaces id' })).data.session, null);
  const saved = (await f.call({ action: 'save-command', name: 'A command', command: 'echo retained' })).data;
  assert.equal(saved.savedCommands.length, 1); assert.equal(f.children.length, 0);
  await op.removeCommand('fixture', { id: saved.savedCommands[0].id }); assert.equal((await op.read('fixture')).savedCommands.length, 0);
  await assert.rejects(f.call({}, { method: 'DELETE' }), errorStatus(405));
  await assert.rejects(f.call({ action: 'unknown' }), errorStatus(400));
  assert.equal(await f.service().handle({ method: 'GET', path: '/unrelated' }), null);
  for (const operation of Object.values(op)) {
    await assert.rejects(operation('missing'), errorStatus(404));
    await assert.rejects(operation(undefined), errorStatus(400));
    await assert.rejects(operation('fixture', null), errorStatus(400));
  }
});

test('removed sessions survive reload with transcript/history, remain private to their environment and restore selected', async t => {
  const f = await fixture(t, { sessions: [recorded('first'), recorded('second'), recorded('foreign', { environmentId: 'other' })] });
  const before = await f.op().read('fixture', { sessionId: 'second' });
  let state = await f.op().removeSession('fixture', { sessionId: 'second' });
  assert.equal(state.session.id, 'first'); assert.deepEqual(state.sessions.map(item => item.id), ['first']);
  assert.equal(state.removedSessions[0].id, 'second'); assert.ok(state.removedSessions[0].removedAt);
  assert.equal(state.removedSessions[0].output, undefined); assert.equal(state.removedSessions[0].history, undefined);
  await assert.rejects(f.op().read('fixture', { sessionId: 'second' }), errorStatus(404));
  await assert.rejects(f.op().sendCommand('fixture', { sessionId: 'second', command: 'echo no' }), errorStatus(404));
  await assert.rejects(f.op().restoreSession('other', { sessionId: 'second' }), errorStatus(404));
  await assert.rejects(f.op().removeSession('fixture', { sessionId: 'foreign' }), errorStatus(404));
  await f.reopen();
  state = (await f.call()).data; assert.equal(state.session.id, 'first'); assert.equal(state.removedSessions.length, 1);
  await assert.rejects(f.call(undefined, { query: { sessionId: 'second' } }), errorStatus(404));
  state = (await f.call({ action: 'restore-session', sessionId: 'second' })).data;
  assert.equal(state.session.id, 'second'); assert.equal(state.session.status, 'ended'); assert.equal(state.removedSessions.length, 0);
  assert.equal(state.session.output, before.session.output); assert.deepEqual(state.session.history, before.session.history);
  assert.equal(f.children.length, 0, 'restore must not create a shell or execute command history');
  await f.reopen(); assert.equal((await f.op().read('fixture', { sessionId: 'second' })).session.output, before.session.output);
});

test('deletion selects remaining live/recent sessions and rejects a live shell even while idle', async t => {
  const f = await fixture(t, { sessions: [recorded('old')] });
  const live = await f.op().createSession('fixture');
  assert.equal(live.session.status, 'ready');
  await assert.rejects(f.call({ action: 'delete-session', sessionId: live.session.id }), errorStatus(409));
  f.children[0].autoPrompt = false;
  await f.op().sendCommand('fixture', { sessionId: live.session.id, command: 'echo in progress' });
  await assert.rejects(f.op().removeSession('fixture', { sessionId: live.session.id }), errorStatus(409));
  f.children[0].prompt();
  const removed = await f.op().removeSession('fixture', { sessionId: 'old' }); assert.equal(removed.session.id, live.session.id);
  await f.op().endSession('fixture', { sessionId: live.session.id });
  const empty = (await f.call({ action: 'delete-session', sessionId: live.session.id })).data;
  assert.equal(empty.session, null); assert.equal(empty.sessions.length, 0); assert.equal(empty.removedSessions.length, 2);
});

test('failed remove/restore saves compensate records and preserve transcript/history on retry', async t => {
  const f = await fixture(t, { sessions: [recorded('retained')] });
  const before = (await f.op().read('fixture')).session;
  await f.failWrites(); await assert.rejects(f.op().removeSession('fixture', { sessionId: before.id }), diskFailure);
  let state = await f.op().read('fixture'); assert.equal(state.session.id, before.id); assert.equal(state.removedSessions.length, 0);
  await f.repairWrites(); await f.op().removeSession('fixture', { sessionId: before.id });
  const removedAt = (await f.op().read('fixture')).removedSessions[0].removedAt;
  await f.failWrites(); await assert.rejects(f.op().restoreSession('fixture', { sessionId: before.id }), diskFailure);
  state = await f.op().read('fixture'); assert.equal(state.session, null); assert.equal(state.removedSessions[0].removedAt, removedAt);
  await f.repairWrites(); state = await f.op().restoreSession('fixture', { sessionId: before.id });
  assert.equal(state.session.output, before.output); assert.deepEqual(state.session.history, before.history);
  assert.equal((await f.saved()).sessions[0].removedAt, undefined);
});

test('normal 20-session retention excludes removed records; restoring does not evict another record', async t => {
  const normal = Array.from({ length: 20 }, (_, index) => recorded(`normal-${index}`));
  const f = await fixture(t, { sessions: [recorded('removed', { removedAt: '2026-10-01T01:00:00Z' }), ...normal] });
  assert.equal((await f.op().read('fixture')).removedSessions.length, 1, 'startup must not slice archived records away');
  const restored = await f.op().restoreSession('fixture', { sessionId: 'removed' });
  assert.equal(restored.session.id, 'removed'); assert.equal(restored.sessions.length, 21);
  await f.op().removeSession('fixture', { sessionId: 'removed' });
  const created = await f.op().createSession('fixture');
  assert.equal(created.sessions.length, 20); assert.equal(created.removedSessions.length, 1);
  assert.equal(created.sessions.some(item => item.id === 'normal-0'), false, 'existing oldest-normal-session policy remains');
  const saved = await f.saved(); assert.equal(saved.sessions.length, 21); assert.equal(saved.sessions.find(item => item.id === 'removed').output, 'Saved removed\n');
  await f.op().endSession('fixture', { sessionId: created.session.id });
  await f.reopen(); assert.equal((await f.op().read('fixture')).removedSessions[0].id, 'removed');
});

test('failed create admission restores evicted sessions and releases creation guard without spawning', async t => {
  const normal = Array.from({ length: 20 }, (_, index) => recorded(`normal-${index}`));
  const f = await fixture(t, { sessions: normal });
  await f.failWrites(); await assert.rejects(f.op().createSession('fixture'), diskFailure);
  assert.equal(f.children.length, 0); assert.equal(f.service().isActive('fixture'), false); assert.equal(f.service().isBusy('fixture'), false);
  assert.deepEqual((await f.op().read('fixture')).sessions.map(item => item.id), normal.map(item => item.id));
  await f.repairWrites(); const created = await f.op().createSession('fixture'); assert.equal(created.session.status, 'ready');
  await f.op().endSession('fixture', { sessionId: created.session.id });
});

test('failed saved-command edits compensate their records without replaying commands', async t => {
  const original = { id: 'saved', environmentId: 'fixture', name: 'Keep', command: 'echo retained' };
  const f = await fixture(t, { savedCommands: [original] });
  await f.failWrites();
  await assert.rejects(f.op().saveCommand('fixture', { name: 'Not committed', command: 'echo new' }), diskFailure);
  assert.deepEqual((await f.op().read('fixture')).savedCommands, [original]);
  await assert.rejects(f.op().removeCommand('fixture', { id: original.id }), diskFailure);
  assert.deepEqual((await f.op().read('fixture')).savedCommands, [original]);
  await f.repairWrites(); await f.op().removeCommand('fixture', { id: original.id });
  assert.deepEqual((await f.saved()).savedCommands, []); assert.equal(f.children.length, 0);
});

test('async caller inputs and returned transcript/history/commands/capabilities are independent snapshots', async t => {
  const f = await fixture(t, { sessions: [recorded('old')] });
  f.hooks.environment = { entered: deferred(), release: deferred() };
  const body = { command: 'echo original', name: 'Original' }, saving = f.op().saveCommand('fixture', body);
  body.command = 'echo mutated'; body.name = 'Mutated';
  await f.hooks.environment.entered.promise; f.hooks.environment.release.resolve();
  const result = await saving; delete f.hooks.environment;
  assert.equal(result.savedCommands[0].command, 'echo original');
  result.savedCommands[0].command = 'caller'; result.session.history.push('caller'); result.sessions[0].title = 'caller'; result.capabilities.persistentShell = false;
  const next = (await f.call()).data;
  assert.deepEqual(next.session.history, ['echo old']); assert.equal(next.savedCommands[0].command, 'echo original'); assert.equal(next.sessions[0].title, 'old'); assert.equal(next.capabilities.persistentShell, true);
});

test('close drains an admitted read, blocks new operations, and reports final save failure idempotently', async t => {
  const f = await fixture(t, { sessions: [recorded('old')] });
  f.hooks.environment = { entered: deferred(), release: deferred() };
  const reading = f.op().read('fixture'); await f.hooks.environment.entered.promise;
  const closing = f.service().close(); assert.equal(f.service().close(), closing);
  for (const operation of Object.values(f.op())) await assert.rejects(operation('fixture'), errorStatus(503));
  await assert.rejects(f.call(), errorStatus(503));
  await f.failWrites(); f.hooks.environment.release.resolve();
  assert.equal((await reading).session.id, 'old');
  await assert.rejects(closing, error => error instanceof AggregateError && error.errors.some(diskFailure));
  assert.equal(f.service().close(), closing);
  await f.repairWrites();
});

test('close waits for an owned shell close event and persists ended state', async t => {
  const f = await fixture(t), created = await f.op().createSession('fixture'), child = f.children[0];
  child.autoEnd = false;
  let finished = false; const closing = f.service().close(); closing.then(() => { finished = true; });
  await child.exitRequested.promise; assert.equal(finished, false);
  child.end(); await closing; assert.equal(finished, true);
  const saved = (await f.saved()).sessions.find(item => item.id === created.session.id);
  assert.equal(saved.status, 'ended'); assert.equal(saved.endReason, 'server-stopped'); assert.ok(saved.endedAt);
});

test('ending a session blocks command/input and another lifecycle action until the shell finishes', async t => {
  const f = await fixture(t), created = await f.op().createSession('fixture'), child = f.children[0], body = { sessionId: created.session.id };
  child.autoEnd = false;
  const ending = f.op().endSession('fixture', body); await child.exitRequested.promise;
  assert.equal((await f.op().read('fixture')).session.canCommand, false);
  await assert.rejects(f.op().sendCommand('fixture', { ...body, command: 'echo too late' }), errorStatus(409));
  await assert.rejects(f.op().sendInput('fixture', { ...body, text: 'late' }), errorStatus(409));
  await assert.rejects(f.op().interruptSession('fixture', body), errorStatus(409));
  await assert.rejects(f.op().removeSession('fixture', body), errorStatus(409));
  child.end(); const ended = await ending; assert.equal(ended.session.status, 'ended');
  assert.deepEqual(ended.session.history, []); assert.equal(f.children.length, 1);
});

test('interrupt and end cannot overlap into a restarted live shell', { skip: !windows }, async t => {
  const f = await fixture(t), created = await f.op().createSession('fixture'), child = f.children[0], body = { sessionId: created.session.id };
  child.autoPrompt = false; await f.op().sendCommand('fixture', { ...body, command: 'echo waiting' });
  const interrupting = f.op().interruptSession('fixture', body); await child.interruptRequested.promise;
  await assert.rejects(f.op().endSession('fixture', body), errorStatus(409));
  child.prompt(); const ready = await interrupting; assert.equal(ready.session.status, 'ready'); assert.equal(ready.session.canCommand, true);
  const ended = await f.op().endSession('fixture', body); assert.equal(ended.session.status, 'ended'); assert.equal(f.children.length, 1);
});

test('failed shell startup and synchronous input errors do not leave a fake active command', async t => {
  const f = await fixture(t); f.hooks.spawnError = 'Fixture spawn failed';
  await assert.rejects(f.op().createSession('fixture'), errorStatus(503));
  assert.equal(f.service().isActive('fixture'), false); assert.equal((await f.op().read('fixture')).session.status, 'ended');
  delete f.hooks.spawnError; const created = await f.op().createSession('fixture');
  f.hooks.writeError = 'Fixture closed input';
  await assert.rejects(f.op().sendCommand('fixture', { sessionId: created.session.id, command: 'echo never written' }), /closed input/);
  const state = await f.op().read('fixture'); assert.equal(state.session.status, 'ready'); assert.deepEqual(state.session.history, []); assert.equal(f.service().isBusy('fixture'), false);
  delete f.hooks.writeError; await f.op().endSession('fixture', { sessionId: created.session.id });
});

test('failed End input restores the same live shell for retry without reviving a closing child', async t => {
  const f = await fixture(t), created = await f.op().createSession('fixture'), body = { sessionId: created.session.id }, child = f.children[0];
  f.hooks.writeError = 'Fixture rejected exit';
  await assert.rejects(f.op().endSession('fixture', body), /rejected exit/);
  let state = await f.op().read('fixture'); assert.equal(state.session.status, 'ready'); assert.equal(state.session.canEnd, true); assert.equal(state.session.canCommand, true);
  assert.notEqual(state.session.endReason, 'user-ended');
  delete f.hooks.writeError;
  state = await f.op().endSession('fixture', body); assert.equal(state.session.status, 'ended'); assert.equal(state.session.canEnd, false);
  const next = await f.op().createSession('fixture'), closingChild = f.children[1];
  closingChild.stdin.destroyed = true;
  await assert.rejects(f.op().endSession('fixture', { sessionId: next.session.id }), /no longer writable/);
  state = await f.op().read('fixture', { sessionId: next.session.id }); assert.equal(state.session.canCommand, false); assert.equal(state.session.canEnd, false);
  closingChild.end(); assert.equal(child.exitCode, 0);
});

test('asynchronous command admission reserves its environment and session while other environments remain usable', async t => {
  const f = await fixture(t), created = await f.op().createSession('fixture'), child = f.children[0], body = { sessionId: created.session.id };
  child.autoPrompt = false;
  f.hooks.busy = { entered: deferred(), release: deferred(), environmentId: 'fixture' };
  const sending = f.op().sendCommand('fixture', { ...body, command: 'echo admitted once' });
  await f.hooks.busy.entered.promise;
  assert.equal(f.service().isBusy('fixture'), true, 'installation admission must see a pending console command');
  assert.equal(f.service().isBusy('other'), false);
  const pending = await f.op().read('fixture');
  assert.equal(pending.session.status, 'ready'); assert.equal(pending.session.canCommand, false); assert.equal(pending.session.canEnd, false);
  assert.deepEqual(child.writes, []); assert.deepEqual(pending.session.history, []);
  await assert.rejects(f.op().sendCommand('fixture', { ...body, command: 'echo duplicate' }), errorStatus(409));
  await assert.rejects(f.op().endSession('fixture', body), errorStatus(409));
  const other = await f.op().createSession('other'); assert.equal(other.session.status, 'ready');
  f.hooks.busy.release.resolve(); const sent = await sending; delete f.hooks.busy;
  assert.equal(sent.session.status, 'running'); assert.equal(f.service().isBusy('fixture'), true, 'running state must replace the admission reservation');
  assert.deepEqual(sent.session.history, ['echo admitted once']); assert.equal(child.writes.length, 1);
  child.prompt(); assert.equal(f.service().isBusy('fixture'), false);
  await f.op().endSession('fixture', body); await f.op().endSession('other', { sessionId: other.session.id });
});

test('busy and failed asynchronous command checks release their reservation without writing input or history', async t => {
  const f = await fixture(t), created = await f.op().createSession('fixture'), body = { sessionId: created.session.id }, child = f.children[0];
  for (const failure of [{ value: true }, { error: 'Fixture busy lookup failed' }]) {
    f.hooks.busy = { entered: deferred(), release: deferred(), ...failure };
    const sending = f.op().sendCommand('fixture', { ...body, command: 'echo never sent' });
    const rejected = assert.rejects(sending, failure.error ? /busy lookup failed/ : errorStatus(409));
    await f.hooks.busy.entered.promise; assert.equal(f.service().isBusy('fixture'), true);
    f.hooks.busy.release.resolve(); await rejected; delete f.hooks.busy;
    const state = await f.op().read('fixture');
    assert.equal(f.service().isBusy('fixture'), false); assert.equal(state.session.canCommand, true); assert.equal(state.session.canEnd, true);
    assert.deepEqual(state.session.history, []); assert.deepEqual(child.writes, []);
  }
  await f.op().endSession('fixture', body);
});

test('asynchronous creation admission prevents duplicate shells and releases busy or failed checks', async t => {
  const f = await fixture(t);
  for (const failure of [{ value: true }, { error: 'Fixture creation lookup failed' }]) {
    f.hooks.busy = { entered: deferred(), release: deferred(), ...failure };
    const creating = f.op().createSession('fixture');
    const rejected = assert.rejects(creating, failure.error ? /creation lookup failed/ : errorStatus(409));
    await f.hooks.busy.entered.promise;
    assert.equal(f.service().isActive('fixture'), true); assert.equal(f.service().isBusy('fixture'), true);
    await assert.rejects(f.op().createSession('fixture'), errorStatus(409));
    assert.equal(f.children.length, 0);
    f.hooks.busy.release.resolve(); await rejected; delete f.hooks.busy;
    assert.equal(f.service().isActive('fixture'), false); assert.equal(f.service().isBusy('fixture'), false);
    assert.deepEqual((await f.op().read('fixture')).sessions, []);
  }
  const created = await f.op().createSession('fixture'); assert.equal(created.session.status, 'ready');
});

test('close drains a pending command admission and releases it when the busy check rejects', async t => {
  const f = await fixture(t), created = await f.op().createSession('fixture'), child = f.children[0];
  f.hooks.busy = { entered: deferred(), release: deferred(), value: true };
  const sending = f.op().sendCommand('fixture', { sessionId: created.session.id, command: 'echo never sent' });
  const rejected = assert.rejects(sending, errorStatus(409));
  await f.hooks.busy.entered.promise;
  let finished = false; const closing = f.service().close().then(() => { finished = true; });
  await assert.rejects(f.op().sendCommand('fixture', { sessionId: created.session.id, command: 'echo too late' }), errorStatus(503));
  assert.equal(finished, false); assert.equal(f.service().isBusy('fixture'), true); assert.deepEqual(child.writes, []);
  f.hooks.busy.release.resolve(); await rejected; await closing;
  assert.equal(finished, true); assert.equal(f.service().isBusy('fixture'), false); assert.equal(f.service().isActive('fixture'), false);
  const saved = (await f.saved()).sessions[0]; assert.equal(saved.status, 'ended'); assert.deepEqual(saved.history, []);
});

test('close drains a pending creation admission without opening a shell after shutdown', async t => {
  const f = await fixture(t);
  f.hooks.busy = { entered: deferred(), release: deferred() };
  const creating = f.op().createSession('fixture'), rejected = assert.rejects(creating, errorStatus(503));
  await f.hooks.busy.entered.promise;
  let finished = false; const closing = f.service().close().then(() => { finished = true; });
  assert.equal(finished, false); assert.equal(f.service().isBusy('fixture'), true);
  await assert.rejects(f.op().createSession('fixture'), errorStatus(503));
  f.hooks.busy.release.resolve(); await rejected; await closing;
  assert.equal(finished, true); assert.equal(f.service().isActive('fixture'), false); assert.equal(f.service().isBusy('fixture'), false);
  assert.equal(f.children.length, 0); assert.deepEqual((await f.saved()).sessions, []);
});
