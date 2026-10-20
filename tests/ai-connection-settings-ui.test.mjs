import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick, setTimeout as delay } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createAiConnectionSettings } from '../src/ai-connection-settings.js';
import { createUtilities } from '../src/utilities.js';
import { setLocale } from '../src/i18n.js';
import { capabilityCatalog, partnerToolCount } from '../mcp/permission-catalog.mjs';
const availablePermissions = capabilityCatalog;

const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const baseline = (openai = {}) => ({
  local: { transport: 'stdio', profile: 'planning-readonly', toolCount: 7, baseUrl: 'http://127.0.0.1:4173', nodeExecutable: 'C:/Node/node.exe', entryPoint: 'C:/AWIW/mcp/planning-stdio.mjs', config: { mcpServers: { 'awiw-local': { command: 'C:/Node/node.exe', args: ['C:/AWIW/mcp/planning-stdio.mjs'], cwd: 'C:/AWIW' } } }, codexToml: '[mcp_servers.awiw-local]\ncommand = "C:/Node/node.exe"' },
  openai: { supported: true, capabilities: { credentialStorageUpdate: true, startupUpdate: true }, client: { installed: true, version: '1.0-test', downloadBytes: 27 * 1024 * 1024, installing: false, progress: null }, configuration: { tunnelId: 'tunnel_saved', autoStart: false, credential: { configured: true, storage: 'session' } }, runtime: { state: 'stopped', pid: null, health: false, ready: false, lastError: null, lastExit: null, checkedAt: null }, ...openai },
});

test('one ChatGPT creative option preserves legacy permissions until explicitly selected and uses server tool totals', async t => {
  let selected = ['image-create'];
  const make = () => baseline({ capabilities: { credentialStorageUpdate: true, startupUpdate: true, imageGenerationUpdate: true, toolPermissionsUpdate: true },
    configuration: { tunnelId: 'tunnel_saved', allowImageGeneration: true, autoStart: true, credential: { configured: true, storage: 'windows-dpapi' } },
    toolPermissions: { configured: true, selected, available: availablePermissions().map(item => item.id === 'app-use' ? { ...item, toolCount: 30 } : item), profile: 'partner', toolCount: selected.includes('app-use') ? 37 : partnerToolCount(selected) } });
  const f = fixture(t, call => {
    if (call.method === 'POST') { assert.equal(call.url, '/api/ai-connections/openai/tool-permissions'); assert.deepEqual(call.body, { capabilities: ['app-use'] }); selected = call.body.capabilities; }
    return Response.json(make());
  });
  await until(() => !f.get('#ai-capability-app-use').disabled);
  const option = f.get('#ai-capability-app-use');
  assert.equal(option.checked, false); assert.equal(f.root.querySelectorAll('[data-ai-capability]').length, 1);
  assert.equal(f.get('#ai-capability-assets-read'), null); assert.equal(f.get('#ai-image-generation'), null);
  assert.match(f.get('[data-ai-image-status]').textContent, /Saved: 11 tools.*Legacy permissions kept/);
  assert.equal(f.posts().length, 0);
  option.checked = true; option.focus(); option.dispatchEvent(new f.dom.window.Event('change', { bubbles: true }));
  f.click('refresh'); await until(() => f.calls.length === 2 && !f.get('[data-ai-action="refresh"]').disabled);
  assert.equal(f.get('#ai-capability-app-use'), option); assert.equal(option.checked, true); assert.equal(f.posts().length, 0);
  f.click('save'); await until(() => f.posts().length === 1 && f.get('[data-ai-dirty]').textContent === '');
  assert.match(f.get('[data-ai-image-status]').textContent, /Saved: 37 tools.*Use all AWIW features/);
  assert.equal(f.get('#ai-runtime-key').value, ''); assert.equal(f.get('#ai-auto-start').checked, true); assert.equal(f.get('#ai-tunnel-id').value, 'tunnel_saved');
});
test('unchecking an unsaved creative upgrade restores the original legacy choice without mutation', async t => {
  const f = fixture(t, () => Response.json(baseline({ capabilities: { toolPermissionsUpdate: true }, toolPermissions: { configured: true, selected: ['image-create'], available: availablePermissions(), profile: 'partner', toolCount: 11 } })));
  await until(() => !f.get('#ai-capability-app-use').disabled);
  const option = f.get('#ai-capability-app-use');
  for (const checked of [true, false]) { option.checked = checked; option.dispatchEvent(new f.dom.window.Event('change', { bubbles: true })); }
  assert.equal(f.get('[data-ai-dirty]').textContent, ''); assert.equal(f.posts().length, 0); assert.equal(f.get('[data-ai-action="save"]').disabled, true);
});
test('an existing creative permission can be disabled independently of the connection key and autostart', async t => {
  let selected = ['app-use'];
  const f = fixture(t, call => { if (call.method === 'POST') { assert.deepEqual(call.body, { capabilities: [] }); selected = []; }
    return Response.json(baseline({ capabilities: { credentialStorageUpdate: true, startupUpdate: true, toolPermissionsUpdate: true },
      configuration: { tunnelId: 'tunnel_saved', allowImageGeneration: selected.length > 0, autoStart: true, credential: { configured: true, storage: 'windows-dpapi' } },
      toolPermissions: { configured: true, selected, available: availablePermissions(), profile: 'partner', toolCount: partnerToolCount(selected) } })); });
  await until(() => !f.get('#ai-capability-app-use').disabled);
  const option = f.get('#ai-capability-app-use'); assert.equal(option.checked, true);
  option.checked = false; option.dispatchEvent(new f.dom.window.Event('change', { bubbles: true })); f.click('save');
  await until(() => f.posts().length === 1 && f.get('[data-ai-dirty]').textContent === '');
  assert.equal(f.get('#ai-auto-start').checked, true); assert.equal(f.get('#ai-runtime-key').value, '');
});
test('creative permission cannot expand a running tunnel', async t => {
  const f = fixture(t, () => Response.json(baseline({ capabilities: { toolPermissionsUpdate: true },
    toolPermissions: { configured: true, selected: ['image-create'], available: availablePermissions(), profile: 'partner', toolCount: 11 },
    runtime: { state: 'ready', ready: true, pid: 9001 } })));
  await until(() => f.get('[data-ai-tunnel-status]').textContent === 'Tunnel ready');
  assert.equal(f.get('#ai-capability-app-use').disabled, true);
  const option = f.get('#ai-capability-app-use'); option.checked = true; option.dispatchEvent(new f.dom.window.Event('change', { bubbles: true }));
  f.click('save'); await tick(); assert.equal(f.posts().length, 0);
});
test('an older server keeps its existing image access and cannot enable creative scope from the updated UI', async t => {
  const f = fixture(t, () => Response.json(baseline({ capabilities: { imageGenerationUpdate: true },
    configuration: { tunnelId: 'tunnel_saved', allowImageGeneration: true, autoStart: false, credential: { configured: true, storage: 'session' } } })));
  await until(() => !f.get('#ai-runtime-key').disabled);
  assert.equal(f.get('#ai-capability-app-use').disabled, true); assert.equal(f.get('#ai-capability-app-use').checked, false);
  assert.match(f.get('[data-ai-image-help]').textContent, /Restart AWIW/); assert.match(f.get('[data-ai-image-status]').textContent, /image generation and saving/);
  assert.equal(f.posts().length, 0);
});
async function until(predicate) { for (let attempt = 0; attempt < 200 && !predicate(); attempt++) await tick(); assert.ok(predicate(), 'Expected UI state should arrive'); }
function fixture(t, handler = () => Response.json(baseline()), options = {}) {
  const dom = new JSDOM('<!doctype html><html><body class="settings-page"><main></main></body></html>', { url: 'http://127.0.0.1:4173/#settings/ai-connections', pretendToBeVisual: true });
  const keys = ['window', 'document', 'CustomEvent', 'navigator', 'localStorage', 'fetch'], original = new Map(keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const key of keys.filter(key => key !== 'fetch')) Object.defineProperty(globalThis, key, { configurable: true, value: key === 'window' ? dom.window : dom.window[key] });
  setLocale(options.locale || 'en');
  const calls = [], notifications = [], root = dom.window.document.querySelector('main');
  globalThis.fetch = async (url, options = {}) => { const call = { url: String(url), method: options.method || 'GET', body: options.body ? JSON.parse(options.body) : undefined, headers: options.headers, signal: options.signal }; calls.push(call); return handler(call); };
  const ui = options.integrated ? createUtilities({ escapeHtml: esc, toast: (...args) => notifications.push(args) }) : createAiConnectionSettings({ escapeHtml: esc, pollIntervalMs: options.pollIntervalMs || 100000, toast: (...args) => notifications.push(args) });
  const mount = () => { root.innerHTML = options.integrated ? ui.render('settings', 'ai-connections') : ui.render(); return options.integrated ? ui.mount(root, 'settings', 'ai-connections') : ui.mount(root); };
  const get = selector => root.querySelector(selector);
  const click = action => { const button = get(`[data-ai-action="${action}"]`); assert.ok(button, action); button.click(); };
  const input = (id, value) => { const element = get('#' + id); element.value = value; element.dispatchEvent(new dom.window.Event('input', { bubbles: true })); return element; };
  const selectApp = value => { const element = get('#ai-config-format'); element.value = value; element.dispatchEvent(new dom.window.Event('change', { bubbles: true })); };
  const check = value => { const element = get('#ai-remember-key'); element.checked = value; element.dispatchEvent(new dom.window.Event('change', { bubbles: true })); };
  const startup = value => { const element = get('#ai-auto-start'); element.checked = value; element.dispatchEvent(new dom.window.Event('change', { bubbles: true })); };
  t.after(() => { ui.unmount(); setLocale('en'); dom.window.close(); for (const [key, value] of original) if (value) Object.defineProperty(globalThis, key, value); else delete globalThis[key]; });
  mount();
  return { dom, root, ui, calls, notifications, get, click, input, check, startup, selectApp, mount, posts: () => calls.filter(call => call.method === 'POST') };
}

