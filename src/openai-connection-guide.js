export function keyExpiryPresentation(value, tr, now = new Date()) {
  if (value?.mode === 'none') return { label: tr('Recorded as no expiry', '만료 없음으로 기록'), state: 'neutral' };
  const date = value?.mode === 'date' && typeof value.date === 'string' ? value.date : '';
  if (!/^[1-9]\d{3}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date + 'T00:00:00Z'))
    || new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) !== date) {
    return { label: tr('Expiry not recorded', '만료일 미기록'), state: 'neutral' };
  }
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((Date.parse(date + 'T00:00:00Z') - today) / 86400000);
  const remaining = days < 0 ? tr('Recorded expiry has passed', '기록한 만료일 지남')
    : days === 0 ? tr('Recorded expiry is today', '기록한 만료일은 오늘')
    : tr(`${days} days left · recorded`, `${days}일 남음 · 수동 기록`);
  return { label: `${date} · ${remaining}`, state: days <= 7 ? 'warning' : 'neutral' };
}

export function renderKeyExpiryFields(tr) {
  return `<div class="ai-key-expiry-fields">
    <label class="field" for="ai-key-expiry-mode">${tr('Key expiry record', '키 만료 기록')}<select id="ai-key-expiry-mode" aria-describedby="ai-key-expiry-help" disabled>
      <option value="unknown">${tr('Not recorded', '미기록')}</option><option value="date">${tr('Expiry date', '만료일 지정')}</option><option value="none">${tr('No expiry shown by OpenAI', '발급 화면에서 만료 없음 확인')}</option>
    </select></label>
    <label class="field" for="ai-key-expiry-date" data-ai-expiry-date-wrap hidden>${tr('Date shown by OpenAI', '발급 화면의 만료일')}<input id="ai-key-expiry-date" type="date" min="1000-01-01" max="9999-12-31" aria-describedby="ai-key-expiry-help" disabled></label>
  </div><p id="ai-key-expiry-help" class="settings-field-note ai-key-expiry-help">${tr('Record the date shown by OpenAI. It cannot be read from the secret key; this record does not change the key’s validity.', '시크릿키에서 만료일을 읽을 수 없어 발급 화면의 날짜를 직접 기록해요. 이 기록은 키의 실제 유효기간을 바꾸지 않아요.')}</p>`;
}

