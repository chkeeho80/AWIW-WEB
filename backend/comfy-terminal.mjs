import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { StringDecoder } from 'node:string_decoder';
import { mkdir, readFile, realpath, stat } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawnWindowsConsole } from './comfy-windows-console.mjs';
import { createAtomicStateStore } from './atomic-state-store.mjs';
import { createComfyTerminalHttpHandler } from './comfy-terminal-http.mjs';
import { createComfyTerminalMcpOperations } from './comfy-terminal-mcp-operations.mjs';
import { createComfyTerminalMcpHttpHandler } from './comfy-terminal-mcp-http.mjs';
import {beginTerminalCommand,terminalCommandOutput,finishTerminalCommand,restoreTerminalCommands,TERMINAL_COMMAND_LIMIT,TERMINAL_COMMAND_OUTPUT_LIMIT} from './comfy-terminal-command-records.mjs';

const exec = promisify(execFile);
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const ACTIVE = new Set(['starting', 'ready', 'running', 'interrupting']);
const OUTPUT_LIMIT = 128 * 1024, HISTORY_LIMIT = 100, SESSION_LIMIT = 20;
const windows = process.platform === 'win32';
const pause = ms => new Promise(resolveWait => setTimeout(resolveWait, ms));
const cleanOutput = text => text.replace(/\x1b\][^\x07]*(?:\x07|\x1b\\)/g, '').replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '');
const spawnShellProcess = ({ executable, cwd, env, limit }) => windows ? spawnWindowsConsole({ executable, cwd, env, limit })
  : spawn(executable, ['-i'], { cwd, env, shell: false, detached: true, stdio: ['pipe', 'pipe', 'pipe'] });

