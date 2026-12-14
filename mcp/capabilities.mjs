// Transport-independent Partner permissions. Reviewed creative operations share
// one durable grant; legacy scopes retain their original fixed tool families.
// A name alone is insufficient: every creative operation needs classification
// and an implemented tool definition.
export const PARTNER_PROFILE = 'partner';
export const CREATIVE_CAPABILITY = 'creative-use';
export const CREATIVE_SCOPE = 'awiw:creative:use';
export const APP_CAPABILITY = 'app-use';
export const APP_SCOPE = 'awiw:app:use';
export const BASE_PLANNING_TOOLS = Object.freeze([
  'awiw_environments_list', 'awiw_runtime_read',
  'awiw_model_hub_list', 'awiw_model_hub_bundle_get',
  'awiw_nodes_search', 'awiw_node_describe', 'awiw_workflow_validate',
]);
export const IMAGE_CREATION_TOOLS = Object.freeze([
  'awiw_image_catalog', 'awiw_image_generate', 'awiw_image_job_get', 'awiw_image_output_preview', 'awiw_image_save',
]);
export const IMAGE_CREATION_MUTATIONS = Object.freeze(['awiw_image_generate', 'awiw_image_save']);

const entry = (id, label, scope, toolNames, mutationTools = []) => Object.freeze({
  id, label, scope, toolNames: Object.freeze(toolNames), mutationTools: Object.freeze(mutationTools),
});
export const LEGACY_MCP_CAPABILITIES = Object.freeze([
  entry('assets-read', 'Search and reuse asset settings', 'awiw:assets:read',
    ['awiw_assets_search', 'awiw_asset_get', 'awiw_asset_reuse_settings']),
  entry('assets-content', 'View selected asset previews', 'awiw:assets:content', ['awiw_asset_preview']),
  entry('image-create', 'Create and save images', 'awiw:image:create',
    [...IMAGE_CREATION_TOOLS], [...IMAGE_CREATION_MUTATIONS]),
  entry('image-edit', 'Edit and save images', 'awiw:image:edit',
    ['awiw_image_edit_catalog', 'awiw_image_edit_generate', 'awiw_image_edit_job_get', 'awiw_image_edit_save'],
    ['awiw_image_edit_generate', 'awiw_image_edit_save']),
  entry('video-create', 'Create and save videos', 'awiw:video:create',
    ['awiw_video_catalog', 'awiw_video_generate', 'awiw_video_job_get', 'awiw_video_save'],
    ['awiw_video_generate', 'awiw_video_save']),
  entry('music-create', 'Create and save music', 'awiw:music:create',
    ['awiw_music_catalog', 'awiw_music_generate', 'awiw_music_job_get', 'awiw_music_save'],
    ['awiw_music_generate', 'awiw_music_save']),
  entry('voice-use', 'Generate or transcribe voice', 'awiw:voice:use',
    ['awiw_voice_catalog', 'awiw_voice_generate', 'awiw_voice_job_get', 'awiw_voice_save'],
    ['awiw_voice_generate', 'awiw_voice_save']),
]);
export const LEGACY_MCP_CAPABILITY_IDS = Object.freeze(LEGACY_MCP_CAPABILITIES.map(value => value.id));

const creativeDomains = Object.freeze({
  assets: ['awiw_asset_', 'awiw_assets_'], image: ['awiw_image_'], 'image-edit': ['awiw_image_edit_'],
  video: ['awiw_video_'], music: ['awiw_music_'], voice: ['awiw_voice_'], sfx: ['awiw_sfx_'],
});
const effects = new Set(['read', 'create', 'save']);
const managementOperation = /(?:^|_)(?:delete|remove|move|overwrite|install|download|update|publish|upload|export|send|credential|settings|runtime|execute|shell|control)(?:_|$)/;

// Future tools must be deliberately classified here; a tool factory or a name
// prefix alone never makes a new operation part of the durable creative grant.
// The injectable pure registry is for contract tests, not an MCP input field.
export function createCreativeToolRegistry(descriptors) {
  if (!Array.isArray(descriptors) || !descriptors.length || descriptors.length > 256) throw new TypeError('Use an explicit bounded creative tool registry.');
  const names = new Set();
  const entries = descriptors.map(value => {
    if (!value || Object.keys(value).some(key => !['name', 'domain', 'effect'].includes(key))
      || typeof value.name !== 'string' || !/^awiw_[a-z][a-z0-9_]{0,119}$/.test(value.name)
      || names.has(value.name) || !effects.has(value.effect)) throw new TypeError('Classify every distinct creative tool explicitly.');
    const planning = value.domain === 'planning' && value.effect === 'read' && BASE_PLANNING_TOOLS.includes(value.name);
    const recordedAssetSettings = value.name === 'awiw_asset_reuse_settings' && value.domain === 'assets' && value.effect === 'read';
    if (!planning && (!Object.hasOwn(creativeDomains, value.domain) || value.domain === 'assets' && value.effect !== 'read'
      || !creativeDomains[value.domain].some(prefix => value.name.startsWith(prefix)) || managementOperation.test(value.name) && !recordedAssetSettings)) {
      throw new TypeError('Management, destructive and external publication tools require separate permissions.');
    }
    names.add(value.name);
    return Object.freeze({ name: value.name, domain: value.domain, effect: value.effect });
  });
  if (BASE_PLANNING_TOOLS.some(name => !names.has(name))) throw new TypeError('Creative access retains all seven planning tools.');
  return Object.freeze({ descriptors: Object.freeze(entries),
    toolNames: Object.freeze(entries.map(value => value.name)),
    mutationTools: Object.freeze(entries.filter(value => value.effect !== 'read').map(value => value.name)) });
}

