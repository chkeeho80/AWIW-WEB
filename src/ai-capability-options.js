// Shared presentation for one creative permission; existing feature grants
// remain readable so polling never upgrades or discards an approval.
export const CREATIVE_CAPABILITY = 'creative-use';
export const CREATIVE_SCOPE = 'awiw:creative:use';
export const APP_CAPABILITY = 'app-use';
export const APP_SCOPE = 'awiw:app:use';
const definitions = [
  ['assets-read', 'awiw:assets:read', 3, 'Search and reuse asset settings', '자산 검색·정보·설정 재사용'],
  ['assets-content', 'awiw:assets:content', 1, 'View selected image previews', '선택한 이미지 미리보기'],
  ['image-create', 'awiw:image:create', 4, 'Image generation and saving', '이미지 생성·저장'],
  ['image-edit', 'awiw:image:edit', 4, 'Image editing and saving', '이미지 편집·저장'],
  ['video-create', 'awiw:video:create', 4, 'Video generation and saving', '영상 생성·저장'],
  ['music-create', 'awiw:music:create', 4, 'Music generation and saving', '음악 생성·저장'],
  ['voice-use', 'awiw:voice:use', 4, 'Voice generation and transcription', '음성 생성·받아쓰기'],
  [CREATIVE_CAPABILITY, CREATIVE_SCOPE, undefined, 'Use AWIW creative tools', 'AWIW 창작 기능 사용'],
  [APP_CAPABILITY, APP_SCOPE, undefined, 'Use all AWIW features', 'AWIW 전체 기능 사용'],
];
export const AI_TOOL_CAPABILITIES = Object.freeze(definitions.map(([id, scope, toolCount, en, ko]) => Object.freeze({ id, scope, ...(toolCount === undefined ? {} : { toolCount }), en, ko })));
export const AI_TOOL_CAPABILITY_IDS = Object.freeze(AI_TOOL_CAPABILITIES.map(value => value.id));
export const AI_TOOL_SCOPES = Object.freeze(AI_TOOL_CAPABILITIES.map(value => value.scope));
const validCount = value => Number.isSafeInteger(value) && value >= 1 && value <= 10000;
const distinctIds = value => Array.isArray(value) && value.length <= AI_TOOL_CAPABILITY_IDS.length
  && value.every(id => AI_TOOL_CAPABILITY_IDS.includes(id)) && new Set(value).size === value.length
  && (!value.some(id => [CREATIVE_CAPABILITY, APP_CAPABILITY].includes(id)) || value.length === 1);
export const canonicalCapabilities = value => {
  if (!distinctIds(value)) throw new TypeError('Invalid tool permissions.');
  return AI_TOOL_CAPABILITY_IDS.filter(id => value.includes(id));
};
export const sameCapabilities = (left, right) => canonicalCapabilities(left).join(',') === canonicalCapabilities(right).join(',');
export function capabilityToolCount(value, permissions) {
  const selected = canonicalCapabilities(value);
  if (permissions && sameCapabilities(selected, permissions.selected)) return permissions.toolCount;
  if (selected.some(id => [CREATIVE_CAPABILITY, APP_CAPABILITY].includes(id))) {
    const count = permissions?.available.find(item => item.id === selected[0])?.toolCount;
    if (!validCount(count)) throw new TypeError('Unified tool count must come from the server.');
    return 7 + count;
  }
  // Legacy scopes keep their original additional-tool convention. Creative
  // totals are supplied by the server rather than a frozen UI tool list.
  return 7 + AI_TOOL_CAPABILITIES.filter(item => selected.includes(item.id)).reduce((total, item) => total + item.toolCount, 0);
}
export const capabilityLabels = (value, tr) => AI_TOOL_CAPABILITIES.filter(item => value.includes(item.id)).map(item => tr(item.en, item.ko)).join(' · ');
export const capabilitiesForScopes = value => canonicalCapabilities(AI_TOOL_CAPABILITIES.filter(item => value.includes(item.scope)).map(item => item.id));
export const hasCreativePermission = value => value.includes(CREATIVE_CAPABILITY);
export const hasAppPermission = value => value.includes(APP_CAPABILITY);
export const hasAuthoringPermission = value => hasAppPermission(value) || hasCreativePermission(value);
export const hasCreativeOption = permissions => permissions.available.some(item => item.id === CREATIVE_CAPABILITY);
export const hasAppOption = permissions => permissions.available.some(item => item.id === APP_CAPABILITY);
export const requestedCapabilitiesAllowed = (requested, selected) => hasAppPermission(selected)
  || !hasAppPermission(requested) && (hasCreativePermission(selected) || requested.every(id => selected.includes(id)));
