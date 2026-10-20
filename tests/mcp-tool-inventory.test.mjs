import test from 'node:test';
import assert from 'node:assert/strict';
import * as z from 'zod/v4';
import { buildMcpToolInventory, createMcpInventoryTools } from '../tools/mcp-tool-inventory.mjs';
import { appOperationEffect } from '../mcp/app-operation-policy.mjs';
import { createAppToolGateway, APP_GATEWAY_NAMES } from '../mcp/app-tool-gateway.mjs';

const unknownMutation = () => ({
  name: 'awiw_unclassified_future_mutation', title: 'Future mutation', description: 'Synthetic future tool.',
  inputSchema: z.strictObject({}), annotations: { readOnlyHint: false, destructiveHint: false },
  execute() { throw new Error('The inventory cannot execute this fixture.'); },
});
function advertised(tools) {
  return tools.map(tool => ({ ...tool, inputSchema: appOperationEffect(tool).confirmation === 'required'
    ? z.strictObject({ approvalRequestId: z.uuid(), arguments: tool.inputSchema }) : tool.inputSchema }));
}

test('inventory derives every current factory tool without executing an owner or pinning a tool count', () => {
  const tools = createMcpInventoryTools();
  const report = buildMcpToolInventory({ tools });
  assert.equal(report.ok, true, JSON.stringify(report.issues));
  assert.equal(report.counts.total, tools.length);
  assert.deepEqual(report.tools.map(tool => tool.name).sort(), tools.map(tool => tool.name).sort());
  assert.equal(Object.values(report.counts.byMode).reduce((sum, value) => sum + value, 0), tools.length);
  assert.ok(report.counts.byMode.read > 0 && report.counts.byMode.action > 0 && report.counts.byMode.owner_request > 0);
  assert.ok(report.counts.byEffectSource.declared > 0 && report.counts.byEffectSource['policy-fallback'] > 0);
  assert.deepEqual(buildMcpToolInventory({ tools: [...tools].reverse() }), report, 'deterministic registry digest ignores factory ordering');
  for (const row of report.tools) {
    const original = tools.find(tool => tool.name === row.name);
    assert.deepEqual(row.appEffect, appOperationEffect(original), row.name);
    assert.equal(row.effectSource, original.appEffect ? 'declared' : 'policy-fallback', row.name);
    assert.equal('execute' in row, false);
    assert.equal('inputSchema' in row, false);
  }
});

test('all current tool modes agree with the real gateway in both existing execution-confirmation modes', async () => {
  const tools = createMcpInventoryTools();
  const report = buildMcpToolInventory({ tools });
  let dispatched = 0;
  for (const executionConfirmation of ['local', 'client']) {
    const gateway = createAppToolGateway({ entries: advertised(tools), executionConfirmation,
      dispatch() { dispatched++; throw new Error('Metadata inspection must not dispatch application owners.'); } });
    const describe = gateway.find(tool => tool.name === APP_GATEWAY_NAMES.describe);
    for (const row of report.tools) {
      const value = (await describe.execute({ toolName: row.name })).structuredContent.data;
      assert.equal(value.tool.mode, row.mode, row.name);
      assert.equal(value.invocation.gatewayName, row.gatewayName, row.name);
      if (row.mode === 'owner_request') {
        assert.equal(value.invocation.executionConfirmation, executionConfirmation);
        assert.equal(value.invocation.approvalRequestIdRequired, true);
      }
    }
  }
  assert.equal(dispatched, 0);
});

