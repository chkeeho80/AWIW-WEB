import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { setImmediate as tick, setTimeout as delay } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createAiConnections } from '../backend/ai-connections.mjs';
import { createRemoteAiConnections } from '../backend/remote-ai-connections.mjs';
import { createAiConnectionSettings } from '../src/ai-connection-settings.js';
import { createRemoteAiConnectionSettings } from '../src/remote-ai-connection-settings.js';
import { APP_CAPABILITY } from '../mcp/capabilities.mjs';
import { partnerToolCount } from '../mcp/permission-catalog.mjs';
import { PLANNING_READONLY_TOOLS } from '../mcp/profiles.mjs';
import { ensureDevelopmentDirectory } from '../tools/development-paths.mjs';
import { setLocale } from '../src/i18n.js';

const tunnelId = 'tunnel_0123456789abcdef0123456789abcdef';
const host = 'awiw-fixture.tail1234.ts.net';
async function until(check) { for (let i = 0; i < 250; i++) { if (await check()) return; await delay(5); } throw new Error('Fixture state did not settle.'); }
async function directory(t) {
  const parent = await ensureDevelopmentDirectory(undefined, 'partner-mcp-2026-10-19', 'ui-integration-fixtures');
  const dataDir = await mkdtemp(join(parent, 'data-'));
  t.after(async () => { assert.ok(resolve(dataDir).startsWith(resolve(parent) + sep)); await rm(dataDir, { recursive: true, force: true }); });
  return dataDir;
}
function mount(t, service, remote = false) {
  const dom = new JSDOM('<!doctype html><html><body><main></main></body></html>', { url: 'http://127.0.0.1:4173/#settings/ai-connections', pretendToBeVisual: true });
  const keys = ['window', 'document', 'CustomEvent', 'navigator', 'localStorage', 'fetch'];
  const prior = new Map(keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const key of keys.filter(key => key !== 'fetch')) Object.defineProperty(globalThis, key, { configurable: true, value: key === 'window' ? dom.window : dom.window[key] });
  const calls = [], root = dom.window.document.querySelector('main');
  globalThis.fetch = async (url, options = {}) => {
    const method = options.method || 'GET', path = String(url), body = options.body ? JSON.parse(options.body) : undefined;
    calls.push({ method, path, body });
    try { const result = await service.handle({ method, path, body }); return Response.json(result.data, { status: result.status || 200 }); }
    catch (error) { return Response.json({ error: { message: error.message } }, { status: error.statusCode || 500 }); }
  };
  setLocale('en');
  const ui = remote ? createRemoteAiConnectionSettings({ pollIntervalMs: 100000 }) : createAiConnectionSettings({ pollIntervalMs: 100000 });
  ui.mount(root);
  t.after(() => { ui.unmount(); dom.window.close(); setLocale('en'); for (const [key, value] of prior) if (value) Object.defineProperty(globalThis, key, value); else delete globalThis[key]; });
  const get = selector => root.querySelector(selector);
  const change = (id, checked) => { const element = get('#' + id); assert.ok(element); assert.equal(element.disabled, false); element.checked = checked; element.dispatchEvent(new dom.window.Event('change', { bubbles: true })); };
  return { root, dom, ui, calls, get, change, posts: () => calls.filter(item => item.method === 'POST') };
}

test('real ChatGPT owner snapshots drive the shared UI across legacy 11-tool and explicit full App settings', async t => {
  const dataDir = await directory(t), folder = join(dataDir, 'ai-connections/openai');
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, 'settings.json'), JSON.stringify({ version: 3, tunnelId, autoStart: false, allowImageGeneration: true }));
  const credentials = { status: () => ({ configured: true, storage: 'windows-dpapi' }), get: async () => 'synthetic-not-used', close: async () => {} };
  const service = await createAiConnections({ dataDir, appRoot: resolve('.'), getBaseUrl: () => 'http://127.0.0.1:4173', platform: 'win32', arch: 'x64',
    credentialsFactory: async () => credentials, clientFactory: () => ({ status: async () => ({ installed: true }) }),
    spawnImpl: () => { throw new Error('UI snapshot/configuration must not spawn a process.'); } });
  t.after(() => service.close());
  const before = await service.snapshot();
  assert.equal(before.openai.profile, 'image-create'); assert.equal(before.openai.toolCount, 11);
  assert.deepEqual(before.openai.toolPermissions.selected, ['image-create']); assert.equal(before.openai.toolPermissions.configured, false);
  const f = mount(t, service);
  await until(() => !f.get('#ai-capability-app-use').disabled);
  assert.match(f.get('[data-ai-image-status]').textContent, /Saved: 11 tools/);
  assert.equal(f.posts().length, 0);
  f.change('ai-capability-' + APP_CAPABILITY, true);
  f.get('[data-ai-action="save"]').click();
  await until(() => f.get('[data-ai-dirty]').textContent === '' && f.posts().length === 1);
  const after = await service.snapshot();
  assert.equal(after.openai.profile, 'partner'); assert.equal(after.openai.toolCount, partnerToolCount([APP_CAPABILITY]));
  assert.deepEqual(after.openai.toolPermissions.selected, [APP_CAPABILITY]);
  assert.equal(after.openai.toolDiscovery.presentation, 'gateway');
  assert.equal(after.openai.toolDiscovery.entryToolCount, 5);
  assert.match(f.get('[data-ai-discovery-help]').textContent, /every function available/);
  assert.equal(after.local.toolCount, 7); assert.equal(after.local.profile, 'planning-readonly');
  assert.equal(after.openai.configuration.tunnelId, tunnelId);
  assert.deepEqual(after.openai.configuration.credential, before.openai.configuration.credential);
  assert.match(f.get('[data-ai-image-status]').textContent, new RegExp(`Saved: ${partnerToolCount([APP_CAPABILITY])} tools`));
  assert.deepEqual(f.posts().map(item => item.path), ['/api/ai-connections/openai/tool-permissions']);
  assert.deepEqual(JSON.parse(await readFile(join(folder, 'settings.json'), 'utf8')).toolCapabilities, [APP_CAPABILITY]);
});

