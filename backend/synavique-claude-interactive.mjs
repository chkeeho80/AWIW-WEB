import { silence } from './ai-quiet.mjs';
import { isObject as object } from './plain-values.mjs';
import { spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { sanitizeActivityText, sanitizeCommandText } from './synavique-activity.mjs';
import { SYNAVIQUE_APP_SERVER, synaviqueAppCallLines } from './synavique-app-permissions.mjs';
import { caseKey } from './file-paths.mjs';

const MAX_OUTPUT = 8 * 1024 * 1024;
const MAX_LINE = 1024 * 1024;
const MAX_APP_OUTPUT = 64 * 1024 * 1024, MAX_APP_LINE = 32 * 1024 * 1024;
const localWriteTools = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Bash', 'PowerShell']);
const fileWriteTools = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
const fail = (code, message) => Object.assign(new Error(message), { name: 'ProviderError', code });
const valueOf = (args, flag) => args.find(value => value.startsWith(flag + '='))?.slice(flag.length + 1)
  ?? (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);

function editRoots(args, cwd) {
  const directories = [cwd];
  for (let index = 0; index < args.length; index++) {
    if (args[index].startsWith('--add-dir=')) directories.push(args[index].slice(10));
    else if (args[index] === '--add-dir') {
      while (index + 1 < args.length && !args[index + 1].startsWith('-')) directories.push(args[++index]);
    }
  }
  return directories.map(directory => {
    const root = fs.realpathSync.native(path.resolve(cwd, directory));
    if (!fs.statSync(root).isDirectory()) throw fail('INVALID_DIRECTORY', 'The configured folder is not a directory.');
    return root;
  });
}

function canonicalTarget(cwd, target) {
  if (typeof target !== 'string' || !target || target.length > 32768 || /[\0\r\n]/.test(target)) return null;
  let existing = path.resolve(cwd, target);
  const suffix = [];
  for (;;) {
    try {
      // A dangling link is an existing object, never an absent ancestor to skip.
      fs.lstatSync(existing);
      return path.join(fs.realpathSync.native(existing), ...suffix);
    } catch (error) {
      if (error.code !== 'ENOENT') return null;
      try { fs.lstatSync(existing); return null; } catch (missing) { if (missing.code !== 'ENOENT') return null; }
      const parent = path.dirname(existing);
      if (parent === existing) return null;
      suffix.unshift(path.basename(existing)); existing = parent;
    }
  }
}

export function isClaudeEditRequestWithinScope(request, roots, cwd) {
  const targets = [];
  if (fileWriteTools.has(request.tool_name)) {
    const target = request.input.file_path ?? request.input.notebook_path;
    if (typeof target !== 'string' || !target) return false;
    targets.push(target);
  }
  if (request.blocked_path != null) targets.push(request.blocked_path);
  return targets.every(target => {
    let resolved = canonicalTarget(cwd, target);
    if (!resolved) return false;
    if (process.platform === 'win32') resolved = resolved.toLowerCase();
    return roots.some(root => {
      const relative = path.relative(caseKey(root), resolved);
      return !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep);
    });
  });
}

function displayRequest(request) {
  const name = sanitizeActivityText(request.tool_name, 160);
  const input = object(request.input) ? request.input : {};
  const entry = `mcp__${SYNAVIQUE_APP_SERVER}__`, ours = request.tool_name.startsWith(entry) && synaviqueAppCallLines(request.tool_name.slice(entry.length), input);
  // The raw name of a connected tool is the title already.
  const details = [name.startsWith('mcp__') ? '' : name, request.description, request.decision_reason, ...(ours || [])];
  if (typeof input.command === 'string') details.push(sanitizeCommandText(input.command, 800));
  if (!ours) for (const key of ['repository_full_name', 'owner', 'repo', 'repository', 'branch', 'branch_name', 'base_ref', 'path', 'file_path', 'url']) {
    if (typeof input[key] === 'string') details.push(key + ': ' + sanitizeActivityText(input[key], 280));
  }
  if (typeof request.blocked_path === 'string') details.push('path: ' + request.blocked_path);
  return { kind: 'permission', toolName: name, title: sanitizeActivityText(request.title || request.display_name || name, 240),
    detail: sanitizeActivityText(details.filter(value => typeof value === 'string' && value).join('\n'), 1600) };
}

