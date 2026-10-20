import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick, setTimeout as delay } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createRemoteAiConnectionSettings } from '../src/remote-ai-connection-settings.js';
import { setLocale } from '../src/i18n.js';
import { capabilityCatalog, partnerToolCount } from '../mcp/permission-catalog.mjs';
const availablePermissions = capabilityCatalog;
const capabilityToolCount = value => partnerToolCount(value);

const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const baseline = (changes = {}) => ({ supported: true, client: { installed: true, version: '1-test', downloadBytes: 28 * 1024 * 1024, installing: false }, runtime: { state: 'stopped', pid: null, url: null, lastError: null, checkedAt: null }, profile: 'planning-readonly', toolCount: 7, authentication: 'oauth', oauth: { pending: [], approvedCount: 0 }, credential: { available: false }, limitations: { temporaryUrl: true }, ...changes });
const ready = (changes = {}) => baseline({ runtime: { state: 'ready', pid: 7001, url: 'https://fake-connection.trycloudflare.com/mcp', checkedAt: '2026-10-19T01:02:03Z' }, ...changes });
const approval = (changes = {}) => ({ id: 'request_01-test', clientName: 'Claude', redirectUri: 'https://claude.ai/api/mcp/auth_callback', redirectOrigin: 'https://claude.ai', scope: 'awiw:planning:read', expiresAt: '2099-10-19T01:12:03Z', ...changes });
const withApproval = (changes = {}) => ready({ oauth: { pending: [approval()], approvedCount: 0 }, ...changes });
const stableHost = 'test-pc.tail123.ts.net';
const stableUrl = `https://${stableHost}/mcp`;
const imageUrl = `https://${stableHost}/mcp-image`;
const fixed = (changes = {}) => baseline({ configuration: { provider: 'tailscale', rememberApproval: true, autoStart: false, publicUrl: stableUrl }, tailscale: { installed: true, loggedIn: true, ready: true, hostname: stableHost }, oauth: { pending: [], approvedCount: 0, storage: { saved: true, storage: 'windows-dpapi' } }, ...changes });

test('Claude offers one creative permission while retaining its legacy grant and the same Partner address', async t => {
  let selected = ['image-create'];
  const make = () => fixed({ configuration: { ...fixed().configuration, allowImageGeneration: true, imageUrl, toolCapabilities: selected },
    toolPermissions: { configured: true, selected, available: availablePermissions().map(item => item.id === 'app-use' ? { ...item, toolCount: 30 } : item), profile: 'partner', toolCount: selected.includes('app-use') ? 37 : capabilityToolCount(selected), url: imageUrl },
    oauth: { pending: [], approvedCount: 2, imageApprovedCount: 1, partnerApprovedCount: selected.includes('app-use') ? 0 : 1, storage: { saved: true } } });
  const f = fixture(t, call => {
    if (call.method === 'POST') {
      assert.equal(call.url, '/api/ai-connections/remote/configure');
      assert.deepEqual(call.body, { provider: 'tailscale', rememberApproval: true, autoStart: false, allowImageGeneration: true, toolCapabilities: ['app-use'] });
      selected = call.body.toolCapabilities;
    }
    return Response.json(make());
  });
  await until(() => !f.get('#ai-remote-capability-app-use').disabled);
  const option = f.get('#ai-remote-capability-app-use');
  assert.equal(option.checked, false); assert.equal(f.root.querySelectorAll('[data-ai-remote-capability]').length, 1);
  assert.match(f.get('[data-remote-tool-status]').textContent, /Legacy permissions kept/);
  change(f, '#ai-remote-capability-app-use', true); await f.ui.refresh();
  assert.equal(f.get('#ai-remote-capability-app-use'), option); assert.equal(option.checked, true); assert.equal(f.posts().length, 0);
  f.click('configure'); await until(() => f.posts().length === 1 && f.get('[data-remote-dirty]').textContent === '');
  assert.match(f.get('[data-remote-tool-status]').textContent, /37 tools.*Use all AWIW features/);
  assert.equal(f.get('[data-remote-image-url]').textContent, imageUrl); assert.equal(f.get('[data-remote-url]').textContent, stableUrl);
  assert.match(f.get('[data-remote-image-approval]').textContent, /Approve full app access once/);
  assert.match(f.get('[data-remote-partner-register]').textContent, /future app tools use it/);
  assert.equal(f.posts().filter(call => call.url.includes('/oauth/')).length, 0);
});
test('Claude creative OAuth uses exact new scope and dynamic server count without repeating registration', async t => {
  const selected = ['app-use'];
  const item = approval({ resource: imageUrl, profile: 'partner', scope: 'awiw:planning:read awiw:app:use offline_access' });
  const make = pending => fixed({ configuration: { ...fixed().configuration, allowImageGeneration: true, imageUrl },
    toolPermissions: { configured: true, selected, available: availablePermissions().map(item => item.id === 'app-use' ? { ...item, toolCount: 33 } : item), profile: 'partner', toolCount: 40, url: imageUrl },
    runtime: { state: 'ready', pid: 7001, url: stableUrl }, oauth: { pending, approvedCount: 2, imageApprovedCount: 1, partnerApprovedCount: 0 } });
  const f = fixture(t, call => Response.json(make(call.method === 'POST' ? [] : [item])));
  await until(() => f.get('[data-oauth-action="approve"]'));
  assert.match(f.get('[data-oauth-permission]').textContent, /Full app access.*40 tools.*review sensitive actions in the requesting service/);
  assert.match(f.get('[data-oauth-action="approve"]').textContent, /Approve all AWIW features/);
  assert.match(f.get('[data-remote-consent-label]').textContent, /use all AWIW features/);
  assert.doesNotMatch(f.get('[data-remote-consent-label]').textContent, /separately approved selected features/);
  assert.equal(f.get('[data-remote-image-url]').textContent, imageUrl); assert.equal(f.posts().length, 0);
  f.get('[data-oauth-action="approve"]').click(); await until(() => f.posts().length === 1 && !f.get('[data-remote-feedback]').hidden);
  assert.deepEqual(f.posts()[0].body, { id: item.id });
  assert.match(f.get('[data-remote-feedback]').textContent, /Full app access approved/);
});
test('legacy owner settings cannot approve a creative request or a mixed legacy/creative request', async t => {
  for (const scope of ['awiw:planning:read awiw:app:use', 'awiw:planning:read awiw:app:use awiw:image:create']) {
    const f = fixture(t, () => Response.json(fixed({ configuration: { ...fixed().configuration, allowImageGeneration: true, imageUrl },
      toolPermissions: { configured: true, selected: ['image-create'], available: availablePermissions(), profile: 'partner', toolCount: 11, url: imageUrl },
      runtime: { state: 'ready', pid: 7001, url: stableUrl }, oauth: { pending: [approval({ resource: imageUrl, scope })], approvedCount: 1 } })));
    await until(() => !f.get('[data-remote-error]').hidden);
    assert.equal(f.get('[data-oauth-action="approve"]'), null); assert.equal(f.posts().length, 0); f.ui.unmount();
  }
});
test('Claude approval shows only requested selected feature scopes and preserves its one Partner address', async t => {
  const selected = ['assets-read', 'assets-content', 'image-create'];
  const item = approval({ resource: imageUrl, profile: 'partner', scope: 'awiw:planning:read awiw:assets:read awiw:assets:content offline_access' });
  const make = pending => fixed({ configuration: { ...fixed().configuration, allowImageGeneration: true, imageUrl },
    toolPermissions: { configured: true, selected, available: availablePermissions(), profile: 'partner', toolCount: 15, url: imageUrl },
    runtime: { state: 'ready', pid: 7001, url: stableUrl }, oauth: { pending, approvedCount: 2, imageApprovedCount: 1, partnerApprovedCount: 0 } });
  const f = fixture(t, call => Response.json(make(call.method === 'POST' ? [] : [item])));
  await until(() => f.get('[data-oauth-action="approve"]'));
  assert.match(f.get('[data-oauth-permission]').textContent, /11 tools.*Search and reuse asset settings.*View selected image previews/);
  assert.doesNotMatch(f.get('[data-oauth-permission]').textContent, /Image generation and saving/);
  assert.equal(f.get('[data-remote-image-url]').textContent, imageUrl);
  assert.match(f.get('[data-remote-partner-register]').textContent, /same.*URL|already uses this URL/);
  assert.equal(f.posts().length, 0);
  f.get('[data-oauth-action="approve"]').click(); await until(() => f.posts().length === 1 && !f.get('[data-remote-feedback]').hidden);
  assert.deepEqual(f.posts()[0].body, { id: item.id });
  assert.match(f.get('[data-remote-feedback]').textContent, /requested selected features were approved/);
});

test('turning all Partner features off keeps its existing URL usable with only the seven planning tools', async t => {
  const f = fixture(t, () => Response.json(fixed({ configuration: { ...fixed().configuration, allowImageGeneration: false, imageUrl, toolCapabilities: [] },
    toolPermissions: { configured: true, selected: [], available: availablePermissions(), profile: 'partner', toolCount: 7, url: imageUrl },
    runtime: { state: 'ready', pid: 7001, url: stableUrl }, oauth: { pending: [], approvedCount: 1, partnerApprovedCount: 1 } })));
  await until(() => !f.get('[data-remote-action="copy-image-url"]').disabled);
  assert.equal(f.get('[data-remote-image-connection]').hidden, false);
  assert.match(f.get('[data-remote-partner-url-label]').textContent, /Partner.*7 tools/);
  f.click('copy-image-url'); await until(() => f.copied.length === 1);
  assert.equal(f.copied[0], imageUrl); assert.equal(f.posts().length, 0);
});

