import { createHash } from 'node:crypto';
import { appOperationEffect } from '../mcp/app-operation-policy.mjs';
import { sanitizeMcpActor, mcpActorLabel } from '../mcp/actor.mjs';
import { createMcpOperationReceiptStore } from './mcp-operation-receipt-store.mjs';
import { fail } from './app-error.mjs';

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const digest = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
// These objects are minted only after a currently running owner receipt is
// rechecked at the local domain boundary. JSON, an actor or a confirmation flag
// cannot manufacture one; this is existing execution provenance, not a new
// authentication scheme or evidence of a human gesture.
const verifiedExecutions = new WeakMap();
export const isMcpOperationExecution = value => Boolean(value && verifiedExecutions.get(value)?.());
const verifiedReviews = new WeakMap();
// Only an owner-verified, currently running operation can retrieve the exact
// snapshot that the local user reviewed. JSON/headers cannot mint this proof.
export const getMcpOperationReview = value => isMcpOperationExecution(value) ? structuredClone(verifiedReviews.get(value)) : undefined;
const privateFields = /(?:key|token|secret|password|credential|authorization|dataUrl|base64)/i;
function visible(value, key = '', depth = 0) {
  // "hasToken: false" is no secret: a yes, a no or nothing only says whether there is one.
  if (privateFields.test(key) && value != null && typeof value !== 'boolean') return '[private value supplied]';
  if (depth > 64) throw fail(413, 'The operation is too deeply nested to review.');
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(item => visible(item, '', depth + 1));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([field, item]) => [field, visible(item, field, depth + 1)]));
  return value;
}
const bounded = value => {
  const output = visible(value);
  return Buffer.byteLength(JSON.stringify(output ?? null)) <= 120000 ? output
    : { resultTruncated: true, message: 'Use the original domain read tools to inspect the accepted result.' };
};

