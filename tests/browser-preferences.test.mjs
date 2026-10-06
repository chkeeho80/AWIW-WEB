import test from 'node:test';
import assert from 'node:assert/strict';
import { createBrowserPreferences } from '../src/browser-preferences.js';

function fixture() {
  const state = { theme: 'dark', locale: 'en', reducedMotion: false }, writes = [];
  let storage = true;
  const setter = key => value => { writes.push([key, value]); state[key] = value; return storage; };
  const operations = createBrowserPreferences({ readTheme: () => state.theme, saveTheme: setter('theme'),
    readLocale: () => state.locale, saveLocale: setter('locale'), readMotion: () => state.reducedMotion, saveMotion: setter('reducedMotion') });
  return { operations, state, writes, noStorage() { storage = false; } };
}
test('browser preferences validate the complete patch before changing an existing owner', async () => {
  const f = fixture();
  assert.ok(Object.isFrozen(f.operations));
  await assert.rejects(f.operations.saveBrowserSettings({ theme: 'light', locale: 'invalid' }), { statusCode: 400 });
  assert.deepEqual(f.writes, []);
  const read = await f.operations.readBrowserSettings(); read.theme = 'light';
  assert.equal((await f.operations.readBrowserSettings()).theme, 'dark');
  await assert.rejects(f.operations.saveBrowserSettings({ reducedMotion: 'false' }), { statusCode: 400 });
  await assert.rejects(f.operations.saveBrowserSettings({ apiKey: 'unexpected' }), { statusCode: 400 });
});
test('all browser preferences reuse the owners and distinguish applied values from persistence', async () => {
  const f = fixture();
  const saved = await f.operations.saveBrowserSettings({ locale: 'ko', theme: 'system', reducedMotion: true });
  assert.deepEqual(saved, { scope: 'browser', locale: 'ko', theme: 'system', reducedMotion: true, persisted: true,
    persistence: { theme: true, locale: true, reducedMotion: true } });
  f.noStorage();
  const applied = await f.operations.saveBrowserSettings({ theme: 'light' });
  assert.equal(applied.theme, 'light'); assert.equal(applied.persisted, false);
  assert.deepEqual(applied.persistence, { theme: false });
});
test('cancelled browser actions perform no writes and caller data is never retained', async () => {
  const f = fixture(), controller = new AbortController(); controller.abort();
  await assert.rejects(f.operations.saveBrowserSettings({ theme: 'light' }, { signal: controller.signal }), { statusCode: 499 });
  assert.deepEqual(f.writes, []);
  await assert.rejects(f.operations.readBrowserSettings({}, { signal: 'bad' }), { statusCode: 400 });
});