test('the Settings route defaults to ChatGPT web, separates local MCP and web providers, and never starts automatically', async t => {
  const f = fixture(t, undefined, { integrated: true, locale: 'ko' });
  await until(() => !f.get('#ai-tunnel-id').disabled);
  assert.match(f.root.textContent, /데스크톱 MCP 앱/);
  assert.match(f.root.textContent, /Claude와 Grok.*OAuth/);
  assert.match(f.root.textContent, /플러그인 설치 여부를 확인할 수 없습니다/);
  assert.equal(f.get('#ai-tunnel-id').value, 'tunnel_saved');
  assert.equal(f.get('#ai-runtime-key').type, 'password');
  assert.equal(f.get('#ai-runtime-key').value, '');
  assert.equal(f.get('#ai-remember-key').checked, false);
  assert.deepEqual(f.calls.map(call => [call.url, call.method]), [['/api/ai-connections', 'GET']]);
  assert.equal(f.get('[data-ai-action="start"]').disabled, false);
  assert.equal(f.get('[data-ai-action="stop"]').disabled, true);
});

test('switching web providers preserves OpenAI controls, drafts, storage choice and scroll without automatic mutations', async t => {
  const remote = { supported: true, client: { installed: true, version: '1-test', installing: false }, runtime: { state: 'stopped', pid: null, url: null }, profile: 'planning-readonly', toolCount: 7, authentication: 'oauth', oauth: { pending: [], approvedCount: 0 }, credential: { available: false } };
  const f = fixture(t, call => Response.json(call.url === '/api/ai-connections/remote' ? remote : baseline()));
  await until(() => !f.get('#ai-runtime-key').disabled);
  const tunnel = f.input('ai-tunnel-id', 'tunnel_unsaved'), key = f.input('ai-runtime-key', 'fake-private-draft'); f.check(true);
  const openai = f.get('[data-ai-web-provider="openai"]'), remotePanel = f.get('[data-ai-web-provider="remote"]');
  const scroll = openai.querySelector('.settings-region-body'); scroll.scrollTop = 180;
  const provider = f.get('#ai-web-provider'); assert.equal(provider.value, 'openai');
  assert.equal(f.calls.filter(call => call.url.startsWith('/api/ai-connections/remote')).length, 0);
  provider.value = 'remote'; provider.dispatchEvent(new f.dom.window.Event('change', { bubbles: true }));
  await until(() => f.get('[data-remote-status]')?.textContent === 'Stopped');
  const consent = f.get('#ai-remote-consent'); consent.checked = true; consent.dispatchEvent(new f.dom.window.Event('change', { bubbles: true }));
  assert.equal(openai.hidden, true); assert.equal(remotePanel.hidden, false);
  provider.value = 'openai'; provider.dispatchEvent(new f.dom.window.Event('change', { bubbles: true }));
  assert.equal(openai.hidden, false); assert.equal(remotePanel.hidden, true);
  assert.equal(f.get('#ai-tunnel-id'), tunnel); assert.equal(tunnel.value, 'tunnel_unsaved');
  assert.equal(f.get('#ai-runtime-key'), key); assert.equal(key.value, 'fake-private-draft');
  assert.equal(f.get('#ai-remember-key').checked, true); assert.equal(scroll.scrollTop, 180);
  f.dom.window.dispatchEvent(new f.dom.window.Event('focus'));
  assert.equal(f.calls.filter(call => call.url === '/api/ai-connections/remote').length, 1, 'Hidden Claude setup does not poll when focus returns');
  provider.value = 'remote'; provider.dispatchEvent(new f.dom.window.Event('change', { bubbles: true }));
  await until(() => f.calls.filter(call => call.url === '/api/ai-connections/remote').length === 2);
  assert.equal(f.get('#ai-remote-consent'), consent); assert.equal(consent.checked, true);
  assert.equal(f.calls.filter(call => call.url === '/api/ai-connections/remote').length, 2);
  assert.equal(f.posts().length, 0);
});

test('Grok and Claude reuse one remote panel without remounting controls, losing drafts or creating another owner', async t => {
  const remote = { supported: true, client: { installed: true, installing: false }, runtime: { state: 'stopped', pid: null, url: null },
    configuration: { provider: 'quick', rememberApproval: false, autoStart: false },
    profile: 'planning-readonly', toolCount: 7, authentication: 'oauth', oauth: { pending: [], approvedCount: 0 } };
  const f = fixture(t, call => Response.json(call.url === '/api/ai-connections/remote' ? remote : baseline()));
  await until(() => !f.get('#ai-runtime-key').disabled);
  const key = f.input('ai-runtime-key', 'fake-private-draft'), tunnel = f.input('ai-tunnel-id', 'tunnel_unsaved');
  const provider = f.get('#ai-web-provider');
  assert.deepEqual([...provider.options].map(option => option.value), ['openai', 'remote', 'grok']);
  const select = value => { provider.value = value; provider.dispatchEvent(new f.dom.window.Event('change', { bubbles: true })); };
  select('remote'); await until(() => !f.get('#ai-remote-provider').disabled);
  const panel = f.get('[data-ai-web-provider="remote"]'), address = f.get('#ai-remote-provider');
  address.value = 'tailscale'; address.dispatchEvent(new f.dom.window.Event('change', { bubbles: true }));
  const remember = f.get('#ai-remote-remember-approval'); remember.checked = true; remember.dispatchEvent(new f.dom.window.Event('change', { bubbles: true }));
  const scroll = panel.querySelector('.settings-region-body'); scroll.scrollTop = 230;
  address.focus();
  const reads = f.calls.length;
  select('grok');
  assert.equal(f.get('[data-remote-service-title]').textContent, 'Grok web');
  assert.equal(f.get('[data-remote-service-connectors]').href, 'https://grok.com/connectors');
  assert.equal(f.get('[data-ai-web-provider="remote"]'), panel); assert.equal(f.get('#ai-remote-provider'), address);
  assert.equal(address.value, 'tailscale'); assert.equal(remember.checked, true); assert.equal(scroll.scrollTop, 230);
  assert.equal(f.dom.window.document.activeElement, address); assert.equal(f.calls.length, reads);
  select('remote');
  assert.equal(f.get('[data-remote-service-title]').textContent, 'Claude web');
  assert.equal(f.get('[data-remote-service-connectors]').href, 'https://claude.ai/customize/connectors');
  assert.match(f.root.querySelector('.ai-remote-registration-steps').textContent, /Automatically register \(DCR\)/);
  select('openai'); select('grok'); await until(() => f.calls.length === reads + 1);
  assert.equal(f.get('#ai-runtime-key'), key); assert.equal(key.value, 'fake-private-draft');
  assert.equal(f.get('#ai-tunnel-id'), tunnel); assert.equal(tunnel.value, 'tunnel_unsaved');
  assert.equal(f.get('#ai-remote-provider'), address); assert.equal(address.value, 'tailscale'); assert.equal(remember.checked, true);
  assert.equal(f.root.querySelectorAll('[data-remote-status]').length, 1);
  assert.equal(f.posts().length, 0);
});

