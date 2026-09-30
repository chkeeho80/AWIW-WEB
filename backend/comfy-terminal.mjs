import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { StringDecoder } from 'node:string_decoder';
import { mkdir, readFile, writeFile, rename, realpath, stat } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawnWindowsConsole } from './comfy-windows-console.mjs';

const exec = promisify(execFile);
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const ACTIVE = new Set(['starting', 'ready', 'running', 'interrupting']);
const OUTPUT_LIMIT = 128 * 1024, HISTORY_LIMIT = 100, SESSION_LIMIT = 20;
const windows = process.platform === 'win32';
const pause = ms => new Promise(resolveWait => setTimeout(resolveWait, ms));
const cleanOutput = text => text.replace(/\x1b\][^\x07]*(?:\x07|\x1b\\)/g, '').replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '');
const queryValue = (query, key) => query?.get ? query.get(key) : query?.[key];

// These are real, long-lived shells. Only explicit user commands enter stdin;
// installation files, metadata, templates and saved commands are never run on read.
export async function createComfyTerminal({ dir, getEnv, log = () => {}, isEnvironmentBusy = () => false }) {
  await mkdir(dir, { recursive: true });
  const statePath = join(dir, 'terminal.json');
  let stored;
  try { stored = JSON.parse(await readFile(statePath, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; stored = {}; }
  const sessions = (stored.sessions || []).slice(-SESSION_LIMIT), savedCommands = (stored.savedCommands || []).slice(-100), processes = new Map(), creating = new Set();
  let closed = false, persistence = Promise.resolve(), persistTimer;
  const persist = () => {
    clearTimeout(persistTimer); persistTimer = undefined;
    const json = JSON.stringify({ sessions, savedCommands });
    persistence = persistence.catch(() => {}).then(async () => { await writeFile(statePath + '.tmp', json, { mode: 0o600 }); await rename(statePath + '.tmp', statePath); });
    return persistence;
  };
  const schedulePersist = () => { if (!persistTimer) { persistTimer = setTimeout(() => { void persist().catch(() => {}); }, 180); persistTimer.unref?.(); } };
  function append(session, text) {
    text = cleanOutput(String(text)); if (!text) return;
    if ((session.output || '').length + text.length > OUTPUT_LIMIT) session.outputTruncated = true;
    session.outputEnd = (session.outputEnd || 0) + text.length;
    session.output = ((session.output || '') + text).slice(-OUTPUT_LIMIT);
    session.outputStart = session.outputEnd - session.output.length;
    session.sequence = (session.sequence || 0) + 1; schedulePersist();
  }
  function notice(session, text) {
    const runtime = processes.get(session.id);
    if (runtime?.child.notice && runtime.child.exitCode === null) runtime.child.notice(text);
    else append(session, `\n[AWIW] ${text}\n`);
  }
  function replaceScreen(session, text, truncated = false) {
    session.outputTruncated = Boolean(session.outputTruncated || truncated || text.length > OUTPUT_LIMIT);
    if (text === session.output) return;
    // Most updates append; VT can also overwrite a progress line or clear the
    // screen. In that case invalidate old polling cursors instead of appending
    // stale/duplicated text in the browser.
    if (text.startsWith(session.output)) return append(session, text.slice(session.output.length));
    session.output = text.slice(-OUTPUT_LIMIT);
    session.outputStart = session.outputEnd + 1;
    session.outputEnd = session.outputStart + session.output.length;
    session.sequence++; schedulePersist();
  }
  for (const session of sessions) {
    session.output = String(session.output || '').slice(-OUTPUT_LIMIT);
    session.outputEnd = Number(session.outputEnd) || session.output.length;
    session.outputStart = session.outputEnd - session.output.length;
    session.outputTruncated ??= session.outputStart > 0;
    session.history = (session.history || []).slice(-HISTORY_LIMIT);
    if (ACTIVE.has(session.status)) { session.status = 'ended'; session.endedAt = new Date().toISOString(); session.endReason = 'server-restarted'; notice(session, 'AWIW restarted. This recorded shell session is no longer running.'); }
  }
  await persist();
  const isActive = environmentId => creating.has(environmentId) || sessions.some(session => session.environmentId === environmentId && ACTIVE.has(session.status));
  const isBusy = environmentId => creating.has(environmentId) || sessions.some(session => session.environmentId === environmentId && ['starting', 'running', 'interrupting'].includes(session.status));
  const capabilities = { persistentShell: true, interactiveInput: true, fullScreenTerminal: false, shell: windows ? 'cmd.exe' : 'sh', interruptMayRestart: windows, transcriptLimit: OUTPUT_LIMIT, historyLimit: HISTORY_LIMIT };
  function publicSession(session, after, full = true) {
    const { output, history, environmentSnapshot, marker, ...summary } = session;
    const live = processes.has(session.id) && ACTIVE.has(session.status);
    Object.assign(summary, { canInput: live && session.status === 'running', canCommand: live && session.status === 'ready', canInterrupt: live && session.status === 'running', canEnd: live });
    if (!full) return summary;
    const cursor = after == null ? NaN : Number(after), delta = Number.isSafeInteger(cursor) && cursor >= session.outputStart && cursor <= session.outputEnd;
    return { ...summary, history, output: delta ? output.slice(cursor - session.outputStart) : output, outputIsDelta: delta, outputStart: delta ? cursor : session.outputStart, retainedFrom: session.outputTruncated ? Math.max(1, session.outputStart) : 0 };
  }
  function snapshot(environmentId, sessionId, after) {
    const visible = sessions.filter(session => session.environmentId === environmentId);
    const selected = sessionId ? visible.find(session => session.id === sessionId) : [...visible].reverse().find(session => ACTIVE.has(session.status)) || visible.at(-1);
    if (sessionId && !selected) throw fail(404, 'Console session not found in this environment.');
    return { sessions: visible.map(session => publicSession(session, undefined, false)), session: selected ? publicSession(selected, after) : null, savedCommands: savedCommands.filter(item => item.environmentId === environmentId), capabilities };
  }
  function selectedSession(environmentId, id) {
    const session = sessions.find(item => item.environmentId === environmentId && item.id === id);
    if (!session) throw fail(404, 'Console session not found in this environment.');
    return session;
  }
  async function validateEnvironment(environment) {
    if (!environment.root || !isAbsolute(environment.root)) throw fail(400, 'Choose a local ComfyUI installation in Launcher first.');
    const root = await realpath(environment.root).catch(() => { throw fail(404, 'The ComfyUI installation folder is unavailable.'); });
    if (!(await stat(join(root, 'main.py')).catch(() => null))?.isFile()) throw fail(400, 'The installation folder does not contain main.py.');
    const python = environment.python || join(root, 'venv', windows ? 'Scripts/python.exe' : 'bin/python');
    if (!isAbsolute(python) || !(await stat(python).catch(() => null))?.isFile()) throw fail(400, 'Choose the ComfyUI Python executable in Launcher first.');
    return { root, python: resolve(python) };
  }
  function writeInput(runtime, text) {
    if (runtime.child.stdin.destroyed || runtime.child.exitCode !== null) throw fail(409, 'This shell is no longer writable.');
    runtime.child.stdin.write(text);
  }
  async function start(session, { cwd = session.root } = {}) {
    const environment = { ...process.env, PATH: dirname(session.python) + (windows ? ';' : ':') + (process.env.PATH || ''), AWIW_PYTHON: session.python, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1', PYTHONUNBUFFERED: '1', TERM: 'dumb' };
    delete environment.PYTHONHOME; delete environment.PYTHONPATH; delete environment.VIRTUAL_ENV;
    const venv = dirname(dirname(session.python));
    if ((await stat(join(venv, 'pyvenv.cfg')).catch(() => null))?.isFile()) environment.VIRTUAL_ENV = venv;
    const marker = `__AWIW_${randomUUID().replaceAll('-', '')}_`, endMarker = '_AWIW_END__';
    environment[windows ? 'PROMPT' : 'PS1'] = marker + (windows ? '$P' : '$(pwd)') + endMarker;
    if (!windows) { environment.PS2 = '> '; delete environment.ENV; delete environment.BASH_ENV; }
    const executable = windows ? join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe') : '/bin/sh';
    let child;
    try {
      child = windows ? await spawnWindowsConsole({ executable, cwd, env: environment, limit: OUTPUT_LIMIT })
        : spawn(executable, ['-i'], { cwd, env: environment, shell: false, detached: true, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (error) {
      session.status = 'ended'; session.endedAt = new Date().toISOString(); session.endReason = 'start-failed'; session.error = error.message;
      notice(session, `Shell could not start: ${error.message}`); await persist(); throw fail(503, error.message);
    }
    const runtime = { child, session, buffers: { stdout: '', stderr: '' }, stopping: false, decoders: { stdout: new StringDecoder('utf8'), stderr: new StringDecoder('utf8') } };
    processes.set(session.id, runtime); session.status = 'starting'; session.cwd = cwd; session.endedAt = null; session.endReason = null;
    function consume(stream, text, flush = false) {
      let buffer = runtime.buffers[stream] + text;
      for (;;) {
        const begin = buffer.indexOf(marker);
        if (begin >= 0) {
          if (begin) append(session, buffer.slice(0, begin));
          const finish = buffer.indexOf(endMarker, begin + marker.length);
          if (finish < 0) { buffer = buffer.slice(begin); if (buffer.length > 8192) { append(session, buffer); buffer = ''; } break; }
          session.cwd = buffer.slice(begin + marker.length, finish).trim() || session.cwd;
          buffer = buffer.slice(finish + endMarker.length);
          if (!runtime.stopping) {
            session.status = 'ready'; session.currentCommand = ''; session.sequence++; schedulePersist();
          }
          continue;
        }
        let keep = 0;
        if (!flush) for (let length = Math.min(marker.length - 1, buffer.length); length > 0; length--) if (marker.startsWith(buffer.slice(-length))) { keep = length; break; }
        append(session, buffer.slice(0, buffer.length - keep)); buffer = keep ? buffer.slice(-keep) : ''; break;
      }
      runtime.buffers[stream] = buffer;
    }
    if (windows) {
      const previousOutput = session.output;
      child.on('snapshot', (text, truncated) => replaceScreen(session, previousOutput + text, truncated));
      child.on('prompt', path => {
        session.cwd = path || session.cwd;
        if (!runtime.stopping) { session.status = 'ready'; session.currentCommand = ''; session.sequence++; schedulePersist(); }
      });
    } else {
      for (const stream of ['stdout', 'stderr']) child[stream].on('data', chunk => consume(stream, runtime.decoders[stream].write(chunk)));
      child.stdin.on('error', error => { if (!runtime.stopping) notice(session, `Input is unavailable: ${error.message}`); });
    }
    child.on('error', error => { notice(session, `Shell could not start: ${error.message}`); session.error = error.message; });
    child.on('close', (code, signal) => {
      if (!windows) for (const stream of ['stdout', 'stderr']) consume(stream, runtime.decoders[stream].end(), true);
      if (processes.get(session.id) === runtime) processes.delete(session.id);
      if (!runtime.restarting) { session.status = 'ended'; session.endedAt = new Date().toISOString(); session.endReason ||= signal ? `signal:${signal}` : `exit:${code}`; session.currentCommand = ''; notice(session, `Shell ended${code == null ? '' : ` (exit ${code})`}.`); }
      schedulePersist();
    });
    for (let attempt = 0; attempt < 100 && session.status === 'starting'; attempt++) await pause(20);
    if (session.status === 'starting') notice(session, 'Waiting for the shell prompt.');
    return runtime;
  }
  async function stopTree(runtime) {
    const child = runtime.child; runtime.stopping = true;
    if (child.exitCode !== null || child.signalCode !== null) return;
    if (runtime.session.status === 'ready') {
      writeInput(runtime, windows ? 'exit\r\n' : 'exit\n');
      for (let attempt = 0; attempt < 100 && child.exitCode === null && child.signalCode === null; attempt++) await pause(20);
      if (child.exitCode !== null || child.signalCode !== null) return;
    }
    if (windows) {
      try { await exec(join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 5000 }); }
      catch (error) { if (child.exitCode === null && child.signalCode === null) throw fail(409, `The owned shell could not be stopped: ${String(error.message).slice(0, 300)}`); }
    } else { try { process.kill(-child.pid, 'SIGTERM'); } catch (error) { if (error.code !== 'ESRCH') throw error; } }
    for (let attempt = 0; attempt < 100 && child.exitCode === null && child.signalCode === null; attempt++) await pause(20);
    if (child.exitCode === null && child.signalCode === null) {
      if (!windows) { try { process.kill(-child.pid, 'SIGKILL'); } catch {} }
      else throw fail(409, 'The owned shell has not stopped yet.');
    }
    for (let attempt = 0; attempt < 50 && child.exitCode === null && child.signalCode === null; attempt++) await pause(20);
    if (child.exitCode === null && child.signalCode === null) throw fail(409, 'The owned shell has not stopped yet.');
  }
  async function interrupt(session) {
    const runtime = processes.get(session.id); if (!runtime || session.status !== 'running') throw fail(409, 'No running console command can be interrupted.');
    session.status = 'interrupting'; notice(session, 'Interrupt requested.');
    if (windows) {
      // A console Ctrl+C reaches both native children and cmd builtins without
      // discarding the shell's cwd, variables or activation state.
      runtime.child.interrupt();
      for (let attempt = 0; attempt < 75 && session.status === 'interrupting'; attempt++) await pause(20);
      if (session.status === 'ready' || session.status === 'ended') return;
      // Terminate only direct children of our still-owned cmd process. Killing a
      // child tree leaves cmd's cwd and environment intact for the next command.
      const powershell = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      let children = [];
      try {
        const { stdout } = await exec(powershell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', `Get-CimInstance Win32_Process -Filter "ParentProcessId=${runtime.child.pid}" | Select-Object -ExpandProperty ProcessId`], { windowsHide: true, timeout: 5000, maxBuffer: 65536 });
        children = stdout.split(/\s+/).filter(value => /^\d+$/.test(value)).map(Number).filter(pid => pid > 0);
      } catch { /* A blocked builtin or unavailable process inspection uses an explicit shell restart. */ }
      if (processes.get(session.id) !== runtime || runtime.child.exitCode !== null) return;
      for (const pid of children) await exec(join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'), ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: 5000 }).catch(() => {});
    } else { try { process.kill(-runtime.child.pid, 'SIGINT'); } catch (error) { if (error.code !== 'ESRCH') throw error; } }
    for (let attempt = 0; attempt < 60 && session.status === 'interrupting'; attempt++) await pause(20);
    if (session.status === 'ready' || session.status === 'ended') return;
    runtime.restarting = true;
    try { await stopTree(runtime); }
    catch (error) { runtime.restarting = false; runtime.stopping = false; session.status = 'running'; throw error; }
    notice(session, 'The shell was restarted to interrupt the blocked command. Its working folder is retained; shell variables and activation changes were reset.');
    session.restartCount = (session.restartCount || 0) + 1;
    await start(session, { cwd: session.cwd });
  }
  async function handle({ method, path, body = {}, query }) {
    const match = path.match(/^\/api\/comfy\/environments\/([^/]+)\/terminal$/); if (!match) return null;
    if (closed) throw fail(503, 'Console service is shutting down.');
    const environmentId = decodeURIComponent(match[1]), environment = await getEnv(environmentId);
    if (method === 'GET') return { data: snapshot(environmentId, queryValue(query, 'sessionId'), queryValue(query, 'after')) };
    if (method !== 'POST') throw fail(405, 'Use GET or POST for this console.');
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw fail(400, 'Provide a console action.');
    let session;
    if (body.action === 'create') {
      if (await isEnvironmentBusy(environmentId)) throw fail(409, 'Wait for the installation action to finish before opening a console.');
      if (isActive(environmentId)) throw fail(409, 'This environment already has a live console session.');
      if (new Set([...creating, ...[...processes.values()].map(runtime => runtime.session.environmentId)]).size >= 4) throw fail(409, 'End another console before opening more sessions.');
      creating.add(environmentId);
      try {
      const { root, python } = await validateEnvironment(environment);
      if (closed) throw fail(503, 'Console service is shutting down.');
      session = { id: randomUUID(), environmentId, title: String(body.title || `Console ${sessions.filter(item => item.environmentId === environmentId).length + 1}`).slice(0, 100), root, python, cwd: root, environmentSnapshot: JSON.stringify([environment.root, environment.python]), status: 'starting', createdAt: new Date().toISOString(), endedAt: null, history: [], output: '', outputStart: 0, outputEnd: 0, sequence: 0, restartCount: 0 };
      while (sessions.length >= SESSION_LIMIT) { const index = sessions.findIndex(item => !ACTIVE.has(item.status)); if (index < 0) break; sessions.splice(index, 1); }
      sessions.push(session); await persist();
      if (closed) { session.status = 'ended'; session.endReason = 'server-stopped'; throw fail(503, 'Console service is shutting down.'); }
      await start(session); log(environmentId, 'console', 'Persistent console opened.');
      } finally { creating.delete(environmentId); }
    } else if (body.action === 'save-command') {
      const command = validateCommand(body.command), name = String(body.name || command).trim().slice(0, 100);
      savedCommands.push({ id: randomUUID(), environmentId, name, command });
      if (savedCommands.length > 100) savedCommands.shift();
    } else if (body.action === 'delete-command') {
      const index = savedCommands.findIndex(item => item.id === body.id && item.environmentId === environmentId);
      if (index < 0) throw fail(404, 'Saved command not found.'); savedCommands.splice(index, 1);
    } else {
      session = selectedSession(environmentId, body.sessionId);
      const runtime = processes.get(session.id);
      if (body.action === 'end') {
        if (!runtime) throw fail(409, 'This console session already ended.');
        session.endReason = 'user-ended'; await stopTree(runtime);
      } else if (body.action === 'interrupt') await interrupt(session);
      else if (body.action === 'command') {
        if (!runtime || session.status !== 'ready') throw fail(409, 'Wait for the command to finish, or send input to the running command.');
        if (await isEnvironmentBusy(environmentId)) throw fail(409, 'Wait for the installation action to finish before running console commands.');
        if (session.status !== 'ready' || processes.get(session.id) !== runtime) throw fail(409, 'Another console action is already running.');
        if (session.environmentSnapshot !== JSON.stringify([environment.root, environment.python])) throw fail(409, 'This environment changed. End the console and open a new session.');
        const command = validateCommand(body.command);
        session.status = 'running'; session.currentCommand = command; session.history.push(command); session.history = session.history.slice(-HISTORY_LIMIT);
        if (!windows) append(session, `\n${session.cwd}> ${command}\n`);
        writeInput(runtime, command + (windows ? '\r' : '\n'));
      } else if (body.action === 'input') {
        if (!runtime || session.status !== 'running') throw fail(409, 'Input is available only while a command is running.');
        if (typeof body.text !== 'string' || body.text.length > 8192 || /\0/.test(body.text)) throw fail(400, 'Input must be text up to 8192 characters without null bytes.');
        writeInput(runtime, body.text + (body.newline === false ? '' : windows ? '\r\n' : '\n'));
        notice(session, 'Input sent.');
      } else throw fail(400, 'Unknown console action.');
    }
    await persist(); return { data: snapshot(environmentId, session?.id || body.sessionId) };
  }
  function validateCommand(command) {
    if (typeof command !== 'string' || !command.trim() || command.length > 8192 || /[\0\r\n]/.test(command)) throw fail(400, 'Enter one non-empty command line, up to 8192 characters.');
    return command;
  }
  async function close() {
    if (closed && !processes.size && !creating.size) return persistence;
    closed = true; clearTimeout(persistTimer);
    for (let attempt = 0; attempt < 150 && creating.size; attempt++) await pause(20);
    await Promise.all([...processes.entries()].map(async ([id, runtime]) => { const session = sessions.find(item => item.id === id); if (session) session.endReason = 'server-stopped'; await stopTree(runtime); }));
    await persist();
  }
  return { handle, close, isActive, isBusy };
}
