import { createAppDirectorTools } from '../mcp/app-director-tools.mjs';
import * as z from 'zod/v4';
import { directorMcpPublicError, directorMcpSchemaDiagnostics } from './director-mcp-errors.mjs';
import { parseDirectorMcp } from './director-mcp-authoring.mjs';
import { createDirectorComposerTools } from './director-composer-tools.mjs';
import { createAppToolGateway, APP_GATEWAY_NAMES } from '../mcp/app-tool-gateway.mjs';

const prefix = 'awiw_app_director_';
const ownedRefusal = Symbol('director-executor-refusal');
const id = /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const inputCorrections = new WeakMap();
// The chat owner calls this only after authenticating its private original-
// error proof. This is one-response explanation, never serialized authority or
// a replacement for the owner's admission, current-source or review checks.
export function retainDirectorReviewInputCorrection(error, reference) {
  if (!error || typeof error !== 'object') return;
  inputCorrections.delete(error);
  const kind = reference?.kind ?? 'review';
  if (['review', 'edit', 'plan'].includes(kind) && id.test(reference?.projectId || '') && uuid.test(reference?.requestId || '') && [400, 409].includes(error.statusCode))
    inputCorrections.set(error, { ...reference, kind, code: error.code, statusCode: error.statusCode });
}
export const DIRECTOR_EXECUTOR_READ_TOOLS = Object.freeze([
  'project_get', 'film_get', 'film_record_get', 'film_history_list', 'guidance_get', 'capabilities', 'evidence_get', 'evidence_part_get',
]);
export const DIRECTOR_EXECUTOR_PRODUCTION_READ_TOOLS = Object.freeze([
  ...DIRECTOR_EXECUTOR_READ_TOOLS, 'candidate_source_get', 'candidate_get', 'audio_source_get', 'audio_measure', 'changes_list',
  'resume', 'request_get', 'operations_list', 'operation_get', 'film_operation_get', 'locate', 'shot_prompt_preview', 'audio_analysis_get',
]);
export const DIRECTOR_EXECUTOR_PRODUCTION_WRITE_TOOLS = Object.freeze([
  'plan_save', 'references_add', 'execution_settings_save', 'todos_save', 'shot_generate', 'operation_cancel', 'reference_prepare',
  'candidate_adopt', 'evidence_prepare', 'review_save', 'edit_save', 'narration_bind', 'render', 'film_operation_cancel', 'render_save',
  'deliver', 'next_actions_save', 'audio_analysis_start', 'audio_analysis_review',
]);

