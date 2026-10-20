import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { appOperationEffect } from '../mcp/app-operation-policy.mjs';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const digest = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
const privateFields = /(?:key|token|secret|password|credential|authorization|dataUrl|base64)/i;
function visible(value, key = '', depth = 0) {
  if (privateFields.test(key)) return '[private value supplied]';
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
export async function createMcpOperations({ directory, getTools, now = Date.now, onChange = () => {} }) {
  await mkdir(directory, { recursive: true });
  const filename = join(directory, 'receipts.json'), records = new Map(), pending = new Map(), running = new Set();
  let closed = false, writes = Promise.resolve();
  try {
    const saved = JSON.parse(await readFile(filename, 'utf8'));
    if (!Array.isArray(saved.items) || saved.items.length > 1000) throw fail(500, 'Invalid operation receipt store.');
    for (const record of saved.items) {
      if (!uuid.test(record.id) || !/^[a-f0-9]{64}$/.test(record.digest)
        || record.confirmationSource !== undefined && !['local', 'client'].includes(record.confirmationSource)) throw fail(500, 'Invalid operation receipt.');
      const interrupted = ['pending', 'running'].includes(record.status);
      records.set(record.id, { ...record, ...(interrupted ? { status: record.status === 'pending' ? 'expired' : 'uncertain',
        message: 'The application restarted. Nothing is automatically repeated; inspect the domain state before another request.' } : {}) });
    }
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  function persist() {
    const body = JSON.stringify({ version: 1, items: [...records.values()] });
    writes = writes.then(async () => { await writeFile(filename + '.tmp', body, { mode: 0o600 }); await rename(filename + '.tmp', filename); });
    return writes;
  }
  const receiptView = record => {
    if (record.confirmationSource !== 'client') return { ...record };
    // An old pending-request deadline describes neither permission nor an
    // execution timeout for a client-admitted operation. Make the next read
    // explicit so clients do not mistake running for another approval wait.
    const { expiresAt: _pendingDeadline, ...receipt } = record;
    return { ...receipt, requiresLocalApproval: false,
      nextAction: record.status === 'running' ? 'read_same_operation_until_terminal'
        : record.status === 'completed' ? 'complete' : 'inspect_original_owner_do_not_retry' };
  };
  const view = record => ({ ...receiptView(record), ...(pending.has(record.id) ? { arguments: visible(pending.get(record.id).input),
    ...(pending.get(record.id).review ? { review: visible(pending.get(record.id).review) } : {}) } : {}) });
  function expire() {
    for (const [id] of pending) {
      const record = records.get(id);
      if (Date.parse(record.expiresAt) <= now()) { pending.delete(id); record.status = 'expired'; record.updatedAt = new Date(now()).toISOString(); }
    }
  }
  async function request(body, confirmationSource = 'local') {
    if (closed) throw fail(503, 'The approval owner is closing.');
    if (!body || Object.keys(body).some(key => !['operationId', 'toolName', 'input', 'connectionLabel'].includes(key))
      || !uuid.test(body.operationId) || typeof body.toolName !== 'string') throw fail(400, 'Use the exact operation ID and named application tool.');
    const tool = getTools().find(value => value.name === body.toolName);
    if (!tool || body.toolName.startsWith('awiw_operation') || appOperationEffect(tool).confirmation !== 'required') throw fail(403, 'This is not a confirmable application operation.');
    let input;
    try { input = tool.inputSchema.parse(body.input); } catch { throw fail(400, 'Check the original tool arguments.'); }
    if (Buffer.byteLength(JSON.stringify(input)) > 256000) throw fail(413, 'Operation arguments exceed the approval limit.');
    const fingerprint = digest({ name: tool.name, input });
    expire();
    const previous = records.get(body.operationId);
    if (previous) {
      if ((previous.intentDigest || previous.digest) !== fingerprint) throw fail(409, 'This operation ID already belongs to different arguments.');
      if ((previous.confirmationSource || 'local') !== confirmationSource) throw fail(409, 'This operation ID belongs to a different confirmation source. Inspect its original receipt.');
      return view(previous);
    }
    if (records.size >= 1000 || pending.size >= 40) throw fail(429, 'The owner approval queue is full. Resolve outstanding requests in AWIW.');
    const review = tool.prepareApproval ? await tool.prepareApproval(input) : undefined;
    if (review !== undefined && Buffer.byteLength(JSON.stringify(visible(review))) > 256000) throw fail(413, 'The reviewed target is too large. Prepare a smaller operation so the owner can inspect every target.');
    // A concurrent request can have completed while the owner review was read.
    // Never replace its receipt or resurrect an already approved operation.
    const concurrent = records.get(body.operationId);
    if (concurrent) {
      if ((concurrent.intentDigest || concurrent.digest) !== fingerprint) throw fail(409, 'This operation ID already belongs to different arguments.');
      if ((concurrent.confirmationSource || 'local') !== confirmationSource) throw fail(409, 'This operation ID belongs to a different confirmation source. Inspect its original receipt.');
      return view(concurrent);
    }
    if (closed) throw fail(503, 'The approval owner is closing.');
    if (records.size >= 1000 || pending.size >= 40) throw fail(429, 'The owner approval queue is full.');
    const at = new Date(now()).toISOString();
    const record = { id: body.operationId, toolName: tool.name, title: tool.title, effect: appOperationEffect(tool), intentDigest: fingerprint,
      digest: review === undefined ? fingerprint : digest({ intent: fingerprint, review }),
      ...(confirmationSource === 'client' ? { confirmationSource: 'client' } : {}),
      connectionLabel: typeof body.connectionLabel === 'string' ? body.connectionLabel.slice(0, 80) : 'External AI', status: 'pending',
      createdAt: at, updatedAt: at, expiresAt: new Date(now() + 10 * 60 * 1000).toISOString(),
      message: 'No action has run. The owner must approve the exact arguments in AWIW.' };
    const intent = { tool, input, review };
    records.set(record.id, record); pending.set(record.id, intent);
    if (confirmationSource === 'client') return executeOperation(record, intent);
    await persist(); onChange(); return view(record);
  }
  async function decide(id, action, body) {
    expire();
    const record = records.get(id), intent = pending.get(id);
    if (closed || !record || record.status !== 'pending' || !intent) throw fail(409, 'This request is no longer awaiting approval.');
    if (body?.digest !== record.digest || Object.keys(body).some(key => key !== 'digest')) throw fail(409, 'Approve the exact displayed operation digest.');
    if (action === 'deny') { pending.delete(id); record.updatedAt = new Date(now()).toISOString(); record.status = 'denied'; record.message = 'The owner denied this operation. Nothing executed.'; await persist(); return view(record); }
    return executeOperation(record, intent);
  }
  async function executeOperation(record, intent) {
    // Reserve the exact receipt synchronously before awaiting persistence, so
    // concurrent replays cannot execute twice or become a local pending review.
    pending.delete(record.id); record.updatedAt = new Date(now()).toISOString();
    record.status = 'running'; record.message = record.confirmationSource === 'client'
      ? 'The connected client submitted these exact arguments for execution. This receipt does not attest a human confirmation gesture. Inspect the receipt; never resubmit with a new ID.'
      : 'The owner approved these exact arguments. Inspect the receipt; never resubmit with a new ID.';
    const admitted = persist();
    const execution = admitted.then(async () => {
      if (intent.review !== undefined) {
        const current = await intent.tool.prepareApproval(intent.input);
        if (digest({ intent: record.intentDigest, review: current }) !== record.digest) throw fail(409, 'The reviewed target changed after the approval request.');
      }
      return intent.tool.execute(intent.input);
    }).then(result => {
      record.status = 'completed'; record.result = bounded(result); record.message = record.confirmationSource === 'client'
        ? 'The client-requested operation returned. Inspect domain job status for background work.'
        : 'The approved request returned. Inspect domain job status for background work.';
    }).catch(error => {
      const status = error?.statusCode || 500;
      record.status = [499, 500, 502, 503, 504].includes(status) ? 'uncertain' : 'failed';
      record.error = { statusCode: status }; record.message = record.status === 'uncertain'
        ? 'Execution may have been accepted. Inspect the original domain state; this operation is never automatically repeated.'
        : 'The original owner rejected the request. Refresh its state before preparing another request.';
    }).finally(async () => {
      record.updatedAt = new Date(now()).toISOString();
      try { await persist(); } catch { record.status = 'uncertain'; record.message = 'The receipt could not be persisted. Inspect the original domain state before any new request.'; }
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
      expire(); const items = [...records.values()].filter(value => query.get('status') === 'all' || value.status === 'pending');
      return { status: 200, data: { items: items.slice(-100).reverse().map(item => {
        if (query.get('view') !== 'summary') return view(item);
        const { result: _result, ...summary } = receiptView(item); return summary;
      }), total: items.length } };
    }
    const match = /^\/api\/mcp\/operations\/([^/]+)(?:\/(approve|deny))?$/.exec(path);
    if (!match || !uuid.test(match[1])) throw fail(404, 'The application operation was not found.');
    if (match[2] && method === 'POST') return { status: 202, data: await decide(match[1], match[2], body) };
    if (!match[2] && method === 'GET') {
      expire(); const record = records.get(match[1]); if (!record) throw fail(404, 'The operation receipt is not retained.');
      return { status: 200, data: query.get('view') === 'summary' ? receiptView(record) : view(record) };
    }
    throw fail(405, 'Unsupported operation action.');
  }
  return { handle, async close() { closed = true; await Promise.allSettled([...running]); await persist(); } };
}