test('a Claude pending scope not selected by the owner fails closed without an approval action', async t => {
  const selected = ['assets-read'];
  const f = fixture(t, () => Response.json(fixed({ configuration: { ...fixed().configuration, allowImageGeneration: false, imageUrl },
    toolPermissions: { configured: true, selected, available: availablePermissions(), profile: 'partner', toolCount: 10, url: imageUrl },
    runtime: { state: 'ready', pid: 7001, url: stableUrl }, oauth: { approvedCount: 1, pending: [approval({ resource: imageUrl,
      scope: 'awiw:planning:read awiw:assets:read awiw:assets:content' })] } })));
  await until(() => !f.get('[data-remote-error]').hidden);
  assert.equal(f.get('[data-oauth-action="approve"]'), null); assert.equal(f.posts().length, 0);
});
function change(f, selector, value) { const input = f.get(selector); assert.ok(input, selector); if (input.type === 'checkbox') input.checked = value; else input.value = value; input.dispatchEvent(new f.dom.window.Event('change', { bubbles: true })); }
function preparation(stage, changes = {}) {
  const now = Date.now(), started = now - 15000, stageStarted = now - 3000;
  return { stage, startedAt: new Date(started).toISOString(), stageStartedAt: new Date(stageStarted).toISOString(), deadlineAt: new Date(stageStarted + (stage === 'dns' ? 300000 : 60000)).toISOString(), tunnelConnectedAt: ['dns', 'https', 'ready'].includes(stage) ? new Date(started + 1000).toISOString() : null, dnsReadyAt: ['https', 'ready'].includes(stage) ? new Date(started + 2000).toISOString() : null, httpsReadyAt: stage === 'ready' ? new Date(started + 15000).toISOString() : null, dnsCheckedAt: null, dnsReason: stage === 'dns' ? 'not_found' : null, httpsCheckedAt: null, httpsReason: stage === 'https' ? 'checking' : null, failedStage: null, elapsedMs: 15000, ...changes };
}
const preparing = (stage, changes = {}) => baseline({ runtime: { state: 'starting', pid: 7001, url: stage === 'tunnel' ? null : ready().runtime.url, preparation: preparation(stage), ...changes } });
async function until(predicate) { for (let attempt = 0; attempt < 200 && !predicate(); attempt++) await tick(); assert.ok(predicate(), 'Expected UI state should arrive'); }
function fixture(t, handler = () => Response.json(baseline()), options = {}) {
  const dom = new JSDOM('<!doctype html><html><body class="settings-page"><main></main></body></html>', { url: 'http://127.0.0.1:4173/#settings/ai-connections', pretendToBeVisual: true });
  const keys = ['window', 'document', 'CustomEvent', 'navigator', 'localStorage', 'fetch'], original = new Map(keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const key of keys.filter(key => key !== 'fetch')) Object.defineProperty(globalThis, key, { configurable: true, value: key === 'window' ? dom.window : dom.window[key] });
  setLocale(options.locale || 'en');
  const calls = [], copied = [], root = dom.window.document.querySelector('main');
  if (options.clipboard !== false) Object.defineProperty(dom.window.navigator, 'clipboard', { configurable: true, value: { writeText: async value => { copied.push(value); if (options.clipboardError) throw new Error(value); } } });
  globalThis.fetch = async (url, options = {}) => { const call = { url: String(url), method: options.method || 'GET', body: options.body ? JSON.parse(options.body) : undefined, headers: options.headers, signal: options.signal, cache: options.cache }; calls.push(call); return handler(call); };
  const ui = createRemoteAiConnectionSettings({ pollIntervalMs: options.pollIntervalMs || 100000, discoveryIntervalMs: options.discoveryIntervalMs || 100000, service: options.service || 'claude' });
  const get = selector => root.querySelector(selector);
  const click = action => { const button = get(`[data-remote-action="${action}"]`); assert.ok(button, action); button.click(); };
  const check = value => { const element = get('#ai-remote-consent'); element.checked = value; element.dispatchEvent(new dom.window.Event('change', { bubbles: true })); };
  t.after(() => { ui.unmount(); setLocale('en'); dom.window.close(); for (const [key, value] of original) if (value) Object.defineProperty(globalThis, key, value); else delete globalThis[key]; });
  ui.mount(root, { visible: options.visible !== false });
  return { dom, root, ui, get, click, check, calls, copied, posts: () => calls.filter(call => call.method === 'POST') };
}

const fullAppReady = (changes = {}) => fixed({
  configuration: { ...fixed().configuration, allowImageGeneration: true, imageUrl, toolCapabilities: ['app-use'] },
  toolPermissions: { configured: true, selected: ['app-use'], available: availablePermissions(), profile: 'partner', toolCount: 409, url: imageUrl },
  runtime: { state: 'ready', pid: 7001, url: stableUrl },
  oauth: { pending: [], approvedCount: 5, imageApprovedCount: 2, partnerApprovedCount: 1, storage: { saved: true, storage: 'windows-dpapi' } },
  ...changes,
});

for (const locale of ['en', 'ko']) test(`Grok guide distinguishes imported entry tools from app functions and never attributes shared approvals in ${locale}`, async t => {
  const f = fixture(t, () => Response.json(fullAppReady()), { service: 'grok', locale });
  await until(() => f.get('[data-remote-status]').textContent === (locale === 'ko' ? 'HTTPS 연결 확인됨' : 'HTTPS connection confirmed'));
  assert.equal(f.get('[data-remote-service-title]').textContent, 'Grok web');
  assert.equal(f.get('[data-remote-service-connectors]').href, 'https://grok.com/connectors');
  assert.equal(f.get('[data-remote-service-guide]').href, 'https://docs.x.ai/grok/connectors');
  assert.equal(f.get('[data-remote-service-authentication]').hidden, true); assert.equal(f.get('[data-remote-partner-plan]').hidden, true);
  const registration = f.root.querySelector('.ai-remote-registration-steps').textContent;
  assert.match(registration, locale === 'ko' ? /이름과 서버 주소.*Add Connector.*OAuth 화면을 자동으로/ : /name and the server URL.*Add Connector.*OAuth automatically/);
  assert.doesNotMatch(registration, /Choose OAuth authentication|OAuth 인증을 선택/);
  for (const selector of ['[data-remote-partner-url-label]', '[data-remote-tool-status]']) {
    assert.match(f.get(selector).textContent, locale === 'ko' ? /진입 도구 7개.*AWIW 기능 409개/ : /7 entry tools.*409 AWIW functions/);
    assert.doesNotMatch(f.get(selector).textContent, /409 tools|도구 409개/);
  }
  assert.match(f.get('[data-remote-call-help]').textContent, locale === 'ko' ? /기능 검색.*실제 조회/ : /discover a function.*read-only call/);
  assert.match(f.get('[data-remote-approved]').textContent, locale === 'ko' ? /외부 서비스 전체/ : /across external services/);
  assert.match(f.get('[data-remote-next-note]').textContent, locale === 'ko' ? /Grok의 접근 승인 여부를 뜻하지는/ : /do not confirm access for Grok/);
  assert.match(f.get('[data-remote-image-approval]').textContent, locale === 'ko' ? /각 서비스는 자체 OAuth 승인/ : /Each service needs its own OAuth approval/);
  assert.doesNotMatch(f.get('[data-remote-next-title]').textContent, /Grok.*approved|Grok.*승인됨/);
  assert.match(f.get('[data-remote-action="forget"]').textContent, locale === 'ko' ? /외부 서비스 승인 모두 해제/ : /all saved external-service approvals/);
  assert.match(f.root.textContent, locale === 'ko' ? /모든 외부 서비스의 접근 권한/ : /all saved external-service access/);
  assert.equal(f.get('[data-remote-image-url]').textContent, imageUrl); assert.equal(f.get('[data-remote-url]').textContent, stableUrl);
  assert.equal(f.get('#ai-remote-remember-approval').checked, true); assert.equal(f.posts().length, 0);
});

test('changing the guide keeps an exact pending Grok approval and focus without reauthorizing or replacing controls', async t => {
  const item = approval({ id: 'request_grok-test', clientName: 'Grok', redirectUri: 'https://grok.com/connectors-oauth-exchange-code/', redirectOrigin: 'https://grok.com',
    resource: imageUrl, profile: 'partner', scope: 'awiw:planning:read awiw:app:use offline_access' });
  const f = fixture(t, call => Response.json(fullAppReady({ oauth: { pending: call.method === 'POST' ? [] : [item], approvedCount: 5, partnerApprovedCount: 1 } })), { service: 'grok' });
  await until(() => f.get('[data-oauth-action="approve"]'));
  const row = f.get('[data-oauth-request]'), approve = f.get('[data-oauth-action="approve"]'); approve.focus();
  assert.match(f.get('[data-oauth-permission]').textContent, /7 entry tools.*409 AWIW functions/);
  const calls = f.calls.length;
  f.ui.setService('claude');
  assert.equal(f.calls.length, calls); assert.equal(f.posts().length, 0);
  assert.equal(f.get('[data-oauth-request]'), row); assert.equal(f.get('[data-oauth-action="approve"]'), approve); assert.equal(f.dom.window.document.activeElement, approve);
  assert.equal(f.get('[data-oauth-client]').textContent, 'Grok'); assert.equal(f.get('[data-oauth-redirect]').textContent, item.redirectUri);
  assert.equal(f.get('[data-remote-next-title]').textContent, 'Review the pending OAuth request');
  approve.click(); await until(() => f.posts().length === 1 && !f.get('[data-remote-feedback]').hidden);
  assert.deepEqual(f.posts().map(call => [call.url, call.body]), [['/api/ai-connections/remote/oauth/approve', { id: item.id }]]);
  assert.match(f.get('[data-remote-feedback]').textContent, /Full app access approved.*Return to the requesting service/);
});

