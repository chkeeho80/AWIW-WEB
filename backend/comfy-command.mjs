import { spawn } from 'node:child_process';
import { dirname } from 'node:path';

const failure = (statusCode, message, commandResult) => Object.assign(new Error(message), { statusCode, commandResult });
const quote = value => /\s/.test(value) ? JSON.stringify(value) : value;

// Verification consumes these complete, separate streams, never the display log
// (which is intentionally a rolling tail). Overflow is a failed observation.
export function runComfyCommand(job, executable, args, cwd, { append, children, terminate, timeout = 15 * 60_000, capture = false, maxOutputBytes = 5 * 1024 ** 2, acceptedExitCodes = [0] } = {}) {
  if (job.cancelRequested) throw failure(409, 'The action was canceled.');
  append(job, `$ ${[executable, ...args].map(quote).join(' ')}\n`);
  return new Promise((resolveRun, reject) => {
    const child = spawn(executable, args, { cwd, shell: false, detached: process.platform !== 'win32', windowsHide: true, env: { ...process.env, PATH: dirname(executable) + (process.platform === 'win32' ? ';' : ':') + process.env.PATH, PYTHONUNBUFFERED: '1', PYTHONIOENCODING: 'utf-8', PIP_DISABLE_PIP_VERSION_CHECK: '1', GIT_TERMINAL_PROMPT: '0' }, stdio: ['ignore', 'pipe', 'pipe'] });
    job.pid = child.pid; children.set(job.id, child);
    const chunks = { stdout: [], stderr: [] }; let bytes = 0, timedOut = false, overflow = false, spawnError;
    const timer = setTimeout(() => { timedOut = true; void terminate(child); }, timeout);
    // setEncoding preserves multi-byte characters across pipe chunks in logs too.
    for (const name of ['stdout', 'stderr']) {
      child[name]?.setEncoding('utf8');
      child[name]?.on('data', data => {
        append(job, data);
        if (!capture || overflow) return;
        bytes += Buffer.byteLength(data, 'utf8');
        if (bytes > maxOutputBytes) { overflow = true; void terminate(child); return; }
        chunks[name].push(data);
      });
    }
    child.once('error', error => { spawnError = error; });
    child.once('close', (exitCode, signal) => {
      clearTimeout(timer); children.delete(job.id); delete job.pid;
      const result = { exitCode, signal, stdout: chunks.stdout.join(''), stderr: chunks.stderr.join(''), captured: capture, complete: capture && !overflow && !timedOut && !job.cancelRequested && !spawnError && !signal, overflow, timedOut, canceled: Boolean(job.cancelRequested) };
      if (spawnError) reject(failure(500, spawnError.message, result));
      else if (job.cancelRequested) reject(failure(409, 'The action was canceled.', result));
      else if (timedOut) reject(failure(504, 'The command timed out.', result));
      else if (overflow) reject(failure(413, 'The command output exceeded the verification limit.', result));
      else if (signal) reject(failure(409, `The command was terminated by ${signal}.`, result));
      else if (acceptedExitCodes.includes(exitCode)) resolveRun(result);
      else reject(failure(409, `Command exited with code ${exitCode}. Read the recorded output.`, result));
    });
  });
}
