import { getLocale } from './i18n.js';
import { arrangeRemoteAiConnection } from './settings-layout-v2.js';
import { readToolPermissions, sameCapabilities, renderToolPermissionOptions, patchToolPermissionOptions, changeCapability,
  capabilityLabels, capabilityToolCount, capabilitiesForScopes, AI_TOOL_SCOPES, hasCreativePermission, hasAppPermission, hasAuthoringPermission, hasAppOption,
  requestedCapabilitiesAllowed, savedPermissionSummary } from './ai-capability-options.js';

const ENDPOINT = '/api/ai-connections/remote';
const STATES = new Set(['stopped', 'starting', 'ready', 'stopping', 'error']);
const ACTIVE = new Set(['starting', 'ready', 'stopping']);
const PROVIDERS = new Set(['quick', 'tailscale']);
const APPROVAL_ID = /^[A-Za-z0-9_-]{8,128}$/;
const PREPARATION_STAGES = new Set(['idle', 'tunnel', 'dns', 'https', 'ready', 'stopping', 'error']);
const PREPARATION_TIMES = ['startedAt', 'stageStartedAt', 'deadlineAt', 'tunnelConnectedAt', 'dnsReadyAt', 'httpsReadyAt', 'dnsCheckedAt', 'httpsCheckedAt'];
const EXIT_REASONS = new Set(['remote_tailscale_exited', 'remote_client_exited', 'remote_spawn_failed', 'remote_tailscale_permission_required',
  'remote_tailscale_login_required', 'remote_tailscale_status_unavailable', 'remote_tailscale_identity_changed', 'remote_tailscale_port_in_use']);
const EXIT_SIGNALS = new Set(['SIGTERM', 'SIGINT', 'SIGKILL', 'SIGHUP', 'SIGBREAK', 'SIGABRT', 'SIGSEGV', 'SIGILL', 'SIGFPE', 'SIGQUIT']);
const WEB_SERVICES = Object.freeze({
  claude: { name: 'Claude', title: 'Claude web', connectors: 'https://claude.ai/customize/connectors', guide: 'https://claude.com/docs/connectors/custom/add-unlisted', authentication: 'https://claude.com/docs/connectors/building/authentication' },
  gemini: { name: 'Gemini', title: 'Gemini web', connectors: 'https://gemini.google.com/customize/connectors', guide: 'https://support.google.com/gemini/answer/17209137?hl=en', appEntryToolCount: 7 },
  grok: { name: 'Grok', title: 'Grok web', connectors: 'https://grok.com/connectors', guide: 'https://docs.x.ai/grok/connectors', appEntryToolCount: 7 },
});