test('each desktop app shows its registration location, matching configuration, official guide and connection check', async t => {
  const f = fixture(t);
  await until(() => !f.get('[data-ai-action="copy"]').disabled);
  const copied = [];
  Object.defineProperty(f.dom.window.navigator, 'clipboard', { configurable: true, value: { writeText: async value => { copied.push(value); } } });
  assert.deepEqual([...f.get('#ai-config-format').options].map(option => [option.value, option.textContent]), [
    ['json', 'Claude Desktop'], ['toml', 'Codex'], ['gemini', 'Gemini CLI'], ['generic', 'Other local MCP app (JSON)'],
  ]);
  const cases = [
    { app: 'json', label: 'Claude Desktop · JSON', register: /Settings → Developer → Edit Config/, location: /%APPDATA%\\Claude\\claude_desktop_config\.json.*~\/Library\/Application Support\/Claude\/claude_desktop_config\.json/, confirm: /fully quit and restart Claude Desktop.*awiw-local/, url: 'https://modelcontextprotocol.io/docs/2026-07-28/develop/connect-local-servers' },
    { app: 'toml', label: 'Codex · TOML', register: /Settings → MCP servers → Add server.*command and args.*or.*config\.toml/, location: /~\/\.codex\/config\.toml/, confirm: /Restart for awiw-local.*\/mcp/, url: 'https://learn.chatgpt.com/docs/extend/mcp' },
    { app: 'gemini', label: 'Gemini CLI · JSON', register: /mcpServers.*settings\.json/, location: /~\/\.gemini\/settings\.json.*Project: \.gemini\/settings\.json/, confirm: /restart Gemini CLI.*\/mcp.*awiw-local/, url: 'https://geminicli.com/docs/tools/mcp-server/' },
    { app: 'generic', label: 'Common MCP · JSON', register: /local stdio/, location: /depend on the app/, confirm: /restart or reconnect.*awiw-local/, url: 'https://modelcontextprotocol.io/docs/2026-07-28/develop/connect-local-servers' },
  ];
  for (const item of cases) {
    f.selectApp(item.app);
    assert.equal(f.get('[data-ai-local-config-label]').textContent, item.label);
    assert.match(f.get('[data-ai-local-register]').textContent, item.register);
    assert.match(f.get('[data-ai-local-location]').textContent, item.location);
    assert.match(f.get('[data-ai-local-confirm]').textContent, item.confirm);
    assert.equal(f.get('[data-ai-local-guide]').href, item.url);
    const configuration = f.get('#ai-local-config').value;
    if (item.app === 'toml') assert.equal(configuration, baseline().local.codexToml);
    else {
      const expected = structuredClone(baseline().local.config);
      if (item.app === 'json') delete expected.mcpServers['awiw-local'].cwd;
      assert.deepEqual(JSON.parse(configuration), expected);
    }
    f.click('copy');
    await until(() => f.get('[data-ai-copy-status]').textContent === 'Configuration copied.');
    assert.equal(copied.at(-1), configuration);
    assert.doesNotMatch(f.get('[data-ai-copy-status]').textContent, /installed|connected|registered/i);
  }
  assert.equal(copied.length, cases.length);
  assert.equal(f.posts().length, 0);
});

test('desktop configuration uses the API installation, Node, arguments, working directory and port for every app', async t => {
  const result = baseline();
  const server = { command: 'D:/Tooling/Node/node.exe', args: ['D:/Creative Apps/AWIW/mcp/planning-stdio.mjs', '--base-url', 'http://127.0.0.1:5319'], cwd: 'D:/Creative Apps/AWIW' };
  result.local = { ...result.local, baseUrl: 'http://127.0.0.1:5319', nodeExecutable: server.command, entryPoint: server.args[0], config: { mcpServers: { 'awiw-local': server } }, codexToml: '[mcp_servers.awiw-local]\ncommand = "D:/Tooling/Node/node.exe"\nargs = ["D:/Creative Apps/AWIW/mcp/planning-stdio.mjs", "--base-url", "http://127.0.0.1:5319"]\ncwd = "D:/Creative Apps/AWIW"\nenabled = true\n' };
  const f = fixture(t, () => Response.json(result));
  await until(() => !f.get('[data-ai-action="copy"]').disabled);
  const copied = [];
  Object.defineProperty(f.dom.window.navigator, 'clipboard', { configurable: true, value: { writeText: async value => { copied.push(value); } } });
  for (const app of ['json', 'toml', 'gemini', 'generic']) {
    f.selectApp(app);
    const output = f.get('#ai-local-config').value;
    assert.doesNotMatch(output, /C:\/AWIW|C:\/Node|4173/);
    if (app === 'toml') assert.equal(output, result.local.codexToml);
    else {
      const { cwd, ...claude } = server;
      assert.deepEqual(JSON.parse(output).mcpServers['awiw-local'], app === 'json' ? claude : server);
    }
    f.click('copy'); await until(() => f.get('[data-ai-copy-status]').textContent === 'Configuration copied.');
    assert.equal(copied.at(-1), output);
  }
  assert.deepEqual(result.local.config.mcpServers['awiw-local'], server);
  assert.equal(f.posts().length, 0);
});

test('desktop full app selection changes only generated copy text, defaults to planning and preserves web configuration', async t => {
  const result = baseline(), appArgs = ['C:/AWIW/mcp/stdio.mjs', '--url', result.local.baseUrl, '--profile', 'partner', '--capabilities', 'app-use'];
  result.local.app = { ...result.local, profile: 'partner', toolCount: partnerToolCount(['app-use']),
    config: { mcpServers: { 'awiw-local': { command: result.local.nodeExecutable, args: appArgs, cwd: 'C:/AWIW' } } },
    codexToml: '[mcp_servers.awiw-local]\nargs = ' + JSON.stringify(appArgs) };
  const original = structuredClone(result), f = fixture(t, () => Response.json(result));
  await until(() => !f.get('[data-ai-action="copy"]').disabled);
  const option = f.get('#ai-local-full-app');
  assert.equal(option.checked, false); assert.equal(option.disabled, false);
  assert.match(f.get('[data-ai-local-status]').textContent, /^7 read-only tools$/);
  assert.doesNotMatch(f.get('#ai-local-config').value, /app-use/);
  f.input('ai-runtime-key', 'unsaved-test-key');
  option.checked = true; option.dispatchEvent(new f.dom.window.Event('change', { bubbles: true }));
  assert.match(f.get('[data-ai-local-status]').textContent, /^All app features/);
  assert.match(f.get('#ai-local-profile').textContent, /wait for your confirmation/);
  for (const format of ['json', 'toml', 'gemini', 'generic']) {
    f.selectApp(format);
    assert.match(f.get('#ai-local-config').value, /app-use/);
    if (format === 'toml') assert.equal(f.get('#ai-local-config').value, result.local.app.codexToml);
    else assert.deepEqual(JSON.parse(f.get('#ai-local-config').value).mcpServers['awiw-local'].args, appArgs);
  }
  f.click('refresh'); await until(() => f.calls.length === 2 && !f.get('[data-ai-action="refresh"]').disabled);
  assert.equal(option.checked, true); assert.equal(f.get('#ai-runtime-key').value, 'unsaved-test-key');
  option.checked = false; option.dispatchEvent(new f.dom.window.Event('change', { bubbles: true }));
  assert.doesNotMatch(f.get('#ai-local-config').value, /app-use/);
  assert.match(f.get('[data-ai-local-status]').textContent, /^7 read-only tools$/);
  assert.equal(f.posts().length, 0); assert.deepEqual(result, original);
});

