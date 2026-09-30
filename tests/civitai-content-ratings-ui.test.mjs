import test from 'node:test';
import assert from 'node:assert/strict';
import { createContentRatingControl } from '../src/civitai-content-ratings.js';
import { getLocale, setLocale } from '../src/i18n.js';

const tick = () => new Promise(resolve => setImmediate(resolve));
async function settle() { for (let i = 0; i < 8; i++) await tick(); }
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const unconfigured = { configured: false, levels: [], mask: 0, revision: 0 };
const selected = { configured: true, levels: ['PG'], mask: 1, revision: 1 };

class Element {
  constructor(tag) { this.tag = tag; this.dataset = {}; this.children = []; this.listeners = new Map(); this.isConnected = true; this.innerHTML = ''; this.open = false; this.focusCount = 0; this.classes = new Set(); this.classList = { toggle: (name, enabled) => enabled ? this.classes.add(name) : this.classes.delete(name) }; }
  setAttribute() {}
  addEventListener(type, callback) { const list = this.listeners.get(type) || []; list.push(callback); this.listeners.set(type, list); }
  append(node) { this.children.push(node); }
  focus() { this.focusCount++; }
  showModal() { this.open = true; }
  close() { this.open = false; this.fire('close'); }
  fire(type, target = {}, extra = {}) { const event = { target, prevented: false, preventDefault() { this.prevented = true; }, ...extra }; for (const callback of this.listeners.get(type) || []) callback(event); return event; }
  querySelector(selector) {
    if (selector === '[data-civitai-ratings]') return this.children.find(node => 'civitaiRatings' in node.dataset) || null;
    if (selector.startsWith('input[value=') || selector.startsWith('[data-ratings-preset=')) return { focus() {} };
    return null;
  }
  checked(value) { return new RegExp(`<input[^>]+value="${value}"[^>]*\\bchecked\\b`).test(this.innerHTML); }
  get saveDisabled() { return /<button[^>]+type="submit"[^>]*\bdisabled\b/.test(this.innerHTML); }
  change(value, checked) { assert.ok(!/<fieldset\s+disabled/.test(this.innerHTML), 'Cannot change a disabled rating option.'); this.fire('change', { name: 'rating', value, checked }); }
  click(action, preset) { const selector = `[data-ratings-${action}]`, target = { dataset: { ratingsPreset: preset }, closest: query => query === selector ? target : null }; this.fire('click', target); }
  submit() { this.fire('submit'); }
  cancel() { const event = this.fire('cancel'); if (!event.prevented) this.close(); return event; }
}
function fixture(t, handler) {
  const locale = getLocale(); setLocale('en'); t.after(() => setLocale(locale));
  const body = new Element('body'), nav = new Element('nav'), calls = [], changes = [];
  const documentRef = { body, activeElement: null, createElement: tag => new Element(tag) };
  const control = createContentRatingControl({ documentRef, onChange: prefs => changes.push(structuredClone(prefs)), fetchImpl: async (url, init = {}) => {
    const call = { url, method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : null, headers: init.headers }; calls.push(call);
    const result = await handler(call);
    return { ok: !result.httpError, json: async () => result.httpError ? { error: { message: result.httpError } } : result };
  } });
  return { control, nav, body, calls, changes, get dialog() { return body.children.find(node => node.tag === 'dialog'); }, async attach(options) { control.attach(nav, options); await settle(); } };
}

test('first use has no selected defaults and cannot save until a rating is deliberately checked', async t => {
  const f = fixture(t, () => unconfigured); await f.attach();
  assert.equal(f.dialog.open, true); assert.equal(f.dialog.saveDisabled, true);
  for (const rating of ['PG', 'PG13', 'R', 'X', 'XXX']) assert.equal(f.dialog.checked(rating), false);
  assert.match(f.nav.children[0].innerHTML, /Choose ratings/); assert.match(f.dialog.innerHTML, /Select at least one rating/);
  f.dialog.submit(); await settle(); assert.equal(f.calls.length, 1);
  f.dialog.change('PG', true); assert.equal(f.dialog.saveDisabled, false);
  f.dialog.change('PG', false); assert.equal(f.dialog.saveDisabled, true);
  assert.deepEqual(f.control.getPreference(), unconfigured);
});

test('Later, Cancel, and Escape do not persist draft choices and reopening restores the saved choice', async t => {
  const f = fixture(t, () => selected); await f.attach(); f.control.open();
  f.dialog.change('X', true); f.dialog.click('close'); assert.equal(f.dialog.open, false);
  assert.deepEqual(f.control.getPreference(), selected); assert.equal(f.calls.length, 1);
  f.control.open(); assert.equal(f.dialog.checked('X'), false); assert.equal(f.dialog.checked('PG'), true);
  f.dialog.change('R', true); f.dialog.cancel(); assert.equal(f.dialog.open, false);
  f.control.open(); assert.equal(f.dialog.checked('R'), false); assert.equal(f.calls.length, 1);
});