function questionsFor(input) {
  if (!Array.isArray(input.questions) || !input.questions.length || input.questions.length > 4) return null;
  const questions = input.questions.map((question, index) => {
    if (!object(question) || typeof question.question !== 'string' || !question.question.trim()
      || !Array.isArray(question.options) || question.options.length < 2 || question.options.length > 4) return null;
    const options = question.options.map(option => object(option) && typeof option.label === 'string' && option.label.trim()
      ? { label: sanitizeActivityText(option.label, 200), description: sanitizeActivityText(option.description || '', 600) } : null);
    if (options.some(option => !option) || new Set(options.map(option => option.label)).size !== options.length) return null;
    return { id: 'q-' + index, question: sanitizeActivityText(question.question, 1600), options, multiSelect: question.multiSelect === true };
  });
  return questions.some(question => !question) ? null : questions;
}

/** Native Claude stream-json control transport. It never changes persisted permissions. */
export function runInteractiveClaude({ spec, args, material, env, cwd, signal, parseLine = () => {}, onInput = () => {},
  onInteraction, terminate = child => child.kill(), timeout = 600000, onAlive, appProfile, localReadOnly = false }) {
  if (appProfile && (appProfile.serverName !== SYNAVIQUE_APP_SERVER
    || !Array.isArray(appProfile.toolNames) || appProfile.toolNames.length !== 7 || new Set(appProfile.toolNames).size !== 7
    || !Array.isArray(appProfile.toolAccess) || appProfile.toolAccess.length !== 7))
    return Promise.reject(fail('APP_MCP_CONFIGURATION', 'Use the current AWIW application connection.'));
  if (signal?.aborted) return Promise.reject(fail('CANCELLED', 'AI request was cancelled.'));
  const maxOutput = appProfile ? MAX_APP_OUTPUT : MAX_OUTPUT, maxLine = appProfile ? MAX_APP_LINE : MAX_LINE;
  let roots;
  try { roots = editRoots(args, cwd); }
  catch { return Promise.reject(fail('INVALID_DIRECTORY', 'The configured project or additional folder is unavailable.')); }
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(spec.executable, [...spec.prefix, ...args], { cwd, env, shell: false, windowsHide: true,
        detached: process.platform !== 'win32', stdio: ['pipe', 'pipe', 'pipe'] });
    } catch { reject(fail('CLI_START_FAILED', 'Could not start the AI CLI.')); return; }
    const initializationId = 'synavique-init-' + randomUUID(), decoder = new StringDecoder('utf8');
    const appStatusId = 'app-mcp-status-' + randomUUID();
    let appStatusAttempts = 0;
    const waiting = new Map(), usedRequests = new Set();
    let stdout = '', stderr = '', pending = '', bytes = 0, stopError = null, settled = false;
    let initialized = false, submitted = false, resultReceived = false, inputEnded = false, closeTimer;
    // AWIW tool actions use native per-call approval even when local project
    // files are read-only. Manual MCP approval must not enable local writes.
    const readOnly = localReadOnly || valueOf(args, '--permission-mode') === 'plan';
    const endInput = () => { if (!inputEnded) { inputEnded = true; child.stdin.end(); } };
    const cancelPending = () => { for (const controller of waiting.values()) controller.abort(); waiting.clear(); };
    const stop = failure => {
      if (settled || stopError) return;
      stopError = failure; cancelPending();
      try { terminate(child); } catch { try { child.kill(); } catch {} }
      closeTimer = setTimeout(() => {
        if (settled) return;
        try { child.kill(); } catch {}
        settled = true; clearTimeout(timer); signal?.removeEventListener('abort', abort);
        reject(stopError);
      }, 3000);
      closeTimer.unref?.();
    };
    const abort = () => stop(fail('CANCELLED', 'AI request was cancelled.'));
    signal?.addEventListener('abort', abort, { once: true });
    // timeout is how long the CLI may send nothing at all: a long answer that keeps streaming is never cut off, and the time
    // a tool call waits for the person's yes does not count (the clock starts again once it is answered).
    let timer;
    const still = () => { clearTimeout(timer); onAlive?.(); if (settled || stopError || waiting.size) return;
      timer = setTimeout(() => stop(fail('TIMEOUT', silence(timeout))), timeout); timer.unref?.(); };
    still();
    const write = value => {
      if (settled || stopError || inputEnded || child.stdin.destroyed) return false;
      try { child.stdin.write(JSON.stringify(value) + '\n'); return true; }
      catch { stop(fail('CLI_PROTOCOL_ERROR', 'Could not answer the AI CLI control request.')); return false; }
    };
    const respond = (id, response) => write({ type: 'control_response', response: { subtype: 'success', request_id: id, response } });
    const deny = (id, message) => respond(id, { behavior: 'deny', message });
    const submit = () => {
      if (submitted || stopError) return;
      submitted = true;
      const images = material.images || [];
      const content = images.length ? [{ type: 'text', text: material.text }, ...images.map(image => ({ type: 'image',
        source: { type: 'base64', media_type: image.mime, data: image.bytes.toString('base64') } }))] : material.text;
      if (write({ type: 'user', message: { role: 'user', content }, parent_tool_use_id: null })) onInput();
    };
    const requestPermission = async data => {
      const id = data.request_id, request = data.request;
      if (typeof id !== 'string' || !id || id.length > 200 || !object(request)) {
        stop(fail('CLI_PROTOCOL_ERROR', 'Invalid AI CLI control request.')); return;
      }
      if (usedRequests.has(id)) { stop(fail('CLI_PROTOCOL_ERROR', 'Duplicate AI CLI control request.')); return; }
      if (usedRequests.size >= 200) { deny(id, 'The tool approval request limit was reached.'); return; }
      usedRequests.add(id);
      if (request.subtype !== 'can_use_tool') {
        write({ type: 'control_response', response: { subtype: 'error', request_id: id, error: 'Unsupported control request.' } }); return;
      }
      if (typeof request.tool_name !== 'string' || !request.tool_name || !object(request.input)) {
        deny(id, 'Invalid tool permission request.'); return;
      }
      if (readOnly && localWriteTools.has(request.tool_name)) {
        deny(id, 'This conversation is read-only. File edits and command execution cannot be approved here.'); return;
      }
      if (!isClaudeEditRequestWithinScope(request, roots, cwd)) {
        deny(id, 'The requested file is outside the configured project and additional folders.'); return;
      }
      if (request.tool_name !== 'AskUserQuestion' && !/^mcp__[A-Za-z0-9_.-]+__[A-Za-z0-9_.-]+$/.test(request.tool_name)) {
        deny(id, 'This local tool cannot be approved here. Check the existing room and native CLI permission rules.'); return;
      }
      if (typeof onInteraction !== 'function') { deny(id, 'No approval handler is available.'); return; }
      const controller = new AbortController(); waiting.set(id, controller); still();
      try {
        const display = displayRequest(request);
        if (request.tool_name === 'AskUserQuestion') {
          const questions = questionsFor(request.input);
          if (!questions) { deny(id, 'This question format is not supported.'); return; }
          display.kind = 'question'; display.questions = questions;
        }
        const decision = await onInteraction(display, { signal: controller.signal });
        if (controller.signal.aborted || stopError || settled || resultReceived || waiting.get(id) !== controller) return;
        if (request.tool_name === 'AskUserQuestion') {
          if (decision?.decision !== 'answer' || !object(decision.answers)) { deny(id, 'The user did not answer this question.'); return; }
          const answers = Object.create(null);
          for (const [index, question] of display.questions.entries()) {
            const answer = decision.answers[question.id];
            if (typeof answer !== 'string' || !answer.trim() || answer.length > 4000) { deny(id, 'The user did not answer every question.'); return; }
            const optionIndex = question.options.findIndex(option => option.label === answer);
            answers[request.input.questions[index].question] = optionIndex < 0 ? answer : request.input.questions[index].options[optionIndex].label;
          }
          respond(id, { behavior: 'allow', updatedInput: { ...request.input, answers } });
        } else if (decision?.decision === 'allow') {
          if (!isClaudeEditRequestWithinScope(request, roots, cwd)) deny(id, 'The requested file scope changed while approval was pending.');
          else respond(id, { behavior: 'allow', updatedInput: request.input });
        }
        else deny(id, 'The user declined this tool call.');
      } catch {
        if (!controller.signal.aborted && !settled && !stopError && !resultReceived) deny(id, 'The approval could not be completed.');
      } finally { if (waiting.get(id) === controller) waiting.delete(id); still(); }
    };
    const consumeLine = line => {
      if (!line.trim() || stopError) return;
      let value;
      try { value = JSON.parse(line); } catch { throw fail('CLI_PROTOCOL_ERROR', 'Invalid AI CLI JSON event.'); }
      if (value.type === 'control_response') {
        if (value.response?.request_id === initializationId) {
          if (value.response.subtype !== 'success') throw fail('CLI_PROTOCOL_ERROR', 'The AI CLI rejected control initialization.');
          if (!initialized) {
            initialized = true;
            if (appProfile) write({ type: 'control_request', request_id: appStatusId, request: { subtype: 'mcp_status' } });
            else submit();
          }
        } else if (appProfile && value.response?.request_id === appStatusId) {
          // A named per-run application server is added beside the user's
          // existing native connections; their presence is not an error.
          const servers = value.response.response?.mcpServers;
          if (value.response.subtype !== 'success' || !Array.isArray(servers) || servers.length > 100)
            throw fail('APP_MCP_CONNECTION_FAILED', 'The native CLI did not confirm the AWIW application connection. No model input was sent.');
          const selected = servers.filter(server => server.name === appProfile.serverName);
          if (selected.length !== 1) throw fail('APP_MCP_CONNECTION_FAILED', 'The run-owned AWIW application connection was not found. No model input was sent.');
          const server = selected[0];
          if (server.status === 'pending' && appStatusAttempts++ < 10) {
            const next = setTimeout(() => write({ type: 'control_request', request_id: appStatusId, request: { subtype: 'mcp_status' } }), 1000); next.unref?.(); return;
          }
          const tools = server.tools;
          if (server.status !== 'connected' || !Array.isArray(tools) || tools.length !== appProfile.toolNames.length
            || new Set(tools.map(tool => tool?.name)).size !== tools.length || tools.some(tool => {
              const expected = appProfile.toolAccess.find(item => item.name === tool?.name)?.readOnly;
              const hints = [tool?.annotations?.readOnlyHint, tool?.annotations?.readOnly].filter(value => value !== undefined);
              // Native Claude omits false readOnly annotations in mcp_status.
              // Exact App action identities may use that false default; reads
              // still need an explicit true, and conflicting hints fail closed.
              return !appProfile.toolNames.includes(tool?.name) || typeof expected !== 'boolean'
                || expected && !hints.length || hints.some(hint => hint !== expected);
            })) throw fail('APP_MCP_CONNECTION_FAILED', 'The native CLI did not confirm the AWIW application gateway tools. No model input was sent.');
          submit();
        }
      } else if (value.type === 'control_request') {
        void requestPermission(value).catch(() => stop(fail('CLI_PROTOCOL_ERROR', 'Could not handle AI CLI control request.')));
      } else if (value.type === 'control_cancel_request') {
        const controller = waiting.get(value.request_id);
        if (controller) { waiting.delete(value.request_id); controller.abort(); still(); }
      } else {
        parseLine(line);
        if (value.type === 'result') { resultReceived = true; cancelPending(); endInput(); }
      }
    };
    const consume = text => {
      pending += text;
      if (pending.length > maxLine && !pending.includes('\n')) { stop(fail('OUTPUT_LIMIT', 'AI CLI output exceeded the allowed size.')); return; }
      let index;
      while (!stopError && (index = pending.indexOf('\n')) !== -1) {
        const line = pending.slice(0, index).replace(/\r$/, ''); pending = pending.slice(index + 1);
        if (line.length > maxLine) { stop(fail('OUTPUT_LIMIT', 'AI CLI output exceeded the allowed size.')); return; }
        try { consumeLine(line); } catch (e) { stop(e?.code ? e : fail('CLI_PROTOCOL_ERROR', 'Could not process an AI CLI event.')); }
      }
    };
    child.stdout.on('data', data => {
      bytes += data.length;
      if (bytes > maxOutput) { stop(fail('OUTPUT_LIMIT', 'AI CLI output exceeded the allowed size.')); return; }
      still(); const text = decoder.write(data); stdout += text; consume(text);
    });
    child.stderr.on('data', data => {
      bytes += data.length;
      if (bytes > maxOutput) { stop(fail('OUTPUT_LIMIT', 'AI CLI output exceeded the allowed size.')); return; }
      still(); stderr += data.toString('utf8');
    });
    child.stdin.on('error', () => {
      if (!resultReceived && !settled && !stopError) stop(fail('CLI_PROTOCOL_ERROR', 'The AI CLI closed its control input early.'));
    });
    child.on('error', () => {
      if (settled) return;
      settled = true; clearTimeout(timer); clearTimeout(closeTimer); signal?.removeEventListener('abort', abort); cancelPending();
      reject(stopError || fail('CLI_START_FAILED', 'Could not start the AI CLI.'));
    });
    child.on('close', code => {
      if (settled) return;
      consume(decoder.end());
      if (pending && !stopError) { try { consumeLine(pending); } catch (e) { stopError = e?.code ? e : fail('CLI_PROTOCOL_ERROR', 'Could not process the final AI CLI event.'); } }
      settled = true; clearTimeout(timer); clearTimeout(closeTimer); signal?.removeEventListener('abort', abort); cancelPending();
      if (stopError) reject(stopError);
      else if (code === 0 && (!initialized || !submitted || !resultReceived)) reject(fail('CLI_PROTOCOL_ERROR', 'The AI CLI exited before completing its control protocol.'));
      else resolve({ code, stdout, stderr });
    });
    if (signal?.aborted) abort();
    else write({ type: 'control_request', request_id: initializationId, request: { subtype: 'initialize', hooks: null } });
  });
}