export function createRemoteAiConnectionSettings({ pollIntervalMs = 2500, discoveryIntervalMs = 5000, service = 'claude', onStatus = () => {} } = {}) {
  if (!Object.hasOwn(WEB_SERVICES, service)) throw new TypeError('Choose a supported web service.');
  let serviceId = service;
  const webService = () => WEB_SERVICES[serviceId];
  const tr = (en, ko) => (getLocale() === 'ko' ? ko : en).replaceAll('{service}', webService().name);
  const serviceCopies = new Map();
  const serviceCopy = (key, en, ko) => { serviceCopies.set(key, [en, ko]); return `<span data-remote-service-copy="${key}">${tr(en, ko)}</span>`; };
  let root = null, epoch = 0, sequence = 0, snapshot = null, loading = false, busy = '', timer = null;
  let consent = false, error = '', feedback = '', feedbackAction = '';
  let approvalStatusConfirmed = false;
  let providerDraft = 'quick', rememberDraft = false, autoStartDraft = false, imageDraft = false, configurationEdited = false;
  let toolDraft = [], toolPermissions = readToolPermissions(undefined);
  let visible = true, observeSummary = false, observedDocument = null, observedWindow = null, discoveryAttempts = 0;
  const approvalRows = new Map();
  const pending = new Set();
  const statusRequests = new Set();
  const find = selector => root?.querySelector(selector);
  const current = token => Boolean(root && token === epoch);
  const active = () => ACTIVE.has(snapshot?.runtime.state) || snapshot?.runtime.recovery?.pending === true;
  const canObserve = () => Boolean(root && visible && root.isConnected && root.ownerDocument.visibilityState !== 'hidden');
  // The Settings target list observes this shared transport even while another
  // target is selected. This read-only mode never enables hidden actions.
  const canRead = () => Boolean(root && (visible || observeSummary) && root.isConnected && root.ownerDocument.visibilityState !== 'hidden');
  const discovering = () => providerDraft === 'tailscale' && snapshot?.supported && !snapshot.tailscale.ready;
  const configuration = () => snapshot?.configuration || { provider: 'quick', rememberApproval: false, autoStart: false };
  const serviceEvidence = () => snapshot?.serviceEvidence?.[serviceId];
  const partnerEnabled = () => toolPermissions.supported ? toolPermissions.configured || toolPermissions.selected.length > 0 : Boolean(configuration().allowImageGeneration);
  const changed = () => providerDraft !== configuration().provider || rememberDraft !== configuration().rememberApproval || autoStartDraft !== configuration().autoStart
    || (toolPermissions.supported ? !sameCapabilities(toolDraft, toolPermissions.selected) : imageDraft !== Boolean(configuration().allowImageGeneration));
  const setText = (selector, value) => { const element = find(selector); if (element && element.textContent !== String(value ?? '')) element.textContent = value ?? ''; };
  const setNote = (selector, value) => { setText(selector, value); const element = find(selector); if (element) element.hidden = !value; };
  const setDisabled = (action, value) => { const element = find(`[data-remote-action="${action}"]`); if (element) element.disabled = value; };
  const appToolSummary = (count, { prefix = '' } = {}) => webService().appEntryToolCount
    ? tr(`${prefix}${webService().appEntryToolCount} entry tools · ${count} AWIW functions`, `${prefix}진입 도구 ${webService().appEntryToolCount}개 · AWIW 기능 ${count}개`)
    : tr(`${prefix}${count} tools`, `${prefix}도구 ${count}개`);

  function patchServiceGuide() {
    setText('[data-remote-service-title]', webService().title);
    const mode = find('[data-remote-service-mode]'); if (mode) mode.dataset.mode = serviceId === 'gemini' ? 'spark' : 'https';
    setText('[data-remote-service-mode]', serviceId === 'gemini' ? tr('Spark · Tasks mode · @AWIW', 'Spark · 작업 모드 · @AWIW') : tr('HTTPS connection · OAuth approval', 'HTTPS 연결 · OAuth 승인'));
    for (const [key, copy] of serviceCopies) setText(`[data-remote-service-copy="${key}"]`, tr(...copy));
    for (const [selector, href] of [['[data-remote-service-connectors]', webService().connectors], ['[data-remote-service-guide]', webService().guide], ['[data-remote-service-authentication]', webService().authentication]]) {
      const link = find(selector);
      if (!link) continue;
      link.hidden = !href;
      if (href && link.getAttribute('href') !== href) link.href = href;
    }
    // Claude's plan limits and registration controls do not describe Grok.
    const plan = find('[data-remote-partner-plan]'); if (plan) plan.hidden = serviceId !== 'claude';
    const steps = root?.querySelectorAll('.ai-remote-registration-steps > li');
    const authenticationStep = serviceId === 'gemini'
      ? tr('In Gemini, open Customise → Connectors → Custom apps. Keep an existing AWIW connector at the same URL; otherwise add the server URL and follow its sign-in flow. Review the matching OAuth request in AWIW when prompted.', 'Gemini의 맞춤설정 → 커넥터 → 맞춤 앱에서 등록하세요. 같은 주소의 AWIW가 있으면 유지하고, 없으면 서버 주소를 추가한 뒤 로그인 안내를 따르세요. 요청이 나타나면 AWIW에서 해당 OAuth 권한을 확인하세요.')
      : serviceId === 'grok'
      ? tr('Enter a name and the server URL, then choose Add Connector. Grok opens OAuth automatically. Leave that page open and return to AWIW to review the request.', '이름과 서버 주소를 입력하고 Add Connector를 누르세요. Grok이 OAuth 화면을 자동으로 엽니다. 해당 페이지를 열어둔 채 AWIW로 돌아와 요청을 확인하세요.')
      : tr('For OAuth / Sign in, choose “Sign in now” and “Automatically register (DCR)”, then connect. Leave the OAuth page open and return to AWIW.', 'OAuth / Sign in 인증에서는 ‘지금 로그인’과 ‘자동으로 등록(DCR)’을 선택하고 연결하세요. OAuth 페이지를 열어둔 채 AWIW로 돌아오세요.');
    if (steps?.[1] && steps[1].textContent !== authenticationStep) steps[1].textContent = authenticationStep;
  }

  function render() {
    return `<div class="settings-provider-status"><div><strong data-remote-service-title>${webService().title}</strong><p data-remote-service-mode data-mode="${serviceId === 'gemini' ? 'spark' : 'https'}">${serviceId === 'gemini' ? tr('Spark · Tasks mode · @AWIW', 'Spark · 작업 모드 · @AWIW') : tr('HTTPS connection · OAuth approval', 'HTTPS 연결 · OAuth 승인')}</p></div><span class="settings-state" data-remote-status role="status">${tr('Loading…', '불러오는 중…')}</span></div>
      <div class="settings-region-feedback"><p class="notice warning" data-remote-error role="alert" hidden></p><p class="notice" data-remote-feedback role="status" hidden></p></div>
      <div class="settings-region-body">
        <div class="settings-section"><p class="settings-field-note">${serviceCopy('guide-1', 'Connect {service} web to local AWIW. Choose an address type below, register the MCP server URL in {service}, and approve its OAuth request here. Verify actual tool calls in {service}.', '{service} 웹을 로컬 AWIW에 연결합니다. 아래에서 주소 방식을 선택하고 MCP 서버 주소를 {service}에 등록한 뒤, 이 화면에서 OAuth 요청을 승인하세요. 실제 도구 호출은 {service}에서 확인합니다.')}</p><p class="settings-field-note muted">${tr('Shares 7 read-only planning tools by default. Choose Use all AWIW features below to authorize app functions through the same connection. Existing approvals keep their original permissions. Director remains on hold.', '기획용 조회 도구 7개를 기본 제공합니다. 아래에서 AWIW 전체 기능 사용을 선택하고 같은 연결에서 앱 기능을 허용하세요. 기존 승인은 원래 권한을 유지합니다. 디렉터는 계속 보류합니다.')}</p><p class="settings-field-note muted">${tr('Claude and Grok share this HTTPS connection, tool settings and saved approval store. Switching this guide does not change or reconnect either service. Each service has its own OAuth approval.', 'Claude와 Grok은 이 HTTPS 연결·도구 설정·승인 저장소를 공유합니다. 안내를 전환해도 설정이나 기존 연결은 바뀌지 않습니다. 각 서비스의 OAuth 승인은 별도로 진행합니다.')}</p><p class="settings-field-note muted" data-remote-unsupported hidden>${serviceCopy('guide-2', 'The {service} web connection runtime is not supported on this system. Local MCP configuration is still available.', '이 시스템에서는 {service} 웹 연결 런타임을 지원하지 않습니다. 로컬 MCP 설정은 사용할 수 있습니다.')}</p></div>
        <section class="settings-section ai-remote-next-step" aria-labelledby="ai-remote-next-title"><span class="settings-field-note muted">${tr('Next step', '다음 단계')}</span><h3 id="ai-remote-next-title" data-remote-next-title></h3><p class="settings-field-note" data-remote-next-note role="status"></p><button type="button" class="button" data-remote-guide-target hidden></button></section>
        <section class="settings-section"><h3>1. ${tr('Choose the connection', '연결 방식 선택')}</h3><label class="field" for="ai-remote-provider"><span>${tr('Address type', '접속 주소 방식')}</span><select id="ai-remote-provider" disabled><option value="quick">${tr('Temporary · Cloudflare Quick Tunnel', '임시 주소 · Cloudflare Quick Tunnel')}</option><option value="tailscale">${tr('Keep the same address · Tailscale Funnel', '같은 주소 유지 · Tailscale Funnel')}</option></select></label>
          <div data-remote-quick-setup><p class="settings-field-note muted">${tr('Reuses cloudflared included in the verified official tunnel-client distribution shared with the ChatGPT connection. Installation and startup happen only when you request them.', 'ChatGPT 연결과 공유하는 검증된 공식 tunnel-client 배포의 cloudflared를 재사용합니다. 설치와 시작은 직접 요청할 때만 실행합니다.')}</p><div class="ai-connection-toolbar"><span class="settings-field-note" data-remote-client-status></span><button type="button" class="button" data-remote-action="install" disabled>${tr('Install shared runtime', '공용 런타임 설치')}</button></div><div class="ai-client-progress" data-remote-progress-wrap hidden><progress data-remote-progress max="100"></progress><span data-remote-progress-label role="status"></span></div></div>
          <div data-remote-tailscale-setup hidden><p class="settings-field-note muted">${serviceCopy('guide-3', 'Install Tailscale once, sign in from its taskbar app, and enable Funnel for this PC. AWIW then uses its HTTPS address without a separate domain. {service} does not need to join your Tailscale network.', 'Tailscale을 한 번 설치하고 작업 표시줄의 Tailscale 앱에서 로그인한 뒤 이 PC에서 Funnel을 허용하세요. 별도 도메인 없이 해당 HTTPS 주소를 사용하며, {service}를 Tailscale 네트워크에 가입시킬 필요는 없습니다.')}</p><dl class="settings-facts ai-remote-tailscale-facts"><div><dt>${tr('Tailscale', 'Tailscale')}</dt><dd data-remote-tailscale-status></dd></div><div><dt>${tr('This PC’s address', '이 PC의 주소')}</dt><dd><code data-remote-tailscale-host></code></dd></div></dl><p class="settings-field-note settings-check-error" data-remote-tailscale-error hidden></p><p class="settings-field-note" data-remote-tailscale-permission-help hidden></p><div class="ai-connection-links"><a data-remote-tailscale-permission target="_blank" rel="noopener noreferrer" hidden>${tr('Allow HTTPS / Funnel for this PC', '이 PC의 HTTPS / Funnel 허용')}</a><a href="https://tailscale.com/download" target="_blank" rel="noopener noreferrer">${tr('Install Tailscale', 'Tailscale 설치')}</a><a href="https://tailscale.com/docs/features/tailscale-funnel" target="_blank" rel="noopener noreferrer">${tr('Funnel setup guide', 'Funnel 설정 안내')}</a></div><div class="ai-remote-storage-options"><label class="settings-row"><span>${serviceCopy('guide-4', 'Save external-service approvals on this PC', '이 PC에 외부 서비스 승인 저장')}<small>${tr('Protects OAuth registration and approval on this Windows account so the same connection can resume after restarting AWIW. Approved access can be renewed for up to 30 days; after expiry, sign in and approve again. Turning this off stops restoring it; use Revoke below to delete saved access.', 'OAuth 등록·승인을 이 Windows 계정에 보호해 저장하고 AWIW 재시작 후 같은 연결에 복원합니다. 승인한 접근은 최대 30일 동안 갱신할 수 있으며, 만료 후에는 다시 로그인·승인해야 합니다. 끄면 저장한 정보를 복원하지 않으며, 삭제는 아래의 승인 해제를 사용하세요.')}</small></span><input id="ai-remote-remember-approval" type="checkbox" disabled></label><label class="settings-row"><span>${tr('Connect when AWIW starts', 'AWIW 시작 시 연결')}<small>${serviceCopy('guide-5', 'Auto-starts Tailscale and retries interrupted sharing at 5/15/30/60/120 s; Stop cancels retries and new access still needs approval.', 'Tailscale을 자동 시작하고 끊기면 5·15·30·60·120초 뒤 재시도하며, 중지를 누르면 취소되고 새 접근은 별도 승인이 필요합니다.')}</small></span><input id="ai-remote-auto-start" type="checkbox" disabled></label></div></div>
          <h3>${serviceCopy('guide-6', '{service} tool permissions', '{service} 도구 권한')}</h3><p class="settings-field-note muted" data-remote-tool-help>${tr('Use one creative permission for this connection. Model and environment queries stay available. Choosing creative access requires a new OAuth approval; existing approvals are not upgraded automatically.', '이 연결에서 창작 기능을 하나의 권한으로 사용합니다. 모델·환경 조회는 기본 제공됩니다. 창작 통합 권한은 새 OAuth 승인이 필요하며 기존 승인이 자동으로 확장되지는 않습니다.')}</p>${renderToolPermissionOptions('ai-remote', tr)}<p class="settings-field-note" data-remote-tool-status></p>
          <div class="ai-connection-toolbar"><button type="button" class="button primary" data-remote-action="configure" disabled>${tr('Save connection settings', '연결 설정 저장')}</button><span class="settings-field-note" data-remote-dirty role="status"></span></div><p class="settings-field-note muted" data-remote-configuration-help></p></section>
        <section class="settings-section"><h3 data-remote-start-title>2. ${tr('Start a temporary connection', '임시 연결 시작')}</h3><p class="settings-field-note muted" data-remote-start-help>${serviceCopy('guide-7', 'Cloudflare Quick Tunnel needs no Cloudflare account or domain. Closing the browser does not change the address while AWIW keeps running. Stopping the connection or restarting AWIW creates a new address and discards its approvals; register and approve again in {service}.', 'Cloudflare Quick Tunnel은 Cloudflare 계정이나 도메인 없이 사용합니다. AWIW가 실행 중이면 브라우저를 닫아도 주소는 유지됩니다. 연결 중지 후 재시작하거나 AWIW를 재시작하면 주소가 바뀌고 승인이 폐기되므로 {service}에서 다시 등록·승인해야 합니다.')}</p><label class="settings-row ai-remote-consent"><span><span data-remote-consent-label>${tr('I agree to expose 7 read-only tools through Cloudflare', 'Cloudflare를 통해 조회 도구 7개를 외부에 연결하는 데 동의합니다')}</span><small data-remote-consent-help>${tr('Only clients explicitly approved here may call the tools. Keep AWIW running and stop the connection when finished.', '여기에서 직접 승인한 클라이언트만 도구를 호출할 수 있습니다. 사용하는 동안 AWIW를 실행하고 사용 후 연결을 중지하세요.')}</small></span><input id="ai-remote-consent" type="checkbox" disabled></label><ol class="ai-remote-preparation" aria-label="${tr('HTTPS connection preparation', 'HTTPS 연결 준비 단계')}"><li data-remote-step="tunnel"><strong>${tr('Tunnel connection', '터널 연결')}</strong><span data-remote-step-status="tunnel"></span></li><li data-remote-step="dns"><strong>${tr('DNS ready', 'DNS 준비')}</strong><span data-remote-step-status="dns"></span></li><li data-remote-step="https"><strong>${tr('HTTPS response', 'HTTPS 응답')}</strong><span data-remote-step-status="https"></span></li></ol><p class="settings-field-note" data-remote-preparation-note role="status"></p><p class="settings-field-note muted" data-remote-preparation-time aria-live="off" hidden></p></section>
        <section class="settings-section"><h3>3. ${serviceCopy('guide-8', 'Register and approve in {service}', '{service}에 등록하고 승인')}</h3><label class="field ai-remote-url-label"><span>${tr('Read-only MCP server URL · 7 tools', '조회용 MCP 서버 주소 · 도구 7개')}</span><code class="ai-remote-url" data-remote-url>${tr('Start the connection to get a URL.', '연결을 시작하면 주소가 표시됩니다.')}</code></label><div class="ai-connection-toolbar"><button type="button" class="button" data-remote-action="copy-url" disabled>${tr('Copy URL', '주소 복사')}</button></div><div data-remote-image-connection hidden><label class="field ai-remote-url-label"><span data-remote-partner-url-label>${tr('Image MCP server URL · 11 tools', '이미지용 MCP 서버 주소 · 도구 11개')}</span><code class="ai-remote-url" data-remote-image-url></code></label><div class="ai-connection-toolbar"><button type="button" class="button" data-remote-action="copy-image-url" disabled>${tr('Copy image URL', '이미지 주소 복사')}</button></div><p class="settings-field-note" data-remote-partner-register>${serviceCopy('guide-9', 'Add this as a separate {service} connector for image creation. Keep the existing read-only connector; its approval does not permit image generation. Approve the new image permission request below.', '이미지 생성을 원할 때 이 주소를 별도 {service} 커넥터로 추가하세요. 기존 조회 커넥터는 유지되며, 기존 승인으로는 이미지를 생성할 수 없습니다. 아래에서 새 이미지 권한 요청을 따로 승인하세요.')}</p><p class="settings-field-note muted" data-remote-image-approval></p><p class="settings-field-note muted" data-remote-partner-plan>${serviceCopy('guide-10', '{service} may limit the number of custom connectors for your plan. If only one is allowed, you can choose to replace its registration with the image URL; image access includes the read-only tools. AWIW does not remove or replace your {service} connector automatically.', '{service} 요금제에 따라 커스텀 커넥터 수가 제한될 수 있습니다. 1개만 허용되면 기존 등록을 이미지 주소로 교체해 조회와 이미지 도구를 함께 사용할 수 있습니다. AWIW가 {service} 커넥터를 자동으로 삭제하거나 교체하지는 않습니다.')}</p></div><ol class="ai-remote-registration-steps settings-field-note"><li>${serviceCopy('guide-11', 'Copy this URL, open {service} connectors below, and add a custom connector. If an existing connector already uses this URL, reuse it.', '주소를 복사하고 아래 {service} 커넥터를 열어 사용자 지정 커넥터에 등록하세요. 이미 같은 주소의 커넥터가 있으면 그대로 사용하세요.')}</li><li>${tr('For OAuth / Sign in, choose “Sign in now” and “Automatically register (DCR)”, then connect. Leave the OAuth page open and return to AWIW.', 'OAuth / Sign in 인증에서는 ‘지금 로그인’과 ‘자동으로 등록(DCR)’을 선택하고 연결하세요. OAuth 페이지를 열어둔 채 AWIW로 돌아오세요.')}</li><li>${serviceCopy('guide-12', 'Review the matching request below, approve it, then return to {service} to finish connecting. No access key needs to be copied.', '아래에서 해당 요청의 권한을 확인하고 승인한 다음 {service}로 돌아가 연결을 완료하세요. 접속키를 복사할 필요는 없습니다.')}</li></ol><p class="settings-field-note muted" data-remote-call-help>${serviceCopy('guide-13', 'Then check that {service} lists the 7 tools and make a read-only call. HTTPS readiness, OAuth approval and a successful tool call are separate checks; approval alone does not confirm a {service} call.', '연결 후 {service}에서 도구 7개가 보이는지 확인하고 조회 도구를 호출하세요. HTTPS 준비·OAuth 승인·실제 도구 호출은 별도 확인 단계이며, 승인만으로 {service} 호출이 확인되지는 않습니다.')}</p><div class="ai-connection-links"><a data-remote-service-connectors href="${webService().connectors}" target="_blank" rel="noopener noreferrer">${serviceCopy('guide-14', 'Open {service} connectors', '{service} 커넥터 열기')}</a><a data-remote-service-guide href="${webService().guide}" target="_blank" rel="noopener noreferrer">${serviceCopy('guide-15', '{service} setup guide', '{service} 등록 안내')}</a><a data-remote-service-authentication href="${webService().authentication || webService().guide}" target="_blank" rel="noopener noreferrer">${serviceCopy('guide-16', '{service} authentication', '{service} 인증 안내')}</a><a href="https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/" target="_blank" rel="noopener noreferrer">${tr('Quick Tunnel guide', 'Quick Tunnel 안내')}</a></div></section>
        <section class="settings-section" aria-labelledby="ai-remote-approval-title"><h3 id="ai-remote-approval-title">4. ${tr('OAuth approval requests', 'OAuth 연결 승인 요청')}</h3><p class="settings-field-note muted">${serviceCopy('guide-17', 'Approve only the request you just started in {service}. The client name is supplied by the requesting app; check its callback address and exact permission scope.', '방금 {service}에서 시작한 요청인지 확인하고 승인하세요. 클라이언트 이름은 요청 앱이 제공하는 값이므로 돌아갈 주소와 정확한 권한 범위도 확인하세요.')}</p><p class="settings-field-note" data-remote-approval-empty role="status"></p><div class="ai-remote-approvals" data-remote-approvals></div></section>
        <section class="settings-section" data-remote-retention-section hidden><h3>${serviceCopy('guide-18', 'Saved external-service access', '저장한 외부 서비스 접근 권한')}</h3><p class="settings-field-note muted" data-remote-retention-note></p><div class="ai-connection-toolbar"><button type="button" class="button" data-remote-action="forget" disabled>${serviceCopy('guide-19', 'Revoke all saved external-service approvals', '저장한 외부 서비스 승인 모두 해제')}</button></div><p class="settings-field-note muted">${serviceCopy('guide-20', 'Stop the shared connection first. Revoking removes all saved external-service access on this PC, including Claude and Grok, and requires each service to approve again. It does not remove their connector registrations.', '먼저 공유 연결을 중지하세요. 승인 해제 시 이 PC에 저장한 Claude·Grok 등 모든 외부 서비스의 접근 권한을 지우므로 각각 다시 승인해야 합니다. 각 서비스의 커넥터 등록 자체를 삭제하지는 않습니다.')}</p></section>
        <section class="settings-section"><h3>${tr('Connection status', '연결 상태')}</h3><dl class="settings-facts"><div><dt>${tr('Process', '프로세스')}</dt><dd data-remote-process>—</dd></div><div><dt>${tr('HTTPS', 'HTTPS 연결')}</dt><dd data-remote-https>—</dd></div><div><dt>${tr('OAuth approvals', 'OAuth 승인')}</dt><dd data-remote-approved>—</dd></div><div><dt>${serviceCopy('guide-21', 'Actual call', '실제 호출')}</dt><dd data-remote-call>${serviceCopy('guide-22', 'Not observed', '호출 전')}</dd></div><div><dt>${tr('Auto reconnect', '자동 재연결')}</dt><dd data-remote-recovery>—</dd></div><div><dt>${tr('Last interruption', '마지막 연결 중단')}</dt><dd data-remote-last-exit>—</dd></div><div><dt>${tr('Last checked', '마지막 확인')}</dt><dd data-remote-checked>—</dd></div></dl><p class="settings-field-note settings-check-error" data-remote-runtime-error hidden></p></section>
      </div>
      <footer class="settings-form-actions"><div class="settings-action-status" data-remote-operation role="status"></div><div class="settings-action-buttons"><button type="button" class="button" data-remote-action="refresh">${tr('Refresh', '새로고침')}</button><button type="button" class="button primary" data-remote-action="start" disabled>${tr('Start connection', '연결 시작')}</button><button type="button" class="button" data-remote-action="stop" disabled>${tr('Stop', '중지')}</button></div></footer>`;
  }
  async function request(path = '', body) {
    const controller = new AbortController(); pending.add(controller);
    if (body === undefined) statusRequests.add(controller);
    const timeout = setTimeout(() => controller.abort(), 30000);
    try {
      const response = await fetch(ENDPOINT + path, { signal: controller.signal, cache: 'no-store', headers: { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }) }, ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error?.message || tr('The request failed. Refresh and try again.', '요청에 실패했습니다. 새로고침 후 다시 시도하세요.'));
      return result;
    } finally { clearTimeout(timeout); pending.delete(controller); statusRequests.delete(controller); }
  }
  function tailscaleHostname(value) {
    if (typeof value !== 'string' || value.length > 253) return null;
    const hostname = value.toLowerCase().replace(/\.$/, '');
    return /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){2,}ts\.net$/.test(hostname) ? hostname : null;
  }
  function publicUrl(value, provider = 'quick', hostname = null, pathname = '/mcp') {
    if (typeof value !== 'string') return null;
    try { const url = new URL(value); const validHost = provider === 'tailscale' ? Boolean(hostname && tailscaleHostname(hostname) && url.hostname === hostname) : /^[a-z0-9-]+\.trycloudflare\.com$/.test(url.hostname); return url.protocol === 'https:' && validHost && url.pathname === pathname && !url.search && !url.hash && !url.username && !url.password && !url.port ? url.href : null; } catch { return null; }
  }
  function tailscalePermissionUrl(value) {
    return typeof value === 'string' && /^https:\/\/login\.tailscale\.com\/f\/(?:funnel|serve)\?node=[A-Za-z0-9_-]{1,128}$/.test(value) ? value : null;
  }
  function preparationStatus(value) {
    if (!value || !PREPARATION_STAGES.has(value.stage)) return null;
    const result = { stage: value.stage, failedStage: ['tunnel', 'dns', 'https'].includes(value.failedStage) ? value.failedStage : null, elapsedMs: Number.isFinite(value.elapsedMs) && value.elapsedMs >= 0 ? value.elapsedMs : null };
    for (const key of PREPARATION_TIMES) result[key] = typeof value[key] === 'string' && Number.isFinite(Date.parse(value[key])) ? value[key] : null;
    for (const key of ['dnsReason', 'httpsReason']) result[key] = typeof value[key] === 'string' && /^[a-z0-9_-]{1,64}$/.test(value[key]) ? value[key] : null;
    return result;
  }
  function callEvidenceStatus(value, discovery = false) {
    const at = typeof value?.lastSuccessAt === 'string' && value.lastSuccessAt.length <= 32 && Number.isFinite(Date.parse(value.lastSuccessAt)) ? value.lastSuccessAt : null;
    const toolCount = Number.isSafeInteger(value?.toolCount) && value.toolCount >= 0 && value.toolCount <= 100000 ? value.toolCount : null;
    return { confirmed: value?.confirmed === true && Boolean(at) && (!discovery || value.toolCount === null || toolCount !== null),
      lastSuccessAt: at, ...(discovery ? { toolCount } : {}) };
  }
  function serviceEvidenceStatus(value) {
    const at = typeof value?.approval?.checkedAt === 'string' && value.approval.checkedAt.length <= 32 && Number.isFinite(Date.parse(value.approval.checkedAt)) ? value.approval.checkedAt : null;
    return { approval: { confirmed: value?.approval?.confirmed === true && Boolean(at), checkedAt: at,
      pendingCount: Number.isSafeInteger(value?.approval?.pendingCount) && value.approval.pendingCount >= 0 && value.approval.pendingCount <= 1000 ? value.approval.pendingCount : 0 },
    discovery: callEvidenceStatus(value?.discovery, true), call: callEvidenceStatus(value?.call) };
  }
  function evidenceTime(value) {
    return new Intl.DateTimeFormat(getLocale() === 'ko' ? 'ko-KR' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
  }
  function recoveryStatus(value, config) {
    if (!value || typeof value.enabled !== 'boolean' || typeof value.pending !== 'boolean' || typeof value.exhausted !== 'boolean'
      || !Number.isSafeInteger(value.maxAttempts) || value.maxAttempts < 0 || value.maxAttempts > 10
      || !Number.isSafeInteger(value.attempt) || value.attempt < 0 || value.attempt > value.maxAttempts) return null;
    const enabled = value.enabled && config.provider === 'tailscale' && config.rememberApproval && config.autoStart;
    return { enabled, pending: enabled && value.pending, exhausted: enabled && value.exhausted,
      attempt: value.attempt, maxAttempts: value.maxAttempts,
      nextAttemptAt: typeof value.nextAttemptAt === 'string' && value.nextAttemptAt.length <= 32 && Number.isFinite(Date.parse(value.nextAttemptAt)) ? value.nextAttemptAt : null };
  }
  function lastExitStatus(value) {
    if (!value || value.expected !== false || typeof value.at !== 'string' || value.at.length > 32 || !Number.isFinite(Date.parse(value.at))) return null;
    return { at: value.at, reason: EXIT_REASONS.has(value.reason) ? value.reason : null,
      exitCode: Number.isSafeInteger(value.exitCode) && value.exitCode >= -2147483648 && value.exitCode <= 4294967295 ? value.exitCode : null,
      signal: EXIT_SIGNALS.has(value.signal) ? value.signal : null };
  }
  function recoveryLabel(value) {
    if (!value) return tr('Not available', '확인 불가');
    if (value.exhausted) return tr(`Stopped after ${value.maxAttempts} retries`, `${value.maxAttempts}회 재시도 후 중지`);
    if (value.pending) {
      const wait = value.nextAttemptAt ? Math.max(0, Math.ceil((Date.parse(value.nextAttemptAt) - Date.now()) / 1000)) : null;
      return tr(`Retry ${value.attempt}/${value.maxAttempts}${wait === null ? ' · connecting…' : ` · in ${wait} s`}`, `재시도 ${value.attempt}/${value.maxAttempts}${wait === null ? ' · 연결 중…' : ` · ${wait}초 후`}`);
    }
    return value.enabled ? tr(`On · up to ${value.maxAttempts} retries`, `켜짐 · 최대 ${value.maxAttempts}회 재시도`) : tr('Paused', '중지됨');
  }
  function lastExitLabel(value) {
    if (!value) return tr('None recorded', '기록 없음');
    const at = new Intl.DateTimeFormat(getLocale() === 'ko' ? 'ko-KR' : 'en-US', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value.at));
    const reason = ({ remote_tailscale_permission_required: tr('Funnel permission required', 'Funnel 허용 필요'),
      remote_tailscale_login_required: tr('Sign-in required', '로그인 필요'), remote_tailscale_status_unavailable: tr('Tailscale unavailable', 'Tailscale 응답 없음'),
      remote_tailscale_identity_changed: tr('Address changed', '주소 변경'), remote_tailscale_port_in_use: tr('HTTPS port in use', 'HTTPS 포트 사용 중'),
      remote_spawn_failed: tr('Relay could not start', '연결 프로세스 시작 실패') })[value.reason] || tr('Relay stopped', '연결 프로세스 종료');
    return [at, reason, value.exitCode === null ? '' : tr(`Exit ${value.exitCode}`, `종료 코드 ${value.exitCode}`), value.signal || ''].filter(Boolean).join(' · ');
  }
  function failedPreparationStage(runtime) {
    const preparation = runtime.preparation;
    if (runtime.state !== 'error' || !preparation || preparation.stage !== 'error') return null;
    return preparation.failedStage || (!preparation.tunnelConnectedAt ? 'tunnel' : !preparation.dnsReadyAt ? 'dns' : 'https');
  }
  function preparationLabel(stage) {
    return ({ tunnel: tr('Tunnel connection', '터널 연결'), dns: tr('DNS preparation', 'DNS 준비'), https: tr('HTTPS response', 'HTTPS 응답') })[stage];
  }
  function duration(value) {
    const seconds = Math.max(0, Math.floor(value / 1000)), minutes = Math.floor(seconds / 60), remainder = seconds % 60;
    return minutes ? tr(`${minutes} min${remainder ? ' ' + remainder + ' s' : ''}`, `${minutes}분${remainder ? ' ' + remainder + '초' : ''}`) : tr(`${seconds} s`, `${seconds}초`);
  }
  function patchPreparation(runtime, ready) {
    const preparation = runtime.preparation, stage = preparation?.stage, failedStage = failedPreparationStage(runtime);
    const completed = { tunnel: Boolean(preparation?.tunnelConnectedAt), dns: Boolean(preparation?.dnsReadyAt), https: Boolean(preparation?.httpsReadyAt) };
    // Older servers expose only a verified HTTPS-ready state, which also proves its DNS/tunnel path.
    if (ready && !preparation) for (const key of Object.keys(completed)) completed[key] = true;
    for (const key of ['tunnel', 'dns', 'https']) {
      const state = failedStage === key ? 'error' : completed[key] ? 'done' : runtime.state === 'starting' && stage === key ? 'active' : 'pending';
      const row = find(`[data-remote-step="${key}"]`); if (row) { if (row.dataset.state !== state) row.dataset.state = state; if (state === 'active') row.setAttribute('aria-current', 'step'); else row.removeAttribute('aria-current'); }
      setText(`[data-remote-step-status="${key}"]`, state === 'done' ? tr('Confirmed', '확인됨') : state === 'error' ? tr('Failed', '실패') : state === 'active' ? ({ tunnel: tr('Connecting…', '연결 중…'), dns: tr('Waiting for DNS…', 'DNS 확인 대기 중…'), https: tr('Checking response…', '응답 확인 중…') })[key] : tr('Waiting', '대기'));
    }
    const evidence = serviceEvidence(), approved = ready && evidence?.approval.confirmed, called = ready && evidence?.call.confirmed;
    const pendingCount = evidence?.approval.pendingCount || 0;
    const approvalStep = find('[data-remote-step="approval"]'); if (approvalStep) approvalStep.dataset.state = approved ? 'done' : pendingCount ? 'active' : 'pending';
    setText('[data-remote-step-status="approval"]', approved ? tr('Confirmed', '확인됨') : pendingCount ? tr(`${pendingCount} pending`, `요청 ${pendingCount}건`) : tr('Not confirmed', '확인 전'));
    const callStep = find('[data-remote-step="call"]'); if (callStep) { callStep.dataset.state = called ? 'done' : 'pending'; callStep.title = called ? evidenceTime(evidence.call.lastSuccessAt) : tr('Waiting for a successful {service} tool call.', '{service}의 도구 호출 성공을 기다립니다.'); }
    setText('[data-remote-step-status="call"]', called ? tr('Confirmed', '확인됨') : tr('Not observed', '호출 전'));
    let note = '';
    if (runtime.recovery?.pending && runtime.state !== 'starting') note = tr('Reconnecting with the same address and saved approvals. Stop cancels the retry.', '같은 주소와 저장한 승인으로 다시 연결합니다. 중지를 누르면 재시도를 취소합니다.');
    else if (runtime.state === 'starting') {
      note = stage === 'dns'
        ? configuration().provider === 'tailscale' ? tr('Checking this PC’s Tailscale address in DNS. AWIW continues as soon as it resolves; you can stop while waiting.', '이 PC의 Tailscale 주소를 DNS에서 확인하고 있습니다. 주소가 확인되면 즉시 다음 단계로 진행하며, 기다리는 중에도 중지할 수 있습니다.') : tr('The new address may take time to appear in DNS or update local caches. AWIW continues as soon as it resolves; you can stop while waiting.', '새 임시 주소가 DNS에 반영되거나 로컬 캐시가 갱신되기까지 시간이 걸릴 수 있습니다. 주소가 확인되면 즉시 다음 단계로 진행하며, 기다리는 중에도 중지할 수 있습니다.')
        : stage === 'https' ? tr('DNS is ready. Checking whether the HTTPS MCP endpoint responds correctly; you can stop while waiting.', 'DNS 준비를 확인했습니다. HTTPS MCP 주소가 올바르게 응답하는지 확인 중이며, 기다리는 중에도 중지할 수 있습니다.')
          : tr('Connecting the tunnel. Each step advances as soon as it is ready; you can stop while waiting.', '터널을 연결하고 있습니다. 각 단계는 준비되는 즉시 다음으로 진행하며, 기다리는 중에도 중지할 수 있습니다.');
      if (stage === 'dns' && ['temporary', 'unavailable'].includes(preparation.dnsReason)) note = tr('The DNS lookup is temporarily unavailable. AWIW retries within this step’s time limit; you can stop while waiting.', 'DNS 조회가 일시적으로 원활하지 않습니다. 이 단계의 제한 시간 안에서 다시 확인하며, 기다리는 중에도 중지할 수 있습니다.');
      if (stage === 'https' && preparation.httpsReason === 'catalog_mismatch') note = tr('The HTTPS endpoint responded, but its MCP response has not been verified. AWIW checks again within this step’s time limit.', 'HTTPS 주소는 응답했지만 MCP 응답을 검증하지 못했습니다. 이 단계의 제한 시간 안에서 다시 확인합니다.');
    } else if (ready) note = called ? tr('A successful {service} tool call was observed on this connection.', '이 연결에서 {service} 도구 호출 성공을 확인했습니다.') : approved ? tr('{service} approval is valid. Waiting for a successful tool call.', '{service}의 승인이 유효합니다. 도구 호출 성공을 기다립니다.') : tr('HTTPS response verified. OAuth approval and an actual tool call must still be checked in {service}.', 'HTTPS 응답을 확인했습니다. OAuth 승인과 실제 도구 호출은 {service}에서 별도로 확인해야 합니다.');
    else if (runtime.state === 'stopping') note = configuration().provider === 'tailscale' && configuration().rememberApproval ? tr('Pausing the connection. Saved external-service access is retained on this PC.', '연결을 일시 중지하고 있습니다. 이 PC에 저장한 외부 서비스 접근 권한은 유지됩니다.') : tr('Stopping the connection and revoking its access.', '연결을 중지하고 접근 권한을 폐기하고 있습니다.');
    else if (runtime.state === 'error' && failedStage) {
      const timeout = ['remote_tunnel_timeout', 'remote_https_timeout', 'remote_preparation_timeout'].includes(runtime.lastError?.code) || preparation?.dnsReason === 'timeout' || preparation?.httpsReason === 'timeout';
      note = failedStage === 'dns'
        ? timeout ? tr('DNS confirmation reached its time limit. The new address could not be confirmed; refresh the connection status before starting again.', 'DNS 확인 제한 시간에 도달했습니다. 새 주소를 확인하지 못했으므로 연결 상태를 새로고침한 뒤 다시 시작하세요.') : tr('DNS could not resolve this address. Refresh the connection status before starting again.', 'DNS에서 이 주소를 확인하지 못했습니다. 연결 상태를 새로고침한 뒤 다시 시작하세요.')
        : failedStage === 'https' ? tr('DNS was ready, but the HTTPS MCP response could not be confirmed. Refresh the connection status before starting again.', 'DNS는 준비됐지만 HTTPS MCP 응답을 확인하지 못했습니다. 연결 상태를 새로고침한 뒤 다시 시작하세요.')
          : tr('The tunnel connection could not be confirmed. Refresh the connection status before starting again.', '터널 연결을 확인하지 못했습니다. 연결 상태를 새로고침한 뒤 다시 시작하세요.');
    } else note = tr('Start the connection to check these three steps.', '연결을 시작하면 세 단계의 준비 상태를 확인합니다.');
    setText('[data-remote-preparation-note]', note);
    let timing = '';
    if (preparation?.startedAt && runtime.state === 'starting') {
      const now = Date.now(), elapsed = preparation.elapsedMs ?? Math.max(0, now - Date.parse(preparation.startedAt));
      timing = tr(`Elapsed ${duration(elapsed)}`, `전체 경과 ${duration(elapsed)}`);
      if (['tunnel', 'dns', 'https'].includes(stage) && preparation.stageStartedAt && preparation.deadlineAt) {
        const stageElapsed = Math.max(0, now - Date.parse(preparation.stageStartedAt)), budget = Math.max(0, Date.parse(preparation.deadlineAt) - Date.parse(preparation.stageStartedAt));
        timing += tr(` · ${preparationLabel(stage)}: ${duration(stageElapsed)} elapsed / up to ${duration(budget)}`, ` · ${preparationLabel(stage)}: ${duration(stageElapsed)} 경과 / 최대 ${duration(budget)}`);
        if (now >= Date.parse(preparation.deadlineAt)) timing += tr(' · Checking the timeout result', ' · 시간 초과 결과 확인 중');
      }
    } else if (preparation?.startedAt && ready && preparation.httpsReadyAt) timing = tr(`Preparation completed in ${duration(Date.parse(preparation.httpsReadyAt) - Date.parse(preparation.startedAt))}`, `준비 완료까지 ${duration(Date.parse(preparation.httpsReadyAt) - Date.parse(preparation.startedAt))}`);
    else if (runtime.state === 'error' && preparation?.elapsedMs != null) timing = tr(`Preparation stopped after ${duration(preparation.elapsedMs)}`, `준비 중단까지 ${duration(preparation.elapsedMs)}`);
    setNote('[data-remote-preparation-time]', timing);
  }
  function accept(result) {
    const previousState = snapshot?.runtime.state;
    if (typeof result?.supported !== 'boolean' || !result.client || !STATES.has(result.runtime?.state) || result.profile !== 'planning-readonly' || result.toolCount !== 7 || result.authentication !== 'oauth' || !Array.isArray(result.oauth?.pending) || !Number.isSafeInteger(result.oauth.approvedCount) || result.oauth.approvedCount < 0)
      throw new Error(tr('Remote connection status was not returned correctly. Refresh to check again.', '원격 연결 상태를 올바르게 받지 못했습니다. 새로고침해서 다시 확인하세요.'));
    if (result.configuration && (!PROVIDERS.has(result.configuration.provider) || typeof result.configuration.rememberApproval !== 'boolean' || typeof result.configuration.autoStart !== 'boolean' || result.configuration.autoStart && (result.configuration.provider !== 'tailscale' || !result.configuration.rememberApproval)))
      throw new Error(tr('Connection settings were not returned correctly. Refresh before starting.', '연결 설정을 올바르게 받지 못했습니다. 시작 전에 새로고침하세요.'));
    const config = result.configuration || { provider: 'quick', rememberApproval: false, autoStart: false };
    const hostname = tailscaleHostname(result.tailscale?.hostname);
    if (config.allowImageGeneration !== undefined && typeof config.allowImageGeneration !== 'boolean') throw new Error(tr('Image permission status is invalid.', '이미지 권한 상태가 올바르지 않습니다.'));
    const permissions = readToolPermissions(result.toolPermissions, config.allowImageGeneration === true);
    const imageEnabled = config.allowImageGeneration === true;
    const imageUrl = publicUrl(result.toolPermissions?.url || result.imageGeneration?.url || config.imageUrl, config.provider, hostname, '/mcp-image');
    if (!permissions.supported && result.imageGeneration && (result.imageGeneration.enabled !== imageEnabled || result.imageGeneration.profile !== 'image-create' || result.imageGeneration.toolCount !== 11)
      || ['imageApprovedCount', 'partnerApprovedCount'].some(key => result.oauth[key] !== undefined && (!Number.isSafeInteger(result.oauth[key]) || result.oauth[key] < 0))) throw new Error(tr('Image permission status is invalid.', '이미지 권한 상태가 올바르지 않습니다.'));
    const requests = [], ids = new Set();
    for (const item of result.oauth.pending) {
      let redirect;
      try { redirect = new URL(item.redirectUri); } catch { /* Reject malformed approval information below. */ }
      const scopes = typeof item.scope === 'string' ? item.scope.split(' ') : [];
      const requestedCapabilities = capabilitiesForScopes(scopes);
      const isImage = scopes.includes('awiw:image:create'), isPartner = requestedCapabilities.length > 0 || item.profile === 'partner'
        || Boolean(imageUrl && publicUrl(item.resource, config.provider, hostname, '/mcp-image') === imageUrl);
      const resource = publicUrl(item.resource, config.provider, hostname, isPartner ? '/mcp-image' : '/mcp');
      const expires = typeof item.expiresAt === 'number' && Number.isFinite(item.expiresAt) ? new Date(item.expiresAt) : typeof item.expiresAt === 'string' && Number.isFinite(Date.parse(item.expiresAt)) ? new Date(item.expiresAt) : null;
      if (typeof item.id !== 'string' || !APPROVAL_ID.test(item.id) || ids.has(item.id) || typeof item.clientName !== 'string' || item.clientName.length > 200 || !redirect || redirect.protocol !== 'https:' || redirect.username || redirect.password || item.redirectOrigin !== redirect.origin || !scopes.includes('awiw:planning:read') || new Set(scopes).size !== scopes.length
        || scopes.some(scope => !['awiw:planning:read', ...(permissions.supported ? AI_TOOL_SCOPES : ['awiw:image:create']), 'offline_access'].includes(scope))
        || !requestedCapabilitiesAllowed(requestedCapabilities, permissions.selected)
        || isPartner && (!(permissions.supported ? permissions.configured || permissions.selected.length > 0 : imageEnabled) || !resource || resource !== imageUrl)
        || !isPartner && item.resource !== undefined && !resource || !expires || !Number.isFinite(expires.getTime()))
        throw new Error(tr('OAuth approval information was not returned correctly. Refresh before approving.', 'OAuth 승인 요청 정보를 올바르게 받지 못했습니다. 승인 전에 새로고침하세요.'));
      ids.add(item.id); requests.push({ id: item.id, clientName: item.clientName, redirectUri: redirect.href, redirectOrigin: redirect.origin, scope: item.scope, resource, isImage, isPartner, capabilities: requestedCapabilities, expiresAt: expires.toISOString() });
    }
    // Retain public status and approval information only. Tokens never belong to polling state.
    snapshot = { serviceEvidence: result.serviceEvidence ? Object.fromEntries(Object.keys(WEB_SERVICES).map(id => [id, serviceEvidenceStatus(result.serviceEvidence[id])])) : null, supported: result.supported, configurationSupported: Boolean(result.configuration), configuration: { provider: config.provider, rememberApproval: config.rememberApproval, autoStart: config.autoStart, allowImageGeneration: imageEnabled, imageUrl, publicUrl: publicUrl(config.publicUrl, config.provider, hostname) }, tailscale: { installed: result.tailscale?.installed === true, loggedIn: result.tailscale?.loggedIn === true, ready: result.tailscale?.ready === true && result.tailscale?.installed === true && result.tailscale?.loggedIn === true && Boolean(hostname), hostname, setupUrl: tailscalePermissionUrl(result.tailscale?.setupUrl), lastError: result.tailscale?.lastError }, client: { installed: result.client.installed === true, version: result.client.version, downloadBytes: result.client.downloadBytes, installing: result.client.installing === true, progress: result.client.progress }, runtime: { state: result.runtime.state, pid: result.runtime.pid, url: publicUrl(result.runtime.url, config.provider, hostname), checkedAt: result.runtime.checkedAt, lastError: result.runtime.lastError, preparation: preparationStatus(result.runtime.preparation), recovery: recoveryStatus(result.runtime.recovery, config), lastExit: lastExitStatus(result.runtime.lastExit) || lastExitStatus(Array.isArray(result.diagnostics?.records) ? result.diagnostics.records.slice(-100).reverse().find(entry => entry?.event === 'exit' && entry.expected === false) : null) }, oauth: { pending: requests, approvedCount: result.oauth.approvedCount, imageApprovedCount: result.oauth.imageApprovedCount || 0, storage: { saved: result.oauth.storage?.saved === true, storage: result.oauth.storage?.storage === 'windows-dpapi' ? 'windows-dpapi' : 'none' } } };
    toolPermissions = permissions;
    snapshot.oauth.partnerApprovedCount = result.oauth.partnerApprovedCount;
    if (!configurationEdited) { providerDraft = config.provider; rememberDraft = config.rememberApproval; autoStartDraft = config.autoStart; imageDraft = imageEnabled; toolDraft = [...permissions.selected]; }
    approvalStatusConfirmed = true;
    if (snapshot.runtime.state === 'stopped' && previousState && previousState !== 'stopped') consent = false;
  }
  function patchApprovals(ready, isBusy) {
    const container = find('[data-remote-approvals]'); if (!container) return;
    const requests = ready ? snapshot?.oauth.pending || [] : [], ids = new Set(requests.map(item => item.id));
    container.closest('section')?.classList.toggle('ai-v3-approval-empty',requests.length===0);
    for (const [id, row] of approvalRows) if (!ids.has(id)) { row.remove(); approvalRows.delete(id); }
    for (const item of requests) {
      let row = approvalRows.get(item.id);
      if (!row) {
        row = root.ownerDocument.createElement('article'); row.className = 'ai-remote-approval'; row.dataset.oauthRequest = item.id;
        row.innerHTML = `<strong data-oauth-client></strong><dl class="settings-facts"><div><dt>${tr('Return address', '돌아갈 주소')}</dt><dd><span data-oauth-origin></span><code data-oauth-redirect></code></dd></div><div><dt>${tr('Permission scope', '권한 범위')}</dt><dd><code data-oauth-scope></code><small data-oauth-permission>${tr('7 read-only tools · no generation, downloads or asset changes', '조회 도구 7개 · 생성·다운로드·자산 변경 없음')}</small></dd></div><div><dt>${tr('Expires', '요청 만료')}</dt><dd data-oauth-expires></dd></div></dl><div class="ai-connection-toolbar"><button type="button" class="button primary" data-oauth-action="approve">${tr('Approve read-only access', '조회 권한 승인')}</button><button type="button" class="button" data-oauth-action="deny">${tr('Deny', '거부')}</button></div>`;
        for (const button of row.querySelectorAll('[data-oauth-action]')) button.dataset.oauthId = item.id;
        approvalRows.set(item.id, row); container.append(row);
      }
      const text = (selector, value) => { const element = row.querySelector(selector); if (element.textContent !== value) element.textContent = value; };
      text('[data-oauth-client]', item.clientName || tr('Unnamed client', '이름 없는 클라이언트'));
      text('[data-oauth-permission]', toolPermissions.supported && item.isPartner
        ? hasAppPermission(item.capabilities)
          ? tr(`Full app access · ${appToolSummary(capabilityToolCount(item.capabilities, toolPermissions))} · review sensitive actions in the requesting service's chat`, `전체 앱 권한 · ${appToolSummary(capabilityToolCount(item.capabilities, toolPermissions))} · 민감한 작업은 요청한 서비스의 채팅에서 실행 전에 확인`)
          : tr(`${hasCreativePermission(item.capabilities) ? 'Creative access' : 'Legacy permission request'} · ${capabilityToolCount(item.capabilities, toolPermissions)} tools · ${capabilityLabels(item.capabilities, tr) || 'planning queries only'} · no deletion, installation, external publishing or Director`, `${hasCreativePermission(item.capabilities) ? '창작 통합 권한' : '기존 권한 요청'} · 도구 ${capabilityToolCount(item.capabilities, toolPermissions)}개 · ${capabilityLabels(item.capabilities, tr) || '기획용 조회만'} · 삭제·설치·외부 게시·디렉터 없음`)
        : item.isImage ? tr('11 tools · read-only tools plus one-image creation and saving its result · no downloads, deletion or settings changes', '도구 11개 · 조회와 이미지 한 장 생성·해당 결과 저장 · 다운로드·삭제·설정 변경 없음') : tr('7 read-only tools · no generation, downloads or asset changes', '조회 도구 7개 · 생성·다운로드·자산 변경 없음'));
      text('[data-oauth-action="approve"]', toolPermissions.supported && item.isPartner ? hasAppPermission(item.capabilities) ? tr('Approve all AWIW features', 'AWIW 전체 기능 사용 승인') : hasCreativePermission(item.capabilities) ? tr('Approve AWIW creative access', 'AWIW 창작 기능 사용 승인') : tr('Approve legacy permissions', '기존 권한 요청 승인') : item.isImage ? tr('Approve image creation and saving', '이미지 생성·저장 승인') : tr('Approve read-only access', '조회 권한 승인'));
      text('[data-oauth-origin]', item.redirectOrigin); text('[data-oauth-redirect]', item.redirectUri); text('[data-oauth-scope]', item.scope);
      const expired = Date.parse(item.expiresAt) <= Date.now();
      text('[data-oauth-expires]', expired ? tr('Expired · refresh to check', '만료됨 · 새로고침해서 확인') : new Intl.DateTimeFormat(getLocale() === 'ko' ? 'ko-KR' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(item.expiresAt)));
      for (const button of row.querySelectorAll('[data-oauth-action]')) button.disabled = !canObserve() || !snapshot.supported || loading || isBusy || !approvalStatusConfirmed || expired;
    }
    setNote('[data-remote-approval-empty]', requests.length ? '' : ready ? tr('No OAuth requests waiting.', '대기 중인 OAuth 요청 없음') : tr('Start the HTTPS connection before connecting {service}.', 'HTTPS 연결을 시작한 뒤 {service}에서 연결하세요.'));
  }
  function patchNextStep(ready, isBusy) {
    const evidence = serviceEvidence();
    const fixed = providerDraft === 'tailscale', tailscale = snapshot?.tailscale || {}, runtime = snapshot?.runtime || {};
    let title, note, target = '', action = '';
    if (!snapshot) {
      title = tr('Checking this connection', '연결 상태 확인');
      note = tr('Reading the saved settings and local runtime status.', '저장한 설정과 로컬 실행 상태를 확인하고 있습니다.');
    } else if (!snapshot.supported) {
      title = tr('Use local MCP on this system', '이 시스템에서는 로컬 MCP 사용');
      note = tr('The {service} web runtime is unavailable. Your saved settings are unchanged.', '{service} 웹 연결 런타임을 사용할 수 없습니다. 저장한 설정은 그대로 유지됩니다.');
    } else if (fixed && !tailscale.installed) {
      title = tr('Install Tailscale once', 'Tailscale 설치');
      note = tr('Use the official installer below, then open its taskbar app and sign in. AWIW checks automatically while this screen is open.', '아래 공식 설치 링크로 설치한 뒤 작업 표시줄의 Tailscale 앱에서 로그인하세요. 이 화면을 열어두면 완료 여부를 자동으로 확인합니다.');
      target = 'a[href="https://tailscale.com/download"]'; action = tr('Go to the install link', '설치 링크로 이동');
    } else if (fixed && !tailscale.ready) {
      title = tr('Sign in from the Tailscale app', 'Tailscale 앱에서 로그인');
      note = tr('Open Tailscale from the taskbar’s hidden icons and finish signing in. AWIW automatically reads this PC’s address; returning here checks it immediately. No Tailscale API key is needed.', '작업 표시줄의 숨겨진 아이콘에서 Tailscale을 열고 로그인을 완료하세요. 이 PC의 주소를 자동으로 불러오며, 이 화면으로 돌아오면 바로 확인합니다. Tailscale API 키를 입력할 필요는 없습니다.');
    } else if (changed()) {
      title = tr('Save your connection choices', '선택한 연결 설정 저장');
      note = fixed ? tr('The PC address is read automatically. Save the address type, approval storage and startup choices below before starting. Saving does not publish or approve access.', 'PC 주소는 자동으로 불러왔습니다. 아래의 주소 방식·승인 저장·시작 옵션을 확인하고 저장하세요. 저장만으로 외부 연결이나 접근 승인이 이루어지지는 않습니다.') : tr('Save the selected address type before starting. This does not start a tunnel or approve {service} access.', '시작 전에 선택한 주소 방식을 저장하세요. 저장만으로 터널을 시작하거나 {service} 접근을 승인하지는 않습니다.');
      target = '[data-remote-action="configure"]'; action = tr('Review and save settings', '설정 확인하고 저장');
    } else if (runtime.state === 'starting' || runtime.state === 'stopping') {
      title = runtime.state === 'stopping' ? tr('Waiting for the connection to stop', '연결 중지 확인 중') : tr('Preparing HTTPS access', 'HTTPS 연결 준비 중');
      note = tr('Follow the tunnel, DNS and HTTPS checks below. The assigned address alone does not confirm access from {service}.', '아래 터널·DNS·HTTPS 확인 단계를 기다리세요. 주소가 표시된 것만으로 {service}에서 접근할 수 있다는 뜻은 아닙니다.');
    } else if (fixed && tailscale.setupUrl && !ready) {
      title = tr('Allow Funnel for this PC', '이 PC의 Funnel 허용');
      note = tr('Open Tailscale’s permission page below and review its HTTPS / Funnel permission. After allowing it, return here and explicitly start again. {service}’s access approval is separate.', '아래 Tailscale 허용 페이지에서 HTTPS / Funnel 공개 권한을 확인하고 허용하세요. 돌아온 뒤 연결을 다시 시작하면 됩니다. {service} 접근 권한은 별도로 승인합니다.');
      target = '[data-remote-tailscale-permission]'; action = tr('Go to Funnel permission', 'Funnel 허용 링크로 이동');
    } else if (!ready) {
      const retained = fixed && snapshot.oauth.storage.saved;
      title = retained ? tr('Resume the saved connection', '저장한 연결 다시 시작') : tr('Start the HTTPS connection', 'HTTPS 연결 시작');
      note = retained ? tr('The same PC address and encrypted OAuth data are retained. Confirm public access below and start to check the saved approval; do not register a new URL just because the connection is stopped.', '같은 PC 주소와 암호화한 OAuth 정보가 남아 있습니다. 아래 외부 연결 동의를 확인하고 시작하면 저장한 승인의 유효 상태를 확인합니다. 중지되어 있다는 이유로 새 주소를 등록할 필요는 없습니다.') : tr('Confirm the 7 read-only tools below and choose Start connection. If first-time Funnel permission is needed, its official link will appear here. Nothing starts automatically on login.', '아래 조회 도구 7개 외부 연결 동의를 확인한 뒤 연결 시작을 누르세요. 최초 Funnel 허용이 필요하면 공식 허용 링크가 표시됩니다. 로그인만으로 연결을 시작하지는 않습니다.');
      target = consent ? '[data-remote-action="start"]' : '#ai-remote-consent'; action = retained ? tr('Review and resume', '확인하고 다시 연결') : tr('Review public access', '외부 연결 동의 확인');
    } else if (!approvalStatusConfirmed) {
      title = tr('Refresh before approving', '승인 전 상태 다시 확인');
      note = tr('The latest OAuth status could not be confirmed. Refresh before acting on a request.', '최신 OAuth 상태를 확인하지 못했습니다. 새로고침한 뒤 요청을 처리하세요.');
      target = '[data-remote-action="refresh"]'; action = tr('Go to Refresh', '새로고침으로 이동');
    } else if (snapshot.oauth.pending.length) {
      title = tr('Review the pending OAuth request', '대기 중인 OAuth 요청 확인');
      note = tr('Leave the requesting service’s sign-in page open. Check the requesting client, callback and exact requested permissions below, approve only the request you started, then return to that service.', '요청한 서비스의 로그인 페이지를 열어두세요. 아래 요청 앱·돌아갈 주소·요청한 정확한 권한을 확인하고 직접 시작한 요청만 승인한 뒤 해당 서비스로 돌아가세요.');
      target = '[data-oauth-action="approve"]'; action = tr('Review the pending request', '대기 중인 요청으로 이동');
    } else if (evidence?.call.confirmed) {
      title = tr('{service} tool call confirmed', '{service} 도구 호출 확인됨');
      note = tr(`A successful call was observed at ${evidenceTime(evidence.call.lastSuccessAt)}. This does not approve future sensitive actions.`, `${evidenceTime(evidence.call.lastSuccessAt)} 도구 호출 성공을 확인했습니다. 이후 민감한 작업의 승인을 대신하지는 않습니다.`);
    } else if (evidence?.approval.confirmed) {
      title = tr('{service} approval confirmed', '{service} 승인 확인됨');
      note = evidence.discovery.confirmed ? tr('{service} received the tool list. Make a tool call to complete the connection check.', '{service}에 도구 목록을 전달했습니다. 도구를 호출하면 연결 확인이 완료됩니다.') : tr('The selected permissions are approved for {service}. Waiting for its MCP request.', '선택한 권한이 {service}에 승인되어 있습니다. 해당 서비스의 MCP 요청을 기다립니다.');
    } else if (partnerEnabled() && !(toolPermissions.supported ? snapshot.oauth.partnerApprovedCount : snapshot.oauth.imageApprovedCount)) {
      title = toolPermissions.supported ? hasAppPermission(toolPermissions.selected) ? tr('Approve all AWIW features', 'AWIW 전체 기능 사용 승인') : hasCreativePermission(toolPermissions.selected) ? tr('Approve AWIW creative access', 'AWIW 창작 기능 사용 승인') : tr('Approve selected Partner features', '선택한 Partner 기능 승인') : tr('Register the separate image connection', '별도 이미지 연결 등록');
      note = toolPermissions.supported ? hasAppPermission(toolPermissions.selected)
        ? tr('Reconnect the same {service} URL and approve full app access once. Existing narrower approvals are preserved. Future app tools use this permission; review sensitive actions in {service} chat without an extra AWIW approval button.', '같은 {service} 주소로 다시 연결하고 전체 앱 권한을 한 번 승인하세요. 기존 세부 권한은 보존됩니다. 이후 앱 도구는 같은 권한을 사용하며 민감한 작업은 {service} 채팅에서 확인합니다. AWIW의 승인 버튼을 다시 누를 필요가 없습니다.')
        : hasCreativePermission(toolPermissions.selected)
        ? tr('Existing approvals keep their original permissions. Reconnect the same Partner URL in {service} and approve AWIW creative access here. This one permission covers current and future creative tools; it does not upgrade old approvals automatically.', '기존 승인은 원래 권한을 유지합니다. {service}에서 같은 Partner 주소를 다시 연결하고 여기에서 AWIW 창작 기능 사용을 승인하세요. 이 권한 하나로 현재 및 앞으로 제공되는 창작 도구를 사용하며 기존 승인이 자동으로 확장되지는 않습니다.')
        : tr('Existing approvals keep their original permissions. Reconnect the existing Partner URL in {service} to request newly selected features, then approve the matching request here. Register another connector only if the existing one uses a different URL.', '기존 승인은 원래 권한을 유지합니다. {service}에서 기존 Partner 주소를 다시 연결해 새로 선택한 기능을 요청하고 여기에서 해당 요청을 승인하세요. 기존 주소가 다른 경우에만 새 등록이 필요합니다.') : tr('Your existing read-only access is retained. Copy the image URL below into a separate {service} connector, then approve its image creation and saving request here.', '기존 조회 승인은 유지됩니다. 아래 이미지 주소를 별도 {service} 커넥터에 등록하고, 이 화면에서 이미지 생성·저장 요청을 따로 승인하세요.');
      target = '[data-remote-action="copy-image-url"]'; action = toolPermissions.supported ? tr('Go to the Partner URL', 'Partner 주소로 이동') : tr('Go to the image URL', '이미지 주소로 이동');
    } else if (snapshot.oauth.approvedCount > 0) {
      title = tr('Saved external-service approvals are available', '저장한 외부 서비스 승인 있음');
      note = tr('These approvals are shared across external services and do not confirm access for {service}. Reuse its existing connector if registered; URL registration and approval do not need repeating while its access is valid. Verify an actual MCP response in {service}. Approval alone is not a successful tool call.', '외부 서비스들의 승인을 함께 표시하며 {service}의 접근 승인 여부를 뜻하지는 않습니다. 이미 등록한 커넥터가 있다면 그대로 사용하고 권한이 유효한 동안 등록·승인을 반복하지 마세요. {service}에서 실제 MCP 응답을 확인하세요. 승인만으로 도구 호출 성공이 확인되지는 않습니다.');
      target = '[data-remote-service-connectors]'; action = tr('Go to {service} connectors', '{service} 커넥터로 이동');
    } else {
      title = tr('Register this URL in {service}', '{service}에 주소 등록');
      note = tr('Copy the ready MCP URL below and add it in {service}’s connector settings. Choose OAuth / Sign in, leave that page open, and return here for the approval request. If an existing connector uses this URL, connect it again instead of adding a duplicate.', '아래 준비된 MCP 주소를 복사해 {service} 커넥터 설정에 등록하세요. OAuth / Sign in을 선택하고 해당 페이지를 열어둔 채 이 화면으로 돌아오면 승인 요청이 표시됩니다. 이미 같은 주소의 커넥터가 있으면 중복 추가 대신 다시 연결하세요.');
      target = '[data-remote-action="copy-url"]'; action = tr('Go to Copy URL', '주소 복사로 이동');
    }
    setText('[data-remote-next-title]', title); setText('[data-remote-next-note]', note);
    setText('[data-remote-next-summary]', ready && evidence ? evidence.call.confirmed ? tr('Successful {service} call observed.', '{service} 호출 성공 확인됨') : evidence.approval.confirmed ? tr('{service} approved · waiting for a call.', '{service} 승인됨 · 호출 대기') : tr('No matching {service} approval confirmed.', '일치하는 {service} 승인 확인 전') : ready ? tr('Shared HTTPS access does not confirm {service} approval or a successful call.', '공유 HTTPS 준비와 {service} 승인·실제 호출은 별도로 확인해요.') : tr('Nothing starts or receives approval automatically.', '연결 시작과 접근 승인은 직접 확인한 경우에만 진행돼요.'));
    const button = find('[data-remote-guide-target]');
    if (button) { button.hidden = !target; button.disabled = loading || isBusy; button.dataset.remoteGuideTarget = target; if (button.textContent !== action) button.textContent = action; }
  }
  function patchConfiguration(isBusy) {
    const tailscale = snapshot?.tailscale || {}, fixed = providerDraft === 'tailscale';
    const locked = !snapshot?.supported || loading || isBusy || active() || Boolean(snapshot?.runtime.pid);
    const provider = find('#ai-remote-provider');
    if (provider) { if (provider.value !== providerDraft) provider.value = providerDraft; provider.disabled = locked || !snapshot.configurationSupported; }
    setText('[data-remote-address-summary]', fixed ? !snapshot ? tr('Checking this PC’s fixed address…','이 PC의 고정 주소 확인 중…') : !tailscale.installed ? tr('Install Tailscale and sign in once.','Tailscale을 설치하고 한 번 로그인하세요.') : !tailscale.ready ? tr('Sign in to Tailscale to prepare this PC’s address.','Tailscale에 로그인하면 이 PC의 주소가 준비돼요.') : tr('Keeps this PC’s address after restarting AWIW.','AWIW를 다시 시작해도 이 PC의 주소를 유지해요.') : tr('Quick Tunnel assigns a temporary address. Restarting creates a new one.','Quick Tunnel의 임시 주소예요. 다시 시작하면 주소가 바뀌어요.'));
    for (const choice of root.querySelectorAll('[data-remote-provider-choice]')) { choice.disabled = !provider || provider.disabled; choice.setAttribute('aria-pressed', String(choice.dataset.remoteProviderChoice === providerDraft)); }
    for (const [selector, visible] of [['[data-remote-quick-setup]', !fixed], ['[data-remote-tailscale-setup]', fixed], ['[data-remote-retention-section]', fixed || snapshot?.oauth.storage.saved]]) { const element = find(selector); if (element) element.hidden = !visible; }
    patchToolPermissionOptions(root, 'ai-remote', { selected: toolPermissions.supported ? toolDraft : imageDraft ? ['image-create'] : [],
      available: toolPermissions.available, disabled: locked || !snapshot?.configurationSupported });
    setText('[data-remote-tool-help]', hasAppOption(toolPermissions)
      ? tr('Use one permission for all existing and future AWIW features. Switching requires a separate OAuth approval; saved creative and legacy approvals remain unchanged. Review sensitive actions in {service} chat before execution; no extra AWIW approval button is needed.', '현재와 앞으로 제공되는 AWIW 전체 기능을 하나의 권한으로 사용합니다. 전환하려면 별도 OAuth 승인이 필요하며 저장된 창작·기존 권한은 유지됩니다. 민감한 작업은 {service} 채팅에서 실행 전에 확인하며 AWIW의 승인 버튼을 다시 누를 필요가 없습니다.')
      : tr('Restart AWIW after the update to configure full app access. Existing connection settings and approvals stay unchanged.', '업데이트 후 AWIW 서버를 재시작하면 전체 앱 권한을 설정할 수 있습니다. 기존 연결 설정과 승인은 유지됩니다.'));
    setText('[data-remote-tool-status]', toolPermissions.supported
      ? webService().appEntryToolCount && hasAppPermission(toolPermissions.selected)
        ? tr(`Saved: ${appToolSummary(toolPermissions.toolCount)} · Use all AWIW features`, `저장됨: ${appToolSummary(toolPermissions.toolCount)} · AWIW 전체 기능 사용`)
        : savedPermissionSummary(toolPermissions, tr) : '');
    const selected = toolPermissions.supported ? toolDraft : imageDraft ? ['image-create'] : [];
    const scopeLabel = hasAppPermission(selected) ? tr('Full app','전체 기능') : hasCreativePermission(selected) ? tr('Creative tools','창작 도구') : selected.length ? tr('Selected tools','선택 도구') : tr('Read-only','조회 전용');
    setText('[data-remote-scope-summary]', snapshot ? tr(`${scopeLabel} · ${capabilityToolCount(selected,toolPermissions)} tools`,`${scopeLabel} · ${capabilityToolCount(selected,toolPermissions)}개`) : tr('Checking…','확인 중…'));
    const scopeSummary=find('[data-remote-scope-summary]');if(scopeSummary)scopeSummary.title=(changed()?tr('Unsaved selection; approval is unchanged. ','저장 전 선택 · 승인 권한은 그대로입니다. '):'')+(find('[data-remote-tool-status]')?.textContent||'');
    const remember = find('#ai-remote-remember-approval'), autoStart = find('#ai-remote-auto-start');
    if (remember) { remember.checked = rememberDraft; remember.disabled = locked || !fixed; }
    if (autoStart) { autoStart.checked = autoStartDraft; autoStart.disabled = locked || !fixed || !rememberDraft; }
    setText('[data-remote-tailscale-status]', !snapshot ? tr('Loading…', '불러오는 중…') : !tailscale.installed ? tr('Not installed', '설치 필요') : !tailscale.loggedIn ? tr('Installed · sign in required', '설치됨 · 로그인 필요') : !tailscale.hostname ? tr('Signed in · address not available', '로그인됨 · 주소 확인 필요') : tr('Signed in · PC address confirmed', '로그인됨 · PC 주소 확인됨'));
    setText('[data-remote-tailscale-host]', tailscale.hostname || tr('Available after installing and signing in', '설치·로그인 후 확인할 수 있습니다'));
    setNote('[data-remote-tailscale-error]', tailscale.lastError?.message || '');
    const permissionLink = find('[data-remote-tailscale-permission]');
    if (permissionLink) { permissionLink.hidden = !tailscale.setupUrl; if (tailscale.setupUrl) permissionLink.href = tailscale.setupUrl; else permissionLink.removeAttribute('href'); }
    setNote('[data-remote-tailscale-permission-help]', tailscale.setupUrl ? tr('Tailscale requires first-time permission for this PC. Open the permission page, allow HTTPS / Funnel, then start this connection again. {service} access still requires a separate approval here.', '이 PC에서 처음 사용하려면 Tailscale의 허용이 필요합니다. 허용 페이지에서 HTTPS / Funnel을 허용한 뒤 연결을 다시 시작하세요. {service} 접근 권한은 이 화면에서 별도로 승인해야 합니다.') : '');
    setText('[data-remote-dirty]', changed() ? tr('Unsaved', '저장 전') : '');
    setText('[data-remote-configuration-short]', active() ? tr('Connected · stop to change settings.','연결 중 · 변경하려면 중지하세요.') : changed() ? tr('Save before starting. Saving does not start or approve access.','시작 전에 저장하세요. 저장만으로 연결하거나 승인하지 않아요.') : '');
    setText('[data-remote-configuration-help]', active() ? tr('Stop this connection before changing its address, tool permissions or startup settings. ChatGPT’s connection is managed separately.', '주소·도구 권한·시작 설정을 바꾸려면 이 연결을 먼저 중지하세요. ChatGPT 연결은 별도로 관리됩니다.') : changed() ? tr('Save these settings before starting. This does not register a connector or approve {service} access.', '시작 전에 설정을 저장하세요. 설정 저장만으로 커넥터를 등록하거나 {service} 접근을 승인하지는 않습니다.') : fixed ? tr('This address stays the same while this PC’s Tailscale device and tailnet name stay the same. A renamed or removed device may require registering a new URL in {service}.', '이 PC의 Tailscale 기기·네트워크 이름을 유지하면 같은 주소를 사용합니다. 기기 이름을 바꾸거나 삭제하면 {service}에 새 주소를 등록해야 할 수 있습니다.') : tr('Use Tailscale Funnel above to keep the same address after restarting AWIW or this PC.', 'AWIW·PC 재시작 후에도 같은 주소를 쓰려면 위에서 Tailscale Funnel을 선택하세요.'));
    setText('[data-remote-start-title]', fixed ? tr('2. Start the stable connection', '2. 같은 주소로 연결 시작') : tr('2. Start a temporary connection', '2. 임시 연결 시작'));
    setText('[data-remote-start-help]', fixed ? tr('Tailscale Funnel publishes only AWIW’s dedicated MCP endpoint. With saved approval enabled, stopping and restarting pauses access without discarding the saved external-service connections. Keep AWIW and Tailscale running while using it.', 'Tailscale Funnel은 AWIW 전용 MCP 주소만 외부에 연결합니다. 승인 저장을 켜면 중지·재시작해도 저장한 외부 서비스 연결을 유지합니다. 사용하는 동안 AWIW와 Tailscale을 실행해 두세요.') : tr('Cloudflare Quick Tunnel needs no Cloudflare account or domain. Closing the browser does not change the address while AWIW keeps running. Stopping the connection or restarting AWIW creates a new address and discards its approvals; register and approve again in {service}.', 'Cloudflare Quick Tunnel은 Cloudflare 계정이나 도메인 없이 사용합니다. AWIW가 실행 중이면 브라우저를 닫아도 주소는 유지됩니다. 연결 중지 후 재시작하거나 AWIW를 재시작하면 주소가 바뀌고 승인이 폐기되므로 {service}에서 다시 등록·승인해야 합니다.'));
    const fullConsent = partnerEnabled() ? hasAppPermission(toolPermissions.selected)
      ? tr('I agree to use all AWIW features after separate OAuth approval, with confirmation for sensitive actions', '별도 OAuth 승인 후 AWIW 전체 기능을 사용하고 위험한 작업은 실행 전에 확인하는 데 동의합니다')
      : hasCreativePermission(toolPermissions.selected)
      ? tr('I agree to connect AWIW creative tools through this HTTPS connection after explicit OAuth approval', 'OAuth 승인 후 이 HTTPS 연결로 AWIW 창작 기능을 사용하는 데 동의합니다')
      : tr('I agree to connect planning and separately approved selected features through this HTTPS connection', '이 HTTPS 연결로 조회 도구와 별도로 승인한 선택 기능을 외부에 연결하는 데 동의합니다') : fixed ? tr('I agree to expose 7 read-only tools through Tailscale Funnel', 'Tailscale Funnel을 통해 조회 도구 7개를 외부에 연결하는 데 동의합니다') : tr('I agree to expose 7 read-only tools through Cloudflare', 'Cloudflare를 통해 조회 도구 7개를 외부에 연결하는 데 동의합니다');
    setText('[data-remote-consent-full]',fullConsent);
    const consentLabel=find('[data-remote-consent-label]');if(consentLabel)consentLabel.title=fullConsent;
    setText('[data-remote-consent-label]', partnerEnabled() ? hasAppPermission(toolPermissions.selected)
      ? tr('I agree to use all AWIW features via HTTPS','AWIW 전체 기능을 외부 연결하는 데 동의')
      : hasCreativePermission(toolPermissions.selected) ? tr('I agree to connect AWIW creative tools via HTTPS','AWIW 창작 기능을 외부 연결하는 데 동의')
      : tr('I agree to connect the selected AWIW tools via HTTPS','선택한 AWIW 도구를 외부 연결하는 데 동의')
      : tr('I agree to expose 7 read-only tools via HTTPS','조회 도구 7개를 외부 연결하는 데 동의'));
    setText('[data-remote-retention-note]', snapshot?.oauth.storage.saved ? tr('OAuth connection data is saved on this Windows account. Saved data does not confirm that a {service} tool call has succeeded; existing token expiry still applies.', 'OAuth 연결 정보를 이 Windows 계정에 저장했습니다. 저장 상태만으로 {service} 도구 호출 성공이 확인되지는 않으며 기존 토큰 만료도 적용됩니다.') : tr('No saved OAuth connection data is confirmed. Enable saving above before starting if you want to reuse approved access after restarting AWIW.', '저장한 OAuth 연결 정보가 확인되지 않았습니다. AWIW 재시작 후 승인한 접근을 재사용하려면 위의 승인 저장을 켠 뒤 시작하세요.'));
    setDisabled('configure', locked || !snapshot?.configurationSupported || !changed());
    setDisabled('forget', locked || !snapshot?.oauth.storage.saved && !snapshot?.oauth.approvedCount);
  }
  function patch() {
    if (!root?.isConnected) return;
    patchServiceGuide();
    const runtime = snapshot?.runtime || {}, client = snapshot?.client || {}, supported = snapshot?.supported === true, isBusy = Boolean(busy), ready = runtime.state === 'ready' && Boolean(runtime.url);
    const evidence = serviceEvidence(), approved = ready && evidence?.approval.confirmed, called = ready && evidence?.call.confirmed;
    root.setAttribute('aria-busy', String(loading || isBusy));
    const preparing = runtime.state === 'starting' && runtime.preparation?.stage, failedStage = failedPreparationStage(runtime);
    const label = runtime.recovery?.pending ? tr('Reconnecting…', '재연결 중…') : !snapshot ? loading ? tr('Loading…', '불러오는 중…') : tr('Status unavailable', '상태 확인 필요') : runtime.state === 'error' && failedStage ? tr(`${preparationLabel(failedStage)} failed`, `${preparationLabel(failedStage)} 실패`) : preparing && ['tunnel', 'dns', 'https'].includes(preparing) ? ({ tunnel: tr('Connecting tunnel…', '터널 연결 중…'), dns: tr('Waiting for DNS…', 'DNS 확인 대기 중…'), https: tr('Checking HTTPS…', 'HTTPS 응답 확인 중…') })[preparing] : ({ stopped: tr('Stopped', '중지됨'), starting: tr('Starting…', '시작 중…'), ready: ready ? tr('HTTPS connection confirmed', 'HTTPS 연결 확인됨') : tr('HTTPS confirmation pending', 'HTTPS 확인 대기 중'), stopping: tr('Stopping…', '중지 중…'), error: tr('Connection error', '연결 오류') })[runtime.state];
    setText('[data-remote-status]', label); find('[data-remote-status]')?.classList.toggle('is-ready', ready); find('[data-remote-status]')?.classList.toggle('is-error', runtime.state === 'error');
    if (feedbackAction === 'start' && ready) feedback = called ? tr('A successful {service} tool call was observed on this connection.', '이 연결에서 {service} 도구 호출 성공을 확인했습니다.') : approved ? tr('{service} approval is valid. Waiting for a successful tool call.', '{service}의 승인이 유효합니다. 도구 호출 성공을 기다립니다.') : (partnerEnabled() && toolPermissions.supported ? snapshot.oauth.partnerApprovedCount : snapshot.oauth.approvedCount) > 0 ? tr('HTTPS connection confirmed. Saved approvals are available across external services; they do not confirm access for {service}. Verify its connection and an actual tool call.', 'HTTPS 연결을 확인했습니다. 저장된 외부 서비스들의 승인이 {service}의 접근 승인을 뜻하지는 않습니다. 해당 서비스의 연결과 실제 도구 호출을 확인하세요.') : toolPermissions.supported ? tr('HTTPS connection confirmed. Register or reconnect the matching URL in {service}, approve its requested permissions here, then test a tool there.', 'HTTPS 연결을 확인했습니다. {service}에서 해당 주소를 등록하거나 다시 연결하고 요청 권한을 여기에서 승인한 뒤 실제 도구 호출을 확인하세요.') : tr('HTTPS connection confirmed. Register the URL in {service}, approve its OAuth request here, then test a tool there.', 'HTTPS 연결을 확인했습니다. {service}에 주소를 등록하고 여기에서 OAuth 요청을 승인한 뒤 도구 호출을 확인하세요.');
    else if (feedbackAction === 'start' && ['stopped', 'error'].includes(runtime.state)) feedback = '';
    if (feedbackAction === 'stop' && runtime.state === 'stopped') feedback = configuration().provider === 'tailscale' ? configuration().rememberApproval ? tr('Connection paused. The same address and saved external-service access are retained. Start it again to resume.', '연결을 일시 중지했습니다. 같은 주소와 저장한 외부 서비스 접근 권한은 유지됩니다. 다시 시작하면 이어서 사용할 수 있습니다.') : tr('Connection stopped. The PC address stays the same, but unsaved external-service access is discarded. Approve again after restarting.', '연결을 중지했습니다. 이 PC의 주소는 유지되지만 저장하지 않은 외부 서비스 접근 권한은 폐기됩니다. 다시 시작한 뒤 승인하세요.') : tr('Connection stopped. Its URL, access tokens and approvals are no longer available.', '연결을 중지했습니다. 이 연결의 주소·접근 토큰·승인은 더 이상 사용할 수 없습니다.');
    setNote('[data-remote-error]', error); setNote('[data-remote-feedback]', feedback);
    const unsupported = find('[data-remote-unsupported]'); if (unsupported) unsupported.hidden = !snapshot || supported;
    const size = Number.isFinite(client.downloadBytes) ? (client.downloadBytes / 1024 / 1024).toFixed(1) : '28';
    setText('[data-remote-client-status]', !snapshot ? tr('Loading…', '불러오는 중…') : client.installed ? tr(`Shared runtime installed${client.version ? ' · ' + client.version : ''}`, `공용 런타임 설치됨${client.version ? ' · ' + client.version : ''}`) : client.installing ? tr('Installing shared runtime…', '공용 런타임 설치 중…') : tr(`Shared runtime · about ${size} MiB`, `공용 런타임 · 약 ${size} MiB`));
    const progress = client.progress, progressElement = find('[data-remote-progress]'), progressWrap = find('[data-remote-progress-wrap]');
    if (progressWrap) progressWrap.hidden = !client.installing;
    if (progressElement) { if (progress?.totalBytes > 0) progressElement.value = Math.min(100, Math.max(0, 100 * (progress.receivedBytes || 0) / progress.totalBytes)); else progressElement.removeAttribute('value'); }
    setText('[data-remote-progress-label]', progress?.totalBytes > 0 ? `${(Math.max(0, progress.receivedBytes || 0) / 1024 / 1024).toFixed(1)} / ${(progress.totalBytes / 1024 / 1024).toFixed(1)} MiB` : tr('Preparing download…', '다운로드 준비 중…'));
    patchConfiguration(isBusy);
    const consentInput = find('#ai-remote-consent'); if (consentInput) { consentInput.checked = consent; consentInput.disabled = !supported || loading || isBusy || active() || changed(); }
    const knownUrl = ready ? runtime.url : configuration().provider === 'tailscale' ? configuration().publicUrl : null;
    setText('[data-remote-url]', knownUrl || tr('Start the connection to get a URL.', '연결을 시작하면 주소가 표시됩니다.'));
    const imageSection = find('[data-remote-image-connection]'); if (imageSection) imageSection.hidden = !partnerEnabled();
    setText('[data-remote-image-url]', configuration().imageUrl || tr('Start the connection to get an image URL.', '연결을 시작하면 이미지 주소가 표시됩니다.'));
    if (toolPermissions.supported) {
      setText('[data-remote-partner-url-label]', tr(`Partner MCP server URL · ${hasAppPermission(toolPermissions.selected) ? appToolSummary(toolPermissions.toolCount) : tr(`${toolPermissions.toolCount} tools`, `도구 ${toolPermissions.toolCount}개`)}`, `Partner MCP 서버 주소 · ${hasAppPermission(toolPermissions.selected) ? appToolSummary(toolPermissions.toolCount) : tr(`${toolPermissions.toolCount} tools`, `도구 ${toolPermissions.toolCount}개`)}`));
      setText('[data-remote-action="copy-image-url"]', tr('Copy Partner URL', 'Partner 주소 복사'));
      setText('[data-remote-partner-register]', hasAppPermission(toolPermissions.selected)
        ? tr('Keep this URL and the same {service} registration. Approve full app access once; future app tools use it without another scope upgrade. Review sensitive actions in {service} chat; no extra AWIW approval button is needed.', '같은 주소와 {service} 등록을 유지하세요. 전체 앱 권한은 한 번 승인하고 이후 앱 도구도 같은 권한을 사용합니다. 민감한 작업은 {service} 채팅에서 확인하며 AWIW의 승인 버튼을 다시 누를 필요가 없습니다.')
        : hasCreativePermission(toolPermissions.selected)
        ? tr('Keep this URL and the same {service} registration. Approve unified creative access once when upgrading from legacy permissions. Future creative tools use that same approval; a tool-list refresh may still be needed in {service}.', '같은 주소와 {service} 등록을 유지하세요. 이전 세부 권한에서 통합 창작 권한으로 전환할 때 한 번 승인합니다. 이후 창작 도구는 같은 승인을 사용하며 {service}의 도구 목록 갱신은 필요할 수 있습니다.')
        : tr('Use this one URL for all selected features. If your existing {service} connector already uses this URL, reconnect it to request added permissions; no new registration is needed. Existing approvals keep their original scope.', '선택한 모든 기능은 이 주소 하나로 사용합니다. 기존 {service} 커넥터가 이미 같은 주소라면 다시 연결해 추가 권한을 요청하세요. 새 등록은 필요하지 않으며 기존 승인은 원래 권한을 유지합니다.'));
      setText('[data-remote-partner-plan]', tr('If an existing connector uses only the read-only URL, keep it or choose to replace it with this Partner URL. {service} may limit custom connectors by plan. AWIW never removes a {service} registration automatically.', '기존 커넥터가 조회 전용 주소를 사용한다면 그대로 유지하거나 Partner 주소로 교체할 수 있습니다. {service} 요금제에 따라 등록 수가 제한될 수 있으며 AWIW가 기존 등록을 자동으로 삭제하지는 않습니다.'));
      setText('[data-remote-call-help]', serviceId === 'gemini'
        ? tr('Start a new Tasks (Spark) thread in Gemini, select @AWIW and request a read-only status check first. Ordinary Chat may not expose AWIW tools for your account or model. Approval, tool discovery and a successful call are checked separately; read-only success does not verify generation or previews.', 'Gemini에서 새 작업(Spark)을 시작하고 @AWIW를 선택한 뒤 조회부터 요청하세요. 계정·모델에 따라 일반 채팅에는 AWIW 도구가 제공되지 않을 수 있습니다. 승인·도구 목록·실제 호출은 별도로 확인하며, 조회 성공만으로 생성·미리보기가 검증되지는 않습니다.')
        : webService().appEntryToolCount && hasAppPermission(toolPermissions.selected)
        ? tr(`{service} imports ${webService().appEntryToolCount} entry tools for ${toolPermissions.toolCount} AWIW functions. Ask it to discover a function, read its schema and make a read-only call. HTTPS readiness, an OAuth approval and successful execution are separate checks.`, `{service}에는 AWIW 기능 ${toolPermissions.toolCount}개를 사용하는 진입 도구 ${webService().appEntryToolCount}개가 등록됩니다. 기능 검색·입력 형식 확인·실제 조회를 요청하세요. HTTPS 준비·OAuth 승인·실제 실행 성공은 서로 다른 확인 단계입니다.`)
        : tr('Verify the selected tools and an actual call in {service}. HTTPS readiness, an OAuth approval and successful execution are separate checks.', '{service}에서 선택한 도구 목록과 실제 호출을 확인하세요. HTTPS 준비·OAuth 승인·실제 실행 성공은 서로 다른 확인 단계입니다.'));
    }
    const sharedApproval = snapshot?.oauth.partnerApprovedCount > 0 || !toolPermissions.supported && snapshot?.oauth.imageApprovedCount > 0;
    setText('[data-remote-image-approval]', approved ? tr('The selected permissions are approved for {service}. Sensitive actions still need their own confirmation.', '선택한 권한이 {service}에 승인되어 있습니다. 민감한 작업은 별도 확인이 필요합니다.') : sharedApproval
      ? tr('A saved approval for these permissions is available for an external service. Each service needs its own OAuth approval. Verify access and actual calls in {service}; the shared count does not confirm this service is approved.', '외부 서비스에 승인한 해당 권한이 저장되어 있습니다. 각 서비스는 자체 OAuth 승인이 필요합니다. 공유 승인 수가 이 서비스의 승인을 뜻하지는 않으므로 {service}에서 접근과 실제 호출을 확인하세요.')
      : toolPermissions.supported ? hasAppPermission(toolPermissions.selected)
        ? tr('Approve full app access once. Saved creative and legacy approvals are preserved without widening.', '전체 앱 권한을 한 번 승인하세요. 저장된 창작·기존 권한은 확대하지 않고 보존합니다.')
        : hasCreativePermission(toolPermissions.selected)
        ? tr('Approve unified creative access once. Legacy approvals are preserved and are not upgraded automatically.', '통합 창작 권한을 한 번 승인하세요. 기존 승인은 보존되며 자동으로 확대하지 않습니다.')
        : tr('Added features require a matching new OAuth approval. Existing approvals do not gain new permissions automatically.', '추가 기능은 해당 범위의 새 OAuth 승인이 필요합니다. 기존 승인에 새 권한이 자동으로 붙지는 않습니다.')
      : tr('Image access needs a separate OAuth approval. The existing read-only approval is unchanged.', '이미지 권한은 별도 OAuth 승인이 필요합니다. 기존 조회 승인은 그대로 유지됩니다.'));
    setText('[data-remote-process]', !snapshot ? '—' : runtime.pid ? tr(`Running · PID ${runtime.pid}`, `실행 중 · PID ${runtime.pid}`) : tr('Not running', '실행 중 아님'));
    setText('[data-remote-https]', ready ? tr('Connection confirmed', '연결 확인됨') : active() ? tr('Waiting for HTTPS confirmation', 'HTTPS 확인 대기 중') : tr('Not connected', '연결되지 않음'));
    patchPreparation(runtime, ready);
    setText('[data-remote-approved]', approved ? tr('Confirmed for {service}', '{service} 승인 확인됨') : ready && evidence ? tr('No matching {service} approval', '일치하는 {service} 승인 없음') : snapshot ? !active() && snapshot.oauth.storage.saved ? tr('Saved on this PC · reconnect to check active approvals', '이 PC에 저장됨 · 연결 후 유효 승인 확인') : tr(`${snapshot.oauth.approvedCount} approved across external services`, `${snapshot.oauth.approvedCount}건 승인 · 외부 서비스 전체`) : '—');
    setText('[data-remote-call]', called ? tr(`Succeeded · ${evidenceTime(evidence.call.lastSuccessAt)}`, `호출 성공 · ${evidenceTime(evidence.call.lastSuccessAt)}`) : tr('Not observed on this connection', '이 연결에서 호출 성공 확인 전'));
    setText('[data-remote-saved-summary]', snapshot?.oauth.storage.saved ? tr('Encrypted on this PC · permissions retained per service.','이 PC에 암호화 저장 · 서비스별 권한 유지') : tr('No saved approval confirmed on this PC.','이 PC에 저장된 승인이 확인되지 않았어요.'));
    patchApprovals(ready, isBusy);
    patchNextStep(ready, isBusy);
    const checked = runtime.checkedAt && Number.isFinite(Date.parse(runtime.checkedAt)) ? new Intl.DateTimeFormat(getLocale() === 'ko' ? 'ko-KR' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(runtime.checkedAt)) : tr('Not checked yet', '아직 확인하지 않음');
    setText('[data-remote-recovery]', snapshot ? recoveryLabel(runtime.recovery) : '—');
    setText('[data-remote-last-exit]', snapshot ? lastExitLabel(runtime.lastExit) : '—');
    setText('[data-remote-checked]', snapshot ? checked : '—'); setNote('[data-remote-runtime-error]', runtime.lastError?.message || '');
    setText('[data-remote-operation]', busy ? ({ install: tr('Installing…', '설치 중…'), configure: tr('Saving connection settings…', '연결 설정 저장 중…'), forget: tr('Revoking saved access…', '저장한 접근 권한 해제 중…'), start: tr('Starting…', '시작 중…'), stop: tr('Stopping…', '중지 중…'), approve: tr('Approving…', '승인 중…'), deny: tr('Denying…', '거부 중…'), 'copy-url': tr('Copying URL…', '주소 복사 중…'), 'copy-image-url': tr('Copying image URL…', '이미지 주소 복사 중…') })[busy] : '');
    setDisabled('refresh', loading || isBusy); setDisabled('install', !supported || loading || isBusy || providerDraft !== 'quick' || client.installed || client.installing || active() || Boolean(runtime.pid));
    const runtimePrepared = configuration().provider === 'tailscale' ? snapshot?.tailscale.ready : client.installed && !client.installing;
    setDisabled('start', !supported || loading || isBusy || !runtimePrepared || active() || Boolean(runtime.pid) || !consent || changed());
    setDisabled('stop', !supported || loading || isBusy || !active() && !runtime.pid);
    setDisabled('copy-url', !supported || loading || isBusy || !ready);
    setDisabled('copy-image-url', !supported || loading || isBusy || !ready || !partnerEnabled() || !configuration().imageUrl);
    for(const caption of root.querySelectorAll('.ai-v3-url-caption'))if(caption.dataset.aiUrlCaption==='partner')caption.title=find('[data-remote-partner-url-label]')?.textContent||caption.textContent;
    onStatus({ loaded:Boolean(snapshot), loading, error:Boolean(error), supported:snapshot?.supported, ready, recovering:runtime.recovery?.pending === true, pending:snapshot?.oauth.pending.length || 0, state:runtime.state || 'stopped' });
  }
  function clearPoll() { if (timer !== null) clearTimeout(timer); timer = null; }
  function pauseReads() {
    clearPoll(); sequence++; loading = false;
    for (const controller of statusRequests) { controller.abort(); pending.delete(controller); }
    statusRequests.clear();
  }
  function schedule() {
    clearPoll();
    if (!canRead() || !snapshot?.supported || busy || statusRequests.size) return;
    const runtimePolling = active() || snapshot.client.installing;
    if (runtimePolling || discovering()) {
      // Poll login only while it is needed, and back off during a long installation/sign-in.
      const interval = runtimePolling ? pollIntervalMs : discoveryIntervalMs * Math.min(6, 1 + Math.floor(discoveryAttempts / 12));
      timer = setTimeout(() => { timer = null; void read({ quiet: true }); }, interval);
    }
  }
  async function read({ quiet = false } = {}) {
    if (!canRead() || loading || busy || statusRequests.size) return;
    const token = epoch, attempt = ++sequence;
    if (!quiet) { loading = true; error = ''; patch(); }
    try { const result = await request(); if (!current(token) || attempt !== sequence || !canRead()) return; accept(result); discoveryAttempts = discovering() ? discoveryAttempts + 1 : 0; error = ''; if (!quiet) { feedback = ''; feedbackAction = ''; } }
    catch (reason) { if (current(token) && attempt === sequence) { approvalStatusConfirmed = false; error = reason.name === 'AbortError' ? tr('Status request timed out. Refresh to check again.', '상태 요청 시간이 초과됐습니다. 새로고침해서 다시 확인하세요.') : reason.message; } }
    finally { if (current(token) && attempt === sequence) { loading = false; patch(); schedule(); } }
  }
  async function mutate(action) {
    if (!canObserve() || busy || !snapshot || find(`[data-remote-action="${action}"]`)?.disabled || action === 'start' && !consent) return;
    const token = epoch; busy = action; error = ''; feedback = ''; feedbackAction = ''; pauseReads(); patch();
    try {
      const body = action === 'start' ? { allowPublicAccess: true } : action === 'configure' ? { provider: providerDraft, rememberApproval: rememberDraft, autoStart: autoStartDraft,
        ...(toolPermissions.supported ? { toolCapabilities: toolDraft, allowImageGeneration: toolDraft.includes('image-create') || hasAuthoringPermission(toolDraft) } : { allowImageGeneration: imageDraft }) } : {};
      const result = await request(action === 'forget' ? '/oauth/forget' : '/' + action, body); if (!current(token)) return;
      accept(result); feedbackAction = action;
      if (action === 'configure') { configurationEdited = false; providerDraft = configuration().provider; rememberDraft = configuration().rememberApproval; autoStartDraft = configuration().autoStart; imageDraft = Boolean(configuration().allowImageGeneration); toolDraft = [...toolPermissions.selected]; consent = false; }
      feedback = ({ install: tr('Shared runtime installation requested. Follow its progress here.', '공용 런타임 설치를 요청했습니다. 이 화면에서 진행 상태를 확인하세요.'), configure: tr('Connection settings saved. This does not approve a new {service} request.', '연결 설정을 저장했습니다. 새로운 {service} 요청을 승인한 것은 아닙니다.'), forget: tr('Saved external-service access revoked. Approve the connection in {service} again before using it.', '저장한 외부 서비스 접근 권한을 모두 해제했습니다. 다시 사용하려면 각 서비스에서 연결을 승인하세요.'), start: tr('Connection start requested. Waiting for HTTPS confirmation.', '연결 시작을 요청했습니다. HTTPS 연결 확인을 기다리고 있습니다.'), stop: tr('Waiting for connection stop confirmation.', '연결 중지 완료를 확인하고 있습니다.') })[action];
    } catch (reason) {
      if (!current(token)) return;
      approvalStatusConfirmed = false;
      error = reason.name === 'AbortError' ? tr('The request could not be confirmed. Refresh before trying again.', '요청 결과를 확인하지 못했습니다. 다시 시도하기 전에 새로고침하세요.') : reason.message;
      try { const result = await request(); if (current(token)) accept(result); } catch { /* Preserve the original error. */ }
    } finally { if (current(token)) { busy = ''; patch(); schedule(); } }
  }
  async function decide(action, id, button) {
    const item = snapshot?.oauth.pending.find(item => item.id === id);
    if (!canObserve() || busy || loading || button.disabled || !APPROVAL_ID.test(id) || !item || !approvalStatusConfirmed || snapshot.runtime.state !== 'ready' || Date.parse(item.expiresAt) <= Date.now()) return;
    const token = epoch; busy = action; error = ''; feedback = ''; feedbackAction = ''; pauseReads(); patch();
    try {
      const result = await request('/oauth/' + action, { id }); if (!current(token)) return;
      accept(result); feedback = action === 'approve' && toolPermissions.supported && item.isPartner
        ? hasAppPermission(item.capabilities)
          ? tr('Full app access approved. Return to the requesting service to finish connecting. Review sensitive actions in the requesting service’s chat; no extra AWIW approval button is needed.', '전체 앱 권한을 승인했습니다. 요청한 서비스에서 연결을 완료하세요. 민감한 작업은 요청한 서비스의 채팅에서 확인하며 AWIW의 승인 버튼을 다시 누를 필요가 없습니다.')
          : hasCreativePermission(item.capabilities)
          ? tr('AWIW creative access was approved for current and future creative tools. Return to the requesting service to finish connecting and test an actual call.', '현재 및 앞으로 제공되는 AWIW 창작 기능 사용을 승인했습니다. 요청한 서비스에서 연결을 완료하고 실제 도구 호출을 확인하세요.')
          : tr('The requested selected features were approved. Return to the requesting service to finish connecting and test the tools.', '요청된 선택 기능을 승인했습니다. 요청한 서비스에서 연결을 완료하고 도구 호출을 확인하세요.')
        : action === 'approve' && item.isImage ? tr('Image creation and saving approved. Return to the requesting service to finish connecting, then test the tools.', '이미지 생성·저장 권한을 승인했습니다. 요청한 서비스에서 연결을 완료하고 도구 호출을 확인하세요.') : action === 'approve' ? tr('Read-only access approved. Return to the requesting service to finish connecting, then test a tool call.', '조회 권한을 승인했습니다. 요청한 서비스에서 연결을 완료한 뒤 도구 호출을 확인하세요.') : tr('Connection request denied.', '연결 요청을 거부했습니다.');
    } catch (reason) {
      if (!current(token)) return;
      approvalStatusConfirmed = false;
      error = reason.name === 'AbortError' ? tr('The approval result could not be confirmed. Refresh before trying again.', '승인 결과를 확인하지 못했습니다. 다시 시도하기 전에 새로고침하세요.') : reason.message;
      try { const result = await request(); if (current(token)) accept(result); } catch { /* Keep actions disabled until status can be confirmed. */ }
    } finally { if (current(token)) { busy = ''; patch(); schedule(); } }
  }
  async function copy(action) {
    if (!canObserve() || busy || find(`[data-remote-action="${action}"]`)?.disabled) return;
    const token = epoch; busy = action; error = ''; feedback = ''; feedbackAction = ''; pauseReads(); patch();
    try {
      if (!globalThis.navigator?.clipboard?.writeText) throw new Error();
      await globalThis.navigator.clipboard.writeText(action === 'copy-image-url' ? configuration().imageUrl : snapshot.runtime.url);
      if (current(token)) feedback = tr('URL copied. Register it in {service}.', '주소를 복사했습니다. {service}에 등록하세요.');
    } catch {
      if (current(token)) error = tr('URL could not be copied. Check clipboard permission and try again.', '주소를 복사하지 못했습니다. 클립보드 권한을 확인하고 다시 시도하세요.');
    } finally { if (current(token)) { busy = ''; patch(); schedule(); } }
  }
  function visibilityChanged() {
    if (!canRead()) { pauseReads(); approvalStatusConfirmed = false; patch(); return; }
    if (!visible) { approvalStatusConfirmed = false; patch(); }
    clearPoll(); void read({ quiet: Boolean(snapshot) });
  }
  function setVisible(value) {
    const next = value === true;
    if (visible === next) return;
    visible = next;
    if (visible && observeSummary) { approvalStatusConfirmed = false; patch(); }
    visibilityChanged();
  }
  function setService(value) {
    if (!Object.hasOwn(WEB_SERVICES, value)) throw new TypeError('Choose a supported web service.');
    if (serviceId === value) return;
    serviceId = value; feedback = ''; feedbackAction = '';
    // One transport owner and the same controls survive changing the guide.
    // This is UI selection only: it never configures, starts or approves access.
    patch();
  }
  function mount(element, { visible: initiallyVisible = true, observeSummary: summary = false } = {}) {
    unmount(); root = element; visible = initiallyVisible; observeSummary = summary === true; snapshot = null; loading = false; busy = ''; consent = false; error = ''; feedback = ''; feedbackAction = ''; approvalStatusConfirmed = false; providerDraft = 'quick'; rememberDraft = false; autoStartDraft = false; imageDraft = false; configurationEdited = false; discoveryAttempts = 0;
    toolDraft = []; toolPermissions = readToolPermissions(undefined);
    if (!root) return;
    observedDocument = root.ownerDocument; observedWindow = observedDocument.defaultView;
    observedDocument.addEventListener('visibilitychange', visibilityChanged); observedWindow?.addEventListener('focus', visibilityChanged);
    root.innerHTML = render();
    arrangeRemoteAiConnection(root, tr);
    root.onclick = event => { const choice = event.target.closest?.('[data-remote-provider-choice]'); if (choice && !choice.disabled) { const select = find('#ai-remote-provider'); if (select && !select.disabled) { select.value = choice.dataset.remoteProviderChoice; select.dispatchEvent(new root.ownerDocument.defaultView.Event('change', { bubbles:true })); } return; } const guide = event.target.closest?.('[data-remote-guide-target]'); if (guide && !guide.disabled) { const destination = find(guide.dataset.remoteGuideTarget); for(let parent=destination?.parentElement;parent&&parent!==root;parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true; destination?.scrollIntoView?.({ block: 'center', behavior: 'smooth' }); destination?.focus({ preventScroll: true }); return; } const approval = event.target.closest?.('[data-oauth-action]'); if (approval && !approval.disabled && ['approve', 'deny'].includes(approval.dataset.oauthAction)) return decide(approval.dataset.oauthAction, approval.dataset.oauthId, approval); const button = event.target.closest?.('[data-remote-action]'); if (!button || button.disabled) return; const action = button.dataset.remoteAction; if (action === 'refresh') return read(); if (['copy-url', 'copy-image-url'].includes(action)) return copy(action); if (['install', 'start', 'stop', 'configure', 'forget'].includes(action)) return mutate(action); };
    root.onchange = event => {
      const target = event.target;
      if (target.disabled) return;
      if (target.id === 'ai-remote-consent') consent = target.checked;
      else if (target.id === 'ai-remote-provider' && PROVIDERS.has(target.value)) { providerDraft = target.value; if (providerDraft === 'quick') { rememberDraft = false; autoStartDraft = false; } configurationEdited = true; consent = false; }
      else if (target.id === 'ai-remote-remember-approval') { rememberDraft = target.checked; if (!rememberDraft) autoStartDraft = false; configurationEdited = true; consent = false; }
      else if (target.dataset.aiRemoteCapability) { toolDraft = changeCapability(toolDraft, target.dataset.aiRemoteCapability, target.checked, toolPermissions.selected); imageDraft = toolDraft.includes('image-create') || hasAuthoringPermission(toolDraft); configurationEdited = true; consent = false; }
      else if (target.id === 'ai-remote-auto-start') { autoStartDraft = target.checked && rememberDraft && providerDraft === 'tailscale'; configurationEdited = true; consent = false; }
      else return;
      if (!discovering()) discoveryAttempts = 0;
      patch(); schedule();
    };
    return read();
  }
  function unmount() { epoch++; sequence++; clearPoll(); observedDocument?.removeEventListener('visibilitychange', visibilityChanged); observedWindow?.removeEventListener('focus', visibilityChanged); observedDocument = null; observedWindow = null; for (const controller of pending) controller.abort(); pending.clear(); statusRequests.clear(); if (root) { root.onclick = null; root.onchange = null; } approvalRows.clear(); root = null; snapshot = null; loading = false; busy = ''; consent = false; approvalStatusConfirmed = false; }
  return { render, mount, unmount, setVisible, setService, refresh: read };
}