test('changing desktop apps keeps tunnel drafts and controls unchanged and explains manual registration in Korean', async t => {
  const f = fixture(t, undefined, { locale: 'ko' });
  await until(() => !f.get('#ai-runtime-key').disabled);
  const tunnel = f.input('ai-tunnel-id', 'tunnel_unsaved'), key = f.input('ai-runtime-key', 'private-test-draft');
  f.check(true);
  const disabled = Object.fromEntries(['save', 'start', 'stop', 'install', 'check', 'remove-key'].map(action => [action, f.get(`[data-ai-action="${action}"]`).disabled]));
  for (const app of ['toml', 'gemini', 'generic', 'json']) f.selectApp(app);
  assert.equal(f.get('#ai-tunnel-id'), tunnel); assert.equal(tunnel.value, 'tunnel_unsaved');
  assert.equal(f.get('#ai-runtime-key'), key); assert.equal(key.value, 'private-test-draft');
  assert.equal(f.get('#ai-remember-key').checked, true);
  for (const [action, value] of Object.entries(disabled)) assert.equal(f.get(`[data-ai-action="${action}"]`).disabled, value, action);
  assert.match(f.root.textContent, /현재 AWIW 설치 위치·실행 Node·실제 사용 포트로 자동 생성한 설정이며 예제가 아닙니다/);
  assert.match(f.root.textContent, /AWIW를 옮기거나 포트를 바꾸면 새 설정을 다시 등록/);
  assert.match(f.root.textContent, /앱에 자동 등록하지 않습니다/);
  assert.match(f.root.textContent, /기존 설정을 덮어쓰지 말고 awiw-local 항목만/);
  await f.ui.refresh();
  assert.equal(tunnel.value, 'tunnel_unsaved'); assert.equal(key.value, 'private-test-draft');
  assert.equal(f.get('#ai-remember-key').checked, true); assert.equal(f.get('#ai-config-format').value, 'json');
  assert.equal(f.posts().length, 0);
  assert.deepEqual(f.calls.map(call => call.url), ['/api/ai-connections', '/api/ai-connections']);
});

test('a failed initial read does not imply a configured connection and retry establishes status before writes', async t => {
  let reads = 0;
  const f = fixture(t, () => ++reads === 1 ? Response.json({ error: { message: 'Credential store unavailable' } }, { status: 503 }) : Response.json(baseline()));
  await until(() => f.root.textContent.includes('Credential store unavailable'));
  for (const action of ['save', 'start', 'stop', 'install', 'check', 'remove-key']) assert.equal(f.get(`[data-ai-action="${action}"]`).disabled, true, action);
  assert.doesNotMatch(f.root.textContent, /Tunnel ready/);
  f.click('start'); assert.equal(f.posts().length, 0);
  f.click('refresh'); await until(() => !f.get('[data-ai-action="start"]').disabled);
  assert.equal(f.get('[data-ai-error]').hidden, true);
  assert.equal(f.posts().length, 0);
});

test('saving a new runtime key defaults to session-only, never renders or persists the secret, and does not start a tunnel', async t => {
  const save = deferred();
  const f = fixture(t, call => call.method === 'GET' ? Response.json(baseline()) : save.promise);
  await until(() => !f.get('#ai-runtime-key').disabled);
  f.input('ai-tunnel-id', 'tunnel_new');
  f.input('ai-runtime-key', 'test-runtime-key-only');
  assert.doesNotMatch(f.root.innerHTML, /test-runtime-key-only/);
  assert.equal(f.dom.window.localStorage.getItem('test-runtime-key-only'), null);
  f.click('save'); await until(() => f.posts().length === 1);
  assert.deepEqual(f.posts()[0].body, { tunnelId: 'tunnel_new', apiKey: 'test-runtime-key-only', rememberKey: false });
  assert.equal(f.posts()[0].headers['X-AWIW-Request'], '1');
  assert.equal(f.get('#ai-runtime-key').value, 'test-runtime-key-only');
  save.resolve(Response.json(baseline({ configuration: { tunnelId: 'tunnel_new', credential: { configured: true, storage: 'session' } } })));
  await until(() => f.get('#ai-runtime-key').value === '');
  assert.equal(f.get('#ai-tunnel-id').value, 'tunnel_new');
  assert.match(f.root.textContent, /Available until AWIW exits/);
  assert.deepEqual(f.posts().map(call => call.url), ['/api/ai-connections/openai/config']);
});

test('Windows key retention is explicit, and tunnel ID-only edits leave the stored key unchanged', async t => {
  const f = fixture(t, call => Response.json(call.method === 'GET' ? baseline() : baseline({ configuration: { tunnelId: call.body.tunnelId, credential: { configured: true, storage: 'windows-dpapi' } } })));
  await until(() => !f.get('#ai-runtime-key').disabled);
  f.input('ai-runtime-key', 'test-dpapi-key'); f.check(true); f.click('save');
  await until(() => f.get('#ai-runtime-key').value === '');
  assert.deepEqual(f.posts()[0].body, { tunnelId: 'tunnel_saved', apiKey: 'test-dpapi-key', rememberKey: true });
  assert.match(f.root.textContent, /Saved on this PC/);
  f.input('ai-tunnel-id', 'tunnel_other'); f.click('save'); await until(() => f.posts().length === 2 && f.get('[data-ai-action="refresh"]').disabled === false);
  assert.deepEqual(f.posts()[1].body, { tunnelId: 'tunnel_other' });
});

test('an active tunnel keeps ID and key replacement locked but storage changes save explicitly without resending the key or stopping', async t => {
  const runtime = { state: 'ready', pid: 9001, ready: true, health: true };
  let storage = 'session';
  const f = fixture(t, call => {
    if (call.method === 'POST') { assert.equal(call.url, '/api/ai-connections/openai/credential/storage'); storage = call.body.rememberKey ? 'windows-dpapi' : 'session'; }
    return Response.json(baseline({ runtime, configuration: { tunnelId: 'tunnel_saved', credential: { configured: true, storage } } }));
  });
  await until(() => !f.get('#ai-remember-key').disabled);
  const checkbox = f.get('#ai-remember-key'), key = f.get('#ai-runtime-key');
  assert.equal(f.get('#ai-tunnel-id').disabled, true); assert.equal(key.disabled, true);
  f.check(true); assert.equal(f.posts().length, 0, 'A checkbox change never persists the key automatically');
  assert.equal(f.get('[data-ai-action="save"]').disabled, false);
  assert.equal(f.get('[data-ai-action="check"]').disabled, true, 'Unsaved storage changes are part of the draft');
  await f.ui.refresh();
  assert.equal(f.get('#ai-remember-key'), checkbox); assert.equal(checkbox.checked, true, 'A status refresh preserves the draft');
  f.click('save'); await until(() => f.get('[data-ai-dirty]').textContent === '' && f.posts().length === 1);
  assert.deepEqual(f.posts()[0].body, { rememberKey: true });
  assert.equal(f.get('#ai-runtime-key'), key); assert.equal(key.value, '');
  assert.equal(checkbox.checked, true); assert.match(f.get('[data-ai-key-state]').textContent, /Saved on this PC/);
  assert.equal(f.get('[data-ai-process]').textContent, 'Running · PID 9001');
  assert.equal(f.get('[data-ai-tunnel-status]').textContent, 'Tunnel ready');
  assert.equal(f.get('[data-ai-action="save"]').disabled, true);
  assert.equal(f.posts().some(call => Object.hasOwn(call.body, 'apiKey') || call.url.endsWith('/stop')), false);
});

