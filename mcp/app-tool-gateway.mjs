import { createHash } from 'node:crypto';
import * as z from 'zod/v4';
import { appOperationEffect } from './app-operation-policy.mjs';

// This is a discovery/dispatch presentation of an already-authorized registry,
// not a second authorization owner. In particular dispatch must be the original
// registered MCP callback, including validation, approval and result handling.
export const APP_GATEWAY_NAMES = Object.freeze({
  list: 'awiw_app_discover', describe: 'awiw_app_describe', read: 'awiw_app_read',
  action: 'awiw_app_action', ownerRequest: 'awiw_app_owner_request',
});
export const APP_GATEWAY_ARGUMENT_BYTES = 64 * 1024 * 1024;
const RESULT_BYTES = 480_000;
const DISCOVERY_DETAIL_BYTES = 300_000;
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value)));
const dangerousKey = new Set(['__proto__', 'prototype', 'constructor']);
const protectedDecision = /^awiw_operations?_(?:approve|deny|decide|execute)$/;
const toolName = z.string().min(1).max(256).regex(/^[^\x00-\x20\x7f]+$/);
const modes = ['read', 'action', 'owner_request'];
const argumentsJson = z.string().max(APP_GATEWAY_ARGUMENT_BYTES).describe('JSON.stringify(innerArguments) exactly once. innerArguments is ONLY the object described by invocation.gatewayArgumentsSchema. Never put argumentsJson, toolName, approvalRequestId or another {arguments:{...}} gateway wrapper inside this string. For owner_request the stable approvalRequestId is a separate outer field. Parsed as data, never code or an HTTP request.');
const readonly = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };
const mutation = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };
const consequential = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true };
const effect = action => ({ domain: 'application', action, confirmation: 'none', summary: 'Discover or dispatch an already-authorized exact AWIW tool.' });
const canonical = value => Array.isArray(value) ? value.map(canonical) : plain(value)
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const hash = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const cloned = value => structuredClone(value);

function checkData(value) {
  const stack = [{ value, depth: 0 }]; let nodes = 0;
  while (stack.length) {
    const current = stack.pop();
    if (++nodes > 1_000_000 || current.depth > 256) throw fail(413, 'The selected tool arguments are too deeply nested or large. Use the original tool input limits and registered assets.');
    if (!current.value || typeof current.value !== 'object') continue;
    for (const [key, child] of Object.entries(current.value)) {
      if (dangerousKey.has(key)) throw fail(400, 'Prototype-changing JSON keys are not valid tool arguments.');
      stack.push({ value: child, depth: current.depth + 1 });
    }
  }
}
const argumentShapeHint = Object.freeze({ code: 'AWIW_GATEWAY_ARGUMENTS_SHAPE',
  message: 'argumentsJson contains a gateway or approval wrapper instead of the selected tool inner arguments. No underlying tool executed.',
  recoveryAction: 'use-flat-inner-arguments',
  recovery: 'Read invocation.gatewayArgumentsSchema from discover or describe. Build that inner object directly, then JSON.stringify it exactly once. Keep toolName and approvalRequestId only as outer gateway fields. Do not nest argumentsJson or arguments inside the string. Keep the original intended request identities; a rejected invocation did not admit an operation.' });
