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

// A bounded receipt locator is not authority by itself. The operation owner
// must still verify an active exact intent and actor before issuing its branded
// domain execution context. Never forward this parsed JSON as that context.
export function readMcpOperationLocator(headers = {}) {
  const encoded = headers['x-awiw-mcp-operation'];
  if (encoded === undefined) return undefined;
  const invalid = () => Object.assign(new Error('Use valid execution-owner operation provenance.'), { statusCode: 400 });
  if (typeof encoded !== 'string' || encoded.length > 1024 || !/^[A-Za-z0-9_-]+$/.test(encoded)) throw invalid();
  let locator;
  try {
    const bytes = Buffer.from(encoded, 'base64url');
    if (bytes.toString('base64url') !== encoded) throw invalid();
    locator = JSON.parse(bytes.toString('utf8'));
  } catch { throw invalid(); }
  if (!locator || typeof locator !== 'object' || Array.isArray(locator)
    || Object.keys(locator).sort().join(',') !== 'operationId,toolName'
    || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(locator.operationId)
    || typeof locator.toolName !== 'string' || !/^[A-Za-z0-9_]{1,256}$/.test(locator.toolName)) throw invalid();
  return locator;
}
