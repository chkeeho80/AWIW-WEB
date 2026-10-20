import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createAwiwTools } from '../mcp/tools.mjs';
import { selectMcpProfileTools } from '../mcp/profiles.mjs';
import { appOperationEffect } from '../mcp/app-operation-policy.mjs';
import { APP_GATEWAY_NAMES } from '../mcp/app-tool-gateway.mjs';

const profile = 'partner';
const capabilities = ['app-use'];
const metadataOnlyHttp = Object.freeze({
  request() { throw new Error('The MCP inventory must not execute an application request.'); },
});
const token = (value, word) => new RegExp(`(?:^|[_/\\-])(?:${word})(?:$|[_/\\-])`).test(value);
const reviewStage = value => /(?:^|[_/\-])(?:review|preview|read|get|list|inspect|status|check)$/.test(value);

// These are review signals, not a new authorization policy. The execution owner
// continues to use appOperationEffect and the existing local/client mode.
function consequentialSignals(tool, effect) {
  const action = effect.action.toLowerCase();
  const name = tool.name.toLowerCase();
  const signals = new Set();
  if (token(action, 'raw-shell|shell') || /^awiw_comfy_console_(?:create|command|input)$/.test(name)) {
    signals.add('raw-shell');
  }
  if (!reviewStage(action) && token(action, 'install')) signals.add('installation');
  if (!reviewStage(name) && token(name, 'install')) signals.add('installation');
  if (!reviewStage(action) && token(action, 'delete|remove|unregister')) signals.add('deletion');
  if (!reviewStage(name) && token(name, 'delete|remove|unregister')) signals.add('deletion');
  if (!reviewStage(action) && token(action, 'upload|publish')) signals.add('external-transfer');
  if (!reviewStage(name) && token(name, 'upload|publish')) signals.add('external-transfer');
  // Studio submit uploads to the provider; generic workflow submit queues local
  // Comfy work and is deliberately not mislabeled as an external upload.
  if (name === 'awiw_civitai_studio_draft_submit') signals.add('external-transfer');
  return [...signals].sort();
}

export function createMcpInventoryTools() {
  return selectMcpProfileTools(createAwiwTools(metadataOnlyHttp, { profile, capabilities }), profile, capabilities);
}

/** Build an entirely metadata-only report from the current application factory. */
export function buildMcpToolInventory({ tools = createMcpInventoryTools() } = {}) {
  if (!Array.isArray(tools)) throw new TypeError('Use the current MCP factory tool array.');
  const names = new Set();
  const issues = [];
  const rows = tools.map(tool => {
    if (!/^awiw_[a-z][a-z0-9_]*$/.test(tool?.name || '') || names.has(tool.name)) {
      throw new TypeError('The MCP inventory requires unique exact tool names.');
    }
    names.add(tool.name);
    if (typeof tool.title !== 'string' || typeof tool.execute !== 'function' || !tool.inputSchema
      || typeof tool.annotations?.readOnlyHint !== 'boolean'
      || typeof tool.annotations?.destructiveHint !== 'boolean') {
      throw new TypeError(`Incomplete MCP factory metadata: ${tool.name}`);
    }
    const effect = appOperationEffect(tool);
    if (!effect || !['none', 'required'].includes(effect.confirmation)
      || ['domain', 'action', 'summary'].some(key => typeof effect[key] !== 'string' || !effect[key])) {
      throw new TypeError(`Invalid MCP effect metadata: ${tool.name}`);
    }
    const mode = effect.confirmation === 'required' ? 'owner_request'
      : tool.annotations.readOnlyHint ? 'read' : 'action';
    const riskSignals = consequentialSignals(tool, effect);
    if (riskSignals.length && mode !== 'owner_request') issues.push({
      code: 'consequential-tool-without-owner-classification', toolName: tool.name, riskSignals,
    });
    return {
      name: tool.name,
      title: tool.title,
      readOnlyHint: tool.annotations.readOnlyHint,
      destructiveHint: tool.annotations.destructiveHint,
      effectSource: tool.appEffect ? 'declared' : 'policy-fallback',
      appEffect: { domain: effect.domain, action: effect.action, confirmation: effect.confirmation, summary: effect.summary },
      mode,
      gatewayName: mode === 'owner_request' ? APP_GATEWAY_NAMES.ownerRequest : APP_GATEWAY_NAMES[mode],
      riskSignals,
    };
  }).sort((a, b) => a.name.localeCompare(b.name));
  const countBy = select => Object.fromEntries([...new Set(rows.map(select))].sort()
    .map(value => [value, rows.filter(row => select(row) === value).length]));
  return {
    version: 1,
    profile,
    capabilities: [...capabilities],
    registryDigest: createHash('sha256').update(JSON.stringify(rows)).digest('hex'),
    ok: issues.length === 0,
    counts: {
      total: rows.length,
      byMode: countBy(row => row.mode),
      byEffectSource: countBy(row => row.effectSource),
      byDomain: countBy(row => row.appEffect.domain),
      byRiskSignal: Object.fromEntries([...new Set(rows.flatMap(row => row.riskSignals))].sort()
        .map(value => [value, rows.filter(row => row.riskSignals.includes(value)).length])),
    },
    executionPolicy: {
      local: 'owner_request prepares a pending request for the local owner; it does not execute by itself.',
      client: 'owner_request executes under the chat host approval/Always allow policy without another local click. This report does not verify human confirmation or disable remote shell access.',
      unknownMutation: 'A mutation without declared appEffect uses the current policy fallback, which requires owner classification unless the existing named ordinary-action rules apply.',
      limitation: 'Risk signals check declared effects and current tool-name contracts. This metadata report cannot prove what an arbitrary implementation executes.',
    },
    issues,
    tools: rows,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    if (process.argv.length > 2 && !(process.argv.length === 3 && process.argv[2] === '--json')) {
      throw new Error('Usage: node tools/mcp-tool-inventory.mjs [--json]');
    }
    const report = buildMcpToolInventory();
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
    if (!report.ok) process.exitCode = 1;
  } catch (error) {
    process.stderr.write(String(error.message) + '\n');
    process.exitCode = 1;
  }
}