test('real Claude owner snapshots distinguish legacy image grants from a newly selected full App permission', async t => {
  const dataDir = await directory(t), folder = join(dataDir, 'ai-connections/remote');
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, 'config.json'), JSON.stringify({ version: 1, provider: 'tailscale', rememberApproval: true, autoStart: false, allowImageGeneration: true }));
  const children = [], oauthOptions = [];
  const service = createRemoteAiConnections({ dataDir, getBaseUrl: () => 'http://127.0.0.1:4173', platform: 'win32', arch: 'x64',
    clientFactory: () => ({ executablePath: join(dataDir, 'synthetic-client.exe'), status: async () => ({ installed: true }) }),
    tailscaleFactory: () => ({ status: async () => ({ installed: true, loggedIn: true, ready: true, hostname: host }), launch: async () => {
      const child = new EventEmitter(); child.pid = 991122; child.stdout = new PassThrough(); child.stderr = new PassThrough();
      child.kill = () => { setImmediate(() => child.emit('close', 0)); return true; }; children.push(child);
      setImmediate(() => child.stdout.write('Available on the internet:\nhttps://' + host + '\n')); return child;
    } }),
    oauthFactory: async options => { oauthOptions.push(options); return { handle: async () => false, pending: () => [],
      approvedCount: () => 2, imageApprovedCount: () => 1, partnerApprovedCount: () => 0,
      storageStatus: async () => ({ saved: true, storage: 'windows-dpapi' }), close: async () => {} }; },
    oauthPersistenceStatus: async () => ({ saved: true, storage: 'windows-dpapi' }),
    transportFactory: () => ({ handler: async () => Response.json({}), close: async () => {} }),
    fetchImpl: async () => Response.json({ result: { tools: PLANNING_READONLY_TOOLS.map(name => ({ name })) } }),
    lookupImpl: async () => [{ address: '104.16.230.132', family: 4 }], probeDelayMs: 5, stopTimeoutMs: 50 });
  t.after(() => service.close());
  const initial = await service.snapshot();
  assert.equal(initial.toolCount, 7); assert.equal(initial.imageGeneration.toolCount, 11);
  assert.equal(initial.toolPermissions.toolCount, 11); assert.equal(initial.toolPermissions.configured, false);
  const f = mount(t, service, true);
  await until(() => !f.get('#ai-remote-capability-app-use').disabled);
  assert.match(f.get('[data-remote-tool-status]').textContent, /Saved: 11 tools/);
  f.change('ai-remote-capability-' + APP_CAPABILITY, true);
  f.get('[data-remote-action="configure"]').click();
  await until(() => f.get('[data-remote-dirty]').textContent === '' && f.posts().length === 1);
  await service.handle({ method: 'POST', path: '/api/ai-connections/remote/start', body: { allowPublicAccess: true } });
  await until(async () => (await service.snapshot()).runtime.state === 'ready');
  await f.ui.refresh(); await tick();
  const actual = await service.snapshot();
  assert.equal(actual.toolCount, 7); assert.equal(actual.imageGeneration.toolCount, 11);
  assert.equal(actual.oauth.imageApprovedCount, 1); assert.equal(actual.oauth.partnerApprovedCount, 0);
  assert.equal(actual.toolPermissions.toolCount, partnerToolCount([APP_CAPABILITY])); assert.equal(actual.toolPermissions.profile, 'partner');
  assert.equal(actual.toolPermissions.url, 'https://' + host + '/mcp-image');
  assert.match(f.get('[data-remote-tool-status]').textContent, new RegExp(`Saved: ${partnerToolCount([APP_CAPABILITY])} tools`));
  assert.match(f.get('[data-remote-partner-url-label]').textContent, new RegExp(`${partnerToolCount([APP_CAPABILITY])} tools`));
  assert.match(f.get('[data-remote-image-approval]').textContent, /Approve full app access once/);
  assert.match(f.get('[data-remote-next-title]').textContent, /Approve all AWIW features/);
  assert.deepEqual(oauthOptions[0].toolCapabilities, [APP_CAPABILITY]);
  assert.equal(children.length, 1); assert.deepEqual(f.posts().map(item => item.path), ['/api/ai-connections/remote/configure']);
});
