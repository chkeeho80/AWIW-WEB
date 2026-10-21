import { sanitizeMcpActor } from '../mcp/actor.mjs';

// This bounded assertion is added by the authenticated MCP transport, never a
// model tool argument. It crosses the existing trusted loopback owner boundary;
// it is provenance, not a new authentication or execution authorization rule.
// Direct local owner callers can assert metadata just as they can edit records.
export function readMcpRequestActor(headers = {}) {
  const encoded = headers['x-awiw-mcp-actor'];
  if (encoded === undefined) return undefined;
  const invalid = () => Object.assign(new Error('Use valid MCP transport provenance.'), { statusCode: 400 });
  if (typeof encoded !== 'string' || encoded.length > 8192 || !/^[A-Za-z0-9_-]+$/.test(encoded)) throw invalid();
  let supplied;
  try {
    const bytes = Buffer.from(encoded, 'base64url');
    if (bytes.toString('base64url') !== encoded) throw invalid();
    supplied = JSON.parse(bytes.toString('utf8'));
  } catch { throw invalid(); }
  const actor = sanitizeMcpActor(supplied);
  if (!actor) throw invalid();
  return actor;
}
