const KINDS = new Set(['command', 'read', 'glob', 'grep', 'web', 'mcp', 'file-change', 'tool', 'status']);
const STATUSES = new Set(['running', 'complete', 'error', 'cancelled', 'info']);
const LABELS = { command: '명령 실행', read: '파일 읽기', glob: '파일 찾기', grep: '내용 검색', web: '웹 조회', mcp: 'MCP 도구', 'file-change': '파일 변경', tool: '도구 실행', status: '실행 상태' };
const secretKey = '[A-Za-z0-9_.-]*(?:api[_-]?key|access[_-]?token|refresh[_-]?token|id[_-]?token|token|password|passwd|pwd|secret|cookie|authorization|credential|private[_-]?key)[A-Za-z0-9_.-]*';
// Values may contain shell escapes, PowerShell doubled/backtick quotes, or
// literal newlines. Keep those pieces together so no suffix survives redaction.
const valuePattern = String.raw`(?:"(?:\\[\s\S]|\x60[\s\S]|""|[^"\\\x60])*(?:"|$)|'(?:''|\\[\s\S]|[^'\\])*(?:'|$)|\\\r?\n[ \t]*|\x60\r?\n[ \t]*|\^\r?\n[ \t]*|\\[\s\S]|\x60[\s\S]|[^\s,;}&|"'\\\x60])+`;
const pairPattern = new RegExp(`((?:["']?)(?:${secretKey})(?:["']?)\\s*[:=]\\s*)${valuePattern}`, 'gi');
const optionPattern = new RegExp(`((?:--?)(?:${secretKey})(?:=|\\s+))${valuePattern}`, 'gi');
const escapedPairPattern = new RegExp(String.raw`((?:\\+["'])?(?:${secretKey})(?:\\+["'])?\s*[:=]\s*)\\+["'][\s\S]*?(?:\\+["']|$)`, 'gi');
const escapedOptionPattern = new RegExp(String.raw`((?:--?)(?:${secretKey})(?:=|\s+))\\+["'][\s\S]*?(?:\\+["']|$)`, 'gi');
const setxPattern = new RegExp(String.raw`(\bsetx(?:\.exe)?\s+(?:\/[A-Za-z]+\s+)*["']?(?:${secretKey})["']?\s+)${valuePattern}`, 'gi');
const setEnvPattern = new RegExp(String.raw`(\b(?:Set-Item|Set-Content|New-Item)\s+(?:-Path\s+)?["']?Env:(?:${secretKey})["']?\s+(?:-Value\s+)?)${valuePattern}`, 'gi');
const sensitiveQuery = /(?:token|password|passwd|pwd|secret|credential|cookie|authorization|api[-_]?key|signature)|^(?:key|auth|code|sig)$/i;
const sensitiveKey = new RegExp(`^(?:${secretKey})$`, 'i');
const urlPattern = /\b[a-z][a-z0-9+.-]{1,30}(?::\/\/|%3a%2f%2f)[^\s<>"']+/gi;

function sanitizeUrls(text, depth = 0) {
  // Match a complete outer URL before any encoded inner URL, preserving the
  // parent's query separators and unrelated parameters.
  return text.replace(urlPattern, raw => {
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) return sanitizeUrl(raw, depth);
    try {
      const decoded = decodeURIComponent(raw);
      if (depth >= 2) return '[redacted]';
      const safe = sanitizeUrl(decoded, depth + 1);
      return safe === decoded ? raw : encodeURIComponent(safe).replace(/%5Bredacted%5D/gi, '[redacted]');
    } catch { return raw; }
  });
}