test('Grok read-only setup keeps seven native tools and shares the saved public URL without changing server settings', async t => {
  const f = fixture(t, () => Response.json(fixed({ runtime: { state: 'ready', pid: 7001, url: stableUrl } })), { service: 'grok' });
  await until(() => !f.get('[data-remote-action="copy-url"]').disabled);
  assert.match(f.get('[data-remote-call-help]').textContent, /Grok lists the 7 tools.*read-only call/);
  assert.doesNotMatch(f.root.querySelector('.ai-remote-registration-steps').textContent, /Sign in now|Automatically register|DCR/);
  assert.equal(f.get('[data-remote-image-connection]').hidden, true);
  f.click('copy-url'); await until(() => f.copied.length === 1); assert.equal(f.copied[0], stableUrl);
  assert.equal(f.get('#ai-remote-remember-approval').checked, true); assert.equal(f.posts().length, 0);
});

test('quiet Grok polling keeps full-app counts and shared approval text stable without DOM flicker', async t => {
  const f = fixture(t, () => Response.json(fullAppReady()), { service: 'grok', pollIntervalMs: 5 });
  await until(() => f.get('[data-remote-next-title]').textContent === 'Saved external-service approvals are available');
  const html = f.root.innerHTML, mutations = [], observer = new f.dom.window.MutationObserver(records => mutations.push(...records));
  observer.observe(f.root, { subtree: true, childList: true });
  await delay(25); observer.disconnect();
  assert.ok(f.calls.length > 1); assert.equal(f.root.innerHTML, html); assert.equal(mutations.length, 0); assert.equal(f.posts().length, 0);
});

test('remote preview is read-only on mount, requires unchecked consent and keeps account validation separate', async t => {
  const f = fixture(t, undefined, { locale: 'ko' });
  await until(() => !f.get('#ai-remote-consent').disabled);
  assert.equal(f.get('#ai-remote-consent').checked, false); assert.equal(f.get('[data-remote-action="start"]').disabled, true);
  assert.deepEqual(f.calls.map(call => [call.url, call.method]), [['/api/ai-connections/remote', 'GET']]);
  assert.match(f.root.textContent, /조회 도구 7개/); assert.match(f.root.textContent, /이 화면에서 OAuth 요청을 승인/);
  assert.match(f.root.textContent, /브라우저를 닫아도 주소는 유지/); assert.match(f.root.textContent, /다시 등록·승인/); assert.match(f.root.textContent, /승인만으로 Claude 호출이 확인되지는 않습니다/);
  assert.match(f.root.textContent, /cloudflared를 재사용/); assert.match(f.root.textContent, /계정이나 도메인 없이/);
  assert.match(f.root.textContent, /OAuth \/ Sign in/); assert.match(f.root.textContent, /접속키를 복사할 필요는 없습니다/);
  assert.match(f.root.textContent, /지금 로그인.*자동으로 등록\(DCR\)/); assert.equal(f.root.querySelectorAll('.ai-remote-registration-steps > li').length, 3);
  assert.match(f.root.textContent, /같은 주소 유지 · Tailscale Funnel/); assert.match(f.root.textContent, /같은 주소를 쓰려면 위에서 Tailscale Funnel을 선택/);
  assert.doesNotMatch(f.root.textContent, /Request headers|No sign-in|Authorization 헤더/); assert.equal(f.get('[data-remote-action="copy-credential"]'), null);
  assert.equal(f.root.querySelector('input[type="password"], textarea'), null);
  assert.deepEqual([...f.root.querySelectorAll('a[href]')].map(link => link.href), ['https://tailscale.com/download', 'https://tailscale.com/docs/features/tailscale-funnel', 'https://claude.ai/customize/connectors', 'https://claude.com/docs/connectors/custom/add-unlisted', 'https://claude.com/docs/connectors/building/authentication', 'https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/']);
  f.click('start'); assert.equal(f.posts().length, 0);
  f.check(true); assert.equal(f.get('[data-remote-action="start"]').disabled, false);
});

test('explicit start sends exposure consent, polls HTTPS readiness and requires renewed consent after stop', async t => {
  const nextRead = deferred(); let reads = 0;
  const f = fixture(t, call => {
    if (call.url.endsWith('/start')) return Response.json(baseline({ runtime: { state: 'starting', pid: 7001, url: null } }), { status: 202 });
    if (call.url.endsWith('/stop')) return Response.json(baseline());
    return ++reads === 1 ? Response.json(baseline()) : nextRead.promise;
  }, { pollIntervalMs: 5 });
  await until(() => !f.get('#ai-remote-consent').disabled); const consent = f.get('#ai-remote-consent'), url = f.get('[data-remote-url]');
  f.check(true); f.click('start'); await until(() => f.get('[data-remote-status]').textContent === 'Starting…');
  assert.equal(f.get('[data-remote-action="copy-url"]').disabled, true);
  await delay(15); nextRead.resolve(Response.json(ready()));
  await until(() => f.get('[data-remote-status]').textContent === 'HTTPS connection confirmed');
  assert.equal(f.get('#ai-remote-consent'), consent); assert.equal(f.get('[data-remote-url]'), url); assert.equal(url.textContent, ready().runtime.url);
  assert.match(f.get('[data-remote-feedback]').textContent, /approve its OAuth request here.*test a tool there/); assert.doesNotMatch(f.get('[data-remote-feedback]').textContent, /account.*confirmed|connected to Claude/i);
  f.click('stop'); await until(() => f.get('[data-remote-status]').textContent === 'Stopped');
  assert.equal(consent.checked, false); assert.equal(f.get('[data-remote-action="start"]').disabled, true); assert.equal(f.get('[data-remote-action="copy-url"]').disabled, true);
  assert.match(f.get('[data-remote-feedback]').textContent, /tokens and approvals are no longer available/);
  assert.deepEqual(f.posts().map(call => [call.url, call.body]), [['/api/ai-connections/remote/start', { allowPublicAccess: true }], ['/api/ai-connections/remote/stop', {}]]);
});

test('URL copy stays public and never fetches or renders credentials', async t => {
  const f = fixture(t, () => Response.json({ ...ready(), credential: { available: true, value: 'fake-server-token' }, token: 'fake-private-token' }));
  await until(() => !f.get('[data-remote-action="copy-url"]').disabled);
  assert.equal(f.posts().length, 0); assert.doesNotMatch(f.root.innerHTML, /fake-server-token|fake-private-token/);
  f.click('copy-url'); await until(() => f.copied.length === 1);
  assert.equal(f.copied[0], ready().runtime.url); assert.equal(f.posts().length, 0);
  assert.equal(f.root.querySelector('input[type="password"], textarea'), null);
  await until(() => !f.get('[data-remote-action="refresh"]').disabled);
  f.click('refresh'); await until(() => f.calls.filter(call => call.method === 'GET').length === 2);
  assert.equal(f.posts().length, 0);
});

test('clipboard failure does not fall back to credentials or selectable secret fields', async t => {
  const f = fixture(t, () => Response.json(ready()), { clipboardError: true });
  await until(() => !f.get('[data-remote-action="copy-url"]').disabled);
  f.click('copy-url'); await until(() => !f.get('[data-remote-error]').hidden);
  assert.match(f.get('[data-remote-error]').textContent, /clipboard permission/); assert.equal(f.posts().length, 0);
  assert.equal(f.root.querySelector('input[type="text"], textarea'), null);
});

test('install runs only on request, shows progress and does not start a connection', async t => {
  const f = fixture(t, call => Response.json(baseline({ client: { installed: false, installing: call.method === 'POST', downloadBytes: 28 * 1024 * 1024, progress: { receivedBytes: 5 * 1024 * 1024, totalBytes: 28 * 1024 * 1024 } } })));
  await until(() => !f.get('[data-remote-action="install"]').disabled); assert.equal(f.posts().length, 0);
  f.click('install'); await until(() => !f.get('[data-remote-progress-wrap]').hidden);
  assert.equal(f.get('[data-remote-progress-label]').textContent, '5.0 / 28.0 MiB'); assert.equal(f.get('[data-remote-action="start"]').disabled, true);
  assert.deepEqual(f.posts().map(call => [call.url, call.body]), [['/api/ai-connections/remote/install', {}]]);
});

