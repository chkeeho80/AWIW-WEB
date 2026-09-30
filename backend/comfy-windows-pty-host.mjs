// Each console owns this helper. Exiting it releases ConPTY's native handles
// and worker threads even when node-pty's natural-exit path leaves a worker live.
import { execFile } from 'node:child_process';
import { join } from 'node:path';

let terminal, finishing = false;
const send = (message, done) => { if (process.connected) process.send(message, done); else done?.(); };
async function stopOwnedConsole() {
  if (finishing) return;
  finishing = true;
  if (terminal) await new Promise(resolve => {
    execFile(join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'),
      ['/PID', String(terminal.pid), '/T', '/F'], { windowsHide: true, timeout: 5000 }, () => resolve());
  });
  process.exit(0);
}
process.on('disconnect', () => void stopOwnedConsole());
process.on('message', async message => {
  if (message.type === 'start' && !terminal) {
    try {
      const { default: pty } = await import('node-pty');
      terminal = pty.spawn(message.executable, ['/D', '/Q', '/K', 'chcp 65001 >nul'], message.options);
      terminal.onData(data => send({ type: 'data', data }));
      terminal.onExit(({ exitCode, signal }) => {
        finishing = true;
        send({ type: 'exit', exitCode, signal }, () => process.exit(0));
      });
      send({ type: 'started', pid: terminal.pid });
    } catch (error) {
      finishing = true;
      send({ type: 'failure', message: `Windows console could not start: ${error.message}. Check the node-pty installation.` }, () => process.exit(1));
    }
  } else if (message.type === 'write' && terminal && !finishing) {
    try { terminal.write(message.text); }
    catch (error) { send({ type: 'input-error', message: error.message }); }
  } else if (message.type === 'stop') void stopOwnedConsole();
});
