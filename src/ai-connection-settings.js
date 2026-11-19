import { getLocale } from './i18n.js';
import {arrangeAiConnectionHelp} from './settings-layout-v2.js';
import { createRemoteAiConnectionSettings } from './remote-ai-connection-settings.js';
import { keyExpiryPresentation, renderKeyExpiryFields, renderOpenAiConnectionGuide } from './openai-connection-guide.js';
import { readToolPermissions, sameCapabilities, renderToolPermissionOptions, patchToolPermissionOptions,
  changeCapability, hasAuthoringPermission, hasAppOption, savedPermissionSummary } from './ai-capability-options.js';

const STATES = new Set(['stopped', 'starting', 'running', 'ready', 'stopping', 'error']);
const ACTIVE = new Set(['starting', 'running', 'ready', 'stopping']);
const ENDPOINT = '/api/ai-connections';

export function createAiConnectionSettings({ escapeHtml, toast = () => {}, pollIntervalMs = 2500 } = {}) {
  const esc = value => escapeHtml ? escapeHtml(String(value ?? '')) : String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const tr = (en, ko) => getLocale() === 'ko' ? ko : en;
  let root = null, epoch = 0, sequence = 0, snapshot = null, loaded = false, loading = false, busy = '';
  let error = '', feedback = '', feedbackAction = '', keyDraft = '', tunnelDraft = '', rememberDraft = false, startupDraft = false, tunnelEdited = false, rememberEdited = false, startupEdited = false;
  let timer = null, imageDraft = false, imageEdited = false;
  let toolDraft = [], toolPermissions = readToolPermissions(undefined);
  let selectedTarget = 'openai', remoteStatus = null;
  const remote = createRemoteAiConnectionSettings({ pollIntervalMs, onStatus: value => { remoteStatus = value; patchTargets(); } });
  let remoteMounted = false, localAppDraft = false;
  let expiryDraft = { mode: 'unknown' }, expiryEdited = false;
  const pending = new Set();
  const current = token => Boolean(root && token === epoch);
  const find = selector => root?.querySelector(selector);
  const state = () => snapshot?.openai?.runtime?.state || 'stopped';
  const active = () => ACTIVE.has(state()) || Number(snapshot?.openai?.runtime?.pid) > 0;
  const configured = () => snapshot?.openai?.configuration || {};
  const client = () => snapshot?.openai?.client || {};
  const storageUpdatesSupported = () => snapshot?.openai?.capabilities?.credentialStorageUpdate === true;
  const expiryUpdatesSupported = () => snapshot?.openai?.capabilities?.credentialExpiryUpdate === true;
  const currentExpiry = () => configured().credential?.expiry || { mode: 'unknown' };
  const expiryValue = () => keyDraft.trim() && !expiryEdited ? { mode: 'unknown' } : expiryDraft;
  const expiryChanged = () => expiryUpdatesSupported() && expiryEdited && JSON.stringify(expiryDraft) !== JSON.stringify(currentExpiry());
  const expiryInvalid = () => expiryUpdatesSupported() && expiryValue().mode === 'date' && !expiryValue().date;
  const startupUpdatesSupported = () => snapshot?.openai?.capabilities?.startupUpdate === true;
  const imageUpdatesSupported = () => snapshot?.openai?.capabilities?.imageGenerationUpdate === true;
  const toolUpdatesSupported = () => snapshot?.openai?.capabilities?.toolPermissionsUpdate === true && toolPermissions.supported;
  const localConfiguration = () => localAppDraft && snapshot?.local?.app ? snapshot.local.app : snapshot?.local;
  const configurationChanged = () => tunnelDraft.trim() !== (configured().tunnelId || '') || Boolean(keyDraft.trim());
  const storageChanged = () => storageUpdatesSupported() && Boolean(configured().credential?.configured) && rememberDraft !== (configured().credential.storage === 'windows-dpapi');
  const startupChanged = () => startupUpdatesSupported() && startupDraft !== (configured().autoStart === true);
  const imageChanged = () => toolUpdatesSupported() ? !sameCapabilities(toolDraft, toolPermissions.selected)
    : imageUpdatesSupported() && imageDraft !== (configured().allowImageGeneration === true);
  const changed = () => configurationChanged() || storageChanged() || startupChanged() || imageChanged() || expiryChanged();

  async function request(path = '', body) {
    const controller = new AbortController(); pending.add(controller);
    const timeout = setTimeout(() => controller.abort(), 30000);
    try {
      const response = await fetch(ENDPOINT + path, { signal: controller.signal, headers: { Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }) }, ...(body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error?.message || tr('The request failed. Try again.', '요청에 실패했습니다. 다시 시도하세요.'));
      return result;
    } finally { clearTimeout(timeout); pending.delete(controller); }
  }
  function accept(result) {
    if (!result?.local || !result.openai?.client || !result.openai.configuration || !STATES.has(result.openai.runtime?.state))
      throw new Error(tr('Connection status was not returned correctly. Refresh to check again.', '연결 상태를 올바르게 받지 못했습니다. 새로고침해서 다시 확인하세요.'));
    const permissions = readToolPermissions(result.openai.toolPermissions, result.openai.configuration.allowImageGeneration === true);
    if (loaded && !keyDraft.trim() && result.openai.configuration.keyExpiryRevision !== configured().keyExpiryRevision) expiryEdited = false;
    snapshot = result; toolPermissions = permissions; loaded = true;
    if (!tunnelEdited) tunnelDraft = result.openai.configuration.tunnelId || '';
    if (!rememberEdited) rememberDraft = result.openai.configuration.credential?.storage === 'windows-dpapi';
    if (!expiryEdited) expiryDraft = { ...currentExpiry() };
    if (!startupEdited) startupDraft = startupUpdatesSupported() && result.openai.configuration.autoStart === true;
    if (!imageEdited) { toolDraft = [...permissions.selected]; imageDraft = permissions.selected.includes('image-create') || hasAuthoringPermission(permissions.selected); }
  }
  function statusLabel() {
    if (!loaded) return loading ? tr('Loading…', '불러오는 중…') : tr('Status unavailable', '상태 확인 필요');
    const runtime = snapshot.openai.runtime;
    if (runtime.controlPlane && !['stopped', 'stopping'].includes(runtime.state)) {
      if (runtime.controlPlane.state === 'rejected') return runtime.controlPlane.code === 'mcp_access_denied'
        ? tr('Tunnel access denied', '터널 접근 거부됨') : tr('Secret key rejected', '터널 시크릿키 거부됨');
      if (runtime.controlPlane.state === 'limited') return tr('Relay temporarily limited', '중계 연결 일시 제한');
      if (runtime.controlPlane.state === 'unavailable') return tr('Relay verification unavailable', '중계 접속 확인 불가');
      if (verifiedReady(runtime)) return tr('Local server + relay polling verified', '로컬 서버·중계 접속 확인됨');
      if (runtime.controlPlane.state === 'checking' || runtime.localReady === true) return tr('Checking relay connection…', '중계 접속 확인 중…');
    }
    if (verifiedReady(runtime)) return tr('Tunnel ready', '터널 준비됨');
    return ({ stopped: tr('Stopped', '중지됨'), starting: tr('Starting…', '시작 중…'), running: tr('Running · connecting', '실행 중 · 접속 확인 중'), ready: tr('Running · connecting', '실행 중 · 접속 확인 중'), stopping: tr('Stopping…', '중지 중…'), error: tr('Connection error', '연결 오류') })[runtime.state];
  }
  function verifiedReady(runtime) {
    return runtime.state === 'ready' && runtime.ready === true && (!runtime.controlPlane || runtime.localReady === true && runtime.controlPlane.state === 'accepted');
  }
  function hostEvidence() {
    const value = snapshot?.openai?.hostEvidence;
    const read = (item, discovery = false) => {
      const at = typeof item?.lastSuccessAt === 'string' && item.lastSuccessAt.length <= 32 && Number.isFinite(Date.parse(item.lastSuccessAt)) ? item.lastSuccessAt : null;
      const toolCount = Number.isSafeInteger(item?.toolCount) && item.toolCount >= 0 && item.toolCount <= 100000 ? item.toolCount : null;
      return { confirmed: item?.confirmed === true && Boolean(at) && (!discovery || item.toolCount === null || toolCount !== null), lastSuccessAt: at, toolCount };
    };
    return { discovery: read(value?.discovery, true), call: read(value?.call) };
  }
  function verifiedMessage() {
    const evidence = hostEvidence();
    return evidence.call.confirmed ? tr('A successful external tool call was observed on this tunnel.', '이 터널에서 외부 도구 호출 성공을 확인했습니다.') : evidence.discovery.confirmed ? tr('The external client received the MCP tool list. Make a tool call to complete the check.', '외부 클라이언트에 MCP 도구 목록을 전달했습니다. 도구를 호출하면 연결 확인이 완료됩니다.') : tr('Local server and relay polling verified. Test an AWIW read tool through this tunnel in ChatGPT or Codex.', '로컬 서버와 중계 접속을 확인했습니다. ChatGPT·Codex에서 이 터널을 통해 AWIW 조회 도구를 호출해보세요.');
  }
  function diagnosticMessage(runtime) {
    const diagnostic = snapshot?.diagnostic;
    if (!diagnostic) return '';
    if (!runtime.controlPlane) return diagnostic.message || '';
    if (diagnostic.ok === true && runtime.state === 'stopped' && !runtime.pid) {
      return tr('Configuration check passed. Start the tunnel, then test an AWIW read tool through it in ChatGPT or Codex.',
        '설정 검사를 통과했습니다. 터널을 시작한 뒤 ChatGPT·Codex에서 이 터널을 통해 AWIW 조회 도구를 호출해보세요.');
    }
    if (diagnostic.ok === true && verifiedReady(runtime)) return verifiedMessage();
    return authenticationMessage(runtime.controlPlane.code || runtime.lastError?.code)
      || tr('The local tunnel is not ready. Check its status and retry.', '로컬 터널이 아직 준비되지 않았습니다. 상태를 확인하고 다시 시도하세요.');
  }
  function authenticationMessage(code) {
    if (code === 'mcp_key_rejected') return tr('OpenAI rejected the tunnel secret key (401). It may have expired or been revoked. Stop the tunnel, replace the key and save. Keep the tunnel ID and plugin registration.', 'OpenAI가 터널 시크릿키를 거부했습니다(401). 만료되거나 폐기된 키일 수 있습니다. 터널을 중지하고 키를 교체·저장하세요. 터널 ID와 플러그인 등록은 유지하세요.');
    if (code === 'mcp_access_denied') return tr('OpenAI denied tunnel access (403). Check the key’s Tunnels Read/Use permissions and organization access. Keep the tunnel ID and plugin registration.', 'OpenAI가 터널 접근을 거부했습니다(403). 키의 Tunnels Read·Use 권한과 조직 접근 권한을 확인하세요. 터널 ID와 플러그인 등록은 유지하세요.');
    if (['mcp_control_plane_rate_limited', 'mcp_control_plane_limited'].includes(code)) return (
      code === 'mcp_control_plane_rate_limited'
        ? tr('The relay reported a request limit (429). ', '중계 연결에서 요청 제한(429)을 알렸습니다. ')
        : tr('The relay reported limited availability. ', '중계 연결에서 일시적인 제한을 알렸습니다. ')
    ) + tr('Wait before checking again; no retry delay was provided. Previously accepted work may still be running. Check its status before resubmitting it.',
      '대기한 뒤 상태를 확인하세요. 재시도까지의 대기 시간은 제공되지 않았습니다. 이미 접수된 작업은 진행 중일 수 있으므로 다시 요청하기 전에 작업 상태를 확인하세요.');
    if (['mcp_control_plane_unavailable', 'mcp_control_plane_timeout'].includes(code)) return tr('The official tunnel client has not confirmed relay polling. Check the network and run Check again. A running local server does not confirm the ChatGPT connection.', '공식 터널 클라이언트의 중계 접속을 확인하지 못했습니다. 네트워크를 확인하고 연결 검사를 다시 실행하세요. 로컬 서버 실행만으로 ChatGPT 연결을 확인할 수는 없습니다.');
    return '';
  }
  function runtimeMessage(runtime) {
    const code = runtime.controlPlane?.code || runtime.lastError?.code;
    const message = authenticationMessage(code);
    if (message) return message;
    if (!runtime.controlPlane) return runtime.lastError?.message || '';
    return runtime.lastError ? tr('The tunnel could not complete this operation. Check its status and saved settings before retrying.', '터널 작업을 완료하지 못했습니다. 실행 상태와 저장한 설정을 확인한 뒤 다시 시도하세요.') : '';
  }
  function remoteLabel(runtime) {
    if (!runtime.controlPlane) return verifiedReady(runtime) ? tr('Connection confirmed', '연결 확인됨') : active() ? tr('Waiting for connection confirmation', '연결 확인 대기 중') : tr('Not connected', '연결되지 않음');
    if (runtime.state === 'stopped') return tr('Not connected', '연결되지 않음');
    if (runtime.state === 'stopping') return tr('Stopping…', '중지 중…');
    const local = runtime.localReady === true ? tr('Local server ready · ', '로컬 서버 준비됨 · ') : '';
    if (runtime.controlPlane.state === 'rejected') return local + (runtime.controlPlane.code === 'mcp_access_denied'
      ? tr('Access denied (403)', '접근 거부(403)') : tr('Secret key rejected (401)', '터널 시크릿키 거부(401)'));
    if (runtime.controlPlane.state === 'limited') return local + tr('Relay temporarily limited', '중계 연결 일시 제한');
    if (runtime.controlPlane.state === 'unavailable') return local + tr('Relay polling check unavailable', '중계 접속 확인 불가');
    if (verifiedReady(runtime)) return tr('Local server + relay polling verified', '로컬 서버·중계 접속 확인됨');
    if (runtime.controlPlane.state === 'accepted') return tr('Relay polling verified · waiting for local server', '중계 접속 확인됨 · 로컬 서버 준비 대기 중');
    return local + tr('Checking relay connection…', '중계 접속 확인 중…');
  }
  function credentialLabel() {
    const credential = configured().credential;
    if (!credential?.configured) return tr('No secret key', '터널 시크릿키 없음');
    return credential.storage === 'windows-dpapi' ? tr('Saved on this PC', '이 PC에 저장됨') : tr('Available until AWIW exits', 'AWIW를 종료할 때까지 사용 가능');
  }
  function patchTargets() {
    if (!root) return;
    const runtime = snapshot?.openai?.runtime || {};
    for (const button of root.querySelectorAll('[data-ai-target]')) {
      const id = button.dataset.aiTarget, selected = id === selectedTarget;
      button.setAttribute('aria-current', selected ? 'page' : 'false');
      let label = loading ? tr('Checking…', '확인 중…') : tr('Check connection', '확인 필요'), ready = false;
      if (id === 'openai' && loaded) { ready = verifiedReady(runtime); label = ready ? tr('Relay ready', '중계 준비됨') : active() ? tr('Connecting', '연결 중') : tr('Stopped', '중지됨'); }
      else if (['remote', 'grok', 'gemini-web'].includes(id) && remoteStatus) {
        ready = remoteStatus.loaded && remoteStatus.ready && !remoteStatus.error;
        label = remoteStatus.error ? tr('Check connection', '확인 필요') : !remoteStatus.loaded ? tr('Checking…', '확인 중…') : remoteStatus.recovering ? tr('Reconnecting…', '재연결 중…') : remoteStatus.pending ? tr(`${remoteStatus.pending} pending`, `요청 ${remoteStatus.pending}`) : ready ? tr('HTTPS ready', 'HTTPS 준비됨') : remoteStatus.state === 'starting' ? tr('Connecting', '연결 중') : remoteStatus.supported === false ? tr('Unavailable', '사용 불가') : remoteStatus.state === 'error' ? tr('Connection error', '연결 오류') : tr('Stopped', '중지됨');
      }
      else if (!['openai','remote','grok','gemini-web'].includes(id) && loaded) label = tr('Config ready', '설정 준비됨');
      const status = button.querySelector('[data-ai-target-status]'); if (status && status.textContent !== label) status.textContent = label;
      button.dataset.state = ready ? 'ready' : 'neutral';
    }
    const evidence = hostEvidence(), relay = verifiedReady(runtime);
    const flow = { client: client().installed === true, config: Boolean(configured().tunnelId && configured().credential?.configured), relay,
      service: relay && (evidence.discovery.confirmed || evidence.call.confirmed), call: relay && evidence.call.confirmed };
    for (const step of root.querySelectorAll('[data-ai-flow-step]')) {
      const key = step.dataset.aiFlowStep; step.dataset.state = flow[key] ? 'done' : key === 'relay' && active() ? 'active' : 'pending';
      step.title = key === 'service' ? flow.service ? tr('Successful external MCP response observed on this tunnel.', '이 터널에서 외부 MCP 응답 성공을 확인했습니다.') : tr('Waiting for a successful external MCP response on this tunnel.', '이 터널의 외부 MCP 응답 성공을 기다립니다.') : key === 'call' ? flow.call ? tr(`Succeeded · ${formatTime(evidence.call.lastSuccessAt)}`, `호출 성공 · ${formatTime(evidence.call.lastSuccessAt)}`) : tr('Call an AWIW read tool from ChatGPT or Codex through this tunnel.', 'ChatGPT·Codex에서 이 터널을 통해 AWIW 조회 도구를 호출해보세요.') : '';
    }
  }
  function selectTarget(value) {
    if (!['openai','remote','grok','gemini-web','json','toml','gemini','generic'].includes(value)) return;
    selectedTarget = value;
    const webTarget = ['openai','remote','grok','gemini-web'].includes(value), useRemote = ['remote','grok','gemini-web'].includes(value);
    const local = find('.ai-v3-local-panel'), web = find('.ai-tunnel-region'); if (local) local.hidden = webTarget; if (web) web.hidden = !webTarget;
    const provider = find('#ai-web-provider'); if (webTarget && provider) provider.value = value;
    if (useRemote) remote.setService(value === 'gemini-web' ? 'gemini' : value === 'grok' ? 'grok' : 'claude');
    const openai = find('[data-ai-web-provider="openai"]'), panel = find('[data-ai-web-provider="remote"]'); if (openai) openai.hidden = !webTarget || useRemote; if (panel) panel.hidden = !useRemote;
    if (useRemote && !remoteMounted) { remoteMounted = true; void remote.mount(panel); } else if (remoteMounted) remote.setVisible(useRemote);
    if (!webTarget) { const format = find('#ai-config-format'); if (format) format.value = value; updateCode(); setText('[data-ai-local-selected-title]', ({ json:'Claude Desktop', toml:tr('Codex local connection','Codex 로컬 연결'), gemini:'Gemini CLI', generic:tr('Other MCP app','기타 MCP 앱') })[value]); }
    patchTargets();
  }
  function render() {
    return `<section class="settings-workspace settings-ai-connections-workspace" aria-busy="true">
      <header class="studio-heading settings-studio-heading"><div><span class="studio-kicker">${tr('Settings / AI connections', '설정 / 외부 AI 연결')}</span><h1>${tr('AI connections', '외부 AI 연결')}</h1></div><p>${tr('Connect an AI app to local AWIW tools.', 'AI 앱에서 로컬 AWIW의 도구를 사용합니다.')}</p></header>
      <div class="settings-regions settings-connections-regions ai-connection-regions">
        <section class="settings-region" aria-labelledby="ai-local-title">
          <header class="settings-region-header"><div class="settings-region-heading"><h2 id="ai-local-title">${tr('Desktop MCP apps', '데스크톱 MCP 앱')}</h2><p>${tr('Local connection · no cloud tunnel', '로컬 연결 · 클라우드 터널 불필요')}</p></div><span class="settings-state" data-ai-local-status></span></header>
          <div class="settings-region-body">
            <div class="settings-section"><h3>${tr('Connect your MCP app', '사용하는 MCP 앱에 연결')}</h3><p class="settings-field-note muted">${tr('Choose your app, then add AWIW in its MCP settings. Keep AWIW running while you use the connection.', '사용할 앱을 선택하고 해당 앱의 MCP 설정에 AWIW를 등록하세요. 연결을 사용하는 동안 AWIW는 실행해 두세요.')}</p></div>
            <div class="settings-section ai-local-configuration">
              <h3>${tr('1. Add the configuration in your app', '1. 앱에 설정 등록')}</h3>
              <label class="field" for="ai-config-format">${tr('App to use', '사용할 앱')}<select id="ai-config-format"><option value="json">Claude Desktop</option><option value="toml">Codex</option><option value="gemini">Gemini CLI</option><option value="generic">${tr('Other local MCP app (JSON)', '기타 로컬 MCP 앱 (공통 JSON)')}</option></select></label>
              <label class="settings-row"><span>${tr('Use all AWIW features', 'AWIW 전체 기능 사용')}<small>${tr('Choose this before copying to include the full app tools. Keep it off for the existing 7 read-only tools. This changes only the configuration text; register it yourself in your MCP app. Sensitive actions require confirmation in AWIW when executed.', '전체 앱 도구를 사용하려면 복사하기 전에 선택하세요. 끄면 기존 조회 도구 7개를 사용합니다. 설정 텍스트만 바뀌므로 외부 MCP 앱에 직접 등록하세요. 민감한 작업은 실행할 때 AWIW에서 확인합니다.')}</small></span><input id="ai-local-full-app" type="checkbox" disabled></label>
              <p id="ai-local-register" class="settings-field-note" data-ai-local-register></p><p class="settings-field-note muted" data-ai-local-location></p>
              <label class="field ai-connection-config-label" for="ai-local-config"><span data-ai-local-config-label>${tr('Configuration to register', '등록할 설정')}</span><textarea id="ai-local-config" readonly spellcheck="false" aria-describedby="ai-local-generated ai-local-register ai-local-profile"></textarea></label>
              <div class="ai-connection-toolbar"><button type="button" class="button" data-ai-action="copy" disabled>${tr('Copy configuration', '설정 복사')}</button><span class="settings-field-note" data-ai-copy-status role="status"></span></div>
              <p id="ai-local-generated" class="settings-field-note muted">${tr('This is a working configuration generated from the current AWIW installation, running Node and actual port, not an example. Register it again after moving AWIW or changing its port.', '현재 AWIW 설치 위치·실행 Node·실제 사용 포트로 자동 생성한 설정이며 예제가 아닙니다. AWIW를 옮기거나 포트를 바꾸면 새 설정을 다시 등록하세요.')}</p>
              <p class="settings-field-note muted">${tr('Copy configuration only copies text; it does not register AWIW in the app. Keep the app’s existing settings and add or update only awiw-local.', '설정 복사는 텍스트만 복사하며 앱에 자동 등록하지 않습니다. 외부 앱의 기존 설정을 덮어쓰지 말고 awiw-local 항목만 추가하거나 갱신하세요.')}</p>
            </div>
            <div class="settings-section"><h3>${tr('2. Check the connection in your app', '2. 앱에서 연결 확인')}</h3><p class="settings-field-note" data-ai-local-confirm></p><div class="ai-connection-links"><a data-ai-local-guide href="https://modelcontextprotocol.io/docs/2026-07-28/develop/connect-local-servers" target="_blank" rel="noopener noreferrer">${tr('Official setup guide', '공식 설정 안내')}</a></div></div>
            <div class="settings-section"><h3>${tr('What is shared', '연결에 제공하는 정보')}</h3><p id="ai-local-profile" class="settings-field-note muted">${tr('Planning profile: 7 read-only tools for environments, runtime status, model readiness and node information. Image generation, downloads and asset changes are not included.', '기획용 프로필: 환경·실행 상태·모델 준비 상태·노드 정보를 조회하는 도구 7개를 제공합니다. 이미지 생성·다운로드·자산 변경 도구는 포함하지 않습니다.')}</p><p class="settings-field-note muted">${tr('Choose ChatGPT web, Claude web or Grok web on the right. ChatGPT uses its official tunnel. Claude and Grok share the HTTPS connection and saved access; each service needs its own OAuth approval.', '오른쪽에서 ChatGPT web·Claude web·Grok web을 선택하세요. ChatGPT는 공식 터널을 사용합니다. Claude와 Grok은 HTTPS 연결과 저장 정보를 공유하며 각 서비스의 OAuth 요청은 별도로 승인합니다.')}</p></div>
          </div>
        </section>
        <section class="settings-region ai-tunnel-region" aria-labelledby="ai-web-provider-label">
          <header class="settings-region-header ai-web-provider-selector"><div class="settings-region-heading"><h2 id="ai-web-provider-label">${tr('Web service', '웹 서비스')}</h2><p>ChatGPT · Claude · Grok · Gemini</p></div><select id="ai-web-provider" aria-labelledby="ai-web-provider-label"><option value="openai">${tr('OpenAI tunnel', 'OpenAI 터널')}</option><option value="remote">Claude web</option><option value="grok">Grok web</option><option value="gemini-web">Gemini web</option></select></header>
          <div class="ai-web-provider-panel" data-ai-web-provider="openai">
          <div class="settings-provider-status"><div class="ai-openai-heading"><strong id="ai-tunnel-title">${tr('OpenAI tunnel', 'OpenAI 터널 연결')}</strong><span class="ai-provider-clients">ChatGPT · Codex</span></div><div class="ai-provider-heading-actions"><span class="settings-state" data-ai-tunnel-status role="status">${tr('Loading…', '불러오는 중…')}</span><button type="button" class="button" data-ai-action="guide">${tr('Connection guide', '연결 가이드')}</button></div></div>${renderOpenAiConnectionGuide(tr)}
          <div class="settings-region-feedback"><p class="notice warning" data-ai-error role="alert" hidden></p><p class="notice" data-ai-feedback role="status" hidden></p></div>
          <div class="settings-region-body">
            <div class="settings-section"><p class="settings-field-note muted">${tr('AWIW manages the tunnel process in the background. No separate PowerShell window is needed. Starting it never starts a generation. Automatic connection is optional and requires a key saved on this PC.', 'AWIW가 터널을 백그라운드에서 관리하므로 별도 PowerShell 창은 필요하지 않습니다. 터널을 시작해도 생성 작업은 실행되지 않습니다. 자동 연결은 이 PC에 키를 저장한 경우 선택할 수 있습니다.')}</p><p class="settings-field-note muted" data-ai-unsupported hidden>${tr('This tunnel client is not supported on this system. You can still use the local MCP configuration.', '이 시스템에서는 이 터널 클라이언트를 지원하지 않습니다. 로컬 MCP 설정은 사용할 수 있습니다.')}</p></div>
            <section class="settings-section" aria-labelledby="ai-install-title"><h3 id="ai-install-title">1. ${tr('Install the official client', '공식 클라이언트 설치')}</h3><div class="ai-connection-toolbar"><span class="settings-field-note" data-ai-client-status></span><button type="button" class="button" data-ai-action="install" disabled>${tr('Install client', '클라이언트 설치')}</button></div><div class="ai-client-progress" data-ai-progress-wrap hidden><progress data-ai-progress max="100"></progress><span data-ai-progress-label role="status"></span></div></section>
            <section class="settings-section" aria-labelledby="ai-config-title"><h3 id="ai-config-title">2. ${tr('Tunnel and secret key', '터널과 시크릿키')}</h3><p class="settings-field-note muted">${tr('In Platform, create a tunnel and associate your ChatGPT workspace. Create a dedicated tunnel secret key restricted to Tunnels Read and Use, with an expiry date. Account or workspace restrictions may apply.', 'Platform에서 터널을 만들고 사용할 ChatGPT 워크스페이스에 연결하세요. 전용 터널 시크릿키에는 Tunnels Read·Use만 허용하고 만료일을 지정하세요. 계정이나 워크스페이스에 따라 사용이 제한될 수 있습니다.')}</p><div class="ai-connection-links"><a href="https://platform.openai.com/settings/organization/tunnels" target="_blank" rel="noopener noreferrer">${tr('Open tunnel settings', '터널 설정 열기')}</a><a href="https://platform.openai.com/settings/organization/api-keys" target="_blank" rel="noopener noreferrer">${tr('Open API keys', 'API 키 설정 열기')}</a><a href="https://developers.openai.com/api/docs/guides/secure-mcp-tunnels" target="_blank" rel="noopener noreferrer">${tr('Official setup guide', '공식 설정 안내')}</a></div><div class="ai-tunnel-fields"><label class="field" for="ai-tunnel-id">${tr('Tunnel ID', '터널 ID')}<input id="ai-tunnel-id" type="text" autocomplete="off" spellcheck="false" placeholder="tunnel_…" disabled></label><label class="field" for="ai-runtime-key">${tr('Tunnel secret key (API key)', '터널 시크릿키 (API key)')}<input id="ai-runtime-key" type="password" autocomplete="new-password" spellcheck="false" disabled><small data-ai-key-state></small></label>${renderKeyExpiryFields(tr)}<label class="settings-row"><span>${tr('Save connection key on this PC', '이 PC에 연결 키 저장')}<small data-ai-storage-help>${tr('Choose this option, then Save connection. Windows encrypts the saved key for your account and reuses it after restarting AWIW or your PC. Turn it off and save to keep the key only until AWIW exits. No key re-entry or tunnel stop is needed.', '이 옵션을 선택한 뒤 연결 설정 저장을 누르세요. Windows 계정에 암호화해 저장하여 AWIW·PC 재시작 후에도 사용합니다. 끄고 저장하면 AWIW 종료 전까지만 보관합니다. 키를 다시 입력하거나 터널을 중지할 필요는 없습니다.')}</small></span><input id="ai-remember-key" type="checkbox" disabled></label></div><p class="settings-field-note muted">${tr('The key is sent only to AWIW’s local backend and the official tunnel client. Saved keys are never shown again in this page.', '키는 AWIW 로컬 백엔드와 공식 터널 클라이언트에서 사용합니다. 저장한 키는 이 화면에 다시 표시하지 않습니다.')}</p><label class="settings-row"><span>${tr('Connect when AWIW starts', 'AWIW 시작 시 자동 연결')}<small data-ai-startup-help>${tr('Save the connection key on this PC first, then enable this option and Save connection. AWIW will reconnect with the saved settings when it starts. Turning off key saving or removing the key also disables automatic connection.', '먼저 이 PC에 연결 키 저장을 선택한 뒤 이 옵션을 켜고 연결 설정 저장을 누르세요. AWIW를 시작하면 저장된 설정으로 다시 연결합니다. 키 저장을 끄거나 키를 제거하면 자동 연결도 꺼집니다.')}</small></span><input id="ai-auto-start" type="checkbox" disabled></label><div class="ai-connection-toolbar ai-configuration-actions"><button type="button" class="button primary" data-ai-action="save" disabled>${tr('Save connection', '연결 설정 저장')}</button><button type="button" class="button" data-ai-action="remove-key" disabled>${tr('Remove key', '키 제거')}</button><span class="settings-field-note" data-ai-dirty role="status"></span></div></section>
            <section class="settings-section" aria-labelledby="ai-image-permission-title"><h3 id="ai-image-permission-title">${tr('Connection tool permissions', '연결 도구 권한')}</h3><p class="settings-field-note muted">${tr('Use one connection for AWIW features, settings, logs and app management. Existing saved permissions remain unchanged until you switch.', '하나의 연결에서 AWIW 기능과 설정·로그·앱 관리를 사용하세요. 전환하기 전에는 기존 저장 권한이 유지됩니다.')}</p>${renderToolPermissionOptions('ai', tr)}<p class="settings-field-note muted" data-ai-image-help></p><p class="settings-field-note" data-ai-image-status></p><p class="settings-field-note muted" data-ai-discovery-help></p></section>
            <section class="settings-section" aria-labelledby="ai-chatgpt-plugin-title"><h3 id="ai-chatgpt-plugin-title">3. ${tr('Connect your private ChatGPT plugin', 'ChatGPT 개인 플러그인 연결')}</h3><p class="settings-field-note muted">${tr('Start the tunnel below. In ChatGPT, add a custom MCP server with the Tunnel connection, select the same tunnel and install it for yourself. A connected tunnel and a plugin installed in ChatGPT are separate steps; AWIW cannot confirm the plugin installation.', '아래에서 터널을 시작하세요. ChatGPT에서 사용자 지정 MCP 서버를 추가하고 Tunnel 연결과 같은 터널을 선택한 다음 개인용으로 설치하세요. 터널 연결과 ChatGPT 플러그인 설치는 별도 단계이며, AWIW에서는 플러그인 설치 여부를 확인할 수 없습니다.')}</p><div class="ai-connection-links"><a href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer">${tr('Open ChatGPT', 'ChatGPT 열기')}</a><a href="https://developers.openai.com/plugins/deploy/connect-chatgpt" target="_blank" rel="noopener noreferrer">${tr('Plugin connection guide', '플러그인 연결 안내')}</a></div></section>
            <section class="settings-section" aria-labelledby="ai-status-title"><h3 id="ai-status-title">${tr('Connection status', '연결 상태')}</h3><dl class="settings-facts"><div><dt>${tr('Process', '프로세스')}</dt><dd data-ai-process></dd></div><div><dt>${tr('Tunnel', '터널')}</dt><dd data-ai-remote></dd></div><div><dt>${tr('Host response', '외부 응답')}</dt><dd data-ai-host-discovery></dd></div><div><dt>${tr('Actual call', '실제 호출')}</dt><dd data-ai-host-call></dd></div><div><dt>${tr('Key expiry · recorded', '키 만료 · 수동')}</dt><dd data-ai-key-expiry-status></dd></div><div><dt>${tr('Last checked', '마지막 확인')}</dt><dd data-ai-checked></dd></div></dl><p class="settings-field-note" data-ai-host-help hidden></p><p class="settings-field-note settings-check-error" data-ai-runtime-error hidden></p><p class="settings-field-note muted" data-ai-diagnostic hidden></p></section>
          </div>
          <footer class="settings-form-actions"><div class="settings-action-status" data-ai-operation role="status"></div><div class="settings-action-buttons"><button type="button" class="button" data-ai-action="refresh">${tr('Refresh', '새로고침')}</button><button type="button" class="button" data-ai-action="check" disabled>${tr('Check connection', '연결 확인')}</button><button type="button" class="button primary" data-ai-action="start" disabled>${tr('Start tunnel', '터널 시작')}</button><button type="button" class="button" data-ai-action="stop" disabled>${tr('Stop', '중지')}</button></div></footer>
          </div>
          <div class="ai-web-provider-panel" data-ai-web-provider="remote" hidden></div>
        </section>
      </div>
    </section>`;
  }
  function setText(selector, value) { const element = find(selector); if (element && element.textContent !== String(value ?? '')) element.textContent = value ?? ''; }
  function setNote(selector, value) { setText(selector, value); const element = find(selector); if (element) element.hidden = !value; }
  function setDisabled(action, disabled) { const element = find(`[data-ai-action="${action}"]`); if (element) element.disabled = disabled; }
  function formatTime(value) {
    if (!value || !Number.isFinite(Date.parse(value))) return tr('Not checked yet', '아직 확인하지 않음');
    return new Intl.DateTimeFormat(getLocale() === 'ko' ? 'ko-KR' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
  }
  function updateCode() {
    const output = find('#ai-local-config'); if (!output) return;
    const app = find('#ai-config-format')?.value || 'json';
    const guides = {
      json: {
        label: 'Claude Desktop · JSON',
        register: tr('In Claude Desktop, open Settings → Developer → Edit Config and add awiw-local inside mcpServers.', 'Claude Desktop의 Settings → Developer → Edit Config에서 설정 파일을 열고 mcpServers 안에 awiw-local을 추가하세요.'),
        location: tr('Windows: %APPDATA%\\Claude\\claude_desktop_config.json · macOS: ~/Library/Application Support/Claude/claude_desktop_config.json', 'Windows: %APPDATA%\\Claude\\claude_desktop_config.json · macOS: ~/Library/Application Support/Claude/claude_desktop_config.json'),
        confirm: tr('Save the file and fully quit and restart Claude Desktop. Check that awiw-local appears in its MCP tools list.', '파일을 저장하고 Claude Desktop을 완전히 종료한 뒤 다시 실행하세요. MCP 도구 목록에 awiw-local이 나타나는지 확인하세요.'),
        url: 'https://modelcontextprotocol.io/docs/2026-07-28/develop/connect-local-servers',
      },
      toml: {
        label: 'Codex · TOML',
        register: tr('Use Codex Settings → MCP servers → Add server to enter the command and args below, or add the TOML section to your config.toml.', 'Codex의 Settings → MCP servers → Add server에서 아래 command와 args를 등록하거나, config.toml에 아래 TOML 구역을 추가하세요.'),
        location: tr('User configuration: ~/.codex/config.toml (Windows: %USERPROFILE%\\.codex\\config.toml)', '사용자 설정: ~/.codex/config.toml (Windows: %USERPROFILE%\\.codex\\config.toml)'),
        confirm: tr('Save, then use Restart for awiw-local in Settings → MCP servers and check its status. In Codex CLI, use /mcp to check the connection.', '저장한 뒤 Settings → MCP servers에서 awiw-local의 Restart를 누르고 상태를 확인하세요. Codex CLI에서는 /mcp로 연결을 확인하세요.'),
        url: 'https://learn.chatgpt.com/docs/extend/mcp',
      },
      gemini: {
        label: 'Gemini CLI · JSON',
        register: tr('Add awiw-local inside mcpServers in Gemini CLI’s settings.json. Use the user file for all projects or the project file for this project.', 'Gemini CLI의 settings.json에서 mcpServers 안에 awiw-local을 추가하세요. 모든 프로젝트에서 쓰려면 사용자 파일, 현재 프로젝트에만 쓰려면 프로젝트 파일을 선택하세요.'),
        location: tr('User: ~/.gemini/settings.json · Project: .gemini/settings.json', '사용자: ~/.gemini/settings.json · 프로젝트: .gemini/settings.json'),
        confirm: tr('Save the file and restart Gemini CLI. Run /mcp and check that awiw-local is connected and its tools are listed.', '파일을 저장하고 Gemini CLI를 다시 실행하세요. /mcp를 입력해 awiw-local 연결 상태와 도구 목록을 확인하세요.'),
        url: 'https://geminicli.com/docs/tools/mcp-server/',
      },
      generic: {
        label: tr('Common MCP · JSON', '공통 MCP · JSON'),
        register: tr('Open your app’s local MCP server settings and add awiw-local inside mcpServers. The app must support local stdio and this JSON format.', '앱의 로컬 MCP 서버 설정에서 mcpServers 안에 awiw-local을 추가하세요. 로컬 stdio와 이 JSON 형식을 지원하는 앱이어야 합니다.'),
        location: tr('The settings file and menu depend on the app. Follow its MCP setup guide.', '설정 파일 위치와 메뉴는 앱마다 다릅니다. 사용하는 앱의 MCP 등록 안내를 확인하세요.'),
        confirm: tr('Save the configuration, then restart or reconnect as your app requires. Check awiw-local and its tools in the app’s MCP server list.', '설정을 저장한 뒤 앱의 안내에 따라 재시작하거나 다시 연결하세요. 앱의 MCP 서버 목록에서 awiw-local과 도구 목록을 확인하세요.'),
        url: 'https://modelcontextprotocol.io/docs/2026-07-28/develop/connect-local-servers',
      },
    };
    const guide = guides[app] || guides.json;
    setText('[data-ai-local-config-label]', guide.label);
    setText('[data-ai-local-register]', guide.register);
    setText('[data-ai-local-location]', guide.location);
    setText('[data-ai-local-confirm]', guide.confirm);
    const link = find('[data-ai-local-guide]');
    if (link) link.href = guide.url;
    const local = localConfiguration();
    let config = local?.config;
    if (app === 'json' && config?.mcpServers?.['awiw-local']) {
      const { cwd, ...server } = config.mcpServers['awiw-local'];
      config = { ...config, mcpServers: { ...config.mcpServers, 'awiw-local': server } };
    }
    const text = !loaded ? '' : app === 'toml' ? local.codexToml || '' : JSON.stringify(config, null, 2);
    if (output.value !== text) output.value = text;
  }
  function patch() {
    if (!root?.isConnected) return;
    const supported = loaded && snapshot.openai.supported === true, isBusy = Boolean(busy), runtime = snapshot?.openai?.runtime || {};
    if (feedbackAction === 'start' && verifiedReady(runtime))
      feedback = runtime.controlPlane ? verifiedMessage() : tr('The tunnel is ready. You can use it from your ChatGPT plugin.', '터널이 준비됐습니다. ChatGPT 플러그인에서 사용할 수 있습니다.');
    else if (feedbackAction === 'start' && ['stopped', 'error'].includes(runtime.state)) feedback = '';
    if (feedbackAction === 'stop' && runtime.state === 'stopped') feedback = tr('Tunnel stopped.', '터널을 중지했습니다.');
    find('.settings-workspace')?.setAttribute('aria-busy', String(loading || isBusy));
    const local = localConfiguration(), localFull = loaded && localAppDraft && Boolean(snapshot.local.app);
    const localOption = find('#ai-local-full-app');
    if (localOption) { localOption.checked = Boolean(localFull); localOption.disabled = !loaded || !snapshot.local.app; }
    setText('[data-ai-local-status]', !loaded ? tr('Loading…', '불러오는 중…') : localFull
      ? tr(`All app features · ${local.toolCount} tools`, `전체 앱 기능 · 도구 ${local.toolCount}개`)
      : tr(`${local.toolCount} read-only tools`, `조회 도구 ${local.toolCount}개`));
    setText('#ai-local-profile', localFull
      ? tr('Full app profile: existing and future AWIW tools use the same app permission. Delete, install, settings changes and external transfers wait for your confirmation in AWIW. This does not register or change any existing external connection.', '전체 앱 프로필: 현재와 앞으로 추가되는 AWIW 도구를 같은 앱 권한으로 사용합니다. 삭제·설치·설정 변경·외부 전송은 AWIW에서 확인한 뒤 실행합니다. 기존 외부 연결을 등록하거나 변경하지 않습니다.')
      : tr('Planning profile: 7 read-only tools for environments, runtime status, model readiness and node information. Image generation, downloads and asset changes are not included.', '기획용 프로필: 환경·실행 상태·모델 준비 상태·노드 정보를 조회하는 도구 7개를 제공합니다. 이미지 생성·다운로드·자산 변경 도구는 포함하지 않습니다.'));
    const status = find('[data-ai-tunnel-status]');
    if (status) { setText('[data-ai-tunnel-status]', statusLabel()); status.classList.toggle('is-ready', loaded && verifiedReady(runtime)); status.classList.toggle('is-error', loaded && (runtime.state === 'error' || runtime.controlPlane?.state === 'rejected')); }
    setNote('[data-ai-error]', error); setNote('[data-ai-feedback]', feedback);
    const unsupported = find('[data-ai-unsupported]'); if (unsupported) unsupported.hidden = !loaded || supported;
    const bytes = client().downloadBytes, size = Number.isFinite(bytes) ? (bytes / 1024 / 1024).toFixed(1) : '27';
    setText('[data-ai-client-status]', !loaded ? tr('Loading…', '불러오는 중…') : client().installed ? tr(`Installed${client().version ? ' · ' + client().version : ''}`, `설치됨${client().version ? ' · ' + client().version : ''}`) : client().installing ? tr('Downloading official client…', '공식 클라이언트 다운로드 중…') : tr(`Official client · about ${size} MiB`, `공식 클라이언트 · 약 ${size} MiB`));
    const progress = client().progress, progressWrap = find('[data-ai-progress-wrap]'), progressElement = find('[data-ai-progress]');
    if (progressWrap) progressWrap.hidden = !client().installing;
    if (progressElement) {
      if (progress?.totalBytes > 0) progressElement.value = Math.min(100, Math.max(0, 100 * (progress.receivedBytes || 0) / progress.totalBytes)); else progressElement.removeAttribute('value');
      setText('[data-ai-progress-label]', progress?.totalBytes > 0 ? `${(Math.max(0, progress.receivedBytes || 0) / 1024 / 1024).toFixed(1)} / ${(progress.totalBytes / 1024 / 1024).toFixed(1)} MiB` : tr('Preparing download…', '다운로드 준비 중…'));
    }
    const tunnelInput = find('#ai-tunnel-id'), keyInput = find('#ai-runtime-key'), remember = find('#ai-remember-key'), startup = find('#ai-auto-start');
    if (tunnelInput) { tunnelInput.disabled = !supported || isBusy || active(); if (tunnelInput.value !== tunnelDraft) tunnelInput.value = tunnelDraft; }
    if (keyInput) { keyInput.disabled = !supported || isBusy || active(); keyInput.placeholder = configured().credential?.configured ? tr('Enter only to replace the key', '키를 교체할 때만 입력') : tr('Paste the secret key from Runtime API keys', 'Runtime API keys에서 발급한 시크릿키'); }
    const expiryMode = find('#ai-key-expiry-mode'), expiryDate = find('#ai-key-expiry-date'), expiry = expiryValue();
    const expiryDisabled = !supported || loading || isBusy || state() === 'stopping' || !expiryUpdatesSupported() || !configured().credential?.configured && !keyDraft.trim();
    if (expiryMode) { expiryMode.disabled = expiryDisabled; expiryMode.value = expiry.mode; }
    if (expiryDate) { expiryDate.disabled = expiryDisabled || expiry.mode !== 'date'; if (expiryDate.value !== (expiry.date || '')) expiryDate.value = expiry.date || ''; }
    const expiryDateWrap = find('[data-ai-expiry-date-wrap]'); if (expiryDateWrap) expiryDateWrap.hidden = expiry.mode !== 'date';
    const expiryStatus = keyExpiryPresentation(currentExpiry(), tr);
    setText('[data-ai-key-expiry-status]', !loaded ? '—' : expiryStatus.label);
    const expiryStatusElement = find('[data-ai-key-expiry-status]'); if (expiryStatusElement) expiryStatusElement.dataset.state = expiryStatus.state;
    setText('#ai-key-expiry-help', loaded && !expiryUpdatesSupported()
      ? tr('Restart the updated AWIW server to record key expiry. Existing connection settings are kept.', '업데이트한 AWIW 서버를 재시작하면 만료일을 기록할 수 있어요. 기존 연결 설정은 유지돼요.')
      : tr('Record the date shown by OpenAI. It cannot be read from the secret key; this record does not change the key’s validity.', '시크릿키에서 만료일을 읽을 수 없어 발급 화면의 날짜를 직접 기록해요. 이 기록은 키의 실제 유효기간을 바꾸지 않아요.'));
    if (remember) { remember.disabled = !supported || loading || isBusy || state() === 'stopping' || active() && !storageUpdatesSupported(); remember.checked = rememberDraft; }
    if (startup) { startup.disabled = !supported || loading || isBusy || state() === 'stopping' || !startupUpdatesSupported() || !rememberDraft || !configured().credential?.configured && !keyDraft.trim(); startup.checked = startupDraft; }
    patchToolPermissionOptions(root, 'ai', { selected: toolUpdatesSupported() ? toolDraft : imageDraft ? ['image-create'] : [], available: toolPermissions.available,
      disabled: !supported || loading || isBusy || active() || !toolUpdatesSupported() || !hasAppOption(toolPermissions) });
    setText('[data-ai-image-help]', toolUpdatesSupported() && hasAppOption(toolPermissions)
      ? tr('Stop the tunnel, select Use all AWIW features and save. Reconnect the same ChatGPT connection and review its expanded permission once. Future app tools use this permission. Review sensitive actions in ChatGPT chat; no extra AWIW approval button is needed. Existing settings and permissions are preserved until you explicitly switch.', '터널을 중지하고 AWIW 전체 기능 사용을 선택한 뒤 저장하세요. 같은 ChatGPT 연결을 다시 연결하고 확대된 권한을 한 번 확인합니다. 이후 앱 도구는 같은 권한을 사용합니다. 민감한 작업은 ChatGPT 채팅에서 내용을 확인하며 AWIW의 승인 버튼을 다시 누를 필요가 없습니다. 직접 전환하기 전까지 기존 설정과 권한은 유지됩니다.')
      : tr('Restart AWIW after the update to configure full app access. Existing connection settings and permissions stay unchanged.', '업데이트 후 AWIW 서버를 재시작하면 전체 앱 권한을 설정할 수 있습니다. 기존 연결 설정과 권한은 유지됩니다.'));
    setText('[data-ai-image-status]', toolUpdatesSupported()
      ? savedPermissionSummary(toolPermissions, tr)
      : configured().allowImageGeneration === true
      ? tr('ChatGPT: model queries + image generation and saving', 'ChatGPT: 모델 조회 + 이미지 생성·저장')
      : tr('ChatGPT: 7 read-only planning tools', 'ChatGPT: 기획용 조회 도구 7개'));
    setNote('[data-ai-discovery-help]', snapshot?.openai?.toolDiscovery?.presentation === 'gateway'
      ? tr('ChatGPT discovers all AWIW functions through five stable entry tools. This keeps every function available without importing a growing tool list again. After this update, refresh the existing ChatGPT connection once.', 'ChatGPT는 고정 진입 도구 5개로 전체 AWIW 기능을 검색하고 실행합니다. 기능은 모두 사용할 수 있으며 새 기능마다 도구 목록을 다시 가져올 필요가 없습니다. 이번 업데이트 후에는 기존 ChatGPT 연결에서 한 번 도구 새로 고침을 하세요.') : '');
    setText('[data-ai-startup-help]', loaded && !startupUpdatesSupported()
      ? tr('Restart AWIW after the update to enable automatic connection with a key saved on this PC.', '업데이트 후 AWIW 서버를 재시작하면 이 PC에 저장한 키로 자동 연결을 설정할 수 있습니다.')
      : tr('Save the connection key on this PC first, then enable this option and Save connection. AWIW will reconnect with the saved settings when it starts. Turning off key saving or removing the key also disables automatic connection.', '먼저 이 PC에 연결 키 저장을 선택한 뒤 이 옵션을 켜고 연결 설정 저장을 누르세요. AWIW를 시작하면 저장된 설정으로 다시 연결합니다. 키 저장을 끄거나 키를 제거하면 자동 연결도 꺼집니다.'));
    setText('[data-ai-storage-help]', loaded && !storageUpdatesSupported()
      ? tr('This server version needs the key to be entered again to change storage, with the tunnel stopped. Restart AWIW after the update to change storage without re-entering the key or stopping the tunnel.', '현재 서버 버전에서는 터널을 중지하고 키를 다시 입력해야 보관 방식을 바꿀 수 있습니다. 업데이트 후 AWIW 서버를 재시작하면 키 재입력·터널 중지 없이 변경할 수 있습니다.')
      : tr('Choose this option, then Save connection. Windows encrypts the saved key for your account and reuses it after restarting AWIW or your PC. Saving does not extend the key’s expiry set in OpenAI Platform. Turn it off and save to keep the key only until AWIW exits. No key re-entry or tunnel stop is needed.', '이 옵션을 선택한 뒤 연결 설정 저장을 누르세요. Windows 계정에 암호화해 저장하여 AWIW·PC 재시작 후에도 사용합니다. 저장해도 OpenAI Platform에서 지정한 키 만료일은 연장되지 않습니다. 끄고 저장하면 AWIW 종료 전까지만 보관합니다. 키를 다시 입력하거나 터널을 중지할 필요는 없습니다.'));
    setText('[data-ai-key-state]', loaded ? credentialLabel() : '');
    setText('[data-ai-dirty]', loaded && changed() ? tr('Unsaved changes', '저장하지 않은 변경 사항') : '');
    setText('[data-ai-process]', !loaded ? '—' : runtime.pid ? tr(`Running · PID ${runtime.pid}`, `실행 중 · PID ${runtime.pid}`) : tr('Not running', '실행 중 아님'));
    setText('[data-ai-remote]', !loaded ? '—' : remoteLabel(runtime));
    const host = hostEvidence(), hostReady = verifiedReady(runtime);
    setText('[data-ai-host-discovery]', hostReady && (host.discovery.confirmed || host.call.confirmed) ? tr('MCP response confirmed', 'MCP 응답 확인됨') : tr('Not observed on this tunnel', '이 터널에서 확인 전'));
    setText('[data-ai-host-call]', hostReady && host.call.confirmed ? tr(`Succeeded · ${formatTime(host.call.lastSuccessAt)}`, `호출 성공 · ${formatTime(host.call.lastSuccessAt)}`) : tr('Not observed on this tunnel', '이 터널에서 확인 전'));
    setNote('[data-ai-host-help]', hostReady && !host.call.confirmed
      ? tr('Ready means the relay is connected. Call an AWIW read tool from ChatGPT or Codex through this tunnel to verify an actual call.', 'Ready는 중계 연결 준비 완료예요. ChatGPT·Codex에서 이 터널을 통해 AWIW 조회 도구를 호출하면 실제 호출을 확인할 수 있어요.') : '');
    setText('[data-ai-checked]', loaded ? formatTime(runtime.checkedAt) : '—');
    setNote('[data-ai-runtime-error]', runtimeMessage(runtime));
    setNote('[data-ai-diagnostic]', diagnosticMessage(runtime));
    setText('[data-ai-operation]', busy ? ({ install: tr('Installing…', '설치 중…'), save: tr('Saving…', '저장 중…'), check: tr('Checking…', '확인 중…'), start: tr('Starting…', '시작 중…'), stop: tr('Stopping…', '중지 중…'), 'remove-key': tr('Removing key…', '키 제거 중…') })[busy] : '');
    setDisabled('copy', !loaded); setDisabled('refresh', loading || isBusy);
    setDisabled('install', !supported || isBusy || client().installed || client().installing || active());
    setDisabled('save', !supported || loading || isBusy || state() === 'stopping' || active() && (configurationChanged() || imageChanged()) || !tunnelDraft.trim() || !changed() || expiryInvalid());
    setDisabled('remove-key', !supported || isBusy || active() || !configured().credential?.configured);
    const savedReady = Boolean(configured().tunnelId && configured().credential?.configured && client().installed && !changed());
    setDisabled('check', !supported || isBusy || !savedReady || client().installing || state() === 'stopping');
    setDisabled('start', !supported || isBusy || !savedReady || client().installing || active());
    setDisabled('stop', !supported || isBusy || !active());
    updateCode();
    patchTargets();
  }
  function clearPoll() { if (timer !== null) clearTimeout(timer); timer = null; }
  function schedule() {
    clearPoll();
    if (!root || !loaded || !active() && !client().installing) return;
    timer = setTimeout(() => { timer = null; void read({ quiet: true }); }, pollIntervalMs);
  }
  async function read({ quiet = false } = {}) {
    if (!root || loading || busy && !quiet) return;
    const token = epoch, attempt = ++sequence;
    if (!quiet) { loading = true; error = ''; patch(); }
    try {
      const result = await request(); if (!current(token) || attempt !== sequence) return;
      accept(result); if (!quiet) { feedback = ''; feedbackAction = ''; } error = '';
    } catch (reason) {
      if (!current(token) || attempt !== sequence) return;
      error = reason.name === 'AbortError' ? tr('Status request timed out. Refresh to check again.', '상태 요청 시간이 초과됐습니다. 새로고침해서 다시 확인하세요.') : reason.message;
    } finally { if (current(token) && attempt === sequence) { loading = false; patch(); schedule(); } }
  }
  async function mutate(action) {
    if (busy || !loaded || find(`[data-ai-action="${action}"]`)?.disabled) return;
    const token = epoch; busy = action; error = ''; feedback = ''; feedbackAction = ''; clearPoll(); sequence++; patch();
    const paths = { save: '/config', install: '/install', start: '/start', stop: '/stop', check: '/check', 'remove-key': '/credential/remove' };
    try {
      let result;
      if (action === 'save') {
        // Commit each independent change once. A later failure keeps only the
        // unfinished draft, so retries do not resend a successfully saved key.
        if (configurationChanged()) {
          const hasKey = Boolean(keyDraft.trim());
          result = await request('/openai/config', { tunnelId: tunnelDraft.trim(), ...(hasKey ? { apiKey: keyDraft.trim(), rememberKey: rememberDraft, ...(expiryUpdatesSupported() ? { keyExpiry: expiryValue() } : {}) } : {}) }); if (!current(token)) return;
          keyDraft = ''; const field = find('#ai-runtime-key'); if (field) field.value = '';
          tunnelEdited = false; if (hasKey) { rememberEdited = false; expiryEdited = false; }
          accept(result);
        }
        if (expiryChanged()) {
          result = await request('/openai/credential/expiry', { keyExpiry: expiryDraft, keyRevision: configured().keyExpiryRevision }); if (!current(token)) return;
          expiryEdited = false; accept(result);
        }
        if (storageChanged()) {
          result = await request('/openai/credential/storage', { rememberKey: rememberDraft }); if (!current(token)) return;
          rememberEdited = false; accept(result);
        }
        if (startupChanged()) {
          result = await request('/openai/startup', { autoStart: startupDraft }); if (!current(token)) return;
          startupEdited = false; accept(result);
        }
        if (imageChanged()) {
          result = await request(toolUpdatesSupported() ? '/openai/tool-permissions' : '/openai/image-permission',
            toolUpdatesSupported() ? { capabilities: toolDraft } : { allowImageGeneration: imageDraft }); if (!current(token)) return;
          imageEdited = false; accept(result);
        }
        tunnelEdited = false; rememberEdited = false; startupEdited = false; imageEdited = false; expiryEdited = false;
      } else {
        result = await request('/openai' + paths[action], {}); if (!current(token)) return;
        if (action === 'remove-key') startupEdited = false;
      }
      if (result) accept(result);
      feedbackAction = action;
      if (action === 'check') {
        feedback = result.diagnostic?.ok === true && (!result.openai.runtime.controlPlane || result.openai.runtime.controlPlane.state === 'accepted')
          ? result.openai.runtime.controlPlane ? verifiedMessage() : tr('Connection check passed.', '연결 검사를 통과했습니다.') : '';
      } else feedback = ({ save: tr('Connection settings saved.', '연결 설정을 저장했습니다.'), install: tr('Client installation requested. You can follow its progress here.', '클라이언트 설치를 요청했습니다. 이 화면에서 진행 상태를 확인할 수 있습니다.'), start: tr('Tunnel start requested. Waiting for connection confirmation.', '터널 시작을 요청했습니다. 연결 상태를 확인하고 있습니다.'), stop: tr('Waiting for tunnel stop confirmation.', '터널 중지 완료를 확인하고 있습니다.'), 'remove-key': tr('Secret key removed from AWIW.', 'AWIW에서 터널 시크릿키를 제거했습니다.') })[action];
    } catch (reason) {
      if (!current(token)) return;
      error = reason.name === 'AbortError' ? tr('The request could not be confirmed. Refresh the status before trying again.', '요청 결과를 확인하지 못했습니다. 다시 시도하기 전에 상태를 새로고침하세요.') : reason.message;
      // A process mutation can finish after a lost response. Read its actual state;
      // do not submit the mutation again or overwrite the entered key.
      try { const result = await request(); if (current(token)) accept(result); } catch { /* Keep the original actionable error. */ }
    } finally { if (current(token)) { busy = ''; patch(); schedule(); } }
  }
  async function copy() {
    const field = find('#ai-local-config'); if (!loaded || !field) return;
    const token = epoch;
    try {
      if (!globalThis.navigator?.clipboard?.writeText) throw new Error();
      await globalThis.navigator.clipboard.writeText(field.value);
      if (current(token)) setText('[data-ai-copy-status]', tr('Configuration copied.', '설정을 복사했습니다.'));
    } catch {
      if (!current(token)) return;
      field.focus(); field.select();
      setText('[data-ai-copy-status]', tr('Selected. Press Ctrl+C to copy.', '선택했습니다. Ctrl+C로 복사하세요.'));
    }
  }
  function selectGuideTab(value) {
    if (!['first', 'replace'].includes(value)) return;
    for (const button of root.querySelectorAll('[data-ai-guide-tab]')) button.setAttribute('aria-pressed', String(button.dataset.aiGuideTab === value));
    for (const panel of root.querySelectorAll('[data-ai-guide-panel]')) panel.hidden = panel.dataset.aiGuidePanel !== value;
  }
  function openGuide() {
    const guide = find('[data-ai-guide]'); if (!guide || guide.hasAttribute('open')) return;
    selectGuideTab(configured().credential?.configured ? 'replace' : 'first');
    if (typeof guide.showModal === 'function') guide.showModal(); else guide.setAttribute('open', '');
    find('[data-ai-action="guide-close"]')?.focus();
  }
  function closeGuide() {
    const guide = find('[data-ai-guide]'); if (!guide?.hasAttribute('open')) return;
    if (typeof guide.close === 'function') guide.close(); else guide.removeAttribute('open');
    find('[data-ai-action="guide"]')?.focus();
  }
  function mount(element) {
    unmount(); root = element; snapshot = null; loaded = false; loading = false; busy = ''; error = ''; feedback = ''; feedbackAction = ''; keyDraft = ''; tunnelDraft = ''; rememberDraft = false; startupDraft = false; tunnelEdited = false; rememberEdited = false; startupEdited = false; imageDraft = false; imageEdited = false; toolDraft = []; toolPermissions = readToolPermissions(undefined); localAppDraft = false;
    expiryDraft = { mode: 'unknown' }; expiryEdited = false;
    if (!root) return;
    root.innerHTML = render();
    arrangeAiConnectionHelp(root,tr); selectedTarget = 'openai'; remoteStatus = null;
    const remotePanel = find('[data-ai-web-provider="remote"]');
    remoteMounted = Boolean(remotePanel);
    const remoteRead = remotePanel ? remote.mount(remotePanel, {visible:false,observeSummary:true}) : undefined;
    selectTarget(selectedTarget);
    root.onclick = event => { const guideTab = event.target.closest?.('[data-ai-guide-tab]'); if (guideTab) return selectGuideTab(guideTab.dataset.aiGuideTab); if (event.target === find('[data-ai-guide]')) return closeGuide(); const target = event.target.closest?.('[data-ai-target]'); if (target) return selectTarget(target.dataset.aiTarget); const control = event.target.closest?.('[data-ai-action]'); if (!control || control.disabled) return; const action = control.dataset.aiAction; if (action === 'guide') return openGuide(); if (action === 'guide-close') return closeGuide(); if (action === 'refresh') return read(); if (action === 'copy') return copy(); return mutate(action); };
    root.oninput = event => { if (event.target.id === 'ai-key-expiry-date') { if (!event.target.disabled) { expiryDraft = { mode: 'date', date: event.target.value }; expiryEdited = true; patch(); } return; } if (event.target.id === 'ai-tunnel-id') { tunnelDraft = event.target.value; tunnelEdited = true; } else if (event.target.id === 'ai-runtime-key') keyDraft = event.target.value; else return; patch(); };
    root.onkeydown = event => { if (event.key === 'Escape' && find('[data-ai-guide]')?.hasAttribute('open')) { event.preventDefault(); closeGuide(); } };
    root.onchange = event => { if (event.target.id === 'ai-key-expiry-mode') { if (!event.target.disabled) { expiryDraft = event.target.value === 'date' ? { mode: 'date', date: expiryDraft.date || '' } : { mode: event.target.value }; expiryEdited = true; patch(); } return; } const capability = event.target.dataset.aiCapability; if (capability && !event.target.disabled) { toolDraft = changeCapability(toolDraft, capability, event.target.checked, toolPermissions.selected); imageDraft = toolDraft.includes('image-create') || hasAuthoringPermission(toolDraft); imageEdited = true; patch(); } if (event.target.id === 'ai-local-full-app' && !event.target.disabled) { localAppDraft = event.target.checked; patch(); setText('[data-ai-copy-status]', ''); } if (event.target.id === 'ai-config-format') { selectTarget(event.target.value); setText('[data-ai-copy-status]', ''); } if (event.target.id === 'ai-remember-key') { rememberDraft = event.target.checked; rememberEdited = true; if (!rememberDraft && startupDraft) { startupDraft = false; startupEdited = true; } patch(); } if (event.target.id === 'ai-auto-start') { if (!event.target.disabled) { startupDraft = event.target.checked; startupEdited = true; } patch(); } if (event.target.id === 'ai-web-provider') selectTarget(event.target.value); };
    return Promise.allSettled([read(), remoteRead]);
  }
  function unmount() {
    remote.unmount(); remoteMounted = false;
    epoch++; sequence++; clearPoll(); for (const controller of pending) controller.abort(); pending.clear();
    if (root) { const guide = find('[data-ai-guide]'); if (guide?.hasAttribute('open') && typeof guide.close === 'function') guide.close(); root.onkeydown = null; root.onclick = null; root.oninput = null; root.onchange = null; const key = find('#ai-runtime-key'); if (key) key.value = ''; }
    root = null; snapshot = null; keyDraft = ''; tunnelDraft = ''; startupDraft = false; startupEdited = false; imageDraft = false; imageEdited = false; loaded = false; loading = false; busy = '';
  }
  return { render, mount, unmount, refresh: read };
}