test('unsupported systems disable remote actions, reject URLs with credentials and escape external errors', async t => {
  const result = ready(); result.supported = false; result.runtime.url = 'https://fake-connection.trycloudflare.com/mcp?token=fake-leak'; result.runtime.lastError = { code: 'failure', message: '<img src=x onerror=alert(1)> connect failed' };
  const f = fixture(t, () => Response.json(result));
  await until(() => !f.get('[data-remote-unsupported]').hidden);
  for (const action of ['install', 'start', 'stop', 'copy-url']) assert.equal(f.get(`[data-remote-action="${action}"]`).disabled, true, action);
  assert.doesNotMatch(f.root.innerHTML, /fake-leak/); assert.equal(f.root.querySelector('img'), null); assert.match(f.get('[data-remote-runtime-error]').textContent, /<img src=x/);
  assert.equal(f.get('[data-remote-status]').classList.contains('is-ready'), false); assert.equal(f.posts().length, 0);
});

test('pending OAuth requests are polled without autoapproval or replacing the focused controls', async t => {
  let reads = 0;
  const f = fixture(t, () => { reads++; return Response.json(withApproval()); }, { pollIntervalMs: 5 });
  await until(() => f.get('[data-oauth-action="approve"]'));
  const row = f.get('[data-oauth-request]'), approve = f.get('[data-oauth-action="approve"]'); approve.focus();
  assert.equal(f.posts().length, 0); assert.equal(f.dom.window.document.activeElement, approve);
  assert.equal(f.get('[data-oauth-origin]').textContent, 'https://claude.ai'); assert.equal(f.get('[data-oauth-redirect]').textContent, approval().redirectUri);
  assert.equal(f.get('[data-oauth-scope]').textContent, 'awiw:planning:read');
  await delay(20); assert.ok(reads > 1); assert.equal(f.get('[data-oauth-request]'), row); assert.equal(f.get('[data-oauth-action="approve"]'), approve);
  assert.equal(f.dom.window.document.activeElement, approve); assert.equal(f.posts().length, 0);
});

test('only an explicit approval sends the exact pending id with local mutation protection', async t => {
  const decision = deferred();
  const f = fixture(t, call => call.method === 'POST' ? decision.promise : Response.json(withApproval()));
  await until(() => f.get('[data-oauth-action="approve"]'));
  f.get('[data-oauth-action="approve"]').click(); await until(() => f.posts().length === 1);
  assert.deepEqual(f.posts()[0].body, { id: approval().id }); assert.equal(f.posts()[0].url, '/api/ai-connections/remote/oauth/approve');
  assert.equal(f.posts()[0].headers['X-AWIW-Request'], '1'); assert.equal(f.posts()[0].headers['Content-Type'], 'application/json'); assert.equal(f.posts()[0].cache, 'no-store');
  assert.equal(f.get('[data-oauth-action="approve"]').disabled, true); assert.equal(f.get('[data-oauth-action="deny"]').disabled, true);
  decision.resolve(Response.json(ready({ oauth: { pending: [], approvedCount: 1 } })));
  await until(() => !f.get('[data-remote-feedback]').hidden);
  assert.equal(f.get('[data-oauth-request]'), null); assert.match(f.get('[data-remote-approved]').textContent, /1 approved/);
  assert.match(f.get('[data-remote-feedback]').textContent, /Return to the requesting service.*test a tool call/); assert.doesNotMatch(f.get('[data-remote-feedback]').textContent, /connected to Claude|call confirmed/i);
});

test('denial removes the request without approving access', async t => {
  const f = fixture(t, call => Response.json(call.method === 'POST' ? ready() : withApproval()));
  await until(() => f.get('[data-oauth-action="deny"]')); f.get('[data-oauth-action="deny"]').click();
  await until(() => !f.get('[data-remote-feedback]').hidden);
  assert.deepEqual(f.posts().map(call => [call.url, call.body]), [['/api/ai-connections/remote/oauth/deny', { id: approval().id }]]);
  assert.equal(f.get('[data-oauth-request]'), null); assert.match(f.get('[data-remote-approved]').textContent, /0 approved/);
});

test('stale approval errors refresh the pending list rather than reporting success or retrying', async t => {
  let reads = 0;
  const f = fixture(t, call => call.method === 'POST' ? Response.json({ error: { message: 'Request already expired.' } }, { status: 409 }) : Response.json(++reads === 1 ? withApproval() : ready()));
  await until(() => f.get('[data-oauth-action="approve"]')); f.get('[data-oauth-action="approve"]').click();
  await until(() => f.get('[data-oauth-request]') === null);
  assert.equal(f.posts().length, 1); assert.equal(reads, 2); assert.match(f.get('[data-remote-error]').textContent, /already expired/);
  assert.equal(f.get('[data-remote-feedback]').hidden, true);
});

test('an unsuccessful status refresh disables approval until a fresh request list is confirmed', async t => {
  let reads = 0;
  const f = fixture(t, call => {
    assert.equal(call.method, 'GET'); reads++;
    if (reads === 2) return Response.json({ error: { message: 'Status unavailable.' } }, { status: 503 });
    return Response.json(withApproval());
  });
  await until(() => f.get('[data-oauth-action="approve"]')); const approve = f.get('[data-oauth-action="approve"]');
  f.click('refresh'); await until(() => !f.get('[data-remote-error]').hidden);
  assert.equal(approve.disabled, true); approve.click(); assert.equal(f.posts().length, 0);
  f.click('refresh'); await until(() => !approve.disabled); assert.equal(f.get('[data-oauth-action="approve"]'), approve);
});

test('approval display escapes client content, preserves exact scope and rejects expired or forged ids', async t => {
  const item = approval({ clientName: '<img src=x onerror=alert(1)>', scope: 'awiw:planning:read offline_access', expiresAt: '2000-01-01T00:00:00Z' });
  const f = fixture(t, () => Response.json(ready({ oauth: { pending: [item], approvedCount: 0 } })));
  await until(() => f.get('[data-oauth-request]'));
  assert.equal(f.root.querySelector('img'), null); assert.equal(f.get('[data-oauth-client]').textContent, item.clientName);
  assert.equal(f.get('[data-oauth-scope]').textContent, item.scope); assert.equal(f.get('[data-oauth-action="approve"]').disabled, true);
  const forged = f.get('[data-oauth-action="approve"]'); forged.disabled = false; forged.dataset.oauthId = '../approve-anything'; forged.click(); assert.equal(f.posts().length, 0);
});

test('malformed approval information fails closed and never enables a partial approval row', async t => {
  const f = fixture(t, () => Response.json(ready({ oauth: { pending: [approval({ redirectOrigin: 'https://unrelated.example', scope: 'assets:write' })], approvedCount: 0 } })));
  await until(() => !f.get('[data-remote-error]').hidden);
  assert.match(f.get('[data-remote-error]').textContent, /approval information/); assert.equal(f.get('[data-oauth-request]'), null); assert.equal(f.posts().length, 0);
});

test('actual provider numeric Unix-millisecond expiry is normalized and can be explicitly approved', async t => {
  const item = approval({ expiresAt: Date.now() + 600000 });
  const f = fixture(t, call => Response.json(call.method === 'POST' ? ready({ oauth: { pending: [], approvedCount: 1 } }) : ready({ oauth: { pending: [item], approvedCount: 0 } })));
  await until(() => f.get('[data-oauth-action="approve"]'));
  assert.equal(f.get('[data-remote-error]').hidden, true); assert.equal(f.get('[data-oauth-action="approve"]').disabled, false); assert.doesNotMatch(f.get('[data-oauth-expires]').textContent, /Expired|Invalid/);
  f.get('[data-oauth-action="approve"]').click(); await until(() => !f.get('[data-remote-feedback]').hidden);
  assert.deepEqual(f.posts().map(call => [call.url, call.body]), [['/api/ai-connections/remote/oauth/approve', { id: item.id }]]);
});

for (const expiresAt of [true, false, null, {}, Number.NaN, Number.POSITIVE_INFINITY, 9e20]) test(`invalid expiry ${String(expiresAt)} fails closed`, async t => {
  const f = fixture(t, () => Response.json(ready({ oauth: { pending: [approval({ expiresAt })], approvedCount: 0 } })));
  await until(() => !f.get('[data-remote-error]').hidden);
  assert.equal(f.get('[data-oauth-request]'), null); assert.equal(f.posts().length, 0);
});

test('leaving aborts approval and ignores a late decision snapshot', async t => {
  const decision = deferred();
  const f = fixture(t, call => call.method === 'POST' ? decision.promise : Response.json(withApproval()));
  await until(() => f.get('[data-oauth-action="approve"]')); f.get('[data-oauth-action="approve"]').click(); await until(() => f.posts().length === 1);
  f.ui.unmount(); assert.equal(f.posts()[0].signal.aborted, true);
  decision.resolve(Response.json(ready({ oauth: { pending: [], approvedCount: 1 } }))); await tick(); await tick();
  assert.equal(f.get('[data-remote-feedback]').hidden, true); assert.equal(f.get('[data-oauth-request]') !== null, true); assert.deepEqual(f.copied, []);
});

