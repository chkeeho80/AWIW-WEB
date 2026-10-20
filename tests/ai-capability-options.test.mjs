import test from 'node:test';
import assert from 'node:assert/strict';
import { MCP_CAPABILITIES, MCP_CAPABILITY_IDS, LEGACY_MCP_CAPABILITY_IDS, partnerToolNames } from '../mcp/capabilities.mjs';
import { capabilityCatalog } from '../mcp/permission-catalog.mjs';
import { AI_TOOL_CAPABILITIES, AI_TOOL_CAPABILITY_IDS, readToolPermissions, capabilityToolCount,
  canonicalCapabilities, changeCapability, renderToolPermissionOptions, capabilitiesForScopes } from '../src/ai-capability-options.js';
const available = capabilityCatalog;
test('UI scope identities match the registry while one full-app option preserves all previous permission identities', () => {
  assert.deepEqual(AI_TOOL_CAPABILITY_IDS, MCP_CAPABILITY_IDS);
  assert.deepEqual(AI_TOOL_CAPABILITIES.map(item => ({ id: item.id, scope: item.scope })), MCP_CAPABILITIES.map(item => ({ id: item.id, scope: item.scope })));
  const markup = renderToolPermissionOptions('ai', value => value);
  assert.equal((markup.match(/type="checkbox"/g) || []).length, 1);
  assert.match(markup, /ai-capability-app-use/); assert.doesNotMatch(markup, /data-ai-capability="(?:assets-read|image-create|creative-use)"/);
  assert.match(markup, /current and future.*Selected assets.*Confirm deletion, installation, downloads and external uploads in your chat service.*no second AWIW click is needed.*service controls Ask\/Always allow.*Existing permissions stay unchanged/);
});
test('legacy selections remain distinct and are never implicitly upgraded to creative scope', () => {
  for (let bits = 0; bits < 2 ** LEGACY_MCP_CAPABILITY_IDS.length; bits++) {
    const selected = LEGACY_MCP_CAPABILITY_IDS.filter((_name, index) => bits & (1 << index));
    assert.equal(capabilityToolCount(selected), partnerToolNames(selected).length);
    assert.deepEqual(readToolPermissions({ configured: true, selected, available: available(), toolCount: partnerToolNames(selected).length }).selected, selected);
  }
  assert.deepEqual(readToolPermissions(undefined, true).selected, ['image-create']);
  assert.deepEqual(changeCapability(['image-create'], 'creative-use', true, ['image-create']), ['creative-use']);
  assert.deepEqual(changeCapability(['creative-use'], 'creative-use', false, ['image-create']), ['image-create']);
  assert.deepEqual(changeCapability(['creative-use'], 'creative-use', false, ['creative-use']), []);
  assert.deepEqual(changeCapability(['creative-use'], 'app-use', true, ['creative-use']), ['app-use']);
  assert.deepEqual(changeCapability(['app-use'], 'app-use', false, ['creative-use']), ['creative-use']);
  assert.deepEqual(changeCapability(['app-use'], 'app-use', false, ['app-use']), []);
});
test('creative totals use bounded server metadata and accept a future larger tool catalog', () => {
  for (const additional of [24, 25, 80]) {
    const current = { configured: true, selected: ['creative-use'], available: available().map(item => item.id === 'creative-use' ? { ...item, toolCount: additional } : item),
      profile: 'partner', toolCount: 7 + additional };
    const parsed = readToolPermissions(current);
    assert.equal(parsed.toolCount, 7 + additional); assert.equal(capabilityToolCount(['creative-use'], parsed), 7 + additional);
  }
  assert.throws(() => capabilityToolCount(['creative-use']), /server/);
});
test('malformed permissions and mixed creative/legacy scopes fail closed', () => {
  const good = { configured: true, selected: ['creative-use'], available: available(), profile: 'partner', toolCount: partnerToolNames(['creative-use']).length };
  for (const bad of [null, {}, { ...good, selected: ['unknown'] }, { ...good, selected: ['creative-use', 'image-create'] },
    { ...good, toolCount: 1.5 }, { ...good, toolCount: Infinity }, { ...good, toolCount: 10001 }, { ...good, available: [] },
    { ...good, available: available().map(item => item.id === 'creative-use' ? { ...item, toolCount: -1 } : item) }, { ...good, profile: 'all' },
    { ...good, selected: ['app-use', 'creative-use'] }, { ...good, selected: ['app-use', 'image-create'] },
    { ...good, available: [{ ...available()[0], scope: 'awiw:delete:all' }] }]) assert.throws(() => readToolPermissions(bad));
  assert.throws(() => canonicalCapabilities(['unknown']));
  assert.throws(() => capabilitiesForScopes(['awiw:creative:use', 'awiw:image:create']));
});