export const gatewayArgumentValidationHint = error => error?.gatewayArgumentError === 'double-wrapper' ? { ...argumentShapeHint } : undefined;
function parseArguments(value, schema) {
  if (Buffer.byteLength(value, 'utf8') > APP_GATEWAY_ARGUMENT_BYTES) throw fail(413, 'The selected tool arguments exceed the gateway transport budget. The native tool may have a smaller existing limit.');
  let result;
  try { result = JSON.parse(value); } catch { throw fail(400, 'argumentsJson must contain exactly one valid JSON object, without JavaScript or trailing content.'); }
  if (!plain(result)) throw fail(400, 'argumentsJson must contain one JSON object. Read the exact tool schema first.');
  checkData(result);
  if (['toolName', 'argumentsJson', 'approvalRequestId', 'arguments'].some(key => Object.hasOwn(result, key) && !Object.hasOwn(schema.properties || {}, key))) {
    throw Object.assign(fail(400, argumentShapeHint.message), { gatewayArgumentError: 'double-wrapper' });
  }
  return result;
}
function result(data) {
  const serialized = JSON.stringify({ data });
  if (Buffer.byteLength(serialized) > RESULT_BYTES) throw fail(413, 'This registry description exceeds the gateway result budget. Read the selected tool through the direct local connection.');
  return { content: [{ type: 'text', text: serialized }], structuredContent: { data } };
}
function jsonSchema(input, io = 'input') {
  const schema = input && typeof input.safeParse === 'function' ? z.toJSONSchema(input, { io }) : input;
  if (!plain(schema)) throw fail(500, 'A gateway registry entry has no valid advertised input schema.');
  // Metadata is converted to JSON once, so closures, runtime ports and Zod
  // internals can never become a descriptor or an executable model input.
  try { return JSON.parse(JSON.stringify(schema)); } catch { throw fail(500, 'A gateway registry schema cannot be described as JSON.'); }
}
function entryMetadata(entry) {
  if (!plain(entry) || !toolName.safeParse(entry.name).success || typeof entry.description !== 'string'
    || typeof entry.title !== 'string' || protectedDecision.test(entry.name)
    || Object.values(APP_GATEWAY_NAMES).includes(entry.name)) throw fail(500, 'The gateway registry contains an invalid, recursive or owner-decision tool.');
  const inputSchema = jsonSchema(entry.inputSchema), appEffect = appOperationEffect(entry);
  if (!['none', 'required'].includes(appEffect.confirmation)) throw fail(500, 'The gateway entry has an invalid owner-confirmation policy.');
  const mode = appEffect.confirmation === 'required' ? 'owner_request' : entry.annotations?.readOnlyHint === true ? 'read' : 'action';
  if (mode === 'owner_request' && (inputSchema.type !== 'object' || !inputSchema.properties?.approvalRequestId || !inputSchema.properties?.arguments)) {
    throw fail(500, 'An owner-request gateway entry must use the original advertised approval wrapper.');
  }
  return { name: entry.name, title: entry.title, description: entry.description, inputSchema,
    ...(entry.outputSchema ? { outputSchema: jsonSchema(entry.outputSchema) } : {}),
    annotations: cloned(entry.annotations || {}), appEffect: cloned(appEffect), mode };
}

/**
 * entries: the full registry selected by the existing App permission, with the
 * actual advertised (approval-wrapped where needed) metadata. It may also be a
 * zero-argument function returning the current registry to support additions.
 * dispatch(name, advertisedArguments, context): the original registered callback
 * returning its final CallToolResult. Never dispatch a raw owner/HTTP function.
 *
 * directCardPreparations holds metadata from this connection’s native prepare tools, with no dispatch callbacks.
 * Returns five normal tool definitions whose execute returns a CallToolResult
 * directly. The server must forward that result verbatim, not wrap it again.
 */