const creativeDomainForCapability = Object.freeze({ 'assets-read': 'assets', 'assets-content': 'assets',
  'image-create': 'image', 'image-edit': 'image-edit', 'video-create': 'video', 'music-create': 'music', 'voice-use': 'voice' });
export const CREATIVE_TOOL_REGISTRY = createCreativeToolRegistry([
  ...BASE_PLANNING_TOOLS.map(name => ({ name, domain: 'planning', effect: 'read' })),
  ...LEGACY_MCP_CAPABILITIES.flatMap(value => value.toolNames.map(name => ({ name, domain: creativeDomainForCapability[value.id],
    effect: value.mutationTools.includes(name) ? name.endsWith('_save') ? 'save' : 'create' : 'read' }))),
  // Add future, reviewed creative operations here. Keep the creative scope
  // unchanged; leave the legacy capability tool lists above fixed.
  // Sound effects: the Music Composer's Stable Audio 3 recipe behind its own tools.
  { name: 'awiw_sfx_catalog', domain: 'sfx', effect: 'read' }, { name: 'awiw_sfx_job_get', domain: 'sfx', effect: 'read' },
  { name: 'awiw_sfx_generate', domain: 'sfx', effect: 'create' }, { name: 'awiw_sfx_save', domain: 'sfx', effect: 'save' },
]);
export const MCP_CAPABILITIES = Object.freeze([...LEGACY_MCP_CAPABILITIES,
  entry(CREATIVE_CAPABILITY, 'Use AWIW creative features', CREATIVE_SCOPE,
    [...CREATIVE_TOOL_REGISTRY.toolNames.filter(name => !BASE_PLANNING_TOOLS.includes(name))], [...CREATIVE_TOOL_REGISTRY.mutationTools]),
  // Full app tools come directly from the implemented factories. Counts and
  // names are resolved by permission-catalog, never a frozen grant whitelist.
  entry(APP_CAPABILITY, 'Use all AWIW features', APP_SCOPE, [], []),
]);
export const MCP_CAPABILITY_IDS = Object.freeze(MCP_CAPABILITIES.map(value => value.id));

export function normalizeMcpCapabilities(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MCP_CAPABILITIES.length
    || value.some(id => typeof id !== 'string' || !MCP_CAPABILITY_IDS.includes(id))
    || new Set(value).size !== value.length || value.some(id => [CREATIVE_CAPABILITY, APP_CAPABILITY].includes(id)) && value.length !== 1) throw new TypeError('Use supported, distinct MCP capabilities; broad permissions cannot be mixed with other scopes.');
  return MCP_CAPABILITY_IDS.filter(id => value.includes(id));
}

// Factories reuse their existing operation families. Authorization retains the
// original cap IDs, so an old token is never upgraded to the creative scope.
export function expandMcpCapabilities(value) {
  const selected = normalizeMcpCapabilities(value);
  if (selected.includes(APP_CAPABILITY)) return [CREATIVE_CAPABILITY, ...LEGACY_MCP_CAPABILITY_IDS];
  return selected.includes(CREATIVE_CAPABILITY) ? [...LEGACY_MCP_CAPABILITY_IDS] : selected;
}

export function scopesForCapabilities(value) {
  const selected = normalizeMcpCapabilities(value);
  return MCP_CAPABILITIES.filter(entry => selected.includes(entry.id)).map(entry => entry.scope);
}

// Unknown scopes remain the OAuth owner's concern. They never become a
// capability here, and therefore cannot expose an unregistered operation.
export function capabilitiesFromScopes(value) {
  const scopes = typeof value === 'string' ? value.split(/\s+/).filter(Boolean) : value;
  if (!Array.isArray(scopes) || scopes.some(scope => typeof scope !== 'string')) throw new TypeError('Use MCP scope names.');
  return normalizeMcpCapabilities(MCP_CAPABILITIES.filter(entry => scopes.includes(entry.scope)).map(entry => entry.id));
}

export function partnerToolNames(value, { creativeRegistry = CREATIVE_TOOL_REGISTRY, tools } = {}) {
  const selected = normalizeMcpCapabilities(value);
  if (selected.includes(APP_CAPABILITY)) {
    if (!Array.isArray(tools)) throw new TypeError('Full app tool names require the implemented factory catalog.');
    return tools.map(tool => tool.name);
  }
  if (selected.includes(CREATIVE_CAPABILITY)) return [...createCreativeToolRegistry(creativeRegistry.descriptors).toolNames];
  return [...new Set([...BASE_PLANNING_TOOLS,
    ...MCP_CAPABILITIES.filter(entry => selected.includes(entry.id)).flatMap(entry => entry.toolNames)])];
}

export function partnerMutationToolNames(value, { creativeRegistry = CREATIVE_TOOL_REGISTRY, tools } = {}) {
  const selected = normalizeMcpCapabilities(value);
  if (selected.includes(APP_CAPABILITY)) {
    if (!Array.isArray(tools)) throw new TypeError('Full app mutations require the implemented factory catalog.');
    return tools.filter(tool => tool.annotations?.readOnlyHint === false).map(tool => tool.name);
  }
  if (selected.includes(CREATIVE_CAPABILITY)) return [...createCreativeToolRegistry(creativeRegistry.descriptors).mutationTools];
  return [...new Set(MCP_CAPABILITIES.filter(entry => selected.includes(entry.id)).flatMap(entry => entry.mutationTools))];
}