function sanitizeUrl(raw, depth = 0) {
  // Even a malformed URL must not retain its credential authority when URL()
  // rejects it (for example an unfinished hostname or an invalid port).
  const safeRaw = raw.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/?#]*@/i, '$1[redacted]@');
  try {
    const url = new URL(safeRaw);
    if (url.username || url.password) { url.username = '[redacted]'; url.password = ''; }
    const sanitizeParams = params => {
      for (const key of [...params.keys()]) {
        if (sensitiveQuery.test(key)) params.set(key, '[redacted]');
        else {
          // URLSearchParams decodes this value exactly once. Only URL-shaped
          // values recurse; ordinary query text is never globally unescaped.
          const values = params.getAll(key);
          const safe = values.map(value => depth < 2 ? sanitizeUrls(value, depth + 1)
            : /[a-z][a-z0-9+.-]*(?::\/\/|%3a%2f%2f)/i.test(value) ? '[redacted]' : value);
          if (safe.some((value, index) => value !== values[index])) {
            params.delete(key); for (const value of safe) params.append(key, value);
          }
        }
      }
    };
    sanitizeParams(url.searchParams);
    if (url.hash.includes('=')) {
      const fragment = new URLSearchParams(url.hash.slice(1));
      const before = fragment.toString(); sanitizeParams(fragment);
      if (fragment.toString() !== before) url.hash = fragment.toString();
    }
    return url.toString().replace(/%5Bredacted%5D/gi, '[redacted]');
  } catch { return safeRaw; }
}

function normalizeEscapedSecretKeys(text) {
  // Decode Unicode escapes only inside a key followed by ':'/'='. Leave
  // unrelated escaped strings and ordinary command/search text untouched.
  return text.replace(/(["']?)([A-Za-z0-9_.-]*(?:\\+u[0-9a-f]{4}[A-Za-z0-9_.-]*)+)((?:\\*["'])?\s*[:=])/gi, (raw, before, key, after) => {
    const decoded = key.replace(/\\+u([0-9a-f]{4})/gi, (_, code) => String.fromCharCode(parseInt(code, 16)));
    return sensitiveKey.test(decoded) ? before + decoded + after : raw;
  });
}

/** Sanitize display text only. Tool stdout/stderr/results must never enter it. */
export function sanitizeActivityText(value, max = 1600) {
  if (typeof value !== 'string') return '';
  const limit = Number.isInteger(max) ? Math.max(0, Math.min(1600, max)) : 1600;
  let text = value.slice(0, 64000)
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/-----BEGIN [^-]*(?:PRIVATE KEY|CREDENTIAL)[^-]*-----[\s\S]*?(?:-----END [^-]+-----|$)/gi, '[redacted]');
  text = normalizeEscapedSecretKeys(sanitizeUrls(text))
    .replace(escapedPairPattern, '$1[redacted]')
    .replace(escapedOptionPattern, '$1[redacted]')
    .replace(/(\bcurl(?:\.exe)?\b[^\r\n]{0,1200}?\s(?:-u|--user)(?:=|\s+))(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s]+)/gi, '$1[redacted]')
    // Consume the whole unquoted header, not just the word "Bearer" or the
    // first cookie, so credentials cannot survive as a trailing word.
    .replace(/(\b(?:proxy-authorization|authorization|set-cookie|cookie)\s*[:=]\s*)(?:"[^"\r\n]*(?:"|$)|'[^'\r\n]*(?:'|$)|[^\r\n"']*)/gi, '$1[redacted]')
    .replace(pairPattern, '$1[redacted]')
    .replace(optionPattern, '$1[redacted]')
    .replace(setxPattern, '$1[redacted]')
    .replace(setEnvPattern, '$1[redacted]')
    .replace(/\b(?:Bearer|Basic)\s+[A-Za-z0-9_+/=.-]+/gi, '[redacted]')
    .replace(/\b(?:sk-(?:proj-|ant-)?[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9_]{12,}|github_pat_[A-Za-z0-9_]{12,}|xox[baprs]-[A-Za-z0-9-]{12,}|AKIA[A-Z0-9]{16})\b/g, '[redacted]')
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[redacted]')
    .trim();
  if (text.length > limit) text = limit > 1 ? text.slice(0, limit - 1) + '…' : text.slice(0, limit);
  return text;
}

const commandAssignmentPattern = new RegExp(String.raw`((?:^|[\s;&|])(?:\$env:)?[A-Za-z_][A-Za-z0-9_]*\s*=\s*)${valuePattern}`, 'gi');
const commandSetxPattern = new RegExp(String.raw`(\bsetx(?:\.exe)?\s+(?:\/[A-Za-z]+\s+)*["']?[A-Za-z_][A-Za-z0-9_]*["']?\s+)${valuePattern}`, 'gi');
const commandSetEnvPattern = new RegExp(String.raw`(\b(?:Set-Item|Set-Content|New-Item)\s+(?:-(?:Literal)?Path\s+)?["']?Env:[A-Za-z_][A-Za-z0-9_]*["']?\s+(?:-Value\s+)?)${valuePattern}`, 'gi');
const commandBracedEnvPattern = new RegExp(String.raw`(\$\{env:[A-Za-z_][A-Za-z0-9_]*\}\s*=\s*)${valuePattern}`, 'gi');

/** Command display is deliberately narrower than generic search/path text. */
export function sanitizeCommandText(value, max = 800) {
  if (typeof value !== 'string') return '';
  const text = value.slice(0, 64000).replace(/(\bset(?:\.exe)?\s+"[A-Za-z_][A-Za-z0-9_]*=)[^"\r\n]*("|$)/gi, '$1[redacted]$2')
    .replace(commandAssignmentPattern, '$1[redacted]').replace(commandBracedEnvPattern, '$1[redacted]')
    .replace(commandSetxPattern, '$1[redacted]').replace(commandSetEnvPattern, '$1[redacted]');
  return sanitizeActivityText(text, max);
}

function fallbackId(value) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index++) hash = Math.imul(hash ^ value.charCodeAt(index), 16777619);
  return `activity-${(hash >>> 0).toString(16)}`;
}

/** Only this small schema may cross the provider/service/storage boundary. */
export function normalizeActivity(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const kind = KINDS.has(value.kind) ? value.kind : 'tool';
  const status = STATUSES.has(value.status) ? value.status : kind === 'status' ? 'info' : 'running';
  const label = sanitizeActivityText(value.label, 120) || LABELS[kind];
  const detail = kind === 'command' ? sanitizeCommandText(value.detail, 1600) : sanitizeActivityText(value.detail);
  const id = typeof value.id === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,199}$/.test(value.id)
    ? value.id : fallbackId(`${kind}\n${label}\n${detail}`);
  const result = { id, kind, label, detail, status };
  if (typeof value.durationMs === 'number' && Number.isFinite(value.durationMs) && value.durationMs >= 0 && value.durationMs <= 7 * 86400000) result.durationMs = value.durationMs;
  return result;
}