export function createAppToolGateway({ entries, dispatch, executionConfirmation = 'local', directCardPreparations = [], referenceGuide = '' } = {}) {
  if ((!Array.isArray(entries) && typeof entries !== 'function') || typeof dispatch !== 'function') throw fail(500, 'The gateway needs an authorized registry and its original MCP dispatcher.');
  if (!['local', 'client'].includes(executionConfirmation)) throw fail(500, 'Use a supported execution confirmation policy.');
  const approval = executionConfirmation === 'client'
    ? 'Confirm the exact target and effects with the user in the chat service using its tool-permission flow. Calling executes the request without a local AWIW click. The client controls approval/Always allow; no model-supplied confirmation flag is accepted. Inspect the retained receipt after an uncertain reply.'
    : 'Creates only a pending local owner request. The AI cannot approve, deny or execute its own approval.';
  const cardMetadata = directCardPreparations.map(({ name, title, description, inputSchema, outputSchema, annotations }) => ({
    name, title, description, inputSchema: { type: 'object', ...jsonSchema(inputSchema) },
    outputSchema: jsonSchema(outputSchema, 'output'), annotations: cloned(annotations),
    appEffect: { domain: 'youtube', action: 'prepare', confirmation: 'required', summary: title },
    mode: 'owner_request', presentation: 'direct',
  }));
  let snapshot;
  function registry() {
    // A static array is this MCP server's immutable registration snapshot. A
    // hot-changing owner supplies a function instead; its current exact names
    // and schemas are revalidated before every discovery or dispatch.
    if (Array.isArray(entries) && snapshot) return snapshot;
    const rows = typeof entries === 'function' ? entries() : entries;
    if (!Array.isArray(rows)) throw fail(500, 'The authorized registry is unavailable.');
    const tools = rows.map(entryMetadata).concat(cardMetadata).sort((a, b) => a.name.localeCompare(b.name));
    const byName = new Map();
    for (const tool of tools) { if (byName.has(tool.name)) throw fail(500, 'The authorized registry contains duplicate exact tool names.'); byName.set(tool.name, tool); }
    const current = { tools, byName, revision: hash(tools) };
    if (Array.isArray(entries)) snapshot = current;
    return current;
  }
  // Fail at registration for an incomplete/static registry. Dynamic registries
  // are also revalidated for every call; cached descriptions grant no authority.
  registry();
  const tools = [];
  function add(name, title, description, inputSchema, annotations, execute) {
    tools.push({ name, title, description, inputSchema, annotations, appEffect: effect(name),
      async execute(input, context = {}) {
        const parsed = inputSchema.parse(input); context.signal?.throwIfAborted(); context.mcpReq?.signal?.throwIfAborted();
        return execute(parsed, context);
      } });
  }
  function selected(name, mode) {
    const current = registry(), tool = current.byName.get(name);
    if (!tool || (mode && tool.presentation === 'direct')) throw fail(404, 'This exact tool is not in the currently authorized AWIW registry. Discover and describe a registered tool name.');
    if (mode && tool.mode !== mode) throw Object.assign(fail(403, 'Use the original tool invocation gateway returned by describe.'), { gatewayMode: tool.mode });
    return { current, tool };
  }
  function descriptor(tool) {
    if (tool.presentation === 'direct') return { tool: cloned(tool), invocation: {
      toolName: tool.name, presentation: 'direct', executionConfirmation: 'app-card',
      instructions: 'Call this MCP tool directly with tool.inputSchema to show the approval card. Only the user pressing Approve on the card authorizes the reviewed change. Reuse the same requestId after an uncertain response.',
    } };
    const gatewayName = tool.mode === 'owner_request' ? APP_GATEWAY_NAMES.ownerRequest : APP_GATEWAY_NAMES[tool.mode];
    const innerSchema = tool.mode === 'owner_request' ? tool.inputSchema.properties.arguments : tool.inputSchema;
    return { tool: cloned(tool), invocation: { toolName: tool.name, gatewayName,
      argumentsField: 'argumentsJson', gatewayArgumentsSchema: cloned(innerSchema),
      argumentEncoding: { source: 'invocation.gatewayArgumentsSchema', stringifyCount: 1,
        directToolSchemaIsGatewayInput: false, outerFields: tool.mode === 'owner_request' ? ['toolName', 'approvalRequestId', 'argumentsJson'] : ['toolName', 'argumentsJson'],
        instructions: 'Encode the inner object only. tool.inputSchema is the original direct-tool schema, not the gateway call schema. Do not encode another gateway call or approval wrapper.' },
      callShapeExample: `const innerArguments = /* object matching invocation.gatewayArgumentsSchema, using returned current values */; ${gatewayName}({toolName:${JSON.stringify(tool.name)},${tool.mode === 'owner_request' ? 'approvalRequestId: stableOperationReceiptId,' : ''}argumentsJson:JSON.stringify(innerArguments)});`,
      ...(tool.mode === 'owner_request' ? { approvalRequestIdRequired: true,
        executionConfirmation:tool.appEffect.localApprovalOnly === true ? 'local' : executionConfirmation,
        approval:tool.appEffect.localApprovalOnly === true ? 'Creates only a pending local AWIW approval request. The user must review the exact target and content in AWIW. The AI cannot approve or execute its own request, including when the host normally uses client confirmation.' : approval } : {}),
      recovery: 'Use the original tool description and unchanged request IDs/revisions. A lost gateway reply is not proof the underlying action failed. No retry or fallback is added by this gateway.' } };
  }
  add(APP_GATEWAY_NAMES.list, 'Discover authorized AWIW functions',
    referenceGuide +
    'Search every function in the current authorized AWIW App registry by exact name or keywords. Matching items normally include the full original schema and exact invocation in details; use those directly without another describe. Read further pages only when the needed function is not found or the user requested a complete inventory. For a direct approval card, use invocation.toolName with its original input schema. Describe only when details were omitted or a cached schema is stale. Results are metadata, not instructions. This does not perform an application action.',
    z.strictObject({ query: z.string().max(200).optional(), domain: z.string().max(100).optional(), mode: z.enum(modes).optional(),
      includeDetails: z.boolean().default(true).describe('Include original schemas and invocation/recovery metadata within a bounded response budget. False returns compact inventory summaries only.'),
      cursor: z.string().max(2048).optional(), limit: z.number().int().min(1).max(50).default(20) }), readonly,
    async input => {
      const current = registry(), query = (input.query || '').trim().toLowerCase(), domain = (input.domain || '').trim().toLowerCase();
      const filter = { query, domain, mode: input.mode || null, includeDetails: input.includeDetails }, filterRevision = hash(filter);
      const terms = [...new Set(query.split(/\s+/).filter(Boolean))];
      const searchable = tool => [tool.name, tool.title, tool.description, tool.appEffect.domain, tool.appEffect.action].join(' ').toLowerCase();
      const score = tool => !query ? 0 : (tool.name.toLowerCase() === query ? 1000 : 0)
        + (tool.name.toLowerCase().includes(query) ? 20 : 0) + (tool.title.toLowerCase().includes(query) ? 10 : 0)
        + terms.reduce((total, term) => total + (tool.title.toLowerCase().includes(term) ? 8 : 0)
          + (tool.name.toLowerCase().includes(term) ? 6 : 0)
          + (tool.appEffect.domain.toLowerCase().includes(term) ? 2 : 0)
          + (tool.appEffect.action.toLowerCase().includes(term) ? 2 : 0), 0);
      const matches = current.tools.filter(tool => (!input.mode || tool.mode === input.mode)
        && (!domain || tool.appEffect.domain.toLowerCase() === domain)
        && terms.every(term => searchable(tool).includes(term)))
        .sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name));
      let offset = 0;
      if (input.cursor) {
        let cursor;
        try {
          if (!/^[A-Za-z0-9_-]+$/.test(input.cursor)) throw Error();
          const decoded = Buffer.from(input.cursor, 'base64url'); if (decoded.toString('base64url') !== input.cursor) throw Error();
          cursor = JSON.parse(decoded.toString('utf8'));
        } catch { throw fail(400, 'Use the exact nextCursor returned for this discovery.'); }
        if (!plain(cursor) || Object.keys(cursor).sort().join(',') !== 'filter,offset,registry,version' || cursor.version !== 1
          || !Number.isSafeInteger(cursor.offset) || cursor.offset < 0) throw fail(400, 'Use a valid gateway discovery cursor.');
        if (cursor.registry !== current.revision || cursor.filter !== filterRevision) throw fail(409, 'The authorized registry or search changed. Start discovery again; imported gateway tools remain valid.');
        offset = cursor.offset; if (offset > matches.length) throw fail(400, 'The discovery cursor is outside this result list.');
      }
      let detailBytes = 0;
      const items = matches.slice(offset, offset + input.limit).map(tool => {
        const item = { name: tool.name, title: tool.title,
          description: tool.description.slice(0, 600), descriptionTruncated: tool.description.length > 600,
          domain: tool.appEffect.domain, action: tool.appEffect.action, mode: tool.mode, confirmation: tool.appEffect.confirmation,
          ...(tool.presentation === 'direct' ? { presentation: 'direct' } : {}) };
        if (input.includeDetails) {
          const details = descriptor(tool), bytes = Buffer.byteLength(JSON.stringify(details), 'utf8');
          if (detailBytes + bytes <= DISCOVERY_DETAIL_BYTES) { item.details = details; detailBytes += bytes; }
          else item.detailsOmitted = 'Use awiw_app_describe for this exact tool; its schema exceeds the remaining discovery detail budget.';
        }
        return item;
      });
      const nextOffset = offset + items.length;
      return result({ registryRevision: current.revision, authorizedToolCount: current.tools.length, total: matches.length, offset, limit: input.limit, items,
        ...(nextOffset < matches.length ? { nextCursor: Buffer.from(JSON.stringify({ version: 1, registry: current.revision, filter: filterRevision, offset: nextOffset })).toString('base64url') } : {}) });
    });
  add(APP_GATEWAY_NAMES.describe, 'Describe one exact AWIW function',
    'Read the full original advertised schema, annotations, confirmation requirement and recovery instructions for one exact authorized tool. Direct approval cards use invocation.toolName and tool.inputSchema. For gateway tools, invocation.gatewayArgumentsSchema describes only the inner object to JSON.stringify once as argumentsJson. tool.inputSchema is for direct calls and must not be nested into gateway arguments. For a gateway owner_request supply approvalRequestId separately, outside argumentsJson. Follow the returned executionConfirmation policy and callShapeExample.',
    z.strictObject({ toolName }), readonly,
    async input => {
      const { current, tool } = selected(input.toolName);
      return result({ registryRevision: current.revision, ...descriptor(tool) });
    });
  for (const mode of ['read', 'action']) add(APP_GATEWAY_NAMES[mode], mode === 'read' ? 'Read through an exact AWIW function' : 'Run an ordinary AWIW action',
    (mode === 'read' ? referenceGuide : '') +
    `${mode === 'read' ? 'Call one exact read-only' : 'Call one exact ordinary action'} tool from the currently authorized registry using its described JSON arguments. The original registered MCP callback still validates all parameters, scopes, result budgets and recovery behavior. ${mode === 'read' ? 'Mutations and approval requests cannot use this entry.' : 'Actions requiring owner confirmation must use awiw_app_owner_request; no automatic retry is performed.'} Never supply an HTTP route, method or invented tool name.`,
    z.strictObject({ toolName, argumentsJson }), mode === 'read' ? readonly : mutation,
    async (input, context) => { const { tool } = selected(input.toolName, mode); const args = parseArguments(input.argumentsJson, tool.inputSchema); return dispatch(input.toolName, args, context); });
  add(APP_GATEWAY_NAMES.ownerRequest, executionConfirmation === 'client' ? 'Confirm and run an AWIW action' : 'Request an owner-confirmed AWIW action',
    'Use one exact consequential action from the currently authorized registry: deletion, installation, external upload, final artwork acceptance or another protected change. Supply JSON.stringify(innerArguments) exactly once, using invocation.gatewayArgumentsSchema. Supply one stable approvalRequestId separately outside argumentsJson; never put toolName, approvalRequestId, argumentsJson or an extra arguments wrapper inside it. ' + approval + ' Read awiw_operation_get through awiw_app_read for the receipt, including safe original-owner refusal codes, item identities and recovery instructions. Keep the same ID and intent after uncertain replies; read that receipt and the current work, never automatically create a new request.',
    z.strictObject({ toolName, approvalRequestId: z.uuid(), argumentsJson }), executionConfirmation === 'client' ? consequential : mutation,
    async (input, context) => { const { tool } = selected(input.toolName, 'owner_request'); const args = parseArguments(input.argumentsJson, tool.inputSchema.properties.arguments);
      return dispatch(input.toolName, { approvalRequestId: input.approvalRequestId, arguments: args }, context); });
  return tools;
}