test('a failed storage change keeps its checkbox draft and can be retried without entering the key', async t => {
  let writes = 0;
  const stored = storage => baseline({ configuration: { tunnelId: 'tunnel_saved', credential: { configured: true, storage } } });
  const f = fixture(t, call => call.method === 'GET' ? Response.json(stored('windows-dpapi')) : ++writes === 1 ? Response.json({ error: { message: 'Windows credential protection unavailable' } }, { status: 503 }) : Response.json(stored('session')));
  await until(() => !f.get('#ai-remember-key').disabled && f.get('#ai-remember-key').checked);
  f.check(false); assert.equal(f.get('[data-ai-action="start"]').disabled, true);
  f.click('save'); await until(() => f.get('[data-ai-error]').textContent.includes('Windows credential protection unavailable') && !f.get('[data-ai-action="save"]').disabled);
  assert.equal(f.get('#ai-remember-key').checked, false);
  assert.match(f.get('[data-ai-dirty]').textContent, /Unsaved changes/);
  f.click('save'); await until(() => f.get('[data-ai-dirty]').textContent === '' && writes === 2);
  assert.deepEqual(f.posts().map(call => [call.url, call.body]), [
    ['/api/ai-connections/openai/credential/storage', { rememberKey: false }],
    ['/api/ai-connections/openai/credential/storage', { rememberKey: false }],
  ]);
  assert.equal(f.get('#ai-runtime-key').value, '');
  assert.match(f.get('[data-ai-key-state]').textContent, /Available until AWIW exits/);
});

test('combined ID and storage edits retain a failed storage draft after the ID commits and retry only the storage change', async t => {
  let tunnelId = 'tunnel_saved', storageWrites = 0;
  const current = () => baseline({ configuration: { tunnelId, credential: { configured: true, storage: storageWrites > 1 ? 'windows-dpapi' : 'session' } } });
  const f = fixture(t, call => {
    if (call.url.endsWith('/config')) { tunnelId = call.body.tunnelId; return Response.json(current()); }
    if (call.url.endsWith('/credential/storage') && ++storageWrites === 1) return Response.json({ error: { message: 'Storage change failed after ID save' } }, { status: 503 });
    return Response.json(current());
  });
  await until(() => !f.get('#ai-tunnel-id').disabled);
  f.input('ai-tunnel-id', 'tunnel_new'); f.check(true); f.click('save');
  await until(() => f.get('[data-ai-error]').textContent.includes('Storage change failed after ID save') && !f.get('[data-ai-action="save"]').disabled);
  assert.equal(f.get('#ai-tunnel-id').value, 'tunnel_new'); assert.equal(f.get('#ai-remember-key').checked, true);
  f.click('save'); await until(() => f.get('[data-ai-dirty]').textContent === '' && storageWrites === 2);
  assert.deepEqual(f.posts().map(call => [call.url, call.body]), [
    ['/api/ai-connections/openai/config', { tunnelId: 'tunnel_new' }],
    ['/api/ai-connections/openai/credential/storage', { rememberKey: true }],
    ['/api/ai-connections/openai/credential/storage', { rememberKey: true }],
  ]);
});

test('an older server without storage capability keeps the existing restrictions and never calls the unsupported endpoint', async t => {
  const runtime = { state: 'ready', pid: 9001, ready: true, health: true };
  const f = fixture(t, () => Response.json(baseline({ capabilities: undefined, runtime })));
  await until(() => f.get('[data-ai-tunnel-status]').textContent === 'Tunnel ready');
  assert.equal(f.get('#ai-remember-key').disabled, true);
  assert.equal(f.get('[data-ai-action="save"]').disabled, true);
  assert.match(f.get('[data-ai-storage-help]').textContent, /Restart AWIW after the update/);
  assert.equal(f.posts().length, 0);
});

test('automatic connection is explicit, requires a saved key, and never silently enables key retention', async t => {
  const f = fixture(t, undefined, { locale: 'ko' });
  await until(() => !f.get('#ai-remember-key').disabled);
  assert.equal(f.get('#ai-auto-start').disabled, true);
  assert.equal(f.get('#ai-auto-start').checked, false);
  f.startup(true);
  assert.equal(f.get('#ai-auto-start').checked, false, 'A disabled setting cannot change the draft');
  assert.equal(f.get('#ai-remember-key').checked, false);
  assert.match(f.get('[data-ai-startup-help]').textContent, /먼저 이 PC에 연결 키 저장.*연결 설정 저장/);
  f.check(true);
  assert.equal(f.get('#ai-auto-start').disabled, false, 'Both choices can be saved together explicitly');
  assert.equal(f.get('#ai-auto-start').checked, false);
  f.startup(true);
  assert.equal(f.get('#ai-remember-key').checked, true);
  f.check(false);
  assert.equal(f.get('#ai-auto-start').checked, false);
  assert.equal(f.get('#ai-auto-start').disabled, true);
  assert.equal(f.posts().length, 0);
});

test('a running tunnel can save only its startup choice without stopping, resending a key, or losing drafts on polling', async t => {
  let autoStart = false;
  const current = () => baseline({ runtime: { state: 'ready', pid: 9001, ready: true, health: true }, configuration: { tunnelId: 'tunnel_saved', autoStart, credential: { configured: true, storage: 'windows-dpapi' } } });
  const f = fixture(t, call => {
    if (call.method === 'POST') { assert.equal(call.url, '/api/ai-connections/openai/startup'); autoStart = call.body.autoStart; }
    return Response.json(current());
  });
  await until(() => !f.get('#ai-auto-start').disabled);
  const checkbox = f.get('#ai-auto-start'), key = f.get('#ai-runtime-key');
  f.startup(true);
  assert.equal(f.posts().length, 0);
  assert.equal(f.get('[data-ai-action="save"]').disabled, false);
  await f.ui.refresh();
  assert.equal(f.get('#ai-auto-start'), checkbox); assert.equal(checkbox.checked, true);
  assert.match(f.get('[data-ai-dirty]').textContent, /Unsaved changes/);
  f.click('save'); await until(() => f.get('[data-ai-dirty]').textContent === '' && f.posts().length === 1);
  assert.deepEqual(f.posts().map(call => [call.url, call.body]), [['/api/ai-connections/openai/startup', { autoStart: true }]]);
  assert.equal(f.get('#ai-runtime-key'), key); assert.equal(key.value, '');
  assert.equal(f.get('[data-ai-process]').textContent, 'Running · PID 9001');
  assert.equal(f.get('[data-ai-tunnel-status]').textContent, 'Tunnel ready');
  f.startup(false); f.click('save'); await until(() => f.get('[data-ai-dirty]').textContent === '' && f.posts().length === 2);
  assert.deepEqual(f.posts()[1].body, { autoStart: false });
  assert.equal(f.posts().some(call => call.url.endsWith('/start') || call.url.endsWith('/stop') || Object.hasOwn(call.body, 'apiKey')), false);
});

