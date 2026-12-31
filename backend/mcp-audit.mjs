import { toolNamesKo } from '../shared/ai-tool-names.js';
import { activityId } from './activity-store.mjs';
import { appOperationEffect } from '../mcp/app-operation-policy.mjs';
import { mcpActorLabel, sanitizeMcpActor } from '../mcp/actor.mjs';
import { fail } from './app-error.mjs';
import { ownSentence } from './error-language.mjs';
import { isObject as plain } from './plain-values.mjs';

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const phases = new Set(['started', 'completed', 'failed']);
const gatewayNames = new Set(['awiw_app_read', 'awiw_app_action', 'awiw_app_owner_request']);
const fields = new Set(['id', 'toolName', 'gatewayName', 'actor', 'phase', 'at', 'statusCode', 'reason']);
const fact = (labelEn, labelKo, value) => ({ labelEn, labelKo, value: String(value) });

// Only transport-owned, bounded metadata enters Activity. The route is not an
// MCP tool and never accepts tool arguments, outputs, prompts or error messages,
// but for the app's own sentence of a refusal.
export function createMcpAuditService({ getTools, recordEvent, clock = Date.now } = {}) {
  let closed = false;
  async function record(input) {
    if (closed) throw fail(503, 'The MCP activity recorder is closing.');
    if (!plain(input) || Object.keys(input).some(key => !fields.has(key))
      || !uuid.test(input.id) || !phases.has(input.phase)
      || typeof input.toolName !== 'string' || !/^awiw_[a-z0-9_]{1,120}$/.test(input.toolName)
      || input.gatewayName !== undefined && !gatewayNames.has(input.gatewayName)
      || typeof input.at !== 'string' || input.at.length > 32 || !Number.isFinite(Date.parse(input.at))
      || input.statusCode !== undefined && (!Number.isInteger(input.statusCode) || input.statusCode < 100 || input.statusCode > 599)) {
      throw fail(400, 'Use bounded MCP execution metadata without arguments or output.');
    }
    const tool = getTools().find(item => item.name === input.toolName);
    if (!tool) throw fail(400, 'The MCP activity tool is not registered.');
    const actor = input.actor === undefined ? undefined : sanitizeMcpActor(input.actor);
    if (input.actor !== undefined && !actor) throw fail(400, 'Use transport-authenticated MCP actor metadata.');
    const effect = appOperationEffect(tool), reason = await ownSentence(input.reason);
    const event = {
      id: input.id, toolName: tool.name, title: tool.title || tool.name,
      phase: input.phase, observedAt: new Date(clock()).toISOString(),
      effect: { domain: effect.domain, action: effect.action, confirmation: effect.confirmation },
      ...(input.gatewayName ? { gatewayName: input.gatewayName } : {}),
      ...(actor ? { actor } : {}),
      ...(input.statusCode !== undefined ? { statusCode: input.statusCode } : {}),
      ...(reason ? { reason } : {}),
    };
    const result = await recordEvent({ kind: 'mcp-operation', data: event });
    if (!result?.id) throw fail(503, 'The MCP execution metadata could not be retained.');
    return { activityId: result.id, recorded: true };
  }
  return {
    record,
    async handle({ method, path, body }) {
      if (path !== '/api/mcp/audit') return null;
      if (method !== 'POST') throw fail(405, 'Use the MCP activity recording method.');
      return { status: 202, data: await record(body) };
    },
    async close() { closed = true; },
  };
}

export function mcpAuditActivity(event, previous) {
  const actor = event.actor;
  const owner = actor?.kind === 'oauth' ? `${actor.clientId}:${actor.grantId}` : actor?.kind || 'local';
  const id = activityId(`mcp-operation:${owner}:${event.id}`);
  const old = previous(id);
  // Late observer delivery must not resurrect a completed call or change its
  // tool identity. The actual operation is never retried by this recorder.
  if (old?.detail?.toolName !== undefined && old.detail.toolName !== event.toolName) throw fail(409, 'The MCP call ID belongs to another function.');
  if (old && old.status !== 'running' && event.phase === 'started') return old;
  const at = event.observedAt;
  const status = event.phase === 'started' ? 'running' : event.phase === 'completed' ? 'complete' : 'failed';
  const facts = [
    fact('AI service', 'AI 서비스', mcpActorLabel(actor, 'Local or unlabelled MCP')),
    fact('Function', '앱 기능', event.toolName),
    fact('Effect', '작업 종류', `${event.effect.domain} · ${event.effect.action}`),
    fact('Execution confirmation', '실행 확인 분류', event.effect.confirmation),
    fact('Call ID', '호출 ID', event.id),
  ];
  if (event.gatewayName) facts.push(fact('Gateway', '호출 경로', event.gatewayName));
  if (event.statusCode !== undefined) facts.push(fact('Response code', '응답 코드', event.statusCode));
  if (actor?.kind === 'oauth') {
    facts.push(fact('OAuth client ID', 'OAuth 클라이언트 ID', actor.clientId),
      fact('Approved grant ID', '승인된 연결 ID', actor.grantId),
      fact('Grant issued', '연결 발급 시각', actor.grantIssuedAt));
    if (actor.approvalMetadata === 'recorded') {
      facts.push(fact('Owner approval time', '소유자 연결 승인 시각', actor.approvedAt),
        fact('Approved redirect origin', '승인된 반환 주소 출처', actor.redirectOrigin));
    } else {
      facts.push(fact('Approval metadata', '연결 승인 상세', 'Legacy grant · exact approval time and selected redirect were not recorded'));
    }
    if (actor.clientNameSelfReported) facts.push(fact('Client name (self-reported)', '클라이언트가 밝힌 이름', actor.clientNameSelfReported));
  }
  return { id, domain: 'mcp', action: 'mcp-call', titleEn: 'External AI · ' + event.title,
    titleKo: '외부 AI · ' + (toolNamesKo[event.toolName] || event.title), target: mcpActorLabel(actor, 'Local or unlabelled MCP'), status,
    createdAt: old?.createdAt || at, startedAt: old?.startedAt || at, updatedAt: at,
    finishedAt: status === 'running' ? null : at, route: '#settings/ai-connections', controls: [],
    detail: { toolName: event.toolName, ...(actor ? { actor } : {}), facts, errors: event.reason ? [{ message: event.reason }] : [],
      messageEn: 'This is the MCP call response. Background generation and installation have their own job status. Arguments and result contents are not retained here.',
      messageKo: 'MCP 호출의 응답 기록이에요. 백그라운드 생성·설치의 완료 상태는 해당 작업에서 확인하세요. 요청 인자와 결과 내용은 여기에 저장하지 않아요.' } };
}