test('successful Save publishes confirmed server preferences and closes the dialog', async t => {
  const saved = { configured: true, levels: ['PG', 'PG13'], mask: 3, revision: 1 }, pending = deferred();
  const f = fixture(t, call => call.method === 'POST' ? pending.promise : unconfigured); await f.attach();
  f.dialog.change('PG', true); f.dialog.change('PG13', true); f.dialog.submit(); await settle();
  assert.deepEqual(f.calls.at(-1).body, { levels: ['PG', 'PG13'] }); assert.equal(f.calls.at(-1).headers['X-AWIW-Request'], '1');
  assert.equal(f.dialog.saveDisabled, true); assert.deepEqual(f.control.getPreference(), unconfigured);
  assert.equal(f.dialog.cancel().prevented, true); assert.equal(f.dialog.open, true);
  pending.resolve(saved); await settle();
  assert.equal(f.dialog.open, false); assert.deepEqual(f.control.getPreference(), saved); assert.deepEqual(f.changes, [unconfigured, saved]);
  assert.match(f.nav.children[0].innerHTML, /PG · PG-13/);
});

test('failed Save keeps the previous preference and the unsaved draft available for retry', async t => {
  let posts = 0;
  const saved = { configured: true, levels: ['PG', 'R'], mask: 5, revision: 2 };
  const f = fixture(t, call => call.method === 'GET' ? selected : ++posts === 1 ? { httpError: 'Could not save preferences' } : saved); await f.attach(); f.control.open();
  f.dialog.change('R', true); f.dialog.submit(); await settle();
  assert.equal(f.dialog.open, true); assert.match(f.dialog.innerHTML, /Could not save preferences/); assert.equal(f.dialog.checked('R'), true);
  assert.deepEqual(f.control.getPreference(), selected); assert.equal(f.changes.length, 1); assert.equal(f.dialog.saveDisabled, false);
  f.dialog.submit(); await settle(); assert.equal(f.dialog.open, false); assert.deepEqual(f.control.getPreference(), saved);
});

test('a late preference GET after leaving Civitai does not force a first-use popup on another route', async t => {
  const pending = deferred(), f = fixture(t, () => pending.promise);
  f.control.attach(f.nav); f.control.attach(new Element('other-nav'), { enabled: false });
  pending.resolve(unconfigured); await settle(); assert.equal(f.dialog, undefined);
  assert.deepEqual(f.control.getPreference(), unconfigured);
});

test('closing an explicitly opened loading dialog prevents a late GET from reopening it', async t => {
  const pending = deferred(), f = fixture(t, () => pending.promise);
  f.control.attach(f.nav); f.control.open(); assert.equal(f.dialog.saveDisabled, true);
  f.dialog.click('close'); assert.equal(f.dialog.open, false);
  pending.resolve(unconfigured); await settle(); assert.equal(f.dialog.open, false); assert.equal(f.calls.length, 1);
});

test('a failed preference GET offers retry without choosing or saving a default', async t => {
  let gets = 0; const f = fixture(t, () => ++gets === 1 ? { httpError: 'Preference service unavailable' } : unconfigured); await f.attach();
  assert.equal(f.control.getPreference(), null); assert.equal(f.dialog.open, true); assert.equal(f.dialog.saveDisabled, true);
  assert.match(f.dialog.innerHTML, /data-ratings-retry/); assert.match(f.dialog.innerHTML, /Preference service unavailable/);
  f.dialog.click('retry'); await settle(); assert.deepEqual(f.control.getPreference(), unconfigured);
  assert.equal(f.dialog.checked('PG'), false); assert.equal(f.dialog.saveDisabled, true); assert.equal(f.calls.filter(call => call.method === 'POST').length, 0);
});

test('Studio can show the common button without automatically opening first-use setup', async t => {
  const f = fixture(t, () => unconfigured); await f.attach({ enabled: true, prompt: false });
  assert.equal(f.dialog, undefined); assert.ok(f.nav.querySelector('[data-civitai-ratings]'));
  f.control.open(); assert.equal(f.dialog.open, true); assert.equal(f.dialog.saveDisabled, true);
});

test('reattaching within Civitai does not overwrite a dirty rating draft with a repeated GET', async t => {
  const f = fixture(t, () => selected); await f.attach(); f.control.open(); f.dialog.change('X', true);
  f.control.attach(new Element('nav')); await settle();
  // Keeping the dialog open must retain its unsaved edits. Closing it on route
  // change is also safe, but an open dialog must never silently reset choices.
  if (f.dialog.open) assert.equal(f.dialog.checked('X'), true);
  assert.deepEqual(f.control.getPreference(), selected); assert.equal(f.calls.filter(call => call.method === 'POST').length, 0);
});