test('new key retention commits before startup, and a failed startup save retries only that remaining choice', async t => {
  let credential = { configured: false, storage: 'none' }, autoStart = false, startupWrites = 0;
  const current = () => baseline({ configuration: { tunnelId: 'tunnel_saved', autoStart, credential } });
  const f = fixture(t, call => {
    if (call.url.endsWith('/config')) credential = { configured: true, storage: call.body.rememberKey ? 'windows-dpapi' : 'session' };
    if (call.url.endsWith('/startup')) {
      assert.equal(credential.storage, 'windows-dpapi');
      if (++startupWrites === 1) return Response.json({ error: { message: 'Startup setting could not be saved' } }, { status: 503 });
      autoStart = call.body.autoStart;
    }
    return Response.json(current());
  });
  await until(() => !f.get('#ai-runtime-key').disabled);
  f.check(true);
  assert.equal(f.get('#ai-auto-start').disabled, true, 'A key must exist or be entered before opting in');
  f.input('ai-runtime-key', 'new-test-runtime-key'); f.startup(true); f.click('save');
  await until(() => f.get('[data-ai-error]').textContent.includes('Startup setting could not be saved') && !f.get('[data-ai-action="save"]').disabled);
  assert.equal(f.get('#ai-runtime-key').value, '', 'A successfully committed key is cleared despite a later failure');
  assert.equal(f.get('#ai-remember-key').checked, true); assert.equal(f.get('#ai-auto-start').checked, true);
  f.click('save'); await until(() => f.get('[data-ai-dirty]').textContent === '' && startupWrites === 2);
  assert.deepEqual(f.posts().map(call => [call.url, call.body]), [
    ['/api/ai-connections/openai/config', { tunnelId: 'tunnel_saved', apiKey: 'new-test-runtime-key', rememberKey: true }],
    ['/api/ai-connections/openai/startup', { autoStart: true }],
    ['/api/ai-connections/openai/startup', { autoStart: true }],
  ]);
});

test('key storage must succeed before enabling startup, and persistence failures preserve both choices for retry', async t => {
  let storage = 'session', autoStart = false, storageWrites = 0;
  const current = () => baseline({ configuration: { tunnelId: 'tunnel_saved', autoStart, credential: { configured: true, storage } } });
  const f = fixture(t, call => {
    if (call.url.endsWith('/credential/storage')) {
      if (++storageWrites === 1) return Response.json({ error: { message: 'Windows key save failed' } }, { status: 503 });
      storage = 'windows-dpapi';
    }
    if (call.url.endsWith('/startup')) { assert.equal(storage, 'windows-dpapi'); autoStart = call.body.autoStart; }
    return Response.json(current());
  });
  await until(() => !f.get('#ai-remember-key').disabled);
  f.check(true); f.startup(true); f.click('save');
  await until(() => f.get('[data-ai-error]').textContent.includes('Windows key save failed') && !f.get('[data-ai-action="save"]').disabled);
  assert.equal(f.get('#ai-remember-key').checked, true); assert.equal(f.get('#ai-auto-start').checked, true);
  assert.deepEqual(f.posts().map(call => call.url), ['/api/ai-connections/openai/credential/storage']);
  f.click('save'); await until(() => f.get('[data-ai-dirty]').textContent === '' && autoStart);
  assert.deepEqual(f.posts().map(call => [call.url, call.body]), [
    ['/api/ai-connections/openai/credential/storage', { rememberKey: true }],
    ['/api/ai-connections/openai/credential/storage', { rememberKey: true }],
    ['/api/ai-connections/openai/startup', { autoStart: true }],
  ]);
});

test('turning off saved key retention also turns off startup without an unnecessary second request', async t => {
  let storage = 'windows-dpapi', autoStart = true;
  const current = () => baseline({ runtime: { state: 'ready', pid: 9001, ready: true, health: true }, configuration: { tunnelId: 'tunnel_saved', autoStart, credential: { configured: true, storage } } });
  const f = fixture(t, call => {
    if (call.method === 'POST') { assert.equal(call.url, '/api/ai-connections/openai/credential/storage'); storage = 'session'; autoStart = false; }
    return Response.json(current());
  });
  await until(() => f.get('#ai-auto-start').checked);
  f.check(false);
  assert.equal(f.get('#ai-auto-start').checked, false); assert.equal(f.get('#ai-auto-start').disabled, true);
  assert.match(f.get('[data-ai-startup-help]').textContent, /Turning off key saving or removing the key also disables/);
  f.click('save'); await until(() => f.get('[data-ai-dirty]').textContent === '');
  assert.deepEqual(f.posts().map(call => [call.url, call.body]), [['/api/ai-connections/openai/credential/storage', { rememberKey: false }]]);
  assert.equal(f.get('[data-ai-tunnel-status]').textContent, 'Tunnel ready');
});

test('remount restores saved startup settings without client side mutation and a missing value stays off', async t => {
  const result = baseline({ configuration: { tunnelId: 'tunnel_saved', autoStart: true, credential: { configured: true, storage: 'windows-dpapi' } } });
  const f = fixture(t, () => Response.json(result));
  await until(() => f.get('#ai-auto-start').checked);
  f.startup(false); await f.ui.refresh();
  assert.equal(f.get('#ai-auto-start').checked, false, 'Refresh preserves the unfinished choice');
  await f.mount();
  assert.equal(f.get('#ai-auto-start').checked, true, 'A fresh mount reads the saved server setting');
  delete result.openai.configuration.autoStart;
  await f.mount();
  assert.equal(f.get('#ai-auto-start').checked, false);
  assert.equal(f.posts().length, 0);
});

test('a server without startup capability disables the new setting and never calls its endpoint', async t => {
  const f = fixture(t, () => Response.json(baseline({ capabilities: { credentialStorageUpdate: true }, configuration: { tunnelId: 'tunnel_saved', autoStart: true, credential: { configured: true, storage: 'windows-dpapi' } } })));
  await until(() => !f.get('#ai-remember-key').disabled);
  assert.equal(f.get('#ai-auto-start').disabled, true); assert.equal(f.get('#ai-auto-start').checked, false);
  assert.match(f.get('[data-ai-startup-help]').textContent, /Restart AWIW after the update/);
  f.startup(true);
  assert.equal(f.get('#ai-auto-start').checked, false);
  assert.equal(f.get('[data-ai-action="save"]').disabled, true);
  assert.equal(f.posts().length, 0);
});

test('failed key saves preserve retry input and the actual server state is refreshed without resubmitting', async t => {
  const f = fixture(t, call => call.method === 'GET' ? Response.json(baseline()) : Response.json({ error: { message: 'Invalid runtime key' } }, { status: 400 }));
  await until(() => !f.get('#ai-runtime-key').disabled);
  f.input('ai-runtime-key', 'retry-private-key'); f.click('save');
  await until(() => f.get('[data-ai-error]').textContent.includes('Invalid runtime key') && !f.get('#ai-runtime-key').disabled);
  assert.equal(f.get('#ai-runtime-key').value, 'retry-private-key');
  assert.doesNotMatch(f.root.innerHTML, /retry-private-key/);
  assert.equal(f.posts().length, 1);
  assert.equal(f.calls.filter(call => call.method === 'GET').length, 2);
});