function scalar(value) { return typeof value === 'string' ? value : ''; }
function field(input, ...keys) {
  if (!input || typeof input !== 'object') return '';
  for (const key of keys) if (typeof input[key] === 'string') return input[key];
  return '';
}
function nameOf(value) { return typeof value === 'string' && /^[A-Za-z][A-Za-z0-9_:./-]{0,159}$/.test(value) ? value : 'Tool'; }
function durationOf(value) {
  if (!value || typeof value !== 'object') return undefined;
  for (const key of ['durationMs', 'duration_ms', 'elapsed_ms']) if (typeof value[key] === 'number' && Number.isFinite(value[key]) && value[key] >= 0) return value[key];
  if (typeof value.wall_time_seconds === 'number' && Number.isFinite(value.wall_time_seconds) && value.wall_time_seconds >= 0) return value.wall_time_seconds * 1000;
  return undefined;
}

function toolDescription(name, input) {
  const lower = name.toLowerCase();
  if (lower === 'toolsearch') return { kind: 'tool', label: '연결 도구 검색', detail: field(input, 'query') };
  if (lower === 'waitformcpservers') return { kind: 'status', label: 'MCP 연결 대기', detail: '' };
  if (lower.startsWith('mcp__')) return { kind: 'mcp', label: 'MCP 도구', detail: name };
  if (['bash', 'powershell', 'shell', 'command', 'exec_command'].includes(lower)) {
    const command = sanitizeCommandText(field(input, 'command'), 800);
    return { kind: 'command', label: '명령 요청', detail: command, command };
  }
  if (['read', 'read_file', 'view_image'].includes(lower)) return { kind: 'read', label: LABELS.read, detail: field(input, 'file_path', 'path') };
  if (lower === 'glob') return { kind: 'glob', label: LABELS.glob, detail: [field(input, 'pattern'), field(input, 'path')].filter(Boolean).join('\n') };
  if (lower === 'grep') return { kind: 'grep', label: LABELS.grep, detail: [field(input, 'pattern', 'query'), field(input, 'path')].filter(Boolean).join('\n') };
  if (['websearch', 'web_search'].includes(lower)) return { kind: 'web', label: '웹 검색', detail: field(input, 'query') };
  if (['webfetch', 'web_fetch'].includes(lower)) return { kind: 'web', label: LABELS.web, detail: field(input, 'url') };
  if (['edit', 'write', 'notebookedit', 'apply_patch'].includes(lower)) return { kind: 'file-change', label: LABELS['file-change'], detail: field(input, 'file_path', 'path', 'notebook_path') };
  return { kind: 'tool', label: name, detail: '' };
}