export function savedPermissionSummary(permissions, tr) {
  const current = hasAppPermission(permissions.selected) ? tr('Use all AWIW features', 'AWIW 전체 기능 사용')
    : hasCreativePermission(permissions.selected) ? tr('Use AWIW creative tools · full app access not selected', '기존 창작 기능 사용 · 전체 앱 권한 미선택')
    : permissions.selected.length ? tr('Legacy permissions kept · creative access is not selected', '기존 기능별 권한 유지 · 창작 통합 권한 미선택')
      : tr('planning queries only', '기획용 조회만');
  return tr('Saved: ' + permissions.toolCount + ' tools · ' + current, '저장됨: 도구 ' + permissions.toolCount + '개 · ' + current);
}

export function readToolPermissions(value, legacyImage = false) {
  if (value === undefined) return { supported: false, configured: false, selected: legacyImage ? ['image-create'] : [],
    available: AI_TOOL_CAPABILITIES.filter(item => item.id === 'image-create'), toolCount: legacyImage ? 11 : 7 };
  if (!value || typeof value.configured !== 'boolean' || !distinctIds(value.selected) || !Array.isArray(value.available)
    || value.available.length > AI_TOOL_CAPABILITIES.length) throw new TypeError('Invalid tool permissions.');
  const available = [];
  for (const item of value.available) {
    const known = AI_TOOL_CAPABILITIES.find(entry => entry.id === item?.id);
    if (!known || available.some(value => value.id === item.id) || item.scope !== known.scope || !validCount(item.toolCount)) throw new TypeError('Invalid tool permissions.');
    available.push({ ...known, toolCount: item.toolCount });
  }
  if (value.selected.some(id => !available.some(item => item.id === id)) || value.profile !== undefined && value.profile !== 'partner'
    || value.toolCount !== undefined && !validCount(value.toolCount)) throw new TypeError('Invalid tool permissions.');
  const selected = canonicalCapabilities(value.selected);
  if (hasAuthoringPermission(selected) && value.toolCount === undefined) throw new TypeError('Unified tool totals must come from the server.');
  const toolCount = value.toolCount ?? capabilityToolCount(selected);
  if (!hasAuthoringPermission(selected) && toolCount !== capabilityToolCount(selected)) throw new TypeError('Invalid legacy tool total.');
  return { supported: true, configured: value.configured, selected, available, toolCount };
}

export function renderToolPermissionOptions(prefix, tr) {
  return '<label class="settings-row" data-' + prefix + '-capability-row="' + APP_CAPABILITY + '"><span>' + tr('Use all AWIW features', 'AWIW 전체 기능 사용') + '<small>' + tr('Use current and future AWIW features through this connection, including local console commands. Selected assets, authoring information and task data may be sent to the AI service. Confirm deletion, installation, downloads and external uploads in your chat service when it requests approval; no second AWIW click is needed. The service controls Ask/Always allow and whether a prompt appears. Existing permissions stay unchanged until you select and approve full app access.', '이 연결에서 로컬 콘솔 명령을 포함한 현재 및 앞으로 제공되는 AWIW 전체 기능을 사용합니다. 선택한 자산·제작 정보·작업 정보가 AI 서비스로 전달될 수 있습니다. 삭제·설치·다운로드·외부 업로드는 채팅 서비스가 확인을 요청할 때 허용하며 AWIW에서 다시 누르지 않습니다. 매번 확인·항상 허용과 확인창 표시는 해당 서비스의 정책을 따릅니다. 전체 앱 권한을 직접 선택하고 승인하기 전까지 기존 권한은 유지됩니다.') + '</small></span><input id="' + prefix + '-capability-' + APP_CAPABILITY + '" data-' + prefix + '-capability="' + APP_CAPABILITY + '" type="checkbox" disabled></label>';
}

export function patchToolPermissionOptions(root, prefix, { selected, available, disabled }) {
  const input = root?.querySelector('[data-' + prefix + '-capability="' + APP_CAPABILITY + '"]');
  if (input) { input.checked = hasAppPermission(selected); input.disabled = disabled || !available.some(item => item.id === APP_CAPABILITY); }
}

export function changeCapability(selected, id, enabled, original = []) {
  if (!AI_TOOL_CAPABILITY_IDS.includes(id)) throw new TypeError('Invalid tool permission.');
  if (id === APP_CAPABILITY) return enabled ? [APP_CAPABILITY] : hasAppPermission(original) ? [] : canonicalCapabilities(original);
  if (id === CREATIVE_CAPABILITY) return enabled ? [CREATIVE_CAPABILITY] : hasCreativePermission(original) ? [] : canonicalCapabilities(original);
  return canonicalCapabilities(enabled ? [...new Set([...selected, id])] : selected.filter(value => value !== id));
}