for (const locale of ['en', 'ko']) test(`preparation stages show confirmed progress and bounded DNS waiting in ${locale}`, async t => {
  let result = preparing('tunnel');
  const f = fixture(t, () => Response.json(result), { locale });
  const labels = locale === 'ko' ? ['터널 연결 중…', 'DNS 확인 대기 중…', 'HTTPS 응답 확인 중…', 'HTTPS 연결 확인됨'] : ['Connecting tunnel…', 'Waiting for DNS…', 'Checking HTTPS…', 'HTTPS connection confirmed'];
  await until(() => f.get('[data-remote-status]').textContent === labels[0]);
  const cards = ['tunnel', 'dns', 'https'].map(stage => f.get(`[data-remote-step="${stage}"]`));
  assert.deepEqual(cards.map(card => card.dataset.state), ['active', 'pending', 'pending']);
  assert.equal(f.get('[data-remote-action="stop"]').disabled, false); assert.equal(f.get('[data-remote-action="copy-url"]').disabled, true);
  result = preparing('dns'); f.click('refresh'); await until(() => f.get('[data-remote-status]').textContent === labels[1]);
  assert.deepEqual(cards.map(card => card.dataset.state), ['done', 'active', 'pending']);
  assert.match(f.get('[data-remote-preparation-note]').textContent, locale === 'ko' ? /DNS에 반영.*로컬 캐시.*즉시 다음 단계.*중지/ : /appear in DNS.*local caches.*as soon as.*stop/);
  assert.match(f.get('[data-remote-preparation-time]').textContent, locale === 'ko' ? /전체 경과 15초.*최대 5분/ : /Elapsed 15 s.*up to 5 min/);
  assert.equal(f.get('[data-remote-action="copy-url"]').disabled, true, 'An assigned URL is not proof of HTTPS readiness');
  assert.equal(f.get('[data-remote-action="stop"]').disabled, false);
  result = preparing('https'); f.click('refresh'); await until(() => f.get('[data-remote-status]').textContent === labels[2]);
  assert.deepEqual(cards.map(card => card.dataset.state), ['done', 'done', 'active']);
  result = ready({ runtime: { ...ready().runtime, preparation: preparation('ready') } }); f.click('refresh'); await until(() => f.get('[data-remote-status]').textContent === labels[3]);
  assert.deepEqual(cards.map(card => card.dataset.state), ['done', 'done', 'done']);
  assert.match(f.get('[data-remote-preparation-note]').textContent, locale === 'ko' ? /OAuth 승인과 실제 도구 호출.*별도로/ : /OAuth approval and an actual tool call.*still be checked/);
  assert.match(f.get('[data-remote-preparation-time]').textContent, locale === 'ko' ? /준비 완료까지 15초/ : /Preparation completed in 15 s/);
  assert.equal(f.get('[data-remote-action="copy-url"]').disabled, false); assert.equal(f.get('[data-remote-approved]').textContent.startsWith('0'), true);
  assert.equal(f.root.querySelector('.ai-remote-preparation progress'), null); assert.doesNotMatch(f.root.querySelector('.ai-remote-preparation').textContent, /%/);
  assert.deepEqual(['tunnel', 'dns', 'https'].map(stage => f.get(`[data-remote-step="${stage}"]`)), cards); assert.equal(f.posts().length, 0);
});

test('quiet readiness polling preserves preparation cards, approval focus and completed timing without flicker', async t => {
  const result = withApproval({ runtime: { ...ready().runtime, preparation: preparation('ready') } });
  const f = fixture(t, () => Response.json(result), { pollIntervalMs: 5 });
  await until(() => f.get('[data-oauth-action="approve"]'));
  const cards = [...f.root.querySelectorAll('[data-remote-step]')], approvalButton = f.get('[data-oauth-action="approve"]'); approvalButton.focus();
  const html = f.root.innerHTML, mutations = [], observer = new f.dom.window.MutationObserver(records => mutations.push(...records));
  observer.observe(f.root, { subtree: true, childList: true });
  await delay(25); observer.disconnect();
  assert.ok(f.calls.length > 1); assert.deepEqual([...f.root.querySelectorAll('[data-remote-step]')], cards);
  assert.equal(f.dom.window.document.activeElement, approvalButton); assert.equal(f.root.innerHTML, html); assert.equal(mutations.length, 0); assert.equal(f.posts().length, 0);
});

test('DNS regressions return to DNS preparation without treating a published URL as success', async t => {
  let result = preparing('https');
  const f = fixture(t, () => Response.json(result)); await until(() => f.get('[data-remote-step="https"]').dataset.state === 'active');
  result = preparing('dns', { preparation: preparation('dns', { dnsReason: 'temporary', dnsReadyAt: null, httpsReadyAt: null }) });
  f.click('refresh'); await until(() => f.get('[data-remote-status]').textContent === 'Waiting for DNS…');
  assert.deepEqual(['tunnel', 'dns', 'https'].map(stage => f.get(`[data-remote-step="${stage}"]`).dataset.state), ['done', 'active', 'pending']);
  assert.match(f.get('[data-remote-preparation-note]').textContent, /temporarily unavailable.*retries.*time limit/);
  assert.equal(f.get('[data-remote-action="copy-url"]').disabled, true); assert.equal(f.get('[data-remote-action="stop"]').disabled, false);
});

test('stage-specific failures retain confirmed steps and do not restart or count an idle failure as more preparation', async t => {
  const failed = preparation('error', { failedStage: 'dns', tunnelConnectedAt: new Date(Date.now() - 300000).toISOString(), dnsReason: 'timeout', elapsedMs: 315000 });
  const result = baseline({ runtime: { state: 'error', pid: null, url: ready().runtime.url, preparation: failed, lastError: { code: 'remote_dns_unavailable', message: 'DNS check reached its deadline.' } } });
  const f = fixture(t, () => Response.json(result), { locale: 'ko' });
  await until(() => f.get('[data-remote-status]').textContent === 'DNS 준비 실패');
  assert.deepEqual(['tunnel', 'dns', 'https'].map(stage => f.get(`[data-remote-step="${stage}"]`).dataset.state), ['done', 'error', 'pending']);
  assert.match(f.get('[data-remote-preparation-note]').textContent, /DNS 확인 제한 시간/); assert.equal(f.get('[data-remote-preparation-time]').textContent, '준비 중단까지 5분 15초');
  assert.equal(f.get('[data-remote-action="copy-url"]').disabled, true); assert.equal(f.posts().length, 0);
  const timing = f.get('[data-remote-preparation-time]').textContent; f.click('refresh'); await until(() => !f.get('[data-remote-action="refresh"]').disabled);
  assert.equal(f.get('[data-remote-preparation-time]').textContent, timing); assert.equal(f.posts().length, 0);
});

test('a reached deadline stays pending until the server confirms failure, with Stop still available', async t => {
  const now = Date.now(), result = preparing('dns', { preparation: preparation('dns', { stageStartedAt: new Date(now - 4000).toISOString(), deadlineAt: new Date(now - 1000).toISOString() }) });
  const f = fixture(t, () => Response.json(result)); await until(() => f.get('[data-remote-status]').textContent === 'Waiting for DNS…');
  assert.equal(f.get('[data-remote-step="dns"]').dataset.state, 'active'); assert.match(f.get('[data-remote-preparation-time]').textContent, /Checking the timeout result/);
  assert.equal(f.get('[data-remote-action="stop"]').disabled, false); assert.equal(f.get('[data-remote-runtime-error]').hidden, true); assert.equal(f.posts().length, 0);
});

test('an unexpected HTTPS response remains unverified and has a clear stage-specific failure', async t => {
  let result = preparing('https', { preparation: preparation('https', { httpsReason: 'catalog_mismatch' }) });
  const f = fixture(t, () => Response.json(result)); await until(() => f.get('[data-remote-status]').textContent === 'Checking HTTPS…');
  assert.match(f.get('[data-remote-preparation-note]').textContent, /responded.*MCP response has not been verified/); assert.equal(f.get('[data-remote-action="copy-url"]').disabled, true);
  result = preparing('https', { state: 'error', preparation: preparation('error', { failedStage: 'https', tunnelConnectedAt: new Date().toISOString(), dnsReadyAt: new Date().toISOString(), httpsReason: 'catalog_mismatch' }), lastError: { code: 'remote_https_timeout', message: 'HTTPS MCP response not verified.' } });
  f.click('refresh'); await until(() => f.get('[data-remote-status]').textContent === 'HTTPS response failed');
  assert.deepEqual(['tunnel', 'dns', 'https'].map(stage => f.get(`[data-remote-step="${stage}"]`).dataset.state), ['done', 'done', 'error']);
  assert.match(f.get('[data-remote-preparation-note]').textContent, /DNS was ready.*HTTPS MCP response could not be confirmed/); assert.equal(f.posts().length, 0);
});

test('Tailscale discovery displays only safe installation and PC address metadata without starting or approving', async t => {
  const f = fixture(t, () => Response.json({ ...fixed(), tailscale: { ...fixed().tailscale, AuthURL: 'https://login.example/private', peers: ['private-peer'], TailscaleIPs: ['100.1.2.3'] }, oauth: { ...fixed().oauth, accessToken: 'private-token' } }), { locale: 'ko' });
  await until(() => !f.get('#ai-remote-provider').disabled);
  assert.equal(f.get('#ai-remote-provider').value, 'tailscale'); assert.equal(f.get('[data-remote-quick-setup]').hidden, true); assert.equal(f.get('[data-remote-tailscale-setup]').hidden, false);
  assert.equal(f.get('[data-remote-tailscale-host]').textContent, stableHost); assert.match(f.get('[data-remote-tailscale-status]').textContent, /로그인됨/);
  assert.equal(f.get('#ai-remote-remember-approval').checked, true); assert.equal(f.get('#ai-remote-auto-start').checked, false);
  assert.equal(f.get('[data-remote-url]').textContent, stableUrl); assert.equal(f.get('[data-remote-action="copy-url"]').disabled, true);
  assert.match(f.get('[data-remote-approved]').textContent, /이 PC에 저장됨/); assert.match(f.root.textContent, /최대 30일/);
  assert.match(f.root.textContent, /기기 이름을 바꾸거나 삭제하면 Claude에 새 주소를 등록/);
  assert.doesNotMatch(f.root.innerHTML, /private-peer|100\.1\.2\.3|private-token|login\.example/);
  assert.equal(f.posts().length, 0); assert.equal(f.get('[data-remote-action="configure"]').disabled, true); assert.equal(f.get('[data-remote-action="start"]').disabled, true);
});