function refusal(statusCode, code, message, nextAction = 'read-current-work') {
  return Object.assign(new Error(message), { statusCode, code,
    [ownedRefusal]: true, director: { code, message, nextAction, automaticRetry: false } });
}
function parseRegisteredInput(schema, input) {
  const parsed = schema.safeParse(input);
  if (parsed.success) return parsed.data;
  let document;
  try { document = z.toJSONSchema(schema, { unrepresentable: 'any' }); } catch { /* Unknown locations remain opaque. */ }
  throw Object.assign(new Error('Correct the reported known fields using the current Director tool schema.'), {
    statusCode: 400, code: 'director_mcp_schema_invalid',
    ...directorMcpSchemaDiagnostics(document, input, parsed.error.issues),
  });
}
function scopedErrorReferences(value, projectId) {
  if (!value || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(item => scopedErrorReferences(item, projectId));
  if (typeof value.toolName === 'string' && value.toolName.startsWith(prefix) && value.arguments && typeof value.arguments === 'object') {
    if (value.arguments.projectId !== undefined && value.arguments.projectId !== projectId)
      return { toolName: prefix + 'film_get', arguments: { projectId } };
    if (value.toolName === prefix + 'guidance_get' && value.arguments.projectId === undefined)
      return { ...value, arguments: { ...value.arguments, projectId } };
  }
  return Object.fromEntries(Object.entries(value).flatMap(([key, item]) => {
    if (key === 'projectId' && item !== projectId) return [];
    if (item && typeof item === 'object' && !Array.isArray(item) && item.projectId !== undefined && item.projectId !== projectId)
      return [[key, { nextAction: 'read-current-work', workflowRead: { toolName: prefix + 'film_get', arguments: { projectId } } }]];
    return [[key, scopedErrorReferences(item, projectId)]];
  }));
}
function safeFailure(error, { input, toolName, projectId } = {}) {
  const retained = error && typeof error === 'object' ? inputCorrections.get(error) : null;
  if (error && typeof error === 'object') inputCorrections.delete(error);
  const correctionTool = { review: 'review_save', edit: 'edit_save', plan: 'plan_save' }[retained?.kind];
  const correction = retained?.projectId === projectId && retained.requestId === input?.requestId
    && retained.code === error?.code && retained.statusCode === error?.statusCode && toolName === prefix + correctionTool;
  const editCorrection = correction && retained.kind === 'edit';
  const planCorrection = correction && retained.kind === 'plan';
  const writing = DIRECTOR_EXECUTOR_PRODUCTION_WRITE_TOOLS.includes(toolName?.slice(prefix.length));
  const recovery = writing && uuid.test(input?.requestId || '')
    ? { toolName: prefix + 'request_get', arguments: { requestId: input.requestId, includeInput: true } } : null;
  if (error?.[ownedRefusal] === true) {
    if (recovery) error.director = { ...error.director, recoveryReadReference: recovery };
    return error;
  }
  const statusCode = Number.isInteger(error?.statusCode) && error.statusCode >= 400 && error.statusCode <= 599 ? error.statusCode
    : error?.name === 'AbortError' ? 499 : error?.name === 'ZodError' ? 400 : 500;
  const projected = scopedErrorReferences(directorMcpPublicError(error?.director || error, { path: '/api/director/mcp', status: statusCode }), projectId);
  const nextAction = correction ? planCorrection ? 'read-current-material-inventory-and-correct-plan-input' : editCorrection ? 'read-current-repair-requirements-and-correct-edit-input' : 'read-current-evidence-and-correct-review-input' : projected?.recoveryAction || (statusCode === 499 ? 'recover-original-state-after-cancelled-wait'
    : statusCode === 429 ? 'wait-then-read-original-state' : recovery ? 'recover-original-request-before-retry' : 'read-current-work');
  const director = { ...(projected || { code: statusCode === 400 ? 'DIRECTOR_EXECUTOR_INPUT' : statusCode === 499 ? 'DIRECTOR_EXECUTOR_CANCELLED' : 'DIRECTOR_EXECUTOR_FAILED',
    message: statusCode === 400 ? 'Use the exact registered Director tool input.' : statusCode === 499 ? 'The caller wait stopped. Previously admitted work is preserved.' : 'The bound Director request did not finish. Read its original saved state before continuing.' }),
  status: statusCode, nextAction, automaticRetry: false, ...(recovery ? { recoveryReadReference: recovery } : {}),
  ...(correction ? { inputCorrection: { stage: planCorrection ? 'rejected-before-plan-save' : editCorrection ? 'rejected-before-edit-save' : 'rejected-before-review-save', saved: false, nativeExecutionStarted: false,
    requestId: retained.requestId, correctedInputAllowed: true, automaticReplayAllowed: false,
    workflowReadReference: { toolName: prefix + 'film_get', arguments: { projectId } },
    instruction: planCorrection
      ? 'This exact material-inventory comparison was rejected before any plan save or execution. Read the current complete story, shot plan and subject registry, then correct the known inventory comparison within the original user request and existing permissions. Preserve missing or uncertain subjects as needs-revision; do not manufacture completeness, change original requirements, repeat unchanged input, raise a limit or resubmit uncertain media work. Other source, validation and production gates remain unchanged.'
      : editCorrection
      ? 'This exact edit input was rejected before any edit save or execution. Read the current Film, exact placement/audio sources and applicable retained repair requirements/guidance, then correct the known edit input within the original user request and existing permissions. Preserve existing placements, uncertainty and failed records; do not blindly repeat unchanged input, manufacture a pass, bypass a limit or resubmit uncertain media work.'
      : 'This exact review input was rejected before any review save or execution. Read the current target/profile, evidence manifests and issued parts, then correct the known review input within the original user request and existing permissions. Do not blindly repeat the unchanged input, manufacture a pass, reinterpret a saved failure or resubmit uncertain media work.' } } : {}) };
  if (statusCode === 429 && Number.isSafeInteger(error?.retryAfterMs) && error.retryAfterMs >= 0 && error.retryAfterMs <= 86400000) director.retryAfterMs = error.retryAfterMs;
  return Object.assign(new Error(director.message), { statusCode, code: director.code, director });
}

/**
 * A scoped adapter over the original Director registry and owner, not another
 * production engine. isCurrent checks executor/run lifetime, not the old target
 * digest: an authorized owner write can legitimately change that target.
 * The owner remains responsible for revision, STOP, repair and review policy.
 */
export function createDirectorProductionExecutor({ projectId, mode = 'read-only', request, isCurrent, actor, getRequestOwner, getOperationOwner, sharedRequest, getProject } = {}) {
  if (!id.test(projectId || '') || !['read-only', 'production'].includes(mode) || typeof request !== 'function' || typeof isCurrent !== 'function')
    throw new TypeError('Use one bound Film, an explicit execution mode and existing owner ports.');
  if (mode === 'production' && (typeof getRequestOwner !== 'function' || typeof getOperationOwner !== 'function'))
    throw new TypeError('Production recovery requires the existing request and operation ownership ports.');
  let closed = false;
  const fixedActor = actor === undefined ? undefined : structuredClone(actor);
  const names = new Set((mode === 'production' ? [...DIRECTOR_EXECUTOR_PRODUCTION_READ_TOOLS, ...DIRECTOR_EXECUTOR_PRODUCTION_WRITE_TOOLS] : DIRECTOR_EXECUTOR_READ_TOOLS).map(name => prefix + name));
  const current = async signal => {
    signal?.throwIfAborted();
    if (closed || await isCurrent() !== true) throw refusal(409, 'DIRECTOR_EXECUTOR_STALE', 'This bound Director executor is no longer current.', 'read-current-work-before-explicit-resume');
    signal?.throwIfAborted();
  };
  const adapter = { async request(descriptor, context = {}) {
    const signal = context.signal; await current(signal);
    const method = descriptor.method || 'GET', base = '/api/director/mcp/projects/' + encodeURIComponent(projectId);
    let scoped = descriptor.path === base || descriptor.path.startsWith(base + '/');
    const requestMatch = /^\/api\/director\/mcp\/requests\/([a-f0-9-]+)$/.exec(descriptor.path);
    const operationMatch = /^\/api\/director\/mcp\/operations\/([a-f0-9-]+)$/.exec(descriptor.path);
    if (method === 'GET' && requestMatch) {
      const owner = await getRequestOwner?.(requestMatch[1]);
      if (owner === null) throw refusal(404, 'DIRECTOR_EXECUTOR_REQUEST_NOT_FOUND', 'No retained receipt was found for this exact request ID. This does not prove that an earlier execution failed or never occurred. Read the current work and correct any known input error before deciding how to continue.', 'read-current-work-and-correct-known-input');
      scoped = owner === projectId;
    }
    if (method === 'GET' && operationMatch) scoped = await getOperationOwner?.(operationMatch[1]) === projectId;
    if (method === 'GET' && descriptor.path === '/api/director/mcp/capabilities') scoped = true;
    if (method === 'GET' && descriptor.path === '/api/director/mcp/guidance') scoped = descriptor.query?.projectId === projectId;
    if (!scoped) throw refusal(403, 'DIRECTOR_EXECUTOR_WORK_SCOPE', 'Use only the exact bound Film and its own retained requests and operations.');
    await current(signal);
    const result = await request({ ...descriptor, method }, { ...(signal ? { signal } : {}), ...(fixedActor ? { actor: structuredClone(fixedActor) } : {}) });
    // A callback cannot redirect a global recovery result to another work.
    if (requestMatch && (result?.project?.id !== projectId || result?.receipt?.projectId !== projectId)
      || operationMatch && result?.operation?.projectId !== projectId)
      throw refusal(403, 'DIRECTOR_EXECUTOR_WORK_SCOPE', 'The returned recovery record does not belong to this Film.');
    await current(signal); return result;
  } };
  const registry = createAppDirectorTools(adapter), original = new Map(registry.map(tool => [tool.name, tool]));
  if ([...names].some(name => !original.has(name))) throw new TypeError('The original Director tool registry changed.');
  const tools = [...names].map(name => {
    const tool = original.get(name);
    return { ...tool, async execute(input, context = {}) {
      try {
        const parsed = name === prefix + 'plan_save' ? parseDirectorMcp(tool.inputSchema, input) : parseRegisteredInput(tool.inputSchema, input);
        if (!['capabilities', 'request_get', 'operation_get'].some(suffix => name === prefix + suffix) && parsed.projectId !== projectId)
          throw refusal(403, 'DIRECTOR_EXECUTOR_WORK_SCOPE', 'Use only the exact bound Film.');
        await current(context.signal);
        return await tool.execute(parsed, { signal: context.signal });
      } catch (error) { throw safeFailure(error, { input, toolName: name, projectId }); }
    } };
  });
  if (mode === 'production' && sharedRequest) tools.push(...createDirectorComposerTools({ projectId, sharedRequest, getProject, current, actor: fixedActor }).map(tool => ({
    ...tool, async execute(input, context = {}) {
      // Keep each shared owner's execution/recovery policy intact. Only schema
      // rejection is projected here, before that owner's generic parser runs.
      try { parseRegisteredInput(tool.inputSchema, input); }
      catch (error) { throw safeFailure(error, { input, toolName: tool.name, projectId }); }
      return tool.execute(input, context);
    },
  })));
  if (mode === 'production') {
    const describable = new Set(tools.map(tool => tool.name));
    const describe = createAppToolGateway({ entries: tools, executionConfirmation: 'client',
      dispatch: () => { throw refusal(403, 'DIRECTOR_EXECUTOR_TOOL_SCOPE', 'Schema lookup never dispatches an application action.'); },
    }).find(tool => tool.name === APP_GATEWAY_NAMES.describe);
    tools.push({ ...describe,
      title: 'Read the full schema of a registered work tool',
      description: 'Read the complete original input schema and description of one exact tool available in this work conversation. This includes nested story, beat and shot required fields for plan_save. Call the returned tool name directly with arguments matching tool.inputSchema; no gateway action/read/owner-request is registered here. This is metadata only: no owner read, write, generation or permission change occurs.',
      async execute(input, context = {}) {
        try {
          await current(context.signal);
          const parsed = parseRegisteredInput(describe.inputSchema, input);
          if (!describable.has(parsed.toolName)) throw refusal(403, 'DIRECTOR_EXECUTOR_TOOL_SCOPE', 'Only this work conversation’s registered production tools can be described.');
          const result = await describe.execute(parsed, context), data = result.structuredContent.data;
          const tool = Object.fromEntries(Object.entries(data.tool).filter(([key]) => key !== 'mode'));
          await current(context.signal);
          return { registryRevision: data.registryRevision, tool, invocationKind: 'direct-tool',
            argumentSchema: 'tool.inputSchema', metadataOnly: true };
        } catch (error) { throw safeFailure(error, { input, toolName: APP_GATEWAY_NAMES.describe, projectId }); }
      },
    });
  }
  const selected = new Map(tools.map(tool => [tool.name, tool]));
  return { projectId, mode, tools, async execute(name, input, context = {}) {
    const tool = selected.get(name);
    if (!tool) throw refusal(403, 'DIRECTOR_EXECUTOR_TOOL_SCOPE', 'This action is not available in the bound Director execution mode.');
    return tool.execute(input, context);
  }, close() { closed = true; } };
}