export function renderOpenAiConnectionGuide(tr) {
  const link = (url, label) => `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  const keys = link('https://platform.openai.com/settings/organization/api-keys', tr('Open Runtime API keys', 'Runtime API keys 열기'));
  return `<dialog class="ai-openai-guide" data-ai-guide aria-labelledby="ai-guide-title">
    <header><div><h2 id="ai-guide-title">${tr('OpenAI connection guide', 'OpenAI 연결 가이드')}</h2><p>${tr('ChatGPT / Codex · Secure MCP Tunnel', 'ChatGPT / Codex · Secure MCP Tunnel')}</p></div><button type="button" class="button" data-ai-action="guide-close" aria-label="${tr('Close connection guide', '연결 가이드 닫기')}">${tr('Close', '닫기')}</button></header>
    <nav class="ai-guide-modes" aria-label="${tr('Setup type', '설정 종류')}"><button type="button" data-ai-guide-tab="first" aria-pressed="true">${tr('First connection', '처음 연결')}</button><button type="button" data-ai-guide-tab="replace" aria-pressed="false">${tr('Replace a key', '키 교체')}</button></nav>
    <section data-ai-guide-panel="first"><ol>
      <li>${link('https://platform.openai.com/settings/organization/tunnels', tr('Open Tunnels', 'Tunnels 열기'))}${tr(' — select or create your AWIW tunnel and associate the ChatGPT workspace you use.', '에서 AWIW 터널을 선택하거나 만들고 사용할 ChatGPT 워크스페이스를 연결해요.')}</li>
      <li>${keys}${tr(' in the same organization. Create the secret key with the settings below.', '에서 같은 조직을 선택하고 아래 설정으로 시크릿키를 발급해요.')}</li>
      <li>${tr('In AWIW, install the official client if needed. Enter the tunnel ID and secret key, save, then start the tunnel.', '필요하면 AWIW에서 공식 클라이언트를 설치해요. 터널 ID와 시크릿키를 입력·저장한 뒤 터널을 시작해요.')}</li>
      <li>${tr('In ChatGPT, add a custom MCP connection using Tunnel and select this tunnel. For Codex, follow the official tunnel guide. Call an AWIW read tool to verify the connection.', 'ChatGPT에서는 사용자 지정 MCP 연결의 Tunnel 방식으로 같은 터널을 등록해요. Codex는 공식 터널 연결 안내를 따라 연결한 뒤 AWIW 조회 도구를 호출해 확인해요.')}</li>
    </ol></section>
    <section data-ai-guide-panel="replace" hidden><ol>
      <li>${keys}${tr(' and select the organization that owns the existing AWIW tunnel.', '에서 기존 AWIW 터널을 만든 조직을 선택해요.')}</li>
      <li>${tr('Create a new secret key with the settings below. Record the expiry shown on the issuance page.', '아래 설정으로 새 시크릿키를 만들고 발급 화면의 만료일을 확인해요.')}</li>
      <li>${tr('Stop the AWIW tunnel. Paste the new value into Tunnel secret key, record its expiry, and save.', 'AWIW 터널을 중지해요. 터널 시크릿키 입력란에 새 값을 붙여넣고 만료일을 기록한 뒤 저장해요.')}</li>
      <li>${tr('Start the tunnel and check the connection. Keep the existing tunnel ID and ChatGPT / Codex registration.', '터널을 시작하고 연결을 확인해요. 기존 터널 ID와 ChatGPT / Codex 등록은 그대로 사용해요.')}</li>
    </ol></section>
    <dl class="ai-guide-key-settings"><div><dt>${tr('Name', '이름')}</dt><dd>${tr('Any name, e.g. AWIW-MCP', '자유롭게 지정 · 예: AWIW-MCP')}</dd></div><div><dt>Permissions</dt><dd><strong>Restricted</strong></dd></div><div><dt>Tunnels</dt><dd><strong>Read + Use</strong></dd></div><div><dt>${tr('Other permissions', '다른 권한')}</dt><dd>${tr('Leave disabled', '추가하지 않음')}</dd></div><div><dt>${tr('Expiry', '만료')}</dt><dd>${tr('Choose in OpenAI, then record the displayed date in AWIW', 'OpenAI에서 정하고 표시된 날짜를 AWIW에 기록')}</dd></div></dl>
    <p>${tr('Paste the secret key value created in Runtime API keys. “API key” is the credential type; “secret key” is its private value. Keep it in AWIW’s password field.', 'Runtime API keys에서 생성한 secret key 값을 입력해요. API key는 키의 종류이고 secret key는 실제 비밀값이에요. AWIW의 비밀번호 입력란에만 붙여넣으세요.')}</p>
    <p>${tr('Ready means the local client and relay are connected. Host response and Actual call advance only after a successful external MCP response or tool call on this tunnel. Saving the key does not check them.', 'Ready는 로컬 클라이언트와 중계 연결이 준비됐다는 뜻이에요. 외부 응답과 실제 호출은 이 터널을 통한 MCP 응답·도구 호출이 성공해야 체크돼요. 키 저장만으로 체크되지 않아요.')}</p>
    <footer>${link('https://developers.openai.com/api/docs/guides/secure-mcp-tunnels', tr('Official tunnel guide', '공식 터널 안내'))}<span>${tr('For Codex on this PC, select Codex local connection in the left list.', '이 PC에서 Codex를 연결하려면 왼쪽의 Codex 로컬 연결을 선택하세요.')}</span></footer>
  </dialog>`;
}
