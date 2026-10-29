import * as z from 'zod/v4';
import { ProtocolError, PROTOCOL_VERSION_META_KEY } from '@modelcontextprotocol/server';

const metadata = z.record(z.string(), z.unknown()).optional();
const name = z.string().min(1).max(128);
const argumentsSchema = z.record(z.string(), z.unknown());
const callback = z.string().min(1).max(2048);
const schemas = {
  'events/list': z.strictObject({ cursor: z.string().max(8192).nullable().optional(), _meta: metadata }),
  'events/subscribe': z.strictObject({ name, arguments: argumentsSchema,
    delivery: z.strictObject({ mode: z.literal('webhook'), url: callback, secret: z.string().min(1).max(1024) }),
    cursor: z.string().max(8192).nullable().optional(), ttlMs: z.number().int().positive().nullable().optional(), _meta: metadata }),
  'events/unsubscribe': z.strictObject({ name, arguments: argumentsSchema,
    delivery: z.strictObject({ mode: z.literal('webhook'), url: callback }), _meta: metadata }),
};
const protocolCodes = new Set([-32600, -32601, -32602, -32603, -32000, -32001, -32004, -32005, -32015]);
const safeReason = value => typeof value === 'string' && /^[a-z][a-z0-9_-]{0,63}$/.test(value) ? value : 'request_failed';
const protocolError = (code, reason) => new ProtocolError(protocolCodes.has(code) ? code : -32603,
  code === -32015 ? 'The Events callback could not be verified.' : 'The Events request could not be completed.', { reason: safeReason(reason) });

// Protocol extension, not a model tool or an alternate approval route. The
// running application owns subscription authorization, secrets and delivery.
export function registerMcpEvents(server, bridge) {
  if (typeof bridge?.request !== 'function') throw new TypeError('Use the managed Events bridge.');
  server.server.registerCapabilities({ events: {} });
  for (const [method, params] of Object.entries(schemas)) {
    server.server.setRequestHandler(method, { params, result: z.record(z.string(), z.unknown()) }, async (input, context) => {
      // The SDK lifts the validated modern envelope out of handler params.
      // Read that transport-owned context rather than trusting body metadata.
      if (context?.mcpReq?.envelope?.[PROTOCOL_VERSION_META_KEY] !== '2026-07-28') throw protocolError(-32602, 'protocol_version_required');
      const body = { ...input };
      delete body._meta;
      if (Buffer.byteLength(JSON.stringify(body), 'utf8') > 32768) throw protocolError(-32602, 'request_too_large');
      let response;
      try { response = await bridge.request(method, body, { signal: context?.mcpReq?.signal }); }
      catch (error) { throw protocolError(error?.statusCode === 401 || error?.statusCode === 403 ? -32001 : -32603, 'bridge_unavailable'); }
      // HTTP sends the owner's data as the response body; the client returns
      // that body directly, without adding another data envelope.
      const data = response;
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw protocolError(-32603, 'bridge_unavailable');
      if (data.protocolError) throw protocolError(data.protocolError.code, data.protocolError.reason);
      return data;
    });
  }
}