test('switching to Tailscale is a local draft until explicit save, then start needs separate public exposure consent', async t => {
  let result = baseline({ configuration: { provider: 'quick', rememberApproval: false, autoStart: false }, tailscale: fixed().tailscale });
  const f = fixture(t, call => {
    if (call.url.endsWith('/configure')) { result = fixed({ configuration: { ...fixed().configuration, ...call.body }, oauth: { pending: [], approvedCount: 0, storage: { saved: false, storage: 'none' } } }); return Response.json(result); }
    if (call.url.endsWith('/start')) return Response.json(fixed({ runtime: { ...ready().runtime, url: stableUrl } }));
    return Response.json(result);
  });
  await until(() => !f.get('#ai-remote-provider').disabled);
  change(f, '#ai-remote-provider', 'tailscale'); change(f, '#ai-remote-remember-approval', true); change(f, '#ai-remote-auto-start', true);
  assert.equal(f.posts().length, 0); assert.equal(f.get('[data-remote-action="configure"]').disabled, false); assert.equal(f.get('[data-remote-action="start"]').disabled, true);
  assert.match(f.get('[data-remote-dirty]').textContent, /Unsaved/); assert.match(f.root.textContent, /Automatically connects the saved tool permissions/); assert.match(f.root.textContent, /never approves.*automatically/);
  const provider = f.get('#ai-remote-provider'); provider.focus(); f.click('refresh'); await until(() => !f.get('[data-remote-action="refresh"]').disabled);
  assert.equal(f.get('#ai-remote-provider'), provider); assert.equal(provider.value, 'tailscale'); assert.equal(f.get('#ai-remote-auto-start').checked, true);
  f.click('configure'); await until(() => !f.get('[data-remote-feedback]').hidden);
  assert.deepEqual(f.posts().map(call => [call.url, call.body]), [['/api/ai-connections/remote/configure', { provider: 'tailscale', rememberApproval: true, autoStart: true, allowImageGeneration: false }]]);
  assert.equal(f.get('[data-remote-dirty]').textContent, ''); assert.equal(f.get('[data-remote-action="start"]').disabled, true);
  f.check(true); assert.equal(f.get('[data-remote-action="start"]').disabled, false); f.click('start'); await until(() => f.get('[data-remote-status]').textContent === 'HTTPS connection confirmed');
  assert.deepEqual(f.posts()[1].body, { allowPublicAccess: true }); assert.match(f.get('[data-remote-feedback]').textContent, /approve its OAuth request/);
});

test('failed configuration saves preserve drafts and never retry a write or start the connection', async t => {
  const f = fixture(t, call => call.method === 'POST' ? Response.json({ error: { message: 'Cannot save while preparation is changing.' } }, { status: 409 }) : Response.json(baseline({ configuration: { provider: 'quick', rememberApproval: false, autoStart: false }, tailscale: fixed().tailscale })));
  await until(() => !f.get('#ai-remote-provider').disabled); change(f, '#ai-remote-provider', 'tailscale'); change(f, '#ai-remote-remember-approval', true);
  f.click('configure'); await until(() => !f.get('[data-remote-error]').hidden && !f.get('[data-remote-action="configure"]').disabled);
  assert.equal(f.get('#ai-remote-provider').value, 'tailscale'); assert.equal(f.get('#ai-remote-remember-approval').checked, true); assert.equal(f.get('[data-remote-action="start"]').disabled, true);
  assert.equal(f.posts().length, 1); assert.equal(f.calls.filter(call => call.method === 'GET').length, 2); assert.match(f.get('[data-remote-dirty]').textContent, /Unsaved/);
});

for (const [name, tailscale] of [['not installed', { installed: false, loggedIn: false, ready: false }], ['not signed in', { installed: true, loggedIn: false, ready: false }], ['missing hostname', { installed: true, loggedIn: true, ready: true }], ['inconsistent readiness', { installed: false, loggedIn: false, ready: true, hostname: stableHost }]]) test(`Tailscale start is disabled when ${name}`, async t => {
  const f = fixture(t, () => Response.json(fixed({ tailscale })));
  await until(() => !f.get('#ai-remote-provider').disabled); f.check(true);
  assert.equal(f.get('[data-remote-action="start"]').disabled, true); f.click('start'); assert.equal(f.posts().length, 0);
});

test('auto start cannot survive disabling saved approval or switching to temporary mode', async t => {
  const f = fixture(t, () => Response.json(fixed({ configuration: { ...fixed().configuration, autoStart: true } })));
  await until(() => !f.get('#ai-remote-provider').disabled); change(f, '#ai-remote-remember-approval', false);
  assert.equal(f.get('#ai-remote-auto-start').checked, false); assert.equal(f.get('#ai-remote-auto-start').disabled, true);
  change(f, '#ai-remote-provider', 'quick'); assert.equal(f.get('#ai-remote-remember-approval').checked, false); assert.equal(f.get('#ai-remote-auto-start').checked, false); assert.equal(f.posts().length, 0);
});

test('Tailscale stop pauses transport and preserves the known URL and saved access without claiming a Claude call', async t => {
  const f = fixture(t, call => Response.json(call.url.endsWith('/stop') ? fixed() : fixed({ runtime: { ...ready().runtime, url: stableUrl }, oauth: { ...fixed().oauth, approvedCount: 1 } })));
  await until(() => !f.get('[data-remote-action="stop"]').disabled);
  assert.equal(f.get('#ai-remote-provider').disabled, true); assert.equal(f.get('#ai-remote-remember-approval').disabled, true); assert.equal(f.get('[data-remote-action="forget"]').disabled, true);
  f.click('stop'); await until(() => f.get('[data-remote-status]').textContent === 'Stopped');
  assert.match(f.get('[data-remote-feedback]').textContent, /paused.*same address.*saved external-service access.*retained/);
  assert.match(f.get('[data-remote-approved]').textContent, /Saved on this PC/); assert.equal(f.get('[data-remote-url]').textContent, stableUrl);
  assert.equal(f.get('[data-remote-action="forget"]').disabled, false); assert.equal(f.get('[data-remote-action="start"]').disabled, true);
  assert.doesNotMatch(f.get('[data-remote-feedback]').textContent, /call.*success|Claude.*connected/i);
  assert.deepEqual(f.posts().map(call => [call.url, call.body]), [['/api/ai-connections/remote/stop', {}]]);
});

test('revoking saved Claude approvals requires its explicit idle action and never starts or reapproves', async t => {
  const f = fixture(t, call => Response.json(call.url.endsWith('/oauth/forget') ? fixed({ oauth: { pending: [], approvedCount: 0, storage: { saved: false, storage: 'none' } } }) : fixed()));
  await until(() => !f.get('[data-remote-action="forget"]').disabled); assert.equal(f.posts().length, 0);
  f.click('forget'); await until(() => !f.get('[data-remote-feedback]').hidden);
  assert.deepEqual(f.posts().map(call => [call.url, call.body]), [['/api/ai-connections/remote/oauth/forget', {}]]);
  assert.equal(f.get('[data-remote-action="forget"]').disabled, true); assert.match(f.get('[data-remote-feedback]').textContent, /revoked.*Approve.*again/); assert.equal(f.get('[data-remote-url]').textContent, stableUrl);
});

for (const url of ['https://other-pc.tail123.ts.net/mcp', 'https://test-pc.tail123.ts.net/mcp?key=secret', 'https://test-pc.tail123.ts.net:8443/mcp', 'https://test-pc.tail123.ts.net.evil.example/mcp', 'http://test-pc.tail123.ts.net/mcp', 'https://name:secret@test-pc.tail123.ts.net/mcp', 'https://fake-connection.trycloudflare.com/mcp']) test(`Tailscale URL validation rejects ${url}`, async t => {
  const f = fixture(t, () => Response.json(fixed({ configuration: { ...fixed().configuration, publicUrl: url }, runtime: { ...ready().runtime, url } })));
  await until(() => f.get('[data-remote-status]').textContent === 'HTTPS confirmation pending');
  assert.equal(f.get('[data-remote-action="copy-url"]').disabled, true); assert.doesNotMatch(f.get('[data-remote-url]').textContent, /secret|evil|other-pc|fake-connection/);
  assert.equal(f.posts().length, 0);
});

test('malformed provider settings fail closed instead of silently enabling persistent public access', async t => {
  const f = fixture(t, () => Response.json(fixed({ configuration: { provider: 'tailscale', rememberApproval: false, autoStart: true } })));
  await until(() => !f.get('[data-remote-error]').hidden);
  assert.match(f.get('[data-remote-error]').textContent, /Connection settings/); assert.equal(f.get('[data-remote-action="start"]').disabled, true); assert.equal(f.posts().length, 0);
});

