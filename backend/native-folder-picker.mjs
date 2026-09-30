import { spawn } from 'node:child_process';
import { realpath, stat } from 'node:fs/promises';
import { dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { StringDecoder } from 'node:string_decoder';

const helperPath = fileURLToPath(new URL('./native-folder-picker.ps1', import.meta.url));
const failure = (statusCode, message, code) => Object.assign(new Error(message), { statusCode, code });
const aborted = () => Object.assign(new Error('Folder selection was cancelled.'), { name: 'AbortError' });

// No user-provided value is placed in a command or script. Paths travel over stdin.
export function runWindowsFolderDialog({ initialPath = '', signal, spawnImpl = spawn } = {}) {
  if (signal?.aborted) return Promise.reject(aborted());
  return new Promise((resolve, reject) => {
    const executable = process.env.SystemRoot
      ? join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
      : 'powershell.exe';
    const child = spawnImpl(executable, ['-NoLogo', '-NoProfile', '-NonInteractive', '-STA', '-ExecutionPolicy', 'Bypass', '-File', helperPath], {
      windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'pipe'],
    });
    const decoder = new StringDecoder('utf8');
    let output = '', bytes = 0, cancelled = false, settled = false, outputError = null;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', cancel);
      if (error) reject(error); else resolve(value);
    };
    const cancel = () => {
      cancelled = true;
      // This process owns only the fixed dialog helper. Never terminate Explorer.
      try { child.kill(); } catch (error) { finish(failure(503, 'The folder selection window could not be closed.', 'PICKER_CLOSE_FAILED')); }
    };
    child.on('error', () => finish(cancelled ? aborted() : failure(503, 'The system folder picker could not be started.', 'PICKER_UNAVAILABLE')));
    child.stdout.on('data', chunk => {
      bytes += chunk.length;
      if (bytes > 128 * 1024) {
        outputError = failure(502, 'The system folder picker returned an invalid response.', 'PICKER_INVALID_RESPONSE');
        try { child.kill(); } catch {}
        return;
      }
      output += decoder.write(chunk);
    });
    // Drain diagnostics without exposing native exception details or local paths.
    child.stderr.on('data', () => {});
    child.stdin.on('error', () => {}); // Early cancellation can close stdin first.
    child.on('close', code => {
      if (cancelled) return finish(aborted());
      if (outputError) return finish(outputError);
      if (code !== 0) return finish(failure(503, 'The system folder picker is unavailable. Use the web folder browser.', 'PICKER_UNAVAILABLE'));
      try {
        const value = JSON.parse(output + decoder.end());
        if (value?.cancelled === true) return finish(null, null);
        if (value?.cancelled === false && typeof value.path === 'string') return finish(null, value.path);
      } catch {}
      finish(failure(502, 'The system folder picker returned an invalid response.', 'PICKER_INVALID_RESPONSE'));
    });
    signal?.addEventListener('abort', cancel, { once: true });
    if (signal?.aborted) cancel();
    else child.stdin.end(JSON.stringify({ initialPath }));
  });
}

export function createNativeFolderPicker({ platform = process.platform, runDialog = runWindowsFolderDialog, timeoutMs = 240_000 } = {}) {
  let active = null, closed = false;

  function validatePath(value) {
    if (typeof value !== 'string' || value.length > 32767 || value.includes('\0') || (value && !isAbsolute(value))) {
      throw failure(400, 'Enter an absolute folder path.', 'INVALID_FOLDER_PATH');
    }
    return value;
  }

  async function initialDirectory(value) {
    // An output directory may not exist yet. Start in its nearest existing parent.
    let candidate = value;
    for (let depth = 0; candidate && depth < 128; depth++) {
      try {
        const canonical = await realpath(candidate);
        if ((await stat(canonical)).isDirectory()) return canonical;
      } catch (error) {
        if (!['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM'].includes(error.code)) throw error;
      }
      const parent = dirname(candidate);
      if (parent === candidate) break;
      candidate = parent;
    }
    return '';
  }

  async function pick({ initialPath = '', signal } = {}) {
    if (closed) throw failure(503, 'The local app is shutting down.', 'PICKER_CLOSED');
    if (platform !== 'win32') return { supported: false, reason: 'unsupported-platform' };
    if (active) throw failure(409, 'A folder selection window is already open.', 'PICKER_BUSY');
    validatePath(initialPath);
    if (signal?.aborted) return { supported: true, cancelled: true };

    const controller = new AbortController();
    const operation = { controller, promise: null };
    active = operation;
    let expired = false;
    const cancel = () => controller.abort();
    signal?.addEventListener('abort', cancel, { once: true });
    if (signal?.aborted) cancel();
    const timer = setTimeout(() => { expired = true; controller.abort(); }, timeoutMs);
    timer.unref?.();
    operation.promise = (async () => {
      try {
        const start = await initialDirectory(initialPath);
        if (controller.signal.aborted) throw aborted();
        const selected = await runDialog({ initialPath: start, signal: controller.signal });
        if (controller.signal.aborted) throw aborted();
        if (selected === null || selected === undefined) return { supported: true, cancelled: true };
        validatePath(selected);
        if (!selected) throw failure(400, 'No folder was selected.', 'INVALID_FOLDER_PATH');
        let path;
        try {
          path = await realpath(selected);
          if (!(await stat(path)).isDirectory()) throw new Error('Not a directory');
        } catch {
          throw failure(400, 'The selected folder could not be found or read.', 'INVALID_FOLDER_PATH');
        }
        if (controller.signal.aborted) throw aborted();
        return { supported: true, cancelled: false, path };
      } catch (error) {
        if (expired) throw failure(408, 'Folder selection timed out. Open the picker again.', 'PICKER_TIMEOUT');
        if (error.name === 'AbortError') return { supported: true, cancelled: true };
        throw error;
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', cancel);
        if (active === operation) active = null;
      }
    })();
    return operation.promise;
  }

  async function close() {
    closed = true;
    const operation = active;
    operation?.controller.abort();
    try { await operation?.promise; } catch {}
  }
  return { pick, close };
}