test('raw shell, installation, deletion and external upload cannot pass an ordinary read/action gateway', async () => {
  const tools = createMcpInventoryTools();
  const report = buildMcpToolInventory({ tools });
  const consequential = report.tools.filter(tool => tool.riskSignals.length);
  for (const category of ['raw-shell', 'installation', 'deletion', 'external-transfer']) {
    assert.ok(consequential.some(tool => tool.riskSignals.includes(category)), category);
  }
  let dispatched = 0;
  for (const executionConfirmation of ['local', 'client']) {
    const gateway = createAppToolGateway({ entries: advertised(tools), executionConfirmation,
      dispatch() { dispatched++; throw new Error('Consequential callbacks must not be reached.'); } });
    for (const row of consequential) {
      assert.equal(row.mode, 'owner_request', row.name);
      for (const name of [APP_GATEWAY_NAMES.read, APP_GATEWAY_NAMES.action]) {
        await assert.rejects(gateway.find(tool => tool.name === name).execute({ toolName: row.name, argumentsJson: '{}' }),
          error => error.statusCode === 403 && error.gatewayMode === 'owner_request', `${executionConfirmation}: ${row.name}`);
      }
    }
  }
  assert.equal(dispatched, 0);
  assert.match(report.executionPolicy.client, /Always allow/);
  assert.match(report.executionPolicy.client, /does not.*disable remote shell access/);
});

test('a future unknown mutation defaults to owner classification and is included without a registry edit', async () => {
  const future = unknownMutation();
  const tools = [...createMcpInventoryTools(), future];
  const report = buildMcpToolInventory({ tools });
  const row = report.tools.find(tool => tool.name === future.name);
  assert.equal(report.ok, true);
  assert.equal(report.counts.total, tools.length);
  assert.equal(row.effectSource, 'policy-fallback');
  assert.equal(row.appEffect.confirmation, 'required');
  assert.equal(row.mode, 'owner_request');
  const gateway = createAppToolGateway({ entries: advertised(tools), executionConfirmation: 'client',
    dispatch() { throw new Error('An unclassified mutation must not execute through the ordinary gateway.'); } });
  await assert.rejects(gateway.find(tool => tool.name === APP_GATEWAY_NAMES.action)
    .execute({ toolName: future.name, argumentsJson: '{}' }), { statusCode: 403 });
});

test('inventory detects a declared consequential effect accidentally weakened to an ordinary action', () => {
  for (const [name, action] of [
    ['awiw_future_console', 'raw-shell'], ['awiw_future_setup', 'install'],
    ['awiw_future_asset', 'delete'], ['awiw_future_delivery', 'upload'],
  ]) {
    const tool = { ...unknownMutation(), name,
      appEffect: { domain: 'fixture', action, confirmation: 'none', summary: 'Synthetic policy regression.' } };
    const report = buildMcpToolInventory({ tools: [tool] });
    assert.equal(report.ok, false, action);
    assert.equal(report.issues[0].toolName, name);
    assert.equal(report.issues[0].code, 'consequential-tool-without-owner-classification');
  }
});

test('review-only preparation and registration removal keep their actual effects instead of overclaiming execution', () => {
  const rows = new Map(buildMcpToolInventory().tools.map(tool => [tool.name, tool]));
  assert.equal(rows.get('awiw_comfy_source_install_review').mode, 'action');
  assert.deepEqual(rows.get('awiw_comfy_source_install_review').riskSignals, []);
  assert.equal(rows.get('awiw_app_asset_delete_review').mode, 'action');
  assert.deepEqual(rows.get('awiw_app_asset_delete_review').riskSignals, []);
  const unregister = rows.get('awiw_environment_remove');
  assert.deepEqual(unregister.riskSignals, ['deletion']);
  assert.match(unregister.appEffect.summary, /Unregister/);
  assert.equal(unregister.riskSignals.includes('installation'), false);
  assert.equal(rows.get('awiw_workflow_submit').riskSignals.includes('external-transfer'), false);
});

test('malformed or duplicate factory metadata fails the inventory rather than dropping entries', () => {
  const tool = unknownMutation();
  assert.throws(() => buildMcpToolInventory({ tools: [tool, tool] }), /unique/);
  assert.throws(() => buildMcpToolInventory({ tools: [{ ...tool, annotations: {} }] }), /Incomplete/);
  assert.throws(() => buildMcpToolInventory({ tools: [{ ...tool, appEffect: { confirmation: 'maybe' } }] }), /Invalid/);
});