test('Tailscale keeps the same staged readiness without describing its fixed address as a new temporary address', async t => {
  const f = fixture(t, () => Response.json(fixed({ runtime: { ...preparing('dns').runtime, url: stableUrl } })), { locale: 'ko' });
  await until(() => f.get('[data-remote-status]').textContent === 'DNS 확인 대기 중…');
  assert.match(f.get('[data-remote-preparation-note]').textContent, /이 PC의 Tailscale 주소/); assert.doesNotMatch(f.get('[data-remote-preparation-note]').textContent, /새 임시 주소/);
  assert.equal(f.get('[data-remote-action="stop"]').disabled, false); assert.equal(f.get('[data-remote-action="copy-url"]').disabled, true);
});

test('first-time Tailscale permission uses only the official bounded setup link and is never approved or opened automatically', async t => {
  const permissionUrl = 'https://login.tailscale.com/f/funnel?node=test-publicNodeID';
  let result = fixed({ tailscale: { ...fixed().tailscale, setupUrl: permissionUrl }, runtime: { state: 'error', pid: null, url: null, lastError: { code: 'remote_tailscale_permission_required', message: 'First-time permission required.' } } });
  const f = fixture(t, () => Response.json(result), { locale: 'ko' });
  await until(() => !f.get('[data-remote-tailscale-permission]').hidden);
  assert.equal(f.get('[data-remote-tailscale-permission]').href, permissionUrl); assert.match(f.get('[data-remote-tailscale-permission-help]').textContent, /허용한 뒤 연결을 다시 시작.*별도로 승인/); assert.equal(f.posts().length, 0);
  result = fixed({ tailscale: { ...fixed().tailscale, setupUrl: permissionUrl + '&token=private' } }); f.click('refresh'); await until(() => f.get('[data-remote-tailscale-permission]').hidden);
  assert.equal(f.get('[data-remote-tailscale-permission]').hasAttribute('href'), false); assert.doesNotMatch(f.root.innerHTML, /token=private/); assert.equal(f.posts().length, 0);
});

test('automatic installation and native login discovery reads the address and preserves unsaved choices without starting', async t => {
  let tailscale = { installed: false, loggedIn: false, ready: false }, reads = 0;
  const f = fixture(t, () => { reads++; return Response.json(baseline({ configuration: { provider: 'quick', rememberApproval: false, autoStart: false }, tailscale })); }, { discoveryIntervalMs: 5, locale: 'ko' });
  await until(() => !f.get('#ai-remote-provider').disabled);
  change(f, '#ai-remote-provider', 'tailscale'); change(f, '#ai-remote-remember-approval', true); change(f, '#ai-remote-auto-start', true);
  const provider = f.get('#ai-remote-provider'), remember = f.get('#ai-remote-remember-approval'); remember.focus();
  assert.equal(f.get('[data-remote-next-title]').textContent, 'Tailscale 설치');
  assert.match(f.get('[data-remote-next-note]').textContent, /작업 표시줄.*Tailscale 앱.*자동으로 확인/);
  tailscale = { installed: true, loggedIn: false, ready: false };
  await delay(20); await until(() => f.get('[data-remote-next-title]').textContent === 'Tailscale 앱에서 로그인');
  assert.match(f.get('[data-remote-next-note]').textContent, /API 키를 입력할 필요는 없습니다/);
  tailscale = fixed().tailscale;
  await delay(20); await until(() => f.get('[data-remote-tailscale-host]').textContent === stableHost);
  assert.equal(f.get('[data-remote-next-title]').textContent, '선택한 연결 설정 저장');
  assert.equal(f.get('#ai-remote-provider'), provider); assert.equal(provider.value, 'tailscale'); assert.equal(remember.checked, true); assert.equal(f.get('#ai-remote-auto-start').checked, true);
  assert.equal(f.dom.window.document.activeElement, remember); assert.equal(f.get('#ai-remote-consent').checked, false);
  assert.equal(f.get('[data-remote-action="start"]').disabled, true); assert.equal(f.posts().length, 0); assert.ok(reads > 2);
  const afterReady = reads; await delay(25); assert.equal(reads, afterReady, 'Idle login discovery stops once the PC address is ready');
});

test('returning from the native login window immediately refreshes once and never overlaps status requests', async t => {
  const loginResult = deferred(); let reads = 0;
  const f = fixture(t, () => ++reads === 1 ? Response.json(fixed({ tailscale: { installed: true, loggedIn: false, ready: false } })) : loginResult.promise);
  await until(() => !f.get('#ai-remote-provider').disabled);
  for (let i = 0; i < 4; i++) f.dom.window.dispatchEvent(new f.dom.window.Event('focus'));
  await until(() => reads === 2); await tick(); assert.equal(reads, 2);
  loginResult.resolve(Response.json(fixed()));
  await until(() => f.get('[data-remote-tailscale-host]').textContent === stableHost);
  assert.equal(f.posts().length, 0); assert.equal(f.get('#ai-remote-consent').checked, false);
  assert.match(f.get('[data-remote-next-title]').textContent, /Resume the saved connection/);
});

test('hidden panes pause discovery, abort stale reads and resume immediately without resetting drafts', async t => {
  const stale = deferred(); let reads = 0;
  const f = fixture(t, () => { reads++; return reads === 2 ? stale.promise : Response.json(reads === 1 ? fixed({ tailscale: { installed: true, loggedIn: false, ready: false } }) : fixed()); }, { discoveryIntervalMs: 5 });
  await until(() => !f.get('#ai-remote-provider').disabled); change(f, '#ai-remote-remember-approval', false);
  const remember = f.get('#ai-remote-remember-approval'); remember.focus(); await delay(15); await until(() => reads === 2);
  f.ui.setVisible(false); assert.equal(f.calls[1].signal.aborted, true);
  stale.resolve(Response.json(fixed({ tailscale: { ...fixed().tailscale, hostname: 'stale-pc.tail123.ts.net' } })));
  await tick(); await delay(20); assert.equal(reads, 2); assert.doesNotMatch(f.get('[data-remote-tailscale-host]').textContent, /stale-pc/);
  f.dom.window.dispatchEvent(new f.dom.window.Event('focus')); await tick(); assert.equal(reads, 2);
  f.ui.setVisible(true); await until(() => f.get('[data-remote-tailscale-host]').textContent === stableHost);
  assert.equal(reads, 3); assert.equal(f.get('#ai-remote-remember-approval'), remember); assert.equal(remember.checked, false); assert.equal(f.dom.window.document.activeElement, remember);
  assert.equal(f.posts().length, 0); assert.match(f.get('[data-remote-dirty]').textContent, /Unsaved/);
});

test('a pane initially hidden performs no request until it is shown', async t => {
  const f = fixture(t, () => Response.json(fixed()), { visible: false, discoveryIntervalMs: 5 });
  await delay(15); assert.equal(f.calls.length, 0);
  f.ui.setVisible(true); await until(() => !f.get('#ai-remote-provider').disabled); assert.equal(f.calls.length, 1); assert.equal(f.posts().length, 0);
});

test('document visibility pauses active approval polling and rechecks before reenabling the same request buttons', async t => {
  const f = fixture(t, () => Response.json(withApproval()), { pollIntervalMs: 5 });
  await until(() => f.get('[data-oauth-action="approve"]'));
  const doc = f.dom.window.document, button = f.get('[data-oauth-action="approve"]'), row = f.get('[data-oauth-request]'); button.focus();
  Object.defineProperty(doc, 'visibilityState', { configurable: true, value: 'hidden' }); doc.dispatchEvent(new f.dom.window.Event('visibilitychange'));
  const hiddenReads = f.calls.length; await delay(20); assert.equal(f.calls.length, hiddenReads); assert.equal(button.disabled, true);
  button.click(); assert.equal(f.posts().length, 0);
  Object.defineProperty(doc, 'visibilityState', { configurable: true, value: 'visible' }); doc.dispatchEvent(new f.dom.window.Event('visibilitychange'));
  await until(() => !button.disabled); assert.equal(f.calls.length, hiddenReads + 1);
  assert.equal(f.get('[data-oauth-action="approve"]'), button); assert.equal(f.get('[data-oauth-request]'), row); assert.equal(doc.activeElement, button); assert.equal(f.posts().length, 0);
});

test('unmount aborts a discovery read and removes focus and visibility listeners', async t => {
  const late = deferred(); let reads = 0;
  const f = fixture(t, () => ++reads === 1 ? Response.json(fixed({ tailscale: { installed: true, loggedIn: false, ready: false } })) : late.promise, { discoveryIntervalMs: 5 });
  await until(() => !f.get('#ai-remote-provider').disabled); await delay(15); await until(() => reads === 2);
  f.ui.unmount(); assert.equal(f.calls[1].signal.aborted, true);
  late.resolve(Response.json(fixed())); await tick(); f.dom.window.dispatchEvent(new f.dom.window.Event('focus')); f.dom.window.document.dispatchEvent(new f.dom.window.Event('visibilitychange')); await delay(15);
  assert.equal(reads, 2); assert.notEqual(f.get('[data-remote-tailscale-host]').textContent, stableHost); assert.equal(f.posts().length, 0);
});