test('polling keeps the exact input nodes, selection, open format and scrolling instead of rebuilding the page', async t => {
  const nextRead = deferred(); let reads = 0;
  const installing = baseline({ client: { installed: false, installing: true, downloadBytes: 27 * 1024 * 1024, progress: { receivedBytes: 1024, totalBytes: 20000 } } });
  const f = fixture(t, () => ++reads === 1 ? Response.json(installing) : nextRead.promise, { pollIntervalMs: 5 });
  await until(() => !f.get('#ai-runtime-key').disabled);
  const idInput = f.input('ai-tunnel-id', 'tunnel_unsaved'), keyInput = f.input('ai-runtime-key', 'preserved-input');
  keyInput.focus(); keyInput.setSelectionRange(2, 5);
  const scroll = f.get('.ai-tunnel-region .settings-region-body'); scroll.scrollTop = 180;
  const format = f.get('#ai-config-format'); format.value = 'toml'; format.dispatchEvent(new f.dom.window.Event('change', { bubbles: true }));
  await delay(15); assert.equal(reads, 2);
  nextRead.resolve(Response.json(baseline()));
  await until(() => f.root.textContent.includes('Installed · 1.0-test'));
  assert.equal(f.get('#ai-tunnel-id'), idInput); assert.equal(idInput.value, 'tunnel_unsaved');
  assert.equal(f.get('#ai-runtime-key'), keyInput); assert.equal(keyInput.value, 'preserved-input');
  assert.equal(f.dom.window.document.activeElement, keyInput); assert.equal(keyInput.selectionStart, 2); assert.equal(keyInput.selectionEnd, 5);
  assert.equal(scroll.scrollTop, 180); assert.equal(f.get('#ai-config-format'), format); assert.equal(format.value, 'toml');
  assert.match(f.get('#ai-local-config').value, /^\[mcp_servers/);
  assert.equal(f.posts().length, 0);
});

test('running a process never claims remote readiness and stopped status is confirmed after a stop request', async t => {
  const next = deferred(); let reads = 0;
  const running = baseline({ runtime: { state: 'running', pid: 9001, ready: false, health: false } });
  const f = fixture(t, call => call.method === 'POST' ? Response.json(baseline({ runtime: { state: 'stopping', pid: 9001, ready: false } }), { status: 202 }) : ++reads === 1 ? Response.json(running) : next.promise, { pollIntervalMs: 5 });
  await until(() => f.get('[data-ai-action="stop"]').disabled === false);
  assert.equal(f.get('[data-ai-tunnel-status]').textContent, 'Running · connecting');
  assert.match(f.get('[data-ai-remote]').textContent, /Waiting/);
  assert.equal(f.get('[data-ai-tunnel-status]').classList.contains('is-ready'), false);
  f.click('stop'); await until(() => f.get('[data-ai-tunnel-status]').textContent === 'Stopping…');
  assert.equal(f.get('[data-ai-action="start"]').disabled, true);
  assert.equal(f.get('[data-ai-action="stop"]').disabled, false, 'An unconfirmed stop can be retried while ownership is retained');
  await delay(15); next.resolve(Response.json(baseline()));
  await until(() => f.get('[data-ai-tunnel-status]').textContent === 'Stopped');
  assert.equal(f.get('[data-ai-action="start"]').disabled, false);
  assert.equal(f.get('[data-ai-feedback]').textContent, 'Tunnel stopped.');
  assert.deepEqual(f.posts().map(call => [call.url, call.body]), [['/api/ai-connections/openai/stop', {}]]);
});

test('startup feedback follows confirmed readiness without replacing the page, and a completed stop announces completion', async t => {
  const readyRead = deferred(); let reads = 0;
  const f = fixture(t, call => {
    if (call.url.endsWith('/start')) return Response.json(baseline({ runtime: { state: 'starting', pid: 9001, ready: false } }), { status: 202 });
    if (call.url.endsWith('/stop')) return Response.json(baseline());
    return ++reads === 1 ? Response.json(baseline()) : readyRead.promise;
  }, { pollIntervalMs: 5 });
  await until(() => !f.get('[data-ai-action="start"]').disabled);
  const keyInput = f.get('#ai-runtime-key'), status = f.get('[data-ai-tunnel-status]'), feedback = f.get('[data-ai-feedback]');
  f.click('start'); await until(() => feedback.textContent.includes('Waiting for connection confirmation'));
  await delay(15); readyRead.resolve(Response.json(baseline({ runtime: { state: 'ready', pid: 9001, ready: true, health: true } })));
  await until(() => status.textContent === 'Tunnel ready');
  assert.match(feedback.textContent, /The tunnel is ready/);
  assert.doesNotMatch(feedback.textContent, /Waiting|requested/);
  assert.equal(f.get('#ai-runtime-key'), keyInput); assert.equal(f.get('[data-ai-feedback]'), feedback);
  f.click('stop'); await until(() => status.textContent === 'Stopped');
  assert.equal(feedback.textContent, 'Tunnel stopped.');
});

test('a locally healthy tunnel with a rejected key keeps polling and can be stopped without claiming ChatGPT readiness', async t => {
  for (const locale of ['en', 'ko']) await t.test(locale, async t => {
    let started = false, stopped = false;
    const current = () => baseline({ runtime: started && !stopped
      ? { state: 'error', pid: 9001, ready: false, health: true, localReady: true,
        controlPlane: { state: 'rejected', checkedAt: '2026-10-20T01:02:03Z', code: 'mcp_key_rejected', httpStatus: 401 },
        lastError: { code: 'mcp_key_rejected', message: 'PRIVATE-AUTH-DETAILS must not appear' } }
      : { state: 'stopped', pid: null, ready: false, health: false, localReady: false, controlPlane: { state: 'unknown', checkedAt: null } } });
    const f = fixture(t, call => {
      if (call.url.endsWith('/start')) started = true;
      if (call.url.endsWith('/stop')) stopped = true;
      return Response.json(current());
    }, { locale, pollIntervalMs: 5 });
    await until(() => !f.get('[data-ai-action="start"]').disabled);
    f.click('start');
    await until(() => f.get('[data-ai-tunnel-status]').textContent === (locale === 'ko' ? '런타임 키 거부됨' : 'Runtime key rejected'));
    assert.equal(f.get('[data-ai-tunnel-status]').classList.contains('is-ready'), false);
    assert.equal(f.get('[data-ai-tunnel-status]').classList.contains('is-error'), true);
    assert.match(f.get('[data-ai-process]').textContent, /9001/);
    assert.match(f.get('[data-ai-remote]').textContent, locale === 'ko' ? /로컬 서버 준비됨.*401/ : /Local server ready.*401/);
    assert.match(f.get('[data-ai-runtime-error]').textContent, locale === 'ko' ? /만료되거나 폐기된 키일 수/ : /may have expired or been revoked/);
    assert.doesNotMatch(f.root.textContent, /PRIVATE-AUTH-DETAILS/);
    assert.equal(f.get('[data-ai-action="start"]').disabled, true);
    assert.equal(f.get('[data-ai-action="save"]').disabled, true);
    assert.equal(f.get('#ai-runtime-key').disabled, true);
    assert.equal(f.get('#ai-tunnel-id').disabled, true);
    assert.equal(f.get('[data-ai-action="stop"]').disabled, false);
    assert.equal(f.get('[data-ai-feedback]').textContent, '');
    const reads = f.calls.filter(call => call.method === 'GET').length;
    await delay(20);
    assert.ok(f.calls.filter(call => call.method === 'GET').length > reads, 'Owned process remains polled after authentication fails');
    f.click('stop');
    await until(() => f.get('[data-ai-tunnel-status]').textContent === (locale === 'ko' ? '중지됨' : 'Stopped') && !f.get('[data-ai-action="start"]').disabled);
    assert.equal(f.get('[data-ai-action="stop"]').disabled, true);
    assert.equal(f.get('[data-ai-action="start"]').disabled, false);
    assert.equal(f.get('#ai-runtime-key').disabled, false);
    assert.deepEqual(f.posts().map(call => call.url), ['/api/ai-connections/openai/start', '/api/ai-connections/openai/stop']);
  });
});

test('explicit key rejection overrides stale ready flags, and access denial is distinct from unavailable verification', async t => {
  for (const locale of ['en', 'ko']) await t.test(locale, async t => {
    let controlPlane = { state: 'rejected', code: 'mcp_key_rejected', httpStatus: 401 };
    const f = fixture(t, () => Response.json(baseline({ runtime: { state: 'ready', pid: 9001, ready: true,
      health: true, localReady: true, controlPlane, lastError: { code: controlPlane.code, message: 'PRIVATE-AUTH-DETAILS' } } })), { locale });
    await until(() => f.get('[data-ai-tunnel-status]').classList.contains('is-error'));
    assert.equal(f.get('[data-ai-tunnel-status]').classList.contains('is-ready'), false);
    controlPlane = { state: 'rejected', code: 'mcp_access_denied', httpStatus: 403 };
    await f.ui.refresh();
    assert.match(f.get('[data-ai-tunnel-status]').textContent, locale === 'ko' ? /터널 접근 거부됨/ : /Tunnel access denied/);
    assert.match(f.get('[data-ai-runtime-error]').textContent, locale === 'ko' ? /403.*Tunnels Read·Use.*조직/ : /403.*Tunnels Read\/Use.*organization/);
    assert.doesNotMatch(f.get('[data-ai-runtime-error]').textContent, /expired|만료/);
    for (const code of ['mcp_control_plane_timeout', 'mcp_control_plane_unavailable']) {
      controlPlane = { state: 'unavailable', code };
      await f.ui.refresh();
      assert.match(f.get('[data-ai-tunnel-status]').textContent, locale === 'ko' ? /중계 접속 확인 불가/ : /Relay verification unavailable/);
      assert.match(f.get('[data-ai-remote]').textContent, locale === 'ko' ? /로컬 서버 준비됨.*확인 불가/ : /Local server ready.*unavailable/);
      assert.match(f.get('[data-ai-runtime-error]').textContent, locale === 'ko' ? /네트워크.*로컬 서버 실행만으로/ : /network.*running local server does not confirm/);
      assert.equal(f.get('[data-ai-tunnel-status]').classList.contains('is-ready'), false);
      assert.equal(f.get('[data-ai-action="stop"]').disabled, false);
    }
    controlPlane = { state: 'unavailable', code: 'unrecognized_failure' };
    await f.ui.refresh();
    assert.match(f.get('[data-ai-runtime-error]').textContent, locale === 'ko' ? /저장한 설정을 확인/ : /saved settings before retrying/);
    assert.doesNotMatch(f.root.textContent, /PRIVATE-AUTH-DETAILS/);
  });
});

test('accepted control-plane status limits the readiness claim to local server and relay polling and explains saved-key expiry', async t => {
  for (const locale of ['en', 'ko']) await t.test(locale, async t => {
    let localReady = false;
    const f = fixture(t, call => Response.json({ ...baseline({ runtime: { state: 'ready', pid: 9001, ready: true,
      health: true, localReady, controlPlane: { state: 'accepted', checkedAt: '2026-10-20T01:02:03Z' }, lastError: null } }),
      ...(call.method === 'POST' ? { diagnostic: { ok: true, message: 'Connection completely verified everywhere' } } : {}) }), { locale });
    await until(() => f.get('[data-ai-action="stop"]').disabled === false);
    assert.equal(f.get('[data-ai-tunnel-status]').classList.contains('is-ready'), false, 'Relay polling alone does not prove local readiness');
    assert.match(f.get('[data-ai-remote]').textContent, locale === 'ko' ? /로컬 서버 준비 대기/ : /waiting for local server/);
    localReady = true; await f.ui.refresh();
    assert.equal(f.get('[data-ai-tunnel-status]').textContent, locale === 'ko' ? '로컬 서버·중계 접속 확인됨' : 'Local server + relay polling verified');
    assert.equal(f.get('[data-ai-tunnel-status]').classList.contains('is-ready'), true);
    assert.match(f.get('[data-ai-remote]').textContent, locale === 'ko' ? /ChatGPT에서 실제 호출 확인 필요/ : /test a ChatGPT call/);
    assert.match(f.get('[data-ai-storage-help]').textContent, locale === 'ko' ? /저장해도.*키 만료일은 연장되지/ : /Saving does not extend the key’s expiry/);
    f.click('check');
    await until(() => !f.get('[data-ai-diagnostic]').hidden);
    for (const selector of ['[data-ai-feedback]', '[data-ai-diagnostic]'])
      assert.match(f.get(selector).textContent, locale === 'ko' ? /ChatGPT에서 실제 MCP 호출로 연결을 확인/ : /Test an actual MCP call in ChatGPT/);
    assert.doesNotMatch(f.root.textContent, /Connection completely verified everywhere|Connection confirmed|연결 확인됨/);
    assert.deepEqual(f.posts().map(call => call.url), ['/api/ai-connections/openai/check']);
  });
});

test('connection diagnostics use the returned result and escape external messages without claiming a plugin is installed', async t => {
  const f = fixture(t, call => Response.json(call.method === 'GET' ? baseline() : { ...baseline(), diagnostic: { ok: false, checkedAt: '2026-10-19T01:02:03Z', message: '<img src=x onerror=alert(1)> Missing Tunnels Use permission' } }));
  await until(() => !f.get('[data-ai-action="check"]').disabled);
  f.click('check'); await until(() => !f.get('[data-ai-diagnostic]').hidden);
  assert.match(f.get('[data-ai-diagnostic]').textContent, /<img src=x/);
  assert.equal(f.root.querySelector('img'), null);
  assert.doesNotMatch(f.get('[data-ai-feedback]').textContent, /passed/);
  assert.equal(f.get('[data-ai-tunnel-status]').textContent, 'Stopped');
});

test('stopped configuration check passes without claiming a relay or ChatGPT connection', async t => {
  for (const locale of ['en', 'ko']) await t.test(locale, async t => {
    const f = fixture(t, call => Response.json({ ...baseline({ runtime: {
      state: 'stopped', pid: null, ready: false, health: false, localReady: false,
      controlPlane: { state: 'unknown', checkedAt: null },
    } }), ...(call.method === 'POST' ? { diagnostic: { ok: true, message: 'untrusted diagnostic wording' } } : {}) }), { locale });
    await until(() => !f.get('[data-ai-action="check"]').disabled);
    f.click('check'); await until(() => !f.get('[data-ai-diagnostic]').hidden);
    const text = f.get('[data-ai-diagnostic]').textContent;
    assert.match(text, locale === 'ko' ? /설정 검사를 통과/ : /Configuration check passed/);
    assert.match(text, locale === 'ko' ? /터널을 시작/ : /Start the tunnel/);
    assert.doesNotMatch(text, /untrusted|not ready|아직 준비되지/);
    assert.equal(f.get('[data-ai-action="stop"]').disabled, true);
    assert.equal(f.get('[data-ai-action="start"]').disabled, false);
  });
});

test('unsupported systems retain common local MCP copy and disable ChatGPT managed controls', async t => {
  const f = fixture(t, () => Response.json(baseline({ supported: false })));
  await until(() => f.get('[data-ai-copy-status]') && f.get('[data-ai-action="copy"]').disabled === false);
  assert.equal(f.get('[data-ai-unsupported]').hidden, false);
  for (const action of ['install', 'save', 'start', 'stop', 'check', 'remove-key']) assert.equal(f.get(`[data-ai-action="${action}"]`).disabled, true, action);
  f.click('copy'); await until(() => f.get('[data-ai-copy-status]').textContent.includes('Ctrl+C'));
  assert.equal(f.dom.window.document.activeElement, f.get('#ai-local-config'));
  assert.equal(f.get('#ai-local-config').selectionEnd, f.get('#ai-local-config').value.length);
  assert.equal(f.posts().length, 0);
});

test('the managed client is installed only on explicit request and its download progress is displayed', async t => {
  const f = fixture(t, call => Response.json(baseline({ client: call.method === 'GET' ? { installed: false, installing: false, downloadBytes: 27000000 } : { installed: false, installing: true, downloadBytes: 27000000, progress: { receivedBytes: 5000000, totalBytes: 27000000 } } })));
  await until(() => !f.get('[data-ai-action="install"]').disabled);
  assert.equal(f.posts().length, 0);
  f.click('install'); await until(() => !f.get('[data-ai-progress-wrap]').hidden);
  assert.equal(f.get('[data-ai-action="install"]').disabled, true);
  assert.equal(f.get('[data-ai-action="start"]').disabled, true);
  assert.match(f.get('[data-ai-progress-label]').textContent, /4\.8 \/ 25\.7 MiB/);
  assert.deepEqual(f.posts().map(call => [call.url, call.body]), [['/api/ai-connections/openai/install', {}]]);
});

test('leaving the page aborts requests, clears the key field and ignores late mutation completion', async t => {
  const save = deferred();
  const f = fixture(t, call => call.method === 'GET' ? Response.json(baseline()) : save.promise);
  await until(() => !f.get('#ai-runtime-key').disabled);
  const key = f.input('ai-runtime-key', 'ephemeral-private-input'); f.click('save');
  await until(() => f.posts().length === 1);
  f.ui.unmount(); assert.equal(f.posts()[0].signal.aborted, true); assert.equal(key.value, '');
  save.resolve(Response.json(baseline())); await tick(); await tick();
  assert.doesNotMatch(f.get('[data-ai-feedback]').textContent, /saved/);
  assert.deepEqual(f.notifications, []);
});