// The server selects local-owner review or client-confirmed admission. A client
// call is trusted as that client's decision, not proof of a particular human
// gesture; no model-supplied confirmation boolean can select this path. Local
// approval/denial remains absent from the MCP catalog. Arguments stay in memory;
// durable receipts never contain submitted credentials or shell text.
export async function createMcpOperations({ directory, getTools, now = Date.now, onChange = () => {}, receiptStorage = {} }) {
  const storage = await createMcpOperationReceiptStore({ ...receiptStorage, directory, now });
  const records = storage.records, pending = new Map(), running = new Set(), activeIntents = new Map();
  let closed = false;
  async function persist(record) {
    try {
      const metadata = await storage.commit(record);
      Object.assign(record, metadata); delete record.result;
    } catch (error) { onChange(); throw error; }
  }
  async function closeUnfinished() {
    for (const record of records.values()) {
      if (!['pending', 'running'].includes(record.status)) continue;
      record.status = record.status === 'pending' ? 'expired' : 'uncertain';
      record.updatedAt = new Date(now()).toISOString();
      record.message = 'The application restarted. Nothing is automatically repeated; inspect the domain state before another request.';
      if (storage.status().mutationsAllowed) await persist(record).catch(() => {});
    }
  }
  await closeUnfinished();
  const receiptView = record => {
    const { resultRef: _resultRef, result: _result, ...publicRecord } = record;
    if (record.confirmationSource !== 'client') return publicRecord;
    // An old pending-request deadline describes neither permission nor an
    // execution timeout for a client-admitted operation. Make the next read
    // explicit so clients do not mistake running for another approval wait.
    const { expiresAt: _pendingDeadline, ...receipt } = publicRecord;
    return { ...receipt, requiresLocalApproval: false,
      nextAction: record.status === 'running' ? 'read_same_operation_until_terminal'
        : record.status === 'completed' ? 'complete' : 'inspect_original_owner_do_not_retry' };
  };
  const resultView = async record => ({ ...receiptView(record), ...(record.result !== undefined || record.resultRef ? { result: await storage.result(record) } : {}) });
  const view = async record => ({ ...await resultView(record),
    ...(pending.has(record.id) ? { arguments: visible(pending.get(record.id).input),
    ...(pending.get(record.id).review ? { review: visible(pending.get(record.id).review) } : {}) } : {}) });
  async function expire() {
    for (const [id] of pending) {
      const record = records.get(id);
      if (Date.parse(record.expiresAt) <= now()) {
        pending.delete(id); record.status = 'expired'; record.updatedAt = new Date(now()).toISOString();
        if (storage.status().mutationsAllowed) await persist(record).catch(() => {});
      }
    }
  }
  const actorIdentity = actor => actor && JSON.stringify([actor.kind, actor.provider, actor.clientId, actor.grantId]);
  function replay(previous, fingerprint, confirmationSource, actor) {
    if ((previous.intentDigest || previous.digest) !== fingerprint) throw fail(409, 'This operation ID already belongs to different arguments.');
    if ((previous.confirmationSource || 'local') !== confirmationSource) throw fail(409, 'This operation ID belongs to a different confirmation source. Inspect its original receipt.');
    if (previous.actor && actorIdentity(previous.actor) !== actorIdentity(actor)) throw fail(409, 'This operation ID belongs to a different authenticated connection.');
    return view(previous);
  }
  async function request(body, confirmationSource = 'local') {
    if (closed) throw fail(503, 'The approval owner is closing.');
    if (!body || Object.keys(body).some(key => !['operationId', 'toolName', 'input', 'connectionLabel', 'actor'].includes(key))
      || !uuid.test(body.operationId) || typeof body.toolName !== 'string') throw fail(400, 'Use the exact operation ID and named application tool.');
    const tool = getTools().find(value => value.name === body.toolName);
    if (!tool || body.toolName.startsWith('awiw_operation') || appOperationEffect(tool).confirmation !== 'required') throw fail(403, 'This is not a confirmable application operation.');
    // Publishing a video or replying to a viewer always needs a local decision,
    // even when the connected chat normally delegates approval to its host.
    if (appOperationEffect(tool).localApprovalOnly === true) confirmationSource = 'local';
    let input;
    try { input = tool.inputSchema.parse(body.input); } catch { throw fail(400, 'Check the original tool arguments.'); }
    if (Buffer.byteLength(JSON.stringify(input)) > 256000) throw fail(413, 'Operation arguments exceed the approval limit.');
    const fingerprint = digest({ name: tool.name, input }), actor = sanitizeMcpActor(body.actor);
    await expire();
    const previous = records.get(body.operationId);
    if (previous) {
      return replay(previous, fingerprint, confirmationSource, actor);
    }
    storage.assertWritable();
    if (pending.size >= 40) throw fail(429, 'There are 40 pending owner requests. Approve, deny or let them expire before preparing another request.');
    const review = tool.prepareApproval ? await tool.prepareApproval(input) : undefined;
    if (review !== undefined && Buffer.byteLength(JSON.stringify(visible(review))) > 256000) throw fail(413, 'The reviewed target is too large. Prepare a smaller operation so the owner can inspect every target.');
    // A concurrent request can have completed while the owner review was read.
    // Never replace its receipt or resurrect an already approved operation.
    const concurrent = records.get(body.operationId);
    if (concurrent) {
      return replay(concurrent, fingerprint, confirmationSource, actor);
    }
    if (closed) throw fail(503, 'The approval owner is closing.');
    storage.assertWritable();
    if (pending.size >= 40) throw fail(429, 'There are 40 pending owner requests. Resolve those requests before preparing another one.');
    const at = new Date(now()).toISOString();
    const record = { id: body.operationId, toolName: tool.name, title: tool.title, effect: appOperationEffect(tool), intentDigest: fingerprint,
      digest: review === undefined ? fingerprint : digest({ intent: fingerprint, review }),
      ...(confirmationSource === 'client' ? { confirmationSource: 'client' } : {}),
      ...(actor ? { actor } : {}),
      connectionLabel: mcpActorLabel(actor, typeof body.connectionLabel === 'string' ? body.connectionLabel.slice(0, 80) : 'External AI'), status: 'pending',
      createdAt: at, updatedAt: at, expiresAt: new Date(now() + 10 * 60 * 1000).toISOString(),
      message: 'No action has run. The owner must approve the exact arguments in AWIW.' };
    const intent = { tool, input, review };
    records.set(record.id, record); pending.set(record.id, intent);
    if (confirmationSource === 'client') return executeOperation(record, intent);
    await persist(record); onChange(); return view(record);
  }
  async function decide(id, action, body) {
    await expire(); storage.assertWritable();
    const record = records.get(id), intent = pending.get(id);
    if (closed || !record || record.status !== 'pending' || !intent) throw fail(409, 'This request is no longer awaiting approval.');
    if (body?.digest !== record.digest || Object.keys(body).some(key => key !== 'digest')) throw fail(409, 'Approve the exact displayed operation digest.');
    if (action === 'deny') { pending.delete(id); record.updatedAt = new Date(now()).toISOString(); record.status = 'denied'; record.message = 'The owner denied this operation. Nothing executed.'; await persist(record); return view(record); }
    return executeOperation(record, intent);
  }
  async function executeOperation(record, intent) {
    // Reserve the exact receipt synchronously before awaiting persistence, so
    // concurrent replays cannot execute twice or become a local pending review.
    pending.delete(record.id); record.updatedAt = new Date(now()).toISOString();
    record.status = 'running'; record.message = record.confirmationSource === 'client'
      ? 'The connected client submitted these exact arguments for execution. This receipt does not attest a human confirmation gesture. Inspect the receipt; never resubmit with a new ID.'
      : 'The owner approved these exact arguments. Inspect the receipt; never resubmit with a new ID.';
    const admitted = persist(record);
    const execution = admitted.then(async () => {
      if (intent.review !== undefined) {
        const current = await intent.tool.prepareApproval(intent.input);
        if (digest({ intent: record.intentDigest, review: current }) !== record.digest) throw fail(409, 'The reviewed target changed after the approval request.');
      }
      const operationExecution = Object.freeze({ operationId: record.id, toolName: record.toolName });
      activeIntents.set(record.id, { record, intent });
      return intent.tool.execute(intent.input, { ...(record.actor ? { actor: record.actor } : {}), operationExecution });
    }).then(result => ({ status: 'completed', result: bounded(result), message: record.confirmationSource === 'client'
        ? 'The client-requested operation returned. Inspect domain job status for background work.'
        : 'The approved request returned. Inspect domain job status for background work.' })).catch(error => {
      const status = Number.isInteger(error?.statusCode) && error.statusCode >= 400 && error.statusCode <= 599 ? error.statusCode : 500;
      const outcome = [499, 500, 502, 503, 504].includes(status) ? 'uncertain' : 'failed';
      // HTTP transport drops raw response bodies; beside the status only the
      // app's own sentence (`reason`) is left.
      return { status: outcome, error: { statusCode: status, ...(typeof error?.reason === 'string' ? { reason: error.reason } : {}) }, message: outcome === 'uncertain'
        ? 'Execution may have been accepted. Inspect the original domain state; this operation is never automatically repeated.'
        : 'The original owner rejected the request. Refresh its state before preparing another request.' };
    }).then(async outcome => {
      const terminal = { ...record, ...outcome, updatedAt: new Date(now()).toISOString() };
      try {
        await persist(terminal);
        // A completed response is published only after its terminal receipt
        // and result archive are durable, never during their pending write.
        Object.assign(record, terminal);
      } catch {
        record.status = 'uncertain'; record.message = 'The receipt could not be persisted. Inspect the original domain state before any new request.';
      }
    }).finally(() => {
      activeIntents.delete(record.id);
      running.delete(execution); onChange();
    });
    running.add(execution);
    await admitted; onChange(); return view(record);
  }
  async function handle({ method, path, query = new URLSearchParams(), body = {} }) {
    if (!path.startsWith('/api/mcp/operations')) return null;
    if (['/api/mcp/operations/request', '/api/mcp/operations/host-request'].includes(path) && method === 'POST') {
      const { arguments: _arguments, review: _review, ...receipt } = await request(body,
        path === '/api/mcp/operations/host-request' ? 'client' : 'local');
      return { status: 202, data: receipt };
    }
    if (path === '/api/mcp/operations' && method === 'GET') {
      await expire(); const items = [...records.values()].filter(value => query.get('status') === 'all' || value.status === 'pending');
      const views = await Promise.all(items.slice(-100).reverse().map(item => query.get('view') !== 'summary' ? view(item) : receiptView(item)));
      return { status: 200, data: { items: views, total: items.length, storage: storage.status() } };
    }
    // The person's button in the AI requests window, never a tool. A request still waiting was not run and has to be asked again.
    if (path === '/api/mcp/operations/start-again' && method === 'POST') {
      if (closed || storage.status().mutationsAllowed) throw fail(409, 'The AI records are working. There is nothing to set aside.');
      if (running.size) throw fail(409, 'An AI request is still running. Try again when it has ended.');
      pending.clear(); await storage.startAgain(); await closeUnfinished(); onChange();
      return { status: 200, data: { storage: storage.status() } };
    }
    const match = /^\/api\/mcp\/operations\/([^/]+)(?:\/(approve|deny))?$/.exec(path);
    if (!match || !uuid.test(match[1])) throw fail(404, 'The application operation was not found.');
    if (match[2] && method === 'POST') return { status: 202, data: await decide(match[1], match[2], body) };
    if (!match[2] && method === 'GET') {
      await expire(); const record = records.get(match[1]); if (!record) throw fail(404, 'The operation receipt is not retained.');
      return { status: 200, data: query.get('view') === 'summary' ? receiptView(record) : query.get('view') === 'result' ? await resultView(record) : await view(record) };
    }
    throw fail(405, 'Unsupported operation action.');
  }
  function verifyExecution({ operationId, toolName, input, actor } = {}) {
    const active = activeIntents.get(operationId), suppliedActor = sanitizeMcpActor(actor);
    if (!active || closed || actor !== undefined && !suppliedActor || active.record.status !== 'running' || active.record.toolName !== toolName
      || appOperationEffect(active.intent.tool).confirmation !== 'required'
      || active.record.intentDigest !== digest({ name: toolName, input })
      || actorIdentity(active.record.actor) !== actorIdentity(suppliedActor)) {
      throw fail(403, 'Use the exact currently executing protected application operation.');
    }
    const context = Object.freeze({ operationId, toolName, intentDigest: active.record.intentDigest,
      confirmationSource: active.record.confirmationSource === 'client' ? 'client' : 'local',
      ...(active.record.actor ? { actor: Object.freeze({ ...active.record.actor }) } : {}) });
    verifiedExecutions.set(context, () => !closed && activeIntents.get(operationId) === active && active.record.status === 'running');
    verifiedReviews.set(context, structuredClone(active.intent.review));
    return context;
  }
  return { handle, verifyExecution, async close() { closed = true; await Promise.allSettled([...running]); await storage.close(); } };
}