test('unsupported systems and idle Quick Tunnel do not poll Tailscale discovery', async t => {
  let result = fixed({ supported: false, tailscale: { installed: false, loggedIn: false, ready: false } });
  const f = fixture(t, () => Response.json(result), { discoveryIntervalMs: 5, pollIntervalMs: 5 });
  await until(() => !f.get('[data-remote-unsupported]').hidden); await delay(20); assert.equal(f.calls.length, 1);
  result = baseline({ configuration: { provider: 'quick', rememberApproval: false, autoStart: false }, tailscale: { installed: false, loggedIn: false, ready: false } });
  f.click('refresh'); await until(() => !f.get('#ai-remote-provider').disabled); await delay(20); assert.equal(f.calls.length, 2); assert.equal(f.posts().length, 0);
});

test('the next step guides explicit first-time Funnel permission, registration, approval and the separate actual call', async t => {
  const permissionUrl = 'https://login.tailscale.com/f/funnel?node=test-publicNodeID';
  let result = fixed({ oauth: { pending: [], approvedCount: 0, storage: { saved: false } } });
  const f = fixture(t, () => Response.json(result));
  await until(() => !f.get('#ai-remote-provider').disabled);
  assert.equal(f.get('[data-remote-next-title]').textContent, 'Start the HTTPS connection'); assert.match(f.get('[data-remote-next-note]').textContent, /first-time Funnel permission.*Nothing starts automatically/);
  f.get('[data-remote-guide-target]').click(); assert.equal(f.dom.window.document.activeElement, f.get('#ai-remote-consent')); assert.equal(f.posts().length, 0);
  result = fixed({ ...result, runtime: { state: 'error', lastError: { message: 'Permission required.' } }, tailscale: { ...fixed().tailscale, setupUrl: permissionUrl } });
  f.click('refresh'); await until(() => f.get('[data-remote-next-title]').textContent === 'Allow Funnel for this PC');
  f.get('[data-remote-guide-target]').click(); assert.equal(f.dom.window.document.activeElement, f.get('[data-remote-tailscale-permission]')); assert.equal(f.posts().length, 0);
  result = fixed({ runtime: { ...ready().runtime, url: stableUrl }, oauth: { pending: [], approvedCount: 0, storage: { saved: false } } });
  f.click('refresh'); await until(() => f.get('[data-remote-next-title]').textContent === 'Register this URL in Claude');
  assert.match(f.get('[data-remote-next-note]').textContent, /existing connector.*instead of adding a duplicate/);
  result = { ...result, oauth: { pending: [approval()], approvedCount: 0, storage: { saved: false } } };
  f.click('refresh'); await until(() => f.get('[data-remote-next-title]').textContent === 'Review the pending OAuth request');
  assert.match(f.get('[data-remote-next-note]').textContent, /approve only the request you started/); assert.equal(f.posts().length, 0);
  result = { ...result, oauth: { pending: [], approvedCount: 1, storage: { saved: true } } };
  f.click('refresh'); await until(() => f.get('[data-remote-next-title]').textContent === 'Saved external-service approvals are available');
  assert.match(f.get('[data-remote-next-note]').textContent, /shared across external services.*do not confirm access for Claude.*do not need repeating.*Verify an actual MCP response.*Approval alone is not a successful tool call/); assert.equal(f.posts().length, 0);
});

test('saved encrypted data without an active approval does not claim a Claude connection or successful call', async t => {
  const f = fixture(t, () => Response.json(fixed()));
  await until(() => !f.get('#ai-remote-provider').disabled);
  assert.equal(f.get('[data-remote-next-title]').textContent, 'Resume the saved connection'); assert.match(f.get('[data-remote-next-note]').textContent, /check the saved approval/);
  assert.doesNotMatch(f.get('[data-remote-next-title]').textContent, /approved|connected|complete/i); assert.equal(f.posts().length, 0);
});

test('hiding a pane does not cancel or repeat an explicitly submitted OAuth decision', async t => {
  const decision = deferred(); let approved = false;
  const f = fixture(t, call => call.method === 'POST' ? decision.promise : Response.json(approved ? ready({ oauth: { pending: [], approvedCount: 1 } }) : withApproval()));
  await until(() => f.get('[data-oauth-action="approve"]')); f.get('[data-oauth-action="approve"]').click(); await until(() => f.posts().length === 1);
  f.ui.setVisible(false); assert.equal(f.posts()[0].signal.aborted, false);
  approved = true; decision.resolve(Response.json(ready({ oauth: { pending: [], approvedCount: 1 } })));
  await until(() => f.get('[data-oauth-request]') === null); assert.equal(f.posts().length, 1);
  f.ui.setVisible(true); await until(() => f.calls.filter(call => call.method === 'GET').length === 2);
  assert.equal(f.posts().length, 1); assert.match(f.get('[data-remote-next-note]').textContent, /Approval alone is not a successful tool call/);
});

test('quiet login checks preserve a deliberately checked exposure choice while idle without starting', async t => {
  let tailscale = { installed: true, loggedIn: false, ready: false };
  const f = fixture(t, () => Response.json(fixed({ tailscale })), { discoveryIntervalMs: 5 });
  await until(() => !f.get('#ai-remote-consent').disabled); f.check(true);
  await delay(20); assert.equal(f.get('#ai-remote-consent').checked, true); assert.equal(f.posts().length, 0);
  tailscale = fixed().tailscale; await delay(15); await until(() => f.get('[data-remote-tailscale-host]').textContent === stableHost);
  assert.equal(f.get('#ai-remote-consent').checked, true); assert.equal(f.get('[data-remote-action="start"]').disabled, false); assert.equal(f.posts().length, 0);
});

const imageReady = (changes = {}) => fixed({
  configuration: { ...fixed().configuration, allowImageGeneration: true, imageUrl },
  runtime: { state: 'ready', pid: 7001, url: stableUrl },
  imageGeneration: { enabled: true, profile: 'image-create', toolCount: 11, url: imageUrl },
  oauth: { pending: [], approvedCount: 1, imageApprovedCount: 0, storage: { saved: true, storage: 'windows-dpapi' } },
  ...changes,
});

test('an older image-only server retains approval and settings without enabling creative access', async t => {
  const f = fixture(t, () => Response.json(fixed()));
  await until(() => !f.get('[data-remote-action="refresh"]').disabled);
  assert.equal(f.get('#ai-remote-capability-app-use').disabled, true); assert.equal(f.get('#ai-remote-capability-app-use').checked, false);
  assert.equal(f.get('[data-remote-image-connection]').hidden, true); assert.equal(f.get('#ai-remote-remember-approval').checked, true);
  assert.equal(f.get('[data-remote-dirty]').textContent, ''); assert.equal(f.posts().length, 0);
});
test('ready image connection keeps the read URL and asks for a separate grant despite existing read approval', async t => {
  const f = fixture(t, () => Response.json(imageReady()));
  await until(() => !f.get('[data-remote-action="copy-image-url"]').disabled);
  assert.equal(f.get('[data-remote-url]').textContent, stableUrl);
  assert.equal(f.get('[data-remote-image-url]').textContent, imageUrl);
  assert.equal(f.get('#ai-remote-capability-app-use').disabled, true);
  assert.match(f.get('[data-remote-next-title]').textContent, /separate image connection/);
  assert.match(f.get('[data-remote-image-approval]').textContent, /needs a separate OAuth/);
  f.click('copy-image-url'); await until(() => f.copied.length === 1);
  assert.equal(f.copied[0], imageUrl); assert.equal(f.posts().length, 0);
});

test('image approval shows exact broader permission and sends only its explicitly chosen request id', async t => {
  const item = approval({ resource: imageUrl, scope: 'awiw:planning:read awiw:image:create offline_access' });
  const f = fixture(t, call => Response.json(imageReady({ oauth: { pending: call.method === 'POST' ? [] : [item], approvedCount: call.method === 'POST' ? 2 : 1, imageApprovedCount: call.method === 'POST' ? 1 : 0 } })));
  await until(() => Boolean(f.get('[data-oauth-action="approve"]')));
  assert.match(f.get('[data-oauth-permission]').textContent, /11 tools.*one-image creation and saving/);
  assert.match(f.get('[data-oauth-action="approve"]').textContent, /Approve image creation and saving/);
  assert.equal(f.posts().length, 0);
  f.get('[data-oauth-action="approve"]').click();
  await until(() => !f.get('[data-remote-feedback]').hidden);
  assert.deepEqual(f.posts().map(c => [c.url, c.body]), [['/api/ai-connections/remote/oauth/approve', { id: item.id }]]);
  assert.match(f.get('[data-remote-feedback]').textContent, /Image creation and saving approved/);
  assert.match(f.get('[data-remote-image-approval]').textContent, /Each service needs its own OAuth approval.*Verify access and actual calls/);
});

for (const changes of [
  { configuration: { ...fixed().configuration, allowImageGeneration: false, imageUrl }, imageGeneration: { enabled: false, profile: 'image-create', toolCount: 11, url: imageUrl } },
  { pendingResource: stableUrl }, { pendingResource: 'https://other-pc.tail123.ts.net/mcp-image' },
]) test('image approval rejects disabled or mismatched image audience ' + JSON.stringify(changes), async t => {
  const { pendingResource = imageUrl, ...statusChanges } = changes;
  const f = fixture(t, () => Response.json(imageReady({ ...statusChanges, oauth: { pending: [approval({ resource: pendingResource, scope: 'awiw:planning:read awiw:image:create' })], approvedCount: 1, imageApprovedCount: 0 } })));
  await until(() => !f.get('[data-remote-error]').hidden);
  assert.equal(f.get('[data-oauth-action="approve"]'), null); assert.equal(f.posts().length, 0);
});
