import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { startPtyHost } from '../backend/comfy-windows-console.mjs';

function fixture(messages) {
  const host = new EventEmitter(), sent = [];
  host.stderr = new EventEmitter(); host.connected = true;
  host.send = message => {
    sent.push(message);
    if (message.type === 'start') process.nextTick(() => messages(host));
  };
  return { host, sent, open: () => startPtyHost('cmd.exe', { cwd:'fixture' }, () => host) };
}

test('initial PTY data and prompt survive the same IPC batch as startup', async () => {
  const f = fixture(host => {
    host.emit('message', { type:'data', data:'startup text\r\n' });
    host.emit('message', { type:'started', pid:123 });
    host.emit('message', { type:'data', data:'initial prompt> ' });
  });
  const shell = await f.open(), output = [];
  shell.onData(text => output.push(text));
  assert.equal(shell.pid, 123);
  assert.deepEqual(output, ['startup text\r\n', 'initial prompt> ']);
  f.host.emit('message', { type:'data', data:'later output' });
  assert.deepEqual(output, ['startup text\r\n', 'initial prompt> ', 'later output']);
  shell.write('echo check');
  assert.deepEqual(f.sent.at(-1), { type:'write', text:'echo check' });
  f.host.emit('close', 0, null);
});

test('fast PTY exit preserves final data and the actual exit code before subscription', async () => {
  const f = fixture(host => {
    host.emit('message', { type:'started', pid:123 });
    host.emit('message', { type:'data', data:'last line\r\n' });
    host.emit('message', { type:'exit', exitCode:7, signal:0 });
    host.emit('close', 0, null);
  });
  const shell = await f.open(), observed = [];
  shell.onData(text => observed.push({ data:text }));
  shell.onExit(result => observed.push(result));
  assert.deepEqual(observed, [{ data:'last line\r\n' }, { type:'exit', exitCode:7, signal:0 }]);
  assert.throws(() => shell.write('must not run'), /no longer writable/);
});

test('PTY input diagnostics are retained before listeners and exit fallback is delivered once', async () => {
  const f = fixture(host => {
    host.emit('message', { type:'started', pid:123 });
    host.emit('message', { type:'input-error', message:'host closed' });
  });
  const shell = await f.open(), output = [], exits = [];
  shell.onData(text => output.push(text)); shell.onExit(result => exits.push(result));
  assert.match(output.join(''), /Input is unavailable: host closed/);
  f.host.connected = false; f.host.emit('close', 9, 'SIGTERM');
  assert.deepEqual(exits, [{ exitCode:9, signal:'SIGTERM' }]);
  assert.throws(() => shell.write('must not run'), /no longer writable/);
});

test('PTY startup closure reports its diagnostic instead of resolving a live console', async () => {
  const f = fixture(host => {
    host.stderr.emit('data', 'failed to create a console');
    host.emit('close', 1, null);
  });
  await assert.rejects(f.open(), /ended before startup\. failed to create a console/);
});
