import http from 'node:http';
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as z from 'zod/v4';
import { createDirectorProductionExecutor, DIRECTOR_EXECUTOR_READ_TOOLS } from './director-production-executor.mjs';
import { directorEvidenceResult } from '../mcp/director-media-results.mjs';
import { mediaResultEnvelope } from '../mcp/media-results.mjs';
import { directorChatEvidenceProgress } from './director-chat-continuation.mjs';
import {directorRememberedApproval} from './director-chat-permissions.mjs';

const profiles = new WeakMap();
const fail = (statusCode, code, message) => Object.assign(new Error(message), { statusCode, code });
const maxBytes = 4_000_000;

// Only a live profile issued by this owner can configure a native run. Secrets
// are deliberately absent from its enumerable/serializable public summary.
export function directorChatProfileConfiguration(profile) {
  const value = profiles.get(profile);
  if (!value || value.closed) throw fail(409, 'DIRECTOR_PROFILE_CLOSED', 'The Director read connection is no longer available.');
  return structuredClone(value.config);
}

/** A per-run bridge over the shared owner adapter. Production is trusted opt-in,
 * never a tool argument, and needs a separate lifetime guard from selection pins. */
export async function createDirectorChatTools({ projectId, request, isCurrent, onActivity = () => {}, onEvidenceDelivered = () => {}, mode = 'read-only', isActive, getRequestOwner, getOperationOwner, sharedRequest, getProject, actor }) {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(projectId || '') || typeof request !== 'function' || typeof isCurrent !== 'function') throw new TypeError('Use an exact bound Director work and current-run owner ports.');
  if (mode === 'production' && typeof isActive !== 'function') throw new TypeError('Production needs an explicit run lifetime guard separate from the selected target.');
  const lifetime = mode === 'production' ? isActive : isCurrent;
  const token = randomBytes(32).toString('hex'), controllers = new Set();
  let closed = false, busy = false;
  const current = async () => { if (closed || await lifetime() !== true) throw fail(409, 'DIRECTOR_BINDING_STALE', 'This Director chat is no longer the current bound executor.'); };
  const executor = createDirectorProductionExecutor({ projectId, mode, request, sharedRequest, getProject, isCurrent: async () => { await current(); return true; }, getRequestOwner, getOperationOwner, actor });
  const tools = executor.tools;
  if (mode === 'read-only' && (tools.length !== DIRECTOR_EXECUTOR_READ_TOOLS.length || tools.some(tool => tool.annotations?.readOnlyHint !== true))) throw new TypeError('The Director read registry changed.');
  const entries = tools.map(tool => ({ name: tool.name, title: tool.title, description: tool.description,
    inputSchema: z.toJSONSchema(tool.inputSchema, { io: 'input' }), annotations: tool.annotations }));
  const byName = new Map(tools.map(tool => [tool.name, tool]));
  const observe = event => { try { Promise.resolve(onActivity(event)).catch(() => {}); } catch {} };
  const server = http.createServer(async (req, res) => {
    let observedTool, callId;
    const controller = new AbortController(); controllers.add(controller);
    req.once('aborted', () => controller.abort()); res.once('close', () => { if (!res.writableEnded) controller.abort(); });
    const respond = (status, value) => { if (res.destroyed) return false; const text = JSON.stringify(value); if (Buffer.byteLength(text) > maxBytes) throw fail(413, 'DIRECTOR_RESULT_LIMIT', 'The exact evidence response exceeds the native bridge budget.'); res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(text); return true; };
    try {
      const supplied = req.headers.authorization;
      if (req.headers.origin || typeof supplied !== 'string' || supplied.length !== token.length + 7 || !timingSafeEqual(Buffer.from(supplied), Buffer.from('Bearer ' + token))) throw fail(403, 'DIRECTOR_BRIDGE_AUTH', 'The scoped Director connection is unavailable.');
      await current();
      if (req.method === 'GET' && req.url === '/tools') { respond(200, { mode, tools: entries }); return; }
      if (req.method !== 'POST' || req.url !== '/call' || req.headers['content-type'] !== 'application/json') throw fail(404, 'DIRECTOR_BRIDGE_ROUTE', 'Use a registered Director read tool.');
      if (busy) throw fail(409, 'DIRECTOR_READ_BUSY', 'Finish the current exact evidence read before requesting another.');
      const chunks = []; let bytes = 0;
      for await (const chunk of req) { bytes += chunk.length; if (bytes > (mode === 'production' ? maxBytes : 64_000)) throw fail(413, 'DIRECTOR_ARGUMENT_LIMIT', 'The Director tool input exceeds this connection’s bounded input size.'); chunks.push(chunk); }
      const text = Buffer.concat(chunks).toString('utf8');
      let input; try { input = JSON.parse(text); } catch { throw fail(400, 'DIRECTOR_ARGUMENTS', 'Use one valid tool argument object.'); }
      if (!input || Object.keys(input).some(key => !['name', 'arguments'].includes(key))) throw fail(400, 'DIRECTOR_ARGUMENTS', 'Use only the exact tool name and arguments.');
      const tool = byName.get(input.name); if (!tool) throw fail(403, 'DIRECTOR_TOOL_SCOPE', 'This tool is outside the bound read connection.');
      observedTool = tool;
      callId = randomUUID();
      if (tool.name.startsWith('awiw_app_director_') && !['awiw_app_director_capabilities', 'awiw_app_director_request_get', 'awiw_app_director_operation_get'].includes(tool.name) && input.arguments?.projectId !== projectId) throw fail(403, 'DIRECTOR_WORK_SCOPE', 'Use only the exact bound Director work.');
      // The registered executor applies the original owner's validation and
      // safe field diagnostics. A generic pre-parse here would erase them.
      const args = input.arguments;
      if (busy) throw fail(409, 'DIRECTOR_READ_BUSY', 'Finish the current exact evidence read before requesting another.');
      busy = true;
      observe({ phase: 'started', toolName: tool.name, callId });
      try {
        const data = await executor.execute(tool.name, args, { signal: controller.signal });
        const result = tool.name === 'awiw_app_director_evidence_part_get' ? directorEvidenceResult(data)
          : tool.name === 'awiw_media_results_get' ? mediaResultEnvelope(data)
          : { content: [{ type: 'text', text: JSON.stringify({ data }) }], structuredContent: { data } };
        await current(); controller.signal.throwIfAborted(); const sent = respond(200, result);
        if (sent && tool.name === 'awiw_app_director_evidence_part_get') {
          try { onEvidenceDelivered(directorChatEvidenceProgress(result.structuredContent?.data)); } catch { /* A failed delivery observer grants no continuation. */ }
        }
        observe({ phase: 'completed', toolName: tool.name, callId, write: tool.annotations?.readOnlyHint !== true, nativeBlockCount: result.content.filter(block => block.type === 'image' || block.type === 'audio').length, perceptionVerified: false });
      } finally { busy = false; }
    } catch (error) {
      observe({ phase: 'failed', toolName: observedTool?.name, callId, code: error?.code || 'DIRECTOR_READ_FAILED', inputIssues: error?.director?.inputIssues });
      try { respond(Number.isInteger(error?.statusCode) ? error.statusCode : error instanceof z.ZodError ? 400 : 500, { error: { code: error?.code || 'DIRECTOR_READ_FAILED', message: error?.director?.message || 'The bound Director request could not be completed. Recheck the current work and exact reference.', ...(error?.director ? { director: error.director } : {}) } }); } catch { res.destroy(); }
    } finally { controllers.delete(controller); }
  });
  server.requestTimeout = 25_000; server.headersTimeout = 10_000;
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', () => { server.off('error', reject); resolve(); }); });
  const address = server.address();
  if (!address || typeof address === 'string') { server.close(); throw new Error('The scoped Director listener is unavailable.'); }
  const profile = Object.freeze({ kind: mode === 'production' ? 'director-production-v1' : 'director-readonly-v1', mode, projectId, serverName: 'awiw_director', toolNames: Object.freeze(entries.map(tool => tool.name)),
    toolAccess: Object.freeze(tools.map(tool => Object.freeze({ name: tool.name, readOnly: tool.annotations?.readOnlyHint === true,rememberedApproval:directorRememberedApproval(tool) }))) });
  const state = { closed: false, config: { command: process.execPath, args: [fileURLToPath(new URL('../mcp/director-chat-stdio.mjs', import.meta.url))], env: { AWIW_DIRECTOR_BRIDGE_URL: `http://127.0.0.1:${address.port}`, AWIW_DIRECTOR_BRIDGE_TOKEN: token } } };
  profiles.set(profile, state);
  let closing;
  return { profile, close() { return closing ||= (async () => { closed = true; state.closed = true; executor.close(); for (const controller of controllers) controller.abort(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); })(); } };
}
