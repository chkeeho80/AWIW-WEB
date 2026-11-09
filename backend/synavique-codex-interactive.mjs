import { spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import fs from 'node:fs';
import path from 'node:path';
import { sanitizeActivityText, classifyMcpFailure } from './synavique-activity.mjs';
import { SYNAVIQUE_APP_SERVER, synaviqueCodexAppApprovalTools } from './synavique-app-permissions.mjs';
import {directorCodexApprovalTools} from './director-chat-permissions.mjs';
import { synaviqueMediaResultPreviews } from './synavique-media-previews.mjs';

const MAX_OUTPUT = 8 * 1024 * 1024, MAX_LINE = 1024 * 1024, MAX_TEXT = 2 * 1024 * 1024;
// The bound Director bridge can return 4,000,000-byte native media results.
// Its trusted production runs and the ordinary AWIW App connection need room
// for native image-result echoes and their repetition in turn/completed.items.
// Unconnected ordinary/read-only runs retain their original finite budgets.
const MAX_DIRECTOR_OUTPUT = 64 * 1024 * 1024, MAX_DIRECTOR_LINE = 32 * 1024 * 1024;
const approvalPolicy = { granular: { sandbox_approval: false, rules: false, mcp_elicitations: true, request_permissions: false, skill_approval: false } };
const sensitive = /token|password|passwd|secret|credential|authorization|cookie|api.?key|private.?key/i;
const safeId = value => typeof value === 'string' && value.length > 0 && value.length <= 160 && !['__proto__', 'prototype', 'constructor'].includes(value) && /^[A-Za-z0-9_.:/-]+$/.test(value);
const clean = (value, size = 1000) => sanitizeActivityText(typeof value === 'string' ? value : '', size);
const failure = (code, message) => Object.assign(new Error(message), { code });

function nativeFailure(value, resumed = false) {
  const text = typeof value === 'string' ? value : value?.message || '';
  if (resumed && /(?:thread|session).{0,60}(?:not found|does not exist|missing)|failed to (?:find|load|resume)/is.test(text)) return failure('SESSION_NOT_FOUND', 'The native Codex session is unavailable.');
  if (/usage.?limit|rate.?limit|quota|UsageLimitExceeded/i.test(text + JSON.stringify(value?.codexErrorInfo || ''))) return failure('RATE_LIMITED', 'The subscription usage limit was reached.');
  if (/unauthoriz|not logged|authenticat/i.test(text)) return failure('AUTH_REQUIRED', 'The native Codex subscription login needs attention.');
  return failure('PROVIDER_FAILED', clean(text, 700) || 'The native Codex request failed.');
}

function canonical(file) {
  let current = path.resolve(file), suffix = [];
  for (;;) {
    try { return path.resolve(fs.realpathSync.native(current), ...suffix); }
    catch (error) {
      if (!['ENOENT', 'ENOTDIR'].includes(error.code)) throw error;
      const parent = path.dirname(current);
      if (parent === current) throw error;
      suffix.unshift(path.basename(current)); current = parent;
    }
  }
}

// Codex 0.163 emits tool-call approvals as message-only MCP forms. This
// is not a request to install a tool, log in, or submit arbitrary form data.
function messageOnlyToolApproval(params) {
  const schema = params.requestedSchema, meta = params._meta;
  const empty = schema == null || schema && typeof schema === 'object' && !Array.isArray(schema)
    && schema.type === 'object' && schema.properties && typeof schema.properties === 'object'
    && !Array.isArray(schema.properties) && Object.keys(schema.properties).length === 0
    && (!schema.required || Array.isArray(schema.required) && schema.required.length === 0);
  if (!['form', 'openai/form', 'openaiForm'].includes(params.mode) || !empty
    || !meta || typeof meta !== 'object' || Array.isArray(meta)
    || meta.codex_approval_kind !== 'mcp_tool_call'
    || meta.codex_request_type !== undefined && meta.codex_request_type !== 'approval_request') return null;
  if (meta.tool_name !== undefined && !safeId(meta.tool_name)) return null;
  const details = [clean(params.message, 1200)];
  const fields = new Set(['repository_full_name', 'repository', 'owner', 'repo', 'branch', 'branch_name', 'base_ref', 'path', 'file_path', 'filename']);
  if (Array.isArray(meta.tool_params_display)) for (const param of meta.tool_params_display.slice(0, 15)) {
    if (param && fields.has(param.name) && ['string', 'number', 'boolean'].includes(typeof param.value)) {
      details.push(clean(param.name, 80) + ': ' + clean(String(param.value), 280));
    }
  }
  return { kind: 'permission', title: 'Codex · MCP 도구 승인',
    toolName: clean(meta.tool_name || params.serverName, 160), detail: details.filter(Boolean).join('\n') };
}

export function normalizeSynaviqueCodexItem(item, appProfile) {
  const types = { agentMessage: 'agent_message', commandExecution: 'command_execution', fileChange: 'file_change', mcpToolCall: 'mcp_tool_call', dynamicToolCall: 'dynamic_tool_call', webSearch: 'web_search' };
  const result = { id: item.id, type: types[item.type] || item.type, status: item.status, exit_code: item.exitCode, duration_ms: item.durationMs };
  if (item.type === 'agentMessage') result.text = item.text;
  if (item.type === 'commandExecution') result.command = item.command;
  if (item.type === 'fileChange') result.changes = Array.isArray(item.changes) ? item.changes.map(change => ({ path: change.path })) : [];
  if (['mcpToolCall', 'dynamicToolCall'].includes(item.type)) {
    result.server = item.server; result.tool = item.tool; result.error = Boolean(item.error) || item.success === false;
    if (item.type === 'mcpToolCall' && (result.error || item.status === 'failed' || item.status === 'declined')) {
      result.mcp_failure = item.status === 'declined' ? 'approval-denied' : classifyMcpFailure(item.error);
    }
    if (item.type === 'mcpToolCall' && appProfile && item.server === appProfile.serverName && item.tool === 'awiw_show_media'
      && item.status === 'completed' && !result.error) result.mediaPreviews = synaviqueMediaResultPreviews({ callId: item.id, input: item.arguments, result: item.result });
  }
  if (item.type === 'imageGeneration' && item.status === 'completed' && !item.failure && typeof item.savedPath === 'string'
    && item.savedPath.length <= 4000 && !/[\0\r\n]/.test(item.savedPath)) {
    result.generatedImage = { toolCallId: item.id, savedPath: item.savedPath };
  }
  if (item.type === 'webSearch') { result.query = item.query; result.action = item.action && { query: item.action.query, url: item.action.url }; }
  return result;
}

/** One app-server process and native turn; decisions never persist permission rules. */
export function runInteractiveCodex({ spec, args, env, cwd, signal, parseLine = () => {}, onInput = () => {}, onInteraction,
  terminate = child => { try { child.kill(); } catch {} }, timeout = 600000, sessionId = null, prompt, images = [], settings = {}, readOnly = false, ephemeral = false,
  directorProfile, directorConfig, appProfile, appConfig }) {
  if (ephemeral && sessionId) return Promise.reject(failure('INVALID_SESSION_MODE', 'A disposable Codex turn cannot resume a persistent thread.'));
  if (appProfile && (directorProfile || !appConfig || !ephemeral || sessionId || appProfile.serverName !== SYNAVIQUE_APP_SERVER
    || !Array.isArray(appProfile.toolNames) || appProfile.toolNames.length !== 7 || new Set(appProfile.toolNames).size !== 7
    || !Array.isArray(appProfile.toolAccess) || appProfile.toolAccess.length !== 7))
    return Promise.reject(failure('APP_MCP_CONFIGURATION', 'Use the current AWIW application connection and a temporary native thread.'));
  if (directorProfile && (!directorConfig || !ephemeral || sessionId || !/^[A-Za-z0-9_-]{1,80}$/.test(directorProfile.serverName || '')
    || !Array.isArray(directorProfile.toolNames) || !directorProfile.toolNames.length || new Set(directorProfile.toolNames).size !== directorProfile.toolNames.length))
    return Promise.reject(failure('DIRECTOR_MCP_CONFIGURATION', 'Use the current work connection and a temporary native thread.'));
  if (signal?.aborted) return Promise.reject(failure('CANCELLED', 'AI request was cancelled.'));
  const read = readOnly || settings.permissions?.mode !== 'work';
  const roots = [cwd, ...(read ? [] : settings.permissions?.allowedDirectories || [])].map(canonical);
  const production = directorProfile?.mode === 'production' || Boolean(appProfile);
  const maxOutput = production ? MAX_DIRECTOR_OUTPUT : MAX_OUTPUT, maxLine = production ? MAX_DIRECTOR_LINE : MAX_LINE;
  return new Promise((resolve, reject) => {
    let child, sequence = 0, activitySequence = 0, pendingText = '', outputBytes = 0, settled = false, closing = false;
    let threadId = sessionId, turnId = null, terminalResult = null, terminalError = null, exitTimer;
    let usage = null;
    const rpc = new Map(), requests = new Map(), seenRequests = new Set(), messages = new Map(), mcpItems = new Map(), mediaInputs = new Map(), decoder = new StringDecoder('utf8');
    const timeoutMessage = timeout === 90 * 60 * 1000
      ? 'The Director AI response exceeded its ninety minute wait limit. Previously admitted work is preserved; recover it before retrying.'
      : timeout === 600000 ? 'The AI CLI exceeded the ten minute time limit.' : 'The AI CLI exceeded this response’s time limit.';
    const timer = setTimeout(() => stop(failure('TIMEOUT', timeoutMessage)), timeout);
    timer.unref?.();
    const activity = (label, status = 'declined', id = null) => parseLine(JSON.stringify({ type: 'item.completed', item: { id: id || `synavique:native-${++activitySequence}`, type: 'tool_call', tool: clean(label, 160), status } }));
    const cancelRequests = () => { for (const controller of requests.values()) controller.abort(); requests.clear(); };
    const settle = () => {
      if (settled) return;
      settled = true; clearTimeout(timer); clearTimeout(exitTimer); signal?.removeEventListener('abort', abort);
      cancelRequests();
      for (const pending of rpc.values()) pending.reject(terminalError || failure('CLI_CLOSED', 'The native Codex connection closed.'));
      rpc.clear();
      if (terminalError) reject(terminalError); else if (terminalResult) resolve(terminalResult);
      else reject(failure('PROVIDER_FAILED', 'The native Codex connection ended before turn completion.'));
    };
    const stop = error => {
      if (settled || closing) return;
      terminalError = error; closing = true; cancelRequests();
      if (child) { terminate(child); exitTimer = setTimeout(settle, 2000); exitTimer.unref?.(); } else settle();
    };
    const abort = () => stop(failure('CANCELLED', 'AI request was cancelled.'));
    const send = value => {
      if (settled || closing || !child?.stdin.writable) return false;
      const text = JSON.stringify(value) + '\n';
      if (Buffer.byteLength(text) > 20 * 1024 * 1024) { stop(failure('OUTPUT_LIMIT', 'Native Codex input exceeded the allowed size.')); return false; }
      child.stdin.write(text, error => { if (error && !closing) stop(failure('CLI_PROTOCOL_ERROR', 'Could not send a native Codex response.')); });
      return true;
    };
    const call = (method, params, input = false) => new Promise((accept, decline) => {
      const id = `synavique-${++sequence}`;
      rpc.set(id, { resolve: accept, reject: decline, method });
      if (!send({ jsonrpc: '2.0', id, method, params })) { rpc.delete(id); decline(failure('CLI_CLOSED', 'The native Codex connection closed.')); }
      else if (input) onInput();
    });
    const declineInput = questions => {
      const answers = Object.create(null);
      for (const q of questions || []) if (safeId(q.id)) {
        const option = Array.isArray(q.options) ? q.options.find(option => /^(?:decline|cancel|deny|reject|no)(?:\b|\s|$)/i.test(option.label || '')) : null;
        answers[q.id] = { answers: option ? [option.label] : [] };
      }
      return { answers };
    };
    const ask = async (request, payload) => {
      if (!onInteraction || requests.size >= 8) return { decision: 'deny' };
      const controller = new AbortController(); requests.set(request.id, controller);
      try { return await onInteraction(payload, { signal: controller.signal }); }
      catch { return { decision: 'deny' }; }
      finally { if (requests.get(request.id) === controller) requests.delete(request.id); }
    };
    const answerRequest = async request => {
      const p = request.params || {}, method = request.method;
      if (requests.has(request.id)) { stop(failure('CLI_PROTOCOL_ERROR', 'The native CLI reused a pending request identifier.')); return; }
      // Do not route another native thread's request through this room turn.
      if (p.threadId && p.threadId !== threadId || p.turnId && turnId && p.turnId !== turnId) {
        activity('다른 실행의 네이티브 요청을 거부했습니다.'); send({ id: request.id, error: { code: -32602, message: 'Request does not belong to the current turn.' } }); return;
      }
      let response;
      if (method === 'item/permissions/requestApproval') {
        activity('방 범위를 넓히는 권한 요청은 허용하지 않았습니다.', 'declined', p.itemId);
        response = { permissions: {}, scope: 'turn' };
      } else if (method === 'item/commandExecution/requestApproval' || method === 'item/fileChange/requestApproval') {
        // This bridge handles connector/user-input requests only. Native local
        // sandbox, rules and file elevation decisions stay denied, even in work.
        activity('이 연결은 로컬 명령·파일 권한의 추가 승인을 처리하지 않습니다.', 'declined', p.itemId);
        response = { decision: 'decline' };
      } else if (method === 'tool/requestUserInput' || method === 'item/tool/requestUserInput') {
        const questions = Array.isArray(p.questions) ? p.questions : [];
        const display = [];
        const maps = new Map();
        let supported = questions.length > 0 && questions.length <= 3;
        for (const q of questions) {
          if (!safeId(q.id) || q.isSecret || sensitive.test(q.id)) { supported = false; break; }
          const labels = new Map();
          const options = Array.isArray(q.options) ? q.options.slice(0, 10).map(option => {
            const label = clean(option.label, 200); if (!label || labels.has(label)) supported = false;
            labels.set(label, option.label); return { label, description: clean(option.description, 600) };
          }) : null;
          if (Array.isArray(q.options) && q.options.length > 10) supported = false;
          maps.set(q.id, labels);
          display.push({ id: q.id, header: clean(q.header, 80), question: clean(q.question, 1600), allowFreeText: !options?.length || q.isOther === true, ...(options ? { options } : {}) });
        }
        if (!supported) { activity('지원하지 않거나 민감정보를 요구하는 질문을 거부했습니다.'); response = declineInput(questions); }
        else {
          const toolName = mcpItems.get(p.itemId) || '';
          const result = await ask(request, { kind: 'question', title: 'Codex · 추가 확인', toolName, detail: [toolName ? `도구: ${toolName}` : '', '이번 도구 호출에 필요한 사용자 응답입니다.'].filter(Boolean).join('\n'), questions: display });
          response = declineInput(questions);
          if (result?.decision === 'answer') {
            const answers = Object.create(null); let valid = true;
            for (const q of questions) {
              const selected = result.answers?.[q.id], choices = maps.get(q.id);
              if (typeof selected !== 'string' || selected.length > 4000 || choices.size && !choices.has(selected) && q.isOther !== true) { valid = false; break; }
              answers[q.id] = { answers: [choices.get(selected) ?? selected] };
            }
            if (valid) response = { answers };
          }
        }
      } else if (method === 'mcpServer/elicitation/request') {
        const approval = messageOnlyToolApproval(p);
        if (approval) {
          const result = await ask(request, approval);
          // A one-call approval uses only action and null content. Native
          // session/always persistence metadata is never returned.
          response = { action: result?.decision === 'allow' ? 'accept' : 'decline', content: null };
        } else {
        const schema = p.requestedSchema, fields = schema?.properties && Object.entries(schema.properties);
        const supported = ['form', 'openai/form', 'openaiForm'].includes(p.mode) && schema?.type === 'object' && fields?.length > 0 && fields.length <= 3
          && fields.every(([id, field]) => safeId(id) && !sensitive.test(id) && !sensitive.test(field.format || '') && ['string', 'boolean'].includes(field.type)
            && (!field.enum || Array.isArray(field.enum) && field.enum.length > 0 && field.enum.length <= 10 && field.enum.every(v => typeof v === 'string')) && !field.oneOf && !field.anyOf);
        response = { action: 'decline', content: null };
        if (!supported) activity('지원하지 않는 MCP 입력·인증 요청입니다. 원본 CLI에서 확인하세요.');
        else {
          const questions = fields.map(([id, field]) => ({ id, header: clean(field.title || id, 80), question: clean(field.description || field.title || id, 1000), allowFreeText: field.type === 'string' && !field.enum,
            ...(field.type === 'boolean' || field.enum ? { options: (field.type === 'boolean' ? ['true', 'false'] : field.enum).map(value => ({ label: value, description: '' })) } : {}) }));
          const toolName = clean(p.serverName, 160);
          const result = await ask(request, { kind: 'question', title: 'Codex · MCP 추가 입력', toolName, detail: [toolName ? `서버: ${toolName}` : '', clean(p.message, 1600)].filter(Boolean).join('\n'), questions });
          if (result?.decision === 'answer') {
            const content = Object.create(null); let valid = true;
            for (const [id, field] of fields) {
              const value = result.answers?.[id];
              if (typeof value !== 'string' || value.length > Math.min(field.maxLength ?? 4000, 4000) || value.length < (field.minLength ?? 0)
                || field.enum && !field.enum.includes(value) || field.type === 'boolean' && !['true', 'false'].includes(value)) { valid = false; break; }
              content[id] = field.type === 'boolean' ? value === 'true' : value;
            }
            if (valid) response = { action: 'accept', content };
          }
        }
        }
      } else {
        activity('지원하지 않는 네이티브 요청 · ' + clean(method, 120));
        send({ id: request.id, error: { code: -32601, message: 'SYNAVIQUE does not support this native request.' } }); return;
      }
      // A resolved/cancelled server request must never receive a stale answer.
      if (requests.has(request.id) || resolved.has(request.id) || closing || settled) return;
      send({ id: request.id, result: response });
    };
    const resolved = new Set();
    const handle = value => {
      if (!value || typeof value !== 'object' || closing || settled) return;
      if (Object.hasOwn(value, 'id') && !value.method) {
        const pending = rpc.get(value.id); if (!pending) return;
        rpc.delete(value.id);
        if (value.error) {
          let error = nativeFailure(value.error, pending.method === 'thread/resume');
          // A configuration parser may echo the per-run MCP environment. Keep
          // connection setup failures useful without retaining bridge secrets.
          if (directorProfile && ['thread/start', 'mcpServerStatus/list'].includes(pending.method) && !['AUTH_REQUIRED', 'RATE_LIMITED'].includes(error.code))
            error = failure('DIRECTOR_MCP_CONNECTION_FAILED', 'The native host could not initialize the work MCP connection. No model input was sent.');
          if (appProfile && ['thread/start', 'mcpServerStatus/list'].includes(pending.method) && !['AUTH_REQUIRED', 'RATE_LIMITED'].includes(error.code))
            error = failure('APP_MCP_CONNECTION_FAILED', 'The native host could not initialize the AWIW application connection. No model input was sent.');
          pending.reject(error);
        } else pending.resolve(value.result);
        return;
      }
      if (Object.hasOwn(value, 'id') && value.method) {
        if (seenRequests.has(value.id)) { activity('중복 네이티브 요청을 다시 실행하지 않았습니다.'); return; }
        if (seenRequests.size >= 1000) { stop(failure('OUTPUT_LIMIT', 'Too many native request events.')); return; }
        seenRequests.add(value.id);
        void answerRequest(value).catch(error => stop(failure(error.code || 'CLI_PROTOCOL_ERROR', clean(error.message, 700)))); return;
      }
      const p = value.params || {};
      if (value.method === 'serverRequest/resolved') {
        if (p.threadId && threadId && p.threadId !== threadId) return;
        resolved.add(p.requestId); if (resolved.size > 1000) { stop(failure('OUTPUT_LIMIT', 'Too many native request events.')); return; }
        requests.get(p.requestId)?.abort(); requests.delete(p.requestId); return;
      }
      if (p.threadId && threadId && p.threadId !== threadId) return;
      if (p.turnId && turnId && p.turnId !== turnId) return;
      if (value.method === 'turn/started') { turnId = p.turn?.id || turnId; return; }
      if (value.method === 'item/agentMessage/delta') {
        if (!safeId(p.itemId) || typeof p.delta !== 'string') return;
        const message = messages.get(p.itemId) || { id: p.itemId, text: '', phase: null };
        message.text += p.delta; messages.set(p.itemId, message);
        if (Buffer.byteLength(message.text) > MAX_TEXT) { stop(failure('OUTPUT_LIMIT', 'AI response exceeded the allowed size.')); return; }
        parseLine(JSON.stringify({ type: 'item.updated', item: { id: p.itemId, type: 'agent_message', text: message.text } })); return;
      }
      if (['item/started', 'item/completed'].includes(value.method) && p.item) {
        if (p.item.type === 'mcpToolCall' && safeId(p.item.id)) {
          mcpItems.set(p.item.id, [clean(p.item.server, 100), clean(p.item.tool, 120)].filter(Boolean).join(' / '));
          if (mcpItems.size > 500) mcpItems.delete(mcpItems.keys().next().value);
          if (appProfile && p.item.server === appProfile.serverName && p.item.tool === 'awiw_show_media') {
            if (p.item.arguments !== undefined) mediaInputs.set(p.item.id, p.item.arguments);
            else if (mediaInputs.has(p.item.id)) p.item = { ...p.item, arguments: mediaInputs.get(p.item.id) };
            if (mediaInputs.size > 100) mediaInputs.delete(mediaInputs.keys().next().value);
          }
        }
        if (p.item.type === 'agentMessage') messages.set(p.item.id, p.item);
        parseLine(JSON.stringify({ type: value.method.replace('/', '.'), item: normalizeSynaviqueCodexItem(p.item, appProfile) }));
        if (value.method === 'item/completed') mediaInputs.delete(p.item.id);
        return;
      }
      if (value.method === 'thread/tokenUsage/updated') {
        const v = p.tokenUsage?.last;
        if (v) usage = Object.fromEntries(Object.entries({ input_tokens: v.inputTokens, output_tokens: v.outputTokens, cached_input_tokens: v.cachedInputTokens, reasoning_output_tokens: v.reasoningOutputTokens }).filter(([, x]) => Number.isFinite(x) && x >= 0));
        return;
      }
      if (value.method === 'error') { if (p.willRetry !== true) stop(nativeFailure(p.error)); return; }
      if (value.method === 'turn/completed') {
        const turn = p.turn;
        if (!turn || turn.status !== 'completed') { stop(turn?.status === 'interrupted' ? failure('CANCELLED', 'The native Codex turn was interrupted.') : nativeFailure(turn?.error)); return; }
        for (const item of turn.items || []) if (item.type === 'agentMessage') messages.set(item.id, item);
        for (const item of (turn.items || []).slice(0, 500)) if (['mcpToolCall', 'imageGeneration'].includes(item.type)) {
          const normalized = normalizeSynaviqueCodexItem(item.arguments === undefined && mediaInputs.has(item.id) ? { ...item, arguments: mediaInputs.get(item.id) } : item, appProfile);
          if (normalized.mediaPreviews?.length || normalized.generatedImage) parseLine(JSON.stringify({ type: 'item.completed', item: normalized }));
        }
        const candidates = [...messages.values()], finals = candidates.filter(item => item.phase === 'final_answer');
        const text = (finals.length ? finals : candidates.filter(item => item.phase !== 'commentary')).at(-1)?.text || '';
        if (Buffer.byteLength(text) > MAX_TEXT) { stop(failure('OUTPUT_LIMIT', 'AI response exceeded the allowed size.')); return; }
        parseLine(JSON.stringify({ type: 'turn.completed', usage: usage || {} }));
        terminalResult = { text, sessionId: threadId, usage, permissionDenials: [] }; closing = true; clearTimeout(timer); cancelRequests();
        child.stdin.end();
        exitTimer = setTimeout(() => {
          terminate(child);
          // A restricted host can fail to deliver a close event. Completion
          // must remain bounded even after its ordinary run timer is cleared.
          exitTimer = setTimeout(settle, 1500); exitTimer.unref?.();
        }, 500);
        exitTimer.unref?.();
      }
    };
    const consume = text => {
      pendingText += text;
      if (pendingText.length > maxLine && !pendingText.includes('\n')) { stop(failure('OUTPUT_LIMIT', 'AI CLI output exceeded the allowed size.')); return; }
      let index;
      while ((index = pendingText.indexOf('\n')) !== -1) {
        const line = pendingText.slice(0, index).replace(/\r$/, ''); pendingText = pendingText.slice(index + 1);
        if (line.length > maxLine) { stop(failure('OUTPUT_LIMIT', 'AI CLI output exceeded the allowed size.')); return; }
        if (!line.trim()) continue;
        try { handle(JSON.parse(line)); } catch (error) { stop(error.code ? error : failure('CLI_PROTOCOL_ERROR', 'Could not process a native Codex event.')); }
      }
    };
    try { child = spawn(spec.executable, [...(spec.prefix || []), ...args], { cwd, env, shell: false, windowsHide: true, detached: process.platform !== 'win32', stdio: ['pipe', 'pipe', 'pipe'] }); }
    catch { stop(failure('CLI_START_FAILED', 'Could not start Codex app-server.')); return; }
    signal?.addEventListener('abort', abort, { once: true });
    child.stdout.on('data', data => { outputBytes += data.length; if (outputBytes > maxOutput) stop(failure('OUTPUT_LIMIT', 'AI CLI output exceeded the allowed size.')); else consume(decoder.write(data)); });
    child.stderr.on('data', data => { outputBytes += data.length; if (outputBytes > maxOutput) stop(failure('OUTPUT_LIMIT', 'AI CLI output exceeded the allowed size.')); });
    child.stdin.on('error', () => { if (!closing) stop(failure('CLI_PROTOCOL_ERROR', 'The native Codex input connection closed.')); });
    child.on('error', () => { terminalError ||= failure('CLI_START_FAILED', 'Could not start Codex app-server.'); settle(); });
    child.on('close', () => { if (pendingText.trim() && !closing) { try { handle(JSON.parse(pendingText)); } catch {} } settle(); });
    void (async () => {
      await call('initialize', { clientInfo: { name: 'synavique', title: 'SYNAVIQUE', version: '0.2.0' }, capabilities: { experimentalApi: true } });
      send({ jsonrpc: '2.0', method: 'initialized' });
      const options = { cwd, approvalPolicy, approvalsReviewer: 'user', sandbox: read ? 'read-only' : 'workspace-write', runtimeWorkspaceRoots: roots,
        ...(settings.models?.codex ? { model: settings.models.codex } : {}),
        // This override belongs only to this temporary thread. Native login
        // and persisted MCP settings remain unchanged; no built-ins are removed.
        ...(directorProfile ? { config: { mcp_servers: { [directorProfile.serverName]: { ...directorConfig, enabled: true, required: true,tools:directorCodexApprovalTools(directorProfile,settings) } } } }
          : appProfile ? { config: { mcp_servers: { [appProfile.serverName]: { ...appConfig, enabled: true, required: true,
            tools: synaviqueCodexAppApprovalTools(settings) } } } } : {}) };
      const thread = await call(sessionId ? 'thread/resume' : 'thread/start', { ...options, ...(sessionId ? { threadId: sessionId, excludeTurns: true } : ephemeral ? { ephemeral: true } : {}) });
      if (!safeId(thread?.thread?.id) || sessionId && thread.thread.id !== sessionId) throw failure('CLI_PROTOCOL_ERROR', 'Codex returned an unexpected native thread.');
      // Fail before model input if the native server ignored the disposable
      // session request. Do not silently fall back to a durable thread.
      if (ephemeral && thread.thread.ephemeral !== true) throw failure('EPHEMERAL_SESSION_REQUIRED', 'Codex did not confirm a temporary thread for this automatic reply. Update the CLI before retrying; no model input was sent.');
      threadId = thread.thread.id;
      parseLine(JSON.stringify({ type: 'thread.started', thread_id: threadId }));
      if (directorProfile) {
        // Confirm our bound connection, not a global absence of native tools.
        // MCP's thread-scoped inventory also establishes that the native host
        // discovered the actual server definitions before model input.
        let catalog;
        for (let attempt = 0; attempt < 3; attempt++) {
          const status = await call('mcpServerStatus/list', { threadId, serverName: directorProfile.serverName, detail: 'toolsAndAuthOnly', limit: 100 });
          catalog = status?.data?.find(server => server.name === directorProfile.serverName);
          if (!['starting', 'notStarted'].includes(catalog?.runtimeStatus) || attempt === 2) break;
          await new Promise(resolve => setTimeout(resolve, 100));
        }
        const tools = catalog?.tools && typeof catalog.tools === 'object' && !Array.isArray(catalog.tools) ? Object.values(catalog.tools) : [];
        const expectedAccess = name => directorProfile.mode === 'production' ? directorProfile.toolAccess?.find(tool => tool.name === name)?.readOnly : true;
        const exact = catalog?.runtimeStatus === 'connected' && !catalog.toolsError && tools.length === directorProfile.toolNames.length
          && new Set(tools.map(tool => tool?.name)).size === tools.length && tools.every(tool => {
            const expected = expectedAccess(tool?.name), hints = [tool?.annotations?.readOnlyHint, tool?.annotations?.readOnly].filter(value => value !== undefined);
            return directorProfile.toolNames.includes(tool?.name) && typeof expected === 'boolean' && hints.length > 0 && hints.every(hint => hint === expected);
          });
        if (!exact) throw failure('DIRECTOR_MCP_CONNECTION_FAILED', 'The work MCP connection did not confirm its declared tools. No model input was sent.');
        activity('작품 전용 MCP 연결과 도구 정의를 확인했습니다.', 'completed');
      }
      if (appProfile) {
        // Inspect only our run-owned server. Other native MCP/plugin servers
        // remain enabled and are not mistaken for a connection failure.
        let catalog;
        for (let attempt = 0; attempt < 10; attempt++) {
          const status = await call('mcpServerStatus/list', { threadId, serverName: appProfile.serverName, detail: 'toolsAndAuthOnly', limit: 100 });
          catalog = status?.data?.find(server => server.name === appProfile.serverName);
          if (!['starting', 'notStarted'].includes(catalog?.runtimeStatus) || attempt === 9) break;
          await new Promise(resolve => setTimeout(resolve, 500));
        }
        const tools = catalog?.tools && typeof catalog.tools === 'object' && !Array.isArray(catalog.tools) ? Object.values(catalog.tools) : [];
        const exact = catalog?.runtimeStatus === 'connected' && !catalog.toolsError && tools.length === appProfile.toolNames.length
          && new Set(tools.map(tool => tool?.name)).size === tools.length && tools.every(tool => {
            const expected = appProfile.toolAccess.find(item => item.name === tool?.name)?.readOnly;
            const hints = [tool?.annotations?.readOnlyHint, tool?.annotations?.readOnly].filter(value => value !== undefined);
            return appProfile.toolNames.includes(tool?.name) && typeof expected === 'boolean' && hints.length > 0 && hints.every(hint => hint === expected);
          });
        if (!exact) throw failure('APP_MCP_CONNECTION_FAILED', 'The native host did not confirm the AWIW application gateway tools. No model input was sent.');
        activity('AWIW 앱 MCP 연결과 읽기·실행 도구를 확인했습니다.', 'completed');
      }
      const result = await call('turn/start', { threadId, cwd, input: [{ type: 'text', text: prompt }, ...images.map(image => ({ type: 'localImage', path: typeof image === 'string' ? image : image.path }))],
        approvalPolicy, approvalsReviewer: 'user', runtimeWorkspaceRoots: roots,
        sandboxPolicy: read ? { type: 'readOnly', networkAccess: false } : { type: 'workspaceWrite', writableRoots: roots, networkAccess: false },
        ...(settings.reasoning?.codex ? { effort: settings.reasoning.codex } : {}) }, true);
      turnId = result?.turn?.id || turnId;
    })().catch(error => stop(error.code ? error : nativeFailure(error)));
  });
}