function nativeErrorText(raw) {
  if (typeof raw?.content === 'string') return raw.content.slice(0, 1600);
  if (Array.isArray(raw?.content)) return raw.content.filter(part => part?.type === 'text' && typeof part.text === 'string').slice(0, 3).map(part => part.text.slice(0, 600)).join('\n').slice(0, 1600);
  return '';
}

// Classify only reported MCP failures, never successful tool output. Return a
// fixed category so result bodies, URLs and credentials cannot enter activity.
export function classifyMcpFailure(value) {
  const parts = [];
  if (typeof value === 'string') parts.push(value.slice(0, 1600));
  else if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const key of ['message', 'error']) if (typeof value[key] === 'string') parts.push(value[key].slice(0, 1600));
    for (const key of ['status', 'statusCode', 'status_code', 'code']) if (value[key] === 401 || value[key] === 403) parts.push('HTTP ' + value[key]);
  }
  const text = parts.join('\n').slice(0, 3200);
  if (/^(?:user rejected MCP tool call|MCP tool call requires approval, but approval policy is never)[.!]?$/i.test(text.trim())) return 'approval-denied';
  if (/^Permission to use [A-Za-z0-9_:./-]+ has been denied\b/i.test(text)) return 'approval-denied';
  if (/\b(?:HTTP(?:\/[0-9.]+)?(?:\s+status)?|status(?:[_ ]?code)?)[\s:=]+401\b|\b401\s+Unauthorized\b/i.test(text)
      || /^(?:Error:\s*)?(?:authentication (?:failed|required)|not authenticated|unauthorized)(?:[.:!\s]|$)/i.test(text)) return 'remote-auth';
  if (/\b(?:HTTP(?:\/[0-9.]+)?(?:\s+status)?|status(?:[_ ]?code)?)[\s:=]+403\b|\b403\s+(?:Forbidden|Resource not accessible)\b/i.test(text)
      || /\bResource not accessible by personal access token\b/i.test(text)) return 'remote-forbidden';
  return 'unknown';
}

function mcpFailureOutcome(category) {
  if (category === 'approval-denied') return { label: '도구 승인 거부', reason: '원본 CLI 또는 사용자의 승인 정책으로 실행되지 않았습니다. 앱의 승인 상태와 원본 도구 규칙을 확인하세요.' };
  if (category === 'remote-auth') return { label: '원격 도구 인증 필요', reason: '원격 서비스가 연결 인증을 거부하거나 인증을 요구했습니다. 해당 서비스의 기존 연결 인증을 확인하세요. AI 구독 로그인과는 별개입니다.' };
  if (category === 'remote-forbidden') return { label: '원격 도구 접근 거부', reason: '원격 서비스가 접근을 거부했습니다. 해당 연결 계정과 대상 저장소·리소스 권한을 확인하세요. 정확한 제한 원인은 이 기록만으로 확정할 수 없으며 앱의 일회 승인은 서비스 권한을 추가하지 않습니다.' };
  return { label: 'MCP 도구 오류', reason: '네이티브 MCP 도구가 오류를 보고했습니다. 정확한 원인은 확인되지 않았습니다. 원본 CLI의 연결 상태와 해당 서비스 권한을 확인하세요.' };
}

