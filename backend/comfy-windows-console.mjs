import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import { fork } from 'node:child_process';
import headless from '@xterm/headless';

// cmd must receive console input, not UTF-8 bytes on redirected stdin. ConPTY
// also emits screen edits, so parse VT before exposing the existing text log API.
export async function spawnWindowsConsole({ executable, cwd, env, limit }) {
  const token = randomUUID(), cols = 160, rows = 30;
  const terminal = new headless.Terminal({ cols, rows, scrollback: 3000, allowProposedApi: true, logLevel: 'off' });
  const child = new EventEmitter();
  child.exitCode = child.signalCode = null;
  const notes = [];
  let pendingPrompts = [], disposed = false;
  terminal.parser.registerOscHandler(633, data => {
    const prefix = `AWIW;${token};`;
    if (!data.startsWith(prefix)) return false;
    pendingPrompts.push(data.slice(prefix.length));
    return true;
  });
  // The shell prints this signal whenever it actually returns to its prompt.
  // Unlike visible sentinels it survives wrapping and is never shown in the log.
  const environment = { ...env, PROMPT: `$E]633;AWIW;${token};$P$E\\$P$G` };
  let process;
  try {
    process = await startPtyHost(executable, {
      name: 'xterm', cols, rows, cwd, env: environment, useConpty: true, useConptyDll: false,
    });
  } catch (error) { terminal.dispose(); throw error; }
  child.pid = process.pid;
  child.stdin = {
    destroyed: false,
    write(text) {
      if (child.exitCode !== null || this.destroyed) throw new Error('This shell is no longer writable.');
      // Enter is CR in a terminal. CRLF would submit a second, empty command.
      process.write(text.replace(/\r\n|\n/g, '\r'));
    },
  };
  child.interrupt = () => process.write('\x03');
  function render() {
    if (disposed) return;
    const buffer = terminal.buffer.active, cursor = buffer.baseY + buffer.cursorY;
    let last = buffer.length - 1;
    // Moving the cursor up does not erase lines below it (progress tables do
    // this routinely). Keep all occupied rows, not just rows above the cursor.
    while (last > cursor && !buffer.getLine(last)?.translateToString(true)) last--;
    const visibleNotes = new Map();
    for (let i = notes.length - 1; i >= 0; i--) {
      const note = notes[i];
      if (note.marker.isDisposed) { notes.splice(i, 1); continue; }
      visibleNotes.set(note.marker.line, [note.text, ...(visibleNotes.get(note.marker.line) || [])]);
    }
    let text = '', truncated = buffer.baseY >= 3000;
    for (let row = 0; row <= last; row++) {
      const line = buffer.getLine(row);
      if (!line) continue;
      if (row && !line.isWrapped) text += '\n';
      text += line.translateToString(true);
      for (const note of visibleNotes.get(row) || []) text += `\n[AWIW] ${note}\n`;
      if (text.length > limit * 2) { text = text.slice(-limit); truncated = true; }
    }
    child.emit('snapshot', text.slice(-limit), truncated || text.length > limit);
  }
  child.notice = text => {
    const marker = terminal.registerMarker(0);
    if (marker) {
      notes.push({ marker, text });
      if (notes.length > 100) notes.shift().marker.dispose();
      render();
    }
  };
  process.onData(data => {
    terminal.write(data, () => {
      render();
      const prompts = pendingPrompts; pendingPrompts = [];
      for (const path of prompts) child.emit('prompt', path);
    });
  });
  // Terminal query responses (e.g. cursor position) go only to this owned PTY.
  terminal.onData(data => { if (child.exitCode === null) process.write(data); });
  process.onExit(({ exitCode, signal }) => {
    child.stdin.destroyed = true;
    // Drain pending VT parsing before closing/persisting the last snapshot.
    terminal.write('', () => {
      render(); child.exitCode = exitCode; child.signalCode = signal || null;
      disposed = true; terminal.dispose(); child.emit('close', exitCode, signal);
    });
  });
  return child;
}

export function startPtyHost(executable, options, forkHost = fork) {
  return new Promise((resolve, reject) => {
    const host = forkHost(new URL('./comfy-windows-pty-host.mjs', import.meta.url), [], {
      windowsHide: true, execArgv: [], stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
    });
    const events = new EventEmitter();
    let started = false, result, closed, stderr = '';
    const pendingData = [];
    const receiveData = text => {
      if (events.listenerCount('data')) events.emit('data', text);
      else pendingData.push(text);
    };
    const timeout = setTimeout(() => { host.send({ type: 'stop' }); reject(new Error('The Windows console did not start in time.')); }, 8000);
    host.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-2000); });
    host.on('error', error => { clearTimeout(timeout); reject(error); });
    host.on('message', message => {
      if (message.type === 'started') {
        started = true; clearTimeout(timeout);
        resolve({ pid: message.pid,
          write: text => { if (!host.connected || result) throw new Error('This shell is no longer writable.'); host.send({ type: 'write', text }); },
          // IPC messages can share a nextTick batch. Preserve the first prompt
          // and a fast exit until the awaiting caller has installed listeners.
          onData: fn => { events.on('data', fn); for (const text of pendingData.splice(0)) fn(text); },
          onExit: fn => { events.on('exit', fn); if (closed) fn(closed); },
        });
      } else if (message.type === 'data') receiveData(message.data);
      else if (message.type === 'exit') result = message;
      else if (message.type === 'failure') { clearTimeout(timeout); reject(new Error(message.message)); }
      else if (message.type === 'input-error') receiveData(`\r\n[AWIW] Input is unavailable: ${message.message}\r\n`);
    });
    host.on('close', (code, signal) => {
      clearTimeout(timeout);
      if (!started) reject(new Error(`Windows console host ended before startup. ${stderr}`.trim()));
      else { closed = result || { exitCode: code, signal }; events.emit('exit', closed); }
    });
    host.send({ type: 'start', executable, options });
  });
}
