import test from 'node:test';
import assert from 'node:assert/strict';

test('English default, Korean preference, English fallback and unrelated drafts survive language changes', async () => {
  const storage = new Map([['awiw.prompt.draft', '사용자가 작성한 프롬프트']]);
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: key => storage.get(key), setItem: (key,value) => storage.set(key,value) } });
  const first = await import('../src/i18n.js?initial');
  assert.equal(first.getLocale(), 'en');
  first.registerMessages('test', { en: { greeting: 'Hello {name}', fallback: 'English fallback' }, ko: { greeting: '{name}님 안녕하세요' } });
  assert.equal(first.t('test.greeting', { name: 'AWIW' }), 'Hello AWIW');
  assert.equal(first.setLocale('ko'), true);
  assert.equal(first.t('test.greeting', { name: 'AWIW' }), 'AWIW님 안녕하세요');
  assert.equal(first.t('test.fallback'), 'English fallback');
  assert.equal(storage.get('awiw.prompt.draft'), '사용자가 작성한 프롬프트');
  const nextSession = await import('../src/i18n.js?saved');
  assert.equal(nextSession.getLocale(), 'ko');
  assert.equal(nextSession.setLocale('invalid'), false);
  assert.equal(nextSession.getLocale(), 'ko');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('storage denied'); } });
  const denied = await import('../src/i18n.js?denied');
  assert.equal(denied.getLocale(), 'en');
  assert.equal(denied.setLocale('ko'), false);
  assert.equal(denied.getLocale(), 'ko');
  delete globalThis.localStorage;
});