function commandOutcome(raw) {
  const integer = value => Number.isInteger(value) && value >= -2147483648 && value <= 2147483647;
  let exitCode = integer(raw?.exit_code) ? raw.exit_code : integer(raw?.exitCode) ? raw.exitCode : undefined;
  const text = raw?.is_error ? nativeErrorText(raw) : '';
  if (exitCode === undefined && raw?.is_error && /^Permission to use (?:Bash|PowerShell) has been denied\b/i.test(text)) {
    return { label: '명령 승인 거부', reason: 'CLI 승인 규칙에 의해 실행되지 않았습니다.', status: 'error' };
  }
  // Recognize only the native error header, never arbitrary stdout numbers or
  // test summaries. Unrecognized tool errors remain explicitly unconfirmed.
  if (exitCode === undefined && raw?.is_error) {
    const match = text.match(/^Exit code:?\s+(-?\d+)\s*(?:\r?\n|$)/i);
    if (match && integer(Number(match[1]))) exitCode = Number(match[1]);
  }
  if (exitCode === 0 && raw?.is_error) return { label: '명령 도구 오류', reason: '종료 코드 0과 함께 도구 오류가 보고되었습니다.', status: 'error' };
  if (exitCode !== undefined) return { label: exitCode === 0 ? '명령 실행 성공' : '명령 실행 실패',
    reason: `종료 코드 ${exitCode}${exitCode === 0 ? ' · 명령이 정상 종료됐습니다.' : ' · 실행한 명령이 실패했습니다.'}`, status: exitCode === 0 ? 'complete' : 'error' };
  return raw?.is_error ? { label: '명령 도구 오류', reason: '실행 여부와 종료 코드를 확인할 수 없습니다.', status: 'error' }
    : { label: '명령 처리 완료', reason: 'CLI 도구가 완료됐습니다. 종료 코드는 제공되지 않았습니다.', status: 'complete' };
}

const commandDetail = (command, reason) => [command, reason].filter(Boolean).join('\n');

