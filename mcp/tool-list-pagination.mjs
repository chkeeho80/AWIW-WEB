import { createHash } from 'node:crypto';
import { ProtocolError, ProtocolErrorCode } from '@modelcontextprotocol/server';

// MCP tool listing is paginated. This bounds each discovery response, never
// the available tools or permission scope. All definitions remain registered.
export function installToolListPagination(server, registrations, { pageSize = 64, maxPageBytes = 96 * 1024 } = {}) {
  if (!Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 1000 || !Number.isSafeInteger(maxPageBytes)
    || maxPageBytes < 1024 || maxPageBytes > 4_000_000) throw new TypeError('Use bounded discovery pagination settings.');
  const convert = (schema, io) => schema['~standard'].jsonSchema[io]({ target: 'draft-2020-12' });
  const tools = registrations.map(({ name, definition }) => {
    const { inputSchema, outputSchema, ...metadata } = definition;
    return { name, ...metadata, inputSchema: { type: 'object', ...convert(inputSchema, 'input') },
      ...(outputSchema ? { outputSchema: convert(outputSchema, 'output') } : {}) };
  });
  const encoded = tools.map(tool => JSON.stringify(tool));
  const revision = createHash('sha256').update(JSON.stringify(tools)).digest('hex');
  const cursor = offset => Buffer.from(JSON.stringify([revision, offset])).toString('base64url');
  const invalid = () => new ProtocolError(ProtocolErrorCode.InvalidParams, 'The tool catalog cursor is invalid or outdated. Restart tools/list without a cursor.');
  server.server.setRequestHandler('tools/list', request => {
    let offset = 0;
    if (request.params?.cursor !== undefined) {
      const value = request.params.cursor;
      if (typeof value !== 'string' || value.length > 256 || !/^[A-Za-z0-9_-]+$/.test(value)) throw invalid();
      let decoded;
      try { decoded = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')); } catch { throw invalid(); }
      if (!Array.isArray(decoded) || decoded.length !== 2 || decoded[0] !== revision
        || !Number.isSafeInteger(decoded[1]) || decoded[1] < 0 || decoded[1] >= tools.length || cursor(decoded[1]) !== value) throw invalid();
      offset = decoded[1];
    }
    let end = offset, bytes = 2;
    while (end < tools.length && end - offset < pageSize) {
      const next = Buffer.byteLength(encoded[end]) + 1;
      if (end > offset && bytes + next > maxPageBytes) break;
      bytes += next; end++;
    }
    return { tools: tools.slice(offset, end), ...(end < tools.length ? { nextCursor: cursor(end) } : {}) };
  });
}
