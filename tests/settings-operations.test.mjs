import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, basename } from 'node:path';
import { createCivitaiService } from '../backend/civitai.mjs';
import { createSettingsService } from '../backend/settings.mjs';
import { createComponentsService } from '../backend/components.mjs';

async function fixture(t) {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-settings-sections-'));
  const civitai = await createCivitaiService({ dataDir, library: { listSources: () => [], listResourceModels: () => [] },
    fetchImpl: async () => Response.json({ items: [], metadata: {} }) });
  const components = await createComponentsService({ dataDir, library: { listSources: () => [], listComponentRoots: () => [], listModels: () => ({ items: [], total: 0 }) }, listEnvironments: () => [] });
  const service = createSettingsService({ civitai, components });
  t.after(async () => { await service.close(); await components.close(); await civitai.close(); assert.equal(dirname(dataDir), tmpdir());
    assert.ok(basename(dataDir).startsWith('awiw-settings-sections-')); await rm(dataDir, { recursive: true, force: true }); });
  return { dataDir, civitai, service, ops: service.operations };
}
test('Settings sections expose one store, detached projections and explicit browser scope', async t => {
  const f = await fixture(t);
  assert.ok(Object.isFrozen(f.ops));
  const initial = await f.ops.readSettings();
  assert.deepEqual(initial.general, { scope: 'browser', serverReadable: false, fields: ['theme', 'locale', 'reducedMotion'] });
  assert.equal(initial.assetNavigation.scope, 'computer');
  await f.ops.saveAssetNavigationSettings({ visibility: 'show' });
  assert.equal((await f.ops.readSettings()).assetNavigation.visible, true);
  await f.ops.saveCivitaiSettings({ apiKey: 'fixture-key', mediaEnabled: false, preferredDomain: 'civitai.red' });
  assert.equal((await f.civitai.operations.readSettings()).configured, true);
  const all = await f.ops.readSettings(); assert.equal(all.civitai.mediaEnabled, false);
  assert.equal(all.civitai.preferredDomain, 'civitai.red');
  assert.equal((await f.ops.readCivitaiSettings({ view: 'summary' })).preferredDomain, 'civitai.red');
  assert.ok(!JSON.stringify(all).includes('fixture-key'));
  all.downloads.downloadRouting.kinds.diffusion = 'caller changes';
  assert.deepEqual((await f.ops.readDownloadSettings()).downloadRouting.kinds, {});
  const routing = { defaultPath: join(f.dataDir, 'download-root'), kinds: {}, categories: {} };
  await f.service.handle({ method: 'POST', path: '/api/settings/downloads', body: { downloadRouting: routing, showDownloadLocationNotice: false } });
  const legacy = (await f.civitai.handle({ method: 'GET', path: '/api/civitai/settings' })).data;
  assert.equal(legacy.downloadDefaultPath, routing.defaultPath); assert.equal(legacy.showDownloadLocationNotice, false);
  assert.deepEqual((await f.service.handle({ method: 'HEAD', path: '/api/settings' })).data, await f.ops.readSettings());
});
test('section validation rejects mixed ownership before a partial save and uses cancellation options', async t => {
  const f = await fixture(t), before = await f.ops.readSettings();
  await assert.rejects(f.ops.saveCivitaiSettings({ mediaEnabled: false, downloadSourceId: 'invalid-owner' }), { statusCode: 400 });
  await assert.rejects(f.ops.saveDownloadSettings({ apiKey: 'never-stored' }), { statusCode: 400 });
  assert.deepEqual(await f.ops.readSettings(), before);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(f.ops.saveCivitaiSettings({ mediaEnabled: false }, { signal: controller.signal }), { statusCode: 499 });
  await assert.rejects(f.ops.readSettings({}, { unknown: true }), { statusCode: 400 });
  await assert.rejects(f.service.handle({ method: 'DELETE', path: '/api/settings/downloads' }), { statusCode: 405 });
  assert.equal(await f.service.handle({ method: 'GET', path: '/api/settings-other' }), null);
});
test('an admitted settings write survives immediate disconnect and close drains effects', async t => {
  const f = await fixture(t);
  let unblock, entered;
  const gate = new Promise(resolve => { unblock = resolve; }), started = new Promise(resolve => { entered = resolve; });
  f.civitai.setSettingsEffects({ onCredentialsChanged: async () => { entered(); await gate; } });
  const controller = new AbortController(), options = { signal: controller.signal }, value = { apiKey: 'accepted-key' };
  const saved = f.ops.saveCivitaiSettings(value, options); value.apiKey = 'caller-mutated'; options.signal = null; controller.abort();
  await started;
  let closed = false; const closing = f.service.close().then(() => { closed = true; });
  await new Promise(resolve => setImmediate(resolve)); assert.equal(closed, false);
  await assert.rejects(f.ops.readSettings(), { statusCode: 503 });
  unblock(); assert.equal((await saved).configured, true); await closing;
  assert.equal(f.civitai.tokenProvider(), 'accepted-key');
  await assert.rejects(f.civitai.operations.readSettings(), { statusCode: 503 });
});
test('aggregate close drains direct owner saves before dependent refresh services can close', async t => {
  const f = await fixture(t); let release, enter;
  const gate = new Promise(resolve => { release = resolve; }), started = new Promise(resolve => { enter = resolve; });
  f.civitai.setSettingsEffects({ onCredentialsChanged: async () => { enter(); await gate; } });
  const saved = f.civitai.operations.saveSettings({ apiKey: 'direct-owner-key' }); await started;
  let done = false; const closing = f.service.close().then(() => { done = true; });
  await new Promise(resolve => setImmediate(resolve)); assert.equal(done, false);
  release(); await saved; await closing; assert.equal(done, true);
});