/** Native tool events only. Raw inputs are inspected through per-tool keys. */
export function createNativeActivityReporter(provider, emit) {
  const entries = new Map(), blocks = new Map();
  let generated = 0, summaryEnvelope = 0;
  const nativeId = value => typeof value === 'string' && /^[A-Za-z0-9_.:/-]{1,160}$/.test(value) ? `${provider}:${value}` : null;
  const upsert = (id, patch) => {
    const prior = entries.get(id);
    if (!prior && entries.size >= 200) return;
    if (prior && ['complete', 'error', 'cancelled'].includes(prior.activity.status) && patch.status === 'running') return;
    const command = typeof patch.command === 'string' && patch.command ? sanitizeCommandText(patch.command, 800) : prior?.command || '';
    const merged = { ...(prior?.activity || {}), ...patch, id };
    if (prior && patch.detail === '') merged.detail = prior.activity.detail;
    if (prior && ['complete', 'error', 'cancelled'].includes(prior.activity.status) && merged.status === 'running') merged.status = prior.activity.status;
    const activity = normalizeActivity(merged);
    const signature = JSON.stringify(activity);
    if (signature === prior?.signature) return;
    // A malformed stream must not manufacture unbounded intermediate rows.
    // Completion still updates an existing row after this detail-update cap.
    if (prior?.updates >= 20 && activity.status === 'running') return;
    entries.set(id, { ...prior, activity, signature, command, updates: (prior?.updates || 0) + 1 });
    emit({ type: 'activity', activity, message: activity.label });
  };
  const startTool = (rawId, rawName, input) => {
    const id = nativeId(rawId) || `${provider}:tool-${++generated}`;
    const name = nameOf(rawName);
    const description = toolDescription(name, input), prior = entries.get(id);
    if (prior?.denialReported && !prior.command && description.command && prior.resultEvidence !== 'executed') {
      upsert(id, { ...description, label: '명령 승인 거부',
        detail: commandDetail(description.command, 'CLI 승인 규칙에 의해 실행되지 않았습니다.'), status: 'error' });
    } else upsert(id, { ...description, status: 'running' });
    const entry = entries.get(id);
    if (entry) entry.toolName = name;
    return id;
  };
  const conflictReason = '승인 거부 보고와 실제 도구 결과가 다릅니다. 확인된 도구 결과를 유지했습니다.';
  const appendReason = (detail, reason) => detail?.includes(reason) ? detail : commandDetail(detail, reason);
  const finishTool = (rawId, raw) => {
    const id = nativeId(rawId);
    if (!id || !entries.has(id)) return;
    const durationMs = durationOf(raw);
    const prior = entries.get(id);
    const outcome = prior.activity.kind === 'command' ? commandOutcome(raw) : null;
    const mcpOutcome = prior.activity.kind === 'mcp' && raw.is_error ? mcpFailureOutcome(classifyMcpFailure(nativeErrorText(raw))) : null;
    const denied = outcome ? outcome.label === '명령 승인 거부'
      : raw.is_error && /^Permission to use [A-Za-z0-9_:./-]+ has been denied\b/i.test(nativeErrorText(raw));
    const evidence = denied ? 'denied' : !raw.is_error || outcome?.label === '명령 실행 성공' || outcome?.label === '명령 실행 실패' || outcome?.reason.includes('종료 코드 0') ? 'executed' : 'unknown';
    if (prior.resultEvidence === 'executed' && evidence !== 'executed') {
      upsert(id, { ...(evidence === 'denied' ? { detail: appendReason(prior.activity.detail, conflictReason) } : {}),
        ...(prior.activity.durationMs === undefined && durationMs !== undefined ? { durationMs } : {}) });
      return;
    }
    if (prior.denialReported && evidence === 'unknown') {
      upsert(id, { ...(durationMs === undefined ? {} : { durationMs }) });
      return;
    }
    const detail = outcome ? commandDetail(prior.command, outcome.reason) : mcpOutcome ? appendReason(prior.activity.detail, mcpOutcome.reason) : prior.activity.detail;
    upsert(id, { status: raw.is_error ? 'error' : 'complete',
      ...(outcome ? { label: outcome.label, detail, status: outcome.status } : mcpOutcome ? { label: mcpOutcome.label, detail } : denied ? { label: '도구 승인 거부' } : {}),
      ...(prior.denialReported && evidence === 'executed' ? { detail: appendReason(detail, conflictReason) } : {}),
      ...(durationMs === undefined ? {} : { durationMs }) });
    const entry = entries.get(id);
    if (entry) { entry.resultEvidence = evidence; entry.denialReported = prior.denialReported; }
  };
  const reportDenial = (denial, unlinkedId, finalSummary = false) => {
    if (!denial || typeof denial !== 'object' || Array.isArray(denial)) return;
    const id = nativeId(denial.tool_use_id), prior = id ? entries.get(id) : null;
    const name = denial.tool_name ? nameOf(denial.tool_name) : prior?.toolName || 'Tool';
    const shell = /^(?:Bash|PowerShell)$/i.test(name) || prior?.activity.kind === 'command';
    const suppliedCommand = shell ? sanitizeCommandText(denial.tool_input?.command, 800) : '';
    const command = prior?.command || suppliedCommand;
    if (!id) {
      // No correlation ID means no proof this is the earlier same-command
      // event. Keep each entry and identify it as a summary, not a tool call.
      upsert(unlinkedId, { kind: 'status', label: finalSummary ? '최종 거부 요약 · 연결 ID 없음' : '거부 알림 · 연결 ID 없음',
        detail: [name, command, '도구 ID가 없어 개별 실행 결과와 연결하지 않았습니다.'].filter(Boolean).join('\n'), status: 'error' });
      return;
    }
    if (prior?.resultEvidence === 'executed') {
      upsert(id, { detail: appendReason(prior.activity.detail, conflictReason) });
    } else {
      const changedCommand = prior?.command && suppliedCommand && prior.command !== suppliedCommand;
      const reason = changedCommand ? '같은 도구 ID의 승인 거부가 보고됐으나 명령 정보가 다릅니다. 기존 명령을 유지했습니다.' : 'CLI 승인 규칙에 의해 실행되지 않았습니다.';
      upsert(id, { kind: shell && command ? 'command' : prior?.activity.kind || 'status',
        label: shell && command ? '명령 승인 거부' : '도구 승인 거부',
        detail: shell && command ? commandDetail(command, reason) : prior?.activity.detail || name,
        status: 'error', ...(command ? { command } : {}) });
    }
    const entry = entries.get(id);
    if (entry) { entry.denialReported = true; entry.toolName ||= name; entry.resultEvidence ||= prior?.resultEvidence; }
  };
  const handleClaude = data => {
    if (data.type === 'system' && data.subtype === 'init' && Array.isArray(data.mcp_servers)) {
      const states = {
        connected: ['시작 시 연결됨 · 실제 도구 호출에는 별도 승인 규칙이 적용됩니다.', 'info'],
        pending: ['시작 시 연결 준비 중 · 도구 검색 또는 연결 대기로 확인합니다.', 'info'],
        failed: ['시작 시 연결 실패 · 원본 CLI의 MCP 연결 상태를 확인하세요.', 'error'],
        'needs-auth': ['시작 시 인증 필요 · 원본 CLI에서 연결을 인증하세요.', 'error'],
        disabled: ['시작 시 비활성화 · 원본 CLI 설정을 확인하세요.', 'info'],
      };
      for (const [index, server] of data.mcp_servers.slice(0, 30).entries()) {
        if (typeof server?.name !== 'string' || !server.name.trim()) continue;
        const [detail, status] = typeof server.status === 'string' && Object.hasOwn(states, server.status)
          ? states[server.status] : ['시작 시 연결 상태 미확인', 'info'];
        upsert(`claude:mcp-server-${index}`, { kind: 'status', label: `MCP · ${server.name}`, detail, status });
      }
    }
    if (data.type === 'result' && Array.isArray(data.permission_denials)) {
      // Stable native result UUIDs make a replay update the same summary rows.
      // Without an envelope ID, identical text can be a distinct incident;
      // never infer identity from the tool name or command string.
      const envelope = nativeId(data.uuid) ? `native-${data.uuid}` : nativeId(data.id) ? `native-${data.id}` : `unlinked-${++summaryEnvelope}`;
      for (const [index, denial] of data.permission_denials.slice(0, 100).entries()) {
        reportDenial(denial, `claude:permission-summary-${envelope}-${index}`, true);
      }
    }
    if (data.type === 'system' && data.subtype === 'permission_denied') {
      reportDenial(data, `claude:permission-event-${++generated}`);
    }
    const prefix = scalar(data.parent_tool_use_id) || 'main';
    if (data.type === 'stream_event') {
      const ev = data.event;
      if (ev?.type === 'message_start') for (const key of blocks.keys()) if (key.startsWith(prefix + ':')) blocks.delete(key);
      const key = `${prefix}:${ev?.index}`;
      if (ev?.type === 'content_block_start' && ev.content_block?.type === 'tool_use') {
        const block = ev.content_block;
        const id = startTool(block.id, block.name, block.input);
        if (blocks.size < 200) blocks.set(key, { id, name: nameOf(block.name), json: '', tooLarge: false });
      }
      if (ev?.type === 'content_block_delta' && ev.delta?.type === 'input_json_delta') {
        const block = blocks.get(key);
        if (block && !block.tooLarge && typeof ev.delta.partial_json === 'string') {
          if (block.json.length + ev.delta.partial_json.length > 64000) { block.json = ''; block.tooLarge = true; }
          else block.json += ev.delta.partial_json;
        }
      }
      if (ev?.type === 'content_block_stop') {
        const block = blocks.get(key);
        if (block && !block.tooLarge && block.json) {
          let input; try { input = JSON.parse(block.json); } catch { return; }
          upsert(block.id, { ...toolDescription(block.name, input), status: 'running' });
          block.json = '';
        }
      }
    }
    if (['assistant', 'user'].includes(data.type) && Array.isArray(data.message?.content)) {
      for (const part of data.message.content.slice(0, 500)) {
        if (part?.type === 'tool_use') startTool(part.id, part.name, part.input);
        if (part?.type === 'tool_result') finishTool(part.tool_use_id, part);
      }
    }
    if (data.type === 'tool_result') finishTool(data.tool_use_id, data);
  };
  const handleCodex = data => {
    const item = data.item;
    if (!item || typeof item !== 'object' || !['item.started', 'item.updated', 'item.completed'].includes(data.type)) return;
    let description;
    if (item.type === 'command_execution') {
      const command = typeof item.command === 'string' ? item.command : Array.isArray(item.command) ? item.command.filter(part => typeof part === 'string').slice(0, 30).join(' ') : '';
      description = { kind: 'command', label: '명령 실행 중', detail: sanitizeCommandText(command, 800), command };
    } else if (item.type === 'file_change') {
      description = { kind: 'file-change', label: LABELS['file-change'], detail: (Array.isArray(item.changes) ? item.changes : []).slice(0, 15).map(change => scalar(change?.path)).filter(Boolean).join('\n') };
    } else if (item.type === 'mcp_tool_call') {
      description = { kind: 'mcp', label: LABELS.mcp, detail: [scalar(item.server), scalar(item.tool || item.name)].filter(Boolean).map(nameOf).join(' / ') };
    } else if (item.type === 'web_search') {
      description = { kind: 'web', label: '웹 검색', detail: scalar(item.query) || field(item.action, 'query', 'url') };
    } else if (['tool_call', 'dynamic_tool_call'].includes(item.type)) {
      description = { kind: 'tool', label: nameOf(item.tool || item.name), detail: '' };
    } else return;
    const id = nativeId(item.id);
    if (!id) return;
    const terminal = data.type === 'item.completed';
    const failed = item.status === 'failed' || item.status === 'declined' || typeof item.exit_code === 'number' && item.exit_code !== 0 || Boolean(item.error);
    const durationMs = durationOf(item);
    let commandPatch = null;
    if (description.kind === 'command' && terminal) {
      const command = description.command || entries.get(id)?.command || '';
      if (item.status === 'declined') commandPatch = { label: '명령 승인 거부', detail: commandDetail(sanitizeCommandText(command, 800), 'CLI가 명령 실행을 거부했습니다.') };
      else if (item.status === 'cancelled') commandPatch = { label: '명령 중단', detail: commandDetail(sanitizeCommandText(command, 800), 'CLI가 명령 중단을 보고했습니다. 완료 여부를 확인하세요.') };
      else {
        const outcome = commandOutcome({ exit_code: item.exit_code, is_error: failed });
        commandPatch = { label: outcome.label, detail: commandDetail(sanitizeCommandText(command, 800), outcome.reason) };
      }
    }
    const mcpOutcome = description.kind === 'mcp' && terminal && failed
      ? mcpFailureOutcome(item.status === 'declined' ? 'approval-denied' : typeof item.mcp_failure === 'string' ? item.mcp_failure : classifyMcpFailure(item.error)) : null;
    const mcpPatch = mcpOutcome ? { label: mcpOutcome.label, detail: appendReason(description.detail, mcpOutcome.reason) } : null;
    upsert(id, { ...description, ...(commandPatch || mcpPatch || {}), status: terminal ? failed ? 'error' : item.status === 'cancelled' ? 'cancelled' : 'complete' : 'running', ...(durationMs === undefined ? {} : { durationMs }) });
  };
  return { handle(data) { if (data && typeof data === 'object') { if (provider === 'claude') handleClaude(data); else if (provider === 'codex') handleCodex(data); } } };
}