// These are real, long-lived shells. Only explicit user commands enter stdin;
// installation files, metadata, templates and saved commands are never run on read.
export async function createComfyTerminal({ dir, getEnv, log = () => {}, isEnvironmentBusy = () => false, spawnShell = spawnShellProcess,
  createStateStore = createAtomicStateStore }) {
  await mkdir(dir, { recursive: true });
  const statePath = join(dir, 'terminal.json');
  let stored;
  try { stored = JSON.parse(await readFile(statePath, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; stored = {}; }
  // The limit applies to normal sessions at creation time. Removed sessions
  // remain recoverable, and loading/restoring never silently discards records.
  const sessions = stored.sessions || [], savedCommands = (stored.savedCommands || []).slice(-100), processes = new Map(), creating = new Set();
  const stateStore = createStateStore({ path: statePath, initialState: { sessions, savedCommands } });
  const activeCalls = new Set(), sessionTransitions = new Set(), commandAdmissions = new Set();
  const recordAdmissions = new Map();
  let closed = false, closing, persistTimer, stateChanges = Promise.resolve();
  const persist = () => {
    clearTimeout(persistTimer); persistTimer = undefined;
    return stateStore.save({ sessions, savedCommands });
  };
  const schedulePersist = () => { if (!closed && !persistTimer) { persistTimer = setTimeout(() => { void persist().catch(() => {}); }, 180); persistTimer.unref?.(); } };
  // Serialize reversible record edits. Undo only the changed records/fields,
  // never a full-state snapshot that could erase concurrently arriving output.
  function commitChange(change) {
    const task = stateChanges.catch(() => {}).then(async () => {
      const { value, rollback, guard } = await change();
      try { await persist(); await guard?.(); }
      catch (error) {
        rollback();
        try { await persist(); } catch (saveError) { log(undefined, 'error', `Could not save the restored console records: ${saveError.message}`); }
        throw error;
      }
      return value;
    });
    stateChanges = task;
    void task.catch(() => {});
    return task;
  }
  function append(session, text) {
    text = cleanOutput(String(text)); if (!text) return;
    if ((session.output || '').length + text.length > OUTPUT_LIMIT) session.outputTruncated = true;
    session.outputEnd = (session.outputEnd || 0) + text.length;
    session.output = ((session.output || '') + text).slice(-OUTPUT_LIMIT);
    session.outputStart = session.outputEnd - session.output.length;
    session.sequence = (session.sequence || 0) + 1; schedulePersist();
  }
  function completeCommand(runtime,details={}){
    if(finishTerminalCommand(runtime.commandRecord,details)){runtime.commandRecord=null;runtime.session.sequence++;schedulePersist();}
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
    restoreTerminalCommands(session);
    if (ACTIVE.has(session.status)) { session.status = 'ended'; session.endedAt = new Date().toISOString(); session.endReason = 'server-restarted'; notice(session, 'AWIW restarted. This recorded shell session is no longer running.'); }
  }
  await persist();
  const isActive = environmentId => recordAdmissions.has(environmentId) || creating.has(environmentId) || sessions.some(session => !session.removedAt && session.environmentId === environmentId && ACTIVE.has(session.status));
  const isBusy = environmentId => recordAdmissions.has(environmentId) || creating.has(environmentId) || [...commandAdmissions].some(session => session.environmentId === environmentId)
    || sessions.some(session => !session.removedAt && session.environmentId === environmentId && ['starting', 'running', 'interrupting'].includes(session.status));
  const capabilities = { persistentShell: true, interactiveInput: true, fullScreenTerminal: false, shell: windows ? 'cmd.exe' : 'sh', interruptMayRestart: windows, transcriptLimit: OUTPUT_LIMIT, historyLimit: HISTORY_LIMIT,commandRecords:true,commandRecordLimit:TERMINAL_COMMAND_LIMIT,commandOutputLimit:TERMINAL_COMMAND_OUTPUT_LIMIT };
  function publicSession(session, after, full = true) {
    const { output, history, environmentSnapshot, marker,commands,commandRecordsVersion,legacyOutput,legacyOutputTruncated,commandsDropped,...summary } = session;
    const runtime = processes.get(session.id), live = Boolean(runtime && !runtime.stopping && !sessionTransitions.has(session.id) && !commandAdmissions.has(session) && ACTIVE.has(session.status));
    Object.assign(summary, { canInput: live && session.status === 'running', canCommand: live && session.status === 'ready', canInterrupt: live && session.status === 'running', canEnd: live,
      canRemove: !session.removedAt && session.status === 'ended' && !processes.has(session.id) && !sessionTransitions.has(session.id), canRestore: Boolean(session.removedAt) });
    if (!full) return summary;
    const cursor = after == null ? NaN : Number(after), delta = Number.isSafeInteger(cursor) && cursor >= session.outputStart && cursor <= session.outputEnd;
    return { ...summary, history, output: delta ? output.slice(cursor - session.outputStart) : output, outputIsDelta: delta, outputStart: delta ? cursor : session.outputStart, retainedFrom: session.outputTruncated ? Math.max(1, session.outputStart) : 0,
      commandRecordsVersion:1,commands:commandRecordsVersion===1&&Array.isArray(commands)?commands:[],legacyOutput:commandRecordsVersion===1?String(legacyOutput||''):output,legacyOutputTruncated:Boolean(commandRecordsVersion===1?legacyOutputTruncated:session.outputTruncated),commandsDropped:commandsDropped||0 };
  }
  function snapshot(environmentId, sessionId, after) {
    const visible = sessions.filter(session => session.environmentId === environmentId && !session.removedAt);
    const selected = sessionId ? visible.find(session => session.id === sessionId) : [...visible].reverse().find(session => ACTIVE.has(session.status)) || visible.at(-1);
    if (sessionId && !selected) throw fail(404, 'Console session not found in this environment.');
    return { sessions: visible.map(session => publicSession(session, undefined, false)),
      removedSessions: sessions.filter(session => session.environmentId === environmentId && session.removedAt).map(session => publicSession(session, undefined, false)),
      session: selected ? publicSession(selected, after) : null, savedCommands: savedCommands.filter(item => item.environmentId === environmentId), capabilities };
  }
  function selectedSession(environmentId, id, { includeRemoved = false } = {}) {
    const session = sessions.find(item => item.environmentId === environmentId && item.id === id && (includeRemoved || !item.removedAt));
    if (!session) throw fail(404, 'Console session not found in this environment.');
    return session;
  }
  function changeRecord(kind, environmentId, id) {
    if (kind === 'remove-command') {
      const index = savedCommands.findIndex(item => item.id === id && item.environmentId === environmentId);
      if (index < 0) throw fail(404, 'Saved command not found.');
      const [item] = savedCommands.splice(index, 1);
      return {value:item,rollback() { savedCommands.splice(index,0,item); }};
    }
    const item = selectedSession(environmentId,id,{includeRemoved:kind==='restore-session'});
    if (item.status !== 'ended' || processes.has(item.id) || sessionTransitions.has(item.id)) throw fail(409,'End this console session before changing its record.');
    if (kind === 'remove-session') {
      item.removedAt = new Date().toISOString();
      return {value:item,rollback() {delete item.removedAt;}};
    }
    if (!item.removedAt) throw fail(409,'This console session has not been removed.');
    const removedAt = item.removedAt; delete item.removedAt;
    return {value:item,rollback() {item.removedAt=removedAt;}};
  }
  async function validateEnvironment(environment) {
    if (!environment.root || !isAbsolute(environment.root)) throw fail(400, 'Choose a local ComfyUI installation in Launcher first.');
    const root = await realpath(environment.root).catch(() => { throw fail(404, 'The ComfyUI installation folder is unavailable.'); });
    if (!(await stat(join(root, 'main.py')).catch(() => null))?.isFile()) throw fail(400, 'The installation folder does not contain main.py.');
    const python = environment.python || join(root, 'venv', windows ? 'Scripts/python.exe' : 'bin/python');
    if (!isAbsolute(python) || !(await stat(python).catch(() => null))?.isFile()) throw fail(400, 'Choose the ComfyUI Python executable in Launcher first.');
    return { root, python: resolve(python) };
  }
  function writeInput(runtime, text, { allowStopping = false } = {}) {
    if (!allowStopping && (runtime.stopping || runtime.restarting || sessionTransitions.has(runtime.session.id)) || runtime.child.stdin.destroyed || runtime.child.exitCode !== null) throw fail(409, 'This shell is no longer writable.');
    runtime.child.stdin.write(text);
  }
  async function start(session, { cwd = session.root } = {}) {
    const environment = { ...process.env, PATH: dirname(session.python) + (windows ? ';' : ':') + (process.env.PATH || ''), AWIW_PYTHON: session.python, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1', PYTHONUNBUFFERED: '1', TERM: 'dumb' };
    delete environment.PYTHONHOME; delete environment.PYTHONPATH; delete environment.VIRTUAL_ENV;
    const venv = dirname(dirname(session.python));
    if ((await stat(join(venv, 'pyvenv.cfg')).catch(() => null))?.isFile()) environment.VIRTUAL_ENV = venv;
    const marker = `__AWIW_${randomUUID().replaceAll('-', '')}_`, endMarker = '_AWIW_END__';
    environment[windows ? 'PROMPT' : 'PS1'] = marker + (windows ? '$P' : '$?;$(pwd)') + endMarker;
    if (!windows) { environment.PS2 = '> '; delete environment.ENV; delete environment.BASH_ENV; }
    const executable = windows ? join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'cmd.exe') : '/bin/sh';
    let child;
    try {
      child = await spawnShell({ executable, cwd, env: environment, limit: OUTPUT_LIMIT });
    } catch (error) {
      session.status = 'ended'; session.endedAt = new Date().toISOString(); session.endReason = 'start-failed'; session.error = error.message;
      notice(session, `Shell could not start: ${error.message}`); await persist(); throw fail(503, error.message);
    }
    let finish;
    const done = new Promise(resolveDone => { finish = resolveDone; });
    const runtime = { child, session, done, buffers: { stdout: '', stderr: '' }, stopping: false, decoders: { stdout: new StringDecoder('utf8'), stderr: new StringDecoder('utf8') } };
    processes.set(session.id, runtime); session.status = 'starting'; session.cwd = cwd; session.endedAt = null; session.endReason = null;
    function consume(stream, text, flush = false) {
      let buffer = runtime.buffers[stream] + text;
      for (;;) {
        const begin = buffer.indexOf(marker);
        if (begin >= 0) {
          if (begin){const output=buffer.slice(0,begin);append(session,output);terminalCommandOutput(session,runtime.commandRecord,cleanOutput(output),{append:true});}
          const finish = buffer.indexOf(endMarker, begin + marker.length);
          if (finish < 0) { buffer = buffer.slice(begin); if (buffer.length > 8192) { append(session, buffer); buffer = ''; } break; }
          const receipt=buffer.slice(begin+marker.length,finish).trim(),separator=receipt.indexOf(';'),code=separator>=0?receipt.slice(0,separator):'';
          session.cwd = (separator>=0?receipt.slice(separator+1):receipt)||session.cwd;
          buffer = buffer.slice(finish + endMarker.length);
          if (!runtime.stopping) {
            completeCommand(runtime,{exitCode:/^-?\d+$/.test(code)?Number(code):null});
            session.status = 'ready'; session.currentCommand = ''; session.sequence++; schedulePersist();
          }
          continue;
        }
        let keep = 0;
        if (!flush) for (let length = Math.min(marker.length - 1, buffer.length); length > 0; length--) if (marker.startsWith(buffer.slice(-length))) { keep = length; break; }
        const output=buffer.slice(0,buffer.length-keep);append(session,output);terminalCommandOutput(session,runtime.commandRecord,cleanOutput(output),{append:true});buffer = keep ? buffer.slice(-keep) : ''; break;
      }
      runtime.buffers[stream] = buffer;
    }
    if (windows) {
      const previousOutput = session.output;
      child.on('snapshot', (text, truncated) => replaceScreen(session, previousOutput + text, truncated));
      child.on('command-output',value=>{if(processes.get(session.id)!==runtime||runtime.commandRecord?.id!==value?.id)return;terminalCommandOutput(session,runtime.commandRecord,cleanOutput(String(value.output||'')),{truncated:value.truncated===true});session.sequence++;schedulePersist();});
      child.on('command-complete',value=>{if(processes.get(session.id)!==runtime||runtime.commandRecord?.id!==value?.id)return;if(value.cwd)session.cwd=value.cwd;completeCommand(runtime,{exitCode:value.exitCode,status:session.status==='interrupting'?'interrupted':Number.isSafeInteger(value.exitCode)?undefined:'unknown',reason:value.exitCode==null?'exit-unreported':undefined});if(!runtime.stopping){session.status='ready';session.currentCommand='';session.sequence++;schedulePersist();}});
      child.on('prompt', path => {
        session.cwd = path || session.cwd;
        if (!runtime.stopping) {completeCommand(runtime,{status:session.status==='interrupting'?'interrupted':'unknown',reason:'exit-unreported'}); session.status = 'ready'; session.currentCommand = ''; session.sequence++; schedulePersist(); }
      });
    } else {
      for (const stream of ['stdout', 'stderr']) child[stream].on('data', chunk => consume(stream, runtime.decoders[stream].write(chunk)));
      child.stdin.on('error', error => { if (!runtime.stopping) notice(session, `Input is unavailable: ${error.message}`); });
    }
    child.on('error', error => { notice(session, `Shell could not start: ${error.message}`); session.error = error.message; });
    child.on('close', (code, signal) => {
      if (!windows) for (const stream of ['stdout', 'stderr']) consume(stream, runtime.decoders[stream].end(), true);
      if (processes.get(session.id) === runtime) processes.delete(session.id);
      completeCommand(runtime,{status:runtime.stopping||runtime.restarting?'interrupted':'unknown',reason:runtime.stopping?'session-ended':signal?'signal:'+signal:'shell-exited'});
      if (!runtime.restarting) { session.status = 'ended'; session.endedAt = new Date().toISOString(); session.endReason ||= signal ? `signal:${signal}` : `exit:${code}`; session.currentCommand = ''; notice(session, `Shell ended${code == null ? '' : ` (exit ${code})`}.`); }
      schedulePersist(); finish();
    });
    for (let attempt = 0; attempt < 100 && session.status === 'starting'; attempt++) await pause(20);
    if (session.status === 'starting') notice(session, 'Waiting for the shell prompt.');
    return runtime;
  }
  async function stopTree(runtime) {
    const child = runtime.child; runtime.stopping = true;
    if (child.exitCode !== null || child.signalCode !== null) return;
    if (runtime.session.status === 'ready') {
      writeInput(runtime, windows ? 'exit\r\n' : 'exit\n', { allowStopping: true });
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
  async function stopRuntime(runtime) {
    await stopTree(runtime);
    let timer;
    try {
      await Promise.race([runtime.done, new Promise((_, reject) => { timer = setTimeout(() => reject(fail(409, 'The owned shell has not finished closing yet.')), 5000); })]);
    } finally { clearTimeout(timer); }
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
    try { await stopRuntime(runtime); }
    catch (error) { runtime.restarting = false; runtime.stopping = false; session.status = 'running'; throw error; }
    notice(session, 'The shell was restarted to interrupt the blocked command. Its working folder is retained; shell variables and activation changes were reset.');
    session.restartCount = (session.restartCount || 0) + 1;
    await start(session, { cwd: session.cwd });
  }
  async function action(environmentId, environment, body) {
    let session;
    if (body.action === 'create') {
      if (isActive(environmentId)) throw fail(409, 'This environment already has a live console session.');
      if (new Set([...creating, ...[...processes.values()].map(runtime => runtime.session.environmentId)]).size >= 4) throw fail(409, 'End another console before opening more sessions.');
      // Reserve before the busy check can yield, so installation admission sees
      // this pending shell even when its busy callback is asynchronous.
      creating.add(environmentId);
      try {
      if (await isEnvironmentBusy(environmentId)) throw fail(409, 'Wait for the installation action to finish before opening a console.');
      const { root, python } = await validateEnvironment(environment);
      if (closed) throw fail(503, 'Console service is shutting down.');
      session = { id: randomUUID(), environmentId, title: String(body.title || `Console ${sessions.filter(item => item.environmentId === environmentId).length + 1}`).slice(0, 100), root, python, cwd: root, environmentSnapshot: JSON.stringify([environment.root, environment.python]), status: 'starting', createdAt: new Date().toISOString(), endedAt: null, history: [], output: '', outputStart: 0, outputEnd: 0, sequence: 0, restartCount: 0 };
      await commitChange(() => {
        const evicted = [];
        while (sessions.filter(item => !item.removedAt).length >= SESSION_LIMIT) {
          const index = sessions.findIndex(item => !item.removedAt && !ACTIVE.has(item.status) && !processes.has(item.id));
          if (index < 0) break;
          evicted.push({ index, session: sessions.splice(index, 1)[0] });
        }
        sessions.push(session);
        return { rollback() {
          const index = sessions.indexOf(session); if (index >= 0) sessions.splice(index, 1);
          for (const item of evicted.reverse()) sessions.splice(item.index, 0, item.session);
        } };
      });
      if (closed) { session.status = 'ended'; session.endedAt = new Date().toISOString(); session.endReason = 'server-stopped'; throw fail(503, 'Console service is shutting down.'); }
      await start(session); log(environmentId, 'console', 'Persistent console opened.');
      } finally { creating.delete(environmentId); }
    } else if (body.action === 'save-command') {
      const command = validateCommand(body.command), name = String(body.name || command).trim().slice(0, 100);
      await commitChange(() => {
        const item = { id: randomUUID(), environmentId, name, command }; savedCommands.push(item);
        const evicted = savedCommands.length > 100 ? savedCommands.shift() : null;
        return { rollback() { savedCommands.splice(savedCommands.indexOf(item), 1); if (evicted) savedCommands.unshift(evicted); } };
      });
    } else if (body.action === 'delete-command') {
      await commitChange(() => changeRecord('remove-command',environmentId,body.id));
    } else if (body.action === 'delete-session') {
      await commitChange(() => changeRecord('remove-session',environmentId,body.sessionId));
      return snapshot(environmentId);
    } else if (body.action === 'restore-session') {
      session = await commitChange(() => changeRecord('restore-session',environmentId,body.sessionId));
      return snapshot(environmentId, session.id);
    } else {
      session = selectedSession(environmentId, body.sessionId);
      const runtime = processes.get(session.id);
      if (body.action === 'end') {
        if (!runtime) throw fail(409, 'This console session already ended.');
        const previousReason = session.endReason;
        session.endReason = 'user-ended';
        try { await stopRuntime(runtime); }
        catch (error) {
          if (session.status !== 'ended') session.endReason = previousReason;
          if (processes.get(session.id) === runtime && runtime.child.exitCode === null && runtime.child.signalCode === null && !runtime.child.stdin.destroyed && !runtime.child.killed) runtime.stopping = false;
          throw error;
        }
      } else if (body.action === 'interrupt') await interrupt(session);
      else if (body.action === 'command') {
        if (!runtime || session.status !== 'ready' || sessionTransitions.has(session.id) || commandAdmissions.has(session)) throw fail(409, 'Wait for the command to finish, or send input to the running command.');
        // The environment must remain busy between checking installation work
        // and committing input. The running state protects it after admission.
        commandAdmissions.add(session);
        try {
          if (await isEnvironmentBusy(environmentId)) throw fail(409, 'Wait for the installation action to finish before running console commands.');
          if (session.status !== 'ready' || processes.get(session.id) !== runtime) throw fail(409, 'Another console action is already running.');
          if (session.environmentSnapshot !== JSON.stringify([environment.root, environment.python])) throw fail(409, 'This environment changed. End the console and open a new session.');
          const command = validateCommand(body.command);
          // A closed stdin can throw synchronously. Do not leave a phantom
          // running command/history entry when no input reached the shell.
          const pending=beginTerminalCommand(session,command);runtime.commandRecord=pending.record;
          try{if(windows&&runtime.child.runCommand)runtime.child.runCommand(command,pending.record.id);else writeInput(runtime,command+(windows?'\r':'\n'));}
          catch(error){pending.rollback();runtime.commandRecord=null;throw error;}
          session.status = 'running'; session.currentCommand = command; session.history.push(command); session.history = session.history.slice(-HISTORY_LIMIT);
          if (!windows) append(session, `\n${session.cwd}> ${command}\n`);
        } finally { commandAdmissions.delete(session); }
      } else if (body.action === 'input') {
        if (!runtime || session.status !== 'running') throw fail(409, 'Input is available only while a command is running.');
        if (typeof body.text !== 'string' || body.text.length > 8192 || /\0/.test(body.text)) throw fail(400, 'Input must be text up to 8192 characters without null bytes.');
        writeInput(runtime, body.text + (body.newline === false ? '' : windows ? '\r\n' : '\n'));
        notice(session, 'Input sent.');
      } else throw fail(400, 'Unknown console action.');
    }
    // Pure record edits already persisted transactionally above.
    if (!['save-command', 'delete-command'].includes(body.action)) await persist();
    return snapshot(environmentId, session?.id || body.sessionId);
  }
  function validateCommand(command) {
    if (typeof command !== 'string' || !command.trim() || command.length > 8192 || /[\0\r\n]/.test(command)) throw fail(400, 'Enter one non-empty command line, up to 8192 characters.');
    return command;
  }
  function assertAvailable() { if (closed) throw fail(503, 'Console service is shutting down.'); }
  function environmentOperation(operation) {
    return (environmentId, value = {}) => {
      const call = (async () => {
        assertAvailable();
        if (typeof environmentId !== 'string' || !environmentId) throw fail(400, 'Choose a ComfyUI environment.');
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw fail(400, 'Provide a console action.');
        let body;
        try { body = structuredClone(value); } catch { throw fail(400, 'Provide a console action.'); }
        const environment = structuredClone(await getEnv(environmentId));
        if (!environment) throw fail(404, 'ComfyUI environment not found.');
        return structuredClone(await operation(environmentId, environment, body));
      })();
      activeCalls.add(call);
      void call.finally(() => activeCalls.delete(call)).catch(() => {});
      return call;
    };
  }
  const act = name => environmentOperation((id, environment, body) => action(id, environment, { ...body, action: name }));
  const transition = name => environmentOperation(async (id, environment, body) => {
    const session = selectedSession(id, body.sessionId);
    if (sessionTransitions.has(session.id) || commandAdmissions.has(session)) throw fail(409, 'Another console lifecycle action is already running.');
    sessionTransitions.add(session.id);
    try {
      await action(id, environment, { ...body, action: name });
      sessionTransitions.delete(session.id);
      return snapshot(id, session.id);
    } finally { sessionTransitions.delete(session.id); }
  });
  const operations = Object.freeze({
    read: environmentOperation((id, environment, body) => snapshot(id, body.sessionId, body.after)),
    createSession: act('create'), sendCommand: act('command'), sendInput: act('input'),
    interruptSession: transition('interrupt'), endSession: transition('end'),
    saveCommand: act('save-command'), removeCommand: act('delete-command'),
    removeSession: act('delete-session'), restoreSession: act('restore-session'),
  });
  const uiHandle = createComfyTerminalHttpHandler({ operations, assertAvailable,
    assertEnvironment: environmentOperation(() => undefined) });
  const mcpOperations = createComfyTerminalMcpOperations({sessions,savedCommands,getEnv,environmentOperation,commitChange,changeRecord,
    readRecords(operation) {
      const task = stateChanges.catch(() => {}).then(operation); stateChanges = task;
      void task.catch(() => {}); return task;
    },
    reserveRecords(environmentId) {
      assertAvailable(); recordAdmissions.set(environmentId,(recordAdmissions.get(environmentId)||0)+1);
      return () => {const remaining=recordAdmissions.get(environmentId)-1; if(remaining) recordAdmissions.set(environmentId,remaining); else recordAdmissions.delete(environmentId);};
    },
    permissions(session) {return {canRemove:!session.removedAt&&session.status==='ended'&&!processes.has(session.id)&&!sessionTransitions.has(session.id),
      canRestore:Boolean(session.removedAt)&&session.status==='ended'&&!processes.has(session.id)&&!sessionTransitions.has(session.id)};},
  });
  const mcpHandle = createComfyTerminalMcpHttpHandler({operations:mcpOperations});
  const handle = request => request.path.includes('/terminal/mcp/') ? mcpHandle(request) : uiHandle(request);
  async function shutdown() {
    await Promise.allSettled([...activeCalls]);
    const results = await Promise.allSettled([...processes.values()].map(async runtime => {
      runtime.session.endReason = 'server-stopped'; await stopRuntime(runtime);
    }));
    const errors = results.filter(result => result.status === 'rejected').map(result => result.reason);
    // An owned shell that failed to stop must not hide the state of other exits.
    try { await persist(); await stateStore.flush(); } catch (error) { errors.push(error); }
    if (errors.length) throw new AggregateError(errors, 'Console service could not finish every shutdown operation.');
  }
  function close() {
    if (!closing) { closed = true; clearTimeout(persistTimer); persistTimer = undefined; closing = shutdown(); }
    return closing;
  }
  return { handle, operations, mcpOperations, close, isActive, isBusy };
}
